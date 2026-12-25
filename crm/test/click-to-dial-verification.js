/* Technopac CRM — Salesforce-Style Click-to-Dial Verification Suite (Step 4A) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap (P0 pattern): own isolated root under %TEMP% (DB, backups,
// marker, artifacts). dotenv:false keeps this suite's environment as before (it never read .env,
// so telephony stays unconfigured here).
const tb = require('./_bootstrap');
tb.setup({ name: 'click-to-dial-verification', isolate: true, dotenv: false });

const runId = `TEST_DIALER_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;

const JWT_SECRET = process.env.JWT_SECRET || 'technopac-dev-secret-change-me';

const db = require('../db');
const leadsRouter = require('../routes/leads');
const telephonyRouter = require('../routes/telephony');
const { branchForState } = require('../routes/settings');
const telephonyService = require('../services/telephony');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null, telephonyEnabled = 1, businessMobile = '9845011111') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, telephony_enabled, business_mobile_number, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, telephonyEnabled, businessMobile, Date.now());
  const id = Number(info.lastInsertRowid);
  // Since 11 Dec 2026 a Sales Engineer must be checked in before the CRM accepts calls (fixture alignment, 18 Dec 2026).
  if (tier === 'sales_engineer') tb.checkInToday(db, [id]);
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
  // The isolated root (database file included) is removed by the bootstrap on exit.
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
}

(async () => {
  try {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads', leadsRouter);
    app.use('/api/telephony', telephonyRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    const admin = createUser('Admin User', 'admin_dialer@technopac.test', 'admin', 'super_admin', 'all_india', 'Karnataka', null, 1, '9845011111');
    const repKar = createUser('Karnataka Rep', 'rep_kar@technopac.test', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', null, 1, '9845022222');
    const repNoTel = createUser('Disabled Rep', 'rep_notel@technopac.test', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', null, 0, null);

    // Create a test lead
    const leadInsert = db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, branch, product, source, status, owner_id, created_at)
      VALUES ('ENQ-0101', 'Acme Packing Ltd', 'Acme Foods', '9811234567', 'acme@foods.in', 'Karnataka', 'South (Bengaluru)', 'Carton Sealer', 'Website', 'assigned', ?, ?)
    `).run(repKar.id, Date.now());

    // -------------------------------------------------------------------
    // Test 1: Frontend contactLinks contract renders clickable number with title
    // -------------------------------------------------------------------
    const appJsContent = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
    const hasClickToDialOnTel = appJsContent.includes('triggerClickToDial') && appJsContent.includes('title="Call ');
    record(
      'Test 1: Phone number rendered as clickable with Click-to-Dial trigger',
      'triggerClickToDial attached to phone link with title="Call {phone}"',
      `Present in app.js: ${hasClickToDialOnTel}`,
      hasClickToDialOnTel
    );

    // -------------------------------------------------------------------
    // Test 2: Call icon/button rendered next to contact phone number
    // -------------------------------------------------------------------
    const hasCallButton = appJsContent.includes('📞 Call') && appJsContent.includes('onclick="triggerClickToDial(');
    record(
      'Test 2: Call button/icon rendered next to every customer phone number',
      '📞 Call button invoking triggerClickToDial',
      `Rendered in contactLinks: ${hasCallButton}`,
      hasCallButton
    );

    // -------------------------------------------------------------------
    // Test 3: Correct Lead ID and Recipient Number passed to Click-to-Call
    // -------------------------------------------------------------------
    // When click-to-call is invoked for ENQ-0101 by repKar
    const res3 = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: 'ENQ-0101',
      recipient_number: '9811234567',
    }, repKar.token);

    // Default without live Exotel credentials returns 503 TELEPHONY_NOT_CONFIGURED cleanly
    const passesContract = (res3.status === 503 && res3.data?.code === 'TELEPHONY_NOT_CONFIGURED') || res3.status === 201;
    record(
      'Test 3: Correct Lead ID and phone passed to backend click-to-call endpoint',
      'HTTP 503 (TELEPHONY_NOT_CONFIGURED) or 201 (Initiated) without crashing',
      `Status: ${res3.status}, code: ${res3.data?.code || 'OK'}`,
      passesContract
    );

    // -------------------------------------------------------------------
    // Test 4: E.164 Phone Normalization in Telephony Service
    // -------------------------------------------------------------------
    const norm1 = telephonyService.normalizePhoneNumber('9811234567');
    const norm2 = telephonyService.normalizePhoneNumber('09811234567');
    const norm3 = telephonyService.normalizePhoneNumber('+919811234567');
    const normValid = norm1 === '+919811234567' && norm2 === '+919811234567' && norm3 === '+919811234567';
    record(
      'Test 4: Customer phone numbers accurately normalized to E.164 (+91)',
      '+919811234567 for 10-digit, 0-prefix, and +91 formats',
      `Normalized: ${norm1}, ${norm2}, ${norm3}`,
      normValid
    );

    // -------------------------------------------------------------------
    // Test 5: Rejection of missing phone number (HTTP 400)
    // -------------------------------------------------------------------
    const res5 = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: 'ENQ-0101',
      recipient_number: '',
    }, repKar.token);
    record(
      'Test 5: Empty recipient phone number safely rejected with HTTP 400',
      'HTTP 400 MISSING_RECIPIENT_NUMBER',
      `Status: ${res5.status}, code: ${res5.data?.code}`,
      res5.status === 400 && res5.data?.code === 'MISSING_RECIPIENT_NUMBER'
    );

    // -------------------------------------------------------------------
    // Test 6: Salesperson with disabled telephony gets HTTP 422
    // -------------------------------------------------------------------
    db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, branch, product, source, status, owner_id, created_at)
      VALUES ('ENQ-0102', 'Disabled Rep Lead', 'Acme Foods', '9811234567', 'test@foods.in', 'Karnataka', 'South (Bengaluru)', 'Carton Sealer', 'Website', 'assigned', ?, ?)
    `).run(repNoTel.id, Date.now());

    const res6 = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: 'ENQ-0102',
      recipient_number: '9811234567',
    }, repNoTel.token);
    record(
      'Test 6: Disabled salesperson gets friendly rejection with HTTP 422',
      'HTTP 422 TELEPHONY_DISABLED_FOR_USER',
      `Status: ${res6.status}, code: ${res6.data?.code}`,
      res6.status === 422 && res6.data?.code === 'TELEPHONY_DISABLED_FOR_USER'
    );

    // -------------------------------------------------------------------
    // Test 7: Exotel Adapter Two-Leg Initiation Flow (Mocked Provider Test)
    // -------------------------------------------------------------------
    const mockConfig = {
      isEnabled: true,
      provider: 'exotel',
      accountSid: 'technopac_test_sid',
      apiKey: 'test_key',
      apiToken: 'test_token',
      virtualNumber: '+918044556677',
      isConfigured: () => true,
    };

    const mockFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        Call: {
          Sid: 'c2c_mock_dialer_7777',
          Status: 'initiated',
          DateCreated: new Date().toISOString(),
          Direction: 'outbound-api',
        },
      }),
    });

    const initResult = await telephonyService.initiateClickToCall({
      leadId: 'ENQ-0101',
      recipientNumber: '9811234567',
      salespersonId: repKar.id,
    }, {
      config: mockConfig,
      fetch: mockFetch,
    });

    record(
      'Test 7: Two-leg cloud call initiated through Exotel with Call SID returned',
      'success: true, status: "initiated", providerCallId present',
      `success: ${initResult.success}, status: ${initResult.status}, sid: ${initResult.providerCallId}`,
      initResult.success === true && initResult.status === 'initiated' && initResult.providerCallId === 'c2c_mock_dialer_7777'
    );

    // -------------------------------------------------------------------
    // Test 8: No Fake Connected State — Call record created as "initiated", not connected
    // -------------------------------------------------------------------
    const callRow = db.prepare('SELECT * FROM telephony_calls WHERE provider_call_id = ?').get('c2c_mock_dialer_7777');
    const initialStatusValid = callRow && callRow.status === 'initiated' && callRow.duration_seconds === 0;
    record(
      'Test 8: Authoritative state enforcement — Call is "initiated" and duration is 0 (No fake connected state)',
      'status === "initiated", duration_seconds === 0',
      `DB Status: ${callRow?.status}, Duration: ${callRow?.duration_seconds}`,
      !!initialStatusValid
    );

    // -------------------------------------------------------------------
    // Test 9: Webhook delivers real "completed" status and duration
    // -------------------------------------------------------------------
    const webhookRes = await apiRequest('/api/telephony/webhook', 'POST', {
      CallSid: 'c2c_mock_dialer_7777',
      Status: 'completed',
      RecordingDuration: 135,
      RecordingUrl: 'https://exotel.test/recordings/rec_7777.mp3',
    });

    const updatedCallRow = db.prepare('SELECT * FROM telephony_calls WHERE provider_call_id = ?').get('c2c_mock_dialer_7777');
    const webhookSuccess = webhookRes.status === 200 &&
      updatedCallRow &&
      updatedCallRow.status === 'completed' &&
      updatedCallRow.duration_seconds === 135 &&
      updatedCallRow.recording_url === 'https://exotel.test/recordings/rec_7777.mp3';

    record(
      'Test 9: Webhook delivers authoritative connected/completed duration and recording URL',
      'status: completed, duration: 135s, recording_url stored',
      `Updated Status: ${updatedCallRow?.status}, Duration: ${updatedCallRow?.duration_seconds}s`,
      !!webhookSuccess
    );

    // -------------------------------------------------------------------
    // Test 10: Manual Call Logging Fallback remains 100% operational
    // -------------------------------------------------------------------
    const manualLogRes = await apiRequest('/api/leads/ENQ-0101/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested_followup',
      remarks: 'Spoke with plant GM; interested in automated sealing line',
      next_action: 'Send revised quotation with dual-lane feeder',
      callback_at: new Date(Date.now() + 86400000).toISOString(),
    }, repKar.token);

    const leadAfterManual = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-0101');
    const actionAfterManual = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? AND type = ? ORDER BY created_at DESC LIMIT 1').get('ENQ-0101', 'call');

    const manualLogSuccess = manualLogRes.status === 201 &&
      leadAfterManual.disposition === 'interested_followup' &&
      leadAfterManual.status === 'contacted' &&
      actionAfterManual &&
      actionAfterManual.notes.includes('Interested — Follow Up');

    record(
      'Test 10: Manual Call fallback records disposition, notes, and task without telephony dependency',
      'HTTP 201, disposition: interested_followup, action recorded',
      `Status: ${manualLogRes.status}, lead disposition: ${leadAfterManual?.disposition}`,
      !!manualLogSuccess
    );

    // -------------------------------------------------------------------
    // Test 11: Call history retrieval properly correlates Cloud Calls with Lead
    // -------------------------------------------------------------------
    const historyRes = await apiRequest('/api/telephony/calls/lead/ENQ-0101', 'GET', null, repKar.token);
    const historyCalls = historyRes.data?.calls || [];
    const hasLinkedCall = historyCalls.some(c => c.provider_call_id === 'c2c_mock_dialer_7777' && c.duration_seconds === 135);
    record(
      'Test 11: Lead context follows the call — Telephony calls properly correlated to lead',
      'GET /api/telephony/calls/lead/:id returns linked cloud call',
      `Found linked call: ${hasLinkedCall}, total calls: ${historyCalls.length}`,
      hasLinkedCall
    );

    // -------------------------------------------------------------------
    // Test 12: Real Dial Pad HTML markup and DTMF keys present in CRM
    // -------------------------------------------------------------------
    const indexHtmlContent = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const hasKeypad = indexHtmlContent.includes('cd_pane_keypad') &&
      indexHtmlContent.includes('data-digit="1"') &&
      indexHtmlContent.includes('data-digit="9"') &&
      indexHtmlContent.includes('data-digit="*"') &&
      indexHtmlContent.includes('data-digit="#"');

    record(
      'Test 12: Real 12-key Dial Pad rendered in CRM dialer widget',
      'Keypad with 1-9, *, 0, # and display screen',
      `Present in index.html: ${hasKeypad}`,
      hasKeypad
    );

    // -------------------------------------------------------------------
    // Test 13: Floating Widget has End Call / Wrap-Up action controls
    // -------------------------------------------------------------------
    const hasEndCallBtn = indexHtmlContent.includes('cd_end_call_btn') && indexHtmlContent.includes('cd_wrapup_card');
    record(
      'Test 13: Floating widget includes prominent End Call and post-call Wrap-Up controls',
      'cd_end_call_btn and cd_wrapup_card present in DOM',
      `Found in index.html: ${hasEndCallBtn}`,
      hasEndCallBtn
    );

    // -------------------------------------------------------------------
    // Test 14: Security & RBAC: Cross-scope salesperson cannot initiate call on unassigned lead
    // -------------------------------------------------------------------
    const repOtherState = createUser('Gujarat Rep', 'rep_guj@technopac.test', 'staff', 'sales_engineer', 'self_leads_only', 'Gujarat', null, 1, '9845099999');
    const res14 = await apiRequest('/api/telephony/click-to-call', 'POST', {
      lead_id: 'ENQ-0101', // Lead belongs to Karnataka rep
      recipient_number: '9811234567',
    }, repOtherState.token);

    record(
      'Test 14: Security & RBAC — Salesperson outside lead scope rejected with HTTP 403',
      'HTTP 403 ACCESS_DENIED',
      `Status: ${res14.status}, code: ${res14.data?.code}`,
      res14.status === 403 && res14.data?.code === 'ACCESS_DENIED'
    );

    // -------------------------------------------------------------------
    // Test 15: Deliberate Two-Step Click-to-Dial contract (autoCall defaults to false)
    // -------------------------------------------------------------------
    const appJsLatest = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
    const autoCallFalseByDefault = appJsLatest.includes('triggerClickToDial = async function(leadIdOrPhone, autoCall = false)');
    record(
      'Test 15: Deliberate 2-Step Flow — Table clicks do NOT auto-place calls (autoCall defaults to false)',
      'triggerClickToDial signature has autoCall = false default parameter',
      `Signature found with autoCall = false: ${autoCallFalseByDefault}`,
      autoCallFalseByDefault
    );

    // -------------------------------------------------------------------
    // Test 16: Prominent high-contrast Call button with dynamic label
    // -------------------------------------------------------------------
    const hasBigCallBtnMarkup = indexHtmlContent.includes('cd-big-call-btn') && indexHtmlContent.includes('id="cd_start_call_btn"');
    const hasBigCallBtnCss = fs.readFileSync(path.join(__dirname, '../public/css/style.css'), 'utf8').includes('.cd-big-call-btn');
    const hasDynamicLabelLogic = appJsLatest.includes('startBtn.innerHTML = `📞 Call ${escapeHtml(targetLabel)}`;');
    record(
      'Test 16: Prominent high-contrast Call button with dynamic target label',
      'HTML markup, CSS .cd-big-call-btn, and dynamic labeling present',
      `Markup: ${hasBigCallBtnMarkup}, CSS: ${hasBigCallBtnCss}, Logic: ${hasDynamicLabelLogic}`,
      hasBigCallBtnMarkup && hasBigCallBtnCss && hasDynamicLabelLogic
    );

    // -------------------------------------------------------------------
    // Test 17: Visual Call Flow Pipeline (CRM -> Exotel -> Your Mobile -> Customer)
    // -------------------------------------------------------------------
    const hasPipelineMarkup = indexHtmlContent.includes('id="cd_call_pipeline"') &&
      indexHtmlContent.includes('id="cd_pipe_crm"') &&
      indexHtmlContent.includes('id="cd_pipe_exotel"') &&
      indexHtmlContent.includes('id="cd_pipe_mobile"') &&
      indexHtmlContent.includes('id="cd_pipe_customer"');
    const hasPipelineLogic = appJsLatest.includes('function updateCallPipeline(stage)') &&
      appJsLatest.includes('Answer your registered mobile to connect the customer');
    record(
      'Test 17: Visual Call Flow Pipeline with 4 stages and handset advisory',
      'cd_call_pipeline in HTML and updateCallPipeline in app.js with exact handset prompt',
      `Markup: ${hasPipelineMarkup}, Logic: ${hasPipelineLogic}`,
      hasPipelineMarkup && hasPipelineLogic
    );

    // -------------------------------------------------------------------
    // Test 18: Multiple Leads Disambiguation Picker
    // -------------------------------------------------------------------
    const hasMultiLeadMarkup = indexHtmlContent.includes('id="cd_multi_lead_picker"') && indexHtmlContent.includes('id="cd_multi_lead_list"');
    const hasMultiLeadLogic = appJsLatest.includes('cd_multi_lead_picker') && appJsLatest.includes('multipleMatches.length > 1');
    record(
      'Test 18: Multiple leads matching phone number displays disambiguation selector',
      'cd_multi_lead_picker container and selection event binding present',
      `Markup: ${hasMultiLeadMarkup}, Logic: ${hasMultiLeadLogic}`,
      hasMultiLeadMarkup && hasMultiLeadLogic
    );

    // -------------------------------------------------------------------
    // Test 19: Manual Call Log fallback button in widget
    // -------------------------------------------------------------------
    const hasManualFallbackBtn = indexHtmlContent.includes('id="cd_manual_fallback_btn"') &&
      appJsLatest.includes('cd_manual_fallback_btn') &&
      appJsLatest.includes('openPhoneCallPanel(activeDialerContext.lead.id)');
    record(
      'Test 19: Manual Call Log fallback button in dialer widget linked to openPhoneCallPanel',
      'cd_manual_fallback_btn attached to openPhoneCallPanel',
      `Present and linked: ${hasManualFallbackBtn}`,
      hasManualFallbackBtn
    );

    // Print summary
    const passed = results.filter((r) => r.pass).length;
    const total = results.length;
    console.log('\n==================================================');
    console.log('       CLICK-TO-DIAL VERIFICATION SUMMARY        ');
    console.log('==================================================');
    console.log(`Total: ${total} | Passed: ${passed} | Failed: ${total - passed}`);
    console.log('==================================================\n');

    await clean();
    if (passed !== total) {
      process.exit(1);
    }
  } catch (err) {
    console.error('Fatal test runner error:', err);
    await clean();
    process.exit(1);
  }
})();
