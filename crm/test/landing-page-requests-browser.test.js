'use strict';

/**
 * SP-22c: the landing page must not request data the role is refused. Headless Chrome over CDP.
 * Asserted (Sales Engineer panel scope): inside sales, Sales Engineer, Branch Head, Sales Head and
 * Sales Director (the approvers) - 0 failed
 * requests (HTTP >= 400) and 0 console errors/warnings after the page settles.
 * Reported only (outside the panel scope, not fixed here): the other roles listed in REPORT_ONLY.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'landing-page-requests-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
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
function addUser(name, tier, scope, state) {
  return Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(name, `${tier}.landing@example.invalid`, 'x', 'staff', tier, scope, state, state, Date.now()).lastInsertRowid);
}

async function landing(userId) {
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: 'about:blank' });
  await new Promise((r) => setTimeout(r, 300));
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'initial data load', 20000).catch(() => {});
  await new Promise((r) => setTimeout(r, 3000)); // let deferred widgets and timers fire
  const loaded = await evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true');
  return { problems: [...problems], loaded };
}

async function run() {
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-LND-1','Landing Customer','Landing Foods','9876599001','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(users.rajesh, Date.now());
  const insideSales = addUser('Inside Sales KA', 'inside_sales', 'state_wise', 'Karnataka');
  const salesHead = addUser('Sales Head', 'sales_head', 'all_india', null);
  const reportOnly = {
    state_head: users.shKA,
    accounts: users.accounts,
    production: users.production,
    service_engineer: users.serviceKA,
    crm_admin: addUser('CRM Admin', 'crm_admin', 'all_india', null),
    sales_manager: addUser('Sales Manager KA', 'sales_manager', 'branch_wise', 'Karnataka'),
    support: addUser('Support KA', 'support', 'state_wise', 'Karnataka'),
    marketing_manager: addUser('Marketing Manager', 'marketing_manager', 'all_india', null),
    amc_coordinator: addUser('AMC Coordinator', 'amc_coordinator', 'all_india', null),
    service_manager: addUser('Service Manager KA', 'service_manager', 'state_wise', 'Karnataka'),
  };
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the 'database is locked' start race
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
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // P13: Sales Head and Sales Director (approvers in the Sales Engineer discount flow) are asserted too.
  for (const [label, uid] of [['inside_sales', insideSales], ['sales_engineer', users.rajesh], ['branch_head', users.bhKA], ['sales_head', salesHead], ['sales_director', users.salesDirector]]) {
    const r = await landing(uid);
    check(`${label}: landing page completes its data load with 0 failed requests and 0 console errors`, r.loaded && r.problems.length === 0, `loaded=${r.loaded} problems=${JSON.stringify(r.problems)}`);
  }
  console.log('---- report only (outside the Sales Engineer panel scope; not fixed here) ----');
  for (const [label, uid] of Object.entries(reportOnly)) {
    if (!uid) { console.log(`[report] ${label}: no fixture user`); continue; }
    const r = await landing(uid);
    console.log(`[report] ${label}: loaded=${r.loaded} problems=${r.problems.length} ${JSON.stringify(r.problems)}`);
  }
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
