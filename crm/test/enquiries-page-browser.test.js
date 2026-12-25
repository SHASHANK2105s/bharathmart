'use strict';

/**
 * Enquiries page + New Enquiry page (13 Dec 2026), headless Chrome on an isolated DB / server with fictional data.
 * Enquiries: search by name / company / phone (any format) / enquiry ID, Enter without reload, × clear, Backspace
 * clear, search again, search + state / source / product, clear search keeps filters, Clear All, counts and
 * pagination reset, no-results message, saved views kept, engineer / city / date filters, ⋮ menu, Inside Sales scope.
 * New Enquiry: page layout, automatic creation, chosen engineer with required reason (server checks too), draft,
 * Sales Engineer has no Assignment panel. Layout at 1280 / 1366 / 1440 / 1600 / 1920. No real e-mail / WhatsApp.
 * Screenshots: QA_SHOT_DIR (defaults to the isolated temp folder).
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'enquiries-page-browser', isolate: true });
const jwt = require('jsonwebtoken');
const { seedThreePanel } = require('./_three-panel-seed');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0; let navigations = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function apiAs(uid, method, route, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, 'x-change-reason': 'enquiries page browser check' }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch (_) { /* empty */ }
  return { status: res.status, body: json };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { last = await fn(); if (last) return last; } catch (_) { /* retry */ } await sleep(100); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function key(k, code, kc, modifiers = 0) {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: kc, modifiers });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: kc, modifiers });
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await sleep(700);
  for (let i = 0; i < 15; i += 1) { if (await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
const shotDir = () => process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
async function shot(name) { fs.mkdirSync(shotDir(), { recursive: true }); const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shotDir(), name), Buffer.from(data, 'base64')); }
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(350); }
const J = JSON.stringify;
const rowIds = () => ev(`[...document.querySelectorAll('#leadsBody tr')].map((r) => (r.querySelector('.id-cell') || {}).textContent || '').map((s) => s.trim()).filter(Boolean)`);
const pill = () => ev(`document.getElementById('leadCountPill').textContent.replace(/\\s+/g, ' ').trim()`);
const showing = () => ev(`document.getElementById('leadsShowing').textContent.trim()`);
const val = (id) => ev(`(document.getElementById(${J(id)}) || {}).value || ''`);
async function setSel(id, value) { await ev(`(() => { const s = document.getElementById(${J(id)}); s.value = ${J(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(250); }
async function typeSearch(text) {
  await ev(`document.getElementById('leadSearch').focus()`);
  await key('a', 'KeyA', 65, 2); await key('Backspace', 'Backspace', 8);
  if (text) await cdp('Input.insertText', { text });
  await sleep(300);
}
const clearVisible = () => ev(`(() => { const x = document.getElementById('leadSearchClear'); return !!x && !x.hidden && x.getBoundingClientRect().width > 0; })()`);
async function clickSel(sel) { const ok = await ev(`(() => { const b = document.querySelector(${J(sel)}); if (!b) return false; b.click(); return true; })()`); if (!ok) throw new Error(`no element ${sel}`); await sleep(300); }

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const S = seedThreePanel(db, users);
  const now = Date.now();
  // A second Karnataka Sales Engineer; both cover Bengaluru pouch machines and are checked in (assignment choices).
  const SE2 = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, city, is_active, must_change_password, created_at, availability_status) VALUES ('KA Sales Engineer Two','se2@t.test','x','staff','sales_engineer','self_leads_only','Karnataka','Karnataka','Bengaluru',1,0,?,'Active')").run(now).lastInsertRowid;
  require('../services/sales-engineer-coverage').ensureSchema();
  for (const id of [S.SE, SE2]) {
    db.prepare('INSERT INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) VALUES (?,?,?,0,?)').run(id, 'Karnataka', 'Bengaluru', now);
    db.prepare('INSERT INTO sales_engineer_product_coverage (user_id, product_family, created_at) VALUES (?,?,?)').run(id, '*', now); // all products (fictional fixture)
  }
  tb.checkInToday(db, [S.SE, SE2, S.IS]);
  // Search targets and enough enquiries for two pages (fictional).
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'sales')");
  L.run('ENQ-Q1', 'Zubin Mehta', 'Quantum Snacks Pvt Ltd', '98458 01105', 'Karnataka', 'Hubballi', 'Karnataka', 'IndiaMART', 'Cup sealing machine', 'new', null, now - 3600000);
  for (let i = 1; i <= 30; i += 1) L.run(`ENQ-P${String(i).padStart(2, '0')}`, `Page Customer ${i}`, `Paging Foods ${i}`, `97000000${String(i).padStart(2, '0')}`, 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'VFFS machine', 'contacted', S.SE, now - (5 + i) * 86400000);
  // A saved view that must survive Clear All.
  const sv = await apiAs(S.IS, 'POST', '/saved-views', { screen: 'leads', name: 'KA IndiaMART', filters: { source: 'IndiaMART' } });
  check('setup: a saved view exists for Inside Sales', sv.status === 200 || sv.status === 201, `status ${sv.status}`);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) navigations += 1;
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await size(1440, 900);

  /* ============================================================ ENQUIRIES (Inside Sales) */
  await openAs(S.IS);
  await clickSel('#shdNav [data-shd-view="isp>enquiries"]');
  await waitFor(async () => (await rowIds()).length > 0, 'enquiry rows', 20000);
  await sleep(500);
  const allIds = await ev(`(cache.leads || []).map((l) => l.id)`);
  const total = (await showing()).match(/of (\d+)/);
  const defaultTotal = total ? Number(total[1]) : 0;
  await shot('enquiries-01-before-search-1440.png');
  check('page: search box is wide (at least 320 px) with the new placeholder', await ev(`document.getElementById('leadSearch').getBoundingClientRect().width >= 320 && document.getElementById('leadSearch').placeholder === 'Search customer, company, phone or enquiry ID'`));
  check('page: no × while the search is empty', !(await clearVisible()));
  check('page: 7 stage tiles with icons, filter labels Status / Assignment / Source / State / City / Product', await ev(`document.querySelectorAll('#execPipelineRibbon .exec-stage-card .epr-ico svg').length === 7 && ['Status','Assignment','Source','State','City','Product'].every((t) => [...document.querySelectorAll('.enq-row-fields .enq-lbl')].some((l) => l.textContent.trim() === t))`));
  check('page: Received From / To, Clear All, Apply Filters, Saved views and Per page are shown', await ev(`['leadFromDate','leadToDate','leadClearAll','leadApplyFilters','svPicker','leadsPerPageTop'].every((id) => { const e = document.getElementById(id); return e && e.getBoundingClientRect().width > 0; })`));
  check('15 Inside Sales scope: the Tamil Nadu enquiry is not in the list', !allIds.includes('ENQ-TN') && allIds.includes('ENQ-Q1'), `${allIds.length} visible`);

  // 1-4 search by name, company, phone, ID
  await typeSearch('Zubin');
  check('1 search by customer name', J(await rowIds()) === J(['ENQ-Q1']), J(await rowIds()));
  check('6a the × appears when text is typed', await clearVisible());
  await typeSearch('Quantum Snacks');
  check('2 search by company name', J(await rowIds()) === J(['ENQ-Q1']), J(await rowIds()));
  await typeSearch('9845801105');
  const p1 = J(await rowIds());
  await typeSearch('+91 98458-01105');
  const p2 = J(await rowIds());
  check('3 search by phone number (typed with or without spaces / +91)', p1 === J(['ENQ-Q1']) && p2 === J(['ENQ-Q1']), `${p1} ${p2}`);
  await typeSearch('ENQ-S2');
  check('4 search by enquiry ID', J(await rowIds()) === J(['ENQ-S2']), J(await rowIds()));
  const urgentExpected = await ev(`(cache.leads || []).filter((l) => l.id === 'ENQ-S2' && isLeadUrgentOrOverdue(l, Date.now())).length`);
  check('12a count shows the filtered result and its urgent figure', (await pill()).startsWith(urgentExpected ? '1 Enquiry · 1 urgent' : '1 Enquiry · All on track') && (await showing()) === 'Showing 1 – 1 of 1 enquiry', `${await pill()} / ${await showing()}`);

  // 5 Enter: searches, no page reload
  await ev('window.__enqMark = "same page"'); const navBefore = navigations;
  await typeSearch('Chitra'); await key('Enter', 'Enter', 13); await sleep(600);
  check('5 Enter searches without reloading the page', J(await rowIds()) === J(['ENQ-S3']) && (await ev('window.__enqMark')) === 'same page' && navigations === navBefore);
  await shot('enquiries-02-search-1440.png');

  // 6 × clears and restores
  await clickSel('#leadSearchClear');
  check('6 the × clears the text and restores the full list', (await val('leadSearch')) === '' && (await rowIds()).length === Math.min(25, defaultTotal) && (await showing()).endsWith(`of ${defaultTotal} enquiries`) && !(await clearVisible()), await showing());
  check('6b focus stays in the search box after ×', await ev(`document.activeElement && document.activeElement.id === 'leadSearch'`));

  // 7 Backspace clears
  await typeSearch('Bala'); const one = (await rowIds()).length;
  await ev(`document.getElementById('leadSearch').focus()`); for (let i = 0; i < 4; i += 1) await key('Backspace', 'Backspace', 8); await sleep(300);
  check('7 deleting all text with Backspace restores the list', one === 1 && (await showing()).endsWith(`of ${defaultTotal} enquiries`), await showing());
  // 8 search again
  await typeSearch('Asha');
  check('8 searching again after clearing works', J(await rowIds()) === J(['ENQ-S1']));
  await typeSearch('');

  // 9 search + state + source + product
  await setSel('leadStateFilter', 'Karnataka');
  await setSel('leadSourceFilter', 'IndiaMART');
  const prodVal = await ev(`(() => { const s = document.getElementById('leadProductFilter'); const o = [...s.options].find((x) => x.value === 'Cup sealing machine'); return o ? o.value : '__other__'; })()`);
  await setSel('leadProductFilter', prodVal);
  const filteredNoSearch = await rowIds();
  await typeSearch('Sales Co');
  check('9 search works together with state, source and product', J(await rowIds()) === J(['ENQ-S2']) && filteredNoSearch.includes('ENQ-Q1') && filteredNoSearch.includes('ENQ-S2'), `${J(filteredNoSearch)} → ${J(await rowIds())}`);
  await shot('enquiries-03-search-with-filters-1440.png');
  // 10 clear only the search
  await clickSel('#leadSearchClear');
  check('10 clearing the search keeps state, source and product', J((await rowIds()).sort()) === J(filteredNoSearch.slice().sort()) && (await val('leadSourceFilter')) === 'IndiaMART' && (await val('leadStateFilter')) === 'Karnataka' && (await val('leadProductFilter')) === prodVal);
  // 13 no results
  await typeSearch('zz-no-such-customer');
  const emptyTxt = await ev(`(() => { const e = document.getElementById('leadsEmpty'); return e && getComputedStyle(e).display !== 'none' ? e.textContent.replace(/\\s+/g, ' ') : ''; })()`);
  check('13 no results: "No matching enquiries found" with a Clear All button, 0 in the count', /No matching enquiries found/.test(emptyTxt) && /Clear All/.test(emptyTxt) && /^0 Enquiries/.test(await pill()), emptyTxt.slice(0, 120));
  await shot('enquiries-04-no-results-1440.png');

  // 11 Clear All (also ribbon, quick view, checkboxes, dates, engineer, city, saved view choice)
  await setSel('leadQuickFilter', 'follow_up');
  await ev(`(() => { const c = document.getElementById('showScheduled'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await setSel('svPicker', await ev(`[...document.getElementById('svPicker').options].find((o) => /KA IndiaMART/.test(o.textContent)).value`));
  await clickSel('#leadClearAll');
  const cleared = await ev(`({ q: document.getElementById('leadSearch').value, sel: ['leadStatusFilter','leadQuickFilter','leadStateFilter','leadProductFilter','leadSourceFilter','leadOwnerSelect','leadCityFilter','leadFromDate','leadToDate'].map((id) => document.getElementById(id).value).join(''), sched: document.getElementById('showScheduled').checked, sv: document.getElementById('svPicker').value, tile: (document.querySelector('#execPipelineRibbon .exec-stage-card.active') || {}).dataset?.stage })`);
  check('11 Clear All resets search and every filter and returns to All Enquiries', cleared.q === '' && cleared.sel === '' && !cleared.sched && cleared.sv === '' && cleared.tile === '' && (await showing()).endsWith(`of ${defaultTotal} enquiries`), J(cleared));
  check('14 saved views are still available after Clear All', await ev(`[...document.getElementById('svPicker').options].some((o) => /KA IndiaMART/.test(o.textContent))`));

  // 12 pagination resets to page 1 when the search or a filter changes
  await ev('goToLeadsPage(2)'); await sleep(300);
  const page2 = await showing();
  await typeSearch('Page Customer');
  const afterSearch = await showing();
  check('12b page 2, then a search: back to page 1 with the right totals', /^Showing 26 – /.test(page2) && afterSearch === 'Showing 1 – 25 of 30 enquiries', `${page2} → ${afterSearch}`);
  await ev('goToLeadsPage(2)'); await sleep(300);
  await setSel('leadCityFilter', 'Mysuru');
  check('12c a filter change also returns to page 1', /^Showing 1 – /.test(await showing()), await showing());
  await clickSel('#leadClearAll');

  // Engineer / city / date filters
  await setSel('leadOwnerSelect', String(S.SE));
  const own = await ev(`[...document.querySelectorAll('#leadsBody tr')].length && (cache.leads || []).filter((l) => String(l.owner_id) === ${J(String(S.SE))}).length`);
  check('Assignment filter lists only that engineer\'s enquiries', (await showing()).endsWith(`of ${own} enquiries`), `${await showing()} / ${own}`);
  await clickSel('#leadClearAll');
  await setSel('leadCityFilter', 'Hubballi');
  // 23 Dec 2026 (DEF-IS-12): ENQ-RV is a "request type to confirm" record (request_type review); it is worked in the Enquiry
  // Desk review queue and is no longer listed among sales enquiries.
  check('City filter (from the chosen state\'s enquiries; review requests are not sales enquiries)', J((await rowIds()).sort()) === J(['ENQ-Q1']), J(await rowIds()));
  await setSel('leadStateFilter', 'Tamil Nadu');
  check('City from another state is dropped when the state changes', (await val('leadCityFilter')) === '');
  await clickSel('#leadClearAll');
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  await setSel('leadFromDate', today); await setSel('leadToDate', today);
  const todayOk = await ev(`(() => { const ids = [...document.querySelectorAll('#leadsBody tr .id-cell')].map((c) => c.textContent.trim()); const start = Date.parse(${J(today)} + 'T00:00:00+05:30'); return ids.length > 0 && ids.every((id) => { const l = cache.leads.find((x) => x.id === id); return l && Number(l.created_at) >= start; }) && !ids.includes('ENQ-P01'); })()`);
  check('Received From / To shows only enquiries received in those days', todayOk);
  await clickSel('#leadClearAll');

  // ⋮ menu and the actions column
  for (let i = 0; i < 4; i += 1) {
    await ev(`document.querySelector('#leadsBody .enq-kebab').click()`); await sleep(300);
    if (await ev(`!!document.querySelector('.enq-menu.is-open')`)) break;
  }
  const menu = await ev(`(() => { const m = document.querySelector('.enq-menu.is-open'); return m ? m.textContent.replace(/\\s+/g, ' ') : ''; })()`);
  await shot('enquiries-05-actions-menu-1440.png');
  await key('Escape', 'Escape', 27); await sleep(200);
  check('⋮ opens a menu with Open enquiry and Stage and next action; Escape closes it', /Open enquiry/.test(menu) && /Stage and next action/.test(menu) && !(await ev(`!!document.querySelector('.enq-menu.is-open')`)), menu);

  // Layout at five widths: actions column visible, no page-wide sideways scroll
  for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080]]) {
    await size(w, h);
    await ev('renderLeads()'); await sleep(250);
    const lay = await ev(`(() => { const th = document.querySelector('#leadsTable thead tr > :last-child'); const r = th.getBoundingClientRect(); return { fits: document.documentElement.scrollWidth <= window.innerWidth + 1, act: r.right <= window.innerWidth + 1 && r.width > 0, search: document.getElementById('leadSearch').getBoundingClientRect().width }; })()`);
    check(`layout ${w}px: no sideways page scroll, Actions column in view, search ≥ 300 px`, lay.fits && lay.act && lay.search >= 300, J(lay));
    await shot(`enquiries-10-width-${w}.png`);
  }
  await size(1440, 900);
  const before = problems.filter((p) => !/\/api\/notifications|favicon/.test(p));
  check('Enquiries: no console errors, uncaught exceptions or failed API calls', before.length === 0, before.slice(0, 6).join(' | '));

  /* ============================================================ NEW ENQUIRY (Inside Sales) */
  problems = [];
  await clickSel('#shdNav [data-shd-view="isp>new"]');
  await waitFor(() => ev(`document.getElementById('modalEnquiry').classList.contains('active')`), 'New Enquiry open', 8000);
  await sleep(500);
  const ne = await ev(`(() => { const m = document.getElementById('modalEnquiry'); const r = m.getBoundingClientRect(); return { steps: [...m.querySelectorAll('.enq-step')].filter((b) => !b.hidden).map((b) => b.querySelector('b').textContent.trim()), assign: !document.getElementById('enqSecAssign').hidden, label: document.getElementById('saveEnquiryBtn').textContent.trim(), draft: !!document.getElementById('enqSaveDraft'), title: document.getElementById('enqNewTitle').textContent, left: r.left }; })()`);
  check('New Enquiry: page with 5 steps, Assignment panel, Save as Draft and "Create Enquiry & Assign"', ne.steps.length === 5 && ne.assign && ne.draft && ne.label === 'Create Enquiry & Assign' && /Manual Entry/.test(ne.title), J(ne));
  check('New Enquiry: shown beside the sidebar (sidebar still visible)', ne.left >= 150, `left ${ne.left}`);
  await shot('new-enquiry-01-empty-1440.png');

  async function fill({ name, phone, city = 'Bengaluru' }) {
    await ev(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
      set('f_name', ${J(name)}); set('f_phone', ${J(phone)}); set('f_company', 'Fictional Foods');
      const src = document.getElementById('f_source'); const so = [...src.options].find((o) => o.value && !o.disabled && !/Phone Call|IndiaMART|JustDial|Website|Meta|Google|LinkedIn|Alibaba|Chatbot/i.test(o.value)); set('f_source', so ? so.value : 'Exhibition');
      const pr = document.getElementById('f_product'); const po = [...pr.options].find((o) => /pouch/i.test(o.value)); set('f_product', po ? po.value : pr.options[1].value);
      set('f_state', 'Karnataka'); set('f_city', ${J(city)}); })()`);
    await sleep(700);
  }
  // Automatic assignment
  await fill({ name: 'Auto Assign Customer', phone: '9876500001' });
  await shot('new-enquiry-02-filled-auto-1440.png');
  check('steps 1-3 show complete when the section is filled', await ev(`['enqSecCustomer','enqSecEnquiry','enqSecLocation'].every((s) => document.querySelector('.enq-step[data-step="' + s + '"]').classList.contains('is-done'))`));
  await clickSel('#saveEnquiryBtn');
  await waitFor(() => ev(`!document.getElementById('modalEnquiry').classList.contains('active')`), 'form closes after save', 15000).catch(() => {});
  const autoLead = db.prepare("SELECT * FROM leads WHERE name = 'Auto Assign Customer'").get();
  const autoHist = autoLead ? db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY id DESC').get(autoLead.id) : null;
  check('automatic assignment: enquiry created and given to an eligible engineer by the rule', !!autoLead && [S.SE, SE2].includes(autoLead.owner_id) && autoHist && autoHist.method === 'auto', J(autoLead && { id: autoLead.id, owner: autoLead.owner_id, method: autoHist && autoHist.method, product: autoLead.product, city: autoLead.city, src: autoLead.source, why: autoLead.assignment_failure_reason }));

  // Chosen engineer: needs a reason (screen and server)
  await clickSel('#shdNav [data-shd-view="isp>new"]');
  await waitFor(() => ev(`document.getElementById('modalEnquiry').classList.contains('active')`), 'New Enquiry open again', 8000);
  await fill({ name: 'Manual Assign Customer', phone: '9876500002' });
  await ev(`(() => { const r = document.querySelector('input[name="enqAssignMode"][value="manual"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(() => ev(`document.getElementById('f_assign_engineer').options.length >= 3`), 'eligible engineers listed', 8000).catch(() => {});
  const opts = await ev(`[...document.getElementById('f_assign_engineer').options].map((o) => o.value).filter(Boolean)`);
  check('manual: eligible checked-in engineers are listed for Bengaluru', opts.includes(String(S.SE)) && opts.includes(String(SE2)), J(opts));
  await setSel('f_assign_engineer', String(SE2));
  await clickSel('#saveEnquiryBtn'); await sleep(500);
  const msg = await ev(`(document.getElementById('f_save_msg') || {}).textContent || ''`);
  check('manual without a reason is stopped on screen, nothing saved', /reason/i.test(msg) && !db.prepare("SELECT 1 FROM leads WHERE name = 'Manual Assign Customer'").get(), msg);
  await ev(`(() => { const t = document.getElementById('f_assign_reason'); t.value = 'Customer asked for this engineer'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(200);
  check('reason counter and the green note name the engineer', (await ev(`document.getElementById('f_assign_reason_count').textContent`)) === '32 / 250' && /KA Sales Engineer Two/.test(await ev(`document.getElementById('enqAssignNoteText').textContent`)));
  await shot('new-enquiry-03-manual-1440.png');
  await clickSel('#saveEnquiryBtn');
  await waitFor(() => ev(`!document.getElementById('modalEnquiry').classList.contains('active')`), 'form closes after manual save', 15000).catch(() => {});
  const manLead = db.prepare("SELECT * FROM leads WHERE name = 'Manual Assign Customer'").get();
  const manHist = manLead ? db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY id DESC').get(manLead.id) : null;
  check('manual: saved with the chosen engineer, method manual and the reason in the history', !!manLead && manLead.owner_id === SE2 && manHist && manHist.method === 'manual' && /Customer asked for this engineer/.test(`${manHist.reason || ''} ${manHist.detail || ''} ${manHist.note || ''}`), J(manHist));

  // Server: same rules without the screen
  const noReason = await apiAs(S.IS, 'POST', '/leads', { name: 'Api No Reason', phone: '9876500003', source: 'Exhibition', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', owner_id: SE2 });
  check('server: Inside Sales choosing an engineer without a reason gets 400', noReason.status === 400, `status ${noReason.status}`);
  const seTry = await apiAs(S.SE, 'GET', '/leads/eligible-engineers-preview?state=Karnataka&city=Bengaluru');
  const tnTry = await apiAs(S.IS, 'GET', '/leads/eligible-engineers-preview?state=Tamil%20Nadu&city=Chennai');
  check('server: engineer list refused to a Sales Engineer and outside the Inside Sales state', seTry.status === 403 && tnTry.status === 403, `${seTry.status} / ${tnTry.status}`);

  // Draft
  await clickSel('#shdNav [data-shd-view="isp>new"]');
  await waitFor(() => ev(`document.getElementById('modalEnquiry').classList.contains('active')`), 'New Enquiry open (draft)', 8000);
  await ev(`(() => { const e = document.getElementById('f_name'); e.value = 'Draft Person'; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await clickSel('#enqSaveDraft');
  const stored = await ev(`Object.keys(localStorage).filter((k) => k.startsWith('tp.enqDraft.')).length`);
  await ev(`closeModal('modalEnquiry'); document.getElementById('f_name').value = ''`); await sleep(300);
  await clickSel('#shdNav [data-shd-view="isp>new"]'); await sleep(700);
  const restored = await ev(`({ name: document.getElementById('f_name').value, note: !document.getElementById('enqDraftNote').hidden })`);
  await shot('new-enquiry-04-draft-restored-1440.png');
  await clickSel('#enqDiscardDraft');
  const discarded = await ev(`({ name: document.getElementById('f_name').value, keys: Object.keys(localStorage).filter((k) => k.startsWith('tp.enqDraft.')).length })`);
  check('Save as Draft keeps the values on this computer, restores them, Discard removes them', stored === 1 && restored.name === 'Draft Person' && restored.note && discarded.name === '' && discarded.keys === 0, J({ stored, restored, discarded }));
  check('no enquiry was created by the draft', !db.prepare("SELECT 1 FROM leads WHERE name = 'Draft Person'").get());
  for (const [w, h] of [[1280, 800], [1920, 1080]]) { await size(w, h); await sleep(300); await shot(`new-enquiry-10-width-${w}.png`); }
  await size(1440, 900);
  await clickSel('#modalEnquiry .enq-cancel');
  check('Cancel closes the form', !(await ev(`document.getElementById('modalEnquiry').classList.contains('active')`)));
  const ne2 = problems.filter((p) => !/\/api\/notifications|favicon/.test(p) && !/400 \/api\/leads$/.test(p));
  check('New Enquiry: no console errors, uncaught exceptions or unexpected failed API calls', ne2.length === 0, ne2.slice(0, 6).join(' | '));

  /* ============================================================ Sales Engineer: no Assignment panel */
  await openAs(S.SE);
  await ev(`openModal('modalEnquiry')`); await sleep(600);
  const seForm = await ev(`({ assign: !document.getElementById('enqSecAssign').hidden, step: !document.getElementById('enqStepAssign').hidden, label: document.getElementById('saveEnquiryBtn').textContent.trim() })`);
  check('Sales Engineer: no Assignment panel or step, button says "Create Enquiry"', !seForm.assign && !seForm.step && seForm.label === 'Create Enquiry', J(seForm));
  await shot('new-enquiry-05-sales-engineer-1440.png');
  await ev(`closeModal('modalEnquiry')`);
  await ev(`goToEnquiries('', '')`); await sleep(1200);
  check('Sales Engineer Enquiries: search box with × works there too', await ev(`(() => { const q = document.getElementById('leadSearch'); return !!q && !!document.getElementById('leadSearchClear') && q.getBoundingClientRect().width >= 200; })()`));
  await shot('enquiries-06-sales-engineer-1440.png');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws && ws.close(); } catch (_) { /* closed */ }
  try { chrome && chrome.kill(); } catch (_) { /* gone */ }
  try { server && await server.stop(); } catch (_) { /* stopped */ }
  const passed = results.filter(Boolean).length;
  console.log(`\nTOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  try { tb.cleanup && tb.cleanup(); } catch (_) { /* temp */ }
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
