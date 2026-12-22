'use strict';
/**
 * Design requests (12 Dec 2026, owner workflow "Sales Engineer – End-to-End Sales Workflow", box "Designer Process"):
 *
 *   Sales Engineer sends the customer's requirement  ->  Designer prepares the drawing  ->  technical approval (when the
 *   Super Admin rule asks for it)  ->  Designer sends the approved, customer-facing drawing to the Sales Engineer  ->
 *   Sales Engineer shares it with the customer (recorded only; the CRM sends nothing)  ->  customer approves or asks
 *   for changes (a change starts the next version with the same Designer).
 *
 * Who is the Designer: an active Production user whose designation names design / CAD / drawing work; when nobody has
 * such a designation, every active Production user (same "designation, no new tier" pattern as the marketing specialties).
 * Technical approval (Super Admin rule `design_request_rules`): on by default; the approver is a different Production user
 * from the one who drew it, or the Super Admin. Internal drawings (customer_facing = 0) are never shown to the Sales
 * Engineer and can never be sent.
 *
 * Tables: design_requests, design_request_versions (additive, created here). History = audit_logs rows of the request.
 */
const db = require('../db');

const STATUS = {
  requested: 'Waiting for the designer',
  in_progress: 'Designer is preparing it',
  pending_approval: 'Waiting for technical approval',
  approved: 'Approved, designer to send it to you',
  sent_to_se: 'Ready to share with the customer',
  shared: 'Shared, waiting for the customer',
  changes_requested: 'Customer asked for changes',
  customer_approved: 'Customer approved the design',
  cancelled: 'Cancelled',
};
const OPEN = ['requested', 'in_progress', 'pending_approval', 'approved', 'sent_to_se', 'shared', 'changes_requested'];
const SHARE_VIA = ['WhatsApp', 'E-mail', 'In person', 'Other'];
const PRIORITIES = ['normal', 'urgent'];
const SETTINGS_KEY = 'design_request_rules';
const DEFAULT_RULES = { approval_required: true, approver: 'production' }; // approver: production | super_admin
const DESIGNER_RE = /design|cad\b|draft|drawing/i;

const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const isSalesEngineer = (u) => !!u && ['sales_engineer', 'sales_executive'].includes(u.tier);

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS design_requests (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    requested_by INTEGER NOT NULL,
    assigned_to INTEGER,
    status TEXT NOT NULL DEFAULT 'requested',
    requirement_note TEXT NOT NULL,
    machine TEXT,
    priority TEXT NOT NULL DEFAULT 'normal',
    needed_by TEXT,
    current_version INTEGER NOT NULL DEFAULT 0,
    shared_at INTEGER, shared_via TEXT, shared_note TEXT,
    customer_response TEXT, customer_response_note TEXT, customer_response_at INTEGER,
    cancel_reason TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_design_requests_lead ON design_requests(lead_id);
  CREATE INDEX IF NOT EXISTS idx_design_requests_status ON design_requests(status);
  CREATE TABLE IF NOT EXISTS design_request_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    file_path TEXT NOT NULL, original_name TEXT, mime_type TEXT, file_size INTEGER,
    customer_facing INTEGER NOT NULL DEFAULT 1,
    note TEXT,
    uploaded_by INTEGER NOT NULL, uploaded_at INTEGER NOT NULL,
    approval_status TEXT NOT NULL DEFAULT 'pending',
    approved_by INTEGER, approved_at INTEGER, approval_note TEXT,
    sent_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_design_versions_request ON design_request_versions(request_id);`);
  ready = true;
}

function rules() {
  try {
    const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
    const v = r ? JSON.parse(r.value) : {};
    // 12 Dec 2026 (Production brief): the Super Admin can name the designers and technical approvers explicitly; when a list
    // is empty the earlier rule applies (designation text / any other Production user).
    const ids = (a) => (Array.isArray(a) ? a.map(Number).filter(Boolean) : []);
    return { approval_required: v.approval_required !== false, approver: ['production', 'super_admin'].includes(v.approver) ? v.approver : DEFAULT_RULES.approver, designer_ids: ids(v.designer_ids), approver_ids: ids(v.approver_ids) };
  } catch (_) { return { ...DEFAULT_RULES }; }
}
function saveRules(input, user) {
  if (!isSA(user)) return { status: 403, error: 'Only the Super Admin changes the design approval rule' };
  const b = input || {};
  if (typeof b.approval_required !== 'boolean') return { status: 400, error: 'Say whether technical approval is required (yes or no)' };
  if (!['production', 'super_admin'].includes(b.approver)) return { status: 400, error: 'Choose who approves: another Production user or the Super Admin' };
  const before = rules();
  const value = { approval_required: b.approval_required, approver: b.approver, designer_ids: before.designer_ids || [], approver_ids: before.approver_ids || [] };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(SETTINGS_KEY, JSON.stringify(value), user.id, Date.now());
  audit(user.id, 'design_rules_changed', 'app_settings', SETTINGS_KEY, { before, after: value });
  return { ok: true, rules: value };
}

function audit(actorId, action, entityType, entityId, details) {
  try { require('../routes/audit-log').audit(actorId, action, entityType, entityId, details); } catch (_) { /* best effort */ }
}
function ring(uids, title, message, key, leadId) {
  try {
    const { insertNotification } = require('../routes/notifications'); const now = Date.now();
    [...new Set(uids.filter(Boolean).map(Number))].forEach((uid) => insertNotification('design_request', 0, { entity_id: `${key}:${uid}:${now}`, user_id: uid, lead_id: leadId || null, title, message }));
  } catch (_) { /* best effort */ }
}

function designers() {
  const explicit = rules().designer_ids;
  if (explicit.length) {
    const rows = db.prepare(`SELECT id, name, designation FROM users WHERE is_active = 1 AND id IN (${explicit.map(() => '?').join(',')}) ORDER BY id`).all(...explicit);
    if (rows.length) return rows;
  }
  const prod = db.prepare("SELECT id, name, designation FROM users WHERE is_active = 1 AND tier = 'production' ORDER BY id").all();
  const named = prod.filter((u) => DESIGNER_RE.test(String(u.designation || '')));
  return named.length ? named : prod;
}
const isDesigner = (u) => !!u && (u.tier === 'production' || rules().designer_ids.includes(Number(u.id))) && designers().some((d) => Number(d.id) === Number(u.id));
function canApprove(u, version) {
  if (isSA(u)) return true;
  const r = rules();
  if (r.approver !== 'production' || !u || u.tier !== 'production') return false;
  if (r.approver_ids.length && !r.approver_ids.includes(Number(u.id))) return false; // named technical approvers only
  return Number(version.uploaded_by) !== Number(u.id); // never the person who drew it
}
function approvers() {
  const r = rules();
  const sa = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((x) => x.id);
  if (r.approver === 'super_admin') return sa;
  if (r.approver_ids.length) return [...r.approver_ids, ...sa];
  return [...db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'production'").all().map((x) => x.id), ...sa];
}

function leadVisible(lead, user) {
  if (!lead) return false;
  try { return require('../routes/leads').visibleLeadsFilter([lead], user).length > 0; } catch (_) { return false; }
}
/** Who may see a request: the Sales Engineer who owns the enquiry, the designers / approvers, the Super Admin and sales
 * managers whose scope covers the enquiry. */
function canSee(req, user) {
  if (isSA(user) || user.tier === 'production') return true;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.lead_id);
  if (isSalesEngineer(user)) return !!lead && Number(lead.owner_id) === Number(user.id);
  const { MANAGEMENT_TIERS } = require('../routes/leads');
  return MANAGEMENT_TIERS.includes(user.tier) && leadVisible(lead, user);
}
const isOwnerSe = (req, user) => {
  const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(req.lead_id);
  return !!lead && isSalesEngineer(user) && Number(lead.owner_id) === Number(user.id);
};
const seesInternal = (user) => isSA(user) || (user && user.tier === 'production');

function nextId() {
  const r = db.prepare("SELECT id FROM design_requests WHERE id LIKE 'DR-%' ORDER BY CAST(SUBSTR(id, 4) AS INTEGER) DESC LIMIT 1").get();
  return `DR-${String((r ? Number(r.id.slice(3)) : 0) + 1).padStart(4, '0')}`;
}
const nameOf = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '' : '');

function versionsFor(req, user) {
  const all = db.prepare('SELECT * FROM design_request_versions WHERE request_id = ? ORDER BY version DESC, id DESC').all(req.id);
  // The Sales Engineer and sales managers see only customer-facing drawings that the designer has sent.
  const list = seesInternal(user) ? all : all.filter((v) => v.customer_facing && v.sent_at);
  return list.map((v) => ({
    id: v.id, version: v.version, original_name: v.original_name, mime_type: v.mime_type, file_size: v.file_size,
    customer_facing: !!v.customer_facing, note: v.note, uploaded_by_name: nameOf(v.uploaded_by), uploaded_at: v.uploaded_at,
    approval_status: v.approval_status, approved_by_name: nameOf(v.approved_by), approved_at: v.approved_at, approval_note: v.approval_note,
    sent_at: v.sent_at, can_review: v.approval_status === 'pending' && req.status === 'pending_approval' && canApprove(user, v),
  }));
}

function shape(r, user, withDetail) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) || {};
  const owner = isOwnerSe(r, user); const designer = isDesigner(user) || isSA(user);
  const latest = db.prepare('SELECT * FROM design_request_versions WHERE request_id = ? ORDER BY version DESC, id DESC LIMIT 1').get(r.id);
  const out = {
    id: r.id, lead_id: r.lead_id, customer: lead.name || '', company: lead.company || '', city: lead.city || '', state: lead.state || '',
    machine: r.machine || lead.machine_type || lead.product || '', requirement_note: r.requirement_note, priority: r.priority, needed_by: r.needed_by,
    status: r.status, status_label: STATUS[r.status] || r.status, open: OPEN.includes(r.status), current_version: r.current_version,
    requested_by_name: nameOf(r.requested_by), assigned_to_name: nameOf(r.assigned_to), sales_engineer_name: nameOf(lead.owner_id),
    shared_at: r.shared_at, shared_via: r.shared_via, customer_response: r.customer_response, customer_response_note: r.customer_response_note,
    customer_response_at: r.customer_response_at, cancel_reason: r.cancel_reason, created_at: r.created_at, updated_at: r.updated_at,
    // What this person can do now (the screen shows only these buttons).
    can: {
      start: designer && ['requested', 'changes_requested'].includes(r.status),
      upload: designer && ['in_progress', 'requested', 'changes_requested'].includes(r.status),
      send: designer && r.status === 'approved' && !!latest && !!latest.customer_facing,
      share: owner && r.status === 'sent_to_se',
      respond: owner && ['shared', 'sent_to_se'].includes(r.status),
      cancel: (owner || isSA(user)) && OPEN.includes(r.status),
    },
    next_action: nextAction(r, user, owner, designer),
  };
  if (withDetail) {
    out.versions = versionsFor(r, user);
    out.history = db.prepare("SELECT action, actor_id, details, created_at FROM audit_logs WHERE entity_type = 'design_request' AND entity_id = ? ORDER BY created_at ASC, id ASC").all(r.id)
      .map((h) => { let d = {}; try { d = JSON.parse(h.details || '{}'); } catch (_) { d = {}; } return { action: h.action, by: nameOf(h.actor_id), at: h.created_at, note: d.note || d.reason || '' }; });
  }
  return out;
}
function nextAction(r, user, owner, designer) {
  if (owner) {
    return ({ requested: 'Wait for the designer (nothing to do now)', in_progress: 'Designer is drawing it', pending_approval: 'Waiting for technical approval',
      approved: 'Designer will send it to you', sent_to_se: 'Share the drawing with the customer', shared: 'Ask the customer: approved or changes?',
      changes_requested: 'Designer is making the changes', customer_approved: 'Prepare the quotation', cancelled: '' })[r.status] || '';
  }
  if (designer) {
    return ({ requested: 'Start the drawing', changes_requested: 'Make the customer\'s changes (new version)', in_progress: 'Upload the drawing',
      pending_approval: 'Waiting for technical approval', approved: 'Send the approved drawing to the Sales Engineer' })[r.status] || '';
  }
  return '';
}

function list(user, box) {
  ensureSchema();
  const rows = db.prepare('SELECT * FROM design_requests ORDER BY updated_at DESC LIMIT 1000').all().filter((r) => canSee(r, user));
  let pick = rows;
  if (box === 'approvals') {
    const pending = new Set(db.prepare("SELECT request_id, uploaded_by FROM design_request_versions WHERE approval_status = 'pending'").all()
      .filter((v) => canApprove(user, v)).map((v) => v.request_id));
    pick = rows.filter((r) => r.status === 'pending_approval' && pending.has(r.id));
  } else if (box === 'open') pick = rows.filter((r) => OPEN.includes(r.status));
  return { items: pick.map((r) => shape(r, user, false)), statuses: STATUS, rules: rules(), is_designer: isDesigner(user), share_via: SHARE_VIA };
}

function get(id, user) {
  ensureSchema();
  const r = db.prepare('SELECT * FROM design_requests WHERE id = ?').get(id);
  if (!r) return { status: 404, error: 'Design request not found' };
  if (!canSee(r, user)) return { status: 403, error: 'This design request is not yours to see' };
  return { request: shape(r, user, true) };
}

function create(input, user) {
  ensureSchema();
  const b = input || {};
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(b.lead_id || ''));
  if (!lead) return { status: 404, error: 'Enquiry not found' };
  if (!isSA(user) && !(isSalesEngineer(user) && Number(lead.owner_id) === Number(user.id))) return { status: 403, error: 'Only the Sales Engineer who owns this enquiry can ask for a design' };
  if (['won', 'lost'].includes(lead.status) && !isSA(user)) return { status: 409, error: 'This enquiry is closed' };
  const note = String(b.requirement_note || '').trim();
  if (note.length < 10) return { status: 400, error: 'Write what the customer needs (at least a sentence) so the designer can start' };
  const open = db.prepare(`SELECT id FROM design_requests WHERE lead_id = ? AND status IN (${OPEN.map(() => '?').join(',')})`).get(lead.id, ...OPEN);
  if (open) return { status: 409, error: `This customer already has an open design request (${open.id})`, id: open.id };
  const team = designers();
  if (!team.length) return { status: 503, error: 'No designer is set up yet. Ask the Super Admin to add a Production user with "Designer" in the designation.' };
  // The designer with the fewest open requests takes it.
  const load = (uid) => db.prepare(`SELECT COUNT(*) n FROM design_requests WHERE assigned_to = ? AND status IN (${OPEN.map(() => '?').join(',')})`).get(uid, ...OPEN).n;
  const designer = team.map((d) => ({ d, n: load(d.id) })).sort((a, c) => a.n - c.n || a.d.id - c.d.id)[0].d;
  const id = nextId(); const now = Date.now();
  const needed = /^\d{4}-\d{2}-\d{2}$/.test(String(b.needed_by || '')) ? b.needed_by : null;
  db.prepare(`INSERT INTO design_requests (id, lead_id, requested_by, assigned_to, status, requirement_note, machine, priority, needed_by, created_at, updated_at)
    VALUES (?,?,?,?, 'requested', ?,?,?,?,?,?)`).run(id, lead.id, user.id, designer.id, note.slice(0, 2000), String(b.machine || lead.machine_type || lead.product || '').slice(0, 120) || null,
    PRIORITIES.includes(b.priority) ? b.priority : 'normal', needed, now, now);
  audit(user.id, 'design_requested', 'design_request', id, { lead_id: lead.id, assigned_to: designer.id, note: note.slice(0, 200) });
  ring([designer.id], `New design request ${id}`, `${lead.name}${lead.company ? ` (${lead.company})` : ''}: ${note.slice(0, 160)}`, id, lead.id);
  return { status: 201, ok: true, id, assigned_to_name: designer.name };
}

function load(id) { ensureSchema(); return db.prepare('SELECT * FROM design_requests WHERE id = ?').get(id); }
function touch(id, fields) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE design_requests SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => fields[k]), Date.now(), id);
}
const seOf = (r) => (db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(r.lead_id) || {}).owner_id;

function start(id, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isDesigner(user) && !isSA(user)) return { status: 403, error: 'Only a designer can start a design' };
  if (!['requested', 'changes_requested'].includes(r.status)) return { status: 409, error: `Already ${STATUS[r.status] || r.status}` };
  touch(id, { status: 'in_progress', assigned_to: isSA(user) ? r.assigned_to : user.id });
  audit(user.id, 'design_started', 'design_request', id, {});
  return { ok: true };
}

/** A new drawing version (file already saved by the route). */
function addVersion(id, file, input, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isDesigner(user) && !isSA(user)) return { status: 403, error: 'Only a designer can upload a drawing' };
  if (!['requested', 'in_progress', 'changes_requested'].includes(r.status)) return { status: 409, error: `A drawing cannot be added now (${STATUS[r.status] || r.status})` };
  if (!file) return { status: 400, error: 'Choose the drawing file (PDF, image or DWG/DXF)' };
  const b = input || {};
  const customerFacing = !(b.customer_facing === false || b.customer_facing === '0' || b.customer_facing === 'false');
  const version = Number(r.current_version || 0) + 1; const now = Date.now();
  const needsApproval = rules().approval_required;
  db.prepare(`INSERT INTO design_request_versions (request_id, version, file_path, original_name, mime_type, file_size, customer_facing, note, uploaded_by, uploaded_at, approval_status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, version, file.stored, String(file.originalname || '').slice(0, 160), file.mimetype, file.size, customerFacing ? 1 : 0,
    String(b.note || '').trim().slice(0, 1000) || null, user.id, now, needsApproval ? 'pending' : 'not_required');
  touch(id, { current_version: version, status: needsApproval ? 'pending_approval' : 'approved' });
  audit(user.id, 'design_version_uploaded', 'design_request', id, { version, customer_facing: customerFacing, approval: needsApproval ? 'pending' : 'not_required', note: b.note || '' });
  if (needsApproval) ring(approvers().filter((x) => Number(x) !== Number(user.id)), `Design ${id} v${version} needs technical approval`, `Uploaded by ${user.name || 'the designer'}`, `${id}-v${version}`, r.lead_id);
  return { status: 201, ok: true, version, status_after: needsApproval ? 'pending_approval' : 'approved' };
}

function review(id, versionId, input, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  const v = db.prepare('SELECT * FROM design_request_versions WHERE id = ? AND request_id = ?').get(versionId, id);
  if (!v) return { status: 404, error: 'Drawing version not found' };
  if (!canApprove(user, v)) return { status: 403, error: 'You cannot approve this drawing (the person who drew it cannot approve it)' };
  if (v.approval_status !== 'pending' || r.status !== 'pending_approval') return { status: 409, error: 'This drawing is not waiting for approval' };
  const b = input || {}; const note = String(b.note || '').trim();
  if (!['approve', 'reject'].includes(b.decision)) return { status: 400, error: 'Choose approve or send back' };
  if (b.decision === 'reject' && note.length < 5) return { status: 400, error: 'Say what must change before it can be approved' };
  const now = Date.now();
  db.prepare('UPDATE design_request_versions SET approval_status = ?, approved_by = ?, approved_at = ?, approval_note = ? WHERE id = ?')
    .run(b.decision === 'approve' ? 'approved' : 'rejected', user.id, now, note || null, v.id);
  touch(id, { status: b.decision === 'approve' ? 'approved' : 'in_progress' });
  audit(user.id, b.decision === 'approve' ? 'design_approved_internal' : 'design_sent_back_internal', 'design_request', id, { version: v.version, note });
  ring([v.uploaded_by, r.assigned_to], `Design ${id} v${v.version} ${b.decision === 'approve' ? 'approved' : 'sent back'}`, note || (b.decision === 'approve' ? 'Send it to the Sales Engineer.' : ''), `${id}-v${v.version}-${b.decision}`, r.lead_id);
  return { ok: true };
}

function sendToSe(id, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isDesigner(user) && !isSA(user)) return { status: 403, error: 'Only a designer can send the drawing' };
  if (r.status !== 'approved') return { status: 409, error: 'Only an approved drawing can be sent to the Sales Engineer' };
  const v = db.prepare('SELECT * FROM design_request_versions WHERE request_id = ? AND version = ?').get(id, r.current_version);
  if (!v || !['approved', 'not_required'].includes(v.approval_status)) return { status: 409, error: 'The latest drawing is not approved' };
  if (!v.customer_facing) return { status: 409, error: 'This drawing is marked internal. Upload a customer-facing version to send.' };
  db.prepare('UPDATE design_request_versions SET sent_at = ? WHERE id = ?').run(Date.now(), v.id);
  touch(id, { status: 'sent_to_se' });
  audit(user.id, 'design_sent_to_se', 'design_request', id, { version: v.version });
  ring([seOf(r)], `Design ${id} is ready to share`, `Version ${v.version} is approved. Share it with the customer and record their answer.`, `${id}-sent-v${v.version}`, r.lead_id);
  return { ok: true };
}

function share(id, input, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isOwnerSe(r, user)) return { status: 403, error: 'Only the Sales Engineer of this customer records the sharing' };
  if (r.status !== 'sent_to_se') return { status: 409, error: r.status === 'shared' ? 'Already recorded as shared' : 'The drawing has not been sent to you yet' };
  const b = input || {};
  const via = SHARE_VIA.includes(b.via) ? b.via : null;
  if (!via) return { status: 400, error: 'Say how you shared it (WhatsApp, e-mail, in person, other)' };
  touch(id, { status: 'shared', shared_at: Date.now(), shared_via: via, shared_note: String(b.note || '').trim().slice(0, 500) || null });
  audit(user.id, 'design_shared_with_customer', 'design_request', id, { via, version: r.current_version, note: b.note || '' });
  return { ok: true };
}

function customerResponse(id, input, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isOwnerSe(r, user)) return { status: 403, error: 'Only the Sales Engineer of this customer records the customer\'s answer' };
  if (!['shared', 'sent_to_se'].includes(r.status)) return { status: 409, error: 'There is no drawing waiting for the customer\'s answer' };
  const b = input || {}; const note = String(b.note || '').trim();
  if (!['approved', 'changes', 'pending'].includes(b.decision)) return { status: 400, error: 'Choose approved, changes required or still deciding' };
  if (b.decision === 'changes' && note.length < 5) return { status: 400, error: 'Write what the customer wants changed' };
  const now = Date.now();
  if (b.decision === 'pending') {
    // Recorded only; the request stays with the customer.
    if (r.status === 'sent_to_se') touch(id, { status: 'shared', shared_at: r.shared_at || now, shared_via: r.shared_via || 'Other' });
    audit(user.id, 'design_customer_pending', 'design_request', id, { note });
    return { ok: true, status_after: 'shared' };
  }
  const fields = { customer_response: b.decision, customer_response_note: note || null, customer_response_at: now, status: b.decision === 'approved' ? 'customer_approved' : 'changes_requested' };
  if (r.status === 'sent_to_se') Object.assign(fields, { shared_at: r.shared_at || now, shared_via: r.shared_via || 'Other' });
  touch(id, fields);
  audit(user.id, b.decision === 'approved' ? 'design_customer_approved' : 'design_changes_requested', 'design_request', id, { version: r.current_version, note });
  if (b.decision === 'changes') ring([r.assigned_to], `Design ${id}: customer asked for changes`, note.slice(0, 220), `${id}-chg-${now}`, r.lead_id);
  return { ok: true, status_after: fields.status };
}

function cancel(id, input, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!isOwnerSe(r, user) && !isSA(user)) return { status: 403, error: 'Only the Sales Engineer of this customer or the Super Admin can cancel it' };
  if (!OPEN.includes(r.status)) return { status: 409, error: 'This request is already closed' };
  const reason = String((input || {}).reason || '').trim();
  if (reason.length < 5) return { status: 400, error: 'Give a short reason' };
  touch(id, { status: 'cancelled', cancel_reason: reason.slice(0, 500) });
  audit(user.id, 'design_cancelled', 'design_request', id, { reason });
  ring([r.assigned_to], `Design ${id} cancelled`, reason.slice(0, 200), `${id}-cancel`, r.lead_id);
  return { ok: true };
}

/** File access: internal drawings only for Production / Super Admin; customer-facing ones once sent. */
function fileFor(id, versionId, user) {
  const r = load(id); if (!r) return { status: 404, error: 'Design request not found' };
  if (!canSee(r, user)) return { status: 403, error: 'Not allowed' };
  const v = db.prepare('SELECT * FROM design_request_versions WHERE id = ? AND request_id = ?').get(versionId, id);
  if (!v) return { status: 404, error: 'Drawing not found' };
  if (!seesInternal(user) && !(v.customer_facing && v.sent_at)) return { status: 403, error: 'This drawing has not been released to you' };
  return { version: v };
}

/** Per-enquiry state for the call card and My Day: the latest request of the enquiry. */
function latestForLead(leadId) {
  ensureSchema();
  return db.prepare('SELECT id, status, current_version, updated_at FROM design_requests WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(leadId) || null;
}

module.exports = { SETTINGS_KEY, STATUS, OPEN, SHARE_VIA, ensureSchema, rules, saveRules, designers, isDesigner, list, get, create, start, addVersion, review, sendToSe, share, customerResponse, cancel, fileFor, latestForLead };
