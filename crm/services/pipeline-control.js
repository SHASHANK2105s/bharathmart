'use strict';

/**
 * Pipeline control for the Super Admin (owner, 24 Nov 2026: "pipeline-wise control: how many are in which stage,
 * stage-wise, state-wise and person-wise").
 *
 * One snapshot of every enquiry the caller may see, at the stage it has reached right now. The stage comes from
 * services/lead-pipeline.js, the same rule as the stage bar the salesman sees on the call card, so both always agree:
 *   New -> Contacted -> Site visit -> Quoted -> Negotiation -> Won (payment due) -> Paid, or Lost.
 *
 * For each enquiry it adds what a manager controls with: calls made (answered / not answered, today, last outcome),
 * the next follow-up (call-back or open task) and whether it is overdue or missing, days at the stage and "stuck"
 * (7+ days at an open stage, or a site visit gone past its date), the owner and the value (latest quotation sent;
 * order balance after Won, only with the payments right).
 *
 * Summaries are built from the same rows, so every number equals the length of the list it opens:
 *   stages      count, value, stuck and calls per stage
 *   tiles       calls today, calls in the period, not called yet, follow-ups overdue, no next step, stuck, unassigned
 *   by_state    stage counts per state            by_salesman  stage counts per owner + calls each person made
 *
 * Filters: period on the enquiry date (all | month | 90d), state, owner ('none' = unassigned), source.
 * Scope: routes/leads.js visibleLeadsFilter (passed in to avoid a require cycle). Read-only.
 */
const db = require('../db');
const { leadPipeline } = require('./lead-pipeline');

const IST = 5.5 * 3600e3;
const DAY = 86400e3;
const STAGES = [
  { key: 'new', label: 'New', hint: 'Not spoken to yet' },
  { key: 'contacted', label: 'Contacted', hint: 'Spoken to, no quotation yet' },
  { key: 'visit', label: 'Site visit', hint: 'Visit booked or done, quotation not sent' },
  { key: 'quoted', label: 'Quoted', hint: 'Quotation sent' },
  { key: 'negotiation', label: 'Negotiation', hint: 'Price being discussed' },
  { key: 'won', label: 'Won', hint: 'Order confirmed, money still due' },
  { key: 'paid', label: 'Paid', hint: 'Order fully paid' },
  { key: 'lost', label: 'Lost', hint: 'Closed as lost' },
];
const OPEN = new Set(['new', 'contacted', 'visit', 'quoted', 'negotiation']);
// Call outcomes where nobody spoke (same list as the stage bar and the no-answer rule).
const NOT_CONNECTED = new Set(['no_answer', 'not_reachable', 'rnr', 'switched_off', 'wrong_number', 'not_connected', 'not_responding', 'invalid_number', 'busy_callback']);
const OUTCOME = { rnr: 'No answer', no_answer: 'No answer', busy_callback: 'Busy / call cut', switched_off: 'Switched off', not_reachable: 'Not reachable', wrong_number: 'Wrong number',
  interested: 'Interested', callback: 'Call back later', quote_required: 'Wants a quotation', quote: 'Wants a quotation', visit: 'Wants a visit', cost_high: 'Price too high',
  not_interested: 'Not interested', order_confirmed: 'Order confirmed', payment_done: 'Customer has paid', payment_promised: 'Will pay on a date', payment_issue: 'Payment problem', followup_required: 'Follow-up' };
const SALES_TIERS = ['sales_engineer', 'inside_sales', 'sales_manager', 'branch_head', 'state_head'];

const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const safe = (fn, fb) => { try { return fn(); } catch (_) { return fb; } };
// Dates are ms numbers; older rows may hold seconds or 'YYYY-MM-DD' text.
function ts(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return n < 1e11 ? n * 1000 : n;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T10:00:00+05:30` : String(v));
  return Number.isFinite(t) ? t : null;
}
const amount = (v) => { const n = Number(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : 0; };
function istDayStart(t) { const d = new Date(t + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST; }
function periodRange(key, now) {
  if (key === 'month') { const d = new Date(now + IST); return { key, from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST }; }
  if (key === '90d') return { key, from: istDayStart(now) - 89 * DAY };
  return { key: 'all', from: 0 };
}
const outcomeLabel = (k) => (k ? OUTCOME[k] || String(k).replace(/_/g, ' ') : '');

function build({ user, visibleLeadsFilter, period = 'all', state = '', owner = '', source = '', showMoney = true, now = Date.now() }) {
  const p = periodRange(period, now);
  const today = istDayStart(now);
  const users = new Map(safe(() => db.prepare('SELECT id, name, tier, state, is_active FROM users').all(), []).map((u) => [Number(u.id), u]));

  const visible = visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user);
  // Filter options come from everything visible, so a filter never hides its own choices.
  const options = {
    states: [...new Set(visible.map((l) => l.state || 'No state'))].sort(),
    sources: [...new Set(visible.map((l) => l.source).filter(Boolean))].sort(),
    owners: [],
  };
  const leads = visible.filter((l) => (ts(l.created_at) || 0) >= p.from
    && (!state || (l.state || 'No state') === state)
    && (!owner || (owner === 'none' ? l.owner_id == null : String(l.owner_id) === String(owner)))
    && (!source || l.source === source));
  const ids = new Set(leads.map((l) => l.id));

  // Calls (lead_actions type 'call'), one pass.
  const calls = new Map(); const byCaller = new Map();
  for (const c of safe(() => db.prepare("SELECT lead_id, user_id, disposition, created_at FROM lead_actions WHERE type = 'call' ORDER BY created_at ASC, id ASC").all(), [])) {
    if (!ids.has(c.lead_id)) continue;
    const t = ts(c.created_at) || 0; const answered = !!c.disposition && !NOT_CONNECTED.has(c.disposition);
    const k = calls.get(c.lead_id) || { n: 0, answered: 0, today: 0, period: 0, last_at: null, last: null };
    k.n += 1; if (answered) k.answered += 1; if (t >= today) k.today += 1; if (t >= p.from) k.period += 1;
    k.last_at = t; k.last = c.disposition || k.last; calls.set(c.lead_id, k);
    const who = Number(c.user_id) || 0; const b = byCaller.get(who) || { today: 0, period: 0, answered: 0 };
    if (t >= today) b.today += 1; if (t >= p.from) { b.period += 1; if (answered) b.answered += 1; } byCaller.set(who, b);
  }
  // Next follow-up: the call-back, or the earliest open task.
  const nextTask = new Map();
  if (has('tasks')) {
    for (const t of safe(() => db.prepare("SELECT lead_id, due_at, due_date FROM tasks WHERE status IN ('open','scheduled','overdue')").all(), [])) {
      if (!ids.has(t.lead_id)) continue; const due = ts(t.due_at) || ts(t.due_date); if (!due) { if (!nextTask.has(t.lead_id)) nextTask.set(t.lead_id, null); continue; }
      const cur = nextTask.get(t.lead_id); if (cur == null || due < cur) nextTask.set(t.lead_id, due);
    }
  }
  // Latest quotation that went out (value of an open enquiry).
  const quoteValue = new Map();
  for (const q of safe(() => db.prepare("SELECT lead_id, total_amount, amount, status FROM quotations WHERE COALESCE(status, '') NOT IN ('draft', 'cancelled') ORDER BY created_at ASC").all(), [])) {
    if (ids.has(q.lead_id)) quoteValue.set(q.lead_id, Number(q.total_amount) > 0 ? Number(q.total_amount) : amount(q.amount));
  }

  const rows = leads.map((l) => {
    const pl = safe(() => leadPipeline(l, { now, showMoney }), null) || { current: 'new', days: null, late: false };
    const stage = pl.current === 'closed' ? 'won' : pl.current;
    const c = calls.get(l.id) || { n: 0, answered: 0, today: 0, period: 0, last_at: null, last: null };
    const cb = ts(l.callback_at); const task = nextTask.get(l.id);
    const next = [cb, task].filter((x) => x != null).sort((a, b) => a - b)[0] || null;
    const hasStep = cb != null || nextTask.has(l.id);
    const open = OPEN.has(stage);
    const o = l.owner_id != null ? users.get(Number(l.owner_id)) : null;
    const pay = pl.payment || null;
    return {
      lead_id: l.id, customer: l.name || '', company: l.company || '', phone: l.phone || '', state: l.state || 'No state', city: l.city || '', source: l.source || '',
      product: l.product || '', owner_id: l.owner_id != null ? Number(l.owner_id) : null, salesman: o ? o.name : 'Unassigned', created_at: ts(l.created_at),
      stage, stage_label: (STAGES.find((s) => s.key === stage) || {}).label || stage, days: pl.days, stuck: open && !!pl.late,
      calls: c.n, answered: c.answered, not_answered: c.n - c.answered, calls_today: c.today, calls_period: c.period, last_call_at: c.last_at, last_outcome: outcomeLabel(c.last),
      next_followup: open ? next : null, followup_overdue: open && next != null && next < now, no_next_step: open && !hasStep, not_called: stage === 'new' && c.n === 0,
      value: stage === 'won' || stage === 'paid' ? (showMoney && pay ? pay.payable || 0 : null) : (quoteValue.get(l.id) || 0),
      due: stage === 'won' && showMoney && pay ? Math.max(0, (pay.balance || 0)) : null,
    };
  });

  // ---- summaries (from the rows) ----
  const blank = () => Object.fromEntries(STAGES.map((s) => [s.key, 0]));
  const stages = STAGES.map((s) => {
    const r = rows.filter((x) => x.stage === s.key);
    return { ...s, count: r.length, value: r.reduce((t, x) => t + (Number(x.value) || 0), 0), stuck: r.filter((x) => x.stuck).length, calls: r.reduce((t, x) => t + x.calls, 0) };
  });
  const openRows = rows.filter((x) => OPEN.has(x.stage));
  const tiles = {
    open: openRows.length,
    calls_today: rows.reduce((t, x) => t + x.calls_today, 0),
    calls_period: rows.reduce((t, x) => t + x.calls_period, 0),
    not_called: rows.filter((x) => x.not_called).length,
    followup_overdue: rows.filter((x) => x.followup_overdue).length,
    no_next_step: rows.filter((x) => x.no_next_step).length,
    stuck: rows.filter((x) => x.stuck).length,
    unassigned: openRows.filter((x) => x.owner_id == null).length,
  };
  function group(keyOf, labelOf) {
    const m = new Map();
    for (const r of rows) {
      const k = keyOf(r); const g = m.get(k) || { key: k, label: labelOf(r), stages: blank(), total: 0, open: 0, calls: 0, calls_today: 0, followup_overdue: 0, no_next_step: 0, stuck: 0, not_called: 0, open_value: 0 };
      g.stages[r.stage] = (g.stages[r.stage] || 0) + 1; g.total += 1; g.calls += r.calls; g.calls_today += r.calls_today;
      if (OPEN.has(r.stage)) { g.open += 1; g.open_value += Number(r.value) || 0; }
      if (r.followup_overdue) g.followup_overdue += 1; if (r.no_next_step) g.no_next_step += 1; if (r.stuck) g.stuck += 1; if (r.not_called) g.not_called += 1;
      m.set(k, g);
    }
    return m;
  }
  const byState = [...group((r) => r.state, (r) => r.state).values()].sort((a, b) => b.open - a.open || a.label.localeCompare(b.label));
  const ownerMap = group((r) => (r.owner_id == null ? 'none' : String(r.owner_id)), (r) => r.salesman);
  // Active salespeople with nothing open still show (a manager needs to see who has no work), within the filters.
  for (const u of source ? [] : users.values()) {
    if (Number(u.is_active) === 0) continue;
    if (!SALES_TIERS.includes(u.tier) || ownerMap.has(String(u.id))) continue;
    if (state && (u.state || 'No state') !== state) continue; if (owner && String(owner) !== String(u.id)) continue;
    if (!visibleLeadsFilter([{ id: '_', owner_id: u.id, state: u.state, branch: null }], user).length) continue;
    ownerMap.set(String(u.id), { key: String(u.id), label: u.name, stages: blank(), total: 0, open: 0, calls: 0, calls_today: 0, followup_overdue: 0, no_next_step: 0, stuck: 0, not_called: 0, open_value: 0 });
  }
  const bySalesman = [...ownerMap.values()].map((g) => {
    const u = g.key === 'none' ? null : users.get(Number(g.key)); const made = byCaller.get(Number(g.key)) || { today: 0, period: 0, answered: 0 };
    return { ...g, state: u ? u.state || '' : '', tier: u ? u.tier : '', calls_made_today: made.today, calls_made_period: made.period, calls_answered_period: made.answered };
  }).sort((a, b) => (a.key === 'none') - (b.key === 'none') || b.open - a.open || a.label.localeCompare(b.label));
  options.owners = [...new Map(visible.filter((l) => l.owner_id != null).map((l) => [String(l.owner_id), (users.get(Number(l.owner_id)) || {}).name || `User ${l.owner_id}`])).entries()]
    .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));

  const payments = showMoney ? paymentTracking(visible.filter((l) => (!state || (l.state || 'No state') === state)
    && (!owner || (owner === 'none' ? l.owner_id == null : String(l.owner_id) === String(owner))) && (!source || l.source === source)), users, now) : null;
  return { generated_at: now, period: p.key, filters: { state, owner, source }, show_money: !!showMoney, stage_list: STAGES, stages, tiles, by_state: byState, by_salesman: bySalesman, rows, options, payments };
}

/**
 * Payment tracking (owner, 24 Nov 2026): every order of the enquiries in view, with what is received (verified by
 * Accounts), waiting for the Accounts check, still to collect, the next instalment and whether it is overdue, promised
 * or disputed, and orders with money due but no instalment plan. Same figures as the payment window and the Orders page
 * (services/collections.js: verified payments only count as received). Not limited by the period filter: money still
 * owed matters whenever the enquiry came in. Only built for callers with the payments right.
 */
function paymentTracking(leads, users, now) {
  const col = require('./collections');
  const payRules = require('./payment-rules'); const rulesNow = payRules.getRules();
  const { orderPayable } = require('./order-balance');
  col.ensureSchema();
  const byLead = new Map(leads.map((l) => [l.id, l]));
  const orders = safe(() => db.prepare("SELECT * FROM orders WHERE COALESCE(confirmation_status, '') NOT IN ('rejected', 'cancelled')").all(), []).filter((o) => byLead.has(o.lead_id));
  const pending = new Map(safe(() => db.prepare("SELECT order_id, SUM(amount) s FROM payment_reports WHERE status = 'pending' GROUP BY order_id").all(), []).map((r) => [r.order_id, Number(r.s) || 0]));
  const paid = new Map(safe(() => db.prepare('SELECT order_id, amount FROM order_payments').all(), []).reduce((m, r) => m.set(r.order_id, (m.get(r.order_id) || 0) + amount(r.amount)), new Map()));
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const rows = orders.map((o) => {
    const l = byLead.get(o.lead_id); const u = l.owner_id != null ? users.get(Number(l.owner_id)) : null;
    const payable = r2(orderPayable(o)); const received = r2(paid.get(o.id) || 0); const awaiting = r2(pending.get(o.id) || 0);
    const balance = Math.max(0, r2(payable - received)) < 1 ? 0 : Math.max(0, r2(payable - received));
    const plan = safe(() => col.getPlan(o, now), []);
    const open = plan.filter((i) => i.status !== 'paid');
    // No instalment plan: the order's own due date (if any) stands in for the balance.
    const orderDue = ts(o.payment_due_date);
    const next = open[0] || (balance > 0 && orderDue ? { label: 'Balance', remaining: balance, effective_due: orderDue, status: orderDue < istDayStart(now) ? 'overdue' : 'upcoming',
      days_overdue: orderDue < istDayStart(now) ? Math.floor((istDayStart(now) - istDayStart(orderDue)) / DAY) : 0 } : null);
    // One overdue rule for every screen (services/payment-rules.js), the same as the Accounts panel.
    const od = payRules.overdueOf(o, plan, balance, now, rulesNow);
    const promised = open.find((i) => i.promise_date && i.promise_date >= now - DAY);
    const disputed = open.find((i) => i.disputed_at);
    return {
      order_id: o.id, lead_id: o.lead_id, customer: l.name || '', company: l.company || '', state: l.state || 'No state', owner_id: l.owner_id != null ? Number(l.owner_id) : null,
      salesman: u ? u.name : 'Unassigned', order_date: ts(o.order_date), order_stage: o.stage || '', confirmed: o.confirmation_status === 'confirmed',
      payable, received, awaiting, balance, paid_pct: payable > 0 ? Math.min(100, Math.round((received / payable) * 100)) : 0,
      instalments: plan.length, terms: o.payment_terms || '',
      next: next ? { label: next.label, amount: next.remaining, due: next.effective_due, status: next.status, days_overdue: next.days_overdue, milestone: next.milestone_label } : null,
      overdue_amount: r2(od.amount), overdue_days: od.days_late, overdue_reason: od.reason,
      promise_date: promised ? promised.promise_date : null, promise_note: promised ? promised.promise_note || '' : '',
      dispute: disputed ? disputed.dispute_note || 'Payment problem reported' : '',
      flags: { due: balance > 0, overdue: od.overdue, with_accounts: awaiting > 0, promised: !!promised, dispute: !!disputed, no_plan: balance > 0 && od.no_dates, paid: payable > 0 && balance === 0 },
    };
  }).sort((a, b) => b.overdue_amount - a.overdue_amount || b.balance - a.balance);
  const sum = (list, k) => r2(list.reduce((t, x) => t + (Number(x[k]) || 0), 0));
  const totals = {
    orders: rows.length, payable: sum(rows, 'payable'), received: sum(rows, 'received'), awaiting: sum(rows, 'awaiting'), balance: sum(rows, 'balance'),
    overdue_amount: sum(rows, 'overdue_amount'), overdue: rows.filter((x) => x.flags.overdue).length, with_accounts: rows.filter((x) => x.flags.with_accounts).length,
    promised: rows.filter((x) => x.flags.promised).length, dispute: rows.filter((x) => x.flags.dispute).length, no_plan: rows.filter((x) => x.flags.no_plan).length,
    no_plan_amount: sum(rows.filter((x) => x.flags.no_plan), 'balance'), paid: rows.filter((x) => x.flags.paid).length, due: rows.filter((x) => x.flags.due).length,
  };
  const group = (keyOf, labelOf) => {
    const m = new Map();
    for (const x of rows) {
      const k = keyOf(x); const g = m.get(k) || { key: k, label: labelOf(x), orders: 0, payable: 0, received: 0, awaiting: 0, balance: 0, overdue_amount: 0, overdue: 0, no_plan: 0, dispute: 0 };
      g.orders += 1; ['payable', 'received', 'awaiting', 'balance', 'overdue_amount'].forEach((f) => { g[f] = r2(g[f] + x[f]); });
      if (x.flags.overdue) g.overdue += 1; if (x.flags.no_plan) g.no_plan += 1; if (x.flags.dispute) g.dispute += 1; m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.balance - a.balance || a.label.localeCompare(b.label));
  };
  return { rows, totals, by_state: group((x) => x.state, (x) => x.state), by_salesman: group((x) => (x.owner_id == null ? 'none' : String(x.owner_id)), (x) => x.salesman) };
}

// Same report as an Excel workbook: Stages, By state, By salesman, Enquiries.
function toWorkbook(r) {
  const XLSX = require('xlsx');
  const d = (t) => (t ? new Date(t + IST).toISOString().slice(0, 16).replace('T', ' ') : '');
  const wb = XLSX.utils.book_new();
  const add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  add('Stages', [['Stage', 'Meaning', 'Enquiries', 'Value (₹)', 'Stuck 7+ days', 'Calls made'], ...r.stages.map((s) => [s.label, s.hint, s.count, Math.round(s.value), s.stuck, s.calls])]);
  const grp = (first, list, extra) => [[first, ...extra.map((e) => e[0]), ...r.stage_list.map((s) => s.label), 'Open', 'Total', 'Calls', 'Calls today', 'Follow-ups overdue', 'No next step', 'Stuck 7+ days', 'Open value (₹)'],
    ...list.map((g) => [g.label, ...extra.map((e) => g[e[1]]), ...r.stage_list.map((s) => g.stages[s.key] || 0), g.open, g.total, g.calls, g.calls_today, g.followup_overdue, g.no_next_step, g.stuck, Math.round(g.open_value)])];
  add('By state', grp('State', r.by_state, []));
  add('By salesman', grp('Salesman', r.by_salesman, [['State', 'state'], ['Calls made today', 'calls_made_today'], ['Calls made (period)', 'calls_made_period']]));
  add('Enquiries', [['Enquiry', 'Customer', 'Company', 'Phone', 'State', 'City', 'Salesman', 'Source', 'Stage', 'Days at stage', 'Stuck', 'Calls', 'Answered', 'Last call', 'Last outcome', 'Next follow-up', 'Follow-up overdue', 'No next step', 'Value (₹)', 'Still due (₹)'],
    ...r.rows.map((x) => [x.lead_id, x.customer, x.company, x.phone, x.state, x.city, x.salesman, x.source, x.stage_label, x.days, x.stuck ? 'Yes' : '', x.calls, x.answered, d(x.last_call_at), x.last_outcome, d(x.next_followup), x.followup_overdue ? 'Yes' : '', x.no_next_step ? 'Yes' : '', x.value == null ? '' : Math.round(x.value), x.due == null ? '' : Math.round(x.due)])]);
  if (r.payments) {
    const day = (t) => (t ? new Date(t + IST).toISOString().slice(0, 10) : '');
    const st = { overdue: 'Overdue', due_today: 'Due today', due_soon: 'Due soon', upcoming: 'Upcoming', waiting_milestone: 'Waiting for milestone' };
    add('Payments', [['Order', 'Enquiry', 'Customer', 'Company', 'State', 'Salesman', 'Order date', 'Order value (₹)', 'Received (₹)', 'With Accounts (₹)', 'Still to collect (₹)', 'Paid %', 'Next instalment', 'Next due', 'Next status', 'Overdue (₹)', 'Days overdue', 'Promised on', 'Payment problem', 'No instalment plan'],
      ...r.payments.rows.map((x) => [x.order_id, x.lead_id, x.customer, x.company, x.state, x.salesman, day(x.order_date), Math.round(x.payable), Math.round(x.received), Math.round(x.awaiting), Math.round(x.balance), x.paid_pct,
        x.next ? x.next.label : '', x.next ? day(x.next.due) || x.next.milestone || '' : '', x.next ? st[x.next.status] || x.next.status : '', Math.round(x.overdue_amount), x.overdue_days || '', day(x.promise_date), x.dispute, x.flags.no_plan ? 'Yes' : ''])]);
    const g = (first, list) => [[first, 'Orders', 'Order value (₹)', 'Received (₹)', 'With Accounts (₹)', 'Still to collect (₹)', 'Overdue (₹)', 'Orders overdue', 'No plan', 'Problems'],
      ...list.map((x) => [x.label, x.orders, Math.round(x.payable), Math.round(x.received), Math.round(x.awaiting), Math.round(x.balance), Math.round(x.overdue_amount), x.overdue, x.no_plan, x.dispute])];
    add('Payments by state', g('State', r.payments.by_state));
    add('Payments by salesman', g('Salesman', r.payments.by_salesman));
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { build, toWorkbook, STAGES, periodRange };
