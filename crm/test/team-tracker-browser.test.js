'use strict';

/**
 * Team Tracker screen in headless Chrome (isolated DB / server): a Sales Head limited to Karnataka sees the
 * management tracker (State Heads, Branch Heads and Sales Managers have their own activity Tracker since 24 Oct -
 * test/state-head-tracker-browser.test.js, test/branch-head-panel-browser.test.js) (7 KPI
 * tiles, Team Target vs Achievement, Follow-up & SLA overview, Sales Engineer daily activity), can set monthly targets
 * from the screen, can open follow-up lists, has no calling controls; a Sales Engineer still gets the personal tracker.
 * XSS-safe names, no console errors or refused requests, no horizontal scroll at 390 px. Screenshots: TT_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'team-tracker-browser', isolate: true });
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
  await cdp('Page.navigate', { url: 'about:blank' });
  await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function openTracker() {
  await evaluate(`(document.querySelector('.nav-item[data-view="dailytracker"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="dailytracker"]')).click(); true`);
}
async function shot(name) {
  const dir = process.env.TT_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  const file = path.join(dir, name); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file;
}

async function run() {
  const SH = users.shKA; let VIEWER = null; const now = Date.now(); const DAY = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10); const month = today.slice(0, 7);
  const team = [['Rajesh Kumar', users.rajesh], ['Sneha R', null], ['Arjun M', null], ['Priya <img src=x onerror="window.__ttXss=1">', null]];
  team.forEach((m, i) => {
    if (!m[1]) m[1] = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
      VALUES (?, ?, 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(m[0], `tt.se${i}@technopac.test`, now).lastInsertRowid;
  });
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  const T = db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES (?,?,?,?,?, 'open', ?)");
  let n = 0;
  team.forEach(([, uid], i) => {
    for (let k = 0; k < 6 - i; k++) {
      const id = `ENQ-TTB-${n++}`;
      L.run(id, `Buyer ${n}`, `Customer ${n} Pvt Ltd`, `92000${String(n).padStart(5, '0')}`, 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', k === 0 && i < 2 ? 'won' : 'contacted', uid, now - (k + 1) * DAY, now - (k + 1) * DAY);
      A.run(id, uid, k % 2 ? 'whatsapp' : 'call', 'Spoke to buyer', now - (k + 1) * DAY + 3600000);
      if (k === 1) A.run(id, uid, 'site_visit', 'Visited plant', now - k * DAY);
      T.run(`TSK-TTB-${n}`, id, ['Follow-up Call', 'WhatsApp', 'Site Visit', 'Quotation Follow-up'][k % 4], uid, new Date(now + 5.5 * 3600000 + (k - 2) * DAY).toISOString().slice(0, 10), now);
      if (k === 0 && i < 2) {
        db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, created_by, created_at) VALUES (?,?,?,?, 'won', ?, ?)").run(`QT-TTB-${n}`, id, 'Pouch Packer', String(900000 + i * 300000), uid, now - DAY);
        db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date) VALUES (?,?,?,?,?, 'Order Received', ?)").run(`ORD-TTB-${n}`, id, `QT-TTB-${n}`, 'Pouch Packer', String(900000 + i * 300000), now - DAY / 2);
      }
    }
  });
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // Targets for two people (set through the real API as the State Head)
  for (const [uid, rev] of [[team[0][1], 1500000], [team[1][1], 1000000]]) {
    await fetch(`${server.baseUrl}/api/rewards/targets`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(SH)}` }, body: JSON.stringify({ user_id: uid, month, target_revenue: rev, target_won_deals: 2 }) });
  }
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1536,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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

  // ---- Sales Head limited to Karnataka (a remaining team-tracker audience that can also set targets).
  VIEWER = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Karnataka Sales Head', 'shd.ka@technopac.test', 'x', 'staff', 'sales_head', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  await openAs(VIEWER);
  await openTracker();
  await waitFor(() => evaluate(`document.querySelectorAll('#teamTrackerRoot .tt-kpi:not(.tt-skel)').length === 7`), 'team tracker', 20000);
  await new Promise((r) => setTimeout(r, 500));
  const info = await evaluate(`(() => ({
    kpis: [...document.querySelectorAll('.tt-kpi')].map((k) => k.querySelector('.tt-kpi-label').textContent + '=' + k.querySelector('.tt-kpi-value').textContent.trim()),
    targetRows: document.querySelectorAll('#ttTargetsT ~ * tbody tr, section[aria-labelledby="ttTargetsT"] tbody tr').length,
    activityRows: document.querySelectorAll('section[aria-labelledby="ttActT"] tbody tr').length,
    fuTiles: document.querySelectorAll('.tt-fu').length, types: document.querySelectorAll('.tt-type').length,
    legacyHidden: [...document.querySelectorAll('#view-dailytracker > :not(#teamTrackerRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    statuses: [...document.querySelectorAll('.tt-status-pill')].map((s) => s.textContent.trim()),
    calling: !!document.querySelector('#teamTrackerRoot [onclick*="triggerClickToDial"], #teamTrackerRoot .tel-link'),
    info: document.querySelector('.tt-info')?.textContent || ''
  }))()`);
  check('the Karnataka Sales Head sees the team tracker with 7 KPI tiles', info.kpis.length === 7 && info.legacyHidden, info.kpis.join(' | ').slice(0, 260));
  // Every active Sales Engineer in Karnataka (the 4 seeded here plus the fixture seKA).
  const teamSize = db.prepare("SELECT COUNT(*) AS n FROM users WHERE tier = 'sales_engineer' AND state = 'Karnataka' AND is_active = 1").get().n;
  check('Team Target vs Achievement and Sales Engineer daily activity list every Sales Engineer in the state', info.targetRows === teamSize && info.activityRows === teamSize, `${info.targetRows} ${info.activityRows} of ${teamSize}`);
  check('Follow-up & SLA overview shows overdue / due today / upcoming and follow-ups by type', info.fuTiles === 3 && info.types >= 4, `${info.fuTiles} tiles, ${info.types} types`);
  check('status pills show pace or "Target not set"', info.statuses.length === teamSize && info.statuses.some((s) => /Target not set/.test(s)), info.statuses.join(', '));
  await waitFor(() => evaluate(`(document.querySelector('#ttDetails #dsrTargetTableBody')?.textContent || '').includes('Rajesh Kumar')`), 'detailed records', 15000).catch(() => false);
  const det = await evaluate(`(() => { const d = document.getElementById('ttDetails'); return { inRoot: !!d && !!d.closest('#teamTrackerRoot'), score: !!d && !!d.querySelector('#dsrTargetTableBody'), daily: !!d && !!d.querySelector('#dsrDailyRowsBody'), drill: !!d && !!d.querySelector('#dsrDrillBody'), filled: (d && d.querySelector('#dsrTargetTableBody').textContent || '').includes('Rajesh Kumar') }; })()`);
  check('"Detailed daily records" keeps the target scorecard, date-wise rows and drill-down, filled for the same team', det.inRoot && det.score && det.daily && det.drill && det.filled, JSON.stringify(det));
  check('the tracker has no calling controls and says calls are placed by the customer-facing teams', !info.calling && /placed by the customer-facing teams/.test(info.info), info.info);
  check('a script payload in a name is shown as text and does not run', await evaluate(`window.__ttXss === undefined && document.querySelector('section[aria-labelledby="ttActT"]').textContent.includes('<img')`));
  const f1 = await shot('team-tracker-1536.png');
  check('desktop screenshot written', fs.existsSync(f1), f1);

  // ---- follow-up list
  await evaluate(`document.querySelector('[data-fu="overdue"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog')`), 'follow-up dialog', 8000);
  const fu = await evaluate(`(() => ({ title: document.querySelector('.tp-dialog h2').textContent, rows: document.querySelectorAll('.tp-dialog tbody tr').length }))()`);
  check('"View" opens the overdue follow-ups with customer, type and owner', /Overdue/.test(fu.title) && fu.rows >= 1, JSON.stringify(fu));
  await evaluate(`document.querySelector('.tp-dialog [data-cancel]').click(); true`);

  // ---- set targets from the screen
  await evaluate(`document.getElementById('ttSetTargets').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('.tp-dialog input[name^="rev_"]').length === ${teamSize}`), 'targets dialog', 8000);
  const third = team[2][1];
  await evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); f.elements['rev_${third}'].value = '1000000'; f.elements['won_${third}'].value = '1'; f.requestSubmit(); return true; })()`);
  await waitFor(() => { const r = db.prepare('SELECT target_revenue FROM user_targets WHERE user_id = ? AND month = ?').get(third, month); return r && r.target_revenue === 1000000; }, 'target saved', 10000);
  await waitFor(() => evaluate(`[...document.querySelectorAll('section[aria-labelledby="ttTargetsT"] tbody tr')].some((tr) => tr.textContent.includes('Arjun M') && tr.textContent.includes('10,00,000'))`), 'table refreshed', 10000);
  check('Set targets saves a monthly revenue target and the table refreshes', true);
  check('no console errors or refused requests on the team tracker', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- drill-down
  await evaluate(`document.querySelector('[data-view-person]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-enquiries').classList.contains('active')`), 'enquiries', 10000);
  check('"View details" opens that Sales Engineer\'s enquiries', true);

  // ---- phone width
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await openTracker();
  await waitFor(() => evaluate(`document.querySelectorAll('#teamTrackerRoot .tt-kpi:not(.tt-skel)').length === 7`), 'tracker at 390', 20000);
  await new Promise((r) => setTimeout(r, 500));
  const fit = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('at 390 px the team tracker has no horizontal page scroll', fit.doc <= fit.vw, JSON.stringify(fit));
  const f2 = await shot('team-tracker-390.png');
  check('phone screenshot written', fs.existsSync(f2), f2);
  await cdp('Emulation.clearDeviceMetricsOverride');

  // ---- a Sales Engineer keeps the personal tracker
  await openAs(users.rajesh);
  await openTracker();
  await new Promise((r) => setTimeout(r, 1500));
  const se = await evaluate(`({ team: !!document.getElementById('teamTrackerRoot'), legacyVisible: !!document.getElementById('dsrKpiLeads') && getComputedStyle(document.getElementById('dsrKpiLeads').closest('.card')).display !== 'none' })`);
  check('a Sales Engineer still gets the personal tracker (not the team view)', !se.team && se.legacyVisible, JSON.stringify(se));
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
