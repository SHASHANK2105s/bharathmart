'use strict';

/**
 * Inside Sales deep links (24 Dec 2026, acceptance audit NEW-IS-04). An address such as /insidesales#enquiries,
 * #followups/completed or #dealer/messages opens that screen and tab - when already signed in, after signing in on the
 * login page (also when the session ended inside the open page), and after a refresh. The address follows the screen
 * the person is on. Older forms (#isp/reports, #/isp/reports, #isp>reports) work; an unknown address opens the
 * Dashboard. Other roles are not affected.
 * Isolated database and server; fictional records only.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-deep-links-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users, password } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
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
// Requests the page has sent and not yet finished (for the time-out report).
const inFlight = new Map(); let netFailures = []; let logErrors = []; const swLog = []; const T0 = Date.now();
async function pageState() {
  const probe = cdp('Runtime.evaluate', { expression: `JSON.stringify({ ready: document.readyState, href: location.href, loaded: typeof initialLoadComplete !== 'undefined' ? initialLoadComplete : 'undefined', boot: typeof bootInFlight !== 'undefined' ? bootInFlight : 'undefined', shell: (document.getElementById('appShell') || {}).className, login: (document.getElementById('loginScreen') || {}).className, user: typeof currentUser !== 'undefined' && currentUser ? currentUser.tier : null })`, returnByValue: true });
  const state = await Promise.race([probe.then((r) => r.result && r.result.value).catch((e) => `evaluate failed: ${e.message}`), new Promise((r) => setTimeout(() => r('page did not answer within 5 s'), 5000))]);
  const again = await Promise.race([cdp('Runtime.evaluate', { expression: `(async () => { const nav = performance.getEntriesByType('navigation')[0] || {}; const api = performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/')).map((e) => [e.name.replace(location.origin, ''), Math.round(e.startTime), Math.round(e.duration), e.responseStatus, e.transferSize]); let now = null; try { const r = await fetch('/api/auth/me', { credentials: 'include' }); now = r.status + ' ' + (await r.text()).slice(0, 120); } catch (err) { now = String(err); } return JSON.stringify({ navType: nav.type, navStart: Math.round(nav.startTime || 0), domDone: Math.round(nav.domContentLoadedEventEnd || 0), api: api.slice(0, 10), authMeNow: now, loginMsg: (document.getElementById('loginError') || {}).textContent || '' }); })()`, returnByValue: true, awaitPromise: true }).then((r) => r.result && r.result.value).catch((e) => e.message), new Promise((r) => setTimeout(() => r('no answer'), 6000))]);
  return `${state} | page timing: ${again} | in flight: ${JSON.stringify([...inFlight.values()].map((x) => `${x.url} (${Math.round((Date.now() - x.t) / 1000)} s)`).slice(0, 12))} | failed requests: ${JSON.stringify(netFailures.slice(-8))} | browser log: ${JSON.stringify(logErrors.slice(-6))} | service worker (s since start): ${JSON.stringify(swLog.slice(-8))} | now ${((Date.now() - T0) / 1000).toFixed(1)} s | problems: ${JSON.stringify(problems.slice(-5))}`;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Timed out waiting for ${label} - ${await pageState().catch((e) => e.message)}`);
}
const loaded = () => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true');
async function signedIn(userId, address) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = []; inFlight.clear(); netFailures = []; logErrors = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}${address}` });
  await waitFor(loaded, 'CRM loaded', 30000);
}
// What is on screen: the active view, the Inside Sales section, the open tab, the highlighted menu item and the address.
const where = () => evaluate(`(() => { const v = (document.querySelector('.view.active') || {}).id || '';
  const sec = window.tpPanel && window.tpPanel.isp && window.tpPanel.isp.active() ? window.tpPanel.isp.current() : null;
  const fc = document.querySelector('#tpIsp .fc-tab.on[data-tab]'); const dl = document.querySelector('#view-dealeradmin .prod-tab.on[data-tab]');
  const menu = (document.querySelector('#shdNav [data-shd-view].active') || {}).dataset; const enq = document.getElementById('modalEnquiry');
  return { view: v, sec, fcTab: fc ? fc.dataset.tab : null, dealerTab: dl ? dl.dataset.tab : null, menu: menu ? menu.shdView : null, path: location.pathname, hash: location.hash, newOpen: !!(enq && enq.classList.contains('active')) }; })()`);
const settle = async (pred, label, ms = 12000) => { let w = null; try { await waitFor(async () => { w = await where(); return pred(w); }, label, ms); } catch (_) { /* reported by the check */ } return w || where(); };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const hash = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(users.admin).password_hash;
  const IS = Number(db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('Link Inside Sales', 'link-is@technopac.test', ?, 'staff', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(hash, now).lastInsertRowid);
  tb.checkInToday(db, [IS]);
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, source, product, status, owner_id, created_at, assigned_at, sla_hours, sla_deadline)
    VALUES ('ENQ-DL1', 'Link Buyer', 'Link Foods (sample)', '9811100001', 'Karnataka', 'Bengaluru', 'Website', 'VFFS machine', 'assigned', ?, ?, ?, 4, ?)`).run(users.seKA, now - 6 * 3600000, now - 6 * 3600000, now - 2 * 3600000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.requestWillBeSent') inFlight.set(m.params.requestId, { url: m.params.request.url.replace(server.baseUrl, ''), t: Date.now() });
    else if (m.method === 'Network.loadingFinished') inFlight.delete(m.params.requestId);
    else if (m.method === 'ServiceWorker.workerVersionUpdated') m.params.versions.forEach((v) => swLog.push(`${((Date.now() - T0) / 1000).toFixed(1)} v${v.versionId} ${v.runningStatus}/${v.status}`));
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logErrors.push(`${m.params.entry.source}: ${m.params.entry.text} ${(m.params.entry.url || '').replace(server.baseUrl, '')}`.slice(0, 200));
    else if (m.method === 'Network.loadingFailed') { const x = inFlight.get(m.params.requestId); inFlight.delete(m.params.requestId); netFailures.push(`${m.params.canceled ? 'CANCELED ' : ''}${x ? x.url : m.params.requestId}: ${m.params.errorText}${m.params.blockedReason ? ` (${m.params.blockedReason})` : ''}`); }
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) netFailures.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
    // A browser pop-up (alert, confirm, "leave this page?") would block the page: it is recorded as a problem and closed.
    else if (m.method === 'Page.javascriptDialogOpening') { problems.push(`dialog: ${m.params.type} ${String(m.params.message || '').slice(0, 160)}`); console.log(`DIALOG: ${m.params.type} ${String(m.params.message || '').slice(0, 200)} @ ${m.params.url}`); ws.send(JSON.stringify({ id: ++nextId, method: 'Page.handleJavaScriptDialog', params: { accept: m.params.type === 'beforeunload' } })); }
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Log.enable'); await cdp('ServiceWorker.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- control: no address opens the Dashboard and the address then names it
  await signedIn(IS, '/insidesales');
  let w = await settle((x) => x.view === 'view-ispanel' && x.sec === 'dashboard' && x.hash === '#dashboard', 'dashboard address');
  check('control: /insidesales opens the Dashboard and the address becomes #dashboard', w.view === 'view-ispanel' && w.sec === 'dashboard' && w.hash === '#dashboard', JSON.stringify(w));

  // ---- signed in: each screen by address
  const CASES = [
    ['#enquiries', (x) => x.view === 'view-enquiries' && x.menu === 'isp>enquiries', 'Enquiries (Enquiry Desk)', '#enquiries'],
    ['#reports', (x) => x.view === 'view-ispanel' && x.sec === 'reports', 'Reports & Analytics', '#reports'],
    ['#notifications', (x) => x.view === 'view-ispanel' && x.sec === 'notifications', 'Notifications', '#notifications'],
    ['#followups/completed', (x) => x.sec === 'followups' && x.fcTab === 'completed', 'Follow-ups & SLA on the "Completed contacts" tab', '#followups/completed'],
    ['#dealer/messages', (x) => x.view === 'view-dealeradmin' && x.dealerTab === 'messages', 'Dealer Desk on the Messages tab', '#dealer/messages'],
    ['#attendance', (x) => x.view === 'view-attendance' && x.menu === 'attendance', 'My Attendance', '#attendance'],
    ['#new', (x) => x.newOpen, 'New Enquiry form', null],
  ];
  for (const [addr, ok, label, keep] of CASES) {
    await signedIn(IS, `/insidesales${addr}`);
    w = await settle((x) => ok(x) && (!keep || x.hash === keep), label);
    check(`signed in: /insidesales${addr} opens ${label}${keep ? ` and keeps ${keep}` : ''}`, ok(w) && (!keep || w.hash === keep), JSON.stringify(w));
  }
  // ---- older forms and the root address
  for (const addr of ['/#isp/reports', '/#/isp/reports', '/insidesales#isp>reports']) {
    await signedIn(IS, addr);
    w = await settle((x) => x.sec === 'reports' && x.hash === '#reports', `older form ${addr}`);
    check(`older address ${addr} opens Reports & Analytics on /insidesales#reports`, w.sec === 'reports' && w.path === '/insidesales' && w.hash === '#reports', JSON.stringify(w));
  }
  await signedIn(IS, '/insidesales#no-such-screen');
  w = await settle((x) => x.sec === 'dashboard' && x.hash === '#dashboard', 'unknown address');
  check('an unknown address opens the Dashboard and the address is corrected to #dashboard', w.sec === 'dashboard' && w.hash === '#dashboard', JSON.stringify(w));

  // ---- the address follows the screen; refresh reopens it (with its tab); Back still works
  await signedIn(IS, '/insidesales');
  await settle((x) => x.hash === '#dashboard', 'dashboard');
  await evaluate(`document.querySelector('#shdNav [data-shd-view="isp>reports"]').click(); true`);
  w = await settle((x) => x.sec === 'reports' && x.hash === '#reports', 'address after menu');
  check('choosing Reports & Analytics in the menu changes the address to #reports', w.sec === 'reports' && w.hash === '#reports', JSON.stringify(w));
  await evaluate(`document.querySelector('#shdNav [data-shd-view="isp>followups"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#tpIsp .fc-tab[data-tab="upcoming"]')`), 'follow-up tabs', 15000);
  await evaluate(`document.querySelector('#tpIsp .fc-tab[data-tab="upcoming"]').click(); true`);
  w = await settle((x) => x.fcTab === 'upcoming' && x.hash === '#followups/upcoming', 'address after tab');
  check('changing the Follow-ups tab changes the address to #followups/upcoming', w.hash === '#followups/upcoming', JSON.stringify(w));
  await cdp('Page.reload'); await waitFor(loaded, 'reloaded', 30000);
  w = await settle((x) => x.sec === 'followups' && x.fcTab === 'upcoming' && x.hash === '#followups/upcoming', 'refresh keeps tab');
  check('refresh reopens Follow-ups & SLA on the Upcoming tab', w.sec === 'followups' && w.fcTab === 'upcoming' && w.hash === '#followups/upcoming', JSON.stringify(w));
  await evaluate(`document.querySelector('#shdNav [data-shd-view="isp>reports"]').click(); true`);
  await settle((x) => x.hash === '#reports', 'reports');
  await evaluate('history.back(); true');
  w = await settle((x) => x.sec === 'followups', 'back');
  check('browser Back returns to Follow-ups & SLA (history unchanged by the address)', w.sec === 'followups', JSON.stringify(w));
  // A link with an address inside the page (or one typed in the address bar) opens its screen.
  await evaluate(`location.hash = '#notifications'; true`);
  w = await settle((x) => x.sec === 'notifications' && x.hash === '#notifications', 'hashchange');
  check('changing the address while signed in opens that screen (#notifications)', w.sec === 'notifications' && w.hash === '#notifications', JSON.stringify(w));

  // ---- after signing in on the login page: a link opened while signed out (a fresh page)
  const signInOnPage = async () => {
    // The sign-in form is in the page itself, so it shows before app.js has loaded and attached Sign in: wait until the
    // app has loaded and has finished checking the session (GET /api/auth/me answered), as a person would see the
    // form after the page has loaded.
    await waitFor(() => evaluate(`typeof bootInFlight !== 'undefined' && !!document.getElementById('li_email') && !document.getElementById('loginScreen').classList.contains('hidden') && getComputedStyle(document.getElementById('loginScreen')).display !== 'none' && performance.getEntriesByType('resource').some((e) => /\\/api\\/auth\\/me$/.test(e.name) && e.responseEnd > 0)`), 'login page ready', 20000);
    await evaluate(`(() => { document.getElementById('li_email').value = 'link-is@technopac.test'; document.getElementById('li_password').value = ${JSON.stringify(password)}; document.getElementById('loginBtn').click(); return true; })()`);
    await waitFor(() => evaluate(`!document.getElementById('appShell').classList.contains('hidden') && typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true`), 'CRM loaded after sign-in', 30000);
  };
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: `${server.baseUrl}/insidesales#followups/completed` });
  await signInOnPage();
  w = await settle((x) => x.fcTab === 'completed' && x.hash === '#followups/completed', 'after sign-in');
  check('a link opened while signed out (/insidesales#followups/completed) opens the Completed contacts tab after signing in', w.sec === 'followups' && w.fcTab === 'completed' && w.hash === '#followups/completed', JSON.stringify(w));
  // ---- the session ends inside an open page (on Notifications), the address names another screen, the person signs in again
  await evaluate(`document.querySelector('#shdNav [data-shd-view="isp>notifications"]').click(); true`);
  await settle((x) => x.sec === 'notifications' && x.hash === '#notifications', 'notifications before sign-out');
  await cdp('Network.clearBrowserCookies'); // the session ends: the next request is refused and the sign-in screen shows
  await evaluate(`(async () => { try { await api('/notifications?limit=5'); } catch (_) { /* refused */ } return true; })()`);
  await waitFor(() => evaluate(`!document.getElementById('loginScreen').classList.contains('hidden')`), 'sign-in screen after the session ended', 20000);
  await evaluate(`location.hash = '#dealer/messages'; true`); // a link followed while the sign-in screen shows (same page)
  await new Promise((r) => setTimeout(r, 500));
  const kept = await evaluate('location.hash');
  await signInOnPage();
  w = await settle((x) => x.dealerTab === 'messages' && x.hash === '#dealer/messages', 'after signing in again');
  check('session ended inside the page: after signing in again the screen in the address opens (#dealer/messages)', kept === '#dealer/messages' && w.view === 'view-dealeradmin' && w.dealerTab === 'messages' && w.hash === '#dealer/messages', JSON.stringify({ kept, ...w }));

  // ---- 390 px: the phone bar works with an address too
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await signedIn(IS, '/insidesales#reports');
  w = await settle((x) => x.sec === 'reports' && x.hash === '#reports', '390 reports');
  check('390 px: /insidesales#reports opens Reports & Analytics (a "More" item)', w.sec === 'reports' && w.hash === '#reports', JSON.stringify(w));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  check('no console errors on the Inside Sales screens', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- other roles are not affected: their address is not rewritten and their start screen is unchanged
  await signedIn(users.admin, '/superadmin#enquiries');
  await new Promise((r) => setTimeout(r, 2500));
  w = await where();
  check('Super Admin: an Inside Sales style address is ignored (start screen unchanged, address left as it was)', w.hash === '#enquiries' && w.view !== 'view-enquiries', JSON.stringify(w));
  await signedIn(users.shKA, '/statehead#reports');
  await new Promise((r) => setTimeout(r, 2500));
  w = await where();
  check('State Head: address left as it was (Inside Sales links only)', w.hash === '#reports', JSON.stringify(w));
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
  setTimeout(() => process.exit(process.exitCode), 2000).unref();
});
