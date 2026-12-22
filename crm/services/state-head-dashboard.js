'use strict';

/**
 * State Head home dashboard (23 Oct 2026, from the owner's mockup). One read-only payload, scoped to ONE state:
 * a State Head always gets their own state (the request cannot widen it); Super Admin / Sales Head / Sales Director /
 * Management Viewer may choose a state. Every figure comes from CRM records; nothing is invented. No margins or cost.
 *
 * Pipeline stages are derived from stored data: New (new/assigned), Contacted, Qualified (technical requirements
 * recorded), Quotation (quoted), Negotiation (customer asked for changes or made a counter-offer), Won; Lost is counted
 * separately.
 */

const db = require('../db');
const { leadPipeline } = require('./lead-pipeline');
const STD_STAGE = { new: 'New', contacted: 'Contacted', visit: 'Site visit', quoted: 'Quoted', negotiation: 'Negotiation', closed: 'Won', won: 'Won', paid: 'Won', lost: 'Lost' };

const DAY = 86400000;
const IST = 5.5 * 3600000;
const CHOOSER_TIERS = ['super_admin', 'sales_head', 'sales_director', 'management_viewer'];
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const CLOSED_QUOTE = ['won', 'lost', 'rejected', 'expired', 'accepted', 'cancelled'];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const parseAmount = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v > 0 ? v : 0; const s = String(v); if (s.includes('-')) return 0; const c = s.replace(/[^0-9.]/g, ''); return c ? parseFloat(c) || 0 : 0; };
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
// Orders are valued before GST where the net figure exists (as the tracker does), else the order amount.
const orderValue = (o) => (num(o.net_amount) > 0 ? num(o.net_amount) : parseAmount(o.amount));
const quoteValue = (q) => parseAmount(q.amount);
const isCall = (t) => { const s = String(t || '').toLowerCase(); return s.includes('call') || s === 'contacted'; };
const isVisit = (t) => { const s = String(t || '').toLowerCase(); return s.includes('visit') || s.includes('meeting') || s.includes('demo'); };
const taskOpen = (t) => !(Number(t.done) === 1 || ['done', 'completed', 'cancelled'].includes(String(t.status || '').toLowerCase()));
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

// State Heads and Branch Heads always get their own state (a Branch Head is then narrowed to their branch by the lead
// visibility filter and teamInScope); senior management may choose a state.
const OWN_STATE_TIERS = ['state_head', 'branch_head'];
// opts.team: the panel screens (dashboard, enquiries, tracker) also serve a Sales Manager, whose area is their team
// (routes/branch-scope.js getTeamUserIdsRecursive), not a state. Other callers (e.g. reassignment) never pass it.
function resolveState(user, requested, opts = {}) {
  if (opts.team && user.tier === 'sales_manager') return user.state || 'All states';
  if (OWN_STATE_TIERS.includes(user.tier)) { if (!user.state) fail(403, 'Your account has no state assigned'); return user.state; }
  if (!CHOOSER_TIERS.includes(user.tier) && user.role !== 'admin') fail(403, 'The state dashboard is for State Heads and senior management');
  const states = db.prepare("SELECT DISTINCT state FROM branches WHERE is_active = 1 AND state IS NOT NULL ORDER BY state").all().map((r) => r.state);
  if (requested) { const hit = states.find((s) => same(s, requested)); if (!hit) fail(400, 'Unknown state'); return hit; }
  return states[0] || null;
}

// Is this team member inside the viewer's area? A Branch Head sees only their branch's people (same branch rule as
// lead visibility, routes/branch-scope.js rowInScope); everyone else sees the whole resolved state.
// The branch an enquiry belongs to: its branch record's name, else the branch name on the enquiry (3 Dec 2026).
// A branch record of ANOTHER state is ignored (dev data had Karnataka enquiries named "Bangalore Branch" pointing at the
// Andhra Pradesh record); the branch name on the row is used instead. Works for enquiries and for people.
let branchNames = null; let branchNamesAt = 0;
function branchOf(l) {
  if (!branchNames || Date.now() - branchNamesAt > 60000) { branchNames = new Map(db.prepare('SELECT id, branch_name, state FROM branches').all().map((b) => [b.id, b])); branchNamesAt = Date.now(); }
  const raw = String((l && l.branch) || '').trim();
  const rec = l && l.branch_id != null ? branchNames.get(l.branch_id) : null;
  if (rec && (!l.state || same(rec.state, l.state) || !raw)) return rec.branch_name;
  return raw || 'Branch not recorded';
}

function teamInScope(user, member) {
  if (user.tier === 'sales_manager') return teamIdsOf(user).has(Number(member.id));
  if (user.tier !== 'branch_head') return true;
  return require('../routes/branch-scope').rowInScope(user, { branch_id: member.branch_id, branch: member.branch, state: member.state, city: member.city });
}
function teamIdsOf(user) {
  return new Set(require('../routes/branch-scope').getTeamUserIdsRecursive(user.id).map(Number).filter((id) => id !== Number(user.id)));
}
// The enquiries a panel viewer works with: their team's (Sales Manager) or their state's, always through the normal
// lead visibility filter so a panel never shows more than /api/leads would.
function scopeLeads(user, state) {
  const { visibleLeadsFilter } = require('../routes/leads');
  if (user.tier === 'sales_manager') return visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user);
  return visibleLeadsFilter(db.prepare('SELECT * FROM leads WHERE lower(trim(state)) = lower(trim(?))').all(state), user);
}
// Team members shown as "Sales Engineers": a Sales Manager's team (any state); otherwise active SEs of the state,
// narrowed to the branch for a Branch Head.
function scopeTeam(user, state, people, seTiers) {
  return people.filter((u) => seTiers.includes(u.tier) && Number(u.is_active) === 1 && (user.tier === 'sales_manager' || same(u.state, state)) && teamInScope(user, u));
}
// Header label: "Karnataka", or "<branch>, Karnataka" for a Branch Head whose branch name differs from the state.
function scopeLabel(user, state) {
  if (user.tier === 'sales_manager') return 'My Team';
  // 4 Dec 2026 (owner's testing sheet: "the Branch Head sees only his own branch - confidential"): the Branch Head's
  // screens are named for the branch, never the whole state (the data was already branch-only: routes/branch-scope.js).
  if (user.tier === 'branch_head') {
    let name = user.branch;
    try { const u = db.prepare('SELECT b.branch_name FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?').get(user.id); if (u && u.branch_name) name = u.branch_name; } catch (_) { /* label only */ }
    if (!name) return `${state} (your branch)`;
    const named = /(^|\s)branch$/i.test(String(name).trim()) ? String(name).trim() : `${name} branch`;
    return same(name, state) ? named : `${named}, ${state}`;
  }
  return state;
}

function buildStateHeadDashboard(user, q = {}) {
  const state = resolveState(user, q.state, { team: true });
  if (!state) fail(400, 'No active state is configured');
  const today = istDay(Date.now());
  const to = isDate(q.to) ? q.to : today;
  const from = isDate(q.from) ? q.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  const fromMs = startOf(from); const toMs = endOf(to);
  const span = toMs - fromMs + 1; const pFrom = fromMs - span; const pTo = fromMs - 1;
  const inP = (ms) => ms >= fromMs && ms <= toMs; const inPrev = (ms) => ms >= pFrom && ms <= pTo;

  const leads = scopeLeads(user, state);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const leadIds = leads.map((l) => l.id);
  const inList = (ids) => (ids.length ? ids.map(() => '?').join(',') : "''");
  const people = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active FROM users').all();
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const ses = scopeTeam(user, state, people, SE_TIERS);
  const seIds = new Set(ses.map((u) => u.id));

  const quotes = leadIds.length ? db.prepare(`SELECT * FROM quotations WHERE lead_id IN (${inList(leadIds)})`).all(...leadIds) : [];
  const orders = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE lead_id IN (${inList(leadIds)})`).all(...leadIds) : [];
  const actions = leadIds.length ? db.prepare(`SELECT * FROM lead_actions WHERE lead_id IN (${inList(leadIds)}) ORDER BY created_at DESC`).all(...leadIds) : [];
  const tasks = leadIds.length ? db.prepare(`SELECT * FROM tasks WHERE lead_id IN (${inList(leadIds)})`).all(...leadIds) : [];
  let techLeadIds = new Set();
  try { techLeadIds = new Set((leadIds.length ? db.prepare(`SELECT DISTINCT lead_id FROM technical_data WHERE lead_id IN (${inList(leadIds)})`).all(...leadIds) : []).map((r) => r.lead_id)); } catch (_) {}
  const negotiating = (qt) => /changes/i.test(String(qt.customer_response || '')) || num(qt.counter_offer_amount) > 0 || Boolean(qt.negotiation_notes && String(qt.negotiation_notes).trim());
  const customer = (leadId) => { const l = leadById.get(leadId); return l ? (l.company || l.name || l.id) : leadId; };

  // ---------------- KPIs
  const periodLeads = leads.filter((l) => inP(num(l.created_at)));
  const prevLeads = leads.filter((l) => inPrev(num(l.created_at)));
  const openTasks = tasks.filter(taskOpen);
  const overdue = openTasks.filter((t) => t.due_date && t.due_date < today);
  const pendingQuotes = quotes.filter((x) => !CLOSED_QUOTE.includes(String(x.status || '').toLowerCase()));
  const periodOrders = orders.filter((o) => inP(num(o.order_date)));
  const prevOrders = orders.filter((o) => inPrev(num(o.order_date)));
  const month = to.slice(0, 7);
  const mFrom = startOf(`${month}-01`);
  const mOrders = orders.filter((o) => num(o.order_date) >= mFrom && num(o.order_date) <= toMs);
  let target = 0;
  try {
    const seList = [...seIds];
    if (seList.length) target = db.prepare(`SELECT COALESCE(SUM(target_revenue), 0) AS t FROM user_targets WHERE month = ? AND user_id IN (${inList(seList)})`).get(month, ...seList).t || 0;
  } catch (_) { target = 0; }
  const actual = mOrders.reduce((s, o) => s + orderValue(o), 0);
  let checkedIn = 0;
  try {
    const seList = [...seIds];
    if (seList.length) checkedIn = db.prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM attendance WHERE work_date = ? AND check_in_at IS NOT NULL AND user_id IN (${inList(seList)})`).get(today, ...seList).n;
  } catch (_) { checkedIn = 0; }
  const kpis = {
    total_enquiries: periodLeads.length, total_enquiries_prev: prevLeads.length,
    pending_followups: openTasks.length, overdue_followups: overdue.length,
    pending_quotations: pendingQuotes.length,
    quotations_created: quotes.filter((x) => inP(num(x.created_at))).length,
    quotations_created_prev: quotes.filter((x) => inPrev(num(x.created_at))).length,
    orders_won: periodOrders.length, orders_won_prev: prevOrders.length,
    orders_won_value: periodOrders.reduce((s, o) => s + orderValue(o), 0),
    sales_month: month, sales_actual: actual, sales_target: target, sales_pct: target > 0 ? Math.round((actual / target) * 100) : null,
    active_sales_engineers: checkedIn, total_sales_engineers: ses.length,
  };

  // ---------------- Pipeline (enquiries created in the period)
  // 24 Nov 2026: the stage is the CRM's one rule (services/lead-pipeline.js), the same as the salesman's call card and the
  // Super Admin Pipeline. Before, this screen had its own rule: any call attempt counted as Contacted, a draft
  // quotation as Quotation, and "Qualified" (technical data) was a stage nobody else had.
  const stageOf = (l) => { try { return STD_STAGE[leadPipeline(l, { showMoney: false }).current] || 'New'; } catch (_) { return 'New'; } };
  const stageCounts = {};
  for (const l of periodLeads) { const s = stageOf(l); stageCounts[s] = (stageCounts[s] || 0) + 1; }
  // 3 Dec 2026 (State Head QA spec: "test all pipeline stages New ... Won, Lost"): Lost is a stage of the chart too, so
  // the stages add up to the period's enquiries; `lost` stays for older readers.
  const pipelineStages = ['New', 'Contacted', 'Site visit', 'Quoted', 'Negotiation', 'Won', 'Lost'];
  const pipeline = { total: periodLeads.length, lost: stageCounts.Lost || 0,
    stages: pipelineStages.map((s) => ({ stage: s, count: stageCounts[s] || 0, pct: pct(stageCounts[s] || 0, periodLeads.length) })) };

  // ---------------- Branch / city performance (orders won in the period)
  // Grouped by city. A missing city (or one that is just the state name, a common data-entry fallback) is shown as
  // "City not recorded"; old and current official names of the same city are merged.
  const CITY_ALIASES = { bangalore: 'Bengaluru', bengaluru: 'Bengaluru', mysore: 'Mysuru', mysuru: 'Mysuru', mangalore: 'Mangaluru', mangaluru: 'Mangaluru', hubballi: 'Hubli', hubli: 'Hubli' };
  const placeOf = (l) => {
    const raw = String(l.city || '').trim();
    if (!raw || same(raw, state)) return 'City not recorded';
    return CITY_ALIASES[raw.toLowerCase()] || raw.replace(/\b\w/g, (c) => c.toUpperCase());
  };
  // 3 Dec 2026 (owner, State Head review): Branch Performance is grouped by BRANCH (the enquiry's branch record, else
  // its branch name); orders by customer city are the separate "Customer City Sales Report" (Reports).
  // 3 Dec 2026 (owner's State Head requirements): per branch - enquiries (period), pending enquiries (open now),
  // quotations (period), orders won and sales achieved (period), the month's sales target of its Sales Engineers and
  // the achievement %, overdue follow-ups, and the Branch Head(s). `name` / `orders` / `value` feed the chart as before.
  const byBranch = new Map();
  const row = (k) => { if (!byBranch.has(k)) byBranch.set(k, { name: k, enquiries: 0, pending: 0, quotations: 0, orders: 0, value: 0, month_value: 0, target: 0, overdue_followups: 0, heads: [] }); return byBranch.get(k); };
  if (user.tier !== 'branch_head' && user.tier !== 'sales_manager') {
    db.prepare('SELECT branch_name, state FROM branches WHERE is_active = 1').all().filter((b) => same(b.state, state)).forEach((b) => row(b.branch_name));
  }
  const leadBranch = new Map(leads.map((l) => [l.id, branchOf(l)]));
  for (const l of periodLeads) row(leadBranch.get(l.id)).enquiries += 1;
  for (const l of leads) if (!['won', 'lost'].includes(String(l.status || '').toLowerCase())) row(leadBranch.get(l.id)).pending += 1;
  for (const x of quotes) if (inP(num(x.created_at))) row(leadBranch.get(x.lead_id) || 'Branch not recorded').quotations += 1;
  for (const o of periodOrders) { const s = row(leadBranch.get(o.lead_id) || 'Branch not recorded'); s.orders += 1; s.value += orderValue(o); }
  for (const o of mOrders) row(leadBranch.get(o.lead_id) || 'Branch not recorded').month_value += orderValue(o);
  for (const t of overdue) row(leadBranch.get(t.lead_id) || 'Branch not recorded').overdue_followups += 1;
  try {
    const tg = new Map(db.prepare('SELECT user_id, COALESCE(SUM(target_revenue), 0) AS t FROM user_targets WHERE month = ? GROUP BY user_id').all(month).map((r) => [r.user_id, Number(r.t) || 0]));
    for (const u of ses) { const t = tg.get(u.id) || 0; if (t) row(branchOf(u)).target += t; }
  } catch (_) { /* no targets table yet */ }
  people.filter((u) => u.tier === 'branch_head' && Number(u.is_active) === 1 && same(u.state, state)).forEach((u) => { const k = branchOf(u); if (byBranch.has(k) || user.tier !== 'branch_head') row(k).heads.push(u.name); });
  const branches = [...byBranch.values()].map((b) => ({ name: b.name, orders: b.orders, value: b.value, enquiries: b.enquiries, pending_enquiries: b.pending, quotations: b.quotations,
    sales_achieved: b.month_value, sales_target: b.target, target_pct: b.target > 0 ? Math.round((b.month_value / b.target) * 100) : null,
    overdue_followups: b.overdue_followups, branch_head: b.heads.join(', ') }))
    .sort((a, b) => b.orders - a.orders || b.value - a.value || b.enquiries - a.enquiries || a.name.localeCompare(b.name));

  // ---------------- Today's activity (vs yesterday)
  const yStart = startOf(today) - DAY; const yEnd = startOf(today) - 1; const tStart = startOf(today); const tEnd = endOf(today);
  const count = (arr, pick, s, e) => arr.filter((x) => { const t = num(pick(x)); return t >= s && t <= e; }).length;
  const act = (pred) => actions.filter((a) => pred(a.type));
  const todayRows = [
    { key: 'calls', label: 'Calls Logged', today: count(act(isCall), (a) => a.created_at, tStart, tEnd), yesterday: count(act(isCall), (a) => a.created_at, yStart, yEnd) },
    { key: 'visits', label: 'Customer Visits', today: count(act(isVisit), (a) => a.created_at, tStart, tEnd), yesterday: count(act(isVisit), (a) => a.created_at, yStart, yEnd) },
    { key: 'quotations', label: 'Quotations Created', today: count(quotes, (x) => x.created_at, tStart, tEnd), yesterday: count(quotes, (x) => x.created_at, yStart, yEnd) },
    { key: 'orders', label: 'Orders Received', today: count(orders, (o) => o.order_date, tStart, tEnd), yesterday: count(orders, (o) => o.order_date, yStart, yEnd) },
    { key: 'followups', label: 'Follow-ups Completed', today: count(tasks.filter((t) => !taskOpen(t)), (t) => t.completed_at, tStart, tEnd), yesterday: count(tasks.filter((t) => !taskOpen(t)), (t) => t.completed_at, yStart, yEnd) },
  ];

  // ---------------- Lists
  const overdueList = overdue.sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))).slice(0, 5)
    .map((t) => ({ task_id: t.id, lead_id: t.lead_id, customer: customer(t.lead_id), assigned_to: nameOf.get(t.owner_id || (leadById.get(t.lead_id) || {}).owner_id) || 'Unassigned', due_date: t.due_date, type: t.type }));
  const pendingList = pendingQuotes.sort((a, b) => num(b.created_at) - num(a.created_at)).slice(0, 5)
    .map((x) => ({ id: x.id, lead_id: x.lead_id, customer: customer(x.lead_id), value: quoteValue(x), stage: negotiating(x) ? 'Negotiation' : (x.approval_status === 'pending' ? 'Approval pending' : 'Quotation'), created_at: x.created_at }));
  const openLeadIds = new Set(leads.filter((l) => !['won', 'lost'].includes(String(l.status || '').toLowerCase())).map((l) => l.id));
  const bestQuote = new Map();
  for (const x of pendingQuotes) { if (!openLeadIds.has(x.lead_id)) continue; const cur = bestQuote.get(x.lead_id); if (!cur || quoteValue(x) > quoteValue(cur)) bestQuote.set(x.lead_id, x); }
  const highValue = [...bestQuote.values()].sort((a, b) => quoteValue(b) - quoteValue(a)).slice(0, 5)
    .map((x) => { const l = leadById.get(x.lead_id) || {}; return { lead_id: x.lead_id, quote_id: x.id, customer: customer(x.lead_id), product: x.item || l.product || '', value: quoteValue(x), valid_till: x.valid_till || null }; });

  const team = ses.map((u) => {
    const own = periodLeads.filter((l) => l.owner_id === u.id);
    const acts = actions.filter((a) => a.user_id === u.id && inP(num(a.created_at)));
    const won = periodOrders.filter((o) => (leadById.get(o.lead_id) || {}).owner_id === u.id).length;
    return { user_id: u.id, name: u.name, leads: own.length, calls: acts.filter((a) => isCall(a.type)).length, visits: acts.filter((a) => isVisit(a.type)).length,
      quotations: quotes.filter((x) => inP(num(x.created_at)) && (x.created_by === u.id || (leadById.get(x.lead_id) || {}).owner_id === u.id)).length,
      orders_won: won, conversion_pct: own.length ? Math.round((won / own.length) * 100) : null };
  }).sort((a, b) => b.orders_won - a.orders_won || b.leads - a.leads).slice(0, 10);

  const events = [];
  for (const a of actions.slice(0, 40)) events.push({ at: num(a.created_at), who: nameOf.get(a.user_id) || '', kind: isCall(a.type) ? 'call' : isVisit(a.type) ? 'visit' : /whatsapp/i.test(a.type) ? 'whatsapp' : 'note', activity: String(a.type || 'Activity').replace(/_/g, ' '), customer: customer(a.lead_id), lead_id: a.lead_id });
  for (const x of quotes) events.push({ at: num(x.created_at), who: nameOf.get(x.created_by) || '', kind: 'quotation', activity: 'Quotation sent', customer: customer(x.lead_id), lead_id: x.lead_id });
  for (const t of tasks.filter((t0) => num(t0.created_at))) events.push({ at: num(t.created_at), who: nameOf.get(t.owner_id) || '', kind: 'followup', activity: 'Follow-up scheduled', customer: customer(t.lead_id), lead_id: t.lead_id });
  for (const o of orders) events.push({ at: num(o.order_date), who: nameOf.get((leadById.get(o.lead_id) || {}).owner_id) || '', kind: 'order', activity: 'Order won', customer: customer(o.lead_id), lead_id: o.lead_id });
  const recent = events.filter((e) => e.at > 0).sort((a, b) => b.at - a.at).slice(0, 5);

  // ---------------- Service & expenses
  let amcActive = 0; let amcExpiring = 0; let svcOpen = 0; let svcPending = 0; let expenses = 0; let expPending = 0; let upcoming = [];
  try {
    const amcs = leadIds.length ? db.prepare(`SELECT expiry_date, status FROM amc WHERE lead_id IN (${inList(leadIds)}) AND status = 'active'`).all(...leadIds) : [];
    amcActive = amcs.length; amcExpiring = amcs.filter((a) => num(a.expiry_date) >= Date.now() && num(a.expiry_date) <= Date.now() + 30 * DAY).length;
  } catch (_) {}
  try {
    const sc = db.prepare("SELECT status, owner_id FROM service_complaints WHERE lower(trim(state)) = lower(trim(?)) AND status NOT IN ('resolved','closed')").all(state);
    svcOpen = sc.length; svcPending = sc.filter((c) => !c.owner_id || c.status === 'new').length;
  } catch (_) {}
  try {
    const seList = [...seIds];
    if (seList.length) {
      // Field expenses (the Expenses screen / approvals); the older claims table only when field expenses do not exist.
      let ex;
      try { ex = db.prepare(`SELECT amount, status FROM field_expenses WHERE visit_date BETWEEN ? AND ? AND user_id IN (${inList(seList)})`).all(`${month}-01`, to, ...seList); }
      catch (_) { ex = db.prepare(`SELECT amount, status FROM expense_claims WHERE claim_date BETWEEN ? AND ? AND user_id IN (${inList(seList)})`).all(`${month}-01`, to, ...seList); }
      expenses = ex.reduce((s, e) => s + num(e.amount), 0); expPending = ex.filter((e) => String(e.status || '').toLowerCase() === 'pending').length;
    }
  } catch (_) {}
  try {
    upcoming = (leadIds.length ? db.prepare(`SELECT scheduled_date, lead_id, item, owner_id, status FROM service_visits WHERE lead_id IN (${inList(leadIds)}) AND scheduled_date >= ? AND COALESCE(status, '') NOT IN ('completed','cancelled') ORDER BY scheduled_date ASC LIMIT 3`).all(...leadIds, today) : [])
      .map((v) => ({ date: String(v.scheduled_date).slice(0, 10), customer: customer(v.lead_id), machine: v.item || '', engineer: nameOf.get(v.owner_id) || 'Unassigned', lead_id: v.lead_id }));
  } catch (_) {}

  const states = CHOOSER_TIERS.includes(user.tier) || user.role === 'admin'
    ? db.prepare("SELECT DISTINCT state FROM branches WHERE is_active = 1 AND state IS NOT NULL ORDER BY state").all().map((r) => r.state) : [state];

  return {
    state, scope_label: scopeLabel(user, state), states, can_choose_state: states.length > 1,
    period: { from, to, previous_from: istDay(pFrom), previous_to: istDay(pTo) },
    generated_at: Date.now(),
    kpis, pipeline, branches, today: todayRows,
    overdue_followups: overdueList, pending_quotations: pendingList, high_value: highValue,
    high_value_note: 'Top open opportunities by quoted value (no high-value threshold is configured).',
    team, recent,
    service: { amc_active: amcActive, amc_expiring_30d: amcExpiring, service_open: svcOpen, service_pending: svcPending, expenses_month: expenses, expenses_pending: expPending, upcoming_visits: upcoming },
  };
}

module.exports = { branchOf, buildStateHeadDashboard, resolveState, teamInScope, scopeLabel, scopeLeads, scopeTeam };
