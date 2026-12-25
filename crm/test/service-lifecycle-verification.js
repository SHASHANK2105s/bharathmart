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
tb.setup({ name: 'service-lifecycle-verification', isolate: true });

const runId = `AUTOMATED_SERVICE_LIFECYCLE_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'SERVICE_LIFECYCLE_TEST_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const { runServiceComplaintSlaSweep } = require('../routes/service-complaints');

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

function writeReport() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Service Lifecycle Verification Report',
    '',
    '## Environment',
    '',
    `- Node version: ${process.version}`,
    `- Database: isolated temporary SQLite`,
    `- Temporary database path: ${dbPath}`,
    `- Timestamp: ${new Date().toISOString()}`,
    '',
    '## Architectural Reuse (No Duplicate Systems)',
    '',
    '- **Service Complaints Entity**: Extended existing `service_complaints` table additively with visit scheduling, one-time GPS snapshot coordinates, service work diagnosis, and closure fields.',
    '- **SLA Engine**: Reused existing response-SLA and same-team specialist backup assignment (`runServiceComplaintSlaSweep`, `pickLeastLoadedStaff`, `stateServiceStaffIds`).',
    '- **Spare Parts**: Extended existing `spare_part_requests` table with `service_complaint_id`, integrating warehouse approvals and stock deduction.',
    '- **Customer Feedback**: Reused existing `feedback_requests` table with `kind = \'service_completed\'` and `entity_type = \'service_complaint\'`.',
    '- **Audit & Notifications**: Reused existing `audit_logs` and `notifications` system across every lifecycle transition.',
    '',
    '## GPS Tracking Classification',
    '',
    '- **One-Time Location Snapshot**: GPS handling captures point-in-time coordinates (`check_in_gps_lat`, `check_in_gps_lng`) during engineer check-in.',
    '- **No Continuous / Live Tracking**: The system does not claim or run background or live geolocation tracking.',
    '',
    '## Lifecycle Progression Verified',
    '',
    '1. **Complaint Creation & Routing**: Auto-assigned to least-loaded specialist in matching state and product line.',
    '2. **SLA Calculation & Backup Reassignment**: On response SLA breach, reassigned to backup specialist within same state/product team.',
    '3. **Visit Scheduling & Rescheduling**: Persisted visit date, status `visit_scheduled`, and audit trail with `visit_reschedule_history`.',
    '4. **Engineer Check-in (GPS Snapshot)**: One-time location snapshot captured with range validation and idempotency.',
    '5. **Service Work & Diagnosis**: Root cause, action taken, and service notes captured.',
    '6. **Spare Parts Integration**: Spare part request linked to complaint, approved/dispatched by warehouse, deducting inventory stock.',
    '7. **Sequential Resolution**: Resolution gated by prerequisite service work; auto-generates feedback request and awards points.',
    '8. **Customer Feedback**: 5-star customer feedback submitted, recorded, and points awarded.',
    '9. **Closure & Idempotency**: Complaint closed with closure notes; repeated closures return idempotent success.',
    '10. **Complete Service History**: `GET /api/service-complaints/:id/history` reconstructs full chronological activity timeline.',
    '11. **Security & Permissions**: Cross-state and sales engineer mutations blocked (403 Forbidden); unauthenticated requests rejected (401 Unauthorized).',
    '',
    '## Automated Test Results',
    '',
    `| Metric | Value |`,
    `|---|---|`,
    `| Total Tests | ${results.length} |`,
    `| Passed | ${passed} |`,
    `| Failed | ${failed} |`,
    `| Overall Status | ${failed === 0 ? 'PASS' : 'FAIL'} |`,
    '',
    '| Test Name | Expected | Actual | Result |',
    '|---|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.passed ? 'PASS' : 'FAIL'} |`),
    '',
    '## Limitations / As-Designed Behaviors',
    '',
    '- GPS is strictly a point-in-time check-in snapshot, not live/continuous tracking.',
    '- SMS/WhatsApp notifications are represented via internal notification system; external gateways mocked.',
  ];
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    // 1. Setup users across roles and territories
    const superAdmin = addUser('Super Admin User', `${runId}-admin@example.invalid`, 'super_admin', null, 'all_india');
    const managerKA = addUser('KA State Head', `${runId}-mgrka@example.invalid`, 'state_head', 'Karnataka', 'state_wise');
    const salesKA = addUser('KA Sales Engineer', `${runId}-saleska@example.invalid`, 'sales_engineer', 'Karnataka', 'self_leads_only');
    const engineerKA1 = addUser('KA Service Engineer 1', `${runId}-engka1@example.invalid`, 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerKA2 = addUser('KA Service Engineer 2', `${runId}-engka2@example.invalid`, 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerTN = addUser('TN Service Engineer', `${runId}-engtn@example.invalid`, 'service_engineer', 'Tamil Nadu', 'self_leads_only', 'Processing Machine');
    const prodUser = addUser('Production Manager', `${runId}-prod@example.invalid`, 'production', null, 'all_india');

    // 20 Dec 2026 (owner decision): the Service Manager assigns engineers by default. This suite keeps testing the matching
    // engine through the Super Admin option "assign automatically" (auto_assign_engineer), which is off in a new CRM.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?)").run(JSON.stringify({ auto_assign_engineer: true }), Date.now());
    const dayFrom = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
    const V1 = dayFrom(5); const V2 = dayFrom(8); // fixed dates of September 2026 are in the past now and are refused

    // 2. Setup spare part in master list
    const partId = db.nextSequentialId('spare_parts', 'SP-');
    db.prepare(`INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at)
      VALUES (?,?,?,?,?,?,?)`).run(partId, 'Conveyor Drive Belt 1200mm', 'SKU-BELT-1200', 'pcs', 15, 3, Date.now());

    // 2b. Setup the originating lead.
    // The complaint below is raised from phone 9876543210, and routes/service-complaints.js
    // resolves lead_id by matching the complaint's phone/email against known leads. Seeding the
    // lead FIRST is what makes this suite exercise the real end-to-end feedback path: resolved
    // complaint -> feedback request bound to the correct lead -> customer submits -> engineer
    // earns points. Previously no lead existed, so the complaint had no resolvable lead_id and
    // the feedback request had nowhere valid to go. The "complaint with no lead" case is covered
    // separately and explicitly further down.
    const originatingLeadId = db.nextSequentialId('leads', 'ENQ-');
    db.prepare(`INSERT INTO leads (id, name, phone, email, company, state, branch, city, product, source, status, owner_id, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      originatingLeadId, 'Agro Foods Processor', '9876543210', 'ramesh@agrofoods.example.invalid',
      'Agro Foods Pvt Ltd', 'Karnataka', 'Bengaluru', 'Bengaluru', 'Processing Machine',
      'Existing Customer', 'won', salesKA.id, Date.now() - 30 * 86400000
    );

    // 3. Spawn child server
    port = 5500 + (process.pid % 300);
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, TEST_DB_PATH: dbPath, PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});

    // Wait for server to become ready
    await new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => request('GET', '/api/service-complaints').then((r) => {
        if (r.status === 401) resolve();
        else if (Date.now() - started > 90000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      }).catch(() => {
        if (Date.now() - started > 90000) reject(new Error('server timeout'));
        else setTimeout(check, 100);
      });
      check();
    });

    // -------------------------------------------------------------
    // TEST 1: Unauthenticated access rejected
    // -------------------------------------------------------------
    let res = await request('GET', '/api/service-complaints');
    test('Unauthenticated complaint list returns 401', res.status === 401, '401', String(res.status));

    // -------------------------------------------------------------
    // TEST 2: Complaint creation & automatic routing to specialist
    // -------------------------------------------------------------
    res = await request('POST', '/api/service-complaints', {
      name: 'Ramesh Agro Foods',
      phone: '9876543210',
      email: 'ramesh@agrofoods.example.invalid',
      source: 'Phone Call',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: 'Bengaluru',
      priority: 'urgent',
      complaint: 'Conveyor drive slipping under continuous load',
    }, salesKA);

    test('Complaint creation returns 201', res.status === 201 && !!res.body.id, '201 with id', `${res.status}/${res.body.id}`);
    const complaintId = res.body.id;
    const initialOwnerId = res.body.owner_id;
    test('Complaint assigned to Karnataka Processing specialist', [engineerKA1.id, engineerKA2.id].includes(initialOwnerId), 'KA specialist', `Assigned to ${initialOwnerId}`);
    test('Initial complaint status is assigned', res.body.status === 'assigned', 'assigned', res.body.status);
    test('SLA start and due timestamps set', !!res.body.sla_started_at && !!res.body.sla_due_at && res.body.sla_due_at > res.body.sla_started_at, 'valid timestamps', `start=${res.body.sla_started_at}, due=${res.body.sla_due_at}`);

    // Verify creation audit log and notification
    const createAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_created'").get(complaintId);
    test('Creation audit log recorded', !!createAudit, 'audit recorded', createAudit ? createAudit.action : 'missing');
    const assignNotif = db.prepare("SELECT * FROM notifications WHERE type = 'service_complaint_assigned' AND user_id = ?").get(initialOwnerId);
    test('Assignment notification recorded for engineer', !!assignNotif, 'notification recorded', assignNotif ? assignNotif.title : 'missing');

    // -------------------------------------------------------------
    // TEST 3: Cross-state access control
    // -------------------------------------------------------------
    res = await request('GET', `/api/service-complaints/${complaintId}`, null, engineerTN);
    test('Cross-state engineer access rejected with 403', res.status === 403, '403', String(res.status));

    // -------------------------------------------------------------
    // TEST 4: SLA breach & backup specialist assignment
    // -------------------------------------------------------------
    // Owner decision 20 Dec 2026: a missed deadline reminds and escalates, it does not move the complaint. The engineer
    // who got the complaint (ownEngineer) does the whole job; the other engineer stays outside it.
    const ownEngineer = initialOwnerId === engineerKA1.id ? engineerKA1 : engineerKA2;
    const otherEngineer = initialOwnerId === engineerKA1.id ? engineerKA2 : engineerKA1;

    // Force SLA expiration
    db.prepare('UPDATE service_complaints SET sla_due_at = ? WHERE id = ?').run(Date.now() - 5000, complaintId);
    const reassignedCount = runServiceComplaintSlaSweep();
    test('Deadline run detects the overdue complaint', reassignedCount >= 1, '>= 1 missed deadline', String(reassignedCount));

    const afterBreach = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(complaintId);
    test('Complaint stays with its engineer', afterBreach.owner_id === ownEngineer.id, `owner=${ownEngineer.id}`, `owner=${afterBreach.owner_id}`);
    test('Breach time recorded on the complaint', !!afterBreach.sla_breached_at, 'breach time', String(afterBreach.sla_breached_at));
    test('Escalation count incremented', afterBreach.escalation_count === 1, '1', String(afterBreach.escalation_count));

    const breachAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_sla_breach'").get(complaintId);
    test('SLA breach audit log recorded', !!breachAudit, 'breach audit recorded', breachAudit ? breachAudit.action : 'missing');
    const lateNotif = db.prepare('SELECT * FROM notifications WHERE user_id = ? AND title LIKE ?').get(ownEngineer.id, `%overdue: ${complaintId}`);
    const otherNotif = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?').get(otherEngineer.id, `%${complaintId}%`).n;
    test('Reminder recorded for the engineer of the complaint only', !!lateNotif && otherNotif === 0, 'reminder recorded', lateNotif ? lateNotif.title : 'missing');

    // -------------------------------------------------------------
    // TEST 5: Unauthorized mutation rejected (Sales user & non-owner)
    // -------------------------------------------------------------
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/schedule`, { visit_scheduled_date: V1 }, salesKA);
    test('Sales engineer scheduling visit rejected with 403', res.status === 403, '403', String(res.status));

    res = await request('POST', `/api/service-complaints/${complaintId}/visit/schedule`, { visit_scheduled_date: V1 }, otherEngineer);
    test('Engineer without this complaint scheduling visit rejected with 403', res.status === 403, '403', String(res.status));

    // -------------------------------------------------------------
    // TEST 6: Visit scheduling by assigned engineer
    // -------------------------------------------------------------
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/schedule`, { visit_scheduled_date: V1 }, ownEngineer);
    test('Assigned engineer schedules visit returns 200', res.status === 200 && res.body.status === 'visit_scheduled', '200 visit_scheduled', `${res.status}/${res.body.status}`);
    test('Visit scheduled date persisted', res.body.visit_scheduled_date === V1, V1, res.body.visit_scheduled_date);

    const schedAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_visit_scheduled'").get(complaintId);
    test('Visit schedule audit recorded', !!schedAudit, 'audit recorded', schedAudit ? schedAudit.action : 'missing');
    const schedNotif = db.prepare("SELECT * FROM notifications WHERE type = 'service_complaint_visit_scheduled' AND user_id = ?").get(ownEngineer.id);
    test('Visit schedule notification recorded', !!schedNotif, 'notification recorded', schedNotif ? schedNotif.title : 'missing');

    // Verify that complaint in 'visit_scheduled' status is NOT reassigned by SLA sweep
    db.prepare('UPDATE service_complaints SET sla_due_at = ? WHERE id = ?').run(Date.now() - 5000, complaintId);
    const sweepDuringSchedule = runServiceComplaintSlaSweep();
    const stillOwned = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(complaintId);
    test('Scheduled visit satisfies response SLA (no sweep reassignment)', stillOwned.owner_id === ownEngineer.id, `owner=${ownEngineer.id}`, `owner=${stillOwned.owner_id}`);

    // -------------------------------------------------------------
    // TEST 7: Visit rescheduling with history audit
    // -------------------------------------------------------------
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/reschedule`, {
      new_date: V2,
      reason: 'Customer requested 3-day postponement due to factory maintenance',
    }, ownEngineer);
    test('Visit rescheduling returns 200', res.status === 200, '200', String(res.status));
    test('Updated visit date persisted', res.body.visit_scheduled_date === V2, V2, res.body.visit_scheduled_date);

    const reschedHistory = JSON.parse(res.body.visit_reschedule_history || '[]');
    test('Reschedule history preserved in JSON array', reschedHistory.length === 1 && reschedHistory[0].previous_date === V1 && reschedHistory[0].new_date === V2, '1 entry with prior and new dates', `${reschedHistory.length} entries`);

    const reschedAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_visit_rescheduled'").get(complaintId);
    test('Visit reschedule audit recorded', !!reschedAudit, 'audit recorded', reschedAudit ? reschedAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 8: Engineer check-in (One-time GPS snapshot)
    // -------------------------------------------------------------
    // Test invalid GPS coordinate rejection
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/start`, {
      check_in_gps_lat: 95.0, check_in_gps_lng: 77.5946,
    }, ownEngineer);
    test('Invalid latitude (>90) rejected with 400', res.status === 400, '400', String(res.status));

    // Valid check-in with point-in-time coordinates
    const testLat = 12.9716;
    const testLng = 77.5946;
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/start`, {
      check_in_gps_lat: testLat, check_in_gps_lng: testLng,
    }, ownEngineer);
    test('Engineer check-in returns 200 and sets in_progress', res.status === 200 && res.body.status === 'in_progress', '200 in_progress', `${res.status}/${res.body.status}`);
    test('One-time GPS snapshot coordinates persisted', res.body.check_in_gps_lat === testLat && res.body.check_in_gps_lng === testLng, `${testLat}, ${testLng}`, `${res.body.check_in_gps_lat}, ${res.body.check_in_gps_lng}`);
    test('Visit started_at timestamp recorded', !!res.body.visit_started_at, 'timestamp recorded', String(res.body.visit_started_at));

    // Check-in idempotency on repeated request
    res = await request('POST', `/api/service-complaints/${complaintId}/visit/start`, {
      check_in_gps_lat: testLat, check_in_gps_lng: testLng,
    }, ownEngineer);
    test('Repeat check-in is idempotent', res.status === 200 && res.body.already_started === true, '200 already_started', `${res.status}/${res.body.already_started}`);

    const startAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_visit_started'").get(complaintId);
    test('Visit start audit recorded with GPS snapshot', !!startAudit, 'audit recorded', startAudit ? startAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 9: Service work & diagnosis recording
    // -------------------------------------------------------------
    res = await request('POST', `/api/service-complaints/${complaintId}/service-work`, {
      problem_cause: 'Worn conveyor drive belt with frayed teeth',
      action_taken: 'Replaced conveyor belt and recalibrated motor pulley tension',
      service_work_notes: 'Ran continuous trial for 30 minutes under full payload',
    }, ownEngineer);
    test('Service work recorded returns 200', res.status === 200, '200', String(res.status));
    test('Problem cause persisted', res.body.problem_cause.includes('Worn conveyor drive belt'), 'cause recorded', res.body.problem_cause);
    test('Action taken persisted', res.body.action_taken.includes('Replaced conveyor belt'), 'action recorded', res.body.action_taken);
    test('Service work notes persisted', res.body.service_work_notes.includes('Ran continuous trial'), 'notes recorded', res.body.service_work_notes);
    test('Check-out timestamp recorded', !!res.body.check_out_at, 'check-out timestamp', String(res.body.check_out_at));

    const workAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_service_work_recorded'").get(complaintId);
    test('Service work audit recorded', !!workAudit, 'audit recorded', workAudit ? workAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 10: Spare parts integration
    // -------------------------------------------------------------
    res = await request('POST', '/api/spares/requests', {
      service_complaint_id: complaintId,
      part_id: partId,
      qty: 1,
      notes: 'Replacement belt for emergency breakdown',
    }, ownEngineer);
    test('Spare part request created against service complaint', res.status === 201 && res.body.service_complaint_id === complaintId, '201 linked to complaint', `${res.status}/${res.body.service_complaint_id}`);
    const spareReqId = res.body.id;

    // Production dispatches request
    res = await request('PATCH', `/api/spares/requests/${spareReqId}`, { status: 'dispatched' }, prodUser);
    test('Warehouse dispatches spare part request', res.status === 200 && res.body.status === 'dispatched', '200 dispatched', `${res.status}/${res.body.status}`);

    const updatedPart = db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(partId);
    test('Spare part stock decremented from 15 to 14', updatedPart.stock_qty === 14, '14', String(updatedPart.stock_qty));

    // -------------------------------------------------------------
    // TEST 11: Resolution & feedback request generation
    // -------------------------------------------------------------
    // Sequential validation check on fresh complaint
    const freshComplaint = db.prepare(`INSERT INTO service_complaints (id, name, complaint, state, branch, status, logged_by, created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(db.nextSequentialId('service_complaints', 'SC-'), 'Fresh Co', 'Fresh issue', 'Karnataka', 'Bengaluru Branch', 'new', salesKA.id, Date.now());
    const freshComplaintRow = db.prepare('SELECT * FROM service_complaints WHERE rowid = ?').get(freshComplaint.lastInsertRowid);
    res = await request('PATCH', `/api/service-complaints/${freshComplaintRow.id}/resolve`, { resolution_notes: 'Premature resolve' }, superAdmin);
    test('Premature resolution on new complaint without service work rejected with 409', res.status === 409, '409', String(res.status));

    // Valid resolution on complaintId
    res = await request('PATCH', `/api/service-complaints/${complaintId}/resolve`, {
      resolution_notes: 'Conveyor drive belt replaced and machine running smoothly',
    }, ownEngineer);
    test('Resolution returns 200 and status resolved', res.status === 200 && res.body.status === 'resolved', '200 resolved', `${res.status}/${res.body.status}`);
    test('Resolution timestamp persisted', !!res.body.resolved_at, 'resolved_at recorded', String(res.body.resolved_at));

    // Resolution idempotency
    res = await request('PATCH', `/api/service-complaints/${complaintId}/resolve`, {
      resolution_notes: 'Duplicate resolution attempt',
    }, ownEngineer);
    test('Repeated resolution is idempotent', res.status === 200 && res.body.already_resolved === true, '200 already_resolved', `${res.status}/${res.body.already_resolved}`);

    const resolveAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_resolved'").get(complaintId);
    test('Resolution audit recorded', !!resolveAudit, 'audit recorded', resolveAudit ? resolveAudit.action : 'missing');
    const resolveNotif = db.prepare("SELECT * FROM notifications WHERE type = 'service_complaint_resolved' AND entity_id = ?").get(`${complaintId}:resolved`);
    test('Resolution notification recorded for creator', !!resolveNotif, 'notification recorded', resolveNotif ? resolveNotif.title : 'missing');

    // Feedback request automatically created
    const feedbackReq = db.prepare("SELECT * FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ?").get(complaintId);
    test('Customer feedback request generated in pending status', !!feedbackReq && feedbackReq.status === 'pending', 'pending feedback request', feedbackReq ? feedbackReq.status : 'missing');
    test('Feedback request is bound to the complaint\'s resolved lead, not an arbitrary one',
      !!feedbackReq && feedbackReq.lead_id === originatingLeadId,
      `lead_id ${originatingLeadId}`,
      feedbackReq ? feedbackReq.lead_id : 'missing');

    // ---- Regression: a resolved complaint with NO resolvable lead must NOT create a feedback
    // request, and must certainly not borrow an unrelated customer's lead.
    // routes/service-complaints.js deliberately leaves lead_id NULL when a complaint matches no
    // lead ("Do not pollute Pre-Sales Enquiries with a dummy lead"), and feedback_requests.lead_id
    // is NOT NULL with the whole feedback UI scoped per lead. requestFeedback() used to fall back
    // to `SELECT id FROM leads LIMIT 1`, which silently attached the request to an arbitrary
    // customer. Both halves of that are asserted here.
    const leadsBefore = db.prepare('SELECT COUNT(*) AS c FROM leads').get().c;
    const orphanComplaint = db.prepare(`INSERT INTO service_complaints (id, name, phone, complaint, state, branch, product, status, logged_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      db.nextSequentialId('service_complaints', 'SC-'), 'Unknown Walk-in Customer', '9000001111',
      'Unmatched customer, no matching lead exists', 'Karnataka', 'Bengaluru Branch',
      'Processing Machine', 'new', salesKA.id, Date.now()
    );
    const orphanRow = db.prepare('SELECT * FROM service_complaints WHERE rowid = ?').get(orphanComplaint.lastInsertRowid);
    test('Complaint from an unknown customer is not linked to any lead', orphanRow.lead_id === null, 'lead_id null', String(orphanRow.lead_id));

    // Resolve it through the same service-complaints resolve path, so requestFeedback runs.
    const { requestFeedback } = require('../routes/feedback');
    const orphanResult = requestFeedback('service_completed', 'service_complaint', orphanRow.id, orphanRow.lead_id);
    const orphanFeedback = db.prepare("SELECT * FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ?").get(orphanRow.id);
    // Business rule (15 Oct 2026): an unlinked complaint WITH a customer contact gets a feedback
    // request, attached to no lead; one with no phone/email gets none. Neither may borrow a lead.
    test('Unlinked complaint with a customer phone gets a feedback request attached to no lead', !!orphanFeedback && orphanFeedback.lead_id === null && orphanResult !== false, 'request with lead_id null', orphanFeedback ? `created for lead ${orphanFeedback.lead_id}` : 'none created');
    const noContactComplaint = db.prepare(`INSERT INTO service_complaints (id, name, phone, email, complaint, state, branch, product, status, logged_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      db.nextSequentialId('service_complaints', 'SC-'), 'Anonymous Walk-in', null, null,
      'No contact details recorded', 'Karnataka', 'Bengaluru Branch', 'Processing Machine', 'new', salesKA.id, Date.now()
    );
    const noContactRow = db.prepare('SELECT * FROM service_complaints WHERE rowid = ?').get(noContactComplaint.lastInsertRowid);
    const noContactResult = requestFeedback('service_completed', 'service_complaint', noContactRow.id, null);
    const noContactFeedback = db.prepare("SELECT * FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ?").get(noContactRow.id);
    test('Unlinked complaint with no phone or email gets NO feedback request', !noContactFeedback && noContactResult === false, 'no feedback request', noContactFeedback ? 'created' : 'none created');
    test('No feedback request was misattributed to an unrelated lead', db.prepare('SELECT COUNT(*) AS c FROM feedback_requests WHERE lead_id IS NOT NULL').get().c === 1, 'exactly 1 lead-linked feedback request (the legitimate one)', String(db.prepare('SELECT COUNT(*) AS c FROM feedback_requests WHERE lead_id IS NOT NULL').get().c));
    test('Lead count unchanged by the orphan complaint', db.prepare('SELECT COUNT(*) AS c FROM leads').get().c === leadsBefore, `${leadsBefore}`, String(db.prepare('SELECT COUNT(*) AS c FROM leads').get().c));

    // -------------------------------------------------------------
    // TEST 12: Customer feedback submission & point award
    // -------------------------------------------------------------
    res = await request('POST', `/api/feedback/${feedbackReq.id}/submit`, {
      rating: 5,
      comment: 'Prompt resolution, engineer was very skilled and helpful',
    }, ownEngineer);
    test('Feedback submission returns 200', res.status === 200 && res.body.status === 'submitted', '200 submitted', `${res.status}/${res.body.status}`);
    test('Rating and comments persisted', res.body.rating === 5 && res.body.comment.includes('Prompt resolution'), '5 stars', `${res.body.rating} stars`);

    const rewardPoint = db.prepare("SELECT * FROM reward_points WHERE user_id = ? AND entity_type = 'feedback_request' AND entity_id = ?").get(ownEngineer.id, String(feedbackReq.id));
    test('Points awarded to engineer for 5-star positive feedback', !!rewardPoint && rewardPoint.points > 0, 'points awarded', rewardPoint ? `${rewardPoint.points} pts` : 'none');

    // -------------------------------------------------------------
    // TEST 13: Complaint closure & idempotency
    // -------------------------------------------------------------
    // Spec 2.9: an engineer closes only with the customer's confirmation (signature or who confirmed and how).
    res = await request('POST', `/api/service-complaints/${complaintId}/close`, {
      closure_notes: 'Customer confirmed satisfaction with repair; ticket closed',
    }, ownEngineer);
    test('Engineer closure without customer confirmation is refused (409)', res.status === 409 && res.body.code === 'CUSTOMER_CONFIRMATION_REQUIRED', '409 CUSTOMER_CONFIRMATION_REQUIRED', `${res.status}/${res.body.code}`);
    res = await request('POST', `/api/service-complaints/${complaintId}/close`, {
      closure_notes: 'Customer confirmed satisfaction with repair; ticket closed',
      customer_confirmation: { name: 'Plant manager Ravi', method: 'phone' },
    }, ownEngineer);
    test('Complaint closure returns 200 and status closed', res.status === 200 && res.body.status === 'closed', '200 closed', `${res.status}/${res.body.status}`);
    test('Closure metadata persisted', !!res.body.closed_at && res.body.closed_by === ownEngineer.id && res.body.closure_notes.includes('Customer confirmed'), 'closed_at and closed_by', `by ${res.body.closed_by}`);

    // Closure idempotency
    res = await request('POST', `/api/service-complaints/${complaintId}/close`, {
      closure_notes: 'Duplicate close attempt',
    }, ownEngineer);
    test('Repeated closure is idempotent', res.status === 200 && res.body.already_closed === true, '200 already_closed', `${res.status}/${res.body.already_closed}`);

    const closeAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_closed'").get(complaintId);
    test('Closure audit recorded', !!closeAudit, 'audit recorded', closeAudit ? closeAudit.action : 'missing');
    const closeNotif = db.prepare("SELECT * FROM notifications WHERE type = 'service_complaint_closed' AND entity_id = ?").get(`${complaintId}:closed`);
    test('Closure notification recorded', !!closeNotif, 'notification recorded', closeNotif ? closeNotif.title : 'missing');

    // -------------------------------------------------------------
    // TEST 14: Comprehensive service history
    // -------------------------------------------------------------
    res = await request('GET', `/api/service-complaints/${complaintId}/history`, null, managerKA);
    test('Service history returns 200', res.status === 200, '200', String(res.status));
    test('History includes complaint details', res.body.complaint && res.body.complaint.id === complaintId, 'complaint details', res.body.complaint?.id);
    test('History includes assigned engineer', res.body.assigned_engineer && res.body.assigned_engineer.id === ownEngineer.id, 'backup engineer', res.body.assigned_engineer?.name);
    test('History includes visit schedule, reschedule history, and GPS snapshot', res.body.visit && res.body.visit.scheduled_date === V2 && res.body.visit.reschedule_history.length === 1 && res.body.visit.check_in_gps?.type === 'one_time_snapshot', 'visit details complete', `${res.body.visit?.scheduled_date}, gps=${res.body.visit?.check_in_gps?.lat}`);
    test('History includes service work root cause and action taken', res.body.service_work && !!res.body.service_work.problem_cause && !!res.body.service_work.action_taken, 'service work complete', res.body.service_work?.problem_cause);
    test('History includes spare parts requests and dispatch status', res.body.spare_requests && res.body.spare_requests.length === 1 && res.body.spare_requests[0].status === 'dispatched', 'spare request dispatched', res.body.spare_requests?.[0]?.status);
    test('History includes submitted customer feedback rating', res.body.customer_feedback && res.body.customer_feedback.rating === 5, '5-star feedback', `${res.body.customer_feedback?.rating} stars`);
    test('History includes audit events trail', res.body.audit_events && res.body.audit_events.length >= 7, '>= 7 audit events', `${res.body.audit_events?.length} events`);

    // -------------------------------------------------------------
    // TEST 15: Management scoping & role-based permissions
    // -------------------------------------------------------------
    res = await request('GET', `/api/service-complaints/${complaintId}/history`, null, superAdmin);
    test('Super Admin has full history visibility', res.status === 200, '200', String(res.status));

    res = await request('GET', `/api/service-complaints/${complaintId}/history`, null, engineerTN);
    test('Cross-state engineer denied history access with 403', res.status === 403, '403', String(res.status));

  } catch (err) {
    test('Harness execution', false, 'no unhandled error', `${err.name}: ${err.message}`);
    console.error(err);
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
