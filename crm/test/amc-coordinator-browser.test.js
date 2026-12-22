'use strict';

/**
 * AMC Coordinator panel, spec 2.11 (isolated DB / server), headless Chrome.
 * Lands on the panel (12 cards, 9 tabs, first in the menu, AMC Desk kept); a card opens its contracts; contract detail:
 * coordination details, renewal follow-up, proposal request; the Service Manager prepares the proposal from the Service
 * Manager panel (AMC tab); after approval the coordinator records the customer's acceptance and forwards it; the
 * maintenance calendar confirms a visit date and hands the visit to the Service Manager, who takes it; every tab loads;
 * no export link without the right; XSS-safe; no console errors; fits 390 px; the AMC Desk's "Renewal proposal" opens the
 * contract; the Super Admin opens it from More modules.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-coordinator-browser', isolate: true });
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
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,'Karnataka','Karnataka',1,0,?,'Active')");
  const AC = U.run('Screen AMC Coordinator', 'acb@t.test', 'amc_coordinator', 'state_wise', now).lastInsertRowid;
  const SM = U.run('Screen Service Manager', 'smb@t.test', 'service_manager', 'state_wise', now).lastInsertRowid;
  const E1 = U.run('Screen Engineer', 'eb@t.test', 'service_engineer', 'self_leads_only', now).lastInsertRowid;
  { const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name); [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); }); }
  require('../services/service-ops-core').ensureSchema();
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Website','VFFS','won',?)");
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  const A = db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage) VALUES (?,?,?,'VFFS 300',?,?,4,'active',?,'non_comprehensive')");
  L.run('ENQ-B1', 'Kiran', 'Hebbal Dairy', '9833300011', now - 500 * DAY); O.run('ORD-B1', 'ENQ-B1', now - 450 * DAY, now - 430 * DAY); A.run('AMC-B1', 'ORD-B1', 'ENQ-B1', now - 345 * DAY, now + 20 * DAY, 40000);
  L.run('ENQ-B2', 'Asha', '<img src=x onerror="window.__xss=1">', '9833300012', now - 500 * DAY); O.run('ORD-B2', 'ENQ-B2', now - 450 * DAY, now - 430 * DAY); A.run('AMC-B2', 'ORD-B2', 'ENQ-B2', now - 200 * DAY, now + 165 * DAY, 30000);
  db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at) VALUES ('SV-B1','AMC-B1','ENQ-B1','VFFS 300',?,?,'upcoming','[]',?,?)").run(dayShift(6), E1, now, now);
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
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const pane = () => evaluate(`document.getElementById('acdPane').textContent`);
  const ren = () => db.prepare("SELECT * FROM amc_renewals WHERE amc_id = 'AMC-B1' ORDER BY created_at DESC LIMIT 1").get() || {};

  await openAs(AC);
  await waitFor(() => evaluate(`document.getElementById('view-amccoord')?.classList.contains('active') && document.querySelectorAll('#acdKpis .prod-kpi:not(.prod-skel)').length === 12 && document.querySelectorAll('#acdTabs .prod-tab').length === 9`), 'amc coordinator panel', 25000);
  await evaluate(`window.confirm = () => true; window.prompt = () => 'done'; true`);
  const info = await evaluate(`(() => { const nav = [...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView); return { nav, title: document.getElementById('acdTitle').textContent, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: the AMC Coordinator lands on the panel (12 cards, 9 tabs), first in the menu; the AMC Desk stays', info.nav[0] === 'amccoord' && info.nav.includes('amc') && /Screen AMC Coordinator/.test(info.title) && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('amc-coordinator-1366.png');

  await evaluate(`document.querySelector('#acdKpis [data-card="exp30"]').click(); true`);
  await waitFor(async () => { const t = await pane(); return /AMC-B1/.test(t) && !/AMC-B2/.test(t); }, 'exp30 list', 10000);
  check('screen: a card opens its filtered contracts', true);

  await evaluate(`document.querySelector('#acdPane [data-open="AMC-B1"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('acdCoord') && !!document.getElementById('acdFu')`), 'contract detail', 10000);
  await evaluate(`(() => { const f = document.getElementById('acdCoord'); f.querySelector('[name="contact_name"]').value = 'Plant head'; f.requestSubmit(); return true; })()`);
  await waitFor(() => (db.prepare("SELECT contact_name FROM amc_coordination WHERE amc_id = 'AMC-B1'").get() || {}).contact_name === 'Plant head', 'coordination saved', 10000);
  check('screen: coordination details saved (price stays read only)', db.prepare("SELECT amc_value FROM amc WHERE id = 'AMC-B1'").get().amc_value === 40000);
  await waitFor(() => evaluate(`!!document.getElementById('acdFu')`), 'follow-up form', 10000);
  await evaluate(`(() => { const f = document.getElementById('acdFu'); f.querySelector('[name="interest"]').value = 'interested'; f.querySelector('[name="summary"]').value = 'Customer wants to renew'; f.querySelector('[name="next_followup_date"]').value = '${dayShift(2)}'; f.requestSubmit(); return true; })()`);
  await waitFor(() => ren().interest === 'interested', 'follow-up saved', 10000);
  await waitFor(() => evaluate(`!!document.getElementById('acdAsk')`), 'ask form', 10000);
  await evaluate(`(() => { const f = document.getElementById('acdAsk'); f.querySelector('[name="note"]').value = 'Six visits a year please'; f.requestSubmit(); return true; })()`);
  await waitFor(() => ren().status === 'proposal_requested', 'proposal requested', 10000);
  check('screen: renewal follow-up saved and a proposal requested', true);

  // Service Manager prepares from the Service Manager panel
  await openAs(SM);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmTabs .prod-tab').length >= 12`), 'service manager panel', 25000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="amc"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svmPane [data-prep]')`), 'proposal form', 15000);
  await evaluate(`(() => { const f = document.querySelector('#svmPane [data-prep]'); f.querySelector('[name="value"]').value = '46000'; f.querySelector('[name="coverage"]').value = 'comprehensive'; f.querySelector('[name="visits_per_year"]').value = '6'; f.requestSubmit(); return true; })()`);
  await waitFor(() => ren().status === 'proposal_submitted', 'proposal prepared', 10000);
  check('screen: the Service Manager prepares the proposal in the Service Manager panel', ren().proposed_value === 46000 && ren().proposed_visits_per_year === 6);
  const ap = await json('POST', `/api/amc-coordinator/proposals/${ren().id}/decision`, { decision: 'approve', note: 'ok' }, SA);
  if (ap.status !== 200) throw new Error(`approve ${ap.status}`);

  // Coordinator: customer accepts, forward
  await openAs(AC);
  await waitFor(() => evaluate(`document.querySelectorAll('#acdKpis .prod-kpi:not(.prod-skel)').length === 12`), 'panel again', 25000);
  await evaluate(`window.confirm = () => true; document.querySelector('#acdTabs [data-tab="renewals"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#acdPane [data-open="AMC-B1"]') && /Proposal approved/.test(document.getElementById('acdPane').textContent)`), 'renewals list', 10000);
  await evaluate(`document.querySelector('#acdPane [data-open="AMC-B1"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('acdCust')`), 'customer decision form', 10000);
  await evaluate(`(() => { const f = document.getElementById('acdCust'); f.querySelector('[name="note"]').value = 'PO to follow'; f.requestSubmit(); return true; })()`);
  await waitFor(() => ren().status === 'customer_accepted', 'accepted', 10000);
  await waitFor(() => evaluate(`!!document.getElementById('acdFwd')`), 'forward button', 10000);
  await evaluate(`document.getElementById('acdFwd').click(); true`);
  await waitFor(() => ren().status === 'forwarded', 'forwarded', 10000);
  check('screen: the customer\'s acceptance is recorded and forwarded to create the contract', true);

  // Maintenance calendar: confirm + handover
  await evaluate(`document.getElementById('acdBack').click(); document.querySelector('#acdTabs [data-tab="pm"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#acdPane [data-vc="SV-B1"]')`), 'pm calendar', 10000);
  await evaluate(`document.querySelector('#acdPane [data-vc="SV-B1"]').click(); (() => { const f = document.getElementById('acdVcForm'); f.querySelector('[name="status"]').value = 'confirmed'; f.querySelector('[name="confirmed_date"]').value = '${dayShift(6)}'; f.requestSubmit(); return true; })()`);
  await waitFor(() => (db.prepare("SELECT status FROM service_visit_confirmations WHERE visit_id = 'SV-B1' ORDER BY id DESC LIMIT 1").get() || {}).status === 'confirmed', 'visit confirmed', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('#acdPane [data-ho="SV-B1"]')`), 'handover link', 10000);
  await evaluate(`document.querySelector('#acdPane [data-ho="SV-B1"]').click(); (() => { const f = document.getElementById('acdHoForm'); f.querySelector('[name="instructions"]').value = 'Gate pass needed'; f.requestSubmit(); return true; })()`);
  await waitFor(() => !!db.prepare("SELECT id FROM amc_pm_handovers WHERE visit_id = 'SV-B1'").get(), 'handover', 10000);
  check('screen: the maintenance calendar confirms the date and hands the visit to the Service Manager', true);

  for (const [tab, re] of [['dashboard', 'Follow-up queues'], ['expiry', 'Expired'], ['handover', 'Gate pass needed'], ['tracking', 'SV-B1'], ['followups', 'Renewal follow-ups'], ['reports', 'Export needs the Export right'], ['contracts', 'AMC-B2']]) {
    await evaluate(`document.querySelector('#acdTabs [data-tab="${tab}"]').click(); true`);
    try { await waitFor(async () => new RegExp(re).test(await pane()), `${tab} tab`, 10000); }
    catch (e) { throw new Error(`${e.message}: ${(await pane()).slice(0, 300)} | ${problems.join(' | ')}`); }
  }
  check('screen: every tab loads (dashboard, expiry, handover, tracking, follow-ups, reports, contracts)', true);
  check('screen: no export link without the Export right', !(await evaluate(`!!document.querySelector('#acdPane a[href*="/reports/export"]')`)));
  check('screen: customer text is shown as text (no script runs)', await evaluate(`typeof window.__xss === 'undefined'`));
  check('screen: no console errors or failed requests', problems.length === 0, problems.join(' | '));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((r) => setTimeout(r, 1200));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('acdRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen (tables scroll inside)', w.doc <= w.vw + 1 && w.right <= w.vw + 1, JSON.stringify(w));
  await shot('amc-coordinator-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  // Service Manager takes the handover
  await openAs(SM);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmTabs .prod-tab').length >= 12`), 'service manager panel', 25000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="amc"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svmPane form[data-ho]')`), 'handover in SM panel', 15000);
  await evaluate(`document.querySelector('#svmPane form[data-ho]').requestSubmit(); true`);
  await waitFor(() => !!(db.prepare("SELECT reviewed_at FROM amc_pm_handovers WHERE visit_id = 'SV-B1'").get() || {}).reviewed_at, 'handover taken', 10000);
  check('screen: the Service Manager takes the handover in the Service Manager panel', true);
  const smNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: the Service Manager does not get the AMC Coordinator panel', !smNav.includes('amccoord'), JSON.stringify(smNav));

  // AMC Desk "Renewal proposal" opens the contract
  await openAs(AC);
  await waitFor(() => evaluate(`document.querySelectorAll('#acdKpis .prod-kpi:not(.prod-skel)').length === 12`), 'panel', 25000);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="amc"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#amcMain [data-amccoord="AMC-B1"]') && !document.querySelector('#amcMain [data-renew]')`), 'amc desk renewal button', 20000);
  await evaluate(`document.querySelector('#amcMain [data-amccoord="AMC-B1"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-amccoord').classList.contains('active') && /AMC-B1 · Hebbal Dairy/.test(document.getElementById('acdPane').textContent)`), 'contract opened from desk', 15000);
  check('screen: on the AMC Desk the coordinator gets "Renewal proposal" (no direct Renew) and it opens the contract', true);

  await openAs(SA);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin opens a panel's own screen from Panel Control >
  // that panel > "Open the panel's own screen" (the old per-panel menu items are gone).
  await evaluate(`saConsoleGo('panels', { panel: '2-11', ps: 'status' }); true`);
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#sacRoot [data-open-view="amccoord"]'); if (b) b.click(); return !!b; })()`), 'AMC Coordinator panel status page', 20000);
  await waitFor(() => evaluate(`document.querySelectorAll('#acdKpis .prod-kpi:not(.prod-skel)').length === 12`), 'super admin opens amc coordinator panel', 20000);
  check('screen: the Super Admin opens the AMC Coordinator panel from More modules', true);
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
