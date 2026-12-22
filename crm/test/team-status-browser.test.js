'use strict';

/**
 * Team Status board + Calling & Attendance report (isolated DB / server): status now for each sales calling person
 * (active, on break with type and minutes, on a call, on leave, inactive, logged out, not checked in / absent / week
 * off from the HR attendance policy), login / logout, breaks and over-limit breaks, working time, calls today by saved
 * outcome (old note-only calls read from the text), reach rate, pending calls; the call-log API saves the outcome in its
 * own field; the report; scope (no Tamil Nadu) and permissions; the screen at 1366 with the filter and the report.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
// 11 Dec 2026: the fixtures place events up to 6 hours before "now" on today's IST date. Run between 00:00 and 07:00 IST,
// pin the test clock (this process, the spawned server and the browser page) to midday of the same IST date so the
// test is evaluated against its intended date. Assertions are unchanged.
process.env.TEST_CLOCK_OFFSET_MS = String(require('./_test-clock').pinToIstMidday());
const testClock = require('./_test-clock'); testClock.install(Number(process.env.TEST_CLOCK_OFFSET_MS));
const CLOCK_ENV = Number(process.env.TEST_CLOCK_OFFSET_MS) ? { NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require "${require('node:path').join(__dirname, '_test-clock.js').replace(/\\/g, '/')}"` } : {};
if (Number(process.env.TEST_CLOCK_OFFSET_MS)) console.log(`[team-status] clock pinned forward ${Math.round(Number(process.env.TEST_CLOCK_OFFSET_MS) / 60000)} min to midday IST of the same date`);
const tb = require('./_bootstrap');
tb.setup({ name: 'team-status-browser', isolate: true });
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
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
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}

async function run() {
  const SH = users.shKA; const now = Date.now(); const M = 60000; const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const yesterday = new Date(now + 5.5 * 3600000 - DAYMS).toISOString().slice(0, 10);
  const mk = (name, tier, active = 1, state = 'Karnataka') => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status)
    VALUES (?, ?, 'x', 'staff', ?, 'self_leads_only', ?, ?, ?, 0, ?, 'Active')`).run(name, `${name.replace(/\W+/g, '.').toLowerCase()}@ts.test`, tier, state, state, active, now).lastInsertRowid;
  const A = mk('TS Anil', 'sales_engineer'); const B = mk('TS Bina', 'sales_engineer'); const C = mk('TS Chetan', 'sales_engineer');
  const D = mk('TS Divya', 'sales_engineer'); const E = mk('TS Esha', 'sales_engineer', 0); const F = mk('TS Farhan', 'inside_sales');
  const G = mk('TS Girish', 'sales_engineer'); const T = mk('TS Tamil', 'sales_engineer', 1, 'Tamil Nadu'); const H = mk('TS Harish', 'sales_engineer');
  const att = (uid, checkIn, breaks, status, out) => db.prepare('INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,?,?,?)').run(uid, today, checkIn, out || null, status, JSON.stringify(breaks), checkIn);
  att(A, now - 300 * M, [{ start: now - 240 * M, end: now - 225 * M, type: 'Tea Break', duration_minutes: 15 }, { start: now - 120 * M, end: now - 62 * M, type: 'Lunch', duration_minutes: 45 }], 'checked_in');
  att(B, now - 270 * M, [{ start: now - 25 * M, end: null, type: 'Lunch', duration_minutes: 45 }], 'on_break');
  db.prepare("UPDATE users SET availability_status = 'On Break', break_type = 'Lunch', break_started_at = ? WHERE id = ?").run(now - 25 * M, B);
  att(C, now - 180 * M, [], 'checked_in'); att(H, now - 200 * M, [], 'checked_in'); att(F, now - 360 * M, [], 'checked_out', now - 20 * M); att(T, now - 100 * M, [], 'checked_in');
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, days_count, status, applied_at) VALUES (?, 'Casual', ?, ?, 1, 'approved', ?)").run(D, today, today, now);
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,first_contacted_at,callback_at) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine',?,?,?,?,?)`);
  L.run('TS-L1', 'One', 'One Foods', '9845900001', 'contacted', A, now - 5 * DAYMS, now - 4 * DAYMS, now);  // callback due today (10 Dec 2026: was now + 60 min, which is tomorrow after 23:00 IST)
  L.run('TS-L2', 'Two', 'Two Foods', '9845900002', 'assigned', A, now - DAYMS, null, null);                           // never called
  L.run('TS-L3', 'Three', 'Three Foods', '9845900003', 'assigned', E, now - DAYMS, null, null);                     // owned by an inactive person
  L.run('TS-L4', 'Four', 'Four Foods', '9845900004', 'assigned', D, now - DAYMS, now - DAYMS, null);                 // owned by someone on leave
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TS-T1','TS-L1','Follow-up Call',?,?,'open',?)").run(A, yesterday, now);
  const CALL = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, disposition, created_at) VALUES (?,?,?,?,?,?)');
  CALL.run('TS-L1', A, 'call', 'Interested — wants a demo', 'interested', now - 200 * M);
  CALL.run('TS-L1', A, 'call', 'No Answer — rang out', 'no_answer', now - 150 * M);
  CALL.run('TS-L1', A, 'call', 'Callback Scheduled — after 5 pm', 'callback', now - 90 * M);
  CALL.run('TS-L2', A, 'call', 'Not Reachable — switched off', null, now - 80 * M); // an older-style row: outcome only in the note
  db.prepare(`INSERT INTO telephony_calls (id, lead_id, salesperson_id, direction, provider, caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at) VALUES ('TS-CALL-1','TS-L1',?, 'outbound','unconfigured','080','9845900001','answered',?,0,?,?)`).run(C, now - 3 * M, now, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // Field visits after the stage migrations (service_visits.visit_type is added there).
  const V = db.prepare("INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, visit_started_at, check_out_at, gps_lat, gps_lng, created_at) VALUES (?,?,?,?,?,?,'sales_field',?,?,?,?,?)");
  V.run('TS-V1', 'TS-L1', 'Site visit', today, A, 'completed', now - 150 * M, now - 110 * M, 12.97, 77.59, now - 150 * M); // 40 min, GPS
  V.run('TS-V2', 'TS-L1', 'Site visit', today, H, 'in_progress', now - 20 * M, null, 12.9, 77.6, now - 20 * M);          // at the customer now
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', ...CLOCK_ENV } });

  // ---------------- board, no HR shift configured
  const d = (await json('GET', '/api/state-head/lists/team', null, SH)).body || {};
  const by = Object.fromEntries((d.items || []).map((r) => [r.name, r]));
  check('board: status now for each person (Active / On break / On call / On field visit / On leave / Inactive / Logged out / Not checked in); Tamil Nadu excluded', by['TS Anil'].status === 'Active' && by['TS Bina'].status === 'On break' && /Lunch, 2\d min/.test(by['TS Bina'].status_detail) && by['TS Chetan'].status === 'On call' && by['TS Divya'].status === 'On leave' && by['TS Esha'].status === 'Inactive' && by['TS Farhan'].status === 'Logged out' && by['TS Farhan'].role === 'Inside Sales' && by['TS Girish'].status === 'Not checked in' && by['TS Harish'].status === 'On field visit' && /at One Foods, 2\d min/.test(by['TS Harish'].status_detail) && !by['TS Tamil'], JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.status + (v.status_detail ? ` (${v.status_detail})` : '')]))));
  const a = by['TS Anil'];
  check('board: login time, 2 breaks with 73 minutes and 1 over the limit, working time excludes breaks', a.login === now - 300 * M && a.breaks === 2 && a.break_minutes === 73 && a.breaks_over === 1 && Math.abs(a.working_minutes - 227) <= 1, JSON.stringify({ b: a.breaks, m: a.break_minutes, o: a.breaks_over, w: a.working_minutes }));
  const oc = Object.fromEntries(a.outcomes.map((o) => [o.key, o.count]));
  check('board: 4 calls today by saved outcome (an old note-only call is read from its text); 2 of 4 reached = 50%', a.calls_today === 4 && oc.interested === 1 && oc.no_answer === 1 && oc.callback === 1 && oc.not_reachable === 1 && a.reached === 2 && a.reach_pct === 50, JSON.stringify(oc));
  check('board: field visits for Anil = 1 done of 1, 40 min, GPS-verified', a.visits.done === 1 && a.visits.planned === 1 && a.visits.minutes === 40 && a.visits.gps === 1, JSON.stringify(a.visits));
  check('board: pending calls = callback due today + overdue call follow-up + never-called enquiry (3)', a.pending.callbacks === 1 && a.pending.due_calls === 1 && a.pending.first_calls === 1 && a.pending.total === 3, JSON.stringify(a.pending));
  check('board tiles: active 3 (incl. on a call / in the field), on call 1, in the field 1, on break 1, absent not shown without an HR shift, not checked in 3 (Girish + 2 fixture engineers), leave 1, calls 4', d.kpis.active === 3 && d.kpis.on_call === 1 && d.kpis.in_field === 1 && d.kpis.visits_done === 1 && d.kpis.on_break === 1 && d.kpis.absent === null && d.kpis.not_checked_in === 3 && d.kpis.on_leave === 1 && d.kpis.calls_today === 4 && d.kpis.unavailable_with_work === 2, JSON.stringify(d.kpis));

  // ---------------- with an HR shift: Absent, then Week off
  const pol = require('../services/hrms-policy');
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  pol.setAttendancePolicy({ id: users.admin, tier: 'super_admin', role: 'admin' }, { shift_start: '00:00', grace_minutes: 0, required_daily_minutes: 480, weekly_off_days: [(wd + 3) % 7] });
  const d2 = (await json('GET', '/api/state-head/lists/team', null, SH)).body;
  check('with the HR shift set and passed, no check-in = Absent (Girish + 2 fixture engineers)', d2.items.find((r) => r.name === 'TS Girish').status === 'Absent' && d2.kpis.absent === 3, JSON.stringify(d2.kpis));
  pol.setAttendancePolicy({ id: users.admin, tier: 'super_admin', role: 'admin' }, { shift_start: '00:00', grace_minutes: 0, required_daily_minutes: 480, weekly_off_days: [wd] });
  const d3 = (await json('GET', '/api/state-head/lists/team', null, SH)).body;
  check('on a configured weekly off day, no check-in = Week off (people who did check in keep their status)', d3.items.find((r) => r.name === 'TS Girish').status === 'Week off' && d3.items.find((r) => r.name === 'TS Anil').status === 'Active', d3.items.map((r) => r.name + ':' + r.status).join(' '));

  // ---------------- a call logged through the real API saves its outcome
  const log = await json('POST', '/api/leads/TS-L2/call-log', { disposition: 'quote_required', remarks: 'Needs price for 2 machines', direction: 'Outgoing' }, A);
  const saved = db.prepare("SELECT disposition FROM lead_actions WHERE lead_id = 'TS-L2' AND type = 'call' ORDER BY id DESC LIMIT 1").get();
  check('a call logged through the app saves its outcome in its own field', log.status < 300 && saved && saved.disposition === 'quote_required', `${log.status} ${saved && saved.disposition} ${log.body && log.body.error}`);

  // ---------------- report
  const rep = (await json('GET', `/api/state-head/lists/reports?key=calling&from=${today}&to=${today}`, null, SH)).body;
  const row = (rep.rows || []).find((r) => r[0] === 'TS Anil'); const col = (n) => rep.columns.indexOf(n);
  check('Calling, Visits & Attendance report: per person days present, breaks over limit, field visits and hours, calls, reached and reach %, by outcome; Tamil Nadu excluded', row && row[col('Days present')] === 1 && row[col('Breaks over limit')] === 1 && row[col('Field visits')] === 1 && row[col('Field hours')] === 0.7 && row[col('Calls')] === 5 && row[col('Reached customer')] === 3 && row[col('Reach %')] === 60 && rep.columns.includes('Quote Required') && !rep.rows.some((r) => r[0] === 'TS Tamil'), JSON.stringify({ cols: rep.columns, row }));
  const reports = (await json('GET', '/api/state-head/lists/reports', null, SH)).body.reports;
  check('Reports now lists 11 reports (3 Dec 2026: + Customer City) including Calling & Attendance', reports.length === 11 && reports.some((r) => r.key === 'calling'), `${reports.length}`);
  const se = await json('GET', '/api/state-head/lists/team', null, A);
  check('a Sales Engineer cannot open the team board', se.status === 403, `${se.status}`);

  // ---------------- screen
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
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  if (Number(process.env.TEST_CLOCK_OFFSET_MS)) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: testClock.browserSource(process.env.TEST_CLOCK_OFFSET_MS) });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await openAs(SH);
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Workforce').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shxBody tbody tr').length >= 6 && /Team Status/.test(document.querySelector('.shx-seg .on')?.textContent || '')`), 'team board', 25000);
  const ui = await evaluate(`(() => ({ tiles: [...document.querySelectorAll('#shxBody .she-kpi')].map((k) => k.querySelector('.she-kpi-label').textContent + '=' + k.querySelector('.she-kpi-value').textContent), text: document.getElementById('shxBody').textContent, live: !!document.querySelector('.shx-live'), tileRows: new Set([...document.querySelectorAll('#shxBody .she-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size, cut: [...document.querySelectorAll('#shxBody .she-table')].some((t) => t.scrollWidth > t.parentElement.clientWidth + 2), page: document.documentElement.scrollWidth <= innerWidth + 1 }))()`);
  check('screen: Workforce opens on the live Team Status board with 8 tiles, statuses, break detail, outcomes and pending calls', ui.tiles.length === 8 && /On a call=1/.test(ui.tiles.join('|')) && /In the field=1/.test(ui.tiles.join('|')) && /Lunch, 2\d min/.test(ui.text) && /at One Foods/.test(ui.text) && /over limit/.test(ui.text) && /Interested/.test(ui.text) && /Week off/.test(ui.text) && ui.live, ui.tiles.join(' | '));
  check('screen: the board fits a 1366 laptop (8 tiles on one row, no table wider than its card, no sideways scroll)', ui.tileRows === 1 && !ui.cut && ui.page, JSON.stringify({ rows: ui.tileRows, cut: ui.cut, page: ui.page }));
  await evaluate(`(() => { const s = document.getElementById('shx_status'); s.value = 'On call'; s.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shxBody tbody tr').length === 1`), 'filter', 10000);
  check('screen: "Show: On a call" filters the board to the one person on a call', await evaluate(`/TS Chetan/.test(document.querySelector('#shxBody tbody').textContent)`));
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Reports').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#shxBody [data-report="calling"]')`), 'reports', 20000);
  await evaluate(`document.querySelector('#shxBody [data-report="calling"]').click(); true`);
  await waitFor(() => evaluate(`/Calling, Visits & Attendance Report/.test(document.getElementById('shxBody').textContent) && !!document.getElementById('shxCsv')`), 'calling report', 20000);
  check('screen: Reports opens the Calling, Visits & Attendance Report with Download CSV', await evaluate(`/Breaks over limit/.test(document.getElementById('shxBody').textContent)`));
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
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
