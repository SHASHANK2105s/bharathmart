'use strict';

/**
 * HR / Attendance panel, spec 2.15 (isolated DB / server, sample employees), headless Chrome.
 * The HR Administrator lands on the HR panel (10 cards, 10 tabs, first in the menu; the old screens stay); creates an
 * employee through the dialog (login stays off); approves a correction; approves leave after the manager; every tab
 * loads without an error; a card opens its records; XSS-safe; no console errors; fits 390 px. An employee opens
 * "My leave & corrections" from the Attendance screen and applies for leave; the manager decides it from their team
 * section; Sales users get no HR menu; the Super Admin opens HR from More modules and gives HR rights.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'hr-browser', isolate: true });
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
  try {
    await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  } catch (err) {
    const state = await evaluate(`({ url: location.href, title: document.title, text: document.body.innerText.slice(0, 1200), load: typeof initialLoadComplete === 'undefined' ? 'undefined' : initialLoadComplete, user: typeof currentUser === 'undefined' ? null : currentUser, hrMenuAllowed: window._hrPanelAllowed, errors: window.__qaErrors || [] })`).catch(() => null);
    throw new Error(`${err.message}; page state: ${JSON.stringify(state)}; browser errors: ${problems.join(' | ')}`);
  }
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

const fill = (vals) => evaluate(`(() => { const d = document.querySelector('dialog.fin-dialog[open]'); if (!d) return false; const v = ${JSON.stringify(vals)}; for (const [k, x] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (!el) return 'missing ' + k; el.value = x; } d.querySelector('button[value="ok"]').click(); return true; })()`);
const dialogOpen = () => evaluate(`!!document.querySelector('dialog.fin-dialog[open]')`);

async function run() {
  const now = Date.now(); const DAY = 86400000; const SA = users.admin; const SE = users.rajesh;
  const day = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department, manager_id, joining_date) VALUES (?,?,'x','staff',?,'self_leads_only','Karnataka','Bengaluru',1,0,?,'Active',?,?,?,'2024-01-01')");
  const HR = U.run('Screen HR Admin', 'hr.screen@sample.test', 'hr_admin', now, 'TP-0801', 'HR', null).lastInsertRowid;
  const MGR = U.run('Screen Manager', 'mgr.screen@sample.test', 'sales_manager', now, 'TP-0802', 'Sales', null).lastInsertRowid;
  const EMP = U.run('Screen Employee', 'emp.screen@sample.test', 'sales_engineer', now, 'TP-0803', 'Sales', MGR).lastInsertRowid;
  db.prepare("UPDATE users SET access_scope = 'all_india' WHERE id = ?").run(HR); db.prepare("UPDATE users SET access_scope = 'branch_wise' WHERE id = ?").run(MGR);
  U.run('<img src=x onerror="window.__xss=1">', 'xss@sample.test', 'sales_engineer', now, 'TP-0804', '<b>Dept</b>', null);
  const IST = 5.5 * 3600000; let past = null; for (let i = 2; i < 10; i++) { const d = day(-i); if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) { past = d; break; } }
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,NULL,'checked_in','[]',?)").run(EMP, past, Date.parse(`${past}T00:00:00Z`) - IST + 9.5 * 3600000, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const corr = await json('POST', '/api/hr/corrections', { work_date: past, kind: 'missed_check_out', requested_check_out: '18:30', reason: 'Forgot to check out' }, EMP);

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
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const pane = () => evaluate(`document.getElementById('hrPane').textContent`);
  const errBox = () => evaluate(`!!document.querySelector('#hrPane .prod-status-error') || !document.getElementById('hrErr').hidden`);
  const fillH = (vals) => evaluate(`(() => { const d = document.querySelector('dialog.hr-dialog[open]'); if (!d) return false; const v = ${JSON.stringify(vals)}; for (const [k, x] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (!el) return 'missing ' + k; if (el.type === 'checkbox') el.checked = !!x; else el.value = x; } d.querySelector('button[value="ok"]').click(); return true; })()`);
  const dlg = () => evaluate(`!!document.querySelector('dialog.hr-dialog[open]')`);
  const go = (k) => evaluate(`(() => { const b = document.querySelector('#shdNav [data-shd-view="hrpanel>${k}"]') || document.querySelector('#hrTabs [data-tab="${k}"]'); b.click(); return true; })()`);
  const ready = () => evaluate(`document.getElementById('view-hrpanel')?.classList.contains('active') && document.querySelectorAll('#hrKpis .prod-kpi:not(.prod-skel)').length >= 6 && document.querySelectorAll('#hrKpisAct .prod-kpi').length >= 5`);

  await openAs(HR);
  await waitFor(ready, 'hr panel', 25000);
  const info = await evaluate(`(() => { const nav = [...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView); return { nav, title: document.getElementById('hrTitle').textContent, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: the HR Administrator lands on the HR Dashboard (summary + action-required cards); 14 HR sections first in the sidebar; own Attendance stays', corr.status === 201 && info.nav[0] === 'hrpanel>dashboard' && info.nav.filter((x) => x.startsWith('hrpanel>')).length === 14 && info.nav.includes('attendance') && info.title === 'Dashboard' && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('hr-1366.png');

  // create an employee
  await go('employees');
  await waitFor(() => evaluate(`!!document.querySelector('#hrPane [data-act="new"]')`), 'employees tab', 15000);
  check('screen: employee list escapes names (no script runs)', !(await evaluate('window.__xss === 1')) && /<img src=x/.test(await pane()));
  await evaluate(`document.querySelector('#hrPane [data-act="new"]').click(); true`);
  await waitFor(dlg, 'new employee dialog', 10000);
  await fillH({ name: 'Screen Joiner', email: 'joiner.screen@sample.test', branch: 'Bengaluru', state: 'Karnataka', joining_date: day(-1) });
  await waitFor(() => !!db.prepare("SELECT id FROM users WHERE email = 'joiner.screen@sample.test'").get(), 'employee created', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.hr-wide[open]')`), 'profile opens', 10000);
  const prof = await evaluate(`document.querySelector('dialog.hr-wide[open]').textContent`);
  await shot('hr-employee.png');
  await evaluate(`document.querySelector('dialog.hr-wide[open] [data-close]').click(); true`);
  const ju = db.prepare("SELECT account_status, employee_code FROM users WHERE email = 'joiner.screen@sample.test'").get();
  check('screen: a new employee is created through the dialog with the next ID; the profile opens; the login is off (invited)', ju.account_status === 'invited' && /^TP-\d{4}$/.test(ju.employee_code) && /Login invited/.test(prof) && /Leave balance/.test(prof), JSON.stringify(ju));

  // correction decided
  await go('dashboard'); await waitFor(ready, 'dashboard again', 15000);
  await evaluate(`document.querySelector('#hrKpiWrap [data-card="corr_pending"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelector('#shdNav [data-shd-view="hrpanel>exceptions"]').classList.contains('active') && !!document.querySelector('#hrPane [data-act="corr"]')`), 'card -> exceptions (correction requests)', 15000);
  await evaluate(`document.querySelector('#hrPane [data-act="corr"]').click(); true`);
  await waitFor(dlg, 'correction dialog', 5000);
  await fillH({ decision: 'approve', note: 'Confirmed with the manager' });
  await waitFor(() => db.prepare('SELECT status FROM attendance_corrections WHERE id = ?').get(corr.body.id).status === 'approved', 'correction approved', 10000);
  const ar = db.prepare('SELECT check_out_at, original_check_out_at FROM attendance WHERE user_id = ? AND work_date = ?').get(EMP, past);
  check('screen: the Pending corrections card opens the Exceptions desk filtered to correction requests; HR approves it; the punch is updated and the original kept', ar.check_out_at != null && ar.original_check_out_at == null && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'hr_correction_approved'").get().n === 1);

  // every tab
  const tabKeys = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view^="hrpanel>"]')].map((b) => b.dataset.shdView.split('>')[1])`);
  const bad = [];
  for (const k of tabKeys) {
    await go(k);
    await waitFor(async () => !/^Loading…$/.test((await pane()).trim()), `tab ${k}`, 15000);
    if (await errBox()) bad.push(k);
    if (k === 'reports' && !(await evaluate(`!!document.querySelector('#hrPane a[href*="/api/hr/reports/export"]')`))) bad.push('no-export-link');
  }
  check('screen: every HR section (14) loads without an error; export links with the export right', bad.length === 0 && tabKeys.length === 14, JSON.stringify(bad));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await go('dashboard');
  await new Promise((r) => setTimeout(r, 600));
  const mob = await evaluate(`({ doc: document.documentElement.scrollWidth, vw: window.innerWidth, compactMenu: document.querySelector('#shdNav')?.dataset.saMob === '1' && !!document.querySelector('#saMobMenuBtn') })`);
  await shot('hr-390.png');
  await evaluate(`document.getElementById('saMobMenuBtn')?.click(); true`);
  await waitFor(() => evaluate(`document.body.classList.contains('sa-mob-open')`), 'HR phone menu open');
  const fullMenu = await evaluate(`({ open: document.body.classList.contains('sa-mob-open'), expensesVisible: [...document.querySelectorAll('#shdNav [data-shd-view]')].some((b) => /Expenses/.test(b.textContent) && b.offsetParent !== null) })`);
  await evaluate(`document.getElementById('saMobMenuBtn')?.click(); true`);
  check('screen: HR phone menu fits and exposes the full navigation without page-level horizontal scrolling', mob.doc <= mob.vw + 1 && mob.compactMenu && fullMenu.open && fullMenu.expensesVisible, JSON.stringify({ ...mob, ...fullMenu }));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  check('screen: no console errors, uncaught exceptions or failed API calls for HR', problems.length === 0, problems.join(' | '));

  // employee self-service
  await openAs(EMP);
  const seNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  await evaluate(`(document.querySelector('#shdNav [data-shd-view="attendance"]') || document.querySelector('.nav-item[data-view="attendance"]')).click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('hrMyBtn') && document.getElementById('view-attendance').classList.contains('active')`), 'attendance + My leave button', 15000);
  await evaluate(`document.getElementById('hrMyBtn').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-myhr')?.classList.contains('active') && /Leave balance/.test(document.getElementById('myhrRoot')?.textContent || '')`), 'my leave page', 15000);
  await waitFor(() => evaluate(`(() => { const c = document.getElementById('tpBoot'); return !c || c.hidden || getComputedStyle(c).display === 'none' || getComputedStyle(c).opacity === '0'; })()`), 'boot cover gone', 9000).catch(() => {});
  await shot('hr-mine.png');
  await evaluate(`document.querySelector('#myhrRoot [data-act="apply"]').click(); true`);
  await waitFor(dlg, 'apply dialog', 5000);
  let fd = null; for (let i = 8; i < 30; i++) { const d = day(i); if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) { fd = d; break; } }
  await fillH({ leave_code: 'CL', start_date: fd, end_date: fd, reason: 'Screen test leave' });
  await waitFor(() => !!db.prepare("SELECT id FROM employee_leaves WHERE user_id = ? AND reason = 'Screen test leave'").get(EMP), 'leave saved', 10000);
  await waitFor(() => evaluate(`/with manager/i.test(document.getElementById('myhrRoot').textContent)`), 'leave listed', 10000);
  check('screen: an employee opens My leave & corrections from Attendance and applies for leave (to the manager first); no HR menu', !seNav.includes('hrpanel') && problems.length === 0, `${JSON.stringify(seNav)} ${problems.join(' | ')}`);

  // manager decides from the team section
  await openAs(MGR);
  await evaluate(`document.querySelector('.nav-item[data-view="myhr"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#myhrRoot [data-act="team"]')`), 'team leave', 15000);
  await evaluate(`document.querySelector('#myhrRoot [data-act="team"]').click(); true`);
  await waitFor(dlg, 'team decision dialog', 5000);
  await fillH({ decision: 'approve', note: 'Fine' });
  await waitFor(() => db.prepare("SELECT manager_status FROM employee_leaves WHERE user_id = ? AND reason = 'Screen test leave'").get(EMP).manager_status === 'approved', 'manager approved', 10000);
  check('screen: the reporting manager approves from their team section', true);

  // HR final approval
  await openAs(HR);
  await waitFor(ready, 'hr panel again', 25000);
  await go('leave');
  await waitFor(() => evaluate(`!!document.querySelector('#hrPane [data-act="decide"]')`), 'leave decide', 15000);
  await evaluate(`document.querySelector('#hrPane [data-act="decide"]').click(); true`);
  await waitFor(dlg, 'leave dialog', 5000);
  await fillH({ decision: 'approve', note: '' });
  await waitFor(() => db.prepare("SELECT status FROM employee_leaves WHERE user_id = ? AND reason = 'Screen test leave'").get(EMP).status === 'approved', 'leave approved', 10000);
  check('screen: HR gives the final leave approval', true);

  // Sales user
  await openAs(SE);
  const sNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: Sales users get no HR menu', !sNav.includes('hrpanel'), JSON.stringify(sNav));

  // Super Admin
  await openAs(SA);
  // 12 Dec 2026: the HR panel (2-15) now has its own Control Centre pages; the button that opens the HR screen is on its Overview page.
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin opens a panel's own screen from Panel Control >
  // that panel > "Open the panel's own screen" (the old per-panel menu items are gone).
  const opened = await evaluate(`(async () => { saConsoleGo('panels', { panel: '2-15', ps: 'overview' }); for (let i = 0; i < 100; i += 1) { const b = document.querySelector('#sacRoot [data-hr-open]'); if (b) { b.click(); return true; } await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#hrKpis .prod-kpi:not(.prod-skel)').length >= 6 && document.querySelectorAll('#hrTabs .prod-tab').length === 14 && !document.getElementById('hrTabs').hidden`), 'super admin hr (section row, no HR sidebar)', 20000);
  await go('settings');
  await waitFor(() => evaluate(`!!document.querySelector('#hrPane [data-act="grant"]')`), 'settings', 15000);
  await evaluate(`document.querySelector('#hrPane [data-act="grant"]').click(); true`);
  await waitFor(dlg, 'grant dialog', 10000);
  await fillH({ user_id: String(MGR), preset: 'hr_executive', reason: 'Grant HR Executive access for browser verification', confirmed: true });
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'hr_settings'").get(); return r && JSON.parse(r.value).rights[String(MGR)]; }, 'rights saved', 10000);
  check('screen: the Super Admin opens HR from More modules and gives HR Executive rights in Settings', opened);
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
