'use strict';

/**
 * Collections in a real browser (headless Chrome over CDP):
 * Sales Engineer opens Orders > Payments, sets a 40 / 50 / 10 % instalment plan, records the advance
 * with a proof photo (goes to Accounts), sees the Home "Collections Due" tile and the payment
 * follow-up in My Day. Accounts verifies it from the Accounts queue; the engineer then sees the
 * balance go down. No failed requests or console errors for either role.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'collections-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' });
  await waitFor(() => evaluate(`location.href === 'about:blank'`), 'blank');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'writes unblocked', 20000);
  await new Promise((r) => setTimeout(r, 1500));
}
const type = (id, v) => evaluate(`(() => { const el = document.getElementById('${id}'); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function run() {
  const se = users.rajesh; const acc = users.accounts;
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-COLB-1','Collections Browser','ColB Foods','9876599801','colb@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('COLB-MACHINE', 'ColB Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  for (const u of [se, acc]) await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(u)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-COLB-1', item: 'ColB Machine', amount: 500000 }, se);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const oid = (await json('POST', `/api/quotations/${q.body.id}/win`, {}, se)).body.order_id;
  const proofFile = path.join(process.env.TEST_TEMP_ROOT, 'neft-receipt.png'); fs.writeFileSync(proofFile, PNG);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('DOM.enable');

  // ---- Sales Engineer: Orders > Payments > plan
  await openAs(se);
  await evaluate(`document.getElementById('seNavOrders').click()`);
  await waitFor(() => evaluate(`[...document.querySelectorAll('#view-orders button')].some((b) => b.getAttribute('onclick') === "openOrderPayments('${oid}')")`), 'Payments button');
  await evaluate(`[...document.querySelectorAll('#view-orders button')].find((b) => b.getAttribute('onclick') === "openOrderPayments('${oid}')").click()`);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-tiles')`), 'payments window');
  const tiles = await evaluate(`document.querySelector('#colOverlay .col-tiles').innerText.replace(/\\s+/g, ' ')`);
  check('Payments window shows order total 5,90,000 incl. GST, nothing received, balance 5,90,000', /5,90,000/.test(tiles) && /Received \(verified\) ₹0/.test(tiles), tiles);
  await evaluate(`colEditPlan()`);
  await evaluate(`(() => { _colPlanRows = [
      { label: 'Advance', mode: 'pct', value: 40, due_type: 'date', due_date: todayISO(2), milestone: 'dispatch' },
      { label: 'Before dispatch', mode: 'pct', value: 50, due_type: 'milestone', due_date: todayISO(), milestone: 'dispatch' },
      { label: 'On installation', mode: 'pct', value: 10, due_type: 'milestone', due_date: todayISO(), milestone: 'installation' } ];
    colRenderPlanEditor(); return true; })()`);
  const totals = await evaluate(`document.getElementById('colPlanTotals').textContent`);
  check('plan editor shows the running total against the payable (✓ when it adds up)', /5,90,000 of ₹5,90,000 ✓/.test(totals), totals);
  await evaluate(`colSavePlan()`);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-table') && document.querySelector('#colOverlay .col-table').innerText.includes('Before dispatch')`), 'plan table');
  const planText = await evaluate(`document.querySelector('#colOverlay .col-table').innerText.replace(/\\s+/g, ' ')`);
  check('saved plan lists 2,36,000 / 2,95,000 / 59,000 with milestone wording', /2,36,000/.test(planText) && /2,95,000/.test(planText) && /59,000/.test(planText) && /On dispatch/i.test(planText), planText.slice(0, 300));

  // ---- Record the advance with proof
  await type('colPayAmount', 236000);
  await evaluate(`document.getElementById('colPayMethod').value = 'NEFT'`);
  await type('colPayRef', 'UTR-BROWSER-001');
  const { root } = await cdp('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#colPayProof' });
  await cdp('DOM.setFileInputFiles', { files: [proofFile], nodeId });
  await evaluate(`document.querySelector('#colPayForm button[type=submit]').click()`);
  await waitFor(() => evaluate(`!document.getElementById('colPayError')?.hidden`), 'missing bank setup explanation');
  const bankError = await evaluate(`document.getElementById('colPayError').textContent`);
  check('Send to Accounts explains the missing company bank setup and does not create an orphan payment', /no active company bank account/i.test(bankError) && /Finance.*Bank Accounts/i.test(bankError) && db.prepare('SELECT COUNT(*) n FROM payment_reports WHERE order_id = ?').get(oid).n === 0, bankError);
  problems = problems.filter((p) => !p.startsWith(`409 /api/collections/orders/${oid}/payments`)); // expected validation response tested above
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Collections browser test', 'Test Bank', '887766554433', 'TEST0001234', 'active', ?, ?)`).run(acc, Date.now());
  await evaluate(`document.querySelector('#colPayForm button[type=submit]').click()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(oid).n === 1, 'report saved');
  // The tile label already says 'Awaiting Accounts check' (with 0), so wait for the refreshed amount.
  await waitFor(() => evaluate(`(document.querySelector('#colOverlay .col-tiles')?.innerText || '').replace(/\\s+/g, ' ').includes('Awaiting Accounts check ₹2,36,000')`), 'refreshed payments window');
  const afterReport = await evaluate(`document.querySelector('#colOverlay .col-tiles').innerText.replace(/\\s+/g, ' ')`);
  const rep = db.prepare('SELECT * FROM payment_reports WHERE order_id = ?').get(oid);
  check('payment sent to Accounts with proof: awaiting 2,36,000, still to pay 5,90,000', /Awaiting Accounts check ₹2,36,000/.test(afterReport) && /Still to pay ₹5,90,000/.test(afterReport) && rep.proof_path && rep.reference_number === 'UTR-BROWSER-001', afterReport);
  await evaluate(`document.getElementById('colOverlay').remove()`);

  // ---- Home tile + My Day row
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await evaluate(`document.getElementById('seNavOverview').click()`);
  await new Promise((r) => setTimeout(r, 800));
  const tile = JSON.parse(await evaluate(`JSON.stringify({ v: document.getElementById('seKpiValCollections')?.textContent, s: document.getElementById('seKpiSubCollections')?.textContent })`));
  check('Home "Collections Due" tile shows the advance due soon (₹2.4 L)', /2\.4 L/.test(tile.v) && /due soon/.test(tile.s), JSON.stringify(tile));
  await evaluate(`document.getElementById('seNavTasks').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-tasks'`), 'My Day');
  const payRow = await waitFor(() => evaluate(`[...document.querySelectorAll('#tasksBody tr')].map((tr) => tr.innerText.replace(/\\s+/g, ' ')).find((t) => t.includes('Payment')) || ''`), 'payment row', 8000).catch(() => '');
  check('My Day lists the payment follow-up with amount, order and a Payment button', /Advance · ₹2,36,000/.test(payRow) && new RegExp(oid).test(payRow) && /Payment/.test(payRow), payRow);
  const seProblems = [...problems];

  // ---- Accounts verifies from the queue
  await openAs(acc);
  await evaluate(`(() => { const b = document.querySelector('#navList [data-view="accounts"]'); if (b) b.click(); return !!b; })()`);
  await waitFor(() => evaluate(`(document.getElementById('acctVerifyList')?.innerText || '').includes('UTR-BROWSER-001')`), 'verification queue', 15000);
  check('Accounts sees the payment to verify with reference and proof link', await evaluate(`(document.getElementById('acctVerifyList').innerText.includes('2,36,000')) && !!document.querySelector('#acctVerifyList a[href*="/proof"]')`), '');
  await evaluate(`window.prompt = () => 'Matched in bank statement'; true`);
  await evaluate(`[...document.querySelectorAll('#acctVerifyList button')].find((b) => b.textContent.trim() === 'Verify').click()`);
  await waitFor(() => db.prepare("SELECT status FROM payment_reports WHERE order_id = ?").get(oid).status === 'verified', 'verified', 10000);
  await waitFor(() => evaluate(`(document.getElementById('acctVerifyList')?.innerText || '').includes('Nothing to verify')`), 'queue empty', 8000).catch(() => {});
  check('after Verify the payment is in the ledger and the queue is empty', db.prepare('SELECT COUNT(*) n FROM order_payments WHERE order_id = ?').get(oid).n === 1 && await evaluate(`document.getElementById('acctVerifyList').innerText.includes('Nothing to verify')`), '');
  const accProblems = [...problems];

  // ---- Engineer sees the new balance
  await openAs(se);
  await evaluate(`openOrderPayments('${oid}')`);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-tiles')`), 'payments window again');
  const finalTiles = await evaluate(`document.querySelector('#colOverlay .col-tiles').innerText.replace(/\\s+/g, ' ')`);
  check('engineer now sees received 2,36,000 and balance 3,54,000', /Received \(verified\) ₹2,36,000/.test(finalTiles) && /Still to pay ₹3,54,000/.test(finalTiles), finalTiles);

  console.log(`[browser] SE problems: ${JSON.stringify(seProblems)} | Accounts problems: ${JSON.stringify(accProblems)} | SE again: ${JSON.stringify(problems)}`);
  check('no failed requests or console errors for the engineer or Accounts', seProblems.length === 0 && accProblems.length === 0 && problems.length === 0, '');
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
