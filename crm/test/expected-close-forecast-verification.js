'use strict';
/**
 * Expected order date and forecast by month (7 Nov 2026, routes/lead-expected-close.js, reports forecast-pipeline).
 *   F1 the salesperson sets the expected order date; audited and on the activity
 *   F2 a past date, a wrong format and a date over 3 years ahead are refused; null clears it
 *   F3 another state's salesperson cannot set it; a closed (won / lost) enquiry cannot be changed
 *   F4 the forecast groups open quotations by expected month with the existing stage weights; totals unchanged
 *   F5 an enquiry whose date has passed is shown as "overdue"; one without a date as "no_date"
 *   F6 in the browser, the Quick Call panel saves the date from the date box, with no console errors
 * Isolated database.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'expected-close', isolate: true });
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
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body !== undefined && body !== null ? JSON.stringify(body) : undefined });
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
const ist = (offsetDays) => new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh;
  const lead = (id, status) => db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?, 'Karnataka','Bengaluru','Karnataka','Website','Packing Machine',?,?,?)`).run(id, `Buyer ${id}`, `Co ${id}`, `98765${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`, status, se, Date.now());
  const quote = (id, leadId, amount) => db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, sent_via, created_by, created_at, updated_at) VALUES (?, ?, 'Machine', ?, 'sent', 'Email', ?, ?, ?)`).run(id, leadId, String(amount), se, Date.now(), Date.now());
  lead('ENQ-FC-1', 'quoted'); lead('ENQ-FC-2', 'quoted'); lead('ENQ-FC-3', 'contacted'); lead('ENQ-FC-WON', 'won');
  quote('Q-FC-1', 'ENQ-FC-1', 1000000); quote('Q-FC-2', 'ENQ-FC-2', 400000); quote('Q-FC-3', 'ENQ-FC-3', 200000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

  const next = ist(40);
  const s1 = await call('PUT', '/leads/ENQ-FC-1/expected-close', { date: next }, se);
  const stored = db.prepare("SELECT expected_close_date FROM leads WHERE id = 'ENQ-FC-1'").get();
  const audited = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_expected_close_set' AND entity_id = 'ENQ-FC-1'").get().n;
  check('F1 the salesperson sets the date; audited', s1.status === 200 && stored.expected_close_date === next && audited === 1, `${s1.status} ${stored.expected_close_date} ${s1.body.error || ''}`);

  const past = await call('PUT', '/leads/ENQ-FC-2/expected-close', { date: ist(-2) }, se);
  const fmt = await call('PUT', '/leads/ENQ-FC-2/expected-close', { date: '07/12/2026' }, se);
  const far = await call('PUT', '/leads/ENQ-FC-2/expected-close', { date: ist(1200) }, se);
  await call('PUT', '/leads/ENQ-FC-3/expected-close', { date: ist(10) }, se);
  const clr = await call('PUT', '/leads/ENQ-FC-3/expected-close', { date: null }, se);
  check('F2 past / wrong format / over 3 years refused; null clears', past.status === 400 && fmt.status === 400 && far.status === 400 && clr.status === 200
    && db.prepare("SELECT expected_close_date d FROM leads WHERE id = 'ENQ-FC-3'").get().d === null, `${past.status} ${fmt.status} ${far.status} ${clr.status}`);

  const other = await call('PUT', '/leads/ENQ-FC-2/expected-close', { date: next }, users.priya);
  const closed = await call('PUT', '/leads/ENQ-FC-WON/expected-close', { date: next }, se);
  check('F3 another state\'s salesperson cannot set it; a closed enquiry cannot be changed', other.status === 403 && closed.status === 409, `${other.status} ${closed.status}`);

  // ENQ-FC-2: a date that has passed (set directly, as after time goes by).
  db.prepare("UPDATE leads SET expected_close_date = ? WHERE id = 'ENQ-FC-2'").run(ist(-5));
  const f = await call('GET', '/reports/forecast-pipeline', null, users.admin);
  const m = f.body.by_expected_month || {};
  const month = next.slice(0, 7);
  check('F4 grouped by expected month with the stage weights; totals unchanged', f.status === 200 && m[month] && m[month].count === 1 && m[month].raw_value === 1000000 && m[month].weighted_value === 500000
    && f.body.raw_pipeline_value === 1600000 && f.body.open_deals === 3, JSON.stringify(m));
  check('F5 a passed date is "overdue", no date is "no_date"', m.overdue && m.overdue.raw_value === 400000 && m.no_date && m.no_date.raw_value === 200000 && m.no_date.weighted_value === 50000, JSON.stringify(m));

  // ---- Browser: the date box in the Quick Call panel.
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); return; }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(`console: ${(msg.params.args || []).map((x) => x.value || x.description || '').join(' ')}`);
    else if (msg.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`);
    else if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400 && msg.params.response.url.includes('expected-close')) problems.push(`${msg.params.response.status} ${msg.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && typeof window.openQuickCall === "function"'), 'CRM loaded', 25000);
  await evaluate(`window.openQuickCall('ENQ-FC-3')`);
  await waitFor(() => evaluate(`!!document.getElementById('qqCloseDate')`), 'date box', 15000);
  const want = ist(20);
  await evaluate(`(() => { const el = document.getElementById('qqCloseDate'); el.value = '${want}'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(() => db.prepare("SELECT expected_close_date d FROM leads WHERE id = 'ENQ-FC-3'").get().d === want, 'date saved', 15000).catch(() => null);
  const saved = db.prepare("SELECT expected_close_date d FROM leads WHERE id = 'ENQ-FC-3'").get().d;
  const msgText = await waitFor(() => evaluate(`(document.getElementById('qqMsg') || {}).textContent || ''`), 'confirmation message', 10000).catch(() => '');
  check('F6 the Quick Call panel saves the date, with no console errors', saved === want && /Expected order date saved/.test(msgText) && problems.length === 0, `${saved} "${msgText}" ${JSON.stringify(problems)}`);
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
