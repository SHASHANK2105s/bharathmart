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
// isolate:true gives this run its own root under %TEMP% (DB, backups, marker, artifacts).
const tb = require('./_bootstrap');
tb.setup({ name: 'dispatch-modal', isolate: true });

const runId = `DISPATCH_MODAL_VERIFY_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const projectRoot = path.join(__dirname, '..');
// Uploaded dispatch documents go to this run's own folder, never the real uploads/ tree.
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');

const db = require('../db');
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

function requestMultipartPatch(route, fields, file, user) {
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

    const req = http.request(`${baseUrl}${route}`, { method: 'PATCH', headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch (_) { parsed = data; }
        resolve({ status: res.statusCode, body: parsed, headers: res.headers });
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

function addLead(ownerId, state = 'Maharashtra', product = 'Powder Packing Machine') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      id, 'Apex Foods Ltd', '919123456780', `${runId}@apexfoods.in`, 'Apex Foods',
      'Website', product, state, 'Mumbai', branchForState(state), 'Dispatch Test Lead',
      'assigned', ownerId, 4, Date.now(), Date.now()
    );
  return id;
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => request('GET', '/api/orders').then((response) => {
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

// A customer PO counts only when it is complete (number, date, document, value equal to the accepted quotation).
function completeCustomerPo(orderId) {
  if (!db.prepare('PRAGMA table_info(orders)').all().some((c) => c.name === 'customer_po_amount')) db.exec('ALTER TABLE orders ADD COLUMN customer_po_amount REAL');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const total = db.prepare('SELECT total_amount FROM quotations WHERE id = ?').get(o.quote_id).total_amount;
  db.prepare('UPDATE orders SET customer_po_file = ?, customer_po_amount = ?, customer_po_date = COALESCE(customer_po_date, ?) WHERE id = ?').run('fixture-po.pdf', total, Date.now(), orderId);
}

async function run() {
  const admin = addUser('Admin User', `admin_${runId}@example.com`, 'super_admin');
  const rep = addUser('Sales Rep', `rep_${runId}@example.com`, 'sales_executive', 'Maharashtra');
  const prod = addUser('Production Head', `prod_${runId}@example.com`, 'production', null, 'all_india');
  const outsider = addUser('Outsider Rep', `out_${runId}@example.com`, 'sales_executive', 'Karnataka');
  // D-E (P17): production needs an advance verified by Accounts; this Accounts user records it.
  const accounts = addUser('Accounts Officer', `acc_${runId}@example.com`, 'accounts', null, 'all_india');

  const leadId = addLead(rep.id);

  port = 46000 + Math.floor(Math.random() * 1000);
  baseUrl = `http://127.0.0.1:${port}`;
  // D-B (P17): this suite is about dispatch and Stage 6A gates, not hand-typed items, so its items are put on the price list at the same prices
  // (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DM-FILLER-500', 'Automated Powder Filler TP-500', 650000, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DM-ROTARY-800', 'Rotary Pouch Packaging Line TP-800', 950000, Date.now());
  child = spawn('node', ['server.js'], {
    cwd: projectRoot,
    env: tb.spawnEnv({ PORT: String(port) }),
    stdio: 'inherit',
  });

  await waitForServer();

  // 1. Create Quotation & convert to Order
  const qRes = await request('POST', '/api/quotations', {
    lead_id: leadId,
    item: 'Automated Powder Filler TP-500',
    amount: '650000',
    valid_till: '2026-12-31',
  }, rep);
  const qid = qRes.body.id;
  await request('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, rep);
  await request('POST', `/api/quotations/${qid}/customer-response`, {
    outcome: 'Accepted',
    notes: 'Order confirmed with PO',
  }, rep);

  const winRes = await request('POST', `/api/quotations/${qid}/win`, {
    customer_po_number: 'PO-APEX-9921',
    customer_po_date: '2026-09-18',
    payment_terms: '30% Advance, 70% Before Dispatch',
    agreed_delivery_date: '2026-10-15',
  }, rep);
  test('Quotation converted to Order', winRes.status === 200 && winRes.body.order_id, 200, `${winRes.status} (order_id: ${winRes.body.order_id})`);
  const orderId = winRes.body.order_id;

  // 2. Dispatch Gating Check 1: Order is at 'Order Received'
  const dispatchBlocked1 = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
    dispatch_carrier: 'VRL Logistics',
    dispatch_reference: 'LR-1001',
    dispatch_vehicle_number: 'MH-04-AB-1234',
  }, prod);
  test('Dispatch blocked when order stage is Order Received (409)', dispatchBlocked1.status === 409, 409, `${dispatchBlocked1.status}: ${dispatchBlocked1.body.error}`);

  // 2. Confirm order
  // POST /api/orders/:id/confirm is gated by requireTier(...APPROVAL_TIERS) where
  // APPROVAL_TIERS = ['production', ...MANAGEMENT_TIERS] (routes/orders.js:100,203). A sales rep
  // correctly gets 403 here, which cascaded into every later stage transition failing with 409
  // ("Order confirmation is required before dispatch"). The product guard is right; the suite
  // already creates a `production` user, so confirm as them. The 200 assertion is unchanged.
  // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
  // was: const confirmRes = await request('POST', `/api/orders/${orderId}/confirm`, null, prod);
  require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
  const poMissing = await request('POST', `/api/orders/${orderId}/confirm`, null, admin);
  test('Confirmation refused while the customer PO has no document and value (409)', poMissing.status === 409 && /Customer PO is incomplete/.test(poMissing.body.error), 409, `${poMissing.status} ${poMissing.body.error}`);
  completeCustomerPo(orderId);
  const confirmRes = await request('POST', `/api/orders/${orderId}/confirm`, null, admin); // Super Admin (doc 2.1); the test data has no Maharashtra branch for a Branch Head
  test('Order confirmation succeeded (200)', confirmRes.status === 200, 200, `${confirmRes.status} ${(confirmRes.body && confirmRes.body.error) || ''}`);

  // 3. Stage 6A Gate: advancing to 'Production & Dispatch' blocked while approvals pending
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  const advanceBlocked = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, admin);
  test('Advancing stage blocked by pending Stage 6A approvals (409)',
    advanceBlocked.status === 409 && advanceBlocked.body.error.includes('Post-order technical approvals'),
    409,
    `${advanceBlocked.status}: ${advanceBlocked.body.error}`
  );

  // 4. Complete all Stage 6A engineering approvals
  const approvalItems = [
    'technical_questionnaire',
    'machine_approval',
    'layout_approval',
    'utility_confirmation',
    'drawing_approval',
    'customer_signoff',
    'engineering_freeze',
  ];
  for (const item of approvalItems) {
    const appRes = await request('PATCH', `/api/orders/${orderId}/approvals/${item}`, {
      status: 'approved',
      notes: `${item} verified for Apex Foods`,
    }, prod);
    if (appRes.status !== 200) {
      throw new Error(`Failed to approve ${item}: ${JSON.stringify(appRes.body)}`);
    }
  }

  // Verify approvals endpoint reports production_ready = true
  const approvalsStatus = await request('GET', `/api/orders/${orderId}/approvals`, null, prod);
  test('Order is now production_ready / frozen', approvalsStatus.body.production_ready === true, true, approvalsStatus.body.production_ready);

  // D-E (P17): approvals done but no verified advance yet -> still refused; then Accounts records the advance.
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  const advanceNoMoney = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, admin);
  test('D-E: advancing without a verified advance is refused (409 AWAITING_VERIFIED_ADVANCE)', advanceNoMoney.status === 409 && advanceNoMoney.body.code === 'AWAITING_VERIFIED_ADVANCE', 409, `${advanceNoMoney.status} ${advanceNoMoney.body && advanceNoMoney.body.code}`);
  const advancePaid = await request('POST', `/api/accounts/orders/${orderId}/payments`, { type: 'advance', amount: 100000, payment_method: 'NEFT', reference_number: 'UTR-DM-1' }, accounts);
  test('D-E: Accounts records the advance (201, verified money)', advancePaid.status === 201, 201, `${advancePaid.status} ${advancePaid.body && advancePaid.body.error}`);
  // 5. Advance order to 'Production & Dispatch' (now unblocked)
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  const advanceOk = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, admin);
  test('Order successfully advanced to Production & Dispatch (200)', advanceOk.status === 200, 200, advanceOk.status);

  // 5. Test Backward-Compatible JSON Dispatch with Vehicle Number
  const jsonDispatchRes = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
    dispatch_date: '2026-09-20',
    dispatch_carrier: 'VRL Logistics Ltd',
    dispatch_reference: 'LR-MUM-88992',
    dispatch_vehicle_number: 'MH-04-EF-9988',
    dispatch_notes: 'Driver: Ramesh (9820011223), Insured via National Insurance',
  }, prod);
  test('JSON Dispatch recorded successfully (200)', jsonDispatchRes.status === 200, 200, jsonDispatchRes.status);

  // Verify database state for Order
  const orderAfterJson = await request('GET', `/api/orders/${orderId}/approvals`, null, prod);
  test('Order approvals metadata includes dispatch_vehicle_number',
    orderAfterJson.body.order.dispatch_vehicle_number === 'MH-04-EF-9988',
    'MH-04-EF-9988',
    orderAfterJson.body.order.dispatch_vehicle_number
  );

  const allOrdersRes = await request('GET', '/api/orders', null, prod);
  const matchedOrder = allOrdersRes.body.find((o) => o.id === orderId);
  test('GET /api/orders includes dispatch fields',
    matchedOrder &&
    matchedOrder.dispatch_status === 'dispatched' &&
    matchedOrder.dispatch_carrier === 'VRL Logistics Ltd' &&
    matchedOrder.dispatch_reference === 'LR-MUM-88992' &&
    matchedOrder.dispatch_vehicle_number === 'MH-04-EF-9988' &&
    matchedOrder.production_status === 'complete',
    true,
    Boolean(matchedOrder && matchedOrder.dispatch_vehicle_number === 'MH-04-EF-9988')
  );

  // 6. Create Order 2 to verify Multipart Dispatch & Document Attachment
  const q2Res = await request('POST', '/api/quotations', {
    lead_id: leadId,
    item: 'Rotary Pouch Packaging Line TP-800',
    amount: '950000',
    valid_till: '2026-12-31',
  }, rep);
  const q2Id = q2Res.body.id;
  await request('POST', `/api/quotations/${q2Id}/send`, { channel: 'Email' }, rep);
  await request('POST', `/api/quotations/${q2Id}/customer-response`, { outcome: 'Accepted' }, rep);
  const win2Res = await request('POST', `/api/quotations/${q2Id}/win`, { customer_po_number: 'PO-APEX-9950' }, rep);
  const order2Id = win2Res.body.order_id;
  // was: await request('POST', `/api/orders/${order2Id}/confirm`, null, prod); (Super Admin audit S1)
  require('./_bootstrap').givePaymentPlan(order2Id); // D1 (13 Dec 2026): confirmation needs a payment plan
  completeCustomerPo(order2Id);
  await request('POST', `/api/orders/${order2Id}/confirm`, null, admin); // Super Admin (doc 2.1); the test data has no Maharashtra branch for a Branch Head
  for (const item of approvalItems) {
    await request('PATCH', `/api/orders/${order2Id}/approvals/${item}`, { status: 'approved' }, prod);
  }
  await request('POST', `/api/accounts/orders/${order2Id}/payments`, { type: 'advance', amount: 100000, payment_method: 'NEFT', reference_number: 'UTR-DM-2' }, accounts); // D-E (P17)
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  await request('PATCH', `/api/orders/${order2Id}`, { stage: 'Production & Dispatch' }, admin);

  // 7. Test File Extension Security Validation (Rejecting .exe/.sh)
  const invalidUploadRes = await requestMultipartPatch(
    `/api/orders/${order2Id}/dispatch`,
    {
      dispatch_carrier: 'TCI Freight',
      dispatch_reference: 'LR-88221',
      dispatch_vehicle_number: 'MH-12-XX-0001',
    },
    {
      fieldname: 'dispatch_file',
      filename: 'malicious.exe',
      contentType: 'application/octet-stream',
      buffer: Buffer.from('MZ...fake-binary-content'),
    },
    prod
  );
  test('Invalid file extension (.exe) rejected with 400', invalidUploadRes.status === 400, 400, `${invalidUploadRes.status}: ${invalidUploadRes.body.error}`);

  // 8. Test Multipart FormData Dispatch with valid LR document upload (.pdf)
  const pdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
  const validUploadRes = await requestMultipartPatch(
    `/api/orders/${order2Id}/dispatch`,
    {
      dispatch_date: '2026-09-21',
      dispatch_carrier: 'Safechem Transporters',
      dispatch_reference: 'LR-SF-55441',
      dispatch_vehicle_number: 'MH-02-GH-4455',
      dispatch_notes: 'Delivery Challan DC/2026/099 signed and attached',
    },
    {
      fieldname: 'dispatch_file',
      filename: 'apex_delivery_challan.pdf',
      contentType: 'application/pdf',
      buffer: pdfBuffer,
    },
    prod
  );
  test('Multipart dispatch with PDF LR upload succeeded (200)', validUploadRes.status === 200, 200, validUploadRes.status);

  // 9. Verify dispatch file persisted on disk and database
  const orderAfterUpload = db.prepare('SELECT * FROM orders WHERE id = ?').get(order2Id);
  test('dispatch_file stored in DB', Boolean(orderAfterUpload.dispatch_file), true, orderAfterUpload.dispatch_file);
  test('dispatch_vehicle_number updated in DB', orderAfterUpload.dispatch_vehicle_number === 'MH-02-GH-4455', 'MH-02-GH-4455', orderAfterUpload.dispatch_vehicle_number);

  // The configured uploads folder (config/uploads.js; <app>/uploads when UPLOAD_DIR is unset).
  const storedPath = require('../config/uploads').uploadPath('orders', 'dispatch', orderAfterUpload.dispatch_file);
  test('Uploaded dispatch file exists on disk', fs.existsSync(storedPath), true, fs.existsSync(storedPath));

  // 10. Test Download Endpoint (GET /api/orders/:id/dispatch/download)
  const downloadRes = await request('GET', `/api/orders/${order2Id}/dispatch/download`, null, prod);
  test('GET /api/orders/:id/dispatch/download returns 200', downloadRes.status === 200, 200, downloadRes.status);
  test('Download response has correct content-disposition',
    downloadRes.headers['content-disposition'] && downloadRes.headers['content-disposition'].includes(orderAfterUpload.dispatch_file),
    true,
    downloadRes.headers['content-disposition']
  );

  // 11. Test Scoped Access Restriction on Download
  const outsiderDownload = await request('GET', `/api/orders/${order2Id}/dispatch/download`, null, outsider);
  test('Outsider user blocked from downloading dispatch document (403)', outsiderDownload.status === 403, 403, outsiderDownload.status);

  // 12. Test Audit Log Entry for order_dispatched
  const auditEntry = db.prepare("SELECT * FROM audit_logs WHERE action = 'order_dispatched' AND entity_id = ? ORDER BY id DESC").get(order2Id);
  const auditDetails = JSON.parse(auditEntry.details || '{}');
  test('Audit log records order_dispatched with vehicle number and has_dispatch_file',
    auditDetails.dispatch_vehicle_number === 'MH-02-GH-4455' && auditDetails.has_dispatch_file === true,
    true,
    `vehicle=${auditDetails.dispatch_vehicle_number}, file=${auditDetails.has_dispatch_file}`
  );
}

run().then(() => {
  console.log('\n--- VERIFICATION TEST SUMMARY ---');
  const failed = results.filter((r) => !r.passed);
  if (failed.length === 0) {
    console.log(`ALL ${results.length} TESTS PASSED.`);
  } else {
    console.error(`${failed.length} / ${results.length} TESTS FAILED:`);
    failed.forEach((f) => console.error(`  - ${f.name} (Expected: ${f.expected}, Actual: ${f.actual})`));
  }
  if (child) child.kill();
  return closeDb().then(() => process.exit(failed.length ? 1 : 0));
}).catch(async (err) => {
  console.error('Test run error:', err);
  if (child) child.kill();
  await closeDb();
  process.exit(1);
});

// The isolated root (database file included) is removed by the bootstrap on exit.
async function closeDb() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
}
