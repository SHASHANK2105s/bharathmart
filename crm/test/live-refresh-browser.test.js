'use strict';

/**
 * 22 Dec 2026 (performance): the browser updates only the screen on show. After the first load only that screen is drawn;
 * the 30-second update reloads only its lists and the bell count; a hidden tab asks nothing; refreshes asked together
 * never overlap; a screen opened with old data is reloaded at once. Isolated database and server, headless Chrome.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'live-refresh-browser', isolate: true });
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
  const SE = users.rajesh;
  tb.checkInToday(db, [SE]);
  const now = Date.now();
  for (let i = 0; i < 6; i += 1) db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','assigned',?,?)`).run(`ENQ-LIVE-${i}`, `Live ${i}`, `Live Foods ${i}`, `98765004${String(10 + i)}`, SE, now - i * 1000);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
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
  };
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable');
  await openAs(SE);
  const spy = `(() => { window.__req = []; if (!window.__spy) { const f = window.fetch; window.fetch = function (u) { window.__req.push(String(u && u.url || u)); return f.apply(this, arguments); }; window.__spy = 1; } return true; })()`;
  const reqs = async () => evaluate('window.__req.slice()');
  const show = (key) => evaluate(`(() => { document.querySelectorAll('.view.active').forEach((x) => x.classList.remove('active')); document.getElementById('view-${key}').classList.add('active'); return activeViewKey(); })()`);
  const path0 = (u) => u.replace(/^https?:\/\/[^/]+/, '').split('?')[0];

  // 1. Only the screen on show is drawn after the full load.
  const drawn = await evaluate('Object.entries(viewDrawnAt).filter(([, t]) => t > 0).map(([k]) => k)');
  const active = await evaluate('activeViewKey()');
  check('after loading, only the screen on show is drawn (the others wait until they are opened)', drawn.length <= 1 && (!drawn.length || drawn[0] === active), `active ${active}, drawn ${JSON.stringify(drawn)}`);

  // 2. The 30-second update reloads only the lists of the screen on show, plus the bell count.
  await show('enquiries'); await new Promise((r) => setTimeout(r, 1500));
  await evaluate(spy); await evaluate('liveTick()');
  let r = (await reqs()).map(path0);
  check('the 30-second update of Enquiries reloads its own lists (enquiries, follow-ups) and the bell count', r.includes('/api/leads') && r.includes('/api/tasks') && r.includes('/api/notifications/unread-count'), JSON.stringify(r));
  check('it does not reload lists of screens not on show, nor the full notice list', !r.some((x) => ['/api/orders', '/api/amc', '/api/amc/visits', '/api/reports/alerts', '/api/notifications'].includes(x)), JSON.stringify(r));

  // 3. A hidden tab asks nothing.
  await evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })`);
  await evaluate(spy); await evaluate('liveTick()'); await new Promise((r2) => setTimeout(r2, 500));
  r = (await reqs()).filter((u) => !/telephony/.test(u));
  check('a hidden tab skips the update (no request)', r.length === 0, JSON.stringify(r));
  await evaluate(`delete document.hidden; document.hidden`);

  // 4. Several refreshes in a row (several saves) never overlap: one runs, one more follows.
  await evaluate(spy); await evaluate('Promise.all([window.refresh(), window.refresh(), window.refresh()]).then(() => true)');
  const leadsAsked = (await reqs()).map(path0).filter((x) => x === '/api/leads').length;
  check('three refreshes asked at once load the enquiry list at most twice (no overlapping duplicates)', leadsAsked >= 1 && leadsAsked <= 2, `${leadsAsked} enquiry list requests`);

  // 5. A screen opened with old data is brought up to date at once.
  await evaluate('listLoadedAt.quotations = 0; true'); await evaluate(spy);
  await show('quotations');
  const got = await waitFor(async () => (await reqs()).map(path0).includes('/api/quotations'), 'quotations reloaded on opening', 10000).catch(() => false);
  check('opening a screen whose list is older than 30 seconds reloads that list at once', !!got, JSON.stringify((await reqs()).map(path0)));
  await waitFor(async () => evaluate('viewDrawnAt.quotations > 0'), 'quotations drawn', 10000).catch(() => {});
  check('that screen is then drawn with the fresh data', await evaluate('viewDrawnAt.quotations > 0'));
  check('no console errors', [...new Set(problems)].filter((p) => !/telephony/.test(p)).length === 0, JSON.stringify([...new Set(problems)].slice(0, 4)));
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
