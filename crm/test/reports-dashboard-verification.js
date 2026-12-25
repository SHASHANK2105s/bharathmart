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
tb.setup({ name: 'reports-dashboard-verification', isolate: true });

const runId = `AUTOMATED_REPORTS_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'REPORTS_DASHBOARD_TEST_REPORT.md');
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 90000);
    child.stdout.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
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

async function stopServer() {
  if (child) {
    child.kill();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  try {
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    if (fs.existsSync(`${dbPath}-wal`)) fs.unlinkSync(`${dbPath}-wal`);
    if (fs.existsSync(`${dbPath}-shm`)) fs.unlinkSync(`${dbPath}-shm`);
  } catch (_) {}
}

async function run() {
  console.log(`Starting Reports & Management Dashboards Verification [${runId}] on ${dbPath}`);
  await startServer();

  try {
    // ------------------------------------------------------------------------
    // Step 1: Seed Users across Tiers and Territories
    // ------------------------------------------------------------------------
    const admin = addUser('Executive Admin', 'exec.admin@technopac.test', 'super_admin', null, 'all_india');
    const stateHeadKA = addUser('KA State Head', 'head.ka@technopac.test', 'state_head', 'Karnataka', 'state_wise');
    const stateHeadTN = addUser('TN State Head', 'head.tn@technopac.test', 'state_head', 'Tamil Nadu', 'state_wise');
    const branchHeadBLR = addUser('BLR Branch Head', 'head.blr@technopac.test', 'branch_head', 'Karnataka', 'branch_wise');
    const salesMgr = addUser('Sales Manager', 'sales.mgr@technopac.test', 'sales_manager', 'Karnataka', 'state_wise');
    const salesRepKA = addUser('KA Sales Engineer', 'rep.ka@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const salesRepTN = addUser('TN Sales Engineer', 'rep.tn@technopac.test', 'sales_engineer', 'Tamil Nadu', 'self_leads_only');
    const serviceEng = addUser('KA Service Engineer', 'service.ka@technopac.test', 'service_engineer', 'Karnataka', 'state_wise');
    // Batch 5 (Dec 2026): a Sales Engineer's own enquiry must be inside their verified coverage and they must be checked
    // in. Test setup only: give both engineers state-wide coverage and a check-in today (no assertion changed).
    const istToday = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    for (const [rep, st] of [[salesRepKA, 'Karnataka'], [salesRepTN, 'Tamil Nadu']]) {
      require('../services/sales-engineer-coverage').validateAndSave(rep.id, { states: [{ state: st, all_cities: true }], product_families: [], all_products: true });
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(rep.id, istToday, Date.now(), Date.now());
    }
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(serviceEng.id, istToday, Date.now(), Date.now());
    const accountsUser = addUser('Accounts Officer', 'accounts@technopac.test', 'accounts', 'Karnataka', 'state_wise');
    // P17 (D-A): payments recorded by management wait for a second person's check, so the Tamil Nadu
    // order's payment is recorded by Accounts (straight into the ledger), as in the real workflow.
    const accountsUserTN = addUser('Accounts Officer TN', 'accounts.tn@technopac.test', 'accounts', 'Tamil Nadu', 'state_wise');
    const subMarketer = addUser('Digital Marketer', 'marketer@technopac.test', 'sub_marketer', null, 'all_india');

    // ------------------------------------------------------------------------
    // Step 2: Seed CRM Entities Across Lifecycles
    // ------------------------------------------------------------------------
    const now = Date.now();
    const dayMs = 86400000;

    // 3 Dec 2026 (owner): State Heads add dealers only when the Super Admin grants it - granted here for the fixtures.
    db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ dealer_management: ['V', 'C', 'E', 'A'] }), stateHeadKA.id);
    // Dealer (Karnataka)
    const dealerRes = await request('POST', '/api/dealers', {
      name: 'Mysore Packaging Partners',
      type: 'dealer',
      state: 'Karnataka',
      city: 'Mysore',
      contact_person: 'Suresh Kumar',
      phone: '9845011111',
      email: 'suresh@mysorepack.test',
      commission_rate: 10,
    }, stateHeadKA);
    const dealerId = dealerRes.body.id;
    await request('POST', `/api/dealers/${dealerId}/approve`, {}, stateHeadKA);

    // Marketing Campaign (All-India)
    const campRes = await request('POST', '/api/marketing', {
      title: 'Packaging Automation Q3 Expo',
      channel: 'Trade Show',
      budget: 150000,
      state: 'Karnataka',
      start_date: new Date(now - 10 * dayMs).toISOString().slice(0, 10),
      end_date: new Date(now + 20 * dayMs).toISOString().slice(0, 10),
    }, subMarketer);
    const campId = campRes.body.id;
    await request('PATCH', `/api/marketing/${campId}/decision`, { status: 'approved', approved_budget: 120000, decision_notes: 'Approved for Q3' }, admin);
    await request('POST', `/api/marketing/${campId}/launch`, {}, admin);
    // 18 Dec 2026: since 13 Dec an executive logs spend only against a delegated budget; management logs it here (setup only).
    await request('POST', `/api/marketing/${campId}/spend`, { amount: 80000, notes: 'Stall advance & brochure prints' }, admin);

    // Leads (Karnataka & Tamil Nadu)
    // Lead 1: Karnataka, Won via Dealer, Product: Auto Pouch Packing Machine
    const l1Res = await request('POST', '/api/leads', {
      name: 'Kavery Food Products',
      phone: '9845022222',
      email: 'contact@kaveryfoods.test',
      state: 'Karnataka',
      city: 'Mysore',
      product: 'Auto Pouch Packing Machine',
      source: 'Dealer',
      source_detail: dealerId,
      dealer_id: dealerId,
      campaign_id: campId,
    }, salesRepKA); // 3 Dec 2026: the State Head no longer enters enquiries (read only)
    const leadKA1 = l1Res.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'assigned' WHERE id = ?").run(salesRepKA.id, leadKA1);

    // Lead 2: Karnataka, Quoted, Product: Continuous Band Sealer
    const l2Res = await request('POST', '/api/leads', {
      name: 'Bangalore Spices Ltd',
      phone: '9845033333',
      email: 'info@blr-spices.test',
      state: 'Karnataka',
      city: 'Bangalore',
      product: 'Continuous Band Sealer',
      // 18 Dec 2026: Google Ads enquiries now arrive only through the ad connector (15 Dec); a hand-typed one is a phone
      // call found through Google Ads, as the CRM's own message asks (setup only).
      source: 'Phone Call',
      source_detail: 'Google Ads',
    }, salesRepKA);
    const leadKA2 = l2Res.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'assigned' WHERE id = ?").run(salesRepKA.id, leadKA2);

    // Lead 3: Tamil Nadu, Won, Product: Vacuum Packaging Machine
    const l3Res = await request('POST', '/api/leads', {
      name: 'Chennai Seafood Exports',
      phone: '9444011111',
      email: 'orders@chennaiseafood.test',
      state: 'Tamil Nadu',
      city: 'Chennai',
      product: 'Vacuum Packaging Machine',
      source: 'Website',
    }, salesRepTN);
    const leadTN1 = l3Res.body.id;
    db.prepare("UPDATE leads SET owner_id = ?, status = 'assigned' WHERE id = ?").run(salesRepTN.id, leadTN1);

    // Quotations
    // Quote 1 for Lead KA 1: Won (₹5,00,000)
    const q1Res = await request('POST', '/api/quotations', {
      lead_id: leadKA1,
      item: 'Auto Pouch Packing Machine 100g',
      amount: 500000,
    }, salesRepKA);
    const quoteKA1 = q1Res.body.id;
    await request('POST', `/api/quotations/${quoteKA1}/submit-approval`, null, salesRepKA);
    await request('PATCH', `/api/quotations/${quoteKA1}/approval`, { status: 'approved' }, stateHeadKA);
    await request('POST', `/api/quotations/${quoteKA1}/send`, { channel: 'Email', delivery: 'manual' }, salesRepKA);
    await request('POST', `/api/quotations/${quoteKA1}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, salesRepKA);
    const win1 = await request('POST', `/api/quotations/${quoteKA1}/win`, {}, salesRepKA);
    const orderKA1 = win1.body.order_id;

    // Quote 2 for Lead KA 2: Sent (₹1,50,000)
    const q2Res = await request('POST', '/api/quotations', {
      lead_id: leadKA2,
      item: 'Continuous Band Sealer Heavy Duty',
      amount: 150000,
    }, salesRepKA);
    const quoteKA2 = q2Res.body.id;
    await request('POST', `/api/quotations/${quoteKA2}/submit-approval`, null, salesRepKA);
    await request('PATCH', `/api/quotations/${quoteKA2}/approval`, { status: 'approved' }, stateHeadKA);
    await request('POST', `/api/quotations/${quoteKA2}/send`, { channel: 'Email', delivery: 'manual' }, salesRepKA);

    // Quote 3 for Lead TN 1: Won (₹3,00,000)
    const q3Res = await request('POST', '/api/quotations', {
      lead_id: leadTN1,
      item: 'Double Chamber Vacuum Packaging Machine',
      amount: 300000,
    }, salesRepTN);
    const quoteTN1 = q3Res.body.id;
    await request('POST', `/api/quotations/${quoteTN1}/submit-approval`, null, salesRepTN);
    await request('PATCH', `/api/quotations/${quoteTN1}/approval`, { status: 'approved' }, stateHeadTN);
    await request('POST', `/api/quotations/${quoteTN1}/send`, { channel: 'Email', delivery: 'manual' }, salesRepTN);
    await request('POST', `/api/quotations/${quoteTN1}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, salesRepTN);
    const win2 = await request('POST', `/api/quotations/${quoteTN1}/win`, {}, salesRepTN);
    const orderTN1 = win2.body.order_id;

    // Payments:
    // Order KA 1: Partial payment ₹3,00,000 of ₹5,00,000 (balance ₹2,00,000)
    await request('POST', `/api/accounts/orders/${orderKA1}/payments`, {
      amount: 300000,
      type: 'advance',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-KA-001',
      notes: '60% Advance received',
    }, accountsUser);

    // Order TN 1: Fully paid ₹3,00,000 of ₹3,00,000
    await request('POST', `/api/accounts/orders/${orderTN1}/payments`, {
      amount: 300000,
      type: 'full',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-TN-001',
      notes: 'Full payment received',
    // P17 (D-A): recorded by Accounts instead of the State Head. Was: }, stateHeadTN);
    }, accountsUserTN);

    // Operations Status updates:
    db.prepare("UPDATE orders SET production_status = 'in_production', stage = 'Production & Dispatch' WHERE id = ?").run(orderKA1);
    db.prepare("UPDATE orders SET production_status = 'ready_for_dispatch', dispatch_status = 'dispatched', stage = 'Installation', installation_status = 'scheduled' WHERE id = ?").run(orderTN1);

    // Service Complaint (Karnataka)
    const scRes = await request('POST', '/api/service-complaints', {
      name: 'Kavery Food Products',
      phone: '9845022222',
      email: 'contact@kaveryfoods.test',
      state: 'Karnataka',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Sealing temperature fluctuation on pouch machine',
      priority: 'high',
      lead_id: leadKA1,
    }, stateHeadKA);
    const scId = scRes.body.id;
    // Engineers are assigned through /reassign with a reason (the old address never existed, so the ticket stayed unassigned).
    const scAssign = await request('PATCH', `/api/service-complaints/${scId}/reassign`, { owner_id: serviceEng.id, reason: 'Nearest engineer (test)' }, admin);
    test('Service ticket assigned to the KA engineer (200)', scAssign.status === 200, 200, `${scAssign.status} ${JSON.stringify(scAssign.body).slice(0, 160)}`);

    // AMC Contract (Karnataka)
    const amcRes = await request('POST', '/api/amc', {
      accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', // D8, 21 Dec 2026
      order_id: orderKA1,
      start_date: new Date(now - 30 * dayMs).toISOString().slice(0, 10),
      duration_months: 12,
      visits_per_year: 4,
    }, admin);
    const amcId = amcRes.body.id;

    // ------------------------------------------------------------------------
    // Step 3: Access Control & Security Tests
    // ------------------------------------------------------------------------
    const unauth = await request('GET', '/api/reports/executive');
    test('Auth: Unauthenticated request to /executive rejected (401)', unauth.status === 401, 401, unauth.status);

    const nonMgmt = await request('GET', '/api/reports/executive', null, salesRepKA);
    test('Auth: Sales Engineer forbidden from /executive (403)', nonMgmt.status === 403, 403, nonMgmt.status);

    // Scoping check: State Head Karnataka sees only Karnataka data
    const execKA = await request('GET', '/api/reports/executive', null, stateHeadKA);
    test('Scoping: Karnataka State Head sees only Karnataka leads (2)', execKA.body.funnel.total === 2, 2, execKA.body.funnel.total);
    test('Scoping: Karnataka State Head sees won order revenue of ₹5,00,000', execKA.body.orders.total_order_value === 500000, 500000, execKA.body.orders.total_order_value);

    // Scoping query param protection: passing ?state=Tamil Nadu should NOT leak TN data to KA head
    const execCrossState = await request('GET', '/api/reports/executive?state=Tamil Nadu', null, stateHeadKA);
    test('Security: Cross-state filter ?state=Tamil Nadu returns 0 leads for KA Head', execCrossState.body.funnel.total === 0, 0, execCrossState.body.funnel.total);

    // Super Admin sees All-India totals (3 leads, ₹8,00,000 revenue)
    const execAdmin = await request('GET', '/api/reports/executive', null, admin);
    test('Executive: Super Admin sees company-wide total leads (3)', execAdmin.body.funnel.total === 3, 3, execAdmin.body.funnel.total);
    test('Executive: Super Admin sees total order revenue ₹8,00,000', execAdmin.body.orders.total_order_value === 800000, 800000, execAdmin.body.orders.total_order_value);
    test('Executive: Total collections is ₹6,00,000', execAdmin.body.orders.payments_collected === 600000, 600000, execAdmin.body.orders.payments_collected);
    // D2 (16 Oct 2026, provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments (services/order-balance.js).
    // Previous expectation (pre-GST): 200000 = (5,00,000 - 3,00,000) + (3,00,000 - 3,00,000).
    // Now: KA 5,90,000 (5,00,000 + 18% GST) - 3,00,000 = 2,90,000; TN 3,54,000 - 3,00,000 = 54,000.
    test('Executive: Total outstanding balance is ₹3,44,000 (incl. GST)', execAdmin.body.orders.total_outstanding === 344000, 344000, execAdmin.body.orders.total_outstanding);
    // P13c (decided by project management, review owner Accounts): payable and balance include GST (services/order-balance.js); fully paid means balance incl. GST <= 1 rupee.
    // Previous expectation (pre-GST status): 1 (TN order 3,00,000 paid 3,00,000). TN now owes 54,000 GST, so 0.
    test('Executive: Fully paid count is 0 (balance incl. GST)', execAdmin.body.orders.fully_paid_count === 0, 0, execAdmin.body.orders.fully_paid_count);
    // Previous expectation (pre-GST status): 1. Now KA (owes 2,90,000) and TN (owes 54,000) are both partially paid.
    test('Executive: Partially paid count is 2 (balance incl. GST)', execAdmin.body.orders.partially_paid_count === 2, 2, execAdmin.body.orders.partially_paid_count);

    // ------------------------------------------------------------------------
    // Step 4: Operations, Service, AMC, Marketing, Dealer Metrics in Executive
    // ------------------------------------------------------------------------
    test('Executive Operations: In production count is >= 1', execAdmin.body.operations.production.in_production >= 1, true, execAdmin.body.operations.production.in_production);
    test('Executive Operations: Dispatched count is >= 1', execAdmin.body.operations.production.dispatched >= 1, true, execAdmin.body.operations.production.dispatched);
    test('Executive Operations: Scheduled installation count is >= 1', execAdmin.body.operations.installation.scheduled >= 1, true, execAdmin.body.operations.installation.scheduled);
    test('Executive Service: Total complaints count is 1', execAdmin.body.service.total_complaints === 1, 1, execAdmin.body.service.total_complaints);
    test('Executive Service: SLA compliance rate is 100%', execAdmin.body.service.sla_compliance_rate_pct === 100, 100, execAdmin.body.service.sla_compliance_rate_pct);
    test('Executive AMC: Active contracts count is 1', execAdmin.body.amc.active === 1, 1, execAdmin.body.amc.active);
    test('Executive Marketing: Active campaigns count is 1', execAdmin.body.marketing.active_campaigns === 1, 1, execAdmin.body.marketing.active_campaigns);
    test('Executive Marketing: Actual spend is ₹80,000', execAdmin.body.marketing.total_spend === 80000, 80000, execAdmin.body.marketing.total_spend);
    test('Executive Marketing: Attributed won revenue is ₹5,00,000', execAdmin.body.marketing.attributed_won_revenue === 500000, 500000, execAdmin.body.marketing.attributed_won_revenue);
    test('Executive Marketing: Blended ROAS is 6.25x', execAdmin.body.marketing.blended_roas === 6.25, 6.25, execAdmin.body.marketing.blended_roas);
    test('Executive Dealers: Active partners count is 1', execAdmin.body.dealers.active_partners === 1, 1, execAdmin.body.dealers.active_partners);
    test('Executive Dealers: Attributed won revenue is ₹5,00,000', execAdmin.body.dealers.won_revenue === 500000, 500000, execAdmin.body.dealers.won_revenue);
    test('Executive Dealers: Commission earned is ₹50,000 (10%)', execAdmin.body.dealers.commission_earned === 50000, 50000, execAdmin.body.dealers.commission_earned);

    // ------------------------------------------------------------------------
    // Step 5: Dedicated Sales Reports
    // ------------------------------------------------------------------------
    const salesRes = await request('GET', '/api/reports/sales', null, admin);
    test('Sales Report: Status 200', salesRes.status === 200, 200, salesRes.status);
    test('Sales Report: Total orders is 2', salesRes.body.total_orders === 2, 2, salesRes.body.total_orders);
    test('Sales Report: Total revenue is ₹8,00,000', salesRes.body.total_revenue === 800000, 800000, salesRes.body.total_revenue);
    test('Sales Report: Paid revenue is ₹6,00,000', salesRes.body.paid_revenue === 600000, 600000, salesRes.body.paid_revenue);
    test('Sales Report: Pending revenue is ₹2,00,000', salesRes.body.pending_revenue === 200000, 200000, salesRes.body.pending_revenue);
    test('Sales Report: Win rate is 66.7%', salesRes.body.win_rate === 66.7, 66.7, salesRes.body.win_rate);
    test('Sales Report: Has branch breakdown array', Array.isArray(salesRes.body.by_branch) && salesRes.body.by_branch.length >= 1, true, salesRes.body.by_branch.length);

    const pipelineRes = await request('GET', '/api/reports/pipeline', null, admin);
    test('Pipeline Funnel: Returns 6 standard stages', Array.isArray(pipelineRes.body) && pipelineRes.body.length === 6, 6, pipelineRes.body.length);

    const sourcesRes = await request('GET', '/api/reports/lead-sources', null, admin);
    test('Lead Sources: Returns sources breakdown', Array.isArray(sourcesRes.body) && sourcesRes.body.length >= 2, true, sourcesRes.body.length);

    const statePerfRes = await request('GET', '/api/reports/state-performance', null, admin);
    test('State Performance: Lists Karnataka and Tamil Nadu', Array.isArray(statePerfRes.body) && statePerfRes.body.some(s => s.state === 'Karnataka'), true, true);

    const branchPerfRes = await request('GET', '/api/reports/branch-performance', null, admin);
    test('Branch Performance: Returns branch aggregation', Array.isArray(branchPerfRes.body) && branchPerfRes.body.length >= 1, true, branchPerfRes.body.length);

    const prodPerfRes = await request('GET', '/api/reports/product-performance', null, admin);
    test('Product Performance: Returns product rows', Array.isArray(prodPerfRes.body) && prodPerfRes.body.length >= 2, true, prodPerfRes.body.length);

    const empPerfRes = await request('GET', '/api/reports/employee-performance', null, admin);
    test('Employee Performance: Lists staff members with metrics', Array.isArray(empPerfRes.body) && empPerfRes.body.length >= 2, true, empPerfRes.body.length);

    const forecastRes = await request('GET', '/api/reports/forecast-pipeline', null, admin);
    test('Forecast Pipeline: Status 200', forecastRes.status === 200, 200, forecastRes.status);
    test('Forecast Pipeline: Open deals count is 1', forecastRes.body.open_deals === 1, 1, forecastRes.body.open_deals);
    test('Forecast Pipeline: Raw pipeline value is ₹1,50,000', forecastRes.body.raw_pipeline_value === 150000, 150000, forecastRes.body.raw_pipeline_value);
    test('Forecast Pipeline: Weighted forecast calculated', forecastRes.body.weighted_forecast > 0, true, forecastRes.body.weighted_forecast);

    // ------------------------------------------------------------------------
    // Step 6: Dedicated Accounts Report
    // ------------------------------------------------------------------------
    const accRes = await request('GET', '/api/reports/accounts', null, accountsUser);
    test('Accounts Report: Status 200 for Accounts tier', accRes.status === 200, 200, accRes.status);
    test('Accounts Report: Total order value is ₹5,00,000 for KA accounts', accRes.body.total_order_value === 500000, 500000, accRes.body.total_order_value);
    test('Accounts Report: Total collected is ₹3,00,000', accRes.body.total_collected === 300000, 300000, accRes.body.total_collected);
    // D2 (16 Oct 2026, provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments (services/order-balance.js).
    // Previous expectation (pre-GST): 200000 = 5,00,000 - 3,00,000. Now 5,90,000 - 3,00,000.
    test('Accounts Report: Balance pending is ₹2,90,000 (incl. GST)', accRes.body.balance_pending === 290000, 290000, accRes.body.balance_pending);
    test('Accounts Report: Payment methods breakdown includes bank_transfer', accRes.body.payment_methods.bank_transfer === 300000, 300000, accRes.body.payment_methods.bank_transfer);
    test('Accounts Report: Has recent payments ledger array', Array.isArray(accRes.body.recent_payments) && accRes.body.recent_payments.length >= 1, true, accRes.body.recent_payments.length);

    // ------------------------------------------------------------------------
    // Step 7: Dedicated Service Report
    // ------------------------------------------------------------------------
    const srvRes = await request('GET', '/api/reports/service', null, serviceEng);
    test('Service Report: Accessible to Service Engineer (200)', srvRes.status === 200, 200, srvRes.status);
    test('Service Report: Total complaints is 1', srvRes.body.total_complaints === 1, 1, srvRes.body.total_complaints);
    test('Service Report: Open complaints is 1', srvRes.body.open === 1, 1, srvRes.body.open);
    test('Service Report: SLA breaches is 0', srvRes.body.sla_breaches === 0, 0, srvRes.body.sla_breaches);
    test('Service Report: SLA compliance rate is 100%', srvRes.body.sla_compliance_rate === 100, 100, srvRes.body.sla_compliance_rate);
    test('Service Report: Engineer workload lists assigned ticket for KA engineer', srvRes.body.engineer_workload.some(e => e.assigned === 1), true, true);
    test('Service Report: By Priority breakdown has high', srvRes.body.by_priority.high === 1, 1, srvRes.body.by_priority.high);
    test('Service Report: By Product breakdown includes Auto Pouch Packing Machine', srvRes.body.by_product.some(p => p.product === 'Auto Pouch Packing Machine'), true, true);

    // ------------------------------------------------------------------------
    // Step 8: Dedicated AMC Report
    // ------------------------------------------------------------------------
    const amcRepRes = await request('GET', '/api/reports/amc', null, admin);
    test('AMC Report: Status 200', amcRepRes.status === 200, 200, amcRepRes.status);
    test('AMC Report: Total contracts is 1', amcRepRes.body.total_contracts === 1, 1, amcRepRes.body.total_contracts);
    test('AMC Report: Active contracts is 1', amcRepRes.body.active === 1, 1, amcRepRes.body.active);
    test('AMC Report: Total contract value is ₹5,00,000', amcRepRes.body.total_contract_value === 500000, 500000, amcRepRes.body.total_contract_value);
    test('AMC Report: Visits scheduled count is >= 1', amcRepRes.body.total_visits_scheduled >= 1, true, amcRepRes.body.total_visits_scheduled);

    // ------------------------------------------------------------------------
    // Step 9: Dedicated Marketing Report
    // ------------------------------------------------------------------------
    const mktRes = await request('GET', '/api/reports/marketing', null, subMarketer);
    test('Marketing Report: Accessible to Sub Marketer (200)', mktRes.status === 200, 200, mktRes.status);
    test('Marketing Report: Total campaigns is 1', mktRes.body.total_campaigns === 1, 1, mktRes.body.total_campaigns);
    test('Marketing Report: Total actual spend is ₹80,000', mktRes.body.total_actual_spend === 80000, 80000, mktRes.body.total_actual_spend);
    test('Marketing Report: Attributed leads is 1', mktRes.body.total_attributed_leads === 1, 1, mktRes.body.total_attributed_leads);
    test('Marketing Report: Attributed won revenue is ₹5,00,000', mktRes.body.total_won_revenue === 500000, 500000, mktRes.body.total_won_revenue);
    test('Marketing Report: Blended ROAS is 6.25x', mktRes.body.blended_roas === 6.25, 6.25, mktRes.body.blended_roas);
    test('Marketing Report: Has Channel comparison table', Array.isArray(mktRes.body.by_channel) && mktRes.body.by_channel.length >= 1, true, mktRes.body.by_channel.length);
    test('Marketing Report: Has individual campaigns array', Array.isArray(mktRes.body.campaigns) && mktRes.body.campaigns.length === 1, 1, mktRes.body.campaigns.length);

    // ------------------------------------------------------------------------
    // Step 10: Dedicated Dealer Report
    // ------------------------------------------------------------------------
    const dlrRes = await request('GET', '/api/reports/dealers', null, stateHeadKA);
    test('Dealer Report: Status 200', dlrRes.status === 200, 200, dlrRes.status);
    test('Dealer Report: Total partners is 1', dlrRes.body.total_partners === 1, 1, dlrRes.body.total_partners);
    test('Dealer Report: Active partners is 1', dlrRes.body.active_partners === 1, 1, dlrRes.body.active_partners);
    test('Dealer Report: Attributed leads is 1', dlrRes.body.total_leads === 1, 1, dlrRes.body.total_leads);
    test('Dealer Report: Won revenue is ₹5,00,000', dlrRes.body.total_revenue === 500000, 500000, dlrRes.body.total_revenue);
    test('Dealer Report: Paid is ₹3,00,000', dlrRes.body.total_paid === 300000, 300000, dlrRes.body.total_paid);
    // D2 (16 Oct 2026, provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments (services/order-balance.js).
    // Previous expectation (pre-GST): 200000 = 5,00,000 - 3,00,000. Now 5,90,000 - 3,00,000.
    test('Dealer Report: Balance is ₹2,90,000 (incl. GST)', dlrRes.body.total_balance === 290000, 290000, dlrRes.body.total_balance);
    test('Dealer Report: Commission earned is ₹50,000', dlrRes.body.total_commission_earned === 50000, 50000, dlrRes.body.total_commission_earned);
    test('Dealer Report: Has partners comparison array', Array.isArray(dlrRes.body.partners) && dlrRes.body.partners.length === 1, 1, dlrRes.body.partners.length);

    // ------------------------------------------------------------------------
    // Step 11: Multi-Dimensional Filtering
    // ------------------------------------------------------------------------
    const filteredProd = await request('GET', '/api/reports/executive?product=Auto Pouch Packing Machine', null, admin);
    test('Filtering: Executive filtered by product returns 1 lead', filteredProd.body.funnel.total === 1, 1, filteredProd.body.funnel.total);

    const filteredDate = await request('GET', `/api/reports/executive?from=${new Date(now - dayMs).toISOString().slice(0, 10)}`, null, admin);
    test('Filtering: Executive filtered by date range returns leads', filteredDate.body.funnel.total >= 1, true, filteredDate.body.funnel.total);

    // ------------------------------------------------------------------------
    // Step 12: CSV Exports Verification
    // ------------------------------------------------------------------------
    const expLeads = await request('GET', '/api/export/leads.csv', null, admin);
    test('Export: leads.csv returns text/csv (200)', expLeads.status === 200 && expLeads.headers['content-type']?.includes('text/csv'), true, expLeads.status);
    test('Export: leads.csv contains customer name', expLeads.raw.includes('Kavery Food Products'), true, true);

    const expOrders = await request('GET', '/api/export/orders.csv', null, admin);
    test('Export: orders.csv returns text/csv (200)', expOrders.status === 200 && expOrders.headers['content-type']?.includes('text/csv'), true, expOrders.status);

    const expQuotations = await request('GET', '/api/export/quotations.csv', null, admin);
    test('Export: quotations.csv returns text/csv (200)', expQuotations.status === 200 && expQuotations.headers['content-type']?.includes('text/csv'), true, expQuotations.status);

    const expAmc = await request('GET', '/api/export/amc.csv', null, admin);
    test('Export: amc.csv returns text/csv (200)', expAmc.status === 200 && expAmc.headers['content-type']?.includes('text/csv'), true, expAmc.status);

    const expDealers = await request('GET', '/api/export/dealers.csv', null, admin);
    test('Export: dealers.csv returns text/csv (200)', expDealers.status === 200 && expDealers.headers['content-type']?.includes('text/csv'), true, expDealers.status);

    const expPayments = await request('GET', '/api/export/payments.csv', null, accountsUser);
    test('Export: payments.csv accessible to accounts user (200)', expPayments.status === 200, 200, expPayments.status);
    test('Export: payments.csv contains reference number', expPayments.raw.includes('NEFT-KA-001'), true, true);

    const expComplaints = await request('GET', '/api/export/service-complaints.csv', null, stateHeadKA);
    // 5 Dec 2026 (owner decision 1): downloads need the Export right on the module - the State Head views service tickets
    // but has no Service Tickets Export by default (the old role list that let every manager download is gone).
    test('Export: service-complaints.csv refused for the State Head without Service Tickets Export (403)', expComplaints.status === 403, 403, expComplaints.status);
    test('Export: the refusal names the Export right', /Export right/.test(expComplaints.raw), true, true);

    const expCampaigns = await request('GET', '/api/export/campaigns.csv', null, admin);
    test('Export: campaigns.csv returns text/csv (200)', expCampaigns.status === 200, 200, expCampaigns.status);
    test('Export: campaigns.csv contains campaign title', expCampaigns.raw.includes('Packaging Automation Q3 Expo'), true, true);

    const expExec = await request('GET', '/api/export/executive-summary.csv', null, admin);
    test('Export: executive-summary.csv returns text/csv (200)', expExec.status === 200, 200, expExec.status);
    test('Export: executive-summary.csv contains Total Leads metric', expExec.raw.includes('Total Leads'), true, true);

    // Export security: plain staff without tier cannot export
    const staffExport = await request('GET', '/api/export/payments.csv', null, salesRepKA);
    test('Export Security: Non-management staff forbidden (403)', staffExport.status === 403, 403, staffExport.status);

    // Hot backup security: Only super_admin can trigger backups
    const nonAdminBackup = await request('POST', '/api/export/backup', {}, stateHeadKA);
    test('Backup Security: State Head cannot trigger hot backup (403)', nonAdminBackup.status === 403, 403, nonAdminBackup.status);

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

  const mdReport = `# Reports & Management Dashboards Lifecycle Verification Report

**Run ID**: \`${runId}\`  
**Database**: \`${dbPath}\`  
**Total Tests**: ${totalCount}  
**Passed**: ${passedCount}  
**Failed**: ${failedCount}  
**Pass Rate**: ${totalCount ? Math.round((passedCount / totalCount) * 100) : 0}%

## Test Results

| # | Test Name | Expected | Actual | Result |
|---|---|---|---|---|
${results.map((r, i) => `| ${i + 1} | ${r.name} | \`${r.expected}\` | \`${r.actual}\` | ${r.passed ? '**PASS**' : '**FAIL**'} |`).join('\n')}
`;

  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, mdReport, 'utf8');
  console.log(`Verification report written to ${reportPath}`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal error in test suite:', err);
  process.exit(1);
});
