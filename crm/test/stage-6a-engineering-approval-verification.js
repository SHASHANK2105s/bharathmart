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
// isolate:true gives this run its own root under %TEMP% (DB, backups, marker, artifacts).
const tb = require('./_bootstrap');
tb.setup({ name: 'stage-6a-engineering-approval-verification', isolate: true });

const runId = `AUTOMATED_STAGE6A_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'STAGE_6A_ENGINEERING_APPROVAL_TEST_REPORT.md');
// Approval-file uploads go to this run's own folder, never the real uploads/ tree.
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');
const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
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

function request(method, route, body, user, customHeaders = {}) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = { ...customHeaders };
    if (body != null && !(body instanceof Buffer)) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    } else if (body instanceof Buffer) {
      payload = body;
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope) {
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(
    name, email, 'test-only', tier === 'super_admin' ? 'admin' : 'staff', tier,
    scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state || null, state ? branchForState(state) : null, Date.now()
  );
  const id = Number(result.lastInsertRowid);
  return {
    id, name, role: tier === 'super_admin' ? 'admin' : 'staff', tier,
    access_scope: scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'), state: state || null,
    branch: state ? branchForState(state) : null,
  };
}

function addLead(ownerId, state = 'Karnataka') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads
    (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, 'Technopac Packaging Client', '919888800001', `${runId}@client.com`,
    'Hindustan Spices Ltd', 'Website / Forms', 'Vertical Form Fill Seal', state, 'Bengaluru', branchForState(state),
    'Complete automated packaging line requirement', 'assigned', ownerId, 4, Date.now(), Date.now()
  );
  return id;
}

function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Stage 6A: Post-Order Technical Approval / Engineering Freeze Verification',
    '',
    '## Environment',
    '',
    `- Node version: ${process.version}`,
    `- Database: isolated temporary SQLite (${dbPath})`,
    `- Run ID: ${runId}`,
    `- Timestamp: ${new Date().toISOString()}`,
    '',
    '## Verified Workflow Architecture',
    '',
    'The test suite verified the end-to-end 7-stage engineering sign-off pipeline:',
    '1. Detailed Technical Questionnaire (`technical_questionnaire`)',
    '2. Machine Approval Sheet (`machine_approval`)',
    '3. Layout Approval (`layout_approval`)',
    '4. Utility Confirmation (`utility_confirmation`)',
    '5. Drawing Approval (`drawing_approval`)',
    '6. Customer Sign-Off (`customer_signoff`)',
    '7. Final Engineering Freeze (`engineering_freeze`)',
    '',
    '## Key Verification Areas Covered',
    '',
    '1. Pre-Sales TIDS Linkage to Post-Order Engineering Approval',
    '2. Role-Based Access Control (Frontline sales/service/accounts blocked with 403; Production/Management permitted)',
    '3. Premature Freeze Gating (Blocked until all 6 prior stages are approved or not_required)',
    '4. Rejection Handling (Mandatory rejection reason, rejection audit, blocked production, resubmission)',
    '5. Document Upload Whitelisting and Management',
    '6. Final Engineering Freeze Lock and production readiness',
    '7. Controlled Reopen workflow (Management-only authorization with required reason)',
    '8. Production Release gating (Production & Dispatch blocked until frozen)',
    '',
    '## Verification Results',
    '',
    '| Test Name | Expected | Actual | Result |',
    '|---|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`),
    '',
    '## Final Summary',
    '',
    `- Total Tests: ${results.length}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    `- Status: ${failed === 0 ? 'SUCCESS' : 'FAILURE'}`,
  ];
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    const sales = addUser('Sales Engineer', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const service = addUser('Service Engineer', `${runId}-service@example.invalid`, 'service_engineer', 'Karnataka');
    const accounts = addUser('Accounts Staff', `${runId}-accounts@example.invalid`, 'accounts', 'Karnataka');
    // D-E (P17): an all-India Accounts officer records the verified advance (the user above stays as the 403 fixture).
    const accountsAllIndia = addUser('Accounts Officer', `${runId}-accounts-ai@example.invalid`, 'accounts', null, 'all_india');
    const production = addUser('Senior Production Engineer', `${runId}-prod@example.invalid`, 'production', null, 'all_india');
    const branchHeadKA = addUser('Karnataka Branch Head', `${runId}-bh@example.invalid`, 'branch_head', 'Karnataka', 'branch_wise'); // Super Admin audit S1
    const manager = addUser('Karnataka State Manager', `${runId}-manager@example.invalid`, 'sales_manager', 'Karnataka', 'state_wise');
    const outsider = addUser('Tamil Nadu Manager', `${runId}-outsider@example.invalid`, 'sales_manager', 'Tamil Nadu', 'state_wise');

    const leadId = addLead(sales.id);

    // 1. Create Pre-Sales Technical Input Data Sheet (TIDS) in technical_data
    const tidsResult = db.prepare(`INSERT INTO technical_data
      (lead_id, requirement_form, technical_input, product_sample_details, pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec, compressed_air, plant_layout_note, status, updated_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`).run(
      leadId,
      'High speed automated packaging line for spices',
      'Continuous motion VFFS machine with servo auger filler',
      'Chilli Powder 500g (Bulk Density 0.6 g/cc)',
      'Center Seal Pillow Pouch',
      '500g',
      '60 PPM',
      'Pneumatic Heat Seal',
      '415V 3-Phase 5kW',
      '6 bar 12 CFM',
      'Layout requires 4m clearance height',
      sales.id,
      Date.now(),
      Date.now()
    );
    const tidsId = Number(tidsResult.lastInsertRowid);

    // 2. Create Quotation linked to TIDS
    const quoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare(`INSERT INTO quotations (id,lead_id,technical_data_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(quoteId, leadId, tidsId, 'High Speed VFFS Chilli Packaging Machine', '1250000', 'accepted', sales.id, Date.now());

    port = 5200 + (process.pid % 300);
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: tb.spawnEnv({ PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => request('GET', '/api/orders').then((r) => {
        if (r.status === 401) resolve();
        else if (Date.now() - started > 90000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      }).catch(() => {
        if (Date.now() - started > 90000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      });
      check();
    });

    // 3. Convert Won Quotation to Order
    let res = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    const orderId = res.body.order_id;
    test('Quotation win converts to order with linked TIDS', res.status === 200 && !!orderId, 'order created', `${res.status}/${orderId}`);

    const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Order has technical_data_id matching TIDS', orderRow.technical_data_id === tidsId, `${tidsId}`, `${orderRow.technical_data_id}`);
    test('Order technical_approval_status defaults to pending', orderRow.technical_approval_status === 'pending', 'pending', `${orderRow.technical_approval_status}`);

    // 4. Scope and Access Check
    res = await request('GET', `/api/orders/${orderId}/approvals`, null, outsider);
    test('Cross-state outsider gets 403 on order approvals', res.status === 403, '403', `${res.status}`);

    res = await request('GET', `/api/orders/${orderId}/approvals`, null, production);
    test('Production user gets 200 with 7 stages', res.status === 200 && res.body.technical_questionnaire && res.body.machine_approval && res.body.layout_approval && res.body.utility_confirmation && res.body.drawing_approval && res.body.customer_signoff && res.body.engineering_freeze, 'all 7 stages returned', 'all present');
    test('Approvals endpoint embeds linked technical_data', res.body.technical_data && res.body.technical_data.pouch_type === 'Center Seal Pillow Pouch' && res.body.technical_data.speed_ppm === '60 PPM', 'Center Seal Pillow Pouch, 60 PPM', `${res.body.technical_data?.pouch_type}, ${res.body.technical_data?.speed_ppm}`);

    // 5. RBAC Restrictions for stage approvals
    res = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved' }, sales);
    test('Sales Engineer cannot approve stages (403)', res.status === 403, '403', `${res.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved' }, service);
    test('Service Engineer cannot approve stages (403)', res.status === 403, '403', `${res.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved' }, accounts);
    test('Accounts Staff cannot approve stages (403)', res.status === 403, '403', `${res.status}`);

    // 6. Premature Freeze Gate
    res = await request('PATCH', `/api/orders/${orderId}/approvals/engineering_freeze`, { status: 'approved' }, production);
    test('Premature freeze blocked with 409 Conflict', res.status === 409 && Array.isArray(res.body.pending_approvals) && res.body.pending_approvals.length === 6, '409 with 6 pending stages', `${res.status} pending=${res.body.pending_approvals?.length}`);

    // 7. Stage 1: Detailed Technical Questionnaire
    res = await request('PATCH', `/api/orders/${orderId}/approvals/technical_questionnaire`, { status: 'approved', notes: 'Packaging speed and dimensions verified with customer' }, production);
    test('Stage 1 (technical_questionnaire) approved', res.status === 200 && res.body.technical_questionnaire.status === 'approved' && res.body.technical_questionnaire.approved_by_name === 'Senior Production Engineer', 'approved by Senior Production Engineer', `${res.body.technical_questionnaire.status}/${res.body.technical_questionnaire.approved_by_name}`);

    // Verify order technical_approval_status transitioned to in_progress
    const orderProg = db.prepare('SELECT technical_approval_status FROM orders WHERE id = ?').get(orderId);
    test('Order technical_approval_status transitions to in_progress', orderProg.technical_approval_status === 'in_progress', 'in_progress', `${orderProg.technical_approval_status}`);

    // 8. Stage 2: Machine Approval Sheet — test Rejection & Resubmission
    res = await request('PATCH', `/api/orders/${orderId}/approvals/machine_approval`, { status: 'rejected' }, production);
    test('Rejection without reason returns 400', res.status === 400, '400', `${res.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/machine_approval`, { status: 'rejected', rejection_reason: 'Sealing jaw mechanism requires pneumatic actuator modification' }, production);
    test('Stage 2 rejected with mandatory reason', res.status === 200 && res.body.machine_approval.status === 'rejected' && res.body.machine_approval.rejection_reason.includes('pneumatic actuator'), 'rejected with reason', `${res.body.machine_approval.status}`);

    const orderRej = db.prepare('SELECT technical_approval_status FROM orders WHERE id = ?').get(orderId);
    test('Order technical_approval_status updates to rejected', orderRej.technical_approval_status === 'rejected', 'rejected', `${orderRej.technical_approval_status}`);

    // Re-approve Stage 2 after engineering correction
    res = await request('PATCH', `/api/orders/${orderId}/approvals/machine_approval`, { status: 'approved', notes: 'Pneumatic actuator integrated and validated' }, production);
    test('Stage 2 resolved and approved', res.status === 200 && res.body.machine_approval.status === 'approved', 'approved', `${res.body.machine_approval.status}`);

    // 9. Document Upload & Security on Stage 3 (Layout Approval)
    const boundary = '----WebKitFormBoundaryStage6ATest';
    const invalidFileContent = Buffer.from('malicious script');
    const invalidBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="exploit.exe"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      invalidFileContent,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    res = await request('POST', `/api/orders/${orderId}/approvals/layout_approval/files`, invalidBody, production, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': invalidBody.length,
    });
    test('Disallowed file extension (.exe) rejected with 400', res.status === 400 && String(res.body.error).includes('Invalid file type'), '400 invalid file type', `${res.status}: ${res.body.error}`);

    const validDwgContent = Buffer.from('DWG simulation binary data for packaging plant layout');
    const validBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="plant_layout_v2.dwg"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      validDwgContent,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    res = await request('POST', `/api/orders/${orderId}/approvals/layout_approval/files`, validBody, production, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': validBody.length,
    });
    const fileId = res.body.id;
    test('Allowed file extension (.dwg) accepted with 201', res.status === 201 && !!fileId, '201 with file id', `${res.status}/id=${fileId}`);

    // Verify file is visible in GET approvals
    res = await request('GET', `/api/orders/${orderId}/approvals`, null, production);
    test('Layout approval stage contains uploaded file', res.body.layout_approval.files && res.body.layout_approval.files.some((f) => f.original_name === 'plant_layout_v2.dwg'), 'plant_layout_v2.dwg present', 'present');

    // 10. Approve Stage 3, Stage 4, Stage 5, Stage 6
    res = await request('PATCH', `/api/orders/${orderId}/approvals/layout_approval`, { status: 'approved', notes: 'Plant floor layout cleared for installation' }, production);
    test('Stage 3 (layout_approval) approved', res.status === 200 && res.body.layout_approval.status === 'approved', 'approved', `${res.body.layout_approval.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/utility_confirmation`, { status: 'approved', notes: 'Power (415V) and Air (6 bar) confirmed at customer site' }, production);
    test('Stage 4 (utility_confirmation) approved', res.status === 200 && res.body.utility_confirmation.status === 'approved', 'approved', `${res.body.utility_confirmation.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/drawing_approval`, { status: 'approved', notes: 'GA drawings and electrical schematics approved' }, production);
    test('Stage 5 (drawing_approval) approved', res.status === 200 && res.body.drawing_approval.status === 'approved', 'approved', `${res.body.drawing_approval.status}`);

    res = await request('PATCH', `/api/orders/${orderId}/approvals/customer_signoff`, { status: 'approved', notes: 'Signed acceptance sheet received from Hindustan Spices Ltd' }, production);
    test('Stage 6 (customer_signoff) approved', res.status === 200 && res.body.customer_signoff.status === 'approved', 'approved', `${res.body.customer_signoff.status}`);

    // 11. Confirm Order and check Production Gating
    // Order confirmation is requireTier(...APPROVAL_TIERS) = ['production', ...MANAGEMENT_TIERS];
    // a sales engineer cannot sign off an order, so this must be the production actor.
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    res = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Advancing stage before Engineering Freeze blocked (409)', res.status === 409 && String(res.body.error).includes('Post-order technical approvals are still pending'), '409 blocked before freeze', `${res.status}: ${res.body.error}`);

    // 12. Stage 7: Final Engineering Freeze
    res = await request('PATCH', `/api/orders/${orderId}/approvals/engineering_freeze`, { status: 'approved', notes: 'All engineering approvals complete. Specifications locked.' }, production);
    test('Stage 7 (engineering_freeze) approved successfully', res.status === 200 && res.body.production_ready === true && res.body.engineering_freeze.status === 'approved', 'production_ready=true', `${res.status}/${res.body.production_ready}`);

    const frozenOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Order technical_approval_status becomes approved with timestamp', frozenOrder.technical_approval_status === 'approved' && !!frozenOrder.technical_approved_at && frozenOrder.technical_approved_by === production.id, 'approved with timestamp and user ID', `${frozenOrder.technical_approval_status}/${frozenOrder.technical_approved_by}`);

    // 13. Lock Protection when Frozen
    res = await request('PATCH', `/api/orders/${orderId}/approvals/machine_approval`, { status: 'in_progress' }, production);
    test('Modifying frozen stage is blocked (409)', res.status === 409 && String(res.body.error).includes('engineering-frozen'), '409 frozen lock', `${res.status}`);

    // 14. Controlled Reopen
    res = await request('POST', `/api/orders/${orderId}/approvals/reopen`, { reason: 'Production attempt' }, production);
    test('Production tier cannot reopen frozen order (403)', res.status === 403, '403', `${res.status}`);

    res = await request('POST', `/api/orders/${orderId}/approvals/reopen`, {}, manager);
    test('Reopen without reason rejected (400)', res.status === 400, '400', `${res.status}`);

    res = await request('POST', `/api/orders/${orderId}/approvals/reopen`, { reason: 'Client requested conveyor length change to 3 meters' }, manager);
    test('Management tier reopen succeeds', res.status === 200 && res.body.production_ready === false && res.body.engineering_freeze.status === 'in_progress', 'reopened to in_progress', `${res.status}/${res.body.engineering_freeze.status}`);

    const reopenedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Order status reset to in_progress after reopen', reopenedOrder.technical_approval_status === 'in_progress' && reopenedOrder.technical_approved_at === null, 'in_progress with null timestamp', `${reopenedOrder.technical_approval_status}`);

    // Re-freeze order
    res = await request('PATCH', `/api/orders/${orderId}/approvals/engineering_freeze`, { status: 'approved', notes: 'Conveyor length change verified and re-frozen' }, production);
    test('Order re-frozen successfully', res.status === 200 && res.body.production_ready === true, 'production_ready=true', `${res.status}/${res.body.production_ready}`);

    // D-E (P17): frozen, but no advance verified by Accounts yet -> still refused (negative), then Accounts records it.
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    res = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('D-E: release refused while the advance is not verified by Accounts', res.status === 409 && res.body.code === 'AWAITING_VERIFIED_ADVANCE', '409 AWAITING_VERIFIED_ADVANCE', `${res.status}/${res.body.code}`);
    res = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: '50000', type: 'advance', payment_method: 'NEFT', reference_number: `UTR-6A-${runId}` }, accountsAllIndia);
    test('D-E: Accounts records the advance (201)', res.status === 201, '201', `${res.status}/${res.body && res.body.error}`);
    // 15. Advance to Production & Dispatch
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    res = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);
    test('Order released to Production & Dispatch after freeze', res.status === 200 && res.body.stage === 'Production & Dispatch' && res.body.production_status === 'in_progress', 'Production & Dispatch in_progress', `${res.status}/${res.body.stage}/${res.body.production_status}`);

    // 16. Audit Log Verification
    const freezeAudits = db.prepare("SELECT * FROM audit_logs WHERE action IN ('order_approval_status_change', 'order_approval_reopened') AND entity_id LIKE ?").all(`${orderId}:%`);
    test('Audit logs capture approval transitions and reopen', freezeAudits.length >= 7, '>=7 audit events', `${freezeAudits.length}`);

  } catch (err) {
    test('Stage 6A test harness execution', false, 'no unhandled error', `${err.name}: ${err.message}\n${err.stack}`);
  } finally {
    if (child) child.kill();
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    try { db.close(); } catch (_) {}
    // The isolated root (database file included) is removed by the bootstrap on exit.
    writeReport();
    process.exitCode = results.some((r) => !r.passed) ? 1 : 0;
  }
})();
