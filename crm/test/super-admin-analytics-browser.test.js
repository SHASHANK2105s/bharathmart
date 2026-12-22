'use strict';

/**
 * Super Admin Sales Analytics workspace in headless Chrome (isolated database and server): the view is reachable only
 * by the Super Admin, renders KPI tiles, insights and charts from live data, filters work, every chart has a table
 * view, a stored-XSS payload in a source name renders as text, there are no console errors or refused requests, and
 * the page has no horizontal scroll at 390 px. Screenshots go to SAA_SHOT_DIR when set (else the isolated temp root).
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-analytics-browser', isolate: true });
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
  problems = [];
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.SAA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const file = path.join(dir, name); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file;
}

async function run() {
  const SA = users.admin; const SE = users.rajesh; const SE2 = users.priya; const BH = users.bhKA;
  const now = Date.now(); const DAY = 86400000;
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,first_contacted_at,sla_breached)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const sources = ['IndiaMART', 'Website / Forms', 'JustDial', 'WhatsApp', '<img src=x onerror="window.__saaXss=1">'];
  const statuses = ['won', 'lost', 'contacted', 'quoted', 'new', 'won', 'contacted'];
  for (let i = 0; i < 42; i++) {
    const st = i % 3 === 0 ? 'Tamil Nadu' : 'Karnataka'; const owner = i % 2 ? SE : SE2; const created = now - (i * 2 + 1) * DAY;
    const status = statuses[i % statuses.length];
    L.run(`ENQ-SAB-${i}`, `Buyer ${i}`, `Co ${i}`, `90000${String(i).padStart(5, '0')}`, st, st === 'Karnataka' ? 'Bengaluru' : 'Chennai', st, sources[i % sources.length],
      i % 4 ? 'Pouch Packer' : 'Cup Sealer', status, status === 'new' ? null : owner, created, created, status === 'new' ? null : created + ((i % 6) + 1) * 3600000, i % 5 === 0 ? 1 : 0);
    if (['won', 'lost', 'quoted'].includes(status)) {
      db.prepare('INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, loss_reason, competitor_name, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(`QT-SAB-${i}`, `ENQ-SAB-${i}`, 'Pouch Packer', String(600000 + i * 25000), status === 'quoted' ? 'sent' : status, i % 4 ? 'not_required' : 'pending',
          status === 'lost' ? ['Price too high', 'Delivery time', 'Chose competitor'][i % 3] : null, status === 'lost' && i % 2 ? 'RivalPack' : null, owner, created);
    }
    if (status === 'won') {
      db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date) VALUES (?,?,?,?, 'Order Received', ?)").run(`ORD-SAB-${i}`, `ENQ-SAB-${i}`, 'Pouch Packer', String(700000 + i * 30000), created + DAY);
      if (i % 2) db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_method, payment_date, recorded_by, created_at) VALUES (?,?,?,?,?,?,?)").run(`ORD-SAB-${i}`, '250000', 'advance', 'NEFT', created + 2 * DAY, SA, created + 2 * DAY);
    }
  }
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // ---- non-Super Admin roles do not see the workspace
  await openAs(BH);
  const bhNav = await evaluate(`(() => { const a = document.getElementById('navSaAnalytics'); const b = document.getElementById('tabSaAnalytics'); return [a && a.style.display, b && b.style.display]; })()`);
  check('the Analytics workspace is hidden for a Branch Head', bhNav[0] === 'none' && bhNav[1] === 'none', JSON.stringify(bhNav));

  // ---- Super Admin
  await openAs(SA);
  // 10 Nov 2026 (owner: "give only these options"): Sales analytics left the Super Admin menu; the screen still exists
  // and opens (Dashboard buttons / the view). Check the screen is there and reachable for the Super Admin.
  const saNav = await evaluate(`!!document.getElementById('navSaAnalytics') && !!document.getElementById('view-saanalytics')`);
  check('the Super Admin can open Analytics (the screen exists; not in the menu since the 10 Nov owner decision)', saNav === true);
  problems = [];
  await evaluate(`document.getElementById('navSaAnalytics').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#saAnalyticsRoot .saa-kpi').length === 8 && !document.querySelector('#saAnalyticsRoot .saa-skel')`), 'KPI tiles', 20000);
  await waitFor(() => evaluate(`document.querySelectorAll('#saAnalyticsRoot canvas').length >= 8`), 'charts', 20000);
  await new Promise((r) => setTimeout(r, 600));
  const info = await evaluate(`(() => ({
    kpis: [...document.querySelectorAll('.saa-kpi')].map((k) => k.querySelector('.saa-kpi-label').textContent.trim() + '=' + k.querySelector('.saa-kpi-value').textContent.trim()),
    charts: [...document.querySelectorAll('#saAnalyticsRoot canvas')].filter((c) => window.Chart && Chart.getChart(c)).length,
    insights: document.querySelectorAll('.saa-insights li').length,
    board: document.querySelectorAll('.saa-board tbody tr').length,
    title: document.getElementById('sldsCurrentObjectTitle')?.textContent || ''
  }))()`);
  check('the workspace shows 8 KPI tiles with values', info.kpis.length === 8 && info.kpis.every((k) => /=\S/.test(k)), info.kpis.join(' | ').slice(0, 220));
  // 9 charts: this dataset has no quotation line items, so margin and discount correctly show their empty states.
  const emptyCards = await evaluate(`[...document.querySelectorAll('#saAnalyticsRoot .saa-empty')].map((e) => e.textContent.trim())`);
  check('charts are drawn for every panel with data; panels without data say so', info.charts === 9 && emptyCards.some((t) => /cost data/.test(t)) && emptyCards.some((t) => /priced quotations/.test(t)), `${info.charts} charts; empty: ${emptyCards.join(' / ')}`);
  check('insights and the sales leaderboard are shown', info.insights >= 3 && info.board >= 2, `${info.insights} insights, ${info.board} rows`);
  check('a script payload in a source name is shown as text and does not run', await evaluate(`window.__saaXss === undefined`));
  const f1 = await shot('sa-analytics-1440.png');
  check('desktop screenshot written', fs.existsSync(f1), f1);

  // ---- table view toggle
  await evaluate(`document.querySelector('.saa-tbl-toggle[data-for="saaSources"]').click(); true`);
  const tbl = await evaluate(`(() => { const t = document.getElementById('saaSourcesTable'); return !t.hidden && t.querySelectorAll('tbody tr').length >= 4 && document.getElementById('saaSourcesWrap').hidden; })()`);
  check('every chart offers a table view (sources table shows rows instead of the chart)', tbl === true);

  // ---- filters
  await evaluate(`(() => { const s = document.getElementById('saaState'); s.value = 'Karnataka'; s.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`/Karnataka/.test(document.getElementById('saaSub').textContent) && /by branch/i.test(document.getElementById('saaGeoT').textContent)`), 'state filter applied', 15000);
  check('choosing a state focuses the whole dashboard on it (geography switches to branches)', true);
  await evaluate(`document.querySelector('.saa-chip[data-period="30d"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelector('.saa-chip[data-period="30d"]').getAttribute('aria-pressed') === 'true'`), 'period chip', 8000);
  await waitFor(() => evaluate(`!document.getElementById('saaBody').hasAttribute('aria-busy')`), 'reloaded', 15000);
  check('period chips change the period and show which is selected', true);
  await evaluate(`document.getElementById('saaClear').click(); true`);
  await waitFor(() => evaluate(`/All India/.test(document.getElementById('saaSub').textContent)`), 'filters cleared', 15000);
  check('Clear filters returns to All India', true);
  check('no console errors or refused requests in the workspace', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- drill-down from the leaderboard
  await evaluate(`document.querySelector('.saa-person').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-enquiries').classList.contains('active')`), 'enquiries opened', 10000);
  check('clicking a salesperson opens their enquiries', true);

  // ---- phone width
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await evaluate(`document.getElementById('navSaAnalytics').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#saAnalyticsRoot canvas').length >= 8`), 'charts at 390', 20000);
  await new Promise((r) => setTimeout(r, 800));
  const fit = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, root: document.getElementById('saAnalyticsRoot').scrollWidth })`);
  check('at 390 px the workspace has no horizontal scroll', fit.doc <= fit.vw, JSON.stringify(fit));
  const f2 = await shot('sa-analytics-390.png');
  check('phone screenshot written', fs.existsSync(f2), f2);
  await cdp('Emulation.clearDeviceMetricsOverride');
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
