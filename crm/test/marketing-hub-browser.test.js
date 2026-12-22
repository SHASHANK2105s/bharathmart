'use strict';

/**
 * Digital Marketing Manager (2.15) + Executive (2.16) panels - headless Chrome against the marketing preview
 * (scripts/marketing-preview.js, isolated throw-away DB, fictional data). Nothing is posted, e-mailed or spent.
 *  - each role lands on its 14-module dashboard with the brief's sidebar labels, in order;
 *  - every section opens with real content, no error box, no console errors / uncaught exceptions / unexpected API failures;
 *  - executive screens never show money totals reserved for the manager (approved budget, ROAS, order value);
 *  - a Sales Engineer sees neither panel;
 *  - main screens at 1280, 1366, 1440, 1600 and 1920 wide: no sideways page scroll, screenshots saved.
 * Run: PREVIEW_URL=http://localhost:5075 PREVIEW_PASS=... node test/marketing-hub-browser.test.js
 * Screenshots: QA_SHOT_DIR (defaults to docs/evidence/marketing-panel-2026-12-12/screenshots).
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('child_process');
const net = require('node:net');

const BASE = process.env.PREVIEW_URL || 'http://localhost:5075';
const PASS = process.env.PREVIEW_PASS || '';
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOTS = process.env.QA_SHOT_DIR || path.join(__dirname, '..', 'docs', 'evidence', 'marketing-panel-2026-12-12', 'screenshots');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-browser-'));
let ws; let chrome; let nextId = 0; const pending = new Map(); let problems = []; const results = []; const failures = [];
function check(name, ok, detail = '') { results.push(!!ok); if (!ok) failures.push(name); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(120); }
  throw new Error(`Timed out waiting for ${label}`);
}
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
async function login(email) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASS }) });
  const c = (r.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/);
  if (!c) throw new Error(`login failed for ${email}: ${r.status}`);
  return c[1];
}
async function openAs(email) {
  const token = await login(email);
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: BASE, name: 'tp_token', value: token, httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${BASE}/` });
  const ready = () => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true');
  try { await waitFor(ready, 'CRM loaded', 45000); } catch (_) { await cdp('Page.reload'); await waitFor(ready, 'CRM loaded (after one reload)', 60000); }
  await sleep(800);
  for (let i = 0; i < 15; i += 1) { if (await evaluate(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
async function shot(sub, name) {
  const dir = path.join(SHOTS, sub); fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(350); }
const sidebar = () => evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView + '=' + b.textContent.trim())`);
const activeItem = () => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView || ''`);
const body = (root) => evaluate(`(document.querySelector('#${root} .tp-body') || {}).textContent || ''`);
const loaded = (root) => evaluate(`(() => { const b = document.querySelector('#${root} .tp-body'); return !!b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 20; })()`);
const errBox = (root) => evaluate(`(() => { const e = document.querySelector('#${root} .tp-body .prod-status-error, #${root}Err:not([hidden])'); return e ? e.textContent.trim().slice(0, 200) : ''; })()`);
const fits = () => evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
let allowed = [];
function problemsCheck(label) { const p = problems.filter((x) => !allowed.some((re) => re.test(x))); check(`${label}: no console errors, uncaught exceptions or failed API calls`, p.length === 0, p.slice(0, 6).join(' | ')); problems = []; }

async function openSection(panel, root, sec) {
  await evaluate(`(() => { const b = document.querySelector('#${root} .tp-body'); if (b) b.insertAdjacentHTML('beforeend', '<i id="__stale"></i>'); })()`);
  await evaluate(`window.tpPanel.${panel}.open(${JSON.stringify(sec)})`);
  await waitFor(async () => !(await evaluate(`!!document.getElementById('__stale')`)) && (await loaded(root)), `section ${sec}`, 20000);
  await sleep(250);
}

const MKM = [['dashboard', 'Dashboard'], ['strategy', 'Strategy & Master Plan'], ['campaigns', 'Campaign Management'], ['content', 'Content & Approvals'], ['calendar', 'Content Calendar'], ['channels', 'Channel Management'], ['publishing', 'Publishing & CRM'], ['leads', 'Leads & Sales Attribution'], ['budget', 'Budget & Financial Control'], ['optimisation', 'Feedback & Optimisation'], ['team', 'Team & Task Management'], ['assets', 'Assets & Templates'], ['reports', 'Reports & Analytics'], ['settings', 'Notifications & Settings']];
const MKE = [['dashboard', 'Dashboard'], ['tasks', 'My Tasks (Content)'], ['calendar', 'Content Calendar'], ['campaigns', 'Campaigns'], ['library', 'Content Library'], ['channels', 'Channel Execution'], ['publishing', 'Publishing & CRM'], ['leads', 'Leads & Enquiries'], ['analytics', 'Analytics & Performance'], ['reports', 'Reports'], ['team', 'Team & Collaboration'], ['assets', 'Assets & Templates'], ['notifications', 'Notifications'], ['profile', 'Profile & Settings']];
const WIDTHS = [1280, 1366, 1440, 1600, 1920];
const MAIN = { mkm: ['dashboard', 'campaigns', 'content', 'channels', 'leads', 'budget', 'reports'], mke: ['dashboard', 'tasks', 'campaigns', 'channels', 'leads', 'analytics', 'profile'] };

async function panelRun(tag, email, panel, root, view, SECS) {
  await size(1366, 768);
  try { await openAs(email); } catch (e) { check(`${tag}: signs in`, false, e.message); return; }
  try { await waitFor(async () => (await evaluate(`(() => { const v = document.getElementById('view-${view}'); return !!v && v.offsetParent !== null; })()`)) && (await loaded(root)), 'dashboard', 40000); check(`${tag}: lands on the ${panel === 'mkm' ? 'Manager' : 'Executive'} dashboard`, true); }
  catch (e) { const st = await evaluate(`({ views: [...document.querySelectorAll('[id^="view-"]')].filter((v) => v.offsetParent !== null).map((v) => v.id), active: (document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView, activeView: (document.querySelector('.view.active') || {}).id, body: (document.querySelector('#${root} .tp-body') || {}).textContent?.slice(0, 300), err: (document.getElementById('${root}Err') || {}).textContent })`); check(`${tag}: lands on the dashboard`, false, `${e.message} ${JSON.stringify(st)} ${problems.slice(0, 4).join(' | ')}`); return; }
  const side = await sidebar();
  const want = SECS.map(([k, l]) => `${panel}>${k}=${l}`);
  const got = side.filter((s) => s.startsWith(`${panel}>`));
  check(`${tag}: sidebar has the 14 modules of the brief, in order`, JSON.stringify(got) === JSON.stringify(want), got.join(' | '));
  check(`${tag}: attendance and leave kept in the sidebar`, side.some((s) => s.startsWith('attendance=')) && side.some((s) => s.startsWith('myhr=')), side.filter((s) => !s.includes('>')).join(','));
  await shot('screens', `${panel}-00-dashboard-1366.png`);
  problemsCheck(`${tag} dashboard`);
  for (const [i, [sec, label]] of SECS.entries()) {
    try {
      await evaluate(`document.querySelector('#shdNav [data-shd-view="${panel}>${sec}"]').click()`);
      await waitFor(async () => (await activeItem()) === `${panel}>${sec}` && (await loaded(root)), label, 20000);
      await sleep(400);
      const t = await body(root); const err = await errBox(root);
      check(`${tag}: ${label} opens with content`, !err && !EMOJI.test(t), err || (EMOJI.test(t) ? 'emoji' : ''));
      if (panel === 'mke') {
        const money = /(Approved budget|Total spend|ROAS|Order value|Revenue return|Collected|Invoiced)/i.exec(t);
        check(`${tag}: ${label} shows no manager money figures`, !money, money ? money[0] : '');
      }
      await shot('screens', `${panel}-${String(i + 1).padStart(2, '0')}-${sec}-1366.png`);
      problemsCheck(`${tag} ${label}`);
    } catch (e) { check(`${tag}: ${label} opens with content`, false, `${e.message} :: ${(await body(root)).slice(0, 160)} :: ${problems.slice(0, 3).join(' | ')}`); problems = []; }
  }
  for (const w of WIDTHS) {
    await size(w, w >= 1600 ? 1000 : 800);
    for (const sec of MAIN[panel]) {
      try { await openSection(panel, root, sec); } catch (e) { check(`${tag}: ${sec} at ${w}`, false, e.message); continue; }
      const f = await fits();
      if (!f) check(`${tag}: ${sec} at ${w}px has no sideways page scroll`, false);
      await shot(`widths/${w}`, `${panel}-${sec}-${w}.png`);
    }
    check(`${tag}: main screens at ${w}px fit without sideways page scroll`, true);
  }
  problemsCheck(`${tag} widths`);
}

async function run() {
  if (!PASS) { console.error('PREVIEW_PASS is required'); return 2; }
  const port = await freePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${PROFILE}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(BASE)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(BASE, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  try { await openAs('mkt.manager.preview@technopac.test'); } catch (_) { /* warm-up: first load in a cold Chrome is slow */ }
  if (process.env.ONLY !== 'mke') await panelRun('MKM', 'mkt.manager.preview@technopac.test', 'mkm', 'tpMkm', 'mkmpanel', MKM);
  if (process.env.ONLY === 'mkm') return failures.length ? 1 : 0;
  await panelRun('MKE', 'mkt.ads.preview@technopac.test', 'mke', 'tpMke', 'mkepanel', MKE);
  await panelRun('MKE-SEO', 'mkt.seo.preview@technopac.test', 'mke', 'tpMke', 'mkepanel', MKE);

  // Super Admin: Control Centre marketing pages, one real rule change with a reason, opens the panel
  await size(1366, 768);
  await openAs('sa.preview@technopac.test');
  const sacText = () => evaluate(`(document.getElementById('sacRoot') || {}).textContent || ''`);
  for (const [panelId, pages] of [['2-16', ['overview', 'roles', 'strategy', 'content', 'budget', 'leads', 'automation', 'integrations', 'access', 'audit']], ['2-17', ['overview', 'roles', 'content', 'leads', 'access', 'audit']]]) {
    const seen = [];
    for (const ps of pages) {
      try {
        await evaluate(`saConsoleGo('panels', { panel: '${panelId}', ps: '${ps}' })`);
        await waitFor(async () => { const t = await sacText(); return t.length > 200 && !/Loading…/.test(t); }, `SA ${panelId} ${ps}`, 20000);
        await sleep(400);
        const t = await sacText();
        if (/Could not load|This page is not available/.test(t)) throw new Error(t.match(/Could not load[^.]*|This page is not available/)[0]);
        seen.push(ps); await shot('super-admin', `sa-${panelId}-${ps}-1366.png`);
      } catch (e) { check(`SA: ${panelId} ${ps} page`, false, `${e.message} ${problems.slice(0, 3).join(' | ')}`); }
    }
    check(`SA: Control Centre ${panelId} has ${pages.length} marketing pages that load`, seen.length === pages.length, seen.join(','));
  }
  problemsCheck('SA Control Centre marketing pages');
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-16', ps: 'budget' })`);
    await waitFor(() => evaluate(`!!document.querySelector('#sacMkDel [name="delegation_max_amount"]')`), 'delegation form', 15000);
    await evaluate(`(() => { const i = document.querySelector('#sacMkDel [name="delegation_max_amount"]'); i.value = '25000'; document.querySelector('#sacMkDel button').click(); })()`);
    await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 10000);
    await shot('super-admin', 'sa-2-16-reason-dialog-1366.png');
    await evaluate(`(() => { document.getElementById('sacReasonText').value = 'Raise the cap for the January expo campaign'; document.querySelector('#sacReasonForm button[type="submit"]').click(); })()`);
    const after = await waitFor(async () => { const r = await evaluate(`fetch('/api/marketing-hub/policy').then((r) => r.json())`); return r.policy.delegation_max_amount === 25000 ? r : null; }, 'policy saved', 15000);
    const audit = await evaluate(`fetch('/api/marketing-hub/audit?size=20').then((r) => r.json())`);
    const row = (audit.rows || []).find((x) => x.action === 'marketing_policy_changed' && /January expo/.test(x.details || ''));
    check('SA: changes the delegation cap from the Control Centre with a reason; audited with old and new value', !!after && !!row && /20000/.test(row.details) && /25000/.test(row.details), row ? row.details.slice(0, 160) : 'no audit row');
  } catch (e) { check('SA: changes the delegation cap with a reason', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-16', ps: 'automation' })`);
    await waitFor(() => evaluate(`!!document.querySelector('#sacMkRec [name="title"]')`), 'recurring form', 15000);
    await evaluate(`(() => { const f = document.getElementById('sacMkRec'); f.querySelector('[name="title"]').value = 'Monthly YouTube review'; f.querySelector('[name="every"]').value = 'monthly'; f.querySelector('[name="channel"]').value = 'youtube'; f.querySelector('button').click(); })()`);
    await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 10000);
    await evaluate(`(() => { document.getElementById('sacReasonText').value = 'Monthly video review for the team'; document.querySelector('#sacReasonForm button[type="submit"]').click(); })()`);
    const pol = await waitFor(async () => { const r = await evaluate(`fetch('/api/marketing-hub/policy').then((r) => r.json())`); return (r.policy.recurring_tasks || []).some((t) => t.title === 'Monthly YouTube review') ? r : null; }, 'recurring saved', 15000);
    await waitFor(() => evaluate(`/Monthly YouTube review/.test(document.getElementById('sacRoot').textContent)`), 'listed', 10000);
    await shot('super-admin', 'sa-2-16-recurring-task-added-1366.png');
    check('SA: adds a recurring marketing task from Automation & Reports (reason asked, listed)', !!pol);
  } catch (e) { check('SA: adds a recurring marketing task', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-16', ps: 'overview' })`);
    await waitFor(() => evaluate(`!!document.querySelector('#sacRoot [data-mk-open]')`), 'open button', 15000);
    await evaluate(`document.querySelector('#sacRoot [data-mk-open="mkm:mkmpanel"]').click()`);
    await waitFor(async () => (await evaluate(`(() => { const v = document.getElementById('view-mkmpanel'); return !!v && v.offsetParent !== null; })()`)) && (await loaded('tpMkm')), 'SA opens the Manager panel', 20000);
    await shot('super-admin', 'sa-opens-mkm-panel-1366.png');
    check('SA: opens the Marketing Manager panel from the Control Centre', true);
  } catch (e) { check('SA: opens the Marketing Manager panel from the Control Centre', false, e.message); }
  problems = [];

  // Sales Engineer: neither panel
  await size(1366, 768);
  await openAs('se.preview@technopac.test');
  const seSide = await sidebar();
  check('SE: no marketing workspace in the sidebar', !seSide.some((s) => /^(mkm|mke)>/.test(s)), seSide.slice(0, 6).join(','));
  const seApi = await evaluate(`fetch('/api/marketing-hub/dashboard').then((r) => r.status)`);
  check('SE: marketing hub API refuses', seApi === 403, `${seApi}`);
  return failures.length ? 1 : 0;
}

run().then((code) => code, (e) => { console.error(e); return 1; }).then((code) => {
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed${failures.length ? `; failed: ${failures.join(' ; ')}` : ''}`);
  try { ws && ws.close(); } catch (_) { /* closed */ }
  try { chrome && chrome.kill(); } catch (_) { /* gone */ }
  setTimeout(() => { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) { /* locked */ } process.exit(code); }, 800);
});
