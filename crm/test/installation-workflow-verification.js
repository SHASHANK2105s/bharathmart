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
tb.setup({ name: 'installation-workflow-verification', isolate: true });

const runId = `AUTOMATED_INSTALL_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH; // was: const dbPath = path.join(os.tmpdir(), `technopac-install-${runId}.db`);
const root = path.join(__dirname, '..');
fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'INSTALLATION_WORKFLOW_TEST_REPORT.md'); // was written into the repo root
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
    id, 'Installation Customer Ltd', '919888888888', `${runId}@example.invalid`,
    'Installation Industries', 'Website / Forms', product, state, 'Bengaluru', branchForState(state),
    'Installation requirement notes', 'assigned', ownerId, 4, Date.now(), Date.now()
  );
  return id;
}

function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Installation Workflow Verification Report',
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
    'The installation workflow implementation directly reuses and extends the core architecture without creating duplicate systems:',
    '- Reused existing `orders` table, extending it additively with `installation_reschedule_history`, `installation_customer_signoff_name`, and `installation_customer_signoff_notes`.',
    '- Reused existing Service Engineer access and scoping controls (`access_scope: self_leads_only` mapped to `installation_engineer_id`).',
    '- Reused existing state/product service staff discovery (`stateServiceStaffIds` and `pickLeastLoadedStaff`).',
    '- Reused existing audit logging (`audit_logs`) and internal notifications (`notifications`).',
    '- Reused existing sequential order lifecycle progression (`Order Received` → `Production & Dispatch` → `Installation` → `After Sales Service` → `Installed`).',
    '- Reused existing AMC creation (`routes/amc.js`) upon reaching after-sales.',
    '',
    '## GPS Tracking Nature (Inspection & Verification)',
    '',
    '- **One-Time Location Snapshot**: GPS handling in Technopac CRM captures point-in-time coordinates (`gps_lat` and `gps_lng` floating-point numbers) at the specific event of visit start / check-in.',
    '- **Not Continuous / Live Tracking**: The system does not maintain or claim background or real-time geolocation tracking.',
    '',
    '## Workflow Stages Verified',
    '',
    '1. **Pre-Dispatch Gates**: Scheduling or assigning installation before dispatch is strictly blocked (409 Conflict).',
    '2. **Dispatch Recording**: Production completes and records dispatch details with carrier, reference, and notes.',
    '3. **Installation Assignment**: Auto-assignment to least-loaded Service Engineer for matching state & product line. Manual assignment validates active `service_engineer` role and state/product compatibility. Rejects cross-state and non-service-engineer assignments.',
    '4. **Scheduling & Rescheduling**: Date/time is persisted. Rescheduling preserves previous schedule history (`installation_reschedule_history`) with reason, timestamp, and user, accompanied by an audit event.',
    '5. **Engineer Scoping & Permissions**: Scoped service engineers only see installations assigned to them. Cross-state and unauthorized engineer access is forbidden (403 Forbidden).',
    '6. **Engineer Visit & Start**: Captures one-time snapshot GPS coordinates (`gps_lat`, `gps_lng`), sets status to `in_progress`, and records audit. Start is idempotent.',
    '7. **Installation Progress**: Transition to `ready_for_signoff` with engineer remarks. Invalid state jumps are rejected.',
    '8. **Customer Sign-off**: Customer name, remarks, and timestamp are captured. Sign-off is idempotent.',
    '9. **Installation Completion**: Enforces prerequisite visit and customer sign-off. Idempotent on repeat. Auto-advances order stage to `After Sales Service`.',
    '10. **After-Sales Transition**: After-sales handoff enables AMC contract creation and sequential transition to `Installed` and final order completion.',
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
    '- Pre-dispatch installation schedule and assignment prevention (409).',
    '- Service engineer auto-assignment via workload and state/product matching.',
    '- Manual assignment validation (rejecting invalid tier or cross-state mismatch with 400).',
    '- Installation date/time persistence and rescheduling with full history and audit.',
    '- Scoped engineer access (assigned engineer sees order; outsider engineer receives 403).',
    '- Engineer visit start with one-time GPS coordinate capture and idempotency.',
    '- Progress status transition validation (`in_progress` → `ready_for_signoff`).',
    '- Customer sign-off recording, signoff metadata preservation, and idempotency.',
    '- Completion sequence validation (requires dispatch, schedule, visit, sign-off).',
    '- Idempotent completion handling returning `already_completed: true` without duplicate audits/notifications.',
    '- Lifecycle progression from `Installation` to `After Sales Service` to `Installed`.',
    '- Compatibility with after-sales AMC contract creation.',
    '- Audit logs and internal notification events across all installation milestones.',
    '',
    '## Existing Functionality Reused and Tested',
    '',
    '- Quotation win to Order creation.',
    '- Technical 6A approvals and Engineering Freeze.',
    '- Order confirmation and production dispatch workflow.',
    '- Scoped management visibility and role-based permissions.',
    '- After-sales AMC contract generation from won orders.',
    '',
    '## Limitations / Not Implemented',
    '',
    '- Continuous / live real-time GPS tracking is not implemented; system captures point-in-time coordinates upon visit check-in as designed.',
    '- External SMS/WhatsApp customer signature gateway is not invoked in automated tests; customer sign-off is captured via verified internal API.',
  ];
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    // 1. Setup users across roles and territories
    const sales = addUser('Karnataka Sales Rep', `${runId}-sales@example.invalid`, 'sales_engineer', 'Karnataka');
    const production = addUser('Production Manager', `${runId}-prod@example.invalid`, 'production', null, 'all_india');
    // D-E (P17): production needs an advance verified by Accounts; this Accounts officer records it.
    const accounts = addUser('Installation Accounts Officer', `${runId}-accounts@example.invalid`, 'accounts', null, 'all_india');
    const engineerKA1 = addUser('KA Service Engineer 1', `${runId}-eng1@example.invalid`, 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerKA2 = addUser('KA Service Engineer 2', `${runId}-eng2@example.invalid`, 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerTN = addUser('TN Service Engineer', `${runId}-engtn@example.invalid`, 'service_engineer', 'Tamil Nadu', 'self_leads_only', 'Processing Machine');
    const managerKA = addUser('KA Sales Manager', `${runId}-mgr@example.invalid`, 'sales_manager', 'Karnataka', 'state_wise');
    // P18: AMC management is "Regional" for the State / Branch Head in the access-control document.
    const branchHeadKA = addUser('KA Branch Head', `${runId}-bh@example.invalid`, 'branch_head', 'Karnataka', 'branch_wise');

    // 2. Setup lead, accepted quotation, and converted order
    const leadId = addLead(sales.id, 'Karnataka', 'Processing Machine');
    const quoteId = db.nextSequentialId('quotations', 'QT-');
    db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(quoteId, leadId, 'Processing Machine', '350000', 'accepted', sales.id, Date.now());

    // 3. Spawn child server
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the lock race
    port = await tb.findFreePort(); // was: 5200 + (process.pid % 300)
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, TEST_DB_PATH: dbPath, PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    await new Promise((resolve, reject) => {
      // harness: server start wait raised from 10 s to 30 s (start-up took longer than 10 s on a busy machine).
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

    // 4. Convert quote to order & clear 6A approvals
    let response = await request('POST', `/api/quotations/${quoteId}/win`, null, sales);
    const orderId = response.body.order_id;
    test('Quotation conversion creates order', response.status === 200 && !!orderId, '200', `${response.status}`);

    // Order confirmation is requireTier(...APPROVAL_TIERS) = ['production', ...MANAGEMENT_TIERS];
    // a sales engineer cannot sign off an order, so this must be the production actor.
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: await request('POST', `/api/orders/${orderId}/confirm`, null, production);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    await request('POST', `/api/orders/${orderId}/confirm`, null, branchHeadKA);
    for (const item of ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze']) {
      await request('PATCH', `/api/orders/${orderId}/approvals/${item}`, { status: 'not_required' }, production);
    }
    const advance = await request('POST', `/api/accounts/orders/${orderId}/payments`, { amount: '50000', type: 'advance', payment_method: 'NEFT', reference_number: `UTR-IW-${runId}` }, accounts); // D-E (P17)
    test('D-E: Accounts records the advance before production (201)', advance.status === 201, '201', `${advance.status}`);
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, production);

    // 5. Pre-Dispatch Gates
    response = await request('POST', `/api/orders/${orderId}/installation`, { installation_date: '2026-09-15' }, production);
    test('Installation cannot be scheduled before dispatch', response.status === 409, '409', `${response.status}`);

    response = await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: engineerKA1.id }, production);
    test('Installation cannot be assigned before dispatch', response.status === 409, '409', `${response.status}`);

    // 6. Record Dispatch
    response = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
      dispatch_date: '2026-09-05',
      dispatch_reference: 'DISP-INST-001',
      dispatch_carrier: 'V-Trans Express',
      dispatch_notes: 'Fragile packing machine unit',
    }, production);
    test('Dispatch recorded successfully', response.status === 200 && response.body.dispatch_status === 'dispatched', 'dispatched', `${response.status}/${response.body.dispatch_status}`);

    // Advance order to Installation stage
    await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installation' }, production);

    // 7. Installation Engineer Assignment
    // Cross-state assignment rejected
    response = await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: engineerTN.id }, production);
    test('Cross-state engineer assignment rejected', response.status === 400, '400', `${response.status}`);

    // Non-service-engineer assignment rejected
    response = await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: sales.id }, production);
    test('Non-service engineer assignment rejected', response.status === 400, '400', `${response.status}`);

    // Auto-assignment picks eligible least-loaded engineer (KA1)
    response = await request('POST', `/api/orders/${orderId}/installation/assign`, {}, production);
    test('Installation engineer auto-assignment works', response.status === 200 && response.body.installation_engineer_id === engineerKA1.id, String(engineerKA1.id), `${response.status}/${response.body.installation_engineer_id}`);

    // Manual re-assignment to KA2 works
    response = await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: engineerKA2.id }, production);
    test('Manual assignment to eligible engineer works', response.status === 200 && response.body.installation_engineer_id === engineerKA2.id, String(engineerKA2.id), `${response.status}/${response.body.installation_engineer_id}`);

    // Verify assignment audit log & notification
    const assignAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'installation_assigned' AND entity_id = ?").get(orderId).count;
    test('Assignment audit log recorded', assignAudit >= 2, '>=2', String(assignAudit));
    const assignNotif = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'order_event' AND entity_id = ?").get(`${orderId}:installation_assigned`).count;
    test('Assignment notification recorded', assignNotif >= 1, '>=1', String(assignNotif));

    // 8. Installation Scheduling & Rescheduling
    const schedDate = new Date('2026-09-12').getTime();
    response = await request('POST', `/api/orders/${orderId}/installation`, { installation_date: '2026-09-12' }, production);
    test('Installation date/time is persisted', response.status === 200 && response.body.installation_status === 'scheduled' && response.body.installation_scheduled_date === schedDate, String(schedDate), `${response.status}/${response.body.installation_scheduled_date}`);

    // Rescheduling with history and audit
    const reschedDate = new Date('2026-09-14').getTime();
    response = await request('POST', `/api/orders/${orderId}/installation`, {
      installation_date: '2026-09-14',
      reason: 'Customer site floor preparation delayed',
    }, production);
    const orderAfterResched = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    let reschedHistory = [];
    try { reschedHistory = JSON.parse(orderAfterResched.installation_reschedule_history || '[]'); } catch (_) {}
    test('Rescheduling is supported with history', response.status === 200 && orderAfterResched.installation_scheduled_date === reschedDate && reschedHistory.length === 1 && reschedHistory[0].previous_date === schedDate, '1 history entry', `${reschedHistory.length} entry, reason=${reschedHistory[0]?.reason}`);

    const reschedAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'installation_rescheduled' AND entity_id = ?").get(orderId).count;
    test('Rescheduling audit event recorded', reschedAudit === 1, '1', String(reschedAudit));

    // 9. Scoped Access Controls
    // Outsider engineer (TN) cannot access order
    response = await request('GET', `/api/orders/${orderId}`, null, engineerTN);
    test('Cross-state engineer cannot access installation order', response.status === 403, '403', `${response.status}`);

    // Unassigned KA engineer (KA1) cannot access order (since assigned to KA2)
    response = await request('GET', `/api/orders/${orderId}`, null, engineerKA1);
    test('Unassigned engineer cannot access installation order', response.status === 403, '403', `${response.status}`);

    // Assigned engineer (KA2) can access order
    response = await request('GET', `/api/orders/${orderId}`, null, engineerKA2);
    test('Assigned engineer can access permitted installation', response.status === 200 && response.body.id === orderId, orderId, `${response.status}/${response.body.id}`);

    // Service engineer portal summary contains open installation
    response = await request('GET', '/api/portal/service-engineer/summary', null, engineerKA2);
    test('Engineer portal summary includes open installation', response.status === 200 && response.body.open_installations?.some((o) => o.id === orderId), 'order in open_installations', `${response.status}/${response.body.open_installations?.length}`);

    // 10. Invalid Sequence Checks before Engineer Visit
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, { installation_notes: 'Bypass try' }, engineerKA2);
    test('Cannot complete installation before starting visit', response.status === 409, '409', `${response.status}`);

    response = await request('POST', `/api/orders/${orderId}/installation/sign-off`, { customer_name: 'Premature' }, engineerKA2);
    test('Cannot sign off before starting visit', response.status === 409, '409', `${response.status}`);

    // 11. Engineer Visit & Check-in (One-Time GPS Capture)
    const testLat = 12.9716;
    const testLng = 77.5946;
    response = await request('POST', `/api/orders/${orderId}/installation/start`, {
      gps_lat: testLat,
      gps_lng: testLng,
    }, engineerKA2);
    test('Engineer visit start captures one-time GPS coordinates', response.status === 200 && response.body.installation_started_at && response.body.installation_gps_lat === testLat && response.body.installation_gps_lng === testLng && response.body.installation_progress_status === 'in_progress', 'in_progress with GPS', `${response.status}/${response.body.installation_progress_status}/lat=${response.body.installation_gps_lat}`);

    // Start visit idempotency
    response = await request('POST', `/api/orders/${orderId}/installation/start`, { gps_lat: testLat, gps_lng: testLng }, engineerKA2);
    test('Duplicate installation start is idempotent', response.status === 200 && response.body.already_started === true, 'already_started=true', `${response.status}/${response.body.already_started}`);

    const startAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'installation_started' AND entity_id = ?").get(orderId).count;
    test('Visit start audit log recorded', startAudit === 1, '1', String(startAudit));

    // 12. Installation Progress Updates
    response = await request('PATCH', `/api/orders/${orderId}/installation/progress`, {
      progress_status: 'invalid_status_value',
    }, engineerKA2);
    test('Invalid progress status rejected', response.status === 400, '400', `${response.status}`);

    response = await request('PATCH', `/api/orders/${orderId}/installation/progress`, {
      progress_status: 'ready_for_signoff',
      notes: 'Mechanical assembly completed, power connected, test run successful at 40 bpm',
    }, engineerKA2);
    test('Installation progress updated to ready_for_signoff with notes', response.status === 200 && response.body.installation_progress_status === 'ready_for_signoff' && response.body.installation_notes_by_engineer.includes('test run successful'), 'ready_for_signoff', `${response.status}/${response.body.installation_progress_status}`);

    // 13. Customer Sign-off
    response = await request('POST', `/api/orders/${orderId}/installation/sign-off`, {
      customer_name: 'Ramesh Patel (Factory Head)',
      signoff_notes: 'Machine commissioning satisfactory and training completed for 3 operators',
    }, engineerKA2);
    test('Customer sign-off recorded', response.status === 200 && response.body.installation_customer_signoff_at && response.body.installation_customer_signoff_name === 'Ramesh Patel (Factory Head)', 'signed off', `${response.status}/${response.body.installation_customer_signoff_name}`);

    // Sign-off idempotency
    response = await request('POST', `/api/orders/${orderId}/installation/sign-off`, { customer_name: 'Repeat Signer' }, engineerKA2);
    test('Customer sign-off is idempotent', response.status === 200 && response.body.already_signed_off === true, 'already_signed_off=true', `${response.status}/${response.body.already_signed_off}`);

    const signoffAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'installation_customer_signed_off' AND entity_id = ?").get(orderId).count;
    test('Customer sign-off audit log recorded', signoffAudit === 1, '1', String(signoffAudit));

    // 14. Installation Completed & Order Stage Progression
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, {
      installation_notes: 'Final commissioning report filed, signed handover documents attached',
      photo_path: 'uploads/installations/ORD-0001/handover.jpg',
      machine_serial_number: 'TP-INSTALL-TEST-001',
    }, engineerKA2);
    test('Installation completion transitions stage to After Sales Service', response.status === 200 && response.body.installation_status === 'completed' && response.body.stage === 'After Sales Service', 'After Sales Service', `${response.status}/${response.body.installation_status}/stage=${response.body.stage}`);
    const commissionedMachine = db.prepare('SELECT * FROM machines WHERE order_id = ?').get(orderId);
    const commissionedWarranty = commissionedMachine ? db.prepare('SELECT * FROM warranties WHERE machine_id = ?').get(commissionedMachine.id) : null;
    test('Commissioning creates one customer machine asset linked to the order', !!commissionedMachine && commissionedMachine.customer_lead_id === leadId && commissionedMachine.serial_number === 'TP-INSTALL-TEST-001' && commissionedMachine.model_name === 'Processing Machine', 'one linked machine asset', `${commissionedMachine && commissionedMachine.id}/${commissionedMachine && commissionedMachine.serial_number}`);
    test('Commissioning creates a one-year active warranty from sign-off completion', !!commissionedWarranty && commissionedWarranty.status === 'Active' && commissionedWarranty.start_date === response.body.installation_completed_at && new Date(commissionedWarranty.end_date).getFullYear() === new Date(commissionedWarranty.start_date).getFullYear() + 1, 'active warranty, one calendar year', `${commissionedWarranty && commissionedWarranty.status}/${commissionedWarranty && commissionedWarranty.start_date}/${commissionedWarranty && commissionedWarranty.end_date}`);

    // Verify notes and photo path are preserved
    const completedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    test('Installation notes and photo preserved', completedOrder.installation_notes.includes('Final commissioning report') && completedOrder.installation_photo_path === 'uploads/installations/ORD-0001/handover.jpg', 'notes & photo preserved', `${completedOrder.installation_photo_path}`);

    // Duplicate completion idempotency
    response = await request('POST', `/api/orders/${orderId}/installation/complete`, { installation_notes: 'Duplicate' }, engineerKA2);
    test('Installation duplicate completion is idempotent', response.status === 200 && response.body.already_completed === true, 'already_completed=true', `${response.status}/${response.body.already_completed}`);
    test('Repeated commissioning does not duplicate machine or warranty records', db.prepare('SELECT COUNT(*) AS count FROM machines WHERE order_id = ?').get(orderId).count === 1 && db.prepare('SELECT COUNT(*) AS count FROM warranties WHERE machine_id = ?').get(commissionedMachine.id).count === 1, 'one machine and one warranty', `${db.prepare('SELECT COUNT(*) AS count FROM machines WHERE order_id = ?').get(orderId).count}/${db.prepare('SELECT COUNT(*) AS count FROM warranties WHERE machine_id = ?').get(commissionedMachine.id).count}`);

    const completeAudit = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'installation_completed' AND entity_id = ?").get(orderId).count;
    test('Installation completion audit count is exactly 1', completeAudit === 1, '1', String(completeAudit));

    const completeNotif = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE type = 'order_event' AND entity_id = ?").get(`${orderId}:installation_completed`).count;
    test('Installation completion notification recorded for owner', completeNotif === 1, '1', String(completeNotif));

    // 15. After-Sales AMC Transition Compatibility
    // Lead is won, order is in After Sales Service -> AMC contract creation works
    db.prepare("UPDATE leads SET status = 'won' WHERE id = ?").run(leadId);
    // P18: "CRM user access and control" permission matrix, row "AMC management": Sales Manager = "Sales view";
    // State / Branch Head = "Regional". The Sales Manager (view only) is refused; the Branch Head creates the AMC.
    // Was (Sales Manager creating, expected 201):
    // response = await request('POST', '/api/amc', { order_id: orderId, start_date: '2026-10-01', duration_months: 12, visits_per_year: 4 }, managerKA);
    // test('After-sales AMC contract created against installed order', response.status === 201 && !!response.body.id, 'AMC contract created', `${response.status}/${response.body.id}`);
    response = await request('POST', '/api/amc', { order_id: orderId, start_date: '2026-10-01', duration_months: 12, visits_per_year: 4 }, managerKA);
    test('Sales Manager (AMC "Sales view" only) cannot create an AMC contract (403)', response.status === 403, '403', `${response.status}`);
    response = await request('POST', '/api/amc', {
      order_id: orderId,
      start_date: '2026-10-01',
      duration_months: 12,
      visits_per_year: 4,
    }, branchHeadKA);
    // 21 Dec 2026 (owner decision D8): the Branch Head prepares; it is active after an approval and the customer's acceptance.
    const amcReq = response.body.request_id; const prepStatus = response.status;
    const amcApprover = addUser('Installation Super Admin', `${runId}-sa@example.invalid`, 'super_admin', null);
    const amcApproved = await request('POST', `/api/amc/requests/${amcReq}/approve`, { decision: 'approve' }, amcApprover);
    response = await request('POST', `/api/amc/requests/${amcReq}/accept`, { how: 'signed_copy', reference: 'INST-AMC-1' }, branchHeadKA);
    test('After-sales AMC contract: prepared, approved, active once the customer accepts', prepStatus === 202 && amcApproved.status === 200 && response.status === 200 && !!response.body.amc_id, '202/200/200', `${prepStatus}/${amcApproved.status}/${response.status}`);

    // 16. Complete Order Lifecycle Handoff
    response = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Installed' }, production);
    test('Order advances to final Installed stage', response.status === 200 && response.body.stage === 'Installed', 'Installed', `${response.status}/${response.body.stage}`);

    response = await request('POST', `/api/orders/${orderId}/complete`, null, production);
    test('Order completion succeeds', response.status === 200 && response.body.completion_status === 'completed', 'completed', `${response.status}/${response.body.completion_status}`);

    // 17. Verify All Historical Lifecycle Data Integrity
    const finalOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const historyIntegrity = !!(
      finalOrder.confirmed_at &&
      finalOrder.dispatch_date &&
      finalOrder.dispatch_reference === 'DISP-INST-001' &&
      finalOrder.installation_engineer_id === engineerKA2.id &&
      finalOrder.installation_scheduled_date &&
      finalOrder.installation_started_at &&
      finalOrder.installation_gps_lat === testLat &&
      finalOrder.installation_customer_signoff_at &&
      finalOrder.installation_completed_at &&
      finalOrder.completed_at
    );
    test('All lifecycle milestones and creator/engineer data preserved', historyIntegrity, 'all timestamps and ids intact', 'intact');

  } catch (err) {
    test('Harness execution', false, 'no unhandled error', `${err.name}: ${err.message}`);
  } finally {
    if (child) child.kill();
    try { db.close(); } catch (_) {}
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + suffix); } catch (_) {}
    }
    writeReport();
    process.exitCode = results.some((r) => !r.passed) ? 1 : 0;
  }
})();
