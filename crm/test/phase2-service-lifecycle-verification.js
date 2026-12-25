/**
 * Technopac CRM — Service Engineer Phase 2 (P1 Service Lifecycle Continuity)
 * Automated Verification Suite
 *
 * Verifies:
 * 1. GAP-04 Canonical Relationship: Service Complaint (1) -> Service Visit(s) (N)
 * 2. Full Service Execution Progression:
 *    Request -> Assignment -> Visit Schedule -> Check-in (GPS) -> Diagnosis/Work ->
 *    Customer Digital Signature -> Resolution -> Closure -> Reopen
 * 3. Multi-Visit Support: 0, 1, and N visits per complaint
 * 4. Bi-Directional Synchronization between complaints and visits
 * 5. Machine & Warranty Context Persistence across all endpoints
 * 6. RBAC & IDOR: Cross-branch protection (403), role enforcement, invalid transition guards
 * 7. Historical Records & Data Integrity
 */

const http = require('http');
const assert = require('assert');

// 20 Dec 2026: own throwaway database and server (it used to write to the development server on port 5000).
const fixture = require('./_service-engineer-fixture')('phase2-service-engineer');
const ENGINEER_ID = fixture.engineerId;
let BASE_URL = '';

function request(method, path, body = null, cookie = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers['Cookie'] = cookie;

    const req = http.request(url, { method, headers }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) { json = data; }
        const resCookie = res.headers['set-cookie'] ? res.headers['set-cookie'][0].split(';')[0] : cookie;
        resolve({ status: res.statusCode, statusText: res.statusMessage, headers: res.headers, cookie: resCookie, body: json });
      });
    });

    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function login(email, password) {
  const res = await request('POST', '/api/auth/login', { email, password });
  assert.strictEqual(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.body)}`);
  return res.cookie;
}

// Valid 64x64 PNG as base64 data URL
const SAMPLE_SIGNATURE_DATAURL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAMklEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOBnAx+8AAEZp4iFAAAAAElFTkSuQmCC';

async function runTests() {
  BASE_URL = await fixture.start();
  console.log('================================================================');
  console.log('TECHNOPAC CRM — SERVICE ENGINEER PHASE 2 VERIFICATION SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      if (err.stack) console.error(err.stack);
      failed++;
    }
  }

  // 1. Authentications
  console.log('1. Authentication Setup...');
  const seCookie = await login('svc.eng@technopac.com', 'staff123'); // Karnataka Service Engineer (ID 20)
  const saCookie = await login('admin@technopac.com', 'admin123');    // Super Admin
  const bhCookie = await login('qa.salesmanager@technopac.com', 'staff123'); // Karnataka Branch Head (ID 238)
  const salesCookie = await login('sales.karnataka@technopac.com', 'staff123'); // Sales Engineer (Tier sales_engineer)
  const crossSeCookie = await login('test.newse@technopac.com', 'staff123'); // Telangana Service Engineer (Cross-state)
  console.log('   Authenticated: Service Engineer (KA), Super Admin, Branch Head (KA), Sales Engineer (KA), Service Engineer (TS)\n');

  let testComplaintId = null;
  let testVisitId = null;
  let secondVisitId = null;

  // 2. Lifecycle: Create Service Request / Complaint with Machine and Warranty context
  console.log('2. Service Request Creation with Asset & Warranty Context...');
  await test('POST /api/service-complaints creates complaint with machine_id', async () => {
    const uniqueSuffix = Date.now().toString().slice(-6);
    const res = await request('POST', '/api/service-complaints', {
      name: 'Phase 2 Test Packaging Unit ' + uniqueSuffix,
      phone: '98' + Math.floor(10000000 + Math.random() * 90000000),
      company: 'Phase 2 Test Agro Foods',
      state: 'Karnataka',
      city: 'Bengaluru',
      machine_id: 'MCH-0001',
      complaint: 'Sealing temperature sensor fluctuation ' + uniqueSuffix,
      priority: 'high',
      source: 'Portal'
    }, seCookie);

    assert.strictEqual(res.status, 201);
    assert.ok(res.body.id);
    assert.ok(res.body.id.startsWith('SC-'));
    assert.strictEqual(res.body.machine_id, 'MCH-0001');
    assert.strictEqual(res.body.status, 'assigned'); // Auto-assigned to Karnataka service engineer (ID 20)
    assert.strictEqual(res.body.owner_id, ENGINEER_ID);
    testComplaintId = res.body.id;
  });

  await test('GET /api/service-complaints/:id returns machine and warranty context', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.id, testComplaintId);
    assert.strictEqual(res.body.machine_id, 'MCH-0001');
    assert.ok(res.body.machine_model);
    assert.ok(res.body.warranty_status);
  });

  // 3. Service Complaint -> Visits: Initially 0 visits
  console.log('\n3. Canonical Relationship: Complaint -> Visits (0 initially)...');
  await test('GET /api/service-complaints/:id/visits returns empty array initially (0 visits)', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}/visits`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.strictEqual(res.body.length, 0, 'New complaint should have 0 visits initially');
  });

  // 4. Scheduling Visit 1
  console.log('\n4. Service Visit Scheduling...');
  await test('POST /api/service-complaints/:id/visit/schedule creates linked service_visits record', async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const schedDate = tomorrow.toISOString().slice(0, 10);

    const res = await request('POST', `/api/service-complaints/${testComplaintId}/visit/schedule`, {
      visit_scheduled_date: schedDate
    }, seCookie);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);
    assert.ok(res.body.visit_id);
    assert.ok(res.body.visit_id.startsWith('SV-'));
    testVisitId = res.body.visit_id;
  });

  await test('GET /api/service-complaints/:id/visits returns 1 linked visit', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}/visits`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    const v = res.body[0];
    assert.strictEqual(v.id, testVisitId);
    assert.strictEqual(v.service_complaint_id, testComplaintId);
    assert.strictEqual(v.owner_id, ENGINEER_ID);
    assert.strictEqual(v.machine_id, 'MCH-0001');
  });

  await test('GET /api/amc/visits/:id shows linked complaint context and machine info', async () => {
    const res = await request('GET', `/api/amc/visits/${testVisitId}`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.id, testVisitId);
    assert.strictEqual(res.body.service_complaint_id, testComplaintId);
    assert.strictEqual(res.body.complaint_id, testComplaintId);
    assert.strictEqual(res.body.machine_id, 'MCH-0001');
    assert.ok(res.body.warranty_status);
  });

  // 5. Start Visit / Check-in with GPS snapshot
  console.log('\n5. Visit Check-in & In-Progress Transition...');
  await test('POST /api/amc/visits/:id/start updates visit and syncs complaint to in_progress with GPS', async () => {
    const res = await request('POST', `/api/amc/visits/${testVisitId}/start`, {
      gps_lat: 12.9716,
      gps_lng: 77.5946
    }, seCookie);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.status, 'in_progress');

    // Verify linked service complaint status also synced to in_progress
    const cRes = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(cRes.status, 200);
    assert.strictEqual(cRes.body.status, 'in_progress');
    assert.strictEqual(cRes.body.check_in_gps_lat, 12.9716);
    assert.strictEqual(cRes.body.check_in_gps_lng, 77.5946);
  });

  // 6. Record Service Work / Diagnosis
  console.log('\n6. Diagnosis and Service Work Recording...');
  await test('POST /api/amc/visits/:id/service-work records diagnosis and syncs to complaint', async () => {
    const res = await request('POST', `/api/amc/visits/${testVisitId}/service-work`, {
      machine_condition: 'needs_attention',
      problem_cause: 'Loose thermocouple wiring in PID heating controller',
      action_taken: 'Replaced thermocouple crimp and recalibrated PID controller',
      diagnosis_notes: 'Temperature stability verified across 3 test cycles at 180C',
      service_work_notes: 'Customer operator trained on temperature tolerance monitoring'
    }, seCookie);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);

    // Verify sync to service_complaints
    const cRes = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(cRes.status, 200);
    assert.strictEqual(cRes.body.problem_cause, 'Loose thermocouple wiring in PID heating controller');
    assert.strictEqual(cRes.body.action_taken, 'Replaced thermocouple crimp and recalibrated PID controller');
  });

  // 7. Complete Visit with Customer Digital Signature
  console.log('\n7. Customer Confirmation & Visit Completion...');
  await test('PATCH /api/amc/visits/:id/complete accepts digital signature, resolves complaint and stores file', async () => {
    const res = await request('PATCH', `/api/amc/visits/${testVisitId}/complete`, {
      diagnosis_notes: 'Final checkout passed. Continuous run verified for 45 minutes.',
      signature_data: SAMPLE_SIGNATURE_DATAURL
    }, seCookie);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.status, 'completed');
    assert.ok(res.body.customer_signature_path);

    // Verify linked complaint is now resolved
    const cRes = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(cRes.status, 200);
    assert.strictEqual(cRes.body.status, 'resolved');
    assert.ok(cRes.body.customer_signature_path);
  });

  await test('GET /api/amc/visits/:id/signature returns signature image file', async () => {
    const res = await request('GET', `/api/amc/visits/${testVisitId}/signature`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers['content-type'].includes('image/png'));
  });

  await test('GET /api/service-complaints/:id/signature returns synced signature image file', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}/signature`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers['content-type'].includes('image/png'));
  });

  // 8. Reopen Support & Multi-Visit (N visits)
  console.log('\n8. Reopening & Multi-Visit Support (N Visits per Complaint)...');
  // 20 Dec 2026: an engineer asks for the reopening (202, the ticket stays as it is); management reopens it.
  await test('POST /api/service-complaints/:id/reopen by the engineer is a request; management reopens to the assigned state', async () => {
    const reason = 'Customer reported minor temperature drift after 2 days of heavy production';
    const ask = await request('POST', `/api/service-complaints/${testComplaintId}/reopen`, { reason }, seCookie);
    assert.strictEqual(ask.status, 202);
    const still = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(still.body.status, 'resolved');
    const res = await request('POST', `/api/service-complaints/${testComplaintId}/reopen`, { reason }, saCookie);

    assert.strictEqual(res.status, 200);
    const reopenedStatus = res.body.status || (res.body.complaint && res.body.complaint.status);
    assert.strictEqual(reopenedStatus, 'assigned');
  });

  await test('Scheduling Visit 2 on reopened complaint creates second linked visit (multi-visit)', async () => {
    const res = await request('POST', `/api/service-complaints/${testComplaintId}/visit/schedule`, {
      visit_scheduled_date: new Date().toISOString().slice(0, 10)
    }, seCookie);

    assert.strictEqual(res.status, 200);
    assert.ok(res.body.visit_id);
    assert.notStrictEqual(res.body.visit_id, testVisitId);
    secondVisitId = res.body.visit_id;
  });

  await test('GET /api/service-complaints/:id/visits returns 2 linked visits with complete history', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}/visits`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    const visitIds = res.body.map(v => v.id);
    assert.ok(visitIds.includes(testVisitId));
    assert.ok(visitIds.includes(secondVisitId));
  });

  // Resolve and Close
  await test('Resolve via service-complaints route and close ticket', async () => {
    // Resolve
    const rRes = await request('PATCH', `/api/service-complaints/${testComplaintId}/resolve`, {
      resolution_notes: 'Heater relay replaced with upgraded SSR module. All tests passed.'
    }, seCookie);
    assert.strictEqual(rRes.status, 200);

    // Close: the reopened work needs the customer's confirmation again before the engineer can close it.
    const early = await request('POST', `/api/service-complaints/${testComplaintId}/close`, {}, seCookie);
    assert.strictEqual(early.status, 409);
    const cRes = await request('POST', `/api/service-complaints/${testComplaintId}/close`, {
      closure_notes: 'Issue permanently resolved with SSR module replacement and signed off.',
      customer_confirmation: { name: 'Plant manager', method: 'phone' }
    }, seCookie);
    assert.strictEqual(cRes.status, 200);
    assert.strictEqual(cRes.body.ok, true);

    const closed = await request('GET', `/api/service-complaints/${testComplaintId}`, null, seCookie);
    assert.strictEqual(closed.body.status, 'closed');
  });

  await test('GET /api/service-complaints/:id/history returns full history including linked visits', async () => {
    const res = await request('GET', `/api/service-complaints/${testComplaintId}/history`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body.visits));
    assert.strictEqual(res.body.visits.length, 2);
    assert.ok(Array.isArray(res.body.history));
  });

  // 9. Portal Summary & Work Queue Integration
  console.log('\n9. Service Engineer Portal Summary Integration...');
  await test('GET /api/portal/service-engineer/summary includes complaint-linked visits and visit counts', async () => {
    const res = await request('GET', '/api/portal/service-engineer/summary', null, seCookie);
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body.today_visits));
    assert.ok(Array.isArray(res.body.upcoming_visits));
    assert.ok(Array.isArray(res.body.open_complaints));

    // Check open complaints include visit_count and latest_visit_status
    if (res.body.open_complaints.length > 0) {
      const c = res.body.open_complaints[0];
      assert.ok('visit_count' in c, 'open_complaints must include visit_count');
      assert.ok('latest_visit_status' in c, 'open_complaints must include latest_visit_status');
    }
  });

  // 10. RBAC & IDOR Security Verification
  console.log('\n10. RBAC & IDOR Security Verification...');
  await test('Sales Engineer cannot start or complete service visits (HTTP 403)', async () => {
    const startRes = await request('POST', `/api/amc/visits/${testVisitId}/start`, {}, salesCookie);
    assert.strictEqual(startRes.status, 403, 'Sales Engineer should receive 403 when trying to start visit');

    const compRes = await request('PATCH', `/api/amc/visits/${testVisitId}/complete`, {}, salesCookie);
    assert.strictEqual(compRes.status, 403, 'Sales Engineer should receive 403 when trying to complete visit');
  });

  await test('Cannot reopen an active/unresolved complaint (HTTP 409 Conflict)', async () => {
    // Create an active complaint
    const newComp = await request('POST', '/api/service-complaints', {
      name: 'Active Test', phone: '9123456789', state: 'Karnataka', complaint: 'Testing reopen guard'
    }, seCookie);
    assert.strictEqual(newComp.status, 201);

    const reopenRes = await request('POST', `/api/service-complaints/${newComp.body.id}/reopen`, { reason: 'Test' }, seCookie);
    assert.strictEqual(reopenRes.status, 409, 'Should return 409 Conflict when attempting to reopen an active ticket');
    assert.ok(reopenRes.body.error.includes('Only resolved or closed'));
  });

  await test('Unauthorized engineer in different state cannot access cross-branch visit (HTTP 403)', async () => {
    const res = await request('GET', `/api/amc/visits/${testVisitId}`, null, crossSeCookie);
    assert.strictEqual(res.status, 403, 'Telangana service engineer should be forbidden from accessing Karnataka service visit');
  });

  // Summary
  console.log('\n================================================================');
  console.log(`PHASE 2 VERIFICATION RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().then(() => process.exit(0)).catch(err => {
  console.error('Test suite runner error:', err);
  process.exit(1);
});
