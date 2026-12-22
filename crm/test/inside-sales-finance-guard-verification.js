'use strict';

// Batch 6 regression: financial APIs must deny Inside Sales even when a legacy entitlement is stale.
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-finance-guard', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const { db } = tb.initIsolatedDb();
const finance = require('../services/finance-panel');
const { requireFinanceRight } = require('../middleware/finance-right');
const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}\n`);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  finance.ensure();
  const now = Date.now();
  const insideId = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES('Inside Sales Finance Guard','inside-finance-guard@qa.invalid','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?)`).run(now).lastInsertRowid;
  const inside = db.prepare('SELECT * FROM users WHERE id=?').get(insideId);

  let deniedCount = 0;
  for (const right of Object.keys(finance.RIGHTS)) {
    try { finance.assertRight(inside, right); }
    catch (e) { if (e.status === 403 && e.code === 'FIN_NO_ACCESS') deniedCount++; }
  }
  check('Inside Sales cannot access any detailed Finance right', deniedCount === Object.keys(finance.RIGHTS).length,
    `${deniedCount}/${Object.keys(finance.RIGHTS).length} denied`);

  let status = 200; let body = null; let calledNext = false;
  requireFinanceRight('record_receipts', { accountsOnly: true })(
    { user: inside },
    { status(n) { status = n; return this; }, json(v) { body = v; return this; } },
    () => { calledNext = true; },
  );
  check('Inside Sales cannot use the non-Accounts payment-report bypass', status === 403 && !calledNext && body?.code === 'INSIDE_SALES_FINANCE_FORBIDDEN', JSON.stringify(body));

  let salesNext = false;
  requireFinanceRight('record_receipts', { accountsOnly: true })(
    { user: { tier: 'sales_engineer' } },
    { status() { return this; }, json() { return this; } },
    () => { salesNext = true; },
  );
  check('Existing Sales Engineer owner-reported payment flow remains unchanged', salesNext);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  process.stdout.write(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}\n`);
  process.exitCode = passed === results.length && passed ? 0 : 1;
});
