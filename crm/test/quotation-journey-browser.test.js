'use strict';

/**
 * SP-15 in a real browser (headless Chrome over CDP): approver approves on the Quotations screen,
 * Sales Engineer records "Requested changes", revises the quote with the Revise form, approver
 * re-approves, customer accepts on the portal (API, as the customer would), Sales Engineer creates
 * the order with a PO in the Create Order modal. Discount limits come from the isolated DB.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-journey-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
let phase = 'setup';
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function api(method, route, body, userId) {
  const headers = { 'content-type': 'application/json' };
  if (userId) headers.Cookie = `tp_token=${tokenFor(userId)}`;
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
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
const quote = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);

async function openQuotations(userId, qid) {
  // Unload the previous user's page BEFORE switching the cookie. Otherwise its in-flight or timed
  // requests (e.g. a Branch Head's state-panel refresh) go out with the next user's cookie and come
  // back 403 - a test-harness race, proven 16 Oct 2026 by matching those 403s to the old page's
  // loaderId. Test-only change; the assertions are unchanged.
  await cdp('Page.navigate', { url: 'about:blank' });
  await waitFor(() => evaluate(`location.href === 'about:blank' && document.readyState === 'complete'`), 'previous page unloaded');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'writes unblocked', 20000);
  await evaluate(`(() => { const b = document.getElementById('seNavQuotations') || document.querySelector('.nav-item[data-view="quotations"]') || document.querySelector('.slds-tab[data-view="quotations"]'); b.click(); })()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-quotations'`), 'quotations view');
  await waitFor(() => evaluate(`[...document.querySelectorAll('#quotesBody tr')].some((tr) => tr.textContent.includes('${qid}'))`), `row ${qid}`);
}
const rowButton = (qid, text) => `[...document.querySelectorAll('#quotesBody tr')].find((tr) => tr.textContent.includes('${qid}'))?.querySelector('button[onclick*="${text}"]')`;
async function clickRow(qid, onclickPart) {
  await waitFor(() => evaluate(`!!${rowButton(qid, onclickPart)}`), `${onclickPart} button on ${qid}`);
  await evaluate(`${rowButton(qid, onclickPart)}.click()`);
}

async function run() {
  const se = users.rajesh; const approver = users.bhKA;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-JB-1','Journey Browser','JB Foods','9876506001','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  const ctx = { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' };
  const seMax = Number(getEffectiveDiscountPolicy(db.prepare('SELECT * FROM users WHERE id = ?').get(se), ctx).max_discount_pct) || 0;
  console.log(`[policy] sales_engineer max=${seMax}% (isolated DB)`);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD, portal: 'crm' }) });
  const seCookie = (login.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${seCookie}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

  const v1 = await api('POST', '/api/quotations', { lead_id: 'ENQ-JB-1', item: 'JB-V1-SEALER', items: [{ item_name: 'JB-V1-SEALER', quantity: 1, unit_price: 300000 }], discount_pct: seMax + 1, discount_reason: 'journey browser', valid_till: '2099-12-31' }, se);
  const qid = v1.body.id;
  check('precondition: v1 created above the SE limit and pending', v1.status === 201 && v1.body.approval_status === 'pending', `${v1.status} ${v1.body.approval_status}`);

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
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`[${phase}] ${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`[${phase}] uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`[${phase}] ${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // 1. Approver approves v1 on the Quotations screen.
  phase = 'approve-v1';
  await openQuotations(approver, qid);
  await clickRow(qid, "approveQuote");
  await waitFor(() => quote(qid).approval_status === 'approved', 'v1 approved');
  check('1. branch head approves v1 from the Quotations screen', quote(qid).approval_status === 'approved', '');

  // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).

  const send1 = await api('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual' }, se);
  const token = send1.body && send1.body.token;

  // 2. Sales Engineer records "Requested changes".
  phase = 'response';
  await openQuotations(se, qid);
  // 1 Dec 2026: the "Customer reply" row button was removed (owner); the reply window itself is unchanged, open it directly.
  await evaluate(`openQuoteResponseModal('${qid}')`);
  await waitFor(() => evaluate(`document.getElementById('modalQuoteResponse')?.classList.contains('active') || !!document.querySelector('.overlay.active #qr_outcome')`), 'response modal');
  await evaluate(`(() => { const o = document.getElementById('qr_outcome'); o.value = 'Requested changes'; o.dispatchEvent(new Event('change')); document.getElementById('qr_notes').value = 'Customer wants lower price and a second roll'; document.getElementById('saveQuoteResponseBtn').click(); })()`);
  await waitFor(() => quote(qid).customer_response === 'Requested changes', 'response saved');
  check('2. Sales Engineer records "Requested changes" in the response modal', quote(qid).customer_response === 'Requested changes', '');

  // 3. Sales Engineer revises with the Revise form.
  phase = 'revise';
  await openQuotations(se, qid);
  await clickRow(qid, 'openReviseQuoteModal');
  await waitFor(() => evaluate(`document.getElementById('modalQuote')?.classList.contains('active') && document.getElementById('q_modal_title').textContent.includes('Revise')`), 'revise form');
  const form = await evaluate(`({ title: document.getElementById('q_modal_title').textContent, btn: document.getElementById('saveQuoteBtn').textContent, leadLocked: document.getElementById('q_lead').disabled, reasonShown: document.getElementById('q_change_reason_wrap').style.display !== 'none', lines: (window._quoteLineItems || []).map((l) => l.item_name) })`);
  check('3a. Revise opens the quotation form prefilled, lead locked, reason required', form.title.includes(`${qid}`) && form.title.includes('v1') && form.title.includes('v2') && form.btn === 'Save Revision' && form.leadLocked && form.reasonShown && form.lines.includes('JB-V1-SEALER'), JSON.stringify(form));
  const reasonBlocked = await evaluate(`(async () => { document.getElementById('toastWrap').innerHTML = ''; document.getElementById('q_change_reason').value = ''; document.getElementById('saveQuoteBtn').click(); await new Promise((r) => setTimeout(r, 400)); return document.getElementById('toastWrap').textContent; })()`);
  check('3b. saving a revision without a reason is refused on screen; nothing changes', reasonBlocked.includes('reason') && Number(quote(qid).version_number) === 1, `toast="${reasonBlocked}"`);
  await evaluate(`(() => {
    updateQuoteLineItem(0, 'item_name', 'JB-V2-SEALER');
    updateQuoteLineItem(0, 'unit_price', 280000);
    addQuoteLineItem({ item_name: 'JB-V2-FILM-ROLL', quantity: 2, unit_price: 12000 });
    document.getElementById('q_discount_pct').value = '${seMax + 1}';
    document.getElementById('q_discount_reason').value = 'customer counter offer';
    document.getElementById('q_change_reason').value = 'Customer requested lower price and a film roll';
    document.getElementById('toastWrap').innerHTML = '';
    document.getElementById('saveQuoteBtn').click();
  })()`);
  await waitFor(() => Number(quote(qid).version_number) === 2, 'revision saved', 20000);
  const v2 = quote(qid);
  const v2Items = db.prepare('SELECT item_name, quantity, unit_price FROM quotation_items WHERE quotation_id = ? ORDER BY line_number').all(qid);
  const revToast = await waitFor(() => evaluate(`(document.getElementById('toastWrap').textContent || '').trim()`), 'revision toast');
  check('3c. Save Revision creates v2 with the new lines, archives v1, and routes it back for approval',
    v2.approval_status === 'pending' && v2Items.some((i) => i.item_name === 'JB-V2-SEALER' && i.unit_price === 280000) && v2Items.some((i) => i.item_name === 'JB-V2-FILM-ROLL' && i.quantity === 2)
      && db.prepare('SELECT COUNT(*) n FROM quotation_revisions WHERE quotation_id = ? AND version_number = 1').get(qid).n === 1 && revToast.includes('Revision v2'),
    `approval=${v2.approval_status} items=${JSON.stringify(v2Items)} toast="${revToast}"`);
  const linkWhilePending = await fetch(`${server.baseUrl}/q/${token}?format=json`);
  check('3d. while v2 is pending the customer link is refused (409)', linkWhilePending.status === 409, `status=${linkWhilePending.status}`);

  // 4. Approver re-approves v2 on screen.
  phase = 'approve-v2';
  await openQuotations(approver, qid);
  await clickRow(qid, 'approveQuote');
  await waitFor(() => quote(qid).approval_status === 'approved', 'v2 approved');
  check('4. branch head re-approves v2 from the Quotations screen', quote(qid).approval_status === 'approved', '');

  // 5. Send, customer accepts on the portal.
  // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
  await api('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual' }, se);
  const accept = await api('POST', `/q/${token}/respond`, { action: 'accept' }, null);
  check('5. customer accepts v2 on the same link', accept.status === 200 && quote(qid).status === 'accepted' && quote(qid).accepted_revision === 2, `status=${accept.status} accepted_revision=${quote(qid).accepted_revision}`);

  // 6. Sales Engineer creates the order with a PO.
  phase = 'convert';
  await openQuotations(se, qid);
  await clickRow(qid, 'openWinQuoteModal');
  await waitFor(() => evaluate(`!!document.querySelector('.overlay.active #wq_po_number')`), 'create order modal');
  await evaluate(`(() => { document.getElementById('wq_po_number').value = 'JB-PO-777'; document.getElementById('confirmWinQuoteBtn').click(); })()`);
  await waitFor(() => !!db.prepare('SELECT id FROM orders WHERE quote_id = ?').get(qid), 'order created', 20000);
  const order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(qid);
  check('6. Create Order modal converts v2: one order, PO recorded, bound to revision 2, v2 values',
    order && order.customer_po_number === 'JB-PO-777' && order.accepted_revision === 2 && db.prepare('SELECT COUNT(*) n FROM orders WHERE quote_id = ?').get(qid).n === 1
      && Math.abs(Number(order.net_amount) - Number(quote(qid).net_amount)) < 0.01 && String(order.item).includes('JB-V2'),
    JSON.stringify(order && { po: order.customer_po_number, rev: order.accepted_revision, net: order.net_amount, item: order.item }));

  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests in any step', problems.length === 0, `${problems.length}`);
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
