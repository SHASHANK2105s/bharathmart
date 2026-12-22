'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-analytics-browser', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const checks = [];
let chrome;
let ws;
let server;
let sequence = 0;
const pending = new Map();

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
  await db.stageMigrationsPromise;
  db.prepare(`INSERT INTO leads (id, name, state, city, branch, status, owner_id, created_at)
    VALUES ('SH-DASH-KA', 'Dashboard test lead', 'Karnataka', 'Bengaluru', 'Karnataka', 'contacted', ?, ?)`)
    .run(users.rajesh, Date.now());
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
      const callback = pending.get(message.id);
      pending.delete(message.id);
      callback(message);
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
  await waitFor(() => evaluate("document.querySelector('#stateHeadAnalytics .sh-analytics-content:not([hidden]) [data-sh-kpis] .sh-kpi')"), 'analytics KPI cards');
  await waitFor(() => evaluate("document.querySelector('#stateHeadAnalytics [data-sh-funnel] .sh-chart-row')"), 'funnel chart');

  const result = await evaluate(`JSON.stringify({
    analyticsVisible: !document.querySelector('#stateHeadAnalytics')?.hidden,
    enquiryCount: document.querySelector('#stateHeadAnalytics [data-sh-kpis]')?.textContent.includes('1'),
    charts: [...document.querySelectorAll('#stateHeadAnalytics .sh-chart-panel')].every((panel) => panel.textContent.trim().length > 0),
    exportAllowed: !document.querySelector('#stateHeadAnalytics [data-sh-export]')?.hidden,
    noCalling: document.body.classList.contains('no-calling'),
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth
  })`);
  const view = JSON.parse(result);
  check('State Head analytics render state metrics and charts', view.analyticsVisible && view.enquiryCount && view.charts, JSON.stringify(view));
  // 4-5 Dec 2026 (owner: State Head / Sales Manager SALES rights interchanged): report Export moved to the Sales Manager,
  // so the State Head no longer gets the Excel-ready export by default.
  check('Excel-ready export is hidden for the State Head without the Export right (moved to the Sales Manager)', !view.exportAllowed, JSON.stringify(view));
  check('State Head monitors work without receiving calling controls', view.noCalling, JSON.stringify(view));
  check('Analytics fit a 390 px screen without horizontal page overflow', view.pageWidth <= view.viewportWidth, JSON.stringify(view));
  const downloadDir = path.join(process.env.TEST_TEMP_ROOT, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
  // 5 Dec 2026 (owner decision 1): without the Export right even a forced click downloads nothing.
  await evaluate("document.querySelector('#stateHeadAnalytics [data-sh-export]')?.click()");
  await new Promise((r) => setTimeout(r, 1500));
  check('without the Export right a click on the (hidden) export downloads nothing', !fs.readdirSync(downloadDir).some((name) => name.endsWith('.csv')));
  // Once the Super Admin grants Reports Export the same button downloads the report.
  await evaluate("(window._myPermissions.dashboards_reports = [...(window._myPermissions.dashboards_reports || []), 'X'], true)");
  await evaluate("document.querySelector('#stateHeadAnalytics [data-sh-export]')?.click()");
  const csvName = await waitFor(() => fs.readdirSync(downloadDir).find((name) => name.endsWith('.csv')), 'downloaded state report');
  const csvText = fs.readFileSync(path.join(downloadDir, csvName), 'utf8');
  check('Excel-ready CSV contains conversion, quotations, payments and employee report sections',
    csvText.includes('Converted / won') && csvText.includes('Pending quotations') && csvText.includes('Collected') && csvText.includes('Employee performance'));
  const statuses = await evaluate(`JSON.stringify(performance.getEntriesByType('resource')
    .filter((entry) => /\\/api\\/(reports\\/(summary|sales|accounts)|state-panel\\/(quotations|outcomes))/.test(entry.name))
    .map((entry) => ({ name: entry.name, status: entry.responseStatus || 0 })))`);
  const api = JSON.parse(statuses);
  const requiredRoutes = ['/api/reports/summary', '/api/reports/sales', '/api/reports/accounts', '/api/state-panel/quotations', '/api/state-panel/outcomes'];
  const routesSucceeded = requiredRoutes.every((route) => api.some((entry) => entry.name.includes(route) && entry.status < 400));
  check('State analytics requests succeed without refused report APIs', routesSucceeded && api.every((entry) => entry.status < 400), JSON.stringify(api));
}

run().catch((error) => check('analytics browser harness completes', false, error.stack || error.message)).finally(async () => {
  console.log(`TOTAL: ${checks.length} | PASSED: ${checks.filter(Boolean).length} | FAILED: ${checks.filter((value) => !value).length}`);
  try { ws?.close(); } catch {}
  try { chrome?.kill(); } catch {}
  if (server) await tb.stopChild(server.child);
  await db.stageMigrationsPromise;
  try { db.close(); } catch {}
  process.exitCode = checks.every(Boolean) ? 0 : 1;
});
