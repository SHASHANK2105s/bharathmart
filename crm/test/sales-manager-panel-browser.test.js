'use strict';

/**
 * Sales Manager panel (isolated DB / server): a Sales Manager gets the panel screens (Home, Tracker, Enquiries,
 * Quotations) narrowed to their TEAM (people reporting to them, across states), not a state. A team with one Karnataka
 * and one Tamil Nadu Sales Engineer, plus a Karnataka Sales Engineer outside the team, proves the boundary: dashboard,
 * enquiries, tracker, quotation queue, priority and export show the team only; State Head-only tools still refuse;
 * screens open from the sidebar labelled My Team; XSS-safe; no console errors. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-manager-panel-browser', isolate: true });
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
  const now = Date.now(); const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const mkUser = (name, email, tier, scope, state, managerId) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, manager_id, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, ?, ?, ?, 1, 0, ?)`).run(name, email, tier, scope, state, state, managerId, now).lastInsertRowid;
  const SM = mkUser('Team Sales Manager', 'sm.team@technopac.test', 'sales_manager', 'team_wise', 'Karnataka', null);
  const T1 = mkUser('Team SE Karnataka', 'se.t1@technopac.test', 'sales_engineer', 'self_leads_only', 'Karnataka', SM);
  const T2 = mkUser('Team SE Tamil Nadu', 'se.t2@technopac.test', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', SM);
  const OUT = users.rajesh; // Karnataka Sales Engineer outside the team
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,'Website',?,'assigned',?,?)`);
  L.run('ENQ-S1', 'Team KA One', 'Team KA One <img src=x onerror="window.__smXss=1"> Foods', '9845300001', 's1@s.test', 'Karnataka', 'Bengaluru', 'Karnataka', 'Pouch Packing Machine', T1, now - 60000);
  L.run('ENQ-S2', 'Team KA Two', 'Team KA Two Agro', '9845300002', 's2@s.test', 'Karnataka', 'Mysuru', 'Karnataka', 'Filling Machine', T1, now - 120000);
  L.run('ENQ-S3', 'Team TN One', 'Team TN One Packs', '9845300003', 's3@s.test', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Labeling Machine', T2, now - 180000);
  L.run('ENQ-X1', 'Outside One', 'Outside One Industries', '9845300009', 'x1@s.test', 'Karnataka', 'Hubli', 'Karnataka', 'Carton Sealing Machine', OUT, now - 240000);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  A.run('ENQ-S1', T1, 'call', 'Team call KA', now - 50 * 60000); A.run('ENQ-S3', T2, 'call', 'Team call TN', now - 40 * 60000); A.run('ENQ-X1', OUT, 'call', 'Outside call', now - 30 * 60000);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-S1','ENQ-S3','Follow-up Call',?,?,'open',?), ('TSK-X1','ENQ-X1','Follow-up Call',?,?,'open',?)").run(T2, today, now, OUT, today, now);
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id IN (?, ?, ?)').run(T1, T2, OUT);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const mkQ = async (lead, uid) => (await json('POST', '/api/quotations', { lead_id: lead, item: 'Pouch Packing Machine', discount_pct: 6, discount_reason: 'Competitor offer', items: [{ item_name: 'Pouch Packing Machine', quantity: 1, unit_price: 400000 }], valid_till: now + 30 * DAYMS }, uid)).body;
  const qIn = await mkQ('ENQ-S3', T2); const qOut = await mkQ('ENQ-X1', OUT);

  // ---------------- API: the team (across states), nothing else.
  const d = (await json('GET', '/api/state-head/dashboard', null, SM)).body || {};
  check('API dashboard: the Sales Manager counts only the team enquiries (3, across Karnataka and Tamil Nadu), labelled My Team', d.kpis && d.kpis.total_enquiries === 3 && d.scope_label === 'My Team' && d.kpis.total_sales_engineers === 2, `${d.kpis && d.kpis.total_enquiries} ${d.scope_label} team=${d.kpis && d.kpis.total_sales_engineers}`);
  const e = (await json('GET', '/api/state-head/enquiries', null, SM)).body || {};
  const eIds = (e.items || []).map((x) => x.id).sort();
  check('API enquiries: ENQ-S1, ENQ-S2, ENQ-S3 only; Assigned To lists the 2 team members', JSON.stringify(eIds) === '["ENQ-S1","ENQ-S2","ENQ-S3"]' && e.options.sales_engineers.map((x) => x.id).sort().join() === [T1, T2].sort().join(), `${eIds} se=${JSON.stringify(e.options && e.options.sales_engineers)}`);
  const t = (await json('GET', '/api/state-head/tracker', null, SM)).body || {};
  check('API tracker: only the team activity (2 calls, 1 open follow-up)', t.kpis && t.kpis.calls === 2 && t.kpis.pending_tasks === 1 && t.items.every((x) => x.lead_id.startsWith('ENQ-S')), JSON.stringify(t.kpis));
  const qa = (await json('GET', '/api/quotation-approvals', null, SM)).body || {};
  const qaIds = (qa.items || []).map((x) => x.id);
  check('API quotations: the team quotation is listed, the outside one is not', qaIds.includes(qIn.id) && !qaIds.includes(qOut.id), JSON.stringify(qaIds));
  const pIn = await json('PATCH', '/api/state-head/enquiries/ENQ-S3/priority', { priority: 'high' }, SM);
  const pOut = await json('PATCH', '/api/state-head/enquiries/ENQ-X1/priority', { priority: 'high' }, SM);
  check('API: priority on a team enquiry works; on an outside enquiry it is refused', pIn.status === 200 && pOut.status === 404 && db.prepare("SELECT priority FROM leads WHERE id='ENQ-X1'").get().priority === null, `${pIn.status} ${pOut.status}`);
  const csv = await (await fetch(`${server.baseUrl}/api/state-head/enquiries/export.csv`, { headers: { Cookie: `tp_token=${tokenFor(SM)}` } })).text();
  check('API: the Sales Manager export has only the 3 team rows', csv.split('\n').length === 4 && !csv.includes('ENQ-X1'), `lines=${csv.split('\n').length}`);
  const re = await json('GET', '/api/state-panel/assignment-candidates', null, SM);
  check('API: State Head-only tools (reassignment) still refuse a Sales Manager', re.status === 403, `${re.status}`);

  // ---------------- screens
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((tt) => tt.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((tt) => tt.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  await openAs(SM);
  await waitFor(() => evaluate(`!!document.getElementById('shdNav')`), 'sales manager sidebar', 15000);
  const nav = await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].map((b) => b.textContent.trim())`);
  check('screen: the Sales Manager gets the panel sidebar with Home, Tracker, Enquiries and Quotations', ['Home', 'Tracker', 'Enquiries', 'Quotations'].every((n) => nav.includes(n)), nav.join(', '));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Home').click(); true`);
  // 3 Dec 2026 (Sales Manager spec 2.5): Home is the Sales Manager panel (public/js/sm-ui.js), no longer the shared
  // State Head dashboard; it is tested in sales-manager-browser.test.js / sales-manager-verification.js.
  await waitFor(() => evaluate(`/^Sales Manager · /.test(document.getElementById('smTitle')?.textContent || '') && document.querySelectorAll('#smKpis .prod-kpi:not(.prod-skel)').length === 14`), 'sales manager panel', 25000);
  check('screen: Home shows the Sales Manager panel (spec 2.5) for the team', await evaluate(`!document.getElementById('shDashRoot')`));
  await shot('sm-home-1600.png');
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Enquiries').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length === 3`), 'team enquiries', 25000);
  check('screen: Enquiries lists the 3 team enquiries, labelled My Team', await evaluate(`document.getElementById('sheState').textContent === 'My Team' && [...document.querySelectorAll('#sheMain tbody tr')].every((tr) => tr.dataset.eid.startsWith('ENQ-S'))`));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Tracker').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shtRoot .sht-kpi:not(.sht-skel)').length === 6`), 'team tracker', 25000);
  check('screen: Tracker shows the team activity (Total Calls = 2)', await evaluate(`document.querySelector('.sht-kpi .sht-kpi-value').textContent === '2'`));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Quotations').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shqMain tbody tr[data-qid]').length >= 1`), 'team quotations', 25000);
  const qRows = await evaluate(`[...document.querySelectorAll('#shqMain tbody tr[data-qid]')].map((tt) => tt.dataset.qid)`);
  check('screen: Quotations shows the team quotation only', qRows.includes(qIn.id) && !qRows.includes(qOut.id), JSON.stringify(qRows));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__smXss === undefined`));
  check('screen: no console errors or refused requests for the Sales Manager', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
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
