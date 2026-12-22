'use strict';

/**
 * State Head screen set, part 2 (24 Oct 2026, owner's 12-screen mockup; spec 2.3): Customers, Orders, Follow-ups &
 * Reminders, Customer Visits, Sales Targets & Performance and Reports. One read-only payload per screen, scoped exactly
 * like the other panel screens (services/state-head-dashboard.js: a State Head gets their state, a Branch Head their
 * branch, a Sales Manager their team). Dealers and Expenses use their existing scoped APIs (/api/dealers,
 * /api/expenses); reassignment uses /api/state-panel/reassign*. Nothing is invented: no target -> "Not set".
 */

const db = require('../db');
const { resolveState, scopeLabel, scopeLeads, scopeTeam, branchOf } = require('./state-head-dashboard');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const PER_PAGE = [10, 25, 50];
const CITY_ALIASES = { bangalore: 'Bengaluru', bengaluru: 'Bengaluru', mysore: 'Mysuru', mysuru: 'Mysuru', mangalore: 'Mangaluru', mangaluru: 'Mangaluru', hubballi: 'Hubli', hubli: 'Hubli' };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const inList = (ids) => ids.map(() => '?').join(',');
const parseAmount = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v > 0 ? v : 0; const s = String(v); if (s.includes('-')) return 0; const c = s.replace(/[^0-9.]/g, ''); return c ? parseFloat(c) || 0 : 0; };
const orderValue = (o) => (num(o.total_amount) > 0 ? num(o.total_amount) : num(o.net_amount) > 0 ? num(o.net_amount) : parseAmount(o.amount));
const taskDone = (t) => Number(t.done) === 1 || ['done', 'completed'].includes(String(t.status || '').toLowerCase());
const taskCancelled = (t) => String(t.status || '').toLowerCase() === 'cancelled' || num(t.cancelled_at) > 0;

function period(q) {
  const today = istDay(Date.now());
  const to = isDate(q.to) ? q.to : today;
  const from = isDate(q.from) ? q.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  return { from, to, today, fromMs: startOf(from), toMs: endOf(to) };
}

function context(user, q) {
  const state = resolveState(user, q.state, { team: true });
  if (!state) fail(400, 'No active state is configured');
  const leads = scopeLeads(user, state);
  const ids = leads.map((l) => l.id);
  const rows = (sql, ...extra) => (ids.length ? db.prepare(sql.replace('@IDS', inList(ids))).all(...ids, ...extra) : []);
  const people = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active FROM users').all();
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const team = scopeTeam(user, state, people, SE_TIERS);
  const placeOf = (l) => {
    const raw = String((l && l.city) || '').trim();
    if (!raw || same(raw, state)) return 'City not recorded';
    return CITY_ALIASES[raw.toLowerCase()] || raw.replace(/\b\w/g, (c) => c.toUpperCase());
  };
  return { state, label: scopeLabel(user, state), leads, leadById: new Map(leads.map((l) => [l.id, l])), rows, nameOf, team, placeOf };
}

function page(items, q) {
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  return { items: items.slice((p - 1) * perPage, p * perPage), total: items.length, page: p, pages, per_page: perPage };
}
const textMatch = (q, ...vals) => { const s = String(q.search || '').trim().toLowerCase(); return !s || vals.filter(Boolean).join(' ').toLowerCase().includes(s); };

/* ---------------------------------------------------------------- customers (derived from enquiries) */
function customers(user, q) {
  const c = context(user, q);
  const orders = c.rows('SELECT lead_id FROM orders WHERE lead_id IN (@IDS)');
  const withOrder = new Set(orders.map((o) => o.lead_id));
  const lastAct = new Map(); for (const a of c.rows('SELECT lead_id, MAX(created_at) AS at FROM lead_actions WHERE lead_id IN (@IDS) GROUP BY lead_id')) lastAct.set(a.lead_id, num(a.at));
  const byKey = new Map();
  for (const l of c.leads) {
    const name = String(l.company || l.name || '').trim(); if (!name) continue;
    const key = `${name.toLowerCase()}|${String(l.phone || '').replace(/\D/g, '').slice(-10)}`;
    const cur = byKey.get(key) || { key, customer: name, contact: l.company && l.name && l.company !== l.name ? l.name : null, phone: l.phone || null, city: c.placeOf(l), type: l.dealer_id ? 'Dealer' : 'Direct', enquiries: 0, orders: 0, last_activity: 0, lead_ids: [] };
    cur.enquiries += 1; if (withOrder.has(l.id)) cur.orders += 1; cur.lead_ids.push(l.id);
    cur.last_activity = Math.max(cur.last_activity, lastAct.get(l.id) || 0, num(l.created_at));
    byKey.set(key, cur);
  }
  let items = [...byKey.values()].map((x) => ({ ...x, latest_lead_id: x.lead_ids[x.lead_ids.length - 1], lead_ids: undefined }));
  const all = items;
  items = items.filter((x) => textMatch(q, x.customer, x.contact, x.phone, x.city) && (!q.branch || same(x.city, q.branch)) && (!q.type || x.type === q.type))
    .sort((a, b) => b.last_activity - a.last_activity);
  return { scope_label: c.label, ...page(items, q), options: { branches: [...new Set(all.map((x) => x.city))].sort(), types: ['Direct', 'Dealer'] }, kpis: { customers: all.length, with_orders: all.filter((x) => x.orders > 0).length, dealer_customers: all.filter((x) => x.type === 'Dealer').length } };
}

/* ---------------------------------------------------------------- orders */
const ORDER_STATUS = (o) => {
  if (String(o.installation_status) === 'completed' || String(o.stage || '').toLowerCase() === 'completed') return 'Completed';
  if (String(o.dispatch_status) === 'dispatched') return 'Dispatched';
  if (String(o.production_status) === 'complete') return 'Ready to Dispatch';
  if (String(o.production_status) === 'in_progress') return 'In Production';
  if (String(o.confirmation_status) === 'confirmed') return 'Confirmed';
  return 'Received';
};
function orders(user, q) {
  const c = context(user, q); const { fromMs, toMs, from, to } = period(q);
  const all = c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS)').map((o) => {
    const l = c.leadById.get(o.lead_id) || {};
    return { id: o.id, lead_id: o.lead_id, customer: l.company || l.name || o.lead_id, branch: c.placeOf(l), item: o.item || null, value: orderValue(o), order_date: num(o.order_date) || null, status: ORDER_STATUS(o), dispatch: String(o.dispatch_status) === 'dispatched' ? 'Dispatched' : (String(o.installation_status) === 'completed' ? 'Completed' : 'Pending'), owner: l.owner_id ? (c.nameOf.get(l.owner_id) || 'Unknown user') : 'Unassigned', credit_hold: Number(o.credit_hold) === 1 };
  });
  const inPeriod = all.filter((o) => o.order_date && o.order_date >= fromMs && o.order_date <= toMs);
  const items = inPeriod.filter((o) => textMatch(q, o.id, o.customer, o.item, o.owner) && (!q.branch || same(o.branch, q.branch)) && (!q.status || o.status === q.status)).sort((a, b) => (b.order_date || 0) - (a.order_date || 0));
  const statuses = ['Received', 'Confirmed', 'In Production', 'Ready to Dispatch', 'Dispatched', 'Completed'];
  return { scope_label: c.label, period: { from, to }, ...page(items, q), kpis: { orders: inPeriod.length, value: inPeriod.reduce((s, o) => s + o.value, 0), pending_dispatch: all.filter((o) => o.dispatch === 'Pending').length, on_hold: all.filter((o) => o.credit_hold).length }, options: { branches: [...new Set(all.map((o) => o.branch))].sort(), statuses } };
}

/* ---------------------------------------------------------------- follow-ups & reminders (tasks) */
function followups(user, q) {
  const c = context(user, q); const { today } = period(q);
  const all = c.rows('SELECT * FROM tasks WHERE lead_id IN (@IDS)').filter((t) => !taskCancelled(t)).map((t) => {
    const l = c.leadById.get(t.lead_id) || {}; const due = t.due_date || (t.due_at ? istDay(t.due_at) : null); const done = taskDone(t);
    const status = done ? 'Completed' : !due ? 'Upcoming' : due < today ? 'Overdue' : due === today ? 'Due Today' : 'Upcoming';
    const owner = t.owner_id || l.owner_id;
    return { id: t.id, lead_id: t.lead_id, due_date: due, due_at: num(t.due_at) || null, customer: l.company || l.name || t.lead_id, type: t.type || 'Follow-up', next_action: t.next_action || null, assigned_to: owner ? (c.nameOf.get(owner) || 'Unknown user') : 'Unassigned', owner_id: owner || null, status, priority: ['high', 'medium', 'low'].includes(String(l.priority || '').toLowerCase()) ? String(l.priority).toLowerCase() : null };
  });
  const open = all.filter((t) => t.status !== 'Completed');
  const tabs = { all: open.length, overdue: open.filter((t) => t.status === 'Overdue').length, today: open.filter((t) => t.status === 'Due Today').length, upcoming: open.filter((t) => t.status === 'Upcoming').length, completed: all.length - open.length };
  const want = { overdue: 'Overdue', today: 'Due Today', upcoming: 'Upcoming', completed: 'Completed' }[q.tab];
  const items = (q.tab === 'completed' ? all : open).filter((t) => (!want || t.status === want) && textMatch(q, t.customer, t.lead_id, t.type, t.assigned_to) && (!q.assigned || String(t.owner_id) === String(q.assigned)))
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) || (a.due_at || 0) - (b.due_at || 0));
  return { scope_label: c.label, today, tabs, ...page(items, q), options: { sales_engineers: c.team.map((u) => ({ id: u.id, name: u.name })) } };
}

/* ---------------------------------------------------------------- customer visits */
function visits(user, q) {
  const c = context(user, q); const { fromMs, toMs, from, to } = period(q);
  const cols = new Set(db.prepare('PRAGMA table_info(lead_actions)').all().map((x) => x.name));
  const all = c.rows("SELECT * FROM lead_actions WHERE lead_id IN (@IDS) AND type IN ('visit','meeting')").map((a) => {
    const l = c.leadById.get(a.lead_id) || {};
    const outcome = cols.has('visit_status') && a.visit_status ? String(a.visit_status).replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) : 'Completed';
    return { id: a.id, at: num(a.created_at), lead_id: a.lead_id, customer: l.company || l.name || a.lead_id, location: c.placeOf(l), engineer: c.nameOf.get(a.user_id) || 'Unknown user', engineer_id: a.user_id, purpose: (cols.has('purpose') && a.purpose) || (a.type === 'meeting' ? 'Meeting' : 'Customer visit'), notes: String(a.notes || '').slice(0, 160), outcome, gps: Boolean(a.gps_lat && a.gps_lng) };
  });
  const inP = all.filter((v) => v.at >= fromMs && v.at <= toMs);
  const items = inP.filter((v) => textMatch(q, v.customer, v.engineer, v.purpose, v.notes) && (!q.branch || same(v.location, q.branch)) && (!q.assigned || String(v.engineer_id) === String(q.assigned))).sort((a, b) => b.at - a.at);
  return { scope_label: c.label, period: { from, to }, ...page(items, q), kpis: { visits: inP.length, with_gps: inP.filter((v) => v.gps).length, engineers: new Set(inP.map((v) => v.engineer_id)).size }, options: { branches: [...new Set(all.map((v) => v.location))].sort(), sales_engineers: c.team.map((u) => ({ id: u.id, name: u.name })) } };
}

/* ---------------------------------------------------------------- sales targets & achievement */
function targets(user, q) {
  const c = context(user, q);
  const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : istDay(Date.now()).slice(0, 7);
  const mFrom = startOf(`${month}-01`); const [y, m] = month.split('-').map(Number); const mTo = startOf(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)) - 1;
  const teamIds = c.team.map((u) => u.id);
  let tgt = new Map();
  try { if (teamIds.length) tgt = new Map(db.prepare(`SELECT user_id, target_revenue FROM user_targets WHERE month = ? AND user_id IN (${inList(teamIds)})`).all(month, ...teamIds).map((r) => [r.user_id, num(r.target_revenue)])); } catch (_) { tgt = new Map(); }
  const ords = c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS) AND order_date >= ? AND order_date <= ?', mFrom, mTo);
  const leadsIn = c.leads.filter((l) => num(l.created_at) >= mFrom && num(l.created_at) <= mTo);
  const rows = c.team.map((u) => {
    const mine = ords.filter((o) => Number((c.leadById.get(o.lead_id) || {}).owner_id) === Number(u.id));
    const ach = mine.reduce((s, o) => s + orderValue(o), 0); const t = tgt.get(u.id) || 0;
    const myLeads = leadsIn.filter((l) => Number(l.owner_id) === Number(u.id)).length;
    return { id: u.id, name: u.name, branch: u.branch || '—', target: t || null, achievement: ach, completion_pct: t > 0 ? Math.round((ach / t) * 100) : null, orders_won: mine.length, enquiries: myLeads, conversion_pct: pct(mine.length, myLeads) };
  }).sort((a, b) => (b.achievement - a.achievement) || a.name.localeCompare(b.name));
  const totT = rows.reduce((s, r) => s + (r.target || 0), 0); const totA = rows.reduce((s, r) => s + r.achievement, 0);
  return { scope_label: c.label, month, items: rows, kpis: { target: totT || null, achievement: totA, completion_pct: totT > 0 ? Math.round((totA / totT) * 100) : null, orders_won: ords.length, avg_conversion_pct: pct(ords.length, leadsIn.length) }, targets_set: rows.filter((r) => r.target).length };
}

/* ---------------------------------------------------------------- reports */
const REPORTS = [
  { key: 'sales', title: 'Branch-wise Sales Report', desc: 'Orders and order value by branch.' },
  { key: 'city', title: 'Customer City Sales Report', desc: 'Orders and order value by the customer\'s city (missing cities listed).' },
  { key: 'performance', title: 'Employee Performance Report', desc: 'Enquiries, calls, visits, quotations and orders per Sales Engineer.' },
  { key: 'response', title: 'Lead Response Time Report', desc: 'Time from assignment to first contact, and response deadlines missed.' },
  { key: 'lost', title: 'Lost Leads Analysis', desc: 'Lost enquiries by the reason recorded on the last call.' },
  { key: 'service', title: 'Service Escalation Report', desc: 'Open, overdue and escalated service complaints.' },
  { key: 'source', title: 'Lead Source Report', desc: 'Enquiries by source, and how many reached a quotation and an order.' },
  { key: 'product', title: 'Product-wise Report', desc: 'Enquiries, quotations, orders and order value per product.' },
  { key: 'revenue', title: 'Order / Revenue Report', desc: 'Orders and order value by month.' },
  { key: 'forecast', title: 'Forecast Pipeline', desc: 'Open quotations by stage with their value (no probabilities assumed).' },
  { key: 'calling', title: 'Calling, Visits & Attendance Report', desc: 'Per person: days present, login / logout, working hours, breaks, field visits, calls by outcome and reach rate.' },
];
function report(user, q) {
  const c = context(user, q); const { fromMs, toMs, from, to } = period(q);
  // 3 Dec 2026 (Branch Head spec: branch-level reports): the same reports, named for the viewer's scope.
  const named = (x) => (user.tier === 'branch_head' ? { ...x, title: x.title.replace(/^Branch-wise /, 'Branch ') } : x);
  if (!q.key) return { scope_label: c.label, reports: REPORTS.map(named) };
  // 4 Dec 2026 (owner's testing sheet: "merge all the report sheets into one, with a View all reports option on top"):
  // key=all returns every report of the same period and scope in one answer (the screen and the one Excel workbook).
  if (q.key === 'all') {
    const { from: pf, to: pt } = period(q);
    const all = REPORTS.map((x) => { try { const one = report(user, { ...q, key: x.key }); return { key: x.key, title: named(x).title, desc: x.desc, columns: one.columns || [], rows: one.rows || [] }; } catch (e) { return { key: x.key, title: named(x).title, desc: x.desc, columns: ['Note'], rows: [[e.message || 'Could not build this report']] }; } });
    return { scope_label: c.label, period: { from: pf, to: pt }, report: { key: 'all', title: 'All reports' }, all };
  }
  const r = REPORTS.find((x) => x.key === q.key); if (!r) fail(404, 'Unknown report');
  if (r.key === 'calling') { const cr = require('./team-status').callingReport(user, q); return { scope_label: cr.scope_label, period: cr.period, report: r, columns: cr.columns, rows: cr.rows }; }
  const inP = (ms) => num(ms) >= fromMs && num(ms) <= toMs;
  let columns = []; let rows = [];
  if (r.key === 'sales') {
    const by = new Map();
    for (const o of c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS)')) { if (!inP(o.order_date)) continue; const k = branchOf(c.leadById.get(o.lead_id) || {}); const s = by.get(k) || { orders: 0, value: 0 }; s.orders += 1; s.value += orderValue(o); by.set(k, s); }
    columns = ['Branch', 'Orders', 'Order value (₹)']; rows = [...by.entries()].sort((a, b) => b[1].value - a[1].value).map(([k, s]) => [k, s.orders, Math.round(s.value)]);
  } else if (r.key === 'city') {
    const by = new Map();
    for (const o of c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS)')) { if (!inP(o.order_date)) continue; const k = c.placeOf(c.leadById.get(o.lead_id)); const s = by.get(k) || { orders: 0, value: 0 }; s.orders += 1; s.value += orderValue(o); by.set(k, s); }
    columns = ['Customer city', 'Orders', 'Order value (₹)']; rows = [...by.entries()].sort((a, b) => b[1].value - a[1].value).map(([k, s]) => [k, s.orders, Math.round(s.value)]);
  } else if (r.key === 'performance') {
    const acts = c.rows('SELECT user_id, type, created_at FROM lead_actions WHERE lead_id IN (@IDS)').filter((a) => inP(a.created_at));
    const quotes = c.rows('SELECT lead_id, created_by, created_at FROM quotations WHERE lead_id IN (@IDS)').filter((x) => inP(x.created_at));
    const ords = c.rows('SELECT lead_id, order_date FROM orders WHERE lead_id IN (@IDS)').filter((o) => inP(o.order_date));
    columns = ['Sales Engineer', 'Enquiries', 'Calls', 'Visits', 'Quotations', 'Orders', 'Conversion %'];
    rows = c.team.map((u) => { const en = c.leads.filter((l) => Number(l.owner_id) === u.id && inP(l.created_at)).length; const or = ords.filter((o) => Number((c.leadById.get(o.lead_id) || {}).owner_id) === u.id).length; return [u.name, en, acts.filter((a) => a.user_id === u.id && a.type === 'call').length, acts.filter((a) => a.user_id === u.id && a.type === 'visit').length, quotes.filter((x) => Number(x.created_by) === u.id).length, or, pct(or, en) ?? '—']; });
  } else if (r.key === 'response') {
    columns = ['Sales Engineer', 'Enquiries assigned', 'Contacted', 'Average first response (hours)', 'Response deadline missed'];
    rows = c.team.map((u) => { const mine = c.leads.filter((l) => Number(l.owner_id) === u.id && inP(l.assigned_at || l.created_at)); const contacted = mine.filter((l) => l.first_contacted_at && l.assigned_at); const avg = contacted.length ? Math.round((contacted.reduce((s, l) => s + Math.max(0, num(l.first_contacted_at) - num(l.assigned_at)), 0) / contacted.length / 3600000) * 10) / 10 : '—'; return [u.name, mine.length, contacted.length, avg, mine.filter((l) => Number(l.sla_breached) === 1).length]; });
  } else if (r.key === 'lost') {
    const lost = c.leads.filter((l) => String(l.status).toLowerCase() === 'lost' && inP(l.disposition_updated_at || l.created_at));
    const by = new Map(); for (const l of lost) { const k = l.disposition ? String(l.disposition).replace(/_/g, ' ') : 'Reason not recorded'; by.set(k, (by.get(k) || 0) + 1); }
    columns = ['Reason', 'Lost enquiries', 'Share %']; rows = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, n, pct(n, lost.length)]);
  } else if (r.key === 'service') {
    let sc = []; try { sc = c.rows('SELECT * FROM service_complaints WHERE lead_id IN (@IDS)'); } catch (_) { sc = []; }
    const by = new Map(); for (const s of sc) { if (!inP(s.created_at)) continue; const k = String(s.status || 'open'); const v = by.get(k) || { n: 0, esc: 0 }; v.n += 1; if (Number(s.escalated) === 1 || s.escalated_at) v.esc += 1; by.set(k, v); }
    columns = ['Status', 'Complaints', 'Escalated']; rows = [...by.entries()].map(([k, v]) => [k.replace(/_/g, ' '), v.n, v.esc]);
  } else if (r.key === 'source' || r.key === 'product') {
    const quoted = new Set(c.rows('SELECT DISTINCT lead_id FROM quotations WHERE lead_id IN (@IDS)').map((x) => x.lead_id));
    const ordBy = new Map();
    for (const o of c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS)')) { const v = ordBy.get(o.lead_id) || { n: 0, value: 0 }; v.n += 1; v.value += orderValue(o); ordBy.set(o.lead_id, v); }
    const by = new Map();
    for (const l of c.leads) {
      if (!inP(l.created_at)) continue;
      const k = r.key === 'source' ? (String(l.source || '').trim() || 'Not recorded') : (String(l.product || '').trim() || 'Not recorded');
      const v = by.get(k) || { n: 0, q: 0, o: 0, value: 0 };
      v.n += 1; if (quoted.has(l.id)) v.q += 1;
      const ov = ordBy.get(l.id); if (ov) { v.o += 1; v.value += ov.value; }
      by.set(k, v);
    }
    columns = [r.key === 'source' ? 'Source' : 'Product', 'Enquiries', 'With quotation', 'With order', 'Order value (₹)', 'Conversion %'];
    rows = [...by.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, v.n, v.q, v.o, Math.round(v.value), pct(v.o, v.n) ?? '—']);
  } else if (r.key === 'revenue') {
    const by = new Map();
    for (const o of c.rows('SELECT * FROM orders WHERE lead_id IN (@IDS)')) {
      if (!inP(o.order_date)) continue;
      const k = istDay(o.order_date).slice(0, 7); const v = by.get(k) || { n: 0, value: 0 }; v.n += 1; v.value += orderValue(o); by.set(k, v);
    }
    columns = ['Month', 'Orders', 'Order value (₹)']; rows = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, v.n, Math.round(v.value)]);
  } else if (r.key === 'forecast') {
    const won = new Set(c.rows('SELECT quote_id FROM orders WHERE lead_id IN (@IDS) AND quote_id IS NOT NULL').map((o) => o.quote_id));
    const stageOf = (x) => {
      const st = String(x.status || '').toLowerCase();
      if (x.approval_status === 'pending') return 'Awaiting discount approval';
      if (/changes/i.test(String(x.customer_response || '')) || num(x.counter_offer_amount) > 0) return 'Negotiation';
      if (st === 'viewed') return 'Viewed by customer';
      if (st === 'sent') return 'Sent to customer';
      return 'Draft';
    };
    const by = new Map();
    for (const x of c.rows('SELECT * FROM quotations WHERE lead_id IN (@IDS)')) {
      const st = String(x.status || '').toLowerCase();
      if (won.has(x.id) || ['won', 'accepted', 'rejected', 'expired', 'lost', 'cancelled'].includes(st)) continue;
      const k = stageOf(x); const v = by.get(k) || { n: 0, value: 0 };
      v.n += 1; v.value += num(x.gross_amount) > 0 ? num(x.gross_amount) : parseAmount(x.amount); by.set(k, v);
    }
    const order = ['Draft', 'Awaiting discount approval', 'Sent to customer', 'Viewed by customer', 'Negotiation'];
    columns = ['Stage', 'Open quotations', 'Quoted value (₹)']; rows = order.filter((k) => by.has(k)).map((k) => [k, by.get(k).n, Math.round(by.get(k).value)]);
  }
  return { scope_label: c.label, period: { from, to }, report: named(r), columns, rows };
}

// Team = the live Team Status board (services/team-status.js): status now, login / logout, breaks, calls by outcome,
// pending calls.
// ---------------------------------------------------------------- activity history + documents (3 Dec 2026)
// State Head panel spec 3 ("reusable components: activity history, document management") and 4 ("all important actions
// recorded in the activity history"). Both use the same configurable scope as every list here (context(): a State Head
// gets their state, a Branch Head their branch, a Sales Manager their team) - no role rule lives in the screen.
const HISTORY_KINDS = {
  enquiry: /^(lead|enquir|assign|reassign|call|followup|follow_up|visit|factory_visit|appointment|external_lead|whatsapp|technical_data|customer_requirement|existing_customer|create_field_visit|start_field_visit)/i,
  quotation: /^(quotation|quote|discount|price|po_|customer_po|approval)/i,
  order: /^(order|payment|collection|proforma|dispatch|installation|credit|tally)/i,
  expense: /^(expense|advance)/i,
  service: /^(service|spare|amc)/i,
  targets: /(target|_performance$|training)/i,
  people: /^(attendance|user|staff|leave|apply_leave|break|location|login|logout|status_|check_in|check_out|request_attendance|password|impersonation|update_profile|deactivated|provisioned)/i,
};
const actionLabel = (a) => String(a || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
function detailText(raw) {
  let d = null; try { d = JSON.parse(raw || 'null'); } catch (_) { return String(raw || '').slice(0, 160); }
  if (!d || typeof d !== 'object') return d == null ? '' : String(d).slice(0, 160);
  return Object.entries(d).filter(([, v]) => v != null && v !== '' && typeof v !== 'object').slice(0, 5)
    .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v).slice(0, 60)}`).join(' · ');
}
function history(user, q) {
  const c = context(user, q); const p = period(q);
  const people = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active FROM users').all();
  // Actors in scope: everyone of this state (all roles) for a State Head, the branch / team otherwise, and the viewer.
  // Company-wide roles (Super Admin, Sales Head ...) count only through records in scope, never as "people of the state".
  const COMPANY_WIDE = ['super_admin', 'crm_admin', 'hr_admin', 'sales_head', 'sales_director', 'management_viewer', 'accounts', 'purchase_stores', 'production', 'marketing_manager', 'sub_marketer'];
  const teamAll = scopeTeam(user, c.state, people, [...new Set(people.map((u) => u.tier).filter((t) => t && !COMPANY_WIDE.includes(t)))]);
  const actorIds = new Set([user.id, ...teamAll.map((u) => u.id)]);
  const leadIds = new Set(c.leads.map((l) => l.id));
  const quoteIds = new Set(c.rows('SELECT id FROM quotations WHERE lead_id IN (@IDS)').map((r) => r.id));
  const orderIds = new Set(c.rows('SELECT id FROM orders WHERE lead_id IN (@IDS)').map((r) => r.id));
  const inScope = (r) => actorIds.has(r.actor_id)
    || (/^lead/.test(r.entity_type || '') && leadIds.has(r.entity_id))
    || (/^quotation/.test(r.entity_type || '') && quoteIds.has(r.entity_id))
    || (/^order/.test(r.entity_type || '') && orderIds.has(r.entity_id));
  const raw = db.prepare('SELECT * FROM audit_logs WHERE created_at BETWEEN ? AND ? ORDER BY created_at DESC, id DESC LIMIT 20000').all(p.fromMs, p.toMs).filter(inScope);
  const kindOf = (a) => Object.keys(HISTORY_KINDS).find((k) => HISTORY_KINDS[k].test(a || '')) || 'other';
  let items = raw.map((r) => ({ id: r.id, at: r.created_at, actor_id: r.actor_id, who: c.nameOf.get(r.actor_id) || (r.actor_id ? `User ${r.actor_id}` : 'System'),
    action: r.action, label: actionLabel(r.action), kind: kindOf(r.action), entity_type: r.entity_type, entity_id: r.entity_id, details: detailText(r.details) }));
  const counts = { all: items.length };
  Object.keys(HISTORY_KINDS).concat('other').forEach((k) => { counts[k] = items.filter((i) => i.kind === k).length; });
  if (q.kind && counts[q.kind] !== undefined && q.kind !== 'all') items = items.filter((i) => i.kind === q.kind);
  if (q.actor) items = items.filter((i) => String(i.actor_id) === String(q.actor));
  if (q.search) { const s = String(q.search).toLowerCase(); items = items.filter((i) => `${i.who} ${i.label} ${i.entity_id} ${i.details}`.toLowerCase().includes(s)); }
  const actors = [...new Set(raw.map((r) => r.actor_id).filter(Boolean))].map((id) => ({ id, name: c.nameOf.get(id) || `User ${id}` })).sort((a, b) => a.name.localeCompare(b.name));
  return { scope_label: c.label, state: c.state, period: { from: p.from, to: p.to }, counts, kinds: ['all', ...Object.keys(HISTORY_KINDS), 'other'], options: { actors }, ...page(items, q) };
}
function documents(user, q) {
  const c = context(user, q);
  const items = [];
  const leadName = (id) => { const l = c.leadById.get(id); return l ? (l.company || l.name || id) : id; };
  c.rows('SELECT d.id, d.lead_id, d.category, d.original_name, d.file_size, d.mime_type, d.created_at, d.uploaded_by FROM lead_documents d WHERE d.lead_id IN (@IDS)').forEach((d) => items.push({
    type: 'customer', type_label: d.category ? `Customer document · ${d.category}` : 'Customer document', name: d.original_name, lead_id: d.lead_id, customer: leadName(d.lead_id),
    at: d.created_at, by: c.nameOf.get(d.uploaded_by) || '', size: d.file_size || null, url: `/api/leads/${encodeURIComponent(d.lead_id)}/documents/${d.id}/download` }));
  const hasPoHist = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'customer_po_history'").get();
  if (hasPoHist) c.rows("SELECT h.id, h.po_number, h.file, h.created_at, h.recorded_by, h.quotation_id, q.lead_id FROM customer_po_history h JOIN quotations q ON q.id = h.quotation_id WHERE q.lead_id IN (@IDS) AND h.file IS NOT NULL AND h.file != ''").forEach((h) => items.push({
    type: 'po', type_label: 'Customer PO', name: `PO ${h.po_number || ''}`.trim(), lead_id: h.lead_id, customer: leadName(h.lead_id), at: h.created_at, by: c.nameOf.get(h.recorded_by) || '', url: `/api/quotations/customer-po-file/${h.id}` }));
  c.rows("SELECT id, lead_id, status, version_number, created_at, created_by FROM quotations WHERE lead_id IN (@IDS) AND COALESCE(status, '') NOT IN ('draft', 'cancelled')").forEach((qt) => items.push({
    type: 'quotation', type_label: 'Quotation PDF', name: `${qt.id}${qt.version_number > 1 ? ` (revision ${qt.version_number})` : ''}`, lead_id: qt.lead_id, customer: leadName(qt.lead_id), at: qt.created_at, by: c.nameOf.get(qt.created_by) || '', url: `/api/quotations/${encodeURIComponent(qt.id)}/pdf` }));
  items.sort((a, b) => num(b.at) - num(a.at));
  const counts = { all: items.length, customer: items.filter((i) => i.type === 'customer').length, po: items.filter((i) => i.type === 'po').length, quotation: items.filter((i) => i.type === 'quotation').length };
  let list = items;
  if (q.type && counts[q.type] !== undefined && q.type !== 'all') list = list.filter((i) => i.type === q.type);
  if (q.search) { const s = String(q.search).toLowerCase(); list = list.filter((i) => `${i.name} ${i.customer} ${i.by} ${i.lead_id}`.toLowerCase().includes(s)); }
  return { scope_label: c.label, state: c.state, counts, ...page(list, q) };
}
const HANDLERS = { customers, orders, followups, visits, targets, team: (u, q) => require('./team-status').buildTeamStatus(u, q), reports: report, history, documents,
  // 4 Dec 2026 (owner's testing sheet): service complaints, AMC, service visits and spares of the area (read-only).
  service: (u, q) => require('./state-service-view').build(u, q) };
function buildList(user, key, q = {}) {
  const fn = HANDLERS[key]; if (!fn) fail(404, 'Unknown screen');
  return fn(user, q);
}

module.exports = { buildList, REPORTS };
