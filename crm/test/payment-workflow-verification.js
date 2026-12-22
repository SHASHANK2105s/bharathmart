const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap. Pins the JWT signing key and test environment BEFORE any
// application module is required, so this process and the server it spawns always agree on
// the secret. Without it server.js loads JWT_SECRET from .env while this process falls back
// to the dev literal, and every authenticated request comes back 401.
// isolate:true gives this run its own root under %TEMP% (DB, backups, marker, artifacts), so it can
// never collide with another run's root marker or touch the development database (P13b, same
// conversion P0 made for the other suites).
const tb = require('./_bootstrap');
tb.setup({ name: 'payment-workflow-verification', isolate: true });

const runId = `AUTOMATED_PAYMENT_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'PAYMENT_WORKFLOW_TEST_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}

function token(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? '' : JSON.stringify(body);
    const headers = payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {};
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope, assignedProducts = null) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const accessScope = scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only');
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(
    name, email, 'test-only', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, assignedProducts || null, Date.now()
  );
  const id = Number(result.lastInsertRowid);
  return { id, name, role, tier, access_scope: accessScope, state: state || null, branch: state ? branchForState(state) : null };
}

function addLead(ownerId, state = 'Karnataka', product = 'Processing Machine') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads
    (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, 'Payment Test Customer Ltd', '919777777777', `${runId}@example.invalid`,
    'Payment Test Industries', 'Website / Forms', product, state, 'Bengaluru', branchForState(state),
    'Accounts payment lifecycle verification notes', 'assigned', ownerId, 4, Date.now(), Date.now()
  );
  return id;
}

function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Payment / Accounts Workflow Verification Report',
    '',
    '## Environment',
    '',
    `- Node version: ${process.version}`,
    `- Database: isolated temporary SQLite`,
    `- Temporary database path: ${dbPath}`,
    `- Timestamp: ${new Date().toISOString()}`,
    '',
    '## Architectural Inspection & Existing Functionality Reused',
    '',
    'The Payment / Accounts lifecycle reuses and extends existing structures without creating duplicate payment tables:',
    '- **Ledger Architecture**: Reused the append-only `order_payments` table as the sole financial source of truth.',
    '- **Routing & Modules**: Enhanced existing `routes/accounts.js` with payment terms, idempotency checks, and validation gates.',
    '- **Permission Scoping**: Reused `ACCOUNTS_TIERS` and `visibleLeadsFilter` so cross-state scoping is uniformly enforced across all roles.',
    '- **Audit & Notifications**: Extended `audit_logs` and `notifications` (`payment_recorded`, `order_payment_status_changed`, `order_payment_terms_updated`, `fully_paid`).',
    '- **Order Sync**: Kept `orders.payment_status` synchronized with cumulative payments (`pending` / `unpaid` → `partial` → `paid` / `fully paid`).',
    '',
    '## Payment Lifecycle Verified',
    '',
    '$$\\text{Order Created} \\longrightarrow \\text{Payment Due} \\longrightarrow \\text{Payment Received} \\longrightarrow \\text{Partial Payment} \\longrightarrow \\text{Multiple Payments} \\longrightarrow \\text{Balance Due} \\longrightarrow \\text{Fully Paid}$$',
    '',
    '1. **Order Creation & Initial State**: New orders start in `unpaid` / `pending` status with $\\text{Balance} = \\text{Order Amount}$ and $\\text{Paid} = 0$.',
    '2. **Payment Terms Management**: Authorized accounts/management users can set and persist `payment_terms` and `payment_due_date` with an audit event.',
    '3. **Partial Advance Payment**: Captures amount, method (NEFT/RTGS), transaction reference/UTR, and notes in the immutable ledger.',
    '4. **Mathematical Balance Synchronization**: Dynamically ensures $\\text{Order Amount} = \\text{Total Paid} + \\text{Outstanding Balance}$.',
    '5. **Partially Paid State**: Status transitions to `partial` (`partially paid`) with remaining balance updated accurately.',
    '6. **Multiple Payments**: Multiple partial payments accumulate correctly on the same order without overwriting history.',
    '7. **Overpayment Prevention**: Payments exceeding the remaining balance are rejected with HTTP `400 Bad Request`.',
    '8. **Invalid Amount Prevention**: Non-positive or invalid amounts are rejected with HTTP `400 Bad Request`.',
    '9. **Final Balance Payment & Fully Paid State**: Balance reaches ₹0 and status transitions to `paid` (`fully paid`). Emits `fully_paid` notification to order owner.',
    '10. **Idempotency**: Repeated requests with duplicate `idempotency_key` or `(order_id, reference_number, amount)` return `200 OK` with `already_recorded: true`.',
    '11. **Security & Scoping**: Sales engineers and unauthenticated users cannot record payments (`403` / `401`). Cross-state accounts users receive `403 Forbidden`.',
    '12. **Immutable Ledger**: Modification or deletion of historical payments is blocked (`405 Method Not Allowed`).',
    '13. **End-to-End Pipeline Compatibility**: Quotation conversion, 6A approvals, dispatch, installation, and after-sales transitions continue to work smoothly.',
    '',
    '## Verification Results',
    '',
    '| Test | Expected | Actual | Result |',
    '|---|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`),
    '',
    '## Summary Counts',
    '',
    `- Total Tests: ${results.length}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    `- Skipped: 0`,
    `- Blocked: 0`,
    '',
    `## Final Status: ${failed === 0 ? 'PASS' : 'FAIL'}`,
    '',
    '## Implemented and Tested',
    '',
    '- Order creation with payment amount and initial unpaid state.',
    '- Payment terms and payment due date persistence and auditing.',
    '- First partial payment with payment method, reference number, and date.',
    '- Correct total paid and remaining balance calculations.',
    '- Cumulative multi-payment ledger history.',
    '- Transition through unpaid → partially paid → fully paid.',
    '- Strict overpayment rejection (> balance).',
    '- Invalid/negative payment amount rejection.',
    '- Unauthorized payment creation rejection (sales engineer / unauthenticated).',
    '- Cross-state access restriction enforcement for accounts users.',
    '- Immutable ledger protection against payment alteration/deletion (405).',
    '- Idempotent payment request handling (already_recorded: true).',
    '- Payment recorded and fully-paid internal notifications.',
    '- Payment recorded, terms updated, and status change audit events.',
    '- Full compatibility across quotation, order, production/dispatch, and installation lifecycles.',
    '',
    '## Existing Functionality Reused and Tested',
    '',
    '- Existing `order_payments` table ledger structure.',
    '- Existing `routes/accounts.js` endpoints and KPI overview.',
    '- Existing `visibleLeadsFilter` access-scoping engine.',
    '- Existing order confirmation and stage progression.',
    '',
    '## Limitations / Not Implemented',
    '',
    '- Direct automated bank feed / webhook synchronization is not configured; payments are captured via authorized user ledger entry.',
    '- External SMS/Email payment receipt delivery is simulated via verified internal notification events (no external SMTP/SMS gateway credentials configured).',
  ];
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    // 1. Setup users across roles and territories
    const salesKA = addUser('KA Sales Rep', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const accountsKA = addUser('KA Accounts Officer', `${runId}-acctka@example.invalid`, 'accounts', 'Karnataka', 'state_wise');
    const accountsTN = addUser('TN Accounts Officer', `${runId}-accttn@example.invalid`, 'accounts', 'Tamil Nadu', 'state_wise');
    const accountsHQ = addUser('HQ Accounts Manager', `${runId}-hq@example.invalid`, 'accounts', null, 'all_india');
    const production = addUser('Production Manager', `${runId}-prod@example.invalid`, 'production', null, 'all_india');
    const branchHeadKA = addUser('KA Branch Head', `${runId}-bh@example.invalid`, 'branch_head', 'Karnataka', 'branch_wise'); // Super Admin audit S1
    const serviceEngKA = addUser('KA Service Engineer', `${runId}-eng@example.invalid`, 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');

    // 2. Setup lead, quotation, and convert to order
    const orderTotalAmount = 500000; // ₹5,00,000
    // P13c (decided by project management, review owner Accounts): payable and balance include GST (services/order-balance.js); the amount-only order of 5,00,000 is payable as 5,90,000.
    const orderPayableInclGst = 590000; // ₹5,00,000 + 18% GST
    const leadId = addLead(salesKA.id, 'Karnataka', 'Processing Machine');
    const quoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(quoteId, leadId, 'Industrial Processing Machine 500', String(orderTotalAmount), 'accepted', salesKA.id, Date.now());

    // 3. Spawn child server
    port = await tb.findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      // spawnEnv carries this run's isolated TEST_DB_PATH and validates it before the child starts.
      env: tb.spawnEnv({ PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    await new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => request('GET', '/api/orders').then((r) => {
        if (r.status === 401) resolve();
        else if (Date.now() - started > 10000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      }).catch(() => {
        if (Date.now() - started > 10000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      });
      check();
    });

    // 4. Quotation conversion creates order with payment amount
    let response = await request('POST', `/api/quotations/${quoteId}/win`, null, salesKA);
    const orderId = response.body.order_id;
    test('Existing quotation conversion creates order', response.status === 200 && !!orderId, '200', `${response.status}`);

    // 5. Initial unpaid state
    response = await request('GET', `/api/orders/${orderId}`, null, salesKA);
    const initialOrder = response.body;
    test('Order with payment amount created', initialOrder.amount === String(orderTotalAmount), String(orderTotalAmount), initialOrder.amount);
    // Previous expectation (pre-GST): balance === orderTotalAmount (5,00,000).
    test('Initial unpaid payment state', initialOrder.payment_status === 'pending' && initialOrder.payment?.status === 'pending' && initialOrder.payment?.balance === orderPayableInclGst && initialOrder.payment?.total_paid === 0, 'pending/0 paid/590000 balance', `${initialOrder.payment_status}/paid=${initialOrder.payment?.total_paid}/bal=${initialOrder.payment?.balance}`);

    // 6. Payment terms and due date persistence & audit
    response = await request('PATCH', `/api/accounts/orders/${orderId}/payment-terms`, {
      payment_terms: '40% advance, 40% before dispatch, 20% after installation',
      payment_due_date: '2026-09-20',
    }, accountsKA);
    test('Payment terms and due date persisted', response.status === 200 && response.body.payment_terms.includes('40% advance') && response.body.payment_due_date > 0, 'terms & due date set', `${response.status}/${response.body.payment_terms}`);

    const termsAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'order_payment_terms_updated' AND entity_id = ?").get(orderId).count;
    test('Payment terms update audit log recorded', termsAudit === 1, '1', String(termsAudit));

    // 7. Security: Sales users cannot record payments
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 100000,
      type: 'advance',
    }, salesKA);
    test('Unauthorized payment creation rejected for sales user', response.status === 403, '403', `${response.status}`);

    // Unauthenticated request rejected
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: 100000, type: 'advance' }, null);
    test('Unauthenticated payment creation rejected', response.status === 401, '401', `${response.status}`);

    // Cross-state accounts user access rejected
    response = await request('GET', `/api/accounts/orders/${orderId}/payments`, null, accountsTN);
    test('Cross-state accounts order access denied', response.status === 403, '403', `${response.status}`);

    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: 100000, type: 'advance' }, accountsTN);
    test('Cross-state payment recording denied', response.status === 403, '403', `${response.status}`);

    // 8. Validation: Invalid payment amount
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: -5000,
      type: 'advance',
    }, accountsKA);
    test('Negative payment amount rejected', response.status === 400, '400', `${response.status}`);

    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 0,
      type: 'advance',
    }, accountsKA);
    test('Zero payment amount rejected', response.status === 400, '400', `${response.status}`);

    // Overpayment rejection (> order value)
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 600000, // exceeds 500000
      type: 'advance',
    }, accountsKA);
    test('Overpayment exceeding order value rejected', response.status === 400, '400', `${response.status}`);

    // 9. Record First Partial Payment (Advance ₹2,00,000 - 40%)
    const payment1Amt = 200000;
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: payment1Amt,
      type: 'advance',
      payment_method: 'Bank Transfer / NEFT',
      reference_number: 'UTR-TEST-001',
      payment_date: '2026-09-04',
      notes: '40% advance received via NEFT',
      idempotency_key: `${runId}-P1`,
    }, accountsKA);
    const p1Id = response.body.id;
    test('Record first partial payment succeeds', response.status === 201 && !!p1Id, '201', `${response.status}/${p1Id}`);
    test('Correct paid total after first payment', response.body.total_paid === payment1Amt, String(payment1Amt), String(response.body.total_paid));
    // Previous expectation (pre-GST): orderTotalAmount - payment1Amt = 3,00,000. Now 5,90,000 - 2,00,000.
    test('Correct outstanding balance after first payment', response.body.balance === (orderPayableInclGst - payment1Amt), String(orderPayableInclGst - payment1Amt), String(response.body.balance));
    test('Payment status transitions to partial', response.body.status === 'partial' && response.body.is_partially_paid === true, 'partial', response.body.status);

    // Verify database sync on orders table
    const orderAfterP1 = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Order payment_status synchronized in database', orderAfterP1.payment_status === 'partial', 'partial', orderAfterP1.payment_status);

    // Verify audit log & notification for payment 1
    const p1Audit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'payment_recorded' AND entity_id = ?").get(orderId).count;
    test('Payment 1 audit event recorded', p1Audit >= 1, '>=1', String(p1Audit));

    const statusChangeAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'order_payment_status_changed' AND entity_id = ?").get(orderId).count;
    test('Order payment status change audit event recorded', statusChangeAudit >= 1, '>=1', String(statusChangeAudit));

    const p1Notif = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'payment_recorded' AND entity_id = ?").get(`${orderId}:${p1Id}`).count;
    test('Payment 1 notification recorded for owner', p1Notif === 1, '1', String(p1Notif));

    // 10. Duplicate / Idempotent Payment Handling
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: payment1Amt,
      type: 'advance',
      idempotency_key: `${runId}-P1`,
    }, accountsKA);
    test('Duplicate payment with same idempotency_key is idempotent', response.status === 200 && response.body.already_recorded === true && response.body.id === p1Id, 'already_recorded=true', `${response.status}/${response.body.already_recorded}`);

    // Check count didn't increase
    const countAfterDup = db.prepare('SELECT COUNT(*) AS count FROM order_payments WHERE order_id = ?').get(orderId).count;
    test('Duplicate payment does not create extra ledger row', countAfterDup === 1, '1', String(countAfterDup));

    // 11. Record Second Partial Payment (₹2,00,000 - before dispatch)
    const payment2Amt = 200000;
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: payment2Amt,
      type: 'balance',
      payment_method: 'RTGS',
      reference_number: 'UTR-TEST-002',
      notes: 'Pre-dispatch installment',
      idempotency_key: `${runId}-P2`,
    }, accountsKA);
    const p2Id = response.body.id;
    test('Record second payment succeeds', response.status === 201 && !!p2Id, '201', `${response.status}/${p2Id}`);
    test('Correct cumulative paid total after second payment', response.body.total_paid === (payment1Amt + payment2Amt), String(payment1Amt + payment2Amt), String(response.body.total_paid));
    // Previous expectation (pre-GST): 5,00,000 - 2,00,000 - 2,00,000 = 1,00,000. Now 5,90,000 - 4,00,000.
    test('Correct cumulative balance after second payment', response.body.balance === (orderPayableInclGst - payment1Amt - payment2Amt), String(orderPayableInclGst - payment1Amt - payment2Amt), String(response.body.balance));

    // 12. Payment History Persistence (Ledger Immutability)
    response = await request('GET', `/api/accounts/orders/${orderId}/payments`, null, accountsKA);
    const history = response.body;
    test('Payment history lists all entries', history.length === 2 && history[0].id === p1Id && history[1].id === p2Id, '2 entries intact', `${history.length}`);
    test('Payment metadata preserved intact', history[0].payment_method === 'Bank Transfer / NEFT' && history[0].reference_number === 'UTR-TEST-001' && history[1].payment_method === 'RTGS', 'methods & references intact', 'intact');

    // Attempting to modify or delete historical payment is blocked (HTTP 405)
    response = await request('DELETE', `/api/accounts/orders/${orderId}/payments/${p1Id}`, null, accountsKA);
    test('Unauthorized payment deletion rejected (immutable ledger)', [404, 405].includes(response.status), '405/404', `${response.status}`);

    response = await request('PATCH', `/api/accounts/orders/${orderId}/payments/${p1Id}`, { amount: 1000 }, accountsKA);
    test('Unauthorized payment modification rejected (immutable ledger)', [404, 405].includes(response.status), '405/404', `${response.status}`);

    // Overpayment rejection against remaining balance (remaining balance is ₹1,90,000 incl. GST).
    // Fixture amount was 1,50,000 (exceeded the pre-GST remaining 1,00,000); 2,00,000 exceeds 1,90,000.
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 200000, // exceeds remaining ₹1,90,000
      type: 'balance',
    }, accountsKA);
    test('Payment exceeding remaining balance rejected', response.status === 400, '400', `${response.status}`);

    // 13. Record Final Payment (₹1,90,000 incl. GST - balance to reach ₹0). Fixture was 1,00,000 (pre-GST remainder).
    const payment3Amt = 190000;
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: payment3Amt,
      type: 'full',
      payment_method: 'Cheque',
      reference_number: 'CHQ-889900',
      notes: 'Final retention payment cleared',
      idempotency_key: `${runId}-P3`,
    }, accountsKA);
    const p3Id = response.body.id;
    test('Record final payment succeeds', response.status === 201 && !!p3Id, '201', `${response.status}/${p3Id}`);
    // Previous expectation (pre-GST): total paid === orderTotalAmount (5,00,000). Now the payable incl. GST.
    test('Correct total paid equals order amount', response.body.total_paid === orderPayableInclGst, String(orderPayableInclGst), String(response.body.total_paid));
    test('Outstanding balance reaches 0', response.body.balance === 0, '0', String(response.body.balance));
    test('Payment status transitions to fully paid', response.body.status === 'paid' && response.body.is_fully_paid === true, 'paid', response.body.status);

    // Verify orders table synchronized to paid
    const orderFinal = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Order table payment_status is paid', orderFinal.payment_status === 'paid', 'paid', orderFinal.payment_status);

    // Verify fully-paid notification was generated
    const fullyPaidNotif = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'order_event' AND entity_id = ?").get(`${orderId}:fully_paid`).count;
    test('Fully paid notification recorded for lead owner', fullyPaidNotif === 1, '1', String(fullyPaidNotif));

    // 14. Accounts Overview KPI Verification
    response = await request('GET', '/api/accounts/overview', null, accountsHQ);
    test('Accounts overview KPI contains accurate totals', response.status === 200 && response.body.order_value >= orderTotalAmount && response.body.fully_paid_count >= 1, 'KPIs accurate', `${response.status}/orders=${response.body.order_value}/paid=${response.body.fully_paid_count}`);

    // 15. Integration with Order Lifecycle (Confirm → 6A Approvals → Production → Dispatch → Install)
    // Order confirmation is requireTier(...APPROVAL_TIERS) = ['production', ...MANAGEMENT_TIERS];
    // a sales engineer cannot sign off an order, so this must be the production actor.
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    for (const item of ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze']) {
      await request('PATCH', `/api/orders/${orderId}/approvals/${item}`, { status: 'not_required' }, production);
    }
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Existing production handoff still works', response.status === 200 && response.body.stage === 'Production & Dispatch', 'Production & Dispatch', `${response.status}/${response.body.stage}`);

    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
      dispatch_date: '2026-09-08',
      dispatch_reference: 'DISP-PAY-001',
      dispatch_carrier: 'Safexpress',
    }, production);
    test('Existing dispatch workflow still works', response.status === 200 && response.body.dispatch_status === 'dispatched', 'dispatched', `${response.status}/${response.body.dispatch_status}`);

    await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, production);
    await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: serviceEngKA.id }, production);
    await request('POST', `/api/orders/${orderId}/installation`, { installation_date: '2026-09-15' }, production);
    await request('POST', `/api/orders/${orderId}/installation/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, serviceEngKA);
    await request('POST', `/api/orders/${orderId}/installation/sign-off`, { customer_name: 'Accounts Verifier' }, serviceEngKA);
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, { installation_notes: 'Installed and fully paid machine' }, serviceEngKA);
    test('Existing installation workflow still works', response.status === 200 && response.body.installation_status === 'completed' && response.body.stage === 'After Sales Service', 'After Sales Service', `${response.status}/${response.body.stage}`);

    // All 3 historical payment entries remain unchanged
    const finalPayments = db.prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY id ASC').all(orderId);
    test('Historical payment entries remain untouched throughout lifecycle', finalPayments.length === 3 && finalPayments[0].amount === String(payment1Amt) && finalPayments[1].amount === String(payment2Amt) && finalPayments[2].amount === String(payment3Amt), 'all 3 payments intact', `${finalPayments.length} entries`);

    // 16. Existing Source of Truth: order with null amount resolves total from linked quotation
    const fallbackQuoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare('INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(fallbackQuoteId, leadId, 'Fallback Amount Machine', '150000', 'won', salesKA.id, Date.now());
    const fallbackOrderId = db.nextSequentialId('orders', 'ORD-');
    db.prepare('INSERT INTO orders (id,lead_id,quote_id,item,amount,stage,order_date) VALUES (?,?,?,?,NULL,?,?)')
      .run(fallbackOrderId, leadId, fallbackQuoteId, 'Fallback Amount Machine', 'Order Received', Date.now());

    response = await request('GET', `/api/orders/${fallbackOrderId}`, null, salesKA);
    test('Order total resolved from linked quotation source of truth when order.amount is null', response.status === 200 && response.body.payment?.order_amount === 150000 && response.body.payment?.balance === 150000, '150000', `${response.body.payment?.order_amount}`);

    response = await request('POST', `/api/accounts/orders/${fallbackOrderId}/payments`, {
      amount: 50000,
      type: 'advance',
      payment_method: 'UPI',
    }, accountsKA);
    test('Payment against order with quotation fallback calculates balance correctly', response.status === 201 && response.body.total_paid === 50000 && response.body.balance === 100000 && response.body.status === 'partial', '100000 balance', `${response.status}/bal=${response.body.balance}`);

  } catch (err) {
    test('Harness execution', false, 'no unhandled error', `${err.name}: ${err.message}`);
  } finally {
    if (child) await tb.stopChild(child);
    if (db.stageMigrationsPromise) { try { await db.stageMigrationsPromise; } catch (_) {} }
    try { db.close(); } catch (_) {}
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + suffix); } catch (_) {}
    }
    writeReport();
    process.exitCode = results.some((r) => !r.passed) ? 1 : 0;
  }
})();

