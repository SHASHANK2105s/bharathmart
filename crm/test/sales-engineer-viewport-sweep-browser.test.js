'use strict';

/**
 * SP-23: desktop / tablet / mobile usability sweep of every Sales Engineer navigation view
 * (headless Chrome over CDP). For each view at 1440x950, 1024x768 and 390x844: the view opens,
 * the page has no horizontal overflow, and there are no console errors, uncaught exceptions or
 * failed requests. Seeds a little real data so tables are not all empty states.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-viewport-sweep', isolate: true });

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
let where = 'setup';
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 950, mobile: false },
  { name: 'tablet', width: 1024, height: 768, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
];

async function run() {
  const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,assigned_at,created_at)
    VALUES ('ENQ-VP-1','Viewport Customer','Viewport Foods Private Limited (Long Company Name For Wrapping)','9876505001','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?,?)`).run(users.rajesh, now, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD, portal: 'crm' }) });
  const cookie = (login.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${cookie}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  await fetch(`${server.baseUrl}/api/quotations`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${cookie}` },
    body: JSON.stringify({ lead_id: 'ENQ-VP-1', item: 'VP-LINE', items: [{ item_name: 'Viewport Rotary Filling And Sealing Machine With Extra Long Name', quantity: 1, unit_price: 250000 }], valid_till: '2099-12-31' }) });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`[${where}] ${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`[${where}] uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`[${where}] ${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: cookie, httpOnly: true, sameSite: 'Lax' });

  const overflowReport = [];
  const openFailures = [];
  for (const vp of VIEWPORTS) {
    where = `${vp.name}:load`;
    await cdp('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile });
    await cdp('Page.navigate', { url: `${server.baseUrl}/` });
    await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
    await waitFor(() => evaluate(`document.getElementById('appShell')?.classList.contains('se-workspace')`), 'Sales Engineer workspace', 20000);
    await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'attendance state', 20000);
    const views = await evaluate(`[...new Set([...document.querySelectorAll('.nav-item[data-view]')].filter((b) => getComputedStyle(b).display !== 'none' && b.offsetParent !== null).map((b) => b.dataset.view))]`);
    if (vp.name === 'desktop') {
      const rewardsNav = await evaluate(`(() => {
        const button = document.querySelector('#seNavList .nav-item[data-view="rewards"]');
        return {
          found: Boolean(button),
          display: button ? getComputedStyle(button).display : null,
          parentDisplay: button?.parentElement ? getComputedStyle(button.parentElement).display : null,
          offsetParent: Boolean(button?.offsetParent),
          title: button?.title
        };
      })()`);
      // Owner, 16 Nov 2026 ("only the necessary"): Rewards left the Sales Engineer menu; the screen itself is unchanged.
      check('Rewards is not in the Sales Engineer rail (simplified menu) but the screen still exists',
        rewardsNav.found && rewardsNav.display === 'none' && !rewardsNav.offsetParent,
        JSON.stringify(rewardsNav));
    }
    if (vp.name === 'desktop') console.log(`[info] Sales Engineer navigation views: ${JSON.stringify(views)}`);
    for (const view of views) {
      where = `${vp.name}:${view}`;
      await evaluate(`(document.querySelector('#seNavList .nav-item[data-view="${view}"]') || document.querySelector('.nav-item[data-view="${view}"]')).click()`);
      let opened = true;
      try { await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-${view}'`), `view ${view}`, 8000); } catch (_) { opened = false; openFailures.push(`${vp.name}:${view}`); }
      await new Promise((r) => setTimeout(r, 600)); // let async renders settle
      if (vp.name === 'desktop' && view === 'rewards') {
        const rewards = await evaluate(`({
          title: document.querySelector('#view-rewards .topbar h1')?.textContent,
          leaderboardHidden: getComputedStyle(document.getElementById('rewardsLeaderboardCard')).display === 'none'
        })`);
        check('Sales Engineer Rewards shows personal recognition without a misleading company leaderboard',
          rewards.title === 'My Rewards & Recognition' && rewards.leaderboardHidden, JSON.stringify(rewards));
      }
      if (view === 'expenses') {
        // 1 Dec 2026 (simple Expenses): one strip (waiting / approved / rejected / advance) above the claims; the route
        // plan and the month summary are for managers.
        await waitFor(() => evaluate(`!!document.querySelector('#view-expenses .exp-strip')`), 'expense strip', 8000).catch(() => {});
        const summary = await evaluate(`({
          strip: document.querySelector('#view-expenses .exp-strip')?.innerText || '',
          paneVisible: getComputedStyle(document.getElementById('expPaneClaims')).display !== 'none',
          routeHidden: getComputedStyle(document.getElementById('expPaneRoute')).display === 'none',
          monthHidden: getComputedStyle(document.getElementById('expMonthCard')).display === 'none'
        })`);
        check(`${vp.width}px Sales Engineer Expenses shows the summary strip and the claims (route plan / month summary hidden)`,
          summary.paneVisible && summary.routeHidden && summary.monthHidden
            && /Waiting for approval/.test(summary.strip) && /Approved in/.test(summary.strip) && /Rejected in/.test(summary.strip) && /Advance/.test(summary.strip),
          JSON.stringify({ ...summary, consoleNetworkProblems: problems }));
      }
      const o = await evaluate(`({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
      if (opened && o.sw > o.cw + 1) overflowReport.push(`${vp.name}:${view} (${o.sw}>${o.cw})`);
    }
    check(`${vp.name} (${vp.width}px): every Sales Engineer view opens`, openFailures.filter((f) => f.startsWith(vp.name)).length === 0 && views.length > 0, `views=${views.length} failed=${JSON.stringify(openFailures.filter((f) => f.startsWith(vp.name)))}`);
    check(`${vp.name} (${vp.width}px): no horizontal page overflow on any view`, overflowReport.filter((f) => f.startsWith(vp.name)).length === 0, JSON.stringify(overflowReport.filter((f) => f.startsWith(vp.name))));
  }

  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings, uncaught exceptions or failed requests across all views and widths', problems.length === 0, `${problems.length}`);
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
