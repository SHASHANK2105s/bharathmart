const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');
tb.setup({ name: 'role-access-verification', isolate: true });

const runId = `ROLE_ACCESS_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, `ROLE_ACCESS_VERIFICATION_REPORT_${runId}.md`);
fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - Expected: ${expected} | Actual: ${actual}`);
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
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers });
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
    name, email, 'test-hash', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, assignedProducts || null, Date.now()
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
}

async function startServer() {
  if (db && db.stageMigrationsPromise) {
    await Promise.resolve(db.stageMigrationsPromise).catch(() => {});
  }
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const logs = [];
    const timeout = setTimeout(() => reject(new Error('Server startup timeout\n' + logs.join(''))), 30000);
    child.stdout.on('data', (buf) => {
      const msg = buf.toString();
      logs.push(msg);
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      const msg = buf.toString();
      logs.push(msg);
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited prematurely (${code})\n` + logs.join('')));
    });
  });
}

async function stopServer() {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 800));
  }
}

async function run() {
  console.log(`Starting Role Access & Visibility Verification suite [runId=${runId}]...`);
  await startServer();

  try {
    // -------------------------------------------------------------------------
    // 1. Seed All 10 Role Personas Across Karnataka & Tamil Nadu
    // -------------------------------------------------------------------------
    const superAdmin = addUser('Super Admin System', 'super@tp.test', 'super_admin', null, 'all_india');
    const stateHeadKA = addUser('KA State Head', 'sh.ka@tp.test', 'state_head', 'Karnataka', 'state_wise');
    const stateHeadTN = addUser('TN State Head', 'sh.tn@tp.test', 'state_head', 'Tamil Nadu', 'state_wise');
    const branchHeadKA = addUser('KA Branch Head', 'bh.ka@tp.test', 'branch_head', 'Karnataka', 'branch_wise');
    const salesMgrKA = addUser('KA Sales Manager', 'sm.ka@tp.test', 'sales_manager', 'Karnataka', 'branch_wise');
    const salesRepKA1 = addUser('KA Sales Engineer 1', 'se1.ka@tp.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const salesRepKA2 = addUser('KA Sales Engineer 2', 'se2.ka@tp.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const salesRepTN = addUser('TN Sales Engineer', 'se.tn@tp.test', 'sales_engineer', 'Tamil Nadu', 'self_leads_only');
    const serviceEngKA = addUser('KA Service Engineer', 'svc.ka@tp.test', 'service_engineer', 'Karnataka', 'self_leads_only');
    const serviceEngTN = addUser('TN Service Engineer', 'svc.tn@tp.test', 'service_engineer', 'Tamil Nadu', 'self_leads_only');
    const subMarketer = addUser('Digital Marketer', 'mkt@tp.test', 'sub_marketer', 'Karnataka', 'self_leads_only');
    const supportUser = addUser('Support Agent', 'support@tp.test', 'support', 'Karnataka', 'self_leads_only');
    const accountsUser = addUser('Finance Accounts Head', 'acc@tp.test', 'accounts', null, 'all_india');
    const productionUser = addUser('Production Plant Head', 'prod@tp.test', 'production', null, 'self_leads_only');

    // 10 Dec 2026 (owner): since Inside Sales Batch 1 an enquiry can only go to a Sales Engineer with verified
    // structured coverage (state + verified city + product) who is available today. This setup gives each test
    // Sales Engineer that, through the coverage service's own validated save; no check below is changed.
    // "All Products" is used because the enquiries below name items ("Filling Machine") rather than catalogue
    // families ("Filling Machines"), and product matching is exact.
    const coverage = require('../services/sales-engineer-coverage');
    coverage.validateAndSave(salesRepKA1.id, { states: [{ state: 'Karnataka', cities: ['Bengaluru'] }], product_families: [], all_products: true });
    coverage.validateAndSave(salesRepKA2.id, { states: [{ state: 'Karnataka', cities: ['Mysuru'] }], product_families: [], all_products: true });
    coverage.validateAndSave(salesRepTN.id, { states: [{ state: 'Tamil Nadu', cities: ['Chennai'] }], product_families: [], all_products: true });
    const istToday = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    [salesRepKA1, salesRepKA2, salesRepTN].forEach((u) => db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(u.id, istToday, Date.now(), Date.now()));

    // -------------------------------------------------------------------------
    // 2. Seed CRM Entities (Leads, Quotes, Orders, Payments, Complaints, AMCs, Dealers, Campaigns)
    // -------------------------------------------------------------------------
    const now = Date.now();

    // Lead A (KA, owned by salesRepKA1)
    const l1 = await request('POST', '/api/leads', {
      name: 'Customer Alpha',
      phone: '9800000001',
      email: 'alpha@ka.test',
      state: 'Karnataka',
      city: 'Bengaluru',
      product: 'Filling Machine',
      source: 'Website',
    }, salesRepKA1); // 3 Dec 2026: the State Head no longer enters enquiries (read only)
    const leadAId = l1.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'new' WHERE id = ?").run(salesRepKA1.id, leadAId);

    // Lead B (KA, owned by salesRepKA2)
    const l2 = await request('POST', '/api/leads', {
      name: 'Customer Beta',
      phone: '9800000002',
      email: 'beta@ka.test',
      state: 'Karnataka',
      city: 'Mysuru',
      product: 'Labeling Machine',
      source: 'WhatsApp',
    }, salesRepKA2);
    const leadBId = l2.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'contacted' WHERE id = ?").run(salesRepKA2.id, leadBId);

    // Lead C (TN, owned by salesRepTN)
    const l3 = await request('POST', '/api/leads', {
      name: 'Customer Gamma',
      phone: '9800000003',
      email: 'gamma@tn.test',
      state: 'Tamil Nadu',
      city: 'Chennai',
      product: 'Carton Sealer',
      source: 'Phone Call',
      source_detail: 'IndiaMART',
    }, salesRepTN);
    const leadCId = l3.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'won' WHERE id = ?").run(salesRepTN.id, leadCId);

    // Quotations
    const q1 = await request('POST', '/api/quotations', {
      lead_id: leadAId,
      item: 'Filling Machine Spec A',
      amount: '500000',
      valid_till: '2026-12-31',
    }, salesRepKA1);
    const quoteAId = q1.body.id;

    const q2 = await request('POST', '/api/quotations', {
      lead_id: leadBId,
      item: 'Labeling Machine Spec B',
      amount: '750000',
      valid_till: '2026-12-31',
    }, salesRepKA2);
    const quoteBId = q2.body.id;

    const q3 = await request('POST', '/api/quotations', {
      lead_id: leadCId,
      item: 'Carton Sealer Spec C',
      amount: '1200000',
      valid_till: '2026-12-31',
    }, salesRepTN);
    const quoteCId = q3.body.id;

    // Orders & Payments
    const orderAId = 'ORD-0001';
    db.prepare(`
      INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date)
      VALUES (?, ?, ?, ?, '500000', 'Order Received', ?)
    `).run(orderAId, leadAId, quoteAId, 'Filling Machine Spec A', now - 4000);

    db.prepare(`
      INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at)
      VALUES (?, '150000', 'advance', 'NEFT', 'UTR-KA-001', ?, ?, ?)
    `).run(orderAId, now - 3500, accountsUser.id, now - 3500);

    const orderCId = 'ORD-0002';
    db.prepare(`
      INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date)
      VALUES (?, ?, ?, ?, '1200000', 'Installation Complete', ?)
    `).run(orderCId, leadCId, quoteCId, 'Carton Sealer Spec C', now - 3000);

    // Service Complaints
    const sc1 = await request('POST', '/api/service-complaints', {
      name: 'Customer Alpha',
      phone: '9800000001',
      email: 'alpha@ka.test',
      state: 'Karnataka',
      city: 'Bengaluru',
      product: 'Filling Machine',
      complaint: 'Sensor issue on machine',
      priority: 'high',
    }, stateHeadKA);
    const complaintKAId = sc1.body.id;
    db.prepare("UPDATE service_complaints SET owner_id = ?, status = 'in_progress', visit_started_at = ? WHERE id = ?").run(serviceEngKA.id, now - 1000, complaintKAId);

    const sc2 = await request('POST', '/api/service-complaints', {
      name: 'Customer Gamma',
      phone: '9800000003',
      email: 'gamma@tn.test',
      state: 'Tamil Nadu',
      city: 'Chennai',
      product: 'Carton Sealer',
      complaint: 'Motor heating',
      priority: 'urgent',
    }, stateHeadTN);
    const complaintTNId = sc2.body.id;
    db.prepare("UPDATE service_complaints SET owner_id = ?, status = 'assigned' WHERE id = ?").run(serviceEngTN.id, complaintTNId);

    // AMC Contracts
    const amcKAId = 'AMC-0001';
    db.prepare(`
      INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status)
      VALUES (?, ?, ?, ?, ?, ?, 4, 'active')
    `).run(amcKAId, orderAId, leadAId, 'Filling Machine Spec A', now - 100000, now + 30000000);

    const amcTNId = 'AMC-0002';
    db.prepare(`
      INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status)
      VALUES (?, ?, ?, ?, ?, ?, 4, 'active')
    `).run(amcTNId, orderCId, leadCId, 'Carton Sealer Spec C', now - 100000, now + 30000000);

    const visitKAId = 'SV-0001';
    db.prepare(`
      INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history)
      VALUES (?, ?, ?, ?, ?, ?, 'upcoming', '[]')
    `).run(visitKAId, amcKAId, leadAId, 'Filling Machine Spec A', new Date(now + 86400000).toISOString().slice(0, 10), serviceEngKA.id);

    // 3 Dec 2026 (owner): State Heads add dealers only when the Super Admin grants it - granted here for the fixtures.
    db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ dealer_management: ['V', 'C', 'E', 'A'] }), stateHeadKA.id);
    db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ dealer_management: ['V', 'C', 'E', 'A'] }), stateHeadTN.id);
    // Channel Partners / Dealers
    const dlr1 = await request('POST', '/api/dealers', {
      name: 'Partner KA One',
      type: 'dealer',
      phone: '9800000011',
      email: 'dealer.ka@test.com',
      state: 'Karnataka',
      city: 'Bengaluru',
      commission_rate: 10,
    }, stateHeadKA);
    const dealerKAId = dlr1.body.id;
    await request('POST', `/api/dealers/${dealerKAId}/approve`, {}, stateHeadKA);

    const dlr2 = await request('POST', '/api/dealers', {
      name: 'Partner TN One',
      type: 'dealer',
      phone: '9800000012',
      email: 'dealer.tn@test.com',
      state: 'Tamil Nadu',
      city: 'Chennai',
      commission_rate: 10,
    }, stateHeadTN);
    const dealerTNId = dlr2.body.id;
    await request('POST', `/api/dealers/${dealerTNId}/approve`, {}, stateHeadTN);

    // Marketing Campaigns
    const campRes = await request('POST', '/api/marketing', {
      title: 'KA Tech Pack 2026',
      channel: 'Google Ads',
      state: 'Karnataka',
      budget: 50000,
    }, subMarketer);
    const campaignId = campRes.body.id;

    // -------------------------------------------------------------------------
    // TEST SECTION A: Cross-State Organizational Boundary Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION A: Cross-State Boundary Isolation ---');
    const resLeadsSHKA = await request('GET', '/api/leads', null, stateHeadKA);
    test('Cross-State: state_head_ka GET /api/leads returns 200', resLeadsSHKA.status === 200, 200, resLeadsSHKA.status);
    const kaLeadIds = resLeadsSHKA.body.map((l) => l.id);
    test('Cross-State: state_head_ka sees Lead A (KA)', kaLeadIds.includes(leadAId), true, kaLeadIds.includes(leadAId));
    test('Cross-State: state_head_ka sees Lead B (KA)', kaLeadIds.includes(leadBId), true, kaLeadIds.includes(leadBId));
    test('Cross-State: state_head_ka CANNOT see Lead C (TN)', !kaLeadIds.includes(leadCId), true, !kaLeadIds.includes(leadCId));

    const resLeadsSHTN = await request('GET', '/api/leads', null, stateHeadTN);
    const tnLeadIds = resLeadsSHTN.body.map((l) => l.id);
    test('Cross-State: state_head_tn sees Lead C (TN)', tnLeadIds.includes(leadCId), true, tnLeadIds.includes(leadCId));
    test('Cross-State: state_head_tn CANNOT see Lead A or B (KA)', !tnLeadIds.includes(leadAId) && !tnLeadIds.includes(leadBId), true, !tnLeadIds.includes(leadAId));

    // Branch Head KA: scoped to Karnataka Bangalore branch
    const resLeadsBHKA = await request('GET', '/api/leads', null, branchHeadKA);
    const bhLeadIds = resLeadsBHKA.body.map((l) => l.id);
    test('Branch Scope: branch_head_ka sees Lead A & B', bhLeadIds.includes(leadAId) && bhLeadIds.includes(leadBId), true, true);
    test('Branch Scope: branch_head_ka CANNOT see Lead C (TN)', !bhLeadIds.includes(leadCId), true, !bhLeadIds.includes(leadCId));

    // AMC Cross-State Isolation
    const resAmcKA = await request('GET', '/api/amc', null, stateHeadKA);
    const kaAmcIds = resAmcKA.body.map((a) => a.id);
    test('Cross-State: state_head_ka sees KA AMC', kaAmcIds.includes(amcKAId), true, kaAmcIds.includes(amcKAId));
    test('Cross-State: state_head_ka CANNOT see TN AMC', !kaAmcIds.includes(amcTNId), true, !kaAmcIds.includes(amcTNId));

    // Service Complaints Cross-State Isolation
    const resCompKA = await request('GET', '/api/service-complaints', null, stateHeadKA);
    const kaCompIds = resCompKA.body.map((c) => c.id);
    test('Cross-State: state_head_ka sees KA Complaints', kaCompIds.includes(complaintKAId), true, kaCompIds.includes(complaintKAId));
    test('Cross-State: state_head_ka CANNOT see TN Complaints', !kaCompIds.includes(complaintTNId), true, !kaCompIds.includes(complaintTNId));

    // Dealers Cross-State Isolation
    const resDealerKA = await request('GET', '/api/dealers', null, stateHeadKA);
    const kaDealerIds = resDealerKA.body.map((d) => d.id);
    test('Cross-State: state_head_ka sees KA Dealers', kaDealerIds.includes(dealerKAId), true, kaDealerIds.includes(dealerKAId));
    test('Cross-State: state_head_ka CANNOT see TN Dealers', !kaDealerIds.includes(dealerTNId), true, !kaDealerIds.includes(dealerTNId));

    // -------------------------------------------------------------------------
    // TEST SECTION B: Self-Leads Isolation (Sales Engineers)
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION B: Self-Leads Isolation ---');
    const resLeadsSE1 = await request('GET', '/api/leads', null, salesRepKA1);
    test('Self Scope: sales_engineer_ka_1 GET /api/leads returns 200', resLeadsSE1.status === 200, 200, resLeadsSE1.status);
    const se1LeadIds = resLeadsSE1.body.map((l) => l.id);
    test('Self Scope: sales_engineer_ka_1 sees assigned Lead A', se1LeadIds.includes(leadAId), true, se1LeadIds.includes(leadAId));
    test('Self Scope: sales_engineer_ka_1 CANNOT see colleague Lead B in same branch', !se1LeadIds.includes(leadBId), true, !se1LeadIds.includes(leadBId));
    test('Self Scope: sales_engineer_ka_1 CANNOT see Lead C', !se1LeadIds.includes(leadCId), true, !se1LeadIds.includes(leadCId));

    const resLeadsSE2 = await request('GET', '/api/leads', null, salesRepKA2);
    const se2LeadIds = resLeadsSE2.body.map((l) => l.id);
    test('Self Scope: sales_engineer_ka_2 sees assigned Lead B', se2LeadIds.includes(leadBId), true, se2LeadIds.includes(leadBId));
    test('Self Scope: sales_engineer_ka_2 CANNOT see Lead A', !se2LeadIds.includes(leadAId), true, !se2LeadIds.includes(leadAId));

    // Quotations list scoping
    const resQuoteSE1 = await request('GET', '/api/quotations', null, salesRepKA1);
    const se1QuoteIds = resQuoteSE1.body.map((q) => q.id);
    test('Self Scope: sales_engineer_ka_1 sees Quote A', se1QuoteIds.includes(quoteAId), true, se1QuoteIds.includes(quoteAId));
    test('Self Scope: sales_engineer_ka_1 CANNOT see Quote B or C', !se1QuoteIds.includes(quoteBId) && !se1QuoteIds.includes(quoteCId), true, true);

    // AMC list scoping & read-only access for Sales Engineer
    const resAmcSE1 = await request('GET', '/api/amc', null, salesRepKA1);
    test('Self Scope: sales_engineer_ka_1 GET /api/amc returns 200', resAmcSE1.status === 200, 200, resAmcSE1.status);
    const se1AmcIds = resAmcSE1.body.map((a) => a.id);
    test('Self Scope: sales_engineer_ka_1 sees assigned AMC A (tied to Lead A)', se1AmcIds.includes(amcKAId), true, se1AmcIds.includes(amcKAId));
    test('Self Scope: sales_engineer_ka_1 CANNOT see AMC B or TN AMC', !se1AmcIds.includes(amcTNId), true, !se1AmcIds.includes(amcTNId));

    // Sales engineer blocked from mutating AMC status (Cancel / Reactivate)
    const resAmcCancelSE1 = await request('PATCH', `/api/amc/${amcKAId}/status`, { status: 'cancelled' }, salesRepKA1);
    test('AMC Mutation Security: sales_engineer forbidden from cancelling AMC (403)', resAmcCancelSE1.status === 403, 403, resAmcCancelSE1.status);

    // Attendance visibility for Sales Engineer
    const resAttSE1 = await request('GET', '/api/attendance', null, salesRepKA1);
    test('HRMS Attendance: sales_engineer GET /api/attendance returns 200', resAttSE1.status === 200, 200, resAttSE1.status);
    const foreignAttUserIds = resAttSE1.body.filter((r) => r.user_id !== salesRepKA1.id);
    test('HRMS Attendance Isolation: sales_engineer only sees own attendance records', foreignAttUserIds.length === 0, true, foreignAttUserIds.length === 0);

    // -------------------------------------------------------------------------
    // TEST SECTION C: Direct Record Access & IDOR Prevention (GET /:id)
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION C: IDOR Prevention via Direct Record Endpoints ---');
    // Lead Direct Access
    const idorLeadOwn = await request('GET', `/api/leads/${leadAId}`, null, salesRepKA1);
    test('IDOR: Own lead access returns 200', idorLeadOwn.status === 200, 200, idorLeadOwn.status);
    test('IDOR: Own lead payload matches Lead A', idorLeadOwn.body.id === leadAId, true, idorLeadOwn.body.id === leadAId);

    const idorLeadPeer = await request('GET', `/api/leads/${leadBId}`, null, salesRepKA1);
    test('IDOR: Cross-peer lead access returns 403 Forbidden', idorLeadPeer.status === 403, 403, idorLeadPeer.status);

    const idorLeadCrossState = await request('GET', `/api/leads/${leadCId}`, null, salesRepKA1);
    test('IDOR: Cross-state lead access by sales engineer returns 403 Forbidden', idorLeadCrossState.status === 403, 403, idorLeadCrossState.status);

    const idorSHCrossState = await request('GET', `/api/leads/${leadCId}`, null, stateHeadKA);
    test('IDOR: Cross-state lead access by state_head returns 403 Forbidden', idorSHCrossState.status === 403, 403, idorSHCrossState.status);

    const idorAdminLead = await request('GET', `/api/leads/${leadCId}`, null, superAdmin);
    test('IDOR: Super admin direct lead access returns 200 OK', idorAdminLead.status === 200, 200, idorAdminLead.status);

    const idorNonExistent = await request('GET', '/api/leads/ENQ-999999', null, superAdmin);
    test('IDOR: Non-existent lead returns 404 Not Found', idorNonExistent.status === 404, 404, idorNonExistent.status);

    // Quotation Direct Access
    const idorQuoteOwn = await request('GET', `/api/quotations/${quoteAId}`, null, salesRepKA1);
    test('IDOR: Own quotation access returns 200', idorQuoteOwn.status === 200, 200, idorQuoteOwn.status);

    const idorQuotePeer = await request('GET', `/api/quotations/${quoteBId}`, null, salesRepKA1);
    test('IDOR: Cross-peer quotation access returns 403 Forbidden', idorQuotePeer.status === 403, 403, idorQuotePeer.status);

    const idorQuoteCrossState = await request('GET', `/api/quotations/${quoteCId}`, null, stateHeadKA);
    test('IDOR: Cross-state quotation access by state_head returns 403 Forbidden', idorQuoteCrossState.status === 403, 403, idorQuoteCrossState.status);

    // A real attachment row makes direct document-ID authorization observable without creating
    // a file in the workspace. The peer must be denied before file-path resolution or metadata
    // disclosure; this suite keeps all generated artifacts inside the isolated test root.
    const docFixture = db.prepare(`INSERT INTO lead_documents
      (lead_id, category, original_name, file_path, file_size, mime_type, uploaded_by, created_at)
      VALUES (?, 'Test', 'private-tech-sheet.pdf', 'uploads/isolated-not-present.pdf', 12, 'application/pdf', ?, ?)`)
      .run(leadBId, salesRepKA2.id, Date.now());
    const ownDocs = await request('GET', `/api/leads/${leadAId}/documents`, null, salesRepKA1);
    test('Documents: owner can list own lead documents', ownDocs.status === 200, 200, ownDocs.status);
    const peerDocs = await request('GET', `/api/leads/${leadBId}/documents`, null, salesRepKA1);
    test('Documents Security: peer cannot list another engineer\'s documents (403)', peerDocs.status === 403, 403, peerDocs.status);
    const peerTechnicalData = await request('GET', `/api/leads/${leadBId}/technical-data`, null, salesRepKA1);
    test('Technical Requirements Security: peer cannot retrieve another engineer\'s requirements (403)', peerTechnicalData.status === 403, 403, peerTechnicalData.status);
    const peerTechnicalFiles = await request('GET', `/api/leads/${leadBId}/technical-data/files`, null, salesRepKA1);
    test('Technical Documents Security: peer cannot list another engineer\'s requirements files (403)', peerTechnicalFiles.status === 403, 403, peerTechnicalFiles.status);
    const peerDocumentDownload = await request('GET', `/api/leads/${leadBId}/documents/${docFixture.lastInsertRowid}/download`, null, salesRepKA1);
    test('Documents Security: direct foreign document ID is concealed (404)', peerDocumentDownload.status === 404, 404, peerDocumentDownload.status);

    // -------------------------------------------------------------------------
    // TEST SECTION D: Query Parameter Tampering Resistance
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION D: Query Parameter Tampering Resistance ---');
    // sales_engineer tampering with ?state= or ?owner_id=
    const tamperQuerySE1 = await request('GET', `/api/leads?state=Tamil+Nadu`, null, salesRepKA1);
    test('Tamper Resistance: sales_engineer requesting ?state=TN gets empty (cannot escape self)', tamperQuerySE1.body.length === 0, true, tamperQuerySE1.body.length === 0);

    const tamperQuerySE1Owner = await request('GET', `/api/leads?owner_id=${salesRepKA2.id}`, null, salesRepKA1);
    test('Tamper Resistance: sales_engineer requesting ?owner_id=colleague gets empty', tamperQuerySE1Owner.body.length === 0, true, tamperQuerySE1Owner.body.length === 0);

    // state_head tampering with ?state=
    const tamperQuerySHKA = await request('GET', `/api/leads?state=Tamil+Nadu`, null, stateHeadKA);
    test('Tamper Resistance: state_head_ka requesting ?state=TN gets empty (cannot widen)', tamperQuerySHKA.body.length === 0, true, tamperQuerySHKA.body.length === 0);

    // Reports tampering
    const tamperReportSHKA = await request('GET', `/api/reports/sales?state=Tamil+Nadu`, null, stateHeadKA);
    test('Tamper Resistance: state_head_ka reports/sales constrained to KA data (zero TN quotes)', tamperReportSHKA.body.quotations_sent === 0, true, tamperReportSHKA.body.quotations_sent === 0);

    // -------------------------------------------------------------------------
    // TEST SECTION E: Service Engineer & Portal Gating
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION E: Service Engineer & Portal Gating ---');
    const resPortalSvc = await request('GET', '/api/portal/service-engineer/summary', null, serviceEngKA);
    test('Portal: service_engineer accesses summary (200)', resPortalSvc.status === 200, 200, resPortalSvc.status);
    test('Portal: summary contains assigned visits count', resPortalSvc.body.upcoming_visits != null, true, true);

    const resPortalSales = await request('GET', '/api/portal/service-engineer/summary', null, salesRepKA1);
    test('Portal: sales_engineer blocked from service portal summary (403)', resPortalSales.status === 403, 403, resPortalSales.status);

    const resPortalAccounts = await request('GET', '/api/portal/service-engineer/summary', null, accountsUser);
    test('Portal: accounts blocked from service portal summary (403)', resPortalAccounts.status === 403, 403, resPortalAccounts.status);

    // -------------------------------------------------------------------------
    // TEST SECTION F: Support & Service Complaints Mutations
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION F: Service Complaints Mutations & Support Access ---');
    // Support can view service complaints
    const resCompSupport = await request('GET', '/api/service-complaints', null, supportUser);
    test('Support: support role views service complaints (200)', resCompSupport.status === 200, 200, resCompSupport.status);

    // Support can view AMC visits
    const resAmcVisitsSupport = await request('GET', `/api/amc/${amcKAId}/visits`, null, supportUser);
    test('Support: support role views AMC visits within scope (200)', resAmcVisitsSupport.status === 200, 200, resAmcVisitsSupport.status);

    // Non-service roles CANNOT mutate complaints (complaintMutable check)
    const mutateBySales = await request('PATCH', `/api/service-complaints/${complaintKAId}/resolve`, { resolution_notes: 'fixed', remote: true }, salesRepKA1);
    test('Complaint Mutation: sales_engineer cannot mutate complaints (403)', mutateBySales.status === 403, 403, mutateBySales.status);

    const mutateByAcc = await request('PATCH', `/api/service-complaints/${complaintKAId}/resolve`, { resolution_notes: 'fixed', remote: true }, accountsUser);
    test('Complaint Mutation: accounts cannot mutate complaints (403)', mutateByAcc.status === 403, 403, mutateByAcc.status);

    const mutateByProd = await request('PATCH', `/api/service-complaints/${complaintKAId}/resolve`, { resolution_notes: 'fixed', remote: true }, productionUser);
    test('Complaint Mutation: production cannot mutate complaints (403)', mutateByProd.status === 403, 403, mutateByProd.status);

    const mutateByMkt = await request('PATCH', `/api/service-complaints/${complaintKAId}/resolve`, { resolution_notes: 'fixed', remote: true }, subMarketer);
    test('Complaint Mutation: sub_marketer cannot mutate complaints (403)', mutateByMkt.status === 403, 403, mutateByMkt.status);

    // Authorized service engineer can update their assigned complaint
    const mutateBySvc = await request('PATCH', `/api/service-complaints/${complaintKAId}/resolve`, { resolution_notes: 'All checks passed', remote: true }, serviceEngKA);
    test('Complaint Mutation: assigned service_engineer can resolve complaint (200)', mutateBySvc.status === 200, 200, mutateBySvc.status);

    // -------------------------------------------------------------------------
    // TEST SECTION G: Accounts & Financial Route Hardening
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION G: Accounts & Financial Route Hardening ---');
    // Accounts order financial list
    const resAccOrders = await request('GET', '/api/accounts/orders', null, accountsUser);
    test('Accounts: accounts role accesses financial orders list (200)', resAccOrders.status === 200, 200, resAccOrders.status);

    const blockSalesAccOrders = await request('GET', '/api/accounts/orders', null, salesRepKA1);
    test('Accounts Security: sales_engineer blocked from GET /api/accounts/orders (403)', blockSalesAccOrders.status === 403, 403, blockSalesAccOrders.status);

    const blockSvcAccOrders = await request('GET', '/api/accounts/orders', null, serviceEngKA);
    test('Accounts Security: service_engineer blocked from GET /api/accounts/orders (403)', blockSvcAccOrders.status === 403, 403, blockSvcAccOrders.status);

    const blockProdAccOrders = await request('GET', '/api/accounts/orders', null, productionUser);
    test('Accounts Security: production blocked from GET /api/accounts/orders (403)', blockProdAccOrders.status === 403, 403, blockProdAccOrders.status);

    // Payment history route hardening
    const resPayHistory = await request('GET', `/api/accounts/orders/${orderAId}/payments`, null, accountsUser);
    test('Accounts: accounts role views payment history (200)', resPayHistory.status === 200, 200, resPayHistory.status);

    const blockSalesPayHistory = await request('GET', `/api/accounts/orders/${orderAId}/payments`, null, salesRepKA1);
    test('Accounts Security: sales_engineer blocked from GET payments history (403)', blockSalesPayHistory.status === 403, 403, blockSalesPayHistory.status);

    // Payment recording mutation
    const blockSalesPayPost = await request('POST', `/api/accounts/orders/${orderAId}/payments`, {
      amount: 50000,
      type: 'balance',
      payment_method: 'RTGS',
      reference_number: 'RTGS-TEST-01',
    }, salesRepKA1);
    test('Accounts Security: sales_engineer cannot record payment (403)', blockSalesPayPost.status === 403, 403, blockSalesPayPost.status);

    const allowAccPayPost = await request('POST', `/api/accounts/orders/${orderAId}/payments`, {
      amount: 50000,
      type: 'balance',
      payment_method: 'RTGS',
      reference_number: 'RTGS-TEST-02',
    }, accountsUser);
    test('Accounts: accounts role can record payment (201)', allowAccPayPost.status === 201, 201, allowAccPayPost.status);

    // -------------------------------------------------------------------------
    // TEST SECTION H: Production & Engineering Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION H: Production & Engineering Isolation ---');
    // Production can view orders list
    const prodOrders = await request('GET', '/api/orders', null, productionUser);
    test('Production: production role can access orders (200)', prodOrders.status === 200, 200, prodOrders.status);

    // Production CANNOT create sales quotations
    const prodCreateQuote = await request('POST', '/api/quotations', {
      lead_id: leadAId,
      amount: '900000',
      valid_till: '2026-12-31',
      item: 'Machine Spec',
    }, productionUser);
    test('Production Security: production role blocked from creating quotations (403)', prodCreateQuote.status === 403, 403, prodCreateQuote.status);

    // -------------------------------------------------------------------------
    // TEST SECTION I: Sub-Marketer Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION I: Sub-Marketer Isolation ---');
    const resMktCampaigns = await request('GET', '/api/marketing', null, subMarketer);
    test('Sub-Marketer: can access marketing campaigns (200)', resMktCampaigns.status === 200, 200, resMktCampaigns.status);

    const mktAccessAccounts = await request('GET', '/api/accounts/orders', null, subMarketer);
    test('Sub-Marketer Security: blocked from accounts orders (403)', mktAccessAccounts.status === 403, 403, mktAccessAccounts.status);

    const mktCreateDealer = await request('POST', '/api/dealers', {
      name: 'Illegal Dealer',
      phone: '9876543210',
      state: 'Karnataka',
    }, subMarketer);
    test('Sub-Marketer Security: blocked from creating dealers (403)', mktCreateDealer.status === 403, 403, mktCreateDealer.status);

    // -------------------------------------------------------------------------
    // TEST SECTION J: Scoped CSV Export Gating
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION J: Scoped CSV Export Gating ---');
    // super_admin full export
    const expAdmin = await request('GET', '/api/export/leads.csv', null, superAdmin);
    test('Export: super_admin GET leads.csv (200)', expAdmin.status === 200, 200, expAdmin.status);
    test('Export: super_admin leads.csv contains all 3 customer names',
      expAdmin.raw.includes('Customer Alpha') && expAdmin.raw.includes('Customer Beta') && expAdmin.raw.includes('Customer Gamma'),
      true, true);

    // state_head export scoped to Karnataka
    const expSHKA = await request('GET', '/api/export/leads.csv', null, stateHeadKA);
    test('Export: state_head_ka GET leads.csv (200)', expSHKA.status === 200, 200, expSHKA.status);
    test('Export: state_head_ka leads.csv contains Alpha and Beta',
      expSHKA.raw.includes('Customer Alpha') && expSHKA.raw.includes('Customer Beta'),
      true, true);
    test('Export: state_head_ka leads.csv DOES NOT contain Gamma (TN)',
      !expSHKA.raw.includes('Customer Gamma'),
      true, true);

    // IC Roles Forbidden from CSV Export
    const expSales = await request('GET', '/api/export/leads.csv', null, salesRepKA1);
    test('Export Security: sales_engineer forbidden from leads.csv (403)', expSales.status === 403, 403, expSales.status);

    const expSvc = await request('GET', '/api/export/service-complaints.csv', null, serviceEngKA);
    test('Export Security: service_engineer forbidden from complaints.csv (403)', expSvc.status === 403, 403, expSvc.status);

    const expSupport = await request('GET', '/api/export/leads.csv', null, supportUser);
    test('Export Security: support forbidden from leads.csv (403)', expSupport.status === 403, 403, expSupport.status);

    const expProd = await request('GET', '/api/export/orders.csv', null, productionUser);
    test('Export Security: production forbidden from orders.csv (403)', expProd.status === 403, 403, expProd.status);

    const expMkt = await request('GET', '/api/export/campaigns.csv', null, subMarketer);
    test('Export Security: sub_marketer forbidden from campaigns.csv (403)', expMkt.status === 403, 403, expMkt.status);

    // Accounts is in EXPORT_TIERS
    const expAcc = await request('GET', '/api/export/payments.csv', null, accountsUser);
    test('Export: accounts allowed to export payments.csv (200)', expAcc.status === 200, 200, expAcc.status);

    // -------------------------------------------------------------------------
    // TEST SECTION K: Administrative & System Control Protection
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION K: Administrative & System Control Protection ---');
    const adminOverview = await request('GET', '/api/admin/overview', null, superAdmin);
    test('Admin Security: super_admin accesses admin overview (200)', adminOverview.status === 200, 200, adminOverview.status);

    const blockSHOverview = await request('GET', '/api/admin/overview', null, stateHeadKA);
    test('Admin Security: state_head blocked from admin overview (403)', blockSHOverview.status === 403, 403, blockSHOverview.status);

    const blockSMOverview = await request('GET', '/api/admin/overview', null, salesMgrKA);
    test('Admin Security: sales_manager blocked from admin overview (403)', blockSMOverview.status === 403, 403, blockSMOverview.status);

    const blockAccOverview = await request('GET', '/api/admin/overview', null, accountsUser);
    test('Admin Security: accounts blocked from admin overview (403)', blockAccOverview.status === 403, 403, blockAccOverview.status);

    // Hot Backup Security
    const adminBackup = await request('POST', '/api/export/backup', {}, superAdmin);
    test('Backup Security: super_admin triggers hot backup (201)', adminBackup.status === 201, 201, adminBackup.status);

    const blockSHBackup = await request('POST', '/api/export/backup', {}, stateHeadKA);
    test('Backup Security: state_head blocked from triggering backup (403)', blockSHBackup.status === 403, 403, blockSHBackup.status);

    // Global User Management Security
    const adminUsers = await request('GET', '/api/auth/users', null, superAdmin);
    test('User Management: super_admin GET /api/auth/users (200)', adminUsers.status === 200, 200, adminUsers.status);

    const blockSHUsers = await request('GET', '/api/auth/users', null, stateHeadKA);
    test('User Management Security: state_head blocked from global user directory (403)', blockSHUsers.status === 403, 403, blockSHUsers.status);

    // -------------------------------------------------------------------------
    // TEST SECTION L: State Team Management Boundaries
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION L: State Team Management Boundaries ---');
    // state_head can add sales_engineer in their state
    const addTeamMember = await request('POST', '/api/auth/users/state-team', {
      name: 'New KA Rep',
      email: 'new.rep.ka@tp.test',
      password: 'TemporaryPassword123!',
      tier: 'sales_engineer',
      access_scope: 'self_leads_only',
      state: 'Karnataka',
    }, stateHeadKA);
    test('State Team: state_head_ka adds sales_engineer in Karnataka (201)', addTeamMember.status === 201, 201, addTeamMember.status);

    // state_head CANNOT add member in another state
    const addCrossStateMember = await request('POST', '/api/auth/users/state-team', {
      name: 'Illegal TN Rep',
      email: 'illegal.tn@tp.test',
      password: 'TemporaryPassword123!',
      tier: 'sales_engineer',
      access_scope: 'self_leads_only',
      state: 'Tamil Nadu',
    }, stateHeadKA);
    test('State Team Boundary: state_head cannot add member in another state (400)', addCrossStateMember.status === 400, 400, addCrossStateMember.status);

    // state_head CANNOT grant all_india scope
    const addEscalatedScopeMember = await request('POST', '/api/auth/users/state-team', {
      name: 'Escalated Scope Rep',
      email: 'escalated.rep@tp.test',
      password: 'TemporaryPassword123!',
      tier: 'sales_engineer',
      access_scope: 'all_india',
      state: 'Karnataka',
    }, stateHeadKA);
    test('State Team Boundary: state_head cannot grant all_india scope (403)', addEscalatedScopeMember.status === 403, 403, addEscalatedScopeMember.status);

    // state_head CANNOT create super_admin tier
    const addIllegalTierMember = await request('POST', '/api/auth/users/state-team', {
      name: 'Rogue Admin',
      email: 'rogue.admin@tp.test',
      password: 'TemporaryPassword123!',
      tier: 'super_admin',
      access_scope: 'all_india',
      state: 'Karnataka',
    }, stateHeadKA);
    test('State Team Boundary: state_head cannot create super_admin tier (400)', addIllegalTierMember.status === 400, 400, addIllegalTierMember.status);

    // -------------------------------------------------------------------------
    // TEST SECTION M: Live Workforce Roster Is Management-Tier Only
    // -------------------------------------------------------------------------
    // GET /api/attendance/live-roster returns a COMPANY-WIDE view: every active user's
    // live call presence, break state, territory and completed-call counts, grouped by
    // state. That is an oversight tool, not personal attendance data.
    //
    // The Workforce tab already hides #execWorkforceHub from individual contributors
    // client-side, but a client-side hide is not an authorization control — the endpoint
    // still answered any authenticated user. The route is now guarded with
    // requireTier(...WORKFORCE_HUB_TIERS) on the server, so the UI and the API enforce the
    // same rule. These tests lock that in at the API boundary.
    console.log('\n--- SECTION M: Live Workforce Roster Authorization ---');

    // Individual contributors must be refused outright.
    const rosterSE = await request('GET', '/api/attendance/live-roster', null, salesRepKA1);
    test('Workforce Roster Security: sales_engineer blocked from /live-roster (403)', rosterSE.status === 403, 403, rosterSE.status);
    test('Workforce Roster Security: sales_engineer refusal returns no roster data',
      rosterSE.status === 403 && rosterSE.body?.total_staff === undefined && rosterSE.body?.states === undefined && rosterSE.body?.on_call_count === undefined,
      true, `status=${rosterSE.status} body=${JSON.stringify(rosterSE.body)}`);

    const rosterSvc = await request('GET', '/api/attendance/live-roster', null, serviceEngKA);
    test('Workforce Roster Security: service_engineer blocked from /live-roster (403)', rosterSvc.status === 403, 403, rosterSvc.status);

    // Management tiers keep full access. sales_director is seeded here because the persona
    // block above does not include one; it is the fifth tier in WORKFORCE_HUB_TIERS.
    const salesDirectorKA = addUser('KA Sales Director', 'sd.ka@tp.test', 'sales_director', 'Karnataka', 'branch_wise');

    const rosterSA = await request('GET', '/api/attendance/live-roster', null, superAdmin);
    test('Workforce Roster Access: super_admin allowed (200)', rosterSA.status === 200, 200, rosterSA.status);

    const rosterSH = await request('GET', '/api/attendance/live-roster', null, stateHeadKA);
    test('Workforce Roster Access: state_head allowed (200)', rosterSH.status === 200, 200, rosterSH.status);

    const rosterBH = await request('GET', '/api/attendance/live-roster', null, branchHeadKA);
    test('Workforce Roster Access: branch_head allowed (200)', rosterBH.status === 200, 200, rosterBH.status);

    const rosterSM = await request('GET', '/api/attendance/live-roster', null, salesMgrKA);
    test('Workforce Roster Access: sales_manager allowed (200)', rosterSM.status === 200, 200, rosterSM.status);

    const rosterSD = await request('GET', '/api/attendance/live-roster', null, salesDirectorKA);
    test('Workforce Roster Access: sales_director allowed (200)', rosterSD.status === 200, 200, rosterSD.status);

    // The guard is authorization-only: an authorized caller's response shape is unchanged.
    // Note `states` (not the internal `statesObj` accumulator) is what the route returns —
    // it is Object.values(statesObj), i.e. one entry per state/territory.
    test('Workforce Roster Access: authorized response shape is unchanged',
      rosterSA.status === 200 &&
      rosterSA.body?.total_staff !== undefined &&
      rosterSA.body?.on_call_count !== undefined &&
      rosterSA.body?.available_count !== undefined &&
      Array.isArray(rosterSA.body?.states),
      true, JSON.stringify({
        total_staff: rosterSA.body?.total_staff,
        on_call_count: rosterSA.body?.on_call_count,
        available_count: rosterSA.body?.available_count,
        statesIsArray: Array.isArray(rosterSA.body?.states),
        stateCount: Array.isArray(rosterSA.body?.states) ? rosterSA.body.states.length : null,
      }));

    // -------------------------------------------------------------------------
    // TEST SECTION N: Available-Agents Roster Is Management-Tier Only
    // -------------------------------------------------------------------------
    // GET /api/attendance/available-agents returns one entry per ACTIVE user with
    // name, email, role, tier, state, branch, live availability, break type/timestamps
    // and each agent's open assigned-lead count. Unlike /live-roster it never scoped its
    // result set to the caller at all — it ignored req.user entirely and returned the whole
    // company to any authenticated caller, including individual contributors.
    //
    // It was commented as an "internal endpoint for IVR / cloud telephony systems", so it
    // was worth checking whether a user-tier guard was the wrong control for a
    // machine-to-machine surface. It is not: the route sits behind router.use(requireAuth)
    // with no API key, HMAC or provider-signature scheme anywhere on it, so an external
    // IVR (Exotel/Knowlarity/Ozonetel/Twilio) could never have called it as written, and
    // no IVR integration in this codebase consumes it. Its only caller is the Expenses
    // staff filter in the UI, which is already gated to managers client-side. The
    // same requireTier(...WORKFORCE_HUB_TIERS) gate as /live-roster is therefore the
    // correct control, and it is a superset of the UI's manager check, so the existing
    // caller keeps working. These tests lock both halves of that in.
    console.log('\n--- SECTION N: Available-Agents Roster Authorization ---');

    // An anonymous caller is refused by requireAuth, before the tier guard.
    const agentsAnon = await request('GET', '/api/attendance/available-agents', null, null);
    test('Available-Agents Security: unauthenticated request refused (401)', agentsAnon.status === 401, 401, agentsAnon.status);

    // Individual contributors must be refused outright.
    const agentsSE = await request('GET', '/api/attendance/available-agents', null, salesRepKA1);
    test('Available-Agents Security: sales_engineer blocked from /available-agents (403)', agentsSE.status === 403, 403, agentsSE.status);

    const agentsSvc = await request('GET', '/api/attendance/available-agents', null, serviceEngKA);
    test('Available-Agents Security: service_engineer blocked from /available-agents (403)', agentsSvc.status === 403, 403, agentsSvc.status);

    // The refusal must not leak any roster payload — no array, and none of the fields that
    // make this endpoint sensitive (email, availability, open lead counts).
    test('Available-Agents Security: refusal returns no roster data',
      agentsSE.status === 403 &&
      !Array.isArray(agentsSE.body) &&
      agentsSE.body?.email === undefined &&
      agentsSE.body?.name === undefined &&
      agentsSE.body?.agent_id === undefined &&
      agentsSE.body?.availability_status === undefined &&
      agentsSE.body?.active_assigned_leads_count === undefined,
      true, `status=${agentsSE.status} body=${JSON.stringify(agentsSE.body)}`);

    test('Available-Agents Security: refusal uses the standard tier-denied message',
      agentsSE.body?.error === 'Your role tier is not permitted to perform this action',
      'Your role tier is not permitted to perform this action', agentsSE.body?.error);

    // Management tiers keep full access, matching the UI's existing manager-gated caller.
    const agentsSA = await request('GET', '/api/attendance/available-agents', null, superAdmin);
    test('Available-Agents Access: super_admin allowed (200)', agentsSA.status === 200, 200, agentsSA.status);

    const agentsSH = await request('GET', '/api/attendance/available-agents', null, stateHeadKA);
    test('Available-Agents Access: state_head allowed (200)', agentsSH.status === 200, 200, agentsSH.status);

    const agentsBH = await request('GET', '/api/attendance/available-agents', null, branchHeadKA);
    test('Available-Agents Access: branch_head allowed (200)', agentsBH.status === 200, 200, agentsBH.status);

    const agentsSM = await request('GET', '/api/attendance/available-agents', null, salesMgrKA);
    test('Available-Agents Access: sales_manager allowed (200)', agentsSM.status === 200, 200, agentsSM.status);

    const agentsSD = await request('GET', '/api/attendance/available-agents', null, salesDirectorKA);
    test('Available-Agents Access: sales_director allowed (200)', agentsSD.status === 200, 200, agentsSD.status);

    // The guard is authorization-only: an authorized caller's response shape is unchanged,
    // so the Expenses staff filter that consumes this endpoint keeps rendering.
    test('Available-Agents Access: authorized response shape is unchanged',
      agentsSA.status === 200 && Array.isArray(agentsSA.body) &&
      agentsSA.body.length > 0 &&
      agentsSA.body.every(a =>
        a.agent_id !== undefined && a.name !== undefined &&
        a.availability_status !== undefined &&
        a.is_available_for_calls !== undefined &&
        a.active_assigned_leads_count !== undefined),
      true, JSON.stringify({
        status: agentsSA.status,
        isArray: Array.isArray(agentsSA.body),
        count: Array.isArray(agentsSA.body) ? agentsSA.body.length : null,
        sampleKeys: Array.isArray(agentsSA.body) && agentsSA.body[0] ? Object.keys(agentsSA.body[0]) : null,
      }));

    // The existing caller filters by state; that query param must still work under the guard.
    const agentsKA = await request('GET', '/api/attendance/available-agents?state=Karnataka', null, superAdmin);
    test('Available-Agents Access: state filter still works for an authorized caller',
      agentsKA.status === 200 && Array.isArray(agentsKA.body) &&
      agentsKA.body.every(a => String(a.state).toLowerCase() === 'karnataka'),
      true, `status=${agentsKA.status} count=${Array.isArray(agentsKA.body) ? agentsKA.body.length : 'not-an-array'}`);

    // -------------------------------------------------------------------------
    // TEST SECTION O: Telephony Call Data And Dealer Staff Directory
    // -------------------------------------------------------------------------
    // Two company-wide exposures in the telephony layer, plus the dealer staff directory:
    //
    //   GET  /api/telephony/calls/recent   - no filter at all; every row carries customer
    //                                          phone numbers, the customer company name,
    //                                          notes and the recording URL.
    //   GET  /api/telephony/calls/:id      - getCallById selects c.*, any id, no ownership.
    //   POST /api/telephony/simulate-inbound - fabricates an inbound call through the real
    //                                          routing path, so it creates a lead.
    //   POST /api/telephony/calls/:id/link-complaint - joined any call to any complaint.
    //   GET  /api/dealers/meta/sales-reps - name + email of every active user company-wide;
    //                                          same staff-directory leak as live-roster and
    //                                          available-agents.
    console.log('\n--- SECTION O: Telephony Call Data Authorization ---');

    // Seed two call records so "own" vs "someone else's" is observable: one belonging to
    // the KA sales rep, one belonging to the KA service engineer (a different person).
    const callForSalesRep = 'CALL-SEC-OWN-KA';
    const callForServiceEng = 'CALL-SEC-SVC-KA';
    const nowMs = Date.now();
    const insertCall = db.prepare(`
      INSERT INTO telephony_calls
        (id, lead_id, salesperson_id, department, direction, provider, provider_call_id,
         caller_number, recipient_number, business_number, status, started_at,
         duration_seconds, recording_url, recording_status, notes, created_at, updated_at)
      VALUES (@id, @lead_id, @salesperson_id, 'sales', 'outbound', 'exotel', @pid,
              @caller_number, @recipient_number, '1800-TEST', 'completed', @started_at,
              42, @recording_url, 'available', @notes, @created_at, @created_at)
    `);
    insertCall.run({
      id: callForSalesRep, lead_id: null, salesperson_id: salesRepKA1.id,
      pid: 'sec-own-ka', caller_number: '080-4000-0001', recipient_number: '9812345678',
      recording_url: 'https://rec.example.test/own-ka.mp3', notes: 'Secret pricing discussed',
      started_at: nowMs, created_at: nowMs,
    });
    insertCall.run({
      id: callForServiceEng, lead_id: null, salesperson_id: serviceEngKA.id,
      pid: 'sec-svc-ka', caller_number: '080-4000-0002', recipient_number: '9812349999',
      recording_url: 'https://rec.example.test/svc-ka.mp3', notes: 'Customer disputed invoice',
      started_at: nowMs - 1000, created_at: nowMs - 1000,
    });

    // --- 1. GET /telephony/calls/recent : individual contributors see only their own -----
    const recentSE = await request('GET', '/api/telephony/calls/recent?limit=100', null, salesRepKA1);
    test('Telephony Calls Security: sales_engineer gets 200 on own-scoped recent calls', recentSE.status === 200, 200, recentSE.status);
    test('Telephony Calls Security: sales_engineer sees ONLY their own call records',
      recentSE.status === 200 && Array.isArray(recentSE.body?.calls) &&
      recentSE.body.calls.length > 0 &&
      recentSE.body.calls.every(c => c.salesperson_id === salesRepKA1.id),
      true, JSON.stringify({
        scope: recentSE.body?.scope,
        count: Array.isArray(recentSE.body?.calls) ? recentSE.body.calls.length : null,
        salespeople: Array.isArray(recentSE.body?.calls) ? [...new Set(recentSE.body.calls.map(c => c.salesperson_id))] : null,
        ownId: salesRepKA1.id,
      }));
    test('Telephony Calls Security: sales_engineer response carries no other staff recording URL',
      Array.isArray(recentSE.body?.calls) &&
      !recentSE.body.calls.some(c => String(c.recording_url || '').includes('svc-ka.mp3')),
      true, JSON.stringify(Array.isArray(recentSE.body?.calls) ? recentSE.body.calls.map(c => c.recording_url) : null));

    // Management keeps the cross-department oversight view (the panel is captioned
    // "Logged across CRM" and the oversight use case is legitimate).
    const recentSA = await request('GET', '/api/telephony/calls/recent?limit=100', null, superAdmin);
    test('Telephony Calls Access: super_admin still sees company-wide calls',
      recentSA.status === 200 && recentSA.body?.scope === 'company' &&
      new Set(recentSA.body.calls.map(c => c.salesperson_id)).size > 1,
      true, JSON.stringify({
        scope: recentSA.body?.scope,
        distinctStaff: new Set(recentSA.body?.calls?.map(c => c.salesperson_id) || []).size,
      }));

    const recentSD = await request('GET', '/api/telephony/calls/recent?limit=100', null, salesDirectorKA);
    test('Telephony Calls Access: sales_director still sees company-wide calls',
      recentSD.status === 200 && recentSD.body?.scope === 'company', true, `status=${recentSD.status} scope=${recentSD.body?.scope}`);

    // --- 2. GET /telephony/calls/:id : ownership / scope -----------------------------------
    const ownCall = await request('GET', `/api/telephony/calls/${callForSalesRep}`, null, salesRepKA1);
    test('Telephony Call Access: owner can fetch their own call record', ownCall.status === 200, 200, ownCall.status);

    const foreignCall = await request('GET', `/api/telephony/calls/${callForServiceEng}`, null, salesRepKA1);
    test('Telephony Call Security: sales_engineer blocked from another user\'s call (403)', foreignCall.status === 403, 403, foreignCall.status);
    test('Telephony Call Security: refused call record leaks no number, notes or recording',
      foreignCall.status === 403 &&
      foreignCall.body?.call === undefined &&
      !JSON.stringify(foreignCall.body || {}).includes('9812349999') &&
      !JSON.stringify(foreignCall.body || {}).includes('svc-ka.mp3') &&
      !JSON.stringify(foreignCall.body || {}).includes('disputed invoice'),
      true, `status=${foreignCall.status} body=${JSON.stringify(foreignCall.body)}`);

    const anyCallSA = await request('GET', `/api/telephony/calls/${callForServiceEng}`, null, superAdmin);
    test('Telephony Call Access: super_admin can fetch any call record', anyCallSA.status === 200, 200, anyCallSA.status);

    const missingCall = await request('GET', '/api/telephony/calls/CALL-DOES-NOT-EXIST', null, salesRepKA1);
    test('Telephony Call Access: unknown call id still 404s', missingCall.status === 404, 404, missingCall.status);

    // --- 3. GET /dealers/meta/sales-reps : management tier only -----------------------------
    const repsSE = await request('GET', '/api/dealers/meta/sales-reps', null, salesRepKA1);
    test('Dealer Directory Security: sales_engineer blocked from staff directory (403)', repsSE.status === 403, 403, repsSE.status);
    test('Dealer Directory Security: refusal leaks no staff emails or names',
      repsSE.status === 403 && !Array.isArray(repsSE.body) && repsSE.body?.email === undefined &&
      !JSON.stringify(repsSE.body || {}).includes('@'),
      true, `status=${repsSE.status} body=${JSON.stringify(repsSE.body)}`);

    const repsSvc = await request('GET', '/api/dealers/meta/sales-reps', null, serviceEngKA);
    test('Dealer Directory Security: service_engineer blocked from staff directory (403)', repsSvc.status === 403, 403, repsSvc.status);

    const repsSA = await request('GET', '/api/dealers/meta/sales-reps', null, superAdmin);
    test('Dealer Directory Access: super_admin allowed (200)', repsSA.status === 200, 200, repsSA.status);
    test('Dealer Directory Access: authorized caller still gets the rep dropdown shape',
      repsSA.status === 200 && Array.isArray(repsSA.body) && repsSA.body.length > 0 &&
      repsSA.body.every(u => u.id !== undefined && u.name !== undefined && u.email !== undefined),
      true, JSON.stringify({ count: Array.isArray(repsSA.body) ? repsSA.body.length : null }));

    const repsSD = await request('GET', '/api/dealers/meta/sales-reps', null, salesDirectorKA);
    test('Dealer Directory Access: sales_director allowed (200)', repsSD.status === 200, 200, repsSD.status);

    const repsSM = await request('GET', '/api/dealers/meta/sales-reps', null, salesMgrKA);
    test('Dealer Directory Access: sales_manager allowed (200)', repsSM.status === 200, 200, repsSM.status);

    // The ?state filter is the caller's normal path in the dealer form; it must still work.
    const repsKA = await request('GET', '/api/dealers/meta/sales-reps?state=Karnataka', null, superAdmin);
    test('Dealer Directory Access: state filter still works for an authorized caller',
      repsKA.status === 200 && Array.isArray(repsKA.body), true, `status=${repsKA.status} count=${Array.isArray(repsKA.body) ? repsKA.body.length : 'not-an-array'}`);

    // --- 4. POST /telephony/simulate-inbound : management only, and it must not write ------
    const callsBeforeSim = db.prepare('SELECT COUNT(*) as c FROM telephony_calls').get().c;
    const simSE = await request('POST', '/api/telephony/simulate-inbound', { caller_number: '9999999999' }, salesRepKA1);
    test('Telephony Simulate Security: sales_engineer blocked (403)', simSE.status === 403, 403, simSE.status);

    const simSvc = await request('POST', '/api/telephony/simulate-inbound', { caller_number: '9999999999' }, serviceEngKA);
    test('Telephony Simulate Security: service_engineer blocked (403)', simSvc.status === 403, 403, simSvc.status);

    const callsAfterBlockedSim = db.prepare('SELECT COUNT(*) as c FROM telephony_calls').get().c;
    test('Telephony Simulate Security: a refused simulate-inbound created no call record',
      callsAfterBlockedSim === callsBeforeSim, true, `before=${callsBeforeSim} after=${callsAfterBlockedSim}`);

    const simSA = await request('POST', '/api/telephony/simulate-inbound', { caller_number: '9999999999' }, superAdmin);
    test('Telephony Simulate Access: super_admin still allowed to simulate', simSA.status === 201 || simSA.status === 200, true, `status=${simSA.status} body=${JSON.stringify(simSA.body)}`);

    // --- 5. POST /telephony/calls/:id/link-complaint : both sides checked ------------------
    // A sales_engineer may never mutate a service complaint (complaintMutable returns false
    // for that tier outright), so this must be refused even for a call they own.
    const linkSE = await request('POST', `/api/telephony/calls/${callForSalesRep}/link-complaint`, { service_complaint_id: complaintKAId }, salesRepKA1);
    test('Telephony Link Security: sales_engineer cannot link a call to a complaint (403)', linkSE.status === 403, 403, linkSE.status);

    const afterSE = db.prepare('SELECT service_complaint_id FROM telephony_calls WHERE id = ?').get(callForSalesRep);
    test('Telephony Link Security: refused link left the call record unlinked',
      !afterSE?.service_complaint_id, true, JSON.stringify(afterSE));

    // The service engineer who owns the Karnataka complaint may link their own call to it.
    const linkOwn = await request('POST', `/api/telephony/calls/${callForServiceEng}/link-complaint`, { service_complaint_id: complaintKAId }, serviceEngKA);
    test('Telephony Link Access: owning service engineer can link their call to their complaint',
      linkOwn.status === 200, 200, `${linkOwn.status} ${JSON.stringify(linkOwn.body)}`);

    // ...but not to a complaint in another state that they neither own nor can see.
    const linkForeign = await request('POST', `/api/telephony/calls/${callForServiceEng}/link-complaint`, { service_complaint_id: complaintTNId }, serviceEngKA);
    test('Telephony Link Security: service_engineer blocked from an out-of-state complaint (403)', linkForeign.status === 403, 403, linkForeign.status);

    const afterForeign = db.prepare('SELECT service_complaint_id FROM telephony_calls WHERE id = ?').get(callForServiceEng);
    test('Telephony Link Security: out-of-state link attempt did not overwrite the complaint link',
      afterForeign?.service_complaint_id === complaintKAId, complaintKAId, afterForeign?.service_complaint_id);

  } finally {
    await stopServer();
  }

  // --------------------------------------------------------------------------
  // Summary & Report Generation
  // --------------------------------------------------------------------------
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  const totalCount = results.length;

  console.log('\n----------------------------------------');
  console.log(`TOTAL TESTS: ${totalCount} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
  console.log('----------------------------------------\n');

  const mdReport = `# Roles, Access Control & Organizational Visibility Verification Report

**Run ID**: \`${runId}\`  
**Database**: \`${dbPath}\`  
**Total Tests**: ${totalCount}  
**Passed**: ${passedCount}  
**Failed**: ${failedCount}  
**Pass Rate**: ${totalCount ? Math.round((passedCount / totalCount) * 100) : 0}%

## Executive Summary
This automated test suite verifies all 10 role tiers and 4 access scopes across the Technopac CRM platform:
- \`super_admin\` (All India administrator)
- \`state_head\` (State-wise monitoring & management)
- \`branch_head\` (Branch-wise operations)
- \`sales_manager\` (Branch-wise sales oversight)
- \`sales_engineer\` (Self leads only)
- \`service_engineer\` (Self assigned visits & complaints)
- \`sub_marketer\` (Marketing campaigns & attributed leads)
- \`support\` (Service complaints & AMC support)
- \`accounts\` (Order financials, payments ledger & finance reports)
- \`production\` (Order fulfillment, manufacturing stages & technical approval)

## Verification Breakdown

| # | Test Name | Expected | Actual | Result |
|---|---|---|---|---|
${results.map((r, i) => `| ${i + 1} | ${r.name} | \`${r.expected}\` | \`${r.actual}\` | ${r.passed ? '**PASS**' : '**FAIL**'} |`).join('\n')}
`;

  fs.writeFileSync(reportPath, mdReport, 'utf8');
  console.log(`Verification report written to ${reportPath}`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal error in test suite:', err);
  process.exit(1);
});
