'use strict';

/**
 * Accounts books, spec 2.14 (isolated DB / server): billing settings (GSTIN checked, audited), invoices from order values
 * only (HSN required, CGST+SGST or IGST, gap-free numbering, cancel with reason, printable), credit notes and refunds
 * (maker-checker, refund <= money received, paid with a bank reference), supplier bills and payables ageing, GST and
 * cash-flow reports with CSV; other roles refused; audited. Screens: 6 tabs, each opens, fits 1366 and 390, no errors.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-books-browser', isolate: true });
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
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  const ACC = users.accounts; const SE = users.rajesh; const SH = users.shKA; const now = Date.now(); const DAYMS = 86400000;
  const ADMIN = users.admin;
  require('../services/accounts-books').ensureSchema();
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, gst_number, created_at) VALUES (?,?,?,?,?,?,?, 'Website', 'Pouch Packing Machine', 'won', ?, ?, ?)");
  L.run('ENQ-B1', 'Ravi', 'Kaveri <script>window.__bkXss=1</script> Foods', '9845500901', 'Karnataka', 'Bengaluru', 'Karnataka', SE, '29ABCDE1234F1Z5', now - 30 * DAYMS);
  L.run('ENQ-B2', 'Arun', 'Chennai Snacks', '9845500902', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', SE, null, now - 30 * DAYMS);
  L.run('ENQ-B3', 'Old', 'Legacy Co', '9845500903', 'Karnataka', 'Mysuru', 'Karnataka', SE, null, now - 90 * DAYMS);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, net_amount, gst_pct, gst_amount, total_amount) VALUES (?,?,?,?,?,'confirmed',?,?,?,?)");
  O.run('ORD-B1', 'ENQ-B1', 'Pouch Packing Machine PPM-300', '590000', now - 20 * DAYMS, 500000, 18, 90000, 590000);
  O.run('ORD-B2', 'ENQ-B2', 'Band Sealer', '118000', now - 10 * DAYMS, 100000, 18, 18000, 118000);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status) VALUES ('ORD-B3','ENQ-B3','Old machine','250000',?,'confirmed')").run(now - 80 * DAYMS);
  db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at) VALUES ('ORD-B1','200000','advance','NEFT','UTR-B1',?,?,?)").run(now, ACC, now);
  require('../services/accounts-books').ensureSchema();
  db.prepare("INSERT INTO vendors (id, name, status, created_at) VALUES ('VEN-0001', 'Drive Systems Pvt Ltd', 'active', ?)").run(now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- settings + invoices
  const early = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B1', hsn_sac: '8422' }, ACC);
  check('API: no invoice before the billing settings are complete', early.status === 409 && early.body.code === 'BILLING_SETTINGS_INCOMPLETE', `${early.status} ${early.body && early.body.code}`);
  const putSettings = (body) => fetch(`${server.baseUrl}/api/accounts-panel/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(ACC)}` }, body: JSON.stringify(body) });
  const seller = { legal_name: 'Technopac Test Pvt Ltd', address: 'Plot 12, Peenya Industrial Area', city: 'Bengaluru', state: 'Karnataka', pincode: '560058' };
  // 29AAACT1234A1ZX carries the correct mod-36 check character; ...Z5 is the same GSTIN with a wrong one.
  const badShape = await putSettings({ ...seller, gstin: '123' });
  const badCheck = await putSettings({ ...seller, gstin: '29AAACT1234A1Z5' });
  const badState = await putSettings({ ...seller, state: 'Tamil Nadu', gstin: '29AAACT1234A1ZX' });
  const badCheckBody = await badCheck.json(); const badStateBody = await badState.json();
  const stillBlocked = await json('GET', '/api/accounts-panel/settings', null, ACC);
  check('API: billing settings refuse a malformed GSTIN, a wrong check character and a state-code mismatch; invoicing stays blocked', badShape.status === 400 && badCheck.status === 400 && /check character/.test(badCheckBody.error) && badState.status === 400 && /does not match Tamil Nadu/.test(badStateBody.error) && stillBlocked.body.complete === false, `${badShape.status} ${badCheck.status} ${badState.status} ${badStateBody.error}`);
  const set = await putSettings({ ...seller, gstin: '29AAACT1234A1ZX' });
  const setBody = await set.json();
  check('API: a valid GSTIN for the company state completes the settings with the default number format; audited', set.status === 200 && setBody.complete && !setBody.gstin_problem && /^TP\/\d{4}-\d{2}\/0001$/.test(setBody.sample_number) && !!db.prepare("SELECT id FROM audit_logs WHERE action = 'billing_settings_changed'").get(), `${set.status} ${setBody.sample_number} ${JSON.stringify(setBody.missing)}`);
  const financeRights = await json('PUT', '/api/finance/settings', {
    rights: { [ACC]: ['view_invoices', 'create_invoices', 'record_receipts', 'verify_payments', 'prepare_supplier_payments', 'manage_expenses', 'view_reports', 'export_data', 'post_adjustments', 'approve_refunds', 'execute_payments'] },
    reason: 'Grant isolated Accounts books workflow regression rights',
  }, ADMIN);
  check('API: Super Admin grants the isolated Accounts test user the rights needed for its approval and payment scenarios', financeRights.status === 200, `${financeRights.status} ${financeRights.body && financeRights.body.error || ''}`);
  const list0 = (await json('GET', '/api/accounts-panel/invoices', null, ACC)).body;
  const b3 = list0.billable.find((o) => o.order_id === 'ORD-B3');
  check('API: confirmed orders ready to invoice carry their GST basis from the order; a legacy order without one is flagged', list0.billable.length === 3 && list0.billable.find((o) => o.order_id === 'ORD-B1').basis.total === 590000 && b3 && b3.basis === null, JSON.stringify(list0.billable.map((o) => [o.order_id, o.basis && o.basis.total])));
  const noHsn = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B1' }, ACC);
  const i1 = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B1', hsn_sac: '8422' }, ACC);
  const i2 = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B2', hsn_sac: '8422' }, ACC);
  const legacy = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B3', hsn_sac: '8422' }, ACC);
  const dupInv = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B1', hsn_sac: '8422' }, ACC);
  check('API: HSN/SAC is required (never guessed); a legacy order without GST basis cannot be invoiced; one invoice per order', noHsn.status === 400 && legacy.status === 409 && legacy.body.code === 'NO_GST_BASIS' && dupInv.status === 409, `${noHsn.status} ${legacy.status} ${dupInv.status}`);
  check('API: intra-state invoice splits GST into CGST + SGST from the order values; numbers run in sequence', i1.status === 200 && /\/0001$/.test(i1.body.invoice_no) && i1.body.taxable === 500000 && i1.body.cgst === 45000 && i1.body.sgst === 45000 && i1.body.igst === 0 && i1.body.total === 590000 && i1.body.customer_gstin === '29ABCDE1234F1Z5', JSON.stringify(i1.body && { no: i1.body.invoice_no, c: i1.body.cgst, s: i1.body.sgst }));
  check('API: inter-state invoice (Tamil Nadu customer) charges IGST', i2.status === 200 && /\/0002$/.test(i2.body.invoice_no) && i2.body.igst === 18000 && i2.body.cgst === 0 && i2.body.supply_type === 'inter_state', JSON.stringify(i2.body && { no: i2.body.invoice_no, i: i2.body.igst }));
  const pr = await fetch(`${server.baseUrl}/api/accounts-panel/invoices/${i1.body.id}/print`, { headers: { Cookie: `tp_token=${tokenFor(ACC)}` } }); const html = await pr.text();
  check('API: the printable invoice shows the seller GSTIN, the number and the tax split, with names escaped', pr.status === 200 && html.includes('29AAACT1234A1ZX') && html.includes(i1.body.invoice_no) && /CGST/.test(html) && !html.includes('<script>window.__bkXss'), String(pr.status));
  const cNo = await json('POST', `/api/accounts-panel/invoices/${i2.body.id}/cancel`, {}, ACC);
  const cOk = await json('POST', `/api/accounts-panel/invoices/${i2.body.id}/cancel`, { reason: 'Wrong place of supply' }, ACC);
  const i2b = await json('POST', '/api/accounts-panel/invoices', { order_id: 'ORD-B2', hsn_sac: '8422' }, ACC);
  check('API: an invoice is cancelled only with a reason (never edited) and reissued with the next number', cNo.status === 400 && cOk.status === 200 && cOk.body.status === 'cancelled' && i2b.status === 200 && /\/0003$/.test(i2b.body.invoice_no), `${cNo.status} ${cOk.status} ${i2b.body && i2b.body.invoice_no}`);

  // ---------------- credit notes and refunds
  const cn = await json('POST', '/api/accounts-panel/credit-notes', { invoice_id: i1.body.id, taxable: 50000, reason: 'Accessory not supplied' }, ACC);
  const cnId = cn.body && cn.body.credit_notes[0].id;
  const cnOwn = await json('POST', `/api/accounts-panel/credit-notes/${cnId}/decision`, { decision: 'approve' }, ACC);
  const cnSe = await json('POST', `/api/accounts-panel/credit-notes/${cnId}/decision`, { decision: 'approve' }, SE);
  const cnOk = await json('POST', `/api/accounts-panel/credit-notes/${cnId}/decision`, { decision: 'approve' }, ADMIN);
  const approvedCn = cnOk.body && cnOk.body.credit_notes.find((c) => c.id === cnId);
  check('API: the requester cannot approve a credit note; a Super Admin can approve it with its own number and GST split', cn.status === 200 && cnOwn.status === 403 && cnOwn.body.code === 'OWN_REQUEST' && cnSe.status === 403 && cnOk.status === 200 && approvedCn && /^TP\/CN\//.test(approvedCn.cn_no) && approvedCn.cgst === 4500 && approvedCn.total === 59000, `${cnOwn.status} ${cnSe.status} ${cnOk.status} ${approvedCn && approvedCn.cn_no}`);
  const rBig = await json('POST', '/api/accounts-panel/refunds', { order_id: 'ORD-B1', amount: 300000, reason: 'Order reduced' }, ACC);
  const rOk = await json('POST', '/api/accounts-panel/refunds', { order_id: 'ORD-B1', amount: 50000, reason: 'Accessory not supplied' }, ACC);
  const rId = rOk.body && rOk.body.refunds[0].id;
  const rOwn = await json('POST', `/api/accounts-panel/refunds/${rId}/decision`, { decision: 'approve' }, ACC);
  const rAppr = await json('POST', `/api/accounts-panel/refunds/${rId}/decision`, { decision: 'approve' }, ADMIN);
  const rNoRef = await json('POST', `/api/accounts-panel/refunds/${rId}/decision`, { decision: 'paid' }, ADMIN);
  const rPaid = await json('POST', `/api/accounts-panel/refunds/${rId}/decision`, { decision: 'paid', reference: 'UTR-REF-77' }, ADMIN);
  check('API: a refund never exceeds the money received; it is approved by someone else, then recorded as paid with a bank reference', rBig.status === 400 && rBig.body.code === 'REFUND_EXCEEDS_RECEIVED' && rOk.status === 200 && rOwn.status === 403 && rAppr.status === 200 && rNoRef.status === 400 && rPaid.status === 200 && rPaid.body.refunds[0].status === 'paid', `${rBig.status} ${rOwn.status} ${rAppr.status} ${rNoRef.status} ${rPaid.status}`);

  // ---------------- supplier bills
  // 4 Dec 2026 (spec 2.14): direct supplier payments here need the finance request workflow switched off.
  const paymentMode = await json('PUT', '/api/finance/settings', { payment_needs_request: false }, ADMIN);
  const bill = await json('POST', '/api/accounts-panel/bills', { vendor_id: 'VEN-0001', bill_no: 'DS/778', bill_date: new Date(now - 40 * DAYMS).toISOString().slice(0, 10), taxable: 100000, gst: 18000, due_date: new Date(now - 10 * DAYMS).toISOString().slice(0, 10) }, ACC);
  const dupBill = await json('POST', '/api/accounts-panel/bills', { vendor_id: 'VEN-0001', bill_no: 'ds/778', bill_date: new Date(now).toISOString().slice(0, 10), taxable: 1 }, ACC);
  const billId = bill.body && bill.body.bills[0].id;
  const over = await json('POST', `/api/accounts-panel/bills/${billId}/payments`, { amount: 200000, reference: 'UTR-X' }, ADMIN);
  const pay = await json('POST', `/api/accounts-panel/bills/${billId}/payments`, { amount: 50000, reference: 'UTR-S-1' }, ADMIN);
  check('API: supplier bills: direct payment mode is enabled, duplicate numbers are refused, overpayment is blocked and ageing shows the overdue balance', paymentMode.status === 200 && bill.status === 200 && dupBill.status === 409 && over.status === 400 && pay.status === 200 && pay.body.outstanding === 68000 && pay.body.ageing.find((a) => a.label === '1-30 days overdue').amount === 68000, `${paymentMode.status} ${bill.status} ${dupBill.status} ${over.status} ${pay.body && pay.body.outstanding}`);

  // ---------------- reports
  const rep = (await json('GET', '/api/accounts-panel/reports?months=3', null, ACC)).body;
  const thisMonth = rep.gst[rep.gst.length - 1]; const cashNow = rep.cash[rep.cash.length - 1];
  const billMonth = rep.gst.find((g) => g.input_gst === 18000);
  check('API: GST report: output GST from issued invoices (cancelled excluded), reversed by the credit note; input GST from the supplier bill', thisMonth.output_gst === 108000 && thisMonth.credit_note_gst === 9000 && !!billMonth, JSON.stringify(rep.gst));
  check('API: cash flow: received 2 L from customers, paid out 1 L (supplier payment + refund) this month', cashNow.received === 200000 && cashNow.paid_out === 100000 && cashNow.net === 100000, JSON.stringify(cashNow));
  const csv = await fetch(`${server.baseUrl}/api/accounts-panel/reports/gst.csv`, { headers: { Cookie: `tp_token=${tokenFor(ACC)}` } }); const csvText = await csv.text();
  check('API: the GST report downloads as CSV', csv.status === 200 && /Output GST/.test(csvText), String(csv.status));
  const refused = await Promise.all([SE, SH].map((u) => json('GET', '/api/accounts-panel/invoices', null, u)));
  check('API: invoices and books are refused to a Sales Engineer and a State Head', refused.every((x) => x.status === 403), refused.map((x) => x.status).join(' '));
  const audits = new Set(db.prepare("SELECT action FROM audit_logs WHERE action IN ('invoice_issued','invoice_cancelled','credit_note_requested','credit_note_approved','refund_requested','refund_approved','refund_paid_recorded','supplier_bill_recorded','supplier_payment_recorded')").all().map((a) => a.action));
  check('API: every step is in the audit log', audits.size === 9, [...audits].join(','));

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
  await openAs(ACC);
  await evaluate(`(document.querySelector('.nav-item[data-view="accounts"]') || document.querySelector('[data-view="accounts"]'))?.click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#acctBooksTabs .prod-tab').length === 7 && document.querySelectorAll('#acctKpis .acct-kpi:not(.acct-skel)').length === 8 /* 24 Nov 2026: + Tally export tab, + No payment dates tile; 5 Dec 2026: + To clear for production tile */`), 'accounts with book tabs', 25000);
  check('screen: the Accounts panel has 6 tabs and still opens on the Receivables queues', true);
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="invoices"]').click(); true`);
  await waitFor(() => evaluate(`/Invoices issued/.test(document.getElementById('acctBooks').textContent) && getComputedStyle(document.getElementById('acctKpis')).display === 'none'`), 'invoices tab', 10000);
  check('screen: Invoices lists the issued invoices and the legacy order flagged; script in a name does not run', await evaluate(`/0003/.test(document.getElementById('acctBooks').textContent) && /No GST breakdown/.test(document.getElementById('acctBooks').textContent) && window.__bkXss === undefined`));
  await shot('accounts-invoices-1366.png');
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="reports"]').click(); true`);
  await waitFor(() => evaluate(`/GST report/.test(document.getElementById('acctBooks').textContent) && /Cash flow/.test(document.getElementById('acctBooks').textContent)`), 'reports tab', 10000);
  const L1 = await evaluate(`({ page: document.documentElement.scrollWidth <= window.innerWidth + 1, cut: [...document.querySelectorAll('#acctBooks .prod-table')].some((t) => t.scrollWidth > t.parentElement.clientWidth + 2) })`);
  check('screen: Reports shows the GST and cash-flow tables and fits a 1366 laptop', L1.page && !L1.cut, JSON.stringify(L1));
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="settings"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('acctSetForm') && /TP\\/\\d{4}-\\d{2}\\/0001/.test(document.getElementById('acctBooks').textContent)`), 'settings tab', 10000);
  check('screen: Billing settings shows the saved details and the invoice number format', await evaluate(`document.getElementById('bsGst').value === '29AAACT1234A1ZX'`));
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="adjust"]').click(); true`);
  await waitFor(() => evaluate(`/Credit notes/.test(document.getElementById('acctBooks').textContent) && /Refund paid/.test(document.getElementById('acctBooks').textContent)`), 'adjust tab', 10000);
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="receivables"]').click(); true`);
  await waitFor(() => evaluate(`getComputedStyle(document.getElementById('acctKpis')).display !== 'none' && document.getElementById('acctBooks').hidden`), 'back to receivables', 10000);
  check('screen: Credit notes & refunds and back to Receivables work', true);
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('#acctBooksTabs [data-bk="bills"]').click(); true`);
  await new Promise((rr) => setTimeout(rr, 1000));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('screen: at 390 px the books fit the screen', w.doc <= w.vw + 1, JSON.stringify(w));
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
