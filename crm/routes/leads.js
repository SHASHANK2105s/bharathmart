const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const machineType = require('../services/machine-type');
const customerRequirement = require('../services/customer-requirement');
const { RESPONSES, OBJECTION_CATEGORIES } = require('../services/customer-response');
const { requireAuth, requireTier } = require('../middleware/auth');
const { rowInScope, rowInResolvedScope, getTeamUserIdsRecursive, resolveBranchScope } = require('./branch-scope');
const { requestFeedback } = require('./feedback');
const { notifyNewEnquiryOwner, notifyDealerLeadAssigned } = require('./notifications');
const { canonicalState, branchForState, getSlaHours, getAssignmentRules, getExportOwner, getAttachmentPolicy } = require('./settings');
const { safeAttachmentName, evaluateAttachment } = require('../services/attachment-security');
const { audit } = require('./audit-log');
const { recordLeadActivity, recordLeadView, responseSummary } = require('../services/lead-activity');
const { notifyLeadCustomerResponded } = require('./notifications');
const { getTodayKolkataISO, getKolkataDayBounds } = require('../services/hrms-geo');
const { requireControlCentreContext, checkModulePermission } = require('../services/rbac-discount-engine');
const { blockInsideSalesSalesActivity, blockInsideSalesTechnicalWrites } = require('../services/inside-sales-policy');
// Run the one-time, safe conversion at application start before a new employee can be
// created. Future Sales Engineers begin without coverage until Super Admin configures it.
require('../services/sales-engineer-coverage').ensureSchema();

const router = express.Router();
router.use(requireAuth);
router.use(requireControlCentreContext({
  enquiries_leads: 'sales.enquiries',
  enquiry_stage_change: 'sales.enquiries',
  customer_database: 'sales.customers',
  calls_whatsapp_followups: 'sales.followups',
  technical_data: 'sales.technical',
  lead_assignment: 'sales.assignment',
  quotations: 'sales.quotations',
}));
const { requireModulePermission } = require('../services/rbac-discount-engine');

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('technical-data');
const TECH_FILE_FIELDS = ['plant_layout', 'document'];
const TECH_LAYOUT_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.dwg', '.dxf'];
const TECH_DOCUMENT_EXTS = [...TECH_LAYOUT_EXTS, '.doc', '.docx', '.xls', '.xlsx', '.txt', '.mp4', '.mov', '.webm'];

function hasExpectedVideoSignature(filePath, extension) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    if (extension === '.webm') {
      return bytesRead >= 4 && header.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    }
    return bytesRead >= 8 && header.toString('ascii', 4, 8) === 'ftyp';
  } finally {
    fs.closeSync(fd);
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const leadActionUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir=path.join(uploadPaths.uploadPath('lead-actions'), req.params.id); fs.mkdirSync(dir,{recursive:true}); cb(null,dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${safeAttachmentName(file.originalname)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req,file,cb) => {
    const ext=path.extname(file.originalname||'').toLowerCase();
    if (!['.png','.jpg','.jpeg','.webp','.pdf','.doc','.docx','.xls','.xlsx','.txt'].includes(ext)) return cb(new Error('Use an image, PDF, Word, Excel, or text file.'));
    cb(null, true);
  },
});
function uploadCallAttachment(req,res,next){
  leadActionUpload.single('photo')(req,res,(err)=>{
    if (!err) return next();
    const msg=err.code==='LIMIT_FILE_SIZE' ? 'Attachment must be 10 MB or smaller.' : (err.message || 'Could not upload the attachment.');
    return res.status(400).json({error:msg});
  });
}

function nextId() {
  return db.nextSequentialId('leads', 'ENQ-');
}

// Names for the lists, read once and kept until the database changes (db/statement-cache.js).
const nameMap = (table) => db.memo(`names:${table}`, () => new Map(db.prepare(`SELECT id, name${table === 'users' ? ', is_active' : ''} FROM ${table}`).all().map((r) => [String(r.id), r])));
function withOwnerName(lead) {
  const owner = lead.owner_id ? nameMap('users').get(String(lead.owner_id)) : null;
  const prevOwner = lead.previous_owner_id ? nameMap('users').get(String(lead.previous_owner_id)) : null;
  const dealer = lead.dealer_id ? nameMap('dealers').get(String(lead.dealer_id)) : null;
  let lossReason = lead.loss_reason || null;
  if (!lossReason && lead.status === 'lost') {
    try {
      const ev = db.prepare("SELECT metadata FROM lead_activity_events WHERE lead_id = ? AND metadata LIKE '%loss_reason%' ORDER BY created_at DESC, id DESC LIMIT 1").get(lead.id);
      if (ev) {
        const m = JSON.parse(ev.metadata || '{}');
        if (m.loss_reason) lossReason = String(m.loss_reason);
      }
    } catch (_) {}
    if (!lossReason) {
      try {
        const q = db.prepare("SELECT loss_reason FROM quotations WHERE lead_id = ? AND loss_reason IS NOT NULL AND loss_reason != '' ORDER BY created_at DESC LIMIT 1").get(lead.id);
        if (q && q.loss_reason) lossReason = String(q.loss_reason);
      } catch (_) {}
    }
  }
  return { 
    ...lead, 
    loss_reason: lossReason,
    owner_name: owner ? owner.name : null, 
    // The salesperson has left (deactivated): nobody is working this enquiry; counted as unassigned (audit, 2 Nov 2026).
    owner_inactive: !!(owner && Number(owner.is_active) === 0),
    previous_owner_name: prevOwner ? prevOwner.name : null, 
    dealer_name: dealer ? dealer.name : null 
  };
}

// -- Access scope gating (User Access & Roles) --
// Tiers that may reassign leads to other staff — an org-management action, not an individual-contributor one.
const MANAGEMENT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'];

// The one shared "who may see the whole-company oversight view" tier set: MANAGEMENT_TIERS
// plus service_manager, hr_admin, amc_coordinator, marketing_manager, crm_admin, management_viewer.
const WORKFORCE_HUB_TIERS = [
  ...MANAGEMENT_TIERS,
  'service_manager',
  'amc_coordinator',
  'marketing_manager',
  'hr_admin',
  'crm_admin',
  'management_viewer',
];

const EXTENDED_SCOPE_MGMT_TIERS = [
  ...MANAGEMENT_TIERS,
  'crm_admin',
  'inside_sales',
  'service_manager',
  'amc_coordinator',
  'marketing_manager',
];

// A WHERE clause that reads at least every enquiry the user may see (22 Dec 2026, performance: the list read all
// enquiries of the company for every person, every 30 seconds). It only narrows the read: visibleLeadsFilter still decides
// every row, so the rule itself is unchanged. null = no safe narrowing (the full read, as before).
function leadScopeSql(user) {
  if (!user) return null;
  if (user.tier === 'dealer' || user.tier === 'dealer_partner' || (user.dealer_id && user.role !== 'admin' && user.tier !== 'super_admin')) {
    return { where: '(CAST(dealer_id AS TEXT) = ? OR CAST(owner_id AS INTEGER) = ?)', params: [String(user.dealer_id ?? ''), Number(user.id)] };
  }
  const scope = resolveBranchScope(user);
  if (!scope || scope.kind === 'deny' || scope.unrestricted) return null;
  const one = (sc) => {
    if (sc.kind === 'own') return { where: 'CAST(owner_id AS INTEGER) = ?', params: [Number(sc.selfId)] };
    if (sc.kind === 'state' && sc.states && sc.states.length) return { where: `state IN (${sc.states.map(() => '?').join(',')})`, params: sc.states.slice() };
    if (sc.kind === 'branch' && sc.branchIds) {
      const ids = sc.branchIds; const names = (sc.branches || []).map((b) => b.branch_name).filter((n) => n != null);
      const parts = []; const params = [];
      if (ids.length) { parts.push(`branch_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
      if (names.length) { parts.push(`(branch_id IS NULL AND branch IN (${names.map(() => '?').join(',')}))`); params.push(...names); }
      return parts.length ? { where: `(${parts.join(' OR ')})`, params } : { where: '0', params: [] };
    }
    return null; // team and anything else: full read
  };
  const base = scope.kind === 'intersection' ? (scope.restrictions || []).map(one).find(Boolean) || null : one(scope);
  if (!base) return null;
  if (user.tier === 'inside_sales') return { where: `(${base.where} OR (owner_id IS NULL AND TRIM(COALESCE(state, '')) = ''))`, params: base.params };
  return base;
}
// order: the order the caller had ('created_at DESC', or the table's own order when it gave none).
// opts.ownerName: each row also carries owner_name (users.name of the owner), as 'SELECT l.*, u.name as owner_name' gave.
// 24 Dec 2026 (Inside Sales acceptance audit, NEW-IS-03): one Enquiry Desk / dashboard build read the same person's
// visible enquiries 7-9 times (each helper reads them itself). withVisibleLeadsCache(fn) runs fn - synchronous only - with
// a read cache for exactly that run: the same person and order are read once, and every caller still gets its own copies
// of the rows (no shared objects). Any write on the connection during the run (SQLite total_changes) discards the cache,
// so a helper that saves something is followed by a fresh read, exactly as before. Outside such a run nothing changes.
let visibleReadScope = null;
function withVisibleLeadsCache(fn) {
  if (visibleReadScope) return fn();
  visibleReadScope = new Map();
  try { return fn(); } finally { visibleReadScope = null; }
}
const changesNow = () => db.prepare('SELECT total_changes() AS n').get().n;
function readVisibleLeads(user, order = 'created_at DESC', opts = {}) {
  if (!visibleReadScope || opts.ownerName) return readVisibleLeadsNow(user, order, opts);
  let key; try { key = `${order}|${JSON.stringify(user || null)}`; } catch (_) { return readVisibleLeadsNow(user, order, opts); }
  const changes = changesNow(); const hit = visibleReadScope.get(key);
  if (hit && hit.changes === changes) return hit.rows.map((r) => ({ ...r }));
  const rows = readVisibleLeadsNow(user, order, opts);
  visibleReadScope.set(key, { changes, rows: rows.map((r) => ({ ...r })) });
  return rows;
}
function readVisibleLeadsNow(user, order = 'created_at DESC', opts = {}) {
  const n = leadScopeSql(user); const by = order === 'created_at DESC' ? 'created_at DESC, rowid' : 'rowid'; // ties in storage order, as the full read gave them
  if (opts.ownerName) {
    const sel = 'SELECT l.*, u.name as owner_name FROM leads l LEFT JOIN users u ON u.id = l.owner_id';
    const lby = order === 'created_at DESC' ? 'l.created_at DESC, l.rowid' : 'l.rowid';
    const rows = n ? db.prepare(`${sel} WHERE l.rowid IN (SELECT rowid FROM leads WHERE ${n.where}) ORDER BY ${lby}`).all(...n.params)
      : db.prepare(order === 'created_at DESC' ? `${sel} ORDER BY ${lby}` : sel).all(); // unnarrowed: the query exactly as before
    return visibleLeadsFilter(rows, user);
  }
  const rows = n ? db.prepare(`SELECT * FROM leads WHERE ${n.where} ORDER BY ${by}`).all(...n.params) : db.prepare(`SELECT * FROM leads ORDER BY ${by}`).all();
  return visibleLeadsFilter(rows, user);
}
function visibleLeadsFilter(rows, user) {
  if (!user) return [];
  if (user.tier === 'dealer' || user.tier === 'dealer_partner' || (user.dealer_id && user.role !== 'admin' && user.tier !== 'super_admin')) {
    return rows.filter((l) => (user.dealer_id && l.dealer_id != null && String(l.dealer_id) === String(user.dealer_id)) || l.owner_id === user.id);
  }
  // 18 Dec 2026: an unassigned enquiry with no state belongs to no state team, so a state-wise Inside Sales person could
  // not see it anywhere. Like a failed capture without a state (owner decision, 11 Dec), it goes to every Inside Sales
  // person to verify. Once a state is confirmed the normal scope applies again.
  const scope = resolveBranchScope(user); // once for the whole list
  const central = user.tier === 'inside_sales' && scope?.kind !== 'deny';
  return rows.filter((lead) => (lead && rowInResolvedScope(scope, lead)) || (central && lead && !lead.owner_id && !String(lead.state || '').trim()));
}

// 18 Dec 2026 (Batch 1, B10): a manager may hand one follow-up to another Sales Engineer. That engineer can open the
// customer and log the call while the follow-up is open; the enquiry stays in its owner's lists and counts. A follow-up
// left behind when the enquiry itself moved away (se-workboard staleReason) gives no access.
function hasHandedFollowUp(lead, user) {
  if (!lead || !lead.id || !user || user.tier !== 'sales_engineer' || user.dealer_id || Number(lead.owner_id) === Number(user.id)) return false;
  try {
    const rows = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND owner_id = ? AND status IN ('open', 'scheduled', 'overdue')").all(lead.id, user.id);
    const { staleReason } = require('../services/se-workboard');
    return rows.some((t) => !staleReason(t, lead));
  } catch (_) { return false; }
}
function isLeadVisible(lead, user) {
  return visibleLeadsFilter([lead], user).length > 0 || hasHandedFollowUp(lead, user);
}

function managementScopeAllows(user, state, branchRow) {
  if (!user) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (!EXTENDED_SCOPE_MGMT_TIERS.includes(user.tier)) return false;
  if (user.access_scope === 'all_india') return true;
  if (user.access_scope === 'team_wise') {
    if (!branchRow) return true;
    return rowInScope(user, branchRow);
  }
  if (!(state && state === user.state)) return false;
  if (branchRow) return rowInScope(user, branchRow);
  return true;
}

function mayRecordOwnerActivity(lead, user) {
  if (lead.owner_id === user.id) return true;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (user.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(user.id);
    return lead.owner_id != null && teamIds.includes(Number(lead.owner_id));
  }
  return EXTENDED_SCOPE_MGMT_TIERS.includes(user.tier) && managementScopeAllows(user, lead.state, lead);
}

// -- SLA (stage 3 Assignment: "SLA Based Assignment") --
// Response-time window in hours, keyed by enquiry source — admin-editable via
// PATCH /api/settings/sla-hours (routes/settings.js), which owns the default map.
function computeSlaHours(source, product) {
  return getSlaHours(source, product);
}

// Least-loaded staff member, optionally excluding one user (e.g. the current owner on
// reassignment) and/or restricted to a candidate list of user ids (e.g. staff matching a
// state, for import). This is the whole assignment engine's decision function:
//
// 1. Eligibility — active account, and (if anyone in the pool is currently Active on the
//    status dropdown) currently Active; if nobody in the pool is Active right now (e.g.
//    after hours), fall back to every active account rather than leaving the lead
//    unassignable — Queue Health (routes/reports.js) surfaces "state has nobody Active"
//    separately instead of blocking assignment on it.
// 2. (Removed 10 Dec 2026) There is no workload cap: nobody is skipped for being busy.
// 3. Pending workload — "pending" matches the Dashboard's own "Pending Calls" number: a lead
//    never called yet, or whose scheduled callback is due right now. Someone sitting on 5
//    open leads all booked for next week is caught up right now and should get the next new
//    lead before someone with only 2 open leads that are both overdue and untouched.
// 4. Total open-lead count — tiebreaks #3.
// 5. Persistent round-robin — whoever hasn't received a new lead in the longest time
//    (`last_assigned_at`, null sorts first) goes next among candidates still tied after 3+4,
//    naturally cycling A→B→C→A without a separate rotation-pointer table; someone who goes
//    unavailable and later returns re-enters at the back of the line on their own.
// opts.place = { pincode, city, state } of the customer (20 Nov 2026, owner: "assign to the nearby salesman"). When the
// Super Admin's rule is 'nearest' and both the customer's and the people's positions are known, the nearest available
// person gets the enquiry (people within nearest_tie_km of the nearest count as equally near: the least busy of them
// wins). Everything else (who is available, the workload cap) is unchanged. Without a place it works exactly as before.
function staffPosition(s, today) {
  try {
    const ns = require('../services/nearest-staff');
    const gps = ns.latestGpsToday ? ns.latestGpsToday(s.id, today) : null;
    if (gps && gps.onDuty && gps.point) return { lat: Number(gps.point.lat), lng: Number(gps.point.lng), from: `GPS today (${gps.point.source})` };
  } catch (_) { /* no GPS helper */ }
  const places = require('../services/india-places');
  const firstCity = String(s.assigned_cities || '').split(',').map((x) => x.trim()).filter(Boolean)[0];
  const branchCity = s.branch && String(s.branch).toLowerCase() !== String(s.state || '').toLowerCase() ? String(s.branch).replace(/\s*branch\s*$/i, '') : null;
  for (const [city, label] of [[s.base_city, 'base'], [firstCity, 'covers'], [branchCity, 'branch']]) {
    if (!city) continue;
    const p = places.locate({ city, state: s.state });
    if (p) return { lat: p.lat, lng: p.lng, from: `${label} ${city}` };
  }
  return null;
}
function pickLeastLoadedStaff(excludeUserId, candidateIds, opts = {}) {
  let staff = db.prepare("SELECT id, name, tier, last_assigned_at, availability_status, base_city, assigned_cities, branch, state FROM users WHERE role = 'staff' AND is_active = 1").all()
    .filter((s) => s.id !== excludeUserId);
  if (candidateIds) staff = staff.filter((s) => candidateIds.includes(s.id));
  if (!staff.length) return null;

  const now = Date.now();
  const today = getTodayKolkataISO();
  const attendanceToday = new Map(
    db.prepare("SELECT user_id, status FROM attendance WHERE work_date = ?").all(today).map((r) => [r.user_id, r.status])
  );

  let onLeaveToday = new Set();
  try { onLeaveToday = new Set(db.prepare("SELECT user_id FROM employee_leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ?").all(today, today).map((r) => Number(r.user_id))); } catch (_) { /* no leave table yet */ }
  const withCounts = staff.map((s) => {
    const openLeads = db.prepare(
      "SELECT disposition, callback_at FROM leads WHERE owner_id = ? AND status NOT IN ('won','lost')"
    ).all(s.id);
    const pending = openLeads.filter((l) => !l.disposition || (l.callback_at && l.callback_at <= now)).length;

    // Availability evaluation:
    // 1. Employees explicitly 'On Break' or with attendance 'on_break' are excluded.
    // 2. Employees explicitly 'Not Checked In' or with attendance 'checked_out' are excluded.
    // 3. Employees with today's attendance 'checked_in' are Active and eligible.
    // 4. If attendance is active today but employee has not checked in, they are excluded.
    // 5. (Service-engineer pools only) when no attendance rows exist at all today, fall back to availability_status.
    // 11 Dec 2026 (owner approval, mandatory check-in): a Sales Engineer is available for a NEW enquiry only with a valid
    // check-in for today's IST working date AND the status Active (not on a break, In Meeting, Inactive or checked out).
    // There is no "nobody has checked in today" fallback for Sales Engineers any more. Dealer rep-first, manual targets,
    // language handover and the retry sweep all come through here, so they follow the same rule. Existing enquiries
    // are never taken away because someone checked out. Service-engineer pools (other panels) are unchanged.
    let isAvailable = false;
    const attStatus = attendanceToday.get(s.id);
    if (s.tier === 'sales_engineer') {
      isAvailable = attStatus === 'checked_in' && (!s.availability_status || s.availability_status === 'Active');
    } else if (s.availability_status === 'On Break' || attStatus === 'on_break') {
      isAvailable = false;
    } else if (s.availability_status === 'Not Checked In' || attStatus === 'checked_out') {
      isAvailable = false;
    } else if (attStatus === 'checked_in') {
      isAvailable = true;
    } else if (attendanceToday.size > 0) {
      isAvailable = false;
    } else {
      isAvailable = (s.availability_status === 'Active' || !s.availability_status);
    }

    // 12 Dec 2026 (HR panel completion, brief s18): approved leave covering today (full or half day) blocks NEW automatic
    // assignments, whatever the punch says. Existing enquiries are not moved.
    if (onLeaveToday.has(Number(s.id))) isAvailable = false;

    return { ...s, pending, open: openLeads.length, activeNow: isAvailable };
  });

  let activePool = withCounts.filter((s) => s.activeNow);
  // Only ACTIVE employees should be considered available for NEW incoming lead assignment.
  // Employees On Break or Not Checked In must be excluded.
  // Sales assignment must never turn an absent / unavailable eligible engineer into an
  // offline assignment. Such leads stay unassigned for a safe retry when someone is active.
  if (!activePool.length) return null;
  const pool = activePool;

  // Approved Inside Sales rule: lowest open-lead workload first, then pending calls,
  // then the least recently assigned employee for fair rotation. Distance is not a selector.
  const busier = (a, b) => a.open - b.open || a.pending - b.pending || (a.last_assigned_at || 0) - (b.last_assigned_at || 0);
  pool.sort(busier);
  pool[0].assign_reason = `Lowest workload: ${pool[0].open} open enquiries, ${pool[0].pending} pending calls`;
  return pool[0];
}

// Stamps the round-robin clock every time someone actually receives a new lead — called
// alongside every `owner_id` write, not just from pickLeastLoadedStaff's callers, so a
// manual reassignment also counts toward fairness.
function markAssigned(userId) {
  db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(Date.now(), userId);
}

// A scheduled callback is a first-class piece of work, not just a field on the lead — so
// logging a disposition that carries a callback also gives the owning rep a real Employee
// Action, using the exact same `tasks` table/shape POST /api/tasks already writes to (no
// second task system). Upserts by (lead_id, type='Follow-up Call', status='open') so
// re-saving the same disposition (or a rotation handing the lead to someone new) moves the
// existing task rather than piling up duplicates for one lead.
const FOLLOW_UP_TASK_TYPE = 'Follow-up Call';
// `label` is a plain display string (caller resolves any disposition/reason lookup before
// calling in) so this helper stays reusable outside leads.js — routes/amc.js upserts a
// service-visit follow-up task through the exact same function rather than reinventing it.
function upsertFollowUpTask(leadId, ownerId, dueTs, label, taskType, nextAction, responseActionId) {
  taskType = taskType || FOLLOW_UP_TASK_TYPE;
  if (!ownerId) return; // no owner yet — nothing to assign the task to
  const dueDateStr = getTodayKolkataISO(new Date(dueTs));
  const notes = `Follow up: ${label}`;
  const now = Date.now();
  // One open call-back per enquiry (owner, 30 Oct 2026): the newest schedule moves the existing follow-up. Payment
  // calls (services/payment-calls.js) are separate and never replaced here.
  const existing = db.prepare(`SELECT id FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled', 'overdue') AND type != ?
    ORDER BY (type = ?) DESC, COALESCE(updated_at, created_at) DESC LIMIT 1`).get(leadId, PAYMENT_CALL_TYPE, taskType);
  if (existing) {
    db.prepare("UPDATE tasks SET due_date = ?, due_at = ?, owner_id = ?, notes = ?, type = ?, next_action = COALESCE(?, next_action), response_action_id = COALESCE(?, response_action_id), status = 'scheduled', updated_at = ? WHERE id = ?")
      .run(dueDateStr, dueTs, ownerId, notes, taskType, nextAction || null, responseActionId || null, now, existing.id);
    db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(dueTs, leadId);
    supersedeOtherFollowUps(leadId, existing.id);
    return existing.id;
  }
  const id = db.nextSequentialId('tasks', 'TSK-');
  db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, next_action, response_action_id, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, leadId, taskType, ownerId, dueDateStr, dueTs, notes, nextAction || null, responseActionId || null, 'scheduled', now, now);
  db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(dueTs, leadId);
  return id;
}

const PAYMENT_CALL_TYPE = 'Payment Follow-up Call';
/** Any other open follow-up on the enquiry is closed as replaced, so My Day never shows two call-backs for one customer. */
function supersedeOtherFollowUps(leadId, keepId) {
  try {
    return db.prepare(`UPDATE tasks SET status = 'cancelled', outcome = COALESCE(outcome, 'Replaced by a newer call-back'), updated_at = ?
      WHERE lead_id = ? AND id != ? AND status IN ('open', 'scheduled', 'overdue') AND type != ?`).run(Date.now(), leadId, keepId, PAYMENT_CALL_TYPE).changes;
  } catch (_) { return 0; }
}

// Assignment audit trail (enterprise call-distribution engine) — one row per ownership
// change, from any source. `actorId` is null for system/sweep-driven reassignment.
function recordAssignment(leadId, previousOwnerId, newOwnerId, state, reason, method, actorId, detail) {
  const info = db.prepare(`INSERT INTO assignment_history
    (lead_id, previous_owner_id, new_owner_id, state, reason, method, actor_id, created_at, detail)
    VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(leadId, previousOwnerId || null, newOwnerId || null, state || null, reason, method, actorId || null, Date.now(), detail ? String(detail).slice(0, 200) : null);
  if (newOwnerId) {
    try { require('../services/lead-first-contact-sla').startAssignmentCycle(leadId,newOwnerId,Date.now()); }
    catch (err) { console.warn('[lead-first-contact-sla] could not start assignment cycle:',err.message); }
    // 13 Dec 2026: an e-mail-only enquiry gets an e-mail first-contact task, never an impossible phone call.
    require('../services/assignment-policy').ensureEmailFollowUp(leadId, newOwnerId);
  }
  return Number(info.lastInsertRowid) || null;
}

// Shared by stateSalesStaffIds and stateServiceStaffIds below. Narrows `pool` to whichever
// staff specifically cover `target` (matched via the comma-separated `columnName`, e.g.
// assigned_cities="Hyderabad, Warangal" or assigned_products="Filling Machine, Capping
// Machine" — the latter is how an ad-hoc "processing machine team" or "turnkey project team"
// is formed: just give every team member the same product list, exactly like a shared city
// list already forms a city team). Falls back to staff with no restriction on that dimension
// (state/city-wide generalists) if there's no specific-coverage match, and falls back to the
// full pool as a last resort — so a lead/complaint/visit is never left unassignable purely
// because city or product coverage isn't fully configured yet.
function narrowByCoverage(pool, target, columnName) {
  if (target && target.trim()) {
    const wanted = target.trim().toLowerCase();
    const matches = pool.filter((u) => (u[columnName] || '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean).includes(wanted));
    if (matches.length) return matches;
    const unrestricted = pool.filter((u) => !u[columnName] || !u[columnName].trim());
    return unrestricted;
  }
  const unrestricted = pool.filter((u) => !u[columnName] || !u[columnName].trim());
  return unrestricted;
}

// Leads are assigned to Sales Engineers only—not a Branch Head—so managers retain a
// complete branch view without being overloaded as an individual lead owner.
// City- and product-aware: narrows down from every active Sales Engineer in the state to
// whoever specifically covers this city (users.assigned_cities), then further to whoever
// specifically covers this product/category (users.assigned_products) — e.g. a 5-10 person
// "processing machine team" or "turnkey project team" sharing the same assigned_products list.
// Each narrowing step falls back gracefully (see narrowByCoverage) so a lead never goes
// unassignable just because city/product coverage isn't fully configured for everyone yet.
// 11 Dec 2026 (SE redesign §14): the specific reason a Sales Engineer's own enquiry could not be given to them. Read-only:
// it re-checks the same coverage (services/sales-engineer-coverage.isEligible) and the same mandatory check-in /
// availability rule as pickLeastLoadedStaff, and only words the answer. The rules themselves are unchanged.
function selfCreateRefusal(lead, userId) {
  const generic = 'This enquiry cannot be yours: you are not checked in today, or its state, city or product is outside your verified coverage. Ask Inside Sales or your manager to enter it.';
  try {
    const coverage = require('../services/sales-engineer-coverage');
    const why = coverage.explainIneligible(userId, lead.state, lead.city, lead);
    if (why) return why;
    const u = db.prepare('SELECT is_active, availability_status FROM users WHERE id = ?').get(userId);
    if (!u || !u.is_active) return 'Your account is not active, so new enquiries cannot be given to you. Ask your manager.';
    const att = db.prepare('SELECT status FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, getTodayKolkataISO());
    if (!att || att.status === 'checked_out') return att ? 'You have checked out for today, so a new enquiry cannot be given to you. Ask Inside Sales or your manager to enter it.' : 'You are not checked in today. Check in (status button at the top), then save the enquiry again.';
    if (att.status === 'on_break' || (u.availability_status && u.availability_status !== 'Active')) return `Your status is ${att.status === 'on_break' ? 'On break' : u.availability_status}. Set it to Active, then save the enquiry again.`;
    return generic;
  } catch (_) { return generic; }
}

function stateSalesStaffIds(state, city, product) {
  // Strict structured coverage (10 Dec 2026): unknown / unverified enquiry locations and
  // products do not fall through to a broader territory. Active and availability checks are
  // applied by pickLeastLoadedStaff after this eligibility filter.
  // 13 Dec 2026 (startup automation brief): the same coverage rule now lives in services/assignment-policy.eligibility,
  // which adds the approved state-level fallback (city not provided) and general-enquiry eligibility (Not Sure / Others).
  // A known city keeps normal city coverage; an unverified city is never widened.
  return require('../services/assignment-policy').eligibility({ state, city, product }).ids;
}

// Relocated from routes/amc.js (was a private, unexported helper there) so the new
// routes/service-complaints.js can reuse the exact same Service Engineer routing amc.js
// already relies on for visit assignment, rather than duplicating it. Behavior unchanged —
// amc.js now imports this instead of defining its own copy.
// Mirrors stateSalesStaffIds above (product-team narrowing, same fallback rules), restricted
// to the service_engineer tier. Service Engineers don't have a city dimension today, only
// product/category — the same assigned_products column and team-forming pattern applies here
// too, so Sales, Service, and AMC visit routing all share one consistent mechanism.
function stateServiceStaffIds(state, product) {
  const finalState = canonicalState(state);
  if (!finalState) return [];
  const all = db.prepare("SELECT id, assigned_products FROM users WHERE role = 'staff' AND tier = 'service_engineer' AND is_active = 1 AND lower(trim(state)) = lower(?)")
    .all(finalState);
  return narrowByCoverage(all, product, 'assigned_products').map((u) => u.id);
}

// Finds leads still 'assigned' (no status change since assignment) past their SLA window. Called on a timer from server.js.
// 21 Dec 2026 (owner rule: no automatic reassignment solely because of inactivity; audit D5): the enquiry stays with its
// engineer, is marked overdue, and the manager + State Head get one notice with the suggested engineer. 23 Dec 2026 (Batch C):
// the Super Admin switch that could move it automatically was removed; reassignment is manual, with a reason.
function runSlaBreachSweep() {
  const now = Date.now();
  const firstContactSla = require('../services/lead-first-contact-sla');
  const slaConfig = firstContactSla.getConfig();
  if (!slaConfig.enabled) return 0;
  const overdue = db.prepare("SELECT * FROM leads WHERE status = 'assigned' AND sla_hours IS NOT NULL AND assigned_at IS NOT NULL")
    .all()
    .filter((l) => {
      // Must not be already contacted
      if (l.first_contacted_at) return false;
      // Do not repeatedly sweep already exhausted leads with no available backup
      if (l.reassignment_type === 'EXHAUSTED') return false;
      // Deadline evaluation: uses stored sla_deadline if present, or assigned_at + sla_hours*3600000
      // 18 Dec 2026 (D4): never while Inside Sales verifies the number, later by the time it took, and an enquiry that was
      // already late before the check stays with its engineer afterwards (managers already have the escalation).
      if (firstContactSla.overdueBeforeNumberCheck(l)) return false;
      const deadline = firstContactSla.effectiveDeadline(l,slaConfig);
      return now > deadline;
    });

  overdue.forEach((lead) => {
    const assignmentService = require('../services/lead-assignment');
    const outcome = assignmentService.withAssignmentLock(() => {
      const fresh = db.prepare("SELECT * FROM leads WHERE id=? AND status='assigned'").get(lead.id);
      if (!fresh || fresh.first_contacted_at || fresh.reassignment_type === 'EXHAUSTED' || now <= firstContactSla.effectiveDeadline(fresh, slaConfig)) return { skipped: true };
      // 13 Dec 2026 (root cause of the repeated identical Assignment history rows): this sweep used to hand the enquiry back
      // and forth between the same two engineers every time the new deadline passed (A->B->A..., up to 11 times on the
      // dev data). Each engineer now gets it at most once per breach chain; when everyone eligible has had it, it stops
      // and escalates (EXHAUSTED) instead of creating more ownership changes. Earlier history rows are kept as they are.
      const tried = new Set([Number(fresh.owner_id)]);
      db.prepare("SELECT previous_owner_id p, new_owner_id n FROM assignment_history WHERE lead_id=? AND reason='sla_breach'").all(fresh.id)
        .forEach((r) => { if (r.p) tried.add(Number(r.p)); if (r.n) tried.add(Number(r.n)); });
      const untried = stateSalesStaffIds(fresh.state, fresh.city, fresh.product).filter((id) => !tried.has(Number(id)));
      const next = untried.length ? assignmentService.choose(fresh, { excludeUserId: fresh.owner_id, candidateIds: untried }) : null;
      // 23 Dec 2026 (owner, Inside Sales Batch C): never moved automatically, whatever an old saved setting says. The
      // enquiry stays with its engineer, is marked overdue, and the manager + State Head get one notice with a suggestion.
      const firstTime = !fresh.sla_breached;
      db.prepare('UPDATE leads SET sla_breached=1,sla_breached_at=COALESCE(sla_breached_at,?),sla_escalated=1 WHERE id=? AND owner_id=?').run(now, fresh.id, fresh.owner_id);
      if (firstTime) audit(null, 'lead_first_contact_overdue', 'lead', fresh.id, { owner_id: fresh.owner_id, suggested_owner_id: next ? next.id : null, moved: false });
      return { suggested: true, lead: fresh, employee: next };
    });
    if (outcome.skipped) return;
    try { require('./notifications').notifyLeadSlaMoveSuggested(outcome.lead, outcome.lead.owner_id, outcome.employee); } catch (e) { console.warn('[SLA] suggestion notice:', e.message); }
  });

  return overdue.length;
}

// True if a lead with this phone number was already captured in the last 30 days (used by both
// manual capture below and the bulk importer in routes/import.js).
// Only an OPEN enquiry counts as a duplicate (20 Nov 2026): a customer whose enquiry was closed (lost / won) and who
// comes back is a returning customer with a new requirement, so a new enquiry is created (linked by a note) instead of
// the new requirement being refused or buried in a closed enquiry that nobody calls.
function findRecentDuplicateByPhone(phone) {
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return db.prepare(
    "SELECT * FROM leads WHERE phone = ? AND created_at >= ? AND COALESCE(status, 'new') NOT IN ('won', 'lost') ORDER BY created_at DESC LIMIT 1"
  ).get(phone, thirtyDaysAgo);
}
/** The latest CLOSED enquiry for this phone in the last 30 days (returning customer), or undefined. */
function findRecentClosedByPhone(phone) {
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return db.prepare(
    "SELECT id, status, created_at FROM leads WHERE phone = ? AND created_at >= ? AND status IN ('won', 'lost') ORDER BY created_at DESC LIMIT 1"
  ).get(phone, thirtyDaysAgo);
}

// Strips everything but digits and a leading country code (91/+91/0) so "+91 98765-43210",
// "098765 43210" and "9876543210" all normalize to the same 10-digit value before being stored
// or checked against findRecentDuplicateByPhone above — used by the website webhook (external
// input is never as clean as what a staff member types into the manual capture form).
function normalizePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

// Deliberately simple (not RFC 5322): good enough to catch "not an email at all" from a web
// form without rejecting real addresses on an edge case.
function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

// GET /api/leads?mine=1 — visibility gated by access_scope (all_india/state_wise/branch_wise/self_leads_only)
// The sales Enquiries list and its counts hold sales enquiries only. 23 Dec 2026 (Inside Sales audit DEF-IS-12): a request
// routed to Service / AMC, or still waiting for Request Type Verification ('review'), is not a sales enquiry either; it
// stays on the Inside Sales routing queue and the coordinators' panels.
const NON_SALES_REQUEST_TYPES = new Set(['service', 'amc', 'review']);
function isSalesEnquiry(l) {
  return !!l && l.product !== 'AMC / Service Only' && l.source !== 'Service Complaint' && l.category !== 'AMC_REQUEST'
    && !(l.notes && l.notes.includes('AMC request (')) && !NON_SALES_REQUEST_TYPES.has(String(l.request_type || '').toLowerCase());
}
router.get('/', requireModulePermission('enquiries_leads', 'V', { emptyListOnDeny: true }), (req, res) => {
  let rows = readVisibleLeads(req.user);
  // Strict Pre-Sales Boundary: Enquiries is exclusively for Capital Machinery pipeline.
  // AMC contracts and Service Complaints belong in their own dedicated modules.
  rows = rows.filter(isSalesEnquiry);
  if (req.query.mine === '1') rows = rows.filter((l) => l.owner_id === req.user.id);
  if (req.query.state) rows = rows.filter((l) => l.state && l.state.toLowerCase() === req.query.state.toLowerCase());
  if (req.query.branch) rows = rows.filter((l) => l.branch && l.branch.toLowerCase() === req.query.branch.toLowerCase());
  if (req.query.owner_id) rows = rows.filter((l) => String(l.owner_id) === String(req.query.owner_id));
  if (req.query.status) rows = rows.filter((l) => l.status === req.query.status);
  if (req.query.product) rows = rows.filter((l) => l.product && l.product.toLowerCase() === req.query.product.toLowerCase());
  // Machine type (24 Nov 2026): worked out automatically, or the type a salesman picked (services/machine-type.js).
  rows = machineType.attach(rows);
  // 1 Dec 2026 (owner: "Log call appears everywhere even after the payment is paid and the order confirmed"): a won
  // customer carries money_state 'paid' (every order fully paid) or 'due', so the lists show "Customer" / "Payment call"
  // instead of "Log call".
  try {
    const won = rows.filter((l) => l.status === 'won');
    if (won.length) {
      const ob = require('../services/order-balance'); const tol = Number(ob.SETTLED_TOLERANCE_RUPEES) || 1; const byLead = new Map();
      for (let i = 0; i < won.length; i += 500) {
        const part = won.slice(i, i + 500).map((l) => l.id);
        db.prepare(`SELECT * FROM orders WHERE lead_id IN (${part.map(() => '?').join(',')}) AND COALESCE(completion_status, '') <> 'cancelled'`).all(...part)
          .forEach((o) => { if (!byLead.has(o.lead_id)) byLead.set(o.lead_id, []); byLead.get(o.lead_id).push(o); });
      }
      won.forEach((l) => {
        const os = byLead.get(l.id) || [];
        l.money_state = !os.length ? 'no_order' : os.every((o) => ob.orderPayable(o) > 0 && ob.balanceDue(o, ob.paymentsReceived(o.id)) <= tol) ? 'paid' : 'due';
      });
    }
  } catch (_) { /* the list still loads */ }
  if (req.query.machine_type) rows = rows.filter((l) => l.machine_type === String(req.query.machine_type).toUpperCase());
  // Export enquiries. is_export is a plain mark on the lead; these filters only narrow which
  // marked leads a view shows. They never re-classify a lead and never change its owner.
  if (req.query.is_export === '1') rows = rows.filter((l) => Number(l.is_export) === 1);
  if (req.query.is_export === '0') rows = rows.filter((l) => Number(l.is_export) !== 1);
  if (req.query.country) rows = rows.filter((l) => l.country && l.country.toLowerCase() === req.query.country.toLowerCase());
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  if (search) {
    rows = rows.filter((lead) => [lead.id, lead.name, lead.company, lead.phone, lead.email,
      lead.source, lead.source_detail, lead.product, lead.state, lead.city, lead.machine_type, lead.machine_type_label]
      .some((value) => String(value || '').toLowerCase().includes(search)));
  }

  const total = rows.length;
  const pageRequested = req.query.page !== undefined || req.query.page_size !== undefined;
  if (pageRequested) {
    const allowedSort = new Set(['id', 'name', 'company', 'created_at', 'status', 'callback_at']);
    const sortBy = allowedSort.has(req.query.sort) ? req.query.sort : 'created_at';
    const direction = req.query.direction === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const left = a[sortBy] ?? '';
      const right = b[sortBy] ?? '';
      if (typeof left === 'number' || typeof right === 'number') return (Number(left) - Number(right)) * direction;
      return String(left).localeCompare(String(right), undefined, { numeric: true }) * direction;
    });
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.page_size, 10) || 25));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
    const data = rows.slice((page - 1) * pageSize, page * pageSize).map(withOwnerName);
    try { require('../services/contact-status').decorate(data); } catch (_) { /* the status chip is optional */ }
    return res.json({ data, total, page, page_size: pageSize, total_pages: totalPages });
  }
  const list = rows.map(withOwnerName);
  try { require('../services/contact-status').decorate(list); } catch (_) { /* the status chip is optional */ }
  res.json(list);
});

// GET /api/leads/export-queue — the Export Leads view's own summary header.
//
// The "export owner" is a pending management decision exposed as a setting, so this endpoint
// reports which of the two states is active rather than assuming one:
//   - export_owner_id set   -> that person is accountable; the queue counts their export leads.
//   - export_owner_id empty -> nobody has claimed it, so it falls back to the CURRENT TRIAGE
//     QUEUE (export leads sitting unowned, exactly where they already are today).
// Either way nothing is assigned here; this is read-only.
// ---- B-4 duplicate review & SP-18 customer history (services/lead-duplicates.js) ----------
// Matches on normalised phone OR GST number are flagged for a human; nothing is merged.
router.get('/duplicate-flags', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const { listFlags, canReview } = require('../services/lead-duplicates');
  const status = ['open', 'duplicate', 'not_duplicate', 'all'].includes(req.query.status) ? req.query.status : 'open';
  res.json({ flags: listFlags(req.user, isLeadVisible, { status }), can_review: canReview(req.user) });
});

router.post('/duplicate-flags/:id/review', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const { reviewFlag } = require('../services/lead-duplicates');
  const result = reviewFlag(Number(req.params.id), req.user, req.body?.decision, req.body?.note, isLeadVisible);
  if (result.status !== 200) return res.status(result.status).json({ error: result.error });
  audit(req.user.id, 'lead_duplicate_reviewed', 'lead', result.flag.lead_id, { flag_id: result.flag.id, matched_lead_id: result.flag.matched_lead_id, decision: result.flag.status });
  res.json(result.flag);
});

// ---- D1: "details missing" enquiries (no product or no city) ------------------------------
router.get('/details-missing', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const intake = require('../services/lead-details-intake');
  res.json({ leads: intake.listDetailsMissing(req.user), config: intake.getConfig(), can_complete: intake.canComplete(req.user) });
});

router.get('/export-queue', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const all = readVisibleLeads(req.user, 'rowid');
  const exportLeads = all.filter((l) => Number(l.is_export) === 1);
  const owner = getExportOwner();

  const matchesOwner = (l) => (owner ? l.owner_id === owner.id : (l.owner_id == null));
  const inQueue = exportLeads.filter(matchesOwner);

  res.json({
    export_owner: owner,
    export_owner_id: owner ? owner.id : null,
    using_triage_queue: !owner,
    total_export_leads: exportLeads.length,
    queue_count: inQueue.length,
    unowned_count: exportLeads.filter((l) => l.owner_id == null).length,
    by_country: Object.entries(
      exportLeads.reduce((acc, l) => {
        const key = l.country || 'Not set';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    ).map(([country, count]) => ({ country, count })).sort((a, b) => b.count - a.count),
    leads: inQueue.map(withOwnerName).sort((a, b) => b.created_at - a.created_at),
  });
});

// GET /api/leads/today-summary — Dashboard's daily glance: new leads captured today and
// reminder calls due today, both already scoped correctly by visibleLeadsFilter (an individual
// contributor sees their own; a State Head/Branch Head/Sales Manager sees their whole
// state/branch, same as everywhere else in the app). Calls made today needs its own scoping
// rule though: an individual contributor's number should be calls *they* made (lead_actions.user_id),
// but a management tier isn't the one dialing — "calls made today" for them means their team's
// total call activity across every lead they can see, not their own (near-zero) personal count.
router.get('/today-summary', (req, res) => {
  if (!checkModulePermission(req.user, 'enquiries_leads', 'V')) {
    return res.json({ new_leads_today: 0, calls_today: 0, reminders_today: 0, scope: 'none' });
  }
  const { start: startTs, end: endTs } = getKolkataDayBounds(new Date());

  const leads = readVisibleLeads(req.user, 'rowid').filter(isSalesEnquiry);
  const newLeadsToday = leads.filter((l) => l.created_at >= startTs && l.created_at <= endTs).length;
  const canViewFollowups = checkModulePermission(req.user, 'calls_whatsapp_followups', 'V');
  const remindersToday = canViewFollowups
    ? leads.filter((l) => l.callback_at && l.callback_at >= startTs && l.callback_at <= endTs && !['won', 'lost'].includes(l.status)).length
    : 0;

  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  let callsToday;
  if (!canViewFollowups) {
    callsToday = 0;
  } else if (isManagement) {
    const leadIds = leads.map((l) => l.id);
    callsToday = leadIds.length
      ? db.prepare(`SELECT COUNT(*) as c FROM lead_actions WHERE type = 'call' AND created_at >= ? AND created_at <= ? AND lead_id IN (${leadIds.map(() => '?').join(',')})`)
        .get(startTs, endTs, ...leadIds).c
      : 0;
  } else {
    callsToday = db.prepare(`SELECT COUNT(*) as c FROM lead_actions WHERE type = 'call' AND user_id = ? AND created_at >= ? AND created_at <= ?`)
      .get(req.user.id, startTs, endTs).c;
  }

  res.json({ new_leads_today: newLeadsToday, calls_today: callsToday, reminders_today: remindersToday, scope: isManagement ? 'team' : 'me' });
});

// Shared source of truth for engagement state across CRM
function getLeadEngagementState(lead) {
  if (!lead) {
    return {
      code: 'UNKNOWN',
      label: 'Unknown',
      badgeClass: 'badge',
      slaState: 'none',
      slaLabel: '—',
      nextAction: 'None',
      nextActionClass: 'badge',
    };
  }

  const status = (lead.status || 'new').toLowerCase();
  const disp = lead.disposition || null;
  const now = Date.now();
  const hasContacted = Boolean(lead.first_contacted_at || disp);

  // 1. Order Won
  if (status === 'won') {
    return {
      code: 'WON',
      label: 'Order Won',
      badgeClass: 'badge won',
      slaState: 'completed',
      slaLabel: '✓ Won',
      nextAction: 'TRACK ORDER',
      nextActionClass: 'badge won',
    };
  }

  // 2. Lost
  // Batch 1 (11 Dec 2026): a wrong number keeps the enquiry open (status stays 'contacted' on the server); it is a
  // contact problem to verify, not a lost sale.
  if (disp === 'wrong_number' && status !== 'lost') {
    return {
      code: 'NUMBER_TO_VERIFY',
      label: 'Number to verify',
      badgeClass: 'badge warning',
      slaState: 'responded',
      slaLabel: 'Number to verify',
      nextAction: 'VERIFY NUMBER',
      nextActionClass: 'badge due',
    };
  }

  if (status === 'lost' || disp === 'not_interested') {
    return {
      code: 'LOST',
      label: 'Lost / Closed',
      badgeClass: 'badge lost',
      slaState: 'closed',
      slaLabel: 'Closed',
      nextAction: 'ARCHIVED',
      nextActionClass: 'badge',
    };
  }

  // 3. Not Contacted at all
  if (!hasContacted) {
    let slaState = 'normal';
    let slaLabel = 'Within SLA';
    const deadline = lead.sla_deadline || (lead.assigned_at && lead.sla_hours ? (lead.assigned_at + lead.sla_hours * 3600000) : null);
    if (deadline) {
      const remaining = deadline - now;
      if (lead.sla_breached || remaining <= 0) {
        slaState = 'breached';
        const overdueH = Math.max(1, Math.round(Math.abs(remaining) / 3600000));
        slaLabel = `Breached ${overdueH}h ago`;
      } else if (remaining <= 3600000) {
        slaState = 'urgent';
        const remM = Math.max(1, Math.round(remaining / 60000));
        slaLabel = `⚠ ${remM}m left`;
      } else {
        const remH = Math.round(remaining / 3600000);
        slaLabel = `${remH}h left`;
      }
    } else {
      slaLabel = 'Pending First Contact';
    }

    return {
      code: 'NOT_CONTACTED',
      label: 'Not Contacted',
      badgeClass: 'badge new',
      slaState: slaState,
      slaLabel: slaLabel,
      nextAction: slaState === 'breached' ? 'CALL CUSTOMER (URGENT)' : 'CALL CUSTOMER',
      nextActionClass: slaState === 'breached' ? 'badge overdue' : 'badge active',
    };
  }

  // 4. Contact Attempted (RNR, Switched Off, Not Reachable, Busy)
  const NO_CONNECT = ['rnr', 'switched_off', 'not_reachable', 'no_answer', 'busy_callback'];
  if (disp && NO_CONNECT.includes(disp)) {
    const isOverdue = lead.callback_at && lead.callback_at <= now;
    return {
      code: 'CONTACT_ATTEMPTED',
      label: DISPOSITIONS[disp]?.label || 'Contact Attempted',
      badgeClass: 'badge warning',
      slaState: 'responded',
      slaLabel: '✓ Contact Attempted',
      nextAction: isOverdue ? 'RETRY CALL (OVERDUE)' : (lead.callback_at ? 'RETRY CALL SCHEDULED' : 'RETRY CALL'),
      nextActionClass: isOverdue ? 'badge overdue' : 'badge due',
    };
  }

  // 5. Follow-up Required / Callback Scheduled
  if (disp === 'callback' || disp === 'interested_followup' || disp === 'followup_required' || disp === 'will_buy_later') {
    const isOverdue = lead.callback_at && lead.callback_at <= now;
    return {
      code: 'FOLLOWUP_REQUIRED',
      label: DISPOSITIONS[disp]?.label || 'Follow-up Required',
      badgeClass: 'badge info',
      slaState: 'responded',
      slaLabel: '✓ Responded',
      nextAction: isOverdue ? 'OVERDUE CALLBACK' : 'FOLLOW UP',
      nextActionClass: isOverdue ? 'badge overdue' : 'badge info',
    };
  }

  // 6. Quotation Requested / TIDS
  if (disp === 'quote_required' || disp === 'quotation_requested' || status === 'quoted') {
    return {
      code: 'QUOTATION_REQUESTED',
      label: 'Quotation Requested',
      badgeClass: 'badge purple',
      slaState: 'responded',
      slaLabel: '✓ Responded',
      nextAction: 'COMPLETE TIDS / SEND QUOTE',
      nextActionClass: 'badge purple',
    };
  }

  // 7. Connected / Interested generic
  return {
    code: 'CONNECTED',
    label: DISPOSITIONS[disp]?.label || 'Connected',
    badgeClass: 'badge active',
    slaState: 'responded',
    slaLabel: '✓ Responded',
    nextAction: 'QUALIFY & ADVANCE',
    nextActionClass: 'badge active',
  };
}

// GET /api/leads/my-work — "what should I do right now", categorized and pre-sorted
// overdue-first within each bucket. Every bucket is derived from real rows already visible to
// this user (visibleLeadsFilter, the same scoping every other list endpoint uses) — nothing
// here is a separate data source, just a different lens on leads/tasks/quotations.
// Days off of the signed-in employee, for the call dates the CRM sets by itself (B14).
router.get('/working-days', (req, res) => {
  res.json({ off: require('../services/working-days').upcomingOff(req.user.id, 45) });
});
router.get('/my-work', (req, res) => {
  if (!checkModulePermission(req.user, 'enquiries_leads', 'V')) {
    return res.json({
      overdue_calls: [], calls_due_now: [], new_leads: [], sla_at_risk: [],
      overdue_followups: [], followups_due_today: [], quotations_awaiting_followup: [],
      orders_requiring_followup: [], first_contact_overdue: [],
      completed_today: [],
    });
  }
  const now = Date.now();
  const { date: today, start: todayStartTs } = getKolkataDayBounds(new Date(now));

  const leads = readVisibleLeads(req.user, 'rowid').map(withOwnerName);
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const openLeads = leads.filter((l) => !['won', 'lost'].includes(l.status));

  const overdueCalls = openLeads.filter((l) => l.callback_at && l.callback_at < todayStartTs).sort((a, b) => a.callback_at - b.callback_at);
  const callsDueNow = openLeads.filter((l) => l.callback_at && l.callback_at >= todayStartTs && l.callback_at <= now).sort((a, b) => a.callback_at - b.callback_at);
  const newLeads = openLeads.filter((l) => !l.disposition && !l.first_contacted_at).sort((a, b) => (a.created_at || 0) - (b.created_at || 0));

  // 13 Dec 2026 (SE corrections D2): missed first contacts, by the same rule managers are alerted on (the first-contact
  // SLA cycle is 'overdue' until a valid customer contact). Only the enquiry's current assignment counts.
  let firstContactOverdue = [];
  try {
    require('../services/lead-first-contact-sla').ensureSchema();
    const byLead = new Map(db.prepare("SELECT lead_id, owner_id, assigned_at, deadline_at, escalation_level FROM lead_first_contact_sla_cycles WHERE status = 'overdue'").all()
      .map((c) => [`${c.lead_id}|${c.owner_id}|${c.assigned_at}`, c]));
    firstContactOverdue = openLeads.filter((l) => l.disposition !== 'wrong_number').map((l) => {
      const c = byLead.get(`${l.id}|${l.owner_id}|${Number(l.assigned_at) || 0}`);
      return c ? { lead_id: l.id, name: l.name, company: l.company, phone: l.phone, owner_id: l.owner_id, owner_name: l.owner_name, deadline_at: c.deadline_at,
        overdue_minutes: Math.max(0, Math.round((now - c.deadline_at) / 60000)), escalation_level: c.escalation_level || null } : null;
    }).filter(Boolean).sort((a, b) => a.deadline_at - b.deadline_at);
  } catch (_) { firstContactOverdue = []; }

  const slaAtRisk = openLeads.filter((l) => {
    if (l.first_contacted_at || l.disposition) return false;
    const deadline = l.sla_deadline || (l.assigned_at && l.sla_hours ? l.assigned_at + l.sla_hours * 3600000 : null);
    if (!deadline) return false;
    return l.sla_breached || (deadline - now) <= 3600000;
  });

  const tasks = checkModulePermission(req.user, 'calls_whatsapp_followups', 'V') ? db.prepare(`
    SELECT t.*, l.name as lead_name, l.phone as lead_phone FROM tasks t
    LEFT JOIN leads l ON l.id = t.lead_id WHERE t.status IN ('open', 'scheduled')
  `).all().filter((t) => visibleLeadIds.has(t.lead_id) || t.owner_id === req.user.id || t.assigned_to === req.user.id) : [];
  const overdueFollowups = tasks.filter((t) => t.due_date && t.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const followupsDueToday = tasks.filter((t) => t.due_date === today);

  const quotes = checkModulePermission(req.user, 'quotations', 'V') ? db.prepare(`
    SELECT q.*, l.name as lead_name, l.phone as lead_phone FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id WHERE q.status NOT IN ('won', 'rejected', 'expired')
  `).all().filter((q) => visibleLeadIds.has(q.lead_id) || q.created_by === req.user.id) : [];
  const quotationsAwaitingFollowup = quotes.filter((q) => q.status === 'sent' || q.status === 'draft' || (q.next_followup_at && q.next_followup_at <= now));

  const orders = checkModulePermission(req.user, 'order_management', 'V') ? db.prepare(`
    SELECT o.*, l.name as lead_name, l.phone as lead_phone FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id WHERE o.stage NOT IN ('Installed') OR o.payment_status != 'paid'
  `).all().filter((o) => visibleLeadIds.has(o.lead_id)) : [];

  const customerResponses = checkModulePermission(req.user, 'calls_whatsapp_followups', 'V') ? db.prepare(`
    SELECT a.*, l.name AS lead_name, l.phone AS lead_phone, l.product AS lead_item,
      u.name AS response_assignee_name, actor.name AS response_by_name
    FROM lead_actions a JOIN leads l ON l.id = a.lead_id
    LEFT JOIN users u ON u.id = a.response_assignee_id
    LEFT JOIN users actor ON actor.id = a.user_id
    WHERE a.customer_response IS NOT NULL AND a.response_status IN ('awaiting_action','in_progress')
    ORDER BY COALESCE(a.communication_at, a.created_at) ASC, a.id ASC
  `).all().filter((r) => visibleLeadIds.has(r.lead_id) && (r.response_assignee_id === req.user.id || visibleLeadIds.has(r.lead_id))) : [];
  const quotationRequests = customerResponses.filter((r) => r.customer_response === 'wants_quotation'
    && !db.prepare('SELECT 1 FROM quotations WHERE lead_id = ? AND created_at >= ? LIMIT 1').get(r.lead_id, r.communication_at || r.created_at));
  const technicalClarifications = customerResponses.filter((r) => r.customer_response === 'technical_clarification');
  const quotationsAwaitingCustomerResponse = quotes.filter((q) => ['sent','viewed'].includes(String(q.status || '').toLowerCase()) && !String(q.customer_response || '').trim());

  // A read-only, same-day view of work this employee actually completed. Reuse the existing
  // action, task, visit and quotation-send records; do not infer completion from a lead stage.
  // Each source retains its own permission and lead visibility checks.
  const completedToday = [];
  const { end: todayEndTs } = getKolkataDayBounds(new Date(now));
  if (checkModulePermission(req.user, 'calls_whatsapp_followups', 'V')) {
    const actions = db.prepare(`SELECT a.id, a.lead_id, a.type, a.notes, a.communication_at, a.created_at,
      l.name AS lead_name, l.company AS lead_company
      FROM lead_actions a JOIN leads l ON l.id = a.lead_id
      WHERE a.user_id = ?
        AND COALESCE(a.communication_at, a.created_at) >= ? AND COALESCE(a.communication_at, a.created_at) <= ?`)
      .all(req.user.id, todayStartTs, todayEndTs).filter((a) => visibleLeadIds.has(a.lead_id));
    actions.forEach((a) => completedToday.push({
      id: a.id, lead_id: a.lead_id, lead_name: a.lead_company && a.lead_company !== a.lead_name ? `${a.lead_name} · ${a.lead_company}` : a.lead_name,
      record_type: 'activity', activity_type: a.type, title: `${String(a.type || 'Activity').replace(/_/g, ' ')} logged`,
      detail: a.notes || '', completed_at: a.communication_at || a.created_at,
    }));
    const tasksDone = db.prepare(`SELECT t.id, t.lead_id, t.type, t.outcome, t.completed_at,
      l.name AS lead_name, l.company AS lead_company FROM tasks t JOIN leads l ON l.id = t.lead_id
      WHERE t.completed_by = ? AND t.status IN ('completed','done') AND t.completed_at >= ? AND t.completed_at <= ?
        `)
      .all(req.user.id, todayStartTs, todayEndTs).filter((t) => visibleLeadIds.has(t.lead_id));
    tasksDone.forEach((t) => completedToday.push({
      id: t.id, lead_id: t.lead_id, lead_name: t.lead_company && t.lead_company !== t.lead_name ? `${t.lead_name} · ${t.lead_company}` : t.lead_name,
      record_type: 'task', activity_type: t.type, title: `${String(t.type || 'Task').replace(/_/g, ' ')} completed`,
      detail: t.outcome || '', completed_at: t.completed_at,
    }));
  }
  if (checkModulePermission(req.user, 'quotations', 'V')) {
    const sends = db.prepare(`SELECT s.id, s.quotation_id, s.channel, s.delivery_status, s.created_at,
      q.lead_id, q.id AS quote_no, l.name AS lead_name, l.company AS lead_company
      FROM quotation_sends s JOIN quotations q ON q.id = s.quotation_id JOIN leads l ON l.id = q.lead_id
      WHERE s.sent_by = ? AND s.created_at >= ? AND s.created_at <= ?`)
      .all(req.user.id, todayStartTs, todayEndTs).filter((s) => visibleLeadIds.has(s.lead_id));
    sends.forEach((s) => completedToday.push({
      id: s.id, lead_id: s.lead_id, lead_name: s.lead_company && s.lead_company !== s.lead_name ? `${s.lead_name} · ${s.lead_company}` : s.lead_name,
      record_type: 'quotation', quotation_id: s.quotation_id, quotation_no: s.quote_no, title: 'Quotation sent',
      detail: `${s.channel || 'Customer'}${s.delivery_status ? ` · ${s.delivery_status}` : ''}`, completed_at: s.created_at,
    }));
  }
  if (checkModulePermission(req.user, 'enquiries_leads', 'V')) {
    try {
      const visits = db.prepare(`SELECT v.id, v.lead_id, v.item, v.purpose, v.check_out_at,
        l.name AS lead_name, l.company AS lead_company FROM service_visits v JOIN leads l ON l.id = v.lead_id
        WHERE v.owner_id = ? AND v.visit_type = 'sales_field' AND v.status = 'completed'
          AND v.check_out_at >= ? AND v.check_out_at <= ?`)
        .all(req.user.id, todayStartTs, todayEndTs).filter((v) => visibleLeadIds.has(v.lead_id));
      visits.forEach((v) => completedToday.push({
        id: v.id, lead_id: v.lead_id, lead_name: v.lead_company && v.lead_company !== v.lead_name ? `${v.lead_name} · ${v.lead_company}` : v.lead_name,
        record_type: 'visit', title: 'Customer visit completed', detail: v.purpose || v.item || '', completed_at: v.check_out_at,
      }));
    } catch (_) { /* Older installations may not yet have sales-field visit columns. */ }
  }
  completedToday.sort((a, b) => Number(b.completed_at || 0) - Number(a.completed_at || 0));

  res.json({
    overdue_calls: overdueCalls,
    first_contact_overdue: firstContactOverdue,
    calls_due_now: callsDueNow,
    new_leads: newLeads,
    sla_at_risk: slaAtRisk,
    overdue_followups: overdueFollowups,
    followups_due_today: followupsDueToday,
    quotations_awaiting_followup: quotationsAwaitingFollowup,
    orders_requiring_followup: orders,
    customer_responses_pending: customerResponses,
    pending_technical_clarifications: technicalClarifications,
    quotations_to_prepare: quotationRequests,
    quotations_awaiting_customer_response: quotationsAwaitingCustomerResponse,
    completed_today: completedToday.slice(0, 50),
  });
});

// GET /api/leads/pin-lookup/:pin - what a PIN code tells the New Enquiry form (20 Nov 2026): state, today's city name,
// district and the localities (areas) of that PIN, from the offline India place data. 404 when the PIN is unknown.
router.get('/pin-lookup/:pin', (req, res) => {
  const places = require('../services/india-places');
  const pin = places.cleanPin(req.params.pin);
  if (!pin) return res.status(400).json({ error: 'Enter the PIN code as 6 digits, e.g. 570018' });
  const info = places.pinInfo(pin);
  if (!info) return res.status(404).json({ error: `PIN code ${pin} was not found. Type the city yourself.` });
  res.json({ ...info, state: canonicalState(info.state) || info.state });
});

// Batch 1 (11 Dec 2026): sources that only arrive through an integration or ad platform. A Sales Engineer typing an
// enquiry in by hand cannot label it as one of these (it would look like an automatically received provider lead);
// they choose how the customer actually reached them and may name the platform in "Source detail".
// Automatic-only sources now come from the Super Admin source settings (routes/settings.js manualSourceProblem).

// GET /api/leads/location-options - verified operating states and their verified cities (read-only), so New Enquiry
// can offer the same city list that assignment checks against.
router.get('/location-options', requireModulePermission('enquiries_leads', 'C'), (req, res) => {
  try { const st = require('./settings'); res.json({ ...require('../services/verified-india-locations').options(), provider_only_sources: st.automaticOnlySourcesFor(req.user), sources: st.getEnquirySources().filter((s) => s.active).map((s) => ({ name: s.name, entry: s.entry, detail_required: s.detail_required })) }); }
  catch (_) { res.status(500).json({ error: 'Could not load the city list. Try again.' }); }
});

// GET /api/leads/eligible-engineers-preview?state=&city=&product= (13 Dec 2026, New Enquiry "Assign to a specific
// Sales Engineer"): the same eligible list as GET /:id/eligible-engineers, for an enquiry that is not saved yet.
// Read-only; same roles and right as the Assign window, and only for a state inside the caller's own scope.
router.get('/eligible-engineers-preview', requireTier(...MANAGEMENT_TIERS, 'inside_sales', 'crm_admin'), requireModulePermission('lead_assignment', 'V'), (req, res) => {
  const state = canonicalState(String(req.query.state || '').trim());
  const city = String(req.query.city || '').trim();
  // An empty machine is saved as "Not Sure / Need Guidance" for a sales enquiry, so preview that rule.
  const product = String(req.query.product || '').trim() || require('../services/assignment-policy').NOT_SURE;
  if (!state) return res.json({ engineers: [], reason: 'Choose the state first.' });
  const probe = { state, city, branch: branchForState(state), owner_id: null };
  if (req.user.role !== 'admin' && req.user.tier !== 'super_admin' && !managementScopeAllows(req.user, state, probe)) {
    return res.status(403).json({ error: 'This state is outside your assignment scope' });
  }
  const policy = require('../services/assignment-policy');
  const ids = stateSalesStaffIds(state, city, product || null);
  const openCount = (id) => db.prepare("SELECT COUNT(*) AS c FROM leads WHERE owner_id = ? AND status NOT IN ('won', 'lost')").get(id).c;
  // 13 Dec 2026 (owner feedback): the picker lists every Sales Engineer who covers the state. Only eligible engineers
  // who are available now can be chosen (the server checks again on save); the others show why not.
  const today = getTodayKolkataISO();
  const availabilityWhy = (id) => {
    const u = db.prepare('SELECT is_active, availability_status FROM users WHERE id = ?').get(id) || {};
    if (Number(u.is_active) !== 1) return 'Account inactive';
    const att = db.prepare('SELECT status FROM attendance WHERE user_id = ? AND work_date = ?').get(id, today);
    if (!att) return 'Not checked in today';
    if (att.status === 'checked_out') return 'Checked out for today';
    if (att.status === 'on_break') return 'On break';
    if (u.availability_status && u.availability_status !== 'Active') return u.availability_status;
    return 'On leave or not available now';
  };
  const roster = policy.stateRoster({ state, city, product }).map((e) => {
    const available = e.eligible && Boolean(pickLeastLoadedStaff(null, [e.id]));
    return { id: e.id, name: e.name, open_leads_count: openCount(e.id), selectable: available,
      why_not: e.eligible ? (available ? null : availabilityWhy(e.id)) : e.why_not };
  }).sort((a, b) => Number(b.selectable) - Number(a.selectable) || a.open_leads_count - b.open_leads_count || String(a.name).localeCompare(String(b.name)));
  const list = roster.filter((e) => e.selectable).map(({ id, name, open_leads_count }) => ({ id, name, open_leads_count }));
  const why = list.length ? null : (ids.length ? 'No eligible Sales Engineer is checked in and Active right now. Use automatic assignment: the enquiry waits in the Unassigned queue and is retried.'
    : policy.eligibility({ state, city, product: product || null }).why);
  res.json({ engineers: list, roster, reason: why, state_level_fallback: policy.stateFallbackEnabled() });
});

// POST /api/leads/self-assign-check - read-only: would a new enquiry with this state / city / PIN / product be given to
// the signed-in Sales Engineer? Uses the same coverage, attendance and availability rules as POST /api/leads (no write).
router.post('/self-assign-check', requireModulePermission('enquiries_leads', 'C'), (req, res) => {
  if (req.user.tier !== 'sales_engineer') return res.json({ applies: false });
  const places = require('../services/india-places');
  const b = req.body || {};
  const pincode = places.cleanPin(b.pincode);
  if (b.pincode && String(b.pincode).trim() && !pincode) return res.json({ applies: true, eligible: false, field: 'pincode', reason: 'Enter the PIN code as 6 digits, e.g. 570018' });
  const pinInfo = places.pinInfo(pincode);
  if (pinInfo && b.state && canonicalState(b.state) && canonicalState(pinInfo.state) && canonicalState(pinInfo.state) !== canonicalState(b.state)) {
    return res.json({ applies: true, eligible: false, field: 'pincode', reason: `PIN code ${pincode} is in ${pinInfo.state}, not ${canonicalState(b.state)}. Check the PIN code or the state.` });
  }
  const state = canonicalState(b.state) || (!b.state && pinInfo ? canonicalState(pinInfo.state) : null);
  const city = String(b.city || '').trim() || (pinInfo && pinInfo.city) || '';
  const lead = { state, city, product: b.product || null };
  const location = require('../services/verified-india-locations').inspect({ city, state, pincode });
  const coverage = require('../services/sales-engineer-coverage');
  const why = coverage.explainIneligible(req.user.id, state, city, lead);
  const field = !state ? 'state' : !city ? 'city' : why && /not a verified city/.test(why) ? 'city' : why && /product/.test(why) ? 'product' : why ? 'coverage' : null;
  // Decision 3.1: outside the engineer's territory or machine coverage it can still be sent to the Enquiry Desk.
  if (why) return res.json({ applies: true, eligible: false, field, reason: why, location, can_send_to_desk: !!state && ['city', 'product', 'coverage'].includes(field) });
  const chosen = require('../services/lead-assignment').target(lead, req.user.id);
  if (!chosen) return res.json({ applies: true, eligible: false, field: 'attendance', reason: selfCreateRefusal(lead, req.user.id), location });
  res.json({ applies: true, eligible: true, field: null, reason: null, location });
});

// GET /api/leads/lookup-phone — Search existing customer / lead records by phone number or name
router.get('/lookup-phone', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const rawQuery = req.query.phone || req.query.q;
  if (!rawQuery || typeof rawQuery !== 'string' || !rawQuery.trim()) {
    return res.status(400).json({ error: 'Phone number or search query is required' });
  }
  const trimmed = rawQuery.trim();
  const normalized = normalizePhone(trimmed);

  const leads = db.prepare(`
    SELECT l.*, u.name AS owner_name, po.name AS previous_owner_name
    FROM leads l
    LEFT JOIN users u ON u.id = l.owner_id
    LEFT JOIN users po ON po.id = l.previous_owner_id
    WHERE (l.phone = ? OR l.phone = ? OR l.phone LIKE ? OR lower(l.name) LIKE ? OR lower(l.company) LIKE ?)
    ORDER BY l.created_at DESC
    LIMIT 10
  `).all(normalized || trimmed, trimmed, `%${trimmed}%`, `%${trimmed.toLowerCase()}%`, `%${trimmed.toLowerCase()}%`);

  const visible = visibleLeadsFilter(leads, req.user);
  const recentDupe = normalized ? findRecentDuplicateByPhone(normalized) : null;

  res.json({
    found: visible.length > 0,
    count: visible.length,
    leads: visible.map((l) => ({
      ...l,
      disposition_label: l.disposition ? (DISPOSITIONS[l.disposition]?.label || l.disposition) : null,
    })),
    recent_duplicate: !!recentDupe,
    // An open enquiry for this phone that the user cannot open (another salesman's): only who has it and since when.
    recent_lead: recentDupe ? (isLeadVisible(recentDupe, req.user) ? withOwnerName(recentDupe)
      : { id: recentDupe.id, status: recentDupe.status, created_at: recentDupe.created_at, owner_name: (withOwnerName(recentDupe) || {}).owner_name || null, visible: false }) : null,
  });
});

// POST /api/leads  - capture a new enquiry (stage 1/2)
router.post('/', requireModulePermission('enquiries_leads', 'C'), (req, res) => {
  // Dealer portal (spec 2.18): a dealer registers opportunities only for their own dealership. The dealership, source
  // and routing are fixed by the server (never taken from the request) and a duplicate reveals no other customer.
  const isDealerUser = ['dealer', 'dealer_partner'].includes(req.user.tier);
  if (isDealerUser) {
    req.body = { ...req.body, dealer_id: req.user.dealer_id, source: 'Dealer / Distributor', campaign_id: null, owner_id: undefined, allow_duplicate: !!req.dealerRepeat, force_new: false };
    // 19 Dec 2026 (D-1): `req.dealerRepeat` is set only by routes/dealer-portal.js after its own returning-customer check
    // (the dealer's OWN earlier enquiry); a body field can never set it.
    delete req.body.owner_id;
    // 25 Nov 2026 (Dealer review): Super Admin rule (Setup → Operations rules) - new registrations only while the dealer
    // agreement is valid and only for the dealership's authorised products (when any are set).
    let enforce = false;
    try { enforce = require('../services/ops-rules').getRules().dealer_enforce_agreement; } catch (_) { enforce = false; }
    if (enforce) {
      const dl = db.prepare('SELECT agreement_end_date, assigned_products FROM dealers WHERE id = ?').get(req.user.dealer_id) || {};
      const end = Number(dl.agreement_end_date) || null;
      if (end && end < Date.now()) return res.status(403).json({ error: 'Your dealer agreement has ended. Contact your Technopac sales manager to renew it before registering new enquiries.', code: 'DEALER_AGREEMENT_ENDED' });
      const allowed = String(dl.assigned_products || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
      const prod = String(req.body.product || '').trim().toLowerCase();
      if (allowed.length && !allowed.includes('all products') && !allowed.includes(prod)) return res.status(403).json({ error: `Your dealership is authorised for: ${String(dl.assigned_products).trim()}. Ask your Technopac sales manager for other products.`, code: 'DEALER_PRODUCT_NOT_AUTHORISED' });
    }
  }
  // 11 Dec 2026 (owner decision): Inside Sales does not call customers, so it cannot record a call outcome, call-back
  // or next action while entering an enquiry (that would create a call record and stop the engineer's first-contact timer).
  if (req.user.tier === 'inside_sales' && ['disposition', 'callback_at', 'next_action'].some((k) => req.body[k] !== undefined && req.body[k] !== null && req.body[k] !== '')) {
    return res.status(403).json({ error: 'Inside Sales records the enquiry only. The call outcome is recorded by the Sales Engineer who calls the customer.', code: 'INSIDE_SALES_ACTIVITY_READ_ONLY' });
  }
  const {
    name, phone, email, company, source, source_detail, product, state, city: cityRaw, notes,
    dealer_id, campaign_id, allow_duplicate, force_new,
    call_direction, disposition, callback_at, next_action, call_notes,
  } = req.body;
  const { normalizeGst, isValidGstin } = require('../services/lead-duplicates');
  const gstNumber = normalizeGst(req.body.gst_number);
  if (gstNumber && !isValidGstin(gstNumber)) return res.status(400).json({ error: 'Enter a valid 15-character GSTIN' });
  if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'Customer name is required' });
  if (email && (typeof email !== 'string' || !isValidEmail(email))) return res.status(400).json({ error: 'Enter a valid email address' });
  // Final completion (11 Dec 2026, decision 3.3): a typed-in enquiry needs a way to reach the customer - a valid phone
  // number OR a valid e-mail (not both). Provider captures that lack both go to Failed captures (enquiry-capture-failures).
  { const digitsOnly = String(phone || '').replace(/\D/g, '');
    const phoneOk = digitsOnly.length >= 7 && digitsOnly.length <= 15;
    if (phone && String(phone).trim() && !phoneOk) return res.status(400).json({ error: 'Enter the phone number with 10 digits (7 to 15 digits for landline or international numbers).', code: 'PHONE_INVALID', field: 'phone' });
    if (!phoneOk && !(email && String(email).trim())) return res.status(400).json({ error: 'Enter the customer\'s phone number or e-mail address, so the customer can be reached.', code: 'CONTACT_REQUIRED', field: 'phone' }); }

// Customer PIN code: optional; fills a missing state / city before strict structured coverage is checked.
  const places = require('../services/india-places');
  const pincode = places.cleanPin(req.body.pincode);
  if (req.body.pincode && String(req.body.pincode).trim() && !pincode) return res.status(400).json({ error: 'Enter the PIN code as 6 digits, e.g. 570018' });
  const pinInfo = places.pinInfo(pincode);
  let city = (cityRaw && String(cityRaw).trim()) ? cityRaw : (pinInfo && pinInfo.city ? pinInfo.city : cityRaw);
  let finalState = canonicalState(state) || (!state && pinInfo ? canonicalState(pinInfo.state) : null);
  // 13 Dec 2026 (startup automation brief s10): reliable location identification from the verified master only - a
  // unique verified city gives the state, a verified PIN gives city + state, a verified spelling variation is
  // standardised. Conflicts are never overwritten: the enquiry is kept and goes to Location Verification.
  const policy = require('../services/assignment-policy');
  policy.ensureSchema();
  const submittedLocation = { city: cityRaw ? String(cityRaw).trim() : null, state: state ? String(state).trim() : null, pincode: pincode || null };
  const locResolved = policy.resolveLocation({ city: cityRaw, state: state || finalState, pincode });
  if (locResolved.ok) {
    if (!finalState) finalState = locResolved.state;
    if (locResolved.city) city = locResolved.city;
  }
  if (pinInfo && state && canonicalState(state) && canonicalState(pinInfo.state) && canonicalState(pinInfo.state) !== canonicalState(state)) {
    return res.status(400).json({ error: `PIN code ${pincode} is in ${pinInfo.state}, not ${canonicalState(state)}. Check the PIN code or the state.` });
  }
  if (!finalState && source !== 'Phone Call') {
    return res.status(400).json({ error: 'Select one of Technopac\'s operating branch states' });
  }
  // Batch 1 (11 Dec 2026): a hand-entered enquiry cannot pose as an automatically received provider lead.
  // Final completion (decision 3.5): the Super Admin source settings (automatic-only / manual / both, active, detail).
  if (!isDealerUser) {
    const bad = require('./settings').manualSourceProblem(source, req.user, source_detail);
    if (bad) return res.status(400).json(bad);
  }
  // Decision 3.1: "Send to Enquiry Desk" - a Sales Engineer's genuine enquiry outside their territory or machine coverage
  // goes through the central intake (same duplicate, location, request-type and assignment rules as any intake) instead
  // of being self-assigned. Any source the engineer may type in can be used (it is no longer limited to "Phone Call").
  const sendToDesk = req.user.tier === 'sales_engineer' && (req.body.send_to_desk === true || req.body.send_to_desk === 'true' || req.body.send_to_desk === 1);
  const centralIntake = sendToDesk || source === 'Phone Call';

  // 11 Dec 2026 (owner-approved workflow): the same request-type rule as every other intake path. Service -> Service
  // Desk ticket (existing workflow); AMC -> AMC Coordinator Desk; unclear -> "Request type to confirm"; Sales continues.
  const intake = require('../services/intake-workflow');
  intake.ensureSchema();
  // 23 Dec 2026 (DEF-IS-27): a dealer registers a sales opportunity here (dealer AMC / service requests have their own
  // Dealer-portal screens), so the dealer's sales intent is kept: a dealer enquiry is never routed away to the Service or
  // AMC desk. When its own words say service / AMC (e.g. "machine broken, need spare parts") it is not sent to a Sales
  // Engineer on a guess either: it waits in "Request type to confirm" (the dealer sees "On hold with Technopac").
  const dealerKind = isDealerUser ? intake.classify({ product, text: notes }) : null;
  const intakeKind = isDealerUser
    ? (dealerKind.type === 'sales' ? { type: 'sales', reason: 'Dealer enquiry' } : { type: 'review', reason: `Dealer enquiry to confirm: ${dealerKind.reason}`, confident: false })
    : intake.classify({ request_type: req.body.request_type, category: req.body.category, product, text: notes });
  if (intakeKind.type === 'service') {
    if (!finalState) return res.status(400).json({ error: 'Choose the state so the Service Desk of that state receives this service request.' });
    const routed = intake.routeService({ name: name.trim(), phone: phone ? (normalizePhone(phone) || phone) : null, email: email ? String(email).trim() : null, company: company ? String(company).trim() : null,
      source: source || 'Manual entry', product, state: finalState, city: city ? String(city).trim() : null, text: notes || `Service request entered by ${req.user.name || 'staff'}`,
      reference: null, idempotency_key: null }, req.user);
    if (!routed.ok) return res.status(400).json({ error: routed.reason });
    return res.status(201).json({ routed_to: 'service_desk', request_type: 'service', service_complaint_id: routed.complaint_id, id: routed.complaint_id, owner_id: routed.owner_id || null });
  }
  const normalizedPhone = phone ? normalizePhone(phone) : null;
  if (phone && !allow_duplicate && !force_new) {
    const dupe = (normalizedPhone && findRecentDuplicateByPhone(normalizedPhone)) || findRecentDuplicateByPhone(phone);
    if (dupe) {
      if (isDealerUser) {
        return res.status(409).json({ error: 'This customer is already registered with Technopac. Your Technopac sales manager will review it with you.', code: 'DUPLICATE_CUSTOMER' });
      }
      const owned = withOwnerName(dupe) || {};
      const since = new Date(Number(dupe.created_at) + 5.5 * 3600e3).toISOString().slice(0, 10);
      return res.status(409).json({
        error: `This phone already has an open enquiry ${dupe.id}${owned.owner_name ? ` with ${owned.owner_name}` : ''} (since ${since}). Open it, or choose "Proceed with new requirement" if this is a different machine.`,
        existing_lead: isLeadVisible(dupe, req.user) ? owned : { id: dupe.id, status: dupe.status, created_at: dupe.created_at, owner_name: owned.owner_name || null, visible: false },
      });
    }
  }

  let matchedCampaignId = campaign_id || null;
  if (!matchedCampaignId && source_detail) {
    const tag = String(source_detail).trim();
    const matched = db.prepare('SELECT id FROM marketing_campaigns WHERE id = ? OR utm_campaign = ? OR title = ? LIMIT 1').get(tag, tag, tag);
    if (matched) matchedCampaignId = matched.id;
  }

  let finalDealerId = dealer_id || null;
  if (finalDealerId) {
    const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(finalDealerId);
    if (!d) return res.status(400).json({ error: 'Dealer not found' });
    if (d.status === 'suspended' || d.status === 'inactive') {
      return res.status(400).json({ error: `Cannot attribute lead to ${d.status} dealer` });
    }
  } else if (source === 'Dealer / Distributor' && source_detail) {
    const tag = String(source_detail).trim();
    const d = db.prepare('SELECT id, status FROM dealers WHERE id = ? OR lower(name) = lower(?) LIMIT 1').get(tag, tag);
    if (d) {
      if (d.status === 'suspended' || d.status === 'inactive') {
        return res.status(400).json({ error: `Cannot attribute lead to ${d.status} dealer` });
      }
      finalDealerId = d.id;
    }
  }

  const isStaff = req.user.role === 'staff';
  const now = Date.now();
  let leadOwnerId = null;

  if (req.body.owner_id) {
    leadOwnerId = Number(req.body.owner_id) || req.body.owner_id;
    const targetOwner = db.prepare('SELECT id, state, branch_id, is_active FROM users WHERE id = ?').get(leadOwnerId);
    if (!targetOwner || Number(targetOwner.is_active) !== 1) return res.status(400).json({ error: 'Assigned owner is unavailable' });
    // 13 Dec 2026: Inside Sales may choose the engineer on the New Enquiry form with the same right (and the same
    // required reason) it already uses in Assignment & Routing (POST /:id/assign).
    const insideSalesAssign = req.user.tier === 'inside_sales'
      && (checkModulePermission(req.user, 'lead_assignment', 'E') || checkModulePermission(req.user, 'lead_assignment', 'A'));
    if (!(req.user.role === 'admin' || req.user.tier === 'super_admin' || MANAGEMENT_TIERS.includes(req.user.tier) || insideSalesAssign)) {
      return res.status(403).json({ error: 'You are not authorized to assign enquiry ownership' });
    }
    const givenReason = String(req.body.assign_reason || '').replace(/[<>]/g, '').trim();
    if ((insideSalesAssign || req.body.assign_reason !== undefined) && givenReason.length < 5) {
      return res.status(400).json({ error: 'Give a reason of at least 5 characters for choosing this Sales Engineer.' });
    }
    if (!managementScopeAllows(req.user, finalState, targetOwner) ||
        (req.user.access_scope !== 'all_india' && req.user.role !== 'admin' && req.user.tier !== 'super_admin' &&
          finalState && targetOwner.state && targetOwner.state !== finalState)) {
      return res.status(403).json({ error: 'The selected owner is outside your assignment scope' });
    }
  }

  // D1: an enquiry with no product or no city is held in the central panel ("details missing")
  // for inside sales instead of being auto-assigned (services/lead-details-intake.js).
  const { shouldHold: shouldHoldForDetails, holdForDetails } = require('../services/lead-details-intake');
  let holdDetails = false;
  if (!leadOwnerId && !req.body.owner_id && !(isStaff && req.user.tier === 'sales_engineer' && !centralIntake)
      && shouldHoldForDetails({ product, city })) {
    holdDetails = true;
  }
  // 1 Dec 2026: a Google Maps / WhatsApp location is saved for directions; verified state/city/product and
  // availability—not distance—determine assignment.
  const givenLoc = req.body.location ? require('../services/nearest-staff').parseLocation(req.body.location) : null;
  if (!leadOwnerId && !req.body.owner_id && isStaff && req.user.tier === 'sales_engineer' && !centralIntake) {
    // Preserve the existing self-created enquiry flow, but validate the logged-in engineer
    // through the same structured coverage and availability rules at commit time.
    leadOwnerId = req.user.id;
    // 11 Dec owner rule kept (13 Dec): an enquiry a Sales Engineer keeps for themselves needs a verified city in their
    // coverage. The state-level fallback is only for automatic assignment of enquiries that arrive without a city.
    if (intakeKind.type === 'sales' && !String(city || '').trim()) {
      return res.status(400).json({ error: 'Enter the customer’s city: an enquiry you keep yourself needs a verified city in your coverage. Without a city, ask Inside Sales to enter it.' });
    }
  }

  // 13 Dec 2026 (brief s3): a confirmed sales enquiry without a machine is "Not Sure / Need Guidance"; a machine that is
  // not in any master is "Others - Machine Not Listed" with the customer's words kept. Service / AMC are never touched.
  const machine = intakeKind.type === 'sales' ? policy.classifyMachine(product, req.body.machine_description) : null;
  const lead = {
    id: nextId(),
    name: name.trim(),
    phone: normalizedPhone || phone || null,
    email: email ? email.trim() : null,
    company: company ? company.trim() : null,
    source,
    source_detail: source_detail ? source_detail.trim() : null,
    product: machine ? machine.product : (product || null),
    state: finalState || (state ? String(state).trim() : null),
    city: city ? String(city).trim() : null,
    pincode: pincode || null,
    area: (req.body.area && String(req.body.area).trim().slice(0, 120)) || (pinInfo && pinInfo.area) || null,
    branch: finalState ? branchForState(finalState) : null,
    notes: (() => { // returning customer (20 Nov 2026): link the closed enquiry for this phone
      const closed = normalizedPhone ? findRecentClosedByPhone(normalizedPhone) : null;
      return `${closed ? `[Returning customer: previous enquiry ${closed.id} (${closed.status})]
` : ''}${notes || ''}`;
    })(),
    dealer_id: finalDealerId,
    campaign_id: matchedCampaignId,
    status: 'new',
    owner_id: null,
    sla_hours: null,
    sla_deadline: null,
    assigned_at: null,
    created_at: now,
  };
  let chosen = null;
  const assignmentService = require('../services/lead-assignment');
  const assignmentOutcome = assignmentService.withAssignmentLock(() => {
    lead.id = nextId();
    db.prepare(`INSERT INTO leads (id, name, phone, email, company, source, source_detail, product, state, city, pincode, area, branch, notes, dealer_id, campaign_id, status, owner_id, sla_hours, sla_deadline, assigned_at, created_at)
      VALUES (@id,@name,@phone,@email,@company,@source,@source_detail,@product,@state,@city,@pincode,@area,@branch,@notes,@dealer_id,@campaign_id,@status,@owner_id,@sla_hours,@sla_deadline,@assigned_at,@created_at)`).run(lead);
    if (intakeKind.type === 'amc' || intakeKind.type === 'review') {
      db.prepare('UPDATE leads SET request_type = ?, status = ? WHERE id = ?').run(intakeKind.type, 'request_pending', lead.id);
      return { routed: intakeKind.type };
    }
    db.prepare("UPDATE leads SET request_type = 'sales' WHERE id = ?").run(lead.id);
    db.prepare('UPDATE leads SET machine_requirement=?, machine_description=?, location_basis=?, original_location=? WHERE id=?').run(
      machine ? machine.kind : null, machine ? machine.description : null, locResolved.ok ? locResolved.basis : null,
      locResolved.ok && locResolved.changed ? JSON.stringify(submittedLocation) : null, lead.id);
    if (holdDetails) return { held: true };
    {
      const target = intake.duplicateTarget(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id), undefined);
      if (target) { if (gstNumber) db.prepare('UPDATE leads SET gst_number = ? WHERE id = ?').run(gstNumber, lead.id); intake.holdForDuplicate(lead.id, target, req.user.id); return { duplicateHeld: target.lead.id }; }
    }
    if (!leadOwnerId && !locResolved.ok) {
      // Conflicting / unknown / ambiguous location: kept, not assigned; it shows in Location Verification.
      const reason = `Location needs verification: ${locResolved.reason}`;
      assignmentService.setFailureInTransaction(lead.id, reason);
      return { waiting: true, reason, location: true };
    }
    // 19 Dec 2026 (D-1): a dealer's returning customer goes back to the earlier Sales Engineer only when that engineer is
    // still eligible (coverage) and available; otherwise the normal rule picks, and the reason says so.
    const prevOwner = !leadOwnerId && isDealerUser && req.dealerRepeat && req.dealerRepeat.previous_owner_id;
    const prevPick = prevOwner ? assignmentService.target(lead, prevOwner) : null;
    if (prevPick) prevPick.assign_reason = `Returning customer: previous Sales Engineer (eligible and available), earlier enquiry ${req.dealerRepeat.previous_lead_id}`;
    chosen = leadOwnerId ? assignmentService.target(lead, leadOwnerId) : (prevPick || assignmentService.choose(lead));
    if (chosen && prevOwner && !prevPick) chosen.assign_reason = `${chosen.assign_reason || 'Normal assignment rule'} (previous Sales Engineer not eligible or not available now)`;
    if (!chosen) {
      // 10 Dec 2026: `expose` so the screen shows this plain reason (it used to say only "The request could not be processed").
      if (leadOwnerId) throw Object.assign(new Error(req.body.owner_id
        ? 'Selected Sales Engineer is inactive, unavailable, or outside verified state, city or product coverage.'
        : selfCreateRefusal(lead, leadOwnerId)), { status: 400, expose: true });
      const reason = assignmentService.noEligibleReason(lead);
      assignmentService.setFailureInTransaction(lead.id, reason);
      return { waiting: true, reason };
    }
    const chosenReason = String(req.body.assign_reason || '').replace(/[<>]/g, '').trim().slice(0, 500);
    const detail = leadOwnerId ? (req.body.owner_id ? (chosenReason ? `Selected during enquiry creation: ${chosenReason}` : 'Selected during enquiry creation') : 'Self-created by the Sales Engineer') : chosen.assign_reason;
    const result = assignmentService.applyInTransaction(lead, chosen, {
      now, status: 'assigned', method: leadOwnerId ? 'manual' : 'auto', actorId: req.user.id,
      historyReason: 'initial_assign', reassignmentType: leadOwnerId ? 'MANUAL' : 'AUTO', detail,
    });
    if (!result.assigned) throw Object.assign(new Error('The enquiry was created but assignment could not be completed; refresh the Unassigned queue.'), { status: 409, expose: true });
    db.prepare('UPDATE leads SET assignment_failure_reason=NULL WHERE id=?').run(lead.id);
    Object.assign(lead, result.lead);
    return { assigned: true, result };
  });
  if (givenLoc) { try { db.prepare("UPDATE leads SET geo_lat = ?, geo_lng = ?, geo_source = 'link', geo_set_at = ?, geo_set_by = ? WHERE id = ?").run(givenLoc.lat, givenLoc.lng, Date.now(), req.user.id, lead.id); } catch (_) { /* columns added at start-up */ } }
  {
    const dup = require('../services/lead-duplicates');
    dup.ensureSchema();
    if (gstNumber) db.prepare('UPDATE leads SET gst_number = ? WHERE id = ?').run(gstNumber, lead.id);
    dup.flagPossibleDuplicates(lead.id);
  }
  if (holdDetails && !lead.owner_id) holdForDetails(lead.id, { actorId: req.user.id });
  if (assignmentOutcome.routed === 'amc') intake.markAmc(lead.id, req.user.id);
  if (assignmentOutcome.routed === 'review') intake.markReview(lead.id, intakeKind.reason || 'The request type could not be identified confidently');

  if (chosen) notifyNewEnquiryOwner(lead, chosen.id);
  else if (assignmentOutcome.waiting && !assignmentOutcome.location) { try { require('./notifications').notifyNoEligibleSalesEngineer({ ...lead, assignment_failure_reason: assignmentOutcome.reason }); } catch (_) {} }
  if (finalDealerId) {
    const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(finalDealerId);
    if (d && d.assigned_sales_rep_id) notifyDealerLeadAssigned(d, lead, d.assigned_sales_rep_id);
  }

  // Initial call details logged with enquiry creation (Phone Call workflow)
  if (disposition) {
    const config = DISPOSITIONS[disposition];
    let callbackTs = null;
    if (callback_at) {
      callbackTs = new Date(callback_at).getTime();
    }
    const noteText = call_notes && call_notes.trim() ? `${config ? config.label : disposition} — ${call_notes.trim()}` : (config ? config.label : disposition);
    const fullNote = `${call_direction || 'Incoming'} Call: ${noteText}${next_action ? ` | Next: ${next_action.trim()}` : ''}`;

    // 18 Dec 2026 (owner): an unanswered call is an attempt, not a contact - the stage stays New and the next try is
    // set automatically inside office hours when no time was chosen (services/contact-status.js).
    const unansweredFirst = require('../services/contact-status').isUnanswered(disposition);
    if (unansweredFirst && !(Number.isFinite(callbackTs) && callbackTs > now)) callbackTs = require('../services/contact-status').nextTryAt(now, leadOwnerId || null);
    db.prepare(`UPDATE leads SET disposition = ?, disposition_updated_at = ?, callback_at = ?,
      first_contacted_at = COALESCE(first_contacted_at, ?),
      status = CASE WHEN status IN ('new','assigned') AND ? = 1 THEN 'contacted' ELSE status END
      WHERE id = ?`).run(
        disposition, now, (Number.isFinite(callbackTs) && callbackTs > now) ? callbackTs : null, now,
        (config && config.status === 'lost') || unansweredFirst ? 0 : 1, lead.id
      );

    db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, next_followup_at, created_at, disposition) VALUES (?,?,?,?,?,?,?)')
      .run(lead.id, req.user.id, 'call', fullNote, (Number.isFinite(callbackTs) && callbackTs > now) ? callbackTs : null, now, disposition || null);

    const isConnected = !NOT_CONNECTED_DISPOSITIONS.includes(disposition) && disposition !== 'followup_not_connected';
    recordLeadActivity({
      leadId: lead.id,
      eventType: isConnected ? 'customer_responded' : 'contact_attempted',
      userId: req.user.id,
      channel: 'Call',
      notes: fullNote,
      metadata: { direction: call_direction || 'Incoming', disposition, next_action: next_action || null, task_due_at: callbackTs || null },
    });

    if (Number.isFinite(callbackTs) && callbackTs > now) {
      upsertFollowUpTask(lead.id, leadOwnerId || req.user.id, callbackTs, config ? config.label : 'Follow-up Call');
    }
  }

  const createdLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
  if (sendToDesk) {
    try { require('./audit-log').audit(req.user.id, 'enquiry_sent_to_desk', 'lead', lead.id, { source, state: createdLead.state, city: createdLead.city, product: createdLead.product, outcome: chosen ? 'assigned' : 'waiting' }); } catch (_) {}
    try { require('../services/lead-activity').recordLeadActivity({ leadId: lead.id, eventType: 'sent_to_enquiry_desk', userId: req.user.id, channel: 'Desk', notes: `Sent to the Enquiry Desk by ${req.user.name || 'a Sales Engineer'} (outside their coverage)` }); } catch (_) {}
  }
  // A Sales Engineer sees the full record only when the enquiry is theirs; otherwise a confirmation without another
  // territory's details (decision 3.1: no access to another territory's enquiry).
  if (req.user.tier === 'sales_engineer' && Number(createdLead.owner_id) !== Number(req.user.id)) {
    const outcome = assignmentOutcome.routed ? 'routed' : chosen ? 'assigned' : assignmentOutcome.duplicateHeld ? 'duplicate_review' : 'waiting';
    const message = outcome === 'assigned' ? `Enquiry ${lead.id} was sent to the Enquiry Desk and given to the Sales Engineer who covers ${createdLead.city || createdLead.state || 'that area'}.`
      : outcome === 'duplicate_review' ? `Enquiry ${lead.id} was sent to the Enquiry Desk. It looks like an existing enquiry, so Inside Sales will review it first.`
      : outcome === 'routed' ? `Enquiry ${lead.id} was sent to the right desk for its request type.`
      : `Enquiry ${lead.id} was sent to the Enquiry Desk. No eligible Sales Engineer is free for it right now; Inside Sales will assign it.`;
    return res.status(201).json({ id: lead.id, sent_to_desk: true, outcome, message,
      routed_to: assignmentOutcome.routed === 'amc' ? 'amc_desk' : (assignmentOutcome.routed === 'review' ? 'review_queue' : null),
      held_for_duplicate_review: !!assignmentOutcome.duplicateHeld });
  }
  // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-30): how it was assigned, for the "Enquiry created" result.
  res.status(201).json({ ...withOwnerName(createdLead), assignment_method: createdLead.owner_id ? (leadOwnerId ? 'manual' : 'auto') : null,
    routed_to: assignmentOutcome.routed === 'amc' ? 'amc_desk' : (assignmentOutcome.routed === 'review' ? 'review_queue' : null),
    held_for_duplicate_review: !!assignmentOutcome.duplicateHeld, possible_duplicate_of: assignmentOutcome.duplicateHeld || null });
});

// POST /api/leads/:id/call-log — Log phone call outcome, notes, and callback for an existing enquiry
router.post('/:id/call-log', blockInsideSalesSalesActivity, require('../middleware/sales-engineer-presence').requireSalesEngineerCheckedInOrEarlierCall, requireModulePermission('calls_whatsapp_followups', 'C'), uploadCallAttachment, (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  const discardFile=()=>{ if(req.file) fs.unlink(req.file.path,()=>{}); };
  if (req.file) {
    const verdict=evaluateAttachment({filename:req.file.originalname,size:req.file.size},getAttachmentPolicy());
    if (!verdict.allowed) { discardFile(); return res.status(400).json({error:`This attachment cannot be saved (${verdict.reason}).`}); }
  }
  if (!lead) { discardFile(); return res.status(404).json({ error: 'Lead not found' }); }
  if (!isLeadVisible(lead, req.user)) { discardFile(); return res.status(403).json({ error: 'This lead is outside your access scope' }); }
  // Final completion (11 Dec 2026, decision 3.4): while In Meeting only a call finished before the meeting can be logged.
  { const why = require('../middleware/sales-engineer-presence').earlierCallProblem(req); if (why) { discardFile(); return res.status(423).json({ error: why, code: 'SE_NOT_CHECKED_IN', work_state: 'in_meeting' }); } }
  // Decision 3.2 / 3.3: no outgoing call to a number Inside Sales is verifying, and none to an enquiry with no phone.
  { const dir = String(req.body.direction || 'Incoming').toLowerCase();
    if (dir === 'outgoing' && lead.disposition === 'wrong_number') { discardFile(); return res.status(409).json({ error: 'This number is marked wrong and is with Inside Sales to verify. Calling resumes when they confirm or correct it. You can still log a call the customer makes to you (Incoming).', code: 'NUMBER_TO_VERIFY' }); }
    if (dir === 'outgoing' && !String(lead.phone || '').replace(/\D/g, '')) { discardFile(); return res.status(409).json({ error: 'This enquiry has no phone number, so an outgoing call cannot be logged. Reply by e-mail, or ask Inside Sales to add a verified phone number.', code: 'NO_PHONE' }); } }

  const { direction = 'Incoming', disposition, remarks, callback_at, next_action, loss_reason, call_id } = req.body;
  const customerResponse = String(req.body.customer_response || '').trim();
  const responseRemarks = String(req.body.response_remarks || '').replace(/[<>]/g, '').trim().slice(0, 1000);
  const responseNextAction = String(req.body.response_next_action || (RESPONSES[customerResponse] && RESPONSES[customerResponse].action) || '').replace(/[<>]/g, '').trim().slice(0, 300);
  const objectionCategory = String(req.body.objection_category || (RESPONSES[customerResponse] && RESPONSES[customerResponse].objection) || '').trim();
  if (customerResponse && !Object.prototype.hasOwnProperty.call(RESPONSES, customerResponse)) { discardFile(); return res.status(400).json({ error: 'Choose a valid customer response.' }); }
  if (objectionCategory && !OBJECTION_CATEGORIES.includes(objectionCategory)) { discardFile(); return res.status(400).json({ error: 'Choose a valid objection category.' }); }
  if (customerResponse === 'other' && responseRemarks.length < 3) { discardFile(); return res.status(400).json({ error: 'Add a short remark for the Other response.' }); }
  if (customerResponse === 'not_interested' && (disposition !== 'not_interested' || responseRemarks.length < 3)) { discardFile(); return res.status(400).json({ error: 'For a Not interested response, choose the matching call outcome and record the reason.' }); }
  if (customerResponse === 'price_too_high' && disposition !== 'cost_high') { discardFile(); return res.status(400).json({ error: 'Choose Price too high as the call outcome to save the existing price-objection details.' }); }
  if (RESPONSES[customerResponse] && RESPONSES[customerResponse].requiredDate && !callback_at) { discardFile(); return res.status(400).json({ error: `Choose a follow-up date and time for “${RESPONSES[customerResponse].label}”.` }); }
  if (!['incoming','outgoing'].includes(String(direction).toLowerCase())) { if(req.file) fs.unlink(req.file.path,()=>{}); return res.status(400).json({error:'Direction must be incoming or outgoing.'}); }
  const config = disposition ? DISPOSITIONS[disposition] : null;
  if (!config) { discardFile(); return res.status(400).json({ error: 'A valid call outcome/disposition is required' }); }
  if (config.status === 'lost' && String(loss_reason || '').trim().length < 3) { discardFile(); return res.status(400).json({error:'Choose a reason before closing this enquiry as lost.'}); }

  let interactionData=null;
  try {
    const raw=req.body.interaction_data;
    interactionData=raw ? (typeof raw==='string' ? JSON.parse(raw) : raw) : null;
  } catch (_) { discardFile(); return res.status(400).json({error:'Interaction details are invalid.'}); }
  if (interactionData && (typeof interactionData!=='object' || Array.isArray(interactionData))) { discardFile(); return res.status(400).json({error:'Interaction details are invalid.'}); }
  if (interactionData && JSON.stringify(interactionData).length>12000) { discardFile(); return res.status(400).json({error:'Interaction details are too long.'}); }
  if (disposition==='cost_high') {
    const p=interactionData && interactionData.price_objection;
    if (!p || typeof p!=='object' || String(p.reason||'').trim().length<3) { discardFile(); return res.status(400).json({error:'Record the customer’s reason for finding the price high.'}); }
    const relatedQuote = p.quotation_ref ? db.prepare('SELECT * FROM quotations WHERE id=? AND lead_id=?').get(String(p.quotation_ref),lead.id) : null;
    if (p.quotation_ref && !relatedQuote) { discardFile(); return res.status(400).json({error:'The selected quotation does not belong to this enquiry.'}); }
    for (const [key,max,label] of [['customer_budget',Number.MAX_SAFE_INTEGER,'Customer budget'],['quoted_price',Number.MAX_SAFE_INTEGER,'Quoted price'],['competitor_price',Number.MAX_SAFE_INTEGER,'Competitor price'],['requested_discount_pct',100,'Requested discount']]) {
      if (p[key] == null || p[key] === '') continue;
      const n=Number(p[key]); if(!Number.isFinite(n)||n<0||n>max) { discardFile(); return res.status(400).json({error:`${label} must be between 0 and ${max}.`}); }
      p[key]=n;
    }
    p.reason=String(p.reason).trim().slice(0,800);
    p.observation=String(p.observation||'').trim().slice(0,800);
    p.competitor_name=String(p.competitor_name||'').trim().slice(0,120);
    p.quotation_ref=p.quotation_ref ? String(p.quotation_ref).slice(0,80) : null;
    if (relatedQuote) {
      let basePrice=Number(relatedQuote.base_selling_price) || 0;
      try { basePrice=Number(db.prepare('SELECT COALESCE(SUM(gross_amount),0) AS amount FROM quotation_items WHERE quotation_id=?').get(relatedQuote.id).amount) || basePrice; } catch (_) {}
      p.original_base_selling_price=basePrice || null;
      p.quoted_price=Number(relatedQuote.total_amount) || Number(relatedQuote.amount) || p.quoted_price || null;
      p.quoted_price_before_tax=Number(relatedQuote.net_amount) || null;
    } else {
      p.original_base_selling_price=null;
      p.quoted_price=null;
      p.quoted_price_before_tax=null;
    }
    p.recorded_at=p.recorded_at && Number.isFinite(new Date(p.recorded_at).getTime()) ? new Date(p.recorded_at).toISOString() : new Date().toISOString();
    if (req.file) { p.attachment_name=safeAttachmentName(req.file.originalname); }
  } else if (req.file || interactionData) { discardFile(); return res.status(400).json({error:'Price objection details can only be saved with the Price Too High outcome.'}); }

  const now = Date.now();
  const contactStatus = require('../services/contact-status');
  const unanswered = contactStatus.isUnanswered(disposition);
  let callbackTs = null; let autoNextTry = false;
  if (callback_at) {
    callbackTs = new Date(callback_at).getTime();
    if (!Number.isFinite(callbackTs) || callbackTs <= now) {
      if (config.requires_callback) {
        discardFile();
        return res.status(400).json({ error: 'A valid future callback date/time is required for this disposition' });
      }
    }
  } else if (config.requires_callback && !unanswered) {
    discardFile();
    return res.status(400).json({ error: 'A valid future callback date/time is required for this disposition' });
  }
  // 18 Dec 2026 (owner): after an unanswered call the next try is set automatically (office hours, the engineer's working
  // days) when the engineer did not choose a time. A time the engineer chose is never changed.
  // 21 Dec 2026 (owner decision D9): the automatic time follows the retry ladder (2 working hours, next working day 10:00,
  // the following working day 17:00, then every 2 working days). A time the customer asked for always wins. When the
  // automatic tries are used up no new try is booked (the closure review goes to the State Head instead).
  let ladderExhausted = false;
  if (unanswered && !(Number.isFinite(callbackTs) && callbackTs > now)) {
    const attemptNo = (Number(lead.no_connect_count) || 0) + 1;
    callbackTs = contactStatus.ladderTryAt(now, lead.owner_id || req.user.id, attemptNo);
    if (callbackTs == null) ladderExhausted = true; else autoNextTry = true;
  }

  // 18 Dec 2026 (Sales Engineer Batch 4, B9): an answered call about a quotation that is still undecided, saved without a
  // date: the next call is the next quotation follow-up day. A date the engineer chose always wins.
  let quoteCall = null;
  if (!unanswered && !(Number.isFinite(callbackTs) && callbackTs > now) && !config.payment && config.status !== 'lost' && !['wrong_number', 'language_barrier', 'order_confirmed'].includes(disposition) && !['won', 'lost'].includes(lead.status)) {
    try { const n = require('../services/se-day-plan').nextQuotationCall(lead.id, now, lead.owner_id || req.user.id); if (n && n.at) { quoteCall = n; callbackTs = n.at; } } catch (e) { console.warn('[Call-Log] quotation follow-up:', e.message); }
  }

  // Payment outcomes need an order; a payment problem needs to be described (it goes to the managers).
  const orders = config.payment ? db.prepare('SELECT * FROM orders WHERE lead_id = ? ORDER BY COALESCE(order_date, 0) ASC, rowid ASC').all(lead.id) : [];
  if (config.payment && !require('../services/rbac-discount-engine').checkModulePermission(req.user, 'accounts_payments', 'V')) {
    discardFile();
    return res.status(403).json({ error: 'Your role does not handle payments. Choose another outcome.' });
  }
  if (config.payment && !orders.length) { discardFile(); return res.status(400).json({ error: 'This customer has no order yet, so there is no payment to record. Use it after the order is made.' }); }
  if (disposition === 'payment_promised' && Number.isFinite(new Date(callback_at).getTime()) && new Date(callback_at).getTime() > Date.now() + 366 * 86400000) {
    { discardFile(); return res.status(400).json({ error: 'The promised payment date must be within a year.' }); }
  }
  if (String(remarks || '').length > 2000) { discardFile(); return res.status(400).json({ error: 'Remarks are too long (at most 2000 characters).' }); }
  if (disposition === 'payment_issue' && String(remarks || '').trim().length < 5) { discardFile(); return res.status(400).json({ error: 'Write what the payment problem is (what the customer says).' }); }

  const lossText = loss_reason && loss_reason.trim() ? ` [Reason: ${loss_reason.trim()}]` : '';
  const invalidTag = disposition === 'wrong_number' ? ' [Invalid Phone Number]' : '';
  const noteText = remarks && remarks.trim() ? `${config.label}${invalidTag}${lossText} — ${remarks.trim()}` : `${config.label}${invalidTag}${lossText}`;
  const fullNote = `${direction} Call: ${noteText}${next_action ? ` | Next: ${next_action.trim()}` : ''}`;
  const communicationAt = req.body.communication_at ? new Date(req.body.communication_at).getTime() : now;
  if (!Number.isFinite(communicationAt)) { discardFile(); return res.status(400).json({error:'Enter a valid date and time for the call.'}); }
  const contactName=String(req.body.contact_name||lead.name||'').replace(/[<>]/g,'').trim().slice(0,100) || null;
  const responseStatus = !customerResponse || customerResponse === 'not_interested' ? (customerResponse ? 'resolved' : 'recorded')
    : (customerResponse === 'interested' && !callbackTs ? 'recorded' : 'awaiting_action');

  // A won customer stays won: "Not interested" on a later call (e.g. about payment or a new machine) does not undo the order.
  // 18 Dec 2026 (D2/D4): a wrong number is not a contact - the stage and the first-contact time stay as they were.
  const wrongNumber = disposition === 'wrong_number';
  // 18 Dec 2026 (owner): an unanswered call is not a contact either - a new enquiry stays New until the customer is reached,
  // and a customer at a later stage never moves back. The attempt is recorded and shown as the contact status.
  const targetStatus = lead.status === 'won' ? 'won' : config.status === 'lost' ? 'lost' : (['new', 'assigned'].includes(lead.status) && !wrongNumber && !unanswered ? 'contacted' : lead.status);

  let callActionId;
  try {
    const persistCall=db.transaction(()=>{
      // 13 Dec 2026 (SE corrections D4): a call the customer makes to us does not verify the number on file; the
      // "number to verify" flag stays until Inside Sales confirms or corrects it. The call itself is recorded as usual.
      db.prepare(`UPDATE leads SET disposition = ?, disposition_updated_at = ?, callback_at = ?,
        first_contacted_at = COALESCE(first_contacted_at, ?), status = ? WHERE id = ?`).run(
          lead.disposition === 'wrong_number' ? 'wrong_number' : disposition, lead.disposition === 'wrong_number' ? (lead.disposition_updated_at || now) : now, (Number.isFinite(callbackTs) && callbackTs > now) ? callbackTs : null, wrongNumber ? null : now, targetStatus, lead.id);
       const result=db.prepare(`INSERT INTO lead_actions
         (lead_id,user_id,type,notes,direction,contact_name,communication_at,next_followup_at,interaction_data,attachment_name,photo_path,created_at,disposition,
          customer_response,response_remarks,response_status,response_status_note,response_assignee_id,response_updated_at,response_updated_by,objection_category,objection_status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(lead.id,req.user.id,'call',fullNote,String(direction).toLowerCase(),contactName,communicationAt,
          (Number.isFinite(callbackTs) && callbackTs > now) ? callbackTs : null,
           interactionData ? JSON.stringify(interactionData) : null,req.file ? safeAttachmentName(req.file.originalname) : null,req.file ? req.file.filename : null,now,disposition||null,
           customerResponse || null,responseRemarks || null,responseStatus,responseNextAction || null,customerResponse ? (lead.owner_id || req.user.id) : null,
           customerResponse ? now : null,customerResponse ? req.user.id : null,objectionCategory || null,objectionCategory ? 'open' : null);
      return result.lastInsertRowid;
    });
    callActionId=persistCall();
  } catch (err) { discardFile(); throw err; }

  const isConnected = !NOT_CONNECTED_DISPOSITIONS.includes(disposition) && disposition !== 'followup_not_connected' && !wrongNumber;
  if (wrongNumber) require('../services/lead-first-contact-sla').pauseForNumberCheck(lead.id, req.user.id, now);
  recordLeadActivity({
    leadId: lead.id,
    eventType: isConnected ? 'customer_responded' : wrongNumber ? 'number_marked_wrong' : 'contact_attempted',
    userId: req.user.id,
    channel: 'Call',
    notes: fullNote,
    metadata: {
      direction,
      disposition,
      phone_invalid: disposition === 'wrong_number',
      next_action: next_action || null,
      loss_reason: loss_reason || null,
      task_due_at: callbackTs || null,
      call_id: call_id || null,
      price_objection: interactionData && interactionData.price_objection ? interactionData.price_objection : null,
      customer_response: customerResponse || null,
      response_remarks: responseRemarks || null,
      response_next_action: responseNextAction || null,
    },
  });

  // No-answer rule for the Log call card (17 Nov 2026; gap: this path never counted unanswered calls, so an enquiry
  // could ring out forever with the same salesman). Unanswered calls in a row are counted on the enquiry and the count
  // resets when the customer picks up. Every `no_answer_handover_after` (default 3) the enquiry goes to another salesman
  // of the state who has not tried it yet (a fresh voice), with the call-back; at `no_answer_close_after` (default 6)
  // it closes as lost, "not reachable". Both numbers are Super Admin settings (assignment rules).
  const noAnswer = applyNoAnswerRule(lead, disposition, targetStatus, req.user.id, now);
  const followUpOwner = noAnswer.handed_to || lead.owner_id || req.user.id;
  if (!noAnswer.closed && Number.isFinite(callbackTs) && callbackTs > now) {
    const planned = ['followup_required', 'followup_not_connected'].includes(disposition) && next_action ? String(next_action).trim().replace(/[<>]/g, '').slice(0, 80) : '';
    const responseDefinition = RESPONSES[customerResponse];
    const taskType = responseDefinition && responseDefinition.task || 'Follow-up Call';
    const taskId = upsertFollowUpTask(lead.id, followUpOwner, callbackTs, quoteCall && !customerResponse ? `Quotation ${quoteCall.quotation_id}, day ${quoteCall.day}: ${quoteCall.last ? 'ask if the customer is still interested' : `ask for the customer's decision (last time: ${config.label})`}` : customerResponse ? `${responseDefinition.label}: ${responseRemarks || responseNextAction}` : (planned || config.label), taskType,
      customerResponse ? responseNextAction : planned || null, customerResponse ? callActionId : null);
    if (customerResponse && taskId) {
      const responseTask = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
      if (responseTask) { try { require('./notifications').notifyFollowup(responseTask, 'followup_scheduled'); } catch (_) { /* scheduled sweep remains available */ } }
      audit(req.user.id, 'followup_scheduled', 'task', taskId, { lead_id: lead.id, source_action_id: callActionId, response: customerResponse, due_at: callbackTs });
    }
  }
  // 18 Dec 2026 (Batch 4): the follow-up call that was due has been made (the customer answered), so it is ticked off by
  // itself - as long as the enquiry has its own next step, so no customer is left without one.
  if (!noAnswer.closed && !unanswered && !wrongNumber && disposition !== 'language_barrier' && !(Number.isFinite(callbackTs) && callbackTs > now)) completeDueFollowUp(lead.id, req.user, config.label, now);
  if (customerResponse) {
    audit(req.user.id, 'customer_response_recorded', 'lead_action', callActionId, { lead_id: lead.id, response: customerResponse, response_status: responseStatus, assignee_id: lead.owner_id || req.user.id, objection_category: objectionCategory || null });
  }

  // If a cloud telephony call_id is supplied, link disposition and notes to telephony_calls table
  if (call_id) {
    try {
      db.prepare(`
        UPDATE telephony_calls
        SET disposition = ?, notes = ?, updated_at = ?
        WHERE id = ? OR provider_call_id = ?
      `).run(disposition, fullNote, now, call_id, call_id);
    } catch (err) {
      console.warn('[Call-Log] Could not link call_id to telephony_calls:', err.message);
    }
  }

  // Payment calls feed the payment plan: a promise moves the instalment's payment call to that date; a problem is
  // raised as a dispute on it (managers are told). Without a plan the call note is the record.
  let payment = null;
  // Same rule as the payment window (routes/collections.js canManage): the enquiry owner or management change the plan.
  const mayChangePlan = lead.owner_id === req.user.id || req.user.role === 'admin' || req.user.tier === 'super_admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  if (config.payment) {
    payment = { order_id: null, instalment_id: null, recorded: null, plan_changed: false };
    try {
      const C = require('../services/collections');
      for (const o of orders) {
        const sm = C.summary(o);
        if (sm.balance_due <= 0 && o.payment_status === 'received') continue;
        payment.order_id = payment.order_id || o.id;
        const inst = sm.next_due ? C.getInstalment(sm.next_due.id) : null;
        if (!inst || !mayChangePlan) { if (inst) payment.instalment_id = inst.id; break; }
        payment.order_id = o.id; payment.instalment_id = inst.id;
        if (disposition === 'payment_promised') {
          const day = new Date(callbackTs + 5.5 * 3600000).toISOString().slice(0, 10);
          const r = C.setPromise(inst, { promise_date: day, note: String(remarks || '').trim() || 'Promised on a call' }, req.user);
          payment.recorded = r.status === 200 ? 'promise' : null;
        } else if (disposition === 'payment_issue') {
          const r = C.raiseDispute(inst, { note: String(remarks || '').trim() }, req.user);
          payment.recorded = r.status === 200 ? 'dispute' : null;
        }
        break;
      }
      if (!payment.order_id) payment.order_id = orders[orders.length - 1].id;
    } catch (e) { console.warn('[Call-Log] payment follow-up:', e.message); }
  }

  if (targetStatus !== lead.status) auditStage(req.user, lead, targetStatus, `Call outcome: ${config.label}${loss_reason ? ` (${String(loss_reason).trim().slice(0, 120)})` : ''}`, 'call');
  if (targetStatus === 'lost' && lead.status !== 'lost') closeOpenFollowUps(lead.id, req.user.id, `Enquiry closed: ${config.label}`);
  audit(req.user.id, 'call_logged', 'lead', lead.id, { direction, disposition, callbackTs, next_action, call_id, call_action_id:callActionId });
  if (disposition==='cost_high') audit(req.user.id,'price_objection_submitted','lead_action',callActionId,{lead_id:lead.id,quotation_ref:interactionData.price_objection.quotation_ref,has_budget:interactionData.price_objection.customer_budget!=null,has_competitor_price:interactionData.price_objection.competitor_price!=null,has_attachment:!!req.file});
  const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
  if (noAnswer.handed_to) notifyNewEnquiryOwner(updated, noAnswer.handed_to);
  // Thank-you / missed-call message to the customer (owner, 3 Nov 2026): e-mail automatically, WhatsApp one tap.
  const customerMessage = require('../services/customer-touchpoints').afterCall(updated, disposition, callbackTs, req.user.id);
  res.status(201).json({ ...withOwnerName(updated), contact_status: contactStatus.statusOf(updated), next_try_at: unanswered && !noAnswer.closed ? callbackTs : null, next_try_automatic: autoNextTry && !noAnswer.closed, auto_tries_used_up: ladderExhausted,
    quotation_call: quoteCall ? { quotation_id: quoteCall.quotation_id, day: quoteCall.day, at: quoteCall.at, last: quoteCall.last } : null,
    customer_message: customerMessage, no_answer: noAnswer, payment, call_action_id:callActionId });
});

/** Completes the enquiry's follow-up call that was due today or earlier, when the next step comes from the enquiry's stage. */
function completeDueFollowUp(leadId, user, outcome, now = Date.now()) {
  try {
    const l = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(leadId); if (!l || !l.owner_id) return 0;
    const row = (require('../services/se-workboard').board({ id: l.owner_id }, now, { leadId }).rows || [])[0];
    if (!row || row.stage === 'followup' || row.stage === 'new') return 0;
    const due = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND type = ? AND status IN ('open', 'scheduled', 'overdue') AND due_date <= ?").all(leadId, FOLLOW_UP_TASK_TYPE, getTodayKolkataISO(new Date(now)));
    for (const t of due) {
      db.prepare("UPDATE tasks SET status = 'completed', outcome = ?, completed_at = ?, completed_by = ?, updated_at = ? WHERE id = ?").run(outcome, now, user.id, now, t.id);
      audit(user.id, 'followup_completed', 'task', t.id, { lead_id: leadId, outcome, automatic: 'call_logged' });
    }
    return due.length;
  } catch (e) { console.warn('[Call-Log] follow-up not completed:', e.message); return 0; }
}

const NO_ANSWER_DISPOSITIONS = ['rnr', 'no_answer', 'busy_callback', 'switched_off', 'not_reachable', 'followup_not_connected'];
// 21 Dec 2026 (owner rule: do not close enquiries automatically; audit decision D3): after `no_answer_close_after` unanswered
// calls the CRM prepares a close request for the State Head (Close / Keep open) instead of closing. no_answer_close_mode
// 'auto' (Super Admin assignment rules) restores the old automatic close.
let closeColsReady = false;
function ensureCloseRequestCols() {
  if (closeColsReady) return;
  for (const c of ['close_proposed_at INTEGER', 'close_proposed_count INTEGER', 'close_kept_at INTEGER']) { try { db.exec(`ALTER TABLE leads ADD COLUMN ${c}`); } catch (_) { /* exists */ } }
  closeColsReady = true;
}
function closeNotReachable(lead, actorId, count, disposition, now, targetStatus, how = 'automatic') {
  const tried = String(lead.no_connect_tried_owners || '');
  db.prepare("UPDATE leads SET status = 'lost', callback_at = NULL, no_connect_count = ?, no_connect_tried_owners = ? WHERE id = ?").run(count, tried, lead.id);
  db.prepare(`UPDATE tasks SET status = 'cancelled', outcome = COALESCE(outcome, 'Enquiry closed: not reachable'), updated_at = ?
    WHERE lead_id = ? AND status IN ('open', 'scheduled', 'overdue') AND type != ?`).run(now, lead.id, PAYMENT_CALL_TYPE);
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES (?,?,?,?,?,?)')
    .run(lead.id, actorId, 'note', `Closed as lost: not reachable after ${count} unanswered calls in a row`, now + 1, disposition);
  audit(actorId, 'lead_closed_not_reachable', 'lead', lead.id, { unanswered_in_a_row: count, how });
  auditStage({ id: actorId }, db.prepare('SELECT id, ? AS status FROM leads WHERE id = ?').get(targetStatus || lead.status, lead.id), 'lost', `Not reachable after ${count} unanswered calls in a row`, how);
}
function applyNoAnswerRule(lead, disposition, targetStatus, actorId, now) {
  ensureCloseRequestCols();
  const assignmentService = require('../services/lead-assignment');
  return assignmentService.withAssignmentLock(() => {
  lead = db.prepare('SELECT * FROM leads WHERE id=?').get(lead.id) || lead;
  const result = { count: 0, handed_to: null, handed_to_name: null, closed: false, handover_after: null, close_after: null };
  if (['won', 'lost'].includes(lead.status) || targetStatus === 'lost') return result;
  if (!NO_ANSWER_DISPOSITIONS.includes(disposition)) {
    // The customer picked up (or the outcome is not about reaching them): the streak starts again.
    if (lead.no_connect_count) db.prepare('UPDATE leads SET no_connect_count = 0, no_connect_tried_owners = NULL WHERE id = ?').run(lead.id);
    return result;
  }
  const rules = getAssignmentRules();
  const handoverAfter = Math.max(1, Number(rules.no_answer_handover_after) || 3);
  const closeAfter = Math.max(handoverAfter + 1, Number(rules.no_answer_close_after) || 6);
  Object.assign(result, { handover_after: handoverAfter, close_after: closeAfter });
  const count = (Number(lead.no_connect_count) || 0) + 1;
  result.count = count;
  // 18 Dec 2026 (owner): "for existing customers at later sales stages, an unanswered call must not move their sales stage
  // backwards". Hand-over (back to Assigned) and closing as not reachable apply only before the first real contact.
  if (require('../services/contact-status').reached(lead)) {
    db.prepare('UPDATE leads SET no_connect_count = ? WHERE id = ?').run(count, lead.id);
    result.later_stage = true; return result;
  }
  const tried = String(lead.no_connect_tried_owners || '').split(',').filter(Boolean).map(Number);
  if (lead.owner_id && !tried.includes(Number(lead.owner_id))) tried.push(Number(lead.owner_id));
  if (count >= closeAfter) {
    if (rules.no_answer_close_mode === 'auto') {
      result.closed = true;
      closeNotReachable({ ...lead, no_connect_tried_owners: tried.join(',') }, actorId, count, disposition, now, targetStatus, 'automatic');
      return result;
    }
    db.prepare('UPDATE leads SET no_connect_count = ?, no_connect_tried_owners = ? WHERE id = ?').run(count, tried.join(','), lead.id);
    result.close_proposed = true;
    if (!lead.close_proposed_at) {
      db.prepare('UPDATE leads SET close_proposed_at = ?, close_proposed_count = ? WHERE id = ? AND close_proposed_at IS NULL').run(now, count, lead.id);
      db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES (?,?,?,?,?,?)')
        .run(lead.id, actorId, 'note', `Not answered ${count} times in a row: close request sent to the State Head (the enquiry stays open until they decide)`, now + 1, disposition);
      audit(actorId, 'lead_close_proposed', 'lead', lead.id, { unanswered_in_a_row: count });
      try { require('./notifications').notifyLeadCloseRequest(lead, count); } catch (e) { console.warn('[no-answer] close request notice:', e.message); }
    }
    return result;
  }
  // 21 Dec 2026 (owner decision D9: "no automatic closure or reassignment"): the fresh-voice hand-over runs only when the
  // Super Admin switches it on (assignment rules no_answer_handover_enabled, off by default).
  if (rules.no_answer_handover_enabled === true && count % handoverAfter === 0) {
    const candidates = stateSalesStaffIds(lead.state, lead.city, lead.product).filter((id) => !tried.includes(Number(id)));
    const next = assignmentService.choose(lead, { candidateIds: candidates });
    if (next) {
      const applied = assignmentService.applyInTransaction(lead, next, { now, expectedOwnerId: lead.owner_id,
        status: 'assigned', method: 'auto', actorId, historyReason: 'no_answer_handover',
        reassignmentType: 'AUTO', detail: 'No-answer rotation to another eligible Sales Engineer' });
      if (!applied.assigned) return result;
      result.handed_to = next.id; result.handed_to_name = next.name || null;
      db.prepare('UPDATE leads SET no_connect_count=?,no_connect_tried_owners=? WHERE id=?').run(count, tried.join(','), lead.id);
      db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES (?,?,?,?,?,?)')
        .run(lead.id, actorId, 'note', `Not answered ${count} times in a row: handed to ${next.name || 'another salesman'} for a fresh try`, now + 1, disposition);
      return result;
    }
  }
  db.prepare('UPDATE leads SET no_connect_count = ?, no_connect_tried_owners = ? WHERE id = ?').run(count, tried.join(','), lead.id);
  return result;
  });
}

// ---- Nearby / customer location (1 Dec 2026, owner: "allow access to a nearby option, so the customer's current
// location is easy to get and Maps can use it") ---------------------------------------------------------------------
// Where a customer is, best first: the position saved on the enquiry (salesman's GPS at the customer, or a Google Maps /
// WhatsApp location link), then where a visit there was started, then the PIN code / city (approximate).
const nearest = require('../services/nearest-staff');
function customerPosition(l) {
  if (l.geo_lat != null && l.geo_lng != null) return { lat: Number(l.geo_lat), lng: Number(l.geo_lng), exact: true, source: l.geo_source === 'gps' ? 'saved at the customer (GPS)' : 'saved from a map link' };
  try { const v = nearest.savedCustomerLocation(l.id); if (v) return { lat: v.lat, lng: v.lng, exact: true, source: v.source }; } catch (_) { /* no visits table */ }
  try { const p = require('../services/india-places').locate({ pincode: l.pincode, city: l.city, state: l.state }); if (p) return { lat: p.lat, lng: p.lng, exact: false, source: `approx. from ${p.label}` }; } catch (_) { /* no place data */ }
  return null;
}
const mapsLinks = (l, pos) => {
  const dest = pos && pos.exact ? `${pos.lat},${pos.lng}` : [l.company || l.name, l.city, l.pincode, l.state].filter(Boolean).join(', ');
  return { directions: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`, view: pos ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pos.exact ? `${pos.lat},${pos.lng}` : dest)}` : null };
};
// GET /api/leads/nearby?lat=&lng=&radius_km=25&limit=40 : my customers (what I may see) sorted by distance from me.
router.get('/nearby', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const me = nearest.parseLocation({ lat: req.query.lat, lng: req.query.lng });
  if (!me) return res.status(400).json({ error: 'Your location is needed (allow location access in the browser).' });
  const radius = Math.min(500, Math.max(1, Number(req.query.radius_km) || 25)); const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
  let rows = db.prepare("SELECT * FROM leads WHERE status <> 'lost'").all();
  rows = visibleLeadsFilter(rows, req.user);
  if (req.user.tier === 'sales_engineer' || req.query.mine === '1') rows = rows.filter((l) => Number(l.owner_id) === Number(req.user.id));
  const out = [];
  for (const l of rows) {
    const pos = customerPosition(l); if (!pos) continue;
    const km = Math.round(nearest.km(me, pos) * 10) / 10;
    out.push({ id: l.id, name: l.name, company: l.company, phone: l.phone, city: l.city, pincode: l.pincode, status: l.status, product: l.product,
      lat: pos.lat, lng: pos.lng, exact: pos.exact, source: pos.source, km, callback_at: l.callback_at || null, ...mapsLinks(l, pos) });
  }
  out.sort((a, b) => a.km - b.km);
  const within = out.filter((x) => x.km <= radius);
  res.json({ me, radius_km: radius, items: (within.length ? within : out).slice(0, limit), within: within.length, total_placed: out.length, unplaced: rows.length - out.length });
});
// GET /api/leads/:id/location : where the customer is and the map links.
router.get('/:id/location', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(l, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const pos = customerPosition(l);
  res.json({ position: pos, set_at: l.geo_set_at || null, ...mapsLinks(l, pos) });
});
// PUT /api/leads/:id/location { location }: "12.97, 77.59", {lat, lng} from the phone's GPS (source 'gps'), or a Google
// Maps / WhatsApp location link (short links are followed). { location: null } clears it.
router.put('/:id/location', requireModulePermission('enquiries_leads', 'E'), async (req, res) => {
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(l, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const b = req.body || {}; const now = Date.now();
  if (b.location === null) { db.prepare('UPDATE leads SET geo_lat = NULL, geo_lng = NULL, geo_source = NULL, geo_set_at = ?, geo_set_by = ? WHERE id = ?').run(now, req.user.id, l.id); return res.json({ ok: true, position: customerPosition({ ...l, geo_lat: null, geo_lng: null }) }); }
  let loc = null;
  try { loc = await nearest.resolveLocation(b.location); } catch (_) { loc = null; }
  if (!loc) return res.status(400).json({ error: 'Could not read a location: use "My current location", or paste a Google Maps / WhatsApp location link or "12.97, 77.59".' });
  const source = b.source === 'gps' ? 'gps' : 'link';
  db.prepare('UPDATE leads SET geo_lat = ?, geo_lng = ?, geo_source = ?, geo_set_at = ?, geo_set_by = ? WHERE id = ?').run(loc.lat, loc.lng, source, now, req.user.id, l.id);
  try { db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run(l.id, req.user.id, 'note', `Customer location saved ${source === 'gps' ? 'at the customer (GPS)' : 'from a map link'}: ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`, now); } catch (_) {}
  audit(req.user.id, 'customer_location_saved', 'lead', l.id, { lat: loc.lat, lng: loc.lng, source });
  const fresh = db.prepare('SELECT * FROM leads WHERE id = ?').get(l.id);
  // Map coordinates are kept for directions and nearby-customer views. They do not alter
  // the verified state/city/product used for territory eligibility or move an assigned lead.
  const reassigned = null;
  const pos = customerPosition(fresh);
  res.json({ ok: true, position: pos, set_at: now, reassigned, ...mapsLinks(fresh, pos) });
});

// ---- Language barrier (30 Nov 2026, owner) --------------------------------------------------------------------
// GET /api/leads/languages: the language list, with how many other salesmen speak each (for the call card's list).
const languages = require('../config/languages');
function languageSpeakers(language, excludeId) {
  return db.prepare("SELECT id, name, state, languages FROM users WHERE role = 'staff' AND tier = 'sales_engineer' AND is_active = 1 AND languages IS NOT NULL")
    .all().filter((u) => Number(u.id) !== Number(excludeId) && languages.speaks(u, language));
}
router.get('/languages', (req, res) => {
  res.json({ languages: languages.activeLanguages().map((name) => ({ name, speakers: languageSpeakers(name, req.user.id).length })) });
});
// POST /api/leads/:id/language-handover { language, note }: the customer cannot talk in the salesman's language. The
// enquiry goes to another active Sales Engineer who speaks it (same state first, then anywhere; lightest load), with a
// call-back due now and a bell notice. Nobody speaks it: the enquiry stays, the Super Admin is told (409 NO_SPEAKER).
router.post('/:id/language-handover', blockInsideSalesSalesActivity, requireModulePermission('calls_whatsapp_followups', 'C'), (req, res) => {
  const result = require('../services/language-reassignment').request(req.user, req.params.id, (req.body || {}).language, (req.body || {}).note);
  if (result.status !== 200 && result.status !== 202) return res.status(result.status).json({ error: result.error, code: result.code });
  return res.status(result.status).json(result);
});

// ---- Factory visit (1 Dec 2026, owner: "whether the customer wants to visit the factory or the sales engineer visits
// him"). A sales visit is a trip (service_visits, GPS check-in); a factory visit is the customer coming to us, so it is
// its own record: date, time, purpose, how many people, names, product sample. The salesman hosts it; the Super Admin
// gets a bell notice; a "confirm the visit" call-back is set for the day before (unless a call-back is already set).
const FACTORY_PURPOSES = ['Machine demo', 'Trial with their product', 'Factory tour', 'Price discussion', 'Order finalisation', 'Machine inspection before dispatch'];
let factoryVisitsReady = false;
function ensureFactoryVisits() {
  if (factoryVisitsReady) return;
  db.exec(`CREATE TABLE IF NOT EXISTS factory_visits (
    id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, host_id INTEGER, visit_date TEXT NOT NULL, visit_time TEXT, purpose TEXT,
    visitors_count INTEGER, visitor_names TEXT, bring_sample INTEGER DEFAULT 0, notes TEXT, status TEXT NOT NULL DEFAULT 'scheduled',
    created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_factory_visits_lead ON factory_visits(lead_id)');
  // 1 Dec 2026 (owner): the customer may also come to an office / branch (place 'branch', with the branch).
  const fc = db.prepare('PRAGMA table_info(factory_visits)').all().map((c) => c.name);
  if (!fc.includes('place')) db.exec("ALTER TABLE factory_visits ADD COLUMN place TEXT NOT NULL DEFAULT 'factory'");
  if (!fc.includes('branch_id')) db.exec('ALTER TABLE factory_visits ADD COLUMN branch_id INTEGER');
  if (!fc.includes('branch_name')) db.exec('ALTER TABLE factory_visits ADD COLUMN branch_name TEXT');
  factoryVisitsReady = true;
}
const BRANCH_PURPOSES = ['Price discussion', 'Order finalisation', 'Product presentation / catalogue', 'Meet the manager', 'Payment / documents', 'Service or spare parts'];
router.get('/factory-visit-purposes', (req, res) => res.json({ purposes: FACTORY_PURPOSES, branch_purposes: BRANCH_PURPOSES }));
// GET /api/leads/visit-slots?date=YYYY-MM-DD&place=salesman|factory|branch&branch_id= (1 Dec 2026, owner: "proper
// appointment booking"): the times already taken that day, so the call card shows those slots as "Booked".
//   salesman: my own customer visits and the visits I host;  factory: every factory visit that day (plus mine);
//   branch: visits at that office that day (plus mine).
router.get('/visit-slots', (req, res) => {
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  const place = ['salesman', 'factory', 'branch'].includes(req.query.place) ? req.query.place : 'salesman';
  ensureFactoryVisits();
  const busy = [];
  const name = (leadId) => { const l = db.prepare('SELECT name, company FROM leads WHERE id = ?').get(leadId); return l ? (l.company || l.name) : leadId; };
  try {
    db.prepare("SELECT lead_id, diagnosis_notes FROM service_visits WHERE owner_id = ? AND scheduled_date = ? AND visit_type = 'sales_field' AND COALESCE(status, '') NOT IN ('cancelled', 'Cancelled')").all(req.user.id, date)
      .forEach((v) => { const m = /Time:\s*(\d{1,2}:\d{2})/.exec(v.diagnosis_notes || ''); busy.push({ time: m ? m[1].padStart(5, '0') : null, what: `Your visit: ${name(v.lead_id)}`, mine: true }); });
  } catch (_) { /* no visits table yet */ }
  const fv = db.prepare("SELECT lead_id, visit_time, place, branch_id, host_id, created_by FROM factory_visits WHERE visit_date = ? AND COALESCE(status, 'scheduled') NOT IN ('cancelled')").all(date);
  fv.forEach((v) => {
    const mine = Number(v.host_id) === Number(req.user.id) || Number(v.created_by) === Number(req.user.id);
    const here = place === 'factory' ? (v.place || 'factory') === 'factory' : place === 'branch' ? v.place === 'branch' && String(v.branch_id) === String(req.query.branch_id || '') : false;
    if (mine || here) busy.push({ time: v.visit_time || null, what: `${(v.place || 'factory') === 'branch' ? 'Office visit' : 'Factory visit'}: ${name(v.lead_id)}`, mine });
  });
  res.json({ date, place, busy });
});
// The offices / branches a customer can visit (active ones), with a map pin.
router.get('/visit-branches', (req, res) => {
  let rows = []; try { rows = db.prepare('SELECT id, branch_name, state, city, lat, lng FROM branches WHERE is_active = 1 ORDER BY branch_name').all(); } catch (_) { rows = []; }
  let list = rows.map((b) => ({ id: b.id, name: b.branch_name, state: b.state, city: b.city, lat: b.lat, lng: b.lng,
    map: b.lat != null && b.lng != null ? `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}` : null }));
  // 1 Dec 2026 (owner: "based on the customer location, suggest the nearby office"): with ?lead_id the offices come
  // nearest first, each with its distance from the customer (saved pin, a visit, or the PIN code / city).
  let from = null;
  const lead = req.query.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(String(req.query.lead_id)) : null;
  if (lead && isLeadVisible(lead, req.user)) from = customerPosition(lead);
  if (from) {
    list = list.map((b) => ({ ...b, km: b.lat != null && b.lng != null ? Math.round(nearest.km(from, { lat: b.lat, lng: b.lng })) : null }))
      .sort((x, y) => (x.km == null ? 1e9 : x.km) - (y.km == null ? 1e9 : y.km));
    if (list[0] && list[0].km != null) list[0].nearest = true;
  }
  res.json({ branches: list, customer: from ? { exact: from.exact, source: from.source } : null });
});
// GET /api/leads/:id/calls (1 Dec 2026, owner: "an option to view the last call log"): the latest calls / WhatsApp /
// visits logged on this customer, newest first, with who logged them and the outcome.
router.get('/:id/calls', requireModulePermission('enquiries_leads', 'V'), requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const rows = db.prepare(`SELECT a.id, a.type, a.notes, a.disposition, a.created_at, a.next_followup_at, u.name AS by_name FROM lead_actions a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.lead_id = ? AND a.type IN ('call', 'whatsapp', 'visit', 'meeting', 'email') ORDER BY a.created_at DESC LIMIT 20`).all(lead.id);
  const label = (k) => (k && DISPOSITIONS[k] && DISPOSITIONS[k].label) || (k ? String(k).replace(/_/g, ' ') : '');
  res.json({ calls: rows.map((r) => ({ ...r, outcome: label(r.disposition) })) });
});

// POST /api/leads/:id/appointment-mail (1 Dec 2026, owner: "the mail to be sent to the customer and the salesman"):
// after an appointment is booked from the call card - e-mail to the customer (when an address is on file) and a copy to
// the salesman, plus a ready WhatsApp text. { where: 'salesman' | 'factory' | 'branch', date, time, purpose, place }
router.post('/:id/appointment-mail', blockInsideSalesSalesActivity, requireModulePermission('enquiries_leads', 'V'), requireModulePermission('calls_whatsapp_followups', 'C'), async (req, res, next) => { try {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const b = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  const fmtWhen = (date, time) => { try { const d = new Date(`${date}T${time || '11:00'}:00+05:30`); return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (_) { return `${date} ${time || ''}`; } };
  const when = fmtWhen(b.date, b.time);
  const me = db.prepare('SELECT id, name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(req.user.id) || req.user;
  const where = b.where === 'factory' ? 'at our factory' : b.where === 'branch' ? `at our ${String(b.place || 'office').slice(0, 80)} office` : `at your place${lead.city ? ` in ${lead.city}` : ''}`;
  const lines = [`Your appointment with ${b.where === 'salesman' ? 'our salesman' : 'us'} is booked for ${when}, ${where}.`, b.purpose ? `Purpose: ${String(b.purpose).slice(0, 120)}` : '',
    `Your contact: ${me.name}${me.phone ? `, ${me.phone}` : ''}.`, 'If the time does not suit you, just reply or call us and we will change it.'];
  const out = await require('../services/customer-messages').send({ lead, subject: `Appointment booked: ${when}`, title: 'Appointment booked', lines, user: me, entity_type: 'lead', entity_id: lead.id, template: 'appointment_booked', alsoSalesman: true });
  res.json({ ok: true, ...out });
  } catch (e) { console.error('[customer-message]', e.message); if (!res.headersSent) res.status(500).json({ error: 'Could not send: ' + e.message }); }
});

router.get('/:id/factory-visits', requireModulePermission('enquiries_leads', 'V'), requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  ensureFactoryVisits();
  res.json({ visits: db.prepare('SELECT f.*, u.name AS host_name FROM factory_visits f LEFT JOIN users u ON u.id = f.host_id WHERE f.lead_id = ? ORDER BY f.visit_date DESC, f.created_at DESC').all(lead.id) });
});
router.post('/:id/factory-visit', blockInsideSalesSalesActivity, requireModulePermission('enquiries_leads', 'V'), requireModulePermission('calls_whatsapp_followups', 'C'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  if (req.user.tier === 'sales_engineer' && !customerRequirement.hasCustomerRequirement(lead.id)) return res.status(409).json({ error: 'Record the customer’s technical requirement before booking a visit.' });
  if (['won', 'lost'].includes(lead.status)) return res.status(409).json({ error: 'This enquiry is closed.' });
  const b = req.body || {};
  const date = String(b.visit_date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < getTodayKolkataISO()) return res.status(400).json({ error: 'Choose the visit date (today or later).' });
  const time = /^\d{2}:\d{2}$/.test(String(b.visit_time || '')) ? String(b.visit_time) : null;
  const atBranch = b.place === 'branch';
  let branch = null;
  if (atBranch) {
    try { branch = db.prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1').get(Number(b.branch_id)); } catch (_) { branch = null; }
    if (!branch) return res.status(400).json({ error: 'Choose the office / branch the customer will visit.' });
  }
  const purposes = atBranch ? BRANCH_PURPOSES : FACTORY_PURPOSES;
  const purpose = purposes.includes(b.purpose) ? b.purpose : purposes[0];
  const placeTxt = atBranch ? `our ${branch.branch_name} office` : 'the factory';
  const count = Math.max(1, Math.min(50, parseInt(b.visitors_count, 10) || 1));
  const clean = (v, n) => String(v || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const names = clean(b.visitor_names, 200); const notes = clean(b.notes, 300); const sample = b.bring_sample ? 1 : 0;
  ensureFactoryVisits();
  const now = Date.now();
  const id = db.nextSequentialId('factory_visits', 'FV-');
  const host = lead.owner_id || req.user.id;
  db.prepare(`INSERT INTO factory_visits (id, lead_id, host_id, visit_date, visit_time, purpose, visitors_count, visitor_names, bring_sample, notes, status, created_by, created_at, updated_at, place, branch_id, branch_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?,?,?)`).run(id, lead.id, host, date, time, purpose, count, names || null, sample, notes || null, req.user.id, now, now,
    atBranch ? 'branch' : 'factory', branch ? branch.id : null, branch ? branch.branch_name : null);
  const when = `${date}${time ? ` at ${time}` : ''}`;
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)')
    .run(lead.id, req.user.id, 'note', `${atBranch ? `Office visit (${branch.branch_name})` : 'Factory visit'} ${id} booked for ${when}: ${purpose} · ${count} ${count === 1 ? 'person' : 'people'}${names ? ` (${names})` : ''}${sample ? ' · bringing a product sample' : ''}${notes ? ` | ${notes}` : ''}`, now + 2);
  // The day before at 10 am (or 9 am on the day when that is already past): call to confirm, unless a call-back is set.
  let reminder = null;
  const fresh = db.prepare('SELECT callback_at FROM leads WHERE id = ?').get(lead.id) || {};
  if (!(Number(fresh.callback_at) > now)) {
    const dayBefore = new Date(`${date}T10:00:00+05:30`).getTime() - 86400000; const sameDay = new Date(`${date}T09:00:00+05:30`).getTime();
    reminder = dayBefore > now ? dayBefore : (sameDay > now ? sameDay : null);
    if (reminder) { try { upsertFollowUpTask(lead.id, host, reminder, `Confirm the ${atBranch ? 'office' : 'factory'} visit ${id} (${when})`); } catch (_) { reminder = null; } }
  }
  const msg = `${lead.name || lead.id}${lead.company ? ` (${lead.company})` : ''} visits ${placeTxt} on ${when}: ${purpose}, ${count} ${count === 1 ? 'person' : 'people'}${sample ? ', bringing a product sample' : ''}. Host: ${req.user.name || 'salesman'}.`;
  const notify = require('./notifications').insertNotification;
  db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().forEach((sa) => {
    try { notify('factory_visit_booked', 0, { entity_id: `${id}:${sa.id}`, lead_id: lead.id, user_id: sa.id, due_at: new Date(`${date}T${time || '10:00'}:00+05:30`).getTime(), title: `${atBranch ? 'Office' : 'Factory'} visit ${id}: ${when}`, message: msg }); } catch (_) { /* bell is best-effort */ }
  });
  if (Number(host) !== Number(req.user.id)) {
    try { notify('factory_visit_booked', 0, { entity_id: `${id}:${host}`, lead_id: lead.id, user_id: host, title: `${atBranch ? 'Office' : 'Factory'} visit ${id}: ${when}`, message: msg }); } catch (_) { /* best-effort */ }
  }
  audit(req.user.id, 'factory_visit_booked', 'lead', lead.id, { id, date, time, purpose, visitors: count, place: atBranch ? 'branch' : 'factory', branch: branch ? branch.branch_name : null });
  res.status(201).json({ ok: true, visit: db.prepare('SELECT * FROM factory_visits WHERE id = ?').get(id), reminder_at: reminder });
});

// GET /api/leads/:id - single lead detail with territory and ownership access enforcement
// Machine types (24 Nov 2026): the list for the filter and the picker.
router.get('/machine-types', (req, res) => res.json({ types: machineType.LIST }));
// Set the machine type by hand ({ machine_type: 'VFFS' }), or clear it ({ machine_type: '' }) to go back to automatic.
// The enquiry's owner or a manager who can see it.
router.patch('/:id/machine-type', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(404).json({ error: 'Enquiry not found' });
  const mayChange = Number(lead.owner_id) === Number(req.user.id) || req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  if (!mayChange) return res.status(403).json({ error: 'Only the salesperson of this enquiry or a manager can change its machine type.' });
  const raw = req.body && req.body.machine_type;
  if (raw != null && typeof raw !== 'string') return res.status(400).json({ error: 'machine_type must be text' });
  try {
    const before = lead.machine_type || null;
    const code = machineType.setManual(lead.id, raw ? raw.trim().slice(0, 20) : null);
    try { audit(req.user.id, 'lead_machine_type_changed', 'lead', lead.id, { from: before, to: code || 'automatic' }); } catch (_) { /* audit is best effort */ }
    const out = machineType.attach([db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)])[0];
    res.json({ id: lead.id, machine_type: out.machine_type, machine_type_label: out.machine_type_label, machine_type_auto: out.machine_type_auto, machine_type_detected: out.machine_type_detected });
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the machine type' }); }
});

// Guided next step (18 Dec 2026, Sales Engineer Batch 2, services/next-action.js): what happened, what to do now, what the
// CRM does by itself, who is responsible, when it is due, waiting for which team. Read-only; same access as the enquiry.
router.get('/:id/next-action', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const alerts = require('../services/system-failure-alerts');
  try {
    const out = require('../services/next-action').forLead(req.user, lead.id);
    alerts.noteSuccess('se_next_step');
    res.json(out);
  } catch (e) {
    console.error('[next-action]', lead.id, e);
    alerts.noteFailure('se_next_step', e);
    res.status(500).json({ error: 'The next step could not be worked out just now. Everything else in this window works.' });
  }
});

router.get('/:id', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const out = withOwnerName(lead);
  // Sales stage path (New -> Contacted -> Quotation sent -> Negotiation -> Won/Lost), worked out from what happened.
  // Payment amounts only for roles allowed to see payments (same permission as the payment window).
  const showMoney = require('../services/rbac-discount-engine').checkModulePermission(req.user, 'accounts_payments', 'V');
  try { out.pipeline = require('../services/lead-pipeline').leadPipeline(lead, { lossReason: out.loss_reason, showMoney }); } catch (_) { out.pipeline = null; }
  try { const mt = machineType.attach([{ ...lead }])[0]; Object.assign(out, { machine_type: mt.machine_type, machine_type_label: mt.machine_type_label, machine_type_auto: mt.machine_type_auto, machine_type_detected: mt.machine_type_detected }); } catch (_) { /* optional */ }
  try { out.contact_status = require('../services/contact-status').statusOf(lead); } catch (_) { out.contact_status = null; }
  res.json(out);
});

// PATCH /api/leads/:id  - status update
const LEAD_STATUSES = ['new', 'assigned', 'contacted', 'quoted', 'won', 'lost'];
const LEAD_STATUS_TRANSITIONS = {
  new: ['assigned', 'contacted', 'quoted', 'lost'],
  assigned: ['new', 'contacted', 'quoted', 'lost'],
  contacted: ['new', 'assigned', 'quoted', 'lost'],
  quoted: ['new', 'assigned', 'contacted', 'won', 'lost'],
  won: [],
  lost: ['new'],
};

/**
 * 18 Dec 2026 (owner decision D2): the stage follows the recorded work (a call, a sent quotation, an order), never a
 * button. Every change is kept with the previous stage, the new stage, who, when and why.
 */
function auditStage(user, lead, to, reason, how) {
  audit(user && user.id ? user.id : null, 'lead_status_changed', 'lead', lead.id, { from: lead.status, to, previous_stage: lead.status, new_stage: to, reason: reason || null, how,
    employee_id: user && user.id ? user.id : null, employee: user && user.name ? user.name : null, changed_at: Date.now() });
}
/** A closed enquiry has no more planned calls (payment calls of an existing order stay). */
function closeOpenFollowUps(leadId, actorId, why) {
  const now = Date.now();
  const open = db.prepare("SELECT id FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled', 'overdue') AND type != ?").all(leadId, PAYMENT_CALL_TYPE);
  for (const t of open) {
    db.prepare("UPDATE tasks SET status = 'cancelled', outcome = COALESCE(outcome, ?), cancelled_at = ?, cancelled_by = ?, updated_at = ? WHERE id = ?").run(why, now, actorId || null, now, t.id);
    audit(actorId || null, 'followup_cancelled', 'task', t.id, { lead_id: leadId, reason: why });
  }
  db.prepare('UPDATE leads SET callback_at = NULL WHERE id = ?').run(leadId);
  return open.length;
}
const STAGE_ADMIN = (user) => user.role === 'admin' || user.tier === 'super_admin';
const STAGE_NAMES = { new: 'New', assigned: 'Assigned', contacted: 'Contacted', quoted: 'Quotation sent', won: 'Order won', lost: 'Lost' };
router.patch('/:id', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const body = req.body || {};
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  const changing = lead && body.status !== undefined && String(body.status) !== String(lead.status);
  // 11 Dec 2026 (owner decision): Inside Sales never moves the sales stage, whatever the role matrix says.
  if (changing && req.user.tier === 'inside_sales') {
    return res.status(403).json({ error: 'The sales stage is changed by the Sales Engineer handling the enquiry. Inside Sales can correct details, verify the location or reassign it.', code: 'INSIDE_SALES_ACTIVITY_READ_ONLY' });
  }
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const { status } = body;
  if (!LEAD_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  if (status === lead.status) return res.json(withOwnerName(lead));
  // D2 (18 Dec 2026): only a manager holding the stage right may correct a stage. This holds for every other role even if
  // the role matrix grants the right.
  if (!STAGE_ADMIN(req.user) && !MANAGEMENT_TIERS.includes(req.user.tier)) {
    return res.status(403).json({ error: 'The stage moves by itself when you record the work: log the call, send the quotation, or confirm the order. To close an enquiry, log the call as "Not interested" with the reason.', code: 'STAGE_FOLLOWS_ACTIVITY' });
  }
  if (!STAGE_ADMIN(req.user) && !require('../services/rbac-discount-engine').checkModulePermission(req.user, 'enquiry_stage_change', 'E')) {
    return res.status(403).json({ error: 'Changing the stage is done by the Sales Engineer handling the enquiry. Raise an escalation if it needs attention.', module: 'enquiry_stage_change' });
  }
  if (!(LEAD_STATUS_TRANSITIONS[lead.status] || []).includes(status)) {
    return res.status(409).json({ error: `Lead cannot move from ${lead.status} to ${status}` });
  }
  // An order comes from an accepted quotation; a hand-set "won" would be a win without an order.
  if (status === 'won' && !db.prepare('SELECT 1 FROM orders WHERE lead_id = ?').get(lead.id)) {
    return res.status(409).json({ error: 'Order won is set when the order is confirmed from the accepted quotation.' });
  }
  const reason = String(body.reason || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (reason.length < 5) return res.status(400).json({ error: status === 'lost' ? 'Write why this enquiry is lost (at least 5 characters).' : 'Write the reason for correcting the stage (at least 5 characters).', code: 'STAGE_REASON_REQUIRED' });
  const now = Date.now();
  // A correction is not a customer contact: the first-contact deadline is not touched.
  db.transaction(() => {
    db.prepare('UPDATE leads SET status = ? WHERE id = ?').run(status, lead.id);
    db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)')
      .run(lead.id, req.user.id, 'note', `Stage corrected: ${STAGE_NAMES[lead.status] || lead.status} to ${STAGE_NAMES[status] || status}. Reason: ${reason}`, now);
    if (status === 'lost') closeOpenFollowUps(lead.id, req.user.id, 'Enquiry closed as lost by a manager');
  })();
  recordLeadActivity({ leadId: lead.id, eventType: 'stage_corrected', userId: req.user.id, channel: 'Desk', notes: reason, metadata: { from: lead.status, to: status, reason, ...(status === 'lost' ? { loss_reason: reason } : {}) } });
  auditStage(req.user, lead, status, reason, 'manager_correction');
  res.json(withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)));
});

// -- Call disposition (replaces manual status-picking in the Enquiries table for the calling
// workflow) — captures the outcome of a call attempt. Dispositions that imply a reschedule
// carry a callback_at; that's also logged as a lead_actions row so it reuses the existing
// next_followup_due notification sweep (routes/notifications.js) for the "reflect back" reminder.
// Keep this list in sync with DISPOSITIONS in public/js/app.js.
const DISPOSITIONS = {
  // Primary PM-Approved Outcomes (Step 4B)
  interested: { label: 'Interested', requires_callback: false, status: 'contacted' },
  quote_required: { label: 'Quote Required', requires_callback: false, status: 'contacted' },
  followup_required: { label: 'Follow-up Required', requires_callback: false, status: 'contacted' },
  callback: { label: 'Callback Scheduled', requires_callback: true, status: 'contacted' },
  no_answer: { label: 'No Answer', requires_callback: false, status: 'contacted' },
  not_reachable: { label: 'Not Reachable', requires_callback: false, status: 'contacted' },
  not_interested: { label: 'Not Interested', requires_callback: false, status: 'lost' },
  wrong_number: { label: 'Wrong Number', requires_callback: false, status: 'contacted' },

  // Existing Aliases & Legacy Keys (100% Backward Compatibility)
  interested_followup: { label: 'Interested — Follow Up', requires_callback: true, status: 'contacted' },
  quotation_requested: { label: 'Quotation Requested', requires_callback: false, status: 'contacted' },
  busy_callback: { label: 'Busy — Call Back Later', requires_callback: true, status: 'contacted' },
  will_buy_later: { label: 'Will Buy Later', requires_callback: true, status: 'contacted' },
  rnr: { label: 'RNR (Ring No Response)', requires_callback: true, status: 'contacted' },
  switched_off: { label: 'Switched Off', requires_callback: true, status: 'contacted' },
  // Connected-call outcomes for the two-step Log call card (owner, 30 Oct 2026).
  cost_high: { label: 'Price Too High', requires_callback: true, status: 'contacted' },
  not_responding: { label: 'Not Responding (No Clear Answer)', requires_callback: true, status: 'contacted' },
  already_purchased: { label: 'Already Bought Elsewhere', requires_callback: false, status: 'lost' },
  // Payment calls to a customer with an order (22 Nov 2026, owner: "where is paid in disposition").
  // The money itself is entered in the payment window (amount, mode, UTR, proof) and checked by Accounts.
  // The customer accepts the quotation on the call (22 Nov 2026): the card then marks the quotation accepted and opens
  // "Confirm order" (PO, payment terms) which creates the order; after that the payment outcomes take over.
  order_confirmed: { label: 'Accepted - confirming the order', requires_callback: false, status: 'contacted' },
  payment_done: { label: 'Customer has paid', requires_callback: false, status: 'contacted', payment: true },
  payment_promised: { label: 'Will pay on a date', requires_callback: true, status: 'contacted', payment: true },
  payment_issue: { label: 'Payment problem', requires_callback: false, status: 'contacted', payment: true },
  // 30 Nov 2026 (owner): technical questions (a call-back follows), a call that dropped while talking (call back), and a
  // customer who needs another language (POST /:id/language-handover gives the enquiry to a salesman who speaks it).
  technical_specs: { label: 'Wants technical specifications', requires_callback: true, status: 'contacted' },
  call_disconnected: { label: 'Call got disconnected', requires_callback: true, status: 'contacted' },
  language_barrier: { label: 'Language barrier', requires_callback: false, status: 'contacted' },
  // Not connected, and the salesman plans the next try (date, how: call / WhatsApp / e-mail / visit, why). It still
  // counts as an unanswered call for the no-answer rule, so the rule cannot be bypassed by planning a follow-up.
  followup_not_connected: { label: 'Not connected - follow-up planned', requires_callback: true, status: 'contacted' },
};

// No-connect dispositions don't dead-end a lead on the first call — real sales practice is to
// give it to a fresh voice before writing it off. Each time one of these is logged, the system
// hands the lead to a *different* Sales Engineer in the same state (and same city, if one's
// available) for the next attempt, cycling through up to assignment_rules.no_connect_max_attempts
// different people before finally closing it as lost. Whoever a lead has already been tried by
// is tracked in no_connect_tried_owners so nobody gets it twice. The rep picks their own callback_at
// — but once that callback comes due and gets logged as another no-connect outcome, ownership still
// rotates rather than looping forever.
// 17 Nov 2026 (gap fix): "Not Interested" was in this list, so on this path (dialer wrap-up, lead-action form) it
// handed the enquiry to another salesman, while the Log call card closed it as lost with a reason. The customer DID
// pick up and said no: it now closes as lost on every path (DISPOSITIONS.not_interested.status), with the reason.
const NOT_CONNECTED_DISPOSITIONS = ['rnr', 'switched_off', 'not_reachable', 'busy_callback', 'no_answer'];
const AUTO_RETRY_NO_CONNECT = ['not_interested'];

// Disposition (call remarks) is mandatory; remarks (sales person notes) are optional — both
// captured from the single Call Outcome popup on the frontend. callback_at is required only
// for dispositions that carry requires_callback, and can be re-sent later to reschedule.
router.patch('/:id/disposition', blockInsideSalesSalesActivity, require('../middleware/sales-engineer-presence').requireSalesEngineerCheckedIn, requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  const { disposition, callback_at, remarks, loss_reason } = req.body;
  const config = DISPOSITIONS[disposition];
  if (!config) return res.status(400).json({ error: 'Invalid disposition' });
  // 18 Dec 2026 (B4): a customer is never closed as lost without a reason, on any path.
  if (config.status === 'lost' && !['won', 'lost'].includes(lead.status) && String(loss_reason || '').trim().length < 3) return res.status(400).json({ error: 'Choose a reason before closing this enquiry as lost.', code: 'LOSS_REASON_REQUIRED' });
  const wrongNumber = disposition === 'wrong_number';
  // 13 Dec 2026 (SE corrections D4): a call outcome needs a call, and the number is with Inside Sales to verify. A reply
  // that came another way (e-mail, the customer calling in) is logged with Log Response / an incoming call.
  if (lead.disposition === 'wrong_number') return res.status(409).json({ error: 'This number is marked wrong and is with Inside Sales to verify. Calling resumes when they confirm or correct it. Log a reply that came by e-mail or an incoming call with Log Response.', code: 'NUMBER_TO_VERIFY' });

  const rules = getAssignmentRules();
  let callbackTs = null;
  let noConnectCount = lead.no_connect_count || 0;
  let willRotate = false;
  let newOwnerId = null;
  let triedOwnersStr = lead.no_connect_tried_owners;

  // 18 Dec 2026 (owner): an unanswered call is an attempt, not a contact. The next try is the engineer's chosen time or,
  // without one, set automatically inside office hours. Rotation to a fresh voice and closing after the configured tries
  // are first-contact rules only: a customer already reached keeps their stage and their engineer.
  const laterStage = require('../services/contact-status').reached(lead);
  if (NOT_CONNECTED_DISPOSITIONS.includes(disposition)) {
    noConnectCount += 1;
    const triedIds = (triedOwnersStr || '').split(',').filter(Boolean).map(Number);
    if (lead.owner_id && !triedIds.includes(lead.owner_id)) triedIds.push(lead.owner_id);
    if (callback_at) {
      const chosenTs = new Date(callback_at).getTime();
      if (!Number.isFinite(chosenTs) || chosenTs <= Date.now()) return res.status(400).json({ error: 'Choose a call-back time in the future, or leave it empty and the CRM sets the next try.' });
      callbackTs = chosenTs;
    } else callbackTs = require('../services/contact-status').nextTryAt(Date.now(), lead.owner_id);
    triedOwnersStr = triedIds.join(',');

    if (!laterStage && noConnectCount < rules.no_connect_max_attempts) {
      const candidateIds = stateSalesStaffIds(lead.state, lead.city, lead.product).filter((id) => !triedIds.includes(id));
      const next = pickLeastLoadedStaff(null, candidateIds, { place: { city: lead.city, state: lead.state, pincode: lead.pincode, lat: lead.geo_lat, lng: lead.geo_lng } });
      if (next) {
        if (AUTO_RETRY_NO_CONNECT.includes(disposition)) callbackTs = Date.now() + rules.no_connect_retry_days * 24 * 60 * 60 * 1000;
        newOwnerId = next.id;
        willRotate = true;
        triedOwnersStr = triedIds.join(',');
      }
      // No fresh Sales Engineer free in this state/city: the same engineer tries again at the next try time.
    }
  } else {
    // Any connect disposition breaks a no-connect streak — the customer engaged again.
    noConnectCount = 0;
    triedOwnersStr = null;
    if (config.requires_callback) {
      callbackTs = callback_at ? new Date(callback_at).getTime() : NaN;
      if (!Number.isFinite(callbackTs) || callbackTs <= Date.now()) {
        return res.status(400).json({ error: 'A valid future callback date/time is required for this disposition' });
      }
    } else if (callback_at) {
      const parsed = new Date(callback_at).getTime();
      if (Number.isFinite(parsed) && parsed > Date.now()) {
        callbackTs = parsed;
      }
    }
  }

  const now = Date.now();
  // Dispositions never reopen or downgrade a lead that's already won/lost through the real
  // pipeline (quotation win, explicit status change) — they only move new/assigned/contacted forward.
  // A no-connect outcome either rotates to a fresh owner (status back to 'assigned', a clean
  // slate for them) or exhausts and closes as 'lost' — it never just sits at 'contacted' forever.
  const exhausted = NOT_CONNECTED_DISPOSITIONS.includes(disposition) && !laterStage && noConnectCount >= rules.no_connect_max_attempts;
  let nextStatus = ['won', 'lost'].includes(lead.status)
    ? lead.status
    : NOT_CONNECTED_DISPOSITIONS.includes(disposition) ? (willRotate ? 'assigned' : exhausted ? 'lost' : lead.status) : wrongNumber ? lead.status : config.status;
  // "Not connected - follow-up planned" is also an unanswered call: it never moves the stage and never counts as contact.
  const plannedNoAnswer = !NOT_CONNECTED_DISPOSITIONS.includes(disposition) && require('../services/contact-status').isUnanswered(disposition);
  if (plannedNoAnswer && !['won', 'lost'].includes(lead.status)) nextStatus = lead.status;
  if (nextStatus === 'lost') callbackTs = null;
  const slaHours = lead.sla_hours || 4;
  let assignedEmployee = null;
  const assignment = require('../services/lead-assignment');
  const saved = assignment.withAssignmentLock(() => {
    const fresh = db.prepare('SELECT * FROM leads WHERE id=?').get(lead.id);
    if (!fresh || Number(fresh.owner_id || 0) !== Number(lead.owner_id || 0)) return { conflict: true };
    if (newOwnerId) {
      const triedIds = (triedOwnersStr || '').split(',').filter(Boolean).map(Number);
      const candidates = stateSalesStaffIds(fresh.state, fresh.city, fresh.product).filter((id) => !triedIds.includes(Number(id)));
      const next = assignment.choose(fresh, { candidateIds: candidates });
      if (next) {
        const applied = assignment.applyInTransaction(fresh, next, { expectedOwnerId: fresh.owner_id, method: 'auto',
          historyReason: 'no_connect_rotation', reassignmentType: 'AUTO', actorId: req.user.id,
          reason: 'No-connect call disposition rotation', status: 'assigned', slaHours,
          slaDeadline: now + slaHours * 60 * 60 * 1000 });
        if (applied.assigned) { assignedEmployee = next; newOwnerId = next.id; }
        else return { conflict: true };
      } else {
        // Nobody fresh is free at this moment: the same engineer keeps it and tries again at the next try time.
        willRotate = false; newOwnerId = null; nextStatus = lead.status;
      }
    }
    const updated = db.prepare(`UPDATE leads SET disposition = ?, disposition_updated_at = ?, callback_at = ?, status = ?,
      no_connect_count = ?, no_connect_tried_owners = ?, first_contacted_at = COALESCE(first_contacted_at, ?)
      WHERE id = ? AND owner_id IS ?`).run(disposition, now, callbackTs, nextStatus, noConnectCount, triedOwnersStr, wrongNumber ? null : now, lead.id, newOwnerId || lead.owner_id || null);
    return updated.changes ? { saved: true } : { conflict: true };
  });
  if (!saved.saved) return res.status(409).json({ error: 'The enquiry assignment changed while saving this call. Refresh and try again.' });
  if (!NOT_CONNECTED_DISPOSITIONS.includes(disposition) && !plannedNoAnswer && !wrongNumber) require('../services/lead-first-contact-sla').markValidContact(lead.id, now);
  if (wrongNumber) require('../services/lead-first-contact-sla').pauseForNumberCheck(lead.id, req.user.id, now);
  if (nextStatus !== lead.status) auditStage(req.user, lead, nextStatus, `Call outcome: ${config.label}${loss_reason ? ` (${String(loss_reason).trim().slice(0, 120)})` : ''}`, 'call');
  if (nextStatus === 'lost' && lead.status !== 'lost') closeOpenFollowUps(lead.id, req.user.id, `Enquiry closed: ${config.label}`);

  const invalidTag = disposition === 'wrong_number' ? ' [Invalid Phone Number]' : '';
  let noteText = remarks && remarks.trim() ? `${config.label}${invalidTag} — ${remarks.trim()}` : `${config.label}${invalidTag}`;
  if (NOT_CONNECTED_DISPOSITIONS.includes(disposition)) {
    const tryAt = callbackTs ? new Date(callbackTs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    noteText += nextStatus === 'lost'
      ? ' (final — closed as lost after ' + noConnectCount + ' attempt' + (noConnectCount === 1 ? '' : 's') + ')'
      : willRotate ? ` (attempt ${noConnectCount} of ${rules.no_connect_max_attempts} — handed to a different Sales Engineer, next try ${tryAt})`
        : ` (attempt ${noConnectCount}${laterStage ? '' : ` of ${rules.no_connect_max_attempts}`} — next try ${tryAt})`;
  }
  db.prepare(`INSERT INTO lead_actions (lead_id, user_id, type, notes, next_followup_at, created_at, disposition)
    VALUES (?,?,?,?,?,?,?)`).run(lead.id, req.user.id, 'call', noteText, callbackTs || (callback_at || null), now, disposition || null);
  // A reason for a lost outcome is kept the same way the Log call card keeps it, so the Sales report shows it (17 Nov 2026).
  if (nextStatus === 'lost' && loss_reason && String(loss_reason).trim()) {
    recordLeadActivity({ leadId: lead.id, eventType: 'customer_responded', userId: req.user.id, channel: 'Call', notes: `${noteText} [Reason: ${String(loss_reason).trim().slice(0, 120)}]`, metadata: { disposition, loss_reason: String(loss_reason).trim().slice(0, 120) } });
  }

  if (callbackTs) upsertFollowUpTask(lead.id, newOwnerId || lead.owner_id, callbackTs, config.label);
  if (NOT_CONNECTED_DISPOSITIONS.includes(disposition) || plannedNoAnswer) {
    try { recordLeadActivity({ leadId: lead.id, eventType: 'contact_attempted', userId: req.user.id, channel: 'Call', notes: noteText, metadata: { disposition, task_due_at: callbackTs || null } }); } catch (_) { /* the call row is the record */ }
  }

  const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
  if (newOwnerId) notifyNewEnquiryOwner(updated, newOwnerId);
  res.json({ ...withOwnerName(updated), contact_status: require('../services/contact-status').statusOf(updated), next_try_at: NOT_CONNECTED_DISPOSITIONS.includes(disposition) ? callbackTs || null : null });
});

// GET /api/leads/:id/eligible-engineers - lists candidate sales engineers for reassignment
router.get('/:id/eligible-engineers', requireTier(...MANAGEMENT_TIERS, 'inside_sales', 'crm_admin'), requireModulePermission('lead_assignment', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (req.user.role !== 'admin' && !isLeadVisible(lead, req.user)) {
    return res.status(403).json({ error: 'This lead is outside your access scope' });
  }

  const eligibleIds = stateSalesStaffIds(lead.state, lead.city, lead.product);
  const staff = eligibleIds.length ? db.prepare("SELECT id, name, email, role, tier, state, branch, availability_status, assigned_cities, assigned_products FROM users WHERE id IN (" + eligibleIds.map(() => '?').join(',') + ") AND role = 'staff' AND tier = 'sales_engineer' AND is_active = 1").all(...eligibleIds) : [];

  const today = getTodayKolkataISO();
  const attendanceRows = db.prepare('SELECT user_id, status FROM attendance WHERE work_date = ?').all(today);
  const attendanceMap = new Map(attendanceRows.map((r) => [r.user_id, r.status]));

  const list = staff.map(s => {
    const openCount = db.prepare("SELECT COUNT(*) as c FROM leads WHERE owner_id = ? AND status NOT IN ('won', 'lost')").get(s.id).c;
    const attStatus = attendanceMap.get(s.id) || 'not_checked_in';
    const selectable = Boolean(pickLeastLoadedStaff(null, [s.id]));

    return {
      id: s.id,
      name: s.name,
      email: s.email,
      state: s.state,
      branch: s.branch,
      assigned_cities: s.assigned_cities || '',
      assigned_products: s.assigned_products || '',
      availability_status: s.availability_status || (attStatus === 'present' ? 'Active' : (attStatus === 'on_break' ? 'On Break' : 'Active')),
      attendance_status: attStatus,
      open_leads_count: openCount,
      matches_city: true,
      matches_product: true,
      is_qualified: selectable,
      is_available: selectable,
      is_current_owner: lead.owner_id === s.id
    };
  });

  res.json(list.filter((u) => u.is_qualified).sort((a, b) => a.open_leads_count - b.open_leads_count || a.id - b.id));
});

// POST /api/leads/:id/assign - workload-balanced auto-assign, sets the SLA clock.
// Reassigning leads to other staff is a management/enquiry-desk action — individual-contributor tiers can't call this.
// Who would get this enquiry under the assignment rule (eligible coverage, then least busy), without
// assigning it (24 Nov 2026: shown in the Assign window so the desk sees the suggestion and the reason).
router.get('/:id/assign-suggestion', requireTier(...MANAGEMENT_TIERS, 'inside_sales', 'crm_admin'), requireModulePermission('lead_assignment', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (req.user.role !== 'admin' && !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const covering = stateSalesStaffIds(lead.state, lead.city, lead.product);
  const pick = pickLeastLoadedStaff(null, covering, { place: { city: lead.city, state: lead.state, pincode: lead.pincode, lat: lead.geo_lat, lng: lead.geo_lng } });
  const rule = 'least_busy';
  if (!pick) {
    // 10 Dec 2026: the reason names the real cause. It always said "Nobody in this state is Active right now", even
    // when engineers were checked in but none covered the enquiry's city (Inside Sales was sent the wrong way).
    const coverage = require('../services/sales-engineer-coverage');
    const state = canonicalState(lead.state);
    const verifiedCity = state && lead.city && String(lead.city).trim() ? coverage.resolveCity(lead.city, state) : null;
    const reason = !verifiedCity
      ? 'The city or state is missing or not in the verified list, so no engineer can be matched. Correct or verify the location first.'
      : !covering.length
        ? `No active Sales Engineer covers ${verifiedCity}, ${state}${lead.product ? ' for this product' : ''}. The Super Admin can add this city to an engineer's coverage.`
        : `${covering.length} Sales Engineer${covering.length === 1 ? ' covers' : 's cover'} ${verifiedCity}, but none is checked in and free right now (not on leave or a break).`;
    return res.json({ suggestion: null, rule, reason });
  }
  const reason = pick.assign_reason ? pick.assign_reason.replace(/^nearest: /, 'Nearest: ') : `Least busy: ${pick.pending} pending calls, ${pick.open} open enquiries`;
  res.json({ suggestion: { id: pick.id, name: pick.name, distance_km: pick.distance_km == null ? null : pick.distance_km, pending: pick.pending, open: pick.open }, rule, reason });
});

router.post('/:id/assign', requireTier(...MANAGEMENT_TIERS, 'inside_sales', 'crm_admin'), requireModulePermission('lead_assignment', ['E', 'A']), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  // Found during the State Head Panel security audit: this endpoint had no visibility check at
  // all, so a State Head who knew/guessed a lead id outside their own state could still trigger
  // a real reassignment of it. super_admin remains unrestricted (all_india by design).
  if (req.user.role !== 'admin' && !isLeadVisible(lead, req.user)) {
    return res.status(403).json({ error: 'This lead is outside your access scope' });
  }

  const requested = req.body && req.body.owner_id != null && String(req.body.owner_id).trim() !== '';
  const suppliedReason = String((req.body && req.body.reason) || '').replace(/[<>]/g, '').trim().slice(0, 500);
  if (requested && suppliedReason.length < 5) return res.status(400).json({ error: 'Give a reason of at least 5 characters before manually assigning or reassigning this enquiry.' });
  const reason = requested ? suppliedReason : 'Automatic assignment using eligible lowest-workload rule';

  const assignmentService = require('../services/lead-assignment');
  const assignment = assignmentService.assignExisting(lead.id, {
    targetId: requested ? req.body.owner_id : null,
    method: requested ? 'manual' : 'auto',
    reason,
    // 10 Dec 2026: the service records options.detail in assignment_history; without it the manager's required
    // reason was replaced by the automatic "Lowest workload..." text (inside-sales-exceptions suite caught it).
    detail: requested ? suppliedReason : undefined,
    actorId: req.user.id,
    status: 'assigned',
    historyReason: requested ? (lead.owner_id ? 'manual_reassign' : 'initial_assign') : 'initial_assign',
    reassignmentType: requested ? 'MANUAL' : 'AUTO',
    requireUnassigned: !lead.owner_id,
    alert: !requested,
  });
  if (assignment.notFound) return res.status(404).json({ error: 'Lead not found' });
  if (assignment.noEligible) return res.status(400).json({ error: requested
    ? 'Select an active Sales Engineer who is eligible for this enquiry’s state, city, product and current availability.'
    : 'No eligible, available Sales Engineer is configured for this enquiry. It remains in the Unassigned queue.' });
  if (assignment.conflict) return res.status(409).json({ error: 'This enquiry changed while it was being assigned. Refresh and try again.' });
  if (assignment.unchanged) return res.json({ ...withOwnerName(assignment.lead), unchanged: true });
  if (!assignment.assigned) return res.status(409).json({ error: 'This enquiry cannot be assigned in its current state.' });
  try { require('../services/inside-sales-corrections').resolveAssignmentException(lead.id, req.user.id); } catch (_) {}
  res.json(withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)));
});

// Super Admin action for leads imported before the branch team existed. Each unassigned
// lead is handed to the least-loaded Sales Engineer in the same operating state.
router.post('/assign-by-state', requireTier('super_admin'), (req, res) => {
  require('../services/lead-details-intake').ensureSchema();
  const rows = db.prepare("SELECT * FROM leads WHERE owner_id IS NULL AND status = 'new' AND COALESCE(details_missing, 0) = 0").all();
  let assigned = 0;
  let skipped = 0;
  rows.forEach((lead) => {
    const result = require('../services/lead-assignment').assignExisting(lead.id, {
      method: 'manual', actorId: req.user.id, historyReason: 'initial_assign',
      reason: 'Bulk assignment by Super Admin', detail: 'Bulk assignment by Super Admin',
      reassignmentType: 'MANUAL', requireUnassigned: true, status: 'assigned',
    });
    if (result.assigned) {
      db.prepare('UPDATE leads SET branch=? WHERE id=?').run(branchForState(lead.state), lead.id);
      assigned++;
    } else skipped++;
  });
  if (assigned > 0) audit(req.user.id, 'lead_assigned_bulk', 'lead', 'assign-by-state', { assigned, skipped });
  res.json({ assigned, skipped, message: `${assigned} leads assigned by state; ${skipped} skipped because no active Sales Engineer exists in that state` });
});

// -- Technical Data Collection (stage 5A) --

// Tiers permitted to CREATE or EDIT engineer technical data.
const TECH_DATA_WRITE_TIERS = new Set(['super_admin', 'sales_engineer', 'service_engineer']);

/**
 * Gate for technical-data writes. Returns null when allowed, or an error object otherwise.
 * Kept as a helper (rather than an inline requireTier) because the tier check has to combine
 * with the existing per-lead scope check, and because the ownership rule for sales engineers is
 * specific: an SE may write only for a lead they own.
 */
function techDataWriteGuard(req, lead) {
  const user = req.user || {};
  if (user.role === 'admin' || user.tier === 'super_admin') return null;

  const tier = user.tier;
  if (!TECH_DATA_WRITE_TIERS.has(tier)) {
    return { status: 403, error: 'Technical data is engineer-entered. Your role can review progress but cannot create or edit it.' };
  }

  // A sales engineer owns the technical sizing for their own enquiries only. Being in the right
  // branch is not sufficient -- this stops one SE overwriting another SE's technical record.
  if (tier === 'sales_engineer' && lead.owner_id != null && lead.owner_id !== user.id) {
    return { status: 403, error: 'You can only enter technical data for enquiries assigned to you.' };
  }

  return null;
}

router.get('/:id/technical-data', requireModulePermission('technical_data', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const row = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(req.params.id);
  const files = db.prepare('SELECT id, field_name, original_name, file_path, uploaded_by, created_at FROM technical_data_files WHERE lead_id = ? ORDER BY created_at DESC').all(req.params.id);
  const updater = row && row.updated_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(row.updated_by) : null;
  res.json(row ? {
    ...row,
    files,
    updated_by_name: updater ? updater.name : null,
    lead_name: lead.name,
    company: lead.company,
    product: lead.product,
    phone: lead.phone,
    city: lead.city,
    state: lead.state
  } : null);
});

router.post('/:id/technical-data', blockInsideSalesTechnicalWrites, requireModulePermission('technical_data', ['C', 'E']), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  // Must run AFTER the scope check so an out-of-scope lead still reads as 403 'outside scope'
  // rather than leaking the fact that the caller also lacks write permission.
  const blocked = techDataWriteGuard(req, lead);
  if (blocked) return res.status(blocked.status).json({ error: blocked.error });

  const {
    requirement_form, technical_input, plant_layout_note, utility_requirement,
    product_sample_details, capacity_requirement, budget_timeline, application_study,
    pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec, compressed_air,
    nitrogen_flushing, status
  } = req.body;

  const targetStatus = status === 'completed' ? 'completed' : 'draft';

  // Server-side mandatory-field validation for completion:
  if (targetStatus === 'completed') {
    const missing = [];
    if (!technical_input || !technical_input.trim()) missing.push('Machine Model / Technical Description');
    if (!product_sample_details || !product_sample_details.trim()) missing.push('Product Sample Details');
    if (!pouch_type || !pouch_type.trim()) missing.push('Packaging / Container Format');
    if ((!capacity_requirement || !capacity_requirement.trim()) && (!speed_ppm || !speed_ppm.trim())) {
      missing.push('Speed / Capacity Requirement');
    }
    if (missing.length > 0) {
      return res.status(400).json({
        error: `Mandatory technical fields required to complete TIDS: ${missing.join(', ')}`,
        missing_fields: missing
      });
    }
  }

  const existing = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(req.params.id);
  const now = Date.now();
  let recordId;

  if (existing) {
    recordId = existing.id;
    db.prepare(`UPDATE technical_data SET
      requirement_form = @requirement_form,
      technical_input = @technical_input,
      plant_layout_note = @plant_layout_note,
      utility_requirement = @utility_requirement,
      product_sample_details = @product_sample_details,
      capacity_requirement = @capacity_requirement,
      budget_timeline = @budget_timeline,
      application_study = @application_study,
      status = @status,
      pouch_type = @pouch_type,
      filling_range = @filling_range,
      speed_ppm = @speed_ppm,
      sealing_type = @sealing_type,
      electrical_spec = @electrical_spec,
      compressed_air = @compressed_air,
      nitrogen_flushing = @nitrogen_flushing,
      updated_at = @updated_at,
      updated_by = @updated_by
      WHERE id = @id`).run({
        id: existing.id,
        requirement_form: requirement_form ? requirement_form.trim() : null,
        technical_input: technical_input ? technical_input.trim() : null,
        plant_layout_note: plant_layout_note ? plant_layout_note.trim() : null,
        utility_requirement: utility_requirement ? utility_requirement.trim() : null,
        product_sample_details: product_sample_details ? product_sample_details.trim() : null,
        capacity_requirement: capacity_requirement ? capacity_requirement.trim() : null,
        budget_timeline: budget_timeline ? budget_timeline.trim() : null,
        application_study: application_study ? application_study.trim() : null,
        status: targetStatus,
        pouch_type: pouch_type ? pouch_type.trim() : null,
        filling_range: filling_range ? filling_range.trim() : null,
        speed_ppm: speed_ppm ? speed_ppm.trim() : null,
        sealing_type: sealing_type ? sealing_type.trim() : null,
        electrical_spec: electrical_spec ? electrical_spec.trim() : null,
        compressed_air: compressed_air ? compressed_air.trim() : null,
        nitrogen_flushing: nitrogen_flushing ? nitrogen_flushing.trim() : null,
        updated_at: now,
        updated_by: req.user.id
      });
  } else {
    const info = db.prepare(`INSERT INTO technical_data (
      lead_id, requirement_form, technical_input, plant_layout_note, utility_requirement,
      product_sample_details, capacity_requirement, budget_timeline, application_study,
      status, pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec,
      compressed_air, nitrogen_flushing, updated_at, updated_by, created_at
    ) VALUES (
      @lead_id, @requirement_form, @technical_input, @plant_layout_note, @utility_requirement,
      @product_sample_details, @capacity_requirement, @budget_timeline, @application_study,
      @status, @pouch_type, @filling_range, @speed_ppm, @sealing_type, @electrical_spec,
      @compressed_air, @nitrogen_flushing, @updated_at, @updated_by, @created_at
    )`).run({
      lead_id: req.params.id,
      requirement_form: requirement_form ? requirement_form.trim() : null,
      technical_input: technical_input ? technical_input.trim() : null,
      plant_layout_note: plant_layout_note ? plant_layout_note.trim() : null,
      utility_requirement: utility_requirement ? utility_requirement.trim() : null,
      product_sample_details: product_sample_details ? product_sample_details.trim() : null,
      capacity_requirement: capacity_requirement ? capacity_requirement.trim() : null,
      budget_timeline: budget_timeline ? budget_timeline.trim() : null,
      application_study: application_study ? application_study.trim() : null,
      status: targetStatus,
      pouch_type: pouch_type ? pouch_type.trim() : null,
      filling_range: filling_range ? filling_range.trim() : null,
      speed_ppm: speed_ppm ? speed_ppm.trim() : null,
      sealing_type: sealing_type ? sealing_type.trim() : null,
      electrical_spec: electrical_spec ? electrical_spec.trim() : null,
      compressed_air: compressed_air ? compressed_air.trim() : null,
      nitrogen_flushing: nitrogen_flushing ? nitrogen_flushing.trim() : null,
      updated_at: now,
      updated_by: req.user.id,
      created_at: now
    });
    recordId = info.lastInsertRowid;
  }

  audit(
    req.user.id,
    targetStatus === 'completed' ? 'technical_data_completed' : 'technical_data_draft_saved',
    'lead',
    req.params.id,
    { technical_data_id: recordId, status: targetStatus, updated_by: req.user.id }
  );

  const updatedRow = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(recordId);
  res.status(existing ? 200 : 201).json(updatedRow);
});

// -- Technical Data file uploads (Plant Layout Upload / Document Upload) --
router.post('/:id/technical-data/files', blockInsideSalesTechnicalWrites, requireModulePermission('technical_data', ['C', 'E']), (req, res) => {
  upload.single('file')(req, res, (uploadErr) => {
    if (uploadErr instanceof multer.MulterError) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File exceeds maximum permitted size of 10 MB' });
      }
      return res.status(400).json({ error: `Upload error: ${uploadErr.message}` });
    } else if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message });
    }

    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
    if (!lead) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ error: 'Lead not found' });
    }
    if (!isLeadVisible(lead, req.user)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(403).json({ error: 'This lead is outside your access scope' });
    }
    const blockedFileWrite = techDataWriteGuard(req, lead);
    if (blockedFileWrite) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(blockedFileWrite.status).json({ error: blockedFileWrite.error });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const fieldName = req.body.field_name;
    if (!TECH_FILE_FIELDS.includes(fieldName)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'field_name must be one of: ' + TECH_FILE_FIELDS.join(', ') });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    const allowedExtensions = fieldName === 'plant_layout' ? TECH_LAYOUT_EXTS : TECH_DOCUMENT_EXTS;
    if (!allowedExtensions.includes(ext)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: `Invalid file type "${ext}". Allowed types: ${allowedExtensions.join(', ')}` });
    }
    if (['.mp4', '.mov', '.webm'].includes(ext) && !hasExpectedVideoSignature(req.file.path, ext)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: `The video content does not match the "${ext}" file type.` });
    }

    const row = {
      lead_id: req.params.id, field_name: fieldName, original_name: req.file.originalname,
      file_path: req.file.filename, uploaded_by: req.user.id, created_at: Date.now(),
    };
    const info = db.prepare(`INSERT INTO technical_data_files
      (lead_id, field_name, original_name, file_path, uploaded_by, created_at)
      VALUES (@lead_id,@field_name,@original_name,@file_path,@uploaded_by,@created_at)`).run(row);
    res.status(201).json({ ...row, id: info.lastInsertRowid });
  });
});

router.get('/:id/technical-data/files', requireModulePermission('technical_data', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const rows = db.prepare('SELECT * FROM technical_data_files WHERE lead_id = ? ORDER BY created_at DESC').all(req.params.id);
  res.json(rows);
});

/**
 * Resolves a technical_data_files row to an absolute path on disk.
 *
 * Two layouts coexist in this table:
 *  - manual uploads, stored as a bare filename inside uploads/technical-data/<lead_id>/
 *  - inbound email attachments, stored as a project-root-relative path (uploads/email-enquiries/...)
 * Anything that escapes the uploads directory returns null, so a tampered row cannot be used to
 * read an arbitrary file from the server.
 */
function resolveTechnicalFilePath(row) {
  // Everything must sit inside the uploads folder (config/uploads.js; isInside() adds the trailing
  // separator so that a sibling directory such as "uploads-evil" cannot satisfy the check).
  const candidates = [
    uploadPaths.resolveStoredUploadsPath(row.file_path),
    path.resolve(uploadPaths.readPath('technical-data', String(row.lead_id), row.file_path)),
  ];
  for (const candidate of candidates) {
    if (candidate && uploadPaths.isInsideUploads(candidate) && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Builds a Content-Disposition header value that cannot be broken out of by a crafted filename
 * (CR/LF and quote characters are stripped rather than escaped).
 */
function attachmentDisposition(filename) {
  const safe = String(filename || 'download').replace(/[\r\n"]/g, '_').trim() || 'download';
  return `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

router.get('/:id/technical-data/files/:fileId/download', requireModulePermission('technical_data', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM technical_data_files WHERE id = ? AND lead_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  const absolute = resolveTechnicalFilePath(row);
  if (!absolute) return res.status(404).json({ error: 'File is no longer available on the server' });
  // Always as a download, never rendered inline: these are customer-supplied documents, and
  // rendering an .svg/.html attachment in the browser's origin would be a stored-XSS vector.
  res.setHeader('Content-Disposition', attachmentDisposition(row.original_name));
  res.sendFile(absolute);
});

router.delete('/:id/technical-data/files/:fileId', requireModulePermission('technical_data', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  // Deleting a technical attachment is an edit of the engineer's record, so it is gated the
  // same way as creating one.
  const blockedFileDelete = techDataWriteGuard(req, lead);
  if (blockedFileDelete) return res.status(blockedFileDelete.status).json({ error: blockedFileDelete.error });
  const row = db.prepare('SELECT * FROM technical_data_files WHERE id = ? AND lead_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  const absolute = resolveTechnicalFilePath(row);
  if (absolute) fs.unlink(absolute, () => {});
  db.prepare('DELETE FROM technical_data_files WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

// ============================================================================
// Lead 360 > Documents
//
// One read-only view of every document already attached to a lead, wherever it currently lives.
// The five existing stores are NOT copied or re-pointed — this aggregates them by their existing
// join paths and links to the SAME download endpoints that already serve them. That keeps a single
// copy of each file, and keeps the per-store ownership rules (who may see a quotation, an AMC
// contract, an order approval) exactly as they are today.
//
// Only NEW files uploaded from this tab are written, into lead_documents.
// ============================================================================
const LEAD_DOC_UPLOAD_DIR = uploadPaths.uploadPath('lead-documents');

// Same security work as the other upload paths, reused rather than re-implemented:
//   - the Settings attachment policy supplies BOTH the extension allow-list and the size caps
//   - safeAttachmentName() sanitises the name before it touches the filesystem
//   - evaluateAttachment() is the single verdict function (extension + size in one place)
//   - the file is resolved back through the traversal-safe uploads/ prefix before it is sent
const leadDocUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(LEAD_DOC_UPLOAD_DIR, String(req.params.id).replace(/[^a-zA-Z0-9\-_]/g, ''));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${safeAttachmentName(file.originalname)}`);
    },
  }),
  // Generous hard ceiling only. The real, admin-editable limit is policy.max_file_bytes, enforced
  // in the handler below; this just stops a hostile multi-gigabyte upload before it fills the disk.
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
});

// GET /api/leads/:id/documents — everything attached to this lead, grouped by where it came from.
router.get('/:id/documents', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  const base = `/api/leads/${encodeURIComponent(lead.id)}`;
  const uploaderName = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name || null) : null);
  const shape = (f) => ({
    source: f.source,
    id: f.id,
    name: f.original_name,
    uploaded_by_name: uploaderName(f.uploaded_by),
    created_at: f.created_at,
    size: f.file_size ?? null,
    download_url: f.download_url,
  });

  // technical_data_files holds BOTH the TIDS attachments and, in the same table, the files that
  // arrived with an inbound email (field_name = 'email_attachment'). They are separated here by
  // that column so the user sees "Email attachment" and "Technical data" as different things.
  const techFiles = checkModulePermission(req.user, 'technical_data', 'V')
    ? db.prepare('SELECT * FROM technical_data_files WHERE lead_id = ? ORDER BY created_at DESC').all(lead.id)
    : [];
  const technical_data = techFiles.filter((f) => f.field_name !== 'email_attachment')
    .map((f) => shape({ ...f, source: 'technical_data', download_url: `${base}/technical-data/files/${f.id}/download` }));
  const email_attachments = techFiles.filter((f) => f.field_name === 'email_attachment')
    .map((f) => shape({ ...f, source: 'email_attachment', download_url: `${base}/technical-data/files/${f.id}/download` }));

  // Quotation files hang off quotations, which hang off the lead.
  const quotation_files = checkModulePermission(req.user, 'quotations', 'V') ? db.prepare(`
    SELECT qf.*, q.id AS quotation_ref
    FROM quotation_files qf JOIN quotations q ON q.id = qf.quotation_id
    WHERE q.lead_id = ? ORDER BY qf.created_at DESC`).all(lead.id)
    .map((f) => shape({ ...f, source: 'quotation', download_url: `/api/quotations/${encodeURIComponent(f.quotation_id)}/files/${f.id}/download` })) : [];

  // Order approval files hang off orders, which hang off the lead.
  const order_approval_files = checkModulePermission(req.user, 'order_management', 'V') ? db.prepare(`
    SELECT af.*, af.order_id AS approval_order_id
    FROM order_approval_files af JOIN orders o ON o.id = af.order_id
    WHERE o.lead_id = ? ORDER BY af.created_at DESC`).all(lead.id)
    .map((f) => shape({ ...f, source: 'order_approval', download_url: `/api/orders/${encodeURIComponent(f.approval_order_id)}/approvals/${encodeURIComponent(f.item)}/files/${f.id}/download` })) : [];

  // AMC files hang off the AMC contract, which points at the lead.
  const amc_files = checkModulePermission(req.user, 'amc_management', 'V') ? db.prepare(`
    SELECT af.*, a.id AS amc_ref FROM amc_files af JOIN amc a ON a.id = af.amc_id
    WHERE a.lead_id = ? ORDER BY af.created_at DESC`).all(lead.id)
    .map((f) => shape({ ...f, source: 'amc', download_url: `/api/amc/${encodeURIComponent(f.amc_ref)}/files/${f.id}/download` })) : [];

  const lead_documents = db.prepare('SELECT * FROM lead_documents WHERE lead_id = ? ORDER BY created_at DESC').all(lead.id)
    .map((f) => shape({ ...f, source: 'lead_document', download_url: `${base}/documents/${f.id}/download` }));

  // 19 Dec 2026 (dealer audit E10): files a dealer uploaded in the dealer portal on this enquiry, its orders or its service
  // tickets. They were visible only to the dealer. Read-only here; same lead scope as every other group.
  let dealer_uploads = [];
  try {
    const orderIds = db.prepare('SELECT id FROM orders WHERE lead_id = ?').all(lead.id).map((r) => String(r.id));
    let ticketIds = []; try { ticketIds = db.prepare('SELECT id FROM service_complaints WHERE lead_id = ?').all(lead.id).map((r) => String(r.id)); } catch (_) { ticketIds = []; }
    const inQ = (a) => a.map(() => '?').join(',') || "''";
    // 23 Dec 2026 (owner decision H): customer-level and spare-request uploads reach the enquiry through dealer_uploads.lead_id
    // (set when the dealer uploads); a customer's file also shows on the customer's first enquiry (its customer key).
    let hasLeadCol = false; try { hasLeadCol = db.prepare('PRAGMA table_info(dealer_uploads)').all().some((c) => c.name === 'lead_id'); } catch (_) { hasLeadCol = false; }
    dealer_uploads = db.prepare(`SELECT * FROM dealer_uploads WHERE (entity_type = 'enquiry' AND entity_id = ?) OR (entity_type = 'order' AND entity_id IN (${inQ(orderIds)})) OR (entity_type = 'service' AND entity_id IN (${inQ(ticketIds)})) OR (entity_type = 'customer' AND entity_id = ?)${hasLeadCol ? ' OR lead_id = ?' : ''} ORDER BY uploaded_at DESC`)
      .all(lead.id, ...orderIds, ...ticketIds, lead.id, ...(hasLeadCol ? [lead.id] : []))
      .map((f) => shape({ id: f.id, original_name: `${f.original_name}${f.entity_type !== 'enquiry' ? ` (${f.entity_type} ${f.entity_id})` : ''}${f.category ? ` - ${f.category}` : ''}`, uploaded_by: f.uploaded_by, created_at: f.uploaded_at, file_size: f.size, source: 'dealer_upload', download_url: `${base}/dealer-uploads/${f.id}/download` }));
  } catch (_) { dealer_uploads = []; /* the dealer portal tables are created on first use */ }

  const groups = [
    { key: 'lead_document', label: 'Lead Documents', description: 'Anything you attach to this lead.', editable: true, files: lead_documents },
    { key: 'dealer_upload', label: 'From the dealer', description: 'Uploaded by the dealer in the dealer portal.', editable: false, files: dealer_uploads },
    { key: 'technical_data', label: 'Technical Data', description: 'Plant layouts and specification sheets (TIDS).', editable: false, files: technical_data },
    { key: 'email_attachment', label: 'Email Attachments', description: 'Files that arrived with an inbound email enquiry.', editable: false, files: email_attachments },
    { key: 'quotation', label: 'Quotation Documents', description: 'Attached to quotations raised for this lead.', editable: false, files: quotation_files },
    { key: 'order_approval', label: 'Order Approvals', description: 'Purchase-order approval paperwork.', editable: false, files: order_approval_files },
    { key: 'amc', label: 'AMC Contracts', description: 'Annual maintenance contract paperwork.', editable: false, files: amc_files },
  ];

  const policy = getAttachmentPolicy();
  res.json({
    groups,
    total_files: groups.reduce((n, g) => n + g.files.length, 0),
    // Surfaced so the upload form can state the live limits instead of guessing at them.
    upload_policy: {
      allowed_extensions: policy.allowed_extensions,
      max_file_bytes: policy.max_file_bytes,
    },
  });
});

// POST /api/leads/:id/documents — attach a general document to the lead.
router.post('/:id/documents', requireModulePermission('enquiries_leads', 'C'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  leadDocUpload.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      const message = uploadErr instanceof multer.MulterError
        ? (uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'That file is too large to upload.'
          : 'That file could not be uploaded.')
        : 'That file could not be uploaded.';
      return res.status(400).json({ error: message });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    // One policy check, exactly the same call the inbound-email attachment path uses. Anything
    // the email path refuses is refused here too, and the uploaded temp file is removed.
    const policy = getAttachmentPolicy();
    const verdict = evaluateAttachment({ filename: req.file.originalname, size: req.file.size }, policy);
    if (!verdict.allowed) {
      fs.unlink(req.file.path, () => {});
      const reason = {
        extension_not_allowed: `".${verdict.extension}" files are not allowed. Allowed types: ${policy.allowed_extensions.map((e) => '.' + e).join(', ')}`,
        file_too_large: 'That file is larger than the per-file limit.',
        no_file_extension: 'That file has no extension, so its type cannot be checked.',
      }[verdict.reason] || 'That file type is not allowed.';
      return res.status(400).json({ error: reason });
    }

    // Stored relative to the project root, matching technical_data_files, so the same
    // traversal-safe resolver serves both.
    const relPath = uploadPaths.toStoredUploadsPath(req.file.path);
    const category = String((req.body && req.body.category) || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 60) || null;

    const info = db.prepare(`
      INSERT INTO lead_documents
        (lead_id, category, original_name, file_path, file_size, mime_type, notes, uploaded_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(lead.id, category, req.file.originalname, relPath, req.file.size, req.file.mimetype || null,
        String((req.body && req.body.notes) || '').slice(0, 500) || null, req.user.id, Date.now());

    audit(req.user.id, 'lead_document_uploaded', 'lead', lead.id, { document_id: info.lastInsertRowid, original_name: req.file.originalname });
    res.status(201).json({ id: info.lastInsertRowid, original_name: req.file.originalname, category, file_size: req.file.size });
  });
});

// GET /api/leads/:id/documents/:docId/download — scoped to this lead, and resolved through the
// same uploads/ containment check as every other file in the app.
router.get('/:id/documents/:docId/download', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).end();
  if (!isLeadVisible(lead, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM lead_documents WHERE id = ? AND lead_id = ?').get(req.params.docId, lead.id);
  if (!row) return res.status(404).end();

  const absolute = uploadPaths.resolveStoredUploadsPath(row.file_path);
  if (!absolute || !fs.existsSync(absolute)) {
    return res.status(404).json({ error: 'File is no longer available on the server' });
  }
  res.setHeader('Content-Disposition', attachmentDisposition(row.original_name));
  res.sendFile(absolute);
});

// GET /api/leads/:id/dealer-uploads/:uploadId/download — a dealer's upload on this enquiry, its orders or its service
// tickets (19 Dec 2026, dealer audit E10). Same lead scope as the list; the path stays inside uploads/dealer-portal.
router.get('/:id/dealer-uploads/:uploadId/download', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(404).end();
  let row = null;
  try { row = db.prepare('SELECT * FROM dealer_uploads WHERE id = ?').get(Number(req.params.uploadId)); } catch (_) { row = null; }
  if (!row) return res.status(404).end();
  const onLead = (row.entity_type === 'enquiry' && row.entity_id === lead.id)
    || (row.entity_type === 'order' && !!db.prepare('SELECT 1 FROM orders WHERE id = ? AND lead_id = ?').get(row.entity_id, lead.id))
    || (row.entity_type === 'service' && (() => { try { return !!db.prepare('SELECT 1 FROM service_complaints WHERE id = ? AND lead_id = ?').get(row.entity_id, lead.id); } catch (_) { return false; } })())
    || (row.entity_type === 'customer' && row.entity_id === lead.id) || (!!row.lead_id && row.lead_id === lead.id); // 23 Dec 2026 (decision H): same rule as the list
  if (!onLead) return res.status(404).end();
  const safe = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
  const absolute = uploadPaths.readPath('dealer-portal', ...String(row.path || '').split('/').map(safe));
  if (!absolute || !uploadPaths.isInsideUploads(absolute) || !fs.existsSync(absolute)) return res.status(404).json({ error: 'File is no longer available on the server' });
  audit(req.user.id, 'dealer_upload_downloaded', 'lead', lead.id, { upload_id: row.id, dealer_id: row.dealer_id });
  res.setHeader('Content-Disposition', attachmentDisposition(row.original_name));
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(absolute);
});

router.delete('/:id/documents/:docId', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const row = db.prepare('SELECT * FROM lead_documents WHERE id = ? AND lead_id = ?').get(req.params.docId, lead.id);
  if (!row) return res.status(404).end();
  // 23 Dec 2026 (DEF-IS-29): the Edit right on enquiries is not a right to delete other people's evidence. A document is
  // deleted by the person who uploaded it, the enquiry's Sales Engineer, a sales manager in scope or the Super Admin;
  // Inside Sales only removes what it uploaded itself.
  const me = req.user;
  const mine = Number(row.uploaded_by) === Number(me.id);
  const superAdmin = me.role === 'admin' || me.tier === 'super_admin';
  const owner = me.tier !== 'inside_sales' && Number(lead.owner_id) === Number(me.id);
  const manager = ['state_head', 'branch_head', 'sales_manager', 'sales_head', 'sales_director'].includes(me.tier);
  if (!(mine || superAdmin || owner || manager)) {
    return res.status(403).json({ error: 'Only the person who uploaded this document, the enquiry\'s Sales Engineer, a sales manager or the Super Admin can delete it.', code: 'DOCUMENT_DELETE_NOT_ALLOWED' });
  }
  const absolute = uploadPaths.resolveStoredUploadsPath(row.file_path);
  if (absolute) fs.unlink(absolute, () => {});
  db.prepare('DELETE FROM lead_documents WHERE id = ?').run(row.id);
  audit(req.user.id, 'lead_document_deleted', 'lead', lead.id, { document_id: row.id, original_name: row.original_name });
  res.json({ ok: true });
});

// PATCH /api/leads/:id/state — super_admin-only exception-repair action. Found during the
// CRM-wide audit: a lead can enter the system with no state via the bulk import or webhook
// ingestion paths (routes/import.js, routes/webhook.js — neither enforces the same
// canonicalState requirement the manual capture endpoint above does), which then sits
// permanently invisible to every state-scoped user and unassignable by the state-based engine
// (visibleLeadsFilter's state_wise/branch_wise cases require a match, stateSalesStaffIds
// requires a canonical state). Rather than silently dropping such a lead at ingestion time
// (real customer data), it is created and left visible to super_admin (access_scope
// 'all_india' already sees everything, state or not) — surfaced via
// GET /admin/overview's `pending.leads_missing_state` count — until corrected here. Not a
// general "edit lead" endpoint; deliberately narrow and audited.
router.patch('/:id/state', requireTier('super_admin'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const finalState = canonicalState(req.body.state);
  if (!finalState) return res.status(400).json({ error: "Select one of Technopac's operating branch states" });
  db.prepare('UPDATE leads SET state = ?, branch = ? WHERE id = ?').run(finalState, branchForState(finalState), lead.id);
  audit(req.user.id, 'lead_state_corrected', 'lead', lead.id, { previous_state: lead.state, new_state: finalState });
  res.json(withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)));
});

// PATCH /api/leads/:id/export — mark (or un-mark) a lead as an export enquiry and/or record the
// customer's country. Deliberately narrow and audited, in the same spirit as /:id/state.
//
// This is a LABEL, not a workflow: it sets two columns and nothing else. It does not reassign
// the lead, does not touch status/SLA, does not change pricing, and does not contact anyone.
// The export queue owner stays whatever Setup says (empty = the current triage queue).
router.patch('/:id/export', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  const body = req.body || {};
  const next = {};

  if (body.is_export !== undefined) {
    // Accept 1/0, true/false and "1"/"0" so the UI can send a checkbox value directly.
    const truthy = body.is_export === true || body.is_export === 1 || body.is_export === '1' || body.is_export === 'true';
    const falsy = body.is_export === false || body.is_export === 0 || body.is_export === '0' || body.is_export === 'false';
    if (!truthy && !falsy) {
      return res.status(400).json({ error: 'is_export must be true/false or 1/0' });
    }
    next.is_export = truthy ? 1 : 0;
  }

  if (body.country !== undefined) {
    // Free text on purpose: this is a long-tail export market, not a closed list. Truncated to
    // 80 chars and stripped of control characters so it cannot break the CSV export or the UI.
    const raw = String(body.country == null ? '' : body.country).replace(/[\r\n\t]/g, ' ').trim().slice(0, 80);
    next.country = raw || null;
  }

  if (Object.keys(next).length === 0) {
    return res.status(400).json({ error: 'Nothing to update — send is_export and/or country' });
  }

  const sets = Object.keys(next).map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE leads SET ${sets} WHERE id = ?`).run(...Object.values(next), lead.id);

  audit(req.user.id, 'lead_export_marked', 'lead', lead.id, {
    previous_is_export: Number(lead.is_export) === 1,
    new_is_export: next.is_export === undefined ? Number(lead.is_export) === 1 : next.is_export === 1,
    previous_country: lead.country || null,
    new_country: next.country === undefined ? (lead.country || null) : next.country,
  });

  res.json(withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)));
});

// GET /api/leads/:id/assignment-history — full reassignment trail for one lead, newest
// first. Visibility-gated the same way as the lead itself.
router.get('/:id/assignment-history', requireModulePermission('lead_assignment', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const rows = db.prepare(`
    SELECT h.*, po.name as previous_owner_name, no.name as new_owner_name, a.name as actor_name
    FROM assignment_history h
    LEFT JOIN users po ON po.id = h.previous_owner_id
    LEFT JOIN users no ON no.id = h.new_owner_id
    LEFT JOIN users a ON a.id = h.actor_id
    WHERE h.lead_id = ? ORDER BY h.created_at DESC
  `).all(req.params.id);
  res.json(rows);
});

// Lead response tracking. Assignment remains in assignment_history; this append-only stream
// records only the distinct employee/customer interaction events.
const RESPONSE_ACTIVITY_TYPES = ['viewed', 'contact_attempted', 'customer_responded'];
const RESPONSE_CHANNELS = ['Call', 'WhatsApp', 'Email', 'Meeting', 'Site Visit', 'Website', 'Other'];
router.get('/:id/activity', requireModulePermission('enquiries_leads', 'V'), requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const rows = db.prepare(`SELECT a.*, u.name AS user_name FROM lead_activity_events a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.lead_id = ? ORDER BY a.created_at ASC`).all(lead.id);
  const summary = responseSummary(lead.id);
  const timeSince = (timestamp) => timestamp && lead.assigned_at ? timestamp - lead.assigned_at : null;
  res.json({ events: rows, summary: { ...summary, time_to_view_ms: timeSince(summary.first_viewed_at), time_to_contact_ms: timeSince(summary.first_contact_attempted_at), time_to_response_ms: timeSince(summary.customer_responded_at) } });
});

router.post('/:id/activity', require('../services/inside-sales-policy').blockInsideSalesCustomerActivity, requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const { event_type, channel, notes } = req.body || {};
  if (!RESPONSE_ACTIVITY_TYPES.includes(event_type)) return res.status(400).json({ error: 'event_type must be viewed, contact_attempted, or customer_responded' });
  if (event_type === 'viewed') {
    if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
    const event = recordLeadView(lead.id, req.user.id);
    return res.status(event ? 201 : 200).json({ event, already_recorded_today: !event });
  }
  if (!checkModulePermission(req.user, 'calls_whatsapp_followups', 'C')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action', module: 'calls_whatsapp_followups' });
  }
  if (!mayRecordOwnerActivity(lead, req.user)) return res.status(403).json({ error: 'Only the active owner or management in scope can record this activity' });
  if (!RESPONSE_CHANNELS.includes(channel)) return res.status(400).json({ error: 'A valid response channel is required' });
  const event = recordLeadActivity({ leadId: lead.id, eventType: event_type, userId: req.user.id, channel, notes });
  audit(req.user.id, event_type === 'customer_responded' ? 'lead_customer_responded' : 'lead_contact_attempted', 'lead', lead.id, { channel, event_id: event.id });
  if (event_type === 'customer_responded') notifyLeadCustomerResponded(lead, req.user.id, channel);
  res.status(201).json(event);
});

// PATCH /api/leads/:id/reminders-pause — sales reps can pause/resume automated reminders per lead
router.patch('/:id/reminders-pause', blockInsideSalesSalesActivity, requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  const paused = req.body.paused !== undefined ? (req.body.paused ? 1 : 0) : (lead.reminders_paused ? 0 : 1);
  const now = Date.now();

  db.prepare('UPDATE leads SET reminders_paused = ? WHERE id = ?').run(paused, lead.id);

  recordLeadActivity({
    leadId: lead.id,
    eventType: paused ? 'reminders_paused' : 'reminders_resumed',
    userId: req.user.id,
    channel: 'System',
    notes: paused ? 'Sales rep paused automated client reminders' : 'Sales rep resumed automated client reminders',
    metadata: { paused: !!paused, updated_by: req.user.id },
  });

  audit(req.user.id, paused ? 'lead_reminders_paused' : 'lead_reminders_resumed', 'lead', lead.id, {
    reminders_paused: !!paused,
  });

  res.json({
    id: lead.id,
    reminders_paused: !!paused,
    message: paused ? 'Automated client reminders paused' : 'Automated client reminders resumed',
  });
});

// POST /api/leads/:id/opt-out — mark customer opt-out / DND
router.post('/:id/opt-out', blockInsideSalesSalesActivity, requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  const { setCustomerOptOut } = require('../services/client-reminders');
  const optedOut = req.body.opted_out !== undefined ? !!req.body.opted_out : true;
  const reason = req.body.reason || 'Sales rep updated opt-out status';

  setCustomerOptOut(lead.id, optedOut, reason);

  audit(req.user.id, optedOut ? 'lead_opted_out' : 'lead_opted_in', 'lead', lead.id, {
    opted_out: optedOut,
    reason,
  });

  res.json({ id: lead.id, opted_out: optedOut, reason });
});

module.exports = router;
module.exports.runSlaBreachSweep = runSlaBreachSweep;
module.exports.ensureCloseRequestCols = ensureCloseRequestCols;
module.exports.closeNotReachable = closeNotReachable;
module.exports.nextId = nextId;
module.exports.computeSlaHours = computeSlaHours;
module.exports.pickLeastLoadedStaff = pickLeastLoadedStaff;
module.exports.findRecentDuplicateByPhone = findRecentDuplicateByPhone;
module.exports.findRecentClosedByPhone = findRecentClosedByPhone;
module.exports.supersedeOtherFollowUps = supersedeOtherFollowUps;
// SP-18: the customer's other enquiries (same phone or GST), scope-aware.
router.get('/:id/customer-history', requireModulePermission('enquiries_leads', 'V'), requireModulePermission('customer_database', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const { customerHistory } = require('../services/lead-duplicates');
  res.json(customerHistory(lead, req.user, isLeadVisible));
});

// B-4: record or correct the customer's GST number; re-checks for possible duplicates.
router.patch('/:id/gst', requireModulePermission('enquiries_leads', 'E'), requireModulePermission('customer_database', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const dup = require('../services/lead-duplicates');
  dup.ensureSchema();
  const gst = dup.normalizeGst(req.body?.gst_number);
  if (gst && !dup.isValidGstin(gst)) return res.status(400).json({ error: 'Enter a valid 15-character GSTIN' });
  db.prepare('UPDATE leads SET gst_number = ? WHERE id = ?').run(gst, lead.id);
  audit(req.user.id, 'lead_gst_updated', 'lead', lead.id, { from: lead.gst_number || null, to: gst });
  const flagged = dup.flagPossibleDuplicates(lead.id);
  res.json({ ...withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)), new_duplicate_flags: flagged.length });
});

// D1: inside sales (or the State Head after escalation) completes product/city/state; when all
// three are present the lead is released to normal assignment.
// 3 Dec 2026 (owner, State Head review): the person responsible for an enquiry adds a missing customer city (the State
// Head's city report needs it). The owner, Inside Sales or the Super Admin; the city only - branch and owner stay.
router.post('/:id/city', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const responsible = Number(lead.owner_id) === Number(req.user.id) || ['inside_sales', 'super_admin'].includes(req.user.tier) || req.user.role === 'admin';
  if (!responsible) return res.status(403).json({ error: 'The person handling the enquiry adds the city' });
  const city = String((req.body || {}).city || '').trim().replace(/\s+/g, ' ');
  if (city.length < 2 || city.length > 60 || !/[A-Za-z]/.test(city)) return res.status(400).json({ error: 'Enter the city name (2-60 letters)' });
  db.prepare('UPDATE leads SET city = ? WHERE id = ?').run(city, lead.id);
  audit(req.user.id, 'lead_city_updated', 'lead', lead.id, { from: lead.city || null, to: city });
  const coverage = require('../services/assignment-policy').checkOwnerCoverage(lead.id, req.user.id);
  res.json({ ok: true, id: lead.id, city, coverage_mismatch: coverage && coverage.mismatch ? coverage.reason : null });
});

// POST /api/leads/:id/requirement-update (13 Dec 2026, startup automation brief s12) - the Sales Engineer handling the
// enquiry records what they learnt from the customer: the actual machine, city / state, customer name, company. The SAME
// enquiry is updated (no duplicate), the old values are kept in the audit history, and if the new city or machine is
// outside the owner's normal coverage the enquiry is FLAGGED for Inside Sales / the manager - never silently moved.
// Inside Sales may correct the name, company and location (validation) but not the machine / technical requirement.
router.post('/:id/requirement-update', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const policy = require('../services/assignment-policy'); policy.ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const isOwner = Number(lead.owner_id) === Number(req.user.id);
  const isManager = req.user.role === 'admin' || ['super_admin', ...MANAGEMENT_TIERS].includes(req.user.tier);
  const isInside = req.user.tier === 'inside_sales';
  if (!isOwner && !isManager && !isInside) return res.status(403).json({ error: 'The Sales Engineer handling the enquiry updates its requirement.' });
  if (['won', 'lost', 'closed', 'converted'].includes(String(lead.status || '').toLowerCase())) return res.status(409).json({ error: 'This enquiry is closed.' });
  const b = req.body || {};
  const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().replace(/\s+/g, ' ').slice(0, n);
  const changes = {};
  if (b.product !== undefined || b.machine_description !== undefined) {
    if (isInside && !isManager) return res.status(403).json({ error: 'The machine requirement is recorded by the Sales Engineer handling the enquiry.', code: 'INSIDE_SALES_ACTIVITY_READ_ONLY' });
    const m = policy.classifyMachine(b.product !== undefined ? clean(b.product, 120) : lead.product, b.machine_description !== undefined ? clean(b.machine_description, 500) : lead.machine_description);
    changes.product = m.product; changes.machine_requirement = m.kind; changes.machine_description = m.description;
  }
  if (b.city !== undefined || b.state !== undefined) {
    const loc = policy.resolveLocation({ city: b.city !== undefined ? clean(b.city, 60) : lead.city, state: b.state !== undefined ? clean(b.state, 60) : lead.state, pincode: lead.pincode });
    if (!loc.ok) return res.status(400).json({ error: `The location could not be verified: ${loc.reason}`, code: loc.reason_code });
    changes.state = loc.state; changes.city = loc.city; changes.location_basis = loc.basis; changes.branch = branchForState(loc.state);
  }
  if (b.name !== undefined) { const n = clean(b.name, 120); if (n.length < 2) return res.status(400).json({ error: 'Enter the customer name.' }); changes.name = n; changes.name_missing = 0; }
  if (b.company !== undefined) changes.company = clean(b.company, 160) || null;
  const keys = Object.keys(changes);
  if (!keys.length) return res.status(400).json({ error: 'Nothing to update.' });
  const before = Object.fromEntries(keys.map((k) => [k, lead[k] === undefined ? null : lead[k]]));
  db.prepare(`UPDATE leads SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => changes[k]), lead.id);
  if (!lead.original_location && (changes.city !== undefined) && (lead.city || lead.state)) {
    db.prepare('UPDATE leads SET original_location = ? WHERE id = ?').run(JSON.stringify({ city: lead.city || null, state: lead.state || null, pincode: lead.pincode || null }), lead.id);
  }
  audit(req.user.id, 'lead_requirement_updated', 'lead', lead.id, { before, after: changes, note: clean(b.note, 300) || null });
  try { recordLeadActivity({ leadId: lead.id, eventType: 'details_updated', userId: req.user.id, channel: 'CRM', notes: `Updated ${keys.filter((k) => !['machine_requirement', 'location_basis', 'branch', 'name_missing'].includes(k)).join(', ')}` }); } catch (_) { /* activity is informational */ }
  const coverage = policy.checkOwnerCoverage(lead.id, req.user.id);
  res.json({ ...withOwnerName(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id)), coverage_mismatch: coverage && coverage.mismatch ? coverage.reason : null });
});

// POST /api/leads/:id/referral (13 Dec 2026, startup automation brief s15) - the customer of a SALES enquiry asks for an
// AMC or spare parts during the conversation. The Sales Engineer only refers it: AMC -> a linked enquiry on the existing
// AMC Coordinator Desk ("New AMC requests"); spare parts -> a ticket on the existing Service Desk (spares workflow).
// Customer details are copied, the requirement may be blank, the original sales enquiry and its history are untouched,
// and the receiving desk contacts the customer. The same referral is not created twice on the same day.
router.post('/:id/referral', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const policy = require('../services/assignment-policy'); policy.ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const isOwner = Number(lead.owner_id) === Number(req.user.id);
  const isManager = req.user.role === 'admin' || ['super_admin', ...MANAGEMENT_TIERS].includes(req.user.tier);
  if (!isOwner && !isManager) return res.status(403).json({ error: 'The Sales Engineer handling the enquiry makes the referral.' });
  const type = String((req.body || {}).type || '').toLowerCase();
  if (!['amc', 'spares'].includes(type)) return res.status(400).json({ error: 'Choose AMC or Spare parts.' });
  const requirement = String((req.body || {}).requirement || '').replace(/[<>]/g, '').trim().slice(0, 1000);
  if (!lead.state) return res.status(400).json({ error: 'The enquiry needs a verified state before the request can be routed.' });
  const by = req.user.name || 'the Sales Engineer';
  const text = `${type === 'amc' ? 'AMC request' : 'Spare parts request'} referred by ${by} from sales enquiry ${lead.id}.${requirement ? `\nRequirement: ${requirement}` : '\nRequirement: not known yet - please contact the customer.'}`;
  const intake = require('../services/intake-workflow'); intake.ensureSchema();
  let out;
  if (type === 'amc') {
    const dayStart = Date.now() - 24 * 3600000;
    const existing = db.prepare("SELECT id FROM leads WHERE referred_from=? AND referral_type='amc' AND created_at>=? AND status NOT IN ('won','lost')").get(lead.id, dayStart);
    if (existing) out = { reference: existing.id, routed_to: 'AMC Coordinator Desk', duplicate: true };
    else {
      const id = nextId(); const now = Date.now();
      db.prepare(`INSERT INTO leads (id, name, phone, email, company, source, source_detail, product, state, city, pincode, area, branch, notes, status, owner_id, created_at, referred_from, referral_type)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'new',NULL,?,?,'amc')`).run(id, lead.name, lead.phone, lead.email, lead.company, 'Sales Engineer referral', `From ${lead.id}`, 'AMC / Service Only',
        lead.state, lead.city, lead.pincode || null, lead.area || null, lead.branch || null, text, now, lead.id);
      const sentTo = intake.markAmc(id, req.user.id, `Referred from sales enquiry ${lead.id}`);
      out = { reference: id, routed_to: 'AMC Coordinator Desk', sent_to: sentTo, status: sentTo ? 'Sent to the AMC Coordinator' : 'Waiting on the AMC Coordinator Desk (no coordinator active)' };
    }
  } else {
    const day = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const routed = intake.routeService({ name: lead.name, phone: lead.phone, email: lead.email, company: lead.company, source: 'Sales Engineer referral', product: lead.product,
      state: lead.state, city: lead.city, text: text.replace('Spare parts request', 'Spare parts request (customer wants spare parts)'), reference: lead.id, lead_id: lead.id, idempotency_key: `referral:spares:${lead.id}:${day}` }, req.user);
    if (!routed.ok) return res.status(409).json({ error: routed.reason });
    let owner = null; if (routed.owner_id) { const u = db.prepare('SELECT name FROM users WHERE id=?').get(routed.owner_id); owner = u ? u.name : null; }
    out = { reference: routed.complaint_id, routed_to: 'Service Desk (spare parts)', duplicate: !!routed.replay, assigned_to: owner,
      status: owner ? `Assigned to ${owner}` : 'Waiting in the Service Desk queue' };
  }
  audit(req.user.id, `lead_${type}_referral`, 'lead', lead.id, { reference: out.reference, requirement: requirement || null, duplicate: !!out.duplicate });
  try { recordLeadActivity({ leadId: lead.id, eventType: 'referral_created', userId: req.user.id, channel: 'CRM', notes: `${type === 'amc' ? 'AMC' : 'Spare parts'} referral ${out.reference} → ${out.routed_to}` }); } catch (_) { /* informational */ }
  res.status(out.duplicate ? 200 : 201).json({ ok: true, type, ...out });
});

router.post('/:id/complete-details', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const result = require('../services/lead-details-intake').completeDetails(req.params.id, req.body || {}, req.user);
  if (result.status !== 200) return res.status(result.status).json(result.body);
  res.json(withOwnerName(result.body));
});

module.exports.normalizePhone = normalizePhone;
module.exports.isValidEmail = isValidEmail;
module.exports.visibleLeadsFilter = visibleLeadsFilter;
module.exports.readVisibleLeads = readVisibleLeads; // 22 Dec 2026: the narrowed read of the enquiries a user may see
module.exports.withVisibleLeadsCache = withVisibleLeadsCache; // 24 Dec 2026: one read per person for one desk / dashboard build
module.exports.leadScopeSql = leadScopeSql;
module.exports.DISPOSITIONS = DISPOSITIONS;
module.exports.stateSalesStaffIds = stateSalesStaffIds;
module.exports.stateServiceStaffIds = stateServiceStaffIds;
module.exports.DISPOSITIONS = DISPOSITIONS;
module.exports.markAssigned = markAssigned;
module.exports.recordAssignment = recordAssignment;
module.exports.upsertFollowUpTask = upsertFollowUpTask;
module.exports.MANAGEMENT_TIERS = MANAGEMENT_TIERS;
module.exports.WORKFORCE_HUB_TIERS = WORKFORCE_HUB_TIERS;
module.exports.isLeadVisible = isLeadVisible;
module.exports.managementScopeAllows = managementScopeAllows;
module.exports.getLeadEngagementState = getLeadEngagementState;
// 10 Dec 2026: read by the Super Admin Control Centre (Inside Sales > Enquiry Workflow) to show the enforced status rules.
module.exports.LEAD_STATUS_TRANSITIONS = LEAD_STATUS_TRANSITIONS;
module.exports.auditStage = auditStage;
module.exports.closeOpenFollowUps = closeOpenFollowUps;
module.exports.isSalesEnquiry = isSalesEnquiry; // 23 Dec 2026 (DEF-IS-12)
