'use strict';

/**
 * Technopac CRM & HRMS - CRM Administrator / IT Administrator Panel Verification Suite
 *
 * Verifies:
 * 1. Role boundaries, separation of duties, and RBAC matrix enforcement.
 * 2. IT Admin panel API routes (/api/it-admin/*).
 * 3. Commercial confidentiality: 403 on financial / price-list margins / accounts.
 * 4. Privilege escalation guards: crm_admin cannot provision or modify super_admin.
 * 5. Zero plaintext secrets in integration inspections and logs.
 * 6. Non-destructive duplicate detection and read-only backup catalog.
 * 7. Operational maintenance announcements.
 * 8. Frontend assets and index.html wiring integrity.
 *
 * Runs strictly against an isolated test database.
 */

const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');

tb.setup({ name: 'it-admin-panel', isolate: true });

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];

function check(section, name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: [${section}] ${name}${detail ? ` - ${detail}` : ''}`);
}

function tokenFor(userOrId) {
  let u;
  if (typeof userOrId === 'object' && userOrId !== null) {
    u = userOrId;
  } else {
    u = db.prepare('SELECT * FROM users WHERE id = ?').get(userOrId);
  }
  if (!u) throw new Error('User not found: ' + JSON.stringify(userOrId));
  return jwt.sign(
    {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      tier: u.tier,
      access_scope: u.access_scope || 'all_india',
      state: u.state || 'All India',
      branch: u.branch || 'Head Office',
      mfa_verified: true,
    },
    SECRET,
    { expiresIn: '1h' }
  );
}

async function api(method, route, body, authUser) {
  const headers = { 'content-type': 'application/json' };
  if (authUser) {
    headers.Cookie = `tp_token=${tokenFor(authUser)}`;
  }
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, headers: res.headers, body: data };
}

async function run() {
  console.log('--- Starting CRM & IT Administrator Panel Verification ---');

  // Insert mock price list item with confidential cost & margin
  db.prepare(`
    INSERT OR REPLACE INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('TP-IT-01', 'IT Test Machine', 'Packaging Machinery', 1200000, 600000, 15, 18, 1, ?)
  `).run(Date.now());

  // Insert mock leads for duplicate detection testing
  const now = Date.now();
  db.prepare(`
    INSERT OR REPLACE INTO leads (id, name, company, phone, email, state, city, branch, source, product, status, owner_id, created_at)
    VALUES 
      ('LEAD-DUP-1', 'Rajesh Sharma', 'Acme Foods Pvt Ltd', '9811122233', 'rajesh@acmefoods.test', 'Maharashtra', 'Mumbai', 'West', 'Website', 'Pouch Packer', 'assigned', ?, ?),
      ('LEAD-DUP-2', 'Rajesh Kumar', 'Acme Foods', '9811122233', 'info@acmefoods.test', 'Maharashtra', 'Mumbai', 'West', 'IndiaMART', 'Pouch Packer', 'assigned', ?, ?)
  `).run(users.rajesh, now - 1000, users.rajesh, now);

  // Wait for initial DB migrations to settle
  if (db.stageMigrationsPromise) {
    await db.stageMigrationsPromise;
  }

  // Start test server
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const SA = users.admin;
  const SE = users.rajesh;

  // ---------------- 1. Role Setup: Provision crm_admin
  const crmAdminRes = await api('POST', '/auth/users', {
    name: 'Technopac CRM Administrator',
    email: 'it.panel.admin@technopac.test',
    password: 'SecurePass2026#IT',
    tier: 'crm_admin',
    role: 'staff',
    access_scope: 'all_india',
    department: 'IT & Systems',
  }, SA);

  check('1.1 Role Provisioning', 'Super Admin provisions CRM Administrator (crm_admin)', crmAdminRes.status === 201 && crmAdminRes.body.id, `Status: ${crmAdminRes.status}`);
  const itAdminId = crmAdminRes.body.id;
  // Mark password as changed for test session
  db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(itAdminId);
  const itUser = db.prepare('SELECT * FROM users WHERE id = ?').get(itAdminId);

  check('1.2 Zero Commercial Authority', 'CRM Administrator default discount & margins are zero', (itUser.max_discount_pct === 0 || itUser.max_discount_pct === null) && (itUser.financial_approval_limit === 0 || itUser.financial_approval_limit === null), `discount=${itUser.max_discount_pct}, limit=${itUser.financial_approval_limit}`);

  // ---------------- 2. IT Admin API Endpoints Availability (/api/it-admin/*)
  const overviewRes = await api('GET', '/it-admin/overview', null, itAdminId);
  check('2.1 Overview Endpoint', 'GET /api/it-admin/overview returns 200 with platform metrics', overviewRes.status === 200 && overviewRes.body.success && overviewRes.body.users && overviewRes.body.db, `Status: ${overviewRes.status}`);

  const healthRes = await api('GET', '/it-admin/health', null, itAdminId);
  check('2.2 Health Endpoint', 'GET /api/it-admin/health returns 200 with diagnostics', healthRes.status === 200 && healthRes.body.success && healthRes.body.health, `Status: ${healthRes.status}`);

  const workersRes = await api('GET', '/it-admin/workers', null, itAdminId);
  check('2.3 Workers Endpoint', 'GET /api/it-admin/workers returns 200 with background sweepers', workersRes.status === 200 && workersRes.body.success && Array.isArray(workersRes.body.workers), `Status: ${workersRes.status}`);

  const integrationsRes = await api('GET', '/it-admin/integrations', null, itAdminId);
  check('2.4 Integrations Endpoint', 'GET /api/it-admin/integrations returns 200 with integration catalog', integrationsRes.status === 200 && integrationsRes.body.success && Array.isArray(integrationsRes.body.integrations), `Status: ${integrationsRes.status}`);

  const logsRes = await api('GET', '/it-admin/logs?limit=10', null, itAdminId);
  check('2.5 Logs Endpoint', 'GET /api/it-admin/logs returns 200 with paginated audit logs', logsRes.status === 200 && logsRes.body.success && Array.isArray(logsRes.body.items), `Status: ${logsRes.status}`);

  // Seed Super Admin commercial exception refund audit entry to test F1 isolation
  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at)
    VALUES (?, 'commercial_exception_approved', 'commercial_exception', '999', ?, ?)
  `).run(SA, JSON.stringify({
    type: 'refund',
    order_id: 'ORD-SENSITIVE-999',
    amount: 150000,
    refund_amount: 150000,
    justification: 'Confidential commercial refund',
    decision_reason: 'Approved by executive management'
  }), Date.now());

  // F1.1 Regression: crm_admin cannot retrieve commercial exceptions via ?action parameter
  const logsActionRes = await api('GET', '/it-admin/logs?action=commercial_exception_approved', null, itAdminId);
  const actionItems = logsActionRes.body && logsActionRes.body.items ? logsActionRes.body.items : [];
  check('2.5a F1 Security Isolation (Action Filter)', 'crm_admin request with ?action=commercial_exception_approved returns 0 items and does not leak refund details',
    logsActionRes.status === 200 && actionItems.length === 0 && logsActionRes.body.total === 0,
    `Status: ${logsActionRes.status}, items: ${actionItems.length}`);

  // F1.2 Regression: crm_admin cannot retrieve commercial exceptions via ?search parameter
  const logsSearchRes = await api('GET', '/it-admin/logs?search=ORD-SENSITIVE-999', null, itAdminId);
  const searchItems = logsSearchRes.body && logsSearchRes.body.items ? logsSearchRes.body.items : [];
  check('2.5b F1 Security Isolation (Search Filter)', 'crm_admin request with ?search=ORD-SENSITIVE-999 returns 0 items',
    logsSearchRes.status === 200 && searchItems.length === 0,
    `Status: ${logsSearchRes.status}, items: ${searchItems.length}`);

  // F1.3 Authorized Super Admin can still view the full audit trail
  const saAuditRes = await api('GET', '/admin/audit-logs?action=commercial_exception_approved', null, SA);
  const saItems = (saAuditRes.body && saAuditRes.body.items) ? saAuditRes.body.items : (Array.isArray(saAuditRes.body) ? saAuditRes.body : []);
  check('2.5c Super Admin Full Audit Access', 'Authorized Super Admin retrieves commercial exception in full audit log',
    saAuditRes.status === 200 && saItems.some(r => String(r.entity_id) === '999'),
    `Status: ${saAuditRes.status}, found: ${saItems.some(r => String(r.entity_id) === '999')}`);

  // F4 regression: prefixed/suffixed sensitive fields must also be redacted.
  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at)
    VALUES (?, 'role_changed', 'user', 'sensitive-role-test', ?, ?)
  `).run(SA, JSON.stringify({
    role: 'sales_engineer',
    prev_max_discount_pct: 18,
    new_max_discount_pct: 12,
    previous_margin: 7.5,
    audit_note: 'Role updated by an administrator'
  }), Date.now());
  const roleAuditRes = await api('GET', '/it-admin/logs?action=role_changed', null, itAdminId);
  const roleAudit = (roleAuditRes.body.items || []).find(row => row.entity_id === 'sensitive-role-test');
  const redacted = '[REDACTED_CONFIDENTIAL]';
  check('2.5d F4 Sensitive Audit Field Redaction', 'CRM Administrator technical logs redact prefixed commercial fields while preserving safe details',
    roleAuditRes.status === 200 && roleAudit && roleAudit.details.prev_max_discount_pct === redacted &&
      roleAudit.details.new_max_discount_pct === redacted && roleAudit.details.previous_margin === redacted &&
      roleAudit.details.role === 'sales_engineer' && roleAudit.details.audit_note === 'Role updated by an administrator',
    `Status: ${roleAuditRes.status}, found: ${Boolean(roleAudit)}, details: ${JSON.stringify(roleAudit && roleAudit.details)}`);

  const backupsRes = await api('GET', '/it-admin/backups', null, itAdminId);
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): the list is `files`, each with its real check result (no fixed badge).
  check('2.6 Backups Endpoint', 'GET /api/it-admin/backups returns 200 with backup archive listing and real check results', backupsRes.status === 200 && backupsRes.body.success && Array.isArray(backupsRes.body.files)
    && backupsRes.body.files.every((f) => f.verification && ['passed', 'failed', 'not_checked'].includes(f.verification.state)) && backupsRes.body.mirror && typeof backupsRes.body.mirror.state === 'string', `Status: ${backupsRes.status}`);

  const dupRes = await api('GET', '/it-admin/duplicates', null, itAdminId);
  check('2.7 Duplicates Endpoint', 'GET /api/it-admin/duplicates returns candidate duplicate leads', dupRes.status === 200 && dupRes.body.success && Array.isArray(dupRes.body.duplicates), `Status: ${dupRes.status}`);

  const rolesRes = await api('GET', '/it-admin/roles', null, itAdminId);
  check('2.8 Roles Catalog', 'GET /api/it-admin/roles returns role catalog and descriptions', rolesRes.status === 200 && rolesRes.body.success && Array.isArray(rolesRes.body.roles), `Status: ${rolesRes.status}`);

  const branchesRes = await api('GET', '/it-admin/branches', null, itAdminId);
  check('2.9 Branches Catalog', 'GET /api/it-admin/branches returns branch catalog', branchesRes.status === 200 && branchesRes.body.success && Array.isArray(branchesRes.body.branches), `Status: ${branchesRes.status}`);

  // ---------------- 3. Access Control & Non-admin Rejection
  const anonRes = await api('GET', '/it-admin/overview', null, null);
  check('3.1 Unauthenticated Gate', 'Unauthenticated request to /api/it-admin/overview is rejected (401)', anonRes.status === 401, `Status: ${anonRes.status}`);

  const seOverviewRes = await api('GET', '/it-admin/overview', null, SE);
  check('3.2 Non-Admin Rejection', 'sales_engineer is forbidden (403) from accessing /api/it-admin/overview', seOverviewRes.status === 403, `Status: ${seOverviewRes.status}`);

  const seLogsRes = await api('GET', '/it-admin/logs', null, SE);
  check('3.3 Non-Admin Logs Rejection', 'sales_engineer is forbidden (403) from accessing /api/it-admin/logs', seLogsRes.status === 403, `Status: ${seLogsRes.status}`);

  // ---------------- 4. Commercial Separation of Duties (Forbidden to CRM/IT Admin)
  const priceListRes = await api('GET', '/settings/price-list', null, itAdminId);
  let marginsExposed = false;
  if (priceListRes.status === 200) {
    const items = priceListRes.body.items || priceListRes.body || [];
    const testItem = items.find(i => i.product_code === 'TP-IT-01');
    if (testItem && (testItem.purchase_cost || testItem.min_margin_pct)) {
      marginsExposed = true;
    }
  }
  check('4.1 Commercial Separation', 'CRM Administrator cannot view purchase costs or profit margins (403 or masked)', priceListRes.status === 403 || !marginsExposed, `Status: ${priceListRes.status}, marginsExposed=${marginsExposed}`);

  const accountsRes = await api('GET', '/accounts/payments', null, itAdminId);
  check('4.2 Financial Gating', 'CRM Administrator is forbidden (403) from accounts/payments approval operations', accountsRes.status === 403, `Status: ${accountsRes.status}`);

  const towerRes = await api('GET', '/admin/control-centre', null, itAdminId);
  check('4.3 Super Admin Tower Gating', 'CRM Administrator is forbidden (403) from Super Admin executive tower', towerRes.status === 403, `Status: ${towerRes.status}`);

  const approvalMatrixRes = await api('GET', '/admin/approval-matrix', null, itAdminId);
  check('4.4 Approval Matrix Gating', 'CRM Administrator is forbidden (403) from commercial discount approval matrix', approvalMatrixRes.status === 403, `Status: ${approvalMatrixRes.status}`);

  // ---------------- 5. User Lifecycle & Privilege Escalation Prevention
  // 5.1 CRM Admin can provision a standard sales engineer user
  const newStaffRes = await api('POST', '/auth/users', {
    name: 'New Test Engineer',
    email: 'new.eng@technopac.test',
    password: 'TempPassword123#',
    tier: 'sales_engineer',
    role: 'staff',
    access_scope: 'self_leads_only',
    state: 'Karnataka',
    branch: 'Karnataka',
    department: 'Sales',
  }, itAdminId);
  check('5.1 Staff Account Provisioning', 'CRM Administrator provisions a sales engineer account', newStaffRes.status === 201 && newStaffRes.body.employee_code, `Status: ${newStaffRes.status}`);
  const staffId = newStaffRes.body ? newStaffRes.body.id : null;

  // 5.2 CRM Admin CANNOT provision a super_admin user
  const escalateSuperAdminRes = await api('POST', '/auth/users', {
    name: 'Rogue Super Admin',
    email: 'rogue.sa@technopac.test',
    password: 'RoguePassword123#',
    tier: 'super_admin',
    role: 'admin',
    access_scope: 'all_india',
  }, itAdminId);
  check('5.2 Privilege Escalation Guard (Super Admin)', 'CRM Administrator CANNOT provision a super_admin account', escalateSuperAdminRes.status === 403, `Status: ${escalateSuperAdminRes.status}`);

  // 5.3 CRM Admin CANNOT assign role: 'admin'
  const escalateRoleAdminRes = await api('POST', '/auth/users', {
    name: 'Rogue Admin Role',
    email: 'rogue.role@technopac.test',
    password: 'RoguePassword123#',
    tier: 'sales_engineer',
    role: 'admin',
  }, itAdminId);
  check('5.3 Privilege Escalation Guard (Role Admin)', 'CRM Administrator CANNOT provision a user with role=admin', escalateRoleAdminRes.status === 403, `Status: ${escalateRoleAdminRes.status}`);

  // 5.4 CRM Admin CANNOT modify or deactivate Super Admin
  const modifySaRes = await api('PATCH', `/auth/users/${SA}`, {
    account_status: 'suspended',
  }, itAdminId);
  check('5.4 Super Admin Protection', 'CRM Administrator CANNOT suspend or modify Super Admin accounts', modifySaRes.status === 403, `Status: ${modifySaRes.status}`);

  // 5.5 CRM Admin CAN deactivate standard staff
  if (staffId) {
    const suspendStaffRes = await api('PATCH', `/auth/users/${staffId}`, {
      account_status: 'suspended',
    }, itAdminId);
    check('5.5 Staff Suspension', 'CRM Administrator can suspend standard staff accounts', suspendStaffRes.status === 200, `Status: ${suspendStaffRes.status}`);
  }

  // ---------------- 6. Zero Plaintext Secrets Security Verification
  const intCatalog = integrationsRes.body.integrations || [];
  let secretLeaked = false;
  let maskedVerified = intCatalog.length > 0;
  for (const item of intCatalog) {
    const jsonStr = JSON.stringify(item).toLowerCase();
    // Check that raw keys, secrets or password values are never present
    if (jsonStr.includes('waf_') || jsonStr.includes('password_hash') || jsonStr.includes('enc:v1:')) {
      secretLeaked = true;
    }
    // Verify secrets_masked exists and contains only masked indicators
    if (item.secrets_masked) {
      for (const [secKey, secVal] of Object.entries(item.secrets_masked)) {
        if (!secVal.includes('configured') && !secVal.includes('disabled') && !secVal.includes('active') && !secVal.includes('not set')) {
          secretLeaked = true;
        }
      }
    }
  }
  check('6.1 Secret Masking', 'Integration statuses are masked as configured/not configured without secret exposure', !secretLeaked && maskedVerified, `Integrations count: ${intCatalog.length}`);

  // ---------------- 7. Maintenance Announcements & Notes
  const createNoteRes = await api('POST', '/it-admin/notes', {
    title: 'Scheduled Server Maintenance Window',
    category: 'maintenance',
    content: 'Database index rebuild and vacuum scheduled on Sunday 02:00 AM IST.',
    is_pinned: 1,
  }, itAdminId);
  check('7.1 Operational Notes Creation', 'CRM Administrator can post operational notices', createNoteRes.status === 201 && createNoteRes.body.note, `Status: ${createNoteRes.status}`);

  const getNotesRes = await api('GET', '/it-admin/notes', null, itAdminId);
  const notes = getNotesRes.body.notes || [];
  const foundNote = notes.find(n => n.title === 'Scheduled Server Maintenance Window');
  check('7.2 Operational Notes Listing', 'Operational notice persists in audit table', Boolean(foundNote), `Notes count: ${notes.length}`);

  // ---------------- 8. Frontend Assets & index.html Verification
  const cssPath = path.join(__dirname, '..', 'public', 'css', 'it-admin.css');
  const jsPath = path.join(__dirname, '..', 'public', 'js', 'it-admin.js');
  const indexPath = path.join(__dirname, '..', 'public', 'index.html');

  const cssExists = fs.existsSync(cssPath) && fs.statSync(cssPath).size > 500;
  const jsExists = fs.existsSync(jsPath) && fs.statSync(jsPath).size > 5000;
  const itAdminJsContent = fs.readFileSync(jsPath, 'utf8');
  const sharedTemporaryPasswordsRemoved = !itAdminJsContent.includes('Technopac@2026')
    && !itAdminJsContent.includes('ResetPass@2026')
    && (itAdminJsContent.match(/autocomplete="new-password"/g) || []).length >= 2;
  const indexContent = fs.readFileSync(indexPath, 'utf8');

  const appJsPath = path.join(__dirname, '..', 'public', 'js', 'app.js');
  const appJsContent = fs.readFileSync(appJsPath, 'utf8');

  const indexHasCss = indexContent.includes('css/it-admin.css');
  const indexHasJs = indexContent.includes('js/it-admin.js');
  const indexHasNav = indexContent.includes('id="navItAdmin"');
  const indexNoDuplicateTab = !indexContent.includes('id="tabItAdmin"');
  const indexHasRoot = indexContent.includes('id="itAdminRoot"');
  const appJsHasTitle = appJsContent.includes("itadmin: 'CRM & IT Administration'");
  const appJsWiresItAdmin = appJsContent.includes("btn.dataset.view==='itadmin'");

  check('8.1 Frontend CSS Asset', 'public/css/it-admin.css exists and is populated (>500B)', cssExists);
  check('8.2 Frontend JS Asset', 'public/js/it-admin.js exists and is populated (>5KB)', jsExists);
  check('8.2a No Shared Temporary Password Defaults', 'Create and reset password forms require unique operator-supplied passwords', sharedTemporaryPasswordsRemoved);
  check('8.3 index.html CSS link', 'public/index.html includes it-admin.css', indexHasCss);
  check('8.4 index.html JS script', 'public/index.html includes it-admin.js', indexHasJs);
  check('8.5 index.html Nav Element', 'public/index.html includes navItAdmin button in navigation rail', indexHasNav);
  check('8.6 No Duplicate in Top Nav', 'Top navigation has no duplicate tabItAdmin button', indexNoDuplicateTab);
  check('8.7 index.html Root Container', 'public/index.html includes itAdminRoot container', indexHasRoot);
  check('8.8 app.js Title Map', 'app.js titleMap maps itadmin to CRM & IT Administration', appJsHasTitle);
  check('8.9 app.js View Switching', 'app.js wires itadmin view switching to initItAdminPanel', appJsWiresItAdmin);

  // ---------------- 9. Distinct Workspace Access & RBAC Separation Verification
  // 9.1 Super Admin accesses both Super Admin tower and IT Admin workspace
  const saTowerRes = await api('GET', '/admin/control-centre', null, SA);
  const saItRes = await api('GET', '/it-admin/overview', null, SA);
  check('9.1 Super Admin Dual Workspace', 'Super Admin accesses Super Admin Tower (200) AND IT Admin workspace (200)', saTowerRes.status === 200 && saItRes.status === 200, `Tower: ${saTowerRes.status}, IT Admin: ${saItRes.status}`);

  // 9.2 CRM Admin accesses IT Admin workspace but is forbidden from Super Admin tower
  const itTowerRes = await api('GET', '/admin/control-centre', null, itAdminId);
  const itOverviewRes = await api('GET', '/it-admin/overview', null, itAdminId);
  check('9.2 CRM Admin Segregation', 'CRM Admin accesses IT Admin (200) but is forbidden from Super Admin Tower (403)', itOverviewRes.status === 200 && itTowerRes.status === 403, `Tower: ${itTowerRes.status}, IT Admin: ${itOverviewRes.status}`);

  // 9.3 Regular Staff (Sales Engineer) is forbidden from both workspaces
  const seTowerRes = await api('GET', '/admin/control-centre', null, SE);
  const seItRes = await api('GET', '/it-admin/overview', null, SE);
  check('9.3 Non-Admin Complete Isolation', 'Sales Engineer is forbidden from Super Admin Tower (403) AND IT Admin (403)', seTowerRes.status === 403 && seItRes.status === 403, `Tower: ${seTowerRes.status}, IT Admin: ${seItRes.status}`);

  // Summary
  const passed = results.filter(Boolean).length;
  const total = results.length;
  console.log(`\n========================================`);
  console.log(`CRM & IT Administrator Panel Verification: ${passed}/${total} checks passed (${total - passed} failed)`);
  console.log(`========================================\n`);

  if (server && server.stop) {
    await server.stop();
  }

  process.exit(passed === total ? 0 : 1);
}

run().catch(async (err) => {
  console.error('Fatal test error:', err);
  if (server && server.stop) await server.stop();
  process.exit(1);
});
