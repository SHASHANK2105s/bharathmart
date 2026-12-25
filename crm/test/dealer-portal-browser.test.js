'use strict';

/**
 * Dealer / Distributor portal, spec 2.18 (isolated DB / server; rebuilt 4 Dec 2026). API: own enquiries, released
 * quotations (customer price only), orders with dispatch and a payment label; registration through the portal
 * (dealership fixed by the server, forged fields refused), duplicates hide the other customer; quotation requests to the
 * sales manager, warranty requests become tickets; other dealers isolated; internal APIs refused; suspended dealership
 * loses the portal. Screens (12 Dec redesign): lands on the Dashboard (5 cards + chart), 13-item sidebar, card -> filtered
 * list, register + duplicate warning, record page + message, service and spare forms, XSS-safe, no console errors or
 * refused calls, fits 390 px; other roles unaffected.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-portal-browser', isolate: true });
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
  const SE = users.rajesh; const now = Date.now(); const DAYMS = 86400000;
  // 11 Dec 2026 (owner-approved): the dealer's own representative gets the enquiry first only when checked in today and covering it.
  require('../services/sales-engineer-coverage').validateAndSave(SE, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  tb.checkInToday(db, SE);
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_sales_rep_id, assigned_products, created_at) VALUES (?, ?, 'dealer', ?, 'Karnataka', ?, ?, ?)");
  D.run('DLR-P-A', 'Alpha Packaging Traders', 'active', SE, 'Pouch Packing Machine, Filling Machine', now); D.run('DLR-P-B', 'Beta Traders', 'active', SE, null, now);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?, ?, 'x', 'staff', 'dealer', 'self_leads_only', 'Karnataka', 'Karnataka', ?, 1, 0, ?)");
  const DA = U.run('Alpha Dealer User', 'alpha@dealer.test', 'DLR-P-A', now).lastInsertRowid;
  const DB = U.run('Beta Dealer User', 'beta@dealer.test', 'DLR-P-B', now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at) VALUES (?, ?, ?, ?, 'Karnataka', 'Bengaluru', 'Karnataka', 'Dealer / Distributor', 'Pouch Packing Machine', ?, ?, ?, ?)");
  L.run('ENQ-D1', 'Ravi', 'Kaveri <img src=x onerror="window.__dlrXss=1"> Foods', '9845500601', 'quoted', SE, 'DLR-P-A', now - 10 * DAYMS);
  L.run('ENQ-D2', 'Suma', 'Beta Customer Pvt Ltd', '9845500602', 'new', null, 'DLR-P-B', now - 2 * DAYMS);
  const Q = db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, created_by, net_amount, gst_amount, total_amount, discount_pct, valid_till, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  Q.run('QT-D1', 'ENQ-D1', 'Pouch Packing Machine PPM-300', '500000', 'sent', 'approved', SE, 500000, 90000, 590000, 7, new Date(now + 20 * DAYMS).toISOString().slice(0, 10), now - 5 * DAYMS, now);
  Q.run('QT-D2', 'ENQ-D1', 'Pouch Packing Machine PPM-300', '480000', 'draft', 'pending', SE, 480000, 86400, 566400, 11, null, now - DAYMS, now);
  Q.run('QT-D3', 'ENQ-D2', 'Filling Machine', '300000', 'sent', 'approved', SE, 300000, 54000, 354000, 2, null, now - DAYMS, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, dispatch_status, dispatch_date, dispatch_carrier, production_status) VALUES ('ORD-D1','ENQ-D1','Pouch Packing Machine PPM-300','590000',?,'confirmed','Installation','dispatched',?,'VRL Logistics','complete')").run(now - 3 * DAYMS, now - DAYMS);
  require('../services/dealer-portal').ensureSchema();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API
  const p = await json('GET', '/api/dealer-portal', null, DA); const b = p.body || {};
  check("API: the portal shows only the dealer's own enquiries, quotations released to the customer and orders", p.status === 200 && b.leads.map((l) => l.id).join() === 'ENQ-D1' && b.quotations.map((q) => q.id).join() === 'QT-D1' && b.orders.map((o) => o.id).join() === 'ORD-D1', JSON.stringify({ l: b.leads && b.leads.map((l) => l.id), q: b.quotations && b.quotations.map((q) => q.id) }));
  const raw = JSON.stringify(b);
  check('API: the quotation carries the customer price only: no cost, margin, discount or internal approval', b.quotations[0].price === 590000 && !/unit_cost|margin|discount|approval_status|566400/.test(raw), raw.slice(0, 80));
  // 19 Dec 2026 (dealer audit F1): the payment label is financial information; "Show payment status" is off by default,
  // so the dealer gets no payment label (the label with the switch on is checked in dealer-security-fixes-verification).
  check('API: the order shows dispatch, and no payment status or amount while payment status is not allowed', b.orders[0].dispatch && b.orders[0].dispatch.carrier === 'VRL Logistics' && b.orders[0].payment_status == null && !('amount' in b.orders[0]), JSON.stringify(b.orders[0]));
  check('API: the dealer sees their dealership, sales manager and authorised products', b.dealer.name === 'Alpha Packaging Traders' && b.dealer.sales_manager && b.dealer.sales_manager.name === 'Rajesh Kumar' && b.dealer.products.length === 2);
  const se = await json('GET', '/api/dealer-portal', null, SE);
  check('API: the portal is refused to a non-dealer', se.status === 403, String(se.status));

  const forged = await json('POST', '/api/dealer-portal/enquiries', { name: 'Gopal', company: 'Nandi Snacks', phone: '9845500699', state: 'Karnataka', city: 'Mysuru', product_category: 'Filling Machine', description: '2 machines, 500 ml', dealer_id: 'DLR-P-B', owner_id: 1 }, DA);
  const reg = await json('POST', '/api/dealer-portal/enquiries', { name: 'Gopal', company: 'Nandi Snacks', phone: '9845500699', state: 'Karnataka', city: 'Mysuru', product_category: 'Filling Machine', description: '2 machines, 500 ml' }, DA);
  const regRow = reg.body && reg.body.id && db.prepare('SELECT dealer_id, source, owner_id FROM leads WHERE id = ?').get(reg.body.id);
  check("API: a forged dealership / owner is refused; a registered enquiry always belongs to the dealer's own dealership and goes to its sales manager", forged.status === 403 && reg.status === 201 && regRow && regRow.dealer_id === 'DLR-P-A' && regRow.source === 'Dealer / Distributor' && regRow.owner_id === SE, JSON.stringify({ f: forged.status, s: reg.status, regRow }));
  const dup = await json('POST', '/api/dealer-portal/enquiries', { name: 'Someone', company: 'Copy', phone: '9845500602', state: 'Karnataka', city: 'Mysuru', product_category: 'Filling Machine', description: 'Needs one filling machine' }, DA);
  check("API: registering another dealer's customer warns of a possible duplicate without revealing that customer", dup.status === 409 && dup.body.code === 'POSSIBLE_DUPLICATE' && !/ENQ-D2|Beta Customer|Suma|DLR-P-B/.test(JSON.stringify(dup.body)), JSON.stringify(dup.body));
  const old = await json('POST', '/api/leads', { name: 'x', phone: '9845500111' }, DA); const oldGet = await json('GET', '/api/leads', null, DA);
  check('API: the internal enquiry API is closed to dealer logins (403 DEALER_SCOPE)', old.status === 403 && oldGet.status === 403 && oldGet.body.code === 'DEALER_SCOPE', `${old.status} ${oldGet.status}`);
  const rq = await json('POST', '/api/dealer-portal/requests', { type: 'quotation', lead_id: 'ENQ-D1', product: 'PPM-300 with nitrogen flushing', details: 'Customer wants a revised quote with nitrogen flushing' }, DA);
  const rqOther = await json('POST', '/api/dealer-portal/requests', { type: 'quotation', lead_id: 'ENQ-D2', details: 'Trying another dealer customer' }, DA);
  const note = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Quotation request from dealer Alpha%'").get(SE).n;
  check("API: a quotation request reaches the dealership's sales manager; a request for another dealer's customer is refused", rq.status === 200 && note === 1 && rqOther.status === 404, `${rq.status} ${note} ${rqOther.status}`);
  const sv = await json('POST', '/api/dealer-portal/requests', { type: 'warranty', lead_id: 'ENQ-D1', machine_serial: 'TP-PK-900', details: 'Heater not reaching temperature' }, DA);
  const tk = sv.body && sv.body.ticket ? db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(sv.body.ticket) : null;
  check('API: a warranty request becomes a service ticket for the Service Desk, tied to the customer', sv.status === 200 && tk && tk.lead_id === 'ENQ-D1' && tk.source === 'Dealer / Distributor' && /Warranty claim via dealer Alpha/.test(tk.complaint), JSON.stringify(sv.body));
  const p2 = (await json('GET', '/api/dealer-portal', null, DA)).body;
  check('API: the dealer tracks their requests and the new registration', p2.requests.length === 2 && p2.requests.some((r) => r.ticket === sv.body.ticket && /Service Desk|Engineer assigned/.test(r.status)) && p2.leads.length === 2 && p2.kpis.registered === 2, JSON.stringify(p2.requests.map((r) => r.status)));
  const pb = (await json('GET', '/api/dealer-portal', null, DB)).body;
  check("API: the other dealer sees none of Alpha's records", pb.leads.every((l) => l.id === 'ENQ-D2') && pb.quotations.every((q) => q.id === 'QT-D3') && pb.requests.length === 0 && pb.orders.length === 0);
  db.prepare("UPDATE dealers SET status = 'suspended' WHERE id = 'DLR-P-B'").run();
  const susp = await json('GET', '/api/dealer-portal', null, DB);
  check('API: a suspended dealership loses the portal immediately', susp.status === 403, String(susp.status));

  // ---------------- screen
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
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(DA);
  await waitFor(() => evaluate(`document.getElementById('view-dealerportal')?.classList.contains('active') && document.getElementById('dlrRoot')?.dataset.section === 'dashboard' && document.querySelectorAll('#dlrPane .dlr-kpis > .prod-kpi').length === 5`), 'dealer dashboard on landing', 25000).catch(async (e) => { console.log('DIAG land', JSON.stringify(problems), JSON.stringify(await evaluate(`({ active: [...document.querySelectorAll('.view.active')].map((v) => v.id), root: !!document.getElementById('dlrRoot'), pane: (document.getElementById('dlrPane')?.innerHTML || 'none').slice(0, 300), body: document.body.className, rail: !!document.getElementById('dlrRail') })`))); throw e; });
  const coverGone = await waitFor(() => evaluate(`!document.getElementById('tpBoot')?.classList.contains('on')`), 'boot cover lifted', 3000).then(() => true).catch(() => false);
  check('screen: the loading cover lifts at once for a dealer (no 6-second wait)', coverGone);
  const hdr = await evaluate(`(() => { const vis = (id) => { const e = document.getElementById(id); return !!e && e.offsetParent !== null && getComputedStyle(e).display !== 'none'; }; return { banner: vis('masterAccountBanner'), brk: vis('sldsActiveBreakPill'), dial: vis('headerDialerBtn'), presence: vis('sldsPresencePillWrap') }; })()`);
  check('screen: no employee controls for a dealer (master-account banner, break badge, softphone, presence)', !hdr.banner && !hdr.brk && !hdr.dial && !hdr.presence, JSON.stringify(hdr));
  const bellN = await waitFor(() => evaluate(`(() => { const b = document.getElementById('sldsHeaderNotifBadge'); return b && b.textContent !== '11' ? b.textContent : null; })()`), 'bell count', 8000).catch(() => null);
  const unreadNow = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND status != 'read'").get(DA).n;
  check('screen: the bell shows the dealer own unread notifications', bellN === String(unreadNow), `${bellN} vs ${unreadNow}`);
  await evaluate(`document.getElementById('sldsNotifBtn').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('dlrRoot')?.dataset.section === 'notifications'`), 'bell opens notifications', 8000);
  check('screen: the bell opens the Notifications section', true);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>dashboard"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('dlrRoot')?.dataset.section === 'dashboard' && document.querySelectorAll('#dlrPane .dlr-kpis > .prod-kpi').length === 5`), 'dashboard back', 10000);
  await new Promise((rr) => setTimeout(rr, 1500));
  const info = await evaluate(`(() => ({ still: document.getElementById('view-dealerportal').classList.contains('active'), cards: document.querySelectorAll('#dlrPane .dlr-kpis > .prod-kpi').length, tabs: document.querySelectorAll('#shdNav [data-shd-view^="dealerportal>"]').length,
    rail: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView), title: document.getElementById('dlrTitle').textContent, section: document.getElementById('dlrRoot').dataset.section, chart: !!document.querySelector('#dlrPane .dlr-donut svg'),
    rep: /Rajesh Kumar/.test(document.getElementById('dlrPane').textContent), page: document.documentElement.scrollWidth <= window.innerWidth + 1 }))()`);
  check('screen: a dealer lands on the Dashboard (stays there): 5 summary cards, status chart, representative shown, 13-item sidebar menu (no Alerts)', info.still && info.cards === 5 && info.chart && info.tabs === 13 && info.rep && info.title === 'Welcome, Alpha Packaging Traders' && info.section === 'dashboard' && info.rail.length === 13 && !info.rail.includes('alerts') && info.page, JSON.stringify(info));
  await shot('dealer-portal-dashboard-1366.png');
  await evaluate(`(() => { const p = document.getElementById('dlrPeriod'); p.value = 'all'; p.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`document.getElementById('dlrPeriod')?.value === 'all' && Number(document.querySelector('#dlrPane [data-card="quotations"] .dlr-kpi-v').textContent) === 1`), 'period all', 10000);
  await evaluate(`document.querySelector('#dlrPane [data-card="quotations"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('dlrRoot')?.dataset.section === 'quotations' && /QT-D1/.test(document.getElementById('dlrPane').textContent)`), 'card opens quotations', 10000);
  check('screen: a dashboard card opens its list; Quotations shows only the released quotation with its price', await evaluate(`/5,90,000/.test(document.getElementById('dlrPane').textContent) && !/QT-D2|QT-D3/.test(document.getElementById('dlrPane').textContent)`));
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>enquiries"]').click(); true`);
  await waitFor(() => evaluate(`/Nandi Snacks/.test(document.getElementById('dlrPane').textContent)`), 'enquiries tab', 10000);
  check('screen: My enquiries lists the registrations with their status; a script payload in a name does not run', await evaluate(`/Quotation shared/.test(document.getElementById('dlrPane').textContent) && window.__dlrXss === undefined && !document.querySelector('#dlrRoot img[src="x"]')`));
  await evaluate(`(() => { const s = document.getElementById('dlrSearch'); s.value = 'Nandi'; s.dispatchEvent(new Event('input')); return true; })()`);
  await waitFor(() => evaluate(`!/Kaveri/.test(document.getElementById('dlrPane').textContent) && /Nandi Snacks/.test(document.getElementById('dlrPane').textContent)`), 'search filters', 10000);
  check('screen: search filters the list', true);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>enquiries"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlrPane [data-open="enquiry"][data-id="ENQ-D1"]')`), 'enquiry row', 10000);
  await evaluate(`document.querySelector('#dlrPane [data-open="enquiry"][data-id="ENQ-D1"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#dlrPane form[data-msg="enquiry"]')`), 'enquiry page', 10000);
  await evaluate(`(() => { const f = document.querySelector('#dlrPane form[data-msg="enquiry"]'); f.querySelector('.dlr-kind').value = 'update_request'; f.querySelector('.dlr-body').value = 'Customer asks when the demo is'; f.querySelector('[type=submit]').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM dealer_messages WHERE dealer_id = 'DLR-P-A' AND entity_id = 'ENQ-D1' AND kind = 'update_request'").get().n === 1, 'message saved', 10000);
  await waitFor(() => evaluate(`/Customer asks when the demo is/.test(document.getElementById('dlrPane').textContent)`), 'message shown', 10000);
  check('screen: the enquiry page shows the record and sends an update request to Technopac', notes(SE, 'Update requested from dealer%') === 1, String(notes(SE, 'Update requested from dealer%')));
  await shot('dealer-portal-enquiry-1366.png');
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>register"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrRegForm')`), 'register form', 10000);
  const fill = (o) => evaluate(`(() => { const o = ${JSON.stringify(o)}; for (const [k, v] of Object.entries(o)) document.getElementById('rg_' + k).value = v; document.querySelector('#dlrRegForm button[type="submit"]').click(); return true; })()`);
  await fill({ name: 'Harish', company: 'Udupi Dairy', phone: '9845500777', city: 'Udupi', state: 'Karnataka', product_category: 'Filling Machine', description: 'Milk pouch filling, 2000 pouches an hour' });
  await waitFor(() => db.prepare("SELECT dealer_id FROM leads WHERE company = 'Udupi Dairy'").get(), 'registered on screen', 10000).catch(async (e) => { console.log('DIAG form', await evaluate(`document.getElementById('dlrErr')?.textContent || ''`), JSON.stringify(problems)); throw e; });
  await waitFor(() => evaluate(`/Udupi Dairy/.test(document.getElementById('dlrPane').textContent) && !!document.querySelector('#dlrPane form[data-msg="enquiry"]')`), 'opens the new enquiry', 10000);
  check('screen: Register enquiry saves it for the dealership and opens the new record', db.prepare("SELECT dealer_id FROM leads WHERE company = 'Udupi Dairy'").get().dealer_id === 'DLR-P-A');
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>register"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrRegForm')`), 'register form 2', 10000);
  await fill({ name: 'Copy Person', company: 'Copy Co', phone: '9845500602', city: 'Mysuru', state: 'Karnataka', product_category: 'Filling Machine', description: 'Same phone as another dealer customer' });
  await waitFor(() => evaluate(`!!document.getElementById('rgConfirm')`), 'duplicate warning', 10000);
  const dupText = await evaluate(`document.getElementById('dlrPane').textContent`);
  problems = problems.filter((x) => !/^409 \/api\/dealer-portal\/enquiries$/.test(x));
  check('screen: a possible duplicate shows a warning (no other customer shown) with "Send it for a Technopac check"', /may already be registered/.test(dupText) && !/Beta Customer|Suma|ENQ-D2/.test(dupText));
  await evaluate(`document.getElementById('rgConfirm').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM dealer_enquiry_claims WHERE dealer_id = 'DLR-P-A'").get().n === 1, 'claim saved', 10000);
  await waitFor(() => evaluate(`/DCL-/.test(document.getElementById('dlrPane').textContent) && /Duplicate check/.test(document.getElementById('dlrPane').textContent)`), 'duplicate check page', 10000);
  check('screen: sending it creates a duplicate check (its page opens), not a new enquiry', !db.prepare("SELECT 1 FROM leads WHERE company = 'Copy Co'").get());
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>spares"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrNewSpare')`), 'spares tab', 10000);
  await evaluate(`document.getElementById('dlrNewSpare').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrSpareForm') && document.querySelectorAll('#sp_lead option').length > 1`), 'spare form', 10000);
  await evaluate(`document.getElementById('sp_lead').value = 'ENQ-D1'; document.getElementById('sp_part').value = 'Sealing jaw set'; document.getElementById('sp_qty').value = '2'; document.querySelector('#dlrSpareForm button[type="submit"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM dealer_requests WHERE type = 'spare_parts' AND dealer_id = 'DLR-P-A' AND part_name = 'Sealing jaw set'").get().n === 1, 'spare request on screen', 10000);
  check('screen: a spare parts request is sent from the Spare parts section', true);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>service"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrNewSvc')`), 'service tab', 10000);
  await evaluate(`document.getElementById('dlrNewSvc').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('dlrSvcForm') && document.querySelectorAll('#sv_lead option').length > 1`), 'service form', 10000);
  await evaluate(`document.getElementById('sv_lead').value = 'ENQ-D1'; document.getElementById('sv_cat').value = 'breakdown'; document.getElementById('sv_desc').value = 'Machine stops after ten minutes'; document.querySelector('#dlrSvcForm button[type="submit"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM dealer_requests WHERE dealer_id = 'DLR-P-A' AND category = 'breakdown'").get().n === 1, 'service request on screen', 10000);
  await waitFor(() => evaluate(`/Machine stops after ten minutes/.test(document.getElementById('dlrPane').textContent)`), 'service page', 10000);
  check('screen: a service request is registered from the Service section and its page opens', true);
  for (const t of ['customers', 'quotations', 'orders', 'catalogue', 'documents', 'reports', 'notifications', 'profile']) {
    await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>${t}"]').click(); true`);
    await waitFor(() => evaluate(`document.getElementById('dlrRoot')?.dataset.section === '${t}' && !/Loading…/.test(document.getElementById('dlrPane').textContent)`), `${t} section`, 10000);
  }
  const prof = await evaluate(`/Company Name/.test(document.getElementById('dlrPane').textContent) && !!document.getElementById('dlrProfile') && document.querySelector('#shdNav .active')?.dataset.shdView === 'dealerportal>profile'`);
  check('screen: every sidebar section opens and is highlighted (customers, quotations, orders, catalogue, documents, reports, notifications, profile)', prof);
  for (const [t, sub] of [['dispatch', 'dispatch'], ['announcements', 'announcements']]) {
    await evaluate(`window.dealerPortalOpen('${t}'); true`);
    await waitFor(() => evaluate(`!!document.querySelector('#dlrPane .dlr-subtab.on[data-sub="${sub}"]') && !/Loading…/.test(document.getElementById('dlrPane').textContent)`), `${t} sub-section`, 10000);
  }
  check('screen: old links (dispatch, announcements) open their sub-tab in the new sections', true);
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await evaluate(`document.querySelector('#shdNav [data-shd-view="dealerportal>dashboard"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('dlrRoot')?.dataset.section === 'dashboard' && document.querySelectorAll('#dlrPane .dlr-kpis > .prod-kpi').length === 5`), 'dashboard again', 10000);

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 900));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('dlrRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the portal fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('dealer-portal-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SE);
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: other roles see no Dealer Portal', await evaluate(`!document.getElementById('dlrRail') && !document.body.classList.contains('dlr-nav')`));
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
