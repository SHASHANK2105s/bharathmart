/**
 * test/client-reminders-verification.js
 *
 * Comprehensive Test Suite for Automated Client Reminders & Response Tracking:
 * 1. Default settings (Master switch OFF, Dry-run ON, Quiet hours 21:00-09:00, 7 ladders).
 * 2. Master switch OFF sends nothing.
 * 3. Dry-run mode evaluates and previews candidates without external calls.
 * 4. Quiet hours correctly blocks off-hours messaging.
 * 5. Tokenized quotation links: opening /q/:token sets status to 'viewed' & message to 'read'.
 * 6. Customer online Accept/Decline sets quotation to accepted/rejected.
 * 7. Meta delivery & read status webhooks advance message status to 'delivered' and 'read'.
 * 8. Stop-on-response: Customer replies halt future reminder ladder steps.
 * 9. Idempotency: No double send for the same ladder step.
 * 10. STOP / opt-out handling: DND respected, ladder halts immediately.
 * 11. Per-lead pause capability: Sales reps can pause/resume reminders per lead.
 * 12. Message log endpoints: GET /api/reminders/messages and GET /api/reminders/summary.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

const runId = `CLIENT_REMINDERS_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'client-reminders', isolate: true });
const dbPath = process.env.TEST_DB_PATH;
process.env.DB_FILE = dbPath;
process.env.JWT_SECRET = 'test-verification-jwt-secret-technopac-reminders';
process.env.WA_VERIFY_TOKEN = 'technopac-wa-verify-token';
process.env.NODE_ENV = 'test';

const db = require('../db');
const {
  getRemindersConfig,
  setRemindersConfig,
  isQuietHours,
  ensureQuotationToken,
  logOutboundMessage,
  updateMessageDeliveryStatus,
  recordCustomerResponse,
  setCustomerOptOut,
  buildReminderMessage,
  runCustomerRemindersSweep,
} = require('../services/client-reminders');

let child;
let baseUrl;
let port;
const results = [];

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - Expected: ${expected} | Actual: ${actual}`);
}

function token(user) {
  return jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user, headersOverride = {}) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = { ...headersOverride };
    if (body != null && !(body instanceof Buffer)) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    } else if (body instanceof Buffer) {
      payload = body;
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;

    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = [];
      res.on('data', (chunk) => { data.push(chunk); });
      res.on('end', () => {
        const raw = Buffer.concat(data).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function seedUsers() {
  const now = Date.now();
  const superAdmin = {
    id: 1,
    name: 'Super Admin',
    email: 'admin@technopac.in',
    role: 'admin',
    tier: 'super_admin',
    state: 'Gujarat',
    branch: 'Ahmedabad HQ',
    access_scope: 'all_india',
  };
  const rep = {
    id: 2,
    name: 'Rajesh Sharma',
    email: 'rajesh@technopac.in',
    role: 'staff',
    tier: 'sales_engineer',
    state: 'Maharashtra',
    branch: 'Mumbai Branch',
    access_scope: 'self_leads_only',
  };

  db.prepare(`
    INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, 'hash', ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(superAdmin.id, superAdmin.name, superAdmin.email, superAdmin.role, superAdmin.tier, superAdmin.access_scope, superAdmin.state, superAdmin.branch, now);

  db.prepare(`
    INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, 'hash', ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(rep.id, rep.name, rep.email, rep.role, rep.tier, rep.access_scope, rep.state, rep.branch, now);

  return { superAdmin, rep };
}

async function run() {
  console.log('=== STARTING CLIENT REMINDERS & RESPONSE TRACKING VERIFICATION ===\n');

  const { superAdmin, rep } = seedUsers();

  // Find a free port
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
  tb.giveChangeReasons(baseUrl); // decision F: the administrator writes a reason for settings changes

  child = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      TEST_DB_PATH: dbPath,
      DB_FILE: dbPath,
      JWT_SECRET: process.env.JWT_SECRET,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server start timed out')), 90000);
    child.stdout.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      console.error('[SERVER STDERR]', buf.toString());
    });
  });

  try {
    // --------------------------------------------------------------------------
    // Test 1: Configuration Defaults & Settings API
    // --------------------------------------------------------------------------
    console.log('--- 1. Configuration & Settings API ---');
    const getSettingsRes = await request('GET', '/api/settings/reminders', null, superAdmin);
    test('GET /api/settings/reminders returns 200', getSettingsRes.status === 200, 200, getSettingsRes.status);
    test('Master switch default is OFF', getSettingsRes.body.enabled === false, false, getSettingsRes.body.enabled);
    test('Dry-run default is ON', getSettingsRes.body.dry_run === true, true, getSettingsRes.body.dry_run);
    test('Quiet hours default is ON (21:00-09:00)', getSettingsRes.body.quiet_hours.enabled === true && getSettingsRes.body.quiet_hours.start === '21:00' && getSettingsRes.body.quiet_hours.end === '09:00', true, true);
    test('Ladders include all 7 reminder types',
      !!(getSettingsRes.body.ladders.new_quotation &&
         getSettingsRes.body.ladders.follow_up &&
         getSettingsRes.body.ladders.quotation_expiry &&
         getSettingsRes.body.ladders.amc_renewal &&
         getSettingsRes.body.ladders.service_due &&
         getSettingsRes.body.ladders.installation_due &&
         getSettingsRes.body.ladders.pending_payment),
      true, true
    );

    // Update settings via PATCH
    const patchSettingsRes = await request('PATCH', '/api/settings/reminders', {
      max_attempts: 4,
    }, superAdmin);
    test('PATCH /api/settings/reminders updates max_attempts', patchSettingsRes.status === 200 && patchSettingsRes.body.max_attempts === 4, 4, patchSettingsRes.body?.max_attempts);

    // --------------------------------------------------------------------------
    // Test 2: Master Switch OFF Sends Nothing
    // --------------------------------------------------------------------------
    console.log('\n--- 2. Master Switch OFF Protection ---');
    // Ensure enabled = false in config
    setRemindersConfig({ enabled: false, dry_run: false });

    // Seed a lead and a quotation that would otherwise be due for a reminder
    const now = Date.now();
    const twoDaysAgo = now - 2 * 86400000;
    db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, status, owner_id, assigned_at, created_at)
      VALUES ('ENQ-REM-001', 'Test Customer 1', 'Acme Foods', '+919876543210', 'acme@example.com', 'Maharashtra', 'quoted', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    db.prepare(`
      INSERT INTO quotations (id, lead_id, item, amount, status, sent_via, created_by, created_at, updated_at)
      VALUES ('Q-REM-001', 'ENQ-REM-001', 'VFFS Machine', 1250000, 'sent', 'WhatsApp', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    // Run sweep with enabled: false
    const sweepResOff = await runCustomerRemindersSweep({ force: false, dryRun: false });
    test('Sweep with master switch OFF returns sent_count = 0', sweepResOff.sent_count === 0, 0, sweepResOff.sent_count);
    test('Sweep status reports disabled', sweepResOff.status === 'disabled', 'disabled', sweepResOff.status);

    const msgsOff = db.prepare('SELECT COUNT(*) as count FROM outbound_messages WHERE lead_id = ?').get('ENQ-REM-001');
    test('No outbound messages written to DB when master switch OFF', msgsOff.count === 0, 0, msgsOff.count);

    // --------------------------------------------------------------------------
    // Test 3: Dry-Run Mode (Simulation)
    // --------------------------------------------------------------------------
    console.log('\n--- 3. Dry-Run Simulation Mode ---');
    setRemindersConfig({ enabled: true, dry_run: true });

    const sweepResDry = await runCustomerRemindersSweep({ force: true, dryRun: true });
    test('Dry run sweep completes with status completed', sweepResDry.status === 'completed', 'completed', sweepResDry.status);
    test('Dry run mode is reported true', sweepResDry.is_dry_run === true, true, sweepResDry.is_dry_run);
    test('Dry run evaluated candidates >= 1', sweepResDry.evaluated_count >= 1, true, sweepResDry.evaluated_count >= 1);
    
    const candidateItem = sweepResDry.items.find(i => i.lead_id === 'ENQ-REM-001');
    test('Candidate item found in dry-run items', !!candidateItem, true, !!candidateItem);
    test('Candidate action is simulated_dry_run', candidateItem?.action === 'simulated_dry_run', 'simulated_dry_run', candidateItem?.action);
    test('Candidate delivery_mode is dry_run', candidateItem?.delivery_mode === 'dry_run', 'dry_run', candidateItem?.delivery_mode);

    // Verify DB remains clean of actual sent messages
    const msgsDry = db.prepare("SELECT COUNT(*) as count FROM outbound_messages WHERE lead_id = ? AND delivery_mode != 'dry_run'").get('ENQ-REM-001');
    test('No real outbound messages dispatched in dry-run mode', msgsDry.count === 0, 0, msgsDry.count);

    // --------------------------------------------------------------------------
    // Test 4: Quiet Hours Enforcement
    // --------------------------------------------------------------------------
    console.log('\n--- 4. Quiet Hours Logic ---');
    const qhConfig = { quiet_hours: { enabled: true, start: '21:00', end: '09:00' } };
    
    const lateNightDate = new Date('2026-09-28T23:30:00');
    const earlyMorningDate = new Date('2026-09-28T04:15:00');
    const middayDate = new Date('2026-09-28T14:30:00');

    test('23:30 is quiet hours', isQuietHours(qhConfig, lateNightDate) === true, true, isQuietHours(qhConfig, lateNightDate));
    test('04:15 is quiet hours', isQuietHours(qhConfig, earlyMorningDate) === true, true, isQuietHours(qhConfig, earlyMorningDate));
    test('14:30 is business hours (not quiet hours)', isQuietHours(qhConfig, middayDate) === false, false, isQuietHours(qhConfig, middayDate));

    // --------------------------------------------------------------------------
    // Test 5: Tokenized Quote Link & Portal Read-Receipt Tracking
    // --------------------------------------------------------------------------
    console.log('\n--- 5. Tokenized Quotation Portal & Read Receipts ---');
    const token = ensureQuotationToken('Q-REM-001');
    test('ensureQuotationToken generates a 32-char hex token', typeof token === 'string' && token.length === 32, true, token.length);

    // Pre-seed an outbound message for this quotation
    const msgId = logOutboundMessage({
      channel: 'WhatsApp',
      recipient: '+919876543210',
      template: 'new_quotation',
      subject: 'Quotation Q-REM-001',
      body: 'Review your proposal: /q/' + token,
      entity_type: 'quotation',
      entity_id: 'Q-REM-001',
      lead_id: 'ENQ-REM-001',
      status: 'sent',
      delivery_mode: 'log',
      token,
    });
    test('logOutboundMessage inserts message with MSG- id', typeof msgId === 'string' && msgId.startsWith('MSG-'), true, msgId);

    // Fetch quotation portal via public GET /q/:token (unauthenticated)
    const portalRes = await request('GET', `/q/${token}`);
    test('Public /q/:token returns 200 without login', portalRes.status === 200, 200, portalRes.status);
    test('Proposal HTML contains company name Acme Foods', portalRes.raw.includes('Acme Foods'), true, true);
    test('Proposal HTML contains item name VFFS Machine', portalRes.raw.includes('VFFS Machine'), true, true);

    // Verify DB updates from viewing the proposal:
    // 1. Quotation status advanced to 'viewed' and viewed_at stamped
    const updatedQ = db.prepare('SELECT status, viewed_at, view_count FROM quotations WHERE id = ?').get('Q-REM-001');
    test('Quotation status advanced to viewed', updatedQ.status === 'viewed', 'viewed', updatedQ.status);
    test('Quotation viewed_at is stamped', Number.isFinite(updatedQ.viewed_at), true, !!updatedQ.viewed_at);
    test('Quotation view_count is incremented to 1', updatedQ.view_count >= 1, true, updatedQ.view_count);

    // 2. Outbound message updated to 'read'
    const updatedMsg = db.prepare('SELECT status, read_at FROM outbound_messages WHERE id = ?').get(msgId);
    test('Outbound message status advanced to read', updatedMsg.status === 'read', 'read', updatedMsg.status);
    test('Outbound message read_at is stamped', Number.isFinite(updatedMsg.read_at), true, !!updatedMsg.read_at);

    // 3. Lead activity event 'quotation_viewed' recorded
    const actEvent = db.prepare("SELECT * FROM lead_activity_events WHERE lead_id = ? AND event_type = 'quotation_viewed'").get('ENQ-REM-001');
    test("Lead activity timeline contains quotation_viewed event", !!actEvent, true, !!actEvent);

    // --------------------------------------------------------------------------
    // Test 6: Online Customer Accept / Decline
    // --------------------------------------------------------------------------
    console.log('\n--- 6. Online Customer Accept / Decline ---');
    const acceptRes = await request('POST', `/q/${token}/action`, { action: 'accept' });
    test('Customer Accept returns 200 with status accepted', acceptRes.status === 200 && acceptRes.body.status === 'accepted', 'accepted', acceptRes.body?.status);

    const acceptedQ = db.prepare('SELECT status, customer_response FROM quotations WHERE id = ?').get('Q-REM-001');
    test('Quotation in DB is updated to status accepted', acceptedQ.status === 'accepted', 'accepted', acceptedQ.status);
    test('Quotation customer_response is Accepted', acceptedQ.customer_response === 'Accepted', 'Accepted', acceptedQ.customer_response);

    // --------------------------------------------------------------------------
    // Test 7: Meta WhatsApp Delivery & Read Status Webhooks
    // --------------------------------------------------------------------------
    console.log('\n--- 7. Meta WhatsApp Status Webhook ---');
    const extMsgId = 'wamid.HBgLM...TEST_STATUS_001';
    const waMsgId = logOutboundMessage({
      channel: 'WhatsApp',
      recipient: '+919999988888',
      template: 'follow_up',
      subject: 'Follow-up',
      body: 'Checking in',
      entity_type: 'lead',
      entity_id: 'ENQ-REM-001',
      lead_id: 'ENQ-REM-001',
      status: 'sent',
      external_id: extMsgId,
    });

    // 1. Delivery webhook
    const deliveryWebhookRes = await request('POST', '/api/webhook/whatsapp', {
      id: extMsgId,
      status: 'delivered',
      recipient: '+919999988888',
    });
    test('POST /api/webhook/whatsapp processes delivery status', deliveryWebhookRes.status === 200, 200, deliveryWebhookRes.status);
    
    const deliveredMsg = db.prepare('SELECT status, delivered_at FROM outbound_messages WHERE id = ?').get(waMsgId);
    test('Outbound message status updated to delivered', deliveredMsg.status === 'delivered', 'delivered', deliveredMsg.status);
    test('Delivered timestamp is stamped', Number.isFinite(deliveredMsg.delivered_at), true, !!deliveredMsg.delivered_at);

    // 2. Read webhook
    const readWebhookRes = await request('POST', '/api/webhook/whatsapp', {
      id: extMsgId,
      status: 'read',
      recipient: '+919999988888',
    });
    test('POST /api/webhook/whatsapp processes read status', readWebhookRes.status === 200, 200, readWebhookRes.status);
    
    const readMsg = db.prepare('SELECT status, read_at FROM outbound_messages WHERE id = ?').get(waMsgId);
    test('Outbound message status updated to read', readMsg.status === 'read', 'read', readMsg.status);

    // --------------------------------------------------------------------------
    // Test 8: Stop-on-Response & Ladder Halting
    // --------------------------------------------------------------------------
    console.log('\n--- 8. Stop-on-Response & Halting ---');
    // Seed new lead ENQ-REM-002
    db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, status, owner_id, assigned_at, created_at)
      VALUES ('ENQ-REM-002', 'Responder Customer', 'Delta Pack', '+919123456789', 'delta@example.com', 'Gujarat', 'contacted', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    // Before customer responds: last_customer_response_at is NULL
    const leadBefore = db.prepare('SELECT last_customer_response_at FROM leads WHERE id = ?').get('ENQ-REM-002');
    test('lead.last_customer_response_at initially null', leadBefore.last_customer_response_at === null, null, leadBefore.last_customer_response_at);

    // Customer sends an inbound WhatsApp message
    const inboundWaRes = await request('POST', '/api/webhook/whatsapp', {
      from: '+919123456789',
      text: 'Hello, please send technical catalog and drawings',
      id: 'wamid.INBOUND.001',
    });
    test('Customer reply webhook returns 200', inboundWaRes.status === 200, 200, inboundWaRes.status);

    const leadAfter = db.prepare('SELECT last_customer_response_at FROM leads WHERE id = ?').get('ENQ-REM-002');
    test('lead.last_customer_response_at is stamped upon customer response', Number.isFinite(leadAfter.last_customer_response_at), true, !!leadAfter.last_customer_response_at);

    // When running sweep, candidate generator skips lead because customer responded after assignment
    setRemindersConfig({ enabled: true, dry_run: true });
    const sweepResponderRes = await runCustomerRemindersSweep({ force: true, dryRun: true });
    const responderCandidate = sweepResponderRes.items.find(i => i.lead_id === 'ENQ-REM-002');
    test('Sweep skips lead ENQ-REM-002 because customer already responded', !responderCandidate, true, !responderCandidate);

    // --------------------------------------------------------------------------
    // Test 9: No Double Send (Idempotent Ladders)
    // --------------------------------------------------------------------------
    console.log('\n--- 9. Idempotency & No Double Send ---');
    // Seed lead ENQ-REM-003 and quotation Q-REM-003
    db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, status, owner_id, assigned_at, created_at)
      VALUES ('ENQ-REM-003', 'Non-Responder', 'Zeta Packaging', '+919555544444', 'zeta@example.com', 'Gujarat', 'quoted', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    db.prepare(`
      INSERT INTO quotations (id, lead_id, item, amount, status, sent_via, created_by, created_at, updated_at)
      VALUES ('Q-REM-003', 'ENQ-REM-003', 'Wrapping Machine', 800000, 'sent', 'WhatsApp', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    // Enable live delivery mode (notify fallback: log mode)
    setRemindersConfig({ enabled: true, dry_run: false });

    // Run sweep 1: Should send step 1
    const sweepLive1 = await runCustomerRemindersSweep({ force: true, dryRun: false });
    const sentStep1 = sweepLive1.items.find(i => i.entity_id === 'Q-REM-003');
    test('First sweep generates step 1 reminder for Q-REM-003', !!sentStep1 && sentStep1.step_number === 1, true, sentStep1?.step_number);

    // Run sweep 2 immediately: Should NOT double-send step 1
    const sweepLive2 = await runCustomerRemindersSweep({ force: true, dryRun: false });
    const sentStep1Again = sweepLive2.items.find(i => i.entity_id === 'Q-REM-003');
    test('Immediate second sweep does NOT double-send step 1 (Idempotent)', !sentStep1Again, true, !sentStep1Again);

    const countStep1 = db.prepare("SELECT COUNT(*) as count FROM outbound_messages WHERE entity_id = 'Q-REM-003' AND step_number = 1").get();
    test('Exactly one DB record exists for step 1', countStep1.count === 1, 1, countStep1.count);

    // --------------------------------------------------------------------------
    // Test 10: STOP / Opt-Out Handling
    // --------------------------------------------------------------------------
    console.log('\n--- 10. STOP / Opt-Out Handling ---');
    // Customer sends STOP message via WhatsApp
    const stopWebhookRes = await request('POST', '/api/webhook/whatsapp', {
      from: '+919555544444',
      text: 'STOP, please unsubscribe me',
      id: 'wamid.INBOUND.STOP01',
    });
    test('STOP webhook processed with 200', stopWebhookRes.status === 200, 200, stopWebhookRes.status);

    const optedOutLead = db.prepare('SELECT opted_out, opted_out_at FROM leads WHERE id = ?').get('ENQ-REM-003');
    test('lead.opted_out set to 1', optedOutLead.opted_out === 1, 1, optedOutLead.opted_out);
    test('lead.opted_out_at is stamped', Number.isFinite(optedOutLead.opted_out_at), true, !!optedOutLead.opted_out_at);

    // Sweep must never evaluate opted-out lead
    const sweepOptOutRes = await runCustomerRemindersSweep({ force: true, dryRun: false });
    const optOutCandidate = sweepOptOutRes.items.find(i => i.lead_id === 'ENQ-REM-003');
    test('Sweep skips opted-out customer completely', !optOutCandidate, true, !optOutCandidate);

    // --------------------------------------------------------------------------
    // Test 11: Sales Rep Per-Lead Pause
    // --------------------------------------------------------------------------
    console.log('\n--- 11. Per-Lead Pause Capability ---');
    // Seed lead ENQ-REM-004
    db.prepare(`
      INSERT INTO leads (id, name, company, phone, email, state, status, owner_id, assigned_at, created_at)
      VALUES ('ENQ-REM-004', 'Paused Lead', 'Alpha Tech', '+919777766666', 'alpha@example.com', 'Maharashtra', 'quoted', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    db.prepare(`
      INSERT INTO quotations (id, lead_id, item, amount, status, sent_via, created_by, created_at, updated_at)
      VALUES ('Q-REM-004', 'ENQ-REM-004', 'Cartoner Machine', 650000, 'sent', 'WhatsApp', 2, ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    // Rep pauses reminders
    const pauseRes = await request('PATCH', '/api/leads/ENQ-REM-004/reminders-pause', { paused: true }, rep);
    test('PATCH /api/leads/:id/reminders-pause returns 200', pauseRes.status === 200, 200, pauseRes.status);
    test('Response reports reminders_paused = true', pauseRes.body.reminders_paused === true, true, pauseRes.body.reminders_paused);

    const leadPaused = db.prepare('SELECT reminders_paused FROM leads WHERE id = ?').get('ENQ-REM-004');
    test('DB shows reminders_paused = 1', leadPaused.reminders_paused === 1, 1, leadPaused.reminders_paused);

    // Sweep skips paused lead
    const sweepPausedRes = await runCustomerRemindersSweep({ force: true, dryRun: false });
    const pausedCandidate = sweepPausedRes.items.find(i => i.lead_id === 'ENQ-REM-004');
    test('Sweep skips paused lead', !pausedCandidate, true, !pausedCandidate);

    // Rep resumes reminders
    const resumeRes = await request('PATCH', '/api/leads/ENQ-REM-004/reminders-pause', { paused: false }, rep);
    test('PATCH /api/leads/:id/reminders-pause resumes reminders', resumeRes.status === 200 && resumeRes.body.reminders_paused === false, false, resumeRes.body.reminders_paused);

    // --------------------------------------------------------------------------
    // Test 12: Reminders Log Endpoints & Summary Stats
    // --------------------------------------------------------------------------
    console.log('\n--- 12. Message Log & Summary Stats Endpoints ---');
    const msgsListRes = await request('GET', '/api/reminders/messages?lead_id=ENQ-REM-001', null, superAdmin);
    test('GET /api/reminders/messages returns 200 array', msgsListRes.status === 200 && Array.isArray(msgsListRes.body), true, Array.isArray(msgsListRes.body));
    test('Messages array has entries for ENQ-REM-001', msgsListRes.body.length >= 1, true, msgsListRes.body.length);

    const summaryRes = await request('GET', '/api/reminders/summary', null, superAdmin);
    test('GET /api/reminders/summary returns 200 object', summaryRes.status === 200, 200, summaryRes.status);
    test('Summary contains total count', Number.isInteger(summaryRes.body.total), true, summaryRes.body.total);
    test('Summary contains sent/read/replied counts', summaryRes.body.sent >= 0 && summaryRes.body.read >= 0, true, true);

  } finally {
    if (child) {
      child.kill('SIGTERM');
    }
    // Cleanup temporary DB
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    } catch (_) {}
  }

  // Final Summary
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  console.log(`\n==================================================`);
  console.log(`CLIENT REMINDERS VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${results.length})`);
  console.log(`==================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('[TEST FATAL ERROR]', err);
  if (child) child.kill('SIGTERM');
  process.exit(1);
});
