'use strict';

/**
 * Super Admin acceptance suite: "TECHNOPAC CRM - User access, role permissions, discount approval and
 * workflow requirements". Each check names the section it verifies. Isolated database; real API.
 * A failing check is a gap against the document, not a test to be bent to pass.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-requirements', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(section, name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: [${section}] ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const lastAudit = (action) => db.prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT 1').get(action);

async function run() {
  const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA; const ACC = users.accounts;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  const lead = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,'Website','X','assigned',?,?)`);
  lead.run('ENQ-SA-KA', 'KA Buyer', 'KA Foods', '9876500001', 'ka@foods.test', 'Karnataka', 'Bengaluru', 'Karnataka', SE, Date.now());
  lead.run('ENQ-SA-TN', 'TN Buyer', 'TN Foods', '9876500002', 'tn@foods.test', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', users.priya, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('SA-PP-1','SA Pouch Packer','Packaging Machinery',1000000,500000,10,18,1,?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- 2.1 company-wide visibility
  const ul = await api('GET', '/auth/users', null, SA);
  check('2.1', 'Super Admin sees every user account', ul.status === 200 && ul.body.length >= 21, `${ul.status} n=${ul.body && ul.body.length}`);
  const leads = await api('GET', '/leads', null, SA);
  const leadIds = (Array.isArray(leads.body) ? leads.body : (leads.body.leads || leads.body.items || [])).map((l) => l.id);
  check('2.1', 'Super Admin sees leads of every state', leadIds.includes('ENQ-SA-KA') && leadIds.includes('ENQ-SA-TN'), JSON.stringify(leadIds.slice(0, 5)));
  const views = await Promise.all(['/orders', '/amc', '/service-complaints', '/dealers', '/admin/overview', '/admin/system-health'].map((r) => api('GET', r, null, SA)));
  check('2.1', 'Super Admin opens orders, AMC, service, dealers, overview and system health', views.every((v) => v.status === 200), views.map((v) => v.status).join(' '));
  const plSA = await api('GET', '/settings/price-list', null, SA);
  const item = (plSA.body.items || plSA.body || []).find ? (plSA.body.items || plSA.body).find((i) => i.product_code === 'SA-PP-1') : null;
  check('2.1', 'Super Admin sees purchase cost and margin on the price list', item && Number(item.purchase_cost) === 500000, JSON.stringify(item && { cost: item.purchase_cost }));

  // ---------------- 2.1 / 5 user lifecycle
  const crmAdmin = await api('POST', '/auth/users', { name: 'IT Admin', email: 'it.admin@technopac.test', password: 'Temp#Pass2026x', tier: 'crm_admin', role: 'staff', access_scope: 'all_india', department: 'IT' }, SA);
  check('2.1 / 5', 'Super Admin creates a user: active, unique employee ID, must change password', crmAdmin.status === 201 && crmAdmin.body.employee_code && db.prepare('SELECT must_change_password FROM users WHERE id = ?').get(crmAdmin.body.id).must_change_password === 1, `${crmAdmin.status} ${crmAdmin.body && crmAdmin.body.employee_code}`);
  const itId = crmAdmin.body.id; db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(itId);
  const dup = await api('POST', '/auth/users', { name: 'X', email: 'IT.ADMIN@technopac.test', password: 'Temp#Pass2026x', tier: 'sales_engineer' }, SA);
  check('5', 'login (email) is unique', dup.status === 409, `${dup.status}`);
  const susp = await api('PATCH', `/auth/users/${SE}`, { account_status: 'suspended' }, SA);
  const suspended = await fetch(`${server.baseUrl}/api/leads`, { headers: { Cookie: `tp_token=${tokenFor(SE)}` } });
  check('5 / 7.7', 'suspending an account takes effect immediately on its open session', susp.status === 200 && [401, 403].includes(suspended.status) && lastAudit('suspended'), `${susp.status} session=${suspended.status}`);
  const react = await api('PATCH', `/auth/users/${SE}`, { account_status: 'active' }, SA);
  check('2.1', 'Super Admin reactivates the account (audited)', react.status === 200 && lastAudit('reactivated') && db.prepare('SELECT is_active FROM users WHERE id = ?').get(SE).is_active === 1, `${react.status}`);
  const selfOff = await api('PATCH', `/auth/users/${SA}`, { account_status: 'deactivated' }, SA);
  check('2.1', 'the last active Super Admin cannot be deactivated', selfOff.status === 400 || selfOff.status === 409, `${selfOff.status}`);

  // ---------------- 2.2 CRM / IT administrator limits
  const itMargin = await api('GET', '/settings/price-list', null, itId);
  const itItem = itMargin.status === 200 ? (itMargin.body.items || itMargin.body).find((i) => i.product_code === 'SA-PP-1') : null;
  check('2.2', 'CRM Administrator gets no confidential purchase cost / margin', itMargin.status === 403 || (itItem && (itItem.purchase_cost === null || itItem.purchase_cost === undefined)), `${itMargin.status} ${JSON.stringify(itItem && { cost: itItem.purchase_cost })}`);
  const itSA = await api('POST', '/auth/users', { name: 'Y', email: 'y@technopac.test', password: 'Temp#Pass2026x', tier: 'super_admin', role: 'admin' }, itId);
  check('2.2', 'CRM Administrator cannot create a Super Admin', itSA.status === 403, `${itSA.status}`);
  const itMatrix = await api('PUT', '/settings/rbac-matrix', { matrix: { crm_admin: { price_list_margins: ['V', 'E'] }, sales_engineer: { discount_approvals: ['V', 'A'] } } }, itId);
  check('2.2', 'CRM Administrator cannot raise its own rights or grant commercial permissions (ignored)', itMatrix.status === 200 && (itMatrix.body.ignored || []).includes('crm_admin.price_list_margins') && (itMatrix.body.ignored || []).includes('sales_engineer.discount_approvals'), JSON.stringify(itMatrix.body && itMatrix.body.ignored));
  const itAudit = await api('GET', '/auth/audit-logs', null, itId);
  check('2.2', 'CRM Administrator cannot read the full audit trail', [401, 403].includes(itAudit.status), `${itAudit.status}`);

  // ---------------- 2.1 / 4 / 9 permission matrix is editable and enforced
  const before = await api('GET', '/settings/rbac-matrix', null, SA);
  const hadView = (before.body.matrix.sales_engineer.dealer_management || []).includes('V');
  const off = await api('PUT', '/settings/rbac-matrix', { matrix: { sales_engineer: { dealer_management: [] } } }, SA);
  const seDealers = await api('GET', '/dealers', null, SE);
  check('4 / 9', 'a matrix change by the Super Admin takes effect without code changes (dealer view removed -> 403)', off.status === 200 && seDealers.status === 403, `put=${off.status} dealers=${seDealers.status} hadView=${hadView}`);
  const aud = lastAudit('rbac_permission_matrix_updated');
  check('2.1', 'the matrix change is audited with before and after', aud && /dealer_management/.test(aud.details || ''), '');
  await api('PUT', '/settings/rbac-matrix', { matrix: { sales_engineer: { dealer_management: before.body.matrix.sales_engineer.dealer_management } } }, SA);
  const seUsers = await api('GET', '/auth/users', null, SE);
  check('4', 'User and role management: Sales Engineer has no access (403)', seUsers.status === 403, `${seUsers.status}`);
  const accMatrixAcc = await api('GET', '/accounts/orders', null, SE);
  check('4 / 7.3', 'Accounts and payments: Sales Engineer cannot open the accounts ledger', [401, 403].includes(accMatrixAcc.status), `${accMatrixAcc.status}`);
  const accOff = await api('PUT', '/settings/rbac-matrix', { matrix: { accounts: { accounts_payments: [] } } }, SA);
  const accAfter = await api('GET', '/accounts/orders', null, ACC);
  check('4 / 9', 'Accounts and payments follows the matrix (Accounts view removed -> 403)', accOff.status === 200 && accAfter.status === 403, `accounts=${accAfter.status}`);
  await api('PUT', '/settings/rbac-matrix', { matrix: { accounts: { accounts_payments: before.body.matrix.accounts.accounts_payments } } }, SA);
  const hrOff = await api('PUT', '/settings/rbac-matrix', { matrix: { branch_head: { hr_attendance: [] } } }, SA);
  const hrAfter = await api('GET', `/attendance/history?user_id=${SE}`, null, BH);
  check('4 / 9', 'HR and attendance follows the matrix (Branch Head team attendance removed -> 403)', hrOff.status === 200 && hrAfter.status === 403, `history=${hrAfter.status}`);
  await api('PUT', '/settings/rbac-matrix', { matrix: { branch_head: { hr_attendance: before.body.matrix.branch_head.hr_attendance } } }, SA);
  const repOff = await api('PUT', '/settings/rbac-matrix', { matrix: { branch_head: { dashboards_reports: [] } } }, SA);
  const repAfter = await api('GET', '/reports/summary', null, BH);
  check('4 / 9', 'Dashboards and reports follow the matrix (Branch Head reports removed -> 403)', repOff.status === 200 && repAfter.status === 403, `reports=${repAfter.status}`);
  await api('PUT', '/settings/rbac-matrix', { matrix: { branch_head: { dashboards_reports: before.body.matrix.branch_head.dashboards_reports } } }, SA);

  // ---------------- 3.1 discount approval settings are validated
  const good = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', product_category: 'Packaging Machinery', max_discount_pct: 2, next_approver_tier: 'branch_head', next_approver_max_pct: 5, further_escalation_tier: 'state_head', final_approver_tier: 'super_admin', effective_from: today() }, SA);
  check('3.1', 'Super Admin saves a discount rule for a role and product category (audited)', good.status === 201 && lastAudit('discount_policy_created'), `${good.status}`);
  const badRole = await api('POST', '/settings/discount-policies', { role_tier: 'sales_enginer', max_discount_pct: 2 }, SA);
  const badPct = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', max_discount_pct: 'abc' }, SA);
  const badChain = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', max_discount_pct: 6, next_approver_tier: 'branch_head', next_approver_max_pct: 5 }, SA);
  const badUser = await api('POST', '/settings/discount-policies', { user_id: 999999, max_discount_pct: 2 }, SA);
  const badDate = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', max_discount_pct: 2, effective_from: '2026-02-30' }, SA);
  check('3.1', 'an unknown role is refused (400)', badRole.status === 400, `${badRole.status}`);
  check('3.1', 'a non-numeric discount percentage is refused, not saved as 0 (400)', badPct.status === 400, `${badPct.status}`);
  check('3.2', 'the next authority\'s limit must be at least the user\'s own limit (maximum total discount rises by level) (400)', badChain.status === 400, `${badChain.status}`);
  check('3.1', 'an employee rule for a non-existent employee is refused (400)', badUser.status === 400, `${badUser.status}`);
  check('3.1', 'an invalid effective date is refused (400)', badDate.status === 400, `${badDate.status}`);
  const clash = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', product_category: 'Packaging Machinery', max_discount_pct: 3, next_approver_tier: 'branch_head', next_approver_max_pct: 5, effective_from: today() }, SA);
  check('3.1', 'a second active rule for exactly the same role / category / branch / transaction type and date is refused (409)', clash.status === 409, `${clash.status}`);
  const bhPol = await api('POST', '/settings/discount-policies', { role_tier: 'sales_engineer', max_discount_pct: 2 }, BH);
  check('3.1', 'only the Super Admin edits discount policies (Branch Head 403)', bhPol.status === 403, `${bhPol.status}`);

  // ---------------- 2.1 / 3.3 Super Admin final authority with mandatory reason
  const q = await api('POST', '/quotations', { lead_id: 'ENQ-SA-KA', item: 'SA Pouch Packer', items: [{ item_name: 'SA Pouch Packer', product_code: 'SA-PP-1', quantity: 1 }], discount_pct: 12, discount_reason: 'Strategic key account' }, SE);
  check('3.4', 'a 12% discount routes to the final authority (Super Admin)', q.status === 201 && q.body.required_approver_tier === 'super_admin', `${q.status} ${q.body && q.body.required_approver_tier}`);
  const noReason = await api('POST', `/quotations/${q.body.id}/discount-decision`, { action: 'approved' }, SA);
  const withReason = await api('POST', `/quotations/${q.body.id}/discount-decision`, { action: 'approved', reason: 'Approved for a strategic account; board note 14' }, SA);
  check('2.1', 'a Super Admin approval above all configured limits needs a written reason (400 without, 200 with)', noReason.status === 400 && withReason.status === 200, `${noReason.status} ${withReason.status}`);
  const hist = db.prepare("SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approved' ORDER BY id DESC LIMIT 1").get(q.body.id);
  check('3.3 step 6', 'the approval records approver, time, reason and approved %', hist && hist.actor_id === SA && /strategic/i.test(hist.remarks || hist.reason || hist.comments || '') && Number(hist.approved_discount_pct) === 12, JSON.stringify(hist && { by: hist.actor_id, pct: hist.approved_discount_pct }));

  // ---------------- 7.9 / 2.1 audit trail for the Super Admin
  const al = await api('GET', '/admin/audit-logs?action=rbac_permission_matrix_updated&limit=5', null, SA);
  check('7.9', 'the audit trail can be filtered by action (matrix changes only)', al.status === 200 && Array.isArray(al.body.items) && al.body.items.length >= 1 && al.body.items.every((a) => a.action === 'rbac_permission_matrix_updated'), `${al.status}`);
  const alUser = await api('GET', `/admin/audit-logs?actor_id=${SA}&date_from=${today()}&date_to=${today()}`, null, SA);
  check('7.9', 'the audit trail can be filtered by person and date, with a total for paging', alUser.status === 200 && typeof alUser.body.total === 'number' && alUser.body.items.every((a) => a.actor_id === SA), `${alUser.status} total=${alUser.body && alUser.body.total}`);
  const alCsv = await fetch(`${server.baseUrl}/api/admin/audit-logs/export?date_from=${today()}`, { headers: { Cookie: `tp_token=${tokenFor(SA)}` } });
  check('7.4 / 7.9', 'the audit trail exports to CSV, and the export itself is audited', alCsv.status === 200 && /text\/csv/.test(alCsv.headers.get('content-type') || '') && !!lastAudit('audit_log_exported'), `${alCsv.status}`);
  const alBh = await api('GET', '/admin/audit-logs', null, BH);
  check('7.9', 'only the Super Admin reads the full audit trail (Branch Head 403)', alBh.status === 403, `${alBh.status}`);
}

run().catch((err) => check('harness', 'execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
