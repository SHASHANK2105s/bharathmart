'use strict';

/**
 * Super Admin audit G2 (doc 3.1, 3.2): validation of discount approval rules before they are saved.
 * The rules drive every quotation's approval routing, so a typo must be refused, not stored:
 *  - roles and approver tiers must be real roles; an employee rule must name an existing employee;
 *  - percentages must be numbers from 0 to 100 (a non-number is refused, never saved as 0);
 *  - the next authority's limit must be at least the user's own limit (doc 3.2: each level's figure
 *    is the maximum TOTAL discount, so it cannot be lower than the level below);
 *  - dates must be real dates; status and transaction type from the allowed lists;
 *  - two active rules for exactly the same scope and start date would make routing ambiguous: refused.
 * No percentage or threshold is invented here; only what the Super Admin enters is checked.
 */

const db = require('../db');

const TRANSACTION_TYPES = ['all', 'machine_quotation', 'service_quotation', 'amc', 'spare_parts', 'other'];
const STATUSES = ['active', 'inactive'];

function knownRoles() {
  const { DEFAULT_PERMISSION_MATRIX } = require('./rbac-discount-engine');
  return new Set(Object.keys(DEFAULT_PERMISSION_MATRIX));
}
const blank = (v) => v === undefined || v === null || v === '';
function pct(name, v, errors) {
  if (blank(v)) return undefined;
  const n = Number(v);
  if (typeof v === 'boolean' || !Number.isFinite(n) || n < 0 || n > 100) { errors.push(`${name} must be a number from 0 to 100`); return undefined; }
  return n;
}
function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s; }

/**
 * Validate a rule. `body` is what the caller sent; `existing` is the stored rule on update (or null).
 * Returns { ok: true } or { ok: false, status, error }.
 */
function validateDiscountPolicy(body = {}, existing = null) {
  const errors = [];
  const roles = knownRoles();
  const pick = (k) => (body[k] !== undefined ? body[k] : (existing ? existing[k] : undefined));

  if (body.mandatory_intermediate !== undefined && ![true, false, 0, 1].includes(body.mandatory_intermediate)) {
    errors.push('mandatory_intermediate must be true or false');
  }

  const roleTier = pick('role_tier');
  const userId = pick('user_id');
  if (!existing && blank(body.role_tier) && blank(body.user_id)) errors.push('Either role_tier or user_id is required for a discount policy rule');
  if (!blank(roleTier) && !roles.has(String(roleTier).trim())) errors.push(`Unknown role: ${roleTier}`);
  for (const k of ['next_approver_tier', 'further_escalation_tier', 'final_approver_tier']) {
    const v = pick(k);
    if (!blank(v) && !roles.has(String(v).trim())) errors.push(`${k}: unknown role ${v}`);
  }
  if (!blank(userId)) {
    const n = Number(userId);
    const u = Number.isInteger(n) ? db.prepare('SELECT id, is_active FROM users WHERE id = ?').get(n) : null;
    if (!u) errors.push(`Employee ${userId} does not exist`);
  }

  if (!existing && blank(body.max_discount_pct)) errors.push('max_discount_pct is required');
  const own = pct('max_discount_pct', body.max_discount_pct, errors);
  const next = pct('next_approver_max_pct', body.next_approver_max_pct, errors);
  pct('min_margin_pct', body.min_margin_pct, errors);
  if (!blank(body.high_value_threshold)) {
    const hv = Number(body.high_value_threshold);
    if (!Number.isFinite(hv) || hv < 0) errors.push('high_value_threshold must be a number of rupees, 0 or more');
  }
  const ownEff = own !== undefined ? own : (existing ? Number(existing.max_discount_pct) : undefined);
  const nextEff = next !== undefined ? next : (existing && body.next_approver_max_pct === undefined ? existing.next_approver_max_pct : undefined);
  if (ownEff !== undefined && nextEff !== undefined && nextEff !== null && Number(nextEff) < Number(ownEff)) {
    errors.push(`The next authority's limit (${nextEff}%) cannot be lower than this rule's own limit (${ownEff}%): each level is the maximum total discount`);
  }

  const tx = pick('transaction_type');
  if (!blank(tx) && !TRANSACTION_TYPES.includes(String(tx).trim())) errors.push(`transaction_type must be one of: ${TRANSACTION_TYPES.join(', ')}`);
  if (!blank(body.status) && !STATUSES.includes(body.status)) errors.push('status must be active or inactive');
  if (!blank(body.effective_from) && !isDate(String(body.effective_from))) errors.push('effective_from must be a real date (YYYY-MM-DD)');

  if (errors.length) return { ok: false, status: 400, error: errors.join('; ') };

  // Ambiguity: another ACTIVE rule for exactly the same scope and start date.
  const status = blank(body.status) ? (existing ? existing.status : 'active') : body.status;
  if (status === 'active') {
    const scope = {
      role_tier: blank(roleTier) ? null : String(roleTier).trim(),
      user_id: blank(userId) ? null : Number(userId),
      branch_or_state: blank(pick('branch_or_state')) ? null : String(pick('branch_or_state')).trim(),
      product_category: blank(pick('product_category')) ? null : String(pick('product_category')).trim(),
      transaction_type: blank(tx) ? 'all' : String(tx).trim(),
      effective_from: blank(pick('effective_from')) ? new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10) : String(pick('effective_from')),
    };
    const clash = db.prepare(`SELECT id, policy_name FROM discount_approval_policies
      WHERE status = 'active' AND id != ?
        AND COALESCE(role_tier, '') = COALESCE(?, '') AND COALESCE(user_id, 0) = COALESCE(?, 0)
        AND LOWER(COALESCE(branch_or_state, '')) = LOWER(COALESCE(?, ''))
        AND LOWER(COALESCE(product_category, '')) = LOWER(COALESCE(?, ''))
        AND COALESCE(transaction_type, 'all') = ? AND COALESCE(effective_from, '') = ?`)
      .get(existing ? existing.id : 0, scope.role_tier, scope.user_id, scope.branch_or_state, scope.product_category, scope.transaction_type, scope.effective_from);
    if (clash) return { ok: false, status: 409, error: `An active rule for the same role / employee, branch, category, transaction type and start date already exists ("${clash.policy_name}", #${clash.id}). Edit or deactivate that rule instead.` };
  }
  return { ok: true };
}

module.exports = { validateDiscountPolicy, TRANSACTION_TYPES };
