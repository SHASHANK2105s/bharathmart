'use strict';

/**
 * Accounts panel (spec 2.14, 24 Oct 2026). Read model over the existing order / payment data plus a new credit-hold
 * flag. Every money figure comes from routes/accounts.js orderPaymentSummary (the one shared balance calculation, GST
 * basis included); payments awaiting a check come from services/collections.js verificationQueue. Nothing is invented:
 * an order with no amount shows as "Amount not recorded". No purchase cost or margin is used or shown.
 *
 * Credit hold = a flag Accounts raises (with a required reason) to tell managers about a payment problem. It does not
 * block dispatch or any other step (owner decision: no automatic order changes); it is audited and notified.
 */

const db = require('../db');

const DAY = 86400000;
const PANEL_TIERS = ['accounts', 'super_admin'];
const HOLD_TIERS = ['accounts', 'super_admin'];
const QUEUES = ['verify', 'clear', 'overdue', 'nodates', 'outstanding', 'hold', 'paid', 'all'];
const PER_PAGE = [10, 25, 50];
const AGE_BUCKETS = [[0, 30, '0-30 days'], [31, 60, '31-60 days'], [61, 90, '61-90 days'], [91, Infinity, 'Over 90 days']];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round = (v) => Math.round(num(v) * 100) / 100;
const mayUse = (user) => !!user && (PANEL_TIERS.includes(user.tier) || user.role === 'admin');
const mayHold = (user) => !!user && (HOLD_TIERS.includes(user.tier) || user.role === 'admin');

function visible(order, user) { return require('../routes/orders').visibleOrder(order, user); }

function rowsFor(user) {
  const { orderPaymentSummary } = require('../routes/accounts');
  try { require('./order-release').ensureColumns(); } catch (_) { /* columns added on first use */ }
  const advGate = require('./production-advance-gate');
  const orders = db.prepare(`SELECT o.*, l.name AS lead_name, l.company AS lead_company, l.state AS lead_state, l.owner_id AS lead_owner_id
    FROM orders o LEFT JOIN leads l ON l.id = o.lead_id ORDER BY o.order_date DESC`).all().filter((o) => visible(o, user));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  return orders.map((o) => {
    const p = orderPaymentSummary(o);
    return {
      id: o.id, lead_id: o.lead_id, customer: o.lead_company || o.lead_name || o.lead_id || '—', item: o.item || null,
      order_date: num(o.order_date) || null, stage: o.stage || null, state: o.lead_state || null,
      owner: o.lead_owner_id ? (names.get(o.lead_owner_id) || 'Unknown user') : 'Unassigned',
      amount: round(p.payable_incl_gst || p.order_amount), amount_recorded: p.order_amount > 0, gst_basis: p.gst_basis,
      paid: round(p.total_paid), balance: round(p.balance), status: p.status, status_label: p.status_label,
      overdue: Boolean(p.overdue), overdue_reason: p.overdue_reason || null, overdue_days: num(p.overdue_days), overdue_amount: round(p.overdue_amount),
      no_payment_dates: Boolean(p.no_payment_dates), next_due_at: num(p.next_due_at) || null, days: p.days_since_order, payment_terms: p.payment_terms, payment_due_date: p.payment_due_date,
      credit_hold: Number(o.credit_hold) === 1, credit_hold_reason: o.credit_hold_reason || null,
      credit_hold_by: o.credit_hold_by ? (names.get(o.credit_hold_by) || 'Unknown user') : null, credit_hold_at: num(o.credit_hold_at) || null,
      // 5 Dec 2026 (owner): Accounts' financial clearance before production (services/order-release.js).
      clearance_required: Number(o.finance_gate) === 1, cleared: o.financial_clearance_status === 'cleared',
      to_clear: Number(o.finance_gate) === 1 && o.financial_clearance_status !== 'cleared' && (o.stage || 'Order Received') === 'Order Received' && !['cancelled', 'rejected'].includes(String(o.confirmation_status || '')),
      advance_met: (() => { try { const g = advGate.gateStatus(o); return !g.required || g.satisfied; } catch (_) { return true; } })(),
    };
  });
}

function buildAccountsPanel(user, q = {}) {
  if (!mayUse(user)) fail(403, 'The Accounts panel is for the Accounts team');
  const rows = rowsFor(user);
  let verify = [];
  try { verify = require('./collections').verificationQueue((r) => { const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id); return o && visible(o, user) && r.reported_by !== user.id; }); } catch (_) { verify = []; }
  const open = rows.filter((r) => r.status !== 'paid');
  const outstanding = open.filter((r) => r.balance > 0);
  const overdue = outstanding.filter((r) => r.overdue);
  const ageing = AGE_BUCKETS.map(([lo, hi, label]) => {
    const inB = outstanding.filter((r) => r.days >= lo && r.days <= hi);
    return { label, count: inB.length, amount: round(inB.reduce((s, r) => s + r.balance, 0)) };
  });
  const kpis = {
    order_value: round(rows.reduce((s, r) => s + r.amount, 0)), received: round(rows.reduce((s, r) => s + r.paid, 0)),
    outstanding: round(outstanding.reduce((s, r) => s + r.balance, 0)), outstanding_count: outstanding.length,
    overdue: round(overdue.reduce((s, r) => s + r.balance, 0)), overdue_count: overdue.length,
    to_verify: verify.length, to_verify_amount: round(verify.reduce((s, r) => s + num(r.amount), 0)),
    to_clear: rows.filter((r) => r.to_clear).length, to_clear_ready: rows.filter((r) => r.to_clear && r.advance_met && !r.credit_hold).length,
    on_hold: rows.filter((r) => r.credit_hold).length, amount_not_recorded: rows.filter((r) => !r.amount_recorded).length,
    // 24 Nov 2026: money due with no instalment dates and no due date - nobody is reminded until dates are set.
    nodates: round(outstanding.filter((r) => r.no_payment_dates).reduce((s, r) => s + r.balance, 0)), nodates_count: outstanding.filter((r) => r.no_payment_dates).length,
  };
  const queues = {
    verify: verify.map((r) => ({ report_id: r.id, order_id: r.order_id, customer: r.lead_company || r.lead_name || r.lead_id, amount: round(r.amount), method: r.payment_method || null, reference: r.reference_number || null, paid_on: r.payment_date || null, reported_by: r.reported_by_name || null, reported_at: num(r.reported_at) || null, has_proof: Boolean(r.has_proof) })),
    overdue: overdue.sort((a, b) => b.overdue_days - a.overdue_days || b.balance - a.balance), nodates: outstanding.filter((r) => r.no_payment_dates).sort((a, b) => b.balance - a.balance), outstanding: outstanding.sort((a, b) => b.balance - a.balance),
    clear: rows.filter((r) => r.to_clear).sort((a, b) => Number(b.advance_met) - Number(a.advance_met) || (a.order_date || 0) - (b.order_date || 0)),
    hold: rows.filter((r) => r.credit_hold).sort((a, b) => (b.credit_hold_at || 0) - (a.credit_hold_at || 0)),
    paid: rows.filter((r) => r.status === 'paid'), all: rows,
  };
  const queue = QUEUES.includes(q.queue) ? q.queue : 'verify';
  const s = String(q.search || '').trim().toLowerCase();
  let items = queues[queue].filter((r) => !s || [r.id, r.order_id, r.customer, r.item, r.owner, r.reference].filter(Boolean).join(' ').toLowerCase().includes(s));
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  const total = items.length;
  items = items.slice((page - 1) * perPage, page * perPage);
  return {
    kpis, ageing, counts: Object.fromEntries(QUEUES.map((k) => [k, queues[k].length])), queue, items, total, page, pages, per_page: perPage,
    can_hold: mayHold(user), overdue_rule_days: require('./payment-rules').getRules().overdue_after_days,
  };
}

function orderDetail(user, id) {
  if (!mayUse(user)) fail(403, 'The Accounts panel is for the Accounts team');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id || ''));
  if (!o || !visible(o, user)) fail(404, 'Order not found');
  const row = rowsFor(user).find((r) => r.id === o.id);
  const payments = db.prepare(`SELECT p.id, p.amount, p.type, p.payment_method AS method, p.reference_number AS reference, p.payment_date, p.created_at, p.notes, u.name AS recorded_by_name
    FROM order_payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE p.order_id = ? ORDER BY p.created_at ASC`).all(o.id);
  let holdHistory = [];
  try { holdHistory = db.prepare("SELECT a.action, a.details, a.created_at, u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_type = 'order' AND a.entity_id = ? AND a.action IN ('credit_hold_placed','credit_hold_released') ORDER BY a.created_at DESC LIMIT 20").all(o.id); } catch (_) { holdHistory = []; }
  return { order: row, payments: payments.map((p) => ({ ...p, amount: round(p.amount) })), hold_history: holdHistory.map((h) => { let d = {}; try { d = JSON.parse(h.details || '{}'); } catch (_) { d = {}; } return { action: h.action, reason: d.reason || null, actor: h.actor || null, at: h.created_at }; }), can_hold: mayHold(user) };
}

// Place or release a credit hold. A reason is always required; managers are notified; everything is audited.
function setCreditHold(user, id, body = {}) {
  if (!mayHold(user)) fail(403, 'Only Accounts can place or release a credit hold');
  const o = db.prepare('SELECT o.*, l.name AS lead_name, l.company AS lead_company, l.state AS lead_state, l.owner_id AS lead_owner_id FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(id || ''));
  if (!o || !visible(o, user)) fail(404, 'Order not found');
  const hold = body.hold === true || body.hold === 1 || body.hold === 'true';
  const reason = String(body.reason || '').trim();
  if (reason.length < 5) fail(400, 'Enter the reason (at least 5 characters)');
  if (reason.length > 500) fail(400, 'Keep the reason under 500 characters');
  if (hold === (Number(o.credit_hold) === 1)) fail(409, hold ? 'This order is already on credit hold' : 'This order is not on credit hold');
  const now = Date.now();
  if (hold) db.prepare('UPDATE orders SET credit_hold = 1, credit_hold_reason = ?, credit_hold_by = ?, credit_hold_at = ? WHERE id = ?').run(reason, user.id, now, o.id);
  else db.prepare('UPDATE orders SET credit_hold = 0, credit_hold_reason = NULL, credit_hold_by = NULL, credit_hold_at = NULL WHERE id = ?').run(o.id);
  require('../routes/audit-log').audit(user.id, hold ? 'credit_hold_placed' : 'credit_hold_released', 'order', o.id, { reason, previous_reason: o.credit_hold_reason || null });

  // 12 Dec 2026 (Accounts brief §15): a hold placed after dispatch clearance re-evaluates it. Not yet dispatched: the
  // dispatch clearance goes back to "hold" (Production cannot dispatch; Accounts clears again after the hold is released).
  // Already dispatched: nothing physical is reversed; a financial exception is recorded and the managers are told.
  let reevaluated = null;
  if (hold) {
    try {
      const cur = db.prepare('SELECT dispatch_clearance_status, dispatch_status FROM orders WHERE id = ?').get(o.id) || {};
      if (cur.dispatch_status === 'dispatched') {
        reevaluated = 'exception_after_dispatch';
        require('../routes/audit-log').audit(user.id, 'financial_exception_after_dispatch', 'order', o.id, { reason });
      } else if (cur.dispatch_clearance_status === 'cleared') {
        const r = db.prepare("UPDATE orders SET dispatch_clearance_status = 'hold', dispatch_cleared_by = ?, dispatch_cleared_at = ?, dispatch_clearance_note = ?, updated_at = ? WHERE id = ? AND dispatch_clearance_status = 'cleared'")
          .run(user.id, now, `Commercial hold placed after clearance: ${reason}`.slice(0, 500), now, o.id);
        if (r.changes) {
          reevaluated = 'dispatch_clearance_on_hold';
          require('../routes/audit-log').audit(user.id, 'dispatch_clearance_reevaluated', 'order', o.id, { from: 'cleared', to: 'hold', reason });
          try {
            const ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'production'").all().map((x) => x.id).filter((x) => Number(x) !== Number(user.id));
            require('./production-panel').notifyJob(ids, o, 'dispatch-clearance:hold', `Dispatch commercial hold: ${o.id}`, `Accounts placed a hold after clearance: ${reason}`);
          } catch (_) { /* never block the hold */ }
        }
      }
    } catch (_) { /* older DB without the clearance columns */ }
  }

  // Notify the enquiry owner and the managers responsible for this customer (one notification each).
  const recipients = new Set();
  if (o.lead_owner_id) recipients.add(Number(o.lead_owner_id));
  for (const u of db.prepare("SELECT id, tier, state FROM users WHERE is_active = 1 AND tier IN ('state_head','sales_head','sales_director','super_admin')").all()) {
    if (u.tier === 'state_head' && String(u.state || '').toLowerCase() !== String(o.lead_state || '').toLowerCase()) continue;
    recipients.add(Number(u.id));
  }
  recipients.delete(Number(user.id));
  const { insertNotification } = require('../routes/notifications');
  const customer = o.lead_company || o.lead_name || 'the customer';
  let notified = 0;
  for (const uid of recipients) {
    try {
      if (insertNotification('order_event', 0, {
        entity_id: `${o.id}:credit_hold:${hold ? 'on' : 'off'}:${uid}:${now}`, lead_id: o.lead_id, user_id: uid, due_at: null,
        title: hold ? (reevaluated === 'exception_after_dispatch' ? `Financial exception after dispatch: order ${o.id}` : `Credit hold on order ${o.id}`) : `Credit hold released on order ${o.id}`,
        message: `${customer}: ${reason}`,
      })) notified++;
    } catch (_) { /* never block the change */ }
  }
  return { id: o.id, credit_hold: hold, reason: hold ? reason : null, notified, reevaluated };
}

module.exports = { buildAccountsPanel, orderDetail, setCreditHold, PANEL_TIERS };
