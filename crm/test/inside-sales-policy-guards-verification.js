'use strict';

// Pure middleware regression: no application server, database, external provider, or live data (_isolated: safe for the
// isolated-suite runner, it never opens a database).
const policy = require('../services/inside-sales-policy');
let passed = 0;
let failed = 0;
function check(name, run, expectedStatus) {
  let status = 200;
  let body = null;
  let next = false;
  const req = run.req;
  const res = { status(n) { status = n; return this; }, json(value) { body = value; return this; } };
  run.middleware(req, res, () => { next = true; });
  const ok = expectedStatus === 200 ? next && status === 200 : !next && status === expectedStatus;
  if (ok) passed++; else failed++;
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}: ${name}${body?.code ? ` (${body.code})` : ''}\n`);
}

check('Inside Sales call/activity middleware rejects a direct POST', {
  middleware: policy.blockInsideSalesSalesActivity,
  req: { user: { tier: 'inside_sales' }, method: 'POST' },
}, 403);
check('Inside Sales contact activity rejects contact_attempted even if module permission is later granted', {
  middleware: policy.blockInsideSalesCustomerActivity,
  req: { user: { tier: 'inside_sales' }, body: { event_type: 'contact_attempted' } },
}, 403);
check('Inside Sales contact activity rejects customer_responded writes', {
  middleware: policy.blockInsideSalesCustomerActivity,
  req: { user: { tier: 'inside_sales' }, body: { event_type: 'customer_responded' } },
}, 403);
check('Inside Sales may record harmless view telemetry', {
  middleware: policy.blockInsideSalesCustomerActivity,
  req: { user: { tier: 'inside_sales' }, body: { event_type: 'viewed' } },
}, 200);
check('Sales Engineer call activity remains unaffected', {
  middleware: policy.blockInsideSalesSalesActivity,
  req: { user: { tier: 'sales_engineer' }, method: 'POST' },
}, 200);
check('Super Admin call activity remains unaffected', {
  middleware: policy.blockInsideSalesSalesActivity,
  req: { user: { tier: 'super_admin' }, method: 'POST' },
}, 200);
check('Inside Sales technical writes remain blocked', {
  middleware: policy.blockInsideSalesTechnicalWrites,
  req: { user: { tier: 'inside_sales' }, method: 'POST' },
}, 403);
check('Inside Sales quotation writes remain blocked', {
  middleware: policy.blockInsideSalesQuotationWrites,
  req: { user: { tier: 'inside_sales' }, method: 'POST' },
}, 403);

process.stdout.write(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}\n`);
process.exitCode = failed ? 1 : 0;
