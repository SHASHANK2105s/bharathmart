'use strict';

/**
 * Purchase / Stores panel, spec 2.13 (isolated DB / server).
 * API: requirements from production BOM shortages, low stock and service spare requests; refused to other roles. A full
 * buy cycle: purchase request from BOM lines (no duplicates), never approved by its requester, reject needs a reason;
 * vendor master (GSTIN checked); purchase order from the approved request (not more than requested), never approved by
 * its creator; marked sent (BOM lines become Ordered, Production told); goods receipt (accepted <= received, rejected
 * needs remarks, part receipt then full receipt; stock items created and stocked with movements; BOM lines Received,
 * Production told); issue to a job in production and to an approved spare request (not to a pending one, never below
 * zero); adjustments need a reason; supplier prices only for Purchase; no customer price or order value; audited.
 * Screen (headless Chrome): the Purchase team lands on the panel (8 tiles on one row at 1366, 5 tabs, focused menu),
 * approves a request raised by someone else, adds a vendor, opens stock movements; XSS-safe, no console errors, fits
 * 390 px; a State Head keeps the existing Spare Parts screen.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'purchase-panel-browser', isolate: true });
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
  const SE = users.rajesh; const PROD = users.production; const SH = users.shKA; const SVC = users.serviceKA; const now = Date.now(); const DAYMS = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
  const PUR1 = U.run('Stores Officer', 'stores1@technopac.test', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head', 'purchasehead@technopac.test', 'purchase_stores', now).lastInsertRowid;

  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-Q1','Ravi','Kaveri <img src=x onerror="window.__purXss=1"> Foods','9845500201','Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','won',?,?)`).run(SE, now - 40 * DAYMS);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-Q1','ENQ-Q1','Pouch Packing Machine','987654',?,'confirmed','Production & Dispatch','in_progress','pending')").run(now - 30 * DAYMS);
  const prodSvc = require('../services/production-panel'); prodSvc.ensureSchema(); require('../services/purchase-panel').ensureSchema();
  db.prepare("INSERT INTO production_jobs (order_id, status, started_at, created_at) VALUES ('ORD-Q1','in_progress',?,?)").run(now - 10 * DAYMS, now - 10 * DAYMS);
  const M = db.prepare('INSERT INTO production_materials (order_id, item_code, description, qty, unit, status, needed_by, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  const M1 = M.run('ORD-Q1', 'SRV-1KW', 'Servo drive 1 kW', 2, 'nos', 'short', now + 5 * DAYMS, PROD, now).lastInsertRowid;
  const M2 = M.run('ORD-Q1', 'SS304-2MM', 'SS 304 sheet 2 mm', 20, 'kg', 'required', now + 3 * DAYMS, PROD, now).lastInsertRowid;
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, created_at) VALUES ('SP-0001','Seal kit','SK-01','set',1,5,4321,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, notes, created_at) VALUES ('SPR-0001','SP-0001',1,?,'approved','For AMC visit',?)").run(SVC, now - DAYMS);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, notes, created_at) VALUES ('SPR-0002','SP-0001',1,?,'pending','Breakdown',?)").run(SVC, now - 3600000);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API: requirements
  const s0 = await json('GET', '/api/purchase-panel', null, PUR1); const k0 = (s0.body || {}).kpis || {};
  check('API: tiles from the data: 2 BOM shortages, 1 low-stock item, 1 approved spare request to issue, no vendors yet', s0.status === 200 && k0.shortages === 2 && k0.low_stock === 1 && k0.to_issue === 1 && k0.vendors === 0, JSON.stringify(k0));
  const rq = (await json('GET', '/api/purchase-panel/requirements', null, PUR1)).body;
  check('API: requirements list the BOM lines with their job, the low-stock item and both spare requests; no order value or selling price', rq.bom.length === 2 && rq.bom[0].order_id === 'ORD-Q1' && rq.low_stock[0].id === 'SP-0001' && rq.spare_requests.length === 2 && !/987654|4321|"amount"|"unit_price"/.test(JSON.stringify(rq)));
  const refused = await Promise.all([SE, SH, PROD].map((id) => json('GET', '/api/purchase-panel', null, id)));
  check('API: the panel is refused to a Sales Engineer, a State Head and Production', refused.every((x) => x.status === 403), refused.map((x) => x.status).join(' '));

  // ---------------- purchase request
  const pr = await json('POST', '/api/purchase-panel/requests', { source: 'production', material_ids: [M1, M2], submit: true }, PUR1);
  const dupl = await json('POST', '/api/purchase-panel/requests', { source: 'production', material_ids: [M1] }, PUR1);
  const prId = pr.body && pr.body.id;
  check('API: a purchase request from the two BOM lines is raised and sent to another approver; the same line cannot be requested twice', pr.status === 200 && prId === 'PR-0001' && pr.body.status === 'submitted' && pr.body.lines.length === 2 && pr.body.order_id === 'ORD-Q1' && dupl.status === 409 && notes(PUR2, 'Purchase request PR-0001 to approve') === 1 && notes(PUR1, 'Purchase request PR-0001 to approve') === 0, `${pr.status} ${dupl.status}`);
  const kw = (await json('GET', '/api/purchase-panel', null, PUR1)).body.kpis;
  check('API: the submitted PR is counted as waiting with the approver (tile for people who cannot approve, 25 Nov 2026)', kw.prs_waiting === 1 && kw.pos_waiting === 0, JSON.stringify(kw));
  const own = await json('POST', `/api/purchase-panel/requests/${prId}/decision`, { decision: 'approve' }, PUR1);
  const rejNo = await json('POST', `/api/purchase-panel/requests/${prId}/decision`, { decision: 'reject' }, PUR2);
  const prodDec = await json('POST', `/api/purchase-panel/requests/${prId}/decision`, { decision: 'approve' }, PROD);
  const okPr = await json('POST', `/api/purchase-panel/requests/${prId}/decision`, { decision: 'approve', note: 'Urgent for ORD-Q1' }, PUR2);
  check('API: the requester cannot approve; rejecting needs a reason; another Purchase user approves (requester told)', own.status === 403 && rejNo.status === 400 && prodDec.status === 403 && okPr.status === 200 && okPr.body.status === 'approved' && notes(PUR1, 'Purchase request PR-0001 approved') === 1, `${own.status} ${rejNo.status} ${prodDec.status} ${okPr.status}`);
  const k1 = (await json('GET', '/api/purchase-panel', null, PUR1)).body.kpis;
  check('API: requested BOM lines leave the Shortages tile', k1.shortages === 0, JSON.stringify(k1));

  // ---------------- vendor + purchase order
  const badV = await json('POST', '/api/purchase-panel/vendors', { name: 'Bad GST Co', gstin: '123' }, PUR1);
  const v = await json('POST', '/api/purchase-panel/vendors', { name: 'Drive Systems Pvt Ltd', contact_person: 'Mohan', phone: '9845012345', gstin: '29ABCDE1234F1Z5', city: 'Bengaluru', lead_time_days: 7, categories: 'Servo drives, motors' }, PUR1);
  check('API: vendor master: GSTIN checked, vendor added', badV.status === 400 && v.status === 200 && v.body.id === 'VEN-0001', `${badV.status} ${v.status}`);
  const lines = okPr.body.lines;
  const tooMany = await json('POST', '/api/purchase-panel/orders', { pr_id: prId, vendor_id: 'VEN-0001', lines: [{ pr_line_id: lines[0].id, qty: 5 }] }, PUR1);
  const expected = new Date(now + 7 * DAYMS).toISOString().slice(0, 10);
  const po = await json('POST', '/api/purchase-panel/orders', { pr_id: prId, vendor_id: 'VEN-0001', expected_date: expected, lines: [{ pr_line_id: lines[0].id, unit_price: 18500 }, { pr_line_id: lines[1].id, unit_price: 310 }], submit: true }, PUR1);
  const poId = po.body && po.body.id;
  check('API: a purchase order from the approved request (not more than requested) is raised and submitted', tooMany.status === 400 && po.status === 200 && poId === 'PO-0001' && po.body.status === 'submitted' && po.body.value === 43200 && db.prepare('SELECT status FROM purchase_requests WHERE id = ?').get(prId).status === 'ordered', `${tooMany.status} ${po.status} ${po.body && po.body.value}`);
  const ownPo = await json('POST', `/api/purchase-panel/orders/${poId}/decision`, { decision: 'approve' }, PUR1);
  const okPo = await json('POST', `/api/purchase-panel/orders/${poId}/decision`, { decision: 'approve' }, PUR2);
  const early = await json('POST', `/api/purchase-panel/orders/${poId}/receive`, { lines: [{ po_line_id: po.body.lines[0].id, received: 1 }] }, PUR1);
  const sent = await json('POST', `/api/purchase-panel/orders/${poId}/sent`, {}, PUR1);
  const matSt = () => db.prepare('SELECT id, status FROM production_materials WHERE order_id = ? ORDER BY id').all('ORD-Q1').map((m) => m.status).join(',');
  check('API: the creator cannot approve the PO; another approves; goods wait until it is sent; sending marks the BOM lines Ordered and tells Production', ownPo.status === 403 && okPo.status === 200 && early.status === 409 && sent.status === 200 && sent.body.status === 'sent' && matSt() === 'ordered,ordered' && notes(PROD, 'Material ordered: ORD-Q1') === 1, `${ownPo.status} ${okPo.status} ${early.status} ${sent.status} ${matSt()}`);

  // ---------------- goods receipt
  const [L1, L2] = sent.body.lines;
  const noRemark = await json('POST', `/api/purchase-panel/orders/${poId}/receive`, { lines: [{ po_line_id: L1.id, received: 2, accepted: 1 }] }, PUR1);
  const over = await json('POST', `/api/purchase-panel/orders/${poId}/receive`, { lines: [{ po_line_id: L2.id, received: 25 }] }, PUR1);
  const g1 = await json('POST', `/api/purchase-panel/orders/${poId}/receive`, { reference: 'DC-5511', lines: [{ po_line_id: L1.id, received: 2, accepted: 1, remarks: 'One drive damaged in transit' }, { po_line_id: L2.id, received: 20 }] }, PUR1);
  const servo = db.prepare("SELECT * FROM spare_parts WHERE sku = 'SRV-1KW'").get(); const sheet = db.prepare("SELECT * FROM spare_parts WHERE sku = 'SS304-2MM'").get();
  check('API: goods receipt: rejected quantity needs remarks; cannot receive more than due; accepted quantities create and stock the items; PO part received; the fully received BOM line is Received', noRemark.status === 400 && over.status === 400 && g1.status === 200 && g1.body.status === 'partly_received' && servo && servo.stock_qty === 1 && sheet && sheet.stock_qty === 20 && matSt() === 'ordered,received', `${noRemark.status} ${over.status} ${g1.status} ${g1.body && g1.body.status} ${matSt()}`);
  const g1lines = g1.body.lines;
  check('API: the rejected drive stays due on the PO (received 2, accepted 1, due 1)', g1lines[0].received_qty === 2 && g1lines[0].accepted_qty === 1 && g1lines[0].pending === 1, JSON.stringify(g1lines[0]));
  const g2 = await json('POST', `/api/purchase-panel/orders/${poId}/receive`, { reference: 'DC-5530', lines: [{ po_line_id: L1.id, received: 1 }] }, PUR1);
  check('API: the replacement is received: PO fully received, servo stock 2, both BOM lines Received', g2.status === 200 && g2.body.status === 'received' && db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(servo.id).stock_qty === 2 && matSt() === 'received,received', `${g2.status} ${g2.body && g2.body.status} ${matSt()}`);
  check('API: Production is told each time material arrives (2 goods receipts)', notes(PROD, 'Material received: ORD-Q1') === 2);

  // ---------------- issues + stock
  const iss = await json('POST', '/api/purchase-panel/issue', { material_id: M2, part_id: sheet.id, qty: 20 }, PUR1);
  const iss2 = await json('POST', '/api/purchase-panel/issue', { material_id: M1, part_id: servo.id, qty: 3 }, PUR1);
  check('API: issue to the job in production takes stock out and marks the BOM line Issued; never below zero', iss.status === 200 && db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(sheet.id).stock_qty === 0 && db.prepare('SELECT status FROM production_materials WHERE id = ?').get(M2).status === 'issued' && iss2.status === 409, `${iss.status} ${iss2.status}`);
  const sr1 = await json('POST', '/api/purchase-panel/issue', { spare_request_id: 'SPR-0001' }, PUR1);
  const sr2 = await json('POST', '/api/purchase-panel/issue', { spare_request_id: 'SPR-0002' }, PUR1);
  check('API: an approved spare request is issued (stock 1 -> 0, request dispatched, requester told); a pending one is refused', sr1.status === 200 && db.prepare("SELECT status FROM spare_part_requests WHERE id = 'SPR-0001'").get().status === 'dispatched' && db.prepare("SELECT stock_qty FROM spare_parts WHERE id = 'SP-0001'").get().stock_qty === 0 && notes(SVC, 'Spare request SPR-0001 dispatched') === 1 && sr2.status === 409, `${sr1.status} ${sr2.status}`);
  const adjNo = await json('POST', '/api/purchase-panel/stock/SP-0001/adjust', { delta: 3 }, PUR1);
  const adjNeg = await json('POST', '/api/purchase-panel/stock/SP-0001/adjust', { delta: -5, reason: 'Physical count' }, PUR1);
  const adj = await json('POST', '/api/purchase-panel/stock/SP-0001/adjust', { delta: 3, reason: 'Found in rack B2 at count' }, PUR1);
  // 3 Dec 2026 (Phase 2): the adjustment is a request; nothing moves until another approver approves it.
  const adjId = adj.body && adj.body.adjustment && adj.body.adjustment.id;
  const pendingQty = db.prepare("SELECT stock_qty FROM spare_parts WHERE id = 'SP-0001'").get().stock_qty;
  const adjSelf = await json('POST', `/api/purchase-panel/adjustments/${adjId}/decision`, { decision: 'approve' }, PUR1);
  const adjOk = await json('POST', `/api/purchase-panel/adjustments/${adjId}/decision`, { decision: 'approve' }, PUR2);
  const mv = (await json('GET', '/api/purchase-panel/stock/SP-0001/movements', null, PUR1)).body.movements.map((m) => `${m.type}:${m.qty}`).join(',');
  check('API: an adjustment needs a reason and cannot go below zero; it waits for another approver; the movement ledger shows issue and adjustment', adjNo.status === 400 && adjNeg.status === 409 && adj.status === 200 && adj.body.adjustment.status === 'pending' && pendingQty === 0 && adjSelf.status === 403 && adjOk.status === 200 && mv === 'adjustment:3,issue:-1', `${adjSelf.status} ${adjOk.status} ${mv}`);
  const item = await json('POST', '/api/purchase-panel/stock', { sku: 'SK-01', name: 'Duplicate code' }, PUR1);
  check('API: item codes are unique', item.status === 409, String(item.status));
  const priceSelling = db.prepare("SELECT unit_price FROM spare_parts WHERE id = 'SP-0001'").get().unit_price;
  check('API: the spare-part selling price is never changed', priceSelling === 4321);
  const audits = new Set(db.prepare("SELECT action FROM audit_logs WHERE action LIKE 'purchase_%' OR action IN ('goods_received','stock_issued_to_job','stock_adjusted','vendor_created','spare_request_dispatched')").all().map((a) => a.action));
  check('API: every step is in the audit log', ['purchase_request_created', 'purchase_request_approved', 'purchase_order_created', 'purchase_order_submitted', 'purchase_order_approved', 'purchase_order_sent', 'goods_received', 'stock_issued_to_job', 'stock_adjusted', 'vendor_created', 'spare_request_dispatched'].every((a) => audits.has(a)), [...audits].join(','));

  // A second request for the screen: raised by PUR1 for the low-stock seal kit, to be approved by PUR2 on screen.
  const pr2 = await json('POST', '/api/purchase-panel/requests', { source: 'reorder', lines: [{ part_id: 'SP-0001', qty: 10 }], reason: 'Below reorder level', submit: true }, PUR1);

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
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(PUR2);
  // 12 Dec 2026 (owner's Purchase / Stores / Spare Parts brief): the Purchase team now lands on the new panel (view
  // 'purpanel', 10-item sidebar, test/purchase-panel-v2-browser.test.js). This older screen (view 'spares') is kept and
  // still checked here, opened directly.
  await new Promise((r) => setTimeout(r, 7000)); // let the new panel's landing settle first
  await evaluate(`document.querySelector('.nav-item[data-view="spares"]').click()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#purKpis .prod-kpi:not(.prod-skel)').length === 12 && document.querySelectorAll('#purTabs .prod-tab').length === 9`), 'purchase panel on landing', 25000);
  const info = await evaluate(`(() => ({
    landed: document.getElementById('view-spares').classList.contains('active'),
    tiles: [...document.querySelectorAll('#purKpis .prod-kpi')].map((x) => x.querySelector('.prod-kpi-l').textContent + '=' + x.querySelector('.prod-kpi-v').textContent),
    bills: !!document.querySelector('#purKpis [data-card="vendor_bills"]'),
    rows: new Set([...document.querySelectorAll('#purKpis .prod-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size,
    oldHidden: [...document.querySelectorAll('#view-spares > :not(#purRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    rail: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView),
    tabsRow: getComputedStyle(document.querySelector('.slds-object-header')).display,
    page: document.documentElement.scrollWidth <= window.innerWidth + 1,
    cut: [...document.querySelectorAll('#purRoot .prod-table')].some((t) => t.scrollWidth > t.parentElement.clientWidth + 2),
  }))()`);
  check('screen: the Purchase team lands on the panel: the spec cards (12; Pending vendor bills needs the vendor financial right) in two rows at 1366, 9 tabs, old screen hidden, focused menu, nothing overflows', info.landed && info.tiles.length === 12 && !info.bills && info.rows <= 2 && info.oldHidden && JSON.stringify(info.rail) === JSON.stringify(['pup>dashboard', 'pup>requests', 'pup>orders', 'pup>grn', 'pup>inventory', 'pup>spares', 'pup>issues', 'pup>reports', 'pup>notifications', 'attendance']) && info.tabsRow === 'none' && info.page && !info.cut, JSON.stringify(info));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__purXss === undefined && !document.querySelector('#purRoot img[src="x"]')`));
  await shot('purchase-requirements-1366.png');

  // Phase 2: a card opens its filtered list on the Overview tab with the same count.
  await evaluate(`document.querySelector('#purKpis [data-card="po_pending"]').click(); true`);
  await waitFor(() => evaluate(`/POs pending approval/.test(document.getElementById('purPane').textContent) && !!document.getElementById('purFbar')`), 'card list', 10000);
  const cardInfo = await evaluate(`(() => ({ count: Number(document.querySelector('#purKpis [data-card="po_pending"] .prod-kpi-v').textContent.replace(/\\D/g, '')), rows: document.querySelectorAll('#purPane [data-open-rec]').length }))()`);
  check('screen: a dashboard card opens its filtered list with the same count, with the filter bar', cardInfo.count === cardInfo.rows, JSON.stringify(cardInfo));
  await evaluate(`document.querySelector('#purTabs [data-tab="control"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('purTrfForm') && !!document.getElementById('purRecForm')`), 'stock control tab', 10000);
  check('screen: Stock control shows adjustments to approve, goods receipt issues, transfers and stock counts', await evaluate(`/Stock adjustments waiting for approval/.test(document.getElementById('purPane').textContent) && /Goods receipt issues/.test(document.getElementById('purPane').textContent)`));
  await evaluate(`document.querySelector('#purTabs [data-tab="reports"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('rpKind') && !!document.querySelector('#purPane .prod-table')`), 'reports tab', 10000);
  check('screen: Reports show the stock report with an export link; no valuation for Purchase', await evaluate(`!!document.getElementById('rpExport') && ![...document.getElementById('rpKind').options].some((o) => o.value === 'valuation')`));
  await evaluate(`document.querySelector('#purTabs [data-tab="mrs"]').click(); true`);
  await waitFor(() => evaluate(`/material requests here|Awaiting review/.test(document.getElementById('purPane').textContent)`), 'material requests tab', 10000);
  check('screen: the Material requests tab opens for Stores', true);
  await evaluate(`document.querySelector('#purTabs [data-tab="requests"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#purPane [data-prf="submitted"]')`), 'requests tab', 10000);
  await evaluate(`document.querySelector('#purPane [data-prf="submitted"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#purPane [data-pr="${pr2.body.id}"] [data-pr-dec][data-d="approve"]')`), 'request to approve', 15000);
  await evaluate(`document.querySelector('#purPane [data-pr="${pr2.body.id}"] [data-pr-dec][data-d="approve"]').click(); true`);
  await waitFor(() => db.prepare('SELECT status FROM purchase_requests WHERE id = ?').get(pr2.body.id).status === 'approved', 'approved on screen', 10000);
  check('screen: Purchase requests: another Purchase user approves the request on screen', true);
  await evaluate(`document.querySelector('#purTabs [data-tab="vendors"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('purVendorForm')`), 'vendors tab', 10000);
  await evaluate(`document.getElementById('purVName').value = 'Steel House'; document.getElementById('purVGst').value = '29AAACS1234K1Z9'; document.getElementById('purVCat').value = 'SS sheets'; document.querySelector('#purVendorForm button[type="submit"]').click(); true`);
  await waitFor(() => evaluate(`/Steel House/.test(document.getElementById('purPane').textContent)`), 'vendor added', 10000);
  check('screen: Vendors: a vendor is added from the form', db.prepare("SELECT COUNT(*) AS n FROM vendors WHERE name = 'Steel House'").get().n === 1);
  await evaluate(`document.querySelector('#purTabs [data-tab="orders"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#purPane [data-pof="all"]')`), 'orders filters', 10000);
  await evaluate(`document.querySelector('#purPane [data-pof="all"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#purPane [data-po="${poId}"]')`), 'orders tab', 10000);
  check('screen: Purchase orders: the received PO shows its supplier prices and both goods receipts to Purchase', await evaluate(`(() => { const t = document.querySelector('#purPane [data-po="${poId}"]').textContent; return /Received/.test(t) && /₹18,500/.test(t) && /GRN-0001/.test(t) && /GRN-0002/.test(t); })()`));
  await evaluate(`document.querySelector('#purTabs [data-tab="stock"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#purPane [data-part-open="SP-0001"]')`), 'stock tab', 10000);
  await evaluate(`document.querySelector('#purPane [data-part-open="SP-0001"]').click(); true`);
  await waitFor(() => evaluate(`/Movements: Seal kit/.test(document.getElementById('purPane').textContent) && /adjustment/.test(document.getElementById('purPane').textContent)`), 'movements', 10000);
  check('screen: Stock & issues: the movement ledger opens for an item', true);
  const s2 = await evaluate(`({ page: document.documentElement.scrollWidth <= window.innerWidth + 1, cut: [...document.querySelectorAll('#purRoot .prod-table')].filter((t) => t.offsetParent).some((t) => t.scrollWidth > t.parentElement.clientWidth + 2), rupeeSelling: /4,321/.test(document.getElementById('purRoot').textContent) })`);
  check('screen: the stock screen fits a 1366 laptop and never shows the selling price', s2.page && !s2.cut && !s2.rupeeSelling, JSON.stringify(s2));
  await shot('purchase-stock-1366.png');
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('#purTabs [data-tab="requirements"]').click(); true`);
  await new Promise((rr) => setTimeout(rr, 900));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('purRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('purchase-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SH);
  await evaluate(`document.querySelector('.nav-item[data-view="spares"]')?.click(); true`);
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: a State Head keeps the existing Spare Parts screen and navigation', await evaluate(`!document.getElementById('purRoot') && !document.getElementById('view-spares').classList.contains('pur-on') && !document.body.classList.contains('pur-nav')`));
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
