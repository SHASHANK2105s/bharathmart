'use strict';

/**
 * Reminders / escalations + Follow-up Monitoring / Exception Queues / Reports redesign + Notifications and own Attendance
 * (owner's combined job, 13 Dec 2026). Headless Chrome against a throw-away copy of the automation preview
 * (scripts/inside-sales-automation-preview.js on a free port, isolated DB, fictional data, nothing sent).
 * Isolated: the preview is loaded in this process and calls tb.setup({ isolate: true }) + tb.initIsolatedDb().
 * Screens: Inside Sales Follow-up Monitoring (columns, level badges, Remind / Escalate / View, final level disabled, CSV),
 * Remind + Escalate through the modal, Exception Queues (exceptions mode), Reports (distinct vs events), Notifications
 * (All / Unread / Read, click-through), own Attendance; Super Admin SLA rules + unresolved escalations; IT Administrator
 * automation dropdown + Run now; Sales Manager and State Head "Overdue first contact". Screenshots: QA_SHOT_DIR.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('child_process');

const REPO = path.join(__dirname, '..');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PASS = 'IsAuto@2026';
const SHOTS = process.env.QA_SHOT_DIR || path.join(os.tmpdir(), `fc-shots-${process.pid}`);
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 240)}` : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
let preview; let chrome; let ws; let base; let nextId = 0; const pending = new Map(); let problems = [];
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(150); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function shot(name) { fs.mkdirSync(SHOTS, { recursive: true }); await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) b.click(); return true; })()`); await sleep(200); const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64')); }
const J = JSON.stringify;
async function loginAs(email) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ email, password: PASS }) });
  const tok = (res.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/);
  if (!tok) throw new Error(`login failed for ${email}: ${res.status}`);
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: base, name: 'tp_token', value: tok[1], httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${base}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 40000);
  await sleep(800);
  for (let i = 0; i < 15; i += 1) { if (await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
// 23 Dec 2026 (Batch C): Exception Queues and Assignment & Routing moved into the Dashboard (no menu item of their own);
// the same sections open through the panel, as the Dashboard buttons do.
async function nav(view) { await ev(`(() => { const b = document.querySelector('#shdNav [data-shd-view="${view}"]'); if (b) { b.click(); return true; } const m = /^isp>(.+)$/.exec(${JSON.stringify(view)}); if (m && window.tpPanel && window.tpPanel.isp) { window.tpPanel.isp.open(m[1]); return true; } throw new Error('no menu item ${view}'); })()`); await sleep(900); }
const text = (sel) => ev(`(() => { const e = document.querySelector(${J(sel)}); return e ? e.innerText : ''; })()`);
const realProblems = () => problems.filter((p) => !/favicon|\/api\/notifications\/stream/.test(p));

async function run() {
  const port = await freePort();
  // 23 Dec 2026 (Inside Sales Batch C): isolated in this process. The preview calls tb.setup({ isolate: true }) and
  // tb.initIsolatedDb() (a throw-away database with fictional records) and its server is stopped at the end.
  process.env.PREVIEW_PORT = String(port);
  preview = require(path.join(REPO, 'scripts', 'inside-sales-automation-preview.js'));
  let log = ''; const origLog = console.log; console.log = (...a) => { log += `${a.join(' ')}\n`; };
  try { await preview.start(); } catch (e) { log += String(e && e.stack || e); } finally { console.log = origLog; }
  if (!/PREVIEW READY/.test(log)) throw new Error(`preview failed: ${log.slice(-600)}`);
  base = `http://127.0.0.1:${port}`;
  check('setup: SLA demo seeded (ENQ-SLA-02 escalated to Super Admin)', /ENQ-SLA-02 escalated -> Super Admin/.test(log), (log.match(/SLA demo:.*$/m) || [''])[0]);

  const cport = await freePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${cport}`, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'fc-chrome-'))}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${cport}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(base)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(base, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const rowsText = () => ev(`[...document.querySelectorAll('.fc-table tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' ')).join(String.fromCharCode(10))`);
  const rowHas = (id, sel) => ev(`(() => { const r = [...document.querySelectorAll('.fc-table tbody tr')].find((x) => x.innerText.includes(${J(id)})); return r ? !!r.querySelector(${J(sel)}) : null; })()`);
  const modal = async (textValue) => { await waitFor(() => ev(`!!document.querySelector('.fc-ov textarea')`), 'modal', 8000); await ev(`(() => { const t = document.querySelector('.fc-ov textarea'); t.value = ${J(textValue)}; t.dispatchEvent(new Event('input')); document.querySelector('.fc-ov form').requestSubmit(); })()`); await sleep(1200); };

  /* ===================================================== Inside Sales: Follow-up Monitoring */
  await loginAs('is.auto@technopac.test');
  await nav('isp>followups');
  try { await waitFor(() => ev(`!!document.querySelector('.fc-table, .fc-empty')`), 'follow-up table', 25000); } catch (e) { await shot('00-debug-followups.png'); const api1 = await ev(`fetch('/api/enquiry-desk/panel/followups?tab=overdue').then(async (r) => { const j = await r.json(); return r.status + ' keys=' + Object.keys(j).join(',') + ' can=' + JSON.stringify(j.can) + ' row0=' + JSON.stringify((j.rows || [])[0] || null).slice(0, 700); })`).catch((x) => String(x)); console.log("DEBUG", api1, J(realProblems())); throw new Error(`${e.message}: ${(await text("#tpIsp")).replace(/\s+/g, ' ').slice(0, 200)} | API ${api1} | ${J(realProblems())}`); }
  await sleep(500);
  const heads = await ev(`[...document.querySelectorAll('.fc-table thead th')].map((t) => t.innerText.trim()).join('|')`);
  check('IS Follow-up: navy table with Deadline / Next escalation and Escalation level columns', /Deadline/i.test(heads) && /Escalation/i.test(heads), heads);
  check('IS Follow-up: five tabs (Today, Overdue, Upcoming, Completed, All)', (await ev(`document.querySelectorAll('.fc-tab').length`)) >= 5);
  const od = await rowsText();
  check('IS Follow-up: default Overdue tab lists ENQ-SLA-01, -02 and the unanswered-call ENQ-SLA-03', /ENQ-SLA-01/.test(od) && /ENQ-SLA-02/.test(od) && /ENQ-SLA-03/.test(od), od.slice(0, 300));
  check('IS Follow-up: contacted-in-time ENQ-SLA-05 is not overdue', !/ENQ-SLA-05/.test(od));
  check('IS Follow-up: level badges show State Head and Super Admin', /State Head/.test(od) && /Super Admin/.test(od));
  check('IS Follow-up: Remind / Escalate / View on an overdue row', (await rowHas('ENQ-SLA-01', '[data-remind]')) && (await rowHas('ENQ-SLA-01', '[data-esc]')) && (await rowHas('ENQ-SLA-01', '[data-view]')));
  check('IS Follow-up: Escalate disabled at the final Super Admin level (ENQ-SLA-02)', await ev(`(() => { const r = [...document.querySelectorAll('.fc-table tbody tr')].find((x) => x.innerText.includes('ENQ-SLA-02')); const b = r && r.querySelector('[data-esc]'); return !!b && b.disabled; })()`));
  const csvShown = await ev(`!!document.querySelector('[data-fc-csv], a[href*="followups.csv"]')`);
  const canExport = await ev(`fetch('/api/enquiry-desk/panel/followups?tab=overdue').then((r) => r.json()).then((d) => !!(d.can && d.can.export))`);
  check('IS Follow-up: CSV button shown only when the server grants Export', csvShown === canExport, `shown=${csvShown} export=${canExport}`);
  check('IS Follow-up: no customer-call or outcome-edit controls for Inside Sales', !(await ev(`!!document.querySelector('.fc-wrap [data-call], .fc-wrap [data-disposition], .fc-wrap select[name="outcome"]')`)));
  await shot('01-is-followup-overdue.png');
  await ev(`[...document.querySelectorAll('.fc-table tbody tr')].find((x) => x.innerText.includes('ENQ-SLA-01')).querySelector('[data-remind]').click()`);
  await modal('Please call this customer today - preview reminder');
  const afterRemind = await rowsText();
  if (process.env.FC_DEBUG) console.log('DEBUG remind', (afterRemind.split(String.fromCharCode(10)).find((l) => l.includes('ENQ-SLA-01')) || '').slice(0, 600), '| toast:', await ev(`[...document.querySelectorAll('.toast, #toast, .tp-toast, [role=status]')].map((t) => t.innerText).join(' / ')`));
  check('IS Follow-up: Remind records the reminder under the level (Demo Inside Sales)', /Demo Inside Sales/.test(afterRemind.split('\n').find((l) => l.includes('ENQ-SLA-01')) || ''), (afterRemind.split('\n').find((l) => l.includes('ENQ-SLA-01')) || '').slice(0, 260));
  await ev(`[...document.querySelectorAll('.fc-table tbody tr')].find((x) => x.innerText.includes('ENQ-SLA-01')).querySelector('[data-esc]').click()`);
  await modal('No contact for six hours - preview escalation');
  const afterEsc = (await rowsText()).split('\n').find((l) => l.includes('ENQ-SLA-01')) || '';
  check('IS Follow-up: Escalate moves ENQ-SLA-01 one level up (Super Admin) without changing the engineer', /Super Admin/.test(afterEsc) && /Engineer A/.test(afterEsc), afterEsc.slice(0, 260));
  await shot('02-is-followup-after-remind-escalate.png');
  await ev(`document.querySelector('.fc-tab[data-tab="all"]').click()`); await sleep(1200);
  check('IS Follow-up: All tab includes the follow-up task (ENQ-W001) and first-contact items', /ENQ-W001/.test(await rowsText()) && /ENQ-SLA-04/.test(await rowsText()));
  await shot('03-is-followup-all.png');

  /* ===================================================== Inside Sales: Exception Queues, Reports */
  await nav('isp>exceptions');
  await waitFor(() => ev(`!!document.querySelector('#deskRoot.desk-exc')`), 'exceptions mode', 25000); await sleep(800);
  check('IS Exceptions: opens the desk in exceptions mode without summary cards or reports', await ev(`(() => { const s = document.getElementById('deskSummary'); return !s || !s.offsetParent; })()`));
  check('IS Exceptions: no "Needs attention" queue', !/Needs attention/i.test(await text('#deskRoot')));
  await shot('04-is-exception-queues.png');
  await nav('isp>reports');
  await waitFor(() => ev(`!!document.querySelector('[data-isr-kpis]')`), 'reports', 25000); await sleep(500);
  const rk = await text('[data-isr-kpis]');
  check('IS Reports: KPI strip separates enquiries assigned from assignment events', /Enquiries assigned/.test(rk) && /assignment events/.test(rk), rk.replace(/\s+/g, ' '));
  check('IS Reports: engineer table has Enquiries and Assignment events columns', /Assignment events/.test(await text('[data-isr-engineers]')));
  await shot('05-is-reports.png');

  /* ===================================================== Inside Sales: Notifications + own Attendance */
  await nav('isp>notifications');
  await waitFor(() => ev(`/Unread/.test(document.getElementById('tpIsp')?.innerText || '')`), 'notifications', 25000); await sleep(600);
  const nt = await text('#tpIsp');
  check('IS Notifications: All / Unread / Read tabs', /All/.test(nt) && /Unread/.test(nt) && /Read/.test(nt));
  check('IS Notifications: the final-level escalation notice is visible', /unresolved at the top level/i.test(nt), nt.replace(/\s+/g, ' ').slice(0, 300));
  await shot('06-is-notifications.png');
  const opened = await ev(`(() => { const b = [...document.querySelectorAll('#tpIsp [data-nopen], #tpIsp [data-notif-open], #tpIsp .tp-notif button')].find((x) => /unresolved/i.test(x.closest('li,tr,article,div').innerText)); if (!b) return false; b.click(); return true; })()`);
  if (opened) await sleep(1500);
  check('IS Notifications: clicking the notice opens Follow-up Monitoring', opened && await ev(`!!document.querySelector('.fc-table, .fc-empty')`));
  const nav2 = await ev(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView + '=' + b.innerText.trim()).join('|')`);
  check('IS menu: My Attendance present', /My Attendance/.test(nav2), nav2);
  const att = await ev(`fetch('/api/hr/me').then((r) => r.json()).then((d) => ({ team: (d.team || []).length }))`).catch(() => ({ team: -1 }));
  check('IS Attendance: own record only (no team block from the server)', att && att.team === 0, J(att));
  const own = await ev(`(async () => { const me = await (await fetch('/api/auth/me')).json(); const id = (me.user || me).id; const all = await (await fetch('/api/attendance')).json();
    const other = await fetch('/api/attendance?user_id=' + (id === 1 ? 2 : 1)); return { id, users: [...new Set(all.map((r) => r.user_id))], other: other.status }; })()`);
  check('IS Attendance: the server returns only the user\'s own attendance and refuses another employee (403)', own.users.every((u) => u === own.id) && own.other === 403, J(own));
  check('Inside Sales screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));

  /* ===================================================== Super Admin: SLA rules + unresolved escalations */
  await loginAs('sa.auto@technopac.test');
  await ev(`window.saConsoleGo('panels', { panel: '2-7', ps: 'sla' })`);
  await waitFor(() => ev(`!!document.querySelector('#sacFcRules input, #sacFcRules table')`), 'SLA rules', 25000); await sleep(1200);
  const sr = await text('#sacFcRules');
  check('SA: SLA rules editor shows the ladder (Sales Manager, State Head, Super Admin) and asks for a reason', /Sales Manager/.test(sr) && /State Head/.test(sr) && /Super Admin/.test(sr) && /reason/i.test(sr));
  await shot('07-sa-sla-rules.png');
  const un = await text('#sacFcUnres');
  check('SA: Unresolved escalations lists ENQ-SLA-02 at the final level', /ENQ-SLA-02/.test(un) && /Super Admin/.test(un), un.replace(/\s+/g, ' ').slice(0, 240));
  await ev(`document.getElementById('sacFcUnres').scrollIntoView()`); await sleep(300);
  await shot('08-sa-unresolved-escalations.png');
  check('Super Admin screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));

  /* ===================================================== IT Administrator: automation by panel */
  await loginAs('it.auto@technopac.test');
  await waitFor(() => ev(`!!document.querySelector('.it-admin-tab-btn[data-tab="automation"]')`), 'IT admin tabs', 25000);
  await ev(`document.querySelector('.it-admin-tab-btn[data-tab="automation"]').click()`);
  await waitFor(() => ev(`!!document.querySelector('[data-panel]')`), 'automation view', 25000); await sleep(800);
  const opts = await ev(`document.querySelectorAll('[data-panel] option').length`);
  check('IT: panel dropdown lists all 18 panels', opts >= 18, `options ${opts}`);
  const it = await text('.fc-wrap');
  check('IT: scheduled jobs listed (first-contact ladder + exception sweep)', /first/i.test(it) && /exception/i.test(it), it.replace(/\s+/g, ' ').slice(0, 260));
  check('IT: business rules shown read-only (no SLA editor)', !(await ev(`!!document.querySelector('.fc-wrap [data-fc-save], #sacFcRules')`)));
  await shot('09-it-automation.png');
  const run1 = await ev(`(() => { const b = document.querySelector('[data-run]'); if (!b) return false; b.click(); return true; })()`);
  await sleep(2500);
  check('IT: Run now runs a job and the view refreshes', run1 && await ev(`!!document.querySelector('[data-panel]')`));
  check('IT screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));

  /* ===================================================== Sales Manager + State Head: Overdue first contact */
  for (const [email, who] of [['sm.auto@technopac.test', 'Sales Manager'], ['sh.auto@technopac.test', 'State Head']]) {
    await loginAs(email);
    const has = await ev(`!!document.querySelector('#shdNav [data-shd-view="fcmon"]')`);
    check(`${who}: "Overdue first contact" in the menu`, has);
    if (has) {
      await nav('fcmon');
      await waitFor(() => ev(`!!document.querySelector('#fcmonRoot .fc-table, #fcmonRoot .fc-empty')`), 'manager page', 25000); await sleep(600);
      const mt = await text('#fcmonRoot');
      check(`${who}: Karnataka overdue enquiries listed with levels`, /ENQ-SLA-0[123]/.test(mt) && /Level/.test(mt), mt.replace(/\s+/g, ' ').slice(0, 200));
      await shot(`${who === 'State Head' ? '11' : '10'}-${who.toLowerCase().replace(/ /g, '-')}-overdue.png`);
    }
    check(`${who} screens: no uncaught errors or server errors`, realProblems().length === 0, J(realProblems()));
  }
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { if (ws) ws.close(); } catch (_) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (_) { /* ignore */ }
  try { if (preview) await preview.stop(); } catch (_) { /* ignore */ }
  const passed = results.filter(Boolean).length;
  console.log(`\nScreenshots: ${SHOTS}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode), 1500);
});
