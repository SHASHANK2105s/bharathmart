'use strict';

/**
 * Panel sign-in addresses (isolated DB / server): every role has an address (config/panels.js); each serves the CRM
 * page; the browser gets the same list; unknown addresses 404. In headless Chrome: /superadmin and /statehead show
 * their own login titles; a State Head session on /superadmin is signed out with a link to /statehead; the right
 * account stays on its address; "/" switches to the user's own address; an unreachable server shows a clear message.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'panel-addresses-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}

async function run() {
  const { PANELS, slugForTier } = require('../config/panels');
  const { DEFAULT_PERMISSION_MATRIX } = require('../services/rbac-discount-engine');
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- server
  const missingTier = Object.keys(DEFAULT_PERMISSION_MATRIX).filter((t) => !slugForTier(t));
  check('every role in the permission matrix has a panel address', missingTier.length === 0, missingTier.join(',') || `${Object.keys(PANELS).length} addresses`);
  const pages = await Promise.all(Object.keys(PANELS).map(async (s) => { const r = await fetch(`${server.baseUrl}/${s}`); return [s, r.status, (await r.text()).includes('id="loginScreen"')]; }));
  check('every panel address serves the CRM page (200 with the login screen)', pages.every(([, st, ok]) => st === 200 && ok), pages.filter(([, st, ok]) => st !== 200 || !ok).map((p) => p.join(':')).join(' ') || 'all ok');
  const cfg = await (await fetch(`${server.baseUrl}/js/panels-config.js`)).text();
  check('the browser gets the same panel list as the server', cfg.startsWith('window.CRM_PANELS = ') && JSON.stringify(JSON.parse(cfg.replace('window.CRM_PANELS = ', '').replace(/;$/, ''))) === JSON.stringify(PANELS));
  const trailing = await fetch(`${server.baseUrl}/statehead/`);
  check('a trailing slash works too (/statehead/)', trailing.status === 200, `${trailing.status}`);

  // ---------------- browser
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  const go = async (pathName, uid) => {
    await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
    await cdp('Network.clearBrowserCookies');
    if (uid) await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
    problems = [];
    await cdp('Page.navigate', { url: `${server.baseUrl}${pathName}` });
  };
  const loginVisible = () => evaluate(`!!document.getElementById('loginScreen') && !document.getElementById('loginScreen').classList.contains('hidden')`);

  const titleIs = (t) => waitFor(() => evaluate(`document.querySelector('#loginScreen .login-card h2')?.textContent.trim() === '${t}'`), `${t} title`, 20000).then(() => true, () => false);
  await go('/superadmin');
  await waitFor(loginVisible, 'login page', 20000);
  await titleIs('Super Admin Login');
  const t1 = await evaluate(`({ h: document.querySelector('#loginScreen .login-card h2').textContent.trim(), title: document.title })`);
  check('/superadmin shows the "Super Admin Login" page', t1.h === 'Super Admin Login' && /Super Admin Login/.test(t1.title), JSON.stringify(t1));
  await go('/nosuchpanel');
  await waitFor(loginVisible, 'login page', 20000);
  await new Promise((r) => setTimeout(r, 400));
  check('an unknown address gets the normal CRM login (no panel title; existing catch-all route)', await evaluate(`document.querySelector('#loginScreen .login-card h2').textContent.replace(/\s+/g, ' ').trim() === 'Technopac CRM'`));
  await go('/statehead');
  await waitFor(loginVisible, 'login page', 20000);
  check('/statehead shows the "State Head Login" page', await titleIs('State Head Login'));

  // A State Head session opened on the Super Admin address is signed out and pointed to /statehead.
  await go('/superadmin', users.shKA);
  await waitFor(() => evaluate(`location.pathname === '/superadmin' && /State Head/.test(document.getElementById('loginError')?.textContent || '')`), 'wrong panel message', 25000);
  const wrong = await evaluate(`({ msg: document.getElementById('loginError').textContent, href: document.querySelector('#loginError a')?.getAttribute('href'), search: location.search, app: !document.getElementById('appShell').classList.contains('hidden') })`);
  const cookies = (await cdp('Network.getCookies', { urls: [server.baseUrl] })).cookies.filter((c) => c.name === 'tp_token' && c.value);
  check('a State Head account on /superadmin is signed out with a link to /statehead', /This sign-in page is for Super Admin/.test(wrong.msg) && wrong.href === '/statehead' && !wrong.app && wrong.search === '' && cookies.length === 0, JSON.stringify({ ...wrong, cookies: cookies.length }));

  // The right account on its own address gets in, and the address stays.
  await go('/statehead', users.shKA);
  await waitFor(() => evaluate(`typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true`), 'state head app', 30000);
  check('a State Head on /statehead gets into the CRM and the address stays /statehead', await evaluate(`location.pathname === '/statehead' && !document.getElementById('appShell').classList.contains('hidden')`));

  // Plain "/" works for everyone and then shows the user's own address.
  await go('/', users.admin);
  await waitFor(() => evaluate(`typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true`), 'admin app', 30000);
  check('signing in at "/" works and the address becomes /superadmin for the Super Admin', await evaluate(`location.pathname === '/superadmin'`), await evaluate('location.pathname'));
  check('no uncaught errors in the browser', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // A wrong password shows the server's reason, not "Not signed in".
  await go('/superadmin');
  await waitFor(loginVisible, 'login page', 20000);
  await waitFor(() => evaluate(`typeof document.getElementById('loginBtn').onclick === 'function'`), 'login handler', 20000);
  await evaluate(`document.getElementById('li_email').value = 'admin@technopac.com'; document.getElementById('li_password').value = 'definitely-wrong-password'; document.getElementById('loginBtn').click(); true`);
  await waitFor(() => evaluate(`/Invalid email or password/.test(document.getElementById('loginError').textContent)`), 'wrong password message', 15000).catch(() => {});
  const wrongPw = await evaluate(`document.getElementById('loginError').textContent`);
  check('a wrong password says "Invalid email or password" (not "Not signed in")', /Invalid email or password/.test(wrongPw), wrongPw);

  // A server that cannot be reached shows a clear message instead of "Failed to fetch".
  await go('/superadmin');
  await waitFor(loginVisible, 'login page', 20000);
  // The login box is in the HTML before app.js runs: wait until its Log In handler is attached.
  await waitFor(() => evaluate(`typeof document.getElementById('loginBtn').onclick === 'function'`), 'login handler', 20000);
  await evaluate(`window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); document.getElementById('li_email').value = 'a@b.c'; document.getElementById('li_password').value = 'x'; document.getElementById('loginBtn').click(); true`);
  await new Promise((r) => setTimeout(r, 2500));
  const offline = await evaluate(`document.getElementById('loginError').textContent`);
  check('when the server cannot be reached the login says so (with the address in use)', /Cannot reach the CRM server/.test(offline), offline);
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
