'use strict';

/**
 * Service Engineer 2.09 completion, headless Chrome (isolated DB / server): My Portal shows My month, a dispatched spare
 * (confirmed with Received) and the repeat marker; the job sheet shows earlier service, the contact log (call outcome +
 * callback) and Fixed remotely; an AMC visit shows the maintenance checklist; the Super Admin edits the checklist.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'service-engineer-2-09-browser', isolate: true });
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
  const now = Date.now(); const DAY = 86400000; const ENG = users.serviceKA; const SA = users.admin;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'state_wise','Karnataka','Karnataka',1,0,?)");
  const SM = U.run('Service Manager KA 209b', 'sm209b@t.test', 'service_manager', now).lastInsertRowid;
  const ST = U.run('Stores KA 209b', 'st209b@t.test', 'purchase', now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,created_at) VALUES ('ENQ-209B','Ravi Foods','Ravi Foods Pvt','9876500219','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?)").run(now - 400 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount, installation_completed_at, installation_status) VALUES ('ORD-209B','ENQ-209B','Pouch Packing Machine','590000','Installed',?,590000,?,'completed')").run(now - 300 * DAY, now - 280 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MCH-209B','TP-209B','VFFS PK-300','ENQ-209B','ORD-209B',?,?)").run(now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-209B','ORD-209B','ENQ-209B',?,?,4,'active')").run(now - 10 * DAY, now + 355 * DAY);
  const T = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, product, complaint, status, priority, owner_id, lead_id, machine_id, machine_serial_number, created_at, updated_at, logged_by, closed_at, problem_cause, action_taken)
    VALUES (?, 'Ravi Foods', 'Ravi Foods Pvt', '9876500219', 'Karnataka', 'Mysuru', 'Pouch Packing Machine', ?, ?, 'normal', ?, 'ENQ-209B', 'MCH-209B', 'TP-209B', ?, ?, ?, ?, ?, ?)`);
  T.run('SC-209B-OLD', 'Sealing jaw not heating', 'closed', ENG, now - 30 * DAY, now - 25 * DAY, SM, now - 25 * DAY, 'Heater loose', 'Tightened heater');
  T.run('SC-209B-A', 'Display flickers <b>x</b>', 'assigned', ENG, now - DAY, now - DAY, SM, null, null, null);
  db.prepare("INSERT INTO service_visits (id, lead_id, amc_id, scheduled_date, status, owner_id, created_at) VALUES ('SV-209B-PM','ENQ-209B','AMC-209B',?,'upcoming',?,?)").run(today, ENG, now);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-209B','Heater','H-1','pcs',5,1,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, created_at, decided_by, decided_at) VALUES ('SPR-209B','SP-209B',1,?,'dispatched',?,?,?)").run(ENG, now, ST, now);
  tb.checkInToday(db, [ENG]); // field staff make changes only after the day's check-in (existing rule)
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await json('PUT', '/api/service-ops/rules', { pm_checklist_items: ['Belt tension', 'Sealing jaw temperature'] }, SA);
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


  // ---- engineer: My Portal
  await openAs(ENG);
  await evaluate(`(() => { if (typeof showView === 'function') showView('myportal'); if (typeof window.loadServiceDashboard === 'function') window.loadServiceDashboard(); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#sedRoot [data-sed-filter="pending"]')`), 'engineer tiles', 25000);
  await evaluate(`document.querySelector('#sedRoot [data-sed-filter="pending"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#sedRoot .sed-job[data-job="ticket:SC-209B-A"]')`), 'engineer jobs', 10000);
  const top = await evaluate(`(() => { const t = document.getElementById('sedRoot').innerText; return { month: /My month:/.test(t), spare: !!document.querySelector('[data-sed-recv="SPR-209B"]'), repeat: /Repeat:/.test(document.querySelector('.sed-job[data-job="ticket:SC-209B-A"]').innerText), xss: !!document.querySelector('#sedRoot b') && [...document.querySelectorAll('#sedRoot b')].some((b) => b.textContent === 'x') }; })()`);
  check('screen: My Portal shows My month, the dispatched spare and the repeat marker (text kept safe)', top.month && top.spare && top.repeat && !top.xss, JSON.stringify(top));
  await evaluate(`document.querySelector('[data-sed-recv="SPR-209B"]').click(); true`);
  await waitFor(() => db.prepare('SELECT received_at FROM spare_part_requests WHERE id = ?').get('SPR-209B').received_at, 'spare received', 10000);
  check('screen: "Received" confirms the spare', true);

  // job sheet of the ticket: contact log with a callback, history, remote fix button
  await waitFor(() => evaluate(`!!document.querySelector('[data-sed-sheet="ticket:SC-209B-A"]')`), 'job sheet button', 10000);
  await evaluate(`document.querySelector('[data-sed-sheet="ticket:SC-209B-A"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('sedCommSave') && /SC-209B-OLD/.test(document.getElementById('sedHist').innerText) && !!document.getElementById('sedRemote')`), 'sheet with contact, history and remote fix', 15000);
  check('screen: the job sheet shows earlier service and offers "Fixed remotely"', true);
  await evaluate(`(() => { document.getElementById('sedCommOut').value = 'callback'; document.getElementById('sedCommWhat').value = 'Asked to call after lunch'; document.getElementById('sedCommNext').value = '${today}'; document.getElementById('sedCommSave').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT id FROM service_comms WHERE entity_id = 'SC-209B-A' AND next_followup_date = ?").get(today), 'call saved', 10000);
  await waitFor(() => evaluate(`/Callbacks due/.test(document.getElementById('sedRoot').innerText)`), 'callback on the dashboard', 10000);
  check('screen: a call outcome with a callback is saved and shows as due', true);
  await evaluate(`(() => { const w = document.getElementById('sedModal'); if (w) { w.hidden = true; w.innerHTML = ''; } return true; })()`);

  // job sheet of the AMC visit: checklist
  await evaluate(`document.querySelector('[data-sed-sheet="visit:SV-209B-PM"]').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('sedChkWrap').hidden && document.querySelectorAll('[data-chk-st]').length === 2`), 'checklist', 15000);
  await evaluate(`(() => { document.querySelector('[data-chk-st="0"]').value = 'ok'; document.querySelector('[data-chk-st="1"]').value = 'attention'; document.querySelector('[data-chk-note="1"]').value = 'Reads low'; document.getElementById('sedChkSave').click(); return true; })()`);
  await waitFor(() => db.prepare('SELECT pm_checklist_json FROM service_visits WHERE id = ?').get('SV-209B-PM').pm_checklist_json, 'checklist saved', 10000);
  check('screen: the engineer fills in the maintenance checklist', notes(SM, '%SV-209B-PM%attention%') === 1);
  check('screen: no console errors or failed calls for the engineer', problems.length === 0, problems.join(' | '));

  // ---- Super Admin: the shared service rules hold the checklist and the remote-fix switch
  await openAs(SA);
  await evaluate(`(async () => { saConsoleGo('panels', { panel: '2-10', ps: 'workflow' }); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#sacScWf [name="pm_checklist_items"]') && !!document.querySelector('#sacScWf [name="remote_fix_allowed"]')`), 'workflow form', 20000);
  await evaluate(`(() => { const f = document.getElementById('sacScWf'); f.querySelector('[name="pm_checklist_items"]').value = 'Belt tension\\nSealing jaw temperature\\nAir pressure'; f.requestSubmit(); return true; })()`);
  await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 10000);
  await evaluate(`(() => { document.getElementById('sacReasonText').value = 'Air pressure added to the maintenance checklist'; document.querySelector('#sacReasonForm button[type="submit"]').click(); return true; })()`);
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'service_ops_rules'").get(); return r && (JSON.parse(r.value).pm_checklist_items || []).length === 3; }, 'checklist saved by SA', 15000);
  check('screen: the Super Admin edits the checklist (reason asked and given)', true);
  check('screen: no console errors or failed calls for the Super Admin', problems.length === 0, problems.join(' | '));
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
