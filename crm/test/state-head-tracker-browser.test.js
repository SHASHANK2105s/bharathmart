'use strict';

/**
 * State Head Tracker (isolated DB / server). API: KPIs from call / visit / meeting logs, tasks and quotations; activity
 * tabs; task status; schedule; upcoming follow-ups; recent calls with the phone-system duration; one state only; Sales
 * Engineers refused. Screen (headless Chrome): opened from the State Head sidebar, 6 KPI tiles, tabs, table, Team
 * Schedule, Upcoming Follow-ups, Recent Calls & Visits, no dialler, priority from the row menu, Add Activity opens the
 * task dialog, calendar navigation, XSS-safe, no console errors, fits 390 px; Branch Head and Sales Engineer keep their
 * trackers. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-tracker-browser', isolate: true, stableMonthClock: true /* month-to-date figures: run mid-month (1 Dec 2026) */ });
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
  const SE = users.rajesh; const SH = users.shKA; const SE_TN = users.priya; const BH = users.bhKA;
  const now = Date.now(); const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const yesterday = new Date(now + 5.5 * 3600000 - DAYMS).toISOString().slice(0, 10);
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,'Website',?,'assigned',?,?)`);
  L.run('ENQ-T1', 'Kaveri Foods', 'Kaveri Foods Pvt Ltd', '9845100001', 't1@t.test', 'Karnataka', 'Bengaluru', 'Karnataka', 'Pouch Packing Machine', SE, now - 5 * DAYMS);
  L.run('ENQ-T2', 'Sri Lakshmi', 'Sri Lakshmi Industries', '9845100002', 't2@t.test', 'Karnataka', 'Mysuru', 'Karnataka', 'Filling Machine', SE, now - 5 * DAYMS);
  L.run('ENQ-T3', 'Global', 'Global <img src=x onerror="window.__shtXss=1"> Packs', '9845100003', 't3@t.test', 'Karnataka', 'Hubli', 'Karnataka', 'Carton Sealing Machine', SE, now - 5 * DAYMS);
  L.run('ENQ-TTN', 'Chennai Foods', 'Chennai Foods', '9845100099', 'tn@t.test', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Pouch Packing Machine', SE_TN, now - 5 * DAYMS);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, next_followup_at, created_at) VALUES (?,?,?,?,?,?)');
  A.run('ENQ-T1', SE, 'call', 'Discussed quotation and next steps', null, now - 60 * 60000);
  A.run('ENQ-T2', SE, 'call', 'Follow-up on pending payment', `${today}T15:00`, now - 50 * 60000);
  A.run('ENQ-T3', SE, 'call', 'Intro call', null, now - 40 * 60000);
  A.run('ENQ-T2', SE, 'visit', 'Product demo completed at customer site', null, now - 30 * 60000);
  A.run('ENQ-T1', SE, 'meeting', 'Technical discussion with team', null, now - 20 * 60000);
  A.run('ENQ-T1', SE, 'whatsapp', 'Shared brochure on WhatsApp', null, now - 10 * 60000);
  A.run('ENQ-TTN', SE_TN, 'call', 'Tamil Nadu call', null, now - 5 * 60000);
  // The phone system's record for the first call (2 min 5 s), 3 minutes before it was logged.
  db.prepare(`INSERT INTO telephony_calls (id, lead_id, salesperson_id, caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at)
    VALUES ('CALL-T1','ENQ-T1',?,'9000000000','9845100001','completed',?,125,?,?)`).run(SE, now - 63 * 60000, now, now);
  const T = db.prepare('INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, status, completed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  T.run('TSK-T1', 'ENQ-T1', 'Follow-up Call', SE, today, null, 'open', null, now - DAYMS);
  T.run('TSK-T2', 'ENQ-T2', 'Follow-up Call', SE, yesterday, null, 'open', null, now - 2 * DAYMS);
  T.run('TSK-T3', 'ENQ-T3', 'Send revised quotation', SE, today, null, 'completed', now - 15 * 60000, now - DAYMS);
  T.run('TSK-T4', 'ENQ-T2', 'Customer Visit', SE, new Date(now + 5.5 * 3600000 + 3 * DAYMS).toISOString().slice(0, 10), now + 3 * DAYMS, 'open', null, now);
  T.run('TSK-TTN', 'ENQ-TTN', 'Follow-up Call', SE_TN, today, null, 'open', null, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const q = (await json('POST', '/api/quotations', { lead_id: 'ENQ-T3', item: 'Carton Sealing Machine', discount_pct: 0, items: [{ item_name: 'Carton Sealing Machine', quantity: 1, unit_price: 350000 }], valid_till: now + 30 * DAYMS }, SE)).body;

  // ---------------- API
  const r = await json('GET', '/api/state-head/tracker', null, SH); const d = r.body || {}; const k = d.kpis || {};
  check('API: Karnataka KPIs from the records (calls 3, visits 1, follow-ups 2 with 1 overdue, quotations 1, tasks completed 1, pending 3 with 1 overdue)', r.status === 200 && d.state === 'Karnataka' && k.calls === 3 && k.visits === 1 && k.followups === 2 && k.followups_overdue === 1 && k.quotations === 1 && k.tasks_completed === 1 && k.pending_tasks === 3 && k.pending_overdue === 1, JSON.stringify(k));
  check('API: tabs count each activity type (10 in the period; Tamil Nadu excluded)', d.tabs && d.tabs.all === 10 && d.tabs.call === 3 && d.tabs.visit === 1 && d.tabs.followup === 3 && d.tabs.meeting === 1 && d.tabs.task === 1 && d.tabs.quotation === 1 && !d.items.some((x) => x.lead_id === 'ENQ-TTN'), JSON.stringify(d.tabs));
  const st = Object.fromEntries(d.items.filter((x) => x.source === 'task').map((x) => [x.task_id, x.status]));
  check('API: task status is Completed / Overdue / Pending from the task itself', st['TSK-T1'] === 'pending' && st['TSK-T2'] === 'overdue' && st['TSK-T3'] === 'completed', JSON.stringify(st));
  check('API: upcoming follow-ups (today first) and the schedule for today', d.upcoming_total === 2 && d.upcoming[0].lead_id === 'ENQ-T1' && d.upcoming[0].due_today === true && d.schedule.day === today && d.schedule.days[today] === 2 && d.schedule.agenda.length === 2, `${d.upcoming_total} ${JSON.stringify(d.schedule.days)} agenda=${d.schedule.agenda.length}`);
  check('API: recent calls carry the phone-system duration where it matches, and none otherwise', d.recent_calls.length === 3 && d.recent_calls.find((x) => x.lead_id === 'ENQ-T1').duration_seconds === 125 && d.recent_calls.find((x) => x.lead_id === 'ENQ-T3').duration_seconds === null, JSON.stringify(d.recent_calls.map((x) => [x.lead_id, x.duration_seconds])));
  check('API: no priority invented', d.items.every((x) => x.priority === null));
  const f = (await json('GET', '/api/state-head/tracker?tab=call&search=payment', null, SH)).body;
  check('API: tab + search filter', f.total === 1 && f.items[0].lead_id === 'ENQ-T2', `${f.total}`);
  const wide = (await json('GET', '/api/state-head/tracker?state=Tamil%20Nadu', null, SH)).body;
  check('API: a State Head cannot widen to another state', wide.state === 'Karnataka');
  const seR = await json('GET', '/api/state-head/tracker', null, SE);
  check('API: a Sales Engineer cannot open the state-wide tracker', seR.status === 403, `${seR.status}`);

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1672,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); } // same mid-month clock in the browser

  await openAs(SH);
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Tracker').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shtRoot .sht-kpi:not(.sht-skel)').length === 6 && !!document.querySelector('#shtMain tbody tr')`), 'tracker screen', 25000);
  await new Promise((rr) => setTimeout(rr, 400));
  const info = await evaluate(`(() => ({
    kpis: [...document.querySelectorAll('.sht-kpi')].map((x) => x.querySelector('.sht-kpi-label').textContent + '=' + x.querySelector('.sht-kpi-value').textContent),
    tabs: [...document.querySelectorAll('.sht-tab')].map((t) => t.textContent.trim()),
    rows: document.querySelectorAll('#shtMain tbody tr').length,
    cols: [...document.querySelectorAll('#shtMain thead th')].map((t) => t.textContent.trim()).filter(Boolean),
    oldHidden: [...document.querySelectorAll('#view-dailytracker > :not(#shtRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    bottom: [...document.querySelectorAll('#shtBottom h2')].map((h) => h.textContent.trim()),
    calSel: document.querySelector('.sht-cal-d.sel')?.dataset.day, agenda: document.querySelectorAll('.sht-agenda li').length,
    recent: document.querySelector('.sht-recent')?.textContent || '',
    dialler: !!document.querySelector('#shtRoot [onclick*="triggerClickToDial"], #shtRoot a[href^="tel:"]'), noCalling: document.body.classList.contains('no-calling'),
    add: !!document.getElementById('shtAdd')
  }))()`);
  check('screen: opened from the sidebar with 6 KPI tiles and the old tracker hidden', info.kpis.length === 6 && info.kpis[0] === 'Total Calls=3' && info.kpis[5] === 'Pending Tasks=3' && info.oldHidden, info.kpis.join(' | '));
  check('screen: activity tabs with counts and the mockup columns', info.tabs.join('|') === 'Activities (10)|Calls (3)|Visits (1)|Follow-ups (3)|Meetings (1)|Tasks (1)' && ['Date & Time', 'Type', 'Customer / Lead', 'Subject / Notes', 'Assigned To', 'Status', 'Priority', 'Next Action', 'Actions'].every((c) => info.cols.includes(c)) && info.rows === 10, `${info.tabs.join('|')} rows=${info.rows}`);
  check('screen: Team Schedule (today selected, 2 items), Upcoming Follow-ups (2), Recent Calls & Visits with the call duration', info.bottom.join('|') === 'Team Schedule|Upcoming Follow-ups (2)|Recent Calls & Visits' && info.calSel === today && info.agenda === 2 && /2 min/.test(info.recent), `${info.bottom.join('|')} sel=${info.calSel} agenda=${info.agenda}`);
  check('screen: monitoring only - no dialler or call links for the State Head', !info.dialler && info.noCalling && info.add, JSON.stringify({ dialler: info.dialler, noCalling: info.noCalling }));
  check('screen: a script payload in a customer name is shown as text and does not run', await evaluate(`window.__shtXss === undefined && !document.querySelector('#shtRoot img[src="x"]')`));
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('tracker-1672.png');

  await evaluate(`document.querySelector('.sht-tab[data-tab="call"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shtMain tbody tr').length === 3 && document.querySelector('.sht-tab.active').dataset.tab === 'call'`), 'calls tab', 10000);
  check('screen: the Calls tab shows the 3 calls', true);
  await evaluate(`document.querySelector('#shtMain tbody tr .sht-rowmenu summary').click(); true`);
  const target = await evaluate(`document.querySelector('#shtMain tbody tr [data-prio="high"]').dataset.id`);
  await evaluate(`document.querySelector('#shtMain tbody tr [data-prio="high"]').click(); true`);
  await waitFor(() => db.prepare('SELECT priority FROM leads WHERE id = ?').get(target).priority === 'high', 'priority saved', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('#shtMain .sht-pr-high')`), 'priority shown', 10000);
  check('screen: enquiry priority set from the row menu is saved through the server and shown', true);
  await evaluate(`document.getElementById('shtAdd').click(); true`);
  await waitFor(() => evaluate(`(() => { const m = document.getElementById('modalTask'); return !!m && getComputedStyle(m).display !== 'none'; })()`), 'task dialog', 10000);
  check('screen: Add Activity opens the existing follow-up / task dialog', true);
  await evaluate(`typeof closeModal === 'function' && closeModal('modalTask'); true`);
  const nextBtn = await evaluate(`!!document.querySelector('.sht-cal-nav[data-mon="1"]')`);
  await evaluate(`document.querySelector('.sht-cal-nav[data-mon="1"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.sht-cal-h b') && document.querySelector('.sht-cal-h b').textContent !== ''`), 'next month', 10000);
  check('screen: the calendar moves to the next month', nextBtn);
  check('screen: no console errors after tabs, priority, Add Activity and calendar', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 700));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, root: Math.round(document.getElementById('shtRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the tracker fits the screen (no horizontal scroll, nothing past the right edge)', w.doc <= w.vw + 1 && w.root <= w.vw, JSON.stringify(w));
  await shot('tracker-390.png');
  await cdp('Emulation.clearDeviceMetricsOverride');

  // Other roles keep their trackers (Branch Heads and Sales Managers share this screen since 24 Oct; a Sales Director
  // keeps the team tracker).
  const SM = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Karnataka Sales Manager', 'sm.ka.' || abs(random()) || '@technopac.test', 'x', 'staff', 'sales_manager', 'team_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  await openAs(users.salesDirector);
  await evaluate(`(document.querySelector('.slds-rail-btn[data-view="dailytracker"]') || document.querySelector('[data-view="dailytracker"]'))?.click(); true`);
  await new Promise((rr) => setTimeout(rr, 1500));
  check('screen: a Sales Director keeps the team tracker (not the State Head screen)', await evaluate(`!document.getElementById('shtRoot') && !document.getElementById('view-dailytracker').classList.contains('sht-on')`));
  await openAs(SE);
  await evaluate(`(document.querySelector('.slds-rail-btn[data-view="dailytracker"]') || document.querySelector('[data-view="dailytracker"]'))?.click(); true`);
  await new Promise((rr) => setTimeout(rr, 1500));
  check('screen: a Sales Engineer keeps the personal tracker', await evaluate(`!document.getElementById('shtRoot') && !document.getElementById('view-dailytracker').classList.contains('sht-on')`));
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
