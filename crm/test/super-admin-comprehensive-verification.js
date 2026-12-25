/**
 * test/super-admin-comprehensive-verification.js
 *
 * Full-spectrum verification suite for the Super Admin enterprise improvements:
 * - Phase 1: Cross-Branch Scorecard / Operations Matrix (real DB metrics, totals integrity, RBAC)
 * - Phase 1B: Operational Exceptions Center & Drawer/Modal (categories, search, actions)
 * - Phase 1C & 4: System Health, Autonomous Sweeps Telemetry & Zero-Secrets Diagnostics
 * - Phase 2: Territory Branch Governance (enriched branch head, staff counts, code/city schema)
 * - Phase 2B: User Management & Enterprise Filtering (tier, branch, active status, search)
 * - Phase 3: Executive Approvals Center (commercial quotes, Stage 6A technical gates, spare dispatches)
 * - Strict Non-Frontline Governance Boundaries & Zero Lower-Role Regressions
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
// Shared bootstrap: isolated database with fixture users. Previously this suite opened
// db/technopac.db and its spawned server ran against the shared development database. The
// bootstrap also loads .env after pinning the test values.
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-comprehensive', isolate: true });
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const { db } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let passedTests = 0;
let totalTests = 0;
let child;
let baseUrl;
let port;

function assert(description, condition, expected = true, actual = condition) {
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
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 90000);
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
  console.log('=== STARTING SUPER ADMIN ENTERPRISE SUITE VERIFICATION ===\n');

  const superAdmin = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'super_admin' AND is_active = 1").get();
  const salesEngineer = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'sales_engineer' AND is_active = 1").get();
  const branchHead = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'branch_head' AND is_active = 1").get() || { id: 9991, name: 'Branch Head', email: 'bh@tp.test', role: 'staff', tier: 'branch_head' };
  const accounts = db.prepare("SELECT id, name, email, role, tier, access_scope FROM users WHERE tier = 'accounts' AND is_active = 1").get() || { id: 9992, name: 'Accounts User', email: 'acc@tp.test', role: 'staff', tier: 'accounts' };

  assert('Super Admin test user exists', !!superAdmin, true, !!superAdmin);
  assert('Sales Engineer test user exists', !!salesEngineer, true, !!salesEngineer);

  try {
    await startServer();

    const adminToken = makeToken(superAdmin);
    const seToken = makeToken(salesEngineer);
    const bhToken = makeToken(branchHead);
    const accToken = makeToken(accounts);

    // =========================================================================
    // SECTION 1: Phase 1 — Branch Operations Matrix & Scorecard
    // =========================================================================
    console.log('\n--- Section 1: Branch Operations Scorecard (Phase 1) ---');
    const resScorecard = await apiRequest('GET', '/api/admin/branch-scorecard', adminToken);
    assert('Super Admin GET /api/admin/branch-scorecard (200)', resScorecard.status === 200, 200, resScorecard.status);

    const seScorecard = await apiRequest('GET', '/api/admin/branch-scorecard', seToken);
    assert('Sales Engineer blocked from /api/admin/branch-scorecard (403)', seScorecard.status === 403, 403, seScorecard.status);

    const bhScorecard = await apiRequest('GET', '/api/admin/branch-scorecard', bhToken);
    assert('Branch Head blocked from /api/admin/branch-scorecard (403)', bhScorecard.status === 403, 403, bhScorecard.status);

    const scData = resScorecard.body;
    assert('Scorecard returns scorecard array', Array.isArray(scData.scorecard), true, Array.isArray(scData.scorecard));
    assert('Scorecard returns totals object', !!scData.totals && typeof scData.totals === 'object', true, !!scData.totals);
    assert('Scorecard contains at least 5 branches', scData.scorecard.length >= 5, true, scData.scorecard.length);

    const firstBranch = scData.scorecard[0];
    assert('Branch scorecard has branch_name', typeof firstBranch.branch_name === 'string' && firstBranch.branch_name.length > 0, true, firstBranch.branch_name);
    assert('Branch scorecard has code', typeof firstBranch.code === 'string', true, firstBranch.code);
    assert('Branch scorecard has active_employees count', typeof firstBranch.active_employees === 'number', true, typeof firstBranch.active_employees);
    assert('Branch scorecard has new_leads count', typeof firstBranch.new_leads === 'number', true, typeof firstBranch.new_leads);
    assert('Branch scorecard has open_pipeline_value', typeof firstBranch.open_pipeline_value === 'number', true, typeof firstBranch.open_pipeline_value);
    assert('Branch scorecard has orders_count', typeof firstBranch.orders_count === 'number', true, typeof firstBranch.orders_count);
    assert('Branch scorecard has open_complaints', typeof firstBranch.open_complaints === 'number', true, typeof firstBranch.open_complaints);
    assert('Branch scorecard has sla_breaches', typeof firstBranch.sla_breaches === 'number', true, typeof firstBranch.sla_breaches);
    assert('Branch scorecard has status_label and status_badge', !!firstBranch.status_label && !!firstBranch.status_badge, true, true);

    const sumEmployees = scData.scorecard.reduce((s, b) => s + b.active_employees, 0);
    assert('Totals active_employees matches sum of branches', scData.totals.active_employees === sumEmployees, sumEmployees, scData.totals.active_employees);

    const sumPipelineVal = scData.scorecard.reduce((s, b) => s + b.open_pipeline_value, 0);
    assert('Totals open_pipeline_value matches sum of branches', scData.totals.open_pipeline_value === sumPipelineVal, sumPipelineVal, scData.totals.open_pipeline_value);

    // =========================================================================
    // SECTION 2: Phase 1B — Control Tower Exceptions Center
    // =========================================================================
    console.log('\n--- Section 2: Operational Exceptions Center (Phase 1B) ---');
    const resExceptions = await apiRequest('GET', '/api/admin/exceptions', adminToken);
    assert('Super Admin GET /api/admin/exceptions (200)', resExceptions.status === 200, 200, resExceptions.status);

    const seExceptions = await apiRequest('GET', '/api/admin/exceptions', seToken);
    assert('Sales Engineer blocked from /api/admin/exceptions (403)', seExceptions.status === 403, 403, seExceptions.status);

    const excBody = resExceptions.body;
    assert('Exceptions returns items array', Array.isArray(excBody.items), true, Array.isArray(excBody.items));
    assert('Exceptions returns counts summary', !!excBody.counts && typeof excBody.counts === 'object', true, !!excBody.counts);
    assert('Exceptions summary includes total_exceptions', typeof excBody.counts.total_exceptions === 'number', true, typeof excBody.counts.total_exceptions);

    // Test category filter
    const resSlaCat = await apiRequest('GET', '/api/admin/exceptions?category=sla', adminToken);
    assert('Filter category=sla returns 200', resSlaCat.status === 200, 200, resSlaCat.status);
    const allSlaItems = resSlaCat.body.items.every(it => it.category === 'sla_breach');
    assert('Filtered category=sla items all have sla_breach category', allSlaItems, true, allSlaItems);

    // Test unassigned category
    const resUnassignedCat = await apiRequest('GET', '/api/admin/exceptions?category=unassigned', adminToken);
    assert('Filter category=unassigned returns 200', resUnassignedCat.status === 200, 200, resUnassignedCat.status);

    // =========================================================================
    // SECTION 3: Phase 1C & 4 — System Health & Diagnostics
    // =========================================================================
    console.log('\n--- Section 3: System Health & Diagnostics (Phase 1C & 4) ---');
    const resHealth = await apiRequest('GET', '/api/admin/system-health', adminToken);
    assert('Super Admin GET /api/admin/system-health (200)', resHealth.status === 200, 200, resHealth.status);

    const seHealth = await apiRequest('GET', '/api/admin/system-health', seToken);
    assert('Sales Engineer blocked from /api/admin/system-health (403)', seHealth.status === 403, 403, seHealth.status);

    const healthData = resHealth.body;
    assert('Health returns database diagnostics', !!healthData.database, true, !!healthData.database);
    assert('Database integrity check is ok', healthData.database.integrity_check === 'ok', 'ok', healthData.database.integrity_check);
    assert('Database file size formatted is present', typeof healthData.database.file_size_formatted === 'string', true, healthData.database.file_size_formatted);
    assert('Core table counts are present', !!healthData.database.tables && typeof healthData.database.tables === 'object', true, !!healthData.database.tables);

    assert('Health returns background_workers list', Array.isArray(healthData.background_workers), true, Array.isArray(healthData.background_workers));
    // 12 since 15 Oct 2026: approval_sla (pending discount-approval reminders/escalation) was added.
    // Super Admin audit S7: 15 registered workers, verified one by one (P18 item 3): the 12 below plus collections,
    // lead_details_missing and hrms_work_reminders. Was:
    // assert('All 12 background workers are registered', healthData.background_workers.length === 12, 12, healthData.background_workers.length);
    // 16 since 4 Nov 2026: attendance_missed_checkout (closes never-checked-out days at the last activity). Was 15.
    // 17 since 5 Nov 2026: visit_reminders (day-before / on-the-day visit e-mails). Was 16:
    // assert('All 16 background workers are registered', healthData.background_workers.length === 16 && healthData.background_workers.some((w) => w.key === 'attendance_missed_checkout'), 16, healthData.background_workers.length);
    // 7 Nov 2026: + daily_backup (automatic daily backup), 18 workers.
    // assert('All 17 background workers are registered', healthData.background_workers.length === 17 && healthData.background_workers.some((w) => w.key === 'attendance_missed_checkout') && healthData.background_workers.some((w) => w.key === 'visit_reminders'), 17, healthData.background_workers.length);
    // 17 Dec 2026: + auto_assign and capture_auto_retry (escalation table / capture auto-retry), 20 workers.
    // 18 Dec 2026: + inside_sales_automation (location from PIN code, ad test leads), 21 workers.
    // 21 Dec 2026 (master automation audit): every scheduled job runs in the shared job engine (automation_jobs); the health list
    // shows each of them once, plus the older sweeps. Live-only jobs are not started in a test server. Was: exactly 21 workers.
    // assert('All 21 background workers are registered', healthData.background_workers.length === 21 && ...);
    const workerKeys = healthData.background_workers.map((w) => w.key);
    const engineKeys = db.prepare('SELECT key FROM automation_jobs').all().map((r) => r.key);
    const named = ['inside_sales_automation', 'attendance_missed_checkout', 'visit_reminders', 'daily_backup', 'auto_assign', 'capture_auto_retry'];
    assert('Every background job is listed once (all shared-engine jobs plus the named ones)', engineKeys.length >= 21 && new Set(workerKeys).size === workerKeys.length && engineKeys.every((k) => workerKeys.includes(k)) && named.every((k) => workerKeys.includes(k)), 'all listed once', JSON.stringify({ workers: workerKeys.length, engine: engineKeys.length, missing: engineKeys.concat(named).filter((k) => !workerKeys.includes(k)) }));

    // Security check: Zero secrets exposed
    const healthJson = JSON.stringify(healthData);
    assert('Zero secrets: Does not contain JWT_SECRET', !healthJson.includes(process.env.JWT_SECRET || 'secret'), true, true);
    assert('Zero secrets: Does not contain password', !healthJson.toLowerCase().includes('password_hash'), true, true);

    // =========================================================================
    // SECTION 4: Phase 2 — Territory Branch Governance
    // =========================================================================
    console.log('\n--- Section 4: Territory Branch Governance (Phase 2) ---');
    const resBranches = await apiRequest('GET', '/api/settings/branches', adminToken);
    assert('GET /api/settings/branches returns 200', resBranches.status === 200, 200, resBranches.status);
    assert('Branches is an array', Array.isArray(resBranches.body), true, Array.isArray(resBranches.body));

    const bSample = resBranches.body[0];
    assert('Branch has code field', typeof bSample.code === 'string', true, bSample.code);
    assert('Branch has city property', 'city' in bSample, true, 'city' in bSample);
    assert('Branch has staff_count field', typeof bSample.staff_count === 'number', true, typeof bSample.staff_count);

    // =========================================================================
    // SECTION 5: Phase 3 — Executive Approvals Center
    // =========================================================================
    console.log('\n--- Section 5: Executive Approvals Center (Phase 3) ---');
    const resApprovals = await apiRequest('GET', '/api/admin/approvals', adminToken);
    assert('Super Admin GET /api/admin/approvals (200)', resApprovals.status === 200, 200, resApprovals.status);

    const seApprovals = await apiRequest('GET', '/api/admin/approvals', seToken);
    assert('Sales Engineer blocked from /api/admin/approvals (403)', seApprovals.status === 403, 403, seApprovals.status);

    const apprData = resApprovals.body;
    assert('Approvals returns total_count', typeof apprData.total_count === 'number', true, typeof apprData.total_count);
    assert('Approvals returns quotations_count', typeof apprData.quotations_count === 'number', true, typeof apprData.quotations_count);
    assert('Approvals returns orders_6a_count', typeof apprData.orders_6a_count === 'number', true, typeof apprData.orders_6a_count);
    assert('Approvals returns spares_count', typeof apprData.spares_count === 'number', true, typeof apprData.spares_count);
    assert('Approvals returns items array', Array.isArray(apprData.items), true, Array.isArray(apprData.items));

    // =========================================================================
    // SECTION 6: Frontend Template & UI Integrity (index.html & app.js)
    // =========================================================================
    console.log('\n--- Section 6: Frontend UI Verification ---');
    const htmlContent = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const jsContent = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
    const cssContent = fs.readFileSync(path.join(__dirname, '../public/css/style.css'), 'utf8');

    // Scorecard UI
    assert('HTML contains towerBranchScorecard table', htmlContent.includes('id="towerBranchScorecard"'), true, true);
    assert('HTML contains towerBranchScorecardBody', htmlContent.includes('id="towerBranchScorecardBody"'), true, true);
    assert('HTML contains towerBranchScorecardFoot', htmlContent.includes('id="towerBranchScorecardFoot"'), true, true);
    assert('JS defines renderTowerBranchScorecard', jsContent.includes('function renderTowerBranchScorecard'), true, true);
    assert('CSS defines .scorecard-table', cssContent.includes('.scorecard-table'), true, true);
    assert('CSS defines .scorecard-badge', cssContent.includes('.scorecard-badge'), true, true);

    // Exceptions UI
    assert('HTML contains towerViewAllExceptionsBtn', htmlContent.includes('id="towerViewAllExceptionsBtn"'), true, true);
    assert('HTML contains modalTowerExceptions', htmlContent.includes('id="modalTowerExceptions"'), true, true);
    assert('HTML contains towerExcSearch input', htmlContent.includes('id="towerExcSearch"'), true, true);
    assert('HTML contains towerExceptionsModalBody', htmlContent.includes('id="towerExceptionsModalBody"'), true, true);
    assert('JS defines openTowerExceptionsModal', jsContent.includes('window.openTowerExceptionsModal'), true, true);
    assert('JS defines filterTowerExceptions', jsContent.includes('window.filterTowerExceptions'), true, true);

    // Approvals UI
    assert('HTML contains towerApprovalsSection', htmlContent.includes('id="towerApprovalsSection"'), true, true);
    assert('HTML contains towerApprovalsBody', htmlContent.includes('id="towerApprovalsBody"'), true, true);
    assert('JS defines renderExecutiveApprovals', jsContent.includes('function renderExecutiveApprovals'), true, true);
    assert('JS defines filterExecutiveApprovals', jsContent.includes('window.filterExecutiveApprovals'), true, true);
    assert('CSS defines .exec-approval-card', cssContent.includes('.exec-approval-card'), true, true);

    // Diagnostics UI
    assert('HTML contains towerSystemHealthSection', htmlContent.includes('id="towerSystemHealthSection"'), true, true);
    assert('HTML contains towerWorkerTelemetryBody', htmlContent.includes('id="towerWorkerTelemetryBody"'), true, true);
    assert('HTML contains towerDbIntegrityBadge', htmlContent.includes('id="towerDbIntegrityBadge"'), true, true);
    assert('JS defines renderSystemHealth', jsContent.includes('function renderSystemHealth'), true, true);
    assert('JS defines loadSystemHealthData', jsContent.includes('window.loadSystemHealthData'), true, true);
    assert('CSS defines .diag-card', cssContent.includes('.diag-card'), true, true);

    // User Management Filters UI
    assert('HTML contains userFilterBar', htmlContent.includes('id="userFilterBar"'), true, true);
    assert('HTML contains userTierFilter', htmlContent.includes('id="userTierFilter"'), true, true);
    assert('HTML contains userBranchFilter', htmlContent.includes('id="userBranchFilter"'), true, true);
    assert('HTML contains userStatusFilter', htmlContent.includes('id="userStatusFilter"'), true, true);
    assert('JS defines filterUsersTable', jsContent.includes('window.filterUsersTable'), true, true);

    // Setup Branches Form UI
    assert('HTML setup-panel-branches contains nb_code', htmlContent.includes('id="nb_code"'), true, true);
    assert('HTML setup-panel-branches contains nb_city', htmlContent.includes('id="nb_city"'), true, true);

    // =========================================================================
    // SECTION 7: Non-Frontline Role Boundary Enforcement
    // =========================================================================
    console.log('\n--- Section 7: Super Admin Non-Frontline Boundary Enforcement ---');
    assert('App.js suppresses CTI dialer widget for Super Admin', jsContent.includes("dialerWidget.classList.add('hidden')"), true, true);
    assert('App.js suppresses autodial popups for Super Admin', jsContent.includes("if (currentUser && currentUser.tier === 'super_admin') return;"), true, true);
    assert('App.js hides frontline caller queue from Super Admin', jsContent.includes("'tasks'") && jsContent.includes("'expenses'"), true, true);

  } finally {
    await stopServer();
  }

  console.log('\n===========================================================');
  console.log(`TOTAL CHECKS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log('===========================================================');

  if (totalTests !== passedTests) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Test runner failure:', err);
  process.exit(1);
});
