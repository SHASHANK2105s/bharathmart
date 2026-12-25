'use strict';

/**
 * State Head screen set from the 12-screen mockup (isolated DB / server): Customers, Orders, Follow-ups & Reminders,
 * Customer Visits, Sales Targets, Reports (API: scoped to Karnataka, Tamil Nadu excluded, values from records, no
 * invented targets); in headless Chrome: the menu is exactly the mockup, each screen opens and lists the right rows,
 * Expense approve and Assign go through the existing APIs, Tracker / Enquiries sub-screens, XSS-safe, no console
 * errors, fits 390 px; a Sales Engineer gets none of it. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'state-head-screens-browser', isolate: true, stableMonthClock: true });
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
  const SE = users.rajesh; const SE2 = users.seKA; const SH = users.shKA; const SE_TN = users.priya; const now = Date.now(); const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10); const month = today.slice(0, 7);
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,dealer_id,created_at,assigned_at,first_contacted_at,disposition) VALUES (?,?,?,?,?,?,?,'Website','Pouch Packing Machine',?,?,?,?,?,?,?)`);
  L.run('ENQ-X1', 'Ravi', 'Kaveri <img src=x onerror="window.__shxXss=1"> Foods', '9845600001', 'Karnataka', 'Bengaluru', 'Karnataka', 'won', SE, null, now - 5 * DAYMS, now - 5 * DAYMS, now - 5 * DAYMS + 2 * 3600000, null);
  L.run('ENQ-X2', 'Suma', 'Sri Lakshmi Industries', '9845600002', 'Karnataka', 'Mysuru', 'Karnataka', 'assigned', SE, null, now - 4 * DAYMS, now - 4 * DAYMS, null, null);
  L.run('ENQ-X3', 'Anil', 'Hubli Agro', '9845600003', 'Karnataka', 'Hubli', 'Karnataka', 'new', null, 'DLR-K1', now - 3 * DAYMS, null, null, null);
  L.run('ENQ-X4', 'Mohan', 'Lost Co', '9845600004', 'Karnataka', 'Bengaluru', 'Karnataka', 'lost', SE2, null, now - 2 * DAYMS, now - 2 * DAYMS, now - 2 * DAYMS, 'price_too_high');
  L.run('ENQ-XT', 'Chennai', 'Chennai Foods', '9845600099', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'assigned', SE_TN, null, now - DAYMS, now - DAYMS, null, null);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status) VALUES ('ORD-X1','ENQ-X1','Pouch Packing Machine','450000',?,'confirmed'), ('ORD-XT','ENQ-XT','Pouch Packing Machine','300000',?,'confirmed')").run(now - 2 * DAYMS, now - DAYMS);
  const T = db.prepare('INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES (?,?,?,?,?,?,?)');
  T.run('TSK-X1', 'ENQ-X2', 'Follow-up Call', SE, new Date(now + 5.5 * 3600000 - DAYMS).toISOString().slice(0, 10), 'open', now); // overdue
  T.run('TSK-X2', 'ENQ-X2', 'Send Quotation', SE, today, 'open', now);                                                          // due today
  T.run('TSK-X3', 'ENQ-X1', 'Demo', SE, new Date(now + 5.5 * 3600000 + 2 * DAYMS).toISOString().slice(0, 10), 'open', now);     // upcoming
  T.run('TSK-XT', 'ENQ-XT', 'Follow-up Call', SE_TN, today, 'open', now);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, gps_lat, gps_lng, created_at) VALUES (?,?,?,?,?,?,?)');
  A.run('ENQ-X1', SE, 'visit', 'Demo at site', 12.9, 77.6, now - 2 * 3600000); A.run('ENQ-X2', SE, 'meeting', 'Technical discussion', null, null, now - 3600000); A.run('ENQ-XT', SE_TN, 'visit', 'TN visit', null, null, now - 3600000);
  const DL = db.prepare('INSERT INTO dealers (id, name, contact_person, phone, state, branch, status, assigned_sales_rep_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  DL.run('DLR-K1', 'Shree Traders', 'Rajesh', '9845600101', 'Karnataka', 'Karnataka', 'active', SE, now); DL.run('DLR-K2', 'Karnataka Packaging', 'Suresh', '9845600102', 'Karnataka', 'Karnataka', 'inactive', SE2, now); DL.run('DLR-T1', 'Chennai Dealers', 'Ravi', '9845600109', 'Tamil Nadu', 'Tamil Nadu', 'active', SE_TN, now);
  const E = db.prepare('INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES (?,?,?,?,?,?,?,?)');
  E.run('EXP-X1', SE, today, 'Travel', 1200, 'Bus to Mysuru', 'pending', now); E.run('EXP-X2', SE2, today, 'Fuel', 850, 'Fuel', 'approved', now); E.run('EXP-XT', SE_TN, today, 'Travel', 999, 'TN', 'pending', now);
  db.prepare('INSERT INTO user_targets (user_id, month, target_revenue, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(SE, month, 1000000, now, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // 3 Dec 2026: State Head assignment is a Super Admin-granted exception (off by default); this suite covers the screen with it granted.
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), SH);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const get = async (p) => (await json('GET', `/api/state-head/lists/${p}`, null, SH)).body || {};

  // ---------------- API
  const cu = await get('customers');
  check('API customers: grouped from Karnataka enquiries (4), dealer-brought marked Dealer, Tamil Nadu excluded', cu.total === 4 && cu.items.some((x) => x.customer === 'Hubli Agro' && x.type === 'Dealer') && !JSON.stringify(cu).includes('Chennai') && cu.kpis.with_orders === 1, `${cu.total} ${JSON.stringify(cu.kpis)}`);
  const or = await get('orders');
  check('API orders: Karnataka orders only, with status and value', or.total === 1 && or.items[0].id === 'ORD-X1' && or.items[0].status === 'Confirmed' && or.items[0].value === 450000 && or.kpis.pending_dispatch === 1, JSON.stringify(or.items));
  const fu = await get('followups');
  check('API follow-ups: tabs All 3 / Overdue 1 / Due Today 1 / Upcoming 1, overdue first, Tamil Nadu excluded', fu.tabs.all === 3 && fu.tabs.overdue === 1 && fu.tabs.today === 1 && fu.tabs.upcoming === 1 && fu.items[0].id === 'TSK-X1' && !fu.items.some((x) => x.id === 'TSK-XT'), JSON.stringify(fu.tabs));
  const vi = await get('visits');
  check('API visits: visits and meetings in Karnataka (2), GPS counted', vi.total === 2 && vi.kpis.with_gps === 1 && !vi.items.some((x) => x.lead_id === 'ENQ-XT'), JSON.stringify(vi.kpis));
  const tg = await get('targets');
  const raj = tg.items.find((x) => x.id === SE);
  check('API targets: target 10,00,000 and achievement 4,50,000 (45%) for Rajesh; no target shows as not set for others', raj && raj.target === 1000000 && raj.achievement === 450000 && raj.completion_pct === 45 && tg.items.filter((x) => x.id !== SE).every((x) => x.target === null && x.completion_pct === null), JSON.stringify(raj));
  const rl = await get('reports');
  const lost = await get('reports?key=lost'); const perf = await get('reports?key=performance');
  check('API reports: 11 reports (3 Dec 2026: + Customer City); Lost Leads Analysis counts the recorded reason; Employee Performance has a row per Sales Engineer', rl.reports.length === 11 && lost.rows.length === 1 && /price too high/.test(lost.rows[0][0]) && lost.rows[0][1] === 1 && perf.rows.length === tg.items.length, JSON.stringify(lost.rows));
  const denied = await json('GET', '/api/state-head/lists/customers', null, SE);
  check('API: a Sales Engineer cannot open the state screens', denied.status === 403, `${denied.status}`);

  // ---------------- screens
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); }
  const nav = (label) => evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === '${label}').click(); true`);
  const rows = () => evaluate(`document.querySelectorAll('#shxBody tbody tr').length`);

  await openAs(SH);
  await waitFor(() => evaluate(`!!document.getElementById('shdNav')`), 'sidebar', 15000);
  const items = await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].map((b) => b.textContent.trim())`);
  check('screen: the State Head menu is exactly Home, Pipeline ... Reports, Supervision (13 Dec 2026: + Overdue first contact, owner-approved escalation job; 4 Dec 2026: + Service & AMC view from the owner testing sheet; 3 Dec 2026: + Supervision; 24 Nov 2026: Pipeline added); AMC, Marketing, Spares, More are gone', items.join('|') === 'Home|Pipeline|Tracker|Enquiries|Overdue first contact|Customers|Quotations|Orders|Customer POs|Service & AMC|Attendance|Dealers|Workforce|Reports|Supervision', items.join('|'));

  await nav('Customers'); await waitFor(async () => (await rows()) === 4, 'customers', 20000);
  const active = await evaluate(`document.querySelector('#shdNav .shd-nav-item.active')?.textContent.trim()`);
  check('screen: Customers lists the 4 Karnataka customers and the menu highlights Customers', active === 'Customers', active);
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__shxXss === undefined && !document.querySelector('#shxRoot img[src="x"]')`));
  await shot('shx-customers-1600.png');
  await nav('Orders'); await waitFor(async () => (await rows()) === 1, 'orders', 20000);
  check('screen: Orders shows the Karnataka order with its status', await evaluate(`/ORD-X1/.test(document.getElementById('shxBody').textContent) && /Confirmed/.test(document.getElementById('shxBody').textContent)`));
  await nav('Dealers'); await waitFor(async () => (await rows()) === 2, 'dealers', 20000);
  check('screen: Dealers shows the 2 Karnataka dealers (Tamil Nadu excluded) and no Add Dealer (3 Dec 2026, owner: dealers come through onboarding)', await evaluate(`!/Chennai Dealers/.test(document.getElementById('shxBody').textContent) && !document.getElementById('shxAddDealer')`));

  await nav('Workforce'); await waitFor(() => evaluate(`!!document.querySelector('[data-wf="targets"]')`), 'workforce tabs', 20000); await evaluate(`document.querySelector('[data-wf="targets"]').click(); true`); await waitFor(() => evaluate(`/Targets are set by management/.test(document.getElementById('shxBody').textContent) && document.querySelectorAll('#shxBody tbody tr').length >= 1`), 'targets', 20000);
  check('screen: Workforce > Sales Targets & Achievement shows 45% for Rajesh', await evaluate(`/45%/.test(document.getElementById('shxBody').textContent)`));
  await evaluate(`document.querySelector('[data-wf="expenses"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#shxBody [data-exp="EXP-X1"][data-st="approved"]')`), 'expenses', 20000);
  check('screen: Expenses lists Karnataka claims only', await evaluate(`!/EXP-XT|999/.test(document.getElementById('shxBody').innerHTML.replace(/₹999/g, 'X999'))`) && await evaluate(`!document.querySelector('#shxBody [data-exp="EXP-XT"]')`));
  await evaluate(`document.querySelector('#shxBody [data-exp="EXP-X1"][data-st="approved"]').click(); true`);
  await waitFor(() => db.prepare("SELECT status FROM field_expenses WHERE id = 'EXP-X1'").get().status === 'approved', 'expense approved', 10000);
  check('screen: Approve updates the expense through the existing expenses API', true);

  await nav('Reports'); await waitFor(() => evaluate(`document.querySelectorAll('#shxBody [data-report]').length === 11`), 'reports', 20000);
  await evaluate(`document.querySelector('#shxBody [data-report="lost"]').click(); true`);
  await waitFor(() => evaluate(`/Lost Leads Analysis/.test(document.getElementById('shxBody').textContent) && !!document.getElementById('shxCsv')`), 'lost report', 20000);
  check('screen: Reports lists 11 reports and opens Lost Leads Analysis with Download CSV', await evaluate(`/price too high/i.test(document.getElementById('shxBody').textContent)`));

  await nav('Tracker'); await waitFor(() => evaluate(`!!document.querySelector('#shtRoot [data-shx="followups"]')`), 'tracker tabs', 25000);
  await evaluate(`document.querySelector('#shtRoot [data-shx="followups"]').click(); true`);
  await waitFor(async () => (await rows()) === 3, 'follow-ups', 20000);
  const fuActive = await evaluate(`document.querySelector('#shdNav .shd-nav-item.active')?.textContent.trim()`);
  await evaluate(`document.querySelector('#shxBody [data-tab="overdue"]').click(); true`);
  await waitFor(async () => (await rows()) === 1, 'overdue tab', 10000);
  check('screen: Tracker > Follow-ups & Reminders lists 3 open follow-ups (Overdue tab: 1); Tracker stays highlighted', fuActive === 'Tracker');
  await evaluate(`document.querySelector('#shxRoot [data-go="visits"]').click(); true`);
  await waitFor(async () => (await rows()) === 2, 'visits', 20000);
  check('screen: Customer Visits lists the 2 Karnataka visits / meetings', true);

  await nav('Enquiries'); await waitFor(() => evaluate(`!!document.getElementById('sheAssign')`), 'enquiries', 25000);
  await evaluate(`document.getElementById('sheAssign').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#shxBody tr[data-id="ENQ-X3"] .shx-to')`), 'assign screen', 20000);
  check('screen: Assign / Reassign lists open enquiries only (won and lost hidden)', await evaluate(`!document.querySelector('#shxBody tr[data-id="ENQ-X1"]') && !document.querySelector('#shxBody tr[data-id="ENQ-X4"]')`));
  tb.checkInToday(db, [SE]); // 11 Dec 2026 owner rule: a Sales Engineer gets a new enquiry only when checked in today
  await evaluate(`(() => { const s = document.querySelector('#shxBody tr[data-id="ENQ-X3"] .shx-to'); s.value = '${SE}'; document.querySelector('#shxBody [data-assign="ENQ-X3"]').click(); return true; })()`);
  // 21 Dec 2026: a manual assignment asks for the reason (owner rule, 18 Dec); the screen now asks and sends it.
  await waitFor(() => evaluate(`(() => { const o = [...document.querySelectorAll('.tp-dialog')].find((x) => /Reason for this assignment/.test(x.textContent)); if (!o) return false;
    const t = o.querySelector('[data-field="reason"] textarea'); t.value = 'Mysuru territory engineer has capacity'; t.dispatchEvent(new Event('input', { bubbles: true })); o.querySelector('[data-confirm]').click(); return true; })()`), 'assignment reason window', 10000);
  await waitFor(() => Number(db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-X3'").get().owner_id) === Number(SE), 'assigned', 15000)
    .catch(async (e) => { throw new Error(`${e.message}: ${await evaluate("document.getElementById('shxStatus')?.textContent || ''").catch(() => '')}`); });
  check('browser: the written reason is kept in the assignment history', /Mysuru/.test((db.prepare("SELECT detail FROM assignment_history WHERE lead_id = 'ENQ-X3' ORDER BY id DESC LIMIT 1").get() || {}).detail || ''));
  check('screen: assigning from the screen saves through the existing assign API', true);
  check('screen: no console errors or refused requests across all the new screens', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await nav('Customers'); await waitFor(async () => (await rows()) >= 1, 'customers phone', 20000);
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('screen: at 390 px the screens fit (no horizontal page scroll)', w.doc <= w.vw + 1, JSON.stringify(w));
  await cdp('Emulation.clearDeviceMetricsOverride');

  await openAs(SE);
  await new Promise((rr) => setTimeout(rr, 1000));
  check('screen: a Sales Engineer has none of these screens', await evaluate(`!document.getElementById('shdNav') && !document.getElementById('view-shx')`));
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
