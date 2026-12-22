'use strict';

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-browser', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let chrome;
let ws;
let server;
let sequence = 0;
const pending = new Map();
const checks = [];

function check(name, ok, detail = '') {
  checks.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` -- ${detail}` : ''}`);
}

function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 30000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}

async function waitFor(fn, description, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { const value = await fn(); if (value) return value; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function run() {
  const payload = '<img src="x" data-xss="state-head-lead" onerror="window.__stateHeadXss=1">';
  db.prepare(`INSERT INTO leads (id, name, state, city, branch, status, owner_id, created_at)
    VALUES (?, ?, 'Karnataka', 'Bengaluru', 'Karnataka', 'assigned', ?, ?)`)
    .run('ENQ-SH-XSS', payload, users.rajesh, Date.now());
  await db.stageMigrationsPromise;
  // 3 Dec 2026: State Head assignment is a Super Admin-granted exception; this suite tests the screen with it granted.
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), users.shKA);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=390,844',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`,
  ], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    tabs = await response.json();
    return tabs.find((tab) => tab.type === 'page');
  }, 'headless Chrome DevTools page', 60000);
  ws = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
    }
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(users.shKA);
  const token = jwt.sign({
    id: user.id, name: user.name, email: user.email, role: user.role, tier: user.tier,
    access_scope: user.access_scope, state: user.state, branch: user.branch, mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: token, httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: server.baseUrl });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM initial load');
  await evaluate("document.querySelector('#navStatePanel')?.click() || document.querySelector('.nav-item[data-view=statepanel]')?.click()");
  await waitFor(() => evaluate("document.querySelector('#view-statepanel')?.classList.contains('active')"), 'State Head panel');
  await waitFor(() => evaluate("document.querySelector('#stateHeadReassignment .sh-row-check[value=\\\"ENQ-SH-XSS\\\"]')"), 'State Head enquiry list');
  await new Promise((resolve) => setTimeout(resolve, 800));

  const result = await evaluate(`JSON.stringify({
    payloadText: document.querySelector('#stateHeadReassignment tbody')?.textContent.includes(${JSON.stringify(payload)}) || false,
    injected: !!document.querySelector('#stateHeadReassignment [data-xss]'),
    executed: window.__stateHeadXss === 1,
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    ready: !document.querySelector('#stateHeadReassignment .sh-content')?.hidden
  })`);
  const screen = JSON.parse(result);
  check('State Head reassignment screen renders stored lead markup as text', screen.payloadText && !screen.injected && !screen.executed, JSON.stringify(screen));
  check('State Head reassignment screen has no horizontal page overflow at 390 px', screen.pageWidth <= screen.viewportWidth, JSON.stringify(screen));
  check('State Head reassignment screen reaches its loaded state', screen.ready, JSON.stringify(screen));

  const responses = await evaluate(`JSON.stringify(performance.getEntriesByType('resource')
    .filter((entry) => /\\/api\\/state-panel\\/(assignment-candidates|manageable-enquiries)/.test(entry.name))
    .map((entry) => ({ name: entry.name, status: entry.responseStatus || 0 })))`);
  const apiResponses = JSON.parse(responses);
  check('State Head landing requests succeed without refused reassignment APIs', apiResponses.length === 2 && apiResponses.every((entry) => entry.status < 400), JSON.stringify(apiResponses));
}

run().catch((error) => check('browser harness completes', false, error.stack || error.message)).finally(async () => {
  console.log(`TOTAL: ${checks.length} | PASSED: ${checks.filter(Boolean).length} | FAILED: ${checks.filter((value) => !value).length}`);
  try { ws?.close(); } catch {}
  try { chrome?.kill(); } catch {}
  if (server) await tb.stopChild(server.child);
  await db.stageMigrationsPromise;
  try { db.close(); } catch {}
  process.exitCode = checks.every(Boolean) ? 0 : 1;
});
