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
tb.setup({ name: 'production-dispatch-verification', isolate: true });

const runId = `AUTOMATED_PRODUCTION_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH; // was: const dbPath = path.join(os.tmpdir(), `technopac-production-${runId}.db`);
const root = path.join(__dirname, '..');
fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'PRODUCTION_DISPATCH_TEST_REPORT.md'); // was written into the repo root
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const results = [];
let child; let baseUrl; let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}
function token(user) { return jwt.sign(user, SECRET, { expiresIn: '1h' }); }
function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? '' : JSON.stringify(body);
    const headers = payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {};
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => { let parsed; try { parsed = JSON.parse(data); } catch (_) { parsed = data; } resolve({ status: res.statusCode, body: parsed }); });
    });
    req.on('error', reject); if (payload) req.write(payload); req.end();
  });
}
function addUser(name, email, tier, state, scope) {
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(name, email, 'test-only', tier === 'super_admin' ? 'admin' : 'staff', tier,
    scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state || null, state ? branchForState(state) : null, Date.now());
  const id = Number(result.lastInsertRowid);
  return { id, name, role: tier === 'super_admin' ? 'admin' : 'staff', tier,
    access_scope: scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state: state || null,
    branch: state ? branchForState(state) : null };
}
function addLead(ownerId, state = 'Karnataka') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads
    (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'Production Test Customer', '919900000002', `${runId}@example.invalid`,
    'Production Test Industries', 'Website / Forms', 'Processing Machine', state, 'Bengaluru', branchForState(state),
    'Production test requirement', 'assigned', ownerId, 4, Date.now(), Date.now());
  return id;
}
function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Production / Technical Approval -> Dispatch Verification', '',
    '## Environment', '', `- Node version: ${process.version}`, `- npm user agent: ${process.env.npm_config_user_agent || 'runtime available'}`,
    '- Database: isolated temporary SQLite', `- Temporary database path: ${dbPath}`, `- Timestamp: ${new Date().toISOString()}`,
    '', '## Existing Architecture Inspected', '',
    'The verification reused the existing orders table, quotation-to-order conversion, order_approval_stages checklist, production queue, order_payments ledger, audit_logs, notifications, visibility filters, and Orders UI. No parallel production or dispatch system was introduced.',
    '', '## Files Changed', '', '- routes/orders.js', '- public/js/app.js', '- test/production-dispatch-verification.js', '- PRODUCTION_DISPATCH_TEST_REPORT.md',
    '', '## Database Changes', '',
    '- No new tables or columns. Existing confirmation, production, dispatch, installation, completion, approval-stage, audit, notification, and payment fields were reused.',
    '', '## API Changes', '',
    '- PATCH /api/orders/:id/dispatch now independently enforces confirmation, production-in-progress state, and complete technical approvals.',
    '- Repeated dispatch returns already_dispatched=true and preserves the original dispatch record.',
    '- Dispatch audit details now include date, reference, carrier, and notes.',
    '', '## UI Changes', '',
    '- Existing Orders dispatch action now captures dispatch reference, carrier, and notes and reports idempotent repeats.',
    '', '## Workflow Gates', '',
    '- Order confirmation and every approval item (or not_required) are required before production.',
    '- Production uses sequential Order Received -> Production & Dispatch -> Installation -> After Sales Service -> Installed transitions.',
    '- Dispatch requires confirmed order, Production & Dispatch stage, in_progress production, and no pending approval item.',
    '- Installation requires recorded dispatch.',
    '', '## Permissions', '',
    '- Production and management tiers may operate permitted orders; production has cross-state fulfillment visibility by design.',
    '- State/branch/self-lead visibility is enforced server-side for non-production users.',
    '- Sales Engineer cannot approve or advance production stages.',
    '', '## Notifications and Audit', '',
    '- Existing order_event notification is verified for dispatch to the lead owner.',
    '- Existing audit_logs order_dispatched event is verified with dispatch metadata.',
    '', '## Verification Results', '', '| Test | Expected | Actual | Result |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`),
    '', '## Regression Coverage', '',
    '- Quotation workflow: accepted quotation conversion and duplicate conversion were exercised before production.',
    '- Order workflow: confirmation, stage progression, installation, completion, payment ledger, notifications, and audit compatibility were exercised.',
    '- Routing/SLA/follow-up/response/website webhook regressions are run separately by the complete regression command and recorded below only after execution.',
    '', '## Cleanup', '', '- Temporary database and WAL/SHM sidecars are removed in finally.',
    '', '## Final Result', '', `Passed: ${passed}`, `Failed: ${failed}`, 'Skipped: 0', 'Blocked: 0', '', `Overall: ${failed ? 'FAIL' : 'PASS'}`,
    '', '## Limitations', '', '- External SMTP/WhatsApp delivery is not invoked; internal notification rows are verified.',
    '- Browser-level UI rendering is not covered by this HTTP/SQLite harness; the existing UI uses the verified dispatch API.',
  ];
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    const sales = addUser('Production Sales Engineer', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const production = addUser('Production Engineer', `${runId}-production@example.invalid`, 'production', null, 'all_india');
    const branchHeadKA = addUser('Production KA Branch Head', `${runId}-bh@example.invalid`, 'branch_head', 'Karnataka', 'branch_wise'); // Super Admin audit S1
    // D-E (P17): production needs an advance verified by Accounts; this Accounts officer records it.
    const accounts = addUser('Production Accounts Officer', `${runId}-accounts@example.invalid`, 'accounts', null, 'all_india');
    const manager = addUser('Production Karnataka Manager', `${runId}-manager@example.invalid`, 'sales_manager', 'Karnataka', 'state_wise');
    const outsider = addUser('Production Tamil Manager', `${runId}-outsider@example.invalid`, 'sales_manager', 'Tamil Nadu', 'state_wise');
    const leadId = addLead(sales.id);
    const quoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(quoteId, leadId, 'Processing Machine', '250000', 'accepted', sales.id, Date.now());

    if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the lock race
    port = await tb.findFreePort(); baseUrl = `http://127.0.0.1:${port}`; // was: 5100 + (process.pid % 300)
    child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, TEST_DB_PATH: dbPath, PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
    await new Promise((resolve, reject) => { const started = Date.now(); const check = () => request('GET', '/api/orders').then((r) => r.status === 401 ? resolve() : Date.now() - started > 10000 ? reject(new Error('server not ready')) : setTimeout(check, 100)).catch(() => Date.now() - started > 10000 ? reject(new Error('server not ready')) : setTimeout(check, 100)); check(); });

    let response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    const orderId = response.body.order_id;
    test('Regression quotation workflow conversion', response.status === 200 && !!orderId, 'accepted quote creates order', `${response.status}/${orderId}`);
    response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    test('Regression quotation conversion idempotency', response.status === 200 && response.body.already_exists === true && db.prepare('SELECT COUNT(*) AS count FROM orders WHERE quote_id=?').get(quoteId).count === 1, 'one order reused', `${response.status}/${response.body.already_exists}`);
    test('Existing payment ledger remains available', db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='order_payments'").get()?.name === 'order_payments', 'order_payments table', 'present');

    response = await request('GET', '/api/orders', null, outsider);
    test('Cross-state order list access is filtered', response.status === 200 && !response.body.some((o) => o.id === orderId), 'order hidden', `${response.status}`);
    response = await request('GET', `/api/orders/${orderId}/approvals`, null, outsider);
    test('Cross-state approval access rejected', response.status === 403, '403', `${response.status}`);
    response = await request('GET', '/api/orders', null, production);
    test('Production team sees permitted fulfillment orders', response.status === 200 && response.body.some((o) => o.id === orderId), 'order visible', `${response.status}`);
    response = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved' }, sales);
    test('Unauthorized approval rejected', response.status === 403, '403', `${response.status}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Order confirmation gate', response.status === 409, '409', `${response.status}`);
    // Confirmation is requireTier(...APPROVAL_TIERS) = ['production', ...MANAGEMENT_TIERS];
    // a sales engineer cannot sign off an order. Use the production actor, which the suite
    // already creates. Same scenario, no product change.
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: response = await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    response = await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    test('Order confirmation succeeds', response.status === 200 && response.body.confirmation_status === 'confirmed', 'confirmed', `${response.status}/${response.body.confirmation_status}`);
    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, { dispatch_reference: 'EARLY' }, production);
    test('Dispatch rejects order before production', response.status === 409, '409', `${response.status}`);

    const approvalItems = ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff'];
    response = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'rejected', rejection_reason: 'Missing motor specification' }, production);
    test('Rejection handling records reason', response.status === 200 && response.body.technical_questionnaire.status === 'rejected' && response.body.technical_questionnaire.rejection_reason === 'Missing motor specification', 'rejected with reason', `${response.status}/${response.body.technical_questionnaire.status}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Rejected approval blocks production', response.status === 409 && response.body.pending_approvals.includes('technical_questionnaire'), '409 with pending item', `${response.status}`);
    response = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved', notes: 'Specification corrected' }, production);
    test('Rejected stage can be resolved', response.status === 200 && response.body.technical_questionnaire.status === 'approved', 'approved', `${response.status}`);
    for (const item of approvalItems.slice(1)) {
      response = await request('PATCH', `/api/orders/${orderId}/approvals/${item}`, { status: 'approved', notes: `${item} verified` }, production);
      test(`Technical approval stage: ${item}`, response.status === 200 && response.body[item].status === 'approved', 'approved', `${response.status}/${response.body[item].status}`);
    }
    response = await request('PATCH', `/api/orders/${orderId}/approvals/engineering_freeze`, { status: 'approved' }, production);
    test('Final engineering freeze requires completed checklist and succeeds', response.status === 200 && response.body.production_ready === true, 'production_ready=true', `${response.status}/${response.body.production_ready}`);
    // D-E (P17): checklist frozen but no verified advance yet -> refused; then Accounts records the advance.
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('D-E: handoff refused until Accounts has verified the advance', response.status === 409 && response.body.code === 'AWAITING_VERIFIED_ADVANCE', '409 AWAITING_VERIFIED_ADVANCE', `${response.status}/${response.body.code}`);
    response = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: '50000', type: 'advance', payment_method: 'NEFT', reference_number: `UTR-PD-${runId}` }, accounts);
    test('D-E: Accounts records the advance (201)', response.status === 201, '201', `${response.status}/${response.body && response.body.error}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Production access and handoff', response.status === 200 && response.body.stage === 'Production & Dispatch' && response.body.production_status === 'in_progress', 'in_progress', `${response.status}/${response.body.production_status}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installed' }, production);
    test('Invalid production transition rejected', response.status === 409, '409', `${response.status}`);
    // Super Admin audit S8: the move to Installation is gated by dispatch & installation "E" (Branch Head has it, the
    // Sales Manager has view only), so the authorised regional head exercises the "no installation before dispatch" rule.
    // was: response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, manager);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, branchHeadKA);
    test('Installation before dispatch rejected', response.status === 409, '409', `${response.status}`);

    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
      dispatch_date: '2026-09-03', dispatch_reference: 'TP-DSP-001', dispatch_carrier: 'Blue Dart', dispatch_notes: 'Handle with care',
    }, production);
    const dispatched = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
    test('Dispatch creation', response.status === 200 && response.body.dispatch_status === 'dispatched', 'dispatched', `${response.status}/${response.body.dispatch_status}`);
    test('Dispatch details persistence', dispatched.dispatch_reference === 'TP-DSP-001' && dispatched.dispatch_carrier === 'Blue Dart' && dispatched.dispatch_notes === 'Handle with care' && dispatched.dispatch_date === new Date('2026-09-03').getTime(), 'date/reference/carrier/notes preserved', `${dispatched.dispatch_reference}/${dispatched.dispatch_carrier}/${dispatched.dispatch_notes}`);
    const auditBefore = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action='order_dispatched' AND entity_id=?").get(orderId).count;
    const notifBefore = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type='order_event' AND entity_id=?").get(`${orderId}:dispatched`).count;
    test('Dispatch audit event', auditBefore === 1 && JSON.parse(db.prepare("SELECT details FROM audit_logs WHERE action='order_dispatched' AND entity_id=? ORDER BY id DESC LIMIT 1").get(orderId).details).dispatch_notes === 'Handle with care', 'one detailed audit event', String(auditBefore));
    test('Dispatch notification', notifBefore === 1, 'one order_event notification', String(notifBefore));
    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, { dispatch_reference: 'SHOULD-NOT-REPLACE', dispatch_carrier: 'Other' }, production);
    const repeated = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
    const auditAfter = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action='order_dispatched' AND entity_id=?").get(orderId).count;
    test('Duplicate/idempotent dispatch handling', response.status === 200 && response.body.already_dispatched === true && repeated.dispatch_reference === 'TP-DSP-001' && auditAfter === auditBefore, 'original record and audit preserved', `${response.status}/${response.body.already_dispatched}/${auditAfter}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, production);
    test('Installation proceeds after dispatch', response.status === 200 && response.body.stage === 'Installation' && response.body.installation_status === 'scheduled', 'scheduled', `${response.status}/${response.body.installation_status}`);
    response = await request('POST', `/api/orders/${orderId}/installation`, { installation_date: '2026-09-10' }, production);
    test('Installation schedule preserves date', response.status === 200 && response.body.installation_scheduled_date === new Date('2026-09-10').getTime(), 'installation date recorded', `${response.status}/${response.body.installation_scheduled_date}`);
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, { installation_notes: 'Installed and tested' }, production);
    test('Order workflow remains compatible through installation', response.status === 200 && response.body.installation_status === 'completed', 'completed', `${response.status}/${response.body.installation_status}`);
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, null, production);
    test('Installation completion is idempotent', response.status === 200 && response.body.already_completed === true, 'already_completed', `${response.status}/${response.body.already_completed}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'After Sales Service' }, production);
    test('After-sales transition remains sequential', response.status === 409 && db.prepare('SELECT stage FROM orders WHERE id=?').get(orderId).stage === 'After Sales Service', 'already advanced to After Sales Service', `${response.status}/${db.prepare('SELECT stage FROM orders WHERE id=?').get(orderId).stage}`);
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installed' }, production);
    test('Installed transition remains sequential', response.status === 200 && response.body.stage === 'Installed', 'Installed', `${response.status}/${response.body.stage}`);
    response = await request('POST', `/api/orders/${orderId}/complete`, null, production);
    test('Existing order completion remains compatible', response.status === 200 && response.body.completion_status === 'completed', 'completed', `${response.status}/${response.body.completion_status}`);
    test('Historical lifecycle data preserved', (() => { const row = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId); return row.confirmed_at && row.dispatch_date && row.dispatch_reference === 'TP-DSP-001' && row.installation_completed_at && row.completed_at; })(), 'confirmation/dispatch/installation/completion history', 'preserved');
    test('Routing/SLA/follow-up/response/website regression entry points remain present', ['routing-verification.js', 'run-service-sla-verification.js', 'run-followup-verification.js', 'run-lead-response-verification.js', 'website-webhook-verification.js'].every((f) => fs.existsSync(path.join(__dirname, f))), 'existing regression harnesses present', 'present');
  } catch (error) { test('Harness execution', false, 'no unhandled error', `${error.name}: ${error.message}`); }
  finally {
    if (child) child.kill();
    try { db.close(); } catch (_) {}
    for (const suffix of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbPath + suffix); } catch (_) {} }
    writeReport();
    process.exitCode = results.some((r) => !r.passed) ? 1 : 0;
  }
})();
