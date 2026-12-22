'use strict';
/**
 * Saved views on the enquiry list (7 Nov 2026, routes/saved-views.js, public/js/saved-views-ui.js).
 *   V1 a user saves a view; the same name replaces it (no duplicate)
 *   V2 each user sees and deletes only their own views
 *   V3 bad input refused: unknown screen, no name, name over 40, nested or oversized filters
 *   V4 at most 20 views per screen
 *   V5 in the browser: "Save view" stores the current filters; choosing the view sets the filters and the list follows
 *   V6 no console errors
 * Isolated database.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'saved-views', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let server; let ws; let chrome; let nextId = 0;
const pending = new Map(); const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const other = users.priya;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const a = await call('POST', '/saved-views', { screen: 'leads', name: 'Quoted', filters: { status: 'quoted', mine: true } }, se);
  const again = await call('POST', '/saved-views', { screen: 'leads', name: 'Quoted', filters: { status: 'quoted', mine: false } }, se);
  const list = await call('GET', '/saved-views?screen=leads', null, se);
  check('V1 a view is saved; the same name replaces it', a.status === 201 && again.status === 200 && again.body.id === a.body.id && list.body.views.length === 1 && list.body.views[0].filters.mine === false,
    `${a.status} ${again.status} ${JSON.stringify(list.body.views)}`);

  const theirs = await call('GET', '/saved-views?screen=leads', null, other);
  const delOther = await call('DELETE', `/saved-views/${a.body.id}`, null, other);
  check('V2 another user sees none of them and cannot delete them', theirs.status === 200 && theirs.body.views.length === 0 && delOther.status === 404 && db.prepare('SELECT COUNT(*) n FROM user_saved_views').get().n === 1);

  const bad = await Promise.all([
    call('POST', '/saved-views', { screen: 'payroll', name: 'x', filters: {} }, se),
    call('POST', '/saved-views', { screen: 'leads', name: '  ', filters: {} }, se),
    call('POST', '/saved-views', { screen: 'leads', name: 'x'.repeat(41), filters: {} }, se),
    call('POST', '/saved-views', { screen: 'leads', name: 'nested', filters: { a: { b: 1 } } }, se),
    call('POST', '/saved-views', { screen: 'leads', name: 'big', filters: { search: 'y'.repeat(201) } }, se),
  ]);
  check('V3 bad input refused', bad.every((r) => r.status === 400), bad.map((r) => r.status).join(','));

  for (let i = 0; i < 19; i++) await call('POST', '/saved-views', { screen: 'leads', name: `View ${i}`, filters: { status: 'new' } }, se);
  const over = await call('POST', '/saved-views', { screen: 'leads', name: 'One too many', filters: {} }, se);
  check('V4 at most 20 views per screen', over.status === 400 && /up to 20/.test(over.body.error), `${over.status} ${over.body.error}`);
  db.prepare("DELETE FROM user_saved_views WHERE name LIKE 'View %' OR name = 'Quoted'").run();

  // ---- Browser.
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-SV-1','Quoted Buyer','SV Foods','9876522221','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','quoted',?,?),
           ('ENQ-SV-2','New Buyer','SV Snacks','9876522222','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','contacted',?,?)`).run(se, Date.now(), se, Date.now());
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.includes('saved-views')) problems.push(`${m.params.response.status} ${m.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && !!document.getElementById("svPicker")'), 'CRM and picker loaded', 25000);
  await evaluate(`(() => { const nav = document.querySelector('[data-view="leads"]'); if (nav) nav.click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 800));
  // Set the filters by hand, then save under a name (the name prompt answered by the test).
  await evaluate(`(() => { const s = document.getElementById('leadStatusFilter'); s.value = 'quoted'; s.dispatchEvent(new Event('change', { bubbles: true })); window.prompt = () => 'Only quoted'; document.getElementById('svSave').click(); return true; })()`);
  const saved = await waitFor(() => db.prepare("SELECT filters_json FROM user_saved_views WHERE user_id = ? AND name = 'Only quoted'").get(se), 'view saved', 10000).catch(() => null);
  // Clear, then apply the view.
  await evaluate(`(() => { const s = document.getElementById('leadStatusFilter'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(() => evaluate(`document.getElementById('svPicker').options.length > 1`), 'picker filled', 10000);
  await evaluate(`(() => { const p = document.getElementById('svPicker'); const o = [...p.options].find((x) => x.textContent === 'Only quoted'); p.value = o.value; p.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await new Promise((r) => setTimeout(r, 600));
  const after = JSON.parse(await evaluate(`JSON.stringify({ status: document.getElementById('leadStatusFilter').value, text: (document.getElementById('leadsTable') || document.getElementById('leadsTbody') || document.body).innerText })`));
  check('V5 "Save view" stores the filters; choosing it sets them and the list follows',
    saved && JSON.parse(saved.filters_json).status === 'quoted' && after.status === 'quoted' && /Quoted Buyer|SV Foods/.test(after.text) && !/New Buyer|SV Snacks/.test(after.text), `${saved && saved.filters_json} status=${after.status}`);
  check('V6 no console errors', problems.length === 0, JSON.stringify(problems));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
