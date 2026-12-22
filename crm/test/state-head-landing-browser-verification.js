'use strict';

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-landing-browser', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const checks = [];
let chrome; let ws; let server; let sequence = 0;
const pending = new Map();
function check(name, ok, detail = '') { checks.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` -- ${detail}` : ''}`); }
function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 30000);
    pending.set(id, (message) => { clearTimeout(timer); if (message.error) reject(new Error(JSON.stringify(message.error))); else resolve(message.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
async function waitFor(fn, label, timeout = 30000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const value = await fn(); if (value) return value; } catch {} await new Promise((resolve) => setTimeout(resolve, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function run() {
  await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=390,844', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs.find((tab) => tab.type === 'page'); }, 'headless Chrome page', 60000);
  ws = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const callback = pending.get(message.id); pending.delete(message.id); callback(message); } };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(users.shKA);
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role, tier: user.tier, access_scope: user.access_scope, state: user.state, branch: user.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: token, httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: server.baseUrl });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'State Head login landing');
  await waitFor(() => evaluate("document.querySelector('#stateHeadAnalytics .sh-analytics-content:not([hidden]) [data-sh-kpis] .sh-kpi')"), 'State Head analytics dashboard');
  const result = JSON.parse(await evaluate(`JSON.stringify({
    activeView: document.querySelector('.nav-item.active')?.dataset.view,
    panelActive: document.querySelector('#view-statepanel')?.classList.contains('active'),
    homeActive: document.querySelector('#view-dashboard')?.classList.contains('active'),
    analyticsVisible: !document.querySelector('#stateHeadAnalytics')?.hidden,
    callActivityVisible: Boolean(document.querySelector('#stateHeadAnalytics [data-sh-calls]')),
    noCalling: document.body.classList.contains('no-calling'),
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth
  })`));
  check('State Head login opens the State Panel without a navigation click', result.activeView === 'statepanel' && result.panelActive && !result.homeActive, JSON.stringify(result));
  check('State Head analytics appear on the landing screen', result.analyticsVisible, JSON.stringify(result));
  check('Landing screen fits 390 px without horizontal page overflow', result.pageWidth <= result.viewportWidth, JSON.stringify(result));
  check('Landing screen remains monitoring only', result.noCalling, JSON.stringify(result));
}
run().catch((error) => check('landing browser harness completes', false, error.stack || error.message)).finally(async () => {
  console.log(`TOTAL: ${checks.length} | PASSED: ${checks.filter(Boolean).length} | FAILED: ${checks.length - checks.filter(Boolean).length}`);
  try { ws?.close(); } catch {}
  try { chrome?.kill(); } catch {}
  if (server) await tb.stopChild(server.child);
  await db.stageMigrationsPromise;
  try { db.close(); } catch {}
  process.exitCode = checks.every(Boolean) ? 0 : 1;
});
