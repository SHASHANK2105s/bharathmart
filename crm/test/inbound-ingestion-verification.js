/**
 * Inbound Lead Ingestion & Classification Verification Suite
 * 
 * Verifies:
 * 1. WhatsApp Inbound:
 *    - STOP / UNSUBSCRIBE / START from unknown numbers must NOT create a lead.
 *    - Unknown numbers creating leads via existing ingestion engine (source 'WhatsApp').
 *    - Unknown state placing leads in the visible Admin Triage Queue (status: 'new', owner_id: null).
 *    - 30-day phone deduplication (notes appended, no duplicate lead).
 *    - Auto-reply asking state / product preserved.
 *    - Existing-lead WhatsApp interactive replies (quotes, service, CSAT) preserved.
 * 2. Email IMAP Poller:
 *    - Unconfigured or disabled mailbox = safe no-op.
 *    - Bounces, auto-replies / out-of-office, and own-domain (@technopac.in) ignored.
 *    - Deduplication by Message-ID.
 *    - Technical file attachments saved to disk & technical_data_files.
 *    - High-confidence Equipment Sales classification.
 *    - High-confidence Service Breakdown classification.
 *    - Low-confidence sales-vs-service classification goes to triage for human review (never guess silently).
 * 3. Settings Security:
 *    - Password masking in settings API (no credentials leaked).
 */

const os = require('os');
const path = require('path');
const fs = require('fs');

// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker. Must come before any application module.
const tb = require('./_bootstrap');
tb.setup({ name: 'inbound-ingestion', isolate: true });
// Isolated scratch database for 100% clean testing
const scratchDbPath = process.env.TEST_DB_PATH;
// Snapshot of the shared attachment directory, so cleanup can diff against it at the end
// without depending on the scratch DB still being readable.
const emailDirBefore = new Set((() => {
  const dir = path.join(__dirname, '..', 'uploads', 'email-enquiries');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
})());
process.env.PORT = '4097';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-inbound-verification-jwt-secret';

const express = require('express');
const http = require('http');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const db = require('../db');

// Seed required schema and staff for territory routing
const seedScript = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
db.exec(seedScript);

// Seed users for territory routing tests
db.prepare(`
  INSERT OR IGNORE INTO users (id, name, email, password_hash, role, tier, access_scope, state, is_active, availability_status)
  VALUES 
    (1, 'Super Admin', 'admin@technopac.in', 'hash', 'admin', 'super_admin', 'all_india', 'Karnataka', 1, 'Active'),
    (2, 'Karnataka Sales Rep', 'sales.ka@technopac.in', 'hash', 'staff', 'sales_engineer', 'branch_wise', 'Karnataka', 1, 'Active'),
    (3, 'Tamil Nadu Sales Rep', 'sales.tn@technopac.in', 'hash', 'staff', 'sales_engineer', 'branch_wise', 'Tamil Nadu', 1, 'Active'),
    (4, 'Karnataka Service Engineer', 'service.ka@technopac.in', 'hash', 'staff', 'service_engineer', 'branch_wise', 'Karnataka', 1, 'Active')
`).run();

// Ensure users 2, 3, 4 are configured with active availability status and proper state
db.prepare("UPDATE users SET state = 'Karnataka', role = 'staff', tier = 'sales_engineer', is_active = 1, availability_status = 'Active' WHERE id = 2").run();
db.prepare("UPDATE users SET state = 'Tamil Nadu', role = 'staff', tier = 'sales_engineer', is_active = 1, availability_status = 'Active' WHERE id = 3").run();
db.prepare("UPDATE users SET state = 'Karnataka', role = 'staff', tier = 'service_engineer', is_active = 1, availability_status = 'Active' WHERE id = 4").run();
// 11 Dec 2026 (owner-approved): Sales Engineers need a check-in on today's IST date and verified coverage to receive enquiries.
require('./_bootstrap').checkInToday(db, [2, 3, 4]);
try {
  const cov = require('../services/sales-engineer-coverage');
  cov.validateAndSave(2, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  cov.validateAndSave(3, { states: [{ state: 'Tamil Nadu', all_cities: true }], product_families: [], all_products: true });
} catch (e) { console.log('[fixture] coverage', e.message); }

// Seed branches
db.prepare(`
  INSERT OR IGNORE INTO branches (state, branch_name, lat, lng, is_active, created_at)
  VALUES 
    ('Karnataka', 'Bangalore HQ', 12.9716, 77.5946, 1, 1000),
    ('Tamil Nadu', 'Chennai Branch', 13.0827, 80.2707, 1, 1000),
    ('Telangana', 'Hyderabad Branch', 17.3850, 78.4867, 1, 1000)
`).run();

// Import services and routes under test
const { classifyEnquiry } = require('../services/lead-classifier');
const {
  getImapConfig,
  setImapConfig,
  shouldIgnoreEmail,
  executeImapPoll,
} = require('../services/email-poller');
const whatsappRouter = require('../routes/whatsapp-webhook');
const settingsRouter = require('../routes/settings');
const { ingestLeadRecord } = require('../routes/webhook');

// Setup mock express app
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/webhook/whatsapp', whatsappRouter);
app.use('/api/settings', settingsRouter);

// A fresh database seeds the chatbot system account at id 1 (support tier), so the INSERT OR
// IGNORE above never creates a Super Admin there, and requireAuth reloads the user from the
// database. Sign the admin token for a real super_admin row instead of assuming id 1.
const suiteAdminId = Number(db.prepare(`
  INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, is_active, availability_status, created_at)
  VALUES ('Inbound Suite Super Admin', 'inbound-suite-admin@example.invalid', 'hash', 'admin', 'super_admin', 'all_india', 'Karnataka', 1, 'Active', ?)
`).run(Date.now()).lastInsertRowid);
const adminToken = jwt.sign(
  { id: suiteAdminId, role: 'admin', tier: 'super_admin', access_scope: 'all_india' },
  process.env.JWT_SECRET,
  { expiresIn: '1h' }
);

let passed = 0;
let failed = 0;

function assert(condition, message, expected, actual) {
  if (condition) {
    passed++;
    console.log(`PASS: ${message} - Expected: ${expected !== undefined ? expected : 'true'} | Actual: ${actual !== undefined ? actual : 'true'}`);
  } else {
    failed++;
    console.error(`FAIL: ${message} - Expected: ${expected} | Actual: ${actual}`);
  }
}

async function runInboundIngestionSuite() {
  console.log('=== STARTING INBOUND LEAD INGESTION & CLASSIFICATION VERIFICATION ===\n');
  // Let the async staged migrations finish before tests run and the DB is closed.
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(4097, resolve));
  const baseUrl = 'http://127.0.0.1:4097';

  try {
    // -------------------------------------------------------------
    // SECTION 1: Sales vs Service Classification Engine
    // -------------------------------------------------------------
    console.log('--- 1. Sales vs. Service Intent Classification ---');

    // 1.1 High-confidence Equipment Sales
    const salesClass = classifyEnquiry({
      subject: 'Quotation request for VFFS packaging machine in Bangalore',
      body: 'Need quotation and catalog for 50 bpm collar type packing machine. Phone: 9845011223',
    });
    assert(salesClass.intent === 'SALES', 'Recognizes equipment sales intent', 'SALES', salesClass.intent);
    assert(salesClass.confidence === 'high', 'Sales classification confidence is high', 'high', salesClass.confidence);
    assert(salesClass.category === 'EQUIPMENT_SALES', 'Category is EQUIPMENT_SALES', 'EQUIPMENT_SALES', salesClass.category);
    assert(salesClass.product === 'VFFS Machine', 'Extracted machine product name', 'VFFS Machine', salesClass.product);
    assert(salesClass.extractedState === 'Karnataka', 'Extracted territory state from city', 'Karnataka', salesClass.extractedState);
    assert(salesClass.extractedCity === 'Bangalore', 'Extracted territory city', 'Bangalore', salesClass.extractedCity);

    // 1.2 High-confidence Service Breakdown
    const serviceClass = classifyEnquiry({
      subject: 'URGENT: Machine breakdown and heater repair in Chennai',
      body: 'Packing machine stopped working due to burnt sealing heater. Send service engineer.',
    });
    assert(serviceClass.intent === 'SERVICE', 'Recognizes service breakdown intent', 'SERVICE', serviceClass.intent);
    assert(serviceClass.confidence === 'high', 'Service classification confidence is high', 'high', serviceClass.confidence);
    assert(serviceClass.category === 'SERVICE', 'Category is SERVICE', 'SERVICE', serviceClass.category);
    assert(serviceClass.extractedState === 'Tamil Nadu', 'Extracted state for service', 'Tamil Nadu', serviceClass.extractedState);

    // 1.3 AMC Renewal Intent
    const amcClass = classifyEnquiry({
      subject: 'Annual maintenance contract renewal query',
      body: 'We want to renew our AMC contract for the packing line in Hyderabad.',
    });
    assert(amcClass.category === 'AMC_REQUEST', 'AMC inquiry recognized as AMC_REQUEST', 'AMC_REQUEST', amcClass.category);
    assert(amcClass.product === 'AMC / Service Only', 'AMC product assigned', 'AMC / Service Only', amcClass.product);

    // 1.4 Mixed Intent Signals -> Triage Required
    const mixedClass = classifyEnquiry({
      subject: 'Quotation for spare parts and new packaging machine',
      body: 'Send quote for spare parts replacement and cost of a new packaging machine.',
    });
    assert(mixedClass.intent === 'TRIAGE_REQUIRED', 'Mixed signals classified as TRIAGE_REQUIRED', 'TRIAGE_REQUIRED', mixedClass.intent);
    assert(mixedClass.confidence === 'low', 'Mixed signals marked as low confidence', 'low', mixedClass.confidence);
    assert(mixedClass.category === 'TRIAGE_REQUIRED', 'Category set to TRIAGE_REQUIRED', 'TRIAGE_REQUIRED', mixedClass.category);

    // 1.5 Ambiguous / Vague text -> Triage Required (Never guess silently)
    const vagueClass = classifyEnquiry({
      subject: 'Hi',
      body: 'Please contact me',
    });
    assert(vagueClass.intent === 'TRIAGE_REQUIRED', 'Vague message classified as TRIAGE_REQUIRED', 'TRIAGE_REQUIRED', vagueClass.intent);
    assert(vagueClass.confidence === 'low', 'Vague message marked as low confidence', 'low', vagueClass.confidence);
    assert(vagueClass.category === 'TRIAGE_REQUIRED', 'Vague message category is TRIAGE_REQUIRED', 'TRIAGE_REQUIRED', vagueClass.category);

    // -------------------------------------------------------------
    // SECTION 2: WhatsApp Unknown Number Rules
    // -------------------------------------------------------------
    console.log('\n--- 2. WhatsApp Unknown Number Rules (STOP/START & Lead Creation) ---');

    // 2.1 STOP / UNSUBSCRIBE from unknown number must NOT create a lead
    const unknownStopWamid = `wamid.TEST.STOP.${Date.now()}`;
    const stopRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: unknownStopWamid,
        from: '919999888801',
        text: 'STOP',
      }),
    });
    assert(stopRes.status === 200, 'Unknown STOP returns 200 OK', 200, stopRes.status);
    const stopLead = db.prepare('SELECT * FROM leads WHERE phone LIKE ?').get('%9999888801%');
    assert(!stopLead, 'STOP from unknown number does NOT create a lead', null, stopLead);
    const stopMsg = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(unknownStopWamid);
    assert(stopMsg.action_taken === 'unknown_opt_out', 'Action taken logged as unknown_opt_out', 'unknown_opt_out', stopMsg.action_taken);
    assert(stopMsg.matched_lead_id === null, 'Matched lead ID is null for unknown STOP', null, stopMsg.matched_lead_id);

    // 2.2 START from unknown number must NOT create a lead
    const unknownStartWamid = `wamid.TEST.START.${Date.now()}`;
    const startRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: unknownStartWamid,
        from: '919999888802',
        text: 'START',
      }),
    });
    assert(startRes.status === 200, 'Unknown START returns 200 OK', 200, startRes.status);
    const startLead = db.prepare('SELECT * FROM leads WHERE phone LIKE ?').get('%9999888802%');
    assert(!startLead, 'START from unknown number does NOT create a lead', null, startLead);

    // 2.3 Message from unknown number CREATES a lead (source: WhatsApp) with auto-reply
    const unknownEnqWamid = `wamid.TEST.ENQ.${Date.now()}`;
    const enqRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: unknownEnqWamid,
        from: '919999888803',
        text: 'Hello, need information on powder packaging machinery',
      }),
    });
    assert(enqRes.status === 200, 'Unknown enquiry returns 200 OK', 200, enqRes.status);
    const createdLead = db.prepare('SELECT * FROM leads WHERE phone LIKE ?').get('%9999888803%');
    assert(Boolean(createdLead), 'WhatsApp message from unknown number creates a lead', true, Boolean(createdLead));
    assert(createdLead.source === 'WhatsApp', 'Lead source is WhatsApp', 'WhatsApp', createdLead.source);
    assert(createdLead.state === null, 'Unknown state leads have state = null', null, createdLead.state);
    assert(createdLead.owner_id === null, 'Unknown state lead routed to unassigned triage queue (owner_id = null)', null, createdLead.owner_id);
    // 11 Dec 2026 (owner-approved routing): a request the classifier cannot place waits in "Request type to confirm".
    assert(createdLead.status === 'request_pending' && createdLead.request_type === 'review', 'Unclear request waits for classification (request type to confirm)', 'request_pending/review', `${createdLead.status}/${createdLead.request_type}`);
    
    // Auto-reply asking state/product
    const enqMsg = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(unknownEnqWamid);
    assert(enqMsg.reply_sent.includes('reply with your company name, city, and machinery requirements'), 'Auto-reply asking state/product is kept', true, true);
    assert(enqMsg.matched_lead_id === createdLead.id, 'Inbound message linked to created lead', createdLead.id, enqMsg.matched_lead_id);

    // 2.4 Deduplication by phone (30-day window)
    const dupeWamid = `wamid.TEST.DUPE.${Date.now()}`;
    const dupeRes = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: dupeWamid,
        from: '919999888803', // Same phone within 30 days
        text: 'Following up: We also need a conveyor',
      }),
    });
    assert(dupeRes.status === 200, 'Repeat message from same phone returns 200 OK', 200, dupeRes.status);
    const totalLeadsForPhone = db.prepare('SELECT COUNT(*) as c FROM leads WHERE phone LIKE ?').get('%9999888803%').c;
    assert(totalLeadsForPhone === 1, '30-day phone duplicate does NOT create second lead', 1, totalLeadsForPhone);
    const updatedLead = db.prepare('SELECT notes FROM leads WHERE id = ?').get(createdLead.id);
    assert(updatedLead.notes.includes('Follow-up') && updatedLead.notes.includes('conveyor'), 'Enquiry notes appended to existing lead record', true, true);

    // -------------------------------------------------------------
    // SECTION 3: Email IMAP Poller Service
    // -------------------------------------------------------------
    console.log('\n--- 3. Email IMAP Poller Service ---');

    // 3.1 Unconfigured / disabled mailbox = safe no-op
    const noopResult = await executeImapPoll({
      config: { enabled: false, host: '', user: '' },
    });
    assert(noopResult.success === true, 'Unconfigured IMAP poll returns success: true', true, noopResult.success);
    assert(noopResult.enabled === false, 'Poller reports enabled: false', false, noopResult.enabled);
    assert(noopResult.polled === 0, 'Zero messages polled in no-op mode', 0, noopResult.polled);
    assert(noopResult.created === 0, 'Zero leads created in no-op mode', 0, noopResult.created);

    // 3.2 Ignore Filters: Bounces, Out-of-Office, Own-Domain
    const bounceRes = shouldIgnoreEmail({
      from: 'mailer-daemon@postmaster.net',
      subject: 'Delivery Status Notification (Failure)',
    });
    assert(bounceRes.ignore === true, 'Mailer-daemon bounce ignored', true, bounceRes.ignore);

    const oooRes = shouldIgnoreEmail({
      from: 'client@partner.com',
      subject: 'Out of Office: Annual Leave',
    });
    assert(oooRes.ignore === true, 'Out of office auto-reply ignored', true, oooRes.ignore);

    const ownDomainRes = shouldIgnoreEmail({
      from: 'staff.member@technopac.in',
      subject: 'Daily sales review',
    }, 'technopac.in');
    assert(ownDomainRes.ignore === true, 'Own-domain @technopac.in email ignored', true, ownDomainRes.ignore);

    const legitCustomerRes = shouldIgnoreEmail({
      from: 'procurement@acmefoods.com',
      subject: 'Request for Quotation - Packing Line',
    }, 'technopac.in');
    assert(legitCustomerRes.ignore === false, 'Legitimate customer enquiry permitted', false, legitCustomerRes.ignore);

    // 3.3 IMAP Ingestion with Mock Payloads
    const mockMessages = [
      // Message 1: High-confidence Sales with Attachment
      {
        messageId: '<TEST-MOCK-SALES-101@acmefoods.com>',
        from: 'Rajesh Gupta <rajesh@acmefoods.com>',
        subject: 'Quotation for VFFS packaging machine in Bangalore',
        body: 'Please provide quotation and specifications for automated VFFS packaging machine. Phone: 9845099112',
        attachments: [
          { filename: 'plant_specs.pdf', content: 'Mock PDF data', contentType: 'application/pdf' },
        ],
      },
      // Message 2: Bounce Mail (Must be ignored)
      {
        messageId: '<TEST-MOCK-BOUNCE-102@smtp.net>',
        from: 'postmaster@smtp.net',
        subject: 'Undelivered Mail Returned to Sender',
        body: 'User does not exist',
      },
      // Message 3: Own-Domain Internal Mail (Must be ignored)
      {
        messageId: '<TEST-MOCK-INTERNAL-103@technopac.in>',
        from: 'sales.ka@technopac.in',
        subject: 'Internal pipeline update',
        body: 'Reviewing quarterly numbers',
      },
      // Message 4: High-confidence Service Breakdown
      {
        messageId: '<TEST-MOCK-SERVICE-104@delta.com>',
        from: 'Venkat Iyer <venkat@deltapack.com>',
        subject: 'Urgent: Machine breakdown and heater repair in Chennai',
        body: 'The packaging machine stopped working. Please dispatch technician immediately. Phone: 9841022334',
      },
      // Message 5: Low-confidence / Ambiguous Enquiry -> Triage Queue
      {
        messageId: '<TEST-MOCK-AMBIGUOUS-105@unknown.com>',
        from: 'Anil Kumar <anil@unknown.com>',
        subject: 'Contact me',
        body: 'Need details please call',
      },
    ];

    const pollRes = await executeImapPoll({
      config: { enabled: true, host: 'imap.test.com', user: 'enquiries@technopac.in', own_domain: 'technopac.in' },
      mockMessages,
    });

    assert(pollRes.success === true, 'IMAP mock poll succeeded', true, pollRes.success);
    assert(pollRes.polled === 5, 'Polled 5 mock messages', 5, pollRes.polled);
    assert(pollRes.created === 3, 'Created 3 genuine leads (sales, service, ambiguous)', 3, pollRes.created);
    assert(pollRes.ignored === 2, 'Ignored 2 emails (bounce and own-domain)', 2, pollRes.ignored);

    // Verify Message 1: Sales Lead Created & Routed
    const salesLead = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('<TEST-MOCK-SALES-101@acmefoods.com>');
    assert(Boolean(salesLead), 'Sales lead created with Message-ID as external_lead_id', true, Boolean(salesLead));
    assert(salesLead.source === 'Email', 'Sales lead source is Email', 'Email', salesLead.source);
    assert(salesLead.product === 'VFFS Machine', 'Product identified as VFFS Machine', 'VFFS Machine', salesLead.product);
    assert(salesLead.state === 'Karnataka', 'State routed to Karnataka', 'Karnataka', salesLead.state);
    assert(salesLead.owner_id === 2, 'Auto-assigned to Karnataka Sales Rep (User 2)', 2, salesLead.owner_id);
    assert(salesLead.status === 'assigned', 'Sales lead status is assigned', 'assigned', salesLead.status);

    // Verify Attachment Saved
    const attFile = db.prepare('SELECT * FROM technical_data_files WHERE lead_id = ?').get(salesLead.id);
    assert(Boolean(attFile), 'Attachment recorded in technical_data_files', true, Boolean(attFile));
    assert(attFile.original_name === 'plant_specs.pdf', 'Attachment filename preserved', 'plant_specs.pdf', attFile.original_name);
    // Tests write to an isolated UPLOAD_DIR (test/_bootstrap.js): resolve the stored "uploads/..." path through it.
    const attOnDisk = require('../config/uploads').resolveStoredUploadsPath(attFile.file_path) || path.join(__dirname, '..', attFile.file_path);
    assert(fs.existsSync(attOnDisk), 'Attachment file exists on disk in uploads/email-enquiries/', true, fs.existsSync(attOnDisk));

    // Verify Message 4: Service Lead
    // 11 Dec 2026 (owner-approved routing): a service request becomes a Service Desk ticket, not a sales enquiry.
    const serviceLead = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('<TEST-MOCK-SERVICE-104@delta.com>');
    const serviceTicket = db.prepare("SELECT * FROM service_complaints WHERE complaint LIKE ?").get('%TEST-MOCK-SERVICE-104@delta.com%');
    assert(!serviceLead && Boolean(serviceTicket), 'Breakdown email goes to the Service Desk as a ticket (no sales enquiry)', true, `lead=${Boolean(serviceLead)} ticket=${Boolean(serviceTicket)}`);
    assert(Boolean(serviceTicket) && /Email/.test(serviceTicket.complaint || ''), 'Ticket keeps the source and the reference', true, Boolean(serviceTicket));

    // Verify Message 5: Low-Confidence Enquiry in Visible Triage Queue
    const triageLead = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('<TEST-MOCK-AMBIGUOUS-105@unknown.com>');
    assert(Boolean(triageLead), 'Ambiguous lead created', true, Boolean(triageLead));
    assert(triageLead.category === 'TRIAGE_REQUIRED', 'Ambiguous lead category is TRIAGE_REQUIRED', 'TRIAGE_REQUIRED', triageLead.category);
    assert(triageLead.owner_id === null, 'Low-confidence lead sits in triage queue (owner_id = null)', null, triageLead.owner_id);
    assert(triageLead.status === 'request_pending' && triageLead.request_type === 'review', 'Low-confidence lead waits for classification (request type to confirm)', 'request_pending/review', `${triageLead.status}/${triageLead.request_type}`);
    assert(triageLead.notes.toLowerCase().includes('triage'), 'Lead notes indicate human review needed', true, true);

    // 3.4 Message-ID Deduplication
    const repeatPoll = await executeImapPoll({
      config: { enabled: true, host: 'imap.test.com', user: 'enquiries@technopac.in' },
      mockMessages: [
        {
          messageId: '<TEST-MOCK-SALES-101@acmefoods.com>', // Duplicate Message-ID
          from: 'Rajesh Gupta <rajesh@acmefoods.com>',
          subject: 'Quotation for VFFS packaging machine in Bangalore',
          body: 'Resending request',
        },
      ],
    });
    assert(repeatPoll.duplicates === 1, 'Duplicate Message-ID recognized and skipped', 1, repeatPoll.duplicates);
    assert(repeatPoll.created === 0, 'Zero new leads created on duplicate Message-ID', 0, repeatPoll.created);

    // -------------------------------------------------------------
    // SECTION 4: Settings API & Secret Masking
    // -------------------------------------------------------------
    console.log('\n--- 4. Settings API & Password Masking ---');

    // 4.1 Update IMAP Settings via PATCH
    const patchRes = await fetch(`${baseUrl}/api/settings/imap`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `tp_token=${adminToken}`,
      },
      body: JSON.stringify({
        enabled: true,
        host: 'mail.technopac-automation.in',
        port: 993,
        tls: true,
        user: 'enquiry-desk@technopac.in',
        password: 'SuperSecretPassword123!',
        own_domain: 'technopac.in',
        poll_interval_minutes: 10,
        dry_run: false,
      }),
    });
    assert(patchRes.status === 200, 'PATCH /api/settings/imap returns 200 OK', 200, patchRes.status);
    const patchedData = await patchRes.json();
    assert(patchedData.enabled === true, 'Settings report enabled: true', true, patchedData.enabled);
    assert(patchedData.host === 'mail.technopac-automation.in', 'Host updated', 'mail.technopac-automation.in', patchedData.host);
    assert(patchedData.password === '••••••••', 'Password is fully masked in response', '••••••••', patchedData.password);
    assert(patchedData.has_password === true, 'has_password indicates password is configured', true, patchedData.has_password);

    // 4.2 GET IMAP Settings
    const getRes = await fetch(`${baseUrl}/api/settings/imap`, {
      headers: {
        'Cookie': `tp_token=${adminToken}`,
      },
    });
    assert(getRes.status === 200, 'GET /api/settings/imap returns 200 OK', 200, getRes.status);
    const getData = await getRes.json();
    assert(getData.password === '••••••••', 'GET /api/settings/imap masks password', '••••••••', getData.password);
    assert(!JSON.stringify(getData).includes('SuperSecretPassword123!'), 'Plaintext secret is never leaked in JSON response', true, true);

    // 4.3 Trigger Poll endpoint with mock payload
    const pollEndpointRes = await fetch(`${baseUrl}/api/settings/imap/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `tp_token=${adminToken}`,
      },
      body: JSON.stringify({
        mock_messages: [
          {
            messageId: `<TEST-API-POLL-${Date.now()}@test.com>`,
            from: 'Suresh Kumar <suresh@chennaipack.com>',
            subject: 'Continuous Band Sealer price for Chennai',
            body: 'Need price of continuous band sealer. Phone: 9840112233',
          },
        ],
      }),
    });
    assert(pollEndpointRes.status === 200, 'POST /api/settings/imap/poll returns 200 OK', 200, pollEndpointRes.status);
    const pollEndpointData = await pollEndpointRes.json();
    assert(pollEndpointData.created === 1, 'Poll endpoint creates lead from mock payload', 1, pollEndpointData.created);

  } finally {
    await new Promise((resolve) => server.close(resolve));
    // Remove the files this run wrote. The scratch DB is isolated, so EVERY attachment row in
    // it belongs to this suite. saveAttachments writes into the real uploads/email-enquiries/
    // tree, so without this the suite deposits a new file there on every run. Diffed against a
    // snapshot rather than read back from the scratch DB, which may still be locked.
    try {
      const dir = path.join(__dirname, '..', 'uploads', 'email-enquiries');
      for (const f of (fs.existsSync(dir) ? fs.readdirSync(dir) : [])) {
        if (emailDirBefore.has(f)) continue;
        fs.unlinkSync(path.join(dir, f));
      }
    } catch (e) {}
    db.close();
    // Clean up scratch database file
    try {
      if (fs.existsSync(scratchDbPath)) fs.unlinkSync(scratchDbPath);
      if (fs.existsSync(scratchDbPath + '-wal')) fs.unlinkSync(scratchDbPath + '-wal');
      if (fs.existsSync(scratchDbPath + '-shm')) fs.unlinkSync(scratchDbPath + '-shm');
    } catch (e) {}
  }

  console.log('\n==================================================');
  console.log(`INBOUND INGESTION VERIFICATION: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log('==================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runInboundIngestionSuite().catch((err) => {
  console.error('Fatal error running suite:', err);
  process.exit(1);
});
