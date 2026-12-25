'use strict';

/**
 * State Head home dashboard in headless Chrome (isolated DB / server): the State Head lands on it; 6 KPI tiles and all
 * nine panels render from live data with the pipeline donut and branch bars; the state selector is locked to their
 * state; period picker works; links open records; no calling controls; XSS-safe; no console errors or refused requests;
 * no horizontal page scroll at 390 px; the Super Admin keeps the existing State Panel (Branch Heads and Sales Managers
 * share the State Head screens since 24 Oct - test/branch-head-panel-browser.test.js). Screenshots: SHD_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-dashboard-browser', isolate: true, stableMonthClock: true /* month-to-date figures: run mid-month (1 Dec 2026) */ });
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
  await cdp('Page.navigate', { url: 'about:blank' });
  await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.SHD_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const file = path.join(dir, name); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file;
}

async function run() {
  const SH = users.shKA; const now = Date.now(); const DAY = 86400000; const H = 3600000;
  const ist = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10); const today = ist(now);
  const names = ['Sneha R', 'Arjun M', 'Priya S', 'Manoj <img src=x onerror="window.__shdXss=1">'];
  const team = [users.rajesh, users.seKA];
  names.forEach((n, i) => team.push(db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(n, `shd.se${i}@technopac.test`, now).lastInsertRowid));
  const cities = ['Bengaluru', 'Bengaluru', 'Mysuru', 'Hubli', 'Mangaluru'];
  const statuses = ['new', 'contacted', 'contacted', 'quoted', 'won', 'quoted', 'new', 'lost', 'contacted'];
  const companies = ['Kaveri Foods Pvt Ltd', 'Sri Lakshmi Industries', 'Himalayan Agro', 'Global Packs', 'GreenTech Industries', 'Venkatesh Foods', 'Spice Co'];
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,first_contacted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, customer_response, valid_till, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  const T = db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES (?,?,?,?,?, 'open', ?)");
  for (let i = 0; i < 54; i++) {
    const owner = team[i % team.length]; const status = statuses[i % statuses.length]; const created = now - ((i % 20) + 1) * DAY / 1.2;
    const id = `ENQ-SHB-${i}`; const co = `${companies[i % companies.length]}${i > 6 ? ` ${i}` : ''}`;
    L.run(id, `Buyer ${i}`, co, `94000${String(i).padStart(5, '0')}`, 'Karnataka', cities[i % cities.length], 'Karnataka', 'IndiaMART', ['Pouch Packing Machine', 'Filling Machine', 'Multi-Track Machine'][i % 3], status, owner, created, created, status === 'new' ? null : created + H);
    if (i % 4 === 0) db.prepare("INSERT INTO technical_data (lead_id, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, owner, now, now);
    if (['quoted', 'won'].includes(status)) Q.run(`QT-SHB-${i}`, id, ['Pouch Packing Machine', 'Filling Machine', 'Multi-Track Machine'][i % 3], String(2500000 + (i % 9) * 300000), status === 'won' ? 'won' : 'sent', i % 5 === 0 ? 'pending' : 'not_required', i % 3 === 0 && status === 'quoted' ? 'Requested changes' : null, ist(now + ((i % 15) + 5) * DAY), owner, created + 2 * H);
    if (status === 'won') db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date) VALUES (?,?,?,?, 'Order Received', ?)").run(`ORD-SHB-${i}`, id, 'Pouch Packing Machine', String(1800000 + i * 20000), created + DAY / 2);
    A.run(id, owner, ['call', 'site_visit', 'whatsapp', 'call'][i % 4], 'Update', Math.max(created + 3 * H, now - (i % 3) * H));
    if (i % 3 === 0) T.run(`TSK-SHB-${i}`, id, ['Follow-up Call', 'Site Visit', 'Quotation Follow-up'][i % 3], owner, ist(now + ((i % 5) - 3) * DAY), now - DAY);
  }
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')`).run(users.rajesh, today, now, now);
  db.prepare("INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status) VALUES ('SV-SHB-1','ENQ-SHB-4','Spice Pouch Machine',?,?,'scheduled')").run(ist(now + DAY), users.rajesh);
  db.prepare("INSERT INTO service_complaints (id, name, state, complaint, logged_by, status, created_at) VALUES ('SC-SHB-1','Kaveri Foods','Karnataka','Sealing issue',?,'new',?)").run(users.admin, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  db.prepare("INSERT INTO user_targets (user_id, month, target_won_deals, target_calls, target_service_sla, target_revenue, created_by, created_at, updated_at) VALUES (?, ?, 4, 0, 0, 38000000, ?, ?, ?)").run(users.rajesh, today.slice(0, 7), SH, now, now);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1672,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); } // same mid-month clock in the browser

  // ---- State Head lands on the dashboard
  await openAs(SH);
  await waitFor(() => evaluate(`document.getElementById('view-statepanel').classList.contains('active') && document.querySelectorAll('#shDashRoot .shd-kpi:not(.shd-skel)').length === 6`), 'dashboard on landing', 25000);
  await waitFor(() => evaluate(`!!(window.Chart && Chart.getChart(document.getElementById('shdDonut')) && Chart.getChart(document.getElementById('shdBranch')))`), 'charts', 15000);
  await new Promise((r) => setTimeout(r, 600));
  const info = await evaluate(`(() => ({
    title: document.getElementById('shdTitle').textContent,
    stateSel: { value: document.getElementById('shdState').value, disabled: document.getElementById('shdState').disabled },
    kpis: [...document.querySelectorAll('.shd-kpi')].map((k) => k.querySelector('.shd-kpi-label').textContent.trim() + '=' + k.querySelector('.shd-kpi-value').textContent.trim()),
    panels: [...document.querySelectorAll('#shDashRoot .shd-card h2')].map((h) => h.textContent.trim()),
    icons: document.querySelectorAll('#shDashRoot svg.shd-ic').length,
    legend: document.querySelectorAll('.shd-legend li').length,
    oldHidden: [...document.querySelectorAll('#view-statepanel > :not(#shDashRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    calling: !!document.querySelector('#shDashRoot [onclick*="triggerClickToDial"], #shDashRoot .tel-link, #shDashRoot .mlc-btn-call')
  }))()`);
  check('the State Head lands on "Karnataka State Head Dashboard" with the state locked to Karnataka', info.title === 'Karnataka State Head Dashboard' && info.stateSel.value === 'Karnataka' && info.stateSel.disabled && info.oldHidden, JSON.stringify({ t: info.title, s: info.stateSel }));
  check('6 KPI tiles with values', info.kpis.length === 6 && info.kpis.every((x) => /=\S/.test(x)), info.kpis.join(' | ').slice(0, 260));
  const expectPanels = ['Enquiries Pipeline (Karnataka)', 'Branch Performance (Orders Won)', "Today's Activity", 'Branch Performance', 'Overdue Follow-ups', 'Pending Quotations', 'High Value Opportunities', 'Team Performance (Sales Engineers)', 'Recent Sales Activity', 'Service & Expense Overview'];
  check('all ten panels render in order (3 Dec 2026: + the per-branch Branch Performance table)', JSON.stringify(info.panels) === JSON.stringify(expectPanels), JSON.stringify(info.panels));
  check('icons are drawn on every tile and panel, and the pipeline legend has 7 stages (3 Dec 2026: Lost added)', info.icons >= 30 && info.legend === 7, `${info.icons} icons, ${info.legend} legend rows`);
  check('no calling controls on the State Head dashboard', !info.calling);
  check('a script payload in a name is shown as text and does not run', await evaluate(`window.__shdXss === undefined`));
  check('no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  // ---- State Head sidebar (mockup order, labelled line icons, no second tab row)
  const nav = await evaluate(`(() => ({
    on: document.body.classList.contains('shd-nav'),
    items: [...document.querySelectorAll('#shdNav > .shd-nav-item:not(.shd-nav-more)')].map((b) => b.textContent.trim()),
    svgs: document.querySelectorAll('#shdNav svg').length,
    railW: Math.round(document.getElementById('sldsNavRail').getBoundingClientRect().width),
    tabsHidden: getComputedStyle(document.querySelector('.slds-object-header')).display === 'none',
    active: document.querySelector('#shdNav .shd-nav-item.active')?.textContent.trim(),
    more: [...document.querySelectorAll('#shdNavMoreList .shd-nav-item')].map((b) => b.textContent.trim())
  }))()`);
  // 24 Oct mockup menu (spec 2.3): exactly these items, in this order.
  // 24 Nov 2026: Pipeline added after Home; Service moved to the Service Manager.
  // 1 Dec 2026 (owner): + Customer POs (PO issues are decided here) and + Attendance (every panel).
  // 13 Dec 2026 (reminders & escalation brief, sh-nav-ui ITEMS): + Overdue first contact after Enquiries. It is required by
  // first-contact-browser.test.js too; this list missed it and passed only while the button appeared after the menu was built.
  const order = ['Home', 'Pipeline', 'Tracker', 'Enquiries', 'Overdue first contact', 'Customers', 'Quotations', 'Orders', 'Customer POs', 'Service & AMC', 'Attendance', 'Dealers', 'Workforce', 'Reports', 'Supervision']; // 3 Dec 2026: + Supervision; 4 Dec 2026 (owner's testing sheet): + Service & AMC (view only)
  const inOrder = nav.items.join('|') === order.join('|');
  check('the State Head sidebar is wide with labelled line icons in the mockup order and no second tab row',
    nav.on && nav.railW >= 140 && nav.tabsHidden && inOrder && nav.items.length >= 8 && nav.svgs >= nav.items.length && nav.items[0] === 'Home', JSON.stringify(nav));
  check('Home is highlighted on the dashboard; no "More" list (screens outside spec 2.3 are not in the State Head menu)', nav.active === 'Home' && nav.more.length === 0 , `${nav.active} | more: ${nav.more.join(', ')}`);
  const f1 = await shot('state-head-dashboard-1672.png');
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Tracker').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-dailytracker').classList.contains('active') && document.querySelector('#shdNav .shd-nav-item.active')?.textContent.trim() === 'Tracker'`), 'tracker via sidebar', 10000);
  check('a sidebar item opens its screen and becomes the highlighted item', true);
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Home').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-statepanel').classList.contains('active') && document.querySelectorAll('#shDashRoot .shd-kpi:not(.shd-skel)').length === 6`), 'back home', 15000);
  check('desktop screenshot written', fs.existsSync(f1), f1);

  // ---- period picker
  await evaluate(`document.getElementById('shdRangeBtn').click(); document.querySelector('.shd-pop-opt[data-preset="30d"]').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('shdBody').hasAttribute('aria-busy') && document.getElementById('shdPeriodA').value === '30d'`), 'period applied', 15000);
  check('the period picker reloads the dashboard (both panel selectors follow it)', await evaluate(`document.getElementById('shdPeriodB').value === '30d'`));

  // ---- links
  await evaluate(`document.querySelector('#shDashRoot .shd-btn-view[data-lead]').click(); true`);
  await waitFor(() => evaluate(`[...document.querySelectorAll('.overlay.active')].length > 0`), 'lead actions opened', 10000).catch(() => false);
  check('"View" on an overdue follow-up opens that enquiry', await evaluate(`[...document.querySelectorAll('.overlay.active')].length > 0`));
  await evaluate(`document.querySelectorAll('.overlay.active').forEach((o) => o.classList.remove('active')); true`);
  await evaluate(`document.querySelector('#shDashRoot [data-person]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-enquiries').classList.contains('active')`), 'enquiries opened', 10000);
  check('a Sales Engineer name opens their enquiries', true);

  // ---- phone width
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await evaluate(`document.querySelector('.nav-item[data-view="statepanel"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shDashRoot .shd-kpi:not(.shd-skel)').length === 6`), 'dashboard at 390', 20000);
  await new Promise((r) => setTimeout(r, 800));
  const fit = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('at 390 px there is no horizontal page scroll', fit.doc <= fit.vw, JSON.stringify(fit));
  const f2 = await shot('state-head-dashboard-390.png');
  check('phone screenshot written', fs.existsSync(f2), f2);
  await cdp('Emulation.clearDeviceMetricsOverride');

  // ---- the Super Admin keeps the existing State Panel
  const SM = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Karnataka Sales Manager', 'sm.ka.' || abs(random()) || '@technopac.test', 'x', 'staff', 'sales_manager', 'team_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  await openAs(users.admin);
  await evaluate(`(document.querySelector('.nav-item[data-view="statepanel"]') || {}).click && document.querySelector('.nav-item[data-view="statepanel"]').click(); true`);
  await new Promise((r) => setTimeout(r, 1500));
  // Since the 25 Oct redesign every role has the same sidebar look (owner request); the Super Admin still keeps the
  // existing State Panel: no State Head dashboard, not the reference panel (shd-ref), no State Head-only screens (shx:).
  const bh = await evaluate(`({ dash: !!document.getElementById('shDashRoot'), on: document.getElementById('view-statepanel').classList.contains('shd-on'), ref: document.body.classList.contains('shd-ref'),
    shx: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.dataset.shdView.startsWith('shx:')).length })`);
  check('the Super Admin keeps the existing State Panel (no State Head dashboard, State Head-only screens or reference-panel styling)', !bh.dash && !bh.on && !bh.ref && bh.shx === 0, JSON.stringify(bh));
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
