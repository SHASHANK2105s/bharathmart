'use strict';

/**
 * Support / Service Coordinator panel - completion layer (three-panel brief, 12 Dec 2026).
 *
 * Builds on services/service-coordinator-panel.js and the shared service core (services/service-ops-core.js). It adds
 * the 12 brief dashboard cards and charts, plus the sections the brief lists: complaint validation, assignment
 * monitoring (read-only engineer recommendations; the Service Manager assigns), visit coordination views, service
 * coverage (warranty / AMC / chargeable, request-type correction), spare-part tracking, service reports, feedback,
 * exception queues, customer / machine history and the extra reports.
 *
 * Nothing new is stored about tickets: every number comes from service_complaints and the existing service tables.
 * Two small records are added:
 *   app_settings 'support_panel_rules'   Super Admin settings for this panel (response time, overdue limits, ...)
 *   request_type_corrections             append-only log when a coordinator says a request is really AMC / sales
 */
const db = require('../db');
const core = require('./service-ops-core');
const base = require('./service-coordinator-panel');

const { num, txt, fail, same, isSA, istDay, today, can, audit, names, DAY } = core;

const COORD_TIERS = ['support'];
const mayPanel = (u) => !!u && (isSA(u) || COORD_TIERS.includes(u.tier));
function guard(user) {
  if (!mayPanel(user)) fail(403, 'The Support Coordinator panel is for Support / Service Coordinators and the Super Admin');
  if (!can(user, 'service_tickets', 'V')) fail(403, 'Your role cannot view service tickets', { module: 'service_tickets' });
}

/* ------------------------------------------------------------------ panel rules (Super Admin) */
const RULES_KEY = 'support_panel_rules';
const DEFAULT_RULES = {
  response_hours: 4,            // a new ticket should have an engineer within this many hours
  visit_overdue_days: 0,        // a booked visit is overdue this many days after its date
  report_overdue_hours: 24,     // report expected within this many hours of the visit (overrides nothing in the core)
  feedback_overdue_days: 3,     // closure / feedback call expected within this many days of resolution
  spare_overdue_days: 3,        // spare request waiting this many days is an exception
  reopen_window_days: 30,       // a new ticket on the same machine within this many days is a repeat complaint
  history_years: 3,             // customer / machine history shown for this many years
};
function getRules() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch (_) { saved = {}; }
  return { ...DEFAULT_RULES, ...saved };
}
const LIMITS = { response_hours: [1, 240], visit_overdue_days: [0, 30], report_overdue_hours: [1, 720], feedback_overdue_days: [1, 60], spare_overdue_days: [1, 60], reopen_window_days: [1, 365], history_years: [1, 10] };
function saveRules(user, body = {}) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the Support Coordinator settings');
  const cur = getRules(); const next = { ...cur };
  Object.entries(LIMITS).forEach(([k, [lo, hi]]) => {
    if (body[k] === undefined || body[k] === '') return;
    const n = Number(body[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) fail(400, `${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`);
    next[k] = Math.round(n);
  });
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(RULES_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user.id, 'support_panel_rules_saved', 'settings', RULES_KEY, { before: cur, after: next });
  return getRules();
}

let ready = false;
function ensure() {
  if (ready) return; base.ensure();
  db.exec(`CREATE TABLE IF NOT EXISTS request_type_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, from_type TEXT NOT NULL, to_type TEXT NOT NULL,
    reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent', decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
    raised_by INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
  ready = true;
}

/* ------------------------------------------------------------------ rows + filters */
function rowsFor(user, q = {}) {
  let rows = core.applyTicketFilters(core.ticketRows(user), q);
  if (q.source) rows = rows.filter((r) => same(r.source, q.source));
  if (q.cat) rows = rows.filter((r) => same(r.category, q.cat));
  if (q.city) rows = rows.filter((r) => same(r.city, q.city));
  if (q.machine) { const s = String(q.machine).toLowerCase(); rows = rows.filter((r) => [r.product, r.serial, r.machine && r.machine.model].some((v) => String(v || '').toLowerCase().includes(s))); }
  if (q.coverage) rows = rows.filter((r) => coverageOf(r) === q.coverage);
  return rows;
}
function coverageOf(r) {
  // machineInfo: amc.status is Active / Expiring / Expired (expiry in ms); warranty.status from computeWarrantyStatus.
  if (r.amc && r.amc.status !== 'Expired') return 'amc';
  if (r.warranty && !/expired|void|cancel/i.test(String(r.warranty.status || '')) && (!r.warranty.end_date || String(r.warranty.end_date).slice(0, 10) >= today())) return 'warranty';
  if (r.machine || r.serial) return 'chargeable';
  return 'unknown';
}
const COVERAGE = { warranty: 'Under warranty', amc: 'Under AMC', chargeable: 'Chargeable service', unknown: 'Coverage not known' };

/* ------------------------------------------------------------------ the 12 cards */
const CARDS = [
  ['total', 'Total Service Tickets', 'Received in the period', 'tickets'],
  ['new', 'New Complaints', 'Status new', 'validation'],
  ['awaiting_assignment', 'Awaiting Assignment', 'Open, no engineer', 'assignment'],
  ['assigned', 'Assigned Tickets', 'Engineer assigned / visit booked', 'assignment'],
  ['in_progress', 'In Progress', 'Engineer working', 'tickets'],
  ['overdue_response', 'Overdue Response', 'Past the response time', 'exceptions'],
  ['visits_today', 'Visits Today', 'Visit date is today', 'visits'],
  ['awaiting_spares', 'Awaiting Spare Parts', 'Spare request open', 'spares'],
  ['pending_reports', 'Pending Service Reports', 'Report missing or under review', 'reports_svc'],
  ['awaiting_feedback', 'Awaiting Customer Feedback', 'Resolved, customer to confirm', 'feedback'],
  ['escalated', 'Escalated Tickets', 'Open escalation', 'exceptions'],
  ['closed', 'Resolved and Closed Tickets', 'Resolved / closed in the period', 'tickets'],
];
function overdueResponse(r, pr) {
  if (!r.open) return false;
  if (r.sla_overdue) return true;
  return !r.engineer_id && Date.now() - num(r.created_at) > pr.response_hours * 3600000;
}
function cardTest(key, r, rg, pr) {
  const inR = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  switch (key) {
    case 'total': return inR(r.created_at);
    case 'new': return r.status === 'new';
    case 'awaiting_assignment': return r.open && !r.engineer_id;
    case 'assigned': return !!r.engineer_id && ['assigned', 'visit_scheduled'].includes(r.status);
    case 'in_progress': return r.status === 'in_progress';
    case 'overdue_response': return overdueResponse(r, pr);
    case 'visits_today': return r.open && r.visit_date === today();
    case 'awaiting_spares': return r.spares_pending > 0 && r.status !== 'closed';
    case 'pending_reports': return r.awaiting_report || r.awaiting_review;
    case 'awaiting_feedback': return r.awaiting_confirmation;
    case 'escalated': return r.escalations_open > 0;
    case 'closed': return ['resolved', 'closed'].includes(r.status) && (inR(r.closed_at) || inR(r.resolved_at));
    default: return true;
  }
}
const count = (rows, fn) => { const m = new Map(); rows.forEach((r) => { const k = fn(r) || '(not set)'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };

function dashboard(user, q = {}) {
  guard(user); ensure();
  const rg = core.range(q); const pr = getRules();
  const rows = rowsFor(user, q);
  const cards = CARDS.map(([key, label, hint, section]) => ({ key, label, hint, section, value: rows.filter((r) => cardTest(key, r, rg, pr)).length }));
  const inPeriod = rows.filter((r) => num(r.created_at) >= rg.fromMs && num(r.created_at) <= rg.toMs);
  const t = today();
  // Daily trend over the period (at most 92 days shown).
  const trend = []; const start = Math.max(rg.fromMs, rg.toMs - 91 * DAY);
  for (let ms = start; ms <= rg.toMs; ms += DAY) { const d = istDay(ms); trend.push({ day: d, created: 0, resolved: 0 }); }
  const byDay = new Map(trend.map((x) => [x.day, x]));
  rows.forEach((r) => { const c = byDay.get(istDay(r.created_at)); if (c) c.created++; if (r.resolved_at) { const x = byDay.get(istDay(r.resolved_at)); if (x) x.resolved++; } });
  const open = rows.filter((r) => r.open);
  const eng = new Map();
  open.filter((r) => r.engineer_id).forEach((r) => { if (!eng.has(r.engineer_id)) eng.set(r.engineer_id, { id: r.engineer_id, name: r.engineer, open: 0, today: 0, overdue: 0 }); const e = eng.get(r.engineer_id); e.open++; if (r.visit_date === t) e.today++; if (r.delayed) e.overdue++; });
  const upcoming = open.filter((r) => r.visit_date && r.visit_date >= t).sort((a, b) => a.visit_date.localeCompare(b.visit_date)).slice(0, 10)
    .map((r) => ({ id: r.id, customer: r.customer, engineer: r.engineer, visit_date: r.visit_date, confirmed: !!(r.visit_confirmation && r.visit_confirmation.status === 'confirmed') }));
  const pending = [
    { key: 'verify', label: 'Complaints to validate', value: open.filter((r) => !r.verified_at).length, section: 'validation' },
    { key: 'unassigned', label: 'Waiting for the Service Manager to assign', value: open.filter((r) => !r.engineer_id).length, section: 'assignment' },
    { key: 'visit_confirm', label: 'Visits to confirm with the customer', value: open.filter((r) => r.status === 'visit_scheduled' && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed')).length, section: 'visits' },
    { key: 'reports', label: 'Service reports pending', value: rows.filter((r) => r.awaiting_report || r.awaiting_review).length, section: 'reports_svc' },
    { key: 'feedback', label: 'Feedback / closure calls', value: rows.filter((r) => r.awaiting_confirmation).length, section: 'feedback' },
  ];
  const nm = names();
  let activity = [];
  try {
    const ids = new Set(rows.map((r) => r.id));
    activity = db.prepare("SELECT actor_id, action, entity_id, created_at FROM audit_logs WHERE entity_type = 'service_complaint' ORDER BY id DESC LIMIT 400").all()
      .filter((a) => ids.has(a.entity_id)).slice(0, 15).map((a) => ({ at: a.created_at, ticket: a.entity_id, action: String(a.action).replace(/_/g, ' '), by: nm.get(Number(a.actor_id)) || null }));
  } catch (_) { activity = []; }
  const all = core.ticketRows(user);
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort();
  return {
    range: rg, cards,
    charts: {
      status: count(inPeriod, (r) => r.status), category: count(inPeriod, (r) => r.category), priority: count(inPeriod, (r) => r.priority_label),
      state: count(inPeriod, (r) => r.state), branch: count(inPeriod, (r) => r.branch), coverage: count(inPeriod, (r) => COVERAGE[coverageOf(r)]), trend,
    },
    engineers: [...eng.values()].sort((a, b) => b.open - a.open),
    upcoming_visits: upcoming, pending_actions: pending, activity,
    options: { states: uniq(all.map((r) => r.state)), branches: uniq(all.map((r) => r.branch)), cities: uniq(all.map((r) => r.city)), products: uniq(all.map((r) => r.product)), categories: base.categories(), sources: base.sources(), priorities: core.PRIORITY_KEYS, engineers: core.engineersInScope(user).map((e) => ({ id: e.id, name: e.name })), coverage: COVERAGE },
    who: { name: user.name, state: isSA(user) ? 'All states' : (user.state || '') },
    can: { create: can(user, 'service_tickets', 'C'), edit: can(user, 'service_tickets', 'E'), assign: false, export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X') },
    rules: getRules(),
  };
}

// One list for every card / section, paged.
function list(user, q = {}) {
  guard(user); ensure();
  const rg = core.range({ ...q, period: q.period || (q.card ? 'month' : 'all') }); const pr = getRules();
  let rows = rowsFor(user, q);
  if (q.card) rows = rows.filter((r) => cardTest(q.card, r, rg, pr));
  return page(rows.map(slim), q);
}
const slim = (r) => ({ id: r.id, customer: r.customer, phone: r.phone, city: r.city, state: r.state, product: (r.machine && r.machine.model) || r.product, serial: r.serial,
  category: r.category, source: r.source, priority: r.priority, priority_label: r.priority_label, status: r.status, engineer: r.engineer, visit_date: r.visit_date,
  created_at: r.created_at, age_hours: r.age_hours, coverage: coverageOf(r), coverage_label: COVERAGE[coverageOf(r)], verified: !!r.verified_at, delayed: r.delayed,
  escalations_open: r.escalations_open, spares_pending: r.spares_pending, review: r.review, repeat_count: r.repeat_count });
function page(rows, q) {
  const p = Math.max(1, Number(q.page) || 1); const size = Math.min(100, Math.max(10, Number(q.size) || 25));
  return { total: rows.length, page: p, size, rows: rows.slice((p - 1) * size, p * size) };
}

/* ------------------------------------------------------------------ validation (s: Complaint Validation) */
function validation(user, q = {}) {
  guard(user); ensure();
  const rows = rowsFor(user, q).filter((r) => r.open && !r.verified_at);
  const out = rows.map((r) => {
    const missing = [];
    if (!r.phone) missing.push('phone'); if (!r.serial && !r.machine) missing.push('machine / serial'); if (!r.category) missing.push('category'); if (!r.city) missing.push('city');
    return { ...slim(r), missing, possible_duplicate: r.repeat_count > 0, warranty: r.warranty, amc: r.amc };
  });
  return { ...page(out, q), counts: { total: out.length, missing: out.filter((x) => x.missing.length).length, duplicates: out.filter((x) => x.possible_duplicate).length } };
}

/* ------------------------------------------------------------------ assignment monitoring (read-only) */
function assignment(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const rows = rowsFor(user, q).filter((r) => r.open);
  const engineers = core.engineersInScope(user);
  const leave = core.leaveToday(engineers.map((e) => e.id));
  const load = new Map(); rows.forEach((r) => { if (r.engineer_id) load.set(Number(r.engineer_id), (load.get(Number(r.engineer_id)) || 0) + 1); });
  const rules = core.getRules();
  const roster = engineers.map((e) => ({ id: e.id, name: e.name, state: e.state, city: e.city || null, open: load.get(Number(e.id)) || 0, on_leave: leave.has(Number(e.id)), overloaded: (load.get(Number(e.id)) || 0) >= rules.overload_max }));
  const waiting = rows.filter((r) => !r.engineer_id).map((r) => {
    // Recommendation only (the Service Manager assigns): same state, not on leave, not overloaded, least open tickets,
    // same city first. No distance is used.
    const pool = roster.filter((e) => !e.on_leave && !e.overloaded && (!r.state || same(e.state, r.state)));
    pool.sort((a, b) => (Number(same(b.city, r.city)) - Number(same(a.city, r.city))) || (a.open - b.open));
    return { ...slim(r), waiting_hours: r.age_hours, overdue: overdueResponse(r, pr), reason: r.unassigned_reason, forwarded: !!r.forwarded_at,
      recommended: pool.slice(0, 3).map((e) => ({ id: e.id, name: e.name, open: e.open, same_city: same(e.city, r.city) })) };
  }).sort((a, b) => b.waiting_hours - a.waiting_hours);
  const assigned = rows.filter((r) => r.engineer_id).map((r) => ({ ...slim(r), assigned_at: r.assigned_at }));
  return { waiting: page(waiting, q), assigned_count: assigned.length, assigned: assigned.slice(0, 100), engineers: roster, note: 'The Service Manager assigns engineers. Recommendations are shown for information.', response_hours: pr.response_hours };
}

/* ------------------------------------------------------------------ visits by category */
const VISIT_TABS = { today: 'Today', upcoming: 'Upcoming', to_confirm: 'Awaiting confirmation', reschedule: 'Reschedule requested', overdue: 'Overdue', done: 'Completed' };
function visitBoard(user, q = {}) {
  guard(user); ensure();
  const t = today();
  const all = base.visits(user, q).rows;
  const tabOf = (v) => {
    if (v.visit_done) return 'done';
    if (v.overdue) return 'overdue';
    if (v.confirmation === 'reschedule_requested') return 'reschedule';
    if (v.visit_date === t) return 'today';
    if (v.visit_date && v.confirmation !== 'confirmed') return 'to_confirm';
    return 'upcoming';
  };
  const withTab = all.map((v) => ({ ...v, tab: tabOf(v) }));
  const tab = VISIT_TABS[q.tab] ? q.tab : 'today';
  return { tabs: VISIT_TABS, tab, counts: Object.fromEntries(Object.keys(VISIT_TABS).map((k) => [k, withTab.filter((v) => v.tab === k).length])), ...page(withTab.filter((v) => v.tab === tab), q), statuses: core.CONFIRM };
}

/* ------------------------------------------------------------------ coverage + request type correction */
function coverage(user, q = {}) {
  guard(user); ensure();
  const rows = rowsFor(user, { ...q, coverage: undefined });
  const out = rows.filter((r) => r.open || r.status === 'resolved').map((r) => ({ ...slim(r), warranty_end: r.warranty ? r.warranty.end_date : null, amc_id: r.amc ? r.amc.id : null, amc_expiry: r.amc ? r.amc.expiry_date : null }));
  const pick = q.coverage ? out.filter((r) => r.coverage === q.coverage) : out;
  return { coverage: COVERAGE, counts: Object.fromEntries(Object.keys(COVERAGE).map((k) => [k, out.filter((r) => r.coverage === k).length])), ...page(pick, q) };
}
// "This is really an AMC / sales request": recorded, the right desk is notified; the ticket stays as it is until that
// desk acts (no record is moved or deleted here).
function correctType(user, id, body = {}) {
  guard(user); ensure();
  if (!can(user, 'service_tickets', 'E')) fail(403, 'Correcting the request type needs the service tickets Edit right', { module: 'service_tickets' });
  const t = core.ticketFor(user, id);
  const to = ['amc', 'sales'].includes(body.to_type) ? body.to_type : null;
  if (!to) fail(400, 'Choose AMC or Sales');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Write why this is not a service request');
  const open = db.prepare("SELECT id FROM request_type_corrections WHERE entity_type = 'service_complaint' AND entity_id = ? AND status = 'sent'").get(t.id);
  if (open) fail(409, 'A request-type correction is already waiting for this ticket');
  const info = db.prepare('INSERT INTO request_type_corrections (entity_type, entity_id, from_type, to_type, reason, raised_by, created_at) VALUES (?,?,?,?,?,?,?)').run('service_complaint', t.id, 'service', to, reason, user.id, Date.now());
  const targets = to === 'amc' ? core.coordinatorsFor(t.state, 'amc_coordinator') : db.prepare("SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier = 'inside_sales'").all().filter((u) => u.access_scope === 'all_india' || same(u.state, t.state)).map((u) => u.id);
  const who = targets.length ? targets : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
  core.ring(who, `rtc:${info.lastInsertRowid}`, `Request sent to ${to === 'amc' ? 'AMC' : 'Inside Sales'}: ${t.id}`, `${t.company || t.name}: ${reason}`.slice(0, 240), t.lead_id);
  core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: 'internal', kind: 'clarification', summary: `Request type: really ${to === 'amc' ? 'an AMC' : 'a sales'} request. ${reason}`, close_open_followups: false });
  audit(user.id, 'request_type_correction', 'service_complaint', t.id, { to, reason, notified: who.length });
  return { ok: true, id: info.lastInsertRowid, notified: who.length };
}

/* ------------------------------------------------------------------ spares tracking (read-only) */
function spares(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const tickets = rowsFor(user, {});
  const rows = core.spareRows(user, { tickets }).map((s) => ({ ...s, age_days: Math.floor((Date.now() - num(s.requested_at)) / DAY), overdue: !['issued', 'rejected'].includes(s.status) && Date.now() - num(s.requested_at) > pr.spare_overdue_days * DAY }));
  const pick = q.status ? rows.filter((s) => s.status === q.status) : rows.filter((s) => !['issued', 'rejected'].includes(s.status) || q.all);
  return { statuses: core.SPARE_STATUS, counts: Object.fromEntries(Object.keys(core.SPARE_STATUS).map((k) => [k, rows.filter((s) => s.status === k).length])), overdue: rows.filter((s) => s.overdue).length, ...page(pick, q) };
}

/* ------------------------------------------------------------------ service reports */
function serviceReports(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const rows = rowsFor(user, q).filter((r) => r.awaiting_report || r.awaiting_review || r.review === 'correction_requested' || (q.all && r.has_report));
  const out = rows.map((r) => {
    const since = num(r.visit_started_at || r.assigned_at || r.created_at);
    return { ...slim(r), state_label: r.awaiting_report ? 'Report not written' : r.review === 'correction_requested' ? 'Correction asked by the Service Manager' : 'Waiting for the Service Manager review',
      overdue: r.awaiting_report && Date.now() - since > pr.report_overdue_hours * 3600000, hours: Math.round((Date.now() - since) / 3600000) };
  });
  return { ...page(out, q), counts: { not_written: out.filter((x) => x.state_label === 'Report not written').length, review: out.filter((x) => x.state_label.startsWith('Waiting')).length, overdue: out.filter((x) => x.overdue).length } };
}
// Reminder to the engineer (bell, once per ticket per day).
function remindEngineer(user, id, body = {}) {
  guard(user); ensure();
  const t = core.ticketFor(user, id);
  if (!t.owner_id) fail(409, 'No engineer is assigned to this ticket');
  const row = core.ticketRows(user).find((r) => r.id === t.id);
  if (!row || !row.awaiting_report) fail(409, 'The engineer\'s report is not pending for this ticket');
  const note = txt(body.note, 300);
  const sent = core.ringOnce([t.owner_id], `sc_report_remind:${t.id}:${today()}`, `Service report pending: ${t.id}`, `${user.name} asks for the report for ${t.company || t.name}.${note ? ` ${note}` : ''}`, t.lead_id);
  if (!sent) fail(409, 'A reminder was already sent today');
  audit(user.id, 'service_report_reminder', 'service_complaint', t.id, { engineer: t.owner_id, note });
  return { ok: true };
}

/* ------------------------------------------------------------------ feedback */
function feedback(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const rows = rowsFor(user, q);
  const closures = new Map(); db.prepare('SELECT * FROM service_closure_confirmations ORDER BY id').all().forEach((c) => closures.set(c.ticket_id, c));
  const pending = rows.filter((r) => r.awaiting_confirmation).map((r) => ({ ...slim(r), resolved_at: r.resolved_at, days: Math.floor((Date.now() - num(r.resolved_at)) / DAY), overdue: Date.now() - num(r.resolved_at) > pr.feedback_overdue_days * DAY, last: closures.get(r.id) ? base.CLOSE_STATUS[closures.get(r.id).status] : null }));
  const received = rows.filter((r) => closures.has(r.id) || r.feedback).map((r) => { const c = closures.get(r.id); return { id: r.id, customer: r.customer, engineer: r.engineer, status: r.status, outcome: c ? base.CLOSE_STATUS[c.status] : null, rating: (c && c.feedback_rating) || (r.feedback && r.feedback.rating) || null, concerns: c ? c.pending_concerns : null, comment: r.feedback ? r.feedback.comment : null, on: c ? c.confirmed_on : null }; });
  const rated = received.filter((x) => x.rating);
  const tab = q.tab === 'received' ? 'received' : q.tab === 'unhappy' ? 'unhappy' : 'pending';
  const pick = tab === 'pending' ? pending : tab === 'unhappy' ? received.filter((x) => (x.rating && x.rating <= 2) || /not satisfied|pending concerns/i.test(x.outcome || '')) : received;
  return { tab, counts: { pending: pending.length, overdue: pending.filter((x) => x.overdue).length, received: received.length, unhappy: received.filter((x) => (x.rating && x.rating <= 2) || /not satisfied|pending concerns/i.test(x.outcome || '')).length }, average_rating: rated.length ? Math.round((rated.reduce((s, x) => s + Number(x.rating), 0) / rated.length) * 10) / 10 : null, statuses: base.CLOSE_STATUS, ...page(pick, q) };
}

/* ------------------------------------------------------------------ exceptions */
const EXCEPTIONS = {
  response: 'Overdue response (no engineer)', visit: 'Visit overdue', report: 'Report overdue', spares: 'Spare part waiting too long',
  feedback: 'Customer confirmation overdue', escalated: 'Open escalation', repeat: 'Repeat complaint on the same machine', unverified: 'Not validated after a day',
  not_satisfied: 'Customer not satisfied', type: 'Request type under correction',
};
function exceptions(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const rows = rowsFor(user, q);
  const spareOver = new Set(spares(user, { all: 1, size: 100000 }).rows.filter((s) => s.overdue && s.ticket).map((s) => s.ticket));
  const closures = new Map(); db.prepare('SELECT ticket_id, status FROM service_closure_confirmations ORDER BY id').all().forEach((c) => closures.set(c.ticket_id, c.status));
  const corr = new Set(db.prepare("SELECT entity_id FROM request_type_corrections WHERE status = 'sent'").all().map((x) => x.entity_id));
  const tests = {
    response: (r) => overdueResponse(r, pr),
    visit: (r) => r.visit_overdue && (!pr.visit_overdue_days || r.visit_date <= istDay(Date.now() - pr.visit_overdue_days * DAY)),
    report: (r) => r.awaiting_report && Date.now() - num(r.visit_started_at || r.assigned_at || r.created_at) > pr.report_overdue_hours * 3600000,
    spares: (r) => spareOver.has(r.id),
    feedback: (r) => r.awaiting_confirmation && Date.now() - num(r.resolved_at) > pr.feedback_overdue_days * DAY,
    escalated: (r) => r.escalations_open > 0,
    repeat: (r) => r.open && r.repeat_count > 0,
    unverified: (r) => r.open && !r.verified_at && Date.now() - num(r.created_at) > DAY,
    not_satisfied: (r) => ['not_satisfied', 'partly'].includes(closures.get(r.id)) && r.status !== 'closed',
    type: (r) => corr.has(r.id),
  };
  const kind = EXCEPTIONS[q.kind] ? q.kind : 'response';
  const counts = Object.fromEntries(Object.keys(EXCEPTIONS).map((k) => [k, rows.filter(tests[k]).length]));
  return { kinds: EXCEPTIONS, kind, counts, ...page(rows.filter(tests[kind]).map(slim), q) };
}

/* ------------------------------------------------------------------ customer / machine history */
function history(user, q = {}) {
  guard(user); ensure();
  const s = txt(q.q, 80);
  if (s.length < 3) return { query: s, tickets: [], machines: [], amc: [] };
  const pr = getRules();
  const since = Date.now() - pr.history_years * 365 * DAY;
  const needle = s.toLowerCase();
  const tickets = core.ticketRows(user).filter((r) => num(r.created_at) >= since && [r.id, r.customer, r.contact, r.phone, r.serial, r.product, r.machine && r.machine.model].some((v) => String(v || '').toLowerCase().includes(needle)));
  const found = base.search(user, { q: s });
  const ids = tickets.map((r) => r.id);
  const visits = ids.length ? db.prepare(`SELECT id, service_complaint_id, scheduled_date, status, owner_id FROM service_visits WHERE service_complaint_id IN (${core.inList(ids)}) ORDER BY scheduled_date DESC`).all(...ids) : [];
  const nm = names();
  // The rating given on the coordinator's closing call (service_closure_confirmations) when there is no feedback form.
  const closeRating = new Map(ids.length ? db.prepare(`SELECT ticket_id, feedback_rating, created_at FROM service_closure_confirmations WHERE ticket_id IN (${core.inList(ids)}) AND feedback_rating IS NOT NULL ORDER BY created_at ASC`).all(...ids).map((c) => [c.ticket_id, { rating: c.feedback_rating, comment: null, via: 'closing call' }]) : []);
  return {
    query: s,
    tickets: tickets.slice(0, 100).map((r) => ({ ...slim(r), resolved_at: r.resolved_at, resolution_hours: r.resolution_hours, feedback: r.feedback || closeRating.get(r.id) || null })),
    visits: visits.slice(0, 100).map((v) => ({ ...v, engineer: nm.get(Number(v.owner_id)) || null })),
    machines: found.machines, customers: found.customers,
    summary: { tickets: tickets.length, open: tickets.filter((r) => r.open).length, repeat_machines: [...new Set(tickets.filter((r) => r.repeat_count > 0).map((r) => r.serial || r.product))].length },
  };
}

/* ------------------------------------------------------------------ extra reports (beyond the base coordinator reports) */
const EXTRA_REPORTS = {
  response_time: 'Response time (ticket to engineer visit)', resolution: 'Resolution time', engineer_load: 'Engineer workload', coverage: 'Warranty / AMC / chargeable',
  spares: 'Spare part waiting', feedback: 'Customer feedback', repeat: 'Repeat complaints', category: 'Complaint category',
};
function report(user, q = {}) {
  guard(user); ensure();
  if (!EXTRA_REPORTS[q.kind]) return base.report(user, q);
  const rg = core.range(q);
  const all = rowsFor(user, q);
  const rows = all.filter((r) => num(r.created_at) >= rg.fromMs && num(r.created_at) <= rg.toMs);
  let columns; let out;
  const group = (fn, init, add) => { const m = new Map(); rows.forEach((r) => { const k = fn(r) || '(not set)'; if (!m.has(k)) m.set(k, init(k)); add(m.get(k), r); }); return [...m.values()]; };
  switch (q.kind) {
    case 'response_time': columns = ['id', 'customer', 'engineer', 'priority', 'response_hours', 'status']; out = rows.filter((r) => r.response_hours != null).map((r) => ({ ...slim(r), priority: r.priority_label, response_hours: r.response_hours })); break;
    case 'resolution': columns = ['id', 'customer', 'engineer', 'category', 'resolution_hours', 'status']; out = rows.filter((r) => r.resolution_hours != null).map((r) => ({ ...slim(r), resolution_hours: r.resolution_hours })); break;
    case 'engineer_load': columns = ['engineer', 'tickets', 'open', 'resolved', 'delayed']; out = group((r) => r.engineer, (k) => ({ engineer: k, tickets: 0, open: 0, resolved: 0, delayed: 0 }), (x, r) => { x.tickets++; if (r.open) x.open++; if (['resolved', 'closed'].includes(r.status)) x.resolved++; if (r.delayed) x.delayed++; }).sort((a, b) => b.tickets - a.tickets); break;
    case 'coverage': columns = ['coverage', 'tickets', 'open']; out = group((r) => COVERAGE[coverageOf(r)], (k) => ({ coverage: k, tickets: 0, open: 0 }), (x, r) => { x.tickets++; if (r.open) x.open++; }); break;
    case 'spares': columns = ['id', 'ticket', 'customer', 'part', 'qty', 'status_label', 'age_days']; out = spares(user, { all: 1, size: 100000 }).rows.filter((s) => num(s.requested_at) >= rg.fromMs && num(s.requested_at) <= rg.toMs); break;
    case 'feedback': columns = ['id', 'customer', 'engineer', 'outcome', 'rating', 'concerns', 'on']; out = feedback(user, { ...q, tab: 'received', size: 100000 }).rows; break;
    case 'repeat': columns = ['id', 'customer', 'product', 'serial', 'repeat_count', 'status']; out = rows.filter((r) => r.repeat_count > 0).map(slim); break;
    default: columns = ['category', 'tickets', 'open', 'resolved']; out = group((r) => r.category, (k) => ({ category: k, tickets: 0, open: 0, resolved: 0 }), (x, r) => { x.tickets++; if (r.open) x.open++; if (['resolved', 'closed'].includes(r.status)) x.resolved++; }).sort((a, b) => b.tickets - a.tickets);
  }
  return { kind: q.kind, title: EXTRA_REPORTS[q.kind], range: rg, columns, rows: out, can_export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X') };
}
function reportCsv(user, q = {}) {
  guard(user);
  if (!EXTRA_REPORTS[q.kind]) return base.reportCsv(user, q);
  if (!(can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X'))) fail(403, 'Exporting needs the Export right on service tickets or reports', { module: 'service_tickets' });
  const r = report(user, q);
  audit(user.id, 'service_report_exported', 'report', r.kind, { from: r.range.from, to: r.range.to, rows: r.rows.length, panel: 'service_coordinator' });
  return { filename: `coordinator-${r.kind}-${r.range.from}-to-${r.range.to}.csv`, csv: core.toCsv(r.columns, r.rows) };
}
const ALL_REPORTS = () => ({ ...base.REPORTS, ...EXTRA_REPORTS });

module.exports = { CARDS, COVERAGE, EXCEPTIONS, VISIT_TABS, EXTRA_REPORTS, ALL_REPORTS, DEFAULT_RULES, getRules, saveRules, ensure, dashboard, list, validation, assignment, visitBoard, coverage, correctType, spares, serviceReports, remindEngineer, feedback, exceptions, history, report, reportCsv, coverageOf };
