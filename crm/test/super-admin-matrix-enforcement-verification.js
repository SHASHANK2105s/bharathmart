'use strict';

/**
 * Super Admin audit, item 3: the permission matrix is enforced on the server for the audited modules
 * (HR & attendance, Accounts & payments, Dashboards & reports, price list, user management, order
 * confirmation, production and dispatch). For each module a role that has the right is called, the
 * Super Admin removes that one cell in Setup, the same call must now be refused (403), and the cell is
 * restored. Calls on a non-existent order (id 999999) show the gate: with the right the handler answers
 * 404 "not found"; without it the matrix gate answers 403 before the handler runs.
 * Isolated database and server only (tb.setup isolate:true).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-matrix-enforcement', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function setCell(tier, moduleKey, actions) {
  const r = await api('PUT', '/settings/rbac-matrix', { matrix: { [tier]: { [moduleKey]: actions } } }, users.admin);
  if (r.status !== 200) throw new Error(`matrix update ${tier}.${moduleKey} -> ${r.status}`);
}
async function cell(tier, moduleKey) {
  const r = await api('GET', '/settings/rbac-matrix', null, users.admin);
  return [...((r.body.matrix[tier] || {})[moduleKey] || [])];
}

/** Calls `probe` with the cell as it is, with `revoked` actions removed, then restores the cell. */
async function enforced(label, tier, moduleKey, revoked, probe, okStatuses) {
  const original = await cell(tier, moduleKey);
  const withRight = await probe();
  await setCell(tier, moduleKey, original.filter((a) => !revoked.includes(a)));
  const without = await probe();
  await setCell(tier, moduleKey, original);
  const restored = await probe();
  check(`${label}: allowed with ${tier}.${moduleKey} ${revoked.join('/')}, refused (403) once removed, allowed again when restored`,
    okStatuses.includes(withRight.status) && without.status === 403 && okStatuses.includes(restored.status),
    `with=${withRight.status} without=${without.status} restored=${restored.status} cell=${original.join('')}`);
}

async function run() {
  const hrAdmin = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Matrix HR Admin', 'matrix.hr@technopac.test', 'x', 'staff', 'hr_admin', 'all_india', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  const crmAdmin = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Matrix CRM Admin', 'matrix.crm@technopac.test', 'x', 'staff', 'crm_admin', 'all_india', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('PM-ENF-1', 'Matrix Probe Machine', 'Packaging Machinery', 100000, 61000, 10, 18, 1, ?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // HR & attendance (attendance routes follow the matrix; HRMS portal: see audit doc G6).
  await enforced('Attendance (today)', 'sales_engineer', 'hr_attendance', ['V'], () => api('GET', '/attendance/today', null, users.seKA), [200]);
  // Accounts & payments.
  await enforced('Accounts overview', 'accounts', 'accounts_payments', ['V'], () => api('GET', '/accounts/overview', null, users.accounts), [200]);
  await enforced('Collections verification queue', 'accounts', 'accounts_payments', ['V'], () => api('GET', '/collections/verification-queue', null, users.accounts), [200]);
  // Dashboards & reports.
  await enforced('Executive report', 'branch_head', 'dashboards_reports', ['V'], () => api('GET', '/reports/executive', null, users.bhKA), [200]);
  await enforced('Branch performance report', 'sales_engineer', 'dashboards_reports', ['V'], () => api('GET', '/reports/branch-performance', null, users.seKA), [200]);
  // Price list (product master + price list / margins).
  await enforced('Price list read (price/margin module)', 'sales_engineer', 'price_list_margins', ['V'], () => api('GET', '/settings/price-list', null, users.seKA), [200]);
  await enforced('Price list read (product master)', 'sales_engineer', 'product_master', ['V'], () => api('GET', '/settings/price-list', null, users.seKA), [200]);
  const sePrice = await api('GET', '/settings/price-list', null, users.seKA);
  const seItem = sePrice.status === 200 ? (sePrice.body.items || sePrice.body).find((i) => i.product_code === 'PM-ENF-1') : null;
  check('Price list: a Sales Engineer sees the item but no purchase cost or margin (doc 7.3)',
    seItem && (seItem.purchase_cost === null || seItem.purchase_cost === undefined) && (seItem.margin_pct === null || seItem.margin_pct === undefined),
    JSON.stringify(seItem && { cost: seItem.purchase_cost, margin: seItem.margin_pct }));
  // User management.
  await enforced('User list (HR Admin)', 'hr_admin', 'user_role_management', ['V'], () => api('GET', '/auth/users', null, hrAdmin), [200]);
  await enforced('User edit (CRM Admin, unknown user)', 'crm_admin', 'user_role_management', ['E'], () => api('PATCH', '/auth/users/999999', { name: 'x' }, crmAdmin), [404]);
  const crmCreateOff = await (async () => { const o = await cell('crm_admin', 'user_role_management'); await setCell('crm_admin', 'user_role_management', o.filter((a) => a !== 'C')); const r = await api('POST', '/auth/users', { name: 'Probe', email: 'probe.user@technopac.test', password: 'Temp#Pass2026x' }, crmAdmin); await setCell('crm_admin', 'user_role_management', o); return r; })();
  check('User create (CRM Admin) is refused without user-management "C"', crmCreateOff.status === 403 && !db.prepare("SELECT id FROM users WHERE email = 'probe.user@technopac.test'").get(), `${crmCreateOff.status}`);
  // Orders, production and dispatch (non-existent order: 404 = passed the gate, 403 = refused by the matrix).
  await enforced('Order confirmation (Branch Head)', 'branch_head', 'order_management', ['A'], () => api('POST', '/orders/999999/confirm', {}, users.bhKA), [404]);
  await enforced('Production queue (Production)', 'production', 'production_qc', ['V'], () => api('GET', '/orders/production-queue', null, users.production), [200]);
  await enforced('Dispatch record (Branch Head)', 'branch_head', 'dispatch_installation', ['E', 'A'], () => api('PATCH', '/orders/999999/dispatch', {}, users.bhKA), [404]);
  // 5 Dec 2026 (owner): the production release is its own right (Release order to production, Approve).
  await enforced('Stage move to Production & Dispatch (Production)', 'production', 'production_release', ['A'], () => api('PATCH', '/orders/999999', { stage: 'Production & Dispatch' }, users.production), [404]);

  // A matrix change is audited.
  const audited = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'rbac_permission_matrix_updated'").get().n;
  check('every matrix change in this suite is in the audit trail', audited >= 26, `${audited}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
