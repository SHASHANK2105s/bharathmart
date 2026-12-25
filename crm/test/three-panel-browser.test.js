'use strict';

/**
 * Three-panel brief (12 Dec 2026), headless Chrome on an isolated DB / server with fictional data (no real e-mail or
 * WhatsApp). Inside Sales, Support / Service Coordinator and AMC Coordinator:
 *  - the sidebar shows exactly the brief's sections (no Service / AMC items for Inside Sales);
 *  - every sidebar section opens and shows its own content (new sections and the embedded existing screens);
 *  - dashboard cards open their lists; ticket / contract detail opens embedded and Back returns to the section;
 *  - the Super Admin opens all three panels with a section strip;
 *  - five desktop widths (1280, 1366, 1440, 1536, 1920): dashboard fits without sideways scrolling, screenshots saved;
 *  - no console errors, uncaught exceptions or failed API calls.
 * Screenshots: QA_SHOT_DIR (defaults to the isolated temp folder).
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'three-panel-browser', isolate: true });
const jwt = require('jsonwebtoken');
const { seedThreePanel } = require('./_three-panel-seed');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function apiAs(uid, method, route, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, 'x-change-reason': 'three-panel browser check' }, body: body ? JSON.stringify(body) : undefined });
  return res.status;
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { last = await fn(); if (last) return last; } catch (_) { /* retry */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  try { await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000); } catch (e) { throw new Error(`${e.message}: ${problems.slice(0, 8).join(' | ')}`); }
  await sleep(600);
  // The existing location-sharing question (live-location-ui.js) may appear once per person: answer "No, thanks".
  for (let i = 0; i < 15; i += 1) { if (await evaluate(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
const shotDir = () => process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
async function shot(name) {
  fs.mkdirSync(shotDir(), { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shotDir(), name), Buffer.from(data, 'base64'));
}
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300); }
const sidebar = () => evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView)`);
const activeItem = () => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView || ''`);
async function click(sel) { const ok = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`); if (!ok) throw new Error(`no element ${sel}`); }
const nav = (item) => click(`#shdNav [data-shd-view="${item}"]`);
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length > 0; })()`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const loaded = (root) => evaluate(`(() => { const b = document.querySelector('#${root} .tp-body'); return !!b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 0; })()`);
const fits = () => evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
function problemsCheck(label) { const p = problems.slice(); check(`${label}: no console errors, uncaught exceptions or failed API calls`, p.length === 0, p.slice(0, 6).join(' | ')); }

// One section of a panel: click the sidebar item, wait for the expected content, check the highlight.
async function section(item, label, expect, highlight) {
  try {
    await nav(item);
    const ok = await waitFor(expect, label, 15000);
    await sleep(150);
    const act = await activeItem();
    check(`${label}`, !!ok && act === (highlight || item), `active=${act}`);
  } catch (e) { check(label, false, e.message); }
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const S = seedThreePanel(db, users);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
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

  /* ======================================================== INSIDE SALES */
  await apiAs(S.IS, 'POST', '/attendance/check-in', { lat: 12.97, lng: 77.59 }); // 23 Dec 2026 (DEF-IS-08): the day starts with check-in
  await openAs(S.IS);
  // 23 Dec 2026 (owner, Inside Sales Batch C): six menu items + Notifications / My Attendance. Enquiry Validation, Exception
  // Queues and Assignment & Routing live inside the Dashboard (Action Queue + side cards) and still open by their old keys.
  const open = (sec) => evaluate(`window.tpPanel.isp.open(${JSON.stringify(sec)}); true`);
  async function inner(sec, label, expect, highlight) {
    try { await open(sec); const ok = await waitFor(expect, label, 15000); await sleep(150); const act = await activeItem(); check(label, !!ok && act === highlight, `active=${act}`); } catch (e) { check(label, false, e.message); }
  }
  try {
    await waitFor(() => evaluate(`document.querySelectorAll('#tpIsp .isd-kpi').length === 4`), 'Inside Sales dashboard figures', 20000);
    check('IS: signs in to the Inside Sales dashboard with 4 headline figures', await visible('#view-ispanel'));
  } catch (e) { check('IS: signs in to the Inside Sales dashboard with 4 headline figures', false, e.message); }
  const isSide = await sidebar();
  check('IS: sidebar has the 6 approved sections in order, then Notifications and My Attendance (23 Dec owner approval)', JSON.stringify(isSide) === JSON.stringify(['isp>dashboard', 'isp>enquiries', 'isp>new', 'isp>followups', 'dealeradmin>claims', 'isp>reports', 'isp>notifications', 'attendance']), isSide.join(','));
  const isLabels = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim()).join('|')`);
  check('IS: no Service, AMC, Customer Communication or Masters & Settings item', !/Service|AMC|Communication|Masters/i.test(isLabels), isLabels);
  await section('isp>dashboard', 'IS: Dashboard shows the Action Queue, Assignment & Routing and the other queues', async () => (await loaded('tpIsp')) && /Action Queue/.test(await text('#tpIsp')) && /Assignment & Routing/.test(await text('#tpIsp')) && /Other queues/.test(await text('#tpIsp')));
  await shot('is-01-dashboard-1366.png');
  await section('isp>enquiries', 'IS: Enquiries opens the full sales enquiry list', async () => (await visible('#view-enquiries')) && /Enquiry Desk|Enquiries/.test(await text('#deskTitle')));
  const deskTiles = await evaluate(`document.querySelector('#view-enquiries').textContent`);
  check('IS: the enquiry list has no Service or AMC queue tiles and no Register service enquiry button', !/Register service enquiry/i.test(deskTiles) && !(await evaluate(`[...document.querySelectorAll('#view-enquiries [data-queue]')].some((b) => /^(service|amc)$/.test(b.dataset.queue))`)), '');
  await shot('is-02-enquiries-1366.png');
  try {
    await nav('isp>new');
    await waitFor(() => visible('#modalEnquiry'), 'enquiry form', 8000);
    check('IS: New Enquiry opens the shared enquiry form', true);
    await shot('is-03-new-enquiry-1366.png');
    await evaluate(`(() => { const m = document.getElementById('modalEnquiry'); const x = m && m.querySelector('[data-close], .modal-close, .close, button[aria-label="Close"]'); if (x) x.click(); else if (typeof closeModal === 'function') closeModal('modalEnquiry'); })()`);
    await sleep(300);
  } catch (e) { check('IS: New Enquiry opens the shared enquiry form', false, e.message); }
  await inner('validation', 'IS: the Enquiry Validation queues open as the Action Queue (Dashboard highlighted)', async () => (await visible('#view-enquiries')) && /Action Queue/.test(await text('#deskTitle')), 'isp>dashboard');
  await shot('is-04-validation-1366.png');
  await inner('assignment', 'IS: Assignment & Routing shows queues and assignment history', async () => (await loaded('tpIsp')) && /Assignment history/.test(await text('#tpIsp')), 'isp>dashboard');
  await shot('is-05-assignment-1366.png');
  await section('isp>followups', 'IS: Follow-ups & SLA shows tabs and is read-only', async () => (await loaded('tpIsp')) && (await evaluate(`document.querySelectorAll('#tpIsp .fc-tab').length`)) >= 5);
  check('IS: Follow-ups & SLA offers no call, outcome or date-change action', !(await evaluate(`[...document.querySelectorAll('#tpIsp button')].some((b) => /^(Call|Log call|Change date|Record outcome|Reschedule)/i.test(b.textContent.trim()))`)));
  await shot('is-06-followups-1366.png');
  await inner('exceptions', 'IS: the Exception Queues open as the Action Queue (Dashboard highlighted)', async () => (await visible('#view-enquiries')) && /Action Queue/.test(await text('#deskTitle')), 'isp>dashboard');
  check('IS: no Merge button anywhere on the desk', !(await evaluate(`[...document.querySelectorAll('#view-enquiries button')].some((b) => /^Merge/i.test(b.textContent.trim()))`)));
  await shot('is-07-exceptions-1366.png');
  await section('isp>reports', 'IS: Reports & Analytics shows the moved charts and the source / state / city / engineer tables', async () => (await loaded('tpIsp')) && /Enquiry funnel/.test(await text('#tpIsp')) && /Recent activity/.test(await text('#tpIsp')) && /Enquiries by source/.test(await text('#tpIsp')) && /Assignment by Sales Engineer/.test(await text('#tpIsp')));
  await shot('is-08-reports-1366.png');
  await section('isp>notifications', 'IS: Notifications shows unread / all', async () => (await loaded('tpIsp')) && /Unread/.test(await text('#tpIsp')));
  await section('attendance', 'IS: Attendance opens', async () => visible('#view-attendance'));
  // A dashboard figure opens its list.
  try {
    await nav('isp>dashboard'); await waitFor(() => evaluate(`document.querySelectorAll('#tpIsp .isd-kpi').length === 4`), 'figures');
    await click('#tpIsp .isd-kpi[data-isd-kpi="new_today"]');
    await waitFor(() => visible('#view-enquiries'), 'figure list');
    check('IS: the "New Enquiries Today" figure opens the enquiry list', true);
  } catch (e) { check('IS: the "New Enquiries Today" figure opens the enquiry list', false, e.message); }
  problemsCheck('IS');

  /* ======================================================== SUPPORT / SERVICE COORDINATOR */
  await openAs(S.SC);
  const scSide = await sidebar();
  check('SC: sidebar has the 15 brief sections in order', JSON.stringify(scSide) === JSON.stringify(['scp>dashboard', 'scp>tickets', 'scp>register', 'scp>validation', 'scp>assignment', 'scp>visits', 'scp>coverage', 'scp>spares', 'scp>svcreports', 'scp>feedback', 'scp>exceptions', 'scp>history', 'scp>reports', 'scp>notifications', 'attendance']), scSide.join(','));
  const scIn = async (re) => (await loaded('tpScp')) && (await visible('#tpScp')) && re.test(await text('#tpScp'));
  const scEmb = async () => (await visible('#scdRoot')) && !(await visible('#tpScp'));
  await section('scp>dashboard', 'SC: Dashboard shows 12 cards and charts', async () => (await scIn(/Tickets by status/)) && (await evaluate(`document.querySelectorAll('#tpScp .tp-card').length`)) === 12);
  await shot('sc-01-dashboard-1366.png');
  await section('scp>tickets', 'SC: Service Tickets lists tickets', async () => scIn(/SC-T1/));
  await section('scp>register', 'SC: Register Service Request opens the complaint form', async () => (await scEmb()) && /New complaint|Name, company, phone/.test(await text('#scdRoot')));
  await shot('sc-03-register-1366.png');
  await section('scp>validation', 'SC: Request Validation lists new complaints', async () => scIn(/not yet checked/));
  await section('scp>assignment', 'SC: Assignment Monitoring shows waiting tickets and read-only suggestions', async () => scIn(/Waiting for an engineer/));
  await section('scp>visits', 'SC: Visit Coordination shows visit tabs', async () => scIn(/Confirm the date/));
  await section('scp>coverage', 'SC: Warranty & AMC Coverage shows coverage per ticket', async () => scIn(/Coverage is read/));
  await section('scp>spares', 'SC: Spare Parts Tracking shows the waiting request', async () => scIn(/Sealing jaw heater/));
  await section('scp>svcreports', 'SC: Service Reports shows pending reports', async () => scIn(/cannot edit an engineer/));
  await section('scp>feedback', 'SC: Customer Follow-ups & Feedback shows tabs', async () => scIn(/Awaiting customer/));
  await section('scp>exceptions', 'SC: Exception Queues & Escalations shows kinds', async () => scIn(/Limits are set by the Super Admin/));
  await shot('sc-11-exceptions-1366.png');
  try {
    await nav('scp>history'); await waitFor(() => scIn(/at least 3 characters/), 'history form');
    await evaluate(`(() => { const f = document.querySelector('#tpScp [data-fs]'); f.elements.q.value = 'SN-T2'; f.requestSubmit(); })()`);
    await waitFor(() => scIn(/Service tickets/), 'history result');
    check('SC: Service History finds a machine by serial number', /SC-T2/.test(await text('#tpScp')));
  } catch (e) { check('SC: Service History finds a machine by serial number', false, e.message); }
  await section('scp>reports', 'SC: Reports & Analytics shows a report table', async () => scIn(/rows/));
  await section('scp>notifications', 'SC: Notifications shows unread / all', async () => scIn(/Unread/));
  // Card → list; ticket → embedded detail; Back → the section.
  try {
    await nav('scp>dashboard'); await waitFor(() => evaluate(`document.querySelectorAll('#tpScp .tp-card').length === 12`), 'cards');
    await click('#tpScp .tp-card[data-card="new"]');
    await waitFor(() => scIn(/SC-T1/), 'new tickets list');
    check('SC: the New card opens its ticket list (Service Tickets highlighted)', (await activeItem()) === 'scp>tickets' && !/SC-T5/.test(await text('#tpScp')));
    await click('#tpScp [data-ticket="SC-T1"]');
    await waitFor(async () => (await scEmb()) && /SC-T1/.test(await text('#scdRoot')), 'ticket detail');
    check('SC: a ticket opens its detail inside the panel', (await activeItem()) === 'scp>tickets');
    await shot('sc-02-ticket-detail-1366.png');
    await click('#scdBack');
    await waitFor(() => scIn(/SC-T1/), 'back to list');
    check('SC: Back returns to Service Tickets', true);
  } catch (e) { check('SC: card → list → ticket → back', false, e.message); }
  problemsCheck('SC');

  /* ======================================================== AMC COORDINATOR */
  await openAs(S.AC);
  const acSide = await sidebar();
  check('AC: sidebar has the 15 brief sections in order', JSON.stringify(acSide) === JSON.stringify(['acp>dashboard', 'acp>enquiries', 'acp>register', 'acp>validation', 'acp>contracts', 'acp>expiry', 'acp>renewals', 'acp>quotations', 'acp>pm', 'acp>visits', 'acp>exceptions', 'acp>history', 'acp>reports', 'acp>notifications', 'attendance']), acSide.join(','));
  const acIn = async (re) => (await loaded('tpAcp')) && (await visible('#tpAcp')) && re.test(await text('#tpAcp'));
  const acEmb = async (re) => (await visible('#acdRoot')) && !(await visible('#tpAcp')) && (!re || re.test(await text('#acdRoot')));
  await section('acp>dashboard', 'AC: Dashboard shows 12 cards, charts and the renewal rule (draft automatic, start only after approval and acceptance)', async () => (await acIn(/a renewal starts only after approval and the customer's acceptance/)) && (await evaluate(`document.querySelectorAll('#tpAcp .tp-card').length`)) === 12);
  await shot('ac-01-dashboard-1366.png');
  await section('acp>enquiries', 'AC: AMC Enquiries lists the Karnataka request only', async () => (await acIn(/AMR-0001/)) && !/AMR-0002/.test(await text('#tpAcp')));
  try {
    await nav('acp>register'); await waitFor(() => acIn(/at least 3 characters/), 'machine search');
    await evaluate(`(() => { const f = document.querySelector('#tpAcp [data-fs]'); f.elements.q.value = 'Cust A6'; f.requestSubmit(); })()`);
    await waitFor(() => acIn(/ORD-A6/), 'machine result');
    await click('#tpAcp [data-pick="ORD-A6"]');
    await waitFor(() => evaluate(`!!document.querySelector('#tpAcp [data-reg]')`), 'request form');
    check('AC: Register AMC Request finds the installed machine and shows the request form without a price field', !(await evaluate(`!!document.querySelector('#tpAcp [data-reg] [name*="price"], #tpAcp [data-reg] [name*="value"], #tpAcp [data-reg] [name*="amount"]')`)) && (await activeItem()) === 'acp>register');
    await shot('ac-03-register-1366.png');
  } catch (e) { check('AC: Register AMC Request finds the machine and shows the form', false, e.message); }
  await section('acp>validation', 'AC: Request Validation lists requests to check', async () => acIn(/Check each new request/));
  await section('acp>contracts', 'AC: Active Contracts opens the contract list', async () => acEmb());
  await shot('ac-05-contracts-1366.png');
  await section('acp>expiry', 'AC: Expiring & Expired opens', async () => acEmb());
  await section('acp>renewals', 'AC: Renewals & Follow-ups opens', async () => acEmb());
  await section('acp>quotations', 'AC: AMC Quotations & Approvals shows tabs', async () => acIn(/Awaiting approval/));
  await section('acp>pm', 'AC: Preventive Maintenance Schedule opens the calendar', async () => acEmb());
  await shot('ac-09-pm-1366.png');
  await section('acp>visits', 'AC: Maintenance Visit Tracking shows tabs', async () => acIn(/Service Manager assigns engineers/));
  await section('acp>exceptions', 'AC: Exception Queues & Escalations shows kinds', async () => acIn(/Limits are set by the Super Admin/));
  try {
    await nav('acp>history'); await waitFor(() => acIn(/at least 3 characters/), 'history form');
    await evaluate(`(() => { const f = document.querySelector('#tpAcp [data-fs]'); f.elements.q.value = 'Cust A1'; f.requestSubmit(); })()`);
    await waitFor(() => acIn(/Maintenance visits/), 'history result');
    check('AC: Customer & Machine History finds contracts, visits and requests', /AMC-X1/.test(await text('#tpAcp')) && /AMR-0001/.test(await text('#tpAcp')));
  } catch (e) { check('AC: Customer & Machine History search', false, e.message); }
  await section('acp>reports', 'AC: Reports & Analytics shows a report table', async () => acIn(/rows/));
  await section('acp>notifications', 'AC: Notifications shows unread / all', async () => acIn(/Unread/));
  try {
    await nav('acp>dashboard'); await waitFor(() => evaluate(`document.querySelectorAll('#tpAcp .tp-card').length === 12`), 'cards');
    await click('#tpAcp .tp-card[data-card="upcoming"]');
    await waitFor(() => acIn(/AMC-X1/), 'upcoming list');
    check('AC: the Upcoming Expiries card opens its list (Dashboard highlighted)', (await activeItem()) === 'acp>dashboard');
    await click('#tpAcp [data-contract="AMC-X1"]');
    await waitFor(() => acEmb(/AMC-X1/), 'contract detail');
    check('AC: a contract opens its detail inside the panel', true);
    await shot('ac-02-contract-detail-1366.png');
    await click('#acdBack');
    await waitFor(() => acIn(/AMC-X1/), 'back to the card list');
    check('AC: Back returns to the list the contract was opened from', !(await visible('#acdRoot')) && (await activeItem()) === 'acp>dashboard');
  } catch (e) { check('AC: card → list → contract → back', false, e.message); }
  problemsCheck('AC');

  /* ======================================================== SUPER ADMIN */
  await openAs(S.SA);
  for (const [key, view, root, label] of [['isp', 'ispanel', 'tpIsp', 'Inside Sales'], ['scp', 'svccoord', 'tpScp', 'Support Coordinator'], ['acp', 'amccoord', 'tpAcp', 'AMC Coordinator']]) {
    try {
      await evaluate(`window.tpPanel.${key}.open('dashboard')`);
      await waitFor(async () => (await visible(`#view-${view}`)) && (await loaded(root)) && (await evaluate(`document.querySelectorAll('#${root} .tp-strip-b').length`)) >= (key === 'isp' ? 7 : 9), `${label} for SA`); // Inside Sales: 7 sections since 23 Dec 2026 (Batch C)
      check(`SA: opens the ${label} panel with a section strip`, true);
      await shot(`sa-${key}-dashboard-1366.png`);
    } catch (e) { check(`SA: opens the ${label} panel with a section strip`, false, e.message); }
  }
  check('SA: the Inside Sales desk still shows Service and AMC queues to the Super Admin', await (async () => { await evaluate(`window.deskOpenFull && window.deskOpenFull()`); await sleep(1200); return evaluate(`/Service|AMC/.test(document.getElementById('view-enquiries').textContent)`); })());
  // Control Centre: the Support Coordinator (2.10) and AMC Coordinator (2.11) administration pages.
  const sacBody = async () => evaluate(`(() => { const b = document.getElementById('sacPanelBody'); return b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 20 ? b.textContent : ''; })()`);
  for (const [pid, name, secs] of [['2-10', 'Support Coordinator', ['overview', 'workflow', 'rules', 'access', 'activity']], ['2-11', 'AMC Coordinator', ['overview', 'rules', 'access', 'activity']]]) {
    const bad = [];
    for (const ps of secs) {
      try {
        await evaluate(`window.saConsoleGo('panels', { panel: '${pid}', ps: '${ps}' })`);
        const t = await waitFor(sacBody, `${pid} ${ps}`, 10000);
        if (/Could not load|not available/.test(t)) bad.push(`${ps}: ${t.slice(0, 80)}`);
        await shot(`sa-cc-${pid}-${ps}-1366.png`);
      } catch (e) { bad.push(`${ps}: ${e.message}`); }
    }
    check(`SA Control Centre: every ${name} administration page loads (${secs.join(', ')})`, bad.length === 0, bad.join(' | '));
  }
  const reasonSave = async (formId, setJs, reason) => {
    await evaluate(`(() => { const f = document.getElementById('${formId}'); ${setJs}; f.requestSubmit(); })()`);
    await waitFor(() => visible('#sacReasonText'), 'reason dialog', 8000);
    if (reason == null) { await click('#sacReasonCancel'); await sleep(500); return; }
    await evaluate(`(() => { document.getElementById('sacReasonText').value = ${JSON.stringify(reason)}; document.getElementById('sacReasonForm').requestSubmit(); })()`);
    await sleep(1200);
  };
  const setting = (key) => { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : {}; };
  const auditWith = (action, reason) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND details LIKE ?').get(action, `%${reason}%`).n;
  try {
    await evaluate(`window.saConsoleGo('panels', { panel: '2-10', ps: 'rules' })`); await waitFor(() => evaluate(`!!document.getElementById('sacScRules')`), 'limits form');
    await reasonSave('sacScRules', "f.elements.response_hours.value = '9'", null);
    check('SA Control Centre: cancelling the reason saves nothing', (setting('support_panel_rules').response_hours || 4) !== 9);
    await evaluate(`window.saConsoleGo('panels', { panel: '2-10', ps: 'rules' })`); await waitFor(() => evaluate(`!!document.getElementById('sacScRules')`), 'limits form');
    await reasonSave('sacScRules', "f.elements.response_hours.value = '6'", 'Owner asked for a six hour response');
    check('SA Control Centre: Support limit saved with the reason in the audit log', setting('support_panel_rules').response_hours === 6 && auditWith('support_panel_rules_saved', 'six hour response') === 1, JSON.stringify(setting('support_panel_rules')));
    await evaluate(`window.saConsoleGo('panels', { panel: '2-11', ps: 'rules' })`); await waitFor(() => evaluate(`!!document.getElementById('sacAcRem')`), 'reminders form');
    await reasonSave('sacAcRem', "f.elements.amc_reminder_days.value = '60, 30, 7'", 'AMC reminders at sixty thirty seven');
    check('SA Control Centre: AMC expiry reminders saved with the reason in the audit log', JSON.stringify(setting('service_ops_rules').amc_reminder_days) === '[60,30,7]' && auditWith('service_rules_saved', 'sixty thirty seven') >= 1, JSON.stringify(setting('service_ops_rules').amc_reminder_days));
  } catch (e) { check('SA Control Centre: settings saves', false, e.message); }
  problemsCheck('SA');

  /* ======================================================== WIDTHS */
  const WIDTHS = [[1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080]];
  for (const [who, uid, item, root] of [['is', S.IS, 'isp>dashboard', 'tpIsp'], ['sc', S.SC, 'scp>dashboard', 'tpScp'], ['ac', S.AC, 'acp>dashboard', 'tpAcp']]) {
    await openAs(uid);
    const bad = [];
    for (const [w, h] of WIDTHS) {
      await size(w, h);
      try { await nav(item); await waitFor(() => loaded(root), 'dashboard'); await sleep(300); } catch (e) { bad.push(`${w}: ${e.message}`); continue; }
      if (!(await fits())) bad.push(`${w}: sideways scroll ${await evaluate('document.documentElement.scrollWidth')}`);
      const cardsOk = await evaluate(`[...document.querySelectorAll('#${root} .tp-card')].every((c) => c.scrollWidth <= c.clientWidth + 1)`);
      if (!cardsOk) bad.push(`${w}: card text overflows`);
      await shot(`width-${who}-${w}x${h}.png`);
    }
    check(`${who.toUpperCase()}: dashboard fits at 1280, 1366, 1440, 1536 and 1920 wide`, bad.length === 0, bad.join(' | '));
    problemsCheck(`${who.toUpperCase()} widths`);
  }
  await size(1366, 768);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`Screenshots: ${shotDir()}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  // 24 Dec 2026 (acceptance audit): a Chrome that stopped answering kept this process alive until the runner killed it
  // 25 minutes later; the results are printed, so leave now.
  setTimeout(() => process.exit(process.exitCode), 2000).unref();
});
