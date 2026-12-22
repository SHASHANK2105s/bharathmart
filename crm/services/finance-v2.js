'use strict';

/**
 * Accounts / Finance panel completion (owner's brief, 12 Dec 2026, spec 2.14). A thin layer over the finance records
 * that already exist (services/finance-panel.js, accounts-panel.js, order-release.js, collections.js, accounts-books.js).
 * No second ledger: every amount here is read from order_payments, payment_reports, invoices, supplier_bills /
 * supplier_payments, field_expenses and expense_advances, or from the one new table for supplier advances.
 *
 *  - clearances(): one queue for production financial clearance, dispatch financial clearance and commercial holds.
 *    The decisions themselves use the existing services (order-release clearFinance / decideDispatchClearance,
 *    accounts-panel setCreditHold); this file only lists, explains and adds "request clarification".
 *  - ageing(): receivable ageing buckets from the issued invoices (finance-panel invoice rows).
 *  - advances(): customer (finance-panel), supplier (new: fin_supplier_advances), employee (expense_advances).
 *  - dashboard(): the brief's metrics; invoiced, verified, outstanding and cash movement kept apart.
 *  - notifications(): the person's own notices, grouped.
 * Money is rupees rounded to paise (r2), as in the rest of the finance code.
 */
const db = require('../db');

const DAY = 86400000;
const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; e.extra = code ? { code } : {}; throw e; };
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (v) => Math.round(num(v) * 100) / 100;
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
const FIN = () => require('./finance-panel');
const REL = () => require('./order-release');
const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u.id, action, type, String(id), details || {}); } catch (_) { /* never block */ } };
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x.name]));
const page = (rows, q, size = 15) => { const p = Math.max(1, parseInt(q.page, 10) || 1); return { total: rows.length, page: p, size, rows: rows.slice((p - 1) * size, p * size) }; };

let ready = false;
function ensure() {
  if (ready) return;
  FIN().ensure();
  db.exec(`CREATE TABLE IF NOT EXISTS fin_supplier_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT, vendor_id TEXT NOT NULL, po_id TEXT, amount REAL NOT NULL, reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, paid_by INTEGER, paid_at INTEGER, method TEXT, reference TEXT,
      adjusted REAL NOT NULL DEFAULT 0, recovered REAL NOT NULL DEFAULT 0, updated_at INTEGER)`);
  { const c = db.prepare('PRAGMA table_info(fin_supplier_advances)').all().map((x) => x.name); if (!c.includes('escalated_to')) db.exec('ALTER TABLE fin_supplier_advances ADD COLUMN escalated_to INTEGER'); if (!c.includes('escalated_at')) db.exec('ALTER TABLE fin_supplier_advances ADD COLUMN escalated_at INTEGER'); }
  db.exec(`CREATE TABLE IF NOT EXISTS fin_supplier_advance_moves (
      id INTEGER PRIMARY KEY AUTOINCREMENT, advance_id INTEGER NOT NULL, kind TEXT NOT NULL, bill_id INTEGER, amount REAL NOT NULL,
      reference TEXT, note TEXT, by_id INTEGER NOT NULL, at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS fin_clearance_exceptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, kind TEXT NOT NULL, reason TEXT NOT NULL, shortfall REAL,
      status TEXT NOT NULL DEFAULT 'requested', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT)`);
  try { REL().ensureColumns(); } catch (_) { /* older DB */ }
  ready = true;
}
function guard(u) { ensure(); if (!FIN().mayUse(u)) fail(403, 'The Accounts panel is for the Accounts team'); }
const has = (u, r) => FIN().has(u, r);
const isSA = (u) => !!u && (u.tier === 'super_admin');

/* ------------------------------------------------------------------ clearances */
function orderRows(u) {
  const visible = require('../routes/orders').visibleOrder;
  const { orderPaymentSummary } = require('../routes/accounts');
  const col = require('./collections'); const gate = require('./production-advance-gate'); const rel = REL();
  const nm = names();
  const rows = db.prepare(`SELECT o.*, l.company, l.name AS lead_name, l.state AS lead_state, l.branch AS lead_branch, l.owner_id AS lead_owner_id,
      (SELECT GROUP_CONCAT(serial_number, ', ') FROM production_units pu WHERE pu.order_id = o.id AND pu.serial_number IS NOT NULL) AS unit_serials
      FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE COALESCE(o.confirmation_status, '') = 'confirmed' ORDER BY o.order_date DESC`).all().filter((o) => visible(o, u));
  const pend = new Map(db.prepare("SELECT order_id, COALESCE(SUM(amount), 0) AS t, COUNT(*) AS n FROM payment_reports WHERE status = 'pending' GROUP BY order_id").all().map((r) => [r.order_id, r]));
  const exc = new Map(); for (const e of db.prepare('SELECT * FROM fin_clearance_exceptions ORDER BY requested_at').all()) exc.set(e.order_id, { id: e.id, kind: e.kind, status: e.status, reason: e.reason, by: nm.get(e.requested_by) || null, at: e.requested_at, decided_by: e.decided_by ? nm.get(e.decided_by) || null : null, note: e.decision_note });
  let jobs = new Map(); try { jobs = new Map(db.prepare('SELECT order_id, status, completion_status, packed_at, dispatch_release_at FROM production_jobs').all().map((j) => [j.order_id, j])); } catch (_) { jobs = new Map(); }
  return rows.map((o) => {
    const p = orderPaymentSummary(o);
    let plan = []; try { plan = col.getPlan(o); } catch (_) { plan = []; }
    let g = { required: false, satisfied: true, rule: null, message: null }; try { g = gate.gateStatus(o); } catch (_) { /* old orders */ }
    const prod = rel.clearanceStatus(o); const disp = rel.dispatchClearanceStatus(o);
    const job = jobs.get(o.id) || {};
    // What the approved payment plan asks for by dispatch: instalments due at confirmation or at dispatch, or with a
    // fixed date already passed. Shown to Accounts as information; the decision stays with Accounts.
    const now = Date.now();
    const byDispatch = plan.filter((x) => ['order_confirmed', 'dispatch'].includes(x.milestone) || (x.due_type === 'date' && num(x.effective_due) && num(x.effective_due) <= now));
    const reqDispatch = r2(byDispatch.reduce((s, x) => s + num(x.amount), 0));
    const verified = r2(p.total_paid);
    const pr = pend.get(o.id) || { t: 0, n: 0 };
    const productionDone = job.completion_status === 'approved';
    const inProdQueue = Number(o.finance_gate) === 1 && prod.status !== 'cleared' && (o.stage || 'Order Received') === 'Order Received';
    const inDispQueue = disp.required && disp.status !== 'cleared' && o.dispatch_status !== 'dispatched' && o.stage === 'Production & Dispatch';
    return {
      id: o.id, customer: o.company || o.lead_name || o.lead_id || '—', item: o.item || null, state: o.lead_state || null, branch: o.lead_branch || null,
      owner: o.lead_owner_id ? (nm.get(o.lead_owner_id) || null) : null, stage: o.stage || 'Order Received', order_date: num(o.order_date) || null,
      order_value: r2(p.payable_incl_gst || p.order_amount), verified, balance: r2(p.balance), pending_verification: r2(pr.t), pending_reports: pr.n,
      payment_terms: p.payment_terms || null, plan: plan.map((x) => ({ label: x.label, amount: x.amount, milestone: x.milestone_label || null, due: x.effective_due || null, paid: x.paid, remaining: x.remaining, status: x.status })),
      plan_missing: plan.length === 0,
      advance_rule: g.required ? g.rule || g.message : null, advance_met: !g.required || g.satisfied,
      required_by_dispatch: plan.length ? reqDispatch : null, remaining_by_dispatch: plan.length ? r2(Math.max(0, reqDispatch - verified)) : null,
      production: { required: prod.required, status: prod.status, by: prod.cleared_by_name || null, at: prod.cleared_at || null, note: prod.note || null },
      dispatch: { required: disp.required, status: disp.status, by: disp.by ? nm.get(disp.by) || null : null, at: disp.at || null, note: disp.note || null },
      production_complete: productionDone, packed: !!job.packed_at, dispatched: o.dispatch_status === 'dispatched',
      credit_hold: Number(o.credit_hold) === 1, credit_hold_reason: o.credit_hold_reason || null,
      in_production_queue: inProdQueue, in_dispatch_queue: inDispQueue, serial: o.unit_serials || null,
      exception: exc.get(o.id) || null,
    };
  });
}
const CL_TABS = { production: 'Production clearance', dispatch: 'Dispatch clearance', holds: 'Commercial holds', decided: 'Completed decisions' };
function clearances(u, q = {}) {
  guard(u);
  const all = orderRows(u).filter((r) => (!q.search || low(`${r.id} ${r.customer} ${r.item}`).includes(low(q.search))) && (!q.state || low(r.state) === low(q.state)));
  const sets = {
    production: all.filter((r) => r.in_production_queue),
    // Machines that are technically ready (completion approved / packed) come first, then those still in production.
    dispatch: all.filter((r) => r.in_dispatch_queue).sort((a, b) => (Number(b.packed) - Number(a.packed)) || (Number(b.production_complete) - Number(a.production_complete)) || (num(a.order_date) - num(b.order_date))),
    holds: all.filter((r) => r.credit_hold || r.dispatch.status === 'hold'),
    decided: all.filter((r) => r.production.status === 'cleared' || r.dispatch.status === 'cleared').sort((a, b) => Math.max(num(b.production.at), num(b.dispatch.at)) - Math.max(num(a.production.at), num(a.dispatch.at))),
  };
  const tab = CL_TABS[q.tab] ? q.tab : 'production';
  const counts = Object.fromEntries(Object.keys(sets).map((k) => [k, sets[k].length]));
  let canDecide = false; try { canDecide = require('./rbac-discount-engine').checkModulePermission(u, 'financial_clearance', 'A'); } catch (_) { canDecide = false; }
  return { tab, tabs: CL_TABS, counts, ...page(sets[tab], q), can_decide: canDecide, can_hold: u.tier === 'accounts' || u.role === 'admin' || isSA(u),
    dispatch_rule_on: REL().dispatchClearanceRequired(), production_rule_on: REL().isEnabled() };
}
/** Request clarification on a clearance: the sales owner (and the Production team for dispatch) is told; audited. */
function clarify(u, orderId, body = {}) {
  guard(u);
  const o = db.prepare('SELECT o.*, l.owner_id AS lead_owner_id FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(orderId));
  if (!o || !require('../routes/orders').visibleOrder(o, u)) fail(404, 'Order not found');
  const reason = txt(body.reason);
  if (reason.length < 5) fail(400, 'Say what needs clarifying (at least 5 characters)');
  const kind = body.kind === 'dispatch' ? 'dispatch' : 'production';
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); const to = new Set();
  if (o.lead_owner_id) to.add(Number(o.lead_owner_id));
  let n = 0;
  for (const uid of to) {
    if (Number(uid) === Number(u.id)) continue;
    try { if (insertNotification('order_event', 0, { entity_id: `${o.id}:fin-clarify:${kind}:${uid}:${now}`, lead_id: o.lead_id, user_id: uid, due_at: null, title: `Accounts needs clarification (${kind} clearance): ${o.id}`, message: reason })) n += 1; } catch (_) { /* skip */ }
  }
  audit(u, 'finance_clearance_clarification', 'order', o.id, { kind, reason, notified: n });
  return { ok: true, notified: n };
}

/** Request exception approval (§15, §16): Accounts asks management to approve clearing with a shortfall or on credit.
 *  Decided by the Super Admin or the Sales Director, never by the person who asked. A record only: the clearance
 *  itself is still given (or not) by Accounts with the normal buttons. */
const EXC_DECIDERS = ['super_admin', 'sales_director'];
function requestException(u, orderId, body = {}) {
  guard(u);
  const row = orderRows(u).find((r) => r.id === String(orderId));
  if (!row) fail(404, 'Order not found');
  const reason = txt(body.reason);
  if (reason.length < 10) fail(400, 'Explain the exception (at least 10 characters)');
  const kind = body.kind === 'production' ? 'production' : 'dispatch';
  if (db.prepare("SELECT 1 FROM fin_clearance_exceptions WHERE order_id = ? AND kind = ? AND status = 'requested'").get(row.id, kind)) fail(409, 'An exception request is already waiting for this order');
  const shortfall = kind === 'dispatch' ? row.remaining_by_dispatch : r2(row.balance);
  const now = Date.now();
  const id = db.prepare('INSERT INTO fin_clearance_exceptions (order_id, kind, reason, shortfall, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?)').run(row.id, kind, reason, shortfall, 'requested', u.id, now).lastInsertRowid;
  audit(u, 'finance_exception_requested', 'order', row.id, { kind, reason, shortfall });
  const { insertNotification } = require('../routes/notifications');
  for (const m of db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${EXC_DECIDERS.map(() => '?').join(',')})`).all(...EXC_DECIDERS)) {
    if (Number(m.id) === Number(u.id)) continue;
    try { insertNotification('order_event', 0, { entity_id: `${row.id}:fin-exception:${id}:${m.id}`, lead_id: null, user_id: m.id, due_at: null, title: `Exception approval requested (${kind} clearance): ${row.id}`, message: `${row.customer}: ${reason}` }); } catch (_) { /* skip */ }
  }
  return { id, order_id: row.id, kind, status: 'requested', shortfall };
}
function exceptions(u) {
  ensure(); const nm = names();
  const mine = EXC_DECIDERS.includes(u.tier);
  if (!mine) guard(u);
  return db.prepare('SELECT * FROM fin_clearance_exceptions ORDER BY requested_at DESC').all().map((e) => ({ ...e, requested_by_name: nm.get(e.requested_by) || null, decided_by_name: e.decided_by ? nm.get(e.decided_by) || null : null,
    can_decide: mine && e.status === 'requested' && Number(e.requested_by) !== Number(u.id) }));
}
function decideException(u, id, body = {}) {
  ensure();
  if (!EXC_DECIDERS.includes(u.tier)) fail(403, 'Only the Super Admin or the Sales Director decides a finance exception');
  const e = db.prepare('SELECT * FROM fin_clearance_exceptions WHERE id = ?').get(Number(id));
  if (!e) fail(404, 'Exception request not found');
  if (Number(e.requested_by) === Number(u.id)) fail(403, 'You raised this request; someone else decides it', 'SELF_APPROVAL');
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
  if (!decision) fail(400, 'decision must be approve or reject');
  const note = txt(body.note);
  if (note.length < 5) fail(400, 'Give the reason for the decision (at least 5 characters)');
  const r = db.prepare("UPDATE fin_clearance_exceptions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'requested'").run(decision, u.id, Date.now(), note, e.id);
  if (!r.changes) fail(409, 'This request was already decided');
  audit(u, `finance_exception_${decision}`, 'order', e.order_id, { kind: e.kind, note, request_id: e.id });
  try { require('../routes/notifications').insertNotification('order_event', 0, { entity_id: `${e.order_id}:fin-exception:${e.id}:decided`, lead_id: null, user_id: e.requested_by, due_at: null, title: `Exception ${decision} (${e.kind} clearance): ${e.order_id}`, message: note }); } catch (_) { /* skip */ }
  return { id: e.id, status: decision };
}
/** Payment history of one order (Review Payment History): verified payments, reports and their review. */
function paymentHistory(u, orderId) {
  guard(u);
  const row = orderRows(u).find((r) => r.id === String(orderId));
  if (!row) fail(404, 'Order not found');
  const nm = names();
  const verified = db.prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY COALESCE(payment_date, created_at)').all(row.id).map((p) => ({ id: p.id, amount: r2(String(p.amount).replace(/[^0-9.]/g, '')), type: p.type, date: num(p.payment_date) || p.created_at, method: p.payment_method, reference: p.reference_number, recorded_by: nm.get(p.recorded_by) || null }));
  const reports = db.prepare('SELECT * FROM payment_reports WHERE order_id = ? ORDER BY reported_at').all(row.id).map((p) => ({ id: p.id, amount: r2(p.amount), status: p.status, date: p.payment_date, method: p.payment_method, reference: p.reference_number, reported_by: nm.get(p.reported_by) || null, reviewed_by: p.reviewed_by ? nm.get(p.reviewed_by) || null : null, note: p.review_note }));
  let events = []; try { events = db.prepare("SELECT a.action, a.details, a.created_at, u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_type = 'order' AND a.entity_id = ? AND (a.action LIKE '%clearance%' OR a.action LIKE '%cleared%' OR a.action LIKE 'credit_hold%' OR a.action LIKE 'finance_%' OR a.action LIKE '%payment%') ORDER BY a.created_at").all(row.id); } catch (_) { events = []; }
  return { order: row, verified, reports, events };
}

/* ------------------------------------------------------------------ outstanding ageing */
const BUCKETS = [['not_due', 'Not due'], ['1_30', '1–30 days overdue'], ['31_60', '31–60 days overdue'], ['61_90', '61–90 days overdue'], ['90_plus', 'Over 90 days overdue']];
const bucketOf = (d) => (d <= 0 ? 'not_due' : d <= 30 ? '1_30' : d <= 60 ? '31_60' : d <= 90 ? '61_90' : '90_plus');
function ageing(u, q = {}) {
  guard(u); FIN().assertRight(u, 'view_invoices');
  // Outstanding is as of today: no period, and the ageing tab / page are this screen's own (not invoice filters).
  const { bucket: _b, page: _p, ...filters } = q;
  const inv = FIN().invoices(u, { ...filters, period: 'all', status: '' });
  const list = (Array.isArray(inv) ? inv : inv.rows || inv.invoices || []).filter((i) => i.invoice_status === 'issued' && i.outstanding > 0.005);
  const nm = names();
  const notes = new Map(); try { for (const n of db.prepare('SELECT * FROM fin_collection_notes ORDER BY created_at DESC').all()) if (!notes.has(n.invoice_id)) notes.set(n.invoice_id, n); } catch (_) { /* table from finance-panel */ }
  const rows = list.map((i) => {
    const b = bucketOf(num(i.days_overdue)); const last = notes.get(i.id) || null;
    return { id: i.id, invoice_no: i.invoice_no, order_id: i.order_id, customer: i.customer, state: i.state, branch: i.branch, invoice_date: i.invoice_date, due_date: i.due_date,
      total: r2(i.net_amount != null ? i.net_amount : i.total), received: r2(i.received), credited: r2(i.credited), outstanding: r2(i.outstanding), days_overdue: num(i.days_overdue), bucket: b,
      bucket_label: (BUCKETS.find((x) => x[0] === b) || [])[1], owner: i.sales_contact || null, awaiting_verification: r2(i.awaiting_verification),
      last_follow_up: last ? { at: last.created_at, note: last.note || null, by: nm.get(last.created_by) || null, status: last.status || null, next: last.next_date || null } : null };
  });
  const sum = Object.fromEntries(BUCKETS.map(([k]) => [k, { count: 0, amount: 0 }]));
  rows.forEach((r) => { sum[r.bucket].count += 1; sum[r.bucket].amount = r2(sum[r.bucket].amount + r.outstanding); });
  const tab = q.bucket === 'overdue' || (q.bucket && sum[q.bucket]) ? q.bucket : 'all';
  const shown = (tab === 'all' ? rows : tab === 'overdue' ? rows.filter((r) => r.days_overdue > 0) : rows.filter((r) => r.bucket === tab)).sort((a, b) => b.days_overdue - a.days_overdue);
  const overdue = rows.filter((r) => r.days_overdue > 0);
  return { tab, buckets: BUCKETS, summary: sum, overdue: { count: overdue.length, amount: r2(overdue.reduce((s, r) => s + r.outstanding, 0)) }, grand: { count: rows.length, amount: r2(rows.reduce((s, r) => s + r.outstanding, 0)) }, ...page(shown, q) };
}

/* ------------------------------------------------------------------ advances */
function supplierAdvanceRows() {
  ensure(); const nm = names();
  let vend = new Map(); try { vend = new Map(db.prepare('SELECT id, name FROM vendors').all().map((v) => [String(v.id), v.name])); } catch (_) { vend = new Map(); }
  return db.prepare('SELECT * FROM fin_supplier_advances ORDER BY requested_at DESC').all().map((a) => {
    const paid = a.status === 'paid' || a.status === 'settled' ? r2(a.amount) : 0;
    return { id: a.id, no: `SADV-${String(a.id).padStart(4, '0')}`, vendor_id: a.vendor_id, vendor: vend.get(String(a.vendor_id)) || a.vendor_id, po_id: a.po_id, amount: r2(a.amount), reason: a.reason,
      status: a.status, requested_by: nm.get(a.requested_by) || null, requested_by_id: a.requested_by, escalated_to: a.escalated_to ? nm.get(a.escalated_to) || null : null, escalated_to_id: a.escalated_to || null, requested_at: a.requested_at, decided_by: a.decided_by ? nm.get(a.decided_by) || null : null,
      decision_note: a.decision_note, paid, paid_at: a.paid_at, method: a.method, reference: a.reference, adjusted: r2(a.adjusted), recovered: r2(a.recovered),
      balance: r2(paid - num(a.adjusted) - num(a.recovered)) };
  });
}
function employeeAdvanceRows(u) {
  const nm = names();
  let rows = []; try { rows = db.prepare("SELECT * FROM expense_advances WHERE kind = 'advance' AND cancelled_at IS NULL ORDER BY paid_on DESC").all(); } catch (_) { rows = []; }
  return rows.map((a) => {
    let settled = 0; let claims = 0;
    try { settled = num(db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM expense_advances WHERE related_advance_id = ? AND cancelled_at IS NULL").get(a.id).t); } catch (_) { settled = 0; }
    try { claims = num(db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM field_expenses WHERE advance_id = ? AND status = 'approved'").get(a.id).t); } catch (_) { claims = 0; }
    const balance = r2(num(a.amount) - claims - settled);
    return { id: a.id, no: `EADV-${String(a.id).padStart(4, '0')}`, employee: nm.get(a.user_id) || null, user_id: a.user_id, amount: r2(a.amount), paid_on: a.paid_on, method: a.method, reference: a.reference,
      purpose: a.notes || null, lead_id: a.lead_id || null, trip: [a.trip_date, a.trip_end_date].filter(Boolean).join(' – ') || null, claims_adjusted: r2(claims), returned_or_paid: r2(settled), balance,
      status: Math.abs(balance) < 0.005 ? 'settled' : balance > 0 ? 'open' : 'reimbursement_due' };
  }).filter((r) => isSA(u) || has(u, 'manage_expenses') || Number(r.user_id) === Number(u.id));
}
function advances(u, q = {}) {
  guard(u);
  const tab = ['customer', 'supplier', 'employee'].includes(q.tab) ? q.tab : 'customer';
  let cust = []; try { const r = FIN().advances(u, q); cust = (r.orders || []).filter((x) => num(x.received) > 0 || num(x.expected) > 0); } catch (e) { if (tab === 'customer') throw e; cust = []; }
  const seeSupp = has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments') || has(u, 'execute_payments');
  const supp = seeSupp ? supplierAdvanceRows() : [];
  const emp = has(u, 'manage_expenses') || isSA(u) ? employeeAdvanceRows(u) : [];
  const sums = {
    customer: { count: cust.length, amount: r2(cust.reduce((s, x) => s + num(x.received), 0)) },
    supplier: { count: supp.length, amount: r2(supp.reduce((s, x) => s + x.paid, 0)), balance: r2(supp.reduce((s, x) => s + x.balance, 0)) },
    employee: { count: emp.length, amount: r2(emp.reduce((s, x) => s + x.amount, 0)), balance: r2(emp.reduce((s, x) => s + Math.max(0, x.balance), 0)) },
  };
  const rows = tab === 'customer' ? cust : tab === 'supplier' ? supp : emp;
  return { tab, sums, can: { supplier: seeSupp, employee: emp.length > 0 || has(u, 'manage_expenses'), request_supplier: has(u, 'prepare_supplier_payments'), approve_supplier: has(u, 'approve_supplier_payments'), pay_supplier: has(u, 'execute_payments') }, ...page(rows, q) };
}
function vendorOk(id) { try { return !!db.prepare('SELECT 1 FROM vendors WHERE id = ?').get(String(id)); } catch (_) { return false; } }
function requestSupplierAdvance(u, body = {}) {
  guard(u); FIN().assertRight(u, 'prepare_supplier_payments');
  const amount = r2(body.amount); const reason = txt(body.reason);
  if (!body.vendor_id || !vendorOk(body.vendor_id)) fail(400, 'Choose the supplier');
  if (!(amount > 0)) fail(400, 'Enter the advance amount');
  if (reason.length < 5) fail(400, 'Give the reason for the advance (at least 5 characters)');
  if (body.po_id) { const po = db.prepare('SELECT vendor_id, status FROM purchase_orders WHERE id = ?').get(String(body.po_id)); if (!po) fail(400, 'Purchase order not found'); if (String(po.vendor_id) !== String(body.vendor_id)) fail(400, 'The purchase order is for another supplier'); }
  const now = Date.now();
  const id = db.prepare('INSERT INTO fin_supplier_advances (vendor_id, po_id, amount, reason, status, requested_by, requested_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(String(body.vendor_id), body.po_id ? String(body.po_id) : null, amount, reason, 'requested', u.id, now, now).lastInsertRowid;
  audit(u, 'supplier_advance_requested', 'fin_supplier_advance', id, { vendor_id: body.vendor_id, po_id: body.po_id || null, amount, reason });
  return supplierAdvanceRows().find((x) => x.id === id);
}
function advanceRow(id) { ensure(); const a = db.prepare('SELECT * FROM fin_supplier_advances WHERE id = ?').get(Number(id)); if (!a) fail(404, 'Supplier advance not found'); return a; }
function decideSupplierAdvance(u, id, body = {}) {
  guard(u); FIN().assertRight(u, 'approve_supplier_payments');
  const a = advanceRow(id);
  if (Number(a.requested_by) === Number(u.id)) fail(403, 'You raised this advance; someone else approves it', 'SELF_APPROVAL');
  if (!['approve', 'reject'].includes(body.decision)) fail(400, 'decision must be approve or reject');
  const note = txt(body.note);
  // Same approval limits as a supplier payment (finance approval matrix): above the approver's limit it is escalated;
  // with no rule only the Super Admin gives the final approval.
  let vstate = null; try { vstate = (db.prepare('SELECT state FROM vendors WHERE id = ?').get(String(a.vendor_id)) || {}).state || null; } catch (_) { vstate = null; }
  const no = `SADV-${String(a.id).padStart(4, '0')}`;
  const out = FIN().decideItem(u, 'supplier_payment', { table: 'fin_supplier_advances', id: a.id, ref: no, amount: a.amount, preparer: a.requested_by, state: vstate, branch: null, escalatedTo: a.escalated_to, status: a.status, pendingStatus: 'requested', title: `Supplier advance ${no}` }, { ...body, note });
  if (out === 'escalated') return { ...supplierAdvanceRows().find((x) => x.id === a.id), escalated: true };
  const r = db.prepare("UPDATE fin_supplier_advances SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'requested'").run(out, u.id, Date.now(), note || null, Date.now(), a.id);
  if (!r.changes) fail(409, 'This advance is not waiting for approval');
  audit(u, `supplier_advance_${out}`, 'fin_supplier_advance', a.id, { amount: a.amount, note: note || null });
  return supplierAdvanceRows().find((x) => x.id === a.id);
}

function paySupplierAdvance(u, id, body = {}) {
  guard(u); FIN().assertRight(u, 'execute_payments');
  const a = advanceRow(id);
  const reference = txt(body.reference, 60);
  if (!/^[A-Za-z0-9][A-Za-z0-9\-\/ ]{2,59}$/.test(reference)) fail(400, 'Enter the bank / UTR reference of the payment');
  if (a.status !== 'approved') fail(409, a.status === 'requested' ? 'The advance is not approved yet' : 'This advance is already paid or closed');
  const r = db.prepare("UPDATE fin_supplier_advances SET status = 'paid', paid_by = ?, paid_at = ?, method = ?, reference = ?, updated_at = ? WHERE id = ? AND status = 'approved'").run(u.id, Date.now(), txt(body.method, 30) || null, reference, Date.now(), a.id);
  if (!r.changes) fail(409, 'This advance was paid by someone else just now');
  audit(u, 'supplier_advance_paid', 'fin_supplier_advance', a.id, { amount: a.amount, reference });
  return supplierAdvanceRows().find((x) => x.id === a.id);
}
/** Adjust a paid supplier advance against a verified supplier invoice: one supplier_payments row (no second ledger). */
function adjustSupplierAdvance(u, id, body = {}) {
  guard(u); FIN().assertRight(u, 'prepare_supplier_payments');
  const a = advanceRow(id); const amount = r2(body.amount);
  if (a.status !== 'paid') fail(409, 'Only a paid advance can be adjusted');
  if (!(amount > 0)) fail(400, 'Enter the amount to adjust');
  const bill = db.prepare('SELECT * FROM supplier_bills WHERE id = ?').get(Number(body.bill_id));
  if (!bill) fail(400, 'Choose the supplier invoice');
  if (String(bill.vendor_id) !== String(a.vendor_id)) fail(400, 'That invoice belongs to another supplier');
  if (bill.verify_status !== 'approved') fail(409, 'The supplier invoice must be approved before an advance is adjusted against it', 'BILL_NOT_APPROVED');
  const tx = db.transaction(() => {
    const cur = advanceRow(a.id); const left = r2(num(cur.amount) - num(cur.adjusted) - num(cur.recovered));
    if (amount > left + 0.005) fail(409, `Only ${left} of this advance is left to adjust`);
    const paid = r2(db.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM supplier_payments WHERE bill_id = ?').get(bill.id).t);
    // Money already asked for in open payment requests on this invoice is not free to adjust (no double payment).
    let asked = 0; try { asked = r2(db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM fin_payment_requests WHERE bill_id = ? AND status IN ('prepared', 'approved')").get(bill.id).t); } catch (_) { asked = 0; }
    const free = r2(num(bill.total) - paid - asked);
    if (amount > free + 0.005) fail(409, `The invoice has only ${Math.max(0, free)} left that is not already paid or requested`);
    const now = Date.now(); const ref = `ADV-ADJ SADV-${String(a.id).padStart(4, '0')}`;
    db.prepare('INSERT INTO supplier_payments (bill_id, amount, paid_on, reference, recorded_by, created_at) VALUES (?,?,?,?,?,?)').run(bill.id, amount, now, ref, u.id, now);
    db.prepare('UPDATE supplier_bills SET status = ? WHERE id = ?').run(amount + paid >= bill.total - 0.005 ? 'paid' : 'part_paid', bill.id);
    db.prepare('INSERT INTO fin_supplier_advance_moves (advance_id, kind, bill_id, amount, reference, note, by_id, at) VALUES (?,?,?,?,?,?,?,?)').run(a.id, 'adjust', bill.id, amount, ref, txt(body.note) || null, u.id, now);
    const adjusted = r2(num(cur.adjusted) + amount);
    db.prepare('UPDATE fin_supplier_advances SET adjusted = ?, status = ?, updated_at = ? WHERE id = ?').run(adjusted, adjusted + num(cur.recovered) >= num(cur.amount) - 0.005 ? 'settled' : 'paid', now, a.id);
  });
  tx();
  audit(u, 'supplier_advance_adjusted', 'fin_supplier_advance', a.id, { bill_id: bill.id, amount });
  return supplierAdvanceRows().find((x) => x.id === a.id);
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(u, q = {}) {
  guard(u);
  const base = FIN().dashboard(u, q);
  const c = Object.fromEntries(base.cards.map((x) => [x.key, x]));
  const now = Date.now();
  let cl = { counts: { production: 0, dispatch: 0, holds: 0 } }; try { cl = clearances(u, {}); } catch (_) { /* no orders */ }
  const adv = (() => { try { return advances(u, {}).sums; } catch (_) { return null; } })();
  const seeSupp = has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments');
  // Same period as the base cards (finance-panel period(): this calendar month in IST unless another period is chosen).
  const from = (() => { const d = new Date(now + 5.5 * 3600000).toISOString().slice(0, 7); return q.period === 'all' ? 0 : new Date(`${d}-01T00:00:00+05:30`).getTime(); })();
  // CRM-recorded cash movement in the period: verified customer money in; supplier payments, paid expenses and paid
  // refunds out. Not a bank balance (that comes only from an imported statement).
  const inP = (ms) => num(ms) >= from && num(ms) <= now;
  const sumQ = (sql, ...a) => { try { return r2(db.prepare(sql).get(...a).t); } catch (_) { return 0; } };
  const moneyIn = c.received_period ? r2(c.received_period.amount) : 0;
  const supOut = seeSupp ? sumQ("SELECT COALESCE(SUM(amount), 0) AS t FROM supplier_payments WHERE paid_on >= ? AND paid_on <= ? AND reference NOT LIKE 'ADV-ADJ%'", from, now) + sumQ("SELECT COALESCE(SUM(amount), 0) AS t FROM fin_supplier_advances WHERE paid_at >= ? AND paid_at <= ?", from, now) : 0;
  const expOut = has(u, 'manage_expenses') ? sumQ("SELECT COALESCE(SUM(COALESCE(payment_amount, amount)), 0) AS t FROM field_expenses WHERE COALESCE(payment_status, '') = 'paid' AND COALESCE(paid_at, 0) >= ? AND COALESCE(paid_at, 0) <= ?", from, now) : 0;
  const refOut = sumQ("SELECT COALESCE(SUM(amount), 0) AS t FROM refunds WHERE status = 'paid' AND COALESCE(paid_on, 0) >= ? AND COALESCE(paid_on, 0) <= ?", from, now);
  const approvedExp = has(u, 'manage_expenses') ? sumQ("SELECT COALESCE(SUM(amount), 0) AS t FROM field_expenses WHERE status = 'approved'") : null;
  const seven = Array.from({ length: 7 }, (_, i) => { const d = new Date(now + 5.5 * 3600000 - (6 - i) * DAY).toISOString().slice(0, 10); return d; });
  let series = [];
  try {
    const pays = db.prepare('SELECT COALESCE(payment_date, created_at) AS at, amount FROM order_payments WHERE COALESCE(payment_date, created_at) >= ?').all(now - 8 * DAY);
    const sp = seeSupp ? db.prepare("SELECT paid_on AS at, amount FROM supplier_payments WHERE paid_on >= ? AND reference NOT LIKE 'ADV-ADJ%'").all(now - 8 * DAY) : [];
    const day = (ms) => new Date(num(/^\d+$/.test(String(ms)) ? ms : new Date(ms).getTime()) + 5.5 * 3600000).toISOString().slice(0, 10);
    series = seven.map((d) => ({ day: d, received: r2(pays.filter((p) => day(p.at) === d).reduce((s, p) => s + num(String(p.amount).replace(/[^0-9.]/g, '')), 0)), paid: r2(sp.filter((p) => day(p.at) === d).reduce((s, p) => s + num(p.amount), 0)) }));
  } catch (_) { series = []; }
  let invStatus = null; let ag = null;
  if (has(u, 'view_invoices')) {
    try {
      const inv = FIN().invoices(u, { period: 'all' }); const list = (Array.isArray(inv) ? inv : inv.rows || inv.invoices || []).filter((i) => i.invoice_status === 'issued');
      invStatus = { paid: list.filter((i) => i.outstanding <= 0.005).length, part_paid: list.filter((i) => i.outstanding > 0.005 && i.received > 0.005 && i.days_overdue <= 0).length,
        outstanding: list.filter((i) => i.outstanding > 0.005 && i.received <= 0.005 && i.days_overdue <= 0).length, overdue: list.filter((i) => i.outstanding > 0.005 && i.days_overdue > 0).length };
      ag = ageing(u, {}).summary;
    } catch (_) { invStatus = null; }
  }
  const card = (key, label, value, amount, section, params, hint, show = true) => (show ? { key, label, value, amount: amount == null ? null : r2(amount), section, params: params || {}, hint } : null);
  const cards = [
    card('invoiced', 'Total invoiced', c.invoices_total ? c.invoices_total.value : 0, c.invoices_total ? c.invoices_total.amount : 0, 'invoices', {}, 'Issued customer invoices (not cash)', !!c.invoices_total),
    card('received', 'Verified receipts (period)', c.received_period ? c.received_period.value : 0, moneyIn, 'payments', {}, 'Money Accounts verified in the period'),
    card('outstanding', 'Outstanding receivables', c.receivables ? c.receivables.value : 0, c.receivables ? c.receivables.amount : 0, 'outstanding', {}, 'Still owed on issued invoices', !!c.receivables),
    card('overdue', 'Overdue receivables', c.overdue_customer ? c.overdue_customer.value : 0, c.overdue_customer ? c.overdue_customer.amount : 0, 'outstanding', { bucket: 'overdue' }, 'Past the agreed due date', !!c.overdue_customer),
    card('payables', 'Supplier payables', c.supplier_invoices_pending ? c.supplier_invoices_pending.value : 0, c.supplier_invoices_pending ? c.supplier_invoices_pending.amount : 0, 'sinvoices', {}, 'Supplier invoices not yet paid', seeSupp),
    card('payables_overdue', 'Supplier payments due', c.due_to_suppliers ? c.due_to_suppliers.value : 0, c.due_to_suppliers ? c.due_to_suppliers.amount : 0, 'spayments', {}, 'Overdue or due within 7 days', seeSupp),
    card('cust_adv', 'Customer advances', adv ? adv.customer.count : 0, adv ? adv.customer.amount : 0, 'advances', { tab: 'customer' }, 'Verified advances received', !!adv),
    card('supp_adv', 'Supplier advances (open)', adv ? adv.supplier.count : 0, adv ? adv.supplier.balance : 0, 'advances', { tab: 'supplier' }, 'Paid and not yet adjusted', !!adv && seeSupp),
    card('emp_adv', 'Employee advances (open)', adv ? adv.employee.count : 0, adv ? adv.employee.balance : 0, 'advances', { tab: 'employee' }, 'Not yet settled by claims or return', !!adv && has(u, 'manage_expenses')),
    card('verify', 'Pending payment verification', base.pending_verification, null, 'payments', {}, 'Reported by Sales / Service, not yet checked'),
    card('approvals', 'Pending financial approvals', base.approvals_waiting, null, 'approvals', { tab: 'finance' }, 'Waiting for your decision'),
    card('prod_clear', 'Pending production clearance', cl.counts.production, null, 'approvals', { tab: 'production' }, 'Orders waiting for Accounts before production'),
    card('disp_clear', 'Pending dispatch clearance', cl.counts.dispatch, null, 'approvals', { tab: 'dispatch' }, 'Orders waiting for Accounts before dispatch'),
    card('approved_exp', 'Approved expenses', null, approvedExp, 'expenses', {}, 'Approved claims (paid or to pay)', approvedExp != null),
    card('cash', 'Net cash movement (CRM)', null, r2(moneyIn - supOut - expOut - refOut), 'reports', { kind: 'cash' }, 'Verified receipts less recorded supplier, expense and refund payments in the period; not a bank balance'),
  ].filter(Boolean);
  let recent = [];
  try {
    const nm = names();
    const rp = db.prepare("SELECT p.id, p.order_id, p.amount, p.type, COALESCE(p.payment_date, p.created_at) AS at, l.company, l.name AS lead_name, l.state FROM order_payments p JOIN orders o ON o.id = p.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY p.created_at DESC LIMIT 8").all();
    recent = rp.map((p) => ({ kind: 'Customer payment', ref: p.order_id, party: p.company || p.lead_name, amount: r2(String(p.amount).replace(/[^0-9.]/g, '')), at: p.at, status: 'Verified' }));
    if (seeSupp) db.prepare("SELECT sp.amount, sp.paid_on, sp.reference, b.bill_no, v.name AS vname FROM supplier_payments sp JOIN supplier_bills b ON b.id = sp.bill_id LEFT JOIN vendors v ON v.id = b.vendor_id ORDER BY sp.created_at DESC LIMIT 5").all()
      .forEach((x) => recent.push({ kind: x.reference.startsWith('ADV-ADJ') ? 'Supplier advance adjusted' : 'Supplier payment', ref: x.bill_no, party: x.vname, amount: r2(x.amount), at: x.paid_on, status: 'Paid' }));
    db.prepare("SELECT r.amount, r.reported_at AS created_at, r.order_id, l.company, l.name AS lead_name FROM payment_reports r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id WHERE r.status = 'pending' ORDER BY r.reported_at DESC LIMIT 5").all()
      .forEach((x) => recent.push({ kind: 'Payment reported', ref: x.order_id, party: x.company || x.lead_name, amount: r2(x.amount), at: x.created_at, status: 'Pending verification' }));
    recent.forEach((r) => { if (!/^\d+$/.test(String(r.at))) r.at = new Date(r.at).getTime() || null; });
    recent = recent.sort((a, b) => num(b.at) - num(a.at)).slice(0, 10);
    void nm;
  } catch (_) { recent = []; }
  const actions = [
    ['Payments to verify', base.pending_verification, 'payments', {}], ['Financial approvals for you', base.approvals_waiting, 'approvals', { tab: 'finance' }],
    ['Production clearance', cl.counts.production, 'approvals', { tab: 'production' }], ['Dispatch clearance', cl.counts.dispatch, 'approvals', { tab: 'dispatch' }],
    ['Commercial holds', cl.counts.holds, 'approvals', { tab: 'holds' }], ['Supplier invoices to verify', c.supplier_invoices_pending ? c.supplier_invoices_pending.value : 0, 'sinvoices', {}],
    ['Expense claims to handle', c.expenses_pending ? c.expenses_pending.value : 0, 'expenses', {}], ['Bank lines to reconcile', c.recon_pending ? c.recon_pending.value : 0, 'bank', {}],
  ].map(([label, count, section, params]) => ({ label, count: num(count), section, params })).filter((a) => a.count > 0);
  return { who: base.who, rights: base.rights, fy: base.fy, options: base.options, cards, series, invoice_status: invStatus, ageing: ag, buckets: BUCKETS, recent, actions,
    cash_note: 'Cash movement counts only what is recorded in the CRM. The bank balance comes from an imported bank statement (Bank & Reconciliation).' };
}

/* ------------------------------------------------------------------ notifications */
const N_TABS = { all: 'All', unread: 'Unread', action: 'Action required', approvals: 'Approvals', reminders: 'Reminders', updates: 'Updates' };
const nKind = (n) => { const t = low(`${n.title} ${n.type}`); if (/approv|clearance|hold|decide|to verify|verification/.test(t)) return /approved|cleared|released/.test(t) ? 'updates' : 'approvals'; if (/remind|overdue|due/.test(t)) return 'reminders'; if (/clarif|discrepan|mismatch|returned|rejected|unmatched/.test(t)) return 'action'; return 'updates'; };
function notifications(u, q = {}) {
  guard(u);
  let rows = []; try { rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY COALESCE(sent_at, due_at, 0) DESC, id DESC LIMIT 500').all(u.id); } catch (_) { rows = []; }
  const list = rows.map((n) => ({ id: n.id, title: n.title, message: n.message, at: n.sent_at || n.due_at || null, read: !!n.read_at, kind: nKind(n), type: n.type, entity_id: n.entity_id, lead_id: n.lead_id }));
  const counts = { all: list.length, unread: list.filter((n) => !n.read).length };
  ['action', 'approvals', 'reminders', 'updates'].forEach((k) => { counts[k] = list.filter((n) => n.kind === k).length; });
  const tab = N_TABS[q.tab] ? q.tab : 'all';
  const shown = list.filter((n) => (tab === 'all' ? true : tab === 'unread' ? !n.read : n.kind === tab) && (!q.search || low(`${n.title} ${n.message}`).includes(low(q.search))));
  return { tab, tabs: N_TABS, counts, ...page(shown, q, 20) };
}
function markRead(u, body = {}) {
  guard(u); const now = Date.now();
  const r = body.all ? db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now, u.id)
    : db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').run(now, Number(body.id), u.id);
  return { ok: true, changed: r.changes };
}

/* ------------------------------------------------------------------ extra reports (brief §25) */
// The reports finance-panel.js does not already give. Same rights: view_reports to see, export_data to download.
const REPORTS2 = {
  payment_verification: 'Payment verification report', payment_milestones: 'Payment milestone report', customer_statement: 'Customer statement',
  production_clearance: 'Production clearance report', dispatch_clearance: 'Dispatch clearance report', commercial_holds: 'Commercial hold report',
  supplier_statement: 'Supplier statement', supplier_advances: 'Supplier advance report', employee_advances: 'Employee advance report', employee_reimbursements: 'Employee reimbursement report',
};
const ist = (ms) => (ms ? new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10) : '');
function report2(u, q = {}) {
  guard(u); FIN().assertRight(u, 'view_reports');
  const kind = REPORTS2[q.kind] ? q.kind : 'payment_verification'; const nm = names();
  let columns = []; let rows = [];
  if (kind === 'payment_verification') {
    columns = ['Reported', 'Order', 'Customer', 'Amount', 'Method', 'Reference', 'Reported by', 'Status', 'Reviewed by', 'Reviewed', 'Note'];
    rows = db.prepare('SELECT r.*, l.company, l.name AS lead_name FROM payment_reports r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY r.reported_at DESC').all()
      .map((r) => [ist(r.reported_at), r.order_id, r.company || r.lead_name || '', r2(r.amount), r.payment_method || '', r.reference_number || '', nm.get(r.reported_by) || '', r.status, r.reviewed_by ? nm.get(r.reviewed_by) || '' : '', ist(r.reviewed_at), r.review_note || '']);
  } else if (kind === 'payment_milestones') {
    columns = ['Order', 'Customer', 'Instalment', 'Milestone', 'Due', 'Amount', 'Verified', 'Remaining', 'Status'];
    for (const o of orderRows(u)) for (const x of o.plan) rows.push([o.id, o.customer, x.label, x.milestone || '', ist(x.due), r2(x.amount), r2(x.paid), r2(x.remaining), x.status]);
  } else if (kind === 'customer_statement') {
    const want = low(q.customer);
    if (!want) return { kind, title: REPORTS2[kind], columns: ['Choose a customer'], rows: [], needs: 'customer', catalogue: REPORTS2, can_export: has(u, 'export_data') };
    columns = ['Date', 'Type', 'Reference', 'Debit (invoiced)', 'Credit (received / credited)', 'Balance'];
    const inv = FIN().invoices(u, { period: 'all' }).invoices.filter((i) => i.invoice_status === 'issued' && low(i.customer).includes(want));
    const ev = [];
    inv.forEach((i) => { ev.push([num(i.invoice_date), 'Invoice', i.invoice_no, r2(i.total), 0]); if (i.credited) ev.push([num(i.invoice_date) + 1, 'Credit note', i.invoice_no, 0, r2(i.credited)]); });
    const orders = [...new Set(inv.map((i) => i.order_id))];
    orders.forEach((oid) => db.prepare('SELECT * FROM order_payments WHERE order_id = ?').all(oid).forEach((p) => ev.push([num(p.payment_date) || p.created_at, 'Payment (verified)', `${oid} ${p.reference_number || ''}`.trim(), 0, r2(String(p.amount).replace(/[^0-9.]/g, ''))])));
    let bal = 0; rows = ev.sort((a, b) => a[0] - b[0]).map((e) => { bal = r2(bal + e[3] - e[4]); return [ist(e[0]), e[1], e[2], e[3] || '', e[4] || '', bal]; });
  } else if (kind === 'production_clearance' || kind === 'dispatch_clearance') {
    const k = kind === 'production_clearance' ? 'production' : 'dispatch';
    columns = ['Order', 'Customer', 'Machine', 'Order value', 'Verified', 'Balance', 'Required', 'Status', 'By', 'When', 'Note'];
    rows = orderRows(u).filter((o) => o[k].required || o[k].status !== 'pending').map((o) => [o.id, o.customer, o.item || '', o.order_value, o.verified, o.balance, o[k].required ? 'Yes' : 'No', o[k].status, o[k].by || '', ist(o[k].at), o[k].note || '']);
  } else if (kind === 'commercial_holds') {
    columns = ['When', 'Order', 'Action', 'By', 'Reason'];
    rows = db.prepare("SELECT a.*, u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_type = 'order' AND (a.action LIKE 'credit_hold_%' OR a.action IN ('order_dispatch_clearance_hold', 'order_dispatch_clearance_withdraw', 'dispatch_clearance_reevaluated', 'financial_exception_after_dispatch')) ORDER BY a.created_at DESC").all()
      .map((a) => { let d = {}; try { d = JSON.parse(a.details || '{}'); } catch (_) { d = {}; } return [ist(a.created_at), a.entity_id, a.action.replace(/_/g, ' '), a.actor || '', d.reason || d.note || '']; });
  } else if (kind === 'supplier_statement') {
    if (!(has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments') || isSA(u))) fail(403, 'Supplier reports need a supplier payments right', 'FIN_RIGHT_MISSING');
    const vid = String(q.vendor_id || ''); const vname = low(q.vendor);
    const v = db.prepare('SELECT id, name FROM vendors').all().find((x) => (vid && String(x.id) === vid) || (vname && low(x.name).includes(vname)));
    if (!v) return { kind, title: REPORTS2[kind], columns: ['Choose a supplier'], rows: [], needs: 'vendor', catalogue: REPORTS2, can_export: has(u, 'export_data') };
    columns = ['Date', 'Type', 'Reference', 'Invoice amount', 'Paid / adjusted', 'Balance'];
    const ev = [];
    db.prepare("SELECT * FROM supplier_bills WHERE vendor_id = ? AND COALESCE(verify_status, '') != 'rejected'").all(v.id).forEach((b) => {
      ev.push([num(b.bill_date) || b.created_at, 'Supplier invoice', b.bill_no, r2(b.total), 0]);
      db.prepare('SELECT * FROM supplier_payments WHERE bill_id = ?').all(b.id).forEach((p) => ev.push([p.paid_on, p.reference.startsWith('ADV-ADJ') ? 'Advance adjusted' : 'Payment', `${b.bill_no} ${p.reference}`, 0, r2(p.amount)]));
    });
    let bal = 0; rows = ev.sort((a, b) => a[0] - b[0]).map((e) => { bal = r2(bal + e[3] - e[4]); return [ist(e[0]), e[1], e[2], e[3] || '', e[4] || '', bal]; });
  } else if (kind === 'supplier_advances') {
    if (!(has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments') || has(u, 'execute_payments'))) fail(403, 'Supplier reports need a supplier payments right', 'FIN_RIGHT_MISSING');
    columns = ['Advance', 'Supplier', 'PO', 'Amount', 'Status', 'Requested by', 'Approved by', 'Paid', 'Reference', 'Adjusted', 'Balance'];
    rows = supplierAdvanceRows().map((a) => [a.no, a.vendor, a.po_id || '', a.amount, a.status, a.requested_by || '', a.decided_by || '', ist(a.paid_at), a.reference || '', a.adjusted, a.balance]);
  } else if (kind === 'employee_advances') {
    if (!has(u, 'manage_expenses')) fail(403, 'Employee reports need the expenses right', 'FIN_RIGHT_MISSING');
    columns = ['Advance', 'Employee', 'Paid on', 'Amount', 'Claims adjusted', 'Returned / paid', 'Balance', 'Status'];
    rows = employeeAdvanceRows(u).map((a) => [a.no, a.employee || '', a.paid_on || '', a.amount, a.claims_adjusted, a.returned_or_paid, a.balance, a.status.replace(/_/g, ' ')]);
  } else if (kind === 'employee_reimbursements') {
    if (!has(u, 'manage_expenses')) fail(403, 'Employee reports need the expenses right', 'FIN_RIGHT_MISSING');
    columns = ['Claim', 'Employee', 'Date', 'Category', 'Amount', 'Status', 'Accounts verified', 'Payment', 'Paid on', 'Reference'];
    rows = db.prepare('SELECT * FROM field_expenses ORDER BY created_at DESC').all().map((e) => [e.id, nm.get(e.user_id) || '', e.visit_date || '', e.category || '', r2(e.amount), e.status || '', e.fin_verified_at ? 'Yes' : 'No', e.payment_status || '', ist(e.paid_at), e.payment_ref || '']);
  }
  return { kind, title: REPORTS2[kind], columns, rows, catalogue: REPORTS2, can_export: has(u, 'export_data') };
}
function report2Csv(u, q = {}) {
  if (!has(u, 'export_data')) fail(403, 'Exporting needs the Export financial data right', 'FIN_RIGHT_MISSING');
  const r = report2(u, q); const cell = (v) => { const t = String(v == null ? '' : v); const f = typeof v !== 'number' && /^[=+\-@]/.test(t); return f || /[",\r\n]/.test(t) ? `"${(f ? `'${t}` : t).replace(/"/g, '""')}"` : t; };
  audit(u, 'finance_report_exported', 'finance_report', r.kind, { rows: r.rows.length });
  return { filename: `finance-${r.kind}-${ist(Date.now())}.csv`, csv: [r.columns, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n') };
}

/* ------------------------------------------------------------------ Super Admin overview (Control Centre 2.14) */
function adminOverview(u) {
  ensure(); if (!isSA(u)) fail(403, 'Only the Super Admin sees the Accounts configuration');
  const cl = clearances(u, {});
  const one = (sql) => { try { return db.prepare(sql).get().n; } catch (_) { return 0; } };
  let gate = null; try { const g = require('./production-advance-gate'); gate = g.isEnabled(); } catch (_) { gate = null; }
  let rules = null; try { rules = require('./payment-rules').getRules(); } catch (_) { rules = null; }
  let banks = []; try { banks = FIN().bankAccounts(u).map((b) => ({ id: b.id, bank: b.bank_name, label: b.label, account: b.masked ? b.account_no : `••••${String(b.account_no || '').slice(-4)}`, active: b.status === 'active' })); } catch (_) { banks = []; }
  return {
    counts: { verify: one("SELECT COUNT(*) AS n FROM payment_reports WHERE status = 'pending'"), production: cl.counts.production, dispatch: cl.counts.dispatch, holds: cl.counts.holds,
      supplier_bills: one("SELECT COUNT(*) AS n FROM supplier_bills WHERE COALESCE(verify_status,'pending') IN ('pending','mismatch','clarification','matched')"),
      supplier_advances: one("SELECT COUNT(*) AS n FROM fin_supplier_advances WHERE status = 'requested'") },
    rules: { production_clearance_required: REL().isEnabled(), dispatch_clearance_required: REL().dispatchClearanceRequired(), verified_advance_gate: gate, payment_rules: rules },
    bank_accounts: banks,
  };
}

module.exports = { REPORTS2, report2, report2Csv, ensure, clearances, clarify, requestException, exceptions, decideException, paymentHistory, ageing, advances, requestSupplierAdvance, decideSupplierAdvance, paySupplierAdvance, adjustSupplierAdvance, dashboard, notifications, markRead, adminOverview, BUCKETS, CL_TABS };
