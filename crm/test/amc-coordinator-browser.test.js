'use strict';

/**
 * AMC Coordinator panel, spec 2.11 (isolated DB / server), headless Chrome.
 * Rewritten 20 Dec 2026 for the current panel (14 sidebar sections of three-panel-ui.js with the contract screens of acd-ui.js
 * inside) and the final renewal rule: the coordinator prepares the renewal on the present terms, another price goes to the
 * Service Manager, someone with the Approve right approves, the customer's acceptance is recorded and the renewed contract
 * starts by itself. Also: coordination details, follow-up, maintenance date confirmation and hand-over to the Service Manager
 * (who takes it), every section, no export link without the right, XSS-safe, no console errors, 390 px, AMC Desk link, Super
 * Admin access.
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
  L.run('ENQ-B3', 'Ravi', 'Kolar Spices', '9833300013', now - 500 * DAY); O.run('ORD-B3', 'ENQ-B3', now - 450 * DAY, now - 430 * DAY); A.run('AMC-B3', 'ORD-B3', 'ENQ-B3', now - 340 * DAY, now + 25 * DAY, 38000);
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
  const pane = () => evaluate(`(document.getElementById('acdRoot') && !document.getElementById('acdRoot').hidden ? document.getElementById('acdPane') : document.getElementById('tpAcp')).textContent`);
  const renOf = (amc) => db.prepare('SELECT * FROM amc_renewals WHERE amc_id = ? ORDER BY created_at DESC LIMIT 1').get(amc) || {};
  const go = (section) => evaluate(`(() => { const b = document.querySelector('#shdNav [data-shd-view="acp>${section}"]'); if (b) b.click(); return !!b; })()`);
  const submit = (form, values) => evaluate(`(() => { const f = document.querySelector(${JSON.stringify(form)}); Object.entries(${JSON.stringify(values)}).forEach(([k, v]) => { f.querySelector('[name="' + k + '"]').value = v; }); f.requestSubmit(); return true; })()`);
  const has = (sel, label, ms = 10000) => waitFor(() => evaluate(`!!document.querySelector(${JSON.stringify(sel)})`), label, ms);
  const openContract = async (id) => { await go('contracts'); await waitFor(async () => /\d+ contract\(s\)/.test(await pane()) && pane().then((t) => t.includes(id)), 'contracts'); await evaluate(`document.querySelector('#acdPane [data-open="${id}"]').click(); true`); };
  const landed = () => waitFor(() => evaluate(`document.getElementById('view-amccoord')?.classList.contains('active') && document.querySelectorAll('#tpAcp .tp-card[data-card]').length >= 8`), 'AMC Coordinator dashboard', 30000);

  await openAs(AC);
  await landed();
  const info = await evaluate(`(() => ({ nav: [...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView), doc: document.documentElement.scrollWidth, vw: window.innerWidth, text: document.getElementById('tpAcp').textContent }))()`);
  check('screen: the AMC Coordinator lands on the dashboard with the 14 panel sections and Attendance in the menu', info.nav[0] === 'acp>dashboard' && info.nav.filter((v) => v.startsWith('acp>')).length === 14 && info.nav.includes('attendance') && /Screen AMC Coordinator/.test(info.text) && info.doc <= info.vw + 1, JSON.stringify({ nav: info.nav, doc: info.doc, vw: info.vw }));

  await go('expiry');
  await waitFor(async () => /AMC-B1/.test(await pane()), 'expiry list');
  check('screen: the expiring contract is found by itself', true);

  // Contract 1: renewal on the present terms, prepared by the coordinator
  await openContract('AMC-B1');
  await has('#acdCoord', 'contract detail'); await has('#acdFu', 'follow-up form');
  await submit('#acdCoord', { contact_name: 'Plant head' });
  await waitFor(() => (db.prepare("SELECT contact_name FROM amc_coordination WHERE amc_id = 'AMC-B1'").get() || {}).contact_name === 'Plant head', 'coordination saved');
  check('screen: coordination details saved (price stays read only)', db.prepare("SELECT amc_value FROM amc WHERE id = 'AMC-B1'").get().amc_value === 40000 && !(await evaluate(`!!document.querySelector('#acdPane [name="value"]')`)));
  await has('#acdFu', 'follow-up form');
  await submit('#acdFu', { interest: 'interested', summary: 'Customer wants to renew', next_followup_date: dayShift(3) });
  await waitFor(() => renOf('AMC-B1').interest === 'interested', 'follow-up saved');
  await has('#acdPrep button:not([disabled])', 'prepare form');
  check('screen: the renewal form shows the present terms', /40,000/.test(await evaluate(`document.getElementById('acdPrep').textContent`)));
  await submit('#acdPrep', { note: 'Same terms' });
  await waitFor(() => renOf('AMC-B1').status === 'proposal_submitted', 'sent for approval');
  check('screen: the coordinator prepares the renewal on the present terms; nothing is renewed yet', renOf('AMC-B1').proposed_value === 40000 && !db.prepare("SELECT id FROM amc WHERE renewed_from_id = 'AMC-B1'").get() && db.prepare("SELECT status FROM amc WHERE id = 'AMC-B1'").get().status === 'active');
  const self = await json('POST', `/api/amc-coordinator/proposals/${renOf('AMC-B1').id}/decision`, { decision: 'approve' }, AC);
  check('direct API: the coordinator cannot approve the renewal', self.status === 403, `${self.status}`);

  // Contract 2: the customer wants other terms -> Service Manager
  await openContract('AMC-B3');
  await has('#acdFu', 'follow-up form');
  await submit('#acdFu', { interest: 'interested', summary: 'Wants more visits', next_followup_date: dayShift(3) });
  await waitFor(() => renOf('AMC-B3').interest === 'interested', 'follow-up saved');
  await has('#acdAsk', 'ask form');
  await submit('#acdAsk', { note: 'Six visits a year please' });
  await waitFor(() => renOf('AMC-B3').status === 'proposal_requested', 'proposal requested');
  check('screen: another price or other terms go to the Service Manager as a request', true);

  await openAs(SM);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmTabs .prod-tab').length >= 12`), 'service manager panel', 25000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="amc"]').click(); true`);
  await has('#svmPane [data-prep]', 'proposal form', 15000);
  await submit(`#svmPane [data-prep="${renOf('AMC-B3').id}"]`, { value: '46000', coverage: 'comprehensive', visits_per_year: '6', note: 'Customer asked for six visits with parts' });
  await waitFor(() => renOf('AMC-B3').status === 'proposal_submitted', 'proposal prepared');
  check('screen: the Service Manager prepares the changed terms', renOf('AMC-B3').proposed_value === 46000 && renOf('AMC-B3').proposed_visits_per_year === 6);

  // The Super Admin approves contract 1 on the Service Manager screen's list
  const ap = await json('POST', `/api/amc-coordinator/proposals/${renOf('AMC-B1').id}/decision`, { decision: 'approve', note: 'ok' }, SA);
  if (ap.status !== 200) throw new Error(`approve ${ap.status} ${JSON.stringify(ap.body)}`);

  await openAs(AC); await landed();
  await go('renewals');
  await waitFor(async () => /Proposal approved/.test(await pane()), 'renewals list');
  await evaluate(`document.querySelector('#acdPane [data-open="AMC-B1"]').click(); true`);
  await has('#acdCust', 'customer decision form');
  await submit('#acdCust', { decision: 'accepted', accepted_how: 'signed_copy', accepted_ref: 'AMC/2026/118 signed', note: 'PO to follow' });
  const renewed = await waitFor(() => db.prepare("SELECT * FROM amc WHERE renewed_from_id = 'AMC-B1'").get(), 'renewed contract');
  const old = db.prepare("SELECT * FROM amc WHERE id = 'AMC-B1'").get();
  check('screen: recording the acceptance starts the renewed contract by itself, back to back, with the same price, its visits and its bills', renewed.status === 'active' && renewed.start_date >= old.expiry_date && renewed.amc_value === 40000 && old.status === 'renewed' && old.amc_value === 40000
    && db.prepare('SELECT COUNT(*) AS n FROM service_visits WHERE amc_id = ?').get(renewed.id).n === 4 && db.prepare('SELECT COUNT(*) AS n FROM amc_payments WHERE amc_id = ?').get(renewed.id).n > 0, JSON.stringify({ s: renewed.status, v: renewed.amc_value, o: old.status }));

  // Maintenance calendar: confirm + handover
  await go('pm');
  await has('#acdPane [data-vc="SV-B1"]', 'pm calendar');
  await evaluate(`document.querySelector('#acdPane [data-vc="SV-B1"]').click(); true`);
  await submit('#acdVcForm', { status: 'confirmed', confirmed_date: dayShift(6) });
  await waitFor(() => (db.prepare("SELECT status FROM service_visit_confirmations WHERE visit_id = 'SV-B1' ORDER BY id DESC LIMIT 1").get() || {}).status === 'confirmed', 'visit confirmed');
  await has('#acdPane [data-ho="SV-B1"]', 'handover link');
  await evaluate(`document.querySelector('#acdPane [data-ho="SV-B1"]').click(); true`);
  await submit('#acdHoForm', { instructions: 'Gate pass needed' });
  await waitFor(() => !!db.prepare("SELECT id FROM amc_pm_handovers WHERE visit_id = 'SV-B1'").get(), 'handover');
  check('screen: the maintenance calendar confirms the date and hands the visit to the Service Manager', true);

  const sections = [['dashboard', 'Contracts by status'], ['enquiries', 'AMC'], ['register', 'Customer|customer'], ['validation', 'request|Request'], ['expiry', 'Expir'], ['quotations', 'To prepare'], ['visits', 'SV-B1'], ['exceptions', 'Limits are set'], ['history', 'at least 3 characters'], ['reports', 'Report'], ['notifications', '.'], ['contracts', 'AMC-B2']];
  for (const [section, re] of sections) {
    if (!(await go(section))) throw new Error(`menu item ${section} missing`);
    try { await waitFor(async () => new RegExp(re).test(await pane()), `${section} section`, 12000); }
    catch (e) { throw new Error(`${e.message}: ${(await pane()).slice(0, 300)} | ${problems.join(' | ')}`); }
  }
  check('screen: every section loads', true);
  check('screen: no export link without the Export right', !(await evaluate(`!!document.querySelector('#view-amccoord a[href*="/reports/export"]')`)));
  check('screen: customer text is shown as text (no script runs)', await evaluate(`typeof window.__xss === 'undefined'`));
  check('screen: no console errors or failed requests', problems.length === 0, problems.join(' | '));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const wide = [];
  for (const section of ['dashboard', 'contracts', 'quotations', 'pm']) {
    await evaluate(`window.tpPanel.acp.open('${section}'); true`); await new Promise((r) => setTimeout(r, 900));
    const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
    if (w.doc > w.vw + 1) wide.push(`${section} ${w.doc}/${w.vw}`);
  }
  check('screen: at 390 px the panel fits the screen (tables scroll inside)', wide.length === 0, wide.join('; '));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  // Service Manager takes the handover
  await openAs(SM);
  await waitFor(() => evaluate(`document.querySelectorAll('#svmTabs .prod-tab').length >= 12`), 'service manager panel', 25000);
  await evaluate(`document.querySelector('#svmTabs [data-tab="amc"]').click(); true`);
  await has('#svmPane form[data-ho]', 'handover in SM panel', 15000);
  await evaluate(`document.querySelector('#svmPane form[data-ho]').requestSubmit(); true`);
  await waitFor(() => !!(db.prepare("SELECT reviewed_at FROM amc_pm_handovers WHERE visit_id = 'SV-B1'").get() || {}).reviewed_at, 'handover taken');
  check('screen: the Service Manager takes the handover in the Service Manager panel', true);
  const smNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: the Service Manager does not get the AMC Coordinator panel', !smNav.some((v) => v === 'amccoord' || v.startsWith('acp>')), JSON.stringify(smNav));

  // Super Admin: Control Centre > Panel Control > 2.11 > Overview > "Open the AMC Coordinator panel"
  await openAs(SA);
  await evaluate(`saConsoleGo('panels', { panel: '2-11', ps: 'overview' }); true`);
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#sacRoot [data-tp-open="dashboard"]'); if (b) b.click(); return !!b; })()`), 'AMC Coordinator page of the Control Centre', 20000);
  await landed();
  check('screen: the Super Admin opens the AMC Coordinator panel from the Control Centre', true);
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
