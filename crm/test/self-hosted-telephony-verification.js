/* Technopac CRM — Self-Hosted Multi-Department Telephony Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap (P0 pattern): own isolated root under %TEMP% (DB, backups,
// marker, artifacts). dotenv:false keeps this suite's environment as before (it never read .env).
const tb = require('./_bootstrap');
tb.setup({ name: 'self-hosted-telephony-verification', isolate: true, dotenv: false });

const runId = `TEST_TELEPHONY_SELFHOSTED_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
process.env.TELEPHONY_MODE = 'simulation';
process.env.TELEPHONY_PROVIDER = 'self_hosted';
process.env.TELEPHONY_SALES_NUMBER = '+918012345001';
process.env.TELEPHONY_SERVICE_NUMBER = '+918012345002';
process.env.TELEPHONY_FALLBACK_AGENT_ID = '1';

const JWT_SECRET = process.env.JWT_SECRET || 'technopac-dev-secret-change-me';

const db = require('../db');
const telephonyConfig = require('../config/telephony');
const telephonyService = require('../services/telephony');
const leadsRouter = require('../routes/leads');
const telephonyRouter = require('../routes/telephony');
const serviceComplaintsRouter = require('../routes/service-complaints');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null, availability = 'Active') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, availability_status, is_active, must_change_password, telephony_enabled, business_mobile_number, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, ?, 1, 0, 1, '+919988776655', ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, availability, Date.now());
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

function clean() {
  return new Promise((resolve) => {
    if (server) {
      server.close(async () => {
        // The isolated root (database file included) is removed by the bootstrap on exit.
        if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
        try { db.close(); } catch (_) {}
        resolve();
      });
    } else {
      resolve();
    }
  });
}

(async () => {
  try {
    console.log('=== TECHNOPAC CRM: SELF-HOSTED MULTI-DEPARTMENT TELEPHONY SUITE ===\n');

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads', leadsRouter);
    app.use('/api/telephony', telephonyRouter);
    app.use('/api/service-complaints', serviceComplaintsRouter);

    server = http.createServer(app);
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    // Seed test users
    const adminUser = createUser('Admin Test', 'admin@technopac.test', 'admin', 'super_admin', 'all_india');
    const salesEng = createUser('Sales Rep 1', 'sales1@technopac.test', 'staff', 'sales_engineer', 'state_wise', 'Karnataka');
    const serviceEng = createUser('Service Tech 1', 'tech1@technopac.test', 'staff', 'service_engineer', 'state_wise', 'Karnataka');
    // 18 Dec 2026: since 11 Dec a Sales Engineer must be checked in before calls are logged (423 otherwise) - test setup only.
    tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND is_active = 1").all().map((u) => u.id));

    // Create a lead
    const leadId = 'ENQ-TEST-001';
    db.prepare(`
      INSERT INTO leads (id, name, phone, email, state, branch, status, owner_id, created_at)
      VALUES (?, 'Pioneer Packaging Ltd', '+919876543210', 'info@pioneerpack.test', 'Karnataka', 'Bangalore', 'assigned', ?, ?)
    `).run(leadId, salesEng.id, Date.now());

    // -------------------------------------------------------------
    // Test 1: Configuration & Status Endpoint
    // -------------------------------------------------------------
    console.log('\n--- Test 1: Central Telephony Configuration ---');
    const statusRes = await apiRequest('/api/telephony/status', 'GET', null, salesEng.token);
    record(
      'Status endpoint returns HTTP 200',
      200,
      statusRes.status,
      statusRes.status === 200
    );
    record(
      'Telephony mode is simulation (₹0 cost)',
      'simulation',
      statusRes.data.mode,
      statusRes.data.mode === 'simulation'
    );
    record(
      'Two distinct department numbers exist',
      '+918012345001 and +918012345002',
      `${statusRes.data.sales_number} & ${statusRes.data.service_number}`,
      statusRes.data.sales_number === '+918012345001' && statusRes.data.service_number === '+918012345002'
    );
    record(
      'Zero secrets exposed in status response',
      'undefined',
      String(statusRes.data.apiKey || statusRes.data.apiToken || statusRes.data.accountSid),
      statusRes.data.apiKey === undefined && statusRes.data.accountSid === undefined
    );

    // -------------------------------------------------------------
    // Test 2: Outbound Click-to-Call (Sales Department)
    // -------------------------------------------------------------
    console.log('\n--- Test 2: Outbound Sales Call Dispatch ---');
    const salesCallRes = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: leadId,
      recipient_number: '+919876543210',
      department: 'sales',
    }, salesEng.token);

    record(
      'Outbound Sales call accepted with HTTP 201',
      201,
      salesCallRes.status,
      salesCallRes.status === 201
    );
    record(
      'Call department correctly recorded as sales',
      'sales',
      salesCallRes.data.department,
      salesCallRes.data.department === 'sales'
    );
    record(
      'Call mode confirmed as simulation',
      'simulation',
      salesCallRes.data.mode,
      salesCallRes.data.mode === 'simulation'
    );

    const savedSalesCall = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(salesCallRes.data.call_id);
    record(
      'Database row contains correct department & sales line',
      'sales and +918012345001',
      `${savedSalesCall.department} & ${savedSalesCall.business_number}`,
      savedSalesCall.department === 'sales' && savedSalesCall.business_number === '+918012345001'
    );

    // -------------------------------------------------------------
    // Test 3: Outbound Click-to-Call (Service Department)
    // -------------------------------------------------------------
    console.log('\n--- Test 3: Outbound Service Call Dispatch ---');
    const serviceCallRes = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: leadId,
      recipient_number: '+919876543210',
      department: 'service',
    }, salesEng.token);

    record(
      'Outbound Service call accepted with HTTP 201',
      201,
      serviceCallRes.status,
      serviceCallRes.status === 201
    );
    const savedServiceCall = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(serviceCallRes.data.call_id);
    record(
      'Database row contains service department & service line',
      'service and +918012345002',
      `${savedServiceCall.department} & ${savedServiceCall.business_number}`,
      savedServiceCall.department === 'service' && savedServiceCall.business_number === '+918012345002'
    );

    // -------------------------------------------------------------
    // Test 4: Inbound Routing to Active Sales Staff
    // -------------------------------------------------------------
    console.log('\n--- Test 4: Inbound Sales Routing ---');
    const inSalesRes = await apiRequest('/api/telephony/simulate-inbound', 'POST', {
      caller_number: '+919876543210',
      dialed_number: '+918012345001', // Sales line
      department: 'sales',
      simulate_outcome: 'completed',
      duration_seconds: 60,
    }, adminUser.token);

    record(
      'Inbound sales call simulated with HTTP 201',
      201,
      inSalesRes.status,
      inSalesRes.status === 201
    );
    record(
      'Routed to active Sales Engineer (not fallback)',
      salesEng.id,
      inSalesRes.data.assignedUser.id,
      inSalesRes.data.assignedUser.id === salesEng.id && inSalesRes.data.isFallback === false
    );
    record(
      'Auto-matched to existing lead',
      leadId,
      inSalesRes.data.matchedLeadId,
      inSalesRes.data.matchedLeadId === leadId
    );

    // -------------------------------------------------------------
    // Test 5: Inbound Routing to Active Service Staff
    // -------------------------------------------------------------
    console.log('\n--- Test 5: Inbound Service Routing ---');
    const inServiceRes = await apiRequest('/api/telephony/simulate-inbound', 'POST', {
      caller_number: '+919123456780',
      dialed_number: '+918012345002', // Service line
      department: 'service',
      simulate_outcome: 'completed',
      duration_seconds: 75,
    }, adminUser.token);

    record(
      'Inbound service call simulated with HTTP 201',
      201,
      inServiceRes.status,
      inServiceRes.status === 201
    );
    record(
      'Routed to active Service Engineer (not fallback)',
      serviceEng.id,
      inServiceRes.data.assignedUser.id,
      inServiceRes.data.assignedUser.id === serviceEng.id && inServiceRes.data.isFallback === false
    );

    // -------------------------------------------------------------
    // Test 6: Fallback When Department Staff are on Break
    // -------------------------------------------------------------
    console.log('\n--- Test 6: Fallback Routing When Staff Unavailable ---');
    // Set service engineer on break
    db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(serviceEng.id);

    const fallbackRes = await apiRequest('/api/telephony/simulate-inbound', 'POST', {
      caller_number: '+919998887776',
      dialed_number: '+918012345002',
      department: 'service',
      simulate_outcome: 'missed',
    }, adminUser.token);

    record(
      'Fallback triggered when service engineer is on break',
      true,
      fallbackRes.data.isFallback,
      fallbackRes.data.isFallback === true
    );
    record(
      'Call forwarded to fallback manager (User 1)',
      1,
      fallbackRes.data.assignedUser.id,
      fallbackRes.data.assignedUser.id === 1
    );
    record(
      'Call status recorded as missed',
      'missed',
      fallbackRes.data.status,
      fallbackRes.data.status === 'missed'
    );

    // Restore availability
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(serviceEng.id);

    // -------------------------------------------------------------
    // Test 7: Webhook Ingestion with Clear Statuses (Answered/Busy/Failed)
    // -------------------------------------------------------------
    console.log('\n--- Test 7: Webhook Processing & Status Updates ---');
    const webhookCallId = `SIM-TEST-WH-${Date.now()}`;
    // Insert initial call
    db.prepare(`
      INSERT INTO telephony_calls (
        id, lead_id, salesperson_id, department, direction, provider, provider_call_id,
        caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at
      ) VALUES ('CALL-WH-001', ?, ?, 'service', 'inbound', 'self_hosted', ?, '+919876543210', '+918012345002', 'initiated', ?, 0, ?, ?)
    `).run(leadId, serviceEng.id, webhookCallId, Date.now(), Date.now(), Date.now());

    // Send completed status webhook
    const whRes = await apiRequest('/api/telephony/webhook', 'POST', {
      CallSid: webhookCallId,
      Status: 'completed',
      Duration: 120,
      RecordingUrl: '/uploads/telephony/recordings/simulated_service_call.mp3',
    });

    record(
      'Webhook accepted with HTTP 200',
      200,
      whRes.status,
      whRes.status === 200
    );
    const updatedWhCall = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get('CALL-WH-001');
    record(
      'Webhook updated status to completed with 120s duration',
      'completed & 120s',
      `${updatedWhCall.status} & ${updatedWhCall.duration_seconds}s`,
      updatedWhCall.status === 'completed' && updatedWhCall.duration_seconds === 120
    );
    record(
      'Recording URL stored and marked available',
      'available',
      updatedWhCall.recording_status,
      updatedWhCall.recording_status === 'available' && updatedWhCall.recording_url !== null
    );

    // -------------------------------------------------------------
    // Test 8: 1-Click Link Service Complaint from Phone Call
    // -------------------------------------------------------------
    console.log('\n--- Test 8: 1-Click Service Complaint Creation & Linkage ---');
    const serviceComplaintCallId = inServiceRes.data.callId;

    const complaintRes = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Pioneer Packaging Customer',
      phone: '+919123456780',
      state: 'Karnataka',
      city: 'Bangalore',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Machine motor vibrating heavily after sudden voltage fluctuation.',
      priority: 'urgent',
      telephony_call_id: serviceComplaintCallId,
    }, adminUser.token);

    record(
      'Service complaint created with HTTP 201',
      201,
      complaintRes.status,
      complaintRes.status === 201
    );
    const createdComplaintId = complaintRes.data.id;
    record(
      'Service complaint ID follows SC- format',
      true,
      createdComplaintId.startsWith('SC-'),
      createdComplaintId.startsWith('SC-')
    );

    const linkedCall = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(serviceComplaintCallId);
    record(
      'Telephony call row linked to the Service Complaint ID',
      createdComplaintId,
      linkedCall.service_complaint_id,
      linkedCall.service_complaint_id === createdComplaintId
    );

    // -------------------------------------------------------------
    // Test 9: Recent Calls Feed Integration
    // -------------------------------------------------------------
    // GET /api/telephony/calls/recent used to run with no filter at all, so every row —
    // customer phone numbers, customer company, notes, recording URL — was readable by any
    // authenticated user. It now returns the cross-department feed to management tiers and
    // scopes an individual contributor to their own calls. This test previously asserted the
    // leak: it read a SERVICE engineer's complaint-linked call back as a SALES rep.
    // So the linkage is asserted from the staff member who owns that call, and the
    // cross-user exclusion is asserted explicitly.
    console.log('\n--- Test 9: Recent Calls History Feed ---');
    const recentRes = await apiRequest('/api/telephony/calls/recent?limit=10', 'GET', null, serviceEng.token);
    record(
      'Recent calls returns HTTP 200 and list of calls',
      true,
      recentRes.data.calls.length > 0,
      recentRes.status === 200 && recentRes.data.calls.length >= 1
    );
    const hasServiceComplaintLink = recentRes.data.calls.some(c => c.service_complaint_id === createdComplaintId);
    record(
      'Recent calls includes service complaint linkage badge data',
      true,
      hasServiceComplaintLink,
      hasServiceComplaintLink === true
    );
    record(
      'Recent calls is scoped to the caller for individual contributors',
      'own',
      recentRes.data.scope,
      recentRes.data.scope === 'own' &&
      recentRes.data.calls.every(c => c.salesperson_id === serviceEng.id)
    );

    // The sales rep must NOT see the service engineer's complaint-linked call.
    const salesRecentRes = await apiRequest('/api/telephony/calls/recent?limit=10', 'GET', null, salesEng.token);
    record(
      'Recent calls hides other staff call records from an individual contributor',
      0,
      salesRecentRes.data.calls.filter(c => c.service_complaint_id === createdComplaintId).length,
      salesRecentRes.status === 200 &&
      salesRecentRes.data.scope === 'own' &&
      !salesRecentRes.data.calls.some(c => c.service_complaint_id === createdComplaintId)
    );

    // Management still gets the company-wide feed, where the linkage badge is present.
    const adminRecentRes = await apiRequest('/api/telephony/calls/recent?limit=10', 'GET', null, adminUser.token);
    record(
      'Recent calls still returns the company-wide feed to management',
      true,
      adminRecentRes.data.calls.some(c => c.service_complaint_id === createdComplaintId),
      adminRecentRes.status === 200 &&
      adminRecentRes.data.scope === 'company' &&
      adminRecentRes.data.calls.some(c => c.service_complaint_id === createdComplaintId)
    );

    // Summary
    console.log('\n=== SUITE SUMMARY ===');
    const passed = results.filter(r => r.pass).length;
    const total = results.length;
    console.log(`Total Checks: ${total} | Passed: ${passed} | Failed: ${total - passed}`);

    // Awaited teardown, then let Node exit on its own.
    await clean();
    // Set process.exitCode rather than calling process.exit(). Calling process.exit() straight
    // after teardown aborts libuv mid-handle-close, which on Windows intermittently terminated
    // the process with 0xC0000409 ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)",
    // src\win\async.c:94) even though every check had already passed — this suite reported
    // 29/29 and still crashed. Assigning the code lets Node drain and close handles cleanly; a
    // failing suite still exits non-zero.
    process.exitCode = total === passed ? 0 : 1;
  } catch (err) {
    console.error('Fatal test runner error:', err);
    await clean();
    process.exitCode = 1;
  }
})();
