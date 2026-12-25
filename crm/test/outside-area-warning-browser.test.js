'use strict';

/**
 * 18 Dec 2026 - the outside-area (coverage) warning, server and screen. When the Sales Engineer learns the customer's real
 * city and it is outside the area they cover, the CRM must say so in the customer window (Customer tab), keep the enquiry
 * with the same engineer, tell the manager / Inside Sales once, and clear the warning when the city is inside the area.
 * Isolated database and a headless browser; nothing is sent.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'outside-area-warning', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map(); const problems = []; const results = [];
const J = JSON.stringify; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(J(m.error))); else resolve(m.result); });
    ws.send(J({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(100); }
  throw new Error(`Timed out waiting for ${label}`);
}
const lead = () => db.prepare("SELECT * FROM leads WHERE id = 'ENQ-AREA-1'").get();
const WARN = "(() => { const e = document.querySelector('#qqWsPane-cust [data-coverage-fact]'); return e && e.offsetParent ? e.innerText : ''; })()";
async function openCustomerTab() {
  await ev("window.openQuickCall('ENQ-AREA-1', { tab: 'cust' }); true");
  await waitFor(() => ev("(() => { const t = document.getElementById('qqWsTab-cust'); if (!t) return false; t.click(); const f = document.querySelector('#qqWsPane-cust [data-city-fact]'); return !!(f && f.offsetParent); })()"), 'Customer tab');
}
async function saveCity(city) {
  await ev(`(() => { document.getElementById('qqWsUpd').open = true; const i = document.querySelector('#qqWsUpdF [name=city]'); i.value = ${J(city)}; document.querySelector('#qqWsUpdF [type=submit]').click(); return true; })()`);
  await waitFor(() => lead().city === city, `city ${city} saved`);
  await waitFor(() => ev(`(document.querySelector('#qqWsPane-cust [data-city-fact]')?.innerText || '').includes(${J(city)})`), 'window refreshed');
}

// Every notice the code sends must be a registered type, otherwise the database silently ignores it (found 18 Dec 2026).
function unregisteredNotices() {
  const fs = require('node:fs'); const root = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(root, 'routes', 'notifications.js'), 'utf8');
  const block = src.slice(src.indexOf('const ENTITY_TYPE = {'), src.indexOf('};', src.indexOf('const ENTITY_TYPE = {')));
  const known = new Set([...block.matchAll(/([a-z_0-9]+)\s*:\s*'/g)].map((m) => m[1])); const missing = new Set();
  for (const dir of ['routes', 'services']) for (const f of fs.readdirSync(path.join(root, dir)).filter((x) => x.endsWith('.js'))) {
    for (const m of fs.readFileSync(path.join(root, dir, f), 'utf8').matchAll(/insertNotification\(\s*'([a-z_0-9]+)'/g)) if (!known.has(m[1])) missing.add(`${m[1]} (${dir}/${f})`);
  }
  return [...missing];
}

async function run() {
  check('every notice type the code sends is registered (none is silently dropped)', unregisteredNotices().length === 0, unregisteredNotices().join(', '));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.seKA;
  require('../services/assignment-policy').ensureSchema();
  require('../services/sales-engineer-coverage').validateAndSave(se, { states: [{ state: 'Karnataka', cities: ['Mysuru'] }], product_families: [], all_products: true });
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,assigned_at,created_at)
    VALUES ('ENQ-AREA-1','Area Demo','Area Demo Foods','9811177001','Karnataka','Mysuru','Karnataka','Website','Packing Machine','assigned',?,?,?)`).run(se, Date.now(), Date.now());
  tb.checkInToday(db, [se]);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500) problems.push(`${m.params.response.status} ${m.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && !isAgentBlocked()'), 'CRM loaded', 40000);

  await openCustomerTab();
  check('inside the area (Mysuru): no warning is shown', (await ev(WARN)) === '' && !lead().coverage_mismatch, await ev(WARN));

  await saveCity('Hubballi');
  const shown = await waitFor(() => ev(WARN), 'outside-area warning', 10000).catch(() => '');
  check('outside the area (Hubballi): the Customer tab shows the warning with the city and that the enquiry is kept', /does not normally cover Hubballi, Karnataka/.test(shown) && /Kept with/.test(shown), shown);
  const l = lead();
  check('the enquiry is not moved: same engineer, and the reason is stored', l.owner_id === se && /Hubballi/.test(l.coverage_mismatch || ''), J({ owner: l.owner_id, why: l.coverage_mismatch }));
  const notices = () => db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'lead_coverage_mismatch' AND lead_id = 'ENQ-AREA-1'").get().n;
  const n1 = notices();
  check('the Karnataka State Head is told', !!db.prepare("SELECT 1 FROM notifications WHERE type = 'lead_coverage_mismatch' AND lead_id = 'ENQ-AREA-1' AND user_id = ?").get(users.shKA), `notices=${n1}`);
  check('one open assignment exception waits for review', db.prepare("SELECT COUNT(*) n FROM lead_assignment_exceptions WHERE lead_id = 'ENQ-AREA-1' AND status = 'open'").get().n === 1);

  await ev("document.querySelector('#qqOverlay .qq-x')?.click(); true"); await sleep(300);
  await openCustomerTab();
  check('the warning is still there after closing and opening the customer again', /Hubballi/.test(await ev(WARN)), await ev(WARN));
  check('opening the customer again sends no second notice', notices() === n1, `notices=${notices()}`);

  await saveCity('Mysuru');
  await waitFor(async () => (await ev(WARN)) === '', 'warning cleared', 10000).catch(() => {});
  check('back inside the area: the warning goes away on the screen and in the record', (await ev(WARN)) === '' && !lead().coverage_mismatch, J({ shown: await ev(WARN), stored: lead().coverage_mismatch }));
  check('no uncaught errors or server errors', problems.length === 0, J(problems));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* closed */ }
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
