'use strict';

/**
 * Production / Project Team panel (owner's brief, 12 Dec 2026, spec 2.12), headless Chrome on an isolated DB and server
 * with made-up data (test/_production-seed.js; nothing is e-mailed, no customer is contacted):
 *  - a Production user signs in to the panel dashboard (10 cards from the records) with the 11-item sidebar of the brief;
 *  - every section opens with its own content; cards open their filtered lists; order / job card / MR records open;
 *  - order detail tabs (overview, stages, job cards, BOM, design, quality, issues, dispatch, history) open;
 *  - an employee starts a job card from the screen; reports show a table and offer the download;
 *  - /production (the team's sign-in address): Production staff get the panel; a Sales Engineer is signed out and
 *    told their own address, and the API refuses;
 *  - the Super Admin opens the Production pages of the Control Centre and the panel itself (section strip);
 *  - 16 screens at 1280, 1366, 1440, 1600 and 1920 wide: no sideways page scrolling, screenshots saved;
 *  - no console errors, uncaught exceptions or failed API calls; no emojis, no prices on the screens.
 * Screenshots: QA_SHOT_DIR (defaults to the isolated temp folder) with screens/, widths/ and super-admin/ inside.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'production-panel-v2-browser', isolate: true });
const jwt = require('jsonwebtoken');
const { seedProduction } = require('./_production-seed');

const REPO = path.join(__dirname, '..');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
const seedWarnings = [];
async function apiAs(uid, method, route, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) seedWarnings.push(`${method} ${route} ${res.status} ${(j.error || '').slice(0, 100)}`);
  return { status: res.status, body: j };
}
apiAs.raw = async (uid, method, route, form) => {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  if (res.status >= 400) seedWarnings.push(`${method} ${route} ${res.status}`);
  return { status: res.status };
};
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openAs(userId, pathName) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}${pathName || '/'}` });
  try { await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000); } catch (e) { throw new Error(`${e.message}: ${problems.slice(0, 8).join(' | ')}`); }
  await sleep(700);
  for (let i = 0; i < 15; i += 1) { if (await evaluate(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
const shotRoot = () => process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
async function shot(sub, name) {
  const dir = path.join(shotRoot(), sub); fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300); }
const sidebar = () => evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView)`);
const activeItem = () => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView || ''`);
async function click(sel) { const ok = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`); if (!ok) throw new Error(`no element ${sel}`); }
const nav = (item) => click(`#shdNav [data-shd-view="${item}"]`);
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length > 0; })()`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const body = () => text('#tpPrd .tp-body');
const loaded = () => evaluate(`(() => { const b = document.querySelector('#tpPrd .tp-body'); return !!b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 0; })()`);
const fits = () => evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const PRICE = /₹|Rs\.?\s?\d|unit_price|100,000|1,00,000/;
function problemsCheck(label) { const p = problems.slice(); check(`${label}: no console errors, uncaught exceptions or failed API calls`, p.length === 0, p.slice(0, 6).join(' | ')); }
async function section(item, label, expect) {
  try {
    await nav(item);
    const ok = await waitFor(async () => (await loaded()) && expect(await body()), label, 15000);
    await sleep(150);
    const act = await activeItem();
    const t = await body();
    check(label, !!ok && act === item && !EMOJI.test(t) && !PRICE.test(t), `active=${act}${EMOJI.test(t) ? ' emoji' : ''}${PRICE.test(t) ? ' price' : ''}`);
  } catch (e) { check(label, false, e.message); }
}
async function openOrder(id, tab, expect, label) {
  try {
    await evaluate(`prdPanelOpenOrder(${JSON.stringify(id)}, ${JSON.stringify(tab)})`);
    await waitFor(async () => (await loaded()) && expect(await body()), label, 15000);
    const t = await body();
    check(label, !PRICE.test(t) && !EMOJI.test(t), PRICE.test(t) ? 'price shown' : '');
    return true;
  } catch (e) { check(label, false, e.message); return false; }
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'E', 'A', 'X'], production_release: ['V', 'A'] }), users.production);
  const S = await seedProduction({ db, users, REPO, apiAs, hash: 'x' });
  if (seedWarnings.length) console.log(`seed warnings: ${seedWarnings.join(' | ')}`);
  const PROD = users.production; const SA = users.admin; const SE = users.rajesh;
  tb.checkInToday(db, [SE]);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabsL;
  await waitFor(async () => { tabsL = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabsL?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabsL.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await size(1366, 768);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__toasts = []; document.addEventListener('DOMContentLoaded', () => { const w = document.getElementById('toastWrap'); if (w) new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((x) => window.__toasts.push(x.textContent)))).observe(w, { childList: true }); });" });

  /* ======================================================== PRODUCTION USER */
  await openAs(PROD);
  try {
    await waitFor(() => evaluate(`document.querySelectorAll('#tpPrd .tp-card').length === 10`), 'Production dashboard cards', 20000);
    check('PRD: signs in to the Production dashboard with 10 cards', await visible('#view-prdpanel'));
  } catch (e) { check('PRD: signs in to the Production dashboard with 10 cards', false, e.message); }
  const side = await sidebar();
  check('PRD: sidebar has exactly the 11 brief sections in order', JSON.stringify(side) === JSON.stringify(['prd>dashboard', 'prd>orders', 'prd>jobcards', 'prd>materials', 'prd>workorders', 'prd>stages', 'prd>quality', 'prd>dispatch', 'prd>reports', 'prd>notifications', 'attendance']), side.join(','));
  const labels = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim()).join('|')`);
  check('PRD: sidebar labels match the brief', labels === 'Dashboard|Production Orders|Job Cards|Material Requests|Work Orders / Planning|Production Stages|Quality Inspection|Dispatch Readiness|Reports|Notifications|Attendance', labels);
  const cardVals = await evaluate(`Object.fromEntries([...document.querySelectorAll('#tpPrd .tp-card')].map((c) => [c.dataset.card, Number(c.querySelector('.tp-card-v').textContent.replace(/,/g, ''))]))`);
  const apiDash = (await apiAs(PROD, 'GET', '/production-panel/v2/dashboard')).body.cards || {};
  const same = Object.keys(apiDash).length === 10 && Object.entries(apiDash).every(([k, v]) => cardVals[k] === Number(v));
  check('PRD: the 10 dashboard figures are the record counts from the server (7 fictional orders, 1 waiting, 2 late)', same && cardVals.total === 7 && cardVals.waiting === 1 && cardVals.late >= 1, JSON.stringify(cardVals));
  const dashText = await body();
  check('PRD: dashboard shows status summary, stage mix, pending actions, deadlines; overlap note; no emojis or prices', ['Status summary', 'Orders by current stage', 'Pending actions', 'Upcoming deadlines'].every((t) => dashText.includes(t)) && /also counted|overlap|more than one/i.test(dashText) && !EMOJI.test(dashText) && !PRICE.test(dashText), '');
  await shot('screens', 'prd-01-dashboard-1366.png');
  try {
    await click('#tpPrd [data-card="waiting"]');
    await waitFor(async () => (await loaded()) && (await activeItem()) === 'prd>orders' && /ORD-P105/.test(await body()), 'waiting list');
    const rows = await evaluate(`[...document.querySelectorAll('#tpPrd tbody tr')].map((tr) => tr.textContent)`);
    check('PRD: the "Waiting for release" card opens Production Orders with exactly that order', rows.length === 1 && /ORD-P105/.test(rows[0]), `${rows.length} rows`);
  } catch (e) { check('PRD: the "Waiting for release" card opens Production Orders with exactly that order', false, e.message); }
  problemsCheck('PRD dashboard');

  await section('prd>orders', 'PRD: Production Orders lists the released orders with status tabs and filters', (t) => /ORD-P102/.test(t) && /In production/.test(t) && /Waiting for release/.test(t));
  await shot('screens', 'prd-02-orders-1366.png');
  const OT = [['overview', /Release checks|Machines/, 'ORD-P102'], ['stages', /Fabrication|Cutting/, 'ORD-P102'], ['cards', /JC-/, 'ORD-P102'], ['bom', /SS304 sheet/, 'ORD-P103'], ['design', /Design|Drawing/i, 'ORD-P103'], ['quality', /QI-|Final quality/, 'ORD-P104'], ['issues', /cut-out/, 'ORD-P106'], ['dispatch', /Accounts|clearance|Packing/i, 'ORD-P101'], ['history', /History|released|accepted/i, 'ORD-P101']];
  for (const [tab, re, id] of OT) {
    if (await openOrder(id, tab, (t) => re.test(t), `PRD: order ${id} · ${tab} tab opens with its records`)) await shot('screens', `prd-03-order-${tab}-1366.png`);
  }
  try {
    await evaluate(`prdPanelOpenOrder('ORD-P101', 'overview')`);
    await waitFor(async () => /TPX-2026-0101/.test(await body()), 'serial');
    check('PRD: the completed order shows the machine serial number', true);
  } catch (e) { check('PRD: the completed order shows the machine serial number', false, e.message); }
  problemsCheck('PRD orders');

  await section('prd>jobcards', 'PRD: Job Cards lists cards with status tabs and summary cards', (t) => /JC-/.test(t) && /Frame - machine 1/.test(t) && /New job card/.test(t));
  await shot('screens', 'prd-04-jobcards-1366.png');
  const jcId = db.prepare("SELECT id FROM production_tasks WHERE title = 'Frame - machine 2'").get().id;
  try {
    await click(`#tpPrd [data-jc="${jcId}"]`);
    await waitFor(async () => /Frame - machine 2/.test(await body()) && /History/.test(await body()), 'job card detail');
    check('PRD: a job card opens with its plan, hours, actions and history', /Planned/.test(await body()));
    await shot('screens', 'prd-05-jobcard-detail-1366.png');
  } catch (e) { check('PRD: a job card opens with its plan, hours, actions and history', false, e.message); }
  problemsCheck('PRD job cards');

  await section('prd>materials', 'PRD: Material Requests lists the BOM request with the Stores decision', (t) => /MR-/.test(t) && /ORD-P103/.test(t));
  await shot('screens', 'prd-06-materials-1366.png');
  try {
    const opened = await evaluate(`(() => { const b = document.querySelector('#tpPrd [data-mr]'); if (!b) return false; b.click(); return true; })()`);
    await waitFor(async () => opened && /SS304 sheet/.test(await body()) && /Purchase|purchase/.test(await body()), 'MR detail');
    const t = await body();
    check('PRD: a material request shows issued from stock (12) and the shortage sent to Purchase (8); no stock edit buttons', /12/.test(t) && /8/.test(t) && !/Adjust stock|Edit stock/i.test(t));
    await shot('screens', 'prd-07-mr-detail-1366.png');
  } catch (e) { check('PRD: a material request shows issued from stock (12) and the shortage sent to Purchase (8); no stock edit buttons', false, e.message); }

  await section('prd>workorders', 'PRD: Work Orders / Planning shows planned stages, workload and leave', (t) => /ORD-P102/.test(t) && /Fabrication|Cutting/i.test(t) && /leave/i.test(t));
  await shot('screens', 'prd-08-workorders-1366.png');
  await section('prd>stages', 'PRD: Production Stages shows the stage flow and the issues list (blocking issue visible)', (t) => /Production issues and rework/.test(t) && /cut-out/.test(t));
  await shot('screens', 'prd-09-stages-1366.png');
  await section('prd>quality', 'PRD: Quality Inspection lists inspections (failed one with rework) and machine tests', (t) => /QI-/.test(t) && /ORD-P104/.test(t) && /Machine testing/.test(t));
  await shot('screens', 'prd-10-quality-1366.png');
  try {
    await click('#tpPrd [data-qkind="tests"]');
    await waitFor(async () => (await loaded()) && /MT-/.test(await body()), 'tests');
    check('PRD: the Machine testing tab lists the approved factory acceptance tests', /Factory Acceptance Test/.test(await body()));
    await shot('screens', 'prd-11-quality-tests-1366.png');
  } catch (e) { check('PRD: the Machine testing tab lists the approved factory acceptance tests', false, e.message); }
  await section('prd>dispatch', 'PRD: Dispatch Readiness shows the completed orders with Accounts clearance and dispatch states', (t) => /ORD-P101/.test(t) && /ORD-P107/.test(t) && /Dispatched/.test(t));
  await shot('screens', 'prd-12-dispatch-1366.png');
  try {
    const t = await body();
    check('PRD: ORD-P101 waits for Accounts (Production cannot clear payment); ORD-P107 is dispatched', /Awaiting commercial clearance|Accounts/i.test(t) && !/Verify payment|Mark paid/i.test(t));
  } catch (e) { check('PRD: dispatch state wording', false, e.message); }
  await section('prd>reports', 'PRD: Reports lists 16 reports with a table and the download', (t) => /Reports \(16\)/.test(t) && /Download Excel \(CSV\)/.test(t));
  await shot('screens', 'prd-13-reports-1366.png');
  await section('prd>notifications', 'PRD: Notifications are grouped (action required, approvals, reminders, updates)', (t) => /Action required/.test(t) && /Approvals/.test(t));
  await shot('screens', 'prd-14-notifications-1366.png');
  try {
    await nav('attendance');
    await waitFor(() => visible('#view-attendance'), 'attendance');
    check('PRD: Attendance opens the central attendance screen', true);
    await shot('screens', 'prd-15-attendance-1366.png');
  } catch (e) { check('PRD: Attendance opens the central attendance screen', false, e.message); }
  problemsCheck('PRD sections');

  /* ---- an employee starts a job card from the screen */
  await openAs(S.FIT);
  try {
    await waitFor(() => visible('#view-prdpanel'), 'panel for fitter', 20000);
    await nav('prd>jobcards'); await waitFor(loaded, 'cards');
    await click(`#tpPrd [data-jc="${jcId}"]`);
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#tpPrd [data-ca="start"]')`)), 'start button');
    await click('#tpPrd [data-ca="start"]');
    await waitFor(() => db.prepare('SELECT card_status FROM production_tasks WHERE id = ?').get(jcId).card_status === 'in_progress', 'card started');
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#tpPrd [data-ca="pause"]')`)), 'pause offered');
    check('FIT: the assigned employee starts the job card from the screen (status In progress, Pause now offered)', true);
    await shot('screens', 'prd-16-jobcard-started-1366.png');
  } catch (e) { check('FIT: the assigned employee starts the job card from the screen (status In progress, Pause now offered)', false, e.message); }
  problemsCheck('FIT');

  /* ---- widths: 16 screens x 5 widths */
  await openAs(PROD);
  await waitFor(() => visible('#view-prdpanel'), 'panel', 20000);
  const SCREENS = [['dashboard'], ['orders'], ['order', 'ORD-P102', 'overview'], ['order', 'ORD-P103', 'bom'], ['order', 'ORD-P104', 'quality'], ['order', 'ORD-P101', 'dispatch'], ['jobcards'], ['materials'], ['workorders'], ['stages'], ['quality'], ['quality', 'tests'], ['dispatch'], ['reports'], ['notifications'], ['order', 'ORD-P106', 'issues']];
  const overflow = [];
  for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080]]) {
    await size(w, h);
    for (const [sec, a, b] of SCREENS) {
      const name = [sec, a, b].filter(Boolean).join('-');
      try {
        if (sec === 'order') { await evaluate(`prdPanelOpenOrder(${JSON.stringify(a)}, ${JSON.stringify(b)})`); await sleep(250); await waitFor(async () => (await loaded()) && (await body()).includes(a), name); }
        else {
          await nav(`prd>${sec}`); await waitFor(loaded, sec);
          if (a === 'tests') { await click('#tpPrd [data-qkind="tests"]'); await sleep(250); await waitFor(async () => (await loaded()) && /MT-/.test(await body()), name); }
        }
        await sleep(200);
        if (!(await fits())) overflow.push(`${name}@${w}`);
        await shot('widths', `w${w}-${name}.png`);
        if (a === 'tests') { await click('#tpPrd [data-qkind="inspections"]'); await sleep(150); }
      } catch (e) { overflow.push(`${name}@${w}: ${e.message}`); }
    }
  }
  check('PRD: 16 screens at 1280 / 1366 / 1440 / 1600 / 1920 fit without sideways page scrolling (wide tables scroll inside their box)', overflow.length === 0, overflow.slice(0, 8).join(' | '));
  await size(1366, 768);
  problemsCheck('PRD widths');

  /* ======================================================== /production */
  await openAs(PROD, '/production');
  try { await waitFor(async () => (await visible('#view-prdpanel')) && (await loaded()), 'panel via /production', 15000); check('/production: Production staff land on the Production panel and the address stays /production', (await evaluate('location.pathname')) === '/production'); } catch (e) { check('/production: Production staff land on the Production panel', false, e.message); }
  // /production is the Production team's sign-in address (config/panels.js + panel-entry.js, 24 Oct 2026): another role
  // signed in there is signed out again and told which address is theirs. The server refuses the panel's data anyway.
  try {
    await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await cdp('Network.clearBrowserCookies');
    await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(SE), httpOnly: true, sameSite: 'Lax' });
    problems = [];
    await cdp('Page.navigate', { url: `${server.baseUrl}/production` });
    await waitFor(async () => /This sign-in page is for Production/.test(await text('#loginError')), 'wrong-panel message', 30000);
    const st = await evaluate(`({ prd: document.getElementById('view-prdpanel').classList.contains('active'), login: !document.getElementById('loginScreen').classList.contains('hidden'), msg: document.getElementById('loginError').textContent })`);
    const seApi = await apiAs(SE, 'GET', '/production-panel/v2/dashboard');
    check('/production: a Sales Engineer is signed out there and told their own address; the Production panel is not shown and the API refuses (403)', !st.prd && st.login && /Your account belongs to/.test(st.msg) && seApi.status === 403, JSON.stringify({ ...st, api: seApi.status }).slice(0, 300));
    await shot('screens', 'prd-17-wrong-panel-signin-1366.png');
  } catch (e) { check('/production: a Sales Engineer is signed out there and told their own address; the Production panel is not shown and the API refuses (403)', false, e.message); }
  problems = [];

  /* ======================================================== SUPER ADMIN */
  await openAs(SA);
  try {
    const pages = ['overview', 'masters', 'workflow', 'quality', 'people', 'notifications', 'activity'];
    const seen = [];
    for (const ps of pages) {
      await evaluate(`saConsoleGo('panels', { panel: '2-12', ps: '${ps}' })`);
      await waitFor(async () => { const t = await text('#sacRoot'); return /Production|Quality|Stage|Reminder|Designer|location/i.test(t) && !/Loading/.test(t); }, `SA ${ps}`, 15000);
      seen.push(ps);
      await shot('super-admin', `sa-production-${ps}-1366.png`);
    }
    check('SA: the Control Centre has the Production pages (overview, masters, workflow, quality, people, reminders, audit)', seen.length === pages.length, seen.join(','));
  } catch (e) { check('SA: the Control Centre has the Production pages (overview, masters, workflow, quality, people, reminders, audit)', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-12', ps: 'workflow' })`);
    await waitFor(async () => /Accounts|clearance/i.test(await text('#sacRoot')), 'workflow rules');
    check('SA: the workflow page shows the dispatch clearance rule set in the seed (Accounts clears each dispatch)', true);
  } catch (e) { check('SA: the workflow page shows the dispatch clearance rule', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-12', ps: 'overview' })`);
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#sacRoot [data-tp-open]')`)), 'open button');
    await click('#sacRoot [data-tp-open]');
    await waitFor(async () => (await visible('#view-prdpanel')) && (await loaded()) && (await evaluate(`document.querySelectorAll('#tpPrd .tp-strip-b').length === 10`)), 'SA panel');
    check('SA: opens the Production panel itself with a section strip (10 sections)', true);
    await shot('super-admin', 'sa-production-panel-1366.png');
  } catch (e) { check('SA: opens the Production panel itself with a section strip (10 sections)', false, e.message); }
  problemsCheck('SA');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`Screenshots: ${shotRoot()}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
