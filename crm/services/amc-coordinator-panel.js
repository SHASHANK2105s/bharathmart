'use strict';

/**
 * AMC Coordinator panel (spec 2.11, 4 Dec 2026). One service behind /api/amc-coordinator (routes/amc-coordinator.js),
 * built on the shared service core (services/service-ops-core.js: communication log, follow-ups, visit confirmations,
 * notices with once-keys, CSV) and the existing AMC records (amc, service_visits, amc_files). No new contract or customer
 * store: contracts stay in `amc`, maintenance visits in `service_visits`.
 *
 * The coordinator watches expiries, follows up renewals, asks for a renewal proposal (prepared by a manager, approved by
 * someone with the AMC Approve right, never the preparer), records the customer's acceptance / rejection and forwards
 * it; an authorised person creates the renewal contract on the approved terms (routes/amc.js renewHandler). The
 * coordinator schedules preventive maintenance with the customer and hands visits to the Service Manager (who assigns
 * engineers). The coordinator never changes prices, terms, coverage or duration, never assigns engineers and never edits
 * an engineer's report.
 *
 * New tables: amc_renewals (one open renewal per contract), amc_pm_handovers (one open handover per visit),
 * amc_coordination (coordination-only fields per contract).
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, txt, fail, same, isSA, istDay, today, can, audit, names, DAY } = core;

const COORD_TIERS = ['amc_coordinator'];
const PREPARER_TIERS = ['service_manager', 'state_head', 'branch_head', 'sales_head', 'sales_director', 'super_admin'];
const mayPanel = (u) => !!u && (isSA(u) || COORD_TIERS.includes(u.tier));
function guard(user) {
  if (!mayPanel(user)) fail(403, 'The AMC Coordinator panel is for AMC Coordinators and the Super Admin');
  if (!can(user, 'amc_management', 'V')) fail(403, 'Your role cannot view AMC contracts', { module: 'amc_management' });
}
const mayManage = (u) => !!u && (isSA(u) || (PREPARER_TIERS.includes(u.tier) && can(u, 'amc_management', 'E'))); // may change price and terms
const mayPrepare = (u) => mayManage(u) || (!!u && COORD_TIERS.includes(u.tier) && can(u, 'amc_management', 'E')); // 21 Dec 2026: the coordinator too, on the present terms
const mayApprove = (u) => !!u && (isSA(u) || (!COORD_TIERS.includes(u.tier) && can(u, 'amc_management', 'A')));
const mayFinalise = mayManage;
const amcRoutes = () => require('../routes/amc'); // loaded late: it uses this file

let ready = false;
function ensure() {
  if (ready) return; core.ensureSchema();
  // The AMC terms columns are added by routes/amc.js on first use; make sure they exist before reading them here.
  { const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name); [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); }); }
  db.exec(`CREATE TABLE IF NOT EXISTS amc_renewals (
      id TEXT PRIMARY KEY, amc_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'following_up', interest TEXT, objections TEXT, customer_response TEXT,
      next_followup_date TEXT, request_note TEXT, requested_by INTEGER, requested_at INTEGER,
      proposed_value REAL, proposed_coverage TEXT, proposed_duration_months INTEGER, proposed_visits_per_year INTEGER, proposal_note TEXT, prepared_by INTEGER, prepared_at INTEGER,
      approved_by INTEGER, approved_at INTEGER, approval_note TEXT, customer_decision TEXT, customer_note TEXT, customer_decided_at INTEGER,
      forwarded_by INTEGER, forwarded_at INTEGER, new_amc_id TEXT, auto_created INTEGER DEFAULT 0, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_amc_renewals_amc ON amc_renewals(amc_id);
    CREATE TABLE IF NOT EXISTS amc_pm_handovers (
      id TEXT PRIMARY KEY, amc_id TEXT NOT NULL, visit_id TEXT NOT NULL, service_type TEXT, scheduled_date TEXT, priority TEXT, instructions TEXT, previous_summary TEXT,
      status TEXT NOT NULL DEFAULT 'submitted', reviewed_by INTEGER, reviewed_at INTEGER, review_note TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_amc_pm_handovers_visit ON amc_pm_handovers(visit_id);
    CREATE TABLE IF NOT EXISTS amc_coordination (
      amc_id TEXT PRIMARY KEY, contact_name TEXT, contact_phone TEXT, service_location TEXT, preferred_days TEXT, coordinator_notes TEXT, updated_by INTEGER, updated_at INTEGER)`);
  // 21 Dec 2026 (owner decision): automatic draft, changed terms, how the customer accepted.
  { const have = new Set(db.prepare('PRAGMA table_info(amc_renewals)').all().map((c) => c.name));
    [['draft_json', 'TEXT'], ['terms_json', 'TEXT'], ['changes_json', 'TEXT'], ['accepted_how', 'TEXT'], ['accepted_ref', 'TEXT']].forEach(([c, t]) => { if (!have.has(c)) db.exec(`ALTER TABLE amc_renewals ADD COLUMN ${c} ${t}`); }); }
  // One next term per contract, also against two requests at the same moment. Old data with a double renewal keeps working.
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_amc_one_renewal ON amc(renewed_from_id) WHERE renewed_from_id IS NOT NULL'); } catch (e) { console.warn('[amc] two renewals of one contract exist already:', e.message); }
  ready = true;
}
const nextId = (table, prefix) => {
  const last = db.prepare(`SELECT id FROM ${table} WHERE id LIKE ? ORDER BY CAST(SUBSTR(id, ${prefix.length + 1}) AS INTEGER) DESC LIMIT 1`).get(`${prefix}%`);
  return `${prefix}${String((last ? Number(String(last.id).slice(prefix.length)) : 0) + 1).padStart(4, '0')}`;
};

const COVERAGE = { non_comprehensive: 'Non-comprehensive (service visits + labour)', comprehensive: 'Comprehensive (spares included)', labour_only: 'Labour only (breakdown calls)' };
const RENEWAL_STATUS = {
  following_up: 'Following up', proposal_requested: 'Proposal requested', proposal_submitted: 'Proposal awaiting approval', proposal_returned: 'Proposal sent back',
  approved: 'Proposal approved', customer_accepted: 'Customer accepted', customer_rejected: 'Customer rejected', forwarded: 'Forwarded to create the contract',
  renewed: 'Renewed', not_interested: 'Customer not interested',
};
const OPEN_RENEWAL = ['following_up', 'proposal_requested', 'proposal_submitted', 'proposal_returned', 'approved', 'customer_accepted', 'forwarded'];
const HANDOVER_STATUS = { submitted: 'Submitted', under_review: 'Under review', engineer_assigned: 'Engineer assigned', visit_scheduled: 'Visit scheduled', visit_completed: 'Visit completed', report_pending: 'Report pending', completed: 'Completed', cancelled: 'Cancelled' };
const SERVICE_TYPES = ['Preventive maintenance', 'Inspection and calibration', 'Lubrication and wear parts check', 'Performance check', 'Other'];

/* ------------------------------------------------------------------ read model */
const hasReport = (v) => !!(String(v.problem_cause || '').trim() || String(v.action_taken || '').trim() || String(v.service_work_notes || '').trim() || String(v.summary_notes || '').trim());
const visitDone = (v) => v.status === 'completed';
const visitOpen = (v) => !['completed', 'cancelled'].includes(v.status);
function latestRenewal(amcId) { return db.prepare('SELECT * FROM amc_renewals WHERE amc_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(amcId) || null; }
function contractRows(user) {
  ensure();
  const { amcVisible } = require('../routes/amc');
  const now = Date.now(); const t = today(); const rules = core.getRules();
  const all = db.prepare(`SELECT a.*, l.company, l.name AS lead_name, l.phone, l.email, l.city, l.state, l.branch FROM amc a LEFT JOIN leads l ON l.id = a.lead_id ORDER BY a.expiry_date`).all()
    .filter((a) => { try { return amcVisible(a, user); } catch (_) { return false; } });
  const renewedFrom = new Set(db.prepare('SELECT renewed_from_id FROM amc WHERE renewed_from_id IS NOT NULL').all().map((r) => r.renewed_from_id));
  const nm = names();
  const visitsQ = db.prepare('SELECT * FROM service_visits WHERE amc_id = ? ORDER BY scheduled_date');
  const filesQ = db.prepare('SELECT COUNT(*) n FROM amc_files WHERE amc_id = ?');
  const coordQ = db.prepare('SELECT * FROM amc_coordination WHERE amc_id = ?');
  const machineQ = db.prepare('SELECT id, model_name, serial_number FROM machines WHERE order_id = ? ORDER BY id LIMIT 1');
  const orderQ = db.prepare('SELECT installation_completed_at FROM orders WHERE id = ?');
  const maxP = Math.max(...rules.amc_reminder_days, 30);
  return all.map((a) => {
    const days = Math.floor((num(a.expiry_date) - now) / DAY);
    const renewed = a.status === 'renewed' || renewedFrom.has(a.id);
    const status = a.status === 'cancelled' ? 'cancelled' : renewed ? 'renewed' : days < 0 ? 'expired' : days <= 30 ? 'expiring' : 'active';
    const period = status === 'expired' ? 'expired' : (status === 'expiring' || status === 'active') ? ([...rules.amc_reminder_days].sort((x, y) => x - y).find((p) => days <= p) || null) : null;
    const visits = visitsQ.all(a.id);
    const m = a.order_id ? machineQ.get(a.order_id) : null; const o = a.order_id ? orderQ.get(a.order_id) : null;
    const ren = latestRenewal(a.id); const co = coordQ.get(a.id) || null;
    const engineers = [...new Set(visits.map((v) => v.owner_id).filter(Boolean).map((id) => nm.get(Number(id))).filter(Boolean))];
    return {
      id: a.id, order_id: a.order_id, lead_id: a.lead_id, customer: a.company || a.lead_name || a.lead_id, contact: a.lead_name || null, phone: a.phone || null, email: a.email || null,
      city: a.city || null, state: a.state || null, branch: a.branch || a.state || null, machine: (m && m.model_name) || a.item || null, serial: (m && m.serial_number) || null,
      installed: o && o.installation_completed_at ? istDay(o.installation_completed_at) : null, start: istDay(a.start_date), expiry: istDay(a.expiry_date), expiry_ms: num(a.expiry_date),
      duration_months: Math.max(1, Math.round((num(a.expiry_date) - num(a.start_date)) / (30.44 * DAY))), coverage: a.coverage || null, coverage_label: COVERAGE[a.coverage] || 'Not recorded',
      frequency: num(a.visits_per_year), visits_planned: visits.length, visits_done: visits.filter(visitDone).length, visits_pending: visits.filter(visitOpen).length,
      visits_overdue: visits.filter((v) => visitOpen(v) && v.scheduled_date && v.scheduled_date < t).length,
      next_visit: (visits.find((v) => visitOpen(v)) || {}).scheduled_date || null,
      status, days_left: days, period, in_window: !renewed && status !== 'cancelled' && days <= maxP, team: engineers.join(', ') || null,
      documents: filesQ.get(a.id).n, value: a.amc_value == null ? null : num(a.amc_value), billing: a.billing || null, renewed_from: a.renewed_from_id || null,
      renewal: ren ? { id: ren.id, status: ren.status, label: RENEWAL_STATUS[ren.status] || ren.status, next_followup_date: ren.next_followup_date, interest: ren.interest } : null,
      coordination: co,
    };
  });
}
function applyFilters(rows, q = {}) {
  let r = rows;
  if (q.state) r = r.filter((x) => same(x.state, q.state));
  if (q.branch) r = r.filter((x) => same(x.branch, q.branch));
  if (q.status) r = r.filter((x) => x.status === q.status);
  if (q.customer) { const s = String(q.customer).toLowerCase(); r = r.filter((x) => [x.customer, x.contact, x.phone].some((v) => String(v || '').toLowerCase().includes(s))); }
  if (q.search) { const s = String(q.search).toLowerCase(); r = r.filter((x) => [x.id, x.customer, x.machine, x.serial].some((v) => String(v || '').toLowerCase().includes(s))); }
  return r;
}
function visitRows(user, contracts) {
  const ids = new Set(contracts.map((c) => c.id)); const byId = new Map(contracts.map((c) => [c.id, c]));
  const nm = names(); const t = today(); const rules = core.getRules();
  const confQ = db.prepare('SELECT * FROM service_visit_confirmations WHERE visit_id = ? ORDER BY id DESC LIMIT 1');
  const hoQ = db.prepare("SELECT * FROM amc_pm_handovers WHERE visit_id = ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1");
  const all = db.prepare('SELECT * FROM service_visits WHERE amc_id IS NOT NULL ORDER BY amc_id, scheduled_date').all().filter((v) => ids.has(v.amc_id));
  const num_ = new Map(); const prev = new Map();
  return all.map((v) => {
    const n = (num_.get(v.amc_id) || 0) + 1; num_.set(v.amc_id, n);
    const before = prev.get(v.amc_id) || null; if (visitDone(v)) prev.set(v.amc_id, v);
    const c = byId.get(v.amc_id); const conf = confQ.get(v.id) || null; const ho = hoQ.get(v.id) || null;
    const overdue = visitOpen(v) && !!v.scheduled_date && v.scheduled_date < t;
    const due = visitOpen(v) && !overdue && !!v.scheduled_date && v.scheduled_date <= istDay(Date.now() + Math.max(rules.amc_visit_notice_days, 30) * DAY);
    const reportDue = (visitDone(v) || v.check_out_at) && !hasReport(v);
    return {
      id: v.id, amc_id: v.amc_id, number: n, of: num(c.visits_planned), customer: c.customer, phone: c.phone, machine: c.machine, serial: c.serial, state: c.state, branch: c.branch,
      planned: v.scheduled_date, actual: v.visit_started_at ? istDay(v.visit_started_at) : null, location: v.customer_place || (c.coordination && c.coordination.service_location) || [c.city, c.state].filter(Boolean).join(', '),
      engineer_id: v.owner_id || null, engineer: v.owner_id ? nm.get(Number(v.owner_id)) || null : null, status: v.status, overdue, due,
      confirmation: conf ? { status: conf.status, label: core.CONFIRM[conf.status] || conf.status, proposed_date: conf.proposed_date, confirmed_date: conf.confirmed_date, availability: conf.availability } : null,
      confirmed: !!(conf && conf.status === 'confirmed'), report: hasReport(v) ? 'Submitted' : reportDue ? 'Pending' : visitDone(v) ? 'Not written' : '—', report_pending: !!reportDue,
      customer_signed: !!v.customer_signature_path, work_status: v.machine_condition || (visitDone(v) ? 'Done' : null), remarks: v.summary_notes || null,
      previous: before ? { id: before.id, date: before.visit_started_at ? istDay(before.visit_started_at) : before.scheduled_date, summary: txt(before.action_taken || before.summary_notes || before.service_work_notes || '', 160) } : null,
      handover: ho ? { id: ho.id, status: handoverStatus(ho, v, conf, rules) } : null,
    };
  });
}
function handoverStatus(ho, v, conf, rules) {
  if (ho.status === 'cancelled') return 'cancelled';
  if (visitDone(v) && hasReport(v)) return 'completed';
  if (visitDone(v) || v.check_out_at) {
    const at = num(v.check_out_at || v.updated_at || Date.now());
    return Date.now() - at > (rules || core.getRules()).report_due_hours * 3600000 ? 'report_pending' : 'visit_completed';
  }
  if (conf && conf.status === 'confirmed' && ho.reviewed_at) return 'visit_scheduled';
  const eng = v.owner_id ? db.prepare('SELECT tier FROM users WHERE id = ?').get(v.owner_id) : null;
  if (ho.reviewed_at && eng && eng.tier === 'service_engineer') return 'engineer_assigned';
  if (ho.reviewed_at) return 'under_review';
  return 'submitted';
}

/* ------------------------------------------------------------------ dashboard */
const CARDS = [
  ['active', 'Active AMC contracts', 'In force today'],
  ['exp_month', 'Expiring this month', 'Expiry date in this calendar month'],
  ['exp30', 'Expiring in 30 days', 'Not yet renewed'],
  ['exp60', 'Expiring in 60 days', 'Not yet renewed'],
  ['expired', 'Expired', 'Expiry passed, not renewed'],
  ['renewal_fu', 'Renewal follow-ups pending', 'Follow-up due today or earlier'],
  ['proposal_wait', 'Proposals awaiting approval', 'Prepared, not yet approved'],
  ['renewed', 'Renewals confirmed', 'Customer accepted or renewed'],
  ['pm_due', 'Maintenance visits due', 'Within the notice period'],
  ['pm_overdue', 'Visits overdue', 'Planned date passed'],
  ['pm_scheduled', 'Visits scheduled', 'Customer confirmed the date'],
  ['confirm', 'Customer confirmations pending', 'Visit date or renewal decision'],
];
function contractCard(key, c) {
  const t = today();
  switch (key) {
    case 'active': return c.status === 'active' || c.status === 'expiring';
    case 'exp_month': return !['renewed', 'cancelled'].includes(c.status) && c.expiry.slice(0, 7) === t.slice(0, 7);
    case 'exp30': return (c.status === 'expiring' || c.status === 'active') && c.days_left <= 30;
    case 'exp60': return (c.status === 'expiring' || c.status === 'active') && c.days_left <= 60;
    case 'expired': return c.status === 'expired';
    case 'renewal_fu': return !!(c.renewal && OPEN_RENEWAL.includes(c.renewal.status) && c.renewal.next_followup_date && c.renewal.next_followup_date <= t) || (c.in_window && !c.renewal);
    case 'proposal_wait': return !!(c.renewal && c.renewal.status === 'proposal_submitted');
    case 'renewed': return !!(c.renewal && ['customer_accepted', 'forwarded', 'renewed'].includes(c.renewal.status));
    case 'confirm_renewal': return !!(c.renewal && c.renewal.status === 'approved');
    default: return false;
  }
}
const VISIT_CARDS = new Set(['pm_due', 'pm_overdue', 'pm_scheduled', 'confirm']);
function visitCard(key, v) {
  switch (key) {
    case 'pm_due': return v.due;
    case 'pm_overdue': return v.overdue;
    case 'pm_scheduled': return visitOpen(v) && v.confirmed;
    case 'confirm': return visitOpen(v) && !v.confirmed && !!v.planned && v.planned <= istDay(Date.now() + 14 * DAY);
    default: return false;
  }
}
function scoped(user, q) { const all = contractRows(user); return { all, rows: applyFilters(all, q) }; }
function dashboard(user, q = {}) {
  guard(user);
  const rg = core.range(q);
  const { rows } = scoped(user, q);
  const visits = visitRows(user, rows);
  const renewedInPeriod = (c) => { const r = c.renewal && db.prepare('SELECT customer_decided_at, updated_at FROM amc_renewals WHERE id = ?').get(c.renewal.id); const at = r ? num(r.customer_decided_at || r.updated_at) : 0; return at >= rg.fromMs && at <= rg.toMs; };
  const cards = CARDS.map(([key, label, hint]) => {
    let value;
    if (key === 'confirm') value = visits.filter((v) => visitCard(key, v)).length + rows.filter((c) => contractCard('confirm_renewal', c)).length;
    else if (VISIT_CARDS.has(key)) value = visits.filter((v) => visitCard(key, v)).length;
    else if (key === 'renewed') value = rows.filter((c) => contractCard(key, c) && renewedInPeriod(c)).length;
    else value = rows.filter((c) => contractCard(key, c)).length;
    return { key, label, hint, value, kind: VISIT_CARDS.has(key) ? 'visits' : 'contracts' };
  });
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort();
  const rules = core.getRules();
  return {
    range: rg, cards, rules: { amc_reminder_days: rules.amc_reminder_days, amc_visit_notice_days: rules.amc_visit_notice_days },
    options: { states: uniq(rows.map((r) => r.state)), branches: uniq(rows.map((r) => r.branch)), statuses: [['active', 'Active'], ['expiring', 'Expiring (30 days)'], ['expired', 'Expired'], ['renewed', 'Renewed'], ['cancelled', 'Cancelled']], service_types: SERVICE_TYPES },
    who: { name: user.name, state: isSA(user) ? 'All states' : (user.state || '') },
    can: { export: can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X'), edit: can(user, 'amc_management', 'E'), prepare: mayPrepare(user), approve: mayApprove(user), finalise: mayFinalise(user), assign: can(user, 'service_assignment', 'E') && !COORD_TIERS.includes(user.tier) },
  };
}

/* ------------------------------------------------------------------ contracts */
function contracts(user, q = {}) {
  guard(user);
  const { rows } = scoped(user, q);
  let out = rows;
  if (q.card && !VISIT_CARDS.has(q.card)) out = q.card === 'confirm' ? out.filter((c) => contractCard('confirm_renewal', c)) : out.filter((c) => contractCard(q.card, c));
  const page = Math.max(1, Number(q.page) || 1); const size = Math.min(200, Math.max(10, Number(q.size) || 100));
  return { total: out.length, page, size, rows: out.slice((page - 1) * size, page * size) };
}
function contractFor(user, id) {
  const c = contractRows(user).find((x) => x.id === String(id || ''));
  if (!c) fail(404, 'AMC contract not found in your area');
  return c;
}
function contractDetail(user, id) {
  guard(user);
  const c = contractFor(user, id);
  const nm = names();
  const visits = visitRows(user, [c]);
  const files = db.prepare('SELECT id, original_name, uploaded_by, created_at FROM amc_files WHERE amc_id = ? ORDER BY created_at DESC').all(c.id).map((f) => ({ ...f, url: `/api/amc/${encodeURIComponent(c.id)}/files/${f.id}/download`, uploaded_by_name: nm.get(Number(f.uploaded_by)) || null }));
  const chain = []; let prev = c.renewed_from;
  while (prev && chain.length < 10) { const p = db.prepare('SELECT id, start_date, expiry_date, amc_value, coverage, visits_per_year, status FROM amc WHERE id = ?').get(prev); if (!p) break; chain.push({ id: p.id, start: istDay(p.start_date), expiry: istDay(p.expiry_date), value: p.amc_value, coverage: COVERAGE[p.coverage] || null, frequency: p.visits_per_year }); prev = db.prepare('SELECT renewed_from_id FROM amc WHERE id = ?').get(p.id).renewed_from_id; }
  const renewals = db.prepare('SELECT * FROM amc_renewals WHERE amc_id = ? ORDER BY created_at DESC').all(c.id).map((r) => renewalView(r, nm));
  const handovers = db.prepare('SELECT * FROM amc_pm_handovers WHERE amc_id = ? ORDER BY created_at DESC').all(c.id).map((h) => handoverView(user, h, nm));
  const activity = db.prepare("SELECT action, actor_id, created_at, details FROM audit_logs WHERE (entity_type IN ('amc','amc_renewal','amc_pm_handover') AND (entity_id = ? OR details LIKE ?)) ORDER BY created_at DESC LIMIT 50").all(c.id, `%${c.id}%`)
    .map((a) => ({ action: a.action, by: nm.get(Number(a.actor_id)) || null, at: a.created_at }));
  return {
    contract: c, visits, files, previous: chain, renewals, handovers, activity,
    payments: require('./amc-payments').summaryFor(c.id), // 21 Dec 2026: read-only payment status (Accounts confirms)
    comms: core.commsFor(user, 'amc', c.id),
    can: { coordinate: can(user, 'amc_management', 'E'), upload: can(user, 'amc_management', 'E') || can(user, 'amc_management', 'C') },
  };
}
// Coordination-only fields. Commercial fields (value, coverage, duration, billing, visits a year) are never taken here.
function saveCoordination(user, id, body = {}) {
  guard(user);
  if (!can(user, 'amc_management', 'E')) fail(403, 'Updating coordination details needs the AMC Edit right', { module: 'amc_management' });
  const c = contractFor(user, id);
  const blocked = ['amc_value', 'value', 'coverage', 'billing', 'duration_months', 'visits_per_year', 'expiry_date', 'start_date', 'price'].filter((k) => body[k] !== undefined);
  if (blocked.length) fail(403, `Prices, coverage, duration and terms change only through an approved renewal proposal (${blocked.join(', ')})`, { code: 'AMC_TERMS_LOCKED' });
  const phone = txt(body.contact_phone, 20);
  if (phone && phone.replace(/\D/g, '').length < 10) fail(400, 'The contact number needs 10 digits');
  const before = db.prepare('SELECT * FROM amc_coordination WHERE amc_id = ?').get(c.id) || null;
  const row = { amc_id: c.id, contact_name: txt(body.contact_name, 100) || null, contact_phone: phone || null, service_location: txt(body.service_location, 300) || null, preferred_days: txt(body.preferred_days, 100) || null, coordinator_notes: txt(body.coordinator_notes, 1000) || null, updated_by: user.id, updated_at: Date.now() };
  db.prepare(`INSERT INTO amc_coordination (amc_id, contact_name, contact_phone, service_location, preferred_days, coordinator_notes, updated_by, updated_at) VALUES (@amc_id,@contact_name,@contact_phone,@service_location,@preferred_days,@coordinator_notes,@updated_by,@updated_at)
    ON CONFLICT(amc_id) DO UPDATE SET contact_name = excluded.contact_name, contact_phone = excluded.contact_phone, service_location = excluded.service_location, preferred_days = excluded.preferred_days, coordinator_notes = excluded.coordinator_notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(row);
  audit(user.id, 'amc_coordination_updated', 'amc', c.id, { before, after: row });
  return { ok: true, coordination: row };
}

/* ------------------------------------------------------------------ expiry monitoring */
function expiry(user, q = {}) {
  guard(user);
  const rules = core.getRules();
  const { rows } = scoped(user, q);
  const periods = [...rules.amc_reminder_days].sort((a, b) => b - a);
  const list = rows.filter((c) => c.status === 'expired' || ((c.status === 'active' || c.status === 'expiring') && c.days_left <= periods[0]));
  const buckets = Object.fromEntries([...periods.map((p) => [String(p), 0]), ['expired', 0]]);
  list.forEach((c) => { const k = c.status === 'expired' ? 'expired' : String(c.period); if (buckets[k] != null) buckets[k] += 1; });
  const pick = q.bucket ? list.filter((c) => (q.bucket === 'expired' ? c.status === 'expired' : String(c.period) === String(q.bucket))) : list;
  return { periods, buckets, rows: pick.sort((a, b) => a.days_left - b.days_left) };
}

/* ------------------------------------------------------------------ renewals */
function renewalView(r, nm) {
  const n = nm || names();
  const js = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (_) { return d; } };
  return { ...r, draft: js(r.draft_json, null), changes: js(r.changes_json, []), draft_json: undefined, changes_json: undefined, terms_json: undefined, status_label: RENEWAL_STATUS[r.status] || r.status, coverage_label: COVERAGE[r.proposed_coverage] || null, requested_by_name: n.get(Number(r.requested_by)) || null, prepared_by_name: n.get(Number(r.prepared_by)) || null, approved_by_name: n.get(Number(r.approved_by)) || null };
}
function renewals(user, q = {}) {
  guard(user);
  const { rows } = scoped(user, q);
  const nm = names();
  const lastComm = db.prepare("SELECT summary, customer_response, contact_at FROM service_comms WHERE entity_type = 'amc' AND entity_id = ? ORDER BY contact_at DESC LIMIT 1");
  const list = rows.filter((c) => c.in_window || c.status === 'expired' || (c.renewal && OPEN_RENEWAL.concat(['customer_rejected', 'not_interested', 'renewed']).includes(c.renewal.status) && c.status !== 'cancelled'))
    .map((c) => {
      const r = c.renewal ? db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(c.renewal.id) : null;
      const lc = lastComm.get(c.id) || null;
      return { contract: c.id, customer: c.customer, phone: c.phone, state: c.state, expiry: c.expiry, days_left: c.days_left, status: c.status, previous: { value: c.value, coverage: c.coverage_label, frequency: c.frequency, renewed_from: c.renewed_from },
        renewal: r ? renewalView(r, nm) : null, last_comm: lc ? { summary: lc.summary, at: lc.contact_at } : null, customer_response: (r && r.customer_response) || (lc && lc.customer_response) || null, next_followup_date: r ? r.next_followup_date : null };
    });
  const st = q.rstatus;
  return { rows: st ? list.filter((x) => (x.renewal ? x.renewal.status : 'none') === st) : list.sort((a, b) => a.days_left - b.days_left), statuses: RENEWAL_STATUS };
}
function openRenewal(amcId) { return db.prepare(`SELECT * FROM amc_renewals WHERE amc_id = ? AND status IN (${OPEN_RENEWAL.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 1`).get(amcId, ...OPEN_RENEWAL) || null; }
function startRenewal(amcId, userId, auto) {
  const id = nextId('amc_renewals', 'ARN-'); const now = Date.now();
  // The draft: present terms with the customer, machine, installation and warranty details from the records. Nothing is sent.
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(amcId) || {};
  let draft = null; try { draft = { ...termsOf(a), ...amcRoutes().amcRequestSnapshot(a.order_id) }; } catch (e) { console.error('[amc renewal draft]', e.message); }
  db.prepare("INSERT INTO amc_renewals (id, amc_id, status, next_followup_date, auto_created, created_by, created_at, updated_at, draft_json) VALUES (?,?, 'following_up', ?, ?, ?, ?, ?, ?)").run(id, amcId, today(), auto ? 1 : 0, userId || null, now, now, draft ? JSON.stringify(draft) : null);
  return db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(id);
}
function renewalFor(user, id) {
  const r = db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(String(id || ''));
  if (!r) fail(404, 'Renewal not found');
  const { amcVisible } = require('../routes/amc');
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(r.amc_id);
  if (!a || !amcVisible(a, user)) fail(404, 'Renewal not found in your area');
  return { r, a };
}
const stateOfAmc = (a) => (db.prepare('SELECT state FROM leads WHERE id = ?').get(a.lead_id) || {}).state || null;
const SA_IDS = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((u) => u.id);
const preparersFor = (state) => [...new Set([...core.managersFor(state), ...SA_IDS()])];
function approversFor(state, exclude) {
  const sm = db.prepare("SELECT id, state, access_scope, tier, role, action_permissions FROM users WHERE is_active = 1 AND tier = 'service_manager'").all().filter((u) => u.access_scope === 'all_india' || same(u.state, state)).filter((u) => mayApprove(u)).map((u) => u.id);
  return [...new Set([...sm, ...SA_IDS()])].filter((id) => Number(id) !== Number(exclude));
}
const amcCoordinators = (state) => { const ids = core.coordinatorsFor(state, 'amc_coordinator'); return ids.length ? ids : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'amc_coordinator'").all().map((u) => u.id); };

// 12 Dec 2026 (dealer AMC renewal enquiry): a dealer asks Technopac to renew a contract of one of the dealer's own customers.
// The dealer portal checks the dealer scope; this only opens (or reuses) the contract's renewal follow-up so it is on the
// coordinator's Renewals list, keeps the dealer's note on it, and rings the AMC Coordinator(s) of the customer's state.
// Terms, prices and the proposal stay with the existing renewal workflow (coordinator follows up, manager proposes).
function dealerRenewalEnquiry(user, amcId, body = {}) {
  ensure();
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(String(amcId || ''));
  if (!a) fail(404, 'AMC contract not found');
  if (['renewed', 'cancelled'].includes(a.status)) fail(409, a.status === 'renewed' ? 'This AMC contract is already renewed' : 'A cancelled AMC contract cannot be renewed');
  const note = txt(body.note, 1000);
  const reused = openRenewal(a.id);
  const r = reused || startRenewal(a.id, user.id, false);
  const tag = `Dealer ${body.dealerName || ''} asked for renewal${note ? `: ${note}` : ''}`.slice(0, 1000);
  db.prepare('UPDATE amc_renewals SET customer_response = COALESCE(customer_response, ?), next_followup_date = COALESCE(next_followup_date, ?), updated_at = ? WHERE id = ?').run(tag, today(), Date.now(), r.id);
  audit(user.id, 'amc_renewal_dealer_enquiry', 'amc_renewal', r.id, { amc_id: a.id, dealer: body.dealerName || null, reused: !!reused });
  const st = stateOfAmc(a);
  core.ring(amcCoordinators(st), `amc-dealer-renew:${r.id}:${Date.now()}`, `AMC renewal enquiry from dealer: ${a.id}`, tag.slice(0, 240), a.lead_id);
  return { renewal_id: r.id, amc_id: a.id, reused: !!reused, status: (db.prepare('SELECT status FROM amc_renewals WHERE id = ?').get(r.id) || {}).status };
}
// Customer contact on a renewal: interest, objections / requests, response, next follow-up (+ communication entry).
function updateRenewal(user, amcId, body = {}) {
  guard(user); ensure();
  if (!can(user, 'amc_management', 'E')) fail(403, 'Renewal follow-up needs the AMC Edit right', { module: 'amc_management' });
  const c = contractFor(user, amcId);
  if (['renewed', 'cancelled'].includes(c.status)) fail(409, 'This contract is already renewed or cancelled');
  const interest = ['interested', 'not_interested', 'undecided'].includes(body.interest) ? body.interest : null;
  const summary = txt(body.summary, 2000);
  if (summary.length < 3) fail(400, 'Write what was discussed with the customer');
  const next = body.next_followup_date ? String(body.next_followup_date).slice(0, 10) : null;
  if (interest !== 'not_interested' && !next) fail(400, 'Choose the next follow-up date');
  let r = openRenewal(c.id) || startRenewal(c.id, user.id, false);
  const status = interest === 'not_interested' && ['following_up', 'proposal_returned'].includes(r.status) ? 'not_interested' : r.status;
  core.addComm(user, { entity_type: 'amc', entity_id: c.id, channel: body.channel || 'call', kind: 'renewal', summary, customer_response: body.customer_response || null, next_followup_date: next, contact_at: body.contact_at || null });
  db.prepare('UPDATE amc_renewals SET interest = COALESCE(?, interest), objections = COALESCE(?, objections), customer_response = COALESCE(?, customer_response), next_followup_date = ?, status = ?, updated_at = ? WHERE id = ?')
    .run(interest, txt(body.objections, 1000) || null, txt(body.customer_response, 1000) || null, next, status, Date.now(), r.id);
  audit(user.id, 'amc_renewal_followup', 'amc_renewal', r.id, { amc_id: c.id, interest, next_followup_date: next, status });
  r = db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(r.id);
  return { ok: true, renewal: renewalView(r) };
}
function requestProposal(user, amcId, body = {}) {
  guard(user); ensure();
  if (!can(user, 'amc_management', 'E')) fail(403, 'Requesting a proposal needs the AMC Edit right', { module: 'amc_management' });
  const c = contractFor(user, amcId);
  if (['renewed', 'cancelled'].includes(c.status)) fail(409, 'This contract is already renewed or cancelled');
  const note = txt(body.note, 1000);
  if (note.length < 5) fail(400, 'Write what the customer wants in the renewal (coverage, visits, budget)');
  const r = openRenewal(c.id) || startRenewal(c.id, user.id, false);
  if (['proposal_requested', 'proposal_submitted', 'approved', 'customer_accepted', 'forwarded'].includes(r.status)) fail(409, `A proposal is already ${RENEWAL_STATUS[r.status].toLowerCase()} for this contract`);
  db.prepare("UPDATE amc_renewals SET status = 'proposal_requested', request_note = ?, requested_by = ?, requested_at = ?, updated_at = ? WHERE id = ?").run(note, user.id, Date.now(), Date.now(), r.id);
  audit(user.id, 'amc_renewal_proposal_requested', 'amc_renewal', r.id, { amc_id: c.id, note });
  core.ring(preparersFor(c.state), `amc-prop-req:${r.id}:${Date.now()}`, `Renewal proposal needed: ${c.id}`, `${c.customer}: ${note}`.slice(0, 240), c.lead_id);
  return { ok: true, id: r.id, status: 'proposal_requested' };
}
// The terms of the present contract, read from the records: what an automatic renewal draft offers unless a manager changes
// them on purpose (21 Dec 2026, owner decision: "Do not silently change existing contract pricing or coverage").
function termsOf(a) {
  const t = db.prepare('SELECT amc_value, coverage, billing, visits_per_year, start_date, expiry_date FROM amc WHERE id = ?').get(a.id) || {};
  return { value: num(t.amc_value) > 0 ? num(t.amc_value) : null, coverage: t.coverage || null, billing: t.billing || null, visits_per_year: num(t.visits_per_year) || 4,
    duration_months: Math.min(60, Math.max(6, Math.round((num(t.expiry_date) - num(t.start_date)) / (30.44 * DAY)) || 12)) };
}
const TERM_LABEL = { value: 'Yearly value', coverage: 'Coverage', duration_months: 'Months', visits_per_year: 'Visits a year', billing: 'Billing' };
/** What differs from the present contract; nothing is compared with a term that was never recorded. */
function termChanges(now, next) {
  return Object.keys(TERM_LABEL).filter((k) => now[k] != null && next[k] != null && String(now[k]) !== String(next[k])).map((k) => ({ term: k, label: TERM_LABEL[k], from: now[k], to: next[k] }));
}
// Prepares the renewal (terms + value) and sends it for approval. The AMC Coordinator prepares it on the present terms; a new
// price, coverage, length, number of visits or billing is the Service Manager's / management's, with the reason written down.
function prepareProposal(user, renewalId, body = {}) {
  ensure();
  if (!mayPrepare(user)) fail(403, 'Renewals are prepared by the AMC Coordinator, the Service Manager or management', { code: 'AMC_PROPOSAL_PREPARER_ONLY' });
  const { r, a } = renewalFor(user, renewalId);
  if (!['proposal_requested', 'proposal_returned', 'following_up'].includes(r.status)) fail(409, `The renewal is ${RENEWAL_STATUS[r.status].toLowerCase()}`);
  const now = termsOf(a); const given = (k) => body[k] !== undefined && body[k] !== null && body[k] !== '';
  const value = given('value') ? Number(body.value) : now.value; const coverage = given('coverage') ? body.coverage : now.coverage;
  const months = Number(given('duration_months') ? body.duration_months : now.duration_months); const visits = Number(given('visits_per_year') ? body.visits_per_year : now.visits_per_year);
  const billing = given('billing') ? String(body.billing) : now.billing; const note = txt(body.note, 1000);
  const manager = mayManage(user);
  if (!manager && (now.value == null || !now.coverage)) fail(409, 'The present contract has no recorded value or coverage. Ask the Service Manager to prepare this renewal.', { code: 'AMC_TERMS_CHANGE_NEEDS_MANAGER' });
  if (!Number.isFinite(value) || value <= 0 || value > 1e8) fail(400, 'Give the renewal value in rupees');
  if (!COVERAGE[coverage]) fail(400, 'Choose the coverage');
  if (!Number.isInteger(months) || months < 6 || months > 60) fail(400, 'Duration is 6 to 60 months');
  if (!Number.isInteger(visits) || visits < 1 || visits > 12) fail(400, 'Visits a year is 1 to 12');
  if (billing && !['yearly_advance', 'half_yearly', 'quarterly'].includes(billing)) fail(400, 'Choose the billing');
  const changes = termChanges(now, { value, coverage, duration_months: months, visits_per_year: visits, billing });
  if (changes.length && !manager) fail(403, `Only the Service Manager or management changes the terms (${changes.map((c) => c.label.toLowerCase()).join(', ')})`, { code: 'AMC_TERMS_CHANGE_NEEDS_MANAGER' });
  if (changes.some((c) => ['value', 'coverage'].includes(c.term)) && note.length < 5) fail(400, 'Write why the price or coverage changes; the approver and the customer see the old and the new terms', { code: 'AMC_TERMS_CHANGE_REASON' });
  const start = given('start_date') ? String(body.start_date).slice(0, 10) : null;
  if (start && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start)))) fail(400, 'Give a valid start date');
  const block = amcRoutes().renewalBlock(a, start); if (block) fail(block.status, block.error, block.extra);
  const terms = { start_date: start, billing, payment_before_visit: manager && body.payment_before_visit !== undefined ? body.payment_before_visit : null, notes: txt(body.notes, 300) || null };
  const done = db.prepare(`UPDATE amc_renewals SET status = 'proposal_submitted', proposed_value = ?, proposed_coverage = ?, proposed_duration_months = ?, proposed_visits_per_year = ?, proposal_note = ?, prepared_by = ?, prepared_at = ?,
    approved_by = NULL, approved_at = NULL, approval_note = NULL, terms_json = ?, changes_json = ?, updated_at = ? WHERE id = ? AND status = ?`)
    .run(Math.round(value * 100) / 100, coverage, months, visits, note || null, user.id, Date.now(), JSON.stringify(terms), JSON.stringify(changes), Date.now(), r.id, r.status).changes;
  if (!done) fail(409, 'This renewal was just changed by someone else');
  audit(user.id, 'amc_renewal_proposal_prepared', 'amc_renewal', r.id, { amc_id: a.id, value, coverage, months, visits, changes });
  const st = stateOfAmc(a); const to = approversFor(st, user.id);
  core.ring(to, `amc-prop-appr:${r.id}:${Date.now()}`, `Renewal proposal to approve: ${a.id}`, `\u20b9${Math.round(value).toLocaleString('en-IN')} \u00b7 ${COVERAGE[coverage]} \u00b7 ${months} months \u00b7 ${visits} visits/yr${changes.length ? ` \u00b7 CHANGED: ${changes.map((c) => c.label.toLowerCase()).join(', ')}` : ' \u00b7 same terms'}`, a.lead_id);
  return { ok: true, status: 'proposal_submitted', changes, sent_to: to.length };
}
/**
 * POST /api/amc/:id/renew (21 Dec 2026, owner decision). Never renews by itself:
 *  - the customer's own salesperson raises a renewal request for the AMC desk;
 *  - the AMC desk / management prepare the renewal and send it for approval;
 *  - a renewal that is already approved and accepted by the customer is activated (safe to repeat).
 */
function renewEntry(user, a, body = {}) {
  ensure();
  const block = amcRoutes().renewalBlock(a, body.start_date ? String(body.start_date).slice(0, 10) : null); if (block) fail(block.status, block.error, block.extra);
  const open = openRenewal(a.id);
  if (open && ['customer_accepted', 'forwarded'].includes(open.status) && mayPrepare(user)) {
    const made = activateAccepted(open.id, user);
    return { status: 201, body: { ok: true, id: made.id, renewed_from_id: a.id, stage: 'active', visits_planned: made.visits, billing_instalments: made.bills } };
  }
  if (open && !['following_up', 'proposal_requested', 'proposal_returned'].includes(open.status)) fail(409, `The renewal ${open.id} is already in progress: ${RENEWAL_STATUS[open.status].toLowerCase()}`, { code: 'AMC_RENEWAL_OPEN', renewal_id: open.id });
  if (mayPrepare(user)) {
    const r = open || startRenewal(a.id, user.id, false);
    const out = prepareProposal(user, r.id, { value: body.amc_value, coverage: body.coverage, duration_months: body.duration_months, visits_per_year: body.visits_per_year, billing: body.billing,
      start_date: body.start_date, note: body.note || body.notes, notes: body.notes, payment_before_visit: body.payment_before_visit });
    return { status: 202, body: { ...out, renewal_id: r.id, stage: 'prepared', stage_label: 'Waiting for approval' } };
  }
  if (open && open.status === 'proposal_requested') fail(409, `A renewal request for this contract is already with the AMC desk (${open.id})`, { code: 'AMC_RENEWAL_OPEN', renewal_id: open.id });
  const r = open || startRenewal(a.id, user.id, false); const now = termsOf(a);
  const asked = termChanges(now, { value: body.amc_value ? Number(body.amc_value) : null, coverage: COVERAGE[body.coverage] ? body.coverage : null, duration_months: body.duration_months ? Number(body.duration_months) : null, visits_per_year: body.visits_per_year ? Number(body.visits_per_year) : null, billing: body.billing || null });
  const say = (c) => `${c.label}: ${c.term === 'coverage' ? COVERAGE[c.to] : c.to} (now ${c.term === 'coverage' ? COVERAGE[c.from] : c.from})`;
  const note = [txt(body.note || body.notes, 500), asked.length ? `Customer asks for ${asked.map(say).join('; ')}` : 'Same terms'].filter(Boolean).join('. ');
  db.prepare("UPDATE amc_renewals SET status = 'proposal_requested', request_note = ?, requested_by = ?, requested_at = ?, updated_at = ? WHERE id = ?").run(note, user.id, Date.now(), Date.now(), r.id);
  audit(user.id, 'amc_renewal_requested', 'amc_renewal', r.id, { amc_id: a.id, asked });
  const st = stateOfAmc(a); const to = [...new Set([...amcCoordinators(st), ...(asked.length ? preparersFor(st) : [])])];
  core.ring(to, `amc-renew-req:${r.id}:${Date.now()}`, `AMC renewal requested: ${a.id}`, `${user.name || 'The salesman'}: ${note}`.slice(0, 240), a.lead_id);
  return { status: 202, body: { ok: true, renewal_id: r.id, stage: 'requested', stage_label: 'With the AMC desk', draft: now, sent_to: to.length } };
}
/** Activates one approved, customer-accepted renewal; throws with the reason when a condition is missing. Safe to repeat. */
function activateAccepted(renewalId, user) {
  ensure();
  const r = db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(String(renewalId || ''));
  if (!r) fail(404, 'Renewal not found');
  if (!['customer_accepted', 'forwarded'].includes(r.status)) fail(409, 'The customer has not accepted an approved proposal');
  if (!r.approved_by) fail(409, 'This renewal was never approved', { code: 'AMC_RENEWAL_NEEDS_APPROVED_PROPOSAL' });
  if (!r.accepted_how || !r.accepted_ref) fail(400, 'Record how the customer accepted, with the reference, before the renewal is activated', { code: 'AMC_ACCEPTANCE_REQUIRED', accept_how: amcRoutes().AMC_ACCEPT_HOW });
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(r.amc_id); if (!a) fail(404, 'AMC contract not found');
  const t = JSON.parse(r.terms_json || '{}') || {};
  const made = amcRoutes().activateRenewal(user || null, a, { ...t, renewal_id: r.id, duration_months: r.proposed_duration_months, visits_per_year: r.proposed_visits_per_year, amc_value: r.proposed_value, coverage: r.proposed_coverage,
    approved_by: r.approved_by, approved_at: r.approved_at, accepted_how: r.accepted_how, accepted_ref: r.accepted_ref, accepted_at: r.customer_decided_at });
  if (made.block) fail(made.block.status, made.block.error, made.block.extra);
  markRenewed(a.id, made.id);
  return made;
}
function decideProposal(user, renewalId, body = {}) {
  ensure();
  if (!mayApprove(user)) fail(403, 'Approving a renewal proposal needs the AMC Approve right', { module: 'amc_management' });
  const { r, a } = renewalFor(user, renewalId);
  if (r.status !== 'proposal_submitted') fail(409, 'There is no proposal waiting for approval');
  if (Number(r.prepared_by) === Number(user.id)) fail(403, 'The person who prepared the proposal cannot approve it', { code: 'AMC_PROPOSAL_SELF_APPROVAL' });
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'return' ? 'proposal_returned' : null;
  if (!decision) fail(400, 'Approve or send back');
  const note = txt(body.note, 1000);
  if (decision === 'proposal_returned' && note.length < 5) fail(400, 'Say what to change');
  db.prepare('UPDATE amc_renewals SET status = ?, approved_by = ?, approved_at = ?, approval_note = ?, next_followup_date = ?, updated_at = ? WHERE id = ?')
    .run(decision, decision === 'approved' ? user.id : null, decision === 'approved' ? Date.now() : null, note || null, decision === 'approved' ? today() : r.next_followup_date, Date.now(), r.id);
  audit(user.id, decision === 'approved' ? 'amc_renewal_proposal_approved' : 'amc_renewal_proposal_returned', 'amc_renewal', r.id, { amc_id: a.id, note });
  const st = stateOfAmc(a);
  if (decision === 'approved') core.ring([...amcCoordinators(st), r.requested_by].filter(Boolean), `amc-prop-ok:${r.id}`, `Renewal proposal approved: ${a.id}`, 'Share it with the customer and record the decision.', a.lead_id);
  else core.ring([r.prepared_by], `amc-prop-back:${r.id}:${Date.now()}`, `Renewal proposal sent back: ${a.id}`, note, a.lead_id);
  return { ok: true, status: decision };
}
// The customer's answer. An acceptance needs how it was given and its reference; the renewal is then activated at once.
function customerDecision(user, renewalId, body = {}) {
  ensure(); if (!mayManage(user)) guard(user);
  if (!can(user, 'amc_management', 'E')) fail(403, 'Recording the customer decision needs the AMC Edit right', { module: 'amc_management' });
  const { r, a } = renewalFor(user, renewalId);
  if (r.status !== 'approved') fail(409, 'Only an approved proposal goes to the customer for a decision');
  const d = body.decision === 'accepted' ? 'customer_accepted' : body.decision === 'rejected' ? 'customer_rejected' : null;
  if (!d) fail(400, 'Choose accepted or rejected');
  const note = txt(body.note, 1000);
  if (d === 'customer_rejected' && note.length < 3) fail(400, 'Write why the customer rejected it');
  const acc = d === 'customer_accepted' ? amcRoutes().acceptanceFrom(body) : {};
  if (acc.error) fail(400, acc.error, { code: 'AMC_ACCEPTANCE_REQUIRED', accept_how: amcRoutes().AMC_ACCEPT_HOW });
  const done = db.prepare("UPDATE amc_renewals SET status = ?, customer_decision = ?, customer_note = ?, customer_decided_at = ?, accepted_how = ?, accepted_ref = ?, next_followup_date = NULL, updated_at = ? WHERE id = ? AND status = 'approved'")
    .run(d, body.decision, note || null, Date.now(), acc.how || null, acc.ref || null, Date.now(), r.id).changes;
  if (!done) fail(409, 'The customer decision is already recorded');
  core.addComm(user, { entity_type: 'amc', entity_id: a.id, channel: body.channel || 'call', kind: 'renewal', summary: `Customer ${body.decision} the renewal proposal${acc.ref ? ` (${amcRoutes().AMC_ACCEPT_HOW[acc.how]}: ${acc.ref})` : ''}${note ? `: ${note}` : ''}`, close_open_followups: true });
  audit(user.id, d === 'customer_accepted' ? 'amc_renewal_customer_accepted' : 'amc_renewal_customer_rejected', 'amc_renewal', r.id, { amc_id: a.id, note, accepted_how: acc.how || null });
  const st = stateOfAmc(a);
  core.ring([...preparersFor(st), r.prepared_by, r.requested_by].filter(Boolean), `amc-cust:${r.id}`, `Renewal ${body.decision === 'accepted' ? 'confirmed' : 'rejected'} by the customer: ${a.id}`, note || '', a.lead_id);
  if (d === 'customer_rejected') return { ok: true, status: d };
  try {
    const made = activateAccepted(r.id, user);
    return { ok: true, status: 'renewed', new_amc_id: made.id, visits_planned: made.visits, billing_instalments: made.bills };
  } catch (e) { // the acceptance is kept; the hourly job tries again and a manager can create the contract by hand
    console.error('[amc renewal]', r.id, e.message);
    core.ring(preparersFor(st), `amc-act:${r.id}:${Date.now()}`, `Renewal could not start: ${a.id}`, e.message, a.lead_id);
    return { ok: true, status: d, not_started: e.message };
  }
}
function forwardRenewal(user, renewalId, body = {}) {
  guard(user); ensure();
  const { r, a } = renewalFor(user, renewalId);
  if (r.status !== 'customer_accepted') fail(409, 'Forward after the customer accepts the approved proposal');
  db.prepare("UPDATE amc_renewals SET status = 'forwarded', forwarded_by = ?, forwarded_at = ?, updated_at = ? WHERE id = ?").run(user.id, Date.now(), Date.now(), r.id);
  audit(user.id, 'amc_renewal_forwarded', 'amc_renewal', r.id, { amc_id: a.id, note: txt(body.note, 500) || null });
  core.ring(preparersFor(stateOfAmc(a)), `amc-fwd:${r.id}`, `Create the renewal contract: ${a.id}`, `Customer accepted ₹${Math.round(num(r.proposed_value)).toLocaleString('en-IN')} (${COVERAGE[r.proposed_coverage]}). ${txt(body.note, 200)}`, a.lead_id);
  return { ok: true, status: 'forwarded' };
}
// Fallback for a renewal the customer accepted but that could not start by itself (or was accepted before 21 Dec 2026).
function finaliseRenewal(user, renewalId, body = {}) {
  ensure();
  if (!mayFinalise(user)) fail(403, 'The renewal contract is created by the Service Manager or management', { code: 'AMC_FINALISE_AUTHORISED_ONLY' });
  const { r, a } = renewalFor(user, renewalId);
  if (!['customer_accepted', 'forwarded'].includes(r.status)) fail(409, r.status === 'renewed' ? 'This renewal is already active' : 'The customer has not accepted an approved proposal');
  if (!r.accepted_ref && body.accepted_how) {
    const acc = amcRoutes().acceptanceFrom(body); if (acc.error) fail(400, acc.error, { code: 'AMC_ACCEPTANCE_REQUIRED' });
    db.prepare('UPDATE amc_renewals SET accepted_how = ?, accepted_ref = ?, updated_at = ? WHERE id = ?').run(acc.how, acc.ref, Date.now(), r.id);
    audit(user.id, 'amc_renewal_acceptance_recorded', 'amc_renewal', r.id, { amc_id: a.id, accepted_how: acc.how });
  }
  return { ok: true, new_amc_id: activateAccepted(r.id, user).id };
}
// Called by routes/amc.js after any renewal: the open renewal record for the old contract becomes "renewed".
function markRenewed(oldAmcId, newAmcId) {
  try { ensure(); const r = openRenewal(oldAmcId); if (r) db.prepare("UPDATE amc_renewals SET status = 'renewed', new_amc_id = ?, next_followup_date = NULL, updated_at = ? WHERE id = ?").run(newAmcId, Date.now(), r.id); } catch (_) { /* never block */ }
}
// The approved terms a coordinator must use when renewing through POST /api/amc/:id/renew (else refused).
function approvedTermsFor(amcId) {
  ensure();
  const r = db.prepare("SELECT * FROM amc_renewals WHERE amc_id = ? AND status IN ('customer_accepted','forwarded') AND approved_by IS NOT NULL ORDER BY created_at DESC LIMIT 1").get(amcId);
  return r ? { duration_months: r.proposed_duration_months, visits_per_year: r.proposed_visits_per_year, amc_value: r.proposed_value, coverage: r.proposed_coverage, renewal_id: r.id } : null;
}
// Proposals queue for preparers / approvers (Service Manager panel and the Super Admin).
function proposals(user, q = {}) {
  ensure();
  if (!(mayPrepare(user) || mayApprove(user) || mayPanel(user))) fail(403, 'No access to renewal proposals');
  const { amcVisible } = require('../routes/amc');
  const nm = names();
  const box = q.box || 'todo';
  const rows = db.prepare("SELECT r.*, a.lead_id, a.expiry_date, a.amc_value, a.coverage, a.visits_per_year, l.company, l.name AS lead_name, l.state FROM amc_renewals r JOIN amc a ON a.id = r.amc_id LEFT JOIN leads l ON l.id = a.lead_id ORDER BY r.updated_at DESC").all()
    .filter((r) => { const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(r.amc_id); try { return amcVisible(a, user); } catch (_) { return false; } })
    .filter((r) => (box === 'todo' ? ((mayPrepare(user) && ['proposal_requested', 'proposal_returned', 'customer_accepted', 'forwarded'].includes(r.status)) || (mayApprove(user) && r.status === 'proposal_submitted' && Number(r.prepared_by) !== Number(user.id))) : true))
    .map((r) => ({ ...renewalView(r, nm), customer: r.company || r.lead_name, state: r.state, expiry: istDay(r.expiry_date), current: { value: r.amc_value, coverage: COVERAGE[r.coverage] || null, frequency: r.visits_per_year } }));
  return { rows, can: { prepare: mayPrepare(user), approve: mayApprove(user), finalise: mayFinalise(user) }, coverage: COVERAGE };
}

/* ------------------------------------------------------------------ preventive maintenance */
function pm(user, q = {}) {
  guard(user);
  const { rows } = scoped(user, q);
  let v = visitRows(user, rows);
  if (q.card && VISIT_CARDS.has(q.card)) v = v.filter((x) => visitCard(q.card, x));
  else if (q.view === 'done') v = v.filter((x) => visitDone(x));
  else if (q.view !== 'all') v = v.filter((x) => visitOpen(x));
  if (q.from) v = v.filter((x) => x.planned && x.planned >= q.from);
  if (q.to) v = v.filter((x) => x.planned && x.planned <= q.to);
  return { rows: v.sort((a, b) => String(a.planned || '').localeCompare(String(b.planned || ''))), statuses: core.CONFIRM };
}
function visitFor(user, visitId) {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(String(visitId || ''));
  if (!v || !v.amc_id) fail(404, 'Maintenance visit not found');
  contractFor(user, v.amc_id);
  return v;
}
function confirmVisit(user, visitId, body = {}) {
  guard(user);
  if (!can(user, 'amc_management', 'E')) fail(403, 'Visit coordination needs the AMC Edit right', { module: 'amc_management' });
  const v = visitFor(user, visitId);
  if (!visitOpen(v)) fail(409, 'This visit is already completed or cancelled');
  return core.recordVisitConfirmation(user, { ...body, visit_id: v.id });
}
function createHandover(user, visitId, body = {}) {
  guard(user); ensure();
  if (!can(user, 'amc_management', 'E')) fail(403, 'Handing over needs the AMC Edit right', { module: 'amc_management' });
  const v = visitFor(user, visitId);
  if (!visitOpen(v)) fail(409, 'This visit is already completed or cancelled');
  const open = db.prepare("SELECT id FROM amc_pm_handovers WHERE visit_id = ? AND status != 'cancelled'").get(v.id);
  if (open) fail(409, `This visit is already with the Service Manager (${open.id})`, { code: 'HANDOVER_EXISTS' });
  const type = SERVICE_TYPES.find((s) => same(s, body.service_type)) || 'Preventive maintenance';
  const priority = ['low', 'normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const prev = db.prepare("SELECT * FROM service_visits WHERE amc_id = ? AND status = 'completed' AND id != ? ORDER BY scheduled_date DESC LIMIT 1").get(v.amc_id, v.id);
  const prevSummary = prev ? `${prev.id} on ${prev.visit_started_at ? istDay(prev.visit_started_at) : prev.scheduled_date}: ${txt(prev.action_taken || prev.summary_notes || prev.service_work_notes || 'no notes', 300)}` : 'No earlier maintenance visit';
  const conf = core.latestConfirmation('visit_id', v.id);
  const date = (conf && (conf.confirmed_date || conf.proposed_date)) || v.scheduled_date;
  const id = nextId('amc_pm_handovers', 'PMH-');
  db.prepare('INSERT INTO amc_pm_handovers (id, amc_id, visit_id, service_type, scheduled_date, priority, instructions, previous_summary, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?, \'submitted\', ?, ?)')
    .run(id, v.amc_id, v.id, type, date, priority, txt(body.instructions, 1000) || null, prevSummary, user.id, Date.now());
  audit(user.id, 'amc_pm_handover_created', 'amc_pm_handover', id, { amc_id: v.amc_id, visit_id: v.id, date, priority });
  const c = contractFor(user, v.amc_id);
  core.ring(core.managersFor(c.state), `amc-ho:${id}`, `Maintenance visit to arrange: ${v.id} (${c.id})`, `${c.customer} · ${date} · ${type}${body.instructions ? ` · ${txt(body.instructions, 120)}` : ''}`, c.lead_id);
  return { ok: true, id };
}
function handoverView(user, h, nm) {
  const n = nm || names();
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(h.visit_id) || {};
  const conf = core.latestConfirmation('visit_id', h.visit_id);
  const st = handoverStatus(h, v, conf);
  return { ...h, status: st, status_label: HANDOVER_STATUS[st], visit_status: v.status, engineer: v.owner_id ? n.get(Number(v.owner_id)) || null : null, created_by_name: n.get(Number(h.created_by)) || null, reviewed_by_name: n.get(Number(h.reviewed_by)) || null };
}
function handovers(user, q = {}) {
  ensure();
  const sm = !!user && (user.tier === 'service_manager' || isSA(user));
  if (!sm) guard(user);
  const { amcVisible } = require('../routes/amc');
  const nm = names();
  const rows = db.prepare('SELECT * FROM amc_pm_handovers ORDER BY created_at DESC').all()
    .filter((h) => { const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(h.amc_id); try { return a && amcVisible(a, user); } catch (_) { return false; } })
    .map((h) => { const x = handoverView(user, h, nm); const a = db.prepare('SELECT a.id, l.company, l.name FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.id = ?').get(h.amc_id) || {}; return { ...x, customer: a.company || a.name || h.amc_id }; });
  const st = q.hstatus;
  return { rows: st ? rows.filter((r) => r.status === st) : rows, statuses: HANDOVER_STATUS, can: { review: sm, assign: can(user, 'service_assignment', 'E') && !COORD_TIERS.includes(user.tier) } };
}
// Service Manager: takes the handover (under review) and may assign the engineer (Service Engineer Assignment right).
function reviewHandover(user, id, body = {}) {
  ensure();
  if (!(user.tier === 'service_manager' || isSA(user))) fail(403, 'The Service Manager reviews maintenance handovers');
  const h = db.prepare('SELECT * FROM amc_pm_handovers WHERE id = ?').get(String(id || ''));
  if (!h) fail(404, 'Handover not found');
  const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(h.amc_id);
  if (!a || !require('../routes/amc').amcVisible(a, user)) fail(404, 'Handover not found in your area');
  if (h.status === 'cancelled') fail(409, 'This handover is cancelled');
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(h.visit_id);
  let assigned = null;
  if (body.owner_id) {
    if (!can(user, 'service_assignment', 'E')) fail(403, 'Assigning Service Engineers needs the Service Engineer Assignment right', { module: 'service_assignment' });
    const eng = db.prepare("SELECT * FROM users WHERE id = ? AND tier = 'service_engineer' AND is_active = 1").get(Number(body.owner_id));
    if (!eng) fail(400, 'Choose an active Service Engineer');
    if (!isSA(user) && user.access_scope !== 'all_india' && user.state && !same(eng.state, user.state)) fail(403, 'Choose a Service Engineer in your state');
    db.prepare('UPDATE service_visits SET owner_id = ?, updated_at = ? WHERE id = ?').run(eng.id, Date.now(), v.id);
    core.ring([eng.id], `amc-ho-eng:${h.id}:${eng.id}`, `Maintenance visit assigned: ${v.id}`, `${h.amc_id} · ${h.scheduled_date || v.scheduled_date} · ${h.service_type}`, a.lead_id);
    audit(user.id, 'amc_visit_assigned', 'service_visit', v.id, { from: v.owner_id || null, to: eng.id, handover: h.id });
    assigned = eng.id;
  }
  db.prepare("UPDATE amc_pm_handovers SET status = 'under_review', reviewed_by = ?, reviewed_at = COALESCE(reviewed_at, ?), review_note = COALESCE(?, review_note) WHERE id = ?").run(user.id, Date.now(), txt(body.note, 500) || null, h.id);
  audit(user.id, 'amc_pm_handover_reviewed', 'amc_pm_handover', h.id, { assigned, note: txt(body.note, 500) || null });
  core.ring([h.created_by], `amc-ho-rev:${h.id}`, `Service Manager took the visit: ${h.visit_id}`, assigned ? 'Engineer assigned.' : (txt(body.note, 200) || 'Under review.'), a.lead_id);
  return { ok: true, status: handoverStatus(db.prepare('SELECT * FROM amc_pm_handovers WHERE id = ?').get(h.id), db.prepare('SELECT * FROM service_visits WHERE id = ?').get(v.id), core.latestConfirmation('visit_id', v.id)) };
}
// Ask the engineer / Service Manager for an update on a visit (once a day per visit). No report edits here.
function requestUpdate(user, visitId, body = {}) {
  guard(user);
  const v = visitFor(user, visitId);
  const c = contractFor(user, v.amc_id);
  const note = txt(body.note, 500) || 'Please update the visit status / report.';
  const to = [v.owner_id, ...core.managersFor(c.state)].filter(Boolean);
  const sent = core.ringOnce(to, `amc-upd:${v.id}:${today()}`, `Update requested: ${v.id} (${c.customer})`, note, c.lead_id);
  core.addComm(user, { entity_type: 'visit', entity_id: v.id, channel: 'internal', kind: 'update_request', summary: note, close_open_followups: false });
  audit(user.id, 'amc_visit_update_requested', 'service_visit', v.id, { note });
  return { ok: true, sent, already: sent === 0 };
}

/* ------------------------------------------------------------------ follow-ups */
function followups(user, q = {}) {
  guard(user);
  const t = today();
  const { rows } = scoped(user, q);
  const visits = visitRows(user, rows);
  const list = [];
  const item = (kind, label, ref, c, due, extra = {}) => ({ kind, label, ref, amc_id: c.id || c.amc_id, customer: c.customer, phone: c.phone, due, overdue: !!due && due < t, due_today: due === t, ...extra });
  rows.forEach((c) => {
    if (c.in_window && !c.renewal) list.push(item('renewal', 'Renewal: first contact', c.id, c, t));
    if (c.renewal && OPEN_RENEWAL.includes(c.renewal.status) && c.renewal.next_followup_date) list.push(item('renewal', `Renewal follow-up (${c.renewal.label})`, c.renewal.id, c, c.renewal.next_followup_date));
    if (c.renewal && c.renewal.status === 'approved') list.push(item('response', 'Customer decision on the approved proposal', c.renewal.id, c, c.renewal.next_followup_date || t));
    if (c.renewal && c.renewal.status === 'proposal_submitted') list.push(item('proposal', 'Proposal waiting for approval', c.renewal.id, c, null));
  });
  visits.forEach((v) => {
    if (visitOpen(v) && !v.confirmed && v.planned && v.planned <= istDay(Date.now() + 14 * DAY)) list.push(item('visit_confirm', `Confirm visit ${v.number}/${v.of} with the customer`, v.id, v, v.planned > t ? istDay(Date.parse(`${v.planned}T00:00:00Z`) - 3 * DAY) : t));
    if (v.overdue) list.push(item('overdue', `Maintenance visit overdue (${v.planned})`, v.id, v, v.planned));
    if (v.report_pending) list.push(item('report', 'Engineer report pending', v.id, v, null));
  });
  core.openFollowups(user, 'amc').forEach((f) => { const c = rows.find((x) => x.id === f.entity_id); if (c && !(c.renewal && c.renewal.next_followup_date === f.due)) list.push(item('update', `Follow-up: ${txt(f.summary, 80)}`, c.id, c, f.due, { followup_id: f.id })); });
  core.openFollowups(user, 'visit').forEach((f) => { const v = visits.find((x) => x.id === f.entity_id); if (v) list.push(item('update', `Visit follow-up: ${txt(f.summary, 80)}`, v.id, v, f.due, { followup_id: f.id })); });
  list.sort((a, b) => (b.overdue - a.overdue) || String(a.due || '9').localeCompare(String(b.due || '9')));
  const kinds = { renewal: 'Renewal follow-ups', response: 'Customer response pending', proposal: 'Proposals awaiting approval', visit_confirm: 'Visit confirmation pending', overdue: 'Visits overdue', report: 'Service reports pending', update: 'Other follow-ups' };
  return { items: q.kind ? list.filter((x) => x.kind === q.kind) : list, kinds, counts: Object.fromEntries(Object.keys(kinds).map((k) => [k, list.filter((x) => x.kind === k).length])) };
}

/* ------------------------------------------------------------------ reports */
const REPORTS = { active: 'Active AMC contracts', expiring: 'Expiring AMC contracts', expired: 'Expired contracts', renewal_followups: 'Renewal follow-up report', conversion: 'Renewal conversion report', pm_schedule: 'Preventive maintenance schedule', pm_completed: 'Completed maintenance visits', pm_overdue: 'Overdue maintenance visits', customer: 'Customer-wise AMC history', branch: 'Branch-wise AMC report', confirmation: 'Pending customer confirmation report' };
function report(user, q = {}) {
  guard(user);
  const kind = REPORTS[q.kind] ? q.kind : 'active';
  const rg = core.range({ ...q, period: q.period || 'month' });
  const { rows } = scoped(user, q);
  const visits = visitRows(user, rows);
  const inR = (d) => d && d >= rg.from && d <= rg.to;
  const base = (c) => ({ contract: c.id, customer: c.customer, phone: c.phone, state: c.state, branch: c.branch, machine: c.machine, serial: c.serial, start: c.start, expiry: c.expiry, days_left: c.days_left, coverage: c.coverage_label, visits_done: c.visits_done, visits_pending: c.visits_pending, status: c.status });
  const vbase = (v) => ({ visit: v.id, contract: v.amc_id, customer: v.customer, machine: v.machine, number: `${v.number}/${v.of}`, planned: v.planned, actual: v.actual, engineer: v.engineer, status: v.status, confirmation: v.confirmation ? v.confirmation.label : '', report: v.report });
  let columns; let out;
  const rv = renewals(user, q).rows;
  switch (kind) {
    case 'expiring': columns = ['contract', 'customer', 'phone', 'state', 'expiry', 'days_left', 'coverage', 'status']; out = rows.filter((c) => (c.status === 'active' || c.status === 'expiring') && c.in_window).map(base); break;
    case 'expired': columns = ['contract', 'customer', 'phone', 'state', 'expiry', 'days_left', 'status']; out = rows.filter((c) => c.status === 'expired').map(base); break;
    case 'renewal_followups': columns = ['contract', 'customer', 'expiry', 'renewal_status', 'next_followup', 'last_contact', 'customer_response']; out = rv.map((r) => ({ contract: r.contract, customer: r.customer, expiry: r.expiry, renewal_status: r.renewal ? r.renewal.status_label : 'Not started', next_followup: r.next_followup_date || '', last_contact: r.last_comm ? istDay(r.last_comm.at) : '', customer_response: r.customer_response || '' })); break;
    case 'conversion': {
      columns = ['month', 'contracts_due', 'renewed_or_accepted', 'rejected_or_not_interested', 'open'];
      const m = new Map();
      rows.filter((c) => c.status !== 'cancelled' && inR(c.expiry)).forEach((c) => { const k = c.expiry.slice(0, 7); if (!m.has(k)) m.set(k, { month: k, contracts_due: 0, renewed_or_accepted: 0, rejected_or_not_interested: 0, open: 0 }); const x = m.get(k); x.contracts_due++; const s = c.status === 'renewed' ? 'renewed' : c.renewal && c.renewal.status; if (['renewed', 'customer_accepted', 'forwarded'].includes(s)) x.renewed_or_accepted++; else if (['customer_rejected', 'not_interested'].includes(s)) x.rejected_or_not_interested++; else x.open++; });
      out = [...m.values()].sort((a, b) => a.month.localeCompare(b.month)); break;
    }
    case 'pm_schedule': columns = ['visit', 'contract', 'customer', 'machine', 'number', 'planned', 'engineer', 'status', 'confirmation']; out = visits.filter((v) => visitOpen(v) && inR(v.planned)).map(vbase); break;
    case 'pm_completed': columns = ['visit', 'contract', 'customer', 'machine', 'number', 'planned', 'actual', 'engineer', 'report']; out = visits.filter((v) => visitDone(v) && inR(v.actual || v.planned)).map(vbase); break;
    case 'pm_overdue': columns = ['visit', 'contract', 'customer', 'machine', 'number', 'planned', 'engineer', 'status']; out = visits.filter((v) => v.overdue).map(vbase); break;
    case 'customer': { columns = ['customer', 'phone', 'contracts', 'active', 'visits_done', 'visits_pending', 'latest_expiry']; const m = new Map(); rows.forEach((c) => { const k = c.lead_id || c.customer; if (!m.has(k)) m.set(k, { customer: c.customer, phone: c.phone, contracts: 0, active: 0, visits_done: 0, visits_pending: 0, latest_expiry: c.expiry }); const x = m.get(k); x.contracts++; if (['active', 'expiring'].includes(c.status)) x.active++; x.visits_done += c.visits_done; x.visits_pending += c.visits_pending; if (c.expiry > x.latest_expiry) x.latest_expiry = c.expiry; }); out = [...m.values()].sort((a, b) => b.contracts - a.contracts); break; }
    case 'branch': { columns = ['branch', 'state', 'active', 'expiring', 'expired', 'renewed', 'visits_done', 'visits_overdue']; const m = new Map(); rows.forEach((c) => { const k = `${c.branch}|${c.state}`; if (!m.has(k)) m.set(k, { branch: c.branch || '(none)', state: c.state || '', active: 0, expiring: 0, expired: 0, renewed: 0, visits_done: 0, visits_overdue: 0 }); const x = m.get(k); if (x[c.status] != null) x[c.status]++; x.visits_done += c.visits_done; x.visits_overdue += c.visits_overdue; }); out = [...m.values()]; break; }
    case 'confirmation': columns = ['type', 'ref', 'contract', 'customer', 'date', 'waiting_for']; out = [
      ...visits.filter((v) => visitCard('confirm', v)).map((v) => ({ type: 'Visit', ref: v.id, contract: v.amc_id, customer: v.customer, date: v.planned, waiting_for: 'Visit date confirmation' })),
      ...rows.filter((c) => contractCard('confirm_renewal', c)).map((c) => ({ type: 'Renewal', ref: c.renewal.id, contract: c.id, customer: c.customer, date: c.expiry, waiting_for: 'Decision on the approved proposal' })),
    ]; break;
    default: columns = ['contract', 'customer', 'phone', 'state', 'machine', 'serial', 'start', 'expiry', 'coverage', 'visits_done', 'visits_pending', 'status']; out = rows.filter((c) => ['active', 'expiring'].includes(c.status)).map(base);
  }
  return { kind, title: REPORTS[kind], range: rg, columns, rows: out, can_export: can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X') };
}
function reportCsv(user, q = {}) {
  guard(user);
  if (!(can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X'))) fail(403, 'Exporting needs the Export right on AMC or reports', { module: 'amc_management' });
  const r = report(user, q);
  audit(user.id, 'amc_report_exported', 'report', r.kind, { from: r.range.from, to: r.range.to, rows: r.rows.length, panel: 'amc_coordinator' });
  return { filename: `amc-${r.kind}-${r.range.from}-to-${r.range.to}.csv`, csv: core.toCsv(r.columns, r.rows) };
}

/* ------------------------------------------------------------------ hourly sweep */
// Expiry reminders once per contract and reminder period (Super Admin periods), renewal follow-up records created for
// contracts entering the window, follow-ups due, proposals waiting, maintenance due / confirmation / overdue, reports
// pending and Service Manager handovers not taken. Each notice once (core once-keys).
function runAmcCoordinatorSweep() {
  ensure();
  const rules = core.getRules();
  const t = today(); let sent = 0; let started = 0;
  const people = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'amc_coordinator'").all();
  const seenRenewal = new Set();
  for (const u of people) {
    let rows; try { rows = contractRows(u); } catch (_) { continue; }
    const ring = (key, title, msg, lead) => { sent += core.ringOnce([u.id], `ac:${key}`, title, msg, lead); };
    rows.forEach((c) => {
      if (c.status === 'expired') ring(`exp:${c.id}:expired`, `AMC expired: ${c.id}`, `${c.customer}: expired on ${c.expiry}. Follow up the renewal.`, c.lead_id);
      else if (c.period) ring(`exp:${c.id}:${c.period}`, `AMC expiring in ${c.period} days or less: ${c.id}`, `${c.customer}: expires on ${c.expiry} (${c.days_left} days).`, c.lead_id);
      if ((c.period || c.status === 'expired') && !c.renewal && !seenRenewal.has(c.id)) { const nr = startRenewal(c.id, null, true); seenRenewal.add(c.id); started++; amcCoordinators(c.state).forEach((id) => core.once(`ac:rfu:${nr.id}:${nr.next_followup_date}:${id}`)); } // the expiry notice above already announced today's follow-up
      if (c.renewal && OPEN_RENEWAL.includes(c.renewal.status) && c.renewal.next_followup_date && c.renewal.next_followup_date <= t) ring(`rfu:${c.renewal.id}:${c.renewal.next_followup_date}`, `Renewal follow-up due: ${c.id}`, `${c.customer}: ${c.renewal.label}.`, c.lead_id);
      if (c.renewal && c.renewal.status === 'approved') { const r = db.prepare('SELECT approved_at FROM amc_renewals WHERE id = ?').get(c.renewal.id); if (r && Date.now() - num(r.approved_at) > 3 * DAY) ring(`resp:${c.renewal.id}`, `Customer response pending: ${c.id}`, `${c.customer} has not decided on the approved renewal proposal.`, c.lead_id); }
    });
    visitRows(u, rows).forEach((v) => {
      if (v.due && v.planned <= istDay(Date.now() + rules.amc_visit_notice_days * DAY)) ring(`pmdue:${v.id}`, `Maintenance visit due: ${v.id}`, `${v.customer}: visit ${v.number}/${v.of} on ${v.planned}.`);
      if (visitOpen(v) && !v.confirmed && v.planned && v.planned <= istDay(Date.now() + 3 * DAY)) ring(`vconf:${v.id}:${v.planned}`, `Confirm the visit with the customer: ${v.id}`, `${v.customer}: ${v.planned} not confirmed.`);
      if (v.overdue) ring(`pmover:${v.id}`, `Maintenance visit overdue: ${v.id}`, `${v.customer}: planned ${v.planned}.`);
      if (v.report_pending) ring(`rep:${v.id}`, `Service report pending: ${v.id}`, `${v.engineer || 'The engineer'} has not written the report for ${v.customer}.`);
    });
  }
  // 21 Dec 2026 (owner decision): a draft for every contract in the window, also where no coordinator is active, and an
  // accepted renewal that could not start at once is tried again.
  contractRows({ id: 0, role: 'admin', tier: 'super_admin' }).forEach((c) => { if ((c.period || c.status === 'expired') && !latestRenewal(c.id)) { startRenewal(c.id, null, true); started++; } });
  let activated = 0;
  db.prepare("SELECT id FROM amc_renewals WHERE status IN ('customer_accepted','forwarded') AND approved_by IS NOT NULL AND accepted_ref IS NOT NULL").all()
    .forEach((r) => { try { activateAccepted(r.id, null); activated++; } catch (_) { /* the manager was told when it was accepted */ } });
  // Approvers: proposals waiting; Service Managers: handovers not taken within a day.
  db.prepare("SELECT r.*, a.lead_id FROM amc_renewals r JOIN amc a ON a.id = r.amc_id WHERE r.status = 'proposal_submitted'").all().forEach((r) => {
    const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(r.amc_id);
    sent += core.ringOnce(approversFor(stateOfAmc(a), r.prepared_by), `ac:appr:${r.id}:${r.prepared_at}`, `Renewal proposal awaiting approval: ${r.amc_id}`, `₹${Math.round(num(r.proposed_value)).toLocaleString('en-IN')} · ${COVERAGE[r.proposed_coverage] || ''}`, r.lead_id);
  });
  db.prepare("SELECT * FROM amc_pm_handovers WHERE status = 'submitted' AND reviewed_at IS NULL AND created_at < ?").all(Date.now() - DAY).forEach((h) => {
    const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(h.amc_id); if (!a) return;
    sent += core.ringOnce(core.managersFor(stateOfAmc(a)), `ac:smact:${h.id}`, `Service Manager action required: ${h.visit_id}`, `Maintenance handover ${h.id} (${h.amc_id}) is waiting since ${istDay(h.created_at)}.`, a.lead_id);
  });
  return { coordinators: people.length, sent, renewals_started: started, renewals_activated: activated };
}

module.exports = {
  CARDS, REPORTS, RENEWAL_STATUS, HANDOVER_STATUS, COVERAGE, mayPrepare, mayApprove,
  dashboard, contracts, contractDetail, saveCoordination, expiry, renewals, updateRenewal, requestProposal, prepareProposal, decideProposal,
  customerDecision, forwardRenewal, finaliseRenewal, markRenewed, approvedTermsFor, proposals, pm, confirmVisit, createHandover, handovers, reviewHandover,
  requestUpdate, followups, report, reportCsv, runAmcCoordinatorSweep, ensure, dealerRenewalEnquiry, OPEN_RENEWAL, renewEntry, activateAccepted,
  // 12 Dec 2026 (three-panel completion): read helpers for services/amc-coordinator-ext.js
  contractRows, visitRows, applyFilters, contractCard, visitCard, VISIT_CARDS, guard, mayPanel,
};
