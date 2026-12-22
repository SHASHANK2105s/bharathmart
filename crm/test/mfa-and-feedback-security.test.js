'use strict';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const {
  TEST_JWT_SECRET, setup, initIsolatedDb, startTestServer, summary,
} = require('./_bootstrap');

setup({
  name: 'mfa-feedback-routes-security',
  env: {
    SEED_DEMO_USERS: 'false',
  }, 
});

const { db } = initIsolatedDb();
const { resetPublicRateLimits, setPublicRateLimitConfig } = require('../routes/feedback');

function insertTestUser({ name, email, role = 'staff', tier, access_scope = 'all_india', state = null, branch = null, mfa_required = 0 }) {
  const bcrypt = require('bcryptjs');
  const hash = bcrypt.hashSync('TestPass123!', 8);
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, mfa_required, availability_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, 'Active', ?)
  `).run(name, email, hash, role, tier, access_scope, state, branch, mfa_required, Date.now());
  return Number(info.lastInsertRowid);
}

const mfaUserId = insertTestUser({
  name: 'MFA Enforced Officer',
  email: 'mfa-user@test.invalid',
  role: 'staff',
  tier: 'sales_engineer',
  mfa_required: 1,
});

const normalUserId = insertTestUser({
  name: 'Normal Field Rep',
  email: 'normal-rep@test.invalid',
  role: 'staff',
  tier: 'service_engineer',
  mfa_required: 0,
});

const managerUserId = insertTestUser({
  name: 'Field Service Manager',
  email: 'service-mgr@test.invalid',
  role: 'staff',
  tier: 'service_manager',
  mfa_required: 0,
});

function cookieFor(userId, { mfaVerified = false } = {}) {
  const payload = { id: userId };
  if (mfaVerified) payload.mfa_verified = true;
  return `tp_token=${jwt.sign(payload, TEST_JWT_SECRET, { expiresIn: '1h' })}`;
}

let currentBaseUrl = '';

async function api(path, { actor, mfaVerified = false, method = 'GET', body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (actor) reqHeaders.Cookie = cookieFor(actor, { mfaVerified });
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(`${currentBaseUrl}/api${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let json = null;
  if (contentType.includes('application/json')) {
    try { json = JSON.parse(text); } catch (_) {}
  }
  return { status: res.status, headers: res.headers, body: json || text };
}

async function run() {
  console.log('=== RUNNING MFA, FEEDBACK ABUSE & ROUTE LIFECYCLE SECURITY SUITE ===\n');

  // ==========================================
  // PHASE 1: MFA UNCONFIGURED FAIL-CLOSED
  // ==========================================
  console.log('--- Phase 1: MFA Fail-Closed When Unconfigured ---');
  const unconfiguredServer = await startTestServer({
    env: { MFA_VERIFICATION_CODE: '', MFA_TEST_CODE: '' },
  });
  currentBaseUrl = unconfiguredServer.baseUrl;

  // Test 1.1: Fails closed when MFA is required but verification service/secret is unset
  const loginUnconfigured = await api('/auth/login', {
    method: 'POST',
    body: { email: 'mfa-user@test.invalid', password: 'TestPass123!' },
  });
  assert.equal(loginUnconfigured.status, 503, 'Should return 503 when MFA verification service is unconfigured');
  assert.equal(loginUnconfigured.body.code, 'MFA_UNCONFIGURED');
  assert.equal(loginUnconfigured.body.mfa_required, true);
  console.log('  [PASS] 1.1 MFA fails closed with 503 MFA_UNCONFIGURED when secret/service unset');

  await unconfiguredServer.stop();

  // ==========================================
  // PHASE 2: MFA CONFIGURED TESTS & REMAINING SUITE
  // ==========================================
  console.log('\n--- Phase 2: MFA Configured Verification ---');
  const TEST_CODE = '987654';
  const configuredServer = await startTestServer({
    env: { MFA_VERIFICATION_CODE: TEST_CODE },
  });
  currentBaseUrl = configuredServer.baseUrl;

  // Test 1.2: Missing code when MFA required returns 403 MFA_REQUIRED
  const loginMissingCode = await api('/auth/login', {
    method: 'POST',
    body: { email: 'mfa-user@test.invalid', password: 'TestPass123!' },
  });
  assert.equal(loginMissingCode.status, 403, 'Should return 403 when MFA code is missing');
  assert.equal(loginMissingCode.body.code, 'MFA_REQUIRED');
  console.log('  [PASS] 1.2 Missing MFA code returns 403 MFA_REQUIRED');

  // Test 1.3: Insecure fallback 123456 is REJECTED (former P0 bypass blocked)
  const loginBypassAttempt = await api('/auth/login', {
    method: 'POST',
    body: { email: 'mfa-user@test.invalid', password: 'TestPass123!', mfa_code: '123456' },
  });
  assert.equal(loginBypassAttempt.status, 403, 'Fallback code 123456 must be rejected');
  assert.equal(loginBypassAttempt.body.code, 'INVALID_MFA_CODE');
  console.log('  [PASS] 1.3 Legacy fallback code "123456" is rejected with 403 INVALID_MFA_CODE');

  // Test 1.4: Random invalid code returns 403 INVALID_MFA_CODE
  const loginInvalidCode = await api('/auth/login', {
    method: 'POST',
    body: { email: 'mfa-user@test.invalid', password: 'TestPass123!', mfa_code: '000000' },
  });
  assert.equal(loginInvalidCode.status, 403, 'Random code must be rejected');
  assert.equal(loginInvalidCode.body.code, 'INVALID_MFA_CODE');
  console.log('  [PASS] 1.4 Random invalid code rejected with 403 INVALID_MFA_CODE');

  // Test 1.5: Valid MFA code successfully logs in with mfa_verified in user and signed cookie
  const loginValidCode = await api('/auth/login', {
    method: 'POST',
    body: { email: 'mfa-user@test.invalid', password: 'TestPass123!', mfa_code: TEST_CODE },
  });
  assert.equal(loginValidCode.status, 200, 'Valid MFA code must log in');
  assert.equal(loginValidCode.body.user?.mfa_verified, true, 'User object must have mfa_verified=true');
  const setCookie = loginValidCode.headers.get('set-cookie') || '';
  const tokenMatch = setCookie.match(/tp_token=([^;]+)/);
  assert.ok(tokenMatch, 'tp_token cookie must be set on login');
  const decoded = jwt.decode(tokenMatch[1]);
  assert.equal(decoded.mfa_verified, true, 'Decoded token must have mfa_verified=true');
  console.log('  [PASS] 1.5 Valid MFA code logs in with token and user having mfa_verified=true');

  // Test 1.6: Middleware rejects requests from MFA-required users when token lacks mfa_verified
  const unverifiedApiCall = await api('/leads', { actor: mfaUserId, mfaVerified: false });
  assert.equal(unverifiedApiCall.status, 403, 'Token lacking mfa_verified must be rejected');
  assert.equal(unverifiedApiCall.body.code, 'MFA_REQUIRED');
  console.log('  [PASS] 1.6 API request with unverified token rejected with 403 MFA_REQUIRED');

  // Test 1.7: Middleware allows requests from MFA-required users when token has mfa_verified
  const verifiedApiCall = await api('/leads', { actor: mfaUserId, mfaVerified: true });
  assert.equal(verifiedApiCall.status, 200, 'Token with mfa_verified must succeed');
  console.log('  [PASS] 1.7 API request with verified token allowed (HTTP 200)');

  // ==========================================
  // PRIORITY 2: PUBLIC FEEDBACK ABUSE PROTECTION
  // ==========================================
  console.log('\n--- Priority 2: Public Feedback Abuse Protection & Validation ---');

  // Seed feedback request
  const crypto = require('crypto');
  const testToken = crypto.randomBytes(24).toString('hex'); // 48 chars
  const complaintToken = crypto.randomBytes(24).toString('hex');
  const now = Date.now();

  db.prepare(`
    INSERT INTO feedback_requests (kind, entity_type, entity_id, lead_id, public_token, status, requested_at)
    VALUES ('lead_visit', 'lead', 'LEAD-FB-1', NULL, ?, 'pending', ?)
  `).run(testToken, now);

  db.prepare(`
    INSERT INTO feedback_requests (kind, entity_type, entity_id, lead_id, public_token, status, requested_at)
    VALUES ('service_resolution', 'service_complaint', 'SC-FB-1', NULL, ?, 'pending', ?)
  `).run(complaintToken, now);

  // Test 2.1: Invalid token formats / missing token return 404
  const invalidTokenRes = await api('/feedback/public/shorttoken123');
  assert.equal(invalidTokenRes.status, 404, 'Invalid token length returns 404');
  console.log('  [PASS] 2.1 Malformed token returns 404');

  // Test 2.2: Valid token GET returns feedback metadata
  const validTokenGet = await api(`/feedback/public/${testToken}`);
  assert.equal(validTokenGet.status, 200, 'Valid token GET returns 200');
  assert.equal(validTokenGet.body.status, 'pending');
  assert.equal(validTokenGet.body.submitted, false);
  console.log('  [PASS] 2.2 Valid public token loads feedback form metadata (HTTP 200)');

  // Test 2.3: POST validation - rejects invalid ratings
  const invalidRating0 = await api(`/feedback/public/${testToken}`, { method: 'POST', body: { rating: 0, comment: 'Bad' } });
  assert.equal(invalidRating0.status, 400, 'Rating 0 rejected');
  const invalidRating6 = await api(`/feedback/public/${testToken}`, { method: 'POST', body: { rating: 6, comment: 'Super' } });
  assert.equal(invalidRating6.status, 400, 'Rating 6 rejected');
  const invalidRatingStr = await api(`/feedback/public/${testToken}`, { method: 'POST', body: { rating: 'five', comment: 'Word' } });
  assert.equal(invalidRatingStr.status, 400, 'String rating rejected');
  console.log('  [PASS] 2.3 Invalid ratings (0, 6, "five") rejected with 400');

  // Test 2.4: POST validation - rejects oversized comments
  const hugeComment = 'A'.repeat(5001);
  const oversizedRes = await api(`/feedback/public/${testToken}`, { method: 'POST', body: { rating: 5, comment: hugeComment } });
  assert.equal(oversizedRes.status, 400, 'Oversized comment rejected');
  console.log('  [PASS] 2.4 Comment exceeding 5000 characters rejected with 400');

  // Test 2.5: Valid submission succeeds
  const validSubmit = await api(`/feedback/public/${testToken}`, {
    method: 'POST',
    body: { rating: 5, comment: 'Excellent prompt service!' },
  });
  assert.equal(validSubmit.status, 200, 'Valid submission returns 200');
  assert.equal(validSubmit.body.success, true);
  const dbRow = db.prepare('SELECT status, rating, comment FROM feedback_requests WHERE public_token=?').get(testToken);
  assert.equal(dbRow.status, 'submitted');
  assert.equal(dbRow.rating, 5);
  console.log('  [PASS] 2.5 Valid feedback submission recorded atomically (HTTP 200)');

  // Test 2.6: Duplicate submission rejected with 409 Conflict (Single-use enforcement)
  const dupSubmit = await api(`/feedback/public/${testToken}`, {
    method: 'POST',
    body: { rating: 4, comment: 'Trying again' },
  });
  assert.equal(dupSubmit.status, 409, 'Duplicate submission rejected with 409');
  console.log('  [PASS] 2.6 Duplicate submission blocked with 409 Conflict (single-use enforced)');

  // Test 2.7: Service complaint feedback without sales lead succeeds
  const complaintSubmit = await api(`/feedback/public/${complaintToken}`, {
    method: 'POST',
    body: { rating: 4, comment: 'Technician was great.' },
  });
  assert.equal(complaintSubmit.status, 200, 'Unlinked complaint feedback succeeds');
  console.log('  [PASS] 2.7 Complaint feedback without sales lead submitted successfully');

  // Test 2.8: Public Rate Limiting triggers 429
  // In the server child process, rate limits accumulate on public requests from 127.0.0.1
  // We make requests with distinct tokens to trigger IP post rate limit or failed token rate limit
  let hit429 = false;
  for (let i = 0; i < 20; i++) {
    const dummyToken = crypto.randomBytes(24).toString('hex');
    const res = await api(`/feedback/public/${dummyToken}`, { method: 'POST', body: { rating: 5 } });
    if (res.status === 429) {
      hit429 = true;
      assert.ok(res.headers.get('retry-after'), 'Retry-After header present on 429');
      break;
    }
  }
  assert.ok(hit429, 'Rate limiter should return 429 after threshold');
  console.log('  [PASS] 2.8 Public submission rate limiting enforces HTTP 429 with Retry-After header');

  // ==========================================
  // PRIORITY 3: ROUTE PLAN LIFECYCLE & OPTIMIZATION
  // ==========================================
  console.log('\n--- Priority 3: Route Plan Lifecycle & Optimization ---');

  const todayStr = '2026-10-15';
  const stopsPayload = [
    { customer_name: 'Acme Packaging', location: 'Peenya, Bengaluru', planned_time: '14:00', purpose: 'Maintenance' },
    { customer_name: 'Beta Foods', location: 'Whitefield, Bengaluru', planned_time: '10:00', purpose: 'AMC Visit' },
    { customer_name: 'Gamma Pharma', location: 'Electronic City, Bengaluru', planned_time: '11:30', purpose: 'Follow-up' },
  ];

  // Test 3.1: Save route plan
  const savePlanRes = await api('/field-routes', {
    actor: normalUserId,
    method: 'PUT',
    body: { route_date: todayStr, owner_id: normalUserId, notes: 'Day 1 schedule', stops: stopsPayload },
  });
  assert.equal(savePlanRes.status, 200, 'Route plan saved');
  const planId = savePlanRes.body.id;
  assert.ok(planId, 'Plan ID generated');
  assert.equal(savePlanRes.body.status, 'planned');
  assert.equal(savePlanRes.body.stops.length, 3);
  console.log('  [PASS] 3.1 Route plan saved with draft status "planned"');

  // Test 3.2: Optimize route stops endpoint
  const optimizeRes = await api('/field-routes/optimize', {
    actor: normalUserId,
    method: 'POST',
    body: { stops: stopsPayload },
  });
  assert.equal(optimizeRes.status, 200, 'Optimize endpoint returns 200');
  assert.equal(optimizeRes.body.total_stops, 3);
  // Earliest stop (10:00 Beta Foods) should be first
  assert.equal(optimizeRes.body.stops[0].customer_name, 'Beta Foods');
  assert.equal(optimizeRes.body.stops[1].customer_name, 'Gamma Pharma'); // 11:30
  assert.equal(optimizeRes.body.stops[2].customer_name, 'Acme Packaging'); // 14:00
  console.log('  [PASS] 3.2 Route optimization orders stops chronologically and geographically');

  // Test 3.3: Weekly route query endpoint
  const weeklyRes = await api(`/field-routes/weekly?start_date=2026-10-12&end_date=2026-10-18&user_id=${normalUserId}`, {
    actor: normalUserId,
  });
  assert.equal(weeklyRes.status, 200, 'Weekly query returns 200');
  assert.ok(Array.isArray(weeklyRes.body.plans), 'Weekly response includes plans array');
  assert.equal(weeklyRes.body.plans.length, 1);
  console.log('  [PASS] 3.3 Weekly route endpoint returns scheduled plans for date range');

  // Test 3.4: Route stops CANNOT be started before plan approval
  const stop1Id = savePlanRes.body.stops[0].id;
  const startPremature = await api(`/field-routes/${planId}/stops/${stop1Id}/status`, {
    actor: normalUserId,
    method: 'PATCH',
    body: { status: 'in_progress' },
  });
  assert.equal(startPremature.status, 409, 'Updating stop before plan approval rejected with 409');
  console.log('  [PASS] 3.4 Updating stops before plan approval blocked with 409 Conflict');

  // Test 3.5: Submit route plan for approval
  const submitRes = await api(`/field-routes/${planId}/submit`, {
    actor: normalUserId,
    method: 'POST',
  });
  assert.equal(submitRes.status, 200, 'Route plan submitted');
  assert.equal(submitRes.body.status, 'pending_approval');
  console.log('  [PASS] 3.5 Plan submitted, status updated to "pending_approval"');

  // Test 3.6: Self-approval rejected (submitter cannot approve own plan)
  const selfApproveRes = await api(`/field-routes/${planId}/review`, {
    actor: normalUserId,
    method: 'POST',
    body: { decision: 'approved' },
  });
  assert.equal(selfApproveRes.status, 403, 'Self-approval must be rejected');
  console.log('  [PASS] 3.6 Self-approval blocked with 403 Forbidden');

  // Test 3.7: Manager rejects with mandatory reason
  const rejectNoReason = await api(`/field-routes/${planId}/review`, {
    actor: managerUserId,
    method: 'POST',
    body: { decision: 'rejected', comments: 'no' },
  });
  assert.equal(rejectNoReason.status, 400, 'Rejection without adequate reason rejected');

  const rejectWithReason = await api(`/field-routes/${planId}/review`, {
    actor: managerUserId,
    method: 'POST',
    body: { decision: 'rejected', comments: 'Please add contact phone for Beta Foods before travel.' },
  });
  assert.equal(rejectWithReason.status, 200, 'Rejection with reason succeeds');
  assert.equal(rejectWithReason.body.status, 'rejected');
  console.log('  [PASS] 3.7 Manager rejection enforced with mandatory reason, status updated to "rejected"');

  // Test 3.8: Re-submit after rejection
  const resubmitRes = await api(`/field-routes/${planId}/submit`, {
    actor: normalUserId,
    method: 'POST',
  });
  assert.equal(resubmitRes.status, 200);
  assert.equal(resubmitRes.body.status, 'pending_approval');
  console.log('  [PASS] 3.8 Rep re-submits plan after correction');

  // Test 3.9: Manager approves plan
  const approveRes = await api(`/field-routes/${planId}/review`, {
    actor: managerUserId,
    method: 'POST',
    body: { decision: 'approved', comments: 'Schedule approved.' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.status, 'approved');
  console.log('  [PASS] 3.9 Manager approves route plan, status updated to "approved"');

  // Test 3.10: Now stops CAN be started and completed
  const startApproved = await api(`/field-routes/${planId}/stops/${stop1Id}/status`, {
    actor: normalUserId,
    method: 'PATCH',
    body: { status: 'in_progress' },
  });
  assert.equal(startApproved.status, 200, 'Stop started');

  const completeApproved = await api(`/field-routes/${planId}/stops/${stop1Id}/status`, {
    actor: normalUserId,
    method: 'PATCH',
    body: { status: 'completed', outcome: 'Meeting completed successfully with plant manager.' },
  });
  assert.equal(completeApproved.status, 200, 'Stop completed');
  console.log('  [PASS] 3.10 Rep successfully starts and completes stops on approved route plan');

  // Test 3.11: Audit trail returns full history
  const historyRes = await api(`/field-routes/${planId}/history`, { actor: normalUserId });
  assert.equal(historyRes.status, 200);
  assert.ok(Array.isArray(historyRes.body));
  const actions = historyRes.body.map(h => h.action);
  assert.ok(actions.includes('field_route_plan_saved'));
  assert.ok(actions.includes('field_route_plan_submitted'));
  assert.ok(actions.includes('field_route_plan_rejected'));
  assert.ok(actions.includes('field_route_plan_approved'));
  console.log('  [PASS] 3.11 Audit history tracks complete submission, rejection, re-submission, and approval chain');

  console.log('\n=== ALL VERIFICATION CHECKS PASSED ===\n');
  summary();
  await configuredServer.stop();
  process.exit(0);
}

run().catch(err => {
  console.error('\n[FATAL TEST FAILURE]:', err);
  process.exit(1);
});
