const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { visibleLeadsFilter, MANAGEMENT_TIERS } = require('./leads');
const { notifyPaymentRecorded, notifyOrderEvent } = require('./notifications');
const { audit } = require('./audit-log');
const { requireFinanceRight } = require('../middleware/finance-right');

const router = express.Router();
router.use(requireAuth);
// Super Admin audit G1 (doc 4, 9): "Accounts and payments" follows the editable permission matrix. View rights gate every
// route here, so removing "V" for a role in Setup takes effect without code changes. Every role these routes
// already allowed holds "V" by default; writes keep their own, more specific rules.
router.use(requireModulePermission('accounts_payments', 'V'));

// Accounts/Finance panel. Deliberately narrow: reuses the existing order/lead visibility model
// (visibleLeadsFilter) rather than a parallel one, and touches nothing about Sales assignment,
// technical/production approval, or user management — this router only ever reads
// orders/leads and writes to the additive order_payments ledger.
const ACCOUNTS_TIERS = ['accounts', ...MANAGEMENT_TIERS]; // accounts + state_head/branch_head/sales_manager/super_admin

// Same free-text-amount parsing convention already used by reports.js/state-panel.js.
function parseAmount(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return value;
  }
  const str = String(value).trim();
  if (str.startsWith('-') || str.includes('-')) return 0;
  const cleaned = str.replace(/[^0-9.]/g, '');
  return cleaned ? parseFloat(cleaned) || 0 : 0;
}

// Reusing the existing pending_payment reminder's own first rung (7 days) as the Accounts "Overdue" threshold.
const PAYMENT_OVERDUE_DAYS = 7;

// Resolves the order's total from the existing source of truth (orders.amount, or fallback to quotations.amount if quote_id is linked).
// Never assumes order_amount is a separate database column or invents a second amount field.
function resolveOrderAmount(order) {
  if (!order) return 0;
  let val = order.amount !== undefined && order.amount !== null ? order.amount : order.order_amount;
  let parsed = parseAmount(val);
  if (parsed > 0) return parsed;
  if (order.quote_id) {
    const q = db.prepare('SELECT amount FROM quotations WHERE id = ?').get(order.quote_id);
    if (q && q.amount) {
      parsed = parseAmount(q.amount);
      if (parsed > 0) return parsed;
    }
  }
  return 0;
}

function paymentsFor(orderId) {
  return db.prepare(`
    SELECT p.*, u.name as recorded_by_name
    FROM order_payments p
    LEFT JOIN users u ON u.id = p.recorded_by
    WHERE p.order_id = ?
    ORDER BY p.created_at ASC
  `).all(orderId);
}

function totalPaid(orderId) {
  return db.prepare('SELECT amount FROM order_payments WHERE order_id = ?').all(orderId)
    .reduce((sum, p) => sum + parseAmount(p.amount), 0);
}

function overdueFields(o, status, balance) {
  try {
    if (status === 'paid') return { overdue: false, overdue_reason: null, overdue_days: 0, overdue_amount: 0, no_payment_dates: false, next_due_at: null };
    const plan = require('../services/collections').getPlan(o);
    const r = require('../services/payment-rules').overdueOf(o, plan, balance);
    return { overdue: r.overdue, overdue_reason: r.reason, overdue_days: r.days_late, overdue_amount: r.amount, no_payment_dates: r.no_dates, next_due_at: r.due };
  } catch (_) {
    const days = o.order_date ? Math.floor((Date.now() - o.order_date) / 86400000) : 0;
    return { overdue: status !== 'paid' && days >= PAYMENT_OVERDUE_DAYS, overdue_reason: null, overdue_days: 0, overdue_amount: 0, no_payment_dates: false, next_due_at: null };
  }
}

function orderPaymentSummary(o) {
  const amount = resolveOrderAmount(o);
  const paid = Math.round(totalPaid(o.id) * 100) / 100;
  // D2 / P13c (decided by project management, review owner Accounts): balance and paid status come
  // from the one shared calculation (GST-inclusive payable; fully paid at balance <= 1 rupee).
  const state = require('../services/order-balance').paymentState(o, paid);
  const balance = state.balance;
  const daysSinceOrder = o.order_date ? Math.floor((Date.now() - o.order_date) / 86400000) : 0;
  const status = state.status;
  const statusLabel = status === 'paid' ? 'fully paid' : (status === 'partial' ? 'partially paid' : 'unpaid');
  return {
    order_amount: amount,
    amount: amount,
    payable_incl_gst: state.payable,
    gst_basis: state.gst_basis,
    total_paid: paid,
    balance,
    status,
    status_label: statusLabel,
    is_fully_paid: status === 'paid',
    is_partially_paid: status === 'partial',
    is_unpaid: status === 'pending',
    // 24 Nov 2026: one overdue rule for every screen (services/payment-rules.js): instalment dates, else the order's
    // due date, else the Super Admin's "overdue after N days" (default 7, the old fixed rule).
    ...overdueFields(o, status, balance),
    days_since_order: daysSinceOrder,
    payment_terms: o.payment_terms || null,
    payment_due_date: o.payment_due_date || null,
  };
}

// Keeps orders.payment_status synchronized with the ledger, audits status changes, and notifies lead owner on full payment.
function recomputeOrderPaymentStatus(orderId, actorId) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!o) return;
  const summary = orderPaymentSummary(o);
  const newStatus = summary.status === 'paid' ? 'paid' : (summary.status === 'partial' ? 'partial' : 'pending');
  if (o.payment_status !== newStatus) {
    db.prepare('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?').run(newStatus, Date.now(), orderId);
    audit(actorId || 1, 'order_payment_status_changed', 'order', orderId, {
      previous_status: o.payment_status,
      new_status: newStatus,
      total_paid: summary.total_paid,
      balance: summary.balance,
    });
    if (newStatus === 'paid') {
      const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(o.lead_id);
      if (lead && lead.owner_id) {
        notifyOrderEvent(o, 'fully_paid', lead.owner_id);
      }
    }
  }
  // D1 (13 Dec 2026): every verified-payment path re-checks the Sales Engineer hand-over (written and notified once).
  try { require('../services/payment-plan-auto').evaluateHandover(orderId, actorId ? { id: actorId } : null); } catch (_) { /* never blocks the payment */ }
}

// Scoping rule governed entirely by the caller's own access_scope via visibleLeadsFilter.
function orderVisibleForAccounts(order, user) {
  if (user.role === 'admin') return true;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  return !!(lead && visibleLeadsFilter([lead], user).length > 0);
}

// GET /api/accounts/orders — list orders visible to caller, enriched with payment summary.
router.get('/orders', requireTier(...ACCOUNTS_TIERS), (req, res) => {
  let orders = db.prepare(`SELECT o.*, l.name as lead_name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id ORDER BY o.order_date DESC`).all();
  if (req.user.role !== 'admin') {
    const visibleLeadIds = new Set(visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), req.user).map((l) => l.id));
    orders = orders.filter((o) => visibleLeadIds.has(o.lead_id));
  }
  res.json(orders.map((o) => ({ ...o, payment: orderPaymentSummary(o) })));
});

// GET /api/accounts/orders/:id/payments — immutable payment ledger history for an order.
router.get('/orders/:id/payments', requireTier(...ACCOUNTS_TIERS), requireFinanceRight('view_invoices', { accountsOnly: true }), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderVisibleForAccounts(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  res.json(paymentsFor(o.id));
});

// PATCH /api/accounts/orders/:id/payment-terms — set payment terms and due date on an order.
router.patch('/orders/:id/payment-terms', requireTier(...ACCOUNTS_TIERS), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderVisibleForAccounts(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const { payment_terms, payment_due_date } = req.body || {};
  let dueDate = null;
  if (payment_due_date) {
    dueDate = new Date(payment_due_date).getTime();
    if (!Number.isFinite(dueDate)) return res.status(400).json({ error: 'payment_due_date must be a valid date' });
  }

  const terms = payment_terms !== undefined ? (payment_terms ? String(payment_terms).trim() : null) : o.payment_terms;
  const now = Date.now();
  db.prepare('UPDATE orders SET payment_terms = ?, payment_due_date = ?, updated_at = ? WHERE id = ?')
    .run(terms, dueDate !== null ? dueDate : o.payment_due_date, now, o.id);

  audit(req.user.id, 'order_payment_terms_updated', 'order', o.id, {
    payment_terms: terms,
    payment_due_date: dueDate !== null ? dueDate : o.payment_due_date,
  });

  const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  res.json({ ...updatedOrder, payment: orderPaymentSummary(updatedOrder) });
});

// POST /api/accounts/orders/:id/payments — record a payment (advance | balance | full).
router.post('/orders/:id/payments', requireTier(...ACCOUNTS_TIERS), requireFinanceRight('record_receipts', { accountsOnly: true }), (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderVisibleForAccounts(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const { type, notes, payment_method, reference_number, payment_date, idempotency_key } = req.body || {};
  if (!['advance', 'balance', 'full'].includes(type)) {
    return res.status(400).json({ error: 'type must be one of: advance, balance, full' });
  }
  const rawAmt = req.body && req.body.amount;
  if (rawAmt === undefined || rawAmt === null || rawAmt === '') {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  if (typeof rawAmt === 'number' && rawAmt <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  if (typeof rawAmt === 'string' && (rawAmt.trim().startsWith('-') || rawAmt.includes('-'))) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  const amt = parseAmount(rawAmt);
  if (!(amt > 0)) return res.status(400).json({ error: 'amount must be a positive number' });

  // D-A (decided by project management; reversible): only the Accounts role writes straight into
  // the ledger. Anyone else (Super Admin, management) records into the existing two-person check:
  // a pending report that a DIFFERENT person verifies (services/collections.js reviewReport).
  const recordsDirectly = req.user.tier === 'accounts' || req.user.role === 'accounts';
  const collections = require('../services/collections');
  if (!recordsDirectly) {
    const dup = collections.findReportedDuplicate(o.id, { idempotency_key, reference_number: reference_number && reference_number.trim(), amount: amt });
    if (dup) {
      const curOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
      return res.status(200).json({ id: dup.payment_id || null, report_id: dup.id, already_recorded: true, pending_verification: dup.status === 'pending', ...orderPaymentSummary(curOrder) });
    }
  }

  // Idempotency: check if already recorded via idempotency_key or duplicate reference_number + amount
  if (idempotency_key) {
    const existing = db.prepare('SELECT * FROM order_payments WHERE order_id = ? AND idempotency_key = ?').get(o.id, idempotency_key);
    if (existing) {
      const curOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
      return res.status(200).json({ id: existing.id, already_recorded: true, ...orderPaymentSummary(curOrder) });
    }
  }
  if (reference_number && reference_number.trim()) {
    const existingRef = db.prepare('SELECT * FROM order_payments WHERE order_id = ? AND reference_number = ? AND amount = ?').get(o.id, reference_number.trim(), String(amt));
    if (existingRef) {
      const curOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
      return res.status(200).json({ id: existingRef.id, already_recorded: true, ...orderPaymentSummary(curOrder) });
    }
  }

  // P13c payment cap: payments may reach the GST-inclusive payable (services/order-balance.js), not more.
  const { orderPayable, exceedsPayable } = require('../services/order-balance');
  const orderPayableAmount = orderPayable(o);
  const alreadyPaid = totalPaid(o.id);
  // A pending entry counts against the cap too, so two people cannot both record the last instalment.
  const awaitingCheck = recordsDirectly ? 0
    : Number(db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(o.id).s) || 0;
  if (exceedsPayable(o, alreadyPaid + awaitingCheck, amt)) {
    return res.status(400).json({
      error: `This payment would exceed the order value (already recorded ₹${alreadyPaid.toLocaleString('en-IN')} of ₹${orderPayableAmount.toLocaleString('en-IN')} incl. GST)`,
    });
  }

  const parsedPaymentDate = payment_date ? new Date(payment_date).getTime() : Date.now();
  const validPaymentDate = Number.isFinite(parsedPaymentDate) ? parsedPaymentDate : Date.now();

  if (!recordsDirectly) {
    const reportId = collections.reportAccountsRoutePayment(o, {
      amount: amt, type, payment_method, reference_number: reference_number ? reference_number.trim() : null,
      payment_date: validPaymentDate, notes, idempotency_key,
    }, req.user);
    const curOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    return res.status(202).json({
      id: null, report_id: reportId, already_recorded: false, pending_verification: true,
      message: 'Recorded for verification: the balance changes once a different person (Accounts) verifies it.',
      ...orderPaymentSummary(curOrder),
    });
  }

  const info = db.prepare(`INSERT INTO order_payments
    (order_id, amount, type, payment_method, reference_number, payment_date, idempotency_key, notes, recorded_by, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    o.id, String(amt), type, payment_method || null, reference_number ? reference_number.trim() : null,
    validPaymentDate, idempotency_key || null, notes || null, req.user.id, Date.now()
  );

  recomputeOrderPaymentStatus(o.id, req.user.id);
  audit(req.user.id, 'payment_recorded', 'order', o.id, {
    amount: amt,
    type,
    payment_method: payment_method || null,
    reference_number: reference_number || null,
    payment_id: info.lastInsertRowid,
  });

  const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(o.lead_id);
  if (lead && lead.owner_id) notifyPaymentRecorded(o, amt, type, lead.owner_id, info.lastInsertRowid);
  // 1 Dec 2026: the first verified payment sends the order confirmation (services/order-confirmation.js).
  try { require('../services/order-confirmation').afterPaymentVerified(o.id, req.user); } catch (_) { /* never blocks the payment */ }

  const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  res.status(201).json({ id: info.lastInsertRowid, already_recorded: false, ...orderPaymentSummary(updatedOrder) });
});

// Immutable ledger protection: editing or deleting recorded payments is strictly prohibited.
router.all(['/orders/:id/payments/:paymentId', '/payments/:paymentId'], (req, res) => {
  res.status(405).json({ error: 'Payment records are immutable and cannot be modified or deleted' });
});

// GET /api/accounts/overview — dashboard KPIs for the Accounts/Finance panel.
router.get('/overview', requireTier(...ACCOUNTS_TIERS), (req, res) => {
  let orders = db.prepare('SELECT * FROM orders').all();
  if (req.user.role !== 'admin') {
    const visibleLeadIds = new Set(visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), req.user).map((l) => l.id));
    orders = orders.filter((o) => visibleLeadIds.has(o.lead_id));
  }
  const summaries = orders.map(orderPaymentSummary);
  const orderValue = summaries.reduce((s, x) => s + x.order_amount, 0);
  const balancePending = summaries.reduce((s, x) => s + x.balance, 0);
  const overdueRows = summaries.filter((x) => x.overdue);

  res.json({
    order_value: orderValue,
    advance_pending: summaries.filter((x) => x.status === 'pending').reduce((s, x) => s + x.order_amount, 0),
    advance_received: summaries.reduce((s, x) => s + x.total_paid, 0),
    balance_pending: balancePending,
    fully_paid_count: summaries.filter((x) => x.status === 'paid').length,
    overdue_count: overdueRows.length,
    overdue_amount: overdueRows.reduce((s, x) => s + x.balance, 0),
    outstanding_amount: balancePending,
    // Count only (not money): orders whose amount has no GST breakdown, taken as recorded.
    gst_basis_unknown_count: summaries.filter((x) => x.gst_basis === 'as_recorded').length,
  });
});

module.exports = router;
module.exports.ACCOUNTS_TIERS = ACCOUNTS_TIERS;
module.exports.orderPaymentSummary = orderPaymentSummary;
module.exports.recomputeOrderPaymentStatus = recomputeOrderPaymentStatus;
module.exports.resolveOrderAmount = resolveOrderAmount;
