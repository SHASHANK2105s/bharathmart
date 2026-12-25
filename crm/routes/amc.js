const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { requestFeedback } = require('./feedback');
const { awardPoints, getPointValue } = require('./rewards');
const {
  visibleLeadsFilter, DISPOSITIONS, pickLeastLoadedStaff, markAssigned, recordAssignment,
  upsertFollowUpTask, MANAGEMENT_TIERS, stateServiceStaffIds,
} = require('./leads');
const { notifyServiceVisitOwner, notifyAmcRenewed, notifyAmcCreated, notifyAmcExpired, notifyAmcRenewalDue, notifyVisitOverdueEscalation, notifyServiceComplaintResolved } = require('./notifications');
const { audit } = require('./audit-log');
const { saveBase64Signature, getSignatureFilePath } = require('../services/signature-storage');
const { checkModulePermission, requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requireAuth);
router.use(require('../middleware/inside-sales-separation').blockInsideSales('amc')); // 12 Dec 2026: service / AMC moved out of Inside Sales
router.use(requireControlCentreContext({
  amc_management: 'service.amc',
  service_tickets: 'service.tickets',
  service_assignment: 'service.assignment',
}));

const AMC_MGMT_TIERS = [...MANAGEMENT_TIERS, 'service_manager', 'amc_coordinator'];

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('service-visits');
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

// AMC contract documents — separate upload root, same multer pattern, keyed by amc_id.
const AMC_FILES_ROOT = uploadPaths.uploadPath('amc');
const amcUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(AMC_FILES_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function nextAmcId() {
  return db.nextSequentialId('amc', 'AMC-');
}
function nextVisitId() {
  return db.nextSequentialId('service_visits', 'SV-');
}

function generateVisits(amc, ownerId) {
  const perYear = amc.visits_per_year || 4;
  const gapMonths = Math.max(1, Math.round(12 / perYear));
  const totalMonths = Math.round((amc.expiry_date - amc.start_date) / (1000 * 60 * 60 * 24 * 30.4));
  const count = Math.max(1, Math.round(totalMonths / gapMonths));
  const stmt = db.prepare(`INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history)
    VALUES (?,?,?,?,?,?,?,?)`);
  for (let i = 1; i <= count; i++) {
    const d = new Date(amc.start_date);
    d.setMonth(d.getMonth() + gapMonths * i);
    if (d.getTime() > amc.expiry_date) break;
    stmt.run(nextVisitId(), amc.id, amc.lead_id, amc.item, d.toISOString().slice(0, 10), ownerId, 'upcoming', '[]');
  }
}

// True for super_admin (role==='admin', unconditional — company-wide by design); for any other
// AMC_MGMT_TIERS member only if `lead` is within their own access scope (state/branch/team),
// via the exact same visibleLeadsFilter rule leads/quotations/orders already use.
function scopedManagement(user, lead) {
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (!AMC_MGMT_TIERS.includes(user.tier)) return false;
  return !!(lead && visibleLeadsFilter([lead], user).length > 0);
}

// Management tiers see any AMC within their own scope; a salesperson sees it if the AMC's lead
// is in their visible set (same rule GET /amc itself already applies); a Service Engineer sees
// it if they own at least one service visit under this specific AMC. visibleLeadsFilter alone
// isn't enough here (unlike GET /amc's own listing) because a Service Engineer never owns the
// LEAD — only the VISITS — so a pure lead-ownership check would incorrectly 403 an engineer on
// their own assigned AMC's history/documents.
function amcVisible(amc, user) {
  if (!checkModulePermission(user, 'amc_management', 'V')) return false;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id);
  if (scopedManagement(user, lead)) return true;
  if (user.tier === 'support' && lead && (user.access_scope === 'all_india' || !user.state || user.state === lead.state)) return true;
  if (lead && visibleLeadsFilter([lead], user).length > 0) return true;
  return !!db.prepare('SELECT 1 FROM service_visits WHERE amc_id = ? AND owner_id = ?').get(amc.id, user.id);
}

// Same shape as amcVisible, for a single service visit: the visit's own owner, or
// scopedManagement against the visit's lead or complaint. Used everywhere a visit is mutated/viewed
// (reschedule/complete/patch/reassign/photo) so the same state boundary applies consistently.
function visitVisible(v, user) {
  if (!checkModulePermission(user, 'amc_management', 'V') && !checkModulePermission(user, 'service_tickets', 'V')) return false;
  if (v.owner_id === user.id) return true;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  const lead = v.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(v.lead_id) : null;
  if (user.tier === 'support' && lead && visibleLeadsFilter([lead], user).length > 0) return true;
  if (lead && scopedManagement(user, lead)) return true;

  // Phase 2: If visit is linked to a service complaint, check complaint visibility & scope
  if (v.service_complaint_id) {
    const sc = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(v.service_complaint_id);
    if (sc) {
      if (sc.owner_id === user.id || sc.logged_by === user.id) return true;
      if (AMC_MGMT_TIERS.includes(user.tier) && (user.access_scope === 'all_india' || !user.state || user.state === sc.state)) return true;
    }
  }
  return false;
}

// ---- AMC ----
// Visibility gated the same way as GET /api/leads: an AMC contract is visible if its lead is.
// ---- AMC terms + the salesman's AMC & spares screen (1 Dec 2026, owner: "an option to log both AMC and spares so both
// can be recorded and maintained") ---------------------------------------------------------------------------------
// What an AMC is sold on: coverage (non-comprehensive = service visits and labour; comprehensive = spares included;
// labour only), the annual value, how it is billed. Stored on the contract; the visits are scheduled as before.
const AMC_COVERAGE = { non_comprehensive: 'Non-comprehensive (service visits + labour)', comprehensive: 'Comprehensive (spares included)', labour_only: 'Labour only (breakdown calls)' };
const AMC_BILLING = { yearly_advance: 'Yearly, in advance', half_yearly: 'Half-yearly', quarterly: 'Quarterly' };
let amcTermsReady = false;
function ensureAmcTerms() {
  if (amcTermsReady) return;
  const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name);
  [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER'], ['payment_before_visit', 'INTEGER NOT NULL DEFAULT 0']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); });
  amcTermsReady = true;
}
function saveAmcTerms(id, body, userId) {
  ensureAmcTerms();
  const v = Number(String((body && body.amc_value) || '').replace(/[^0-9.]/g, ''));
  const notes = String((body && body.notes) || '').replace(/[<>]/g, '').trim().slice(0, 300);
  db.prepare('UPDATE amc SET amc_value = ?, coverage = ?, billing = ?, amc_notes = ?, created_by = COALESCE(created_by, ?) WHERE id = ?')
    .run(v > 0 ? v : null, AMC_COVERAGE[body && body.coverage] ? body.coverage : null, AMC_BILLING[body && body.billing] ? body.billing : null, notes || null, userId || null, id);
  // 21 Dec 2026 (owner decision 2.11-2): "payment before the maintenance visit" is a term of the approved contract. Only such a
  // contract can hold its visits for an unpaid instalment, and only while the Super Admin's switch is on (default off).
  if (body && body.payment_before_visit !== undefined) db.prepare('UPDATE amc SET payment_before_visit = ? WHERE id = ?').run([true, 1, '1', 'true', 'yes'].includes(body.payment_before_visit) ? 1 : 0, id);
}
// POST /api/amc/:id/send-customer (1 Dec 2026, owner: "it should send the AMC to the customer properly"): the AMC's
// details to the customer by e-mail (when on file) with a ready WhatsApp text for the salesman.
const amcRouterSend = (router) => router.post('/:id/send-customer', async (req, res, next) => { try {
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'AMC not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(a.lead_id);
  if (!lead || !require('./leads').isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This customer is outside your access scope' });
  const d = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }) : '-');
  const cov = { comprehensive: 'Comprehensive (parts and labour)', non_comprehensive: 'Non-comprehensive (labour and visits)', labour_only: 'Labour only' }[a.coverage] || a.coverage || '';
  const lines = [`Your Annual Maintenance Contract ${a.id} for ${a.item || 'your machine'} is in place.`, `Period: ${d(a.start_date)} to ${d(a.expiry_date)}`,
    a.visits_per_year ? `Service visits: ${a.visits_per_year} a year (we will call before each visit)` : '', cov ? `Coverage: ${cov}` : '',
    Number(a.amc_value) > 0 ? `AMC value: Rs ${Number(a.amc_value).toLocaleString('en-IN')}${a.billing ? ` (${String(a.billing).replace(/_/g, ' ')})` : ''}` : '', 'For any breakdown, call us and quote the AMC number.'];
  const me = db.prepare('SELECT id, name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(req.user.id) || req.user;
  const out = await require('../services/customer-messages').send({ lead, subject: `Your AMC ${a.id} - ${a.item || 'machine'}`, title: `AMC ${a.id}`, lines, user: me, entity_type: 'amc', entity_id: a.id, template: 'amc_details' });
  res.json({ ok: true, ...out });
  } catch (e) { console.error('[customer-message]', e.message); if (!res.headersSent) res.status(500).json({ error: 'Could not send: ' + e.message }); }
});
function tellSuperAdmins(type, entityId, leadId, title, message) {
  try {
    const { insertNotification } = require('./notifications');
    db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().forEach((u) => insertNotification(type, 0, { entity_id: `${entityId}:${u.id}`, lead_id: leadId, user_id: u.id, title, message }));
  } catch (_) { /* bell is best-effort */ }
}
// GET /api/amc/mine-overview: needs an AMC (my won orders without one), active contracts (days left, visits done,
// value, coverage), renewals due (within 60 days or expired), plus the coverage / billing choices.
function machineDelivered(o) {
  if (Number(o.installation_completed_at) > 0) return true;
  if (['Installed', 'After Sales Service', 'Installation'].includes(o.stage)) return true; // Installation starts after the machine arrives
  // 23 Dec 2026 (owner decision G): the official delivery recorded by Dispatch (services/delivery.js). A dealer's own
  // acknowledgement no longer counts; confirmations made before this change were carried over as delivery records.
  try { return require('../services/delivery').isDelivered(o); } catch (_) { return false; }
}
router.get('/mine-overview', (req, res) => {
  if (!checkModulePermission(req.user, 'amc_management', 'V')) return res.status(403).json({ error: 'Your role tier is not permitted to view AMC contracts' });
  ensureAmcTerms();
  let leads = visibleLeadsFilter(db.prepare("SELECT * FROM leads WHERE status = 'won'").all(), req.user);
  if (req.user.tier === 'sales_engineer') leads = leads.filter((l) => Number(l.owner_id) === Number(req.user.id));
  const byId = new Map(leads.map((l) => [l.id, l]));
  const now = Date.now(); const DAY = 86400000;
  const contracted = new Set(db.prepare('SELECT order_id FROM amc').all().map((r) => r.order_id));
  const need = [];
  // 18 Dec 2026 (Batch 1, B13): an AMC is offered only for a machine the customer already has, and not while a request for
  // it is open on the AMC desk (a request names its order; one without an order covers the customer).
  const asked = new Set(); const askedLead = new Set();
  try { db.prepare("SELECT order_id, lead_id FROM amc_requests WHERE status = 'pending'").all().forEach((r) => { if (r.order_id) asked.add(r.order_id); else askedLead.add(r.lead_id); }); } catch (_) { /* created with the first request */ }
  for (const o of db.prepare("SELECT * FROM orders WHERE COALESCE(completion_status, '') <> 'cancelled' ORDER BY order_date DESC").all()) {
    const l = byId.get(o.lead_id); if (!l || contracted.has(o.id)) continue;
    if (!machineDelivered(o) || asked.has(o.id) || askedLead.has(o.lead_id)) continue;
    const net = Number(o.net_amount) || 0;
    need.push({ order_id: o.id, lead_id: l.id, customer: l.name || '', company: l.company || '', phone: l.phone || '', machine: o.item || '', stage: o.stage || '',
      installed_at: Number(o.installation_completed_at) || null, order_value: net, suggested_low: Math.round(net * 0.08 / 1000) * 1000, suggested_high: Math.round(net * 0.12 / 1000) * 1000 });
  }
  const contracts = [];
  for (const a of db.prepare("SELECT * FROM amc WHERE COALESCE(status, 'active') NOT IN ('renewed', 'cancelled') ORDER BY expiry_date ASC").all()) {
    const l = byId.get(a.lead_id); if (!l) continue;
    const v = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS done, MIN(CASE WHEN status NOT IN ('completed', 'cancelled') THEN scheduled_date END) AS next FROM service_visits WHERE amc_id = ?").get(a.id);
    const days = Math.ceil((Number(a.expiry_date) - now) / DAY);
    contracts.push({ id: a.id, order_id: a.order_id, lead_id: l.id, customer: l.name || '', company: l.company || '', phone: l.phone || '', machine: a.item || '',
      start: Number(a.start_date), expiry: Number(a.expiry_date), days_left: days, state: days < 0 ? 'expired' : days <= 60 ? 'renewal_due' : 'active',
      visits_per_year: Number(a.visits_per_year) || 4, duration_months: Math.round((Number(a.expiry_date) - Number(a.start_date)) / (30.44 * DAY)) || 12,
      visits_total: v.total || 0, visits_done: v.done || 0, next_visit: v.next || null, value: a.amc_value != null ? Number(a.amc_value) : null,
      coverage: a.coverage || null, billing: a.billing || null, payment_before_visit: a.payment_before_visit ? 1 : 0, renewal_disposition: a.renewal_disposition || null, renewed_from: a.renewed_from_id || null });
  }
  res.json({ need, contracts, counts: { need: need.length, active: contracts.filter((c) => c.state === 'active').length, renewal_due: contracts.filter((c) => c.state !== 'active').length },
    coverage: AMC_COVERAGE, billing: AMC_BILLING });
});

router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'amc_management', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view AMC contracts' });
  }
  let rows = db.prepare(`
    SELECT a.*, l.name as lead_name FROM amc a
    LEFT JOIN leads l ON l.id = a.lead_id
    ORDER BY a.expiry_date ASC
  `).all();
  const allLeads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const visibleLeadIds = new Set(allLeads.map((l) => l.id));
  rows = rows.filter((a) => visibleLeadIds.has(a.lead_id));

  // Surface inbound AMC requests from Chatbot / Website leads so staff see them in AMC System
  const contractedLeadIds = new Set(rows.map((r) => r.lead_id));
  const inboundAmcLeads = allLeads.filter((l) =>
    (l.product === 'AMC / Service Only' || l.category === 'AMC_REQUEST' || (l.notes && l.notes.includes('AMC request'))) &&
    !contractedLeadIds.has(l.id)
  );

  for (const l of inboundAmcLeads) {
    const machineMatch = l.notes ? l.notes.match(/Machine: ([^\n]+)/i) : null;
    const contractYearsMatch = l.notes ? l.notes.match(/Contract years: ([0-9]+)/i) : null;
    const estCostMatch = l.notes ? l.notes.match(/Estimated cost: [₹?]?([0-9,]+)/i) : null;
    const years = parseInt(contractYearsMatch ? contractYearsMatch[1] : '1', 10) || 1;
    const itemLabel = machineMatch ? `${machineMatch[1]} (AMC Request)` : 'AMC / Service Only (Request)';

    rows.unshift({
      id: l.id,
      order_id: null,
      lead_id: l.id,
      lead_name: l.name,
      item: itemLabel,
      start_date: l.created_at,
      expiry_date: l.created_at + (years * 365 * 24 * 60 * 60 * 1000),
      visits_per_year: 4,
      status: 'request_pending',
      is_inbound_request: 1,
      renewal_disposition: l.source || 'Website Chatbot',
      renewal_callback_at: l.callback_at || null,
      notes: l.notes,
      estimated_cost: estCostMatch ? estCostMatch[1] : null,
    });
  }

  res.json(rows);
});

// -- Renewal call tracking (same disposition/callback/remarks pattern as leads' call
// disposition — routes/leads.js — reused here via the shared DISPOSITIONS list so a renewal
// call to a customer works exactly like a sales call: mandatory outcome, optional remarks,
// and a reschedule date/time when the outcome calls for one.
router.patch('/:id/renewal-disposition', (req, res) => {
  // Logging a customer follow-up is non-financial activity; the assigned salesperson's
  // ownership check below is the write boundary, so this does not require contract-edit rights.
  if (!checkModulePermission(req.user, 'amc_management', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to edit AMC renewals', module: 'amc_management' });
  }
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  // 1 Dec 2026 (owner): a salesman logs renewal calls for his own customers' AMCs (was read-only).
  if (req.user.tier === 'sales_engineer') {
    const owner = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(amc.lead_id);
    if (!owner || Number(owner.owner_id) !== Number(req.user.id)) return res.status(403).json({ error: 'Only this customer’s own salesperson can log the renewal call' });
  }

  const { disposition, callback_at, remarks } = req.body;
  const config = DISPOSITIONS[disposition];
  if (!config) return res.status(400).json({ error: 'Invalid disposition' });

  let callbackTs = null;
  if (config.requires_callback) {
    callbackTs = callback_at ? new Date(callback_at).getTime() : NaN;
    if (!Number.isFinite(callbackTs) || callbackTs <= Date.now()) {
      return res.status(400).json({ error: 'A valid future callback date/time is required for this disposition' });
    }
  }

  db.prepare(`UPDATE amc SET renewal_disposition = ?, renewal_disposition_updated_at = ?, renewal_callback_at = ?, renewal_remarks = ? WHERE id = ?`)
    .run(disposition, Date.now(), callbackTs, remarks || null, amc.id);
  res.json(db.prepare('SELECT * FROM amc WHERE id = ?').get(amc.id));
});

// Shared by AMC creation and AMC renewal: route the generated visit schedule to a real,
// workload-balanced Service Engineer in the customer's state (never the salesperson), falling
// back to the lead's own owner only if no service staffing exists yet for that state so this
// never blocks AMC creation/renewal outright.
// 21 Dec 2026 (owner decision 2.11-1): the CRM no longer gives the visits to an engineer by itself. It recommends an
// eligible Service Engineer with the same scoring as service tickets (services/service-recommend.js: state, territory,
// machine skills, duty / leave, lowest workload) and asks the state's Service Manager to confirm. The visits stay
// unassigned until a person assigns them (PATCH /visits/:id/reassign; the first assignment covers every open visit of
// the contract). Returns null: no engineer is assigned here.
function assignAndGenerateVisits(amc, lead, isRenewal) {
  generateVisits(amc, null);
  ensureOverdueCol();
  let rec = null; let reason = null;
  try {
    const r = require('../services/service-recommend').recommend({ state: lead.state, city: lead.city, product: lead.product || amc.item, lead_id: lead.id, priority: 'normal', owner_id: null });
    rec = r.engineer; reason = r.reason;
  } catch (e) { reason = 'The CRM could not work out a recommendation'; }
  db.prepare('UPDATE service_visits SET recommended_engineer_id = ? WHERE amc_id = ? AND owner_id IS NULL').run(rec ? rec.id : null, amc.id);
  try {
    const core = require('../services/service-ops-core');
    core.ringOnce(core.managersFor(lead.state), `amc-engineer:${amc.id}`, `Confirm the engineer for AMC ${amc.id}`,
      `${lead.company || lead.name || 'Customer'}${isRenewal ? ' (renewed contract)' : ''}: ${rec ? `the CRM recommends ${rec.name} (${(rec.why || []).slice(0, 3).join(', ')})` : reason || 'no engineer can be recommended'}. Assign the maintenance visits on the AMC Desk.`, lead.id);
  } catch (_) { /* a notice never blocks the contract */ }
  audit(null, 'amc_engineer_recommended', 'amc', amc.id, { recommended_engineer_id: rec ? rec.id : null, reason: rec ? null : reason, renewal: !!isRenewal });
  return null;
}

// AMC contracts are only created against a won order (the lead's pipeline outcome, not the order's fulfillment stage).
function createAmcHandler(req, res) {
  if (!checkModulePermission(req.user, 'amc_management', 'C')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to create AMC contracts' });
  }
  const { order_id, start_date, duration_months, visits_per_year } = req.body;
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(order_id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  if (!lead || lead.status !== 'won') {
    return res.status(400).json({ error: 'AMC can only be created for an order tied to a won lead' });
  }
  const isManagementCreate = req.user.role === 'admin' || AMC_MGMT_TIERS.includes(req.user.tier);
  if (!isManagementCreate && visibleLeadsFilter([lead], req.user).length === 0) {
    return res.status(403).json({ error: 'This lead is outside your access scope' });
  }
  // Found during the CRM-wide audit: this had no uniqueness guard, so calling it twice for the
  // same order created two independent AMC contracts, each generating its own full visit
  // schedule. A renewal is NOT affected by this check — POST /:id/renew inserts its new row
  // directly, it never calls this endpoint. amc.order_id also carries a partial UNIQUE index
  // (db/schema.sql, WHERE renewed_from_id IS NULL) as a second, DB-level line of defense.
  const existingAmc = db.prepare('SELECT id FROM amc WHERE order_id = ?').get(order_id);
  if (existingAmc) {
    return res.status(409).json({ error: 'An AMC contract already exists for this order', existing_amc_id: existingAmc.id });
  }
  // 21 Dec 2026 (owner decision D8): no contract is active without an authorised approval AND the customer's acceptance.
  //  - without the AMC Approve right this call never activates: a Sales Engineer's becomes a request for the AMC desk, an
  //    AMC desk / management user's becomes a prepared contract waiting for approval (202 in both cases);
  //  - an approver recording an already signed contract approves it by doing so, and must say how the customer accepted.
  let acceptance = null;
  if (!req.fromApprovedRequest) {
    ensureAmcStages();
    if (!canApproveAmc(req.user, lead.state)) {
      let r = db.prepare("SELECT * FROM amc_requests WHERE order_id = ? AND status = 'pending'").get(order_id);
      const desk = isAmcDesk(req.user);
      if (!r || !desk) {
        const made = createAmcRequestRecord(req.user, req.body || {}, { scopeChecked: true });
        if (made.status >= 300) return res.status(made.status).json(made.body);
        const b = req.body || {};
        db.prepare('UPDATE amc_requests SET terms_json = ? WHERE id = ?').run(JSON.stringify({ start_date: b.start_date || null, billing: AMC_BILLING[b.billing] ? b.billing : null, payment_before_visit: b.payment_before_visit }), made.body.id);
        r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(made.body.id);
      }
      if (!desk) return res.status(202).json({ ok: true, request_id: r.id, stage: 'requested', stage_label: 'With the AMC desk', snapshot: amcRequestSnapshot(r.order_id) });
      const out = prepareAmcRequest(r, req.user, req.body || {});
      return res.status(out.status).json(out.body);
    }
    acceptance = acceptanceFrom(req.body);
    if (acceptance.error) return res.status(400).json({ error: acceptance.error, code: 'AMC_ACCEPTANCE_REQUIRED', accept_how: AMC_ACCEPT_HOW });
  }
  const start = new Date(start_date).getTime();
  const expiry = new Date(start_date);
  expiry.setMonth(expiry.getMonth() + (parseInt(duration_months) || 12));

  const id = nextAmcId();
  const amc = { id, order_id, lead_id: order.lead_id, item: order.item, start_date: start, expiry_date: expiry.getTime(), visits_per_year: parseInt(visits_per_year) || 4 };
  db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year)
    VALUES (@id,@order_id,@lead_id,@item,@start_date,@expiry_date,@visits_per_year)`).run(amc);
  assignAndGenerateVisits(amc, lead, false);
  saveAmcTerms(id, req.body, req.user.id);
  if (acceptance) {
    const at = Date.now();
    db.prepare('UPDATE amc SET approved_by = ?, approved_at = ?, accepted_how = ?, accepted_ref = ?, accepted_at = ? WHERE id = ?').run(req.user.id, at, acceptance.how, acceptance.ref, at, id);
    // A request that was still open for this machine is answered by this contract.
    db.prepare("UPDATE amc_requests SET status = 'converted', stage = 'active', amc_id = ?, decided_by = ?, decided_at = ? WHERE order_id = ? AND status = 'pending'").run(id, req.user.id, at, order_id);
    try { require('../services/amc-payments').sync(); } catch (e) { console.error('[amc] billing schedule', e.message); }
  }
  { const t = db.prepare('SELECT amc_value, coverage FROM amc WHERE id = ?').get(id);
    tellSuperAdmins('amc_recorded', id, order.lead_id, `AMC recorded: ${id} (${lead.company || lead.name || order.lead_id})`,
      `${req.user.name || 'A user'} recorded an AMC for order ${order_id}${t.amc_value ? `: ₹${Math.round(t.amc_value).toLocaleString('en-IN')} a year` : ''}${t.coverage ? `, ${AMC_COVERAGE[t.coverage]}` : ''}, ${amc.visits_per_year} visits a year.`); }
  // Found in the P1 audit: creation notified the newly-assigned Service Engineer about their
  // first visit (via assignAndGenerateVisits above) but never told the lead's own salesperson
  // that an AMC contract now exists for their customer.
  if (lead.owner_id) notifyAmcCreated(amc, lead.owner_id);
  audit(req.user.id, 'amc_created', 'amc', id, { order_id, lead_id: order.lead_id, visits_per_year: amc.visits_per_year, expiry_date: amc.expiry_date });
  res.status(201).json({ id });
}
router.post('/', createAmcHandler);

// Renewal = a NEW amc row for the next contract term, never an edit of the old one - the old row's own visits, history and
// documents stay exactly as they were, permanently queryable.
// 21 Dec 2026 (owner decision): a renewal needs an authorised approval AND the customer's acceptance, like a new contract.
// This route therefore never renews by itself: the customer's own salesperson raises a renewal request, the AMC desk and
// management prepare the renewal, and only an approved renewal the customer accepted is activated
// (services/amc-coordinator-panel.js renewEntry / activateAccepted).
function renewHandler(req, res) {
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  const isManagement = req.user.role === 'admin' || AMC_MGMT_TIERS.includes(req.user.tier);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id);
  if (!isManagement && (!lead || Number(lead.owner_id) !== Number(req.user.id))) {
    return res.status(403).json({ error: 'Only this AMC\'s own salesperson or a management tier may ask for its renewal' });
  }
  try {
    const out = require('../services/amc-coordinator-panel').renewEntry(req.user, amc, req.body || {});
    res.status(out.status).json(out.body);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[amc renew]', e.message); res.status(500).json({ error: 'Could not start the renewal' });
  }
}
const istDayOf = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);
/** Why this contract cannot be renewed from `startDay` (YYYY-MM-DD), or null: never twice, never overlapping. */
function renewalBlock(amc, startDay) {
  const into = db.prepare('SELECT id FROM amc WHERE renewed_from_id = ?').get(amc.id);
  if (amc.status === 'renewed' || into) return { status: 409, error: 'This AMC has already been renewed', extra: { renewed_into: into ? into.id : null } };
  if (amc.status === 'cancelled') return { status: 409, error: 'A cancelled AMC cannot be renewed' };
  if (startDay && startDay < istDayOf(amc.expiry_date)) return { status: 400, error: `The renewal cannot start before the present contract ends (${istDayOf(amc.expiry_date)})`, extra: { code: 'AMC_RENEWAL_OVERLAP' } };
  if (startDay && amc.order_id) {
    const other = db.prepare("SELECT id, expiry_date FROM amc WHERE order_id = ? AND id != ? AND status = 'active'").all(amc.order_id, amc.id).find((o) => istDayOf(o.expiry_date) > startDay);
    if (other) return { status: 409, error: `This machine is already covered by contract ${other.id}`, extra: { code: 'AMC_RENEWAL_OVERLAP', existing_amc_id: other.id } };
  }
  return null;
}
/** Creates the next term. Called only with an approved renewal the customer accepted (services/amc-coordinator-panel.js). */
function activateRenewal(user, amc, terms) {
  ensureAmcTerms(); ensureAmcStages(); ensureOverdueCol();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id) || {};
  // Back to back with the present contract; a contract that has already ended restarts today, so no past period is billed.
  const day = terms.start_date || (Number(amc.expiry_date) > Date.now() ? istDayOf(amc.expiry_date) : istDayOf(Date.now()));
  const start = day === istDayOf(amc.expiry_date) ? Number(amc.expiry_date) : new Date(day).getTime();
  const expiry = new Date(start); expiry.setMonth(expiry.getMonth() + Number(terms.duration_months));
  const old = db.prepare('SELECT amc_value, coverage, billing, amc_notes, payment_before_visit FROM amc WHERE id = ?').get(amc.id) || {};
  const made = db.transaction(() => {
    const now = db.prepare('SELECT * FROM amc WHERE id = ?').get(amc.id);
    const block = renewalBlock(now, day); if (block) return { block };
    const row = { id: nextAmcId(), order_id: amc.order_id, lead_id: amc.lead_id, item: amc.item, start_date: start, expiry_date: expiry.getTime(), visits_per_year: Number(terms.visits_per_year), renewed_from_id: amc.id };
    db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, renewed_from_id)
      VALUES (@id,@order_id,@lead_id,@item,@start_date,@expiry_date,@visits_per_year,@renewed_from_id)`).run(row);
    db.prepare("UPDATE amc SET status = 'renewed' WHERE id = ?").run(amc.id);
    saveAmcTerms(row.id, { amc_value: terms.amc_value, coverage: terms.coverage, billing: terms.billing || old.billing, notes: terms.notes != null ? terms.notes : old.amc_notes,
      payment_before_visit: terms.payment_before_visit !== undefined && terms.payment_before_visit !== null ? terms.payment_before_visit : (old.payment_before_visit || 0) }, user ? user.id : null);
    db.prepare('UPDATE amc SET request_id = ?, approved_by = ?, approved_at = ?, accepted_how = ?, accepted_ref = ?, accepted_at = ? WHERE id = ?')
      .run(terms.renewal_id, terms.approved_by, terms.approved_at, terms.accepted_how, terms.accepted_ref, terms.accepted_at, row.id);
    return { row };
  })();
  if (made.block) return made;
  const newAmc = made.row; const id = newAmc.id;
  assignAndGenerateVisits(newAmc, lead, true);
  try { require('../services/amc-payments').sync(); } catch (e) { console.error('[amc] billing schedule', e.message); }
  const rs = (v) => Math.round(Number(v)).toLocaleString('en-IN');
  tellSuperAdmins('amc_recorded', id, amc.lead_id, `AMC renewed: ${amc.id} \u2192 ${id} (${lead.company || lead.name || amc.lead_id})`,
    `Approved and accepted by the customer${terms.amc_value ? ` at \u20b9${rs(terms.amc_value)} a year` : ''}${old.amc_value && Number(old.amc_value) !== Number(terms.amc_value) ? ` (was \u20b9${rs(old.amc_value)})` : ''}.`);
  if (lead.owner_id) notifyAmcRenewed(newAmc, amc.id, lead.owner_id);
  audit(user ? user.id : null, 'amc_renewed', 'amc', id, { renewed_from_id: amc.id, expiry_date: newAmc.expiry_date, renewal_id: terms.renewal_id, approved_by: terms.approved_by, accepted_how: terms.accepted_how });
  return { id, visits: db.prepare('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?').get(id).n, bills: db.prepare('SELECT COUNT(*) n FROM amc_payments WHERE amc_id = ?').get(id).n };
}
router.post('/:id/renew', renewHandler);

// Explicit cancel (management tiers only) — the "Cancelled/Inactive" tracking state.
router.patch('/:id/status', requireTier(...AMC_MGMT_TIERS), (req, res) => {
  if (!checkModulePermission(req.user, 'amc_management', 'A')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to approve AMC status changes', module: 'amc_management' });
  }
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  // 4 Dec 2026 (spec 2.11 s12): cancelling / reactivating changes the contract; the AMC Coordinator needs the AMC Approve right.
  if (req.user.tier === 'amc_coordinator' && !checkModulePermission(req.user, 'amc_management', 'A')) return res.status(403).json({ error: 'Cancelling an AMC contract needs the AMC Approve right', module: 'amc_management' });
  const { status } = req.body;
  if (!['active', 'cancelled'].includes(status)) return res.status(400).json({ error: "status must be 'active' or 'cancelled'" });
  // 21 Dec 2026 (owner decision): "active" only undoes a cancellation. An expired or renewed contract comes back through an
  // approved, customer-accepted renewal, never by changing its status.
  if (status === 'active' && amc.status !== 'active') {
    if (amc.status !== 'cancelled') return res.status(409).json({ error: `This contract is ${amc.status}. Use a renewal: it needs approval and the customer's acceptance.`, code: 'AMC_RENEWAL_REQUIRED' });
    const into = db.prepare('SELECT id FROM amc WHERE renewed_from_id = ?').get(amc.id);
    const other = amc.order_id ? db.prepare("SELECT id FROM amc WHERE order_id = ? AND id != ? AND status = 'active'").get(amc.order_id, amc.id) : null;
    if (into || other) return res.status(409).json({ error: `This machine is already covered by contract ${(into || other).id}`, code: 'AMC_RENEWAL_OVERLAP' });
    if (Number(amc.expiry_date) <= Date.now()) return res.status(409).json({ error: 'The term of this contract is over. Use a renewal.', code: 'AMC_RENEWAL_REQUIRED' });
  }
  db.prepare('UPDATE amc SET status = ? WHERE id = ?').run(status, amc.id);
  // Only a genuine transition is audited — retrying the same status is a no-op, not a new event.
  if (status !== amc.status) audit(req.user.id, status === 'cancelled' ? 'amc_cancelled' : 'amc_reactivated', 'amc', amc.id, { previous_status: amc.status, new_status: status });
  res.json(db.prepare('SELECT * FROM amc WHERE id = ?').get(amc.id));
});

// ---- Service visits / reminders ----
// An individual contributor (sales/service engineer) sees only their own customers' visits;
// super_admin sees everything; a State Head/Branch Head/Sales Manager sees their whole
// state/branch's visits (was previously mis-scoped by the same `role==='staff'` check that
// gates individual contributors — since a management tier's coarse `role` is also forced to
// 'staff', that check filtered them down to visits they personally own, which is none, so they
// got an empty list instead of their state's visits).
router.get('/visits', (req, res) => {
  let rows = db.prepare(`
    SELECT v.*, u.name as owner_name, u.business_mobile_number as owner_phone,
           COALESCE(l.name, c.name, 'Customer') as lead_name,
           COALESCE(l.phone, c.phone) as lead_phone,
           COALESCE(l.company, c.company) as lead_company,
           COALESCE(l.state, c.state) as lead_state,
           COALESCE(l.city, c.city) as lead_city,
           c.id as complaint_id, c.complaint as complaint_text, c.status as complaint_status,
           m.id as machine_id, m.model_name as machine_model,
           COALESCE(m.serial_number, c.machine_serial_number, '') as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    LEFT JOIN leads l ON l.id = v.lead_id
    LEFT JOIN amc a ON a.id = v.amc_id
    LEFT JOIN service_complaints c ON c.id = v.service_complaint_id
    LEFT JOIN machines m ON m.id = v.machine_id OR m.order_id = a.order_id OR m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    ORDER BY v.scheduled_date ASC
  `).all();

  rows = rows.filter((v) => visitVisible(v, req.user));
  if (req.query.mine === '1') rows = rows.filter((v) => v.owner_id === req.user.id);

  const now = Date.now();
  rows.forEach((v) => {
    v.warranty_status = v.warranty_end_date
      ? (now <= v.warranty_end_date ? 'Active' : 'Expired')
      : (v.warranty_raw_status || 'Not Available');
  });

  res.json(rows);
});

// GET /visits/:id — fetch single service visit with machine, warranty and complaint context
router.get('/visits/:id', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V') && !checkModulePermission(req.user, 'amc_management', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view service visits' });
  }
  const visit = db.prepare(`
    SELECT v.*,
           u.name as owner_name, u.business_mobile_number as owner_phone,
           COALESCE(l.name, c.name, 'Customer') as lead_name,
           COALESCE(l.phone, c.phone) as lead_phone,
           COALESCE(l.company, c.company) as lead_company,
           COALESCE(l.state, c.state) as lead_state,
           COALESCE(l.city, c.city) as lead_city,
           c.id as complaint_id, c.complaint as complaint_text, c.status as complaint_status,
           c.priority as complaint_priority,
           m.id as machine_id, m.model_name as machine_model,
           COALESCE(m.serial_number, c.machine_serial_number, '') as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    LEFT JOIN leads l ON l.id = v.lead_id
    LEFT JOIN amc a ON a.id = v.amc_id
    LEFT JOIN service_complaints c ON c.id = v.service_complaint_id
    LEFT JOIN machines m ON m.id = v.machine_id OR m.order_id = a.order_id OR m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE v.id = ?
  `).get(req.params.id);

  if (!visit) return res.status(404).json({ error: 'Service visit not found' });
  if (!visitVisible(visit, req.user)) return res.status(403).json({ error: 'This service visit is outside your access scope' });

  const now = Date.now();
  visit.warranty_status = visit.warranty_end_date
    ? (now <= visit.warranty_end_date ? 'Active' : 'Expired')
    : (visit.warranty_raw_status || 'Not Available');

  res.json(visit);
});

// Same upsert-by-(lead,type,open) helper the Salesperson Panel's disposition handler uses
// (routes/leads.js), just with a distinct task type so a lead's sales follow-up and a
// customer's service follow-up never collide into the same task row.
const SERVICE_FOLLOW_UP_TASK_TYPE = 'Service Follow-up';
const AMC_RENEWAL_TASK_TYPE = 'AMC Renewal';

router.post('/visits/:id/reschedule', (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'Not your service visit' });
  if (v.status === 'completed') return res.status(409).json({ error: 'Cannot reschedule a completed service visit' });

  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(v.amc_id);
  if (amc && (amc.status === 'expired' || amc.status === 'cancelled')) {
    return res.status(409).json({ error: `Cannot reschedule visit on an ${amc.status} AMC contract` });
  }

  const { new_date, reason } = req.body || {};
  if (!new_date) return res.status(400).json({ error: 'new_date is required' });
  // 20 Dec 2026 (audit F11): a real date, today or later (services/service-policy.js).
  try { const pol = require('../services/service-policy'); pol.visitDate(new_date, 'visit date', { ...pol.getRules(), visit_max_days_ahead: 1100 }); } catch (e) { return res.status(e.status || 400).json({ error: e.message, ...(e.extra || {}) }); }
  if (v.service_complaint_id) return res.status(409).json({ error: `This visit belongs to ticket ${v.service_complaint_id}. Change the date on the ticket.`, code: 'USE_TICKET' });
  const history = JSON.parse(v.history || '[]');
  history.push(v.scheduled_date);
  db.prepare('UPDATE service_visits SET scheduled_date = ?, status = ?, history = ? WHERE id = ?')
    .run(new_date, 'rescheduled', JSON.stringify(history), v.id);

  audit(req.user.id, 'service_visit_rescheduled', 'service_visit', v.id, {
    from_date: v.scheduled_date, to_date: new_date, reason: reason || null,
  });

  const newDateTs = new Date(new_date).getTime();
  if (v.owner_id && Number.isFinite(newDateTs)) {
    upsertFollowUpTask(v.lead_id, v.owner_id, newDateTs, `Service visit rescheduled (${v.item || v.id})`, SERVICE_FOLLOW_UP_TASK_TYPE);
  }
  res.json({ ok: true, scheduled_date: new_date, status: 'rescheduled' });
});

// Start visit / engineer check-in with one-time GPS snapshot coordinates
router.post('/visits/:id/start', (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'Not your service visit' });
  if (req.user.tier === 'sales_engineer' && !(v.visit_type === 'sales_field' && v.owner_id === req.user.id)) {
    return res.status(403).json({ error: 'Sales engineers cannot start service visits' });
  }

  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(v.amc_id);
  if (amc && (amc.status === 'expired' || amc.status === 'cancelled')) {
    return res.status(409).json({ error: `Cannot start visit on an ${amc.status} AMC contract` });
  }
  if (amc && !v.service_complaint_id) { // 21 Dec 2026: only when the Super Admin set unpaid AMC to hold visits (default off)
    const hold = require('../services/amc-payments').visitHold(amc.id);
    if (hold) return res.status(409).json({ error: hold, code: 'AMC_PAYMENT_HOLD' });
  }
  if (v.status === 'completed') {
    return res.status(409).json({ error: 'Visit is already completed' });
  }
  if (v.status === 'in_progress' && v.visit_started_at) {
    return res.json({ ok: true, already_started: true, status: 'in_progress', visit_started_at: v.visit_started_at });
  }

  const body = req.body || {};
  const gps_lat = body.gps_lat !== undefined ? body.gps_lat : body.lat;
  const gps_lng = body.gps_lng !== undefined ? body.gps_lng : body.lng;
  let lat = null, lng = null;
  if (gps_lat !== undefined && gps_lat !== null && gps_lat !== '') {
    lat = parseFloat(gps_lat);
    if (isNaN(lat) || lat < -90 || lat > 90) {
      return res.status(400).json({ error: 'gps_lat must be a valid latitude between -90 and 90' });
    }
  }
  if (gps_lng !== undefined && gps_lng !== null && gps_lng !== '') {
    lng = parseFloat(gps_lng);
    if (isNaN(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'gps_lng must be a valid longitude between -180 and 180' });
    }
  }

  const now = Date.now();
  db.prepare('UPDATE service_visits SET status = ?, visit_started_at = COALESCE(visit_started_at, ?), gps_lat = COALESCE(?, gps_lat), gps_lng = COALESCE(?, gps_lng), updated_at = ? WHERE id = ?')
    .run('in_progress', now, lat, lng, now, v.id);

  if (v.service_complaint_id) {
    db.prepare(`UPDATE service_complaints SET
      status = CASE WHEN status IN ('open', 'assigned', 'visit_scheduled') THEN 'in_progress' ELSE status END,
      visit_started_at = COALESCE(visit_started_at, ?),
      check_in_gps_lat = COALESCE(?, check_in_gps_lat),
      check_in_gps_lng = COALESCE(?, check_in_gps_lng),
      updated_at = ?
      WHERE id = ?`).run(now, lat, lng, now, v.service_complaint_id);
  }

  audit(req.user.id, 'service_visit_started', 'service_visit', v.id, {
    visit_started_at: now,
    gps_snapshot: lat != null && lng != null ? { lat, lng } : null,
  });

  res.json({
    ok: true,
    status: 'in_progress',
    visit_started_at: now,
    gps_snapshot: lat != null && lng != null ? { lat, lng } : null,
    visit: db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id),
  });
});

// Record service work details and diagnosis during the visit
router.post('/visits/:id/service-work', upload.single('photo'), (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(404).json({ error: 'Visit not found' });
  }
  if (!visitVisible(v, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Not your service visit' });
  }
  // 4 Dec 2026 (spec 2.11 s8 / 2.10): coordinators never write or edit the engineer's technical report.
  if (['amc_coordinator', 'support'].includes(req.user.tier)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Only the Service Engineer writes the service report', code: 'REPORT_EDIT_ENGINEER_ONLY' });
  }
  if (req.user.tier === 'sales_engineer') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Sales engineers cannot record service work' });
  }
  if (v.status === 'completed') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(409).json({ error: 'Cannot update service work for a completed visit' });
  }

  const { problem_cause, action_taken, service_work_notes, machine_condition, diagnosis_notes } = req.body || {};
  const photoPath = req.file ? req.file.filename : v.photo_path;
  const now = Date.now();

  db.prepare(`UPDATE service_visits SET
    problem_cause = COALESCE(?, problem_cause),
    action_taken = COALESCE(?, action_taken),
    service_work_notes = COALESCE(?, service_work_notes),
    machine_condition = COALESCE(?, machine_condition),
    diagnosis_notes = COALESCE(?, diagnosis_notes),
    photo_path = ?,
    check_out_at = ?
    WHERE id = ?`)
    .run(
      problem_cause || null,
      action_taken || null,
      service_work_notes || null,
      machine_condition || null,
      diagnosis_notes || null,
      photoPath,
      now,
      v.id
    );

  if (v.service_complaint_id) {
    db.prepare(`UPDATE service_complaints SET
      problem_cause = COALESCE(?, problem_cause),
      action_taken = COALESCE(?, action_taken),
      service_work_notes = COALESCE(?, service_work_notes),
      check_out_at = ?,
      updated_at = ?
      WHERE id = ?`).run(
      problem_cause || diagnosis_notes || null,
      action_taken || null,
      service_work_notes || null,
      now,
      now,
      v.service_complaint_id
    );
  }

  audit(req.user.id, 'service_visit_service_work_recorded', 'service_visit', v.id, {
    problem_cause: problem_cause || v.problem_cause || null,
    action_taken: action_taken || v.action_taken || null,
    service_work_notes: service_work_notes || v.service_work_notes || null,
    machine_condition: machine_condition || v.machine_condition || null,
    photo_uploaded: !!req.file,
    check_out_at: now,
  });

  res.json({
    ok: true,
    visit: db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id),
  });
});

// Ticket-style fields (priority/complaint) — set independently of reschedule/complete so
// opening or triaging a ticket doesn't require touching the schedule or closing it.
const VISIT_PRIORITIES = ['normal', 'high', 'urgent'];
router.patch('/visits/:id', (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'Not your service visit' });
  // Spec 2.11 / 2.10: the AMC Coordinator and Support never alter service history (a completed visit).
  if (v.status === 'completed' && ['amc_coordinator', 'support'].includes(req.user.tier)) {
    return res.status(403).json({ error: 'A completed visit is service history and cannot be changed', code: 'SERVICE_HISTORY_LOCKED' });
  }

  const { priority, complaint } = req.body;
  if (priority !== undefined && !VISIT_PRIORITIES.includes(priority)) {
    return res.status(400).json({ error: 'priority must be one of: ' + VISIT_PRIORITIES.join(', ') });
  }
  db.prepare('UPDATE service_visits SET priority = COALESCE(?, priority), complaint = COALESCE(?, complaint) WHERE id = ?')
    .run(priority || null, complaint !== undefined ? complaint : null, v.id);
  res.json(db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id));
});

// Manual reassignment (management tiers only) — mirrors leads' manual POST /:id/assign.
router.patch('/visits/:id/reassign', requireTier(...AMC_MGMT_TIERS, 'support'), (req, res) => {
  // 21 Dec 2026 (owner decision): the Service Manager assigns engineers, never a coordinator, whatever rights were given.
  if (['amc_coordinator', 'support'].includes(req.user.tier)) return res.status(403).json({ error: 'The Service Manager assigns the engineer', code: 'SERVICE_MANAGER_ASSIGNS', module: 'service_assignment' });
  if (!checkModulePermission(req.user, 'service_assignment', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to reassign service visits', module: 'service_assignment' });
  }
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'This service visit is outside your access scope' });
  const { owner_id } = req.body;
  // 21 Dec 2026 (decision C): reassignment is a person's decision with a written reason (kept in the audit and the history).
  // The first assignment of an unassigned visit (decision 2.11-1: the manager confirms the CRM's recommendation) needs none.
  const reason = String((req.body && req.body.reason) || '').trim();
  const firstAssignment = !v.owner_id;
  if (!firstAssignment && reason.length < 5) return res.status(400).json({ error: 'Write why the visit moves to another engineer (at least 5 characters)', code: 'REASON_REQUIRED' });
  const newOwner = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'staff' AND tier = 'service_engineer' AND is_active = 1").get(owner_id);
  if (!newOwner) return res.status(400).json({ error: 'owner_id must be an active Service Engineer' });
  // A non-super_admin management tier can only hand a visit to a Service Engineer inside their
  // own state — otherwise a State Head could route work to (or effectively expose it to) an
  // engineer outside their state.
  if (req.user.role !== 'admin' && req.user.access_scope !== 'all_india' && AMC_MGMT_TIERS.includes(req.user.tier) && req.user.state && newOwner.state !== req.user.state) {
    return res.status(400).json({ error: 'owner_id must be a Service Engineer within your own state' });
  }

  const previousOwnerId = v.owner_id;
  // No-op guard: "reassigning" to the visit's current owner isn't a real ownership change —
  // skip the update/notification/audit entirely rather than generating a redundant event, but
  // still return the current (successful) state so a caller doesn't have to special-case this.
  if (newOwner.id === previousOwnerId) return res.json(v);
  if (firstAssignment && v.amc_id && !v.service_complaint_id) {
    // The first assignment covers every open, still unassigned visit of the contract (as one engineer looked after it before).
    ensureOverdueCol();
    const open = db.prepare("SELECT id, recommended_engineer_id FROM service_visits WHERE amc_id = ? AND owner_id IS NULL AND service_complaint_id IS NULL AND COALESCE(status,'') NOT IN ('completed','cancelled')").all(v.amc_id);
    db.prepare("UPDATE service_visits SET owner_id = ? WHERE amc_id = ? AND owner_id IS NULL AND service_complaint_id IS NULL AND COALESCE(status,'') NOT IN ('completed','cancelled')").run(newOwner.id, v.amc_id);
    markAssigned(newOwner.id);
    recordAssignment(v.lead_id, null, newOwner.id, newOwner.state, 'service_visit_assign', 'manual', req.user.id);
    notifyServiceVisitOwner(v, newOwner.id, false);
    const rec = open.length ? open[0].recommended_engineer_id : null;
    audit(req.user.id, 'service_visit_assigned', 'service_visit', v.id, { amc_id: v.amc_id, new_owner_id: newOwner.id, visits: open.map((x) => x.id), recommended_engineer_id: rec || null, followed_recommendation: rec ? Number(rec) === Number(newOwner.id) : null, reason: reason || null });
    return res.json({ ...db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id), assigned_visits: open.length });
  }
  db.prepare('UPDATE service_visits SET owner_id = ? WHERE id = ?').run(newOwner.id, v.id);
  markAssigned(newOwner.id);
  recordAssignment(v.lead_id, previousOwnerId, newOwner.id, newOwner.state, 'service_visit_reassign', 'manual', req.user.id);
  notifyServiceVisitOwner(v, newOwner.id, true);
  audit(req.user.id, 'service_visit_reassigned', 'service_visit', v.id, { previous_owner_id: previousOwnerId, new_owner_id: newOwner.id, reason, overdue_since: v.scheduled_date < new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10) ? v.scheduled_date : null });
  res.json(db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id));
});

// Resolving a visit is "Diagnose & Update" + "Visit Customer (GPS Tracking)" + "Upload
// Images/Notes" + "Resolve & Close Ticket" from the Service panel, captured as one action —
// diagnosis notes and a proof-of-service photo are optional so a quick close still works, but
// GPS is captured silently client-side the same way Attendance check-in does.
router.patch('/visits/:id/complete', upload.single('photo'), (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(404).json({ error: 'Visit not found' });
  }
  if (!visitVisible(v, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Not your service visit' });
  }
  if (req.user.tier === 'sales_engineer' && !(v.visit_type === 'sales_field' && v.owner_id === req.user.id)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Sales engineers cannot complete service visits' });
  }
  // 4 Dec 2026 (spec 2.11 s8): the AMC Coordinator does not approve technical completion of a maintenance visit.
  if (req.user.tier === 'amc_coordinator' && Number(v.owner_id) !== Number(req.user.id)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'The Service Engineer completes the visit; the coordinator can request an update', code: 'VISIT_COMPLETION_ENGINEER_ONLY' });
  }
  if (v.status === 'completed') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.json({ ok: true, already_completed: true, status: 'completed' });
  }
  { // 21 Dec 2026 (2.09): a maintenance checklist set by the Super Admin is filled in before the visit is completed.
    const block = require('../services/service-engineer-ext').checklistBlock(v);
    if (block) { if (req.file) fs.unlink(req.file.path, () => {}); return res.status(409).json({ error: block, code: 'PM_CHECKLIST_REQUIRED' }); }
  }

  const body = req.body || {};
  const { diagnosis_notes, problem_cause, action_taken, service_work_notes, summary_notes, notes, machine_condition, signature_data } = body;
  const gps_lat = body.gps_lat !== undefined ? body.gps_lat : body.lat;
  const gps_lng = body.gps_lng !== undefined ? body.gps_lng : body.lng;
  let lat = null, lng = null;
  if (gps_lat !== undefined && gps_lat !== null && gps_lat !== '') {
    lat = parseFloat(gps_lat);
    if (isNaN(lat) || lat < -90 || lat > 90) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'gps_lat must be between -90 and 90' });
    }
  }
  if (gps_lng !== undefined && gps_lng !== null && gps_lng !== '') {
    lng = parseFloat(gps_lng);
    if (isNaN(lng) || lng < -180 || lng > 180) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'gps_lng must be between -180 and 180' });
    }
  }

  const now = Date.now();
  const photoPath = req.file ? req.file.filename : v.photo_path;

  let signaturePath = v.customer_signature_path || null;
  if (signature_data) {
    const sigResult = saveBase64Signature(signature_data, v.service_complaint_id || v.id);
    if (sigResult) {
      signaturePath = typeof sigResult === 'string' ? sigResult : (sigResult.filename || null);
    }
  }

  const finalSummary = summary_notes || service_work_notes || diagnosis_notes || notes || action_taken || null;

  db.prepare(`UPDATE service_visits SET
    status = 'completed',
    diagnosis_notes = COALESCE(?, diagnosis_notes),
    problem_cause = COALESCE(?, problem_cause),
    action_taken = COALESCE(?, action_taken),
    service_work_notes = COALESCE(?, service_work_notes),
    summary_notes = COALESCE(?, summary_notes),
    machine_condition = COALESCE(?, machine_condition),
    photo_path = ?,
    gps_lat = COALESCE(?, gps_lat),
    gps_lng = COALESCE(?, gps_lng),
    check_out_lat = COALESCE(?, check_out_lat),
    check_out_lng = COALESCE(?, check_out_lng),
    customer_signature_path = COALESCE(?, customer_signature_path),
    check_out_at = COALESCE(check_out_at, ?),
    updated_at = ?
    WHERE id = ?`)
    .run(
      diagnosis_notes || notes || null,
      problem_cause || null,
      action_taken || null,
      service_work_notes || finalSummary,
      finalSummary,
      machine_condition || null,
      photoPath,
      lat,
      lng,
      lat,
      lng,
      signaturePath,
      now,
      now,
      v.id
    );

  if (v.service_complaint_id) {
    const resolutionNotes = service_work_notes || action_taken || diagnosis_notes || 'Resolved via service visit completion';
    db.prepare(`UPDATE service_complaints SET
      status = 'resolved',
      resolved_at = ?,
      resolution_notes = COALESCE(?, resolution_notes),
      customer_signature_path = COALESCE(?, customer_signature_path),
      problem_cause = COALESCE(?, problem_cause),
      action_taken = COALESCE(?, action_taken),
      service_work_notes = COALESCE(?, service_work_notes),
      check_out_at = ?,
      updated_at = ?
      WHERE id = ?`).run(
      now,
      resolutionNotes,
      signaturePath,
      problem_cause || diagnosis_notes || null,
      action_taken || null,
      service_work_notes || null,
      now,
      now,
      v.service_complaint_id
    );

    const updatedComplaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(v.service_complaint_id);
    if (updatedComplaint) {
      notifyServiceComplaintResolved(updatedComplaint, req.user.id);
    }
  }

  audit(req.user.id, 'service_visit_completed', 'service_visit', v.id, {
    check_out_at: now,
    customer_signature: !!signaturePath,
    service_complaint_id: v.service_complaint_id || null,
    gps_snapshot: lat != null && lng != null ? { lat, lng } : (v.gps_lat != null && v.gps_lng != null ? { lat: v.gps_lat, lng: v.gps_lng } : null),
  });

  requestFeedback('service_completed', 'service_visit', v.id, v.lead_id);
  if (v.owner_id) awardPoints(v.owner_id, getPointValue('service_completed'), 'service_completed', 'service_visit', v.id);
  res.json({ ok: true, status: 'completed', check_out_at: now, customer_signature_path: signaturePath });
});

// GET /api/amc/visits/:id/photo — proof-of-service photo attached when resolving a visit.
router.get('/visits/:id/photo', (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v || !v.photo_path) return res.status(404).end();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(v.lead_id);
  const visible = visitVisible(v, req.user) || (lead && visibleLeadsFilter([lead], req.user).length > 0);
  if (!visible) return res.status(404).end();
  res.sendFile(uploadPaths.readPath('service-visits', v.id, v.photo_path));
});

// GET /api/amc/visits/:id/signature — customer confirmation signature
router.get('/visits/:id/signature', (req, res) => {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'This service visit is outside your access scope' });

  let sigPath = v.customer_signature_path;
  if (!sigPath && v.service_complaint_id) {
    const c = db.prepare('SELECT customer_signature_path FROM service_complaints WHERE id = ?').get(v.service_complaint_id);
    sigPath = c ? c.customer_signature_path : null;
  }
  if (!sigPath) return res.status(404).json({ error: 'Signature not found' });
  const fullPath = getSignatureFilePath(sigPath);
  if (!fullPath || !fs.existsSync(fullPath)) return res.status(404).json({ error: 'Signature file missing' });
  res.sendFile(fullPath);
});

// GET /api/amc/:id/visits — service visits for one AMC contract, gated by the same
// amcVisible/visitVisible state boundary as everything else in this file (previously the same
// broken `role==='staff'` check as GET /visits, plus no visibility check on the AMC itself).
router.get('/:id/visits', (req, res) => {
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  let rows = db.prepare(`
    SELECT v.*, u.name as owner_name, u.business_mobile_number as owner_phone FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    WHERE v.amc_id = ? ORDER BY v.scheduled_date ASC
  `).all(req.params.id);
  if (req.user.role !== 'admin' && !AMC_MGMT_TIERS.includes(req.user.tier) && req.user.tier !== 'support') {
    // Same lead-owner carve-out as GET /visits and the photo endpoint above: a salesperson
    // whose own customer this AMC belongs to sees the full schedule (read-only), not just visits
    // they personally own (they never own a visit — that's always the routed Service Engineer).
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id);
    const isLeadOwner = lead && visibleLeadsFilter([lead], req.user).length > 0;
    if (!isLeadOwner) rows = rows.filter((v) => v.owner_id === req.user.id);
  }
  res.json(rows);
});

// GET /api/amc/:id/history — full contract history: this term's renewal reminders + visit
// activity, PLUS the renewal chain (the contract it renewed from, and whatever renewed it) so
// "AMC history after renewal" stays queryable from any term, not just the newest one. Was
// previously unscoped — any authenticated staff member could pull any AMC's history by
// guessing an id; now gated the same way every other AMC endpoint already is.
router.get('/:id/history', (req, res) => {
  if (!checkModulePermission(req.user, 'amc_management', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view AMC history' });
  }
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });

  const reminders = db.prepare('SELECT * FROM amc_renewal_reminders WHERE amc_id = ? ORDER BY created_at ASC').all(req.params.id)
    .map((r) => ({ kind: 'renewal_reminder', created_at: r.created_at, reminder_type: r.reminder_type }));

  const visits = db.prepare(`
    SELECT v.*, u.name as owner_name FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    WHERE v.amc_id = ? ORDER BY v.scheduled_date ASC
  `).all(req.params.id);

  const visitEvents = visits.flatMap((v) => {
    const events = [];
    const historyArr = JSON.parse(v.history || '[]');
    historyArr.forEach((prev) => {
      const fromDate = typeof prev === 'object' ? prev.from_date : prev;
      const toDate = typeof prev === 'object' ? prev.to_date : v.scheduled_date;
      events.push({ kind: 'visit_rescheduled', created_at: typeof prev === 'object' && prev.rescheduled_at ? prev.rescheduled_at : null, visit_id: v.id, from_date: fromDate, to_date: toDate, reason: typeof prev === 'object' ? prev.reason : null });
    });
    if (v.visit_started_at) {
      events.push({ kind: 'visit_started', created_at: v.visit_started_at, visit_id: v.id, gps_lat: v.gps_lat, gps_lng: v.gps_lng });
    }
    if (v.status === 'completed') {
      events.push({ kind: 'visit_completed', created_at: v.check_out_at || null, visit_id: v.id, scheduled_date: v.scheduled_date });
    }
    return events;
  });

  const spares = db.prepare(`
    SELECT r.*, p.name as part_name, p.sku, p.unit FROM spare_part_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    WHERE r.service_visit_id IN (SELECT id FROM service_visits WHERE amc_id = ?)
    ORDER BY r.created_at ASC
  `).all(req.params.id);

  const feedback = db.prepare(`
    SELECT * FROM feedback_requests
    WHERE entity_type = 'service_visit' AND entity_id IN (SELECT id FROM service_visits WHERE amc_id = ?)
    ORDER BY requested_at ASC
  `).all(req.params.id);

  const audits = db.prepare(`
    SELECT a.*, u.name as user_name FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE (a.entity_type = 'amc' AND a.entity_id = ?)
       OR (a.entity_type = 'service_visit' AND a.entity_id IN (SELECT id FROM service_visits WHERE amc_id = ?))
    ORDER BY a.created_at ASC
  `).all(req.params.id, req.params.id);

  const renewedFrom = amc.renewed_from_id ? db.prepare('SELECT * FROM amc WHERE id = ?').get(amc.renewed_from_id) : null;
  const renewedInto = db.prepare('SELECT * FROM amc WHERE renewed_from_id = ?').get(amc.id) || null;
  const documents = db.prepare('SELECT * FROM amc_files WHERE amc_id = ? ORDER BY created_at DESC').all(req.params.id);

  const timeline = [...reminders, ...visitEvents].sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  res.json({ amc, visits, spares, feedback, audits, timeline, renewed_from: renewedFrom, renewed_into: renewedInto, documents });
});

// -- AMC contract documents (optional/supplementary) — same multer pattern as
// order_approval_files/quotation_files/technical_data_files, keyed by amc_id.
router.get('/:id/files', (req, res) => {
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  res.json(db.prepare('SELECT * FROM amc_files WHERE amc_id = ? ORDER BY created_at DESC').all(req.params.id));
});

router.post('/:id/files', (req, res, next) => {
  if (req.user.tier === 'sales_engineer') {
    return res.status(403).json({ error: 'Sales Engineer AMC access is read-only' });
  }
  next();
}, amcUpload.single('file'), (req, res) => {
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) {
    // multer's destination hook creates uploads/amc/<id>/ before this handler ever runs, keyed
    // on the raw (unvalidated) :id param — for an id that matches no real AMC, that directory
    // doesn't correspond to anything and would otherwise be left behind as an orphan even though
    // the file itself was already being cleaned up here.
    if (req.file) fs.unlink(req.file.path, () => fs.rmdir(path.dirname(req.file.path), () => {}));
    return res.status(404).json({ error: 'AMC not found' });
  }
  if (!amcVisible(amc, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'This AMC is outside your access scope' });
  }
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const row = {
    amc_id: req.params.id, original_name: req.file.originalname,
    file_path: req.file.filename, uploaded_by: req.user.id, created_at: Date.now(),
  };
  const info = db.prepare(`INSERT INTO amc_files (amc_id, original_name, file_path, uploaded_by, created_at)
    VALUES (@amc_id,@original_name,@file_path,@uploaded_by,@created_at)`).run(row);
  res.status(201).json({ ...row, id: info.lastInsertRowid });
});

router.get('/:id/files/:fileId/download', (req, res) => {
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc || !amcVisible(amc, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM amc_files WHERE id = ? AND amc_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  res.download(uploadPaths.readPath('amc', row.amc_id, row.file_path), row.original_name);
});

router.delete('/:id/files/:fileId', (req, res) => {
  if (req.user.tier === 'sales_engineer') {
    return res.status(403).json({ error: 'Sales Engineer AMC access is read-only' });
  }
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id);
  if (!scopedManagement(req.user, lead) && !(lead && lead.owner_id === req.user.id)) {
    return res.status(403).json({ error: 'Only this AMC\'s own salesperson or a management tier may delete a document' });
  }
  const row = db.prepare('SELECT * FROM amc_files WHERE id = ? AND amc_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  fs.unlink(uploadPaths.readPath('amc', row.amc_id, row.file_path), () => {});
  db.prepare('DELETE FROM amc_files WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

// GET /api/amc/expiring?days=30 — AMC contracts with days-to-expiry + alert level, closest expiry first.
// Found in the P1 audit: unlike every sibling AMC endpoint in this file (all gated by
// visibleLeadsFilter/amcVisible), this one had no visibility filter at all — any authenticated
// user, including a self_leads_only Sales/Service Engineer, could see every AMC contract in the
// company. Scoped the same way GET / already is.
router.get('/expiring', (req, res) => {
  const now = Date.now();
  const windowDays = req.query.days ? parseInt(req.query.days) : null;
  const visibleLeadIds = new Set(require('./leads').readVisibleLeads(req.user, 'rowid').map((l) => l.id));
  let rows = db.prepare(`
    SELECT a.*, l.name as lead_name FROM amc a
    LEFT JOIN leads l ON l.id = a.lead_id
    ORDER BY a.expiry_date ASC
  `).all().filter((a) => visibleLeadIds.has(a.lead_id)).map((a) => {
    const daysToExpiry = Math.ceil((a.expiry_date - now) / 86400000);
    const alertLevel = daysToExpiry < 0 ? 'expired' : daysToExpiry <= 7 ? 'expiring_soon' : daysToExpiry <= 30 ? 'renew_soon' : 'ok';
    return { ...a, days_to_expiry: daysToExpiry, alert_level: alertLevel };
  });
  if (windowDays != null) rows = rows.filter((a) => a.days_to_expiry <= windowDays);
  res.json(rows);
});

// Renewal reminder thresholds, checked furthest-out first so an AMC logs at most one reminder per bucket.
//
// Aligned to the same 30/15/7/3/1-day schedule as notifications.js's REMINDER_SCHEDULE.amc_renewal
// (the real bell notification a salesperson receives), so this history-log sweep has a matching
// entry for every threshold the salesperson was actually alerted at. `expired` is an extra terminal
// bucket beyond the 1-day rung, kept for a readable history timeline (a contract overdue by weeks
// still just reads "expired", not "1_day").
const RENEWAL_THRESHOLDS = [
  { type: '30_day', maxDays: 30, minDays: 15 },
  { type: '15_day', maxDays: 15, minDays: 7 },
  { type: '7_day', maxDays: 7, minDays: 3 },
  { type: '3_day', maxDays: 3, minDays: 1 },
  { type: '1_day', maxDays: 1, minDays: 0 },
  { type: 'expired', maxDays: 0, minDays: -Infinity },
];

// Finds AMC contracts crossing a renewal threshold (30/15/7/3/1-day / expired) and logs a reminder
// once per threshold per contract, so repeated sweep ticks don't re-announce the same one. Called on a timer from server.js.
function runRenewalReminderSweep() {
  const now = Date.now();
  // lead_owner_id added: the sales rep who owns the underlying lead is who needs to work the
  // renewal — was previously not selected here, so there was no one to notify or task.
  const amcs = db.prepare(`
    SELECT a.*, l.name as lead_name, l.owner_id as lead_owner_id FROM amc a
    LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status = ?
  `).all('active');
  let logged = 0;

  amcs.forEach((amc) => {
    const daysToExpiry = Math.ceil((amc.expiry_date - now) / 86400000);
    const threshold = RENEWAL_THRESHOLDS.find((t) => daysToExpiry <= t.maxDays && daysToExpiry > t.minDays);
    if (!threshold) return;

    const already = db.prepare('SELECT 1 FROM amc_renewal_reminders WHERE amc_id = ? AND reminder_type = ?')
      .get(amc.id, threshold.type);
    if (already) return;

    db.prepare('INSERT INTO amc_renewal_reminders (amc_id, reminder_type, created_at) VALUES (?,?,?)')
      .run(amc.id, threshold.type, now);
    audit(null, 'amc_renewal_reminder', 'amc', amc.id, { reminder_type: threshold.type, days_to_expiry: daysToExpiry });
    console.log(`[AMC RENEWAL] ${amc.id} (${amc.lead_name || amc.lead_id}, ${amc.item || 'item n/a'}) — ${threshold.type} reminder, expires ${new Date(amc.expiry_date).toISOString().slice(0, 10)}.`);

    // Previously this sweep only logged — the owning rep had no notification and no queue
    // item, so a renewal could cross every threshold silently until the contract actually
    // expired. Now it both bells (notifyAmcRenewalDue) and queues a same-day task, reusing
    // the exact upsertFollowUpTask mechanism service-visit reminders already use, so it shows
    // up in GET /api/leads/my-work (followups_due_today) same as any other reminder.
    // 19 Dec 2026 (owner decision, AMC option B): the Sales Engineer is told once, at 30 days (and at expiry).
    if (amc.lead_owner_id && threshold.type === '30_day') {
      notifyAmcRenewalDue(amc, amc.lead_owner_id, threshold.type);
      upsertFollowUpTask(
        amc.lead_id, amc.lead_owner_id, now,
        `AMC renewal due (${threshold.type.replace('_', ' ')}) — ${amc.item || amc.id}, expires ${new Date(amc.expiry_date).toISOString().slice(0, 10)}`,
        AMC_RENEWAL_TASK_TYPE
      );
    }
    logged++;
  });
  territoryRenewalNotices(now);
  return logged;
}

/**
 * 19 Dec 2026 (owner decision, AMC option B: role- and territory-based, no notices to everyone). Renewal notices go to
 * the AMC Coordinator(s) of the customer's state on the renewal days the Super Admin sets (Service rules
 * amc_reminder_days, the same days as the AMC desk); without a coordinator in that state, to the Super Admin. One notice
 * per contract, day and person; nothing once the contract is renewed or closed (only active contracts are read).
 */
function territoryRenewalNotices(now = Date.now()) {
  let days = [60, 30, 7];
  try { const r = require('../services/service-ops-core').getRules(); if (Array.isArray(r.amc_reminder_days) && r.amc_reminder_days.length) days = r.amc_reminder_days.map(Number).filter((n) => n > 0); } catch (_) { /* defaults */ }
  days = [...new Set(days)].sort((a, b) => a - b);
  const { insertNotification } = require('./notifications');
  let sent = 0;
  db.prepare("SELECT a.*, l.state AS lead_state, l.company AS lead_company, l.name AS lead_name FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status = 'active'").all().forEach((amc) => {
    const left = Math.ceil((amc.expiry_date - now) / 86400000);
    if (left <= 0) return;
    const stage = days.find((d) => left <= d); if (!stage) return;
    for (const uid of territoryCoordinators(amc.lead_state)) {
      try {
        if (insertNotification('amc_renewal', 0, { entity_id: `${amc.id}:coord:${stage}:${uid}`, lead_id: amc.lead_id || null, user_id: uid, due_at: amc.expiry_date || null,
          title: `AMC renewal due in ${left} day${left === 1 ? '' : 's'}: ${amc.id}`,
          message: `${amc.lead_company || amc.lead_name || ''}${amc.item ? ` · ${amc.item}` : ''} · expires ${new Date(amc.expiry_date).toISOString().slice(0, 10)}. Follow up the renewal on the AMC desk.` })) sent += 1;
      } catch (_) { /* a notice never blocks the sweep */ }
    }
  });
  return sent;
}
/** AMC Coordinators of the state; without one, the Super Admin(s) - never every coordinator of the company. */
function territoryCoordinators(state) {
  const here = db.prepare("SELECT id, state FROM users WHERE tier = 'amc_coordinator' AND is_active = 1").all()
    .filter((u) => String(u.state || '').toLowerCase() === String(state || '').toLowerCase()).map((u) => u.id);
  return here.length ? here : db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
}

// Sweeps active AMCs that have reached/passed their expiry_date and marks them expired.
// Idempotent: contracts already marked expired, renewed, or cancelled are never re-processed.
function runAmcExpirySweep() {
  const now = Date.now();
  const expired = db.prepare(`
    SELECT a.*, l.owner_id as lead_owner_id, l.name as lead_name FROM amc a
    LEFT JOIN leads l ON l.id = a.lead_id
    WHERE a.status = 'active' AND a.expiry_date <= ?
  `).all(now);

  let updated = 0;
  expired.forEach((amc) => {
    db.prepare("UPDATE amc SET status = 'expired' WHERE id = ?").run(amc.id);
    audit(null, 'amc_expired', 'amc', amc.id, { expiry_date: amc.expiry_date });
    if (amc.lead_owner_id) {
      notifyAmcExpired(amc, amc.lead_owner_id);
    }
    // 19 Dec 2026 (AMC option B): expired without renewal - the state's AMC Coordinator and, as the escalation, the
    // Service Manager of that state (no one outside the territory).
    try {
      const st = (db.prepare('SELECT state FROM leads WHERE id = ?').get(amc.lead_id) || {}).state || '';
      const sms = db.prepare("SELECT id, state FROM users WHERE tier = 'service_manager' AND is_active = 1").all()
        .filter((u) => String(u.state || '').toLowerCase() === String(st).toLowerCase()).map((u) => u.id);
      [...new Set([...territoryCoordinators(st), ...sms])].filter((uid) => Number(uid) !== Number(amc.lead_owner_id)).forEach((uid) => require('./notifications').insertNotification('amc_expired', 0, {
        entity_id: `${amc.id}:expired:${uid}`, lead_id: amc.lead_id || null, user_id: uid, due_at: amc.expiry_date || null,
        title: `AMC expired without renewal: ${amc.id}`, message: `AMC ${amc.id} expired on ${new Date(amc.expiry_date).toISOString().slice(0, 10)} and has not been renewed.` }));
    } catch (_) { /* a notice never blocks the sweep */ }
    console.log(`[AMC EXPIRY] AMC ${amc.id} marked expired (expired on ${new Date(amc.expiry_date).toISOString().slice(0, 10)}).`);
    updated++;
  });

  return updated;
}

// Overdue AMC maintenance visits: reminders and escalation only (owner decision C, 21 Dec 2026). Until then an overdue
// visit was handed to another engineer automatically; now the engineer is never changed by the CRM. A visit whose date has
// passed without completion reminds, once per step and per scheduled date:
//   step 1 (from the first day overdue): the engineer who owns it and the AMC Coordinator(s) of the customer's state;
//   step 2 (after visit_overdue_manager_days): the Service Manager(s) of that state, who may reassign it by hand;
//   step 3 (after visit_overdue_top_days): the State Head of that state and the Super Admin.
// A rescheduled visit (new date) starts again. Visits of a service ticket follow the 2.10 rules and are skipped here.
// Called on a timer from server.js and from IT > Automation (services/maintenance.js 'visit_overdue').
function visitOverdueSteps() {
  let r = {};
  try { r = require('../services/amc-coordinator-ext').getRules(); } catch (_) { r = {}; }
  const mgr = Number.isFinite(Number(r.visit_overdue_manager_days)) ? Number(r.visit_overdue_manager_days) : 1;
  const top = Number.isFinite(Number(r.visit_overdue_top_days)) ? Number(r.visit_overdue_top_days) : 3;
  return { mgr, top: Math.max(top, mgr) };
}
function runVisitOverdueSweep(now = Date.now()) {
  ensureOverdueCol();
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10); // India date
  const overdue = db.prepare(`
    SELECT v.*, l.state as lead_state, l.name as lead_name, l.company as lead_company FROM service_visits v
    LEFT JOIN leads l ON l.id = v.lead_id
    WHERE v.status NOT IN ('completed','cancelled') AND v.scheduled_date < ?
      AND v.service_complaint_id IS NULL -- the visit of a ticket only reminds and escalates (owner decision 20 Dec 2026)
  `).all(today);
  const { mgr, top } = visitOverdueSteps();
  const { insertNotification } = require('./notifications');
  const active = (sql, ...a) => db.prepare(sql).all(...a).map((u) => u.id);
  const sameState = (rows, st) => rows.filter((u) => String(u.state || '').toLowerCase() === String(st || '').toLowerCase()).map((u) => u.id);
  const managers = (st) => sameState(db.prepare("SELECT id, state FROM users WHERE tier = 'service_manager' AND is_active = 1").all(), st);
  const heads = (st) => sameState(db.prepare("SELECT id, state FROM users WHERE tier = 'state_head' AND is_active = 1").all(), st);
  const admins = () => active("SELECT id FROM users WHERE (tier = 'super_admin' OR role = 'admin') AND is_active = 1");
  let sent = 0;
  overdue.forEach((v) => {
    const days = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${v.scheduled_date}T00:00:00Z`)) / 86400000));
    const who = v.lead_company || v.lead_name || 'the customer';
    const steps = [[1, [v.owner_id, ...territoryCoordinators(v.lead_state)], `Maintenance visit ${v.id} is overdue`,
      `The AMC maintenance visit for ${who} was due on ${v.scheduled_date} and is not done yet. Please complete it or agree a new date with the customer.`]];
    if (days >= mgr) {
      const m = managers(v.lead_state);
      steps.push([2, m.length ? m : admins(), `Overdue maintenance visit ${v.id}: please decide`,
        `The AMC maintenance visit for ${who} is ${days} day(s) overdue (due ${v.scheduled_date}). The engineer is not changed automatically; reassign it by hand if needed.`]);
    }
    if (days >= top) steps.push([3, [...heads(v.lead_state), ...admins()], `Escalation: maintenance visit ${v.id} still overdue`,
      `The AMC maintenance visit for ${who} is ${days} day(s) overdue (due ${v.scheduled_date}) and has not been done or rescheduled.`]);
    steps.forEach(([step, ids, title, message]) => {
      [...new Set(ids.filter(Boolean).map(Number))].forEach((uid) => {
        if (insertNotification('service_visit_overdue_escalation', 0, { entity_id: `${v.id}:overdue${step}:${v.scheduled_date}:${uid}`, lead_id: v.lead_id || null, user_id: uid, title, message })) sent++;
      });
    });
    const stepNow = steps.length;
    const key = `${v.scheduled_date}:${stepNow}`;
    if (v.overdue_step_key !== key) {
      db.prepare('UPDATE service_visits SET overdue_step_key = ? WHERE id = ?').run(key, v.id);
      audit(null, 'service_visit_overdue_reminded', 'service_visit', v.id, { scheduled_date: v.scheduled_date, days_overdue: days, step: stepNow, owner_id: v.owner_id || null });
    }
  });
  // 21 Dec 2026 (decision 2.11-1): a maintenance visit due within 7 days that still has no engineer reminds the state's
  // Service Manager once (the CRM recommends; only the manager assigns).
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
  db.prepare(`SELECT v.id, v.lead_id, v.scheduled_date, v.recommended_engineer_id, l.state, l.company, l.name FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id
    WHERE v.owner_id IS NULL AND v.amc_id IS NOT NULL AND v.service_complaint_id IS NULL AND COALESCE(v.status,'') NOT IN ('completed','cancelled') AND v.scheduled_date >= ? AND v.scheduled_date <= ?`).all(today, soon)
    .forEach((v) => {
      const m = managers(v.state); const rec = v.recommended_engineer_id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(v.recommended_engineer_id) || {}).name : null;
      [...new Set((m.length ? m : admins()).map(Number))].forEach((uid) => {
        if (insertNotification('service_visit_overdue_escalation', 0, { entity_id: `${v.id}:unassigned:${v.scheduled_date}:${uid}`, lead_id: v.lead_id || null, user_id: uid, title: `No engineer yet for maintenance visit ${v.id}`,
          message: `The AMC maintenance visit for ${v.company || v.name || 'the customer'} on ${v.scheduled_date} has no engineer.${rec ? ` The CRM recommends ${rec}.` : ''} Assign it on the AMC Desk.` })) sent++;
      });
    });
  return sent;
}
let overdueColReady = false;
function ensureOverdueCol() {
  if (overdueColReady) return;
  const cols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
  if (!cols.includes('overdue_step_key')) db.exec('ALTER TABLE service_visits ADD COLUMN overdue_step_key TEXT');
  if (!cols.includes('recommended_engineer_id')) db.exec('ALTER TABLE service_visits ADD COLUMN recommended_engineer_id INTEGER');
  overdueColReady = true;
}

// POST /api/amc/renewal-sweep — Super Admin manual sweep trigger
router.post('/renewal-sweep', requireTier('super_admin'), (req, res) => {
  runRenewalReminderSweep();
  runAmcExpirySweep();
  res.json({ success: true, message: 'AMC renewal reminder and expiry sweeps executed successfully' });
});


// ---- AMC requests from the salesman (1 Dec 2026, owner: "he must be able to add new requests and they should be assigned
// to the AMC panel of that state"). A Sales Engineer asks for an AMC on a machine he sold; the request goes to the AMC
// Desk's "New AMC requests" (services/service-desk.js) and rings the AMC Coordinator(s) of the customer's state (every
// coordinator when that state has none). The coordinator creates the contract from it (same rules as POST /api/amc) or
// declines it; the salesman is told either way.
let amcReqReady = false;
function ensureAmcRequests() {
  if (amcReqReady) return;
  db.exec(`CREATE TABLE IF NOT EXISTS amc_requests (id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, order_id TEXT, machine TEXT, coverage TEXT, visits_per_year INTEGER,
    duration_months INTEGER, amc_value REAL, notes TEXT, state TEXT, requested_by INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', amc_id TEXT,
    decided_by INTEGER, decided_at INTEGER, decision_note TEXT, created_at INTEGER NOT NULL)`);
  amcReqReady = true;
}
function ringUsers(type, entityId, leadId, ids, title, message) {
  try { const { insertNotification } = require('./notifications'); const at = Date.now();
    [...new Set(ids)].forEach((uid) => insertNotification(type, 0, { entity_id: `${entityId}:${uid}:${at}`, lead_id: leadId, user_id: uid, title, message })); } catch (_) { /* best-effort */ }
}
function coordinatorsFor(state) {
  const all = db.prepare("SELECT id, state FROM users WHERE tier = 'amc_coordinator' AND is_active = 1").all();
  const here = all.filter((u) => String(u.state || '').toLowerCase() === String(state || '').toLowerCase());
  // 19 Dec 2026 (AMC option B): without a coordinator in the state the Super Admin is told, not every coordinator.
  return here.length ? here.map((u) => u.id) : territoryCoordinators(state);
}
// 12 Dec 2026 (dealer AMC enquiries): the body of POST /requests is a function so the Dealer portal raises exactly the same
// request (same table, same AMC Desk queue, same coordinator notice). The dealer portal checks the dealer's own scope first
// and passes { scopeChecked: true, via: 'dealer', dealerName } because a dealer login is not in visibleLeadsFilter; it never sets a value.
function createAmcRequestRecord(user, b = {}, opts = {}) {
  ensureAmcRequests();
  const order = b.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(String(b.order_id)) : null;
  if (!order) return { status: 400, body: { error: 'Choose the customer / machine (order)' } };
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  if (!lead || (!opts.scopeChecked && visibleLeadsFilter([lead], user).length === 0)) return { status: 403, body: { error: 'This customer is outside your access scope' } };
  const open = db.prepare("SELECT id FROM amc_requests WHERE order_id = ? AND status = 'pending'").get(order.id);
  if (open) return { status: 409, body: { error: `An AMC request for this machine is already with the AMC desk (${open.id})`, code: 'AMC_REQUEST_OPEN', open_id: open.id } };
  const id = db.nextSequentialId('amc_requests', 'AMR-');
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const row = { id, lead_id: lead.id, order_id: order.id, machine: String(b.machine || order.item || '').slice(0, 120), coverage: AMC_COVERAGE[b.coverage] ? b.coverage : 'non_comprehensive',
    visits_per_year: num(b.visits_per_year, 1, 12) || 4, duration_months: num(b.duration_months, 6, 60) || 12, amc_value: opts.via === 'dealer' ? null : num(b.amc_value, 0, 1e9), notes: String(b.notes || '').trim().slice(0, 500) || null,
    state: lead.state || null, requested_by: user.id, created_at: Date.now() };
  db.prepare(`INSERT INTO amc_requests (id, lead_id, order_id, machine, coverage, visits_per_year, duration_months, amc_value, notes, state, requested_by, created_at)
    VALUES (@id,@lead_id,@order_id,@machine,@coverage,@visits_per_year,@duration_months,@amc_value,@notes,@state,@requested_by,@created_at)`).run(row);
  audit(user.id, 'amc_request_created', 'amc_request', id, { order_id: order.id, state: row.state, via: opts.via || 'staff' });
  const to = coordinatorsFor(lead.state);
  const from = opts.via === 'dealer' ? `dealer ${opts.dealerName || ''}`.trim() : (user.name || 'a salesman');
  ringUsers('amc_request_new', id, lead.id, to, `New AMC request ${id}: ${lead.company || lead.name}`, `${row.machine || 'Machine'} · ${lead.city || lead.state || ''} · from ${from}`);
  return { status: 201, body: { ...row, sent_to: to.length } };
}
router.post('/requests', (req, res) => {
  const out = createAmcRequestRecord(req.user, req.body || {});
  res.status(out.status).json(out.body);
});
router.get('/requests/mine', (req, res) => {
  ensureAmcRequests();
  const rows = db.prepare(`SELECT r.*, l.name AS customer, l.company, u.name AS decided_by_name FROM amc_requests r JOIN leads l ON l.id = r.lead_id LEFT JOIN users u ON u.id = r.decided_by
    WHERE r.requested_by = ? ORDER BY r.created_at DESC LIMIT 100`).all(req.user.id);
  res.json({ requests: rows });
});
// 21 Dec 2026 (owner decision D8): an AMC becomes active only after (1) the AMC desk prepares the contract, (2) an authorised
// approver approves it and (3) the customer's acceptance is recorded. The request stays 'pending' (open with the AMC desk)
// through these stages so every "open request" check elsewhere still holds; `stage` says where it is.
// Activation then generates the visits, the billing schedule (amc_payments) and the renewal reminders (existing sweeps).
const AMC_ACCEPT_HOW = { signed_copy: 'Signed copy received', email: 'Customer e-mail', whatsapp: 'Customer WhatsApp message', purchase_order: 'Customer purchase order' };
/** How the customer accepted + its reference, or { error }. */
function acceptanceFrom(b = {}) {
  const how = AMC_ACCEPT_HOW[b && b.accepted_how] ? b.accepted_how : null; const ref = String((b && b.accepted_ref) || '').trim().slice(0, 120);
  if (!how) return { error: 'Say how the customer accepted the contract before it is activated' };
  if (ref.length < 3) return { error: 'Give the reference of the acceptance (document no., mail date…)' };
  return { how, ref };
}
const AMC_STAGE = { prepared: 'Waiting for approval', approved: 'Approved, waiting for the customer' };
let amcStageReady = false;
function ensureAmcStages() {
  ensureAmcRequests();
  if (amcStageReady) return;
  const have = new Set(db.prepare('PRAGMA table_info(amc_requests)').all().map((c) => c.name));
  [['stage', 'TEXT'], ['terms_json', 'TEXT'], ['snapshot_json', 'TEXT'], ['prepared_by', 'INTEGER'], ['prepared_at', 'INTEGER'], ['approved_by', 'INTEGER'], ['approved_at', 'INTEGER'],
    ['approval_note', 'TEXT'], ['accepted_how', 'TEXT'], ['accepted_ref', 'TEXT'], ['accepted_by', 'INTEGER'], ['accepted_at', 'INTEGER']]
    .forEach(([c, t]) => { if (!have.has(c)) db.exec(`ALTER TABLE amc_requests ADD COLUMN ${c} ${t}`); });
  const a = new Set(db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name));
  [['request_id', 'TEXT'], ['approved_by', 'INTEGER'], ['approved_at', 'INTEGER'], ['accepted_how', 'TEXT'], ['accepted_ref', 'TEXT'], ['accepted_at', 'INTEGER']]
    .forEach(([c, t]) => { if (!a.has(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); });
  amcStageReady = true;
}
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function canApproveAmc(user, state) {
  if (!user) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  // The same rule as the AMC renewal quotation approval (services/amc-coordinator-panel.js mayApprove): the permission
  // matrix "Approve" right on AMC, never the coordinator who prepares it.
  if (user.tier === 'amc_coordinator' || !checkModulePermission(user, 'amc_management', 'A')) return false;
  return user.access_scope === 'all_india' || !user.state || sameText(user.state, state);
}
function isAmcDesk(user, r) {
  if (!user || !(user.role === 'admin' || AMC_MGMT_TIERS.includes(user.tier))) return false;
  if (!r || user.role === 'admin' || user.tier === 'super_admin' || user.access_scope === 'all_india' || !user.state) return true;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id);
  return sameText(user.state, r.state || (lead && lead.state)) || scopedManagement(user, lead);
}
// Customer, machine, installation and warranty details, read from the records (never typed again).
function amcRequestSnapshot(orderId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) || {};
  const l = o.lead_id ? (db.prepare('SELECT * FROM leads WHERE id = ?').get(o.lead_id) || {}) : {};
  const m = db.prepare('SELECT id, serial_number, model_name, installation_context FROM machines WHERE order_id = ? ORDER BY created_at LIMIT 1').get(orderId) || null;
  const w = m ? db.prepare('SELECT start_date, end_date, status FROM warranties WHERE machine_id = ? ORDER BY end_date DESC LIMIT 1').get(m.id) : null;
  return {
    customer: { lead_id: l.id || null, name: l.name || null, company: l.company || null, phone: l.phone || null, email: l.email || null, city: l.city || null, state: l.state || null },
    machine: { order_id: o.id || null, item: o.item || null, machine_id: m ? m.id : null, serial: m ? m.serial_number : null, model: m ? m.model_name : null },
    installation: { status: o.installation_status || null, completed_at: o.installation_completed_at || null, signed_off_at: o.installation_customer_signoff_at || null, place: m ? m.installation_context : null },
    warranty: w ? { start: w.start_date || null, end: w.end_date || null, status: w.status || null, active: Number(w.end_date) > Date.now() } : null,
  };
}
// The coordinator keeps the requested value/coverage/duration/visits; management may change them (spec 2.11, 4 Dec).
function amcTermsFrom(r, user, b = {}) {
  const mgmt = user.role === 'admin' || (AMC_MGMT_TIERS.includes(user.tier) && user.tier !== 'amc_coordinator');
  let asked = {}; try { asked = JSON.parse(r.terms_json || '{}') || {}; } catch (_) { asked = {}; } // what the salesman asked for
  const pick = (k, fallback) => (mgmt && b[k] != null && b[k] !== '' ? b[k] : fallback);
  return { order_id: r.order_id, start_date: b.start_date || asked.start_date || new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10),
    duration_months: Number(pick('duration_months', r.duration_months)) || 12, visits_per_year: Number(pick('visits_per_year', r.visits_per_year)) || 4,
    amc_value: pick('amc_value', r.amc_value), coverage: pick('coverage', r.coverage), billing: b.billing || asked.billing || null, notes: b.notes || r.notes || null,
    payment_before_visit: b.payment_before_visit !== undefined ? b.payment_before_visit : asked.payment_before_visit };
}
function approverIdsFor(state, exceptId) {
  const rows = db.prepare('SELECT * FROM users WHERE is_active = 1').all().filter((u) => u.role !== 'admin' && u.tier !== 'super_admin' && canApproveAmc(u, state));
  const local = rows.filter((u) => u.access_scope !== 'all_india' && sameText(u.state, state)).map((u) => u.id);
  const ids = local.length ? local : rows.length ? rows.map((u) => u.id) : db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((u) => u.id);
  return ids.filter((id) => Number(id) !== Number(exceptId));
}
// Step 1: the AMC desk prepares the contract and sends it for approval. Nothing is activated.
function prepareAmcRequest(r, user, body) {
  ensureAmcStages();
  if (!isAmcDesk(user, r)) return { status: 403, body: { error: 'Only the AMC desk prepares the contract' } };
  if (r.status !== 'pending') return { status: 409, body: { error: 'This request is already handled' } };
  if (r.stage === 'prepared' || r.stage === 'approved') return { status: 409, body: { error: `This contract is already ${AMC_STAGE[r.stage].toLowerCase()}`, stage: r.stage } };
  const existing = db.prepare('SELECT id FROM amc WHERE order_id = ?').get(r.order_id);
  if (existing) return { status: 409, body: { error: 'An AMC contract already exists for this order', existing_amc_id: existing.id } };
  const terms = amcTermsFrom(r, user, body || {});
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(terms.start_date)) || Number.isNaN(new Date(terms.start_date).getTime())) return { status: 400, body: { error: 'Give a valid start date' } };
  const snap = amcRequestSnapshot(r.order_id);
  const now = Date.now();
  db.prepare("UPDATE amc_requests SET stage = 'prepared', terms_json = ?, snapshot_json = ?, prepared_by = ?, prepared_at = ?, approval_note = NULL WHERE id = ? AND status = 'pending'")
    .run(JSON.stringify(terms), JSON.stringify(snap), user.id, now, r.id);
  audit(user.id, 'amc_contract_prepared', 'amc_request', r.id, { order_id: r.order_id, duration_months: terms.duration_months, visits_per_year: terms.visits_per_year });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) || {};
  const to = approverIdsFor(r.state || lead.state, user.id);
  ringUsers('amc_contract_approval', r.id, r.lead_id, to, `AMC contract ${r.id} needs approval`, `${lead.company || lead.name || ''} · ${r.machine || 'machine'} · prepared by ${user.name || 'the AMC desk'}`);
  return { status: 202, body: { ok: true, request_id: r.id, stage: 'prepared', stage_label: AMC_STAGE.prepared, snapshot: snap, sent_to: to.length } };
}
router.get('/requests/:id/details', (req, res) => {
  ensureAmcStages();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (!isAmcDesk(req.user, r) && Number(r.requested_by) !== Number(req.user.id) && !canApproveAmc(req.user, r.state)) return res.status(403).json({ error: 'This request is outside your access scope' });
  const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
  res.json({ id: r.id, status: r.status, stage: r.stage || null, stage_label: r.status === 'pending' ? (AMC_STAGE[r.stage] || 'Waiting for the AMC desk') : r.status,
    snapshot: parse(r.snapshot_json) || amcRequestSnapshot(r.order_id), terms: parse(r.terms_json), approval_note: r.approval_note || null,
    can_approve: r.stage === 'prepared' && canApproveAmc(req.user, r.state) && Number(r.prepared_by) !== Number(req.user.id), accept_how: AMC_ACCEPT_HOW });
});
router.post('/requests/:id/prepare', (req, res) => {
  ensureAmcStages();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  const out = prepareAmcRequest(r, req.user, req.body || {});
  res.status(out.status).json(out.body);
});
// Step 2: an authorised approver (not the person who prepared it) approves or sends it back with a reason.
router.post('/requests/:id/approve', (req, res) => {
  ensureAmcStages();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (!canApproveAmc(req.user, r.state)) return res.status(403).json({ error: 'You are not an authorised AMC approver for this state' });
  if (r.status !== 'pending' || r.stage !== 'prepared') return res.status(409).json({ error: 'This contract is not waiting for approval', stage: r.stage || null });
  if (Number(r.prepared_by) === Number(req.user.id)) return res.status(409).json({ error: 'Another authorised approver must approve a contract you prepared' });
  const b = req.body || {}; const decision = b.decision === 'return' ? 'return' : 'approve';
  const note = String(b.note || b.reason || '').trim().slice(0, 300);
  if (decision === 'return' && note.length < 5) return res.status(400).json({ error: 'Say what must change (at least 5 characters)' });
  const now = Date.now();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) || {};
  if (decision === 'return') {
    db.prepare("UPDATE amc_requests SET stage = NULL, approval_note = ? WHERE id = ? AND stage = 'prepared'").run(note, r.id);
    audit(req.user.id, 'amc_contract_returned', 'amc_request', r.id, { note });
    ringUsers('amc_contract_returned', r.id, r.lead_id, [r.prepared_by], `AMC contract ${r.id} sent back`, note);
    return res.json({ ok: true, stage: null });
  }
  const changed = db.prepare("UPDATE amc_requests SET stage = 'approved', approved_by = ?, approved_at = ?, approval_note = ? WHERE id = ? AND stage = 'prepared'").run(req.user.id, now, note || null, r.id).changes;
  if (!changed) return res.status(409).json({ error: 'This contract is not waiting for approval' });
  audit(req.user.id, 'amc_contract_approved', 'amc_request', r.id, { order_id: r.order_id });
  ringUsers('amc_contract_approved', r.id, r.lead_id, [r.prepared_by], `AMC contract ${r.id} approved`, `Record the customer's acceptance for ${lead.company || lead.name || ''} to activate it.`);
  res.json({ ok: true, stage: 'approved', stage_label: AMC_STAGE.approved });
});
// Step 3: the AMC desk records how the customer accepted; the contract is then activated automatically.
router.post('/requests/:id/accept', (req, res) => {
  ensureAmcStages();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (!isAmcDesk(req.user, r)) return res.status(403).json({ error: 'Only the AMC desk records the customer acceptance' });
  if (r.status !== 'pending' || r.stage !== 'approved') return res.status(409).json({ error: r.stage === 'prepared' ? 'The contract is not approved yet' : 'This contract is not waiting for the customer', stage: r.stage || null });
  const b = req.body || {}; const how = AMC_ACCEPT_HOW[b.how] ? b.how : null; const ref = String(b.reference || '').trim().slice(0, 120);
  if (!how) return res.status(400).json({ error: `Say how the customer accepted: ${Object.keys(AMC_ACCEPT_HOW).join(', ')}` });
  if (ref.length < 3) return res.status(400).json({ error: 'Give the reference of the acceptance (document no., mail date…)' });
  let terms = null; try { terms = JSON.parse(r.terms_json || 'null'); } catch (_) { terms = null; }
  if (!terms) return res.status(409).json({ error: 'The prepared terms are missing; prepare the contract again' });
  const now = Date.now();
  // Claim the stage first so two clicks cannot create two contracts.
  const claimed = db.prepare("UPDATE amc_requests SET stage = 'activating', accepted_how = ?, accepted_ref = ?, accepted_by = ?, accepted_at = ? WHERE id = ? AND stage = 'approved' AND status = 'pending'")
    .run(how, ref, req.user.id, now, r.id).changes;
  if (!claimed) return res.status(409).json({ error: 'This contract is already being activated' });
  let status = 200; let payload = null;
  const cap = { status(c) { status = c; return cap; }, json(o) { payload = o; return cap; } };
  createAmcHandler({ user: req.user, body: terms, fromApprovedRequest: true }, cap);
  if (status >= 300 || !payload || !payload.id) {
    db.prepare("UPDATE amc_requests SET stage = 'approved' WHERE id = ? AND stage = 'activating'").run(r.id);
    return res.status(status >= 300 ? status : 400).json(payload || { error: 'Could not activate the contract' });
  }
  db.prepare('UPDATE amc SET request_id = ?, approved_by = ?, approved_at = ?, accepted_how = ?, accepted_ref = ?, accepted_at = ? WHERE id = ?')
    .run(r.id, r.approved_by, r.approved_at, how, ref, now, payload.id);
  db.prepare("UPDATE amc_requests SET status = 'converted', stage = 'active', amc_id = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(payload.id, req.user.id, now, r.id);
  try { require('../services/amc-payments').sync(); } catch (e) { console.error('[amc] billing schedule', e.message); }
  audit(req.user.id, 'amc_contract_activated', 'amc', payload.id, { request_id: r.id, accepted_how: how });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) || {};
  ringUsers('amc_request_done', r.id, r.lead_id, [r.requested_by], `AMC ${payload.id} created for ${lead.company || lead.name || ''}`, `Your request ${r.id} is now contract ${payload.id}.`);
  const bills = db.prepare('SELECT COUNT(*) n FROM amc_payments WHERE amc_id = ?').get(payload.id).n;
  const visits = db.prepare('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?').get(payload.id).n;
  res.json({ ok: true, amc_id: payload.id, billing_instalments: bills, visits_planned: visits });
});
// Kept for the existing AMC desk buttons: "Create contract" now prepares the contract and sends it for approval.
router.post('/requests/:id/convert', (req, res) => {
  ensureAmcStages();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (!isAmcDesk(req.user, r)) return res.status(403).json({ error: 'Only the AMC desk creates the contract' });
  const out = prepareAmcRequest(r, req.user, req.body || {});
  res.status(out.status).json(out.body);
});
router.post('/requests/:id/decline', (req, res) => {
  ensureAmcRequests();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (r.status !== 'pending') return res.status(409).json({ error: 'This request is already handled' });
  if (!(req.user.role === 'admin' || AMC_MGMT_TIERS.includes(req.user.tier))) return res.status(403).json({ error: 'Only the AMC desk decides' });
  const note = String((req.body || {}).note || '').trim();
  if (note.length < 3) return res.status(400).json({ error: 'Say why (the salesman sees it)' });
  db.prepare("UPDATE amc_requests SET status = 'declined', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?").run(req.user.id, Date.now(), note.slice(0, 300), r.id);
  ringUsers('amc_request_done', r.id, r.lead_id, [r.requested_by], `AMC request ${r.id} declined`, note.slice(0, 200));
  res.json({ ok: true });
});
router.ensureAmcRequests = ensureAmcRequests;
amcRouterSend(router); // POST /:id/send-customer (1 Dec 2026)
module.exports = router;
module.exports.runRenewalReminderSweep = runRenewalReminderSweep;
module.exports.runAmcExpirySweep = runAmcExpirySweep;
module.exports.runVisitOverdueSweep = runVisitOverdueSweep;
module.exports.amcVisible = amcVisible;
module.exports.visitVisible = visitVisible;
module.exports.renewHandler = renewHandler;
module.exports.renewalBlock = renewalBlock;
module.exports.activateRenewal = activateRenewal;
module.exports.acceptanceFrom = acceptanceFrom;
module.exports.AMC_ACCEPT_HOW = AMC_ACCEPT_HOW;
module.exports.amcRequestSnapshot = amcRequestSnapshot;
module.exports.createAmcRequestRecord = createAmcRequestRecord;
module.exports.ensureAmcRequests = ensureAmcRequests;
module.exports.ensureAmcStages = ensureAmcStages;
module.exports.canApproveAmc = canApproveAmc;
module.exports.AMC_STAGE = AMC_STAGE;
