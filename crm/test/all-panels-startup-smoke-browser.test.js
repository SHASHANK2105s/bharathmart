'use strict';
/**
 * Start-up and navigation smoke test for every panel (24 Dec 2026, Inside Sales acceptance audit follow-up: the start-up
 * fixes NEW-IS-01 / NEW-IS-02 changed app.js, which every internal panel loads). Isolated DB + server, fictional records,
 * headless Chrome at 1440 px.
 *
 * For each of the 18 panels (2.1 Super Admin ... 2.18 Dealer) plus the Management panel:
 *  - the person signs in by cookie at the panel's own address (/<slug>) and the page finishes loading (initialLoadComplete)
 *    without leaving the address and without the "could not be loaded" notice (the Purchase panel replaces /purchase
 *    with / once loaded - its own behaviour since 15 Dec 2026, pur-panel-ui.js; a refresh still opens Purchase);
 *  - the panel's menu has items, and every item opens a screen with content (or its form), one after the other;
 *  - no uncaught error, no console error and no server error (5xx) while loading and moving through the menu.
 */
const path = require('node:path'); const { spawn } = require('child_process');
const tb = require('./_bootstrap');
const ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'all-panels-smoke-secret-24dec' };
tb.setup({ name: 'all-panels-startup-smoke-browser', isolate: true, env: ENV });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let ws; let chrome; let server; let nextId = 0; const pending = new Map(); const results = [];
let problems = []; let serverErrors = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '2h' }); };
function cdp(method, params = {}) { const id = ++nextId; return new Promise((resolve, reject) => { const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 60000); pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(expression) { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout) { const until = Date.now() + timeout; while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* navigating */ } await sleep(60); } return null; }
const loaded = () => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true');

// What is on screen now: the open screen (a .view.active with visible text) or an open form (.overlay.active).
const SCREEN = `(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const view = [...document.querySelectorAll('.view.active')].find(vis);
  const modal = [...document.querySelectorAll('.overlay.active')].find(vis);
  return { view: view ? view.id : null, text: view ? view.innerText.replace(/\\s+/g, ' ').trim().length : 0, modal: modal ? modal.id : null,
    sig: view ? view.id + ':' + view.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160) : '' };
})()`;
// The menu items of the signed-in panel: the shared sidebar (#shdNav), the Super Admin Control Centre (data-sac) or the
// Sales Engineer's own workspace sidebar (#seNavList). Toggles (More, Collapse, group headings) are not screens.
const MENU = `(() => {
  const se = document.getElementById('seNavList');
  if (se && getComputedStyle(se).display !== 'none' && document.body.classList.contains('se-workspace') || (typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'sales_engineer')) {
    return [...document.querySelectorAll('#seNavList .nav-item[data-view]')].filter((b) => b.style.display !== 'none' && !b.hidden && !['seNavHelp', 'navPilotFeedback'].includes(b.id))
      .map((b, i) => ({ kind: 'se', key: b.id || b.dataset.view, view: b.dataset.view, label: b.innerText.trim(), i }));
  }
  return [...document.querySelectorAll('#shdNav [data-shd-view], #shdNav [data-sac]')].map((b, i) => ({ kind: b.dataset.sac ? 'sac' : 'shd', key: b.dataset.sac || b.dataset.shdView, label: (b.innerText || b.title).trim(), i }));
})()`;
const clickItem = (it) => (it.kind === 'se'
  ? `(() => { const b = [...document.querySelectorAll('#seNavList .nav-item[data-view]')].find((x) => (x.id || x.dataset.view) === ${JSON.stringify(it.key)}); if (!b) return false; b.click(); return true; })()`
  : `(() => { const b = document.querySelector('#shdNav [data-${it.kind === 'sac' ? 'sac' : 'shd-view'}="${it.key}"]'); if (!b) return false; b.click(); return true; })()`);
const CLOSE = `(() => { document.querySelectorAll('.overlay.active').forEach((o) => { try { closeModal(o.id); } catch (_) { o.classList.remove('active'); } }); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`;

async function open(uid, slug) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
  await cdp('Storage.clearDataForOrigin', { origin: server.baseUrl, storageTypes: 'local_storage' }).catch(() => {});
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  problems = []; serverErrors = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/${slug}` });
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const add = (name, email, tier, scope, state, extra = {}) => Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,created_at,availability_status,dealer_id)
    VALUES (?,?,'x','staff',?,?,?,?,?,1,0,?,'Active',?)`).run(name, email, tier, extra.designation || null, scope, state, state, now, extra.dealer_id || null).lastInsertRowid);
  db.prepare("INSERT INTO dealers (id,name,type,status,state,contact_person,email,phone,created_at) VALUES ('DLR-SMOKE','Smoke Test Dealers (sample)','dealer','active','Karnataka','Sample Contact','dealer.office@smoke.test','9800007001',?)").run(now);
  const P = [
    ['2.1 Super Admin', 'superadmin', users.admin],
    ['2.2 CRM / IT Administrator', 'itadmin', add('Smoke IT Admin', 'smoke.it@technopac.test', 'crm_admin', 'all_india', null)],
    ['2.3 State Head', 'statehead', users.shKA],
    ['2.4 Branch / Regional Head', 'branchhead', users.bhKA],
    ['2.5 Sales Manager', 'salesmanager', add('Smoke Sales Manager', 'smoke.sm@technopac.test', 'sales_manager', 'state_wise', 'Karnataka')],
    ['2.6 Sales Engineer', 'salesengineer', users.rajesh],
    ['2.7 Inside Sales', 'insidesales', add('Smoke Inside Sales', 'smoke.is@technopac.test', 'inside_sales', 'state_wise', 'Karnataka')],
    ['2.8 Service Manager', 'servicemanager', add('Smoke Service Manager', 'smoke.svm@technopac.test', 'service_manager', 'state_wise', 'Karnataka')],
    ['2.9 Service Engineer', 'serviceengineer', users.serviceKA],
    ['2.10 Support / Service Coordinator', 'support', add('Smoke Service Coordinator', 'smoke.sc@technopac.test', 'support', 'state_wise', 'Karnataka')],
    ['2.11 AMC Coordinator', 'amccoordinator', add('Smoke AMC Coordinator', 'smoke.amc@technopac.test', 'amc_coordinator', 'state_wise', 'Karnataka')],
    ['2.12 Production', 'production', users.production],
    ['2.13 Purchase / Stores', 'purchase', add('Smoke Stores', 'smoke.stores@technopac.test', 'purchase_stores', 'all_india', null)],
    ['2.14 Accounts / Finance', 'accounts', users.accounts],
    ['2.15 HR / Attendance Administrator', 'hradmin', add('Smoke HR Admin', 'smoke.hr@technopac.test', 'hr_admin', 'all_india', null)],
    ['2.16 Digital Marketing Manager', 'marketing', add('Smoke Marketing Manager', 'smoke.mkm@technopac.test', 'marketing_manager', 'all_india', null)],
    ['2.17 Digital Marketing Executive', 'marketing', add('Smoke Marketing Executive', 'smoke.mke@technopac.test', 'sub_marketer', 'all_india', 'Karnataka', { designation: 'SEO Executive' })],
    ['2.18 Dealer / Distributor', 'dealer', add('Smoke Dealer User', 'smoke.dealer@technopac.test', 'dealer', 'self_leads_only', 'Karnataka', { dealer_id: 'DLR-SMOKE' })],
    ['Management (sales director)', 'management', users.salesDirector],
  ];
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SMK1','Smoke Buyer','Smoke Foods (sample)','9876500401','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','new',?,?)").run(users.rajesh, now);
  tb.checkInToday(db, P.map((p) => p[2]).filter((id) => id !== users.admin));
  server = await tb.startTestServer({ env: ENV });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-smoke')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs && tabs.find((t) => t.type === 'page'); }, 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(server.baseUrl)) serverErrors.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  // Native dialogs would block the page; none is expected, so any that opens is recorded and dismissed.
  ws.addEventListener('message', (event) => { const m = JSON.parse(event.data); if (m.method === 'Page.javascriptDialogOpening') { problems.push(`dialog: ${m.params.type} ${String(m.params.message).slice(0, 120)}`); ws.send(JSON.stringify({ id: ++nextId, method: 'Page.handleJavaScriptDialog', params: { accept: false } })); } });

  const totals = [];
  for (const [label, slug, uid] of P) {
    const t0 = Date.now();
    await open(uid, slug);
    const ok = await waitFor(loaded, 30000);
    const loadMs = Date.now() - t0;
    await sleep(600);
    const where = await ev('location.pathname');
    const notice = await ev('/could not be loaded/i.test(document.body.innerText)');
    const first = await ev(SCREEN);
    check(`${label}: signs in at /${slug} and the page finishes loading with its first screen`, !!ok && (where === `/${slug}` || (slug === 'purchase' && where === '/')) && !notice && (first.text > 0 || !!first.modal),
      JSON.stringify({ loaded: !!ok, loadMs, where, notice, first: first.view, problems: problems.slice(0, 3), serverErrors: serverErrors.slice(0, 3) }));
    const menu = (await ev(MENU)) || [];
    check(`${label}: the menu has items`, menu.length >= 2, `${menu.length} item(s): ${menu.map((m) => m.label).join(' | ')}`);
    const bad = [];
    for (const it of menu) {
      await ev(CLOSE);
      const before = problems.length; const beforeSrv = serverErrors.length;
      const clicked = await ev(clickItem(it));
      // A screen with content, or its form, must show.
      const shot = await waitFor(async () => { const s = await ev(SCREEN); return (s.modal || s.text > 0) ? s : null; }, 8000);
      await sleep(450);
      const s = await ev(SCREEN);
      const fresh = problems.slice(before); const srv = serverErrors.slice(beforeSrv);
      if (!clicked || !shot || !(s.modal || s.text > 0) || fresh.length || srv.length) bad.push({ item: it.label || it.key, clicked, view: s.view, text: s.text, modal: s.modal, problems: fresh.slice(0, 2), serverErrors: srv.slice(0, 2) });
    }
    await ev(CLOSE);
    check(`${label}: every menu item opens a screen or form with no error (${menu.length} items)`, menu.length > 0 && bad.length === 0, bad.length ? JSON.stringify(bad.slice(0, 4)) : '');
    check(`${label}: no uncaught or console error and no server error during start-up and navigation`, problems.length === 0 && serverErrors.length === 0, JSON.stringify({ problems: problems.slice(0, 4), serverErrors: serverErrors.slice(0, 4) }));
    totals.push({ panel: label, slug, loadMs, items: menu.length, failedItems: bad.length });
  }
  console.log(`SUMMARY: ${JSON.stringify(totals)}`);
}
run().then(async () => {
  try { chrome && chrome.kill(); } catch (_) {} if (server) await tb.stopChild(server.child);
  const p = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`); process.exit(p === results.length ? 0 : 1);
}).catch(async (e) => { console.log(`FAIL: harness execution - ${e.message}`); try { chrome && chrome.kill(); } catch (_) {} if (server) await tb.stopChild(server.child); process.exit(1); });
