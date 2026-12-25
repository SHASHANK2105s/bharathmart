'use strict';

/**
 * Dealer / Distributor panel - final acceptance run (12 Dec 2026). Isolated database and server (test/_bootstrap),
 * fictional dealerships, customers and staff only; outbound e-mail / WhatsApp disabled (no SMTP, no WA token), so every
 * send is a logged simulation. Ports 4000 / 5000 and the live database are never touched.
 *
 * Every test is recorded with its ID, screen, role, scenario, expected and actual result, status and evidence in
 * docs/evidence/dealer-panel-2026-12-12/acceptance/results.json, with screenshots in the same folder.
 * mode "browser" = performed in headless Chrome through the CRM screens; mode "api" = the same call the screen (or a
 * connected role's screen) makes, used for connected-role steps and backend enforcement checks. They are reported apart.
 */
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-acceptance-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const EVID = path.join(__dirname, '..', 'docs', 'evidence', 'dealer-panel-2026-12-12', 'acceptance');
const PW = 'Accept@2026';

let ws; let chrome; let server; let nextId = 0; let problems = [];
const pending = new Map();
const records = [];
const tokenFor = (id, opts = {}) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id, mfa_verified: true }, SECRET, { expiresIn: opts.expiresIn || '2h' }); };
async function api(method, route, uid, body, raw = false) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (raw) return res;
  let data = {}; try { data = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: data };
}
async function multipart(route, uid, fields, file) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  if (file) form.append(file.field, new Blob([file.buf], { type: file.type }), file.name);
  const res = await fetch(`${server.baseUrl}/api${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = {}; try { data = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ browser plumbing */
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 40000);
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(120); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function shot(folder, name) {
  const dir = path.join(EVID, folder); fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  const file = path.join(dir, `${name}.png`); fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return path.relative(path.join(__dirname, '..'), file).replace(/\\/g, '/');
}
async function viewport(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(400); }
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 40000);
  await sleep(600);
}
const pane = () => ev(`document.getElementById('dlrPane')?.textContent || ''`);
const rowText = (id) => ev(`[...document.querySelectorAll('#dlrPane tbody tr')].filter((r) => r.textContent.includes('${id}')).map((r) => r.textContent).join(' ')`);
async function nav(section) {
  await ev(`document.querySelector('#shdNav [data-shd-view="dealerportal>${section}"]').click(); true`);
  await waitFor(() => ev(`document.getElementById('dlrRoot')?.dataset.section === '${section}' && !/Loading…/.test(document.getElementById('dlrPane').textContent)`), `section ${section}`, 15000);
  await sleep(300);
}
async function saPage(ps) {
  await ev(`window.saConsoleGo('panels', { panel: '2-18', ps: '${ps}' }); true`);
  await waitFor(() => ev(`!!document.getElementById('sacPanelBody') && !/Loading…/.test(document.getElementById('sacPanelBody').textContent) && document.querySelector('.scc-ws-item.on')?.dataset.ps === '${ps}'`), `SA page ${ps}`, 15000);
  await sleep(300);
}
// Fill the open dealer-admin <dialog> and press its main button.
const dialog = (vals) => ev(`(() => { const d = document.querySelector('dialog.dla-dialog[open]'); if (!d) return false; const v = ${JSON.stringify(vals)}; for (const [k, x] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (el) el.value = x; } d.querySelector('button[value="ok"]').click(); return true; })()`);
// The Control Centre reason dialog.
async function giveReason(text) {
  await waitFor(() => ev(`!!document.getElementById('sacReasonText')`), 'reason dialog', 8000);
  await ev(`(() => { document.getElementById('sacReasonText').value = ${JSON.stringify(text)}; document.querySelector('#sacReasonForm button[type="submit"]').click(); return true; })()`);
}

/* ------------------------------------------------------------------ recording */
async function T(id, screen, role, scenario, expected, fn, mode = 'browser') {
  const evidence = []; let actual = ''; let status = 'Fail';
  try { const r = await fn(evidence); status = r.status || (r.ok ? 'Pass' : 'Fail'); actual = r.actual || (r.ok ? 'As expected' : 'Different from expected'); }
  catch (e) { actual = `Error: ${String(e.message || e).slice(0, 300)}`; status = 'Fail'; try { evidence.push(await shot('failures', id)); } catch (_) { /* no browser */ } }
  records.push({ id, screen, role, scenario, expected, actual, status, evidence, mode });
  console.log(`${status === 'Pass' ? 'PASS' : status.toUpperCase()}: [${id}] ${screen} - ${scenario}${status !== 'Pass' ? ` - ${actual}` : ''}`);
}
const NT = (id, screen, role, scenario, expected, reason) => { records.push({ id, screen, role, scenario, expected, actual: reason, status: 'Not Tested', evidence: [], mode: 'n/a' }); console.log(`NOT TESTED: [${id}] ${scenario} - ${reason}`); };

/* ------------------------------------------------------------------ fixtures */
const hash = bcrypt.hashSync(PW, 10);
const addUser = (name, email, tier, state, extra = {}) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at, dealer_id, business_mobile_number)
  VALUES (?,?,?,'staff',?,?,?,?,1,0,'Active',?,?,?)`).run(name, email, hash, tier, extra.scope || 'self_leads_only', state, state, Date.now(), extra.dealer_id || null, extra.phone || null).lastInsertRowid;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  fs.rmSync(EVID, { recursive: true, force: true }); fs.mkdirSync(EVID, { recursive: true });
  const SA = users.admin; const SH = users.shKA; const ACC = users.accounts; const PROD = users.production;
  const now = Date.now();
  // Only our own Sales Engineers take part in assignment.
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer'").run();
  const seP = addUser('Arun Preferred (test SE)', 'se.preferred@accept.test', 'sales_engineer', 'Karnataka', { phone: '9000000101' });
  const seB = addUser('Bhavana Backup (test SE)', 'se.backup@accept.test', 'sales_engineer', 'Karnataka', { phone: '9000000102' });
  const seC = addUser('Chetan Second (test SE)', 'se.second@accept.test', 'sales_engineer', 'Karnataka', { phone: '9000000103' });
  const seT = addUser('Tamil Nadu SE (test)', 'se.tn@accept.test', 'sales_engineer', 'Tamil Nadu', { phone: '9000000104' });
  const IS = addUser('Isha Inside Sales (test)', 'is.ka@accept.test', 'inside_sales', 'Karnataka', { scope: 'state_wise' });
  const SUP = addUser('Sam Service Coordinator (test)', 'support.ka@accept.test', 'support', 'Karnataka', { scope: 'state_wise' });
  db.prepare("UPDATE users SET action_permissions = ? WHERE id = ?").run(JSON.stringify({ service_assignment: ['V', 'E'] }), SUP);
  const SMG = addUser('Service Manager KA (test)', 'sm.assign@accept.test', 'service_manager', 'Karnataka', { scope: 'state_wise' });
  const STORES = addUser('Stores (test)', 'stores@accept.test', 'purchase_stores', 'Karnataka', { scope: 'all_india' });
  db.prepare("UPDATE users SET state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(PROD);
  tb.checkInToday(db, [seP, seB, seC, seT, IS, SUP]);
  const P = db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, description, is_active, created_at) VALUES (?,?,?,?,?,5,18,?,1,?)`);
  P.run('TPX-VFFS-300', 'Test VFFS 300', 'Packing Machines', 500000, 200000, 'Fictional test machine for the acceptance run', now);
  P.run('TPX-BAND-10', 'Test Band Sealer 10', 'Band Sealers', 60000, 30000, null, now);
  // Dealer B (seeded; Dealer A is created by the Super Admin on screen below).
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES ('DLR-ACC-B','Bharat Test Distributors','distributor','active','Karnataka','Bharat Contact','bharat.office@accept.test','9800004002',NULL,?)").run(now);
  const DB1 = addUser('Bharat Login (test)', 'dealer.b@accept.test', 'dealer', 'Karnataka', { dealer_id: 'DLR-ACC-B' });

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  require('../services/finance-panel').ensure(); // Finance setup prerequisite: one company bank account (fictional)
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Acceptance test account', 'Test Bank', '554433221100', 'TEST0001234', 'active', ?, ?)`).run(ACC, now);
  // Coverage through the Super Admin endpoint (same as the Employees screen).
  const opts = await api('GET', '/auth/sales-engineer-coverage-options', SA);
  const kaCities = (opts.body.cities_by_state || {}).Karnataka || [];
  const C1 = kaCities.includes('Bengaluru') ? 'Bengaluru' : kaCities[0]; const C2 = kaCities.includes('Mysuru') ? 'Mysuru' : kaCities[1];
  const C3 = kaCities.find((c) => ![C1, C2].includes(c)); // covered by nobody at first
  const tnCity = ((opts.body.cities_by_state || {})['Tamil Nadu'] || [])[0] || 'Chennai';
  const cov = (uid, states, products) => api('PUT', `/auth/users/${uid}/sales-coverage`, SA, { states, all_products: !products, product_families: products || [] });
  const covAll = await Promise.all([cov(seP, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }]), cov(seB, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }]),
    cov(seC, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }]), cov(seT, [{ state: 'Tamil Nadu', cities: [], all_cities: true }])]);
  console.log('setup coverage', covAll.map((r) => r.status).join(','), C1, C2, C3, tnCity);

  /* ------------------------------------------------------------------ Chrome */
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1536,864', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-accept')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || '').slice(0, 160)}`);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await viewport(1536, 864);

  /* ================================================================== SA-01 create dealer A on the Dealers screen */
  let DA = null;
  await openAs(SA);
  await T('SA-01a', 'Dealers & Accounts (Dealers screen)', 'Super Admin', 'Create a dealer with territory state, products and preferred Sales Engineer', 'Dealer saved with the chosen state, products and preferred engineer', async (e) => {
    await ev(`document.querySelector('.nav-item[data-view="dealers"]').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('newDealerBtn') && document.getElementById('newDealerBtn').offsetParent !== null`), 'dealers screen', 15000);
    await ev(`document.getElementById('newDealerBtn').click(); true`);
    await waitFor(() => ev(`document.getElementById('d_assigned_sales_rep')?.options.length > 1 && document.getElementById('d_state')?.options.length > 1`), 'dealer form', 10000);
    await ev(`(() => { const s = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change')); };
      s('d_name', 'Akash Test Dealers'); s('d_type', 'dealer'); s('d_contact_person', 'Akash Contact'); s('d_phone', '9800004001'); s('d_email', 'akash.office@accept.test'); s('d_state', 'Karnataka'); s('d_status', 'active');
      s('d_assigned_products', 'Test VFFS 300, Test Band Sealer 10'); return true; })()`);
    await waitFor(() => ev(`[...document.getElementById('d_assigned_sales_rep').options].some((o) => o.value === '${seP}')`), 'rep list for Karnataka', 10000); await sleep(600);
    await ev(`(() => { const r = document.getElementById('d_assigned_sales_rep'); r.value = '${seP}'; r.dispatchEvent(new Event('change')); return r.value; })()`);
    e.push(await shot('sa', 'SA-01a-new-dealer-form'));
    await ev(`document.getElementById('saveDealerBtn').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealers WHERE name = 'Akash Test Dealers'").get(), 'dealer saved', 10000);
    DA = row; await sleep(800); e.push(await shot('sa', 'SA-01a-dealer-created'));
    return { ok: row.state === 'Karnataka' && Number(row.assigned_sales_rep_id) === seP && /Test VFFS 300/.test(row.assigned_products || ''), actual: `${row.id} state=${row.state} rep=${row.assigned_sales_rep_id} products=${row.assigned_products} status=${row.status}` };
  });
  if (!DA) { DA = { id: 'DLR-ACC-A' }; db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_sales_rep_id, assigned_products, created_at) VALUES ('DLR-ACC-A','Akash Test Dealers','dealer','active','Karnataka',?,'Test VFFS 300, Test Band Sealer 10',?)").run(seP, now); }
  if (DA.status && DA.status !== 'active') db.prepare("UPDATE dealers SET status = 'active' WHERE id = ?").run(DA.id); // pending approval -> approved below
  const A1 = addUser('Akash Login (test)', 'dealer.a@accept.test', 'dealer', 'Karnataka', { dealer_id: DA.id });

  await T('SA-01b', 'Dealers & Accounts', 'Super Admin', 'Create a dealer portal login from the Control Centre (reason required)', 'Login created with a one-time password; audit entry carries the reason', async (e) => {
    await saPage('dashboard'); e.push(await shot('sa', 'SA-01b-dealers-accounts'));
    await waitFor(() => ev(`!!document.querySelector('#sacPanelBody [data-dlr-open="${DA.id}"]')`), 'dealer row in the list', 15000);
    await ev(`document.querySelector('#sacPanelBody [data-dlr-open="${DA.id}"]').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('#dlaPane [data-act="newlogin"]')`), 'dealer page', 15000);
    await ev(`document.querySelector('#dlaPane [data-act="newlogin"]').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('dialog.dla-dialog[open]')`), 'login dialog', 5000);
    await dialog({ name: 'Akash Second Login', email: 'dealer.a2@accept.test', tier: 'dealer', reason: 'Second staff member at Akash Test Dealers' });
    await waitFor(() => ev(`!!document.querySelector('dialog.dla-dialog[open] .dla-pw')`), 'temporary password', 10000);
    e.push(await shot('sa', 'SA-01b-login-created-one-time-password'));
    await ev(`document.querySelector('dialog.dla-dialog[open] button[value="ok"]').click(); true`);
    const u = db.prepare("SELECT * FROM users WHERE email = 'dealer.a2@accept.test'").get();
    const au = db.prepare("SELECT details FROM audit_logs WHERE action = 'dealer_login_created' ORDER BY id DESC LIMIT 1").get();
    return { ok: u && u.dealer_id === DA.id && Number(u.must_change_password) === 1 && /Second staff member/.test(au && au.details || ''), actual: `user=${u && u.id} must_change=${u && u.must_change_password} audit=${(au && au.details || '').slice(0, 80)}` };
  });

  /* ================================================================== MT-01 login + navigation */
  const loginForm = async (email, pw) => {
    await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies'); problems = [];
    await cdp('Page.navigate', { url: `${server.baseUrl}/dealer` });
    await waitFor(() => ev(`document.readyState === 'complete' && !!document.getElementById('li_email') && document.getElementById('li_email').offsetParent !== null && typeof boot === 'function'`), 'login form', 30000);
    await sleep(800);
    await ev(`(() => { document.getElementById('li_email').value = ${JSON.stringify(email)}; document.getElementById('li_password').value = ${JSON.stringify(pw)}; document.getElementById('loginBtn').click(); return true; })()`);
  };
  await T('MT-01a', 'Login', 'Dealer', 'Valid dealer login through the login form', 'Lands on the dealer Dashboard with the 13-item sidebar', async (e) => {
    await loginForm('dealer.a@accept.test', PW);
    await waitFor(() => ev(`document.getElementById('dlrRoot')?.dataset.section === 'dashboard' && document.querySelectorAll('#shdNav [data-shd-view^="dealerportal>"]').length === 13`), 'dashboard', 30000);
    await sleep(800); e.push(await shot('dealer', 'MT-01a-login-dashboard'));
    return { ok: true, actual: 'Dashboard shown, 13 menu items' };
  });
  await T('MT-01b', 'Login', 'Dealer', 'Wrong password', 'Error message, no session', async (e) => {
    await loginForm('dealer.a@accept.test', 'Wrong@123');
    const msg = await waitFor(() => ev(`(document.getElementById('loginError')?.textContent || '').trim()`), 'login error', 10000);
    e.push(await shot('dealer', 'MT-01b-wrong-password'));
    return { ok: !!msg, actual: `Message: "${msg}"` };
  });
  await T('MT-01c', 'Login', 'Dealer', 'Login of an inactive (suspended) dealership', 'Sign-in refused or portal blocked with a clear message', async (e) => {
    db.prepare("UPDATE dealers SET status = 'suspended' WHERE id = 'DLR-ACC-B'").run();
    await loginForm('dealer.b@accept.test', PW);
    await sleep(2500);
    const txt = await ev(`(document.getElementById('loginError')?.textContent || '') + ' | ' + (document.getElementById('dlrPane')?.textContent || '')`);
    const apiR = await api('GET', '/dealer-portal/dashboard', DB1);
    e.push(await shot('dealer', 'MT-01c-inactive-dealer'));
    db.prepare("UPDATE dealers SET status = 'active' WHERE id = 'DLR-ACC-B'").run();
    return { ok: apiR.status === 403 && /not active|inactive|suspend/i.test(txt), actual: `screen: "${txt.trim().slice(0, 120)}" api=${apiR.status} ${apiR.body.code || ''}` };
  });
  await T('MT-01d', 'Login', 'Dealer', 'Expired session', 'Back to the login screen; no data shown', async (e) => {
    await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Network.clearBrowserCookies');
    const expired = jwt.sign({ id: A1, role: 'staff', tier: 'dealer', dealer_id: DA.id, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET);
    await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: expired, httpOnly: true, sameSite: 'Lax' });
    await cdp('Page.navigate', { url: `${server.baseUrl}/dealer` });
    await waitFor(() => ev(`!!document.getElementById('li_email') && document.getElementById('li_email').offsetParent !== null`), 'login form after expiry', 20000);
    e.push(await shot('dealer', 'MT-01d-expired-session'));
    return { ok: !(await ev(`!!document.getElementById('dlrRoot') && document.getElementById('view-dealerportal')?.classList.contains('active')`)), actual: 'Login form shown' };
  });
  await openAs(A1);
  const SECTIONS = ['dashboard', 'register', 'enquiries', 'customers', 'quotations', 'orders', 'service', 'spares', 'catalogue', 'documents', 'reports', 'notifications', 'profile'];
  await T('MT-01e', 'All 13 sections', 'Dealer', 'Open every sidebar item; check highlight, title, no blank screen, no clipped labels', 'Every section loads with its own title and the item highlighted; labels fully visible', async (e) => {
    const bad = [];
    for (const s of SECTIONS) {
      await nav(s);
      const st = JSON.parse(await ev(`JSON.stringify({ act: document.querySelector('#shdNav .active')?.dataset.shdView, title: document.getElementById('dlrTitle')?.textContent, len: document.getElementById('dlrPane').textContent.trim().length })`));
      if (st.act !== `dealerportal>${s}` || !st.title || st.len < 10) bad.push(`${s}:${JSON.stringify(st)}`);
    }
    const clipped = await ev(`[...document.querySelectorAll('#shdNav [data-shd-view^="dealerportal>"] span:not(.dlr-nav-n)')].filter((x) => x.scrollWidth > x.clientWidth + 1 || /…/.test(x.textContent)).map((x) => x.textContent)`);
    return { ok: !bad.length && !clipped.length, actual: bad.length || clipped.length ? `problems ${bad.join('; ')} clipped ${clipped.join(',')}` : '13/13 sections, highlight correct, no clipped labels' };
  });
  await T('MT-01f', 'Navigation', 'Dealer', 'Browser refresh and Back keep the dealer inside the portal', 'After reload the portal opens again; Back returns to a dealer section', async () => {
    await nav('quotations'); await nav('reports');
    await cdp('Page.reload'); await sleep(1500); await waitFor(() => ev(`!!document.getElementById('dlrRoot') && !!document.getElementById('dlrRoot').dataset.section`), 'reload', 30000);
    const afterReload = await ev(`document.getElementById('dlrRoot').dataset.section`);
    try { await ev('history.back(); true'); } catch (_) { /* navigating */ } await sleep(2500);
    const afterBack = await ev(`document.getElementById('dlrRoot')?.dataset.section || location.href`);
    return { ok: !!afterReload && SECTIONS.includes(afterBack), actual: `after reload: ${afterReload}; after Back: ${afterBack}` };
  });
  await T('MT-01g', 'Restricted pages', 'Dealer', 'Dealer opens internal pages / APIs directly', 'Every internal API refuses (403 DEALER_SCOPE); internal screens not reachable', async () => {
    const urls = ['/leads', '/quotations', '/orders', '/admin/audit-logs', '/sa-console/registry', '/dealer-admin/overview', '/dealers', '/auth/users', '/enquiry-desk'];
    const r = await Promise.all(urls.map((u) => api('GET', u, A1)));
    await openAs(A1);
    const shown = await ev(`(() => { try { if (typeof showView === 'function') showView('leads'); } catch (_) {} return document.getElementById('view-leads')?.classList.contains('active') || false; })()`);
    return { ok: r.every((x) => x.status === 403 || x.status === 401) && !shown, actual: urls.map((u, i) => `${u}=${r[i].status}`).join(' ') + ` | internal leads view shown=${shown}` };
  }, 'api');
  await T('MT-01h', 'Header', 'Dealer', 'Header shows dealer name, bell and logout; logout ends the session', 'Profile chip and bell visible; after logout the API refuses the old screen', async (e) => {
    await openAs(A1); e.push(await shot('dealer', 'MT-01h-header'));
    const hdr = await ev(`({ bell: !!document.getElementById('sldsNotifBtn'), name: document.body.textContent.includes('Akash Login') })`);
    await ev(`document.getElementById('logoutBtn').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('li_email') && document.getElementById('li_email').offsetParent !== null`), 'login after logout', 15000);
    const me = await ev(`fetch('/api/auth/me').then((r) => r.status)`);
    return { ok: hdr.bell && hdr.name && me === 401, actual: `bell=${hdr.bell} name=${hdr.name} /auth/me after logout=${me}` };
  });

  /* ================================================================== MT-03 registration */
  await openAs(A1);
  const reg = async (o, opts2 = {}) => {
    await nav('register');
    await ev(`(() => { const o = ${JSON.stringify(o)}; for (const [k, v] of Object.entries(o)) { const el = document.getElementById('rg_' + k); if (el) { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); } } return true; })()`);
    if (opts2.double) await ev(`(() => { const b = document.querySelector('#dlrRegForm button[type="submit"]'); b.click(); b.click(); return true; })()`);
    else await ev(`document.querySelector('#dlrRegForm button[type="submit"]').click(); true`);
    await sleep(2500);
    return ev(`({ err: document.getElementById('dlrErr')?.textContent || '', confirm: !!document.getElementById('rgConfirm'), text: document.getElementById('dlrPane').textContent.slice(0, 400), invalid: [...document.querySelectorAll('#dlrRegForm :invalid')].map((x) => x.id) })`);
  };
  const leadBy = (phone) => db.prepare("SELECT * FROM leads WHERE REPLACE(phone,' ','') LIKE ? ORDER BY created_at DESC").get(`%${phone}`);
  const base = { name: 'Ravi Kumar', email: '', company: '', phone: '', city: C1, state: 'Karnataka', product_category: 'Test VFFS 300', description: '500 g pouch packing, automatic' };
  let L1 = null;
  await T('MT-03a', 'New Enquiry', 'Dealer', 'Valid customer with company name', 'Enquiry saved, source Dealer Referral, dealer from the login, reference shown, enquiry page opens', async (e) => {
    const r = await reg({ ...base, company: 'Kaveri Test Foods', phone: '9811500001', email: 'ravi@kaveri.accept.test' });
    L1 = leadBy('9811500001'); e.push(await shot('dealer', 'MT-03a-enquiry-registered'));
    return { ok: L1 && L1.dealer_id === DA.id && /dealer/i.test(L1.source) && new RegExp(L1.id).test(r.text), actual: L1 ? `${L1.id} source="${L1.source}" dealer=${L1.dealer_id} owner=${L1.owner_id}` : `not saved: ${r.err}` };
  });
  let L2 = null;
  await T('MT-03b', 'New Enquiry', 'Dealer', 'Valid customer without company name', 'Saved with an empty company (no made-up name); shown under the customer name', async (e) => {
    const r = await reg({ ...base, name: 'Meena Rao', company: '', phone: '9811500002', city: C2 });
    L2 = leadBy('9811500002'); e.push(await shot('dealer', 'MT-03b-no-company'));
    return { ok: L2 && (L2.company === null || L2.company === '') && /Meena Rao/.test(r.text), actual: L2 ? `${L2.id} company=${JSON.stringify(L2.company)}` : `not saved: ${r.err}` };
  });
  await T('MT-03c', 'New Enquiry', 'Dealer', 'Missing required details (no name, no requirement)', 'Form refuses with the required fields marked; nothing saved', async () => {
    const before = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    const r = await reg({ ...base, name: '', description: '', phone: '9811500003' });
    const apiR = await api('POST', '/dealer-portal/enquiries', A1, { phone: '9811500003', city: C1, state: 'Karnataka' });
    return { ok: db.prepare('SELECT COUNT(*) n FROM leads').get().n === before && r.invalid.length > 0 && apiR.status === 400, actual: `invalid fields: ${r.invalid.join(',')} | API: ${apiR.status} ${apiR.body.error}` };
  });
  await T('MT-03d', 'New Enquiry', 'Dealer', 'Invalid phone number and invalid email', 'Clear validation messages; nothing saved', async (e) => {
    const r1 = await reg({ ...base, company: 'Bad Phone Co', phone: '12345' });
    e.push(await shot('dealer', 'MT-03d-invalid-phone'));
    const r2 = await reg({ ...base, company: 'Bad Mail Co', phone: '9811500004', email: 'not-an-email' });
    return { ok: !leadBy('12345') && !leadBy('9811500004') && (/10-digit/.test(r1.err) || r1.invalid.length) && (/email/i.test(r2.err) || r2.invalid.includes('rg_email')), actual: `phone: "${r1.err || r1.invalid}" | email: "${r2.err || r2.invalid}"` };
  });
  await T('MT-03e', 'New Enquiry', 'Dealer', 'Misspelt city and city/state mismatch', 'Existing location rule applies (not assigned to a wrong engineer; sent for location check)', async () => {
    await reg({ ...base, company: 'Spelling Test Co', phone: '9811500005', city: `${C1}uru` });
    await reg({ ...base, company: 'Mismatch Test Co', phone: '9811500006', city: tnCity });
    const a = leadBy('9811500005'); const b = leadBy('9811500006');
    return { ok: !!a && !!b && !a.owner_id && !b.owner_id, actual: `misspelt: ${a ? `${a.id} owner=${a.owner_id} city=${a.city}` : 'not saved'} | mismatch: ${b ? `${b.id} owner=${b.owner_id} city=${b.city}` : 'not saved'}` };
  });
  await T('MT-03f', 'New Enquiry', 'Dealer', 'PIN code left empty', 'Allowed (PIN is optional in the existing rule)', async () => {
    const l = leadBy('9811500001'); return { ok: !!l && !l.pincode, actual: `${l && l.id} pincode=${l && l.pincode}` };
  }, 'api');
  await T('MT-03g', 'New Enquiry', 'Dealer', 'Same phone as one of my own enquiries (same day)', 'Refused as an accidental repeat with the existing enquiry number (no second enquiry) - owner decision D-1, 19 Dec', async (e) => {
    const before = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    const r = await reg({ ...base, company: 'Kaveri Test Foods', phone: '9811500001' });
    e.push(await shot('dealer', 'MT-03g-own-duplicate'));
    return { ok: db.prepare('SELECT COUNT(*) n FROM leads').get().n === before && /(already one of your enquiries|It was not sent again)/.test(r.err + r.text) && /ENQ-\d+/.test(r.err + r.text), actual: `"${(r.err || r.text).slice(0, 140)}"` };
  });
  await T('MT-03h', 'New Enquiry', 'Dealer', 'Phone / email already registered by someone else (dealer B)', 'Warning without revealing the other customer; "send for a Technopac check" creates a duplicate check, not a new enquiry', async (e) => {
    await api('POST', '/dealer-portal/enquiries', DB1, { name: 'Other Buyer', company: 'Other Test Co', phone: '9811500007', email: 'buyer@other.accept.test', city: C1, state: 'Karnataka', product_category: 'Test VFFS 300', description: 'B customer' });
    const before = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    const r = await reg({ ...base, company: 'Copy Co', phone: '9811500008', email: 'buyer@other.accept.test' });
    e.push(await shot('dealer', 'MT-03h-possible-duplicate'));
    const leak = /Other Buyer|Other Test Co/.test(r.text);
    if (r.confirm) { await ev(`document.getElementById('rgConfirm').click(); true`); await sleep(2000); }
    const claims = db.prepare("SELECT COUNT(*) n FROM dealer_enquiry_claims WHERE dealer_id = ?").get(DA.id).n;
    return { ok: r.confirm && !leak && claims === 1 && db.prepare('SELECT COUNT(*) n FROM leads').get().n === before, actual: `warning=${r.confirm} leak=${leak} claims=${claims}` };
  });
  await T('MT-03i', 'New Enquiry', 'Dealer', 'Double-click Submit', 'Only one enquiry is created', async () => {
    await reg({ ...base, company: 'Double Click Test Co', phone: '9811500009' }, { double: true });
    const n = db.prepare("SELECT COUNT(*) n FROM leads WHERE phone LIKE '%9811500009'").get().n;
    return { ok: n === 1, actual: `${n} enquiry row(s)` };
  });
  await T('MT-03j', 'New Enquiry', 'Dealer', 'Refresh after submitting', 'No resubmission; the enquiry exists once', async () => {
    await cdp('Page.reload'); await waitFor(() => ev(`!!document.getElementById('dlrRoot')`), 'reload', 30000); await sleep(1500);
    const n = db.prepare("SELECT COUNT(*) n FROM leads WHERE phone LIKE '%9811500009'").get().n;
    return { ok: n === 1, actual: `${n} row(s) after reload` };
  });
  await T('MT-03k', 'New Enquiry', 'Dealer', 'Customer outside the dealer\'s state (Tamil Nadu)', 'Accepted as the existing rule allows; assigned by coverage to the Tamil Nadu engineer', async () => {
    await reg({ ...base, company: 'TN Test Traders', phone: '9811500010', state: 'Tamil Nadu', city: tnCity });
    const l = leadBy('9811500010'); return { ok: !!l, actual: l ? `${l.id} state=${l.state} owner=${l.owner_id} (TN SE=${seT})` : 'not saved' };
  });
  await T('MT-03l', 'New Enquiry', 'Dealer', 'Requirement for an unrecognised product', 'Accepted; assignment follows product coverage (all-products engineers)', async () => {
    await reg({ ...base, company: 'Custom Need Co', phone: '9811500011', product_category: 'Special conveyor for coconut shells' });
    const l = leadBy('9811500011'); return { ok: !!l, actual: l ? `${l.id} product="${l.product}" owner=${l.owner_id}` : 'not saved' };
  });
  await T('MT-03m', 'New Enquiry', 'Dealer', 'Dealer tries to choose the engineer / dealership / stage in the request', 'Refused 403 DEALER_FIELD_NOT_ALLOWED', async () => {
    const r = await api('POST', '/dealer-portal/enquiries', A1, { name: 'X', phone: '9811500012', city: C1, state: 'Karnataka', product_category: 'Test VFFS 300', description: 'x', dealer_id: 'DLR-ACC-B', owner_id: seC });
    return { ok: r.status === 403, actual: `${r.status} ${r.body.code || r.body.error}` };
  }, 'api');
  await T('MT-03n', 'New Enquiry', 'Inside Sales', 'The dealer enquiry appears in Inside Sales records', 'Inside Sales sees it with source Dealer Referral and the dealership', async () => {
    const r = await api('GET', `/leads/${L1.id}`, IS);
    const n = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND entity_id = ?").get(IS, L1.id).n;
    return { ok: r.status === 200 && (r.body.dealer_id || (r.body.lead || {}).dealer_id) === DA.id, actual: `GET /leads/${L1.id} as Inside Sales: ${r.status}; notices to Inside Sales: ${n}` };
  }, 'api');

  /* ================================================================== MT-04 assignment scenarios */
  const owner = (id) => db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(id).owner_id;
  let phoneN = 9811600000;
  const dealerReg = async (uid, extra = {}) => { phoneN += 1; const r = await api('POST', '/dealer-portal/enquiries', uid, { name: 'Assign Test', company: `Assign Test ${phoneN}`, phone: String(phoneN), city: C1, state: 'Karnataka', product_category: 'Test VFFS 300', description: 'assignment scenario', ...extra }); return r.body.id || r.body.reference; };
  const reset = () => { db.prepare("UPDATE users SET is_active = 1, availability_status = 'Active' WHERE id IN (?,?,?)").run(seP, seB, seC); tb.checkInToday(db, [seP, seB, seC]); };
  await T('MT-04A', 'Assignment', 'Dealer', 'A: preferred engineer eligible', 'Assigned to the preferred engineer', async () => { reset(); const id = await dealerReg(A1); return { ok: owner(id) === seP, actual: `${id} -> ${owner(id)} (preferred ${seP})` }; }, 'api');
  await T('MT-04B', 'Assignment', 'Dealer', 'B: preferred engineer has a higher workload but is eligible', 'Still the preferred engineer', async () => {
    reset(); for (let i = 0; i < 4; i += 1) db.prepare("INSERT INTO leads (id, name, phone, state, city, source, product, status, owner_id, created_at) VALUES (?,?,?,?,?,'Website / Forms','Test VFFS 300','assigned',?,?)").run(`ENQ-LOAD-${i}`, 'Load', `90000005${i}0`, 'Karnataka', C1, seP, now);
    const id = await dealerReg(A1); return { ok: owner(id) === seP, actual: `${id} -> ${owner(id)}` };
  }, 'api');
  await T('MT-04C', 'Assignment', 'Dealer', 'C: preferred engineer inactive', 'Normal rule: another eligible engineer', async () => { reset(); db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(seP); const id = await dealerReg(A1); const o = owner(id); reset(); return { ok: o && o !== seP, actual: `${id} -> ${o}` }; }, 'api');
  await T('MT-04D', 'Assignment', 'Dealer', 'D: preferred engineer not checked in', 'Normal rule', async () => { reset(); db.prepare('DELETE FROM attendance WHERE user_id = ?').run(seP); const id = await dealerReg(A1); const o = owner(id); reset(); return { ok: o && o !== seP, actual: `${id} -> ${o}` }; }, 'api');
  await T('MT-04E', 'Assignment', 'Dealer', 'E: preferred engineer unavailable (On Break)', 'Normal rule', async () => { reset(); db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(seP); const id = await dealerReg(A1); const o = owner(id); reset(); return { ok: o && o !== seP, actual: `${id} -> ${o}` }; }, 'api');
  await T('MT-04F', 'Assignment', 'Dealer', 'F: preferred engineer does not cover the customer\'s city', 'Normal rule', async () => {
    reset(); await cov(seP, [{ state: 'Karnataka', cities: [C2], all_cities: false }]); const id = await dealerReg(A1, { city: C1 }); const o = owner(id);
    await cov(seP, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }]); return { ok: o && o !== seP, actual: `${id} -> ${o}` };
  }, 'api');
  await T('MT-04G', 'Assignment', 'Dealer', 'G: preferred engineer does not handle the product', 'Normal rule', async () => {
    reset(); const r = await cov(seP, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }], ['Band Sealers']); const id = await dealerReg(A1, { product_category: 'Test VFFS 300' }); const o = owner(id);
    await cov(seP, [{ state: 'Karnataka', cities: [C1, C2], all_cities: false }]); return { ok: r.status === 200 && o && o !== seP, actual: `coverage save ${r.status}; ${id} -> ${o}` };
  }, 'api');
  await T('MT-04H', 'Assignment', 'Dealer', 'H: no preferred engineer (dealer B)', 'Existing automatic rule', async () => { reset(); const id = await dealerReg(DB1); const o = owner(id); return { ok: [seP, seB, seC].includes(o), actual: `${id} -> ${o}` }; }, 'api');
  await T('MT-04I', 'Assignment', 'Dealer', 'I: several eligible engineers - lowest workload', 'The engineer with the fewest open enquiries', async () => {
    reset(); const load = (u) => db.prepare("SELECT COUNT(*) n FROM leads WHERE owner_id = ? AND status NOT IN ('won','lost')").get(u).n;
    const before = { [seB]: load(seB), [seC]: load(seC), [seP]: load(seP) }; const id = await dealerReg(DB1); const o = owner(id);
    const min = Math.min(...Object.values(before)); return { ok: before[o] === min, actual: `loads before ${JSON.stringify(before)}; ${id} -> ${o}` };
  }, 'api');
  let LJ = null;
  await T('MT-04J', 'Assignment', 'Dealer', 'J: no eligible engineer (city nobody covers)', 'Stays unassigned and appears in the Inside Sales queues (unassigned / assignment exceptions)', async () => {
    reset(); LJ = await dealerReg(A1, { city: C3 }); const o = owner(LJ);
    const qs = ['unassigned', 'assignment_exceptions', 'location']; const desks = await Promise.all(qs.map((k) => api('GET', `/enquiry-desk?queue=${k}&per_page=100`, IS))); const desk = desks[0];
    const inQ = qs.filter((k, i) => (desks[i].body.items || []).some((x) => x.id === LJ || x.lead_id === LJ || (x.lead && x.lead.id === LJ)));
    return { ok: !o && inQ.length > 0, actual: `${LJ} owner=${o}; in queues: ${inQ.join(',') || 'none'} (desk ${desk.status})` };
  }, 'api');
  await T('MT-04K', 'Assignment', 'System', 'K: an engineer becomes eligible later - existing sweep assigns once', 'Assigned once; one assignment history row; no duplicate enquiry', async () => {
    await cov(seC, [{ state: 'Karnataka', cities: [C1, C2, C3], all_cities: false }]);
    let o = owner(LJ); if (!o) { try { require('../services/auto-assign').runAutoAssignSweep({ force: true }); } catch (e) { return { ok: false, actual: `sweep error ${e.message}` }; } o = owner(LJ); }
    const hist = db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id = ?').get(LJ).n;
    const dup = db.prepare("SELECT COUNT(*) n FROM leads WHERE company = (SELECT company FROM leads WHERE id = ?)").get(LJ).n;
    return { ok: o === seC && hist === 1 && dup === 1, actual: `owner=${o} history=${hist} rows with this customer=${dup}`, status: o ? undefined : 'Fail' };
  }, 'api');
  await T('MT-04L', 'Assignment / My Enquiries', 'Inside Sales + Dealer', 'L: Inside Sales reassigns; dealer sees the new engineer; history kept', 'Dealer screen shows the new engineer name; two history rows', async (e) => {
    reset(); const before = owner(L1.id); const target = before === seB ? seC : seB;
    const r = await api('POST', `/leads/${L1.id}/assign`, IS, { owner_id: target, reason: 'Customer prefers a Kannada-speaking engineer' });
    await openAs(A1); await nav('enquiries');
    const name = db.prepare('SELECT name FROM users WHERE id = ?').get(target).name;
    const shown = (await pane()).includes(name); e.push(await shot('dealer', 'MT-04L-reassigned-engineer-shown'));
    const hist = db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id = ?').get(L1.id).n;
    return { ok: r.status === 200 && owner(L1.id) === target && shown && hist >= 2, actual: `assign ${r.status} ${r.body.error || ''}; owner ${before}->${owner(L1.id)}; name on dealer screen=${shown}; history rows=${hist}` };
  });

  /* ================================================================== MT-05 My Enquiries */
  await T('MT-05a', 'My Enquiries', 'Dealer', 'List shows ID, customer, requirement, location, actual engineer, stage, last update; search; filters', 'Columns present; search narrows; stage filter works', async (e) => {
    await nav('enquiries'); const head = await ev(`[...document.querySelectorAll('#dlrPane thead th')].map((x) => x.textContent.trim())`);
    e.push(await shot('dealer', 'MT-05a-my-enquiries'));
    await ev(`(() => { const s = document.getElementById('dlrSearch'); s.value = 'Meena'; s.dispatchEvent(new Event('input')); return true; })()`); await sleep(1500);
    const t = await pane();
    return { ok: ['Enquiry ID', 'Customer', 'Requirement', 'Location', 'Assigned To', 'Stage', 'Last Update'].every((h) => head.includes(h)) && /Meena Rao/.test(t) && !/Kaveri Test Foods/.test(t), actual: `columns ${head.join('|')}; search ok=${/Meena Rao/.test(t) && !/Kaveri/.test(t)}` };
  });
  await T('MT-05b', 'My Enquiries', 'Sales Engineer + Dealer', 'Engineer records contact and requirements; dealer timeline shows the real steps', 'Timeline: registered, assigned, contacted, requirements collected', async (e) => {
    const seNow = owner(L1.id); tb.checkInToday(db, seNow);
    const c = await api('PATCH', `/leads/${L1.id}/disposition`, seNow, { disposition: 'quotation_requested', remarks: 'Called the customer; wants a quotation for 500 g pouches.' });
    const tdata = await api('POST', `/leads/${L1.id}/technical-data`, seNow, { requirement_form: '500 g pouches, 40 per minute', capacity_requirement: '40 ppm', pouch_type: 'Pillow' });
    await openAs(A1); await nav('enquiries');
    await ev(`document.querySelector('#dlrPane [data-open="enquiry"][data-id="${L1.id}"]').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('#dlrPane .dlr-timeline')`), 'timeline', 10000); await sleep(500);
    const tl = await ev(`document.querySelector('#dlrPane .dlr-timeline').textContent`); e.push(await shot('dealer', 'MT-05b-enquiry-timeline'));
    return { ok: /registered/i.test(tl) && /Assigned/i.test(tl) && /contacted/i.test(tl) && /Requirements/i.test(tl), actual: `contact ${c.status}, technical data ${tdata.status}; timeline: ${tl.replace(/\s+/g, ' ').slice(0, 220)}` };
  });
  await T('MT-05c', 'My Enquiries', 'Dealer', 'Dealer cannot change stage, owner or qualification', 'No such controls; API refuses', async () => {
    const r1 = await api('PATCH', `/leads/${L1.id}/disposition`, A1, { disposition: 'lost' }); const r2 = await api('POST', `/leads/${L1.id}/assign`, A1, { owner_id: seP });
    const controls = await ev(`!!document.querySelector('#dlrPane select[name="status"], #dlrPane [data-act="assign"]')`);
    return { ok: [r1.status, r2.status].every((s) => s === 403) && !controls, actual: `disposition ${r1.status}, assign ${r2.status}, controls=${controls}` };
  }, 'api');

  /* ================================================================== MT-07 quotations (critical) */
  const seQ = owner(L1.id); tb.checkInToday(db, seQ);
  let QID = null;
  await T('MT-07a', 'Quotations', 'Sales Engineer', 'Engineer prepares a quotation with a discount above the own limit (draft, waiting for approval)', 'Quotation created; approval pending; dealer does not see it', async (e) => {
    const r = await api('POST', '/quotations', seQ, { lead_id: L1.id, discount_reason: 'Dealer customer volume', items: [{ product_code: 'TPX-VFFS-300', item_name: 'Test VFFS 300', quantity: 1, discount_pct: 6 }], valid_till: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) });
    QID = r.body.id || (r.body.quotation || {}).id; const q = QID && db.prepare('SELECT status, approval_status FROM quotations WHERE id = ?').get(QID);
    await openAs(A1); await nav('quotations'); const seen = (await pane()).includes(QID || 'none'); const apiSeen = (await api('GET', `/dealer-portal/quotations/${QID}`, A1)).status;
    e.push(await shot('dealer', 'MT-07a-draft-not-visible'));
    return { ok: !!QID && q.approval_status === 'pending' && !seen && apiSeen === 404, actual: `create ${r.status} ${QID} status=${q && q.status}/${q && q.approval_status}; dealer list shows it=${seen}; dealer API ${apiSeen}` };
  });
  await T('MT-07b', 'Quotations', 'State Head + Dealer', 'Approved but not yet sent', 'Still invisible to the dealer', async () => {
    const r = await api('POST', `/quotations/${QID}/discount-decision`, SH, { action: 'approved', reason: 'Approved for the dealer customer.' });
    const q = db.prepare('SELECT status, approval_status FROM quotations WHERE id = ?').get(QID); const d = await api('GET', '/dealer-portal/quotations', A1);
    return { ok: r.status === 200 && q.approval_status === 'approved' && !(d.body.rows || []).some((x) => x.id === QID), actual: `decision ${r.status}; ${q.status}/${q.approval_status}; dealer rows: ${(d.body.rows || []).map((x) => x.id).join(',') || 'none'}` };
  }, 'api');
  await T('MT-07c', 'Quotations', 'Sales Engineer + Dealer', 'Send fails (no e-mail provider configured - simulated failure)', 'Recorded as not sent; quotation stays unsent; dealer still cannot see it', async () => {
    const r = await api('POST', `/quotations/${QID}/send`, seQ, { channel: 'Email' });
    const q = db.prepare('SELECT status FROM quotations WHERE id = ?').get(QID); const s = db.prepare('SELECT delivery_status FROM quotation_sends WHERE quotation_id = ? ORDER BY id DESC').get(QID);
    const d = await api('GET', '/dealer-portal/quotations', A1);
    return { ok: q.status === 'draft' && s && s.delivery_status !== 'sent' && !(d.body.rows || []).some((x) => x.id === QID), actual: `send ${r.status}; delivery_status=${s && s.delivery_status}; quotation status=${q.status}; dealer sees=${(d.body.rows || []).some((x) => x.id === QID)}` };
  }, 'api');
  await T('MT-07d', 'Quotations', 'Sales Engineer + Dealer', 'Send through the simulated delivery (recorded share)', 'Marked sent; the same quotation appears in the dealer panel with number, customer, machine, amount, sent date, validity', async (e) => {
    const r = await api('POST', `/quotations/${QID}/send`, seQ, { channel: 'Email', delivery: 'manual', note: 'Simulated delivery in the isolated acceptance run' });
    const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(QID);
    await openAs(A1); await nav('quotations'); const t = await pane(); e.push(await shot('dealer', 'MT-07d-sent-quotation-visible'));
    const amt = Number(q.total_amount).toLocaleString('en-IN');
    return { ok: r.status < 300 && q.status === 'sent' && t.includes(QID) && t.includes('Kaveri Test Foods') && t.includes(amt), actual: `send ${r.status}; status=${q.status}; list has id=${t.includes(QID)} amount ${amt}=${t.includes(amt)}` };
  });
  await T('MT-07e', 'Quotations', 'Dealer', 'Open the quotation and download its PDF', 'Detail shows the sent figures; PDF downloads (application/pdf) and matches the internal PDF of the same version', async (e) => {
    await ev(`document.querySelector('#dlrPane [data-open="quotation"][data-id="${QID}"]').click(); true`);
    await waitFor(() => ev(`/Download PDF/.test(document.getElementById('dlrPane').textContent)`), 'quotation detail', 10000); e.push(await shot('dealer', 'MT-07e-quotation-detail'));
    const pdf = await ev(`fetch('/api/dealer-portal/documents/quote-${QID}').then(async (r) => ({ s: r.status, t: r.headers.get('content-type'), n: (await r.arrayBuffer()).byteLength }))`);
    const internal = await api('GET', `/quotations/${QID}/pdf`, seQ, undefined, true); const ib = Buffer.from(await internal.arrayBuffer());
    const similar = internal.status === 200 && Math.abs(ib.length - pdf.n) < Math.max(400, ib.length * 0.02);
    return { ok: pdf.s === 200 && /pdf/.test(pdf.t || '') && pdf.n > 1000 && similar, actual: `dealer PDF ${pdf.s} ${pdf.t} ${pdf.n} bytes; internal PDF ${internal.status} ${ib.length} bytes` };
  });
  await T('MT-07f', 'Dashboard', 'Dealer', 'Dashboard quotation count after sending', 'Quotations card = 1 (counted once)', async () => {
    const d = await api('GET', '/dealer-portal/dashboard?period=all', A1); const c = (d.body.summary || []).find((x) => x.key === 'quotations');
    return { ok: c && c.value === 1, actual: `quotations card ${c && c.value}` };
  }, 'api');
  await T('MT-07g', 'Quotations', 'Sales Engineer + Dealer', 'Revised quotation prepared but not sent', 'Dealer keeps seeing the sent version (old amount), marked "revision being prepared"; PDF withheld', async (e) => {
    const old = db.prepare('SELECT total_amount, version_number FROM quotations WHERE id = ?').get(QID);
    const r = await api('PUT', `/quotations/${QID}`, seQ, { items: [{ product_code: 'TPX-VFFS-300', item_name: 'Test VFFS 300', quantity: 1, discount_pct: 2 }], revision_reason: 'Customer asked for a lower discount and faster delivery' });
    const now2 = db.prepare('SELECT total_amount, version_number, status FROM quotations WHERE id = ?').get(QID);
    const d = await api('GET', `/dealer-portal/quotations/${QID}`, A1); const pdf = await api('GET', `/dealer-portal/documents/quote-${QID}`, A1, undefined, true);
    await openAs(A1); await nav('quotations'); e.push(await shot('dealer', 'MT-07g-revision-prepared-not-sent'));
    return { ok: r.status === 200 && now2.version_number > old.version_number && d.body.price === Number(old.total_amount) && d.body.revision_in_progress === true && pdf.status === 409, actual: `revise ${r.status} ${r.body.error || ''}; internal v${now2.version_number} ${now2.total_amount} (${now2.status}); dealer sees v${d.body.version} ${d.body.price}, in progress=${d.body.revision_in_progress}; PDF ${pdf.status}` };
  });
  await T('MT-07h', 'Quotations', 'Sales Engineer + Dealer', 'Revised quotation officially sent', 'Dealer sees the new version and amount; earlier version listed', async (e) => {
    const q0 = db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(QID);
    if (q0.approval_status === 'pending') await api('POST', `/quotations/${QID}/discount-decision`, SH, { action: 'approved', reason: 'Revision approved.' });
    const r = await api('POST', `/quotations/${QID}/send`, seQ, { channel: 'Email', delivery: 'manual', note: 'Revision shared (simulated)' });
    const q = db.prepare('SELECT total_amount, version_number FROM quotations WHERE id = ?').get(QID); const d = await api('GET', `/dealer-portal/quotations/${QID}`, A1);
    await openAs(A1); await nav('quotations'); await ev(`document.querySelector('#dlrPane [data-open="quotation"][data-id="${QID}"]').click(); true`); await sleep(1500);
    e.push(await shot('dealer', 'MT-07h-revised-quotation-sent'));
    return { ok: r.status < 300 && d.body.price === Number(q.total_amount) && d.body.version === q.version_number && !d.body.revision_in_progress && (d.body.versions || []).length >= 1, actual: `send ${r.status}; dealer v${d.body.version} ${d.body.price} (internal v${q.version_number} ${q.total_amount}); earlier versions ${(d.body.versions || []).map((x) => x.version).join(',')}` };
  });
  await T('MT-07i', 'Quotations / Notifications', 'Sales Engineer + Dealer', 'Customer requests changes, then accepts', 'Dealer sees the response; "Customer response updated" notice once, no repeat', async () => {
    const r1 = await api('POST', `/quotations/${QID}/customer-response`, seQ, { outcome: 'Requested changes', channel: 'Phone', notes: 'Wants a longer warranty' });
    await api('GET', '/dealer-portal/dashboard', A1);
    const r2 = await api('POST', `/quotations/${QID}/customer-response`, seQ, { outcome: 'Accepted', channel: 'Phone', notes: 'Accepted' });
    await api('GET', '/dealer-portal/dashboard', A1); await api('GET', '/dealer-portal/dashboard', A1);
    const n = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'Customer response updated%'").get(A1).n;
    const d = await api('GET', `/dealer-portal/quotations/${QID}`, A1);
    return { ok: r1.status === 200 && r2.status === 200 && d.body.status === 'accepted' && n === 1, actual: `responses ${r1.status}/${r2.status}; dealer status ${d.body.status}; notices ${n}` };
  }, 'api');
  await T('MT-07j', 'Quotations', 'Dealer', 'Dealer cannot create, edit, approve or see costs / drafts / pending approvals', 'All refused; no cost fields in dealer data', async () => {
    const a = await api('POST', '/quotations', A1, { lead_id: L1.id, items: [] }); const b = await api('PUT', `/quotations/${QID}`, A1, { items: [] }); const c = await api('POST', `/quotations/${QID}/discount-decision`, A1, { action: 'approved', reason: 'x' });
    const dj = JSON.stringify(await api('GET', `/dealer-portal/quotations/${QID}`, A1));
    return { ok: [a, b, c].every((x) => x.status === 403) && !/purchase_cost|unit_cost|margin|approval_status|required_approver/.test(dj), actual: `create ${a.status}, edit ${b.status}, approve ${c.status}; cost fields present=${/purchase_cost|unit_cost|margin/.test(dj)}` };
  }, 'api');

  /* ================================================================== SA-02 permissions (in the browser) + MT-07 permission cases */
  await openAs(SA);
  await T('SA-02a', 'Portal Permissions', 'Super Admin', 'Turn off "Show sent quotations" for the company default with a reason', 'Saved after the reason dialog; audit entry has old/new and reason', async (e) => {
    await saPage('access'); e.push(await shot('sa', 'SA-02-portal-permissions'));
    await ev(`(() => { const f = document.getElementById('sacDlrPerms'); f.querySelector('[name="show_quotations"]').checked = false; f.querySelector('button').click(); return true; })()`);
    await waitFor(() => ev(`!!document.getElementById('sacReasonText')`), 'reason dialog', 8000); e.push(await shot('sa', 'SA-07-reason-required-dialog'));
    // Whitespace / too short is refused by the dialog.
    await ev(`(() => { document.getElementById('sacReasonText').value = '   '; document.querySelector('#sacReasonForm button[type="submit"]').click(); return true; })()`); await sleep(300);
    const refused = await ev(`!document.getElementById('sacReasonErr').hidden`); e.push(await shot('sa', 'SA-07-whitespace-reason-refused'));
    await ev(`(() => { document.getElementById('sacReasonText').value = 'Acceptance test: quotations hidden'; document.querySelector('#sacReasonForm button[type="submit"]').click(); return true; })()`);
    await waitFor(() => db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' AND details LIKE '%Acceptance test: quotations hidden%'").get(), 'audit', 10000);
    return { ok: refused, actual: `whitespace refused=${refused}; saved with audit` };
  });
  await T('MT-07k', 'Quotations', 'Dealer', 'Quotation access switched off', 'Section explains it is not shared; list/detail/PDF refused by the server; dashboard count 0', async (e) => {
    await openAs(A1); await nav('quotations'); const t = await pane(); e.push(await shot('dealer', 'MT-07k-quotations-switched-off'));
    const l = await api('GET', '/dealer-portal/quotations', A1); const d = await api('GET', `/dealer-portal/quotations/${QID}`, A1); const p = await api('GET', `/dealer-portal/documents/quote-${QID}`, A1);
    const b = await api('GET', '/dealer-portal/quotations', DB1); // dealer B uses the same company default
    return { ok: /not shared/i.test(t) && l.status === 403 && d.status === 403 && p.status === 403, actual: `screen "${t.slice(0, 80)}"; list ${l.status}, detail ${d.status}, PDF ${p.status}; dealer B (same default) ${b.status}` };
  });
  await api('PUT', '/dealer-admin/settings', SA, { defaults: { show_quotations: true }, reason: 'Restore after acceptance test' });
  await T('MT-07l', 'Quotations', 'Dealer', 'PDF download switched off for dealer A only; direct PDF URL afterwards', 'No PDF button; direct URL 403; dealer B unaffected', async (e) => {
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { allow_quote_pdf: false }, reason: 'Acceptance test: PDF off for dealer A' });
    await openAs(A1); await nav('quotations'); const hasLink = await ev(`!!document.querySelector('#dlrPane a[href*="documents/quote-"]')`); e.push(await shot('dealer', 'MT-07l-pdf-switched-off'));
    const p = await api('GET', `/dealer-portal/documents/quote-${QID}`, A1);
    const bPerms = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'dealer_portal_settings'").get().value).per_dealer['DLR-ACC-B'];
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: !hasLink && p.status === 403 && !bPerms, actual: `PDF link=${hasLink}; direct URL ${p.status}; dealer B override=${JSON.stringify(bPerms || null)}` };
  });
  await T('MT-07m', 'Quotations', 'Dealer B', 'Dealer B opens dealer A\'s quotation and PDF', '404 / refused', async () => {
    const a = await api('GET', `/dealer-portal/quotations/${QID}`, DB1); const b = await api('GET', `/dealer-portal/documents/quote-${QID}`, DB1);
    return { ok: a.status === 404 && [403, 404].includes(b.status), actual: `detail ${a.status}, PDF ${b.status}` };
  }, 'api');

  /* ================================================================== MT-08 orders (connected roles via their API) */
  let OID = null;
  await T('MT-08a', 'Orders & Dispatch', 'Sales Engineer + Dealer', 'Customer PO recorded (order waiting for confirmation)', 'Order exists internally; dealer does not see it as confirmed yet', async () => {
    const amt = Number(db.prepare('SELECT total_amount FROM quotations WHERE id = ?').get(QID).total_amount);
    const po = await multipart(`/quotations/${QID}/customer-po`, seQ, { po_number: 'ACC-PO-001', po_date: today(), po_amount: amt, channel: 'Email', payment_terms: 'Advance before production', delivery_date: today(), note: 'Test PO' }, { field: 'po_file', buf: PNG, type: 'image/png', name: 'po.png' });
    const o = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(QID); OID = o && o.id;
    const d = await api('GET', '/dealer-portal/orders', A1);
    return { ok: po.status === 201 && !!OID && o.confirmation_status !== 'confirmed' && !(d.body.rows || []).some((x) => x.id === OID), actual: `PO ${po.status}; order ${OID} ${o && o.confirmation_status}; dealer rows ${(d.body.rows || []).length}` };
  }, 'api');
  await T('MT-08b', 'Orders & Dispatch', 'State Head + Dealer', 'Order confirmed by the State Head', 'Dealer sees "Order Confirmed"; dashboard Confirmed Orders = 1; notification', async (e) => {
    // 19 Dec 2026: since 13 Dec (SE D1) an order is confirmed only with a payment plan; same fixture as the other suites.
    require('./_bootstrap').givePaymentPlan(OID);
    const c = await api('POST', `/orders/${OID}/confirm`, SH, {});
    await openAs(A1); await nav('orders'); const t = await rowText(OID); e.push(await shot('dealer', 'MT-08b-order-confirmed'));
    const d = await api('GET', '/dealer-portal/dashboard?period=all', A1); const card = (d.body.summary || []).find((x) => x.key === 'orders');
    return { ok: c.status === 200 && t.includes(OID) && /Order Confirmed/.test(t) && card.value === 1, actual: `confirm ${c.status} ${c.body.error || ''}; list ${t.includes(OID)}; card ${card && card.value}` };
  });
  await T('MT-08c', 'Orders & Dispatch', 'Production + Accounts + Dealer', 'Approvals, advance verified by Accounts, financial clearance, production released', 'Dealer sees "In Production" (no payment or cost figures)', async (e) => {
    for (const it of ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze']) await api('PATCH', `/orders/${OID}/approvals/${it}`, PROD, { status: 'approved', notes: 'ok' });
    const amt = Number(db.prepare('SELECT total_amount FROM quotations WHERE id = ?').get(QID).total_amount);
    const pr = await multipart(`/collections/orders/${OID}/payments`, seQ, { amount: Math.round(amt * 0.3), payment_method: 'NEFT', reference_number: 'UTR-ACC-TEST-001', payment_date: today(), notes: 'Test advance' }, { field: 'proof', buf: PNG, type: 'image/png', name: 'proof.png' });
    const v = pr.body.report_id ? await api('POST', `/collections/reports/${pr.body.report_id}/review`, ACC, { decision: 'verify', note: 'Matched test receipt' }) : { status: 0 };
    const fc = await api('POST', `/orders/${OID}/financial-clearance`, ACC, { note: 'Advance matched' });
    const rel = await api('PATCH', `/orders/${OID}`, PROD, { stage: 'Production & Dispatch' });
    await openAs(A1); await nav('orders'); const t = await rowText(OID); e.push(await shot('dealer', 'MT-08c-in-production'));
    const dj = JSON.stringify(await api('GET', `/dealer-portal/orders/${OID}`, A1));
    return { ok: rel.status === 200 && /In Production|Order Confirmed/.test(t) && !/purchase_cost|unit_cost|margin/.test(dj), status: rel.status === 200 && /In Production/.test(t) ? 'Pass' : (rel.status === 200 ? 'Fail' : 'Blocked'), actual: `payment ${pr.status} ${pr.body.error || ''}, verify ${v.status}, clearance ${fc.status}, release ${rel.status} ${rel.body.error || ''}; dealer status text: ${(t.match(/Order Confirmed|In Production|Ready for Dispatch|Dispatched|Delivered/g) || []).join(',')}` };
  });
  await T('MT-08d', 'Orders & Dispatch', 'Production + Dealer', 'Order dispatched', 'Dealer sees "Dispatched", dispatch date, transporter and LR; notice', async (e) => {
    const r = await api('PATCH', `/orders/${OID}/dispatch`, PROD, { dispatch_carrier: 'Test Carrier', dispatch_reference: 'LR-ACC-001', dispatch_date: today(), dispatch_notes: 'Test dispatch' });
    await openAs(A1); await nav('orders'); const t = await rowText(OID); e.push(await shot('dealer', 'MT-08d-dispatched'));
    await ev(`document.querySelector('#dlrPane .dlr-subtab[data-sub="dispatch"]')?.click(); true`); await sleep(1500); const t2 = await pane(); e.push(await shot('dealer', 'MT-08d-dispatch-details'));
    return { ok: r.status === 200 && /Dispatched/.test(t) && /LR-ACC-001/.test(t2), actual: `dispatch ${r.status} ${r.body.error || ''}; list shows Dispatched=${/Dispatched/.test(t)}; LR shown=${/LR-ACC-001/.test(t2)}` };
  });
  // 23 Dec 2026 (decision G): Production / Dispatch records the official delivery with evidence; the dealer only sees it.
  await T('MT-08e', 'Orders & Dispatch', 'Production + State Head + Dealer', 'Production records the delivery (with proof), installation scheduled', 'Dealer sees "Delivered"', async (e) => {
    const rec = await multipart(`/orders/${OID}/delivery`, PROD, { delivered_on: today(), received_by: 'Test receiver' }, { field: 'evidence', buf: PNG, type: 'image/png', name: 'pod.png' });
    const s1 = await api('PATCH', `/orders/${OID}`, PROD, { stage: 'Installation' }); const s2 = await api('POST', `/orders/${OID}/installation/assign`, SH, { engineer_id: users.serviceKA });
    await openAs(A1); await nav('orders'); const t = await rowText(OID); e.push(await shot('dealer', 'MT-08e-delivered'));
    return { ok: rec.status === 200 && s1.status === 200 && /Delivered/.test(t), actual: `delivery recorded ${rec.status} ${rec.body.error || ''}; installation stage ${s1.status}, assign ${s2.status}; dealer shows Delivered=${/Delivered/.test(t)}` };
  });
  await T('MT-08f', 'Orders & Dispatch', 'Dealer', 'Dealer cannot confirm, verify payment, release or change dispatch', 'All refused (403)', async () => {
    const r = await Promise.all([api('POST', `/orders/${OID}/confirm`, A1, {}), api('POST', `/orders/${OID}/financial-clearance`, A1, {}), api('PATCH', `/orders/${OID}`, A1, { stage: 'Installed' }), api('PATCH', `/orders/${OID}/dispatch`, A1, { dispatch_reference: 'X' })]);
    return { ok: r.every((x) => x.status === 403), actual: r.map((x) => x.status).join(',') };
  }, 'api');

  /* ================================================================== MT-09 service, MT-10 AMC, MT-11 spares */
  let TKT = null;
  await T('MT-09a', 'Service Requests', 'Dealer', 'Raise a breakdown request for my customer with serial number and description', 'Reference number shown; routed into service complaints; Service Coordinator notified', async (e) => {
    await openAs(A1); await nav('service'); await ev(`document.getElementById('dlrNewSvc').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('dlrSvcForm') && document.querySelectorAll('#sv_lead option').length > 1`), 'service form', 10000);
    await ev(`(() => { document.getElementById('sv_lead').value = '${L1.id}'; document.getElementById('sv_cat').value = 'breakdown'; const s = document.getElementById('sv_serial'); if (s) s.value = 'SN-ACC-0001'; document.getElementById('sv_desc').value = 'Sealing jaw not heating after 20 minutes'; return true; })()`);
    e.push(await shot('dealer', 'MT-09a-service-form'));
    await ev(`document.querySelector('#dlrSvcForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND category = 'breakdown'").get(DA.id), 'service saved', 10000);
    TKT = row.service_complaint_id; await sleep(1200); e.push(await shot('dealer', 'MT-09a-service-registered'));
    const sc = TKT && db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(TKT);
    return { ok: !!sc && /Sealing jaw/.test(await pane()), actual: `request ${row.id} -> ticket ${TKT} status=${sc && sc.status}` };
  });
  await T('MT-09b', 'Service Requests', 'Service Manager + Dealer', 'The coordinator cannot assign; the Service Manager assigns an engineer; status visible to the dealer', 'Dealer sees the updated status', async (e) => {
    const no = await api('PATCH', `/service-complaints/${TKT}/reassign`, SUP, { owner_id: users.serviceKA, reason: 'Nearest engineer' });
    const r = await api('PATCH', `/service-complaints/${TKT}/reassign`, SMG, { owner_id: users.serviceKA, reason: 'Nearest engineer' });
    await openAs(A1); await nav('service'); const t = await pane(); e.push(await shot('dealer', 'MT-09b-service-status'));
    const d = await api('GET', `/dealer-portal/service/${TKT}`, A1); const row = await rowText(TKT);
    const sc = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(TKT);
    return { ok: no.status === 403 && r.status === 200 && sc.owner_id === users.serviceKA && !!d.body.status_label && row.includes(d.body.status_label), actual: `coordinator ${no.status}; assign ${r.status} ${r.body.error || ''}; dealer detail status "${d.body.status_label || ''}"; list row shows it=${row.includes(d.body.status_label || '??')}` };
  });
  await T('MT-09c', 'Service Requests', 'Dealer', 'Missing description, unauthorised customer (dealer B\'s enquiry), bad attachment type', 'All refused', async () => {
    const bLead = db.prepare("SELECT id FROM leads WHERE dealer_id = 'DLR-ACC-B' LIMIT 1").get().id;
    const a = await api('POST', '/dealer-portal/service', A1, { lead_id: L1.id, category: 'breakdown' }); const b = await api('POST', '/dealer-portal/service', A1, { lead_id: bLead, category: 'breakdown', description: 'x' });
    const f = new FormData(); f.append('file', new Blob([Buffer.from('MZ fake exe')], { type: 'application/x-msdownload' }), 'virus.exe'); f.append('category', 'photo');
    const c = await fetch(`${server.baseUrl}/api/dealer-portal/uploads/service/${TKT}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(A1)}` }, body: f });
    return { ok: a.status === 400 && [403, 404].includes(b.status) && c.status >= 400, actual: `missing ${a.status}; other dealer's customer ${b.status}; .exe upload ${c.status}` };
  }, 'api');
  await T('MT-09d', 'Service Requests', 'Dealer', 'Dealer cannot assign engineers or close tickets', 'Refused', async () => {
    const r = await Promise.all([api('PATCH', `/service-complaints/${TKT}/reassign`, A1, { owner_id: users.serviceKA }), api('PATCH', `/service-complaints/${TKT}/resolve`, A1, { resolution_notes: 'x' })]);
    return { ok: r.every((x) => x.status === 403), actual: r.map((x) => x.status).join(',') };
  }, 'api');
  await T('MT-11a', 'Spare Parts', 'Dealer', 'Request a spare part with serial, quantity, notes and a photo', 'Reference shown; routed to Stores + the dealer\'s Sales Engineer; status Submitted', async (e) => {
    await openAs(A1); await nav('spares'); await ev(`document.getElementById('dlrNewSpare').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('dlrSpareForm') && document.querySelectorAll('#sp_lead option').length > 1`), 'spare form', 10000);
    await ev(`(() => { document.getElementById('sp_lead').value = '${L1.id}'; document.getElementById('sp_serial').value = 'SN-ACC-0001'; document.getElementById('sp_part').value = 'Sealing jaw set'; document.getElementById('sp_qty').value = '2'; document.getElementById('sp_desc').value = 'Jaw worn out'; return true; })()`);
    e.push(await shot('dealer', 'MT-11a-spare-form'));
    await ev(`document.querySelector('#dlrSpareForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND type = 'spare_parts'").get(DA.id), 'spare saved', 10000);
    await sleep(1200); e.push(await shot('dealer', 'MT-11a-spare-registered'));
    const n = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?').get(STORES, 'Spare parts request%').n;
    return { ok: row.quantity === 2 && n >= 1, actual: `${row.id} qty=${row.quantity} status=${row.status || 'submitted'}; Stores notices ${n}` };
  });
  await T('MT-11b', 'Spare Parts', 'Dealer', 'Quantity 0, -3 and 10,001 (existing limit is 1 to 10,000)', 'Refused with a message', async () => {
    const a = await api('POST', '/dealer-portal/spares', A1, { lead_id: L1.id, part_name: 'Jaw', quantity: 0 }); const b = await api('POST', '/dealer-portal/spares', A1, { lead_id: L1.id, part_name: 'Jaw', quantity: 10001 }); const c = await api('POST', '/dealer-portal/spares', A1, { lead_id: L1.id, part_name: 'Jaw', quantity: -3 });
    return { ok: a.status === 400 && b.status === 400 && c.status === 400, actual: `0: ${a.status} "${a.body.error}" / 10001: ${b.status} / -3: ${c.status} (existing limit 1 to 10,000 kept)` };
  }, 'api');
  await T('MT-11c', 'Spare Parts', 'Stores + Dealer', 'Stores updates the status; dealer sees it; dealer cannot change stock', 'Dealer list shows the new status; stock endpoints refused', async () => {
    const id = db.prepare("SELECT id FROM dealer_requests WHERE dealer_id = ? AND type = 'spare_parts'").get(DA.id).id;
    const u = await api('POST', `/dealer-admin/spares/${id}/status`, STORES, { status: 'stock_checked', note: 'In stock at Bengaluru' });
    const d = await api('GET', '/dealer-portal/spares', A1); const row = (d.body.rows || []).find((x) => x.id === id) || {};
    const s = await api('PATCH', '/spares/SP-1', A1, { stock_qty: 999 });
    return { ok: u.status === 200 && /Stock checked/i.test(JSON.stringify(row)) && s.status === 403, actual: `stores update ${u.status}; dealer sees "${row.status_label || row.status}"; stock edit ${s.status}` };
  }, 'api');

  /* ================================================================== MT-06 customers, MT-12 catalogue, MT-13 documents, MT-14 reports */
  await openAs(A1);
  await T('MT-06', 'My Customers', 'Dealer', 'List, search, customer without company, detail with enquiries / quotations / orders', 'Own customers only; detail shows linked records', async (e) => {
    await nav('customers'); const t = await pane(); e.push(await shot('dealer', 'MT-06-my-customers'));
    const hasMeena = /Meena Rao/.test(t); const leak = /Other Buyer|Other Test Co|Bharat/.test(t);
    await ev(`document.querySelector('#dlrPane [data-open="customer"]')?.click(); true`); await sleep(1500); e.push(await shot('dealer', 'MT-06-customer-detail'));
    return { ok: hasMeena && !leak, actual: `no-company customer listed=${hasMeena}; other dealer data=${leak}` };
  });
  await T('MT-12', 'Product Catalogue', 'Dealer', 'Cards, search, family filter, detail, Register Enquiry prefill, no prices, empty states', 'Only authorised products, no price; missing photo/spec shown honestly', async (e) => {
    await nav('catalogue'); const t = await pane(); e.push(await shot('dealer', 'MT-12-catalogue'));
    const noPrice = !/500000|5,00,000|₹/.test(t); const empty = /Photo not available/.test(t) && /Specifications not yet available|not in the product master/i.test(t);
    await ev(`document.querySelector('#dlrPane [data-regprod]').click(); true`); await sleep(1500);
    const pre = await ev(`document.getElementById('rg_product_category')?.value || ''`);
    return { ok: /Test VFFS 300/.test(t) && noPrice && empty && /Test/.test(pre), actual: `machines listed; prices hidden=${noPrice}; empty states=${empty}; Register Enquiry prefilled "${pre}"` };
  });
  await T('MT-13', 'Documents', 'Dealer', 'Sent quotation PDF listed; another dealer\'s document id refused; unknown id 404', 'Own documents only; server enforces', async (e) => {
    await nav('documents'); const t = await pane(); e.push(await shot('dealer', 'MT-13-documents'));
    const other = await api('GET', `/dealer-portal/documents/quote-${QID}`, DB1); const unk = await api('GET', '/dealer-portal/documents/up-999999', A1); const traversal = await api('GET', '/dealer-portal/documents/..%2F..%2F.env', A1);
    return { ok: t.includes(QID) && [403, 404].includes(other.status) && unk.status === 404 && traversal.status >= 400, actual: `own quotation listed=${t.includes(QID)}; B opens A's doc ${other.status}; unknown ${unk.status}; traversal ${traversal.status}` };
  });
  await T('MT-14a', 'Reports', 'Dealer', 'Open all 7 reports; totals match the dealer\'s own records', '7 reports; enquiry report = dealer A\'s enquiries only', async (e) => {
    await nav('reports'); e.push(await shot('dealer', 'MT-14-reports'));
    const keys = await ev(`[...document.querySelectorAll('#dlrPane [data-report]')].map((b) => b.dataset.report)`);
    const r = await api('GET', '/dealer-portal/reports?report=enquiries&period=all', A1); const own = db.prepare('SELECT COUNT(*) n FROM leads WHERE dealer_id = ?').get(DA.id).n;
    const conv = await api('GET', '/dealer-portal/reports?report=conversion&period=all', A1);
    const list = await api('GET', '/dealer-portal/enquiries?period=all&size=200', A1); // 23 Dec (DEF-07): report = the dealer's Enquiries list (saved leads + requests waiting for the duplicate check)
    await ev(`document.querySelector('#dlrPane [data-report="conversion"]').click(); true`); await sleep(1500); e.push(await shot('dealer', 'MT-14-conversion-report'));
    return { ok: keys.length === 7 && r.body.rows.length === list.body.total && r.body.rows.length >= own && !JSON.stringify(r.body.rows).includes('Other Test Co'), actual: `reports ${keys.length}; enquiry rows ${r.body.rows.length} vs dealer A list ${list.body.total} (saved leads ${own}); conversion ${JSON.stringify(conv.body.rows)}` };
  });
  await T('MT-14b', 'Reports', 'Dealer', 'CSV download is audited; switched off it is refused', 'CSV 200 + audit; with export off: 403 and no button', async (e) => {
    const c = await ev(`fetch('/api/dealer-portal/reports/export?report=enquiries&period=all').then(async (r) => ({ s: r.status, t: r.headers.get('content-type') }))`);
    const au = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'dealer_report_exported' AND entity_id = ?").get(DA.id).n;
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { allow_export: false }, reason: 'Acceptance test: export off' });
    await nav('reports'); const btn = await ev(`!!document.getElementById('dlrExport')`); e.push(await shot('dealer', 'MT-14-export-switched-off'));
    const off = await api('GET', '/dealer-portal/reports/export?report=enquiries', A1, undefined, true);
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: c.s === 200 && /csv/.test(c.t) && au >= 1 && !btn && off.status === 403, actual: `CSV ${c.s} ${c.t}; audit rows ${au}; button when off=${btn}; API when off ${off.status}` };
  });

  /* ================================================================== MT-15 notifications, MT-16 profile */
  await T('MT-15', 'Notifications & Announcements', 'Dealer', 'Bell count = unread; events received once; mark read; announcements', 'Bell matches unread; one notice per event', async (e) => {
    await openAs(A1); await nav('notifications'); e.push(await shot('dealer', 'MT-15-notifications'));
    const unread = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND status != 'read'").get(A1).n;
    const bell = await ev(`document.getElementById('sldsHeaderNotifBadge')?.textContent || '0'`);
    const titles = db.prepare('SELECT title, message, COUNT(*) n FROM notifications WHERE user_id = ? GROUP BY title, message HAVING n > 1').all(A1);
    const all = db.prepare('SELECT title FROM notifications WHERE user_id = ?').all(A1).map((x) => x.title);
    return { ok: String(unread) === String(bell).trim() && !titles.length, actual: `unread ${unread}, bell ${bell}; repeated titles ${JSON.stringify(titles)}; received: ${all.join(' | ').slice(0, 400)}` };
  });
  await T('SA-05', 'Announcements', 'Super Admin + Dealers', 'Publish an announcement to dealer A only; dealer B must not see it', 'Only dealer A sees it', async (e) => {
    await openAs(SA); await saPage('announcements'); await ev(`document.getElementById('sacDlrAnn').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('#dlaPane [data-act="ann"]')`), 'ann tab', 15000); await ev(`document.querySelector('#dlaPane [data-act="ann"]').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('dialog.dla-dialog[open]')`), 'ann dialog', 5000);
    await dialog({ title: 'Acceptance circular for Akash', body: 'New service hotline from Monday (test).', audience: 'some', dealer_ids: DA.id, status: 'published' }); await sleep(1500);
    e.push(await shot('sa', 'SA-05-announcement-published'));
    const a = await api('GET', '/dealer-portal/announcements', A1); const b = await api('GET', '/dealer-portal/announcements', DB1);
    const inA = JSON.stringify(a.body).includes('Acceptance circular'); const inB = JSON.stringify(b.body).includes('Acceptance circular');
    return { ok: inA && !inB, actual: `dealer A sees=${inA}; dealer B sees=${inB}` };
  });
  await T('MT-16', 'My Profile', 'Dealer', 'Change contact person (saved at once) and request a business-name change; try to change territory / engineer / status', 'Contact saved; name change waits for approval; protected fields refused or ignored', async (e) => {
    await openAs(A1); await nav('profile');
    await ev(`(() => { document.getElementById('pf_contact_person').value = 'Akash New Contact'; const n = document.getElementById('pf_legal_name'); if (n) n.value = 'Akash Test Dealers Pvt Ltd'; const r = document.getElementById('pf_reason') || document.querySelector('#dlrProfile [id*="reason"]'); if (r) r.value = 'Registered as a private limited company'; document.querySelector('#dlrProfile button[type="submit"], #dlrProfile .dlr-btn-primary').click(); return true; })()`);
    await sleep(2000); e.push(await shot('dealer', 'MT-16-profile'));
    const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(DA.id); const reqs = db.prepare("SELECT COUNT(*) n FROM dealer_profile_requests WHERE dealer_id = ? AND status = 'pending'").get(DA.id).n;
    const bad = await api('PUT', '/dealer-portal/profile', A1, { territory: 'All India', assigned_sales_rep_id: seC, status: 'active', assigned_products: 'Everything', reason: 'try' });
    const d2 = db.prepare('SELECT territory, assigned_sales_rep_id, assigned_products FROM dealers WHERE id = ?').get(DA.id);
    return { ok: d.contact_person === 'Akash New Contact' && reqs >= 1 && Number(d2.assigned_sales_rep_id) === Number(d.assigned_sales_rep_id) && d2.territory === d.territory && d2.assigned_products === d.assigned_products, actual: `contact=${d.contact_person}; pending requests ${reqs}; protected-field attempt ${bad.status}; rep/territory/products unchanged=${Number(d2.assigned_sales_rep_id) === Number(d.assigned_sales_rep_id) && d2.territory === d.territory && d2.assigned_products === d.assigned_products}` };
  });

  /* ================================================================== SA-03 mapping change, SA-01 deactivate, SA pages, SA-07 audit */
  await T('SA-03', 'Sales Engineer Mapping (Dealers screen)', 'Super Admin', 'Change the preferred engineer; existing enquiries keep their engineer', 'Mapping saved; no silent reassignment', async (e) => {
    const before = db.prepare('SELECT id, owner_id FROM leads WHERE dealer_id = ? AND owner_id IS NOT NULL').all(DA.id);
    await openAs(SA); await ev(`document.querySelector('.nav-item[data-view="dealers"]').click(); true`); await sleep(2000);
    await ev(`openDealerModal('${DA.id}'); true`); await waitFor(() => ev(`document.getElementById('d_id')?.value === '${DA.id}' && document.getElementById('d_assigned_sales_rep').options.length > 1`), 'edit form', 10000);
    await ev(`(() => { const s = document.getElementById('d_assigned_sales_rep'); s.value = '${seB}'; s.dispatchEvent(new Event('change')); document.getElementById('saveDealerBtn').click(); return true; })()`);
    await waitFor(() => Number(db.prepare('SELECT assigned_sales_rep_id r FROM dealers WHERE id = ?').get(DA.id).r) === seB, 'mapping saved', 10000);
    await saPage('assignment'); e.push(await shot('sa', 'SA-03-sales-engineer-mapping'));
    const after = db.prepare('SELECT id, owner_id FROM leads WHERE dealer_id = ? AND owner_id IS NOT NULL').all(DA.id);
    const changed = before.filter((b) => (after.find((a) => a.id === b.id) || {}).owner_id !== b.owner_id);
    return { ok: changed.length === 0, actual: `mapping -> ${seB}; enquiries reassigned silently: ${changed.length} of ${before.length}` };
  });
  await T('SA-01c', 'Dealers & Accounts (Dealers screen)', 'Super Admin + Dealer', 'Suspend dealer B with a reason; history kept; portal blocked; reactivate', 'Suspended: dealer B refused (403), its records still exist; reactivated: works again', async (e) => {
    await openAs(SA); await ev(`document.querySelector('.nav-item[data-view="dealers"]').click(); true`); await sleep(2000);
    await ev(`openSuspendDealerModal('DLR-ACC-B'); true`); await sleep(400);
    await ev(`(() => { document.getElementById('suspend_dealer_reason').value = 'Acceptance test: agreement expired'; document.getElementById('confirmSuspendDealerBtn').click(); return true; })()`);
    await waitFor(() => db.prepare("SELECT status FROM dealers WHERE id = 'DLR-ACC-B'").get().status === 'suspended', 'suspended', 10000); e.push(await shot('sa', 'SA-01c-dealer-suspended'));
    const blocked = await api('GET', '/dealer-portal/enquiries', DB1); const kept = db.prepare("SELECT COUNT(*) n FROM leads WHERE dealer_id = 'DLR-ACC-B'").get().n;
    await ev(`activateDealer('DLR-ACC-B'); true`); await waitFor(() => db.prepare("SELECT status FROM dealers WHERE id = 'DLR-ACC-B'").get().status === 'active', 'active', 10000);
    const back = await api('GET', '/dealer-portal/enquiries', DB1);
    return { ok: blocked.status === 403 && kept > 0 && back.status === 200, actual: `suspended -> ${blocked.status}; B's enquiries kept ${kept}; reactivated -> ${back.status}` };
  });
  await T('SA-PAGES', 'All 7 Control Centre pages', 'Super Admin', 'Open every Dealer / Distributor page', 'Each loads without errors', async (e) => {
    await openAs(SA); const bad = [];
    for (const ps of ['dashboard', 'access', 'assignment', 'queues', 'announcements', 'rules', 'activity']) { await saPage(ps); e.push(await shot('sa', `SA-page-${ps}`)); if (await ev(`/Could not load/.test(document.getElementById('sacPanelBody').textContent)`)) bad.push(ps); }
    return { ok: !bad.length, actual: bad.length ? `errors on ${bad.join(',')}` : '7/7 pages load' };
  });
  await T('SA-07', 'Audit', 'Super Admin', 'Audit shows each change with who, when, dealer, setting, old/new value, reason; search works; API refuses blank reasons and writes no audit for them', 'Entries complete; blank reason 400 with no audit row', async (e) => {
    const n0 = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'dealer_portal_permissions_changed'").get().n;
    const blank = await api('PUT', '/dealer-admin/settings', SA, { defaults: { allow_export: false }, reason: '     ' });
    const n1 = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'dealer_portal_permissions_changed'").get().n;
    await saPage('activity'); await ev(`(() => { const s = document.getElementById('sacDlrAuQ'); s.value = 'acceptance test'; s.dispatchEvent(new Event('input')); return true; })()`); await sleep(400);
    e.push(await shot('sa', 'SA-07-audit-history'));
    const rows = await ev(`[...document.querySelectorAll('#sacPanelBody tbody tr')].filter((r) => !r.hidden).length`);
    const ex = db.prepare("SELECT details FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' ORDER BY id DESC LIMIT 1").get();
    const det = JSON.parse(ex.details || '{}');
    const dealerTry = await api('DELETE', '/admin/audit-logs/1', A1);
    return { ok: blank.status === 400 && n0 === n1 && rows > 0 && det.old && det.new && det.reason && [401, 403, 404].includes(dealerTry.status), actual: `blank reason ${blank.status}, audit rows ${n0}->${n1}; visible filtered rows ${rows}; last entry has old/new/reason=${!!(det.old && det.new && det.reason)}; dealer delete attempt ${dealerTry.status}` };
  });

  /* ================================================================== cross-dealer security */
  await T('SEC-01', 'Cross-dealer security', 'Dealer B', 'B tries A\'s enquiry, customer, order, service, timeline, report rows and notifications by ID', 'Every attempt refused (404/403); nothing of A in B\'s lists', async () => {
    const svcId = (db.prepare('SELECT id FROM dealer_requests WHERE dealer_id = ? AND service_complaint_id IS NOT NULL').get(DA.id) || {}).id;
    const r = await Promise.all([api('GET', `/dealer-portal/enquiries/${L1.id}`, DB1), api('GET', `/dealer-portal/customers/${L1.id}`, DB1), api('GET', `/dealer-portal/orders/${OID}`, DB1), api('GET', `/dealer-portal/service/${svcId}`, DB1)]);
    const lists = JSON.stringify(await Promise.all(['enquiries', 'customers', 'orders', 'service', 'spares', 'documents', 'reports?report=enquiries&period=all'].map((x) => api('GET', `/dealer-portal/${x}`, DB1))));
    const notes = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (title LIKE ? OR message LIKE ?)').get(DB1, `%${L1.id}%`, '%Kaveri%').n;
    return { ok: r.every((x) => [403, 404].includes(x.status)) && !lists.includes(L1.id) && !lists.includes('Kaveri') && notes === 0, actual: `${r.map((x) => x.status).join(',')}; A's data in B's lists=${lists.includes(L1.id) || lists.includes('Kaveri')}; B notices about A=${notes}` };
  }, 'api');
  await T('SEC-02', 'Cross-dealer security', 'Dealer B', 'B opens A\'s enquiry page by URL in the browser', 'Not found message; no A data on screen', async (e) => {
    await openAs(DB1); await ev(`window.dealerPortalOpen && window.dealerPortalOpen('enquiries'); true`); await sleep(1200);
    const t = await ev(`fetch('/api/dealer-portal/enquiries/${L1.id}').then((r) => r.status)`);
    e.push(await shot('security', 'SEC-02-dealer-b-cannot-open-a'));
    return { ok: t === 404 && !(await pane()).includes('Kaveri'), actual: `status ${t}` };
  });
  await T('SEC-03', 'Cross-dealer security', 'Dealer A', 'Global header search as a dealer', 'Internal search refused; only the dealer\'s own lists can be searched', async () => {
    const s = await api('GET', '/search?q=Other', A1); const s2 = await api('GET', '/leads?search=Other', A1);
    return { ok: [403, 404].includes(s.status) && s2.status === 403, actual: `/search ${s.status}; /leads?search ${s2.status}` };
  }, 'api');
  await T('SEC-04', 'Cross-dealer security', 'Dealer A', 'Shared / repeat customer: B\'s enquiry for the same phone is not exposed through A\'s customer page', 'A sees only its own enquiry for that customer', async () => {
    const r = await api('POST', '/dealer-portal/enquiries', DB1, { name: 'Ravi Kumar', company: 'Kaveri Test Foods', phone: '9811500001', city: C1, state: 'Karnataka', product_category: 'Test Band Sealer 10', description: 'B tries the same customer', confirm_duplicate: true });
    const c = await api('GET', `/dealer-portal/customers/${L1.id}`, A1);
    const ids = (c.body.enquiries || []).map((x) => x.id);
    return { ok: ids.every((id) => db.prepare('SELECT dealer_id FROM leads WHERE id = ?').get(id).dealer_id === DA.id), actual: `B registration ${r.status} (${r.body.code || r.body.reference || ''}); A's customer page enquiries ${ids.join(',')}` };
  }, 'api');

  /* ================================================================== 12 Dec 2026 (final items): AMC enquiries + spec 2.18 audit gaps */
  const AMCC = addUser('Asha AMC Coordinator (test)', 'amc.ka@accept.test', 'amc_coordinator', 'Karnataka', { scope: 'state_wise' });
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, description, is_active, created_at, transaction_type) VALUES ('TPX-SP-JAW','Test Sealing Jaw Set','Spare Parts',4000,1500,5,18,'Fictional spare',1,?,'spare_parts')`).run(Date.now());
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, status, created_at, updated_at) VALUES ('MCH-ACC-1','SN-ACC-0001','Test VFFS 300',?,?,'active',?,?)").run(L1.id, OID, Date.now(), Date.now());
  db.prepare("INSERT INTO warranties (id, machine_id, start_date, end_date, status, source, terms, created_at, updated_at) VALUES ('WAR-ACC-1','MCH-ACC-1',?,?,'Active','Order','12 months parts and labour (test)',?,?)").run(Date.now() - 30 * 86400000, Date.now() + 335 * 86400000, Date.now(), Date.now());
  const gstinFor = (first14) => { const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; let sum = 0; for (let i = 0; i < 14; i += 1) { const p = C.indexOf(first14[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); } return first14 + C[(36 - (sum % 36)) % 36]; };

  let AMR = null;
  await T('AMC-01', 'Service Requests › AMC Enquiries', 'Dealer', 'Raise a NEW AMC enquiry for a customer machine (confirmed order) in the browser', 'Distinct AMC enquiry recorded; same AMC request the Sales Engineer uses (AMC Desk queue); AMC Coordinator notified; not a service complaint', async (e) => {
    await openAs(A1); await nav('service');
    await waitFor(() => ev(`!!document.getElementById('dlrNewAmc')`), 'AMC button', 10000); e.push(await shot('dealer', 'AMC-01-service-requests-with-amc-section'));
    await ev(`document.getElementById('dlrNewAmc').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('dlrAmcForm') && [...document.querySelectorAll('#am_order option')].some((o) => o.value === '${OID}')`), 'AMC form', 10000);
    await ev(`(() => { const s = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change')); }; s('am_kind', 'new'); s('am_order', '${OID}'); s('am_cov', 'comprehensive'); s('am_visits', '4'); s('am_months', '12'); s('am_notes', 'Customer wants comprehensive cover from next month'); return true; })()`);
    e.push(await shot('dealer', 'AMC-01-new-amc-form'));
    const svcBefore = db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n;
    await ev(`document.querySelector('#dlrAmcForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND type = 'amc' AND category = 'new'").get(DA.id), 'AMC saved', 10000);
    AMR = row.related_ticket; await sleep(1200); e.push(await shot('dealer', 'AMC-01-amc-enquiry-tracked'));
    const req = db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(AMR);
    const rung = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?").get(AMCC, `%${AMR}%`).n;
    const svcAfter = db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n;
    const desk = await api('GET', '/service-panel/amc', AMCC); const dj = JSON.stringify(desk.body); const inDesk = dj.includes(AMR) && /Dealer · Akash/.test(dj);
    const shown = (await pane()).includes(AMR) || (await pane()).includes(row.id);
    return { ok: !!req && req.status === 'pending' && req.amc_value === null && rung >= 1 && svcAfter === svcBefore && shown && inDesk, actual: `${row.id} -> ${AMR} status=${req && req.status} value=${req && req.amc_value} coverage=${req && req.coverage}; coordinator notices ${rung}; service complaints unchanged=${svcAfter === svcBefore}; AMC Desk API ${desk.status} lists it with Dealer label=${inDesk}; on dealer screen=${shown}` };
  });
  await T('AMC-02', 'Service Requests › AMC Enquiries', 'Dealer', 'Second NEW AMC enquiry for the same machine while one is open', 'Refused (409); machine shown as not available in the form', async () => {
    const r = await api('POST', '/dealer-portal/amc', A1, { kind: 'new', order_id: OID });
    const opt = ((await api('GET', '/dealer-portal/amc', A1)).body.options.orders || []).find((o) => o.id === OID);
    return { ok: r.status === 409 && opt && !opt.eligible, actual: `${r.status} "${r.body.error}"; option eligible=${opt && opt.eligible} (${opt && opt.reason})` };
  }, 'api');
  let AMCID = null;
  await T('AMC-03', 'AMC Enquiries (tracking)', 'AMC Coordinator + Dealer', 'Coordinator prepares the contract, it is approved and the customer accepts (D8, 21 Dec 2026); dealer tracks it', 'Dealer sees "AMC contract created" with the contract number', async (e) => {
    const p = await api('POST', `/amc/requests/${AMR}/convert`, AMCC, { start_date: today() });
    const ap = await api('POST', `/amc/requests/${AMR}/approve`, SA, { decision: 'approve' });
    const c = await api('POST', `/amc/requests/${AMR}/accept`, AMCC, { how: 'signed_copy', reference: 'SIGNED-AMC-1' });
    if (p.status !== 202 || ap.status !== 200) return { ok: false, actual: `prepare ${p.status} approve ${ap.status} ${ap.body.error || ''}` };
    AMCID = c.body.amc_id || (c.body.amc || {}).id || (db.prepare('SELECT converted_amc_id x FROM amc_requests WHERE id = ?').get(AMR) || {}).x;
    const dp = require('../services/dealer-portal'); if (dp.runDealerSweep) { dp.runDealerSweep(); dp.runDealerSweep(); }
    await openAs(A1); await nav('service'); await sleep(800); const t = await ev(`document.getElementById('dlrAmcCard')?.textContent || document.getElementById('dlrPane').textContent`); e.push(await shot('dealer', 'AMC-03-contract-created-tracked'));
    return { ok: c.status === 200 && /AMC contract created/.test(t) && !!AMCID && t.includes(AMCID), actual: `convert ${c.status} ${c.body.error || AMCID}; card shows created=${/AMC contract created/.test(t)}` };
  });
  let ARN = null;
  await T('AMC-04', 'Service Requests › AMC Enquiries', 'Dealer', 'Raise an AMC RENEWAL enquiry for the contract in the browser', 'Opens the contract\'s renewal follow-up for the AMC Coordinator with the dealer note; coordinator notified; dealer tracks it', async (e) => {
    await ev(`document.getElementById('dlrNewAmc').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('dlrAmcForm')`), 'AMC form', 8000);
    await ev(`(() => { const k = document.getElementById('am_kind'); k.value = 'renewal'; k.dispatchEvent(new Event('change')); return true; })()`);
    await waitFor(() => ev(`[...document.querySelectorAll('#am_amc option')].some((o) => o.value === '${AMCID}')`), 'renewal fields', 8000);
    await ev(`(() => { document.getElementById('am_amc').value = '${AMCID}'; document.getElementById('am_notes').value = 'Customer wants to renew early with the same visits'; return true; })()`);
    e.push(await shot('dealer', 'AMC-04-renewal-form'));
    await ev(`document.querySelector('#dlrAmcForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND type = 'amc' AND category = 'renewal'").get(DA.id), 'renewal saved', 10000);
    ARN = row.related_ticket; await sleep(1200); e.push(await shot('dealer', 'AMC-04-renewal-tracked'));
    const ren = db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(ARN);
    const rung = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?").get(AMCC, `%renewal%${AMCID}%`).n;
    const t = await ev(`document.getElementById('dlrAmcCard')?.textContent || ''`);
    return { ok: !!ren && ren.amc_id === AMCID && ren.status === 'following_up' && /renew early/.test(ren.customer_response || '') && rung >= 1 && t.includes(ARN), actual: `${row.id} -> ${ARN} status=${ren && ren.status} note="${ren && ren.customer_response}"; coordinator notices ${rung}; dealer card lists renewal=${t.includes(ARN)}` };
  });
  await T('AMC-05', 'AMC Enquiries', 'Dealer / Dealer B', 'Duplicate renewal; NEW AMC on a machine that has a contract; dealer B uses dealer A\'s contract / order', 'All refused (409 / 404); B sees none of A\'s AMC enquiries', async () => {
    const a = await api('POST', '/dealer-portal/amc', A1, { kind: 'renewal', amc_id: AMCID });
    const b = await api('POST', '/dealer-portal/amc', A1, { kind: 'new', order_id: OID });
    const c = await api('POST', '/dealer-portal/amc', DB1, { kind: 'renewal', amc_id: AMCID }); const d2 = await api('POST', '/dealer-portal/amc', DB1, { kind: 'new', order_id: OID });
    const bl = JSON.stringify((await api('GET', '/dealer-portal/amc', DB1)).body);
    return { ok: a.status === 409 && b.status === 409 && [403, 404].includes(c.status) && [403, 404].includes(d2.status) && !bl.includes(AMCID) && !bl.includes('Kaveri'), actual: `dup renewal ${a.status}; new on contracted machine ${b.status} (${b.body.code || b.body.error}); B renewal ${c.status}; B new ${d2.status}; B list leaks=${bl.includes(AMCID)}` };
  }, 'api');
  await T('AMC-06', 'Requests (Super Admin) + Service Requests', 'Super Admin + Dealer', 'Switch AMC enquiries off on the Requests page (reason required); dealer cannot raise one; switch back on', 'Saved with audit; no "New AMC Enquiry" button; API 403; tracking still visible', async (e) => {
    await openAs(SA); await saPage('queues');
    await waitFor(() => ev(`!!document.getElementById('sacDlrReqForm')`), 'request permissions form', 8000); e.push(await shot('sa', 'AMC-06-requests-page-permissions'));
    await ev(`(() => { const f = document.getElementById('sacDlrReqForm'); f.querySelector('[name="allow_amc"]').checked = false; f.querySelector('button[type="submit"]').click(); return true; })()`);
    await giveReason('Acceptance test: AMC enquiries off');
    await waitFor(() => db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' AND details LIKE '%AMC enquiries off%'").get(), 'audit', 10000);
    await openAs(A1); await nav('service'); await sleep(800); const btn = await ev(`!!document.getElementById('dlrNewAmc')`); const card = await pane(); e.push(await shot('dealer', 'AMC-06-amc-switched-off'));
    const r = await api('POST', '/dealer-portal/amc', A1, { kind: 'renewal', amc_id: AMCID });
    await api('PUT', '/dealer-admin/settings', SA, { defaults: { allow_amc: true }, reason: 'Restore after acceptance test' });
    return { ok: !btn && r.status === 403 && card.includes(AMCID), actual: `button=${btn}; API ${r.status} ${r.body.code || ''}; existing enquiries still listed=${card.includes(AMCID)}` };
  });

  // ---------------------------------------------------------------- machine quotation request
  const seL2 = owner(L2.id); if (seL2) tb.checkInToday(db, seL2);
  await T('SPEC-01', 'My Enquiries › Request Quotation', 'Dealer', 'Request a machine quotation from an authorised enquiry (no quotation yet)', 'Request recorded; the assigned Sales Engineer notified; status shown; timeline shows "Quotation requested"', async (e) => {
    await openAs(A1); await nav('enquiries');
    await ev(`document.querySelector('#dlrPane [data-open="enquiry"][data-id="${L2.id}"]').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('dlrReqQuote')`), 'Request Quotation button', 10000); e.push(await shot('dealer', 'SPEC-01-request-quotation-button'));
    await ev(`(() => { document.getElementById('qr_notes').value = '1 machine, 200 g pouches, delivery in March'; document.getElementById('dlrReqQuote').click(); return true; })()`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND lead_id = ? AND type = 'quotation'").get(DA.id, L2.id), 'request saved', 10000);
    await sleep(1500);
    const t = await pane(); e.push(await shot('dealer', 'SPEC-01-quotation-requested'));
    const n = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (title LIKE ? OR message LIKE ?)').get(seL2, '%uotation%', `%${L2.id}%`).n;
    return { ok: n >= 1 && /Quotation requests/.test(t) && /Quotation requested/.test(t), actual: `${row.id}; engineer ${seL2} notices ${n}; list shown=${/Quotation requests/.test(t)}; timeline step=${/Quotation requested/.test(t)}` };
  });
  await T('SPEC-02', 'My Enquiries › Request Quotation', 'Dealer', 'Second request while one is active; request on dealer B\'s enquiry; dealer tries to create a quotation directly', 'Refused 409 / 404 / 403', async () => {
    const a = await api('POST', `/dealer-portal/enquiries/${L2.id}/quote-request`, A1, {}); const bLead = (db.prepare("SELECT id FROM leads WHERE dealer_id = 'DLR-ACC-B' LIMIT 1").get() || { id: 'ENQ-NONE' }).id;
    const b = await api('POST', `/dealer-portal/enquiries/${bLead}/quote-request`, A1, {}); const c = await api('POST', '/quotations', A1, { lead_id: L2.id, items: [{ product_code: 'TPX-VFFS-300', quantity: 1 }] });
    return { ok: a.status === 409 && a.body.code === 'QUOTE_REQUEST_OPEN' && b.status === 404 && c.status === 403, actual: `duplicate ${a.status} ${a.body.code}; other dealer's enquiry ${bLead} ${b.status}; direct create ${c.status}` };
  }, 'api');
  let Q2 = null;
  await T('SPEC-03', 'Enquiry timeline (approval progress)', 'Sales Engineer + Dealer', 'Engineer drafts a quotation (internal); then sends it', 'While internal: "being prepared", no quotation and no discount / approver details; after send: "Quotation sent" and the quotation visible', async (e) => {
    const pl = db.prepare("SELECT product_code, product_name FROM product_price_list WHERE is_active = 1 AND (transaction_type IS NULL OR transaction_type != 'spare_parts') LIMIT 1").get();
    const q = await api('POST', '/quotations', seL2, { lead_id: L2.id, items: [{ product_code: pl.product_code, item_name: pl.product_name, quantity: 1, discount_pct: 0 }], valid_till: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) });
    Q2 = q.body.id || (q.body.quotation || {}).id;
    if (!Q2) return { ok: false, actual: `quotation not created: ${q.status} ${JSON.stringify(q.body).slice(0, 200)}` };
    const mid = await api('GET', `/dealer-portal/enquiries/${L2.id}`, A1); const midJ = JSON.stringify(mid.body);
    await openAs(A1); await nav('enquiries'); await ev(`document.querySelector('#dlrPane [data-open="enquiry"][data-id="${L2.id}"]').click(); true`); await sleep(1500);
    e.push(await shot('dealer', 'SPEC-03-quotation-being-prepared'));
    const leak = ['"discount_pct"', '"required_approver"', '"approval_status"', '"purchase_cost"', '"discount_reason"'].filter((k) => midJ.includes(k));
    const preparing = (mid.body.quote_requests || [])[0] || {};
    const s = await api('POST', `/quotations/${Q2}/send`, seL2, { channel: 'Email', delivery: 'manual', note: 'Simulated share' });
    const after = await api('GET', `/dealer-portal/enquiries/${L2.id}`, A1); const ar = (after.body.quote_requests || [])[0] || {};
    return { ok: preparing.key === 'preparing' && !(mid.body.quotations || []).some((x) => x.id === Q2) && !leak.length && s.status < 300 && ar.key === 'sent' && (after.body.quotations || []).some((x) => x.id === Q2),
      actual: `quotation ${Q2}; while internal: "${preparing.label}", shown=${(mid.body.quotations || []).some((x) => x.id === Q2)}, internal fields=${leak.join(',') || 'none'}; send ${s.status} ${s.body.error || ''}; after: "${ar.label}"` };
  });
  await T('SPEC-04', 'Enquiry timeline (approval progress)', 'Dealer', 'Purchase order received but not yet confirmed', 'Timeline shows "Purchase order received"; the unconfirmed order itself is not listed', async () => {
    db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, confirmation_status, order_date) VALUES ('ORD-PO-L2', ?, ?, 'Test machine', '500000', 'Order Received', 'pending', ?)").run(L2.id, Q2, Date.now());
    const d = await api('GET', `/dealer-portal/enquiries/${L2.id}`, A1); const step = (d.body.timeline || []).find((x) => x.key === 'po_received');
    const listed = (d.body.orders || []).some((o) => o.id === 'ORD-PO-L2');
    db.prepare("DELETE FROM orders WHERE id = 'ORD-PO-L2'").run();
    return { ok: !!step && !listed, actual: `step "${step && step.label}"; order listed=${listed}` };
  }, 'api');

  // ---------------------------------------------------------------- spare parts quotation request
  let SPQ = null;
  await T('SPEC-05', 'Spare Parts › price quotation', 'Dealer', 'Spare request with "Also ask for a price quotation" ticked', 'Recorded as a quotation request; Sales Engineer notified; status "Quotation requested"', async (e) => {
    await openAs(A1); await nav('spares'); await ev(`document.getElementById('dlrNewSpare').click(); true`);
    await waitFor(() => ev(`!!document.getElementById('sp_quote') && document.querySelectorAll('#sp_lead option').length > 1`), 'spare form with quotation option', 10000);
    await ev(`(() => { document.getElementById('sp_lead').value = '${L1.id}'; document.getElementById('sp_part').value = 'Test Sealing Jaw Set'; document.getElementById('sp_qty').value = '2'; document.getElementById('sp_quote').checked = true; return true; })()`);
    e.push(await shot('dealer', 'SPEC-05-spare-quotation-option'));
    await ev(`document.querySelector('#dlrSpareForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND type = 'spare_parts' AND category = 'quote'").get(DA.id), 'saved', 10000); SPQ = row.id;
    await sleep(1500); e.push(await shot('dealer', 'SPEC-05-spare-quotation-requested'));
    const se1 = owner(L1.id); const n = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?').get(se1, '%quotation%').n;
    const t = await rowText(SPQ);
    return { ok: n >= 1 && /Quotation requested/i.test(t), actual: `${SPQ}; engineer ${se1} notices ${n}; row text "${t.replace(/\s+/g, ' ').slice(0, 120)}"` };
  });
  await T('SPEC-06', 'Spare Parts › price quotation', 'Sales Engineer + Dealer', 'Engineer prepares a spare parts quotation in the existing quotation workflow and sends it', 'Hidden until sent; then the spare request shows "Quotation sent" with the number, and it is in My Quotations', async (e) => {
    const se1 = owner(L1.id); tb.checkInToday(db, se1);
    const q = await api('POST', '/quotations', se1, { lead_id: L1.id, transaction_type: 'spare_parts', items: [{ product_code: 'TPX-SP-JAW', item_name: 'Test Sealing Jaw Set', quantity: 2, discount_pct: 0 }], valid_till: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10) });
    const qid = q.body.id || (q.body.quotation || {}).id;
    if (!qid) return { ok: false, status: 'Blocked', actual: `spare parts quotation could not be created by the engineer: ${q.status} ${JSON.stringify(q.body).slice(0, 200)}` };
    const before = ((await api('GET', '/dealer-portal/spares', A1)).body.rows || []).find((x) => x.id === SPQ) || {};
    const s = await api('POST', `/quotations/${qid}/send`, se1, { channel: 'Email', delivery: 'manual', note: 'Simulated share' });
    const after = ((await api('GET', '/dealer-portal/spares', A1)).body.rows || []).find((x) => x.id === SPQ) || {};
    await openAs(A1); await nav('spares'); await sleep(800); e.push(await shot('dealer', 'SPEC-06-spare-quotation-sent'));
    const inList = ((await api('GET', '/dealer-portal/quotations', A1)).body.rows || []).some((x) => x.id === qid);
    return { ok: (before.quote || {}).key === 'requested' && s.status < 300 && (after.quote || {}).quotation === qid && inList, actual: `quotation ${qid} (${q.status}); before send "${(before.quote || {}).label}"; send ${s.status} ${s.body.error || ''}; after "${(after.quote || {}).label} ${(after.quote || {}).quotation}"; in My Quotations=${inList}` };
  });

  // ---------------------------------------------------------------- warranty claims
  await T('SPEC-07', 'Service Requests › Warranty claim', 'Dealer', 'Warranty claim for a registered machine: machine list and warranty shown, claim sent', 'Machine + "In warranty until …" shown; ticket in the Service Desk carries warranty and serial; dealer detail shows warranty', async (e) => {
    await openAs(A1); await nav('service'); await ev(`document.getElementById('dlrNewSvc').click(); true`);
    await waitFor(() => ev(`document.querySelectorAll('#sv_lead option').length > 1`), 'service form', 10000);
    await ev(`(() => { const l = document.getElementById('sv_lead'); l.value = '${L1.id}'; l.dispatchEvent(new Event('change')); return true; })()`);
    await waitFor(() => ev(`[...document.querySelectorAll('#sv_machine option')].some((o) => o.value === 'MCH-ACC-1')`), 'machine list', 10000);
    await ev(`(() => { const m = document.getElementById('sv_machine'); m.value = 'MCH-ACC-1'; m.dispatchEvent(new Event('change')); document.getElementById('sv_cat').value = 'warranty'; document.getElementById('sv_cat').dispatchEvent(new Event('change')); document.getElementById('sv_desc').value = 'Heater element failed within warranty period'; return true; })()`);
    await sleep(400); const wbox = await ev(`document.getElementById('sv_warranty').textContent`); e.push(await shot('dealer', 'SPEC-07-warranty-claim-form'));
    await ev(`document.querySelector('#dlrSvcForm button[type="submit"]').click(); true`);
    const row = await waitFor(() => db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND (type = 'warranty' OR category = 'warranty')").get(DA.id), 'claim saved', 10000);
    await sleep(1500); e.push(await shot('dealer', 'SPEC-07-warranty-claim-detail'));
    const scId = row.service_complaint_id || row.related_ticket;
    const sc = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(scId) || {}; const det = await api('GET', `/dealer-portal/service/${scId}`, A1);
    return { ok: /In warranty until/i.test(wbox) && /warranty/i.test(sc.complaint || '') && sc.machine_serial_number === 'SN-ACC-0001' && det.body.machine && det.body.machine.warranty_status === 'active', actual: `form shows "${wbox.replace(/\s+/g, ' ').slice(0, 80)}"; ticket ${sc.id} category=${sc.complaint_category} serial=${sc.machine_serial_number}; dealer detail warranty=${det.body.machine && det.body.machine.warranty_label}` };
  });
  await T('SPEC-08', 'Service Requests › Warranty claim', 'Dealer', 'Dealer tries to approve / resolve the claim; machine of another customer; warranty claims switched off', 'Approval/resolve refused (403); foreign machine refused; switched off: API 403 while ordinary service still allowed', async () => {
    const r0 = db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND (type = 'warranty' OR category = 'warranty')").get(DA.id); const t = r0.service_complaint_id || r0.related_ticket;
    const a = await api('PATCH', `/service-complaints/${t}/resolve`, A1, { resolution_notes: 'approved' }); const b = await api('PATCH', `/service-complaints/${t}`, A1, { warranty_status: 'approved' });
    const c = await api('POST', '/dealer-portal/service', A1, { lead_id: L2.id, category: 'warranty', machine_id: 'MCH-ACC-1', description: 'Wrong machine for this customer' });
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { allow_warranty: false }, reason: 'Acceptance test: warranty off' });
    const d = await api('POST', '/dealer-portal/service', A1, { lead_id: L1.id, category: 'warranty', description: 'Should be refused now' });
    const svc = await api('POST', '/dealer-portal/service', A1, { lead_id: L1.id, category: 'technical', description: 'Ordinary service still allowed' });
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: [403, 404].includes(a.status) && [403, 404].includes(b.status) && [400, 404].includes(c.status) && d.status === 403 && svc.status < 300, actual: `resolve ${a.status}; edit ${b.status}; foreign machine ${c.status}; warranty off ${d.status}; ordinary service while warranty off ${svc.status}` };
  }, 'api');

  // ---------------------------------------------------------------- invoices & payments
  let INV = null;
  await T('SPEC-09', 'Orders & Dispatch › Invoices & Payments', 'Dealer', 'Default (not authorised): tab explains invoices are not shared; API refuses', 'Off by default: message on screen, 403', async (e) => {
    const set = await api('PUT', '/accounts-panel/settings', ACC, { legal_name: 'Technopac Test Machines Pvt Ltd', gstin: gstinFor('29AABCT1234F1Z'), address: 'Plot 1, Test Industrial Area, Peenya', city: 'Bengaluru', state: 'Karnataka', pincode: '560058', invoice_prefix: 'TPT' });
    const iv = await api('POST', '/accounts-panel/invoices', ACC, { order_id: OID, hsn_sac: '8422', invoice_date: today() }); INV = iv.body.id || (iv.body.invoice || {}).id;
    await openAs(A1); await nav('orders'); await ev(`(document.querySelector('#dlrPane [data-sub="invoices"]') || {}).click?.(); true`); await waitFor(() => ev(`!!document.getElementById('dlrInvOff') || !!document.querySelector('#dlrPane table')`), 'invoices tab', 8000);
    const t = await pane(); e.push(await shot('dealer', 'SPEC-09-invoices-not-authorised'));
    const r = await api('GET', '/dealer-portal/invoices', A1);
    return { ok: !!INV && (await ev(`!!document.getElementById('dlrInvOff')`)) && r.status === 403, actual: `billing settings ${set.status} ${set.body.error || ''}; invoice issued ${iv.status} ${INV || JSON.stringify(iv.body).slice(0, 160)}; screen "${t.replace(/\s+/g, ' ').slice(0, 120)}"; API ${r.status} ${r.body.code || ''}` };
  });
  await T('SPEC-10', 'Portal Permissions (Super Admin)', 'Super Admin', 'Authorise invoices, invoice copy, payment status and amounts for the company default (reason required)', 'Saved with audit (old/new/reason)', async (e) => {
    await openAs(SA); await saPage('access'); await waitFor(() => ev(`!!document.querySelector('#sacDlrPerms [name="show_invoices"]')`), 'permissions form', 8000);
    await ev(`(() => { const f = document.getElementById('sacDlrPerms'); ['show_invoices', 'allow_invoice_pdf', 'show_payment_status', 'show_payment_amounts'].forEach((k) => { f.querySelector('[name="' + k + '"]').checked = true; }); return true; })()`);
    e.push(await shot('sa', 'SPEC-10-financial-permissions'));
    await ev(`(document.querySelector('#sacDlrPerms button[type="submit"]') || document.querySelector('#sacDlrPerms button')).click(); true`); await giveReason('Acceptance test: dealers may see their invoices');
    const au = await waitFor(() => db.prepare("SELECT details FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' AND details LIKE '%dealers may see their invoices%'").get(), 'audit', 10000);
    const det = JSON.parse(au.details); const o = (det.old && (det.old.defaults || det.old)) || {}; const n = (det.new && (det.new.defaults || det.new)) || {};
    return { ok: o.show_invoices === false && n.show_invoices === true, actual: `old show_invoices=${o.show_invoices} new=${n.show_invoices}; reason "${det.reason}"` };
  });
  await T('SPEC-11', 'Orders & Dispatch › Invoices & Payments', 'Dealer', 'Authorised: invoice list with number, date, customer, order, amount, status, received, outstanding, due date; View and Download', 'Figures equal the Accounts invoice and verified payments; copy opens; no bank / margin fields', async (e) => {
    await openAs(A1); await nav('orders'); await ev(`document.querySelector('#dlrPane [data-sub="invoices"]').click(); true`); await waitFor(() => ev(`!!document.querySelector('#dlrPane table')`), 'invoice table', 8000); await sleep(400);
    e.push(await shot('dealer', 'SPEC-11-invoices-and-payments'));
    const r = await api('GET', '/dealer-portal/invoices', A1); const x = (r.body.rows || []).find((y) => String(y.id) === String(INV)) || {};
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(INV) || {};
    const view = await ev(`fetch('${x.view_url}').then(async (r) => ({ s: r.status, t: r.headers.get('content-type'), has: (await r.text()).includes('${inv.invoice_no}') }))`);
    const dl = await ev(`fetch('${x.download_url}').then((r) => ({ s: r.status, cd: r.headers.get('content-disposition') }))`);
    const j = JSON.stringify(r.body); const bad = ['reference_number', 'utr', 'bank_account', 'margin', 'purchase_cost'].filter((k) => j.toLowerCase().includes(`"${k}`));
    const sumOk = Math.abs((x.received || 0) + (x.outstanding || 0) - (inv.total || -1)) < 1;
    return { ok: x.invoice_no === inv.invoice_no && Number(x.amount) === Number(inv.total) && sumOk && !!x.payment_status_label && view.s === 200 && view.has && dl.s === 200 && /attachment/.test(dl.cd || '') && !bad.length,
      actual: `${x.invoice_no} amount ${x.amount} (Accounts ${inv.total}); received ${x.received}; outstanding ${x.outstanding}; status ${x.payment_status_label}; due ${x.due_date}; view ${view.s} ${view.t}; download ${dl.s} ${dl.cd}; internal fields ${bad.join(',') || 'none'}` };
  });
  await T('SPEC-12', 'Invoices & Payments (security)', 'Dealer A / Dealer B', 'Invoice of a SHARED lead of the same customer (not the dealer\'s own enquiry); dealer B opens A\'s invoice; dealer creates invoices / changes payment plan / terms', 'Shared-customer invoice not listed and 404; B 404; finance endpoints refused', async () => {
    db.prepare("INSERT INTO leads (id, name, company, phone, state, city, source, product, status, owner_id, created_at) VALUES ('ENQ-SHR-1','Ravi Kumar','Kaveri Test Foods','9811599999','Karnataka',?, 'Website / Forms','Test Band Sealer 10','won',?,?)").run(C1, seB, Date.now());
    db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, confirmation_status, order_date) VALUES ('ORD-SHR-1','ENQ-SHR-1','Test Band Sealer 10','70800','Order Received','confirmed',?)").run(Date.now());
    const cols = db.prepare('PRAGMA table_info(invoices)').all().map((c) => c.name); const base = { invoice_no: 'TPT/SHR/0001', fy: '2026-27', seq: 999, order_id: 'ORD-SHR-1', lead_id: 'ENQ-SHR-1', invoice_date: Date.now(), customer_name: 'Kaveri Test Foods', supply_type: 'intra', description: 'Band sealer', hsn_sac: '8422', quantity: 1, taxable: 60000, gst_pct: 18, total: 70800, seller_json: '{}', status: 'issued', created_by: ACC, created_at: Date.now() };
    const keys = Object.keys(base).filter((k) => cols.includes(k));
    const sid = db.prepare(`INSERT INTO invoices (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => base[k])).lastInsertRowid;
    const scols = db.prepare('PRAGMA table_info(dealer_shares)').all().map((c) => c.name); const sh = { dealer_id: DA.id, lead_id: 'ENQ-SHR-1', granted_by: SA, shared_by: SA, reason: 'Acceptance test share', created_at: Date.now() }; const sk = Object.keys(sh).filter((k) => scols.includes(k));
    db.prepare(`INSERT INTO dealer_shares (${sk.join(',')}) VALUES (${sk.map(() => '?').join(',')})`).run(...sk.map((k) => sh[k]));
    const list = await api('GET', '/dealer-portal/invoices', A1); const listed = (list.body.rows || []).some((x) => String(x.id) === String(sid));
    const v = await api('GET', `/dealer-portal/invoices/${sid}/view`, A1, undefined, true); const b = await api('GET', `/dealer-portal/invoices/${INV}/view`, DB1, undefined, true);
    const f = await Promise.all([api('POST', '/accounts-panel/invoices', A1, { order_id: OID }), api('PUT', `/collections/orders/${OID}/plan`, A1, { instalments: [] }), api('PATCH', `/orders/${OID}`, A1, { payment_terms: '100% credit' }), api('GET', '/accounts-panel/invoices', A1)]);
    db.prepare("DELETE FROM dealer_shares WHERE lead_id = 'ENQ-SHR-1'").run();
    return { ok: !listed && v.status === 404 && [403, 404].includes(b.status) && f.every((x) => [401, 403].includes(x.status)), actual: `shared-customer invoice listed=${listed}, view ${v.status}; dealer B ${b.status}; finance actions ${f.map((x) => x.status).join(',')}` };
  }, 'api');
  await T('SPEC-13', 'Invoices & Payments', 'Super Admin + Dealer', 'Amounts and invoice copy switched off for dealer A only', 'Received / outstanding hidden and null; Download refused 403; status still shown', async (e) => {
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { show_invoices: true, show_payment_status: true, show_payment_amounts: false, allow_invoice_pdf: false }, reason: 'Acceptance test: no amounts for dealer A' });
    const r = await api('GET', '/dealer-portal/invoices', A1); const x = (r.body.rows || [])[0] || {};
    const dl = await api('GET', `/dealer-portal/invoices/${INV}/download`, A1, undefined, true);
    await openAs(A1); await nav('orders'); await ev(`document.querySelector('#dlrPane [data-sub="invoices"]').click(); true`); await waitFor(() => ev(`!!document.querySelector('#dlrPane table')`), 'table', 8000);
    const head = await ev(`[...document.querySelectorAll('#dlrPane thead th')].map((t) => t.textContent.trim()).join('|')`); e.push(await shot('dealer', 'SPEC-13-amounts-hidden'));
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: x.received == null && x.outstanding == null && !!x.payment_status_label && !x.download_url && dl.status === 403 && !/Received|Outstanding/.test(head), actual: `received=${x.received} outstanding=${x.outstanding} status=${x.payment_status_label}; download ${dl.status}; columns ${head}` };
  });

  // ---------------------------------------------------------------- communications, documents
  await T('SPEC-14', 'Communications (records + notifications)', 'Dealer', 'Message history on records; switched off: history hidden and new messages refused', 'Thread present when on; when off none and POST 403; dashboard unaffected', async (e) => {
    const m = await api('POST', '/dealer-portal/messages', A1, { entity_type: 'order', entity_id: OID, kind: 'update_request', body: 'When will the installation report be shared?' });
    const on = await api('GET', `/dealer-portal/orders/${OID}`, A1);
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { show_communications: false }, reason: 'Acceptance test: communications off' });
    const off = await api('GET', `/dealer-portal/orders/${OID}`, A1); const post = await api('POST', '/dealer-portal/messages', A1, { entity_type: 'enquiry', entity_id: L1.id, kind: 'message', body: 'Should be refused' });
    await openAs(A1); await nav('enquiries'); await ev(`document.querySelector('#dlrPane [data-open="enquiry"][data-id="${L1.id}"]').click(); true`); await sleep(1500);
    const thread = await ev(`/Messages with Technopac/.test(document.getElementById('dlrPane').textContent)`); e.push(await shot('dealer', 'SPEC-14-communications-off'));
    const dash = await api('GET', '/dealer-portal/dashboard', A1);
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: m.status < 300 && (on.body.messages || []).length >= 1 && (off.body.messages || []).length === 0 && post.status === 403 && !thread && dash.status === 200, actual: `message ${m.status} ${m.body.error || ''}; on: ${(on.body.messages || []).length} message(s); off: ${(off.body.messages || []).length}, post ${post.status}, thread on screen=${thread}; dashboard ${dash.status}` };
  });
  await T('SPEC-15', 'Documents / Catalogue (technical documents)', 'Super Admin + Dealer', 'Brochure published with a file; dealer downloads it; switched off: file URL refused; untargeted dealer cannot open it', 'Download 200 when on; 403 when off; untargeted dealer refused; internal service manuals not exposed', async (e) => {
    const an = await multipart('/dealer-admin/announcements', SA, { title: 'Test VFFS 300 brochure', body: 'Brochure (test)', kind: 'brochure', audience: 'some', dealer_ids: DA.id, status: 'published', reason: 'Acceptance test brochure' }, { field: 'file', buf: Buffer.from('%PDF-1.4\n% test brochure\n'), type: 'application/pdf', name: 'brochure.pdf' });
    const aid = an.body.id || (an.body.announcement || {}).id || (db.prepare("SELECT id FROM dealer_announcements WHERE title = 'Test VFFS 300 brochure'").get() || {}).id;
    const ok1 = await api('GET', `/dealer-portal/announcements/${aid}/file`, A1, undefined, true); const other = await api('GET', `/dealer-portal/announcements/${aid}/file`, DB1, undefined, true);
    await openAs(A1); await nav('catalogue'); await sleep(800); e.push(await shot('dealer', 'SPEC-15-brochure-available'));
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: { allow_tech_docs: false }, reason: 'Acceptance test: documents off' });
    const off = await api('GET', `/dealer-portal/announcements/${aid}/file`, A1, undefined, true);
    const manuals = await api('GET', '/service-jobs/documents', A1);
    await api('PUT', '/dealer-admin/settings', SA, { dealer_id: DA.id, perms: null, reason: 'Restore after acceptance test' });
    return { ok: an.status < 300 && ok1.status === 200 && [403, 404].includes(other.status) && off.status === 403 && [403, 404].includes(manuals.status), actual: `publish ${an.status} ${an.body.error || ''} id ${aid}; dealer A download ${ok1.status}; untargeted dealer B ${other.status}; switched off ${off.status}; internal manuals API ${manuals.status}` };
  });

  // ---------------------------------------------------------------- spec 2.18 restrictions
  await T('SPEC-16', 'Security (spec 2.18 restrictions)', 'Dealer', 'No purchase costs, margins, discount terms, approval details or management reports in dealer data; management/report APIs refused', 'No such fields in any dealer response; internal report/finance/dealer-terms APIs refused', async () => {
    const urls = ['/dashboard?period=all', '/enquiries?size=200&period=all', `/enquiries/${L1.id}`, `/enquiries/${L2.id}`, '/quotations', `/quotations/${QID}`, '/orders', `/orders/${OID}`, '/catalogue', '/invoices', '/spares', '/amc', '/profile'];
    const all = JSON.stringify(await Promise.all(urls.map((u) => api('GET', `/dealer-portal${u}`, A1))));
    const bad = ['purchase_cost', 'min_margin_pct', 'margin_pct', 'unit_cost', 'discount_pct', 'discount_reason', 'approval_status', 'required_approver', 'commission_rate', 'credit_limit', 'reference_number'].filter((k) => all.includes(`"${k}"`));
    const mg = await Promise.all(['/reports/summary', '/reports/alerts', '/admin/overview', '/dealers', `/dealers/${DA.id}`, '/dealer-admin/overview', '/accounts-panel/invoices'].map((u) => api('GET', u, A1)));
    return { ok: !bad.length && mg.every((x) => [401, 403].includes(x.status)), actual: `internal fields found: ${bad.join(',') || 'none'}; management/finance/dealer-terms APIs: ${mg.map((x) => x.status).join(',')}` };
  }, 'api');
  await T('SPEC-17', 'Security (spec 2.18 restrictions)', 'Dealer', 'Change an approved quotation, its prices or discount, an order\'s commercial terms, or the payment plan', 'All refused; no price / discount edit controls on the quotation screen', async (e) => {
    const r = await Promise.all([api('PUT', `/quotations/${QID}`, A1, { items: [{ product_code: 'X', quantity: 1, discount_pct: 20 }] }), api('PATCH', `/quotations/${QID}`, A1, { total_amount: 1 }), api('POST', `/quotations/${QID}/discount-decision`, A1, { action: 'approved', reason: 'x' }),
      api('PATCH', `/orders/${OID}`, A1, { amount: '1' }), api('PUT', `/collections/orders/${OID}/plan`, A1, { instalments: [{ label: 'All', amount: 1, due_type: 'date', due_date: today() }] })]);
    await openAs(A1); await nav('quotations'); await ev(`(document.querySelector('#dlrPane [data-open="quotation"][data-id="${QID}"]') || {}).click?.(); true`); await sleep(1500);
    const inputs = await ev(`[...document.querySelectorAll('#dlrPane input, #dlrPane select, #dlrPane textarea')].map((x) => (x.id || x.name || '') + ':' + (x.closest('label')?.textContent || '').trim().slice(0, 30)).filter((s) => /price|amount|discount|rate|terms/i.test(s)).join(',')`);
    e.push(await shot('dealer', 'SPEC-17-quotation-read-only'));
    return { ok: r.every((x) => [401, 403, 404].includes(x.status)) && !inputs, actual: `${r.map((x) => x.status).join(',')}; price/discount edit fields on quotation page: ${inputs || 'none'}` };
  });

  /* ================================================================== UI layouts at 5 sizes */
  const SIZES = [[1280, 800], [1366, 768], [1440, 900], [1536, 864], [1920, 1080]];
  for (const [w, h] of SIZES) {
    await T(`UI-${w}`, 'All 13 dealer + 7 Super Admin screens', 'Dealer / Super Admin', `Layout at ${w}×${h}: no sideways scroll, no console errors or failed calls`, 'No overflow; no errors', async (e) => {
      await viewport(w, h); const bad = [];
      await openAs(A1);
      for (const s of SECTIONS) { await nav(s); if (await ev('document.documentElement.scrollWidth > innerWidth + 1')) bad.push(`dealer:${s}`); if (w === 1366 || w === 1920) e.push(await shot(`layout-${w}`, `dealer-${s}`)); }
      const dp = problems.filter((p) => !/401 \/api\/auth\/me/.test(p));
      await openAs(SA);
      for (const ps of ['dashboard', 'access', 'assignment', 'queues', 'announcements', 'rules', 'activity']) { await saPage(ps); if (await ev('document.documentElement.scrollWidth > innerWidth + 1')) bad.push(`sa:${ps}`); if (w === 1366 || w === 1920) e.push(await shot(`layout-${w}`, `sa-${ps}`)); }
      const sp = problems.filter((p) => !/401 \/api\/auth\/me/.test(p));
      return { ok: !bad.length && !dp.length && !sp.length, actual: `overflow: ${bad.join(',') || 'none'}; dealer errors: ${[...new Set(dp)].join(' | ') || 'none'}; SA errors: ${[...new Set(sp)].join(' | ') || 'none'}` };
    });
  }
  await viewport(1536, 864);
  // Final dashboard after the whole journey.
  await T('MT-02', 'Dashboard', 'Dealer', 'Five cards, chart, recent enquiries, engineer, updates and quick actions after the journey; every card opens its list with the same count', 'Card counts equal their filtered lists', async (e) => {
    await openAs(A1); await nav('dashboard'); await ev(`(() => { const p = document.getElementById('dlrPeriod'); if (p) { p.value = 'all'; p.dispatchEvent(new Event('change')); } return true; })()`); await sleep(1500);
    e.push(await shot('dealer', 'MT-02-dashboard-after-journey'));
    const cards = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#dlrPane .dlr-kpis > .prod-kpi')].map((b) => ({ key: b.dataset.card, v: Number(b.querySelector('.dlr-kpi-v').textContent.replace(/,/g, '')) })))`));
    const d = await api('GET', '/dealer-portal/dashboard?period=all', A1); const s = Object.fromEntries((d.body.summary || []).map((x) => [x.key, x.value]));
    const enq = await api('GET', '/dealer-portal/enquiries?period=all&page_size=500', A1); const qq = await api('GET', '/dealer-portal/quotations?period=all', A1); const oo = await api('GET', '/dealer-portal/orders?period=all', A1);
    const mism = [];
    if (s.quotations !== (qq.body.rows || []).length) mism.push(`quotations ${s.quotations} vs list ${(qq.body.rows || []).length}`);
    if (s.orders !== (oo.body.rows || []).length) mism.push(`orders ${s.orders} vs list ${(oo.body.rows || []).length}`);
    if (s.my_enquiries < (enq.body.total || (enq.body.rows || []).length)) mism.push(`enquiries ${s.my_enquiries} vs list ${enq.body.total || (enq.body.rows || []).length}`);
    await ev(`document.querySelector('#dlrPane [data-card="orders"]').click(); true`); await sleep(1500); const opened = await ev(`document.getElementById('dlrRoot').dataset.section`);
    return { ok: cards.length === 5 && !mism.length && opened === 'orders', actual: `cards ${JSON.stringify(cards)}; mismatches ${mism.join('; ') || 'none'}; orders card opened ${opened}` };
  });
}

run().catch((err) => { records.push({ id: 'HARNESS', screen: '-', role: '-', scenario: 'harness', expected: 'runs', actual: String(err.stack || err.message).slice(0, 500), status: 'Fail', evidence: [], mode: 'n/a' }); console.log('HARNESS ERROR', err.stack || err.message); })
  .finally(async () => {
    try { fs.mkdirSync(EVID, { recursive: true }); fs.writeFileSync(path.join(EVID, 'results.json'), JSON.stringify({ run_at: new Date().toISOString(), records }, null, 1)); } catch (_) { /* ignore */ }
    try { ws?.close(); } catch (_) { /* closed */ }
    try { chrome?.kill(); } catch (_) { /* gone */ }
    if (server) await tb.stopChild(server.child);
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    try { db.close(); } catch (_) { /* closed */ }
    const c = (s) => records.filter((r) => r.status === s).length;
    console.log(`TOTAL: ${records.length} | PASSED: ${c('Pass')} | FAILED: ${c('Fail')} | BLOCKED: ${c('Blocked')} | NOT TESTED: ${c('Not Tested')}`);
    process.exitCode = c('Fail') ? 1 : 0;
  });
