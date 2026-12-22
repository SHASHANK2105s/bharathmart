const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap (P0 pattern): own isolated root under %TEMP% (DB, backups,
// marker, artifacts). dotenv:false keeps this suite's environment as before (it never read .env).
// 11 Dec 2026: fixtures assume a few hours have passed in the IST day ("today" / "yesterday" windows). Just after
// midnight IST, pin the clock to midday of the same IST date (in-process; assertions unchanged). See test/_test-clock.js.
require('./_test-clock').pinForFixtures('employee-break-routing');
const tb = require('./_bootstrap');
tb.setup({ name: 'employee-break-routing-verification', isolate: true, dotenv: false });

const runId = `BREAK_TEST_${Date.now()}_${process.pid}`;
const testDbPath = process.env.TEST_DB_PATH;
process.env.JWT_SECRET = 'test-secret-break-routing';
process.env.PORT = '0';

const db = require('../db');
const leadsRouter = require('../routes/leads');
const attendanceRouter = require('../routes/attendance');
const settingsRouter = require('../routes/settings');
const webhookRouter = require('../routes/webhook');
const { branchForState, getBreakConfig } = require('../routes/settings');
const { pickLeastLoadedStaff, stateSalesStaffIds } = require('../routes/leads');
const { SECRET } = require('../middleware/auth');

// Create test express app
const app = express();
app.use(express.json());
app.use(cookieParser());

app.use('/api/leads/webhook', webhookRouter);
app.use('/api/leads', leadsRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/settings', settingsRouter);

let server;
let baseUrl;

function authCookie(user) {
  const token = jwt.sign(
    { id: user.id, name: user.name, role: user.role, tier: user.tier, access_scope: user.access_scope, state: user.state, branch: user.branch },
    SECRET,
    { expiresIn: '1h' }
  );
  return `tp_token=${token}`;
}

async function request(method, pathUrl, body = null, user = null, extraHeaders = {}) {
  const url = new URL(pathUrl, baseUrl);
  const headers = { ...extraHeaders };
  if (body) headers['Content-Type'] = 'application/json';
  if (user) headers['Cookie'] = authCookie(user);

  const res = await fetch(url.href, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  });

  let resBody = null;
  const text = await res.text();
  try { resBody = JSON.parse(text); } catch (e) { resBody = text; }
  return { status: res.status, body: resBody };
}

let passed = 0;
let failed = 0;
const results = [];

function assert(testName, condition, expected, actual, details = '') {
  if (condition) {
    console.log(`PASS: ${testName}`);
    passed++;
    results.push({ name: testName, status: 'PASS', expected, actual, details });
  } else {
    console.error(`FAIL: ${testName} | Expected: ${expected} | Actual: ${JSON.stringify(actual)}`);
    failed++;
    results.push({ name: testName, status: 'FAIL', expected, actual, details });
  }
}

function createUser(name, email, tier, state = 'Karnataka', products = null, accessScope = 'state_wise') {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const productsStr = products ? (Array.isArray(products) ? products.join(', ') : products) : null;
  const info = db.prepare(`INSERT INTO users
    (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, availability_status, is_active, must_change_password, created_at)
    VALUES (?, ?, 'test_pw', ?, ?, ?, ?, ?, ?, 'Active', 1, 0, ?)`)
    .run(name, email, role, tier, accessScope, state, branchForState(state), productsStr, Date.now());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  if (tier === 'sales_engineer') {
    const coverage=require('../services/sales-engineer-coverage'); coverage.ensureSchema();
    db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,NULL,1,?)').run(user.id,state,Date.now());
    const productList=productsStr?productsStr.split(',').map(x=>x.trim()).filter(Boolean):['*'];
    const add=db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
    productList.forEach(p=>add.run(user.id,p,Date.now()));
  }
  return user;
}

async function runTests() {
  console.log('--- TECHNOPAC CRM EMPLOYEE BREAK & AVAILABILITY ROUTING VERIFICATION ---');
  // Staged migrations (e.g. the geofences table) must finish before the first request.
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;

  // Start HTTP server
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  const today = new Date().toISOString().slice(0, 10);

  // Setup users
  const admin = createUser('Super Admin', `admin_${runId}@example.com`, 'super_admin', 'All India', null, 'all_india');
  const rajesh = createUser('Rajesh Kumar', `rajesh_${runId}@example.com`, 'sales_engineer', 'Karnataka', ['Processing Machine']);
  const manoj = createUser('Manoj Gowda', `manoj_${runId}@example.com`, 'sales_engineer', 'Karnataka', ['Processing Machine']);
  const suresh = createUser('Suresh Nair', `suresh_${runId}@example.com`, 'sales_engineer', 'Karnataka', null);
  const priya = createUser('Priya Raman', `priya_${runId}@example.com`, 'sales_engineer', 'Tamil Nadu', null);

  // --- PART 1: STATUS TRANSITIONS & PREVENTING INVALID TRANSITIONS ---
  console.log('\n--- Part 1: Status Transitions & State Machine ---');

  // 1. Cannot start break if Not Checked In
  const preBreakRes = await request('POST', '/api/attendance/break-start', { break_type: 'Tea Break' }, rajesh);
  assert(
    'Point 1: Cannot start break if Not Checked In (returns 404/error)',
    preBreakRes.status === 404 && preBreakRes.body.error.includes('Check in first'),
    '404 Check in first',
    `${preBreakRes.status} ${preBreakRes.body.error}`
  );

  // 2. Check In: Not Checked In -> Active
  const checkInRes = await request('POST', '/api/attendance/check-in', { lat: 12.9716, lng: 77.5946 }, rajesh);
  const rajeshDb1 = db.prepare('SELECT availability_status FROM users WHERE id = ?').get(rajesh.id);
  assert(
    'Point 2: Check In transitions user to Active and updates users table',
    checkInRes.status === 201 && checkInRes.body.status === 'checked_in' && rajeshDb1.availability_status === 'Active',
    'status: checked_in, availability_status: Active',
    `status: ${checkInRes.body.status}, availability_status: ${rajeshDb1.availability_status}`
  );

  // 3. Duplicate check-in rejected
  const dupCheckInRes = await request('POST', '/api/attendance/check-in', {}, rajesh);
  assert(
    'Point 3: Duplicate check-in on same day is rejected with 409',
    dupCheckInRes.status === 409,
    409,
    dupCheckInRes.status
  );

  // 4. Invalid Break Type rejected
  const invBreakRes = await request('POST', '/api/attendance/break-start', { break_type: 'Sleeping' }, rajesh);
  assert(
    'Point 4: Invalid break type is rejected with 400',
    invBreakRes.status === 400 && invBreakRes.body.error.includes('Invalid break type'),
    '400 Invalid break type',
    `${invBreakRes.status} ${invBreakRes.body.error}`
  );

  // 5. Start Break: Active -> On Break (Lunch)
  const breakStartRes = await request('POST', '/api/attendance/break-start', { break_type: 'Lunch' }, rajesh);
  const rajeshDb2 = db.prepare('SELECT availability_status, break_type, break_started_at, break_ended_at FROM users WHERE id = ?').get(rajesh.id);
  assert(
    'Point 5: Starting Lunch break updates users table to On Break with break_type Lunch and timestamp',
    breakStartRes.status === 200 && breakStartRes.body.status === 'on_break' &&
    rajeshDb2.availability_status === 'On Break' && rajeshDb2.break_type === 'Lunch' &&
    rajeshDb2.break_started_at != null && rajeshDb2.break_ended_at === null,
    'status: on_break, availability_status: On Break, break_type: Lunch',
    `status: ${breakStartRes.body.status}, availability_status: ${rajeshDb2.availability_status}, type: ${rajeshDb2.break_type}`
  );

  // 6. Expected return time calculated from break configuration
  const breaksArr = JSON.parse(breakStartRes.body.breaks || '[]');
  const latestBreak = breaksArr[breaksArr.length - 1];
  const expectedDiffMin = latestBreak && latestBreak.expected_end ? Math.round((latestBreak.expected_end - latestBreak.start) / 60000) : 0;
  assert(
    'Point 6: Break expected_return is calculated based on configured Lunch duration (45 mins)',
    expectedDiffMin === 45,
    45,
    expectedDiffMin
  );

  // 7. Cannot start break if already On Break
  const dupBreakRes = await request('POST', '/api/attendance/break-start', { break_type: 'Tea Break' }, rajesh);
  assert(
    'Point 7: Cannot start another break while already On Break (returns 409)',
    dupBreakRes.status === 409 && dupBreakRes.body.error.includes('Already on a break'),
    '409 Already on a break',
    `${dupBreakRes.status} ${dupBreakRes.body.error}`
  );

  // 8. End Break: On Break -> Active
  const breakEndRes = await request('POST', '/api/attendance/break-end', {}, rajesh);
  const rajeshDb3 = db.prepare('SELECT availability_status, break_type, break_ended_at FROM users WHERE id = ?').get(rajesh.id);
  assert(
    'Point 8: Ending break transitions user back to Active and clears break_type',
    breakEndRes.status === 200 && breakEndRes.body.status === 'checked_in' &&
    rajeshDb3.availability_status === 'Active' && rajeshDb3.break_type === null &&
    rajeshDb3.break_ended_at != null,
    'status: checked_in, availability_status: Active',
    `status: ${breakEndRes.body.status}, availability_status: ${rajeshDb3.availability_status}`
  );

  // 9. Cannot end break if not on break
  const invEndBreakRes = await request('POST', '/api/attendance/break-end', {}, rajesh);
  assert(
    'Point 9: Cannot end break if not currently on a break (returns 409)',
    invEndBreakRes.status === 409,
    409,
    invEndBreakRes.status
  );

  // 10. Check Out while On Break automatically closes open break and sets Not Checked In
  await request('POST', '/api/attendance/check-in', {}, suresh);
  await request('POST', '/api/attendance/break-start', { break_type: 'Tea Break' }, suresh);
  const sureshCheckOutRes = await request('POST', '/api/attendance/check-out', {}, suresh);
  const sureshDb = db.prepare('SELECT availability_status FROM users WHERE id = ?').get(suresh.id);
  const sureshAtt = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(suresh.id, today);
  const sureshBreaks = JSON.parse(sureshAtt.breaks || '[]');
  const sureshOpenBreaks = sureshBreaks.filter(b => b.end == null);
  assert(
    'Point 10: Check-out while on break automatically closes open break and sets Not Checked In',
    sureshCheckOutRes.status === 200 && sureshDb.availability_status === 'Not Checked In' &&
    sureshOpenBreaks.length === 0,
    'open breaks: 0, availability_status: Not Checked In',
    `open breaks: ${sureshOpenBreaks.length}, availability_status: ${sureshDb.availability_status}`
  );

  // 11. Cannot start break after checking out
  const postCheckoutBreakRes = await request('POST', '/api/attendance/break-start', { break_type: 'Lunch' }, suresh);
  assert(
    'Point 11: Cannot start break after checking out (returns 409)',
    postCheckoutBreakRes.status === 409 && postCheckoutBreakRes.body.error.includes('checking out'),
    '409 Cannot start break after checking out',
    `${postCheckoutBreakRes.status} ${postCheckoutBreakRes.body.error}`
  );

  // --- PART 2: ROUTING EXCLUSION & EXACT GOOGLE ADS SCENARIO ---
  console.log('\n--- Part 2: Routing Exclusion & Google Ads Scenario ---');

  // Check in Manoj
  await request('POST', '/api/attendance/check-in', {}, manoj);
  // Put Rajesh on Lunch break again
  await request('POST', '/api/attendance/break-start', { break_type: 'Lunch' }, rajesh);

  // Create 2 existing pending leads for Manoj using formatted sequential IDs
  db.prepare(`INSERT INTO leads (id, name, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES ('ENQ-0010', 'Lead M1', '9000000001', 'm1@example.com', 'Website', 'Processing Machine', 'Karnataka', 'Bangalore', 'assigned', ?, ?)`).run(manoj.id, Date.now());
  db.prepare(`INSERT INTO leads (id, name, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES ('ENQ-0011', 'Lead M2', '9000000002', 'm2@example.com', 'Website', 'Processing Machine', 'Karnataka', 'Bangalore', 'assigned', ?, ?)`).run(manoj.id, Date.now());

  // Also create 3 existing leads for Rajesh to verify they are NEVER reassigned when he takes a break
  db.prepare(`INSERT INTO leads (id, name, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES ('ENQ-0012', 'Lead R1', '9000000011', 'r1@example.com', 'Website', 'Processing Machine', 'Karnataka', 'Bangalore', 'assigned', ?, ?)`).run(rajesh.id, Date.now());
  db.prepare(`INSERT INTO leads (id, name, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES ('ENQ-0013', 'Lead R2', '9000000012', 'r2@example.com', 'Website', 'Processing Machine', 'Karnataka', 'Bangalore', 'assigned', ?, ?)`).run(rajesh.id, Date.now());
  db.prepare(`INSERT INTO leads (id, name, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES ('ENQ-0014', 'Lead R3', '9000000013', 'r3@example.com', 'Website', 'Processing Machine', 'Karnataka', 'Bangalore', 'assigned', ?, ?)`).run(rajesh.id, Date.now());

  // 12. Routing test: Google Ads lead for Karnataka
  const candidateIds = stateSalesStaffIds('Karnataka', 'Bengaluru', 'Processing Machine');
  const chosen1 = pickLeastLoadedStaff(null, candidateIds);
  assert(
    'Point 12: Routing Engine: Rajesh (On Break) is strictly excluded; Manoj (Active) receives Google Ads lead despite workload = 2',
    chosen1 && chosen1.id === manoj.id,
    `Manoj ID (${manoj.id})`,
    chosen1 ? `${chosen1.name} ID (${chosen1.id})` : 'null'
  );

  // 13. Webhook / Meta Ads ingestion routing
  const webhookLead = {
    name: 'Meta Ads Karnataka Lead',
    phone: '9888877771',
    email: 'meta_lead@example.com',
    source: 'Meta Ads',
    source_detail: 'Facebook Campaign South',
    product: 'Processing Machine',
    state: 'Karnataka',
    city: 'Bangalore',
    notes: 'Urgent packaging machine inquiry',
  };
  const metaRes = await request('POST', '/api/leads/webhook', webhookLead, null, { 'X-Webhook-Secret': 'technopac-webhook-dev-secret-change-me' });
  assert(
    'Point 13: Meta Ads / Webhook ingestion assigns to Active Manoj and never to On-Break Rajesh',
    metaRes.status === 201 && metaRes.body.assigned_to === manoj.id,
    `assigned_to: ${manoj.id} (Manoj)`,
    metaRes.body ? `assigned_to: ${metaRes.body.assigned_to}` : `status: ${metaRes.status}`
  );

  // 14. Manual enquiry creation via POST /api/leads
  const manualLead = {
    name: 'Manual Karnataka Lead',
    phone: '9888877772',
    email: 'manual_lead@example.com',
    source: 'Phone Call',
    product: 'Processing Machine',
    state: 'Karnataka',
    city: 'Mysore',
    notes: 'Direct customer call',
  };
  const manualRes = await request('POST', '/api/leads', manualLead, admin);
  assert(
    'Point 14: Manual lead creation routes to Active Manoj and excludes On-Break Rajesh',
    manualRes.status === 201 && manualRes.body.owner_id === manoj.id,
    `owner_id: ${manoj.id} (Manoj)`,
    manualRes.body ? `owner_id: ${manualRes.body.owner_id}` : `status: ${manualRes.status}`
  );

  // 15. Existing leads preservation: Rajesh's existing leads remain intact
  const rajeshLeads = db.prepare("SELECT id FROM leads WHERE owner_id = ? AND id IN ('ENQ-0012', 'ENQ-0013', 'ENQ-0014')").all(rajesh.id);
  assert(
    'Point 15: Existing assigned leads are NEVER reassigned when an employee takes a break',
    rajeshLeads.length === 3,
    3,
    rajeshLeads.length
  );

  // 16. Ending break restores routing eligibility
  await request('POST', '/api/attendance/break-end', {}, rajesh);
  // Rajesh has workload = 3. Manoj has workload = 4 (M1, M2, Meta Lead, Manual Lead).
  // Under workload balancing, Rajesh receives next lead!
  const chosen2 = pickLeastLoadedStaff(null, candidateIds);
  assert(
    'Point 16: Ending break restores routing eligibility: Rajesh receives lead under workload balancing',
    chosen2 && chosen2.id === rajesh.id,
    `Rajesh ID (${rajesh.id})`,
    chosen2 ? `${chosen2.name} ID (${chosen2.id})` : 'null'
  );

  // 17. When ALL agents in state are on break or not checked in:
  await request('POST', '/api/attendance/break-start', { break_type: 'Tea Break' }, rajesh);
  await request('POST', '/api/attendance/break-start', { break_type: 'Tea Break' }, manoj);
  const chosenAllBreak = pickLeastLoadedStaff(null, candidateIds);
  assert(
    'Point 17: When all candidates in state are On Break / Not Checked In, pickLeastLoadedStaff safely returns null (unassigned fallback)',
    chosenAllBreak === null,
    null,
    chosenAllBreak
  );

  // --- PART 3: CTI / CLOUD TELEPHONY READINESS LAYER ---
  console.log('\n--- Part 3: CTI / Cloud Telephony Readiness Layer ---');

  // Priya in Tamil Nadu: checked in and active
  await request('POST', '/api/attendance/check-in', {}, priya);

  // Query CTI available-agents endpoint
  const ctiRes = await request('GET', '/api/attendance/available-agents', null, admin);
  assert(
    'Point 18: GET /api/attendance/available-agents endpoint returns agent availability list',
    ctiRes.status === 200 && Array.isArray(ctiRes.body),
    '200 with array',
    `${ctiRes.status} array length: ${Array.isArray(ctiRes.body) ? ctiRes.body.length : 0}`
  );

  const ctiRajesh = ctiRes.body.find(a => a.agent_id === rajesh.id);
  const ctiPriya = ctiRes.body.find(a => a.agent_id === priya.id);

  assert(
    'Point 19: CTI endpoint correctly marks On-Break agent (Rajesh: availability_status = "On Break", is_available_for_calls = false, break_type = "Tea Break")',
    ctiRajesh && ctiRajesh.availability_status === 'On Break' && ctiRajesh.is_available_for_calls === false && ctiRajesh.break_type === 'Tea Break',
    'On Break, is_available_for_calls: false, break_type: Tea Break',
    ctiRajesh ? `${ctiRajesh.availability_status}, is_available_for_calls: ${ctiRajesh.is_available_for_calls}, type: ${ctiRajesh.break_type}` : 'missing'
  );

  assert(
    'Point 20: CTI endpoint correctly marks Active agent (Priya: availability_status = "Active", is_available_for_calls = true)',
    ctiPriya && ctiPriya.availability_status === 'Active' && ctiPriya.is_available_for_calls === true,
    'Active, is_available_for_calls: true',
    ctiPriya ? `${ctiPriya.availability_status}, is_available_for_calls: ${ctiPriya.is_available_for_calls}` : 'missing'
  );

  // Test CTI filtering by state
  const ctiStateRes = await request('GET', '/api/attendance/available-agents?state=Tamil%20Nadu', null, admin);
  const allTn = ctiStateRes.body.every(a => a.state.toLowerCase() === 'tamil nadu');
  assert(
    'Point 21: CTI endpoint filters agents by state query parameter',
    ctiStateRes.status === 200 && allTn && ctiStateRes.body.length >= 1,
    'Tamil Nadu only',
    `Count: ${ctiStateRes.body.length}, all TN: ${allTn}`
  );

  // --- PART 4: AUDIT LOGGING & SETTINGS ---
  console.log('\n--- Part 4: Audit Logging & Configuration ---');

  // Audit logs verification
  const breakAuditLogs = db.prepare("SELECT action, details FROM audit_logs WHERE entity_type = 'attendance' AND entity_id = ?").all(String(rajesh.id));
  const hasBreakStarted = breakAuditLogs.some(l => l.action === 'break_started');
  const hasBreakEnded = breakAuditLogs.some(l => l.action === 'break_ended');
  assert(
    'Point 22: Audit trail records break_started and break_ended events with details',
    hasBreakStarted && hasBreakEnded,
    'has break_started and break_ended',
    `Actions found: ${breakAuditLogs.map(l => l.action).join(', ')}`
  );

  // Settings: GET and PATCH break configuration
  const settingsGetRes = await request('GET', '/api/settings/breaks', null, admin);
  assert(
    'Point 23: GET /api/settings/breaks returns break configuration with all standard types',
    settingsGetRes.status === 200 && Array.isArray(settingsGetRes.body.types) &&
    settingsGetRes.body.types.some(t => t.type === 'Lunch'),
    '200 with Lunch type',
    `${settingsGetRes.status} types: ${settingsGetRes.body.types ? settingsGetRes.body.types.map(t => t.type).join(', ') : 'none'}`
  );

  // PATCH break configuration
  const patchConfig = {
    types: [
      { type: 'Lunch', duration_minutes: 60, default_window: '12:30-14:30' },
      { type: 'Tea Break', duration_minutes: 20, default_window: null },
      { type: 'Personal', duration_minutes: 30, default_window: null },
      { type: 'Other', duration_minutes: 15, default_window: null },
    ],
  };
  const settingsPatchRes = await request('PATCH', '/api/settings/breaks', patchConfig, admin);
  assert(
    'Point 24: PATCH /api/settings/breaks allows Super Admin to update break configuration',
    settingsPatchRes.status === 200 && settingsPatchRes.body.types.find(t => t.type === 'Lunch').duration_minutes === 60,
    'Lunch duration: 60',
    `Lunch duration: ${settingsPatchRes.body?.types?.find(t => t.type === 'Lunch')?.duration_minutes}`
  );

  // Cleanup
  server.close();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (e) {}
  // The isolated root (database file at testDbPath included) is removed by the bootstrap.

  console.log(`\n==================================================`);
  console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log(`==================================================`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution error:', err);
  if (server) server.close();
  process.exit(1);
});
