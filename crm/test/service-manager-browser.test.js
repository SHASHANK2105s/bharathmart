'use strict';

/**
 * Service Manager panel, spec 2.8 (isolated DB / server), headless Chrome.
 * Lands on the panel (16 cards, 12 tabs, first in the menu, Service Desk kept); a card opens its tickets; engineers are
 * scored and one is assigned from the ticket; an internal remark is saved; the engineer report is approved; every tab
 * loads; export link with the right; XSS-safe; no console errors; fits 1366 and 390 px; a coordinator does not get it;
 * the Super Admin opens it and saves the service rules.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'service-manager-browser', isolate: true });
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
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  const now = Date.now(); const DAY = 86400000; const SA = users.admin;
  const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, assigned_cities, skills, availability_status) VALUES (?,?,'x','staff',?,?,'Karnataka','Karnataka',1,0,?,?,?,'Active')");
  const SM = U.run('Screen Service Manager', 'svmb@t.test', 'service_manager', 'state_wise', now, null, null).lastInsertRowid;
  const SUP = U.run('Screen Coordinator', 'svmc@t.test', 'support', 'state_wise', now, null, null).lastInsertRowid;
  const E1 = U.run('Screen VFFS Engineer', 'svme1@t.test', 'service_engineer', 'self_leads_only', now, 'Mysuru', 'VFFS').lastInsertRowid;
  U.run('Screen General Engineer', 'svme2@t.test', 'service_engineer', 'self_leads_only', now, 'Hubli', null);
  const C = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, branch, product, complaint, priority, status, owner_id, logged_by, created_at, updated_at, assigned_at, visit_scheduled_date, problem_cause, action_taken, resolved_at)
    VALUES (?,?,?,?,'Karnataka',?,'Karnataka',?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  C.run('SC-B1', 'Ravi', 'Mysuru Foods', '9833300001', 'Mysuru', 'VFFS Machine', 'Sealing jaw not heating', 'high', 'new', null, SUP, now - 3 * 3600000, now, null, null, null, null, null);
  C.run('SC-B2', 'Asha', '<img src=x onerror="window.__xss=1">', '9833300002', 'Hubli', 'Capper', 'Torque issue', 'normal', 'visit_scheduled', E1, SUP, now - 3 * DAY, now, now - 3 * DAY, dayShift(-1), null, null, null);
  C.run('SC-B3', 'Mani', 'Report Snacks', '9833300003', 'Mysuru', 'VFFS Machine', 'Film tracking', 'normal', 'resolved', E1, SUP, now - 2 * DAY, now, now - 2 * DAY, null, 'Roller worn', 'Replaced roller', now - 3600000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */ && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (decision F)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SM);
  await waitFor(() => evaluate(`document.getElementById('view-svcmgr')?.classList.contains('active') && document.querySelectorAll('#svmKpis .prod-kpi:not(.prod-skel)').length === 16 && document.querySelectorAll('#svmTabs .prod-tab').length === 12`), 'service manager panel', 25000);
  const info = await evaluate(`(() => { const nav = [...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView); return { first: nav[0], desk: nav.includes('servicecomplaints'), title: document.getElementById('svmTitle').textContent, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: the Service Manager lands on the panel (16 cards, 12 tabs), first in the menu; the Service Desk stays in the menu', info.first === 'svcmgr' && info.desk && /Screen Service Manager/.test(info.title) && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('service-manager-1366.png');

  await evaluate(`document.querySelector('#svmKpis [data-card="unassigned"]').click(); true`);
  await waitFor(() => evaluate(`/SC-B1/.test(document.getElementById('svmPane').textContent) && !/SC-B2/.test(document.getElementById('svmPane').textContent)`), 'unassigned card list', 10000);
  check('screen: a card opens its filtered tickets', true);

  await evaluate(`document.querySelector('#svmPane [data-open="SC-B1"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('svmAssignBtn')`), 'ticket detail', 10000);
  await evaluate(`document.getElementById('svmAssignBtn').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmCand [data-eng]').length >= 1`), 'candidates', 10000);
  const firstName = await evaluate(`document.querySelector('#svmCand tbody tr td').textContent`);
  check('screen: engineers are scored, the skilled one first', /Screen VFFS Engineer/.test(firstName), firstName);
  await evaluate(`document.querySelector('#svmCand [data-eng]').click(); true`);
  await waitFor(() => db.prepare("SELECT owner_id FROM service_complaints WHERE id = 'SC-B1'").get().owner_id === E1, 'assigned', 10000);
  check('screen: assigning from the ticket works', true);

  await waitFor(() => evaluate(`!!document.querySelector('#svmComm textarea')`), 'comm form', 10000);
  await evaluate(`(() => { const f = document.getElementById('svmComm'); f.querySelector('textarea').value = 'Called the customer, line stopped'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM service_comms WHERE entity_id = 'SC-B1'").get().n === 1, 'remark saved', 10000);
  check('screen: an internal remark is saved on the ticket', true);

  await waitFor(() => evaluate(`!!document.getElementById('svmBack') && /Called the customer/.test(document.getElementById('svmPane').textContent)`), 'detail refreshed', 10000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="reviews"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svmPane [data-open="SC-B3"]')`), 'review list', 10000);
  await evaluate(`document.querySelector('#svmPane [data-open="SC-B3"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svmReview [data-rv="approve"]')`), 'review form', 10000);
  await evaluate(`document.querySelector('#svmReview [data-rv="approve"]').click(); true`);
  await waitFor(() => (db.prepare("SELECT status FROM service_report_reviews WHERE ticket_id = 'SC-B3' ORDER BY id DESC LIMIT 1").get() || {}).status === 'approved', 'report approved', 10000);
  check('screen: the manager reads the engineer report and approves it', true);

  for (const [tab, re] of [['assignment', 'Engineer workload'], ['visits', 'Visit list'], ['spares', 'Stores issues the parts'], ['quotations', 'Your limits'], ['amc', 'expired'], ['complaints', 'Customer satisfaction'], ['performance', 'Screen VFFS Engineer'], ['escalations', 'Raised by me'], ['reports', 'Download Excel']]) {
    await evaluate(`document.querySelector('#svmTabs [data-tab="${tab}"]').click(); true`);
    try { await waitFor(() => evaluate(`new RegExp(${JSON.stringify(re)}).test(document.getElementById('svmPane').textContent)`), `${tab} tab`, 10000); }
    catch (e) { throw new Error(`${e.message}: ${(await evaluate(`document.getElementById('svmPane').textContent`)).slice(0, 300)} | ${problems.join(' | ')}`); }
  }
  check('screen: every tab loads (assignment, visits calendar, spares, quotations, AMC, complaints, engineers, escalations, reports)', true);
  check('screen: the export link shows for a manager with the Export right', await evaluate(`!!document.querySelector('#svmPane a[href*="/api/service-manager/reports/export"]')`));
  check('screen: customer text is shown as text (no script runs)', await evaluate(`typeof window.__xss === 'undefined'`));
  check('screen: no console errors or failed requests', problems.length === 0, problems.join(' | '));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('#svmTabs [data-tab="tickets"]').click(); true`);
  await new Promise((r) => setTimeout(r, 1200));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('svmRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen (tables scroll inside)', w.doc <= w.vw + 1 && w.right <= w.vw + 1, JSON.stringify(w));
  await shot('service-manager-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SUP);
  const supNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: the coordinator does not get the Service Manager panel', !supNav.includes('svcmgr'), JSON.stringify(supNav));

  await openAs(SA);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin opens a panel's own screen from Panel Control >
  // that panel > "Open the panel's own screen" (the old per-panel menu items are gone).
  await evaluate(`(async () => { saConsoleGo('panels', { panel: '2-8', ps: 'status' }); for (let i = 0; i < 100; i += 1) { const b = document.querySelector('#sacRoot [data-open-view="svcmgr"]'); if (b) { b.click(); return true; } await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmTabs .prod-tab').length === 13`), 'super admin panel with rules', 20000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="rules"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svmRules [name="overload_max"]')`), 'rules form', 10000);
  await evaluate(`(() => { const f = document.getElementById('svmRules'); f.querySelector('[name="overload_max"]').value = '6'; f.requestSubmit(); return true; })()`);
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'service_ops_rules'").get(); return r && JSON.parse(r.value).overload_max === 6; }, 'rules saved', 10000);
  check('screen: the Super Admin opens the panel from More modules and saves the service rules', true);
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
