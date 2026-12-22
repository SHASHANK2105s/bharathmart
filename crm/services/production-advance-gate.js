'use strict';

/**
 * D-E (decided by project management; reversible): "require verified advance before production".
 *
 * Setting app_settings.require_verified_advance_before_production (default ON when not set).
 * The setting is stamped on each NEW order when it is created (orders.advance_gate = 1 / 0);
 * orders that existed before have advance_gate NULL and keep today's behaviour, unchanged.
 *
 * Rule for "verified advance" (from existing payment data, nothing invented):
 *  - the order has an instalment plan: its FIRST instalment is fully covered by verified money
 *    (verified money is applied to the oldest instalment first, services/collections.js getPlan);
 *  - no plan: at least one verified payment exists on the order (order_payments, the ledger of
 *    verified money: Accounts entries, or reports verified through the two-person check).
 */

const db = require('../db');

const SETTING_KEY = 'require_verified_advance_before_production';
let ready = false;

function ensureColumn() {
  if (ready) return;
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!cols.includes('advance_gate')) db.exec('ALTER TABLE orders ADD COLUMN advance_gate INTEGER');
  ready = true;
}

function isEnabled() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTING_KEY);
  if (!row) return true;
  try { return JSON.parse(row.value) !== false; } catch (_) { return true; }
}

/** Called once when an order is created from a won quotation. */
function stampNewOrder(orderId) {
  ensureColumn();
  db.prepare('UPDATE orders SET advance_gate = ? WHERE id = ?').run(isEnabled() ? 1 : 0, orderId);
}

/** { required, satisfied, rule, message } for one order. */
function gateStatus(order) {
  ensureColumn();
  const row = order && order.advance_gate !== undefined ? order : db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
  const required = Number(row && row.advance_gate) === 1;
  if (!required) return { required: false, satisfied: true, rule: null, message: null };
  const { getPlan } = require('./collections');
  const plan = getPlan(row);
  let satisfied; let rule;
  if (plan.length) {
    satisfied = plan[0].status === 'paid';
    rule = `first instalment "${plan[0].label}" fully verified`;
  } else {
    const verified = db.prepare('SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ?').get(row.id).n;
    satisfied = verified > 0;
    rule = 'at least one verified payment';
  }
  return {
    required, satisfied, rule,
    message: satisfied ? null : `Awaiting verified advance: production can start once Accounts has verified the advance (${rule}).`,
  };
}

module.exports = { SETTING_KEY, ensureColumn, isEnabled, stampNewOrder, gateStatus };
