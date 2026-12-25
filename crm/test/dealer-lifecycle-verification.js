const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap. Pins the JWT signing key and test environment BEFORE any
// application module is required, so this process and the server it spawns always agree on
// the secret. Without it server.js loads JWT_SECRET from .env while this process falls back
// to the dev literal, and every authenticated request comes back 401.
// isolate:true gives this run its own root under %TEMP%, so it can never collide with another run's marker.
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-lifecycle-verification', isolate: true });

const runId = `AUTOMATED_DEALER_LIFECYCLE_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'DEALER_LIFECYCLE_TEST_REPORT.md');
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
        resolve({ status: res.statusCode, body: parsed, raw });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope, assignedProducts = null) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const accessScope = scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only');
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(
    name, email, 'test-only', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, assignedProducts || null, Date.now()
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
}

async function startServer() {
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

  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      TEST_DB_PATH: dbPath,
      NODE_ENV: 'test',
      LEAD_WEBHOOK_SECRET: 'test-webhook-secret-xyz',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 60000);
    child.stdout.on('data', (buf) => {
      if (buf.toString().includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      console.error('[server stderr]', buf.toString());
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });
}

function cleanup() {
  if (child) {
    try { child.kill(); } catch (_) {}
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    } catch (_) {}
  }
}

async function run() {
  console.log(`Starting Dealer / Distributor Lifecycle Verification [${runId}] on ${dbPath}`);
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DLR-APP-250', 'Model APP-250', 400000, Date.now());
  await startServer();

  try {
    // ------------------------------------------------------------------------
    // Step 1: Schema & Migrations Verification
    // ------------------------------------------------------------------------
    const dealerCols = db.prepare("PRAGMA table_info(dealers)").all().map((c) => c.name);
    test('Schema: dealers has assigned_products', dealerCols.includes('assigned_products'), true, dealerCols.includes('assigned_products'));
    test('Schema: dealers has assigned_sales_rep_id', dealerCols.includes('assigned_sales_rep_id'), true, dealerCols.includes('assigned_sales_rep_id'));
    test('Schema: dealers has commission_rate', dealerCols.includes('commission_rate'), true, dealerCols.includes('commission_rate'));
    test('Schema: dealers has credit_limit', dealerCols.includes('credit_limit'), true, dealerCols.includes('credit_limit'));
    test('Schema: dealers has payment_terms', dealerCols.includes('payment_terms'), true, dealerCols.includes('payment_terms'));
    test('Schema: dealers has agreement_start_date', dealerCols.includes('agreement_start_date'), true, dealerCols.includes('agreement_start_date'));
    test('Schema: dealers has agreement_end_date', dealerCols.includes('agreement_end_date'), true, dealerCols.includes('agreement_end_date'));
    test('Schema: dealers has approved_by', dealerCols.includes('approved_by'), true, dealerCols.includes('approved_by'));
    test('Schema: dealers has approved_at', dealerCols.includes('approved_at'), true, dealerCols.includes('approved_at'));
    test('Schema: dealers has suspended_at', dealerCols.includes('suspended_at'), true, dealerCols.includes('suspended_at'));
    test('Schema: dealers has suspension_reason', dealerCols.includes('suspension_reason'), true, dealerCols.includes('suspension_reason'));

    const leadCols = db.prepare("PRAGMA table_info(leads)").all().map((c) => c.name);
    test('Schema: leads has dealer_id', leadCols.includes('dealer_id'), true, leadCols.includes('dealer_id'));

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
    test('Schema: dealer_files table exists', tables.includes('dealer_files'), true, tables.includes('dealer_files'));

    // ------------------------------------------------------------------------
    // Step 2: Setup Users & Roles (Karnataka and Tamil Nadu)
    // ------------------------------------------------------------------------
    const admin = addUser('Super Admin', 'admin.dlr@example.com', 'super_admin', null, 'all_india');
    const stateHeadKA = addUser('KA State Head', 'sh.ka.dlr@example.com', 'state_head', 'Karnataka', 'state_wise');
    const stateHeadTN = addUser('TN State Head', 'sh.tn.dlr@example.com', 'state_head', 'Tamil Nadu', 'state_wise');
    const repKA = addUser('KA Sales Engineer', 'rep.ka.dlr@example.com', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const repTN = addUser('TN Sales Engineer', 'rep.tn.dlr@example.com', 'sales_engineer', 'Tamil Nadu', 'self_leads_only');
    const serviceEngKA = addUser('KA Service Engineer', 'service.ka.dlr@example.com', 'service_engineer', 'Karnataka', 'self_leads_only');
    // 11 Dec 2026 owner decision: a dealer enquiry goes to the dealer's own sales rep first, but only when the rep
    // covers the state/city/product and is checked in today. Give the reps coverage and check them in.
    const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const coverAndCheckIn = (u, state, cityOpts = { all_cities: true }) => {
      require('../services/sales-engineer-coverage').validateAndSave(u.id, { states: [{ state, ...cityOpts }], product_families: [], all_products: true });
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(u.id, istToday(), Date.now(), Date.now());
    };
    coverAndCheckIn(repKA, 'Karnataka');
    coverAndCheckIn(repTN, 'Tamil Nadu');
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(serviceEngKA.id, istToday(), Date.now(), Date.now());
    // D-A (P16): an Accounts user to record the dealer-order payment straight into the ledger.
    const accountsDlr = addUser('Accounts Desk', 'accounts.dlr@example.com', 'accounts', null, 'all_india');

    // ------------------------------------------------------------------------
    // Step 3: Authentication & Role Authorization
    // ------------------------------------------------------------------------
    const unauth = await request('GET', '/api/dealers');
    test('Auth: Unauthenticated request rejected (401)', unauth.status === 401, 401, unauth.status);

    const nonMgmtCreate = await request('POST', '/api/dealers', { name: 'Unauthorized Dealer' }, repKA);
    test('Auth: Non-management cannot create dealer (403)', nonMgmtCreate.status === 403, 403, nonMgmtCreate.status);

    // 3 Dec 2026 (owner): a State Head does not add dealers by default (dealer-onboarding workflow); the Super Admin
    // can grant dealer Create per person. Check the default, then grant it for the rest of this lifecycle.
    const shDefaultCreate = await request('POST', '/api/dealers', { name: 'Default SH Dealer', state: 'Karnataka' }, stateHeadKA);
    test('Auth: State Head cannot create a dealer by default (403)', shDefaultCreate.status === 403, 403, shDefaultCreate.status);
    for (const u of [stateHeadKA, stateHeadTN]) {
      db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ dealer_management: ['V', 'C', 'E', 'A'] }), u.id);
      u.action_permissions = JSON.stringify({ dealer_management: ['V', 'C', 'E', 'A'] });
    }

    // ------------------------------------------------------------------------
    // Step 4: Validation
    // ------------------------------------------------------------------------
    const emptyName = await request('POST', '/api/dealers', { name: '', state: 'Karnataka' }, stateHeadKA);
    test('Validation: Rejects empty name (400)', emptyName.status === 400, 400, emptyName.status);

    const badState = await request('POST', '/api/dealers', { name: 'Bad State Dealer', state: 'Atlantis' }, admin);
    test('Validation: Rejects invalid operating state (400)', badState.status === 400, 400, badState.status);

    const badComm = await request('POST', '/api/dealers', { name: 'High Comm Dealer', state: 'Karnataka', commission_rate: 150 }, stateHeadKA);
    test('Validation: Rejects commission rate > 100 (400)', badComm.status === 400, 400, badComm.status);

    const crossStateCreate = await request('POST', '/api/dealers', { name: 'Cross State Dealer', state: 'Tamil Nadu' }, stateHeadKA);
    test('Validation: State Head cannot create dealer in another state (403)', crossStateCreate.status === 403, 403, crossStateCreate.status);

    // ------------------------------------------------------------------------
    // Step 5: Successful Dealer Onboarding (Pending Approval)
    // ------------------------------------------------------------------------
    const createRes = await request('POST', '/api/dealers', {
      name: 'Southern Packtech Agencies',
      type: 'dealer',
      contact_person: 'Ramesh Sundaram',
      phone: '9845012345',
      email: 'contact@southernpacktech.com',
      state: 'Karnataka',
      gst_number: '29ABCDE1234F1Z5',
      assigned_products: 'Auto Pouch Packing Machine, Continuous Band Sealer',
      commission_rate: 7.5,
      credit_limit: 800000,
      payment_terms: '45 days net',
      status: 'pending_approval',
      address: '14 Industrial Suburb, Yeshwanthpur, Bengaluru',
      notes: 'Authorized packaging equipment dealer covering Bangalore rural and urban',
    }, stateHeadKA);

    test('Onboarding: Dealer created successfully (201)', createRes.status === 201, 201, createRes.status);
    const dId = createRes.body.id;
    test('Onboarding: Generated sequential DLR ID', /^DLR-\d+$/.test(dId), true, dId);
    test('Onboarding: Initial status is pending_approval', createRes.body.status === 'pending_approval', 'pending_approval', createRes.body.status);
    test('Onboarding: Commission rate stored accurately', createRes.body.commission_rate === 7.5, 7.5, createRes.body.commission_rate);
    test('Onboarding: Assigned products persisted', createRes.body.assigned_products.includes('Auto Pouch Packing Machine'), true, createRes.body.assigned_products);

    const auditCreate = db.prepare("SELECT * FROM audit_logs WHERE entity_type='dealer' AND entity_id=? AND action='dealer_created'").get(dId);
    test('Audit: Dealer creation audited', Boolean(auditCreate), true, Boolean(auditCreate));

    // ------------------------------------------------------------------------
    // Step 6: Duplicate Prevention
    // ------------------------------------------------------------------------
    const dupeName = await request('POST', '/api/dealers', {
      name: 'Southern Packtech Agencies',
      state: 'Karnataka',
      phone: '9845099999',
    }, stateHeadKA);
    test('Duplicate: Duplicate dealer name in same state rejected (409)', dupeName.status === 409, 409, dupeName.status);

    const dupePhone = await request('POST', '/api/dealers', {
      name: 'Different Name Corp',
      state: 'Karnataka',
      phone: '9845012345',
    }, stateHeadKA);
    test('Duplicate: Duplicate phone number rejected (409)', dupePhone.status === 409, 409, dupePhone.status);

    const dupeGst = await request('POST', '/api/dealers', {
      name: 'GST Clashing Ltd',
      state: 'Karnataka',
      gst_number: '29ABCDE1234F1Z5',
    }, stateHeadKA);
    test('Duplicate: Duplicate GSTIN rejected (409)', dupeGst.status === 409, 409, dupeGst.status);

    // ------------------------------------------------------------------------
    // Step 7: Scoped Visibility
    // ------------------------------------------------------------------------
    const listKA = await request('GET', '/api/dealers', null, stateHeadKA);
    test('Visibility: Karnataka management sees Karnataka dealer', listKA.body.some((d) => d.id === dId), true, listKA.body.length);

    const listTN = await request('GET', '/api/dealers', null, stateHeadTN);
    test('Visibility: Tamil Nadu management does NOT see Karnataka dealer', !listTN.body.some((d) => d.id === dId), true, listTN.body.length);

    const listAdmin = await request('GET', '/api/dealers', null, admin);
    test('Visibility: Super Admin sees all dealers', listAdmin.body.some((d) => d.id === dId), true, listAdmin.body.length);

    // ------------------------------------------------------------------------
    // Step 8: Management Approval & Activation Gate
    // ------------------------------------------------------------------------
    const crossStateApprove = await request('POST', `/api/dealers/${dId}/approve`, {}, stateHeadTN);
    test('Approval: Cross-state management approval rejected (403)', crossStateApprove.status === 403, 403, crossStateApprove.status);

    const approveRes = await request('POST', `/api/dealers/${dId}/approve`, {}, stateHeadKA);
    test('Approval: Authorized management approval succeeds (200)', approveRes.status === 200, 200, approveRes.status);
    test('Approval: Dealer status transitions to active', approveRes.body.status === 'active', 'active', approveRes.body.status);
    test('Approval: approved_at timestamped', Boolean(approveRes.body.approved_at), true, Boolean(approveRes.body.approved_at));
    test('Approval: approved_by matches stateHeadKA', approveRes.body.approved_by === stateHeadKA.id, stateHeadKA.id, approveRes.body.approved_by);

    // Idempotent approval
    const dupeApprove = await request('POST', `/api/dealers/${dId}/approve`, {}, stateHeadKA);
    test('Approval: Duplicate approval is idempotent (200)', dupeApprove.status === 200 && dupeApprove.body.already_active, true, dupeApprove.body.already_active);

    const auditApprove = db.prepare("SELECT * FROM audit_logs WHERE entity_type='dealer' AND entity_id=? AND action='dealer_approved'").get(dId);
    test('Audit: Dealer approval audited', Boolean(auditApprove), true, Boolean(auditApprove));

    // ------------------------------------------------------------------------
    // Step 9: Sales Representative Relationship Assignment
    // ------------------------------------------------------------------------
    const crossStateRep = await request('POST', `/api/dealers/${dId}/assign-rep`, { sales_rep_id: repTN.id }, stateHeadKA);
    test('Assignment: Cross-state sales rep rejected (400)', crossStateRep.status === 400, 400, crossStateRep.status);

    const assignRepRes = await request('POST', `/api/dealers/${dId}/assign-rep`, { sales_rep_id: repKA.id }, stateHeadKA);
    test('Assignment: Assign local sales rep succeeds (200)', assignRepRes.status === 200, 200, assignRepRes.status);
    test('Assignment: assigned_sales_rep_id is repKA', assignRepRes.body.assigned_sales_rep_id === repKA.id, repKA.id, assignRepRes.body.assigned_sales_rep_id);
    test('Assignment: assigned_sales_rep_name enriched', assignRepRes.body.assigned_sales_rep_name === repKA.name, repKA.name, assignRepRes.body.assigned_sales_rep_name);

    const auditRep = db.prepare("SELECT * FROM audit_logs WHERE entity_type='dealer' AND entity_id=? AND action='dealer_rep_assigned'").get(dId);
    test('Audit: Representative assignment audited', Boolean(auditRep), true, Boolean(auditRep));

    // ------------------------------------------------------------------------
    // Step 10: Document & KYC Management
    // ------------------------------------------------------------------------
    const boundary = '----DealerDocBoundary' + Date.now();
    const fileContent = '%PDF-1.4 Authorized Dealership Agreement: Southern Packtech Agencies & Technopac Automation Pvt Ltd';
    const multipartBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file_type"\r\n\r\nagreement\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="notes"\r\n\r\nSigned 3-year agreement\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dealership_agreement.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      Buffer.from(fileContent),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const uploadRes = await request('POST', `/api/dealers/${dId}/files`, multipartBody, stateHeadKA, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': multipartBody.length,
    });
    test('Documents: File upload succeeds (201)', uploadRes.status === 201, 201, uploadRes.status);
    test('Documents: Stored original filename', uploadRes.body.original_name === 'dealership_agreement.pdf', 'dealership_agreement.pdf', uploadRes.body.original_name);
    const fileId = uploadRes.body.id;

    const filesList = await request('GET', `/api/dealers/${dId}/files`, null, stateHeadKA);
    test('Documents: GET /:id/files returns uploaded file', filesList.body.length === 1 && filesList.body[0].id === fileId, true, filesList.body.length);

    const downloadRes = await request('GET', `/api/dealers/${dId}/files/${fileId}/download`, null, stateHeadKA);
    test('Documents: Download succeeds (200)', downloadRes.status === 200, 200, downloadRes.status);
    test('Documents: Download content matches uploaded content', downloadRes.raw.includes('Authorized Dealership Agreement'), true, downloadRes.raw.slice(0, 32));

    // ------------------------------------------------------------------------
    // Step 11: Dealer Lead Attribution (Manual & Webhook)
    // ------------------------------------------------------------------------
    // Lead 1: Manual capture with dealer_id (captured by admin, auto-routed to dealer's assigned rep repKA)
    const lead1Res = await request('POST', '/api/leads', {
      name: 'Mysore Coffee Curers',
      phone: '9845000001',
      email: 'purchases@mysorecoffee.in',
      company: 'Mysore Coffee Curers Pvt Ltd',
      source: 'Dealer / Distributor',
      source_detail: 'Referred by Southern Packtech',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Mysuru',
      dealer_id: dId,
    }, admin);

    test('Attribution: Manual dealer lead created (201)', lead1Res.status === 201, 201, lead1Res.status);
    test('Attribution: lead1 dealer_id matches dId', lead1Res.body.dealer_id === dId, dId, lead1Res.body.dealer_id);
    test('Attribution: dealer_name enriched in lead response', lead1Res.body.dealer_name === 'Southern Packtech Agencies', 'Southern Packtech Agencies', lead1Res.body.dealer_name);
    test('Attribution: Auto-routed to dealer assigned sales rep', lead1Res.body.owner_id === repKA.id, repKA.id, lead1Res.body.owner_id);
    const l1 = lead1Res.body;

    const notifLead = db.prepare("SELECT * FROM notifications WHERE type='dealer_lead_assigned' AND user_id=?").get(repKA.id);
    test('Notification: Dealer lead assigned notification sent to rep', Boolean(notifLead), true, Boolean(notifLead));

    // Lead 2: Webhook ingestion with dealer attribution
    const webhookRes = await request('POST', '/api/leads/webhook', {
      name: 'Hassan Spices & Flour Mills',
      phone: '9845000002',
      email: 'info@hassanspices.com',
      company: 'Hassan Spices & Flour Mills',
      source: 'Dealer / Distributor',
      dealer: dId,
      product: 'Continuous Band Sealer',
      state: 'Karnataka',
      city: 'Hassan',
    }, null, { 'X-Webhook-Secret': 'test-webhook-secret-xyz' });

    test('Attribution: Webhook lead accepted (201)', webhookRes.status === 201, 201, webhookRes.status);
    const l2 = db.prepare('SELECT * FROM leads WHERE id = ?').get(webhookRes.body.lead_id);
    test('Attribution: Webhook lead stored with dealer_id', l2.dealer_id === dId, dId, l2.dealer_id);

    // List dealer leads
    const dealerLeads = await request('GET', `/api/dealers/${dId}/leads`, null, stateHeadKA);
    test('Attribution: GET /:id/leads returns 2 attributed leads', dealerLeads.body.length === 2, 2, dealerLeads.body.length);

    // ------------------------------------------------------------------------
    // Step 12: Sales Conversion Tracing (Quotations, Orders, Payments)
    // ------------------------------------------------------------------------
    // Create Quotation for Lead 1
    // The stage becomes Quoted by itself when the quotation is made (owner decision D2, 18 Dec 2026).
    const quoteRes = await request('POST', '/api/quotations', {
      lead_id: l1.id,
      amount: 400000,
      notes: 'Quotation for Auto Pouch Packing Machine through Southern Packtech',
      // Line shape the CRM UI sends; the pricing engine reads quantity/unit_price, not qty/rate.
      items: [{ item_name: 'Model APP-250', quantity: 1, unit_price: 400000 }],
    }, repKA);
    test('Sales Conversion: Quotation created for dealer lead (201)', quoteRes.status === 201, 201, quoteRes.status);

    // Convert Quotation to Won Order
    db.prepare("UPDATE quotations SET status = 'accepted' WHERE id = ?").run(quoteRes.body.id);
    const orderRes = await request('POST', `/api/quotations/${quoteRes.body.id}/win`, {}, repKA);
    test('Sales Conversion: Won order generated (200)', orderRes.status === 200, 200, orderRes.status);
    const orderId = orderRes.body.order_id;

    // Record Partial Payment on Order (₹2,50,000 of ₹4,00,000)
    const payRes = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 250000,
      type: 'advance',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-MYS-8821',
      notes: 'Advance 60% payment received from customer',
    // D-A (P16): a State Head's payment now waits for a second person's check; the Accounts user records
    // it straight into the ledger as this step needs. Was: }, stateHeadKA);
    }, accountsDlr);
    test('Sales Conversion: Payment recorded on dealer order (201)', payRes.status === 201, 201, payRes.status);

    // GET /api/dealers/:id/orders
    const dealerOrders = await request('GET', `/api/dealers/${dId}/orders`, null, stateHeadKA);
    test('Sales Conversion: GET /:id/orders lists won order', Array.isArray(dealerOrders.body) && dealerOrders.body.length === 1 && dealerOrders.body[0].id === orderId, true, Array.isArray(dealerOrders.body) ? dealerOrders.body.length : dealerOrders.status);
    test('Sales Conversion: Total paid is 250000', dealerOrders.body[0]?.total_paid === 250000, 250000, dealerOrders.body[0]?.total_paid);
    // D2 (16 Oct 2026, provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments (services/order-balance.js).
    // Previous expectation (pre-GST): 150000 = 4,00,000 - 2,50,000. Now 4,72,000 (4,00,000 + 18% GST) - 2,50,000.
    test('Sales Conversion: Balance due is 222000 (incl. GST)', dealerOrders.body[0]?.balance_due === 222000, 222000, dealerOrders.body[0]?.balance_due);

    // ------------------------------------------------------------------------
    // Step 13: Service & AMC Integration
    // ------------------------------------------------------------------------
    // Advance Order to Installed
    db.prepare("UPDATE orders SET stage = 'Installed' WHERE id = ?").run(orderId);

    // Create AMC contract on the machine installed via this dealer
    const amcRes = await request('POST', '/api/amc', {
      order_id: orderId,
      customer_id: l1.id,
      start_date: '2026-10-01',
      expiry_date: '2027-09-30',
      contract_value: 45000,
      notes: 'Standard 1-year Comprehensive AMC through Southern Packtech referral',
    }, stateHeadKA);
    // 21 Dec 2026 (owner decision D8): prepared, approved by an authorised person, active after the customer accepts.
    const amcAppr = await request('POST', `/api/amc/requests/${amcRes.body.request_id}/approve`, { decision: 'approve' }, admin);
    const amcAcc = await request('POST', `/api/amc/requests/${amcRes.body.request_id}/accept`, { how: 'signed_copy', reference: 'DLR-AMC-1' }, stateHeadKA);
    test('Service/AMC: contract prepared (202), approved, then active once the customer accepts', amcRes.status === 202 && amcAppr.status === 200 && amcAcc.status === 200 && !!amcAcc.body.amc_id, '202/200/200', `${amcRes.status}/${amcAppr.status}/${amcAcc.status}`);

    // Log Service Complaint on the machine
    const complaintRes = await request('POST', '/api/service-complaints', {
      name: l1.name,
      phone: l1.phone,
      lead_id: l1.id,
      complaint: 'Bag sealing heating element temperature fluctuation',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      priority: 'high',
    }, stateHeadKA);
    test('Service/AMC: Service complaint logged for dealer customer (201)', complaintRes.status === 201, 201, complaintRes.status);

    // ------------------------------------------------------------------------
    // Step 14: 360° Analytics & Performance Calculation
    // ------------------------------------------------------------------------
    const perfRes = await request('GET', `/api/dealers/${dId}/performance`, null, stateHeadKA);
    test('Performance: Endpoint returns successfully (200)', perfRes.status === 200, 200, perfRes.status);

    const p = perfRes.body;
    test('Performance: Total attributed leads is 2', p.total_leads === 2, 2, p.total_leads);
    test('Performance: Won orders count is 1', p.won_orders === 1, 1, p.won_orders);
    test('Performance: Total won revenue is 400000', p.total_revenue === 400000, 400000, p.total_revenue);
    test('Performance: Total paid is 250000', p.total_paid === 250000, 250000, p.total_paid);
    // D2 (16 Oct 2026, provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments (services/order-balance.js).
    // Previous expectation (pre-GST): 150000 = 4,00,000 - 2,50,000. Now 4,72,000 - 2,50,000.
    test('Performance: Balance due is 222000 (incl. GST)', p.balance_due === 222000, 222000, p.balance_due);

    // Commission: 400000 * 7.5% = 30000
    test('Performance: Commission earned calculated accurately (₹30,000)', p.commission_earned === 30000, 30000, p.commission_earned);

    // Conversion rate: 1 / 2 * 100 = 50.0%
    // 23 Dec 2026 (DEF-09, owner 17 Nov): dealer performance is counts only, no conversion %.
    test('Performance: no conversion % (counts only)', p.conversion_rate === undefined && typeof p.won_orders === 'number', 'undefined', p.conversion_rate);

    // Active AMC count: 1
    test('Performance: Active AMC contracts count is 1', p.active_amc_contracts === 1, 1, p.active_amc_contracts);

    // Service complaints count: 1
    test('Performance: Service complaints count is 1', p.service_complaints_count === 1, 1, p.service_complaints_count);

    // ------------------------------------------------------------------------
    // Step 15: Suspension & Reactivation Lifecycle
    // ------------------------------------------------------------------------
    const suspendNoReason = await request('POST', `/api/dealers/${dId}/suspend`, {}, stateHeadKA);
    test('Suspension: Rejects suspension without reason (400)', suspendNoReason.status === 400, 400, suspendNoReason.status);

    const suspendRes = await request('POST', `/api/dealers/${dId}/suspend`, {
      reason: 'Audit of dealer accounts revealed overdue payment settlements',
    }, stateHeadKA);
    test('Suspension: Suspend partner succeeds (200)', suspendRes.status === 200, 200, suspendRes.status);
    test('Suspension: Status is suspended', suspendRes.body.status === 'suspended', 'suspended', suspendRes.body.status);
    test('Suspension: suspension_reason persisted', Boolean(suspendRes.body.suspension_reason), true, Boolean(suspendRes.body.suspension_reason));

    const auditSuspend = db.prepare("SELECT * FROM audit_logs WHERE entity_type='dealer' AND entity_id=? AND action='dealer_suspended'").get(dId);
    test('Audit: Dealer suspension audited', Boolean(auditSuspend), true, Boolean(auditSuspend));

    // Attempting to attribute a new lead to a suspended dealer must be rejected!
    const badLead = await request('POST', '/api/leads', {
      name: 'Blocked Prospect',
      phone: '9845000099',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      dealer_id: dId,
    }, repKA);
    test('Suspension: Attributing lead to suspended dealer rejected (400)', badLead.status === 400, 400, badLead.status);

    // Reactivate dealer
    const activateRes = await request('POST', `/api/dealers/${dId}/activate`, {}, stateHeadKA);
    test('Reactivation: Reactivate dealer succeeds (200)', activateRes.status === 200, 200, activateRes.status);
    test('Reactivation: Status returns to active', activateRes.body.status === 'active', 'active', activateRes.body.status);
    test('Reactivation: suspension_reason cleared', activateRes.body.suspension_reason === null, null, activateRes.body.suspension_reason);

    const auditActivate = db.prepare("SELECT * FROM audit_logs WHERE entity_type='dealer' AND entity_id=? AND action='dealer_activated'").get(dId);
    test('Audit: Dealer reactivation audited', Boolean(auditActivate), true, Boolean(auditActivate));

    // Lead attribution succeeds again once active
    const goodLead = await request('POST', '/api/leads', {
      name: 'Resumed Prospect Co',
      phone: '9845000088',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Mysuru', // Batch 5: a Sales Engineer's own capture must name a city inside their verified coverage
      dealer_id: dId,
    }, repKA);
    test('Reactivation: Lead attribution succeeds after reactivation (201)', goodLead.status === 201, 201, `${goodLead.status} ${JSON.stringify(goodLead.body).slice(0,200)}`);

    // ------------------------------------------------------------------------
    // Step 15b (11 Dec 2026): dealer rep first, else the normal shared rule, else unassigned with a reason
    // ------------------------------------------------------------------------
    const repKA2 = addUser('KA Sales Engineer Two', 'rep2.ka.dlr@example.com', 'sales_engineer', 'Karnataka', 'self_leads_only');
    coverAndCheckIn(repKA2, 'Karnataka');
    const dealerLead = async (name, phone, city) => {
      const r = await request('POST', '/api/leads', { name, phone, product: 'Auto Pouch Packing Machine', source: 'Dealer / Distributor', state: 'Karnataka', city, dealer_id: dId }, admin);
      return { status: r.status, row: r.body && r.body.id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.body.id) : null };
    };
    const reasonOf = (row) => row ? ((db.prepare('SELECT detail FROM assignment_history WHERE lead_id=? ORDER BY id DESC LIMIT 1').get(row.id) || {}).detail || '') : '';
    const repNote = (leadId) => db.prepare("SELECT message FROM notifications WHERE type='dealer_lead_assigned' AND user_id=? AND lead_id=?").get(repKA.id, leadId);
    const viaRep = await dealerLead('Rep First Foods', '9845000201', 'Mysuru');
    test('Dealer routing: eligible, checked-in dealer rep gets the enquiry first', viaRep.row && viaRep.row.owner_id === repKA.id, repKA.id, viaRep.row && viaRep.row.owner_id);
    test('Dealer routing: reason names the dealer\'s own representative', /Dealer's own sales representative/.test(reasonOf(viaRep.row)), true, reasonOf(viaRep.row));
    db.prepare("UPDATE attendance SET status='checked_out' WHERE user_id=? AND work_date=?").run(repKA.id, istToday());
    const notCheckedIn = await dealerLead('Rep Away Foods', '9845000202', 'Mysuru');
    test('Dealer routing: rep not checked in -> normal rule picks another eligible engineer', notCheckedIn.row && notCheckedIn.row.owner_id === repKA2.id, repKA2.id, notCheckedIn.row && notCheckedIn.row.owner_id);
    test('Dealer routing: fallback reason says the representative was not eligible or available', /not eligible or not available/.test(reasonOf(notCheckedIn.row)), true, reasonOf(notCheckedIn.row));
    test('Dealer routing: rep is told who has the enquiry', /was assigned to KA Sales Engineer Two/.test((repNote(notCheckedIn.row && notCheckedIn.row.id) || {}).message || ''), true, (repNote(notCheckedIn.row && notCheckedIn.row.id) || {}).message);
    coverAndCheckIn(repKA, 'Karnataka', { all_cities: false, cities: ['Hubballi'] });
    const outsideCity = await dealerLead('Rep Coverage Foods', '9845000203', 'Mysuru');
    test('Dealer routing: rep who does not cover the city is not forced -> normal rule', outsideCity.row && outsideCity.row.owner_id === repKA2.id, repKA2.id, outsideCity.row && outsideCity.row.owner_id);
    db.prepare("UPDATE attendance SET status='checked_out' WHERE user_id IN (?, ?) AND work_date=?").run(repKA.id, repKA2.id, istToday());
    const nobody = await dealerLead('Nobody Free Foods', '9845000204', 'Mysuru');
    test('Dealer routing: nobody eligible -> enquiry created and left unassigned', nobody.status === 201 && nobody.row && !nobody.row.owner_id, 'unassigned', nobody.row && nobody.row.owner_id);
    test('Dealer routing: rep is told the enquiry is waiting for assignment', /waiting for assignment/.test((repNote(nobody.row && nobody.row.id) || {}).message || ''), true, (repNote(nobody.row && nobody.row.id) || {}).message);
    test('Dealer routing: dealer attribution kept on every fallback lead', [notCheckedIn, outsideCity, nobody].every((x) => x.row && x.row.dealer_id === dId), true, [notCheckedIn, outsideCity, nobody].map((x) => x.row && x.row.dealer_id).join(','));

    // ------------------------------------------------------------------------
    // Step 16: Unified Chronological History Timeline
    // ------------------------------------------------------------------------
    const histRes = await request('GET', `/api/dealers/${dId}/history`, null, stateHeadKA);
    test('History: GET /:id/history returns successfully (200)', histRes.status === 200, 200, histRes.status);
    test('History: Timeline has >= 6 lifecycle events', histRes.body.timeline.length >= 6, true, histRes.body.timeline.length);
    test('History: Audits array populated', histRes.body.audits.length >= 5, true, histRes.body.audits.length);
    test('History: Files array populated', histRes.body.files.length === 1, 1, histRes.body.files.length);

    console.log('\n----------------------------------------');
    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.filter((r) => !r.passed).length;
    console.log(`TOTAL TESTS: ${results.length} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
    console.log('----------------------------------------\n');

    // Write Markdown report
    let md = `# Technopac CRM — Dealer / Distributor Lifecycle Verification Report\n\n`;
    md += `**Execution Timestamp**: ${new Date().toISOString()}\n`;
    md += `**Run ID**: \`${runId}\`\n`;
    md += `**Database**: \`${dbPath}\`\n\n`;
    md += `## Summary\n\n`;
    md += `- **Total Tests**: ${results.length}\n`;
    md += `- **Passed**: ${passedCount}\n`;
    md += `- **Failed**: ${failedCount}\n\n`;
    md += `## Detailed Test Results\n\n`;
    md += `| Test Name | Expected | Actual | Status |\n`;
    md += `| :--- | :--- | :--- | :--- |\n`;
    results.forEach((r) => {
      md += `| ${r.name} | \`${r.expected}\` | \`${r.actual}\` | ${r.passed ? '✅ PASS' : '❌ FAIL'} |\n`;
    });
    fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, md);

    if (failedCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    cleanup();
  }
}

run().catch((err) => {
  console.error('Test runner fatal error:', err);
  cleanup();
  process.exit(1);
});
