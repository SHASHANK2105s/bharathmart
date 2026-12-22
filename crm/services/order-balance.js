/**
 * D2 (proposed decision 16 Oct 2026, provisional until Accounts confirms):
 *   balance_due = total payable INCLUDING GST - payments received.
 * The one shared calculation for every place that shows a balance due.
 *
 * Total payable, so GST is counted exactly once:
 *   1. orders.total_amount when set. Every order created from a quotation (POST /quotations/:id/win)
 *      stores the engine's net + GST here, for both kinds of quotation:
 *        - price-line quotation: `amount` already holds the GST-inclusive total; total_amount = the same;
 *        - amount-only quotation: `amount` holds the typed pre-GST figure; total_amount = amount + GST.
 *      So total_amount is GST-inclusive in both cases and GST is never added on top of it.
 *   2. otherwise net_amount + GST (stored gst_amount, else net x gst_pct, default 18%).
 *   3. otherwise (legacy/manual rows with no commercial breakdown) the order's stored amount as
 *      recorded: there is no record of whether it included GST, so nothing is added.
 *   4. otherwise the linked quotation: its total_amount, else its recorded amount (as recorded).
 */

const db = require('../db');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const parseAmount = (v) => (v === undefined || v === null ? 0 : (parseFloat(String(v).replace(/[^0-9.]/g, '')) || 0));

function orderPayable(order) {
  if (!order) return 0;
  const total = Number(order.total_amount);
  if (total > 0) return round2(total);
  const net = Number(order.net_amount);
  if (net > 0) {
    const gst = Number(order.gst_amount) > 0
      ? Number(order.gst_amount)
      : net * ((order.gst_pct !== undefined && order.gst_pct !== null ? Number(order.gst_pct) : 18) / 100);
    return round2(net + gst);
  }
  const stored = parseAmount(order.amount);
  if (stored > 0) return round2(stored);
  if (order.quote_id) {
    const q = db.prepare('SELECT total_amount, amount FROM quotations WHERE id = ?').get(order.quote_id);
    if (q && Number(q.total_amount) > 0) return round2(q.total_amount);
    // Legacy quotation with only a recorded amount: taken as recorded, like the order's own amount.
    if (q && parseAmount(q.amount) > 0) return round2(parseAmount(q.amount));
  }
  return 0;
}

function paymentsReceived(orderId) {
  return round2(db.prepare('SELECT amount FROM order_payments WHERE order_id = ?').all(orderId)
    .reduce((sum, p) => sum + parseAmount(p.amount), 0));
}

/**
 * Which rule produced the payable: 'gst_inclusive' (engine total, net + GST, or the quotation's
 * total) or 'as_recorded' (legacy order/quotation amount with no GST breakdown: "GST basis
 * unknown", nothing added). 'none' when no amount exists anywhere.
 */
function orderPayableBasis(order) {
  if (!order) return 'none';
  if (Number(order.total_amount) > 0 || Number(order.net_amount) > 0) return 'gst_inclusive';
  if (parseAmount(order.amount) > 0) return 'as_recorded';
  if (order.quote_id) {
    const q = db.prepare('SELECT total_amount, amount FROM quotations WHERE id = ?').get(order.quote_id);
    if (q && Number(q.total_amount) > 0) return 'gst_inclusive';
    if (q && parseAmount(q.amount) > 0) return 'as_recorded';
  }
  return 'none';
}

// P13c (decided by project management, review owner Accounts): an order is fully paid when the
// remaining balance is at most 1 rupee (rounding tolerance); that residual is shown as 0.
const SETTLED_TOLERANCE_RUPEES = 1;

/**
 * One order's payment position: payable (GST-inclusive per the rules above), paid, balance and
 * status - 'paid' (fully paid: balance <= 1 rupee), 'partial' (something paid, balance left) or
 * 'pending' (unpaid). The only place that decides paid status.
 */
function paymentState(order, paid) {
  const payable = orderPayable(order);
  const received = paid === undefined ? paymentsReceived(order.id) : round2(paid);
  let balance = Math.max(0, round2(payable - received));
  const settled = payable > 0 && balance <= SETTLED_TOLERANCE_RUPEES;
  if (settled) balance = 0;
  const status = settled ? 'paid' : (received > 0 ? 'partial' : 'pending');
  return { payable, paid: received, balance, status, gst_basis: orderPayableBasis(order) };
}

/** balance due for one order; `paid` may be passed when the caller already summed the payments. */
function balanceDue(order, paid) {
  return paymentState(order, paid).balance;
}

/** Payment cap: true when recording `amount` would take payments above the GST-inclusive payable. */
function exceedsPayable(order, alreadyPaid, amount) {
  const payable = orderPayable(order);
  return payable > 0 && round2(alreadyPaid) + round2(amount) > payable + 0.01;
}

module.exports = { orderPayable, orderPayableBasis, paymentsReceived, paymentState, balanceDue, exceedsPayable, SETTLED_TOLERANCE_RUPEES };
