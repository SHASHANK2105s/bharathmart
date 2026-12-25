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
const policy = require('./service-policy');
const support = require('./service-support');

const { num, txt, fail, same, isSA, istDay, today, can, audit, names, DAY } = core;

const COORD_TIERS = ['support'];
const mayPanel = (u) => !!u && (isSA(u) || COORD_TIERS.includes(u.tier));
function guard(user) {
  if (!mayPanel(user)) fail(403, 'The Support Coordinator panel is for Support / Service Coordinators and the Super Admin');
  if (!can(user, 'service_tickets', 'V')) fail(403, 'Your role cannot view service tickets', { module: 'service_tickets' });
}

/* ------------------------------------------------------------------ panel rules (Super Admin) */
// 20 Dec 2026: the settings, their limits and names live in services/service-policy.js (one list for screen and server).
const { getRules, saveRules, DEFAULT_RULES, COVERAGE } = policy;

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
const coverageOf = (r) => r.coverage; // decided by services/service-policy.js machineCoverage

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
// Late for the customer: nobody called, no engineer, or no visit booked in time (each deadline from the settings).
const overdueResponse = (r) => r.open && r.late.some((k) => ['first_response', 'assignment', 'booking'].includes(k));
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
    case 'closed': return ['resolved', 'closed'].includes(r.status) && r.duplicate_decision !== 'same' && (inR(r.closed_at) || inR(r.resolved_at));
    default: return true;
  }
}
/* ------------------------------------------------------------------ work queues + the next step of a ticket */
const visitUnconfirmed = (r) => r.status === 'visit_scheduled' && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed');
const toVerify = (r) => r.open && (!r.verified_at || r.needs_check.length > 0 || r.duplicate_open || r.coverage === 'unknown');
const QUEUES = [
  ['location', 'Location verification', 'State not known yet: shared by the coordinators, one at a time', (r) => r.open && r.location_pending],
  ['new', 'New complaints', 'Customer not called yet', (r) => r.open && r.first_response_waiting],
  ['verification', 'Verification required', 'Details, duplicate or warranty / AMC to check', toVerify],
  ['unassigned', 'Unassigned', 'The Service Manager chooses the engineer', (r) => r.open && !r.engineer_id],
  ['overdue', 'Overdue', 'A deadline has passed', (r) => r.open && r.late.length > 0],
  ['visits', 'Scheduled visits', 'Visit booked', (r) => r.status === 'visit_scheduled'],
  ['spares', 'Waiting for spares', 'Spare part requested', (r) => r.open && r.spares_pending > 0],
  ['approval', 'Waiting for approval', 'Estimate, advance payment or reopening', (r) => r.status !== 'closed' ? r.estimate_pending || r.estimate_with_customer || r.advance_pending || !!r.reopen_request : !!r.reopen_request],
  ['customer', 'Waiting for the customer', 'Visit date or finished work to confirm', (r) => visitUnconfirmed(r) || r.awaiting_confirmation],
  ['negative', 'Negative feedback', 'Customer is not satisfied', (r) => r.unhappy],
  ['reopened', 'Reopened', 'Opened again after it was finished', (r) => r.reopened],
];
const QUEUE_TEST = Object.fromEntries(QUEUES.map(([k, , , fn]) => [k, fn]));
/** One clear next step for a ticket: who acts, what, and the form the coordinator opens (form = null: somebody else acts). */
function nextStep(r, now = Date.now()) {
  if (!r) return null;
  const mine = (key, label, form) => ({ key, label, form, who: 'You', mine: true });
  const wait = (key, label, who) => ({ key, label, form: null, who, mine: false });
  if (r.status === 'closed') return r.reopen_request ? wait('reopen', 'Decides about reopening', r.reopen_request.decider) : wait('done', 'Finished', null);
  if (r.status === 'resolved') {
    if (r.reopen_request) return wait('reopen', 'Decides about reopening', r.reopen_request.decider);
    if (r.awaiting_review) return wait('review', 'Checks the engineer\'s report', 'Service Manager');
    if (r.unhappy) return wait('unhappy', 'Customer is not satisfied: decides the next step', 'Service Manager');
    return mine('feedback', 'Call the customer: is the problem solved?', 'closure');
  }
  if (r.limited) return mine('location', 'Find the location: state, city or PIN code', 'location');
  if (r.needs_check.length) return mine('details', `Complete the details: ${r.needs_check.map((k) => support.NEEDS[k] || k).join(', ')}`, 'details');
  if (r.duplicate_open) return mine('duplicate', `Compare with ${r.duplicate_of}: same complaint or new fault?`, 'duplicate');
  if (r.callback_at && r.callback_at <= now) return mine('callback', 'Call the customer now (planned call)', 'call');
  if (r.first_response_waiting && !r.callback_at) return mine('first_call', 'Call the customer', 'call');
  if (!r.verified_at) return mine('verify', 'Verify customer, machine and problem', 'verify');
  if (r.coverage === 'unknown' && r.coverage_proposed) return wait('coverage_decision', 'Decides warranty / AMC or chargeable', 'Service Manager');
  if (r.coverage === 'unknown') return mine('coverage', 'Check the warranty / AMC papers', 'coverage');
  if (!r.engineer_id) return wait('assign', 'Assigns the engineer', 'Service Manager');
  if (r.estimate_pending) return wait('estimate', 'Approves the estimate', 'Service Manager');
  if (r.estimate_with_customer) return wait('estimate_customer', 'Answers the estimate', 'Customer');
  if (r.advance_pending) return wait('payment', 'Confirms the advance payment before the visit', 'Accounts');
  if (r.coverage === 'chargeable' && !r.charges_accepted_at && !r.estimate_with_customer && !r.estimate_pending && r.status !== 'in_progress' && !(r.estimates_accepted > 0)) return mine('charges', 'Ask the customer to accept the charges before the work', 'charges');
  if (r.spares_pending) return wait('spares', 'Sends the spare part', 'Stores');
  if (r.visit_confirmation && r.visit_confirmation.status === 'reschedule_requested') return wait('reschedule', 'Decides the new visit date', 'Service Manager');
  if (r.visit_overdue) return mine('visit_missed', 'Visit was missed: agree a new date with the customer', 'visit');
  if (r.status === 'assigned') return mine('book', 'Agree the visit date with the customer', 'visit');
  if (visitUnconfirmed(r)) return mine('confirm_visit', 'Confirm the visit date with the customer', 'visit');
  if (r.status === 'visit_scheduled') return wait('visit', `Visits on ${r.visit_date}`, r.engineer || 'Engineer');
  return wait('report', 'Finishes the work and the report', r.engineer || 'Engineer');
}
const URGENCY = { urgent: 0, high: 1, normal: 2, low: 3 };
const byUrgency = (a, b) => (b.late.length > 0) - (a.late.length > 0) || (URGENCY[a.priority] ?? 2) - (URGENCY[b.priority] ?? 2) || num((a.next_deadline || {}).due || 9e15) - num((b.next_deadline || {}).due || 9e15);
const count = (rows, fn) => { const m = new Map(); rows.forEach((r) => { const k = fn(r) || '(not set)'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };

function dashboard(user, q = {}) {
  guard(user); ensure();
  const rg = core.range(q); const pr = getRules();
  const rows = rowsFor(user, q);
  const cards = CARDS.map(([key, label, hint, section]) => ({ key, label, hint, section, value: rows.filter((r) => cardTest(key, r, rg, pr)).length }));
  const queues = QUEUES.map(([key, label, hint, fn]) => ({ key, label, hint, value: rows.filter(fn).length }));
  const missed = support.missedCalls(user);
  const dueCalls = rows.filter((r) => r.callback_at && r.callback_at <= Date.now() && r.status !== 'closed').length;
  const actions = rows.filter((r) => { const n = nextStep(r); return n && n.mine; }).sort(byUrgency);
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
    range: rg, cards, queues, calls: { due: dueCalls, missed: missed.length },
    next_actions: actions.slice(0, 12).map(slim), next_actions_total: actions.length,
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
  if (q.queue) { if (!QUEUE_TEST[q.queue]) fail(400, 'Unknown list'); rows = rows.filter(QUEUE_TEST[q.queue]).sort(byUrgency); }
  return page(rows.map(slim), q);
}
const slim = (r) => ({ id: r.id, customer: r.customer, phone: r.phone, city: r.city, state: r.state, product: (r.machine && r.machine.model) || r.product, serial: r.serial,
  category: r.category, source: r.source, priority: r.priority, priority_label: r.priority_label, status: r.status, engineer: r.engineer, visit_date: r.visit_date,
  created_at: r.created_at, age_hours: r.age_hours, coverage: coverageOf(r), coverage_label: COVERAGE[coverageOf(r)], verified: !!r.verified_at, delayed: r.delayed,
  escalations_open: r.escalations_open, spares_pending: r.spares_pending, review: r.review, repeat_count: r.repeat_count,
  coverage_reason: r.coverage_reason, late: r.late, next_deadline: r.next_deadline, next_step: nextStep(r), recommended_engineer: r.recommended_engineer, callback_at: r.callback_at, unhappy: r.unhappy, reopened: r.reopened,
  needs: r.needs_check.map((k) => support.NEEDS[k] || k), duplicate_of: r.duplicate_of, duplicate_kind: r.duplicate_kind, duplicate_open: r.duplicate_open, failed_calls: r.failed_calls });
function page(rows, q) {
  const p = Math.max(1, Number(q.page) || 1); const size = Math.min(100, Math.max(10, Number(q.size) || 25));
  return { total: rows.length, page: p, size, rows: rows.slice((p - 1) * size, p * size) };
}

/* ------------------------------------------------------------------ validation (s: Complaint Validation) */
function validation(user, q = {}) {
  guard(user); ensure();
  const rows = rowsFor(user, q).filter(toVerify).sort(byUrgency);
  const out = rows.map((r) => {
    const missing = r.needs_check.map((k) => String(support.NEEDS[k] || k).toLowerCase());
    if (!r.phone && !r.needs_check.includes('phone')) missing.push('phone'); if (!r.serial && !r.machine) missing.push('machine / serial'); if (!r.category) missing.push('category'); if (!r.city) missing.push('city');
    return { ...slim(r), missing, possible_duplicate: r.duplicate_open || r.repeat_count > 0, duplicate_label: r.duplicate_kind ? support.DUP_KIND[r.duplicate_kind] : null, warranty: r.warranty, amc: r.amc };
  });
  const kinds = { details: (x) => x.needs.length > 0, duplicate: (x) => x.duplicate_open, verify: (x) => !x.verified, coverage: (x) => x.coverage === 'unknown' };
  const pick = kinds[q.kind] ? out.filter(kinds[q.kind]) : out;
  return { ...page(pick, q), kinds: { details: 'Missing details', duplicate: 'Possible duplicate', verify: 'Not verified', coverage: 'Warranty / AMC to check' },
    counts: { total: out.length, missing: out.filter((x) => x.missing.length).length, duplicates: out.filter((x) => x.possible_duplicate).length, ...Object.fromEntries(Object.entries(kinds).map(([k, fn]) => [k, out.filter(fn).length])) } };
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
    return { ...slim(r), waiting_hours: r.age_hours, overdue: r.late.includes('assignment'), reason: r.unassigned_reason, forwarded: !!r.forwarded_at };
  }).sort((a, b) => b.waiting_hours - a.waiting_hours);
  // Recommendation only (the Service Manager assigns), by the same scoring the manager sees (services/service-recommend.js).
  const waitingPage = page(waiting, q);
  waitingPage.rows = waitingPage.rows.map((r) => ({ ...r, recommended: require('./service-recommend').recommend(db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(r.id)).list.map((e) => ({ id: e.id, name: e.name, open: e.open, same_city: same(e.city, r.city), why: e.why })) }));
  const assigned = rows.filter((r) => r.engineer_id).map((r) => ({ ...slim(r), assigned_at: r.assigned_at }));
  return { waiting: waitingPage, assigned_count: assigned.length, assigned: assigned.slice(0, 100), engineers: roster, note: 'The Service Manager assigns engineers. Recommendations are shown for information.', response_hours: pr.response_hours };
}

/* ------------------------------------------------------------------ calls and follow-ups: one list for the telephone */
function callList(user, q = {}) {
  guard(user); ensure();
  const t = today(); const now = Date.now();
  const rows = new Map(rowsFor(user, q).map((r) => [r.id, r]));
  const fu = base.followups(user, q);
  const item = (r, kind, label, dueMs) => ({ id: r.id, customer: r.customer, phone: r.phone, engineer: r.engineer, kind, label, due: istDay(dueMs), due_at: dueMs, overdue: dueMs < now, due_today: istDay(dueMs) === t, status: r.status, priority_label: r.priority_label, priority: r.priority });
  const items = []; const first = new Set();
  rows.forEach((r) => {
    if (r.callback_at && r.status !== 'closed') items.push(item(r, 'callback', 'Planned call', r.callback_at));
    else if (r.open && r.first_response_waiting) { const d = r.deadlines.find((x) => x.key === 'first_response'); items.push(item(r, 'first_call', 'First call to the customer', d ? d.due : now)); first.add(r.id); }
  });
  support.missedCalls(user).forEach((m) => items.push({ id: m.ticket, call_id: m.call_id, customer: m.customer || 'Unknown number', phone: m.phone, kind: 'missed', label: 'Customer called, nobody answered', due: istDay(m.at), due_at: num(m.at), overdue: now >= policy.missedCallDue(m.at), due_today: istDay(m.at) === t, status: null }));
  fu.items.filter((x) => !(x.kind === 'clarify' && first.has(x.id))).forEach((x) => { const r = rows.get(x.id); items.push({ ...x, priority: r && r.priority, priority_label: r && r.priority_label }); });
  const kinds = { missed: 'Missed calls', callback: 'Planned calls', first_call: 'First calls', ...fu.kinds };
  items.sort((a, b) => (b.overdue - a.overdue) || ((URGENCY[a.priority] ?? 2) - (URGENCY[b.priority] ?? 2)) || String(a.due).localeCompare(String(b.due)));
  const pick = q.kind ? items.filter((x) => x.kind === q.kind) : items;
  return { kinds, counts: Object.fromEntries(Object.keys(kinds).map((k) => [k, items.filter((x) => x.kind === k).length])), overdue: items.filter((x) => x.overdue).length, ...page(pick, q) };
}

/* ------------------------------------------------------------------ visits by category */
const VISIT_TABS = { to_book: 'Date to agree', today: 'Today', upcoming: 'Upcoming', to_confirm: 'Awaiting confirmation', reschedule: 'Reschedule requested', overdue: 'Overdue', done: 'Completed' };
function visitBoard(user, q = {}) {
  guard(user); ensure();
  const t = today();
  const all = base.visits(user, q).rows;
  const tabOf = (v) => {
    if (v.visit_done) return 'done'; if (!v.visit_date && v.confirmation !== 'reschedule_requested') return 'to_book';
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
  const out = rows.filter((r) => r.open || r.status === 'resolved').map((r) => ({ ...slim(r), warranty_end: r.warranty ? r.warranty.end_day : null, amc_id: r.amc ? r.amc.id : null, amc_expiry: r.amc ? r.amc.expiry_date : null }));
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
  const pick = tab === 'pending' ? pending : tab === 'unhappy' ? received.filter((x) => (x.rating && x.rating <= pr.negative_rating_max) || /not satisfied|pending concerns/i.test(x.outcome || '')) : received;
  return { tab, counts: { pending: pending.length, overdue: pending.filter((x) => x.overdue).length, received: received.length, unhappy: received.filter((x) => (x.rating && x.rating <= pr.negative_rating_max) || /not satisfied|pending concerns/i.test(x.outcome || '')).length }, average_rating: rated.length ? Math.round((rated.reduce((s, x) => s + Number(x.rating), 0) / rated.length) * 10) / 10 : null, statuses: base.CLOSE_STATUS, ...page(pick, q) };
}

/* ------------------------------------------------------------------ exceptions */
const EXCEPTIONS = {
  response: 'Response overdue (call, engineer or visit date)', resolution: 'Solution overdue', details: 'Details missing', duplicate: 'Possible duplicate to decide', call: 'Planned call not made', visit: 'Visit overdue', report: 'Report overdue', spares: 'Spare part waiting too long',
  feedback: 'Customer confirmation overdue', escalated: 'Open escalation', repeat: 'Repeat complaint on the same machine', unverified: 'Not validated after a day',
  not_satisfied: 'Customer not satisfied', type: 'Request type under correction',
};
function exceptions(user, q = {}) {
  guard(user); ensure();
  const pr = getRules();
  const rows = rowsFor(user, q);
  const spareOver = new Set(spares(user, { all: 1, size: 100000 }).rows.filter((s) => s.overdue && s.ticket).map((s) => s.ticket));
  const corr = new Set(db.prepare("SELECT entity_id FROM request_type_corrections WHERE status = 'sent'").all().map((x) => x.entity_id));
  const tests = {
    response: (r) => overdueResponse(r),
    visit: (r) => r.visit_overdue && (!pr.visit_overdue_days || r.visit_date <= istDay(Date.now() - pr.visit_overdue_days * DAY)),
    report: (r) => r.awaiting_report && Date.now() - num(r.visit_started_at || r.assigned_at || r.created_at) > pr.report_overdue_hours * 3600000,
    spares: (r) => spareOver.has(r.id),
    details: (r) => r.open && r.needs_check.length > 0,
    duplicate: (r) => r.open && r.duplicate_open,
    call: (r) => r.status !== 'closed' && !!r.callback_at && Date.now() > r.callback_at + 3600000,
    resolution: (r) => r.open && r.late.includes('resolution'),
    feedback: (r) => r.awaiting_confirmation && Date.now() - num(r.resolved_at) > pr.feedback_overdue_days * DAY,
    escalated: (r) => r.escalations_open > 0,
    repeat: (r) => r.open && r.repeat_count > 0,
    unverified: (r) => r.open && !r.verified_at && Date.now() - num(r.created_at) > DAY,
    not_satisfied: (r) => r.unhappy,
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
  const tickets = core.ticketRows(user).filter((r) => num(r.created_at) >= since && [r.id, r.customer, r.contact, r.phone, r.serial, r.product, r.machine && r.machine.model, r.order_id, r.lead_id, r.amc && r.amc.id, r.machine && r.machine.id].some((v) => String(v || '').toLowerCase().includes(needle)));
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

module.exports = { QUEUES, nextStep, callList, CARDS, COVERAGE, EXCEPTIONS, VISIT_TABS, EXTRA_REPORTS, ALL_REPORTS, DEFAULT_RULES, getRules, saveRules, ensure, dashboard, list, validation, assignment, visitBoard, coverage, correctType, spares, serviceReports, remindEngineer, feedback, exceptions, history, report, reportCsv, coverageOf };
