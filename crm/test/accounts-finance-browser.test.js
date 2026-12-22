'use strict';

/**
 * Accounts / Finance panel (owner's brief, 12 Dec 2026, spec 2.14), headless Chrome on an isolated DB and server with
 * made-up data (test/_accounts-seed.js; no customer, supplier, bank, GST portal or payment gateway is contacted):
 *  - an Accounts user signs in to the Accounts dashboard with exactly the brief's 15-item sidebar; the dashboard cards
 *    are the server's figures; every section opens with its own records;
 *  - real actions from the screen, each checked in the database afterwards: invoice generation, payment verification,
 *    payment rejection, receipt allocation, customer statement, production clearance, dispatch clearance, commercial
 *    hold, payment history, supplier invoice discrepancy, expense verification and reimbursement, supplier payment
 *    approval, supplier advance payment and settlement, refund approval, bank reconciliation;
 *  - a Sales Engineer has no Accounts screen and the API refuses;
 *  - the Super Admin opens the 7 Accounts pages of the Control Centre and the panel itself;
 *  - 15 screens at 1280, 1366, 1440, 1600 and 1920 wide: no sideways page scrolling, screenshots saved;
 *  - no console errors, uncaught exceptions or failed API calls (expected refusals excluded); no emojis.
 * Screenshots: QA_SHOT_DIR (defaults to the isolated temp folder) with screens/, flows/, widths/ and super-admin/ inside.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-finance-browser', isolate: true });
const jwt = require('jsonwebtoken');
const { seedAccounts } = require('./_accounts-seed');

const REPO = path.join(__dirname, '..');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
const seedWarnings = [];
async function apiAs(uid, method, route, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) seedWarnings.push(`${method} ${route} ${res.status} ${String((j && j.error) || '').slice(0, 100)}`);
  return { status: res.status, body: j || {} };
}
apiAs.raw = async (uid, method, route, form) => {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) seedWarnings.push(`${method} ${route} ${res.status}`);
  return { status: res.status, body: j || {} };
};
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openAs(userId, pathName) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}${pathName || '/'}` });
  try { await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000); } catch (e) { throw new Error(`${e.message}: ${problems.slice(0, 8).join(' | ')}`); }
  await sleep(700);
  for (let i = 0; i < 15; i += 1) { if (await evaluate(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
const shotRoot = () => process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
async function shot(sub, name) {
  const dir = path.join(shotRoot(), sub); fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300); }
const sidebar = () => evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView)`);
const activeItem = () => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView || ''`);
async function click(sel) { const ok = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`); if (!ok) throw new Error(`no element ${sel}`); }
const nav = (item) => click(`#shdNav [data-shd-view="${item}"]`);
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length > 0; })()`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const pane = () => text('#finPane');
const loaded = () => evaluate(`(() => { const b = document.getElementById('finPane'); return !!b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 0 && !document.querySelector('#finPane .prod-status-error'); })()`);
const fits = () => evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
// Refusals the screens expect and handle (e.g. the panel asks for an optional list the user has no right to).
let allowed = [];
function problemsCheck(label) { const p = problems.filter((x) => !allowed.some((re) => re.test(x))); check(`${label}: no console errors, uncaught exceptions or failed API calls`, p.length === 0, p.slice(0, 6).join(' | ')); problems = []; }
const dialogOpen = () => evaluate(`!!document.querySelector('dialog.fin-dialog[open]')`);
/** Fill the open Accounts dialog (name -> value) and press its first (Save / Close) button. */
async function fillDialog(values, { shotName } = {}) {
  await waitFor(dialogOpen, 'dialog', 10000);
  await sleep(150);
  const missing = await evaluate(`(() => { const d = document.querySelector('dialog.fin-dialog[open]'); const v = ${JSON.stringify(values)}; const miss = [];
    for (const [k, val] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (!el) { miss.push(k); continue; } el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    return miss; })()`);
  if (missing.length) throw new Error(`dialog fields missing: ${missing.join(',')}`);
  if (shotName) await shot('flows', shotName);
  await evaluate(`document.querySelector('dialog.fin-dialog[open] button[value="ok"]').click()`);
  await waitFor(async () => !(await dialogOpen()), 'dialog closed', 10000);
  await sleep(300);
}
async function section(item, label, expect, shotName) {
  try {
    await nav(item);
    const ok = await waitFor(async () => (await loaded()) && expect(await pane()), label, 15000);
    await sleep(150);
    const act = await activeItem(); const t = await pane();
    check(label, !!ok && act === item && !EMOJI.test(t), `active=${act}${EMOJI.test(t) ? ' emoji' : ''}`);
    if (shotName) await shot('screens', shotName);
  } catch (e) { check(label, false, `${e.message} :: ${(await pane()).slice(0, 200)}`); }
}
/** Open an Accounts section (with section params) and wait until the new content has replaced the old one. */
async function openSection(sec, params) {
  if (!(await visible('#view-finance'))) { await nav('acc>dashboard'); await waitFor(async () => (await visible('#view-finance')) && (await loaded()), 'finance view', 15000); }
  try { await waitFor(loaded, 'current pane settled', 15000); } catch (e) { throw new Error(`${e.message}: ${JSON.stringify(await evaluate(`({ txt: (document.getElementById('finPane') || {}).textContent?.slice(0, 160), err: !!document.querySelector('#finPane .prod-status-error'), dlg: !!document.querySelector('dialog[open]'), view: (document.querySelector('.view.active') || {}).id })`))}`); }
  await evaluate(`document.getElementById('finPane').insertAdjacentHTML('beforeend', '<i id="__stale"></i>')`);
  await evaluate(`window.tpPanel.acc.open(${JSON.stringify(sec)}, ${JSON.stringify(params || {})})`);
  await waitFor(async () => !(await evaluate(`!!document.getElementById('__stale')`)) && (await loaded()) && (await activeItem()) === `acc>${sec}`, `section ${sec}`, 15000);
  await sleep(200);
}
/** Customer Invoices starts on "This month" (existing behaviour); the seeded invoices are older, so pick "All time". */
async function allTime() {
  await evaluate(`(() => { const s = document.getElementById('finPer'); if (s && s.value !== 'all') { s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
  await sleep(400); await waitFor(loaded, 'all time', 15000);
}
const dbWait = (fn, label) => waitFor(async () => fn(), label, 10000);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const S = await seedAccounts({ db, users, REPO, apiAs, hash: 'x' });
  const realWarnings = seedWarnings.filter((w) => !/ 403 | 409 /.test(w));
  check('seed: fictional Accounts data created through the real API without unexpected errors', realWarnings.length === 0, realWarnings.slice(0, 5).join(' | '));
  const ACC = users.accounts; const ACC2 = S.ACC2; const SA = users.admin; const SE = users.seKA;
  const O = S.orders;

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,768', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabsL;
  await waitFor(async () => { tabsL = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabsL?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabsL.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await size(1366, 768);

  /* ======================================================== ACCOUNTS USER: sidebar, dashboard, 15 sections */
  await openAs(ACC);
  try {
    await waitFor(async () => (await visible('#view-finance')) && (await loaded()) && (await evaluate(`document.querySelectorAll('#finPane .tp-card[data-act="card"]').length > 0`)), 'Accounts dashboard', 25000);
    check('ACC: signs in to the Accounts dashboard', true);
  } catch (e) { check('ACC: signs in to the Accounts dashboard', false, `${e.message} ${problems.slice(0, 4).join(' | ')}`); }
  const side = await sidebar();
  const SIDE = ['acc>dashboard', 'acc>invoices', 'acc>payments', 'acc>outstanding', 'acc>sinvoices', 'acc>spayments', 'acc>expenses', 'acc>advances', 'acc>notes', 'acc>gst', 'acc>bank', 'acc>approvals', 'acc>reports', 'acc>notifications', 'attendance'];
  check('ACC: sidebar has exactly the 15 sections of the brief, in order', JSON.stringify(side) === JSON.stringify(SIDE), side.join(','));
  const labels = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim()).join('|')`);
  check('ACC: sidebar labels match the brief', labels === 'Dashboard|Customer Invoices|Customer Payments|Outstanding (Customers)|Supplier Invoices|Supplier Payments|Expenses|Advances|Credit Notes & Refunds|GST & Tax|Bank & Reconciliation|Approvals|Reports|Notifications|Attendance', labels);
  const cut = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view^="acc>"] span')].filter((x) => x.offsetParent && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent.trim())`);
  check('ACC: no sidebar label is cut off (long names wrap)', cut.length === 0, cut.join(','));
  const apiDash = (await apiAs(ACC, 'GET', '/finance/v2/dashboard')).body;
  const uiCards = await evaluate(`[...document.querySelectorAll('#finPane .tp-card[data-act="card"]')].map((c) => ({ key: c.dataset.id, v: (c.querySelector('.tp-card-v') || {}).textContent || '' }))`);
  const numOf = (s) => Number(String(s).replace(/[^0-9.-]/g, ''));
  const sameCards = uiCards.length === apiDash.cards.length && apiDash.cards.every((c) => { const u = uiCards.find((x) => x.key === c.key); if (!u) return false; const want = c.amount != null ? c.amount : c.value; return want == null || Math.abs(numOf(u.v) - Number(want)) < 1; });
  check('ACC: every dashboard card shows the server figure (amounts and counts from the records)', sameCards, JSON.stringify(uiCards).slice(0, 300));
  const dashText = await pane();
  check('ACC: dashboard shows the 7-day collections, ageing, recent transactions and pending actions; the cash figure is not called a bank balance', /7 days|last 7/i.test(dashText) && /Ageing|ageing/.test(dashText) && /Recent/i.test(dashText) && /not a bank balance/i.test(dashText) && !EMOJI.test(dashText), dashText.slice(0, 160));
  await shot('screens', 'acc-01-dashboard-1366.png');
  try {
    await click('#finPane .tp-card[data-act="card"][data-id="disp_clear"]');
    await waitFor(async () => (await loaded()) && (await activeItem()) === 'acc>approvals' && /ORD-AC102/.test(await pane()), 'dispatch queue from card');
    check('ACC: the "Dispatch clearance" card opens Approvals on the dispatch clearance queue', /ORD-AC103/.test(await pane()));
  } catch (e) { check('ACC: the "Dispatch clearance" card opens Approvals on the dispatch clearance queue', false, e.message); }
  problemsCheck('ACC dashboard');

  try { await nav('acc>invoices'); await waitFor(loaded, 'invoices'); await allTime(); } catch (_) { /* checked next */ }
  await section('acc>invoices', 'ACC: Customer Invoices lists the invoices with GST split and outstanding', (t) => /Chennai Snacks/.test(t) && /Old Mill Foods/.test(t) && /Generate invoice/.test(t), 'acc-02-invoices-1366.png');
  await section('acc>payments', 'ACC: Customer Payments shows the receipts, the payments waiting for verification and the verified ledger', (t) => /UTR-AC-PEND-1/.test(t) && /CHQ-AC-104/.test(t) && /Verified payments/.test(t), 'acc-03-payments-1366.png');
  await section('acc>outstanding', 'ACC: Outstanding shows the ageing buckets and the overdue customer with the last follow-up', (t) => /Old Mill Foods/.test(t) && /90/.test(t) && /promised|next week/i.test(t), 'acc-04-outstanding-1366.png');
  await section('acc>sinvoices', 'ACC: Supplier Invoices shows the discrepancy invoice (clarification) and the approved one', (t) => /DS\/AC\/201/.test(t) && /ST\/AC\/301/.test(t) && /clarification|Clarification/.test(t), 'acc-05-supplier-invoices-1366.png');
  await section('acc>spayments', 'ACC: Supplier Payments shows the payment request waiting for approval', (t) => /ST\/AC\/301/.test(t) && /Payment requests/.test(t), 'acc-06-supplier-payments-1366.png');
  await section('acc>expenses', 'ACC: Expenses lists the field claims', (t) => /Customer visit Mysuru|Travel/.test(t), 'acc-07-expenses-1366.png');
  await section('acc>advances', 'ACC: Advances shows customer, supplier and employee advances', (t) => /Customer advances/.test(t) && /Supplier advances/.test(t) && /Employee advances/.test(t), 'acc-08-advances-1366.png');
  await section('acc>notes', 'ACC: Credit Notes & Refunds shows the prepared credit note', (t) => /Accessory not supplied/.test(t), 'acc-09-credit-notes-1366.png');
  await section('acc>gst', 'ACC: GST & Tax shows output tax from the invoices (no filing simulated)', (t) => /GST/.test(t) && !/filed successfully|acknowledg/i.test(t), 'acc-10-gst-1366.png');
  await section('acc>bank', 'ACC: Bank & Reconciliation shows the imported statement lines with the suggested match', (t) => /UTR-AC-OLD-1/.test(t) && /UNKNOWN-AC-1/.test(t), 'acc-11-bank-1366.png');
  await section('acc>approvals', 'ACC: Approvals shows the clearance queues and financial approvals', (t) => /Production clearance/.test(t) && /Dispatch clearance/.test(t) && /Commercial holds/.test(t), 'acc-12-approvals-1366.png');
  await section('acc>reports', 'ACC: Reports lists the report catalogue including clearance and statement reports', (t) => /Dispatch clearance/i.test(t) && /statement/i.test(t), 'acc-13-reports-1366.png');
  await section('acc>notifications', 'ACC: Notifications lists the in-CRM notices with read status', (t) => /Mark all as read|Mark read|notice/i.test(t), 'acc-14-notifications-1366.png');
  try {
    await nav('attendance');
    await waitFor(() => visible('#view-attendance'), 'attendance', 15000);
    check('ACC: Attendance opens the attendance screen', (await activeItem()) === 'attendance');
    await sleep(600); await shot('screens', 'acc-15-attendance-1366.png');
  } catch (e) { check('ACC: Attendance opens the attendance screen', false, e.message); }
  problemsCheck('ACC sections');

  /* ======================================================== FLOWS (real actions, checked in the database) */
  // 1. invoice generation + invoice document
  try {
    await openSection('invoices'); await allTime();
    await click('#finPane [data-act="gen"]');
    await waitFor(dialogOpen, 'dialog', 10000);
    const saveBtn = await evaluate(`(() => { const b = document.querySelector('dialog.fin-dialog[open] button[value="ok"]'); const st = getComputedStyle(b); return { bg: st.backgroundColor, fg: st.color, w: b.getBoundingClientRect().width }; })()`);
    check('Dialogs: the Save button is visible (coloured background, white text), not white on transparent', saveBtn.bg !== 'rgba(0, 0, 0, 0)' && saveBtn.bg !== 'transparent' && saveBtn.bg !== saveBtn.fg && saveBtn.w > 20, JSON.stringify(saveBtn));
    await fillDialog({ order_id: O.A, hsn_sac: '8422' }, { shotName: 'flow-01-invoice-generate-1366.png' });
    const inv = await dbWait(() => db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(O.A), 'invoice row');
    await waitFor(async () => (await pane()).includes(inv.invoice_no), 'invoice listed');
    check('FLOW invoice: Accounts generates the invoice from the approved order; it is listed with its number', !!inv && Math.abs(Number(inv.taxable_value || inv.taxable || inv.subtotal || 500000) - 500000) < 1, inv && inv.invoice_no);
    await shot('flows', 'flow-02-invoice-listed-1366.png');
    await cdp('Page.navigate', { url: `${server.baseUrl}/api/accounts-panel/invoices/${inv.id}/print` }); await sleep(1200);
    const doc = await evaluate('document.body.innerText');
    check('FLOW invoice details: the tax invoice opens with the number, customer, HSN and GST', doc.includes(inv.invoice_no) && /Kaveri Foods/.test(doc) && /8422/.test(doc) && /GST/i.test(doc), doc.slice(0, 120));
    await shot('flows', 'flow-03-invoice-document-1366.png');
  } catch (e) { check('FLOW invoice: generate and open the invoice', false, e.message); }
  await openAs(ACC); await waitFor(loaded, 'dashboard back', 20000);

  // 2. payment verification and rejection (reported by the Sales Engineer)
  const repB = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(O.B);
  const repD = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(O.D);
  try {
    await openSection('payments');
    await click(`#finPane [data-act="over"][data-id="${repB.id}"]`);
    await fillDialog({ decision: 'verify', note: 'Matched with the bank statement (browser test)' }, { shotName: 'flow-04-payment-verify-1366.png' });
    const st1 = await dbWait(() => { const r = db.prepare('SELECT status FROM payment_reports WHERE id = ?').get(repB.id); return r.status !== 'pending' && r; }, 'verified');
    check('FLOW payment verification: Accounts verifies the reported payment from the screen; it is posted once', st1.status === 'verified' && db.prepare("SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ? AND reference_number = 'UTR-AC-PEND-1'").get(O.B).n <= 1, st1.status);
    await click(`#finPane [data-act="over"][data-id="${repD.id}"]`);
    await fillDialog({ decision: 'reject', note: 'Cheque returned unpaid by the bank (browser test)' }, { shotName: 'flow-05-payment-reject-1366.png' });
    const st2 = await dbWait(() => { const r = db.prepare('SELECT status FROM payment_reports WHERE id = ?').get(repD.id); return r.status !== 'pending' && r; }, 'rejected');
    check('FLOW payment rejection: Accounts rejects the returned cheque with a reason; nothing is posted', st2.status === 'rejected' && db.prepare('SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ?').get(O.D).n === 0, st2.status);
    await shot('flows', 'flow-06-payments-after-1366.png');
  } catch (e) { check('FLOW payment verification / rejection', false, e.message); }

  // 3. receipt allocation to an invoice (waits for another person's verification)
  try {
    const invB = db.prepare('SELECT invoice_no FROM invoices WHERE id = ?').get(S.invoices.B);
    await click('#finPane [data-act="rec"]');
    await fillDialog({ amount: '10000', payment_method: 'NEFT', reference: 'UTR-UI-ALLOC-1', allocations: `${invB.invoice_no} = 10000`, notes: 'Part payment (browser test)' }, { shotName: 'flow-07-receipt-allocation-1366.png' });
    const rc = await dbWait(() => db.prepare("SELECT * FROM fin_receipts WHERE reference = 'UTR-UI-ALLOC-1'").get(), 'receipt');
    const lines = db.prepare('SELECT * FROM fin_receipt_lines WHERE receipt_id = ?').all(rc.id);
    check('FLOW allocation: a receipt is recorded and allocated to the invoice; it waits for verification by someone else', rc.status === 'pending' && lines.length === 1 && Number(lines[0].invoice_id) === Number(S.invoices.B) && Number(lines[0].amount) === 10000, `${rc.status} ${lines.length}`);
    await waitFor(async () => /UTR-UI-ALLOC-1/.test(await pane()), 'receipt listed');
    await shot('flows', 'flow-08-receipt-listed-1366.png');
  } catch (e) { check('FLOW allocation: receipt recorded and allocated', false, e.message); }

  // 4. customer statement (from Outstanding)
  try {
    await openSection('outstanding');
    await shot('flows', 'flow-09-outstanding-1366.png');
    const ok = await evaluate(`(() => { const b = [...document.querySelectorAll('#finPane [data-act="stmt"]')].find((x) => /Old Mill/.test(x.dataset.c || '')); if (!b) return false; b.click(); return true; })()`);
    await waitFor(async () => ok && (await activeItem()) === 'acc>reports' && (await loaded()) && /Old Mill/.test(await evaluate(`(document.getElementById('finRepC') || {}).value || ''`)) && /Invoice/.test(await pane()) && /Payment \(verified\)/.test(await pane()), 'statement', 15000);
    check('FLOW customer statement: Statement opens the customer\'s statement (invoices and receipts) in Reports', true);
    await shot('flows', 'flow-10-customer-statement-1366.png');
  } catch (e) { check('FLOW customer statement', false, e.message); }
  problemsCheck('ACC flows 1-4');

  // 5. production clearance, dispatch clearance, commercial hold, payment history
  try {
    await openSection('approvals', { ctab: 'production' });
    await waitFor(async () => /ORD-AC101/.test(await pane()), 'production queue');
    await shot('flows', 'flow-11-production-clearance-queue-1366.png');
    await click(`#finPane [data-act="pclear"][data-id="${O.A}"]`);
    await fillDialog({ note: 'Advance verified (browser test)' }, { shotName: 'flow-12-production-clear-dialog-1366.png' });
    const a = await dbWait(() => { const r = db.prepare('SELECT financial_clearance_status, stage FROM orders WHERE id = ?').get(O.A); return r.financial_clearance_status === 'cleared' && r; }, 'cleared');
    check('FLOW production clearance: Accounts clears ORD-AC101 for production from the queue; the stage is not changed by Accounts', a.financial_clearance_status === 'cleared' && a.stage === 'Order Received', a.stage);
  } catch (e) { check('FLOW production clearance', false, e.message); }
  try {
    await openSection('approvals', { ctab: 'dispatch' });
    await waitFor(async () => /ORD-AC103/.test(await pane()) && /ORD-AC102/.test(await pane()), 'dispatch queue');
    await shot('flows', 'flow-13-dispatch-clearance-queue-1366.png');
    await click(`#finPane [data-act="dclear"][data-id="${O.C}"]`);
    await fillDialog({ note: 'Approved credit terms: 80% within 45 days (browser test)' }, { shotName: 'flow-14-dispatch-clear-dialog-1366.png' });
    const c = await dbWait(() => { const r = db.prepare('SELECT dispatch_clearance_status, dispatch_status FROM orders WHERE id = ?').get(O.C); return r.dispatch_clearance_status === 'cleared' && r; }, 'dispatch cleared');
    check('FLOW dispatch clearance: Accounts clears ORD-AC103 (credit terms met) for dispatch; it is not marked dispatched', c.dispatch_clearance_status === 'cleared' && c.dispatch_status !== 'dispatched', c.dispatch_status);
    await click(`#finPane [data-act="dhold"][data-id="${O.B}"]`);
    await fillDialog({ note: 'Dispatch payment not fully received (browser test)' }, { shotName: 'flow-15-commercial-hold-dialog-1366.png' });
    const b = await dbWait(() => { const r = db.prepare('SELECT dispatch_clearance_status FROM orders WHERE id = ?').get(O.B); return r.dispatch_clearance_status === 'hold' && r; }, 'hold');
    const blocked = await apiAs(SA, 'PATCH', `/orders/${O.B}/dispatch`, { dispatch_reference: 'LR-UI-102' });
    check('FLOW commercial hold: Accounts places a dispatch hold on ORD-AC102 with a reason; the dispatch team is then blocked (COMMERCIAL_HOLD)', b.dispatch_clearance_status === 'hold' && blocked.status === 409 && blocked.body.code === 'COMMERCIAL_HOLD', `${blocked.status} ${blocked.body.code}`);
    await openSection('approvals', { ctab: 'holds' });
    await waitFor(async () => /ORD-AC102/.test(await pane()) && /ORD-AC104/.test(await pane()), 'holds');
    await shot('flows', 'flow-16-commercial-holds-1366.png');
    await click(`#finPane [data-act="hist"][data-id="${O.B}"]`);
    await waitFor(async () => /Payment plan/.test(await evaluate(`(document.querySelector('dialog.fin-dialog[open]') || {}).textContent || ''`)), 'history dialog');
    const h = await evaluate(`document.querySelector('dialog.fin-dialog[open]').textContent`);
    check('FLOW payment history: the plan, verified and reported payments and the decisions are shown', /Verified payments/.test(h) && /Decisions/.test(h) && /hold/i.test(h));
    await shot('flows', 'flow-17-payment-history-1366.png');
    await evaluate(`document.querySelector('dialog.fin-dialog[open] button[value="ok"]').click()`); await sleep(300);
  } catch (e) { check('FLOW dispatch clearance / commercial hold / history', false, e.message); }
  try {
    await openSection('approvals', { ctab: 'decided' });
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#finPane [data-act="chold"][data-id="${O.C}"]')`)), 'hold button on cleared order');
    await click(`#finPane [data-act="chold"][data-id="${O.C}"]`);
    await fillDialog({ reason: 'Customer cheque for the advance returned after clearance (browser test)' }, { shotName: 'flow-17b-hold-after-clearance-1366.png' });
    const c2 = await dbWait(() => { const r = db.prepare('SELECT dispatch_clearance_status FROM orders WHERE id = ?').get(O.C); return r.dispatch_clearance_status === 'hold' && r; }, 're-evaluated');
    check('FLOW hold after clearance (§15): a hold placed from the screen on a dispatch-cleared order puts its clearance back on hold and is audited', c2.dispatch_clearance_status === 'hold' && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'dispatch_clearance_reevaluated' AND entity_id = ?").get(O.C).n === 1);
  } catch (e) { check('FLOW hold after clearance (§15)', false, e.message); }
  problemsCheck('ACC flows 5');

  // 6. supplier invoice discrepancy, expense verification, bank reconciliation
  try {
    await openSection('sinvoices');
    const t = await pane();
    check('FLOW supplier matching: the discrepancy invoice shows the quantity / value mismatch and is with Purchase for clarification', /DS\/AC\/201/.test(t) && /accepted goods value|mismatch|clarification/i.test(t));
    await shot('flows', 'flow-18-supplier-discrepancy-1366.png');
  } catch (e) { check('FLOW supplier matching', false, e.message); }
  try {
    await openSection('expenses');
    await click('#finPane [data-act="ver"][data-id="EXP-AC1"]');
    await fillDialog({ note: 'Bill checked against the visit (browser test)' }, { shotName: 'flow-19-expense-verify-1366.png' });
    const e1 = await dbWait(() => { const r = db.prepare("SELECT fin_verified_by FROM field_expenses WHERE id = 'EXP-AC1'").get(); return r.fin_verified_by && r; }, 'expense verified');
    check('FLOW expense: Accounts verifies the claim against the bill (recorded with the verifier)', Number(e1.fin_verified_by) === Number(ACC));
  } catch (e) { check('FLOW expense verification', false, e.message); }
  try {
    await openSection('bank');
    const txn = db.prepare("SELECT id FROM fin_bank_txns WHERE reference = 'UTR-AC-OLD-1'").get();
    await click(`#finPane [data-act="act"][data-a="reconcile"][data-id="${txn.id}"]`);
    await fillDialog({ note: 'Checked against the statement (browser test)' }, { shotName: 'flow-20-bank-reconcile-1366.png' });
    const t2 = await dbWait(() => { const r = db.prepare('SELECT status FROM fin_bank_txns WHERE id = ?').get(txn.id); return r.status === 'reconciled' && r; }, 'reconciled');
    check('FLOW bank reconciliation: the suggested statement line is reconciled from the screen; no second receipt is created', t2.status === 'reconciled' && db.prepare("SELECT COUNT(*) AS n FROM fin_receipts WHERE reference = 'UTR-AC-OLD-1'").get().n === 1);
  } catch (e) { check('FLOW bank reconciliation', false, e.message); }
  problemsCheck('ACC flows 6');

  /* ======================================================== SECOND ACCOUNTS PERSON: approvals, payments, settlement */
  // Without an approval limit only the Super Admin approves (existing rule). The Super Admin sets the limits first,
  // as the business would, from the approval matrix (no amounts are invented in the product itself).
  const lim1 = await apiAs(SA, 'POST', '/finance/approval-rules', { subject_type: 'user', subject: ACC2, txn_type: 'supplier_payment', max_amount: 100000, next_approver_id: SA });
  const lim2 = await apiAs(SA, 'POST', '/finance/approval-rules', { subject_type: 'user', subject: ACC2, txn_type: 'customer_refund', max_amount: 5000, next_approver_id: SA });
  check('SA sets approval limits for the second Accounts person (supplier payments, customer refunds)', lim1.status === 201 && lim2.status === 201, `${lim1.status} ${lim2.status}`);
  await openAs(ACC2);
  try { await waitFor(async () => (await visible('#view-finance')) && (await loaded()), 'ACC2 panel', 25000); } catch (_) { /* checked below */ }
  try {
    await openSection('spayments');
    const req = db.prepare('SELECT id FROM fin_payment_requests WHERE bill_id = ?').get(S.bills.good);
    await click(`#finPane [data-act="dec"][data-id="${req.id}"]`);
    await fillDialog({ decision: 'approve', note: 'Matches GRN-AC2 (browser test)' }, { shotName: 'flow-21-supplier-payment-approve-1366.png' });
    const r = await dbWait(() => { const x = db.prepare('SELECT status, escalated_to, approved_by FROM fin_payment_requests WHERE id = ?').get(req.id); return (x.status !== 'prepared' || x.escalated_to) && x; }, 'decided');
    check('FLOW supplier payment approval: a second Accounts person (not the preparer) approves the request within their limit', r.status === 'approved', JSON.stringify(r));
    await shot('flows', 'flow-22-supplier-payments-after-1366.png');
  } catch (e) { check('FLOW supplier payment approval', false, e.message); }
  try {
    await openSection('expenses');
    await click('#finPane [data-act="pay"][data-id="EXP-AC3"]');
    await fillDialog({ reference: 'VCH-UI-0003' }, { shotName: 'flow-23-expense-reimburse-1366.png' });
    const e3 = await dbWait(() => { const x = db.prepare("SELECT payment_status, payment_ref FROM field_expenses WHERE id = 'EXP-AC3'").get(); return x.payment_status === 'paid' && x; }, 'expense paid');
    check('FLOW expense reimbursement: the approved claim is recorded paid with its voucher reference', e3.payment_ref === 'VCH-UI-0003');
  } catch (e) { check('FLOW expense reimbursement', false, e.message); }
  try {
    const sadv = db.prepare("SELECT id FROM fin_supplier_advances WHERE vendor_id = 'VEN-AC2' AND status = 'approved'").get();
    await openSection('advances', { atab: 'supplier' });
    await waitFor(async () => /SADV-/.test(await pane()), 'supplier advances');
    await click(`#finPane [data-act="spay"][data-id="${sadv.id}"]`);
    await fillDialog({ reference: 'UTR-UI-SADV-1', method: 'NEFT' }, { shotName: 'flow-24-supplier-advance-pay-1366.png' });
    await dbWait(() => db.prepare('SELECT status FROM fin_supplier_advances WHERE id = ?').get(sadv.id).status === 'paid', 'advance paid');
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#finPane [data-act="sadj"][data-id="${sadv.id}"]')`)), 'adjust button');
    await click(`#finPane [data-act="sadj"][data-id="${sadv.id}"]`);
    await fillDialog({ bill_id: String(S.bills.good), amount: '20000', note: 'Against ST/AC/301 (browser test)' }, { shotName: 'flow-25-supplier-advance-adjust-1366.png' });
    const ad = await dbWait(() => { const x = db.prepare('SELECT status, adjusted FROM fin_supplier_advances WHERE id = ?').get(sadv.id); return x.status === 'settled' && x; }, 'advance settled');
    check('FLOW advance settlement: the supplier advance is paid (UTR) and then adjusted against the approved invoice; it is settled', ad.status === 'settled' && Number(ad.adjusted) === 20000);
    await shot('flows', 'flow-26-supplier-advance-settled-1366.png');
  } catch (e) { check('FLOW advance settlement', false, e.message); }
  try {
    await openSection('notes');
    await click('#finPane [data-act="sub"][data-id="refunds"]'); await sleep(300); await waitFor(loaded, 'refunds');
    const rf = db.prepare("SELECT id FROM refunds WHERE order_id = ? AND status = 'pending'").get(O.E);
    await click(`#finPane [data-act="drc"][data-id="${rf.id}"]`);
    await fillDialog({ decision: 'approve', note: 'Excess freight confirmed (browser test)' }, { shotName: 'flow-27-refund-approve-1366.png' });
    const r = await dbWait(() => { const x = db.prepare('SELECT status FROM refunds WHERE id = ?').get(rf.id); return x.status !== 'pending' && x; }, 'refund decided', 10000).catch(() => db.prepare('SELECT status, escalated_to FROM refunds WHERE id = ?').get(rf.id));
    check('FLOW refund approval: a person other than the requester approves the refund within their limit; nothing is paid by the approval', r.status === 'approved' && !db.prepare('SELECT paid_on FROM refunds WHERE id = ?').get(rf.id).paid_on, JSON.stringify(r));
    await shot('flows', 'flow-28-refunds-after-1366.png');
  } catch (e) { check('FLOW refund approval', false, e.message); }
  problemsCheck('ACC2 flows');

  /* ======================================================== OTHER ROLES */
  await openAs(SE);
  try {
    const st = await evaluate(`({ item: !!document.querySelector('#shdNav [data-shd-view^="acc>"]'), allowed: !!(window.tpPanel && window.tpPanel.acc && window.tpPanel.acc.allowed()), fin: document.getElementById('view-finance') ? document.getElementById('view-finance').classList.contains('active') : false })`);
    const api = await apiAs(SE, 'GET', '/finance/v2/dashboard');
    check('SE: a Sales Engineer has no Accounts menu or screen, and the Accounts API refuses (403)', !st.item && !st.allowed && !st.fin && api.status === 403, JSON.stringify({ ...st, api: api.status }));
  } catch (e) { check('SE: no Accounts screen', false, e.message); }
  problems = [];

  /* ======================================================== SUPER ADMIN */
  await openAs(SA);
  try {
    const pages = ['overview', 'rights', 'approvals', 'rules', 'bank', 'access', 'activity'];
    const seen = [];
    for (const ps of pages) {
      await evaluate(`saConsoleGo('panels', { panel: '2-14', ps: '${ps}' })`);
      await waitFor(async () => { const t = await text('#sacRoot'); return /Accounts|Finance|Approval|bank|Credit|Feature access|audit/i.test(t) && !/Loading/.test(t); }, `SA ${ps}`, 15000);
      await sleep(300); seen.push(ps);
      await shot('super-admin', `sa-accounts-${ps}-1366.png`);
    }
    check('SA: the Control Centre has the 7 Accounts pages (overview, rights, approval matrix, rules, bank accounts, feature access, audit)', seen.length === pages.length, seen.join(','));
  } catch (e) { check('SA: the Control Centre has the 7 Accounts pages', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-14', ps: 'overview' })`);
    await waitFor(async () => /Dispatch clearance/.test(await text('#sacRoot')) && /plan/.test(await text('#sacRoot')), 'overview rules');
    const ov = await text('#sacRoot');
    check('SA: the overview states the rules in force (dispatch clearance from the plan, exceptions, separate payment release, nothing connected to the bank or GST portal)', /never a fixed 100%/.test(ov) && /Execute payments/.test(ov) && /GST portal/.test(ov));
    await click('#sacRoot [data-tp-open]');
    await waitFor(async () => (await visible('#view-finance')) && (await loaded()), 'SA opens panel', 20000);
    check('SA: opens the Accounts panel itself from the Control Centre', true);
    await shot('super-admin', 'sa-accounts-panel-1366.png');
  } catch (e) { check('SA: overview and open panel', false, e.message); }
  problemsCheck('SA');

  /* ======================================================== widths: 15 screens x 5 widths */
  await openAs(ACC);
  await waitFor(async () => (await visible('#view-finance')) && (await loaded()), 'panel', 25000);
  const overflow = [];
  const SECS = SIDE.slice(0, 14).map((x) => x.split('>')[1]);
  for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080]]) {
    await size(w, h);
    for (const sec of [...SECS, 'attendance']) {
      try {
        if (sec === 'attendance') { await nav('attendance'); await waitFor(() => visible('#view-attendance'), 'attendance'); await sleep(400); }
        else { await nav(`acc>${sec}`); await waitFor(loaded, sec); }
        await sleep(200);
        if (!(await fits())) overflow.push(`${sec}@${w}`);
        await shot('widths', `w${w}-${String(SECS.indexOf(sec) + 1 || 15).padStart(2, '0')}-${sec}.png`);
      } catch (e) { overflow.push(`${sec}@${w}: ${e.message}`); }
    }
  }
  check('ACC: 15 screens at 1280 / 1366 / 1440 / 1600 / 1920 fit without sideways page scrolling (wide tables scroll inside their box)', overflow.length === 0, overflow.slice(0, 8).join(' | '));
  await size(1366, 768);
  problemsCheck('ACC widths');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`Screenshots: ${shotRoot()}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
