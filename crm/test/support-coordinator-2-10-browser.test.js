'use strict';

/**
 * Panel 2.10 Support / Service Coordinator (20 Dec 2026 completion), headless Chrome on an isolated DB / server with
 * fictional data (no real e-mail or WhatsApp). Replaces the screen checks of service-coordinator-browser.test.js, which
 * still look for the pre-12-Dec landing (#scdKpis with 13 cards) that the three-panel redesign replaced.
 *  - dashboard: 11 work queues (Location verification first, 21 Dec); a queue opens Service Tickets with the same number of rows; Your next steps;
 *  - ticket page: next step + Start, separate deadline pills, coverage, action boxes;
 *  - Call Customer without a phone system says so (never connected); No answer saved as not reached + CRM callback;
 *  - visit date pickers start today and the form refuses a past date;
 *  - leaving Register hides the complaint form (P0-4); validation tabs; Calls to make tab;
 *  - phone width 390: dashboard and ticket page without sideways scrolling; no console errors or failed API calls.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'support-coordinator-2-10-browser', isolate: true });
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
async function openAs(userId, menu = '#shdNav [data-shd-view^="scp>"]') {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  try { await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000); } catch (e) { let at = ''; try { at = await evaluate('location.href + " " + document.readyState + " " + document.body.innerText.slice(0, 120)'); } catch (_) { at = 'page not answering'; } throw new Error(`${e.message} (${at}): ${problems.slice(0, 8).join(' | ')}`); }
  // Wait for the menu itself: a fixed pause clicked before the sidebar was drawn on a busy computer.
  await waitFor(() => evaluate(`document.querySelectorAll(${JSON.stringify(menu)}).length > 0`), `menu ${menu}`, 30000);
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
  // Round-the-clock desk so the deadlines do not depend on the hour the suite runs.
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('support_panel_rules', ?, ?)").run(JSON.stringify({ weekly_off: 'none', work_start: '00:00', work_end: '23:59' }), Date.now());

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

  const scIn = async (re) => (await loaded('tpScp')) && (await visible('#tpScp')) && re.test(await text('#tpScp'));
  const scEmb = async () => (await visible('#scdRoot')) && !(await visible('#tpScp'));
  // Owner decision 20 Dec: no resolution deadline by default. Measure SC-T1 from its first response on, so the page shows
  // the first-response and assignment deadlines side by side.
  db.prepare("UPDATE service_complaints SET deadline_tracked = 1 WHERE id = 'SC-T1'").run();
  // 21 Dec (owner decision B): a website complaint without a state, for the shared Location verification queue.
  {
    const base = db.prepare("SELECT * FROM service_complaints WHERE id = 'SC-T1'").get();
    const row = { ...base, id: 'SC-LOC1', state: '', city: '', branch: '', pincode: '', owner_id: null, assigned_engineer_id: null, logged_by: users.admin, status: 'new', source: 'Website', complaint: 'LOCATION-HIDDEN-TEXT sealing jaw too hot', idempotency_key: 'browser-loc-1', created_at: Date.now() };
    const cols = Object.keys(row).filter((k) => k in base);
    db.prepare(`INSERT INTO service_complaints (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((k) => row[k]));
  }
  await openAs(S.SC);

  /* ---- dashboard work queues: counts match the lists */
  try {
    await nav('scp>dashboard');
    await waitFor(() => evaluate(`document.querySelectorAll('#tpScp .sc-q').length === 11`), 'work queues', 20000);
    check('SC 2.10: the dashboard shows the 11 work queues', true);
    const qs = await evaluate(`[...document.querySelectorAll('#tpScp .sc-q')].map((b) => [b.dataset.queue, Number(b.querySelector('b').textContent.replace(/\\D/g, '')) || 0])`);
    check('SC 2.10: the queues are Location verification, New, Verification, Unassigned, Overdue, Visits, Spares, Approval, Customer, Negative, Reopened', JSON.stringify(qs.map((x) => x[0])) === JSON.stringify(['location', 'new', 'verification', 'unassigned', 'overdue', 'visits', 'spares', 'approval', 'customer', 'negative', 'reopened']), qs.map((x) => x[0]).join(','));
    check('SC 2.10: "Your next steps" is shown', /Your next steps/.test(await text('#tpScp')));
    await shot('sc210-01-dashboard-queues-1366.png');
    const unassigned = qs.find((x) => x[0] === 'unassigned')[1];
    await click('#tpScp .sc-q[data-queue="unassigned"]');
    await waitFor(async () => (await activeItem()) === 'scp>tickets' && (await evaluate(`(document.querySelector('#tpScp [data-fs] [name="queue"]') || {}).value === 'unassigned'`)) && (await loaded('tpScp')), 'queue list');
    await sleep(300);
    const shown = await evaluate(`document.querySelectorAll('#tpScp table tbody tr').length`);
    check('SC 2.10: the Unassigned queue opens Service Tickets with the same number of rows', shown === Math.min(unassigned, 25), `queue ${unassigned}, rows ${shown}`);
    check('SC 2.10: the ticket list has a Next step column', /Next step/.test(await text('#tpScp')));
    await shot('sc210-02-unassigned-queue-1366.png');
  } catch (e) { check('SC 2.10: dashboard queues', false, e.message); }

  /* ---- Location verification (21 Dec, decision B): limited view, take the check, save the location */
  try {
    await nav('scp>dashboard'); await waitFor(() => evaluate(`document.querySelectorAll('#tpScp .sc-q').length === 11`), 'work queues', 20000);
    await click('#tpScp .sc-q[data-queue="location"]');
    await waitFor(() => evaluate(`!!document.querySelector('#tpScp [data-ticket="SC-LOC1"]')`), 'location queue list', 15000);
    check('SC 2.10: the Location verification queue lists the complaint without a state', true);
    await click('#tpScp [data-ticket="SC-LOC1"]');
    await waitFor(() => visible('#scdLocTake'), 'location view', 20000);
    const lt = await text('#scdRoot');
    check('SC 2.10: the location view shows only what finds the place (no complaint text) and offers "I will check it"', !/LOCATION-HIDDEN-TEXT/.test(lt) && /Location check/.test(lt) && /Place given/.test(lt), lt.slice(0, 160));
    await click('#scdLocTake'); await waitFor(() => visible('#scdLoc'), 'location form', 15000);
    check('SC 2.10: after "I will check it" the check is the coordinator\'s', /This check is yours/.test(await text('#scdRoot')));
    await evaluate(`(() => { const f = document.getElementById('scdLoc'); f.elements.pincode.value = '560010'; f.elements.state.value = 'Karnataka'; f.elements.city.value = 'Bengaluru'; f.requestSubmit(); return true; })()`);
    await waitFor(() => (db.prepare("SELECT state FROM service_complaints WHERE id = 'SC-LOC1'").get() || {}).state === 'Karnataka', 'location saved', 15000);
    await waitFor(async () => /LOCATION-HIDDEN-TEXT/.test(await text('#scdRoot')), 'full ticket after saving', 15000);
    check('SC 2.10: saving the location on the screen moves the complaint to Karnataka and opens it in full', true);
    await shot('sc210-03-location-verification-1366.png');
    await click('#scdBack').catch(() => {});
  } catch (e) { check('SC 2.10: location verification on the screen', false, e.message); }
  // Leave the list as the next step expects it (the Unassigned queue, as after the dashboard check).
  try {
    await nav('scp>dashboard'); await waitFor(() => evaluate(`document.querySelectorAll('#tpScp .sc-q').length === 11`), 'work queues', 20000);
    await click('#tpScp .sc-q[data-queue="unassigned"]'); await waitFor(async () => (await activeItem()) === 'scp>tickets' && (await loaded('tpScp')), 'queue list');
  } catch (_) { /* the next step reports it */ }

  /* ---- ticket page: next step, deadlines, coverage, action boxes */
  try {
    await nav('scp>tickets'); await waitFor(() => scIn(/SC-T1/), 'tickets');
    await click('#tpScp [data-ticket="SC-T1"]');
    await waitFor(async () => (await scEmb()) && /SC-T1/.test(await text('#scdRoot')) && (await visible('#scdWork')), 'ticket page', 20000);
    check('SC 2.10: the ticket page shows the next step with a Start button', (await visible('#scdNext')) && /Your next step|Now with|Status/.test(await text('#scdNext')));
    check('SC 2.10: deadlines are shown as separate pills', (await evaluate(`document.querySelectorAll('#scdRoot .sc-due .pill, #scdRoot .sc-due span').length`)) >= 2, await text('#scdRoot .sc-due'));
    check('SC 2.10: the coverage is shown (warranty, AMC, chargeable or to verify)', /Under warranty|Active AMC|Chargeable service|Coverage requires verification/.test(await text('#scdRoot')));
    const forms = await evaluate(`[...document.querySelectorAll('#scdWork .sc-act')].map((d) => d.dataset.form)`);
    check('SC 2.10: the action boxes include call, remark and escalate', ['call', 'remark', 'escalate'].every((k) => forms.includes(k)), forms.join(','));
    await shot('sc210-03-ticket-page-1366.png');

    /* calls: the CRM never pretends a call was connected */
    await evaluate(`(() => { const d = document.querySelector('#scdWork .sc-act[data-form="call"]'); if (d) d.open = true; })()`);
    await click('#scdDial');
    await waitFor(async () => /did not place|dial the number/i.test(await text('#scdDialMsg')), 'dial message', 10000);
    check('SC 2.10: Call Customer without a phone system says to dial on the phone (not "connected")', !/connected/i.test(await text('#scdDialMsg')), await text('#scdDialMsg'));
    const outcomes = await evaluate(`[...document.querySelectorAll('#scdCall [name="outcome"] option')].filter((o) => o.value).map((o) => o.value)`);
    check('SC 2.10: the outcome list has the call outcomes (no appointment before an engineer is assigned)', outcomes.length === 10 && !outcomes.includes('appointment'), outcomes.join(','));
    await evaluate(`(() => { const f = document.getElementById('scdCall'); f.elements.outcome.value = 'no_answer'; f.elements.outcome.dispatchEvent(new Event('change')); f.requestSubmit(); })()`);
    await waitFor(async () => /No answer/.test(await text('#scdRoot')) && (await evaluate(`(() => { const r = ${JSON.stringify('')}; return true; })()`)), 'saved call', 10000);
    await sleep(800);
    const rec = db.prepare("SELECT * FROM service_call_outcomes WHERE ticket_id = 'SC-T1' ORDER BY id DESC LIMIT 1").get();
    check('SC 2.10: "No answer" is saved as not reached, with the next call planned by the CRM', !!rec && rec.outcome === 'no_answer' && rec.reached === 0 && !!rec.callback_at, JSON.stringify(rec || {}).slice(0, 160));
    await shot('sc210-04-call-saved-1366.png');
    await click('#scdBack');
    await waitFor(() => scIn(/SC-T1/), 'back');
  } catch (e) { check('SC 2.10: ticket page', false, e.message); }

  /* ---- visit date on an assigned ticket: no past date in the picker */
  try {
    await evaluate(`(() => { const f = document.querySelector('#tpScp [data-fs]'); f.elements.queue.value = ''; f.elements.card.value = ''; f.elements.q.value = 'SC-T2'; f.requestSubmit(); })()`);
    await waitFor(() => scIn(/SC-T2/), 'SC-T2 in the list');
    await click('#tpScp [data-ticket="SC-T2"]');
    await waitFor(async () => (await scEmb()) && /SC-T2/.test(await text('#scdRoot')) && (await visible('#scdWork')), 'ticket SC-T2', 20000);
    const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const mins = await evaluate(`[...document.querySelectorAll('#scdRoot input[type="date"][name="visit_date"], #scdRoot #scdVisit input[type="date"]')].map((i) => i.min)`);
    check('SC 2.10: visit date pickers start at today (no past dates)', mins.length > 0 && mins.every((m) => m === today), `${mins.join(',')} today ${today}`);
    const past = await evaluate(`(() => { const f = document.getElementById('scdVisit'); if (!f) return 'no form'; const i = f.querySelector('input[type="date"]'); i.value = '2026-01-05'; return f.checkValidity() ? 'accepted' : 'refused'; })()`);
    check('SC 2.10: the visit form refuses a past date before sending', past === 'refused', past);
    await click('#scdBack');
  } catch (e) { check('SC 2.10: visit date checks', false, e.message); }

  /* ---- P0-4: the Register form does not stay on other screens */
  try {
    await nav('scp>register'); await waitFor(() => scEmb(), 'register form');
    await nav('scp>dashboard'); await waitFor(() => scIn(/Work queues/), 'dashboard');
    await sleep(300);
    const leftover = await evaluate(`(() => { const r = document.getElementById('scdRoot'); return !!r && r.getClientRects().length > 0 && getComputedStyle(r).display !== 'none'; })()`);
    check('SC 2.10: leaving Register hides the complaint form', !leftover);
    await nav('scp>validation'); await waitFor(() => scIn(/not yet checked/), 'validation');
    check('SC 2.10: Request Validation has the check tabs', (await evaluate(`document.querySelectorAll('#tpScp [data-vk]').length`)) >= 4);
    await nav('scp>feedback'); await waitFor(() => scIn(/Calls to make|Awaiting customer/), 'feedback');
    check('SC 2.10: Follow-ups has the "Calls to make" tab', /Calls to make/.test(await text('#tpScp')));
  } catch (e) { check('SC 2.10: register form and sections', false, e.message); }
  problemsCheck('SC 2.10 desktop');

  /* ---- owner decisions 20 Dec: older ticket = review; payment apart from closing; terms chosen with the estimate */
  try {
    const old = Date.now() - 45 * 86400000;
    db.prepare("UPDATE service_complaints SET status = 'closed', resolved_at = ?, closed_at = ? WHERE id = 'SC-T5'").run(old, old);
    db.prepare("INSERT INTO service_repair_estimates (id, complaint_id, created_by, status, tax_rate, parts_subtotal, taxable_amount, tax_amount, total_amount, created_at, updated_at) VALUES ('SE-B1','SC-T2',?,'pending_approval',18,1000,1000,180,1180,?,?)").run(S.E1, Date.now(), Date.now());
    await nav('scp>tickets'); await waitFor(() => scIn(/SC-T/), 'tickets');
    await evaluate(`(() => { const f = document.querySelector('#tpScp [data-fs]'); f.elements.q.value = 'SC-T5'; f.requestSubmit(); })()`);
    await waitFor(() => evaluate(`!!document.querySelector('#tpScp [data-ticket="SC-T5"]') && !document.querySelector('#tpScp [data-ticket="SC-T1"]')`), 'SC-T5 in the list');
    await click('#tpScp [data-ticket="SC-T5"]');
    await waitFor(async () => (await scEmb()) && /SC-T5/.test(await text('#scdRoot')) && (await visible('#scdWork')), 'ticket SC-T5', 20000);
    check('SC 2.10: the ticket shows the payment on its own line', /Nothing to settle/.test(await text('#scdSettle')), await text('#scdSettle'));
    check('SC 2.10: for a ticket older than 30 days the form explains the review', /more than 30 days ago.*review/.test(await text('#scdWork [data-form="reopen"]')));
    await evaluate(`(() => { const f = document.getElementById('scdReopen'); f.elements.reason.value = 'Heater fails again'; f.requestSubmit(); })()`);
    await waitFor(() => !!db.prepare("SELECT 1 FROM service_reopen_requests WHERE ticket_id = 'SC-T5' AND status = 'pending'").get(), 'review request saved', 10000);
    await openAs(S.SM, '#svmTabs [data-tab]');
    await click('#svmTabs [data-tab="assignment"]');
    await waitFor(async () => /Older than 30 days: review/.test(await text('#svmPane')), 'review marked', 15000);
    check('SM: the request of the older ticket is marked as a review', true);
    await shot('sc210-07-sm-review-1366.png');
    await click('#svmTabs [data-tab="quotations"]');
    await waitFor(() => evaluate(`!!document.querySelector('#svmPane [data-est="approved|SE-B1"]')`), 'estimate row', 15000);
    await click('#svmPane [data-est="approved|SE-B1"]');
    await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog [name="payment_terms"]')`), 'approve form');
    await shot('sc210-08-sm-estimate-terms-1366.png');
    const submit = (v) => evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); Object.entries(${JSON.stringify(v)}).forEach(([k, x]) => { f.elements[k].value = x; }); f.requestSubmit(); })()`);
    const expected = problems.length;
    await submit({ payment_terms: 'advance' });
    await waitFor(async () => /not verified/.test(await text('.tp-dialog-formerror')), 'coverage message in the form', 10000);
    problems.splice(expected); // the refused first try (409) is the point of this check
    await submit({ payment_terms: 'advance', cover: 'checked', notes: 'Invoice of 2019 seen' });
    await waitFor(() => db.prepare("SELECT status FROM service_repair_estimates WHERE id = 'SE-B1'").get().status === 'approved', 'estimate approved', 10000);
    const est = db.prepare("SELECT payment_terms, approval_notes FROM service_repair_estimates WHERE id = 'SE-B1'").get();
    check('SM: approving an estimate asks for the payment terms and, without proof of cover, for the papers', est.payment_terms === 'advance' && /2019/.test(est.approval_notes), JSON.stringify(est));
    await waitFor(() => evaluate(`!document.querySelector('.tp-dialog')`), 'form closed');
    await sleep(500);
    problemsCheck('SM 2.10');
  } catch (e) { check('2.10 owner decisions of 20 Dec', false, e.message); }

  /* ---- mobile */
  try {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400);
    await openAs(S.SC);
    await nav('scp>dashboard').catch(() => {});
    await waitFor(() => evaluate(`document.querySelectorAll('#tpScp .sc-q').length === 11`), 'mobile queues', 20000);
    check('SC 2.10 mobile: dashboard fits the phone width', await fits(), String(await evaluate('document.documentElement.scrollWidth')));
    await shot('sc210-05-mobile-dashboard.png');
    await click('#tpScp .sc-q[data-queue="unassigned"]');
    await waitFor(() => scIn(/SC-/), 'mobile list');
    const first = await evaluate(`(document.querySelector('#tpScp [data-ticket]') || {}).dataset?.ticket || ''`);
    await click(`#tpScp [data-ticket="${first}"]`);
    await waitFor(async () => (await scEmb()) && (await visible('#scdWork')), 'mobile ticket', 20000);
    await sleep(300);
    check('SC 2.10 mobile: the ticket page fits the phone width', await fits(), String(await evaluate('document.documentElement.scrollWidth')));
    await shot('sc210-06-mobile-ticket.png');
  } catch (e) { check('SC 2.10 mobile', false, e.message); }
  problemsCheck('SC 2.10 mobile');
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
});
