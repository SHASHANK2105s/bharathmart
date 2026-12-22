'use strict';

const { requiresSuperAdminApprovalReason } = require('../services/quotation-approval-policy');

const cases = [
  ['Super Admin approval without a reason is blocked', true,
    requiresSuperAdminApprovalReason('approved', 'super_admin', null)],
  ['Super Admin lower-discount approval without a reason is blocked', true,
    requiresSuperAdminApprovalReason('approve_lower', 'super_admin', '   ')],
  ['A non-empty reason permits Super Admin approval', false,
    requiresSuperAdminApprovalReason('approved', 'super_admin', 'Reviewed exception')],
  ['A non-Super Admin approval keeps its existing reason behavior', false,
    requiresSuperAdminApprovalReason('approved', 'branch_head', null)],
  ['Other actions are not covered by the Super Admin approval rule', false,
    requiresSuperAdminApprovalReason('rejected', 'super_admin', null)],
  ['Unknown actions are not covered by the Super Admin approval rule', false,
    requiresSuperAdminApprovalReason('escalated', 'super_admin', null)],
];

let passed = 0;
for (const [name, expected, actual] of cases) {
  const ok = actual === expected;
  if (ok) passed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
}

console.log(`TOTAL: ${cases.length} | PASSED: ${passed} | FAILED: ${cases.length - passed}`);
if (passed !== cases.length) process.exitCode = 1;
