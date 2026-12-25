/**
 * Technopac CRM — Sprint 1 Security, RBAC, Scope & HRMS Safeguards Verification Suite
 *
 * Verifies:
 * 1. Production secret startup fail-safe (missing or fallback JWT_SECRET aborts with exit code 1)
 * 2. Production startup does not auto-seed demo accounts or demo data
 * 3. System account interactive login block + mobile_access, mfa_required, export_allowed, financial_approval_limit enforcement
 * 4. Extended role tiers (hr_admin, service_manager, amc_coordinator, marketing_manager, accounts, purchase_stores, inside_sales, management_viewer)
 * 5. team_wise scope isolation (recursive subordinate hierarchy without branch/state leakage) and dealer_id isolation
 * 6. Protected /uploads/* authorization (including /uploads/hrms/* and entity-scoped uploads) and path-traversal rejection
 * 7. HRMS endpoints are no longer served by the CRM (410 HRMS_MOVED). HRMS and the onboarding portal moved to their own
 *    application (technopac-hrms) on 29 Oct 2026; its self-approval and PAN/UAN/bank checks belong to that application.
 */

// Shared verification bootstrap: gives this run its own root under %TEMP% (DB, backups,
// marker, artifacts). Must be required before any application module.
const tb = require('./_bootstrap');
tb.setup({ name: 'sprint1-security-rbac', isolate: true });

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5491;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_DB = process.env.TEST_DB_PATH;
const TEST_UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');

// The production-boot checks must start like a real production process, so the isolated
// test-harness variables are stripped from their environment.
function productionEnv(extra) {
  const env = { ...process.env, ...extra };
  for (const k of ['TEST_DB_PATH', 'TEST_TEMP_ROOT', 'TEST_BACKUP_DIR', 'TEST_SESSION_ID', 'TEST_ARTIFACT_DIR']) delete env[k];
  return env;
}

let passed = 0;
let failed = 0;
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${label}${detail ? ' — ' + detail : ''}`);
  } else {
    failed++;
    const msg = `FAIL: ${label}${detail ? ' — ' + detail : ''}`;
    failures.push(msg);
    console.error(msg);
  }
}

async function api(urlPath, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Cookie = `tp_token=${token}`;
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

async function login(email, password = 'Password@123', extraBody = {}, extraHeaders = {}) {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password, ...extraBody },
    headers: extraHeaders,
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const m = setCookie.match(/tp_token=([^;]+)/);
  if (m && res.data && typeof res.data === 'object') {
    res.data.token = m[1];
  }
  return res;
}

async function waitForServer(proc) {
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) {
      throw new Error(`Server exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${BASE}/api/auth/me`);
      if (res.status === 401 || res.status === 200) return;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Server did not become ready in time');
}

function cleanupTempFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(TEST_DB + suffix); } catch (_) {}
  }
  try { fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true }); } catch (_) {}
}

(async () => {
  console.log('=== Starting Sprint 1 Security, RBAC, Scope & HRMS Verification ===\n');

  // ---------------------------------------------------------------------------
  // 1. PRODUCTION SECRET FAIL-SAFE & NO DEMO SEEDING IN PRODUCTION
  // ---------------------------------------------------------------------------
  {
    const prodTempDb = path.join(os.tmpdir(), `tp_crm_prod_boot_${process.pid}_${Date.now()}.db`);

    // 1A: Missing JWT_SECRET in production must fail fast with non-zero exit code
    const missingSecretRun = spawnSync(
      process.execPath,
      ['-e', "require('./middleware/auth')"],
      {
        cwd: ROOT,
        env: productionEnv({ NODE_ENV: 'production', JWT_SECRET: '', DB_PATH: prodTempDb }),
        encoding: 'utf8',
      }
    );
    check(
      'Prod Secret: Missing JWT_SECRET in production aborts startup (exit code 1)',
      missingSecretRun.status === 1 && (missingSecretRun.stderr || '').includes('[FATAL] Missing or insecure JWT_SECRET'),
      `exit=${missingSecretRun.status}`
    );

    // 1B: Known fallback JWT_SECRET in production must fail fast with non-zero exit code
    const fallbackSecretRun = spawnSync(
      process.execPath,
      ['-e', "require('./middleware/auth')"],
      {
        cwd: ROOT,
        env: productionEnv({ NODE_ENV: 'production', JWT_SECRET: 'technopac-dev-secret-change-me', DB_PATH: prodTempDb }),
        encoding: 'utf8',
      }
    );
    check(
      'Prod Secret: Fallback JWT_SECRET in production aborts startup (exit code 1)',
      fallbackSecretRun.status === 1 && (fallbackSecretRun.stderr || '').includes('[FATAL] Missing or insecure JWT_SECRET'),
      `exit=${fallbackSecretRun.status}`
    );

    // 1C: Production DB initialization does NOT seed demo accounts
    const prodSeedRun = spawnSync(
      process.execPath,
      [
        '-e',
        `
        const db = require('./db');
        (async () => {
          if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
          const userCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE email != 'chatbot-integration@technopac.com'").get().c;
          const structCount = db.prepare('SELECT COUNT(*) as c FROM employee_salary_structures').get().c;
          console.log('RESULT_JSON:' + JSON.stringify({ userCount, structCount }));
        })();
        `
      ],
      {
        cwd: ROOT,
        env: productionEnv({
          NODE_ENV: 'production',
          JWT_SECRET: 'prod-strong-random-jwt-secret-key-2026-xyz',
          DB_PATH: prodTempDb,
        }),
        encoding: 'utf8',
      }
    );
    let prodCounts = { userCount: -1, structCount: -1 };
    try {
      const lines = (prodSeedRun.stdout || '').trim().split(/\r?\n/);
      const resultLine = lines.find(l => l.startsWith('RESULT_JSON:'));
      if (resultLine) {
        prodCounts = JSON.parse(resultLine.slice('RESULT_JSON:'.length));
      }
    } catch (_) {}
    check(
      'Prod Seeding: NODE_ENV=production does not auto-seed demo users or demo salary structures',
      prodSeedRun.status === 0 && prodCounts.userCount === 0 && prodCounts.structCount === 0,
      `stdout=${JSON.stringify(prodCounts)}`
    );

    for (const s of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(prodTempDb + s); } catch (_) {}
    }
  }

  // ---------------------------------------------------------------------------
  // 2. START ISOLATED SERVER INSTANCE & SEED TEST USERS/ENTITIES
  // ---------------------------------------------------------------------------
  fs.mkdirSync(path.join(TEST_UPLOAD_DIR, 'hrms', 'selfies'), { recursive: true });
  fs.mkdirSync(path.join(TEST_UPLOAD_DIR, 'quotations', 'QT-0001'), { recursive: true });
  fs.writeFileSync(path.join(TEST_UPLOAD_DIR, 'hrms', 'selfies', 'selfie_emp1.jpg'), Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]));
  fs.writeFileSync(path.join(TEST_UPLOAD_DIR, 'quotations', 'QT-0001', 'proposal.pdf'), Buffer.from('%PDF-1.4 test quotation pdf'));

  const serverProc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: tb.spawnEnv({
      NODE_ENV: 'development',
      PORT: String(PORT),
      UPLOAD_DIR: TEST_UPLOAD_DIR,
      JWT_SECRET: 'sprint1-verification-strong-secret-key-2026',
      MFA_VERIFICATION_CODE: '654321',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(serverProc);

    const Database = require('better-sqlite3');
    const db = new Database(TEST_DB);
    const hash = bcrypt.hashSync('Password@123', 10);
    const now = Date.now();

    // Ensure branches exist
    const kaBranch = db.prepare("SELECT id FROM branches WHERE branch_name LIKE '%Bangalore%' OR state = 'Karnataka' LIMIT 1").get();
    const kaBranchId = kaBranch ? kaBranch.id : 1;

    const insUser = db.prepare(`
      INSERT INTO users (
        name, email, password_hash, role, tier, department, designation,
        branch, branch_id, state, access_scope, manager_id,
        mobile_access, export_allowed, mfa_required, financial_approval_limit, dealer_id,
        is_active, must_change_password, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `);

    const saId = insUser.run('Super Admin Test', 'sa_s1@technopac.in', hash, 'admin', 'super_admin', 'Management', 'Super Admin', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', null, 1, 1, 0, null, null, now).lastInsertRowid;
    const hrAdminId = insUser.run('HR Admin Test', 'hr_s1@technopac.in', hash, 'staff', 'hr_admin', 'HR', 'HR Admin', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, null, null, now).lastInsertRowid;
    const svcMgrId = insUser.run('Service Mgr Test', 'svcmgr_s1@technopac.in', hash, 'staff', 'service_manager', 'Service', 'Service Manager', 'Bangalore HQ', kaBranchId, 'Karnataka', 'state_wise', saId, 1, 1, 0, 100000, null, now).lastInsertRowid;
    const amcCoordId = insUser.run('AMC Coord Test', 'amc_s1@technopac.in', hash, 'staff', 'amc_coordinator', 'Service', 'AMC Coordinator', 'Bangalore HQ', kaBranchId, 'Karnataka', 'state_wise', svcMgrId, 1, 1, 0, null, null, now).lastInsertRowid;
    const mktMgrId = insUser.run('Marketing Mgr Test', 'mkt_s1@technopac.in', hash, 'staff', 'marketing_manager', 'Marketing', 'Marketing Manager', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, 50000, null, now).lastInsertRowid;
    const accId = insUser.run('Accounts Test', 'acc_s1@technopac.in', hash, 'staff', 'accounts', 'Accounts', 'Accounts Executive', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, 100000, null, now).lastInsertRowid;
    const storesId = insUser.run('Stores Test', 'stores_s1@technopac.in', hash, 'staff', 'purchase_stores', 'Stores', 'Stores Officer', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, null, null, now).lastInsertRowid;
    const insideSalesId = insUser.run('Inside Sales Test', 'inside_s1@technopac.in', hash, 'staff', 'inside_sales', 'Sales', 'Inside Sales', 'Bangalore HQ', kaBranchId, 'Karnataka', 'branch_wise', saId, 1, 1, 0, null, null, now).lastInsertRowid;
    const viewerId = insUser.run('Mgmt Viewer Test', 'viewer_s1@technopac.in', hash, 'staff', 'management_viewer', 'Management', 'Management Viewer', 'Bangalore HQ', kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, null, null, now).lastInsertRowid;

    // Team-wise hierarchy in same branch/state (Karnataka):
    // Team Manager A -> Rep A1
    // Team Manager B -> Rep B1
    const teamMgrAId = insUser.run('Team Mgr A', 'tm_a@technopac.in', hash, 'staff', 'sales_manager', 'Sales', 'Sales Manager', 'Bangalore HQ', kaBranchId, 'Karnataka', 'team_wise', saId, 1, 1, 0, 50000, null, now).lastInsertRowid;
    const repA1Id = insUser.run('Rep A1', 'rep_a1@technopac.in', hash, 'staff', 'sales_engineer', 'Sales', 'Sales Engineer', 'Bangalore HQ', kaBranchId, 'Karnataka', 'self_leads_only', teamMgrAId, 1, 0, 0, null, null, now).lastInsertRowid;
    const teamMgrBId = insUser.run('Team Mgr B', 'tm_b@technopac.in', hash, 'staff', 'sales_manager', 'Sales', 'Sales Manager', 'Bangalore HQ', kaBranchId, 'Karnataka', 'team_wise', saId, 1, 1, 0, 50000, null, now).lastInsertRowid;
    const repB1Id = insUser.run('Rep B1', 'rep_b1@technopac.in', hash, 'staff', 'sales_engineer', 'Sales', 'Sales Engineer', 'Bangalore HQ', kaBranchId, 'Karnataka', 'self_leads_only', teamMgrBId, 1, 1, 0, null, null, now).lastInsertRowid;

    // Special account control users
    insUser.run('No Mobile User', 'nomobile_s1@technopac.in', hash, 'staff', 'sales_engineer', 'Sales', 'Sales Engineer', 'Bangalore HQ', kaBranchId, 'Karnataka', 'self_leads_only', teamMgrAId, 0, 1, 0, null, null, now);
    insUser.run('MFA Required User', 'mfa_s1@technopac.in', hash, 'staff', 'sales_manager', 'Sales', 'Sales Manager', 'Bangalore HQ', kaBranchId, 'Karnataka', 'branch_wise', saId, 1, 1, 1, null, null, now);

    // Seed two dealers and a dealer user scoped to DLR-S1-A
    db.prepare(`
      INSERT OR REPLACE INTO dealers (id, name, type, contact_person, phone, email, state, branch, branch_id, status, assigned_sales_rep_id, commission_rate, created_at)
      VALUES
        ('DLR-S1-A', 'Alpha Pack', 'dealer', 'Ramesh', '9800000001', 'alpha@dealer.test', 'Karnataka', 'Bangalore HQ', ?, 'active', ?, 8, ?),
        ('DLR-S1-B', 'Beta Pack', 'dealer', 'Suresh', '9800000002', 'beta@dealer.test', 'Karnataka', 'Bangalore HQ', ?, 'active', ?, 5, ?)
    `).run(kaBranchId, repA1Id, now, kaBranchId, repB1Id, now);

    insUser.run('Dealer Partner A', 'dealer_a@technopac.in', hash, 'staff', 'dealer', 'Channel', 'Dealer Partner', 'Bangalore HQ', kaBranchId, 'Karnataka', 'self_leads_only', teamMgrAId, 1, 0, 0, null, 'DLR-S1-A', now);

    // Seed leads for Rep A1 (with DLR-S1-A) and Rep B1 (with DLR-S1-B) in the same state (Karnataka)
    db.prepare(`
      INSERT OR REPLACE INTO leads (id, name, company, phone, email, product, source, status, city, state, branch, branch_id, owner_id, dealer_id, created_at)
      VALUES
        ('ENQ-S1-A', 'Customer Team A', 'Alpha Foods', '9900011111', 'custa@test.com', 'VFFS Machine', 'Website', 'won', 'Bengaluru', 'Karnataka', 'Bangalore HQ', ?, ?, 'DLR-S1-A', ?),
        ('ENQ-S1-B', 'Customer Team B', 'Beta Foods', '9900022222', 'custb@test.com', 'Flow Wrap', 'Website', 'won', 'Bengaluru', 'Karnataka', 'Bangalore HQ', ?, ?, 'DLR-S1-B', ?)
    `).run(kaBranchId, repA1Id, now, kaBranchId, repB1Id, now);

    // Seed quotations for Rep A1 (QT-0001) and Rep B1 (QT-S1-B)
    db.prepare(`
      INSERT OR REPLACE INTO quotations (
        id, lead_id, item, amount, status, valid_till,
        base_selling_price, quantity, gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount,
        approval_status, required_approver_tier, current_approver_tier, created_by, created_at, updated_at
      ) VALUES
        ('QT-0001', 'ENQ-S1-A', 'VFFS Machine', '₹1,13,280', 'draft', '2026-12-31', 100000, 1, 100000, 4, 4000, 96000, 18, 17280, 113280, 'pending', 'sales_manager', 'sales_manager', ?, ?, ?),
        ('QT-S1-B', 'ENQ-S1-B', 'Flow Wrap', '₹1,18,000', 'draft', '2026-12-31', 100000, 1, 100000, 0, 0, 100000, 18, 18000, 118000, 'not_required', null, null, ?, ?, ?)
    `).run(repA1Id, now, now, repB1Id, now, now);

    db.prepare(`
      INSERT INTO quotation_files (quotation_id, original_name, file_path, uploaded_by, created_at)
      VALUES ('QT-0001', 'proposal.pdf', 'uploads/quotations/QT-0001/proposal.pdf', ?, ?)
    `).run(repA1Id, now);

    // Seed orders for Rep A1 (ORD-S1-A, value 80,000) and Rep B1 (ORD-S1-B, value 40,000)
    db.prepare(`
      INSERT OR REPLACE INTO orders (
        id, lead_id, quote_id, item, amount, stage, payment_status, confirmation_status,
        production_status, dispatch_status, installation_status, customer_po_number, order_date, updated_at
      ) VALUES
        ('ORD-S1-A', 'ENQ-S1-A', 'QT-0001', 'VFFS Machine', '₹80,000', 'Order Received', 'pending', 'pending', 'pending', 'pending', 'pending', 'PO-101', ?, ?),
        ('ORD-S1-B', 'ENQ-S1-B', 'QT-S1-B', 'Flow Wrap', '₹40,000', 'Production & Dispatch', 'pending', 'confirmed', 'in_progress', 'pending', 'pending', 'PO-102', ?, ?)
    `).run(now, now, now, now);

    const approvalItems = [
      'technical_questionnaire', 'machine_approval', 'layout_approval',
      'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze'
    ];
    const insStage = db.prepare(`
      INSERT OR REPLACE INTO order_approval_stages (order_id, item, status, approved_by, approved_at, updated_at)
      VALUES ('ORD-S1-B', ?, 'approved', ?, ?, ?)
    `);
    for (const item of approvalItems) {
      insStage.run(item, saId, now, now);
    }

    // Seed attendance record with selfie for Rep A1
    db.prepare(`
      INSERT INTO attendance (user_id, work_date, check_in_at, status, check_in_photo, created_at)
      VALUES (?, '2026-10-12', ?, 'checked_in', '/uploads/hrms/selfies/selfie_emp1.jpg', ?)
    `).run(repA1Id, now, now);

    // Seed reward points and pending redemption for Super Admin (saId) to test self-approval block
    db.prepare(`
      INSERT INTO reward_points (user_id, points, reason, entity_type, entity_id, awarded_by, created_at, note)
      VALUES (?, 5000, 'seed', 'seed', 'seed_sa_1', ?, ?, 'Seed points')
    `).run(saId, saId, now);

    db.close();

    // Obtain tokens
    const saToken = (await login('sa_s1@technopac.in')).data.token;
    const hrToken = (await login('hr_s1@technopac.in')).data.token;
    const svcMgrToken = (await login('svcmgr_s1@technopac.in')).data.token;
    const amcCoordToken = (await login('amc_s1@technopac.in')).data.token;
    const mktMgrToken = (await login('mkt_s1@technopac.in')).data.token;
    const accToken = (await login('acc_s1@technopac.in')).data.token;
    const storesToken = (await login('stores_s1@technopac.in')).data.token;
    const insideToken = (await login('inside_s1@technopac.in')).data.token;
    const viewerToken = (await login('viewer_s1@technopac.in')).data.token;
    const tmAToken = (await login('tm_a@technopac.in')).data.token;
    const repA1Token = (await login('rep_a1@technopac.in')).data.token;
    const repB1Token = (await login('rep_b1@technopac.in')).data.token;
    const dealerAToken = (await login('dealer_a@technopac.in')).data.token;

    // -------------------------------------------------------------------------
    // 3. SYSTEM ACCOUNT & USER ACCOUNT SECURITY CONTROLS
    // -------------------------------------------------------------------------
    const sysLogin = await login('chatbot-integration@technopac.com', 'anything');
    check(
      'Auth Security: chatbot-integration@technopac.com interactive login blocked (403)',
      sysLogin.status === 403 && sysLogin.data.code === 'SYSTEM_ACCOUNT_LOGIN_FORBIDDEN',
      `status=${sysLogin.status} code=${sysLogin.data.code}`
    );

    const noMobMobileLogin = await login(
      'nomobile_s1@technopac.in',
      'Password@123',
      {},
      { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148' }
    );
    check(
      'Account Controls: mobile_access=0 blocks login from Mobile User-Agent (403)',
      noMobMobileLogin.status === 403 && noMobMobileLogin.data.code === 'MOBILE_ACCESS_DISABLED',
      `status=${noMobMobileLogin.status}`
    );

    const noMobDesktopLogin = await login('nomobile_s1@technopac.in', 'Password@123');
    check(
      'Account Controls: mobile_access=0 allows desktop login (200)',
      noMobDesktopLogin.status === 200 && !!noMobDesktopLogin.data.token,
      `status=${noMobDesktopLogin.status}`
    );

    const noMobApiCallWithMobileHeader = await api('/api/leads', {
      token: noMobDesktopLogin.data.token,
      headers: { 'X-Client-Platform': 'mobile' },
    });
    check(
      'Account Controls: mobile_access=0 blocks authenticated API requests from mobile client (403)',
      noMobApiCallWithMobileHeader.status === 403 && noMobApiCallWithMobileHeader.data.code === 'MOBILE_ACCESS_DISABLED',
      `status=${noMobApiCallWithMobileHeader.status}`
    );

    const mfaLoginWithoutCode = await login('mfa_s1@technopac.in', 'Password@123');
    check(
      'Account Controls: mfa_required=1 blocks login without mfa_code (403)',
      mfaLoginWithoutCode.status === 403 && mfaLoginWithoutCode.data.code === 'MFA_REQUIRED',
      `status=${mfaLoginWithoutCode.status}`
    );

    const mfaLoginWithCode = await login('mfa_s1@technopac.in', 'Password@123', { mfa_code: '654321' });
    check(
      'Account Controls: mfa_required=1 succeeds with valid mfa_code (200)',
      mfaLoginWithCode.status === 200 && !!mfaLoginWithCode.data.token,
      `status=${mfaLoginWithCode.status}`
    );

    const exportDeniedRes = await api('/api/export/leads', { token: repA1Token });
    check(
      'Account Controls: export_allowed=0 blocks GET /api/export/leads (403)',
      exportDeniedRes.status === 403 && exportDeniedRes.data.code === 'EXPORT_NOT_ALLOWED',
      `status=${exportDeniedRes.status}`
    );

    const exportAllowedRes = await api('/api/export/leads', { token: repB1Token });
    check(
      'Account Controls: export_allowed=1 allows GET /api/export/leads (200)',
      exportAllowedRes.status === 200,
      `status=${exportAllowedRes.status}`
    );

    // financial_approval_limit enforcement: Team Mgr A has limit 50,000, QT-0001 total is 1,13,280
    const quoteOverLimit = await api('/api/quotations/QT-0001/discount-decision', {
      method: 'POST',
      token: tmAToken,
      body: { action: 'approved', remarks: 'Approving quote' },
    });
    check(
      'Account Controls: financial_approval_limit blocks quotation approval above limit (403)',
      quoteOverLimit.status === 403 && quoteOverLimit.data.code === 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
      `status=${quoteOverLimit.status} code=${quoteOverLimit.data.code}`
    );

    // -------------------------------------------------------------------------
    // 4. EXTENDED ROLES & PERMISSION TIERS VERIFICATION
    // -------------------------------------------------------------------------
    const hrUsersRes = await api('/api/auth/users', { token: hrToken });
    const hrPayrollRes = await api('/api/hrms/payroll/structures', { token: hrToken });
    check(
      'Role Access: hr_admin can view user directory (200); payroll is no longer in the CRM (410)',
      hrUsersRes.status === 200 && hrPayrollRes.status === 410,
      `users=${hrUsersRes.status} payroll=${hrPayrollRes.status}`
    );

    // purchase_stores accesses spares catalog and updates order dispatch on ORD-S1-B
    const storesPartsRes = await api('/api/spares/parts', { token: storesToken });
    const storesDispatchRes = await api('/api/orders/ORD-S1-B/dispatch', {
      method: 'PATCH',
      token: storesToken,
      body: {
        dispatch_date: '2026-10-12',
        dispatch_carrier: 'SafeExpress',
        dispatch_reference: 'LR-998877',
      },
    });
    // Super Admin audit S5 (doc 2.13, 4): Purchase / Stores keeps the spare-parts catalogue but has no dispatch duty
    // in the access document (dispatch and installation is Production's operational area). Was:
    // check('Role Access: purchase_stores accesses spares catalog and updates order dispatch (200)',
    //   storesPartsRes.status === 200 && storesDispatchRes.status === 200, ...);
    check(
      'Role Access: purchase_stores accesses spares catalog (200) and is refused order dispatch (403, doc 2.13)',
      storesPartsRes.status === 200 && storesDispatchRes.status === 403,
      `parts=${storesPartsRes.status} dispatch=${storesDispatchRes.status}`
    );
    // The dispatch itself is then recorded by an authorised role (Super Admin, doc 2.1), so the installation check below
    // still exercises the Service Manager's own permission.
    const authorisedDispatchRes = await api('/api/orders/ORD-S1-B/dispatch', { method: 'PATCH', token: saToken, body: { dispatch_date: '2026-10-12', dispatch_carrier: 'SafeExpress', dispatch_reference: 'LR-998877' } });
    check('Setup: the dispatch is recorded by an authorised role (200)', authorisedDispatchRes.status === 200, `dispatch=${authorisedDispatchRes.status}`);

    const svcComplaintsRes = await api('/api/service-complaints', { token: svcMgrToken });
    const svcInstallRes = await api('/api/orders/ORD-S1-B/installation', {
      method: 'POST',
      token: svcMgrToken,
      body: { installation_date: '2026-10-25' },
    });
    const svcMarketingDenied = await api('/api/marketing', {
      method: 'POST',
      token: svcMgrToken,
      body: { title: 'Unauthorized Campaign', channel: 'Email', budget: 10000 },
    });
    check(
      'Role Access: service_manager accesses complaints & installation (200) and is blocked from marketing creation (403)',
      svcComplaintsRes.status === 200 && svcInstallRes.status === 200 && svcMarketingDenied.status === 403,
      `complaints=${svcComplaintsRes.status} install=${svcInstallRes.status} mkt=${svcMarketingDenied.status}`
    );

    const amcListRes = await api('/api/amc', { token: amcCoordToken });
    const amcCreateRes = await api('/api/amc', {
      method: 'POST',
      token: amcCoordToken,
      body: {
        order_id: 'ORD-S1-A',
        start_date: '2026-10-01',
        duration_months: 12,
        visits_per_year: 4,
      },
    });
    check(
      // 21 Dec 2026 (owner decision D8): the coordinator prepares the contract; it activates only after approval + customer acceptance.
      'Role Access: amc_coordinator lists AMC contracts (200) and prepares a new one for approval (202, not active yet)',
      amcListRes.status === 200 && amcCreateRes.status === 202 && amcCreateRes.data && amcCreateRes.data.stage === 'prepared',
      `list=${amcListRes.status} create=${amcCreateRes.status}`
    );

    const mktCreateRes = await api('/api/marketing', {
      method: 'POST',
      token: mktMgrToken,
      body: {
        title: 'PackEx Trade Show 2026',
        channel: 'Trade Show',
        campaign_type: 'exhibition',
        budget: 40000,
        state: 'Karnataka',
        start_date: '2026-11-01',
        end_date: '2026-11-15',
      },
    });
    const mktSparesDenied = await api('/api/spares/requests', { token: mktMgrToken });
    check(
      'Role Access: marketing_manager creates campaigns (201) and is blocked from spare requests (403)',
      mktCreateRes.status === 201 && mktSparesDenied.status === 403,
      `mktCreate=${mktCreateRes.status} spares=${mktSparesDenied.status}`
    );

    // marketing_manager financial_approval_limit check on campaign > 50,000
    // Raised by someone else: nobody approves their own campaign (OWN_CAMPAIGN), so this exercises the limit rule.
    const mktHighCampaign = await api('/api/marketing', {
      method: 'POST',
      token: saToken,
      body: {
        title: 'National Expo 2026',
        channel: 'Trade Show',
        campaign_type: 'exhibition',
        budget: 90000,
        state: 'Karnataka',
        start_date: '2026-12-01',
        end_date: '2026-12-10',
      },
    });
    const mktOverLimitApprove = await api(`/api/marketing/${mktHighCampaign.data.id}/decision`, {
      method: 'PATCH',
      token: mktMgrToken,
      body: { status: 'approved', decision_notes: 'Try approve above 50k limit' },
    });
    check(
      'Account Controls: marketing_manager blocked from approving campaign exceeding financial_approval_limit (403)',
      mktOverLimitApprove.status === 403 && mktOverLimitApprove.data.code === 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
      `status=${mktOverLimitApprove.status}`
    );

    // 5 Dec 2026 (owner): Accounts keeps its authority over the payment side but no longer approves the order itself -
    // it gives the financial clearance (separate right + audit); the State Head / management confirm the order.
    const accConfirmRefused = await api('/api/orders/ORD-S1-A/confirm', {
      method: 'POST',
      token: accToken,
      body: { notes: 'PO & Advance verified by Accounts' },
    });
    const accConfirmOrder = await api('/api/orders/ORD-S1-A/financial-clearance', {
      method: 'POST',
      token: accToken,
      body: { note: 'PO & Advance verified by Accounts' },
    });
    const accOrderRes = await api('/api/orders/ORD-S1-A', { token: accToken });
    const accOrderRow = { confirmation_status: accOrderRes.data.confirmation_status, financial_clearance_status: accOrderRes.data.financial_clearance_status };
    check(
      'Role Access: accounts cannot confirm the order (403 USE_FINANCIAL_CLEARANCE); its financial clearance leaves the order unconfirmed',
      accConfirmRefused.status === 403 && accConfirmRefused.data.code === 'USE_FINANCIAL_CLEARANCE' && accOrderRow.financial_clearance_status === 'cleared' && accOrderRow.confirmation_status !== 'confirmed',
      `confirm=${accConfirmRefused.status} clearance=${accConfirmOrder.status} row=${JSON.stringify(accOrderRow)}`
    );
    const accComplaintsDenied = await api('/api/service-complaints', {
      method: 'POST',
      token: accToken,
      body: { name: 'Customer A', state: 'Karnataka', complaint: 'Test complaint' },
    });
    check(
      'Role Access: accounts gives the financial clearance (200) and is blocked from creating service complaints (403)',
      accConfirmOrder.status === 200 && accComplaintsDenied.status === 403,
      `clearance=${accConfirmOrder.status} complaints=${accComplaintsDenied.status}`
    );

    const insideEligibleRes = await api('/api/leads/ENQ-S1-A/eligible-engineers', { token: insideToken });
    check(
      'Role Access: inside_sales accesses eligible engineers for lead assignment (200)',
      insideEligibleRes.status === 200 && (Array.isArray(insideEligibleRes.data) || Array.isArray(insideEligibleRes.data?.engineers)),
      `status=${insideEligibleRes.status}`
    );

    const viewerLeadsRes = await api('/api/leads', { token: viewerToken });
    const viewerCreateQuoteDenied = await api('/api/quotations', {
      method: 'POST',
      token: viewerToken,
      body: { lead_id: 'ENQ-S1-A', product: 'VFFS Machine', list_price: 100000, discount_percent: 0 },
    });
    check(
      'Role Access: management_viewer has read-only access to leads (200) and is blocked from creating quotations (403)',
      viewerLeadsRes.status === 200 && viewerCreateQuoteDenied.status === 403,
      `leads=${viewerLeadsRes.status} createQuote=${viewerCreateQuoteDenied.status}`
    );

    // -------------------------------------------------------------------------
    // 5. TEAM_WISE SCOPE & DEALER_ID ISOLATION
    // -------------------------------------------------------------------------
    const tmALeads = await api('/api/leads', { token: tmAToken });
    const tmALeadIds = Array.isArray(tmALeads.data) ? tmALeads.data.map(l => l.id) : [];
    check(
      'Team Scope: Team Manager A (team_wise) sees subordinate Rep A1 lead (ENQ-S1-A) and NOT Team B lead (ENQ-S1-B) in same branch/state',
      tmALeadIds.includes('ENQ-S1-A') && !tmALeadIds.includes('ENQ-S1-B'),
      `leadIds=${JSON.stringify(tmALeadIds)}`
    );

    const tmAQuotes = await api('/api/quotations', { token: tmAToken });
    const tmAQuoteIds = Array.isArray(tmAQuotes.data) ? tmAQuotes.data.map(q => q.id) : [];
    check(
      'Team Scope: Team Manager A (team_wise) sees subordinate quotation (QT-0001) and NOT Team B quotation (QT-S1-B)',
      tmAQuoteIds.includes('QT-0001') && !tmAQuoteIds.includes('QT-S1-B'),
      `quoteIds=${JSON.stringify(tmAQuoteIds)}`
    );

    const tmAOrders = await api('/api/orders', { token: tmAToken });
    const tmAOrderIds = Array.isArray(tmAOrders.data) ? tmAOrders.data.map(o => o.id) : [];
    check(
      'Team Scope: Team Manager A (team_wise) sees subordinate order (ORD-S1-A) and NOT Team B order (ORD-S1-B)',
      tmAOrderIds.includes('ORD-S1-A') && !tmAOrderIds.includes('ORD-S1-B'),
      `orderIds=${JSON.stringify(tmAOrderIds)}`
    );

    const dealerListRes = await api('/api/dealers', { token: dealerAToken });
    const dealerIds = Array.isArray(dealerListRes.data) ? dealerListRes.data.map(d => d.id) : [];
    const dealerOtherDenied = await api('/api/dealers/DLR-S1-B', { token: dealerAToken });
    const dealerLeadsRes = await api('/api/leads', { token: dealerAToken });
    // Dealer 2.18 (3-4 Dec 2026, middleware/dealer-firewall.js): a dealer login reaches only /api/dealer-portal; the staff
    // routes refuse it with 403 DEALER_SCOPE. Its own enquiries come from the portal, never another dealer's.
    const portalEnq = await api('/api/dealer-portal/enquiries', { token: dealerAToken });
    const portalItems = portalEnq.data && (portalEnq.data.items || portalEnq.data.rows || (Array.isArray(portalEnq.data) ? portalEnq.data : []));
    const portalIds = Array.isArray(portalItems) ? portalItems.map(l => l.id) : [];
    check(
      'Dealer Isolation: dealer_partner (dealer_id=DLR-S1-A) is fenced to the dealer portal: staff dealer / lead routes refused (403), DLR-S1-B refused, never sees ENQ-S1-B',
      dealerListRes.status === 403 && dealerOtherDenied.status === 403 && dealerLeadsRes.status === 403 && !portalIds.includes('ENQ-S1-B'),
      `dealers=${dealerListRes.status} otherStatus=${dealerOtherDenied.status} leads=${dealerLeadsRes.status} portal=${portalEnq.status} ${JSON.stringify(portalIds)}`
    );

    // -------------------------------------------------------------------------
    // 6. UPLOAD AUTHORIZATION & PATH TRAVERSAL PROTECTION
    // -------------------------------------------------------------------------
    const unauthUpload = await api('/uploads/quotations/QT-0001/proposal.pdf');
    check(
      'Upload Security: Unauthenticated request to /uploads/* is rejected (401)',
      unauthUpload.status === 401,
      `status=${unauthUpload.status}`
    );

    const traversal1 = await api('/uploads/..%2fpackage.json', { token: saToken });
    const traversal2 = await api('/uploads/quotations/..%2f..%2fserver.js', { token: saToken });
    check(
      'Upload Security: Path traversal attempts on /uploads/* are rejected (403)',
      traversal1.status === 403 && traversal2.status === 403,
      `t1=${traversal1.status} t2=${traversal2.status}`
    );

    const selfieOwnerRes = await api('/uploads/hrms/selfies/selfie_emp1.jpg', { token: repA1Token });
    const selfieAccountsDenied = await api('/uploads/hrms/selfies/selfie_emp1.jpg', { token: accToken });
    const selfieOtherRepDenied = await api('/uploads/hrms/selfies/selfie_emp1.jpg', { token: repB1Token });
    check(
      'Upload Security: /uploads/hrms/selfies/* allows owner (200) and blocks accounts (403) and other staff (403)',
      selfieOwnerRes.status === 200 && selfieAccountsDenied.status === 403 && selfieOtherRepDenied.status === 403,
      `owner=${selfieOwnerRes.status} acc=${selfieAccountsDenied.status} other=${selfieOtherRepDenied.status}`
    );

    const quoteDocOwnerRes = await api('/uploads/quotations/QT-0001/proposal.pdf', { token: repA1Token });
    const quoteDocOtherDenied = await api('/uploads/quotations/QT-0001/proposal.pdf', { token: repB1Token });
    check(
      'Upload Security: /uploads/quotations/:id/* allows scoped owner (200) and blocks out-of-scope user (403)',
      quoteDocOwnerRes.status === 200 && quoteDocOtherDenied.status === 403,
      `owner=${quoteDocOwnerRes.status} other=${quoteDocOtherDenied.status}`
    );

    // -------------------------------------------------------------------------
    // 7. HRMS ENDPOINTS MOVED TO THE HRMS APPLICATION (29 Oct 2026)
    // -------------------------------------------------------------------------
    const movedEndpoints = [
      ['POST', '/api/hrms/targets'], ['POST', '/api/hrms/adjust'], ['POST', '/api/hrms/submit-review'], ['POST', '/api/hrms/finalize'],
      ['POST', '/api/hrms/rewards/redemptions/1/decide'], ['POST', '/api/hrms/payroll/structures'], ['POST', '/api/hrms/payroll/adjustments'],
      ['GET', '/api/hrms/employees'], ['GET', '/api/recruitment/jobs'],
    ];
    for (const [method, url] of movedEndpoints) {
      const movedRes = await api(url, { method, token: saToken, body: method === 'POST' ? {} : undefined });
      check(
        `HRMS moved: ${method} ${url} is not served by the CRM (410 HRMS_MOVED)`,
        movedRes.status === 410 && movedRes.data && movedRes.data.code === 'HRMS_MOVED',
        `status=${movedRes.status}`
      );
    }
  } finally {
    serverProc.kill();
    await new Promise(r => setTimeout(r, 300));
    cleanupTempFiles();
  }

  console.log('\n----------------------------------------');
  console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('----------------------------------------');

  if (failed > 0) {
    console.error('\nFailures:\n' + failures.join('\n'));
    process.exit(1);
  }
  process.exit(0);
})();
