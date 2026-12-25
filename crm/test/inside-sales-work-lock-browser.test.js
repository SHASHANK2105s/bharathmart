'use strict';

/**
 * Inside Sales work lock (11 Dec 2026, owner): an Inside Sales employee works only while Active.
 * API: before starting work, on a break, In Meeting, Inactive or after checking out, any change is refused (423);
 * reading, their own status and attendance stay open; a Sales Engineer is unaffected.
 * Screen: the lock covers the page until "set me Active"; the status pill is shown; choosing a break brings the lock back.
 * Isolated database and server only.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-work-lock-browser', isolate: true });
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }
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
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const IS = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('Lock Inside Sales', 'lock-is@technopac.test', 'x', 'staff', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const enquiry = (n) => ({ name: `Lock Buyer ${n}`, phone: `98333000${String(n).padStart(2, '0')}`, source: 'Walk-in', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
  const state = async () => (await json('GET', '/api/attendance/work-state', null, IS)).body;

  // ---------------- API
  check('before starting work the work state is "not_started"', (await state()).state === 'not_started');
  const r1 = await json('POST', '/api/leads', enquiry(1), IS);
  check('before starting work, recording an enquiry is refused (423)', r1.status === 423 && r1.body?.code === 'INSIDE_SALES_NOT_ACTIVE' && /not started work/.test(r1.body.error), `${r1.status} ${r1.body?.error}`);
  check('reading still works while locked (the screen must load)', (await json('GET', '/api/leads', null, IS)).status === 200);
  check('nothing was saved by the refused request', db.prepare("SELECT COUNT(*) n FROM leads WHERE name = 'Lock Buyer 1'").get().n === 0);
  // 23 Dec 2026 (DEF-IS-08): the status switch no longer starts the day; the real check-in does.
  const early = await json('POST', '/api/attendance/status', { status: 'Active' }, IS);
  check('setting Active before checking in is refused and creates no attendance row (DEF-IS-08)', early.status === 409 && early.body?.code === 'CHECK_IN_REQUIRED' && (await state()).working === false
    && db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id = ?').get(IS).n === 0, `${early.status} ${JSON.stringify(early.body)}`);
  const go = await json('POST', '/api/attendance/check-in', { lat: 12.97, lng: 77.59 }, IS);
  check('checking in is allowed while locked and starts the day', go.status === 201 || go.status === 200, `${go.status} ${JSON.stringify(go.body).slice(0, 160)}`);
  check('after check-in the work state is Active', (await state()).working === true);
  const r2 = await json('POST', '/api/leads', enquiry(2), IS);
  check('while Active, recording an enquiry works', r2.status === 201, `${r2.status} ${JSON.stringify(r2.body || {}).slice(0, 120)}`);
  await json('POST', '/api/attendance/status', { status: 'Tea Break' }, IS);
  const wsBreak = await state();
  const r3 = await json('POST', '/api/leads', enquiry(3), IS);
  check('on a Tea Break, changes are refused with the break reason', wsBreak.state === 'on_break' && wsBreak.break_type === 'Tea Break' && r3.status === 423 && /break/.test(r3.body?.error || ''), `${wsBreak.state} ${r3.status}`);
  await json('POST', '/api/attendance/status', { status: 'In Meeting' }, IS);
  const r4 = await json('POST', '/api/leads', enquiry(4), IS);
  check('In Meeting, changes are refused', (await state()).state === 'in_meeting' && r4.status === 423 && /Meeting/.test(r4.body?.error || ''), `${r4.status}`);
  await json('POST', '/api/attendance/status', { status: 'Inactive' }, IS);
  check('Inactive, changes are refused', (await state()).state === 'inactive' && (await json('POST', '/api/leads', enquiry(5), IS)).status === 423);
  check('notifications stay usable while locked', (await json('POST', '/api/notifications/mark-all-read', {}, IS)).status !== 423);
  await json('POST', '/api/attendance/status', { status: 'Active' }, IS);
  check('back to Active, changes work again', (await json('POST', '/api/leads', enquiry(6), IS)).status === 201);
  await json('POST', '/api/attendance/check-out', { lat: 12.97, lng: 77.59 }, IS);
  const after = await json('POST', '/api/attendance/status', { status: 'Active' }, IS);
  const rowOut = db.prepare('SELECT status, check_out_at FROM attendance WHERE user_id = ?').get(IS);
  check('after check-out, setting Active is refused and the day stays checked out (DEF-IS-08)', after.status === 409 && after.body?.code === 'CHECKED_OUT' && rowOut.status === 'checked_out' && !!rowOut.check_out_at
    && (await json('POST', '/api/leads', enquiry(8), IS)).status === 423, `${after.status} ${JSON.stringify(rowOut)}`);
  const again = await json('POST', '/api/attendance/check-in', { lat: 12.97, lng: 77.59 }, IS);
  check('checking in again resumes the checked-out day (the legitimate route)', again.status === 200 && again.body?.resumed === true && (await state()).working === true, `${again.status} ${JSON.stringify(again.body).slice(0, 160)}`);
  const se = await json('POST', '/api/leads', { ...enquiry(7), source: 'Walk-in' }, users.seKA);
  check('a Sales Engineer is not affected by the Inside Sales lock', se.status !== 423, String(se.status));

  // ---------------- screen (start the day locked again: remove today's attendance)
  db.prepare('DELETE FROM attendance WHERE user_id = ?').run(IS);
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  try { await cdp('Browser.grantPermissions', { permissions: ['geolocation'], origin: server.baseUrl }); } catch (_) {}
  await cdp('Emulation.setGeolocationOverride', { latitude: 12.97, longitude: 77.59, accuracy: 20 });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await openAs(IS);
  await waitFor(() => evaluate(`!!document.getElementById('isWorkLock')`), 'work lock', 15000);
  const lock = await evaluate(`(() => { const r = document.getElementById('isWorkLock').getBoundingClientRect(); const hit = document.elementFromPoint(innerWidth / 2, 120); return { full: r.width >= document.documentElement.clientWidth - 1 && r.height >= document.documentElement.clientHeight - 1, covers: !!(hit && hit.closest('#isWorkLock')), text: document.getElementById('isWorkLock').textContent }; })()`);
  check('screen: before starting work the lock covers the whole page and blocks clicks behind it', lock.full && lock.covers && /Start your work day/.test(lock.text) && /Check in and start work/.test(lock.text), JSON.stringify({ full: lock.full, covers: lock.covers }));
  check('screen: the status pill is shown for Inside Sales and does not mention calls', await evaluate(`getComputedStyle(document.getElementById('sldsPresencePillWrap')).display !== 'none' && !/Taking calls/.test(document.getElementById('sldsPresenceMenu').textContent)`));
  await evaluate(`document.getElementById('isLockGo').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('isWorkLock')`), 'lock removed after Active', 15000);
  check('screen: "Check in and start work" checks in, starts the day and removes the lock', (await state()).working === true
    && db.prepare("SELECT check_in_lat FROM attendance WHERE user_id = ? AND status = 'checked_in'").get(IS)?.check_in_lat != null);
  await evaluate(`window.changePresenceStatus('Lunch Break'); true`);
  await waitFor(() => evaluate(`!!document.getElementById('isWorkLock') && /on a break/.test(document.getElementById('isWorkLock').textContent)`), 'lock on break', 15000);
  check('screen: choosing Lunch Break from the pill brings the lock back with the break name', await evaluate(`/Lunch/.test(document.getElementById('isWorkLock').textContent)`));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((r) => setTimeout(r, 400));
  const m = await evaluate(`(() => { const c = document.querySelector('#isWorkLock .isl-card').getBoundingClientRect(); return { left: Math.round(c.left), right: Math.round(c.right), vw: innerWidth }; })()`);
  check('screen (390 px): the lock card fits the phone', m.left >= 0 && m.right <= m.vw, JSON.stringify(m));
  await evaluate(`document.getElementById('isLockGo').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('isWorkLock')`), 'lock removed after break', 15000);
  check('screen: ending the break from the lock returns to work', (await state()).working === true);
  check('screen: no console errors', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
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
