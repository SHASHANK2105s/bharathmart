'use strict';

/**
 * Sales Manager panel, spec 2.5 (isolated DB / server), headless Chrome.
 * The Sales Manager lands on the panel (14 cards, 10 tabs with "Sales Engineers" since 19 Dec, State Head dashboard not shown); a card opens its records;
 * assigns an enquiry with a method (preview, then assign); a reassignment needs a reason; escalates an enquiry; approves a
 * discount within authority; pipeline board with the configured stages; every other tab loads; no export link without
 * the right; XSS-safe; no console errors; fits 1366 and 390 px. A State Head keeps the State Head dashboard. The Super
 * Admin's "Sales Manager rules" card loads and saves.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-manager-browser', isolate: true });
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
// 5 Dec 2026 (Copilot round 2): on a busy machine the 3rd/4th sign-in in the same Chrome sometimes hits a CDP or
// page-load timeout (seen as "CRM loaded" / "CDP timeout Page.navigate"; it passed 15/15 on the next run). One retry
// of the whole sign-in keeps the run honest - a real load failure still fails twice.
async function openAs(userId) {
  try { await openAsOnce(userId); } catch (err) {
    console.log(`  (sign-in retry after: ${err.message})`);
    await openAsOnce(userId);
  }
}
async function openAsOnce(userId) {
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
  const now = Date.now(); const DAY = 86400000; const SA = users.admin; const SH = users.shKA;
  const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, manager_id, assigned_cities, assigned_products, availability_status) VALUES (?,?,'x','staff',?,?,'Karnataka','Karnataka',1,0,?,?,?,?,'Active')");
  const SM = U.run('Screen Sales Manager', 'smb@sm.test', 'sales_manager', 'team_wise', now, null, null, null).lastInsertRowid;
  const SE1 = U.run('Mysuru Engineer', 'smb1@sm.test', 'sales_engineer', 'self_leads_only', now, SM, 'Mysuru', 'Pouch Packing Machine').lastInsertRowid;
  const SE2 = U.run('Hubli Engineer', 'smb2@sm.test', 'sales_engineer', 'self_leads_only', now, SM, 'Hubli', 'Capping Machine').lastInsertRowid;
  // 10 Dec 2026: since Inside Sales Batch 1 an engineer can only receive an enquiry when they have verified
  // structured coverage (state + city + product) and are checked in today. Give both engineers real coverage of
  // the test cities (Mysuru, Hubballi) and a check-in, so the assign/reassign steps exercise the real rule.
  // All Products is used because the test enquiries carry item names, while catalogue matching is by family.
  const coverage = require('../services/sales-engineer-coverage');
  [SE1, SE2].forEach((id) => {
    const saved = coverage.validateAndSave(id, { states: [{ state: 'Karnataka', cities: ['Mysuru', 'Hubballi'] }], product_families: [], all_products: true });
    if (saved && saved.ok === false) throw new Error('coverage seed failed: ' + JSON.stringify(saved));
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(id, dayShift(0), now, now);
  });
  require('../services/machine-type').ensureColumn();
  const L =db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka',?,'Karnataka',?,?,?,?,?)");
  L.run('ENQ-B1', 'Ravi', 'Mysuru Foods', '9822200001', 'Mysuru', 'Inside Sales', 'Pouch Packing Machine', 'new', null, now - 3600000);
  L.run('ENQ-B2', 'Asha', '<img src=x onerror="window.__xss=1">', '9822200002', 'Hubli', 'Website', 'Capping Machine', 'contacted', SE1, now - 20 * DAY);
  L.run('ENQ-B3', 'Mani', 'Owned Snacks', '9822200003', 'Mysuru', 'Website', 'Pouch Packing Machine', 'contacted', SE1, now - 9 * DAY);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-B1','ENQ-B3','Follow-up Call',?,?, 'open', ?)").run(SE1, dayShift(-2), now - 5 * DAY);
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, discount_pct, discount_reason, created_by, created_at, updated_at, net_amount, total_amount, version_number, product_category, transaction_type, required_approver_tier, current_approver_tier)
    VALUES ('QT-B1','ENQ-B3','VFFS','800000','draft','pending',4,'Repeat customer',?,?,?,800000,944000,1,'Packaging Machinery','machine_quotation','sales_manager','sales_manager')`).run(SE1, now - 2 * DAY, now - 2 * DAY);
  // 10 Dec 2026: wait for this process's own staged migrations before the server opens the same file
  // (as the other browser suites do) — otherwise the two race and SQLite reports "database is locked".
  await require('../db').stageMigrationsPromise;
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
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SM);
  await evaluate(`document.querySelector('.nav-item[data-view="statepanel"]')?.click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#smKpis .prod-kpi:not(.prod-skel)').length === 14 && document.querySelectorAll('#smTabs .prod-tab').length === 10`), 'sales manager panel', 25000)
    .catch(async (e) => { throw new Error(`${e.message}: ${await evaluate(`JSON.stringify({ view: document.querySelector('.view.active')?.id, kpis: document.querySelectorAll('#smKpis .prod-kpi:not(.prod-skel)').length, tabs: [...document.querySelectorAll('#smTabs .prod-tab')].map((t) => t.textContent.trim()) })`).catch(() => '')}`); });
  const info = await evaluate(`(() => { const tops = new Set([...document.querySelectorAll('#smKpis .prod-kpi')].map((x) => Math.round(x.getBoundingClientRect().top))); return { rows: tops.size, sh: !!document.getElementById('shDashRoot'), on: document.getElementById('view-statepanel').classList.contains('sm-on'), title: document.getElementById('smTitle').textContent, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: the Sales Manager gets the panel (14 cards in 2 rows at 1366, 10 tabs); the State Head dashboard is not shown; nothing overflows', info.rows === 2 && !info.sh && info.on && /Screen Sales Manager/.test(info.title) && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('sales-manager-1366.png');
  await evaluate(`document.querySelector('#smKpis [data-card="overdue"]').click(); true`);
  await waitFor(() => evaluate(`/Overdue follow-ups/.test(document.getElementById('smPane').textContent) && /ENQ-B3/.test(document.getElementById('smPane').textContent)`), 'overdue card list', 10000);
  check('screen: a card opens its records', true);

  // escalate from the list
  await evaluate(`document.querySelector('#smPane [data-esc="ENQ-B3"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('smEscForm')`), 'escalation form', 5000);
  await evaluate(`document.getElementById('smEscD').value = 'Customer not answering for a week, need help'; document.querySelector('#smEscForm button[type="submit"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM escalation_requests WHERE subject_id = 'ENQ-B3'").get().n === 1, 'escalation saved', 10000);
  check('screen: Escalate sends an escalation with the reason', true);

  // assignment: preview, then assign
  await evaluate(`document.querySelector('#smTabs [data-tab="assignment"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('smAssignF') && !!document.querySelector('#smPane [data-sel="ENQ-B1"]')`), 'assignment tab', 10000);
  await evaluate(`(() => { const c = document.querySelector('#smPane [data-sel="ENQ-B1"]'); c.checked = true; c.dispatchEvent(new Event('change')); document.getElementById('smMethod').value = 'location'; document.getElementById('smPreview').click(); return true; })()`);
  await waitFor(() => evaluate(`/would go to/.test(document.getElementById('smPane').textContent)`), 'preview', 10000);
  const prevOk = await evaluate(`/would go to Mysuru Engineer/.test(document.getElementById('smPane').textContent.replace(/\\s+/g, ' '))`);
  check('screen: preview shows who would get it and writes nothing', prevOk && db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-B1'").get().owner_id == null);
  await evaluate(`(() => { const c = document.querySelector('#smPane [data-sel="ENQ-B1"]'); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } document.getElementById('smMethod').value = 'location'; document.querySelector('#smAssignF button[type="submit"]').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-B1'").get().owner_id === SE1, 'assigned', 10000);
  const histOk = await waitFor(() => evaluate(`/Team workload/.test(document.getElementById('smPane').textContent) && /assigned to/.test(document.getElementById('smPane').textContent) && /ENQ-B1/.test(document.getElementById('smPane').textContent.split('Assignment history')[1] || '')`), 'assignment pane reloaded', 15000).catch(() => false);
  check('screen: Assign selected (location) gives the Mysuru enquiry to the Mysuru engineer; the workload and history show', histOk);

  // reassignment needs a reason
  await evaluate(`document.querySelector('#smTabs [data-tab="enquiries"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('smReassign') && !!document.querySelector('#smPane [data-sel="ENQ-B3"]')`), 'enquiries tab', 10000);
  await evaluate(`(() => { const c = document.querySelector('#smPane [data-sel="ENQ-B3"]'); c.checked = true; c.dispatchEvent(new Event('change')); document.getElementById('smRaTo').value = '${SE2}'; document.querySelector('#smReassign button[type="submit"]').click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 1200));
  const stillSE1 = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-B3'").get().owner_id === SE1;
  await waitFor(() => evaluate(`!!document.querySelector('#smPane [data-sel="ENQ-B3"]')`), 'enquiries again', 10000);
  await evaluate(`(() => { const c = document.querySelector('#smPane [data-sel="ENQ-B3"]'); if (!c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } document.getElementById('smRaTo').value = '${SE2}'; document.getElementById('smRaWhy').value = 'Hubli engineer knows this customer'; document.querySelector('#smReassign button[type="submit"]').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-B3'").get().owner_id === SE2, 'reassigned', 10000);
  check('screen: reassigning without a reason is refused; with a reason it moves', stillSE1);

  // pipeline
  await evaluate(`document.querySelector('#smTabs [data-tab="pipeline"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#smPane .sm-col').length === 10`), 'pipeline board', 10000);
  check('screen: the pipeline board shows the 10 stages with stalled enquiries and my escalations', await evaluate(`/Stalled enquiries/.test(document.getElementById('smPane').textContent) && /ESC-/.test(document.getElementById('smPane').textContent)`));

  // quotations: approve within authority
  await evaluate(`document.querySelector('#smTabs [data-tab="quotations"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#smPane [data-qd="QT-B1"][data-a="approved"]')`), 'approve button', 10000);
  await evaluate(`document.querySelector('#smPane [data-qd="QT-B1"][data-a="approved"]').click(); true`);
  await waitFor(() => db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-B1'").get().approval_status === 'approved', 'approved', 10000);
  check('screen: Approve decides a discount within the manager\'s authority through the existing approval rules', true);
  await waitFor(() => evaluate(`!document.querySelector('#smPane [data-qd="QT-B1"]') && !!document.querySelector('#smPane [data-qf=""]')`), 'list refreshed', 10000);
  await evaluate(`document.querySelector('#smPane [data-qf=""]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#smPane [data-qhist="QT-B1"]')`), 'all quotations', 10000);
  await evaluate(`document.querySelector('#smPane [data-qhist="QT-B1"]').click(); true`);
  await waitFor(() => evaluate(`/Approval history/.test(document.getElementById('smPane').textContent)`), 'history', 10000);
  check('screen: quotation history opens', true);

  for (const [tab, re] of [['performance', 'Follow-ups done'], ['activity', 'Team activity'], ['highvalue', 'Open enquiries worth'], ['reports', 'Enquiry source report']]) {
    await evaluate(`document.querySelector('#smTabs [data-tab="${tab}"]').click(); true`);
    await waitFor(() => evaluate(`new RegExp(${JSON.stringify(re)}).test(document.getElementById('smPane').textContent)`), `${tab} tab`, 10000);
  }
  // 4-5 Dec 2026 (owner: SALES rights interchanged with the State Head): the Sales Manager now has report Export.
  check('screen: Performance, Activity, High value and Reports load; the export link shows (Export right is on by default)', await evaluate(`!!document.getElementById('smRepX')`));
  check('screen: customer text is shown as text (no script runs)', await evaluate(`typeof window.__xss === 'undefined'`));
  check('screen: no console errors or failed requests', problems.length === 0, problems.join(' | '));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('#smTabs [data-tab="enquiries"]').click(); true`);
  await new Promise((r) => setTimeout(r, 1200));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('smRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen (tables scroll inside)', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('sales-manager-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SH);
  await evaluate(`document.querySelector('.nav-item[data-view="statepanel"]')?.click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('shDashRoot')`), 'state head dashboard', 20000);
  check('screen: a State Head keeps the State Head dashboard (no Sales Manager panel)', await evaluate(`!document.getElementById('smRoot')`));

  await openAs(SA);
  await evaluate(`(() => { const b = document.querySelector('.nav-item[data-view="admin"]'); if (b) b.click(); if (typeof switchSetupPanel === 'function') switchSetupPanel('setup-panel-opsrules'); document.getElementById('smRulesCard').scrollIntoView(); return true; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#smrStages [data-sk]').length === 10 && document.getElementById('smrHv').value !== ''`), 'rules card', 15000);
  await evaluate(`document.getElementById('smrStall').value = '9'; document.getElementById('smrSave').click(); true`);
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'sales_manager_rules'").get(); return r && JSON.parse(r.value).stalled_days === 9; }, 'rules saved', 10000);
  check('screen: the Super Admin loads and saves the Sales Manager rules (Setup → Operations rules)', true);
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
