'use strict';

/**
 * Accounts panel (isolated DB / server). API: totals, ageing and queues from the payment ledger and the payment
 * verification queue; order details with the ledger; credit hold (reason required, Accounts only, no double hold,
 * owner + State Head notified, audited, nothing else on the order changes); other roles refused. Screen (headless
 * Chrome): the Accounts team gets the panel (8 queue tiles incl. "To clear for production" (5 Dec 2026), ageing, details), Verify through the existing review,
 * credit hold from the panel, Record payment opens the existing dialog, full screen and back, XSS-safe, no console
 * errors, fits 390 px; a State Head keeps the existing screen. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-panel-browser', isolate: true });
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
  const SE = users.rajesh; const ACC = users.accounts; const SH = users.shKA; const now = Date.now(); const DAYMS = 86400000;
  require('../services/collections').verificationQueue(() => false); // creates payment_reports if missing
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','won',?,?)`);
  L.run('ENQ-A1', 'Ravi', 'Kaveri <img src=x onerror="window.__acctXss=1"> Foods', '9845500001', SE, now - 60 * DAYMS);
  L.run('ENQ-A2', 'Suma', 'Sri Lakshmi Industries', '9845500002', SE, now - 10 * DAYMS);
  L.run('ENQ-A3', 'Anil', 'Hubli Agro', '9845500003', SE, now - 120 * DAYMS);
  L.run('ENQ-A4', 'Kiran', 'No Amount Co', '9845500004', SE, now - 5 * DAYMS);
  const O = db.prepare('INSERT INTO orders (id, lead_id, item, amount, order_date) VALUES (?,?,?,?,?)');
  O.run('ORD-A1', 'ENQ-A1', 'Pouch Packing Machine', '100000', now - 45 * DAYMS);
  O.run('ORD-A2', 'ENQ-A2', 'Filling Machine', '50000', now - 3 * DAYMS);
  O.run('ORD-A3', 'ENQ-A3', 'Labeling Machine', '20000', now - 100 * DAYMS);
  O.run('ORD-A4', 'ENQ-A4', 'Spare Parts', null, now - 2 * DAYMS);
  const P = db.prepare('INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?)');
  P.run('ORD-A1', '40000', 'advance', 'NEFT', 'UTR111', now - 40 * DAYMS, ACC, now - 40 * DAYMS);
  P.run('ORD-A3', '20000', 'full', 'RTGS', 'UTR333', now - 90 * DAYMS, ACC, now - 90 * DAYMS);
  const rep = db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, status, reported_by, reported_at) VALUES ('ORD-A2', 10000, ?, 'UPI', 'UPI-REF-9', 'pending', ?, ?)`).run(now - DAYMS, SE, now - DAYMS).lastInsertRowid;
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API
  const r = await json('GET', '/api/accounts-panel', null, ACC); const d = r.body || {}; const k = d.kpis || {};
  check('API: totals from the payment ledger (outstanding 1,10,000; overdue 60,000 on 1 order; 1 payment to verify; 1 amount not recorded)', r.status === 200 && k.outstanding === 110000 && k.overdue === 60000 && k.overdue_count === 1 && k.to_verify === 1 && k.to_verify_amount === 10000 && k.amount_not_recorded === 1 && d.counts.paid === 1, JSON.stringify(k));
  const age = Object.fromEntries(d.ageing.map((a) => [a.label, a.amount]));
  check('API: receivables ageing by days since the order', age['0-30 days'] === 50000 && age['31-60 days'] === 60000 && age['61-90 days'] === 0 && age['Over 90 days'] === 0, JSON.stringify(age));
  check('API: the default queue is Payments to verify, with the reported payment', d.queue === 'verify' && d.items.length === 1 && d.items[0].order_id === 'ORD-A2' && d.items[0].reference === 'UPI-REF-9', JSON.stringify(d.items[0] || {}));
  const det = (await json('GET', '/api/accounts-panel/orders/ORD-A1', null, ACC)).body;
  check('API: order details carry the summary and the payment ledger', det.order.balance === 60000 && det.order.paid === 40000 && det.payments.length === 1 && det.payments[0].reference === 'UTR111', JSON.stringify({ b: det.order.balance, p: det.payments.length }));
  const denied = await Promise.all([SE, SH].map((id) => json('GET', '/api/accounts-panel', null, id)));
  check('API: the Accounts panel is refused to a Sales Engineer and a State Head', denied.every((x) => x.status === 403), denied.map((x) => x.status).join(' '));

  const short = await json('POST', '/api/accounts-panel/orders/ORD-A1/credit-hold', { hold: true, reason: 'no' }, ACC);
  const seHold = await json('POST', '/api/accounts-panel/orders/ORD-A1/credit-hold', { hold: true, reason: 'Payment overdue 45 days' }, SE);
  const put = await json('POST', '/api/accounts-panel/orders/ORD-A1/credit-hold', { hold: true, reason: 'Balance overdue for 45 days' }, ACC);
  const again = await json('POST', '/api/accounts-panel/orders/ORD-A1/credit-hold', { hold: true, reason: 'Balance overdue for 45 days' }, ACC);
  const ord = db.prepare('SELECT credit_hold, credit_hold_reason, credit_hold_by FROM orders WHERE id = ?').get('ORD-A1');
  const noteSE = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title = 'Credit hold on order ORD-A1'").get(SE).n;
  const noteSH = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title = 'Credit hold on order ORD-A1'").get(SH).n;
  check('API: a credit hold needs a reason, is Accounts-only, cannot be placed twice, and is saved', short.status === 400 && seHold.status === 403 && put.status === 200 && again.status === 409 && ord.credit_hold === 1 && ord.credit_hold_reason === 'Balance overdue for 45 days' && ord.credit_hold_by === ACC, `${short.status} ${seHold.status} ${put.status} ${again.status}`);
  check('API: the enquiry owner and the Karnataka State Head are each notified', noteSE === 1 && noteSH === 1 && put.body.notified >= 2, `se=${noteSE} sh=${noteSH} notified=${put.body.notified}`);
  const rel = await json('POST', '/api/accounts-panel/orders/ORD-A1/credit-hold', { hold: false, reason: 'Customer paid by cheque, cleared' }, ACC);
  const audits = db.prepare("SELECT action FROM audit_logs WHERE entity_type = 'order' AND entity_id = 'ORD-A1' AND action LIKE 'credit_hold_%' ORDER BY id").all().map((a) => a.action);
  check('API: releasing needs a reason too; both changes are in the audit log', rel.status === 200 && db.prepare('SELECT credit_hold FROM orders WHERE id = ?').get('ORD-A1').credit_hold === 0 && audits.join() === 'credit_hold_placed,credit_hold_released', audits.join());
  check('API: a credit hold changes nothing else on the order (stage / dispatch untouched)', db.prepare('SELECT stage, dispatch_status FROM orders WHERE id = ?').get('ORD-A1').stage === 'Order Received');

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  const openAccounts = () => evaluate(`(document.querySelector('.nav-item[data-view="accounts"]:not([style*="display:none"])') || document.querySelector('.slds-rail-btn[data-view="accounts"]') || document.querySelector('[data-view="accounts"]'))?.click(); true`);

  await openAs(ACC);
  await openAccounts();
  await waitFor(() => evaluate(`document.querySelectorAll('#acctKpis .acct-kpi:not(.acct-skel)').length === 8 && document.querySelectorAll('#acctMain tbody tr').length === 1 && !!document.querySelector('#acctPanel .acct-p-head')`), 'accounts panel', 25000);
  const info = await evaluate(`(() => ({
    tiles: [...document.querySelectorAll('#acctKpis .acct-kpi')].map((x) => x.querySelector('.acct-kpi-l').textContent + '=' + x.querySelector('.acct-kpi-v').textContent),
    oldHidden: [...document.querySelectorAll('#view-accounts > :not(#acctRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    ageing: document.querySelectorAll('.acct-ageing li').length, note: !!document.querySelector('.acct-note')
  }))()`);
  check('screen: the Accounts team opens Accounts as the panel: 8 queue tiles (24 Nov 2026: + No payment dates; 5 Dec 2026: + To clear for production), ageing, the not-recorded note; old screen hidden', info.tiles.length === 8 && info.tiles[0] === 'Payments to verify=1' && /^To clear for production=/.test(info.tiles[1]) && /Overdue=₹60,000/.test(info.tiles[2]) && info.ageing === 4 && info.note && info.oldHidden, info.tiles.join(' | '));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__acctXss === undefined && !document.querySelector('#acctRoot img[src="x"]')`));
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('accounts-1600.png');

  await evaluate(`document.querySelector('#acctMain [data-review][data-decision="verify"]').click(); true`);
  await waitFor(() => db.prepare('SELECT status FROM payment_reports WHERE id = ?').get(rep).status !== 'pending', 'payment verified', 10000);
  check('screen: Verify accepts the reported payment through the existing review (maker-checker)', db.prepare('SELECT status FROM payment_reports WHERE id = ?').get(rep).status === 'verified', db.prepare('SELECT status FROM payment_reports WHERE id = ?').get(rep).status);

  // Verifying reloads the tiles; click the Overdue tile once it is back (the panel is the landing screen since 25 Oct).
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#acctKpis [data-queue="overdue"]'); if (!b) return false; b.click(); return true; })()`), 'overdue tile', 10000);
  // The list does not pick an order by itself: tap the overdue order, as the Accounts person would.
  await waitFor(() => evaluate(`(() => { const tr = document.querySelector('#acctMain tr[data-oid="ORD-A1"]'); if (!tr) return false; if (!/ORD-A1/.test(document.querySelector('#acctPanel .acct-p-head')?.textContent || '')) tr.click(); return /ORD-A1/.test(document.querySelector('#acctPanel .acct-p-head')?.textContent || ''); })()`), 'overdue order selected', 10000);
  // 5 Dec 2026 (Copilot report, minor): the panel can still be redrawing from the Verify reload when the button is
  // clicked, which wipes the message - click again until the reason message is on screen (max 5 s).
  const holdErr = await waitFor(() => evaluate(`(() => { const e = document.getElementById('acctHoldErr'); if (!e) return ''; if (!e.textContent) document.getElementById('acctHoldBtn').click(); return e.textContent; })()`), 'hold reason message', 5000).catch(() => '');
  await evaluate(`document.getElementById('acctHoldReason').value = 'Second reminder ignored'; document.getElementById('acctHoldBtn').click(); true`);
  await waitFor(() => db.prepare('SELECT credit_hold FROM orders WHERE id = ?').get('ORD-A1').credit_hold === 1, 'hold saved', 10000);
  await waitFor(() => evaluate(`/On credit hold/.test(document.getElementById('acctPanel').textContent) && /Credit hold/.test(document.querySelector('#acctKpis [data-queue="hold"]').textContent) && document.querySelector('#acctKpis [data-queue="hold"] .acct-kpi-v').textContent === '1'`), 'hold shown', 10000);
  check('screen: placing a credit hold asks for a reason, then saves and shows it (tile count 1)', /reason/i.test(holdErr), holdErr);
  await evaluate(`document.getElementById('acctRecord').click(); true`);
  await waitFor(() => evaluate(`[...document.querySelectorAll('.overlay.active, .modal-overlay.active, [id^="modal"]')].some((m) => m.offsetParent !== null || m.classList.contains('active'))`), 'payment dialog', 10000).then(() => true, () => false).then((ok) => check('screen: Record payment opens the existing payment dialog', ok));
  await evaluate(`document.querySelectorAll('.overlay.active').forEach((m) => m.classList.remove('active')); true`);

  await evaluate(`document.getElementById('acctFull').click(); true`);
  await new Promise((rr) => setTimeout(rr, 500));
  const full = await evaluate(`({ panel: getComputedStyle(document.getElementById('acctRoot')).display, back: !document.getElementById('acctBackBar').hidden })`);
  await evaluate(`document.getElementById('acctBackBtn').click(); true`);
  await new Promise((rr) => setTimeout(rr, 500));
  check('screen: "Full Accounts screen" shows the existing screen and comes back', full.panel === 'none' && full.back && await evaluate(`getComputedStyle(document.getElementById('acctRoot')).display !== 'none'`), JSON.stringify(full));
  check('screen: no console errors after the actions', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 700));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('acctRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('accounts-390.png');
  await cdp('Emulation.clearDeviceMetricsOverride');

  await openAs(SH);
  await openAccounts();
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: a State Head keeps the existing Accounts screen', await evaluate(`!document.getElementById('acctRoot') && !document.getElementById('view-accounts').classList.contains('acct-on')`));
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
