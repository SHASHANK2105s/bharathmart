'use strict';

/**
 * Permission matrix editor in a real browser (headless Chrome over CDP; same harness as
 * quotation-share-link-browser.test.js). Super Admin unticks a module's boxes on Setup > Users &
 * Roles and presses Save; the change must persist and take effect on the real endpoint, then
 * ticking them again restores access. CRM Admin's commercial grant is reported as ignored.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'permission-matrix-editor-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { DEFAULT_PERMISSION_MATRIX } = require('../services/rbac-discount-engine');

const LEAD_ID = 'ENQ-PMB-0001';
db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
  VALUES (?, 'PMB Customer', 'PMB Foods', '9876504444', 'Karnataka', 'Karnataka', 'Website', 'Packing Machine', 'assigned', ?, ?)`).run(LEAD_ID, users.rajesh, Date.now());
const crmAdminId = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at)
  VALUES ('PMB CRM Admin','pmb-crm-admin@example.invalid','x','staff','crm_admin','all_india',1,0,?)`).run(Date.now()).lastInsertRowid);

let ws;
let chrome;
let server;
let nextId = 0;
const pending = new Map();
const consoleErrors = [];
const failedRequests = [];
const results = [];
let phase = 'setup';

function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
const effective = () => {
  const r = db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get();
  const saved = r ? JSON.parse(r.value) : {};
  return (tier, mod) => (saved[tier] && saved[tier][mod]) || DEFAULT_PERMISSION_MATRIX[tier][mod] || [];
};
async function seTechnicalData() {
  const res = await fetch(`${server.baseUrl}/api/leads/${LEAD_ID}/technical-data`, { headers: { Cookie: `tp_token=${tokenFor(users.rajesh)}` } });
  let body = null; try { body = await res.json(); } catch (_) {}
  return { status: res.status, module: body && body.module };
}

async function openUsersPanel(userId) {
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  // Wait for the first load to finish before opening Setup: a click made while the CRM is still loading was undone when
  // the load finished and showed Home (6 Nov 2026: the cause of the intermittent "Timed out waiting for admin view").
  await waitFor(() => evaluate(`typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true`), 'first load complete', 30000);
  await waitFor(() => evaluate(`(() => { if (document.querySelector('.view.active')?.id === 'view-admin') return true; document.getElementById('navAdmin').click(); return false; })()`), 'admin view');
  await evaluate(`switchSetupPanel('setup-panel-users')`);
  await waitFor(() => evaluate(`document.querySelectorAll('#rbacMatrixBody tr').length >= 22 && !!document.querySelector('#rbacRoleSelect option[value="sales_engineer"]')`), 'matrix rendered');
  await evaluate(`(() => { const s = document.getElementById('rbacRoleSelect'); s.value = 'sales_engineer'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#rbacMatrixBody .rbac-perm-chk[data-module="technical_data"][data-action="V"]')`), 'sales_engineer rows');
}
async function setBoxes(mod, actions, checked) {
  await evaluate(`(() => { for (const a of ${JSON.stringify(actions)}) {
    const el = document.querySelector('#rbacMatrixBody .rbac-perm-chk[data-module="${mod}"][data-action="' + a + '"]');
    if (el && el.checked !== ${checked}) el.click();
  } })()`);
}
async function save() {
  await evaluate(`document.getElementById('toastWrap').innerHTML = ''`);
  await evaluate(`document.querySelector('button[onclick="saveSelectedRoleMatrix()"]').click()`);
  // Wait for the save's own toast; other screens (e.g. the CRM Admin home, SP-22c) can raise unrelated toasts.
  return waitFor(() => evaluate(`(() => { const t = (document.getElementById('toastWrap').textContent || '').trim(); return /Saved|ignored|Could not save/.test(t) ? t : ''; })()`), 'save toast');
}

async function run() {
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      consoleErrors.push(`[${phase}] ${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    } else if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(`[${phase}] uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    } else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */) {
      failedRequests.push(`[${phase}] ${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
    }
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)

  // Super Admin: the panel renders real role codes and module labels.
  phase = 'super_admin';
  await openUsersPanel(users.admin);
  const rendered = await evaluate(`({ roles: [...document.querySelectorAll('#rbacRoleSelect option')].map((o) => o.value), rows: document.querySelectorAll('#rbacMatrixBody tr').length, firstLabel: document.querySelector('#rbacMatrixBody tr td')?.textContent.trim(), tdV: document.querySelector('#rbacMatrixBody .rbac-perm-chk[data-module="technical_data"][data-action="V"]').checked })`);
  check('editor renders role codes, 32 module rows (5 Dec 2026: + scheduled delivery and the three incentive -> payroll rights; 3 Dec 2026: + Change Enquiry Stage, Vendor financials, Stock valuation, Service Engineer Assignment; 5 Dec 2026: + Payment verification, Order financial clearance, Release order to production) with labels, and current permissions',
    rendered.roles.includes('sales_engineer') && rendered.roles.includes('branch_head') && rendered.rows === 32 && rendered.firstLabel === 'Enquiries and Leads' && rendered.tdV === true,
    `roles=${rendered.roles.length} rows=${rendered.rows} first="${rendered.firstLabel}" technical_data.V=${rendered.tdV}`);

  const before = await seTechnicalData();
  check('baseline: Sales Engineer can read technical data', before.status === 200, `status=${before.status}`);

  await setBoxes('technical_data', ['V', 'C', 'E'], false);
  const toast1 = await save();
  check('Super Admin unticks Technical Data for Sales Engineer and saves', toast1.includes('Saved module permissions for sales_engineer') && effective()('sales_engineer', 'technical_data').length === 0,
    `toast="${toast1}" saved=${JSON.stringify(effective()('sales_engineer', 'technical_data'))}`);
  const denied = await seTechnicalData();
  check('the saved change takes effect: Sales Engineer is denied by the matrix', denied.status === 403 && denied.module === 'technical_data', `status=${denied.status} module=${denied.module}`);

  await openUsersPanel(users.admin);
  const reloaded = await evaluate(`document.querySelector('#rbacMatrixBody .rbac-perm-chk[data-module="technical_data"][data-action="V"]').checked`);
  check('after reload the editor shows the saved (unticked) state', reloaded === false, `technical_data.V checked=${reloaded}`);
  await setBoxes('technical_data', ['V', 'C', 'E'], true);
  const toast2 = await save();
  const restored = await seTechnicalData();
  check('ticking again and saving restores access', toast2.includes('Saved module permissions') && restored.status === 200
    && JSON.stringify(effective()('sales_engineer', 'technical_data')) === JSON.stringify(DEFAULT_PERMISSION_MATRIX.sales_engineer.technical_data),
    `status=${restored.status} saved=${JSON.stringify(effective()('sales_engineer', 'technical_data'))}`);

  // CRM Admin: a commercial grant is refused and the screen says so.
  phase = 'crm_admin';
  await openUsersPanel(crmAdminId);
  await setBoxes('discount_approvals', ['A'], true);
  const toast3 = await save();
  check('CRM Admin granting Approve on discount approvals: screen reports it as ignored, nothing saved',
    toast3.includes('ignored') && toast3.includes('sales_engineer.discount_approvals') && !effective()('sales_engineer', 'discount_approvals').includes('A'),
    `toast="${toast3}" saved=${JSON.stringify(effective()('sales_engineer', 'discount_approvals'))}`);

  console.log(`[browser] console errors/warnings: ${JSON.stringify(consoleErrors)}`);
  console.log(`[browser] 4xx/5xx responses: ${JSON.stringify(failedRequests)}`);
  const saProblems = [...consoleErrors, ...failedRequests].filter((x) => x.startsWith('[super_admin]'));
  const settingsFailures = failedRequests.filter((x) => x.includes('/api/settings'));
  check('Super Admin session: no console errors, warnings or failed requests', saProblems.length === 0, JSON.stringify(saProblems));
  check('no failed /api/settings requests in any session (editor load and save)', settingsFailures.length === 0, JSON.stringify(settingsFailures));
  const crmDash = failedRequests.filter((x) => x.startsWith('[crm_admin]') && !x.includes('/api/settings'));
  if (crmDash.length) console.log(`[finding] CRM Admin landing page requests ${crmDash.length} endpoints its role is refused (403), e.g. ${crmDash.slice(0, 3).join(', ')} - not part of the matrix editor`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
