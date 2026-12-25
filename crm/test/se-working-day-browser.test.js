'use strict';

/**
 * One simulated working day of a Sales Engineer (owner, 2 Nov 2026), two-panel model (only the Super Admin and the
 * Sales Engineer are active), on an isolated database. The Sales Engineer works in headless Chrome on the real screens;
 * the Super Admin side runs through the same API the Control Tower uses.
 *
 *  Morning   Super Admin brings in three enquiries and assigns them; Sales Engineer checks in, sees them as fresh leads.
 *  Call 1    Connected, wants a quotation: the need is saved, a quotation with the customer's asked price is generated
 *            and goes to the Super Admin (the card says so); it appears in the Control Tower decision list.
 *  Approval  Super Admin approves; the card offers it to send; WhatsApp share records the send and puts the call-back on
 *            My Day for tomorrow.
 *  Call 2    Not connected, RNR: call-back tomorrow 10 am, the card closes, one follow-up on My Day.
 *  Call 3    Connected, wants a visit: the field visit is booked with the call.
 *  Later     expense claim (approved by the Super Admin), the order is won, confirmed, a proforma invoice issued, the
 *            advance reported (verified by the Super Admin; the engineer cannot verify their own report).
 *  Evening   the Control Tower shows the engineer's calls, quotation sent, order and money collected.
 *  Isolation another Sales Engineer sees none of it, and the engineer never sees cost or margin or Super Admin data.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-working-day-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map(); const problems = []; const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, uid) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { ...(isForm ? {} : { 'content-type': 'application/json' }), Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  let d = null; try { d = await res.json(); } catch (_) {} return { status: res.status, body: d };
}
const err = (r) => `${r.status} ${r.body && (r.body.error || '')}`.trim();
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openCard(leadId) {
  await evaluate(`(() => { const b = document.getElementById('seNavTasks'); b.click(); return true; })()`);
  // 12 Dec 2026: Calls & Follow-ups opens as a table; this test walks the older card view (the "Card view" switch).
  await evaluate(`(() => { if (window.seCallsPage) window.seCallsPage.setMode('cards'); return true; })()`);
  // My Day (18 Nov 2026) groups customers in tabs (To call now / Coming up / No next step): look in each, as a salesman would.
  await waitFor(() => evaluate(`(() => {
    const vis = () => [...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.getClientRects().length);
    if (vis()) return true;
    const tabs = [...document.querySelectorAll('.smd-tab')]; const cur = tabs.findIndex((t) => t.classList.contains('on'));
    if (tabs.length) tabs[(cur + 1) % tabs.length].click();
    return !!vis();
  })()`), `Log call button for ${leadId}`, 20000);
  await evaluate(`[...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.getClientRects().length).click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus') && document.getElementById('qqTitle')?.textContent.length > 0`), 'Log call card', 20000);
}
const choose = (status, disp) => evaluate(`(() => { const s = document.getElementById('qqCallStatus'); s.value = '${status}'; s.dispatchEvent(new Event('change'));
  const d = document.getElementById('qqDisp'); d.value = '${disp}'; d.dispatchEvent(new Event('change')); return d.value; })()`);
const msg = () => evaluate(`document.getElementById('qqMsg')?.textContent || ''`);

async function run() {
  const SA = users.admin; const SE = users.rajesh; const SE2 = users.seKA; const now = Date.now();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // Two-panel model: only the Super Admin and two Sales Engineers are active (the second one proves data isolation).
  // The Accounts user stays active: since 5 Dec 2026 a reported payment needs an active Accounts reviewer to exist.
  db.prepare('UPDATE users SET is_active = 0 WHERE id NOT IN (?, ?, ?, ?)').run(SA, SE, SE2, users.accounts);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, transaction_type, base_selling_price, purchase_cost, min_margin_pct, gst_pct, hsn_sac, unit, description, is_active, created_at)
    VALUES ('WD-FFS', 'WD Pouch Filling Machine', 'Pouch Packaging', 'machine_quotation', 600000, 400000, 15, 18, '8422', 'Nos', 'Type: Vertical FFS\\nControl: PLC + HMI', 1, ?)`).run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const lh = { company_name: 'WD Demo Traders', address_lines: ['12, Test Industrial Road,', 'Bengaluru - 560 058, Karnataka'], state: 'Karnataka', gstin: '29AAACT1234A1ZX', email: 'sales@example.test', phone: '9000000000',
    works_city: 'Bengaluru', ref_prefix: 'WD/Q-', signatory_name: 'A. Tester', signatory_title: 'Director', bank_name: 'Test Bank', bank_branch: 'Peenya', bank_account_name: 'WD Demo Traders', bank_account_no: '1234567890', bank_ifsc: 'TEST0001234' };
  check('setup: the Super Admin completes the company letterhead (quotations can be shared)', (await call('PUT', '/api/settings/quotation-letterhead', lh, SA)).status === 200);

  // ---------------- morning: the Sales Engineer checks in, then enquiries come in and are assigned
  // (11 Dec 2026, mandatory check-in, owner-approved: an engineer who has not checked in today cannot receive enquiries,
  // so the check-in now comes before the assignment.)
  const ci = await call('POST', '/api/attendance/check-in', { lat: 12.9716, lng: 77.5946 }, SE);
  check('morning: the Sales Engineer checks in for the day', [200, 201].includes(ci.status), err(ci));
  const ids = [];
  for (const [nm, co, ph] of [['Anil Rao', 'Day One Foods', '9811100001'], ['Bina Shetty', 'Day Two Spices', '9811100002'], ['Chetan Gowda', 'Day Three Oils', '9811100003']]) {
    const r = await call('POST', '/api/leads', { name: nm, company: co, phone: ph, source: 'IndiaMART', product: 'Pouch Filling Machine', state: 'Karnataka', city: 'Bengaluru' }, SA);
    if (r.status === 201) { ids.push(r.body.id); await call('POST', `/api/leads/${r.body.id}/assign`, { owner_id: SE }, SA); }
  }
  const owned = db.prepare(`SELECT COUNT(*) n FROM leads WHERE id IN (${ids.map(() => '?').join(',')}) AND owner_id = ?`).get(...ids, SE).n;
  check('morning: the Super Admin brings in 3 enquiries and assigns them to the Sales Engineer', ids.length === 3 && owned === 3, `ids=${ids.join(',')} owned=${owned}`);
  const [L1, L2, L3] = ids;
  // 11 Dec 2026 (fixture aligned, gate unchanged): a sales visit can be booked only after the customer's requirement is
  // saved (services/customer-requirement.js). Customer 3 told the engineer earlier what they pack.
  db.prepare(`INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)`)
    .run(L3, 'Groundnut oil, 1 L pouches', '20 pouches per minute', 'draft', now, now);

  // ---------------- browser
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-wd')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.clearBrowserCookies'); await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(SE), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 40000);
  await sleep(1200);
  await evaluate(`document.getElementById('seNavTasks').click(); true`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-tasks'`), 'My Day');
  await sleep(600);
  const fresh = await evaluate(`document.getElementById('taskTabFreshCount')?.textContent.trim()`);
  check('morning: My Day shows the 3 enquiries as fresh leads (assigned today, not called)', fresh === '3', `fresh=${fresh}`);

  // ---------------- call 1: connected, wants a quotation, asked price
  await openCard(L1);
  await choose('connected', 'quote');
  // 30 Nov 2026: "Wants a quotation" asks the quotation questions (pack sizes, output...) instead of a free-text box.
  // 1 Dec 2026: the questions come one at a time by default; this test fills them on the one-page view (same setting a person can choose).
  await evaluate(`(() => { localStorage.setItem('tp.rqView', 'all'); const t = document.querySelector('#qqReq .rq-toggle'); if (t) { t.click(); t.click(); } return 1; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqReq [data-r-qsize="250|g"]')`), 'quotation questions', 10000);
  await evaluate(`(() => { document.querySelector('#qqReq [data-r-type="powder"]').click(); return 1; })()`);
  await evaluate(`(() => { document.querySelector('#qqReq [data-r-qsize="250|g"]').click(); return 1; })()`);
  await evaluate(`(() => { const u = document.querySelector('#qqReq [data-r="outunit"]'); u.value = 'ppm'; u.dispatchEvent(new Event('change')); return 1; })()`);
  await evaluate(`(() => { const o = document.querySelector('#qqReq [data-r="out"]'); o.value = '40'; o.dispatchEvent(new Event('input')); o.dispatchEvent(new Event('change')); document.getElementById('qqSaveCall').click(); return 1; })()`);
  await waitFor(() => evaluate(`/Saved/.test(document.getElementById('qqMsg')?.textContent || '')`), 'call 1 saved', 15000)
    .catch(async (e) => { throw new Error(`${e.message}; card said: ${await msg()}`); });
  const l1 = db.prepare('SELECT status, disposition, first_contacted_at FROM leads WHERE id = ?').get(L1);
  const stays = await evaluate(`!document.getElementById('qqOverlay').hidden`);
  const need = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = ? AND type = 'call' ORDER BY id DESC LIMIT 1").get(L1) || {};
  check('call 1: "Wants a quotation" saves the call with the answers (250 g, 40 packs/min); the card stays open on the quotation', l1.disposition === 'quote_required' && l1.first_contacted_at > 0 && stays && /250 g/.test(need.notes || '') && /40 packs\/min/.test(need.notes || ''), JSON.stringify({ l1, n: need.notes }));
  await evaluate(`(() => { const s = document.querySelector('#qqLines .qq-machine'); s.value = 'WD-FFS'; s.dispatchEvent(new Event('change')); return true; })()`);
  await sleep(300);
  await evaluate(`(() => { const a = document.querySelector('#qqLines .qq-ask'); a.value = '540000'; a.dispatchEvent(new Event('input')); return true; })()`);
  await waitFor(() => evaluate(`!document.getElementById('qqReason').hidden`), 'reason box (above the engineer limit)', 10000);
  await evaluate(`document.getElementById('qqReason').value = 'Competitor offer at 5.4 L, repeat buyer'; document.getElementById('qqGenerate').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotations WHERE lead_id = ?").get(L1).n === 1, 'quotation created', 15000);
  const q1 = db.prepare('SELECT * FROM quotations WHERE lead_id = ?').get(L1);
  await waitFor(() => evaluate(`/approval/i.test(document.getElementById('qqQuotes')?.textContent || '')`), 'quotation listed in the card', 15000);
  const waiting = await evaluate(`document.getElementById('qqQuotes').textContent.replace(/\\s+/g, ' ')`);
  check('call 1: the quotation at the customer\'s price goes for approval, and the card says it waits for the Super Admin (the only approver here)',
    q1 && q1.approval_status === 'pending' && /Super Admin/.test(waiting), JSON.stringify({ approval: q1 && q1.approval_status, tier: q1 && q1.required_approver_tier, card: waiting.slice(0, 200) }));

  // ---------------- Super Admin: sees it, approves
  let t = await call('GET', '/api/admin/today', null, SA);
  const inQueue = t.body.approvals.items.some((i) => i.kind === 'discount' && i.ref === q1.id);
  const row = (t.body.team || []).find((u) => Number(u.user_id) === Number(SE)) || {};
  check('Control Tower: the price approval is waiting, and the engineer\'s row shows the call made', t.status === 200 && inQueue && row.calls >= 1, JSON.stringify({ inQueue, calls: row.calls }));
  const ap = await call('PATCH', `/api/quotations/${q1.id}/approval`, { status: 'approved', comments: 'OK for repeat buyer' }, SA);
  check('Super Admin approves the price', ap.status === 200 && ap.body.approval_status === 'approved', err(ap));
  const note = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type LIKE 'quotation_%'").get(SE).n;
  check('the Sales Engineer is notified of the decision', note >= 1, `notifications=${note}`);

  // ---------------- share by WhatsApp from the card
  await evaluate(`closeQuickCall(); true`);
  await openCard(L1);
  await waitFor(() => evaluate(`/Approved - ready to send|Ready to send/.test(document.getElementById('qqQuotes')?.textContent || '')`), 'approved state', 15000);
  await evaluate(`document.querySelector('#qqQuotes [data-q="${q1.id}"] [data-share="whatsapp"]').click(); true`);
  // 18 Dec 2026: opening WhatsApp is only "Sharing initiated"; the engineer then confirms "Yes, I sent it".
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotation_sends WHERE quotation_id = ? AND delivery_status = 'sharing_initiated'").get(q1.id).n === 1, 'opening recorded', 15000);
  await waitFor(() => evaluate(`!!document.querySelector('#qqShareAsk [data-sa="yes"]')`), 'did-you-send question', 15000);
  check('share: opening WhatsApp alone does not mark the quotation sent', db.prepare('SELECT status FROM quotations WHERE id = ?').get(q1.id).status !== 'sent');
  await evaluate(`document.querySelector('#qqShareAsk [data-sa="yes"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotation_sends WHERE quotation_id = ? AND delivery_status = 'shared_manually'").get(q1.id).n === 1, 'send recorded', 15000);
  // The server writes the send row, then the call-back task: wait for both before checking (no race under load).
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled')").get(L1).n >= 1, 'call-back task', 15000).catch(() => {});
  const fu = db.prepare("SELECT due_at FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled')").all(L1);
  check('share: WhatsApp share is recorded as sent and one call-back goes on My Day', fu.length === 1 && fu[0].due_at > now, JSON.stringify(fu));
  await evaluate(`closeQuickCall(); true`);

  // ---------------- call 2: not connected, RNR, tomorrow 10 am
  await openCard(L2);
  await choose('not_connected', 'rnr');
  await evaluate(`document.querySelector('#qqBody [data-quick="tomorrow"]').click(); document.getElementById('qqRemarks').value = 'Rang out twice'; document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => db.prepare('SELECT disposition FROM leads WHERE id = ?').get(L2).disposition === 'rnr', 'RNR saved', 10000);
  await waitFor(() => evaluate(`document.getElementById('qqOverlay').hidden`), 'card closed', 8000);
  const l2 = db.prepare('SELECT callback_at FROM leads WHERE id = ?').get(L2);
  const l2tasks = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled','overdue')").get(L2).n;
  check('call 2: RNR saves with a call-back tomorrow, the card closes by itself, one follow-up on My Day', l2.callback_at > now && l2tasks === 1, JSON.stringify({ l2, l2tasks }));

  // ---------------- call 3: connected, wants a visit
  await openCard(L3);
  await choose('connected', 'visit');
  await evaluate(`document.querySelector('[data-visit-who="salesman"]').click(); true`);
  await evaluate(`document.getElementById('qqNeed').value = 'Wants to see a demo of the filler'; document.getElementById('qqVisitPurpose').value = 'Machine demo'; document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => db.prepare('SELECT COUNT(*) n FROM service_visits WHERE lead_id = ?').get(L3).n === 1, 'visit booked', 15000);
  const v = db.prepare('SELECT owner_id, purpose, scheduled_date FROM service_visits WHERE lead_id = ?').get(L3);
  check('call 3: "Wants a visit" books the field visit with the call, on the engineer\'s Visits list', Number(v.owner_id) === Number(SE) && v.purpose === 'Machine demo', JSON.stringify(v));
  await sleep(800);
  await evaluate(`document.getElementById('seNavTasks').click(); true`);
  // The save reloads and redraws My Day in the background; wait for it rather than a fixed time.
  const freshAfter = await waitFor(() => evaluate(`(() => { const t = document.getElementById('taskTabFreshCount')?.textContent.trim(); return t === '0' ? t : false; })()`), 'fresh count updated', 15000).catch(() => evaluate(`document.getElementById('taskTabFreshCount')?.textContent.trim()`));
  check('after the calls no fresh lead is left uncalled', freshAfter === '0', `fresh=${freshAfter}`);

  // ---------------- afternoon: expense, order, proforma, payment
  const fd = new FormData(); fd.append('category', 'Fuel'); fd.append('amount', '420'); fd.append('visit_date', new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10)); fd.append('notes', 'Bengaluru visits'); fd.append('lead_id', L3);
  const ex = await call('POST', '/api/expenses', fd, SE);
  const exId = ex.body && (ex.body.id || (ex.body.expense && ex.body.expense.id));
  const exSelf = exId ? await call('PATCH', `/api/expenses/${exId}/status`, { status: 'approved' }, SE) : { status: 0 };
  const exOk = exId ? await call('PATCH', `/api/expenses/${exId}/status`, { status: 'approved', notes: 'OK' }, SA) : { status: 0 };
  check('expense: the engineer files a fuel claim, cannot approve it, the Super Admin approves it', [200, 201].includes(ex.status) && exSelf.status === 403 && exOk.status === 200, `${err(ex)} self=${exSelf.status} sa=${exOk.status}`);
  await call('POST', `/api/quotations/${q1.id}/customer-response`, { outcome: 'Accepted', notes: 'PO by mail' }, SE);
  // 11 Dec 2026 (SE final completion, brief §15): the order now goes through the approved customer-PO step (PO number,
  // date, value and the PO document - services/order-release.js customerPoStatus) instead of a bare PO number, which
  // the order-confirmation control rightly refuses (CUSTOMER_PO_REVIEW_REQUIRED). The control itself is unchanged.
  const qRow = db.prepare('SELECT total_amount FROM quotations WHERE id = ?').get(q1.id);
  const poForm = new FormData(); poForm.append('po_number', 'PO-WD-1'); poForm.append('po_date', new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10));
  poForm.append('po_amount', String(Number(qRow.total_amount))); poForm.append('payment_terms', '50% advance'); poForm.append('channel', 'Email');
  poForm.append('file', new Blob(['%PDF-1.4\n% working-day test PO\n'], { type: 'application/pdf' }), 'PO-WD-1.pdf');
  const win = await call('POST', `/api/quotations/${q1.id}/customer-po`, poForm, SE);
  const orderId = win.body && win.body.order_id;
  if (orderId) tb.givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
  const conf = orderId ? await call('POST', `/api/orders/${orderId}/confirm`, {}, SA) : { status: 0 };
  check('order: the engineer marks it won, the Super Admin confirms the order', /^ORD-/.test(orderId || '') && conf.status === 200, `${err(win)} confirm=${conf.status}`);
  const pi = await call('POST', '/api/proforma-invoices', { quotation_id: q1.id, consignee: 'Day One Foods\nPlot 4, Peenya, Bengaluru 560058\nPh 9811100001', buyer: 'Day One Foods\nPlot 4, Peenya, Bengaluru 560058\nPh 9811100001' }, SE);
  check('proforma invoice: issued from the approved, sent quotation, with a PDF', pi.status === 201 && pi.body.proforma && /\/pdf/.test(pi.body.proforma.pdf_url || ''), err(pi));
  const payable = require('../services/order-balance').orderPayable(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
  const adv = Math.round(payable / 2);
  // Finance has set up the company bank account (NEFT reports are matched against it; the control is unchanged).
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Working day test', 'Test Bank', '1234567890', 'TEST0001234', 'active', ?, ?)").run(SA, Date.now());
  const rep = await call('POST', `/api/collections/orders/${orderId}/payments`, { amount: adv, payment_date: new Date().toISOString().slice(0, 10), payment_method: 'NEFT', reference_number: 'UTR-WD-1' }, SE);
  const repRow = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(orderId);
  const selfVerify = repRow ? await call('POST', `/api/collections/reports/${repRow.id}/review`, { decision: 'verify' }, SE) : { status: 0 };
  const saVerify = repRow ? await call('POST', `/api/collections/reports/${repRow.id}/review`, { decision: 'verify', note: 'In bank' }, SA) : { status: 0 };
  check('payment: the engineer reports the advance, cannot verify it, the Super Admin verifies it', [200, 201].includes(rep.status) && selfVerify.status === 403 && saVerify.status === 200, `${err(rep)} self=${selfVerify.status} sa=${saVerify.status}`);

  // ---------------- evening: Control Tower
  t = await call('GET', '/api/admin/today', null, SA);
  const me = (t.body.team || []).find((u) => Number(u.user_id) === Number(SE)) || {};
  check('evening: the Control Tower shows the engineer\'s 3 calls, 1 quotation sent, 1 order and the money collected; only the next step (technical sign-off of the new order) is left waiting',
    me.calls >= 3 && me.quotations_sent === 1 && me.orders === 1 && t.body.orders.collected_in_period >= adv && !t.body.approvals.items.some((i) => [q1.id, exId].includes(i.ref) || (i.ref === orderId && i.kind !== 'technical_gate')),
    JSON.stringify({ calls: me.calls, sent: me.quotations_sent, orders: me.orders, collected: t.body.orders.collected_in_period, waiting: t.body.approvals.items.map((i) => i.ref) }));
  const myDay = await evaluate(`(() => { document.getElementById('seNavTasks').click(); return true; })()`); await sleep(900);
  const rows = await evaluate(`[...document.querySelectorAll('#tasksBody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
  // The automatic quotation call skips Sunday: on a Saturday it is on Monday, shown with its date.
  const ist = new Date(Date.now() + 5.5 * 3600e3); const monday = new Date(ist.getTime() + 2 * 864e5);
  const quoteDay = ist.getUTCDay() === 6 ? new RegExp(`${monday.getUTCDate()} ${monday.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}`) : /Tomorrow/;
  check('evening: My Day lists tomorrow\'s call-backs for the quotation and the RNR customer', myDay && rows.some((r) => /Anil Rao/.test(r) && quoteDay.test(r)) && rows.some((r) => /Bina Shetty/.test(r) && /Tomorrow · 10:00/.test(r)), JSON.stringify(rows.slice(0, 4)));

  // ---------------- isolation and confidentiality
  const other = [
    await call('GET', `/api/leads/${L1}`, null, SE2), await call('GET', `/api/quotations/${q1.id}`, null, SE2),
    await call('GET', `/api/collections/orders/${orderId}`, null, SE2), await call('GET', `/api/proforma-invoices/${pi.body.proforma.id}`, null, SE2),
  ];
  const lists = { leads: (await call('GET', '/api/leads', null, SE2)).body, quotes: (await call('GET', '/api/quotations', null, SE2)).body };
  const leadsArr = Array.isArray(lists.leads) ? lists.leads : (lists.leads && (lists.leads.leads || lists.leads.items)) || [];
  const seesNone = !leadsArr.some((l) => ids.includes(l.id)) && !(Array.isArray(lists.quotes) ? lists.quotes : []).some((q) => q.id === q1.id);
  check('isolation: another Sales Engineer cannot open the enquiry, quotation, order payments or proforma invoice, and their lists do not contain them',
    other.every((r) => [403, 404].includes(r.status)) && seesNone, JSON.stringify(other.map((r) => r.status)));
  const admin = [await call('GET', '/api/admin/today', null, SE), await call('GET', '/api/admin/customers', null, SE), await call('GET', '/api/admin/analytics', null, SE), await call('GET', '/api/admin/daily-brief', null, SE)];
  const price = await call('GET', '/api/settings/price-list', null, SE);
  const item = ((price.body && price.body.items) || []).find((x) => x.product_code === 'WD-FFS') || {};
  check('confidentiality: the engineer gets no Super Admin data (403) and the price list shows no cost or minimum margin',
    admin.every((r) => r.status === 403) && price.status === 200 && item.base_selling_price === 600000 && item.purchase_cost == null && item.min_margin_pct == null && item.confidential_masked === true, JSON.stringify({ admin: admin.map((r) => r.status), item }));
  const fits = await (async () => { await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(800); return evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'); })();
  check('phone (390 px): My Day fits without sideways scrolling', fits);
  check('no uncaught errors or server errors during the day', problems.length === 0, JSON.stringify(problems.slice(0, 4)));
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
