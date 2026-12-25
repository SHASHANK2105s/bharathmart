'use strict';

/**
 * Who sees order money (19 Dec 2026, owner decision on cross-panel findings X1-X4).
 *   Production, Stores (purchase_stores), the Support / Service Coordinator, the AMC Coordinator, the Service Engineer and
 *   the IT Administrator do not see customer prices, order values, GST, discounts, payments, balances or payment terms on
 *   an order. They see the operational clearance instead (production release / dispatch: cleared or waiting).
 *   Stores keep their own purchasing costs (PR / PO / stock) - those are not order fields and are not touched here.
 *   The AMC Coordinator keeps AMC commercial and payment data on the AMC screens (/api/amc, /api/amc-coordinator).
 *   The original customer PO (a price-bearing document) is not opened by these roles on any path.
 * Used by routes/orders.js (every answer of the orders API) and server.js (/uploads/orders/po, /uploads/order-approvals).
 */
// 23 Dec 2026 (Inside Sales audit DEF-IS-02): Inside Sales (intake, duplicates, assignment) does not see order money,
// customer POs or priced quotation documents either.
const NO_ORDER_MONEY_TIERS = ['production', 'purchase_stores', 'support', 'amc_coordinator', 'service_engineer', 'crm_admin', 'inside_sales'];
const hidesOrderMoney = (u) => !!u && u.role !== 'admin' && NO_ORDER_MONEY_TIERS.includes(u.tier);

const HIDDEN_ORDER_FIELDS = new Set(['amount', 'total_amount', 'net_amount', 'gross_amount', 'gst_amount', 'base_selling_price',
  'discount_amount', 'discount_percent', 'order_value', 'payment', 'payment_status', 'payment_terms', 'payment_due_date',
  'pay_payable', 'pay_received', 'pay_balance', 'pay_awaiting', 'credit_hold_reason', 'customer_po_file', 'customer_po_original_name']);
const MONEY_KEY = /(^|_)(amount|amounts|price|prices|cost|margin|discount|paid|balance|payable|gst|tax|rate|mrp|payment|payments|instalments?|advance_pct)(_|$)|_value(_|$)|^value_/i; // a plain "value" (spec lists) is not money

function withoutMoneyKeys(v, depth = 0) {
  if (depth > 6 || v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => withoutMoneyKeys(x, depth + 1));
  return Object.fromEntries(Object.entries(v).filter(([k]) => !MONEY_KEY.test(k)).map(([k, x]) => [k, withoutMoneyKeys(x, depth + 1)]));
}
const isOrderLike = (o) => Object.prototype.hasOwnProperty.call(o, 'lead_id') && (Object.prototype.hasOwnProperty.call(o, 'stage') || /^ORD/i.test(String(o.id || '')));
/** Operational clearance in place of money: what the factory / service / stores need to know. */
function operationalClearance(o) {
  const prod = o.financial_clearance_status || (Number(o.finance_gate) === 1 ? 'awaiting' : null);
  return { production_release: prod === 'cleared' ? 'cleared' : prod ? 'awaiting_accounts' : 'not_required',
    dispatch: o.dispatch_clearance_status === 'cleared' ? 'cleared' : o.dispatch_clearance_status === 'hold' ? 'on_hold' : o.dispatch_clearance_status ? 'awaiting_accounts' : null };
}
// Outside order / quotation objects only unmistakable money keys go (a spec list's plain "value" or a report's
// "completion_rate" stay).
const STRICT_MONEY_KEY = /(^|_)(amount|amounts|price|prices|cost|margin|discount|paid|balance|payable|gst|mrp|payment|payments|instalments?)(_|$)|_value(_|$)|^value_/i;
const isQuoteLike = (o) => Object.prototype.hasOwnProperty.call(o, 'lead_id') && (['version_number', 'approval_status', 'quote_number'].some((k) => Object.prototype.hasOwnProperty.call(o, k)) || /^QT/i.test(String(o.id || '')));
function withoutOrderMoney(body, depth = 0) {
  if (depth > 8 || body == null || typeof body !== 'object') return body;
  if (Array.isArray(body)) return body.map((x) => withoutOrderMoney(x, depth + 1));
  const isOrder = isOrderLike(body); const isQuote = !isOrder && isQuoteLike(body);
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (isOrder || isQuote) {
      if (HIDDEN_ORDER_FIELDS.has(k) || MONEY_KEY.test(k)) continue;
      // Item lists stored as JSON text (order_items_json, items: unit_price per line, ...) lose their price keys too.
      if (typeof v === 'string' && /^\s*[[{]/.test(v)) { try { out[k] = JSON.stringify(withoutMoneyKeys(JSON.parse(v))); continue; } catch (_) { /* not JSON: kept */ } }
      if (isOrder && k === 'advance_gate' && v && typeof v === 'object') { out[k] = { satisfied: !!v.satisfied, required: v.required !== false, rule: null, message: v.satisfied ? null : 'Awaiting verified advance: production can start once Accounts has verified the advance.' }; continue; }
      out[k] = withoutOrderMoney(withoutMoneyKeys(v), depth + 1);
      continue;
    }
    if (STRICT_MONEY_KEY.test(k)) continue;
    out[k] = withoutOrderMoney(v, depth + 1);
  }
  if (isOrder) { out.operational_clearance = operationalClearance(body); out.money_hidden = true; }
  if (isQuote) out.money_hidden = true;
  return out;
}
/** Express middleware: answers to a role without order money lose it (mounted in server.js on the business APIs). */
function scrubForRole(req, res, next) {
  if (hidesOrderMoney(req.user)) { const json = res.json.bind(res); res.json = (body) => json(withoutOrderMoney(body)); }
  next();
}
/** Express middleware: whole money screens (collections, discount approvals) refused to these roles. */
function refuseForRole(req, res, next) {
  if (!hidesOrderMoney(req.user)) return next();
  // The shared page shell asks every role with the Payments view for "my sales collections" (instalments of the leads the
  // user owns). These roles own no sales leads, so they get the same empty answer, without amounts, instead of a refusal.
  if (req.method === 'GET' && (req.originalUrl || '').split('?')[0].replace(/\/+$/, '') === '/api/collections/mine') {
    return res.json({ items: [], count: 0, due_this_week: 0, overdue: 0, can_verify: false, money_hidden: true });
  }
  try { require('../routes/audit-log').audit(req.user.id, 'money_screen_refused', 'system', 'api', { path: (req.originalUrl || '').split('?')[0].slice(0, 200) }); } catch (_) { /* never blocks */ }
  return res.status(403).json({ error: 'Payment and price information is not available to your role.', code: 'MONEY_RESTRICTED' });
}

module.exports = { NO_ORDER_MONEY_TIERS, hidesOrderMoney, withoutOrderMoney, withoutMoneyKeys, operationalClearance, MONEY_KEY, scrubForRole, refuseForRole };
