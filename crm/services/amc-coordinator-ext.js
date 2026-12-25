'use strict';

/**
 * AMC Coordinator panel - completion layer (three-panel brief, 12 Dec 2026).
 *
 * Builds on services/amc-coordinator-panel.js (contracts, expiry, renewals, proposals, preventive maintenance,
 * handovers, follow-ups, reports) and the shared service core. Adds the 12 brief dashboard cards and charts, the AMC
 * request registration / validation queue (requests stay in amc_requests; converting / declining uses the existing
 * /api/amc/requests/:id/convert and /decline), quotations and approvals views, maintenance visit tracking, exception
 * queues, customer / machine AMC history and extra reports.
 *
 * Renewal is never automatic: a renewal contract is only created by an authorised person on approved terms
 * (existing finaliseRenewal / renewHandler). Reminder periods come from the service rules (amc_reminder_days).
 *
 * New records: app_settings 'amc_panel_rules' (Super Admin settings), and rows in request_type_corrections (shared with
 * the Support Coordinator layer) when a coordinator says a request is really service / sales.
 */
const db = require('../db');
const core = require('./service-ops-core');
const base = require('./amc-coordinator-panel');

const { num, txt, fail, same, isSA, istDay, today, can, audit, names, DAY } = core;
const guard = base.guard;

/* ------------------------------------------------------------------ panel rules (Super Admin) */
const RULES_KEY = 'amc_panel_rules';
const DEFAULT_RULES = {
  request_overdue_days: 2,         // a new AMC request not handled in this many days is an exception
  proposal_overdue_days: 3,        // a renewal proposal waiting to be prepared / approved this long is an exception
  renewal_followup_gap_days: 7,    // a contract in the renewal window with no contact for this many days is an exception
  pm_confirm_days: 3,              // a maintenance visit within this many days without customer confirmation is an exception
  history_years: 5,
  // 21 Dec 2026 (owner decision C): an overdue maintenance visit is never moved automatically. From the first day overdue
  // the engineer and the AMC Coordinator are reminded; the Service Manager after these days; State Head and Super Admin after.
  visit_overdue_manager_days: 1,
  visit_overdue_top_days: 3,
  // 21 Dec 2026 (2.11 payments): an unpaid AMC instalment goes to the Service Manager and Super Admin after these days;
  // payment_holds_pm 1 = an engineer cannot start a maintenance visit while an instalment is past due (default 0 = off).
  payment_escalate_days: 15,
  payment_holds_pm: 0,
};
const LIMITS = { request_overdue_days: [1, 60], proposal_overdue_days: [1, 60], renewal_followup_gap_days: [1, 90], pm_confirm_days: [1, 30], history_years: [1, 15],
  visit_overdue_manager_days: [0, 30], visit_overdue_top_days: [1, 60], payment_escalate_days: [1, 90], payment_holds_pm: [0, 1] };
function getRules() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch (_) { saved = {}; }
  return { ...DEFAULT_RULES, ...saved };
}
function saveRules(user, body = {}) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the AMC Coordinator settings');
  const cur = getRules(); const next = { ...cur };
  Object.entries(LIMITS).forEach(([k, [lo, hi]]) => {
    if (body[k] === undefined || body[k] === '') return;
    const n = Number(body[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) fail(400, `${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`);
    next[k] = Math.round(n);
  });
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(RULES_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user.id, 'amc_panel_rules_saved', 'settings', RULES_KEY, { before: cur, after: next });
  return getRules();
}

let ready = false;
function ensure() {
  if (ready) return; base.ensure();
  require('../routes/amc').ensureAmcRequests();
  // Validation by the coordinator is kept on the request itself (additive columns).
  { const cols = db.prepare('PRAGMA table_info(amc_requests)').all().map((c) => c.name); [['validated_by', 'INTEGER'], ['validated_at', 'INTEGER'], ['validation_note', 'TEXT']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc_requests ADD COLUMN ${c} ${t}`); }); }
  db.exec(`CREATE TABLE IF NOT EXISTS request_type_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, from_type TEXT NOT NULL, to_type TEXT NOT NULL,
    reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent', decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
    raised_by INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
  ready = true;
}
const page = (rows, q) => { const p = Math.max(1, Number(q.page) || 1); const size = Math.min(100, Math.max(10, Number(q.size) || 25)); return { total: rows.length, page: p, size, rows: rows.slice((p - 1) * size, p * size) }; };

/* ------------------------------------------------------------------ AMC requests (registration + validation) */
const REQ_STATUS = { pending: 'Waiting for the AMC desk', converted: 'Contract created', declined: 'Declined' };
function requestRows(user, q = {}) {
  ensure();
  const { visibleLeadsFilter } = require('../routes/leads');
  const nm = names();
  const amcR = require('../routes/amc'); amcR.ensureAmcStages(); // 21 Dec 2026 (D8): prepared → approved → customer accepted → active
  const all = db.prepare(`SELECT r.*, l.name AS lead_name, l.company, l.phone, l.city, l.state AS lead_state, l.owner_id AS lead_owner FROM amc_requests r JOIN leads l ON l.id = r.lead_id ORDER BY r.created_at DESC`).all()
    .filter((r) => isSA(user) || user.access_scope === 'all_india' || same(r.state || r.lead_state, user.state) || visibleLeadsFilter([{ id: r.lead_id, state: r.lead_state, owner_id: r.lead_owner }], user).length > 0);
  const activeOn = db.prepare("SELECT id, expiry_date FROM amc WHERE order_id = ? AND status NOT IN ('cancelled','renewed') ORDER BY expiry_date DESC LIMIT 1");
  const corr = new Map(db.prepare("SELECT entity_id, to_type FROM request_type_corrections WHERE entity_type = 'amc_request' AND status = 'sent'").all().map((x) => [x.entity_id, x.to_type]));
  let rows = all.map((r) => {
    const act = r.order_id ? activeOn.get(r.order_id) : null;
    const activeAmc = act && num(act.expiry_date) > Date.now() ? act.id : null;
    const missing = []; if (!r.order_id) missing.push('machine / order'); if (!r.phone) missing.push('phone'); if (!r.machine) missing.push('machine name');
    return { id: r.id, lead_id: r.lead_id, order_id: r.order_id, customer: r.company || r.lead_name, phone: r.phone, city: r.city, state: r.state || r.lead_state, machine: r.machine,
      coverage: r.coverage, visits_per_year: r.visits_per_year, duration_months: r.duration_months, value: r.amc_value, notes: r.notes,
      status: r.status, status_label: (r.status === 'pending' && amcR.AMC_STAGE[r.stage]) || REQ_STATUS[r.status] || r.status, stage: r.status === 'pending' ? (r.stage || null) : null,
      can_approve: r.status === 'pending' && r.stage === 'prepared' && Number(r.prepared_by) !== Number(user.id) && amcR.canApproveAmc(user, r.state || r.lead_state), approval_note: r.approval_note || null, requested_by: nm.get(Number(r.requested_by)) || null, created_at: r.created_at,
      age_days: Math.floor((Date.now() - num(r.created_at)) / DAY), amc_id: r.amc_id, decided_by: nm.get(Number(r.decided_by)) || null, decision_note: r.decision_note,
      active_amc: activeAmc, missing, validated: !!r.validated_at, validated_by: nm.get(Number(r.validated_by)) || null, validation_note: r.validation_note || null, type_correction: corr.get(r.id) || null };
  });
  if (q.state) rows = rows.filter((r) => same(r.state, q.state));
  if (q.search) { const s = String(q.search).toLowerCase(); rows = rows.filter((r) => [r.id, r.customer, r.phone, r.machine].some((v) => String(v || '').toLowerCase().includes(s))); }
  return rows;
}
// Enquiries the shared intake (or Inside Sales' request-type check) marked as AMC (intake-workflow markAmc: request_type
// 'amc'). They used to wait in the Enquiry Desk's AMC queue; since Service and AMC left Inside Sales (12 Dec 2026) they are
// listed here until the coordinator records what was done (or sends one back for request-type checking).
function intakeRows(user, q = {}) {
  const { visibleLeadsFilter } = require('../routes/leads');
  let rows = db.prepare("SELECT * FROM leads WHERE request_type = 'amc' AND COALESCE(routing_status,'') <> 'handled' AND COALESCE(status,'') NOT IN ('won','lost','closed') ORDER BY created_at ASC LIMIT 1000").all()
    .filter((l) => isSA(user) || user.access_scope === 'all_india' || same(l.state, user.state) || visibleLeadsFilter([l], user).length > 0)
    .map((l) => ({ id: l.id, lead_id: l.id, kind: 'intake', customer: l.company || l.name || l.id, contact: l.name, phone: l.phone, email: l.email, city: l.city, state: l.state, source: l.source,
      product: l.product, note: l.routing_note || l.notes || null, created_at: num(l.created_at), age_days: Math.floor((Date.now() - num(l.created_at)) / DAY) }));
  if (q.state) rows = rows.filter((r) => same(r.state, q.state));
  if (q.search) { const s = String(q.search).toLowerCase(); rows = rows.filter((r) => [r.id, r.customer, r.contact, r.phone, r.product].some((v) => String(v || '').toLowerCase().includes(s))); }
  return rows;
}
function intakeFor(user, id) {
  const r = intakeRows(user, {}).find((x) => x.id === String(id || ''));
  if (!r) fail(404, 'AMC enquiry not found in your area (or already handled)');
  return r;
}
// The coordinator records what was done with an intake enquiry (e.g. "AMC request AMR-0007 registered", "customer has no
// machine from us, told them"). Kept on the enquiry (routing note) and in the audit log; the enquiry itself is never deleted.
function intakeHandled(user, id, body = {}) {
  guard(user); ensure();
  if (!(isSA(user) || can(user, 'amc_management', 'E'))) fail(403, 'Handling AMC enquiries needs the AMC Edit right', { module: 'amc_management' });
  const r = intakeFor(user, id);
  const note = txt(body.note, 500); if (note.length < 5) fail(400, 'Write what was done (for example the AMC request number or what the customer was told)');
  const ref = txt(body.amc_request_id, 30) || null;
  if (ref && !db.prepare('SELECT 1 FROM amc_requests WHERE id = ?').get(ref)) fail(400, `AMC request ${ref} does not exist`);
  db.prepare("UPDATE leads SET routing_status = 'handled', routing_note = ?, routed_ref = COALESCE(?, routed_ref) WHERE id = ? AND request_type = 'amc'").run(note, ref, r.id);
  audit(user.id, 'amc_intake_handled', 'lead', r.id, { note, amc_request_id: ref });
  return { ok: true };
}
// Not an AMC enquiry: back to the Request Type Verification queue (Inside Sales chooses Sales, Service or AMC), with the reason.
function intakeNotAmc(user, id, body = {}) {
  guard(user); ensure();
  if (!(isSA(user) || can(user, 'amc_management', 'E'))) fail(403, 'Correcting the request type needs the AMC Edit right', { module: 'amc_management' });
  const r = intakeFor(user, id);
  const reason = txt(body.reason, 300); if (reason.length < 5) fail(400, 'Write why this is not an AMC enquiry');
  const intake = require('./intake-workflow');
  intake.markReview(r.id, `Sent back by the AMC desk: ${reason}`);
  if (db.prepare('SELECT request_type FROM leads WHERE id = ?').get(r.id).request_type !== 'review') fail(409, 'This enquiry already has an owner; ask the owner to correct it');
  audit(user.id, 'request_type_correction', 'lead', r.id, { from: 'amc', to: 'review', reason });
  return { ok: true };
}
function requests(user, q = {}) {
  guard(user); ensure();
  if (q.tab === 'intake') {
    const rows = intakeRows(user, q); const all = requestRows(user, {});
    return { tab: 'intake', statuses: REQ_STATUS, counts: { intake: rows.length, pending: all.filter((r) => r.status === 'pending').length, converted: all.filter((r) => r.status === 'converted').length, declined: all.filter((r) => r.status === 'declined').length, all: all.length },
      can: { convert: isSA(user) || can(user, 'amc_management', 'C') || can(user, 'amc_management', 'E'), validate: can(user, 'amc_management', 'E') || isSA(user) }, ...page(rows, q) };
  }
  const all = requestRows(user, q);
  const tab = ['pending', 'converted', 'declined', 'all'].includes(q.tab) ? q.tab : 'pending';
  const pick = tab === 'all' ? all : all.filter((r) => r.status === tab);
  return { tab, statuses: REQ_STATUS, counts: { intake: intakeRows(user, {}).length, pending: all.filter((r) => r.status === 'pending').length, converted: all.filter((r) => r.status === 'converted').length, declined: all.filter((r) => r.status === 'declined').length, all: all.length },
    can: { convert: isSA(user) || can(user, 'amc_management', 'C') || can(user, 'amc_management', 'E'), validate: can(user, 'amc_management', 'E') || isSA(user) }, ...page(pick, q) };
}
function requestFor(user, id) {
  const r = requestRows(user, {}).find((x) => x.id === String(id || ''));
  if (!r) fail(404, 'AMC request not found in your area');
  return r;
}
// Validation: what was checked (customer, machine, existing AMC / warranty). Recorded in the communication log.
function validateRequest(user, id, body = {}) {
  guard(user); ensure();
  if (!(isSA(user) || can(user, 'amc_management', 'E'))) fail(403, 'Validating AMC requests needs the AMC Edit right', { module: 'amc_management' });
  const r = requestFor(user, id);
  if (r.status !== 'pending') fail(409, 'This request is already handled');
  if (r.validated) return { ok: true, already: true };
  const note = txt(body.note, 500); if (note.length < 3) fail(400, 'Write what was checked (customer, machine, existing AMC / warranty)');
  db.prepare('UPDATE amc_requests SET validated_by = ?, validated_at = ?, validation_note = ? WHERE id = ? AND validated_at IS NULL').run(user.id, Date.now(), note, r.id);
  audit(user.id, 'amc_request_validated', 'amc_request', r.id, { note, active_amc: r.active_amc });
  return { ok: true };
}
function correctRequestType(user, id, body = {}) {
  guard(user); ensure();
  if (!(isSA(user) || can(user, 'amc_management', 'E'))) fail(403, 'Correcting the request type needs the AMC Edit right', { module: 'amc_management' });
  const r = requestFor(user, id);
  if (r.status !== 'pending') fail(409, 'This request is already handled');
  const to = ['service', 'sales'].includes(body.to_type) ? body.to_type : null; if (!to) fail(400, 'Choose Service or Sales');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Write why this is not an AMC request');
  if (r.type_correction) fail(409, 'A request-type correction is already waiting for this request');
  const info = db.prepare('INSERT INTO request_type_corrections (entity_type, entity_id, from_type, to_type, reason, raised_by, created_at) VALUES (?,?,?,?,?,?,?)').run('amc_request', r.id, 'amc', to, reason, user.id, Date.now());
  const targets = to === 'service' ? core.coordinatorsFor(r.state, 'support') : db.prepare("SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier = 'inside_sales'").all().filter((u) => u.access_scope === 'all_india' || same(u.state, r.state)).map((u) => u.id);
  const who = targets.length ? targets : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
  core.ring(who, `rtc:${info.lastInsertRowid}`, `Request sent to ${to === 'service' ? 'the Support Coordinator' : 'Inside Sales'}: ${r.id}`, `${r.customer}: ${reason}`.slice(0, 240), r.lead_id);
  audit(user.id, 'request_type_correction', 'amc_request', r.id, { to, reason, notified: who.length });
  return { ok: true, id: info.lastInsertRowid, notified: who.length };
}

/* ------------------------------------------------------------------ the 12 cards */
const CARDS = [
  ['new_requests', 'New AMC Requests', 'Requests and intake enquiries waiting', 'requests'],
  ['active', 'Active AMC Contracts', 'In force today', 'contracts'],
  ['upcoming', 'Upcoming Expiries', 'Inside the first reminder period', 'expiry'],
  ['expired', 'Expired Contracts', 'Expired, not renewed', 'expiry'],
  ['renewals_due', 'Renewals Due', 'In the renewal window', 'renewals'],
  ['renewal_fu', 'Renewal Follow-ups Pending', 'Follow-up due today or earlier', 'renewals'],
  ['quotes', 'Quotations Pending', 'Renewal proposal to be prepared', 'quotations'],
  ['approvals', 'Approvals Pending', 'Proposal waiting for approval', 'quotations'],
  ['pm_due', 'Maintenance Visits Due', 'Within the notice period', 'pm'],
  ['pm_overdue', 'Overdue Maintenance', 'Planned date passed', 'pm'],
  ['pm_done', 'Completed Maintenance', 'Completed in the period', 'pm'],
  ['renewed', 'Renewed Contracts', 'Renewal contract started in the period', 'contracts'],
];
function contractTest(key, c, rg, rules) {
  const inR = (d) => d && d >= rg.from && d <= rg.to;
  const first = Math.max(...rules.amc_reminder_days, 30);
  switch (key) {
    case 'active': return c.status === 'active' || c.status === 'expiring';
    case 'upcoming': return (c.status === 'active' || c.status === 'expiring') && c.days_left <= first;
    case 'expired': return c.status === 'expired';
    case 'renewals_due': return (c.in_window || c.status === 'expired') && !(c.renewal && ['renewed', 'not_interested', 'customer_rejected'].includes(c.renewal.status)) && c.status !== 'cancelled' && c.status !== 'renewed';
    case 'renewal_fu': return base.contractCard('renewal_fu', c);
    case 'quotes': return !!(c.renewal && ['proposal_requested', 'proposal_returned'].includes(c.renewal.status));
    case 'approvals': return !!(c.renewal && c.renewal.status === 'proposal_submitted');
    case 'renewed': return !!c.renewed_from && inR(c.start);
    default: return false;
  }
}
function visitTest(key, v, rg) {
  switch (key) {
    case 'pm_due': return base.visitCard('pm_due', v);
    case 'pm_overdue': return base.visitCard('pm_overdue', v);
    case 'pm_done': return v.status === 'completed' && (v.actual || v.planned) >= rg.from && (v.actual || v.planned) <= rg.to;
    default: return false;
  }
}
const VISIT_KEYS = new Set(['pm_due', 'pm_overdue', 'pm_done']);
function scoped(user, q = {}) {
  let rows = base.applyFilters(base.contractRows(user), q);
  if (q.city) rows = rows.filter((c) => same(c.city, q.city));
  if (q.coverage) rows = rows.filter((c) => c.coverage === q.coverage);
  if (q.machine) { const s = String(q.machine).toLowerCase(); rows = rows.filter((c) => [c.machine, c.serial].some((v) => String(v || '').toLowerCase().includes(s))); }
  return rows;
}
const count = (rows, fn) => { const m = new Map(); rows.forEach((r) => { const k = fn(r) || '(not set)'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };

function dashboard(user, q = {}) {
  guard(user); ensure();
  const rg = core.range(q); const rules = core.getRules();
  const rows = scoped(user, q);
  const visits = base.visitRows(user, rows);
  const reqs = requestRows(user, q);
  const cards = CARDS.map(([key, label, hint, section]) => ({ key, label, hint, section,
    value: key === 'new_requests' ? reqs.filter((r) => r.status === 'pending').length + intakeRows(user, q).length : VISIT_KEYS.has(key) ? visits.filter((v) => visitTest(key, v, rg)).length : rows.filter((c) => contractTest(key, c, rg, rules)).length }));
  // Expiry by month (next 12 months) and visits by month.
  const months = []; const t = today();
  for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 + i, 1)); months.push(d.toISOString().slice(0, 7)); }
  const expiryByMonth = months.map((m) => ({ label: m, value: rows.filter((c) => !['renewed', 'cancelled'].includes(c.status) && c.expiry.slice(0, 7) === m).length }));
  const pmByMonth = months.map((m) => ({ label: m, planned: visits.filter((v) => (v.planned || '').slice(0, 7) === m).length, done: visits.filter((v) => v.status === 'completed' && (v.planned || '').slice(0, 7) === m).length }));
  const renewalFunnel = ['following_up', 'proposal_requested', 'proposal_submitted', 'approved', 'customer_accepted', 'forwarded', 'renewed', 'customer_rejected', 'not_interested']
    .map((s) => ({ key: s, label: base.RENEWAL_STATUS[s], value: rows.filter((c) => c.renewal && c.renewal.status === s).length }));
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort();
  const all = base.contractRows(user);
  return {
    range: rg, cards,
    charts: { status: count(rows, (c) => c.status), coverage: count(rows, (c) => c.coverage_label), state: count(rows, (c) => c.state), expiry_by_month: expiryByMonth, pm_by_month: pmByMonth, renewal_funnel: renewalFunnel },
    upcoming_visits: visits.filter((v) => v.status !== 'completed' && v.planned && v.planned >= t).sort((a, b) => a.planned.localeCompare(b.planned)).slice(0, 10),
    expiring_soon: rows.filter((c) => (c.status === 'active' || c.status === 'expiring') && c.days_left <= 30).sort((a, b) => a.days_left - b.days_left).slice(0, 10).map((c) => ({ id: c.id, customer: c.customer, expiry: c.expiry, days_left: c.days_left, renewal: c.renewal ? c.renewal.label : 'Not started' })),
    options: { states: uniq(all.map((c) => c.state)), branches: uniq(all.map((c) => c.branch)), cities: uniq(all.map((c) => c.city)), machines: uniq(all.map((c) => c.machine)), coverage: base.COVERAGE, statuses: [['active', 'Active'], ['expiring', 'Expiring (30 days)'], ['expired', 'Expired'], ['renewed', 'Renewed'], ['cancelled', 'Cancelled']] },
    who: { name: user.name, state: isSA(user) ? 'All states' : (user.state || '') },
    rules: { ...getRules(), amc_reminder_days: rules.amc_reminder_days, amc_visit_notice_days: rules.amc_visit_notice_days, auto_renewal: false },
    can: { export: can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X'), edit: can(user, 'amc_management', 'E'), prepare: base.mayPrepare(user), approve: base.mayApprove(user), assign: false },
  };
}
function list(user, q = {}) {
  guard(user); ensure();
  const rg = core.range({ ...q, period: q.period || 'month' }); const rules = core.getRules();
  const rows = scoped(user, q);
  if (q.card === 'new_requests') return { kind: 'requests', ...page([...intakeRows(user, q).map((r) => ({ ...r, machine: r.product, requested_by: `Intake: ${r.source || 'enquiry'}` })), ...requestRows(user, q).filter((r) => r.status === 'pending')], q) };
  if (VISIT_KEYS.has(q.card)) return { kind: 'visits', ...page(base.visitRows(user, rows).filter((v) => visitTest(q.card, v, rg)), q) };
  return { kind: 'contracts', ...page(q.card ? rows.filter((c) => contractTest(q.card, c, rg, rules)) : rows, q) };
}

/* ------------------------------------------------------------------ quotations + approvals (read view over renewals) */
function quotations(user, q = {}) {
  guard(user); ensure();
  const p = base.proposals(user, { box: 'all' });
  const tab = ['to_prepare', 'to_approve', 'approved', 'returned', 'decided', 'all'].includes(q.tab) ? q.tab : 'to_prepare';
  const is = { to_prepare: (r) => ['proposal_requested'].includes(r.status), to_approve: (r) => r.status === 'proposal_submitted', approved: (r) => r.status === 'approved', returned: (r) => r.status === 'proposal_returned', decided: (r) => ['customer_accepted', 'customer_rejected', 'forwarded', 'renewed'].includes(r.status), all: () => true };
  const ar = getRules();
  const rows = p.rows.map((r) => ({ ...r, waiting_days: Math.floor((Date.now() - num(r.updated_at || r.created_at)) / DAY), overdue: ['proposal_requested', 'proposal_submitted', 'proposal_returned'].includes(r.status) && Date.now() - num(r.updated_at || r.created_at) > ar.proposal_overdue_days * DAY }));
  return { tab, counts: Object.fromEntries(Object.keys(is).map((k) => [k, rows.filter(is[k]).length])), can: p.can, coverage: p.coverage, ...page(rows.filter(is[tab]), q) };
}

/* ------------------------------------------------------------------ maintenance visit tracking */
const PM_TABS = { due: 'Due', to_confirm: 'Awaiting confirmation', scheduled: 'Confirmed', overdue: 'Overdue', report: 'Report pending', done: 'Completed' };
function visitTracking(user, q = {}) {
  guard(user); ensure();
  const ar = getRules();
  const v = base.visitRows(user, scoped(user, q));
  const lim = istDay(Date.now() + ar.pm_confirm_days * DAY);
  const is = {
    due: (x) => x.due, to_confirm: (x) => x.status !== 'completed' && !x.confirmed && !!x.planned && x.planned <= lim && !x.overdue,
    scheduled: (x) => x.status !== 'completed' && x.confirmed, overdue: (x) => x.overdue, report: (x) => x.report_pending, done: (x) => x.status === 'completed',
  };
  const tab = PM_TABS[q.tab] ? q.tab : 'due';
  return { tabs: PM_TABS, tab, counts: Object.fromEntries(Object.keys(PM_TABS).map((k) => [k, v.filter(is[k]).length])), statuses: core.CONFIRM, ...page(v.filter(is[tab]).sort((a, b) => String(a.planned || '').localeCompare(String(b.planned || ''))), q) };
}

/* ------------------------------------------------------------------ exceptions */
const EXCEPTIONS = {
  request_waiting: 'AMC request not handled', expired_no_followup: 'Expired with no renewal follow-up', no_contact: 'Renewal window, no recent contact',
  proposal_waiting: 'Proposal / approval waiting too long', customer_rejected: 'Customer rejected the renewal', pm_overdue: 'Maintenance visit overdue',
  pm_unconfirmed: 'Visit soon, not confirmed', report_pending: 'Maintenance report pending', no_visits: 'Active contract with no visits planned',
};
function exceptions(user, q = {}) {
  guard(user); ensure();
  const ar = getRules();
  const rows = scoped(user, q);
  const visits = base.visitRows(user, rows);
  const lastContact = new Map(db.prepare("SELECT entity_id, MAX(contact_at) at FROM service_comms WHERE entity_type = 'amc' GROUP BY entity_id").all().map((x) => [x.entity_id, num(x.at)]));
  const lim = istDay(Date.now() + ar.pm_confirm_days * DAY);
  const contractRow = (c, why) => ({ kind: 'contract', id: c.id, customer: c.customer, phone: c.phone, state: c.state, machine: c.machine, expiry: c.expiry, days_left: c.days_left, status: c.status, renewal: c.renewal ? c.renewal.label : null, why });
  const visitRow = (v, why) => ({ kind: 'visit', id: v.id, amc_id: v.amc_id, customer: v.customer, phone: v.phone, machine: v.machine, planned: v.planned, engineer: v.engineer, status: v.status, why });
  const reqs = requestRows(user, q).filter((r) => r.status === 'pending' && r.age_days >= ar.request_overdue_days);
  const props = quotations(user, { tab: 'all', size: 100000 }).rows.filter((r) => r.overdue);
  const lists = {
    request_waiting: intakeRows(user, q).filter((r) => r.age_days >= ar.request_overdue_days).map((r) => ({ kind: 'request', id: r.id, customer: r.customer, phone: r.phone, state: r.state, machine: r.product, why: `Intake enquiry, ${r.age_days} days waiting` }))
      .concat(reqs.map((r) => ({ kind: 'request', id: r.id, customer: r.customer, phone: r.phone, state: r.state, machine: r.machine, why: `${r.age_days} days waiting` }))),
    expired_no_followup: rows.filter((c) => c.status === 'expired' && !(c.renewal && base.OPEN_RENEWAL.concat(['renewed', 'not_interested', 'customer_rejected']).includes(c.renewal.status))).map((c) => contractRow(c, `Expired ${-c.days_left} days ago`)),
    no_contact: rows.filter((c) => c.in_window && Date.now() - (lastContact.get(c.id) || 0) > ar.renewal_followup_gap_days * DAY).map((c) => contractRow(c, lastContact.get(c.id) ? `Last contact ${istDay(lastContact.get(c.id))}` : 'Never contacted')),
    proposal_waiting: props.map((r) => ({ kind: 'proposal', id: r.id, amc_id: r.amc_id, customer: r.customer, state: r.state, status: r.status_label, why: `${r.waiting_days} days at "${r.status_label}"` })),
    customer_rejected: rows.filter((c) => c.renewal && c.renewal.status === 'customer_rejected').map((c) => contractRow(c, 'Customer rejected')),
    pm_overdue: visits.filter((v) => v.overdue).map((v) => visitRow(v, `Planned ${v.planned}`)),
    pm_unconfirmed: visits.filter((v) => v.status !== 'completed' && !v.confirmed && v.planned && v.planned <= lim && !v.overdue).map((v) => visitRow(v, `Visit on ${v.planned}, not confirmed`)),
    report_pending: visits.filter((v) => v.report_pending).map((v) => visitRow(v, 'Visit done, report not written')),
    no_visits: rows.filter((c) => (c.status === 'active' || c.status === 'expiring') && c.visits_planned === 0).map((c) => contractRow(c, 'No maintenance visits planned')),
  };
  const kind = EXCEPTIONS[q.kind] ? q.kind : 'request_waiting';
  return { kinds: EXCEPTIONS, kind, counts: Object.fromEntries(Object.keys(EXCEPTIONS).map((k) => [k, lists[k].length])), ...page(lists[kind], q) };
}

/* ------------------------------------------------------------------ customer / machine AMC history */
function history(user, q = {}) {
  guard(user); ensure();
  const s = txt(q.q, 80).toLowerCase();
  if (s.length < 3) return { query: s, contracts: [], visits: [], requests: [], renewals: [] };
  const since = Date.now() - getRules().history_years * 365 * DAY;
  const contracts = base.contractRows(user).filter((c) => [c.id, c.customer, c.contact, c.phone, c.machine, c.serial].some((v) => String(v || '').toLowerCase().includes(s)) && (c.expiry_ms >= since || c.status !== 'expired'));
  const ids = new Set(contracts.map((c) => c.id));
  const visits = base.visitRows(user, contracts);
  const renewals = ids.size ? db.prepare(`SELECT * FROM amc_renewals WHERE amc_id IN (${core.inList([...ids])}) ORDER BY created_at DESC`).all(...ids).map((r) => ({ id: r.id, amc_id: r.amc_id, status: base.RENEWAL_STATUS[r.status] || r.status, value: r.proposed_value, new_amc_id: r.new_amc_id, at: r.updated_at })) : [];
  const leadIds = new Set(contracts.map((c) => c.lead_id));
  const reqs = requestRows(user, {}).filter((r) => leadIds.has(r.lead_id) || [r.customer, r.phone, r.machine].some((v) => String(v || '').toLowerCase().includes(s)));
  let tickets = [];
  try { tickets = core.ticketRows(user).filter((t) => leadIds.has(t.lead_id) || [t.customer, t.phone, t.serial].some((v) => String(v || '').toLowerCase().includes(s))).slice(0, 50).map((t) => ({ id: t.id, status: t.status, complaint: txt(t.complaint, 120), created_at: t.created_at })); } catch (_) { tickets = []; }
  return { query: s, contracts: contracts.slice(0, 50), visits: visits.slice(0, 200), renewals, requests: reqs.slice(0, 50), service_tickets: tickets };
}

/* ------------------------------------------------------------------ extra reports */
const EXTRA_REPORTS = { requests: 'AMC requests', quotations: 'Renewal quotations and approvals', exceptions: 'AMC exceptions', coverage: 'Coverage mix', engineer_pm: 'Maintenance by engineer' };
function report(user, q = {}) {
  guard(user); ensure();
  if (!EXTRA_REPORTS[q.kind]) return base.report(user, q);
  const rg = core.range(q);
  let columns; let out;
  switch (q.kind) {
    case 'requests': columns = ['id', 'customer', 'state', 'machine', 'status_label', 'requested_by', 'age_days', 'amc_id']; out = requestRows(user, q).filter((r) => num(r.created_at) >= rg.fromMs && num(r.created_at) <= rg.toMs); break;
    case 'quotations': columns = ['id', 'amc_id', 'customer', 'state', 'status_label', 'proposed_value', 'prepared_by_name', 'approved_by_name', 'waiting_days']; out = quotations(user, { tab: 'all', size: 100000 }).rows; break;
    case 'exceptions': { columns = ['exception', 'count']; const e = exceptions(user, q); out = Object.entries(e.kinds).map(([k, l]) => ({ exception: l, count: e.counts[k] })); break; }
    case 'coverage': { columns = ['coverage', 'contracts', 'active', 'expired']; const m = new Map(); scoped(user, q).forEach((c) => { const k = c.coverage_label; if (!m.has(k)) m.set(k, { coverage: k, contracts: 0, active: 0, expired: 0 }); const x = m.get(k); x.contracts++; if (['active', 'expiring'].includes(c.status)) x.active++; if (c.status === 'expired') x.expired++; }); out = [...m.values()]; break; }
    default: { columns = ['engineer', 'planned', 'completed', 'overdue', 'report_pending']; const m = new Map(); base.visitRows(user, scoped(user, q)).filter((v) => v.planned && v.planned >= rg.from && v.planned <= rg.to).forEach((v) => { const k = v.engineer || '(not assigned)'; if (!m.has(k)) m.set(k, { engineer: k, planned: 0, completed: 0, overdue: 0, report_pending: 0 }); const x = m.get(k); x.planned++; if (v.status === 'completed') x.completed++; if (v.overdue) x.overdue++; if (v.report_pending) x.report_pending++; }); out = [...m.values()].sort((a, b) => b.planned - a.planned); }
  }
  return { kind: q.kind, title: EXTRA_REPORTS[q.kind], range: rg, columns, rows: out, can_export: can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X') };
}
function reportCsv(user, q = {}) {
  guard(user);
  if (!EXTRA_REPORTS[q.kind]) return base.reportCsv(user, q);
  if (!(can(user, 'amc_management', 'X') || can(user, 'dashboards_reports', 'X'))) fail(403, 'Exporting needs the Export right on AMC or reports', { module: 'amc_management' });
  const r = report(user, q);
  audit(user.id, 'amc_report_exported', 'report', r.kind, { from: r.range.from, to: r.range.to, rows: r.rows.length, panel: 'amc_coordinator' });
  return { filename: `amc-${r.kind}-${r.range.from}-to-${r.range.to}.csv`, csv: core.toCsv(r.columns, r.rows) };
}

/* ------------------------------------------------------------------ machine search for Register AMC Request */
// Installed machines (orders) of customers in the coordinator's scope; existing AMC and warranty shown so the
// coordinator sees a duplicate before registering. Registration itself is the existing POST /api/amc/requests.
function machines(user, q = {}) {
  guard(user); ensure();
  const s = txt(q.q, 80).toLowerCase(); if (s.length < 3) return { rows: [] };
  const { visibleLeadsFilter } = require('../routes/leads');
  const like = `%${s}%`;
  const rows = db.prepare(`SELECT o.id AS order_id, o.item, o.lead_id, l.name, l.company, l.phone, l.city, l.state, l.owner_id, l.branch, m.serial_number, m.model_name, m.id AS machine_id
    FROM orders o JOIN leads l ON l.id = o.lead_id LEFT JOIN machines m ON m.order_id = o.id
    WHERE LOWER(COALESCE(l.name,'')) LIKE ? OR LOWER(COALESCE(l.company,'')) LIKE ? OR COALESCE(l.phone,'') LIKE ? OR LOWER(COALESCE(m.serial_number,'')) LIKE ? OR LOWER(o.id) LIKE ?
    ORDER BY o.order_date DESC LIMIT 60`).all(like, like, like, like, like)
    .filter((r) => isSA(user) || user.access_scope === 'all_india' || same(r.state, user.state) || visibleLeadsFilter([{ id: r.lead_id, state: r.state, owner_id: r.owner_id, branch: r.branch }], user).length > 0).slice(0, 25);
  const amcQ = db.prepare("SELECT id, expiry_date, status FROM amc WHERE order_id = ? AND status NOT IN ('cancelled') ORDER BY expiry_date DESC LIMIT 1");
  const reqQ = db.prepare("SELECT id FROM amc_requests WHERE order_id = ? AND status = 'pending'");
  const wQ = db.prepare('SELECT end_date FROM warranties WHERE machine_id = ? ORDER BY end_date DESC LIMIT 1');
  return { rows: rows.map((r) => { const a = amcQ.get(r.order_id); const w = r.machine_id ? wQ.get(r.machine_id) : null; const p = reqQ.get(r.order_id);
    return { order_id: r.order_id, customer: r.company || r.name, contact: r.name, phone: r.phone, city: r.city, state: r.state, machine: r.model_name || r.item, serial: r.serial_number || null,
      amc: a ? { id: a.id, expiry: istDay(a.expiry_date), active: num(a.expiry_date) > Date.now() && a.status !== 'renewed' } : null, warranty_end: w ? String(w.end_date || '').slice(0, 10) : null, open_request: p ? p.id : null }; }) };
}
const ALL_REPORTS = () => ({ ...base.REPORTS, ...EXTRA_REPORTS });

module.exports = { CARDS, EXCEPTIONS, PM_TABS, EXTRA_REPORTS, ALL_REPORTS, DEFAULT_RULES, getRules, saveRules, ensure, dashboard, list, requests, validateRequest, correctRequestType, intakeHandled, intakeNotAmc, quotations, visitTracking, exceptions, history, report, reportCsv, machines };
