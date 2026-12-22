'use strict';

/**
 * In a real browser (headless Chrome over CDP):
 *  - Payments window: the payment form sits under the next instalment due; choosing an image shows
 *    a preview; after sending, that instalment row shows "Awaiting Accounts check" with the proof
 *    thumbnail; history shows which instalment it was for. No separate duplicate form.
 *  - Approval window (Branch Head): customer, enquiry no., requester, product, base price x qty and
 *    the previous approval entries are shown (SE-104), and the Branch Head was notified (SE-105).
 *  - My Day calling banner matches the server's telephony status (SE-117).
 * No failed requests or console errors.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'instalment-payment-browser', isolate: true });
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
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
  await new Promise((r) => setTimeout(r, 1200));
}
const type = (id, v) => evaluate(`(() => { const el = document.getElementById('${id}'); el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const se = users.rajesh; const bh = users.bhKA;
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-IPB-1','Instalment Browser','IPB Foods','9876599821','ipb@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-IPB-2','Approval Customer','Approval Agro Pvt Ltd','9876599822','apr@agro.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','assigned',?,?)`).run(se, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('IPB-PP-1','IPB Pouch Packer','Packaging Machinery',400000,250000,10,18,1,?)`).run(Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('IPB-MACHINE', 'IPB Machine', 500000, Date.now());
  // Since 5 Dec 2026 a bank / UPI payment needs a configured company bank account (BANK_ACCOUNT_NOT_CONFIGURED otherwise).
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Test account', 'Test Bank', '556677889900', 'TEST0004321', 'active', ?, ?)`).run(users.accounts, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: process.env.UPLOAD_DIR } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-IPB-1', item: 'IPB Machine', amount: 500000 }, se);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const oid = (await json('POST', `/api/quotations/${q.body.id}/win`, {}, se)).body.order_id;
  await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: today() },
    { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }] }, se);
  const disc = await json('POST', '/api/quotations', { lead_id: 'ENQ-IPB-2', item: 'IPB Pouch Packer', items: [{ item_name: 'IPB Pouch Packer', product_code: 'IPB-PP-1', quantity: 2 }], discount_pct: 2, discount_reason: 'Repeat customer' }, se);
  const proofFile = path.join(process.env.TEST_TEMP_ROOT, 'upi-receipt.png'); fs.writeFileSync(proofFile, PNG);
  const telephony = (await json('GET', '/api/telephony/status', null, se)).body;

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

  // ---- Sales Engineer: calling banner
  await openAs(se);
  await waitFor(() => evaluate(`(document.getElementById('ctiBannerTitle')?.textContent || '') !== 'Click-to-call'`), 'banner updated');
  const banner = await evaluate(`document.getElementById('ctiBannerTitle').textContent + ' | ' + document.getElementById('ctiBannerSub').textContent`);
  const expected = telephony.mode === 'simulation' ? /simulation/i : (telephony.configured ? /via/i : /uses your phone/i);
  check('My Day calling banner matches the server\'s telephony status (no fixed "Direct CTI ... Active" claim)', expected.test(banner) && !/Direct CTI Click-to-Dial Active/.test(banner), `mode=${telephony.mode} configured=${telephony.configured} :: ${banner}`);

  // ---- Payments window: form under the next instalment, image preview, row shows the payment
  await evaluate(`openOrderPayments('${oid}')`);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-pay-row #colPayForm')`), 'inline payment form');
  const layout = JSON.parse(await evaluate(`JSON.stringify({
    rowAbove: document.querySelector('#colOverlay .col-pay-row').previousElementSibling.innerText,
    title: document.querySelector('#colOverlay .col-pay-title')?.innerText || '',
    amount: document.getElementById('colPayAmount').value,
    forms: document.querySelectorAll('#colOverlay #colPayForm').length,
    separate: [...document.querySelectorAll('#colOverlay h3')].some((h) => /Record a payment received/.test(h.innerText)),
    accept: document.getElementById('colPayProof').getAttribute('accept') })`));
  check('the payment form sits directly under the next instalment due (Advance), amount pre-filled with what is open, and there is no second form',
    /Advance/.test(layout.rowAbove) && /Advance/.test(layout.title) && Number(layout.amount) === 236000 && layout.forms === 1 && !layout.separate && /image\//.test(layout.accept), JSON.stringify(layout));
  const { root } = await cdp('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#colPayProof' });
  await cdp('DOM.setFileInputFiles', { files: [proofFile], nodeId });
  await evaluate(`colPreviewProof(document.getElementById('colPayProof'))`);
  await waitFor(() => evaluate(`!!document.querySelector('#colPayProofPreview img')`), 'image preview');
  check('choosing an image shows a preview before it is sent', true, '');
  await evaluate(`document.getElementById('colPayMethod').value = 'UPI'`);
  await type('colPayRef', 'UPI-IPB-001');
  await evaluate(`document.querySelector('#colPayForm button[type=submit]').click()`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(oid).n === 1, 'report saved');
  const rep = db.prepare('SELECT * FROM payment_reports WHERE order_id = ?').get(oid);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-inst-pay')`), 'instalment payment line');
  await waitFor(() => evaluate(`(() => { const i = document.querySelector('#colOverlay .col-inst-pay img'); return i && i.complete && i.naturalWidth > 0; })()`), 'proof thumbnail loaded');
  const rowState = JSON.parse(await evaluate(`JSON.stringify({
    line: document.querySelector('#colOverlay .col-inst-pay').innerText.replace(/\\s+/g, ' '),
    owner: document.querySelector('#colOverlay .col-inst-pay').closest('tr').innerText.split('\\n')[0],
    historyHead: [...document.querySelectorAll('#colOverlay .col-section table thead')].map((t) => t.innerText).join(' | '),
    history: [...document.querySelectorAll('#colOverlay .col-section')].pop().innerText.replace(/\\s+/g, ' ') })`));
  check('after sending, the Advance row shows the payment: awaiting the Accounts check, amount, reference and the proof thumbnail',
    rep.instalment_label === 'Advance' && /Awaiting Accounts check/.test(rowState.line) && /2,36,000/.test(rowState.line) && /UPI-IPB-001/.test(rowState.line) && /Advance/.test(rowState.owner), JSON.stringify(rowState).slice(0, 400));
  check('payment history has an Instalment column showing "Advance"', /Instalment/i.test(rowState.historyHead) && /Advance/.test(rowState.history), rowState.historyHead);
  check('Sales Engineer: no failed requests or console errors in the payments flow', problems.length === 0, JSON.stringify(problems));
  await evaluate(`document.getElementById('colOverlay').remove()`);

  // ---- Branch Head: notified, and the approval window shows the full request
  const bhNotes = db.prepare("SELECT message FROM notifications WHERE type = 'quotation_approval_requested' AND user_id = ? AND entity_id LIKE ?").all(bh, `${disc.body.id}%`);
  check('the Branch Head (required approver for 2%) was notified, with customer and requester in the message',
    disc.body.required_approver_tier === 'branch_head' && bhNotes.length === 1 && /Approval Agro Pvt Ltd/.test(bhNotes[0].message) && /Rajesh Kumar/.test(bhNotes[0].message), JSON.stringify(bhNotes));
  await openAs(bh);
  await evaluate(`openQuoteDiscountDecisionModal('${disc.body.id}')`);
  await waitFor(() => evaluate(`/Customer:/.test(document.getElementById('qdd_summary_box')?.innerText || '')`), 'approval summary');
  await waitFor(() => evaluate(`!!document.getElementById('qdd_history_list')?.innerText`), 'approval history');
  const modal = JSON.parse(await evaluate(`JSON.stringify({ box: document.getElementById('qdd_summary_box').innerText.replace(/\\s+/g, ' '), history: document.getElementById('qdd_history_list').innerText.replace(/\\s+/g, ' ') })`));
  check('approval window shows customer, enquiry no., requester, product and base price x quantity',
    /Approval Agro Pvt Ltd/.test(modal.box) && /ENQ-IPB-2/.test(modal.box) && /Rajesh Kumar/.test(modal.box) && /IPB Pouch Packer/.test(modal.box) && /4,00,000 × 2/.test(modal.box) && /2\.00%/.test(modal.box), modal.box.slice(0, 400));
  check('approval window lists the previous approval entries (it used to always say none were logged)', !/No discount approval decisions logged yet/.test(modal.history) && /by /.test(modal.history), modal.history.slice(0, 300));
  check('Branch Head: no failed requests or console errors', problems.length === 0, JSON.stringify(problems));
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
