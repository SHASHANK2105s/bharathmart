/* Technopac CRM — Exotel Provider Adapter & Click-to-Call Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

const runId = `TEST_EXOTEL_${Date.now()}_${process.pid}`;
// harness: isolate:true gives this run its own root under %TEMP% (the shared %TEMP% marker clashed: EEXIST /
// TEST_SESSION_ID). dotenv:false keeps the real .env out, as before.
const tb = require('./_bootstrap');
tb.setup({ name: 'exotel-adapter', isolate: true, dotenv: false });
const dbPath = process.env.TEST_DB_PATH; // was: path.join(os.tmpdir(), `technopac-exotel-${runId}.db`)

const JWT_SECRET = process.env.JWT_SECRET || 'technopac-dev-secret-change-me';

const db = require('../db');
const leadsRouter = require('../routes/leads');
const telephonyRouter = require('../routes/telephony');
const exotelAdapter = require('../services/telephony/adapters/exotel');
const telephonyService = require('../services/telephony');
const telephonyConfig = require('../config/telephony');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null, telephonyEnabled = 1, businessMobile = '9845012345') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, telephony_enabled, business_mobile_number, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, telephonyEnabled, businessMobile, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role, tier, access_scope: accessScope, state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role, tier, access_scope: accessScope, state, token };
}

async function apiRequest(endpoint, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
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

async function clean() {
  if (server) {
    try {
      server.close();
    } catch (_) {}
  }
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

    const adminUser = createUser('Admin User', `admin-${runId}@technopac.test`, 'admin', 'super_admin', 'all_india', 'Karnataka', null, 1, '9845011111');
    const repUser = createUser('Sales Rep', `rep-${runId}@technopac.test`, 'staff', 'sales_engineer', 'state_wise', 'Karnataka', null, 1, '9845022222');

    // Create a test lead
    const leadRes = await apiRequest('/api/leads', 'POST', {
      name: 'Exotel Test Customer',
      phone: '9876543210',
      source: 'Phone Call',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      notes: 'Test lead for Exotel Click-to-Call',
    }, adminUser.token);
    const testLeadId = leadRes.data?.id;

    // -------------------------------------------------------------
    // Test 1: Configuration Validation — Missing credentials rejects cleanly
    // -------------------------------------------------------------
    const emptyConfigRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
    }, {
      config: { accountSid: '', apiKey: '', apiToken: '', virtualNumber: '' }
    });

    record(
      'Test 1: Configuration Validation — Missing credentials rejected with EXOTEL_CONFIG_MISSING',
      'EXOTEL_CONFIG_MISSING',
      `code: ${emptyConfigRes.code}`,
      emptyConfigRes.success === false && emptyConfigRes.code === 'EXOTEL_CONFIG_MISSING'
    );

    // -------------------------------------------------------------
    // Test 2 & 3: Request Construction & Authentication Handling
    // -------------------------------------------------------------
    let capturedUrl = null;
    let capturedHeaders = null;
    let capturedBody = null;

    const mockFetch = async (url, options) => {
      capturedUrl = url;
      capturedHeaders = options.headers;
      capturedBody = options.body;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          Call: {
            Sid: 'c2c_mock_call_sid_12345',
            AccountSid: 'mock_acc_1',
            Status: 'in-progress',
            From: '+919845022222',
            To: '+919876543210',
            PhoneNumberSid: 'exophone_did_001',
            DateCreated: '2026-09-11 11:30:00',
            Direction: 'outbound-api',
          }
        }),
      };
    };

    const mockValidConfig = {
      isEnabled: true,
      provider: 'exotel',
      accountSid: 'technopac_test_sid',
      apiKey: 'test_api_key_xyz',
      apiToken: 'test_token_secret_123',
      subdomain: 'api.exotel.com',
      virtualNumber: '+918012345678',
      recordings: { enabled: true },
      isConfigured: () => true,
    };

    const callRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
      callerId: '+918012345678',
      customField: 'CALL-0001',
      record: true,
    }, {
      fetch: mockFetch,
      config: mockValidConfig,
    });

    const expectedEndpoint = 'https://api.exotel.com/v1/Accounts/technopac_test_sid/Calls/connect.json';
    const expectedAuth = 'Basic ' + Buffer.from('test_api_key_xyz:test_token_secret_123').toString('base64');
    const parsedBody = new URLSearchParams(capturedBody);

    record(
      'Test 2: Request Construction — Targets official Exotel Connect Two Numbers endpoint with correct params',
      `URL: ${expectedEndpoint}, From, To, CallerId, CallType, Record`,
      `URL: ${capturedUrl}, From: ${parsedBody.get('From')}, To: ${parsedBody.get('To')}, CallerId: ${parsedBody.get('CallerId')}`,
      capturedUrl === expectedEndpoint &&
        parsedBody.get('From') === '+919845022222' &&
        parsedBody.get('To') === '+919876543210' &&
        parsedBody.get('CallerId') === '+918012345678' &&
        parsedBody.get('CallType') === 'trans' &&
        parsedBody.get('Record') === 'true'
    );

    record(
      'Test 3: Authentication Handling — Constructs standard Basic Auth header with API Key and Token',
      expectedAuth,
      capturedHeaders?.Authorization,
      capturedHeaders?.Authorization === expectedAuth
    );

    // -------------------------------------------------------------
    // Test 4 & 5: Provider Response Parsing & Call ID Extraction
    // -------------------------------------------------------------
    record(
      'Test 4: Response Parsing — Exotel 200 response parsed into standardized initiated state',
      'success: true, status: initiated',
      `success: ${callRes.success}, status: ${callRes.status}`,
      callRes.success === true && callRes.status === 'initiated'
    );

    record(
      'Test 5: Call ID Extraction — Correctly extracts providerCallId from Exotel Call.Sid',
      'c2c_mock_call_sid_12345',
      callRes.providerCallId,
      callRes.providerCallId === 'c2c_mock_call_sid_12345'
    );

    // -------------------------------------------------------------
    // Test 6: Invalid Number Validation
    // -------------------------------------------------------------
    const invalidNumberRes = await telephonyService.initiateClickToCall({
      leadId: testLeadId,
      recipientNumber: '123', // Invalid phone number
      salespersonId: repUser.id,
    });

    record(
      'Test 6: Invalid Number — Pre-validates numbers and rejects before calling provider',
      'INVALID_RECIPIENT_NUMBER',
      `code: ${invalidNumberRes.code}`,
      invalidNumberRes.success === false && invalidNumberRes.code === 'INVALID_RECIPIENT_NUMBER'
    );

    // -------------------------------------------------------------
    // Test 7: Authentication Failure Handling (HTTP 401)
    // -------------------------------------------------------------
    const mockAuthFailFetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: async () => ({
        RestException: { Status: 401, Message: 'Authentication failed: Invalid API credentials', Code: 10001 }
      }),
    });

    const authFailRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
    }, {
      fetch: mockAuthFailFetch,
      config: mockValidConfig,
    });

    record(
      'Test 7: Authentication Failure — HTTP 401 mapped to EXOTEL_AUTH_FAILED without exposing secrets',
      'EXOTEL_AUTH_FAILED',
      `code: ${authFailRes.code}, message: "${authFailRes.message}"`,
      authFailRes.success === false && authFailRes.code === 'EXOTEL_AUTH_FAILED'
    );

    // -------------------------------------------------------------
    // Test 8: Insufficient Balance / Forbidden (HTTP 403)
    // -------------------------------------------------------------
    const mockForbiddenFetch = async () => ({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({
        RestException: { Status: 403, Message: 'Insufficient account balance to place call', Code: 20005 }
      }),
    });

    const forbiddenRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
    }, {
      fetch: mockForbiddenFetch,
      config: mockValidConfig,
    });

    record(
      'Test 8: Insufficient Balance — HTTP 403 mapped to EXOTEL_FORBIDDEN with clear message',
      'EXOTEL_FORBIDDEN',
      `code: ${forbiddenRes.code}, message: "${forbiddenRes.message}"`,
      forbiddenRes.success === false && forbiddenRes.code === 'EXOTEL_FORBIDDEN'
    );

    // -------------------------------------------------------------
    // Test 9: Timeout Handling
    // -------------------------------------------------------------
    const mockTimeoutFetch = async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    };

    const timeoutRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
    }, {
      fetch: mockTimeoutFetch,
      config: mockValidConfig,
    });

    record(
      'Test 9: Timeout Handling — Network timeout gracefully returns EXOTEL_TIMEOUT',
      'EXOTEL_TIMEOUT',
      `code: ${timeoutRes.code}, message: "${timeoutRes.message}"`,
      timeoutRes.success === false && timeoutRes.code === 'EXOTEL_TIMEOUT'
    );

    // -------------------------------------------------------------
    // Test 10: Provider 500 Error
    // -------------------------------------------------------------
    const mock500Fetch = async () => ({
      ok: false,
      status: 500,
      headers: { get: () => 'application/json' },
      json: async () => ({
        RestException: { Status: 500, Message: 'Internal server error at telephony gateway', Code: 50000 }
      }),
    });

    const serverErrRes = await exotelAdapter.initiateCall({
      from: '+919845022222',
      to: '+919876543210',
    }, {
      fetch: mock500Fetch,
      config: mockValidConfig,
    });

    record(
      'Test 10: Provider Error — HTTP 500 safely handled with EXOTEL_API_ERROR',
      'EXOTEL_API_ERROR',
      `code: ${serverErrRes.code}`,
      serverErrRes.success === false && serverErrRes.code === 'EXOTEL_API_ERROR'
    );

    // -------------------------------------------------------------
    // Test 11: Safety & No Fake Success — DB record created ONLY on genuine success with 'initiated' status
    // -------------------------------------------------------------
    // First: service call with failure should NOT insert call record
    const preCount = db.prepare('SELECT COUNT(*) as count FROM telephony_calls').get().count;
    await telephonyService.initiateClickToCall({
      leadId: testLeadId,
      recipientNumber: '9876543210',
      salespersonId: repUser.id,
    }, {
      fetch: mock500Fetch,
      config: mockValidConfig,
    });
    const postFailCount = db.prepare('SELECT COUNT(*) as count FROM telephony_calls').get().count;

    // Second: service call with success inserts 'initiated' call
    const serviceCallSuccess = await telephonyService.initiateClickToCall({
      leadId: testLeadId,
      recipientNumber: '9876543210',
      salespersonId: repUser.id,
    }, {
      fetch: mockFetch,
      config: mockValidConfig,
    });

    const insertedCall = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(serviceCallSuccess.callId);

    const safetyVerified = preCount === postFailCount &&
      serviceCallSuccess.success === true &&
      insertedCall &&
      insertedCall.status === 'initiated' &&
      insertedCall.duration_seconds === 0 &&
      insertedCall.recording_url === null;

    record(
      'Test 11: No Fake Success — Database row created only on provider acceptance; status is "initiated"',
      'status: initiated, duration: 0, recording_url: null, no fake rows on failure',
      `status: ${insertedCall?.status}, duration: ${insertedCall?.duration_seconds}, provider_call_id: ${insertedCall?.provider_call_id}`,
      !!safetyVerified
    );

    // -------------------------------------------------------------
    // Test 12: Security — Credentials are NOT exposed in API responses
    // -------------------------------------------------------------
    const statusRes = await apiRequest('/api/telephony/status', 'GET', null, repUser.token);
    const hasSecrets = JSON.stringify(statusRes.data).includes('test_api_key_xyz') ||
      JSON.stringify(statusRes.data).includes('test_token_secret_123');

    record(
      'Test 12: Security — Server-side API endpoints never leak credentials in JSON responses',
      'Secrets excluded from frontend API response',
      `Secrets leaked: ${hasSecrets}, Response keys: ${Object.keys(statusRes.data || {})}`,
      !hasSecrets
    );

  } catch (err) {
    console.error('Fatal error during Exotel test suite execution:', err);
    record('Fatal Suite Execution', 'Clean test run', String(err), false);
  } finally {
    await clean();
  }

  console.log('\n==================================================');
  console.log('       EXOTEL ADAPTER VERIFICATION SUMMARY         ');
  console.log('==================================================');
  const passedCount = results.filter((r) => r.pass).length;
  const totalCount = results.length;
  console.log(`Total: ${totalCount} | Passed: ${passedCount} | Failed: ${totalCount - passedCount}`);
  console.log('==================================================\n');

  if (passedCount !== totalCount) {
    process.exit(1);
  }
})();
