'use strict';

/**
 * Inside Sales panel (spec 2.7) — dashboard and Follow-up Monitoring (owner's three-panel brief, 12 Dec 2026, s8 and s12).
 *
 * Reads only. Every figure comes from the same records and filters as the Enquiry Desk (services/enquiry-desk.js,
 * services/inside-sales-analytics.js), so a card and the queue it opens always agree. Sales enquiries only: requests that
 * are Service or AMC (request_type, or the source / product rule in inside-sales-analytics.categoryOf) belong to the
 * Support / AMC Coordinator panels and are not counted here.
 *
 * Follow-up Monitoring shows what the Sales Engineers do (tasks, contact history, first-contact SLA) without letting Inside
 * Sales change any of it: no calls, messages, outcomes, dates, temperature or stage. The only action is an internal
 * reminder to the Sales Engineer (one per enquiry per day, audited); escalations use the existing exception escalation.
 */
const db = require('../db');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const norm = (s) => String(s || '').trim().toLowerCase();
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const open = (l) => !['won', 'lost'].includes(norm(l.status));
const PANEL_TIERS = ['inside_sales', 'super_admin', 'crm_admin'];
// Follow-up task types that belong to sales work (AMC renewal and payment calls belong to other desks).
const NON_SALES_TASK = /amc|renewal|payment|collection|service/i;

function guard(user) {
  if (!user || (!PANEL_TIERS.includes(user.tier) && user.role !== 'admin')) fail(403, 'The Inside Sales panel is for Inside Sales and the Super Admin');
}
function isSales(l) {
  const rt = norm(l.request_type);
  if (rt && rt !== 'sales') return false;
  return require('./inside-sales-analytics').categoryOf(l) === 'sales';
}
/** Visible, filtered sales enquiries (same visibility and filters as the desk) plus the product filter. */
function salesLeads(user, q = {}, opts = {}) {
  const analytics = require('./inside-sales-analytics');
  const { visibleLeadsFilter } = require('../routes/leads');
  const f = analytics.filtersFor(user, { ...q, category: '' });
  const all = require('./machine-type').attach(require('../routes/leads').readVisibleLeads(user, 'rowid')).filter(isSales);
  const prod = norm(q.product);
  const byProduct = (l) => !prod || norm(l.product).includes(prod) || norm(l.machine_type) === prod || norm(l.machine_type_label).includes(prod);
  const inPeriod = analytics.filterLeads(all, f).filter(byProduct);
  const current = opts.current ? analytics.filterLeads(all, { ...f, fromMs: 0, toMs: Number.MAX_SAFE_INTEGER }).filter(byProduct) : null;
  return { f, all, leads: inPeriod, current };
}
const contacted = (l) => !!(l.first_contacted_at || l.disposition);
// 13 Dec 2026: the shared overdue rule (lead-first-contact-sla.overdueRule), cached for a few seconds per request burst.
let ruleCache = { at: 0, fn: null };
const firstOverdue = (l, now) => { if (!ruleCache.fn || Math.abs(now - ruleCache.at) > 5000) ruleCache = { at: now, fn: require('./lead-first-contact-sla').overdueRule(now) }; return open(l) && ruleCache.fn(l); };

/* ------------------------------------------------------------------ dashboard */
// 23 Dec 2026 (Inside Sales Batch D): the complete Action Queue, 100 at a time (the dashboard lists the oldest 100).
function actionQueue(user, q = {}) {
  guard(user);
  const { buildDesk } = require('./enquiry-desk');
  return buildDesk(user, { ...q, queue: 'new', per_page: 1, action_queue: 1, action_limit: Math.min(100, Math.max(1, parseInt(q.limit, 10) || 100)), action_offset: q.offset, action_type: q.type }).action_queue;
}

// 24 Dec 2026 (NEW-IS-03): the desk build and the dashboard's own reads share one read of the person's visible enquiries.
function dashboard(user, q = {}) {
  return require('../routes/leads').withVisibleLeadsCache(() => dashboardNow(user, q));
}
function dashboardNow(user, q = {}) {
  guard(user);
  const now = Date.now();
  const { buildDesk } = require('./enquiry-desk');
  const desk = buildDesk(user, { ...q, queue: 'new', per_page: 10, action_queue: 1, action_limit: 100 });
  const { f, leads } = salesLeads(user, q);
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  const ids = new Set(leads.map((l) => String(l.id)));
  const hist = db.prepare('SELECT lead_id, new_owner_id, previous_owner_id, method, reason, created_at, actor_id FROM assignment_history WHERE created_at BETWEEN ? AND ? ORDER BY created_at DESC, id ASC').all(f.fromMs, f.toMs)
    .filter((h) => ids.has(String(h.lead_id)));
  // Assignment tiles classify each enquiry once by its latest successful assignment
  // (manual reassignment replaces the earlier automatic classification for that lead).
  const latestAssignment = new Map();
  for (const h of hist) if (h.new_owner_id && !latestAssignment.has(String(h.lead_id))) latestAssignment.set(String(h.lead_id), h);
  const auto = leads.filter((l) => l.owner_id && latestAssignment.has(String(l.id)) && norm(latestAssignment.get(String(l.id)).method) !== 'manual');
  const manual = leads.filter((l) => l.owner_id && latestAssignment.has(String(l.id)) && norm(latestAssignment.get(String(l.id)).method) === 'manual');
  const today = istDay(now); const todayStart = startOf(today); const todayEnd = todayStart + DAY - 1;
  const todayRows = require('./inside-sales-analytics').filterLeads(f ? salesLeads(user, { ...q, from: today, to: today }).all : [], { ...f, fromMs: todayStart, toMs: todayEnd });
  const c = desk.counts;
  // Each card opens the list that produced its number (same rule, same filters).
  const card = (key, label, value, target, hint) => ({ key, label, value, target, hint });
  const cards = [
    card('total', 'Total Sales Enquiries', leads.length, { section: 'enquiries' }, 'Received in the selected period'),
    card('today', 'Received Today', todayRows.length, { section: 'enquiries', today: true }, 'Created today (IST), with current filters'),
    card('assigned', 'Assigned Enquiries', auto.length + manual.length, { section: 'assignment', method: 'assigned', unique: true }, 'Distinct enquiries assigned in the period'),
    card('auto', 'Automatically Assigned', auto.length, { section: 'assignment', method: 'automatic', unique: true }, 'Distinct enquiries; latest period assignment was automatic'),
    card('manual', 'Manually Assigned', manual.length, { section: 'assignment', method: 'manual', unique: true }, 'Distinct enquiries; latest period assignment was manual'),
    card('waiting', 'Waiting for Assignment', c.unassigned, { section: 'exceptions', queue: 'unassigned' }, 'All open work; date range does not apply'),
  ];
  // Funnel: each stage counts enquiries that reached it (received >= assigned >= contacted >= quoted >= won).
  const quoted = (l) => ['quoted', 'won'].includes(norm(l.status)) || !!l.quotation_id;
  const funnel = [
    ['Received', leads.length], ['Assigned', leads.filter((l) => l.owner_id).length], ['Contacted', leads.filter((l) => l.owner_id && contacted(l)).length],
    ['Quoted', leads.filter((l) => quoted(l)).length], ['Won', leads.filter((l) => norm(l.status) === 'won').length],
  ].map(([stage, count]) => ({ stage, count }));
  const days = Math.round((startOf(f.to) - startOf(f.from)) / DAY) + 1;
  const trend = []; for (let i = 0; i < days && i < 400; i++) { const d = istDay(startOf(f.from) + i * DAY + 1); trend.push({ date: d, count: 0 }); }
  const tIdx = new Map(trend.map((t, i) => [t.date, i])); leads.forEach((l) => { const i = tIdx.get(istDay(num(l.created_at))); if (i != null) trend[i].count++; });
  const group = (rows, fn, label) => { const m = new Map(); rows.forEach((r) => { const k = fn(r) || 'Not recorded'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ [label]: k, count: n })); };
  const srcName = (s) => { const t = String(s || '').trim(); return t ? t.replace(/[_-]+/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase()).replace(/^Indiamart$/i, 'IndiaMART').replace(/^Justdial$/i, 'JustDial') : 'Not recorded'; };
  const byEng = new Map();
  leads.filter((l) => l.owner_id && latestAssignment.has(String(l.id))).forEach((l) => { const k = Number(l.owner_id); const r = byEng.get(k) || { employee_id: k, employee: names.get(k) || `Employee ${k}`, assigned: 0, open: 0, contacted: 0, overdue: 0 }; r.assigned++; if (open(l)) r.open++; if (contacted(l)) r.contacted++; if (firstOverdue(l, now)) r.overdue++; byEng.set(k, r); });
  const sla = desk.analytics && desk.analytics.reports ? desk.analytics.reports.sla : null;
  const exceptions = ['unassigned', 'overdue', 'details', 'duplicates', 'failed', 'language', 'location', 'invalid', 'assignment_exceptions', 'routing', 'number', 'missed'].map((k) => ({ queue: k, count: c[k] || 0 }));
  const recent = [
    ...leads.slice().sort((a, b) => num(b.created_at) - num(a.created_at)).slice(0, 8).map((l) => ({ at: num(l.created_at), what: 'Enquiry received', lead_id: l.id, customer: l.company || l.name || l.id, employee: null, detail: srcName(l.source) })),
    ...hist.slice(0, 8).map((h) => ({ at: num(h.created_at), what: h.new_owner_id ? (norm(h.method) === 'manual' ? 'Reassigned' : 'Assigned automatically') : 'Unassigned', lead_id: h.lead_id, customer: null, employee: h.new_owner_id ? (names.get(Number(h.new_owner_id)) || null) : null, detail: h.new_owner_id ? (h.reason || '') : (h.reason || '') })),
  ].sort((a, b) => b.at - a.at).slice(0, 10);
  const leadNames = new Map(leads.map((l) => [String(l.id), l.company || l.name || l.id])); recent.forEach((r) => { if (!r.customer) r.customer = leadNames.get(String(r.lead_id)) || r.lead_id; });
  const opts = desk.analytics ? desk.analytics.options : {};
  // 23 Dec 2026 (Inside Sales Batch C): the four headline figures of the one-person dashboard. Dealer items are the dealer
  // duplicate checks and dealer messages waiting for this login (same counts as the Dealer Desk tabs).
  let dealer = { allowed: false, claims: 0, messages: 0 };
  try { const o = require('./dealer-admin').overview(user); dealer = { allowed: !!(o.can.claims || o.can.answer), claims: o.can.claims ? Number(o.queues.claims) || 0 : 0, messages: o.can.answer ? Number(o.queues.messages) || 0 : 0 }; } catch (_) { /* no dealer rights */ }
  const headline = [
    card('new_today', 'New Enquiries Today', todayRows.length, { section: 'enquiries', today: true }, 'Sales enquiries received today (IST)'),
    card('attention', 'Needs Manual Attention', desk.action_queue.total, { section: 'dashboard', anchor: 'action-queue' }, 'Open items in the Action Queue, all dates'),
    card('overdue', 'Overdue First Contact', c.overdue, { section: 'followups', tab: 'overdue' }, 'Assigned, first contact deadline passed'),
    card('dealer', 'Open Dealer Items', dealer.claims + dealer.messages, { section: 'dealer' }, `${dealer.claims} duplicate check${dealer.claims === 1 ? '' : 's'} · ${dealer.messages} message${dealer.messages === 1 ? '' : 's'}`),
  ];
  return {
    period: { from: f.from, to: f.to }, cards, headline, action_queue: desk.action_queue, dealer,
    // Other open work kept one click away (all dates): assignment exceptions, invalid flags, missed calls and the older
    // records held for missing details (retired 23 Dec 2026; shown only while any remain).
    other_queues: ['assignment_exceptions', 'invalid', 'missed', 'details'].map((k) => ({ queue: k, count: c[k] || 0 })),
    funnel, trend,
    by_source: group(leads, (l) => srcName(l.source), 'source'), by_state: group(leads, (l) => l.state, 'state').slice(0, 12), by_city: group(leads, (l) => (l.city ? `${l.city}${l.state ? `, ${l.state}` : ''}` : null), 'city').slice(0, 12),
    assignment: { automatic: auto.length, manual: manual.length, waiting: c.unassigned, exceptions: c.assignment_exceptions || 0, by_engineer: [...byEng.values()].sort((a, b) => b.assigned - a.assigned) },
    first_contact: sla, exceptions, recent,
    options: { sources: opts.sources || [], states: opts.states || [], cities_by_state: opts.cities_by_state || {}, engineers: opts.engineers || [], statuses: ['new', 'assigned', 'contacted', 'quoted', 'won', 'lost'], products: [...new Set(leads.map((l) => l.machine_type_label || l.product).filter(Boolean))].sort().slice(0, 60) },
    // 23 Dec 2026 (Inside Sales audit DEF-IS-09): buildDesk returns these at the top level, not under options - reading
    // options made every flag false whatever the person's rights.
    can: { classify: !!desk.can_classify_requests, escalate: !!desk.can_escalate, review_duplicates: !!desk.can_review_duplicates },
  };
}

/* ------------------------------------------------------------------ follow-up monitoring */
// 13 Dec 2026: the page is built by services/first-contact-monitor (shared with the Sales Manager, State Head and Super
// Admin views): one row per open sales enquiry, deadline / next escalation, level, last reminder, read-only outcomes.
const TABS = require('./first-contact-monitor').TABS;
function followups(user, q = {}) {
  guard(user);
  const r = require('./first-contact-monitor').list(user, q);
  // next_action / sla kept for older callers of this endpoint
  r.rows = r.rows.map((x) => ({ ...x,
    next_action: x.kind === 'follow_up' ? { due: x.due_day, overdue: x.overdue_ms > 0 } : null,
    sla: x.kind === 'first_contact' ? { status: x.first_overdue ? 'overdue' : 'active', label: x.first_overdue ? 'Overdue' : 'Within time', due_at: x.deadline_at } : { status: 'contacted', label: 'Contacted' } }));
  return r;
}

/** Internal reminder to the assigned Sales Engineer (no customer contact, no change to the enquiry). Once per enquiry per day. */
function remind(user, leadId, body = {}) {
  guard(user);
  const { isLeadVisible } = require('../routes/leads');
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId));
  if (!l || !isLeadVisible(l, user) || !isSales(l)) fail(404, 'Enquiry not found');
  if (!l.owner_id) fail(409, 'This enquiry has no Sales Engineer yet; use Assignment & Routing');
  const note = String(body.note || '').trim().slice(0, 300);
  if (note.length < 5) fail(400, 'Write what the reminder is about (at least 5 characters)');
  // One reminder per enquiry per day (same once-key as before), recorded as the enquiry's "last reminder".
  const r = require('./lead-first-contact-sla').remindManual(l.id, user, note);
  if (r.status !== 200) fail(r.status, r.error);
  try { require('../routes/audit-log').audit(user.id, 'inside_sales_followup_reminder', 'lead', l.id, { to: l.owner_id, note }); } catch (_) { /* never block */ }
  return { ok: true, sent_to: Number(l.owner_id) };
}

/** Assignment & Routing history (read-only): who got which sales enquiry, how (automatic / manual) and why. Paged. */
function assignments(user, q = {}) {
  guard(user);
  // The dashboard's distinct-enquiry assignment cards must open the same status-filtered cohort.
  // The full history page keeps its older all-status behavior.
  const unique = String(q.unique) === 'true' || String(q.unique) === '1';
  const { f, leads } = salesLeads(user, { ...q, status: unique ? (q.status || '') : '' });
  const ids = new Set(leads.map((l) => String(l.id))); const byId = new Map(leads.map((l) => [String(l.id), l]));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  let rows = db.prepare('SELECT * FROM assignment_history WHERE created_at BETWEEN ? AND ? ORDER BY created_at DESC, id ASC').all(f.fromMs, f.toMs).filter((h) => ids.has(String(h.lead_id)));
  const method = norm(q.method);
  if (String(q.unique) === 'true' || String(q.unique) === '1') {
    const currentlyAssigned = new Set(leads.filter((l) => l.owner_id).map((l) => String(l.id)));
    rows = [...new Map(rows.filter(h => h.new_owner_id && currentlyAssigned.has(String(h.lead_id))).map(h => [String(h.lead_id), h])).values()];
    if (method === 'assigned') rows = rows.filter(h => h.new_owner_id);
    else if (method === 'automatic') rows = rows.filter(h => norm(h.method) !== 'manual');
    else if (method === 'manual') rows = rows.filter(h => norm(h.method) === 'manual');
  } else if (method === 'automatic') rows = rows.filter((h) => h.new_owner_id && norm(h.method) !== 'manual');
  else if (method === 'manual') rows = rows.filter((h) => h.new_owner_id && norm(h.method) === 'manual');
  else if (method === 'unassigned') rows = rows.filter((h) => !h.new_owner_id);
  // 13 Dec 2026 (startup automation brief s20): state-level fallback / general-enquiry assignments, enquiry reference and
  // customer search. Readable reason labels; the machine-readable code stays in `reason`.
  const policy = require('./assignment-policy'); policy.ensureSchema();
  if (method === 'state_fallback') rows = rows.filter((h) => h.new_owner_id && /^state_fallback/.test(String(h.basis || '')));
  else if (method === 'general') rows = rows.filter((h) => h.new_owner_id && /:general$/.test(String(h.basis || '')));
  const ref = norm(q.ref); const cust = norm(q.customer);
  if (ref) rows = rows.filter((h) => norm(h.lead_id).includes(ref));
  if (cust) rows = rows.filter((h) => { const l = byId.get(String(h.lead_id)) || {}; return [l.name, l.company, l.phone].some((v) => norm(v).includes(cust)); });
  const out = rows.map((h) => { const l = byId.get(String(h.lead_id)) || {}; return { at: num(h.created_at), lead_id: h.lead_id, customer: l.company || l.name || h.lead_id, state: l.state || h.state || null, city: l.city || null,
    from: h.previous_owner_id ? (names.get(Number(h.previous_owner_id)) || null) : null, to: h.new_owner_id ? (names.get(Number(h.new_owner_id)) || null) : null,
    method: h.new_owner_id ? (norm(h.method) === 'manual' ? 'Manual' : 'Automatic') : 'Not assigned', reason: h.reason || null, basis: h.basis || null,
    reason_label: policy.historyLabel(h), detail: h.detail || null, by: h.actor_id ? (names.get(Number(h.actor_id)) || null) : 'Assignment rule' }; });
  // Pending assignment attempts (all dates: pending work is never hidden by the period) and engineer workload.
  const pending = db.prepare(`SELECT id,name,company,state,city,product,created_at,assignment_failure_reason FROM leads WHERE owner_id IS NULL
    AND LOWER(COALESCE(status,'new'))='new' AND COALESCE(request_type,'sales')='sales' AND COALESCE(duplicate_hold,0)=0 ORDER BY created_at ASC LIMIT 200`).all()
    .filter((l) => require('../routes/leads').isLeadVisible(l, user) || (user.tier === 'inside_sales' && !l.state))
    .map((l) => ({ lead_id: l.id, customer: l.company || l.name, state: l.state, city: l.city, product: l.product, received: num(l.created_at), reason: l.assignment_failure_reason || 'Waiting for the next automatic attempt' }));
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const att = new Map(db.prepare('SELECT user_id,status FROM attendance WHERE work_date=?').all(today).map((r) => [Number(r.user_id), r.status]));
  const workload = db.prepare(`SELECT u.id,u.name,u.state,u.is_active,u.availability_status,COALESCE(u.accepts_general_enquiries,0) g,
    (SELECT COUNT(*) FROM leads l WHERE l.owner_id=u.id AND l.status NOT IN ('won','lost')) open FROM users u WHERE u.tier='sales_engineer' AND u.role='staff' ORDER BY open ASC, u.name`).all()
    .filter((u) => !f.state || !u.state || norm(u.state) === norm(f.state) || db.prepare('SELECT 1 FROM sales_engineer_state_coverage WHERE user_id=? AND state=?').get(u.id, f.state))
    .map((u) => { const a = att.get(Number(u.id)); const avail = u.availability_status || 'Active';
      const why = !u.is_active ? 'Account inactive' : !a ? 'Not checked in today' : a !== 'checked_in' ? a.replace(/_/g, ' ') : avail !== 'Active' ? avail : null;
      return { id: u.id, name: u.name, open: u.open, available: !why, why_not: why, accepts_general: Number(u.g) === 1 }; });
  const size = Math.min(Math.max(parseInt(q.size, 10) || 25, 10), 100); const page = Math.max(parseInt(q.page, 10) || 1, 1);
  return { period: { from: f.from, to: f.to }, total: out.length, page, size, rows: out.slice((page - 1) * size, page * size), pending, workload,
    state_level_fallback: policy.stateFallbackEnabled(),
    rules_note: 'Assignment rules (coverage, availability, check-in, language, workload, fair rotation, dealer preference) are set by the Super Admin. Inside Sales can view them and reassign with a reason; no distance-based assignment.' };
}

module.exports = { dashboard, actionQueue, followups, remind, assignments, isSales, TABS };
