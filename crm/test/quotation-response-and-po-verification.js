const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap, required BEFORE ../db and ../middleware/auth. It pins the JWT
// signing key in this process, and the spawned server below inherits the same pinned value via
// {...process.env}. Without it, server.js loads JWT_SECRET from .env at startup while this
// process falls back to the dev literal, the two sides sign and verify with different keys, and
// every authenticated request comes back 401.
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-response-and-po', isolate: true });

const runId = `AUTOMATED_QUOTE_PO_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const projectRoot = path.join(__dirname, '..');
process.env.TEST_DB_PATH = dbPath;

const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}

function token(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined || body === null ? '' : JSON.stringify(body);
    const headers = { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) };
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, body: parsed, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function requestMultipart(route, fields, file, user) {
  return new Promise((resolve, reject) => {
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    let bodyBuffer = Buffer.alloc(0);

    for (const [key, value] of Object.entries(fields || {})) {
      if (value !== undefined && value !== null) {
        const fieldPart = `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
        bodyBuffer = Buffer.concat([bodyBuffer, Buffer.from(fieldPart, 'utf8')]);
      }
    }

    if (file) {
      const fileHeader = `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldname}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`;
      bodyBuffer = Buffer.concat([bodyBuffer, Buffer.from(fileHeader, 'utf8'), file.buffer, Buffer.from('\r\n', 'utf8')]);
    }

    bodyBuffer = Buffer.concat([bodyBuffer, Buffer.from(`--${boundary}--\r\n`, 'utf8')]);

    const headers = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': bodyBuffer.length,
    };
    if (user) headers.Cookie = `tp_token=${token(user)}`;

    const req = http.request(`${baseUrl}${route}`, { method: 'POST', headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    req.write(bodyBuffer);
    req.end();
  });
}

function addUser(name, email, tier, state, scope) {
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(
      name, email, 'test-only', tier === 'super_admin' ? 'admin' : 'staff', tier,
      scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'),
      state || null, state ? branchForState(state) : null, Date.now()
    );
  const id = Number(result.lastInsertRowid);
  return {
    id, name, role: tier === 'super_admin' ? 'admin' : 'staff',
    tier, access_scope: scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only'),
    state: state || null, branch: state ? branchForState(state) : null
  };
}

function addLead(ownerId, state = 'Karnataka', product = 'Packaging Machine') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, 'Test Customer Pvt Ltd', '919876543210', `${runId}@testcorp.in`, 'Test Industries',
      'Website', product, state, 'Bengaluru', branchForState(state), 'PO Workflow Test',
      'assigned', ownerId, 4, Date.now(), Date.now()
    );
  return id;
}

function addTids(leadId, userId) {
  const info = db.prepare(`INSERT INTO technical_data (
    lead_id, status, technical_input, pouch_type, filling_range, speed_ppm,
    sealing_type, electrical_spec, compressed_air, updated_by, created_at, updated_at
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    leadId, 'completed', 'Granule Packaging Machine Spec', 'Center Seal Pouch',
    '100g - 1kg', '60 ppm', 'Heat Seal', '415V, 3 Phase, 50Hz', '6 bar, 20 CFM',
    userId, Date.now(), Date.now()
  );
  return info.lastInsertRowid;
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => request('GET', '/api/quotations').then((response) => {
      if (response.status === 401) return resolve();
      if (Date.now() - started > 90000) return reject(new Error('server did not become ready'));
      setTimeout(check, 100);
    }).catch(() => {
      if (Date.now() - started > 90000) return reject(new Error('server did not start'));
      setTimeout(check, 100);
    });
    check();
  });
}

async function run() {
  const admin = addUser('Admin User', `admin_${runId}@example.com`, 'super_admin');
  const rep = addUser('Sales Rep', `rep_${runId}@example.com`, 'sales_executive', 'Karnataka');
  const prod = addUser('Production Head', `prod_${runId}@example.com`, 'production', null, 'all_india');

  const leadId = addLead(rep.id);
  const tidsId = addTids(leadId, rep.id);

  port = 45000 + Math.floor(Math.random() * 1000);
  baseUrl = `http://127.0.0.1:${port}`;
  // D-B (P17): this suite is about customer responses and PO conversion, not hand-typed items, so the item is put on the price list at the same price (totals
  // unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('QR-VFFS-1000', 'High Speed Packaging Line TP-VFFS-1000', 850000, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('QR-SW-200', 'Secondary Wrapper TP-SW-200', 450000, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('QR-BELT', 'Spare Conveyor Belt', 75000, Date.now());
  child = spawn('node', ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), TEST_DB_PATH: dbPath },
    stdio: 'inherit',
  });

  await waitForServer();

  // Test 1: Create Draft Quotation linked to TIDS
  const qRes = await request('POST', '/api/quotations', {
    lead_id: leadId,
    item: 'High Speed Packaging Line TP-VFFS-1000',
    amount: '850000',
    valid_till: '2026-12-31',
    technical_data_id: tidsId,
  }, rep);
  test('Quotation created with TIDS link', qRes.status === 201 && qRes.body.id, 201, `${qRes.status} (id: ${qRes.body.id})`);
  const qid = qRes.body.id;

  // Send quotation (moves Draft -> Sent)
  await request('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, rep);

  // Test 2: Phase 1 — Customer Response: Negotiation & Counter-Offer
  const negRes = await request('POST', `/api/quotations/${qid}/customer-response`, {
    outcome: 'Requested changes',
    channel: 'Phone Call',
    counter_offer_amount: '780000',
    negotiation_notes: 'Client requests 8% discount and 2-year AMC inclusion',
    next_followup_at: '2026-09-25T14:30:00.000Z',
    notes: 'Long phone discussion with plant manager Mr. Sharma',
  }, rep);
  test('Customer negotiation response recorded (200)', negRes.status === 200, 200, `${negRes.status}`);

  const qAfterNeg = await request('GET', `/api/quotations/${qid}`, null, rep);
  test('Negotiation fields stored in DB',
    qAfterNeg.body.customer_response === 'Requested changes' &&
    qAfterNeg.body.counter_offer_amount === '780000' &&
    qAfterNeg.body.negotiation_notes.includes('2-year AMC') &&
    qAfterNeg.body.next_followup_at > 0,
    'All negotiation fields present',
    `Outcome=${qAfterNeg.body.customer_response}, Counter=${qAfterNeg.body.counter_offer_amount}, Followup=${qAfterNeg.body.next_followup_at}`
  );

  // Test 3: Phase 1 — Rejection Loss Intelligence Validation (Mandatory loss_reason)
  const q2Res = await request('POST', '/api/quotations', {
    lead_id: leadId,
    item: 'Secondary Wrapper TP-SW-200',
    amount: '450000',
    valid_till: '2026-12-31',
  }, rep);
  const qid2 = q2Res.body.id;
  await request('POST', `/api/quotations/${qid2}/send`, { channel: 'WhatsApp' }, rep);

  // Rejection without loss_reason should fail with 400
  const rejNoReason = await request('POST', `/api/quotations/${qid2}/customer-response`, {
    outcome: 'Rejected',
    notes: 'Customer passed on this offer',
  }, rep);
  test('Rejection without loss_reason blocked with 400', rejNoReason.status === 400 && rejNoReason.body.error.includes('loss_reason is required'), 400, `${rejNoReason.status}: ${rejNoReason.body.error}`);

  // Rejection with invalid loss_reason should fail with 400
  const rejInvalidReason = await request('POST', `/api/quotations/${qid2}/customer-response`, {
    outcome: 'Rejected',
    loss_reason: 'unsupported_random_reason',
  }, rep);
  test('Rejection with invalid loss_reason taxonomy blocked with 400', rejInvalidReason.status === 400, 400, `${rejInvalidReason.status}: ${rejInvalidReason.body.error}`);

  // Rejection with valid loss_reason & competitor intelligence
  const rejValid = await request('POST', `/api/quotations/${qid2}/customer-response`, {
    outcome: 'Rejected',
    loss_reason: 'lost_to_competitor',
    competitor_name: 'Nichrome India',
    competitor_price: '410000',
    loss_notes: 'Competitor offered faster 3-week delivery and local service station',
  }, rep);
  test('Rejection with structured loss intelligence recorded (200)', rejValid.status === 200, 200, `${rejValid.status}`);

  const q2AfterRej = await request('GET', `/api/quotations/${qid2}`, null, rep);
  test('Loss taxonomy & competitor intelligence stored in DB',
    q2AfterRej.body.status === 'rejected' &&
    q2AfterRej.body.loss_reason === 'lost_to_competitor' &&
    q2AfterRej.body.competitor_name === 'Nichrome India' &&
    q2AfterRej.body.competitor_price === '410000' &&
    q2AfterRej.body.loss_notes.includes('local service station'),
    'All loss intelligence fields present',
    `Status=${q2AfterRej.body.status}, Reason=${q2AfterRej.body.loss_reason}, Comp=${q2AfterRej.body.competitor_name}`
  );

  // Test 4: Phase 2 — Customer Acceptance & Quotation-to-Order Conversion with PO details & File Upload
  const acceptRes = await request('POST', `/api/quotations/${qid}/customer-response`, {
    outcome: 'Accepted',
    notes: 'Customer accepted final commercial terms and issued PO',
  }, rep);
  test('Quotation accepted (status = accepted)', acceptRes.body.status === 'accepted', 'accepted', acceptRes.body.status);

  // Win quotation using multipart/form-data with PO file and terms
  const dummyPoContent = Buffer.from('%PDF-1.4 Mock Customer Purchase Order for Technopac Machine TP-VFFS-1000', 'utf8');
  const winRes = await requestMultipart(`/api/quotations/${qid}/win`, {
    customer_po_number: 'PO-TP-2026-9812',
    customer_po_date: '2026-09-18',
    payment_terms: '30% Advance, 70% Before Dispatch',
    agreed_delivery_date: '2026-11-20',
  }, {
    fieldname: 'customer_po_file',
    filename: 'Customer_PO_9812.pdf',
    contentType: 'application/pdf',
    buffer: dummyPoContent,
  }, rep);

  test('Quotation converted to Order via multipart upload (200)', winRes.status === 200 && winRes.body.order_id, 200, `${winRes.status} (order_id: ${winRes.body.order_id})`);
  const orderId = winRes.body.order_id;

  // Test 5: Verify Order Record in DB
  const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  test('Order captures customer_po_number', orderRow.customer_po_number === 'PO-TP-2026-9812', 'PO-TP-2026-9812', orderRow.customer_po_number);
  test('Order captures customer_po_date', Number.isFinite(orderRow.customer_po_date) && orderRow.customer_po_date > 0, true, `${orderRow.customer_po_date}`);
  test('Order captures payment_terms', orderRow.payment_terms === '30% Advance, 70% Before Dispatch', '30% Advance, 70% Before Dispatch', orderRow.payment_terms);
  test('Order captures agreed_delivery_date', Number.isFinite(orderRow.agreed_delivery_date) && orderRow.agreed_delivery_date > 0, true, `${orderRow.agreed_delivery_date}`);
  test('Order stores customer_po_file filename', !!orderRow.customer_po_file && orderRow.customer_po_file.includes('Customer_PO_9812.pdf'), true, orderRow.customer_po_file);
  test('Preserves quotation, lead and TIDS linkage', orderRow.quote_id === qid && orderRow.lead_id === leadId && orderRow.technical_data_id === tidsId, true, `quote=${orderRow.quote_id}, lead=${orderRow.lead_id}, tids=${orderRow.technical_data_id}`);

  // Test 6: Verify File Exists on Disk
  const savedFilePath = path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'orders', 'po', orderRow.customer_po_file);
  const fileExists = fs.existsSync(savedFilePath);
  test('PO file saved to disk in uploads/orders/po/', fileExists, true, `${savedFilePath} (exists: ${fileExists})`);

  // Test 7: Verify PO Download Endpoint
  const downloadRes = await request('GET', `/api/orders/${orderId}/po/download`, null, rep);
  test('GET /api/orders/:id/po/download returns 200', downloadRes.status === 200, 200, `${downloadRes.status}`);

  // Test 8: Approvals endpoint for Production. 19 Dec 2026 (owner decision X4): Production keeps the customer PO number
  // but never the payment terms or the original PO file (it carries prices); it uses the manufacturing sheet instead.
  const approvalsRes = await request('GET', `/api/orders/${orderId}/approvals`, null, prod);
  const prodPo = await request('GET', `/api/orders/${orderId}/po/download`, null, prod);
  test('GET /api/orders/:id/approvals gives Production the PO number, without payment terms or the original PO file',
    approvalsRes.body.order &&
    approvalsRes.body.order.customer_po_number === 'PO-TP-2026-9812' &&
    approvalsRes.body.order.payment_terms === undefined &&
    approvalsRes.body.order.customer_po_file === undefined &&
    prodPo.status === 403,
    'PO number only; terms and file hidden; PO download refused',
    `PO=${approvalsRes.body.order?.customer_po_number}, Terms=${approvalsRes.body.order?.payment_terms}, file=${approvalsRes.body.order?.customer_po_file}, download=${prodPo.status}`
  );

  // Test 9: Stage 6A Gating Preserved — Cannot dispatch before Engineering Freeze
  const prematureDispatch = await request('PATCH', `/api/orders/${orderId}/dispatch`, { courier_name: 'FastCargo' }, prod);
  test('Premature dispatch gated by Stage 6A (blocked with 409)', prematureDispatch.status === 409, 409, `${prematureDispatch.status}: ${prematureDispatch.body?.error}`);

  // Test 10: Backward Compatibility: Winning quotation via JSON / empty body still works cleanly
  const q3Res = await request('POST', '/api/quotations', {
    lead_id: leadId,
    item: 'Spare Conveyor Belt',
    amount: '75000',
  }, rep);
  const qid3 = q3Res.body.id;
  await request('POST', `/api/quotations/${qid3}/send`, { channel: 'Email' }, rep);
  await request('POST', `/api/quotations/${qid3}/customer-response`, { outcome: 'Accepted' }, rep);

  const winJsonRes = await request('POST', `/api/quotations/${qid3}/win`, {
    customer_po_number: 'PO-LEGACY-001',
    payment_terms: '100% Advance',
  }, rep);
  test('Backward compatibility: POST /:id/win with JSON body creates order cleanly (200)',
    winJsonRes.status === 200 && winJsonRes.body.order_id,
    200,
    `${winJsonRes.status} (order_id: ${winJsonRes.body.order_id})`
  );

  const legacyOrderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(winJsonRes.body.order_id);
  test('JSON win stores customer_po_number and payment_terms without file',
    legacyOrderRow.customer_po_number === 'PO-LEGACY-001' && legacyOrderRow.customer_po_file === null,
    true,
    `PO=${legacyOrderRow.customer_po_number}, File=${legacyOrderRow.customer_po_file}`
  );

  // Cleanup saved test file
  if (fileExists) {
    try { fs.unlinkSync(savedFilePath); } catch (_) {}
  }
}

run().then(() => {
  console.log('\n--- VERIFICATION SUMMARY ---');
  const passed = results.filter((r) => r.passed).length;
  console.log(`Passed: ${passed}/${results.length}`);
  if (child) child.kill();
  try { if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath); } catch (_) {}
  process.exit(passed === results.length ? 0 : 1);
}).catch((err) => {
  console.error('Test error:', err);
  if (child) child.kill();
  try { if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath); } catch (_) {}
  process.exit(1);
});
