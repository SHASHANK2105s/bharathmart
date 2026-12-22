'use strict';

/**
 * Customer calls are placed only by Sales Engineer, Service Engineer, Support / Service Coordinator and AMC Coordinator
 * (services/calling-policy.js; product owner 24 Oct 2026, Inside Sales removed by the Inside Sales boundary 10 Dec 2026).
 * API: those four pass the role check; every other role, Inside Sales included, is refused by POST
 * /api/telephony/click-to-call (403 CALLING_NOT_PERMITTED); my-permissions publishes panels.calling. Screens (headless
 * Chrome): a Sales Engineer has the softphone and clickable numbers; an Inside Sales executive does not;
 * a Branch Head and a Super Admin see numbers as text, no softphone, no call buttons, and no call pop-ups; their call
 * history / reports stay available. Isolated database and server.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'calling-roles-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { DEFAULT_PERMISSION_MATRIX } = require('../services/rbac-discount-engine');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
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
  problems = [];
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await new Promise((r) => setTimeout(r, 800));
}
const ui = () => evaluate(`(() => {
  const vis = (el) => !!el && getComputedStyle(el).display !== 'none' && el.offsetParent !== null;
  const btns = [...document.querySelectorAll('button[onclick*="triggerClickToDial"]')].filter(vis).length;
  const links = [...document.querySelectorAll('a.tel-link[onclick*="triggerClickToDial"]')].filter(vis).length;
  return { softphone: vis(document.getElementById('headerDialerBtn')), callButtons: btns, callLinks: links,
    noCallingClass: document.body.classList.contains('no-calling'), panel: window._myPanels && window._myPanels.calling };
})()`);

async function run() {
  const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-CALL-1','Call Buyer','Call Foods','9876500301','call@foods.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','assigned',?,?)`).run(SE, Date.now());
  // 10 Dec 2026 (Inside Sales boundary, services/calling-policy.js): Inside Sales no longer places customer calls; it
  // reads call history only. It is now checked with the refused roles (403 CALLING_NOT_PERMITTED), no softphone.
  const CALLERS = ['sales_engineer', 'service_engineer', 'support', 'amc_coordinator'];
  const extra = {};
  for (const tier of [...new Set([...Object.keys(DEFAULT_PERMISSION_MATRIX), ...CALLERS])]) {
    if (['super_admin', 'sales_engineer', 'branch_head'].includes(tier)) continue; // inside_sales is in the permission matrix, so it is still created
    extra[tier] = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
      VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(`Call ${tier}`, `call.${tier}@technopac.test`, tier, Date.now()).lastInsertRowid;
  }
  // A dealer login always belongs to an active dealership (middleware/auth.js), so the calling rule itself is tested.
  db.prepare("INSERT OR IGNORE INTO dealers (id, name, type, status, state, created_at) VALUES ('DLR-CALL-1', 'Calling Test Dealer', 'dealer', 'active', 'Karnataka', ?)").run(Date.now());
  for (const t of ['dealer', 'dealer_partner']) if (extra[t]) db.prepare("UPDATE users SET dealer_id = 'DLR-CALL-1' WHERE id = ?").run(extra[t]);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API
  const seCall = await api('POST', '/telephony/click-to-call', { lead_id: 'ENQ-CALL-1', recipient_number: '9876500301' }, SE);
  check('API: a Sales Engineer may place a call (passes the role check)', seCall.status !== 403 || (seCall.body && seCall.body.code !== 'CALLING_NOT_PERMITTED'), `${seCall.status} ${seCall.body && (seCall.body.code || '')}`);
  const allowedBlocked = []; const leaked = []; let others = 0;
  for (const [tier, id] of [['super_admin', SA], ['branch_head', BH], ...Object.entries(extra)]) {
    const r = await api('POST', '/telephony/click-to-call', { recipient_number: '9876500301' }, id);
    // Dealer logins are stopped even earlier by the dealer firewall (403 DEALER_SCOPE, spec 2.18).
    const blocked = r.status === 403 && r.body && (r.body.code === 'CALLING_NOT_PERMITTED' || (['dealer', 'dealer_partner'].includes(tier) && r.body.code === 'DEALER_SCOPE'));
    if (CALLERS.includes(tier)) { if (blocked) allowedBlocked.push(tier); } else { others++; if (!blocked) leaked.push(`${tier}:${r.status}`); }
  }
  check('API: Service Engineer, Support / Service Coordinator and AMC Coordinator pass the calling role check', allowedBlocked.length === 0 && CALLERS.filter((t) => t !== 'sales_engineer').every((t) => extra[t]), allowedBlocked.join(' ') || 'all allowed');
  check(`API: every other role (${others}) is refused with 403 CALLING_NOT_PERMITTED`, leaked.length === 0 && others >= 15, leaked.join(' ') || 'all refused');
  const perms = {};
  for (const t of CALLERS.filter((x) => x !== 'sales_engineer')) perms[t] = (await api('GET', '/settings/my-permissions', null, extra[t])).body.panels.calling;
  check('API: my-permissions publishes calling = true for each of the three other calling roles', Object.values(perms).length === 3 && Object.values(perms).every((v) => v === true), JSON.stringify(perms));
  const pIs = await api('GET', '/settings/my-permissions', null, extra.inside_sales);
  const isRefused = await api('POST', '/telephony/click-to-call', { lead_id: 'ENQ-CALL-1', recipient_number: '9876500301' }, extra.inside_sales);
  check('API: Inside Sales gets calling = false and its call is refused (403 CALLING_NOT_PERMITTED)', pIs.body.panels.calling === false && isRefused.status === 403 && isRefused.body.code === 'CALLING_NOT_PERMITTED', `${pIs.body.panels.calling} ${isRefused.status} ${isRefused.body && isRefused.body.code}`);
  const pSe = await api('GET', '/settings/my-permissions', null, SE);
  const pBh = await api('GET', '/settings/my-permissions', null, BH);
  check('API: my-permissions publishes calling = true for the Sales Engineer and false for the Branch Head', pSe.body.panels.calling === true && pBh.body.panels.calling === false, `${pSe.body.panels.calling} ${pBh.body.panels.calling}`);
  const hist = await api('GET', '/telephony/calls/recent', null, BH);
  check('API: managers keep read access to call history (oversight)', hist.status === 200, `${hist.status}`);

  // ---------------- screens
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  await openAs(SE);
  await evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="enquiries"]')).click(); true`);
  // Wait for the enquiry list to render (a fixed pause was too short under load), then assert as before.
  await waitFor(async () => { const u = await ui(); return (u.callLinks + u.callButtons) > 0; }, 'enquiry list with call links', 15000).catch(() => {});
  const seUi = await ui();
  check('screen: the Sales Engineer has the softphone and clickable phone numbers', seUi.softphone && seUi.noCallingClass === false && (seUi.callLinks + seUi.callButtons) > 0, JSON.stringify(seUi));
  // Guards against truncated writes of index.html (23 Oct): the rendered page must contain the real dialer widget.
  const dom = await evaluate(`(() => { const w = document.getElementById('crmDialerWidget'); return { widget: !!w && w.tagName === 'DIV' && w.classList.contains('crm-dialer-widget'),
    callBtn: !!document.querySelector('#crmDialerWidget #cd_start_call_btn'), pipeline: !!document.querySelector('#crmDialerWidget #cd_pipe_customer') }; })()`);
  check('screen: the rendered page contains the intact dialer widget with its Call button and call stages', dom.widget && dom.callBtn && dom.pipeline, JSON.stringify(dom));

  await openAs(extra.inside_sales);
  await evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="enquiries"]'))?.click(); true`);
  await new Promise((r) => setTimeout(r, 1000));
  const isUi = await ui();
  check('screen: an Inside Sales executive has no softphone and no call buttons (call history stays readable)', !isUi.softphone && isUi.noCallingClass && isUi.callButtons === 0 && isUi.callLinks === 0 && isUi.panel === false, JSON.stringify(isUi));

  for (const [label, id] of [['Branch Head', BH], ['Super Admin', SA]]) {
    await openAs(id);
    await evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="enquiries"]'))?.click(); true`);
    await new Promise((r) => setTimeout(r, 1000));
    const u = await ui();
    check(`screen: the ${label} has no softphone, no call buttons and numbers shown as text`, !u.softphone && u.noCallingClass && u.callButtons === 0 && u.callLinks === 0 && u.panel === false, JSON.stringify(u));
    const toastMsg = await evaluate(`(async () => { await triggerClickToDial('ENQ-CALL-1'); await new Promise((r) => setTimeout(r, 200)); const t = [...document.querySelectorAll('#toastWrap .toast')].pop(); return t ? t.textContent : ''; })()`);
    const widgetOpen = await evaluate(`(() => { const w = document.getElementById('crmDialerWidget'); return !!w && !w.classList.contains('hidden') && getComputedStyle(w).display !== 'none'; })()`);
    check(`screen: a call attempted by the ${label} explains who places calls and opens no dialler`, /Sales Engineers, Service Engineers/.test(toastMsg) && !/Inside Sales/.test(toastMsg) && !widgetOpen, toastMsg);
    const telPolls = problems.filter((p) => /telephony\/active-call/.test(p));
    check(`screen: no refused requests or console errors for the ${label}`, [...new Set(problems)].length === 0 && telPolls.length === 0, JSON.stringify([...new Set(problems)]));
  }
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
