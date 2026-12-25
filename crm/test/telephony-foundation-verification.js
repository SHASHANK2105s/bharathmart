/* Technopac CRM — Real Cloud Telephony Foundation Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

// WHY THIS SETUP CALL IS SHAPED THE WAY IT IS
// -------------------------------------------
// This suite asserts two OPPOSITE telephony configurations, and config/telephony.js freezes
// process.env at require time, so a single process can only ever be in one mode.
//
//   * Tests 1-7 are configuration-NEGATIVE: they assert that an unconfigured deployment returns
//     503 TELEPHONY_NOT_CONFIGURED and writes no phantom call rows.
//   * Test 13 is configuration-POSITIVE: it asserts that TELEPHONY_MODE=simulation really does
//     dial and persist a call.
//
// These contradict each other, and previously the suite had no explicit mode at all: it inherited
// whatever TELEPHONY_MODE happened to be in the developer's .env. On a machine with
// TELEPHONY_MODE=simulation, the negative tests failed (a 201 where a 503 was expected) and the
// "no phantom records" test saw the real call row that Test 6 had just created.
//
// So: dotenv:false (this suite must NOT read the developer's .env) plus an explicit pin of EVERY
// variable config/telephony.js consults, and a SEPARATE CHILD SERVER spawned with
// TELEPHONY_MODE=simulation for the positive scenario. config/telephony is required in each
// process after its own mode is pinned, which is what makes the split sound.
//
// NOTE on why TELEPHONY_PROVIDER is pinned too: config/telephony.js calls process.loadEnvFile()
// on .env itself at require time (config/telephony.js:9-13), so the developer's .env is loaded
// regardless of the suite's own dotenv setting. process.loadEnvFile() never overwrites a
// variable that is already set, so pinning every telephony variable BEFORE the first require is
// what actually wins. Pinning TELEPHONY_MODE alone was not enough: the ambient
// TELEPHONY_PROVIDER=self_hosted from .env still satisfied
//   isEnabled: ... || process.env.TELEPHONY_PROVIDER === 'self_hosted'   (config/telephony.js:20)
// which made the "unconfigured" process behave as if telephony were enabled.
const tb = require('./_bootstrap');
tb.setup({
  name: 'telephony-foundation',
  isolate: true,
  dotenv: false,
  env: {
    TELEPHONY_MODE: 'unconfigured',
    TELEPHONY_PROVIDER: 'unconfigured',
    TELEPHONY_ENABLED: 'false',
  },
});

const runId = `TEST_TELEPHONY_${Date.now()}_${process.pid}`;

const JWT_SECRET = process.env.JWT_SECRET;

const db = require('../db');
const leadsRouter = require('../routes/leads');
const telephonyRouter = require('../routes/telephony');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null, telephonyEnabled = 0, businessMobile = null) {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, telephony_enabled, business_mobile_number, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, telephonyEnabled, businessMobile, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role, tier, access_scope: accessScope, state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role, tier, access_scope: accessScope, state, token };
}

async function apiRequest(endpoint, method = 'GET', body = null, token = null, headersExtra = {}) {
  const headers = { 'Content-Type': 'application/json', ...headersExtra };
  if (token) headers['Cookie'] = `tp_token=${token}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${baseUrl}${endpoint}`, opts);
  let data = null;
  try {
    data = await r.json();
  } catch (_) {
    data = await r.text();
  }
  return { status: r.status, data };
}

/**
 * Shut everything down in the order Node needs, and let the process exit on its own.
 *
 * WHY NOT process.exit()
 * ----------------------
 * This suite used to call process.exit(1) on failure immediately after server.close(), which is
 * asynchronous and was never awaited. Exiting mid-teardown left libuv handles half-closed; on
 * Windows that intermittently aborted the process with
 *   Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 94
 * surfaced as exit code 0xC0000409. It reproduced in roughly 1 run in 4, and it was a pure
 * teardown race in the test harness — the assertions had already all completed and been
 * recorded before the abort.
 *
 * Setting process.exitCode instead of calling process.exit() preserves the non-zero exit status
 * (a failing suite still fails) while letting Node drain the event loop and close handles
 * cleanly. Nothing is suppressed.
 */
async function clean() {
  if (server) {
    // Node >= 18: force-close keep-alive sockets. Node's global fetch pools connections, so
    // server.close() alone can wait indefinitely for an idle socket to go away.
    try { server.closeAllConnections(); } catch (_) { /* older runtimes */ }
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      try {
        server.close(done);
      } catch (_) {
        done();
      }
      setTimeout(done, 3000);
    });
    server = null;
  }
  // Close SQLite explicitly so its native handle is released before the loop drains.
  try { if (db && db.open) db.close(); } catch (_) { /* already closed */ }
}

(async () => {
  try {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads', leadsRouter);
    app.use('/api/telephony', telephonyRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Seed test users
    const adminUser = createUser('Admin Tester', `admin-${runId}@technopac.test`, 'admin', 'super_admin', 'all_india', 'Karnataka', null, 1, '9845011111');
    const repNoTelephony = createUser('Rep No Tel', `rep1-${runId}@technopac.test`, 'staff', 'sales_engineer', 'state_wise', 'Karnataka', null, 0, null);
    const repWithTelephony = createUser('Rep Tel Enabled', `rep2-${runId}@technopac.test`, 'staff', 'sales_engineer', 'state_wise', 'Karnataka', null, 1, '9845022222');
    // 18 Dec 2026: since 11 Dec a Sales Engineer must be checked in before calls are logged (423 otherwise) - test setup only.
    tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND is_active = 1").all().map((u) => u.id));

    // -------------------------------------------------------------
    // Test 1: Verify Schema — telephony_calls table exists with required columns
    // -------------------------------------------------------------
    const telCols = db.prepare("PRAGMA table_info(telephony_calls)").all().map(c => c.name);
    const requiredCols = [
      'id', 'lead_id', 'customer_id', 'salesperson_id', 'direction',
      'provider', 'provider_call_id', 'caller_number', 'recipient_number',
      'business_number', 'status', 'started_at', 'duration_seconds',
      'recording_url', 'recording_status', 'created_at', 'updated_at'
    ];
    const allColsPresent = requiredCols.every(c => telCols.includes(c));
    record(
      'Test 1: Database migration created telephony_calls table with all required columns',
      'All 17 required telecom columns present',
      allColsPresent ? 'All columns present in SQLite DB' : `Missing columns: ${requiredCols.filter(c => !telCols.includes(c))}`,
      allColsPresent
    );

    // -------------------------------------------------------------
    // Test 2: Verify Schema — users table has telephony mapping columns
    // -------------------------------------------------------------
    const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
    const userTelCols = ['telephony_enabled', 'business_mobile_number', 'telephony_provider', 'provider_agent_identifier', 'caller_id_override'];
    const userColsPresent = userTelCols.every(c => userCols.includes(c));
    record(
      'Test 2: Database migration added telephony mapping fields to users table',
      'All 5 user telephony columns present',
      userColsPresent ? 'All columns present in users table' : `Missing: ${userTelCols.filter(c => !userCols.includes(c))}`,
      userColsPresent
    );

    // -------------------------------------------------------------
    // Test 3: Unauthenticated Click-to-Call is rejected with 401
    // -------------------------------------------------------------
    const res3 = await apiRequest('/api/telephony/click-to-call', 'POST', { recipient_number: '9845099999' }, null);
    record(
      'Test 3: Unauthenticated request to /api/telephony/click-to-call is rejected',
      'HTTP 401 Unauthorized',
      `Status: ${res3.status}`,
      res3.status === 401
    );

    // -------------------------------------------------------------
    // Test 4: Missing recipient phone returns 400 validation error
    // -------------------------------------------------------------
    const res4 = await apiRequest('/api/telephony/click-to-call', 'POST', {}, repWithTelephony.token);
    record(
      'Test 4: Missing recipient_number returns HTTP 400 validation error',
      'HTTP 400 with MISSING_RECIPIENT_NUMBER',
      `Status: ${res4.status}, code: ${res4.data?.code}`,
      res4.status === 400 && res4.data?.code === 'MISSING_RECIPIENT_NUMBER'
    );

    // -------------------------------------------------------------
    // Test 5: Salesperson without telephony_enabled gets clear 422 error
    // -------------------------------------------------------------
    const res5 = await apiRequest('/api/telephony/click-to-call', 'POST', { recipient_number: '9845099999' }, repNoTelephony.token);
    record(
      'Test 5: Salesperson with telephony_enabled=0 gets friendly rejection without breaking',
      'HTTP 422 with TELEPHONY_DISABLED_FOR_USER',
      `Status: ${res5.status}, code: ${res5.data?.code}`,
      res5.status === 422 && res5.data?.code === 'TELEPHONY_DISABLED_FOR_USER'
    );

    // -------------------------------------------------------------
    // Test 6: Salesperson with telephony enabled gets 503 TELEPHONY_NOT_CONFIGURED (No fake calls)
    // -------------------------------------------------------------
    const res6 = await apiRequest('/api/telephony/click-to-call', 'POST', { recipient_number: '9845099999' }, repWithTelephony.token);
    record(
      'Test 6: Click-to-call returns TELEPHONY_NOT_CONFIGURED (no fake call success generated)',
      'HTTP 503 with TELEPHONY_NOT_CONFIGURED',
      `Status: ${res6.status}, code: ${res6.data?.code}, message: "${res6.data?.message}"`,
      res6.status === 503 && res6.data?.code === 'TELEPHONY_NOT_CONFIGURED'
    );

    // -------------------------------------------------------------
    // Test 7: Verify zero fake call records were inserted into DB
    // -------------------------------------------------------------
    const callCount = db.prepare('SELECT COUNT(*) as count FROM telephony_calls').get().count;
    record(
      'Test 7: No phantom or fake call records created when telephony is unconfigured',
      'Call count === 0',
      `Actual call count: ${callCount}`,
      callCount === 0
    );

    // -------------------------------------------------------------
    // Test 8: Create a lead and verify existing manual call logging still works 100%
    // -------------------------------------------------------------
    const leadRes = await apiRequest('/api/leads', 'POST', {
      name: 'Telephony Test Lead',
      phone: '9845088888',
      source: 'Phone Call',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      notes: 'Initial telephone lead creation',
    }, adminUser.token);
    const testLeadId = leadRes.data?.id;

    const manualLogRes = await apiRequest(`/api/leads/${testLeadId}/call-log`, 'POST', {
      direction: 'Incoming',
      disposition: 'quotation_requested',
      remarks: 'Manual call outcome logged successfully alongside new telephony foundation',
      next_action: 'Send technical quotation for packaging machine',
    }, repWithTelephony.token);

    record(
      'Test 8: Existing manual Phone Call Panel logging works 100% without regression',
      'HTTP 201/200 for manual call-log API',
      `Status: ${manualLogRes.status}`,
      manualLogRes.status === 200 || manualLogRes.status === 201
    );

    // -------------------------------------------------------------
    // Test 9: Webhook endpoint rejects missing provider_call_id
    // -------------------------------------------------------------
    const res9 = await apiRequest('/api/telephony/webhook', 'POST', { status: 'completed' }, null);
    record(
      'Test 9: Webhook endpoint validates payload structure and rejects missing call ID',
      'HTTP 400 Bad Request',
      `Status: ${res9.status}`,
      res9.status === 400
    );

    // -------------------------------------------------------------
    // Test 10: Inbound Webhook creates call record and associates with matching lead
    // -------------------------------------------------------------
    const webhookPayload = {
      CallSid: `test_sid_${Date.now()}`,
      Status: 'completed',
      Duration: 145,
      From: '9845088888',
      RecordingUrl: 'https://telecom.provider.test/recordings/audio123.mp3',
    };
    const res10 = await apiRequest('/api/telephony/webhook', 'POST', webhookPayload, null);
    const createdCall = db.prepare('SELECT * FROM telephony_calls WHERE provider_call_id = ?').get(webhookPayload.CallSid);

    const webhookValid = res10.status === 200 &&
      createdCall &&
      createdCall.lead_id === testLeadId &&
      createdCall.duration_seconds === 145 &&
      createdCall.recording_url === webhookPayload.RecordingUrl &&
      createdCall.recording_status === 'available';

    record(
      'Test 10: Inbound webhook creates call record, matches lead by phone, and stores recording URL',
      'HTTP 200, call row persisted, matched leadId, recording_status: available',
      `Status: ${res10.status}, lead_id: ${createdCall?.lead_id}, rec_url: ${createdCall?.recording_url}`,
      !!webhookValid
    );

    // -------------------------------------------------------------
    // Test 11: Webhook idempotency — Duplicate webhook updates duration and does not duplicate
    // -------------------------------------------------------------
    const res11 = await apiRequest('/api/telephony/webhook', 'POST', {
      CallSid: webhookPayload.CallSid,
      Status: 'completed',
      Duration: 150, // Updated duration on retry
    }, null);

    const dupCallCount = db.prepare('SELECT COUNT(*) as count FROM telephony_calls WHERE provider_call_id = ?').get(webhookPayload.CallSid).count;
    const updatedCall = db.prepare('SELECT * FROM telephony_calls WHERE provider_call_id = ?').get(webhookPayload.CallSid);

    const idempotencyValid = res11.status === 200 &&
      dupCallCount === 1 &&
      updatedCall.duration_seconds === 150;

    record(
      'Test 11: Webhook is idempotent against network retries (updates existing, zero duplicates)',
      'HTTP 200, single call record count === 1, duration updated',
      `Count: ${dupCallCount}, duration: ${updatedCall?.duration_seconds}`,
      !!idempotencyValid
    );

    // -------------------------------------------------------------
    // Test 12: GET /api/telephony/calls/lead/:leadId returns call history
    // -------------------------------------------------------------
    const res12 = await apiRequest(`/api/telephony/calls/lead/${testLeadId}`, 'GET', null, repWithTelephony.token);
    const historyValid = res12.status === 200 &&
      res12.data?.success === true &&
      res12.data?.calls?.length === 1 &&
      res12.data?.calls[0]?.provider_call_id === webhookPayload.CallSid;

    record(
      'Test 12: GET /api/telephony/calls/lead/:leadId accurately retrieves call history with recording URL',
      'HTTP 200 with 1 call record',
      `Status: ${res12.status}, count: ${res12.data?.calls?.length}`,
      !!historyValid
    );

    // -------------------------------------------------------------
    // Test 13: SIMULATION MODE — the positive counterpart to Tests 6 and 7
    // -------------------------------------------------------------
    // Tests 6/7 assert an UNCONFIGURED deployment refuses to dial and writes nothing. This
    // asserts the opposite for TELEPHONY_MODE=simulation, which is a real supported deployment.
    // It cannot run in this process (config/telephony already froze mode=unconfigured above), so
    // it runs against a child server started explicitly in simulation mode against the SAME
    // isolated database.
    const simServer = await tb.startTestServer({
      env: {
        TELEPHONY_MODE: 'simulation',
        TELEPHONY_PROVIDER: 'self_hosted',
        TELEPHONY_ENABLED: 'true',
      },
    });
    try {
      const callsBefore = db.prepare('SELECT COUNT(*) as count FROM telephony_calls').get().count;

      const simLead = await fetch(`${simServer.baseUrl}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `tp_token=${adminUser.token}` },
        body: JSON.stringify({
          name: 'Simulation Mode Lead',
          phone: '9845077777',
          source: 'Phone Call',
          product: 'Auto Pouch Packing Machine',
          state: 'Karnataka',
        }),
      }).then((r) => r.json());

      const simRes = await fetch(`${simServer.baseUrl}/api/telephony/click-to-call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `tp_token=${repWithTelephony.token}` },
        body: JSON.stringify({ lead_id: simLead?.id, recipient_number: '9845099999' }),
      });
      const simData = await simRes.json().catch(() => ({}));

      const callsAfter = db.prepare('SELECT COUNT(*) as count FROM telephony_calls').get().count;
      const simCall = db.prepare('SELECT * FROM telephony_calls ORDER BY id DESC LIMIT 1').get();

      record(
        'Test 13: TELEPHONY_MODE=simulation dials and persists a real call (positive counterpart to Test 6/7)',
        'HTTP 201 and one new telephony_calls row',
        `Status: ${simRes.status}, calls ${callsBefore} -> ${callsAfter}, recipient: ${simCall?.recipient_number}`,
        simRes.status === 201 && callsAfter === callsBefore + 1
      );
    } finally {
      await simServer.stop();
    }

  } catch (err) {
    console.error('Fatal error during test suite execution:', err);
    record('Fatal Suite Execution', 'Clean test run', String(err), false);
  } finally {
    await clean();
  }

  console.log('\n==================================================');
  console.log('       TELEPHONY FOUNDATION VERIFICATION SUMMARY   ');
  console.log('==================================================');
  const passedCount = results.filter((r) => r.pass).length;
  const totalCount = results.length;
  console.log(`Total: ${totalCount} | Passed: ${passedCount} | Failed: ${totalCount - passedCount}`);
  console.log('==================================================\n');

  // A failing suite must still fail. Setting the code (rather than calling process.exit) lets
  // Node tear down cleanly, which is what removes the intermittent 0xC0000409 abort.
  if (passedCount !== totalCount) {
    process.exitCode = 1;
  }
})();
