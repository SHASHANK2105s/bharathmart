'use strict';
/**
 * Company approval policy (10 Nov 2026, owner): the Super Admin is the only final approver for every department
 * (sales discounts and quotations, AMC, service, accounts refunds / credit notes, purchase requests and orders,
 * production changes, marketing budgets, expenses, spare parts...). Other roles submit, review and recommend; a
 * recommendation never counts as an approval. Nothing waits on a State Head, Branch Head or manager who may not exist.
 *
 * Switched by the existing owner setting "who approves" (app_settings discount_approval_route):
 *   "super_admin"  central policy (current company setting)
 *   anything else  the earlier hierarchy (kept so intermediate levels can be switched on later by setting)
 */
const db = require('../db');

function centralMode() {
  try { return require('./rbac-discount-engine').discountApprovalRoute() === 'super_admin'; } catch (_) { return false; }
}
// 20 Nov 2026 (audit): the Super Admin TIER only. role 'admin' alone also matched an old HR Admin record (tier hr_admin,
// role admin), which could then give final approvals. Every real Super Admin has both (routes/auth.js resolveUserFields).
const isFinalApprover = (u) => !!u && u.tier === 'super_admin';

/** May this user give the final decision? In central mode only the Super Admin; otherwise the module's own rule. */
function mayDecide(user, legacyAllowed) {
  return centralMode() ? isFinalApprover(user) : !!legacyAllowed;
}
const DENY_MESSAGE = 'Only the Super Admin gives the final approval. You can add your recommendation, and it goes to the Super Admin.';
const DENY_CODE = 'SUPER_ADMIN_APPROVAL';

/** People to tell about a new request: in central mode only the Super Admin(s); otherwise the module's list. */
function approverIds(legacyIds = []) {
  if (!centralMode()) return legacyIds;
  return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((r) => r.id);
}

function describe() {
  return {
    mode: centralMode() ? 'super_admin' : 'hierarchy',
    final_approver: centralMode() ? 'Super Admin' : 'By role hierarchy',
    intermediate: centralMode() ? 'Review and recommend only' : 'Approve within own limit',
    automatic_approval: 'Disabled', bypass: 'Not permitted', audit_history: 'Mandatory',
  };
}

module.exports = { centralMode, isFinalApprover, mayDecide, approverIds, describe, DENY_MESSAGE, DENY_CODE };
