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
  [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); });
  amcTermsReady = true;
}
function saveAmcTerms(id, body, userId) {
  ensureAmcTerms();
  const v = Number(String((body && body.amc_value) || '').replace(/[^0-9.]/g, ''));
  const notes = String((body && body.notes) || '').replace(/[<>]/g, '').trim().slice(0, 300);
  db.prepare('UPDATE amc SET amc_value = ?, coverage = ?, billing = ?, amc_notes = ?, created_by = COALESCE(created_by, ?) WHERE id = ?')
    .run(v > 0 ? v : null, AMC_COVERAGE[body && body.coverage] ? body.coverage : null, AMC_BILLING[body && body.billing] ? body.billing : null, notes || null, userId || null, id);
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
router.get('/mine-overview', (req, res) => {
  if (!checkModulePermission(req.user, 'amc_management', 'V')) return res.status(403).json({ error: 'Your role tier is not permitted to view AMC contracts' });
  ensureAmcTerms();
  let leads = visibleLeadsFilter(db.prepare("SELECT * FROM leads WHERE status = 'won'").all(), req.user);
  if (req.user.tier === 'sales_engineer') leads = leads.filter((l) => Number(l.owner_id) === Number(req.user.id));
  const byId = new Map(leads.map((l) => [l.id, l]));
  const now = Date.now(); const DAY = 86400000;
  const contracted = new Set(db.prepare('SELECT order_id FROM amc').all().map((r) => r.order_id));
  const need = [];
  for (const o of db.prepare("SELECT * FROM orders WHERE COALESCE(completion_status, '') <> 'cancelled' ORDER BY order_date DESC").all()) {
    const l = byId.get(o.lead_id); if (!l || contracted.has(o.id)) continue;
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
      visits_total: v.total || 0, visits_done: v.done || 0, next_visit: v.next || null, value: a.amc_value != null ? Number(a.amc_value) : null,
      coverage: a.coverage || null, billing: a.billing || null, renewal_disposition: a.renewal_disposition || null, renewed_from: a.renewed_from_id || null });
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
  const allLeads = visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), req.user);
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
function assignAndGenerateVisits(amc, lead, isRenewal) {
  const serviceEngineer = pickLeastLoadedStaff(null, stateServiceStaffIds(lead.state, lead.product));
  const visitOwnerId = serviceEngineer ? serviceEngineer.id : (lead.owner_id || null);
  generateVisits(amc, visitOwnerId);
  if (serviceEngineer) markAssigned(serviceEngineer.id);
  const firstVisit = db.prepare('SELECT * FROM service_visits WHERE amc_id = ? ORDER BY scheduled_date ASC LIMIT 1').get(amc.id);
  if (firstVisit && visitOwnerId) notifyServiceVisitOwner(firstVisit, visitOwnerId, isRenewal);
  return visitOwnerId;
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
  const start = new Date(start_date).getTime();
  const expiry = new Date(start_date);
  expiry.setMonth(expiry.getMonth() + (parseInt(duration_months) || 12));

  const id = nextAmcId();
  const amc = { id, order_id, lead_id: order.lead_id, item: order.item, start_date: start, expiry_date: expiry.getTime(), visits_per_year: parseInt(visits_per_year) || 4 };
  db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year)
    VALUES (@id,@order_id,@lead_id,@item,@start_date,@expiry_date,@visits_per_year)`).run(amc);
  assignAndGenerateVisits(amc, lead, false);
  saveAmcTerms(id, req.body, req.user.id);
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

// Renewal = a NEW amc row for the next contract term, never an edit of the old one — the old
// row's own visits/history/documents stay exactly as they were, permanently queryable.
// Management tiers or the AMC's own salesperson may renew (mirrors who can log a renewal call
// today via /renewal-disposition). Defaults: start_date = the old contract's own expiry_date
// (back-to-back terms, no gap) and visits_per_year = the old contract's own value, so a plain
// `POST /:id/renew` with no body still does the sensible thing.
function renewHandler(req, res) {
  // 1 Dec 2026 (owner): the salesman records and renews AMCs for his own customers (was read-only); the owner check below
  // still allows only this AMC's own salesperson or management.
  const amc = db.prepare('SELECT * FROM amc WHERE id = ?').get(req.params.id);
  if (!amc) return res.status(404).json({ error: 'AMC not found' });
  if (!amcVisible(amc, req.user)) return res.status(403).json({ error: 'This AMC is outside your access scope' });
  const isManagement = req.user.role === 'admin' || AMC_MGMT_TIERS.includes(req.user.tier);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(amc.lead_id);
  if (!isManagement && lead.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Only this AMC\'s own salesperson or a management tier may renew it' });
  }
  if (amc.status === 'renewed') {
    const existing = db.prepare('SELECT id FROM amc WHERE renewed_from_id = ?').get(amc.id);
    return res.status(409).json({ error: 'This AMC has already been renewed', renewed_into: existing ? existing.id : null });
  }
  if (amc.status === 'cancelled') return res.status(409).json({ error: 'A cancelled AMC cannot be renewed' });
  // 4 Dec 2026 (spec 2.11 s1/s5/s12): the AMC Coordinator never sets renewal prices or terms. A coordinator renews only
  // on a renewal proposal that was approved and accepted by the customer, and always on exactly those terms.
  if (req.user.tier === 'amc_coordinator') {
    const terms = require('../services/amc-coordinator-panel').approvedTermsFor(amc.id);
    if (!terms) return res.status(403).json({ error: 'Renewal needs a proposal approved by the Service Manager / management and accepted by the customer', code: 'AMC_RENEWAL_NEEDS_APPROVED_PROPOSAL' });
    req.body = { ...(req.body || {}), duration_months: terms.duration_months, visits_per_year: terms.visits_per_year, amc_value: terms.amc_value, coverage: terms.coverage, billing: undefined };
  }

  const { start_date, duration_months, visits_per_year } = req.body;
  const start = start_date ? new Date(start_date).getTime() : amc.expiry_date;
  const expiry = new Date(start);
  expiry.setMonth(expiry.getMonth() + (parseInt(duration_months) || 12));

  const id = nextAmcId();
  const newAmc = {
    id, order_id: amc.order_id, lead_id: amc.lead_id, item: amc.item, start_date: start, expiry_date: expiry.getTime(),
    visits_per_year: parseInt(visits_per_year) || amc.visits_per_year, renewed_from_id: amc.id,
  };
  db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, renewed_from_id)
    VALUES (@id,@order_id,@lead_id,@item,@start_date,@expiry_date,@visits_per_year,@renewed_from_id)`).run(newAmc);
  db.prepare("UPDATE amc SET status = 'renewed' WHERE id = ?").run(amc.id);
  ensureAmcTerms();
  { const old = db.prepare('SELECT amc_value, coverage, billing, amc_notes FROM amc WHERE id = ?').get(amc.id) || {};
    const b = req.body || {};
    saveAmcTerms(id, { amc_value: b.amc_value != null && b.amc_value !== '' ? b.amc_value : old.amc_value, coverage: b.coverage || old.coverage, billing: b.billing || old.billing, notes: b.notes != null ? b.notes : old.amc_notes }, req.user.id);
    const t = db.prepare('SELECT amc_value FROM amc WHERE id = ?').get(id);
    tellSuperAdmins('amc_recorded', id, amc.lead_id, `AMC renewed: ${amc.id} → ${id} (${lead.company || lead.name || amc.lead_id})`,
      `${req.user.name || 'A user'} renewed the AMC${t.amc_value ? ` at ₹${Math.round(t.amc_value).toLocaleString('en-IN')} a year` : ''}${old.amc_value && t.amc_value && old.amc_value !== t.amc_value ? ` (was ₹${Math.round(old.amc_value).toLocaleString('en-IN')})` : ''}.`); }
  const visitOwnerId = assignAndGenerateVisits(newAmc, lead, true);
  if (lead.owner_id) notifyAmcRenewed(newAmc, amc.id, lead.owner_id);
  audit(req.user.id, 'amc_renewed', 'amc', id, { renewed_from_id: amc.id, expiry_date: newAmc.expiry_date, visit_owner_id: visitOwnerId });
  require('../services/amc-coordinator-panel').markRenewed(amc.id, id);
  res.status(201).json({ id, renewed_from_id: amc.id, visit_owner_id: visitOwnerId });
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
  if (!checkModulePermission(req.user, 'service_assignment', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to reassign service visits', module: 'service_assignment' });
  }
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Visit not found' });
  if (!visitVisible(v, req.user)) return res.status(403).json({ error: 'This service visit is outside your access scope' });
  // 4 Dec 2026 (spec 2.11 s6/s12): the Service Manager assigns engineers; coordinators only with the Service Engineer Assignment right.
  if (['amc_coordinator', 'support'].includes(req.user.tier) && !checkModulePermission(req.user, 'service_assignment', 'E')) return res.status(403).json({ error: 'Assigning Service Engineers needs the Service Engineer Assignment right', module: 'service_assignment' });
  const { owner_id } = req.body;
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
  db.prepare('UPDATE service_visits SET owner_id = ? WHERE id = ?').run(newOwner.id, v.id);
  markAssigned(newOwner.id);
  recordAssignment(v.lead_id, previousOwnerId, newOwner.id, newOwner.state, 'service_visit_reassign', 'manual', req.user.id);
  notifyServiceVisitOwner(v, newOwner.id, true);
  audit(req.user.id, 'service_visit_reassigned', 'service_visit', v.id, { previous_owner_id: previousOwnerId, new_owner_id: newOwner.id });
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
  const visibleLeadIds = new Set(visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), req.user).map((l) => l.id));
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
    if (amc.lead_owner_id && threshold.type !== 'expired') {
      notifyAmcRenewalDue(amc, amc.lead_owner_id, threshold.type);
      upsertFollowUpTask(
        amc.lead_id, amc.lead_owner_id, now,
        `AMC renewal due (${threshold.type.replace('_', ' ')}) — ${amc.item || amc.id}, expires ${new Date(amc.expiry_date).toISOString().slice(0, 10)}`,
        AMC_RENEWAL_TASK_TYPE
      );
    }
    logged++;
  });

  return logged;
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
    console.log(`[AMC EXPIRY] AMC ${amc.id} marked expired (expired on ${new Date(amc.expiry_date).toISOString().slice(0, 10)}).`);
    updated++;
  });

  return updated;
}

// Backup-engineer handoff for overdue service visits — mirrors leads.js's runSlaBreachSweep
// (an unresponded lead gets handed to a different Sales Engineer), but for visits: one whose
// scheduled_date has passed with no completion is handed to a different, workload-balanced
// Service Engineer in the same state. "Overdue" is computed the same way the notifications.js
// service_due reminder and the frontend's visitStatus() already do — scheduled_date < today for
// any visit not yet completed; the DB status column itself never actually holds 'overdue' (only
// upcoming/rescheduled/completed are ever written to it).
//
// Unlike a lead's SLA clock, a visit's scheduled_date is a fixed calendar appointment —
// reassigning ownership doesn't give it a fresh deadline, so this only ever reassigns a given
// visit ONCE (tracked via overdue_reassigned_at) rather than repeating every sweep tick forever.
// Called on a timer from server.js.
function runVisitOverdueSweep() {
  const today = new Date().toISOString().slice(0, 10);
  const overdue = db.prepare(`
    SELECT v.*, l.state as lead_state, l.name as lead_name, l.product as lead_product FROM service_visits v
    LEFT JOIN leads l ON l.id = v.lead_id
    WHERE v.status != 'completed' AND v.scheduled_date < ? AND v.overdue_reassigned_at IS NULL
  `).all(today);

  let reassigned = 0;
  overdue.forEach((visit) => {
    const candidateIds = stateServiceStaffIds(visit.lead_state, visit.lead_product).filter((id) => id !== visit.owner_id);
    const next = pickLeastLoadedStaff(visit.owner_id, candidateIds);
    if (!next) {
      notifyVisitOverdueEscalation(visit, visit.owner_id, null, true);
      return; // no other same-state Service Engineer to hand it to — stays with its current owner
    }

    const previousOwnerId = visit.owner_id;
    const now = Date.now();
    db.prepare('UPDATE service_visits SET owner_id = ?, overdue_reassigned_at = ? WHERE id = ?').run(next.id, now, visit.id);
    markAssigned(next.id);
    notifyServiceVisitOwner(visit, next.id, true);
    notifyVisitOverdueEscalation(visit, previousOwnerId, next.id, false);
    console.log(`[VISIT OVERDUE] Reassigned ${visit.id} (${visit.lead_name || visit.lead_id}) from ${previousOwnerId || 'unassigned'} to ${next.name} — overdue since ${visit.scheduled_date}.`);
    reassigned++;
  });

  return reassigned;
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
  return (here.length ? here : all).map((u) => u.id);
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
// Create the contract from the request (AMC Coordinator / manager): the same rules as POST /api/amc.
router.post('/requests/:id/convert', (req, res) => {
  ensureAmcRequests();
  const r = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'AMC request not found' });
  if (r.status !== 'pending') return res.status(409).json({ error: 'This request is already handled' });
  if (!(req.user.role === 'admin' || AMC_MGMT_TIERS.includes(req.user.tier))) return res.status(403).json({ error: 'Only the AMC desk creates the contract' });
  // 4 Dec 2026 (spec 2.11): the AMC Coordinator creates the contract on the requested terms; changing the value, coverage,
  // duration or visits needs management.
  const b = req.user.tier === 'amc_coordinator' ? { start_date: (req.body || {}).start_date, billing: (req.body || {}).billing, notes: (req.body || {}).notes } : (req.body || {});
  const fake = { user: req.user, body: { order_id: r.order_id, start_date: b.start_date || new Date().toISOString().slice(0, 10), duration_months: b.duration_months || r.duration_months || 12,
    visits_per_year: b.visits_per_year || r.visits_per_year || 4, amc_value: b.amc_value != null ? b.amc_value : r.amc_value, coverage: b.coverage || r.coverage, billing: b.billing, notes: b.notes || r.notes } };
  let status = 200; let payload = null;
  const cap = { status(c) { status = c; return cap; }, json(o) { payload = o; return cap; } };
  createAmcHandler(fake, cap);
  if (status >= 300 || !payload || !payload.id) return res.status(status >= 300 ? status : 400).json(payload || { error: 'Could not create the contract' });
  db.prepare("UPDATE amc_requests SET status = 'converted', amc_id = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(payload.id, req.user.id, Date.now(), r.id);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) || {};
  ringUsers('amc_request_done', r.id, r.lead_id, [r.requested_by], `AMC ${payload.id} created for ${lead.company || lead.name || ''}`, `Your request ${r.id} is now contract ${payload.id}.`);
  res.json({ ok: true, amc_id: payload.id });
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
module.exports.createAmcRequestRecord = createAmcRequestRecord;
module.exports.ensureAmcRequests = ensureAmcRequests;
