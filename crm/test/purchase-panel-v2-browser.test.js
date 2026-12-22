'use strict';

/**
 * Purchase / Stores / Spare Parts panel (owner's brief, 12 Dec 2026, spec 2.13), headless Chrome on an isolated DB and
 * server with made-up data (nothing is e-mailed or sent to a supplier):
 *  - a Purchase user signs in to the panel dashboard (9 cards) with the 10-item sidebar of the brief;
 *  - every section opens with its own content; cards open their lists; PR / PO / GRN / item records open and go back;
 *  - a purchase request is raised and goods are received through the screens (forms, stock check, GRN);
 *  - /purchasing: Purchase staff get the panel, an Inside Sales user stays in their own panel (and the API refuses);
 *  - the Super Admin opens the Purchase pages of the Control Centre and the panel itself (section strip);
 *  - 16 screens at 1280, 1366, 1440, 1600 and 1920 wide: no sideways page scrolling, screenshots saved;
 *  - no console errors, uncaught exceptions or failed API calls.
 * Screenshots: QA_SHOT_DIR (defaults to the isolated temp folder).
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'purchase-panel-v2-browser', isolate: true });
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
async function apiAs(uid, method, route, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  return { status: res.status, body: j };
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
  const until = Date.now() + timeout; let last;
  while (Date.now() < until) { try { last = await fn(); if (last) return last; } catch (_) { /* retry */ } await new Promise((r) => setTimeout(r, 100)); }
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
const shotDir = () => process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
async function shot(name) {
  fs.mkdirSync(shotDir(), { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shotDir(), name), Buffer.from(data, 'base64'));
}
async function size(w, h) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(300); }
const sidebar = () => evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView)`);
const activeItem = () => evaluate(`(document.querySelector('#shdNav [data-shd-view].active') || {}).dataset?.shdView || ''`);
async function click(sel) { const ok = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`); if (!ok) throw new Error(`no element ${sel}`); }
const nav = (item) => click(`#shdNav [data-shd-view="${item}"]`);
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && s.visibility !== 'hidden' && e.getClientRects().length > 0; })()`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const body = () => text('#tpPup .tp-body');
const loaded = () => evaluate(`(() => { const b = document.querySelector('#tpPup .tp-body'); return !!b && !/Loading…/.test(b.textContent) && b.textContent.trim().length > 0; })()`);
const fits = () => evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1');
function problemsCheck(label) { const p = problems.slice(); check(`${label}: no console errors, uncaught exceptions or failed API calls`, p.length === 0, p.slice(0, 6).join(' | ')); }
async function section(item, label, expect, highlight) {
  try {
    await nav(item);
    const ok = await waitFor(async () => (await loaded()) && expect(await body()), label, 15000);
    await sleep(150);
    const act = await activeItem();
    check(label, !!ok && act === (highlight || item), `active=${act}`);
  } catch (e) { check(label, false, e.message); }
}
const clickText = (sel, re) => evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => ${re}.test(x.textContent)); if (!b) return false; b.click(); return true; })()`);
const setVal = (sel, v) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; if (e.type === 'checkbox') e.checked = !!${JSON.stringify(v)}; else e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',NULL,NULL,1,0,?)");
  const PUR1 = U.run('Stores Officer B', 'st1@pvb.test', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head B', 'st2@pvb.test', 'purchase_stores', now).lastInsertRowid;
  const IS = U.run('Inside Sales B', 'is@pvb.test', 'inside_sales', now).lastInsertRowid;
  const SA = users.admin; const SVC = users.serviceKA; const PROD = users.production; const SE = users.seKA;
  tb.checkInToday(db, [IS]);
  require('../services/machine-type').ensureColumn();
  require('../services/inventory').ensureSchema(); try { require('../services/rbac-discount-engine'); } catch (_) { /* columns */ }
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-PB','Buyer','PB Foods','9820000094','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-PB','ENQ-PB','VFFS machine','900000',?, 'confirmed','Production & Dispatch','in_progress','pending')").run(now);
  const P = db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, machine_compat, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
  P.run('SP-B1', 'Bearing 6205', 'SP-BRG-6205', 'Nos', 0, 5, 450, 120, 'Mechanical', 'spare', 'Main store', 'VFFS 300', now);
  P.run('SP-B2', 'Proximity sensor M12', 'SP-SNS-001', 'Nos', 0, 2, 2500, 900, 'Electrical', 'spare', 'Main store', 'VFFS 300, CSM', now);
  P.run('SP-B3', 'SS304 sheet 2 mm', 'RM-SS304-02', 'Sheets', 0, 10, 0, 2800, 'Raw material', 'material', 'Main store', '', now);
  P.run('SP-B4', 'Heater cartridge 300 W', 'SP-HTR-300', 'Nos', 0, 4, 800, 300, 'Electrical', 'spare', 'Main store', 'VFFS 300', now);
  const inv = require('../services/inventory');
  db.transaction(() => { inv.postMovement({ id: SA }, 'SP-B1', 12, 'opening'); inv.postMovement({ id: SA }, 'SP-B3', 100, 'opening'); inv.postMovement({ id: SA }, 'SP-B4', 3, 'opening'); })();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const R = { 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent('Browser test set-up of stores') };
  await apiAs(SA, 'PUT', '/purchase-panel/v2/settings', { stores: { locations: ['Main store', 'Rack B'] } }, R);
  // Seed through the real API: vendor, PR -> PO (issued, part received), a PR waiting, spare + material requests, transfer, adjustment.
  const VEN = (await apiAs(PUR1, 'POST', '/purchase-panel/vendors', { name: 'Power Drives Test Pvt Ltd', code: 'PDT', phone: '9845000011', gstin: '29AAACP1234K1Z9', categories: 'Bearings, Sensors', city: 'Bengaluru', state: 'Karnataka' })).body.id;
  await apiAs(PUR1, 'POST', '/purchase-panel/vendors', { name: 'Steel House Test', code: 'STH', phone: '9845000012', categories: 'Sheets', state: 'Karnataka' });
  const pr1 = (await apiAs(PUR1, 'POST', '/purchase-panel/v2/requests', { source: 'service', reason: 'Sensors for service stock', priority: 'high', lines: [{ part_id: 'SP-B2', qty: 6, est_price: 900 }], submit: true })).body;
  await apiAs(PUR2, 'POST', `/purchase-panel/requests/${pr1.id}/decision`, { decision: 'approve' });
  const prl = db.prepare('SELECT id FROM purchase_request_lines WHERE pr_id = ?').get(pr1.id).id;
  const po1 = (await apiAs(PUR1, 'POST', '/purchase-panel/orders', { pr_id: pr1.id, vendor_id: VEN, expected_date: new Date(now + 4 * 864e5).toISOString().slice(0, 10), lines: [{ pr_line_id: prl, qty: 6, unit_price: 900, tax_pct: 18 }], submit: true })).body;
  await apiAs(PUR2, 'POST', `/purchase-panel/orders/${po1.id}/decision`, { decision: 'approve' });
  await apiAs(PUR1, 'POST', `/purchase-panel/orders/${po1.id}/sent`);
  const pol = db.prepare('SELECT id FROM purchase_order_lines WHERE po_id = ?').get(po1.id).id;
  const g1 = (await apiAs(PUR1, 'POST', `/purchase-panel/v2/orders/${po1.id}/receive`, { reference: 'DC-501', lines: [{ po_line_id: pol, received: 3, damaged: 1, accepted: 2, remarks: 'One cracked housing' }] })).body;
  await apiAs(PUR1, 'POST', '/purchase-panel/v2/requests', { source: 'manual', reason: 'Heater cartridges for stock', lines: [{ part_id: 'SP-B4', qty: 5 }], submit: true });
  const mr = (await apiAs(PROD, 'POST', '/material-requests', { order_id: 'ORD-PB', lines: [{ part_id: 'SP-B3', qty: 20 }], reason: 'Machine frame', priority: 'high', client_key: 'pb-mr-1' })).body;
  await apiAs(PUR1, 'POST', `/material-requests/${mr.id}/review`);
  await apiAs(PUR2, 'POST', `/material-requests/${mr.id}/lines/${mr.lines[0].id}/decision`, { decision: 'approve', note: 'In stock' });
  await apiAs(PUR1, 'POST', `/material-requests/${mr.id}/issue`, { line_id: mr.lines[0].id, qty: 5, received_by: 'Line 1 supervisor', client_key: 'pb-iss-1' });
  db.prepare("INSERT INTO service_complaints (id, name, phone, product, state, city, complaint, status, owner_id, created_at, company, logged_by) VALUES ('SC-PB','Cust','9820000095','VFFS','Karnataka','Mysuru','Jaw not sealing','in_progress',?,?,'PB Foods',?)").run(SVC, now, SVC);
  const sr = (await apiAs(SVC, 'POST', '/spares/requests', { part_id: 'SP-B1', qty: 2, service_complaint_id: 'SC-PB', notes: 'Bearing noise' })).body;
  await apiAs(SA, 'PATCH', `/spares/requests/${sr.id}`, { status: 'approved' });
  await apiAs(PUR1, 'POST', '/purchase-panel/issue', { spare_request_id: sr.id, notes: 'Handed to the engineer' });
  const sr2 = (await apiAs(SVC, 'POST', '/spares/requests', { part_id: 'SP-B4', qty: 6, service_complaint_id: 'SC-PB', notes: 'Heaters' })).body;
  await apiAs(SA, 'PATCH', `/spares/requests/${sr2.id}`, { status: 'approved' });
  db.prepare("INSERT INTO dealers (id, name, status, created_at) VALUES ('DLR-PB','Test Dealer Co','active',?)").run(now);
  db.prepare("INSERT INTO dealer_requests (id, dealer_id, lead_id, type, quantity, part_name, part_number, urgency, customer, status, requested_at, details, requested_by) VALUES ('DRQ-PB','DLR-PB','ENQ-PB','spare_parts',4,'Bearing for roller','SP-BRG-6205','normal','PB Foods','approved',?,'Roller bearing',?)").run(now, SA);
  await apiAs(PUR1, 'POST', '/purchase-panel/v2/transfers', { part_id: 'SP-B3', qty: 10, from_location: 'Main store', to_location: 'Rack B', client_key: 'pb-trf-1' });
  await apiAs(PUR1, 'POST', '/purchase-panel/stock/SP-B3/adjust', { delta: -2, reason: 'Two sheets bent in storage' });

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
  // Keep every toast message (they disappear after a few seconds) so a check can read them later.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__toasts = []; document.addEventListener('DOMContentLoaded', () => { const w = document.getElementById('toastWrap'); if (w) new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((x) => window.__toasts.push(x.textContent)))).observe(w, { childList: true }); });" });

  /* ======================================================== PURCHASE USER */
  await openAs(PUR1);
  try {
    await waitFor(() => evaluate(`document.querySelectorAll('#tpPup .tp-card').length === 9`), 'Purchase dashboard cards', 20000);
    check('PUR: signs in to the Purchase dashboard with 9 cards', await visible('#view-purpanel'));
  } catch (e) { check('PUR: signs in to the Purchase dashboard with 9 cards', false, e.message); }
  const side = await sidebar();
  check('PUR: sidebar has exactly the 10 brief sections in order', JSON.stringify(side) === JSON.stringify(['pup>dashboard', 'pup>requests', 'pup>orders', 'pup>grn', 'pup>inventory', 'pup>spares', 'pup>issues', 'pup>reports', 'pup>notifications', 'attendance']), side.join(','));
  const labels = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim()).join('|')`);
  check('PUR: sidebar labels match the brief', labels === 'Dashboard|Purchase Requests|Purchase Orders|GRN / Goods Receipt|Inventory / Stock|Spare Parts|Issue / Dispatch|Reports & Analytics|Notifications|Attendance', labels);
  const cardVals = await evaluate(`Object.fromEntries([...document.querySelectorAll('#tpPup .tp-card')].map((c) => [c.dataset.card, Number(c.querySelector('.tp-card-v').textContent.replace(/,/g, ''))]))`);
  check('PUR: dashboard figures come from the records (1 open PO, 2 low-stock items, 2 PRs/POs waiting, 2 pending spare requests, 2 issues waiting)', cardVals.open_pos === 1 && cardVals.low_stock === 2 && cardVals.out_of_stock === 0 && cardVals.awaiting_approval === 2 && cardVals.pending_spares === 2 && cardVals.pending_issues === 2, JSON.stringify(cardVals));
  const dashText = await body();
  check('PUR: dashboard shows the status charts, inventory by category, deliveries, critical stock and recent activity', ['Purchase requests by status', 'Purchase orders by status', 'Inventory by category', 'Upcoming deliveries', 'Critical stock', 'Recent stock movements'].every((t) => dashText.includes(t)) && !/[\u{1F300}-\u{1FAFF}]/u.test(dashText), '');
  // Card -> list
  try {
    await click('#tpPup [data-card="low_stock"]');
    await waitFor(async () => (await loaded()) && /Low stock/.test(await body()) && (await activeItem()) === 'pup>inventory', 'low-stock list');
    const rows = await evaluate(`[...document.querySelectorAll('#tpPup tbody tr')].map((tr) => tr.textContent)`);
    check('PUR: the Low stock card opens Inventory with exactly its 2 low-stock items', rows.length === 2 && rows.every((r) => /Low stock/.test(r)), rows.length);
  } catch (e) { check('PUR: the Low stock card opens Inventory with exactly its 2 low-stock items', false, e.message); }

  await section('pup>requests', 'PUR: Purchase Requests lists the requests with status tabs', (t) => /PR-0001/.test(t) && /Pending approval/.test(t) && /New purchase request/.test(t));
  await shot('pur-02-requests-1366.png');
  try {
    await click('#tpPup [data-pr="PR-0001"]');
    await waitFor(async () => /Items/.test(await body()) && /History/.test(await body()) && /Converted to PO|Partially fulfilled/.test(await body()), 'PR detail');
    check('PUR: a purchase request opens with items, stock figures, history and documents', /Documents/.test(await body()));
    await shot('pur-03-pr-detail-1366.png');
    await click('#tpPup [data-back]'); await waitFor(async () => /New purchase request/.test(await body()), 'back to list');
    check('PUR: Back returns to the purchase request list', true);
  } catch (e) { check('PUR: a purchase request opens with items, stock figures, history and documents', false, e.message); }
  // Raise a purchase request through the form (stock check -> shortage)
  try {
    await click('#tpPup [data-newpr]');
    await waitFor(() => visible('.pur-modal-wide'), 'PR form');
    await setVal('.pur-modal-wide [name="reason"]', 'Bearings for the AMC visits this month');
    await setVal('.pur-modal-wide [name="part_0"]', 'SP-B1');
    await setVal('.pur-modal-wide [name="qty_0"]', '20');
    await waitFor(async () => /Shortage/.test(await text('.pur-modal-wide [data-chk="0"]')), 'stock check');
    const chk = await text('.pur-modal-wide [data-chk="0"]');
    await shot('pur-04-new-pr-form-1366.png');
    await click('.pur-modal-wide [data-useshort]');
    await waitFor(async () => (await evaluate(`document.querySelector('.pur-modal-wide [name="qty_0"]').value`)) !== '20', 'shortage applied');
    const qty = await evaluate(`document.querySelector('.pur-modal-wide [name="qty_0"]').value`);
    await click('.pur-modal-wide button[type="submit"]');
    await waitFor(async () => !(await visible('.pur-modal-wide')) && /Items/.test(await body()), 'PR saved');
    const newPr = db.prepare("SELECT p.id, l.qty FROM purchase_requests p JOIN purchase_request_lines l ON l.pr_id = p.id WHERE l.part_id = 'SP-B1' ORDER BY p.requested_at DESC").get();
    check('PUR: the purchase request form checks stock and raises only the shortage (20 needed, 10 available -> 10)', /Available 10/.test(chk) && qty === '10' && newPr && newPr.qty === 10, `${chk.slice(0, 80)} qty=${qty} saved=${newPr && newPr.qty}`);
  } catch (e) { check('PUR: the purchase request form checks stock and raises only the shortage (20 needed, 10 available -> 10)', false, e.message); }
  problemsCheck('PUR requests');

  await section('pup>orders', 'PUR: Purchase Orders lists POs with summary cards, totals and actions', (t) => /PO-0001/.test(t) && /Total POs/.test(t) && /Partially received/.test(t));
  await shot('pur-05-orders-1366.png');
  try {
    await click('#tpPup [data-po="PO-0001"]');
    await waitFor(async () => /Subtotal/.test(await body()), 'PO detail');
    const t = await body();
    check('PUR: a purchase order opens with lines, GST totals (5,400 + 972 = 6,372) and its goods receipts', /6,372/.test(t) && /972/.test(t) && /GRN-0001/.test(t), '');
    await shot('pur-06-po-detail-1366.png');
    await click('#tpPup [data-back]');
  } catch (e) { check('PUR: a purchase order opens with lines, GST totals (5,400 + 972 = 6,372) and its goods receipts', false, e.message); }
  try {
    await waitFor(async () => /Suppliers/.test(await body()), 'orders list');
    await click('#tpPup [data-poview="suppliers"]');
    await waitFor(async () => /Power Drives Test Pvt Ltd/.test(await body()) && /Add supplier/.test(await body()), 'suppliers tab');
    check('PUR: Suppliers is a tab of Purchase Orders (list, add, edit, performance report)', /Supplier performance report/.test(await body()));
    await shot('pur-07-suppliers-1366.png');
    await click('#tpPup [data-poview="orders"]');
  } catch (e) { check('PUR: Suppliers is a tab of Purchase Orders (list, add, edit, performance report)', false, e.message); }

  await section('pup>grn', 'PUR: GRN lists receipts with inspection and discrepancy status', (t) => /GRN-0001/.test(t) && /Received with discrepancies/.test(t));
  await shot('pur-08-grn-1366.png');
  try {
    await click('#tpPup [data-grnview="awaiting"]');
    await waitFor(async () => /PO-0001/.test(await body()) && /Receive goods/.test(await body()), 'awaiting');
    await click('#tpPup [data-porecv="PO-0001"]');
    await waitFor(() => visible('.pur-modal-wide'), 'receive form');
    await shot('pur-09-receive-form-1366.png');
    await setVal('.pur-modal-wide [name="reference"]', 'DC-502');
    const lineId = await evaluate(`(document.querySelector('.pur-modal-wide [name^="r_"]') || {}).name`);
    await setVal(`.pur-modal-wide [name="${lineId}"]`, '4');
    const before = db.prepare("SELECT stock_qty FROM spare_parts WHERE id = 'SP-B2'").get().stock_qty;
    await click('.pur-modal-wide button[type="submit"]');
    await waitFor(async () => !(await visible('.pur-modal-wide')) && /Stock posted/.test(await body()), 'GRN saved');
    const after = db.prepare("SELECT stock_qty FROM spare_parts WHERE id = 'SP-B2'").get().stock_qty;
    check('PUR: goods received through the form enter stock (2 -> 6) and the GRN opens; the PO is fully received', after === before + 4 && db.prepare(`SELECT status FROM purchase_orders WHERE id = '${po1.id}'`).get().status === 'received', `${before} -> ${after}`);
    await shot('pur-10-grn-detail-1366.png');
  } catch (e) { check('PUR: goods received through the form enter stock (2 -> 6) and the GRN opens; the PO is fully received', false, e.message); }
  try {
    await nav('pup>grn'); await waitFor(async () => /Short \/ damaged \/ excess/.test(await body()), 'grn');
    await click('#tpPup [data-grnview="discrepancies"]');
    await waitFor(async () => /damaged/.test(await body()) && /Resolve/.test(await body()), 'discrepancies');
    check('PUR: the damaged part is listed for return / replacement / credit note', true);
  } catch (e) { check('PUR: the damaged part is listed for return / replacement / credit note', false, e.message); }
  problemsCheck('PUR orders and GRN');

  await section('pup>inventory', 'PUR: Inventory shows opening / received / issued / reserved / available / in transit per item', (t) => /SS304 sheet/.test(t) && /Reserved/.test(t) && /In transit/.test(t));
  await shot('pur-11-inventory-1366.png');
  const invTabs = ['movements', 'adjustments', 'transfers', 'returns'];
  const invExpect = { movements: /Goods received/, adjustments: /Two sheets bent/, transfers: /In transit/, returns: /Returned to the supplier/ };
  for (const v of invTabs) {
    try {
      await click(`#tpPup [data-invview="${v}"]`);
      await waitFor(async () => (await loaded()) && invExpect[v].test(await body()), v);
      check(`PUR: Inventory · ${v} tab opens`, true);
      await shot(`pur-12-inventory-${v}-1366.png`);
    } catch (e) { check(`PUR: Inventory · ${v} tab opens`, false, e.message); }
  }
  try {
    await click('#tpPup [data-invview="transfers"]'); await waitFor(async () => /Receive/.test(await body()), 'transfers');
    await click('#tpPup [data-trecv]');
    await waitFor(async () => !(await body()).includes('In transit (1)'), 'received');
    check('PUR: an in-transit transfer is received at the destination store', db.prepare("SELECT status FROM stock_transfers ORDER BY created_at DESC").get().status === 'completed');
  } catch (e) { check('PUR: an in-transit transfer is received at the destination store', false, e.message); }
  try {
    await click('#tpPup [data-invview="stock"]'); await waitFor(async () => /Bearing 6205/.test(await body()), 'stock');
    await click('#tpPup [data-item="SP-B1"]');
    await waitFor(async () => /Latest movements/.test(await body()) && /By store/.test(await body()), 'item');
    check('PUR: an item opens with store balances, spare requests and its movement history', true);
    await click('#tpPup [data-back]');
  } catch (e) { check('PUR: an item opens with store balances, spare requests and its movement history', false, e.message); }

  await section('pup>spares', 'PUR: Spare Parts shows the spare stock with fast / slow moving tabs', (t) => /Bearing 6205/.test(t) && /Fast moving/.test(t) && /Pending requests/.test(t));
  await shot('pur-13-spares-1366.png');
  try {
    await click('#tpPup [data-spview="requests"]');
    await waitFor(async () => /DRQ-PB/.test(await body()) && /SC-PB/.test(await body()), 'spare requests');
    const t = await body();
    check('PUR: spare requests list Service (ticket) and Dealer requests; a short request offers a purchase request; the dealer request offers Dispatch', /Raise PR for shortage/.test(t) && /Dispatch/.test(t) && !/₹/.test(t), '');
    await shot('pur-14-spare-requests-1366.png');
  } catch (e) { check('PUR: spare requests list Service (ticket) and Dealer requests', false, e.message); }

  await section('pup>issues', 'PUR: Issue / Dispatch lists Production and Service issues with dispatch status', (t) => /Line 1 supervisor|Production/.test(t) && /Issued today/.test(t));
  await shot('pur-15-issues-1366.png');
  try {
    await click('#tpPup [data-isview="waiting"]');
    await waitFor(async () => /MR-0001/.test(await body()) && /Issue/.test(await body()), 'waiting');
    check('PUR: Waiting to issue shows the approved material request with 15 still pending', /15/.test(await body()));
    await shot('pur-16-issues-waiting-1366.png');
    await click('#tpPup [data-isview="list"]');
    await waitFor(async () => /Dispatch details/.test(await body()), 'list');
  } catch (e) { check('PUR: Waiting to issue shows the approved material request with 15 still pending', false, e.message); }

  await section('pup>reports', 'PUR: Reports & Analytics shows a report from the records with download', (t) => /rows/.test(t) && /Download Excel/.test(t));
  try {
    await setVal('#tpPup [name="kind"]', 'supplier_performance');
    await waitFor(async () => /Supplier performance/.test(await body()) && /Power Drives Test Pvt Ltd/.test(await body()), 'supplier report');
    const kinds = await evaluate(`document.querySelectorAll('#tpPup [name="kind"] option').length`);
    check('PUR: 20+ report kinds (incl. supplier performance from the records)', kinds >= 20, `${kinds} kinds`);
    await shot('pur-17-reports-1366.png');
  } catch (e) { check('PUR: 20+ report kinds (incl. supplier performance from the records)', false, e.message); }
  await section('pup>notifications', 'PUR: Notifications are grouped by category with links to records', (t) => /Action required/.test(t) && /Purchase/.test(t));
  try {
    const opened = await evaluate(`(() => { const b = document.querySelector('#tpPup [data-nopen]'); if (!b) return false; b.click(); return true; })()`);
    if (opened) await waitFor(async () => (await loaded()) && /History|Items|Stock posted|Transfer/.test(await body()), 'notification target');
    check('PUR: a notification opens its record', opened, '');
    await shot('pur-18-notifications-1366.png');
  } catch (e) { check('PUR: a notification opens its record', false, e.message); }
  try {
    await nav('attendance');
    await waitFor(() => visible('#view-attendance'), 'attendance');
    check('PUR: Attendance opens the central attendance screen', true);
    await shot('pur-19-attendance-1366.png');
  } catch (e) { check('PUR: Attendance opens the central attendance screen', false, e.message); }
  problemsCheck('PUR sections');

  /* ---- widths: 16 screens x 5 widths */
  const SCREENS = [['dashboard', null], ['requests', null], ['orders', null], ['orders', 'suppliers'], ['grn', null], ['grn', 'awaiting'], ['inventory', null], ['inventory', 'movements'], ['inventory', 'adjustments'], ['inventory', 'transfers'], ['spares', null], ['spares', 'requests'], ['issues', null], ['issues', 'waiting'], ['reports', null], ['notifications', null]];
  const VIEW_ATTR = { orders: 'poview', grn: 'grnview', inventory: 'invview', spares: 'spview', issues: 'isview' };
  const overflow = [];
  for (const [w, h] of [[1280, 800], [1366, 768], [1440, 900], [1600, 900], [1920, 1080]]) {
    await size(w, h);
    for (const [sec, view] of SCREENS) {
      try {
        await nav(`pup>${sec}`); await waitFor(loaded, sec);
        if (view) { await click(`#tpPup [data-${VIEW_ATTR[sec]}="${view}"]`); await sleep(250); await waitFor(loaded, `${sec}/${view}`); }
        await sleep(200);
        if (!(await fits())) overflow.push(`${sec}${view ? `/${view}` : ''}@${w}`);
        await shot(`w${w}-${sec}${view ? `-${view}` : ''}.png`);
        if (view) { await click(`#tpPup [data-${VIEW_ATTR[sec]}]`); await sleep(150); } // back to the first tab for the next width
      } catch (e) { overflow.push(`${sec}${view ? `/${view}` : ''}@${w}: ${e.message}`); }
    }
  }
  check('PUR: 16 screens at 1280 / 1366 / 1440 / 1600 / 1920 fit without sideways page scrolling (wide tables scroll inside their box)', overflow.length === 0, overflow.slice(0, 8).join(' | '));
  await size(1366, 768);
  problemsCheck('PUR widths');

  /* ======================================================== /purchasing */
  await openAs(PUR1, '/purchasing');
  try { await waitFor(async () => (await visible('#view-purpanel')) && (await loaded()), 'panel via /purchasing', 15000); check('/purchasing: Purchase staff land on the Purchase panel', (await evaluate('location.pathname')) === '/'); } catch (e) { check('/purchasing: Purchase staff land on the Purchase panel', false, e.message); }
  await openAs(IS, '/purchasing');
  await sleep(1500);
  const isState = await evaluate(`({ pur: document.getElementById('view-purpanel').classList.contains('active'), path: location.pathname, side: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView).join(','), toast: (window.__toasts || []).join(' | ') })`);
  const isApi = await apiAs(IS, 'GET', '/purchase-panel/v2/dashboard');
  check('/purchasing: an Inside Sales user is not shown the Purchase panel (stays in their own panel, told why) and the API refuses (403)', !isState.pur && isState.path === '/' && !/pup>/.test(isState.side) && /isp>dashboard/.test(isState.side) && /only for the Purchase and Stores team/.test(isState.toast) && isApi.status === 403, JSON.stringify({ ...isState, api: isApi.status }).slice(0, 300));
  problems = problems.filter((p) => !/403 \/api\/purchase-panel/.test(p)); // none expected from the page itself

  /* ======================================================== SUPER ADMIN */
  await openAs(SA);
  try {
    const pages = ['overview', 'approvals', 'inventory', 'stores', 'notifications', 'activity'];
    const seen = [];
    for (const ps of pages) {
      await evaluate(`saConsoleGo('panels', { panel: '2-13', ps: '${ps}' })`);
      await waitFor(async () => { const t = await text('#sacRoot'); return /Purchase|Goods receipt|Stores|Reminders|approval/i.test(t) && !/Loading/.test(t); }, `SA ${ps}`, 15000);
      seen.push(ps);
      if (ps === 'overview' || ps === 'inventory') await shot(`sa-purchase-${ps}-1366.png`);
    }
    const t = await text('#sacRoot');
    check('SA: the Control Centre has the Purchase pages (overview, approval rules, inventory rules, stores, reminders, audit)', seen.length === pages.length && /configuration and activity/i.test(t), seen.join(','));
  } catch (e) { check('SA: the Control Centre has the Purchase pages (overview, approval rules, inventory rules, stores, reminders, audit)', false, e.message); }
  try {
    await evaluate(`saConsoleGo('panels', { panel: '2-13', ps: 'overview' })`);
    await waitFor(async () => !!(await evaluate(`!!document.querySelector('#sacRoot [data-tp-open]')`)), 'open button');
    await click('#sacRoot [data-tp-open]');
    await waitFor(async () => (await visible('#view-purpanel')) && (await loaded()) && (await evaluate(`document.querySelectorAll('#tpPup .tp-strip-b').length === 9`)), 'SA panel');
    check('SA: opens the Purchase panel itself with a section strip (9 sections)', true);
    await shot('sa-purchase-panel-1366.png');
  } catch (e) { check('SA: opens the Purchase panel itself with a section strip (9 sections)', false, e.message); }
  problemsCheck('SA');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`Screenshots: ${shotDir()}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
