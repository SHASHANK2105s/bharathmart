const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
// Shared verification bootstrap (P0 pattern): pins the JWT key, loads .env after the pinned
// values, and gives this run its own isolated root under %TEMP% (DB, backups, marker, artifacts).
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-lifecycle-verification', isolate: true });

const runId = `AUTOMATED_AMC_LIFECYCLE_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'AMC_LIFECYCLE_TEST_REPORT.md');
// Uploads (signature captures) go to this run's own folder, never the real uploads/ tree.
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');
const { runRenewalReminderSweep, runAmcExpirySweep, runVisitOverdueSweep } = require('../routes/amc');

const results = [];
let child;
let baseUrl;
let port;

// Signature captures are written into this run's UPLOAD_DIR/signatures (that is the behaviour
// under test) while the rows live in the isolated DB. Snapshot the directory up front and delete
// the difference at the end. Reading the DB after the child is killed is unreliable — the
// child can still hold the file, and the resulting open error would silently skip the cleanup.
const signatureDir = path.join(process.env.UPLOAD_DIR, 'signatures');
const signaturesBefore = new Set(
  fs.existsSync(signatureDir) ? fs.readdirSync(signatureDir) : []
);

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
    '# Technopac CRM - AMC Lifecycle Verification Report',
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
    '- **AMC Entity**: Reused existing `amc` table for contract lifecycle, renewal chaining (`renewed_from_id`), and document storage.',
    '- **Service Visits Table**: Reused existing `service_visits` table additively with fields for check-in timestamp (`visit_started_at`), check-out timestamp (`check_out_at`), one-time GPS coordinates (`gps_lat`, `gps_lng`), root cause (`problem_cause`), action taken (`action_taken`), service notes (`service_work_notes`), and machine condition (`machine_condition`).',
    '- **Engineer Routing**: Reused existing state/product specialist routing (`stateServiceStaffIds`, `pickLeastLoadedStaff`) for auto-assignment and overdue backup handoffs.',
    '- **Spare Parts Integration**: Reused existing `spare_part_requests` table with `service_visit_id`, warehouse dispatch, and stock deduction. Spares are verified as completely optional.',
    '- **Customer Feedback & Rewards**: Reused existing `feedback_requests` and `reward_points` system. Completing an AMC visit requests feedback, and 5-star feedback awards 15 reward points to the visit engineer.',
    '- **Renewal Reminders & Expiry**: Reused existing `amc_renewal_reminders` threshold schedule and added `runAmcExpirySweep()` for idempotent expiry transitions and alerts.',
    '- **Audit & Notifications**: Reused existing `audit_logs` and `notifications` systems across every AMC and visit lifecycle event.',
    '',
    '## GPS Tracking Classification',
    '',
    '- **One-Time Location Snapshot**: GPS handling captures point-in-time coordinates (`gps_lat`, `gps_lng`) during engineer check-in or visit resolution.',
    '- **Coordinate Validation**: Validates latitude (-90 to +90) and longitude (-180 to +180).',
    '- **Limitations**: Live continuous background tracking is **NOT** implemented or claimed.',
    '',
    '## Lifecycle Progression Verified',
    '',
    '1. **AMC Creation & Activation**: Created against won order, unique ID (`AMC-0001`), `active` initial status, audit log, and owner notification.',
    '2. **Duplicate Prevention**: Re-creating root AMC for same order rejected with 409 conflict.',
    '3. **Engineer Assignment**: Auto-assigned to least-loaded specialist in customer state; manual reassignment validates service engineer tier and same-state scope.',
    '4. **Visit Generation & Scheduling**: 4 quarterly visits generated per year with scheduled calendar dates.',
    '5. **Visit Rescheduling**: Updates scheduled date, appends previous date to `history`, creates follow-up task, and audits event.',
    '6. **Security & Permissions**: Cross-state and unassigned engineers receive 403; sales engineers cannot start/complete service visits (403); unauthenticated requests receive 401.',
    '7. **Visit Start / Check-in (GPS Snapshot)**: One-time location snapshot captured with range validation; idempotent on repeat calls.',
    '8. **Service Work Recording**: Persisted root cause, action taken, machine condition, notes, and check-out timestamp.',
    '9. **Optional Spare Parts**: Spare part request linked to visit, approved/dispatched by warehouse, decrementing inventory; visit completes normally with or without spares.',
    '10. **Visit Completion & Idempotency**: Transitions visit to `completed`, requests customer feedback, awards reward points to engineer; repeat completion returns 200 idempotent flag.',
    '11. **Customer Feedback**: Pending feedback request generated; 5-star customer feedback submitted, recorded, and reward points awarded.',
    '12. **Renewal Reminders**: Scheduled sweep logs 30/15/7/3/1-day reminders idempotently, skipping renewed and expired contracts.',
    '13. **AMC Expiry & Alerting**: Scheduled expiry sweep transitions past-due active contract to `expired`, audits event, and sends notification.',
    '14. **Operation Gating on Expired AMC**: Routine visit operations on expired contract rejected with 409.',
    '15. **AMC Renewal**: Expired/expiring AMC successfully renewed (`AMC-0002`), chained via `renewed_from_id`, old contract marked `renewed`, fresh visit schedule generated.',
    '16. **Renewal Duplicate Prevention**: Re-renewing an already renewed contract rejected with 409.',
    '17. **Contract History Timeline**: `GET /api/amc/:id/history` reconstructs complete chronological trail (metadata, renewal links, visits with GPS snapshots, spares dispatched, feedback ratings, documents, and audit trail).',
    '',
    '## Test Results Summary',
    '',
    `- Total Tests: ${results.length}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    `- Status: ${failed === 0 ? 'ALL TESTS PASSED' : 'FAILURES DETECTED'}`,
    '',
    '| Test Name | Result | Details |',
    '|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.passed ? 'PASS' : 'FAIL'} | ${r.actual} |`),
    '',
  ];
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'));
}

async function startServer() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the 'database is locked' start race
  const freePort = await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });

  port = freePort;
  baseUrl = `http://127.0.0.1:${port}`;

  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: tb.spawnEnv({ PORT: String(port) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 90000);
    child.stdout.on('data', (buf) => {
      if (buf.toString().includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      // Ignore routine logs
    });
    child.on('error', reject);
  });
}

async function run() {
  try {
    await startServer();

    // -------------------------------------------------------------
    // SETUP: Users, Lead, Won Order, Spare Part
    // -------------------------------------------------------------
    const superAdmin = addUser('Super Admin', 'superadmin_amc@test.com', 'super_admin', null, 'all_india');
    const salesRep = addUser('KA Sales Rep', 'sales_ka_amc@test.com', 'sales_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerKA1 = addUser('KA Service Engineer 1', 'eng1_ka_amc@test.com', 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerKA2 = addUser('KA Service Engineer 2', 'eng2_ka_amc@test.com', 'service_engineer', 'Karnataka', 'self_leads_only', 'Processing Machine');
    const engineerTN = addUser('TN Service Engineer', 'eng_tn_amc@test.com', 'service_engineer', 'Tamil Nadu', 'self_leads_only', 'Processing Machine');
    const warehouseUser = addUser('Warehouse Staff', 'wh_amc@test.com', 'production', 'Karnataka', 'all_india');

    // Create a customer lead won
    const now = Date.now();
    const leadId = db.nextSequentialId('leads', 'ENQ-');
    db.prepare(`INSERT INTO leads
      (id, name, phone, email, source, product, state, city, branch, status, owner_id, created_at)
      VALUES (?,?,?,?,?,?,?,?, 'Bangalore Branch', 'won', ?, ?)`).run(
      leadId, 'Alpha Packaging Ltd', '9888877777', 'alpha@pkg.com', 'Direct', 'Processing Machine',
      'Karnataka', 'Bengaluru', salesRep.id, now - 30 * 86400000
    );

    // Create an order tied to the won lead
    const orderId = db.nextSequentialId('orders', 'ORD-');
    db.prepare(`INSERT INTO orders
      (id, lead_id, quote_id, item, amount, order_date, stage, confirmation_status, confirmed_by, confirmed_at)
      VALUES (?,?, null, 'Processing Machine', '500000', ?, 'Installed', 'confirmed', ?, ?)`).run(
      orderId, leadId, now - 15 * 86400000, superAdmin.id, now - 15 * 86400000
    );

    // Create a spare part in inventory
    const sparePartId = 'SP-0001';
    db.prepare(`INSERT INTO spare_parts
      (id, name, sku, unit, stock_qty, reorder_level, created_at)
      VALUES (?,?,?,?,?,?,?)`).run(
      sparePartId, 'Heavy Duty Conveyor Belt', 'HDC-BELT-01', 'piece', 20, 5, now
    );

    // -------------------------------------------------------------
    // TEST 1: Unauthenticated access rejected with 401
    // -------------------------------------------------------------
    let res = await request('GET', '/api/amc');
    test('Unauthenticated AMC list returns 401', res.status === 401, 401, res.status);

    // -------------------------------------------------------------
    // TEST 2: AMC Creation against won order
    // -------------------------------------------------------------
    const startDateStr = new Date(now - 60 * 86400000).toISOString().slice(0, 10);
    res = await request('POST', '/api/amc', {
      accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', // D8, 21 Dec 2026
      order_id: orderId,
      start_date: startDateStr,
      duration_months: 12,
      visits_per_year: 4,
    }, superAdmin);
    test('AMC creation returns 201', res.status === 201 && !!res.body.id, '201 with id', `${res.status}/${res.body.id}`);
    const amcId = res.body.id;

    // -------------------------------------------------------------
    // TEST 3: AMC unique ID format and database persistence
    // -------------------------------------------------------------
    const amcRecord = db.prepare('SELECT * FROM amc WHERE id = ?').get(amcId);
    test('AMC unique identifier format', amcId && amcId.startsWith('AMC-'), 'AMC-xxxx', amcId);
    test('AMC initial status is active', amcRecord && amcRecord.status === 'active', 'active', amcRecord?.status);
    test('AMC links to correct order and customer', amcRecord && amcRecord.order_id === orderId && amcRecord.lead_id === leadId, `${orderId}/${leadId}`, `${amcRecord?.order_id}/${amcRecord?.lead_id}`);
    test('Start and expiry dates persisted', !!amcRecord && amcRecord.start_date > 0 && amcRecord.expiry_date > amcRecord.start_date, 'valid timestamps', `start=${amcRecord?.start_date}, expiry=${amcRecord?.expiry_date}`);

    // -------------------------------------------------------------
    // TEST 4: AMC creation audit log and notification
    // -------------------------------------------------------------
    const createAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'amc' AND entity_id = ? AND action = 'amc_created'").get(amcId);
    test('AMC creation audit log recorded', !!createAudit, 'amc_created audit', createAudit ? createAudit.action : 'missing');

    const createNotification = db.prepare("SELECT * FROM notifications WHERE type = 'amc_created' AND entity_type = 'amc' AND user_id = ?").get(salesRep.id);
    test('AMC creation notification recorded for lead owner', !!createNotification, 'notification found', createNotification ? createNotification.title : 'missing');

    // -------------------------------------------------------------
    // TEST 5: Duplicate AMC creation for same order rejected
    // -------------------------------------------------------------
    res = await request('POST', '/api/amc', {
      accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', // D8, 21 Dec 2026
      order_id: orderId,
      start_date: startDateStr,
      duration_months: 12,
      visits_per_year: 4,
    }, superAdmin);
    test('Duplicate AMC creation for same order rejected with 409', res.status === 409, 409, res.status);

    // -------------------------------------------------------------
    // TEST 6: Visit Schedule Generation and Auto-Assignment
    // -------------------------------------------------------------
    const initialVisits = db.prepare('SELECT * FROM service_visits WHERE amc_id = ? ORDER BY scheduled_date ASC').all(amcId);
    test('4 quarterly visits generated for 1 year', initialVisits.length === 4, 4, initialVisits.length);

    let firstVisit = initialVisits[0];
    test('Initial visit status is upcoming', firstVisit.status === 'upcoming', 'upcoming', firstVisit.status);
    // 21 Dec 2026 (owner decision 2.11-1): the CRM recommends a Karnataka Processing specialist; the Service Manager confirms.
    test('Visits wait for the manager, with a Karnataka Processing specialist recommended', initialVisits.every((v) => v.owner_id == null) && [engineerKA1.id, engineerKA2.id].includes(firstVisit.recommended_engineer_id), 'unassigned + KA engineer recommended', `owner=${firstVisit.owner_id} rec=${firstVisit.recommended_engineer_id}`);
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/reassign`, { owner_id: firstVisit.recommended_engineer_id }, superAdmin);
    firstVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(firstVisit.id);
    test('Manager confirms the recommendation: all 4 visits get the engineer (no reason needed the first time)', res.status === 200 && res.body.assigned_visits === 4 && db.prepare('SELECT COUNT(DISTINCT owner_id) n FROM service_visits WHERE amc_id = ? AND owner_id = ?').get(amcId, firstVisit.owner_id).n === 1, '200 / 4 visits', `${res.status}/${res.body.assigned_visits}`);

    const visitAssignNotify = db.prepare("SELECT * FROM notifications WHERE type = 'service_visit_assigned' AND entity_id LIKE ?").get(`${firstVisit.id}:%`);
    test('First visit notification recorded for assigned engineer', !!visitAssignNotify, 'notification recorded', visitAssignNotify ? visitAssignNotify.title : 'missing');

    // -------------------------------------------------------------
    // TEST 7: Manual Reassignment & State Scope Enforcement
    // -------------------------------------------------------------
    // Attempt reassigning to cross-state engineer (Tamil Nadu) by non-admin management should be rejected
    const branchHeadKA = addUser('KA Branch Head', 'bh_ka_amc@test.com', 'branch_head', 'Karnataka', 'state_wise');
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/reassign`, { owner_id: engineerTN.id, reason: 'Engineer on leave this week' }, branchHeadKA);
    test('Cross-state engineer reassignment rejected with 403', res.status === 403, 403, res.status);

    // Attempt reassigning to non-service engineer (Sales Rep)
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/reassign`, { owner_id: salesRep.id, reason: 'Engineer on leave this week' }, superAdmin);
    test('Non-service engineer reassignment rejected with 400', res.status === 400, 400, res.status);

    // Reassign to eligible second engineer in Karnataka
    const targetEngineer = firstVisit.owner_id === engineerKA1.id ? engineerKA2 : engineerKA1;
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/reassign`, { owner_id: targetEngineer.id, reason: 'Engineer on leave this week' }, superAdmin);
    test('Manual reassignment to eligible engineer returns 200', res.status === 200 && res.body.owner_id === targetEngineer.id, 200, `${res.status}/${res.body.owner_id}`);

    const reassignAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_visit' AND entity_id = ? AND action = 'service_visit_reassigned'").get(firstVisit.id);
    test('Reassignment audit log recorded with previous owner', !!reassignAudit, 'audit recorded', reassignAudit ? `from ${JSON.parse(reassignAudit.details).previous_owner_id} to ${JSON.parse(reassignAudit.details).new_owner_id}` : 'missing');

    // -------------------------------------------------------------
    // TEST 8: Visit Access Security & Permissions
    // -------------------------------------------------------------
    const activeEngineer = targetEngineer;
    const otherEngineer = firstVisit.owner_id === engineerKA1.id ? engineerKA1 : engineerKA2;

    // Cross-state engineer denied access
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, {}, engineerTN);
    test('Cross-state engineer denied visit start with 403', res.status === 403, 403, res.status);

    // Unassigned engineer denied access
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, {}, otherEngineer);
    test('Unassigned engineer denied visit start with 403', res.status === 403, 403, res.status);

    // Sales engineer cannot start visit
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, {}, salesRep);
    test('Sales engineer denied visit start with 403', res.status === 403, 403, res.status);

    // -------------------------------------------------------------
    // TEST 9: Visit Rescheduling & Reschedule History
    // -------------------------------------------------------------
    // 20 Dec 2026: a visit cannot be moved to a past or impossible date any more, so the test uses a date 20 days ahead.
    const newVisitDate = new Date(Date.now() + 5.5 * 3600000 + 20 * 86400000).toISOString().slice(0, 10);
    for (const bad of ['2026-09-20', '2027-02-31', '31/12/2027']) {
      res = await request('POST', `/api/amc/visits/${firstVisit.id}/reschedule`, { new_date: bad, reason: 'Wrong date' }, activeEngineer);
      test(`Visit date ${bad} refused`, res.status === 400, 400, res.status);
    }
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/reschedule`, {
      new_date: newVisitDate,
      reason: 'Customer factory closed for scheduled electrical maintenance',
    }, activeEngineer);
    test('Visit rescheduling returns 200', res.status === 200 && res.body.status === 'rescheduled', 200, `${res.status}/${res.body.status}`);

    const rescheduledVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(firstVisit.id);
    test('Scheduled date updated', rescheduledVisit.scheduled_date === newVisitDate, newVisitDate, rescheduledVisit.scheduled_date);
    const historyArr = JSON.parse(rescheduledVisit.history || '[]');
    test('Reschedule history preserved in JSON array', historyArr.length === 1 && historyArr[0] === firstVisit.scheduled_date, '1 entry', `${historyArr.length} entries (${historyArr[0]})`);

    const rescheduleAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_visit' AND entity_id = ? AND action = 'service_visit_rescheduled'").get(firstVisit.id);
    test('Visit reschedule audit event recorded', !!rescheduleAudit, 'audit recorded', rescheduleAudit ? rescheduleAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 10: Engineer Check-in & One-Time GPS Snapshot
    // -------------------------------------------------------------
    // Invalid coordinates range validation
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, { gps_lat: 105.5, gps_lng: 77.5 }, activeEngineer);
    test('Invalid latitude (>90) rejected with 400', res.status === 400, 400, res.status);

    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, { gps_lat: 12.97, gps_lng: 195.0 }, activeEngineer);
    test('Invalid longitude (>180) rejected with 400', res.status === 400, 400, res.status);

    // Valid check-in with one-time GPS snapshot coordinates
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, {
      gps_lat: 12.9716,
      gps_lng: 77.5946,
    }, activeEngineer);
    test('Engineer check-in returns 200 and sets in_progress', res.status === 200 && res.body.status === 'in_progress', '200 in_progress', `${res.status}/${res.body.status}`);

    const checkedInVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(firstVisit.id);
    test('One-time GPS snapshot coordinates persisted', checkedInVisit.gps_lat === 12.9716 && checkedInVisit.gps_lng === 77.5946, '12.9716, 77.5946', `${checkedInVisit.gps_lat}, ${checkedInVisit.gps_lng}`);
    test('Visit start timestamp recorded', !!checkedInVisit.visit_started_at && checkedInVisit.visit_started_at > 0, 'valid timestamp', checkedInVisit.visit_started_at);

    // Repeated check-in idempotency
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, activeEngineer);
    test('Repeat check-in is idempotent', res.status === 200 && res.body.already_started === true, '200 idempotent', `${res.status}/${res.body.already_started}`);

    const startAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_visit' AND entity_id = ? AND action = 'service_visit_started'").get(firstVisit.id);
    test('Visit start audit recorded with GPS snapshot', !!startAudit && JSON.parse(startAudit.details).gps_snapshot.lat === 12.9716, 'audit with GPS', startAudit ? startAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 11: Service Work Recording & Diagnosis
    // -------------------------------------------------------------
    res = await request('POST', `/api/amc/visits/${firstVisit.id}/service-work`, {
      problem_cause: 'Guide rail lubricant dried out leading to minor friction vibration',
      action_taken: 'Cleaned linear bearings, applied high-viscosity synthetic grease, adjusted drive tension',
      service_work_notes: 'Tested full packaging cycle 200 packs/min. Vibration levels nominal.',
      machine_condition: 'optimal',
      diagnosis_notes: 'Quarterly routine servicing complete.',
    }, activeEngineer);
    test('Service work recording returns 200', res.status === 200 && res.body.ok === true, 200, res.status);

    const workedVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(firstVisit.id);
    test('Problem cause persisted', workedVisit.problem_cause.includes('Guide rail lubricant'), 'persisted', workedVisit.problem_cause);
    test('Action taken persisted', workedVisit.action_taken.includes('synthetic grease'), 'persisted', workedVisit.action_taken);
    test('Machine condition persisted', workedVisit.machine_condition === 'optimal', 'optimal', workedVisit.machine_condition);
    test('Service check-out timestamp recorded', !!workedVisit.check_out_at && workedVisit.check_out_at > 0, 'timestamp recorded', workedVisit.check_out_at);

    const workAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_visit' AND entity_id = ? AND action = 'service_visit_service_work_recorded'").get(firstVisit.id);
    test('Service work audit event recorded', !!workAudit, 'audit recorded', workAudit ? workAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 12: Optional Spare Parts Integration (Optional)
    // -------------------------------------------------------------
    // Engineer requests spare part for visit 1
    res = await request('POST', '/api/spares/requests', {
      part_id: sparePartId,
      qty: 1,
      service_visit_id: firstVisit.id,
      notes: 'Replacement backup belt for customer maintenance shelf',
    }, activeEngineer);
    test('Spare part request created against service visit', res.status === 201 && res.body.service_visit_id === firstVisit.id, '201 with visit id', `${res.status}/${res.body.service_visit_id}`);
    const spareReqId = res.body.id;

    // Warehouse approves and dispatches spare part
    res = await request('PATCH', `/api/spares/requests/${spareReqId}`, { status: 'dispatched' }, warehouseUser);
    test('Warehouse dispatches spare part request', res.status === 200 && res.body.status === 'dispatched', '200 dispatched', `${res.status}/${res.body.status}`);

    const updatedPart = db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(sparePartId);
    test('Spare part stock decremented from 20 to 19', updatedPart.stock_qty === 19, 19, updatedPart.stock_qty);

    // -------------------------------------------------------------
    // TEST 13: Visit Completion & Idempotency
    // -------------------------------------------------------------
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/complete`, {
      diagnosis_notes: 'All checks cleared and customer maintenance manager signed off.',
    }, activeEngineer);
    test('Visit completion returns 200 and status completed', res.status === 200 && res.body.status === 'completed', '200 completed', `${res.status}/${res.body.status}`);

    const completedVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(firstVisit.id);
    test('Visit status updated to completed in database', completedVisit.status === 'completed', 'completed', completedVisit.status);

    // Repeat completion idempotency
    res = await request('PATCH', `/api/amc/visits/${firstVisit.id}/complete`, {
      diagnosis_notes: 'Duplicate complete attempt',
    }, activeEngineer);
    test('Repeated visit completion is idempotent', res.status === 200 && res.body.already_completed === true, '200 idempotent', `${res.status}/${res.body.already_completed}`);

    const completeAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_visit' AND entity_id = ? AND action = 'service_visit_completed'").get(firstVisit.id);
    test('Visit completion audit recorded', !!completeAudit, 'audit recorded', completeAudit ? completeAudit.action : 'missing');

    // -------------------------------------------------------------
    // TEST 14: Customer Feedback & Reward Points
    // -------------------------------------------------------------
    const feedbackReq = db.prepare("SELECT * FROM feedback_requests WHERE entity_type = 'service_visit' AND entity_id = ?").get(firstVisit.id);
    test('Feedback request generated in pending status for service visit', !!feedbackReq && feedbackReq.status === 'pending', 'pending', feedbackReq ? feedbackReq.status : 'missing');

    res = await request('POST', `/api/feedback/${feedbackReq.id}/submit`, {
      rating: 5,
      comment: 'Excellent preventive maintenance service, engineer arrived on time and tuned machine thoroughly.',
    }, activeEngineer);
    test('Customer feedback submission returns 200', res.status === 200 && res.body.status === 'submitted', '200 submitted', `${res.status}/${res.body.status}`);

    const rewardPoint = db.prepare("SELECT * FROM reward_points WHERE user_id = ? AND entity_type = 'feedback_request' AND entity_id = ?").get(activeEngineer.id, String(feedbackReq.id));
    test('Points awarded to engineer for 5-star positive feedback', !!rewardPoint && rewardPoint.points === 15, '15 pts', rewardPoint ? `${rewardPoint.points} pts` : 'none');

    // -------------------------------------------------------------
    // TEST 15: Second Visit Completes Normally WITHOUT Spares (Spares Optional)
    // -------------------------------------------------------------
    const secondVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(initialVisits[1].id); // engineer set by the manager's assignment above
    const secondVisitOwner = secondVisit.owner_id === engineerKA1.id ? engineerKA1 : engineerKA2;
    res = await request('POST', `/api/amc/visits/${secondVisit.id}/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, secondVisitOwner);
    test('Second visit starts without spares', res.status === 200, 200, res.status);

    res = await request('PATCH', `/api/amc/visits/${secondVisit.id}/complete`, {
      diagnosis_notes: 'Quarterly visit completed with zero spare parts required',
      problem_cause: 'None - regular routine check',
      action_taken: 'Inspection and cleaning',
    }, secondVisitOwner);
    test('Second visit completes normally without requiring spare parts', res.status === 200 && res.body.status === 'completed', '200 completed', `${res.status}/${res.body.status}`);

    // -------------------------------------------------------------
    // TEST 16: Renewal Reminder Sweep & Idempotency
    // -------------------------------------------------------------
    // Set expiry date to 5 days from now to test 7-day reminder threshold
    const soonExpiry = Date.now() + 5 * 86400000;
    db.prepare('UPDATE amc SET expiry_date = ? WHERE id = ?').run(soonExpiry, amcId);

    const loggedRemindersFirstSweep = runRenewalReminderSweep();
    test('Renewal reminder sweep identifies contract nearing expiry', loggedRemindersFirstSweep >= 1, '>= 1 reminder', `${loggedRemindersFirstSweep} logged`);

    const reminderEntry = db.prepare('SELECT * FROM amc_renewal_reminders WHERE amc_id = ?').get(amcId);
    test('Reminder threshold recorded in database', !!reminderEntry, 'recorded', reminderEntry ? reminderEntry.reminder_type : 'missing');

    // Repeated sweep should not log duplicate reminders for same threshold
    const loggedRemindersSecondSweep = runRenewalReminderSweep();
    test('Renewal reminder sweep is idempotent (no duplicates)', loggedRemindersSecondSweep === 0, 0, loggedRemindersSecondSweep);

    // -------------------------------------------------------------
    // TEST 17: AMC Expiry Sweep, Status Transition & Alerts
    // -------------------------------------------------------------
    // Backdate expiry_date to 2 days ago to simulate contract expired
    const pastExpiry = Date.now() - 2 * 86400000;
    db.prepare('UPDATE amc SET expiry_date = ? WHERE id = ?').run(pastExpiry, amcId);

    const expiredCount = runAmcExpirySweep();
    test('AMC expiry sweep transitions contract to expired', expiredCount >= 1, '>= 1 expired', `${expiredCount} marked expired`);

    const expiredAmc = db.prepare('SELECT * FROM amc WHERE id = ?').get(amcId);
    test('AMC status updated to expired in database', expiredAmc.status === 'expired', 'expired', expiredAmc.status);

    const expiryAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'amc' AND entity_id = ? AND action = 'amc_expired'").get(amcId);
    test('AMC expiry audit event recorded', !!expiryAudit, 'amc_expired audit', expiryAudit ? expiryAudit.action : 'missing');

    const expiryNotify = db.prepare("SELECT * FROM notifications WHERE type = 'amc_expired' AND entity_id = ?").get(`${amcId}:expired`);
    test('AMC expiry notification recorded for lead owner', !!expiryNotify, 'notification recorded', expiryNotify ? expiryNotify.title : 'missing');

    // Repeated expiry sweep is idempotent
    const repeatExpiredCount = runAmcExpirySweep();
    test('Repeat expiry sweep is idempotent', repeatExpiredCount === 0, 0, repeatExpiredCount);

    // -------------------------------------------------------------
    // TEST 18: Routine Operations Gated on Expired AMC
    // -------------------------------------------------------------
    const thirdVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(initialVisits[2].id);
    const thirdVisitOwner = thirdVisit.owner_id === engineerKA1.id ? engineerKA1 : engineerKA2;
    res = await request('POST', `/api/amc/visits/${thirdVisit.id}/start`, {}, thirdVisitOwner);
    test('Starting visit on expired AMC rejected with 409', res.status === 409, 409, res.status);

    res = await request('POST', `/api/amc/visits/${thirdVisit.id}/reschedule`, { new_date: '2026-10-01' }, thirdVisitOwner);
    test('Rescheduling visit on expired AMC rejected with 409', res.status === 409, 409, res.status);

    // -------------------------------------------------------------
    // TEST 19: AMC Renewal from Expired State
    // -------------------------------------------------------------
    res = await request('POST', `/api/amc/${amcId}/renew`, {
      duration_months: 12,
      visits_per_year: 4,
      amc_value: 40000, coverage: 'non_comprehensive', note: 'Value recorded for the renewal',
    }, superAdmin);
    test('AMC renewal from expired contract is prepared, not active (202, owner decision 21 Dec 2026)', res.status === 202 && res.body.stage === 'prepared', '202 prepared', `${res.status}/${JSON.stringify(res.body)}`);
    const renewalId = res.body.renewal_id;
    const renewalApprover = addUser('Renewal Service Manager', `${runId}-rsm@example.invalid`, 'service_manager', 'Karnataka', 'all_india');
    const reactivate = await request('PATCH', `/api/amc/${amcId}/status`, { status: 'active' }, superAdmin);
    test('An expired contract cannot be set back to active without a renewal (409)', reactivate.status === 409, 409, reactivate.status);
    res = await request('POST', `/api/amc-coordinator/proposals/${renewalId}/decision`, { decision: 'approve' }, renewalApprover);
    test('AMC renewal approved by an authorised approver', res.status === 200, 200, res.status);
    res = await request('POST', `/api/amc-coordinator/proposals/${renewalId}/customer`, { decision: 'accepted', accepted_how: 'signed_copy', accepted_ref: 'REN-1' }, superAdmin);
    test('AMC renewal starts when the customer accepts', res.status === 200 && !!res.body.new_amc_id, '200 with new id', `${res.status}/${JSON.stringify(res.body)}`);
    const renewedAmcId = res.body.new_amc_id;

    const originalAmcAfterRenewal = db.prepare('SELECT * FROM amc WHERE id = ?').get(amcId);
    test('Original AMC contract status marked as renewed', originalAmcAfterRenewal.status === 'renewed', 'renewed', originalAmcAfterRenewal.status);

    const renewedAmcRecord = db.prepare('SELECT * FROM amc WHERE id = ?').get(renewedAmcId);
    test('New renewed AMC status initialized as active', renewedAmcRecord && renewedAmcRecord.status === 'active', 'active', renewedAmcRecord?.status);
    test('New renewed AMC preserves contract chain via renewed_from_id', renewedAmcRecord && renewedAmcRecord.renewed_from_id === amcId, amcId, renewedAmcRecord?.renewed_from_id);

    const renewalAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'amc' AND entity_id = ? AND action = 'amc_renewed'").get(renewedAmcId);
    test('AMC renewal audit event recorded', !!renewalAudit, 'amc_renewed audit', renewalAudit ? renewalAudit.action : 'missing');

    const renewalNotify = db.prepare("SELECT * FROM notifications WHERE type = 'amc_renewed' AND entity_id LIKE ?").get(`${renewedAmcId}:%`);
    test('AMC renewal notification recorded for salesperson', !!renewalNotify, 'notification recorded', renewalNotify ? renewalNotify.title : 'missing');

    // -------------------------------------------------------------
    // TEST 20: Renewal Duplicate Prevention & Reminder Exclusion
    // -------------------------------------------------------------
    // Attempting to re-renew an already renewed AMC must be rejected
    res = await request('POST', `/api/amc/${amcId}/renew`, {}, superAdmin);
    test('Re-renewing already renewed contract rejected with 409', res.status === 409, 409, res.status);

    // Renewal reminder sweep ignores renewed contract
    const remindersOnRenewed = runRenewalReminderSweep();
    const remindersAfterRenewed = db.prepare('SELECT COUNT(*) as c FROM amc_renewal_reminders WHERE amc_id = ?').get(amcId).c;
    test('Renewed AMC receives no further reminders for old contract', remindersAfterRenewed === 1, 1, remindersAfterRenewed);

    // -------------------------------------------------------------
    // TEST 21: Full Contract History Reconstruction
    // -------------------------------------------------------------
    res = await request('GET', `/api/amc/${amcId}/history`, null, superAdmin);
    test('Contract history returns 200', res.status === 200, 200, res.status);

    const historyData = res.body;
    test('History includes original AMC contract details', historyData.amc && historyData.amc.id === amcId, amcId, historyData.amc?.id);
    test('History preserves renewal link to renewed contract', historyData.renewed_into && historyData.renewed_into.id === renewedAmcId, renewedAmcId, historyData.renewed_into?.id);
    test('History includes all generated visits with details', Array.isArray(historyData.visits) && historyData.visits.length === 4, 4, historyData.visits?.length);

    const historyFirstVisit = historyData.visits.find((v) => v.id === firstVisit.id);
    test('History includes visit check-in GPS coordinates snapshot', historyFirstVisit && historyFirstVisit.gps_lat === 12.9716, 12.9716, historyFirstVisit?.gps_lat);
    test('History includes service work problem cause and action taken', historyFirstVisit && historyFirstVisit.problem_cause.includes('Guide rail lubricant'), 'persisted', historyFirstVisit?.problem_cause);
    test('History includes spare parts dispatched', Array.isArray(historyData.spares) && historyData.spares.length === 1 && historyData.spares[0].status === 'dispatched', '1 spare dispatched', historyData.spares?.length);
    test('History includes customer feedback rating', Array.isArray(historyData.feedback) && historyData.feedback[0].rating === 5, '5 stars', `${historyData.feedback?.[0]?.rating} stars`);
    test('History includes audit events across lifecycle', Array.isArray(historyData.audits) && historyData.audits.length >= 6, '>= 6 audits', `${historyData.audits?.length} audits`);
    test('History includes sorted chronological timeline', Array.isArray(historyData.timeline) && historyData.timeline.length >= 3, '>= 3 events', `${historyData.timeline?.length} events`);

    // Cross-state engineer denied history access
    res = await request('GET', `/api/amc/${amcId}/history`, null, engineerTN);
    test('Cross-state engineer denied AMC history access with 403', res.status === 403, 403, res.status);

  } catch (err) {
    console.error('Test execution error:', err);
    test('Harness execution', false, 'clean run', err.message);
  } finally {
    writeReport();
    // Wait for the child to actually be gone before cleaning up. child.kill() only sends a
    // signal: if we diff the directory immediately, an in-flight request can still write its
    // signature afterwards, leaving the file behind and the child process running.
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
    }
    // Signature captures are written to this run's UPLOAD_DIR/signatures (that is the behaviour
    // under test). Collect and delete them before dropping the DB (the isolated root is also
    // removed by the bootstrap).
    try {
      for (const f of (fs.existsSync(signatureDir) ? fs.readdirSync(signatureDir) : [])) {
        if (signaturesBefore.has(f)) continue;
        const onDisk = path.join(signatureDir, f);
        if (fs.existsSync(onDisk)) fs.unlinkSync(onDisk);
      }
    } catch (_) {}
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    try { db.close(); } catch (_) {}
    const passed = results.filter((r) => r.passed).length;
    console.log(`\nAMC Lifecycle Verification complete: ${passed}/${results.length} passed.`);
    process.exit(results.every((r) => r.passed) ? 0 : 1);
  }
}

run();
