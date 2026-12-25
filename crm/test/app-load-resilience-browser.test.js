'use strict';
/**
 * App start-up reliability (24 Dec 2026, Inside Sales acceptance audit NEW-IS-01 / NEW-IS-02). Isolated DB + server,
 * fictional records, headless Chrome.
 *
 *  NEW-IS-01: a menu item clicked after the lists arrived but while the first drawing was still running was never drawn
 *             (the screen watcher was attached only after the first refresh), so the screen stayed empty until the first
 *             30-second update. Reproduced deterministically by holding the notifications request of the first drawing
 *             for 4 seconds and opening Orders in that window: the order row must appear as soon as the drawing ends.
 *  NEW-IS-02: one start-up list request that failed (here /api/tasks is blocked) left the whole page unloaded with no
 *             message. The page must finish loading, say that something could not be loaded, and load the list again
 *             once the request works.
 *  NEW-TEST-05: every panel waited for two internet servers before it started (a blocking Chart.js script from
 *             cdnjs.cloudflare.com after the Google Fonts stylesheet), so a slow internet connection left the page blank
 *             ("Timed out waiting for CRM loaded" in the Sales Engineer suites). With both held for 35 seconds the page
 *             must still finish loading within 20 seconds, with Chart.js available.
 */
const fs = require('node:fs'); const path = require('node:path'); const { spawn } = require('child_process');
const tb = require('./_bootstrap');
const ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'load-resilience-secret-24dec' };
tb.setup({ name: 'app-load-resilience-browser', isolate: true, env: ENV });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let ws; let chrome; let server; let nextId = 0; const pending = new Map(); const results = [];
let hold = null; // { pattern: RegExp, ms } - requests paused by the Fetch domain are released after ms
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '2h' }); };
function cdp(method, params = {}) { const id = ++nextId; return new Promise((resolve, reject) => { const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 60000); pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }); ws.send(JSON.stringify({ id, method, params })); }); }
async function ev(expression) { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout) { const until = Date.now() + timeout; while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* navigating */ } await sleep(50); } return null; }
async function open(uid, blocked = []) {
  await cdp('Network.setBlockedURLs', { urls: blocked });
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
}
const loaded = () => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.rajesh; const SA = users.admin;
  const IS = Number(db.prepare("INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at,availability_status) VALUES ('Load Test IS','load.is@technopac.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?,'Active')").run(Date.now()).lastInsertRowid);
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-LR1','LR Buyer','LR Foods (sample)','9876500301','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','won',?,?)").run(SE, Date.now());
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-LR1','ENQ-LR1','Pouch Packer','1000000','Order Received',?)").run(Date.now());
  tb.checkInToday(db, [SE, IS]);
  server = await tb.startTestServer({ env: ENV });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-load')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs && tabs.find((t) => t.type === 'page'); }, 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Fetch.requestPaused') {
      const go = () => ws.send(JSON.stringify({ id: ++nextId, method: 'Fetch.continueRequest', params: { requestId: m.params.requestId } }));
      if (hold && hold.pattern.test(m.params.request.url)) { const h = hold; h.pausedAt = Date.now(); setTimeout(() => { h.releasedAt = Date.now(); go(); }, h.ms); } else go();
    }
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // ---- NEW-IS-01: Orders opened while the first drawing is still running
  hold = { pattern: /\/api\/notifications\?limit=200/, ms: 4000 };
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/api/notifications*', requestStage: 'Request' }] });
  await open(SE);
  const ready = await waitFor(loaded, 30000);
  await ev(`(document.querySelector('.nav-item[data-view="orders"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="orders"]')).click(); true`);
  const openedDuring = await waitFor(() => !!hold.pausedAt && !hold.releasedAt, 3000) !== null || (!!hold.pausedAt && !hold.releasedAt);
  await waitFor(() => !!hold.releasedAt, 10000);
  const drawn = await waitFor(() => ev(`document.querySelectorAll('#ordersBody tr').length >= 1 && !!document.querySelector('[onclick^="openCommercialExceptionRequest"]')`), 3000);
  check('NEW-IS-01: Orders opened while the first drawing runs is drawn as soon as that drawing ends (not after the 30-second update)',
    !!ready && !!drawn, JSON.stringify({ ready: !!ready, openedDuring, heldMs: hold.releasedAt && hold.pausedAt ? hold.releasedAt - hold.pausedAt : null, rows: await ev(`document.querySelectorAll('#ordersBody tr').length`) }));
  await cdp('Fetch.disable'); hold = null;

  // ---- NEW-TEST-05: the internet is slow (fonts.googleapis.com and cdnjs.cloudflare.com held for 35 s)
  hold = { pattern: /fonts\.googleapis\.com|cdnjs\.cloudflare\.com/, ms: 35000 };
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*fonts.googleapis.com*', requestStage: 'Request' }, { urlPattern: '*cdnjs.cloudflare.com*', requestStage: 'Request' }] });
  for (const [who, uid] of [['Inside Sales', IS], ['Sales Engineer', SE]]) {
    const t0 = Date.now();
    await open(uid);
    const up = await waitFor(loaded, 20000);
    const chart = up ? await ev(`typeof Chart === 'function' && typeof Chart.register === 'function'`) : false;
    check(`NEW-TEST-05 ${who}: with the internet servers held for 35 s the page still finishes loading (within 20 s) and Chart.js is available`,
      !!up && chart === true, JSON.stringify({ loaded: !!up, ms: Date.now() - t0, chart, state: await ev(`document.readyState + ' body=' + (document.body ? 'yes' : 'null')`).catch((e) => e.message) }));
  }
  await cdp('Fetch.disable'); hold = null;

  // ---- NEW-IS-02: one start-up list fails
  for (const [who, uid] of [['Inside Sales', IS], ['Super Admin', SA], ['Sales Engineer', SE]]) {
    await open(uid, []);
    const ctl = await waitFor(loaded, 30000);
    check(`${who}: control - the page loads with nothing blocked`, !!ctl);
    await open(uid, ['*/api/tasks']);
    const ok = await waitFor(loaded, 20000);
    const notice = await waitFor(() => ev(`/could not be loaded/i.test(document.body.innerText)`), 5000);
    check(`NEW-IS-02 ${who}: with /api/tasks failing the page still finishes loading and says something could not be loaded`, !!ok && !!notice, JSON.stringify({ loaded: !!ok, notice: !!notice }));
    await cdp('Network.setBlockedURLs', { urls: [] });
    const retried = await waitFor(() => ev(`typeof listLoadedAt !== 'undefined' && Number(listLoadedAt.tasks) > 0`), 15000);
    check(`NEW-IS-02 ${who}: once the request works again the list is loaded by the automatic retry`, !!retried);
  }
  // A partial reload must not put back an older copy of a list that a full load replaced meanwhile.
  await open(SE, []); await waitFor(loaded, 30000);
  // The partial reload of 'leads' is held in flight (its request paused); meanwhile a newer orders list arrives.
  hold = { pattern: /\/api\/leads(\?|$)/, ms: 2500 };
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/api/leads*', requestStage: 'Request' }] });
  await ev(`(() => { cache.orders = [{ id: 'OLD-COPY' }]; window.__partial = loadAll(['leads']); return true; })()`);
  await waitFor(() => !!hold.pausedAt, 5000);
  await ev(`(() => { cache.orders = [{ id: 'NEWER-FULL-LOAD' }]; return true; })()`);
  const merge = await ev(`(async () => { await window.__partial; return { paused: true, after: cache.orders.map((o) => o.id) }; })()`);
  await cdp('Fetch.disable'); const heldPartial = !!hold.pausedAt; hold = null;
  check('NEW-IS-02: a partial reload replaces only its own lists (a newer orders list that arrived meanwhile is kept)', heldPartial && merge && merge.after.length === 1 && merge.after[0] === 'NEWER-FULL-LOAD', JSON.stringify({ heldPartial, ...merge }));
}
run().then(async () => {
  try { chrome && chrome.kill(); } catch (_) {} if (server) await tb.stopChild(server.child);
  const p = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`); process.exit(p === results.length ? 0 : 1);
}).catch(async (e) => { console.log(`FAIL: harness execution - ${e.message}`); try { chrome && chrome.kill(); } catch (_) {} if (server) await tb.stopChild(server.child); process.exit(1); });
