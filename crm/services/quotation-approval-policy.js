'use strict';

const SUPER_ADMIN_REASON_ACTIONS = new Set(['approved', 'approve_lower']);

function requiresSuperAdminApprovalReason(action, requiredApproverTier, reason) {
  return SUPER_ADMIN_REASON_ACTIONS.has(action)
    && requiredApproverTier === 'super_admin'
    && (!reason || !String(reason).trim());
}

module.exports = { requiresSuperAdminApprovalReason };
