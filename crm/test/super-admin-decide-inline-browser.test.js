'use strict';

/**
 * Deciding from the Control Tower (owner, 2 Nov 2026), headless Chrome on an isolated database, as the Super Admin:
 *   the Control Tower shows Today's command centre with the business graphs and the Sales Engineer table;
 *   an expense claim is approved from its row (Approve -> confirm); the database shows it approved and the list updates;
 *   rejecting a payment report without a reason is refused on screen, with a reason it is rejected;
 *   a price request is decided in its price panel (note required); a technical sign-off has no one-click decision (Open only);
 *   the older sections sit in the "More detail" fold; nothing errors; the layout fits a phone.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-decide-inline-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map(); const problems = []; const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 120)); }
  throw new Error(`Timed out waiting for ${label}`);
}
// The row of the decision list whose reference is `ref`, and its button with `label`.
const rowBtn = (ref, label) => `(() => { const tr = [...document.querySelectorAll('#saToday .sat-table tbody tr')].find((r) => r.querySelector('b') && r.querySelector('b').textContent.trim() === ${JSON.stringify(ref)});
  if (!tr) return false; const b = [...tr.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`;

async function run() {
  const SA = users.admin; const SE = users.rajesh; const now = Date.now();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/collections').ensureSchema();
  const today = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, first_contacted_at) VALUES
    ('ENQ-DI-1', 'Inline Buyer', 'Inline Foods', '9876522222', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch machine', 'quoted', ?, ?, ?)`).run(SE, now - 3 * 86400e3, now - 2 * 86400e3);
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, total_amount, valid_till) VALUES ('QT-DI-1', 'ENQ-DI-1', 'Pouch machine', '500000', 'draft', ?, ?, 'pending', 500000, '2099-12-31')`).run(now - 86400e3, SE);
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, stage, order_date, confirmation_status, total_amount) VALUES ('ORD-DI-1', 'ENQ-DI-1', 'Pouch machine', '590000', 'Order Received', ?, 'confirmed', 590000)`).run(now - 86400e3);
  db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, status, reported_by, reported_at) VALUES ('ORD-DI-1', 100000, ?, 'NEFT', 'UTR-DI-1', 'pending', ?, ?)`).run(now, SE, now - 86400e3);
  db.prepare(`INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-DI-1', ?, ?, 'Fuel', 650, 'pending', ?)`).run(SE, today, now - 2 * 86400e3);

  server = await tb.startTestServer();
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-decide')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); return; }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`);
    else if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 500 && msg.params.response.url.startsWith(server.baseUrl)) problems.push(`${msg.params.response.status} ${msg.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(SA), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 40000);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin now lands on the Control Centre; the command centre
  // (SA Today) is the "Business dashboard" work screen in its sidebar.
  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#shdNav [data-sac-work="admintower"]'); if (!b) return false; b.click(); return true; })()`), 'Business dashboard menu item', 20000);
  await waitFor(() => evaluate(`!!document.querySelector('#saToday .sat-queue') && !!document.querySelector('#saToday .sat-team')`), 'command centre', 30000);
  await waitFor(() => evaluate(`!!document.querySelector('#saToday #satChTrend') || !!document.querySelector('#saToday .sat-chart-empty')`), 'graphs', 30000);

  const layout = JSON.parse(await evaluate(`JSON.stringify({
    graphs: document.querySelectorAll('#saToday .sat-chart-card').length, canvases: document.querySelectorAll('#saToday .sat-chart-card canvas').length,
    team: [...document.querySelectorAll('#saToday .sat-team tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' ')).find((t) => /Rajesh/.test(t)) || '',
    fold: !!document.getElementById('satMore') && !!document.querySelector('#satMore #towerBranchScorecard') && !document.getElementById('satMore').open,
    ceVisible: !!document.getElementById('ceTowerCard') && !document.getElementById('ceTowerCard').closest('#satMore') })`));
  check('screen: Today\'s command centre has 4 business graphs (charts drawn), the Sales Engineer table with Rajesh, and the older sections folded (commercial exceptions stay in view)',
    layout.graphs === 4 && layout.canvases >= 2 && /Rajesh/.test(layout.team) && layout.fold && layout.ceVisible, JSON.stringify(layout));

  // ---------------- expense: approve from the row
  await waitFor(() => evaluate(rowBtn('EXP-DI-1', 'Approve')), 'Approve on the expense row');
  await waitFor(() => evaluate(`!!document.getElementById('satConfirm')`), 'confirm line');
  const confirmText = await evaluate(`document.querySelector('.sat-decide b').textContent`);
  await evaluate(`document.getElementById('satConfirm').click(); true`);
  await waitFor(() => db.prepare("SELECT status FROM field_expenses WHERE id = 'EXP-DI-1'").get().status === 'approved', 'expense approved in the database', 15000);
  const exp = db.prepare("SELECT status, approved_by FROM field_expenses WHERE id = 'EXP-DI-1'").get();
  await waitFor(() => evaluate(`![...document.querySelectorAll('#saToday .sat-table tbody b')].some((b) => b.textContent.trim() === 'EXP-DI-1')`), 'row gone', 15000);
  check('decide: Approve on an expense row asks to confirm, approves it through the expenses rules (approved by the Super Admin) and the row leaves the list',
    /Approve expense claim EXP-DI-1/.test(confirmText) && exp.status === 'approved' && Number(exp.approved_by) === Number(SA), JSON.stringify({ confirmText, exp }));

  // ---------------- payment: reject needs a reason
  await waitFor(() => evaluate(rowBtn('ORD-DI-1', 'Reject')), 'Reject on the payment row');
  await waitFor(() => evaluate(`!!document.getElementById('satConfirm')`), 'confirm line');
  await evaluate(`document.getElementById('satConfirm').click(); true`);
  await waitFor(() => evaluate(`/reason/i.test(document.querySelector('.sat-decide-msg')?.textContent || '')`), 'reason required', 8000);
  const stillPending = db.prepare("SELECT status FROM payment_reports WHERE order_id = 'ORD-DI-1'").get().status === 'pending';
  await evaluate(`(() => { const t = document.getElementById('satReason'); t.value = 'UTR not found in the bank statement'; t.dispatchEvent(new Event('input')); document.getElementById('satConfirm').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT status FROM payment_reports WHERE order_id = 'ORD-DI-1'").get().status === 'rejected', 'payment rejected', 15000);
  const rep = db.prepare("SELECT status, review_note FROM payment_reports WHERE order_id = 'ORD-DI-1'").get();
  check('decide: rejecting a payment without a reason is stopped on screen; with the reason it is rejected and the reason is saved for the Sales Engineer',
    stillPending && rep.status === 'rejected' && /bank statement/.test(rep.review_note || ''), JSON.stringify(rep));

  // ---------------- price approval from the row
  // Wait until the list has refreshed after the payment decision (the row is gone), so the click lands on the new list.
  // (ORD-DI-1 stays listed for its technical sign-off; only its payment row goes.)
  await waitFor(() => evaluate(`![...document.querySelectorAll('#saToday .sat-table tbody tr')].some((r) => /Payment to verify/.test(r.textContent) && /ORD-DI-1/.test(r.textContent))`), 'list refreshed after the payment decision', 20000);
  // 28 Nov 2026: a price request opens the price panel (machines, list / customer / approve-at prices) instead of a
  // one-click Approve; every decision needs a note for the salesman.
  await waitFor(() => evaluate(rowBtn('QT-DI-1', 'Decide price')), 'Decide price on the quotation row');
  await waitFor(() => evaluate(`document.querySelectorAll('#saToday .sat-price-t tbody tr').length >= 1 && !!document.querySelector('#saToday [data-pact="approve"]')`), 'price panel with the machines', 15000);
  await evaluate(`document.querySelector('#saToday [data-pact="approve"]').click(); true`);
  await waitFor(() => evaluate(`/note/i.test(document.querySelector('.sat-price .sat-decide-msg')?.textContent || '')`), 'note required', 8000);
  const notYet = db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-DI-1'").get().approval_status === 'pending';
  await evaluate(`(() => { const t = document.getElementById('satPriceNote'); t.value = 'Approved for the repeat customer'; t.dispatchEvent(new Event('input')); document.querySelector('#saToday [data-pact="approve"]').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-DI-1'").get().approval_status === 'approved', 'quotation approved', 30000)
    .catch(async (e) => { throw new Error(`${e.message}; screen said: ${await evaluate(`document.querySelector('.sat-decide-msg')?.textContent || '(no message)'`)}`); });
  check('decide: a price request opens the price panel; approving without a note is stopped; with the note it is approved', notYet && db.prepare("SELECT approval_status, approved_by FROM quotations WHERE id = 'QT-DI-1'").get().approved_by === SA);

  // ---------------- technical sign-off: Open only
  const gate = await evaluate(`(() => { const tr = [...document.querySelectorAll('#saToday .sat-table tbody tr')].find((r) => /Technical sign-off/.test(r.textContent)); return tr ? [...tr.querySelectorAll('button')].map((b) => b.textContent.trim()) : null; })()`);
  check('decide: an order awaiting technical sign-off (7 stages) has only "Open", no one-click approval', Array.isArray(gate) && gate.length === 1 && gate[0] === 'Open', JSON.stringify(gate));

  // ---------------- phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((r) => setTimeout(r, 900));
  const fits = await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
  check('phone (390 px): the Control Tower fits without sideways scrolling', fits);
  check('no uncaught errors or server errors', problems.length === 0, JSON.stringify(problems.slice(0, 4)));
}

(async () => {
  try { await run(); } catch (e) { check('harness execution', false, e.stack || e.message); }
  finally {
    try { ws && ws.close(); } catch (_) {} try { chrome && chrome.kill(); } catch (_) {}
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
