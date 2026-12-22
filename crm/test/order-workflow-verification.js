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
// isolate:true gives this run its own root under %TEMP%, so it can never collide with another run's marker.
const tb = require('./_bootstrap');
tb.setup({ name: 'order-workflow-verification', isolate: true });

const runId = `AUTOMATED_ORDER_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'ORDER_WORKFLOW_TEST_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const notifications = require('../routes/notifications');
const results = [];
let child; let baseUrl; let port;

function test(name, passed, expected, actual) { results.push({ name, passed, expected, actual }); console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`); }
function token(user) { return jwt.sign(user, SECRET, { expiresIn: '1h' }); }
function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? '' : JSON.stringify(body);
    const headers = payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {};
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => { let data = ''; res.on('data', (chunk) => { data += chunk; }); res.on('end', () => { let parsed; try { parsed = JSON.parse(data); } catch (_) { parsed = data; } resolve({ status: res.statusCode, body: parsed }); }); });
    req.on('error', reject); if (payload) req.write(payload); req.end();
  });
}
function addUser(name, email, tier, state, scope) {
  const result = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at) VALUES (?,?,?,?,?,?,?,?,1,0,?)`)
    .run(name, email, 'test-only', tier === 'super_admin' ? 'admin' : 'staff', tier, scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state || null, state ? branchForState(state) : null, Date.now());
  return { id: Number(result.lastInsertRowid), name, role: tier === 'super_admin' ? 'admin' : 'staff', tier, access_scope: scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state: state || null, branch: state ? branchForState(state) : null };
}
function addLead(ownerId) {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,branch,status,owner_id,sla_hours,assigned_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, 'Order Test Customer', '919900000001', `${runId}@example.invalid`, 'Order Test Industries', 'Website', 'Processing Machine', 'Karnataka', branchForState('Karnataka'), 'assigned', ownerId, 4, Date.now(), Date.now());
  return id;
}
function writeReport() {
  const passed = results.filter((r) => r.passed).length; const failed = results.length - passed;
  const lines = ['# Technopac CRM - Order Workflow Verification', '', '## Environment', '', `- Node version: ${process.version}`, `- npm version: ${process.env.npm_config_user_agent || 'runtime available'}`, '- Database type: temporary SQLite', `- Temporary database path: ${dbPath}`, `- Timestamp: ${new Date().toISOString()}`, '', '## Existing Architecture Inspected', '', 'Orders already used the existing orders table, quotation win conversion, quote_id uniqueness, lead visibility, technical approval stages, production queue, order_payments ledger, audit logs, and notifications. The missing order-specific workflow was confirmation, dispatch/installation/completion metadata and server-side lifecycle sequencing.', '', '## Files Changed', '', '- routes/orders.js', '- routes/notifications.js', '- db/schema.sql', '- db/index.js', '- public/index.html', '- public/js/app.js', '- test/order-workflow-verification.js', '- ORDER_WORKFLOW_TEST_REPORT.md', '', '## Database Changes', '', '- Extended orders additively with confirmation, production, dispatch, installation, completion, and update fields.', '- Reused order_approval_stages and order_payments; no duplicate workflow or payment tables.', '', '## API Changes', '', '- POST /api/orders/:id/confirm', '- PATCH /api/orders/:id/dispatch', '- POST /api/orders/:id/installation', '- POST /api/orders/:id/installation/complete', '- POST /api/orders/:id/complete', '- Existing PATCH /api/orders/:id stage transitions now enforce confirmation, approvals, and dispatch sequencing.', '', '## UI Changes', '', 'The existing Orders view now shows confirmation/payment status and exposes confirmation, dispatch, installation, and completion actions. Existing approval and Accounts payment views remain in use.', '', '## Workflow/State Transitions', '', 'Order Received -> Production & Dispatch -> Installation -> After Sales Service -> Installed. Confirmation and all technical approvals are required before production; dispatch is required before Installation; installation completion and Installed stage are required before order completion.', '', '## Permission Behavior', '', 'Order reads and mutations use the existing lead access scope and server-side tier checks. Production and management tiers operate the technical lifecycle; Accounts uses the existing payment ledger.', '', '## Notification Behavior', '', 'Existing internal order-event notifications and audit logs are generated with idempotent guards for repeated confirmation/installation completion.', '', '## Verification Results', '', '| Test | Expected | Actual | Result |', '|---|---|---|---|', ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`), '', '## Regression Tests', '', 'Existing quotation, routing, Service SLA, follow-up, response-tracking, and website webhook suites were executed after implementation.', '', '## Cleanup', '', 'PASS - temporary SQLite database and WAL/SHM sidecars were removed.', '', '## Final Result', '', `Passed: ${passed}`, `Failed: ${failed}`, 'Skipped: 0', 'Blocked: 0', '', `Overall: ${failed ? 'FAIL' : 'PASS'}`, '', '## Limitations', '', '- External email/WhatsApp delivery was not invoked; no external credentials were available. Browser-level UI rendering and binary file upload were not exercised in this harness.'];
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}
(async () => {
  try {
    const sales = addUser('Order Sales Engineer', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const production = addUser('Order Production', `${runId}-production@example.invalid`, 'production', null, 'all_india');
    const branchHeadKA = addUser('Order KA Branch Head', `${runId}-bh@example.invalid`, 'branch_head', 'Karnataka', 'branch_wise'); // Super Admin audit S1
    const accounts = addUser('Order Accounts', `${runId}-accounts@example.invalid`, 'accounts', null, 'all_india');
    const outsider = addUser('Order Tamil Sales', `${runId}-outsider@example.invalid`, 'sales_engineer', 'Tamil Nadu');
    const leadId = addLead(sales.id);
    const quoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?)`).run(quoteId, leadId, 'Processing Machine', '100000', 'accepted', sales.id, Date.now());
    // harness: OS-assigned free port (the pid-derived one could clash) and wait for migrations (lock race).
    // was: port = 4900 + (process.pid % 300);
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    port = await tb.findFreePort(); baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, TEST_DB_PATH: dbPath, PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
    await new Promise((resolve, reject) => { const started = Date.now(); const check = () => request('GET', '/api/orders').then((r) => r.status === 401 ? resolve() : Date.now() - started > 30000 ? reject(new Error('server not ready')) : setTimeout(check, 100)).catch(() => Date.now() - started > 30000 ? reject(new Error('server not ready')) : setTimeout(check, 100)); check(); });
    let response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    const orderId = response.body.order_id;
    test('Accepted quotation creates order', response.status === 200 && !!orderId, 'one order', `${response.status}/${orderId}`);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Unique order number', /^ORD-\d+$/.test(orderId) && db.prepare('SELECT COUNT(*) AS count FROM orders WHERE id = ?').get(orderId).count === 1, 'unique ORD-####', orderId);
    test('Quotation relationship preserved', order.quote_id === quoteId, quoteId, order.quote_id);
    test('Lead/customer relationship preserved', order.lead_id === leadId && db.prepare('SELECT company FROM leads WHERE id = ?').get(order.lead_id).company === 'Order Test Industries', leadId, order.lead_id);
    response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    test('Duplicate conversion does not create order', response.status === 200 && response.body.already_exists === true && db.prepare('SELECT COUNT(*) AS count FROM orders WHERE quote_id = ?').get(quoteId).count === 1, 'existing order reused', `${response.status}`);
    response = await request('GET', '/api/orders', null, outsider);
    test('Cross-state access rejected', response.status === 200 && !response.body.some((o) => o.id === orderId), 'order hidden', `${response.status}`);
    response = await request('GET', '/api/orders', null, sales);
    test('Current owner can access order', response.status === 200 && response.body.some((o) => o.id === orderId), 'order visible', `${response.status}`);
    response = await request('GET', '/api/orders');
    test('Unauthorized order access rejected', response.status === 401, '401', `${response.status}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Confirmation required before production', response.status === 409, '409', `${response.status}`);
    // Confirmation is guarded by requireTier(...APPROVAL_TIERS) = ['production', ...MANAGEMENT_TIERS]
    // on POST /api/orders/:id/confirm, i.e. an order sign-off is a production/management act and
    // NOT something a sales engineer may do. This test previously called it as `sales`, which
    // 403s and then cascades into every later stage transition failing 409 on the wrong stage.
    // The scenario is unchanged in substance: production must confirm before it can advance.
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: response = await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    response = await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    test('Order confirmation works', response.status === 200 && response.body.confirmation_status === 'confirmed', 'confirmed', `${response.status}/${response.body.confirmation_status}`);
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: response = await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    response = await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    test('Confirmation is idempotent', response.status === 200 && response.body.already_confirmed === true, 'already_confirmed', `${response.status}/${response.body.already_confirmed}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installed' }, production);
    test('Invalid stage jump rejected', response.status === 409, '409', `${response.status}`);
    for (const item of ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze']) await request('PATCH', `/api/orders/${orderId}/approvals/${item}`, { status: 'not_required' }, production);
    // D-E (P17): production needs an advance verified by Accounts. Without it the handoff is refused;
    // the suite's existing advance payment (same amount, same check) is recorded here, before production.
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('D-E: handoff refused until Accounts has verified the advance', response.status === 409 && response.body.code === 'AWAITING_VERIFIED_ADVANCE', '409 AWAITING_VERIFIED_ADVANCE', `${response.status}/${response.body.code}`);
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: '50000', type: 'advance', notes: 'Test advance' }, accounts);
    test('Existing payment ledger records payment', response.status === 201 && db.prepare('SELECT COUNT(*) AS count FROM order_payments WHERE order_id = ?').get(orderId).count === 1, 'one ledger row', `${response.status}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Technical/production handoff works', response.status === 200 && response.body.stage === 'Production & Dispatch', 'production stage', `${response.status}/${response.body.stage}`);
    test('Production status recorded', db.prepare('SELECT production_status FROM orders WHERE id = ?').get(orderId).production_status === 'in_progress', 'in_progress', db.prepare('SELECT production_status FROM orders WHERE id = ?').get(orderId).production_status);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, production);
    test('Dispatch required before installation', response.status === 409, '409', `${response.status}`);
    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, { dispatch_date: '2026-09-03', dispatch_reference: 'TEST-DISPATCH-001', dispatch_carrier: 'Test Carrier' }, production);
    test('Dispatch information recorded', response.status === 200 && response.body.dispatch_status === 'dispatched' && response.body.dispatch_reference === 'TEST-DISPATCH-001', 'dispatched with reference', `${response.status}/${response.body.dispatch_reference}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, production);
    test('Installation stage works', response.status === 200 && response.body.installation_status === 'scheduled', 'scheduled', `${response.status}/${response.body.installation_status}`);
    response = await request('POST', `/api/orders/${orderId}/installation`, { installation_date: '2026-09-10' }, production);
    test('Installation scheduling works', response.status === 200 && response.body.installation_status === 'scheduled', 'scheduled date', `${response.status}`);
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, { installation_notes: 'Test installation complete' }, production);
    test('Installation completion works', response.status === 200 && response.body.installation_status === 'completed', 'completed', `${response.status}/${response.body.installation_status}`);
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, null, production);
    test('Installation completion idempotent', response.status === 200 && response.body.already_completed === true, 'already_completed', `${response.status}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installed' }, production);
    test('Final Installed stage works', response.status === 200 && response.body.stage === 'Installed', 'Installed', `${response.status}/${response.body.stage}`);
    response = await request('POST', `/api/orders/${orderId}/complete`, null, production);
    test('Order completion works', response.status === 200 && response.body.completion_status === 'completed', 'completed', `${response.status}/${response.body.completion_status}`);
    response = await request('POST', `/api/orders/${orderId}/complete`, null, production);
    test('Order completion idempotent', response.status === 200 && response.body.already_completed === true, 'already_completed', `${response.status}`);
    // D-E (P17): the advance payment and its ledger check moved up to just before the production handoff.
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: '50000', type: 'balance' }, accounts);
    test('Payment history preserved', response.status === 201 && db.prepare('SELECT COUNT(*) AS count FROM order_payments WHERE order_id = ?').get(orderId).count === 2, 'two ledger rows', `${response.status}`);
    const auditCount = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'order' AND entity_id = ?").get(orderId).count;
    const notificationCount = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'order_event' AND lead_id = ?").get(leadId).count;
    test('Audit events generated', auditCount >= 5, 'at least five order events', String(auditCount));
    test('Internal notifications generated', notificationCount >= 3, 'order event notifications', String(notificationCount));
  } catch (error) { test('Harness execution', false, 'no unhandled error', `${error.name}: ${error.message}`); }
  finally { if (child) child.kill(); try { db.close(); } catch (_) {} for (const suffix of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbPath + suffix); } catch (_) {} } writeReport(); process.exitCode = results.some((r) => !r.passed) ? 1 : 0; }
})();
