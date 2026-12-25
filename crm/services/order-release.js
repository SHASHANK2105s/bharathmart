'use strict';

/**
 * Order release separation (5 Dec 2026, owner decision after Copilot round 2: "retain Accounts' authority, but clearly
 * separate payment verification from final order confirmation and production release").
 *
 * Four separate steps, each with its own matrix right (services/rbac-discount-engine.js) and its own audit action:
 *   1. Payment verification  - payment_verification A   - audit payment_report_verified   (services/collections.js)
 *   2. Financial clearance   - financial_clearance A    - audit order_financial_cleared / order_financial_clearance_withdrawn
 *   3. Commercial approval   - order_management A       - audit order_confirmed            (POST /api/orders/:id/confirm,
 *                              within the approver's financial_approval_limit, set by the Super Admin per user)
 *   4. Production release    - production_release A     - audit order_released_to_production (stage move
 *                              Order Received -> Production & Dispatch)
 *
 * Accounts holds 1 and 2 only. Financial clearance never confirms the order and never releases it.
 * Release needs every mandatory check: commercial approval, the Stage 6A technical approvals, the verified advance
 * (production-advance-gate) and the financial clearance.
 *
 * The clearance requirement is stamped on each NEW order (orders.finance_gate = 1 / 0) from the Super Admin setting
 * require_financial_clearance_before_production (default ON), the same pattern as advance_gate: orders that existed
 * before keep today's behaviour (finance_gate NULL = not required), so nothing in progress is blocked.
 */

const db = require('../db');

const SETTING_KEY = 'require_financial_clearance_before_production';
const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
let ready = false;

function ensureColumns() {
  if (ready) return;
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const add = (name, type) => { if (!cols.includes(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`); };
  add('finance_gate', 'INTEGER');
  add('financial_clearance_status', 'TEXT');
  add('financial_cleared_by', 'INTEGER');
  add('financial_cleared_at', 'INTEGER');
  add('financial_clearance_note', 'TEXT');
  add('released_to_production_by', 'INTEGER');
  add('released_to_production_at', 'INTEGER');
  // 12 Dec 2026 (Production brief §18/§27): a separate, optional clearance for DISPATCH. Accounts records it; Production
  // never verifies payment. Only enforced when the Super Admin turns on app setting require_dispatch_clearance.
  add('dispatch_clearance_status', 'TEXT');
  add('dispatch_cleared_by', 'INTEGER');
  add('dispatch_cleared_at', 'INTEGER');
  add('dispatch_clearance_note', 'TEXT');
  ready = true;
}

function isEnabled() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTING_KEY);
  if (!row) return true;
  try { return JSON.parse(row.value) !== false; } catch (_) { return true; }
}

/** Called once when an order is created from a won quotation. */
function stampNewOrder(orderId) {
  ensureColumns();
  db.prepare('UPDATE orders SET finance_gate = ? WHERE id = ?').run(isEnabled() ? 1 : 0, orderId);
}

function loadOrder(orderOrId) {
  ensureColumns();
  const id = typeof orderOrId === 'object' ? orderOrId.id : orderOrId;
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id || ''));
}

function nameOf(id) { if (!id) return null; const u = db.prepare('SELECT name FROM users WHERE id = ?').get(id); return u ? u.name : null; }

/** Customer PO checks are separate from Accounts' payment verification and management's order approval.
 * A recorded PO is incomplete until the minimum captured fields exist. Price differences need either a corrected
 * PO matching the accepted quotation or an explicit, scoped PO-issue decision to accept the customer's terms.
 */
function customerPoStatus(orderOrId) {
  const o = loadOrder(orderOrId);
  if (!o) return { required: false, ok: true, message: null };
  const hasPo = !!(o.customer_po_number || o.customer_po_file || o.customer_po_amount != null);
  if (!hasPo) return { required: false, ok: true, message: null };
  const missing = [];
  if (!String(o.customer_po_number || '').trim()) missing.push('customer PO number');
  if (!Number(o.customer_po_date)) missing.push('PO date');
  if (!String(o.customer_po_file || '').trim()) missing.push('PO document');
  if (!(Number(o.customer_po_amount) > 0)) missing.push('PO value');
  if (missing.length) return { required: true, ok: false, message: `Customer PO is incomplete: add ${missing.join(', ')}.`, missing };

  const quoteId = o.quote_id || o.quotation_id;
  const q = quoteId ? db.prepare('SELECT id, net_amount, total_amount FROM quotations WHERE id = ?').get(quoteId) : null;
  let mismatch = false;
  if (q) {
    const amount = Number(o.customer_po_amount);
    mismatch = ![Number(q.total_amount), Number(q.net_amount)].some((expected) => expected > 0 && Math.abs(amount - expected) <= 1);
  }
  let issue = null;
  try { issue = require('../routes/po-issues').releaseStatus(o.id); } catch (_) { /* legacy order without issue subsystem */ }
  if (issue && issue.open) return { required: true, ok: false, mismatch, issue_id: issue.id, message: `PO issue ${issue.id} is awaiting an authorised decision.` };
  if (mismatch && !(issue && issue.resolution === 'accept_po')) {
    return { required: true, ok: false, mismatch: true, issue_id: issue && issue.id || null,
      message: issue ? 'The customer PO value still differs from the accepted quotation. Record a corrected PO or obtain an authorised “accept customer PO” decision.'
        : 'The customer PO value differs from the accepted quotation. Raise a PO issue for an authorised review before confirming the order.' };
  }
  return { required: true, ok: true, mismatch, issue_id: issue && issue.id || null, resolution: issue && issue.resolution || null, message: null };
}

/** { required, cleared, cleared_by_name, cleared_at, note } */
function clearanceStatus(orderOrId) {
  const o = loadOrder(orderOrId);
  if (!o) return { required: false, cleared: false };
  const cleared = o.financial_clearance_status === 'cleared';
  return { required: Number(o.finance_gate) === 1, cleared, status: o.financial_clearance_status || 'pending',
    cleared_by_name: cleared ? nameOf(o.financial_cleared_by) : null, cleared_at: cleared ? o.financial_cleared_at : null, note: o.financial_clearance_note || null };
}

/**
 * The checks the production release needs, in order. pendingApprovalItems comes from routes/orders.js (passed in to
 * avoid a require cycle). Each: { key, label, ok, required, message }.
 */
function releaseChecks(orderOrId, pendingApprovalItems) {
  const o = loadOrder(orderOrId);
  if (!o) return [];
  const pending = typeof pendingApprovalItems === 'function' ? pendingApprovalItems(o.id) : [];
  const adv = require('./production-advance-gate').gateStatus(o);
  const fin = clearanceStatus(o);
  const po = customerPoStatus(o);
  return [
    { key: 'commercial', label: 'Commercial / order approval', required: true, ok: o.confirmation_status === 'confirmed',
      message: o.confirmation_status === 'confirmed' ? null : 'Order confirmation is required before production can start' },
    { key: 'customer_po', label: 'Customer PO verification', required: po.required, ok: po.ok, message: po.message, issue_id: po.issue_id || null },
    { key: 'technical', label: 'Technical approvals (Stage 6A)', required: true, ok: pending.length === 0, pending_items: pending,
      message: pending.length ? 'Post-order technical approvals are still pending — production cannot start yet' : null },
    { key: 'advance', label: 'Verified advance', required: adv.required, ok: !adv.required || adv.satisfied, message: adv.required && !adv.satisfied ? adv.message : null },
    { key: 'financial', label: 'Financial clearance (Accounts)', required: fin.required, ok: !fin.required || fin.cleared,
      message: fin.required && !fin.cleared ? 'Financial clearance by Accounts is required before production can start' : null },
  ];
}

function mayClear(user) { return require('./rbac-discount-engine').checkModulePermission(user, 'financial_clearance', 'A'); }

/** Accounts marks the payment side as cleared. Never touches confirmation_status or the stage. */
function clearFinance(user, orderId, body = {}) {
  if (!mayClear(user)) fail(403, 'Financial clearance needs the Financial clearance (Approve) right', 'MODULE_PERMISSION_DENIED');
  const o = loadOrder(orderId);
  if (!o || !require('../routes/orders').visibleOrder(o, user)) fail(404, 'Order not found');
  if (['cancelled', 'rejected'].includes(String(o.confirmation_status || ''))) fail(409, 'This order is cancelled');
  if (o.financial_clearance_status === 'cleared') return { ...clearanceStatus(o), already_cleared: true };
  if (Number(o.credit_hold) === 1) fail(409, 'The order is on credit hold. Release the hold before clearing it.', 'CREDIT_HOLD');
  const adv = require('./production-advance-gate').gateStatus(o);
  if (adv.required && !adv.satisfied) fail(409, `The payment conditions are not met yet: ${adv.rule}.`, 'AWAITING_VERIFIED_ADVANCE');
  const note = String(body.note || '').trim().slice(0, 500) || null;
  const now = Date.now();
  db.prepare("UPDATE orders SET financial_clearance_status = 'cleared', financial_cleared_by = ?, financial_cleared_at = ?, financial_clearance_note = ?, updated_at = ? WHERE id = ?")
    .run(user.id, now, note, now, o.id);
  const { audit } = require('../routes/audit-log');
  audit(user.id, 'order_financial_cleared', 'order', o.id, { note, advance_rule: adv.required ? adv.rule : 'not required for this order', confirmation_status: o.confirmation_status || null });
  try {
    const owner = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(o.lead_id);
    if (owner && owner.owner_id) require('../routes/notifications').notifyOrderEvent(o, 'financially_cleared', owner.owner_id);
  } catch (_) { /* never blocks the clearance */ }
  return { ...clearanceStatus(o.id), already_cleared: false };
}

/** Withdraw a clearance (for example a cheque bounced) - reason required, only before the release. */
function withdrawClearance(user, orderId, body = {}) {
  if (!mayClear(user)) fail(403, 'Financial clearance needs the Financial clearance (Approve) right', 'MODULE_PERMISSION_DENIED');
  const o = loadOrder(orderId);
  if (!o || !require('../routes/orders').visibleOrder(o, user)) fail(404, 'Order not found');
  if (o.financial_clearance_status !== 'cleared') fail(409, 'This order is not financially cleared');
  if (o.stage && o.stage !== 'Order Received') fail(409, 'The order is already released to Production; raise a credit hold instead');
  const reason = String(body.reason || '').trim().slice(0, 500);
  if (!reason) fail(400, 'Give the reason for withdrawing the clearance');
  const now = Date.now();
  db.prepare("UPDATE orders SET financial_clearance_status = 'withdrawn', financial_clearance_note = ?, updated_at = ? WHERE id = ?").run(reason, now, o.id);
  const { audit } = require('../routes/audit-log');
  audit(user.id, 'order_financial_clearance_withdrawn', 'order', o.id, { reason, cleared_by: o.financial_cleared_by, cleared_at: o.financial_cleared_at });
  return clearanceStatus(o.id);
}

/** Records who released the order to Production (called from the stage move, after every check passed). */
/** Dispatch-time clearance (separate from the release-to-production clearance above). */
function dispatchClearanceRequired() {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'require_dispatch_clearance'").get();
  if (!row) return false;
  try { return JSON.parse(row.value) === true; } catch (_) { return false; }
}
function dispatchClearanceStatus(orderOrId) {
  const o = loadOrder(orderOrId);
  if (!o) return { required: dispatchClearanceRequired(), status: 'pending', by: null, at: null, note: null };
  const st = o.dispatch_clearance_status || 'pending';
  return { required: dispatchClearanceRequired(), status: st, by: st === 'pending' ? null : nameOf(o.dispatch_cleared_by), at: st === 'pending' ? null : o.dispatch_cleared_at, note: o.dispatch_clearance_note || null };
}
/** decision: clear | hold | withdraw. Hold and withdraw need a reason. Audited. Accounts (financial_clearance A) only. */
function decideDispatchClearance(user, orderId, body = {}) {
  if (!mayClear(user)) fail(403, 'Dispatch clearance needs the Financial clearance (Approve) right', 'MODULE_PERMISSION_DENIED');
  const o = loadOrder(orderId);
  if (!o || !require('../routes/orders').visibleOrder(o, user)) fail(404, 'Order not found');
  if (['cancelled', 'rejected'].includes(String(o.confirmation_status || ''))) fail(409, 'This order is cancelled');
  if (o.dispatch_status === 'dispatched') fail(409, 'The order is already dispatched');
  const decision = String(body.decision || '');
  if (!['clear', 'hold', 'withdraw'].includes(decision)) fail(400, 'decision must be clear, hold or withdraw');
  const note = String(body.note || body.reason || '').trim().slice(0, 500);
  if (decision !== 'clear' && !note) fail(400, 'Give the reason');
  const cur = o.dispatch_clearance_status || 'pending';
  if (decision === 'clear' && cur === 'cleared') return { ...dispatchClearanceStatus(o.id), already_cleared: true };
  if (decision === 'withdraw' && cur !== 'cleared' && cur !== 'hold') fail(409, 'There is no dispatch clearance or hold to withdraw');
  if (decision === 'clear' && Number(o.credit_hold) === 1) fail(409, 'The order is on credit hold. Release the hold before clearing dispatch.', 'CREDIT_HOLD');
  const next = decision === 'clear' ? 'cleared' : decision === 'hold' ? 'hold' : 'pending';
  const now = Date.now();
  // 12 Dec 2026 (Accounts brief §15, §41): only one of two decisions made at the same moment is applied.
  const r = db.prepare("UPDATE orders SET dispatch_clearance_status = ?, dispatch_cleared_by = ?, dispatch_cleared_at = ?, dispatch_clearance_note = ?, updated_at = ? WHERE id = ? AND COALESCE(dispatch_clearance_status, 'pending') = ?")
    .run(next, user.id, now, note || null, now, o.id, cur);
  if (!r.changes) fail(409, 'The dispatch clearance was changed by someone else just now. Reload and try again', 'STALE_CLEARANCE');
  const { audit } = require('../routes/audit-log');
  audit(user.id, 'order_dispatch_clearance_' + decision, 'order', o.id, { from: cur, to: next, note: note || null });
  // Production is told (in-CRM notice): the dispatch team acts on the new state.
  try {
    const label = { clear: 'Dispatch financial clearance approved', hold: 'Dispatch commercial hold', withdraw: 'Dispatch financial clearance withdrawn' }[decision];
    const ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'production'").all().map((x) => x.id).filter((x) => Number(x) !== Number(user.id));
    require('./production-panel').notifyJob(ids, o, `dispatch-clearance:${decision}`, `${label}: ${o.id}`, decision === 'clear' ? 'Accounts cleared this order for dispatch.' : `Accounts: ${note}`);
  } catch (_) { /* a notice never blocks the decision */ }
  return { ...dispatchClearanceStatus(o.id), already_cleared: false };
}

function recordRelease(user, order, checks) {
  ensureColumns();
  const now = Date.now();
  db.prepare('UPDATE orders SET released_to_production_by = ?, released_to_production_at = ? WHERE id = ?').run(user.id, now, order.id);
  const { audit } = require('../routes/audit-log');
  audit(user.id, 'order_released_to_production', 'order', order.id, {
    confirmed_by: order.confirmed_by || null, financial_cleared_by: order.financial_cleared_by || null,
    checks: (checks || []).map((c) => ({ key: c.key, required: c.required, ok: c.ok })),
  });
}

module.exports = { mayClear, SETTING_KEY, ensureColumns, isEnabled, stampNewOrder, clearanceStatus, customerPoStatus, releaseChecks, clearFinance, withdrawClearance, recordRelease, dispatchClearanceRequired, dispatchClearanceStatus, decideDispatchClearance };
