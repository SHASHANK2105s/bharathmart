const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

// Shared verification bootstrap (P0 pattern): pins NODE_ENV and the JWT key, sets this suite's
// webhook secret before .env loads, and gives this run its own isolated root under %TEMP%.
const tb = require('./_bootstrap');
tb.setup({ name: 'credential-free-enhancements-verification', isolate: true, env: { LEAD_WEBHOOK_SECRET: 'test-lead-webhook-secret-technopac' } });

const runId = `ENHANCEMENTS_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
process.env.DB_FILE = dbPath;
// Signature captures go to this run's own folder, never the real uploads/ tree.
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');

const jwt = require('jsonwebtoken');
const db = require('../db');
const { generateQuotationPdf } = require('../services/pdf-generator');
const { saveBase64Signature, getSignatureFilePath } = require('../services/signature-storage');

let child;
let baseUrl;
let port;
const results = [];

// Snapshot of the shared signature directory so cleanup can diff against it at the end.
const signatureDir = require('../config/uploads').uploadPath('signatures');
const signaturesBefore = new Set(
  fs.existsSync(signatureDir) ? fs.readdirSync(signatureDir) : []
);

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
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers, rawBuffer: Buffer.concat(data) });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const TINY_PNG_BASE64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function run() {
  const { spawn } = require('child_process');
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
    env: tb.spawnEnv({ PORT: String(port), DB_FILE: dbPath, NODE_ENV: 'test' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server start timed out')), 90000);
    const checkMsg = (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', checkMsg);
    child.stderr.on('data', (chunk) => {
      checkMsg(chunk);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`Server exited with code ${code}`));
    });
  });

  // Seed super admin
  const adminRes = db.prepare(`INSERT INTO users
    (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)`).run('Super Admin', 'admin@technopac.test', 'hash', 'admin', 'super_admin', 'all_india', Date.now());
  const adminUser = db.prepare('SELECT * FROM users WHERE id = ?').get(adminRes.lastInsertRowid);

  // Seed engineer
  const engRes = db.prepare(`INSERT INTO users
    (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)`).run('Service Eng', 'eng@technopac.test', 'hash', 'staff', 'service_engineer', 'self_leads_only', Date.now());
  const engUser = db.prepare('SELECT * FROM users WHERE id = ?').get(engRes.lastInsertRowid);

  console.log('\n--- Section 1: Ingestion Scaffolding (Empty / Null Credentials Guard) ---');
  // Confirm unconfigured status returns 503 and NO-OPs
  const jdRes = await request('POST', '/api/leads/webhook/justdial', { lead: { name: 'JD Test', mobile: '9876543210' } });
  test('JustDial webhook returns 503 when unconfigured', jdRes.status === 503, 503, jdRes.status);
  test('JustDial returns configured: false', jdRes.body?.configured === false, false, jdRes.body?.configured);

  const liRes = await request('POST', '/api/leads/webhook/linkedin', { formResponse: { name: 'LI Test', email: 'li@test.com' } });
  test('LinkedIn webhook returns 503 when unconfigured', liRes.status === 503, 503, liRes.status);
  test('LinkedIn returns configured: false', liRes.body?.configured === false, false, liRes.body?.configured);

  const liGetRes = await request('GET', '/api/leads/webhook/linkedin?hub.challenge=test_challenge');
  test('LinkedIn GET handshake returns 503 when unconfigured', liGetRes.status === 503, 503, liGetRes.status);

  const aliRes = await request('POST', '/api/leads/webhook/alibaba', { rfq: { buyer_name: 'Ali Test', email: 'ali@test.com' } });
  test('Alibaba webhook returns 503 when unconfigured', aliRes.status === 503, 503, aliRes.status);
  test('Alibaba returns configured: false', aliRes.body?.configured === false, false, aliRes.body?.configured);

  // 23 Dec 2026 (DEF-IS-01): the manual poll needs a Super Admin / IT sign-in (or the webhook secret); anonymous = 401.
  const imAnon = await request('GET', '/api/leads/webhook/indiamart/poll');
  test('IndiaMART poll refuses an anonymous caller (401)', imAnon.status === 401, 401, imAnon.status);
  const imRes = await request('GET', '/api/leads/webhook/indiamart/poll', null, adminUser);
  test('IndiaMART poll returns 503 when unconfigured', imRes.status === 503, 503, imRes.status);
  test('IndiaMART returns configured: false', imRes.body?.configured === false, false, imRes.body?.configured);

  // Generic webhook continues working unchanged
  const genRes = await request('POST', '/api/leads/webhook', {
    name: 'Generic Lead Test',
    phone: '9888877777',
    email: 'generic@test.com',
    source: 'Website Form'
  }, null, { 'x-webhook-secret': process.env.LEAD_WEBHOOK_SECRET });
  test('Generic webhook returns 201 Created', genRes.status === 201, 201, genRes.status);
  const genericLeadInDb = db.prepare('SELECT * FROM leads WHERE phone = ?').get('9888877777');
  test('Generic lead recorded in database', !!genericLeadInDb, true, !!genericLeadInDb);

  console.log('\n--- Section 2: Integration Settings & Configured Scaffolding Execution ---');
  // Configure integration keys via settings
  const configRes = await request('PATCH', '/api/settings/integrations', {
    justdial_webhook_secret: 'jd-secret-123',
    linkedin_lead_gen_token: 'li-token-xyz',
    // Super Admin audit S6: Alibaba credentials are now a JSON object (services/alibaba-webhook-auth.js reads
    // webhook_secret). Was: alibaba_credentials: 'ali-app-key-demo',
    alibaba_credentials: { webhook_secret: 'ali-webhook-secret-demo' },
    indiamart_api_key: 'im-api-key-test'
  }, adminUser);
  test('Super Admin updates integration config', configRes.status === 200, 200, configRes.status);

  // Verify settings expose configured flags
  const settingsRes = await request('GET', '/api/settings', null, adminUser);
  test('Settings return integrations status', settingsRes.status === 200, 200, settingsRes.status);
  test('JustDial configured is true', settingsRes.body?.integrations?.justdial_configured === true, true, settingsRes.body?.integrations?.justdial_configured);
  test('LinkedIn configured is true', settingsRes.body?.integrations?.linkedin_configured === true, true, settingsRes.body?.integrations?.linkedin_configured);
  test('Alibaba configured is true', settingsRes.body?.integrations?.alibaba_configured === true, true, settingsRes.body?.integrations?.alibaba_configured);
  test('IndiaMART configured is true', settingsRes.body?.integrations?.indiamart_configured === true, true, settingsRes.body?.integrations?.indiamart_configured);

  // Test JustDial ingestion when configured
  const jdConfiguredRes = await request('POST', '/api/leads/webhook/justdial', {
    lead: {
      name: 'JD Client',
      mobile: '9123456789',
      email: 'jd@client.test',
      comp: 'JD Industries',
      product: 'Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Bengaluru'
    }
  }, null, { 'x-justdial-secret': 'jd-secret-123' });
  test('Configured JustDial lead ingested (201)', jdConfiguredRes.status === 201, 201, jdConfiguredRes.status);
  const jdLead = db.prepare('SELECT * FROM leads WHERE phone = ?').get('9123456789');
  test('JustDial lead source is JustDial', jdLead?.source === 'JustDial', 'JustDial', jdLead?.source);

  // Test LinkedIn ingestion when configured
  const liConfiguredRes = await request('POST', '/api/leads/webhook/linkedin', {
    formResponse: {
      first_name: 'Priya',
      last_name: 'Sharma',
      phone_number: '9234567890',
      email_address: 'priya@linkedin-test.com',
      company_name: 'Priya Foods',
      state: 'Tamil Nadu',
      city: 'Chennai'
    }
  }, null, { 'x-linkedin-signature': 'li-token-xyz' });
  test('Configured LinkedIn lead ingested (201)', liConfiguredRes.status === 201, 201, liConfiguredRes.status);
  const liLead = db.prepare('SELECT * FROM leads WHERE phone = ?').get('9234567890');
  test('LinkedIn lead source is LinkedIn', liLead?.source === 'LinkedIn', 'LinkedIn', liLead?.source);

  // Test Alibaba ingestion when configured
  const aliConfiguredRes = await request('POST', '/api/leads/webhook/alibaba', {
    rfq: {
      buyer_name: 'Chen Wei',
      phone: '9345678901',
      email: 'chen@alibaba-test.com',
      company: 'Global Trade Co',
      product_name: 'Multi-head Weigher',
      country: 'India',
      state: 'Tamil Nadu'
    }
  // Super Admin audit S6: a configured Alibaba webhook now requires its shared secret on every call.
  }, null, { 'X-Webhook-Secret': 'ali-webhook-secret-demo' });
  test('Configured Alibaba lead ingested (201)', aliConfiguredRes.status === 201, 201, aliConfiguredRes.status);
  const aliLead = db.prepare('SELECT * FROM leads WHERE phone = ?').get('9345678901');
  test('Alibaba lead source is Alibaba', aliLead?.source === 'Alibaba', 'Alibaba', aliLead?.source);

  // Test IndiaMART real polling & deduplication logic with multi-enquiry payload
  const imMockEnquiries = [
    {
      UNIQUE_QUERY_ID: 'QID-IND-001',
      QUERY_TIME: '2026-09-25 10:15:00',
      SENDER_NAME: 'Anil Gupta',
      SENDER_MOBILE: '9811223344',
      SENDER_EMAIL: 'anil@guptapackaging.com',
      SENDER_COMPANY: 'Gupta Packaging Pvt Ltd',
      SENDER_STATE: 'Karnataka',
      SENDER_CITY: 'Bengaluru',
      QUERY_PRODUCT_NAME: 'Pouch Packing Machine',
      QUERY_MESSAGE: 'Need automatic pouch packing machine 50 bpm',
    },
    {
      UNIQUE_QUERY_ID: 'QID-IND-002',
      QUERY_TIME: '2026-09-25 10:20:00',
      SENDER_NAME: 'Sunita Reddy',
      SENDER_MOBILE: '9822334455',
      SENDER_EMAIL: 'sunita@reddyfoods.com',
      SENDER_COMPANY: 'Reddy Foods Ltd',
      SENDER_STATE: 'Tamil Nadu',
      SENDER_CITY: 'Chennai',
      QUERY_PRODUCT_NAME: 'Form Fill Seal Machine',
      QUERY_MESSAGE: 'Requirement for high speed FFS machine',
    },
  ];

  const imPollRes = await request('POST', '/api/leads/webhook/indiamart/poll', {
    mock_response: {
      CODE: 200,
      STATUS: 'SUCCESS',
      TOTAL_RECORDS: 2,
      RESPONSE: imMockEnquiries,
    },
  }, adminUser);
  test('Configured IndiaMART poll succeeds (200)', imPollRes.status === 200, 200, imPollRes.status);
  test('IndiaMART polled count is 2', imPollRes.body?.polled === 2, 2, imPollRes.body?.polled);
  test('IndiaMART created count is 2', imPollRes.body?.created === 2, 2, imPollRes.body?.created);
  test('IndiaMART duplicate count is 0', imPollRes.body?.duplicates === 0, 0, imPollRes.body?.duplicates);

  const imLead1 = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('QID-IND-001');
  test('IndiaMART lead 1 persisted in database', !!imLead1, true, !!imLead1);
  test('IndiaMART lead 1 source is IndiaMART', imLead1?.source === 'IndiaMART', 'IndiaMART', imLead1?.source);
  test('IndiaMART lead 1 product mapped correctly', imLead1?.product === 'Pouch Packing Machine', 'Pouch Packing Machine', imLead1?.product);
  test('IndiaMART lead 1 company mapped correctly', imLead1?.company === 'Gupta Packaging Pvt Ltd', 'Gupta Packaging Pvt Ltd', imLead1?.company);

  const imLead2 = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('QID-IND-002');
  test('IndiaMART lead 2 persisted in database', !!imLead2, true, !!imLead2);
  test('IndiaMART lead 2 source is IndiaMART', imLead2?.source === 'IndiaMART', 'IndiaMART', imLead2?.source);

  // Test Deduplication: Poll again with QID-IND-001 (duplicate) and QID-IND-003 (new)
  const imPoll2Res = await request('POST', '/api/leads/webhook/indiamart/poll', {
    mock_response: {
      CODE: 200,
      STATUS: 'SUCCESS',
      TOTAL_RECORDS: 2,
      RESPONSE: [
        imMockEnquiries[0], // Duplicate of QID-IND-001
        {
          UNIQUE_QUERY_ID: 'QID-IND-003',
          QUERY_TIME: '2026-09-25 10:30:00',
          SENDER_NAME: 'Mohan Lal',
          SENDER_MOBILE: '9833445566',
          SENDER_EMAIL: 'mohan@lalind.com',
          SENDER_COMPANY: 'Lal Industries',
          SENDER_STATE: 'Karnataka',
          SENDER_CITY: 'Hubballi',
          QUERY_PRODUCT_NAME: 'Multi-head Weigher',
          QUERY_MESSAGE: 'Inquiry for 14 head weigher',
        },
      ],
    },
  }, adminUser);
  test('Second IndiaMART poll succeeds (200)', imPoll2Res.status === 200, 200, imPoll2Res.status);
  test('Second IndiaMART poll reports 1 created', imPoll2Res.body?.created === 1, 1, imPoll2Res.body?.created);
  test('Second IndiaMART poll reports 1 duplicate', imPoll2Res.body?.duplicates === 1, 1, imPoll2Res.body?.duplicates);

  const qid1Count = db.prepare('SELECT COUNT(*) AS count FROM leads WHERE external_lead_id = ?').get('QID-IND-001').count;
  test('Deduplication verified: exactly 1 database row for QID-IND-001', qid1Count === 1, 1, qid1Count);

  const imLead3 = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('QID-IND-003');
  test('New enquiry QID-IND-003 persisted in database', !!imLead3, true, !!imLead3);

  // Also test LinkedIn Lead Gen answers array parsing
  const liAnswersRes = await request('POST', '/api/leads/webhook/linkedin', {
    formResponse: {
      leadGenFormResponseId: 'LI-GEN-002',
      form_name: 'Industrial Machinery Inquiries',
      answers: [
        { question: 'first_name', value: 'Vikram' },
        { question: 'last_name', value: 'Seth' },
        { question: 'phone_number', value: '9456789012' },
        { question: 'email_address', value: 'vikram@sethengg.com' },
        { question: 'company_name', value: 'Seth Engineering' },
        { question: 'state', value: 'Karnataka' },
        { question: 'city', value: 'Bengaluru' },
        { question: 'machine_requirement', value: 'Vacuum Packaging Machine' },
      ],
    },
  }, null, { 'x-linkedin-signature': 'li-token-xyz' });
  test('Configured LinkedIn lead with answers array ingested (201)', liAnswersRes.status === 201, 201, liAnswersRes.status);
  const liLead2 = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get('LI-GEN-002');
  test('LinkedIn lead parsed name from answers array', liLead2?.name === 'Vikram Seth', 'Vikram Seth', liLead2?.name);
  test('LinkedIn lead parsed product from answers array', liLead2?.product === 'Vacuum Packaging Machine', 'Vacuum Packaging Machine', liLead2?.product);
  test('LinkedIn lead parsed company from answers array', liLead2?.company === 'Seth Engineering', 'Seth Engineering', liLead2?.company);

  console.log('\n--- Section 3: Native Server-Side PDF Generation for Quotations ---');
  // Seed a lead and quotation
  const leadId = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads
    (id, name, phone, email, company, source, product, state, branch, status, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', ?, ?)`).run(
    leadId, 'Alpha Corp', '9998887770', 'alpha@corp.test', 'Alpha Corp Ltd', 'Website',
    'Automatic Form Fill Seal Machine', 'Maharashtra', 'MUM', adminUser.id, Date.now()
  );

  const quoteId = db.nextSequentialId('quotations', 'QT-');
  db.prepare(`INSERT INTO quotations
    (id, lead_id, item, amount, status, approval_status, valid_till, created_by, created_at)
    VALUES (?, ?, 'Automated Packaging System TP-500', 1180000, 'draft', 'pending_approval', '2026-10-25', ?, ?)`).run(
    quoteId, leadId, adminUser.id, Date.now()
  );

  // Direct service test
  const pdfBuffer = await generateQuotationPdf(quoteId);
  test('generateQuotationPdf returns a Buffer', Buffer.isBuffer(pdfBuffer), true, Buffer.isBuffer(pdfBuffer));
  const pdfHeader = pdfBuffer.slice(0, 5).toString('utf8');
  test('Generated PDF starts with %PDF-', pdfHeader === '%PDF-', '%PDF-', pdfHeader);
  test('Generated PDF buffer has non-trivial size (> 2KB)', pdfBuffer.length > 2000, true, pdfBuffer.length);

  // HTTP Endpoint test
  const pdfHttpRes = await request('GET', `/api/quotations/${quoteId}/pdf`, null, adminUser);
  test('GET /api/quotations/:id/pdf returns 200', pdfHttpRes.status === 200, 200, pdfHttpRes.status);
  test('Content-Type is application/pdf', pdfHttpRes.headers['content-type'] === 'application/pdf', 'application/pdf', pdfHttpRes.headers['content-type']);
  test('Downloaded stream starts with %PDF-', pdfHttpRes.rawBuffer.slice(0, 5).toString('utf8') === '%PDF-', true, true);

  console.log('\n--- Section 4: Digital Signature Pad for Service Visit / Installation Sign-off ---');
  // 1. Installation sign-off
  const orderId = db.nextSequentialId('orders', 'ORD-');
  db.prepare(`INSERT INTO orders
    (id, lead_id, quote_id, item, amount, stage, payment_status, installation_status, installation_started_at, installation_engineer_id, order_date)
    VALUES (?, ?, ?, 'Pouch Packer', 1180000, 'stage_6b', 'advance_paid', 'scheduled', ?, ?, ?)`).run(
    orderId, leadId, quoteId, Date.now() - 3600000, engUser.id, '2026-09-25'
  );

  // Sign off with signature
  const signOffRes = await request('POST', `/api/orders/${orderId}/installation/sign-off`, {
    customer_name: 'Rajesh Mehta',
    signoff_notes: 'Machine commissioned successfully',
    signature_data: TINY_PNG_BASE64
  }, engUser);
  test('Installation sign-off with signature returns 200', signOffRes.status === 200, 200, signOffRes.status);
  test('Sign-off response reports signature_captured: true', signOffRes.body?.signature_captured === true, true, signOffRes.body?.signature_captured);

  const orderInDb = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  test('Order installation_signature_path is saved', !!orderInDb?.installation_signature_path, true, !!orderInDb?.installation_signature_path);
  test('Order customer signoff name matches', orderInDb?.installation_customer_signoff_name === 'Rajesh Mehta', 'Rajesh Mehta', orderInDb?.installation_customer_signoff_name);

  // Fetch signature image
  const getSigRes = await request('GET', `/api/orders/${orderId}/installation/signature`, null, engUser);
  test('GET /api/orders/:id/installation/signature returns 200', getSigRes.status === 200, 200, getSigRes.status);
  test('Signature file is image/png', getSigRes.headers['content-type'].includes('image/png'), true, getSigRes.headers['content-type']);

  // Graceful degradation test on installation (no signature)
  const order2Id = db.nextSequentialId('orders', 'ORD-');
  db.prepare(`INSERT INTO orders
    (id, lead_id, quote_id, item, amount, stage, payment_status, installation_status, installation_started_at, installation_engineer_id, order_date)
    VALUES (?, ?, NULL, 'Pouch Packer 2', 1180000, 'stage_6b', 'advance_paid', 'scheduled', ?, ?, ?)`).run(
    order2Id, leadId, Date.now() - 3600000, engUser.id, '2026-09-25'
  );
  const signOffNoSigRes = await request('POST', `/api/orders/${order2Id}/installation/sign-off`, {
    customer_name: 'Suresh Kumar',
    signoff_notes: 'Sign-off without digital pad'
  }, engUser);
  test('Installation sign-off without signature returns 200 (graceful degradation)', signOffNoSigRes.status === 200, 200, signOffNoSigRes.status);
  test('Sign-off response reports signature_captured: false', signOffNoSigRes.body?.signature_captured === false, false, signOffNoSigRes.body?.signature_captured);

  // 2. Service Complaint resolution with signature
  const complaintId = db.nextSequentialId('service_complaints', 'SC-');
  db.prepare(`INSERT INTO service_complaints
    (id, name, phone, email, complaint, state, status, owner_id, logged_by, visit_started_at, created_at)
    VALUES (?, 'Alpha Corp', '9998887770', 'alpha@corp.test', 'Heating coil malfunction', 'Maharashtra', 'in_progress', ?, ?, ?, ?)`).run(
    complaintId, engUser.id, adminUser.id, Date.now() - 7200000, Date.now()
  );

  const resolveSigRes = await request('PATCH', `/api/service-complaints/${complaintId}/resolve`, {
    resolution_notes: 'Replaced faulty heating coil',
    signature_data: TINY_PNG_BASE64
  }, engUser);
  test('Service complaint resolve with signature returns 200', resolveSigRes.status === 200, 200, resolveSigRes.status);
  test('Service complaint resolve response reports signature_captured: true', resolveSigRes.body?.signature_captured === true, true, resolveSigRes.body?.signature_captured);
  const scInDb = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(complaintId);
  test('Service complaint customer_signature_path is saved', !!scInDb?.customer_signature_path, true, !!scInDb?.customer_signature_path);

  // Fetch service complaint signature
  const getScSigRes = await request('GET', `/api/service-complaints/${complaintId}/signature`, null, engUser);
  test('GET /api/service-complaints/:id/signature returns 200', getScSigRes.status === 200, 200, getScSigRes.status);
  test('Service signature file is image/png', getScSigRes.headers['content-type'].includes('image/png'), true, getScSigRes.headers['content-type']);

  // Graceful degradation test on complaint (no signature)
  const complaint2Id = db.nextSequentialId('service_complaints', 'SC-');
  db.prepare(`INSERT INTO service_complaints
    (id, name, phone, email, complaint, state, status, owner_id, logged_by, visit_started_at, created_at)
    VALUES (?, 'Beta Corp', '9998887771', 'beta@corp.test', 'Sensor lens dirty', 'Maharashtra', 'in_progress', ?, ?, ?, ?)`).run(
    complaint2Id, engUser.id, adminUser.id, Date.now() - 7200000, Date.now()
  );
  const resolveNoSigRes = await request('PATCH', `/api/service-complaints/${complaint2Id}/resolve`, {
    resolution_notes: 'Cleaned sensor lens'
  }, engUser);
  test('Service complaint resolve without signature returns 200 (graceful degradation)', resolveNoSigRes.status === 200, 200, resolveNoSigRes.status);
  const sc2InDb = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(complaint2Id);
  test('Service complaint status is resolved', sc2InDb?.status === 'resolved', 'resolved', sc2InDb?.status);
  test('Service complaint customer_signature_path is null', sc2InDb?.customer_signature_path === null, null, sc2InDb?.customer_signature_path);

  // Cleanup child server. Wait for it to actually exit: kill() only signals, and an in-flight
  // request can still write its signature after we return, leaving the file behind.
  await (async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, new Promise(r => setTimeout(r, 5000))]);
  })();

  // Signature captures are written to this run's UPLOAD_DIR/signatures (that is the behaviour
  // under test). Diff against a startup snapshot (the isolated root is also removed on exit).
  try {
    for (const f of (fs.existsSync(signatureDir) ? fs.readdirSync(signatureDir) : [])) {
      if (signaturesBefore.has(f)) continue;
      const onDisk = path.join(signatureDir, f);
      if (fs.existsSync(onDisk)) fs.unlinkSync(onDisk);
    }
  } catch (_) {}

  const total = results.length;
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;

  console.log('\n-----------------------------------------------------------');
  console.log(`TOTAL CHECKS: ${total} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('-----------------------------------------------------------');

  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  if (failed > 0) process.exit(1);
}

run().catch(async (err) => {
  console.error('Test run error:', err);
  if (child) child.kill();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  process.exit(1);
});
