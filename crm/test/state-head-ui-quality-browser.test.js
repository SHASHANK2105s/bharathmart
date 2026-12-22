'use strict';

/**
 * State Head UI quality guard (24 Oct 2026 screen audit): with the DEMO data, at a 1366x768 laptop and a 390px phone.
 * Fails when a page scrolls sideways, a main table is wider than its card at laptop width (columns hidden), the KPI
 * tiles wrap onto a second row, a tab is hidden off the edge, the Quotations details drawer opens by itself, the
 * enquiry pop-up shows the call tab to a manager, the menu foot duplicates the header, or the phone header overlaps.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn, spawnSync } = require('child_process');
const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'state-head-ui-quality-browser', isolate: true, stableMonthClock: true });

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db } = tb.initIsolatedDb();
const ROOT = path.join(__dirname, '..');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const runScript = (file) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', file)], { env: { ...process.env, DATABASE_PATH: db.name, DB_PATH: db.name, NODE_ENV: 'development' }, encoding: 'utf8', cwd: ROOT });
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
async function waitFor(fn, label, timeout = 25000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nav = (label) => evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === '${label}').click(); true`);
// Layout facts for one screen: page scroll, main tables wider than their card, tiles per row, tabs off the edge.
const LAYOUT = (tiles, tabs, tables) => `(() => {
  const vw = innerWidth; const vis = (el) => el && el.offsetParent !== null;
  const t = [...document.querySelectorAll('${tiles}')].filter(vis); const rows = new Set(t.map((x) => Math.round(x.getBoundingClientRect().top)));
  const tabEls = [...document.querySelectorAll('${tabs}')].filter(vis);
  const hiddenTabs = tabEls.filter((b) => { const r = b.getBoundingClientRect(); const c = b.parentElement.getBoundingClientRect(); return r.right > c.right + 1 || r.left < c.left - 1; }).map((b) => b.textContent.trim());
  const cut = [...document.querySelectorAll('${tables}')].filter(vis).filter((tb) => tb.scrollWidth > tb.parentElement.clientWidth + 2).map((tb) => tb.scrollWidth + '>' + tb.parentElement.clientWidth + ' ' + ((tb.closest('section,.card') || {}).querySelector?.('h2,h3')?.textContent || '').trim().slice(0, 40) + ' [' + [...tb.querySelectorAll('thead th')].filter((h) => h.offsetParent).map((h) => h.textContent.trim()).join('/') + ']');
  return { pageScroll: document.documentElement.scrollWidth > vw + 1, tiles: t.length, tileRows: rows.size, hiddenTabs, cut };
})()`;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/lead-duplicates').ensureSchema();
  require('../services/collections').verificationQueue(() => false);
  runScript('create-test-accounts.js'); runScript('seed-demo-data.js');
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `${server.baseUrl}/statehead` });
  await waitFor(() => evaluate(`typeof document.getElementById('loginBtn')?.onclick === 'function'`), 'login form', 30000);
  await evaluate(`document.getElementById('li_email').value = 'statehead@technopac.test'; document.getElementById('li_password').value = 'Test@1234'; document.getElementById('loginBtn').click(); true`);
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'app', 40000);
  await sleep(600); problems = [];

  // ---- 1366 laptop
  const chrome1 = await evaluate(`({ header: Math.round(document.querySelector('.slds-global-header').getBoundingClientRect().left), railTop: Math.round(document.querySelector('.slds-nav-rail').getBoundingClientRect().top), foot: getComputedStyle(document.querySelector('.slds-rail-bottom')).display })`);
  check('1366: header full width, menu below it, no duplicate avatar / exit icon at the menu foot', chrome1.header === 0 && chrome1.railTop >= 49 && chrome1.foot === 'none', JSON.stringify(chrome1));
  const screens = [
    ['Home', `document.querySelectorAll('#shDashRoot .shd-kpi:not(.shd-skel)').length === 6`, '#shDashRoot .shd-kpi', '#shdNoTabs', '#shDashRoot .shd-table', 1],
    ['Tracker', `document.querySelectorAll('#shtMain tbody tr').length > 0`, '#shtKpis .sht-kpi', '#shtMain .sht-tab', '#shtMain .sht-table', 1],
    ['Enquiries', `document.querySelectorAll('#sheMain tbody tr').length > 0`, '#sheKpis .she-kpi', '#sheMain .she-tab', '#sheMain .she-table', 1],
    ['Quotations', `document.querySelectorAll('#shqMain tbody tr[data-qid]').length > 0`, '#shqMain .shq-kpi', '#shqMain .shq-tab', '#shqMain .shq-table', 1],
    ['Customers', `document.querySelectorAll('#shxBody tbody tr').length > 0`, '#shxBody .she-kpi', '#shxNoTabs', '#shxBody .she-table', 1],
    ['Orders', `document.querySelectorAll('#shxBody tbody tr').length > 0`, '#shxBody .she-kpi', '#shxNoTabs', '#shxBody .she-table', 1],
    ['Workforce', `document.querySelectorAll('#shxBody tbody tr').length > 0`, '#shxBody .she-kpi', '#shxRoot .shx-seg button', '#shxBody .she-table', 1],
  ];
  for (const [label, ready, tiles, tabSel, tables, maxRows] of screens) {
    await nav(label); await waitFor(() => evaluate(ready), label);
    await sleep(500);
    const L = await evaluate(LAYOUT(tiles, tabSel, tables));
    check(`1366 ${label}: no sideways scroll, KPI tiles on one row, no tab off the edge, no table wider than its card`, !L.pageScroll && L.tileRows <= maxRows && L.hiddenTabs.length === 0 && L.cut.length === 0, JSON.stringify(L));
  }
  // Quotations drawer: closed on load, opens from View, closes with x.
  await nav('Quotations'); await waitFor(() => evaluate(`!!document.querySelector('#shqMain [data-open]') && !!document.querySelector('#shqPanel .shq-panel-qt')`), 'quotes');
  const closed = await evaluate(`(() => { const r = document.getElementById('shqPanel').getBoundingClientRect(); return r.left >= innerWidth - 2 || getComputedStyle(document.getElementById('shqPanel')).visibility === 'hidden'; })()`);
  await evaluate(`document.querySelector('#shqMain button[data-open]').click(); true`);
  await sleep(500);
  const opened = await evaluate(`(() => { const r = document.getElementById('shqPanel').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left < innerWidth - 200 && getComputedStyle(document.getElementById('shqPanel')).visibility === 'visible'; })()`);
  await waitFor(() => evaluate(`!!document.getElementById('shqPanelClose')`), 'close button');
  await evaluate(`document.getElementById('shqPanelClose').click(); true`); await sleep(400);
  const closedAgain = await evaluate(`getComputedStyle(document.getElementById('shqPanel')).visibility === 'hidden'`);
  check('1366 Quotations: the details drawer is closed on load, opens from View and closes with x', closed && opened && closedAgain, JSON.stringify({ closed, opened, closedAgain }));
  // Enquiry pop-up for a manager: no call tab, opens on Activity History.
  await nav('Enquiries'); await waitFor(() => evaluate(`!!document.querySelector('#sheMain [data-view-lead]')`), 'enq rows');
  await evaluate(`document.querySelector('#sheMain [data-view-lead]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('modalLeadActions')?.classList.contains('active') || getComputedStyle(document.getElementById('modalLeadActions') || document.body).display !== 'none'`), 'lead pop-up');
  await sleep(500);
  const la = await evaluate(`({ callTab: getComputedStyle(document.querySelector('#la_tabs [data-tab="overview"]')).display, active: document.querySelector('#la_tabs .active')?.dataset.tab })`);
  check('1366: the enquiry pop-up hides "Log Call Outcome" for the State Head and opens on Activity History', la.callTab === 'none' && la.active === 'timeline', JSON.stringify(la));
  await evaluate(`typeof closeModal === 'function' && closeModal('modalLeadActions'); true`);
  check('1366: no console errors or refused requests across the screens', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- 390 phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await nav('Home'); await sleep(1500);
  const head = await evaluate(`(() => { const ids = ['sldsNotifBtn', 'newEnquiryBtn']; const els = [...document.querySelectorAll('.slds-global-header button, .slds-global-header a, .slds-global-header input')].filter((e) => e.offsetParent !== null);
    let overlaps = 0; for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { if (els[i].contains(els[j]) || els[j].contains(els[i])) continue; const a = els[i].getBoundingClientRect(); const b = els[j].getBoundingClientRect(); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) overlaps++; }
    return { overlaps, search: getComputedStyle(document.querySelector('.slds-search-box-wrap')).display, page: document.documentElement.scrollWidth <= innerWidth + 1 }; })()`);
  check('390: the phone header has no overlapping items and no sideways scroll', head.overlaps === 0 && head.search === 'none' && head.page, JSON.stringify(head));
  for (const [label, ready] of [['Enquiries', `document.querySelectorAll('#sheMain tbody tr').length > 0`], ['Quotations', `document.querySelectorAll('#shqMain tbody tr[data-qid]').length > 0`], ['Workforce', `document.querySelectorAll('#shxBody tbody tr').length > 0`]]) {
    await nav(label); await waitFor(() => evaluate(ready), label); await sleep(400);
    const p = await evaluate(`({ page: document.documentElement.scrollWidth <= innerWidth + 1, tallSelect: [...document.querySelectorAll('.view.active select')].filter((s) => s.offsetParent !== null && s.getBoundingClientRect().height > 60).length })`);
    check(`390 ${label}: no sideways scroll and no stretched dropdowns`, p.page && p.tallSelect === 0, JSON.stringify(p));
  }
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
