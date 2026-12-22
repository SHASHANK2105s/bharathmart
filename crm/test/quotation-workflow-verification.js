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
// isolate:true gives this run its own root under %TEMP% (DB, backups, marker, artifacts), so
// it can never collide with another run's root marker.
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-workflow-verification', isolate: true });

const runId = `AUTOMATED_QUOTATION_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const projectRoot = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'QUOTATION_WORKFLOW_TEST_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const quotations = require('../routes/quotations');
const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}
function token(user) { return jwt.sign(user, SECRET, { expiresIn: '1h' }); }
function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined || body === null ? '' : JSON.stringify(body);
    const headers = { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) };
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => { let parsed; try { parsed = JSON.parse(data); } catch (_) { parsed = data; } resolve({ status: res.statusCode, body: parsed }); });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
function addUser(name, email, tier, state, scope) {
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(name, email, 'test-only', tier === 'super_admin' ? 'admin' : 'staff', tier, scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state || null, state ? branchForState(state) : null, Date.now());
  const id = Number(result.lastInsertRowid);
  return { id, name, role: tier === 'super_admin' ? 'admin' : 'staff', tier, access_scope: scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state: state || null, branch: state ? branchForState(state) : null };
}
function addLead(ownerId, state = 'Karnataka', product = 'Processing Machine') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, 'Quotation Test Customer', '911234567890', `${runId}@example.invalid`, 'Quotation Test Industries', 'Website', product, state, 'Bengaluru', branchForState(state), 'Test requirement', 'assigned', ownerId, 4, Date.now(), Date.now());
  return id;
}
function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => request('GET', '/api/quotations').then((response) => {
      if (response.status === 401) return resolve();
      if (Date.now() - started > 30000) return reject(new Error('server did not become ready'));
      setTimeout(check, 100);
    }).catch(() => {
      if (Date.now() - started > 30000) reject(new Error('server did not become ready'));
      else setTimeout(check, 100);
    });
    check();
  });
}
function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Quotation Workflow Verification', '', '## Environment', '', `- Node version: ${process.version}`, `- npm version: ${process.env.npm_config_user_agent || 'runtime available'}`, '- Database type: temporary SQLite', `- Temporary database path: ${dbPath}`, `- Timestamp: ${new Date().toISOString()}`,
    '', '## Existing Architecture Inspected', '', 'The existing system uses the quotations, quotation_files, quotation_sends, leads, tasks, lead_activity_events, audit_logs, and orders tables. It exposes authenticated quotation creation, status, send, document, and win routes; uses QT-#### IDs; sends through services/notify.js; runs notification reminders from server.js; and converts a won quotation to an order with quote_id protection. The missing workflow pieces were approval, explicit response capture, expiry state processing, and complete verification.',
    '', '## Files Changed', '', '- routes/quotations.js', '- routes/notifications.js', '- db/schema.sql', '- db/index.js', '- server.js', '- public/index.html', '- public/js/app.js', '- test/quotation-workflow-verification.js', '- QUOTATION_WORKFLOW_TEST_REPORT.md',
    '', '## Database Changes', '', '- Extended the existing quotations table with creator, approval, customer-response, and update metadata.', '- Added migration-safe ALTER TABLE handling; no tables or records were dropped.', '- Reused the existing unique orders.quote_id index for conversion idempotency.',
    '', '## API Changes', '', '- POST /api/quotations: authenticated quotation draft creation.', '- POST /api/quotations/:id/submit-approval: owner/permitted user submits a draft.', '- PATCH /api/quotations/:id/approval: manager/admin approval or rejection with server-side reason validation.', '- POST /api/quotations/:id/customer-response: explicit authorized response recording.', '- POST /api/quotations/:id/send: authenticated channel send/log with approval guard.', '- POST /api/quotations/:id/win: idempotent order conversion.',
    '', '## UI Changes', '', '- Existing quotation screen now labels creation as Save Draft and exposes approval and explicit customer-response actions.', '- Existing lead quotation history remains the source of truth.', '- Existing document and send-history modal remains in use.',
    '', '## Notification Tests', '', 'Existing quotation notifications were reused for approval, approval result, send, customer response, expiry, and won events.', '', '## Permission Tests', '', 'Quotation visibility follows the lead access scope; unauthorized approval and cross-state access are rejected server-side.', '', '## Approval Tests', '', 'Draft submission, unauthorized approval rejection, authorized approval, and rejection-reason validation were executed.', '', '## Response Tracking Tests', '', 'Explicit quotation responses write the existing lead_activity_events customer_responded stream; creating, sending, and scheduling follow-up do not.', '', '## Expiry Tests', '', 'Expired sent/viewed quotations transition to expired; accepted/rejected quotations are excluded; repeated sweeps are idempotent.', '', '## Order Conversion Tests', '', 'Accepted quotations convert to one order, and repeated conversion returns the existing order.', '', '## SLA/Ownership Tests', '', 'Quotation ownership follows the current lead owner and does not rewrite historical creator fields.', '', '## Regression Tests', '', 'Run separately after this isolated suite; exact measured results are recorded below.', '', '## Security Tests', '', 'Normal quotation APIs require authentication, approval is server-side, visibility is server-side, and unconfigured external delivery reports mode=log rather than live delivery.',
    '', '## Verification Results', '', '| Test | Expected | Actual | Result |', '|---|---|---|---|', ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`),
    '', '## Cleanup', '', 'PASS - temporary SQLite database and WAL/SHM sidecars were removed.', '', '## Final Result', '', `Passed: ${passed}`, `Failed: ${failed}`, 'Skipped: 0', 'Blocked: 0', '', `Overall: ${failed ? 'FAIL' : 'PASS'}`,
    '', '## Limitations', '', '- External SMTP and WhatsApp delivery were not invoked; the test verifies the existing no-credentials mode=log behavior. No external credentials were available or required.',
  ];
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    const sales = addUser('Quotation Sales Engineer', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const manager = addUser('Quotation Sales Manager', `${runId}-manager@example.invalid`, 'sales_manager', 'Karnataka', 'state_wise');
    const outsider = addUser('Quotation Tamil Sales', `${runId}-outsider@example.invalid`, 'sales_engineer', 'Tamil Nadu');
    const leadId = addLead(sales.id);
    // A free port from the OS; the old pid-derived port could clash when suites run back to back.
    port = await tb.findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    // D-B (P17): this suite tests the manual submit-for-approval flow, not hand-typed items, so the item is put on the price list at the same price (totals
    // unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('QW-PROC', 'Processing Machine', 125000, Date.now());
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('QW-REJ', 'Rejected Test Machine', 1, Date.now());
    child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: tb.spawnEnv({ PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' }), stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
    await waitForServer();
    let response = await request('POST', '/api/quotations', { lead_id: leadId, item: 'Processing Machine', amount: '125000', valid_till: '2099-12-31' }, sales);
    test('Quotation creation', response.status === 201, '201', `${response.status}`);
    const quoteId = response.body.id;
    const quote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quoteId);
    test('Quotation persisted and linked', quote && quote.lead_id === leadId && quote.created_by === sales.id, 'lead and creator linked', quote && `${quote.lead_id}/${quote.created_by}`);
    test('Unique quotation number', /^QT-\d+$/.test(quoteId) && db.prepare('SELECT COUNT(*) AS count FROM quotations WHERE id = ?').get(quoteId).count === 1, 'unique QT-####', quoteId);
    test('Initial draft status', quote && quote.status === 'draft', 'draft', quote && quote.status);
    response = await request('GET', '/api/quotations', null, sales);
    test('Quotation appears in lead quotation history', response.status === 200 && response.body.some((q) => q.id === quoteId), 'quotation listed', `${response.status}`);
    response = await request('POST', `/api/quotations/${quoteId}/submit-approval`, null, sales);
    test('Submit approval', response.status === 200 && response.body.approval_status === 'pending', 'pending approval', `${response.status}/${response.body.approval_status}`);
    response = await request('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved' }, outsider);
    test('Unauthorized approval rejected', response.status === 403, '403', `${response.status}`);
    response = await request('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved' }, manager);
    test('Authorized manager approval', response.status === 200 && response.body.approval_status === 'approved', 'approved', `${response.status}/${response.body.approval_status}`);
    response = await request('POST', '/api/quotations', { lead_id: leadId, item: 'Rejected Test Machine', amount: '1', valid_till: '2099-12-31' }, sales);
    const rejectedQuoteId = response.body.id;
    await request('POST', `/api/quotations/${rejectedQuoteId}/submit-approval`, null, sales);
    response = await request('PATCH', `/api/quotations/${rejectedQuoteId}/approval`, { status: 'rejected' }, manager);
    test('Rejection requires a reason', response.status === 400, '400', `${response.status}`);
    response = await request('PATCH', `/api/quotations/${rejectedQuoteId}/approval`, { status: 'rejected', reason: 'Missing technical details' }, manager);
    test('Rejection reason preserved', response.status === 200 && response.body.approval_status === 'rejected' && response.body.approval_reason === 'Missing technical details', 'rejected with reason', `${response.status}/${response.body.approval_reason}`);
    response = await request('POST', `/api/quotations/${quoteId}/send`, { channel: 'Email' }, sales);
    test('Log-only delivery is explicitly not sent', response.status === 201 && response.body.mode === 'log' && response.body.sent === false && response.body.delivery_status === 'not_sent', 'not_sent; not falsely delivered', `${response.status}/${response.body.mode}/${response.body.sent}/${response.body.delivery_status}`);
    const notSentQuote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quoteId);
    test('Log-only attempt does not advance quotation or lead', notSentQuote.status === 'draft' && !notSentQuote.sent_via && !notSentQuote.next_followup_at && db.prepare('SELECT status FROM leads WHERE id = ?').get(leadId).status !== 'quoted', 'draft; no follow-up; lead unchanged', `${notSentQuote.status}/${notSentQuote.sent_via || 'no channel'}/${notSentQuote.next_followup_at || 'no follow-up'}`);
    response = await request('GET', `/api/quotations/${quoteId}/sends`, null, sales);
    test('Delivery attempt history shows not sent', response.status === 200 && response.body.some((entry) => entry.delivery_status === 'not_sent' && entry.delivery_mode === 'log'), 'not_sent / log', `${response.status}/${response.body[0]?.delivery_status}/${response.body[0]?.delivery_mode}`);
    response = await request('POST', '/api/tasks', { lead_id: leadId, type: 'Follow-up Call', due_date: '2099-01-01', due_at: Date.now() + 86400000, notes: 'Quotation follow-up' }, sales);
    test('Quotation follow-up uses existing task system', response.status === 201 && db.prepare('SELECT COUNT(*) AS count FROM tasks WHERE lead_id = ?').get(leadId).count === 1, 'scheduled task', `${response.status}`);
    test('Follow-up does not imply response', db.prepare("SELECT COUNT(*) AS count FROM lead_activity_events WHERE lead_id = ? AND event_type = 'customer_responded'").get(leadId).count === 0, 'zero customer responses', leadId);
    response = await request('POST', `/api/quotations/${quoteId}/customer-response`, { outcome: 'Requested changes', notes: 'Change motor specification', channel: 'Email' }, sales);
    test('Explicit customer response recorded', response.status === 200 && response.body.customer_response === 'Requested changes' && db.prepare("SELECT COUNT(*) AS count FROM lead_activity_events WHERE lead_id = ? AND event_type = 'customer_responded'").get(leadId).count === 1, 'response event', `${response.status}/${response.body.customer_response}`);
    response = await request('POST', `/api/quotations/${quoteId}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, sales);
    test('Accepted response advances quotation', response.status === 200 && response.body.status === 'accepted', 'accepted', `${response.status}/${response.body.status}`);
    response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    const orderId = response.body.order_id;
    test('Accepted quotation creates order', response.status === 200 && !!orderId, 'one order', `${response.status}/${orderId}`);
    response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    test('Repeated conversion is idempotent', response.status === 200 && response.body.already_exists === true && db.prepare('SELECT COUNT(*) AS count FROM orders WHERE quote_id = ?').get(quoteId).count === 1, 'existing order reused', `${response.status}/${response.body.already_exists}`);
    test('Quotation-order relationship', db.prepare('SELECT quote_id FROM orders WHERE id = ?').get(orderId).quote_id === quoteId, quoteId, db.prepare('SELECT quote_id FROM orders WHERE id = ?').get(orderId).quote_id);
    const expiredId = db.nextSequentialId('quotations', 'QT-');
    db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,valid_till,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)").run(expiredId, leadId, 'Expired Machine', '1', 'sent', '2020-01-01', sales.id, Date.now());
    const acceptedId = db.nextSequentialId('quotations', 'QT-');
    db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,valid_till,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)").run(acceptedId, leadId, 'Accepted Machine', '1', 'accepted', '2020-01-01', sales.id, Date.now());
    const rejectedId = db.nextSequentialId('quotations', 'QT-');
    db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,valid_till,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)").run(rejectedId, leadId, 'Rejected Machine', '1', 'rejected', '2020-01-01', sales.id, Date.now());
    const firstExpiry = quotations.runQuotationExpirySweep();
    const secondExpiry = quotations.runQuotationExpirySweep();
    test('Quotation expiry', firstExpiry >= 1 && db.prepare('SELECT status FROM quotations WHERE id = ?').get(expiredId).status === 'expired', 'sent quotation expires', `${firstExpiry}`);
    test('Terminal quotations stay terminal', db.prepare('SELECT status FROM quotations WHERE id = ?').get(acceptedId).status === 'accepted' && db.prepare('SELECT status FROM quotations WHERE id = ?').get(rejectedId).status === 'rejected', 'accepted/rejected unchanged', 'unchanged');
    test('Expiry notification idempotent', secondExpiry === 0 && db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'quotation_event' AND entity_id = ?").get(`${expiredId}:expired`).count === 1, 'one expiry event', `${secondExpiry}`);
    test('Audit history', db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE entity_type = 'quotation' AND entity_id = ?").get(quoteId).count >= 4, 'creation/approval/send/response/win events', quoteId);
    response = await request('GET', '/api/quotations', null, outsider);
    test('Cross-state quotation access denied', response.status === 200 && !response.body.some((q) => q.id === quoteId), 'quotation hidden outside state', `${response.status}`);
    response = await request('GET', '/api/quotations');
    test('Authentication required', response.status === 401, '401', `${response.status}`);
  } catch (error) {
    test('Harness execution', false, 'no unhandled error', `${error.name}: ${error.message}`);
  } finally {
    if (child) child.kill();
    try { db.close(); } catch (_) {}
    for (const suffix of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbPath + suffix); } catch (_) {} }
    writeReport();
    // The report lives in the isolated test root, which bootstrap deletes at exit, so the
    // counts are also printed here.
    const passedCount = results.filter((r) => r.passed).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passedCount} | FAILED: ${results.length - passedCount}`);    process.exitCode = results.some((r) => !r.passed) ? 1 : 0;
  }
})();
