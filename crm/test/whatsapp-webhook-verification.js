/**
 * Technopac CRM — Priority 4 Inbound WhatsApp Interactive Webhook Verification Suite
 * Verifies:
 * 1. Meta Webhook Verification Handshake (GET /api/webhook/whatsapp)
 * 2. Interactive Quotation Acceptance via WhatsApp (POST)
 * 3. Interactive Quotation Rejection via WhatsApp (POST)
 * 4. Service Complaint Status Inquiry (SC-xxxx ticket lookups)
 * 5. 5-Star Customer Feedback Submission & Staff Reward Points
 * 6. General Customer Inquiry Fallback & Lead Activity Logging
 * 7. Message Idempotency & WAMID Deduplication
 * 8. Safe Handling of Unrecognized Numbers
 * 9. Inbound WhatsApp Audit History Endpoint
 */

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'whatsapp-webhook', isolate: true });
const db = require('../db');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');

let testLeads = [];
let testQuotations = [];
let testComplaints = [];
let testFeedbacks = [];
let testMessageIds = [];

let passedCount = 0;
let failedCount = 0;

function check(name, condition, extraInfo = '') {
  if (condition) {
    passedCount++;
    console.log(`  PASS: ${name} ${extraInfo ? '(' + extraInfo + ')' : ''}`);
  } else {
    failedCount++;
    console.error(`  FAIL: ${name} ${extraInfo ? '(' + extraInfo + ')' : ''}`);
    throw new Error(`Assertion failed: ${name}`);
  }
}

// Repair-before-run sweep.
//
// This suite runs against the DEVELOPMENT database (it sets no TEST_DB_PATH), so anything
// it fails to delete is real dev data that outlives the run. Two ways that used to happen:
//
//   1. check() THROWS on the first failure, so a failed assertion skipped the entire
//      straight-line cleanup block below and left rows behind.
//   2. A hard process crash (observed as a 0xC0000409 native abort at teardown) does not
//      unwind the stack at all, so NOT try/finally can save it.
//
// Case 2 is why the repair is done HERE, on the way IN, rather than relying on the run's
// own cleanup: every run first deletes the previous run's artifacts, so a crashed run heals
// itself on the next attempt instead of permanently poisoning suites that assert on dev-DB
// state (e.g. export-and-documents' dev lead count).
//
// Targets are this suite's fixed test identifiers, so nothing real is touched.
function sweepOrphansFromPreviousRun() {
  const leadIds = ['ENQ-WA-001'];
  const quoteIds = ['QT-WA-001', 'QT-WA-002'];
  const complaintIds = ['SC-WA-001'];
  const feedbackIds = [999901];

  // The unknown-number lead is matched on the CHANNEL, not the raw phone: ingestLeadRecord
  // normalises "918888777766" to "8888777766" before storing it.
  const unknownLeads = db.prepare(
    "SELECT id FROM leads WHERE phone IN ('918888777766','8888777766')"
  ).all().map((r) => r.id);
  const allLeadIds = [...new Set([...leadIds, ...unknownLeads])];

  const inClause = (arr) => arr.map(() => '?').join(',');
  for (const lId of allLeadIds) {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(lId);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(lId);
    db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(lId);
  }
  if (allLeadIds.length) {
    db.prepare(`DELETE FROM quotations WHERE lead_id IN (${inClause(allLeadIds)})`).run(...allLeadIds);
    db.prepare(`DELETE FROM leads WHERE id IN (${inClause(allLeadIds)})`).run(...allLeadIds);
  }
  if (quoteIds.length) {
    db.prepare(`DELETE FROM quotations WHERE id IN (${inClause(quoteIds)})`).run(...quoteIds);
  }
  if (complaintIds.length) {
    db.prepare(`DELETE FROM service_complaints WHERE id IN (${inClause(complaintIds)})`).run(...complaintIds);
  }
  if (feedbackIds.length) {
    db.prepare(`DELETE FROM feedback_requests WHERE id IN (${inClause(feedbackIds)})`).run(...feedbackIds);
  }
  db.prepare("DELETE FROM whatsapp_inbound_messages WHERE id LIKE 'wamid.TEST%'").run();
  db.prepare("DELETE FROM whatsapp_inbound_messages WHERE phone IN ('918888777766','8888777766')").run();
  db.prepare("DELETE FROM reward_points WHERE reason LIKE '%WhatsApp%' OR (entity_type = 'feedback_request' AND entity_id = ?)").run(String(feedbackIds[0]));
}

async function runSuite() {
  console.log('\n====================================================================');
  console.log('  TECHNOPAC CRM — PRIORITY 4 WHATSAPP WEBHOOK VERIFICATION SUITE    ');
  console.log('====================================================================\n');

  // Repair any debris a previous crashed/failed run left in the dev database, BEFORE the
  // first check() that could throw. See sweepOrphansFromPreviousRun for why.
  try {
    sweepOrphansFromPreviousRun();
    console.log('[Phase 0] Swept any orphaned test rows from a previous run of this suite');
  } catch (err) {
    console.error('[Phase 0] WARNING: orphan sweep failed —', err.message);
  }

  // Boot ephemeral HTTP server
  console.log('[Phase 1] Booting Ephemeral HTTP Server with WhatsApp Webhook');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api/auth', require('../routes/auth'));
  // Mount unauthenticated webhook before requireAuth
  app.use('/api/webhook/whatsapp', require('../routes/whatsapp-webhook'));
  app.use('/api', requireAuth, requirePasswordChanged);

  const PORT = 4095;
  const server = http.createServer(app);
  await new Promise((res) => server.listen(PORT, res));
  const baseUrl = `http://127.0.0.1:${PORT}`;
  console.log(`  Test server listening on ${baseUrl}`);

  // Declared up here rather than with the rest of the fixture because the cleanup/finally
  // block and the residue report below both reference them, and a const declared inside the
  // try body would be out of scope in both places.
  const leadId = 'ENQ-WA-001';
  const quoteId = 'QT-WA-001';
  const complaintId = 'SC-WA-001';
  const feedbackId = 999901;

  // Everything from here to the cleanup is wrapped in try/finally: check() THROWS on the first
  // failure, so without this a failed assertion skipped the entire cleanup below and left
  // rows in the development database. (This cannot rescue a hard native abort — that is what
  // the repair-on-entry sweep above is for.)
  try {

  // Test 1: Verification Handshake
  console.log('\n[Phase 2] Meta Webhook Verification Handshake (GET /api/webhook/whatsapp)');
  const challengeVal = 'test_challenge_code_987654';
  const verifyUrl = `${baseUrl}/api/webhook/whatsapp?hub.mode=subscribe&hub.challenge=${challengeVal}&hub.verify_token=technopac-wa-verify-token`;
  const verifyRes = await fetch(verifyUrl);
  check('Handshake returns 200 OK', verifyRes.status === 200);
  const verifyBody = await verifyRes.text();
  check('Handshake returns challenge payload', verifyBody === challengeVal);

  // Handshake failure on wrong token
  const badVerifyUrl = `${baseUrl}/api/webhook/whatsapp?hub.mode=subscribe&hub.challenge=${challengeVal}&hub.verify_token=wrong_token`;
  const badVerifyRes = await fetch(badVerifyUrl);
  check('Handshake with wrong token rejected with 403 Forbidden', badVerifyRes.status === 403);

  // Seed customer test data
  console.log('\n[Phase 3] Seeding Test Customer & Workflow Records');
  const testPhone = '9845099887';
  const fullPhone = '919845099887';

  // Clean previous
  db.prepare('DELETE FROM whatsapp_inbound_messages WHERE phone IN (?, ?)').run(fullPhone, testPhone);
  db.prepare('DELETE FROM feedback_requests WHERE lead_id = ? OR id = ?').run(leadId, feedbackId);
  db.prepare('DELETE FROM service_complaints WHERE lead_id = ? OR id = ?').run(leadId, complaintId);
  db.prepare('DELETE FROM quotations WHERE lead_id = ? OR id = ?').run(leadId, quoteId);
  db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(leadId);
  db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(leadId);
  db.prepare('DELETE FROM leads WHERE id = ?').run(leadId);

  // Create Lead
  db.prepare(`
    INSERT INTO leads (id, name, company, phone, state, branch, owner_id, status, created_at)
    VALUES (?, 'Kavitha Packaging Works', 'Kavitha Packaging Works', ?, 'Karnataka', 'Karnataka', 2, 'quoted', ?)
  `).run(leadId, testPhone, Date.now() - 100000);
  testLeads.push(leadId);

  // Create Quotation in sent status
  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, created_at)
    VALUES (?, ?, 'Automatic Nitrogen Flushing Pouch Machine', '850000', 'sent', ?)
  `).run(quoteId, leadId, Date.now() - 50000);
  testQuotations.push(quoteId);

  // Test 2: Quotation Acceptance via WhatsApp
  console.log('\n[Phase 4] Interactive Quotation Acceptance (POST /api/webhook/whatsapp)');
  const wamid1 = `wamid.TEST.${Date.now()}.001`;
  testMessageIds.push(wamid1);

  const acceptPayload = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        value: {
          messaging_product: 'whatsapp',
          messages: [{
            from: fullPhone,
            id: wamid1,
            timestamp: String(Math.floor(Date.now() / 1000)),
            text: { body: 'We have reviewed and Accepted the quotation. Please proceed!' },
            type: 'text',
          }],
        },
      }],
    }],
  };

  const acceptRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(acceptPayload),
  });
  check('Quotation acceptance webhook returns 200 OK', acceptRes.status === 200);

  // Verify quotation updated in database
  const updatedQuote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quoteId);
  check('Quotation customer_response is Accepted', updatedQuote.customer_response === 'Accepted');
  check('Quotation status transitioned to accepted', updatedQuote.status === 'accepted');
  check('Quotation customer_response_at is set', typeof updatedQuote.customer_response_at === 'number');

  // Verify lead activity logged
  const activity = db.prepare(`
    SELECT * FROM lead_activity_events 
    WHERE lead_id = ? AND event_type = 'customer_responded' 
    ORDER BY created_at DESC LIMIT 1
  `).get(leadId);
  check('Lead activity event recorded for WhatsApp response', activity != null);
  check('Activity channel is WhatsApp', activity.channel === 'WhatsApp');

  // Verify notification created for lead owner (ID 2 Rajesh Kumar)
  const notif = db.prepare(`
    SELECT * FROM notifications 
    WHERE user_id = 2 AND entity_id LIKE ? 
    ORDER BY id DESC LIMIT 1
  `).get(`${quoteId}:customer_response`);
  check('Owner notified of quotation customer response', notif != null);

  // Verify inbound message logged in whatsapp_inbound_messages
  const loggedMsg1 = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamid1);
  check('Inbound message record stored', loggedMsg1 != null);
  check('Action taken is quote_accepted', loggedMsg1.action_taken === 'quote_accepted');
  check('Reply message generated', loggedMsg1.reply_sent.includes('acceptance of Quotation QT-WA-001'));

  // Test 3: Idempotency & Deduplication
  console.log('\n[Phase 5] Webhook Idempotency & Duplicate Prevention');
  const duplicateRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(acceptPayload),
  });
  check('Duplicate message returns 200 OK', duplicateRes.status === 200);
  const dupData = await duplicateRes.json();
  check('Duplicate detected without re-executing actions', dupData.processed[0].status === 'already_processed');

  // Test 4: Interactive Quotation Rejection
  console.log('\n[Phase 6] Interactive Quotation Rejection');
  const quoteId2 = 'QT-WA-002';
  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, created_at)
    VALUES (?, ?, 'Carton Sealing Machine', '250000', 'sent', ?)
  `).run(quoteId2, leadId, Date.now() - 10000);
  testQuotations.push(quoteId2);

  const wamid2 = `wamid.TEST.${Date.now()}.002`;
  testMessageIds.push(wamid2);

  const rejectPayload = {
    from: fullPhone,
    id: wamid2,
    text: 'We decline and reject this quote due to budget constraints',
  };

  const rejectRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rejectPayload),
  });
  check('Quotation rejection returns 200 OK', rejectRes.status === 200);
  const rejectedQuote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quoteId2);
  check('Quotation customer_response is Rejected', rejectedQuote.customer_response === 'Rejected');
  check('Quotation status is rejected', rejectedQuote.status === 'rejected');

  // Test 5: Service Complaint Ticket Status Inquiry
  console.log('\n[Phase 7] Service Complaint Ticket Status Self-Service Query');
  db.prepare(`
    INSERT INTO service_complaints (id, lead_id, name, phone, complaint, state, status, visit_scheduled_date, owner_id, logged_by, created_at)
    VALUES (?, ?, 'Kavitha Packaging Works', ?, 'Packaging Pouch Sealing Leak', 'Karnataka', 'assigned', '2026-09-12', 2, 1, ?)
  `).run(complaintId, leadId, testPhone, Date.now() - 20000);
  testComplaints.push(complaintId);

  const wamid3 = `wamid.TEST.${Date.now()}.003`;
  testMessageIds.push(wamid3);

  const statusQueryPayload = {
    from: fullPhone,
    id: wamid3,
    text: `What is the status of my ticket SC-WA-001?`,
  };

  const statusQueryRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(statusQueryPayload),
  });
  check('Service status query returns 200 OK', statusQueryRes.status === 200);
  const loggedMsg3 = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamid3);
  check('Action taken is service_status', loggedMsg3.action_taken === 'service_status');
  check('Reply contains ticket status', loggedMsg3.reply_sent.includes('ASSIGNED') && loggedMsg3.reply_sent.includes('2026-09-12'));

  // Test 6: 5-Star Customer Feedback Submission
  console.log('\n[Phase 8] Customer 5-Star Feedback Submission & Reward Points');
  db.prepare(`
    INSERT INTO feedback_requests (id, kind, entity_type, entity_id, lead_id, status, requested_at)
    VALUES (?, 'lead_closed', 'quotation', ?, ?, 'pending', ?)
  `).run(feedbackId, quoteId, leadId, Date.now() - 15000);
  testFeedbacks.push(feedbackId);

  const pointsBefore = db.prepare('SELECT COUNT(*) AS count FROM reward_points WHERE user_id = 2').get().count;

  const wamid4 = `wamid.TEST.${Date.now()}.004`;
  testMessageIds.push(wamid4);

  const ratingPayload = {
    from: fullPhone,
    id: wamid4,
    text: '5 stars! Engineer Rajesh did excellent work on our packaging machine.',
  };

  const ratingRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ratingPayload),
  });
  check('Rating submission returns 200 OK', ratingRes.status === 200);

  const updatedFb = db.prepare('SELECT * FROM feedback_requests WHERE id = ?').get(feedbackId);
  check('Feedback request completed', updatedFb.status === 'submitted');
  check('Feedback rating recorded as 5', updatedFb.rating === 5);

  const pointsAfter = db.prepare('SELECT COUNT(*) AS count FROM reward_points WHERE user_id = 2').get().count;
  check('Staff awarded reward points for 5-star WhatsApp rating', pointsAfter === pointsBefore + 1);

  // Test 7: General Customer Query Fallback
  console.log('\n[Phase 9] General Customer Query Fallback');
  const wamid5 = `wamid.TEST.${Date.now()}.005`;
  testMessageIds.push(wamid5);

  const generalPayload = {
    from: fullPhone,
    id: wamid5,
    text: 'Can you please send technician for annual calibration?',
  };
  const generalRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(generalPayload),
  });
  check('General query returns 200 OK', generalRes.status === 200);
  const loggedMsg5 = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamid5);
  check('Action taken is general_inquiry', loggedMsg5.action_taken === 'general_inquiry');

  // Test 8: Unrecognized Number Graceful Handling
  console.log('\n[Phase 10] Unrecognized Phone Number Handling');
  const wamid6 = `wamid.TEST.${Date.now()}.006`;
  testMessageIds.push(wamid6);

  const unknownPayload = {
    from: '918888777766',
    id: wamid6,
    text: 'Hello, need information on powder packing machine',
  };
  const unknownRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(unknownPayload),
  });
  check('Unknown phone returns 200 OK without crashing', unknownRes.status === 200);
  const loggedMsg6 = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamid6);
  check('Action taken is unknown_lead', loggedMsg6.action_taken === 'unknown_lead');
  check('Lead created for unknown phone', loggedMsg6.matched_lead_id !== null);
  if (loggedMsg6.matched_lead_id) {
    testLeads.push(loggedMsg6.matched_lead_id);
  }

  // Test 9: Inbound WhatsApp History
  console.log('\n[Phase 11] WhatsApp Interaction History API');
  // 20 Dec 2026 (privacy): the history was readable without a login. Rule now: login required, Super Admin only.
  const strangerRes = await fetch(`${baseUrl}/api/webhook/whatsapp/history`);
  check('GET /history without a login is refused (401)', strangerRes.status === 401);
  const saId = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at)
    VALUES ('History Admin', ?, 'TEST_HASH', 'admin', 'super_admin', 'all_india', 1, 0, ?)`).run(`wa.history.${Date.now()}@technopac.test`, Date.now()).lastInsertRowid;
  const sa = db.prepare('SELECT * FROM users WHERE id = ?').get(saId);
  const saToken = require('jsonwebtoken').sign({ id: sa.id, name: sa.name, email: sa.email, role: sa.role, tier: sa.tier, access_scope: sa.access_scope, mfa_verified: true }, require('../middleware/auth').SECRET, { expiresIn: '1h' });
  const historyRes = await fetch(`${baseUrl}/api/webhook/whatsapp/history`, { headers: { Cookie: `tp_token=${saToken}` } });
  check('GET /history returns 200 OK to the Super Admin', historyRes.status === 200);
  const historyData = await historyRes.json();
  check('History contains processed messages', Array.isArray(historyData) && historyData.length >= 6);

  } finally {
  // Cleanup. The unknown-number lead is matched on the CHANNEL, not on the raw phone number:
  // ingestLeadRecord normalises "918888777766" to "8888777766" before storing it, so deleting by
  // the original number silently left a row behind in the dev database on every run.
  console.log('\n[Cleanup] Cleaning up ephemeral test records & shutting down server');
  for (const mid of testMessageIds) {
    db.prepare('DELETE FROM whatsapp_inbound_messages WHERE id = ?').run(mid);
  }
  // Sweep any ORPHAN left by an earlier run of this suite that crashed before its own cleanup.
  // Without this, a previous failure leaves a wamid.TEST% row behind and every later run then
  // fails its own residue check on someone else's debris.
  db.prepare("DELETE FROM whatsapp_inbound_messages WHERE id LIKE 'wamid.TEST%'").run();
  db.prepare("DELETE FROM whatsapp_inbound_messages WHERE phone IN ('918888777766','8888777766')").run();
  for (const fId of testFeedbacks) {
    db.prepare('DELETE FROM feedback_requests WHERE id = ?').run(fId);
  }
  for (const cId of testComplaints) {
    db.prepare('DELETE FROM service_complaints WHERE id = ?').run(cId);
  }
  for (const qId of testQuotations) {
    db.prepare('DELETE FROM quotations WHERE id = ?').run(qId);
  }
  for (const lId of testLeads) {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(lId);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(lId);
    db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(lId);
    db.prepare('DELETE FROM leads WHERE id = ?').run(lId);
  }
  db.prepare("SELECT id FROM leads WHERE phone = '918888777766' OR phone = '8888777766'").all().forEach((r) => {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM leads WHERE id = ?').run(r.id);
  });
  db.prepare("DELETE FROM reward_points WHERE reason LIKE '%WhatsApp%' OR (entity_type = 'feedback_request' AND entity_id = ?)").run(String(feedbackId));
  server.close();
  }

  // Prove nothing was left behind. This runs on the success path only; a failed run still
  // cleaned up via the finally block above. This suite writes to the DEVELOPMENT database,
  // so residue here would outlive the run and poison suites that assert on dev-DB state.
  const residue = {
    test_lead: db.prepare('SELECT COUNT(*) c FROM leads WHERE id = ?').get(leadId).c,
    test_quotes: db.prepare('SELECT COUNT(*) c FROM quotations WHERE lead_id = ?').get(leadId).c,
    test_feedback: db.prepare('SELECT COUNT(*) c FROM feedback_requests WHERE id = ?').get(feedbackId).c,
    test_complaint: db.prepare('SELECT COUNT(*) c FROM service_complaints WHERE id = ?').get(complaintId).c,
    test_messages: db.prepare("SELECT COUNT(*) c FROM whatsapp_inbound_messages WHERE id LIKE 'wamid.TEST%'").get().c,
    unknown_phone_leads: db.prepare("SELECT COUNT(*) c FROM leads WHERE phone IN ('918888777766','8888777766')").get().c,
  };
  check('Cleanup left no test lead behind', residue.test_lead === 0, JSON.stringify(residue));
  check('Cleanup left no test quotations behind', residue.test_quotes === 0, JSON.stringify(residue));
  check('Cleanup left no test feedback request behind', residue.test_feedback === 0, JSON.stringify(residue));
  check('Cleanup left no test complaint behind', residue.test_complaint === 0, JSON.stringify(residue));
  check('Cleanup left no test inbound messages behind', residue.test_messages === 0, JSON.stringify(residue));
  check('Cleanup left no unknown-phone lead behind', residue.unknown_phone_leads === 0, JSON.stringify(residue));

  console.log('\n====================================================================');
  console.log(`  ALL ${passedCount} WHATSAPP WEBHOOK VERIFICATION TESTS PASSED! (0 failures)`);
  console.log('====================================================================\n');
}

runSuite().catch((err) => {
  console.error('\nSUITE EXECUTION FAILED:', err);
  process.exit(1);
});
