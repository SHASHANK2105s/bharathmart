'use strict';
/**
 * Super Admin "Today" command centre (owner, 30 Oct 2026): one read-only call for the figures the Super Admin acts on
 * every day, and one queue of everything waiting for a decision. Each figure has a written definition (returned with
 * the data, shown on the screen) so the same word always means the same thing:
 *
 *   enquiry value is not quotation value is not confirmed order value is not money collected.
 *
 * Work figures (enquiries, calls, approvals) are "as of now"; business figures (new enquiries, quotations sent,
 * orders confirmed, money collected) are for the chosen period. Dates are India time. Nothing here writes.
 */
const db = require('../db');
const { orderPayable } = require('./order-balance');

const IST = 5.5 * 3600 * 1000;
const DAY = 86400000;
const istDay = (ts) => new Date(Number(ts) + IST).toISOString().slice(0, 10);
const dayStart = (iso) => Date.parse(`${iso}T00:00:00+05:30`);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const money = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')); return Number.isFinite(n) ? n : 0; };
const has = (table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const cols = (table) => (has(table) ? db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name) : []);

/**
 * When each open enquiry is next due for a call (integration audit, 2 Nov 2026): the earlier of its call-back time
 * and its active follow-up tasks (open, scheduled or overdue), timed as on the engineer's My Day (due_at, else the end
 * of the due date). Counting call-backs alone missed tasks the engineer sees as overdue. Map lead id -> { owner, due }.
 */
function nextCallDue() {
  const due = new Map();
  const put = (id, owner, ts) => { if (!(ts > 0)) return; const cur = due.get(id); if (!cur || ts < cur.due) due.set(id, { owner, due: ts }); };
  db.prepare("SELECT id, owner_id, callback_at FROM leads WHERE status NOT IN ('won','lost') AND callback_at IS NOT NULL").all()
    .forEach((l) => put(l.id, l.owner_id, Number(l.callback_at)));
  if (has('tasks')) {
    db.prepare(`SELECT t.lead_id, t.due_at, t.due_date, l.owner_id FROM tasks t JOIN leads l ON l.id = t.lead_id
      WHERE t.status IN ('open','scheduled','overdue') AND l.status NOT IN ('won','lost')`).all()
      .forEach((t) => put(t.lead_id, t.owner_id, Number(t.due_at) > 0 ? Number(t.due_at) : (t.due_date ? Date.parse(`${t.due_date}T23:59:00+05:30`) : 0)));
  }
  return due;
}

const DEFINITIONS = {
  enquiries_open: 'Enquiries not yet won or lost.',
  enquiries_new: 'Enquiries created in the period.',
  unassigned: 'Open enquiries with no salesperson, or whose salesperson is no longer active.',
  awaiting_first_call: 'Open enquiries with a salesperson that have never been called.',
  followups_today: 'Open enquiries whose next call-back or follow-up task is due later today.',
  followups_overdue: 'Open enquiries whose call-back or follow-up task time has passed without a new call logged (as on the engineer\'s My Day).',
  quotations_active: 'Quotations in draft, sent, viewed or accepted, still within their validity date.',
  quotations_awaiting_approval: 'Quotations waiting for a price or discount decision.',
  quotations_sent: 'Quotations shared with the customer in the period (each quotation counted once).',
  orders_confirmed: 'Orders confirmed in the period, and their value including GST.',
  collected: 'Money recorded and verified by Accounts in the period (customer payments only; quotations are never counted).',
  outstanding: 'All orders: value minus payments recorded, all dates (the same figure as the Accounts screen).',
  complaints_open: 'Service complaints not resolved or closed.',
  amc_expiring: 'Active AMC contracts ending in the next 30 days.',
  approvals: 'Requests waiting for a decision (discounts, commercial exceptions, payment checks, expense claims, customer PO issues, spare-part dispatches and demo spare discounts, technical sign-off of orders, marketing campaigns).',
  team: 'Per Sales Engineer: open enquiries now, calls logged, quotations sent and orders confirmed in the period, and call-backs overdue now. When the period is one calendar month, the target for that month (Targets & Rewards) is shown: confirmed order value against the revenue target, calls against the call target.',
};

/** Period from ?from=YYYY-MM-DD&to=YYYY-MM-DD (India dates, inclusive); default this calendar month. */
function period(query = {}, now = Date.now()) {
  const today = istDay(now);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  let from = re.test(String(query.from || '')) ? String(query.from) : `${today.slice(0, 7)}-01`;
  let to = re.test(String(query.to || '')) ? String(query.to) : today;
  if (from > to) [from, to] = [to, from];
  if ((dayStart(to) - dayStart(from)) / DAY > 3 * 366) from = istDay(dayStart(to) - 3 * 366 * DAY);
  return { from, to, start: dayStart(from), end: dayStart(to) + DAY - 1 };
}

function approvalsQueue(now) {
  const items = [];
  const age = (ts) => (ts ? Math.max(0, Math.floor((now - Number(ts)) / DAY)) : 0);
  // Price / discount decisions (approval_status 'pending'; 'pending_approval' kept for older rows).
  // expected_price / required_approver_tier are added by routes/quotations.js on first use; read them only when present.
  const qc = cols('quotations'); const opt = (c) => (qc.includes(c) ? `q.${c}` : `NULL AS ${c}`);
  db.prepare(`SELECT q.id, q.lead_id, q.total_amount, q.amount, ${opt('expected_price')}, ${opt('discount_pct')}, q.created_at, ${opt('updated_at')}, ${opt('required_approver_tier')},
      l.name AS lead_name, l.company, u.name AS requester
    FROM quotations q LEFT JOIN leads l ON l.id = q.lead_id LEFT JOIN users u ON u.id = q.created_by
    WHERE q.approval_status IN ('pending', 'pending_approval')`).all().forEach((q) => items.push({
    kind: 'discount', id: q.id, label: 'Price / discount approval', ref: q.id, customer: q.company || q.lead_name || '', quoted: money(q.total_amount || q.amount),
    requester: q.requester || '', amount: Number(q.expected_price) > 0 ? Number(q.expected_price) : money(q.total_amount || q.amount),
    detail: Number(q.expected_price) > 0 ? 'Customer\'s asked price' : (Number(q.discount_pct) > 0 ? `${Number(q.discount_pct)}% discount` : 'Approval requested'),
    waiting_days: age(q.updated_at || q.created_at), open: 'quotations', approver: q.required_approver_tier || null,
  }));
  if (has('commercial_exceptions')) {
    db.prepare(`SELECT c.id, c.type, c.order_id, c.amount, c.requested_at, u.name AS requester FROM commercial_exceptions c
      LEFT JOIN users u ON u.id = c.requested_by WHERE c.status = 'pending'`).all().forEach((c) => items.push({
      kind: 'commercial_exception', id: c.id, label: 'Commercial exception', ref: c.order_id, customer: '', requester: c.requester || '',
      amount: Number(c.amount) || 0, detail: String(c.type || '').replace(/_/g, ' '), waiting_days: age(c.requested_at), open: 'admintower',
    }));
  }
  if (has('payment_reports')) {
    db.prepare(`SELECT r.id, r.order_id, r.amount, r.reported_at, r.payment_method, u.name AS requester FROM payment_reports r
      LEFT JOIN users u ON u.id = r.reported_by WHERE r.status = 'pending'`).all().forEach((r) => items.push({
      kind: 'payment_check', id: r.id, label: 'Payment to verify', ref: r.order_id, customer: '', requester: r.requester || '',
      amount: Number(r.amount) || 0, detail: r.payment_method || '', waiting_days: age(r.reported_at), open: 'accounts',
    }));
  }
  if (has('field_expenses')) {
    db.prepare(`SELECT e.id, e.amount, e.category, e.created_at, u.name AS requester FROM field_expenses e
      LEFT JOIN users u ON u.id = e.user_id WHERE e.status = 'pending'`).all().forEach((e) => items.push({
      kind: 'expense', id: e.id, label: 'Expense claim', ref: e.id, customer: '', requester: e.requester || '',
      amount: Number(e.amount) || 0, detail: e.category || '', waiting_days: age(e.created_at), open: 'expenses',
    }));
  }
  // 1 Dec 2026: customer PO mismatch issues (routes/po-issues.js) wait for the Super Admin / State Head.
  if (has('po_issues')) {
    db.prepare(`SELECT i.id, i.quotation_id, i.order_id, i.types, i.raised_at, u.name AS requester, l.name AS customer FROM po_issues i
      LEFT JOIN users u ON u.id = i.raised_by LEFT JOIN leads l ON l.id = i.lead_id WHERE i.status = 'open'`).all().forEach((i) => items.push({
      kind: 'po_issue', id: i.id, label: 'Customer PO issue', ref: i.order_id || i.quotation_id, customer: i.customer || '', requester: i.requester || '',
      amount: 0, detail: (() => { try { return JSON.parse(i.types || '[]').join(', ').replace(/_/g, ' '); } catch (_) { return ''; } })(), waiting_days: age(i.raised_at), open: 'customerpos',
    }));
  }
  if (has('spare_part_requests')) {
    db.prepare(`SELECT s.id, s.part_id, s.qty, s.total_amount, s.created_at, u.name AS requester, p.name AS part_name FROM spare_part_requests s
      LEFT JOIN users u ON u.id = s.requested_by LEFT JOIN spare_parts p ON p.id = s.part_id WHERE s.status = 'pending'`).all().forEach((s) => items.push({
      kind: 'spare_request', id: s.id, label: 'Spare-part request', ref: String(s.id), customer: '', requester: s.requester || '',
      amount: Number(s.total_amount) || 0, detail: `${s.part_name || s.part_id} x ${s.qty}`, waiting_days: age(s.created_at), open: 'spares',
    }));
  }
  if (has('spare_discount_requests')) {
    db.prepare(`SELECT r.id, r.qty, r.list_unit_price, r.requested_discount_pct, r.offered_discount_pct, r.created_at, r.updated_at,
        u.name AS requester, p.name AS part_name, l.name AS lead_name, l.company AS lead_company
      FROM spare_discount_requests r
      LEFT JOIN users u ON u.id = r.requested_by
      LEFT JOIN spare_parts p ON p.id = r.part_id
      LEFT JOIN leads l ON l.id = r.lead_id
      WHERE r.status = 'pending_super_admin'
      ORDER BY r.updated_at ASC`).all().forEach((r) => {
      const customer = r.lead_company || r.lead_name || 'Customer';
      const listTotal = Number(r.list_unit_price) * Number(r.qty);
      const requestTotal = listTotal * (1 - Number(r.requested_discount_pct) / 100);
      items.push({
        kind: 'spare_discount',
        id: r.id,
        label: 'Spare-part discount',
        ref: String(r.id),
        customer,
        requester: r.requester || 'Service Engineer',
        amount: Math.round(requestTotal),
        quoted: Math.round(listTotal),
        requested_discount_pct: Number(r.requested_discount_pct),
        offered_discount_pct: r.offered_discount_pct == null ? null : Number(r.offered_discount_pct),
        detail: `${r.part_name || 'Demo spare part'} × ${r.qty} · customer asks ${Number(r.requested_discount_pct)}%${r.offered_discount_pct == null ? '' : ` · State Head offer ${Number(r.offered_discount_pct)}%`}`,
        waiting_days: age(r.updated_at || r.created_at),
        open: 'spares',
      });
    });
  }
  // Two-panel model (owner, 2 Nov 2026): the Super Admin also signs off orders at the technical gate (Stage 6A) and
  // decides marketing campaign requests, which other managers used to do.
  try {
    const { pendingApprovalItems } = require('../routes/orders');
    db.prepare(`SELECT o.id, o.item, o.order_date, o.lead_id, l.name AS lead_name, l.company FROM orders o LEFT JOIN leads l ON l.id = o.lead_id
      WHERE o.stage = 'Order Received' AND o.confirmation_status = 'confirmed'`).all().forEach((o) => {
      const missing = pendingApprovalItems(o.id);
      if (missing.length) items.push({ kind: 'technical_gate', label: 'Technical sign-off', ref: o.id, customer: o.company || o.lead_name || '', requester: '',
        amount: 0, detail: `${missing.length} of 7 stages open`, waiting_days: age(o.order_date), open: 'production' });
    });
  } catch (_) { /* orders module not loaded in a bare test DB */ }
  if (has('marketing_campaigns')) {
    db.prepare(`SELECT c.id, c.title, c.budget, c.created_at, u.name AS requester FROM marketing_campaigns c LEFT JOIN users u ON u.id = c.requested_by
      WHERE c.status = 'requested'`).all().forEach((c) => items.push({
      kind: 'campaign', id: c.id, label: 'Marketing campaign', ref: String(c.id), customer: c.title || '', requester: c.requester || '',
      amount: money(c.budget), detail: 'Campaign request', waiting_days: age(c.created_at), open: 'marketing',
    }));
  }
  // Company approval policy (10 Nov 2026): every department's final approvals reach the Super Admin here too:
  // purchase requests and orders, credit notes and refunds, production change requests.
  const nameOf = (id) => { try { return (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || ''; } catch (_) { return ''; } };
  if (has('purchase_requests')) db.prepare("SELECT id, order_id, reason, requested_by, COALESCE(submitted_at, requested_at) t FROM purchase_requests WHERE status = 'submitted'").all().forEach((r) => items.push({
    kind: 'purchase_request', id: r.id, label: 'Purchase request', ref: String(r.id), customer: r.order_id || '', requester: nameOf(r.requested_by),
    amount: 0, detail: String(r.reason || 'Material needed').slice(0, 80), waiting_days: age(r.t), open: 'spares' }));
  if (has('purchase_orders')) db.prepare("SELECT id, pr_id, notes, created_by, COALESCE(submitted_at, created_at) t FROM purchase_orders WHERE status = 'submitted'").all().forEach((p) => items.push({
    kind: 'purchase_order', id: p.id, label: 'Purchase order', ref: String(p.id), customer: p.pr_id ? `for ${p.pr_id}` : '', requester: nameOf(p.created_by),
    amount: 0, detail: String(p.notes || 'Order to supplier').slice(0, 80), waiting_days: age(p.t), open: 'spares' }));
  if (has('credit_notes')) db.prepare("SELECT id, total, reason, requested_by, requested_at FROM credit_notes WHERE status = 'pending'").all().forEach((c) => items.push({
    kind: 'credit_note', id: c.id, label: 'Credit note', ref: String(c.id), customer: '', requester: nameOf(c.requested_by),
    amount: Number(c.total) || 0, detail: String(c.reason || '').slice(0, 80), waiting_days: age(c.requested_at), open: 'accounts' }));
  if (has('refunds')) db.prepare("SELECT id, order_id, amount, reason, requested_by, requested_at FROM refunds WHERE status = 'pending'").all().forEach((r) => items.push({
    kind: 'refund', id: r.id, label: 'Refund', ref: String(r.id), customer: r.order_id || '', requester: nameOf(r.requested_by),
    amount: Number(r.amount) || 0, detail: String(r.reason || '').slice(0, 80), waiting_days: age(r.requested_at), open: 'accounts' }));
  if (has('production_change_requests')) db.prepare("SELECT id, order_id, title, requested_by, requested_at FROM production_change_requests WHERE status = 'pending'").all().forEach((c) => items.push({
    kind: 'production_change', id: c.id, order_id: c.order_id, label: 'Production change', ref: c.order_id || String(c.id), customer: '', requester: nameOf(c.requested_by),
    amount: 0, detail: String(c.title || '').slice(0, 80), waiting_days: age(c.requested_at), open: 'production' }));
  // Digital Marketing work plan (4 Dec 2026): channel allocations use the same Super Admin decision queue as campaign budgets.
  if (has('marketing_budget_allocations') && has('marketing_work_plans')) {
    db.prepare(`SELECT b.id,b.plan_id,b.budget_month,b.channel,b.planned_amount,b.request_reason,b.requested_by,b.created_at,p.title AS plan_title,u.name AS requester
      FROM marketing_budget_allocations b JOIN marketing_work_plans p ON p.id=b.plan_id LEFT JOIN users u ON u.id=b.requested_by
      WHERE b.status='requested'`).all().forEach((b) => items.push({
      kind: 'marketing_budget_allocation', id: b.id, label: 'Marketing channel budget', ref: b.plan_title || b.plan_id, customer: '', requester: b.requester || '',
      amount: Number(b.planned_amount) || 0, detail: `${b.budget_month} · ${b.channel} · ${String(b.request_reason || '').slice(0, 100)}`,
      waiting_days: age(b.created_at), open: 'marketing',
    }));
  }
  if (has('marketing_budget_revisions') && has('marketing_budget_allocations')) {
    db.prepare(`SELECT r.id,r.requested_amount,r.reason,r.requested_by,r.created_at,a.plan_id,a.budget_month,a.channel,p.title AS plan_title,u.name AS requester
      FROM marketing_budget_revisions r JOIN marketing_budget_allocations a ON a.id=r.allocation_id
      JOIN marketing_work_plans p ON p.id=a.plan_id LEFT JOIN users u ON u.id=r.requested_by
      WHERE r.status='requested'`).all().forEach((r) => items.push({
      kind: 'marketing_budget_revision', id: r.id, label: 'Marketing budget increase', ref: r.plan_title || r.plan_id, customer: '', requester: r.requester || '',
      amount: Number(r.requested_amount) || 0, detail: `${r.budget_month} · ${r.channel} · ${String(r.reason || '').slice(0, 100)}`,
      waiting_days: age(r.created_at), open: 'marketing',
    }));
  }
  // Reviewers' recommendations (routes/approvals.js) shown with each request; they never decide it.
  if (has('approval_recommendations')) {
    const TYPE = { discount: 'quotation' };
    const recStmt = db.prepare(`SELECT r.recommendation, r.remarks, r.created_at, u.name FROM approval_recommendations r LEFT JOIN users u ON u.id = r.user_id
      WHERE r.entity_type = ? AND r.entity_id = ? ORDER BY r.id DESC LIMIT 3`);
    for (const i of items) { if (i.id === undefined) continue; const recs = recStmt.all(TYPE[i.kind] || i.kind, String(i.id)); if (recs.length) i.recommendations = recs; }
  }
  items.sort((a, b) => b.waiting_days - a.waiting_days);
  const byKind = items.reduce((acc, i) => { acc[i.kind] = (acc[i.kind] || 0) + 1; return acc; }, {});
  return { total: items.length, by_kind: byKind, items: items.slice(0, 50) };
}

/** Sales Engineer activity for the period, like a dealer CRM's daily salesperson report. Active Sales Engineers only. */
function team(p, now) {
  const people = db.prepare("SELECT id, name, state, branch FROM users WHERE is_active = 1 AND tier = 'sales_engineer' ORDER BY name").all();
  if (!people.length) return [];
  const per = (sql, ...args) => new Map(db.prepare(sql).all(...args).map((r) => [r.k, Number(r.n) || 0]));
  const open = per("SELECT owner_id k, COUNT(*) n FROM leads WHERE status NOT IN ('won','lost') GROUP BY owner_id");
  const overdue = new Map();
  nextCallDue().forEach((d) => { if (d.due < now) overdue.set(d.owner, (overdue.get(d.owner) || 0) + 1); });
  const calls = per("SELECT user_id k, COUNT(*) n FROM lead_actions WHERE type = 'call' AND created_at BETWEEN ? AND ? GROUP BY user_id", p.start, p.end);
  const sent = has('quotation_sends') ? per(`SELECT sent_by k, COUNT(DISTINCT quotation_id) n FROM quotation_sends WHERE delivery_status IN ('sent','shared_manually') AND created_at BETWEEN ? AND ? GROUP BY sent_by`, p.start, p.end) : new Map();
  const confirmed = db.prepare(`SELECT l.owner_id k, o.* FROM orders o JOIN leads l ON l.id = o.lead_id WHERE o.confirmation_status = 'confirmed' AND COALESCE(o.confirmed_at, o.order_date) BETWEEN ? AND ?`).all(p.start, p.end);
  const orders = new Map(); const value = new Map();
  confirmed.forEach((o) => { orders.set(o.k, (orders.get(o.k) || 0) + 1); value.set(o.k, (value.get(o.k) || 0) + orderPayable(o)); });
  // Targets apply to a calendar month: shown only when the whole period lies in one month.
  const month = p.from.slice(0, 7) === p.to.slice(0, 7) ? p.to.slice(0, 7) : null;
  const targets = month && has('user_targets')
    ? new Map(db.prepare('SELECT user_id, target_revenue, target_calls FROM user_targets WHERE month = ?').all(month).map((t) => [t.user_id, t])) : new Map();
  return people.map((u) => ({
    target_month: month, target_revenue: Number((targets.get(u.id) || {}).target_revenue) || 0, target_calls: Number((targets.get(u.id) || {}).target_calls) || 0,
    user_id: u.id, name: u.name, area: u.branch || u.state || '',
    open_enquiries: open.get(u.id) || 0, calls: calls.get(u.id) || 0, quotations_sent: sent.get(u.id) || 0,
    orders: orders.get(u.id) || 0, order_value: round2(value.get(u.id) || 0), overdue_callbacks: overdue.get(u.id) || 0,
  })).sort((a, b) => b.order_value - a.order_value || b.calls - a.calls || a.name.localeCompare(b.name));
}

function compute(query = {}, now = Date.now()) {
  const p = period(query, now);
  const todayEnd = dayStart(istDay(now)) + DAY - 1;
  const OPEN = "status NOT IN ('won','lost')";
  const due = nextCallDue();
  // An enquiry whose salesperson has been deactivated is nobody's work: it counts as unassigned (audit, 2 Nov 2026).
  const NO_ACTIVE_OWNER = 'owner_id IS NULL OR owner_id NOT IN (SELECT id FROM users WHERE is_active = 1)';
  const one = (sql, ...a) => db.prepare(sql).get(...a).n;

  const enquiries = {
    open: one(`SELECT COUNT(*) n FROM leads WHERE ${OPEN}`),
    new_in_period: one('SELECT COUNT(*) n FROM leads WHERE created_at BETWEEN ? AND ?', p.start, p.end),
    unassigned: one(`SELECT COUNT(*) n FROM leads WHERE (${NO_ACTIVE_OWNER}) AND ${OPEN}`),
    awaiting_first_call: one(`SELECT COUNT(*) n FROM leads WHERE NOT (${NO_ACTIVE_OWNER}) AND first_contacted_at IS NULL AND ${OPEN}`),
    followups_today: [...due.values()].filter((d) => d.due >= now && d.due <= todayEnd).length,
    followups_overdue: [...due.values()].filter((d) => d.due < now).length,
  };

  const today = istDay(now);
  const qcols = cols('quotations');
  const validity = qcols.includes('valid_till') ? "AND (valid_till IS NULL OR valid_till = '' OR valid_till >= ?)" : '';
  const activeRows = db.prepare(`SELECT total_amount, amount FROM quotations WHERE status IN ('draft','sent','viewed','accepted') ${validity}`).all(...(validity ? [today] : []));
  const sentIds = has('quotation_sends')
    ? db.prepare(`SELECT DISTINCT quotation_id FROM quotation_sends WHERE delivery_status IN ('sent','shared_manually') AND created_at BETWEEN ? AND ?`).all(p.start, p.end)
    : [];
  const quotations = {
    active: activeRows.length,
    active_value: round2(activeRows.reduce((s, q) => s + money(q.total_amount || q.amount), 0)),
    awaiting_approval: one("SELECT COUNT(*) n FROM quotations WHERE approval_status IN ('pending','pending_approval')"),
    sent_in_period: sentIds.length,
  };

  const confirmedInPeriod = db.prepare(`SELECT * FROM orders WHERE confirmation_status = 'confirmed'
    AND COALESCE(confirmed_at, order_date) BETWEEN ? AND ?`).all(p.start, p.end);
  // payment_date may be 'YYYY-MM-DD' text on older / imported rows: read it as that IST day (18 Nov 2026).
  const payTs = (v, c) => { const n = Number(v); if (v != null && v !== '' && Number.isFinite(n)) return n; const t = Date.parse(/^d{4}-d{2}-d{2}$/.test(String(v || '')) ? `${v}T12:00:00+05:30` : String(v || '')); return Number.isFinite(t) ? t : Number(c) || 0; };
  const collected = round2(db.prepare('SELECT amount, payment_date, created_at FROM order_payments').all()
    .filter((r) => { const t = payTs(r.payment_date, r.created_at); return t >= p.start && t <= p.end; })
    .reduce((s, r) => s + (Number(r.amount) || 0), 0));
  // Same calculation as GET /api/accounts/overview (balance_pending), so the two screens never disagree.
  const { orderPaymentSummary } = require('../routes/accounts');
  const outstanding = round2(db.prepare('SELECT * FROM orders').all().reduce((s, o) => s + (Number(orderPaymentSummary(o).balance) || 0), 0));
  const orders = {
    confirmed_in_period: confirmedInPeriod.length,
    confirmed_value: round2(confirmedInPeriod.reduce((s, o) => s + orderPayable(o), 0)),
    collected_in_period: collected,
    outstanding,
  };

  const afterSales = {
    complaints_open: has('service_complaints') ? one("SELECT COUNT(*) n FROM service_complaints WHERE status NOT IN ('resolved','closed')") : 0,
    amc_expiring_30d: has('amc') ? one("SELECT COUNT(*) n FROM amc WHERE status = 'active' AND expiry_date > ? AND expiry_date <= ?", now, now + 30 * DAY) : 0,
  };

  return { period: { from: p.from, to: p.to }, as_of: now, enquiries, quotations, orders, after_sales: afterSales, approvals: approvalsQueue(now), team: team(p, now),
    // Important updates (services/sa-updates.js): the latest key actions, so the owner follows every step.
    updates: (() => { try { return require('./sa-updates').recent({ now }); } catch (_) { return []; } })(), definitions: DEFINITIONS };
}

module.exports = { compute, period, approvalsQueue, DEFINITIONS, nextCallDue };
