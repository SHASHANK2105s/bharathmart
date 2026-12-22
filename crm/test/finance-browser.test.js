'use strict';

/**
 * Accounts / Finance panel, spec 2.14 (isolated DB / server, sample data), headless Chrome.
 * Accounts lands on the Finance panel (16 cards, 14 tabs, first in the menu; the old Payments screen stays); generates an
 * invoice and records a receipt through the dialogs; a second Accounts user verifies it and the balance changes; a card
 * opens its records; supplier invoice recorded and verified; no bank-account button without the bank right; every tab
 * loads without an error; XSS-safe; no console errors; fits 390 px; Sales users get no Finance menu; the Super Admin opens
 * it from More modules and adds an approval rule in Settings.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'finance-browser', isolate: true });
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

const fill = (vals) => evaluate(`(() => { const d = document.querySelector('dialog.fin-dialog[open]'); if (!d) return false; const v = ${JSON.stringify(vals)}; for (const [k, x] of Object.entries(v)) { const el = d.querySelector('[name="' + k + '"]'); if (!el) return 'missing ' + k; el.value = x; } d.querySelector('button[value="ok"]').click(); return true; })()`);
const dialogOpen = () => evaluate(`!!document.querySelector('dialog.fin-dialog[open]')`);

async function run() {
  const now = Date.now(); const DAY = 86400000; const SA = users.admin; const ACC = users.accounts; const SE = users.rajesh;
  const day = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
  const ACC2 = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES ('Screen Verifier','fv@t.test','x','staff','accounts','all_india','Karnataka','Karnataka',1,0,?,'Active')").run(now).lastInsertRowid;
  require('../services/accounts-books').ensureSchema(); require('../services/purchase-panel').ensureSchema(); require('../services/collections').ensureSchema();
  db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('billing_company', ?, ?)").run(JSON.stringify({ legal_name: 'Technopac Test Pvt Ltd', gstin: '29AAACT1234A1ZX', address: 'Plot 12, Peenya Industrial Area', city: 'Bengaluru', state: 'Karnataka', pincode: '560058', invoice_prefix: 'TP' }), now);
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES (?,?,?,?,?,?,?, 'Website', 'VFFS', 'won', ?, ?)");
  L.run('ENQ-FB1', 'Ravi', 'Kaveri Foods', '9845500921', 'Karnataka', 'Bengaluru', 'Bengaluru', SE, now - 30 * DAY);
  L.run('ENQ-FB2', 'Asha', '<img src=x onerror="window.__xss=1">', '9845500922', 'Karnataka', 'Mysuru', 'Mysuru', SE, now - 30 * DAY);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, net_amount, gst_pct, gst_amount, total_amount) VALUES (?,?,?,?,?,'confirmed',?,?,?,?)");
  O.run('ORD-FB1', 'ENQ-FB1', 'VFFS 300', '590000', now - 10 * DAY, 500000, 18, 90000, 590000);
  O.run('ORD-FB2', 'ENQ-FB2', 'Sealer', '118000', now - 10 * DAY, 100000, 18, 18000, 118000);
  db.prepare("INSERT INTO vendors (id, name, state, status, created_at) VALUES ('VEN-FB1', 'Drive Systems', 'Karnataka', 'active', ?)").run(now);
  db.prepare("INSERT INTO purchase_orders (id, vendor_id, status, created_by, created_at) VALUES ('PO-FB1','VEN-FB1','received',?,?)").run(SA, now);
  db.prepare("INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price, received_qty, accepted_qty) VALUES ('PO-FB1','Motor',2,'nos',10000,2,2)").run();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // the second invoice exists already (escaped customer name)
  const pre = await json('POST', '/api/finance/invoices', { order_id: 'ORD-FB2', hsn_sac: '8422' }, ACC);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const pane = () => evaluate(`document.getElementById('finPane').textContent`);
  const errBox = () => evaluate(`!!document.querySelector('#finPane .prod-status-error') || !document.getElementById('finErr').hidden`);
  // 13 Dec 2026 (Accounts brief, spec 2.14): Accounts users get the 15-item sidebar instead of the tab row and the
  // top card row; a section opens through window.tpPanel.acc. The checks below are unchanged; only the way to reach
  // each section changed. The Super Admin keeps the tab layout.
  const SEC = { dashboard: 'dashboard', invoices: 'invoices', receipts: 'payments', receivables: 'outstanding', bills: 'sinvoices', payments: 'spayments', expenses: 'expenses', advances: 'advances', adjustments: 'notes', gst: 'gst', bank: 'bank', approvals: 'approvals', reports: 'reports', notifications: 'notifications' };
  const go = async (tab) => {
    await evaluate(`document.getElementById('finPane').insertAdjacentHTML('beforeend', '<i id="__stale"></i>'); window.tpPanel.acc.open(${JSON.stringify(SEC[tab])}); true`);
    await waitFor(() => evaluate(`!document.getElementById('__stale') && !/^Loading…$/.test(document.getElementById('finPane').textContent.trim())`), `section ${tab}`, 15000);
  };

  await openAs(ACC);
  await waitFor(() => evaluate(`document.getElementById('view-finance')?.classList.contains('active') && document.querySelectorAll('#finPane .tp-card[data-act="card"]').length === 15`), 'finance panel', 25000);
  const info = await evaluate(`(() => { const nav = [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView); return { nav, title: document.getElementById('finTitle').textContent, doc: document.documentElement.scrollWidth, vw: window.innerWidth }; })()`);
  check('screen: Accounts lands on the Accounts dashboard (15 cards) with the 15-item Accounts sidebar; payment verification is in Customer Payments', pre.status === 201 && info.nav[0] === 'acc>dashboard' && info.nav.length === 15 && info.nav.includes('acc>payments') && /Dashboard/.test(info.title) && info.doc <= info.vw + 1, JSON.stringify(info));
  await shot('finance-1366.png');

  // generate an invoice through the dialog
  await go('invoices');
  await waitFor(() => evaluate(`!!document.querySelector('#finPane [data-act="gen"]')`), 'invoices tab', 15000);
  await evaluate(`document.querySelector('#finPane [data-act="gen"]').click(); true`);
  await waitFor(dialogOpen, 'invoice dialog', 5000);
  await fill({ order_id: 'ORD-FB1', hsn_sac: '8422', due_date: day(20) });
  await waitFor(() => !!db.prepare("SELECT id FROM invoices WHERE order_id = 'ORD-FB1'").get(), 'invoice created', 10000);
  await waitFor(async () => /Kaveri Foods/.test(await pane()), 'invoice listed', 10000);
  check('screen: an invoice is generated from the confirmed order through the dialog and listed with its GST split', /CGST/.test(await pane()) && !(await evaluate('window.__xss === 1')));

  // record a receipt
  const invNo = db.prepare("SELECT invoice_no FROM invoices WHERE order_id = 'ORD-FB1'").get().invoice_no;
  await go('receipts');
  await waitFor(() => evaluate(`!!document.querySelector('#finPane [data-act="rec"]')`), 'receipts tab', 15000);
  await evaluate(`document.querySelector('#finPane [data-act="rec"]').click(); true`);
  await waitFor(dialogOpen, 'receipt dialog', 5000);
  await fill({ amount: '100000', payment_method: 'NEFT', reference: 'UTR-SCREEN-1', allocations: `${invNo} = 100000` });
  await waitFor(() => !!db.prepare("SELECT id FROM fin_receipts WHERE reference = 'UTR-SCREEN-1'").get(), 'receipt saved', 10000);
  await waitFor(async () => /UTR-SCREEN-1/.test(await pane()), 'receipt listed', 10000);
  const selfBtn = await evaluate(`!!document.querySelector('#finPane [data-act="ver"]')`);
  check('screen: the receipt is recorded as pending; the recorder gets no Verify button', db.prepare("SELECT status FROM fin_receipts WHERE reference = 'UTR-SCREEN-1'").get().status === 'pending' && !selfBtn);

  // card opens records
  await go('dashboard');
  await evaluate(`document.querySelector('#finPane .tp-card[data-act="card"][data-id="outstanding"]').click(); true`);
  await waitFor(() => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView === 'acc>outstanding' && /Not due|Not yet due/.test(document.getElementById('finPane').textContent)`), 'card -> receivables', 10000);
  check('screen: a dashboard card opens its filtered records (receivables with ageing)', true);

  // supplier invoice
  await go('bills');
  await waitFor(() => evaluate(`!!document.querySelector('#finPane [data-act="add"]')`), 'bills tab', 15000);
  await evaluate(`document.querySelector('#finPane [data-act="add"]').click(); true`);
  await waitFor(dialogOpen, 'bill dialog', 5000);
  await fill({ vendor_id: 'VEN-FB1', bill_no: 'DS-SCR-1', po_id: 'PO-FB1', taxable: '20000', gst: '3600' });
  await waitFor(() => !!db.prepare("SELECT id FROM supplier_bills WHERE bill_no = 'DS-SCR-1'").get(), 'bill saved', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('#finPane [data-act="ver"]')`), 'verify button', 10000);
  await evaluate(`document.querySelector('#finPane [data-act="ver"]').click(); true`);
  await waitFor(dialogOpen, 'verify dialog', 5000);
  await fill({});
  await waitFor(() => db.prepare("SELECT verify_status FROM supplier_bills WHERE bill_no = 'DS-SCR-1'").get().verify_status === 'matched', 'bill matched', 10000);
  check('screen: a supplier invoice is recorded and verified against the PO (matched); Accounts gets no Decide button', !(await evaluate(`!!document.querySelector('#finPane [data-act="dec"]')`)));

  // every tab loads; bank without the bank right
  const tabKeys = Object.keys(SEC);
  const bad = [];
  for (const k of tabKeys) {
    await go(k);
    if (await errBox()) bad.push(k);
    if (k === 'bank') { const b = await evaluate(`({ add: !!document.querySelector('#finPane [data-act="acc"]') })`); if (b.add) bad.push('bank-add-visible'); }
    if (k === 'reports') { if (!(await evaluate(`!!document.querySelector('#finPane a[href*="/api/finance/reports/export"]')`))) bad.push('no-export-link'); }
  }
  check('screen: every section loads without an error; no bank-account button without the bank right; export link with the export right', bad.length === 0 && tabKeys.length === 14, JSON.stringify(bad));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await go('dashboard');
  await new Promise((r) => setTimeout(r, 600));
  const mob = await evaluate(`({ doc: document.documentElement.scrollWidth, vw: window.innerWidth })`);
  await shot('finance-390.png');
  check('screen: fits a 390 px phone without page-level horizontal scrolling', mob.doc <= mob.vw + 1, JSON.stringify(mob));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  check('screen: no console errors, uncaught exceptions or failed API calls for Accounts', problems.length === 0, problems.join(' | '));

  // second Accounts user verifies
  await openAs(ACC2);
  await waitFor(() => evaluate(`document.getElementById('view-finance')?.classList.contains('active') && document.querySelectorAll('#finPane .tp-card[data-act="card"]').length === 15`), 'finance panel acc2', 25000);
  await go('receipts');
  await waitFor(() => evaluate(`!!document.querySelector('#finPane [data-act="ver"]')`), 'verify button acc2', 15000);
  await evaluate(`document.querySelector('#finPane [data-act="ver"]').click(); true`);
  await waitFor(dialogOpen, 'verify receipt dialog', 5000);
  await fill({ decision: 'verify', note: 'Seen in statement' });
  await waitFor(() => db.prepare("SELECT status FROM fin_receipts WHERE reference = 'UTR-SCREEN-1'").get().status === 'verified', 'receipt verified', 10000);
  const out = (await json('GET', '/api/finance/invoices', null, ACC)).body.invoices.find((i) => i.order_id === 'ORD-FB1');
  check('screen: another Accounts user verifies the receipt; only then the outstanding balance drops', out.outstanding === 490000, String(out.outstanding));

  // Sales users get nothing
  await openAs(SE);
  const seNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('screen: Sales users get no Finance menu', !seNav.includes('finance'), JSON.stringify(seNav));

  // Super Admin
  await openAs(SA);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin opens a panel's own screen from Panel Control >
  // that panel > "Open the panel's own screen" (the old per-panel menu items are gone).
  // 13 Dec 2026: 2.14 now has its own Control Centre pages; the Overview page has "Open the Accounts panel".
  const opened = await evaluate(`(async () => { saConsoleGo('panels', { panel: '2-14', ps: 'overview' }); for (let i = 0; i < 100; i += 1) { const b = document.querySelector('#sacRoot [data-tp-open]'); if (b) { b.click(); return true; } await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
  await waitFor(() => evaluate(`document.getElementById('view-finance')?.classList.contains('active') && !!document.querySelector('#finTabs [data-tab="settings"]')`), 'super admin finance', 20000);
  await evaluate(`document.querySelector('#finTabs [data-tab="settings"]').click(); true`);
  await waitFor(() => evaluate(`/Approval matrix/.test(document.getElementById('finPane').textContent) && !!document.querySelector('#finPane [data-act="rule"]')`), 'settings', 15000);
  await evaluate(`document.querySelector('#finPane [data-act="rule"]').click(); true`);
  await waitFor(dialogOpen, 'rule dialog', 5000);
  await fill({ subject_type: 'user', subject: String(ACC2), txn_type: 'expense', max_amount: '5000' });
  try {
    await waitFor(() => !!db.prepare("SELECT id FROM fin_approval_rules WHERE subject = ? AND txn_type = 'expense'").get(String(ACC2)), 'rule saved', 10000);
  } catch (err) {
    const dialogState = await evaluate(`(() => { const d = document.querySelector('dialog.fin-dialog[open]'); return d ? Object.fromEntries([...d.querySelectorAll('[name]')].map((e) => [e.name, e.value])) : null; })()`).catch(() => null);
    throw new Error(`${err.message}; dialog: ${JSON.stringify(dialogState)}; browser errors: ${problems.join(' | ')}`);
  }
  check('screen: the Super Admin opens Finance from Control Centre > 2.14 and adds an approval limit in Settings', opened);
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
