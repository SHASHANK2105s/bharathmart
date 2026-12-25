'use strict';

/**
 * Service Coordinator panel, spec 2.10 (isolated DB / server), headless Chrome.
 * Lands on the panel (12 cards, 14 sidebar sections); intake: search, use the machine (AMC
 * shown), duplicate warning, create -> forwarded ticket opens; a communication entry is saved; the customer's closure
 * confirmation closes a resolved ticket; a card opens its list; every tab loads; no export link without the right;
 * XSS-safe; no console errors; fits 1366 and 390 px; the Service Manager does not get it; the Super Admin opens it.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'service-coordinator-browser', isolate: true });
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
  const SM = U.run('Screen Service Manager', 'scdm@t.test', 'service_manager', 'state_wise', now, null, null).lastInsertRowid;
  const SUP = U.run('Screen Coordinator', 'scdc@t.test', 'support', 'state_wise', now, null, null).lastInsertRowid;
  const E1 = U.run('Screen Engineer', 'scde1@t.test', 'service_engineer', 'self_leads_only', now, 'Mysuru', 'VFFS').lastInsertRowid;
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-B1','Kiran','Hebbal Dairy','9833300009','Karnataka','Mysuru','Karnataka','Website','VFFS','won',?)").run(now - 400 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES ('ORD-B1','ENQ-B1','VFFS','100000',?,'Installed',?)").run(now - 380 * DAY, now - 360 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-B1','SN-B1','VFFS 300','ENQ-B1','ORD-B1',?,?)").run(now - 360 * DAY, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-B1','ORD-B1','ENQ-B1','VFFS',?,?,4,'active')").run(now - 300 * DAY, now + 60 * DAY);
  require('../services/service-ops-core').ensureSchema(); // adds forwarded_at / complaint_category / verified_*
  const C = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, branch, product, complaint, priority, status, owner_id, logged_by, created_at, updated_at, assigned_at, visit_scheduled_date, problem_cause, action_taken, resolved_at, forwarded_at, source, complaint_category)
    VALUES (?,?,?,?,'Karnataka',?,'Karnataka',?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Phone','Breakdown')`);
  C.run('SC-B1', 'Ravi', 'Mysuru Foods', '9833300001', 'Mysuru', 'VFFS Machine', 'Sealing jaw not heating', 'high', 'new', null, SUP, now - 3 * 3600000, now, null, null, null, null, null, now - 3 * 3600000);
  C.run('SC-B2', 'Asha', '<img src=x onerror="window.__xss=1">', '9833300002', 'Hubli', 'Capper', 'Torque issue', 'normal', 'visit_scheduled', E1, SUP, now - 3 * DAY, now, now - 3 * DAY, dayShift(1), null, null, null, null);
  C.run('SC-B3', 'Mani', 'Report Snacks', '9833300003', 'Mysuru', 'VFFS Machine', 'Film tracking', 'normal', 'resolved', E1, SUP, now - 2 * DAY, now, now - 2 * DAY, null, 'Roller worn', 'Replaced roller', now - 3600000, null);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const appr = await json('POST', '/api/service-manager/tickets/SC-B3/review', { action: 'approve', note: 'ok' }, SM);
  if (appr.status !== 200) throw new Error(`setup review ${appr.status} ${JSON.stringify(appr.body)}`);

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
  // 12 Dec 2026 (three-panel brief): the sidebar holds the panel's sections; #tpScp draws them and the register form and
  // the ticket page (#scdRoot) are shown inside.
  const pane = () => evaluate(`document.getElementById('scdPane')?.textContent || ''`);
  const section = async (key) => { await evaluate(`document.querySelector('#shdNav [data-shd-view="scp>${key}"]').click(); true`); };
  const listText = () => evaluate(`document.getElementById('tpScp')?.textContent || ''`);

  await openAs(SUP);
  await waitFor(() => evaluate(`document.getElementById('view-svccoord')?.classList.contains('active') && document.querySelectorAll('#tpScp .tp-card').length === 12`), 'coordinator panel', 25000);
  await evaluate(`window.confirm = () => true; window.prompt = () => 'done'; true`);
  const info = await evaluate(`(() => { const nav = [...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView); return { nav, text: document.getElementById('tpScp').textContent.slice(0, 200), doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: the coordinator lands on the Dashboard (12 cards), first of the 14 sections; no Service Manager panel', info.nav[0] === 'scp>dashboard' && info.nav.filter((v) => v.startsWith('scp>')).length === 14 && !info.nav.includes('svcmgr') && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('service-coordinator-1366.png');

  // intake
  await section('register');
  await waitFor(() => evaluate(`!!document.getElementById('scdFind')`), 'intake form', 10000);
  await evaluate(`(() => { const f = document.getElementById('scdFind'); f.querySelector('[name="q"]').value = 'SN-B1'; f.requestSubmit(); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#scdFound [data-mach]')`), 'machine found', 10000);
  check('screen: search shows the machine with its AMC', /AMC-B1/.test(await evaluate(`document.getElementById('scdFound').textContent`)));
  await evaluate(`document.querySelector('#scdFound [data-mach]').click(); true`);
  const filled = await evaluate(`(() => { const f = document.getElementById('scdIntake'); return { serial: f.querySelector('[name="machine_serial_number"]').value, phone: f.querySelector('[name="phone"]').value, cover: document.getElementById('scdCover').textContent }; })()`);
  check('screen: using the machine fills the customer and shows the cover', filled.serial === 'SN-B1' && filled.phone === '9833300009' && /AMC-B1/.test(filled.cover), JSON.stringify(filled));
  await evaluate(`(() => { const f = document.getElementById('scdIntake'); const p = f.querySelector('[name="phone"]'); p.value = '9833300001'; p.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`/Possible duplicate/.test(document.getElementById('scdDup').textContent) && /SC-B1/.test(document.getElementById('scdDup').textContent)`), 'duplicate warning', 10000);
  check('screen: an open ticket on the same phone shows a duplicate warning', true);
  await evaluate(`(() => { const f = document.getElementById('scdIntake'); const p = f.querySelector('[name="phone"]'); p.value = '9833300009'; p.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`document.getElementById('scdDup').textContent.trim() === ''`), 'warning cleared', 10000);
  await evaluate(`(() => { const f = document.getElementById('scdIntake'); f.querySelector('[name="name"]').value = 'Kiran'; f.querySelector('[name="complaint_category"]').value = 'Breakdown'; f.querySelector('[name="complaint"]').value = 'Cutter not cutting the pouch cleanly'; f.querySelector('[name="verified"]').checked = true; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM service_complaints WHERE phone = '9833300009'").get().n === 1, 'ticket created', 10000);
  const newId = db.prepare("SELECT id FROM service_complaints WHERE phone = '9833300009'").get().id;
  await waitFor(async () => /Waiting for the Service Manager/.test(await pane()) && new RegExp(newId).test(await pane()), 'new ticket detail', 10000);
  const nt = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(newId);
  check('screen: the ticket is created, forwarded to the Service Manager and opened', !nt.owner_id && !!nt.forwarded_at && nt.machine_serial_number === 'SN-B1' && !!nt.verified_at, JSON.stringify({ o: nt.owner_id, f: nt.forwarded_at }));

  await evaluate(`(() => { const f = document.getElementById('scdComm'); f.querySelector('textarea').value = 'Told the customer the manager will assign today'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM service_comms WHERE entity_id = ? AND summary LIKE 'Told the customer%'").get(newId).n === 1, 'comm saved', 10000);
  check('screen: a communication entry is saved on the ticket', true);

  // closure confirmation on the resolved ticket
  await section('tickets');
  await waitFor(() => evaluate(`!!document.querySelector('#tpScp [data-ticket="SC-B3"]')`), 'tickets list', 15000);
  await evaluate(`document.querySelector('#tpScp [data-ticket="SC-B3"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('scdClosure')`), 'closure form', 10000);
  await evaluate(`(() => { const f = document.getElementById('scdClosure'); f.querySelector('[name="customer_name"]').value = 'Mani'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare("SELECT status FROM service_complaints WHERE id = 'SC-B3'").get().status === 'closed', 'closed', 10000);
  check('screen: the customer\'s confirmation is recorded and the ticket closed', /Mani/.test(db.prepare("SELECT customer_confirmation FROM service_complaints WHERE id = 'SC-B3'").get().customer_confirmation || ''));

  await waitFor(() => evaluate(`!!document.getElementById('scdBack')`), 'detail', 10000);
  await evaluate(`document.getElementById('scdBack').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#tpScp [data-fs]') && document.getElementById('tpScp').getClientRects().length > 0`), 'back to the list', 10000);
  await evaluate(`(() => { const f = document.querySelector('#tpScp [data-fs]'); f.elements.queue.value = 'unassigned'; f.requestSubmit(); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#tpScp [data-ticket="SC-B1"]') && !document.querySelector('#tpScp [data-ticket="SC-B2"]')`), 'unassigned queue list', 10000);
  check('screen: the Unassigned queue shows only the tickets without an engineer', true);

  await section('visits');
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#tpScp [data-vtab="to_confirm"]'); if (b) b.click(); return !!b; })()`), 'visit tabs', 15000); // planned for tomorrow, customer not asked yet
  await waitFor(async () => /SC-B2/.test(await listText()), 'visits section', 15000);
  check('screen: Visit Coordination lists tomorrow\'s visit under Awaiting confirmation', true);
  await section('reports');
  await waitFor(async () => /rows/.test(await listText()), 'reports section', 15000);
  check('screen: no export link without the Export right', !(await evaluate(`!!document.querySelector('#tpScp a[href*="export"], #tpScp a[href*=".csv"], #tpScp a[download]')`)));
  check('screen: customer text is shown as text (no script runs)', await evaluate(`typeof window.__xss === 'undefined'`));
  check('screen: no console errors or failed requests', problems.length === 0, problems.join(' | '));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await section('tickets');
  await new Promise((r) => setTimeout(r, 1200));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('tpScp').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen (tables scroll inside)', w.doc <= w.vw + 1 && w.right <= w.vw + 1, JSON.stringify(w));
  await shot('service-coordinator-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SM);
  const smNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: the Service Manager does not get the coordinator panel', !smNav.some((v) => v === 'svccoord' || v.startsWith('scp>')), JSON.stringify(smNav));

  await openAs(SA);
  // The Super Admin opens the panel from Control Centre > Panel Control > 2.10 > Overview.
  await evaluate(`saConsoleGo('panels', { panel: '2-10', ps: 'overview' }); true`);
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#sacRoot [data-tp-open="dashboard"]'); if (b) b.click(); return !!b; })()`), 'coordinator page of the Control Centre', 20000);
  await waitFor(() => evaluate(`document.getElementById('view-svccoord')?.classList.contains('active') && document.querySelectorAll('#tpScp .tp-card').length === 12`), 'super admin opens coordinator panel', 20000);
  check('screen: the Super Admin opens the coordinator panel from Panel Control', true);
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
