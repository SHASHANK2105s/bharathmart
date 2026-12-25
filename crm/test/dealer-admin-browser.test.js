'use strict';

/**
 * Dealer portal admin, spec 2.18 s17 (isolated DB / server, sample dealers only). Super Admin: More modules entry,
 * 7 sections with open counts, decide a duplicate check, approve a profile change, reply to a dealer message, publish a
 * targeted announcement, create a dealer login (temporary password shown once), switch prices off for one dealer;
 * Dealers-screen button. Purchase & Stores: button on Spare Parts opens the dealer spare queue; status change reaches
 * the dealer. A Sales Engineer is refused. No console errors or refused calls.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-admin-browser', isolate: true });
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
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000).catch((e) => { console.log('DIAG boot', JSON.stringify([...new Set(problems)])); throw e; });
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;


async function run() {
  const SA = users.admin; const SE = users.rajesh; const now = Date.now();
  db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_sales_rep_id, created_at) VALUES ('DLR-AD-A', 'Sample Admin Alpha Dealers', 'dealer', 'active', 'Karnataka', ?, ?)").run(SE, now);
  db.prepare("INSERT INTO dealers (id, name, type, status, state, created_at) VALUES ('DLR-AD-B', 'Sample Admin Beta Dealers', 'distributor', 'active', 'Tamil Nadu', ?)").run(now);
  const DA = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Admin Alpha Login', 'adm.alpha@sample.test', 'x', 'staff', 'dealer', 'self_leads_only', 'Karnataka', 'Karnataka', 'DLR-AD-A', 1, 0, ?)").run(now).lastInsertRowid;
  const ST = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES ('Sample Admin Stores', 'adm.stores@sample.test', 'x', 'staff', 'purchase_stores', 'all_india', 'Karnataka', 'Bengaluru', 1, 0, ?, 'Active')").run(now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at) VALUES ('ENQ-AD1', 'Ravi Sample', 'Sample <b>Bold</b> Foods', '9811122001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Dealer', 'VFFS', 'contacted', ?, 'DLR-AD-A', ?)").run(SE, now);
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES ('ENQ-AD2', 'Direct Sample', 'Direct Sample Agro', '9811122002', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'VFFS', 'new', ?, ?)").run(SE, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // sample dealer activity through the portal API
  const cl = await json('POST', '/api/dealer-portal/enquiries', { name: 'Other', company: 'Direct Sample Agro', phone: '9811122002', city: 'Mysuru', state: 'Karnataka', product_category: 'VFFS', description: 'Needs a VFFS for spices', confirm_duplicate: true }, DA);
  const sp = await json('POST', '/api/dealer-portal/spares', { lead_id: 'ENQ-AD1', part_name: 'Sample heater', quantity: 1 }, DA);
  await json('PUT', '/api/dealer-portal/profile', { phone: '9800002222', reason: 'New number' }, DA);
  await json('POST', '/api/dealer-portal/messages', { entity_type: 'enquiry', entity_id: 'ENQ-AD1', kind: 'update_request', body: 'Any news on the demo?' }, DA);
  check('setup: dealer sample activity created (duplicate check, spare request, profile change, message)', cl.status === 201 && sp.status === 201, `${cl.status} ${sp.status}`);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
    else if (m.method === 'Page.javascriptDialogOpening') cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const pane = () => evaluate(`document.getElementById('dlaPane')?.textContent || ''`);
  // fill the open <dialog> and press its main button
  const dialog = (vals) => evaluate(`(() => { const d = document.querySelector('dialog.dla-dialog[open]'); if (!d) return false; const v = ${JSON.stringify(vals)}; for (const [k, x] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (el) el.value = x; } d.querySelector('button[value="ok"]').click(); return true; })()`);

  await openAs(SA);
  await waitFor(() => evaluate(`!!document.getElementById('shdNav')`), 'nav', 15000);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin opens a panel's own screen from Panel Control >
  // that panel > "Open the panel's own screen" (the old per-panel menu items are gone).
  const menu = await evaluate(`(async () => { saConsoleGo('panels', { panel: '2-18', ps: 'dashboard' }); for (let i = 0; i < 100; i += 1) { const b = document.querySelector('#sacRoot [data-open-view="dealeradmin"]'); if (b) { b.click(); return true; } await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
  check('Super Admin: "Dealer portal admin" opens from Panel Control (Dealer / Distributor panel)', menu === true, String(menu));
  await waitFor(() => evaluate(`document.getElementById('view-dealeradmin')?.classList.contains('active') && /Sample Admin Alpha Dealers/.test(document.getElementById('dlaPane')?.textContent || '')`), 'dealer admin', 15000);
  const t = await evaluate(`[...document.querySelectorAll('#dlaTabs .prod-tab')].map((b) => b.textContent.trim())`);
  check('Super Admin: 7 sections with open counts (duplicate checks, profile changes, messages, spare parts); dealers table with performance', t.length === 7 && t.some((x) => /^Duplicate checks\s*1$/.test(x)) && t.some((x) => /^Profile changes\s*1$/.test(x)) && t.some((x) => /^Spare parts\s*1$/.test(x)) && (await pane()).includes('Orders') && !/Conversion|%/.test(await pane()), JSON.stringify(t)); // 23 Dec 2026 (DEF-09): counts, no conversion %
  await shot('dealer-admin-1366.png');
  // R3-DEF-04 (Antigravity round 3): Settings: the invoice warning reads "Warning:" (no blank symbol) and the
  // "Reminders and repeat entries" heading starts on its own row below the MFA tick box.
  await evaluate(`document.querySelector('#dlaTabs [data-tab="settings"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlaSettings')`), 'settings', 10000);
  const lay = await evaluate(`(() => { const f = document.getElementById('dlaSettings'); const h = [...f.querySelectorAll('h3')].find((x) => /Reminders and repeat entries/.test(x.textContent));
    const mfa = f.querySelector('[name="mfa"]').closest('label'); const w = f.querySelector('.dla-warn');
    return { below: h.getBoundingClientRect().top >= mfa.getBoundingClientRect().bottom - 1, left: Math.round(h.getBoundingClientRect().left - f.getBoundingClientRect().left), warn: (w && w.textContent || '').slice(0, 9) }; })()`);
  check('Super Admin settings: invoice warning starts with "Warning:"; the reminders heading is on its own row', lay.below && lay.left < 40 && lay.warn === 'Warning: ', JSON.stringify(lay));
  // duplicate check decision
  await evaluate(`document.querySelector('#dlaTabs [data-tab="claims"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="claim"]')`), 'claims', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="claim"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'claim dialog', 5000);
  await dialog({ decision: 'accept', note: 'The dealer introduced this customer' });
  await waitFor(() => db.prepare("SELECT status FROM dealer_enquiry_claims WHERE id = ?").get(cl.body.id).status === 'accepted', 'claim decided', 10000);
  check('Duplicate check: decided on screen; the existing enquiry is linked to the dealer', db.prepare("SELECT dealer_id FROM leads WHERE id = 'ENQ-AD2'").get().dealer_id === 'DLR-AD-A');
  // profile change
  await evaluate(`document.querySelector('#dlaTabs [data-tab="profile"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="prof"]')`), 'profile tab', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="prof"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'profile dialog', 5000);
  await dialog({ decision: 'approve' });
  await waitFor(() => db.prepare("SELECT phone FROM dealers WHERE id = 'DLR-AD-A'").get().phone === '9800002222', 'profile applied', 10000);
  check('Profile change: approved on screen and applied to the dealer record', true);
  // message reply
  await evaluate(`document.querySelector('#dlaTabs [data-tab="messages"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="reply"]')`), 'messages tab', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="reply"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'reply dialog', 5000);
  await dialog({ body: 'Demo planned for Monday' });
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM dealer_messages WHERE from_dealer = 0 AND body = 'Demo planned for Monday'").get().n === 1, 'reply saved', 10000);
  check('Messages: reply sent on screen; the dealer is notified', notes(DA, 'Reply from Technopac%') === 1);
  // announcement
  await evaluate(`document.querySelector('#dlaTabs [data-tab="announcements"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="ann"]')`), 'announcements tab', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="ann"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'ann dialog', 5000);
  await dialog({ title: 'Sample Karnataka circular', body: 'New price list from next month', audience: 'some', states: 'Karnataka' });
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM dealer_announcements WHERE title = 'Sample Karnataka circular'").get().n === 1, 'announcement saved', 10000);
  await waitFor(async () => /Sample Karnataka circular/.test(await pane()), 'announcement listed', 10000).catch(async (e) => { console.log('DIAG ann', (await pane()).slice(0, 400), await evaluate(`document.getElementById('dlaStatus').textContent`), JSON.stringify(problems)); throw e; });
  check('Announcements: published to Karnataka on screen; the Karnataka dealer is notified', notes(DA, 'Technopac announcement%') === 1 && /Karnataka/.test(await pane()), `${notes(DA, 'Technopac announcement%')}`);
  // dealer page: login + permissions
  await evaluate(`document.querySelector('#dlaTabs [data-tab="dealers"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="dealer"][data-id="DLR-AD-B"]')`), 'dealers tab', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="dealer"][data-id="DLR-AD-B"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlaPane [data-act="newlogin"]')`), 'dealer page', 10000);
  await evaluate(`document.querySelector('#dlaPane [data-act="newlogin"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'login dialog', 5000);
  await dialog({ name: 'Sample Beta Person', email: 'adm.beta@sample.test', tier: 'dealer', reason: 'New dealer staff member joined' });
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open] .dla-pw')`), 'temporary password shown', 10000);
  const pw = await evaluate(`document.querySelector('dialog.dla-dialog[open] .dla-pw').textContent`);
  await evaluate(`document.querySelector('dialog.dla-dialog[open] button[value="ok"]').click(); true`);
  const nu = db.prepare("SELECT * FROM users WHERE email = 'adm.beta@sample.test'").get() || {};
  check('Logins: created on the dealer page; the temporary password is shown once; the login must change it', nu.dealer_id === 'DLR-AD-B' && Number(nu.must_change_password) === 1 && pw.length >= 10, `${nu.dealer_id} ${pw.length}`);
  await waitFor(() => evaluate(`!!document.getElementById('dlaPerms')`), 'perms form', 10000);
  await evaluate(`(() => { const f = document.getElementById('dlaPerms'); f.querySelector('[name="show_prices"]').value = '0'; f.querySelector('[name="reason"]').value = 'Prices hidden on owner request'; f.querySelector('[type=submit]').click(); return true; })()`);
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'dealer_portal_settings'").get(); return r && JSON.parse(r.value).per_dealer['DLR-AD-B'] && JSON.parse(r.value).per_dealer['DLR-AD-B'].show_prices === false; }, 'perm saved', 10000);
  check('Permissions: prices switched off for one dealer on screen, with the reason in the audit log', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' AND details LIKE '%Prices hidden on owner request%'").get());
  check('Super Admin screens: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  // Dealers screen button
  await evaluate(`document.querySelector('.nav-item[data-view="dealers"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlaOpenBtn')`), 'dealers button', 10000);
  check('Dealers screen: a "Dealer portal admin" button opens the admin screen', await evaluate(`document.getElementById('dlaOpenBtn').click(); new Promise((r) => setTimeout(() => r(document.getElementById('view-dealeradmin').classList.contains('active')), 800))`));

  // Stores
  await openAs(ST);
  await evaluate(`document.querySelector('.nav-item[data-view="spares"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlaSparesBtn')`), 'stores button', 15000);
  await evaluate(`document.getElementById('dlaSparesBtn').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-dealeradmin')?.classList.contains('active') && !!document.querySelector('#dlaPane [data-act="spare"]')`), 'stores spare queue', 15000);
  const stTabs = await evaluate(`[...document.querySelectorAll('#dlaTabs .prod-tab')].map((b) => b.dataset.tab)`);
  await evaluate(`document.querySelector('#dlaPane [data-act="spare"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.dla-dialog[open]')`), 'spare dialog', 5000);
  await dialog({ status: 'stock_checked', note: 'One in stock at Bengaluru' });
  await waitFor(() => db.prepare("SELECT status FROM dealer_requests WHERE id = ?").get(sp.body.id).status === 'stock_checked', 'spare status saved', 10000);
  // D-2 (19 Dec): Stores also answer spare-parts dealer questions, so Messages sits beside Spares; no other dealer screens.
  check('Stores: "Dealer spare requests" on the Spare Parts screen opens the spare queue (plus spare-parts messages, D-2); a status change reaches the dealer', JSON.stringify(stTabs) === JSON.stringify(['messages', 'spares']), JSON.stringify(stTabs));
  check('Stores: the dealer is told about the new status', notes(DA, 'Spare parts request%Stock checked%') === 1);

  // a salesperson without Dealer management edit gets no admin. Owner decision D-2 (19 Dec):
  // an assigned Sales Engineer may open the overview only to answer their own dealers' messages.
  const seOv = await json('GET', '/api/dealer-admin/overview', null, SE);
  const seClaims = await json('GET', '/api/dealer-admin/claims', null, SE);
  const seCan = (seOv.body && seOv.body.can) || {};
  check('A Sales Engineer cannot manage dealers (D-2: may only answer their own dealer messages)',
    seOv.status === 200 && seCan.manage === false && seCan.answer === true && seCan.claims !== true
      && !((seOv.body && seOv.body.dealers) || []).length && seClaims.status === 403,
    JSON.stringify({ ov: seOv.status, can: seCan, dealers: ((seOv.body && seOv.body.dealers) || []).length, claims: seClaims.status }));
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
