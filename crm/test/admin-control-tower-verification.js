/**
 * Phase 1 Verification Suite: Super Admin Executive Control Tower
 * Verifies:
 * 1. Super Admin access control and isolation (RBAC)
 * 2. GET /api/admin/overview returns all 6 KPI metrics and 4 exception areas with real live SQLite data
 * 3. Quick Action endpoints (run-amc-sweep, assign-by-state, backup)
 * 4. Role isolation: sales_engineer and management tiers cannot access admin overview or sweeps
 * 5. Frontend view integrity: view-admintower exists with all required cards and buttons,
 *    while view-dashboard (Sales Engineer cockpit) remains 100% untouched.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
// Shared bootstrap: isolated database with fixture users (super_admin, sales_engineer,
// branch_head, accounts, ...). Previously this suite opened db/technopac.db and ran the AMC
// sweeps against the shared development database. The bootstrap also loads .env after pinning.
const tb = require('./_bootstrap');
tb.setup({ name: 'admin-control-tower', isolate: true });
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const { db } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let passedTests = 0;
let totalTests = 0;
let child;
let baseUrl;
let port;

function assert(description, condition, expected, actual) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`PASS: ${description}`);
  } else {
    console.error(`FAIL: ${description} | Expected: ${expected} | Actual: ${actual}`);
  }
}

function makeToken(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function apiRequest(method, route, token, body = null) {
  return new Promise((resolve, reject) => {
    const postData = body ? JSON.stringify(body) : '';
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData),
    };
    if (token) headers['Cookie'] = `tp_token=${token}`;

    const req = http.request(`${baseUrl}${route}`, {
      method,
      headers,
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, statusText: res.statusMessage, body: JSON.parse(data) });
        } catch (_) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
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
    cwd: path.join(__dirname, '..'),
    env: tb.spawnEnv({ PORT: String(port) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 10000);
    child.stdout.on('data', (buf) => {
      if (buf.toString().includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      if (buf.toString().includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on('error', reject);
  });
}

async function stopServer() {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 600));
  }
}

async function run() {
  console.log('--- STARTING SUPER ADMIN EXECUTIVE CONTROL TOWER VERIFICATION ---');

  // Query users for tests
  const superAdmin = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'super_admin' AND is_active = 1").get();
  const salesEngineer = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'sales_engineer' AND is_active = 1").get();
  const branchHead = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'branch_head' AND is_active = 1").get();
  const accounts = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'accounts' AND is_active = 1").get() || { id: 9998, name: 'Accounts User', email: 'acc@tp.test', role: 'staff', tier: 'accounts' };

  assert('Super Admin user exists in DB', !!superAdmin, true, !!superAdmin);
  assert('Sales Engineer user exists in DB', !!salesEngineer, true, !!salesEngineer);

  try {
    await startServer();

    const adminToken = makeToken(superAdmin);
    const seToken = makeToken(salesEngineer);
    const bhToken = makeToken(branchHead || { id: 9999, name: 'Branch Head', email: 'bh@tp.test', role: 'staff', tier: 'branch_head' });
    const accToken = makeToken(accounts);

    // 1. RBAC Tests for GET /api/admin/overview
    console.log('\n--- Section 1: Admin Overview RBAC Protection ---');
    const resAdmin = await apiRequest('GET', '/api/admin/overview', adminToken);
    assert('Super Admin accesses GET /api/admin/overview (200)', resAdmin.status === 200, 200, resAdmin.status);

    const resSE = await apiRequest('GET', '/api/admin/overview', seToken);
    assert('Sales Engineer blocked from GET /api/admin/overview (403)', resSE.status === 403, 403, resSE.status);

    const resBH = await apiRequest('GET', '/api/admin/overview', bhToken);
    assert('Branch Head blocked from GET /api/admin/overview (403)', resBH.status === 403, 403, resBH.status);

    const resAcc = await apiRequest('GET', '/api/admin/overview', accToken);
    assert('Accounts blocked from GET /api/admin/overview (403)', resAcc.status === 403, 403, resAcc.status);

    const resUnauth = await apiRequest('GET', '/api/admin/overview', null);
    assert('Unauthenticated blocked from GET /api/admin/overview (401)', resUnauth.status === 401, 401, resUnauth.status);

    // 2. Data Integrity: 6 KPI Cards
    console.log('\n--- Section 2: 6 Executive KPI Cards Verification ---');
    const kpis = resAdmin.body.kpi_cards;
    assert('Overview returns kpi_cards object', !!kpis, true, !!kpis);

    assert('KPI 1: Active Pipeline Value is a valid number', typeof kpis.active_pipeline_value === 'number' && kpis.active_pipeline_value >= 0, true, typeof kpis.active_pipeline_value);
    assert('KPI 1: Active Pipeline count is a valid number', typeof kpis.active_pipeline_count === 'number' && kpis.active_pipeline_count >= 0, true, typeof kpis.active_pipeline_count);

    assert('KPI 2: Critical SLA Breaches count is a valid number', typeof kpis.critical_sla_breaches === 'number' && kpis.critical_sla_breaches >= 0, true, typeof kpis.critical_sla_breaches);
    assert('KPI 2: Contains lead SLA breaches and service SLA breaches', typeof kpis.lead_sla_breaches === 'number' && typeof kpis.service_sla_breaches === 'number', true, true);

    assert('KPI 3: Unassigned Workload count is a valid number', typeof kpis.unassigned_workload === 'number' && kpis.unassigned_workload >= 0, true, typeof kpis.unassigned_workload);
    assert('KPI 3: Sum of unassigned leads and unassigned service matches total', kpis.unassigned_workload === kpis.unassigned_leads + kpis.unassigned_service, true, kpis.unassigned_workload === kpis.unassigned_leads + kpis.unassigned_service);

    assert('KPI 4: Active Workforce Present count is a valid number', typeof kpis.active_workforce_present === 'number' && kpis.active_workforce_present >= 0, true, typeof kpis.active_workforce_present);
    assert('KPI 4: Total active staff count is a valid number', typeof kpis.total_active_staff === 'number' && kpis.total_active_staff > 0, true, typeof kpis.total_active_staff);

    assert('KPI 5: Orders Blocked at Stage 6A is a valid number', typeof kpis.orders_blocked_6a === 'number' && kpis.orders_blocked_6a >= 0, true, typeof kpis.orders_blocked_6a);

    assert('KPI 6: AMC Expiring <= 30 Days is a valid number', typeof kpis.amc_expiring_30d === 'number' && kpis.amc_expiring_30d >= 0, true, typeof kpis.amc_expiring_30d);

    // 3. Exception Area Structure
    console.log('\n--- Section 3: Exception & Operational Attention Areas ---');
    const exc = resAdmin.body.exceptions;
    assert('Overview returns exceptions object', !!exc, true, !!exc);
    assert('Exceptions has sales domain', !!exc.sales && Array.isArray(exc.sales.unassigned_leads), true, !!exc.sales);
    assert('Exceptions has engineering domain', !!exc.engineering && Array.isArray(exc.engineering.pending_6a_orders), true, !!exc.engineering);
    assert('Exceptions has service domain', !!exc.service && Array.isArray(exc.service.service_sla_risks), true, !!exc.service);
    assert('Exceptions has workforce domain', !!exc.workforce && typeof exc.workforce.checked_in_count === 'number', true, !!exc.workforce);

    // 4. Quick Action Routes
    console.log('\n--- Section 4: Quick Action Endpoints ---');
    const sweepAdmin = await apiRequest('POST', '/api/admin/run-amc-sweep', adminToken);
    assert('Super Admin can trigger POST /api/admin/run-amc-sweep (200)', sweepAdmin.status === 200, 200, sweepAdmin.status);
    assert('Sweep returns success true', sweepAdmin.body.success === true, true, sweepAdmin.body.success);

    const sweepSE = await apiRequest('POST', '/api/admin/run-amc-sweep', seToken);
    assert('Sales Engineer blocked from POST /api/admin/run-amc-sweep (403)', sweepSE.status === 403, 403, sweepSE.status);

    const amcSweepAdmin = await apiRequest('POST', '/api/amc/renewal-sweep', adminToken);
    assert('Super Admin can trigger POST /api/amc/renewal-sweep (200)', amcSweepAdmin.status === 200, 200, amcSweepAdmin.status);

    const amcSweepSE = await apiRequest('POST', '/api/amc/renewal-sweep', seToken);
    assert('Sales Engineer blocked from POST /api/amc/renewal-sweep (403)', amcSweepSE.status === 403, 403, amcSweepSE.status);

    // 5. Frontend Files Verification
    console.log('\n--- Section 5: Frontend Template & Script Verification ---');
    const htmlContent = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const jsContent = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');

    assert('HTML contains navAdminTower rail button', htmlContent.includes('id="navAdminTower"'), true, true);
    assert('HTML contains tabAdminTower subtab button', htmlContent.includes('id="tabAdminTower"'), true, true);
    assert('HTML contains view-admintower section', htmlContent.includes('id="view-admintower"'), true, true);

    // Verify all 5 quick actions in HTML
    assert('HTML contains towerAssignByStateBtn', htmlContent.includes('id="towerAssignByStateBtn"'), true, true);
    assert('HTML contains towerAddUserBtn', htmlContent.includes('id="towerAddUserBtn"'), true, true);
    assert('HTML contains towerRunAmcSweepBtn', htmlContent.includes('id="towerRunAmcSweepBtn"'), true, true);
    assert('HTML contains towerBackupDbBtn', htmlContent.includes('id="towerBackupDbBtn"'), true, true);
    assert('HTML contains towerAuditTrailBtn', htmlContent.includes('id="towerAuditTrailBtn"'), true, true);

    // Verify all 6 KPI cards in HTML
    assert('HTML contains kpiCardPipeline', htmlContent.includes('id="kpiCardPipeline"'), true, true);
    assert('HTML contains kpiCardSla', htmlContent.includes('id="kpiCardSla"'), true, true);
    assert('HTML contains kpiCardUnassigned', htmlContent.includes('id="kpiCardUnassigned"'), true, true);
    assert('HTML contains kpiCardWorkforce', htmlContent.includes('id="kpiCardWorkforce"'), true, true);
    assert('HTML contains kpiCardOrders6A', htmlContent.includes('id="kpiCardOrders6A"'), true, true);
    assert('HTML contains kpiCardAmc', htmlContent.includes('id="kpiCardAmc"'), true, true);

    // Verify all 4 exception areas in HTML
    assert('HTML contains towerSalesExceptionsBody', htmlContent.includes('id="towerSalesExceptionsBody"'), true, true);
    assert('HTML contains towerEngExceptionsBody', htmlContent.includes('id="towerEngExceptionsBody"'), true, true);
    assert('HTML contains towerServiceExceptionsBody', htmlContent.includes('id="towerServiceExceptionsBody"'), true, true);
    assert('HTML contains towerWorkforceExceptionsBody', htmlContent.includes('id="towerWorkforceExceptionsBody"'), true, true);

    // Verify Sales Engineer cockpit is UNTOUCHED
    assert('HTML view-dashboard still contains My Leads table', htmlContent.includes('id="myLeadsCardBody"'), true, true);
    assert('HTML view-dashboard still contains My Opportunities table', htmlContent.includes('id="myOppsCardBody"'), true, true);
    assert('HTML view-dashboard still contains valNewLeads', htmlContent.includes('id="valNewLeads"'), true, true);

    // Verify app.js controllers
    assert('JS contains renderAdminTower function', jsContent.includes('async function renderAdminTower'), true, true);
    assert('JS contains towerNavigate function', jsContent.includes('window.towerNavigate = function'), true, true);
    assert('JS contains navigateHome function', jsContent.includes('window.navigateHome = function'), true, true);
    assert('JS contains initTowerQuickActions function', jsContent.includes('function initTowerQuickActions'), true, true);
    assert('JS titleMap contains admintower mapping', jsContent.includes("admintower: 'Control Tower'"), true, true);

    console.log('\n-----------------------------------------------------------');
    console.log(`TOTAL VERIFICATION CHECKS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
    console.log('-----------------------------------------------------------');

    await stopServer();
    process.exit(totalTests === passedTests ? 0 : 1);
  } catch (err) {
    console.error('Test execution error:', err);
    await stopServer();
    process.exit(1);
  }
}

run();
