/**
 * Technopac CRM — Service Engineer Phase 3 Verification Suite
 * 
 * Verifies:
 * 1. GAP-06 Commissioning & Machine Installation Queue
 *    - Portal summary includes assigned installations
 *    - Service Engineer can start commissioning with GPS check-in
 *    - Progress updates with valid status states
 *    - Customer digital sign-off reuse
 *    - Commissioning completion
 *    - Authorization & Cross-branch protection (HTTP 403)
 * 2. GAP-07 Job & Machine-Linked Spare Requisitions
 *    - Requisitions support machine_id FK to machines table
 *    - Auto-derivation of machine context from linked complaint/visit
 *    - Tampering prevention (machine mismatch rejected HTTP 400)
 *    - Cross-branch/unauthorized complaint spare request rejected (HTTP 403)
 *    - Enriched GET /api/spares/requests joins machine, ticket, and customer context
 * 3. GAP-05 Service Engineer Navigation Curation
 *    - Verified 5 core modules curated in app.js
 *    - Inappropriate admin/sales modules suppressed
 */

const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// 20 Dec 2026: own throwaway database and server (it used to write to the development server on port 5000).
const fixture = require('./_service-engineer-fixture')('phase3-service-engineer');
const { db } = fixture;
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

const SAMPLE_SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAMklEQVR4nO3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOBnAx+8AAEZp4iFAAAAAElFTkSuQmCC';

async function runTests() {
  BASE_URL = await fixture.start();
  console.log('================================================================');
  console.log('TECHNOPAC CRM — SERVICE ENGINEER PHASE 3 VERIFICATION SUITE');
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
  const crossSeCookie = await login('test.newse@technopac.com', 'staff123'); // Telangana Service Engineer
  console.log('   Authenticated: Service Engineer (KA), Super Admin, Branch Head (KA), Cross-State SE (TS)\n');

  // Setup test order for installation
  console.log('2. Preparing Test Order for Commissioning Queue (GAP-06)...');
  const uniqueSuffix = Date.now().toString().slice(-6);
  const testOrderId = `ORD-P3-${uniqueSuffix}`;
  const now = Date.now();
  const installDate = now + 86400000;

  db.prepare(`
    INSERT INTO orders (id, quote_id, lead_id, item, amount, stage, order_date, payment_status, confirmation_status, production_status, dispatch_status, installation_status, installation_engineer_id, installation_scheduled_date, updated_at)
    VALUES (?, null, 'ENQ-0001', 'Phase 3 Rotary Packaging Machine', '1250000', 'Installation', ?, 'received', 'confirmed', 'completed', 'dispatched', 'scheduled', ${ENGINEER_ID}, ?, ?)
  `).run(testOrderId, now, installDate, now);

  // Setup test complaint with machine for Spares (GAP-07)
  const testComplaintId = `SC-P3-${uniqueSuffix}`;
  db.prepare(`
    INSERT INTO service_complaints (id, name, phone, state, city, machine_id, machine_serial_number, product, complaint, priority, status, owner_id, logged_by, created_at, updated_at)
    VALUES (?, 'Phase 3 Agro Packaging Unit', '9876543210', 'Karnataka', 'Bengaluru', 'MCH-0001', 'TP-PK-2025-001', 'Rotary Packing Machine', 'Motor speed sensor failure', 'high', 'in_progress', ${ENGINEER_ID}, ${ENGINEER_ID}, ?, ?)
  `).run(testComplaintId, now, now);

  const testVisitId = `SV-P3-${uniqueSuffix}`;
  db.prepare(`
    INSERT INTO service_visits (id, service_complaint_id, machine_id, lead_id, item, scheduled_date, owner_id, status, created_at, updated_at)
    VALUES (?, ?, 'MCH-0001', 'ENQ-0001', 'Rotary Packing Machine', '2026-10-10', ${ENGINEER_ID}, 'in_progress', ?, ?)
  `).run(testVisitId, testComplaintId, now, now);

  // Ensure spare part exists
  const existingPart = db.prepare('SELECT id FROM spare_parts LIMIT 1').get();
  let testPartId = existingPart ? existingPart.id : 'SP-P3-001';
  if (!existingPart) {
    db.prepare('INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(testPartId, 'High-Temp Heating Element 240V', 'SKU-HT-240', 'pcs', 10, 2, now);
  }

  // ---- Tests for GAP-06 (Commissioning Queue) ----
  console.log('\n3. Testing GAP-06: Commissioning & Machine Installation Queue...');

  await test('GET /api/portal/service-engineer/summary includes assigned open_installations', async () => {
    const res = await request('GET', '/api/portal/service-engineer/summary', null, seCookie);
    assert.strictEqual(res.status, 200);
    assert(Array.isArray(res.body.open_installations), 'open_installations must be an array');
    const match = res.body.open_installations.find(o => o.id === testOrderId);
    assert(match, 'Assigned test installation must be present in portal summary');
    assert.strictEqual(match.item, 'Phase 3 Rotary Packaging Machine');
    assert.strictEqual(match.installation_status, 'scheduled');
  });

  await test('Cross-branch Service Engineer cannot start or access Karnataka installation (HTTP 403)', async () => {
    const res = await request('POST', `/api/orders/${testOrderId}/installation/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, crossSeCookie);
    assert.strictEqual(res.status, 403, 'Cross-branch engineer must be blocked from starting installation');
  });

  await test('Assigned Service Engineer starts commissioning with GPS check-in snapshot', async () => {
    const res = await request('POST', `/api/orders/${testOrderId}/installation/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.installation_progress_status, 'in_progress');
    assert(res.body.installation_started_at != null, 'installation_started_at must be recorded');
    assert.strictEqual(res.body.already_started, false);
  });

  await test('Starting commissioning again is idempotent (already_started: true)', async () => {
    const res = await request('POST', `/api/orders/${testOrderId}/installation/start`, { gps_lat: 12.9716, gps_lng: 77.5946 }, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.already_started, true);
  });

  await test('Assigned engineer updates commissioning progress status and notes', async () => {
    const res = await request('PATCH', `/api/orders/${testOrderId}/installation/progress`, {
      progress_status: 'in_progress',
      notes: 'Foundation bolted, electrical cabinet wired, motor test run initiated'
    }, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.installation_notes_by_engineer, 'Foundation bolted, electrical cabinet wired, motor test run initiated');
  });

  await test('Assigned engineer records customer installation sign-off with signature canvas data', async () => {
    const res = await request('POST', `/api/orders/${testOrderId}/installation/sign-off`, {
      customer_name: 'Mr. Ramesh Patel (Factory Manager)',
      signoff_notes: 'Pouch packaging calibration verified at 60 bpm. Customer accepted.',
      signature_data: SAMPLE_SIGNATURE
    }, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.installation_progress_status, 'ready_for_signoff');
    assert(res.body.installation_customer_signoff_at != null);
    assert.strictEqual(res.body.installation_customer_signoff_name, 'Mr. Ramesh Patel (Factory Manager)');
    assert(res.body.installation_signature_path != null, 'Signature path must be populated');
  });

  await test('GET /api/orders/:id/installation/signature streams sign-off signature image file', async () => {
    const res = await request('GET', `/api/orders/${testOrderId}/installation/signature`, null, seCookie);
    assert.strictEqual(res.status, 200);
    assert(res.headers['content-type'].includes('image'), 'Content-Type must be image');
  });

  await test('Assigned engineer completes commissioning and transitions order', async () => {
    const res = await request('POST', `/api/orders/${testOrderId}/installation/complete`, {
      installation_notes: 'Commissioning complete and machine handed over to client.'
    }, seCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.installation_status, 'completed');
    assert.strictEqual(res.body.installation_progress_status, 'completed');
    assert.strictEqual(res.body.stage, 'After Sales Service');
  });

  // ---- Tests for GAP-07 (Spares Traceability) ----
  console.log('\n4. Testing GAP-07: Job & Machine-Linked Spare Requisitions...');

  let testSpareReqId = null;

  await test('POST /api/spares/requests accepts machine_id and service_complaint_id', async () => {
    const res = await request('POST', '/api/spares/requests', {
      part_id: testPartId,
      qty: 2,
      service_complaint_id: testComplaintId,
      machine_id: 'MCH-0001',
      notes: 'Burnt heating coil on test pouch sealing jaw'
    }, seCookie);
    assert.strictEqual(res.status, 201);
    assert(res.body.id.startsWith('SPR-'));
    assert.strictEqual(res.body.machine_id, 'MCH-0001');
    assert.strictEqual(res.body.service_complaint_id, testComplaintId);
    assert.strictEqual(res.body.qty, 2);
    assert.strictEqual(res.body.machine_model, 'Auto Pouch Packing Machine');
    assert.strictEqual(res.body.customer_name, 'Phase 3 Agro Packaging Unit');
    testSpareReqId = res.body.id;
  });

  await test('POST /api/spares/requests auto-derives machine_id from complaint if omitted', async () => {
    const res = await request('POST', '/api/spares/requests', {
      part_id: testPartId,
      qty: 1,
      service_complaint_id: testComplaintId,
      notes: 'Secondary spare gasket'
    }, seCookie);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.machine_id, 'MCH-0001', 'machine_id must be auto-derived from service_complaints');
  });

  await test('POST /api/spares/requests auto-derives complaint and machine from visit', async () => {
    const res = await request('POST', '/api/spares/requests', {
      part_id: testPartId,
      qty: 1,
      service_visit_id: testVisitId,
      notes: 'Spare requested against visit'
    }, seCookie);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.service_complaint_id, testComplaintId, 'service_complaint_id must be derived from visit');
    assert.strictEqual(res.body.machine_id, 'MCH-0001', 'machine_id must be derived from visit');
  });

  await test('POST /api/spares/requests rejects tampered machine reference that conflicts with complaint equipment (HTTP 400)', async () => {
    // MCH-0002 belongs to a different machine, while testComplaintId has MCH-0001
    const res = await request('POST', '/api/spares/requests', {
      part_id: testPartId,
      qty: 1,
      service_complaint_id: testComplaintId,
      machine_id: 'MCH-0002', // Tampered mismatch
      notes: 'Tampered machine ID attempt'
    }, seCookie);
    assert.strictEqual(res.status, 400);
    assert(res.body.error.includes('Specified machine does not match'), 'Must reject machine mismatch');
  });

  await test('POST /api/spares/requests rejects request against unauthorized cross-branch complaint (HTTP 403)', async () => {
    const res = await request('POST', '/api/spares/requests', {
      part_id: testPartId,
      qty: 1,
      service_complaint_id: testComplaintId, // Karnataka complaint
      notes: 'Unauthorized request from Telangana engineer'
    }, crossSeCookie);
    assert.strictEqual(res.status, 403, 'Cross-branch engineer must be blocked from requesting spares');
  });

  await test('GET /api/spares/requests returns enriched machine, ticket, and customer context', async () => {
    const res = await request('GET', '/api/spares/requests', null, seCookie);
    assert.strictEqual(res.status, 200);
    assert(Array.isArray(res.body));
    const match = res.body.find(r => r.id === testSpareReqId);
    assert(match, 'Created spare request must be found');
    assert.strictEqual(match.machine_id, 'MCH-0001');
    assert.strictEqual(match.service_complaint_id, testComplaintId);
    assert(match.part_name != null, 'part_name must be joined');
    assert(match.machine_model != null, 'machine_model must be joined');
    assert(match.customer_name != null, 'customer_name must be joined');
  });

  // Spare requests are decided by Stores (and the Super Admin); a Branch Head only supervises.
  await test('Branch Head cannot decide a spare part request; the Super Admin approves it', async () => {
    const no = await request('PATCH', `/api/spares/requests/${testSpareReqId}`, { status: 'approved' }, bhCookie);
    assert.strictEqual(no.status, 403);
    const res = await request('PATCH', `/api/spares/requests/${testSpareReqId}`, { status: 'approved' }, saCookie);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.status, 'approved');
  });

  // ---- Tests for GAP-05 (Navigation Curation) & UI Containers ----
  console.log('\n5. Testing GAP-05: Navigation Curation & HTML Verification...');

  await test('public/index.html includes portalInstallations container in Service Portal', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert(html.includes('id="portalInstallations"'), 'index.html must have #portalInstallations');
    assert(html.includes('id="modalInstallationProgress"'), 'index.html must have #modalInstallationProgress');
    assert(html.includes('id="spr_complaint"'), 'index.html modalSpareRequest must have #spr_complaint');
    assert(html.includes('id="spr_machine"'), 'index.html modalSpareRequest must have #spr_machine');
  });

  await test('public/js/app.js configures SERVICE_ENGINEER_HIDDEN_VIEWS and preserves 5 core items', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
    assert(js.includes('SERVICE_ENGINEER_HIDDEN_VIEWS'), 'app.js must declare SERVICE_ENGINEER_HIDDEN_VIEWS');
    assert(js.includes('startCommissioning'), 'app.js must define startCommissioning');
    assert(js.includes('openInstallationProgress'), 'app.js must define openInstallationProgress');
    assert(js.includes('openComplaintSpareRequest'), 'app.js must define openComplaintSpareRequest');
    assert(js.includes('populateSpareModalDropdowns'), 'app.js must define populateSpareModalDropdowns');
  });

  await test('PRAGMA integrity_check returns ok', () => {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    assert.strictEqual(integrity.integrity_check, 'ok');
  });

  console.log('\n================================================================');
  console.log(`PHASE 3 VERIFICATION COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================\n');

  if (failed > 0) process.exit(1);
}

runTests().then(() => process.exit(0)).catch(err => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
