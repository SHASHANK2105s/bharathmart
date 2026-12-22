'use strict';

/**
 * Branch Head panel (isolated DB / server): a Branch Head gets the State Head screens (Home, Tracker, Enquiries,
 * Quotations) narrowed to their branch. A second Karnataka branch (Mysuru) with its own Branch Head, Sales Engineer,
 * enquiries, activity and quotation proves the boundary both ways: the Mysuru Branch Head sees only Mysuru (dashboard,
 * enquiries, tracker, quotation queue, priority, export); the State Head still sees the whole state; ?state= cannot
 * widen; screens open from the sidebar with the branch label; XSS-safe; no console errors; a Sales Director is unchanged.
 * Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'branch-head-panel-browser', isolate: true });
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
  const SH = users.shKA; const SE = users.rajesh; const now = Date.now(); const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const kaBranch = db.prepare("SELECT id FROM branches WHERE lower(branch_name) = 'karnataka'").get();
  const mys = db.prepare("INSERT INTO branches (code, branch_name, state, city, is_active, created_at) VALUES ('KA-MYS','Mysuru Branch','Karnataka','Mysuru',1,?)").run(now).lastInsertRowid;
  const mkUser = (name, email, tier, scope, branch, branchId) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, branch_id, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, 'Karnataka', ?, ?, 1, 0, ?)`).run(name, email, tier, scope, branch, branchId, now).lastInsertRowid;
  const BH = mkUser('Mysuru Branch Head', 'bh.mysuru@technopac.test', 'branch_head', 'branch_wise', 'Mysuru Branch', mys);
  const SE_M = mkUser('Mysuru Sales Engineer', 'se.mysuru@technopac.test', 'sales_engineer', 'self_leads_only', 'Mysuru Branch', mys);
  const SM = mkUser('Team Sales Manager', 'sm.team@technopac.test', 'sales_manager', 'team_wise', 'Karnataka', kaBranch ? kaBranch.id : null);
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,branch_id,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,'Karnataka',?,?,?,'Website',?,'assigned',?,?)`);
  L.run('ENQ-B1', 'Bengaluru One', 'Bengaluru One Foods', '9845200001', 'b1@b.test', 'Bengaluru', 'Karnataka', kaBranch ? kaBranch.id : null, 'Pouch Packing Machine', SE, now - 60000);
  L.run('ENQ-B2', 'Bengaluru Two', 'Bengaluru Two Agro', '9845200002', 'b2@b.test', 'Bengaluru', 'Karnataka', kaBranch ? kaBranch.id : null, 'Filling Machine', SE, now - 120000);
  L.run('ENQ-B3', 'Bengaluru Three', 'Bengaluru Three Packs', '9845200003', 'b3@b.test', 'Bengaluru', 'Karnataka', kaBranch ? kaBranch.id : null, 'Labeling Machine', SE, now - 180000);
  L.run('ENQ-M1', 'Mysuru One', 'Mysuru One <img src=x onerror="window.__bhXss=1"> Foods', '9845200011', 'm1@b.test', 'Mysuru', 'Mysuru Branch', mys, 'Pouch Packing Machine', SE_M, now - 240000);
  L.run('ENQ-M2', 'Mysuru Two', 'Mysuru Two Industries', '9845200012', 'm2@b.test', 'Mysuru', 'Mysuru Branch', mys, 'Carton Sealing Machine', SE_M, now - 300000);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  A.run('ENQ-B1', SE, 'call', 'Bengaluru call', now - 50 * 60000); A.run('ENQ-M1', SE_M, 'call', 'Mysuru call', now - 40 * 60000); A.run('ENQ-M2', SE_M, 'visit', 'Mysuru visit', now - 30 * 60000);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-B1','ENQ-B1','Follow-up Call',?,?,'open',?), ('TSK-M1','ENQ-M1','Follow-up Call',?,?,'open',?)").run(SE, today, now, SE_M, today, now);
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id IN (?, ?)').run(SE, SE_M);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const mkQ = async (lead, uid) => (await json('POST', '/api/quotations', { lead_id: lead, item: 'Pouch Packing Machine', discount_pct: 6, discount_reason: 'Competitor offer', items: [{ item_name: 'Pouch Packing Machine', quantity: 1, unit_price: 400000 }], valid_till: now + 30 * DAYMS }, uid)).body;
  const qB = await mkQ('ENQ-B1', SE); const qM = await mkQ('ENQ-M1', SE_M);

  // ---------------- API: the Branch Head sees only the Mysuru branch; the State Head sees the whole state.
  const dB = (await json('GET', '/api/state-head/dashboard', null, BH)).body || {};
  const dS = (await json('GET', '/api/state-head/dashboard', null, SH)).body || {};
  check('API dashboard: the Mysuru Branch Head counts only Mysuru enquiries (2); the State Head counts all 5', dB.kpis && dB.kpis.total_enquiries === 2 && dS.kpis.total_enquiries === 5 && dB.scope_label === 'Mysuru Branch, Karnataka' && dS.scope_label === 'Karnataka', `bh=${dB.kpis && dB.kpis.total_enquiries} sh=${dS.kpis && dS.kpis.total_enquiries} label=${dB.scope_label}`);
  check('API dashboard: the Branch Head team is only the Mysuru Sales Engineer', dB.kpis.total_sales_engineers === 1, `bh team=${dB.kpis.total_sales_engineers} sh team=${dS.kpis.total_sales_engineers}`);
  const eB = (await json('GET', '/api/state-head/enquiries', null, BH)).body || {};
  check('API enquiries: only ENQ-M1 / ENQ-M2, and the Assigned To list is only the Mysuru Sales Engineer', eB.total === 2 && eB.items.every((x) => x.id.startsWith('ENQ-M')) && eB.options.sales_engineers.length === 1 && eB.options.sales_engineers[0].id === SE_M, `${eB.total} ${eB.items && eB.items.map((x) => x.id)} se=${JSON.stringify(eB.options && eB.options.sales_engineers)}`);
  const tB = (await json('GET', '/api/state-head/tracker', null, BH)).body || {};
  check('API tracker: only Mysuru activity (1 call, 1 visit, 1 follow-up task)', tB.kpis && tB.kpis.calls === 1 && tB.kpis.visits === 1 && tB.kpis.pending_tasks === 1 && tB.items.every((x) => x.lead_id.startsWith('ENQ-M')), JSON.stringify(tB.kpis));
  const qa = (await json('GET', '/api/quotation-approvals', null, BH)).body || {};
  const qaIds = (qa.items || []).map((x) => x.id);
  check('API quotations: the Branch Head queue has the Mysuru quotation, not the Bengaluru one', qaIds.includes(qM.id) && !qaIds.includes(qB.id), JSON.stringify(qaIds));
  const pOut = await json('PATCH', '/api/state-head/enquiries/ENQ-B1/priority', { priority: 'high' }, BH);
  const pIn = await json('PATCH', '/api/state-head/enquiries/ENQ-M2/priority', { priority: 'low' }, BH);
  check('API: the Branch Head can set priority in their branch but not on another branch\'s enquiry', pIn.status === 200 && pOut.status === 404 && db.prepare("SELECT priority FROM leads WHERE id='ENQ-B1'").get().priority === null, `${pIn.status} ${pOut.status}`);
  const wide = (await json('GET', '/api/state-head/enquiries?state=Tamil%20Nadu', null, BH)).body || {};
  check('API: ?state= cannot widen a Branch Head', wide.state === 'Karnataka' && wide.total === 2, `${wide.state} ${wide.total}`);
  const csv = await (await fetch(`${server.baseUrl}/api/state-head/enquiries/export.csv`, { headers: { Cookie: `tp_token=${tokenFor(BH)}` } })).text();
  check('API: the Branch Head export has only the 2 Mysuru rows', csv.split('\n').length === 3 && !csv.includes('ENQ-B'), `lines=${csv.split('\n').length}`);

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

  await openAs(BH);
  await waitFor(() => evaluate(`!!document.getElementById('shdNav')`), 'branch head sidebar', 15000);
  const navItems = await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].map((b) => b.textContent.trim())`);
  check('screen: the Branch Head gets the panel sidebar with Home, Tracker, Enquiries and Quotations', ['Home', 'Tracker', 'Enquiries', 'Quotations'].every((n) => navItems.includes(n)), navItems.join(', '));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Home').click(); true`);
  await waitFor(() => evaluate(`/Branch Head Dashboard - Mysuru Branch, Karnataka/.test(document.getElementById('shdTitle')?.textContent || '')`), 'branch dashboard', 25000);
  check('screen: Home shows the "Mysuru Branch, Karnataka Branch Head Dashboard"', true);
  await shot('bh-home-1600.png');
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Enquiries').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length === 2`), 'branch enquiries', 25000);
  const eInfo = await evaluate(`({ rows: [...document.querySelectorAll('#sheMain tbody tr')].map((t) => t.dataset.eid), state: document.getElementById('sheState').textContent })`);
  check('screen: Enquiries lists only the 2 Mysuru enquiries with the branch label', eInfo.rows.every((x) => x.startsWith('ENQ-M')) && eInfo.state === 'Mysuru Branch, Karnataka', JSON.stringify(eInfo));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Tracker').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shtRoot .sht-kpi:not(.sht-skel)').length === 6`), 'branch tracker', 25000);
  check('screen: Tracker shows the branch activity (Total Calls = 1)', await evaluate(`document.querySelector('.sht-kpi .sht-kpi-value').textContent === '1'`));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Quotations').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shqMain tbody tr[data-qid]').length >= 1`), 'branch quotations', 25000);
  const qRows = await evaluate(`[...document.querySelectorAll('#shqMain tbody tr[data-qid]')].map((t) => t.dataset.qid)`);
  check('screen: Quotations shows only the Mysuru quotation', qRows.includes(qM.id) && !qRows.includes(qB.id), JSON.stringify(qRows));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__bhXss === undefined`));
  check('screen: no console errors or refused requests for the Branch Head', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // An all-India Sales Director is not switched to these screens (Sales Managers are, since 24 Oct).
  await openAs(users.salesDirector);
  await new Promise((rr) => setTimeout(rr, 1200));
  // Since the 25 Oct redesign every role has the same sidebar look (owner request); the Sales Director still does not get
  // the State Head panel: not the reference panel (shd-ref), no State Head-only screens (shx:) in the menu, and the
  // State Head dashboard is not shown.
  const sd = await evaluate(`({ sidebar: document.body.classList.contains('shd-nav') && document.body.classList.contains('shd-wide'), ref: document.body.classList.contains('shd-ref'),
    shx: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.dataset.shdView.startsWith('shx:')).length,
    shDash: !!document.getElementById('view-statepanel')?.classList.contains('shd-on') })`);
  check('screen: a Sales Director is not switched to the State Head panel (own menu, no State Head screens or dashboard)', sd.sidebar && !sd.ref && sd.shx === 0 && !sd.shDash, JSON.stringify(sd));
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
