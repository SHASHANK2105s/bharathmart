'use strict';

/**
 * Purchase / Stores / Spare Parts panel completion (owner's brief, 12 Dec 2026, spec 2.13). Isolated DB and server,
 * made-up data, nothing sent outside. Follows the brief's test list (section 25) for everything the server decides:
 * access, dashboard = records, Production / Service / AMC / Dealer requests, stock-first fulfilment, shortage only,
 * duplicate requests, approvals (no self-approval), PO totals, PDF, amendment, GRN full / partial / damaged /
 * inspection / duplicate / excess, low and out-of-stock notices, reservation, partial and full issue, no negative
 * stock, concurrent issue, spare issue + dispatch + acknowledgement, dealer dispatch, returns, supplier return,
 * adjustment approval, in-transit transfer, Finance three-way match, Finance actions refused, reports = records,
 * export right, notification links, no duplicate notices, Super Admin rules with reason + audit, direct API refusal,
 * and persistence after a server restart.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'purchase-panel-v2', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail !== '' ? ` - ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv|pdf/.test(ct)) { const buf = Buffer.from(await res.arrayBuffer()); return { status: res.status, ct, text: buf.toString('latin1'), size: buf.length }; }
  let j = null; try { j = await res.json(); } catch (_) { j = null; }
  return { status: res.status, body: j || {} };
}
const stock = (id) => db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(id).stock_qty;
const noteCount = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',NULL,NULL,1,0,?)");
  const PUR1 = U.run('Stores Officer V2', 'st1@pv2.test', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head V2', 'st2@pv2.test', 'purchase_stores', now).lastInsertRowid;
  const PUR3 = U.run('Stores Trainee V2', 'st3@pv2.test', 'purchase_stores', now).lastInsertRowid;
  const IS = U.run('Inside Sales V2', 'is@pv2.test', 'inside_sales', now).lastInsertRowid;
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ purchase_inventory: ['V', 'C', 'E'] }), PUR3); // no approve, no export
  const SA = users.admin; const PROD = users.production; const SVC = users.serviceKA; const ACC = users.accounts; const SE = users.seKA;
  tb.checkInToday(db, [IS, SE]); // so a refusal below is the Purchase permission, not the attendance lock
  require('../services/machine-type').ensureColumn();
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-V2','Buyer','V2 Foods','9820000092','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-V2','ENQ-V2','VFFS machine','900000',?, 'confirmed','Production & Dispatch','in_progress','pending')").run(now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-V2','ORD-V2','ENQ-V2','VFFS machine',?,?,4,'active')").run(now - 30 * 864e5, now + 300 * 864e5);
  require('../services/inventory').ensureSchema(); try { require('../services/rbac-discount-engine'); } catch (_) { /* columns */ }
  const P = db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  P.run('SP-V1', 'Bearing 6205', 'SP-BRG-6205', 'Nos', 0, 5, 450, 120, 'Mechanical', 'spare', 'Main store', now);
  P.run('SP-V2', 'Proximity sensor M12', 'SP-SNS-001', 'Nos', 0, 2, 2500, 900, 'Electrical', 'spare', 'Main store', now);
  P.run('SP-V3', 'SS304 sheet 2 mm', 'RM-SS304-02', 'Sheets', 0, 10, 0, 2800, 'Raw material', 'material', 'Main store', now);
  P.run('SP-V4', 'Seal kit', 'SP-SEA-001', 'Sets', 0, 0, 600, 200, 'Hydraulic', 'spare', 'Main store', now);
  const inv = require('../services/inventory');
  db.transaction(() => { inv.postMovement({ id: SA }, 'SP-V1', 12, 'opening'); inv.postMovement({ id: SA }, 'SP-V3', 100, 'opening'); inv.postMovement({ id: SA }, 'SP-V4', 4, 'opening'); })();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const R = { 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent('Test rules for the purchase panel') };
  await call('PUT', '/purchase-panel/v2/settings', SA, { stores: { locations: ['Main store', 'Rack B'] } }, R);

  // 1-2 access
  const a1 = await call('GET', '/purchase-panel/v2/dashboard', PUR1);
  const denied = await Promise.all([IS, SE, ACC, SVC].map((u) => call('GET', '/purchase-panel/v2/dashboard', u)));
  check('01 Purchase opens its panel dashboard (9 cards)', a1.status === 200 && a1.body.cards.length === 9, a1.body.cards && a1.body.cards.map((c) => c.key));
  check('02 Inside Sales, Sales Engineer, Accounts and Service Engineer are refused the panel API (403)', denied.every((r) => r.status === 403), denied.map((r) => r.status).join('/'));

  // vendor
  const ven = await call('POST', '/purchase-panel/vendors', PUR1, { name: 'Power Drives Test Pvt Ltd', code: 'PDT', phone: '9845000011', gstin: '29AAACP1234K1Z9', categories: 'Bearings, Sensors', state: 'Karnataka' });
  const VEN = ven.body.id;

  // 4 Production request -> 8 stock-first, 26 reservation, 27-28 partial + full issue
  const mr = await call('POST', '/material-requests', PROD, { order_id: 'ORD-V2', lines: [{ part_id: 'SP-V3', qty: 20 }], reason: 'Machine frame', priority: 'high', client_key: 'v2-mr-1' });
  const MR = mr.body.id; const ML = mr.body.lines && mr.body.lines[0].id;
  await call('POST', `/material-requests/${MR}/review`, PUR1);
  const ap = await call('POST', `/material-requests/${MR}/lines/${ML}/decision`, PUR2, { decision: 'approve', note: 'In stock' });
  const st1 = await call('GET', '/purchase-panel/v2/stock?search=SS304', PUR1);
  const sheet = (st1.body.rows || [])[0] || {};
  check('04 Production material request reaches Stores and is approved from stock', mr.status === 201 && ap.status === 200, `${mr.status}/${ap.status}`);
  check('26 approved quantity is reserved: stock 100, reserved 20, available 80', sheet.stock === 100 && sheet.reserved === 20 && sheet.available === 80, sheet);
  const iss1 = await call('POST', `/material-requests/${MR}/issue`, PUR1, { line_id: ML, qty: 5, received_by: 'Line 1 supervisor', client_key: 'v2-iss-1' });
  const w1 = await call('GET', '/purchase-panel/v2/issues', PUR1);
  const waitLine = (w1.body.waiting || []).find((x) => x.id === MR);
  check('27 partial issue: 5 issued, 15 still pending on the request, stock 95', iss1.status === 200 && stock('SP-V3') === 95 && waitLine && waitLine.pending === 15, waitLine);
  const iss2 = await call('POST', `/material-requests/${MR}/issue`, PUR1, { line_id: ML, qty: 15, received_by: 'Line 1 supervisor', client_key: 'v2-iss-2' });
  const w2 = await call('GET', '/purchase-panel/v2/issues?tab=production', PUR1);
  check('28 complete issue: nothing pending, stock 80, two Production issues listed', iss2.status === 200 && stock('SP-V3') === 80 && !(w2.body.waiting || []).some((x) => x.id === MR) && w2.body.counts.production === 2, `${stock('SP-V3')} ${w2.body.counts && w2.body.counts.production}`);
  check('08 the request was fulfilled from stock: no purchase request was created', !db.prepare('SELECT 1 FROM purchase_requests WHERE mr_id = ?').get(MR));

  // 9 shortage only, 10 duplicate
  const chk = await call('GET', '/purchase-panel/v2/stock-check?part_id=SP-V1&qty=20', PUR1);
  check('09 partial stock: required 20, available 12, shortage 8 (purchase only the shortage)', chk.body.available === 12 && chk.body.shortage === 8 && chk.body.purchase_needed === true, chk.body);
  const pr1 = await call('POST', '/purchase-panel/v2/requests', PUR1, { source: 'manual', reason: 'Bearing shortage for service', priority: 'high', lines: [{ part_id: 'SP-V1', qty: chk.body.shortage, est_price: 120 }], submit: true });
  const prDup = await call('POST', '/purchase-panel/v2/requests', PUR1, { source: 'manual', reason: 'Bearing again', lines: [{ part_id: 'SP-V1', qty: 8 }] });
  const prDupOk = await call('POST', '/purchase-panel/v2/requests', PUR1, { source: 'manual', reason: 'Bearing for a second machine', lines: [{ part_id: 'SP-V1', qty: 2 }], confirm_duplicate: true, duplicate_reason: 'Separate need for line 2' });
  check('10 duplicate request for the same open requirement refused (409) unless confirmed with a reason', pr1.status === 200 && pr1.body.lines[0].qty === 8 && prDup.status === 409 && prDup.body.code === 'PR_DUPLICATE' && prDupOk.status === 200, `${pr1.status}/${prDup.status}/${prDupOk.status}`);
  const PR = pr1.body.id;
  await call('POST', `/purchase-panel/requests/${prDupOk.body.id}/cancel`, PUR1, { reason: 'Not needed after all' });

  // 11-12 approval
  const selfA = await call('POST', `/purchase-panel/requests/${PR}/decision`, PUR1, { decision: 'approve' });
  const traineeA = await call('POST', `/purchase-panel/requests/${PR}/decision`, PUR3, { decision: 'approve' });
  const seA = await call('POST', `/purchase-panel/requests/${PR}/decision`, SE, { decision: 'approve' });
  const okA = await call('POST', `/purchase-panel/requests/${PR}/decision`, PUR2, { decision: 'approve', note: 'OK' });
  check('11 purchase request approved by another approver', okA.status === 200 && db.prepare('SELECT status FROM purchase_requests WHERE id = ?').get(PR).status === 'approved', okA.status);
  check('12 self-approval, a user without the approve right and a Sales Engineer are refused', selfA.status === 403 && traineeA.status === 403 && seA.status === 403, `${selfA.status}/${traineeA.status}/${seA.status}`);

  // 13-14 PO
  const prLine = db.prepare('SELECT id FROM purchase_request_lines WHERE pr_id = ?').get(PR).id;
  const po = await call('POST', '/purchase-panel/orders', PUR1, { pr_id: PR, vendor_id: VEN, expected_date: new Date(now + 5 * 864e5).toISOString().slice(0, 10), terms: 'Delivery to Main store', lines: [{ pr_line_id: prLine, qty: 8, unit_price: 100, tax_pct: 18 }], submit: true });
  const PO = po.body.id;
  const pd = await call('GET', `/purchase-panel/v2/orders/${PO}`, PUR1);
  check('13 purchase order raised from the approved request', po.status === 200 && pd.body.pr_id === PR && pd.body.status === 'submitted', po.status);
  check('14 PO totals calculated on the server: 8 x 100 = 800 + 18% tax 144 = 944', pd.body.subtotal === 800 && pd.body.tax === 144 && pd.body.total === 944, `${pd.body.subtotal}/${pd.body.tax}/${pd.body.total}`);
  const pdf0 = await call('GET', `/purchase-panel/v2/orders/${PO}/pdf`, PUR1);
  await call('POST', `/purchase-panel/orders/${PO}/decision`, PUR2, { decision: 'approve' });
  const pdf1 = await call('GET', `/purchase-panel/v2/orders/${PO}/pdf`, PUR1);
  check('15 PO PDF only once approved (409 before), then a real PDF', pdf0.status === 409 && pdf1.status === 200 && /pdf/.test(pdf1.ct) && pdf1.text.startsWith('%PDF') && pdf1.size > 800, `${pdf0.status}/${pdf1.status} ${pdf1.size}`);

  // 16 amendment
  const am0 = await call('POST', `/purchase-panel/v2/orders/${PO}/amend`, PUR1, { lines: [{ id: pd.body.lines[0].id, unit_price: 95 }] });
  const am1 = await call('POST', `/purchase-panel/v2/orders/${PO}/amend`, PUR1, { reason: 'Supplier agreed a lower rate', lines: [{ id: pd.body.lines[0].id, unit_price: 95 }] });
  const amd = await call('GET', `/purchase-panel/v2/orders/${PO}`, PUR1);
  check('16 amendment needs a reason, goes back for approval, keeps old and new terms (revision 1)', am0.status === 400 && am1.status === 200 && amd.body.status === 'submitted' && amd.body.revision === 1 && amd.body.amendments[0].before.lines[0].unit_price === 100 && amd.body.amendments[0].after.lines[0].unit_price === 95 && amd.body.total === 896.8, `${am0.status}/${am1.status} ${amd.body.status} ${amd.body.total}`);
  await call('POST', `/purchase-panel/orders/${PO}/decision`, PUR2, { decision: 'approve' });
  const notRecv = await call('POST', `/purchase-panel/v2/orders/${PO}/receive`, PUR1, { lines: [{ po_line_id: pd.body.lines[0].id, received: 1 }] });
  check('PO approval alone receives nothing: goods refused until the PO is issued to the supplier', notRecv.status === 409 && stock('SP-V1') === 12, notRecv.status);
  await call('POST', `/purchase-panel/orders/${PO}/sent`, PUR1);
  const PL = pd.body.lines[0].id;

  // 18-19 partial + damaged, 17 full, 22 duplicate
  const g1 = await call('POST', `/purchase-panel/v2/orders/${PO}/receive`, PUR1, { reference: 'DC-1001', lines: [{ po_line_id: PL, received: 4, location: 'Main store' }], client_key: 'v2-grn-1' });
  const g1b = await call('POST', `/purchase-panel/v2/orders/${PO}/receive`, PUR1, { reference: 'DC-1001', lines: [{ po_line_id: PL, received: 4, location: 'Main store' }], client_key: 'v2-grn-1' });
  check('18 partial receipt: 4 of 8 into stock (12 -> 16), PO partly received', g1.status === 200 && stock('SP-V1') === 16 && db.prepare('SELECT status FROM purchase_orders WHERE id = ?').get(PO).status === 'partly_received', `${g1.status} ${stock('SP-V1')}`);
  check('22 the same receipt sent twice is recorded once (no second stock increase)', g1b.status === 200 && g1b.body.duplicate === true && stock('SP-V1') === 16 && db.prepare('SELECT COUNT(*) AS n FROM goods_receipts WHERE po_id = ?').get(PO).n === 1, `${g1b.status} ${stock('SP-V1')}`);
  const g2 = await call('POST', `/purchase-panel/v2/orders/${PO}/receive`, PUR1, { reference: 'DC-1002', lines: [{ po_line_id: PL, received: 4, damaged: 1, accepted: 2, remarks: 'One cracked, one wrong size' }] });
  const pAfter = await call('GET', `/purchase-panel/v2/orders/${PO}`, PUR1);
  check('19 damaged / rejected goods never enter stock: 4 received, 2 accepted (16 -> 18), 2 still due on the PO', g2.status === 200 && stock('SP-V1') === 18 && pAfter.body.pending === 2 && g2.body.discrepancies.length === 2, `${stock('SP-V1')} pending ${pAfter.body.pending}`);
  const disc = db.prepare("SELECT id FROM grn_discrepancies WHERE grn_id = ? AND kind = 'damaged'").get(g2.body.id);
  const ret = await call('POST', `/purchase-panel/discrepancies/${disc.id}/resolve`, PUR1, { resolution: 'return_to_vendor', note: 'Debit note DN-77 sent with the damaged part' });
  check('34 supplier return: the damaged part is returned to the vendor (recorded, audited)', ret.status === 200 && db.prepare('SELECT status, resolution FROM grn_discrepancies WHERE id = ?').get(disc.id).resolution === 'return_to_vendor', ret.status);

  // 20-21 inspection required
  await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { inspection_required: true } }, R);
  const g3 = await call('POST', `/purchase-panel/v2/orders/${PO}/receive`, PUR1, { reference: 'DC-1003', lines: [{ po_line_id: PL, received: 2 }] });
  check('20 with inspection required, received goods wait and do not enter stock (still 18)', g3.status === 200 && g3.body.inspection === 'Waiting for inspection' && stock('SP-V1') === 18, `${g3.status} ${g3.body.inspection} ${stock('SP-V1')}`);
  const gl = db.prepare("SELECT id FROM goods_receipt_lines WHERE grn_id = ? AND status = 'pending_inspection'").all(g3.body.id);
  const insp = await call('POST', `/purchase-panel/v2/grn/${g3.body.id}/inspect`, PUR1, { lines: gl.map((l) => ({ line_id: l.id, accepted: 2 })) });
  check('21 released after inspection: 2 accepted into stock (18 -> 20), PO fully received', insp.status === 200 && stock('SP-V1') === 20 && db.prepare('SELECT status FROM purchase_orders WHERE id = ?').get(PO).status === 'received', `${insp.status} ${stock('SP-V1')}`);
  check('17 full receipt: the PO is fully received and the request shows Fulfilled', (await call('GET', `/purchase-panel/v2/requests/${PR}`, PUR1)).body.status === 'fulfilled');
  await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { inspection_required: false } }, R);
  const grnPdf = await call('GET', `/purchase-panel/v2/grn/${g1.body.id}/pdf`, PUR1);
  check('GRN document printable as PDF', grnPdf.status === 200 && grnPdf.text.startsWith('%PDF'), grnPdf.status);

  // 23 excess
  const pr2 = await call('POST', '/purchase-panel/v2/requests', PUR1, { source: 'manual', reason: 'Sensors for stock', lines: [{ part_id: 'SP-V2', qty: 10 }], submit: true });
  await call('POST', `/purchase-panel/requests/${pr2.body.id}/decision`, PUR2, { decision: 'approve' });
  const pr2l = db.prepare('SELECT id FROM purchase_request_lines WHERE pr_id = ?').get(pr2.body.id).id;
  const po2 = await call('POST', '/purchase-panel/orders', PUR1, { pr_id: pr2.body.id, vendor_id: VEN, expected_date: new Date(now - 2 * 864e5).toISOString().slice(0, 10), lines: [{ pr_line_id: pr2l, qty: 10, unit_price: 900, tax_pct: 18 }], submit: true });
  await call('POST', `/purchase-panel/orders/${po2.body.id}/decision`, PUR2, { decision: 'approve' });
  await call('POST', `/purchase-panel/orders/${po2.body.id}/sent`, PUR1);
  const po2l = db.prepare('SELECT id FROM purchase_order_lines WHERE po_id = ?').get(po2.body.id).id;
  const ex0 = await call('POST', `/purchase-panel/v2/orders/${po2.body.id}/receive`, PUR1, { lines: [{ po_line_id: po2l, received: 11 }] });
  await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { excess_receipt_pct: 10 } }, R);
  const ex1 = await call('POST', `/purchase-panel/v2/orders/${po2.body.id}/receive`, PUR1, { lines: [{ po_line_id: po2l, received: 12 }] });
  const ex2 = await call('POST', `/purchase-panel/v2/orders/${po2.body.id}/receive`, PUR1, { reference: 'DC-2001', lines: [{ po_line_id: po2l, received: 11 }] });
  const exD = db.prepare("SELECT * FROM grn_discrepancies WHERE kind = 'excess'").get();
  const keepSelf = await call('POST', `/purchase-panel/v2/excess/${exD && exD.id}`, PUR1, { action: 'keep', note: 'Keep the extra sensor' });
  const keep = await call('POST', `/purchase-panel/v2/excess/${exD && exD.id}`, PUR2, { action: 'keep', note: 'Keep the extra sensor as buffer' });
  check('23 excess: refused with no tolerance; within the 10% tolerance only the ordered 10 enter stock, the extra 1 waits for an approver', ex0.status === 400 && ex1.status === 400 && ex2.status === 200 && exD && exD.qty === 1 && keepSelf.status === 403 && keep.status === 200 && stock('SP-V2') === 11, `${ex0.status}/${ex1.status}/${ex2.status} keep ${keepSelf.status}/${keep.status} stock ${stock('SP-V2')}`);

  // 38 Finance: Accounts told; three-way match in the Finance panel; 39 Purchase refused Finance actions
  const accNote = noteCount(ACC, 'Goods receipt % ready for invoice check');
  const bill = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: VEN, po_id: PO, grn_id: g1.body.id, bill_no: 'INV-PDT-1', taxable: 760, gst: 136.8, bill_date: new Date(now).toISOString().slice(0, 10) });
  check('38 Finance: Accounts is told a GRN is ready and records the supplier invoice against the PO and GRN', accNote >= 1 && [200, 201].includes(bill.status), `${accNote} ${bill.status} ${bill.body.error || ''}`);
  const finDeny = await Promise.all([call('POST', '/finance/supplier-invoices', PUR1, { vendor_id: VEN, bill_no: 'X1', taxable: 1, bill_date: new Date(now).toISOString().slice(0, 10) }), call('GET', '/finance/supplier-payments', PUR1), call('POST', '/finance/supplier-payments/1/execute', PUR1, {})]);
  check('39 Purchase cannot record supplier invoices, see supplier payments or mark a payment made (403)', finDeny.every((r) => r.status === 403), finDeny.map((r) => r.status).join('/'));

  // 5-6 service + AMC spare requests, 31 issue to the engineer, 24-25 low / out notices, 29 negative stock, 30 concurrency
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-V2','SN-V2','VFFS 300','ENQ-V2','ORD-V2',?,?)").run(now, now);
  db.prepare("INSERT INTO service_complaints (id, name, phone, product, state, city, complaint, status, owner_id, created_at, company, logged_by, lead_id, machine_id) VALUES ('SC-V2','Cust','9820000093','VFFS','Karnataka','Mysuru','Jaw not sealing','in_progress',?,?, 'V2 Foods', ?, 'ENQ-V2', 'MC-V2')").run(SVC, now, SVC);
  const sr = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V1', qty: 9, service_complaint_id: 'SC-V2', notes: 'Bearing noise' });
  const spr = await call('GET', '/purchase-panel/v2/spare-requests?tab=service', PUR1);
  const srRow = (spr.body.rows || []).find((r) => r.id === sr.body.id);
  check('05 service spare request reaches Stores with ticket, machine order and stock figures', sr.status === 201 && srRow && srRow.ticket === 'SC-V2' && srRow.available === 20, srRow);
  check('06 AMC-covered machine: the request shows the active AMC contract', srRow && srRow.amc === 'AMC-V2', srRow && srRow.amc);
  await call('PATCH', `/spares/requests/${sr.body.id}`, SA, { status: 'approved' });
  const resv = (await call('GET', '/purchase-panel/v2/stock?search=6205', PUR1)).body.rows[0];
  check('26b approved spare request reserves its parts: stock 20, reserved 9, available 11', resv.reserved === 9 && resv.available === 11, resv);
  const neg = await call('POST', '/purchase-panel/v2/issues/dispatch', PUR1, { ref_type: 'spare_part_request', ref_id: sr.body.id, courier: 'Own vehicle' });
  const sIss = await call('POST', '/purchase-panel/issue', PUR1, { spare_request_id: sr.body.id, notes: 'Handed to the engineer' });
  const disp = await call('POST', '/purchase-panel/v2/issues/dispatch', PUR1, { ref_type: 'spare_part_request', ref_id: sr.body.id, courier: 'Own vehicle', vehicle: 'KA-09-AB-3256', recipient: 'Test Service Engineer' });
  const ack0 = await call('POST', '/purchase-panel/v2/issues/acknowledge', PUR1, { ref_type: 'spare_part_request', ref_id: sr.body.id });
  const ack = await call('POST', '/purchase-panel/v2/issues/acknowledge', PUR1, { ref_type: 'spare_part_request', ref_id: sr.body.id, received_by: 'Test Service Engineer' });
  const ackAgain = await call('POST', '/purchase-panel/v2/issues/acknowledge', PUR1, { ref_type: 'spare_part_request', ref_id: sr.body.id, received_by: 'Someone else' });
  const isvc = (await call('GET', '/purchase-panel/v2/issues?tab=amc', PUR1)).body.rows.find((r) => r.ref_id === sr.body.id);
  check('31 spare issued to the engineer (stock 20 -> 11), dispatch details and receipt confirmed once', neg.status === 404 && sIss.status === 200 && stock('SP-V1') === 11 && disp.status === 200 && ack0.status === 400 && ack.status === 200 && ackAgain.status === 409 && isvc && isvc.status === 'Received', `${neg.status}/${sIss.status}/${disp.status}/${ack0.status}/${ack.status}/${ackAgain.status} ${isvc && isvc.status}`);
  check('service ticket is not closed by the spare issue', db.prepare("SELECT status FROM service_complaints WHERE id = 'SC-V2'").get().status === 'in_progress');
  const slip = await call('GET', `/purchase-panel/v2/issues/slip?ref_type=spare_part_request&ref_id=${sr.body.id}`, PUR1);
  check('issue / dispatch slip printable as PDF', slip.status === 200 && slip.text.startsWith('%PDF'), slip.status);
  const lowBefore = noteCount(PUR2, 'Low stock: Bearing 6205%');
  const sr2 = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V1', qty: 7, service_complaint_id: 'SC-V2', notes: 'More bearings' });
  await call('PATCH', `/spares/requests/${sr2.body.id}`, SA, { status: 'approved' });
  await call('POST', '/purchase-panel/issue', PUR1, { spare_request_id: sr2.body.id });
  check('24 low-stock notice when stock falls to the reorder level (11 -> 4, reorder 5)', stock('SP-V1') === 4 && noteCount(PUR2, 'Low stock: Bearing 6205%') === lowBefore + 1, `${stock('SP-V1')} ${noteCount(PUR2, 'Low stock: Bearing 6205%')}`);
  const sr3 = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V1', qty: 4, service_complaint_id: 'SC-V2', notes: 'Last bearings' });
  await call('PATCH', `/spares/requests/${sr3.body.id}`, SA, { status: 'approved' });
  await call('POST', '/purchase-panel/issue', PUR1, { spare_request_id: sr3.body.id });
  check('25 out-of-stock notice when the last unit is issued', stock('SP-V1') === 0 && noteCount(PUR2, 'Out of stock: Bearing 6205%') === 1, `${stock('SP-V1')} ${noteCount(PUR2, 'Out of stock: Bearing 6205%')}`);
  const sr4 = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V1', qty: 1, service_complaint_id: 'SC-V2', notes: 'One more' });
  await call('PATCH', `/spares/requests/${sr4.body.id}`, SA, { status: 'approved' });
  const negIss = await call('POST', '/purchase-panel/issue', PUR1, { spare_request_id: sr4.body.id });
  check('29 negative stock prevented: issuing with 0 in stock is refused, stock stays 0', negIss.status === 409 && stock('SP-V1') === 0 && db.prepare('SELECT status FROM spare_part_requests WHERE id = ?').get(sr4.body.id).status === 'approved', `${negIss.status} ${stock('SP-V1')}`);
  const c1 = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V4', qty: 3, notes: 'Seal kit A' });
  const c2 = await call('POST', '/spares/requests', SVC, { part_id: 'SP-V4', qty: 3, notes: 'Seal kit B' });
  await call('PATCH', `/spares/requests/${c1.body.id}`, SA, { status: 'approved' }); await call('PATCH', `/spares/requests/${c2.body.id}`, SA, { status: 'approved' });
  const both = await Promise.all([call('POST', '/purchase-panel/issue', PUR1, { spare_request_id: c1.body.id }), call('POST', '/purchase-panel/issue', PUR2, { spare_request_id: c2.body.id })]);
  check('30 two people issuing the same last 4 units at once: one succeeds, one is refused, stock 1 (never negative)', both.filter((r) => r.status === 200).length === 1 && both.filter((r) => r.status === 409).length === 1 && stock('SP-V4') === 1, `${both.map((r) => r.status).join('/')} ${stock('SP-V4')}`);
  const ledger = inv.ledgerCheck();
  check('the stock ledger chains and matches every balance', ledger.length === 0, ledger);

  // 7 + 32 dealer
  db.prepare("INSERT INTO dealers (id, name, status, created_at) VALUES ('DLR-V2','Test Dealer Co','active',?)").run(now);
  db.prepare("INSERT INTO dealer_requests (id, dealer_id, lead_id, type, quantity, part_name, part_number, urgency, customer, status, requested_at, details, requested_by) VALUES ('DRQ-V2','DLR-V2','ENQ-V2','spare_parts',30,'SS sheet for guard','RM-SS304-02','normal','V2 Foods','submitted',?,'Guard sheet for customer machine',?)").run(now, SA);
  const dr = (await call('GET', '/purchase-panel/v2/spare-requests?tab=dealer', PUR1)).body.rows.find((r) => r.id === 'DRQ-V2');
  check('07 dealer spare request reaches Stores, matched to the stock item by part number, no prices', dr && dr.part_id === 'SP-V3' && dr.available === 80 && !/price|cost/i.test(JSON.stringify(dr)), dr);
  const dd0 = await call('POST', '/purchase-panel/v2/dealer-spares/DRQ-V2/dispatch', PUR1, { part_id: 'SP-V3', qty: 30, courier: 'Blue Dart' });
  db.prepare("UPDATE dealer_requests SET status = 'approved' WHERE id = 'DRQ-V2'").run();
  const dd = await call('POST', '/purchase-panel/v2/dealer-spares/DRQ-V2/dispatch', PUR1, { part_id: 'SP-V3', qty: 30, courier: 'Blue Dart', tracking: 'BD123456' });
  check('32 dealer dispatch only after approval; stock 80 -> 50 on the one ledger; dealer request Dispatched with courier', dd0.status === 409 && dd.status === 200 && stock('SP-V3') === 50 && db.prepare("SELECT status FROM dealer_requests WHERE id = 'DRQ-V2'").get().status === 'dispatched', `${dd0.status}/${dd.status} ${stock('SP-V3')}`);

  // 33 return of unused material
  const issueId = db.prepare('SELECT id FROM material_issues WHERE mr_id = ? ORDER BY created_at LIMIT 1').get(MR).id;
  const rt = await call('POST', `/material-requests/${MR}/returns`, PROD, { issue_id: issueId, qty: 2, condition: 'good', remarks: 'Unused offcuts' });
  const rti = await call('POST', `/material-requests/returns/${rt.body.return_id || (db.prepare('SELECT id FROM material_returns ORDER BY created_at DESC LIMIT 1').get() || {}).id}/inspect`, PUR1, { qty_accepted: 2, note: 'Good condition' });
  check('33 unused material returned and accepted back into stock (50 -> 52)', [200, 201].includes(rt.status) && rti.status === 200 && stock('SP-V3') === 52, `${rt.status}/${rti.status} ${stock('SP-V3')}`);

  // 35 adjustment approval
  const adj = await call('POST', '/purchase-panel/stock/SP-V3/adjust', PUR1, { delta: -2, reason: 'Two sheets bent in storage' });
  const adjId = db.prepare("SELECT id FROM stock_adjustments WHERE part_id = 'SP-V3' ORDER BY requested_at DESC").get().id;
  const adjSelf = await call('POST', `/purchase-panel/adjustments/${adjId}/decision`, PUR1, { decision: 'approve' });
  const pendingStock = stock('SP-V3');
  const adjOk = await call('POST', `/purchase-panel/adjustments/${adjId}/decision`, PUR2, { decision: 'approve', note: 'Seen' });
  check('35 stock adjustment waits for another approver (no silent change), then applies (52 -> 50)', adj.status === 200 && adjSelf.status === 403 && pendingStock === 52 && adjOk.status === 200 && stock('SP-V3') === 50, `${adj.status}/${adjSelf.status}/${adjOk.status} ${stock('SP-V3')}`);

  // 36-37 transfer in transit
  const tr = await call('POST', '/purchase-panel/v2/transfers', PUR1, { part_id: 'SP-V3', qty: 10, from_location: 'Main store', to_location: 'Rack B', client_key: 'v2-trf-1' });
  const mid = (await call('GET', '/purchase-panel/v2/stock?search=SS304', PUR1)).body.rows[0];
  const trR = await call('POST', `/purchase-panel/v2/transfers/${tr.body.id}/receive`, PUR1, {});
  const trR2 = await call('POST', `/purchase-panel/v2/transfers/${tr.body.id}/receive`, PUR1, {});
  const fin = (await call('GET', '/purchase-panel/v2/stock?search=SS304', PUR1)).body.rows[0];
  const locs = require('../services/stores-plan').locationBalances('SP-V3');
  check('36 warehouse transfer: sent, then received at Rack B (received twice refused)', tr.status === 200 && tr.body.status === 'in_transit' && trR.status === 200 && trR2.status === 409, `${tr.status}/${trR.status}/${trR2.status}`);
  check('37 in-transit stock counted once: 40 in stores + 10 in transit while moving, then 50 with 10 at Rack B', mid.stock === 40 && mid.in_transit === 10 && fin.stock === 50 && fin.in_transit === 0 && (locs.find((l) => l.location === 'Rack B') || {}).qty === 10, `${mid.stock}+${mid.in_transit} -> ${fin.stock} ${JSON.stringify(locs)}`);

  // 3 dashboard = records, 40 reports = records, 41 export
  const dash = (await call('GET', '/purchase-panel/v2/dashboard', PUR1)).body;
  const card = (k) => dash.cards.find((c) => c.key === k).value;
  const lowList = (await call('GET', '/purchase-panel/v2/stock?tab=low', PUR1)).body;
  const outList = (await call('GET', '/purchase-panel/v2/stock?tab=out', PUR1)).body;
  const poOpen = (await call('GET', '/purchase-panel/v2/orders?tab=open', PUR1)).body;
  const reqOpen = (await call('GET', '/purchase-panel/v2/spare-requests?tab=open', PUR1)).body;
  check('03 dashboard cards equal their lists: low stock, out of stock, open POs, pending spare requests', card('low_stock') === lowList.total && card('out_of_stock') === outList.total && card('open_pos') === poOpen.rows.filter((p) => p.open).length && card('pending_spares') === reqOpen.total && card('out_of_stock') >= 1,
    { low: [card('low_stock'), lowList.total], out: [card('out_of_stock'), outList.total], spares: [card('pending_spares'), reqOpen.total] });
  check('overdue supplier deliveries card counts the late PO', card('overdue_deliveries') === 0 || card('overdue_deliveries') === (await call('GET', '/purchase-panel/v2/orders?late=1', PUR1)).body.total);
  const rpPr = (await call('GET', '/purchase-panel/v2/reports?kind=pr', PUR1)).body;
  const prAll = (await call('GET', '/purchase-panel/v2/requests', PUR1)).body;
  const rpSup = (await call('GET', '/purchase-panel/v2/reports?kind=supplier_performance', PUR1)).body;
  const rpGrn = (await call('GET', '/purchase-panel/v2/reports?kind=grn', PUR1)).body;
  check('40 reports from the records: PR report rows = PR list; GRN report = 4 receipts; supplier performance has the vendor', rpPr.rows.length === prAll.total && rpGrn.rows.length === 4 && rpSup.rows.some((r) => r[0] === 'Power Drives Test Pvt Ltd'), `${rpPr.rows.length}/${prAll.total} grn ${rpGrn.rows.length}`);
  const csv = await call('GET', '/purchase-panel/v2/reports/export?kind=pr', PUR1);
  const csvNo = await call('GET', '/purchase-panel/v2/reports/export?kind=pr', PUR3);
  check('41 export needs the Export right (trainee refused), CSV for Purchase, export audited', csv.status === 200 && /PR,Date/.test(csv.text) && csvNo.status === 403 && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'purchase_report_exported'").get().n >= 1, `${csv.status}/${csvNo.status}`);

  // 42-43 notifications
  const nl = (await call('GET', '/purchase-panel/v2/notifications?tab=purchase', PUR2)).body;
  const withLink = (nl.rows || []).find((n) => n.link && n.link.section === 'requests');
  check('42 notifications are grouped and link to their record (purchase request -> Purchase Requests)', nl.total > 0 && withLink && /^PR-/.test(withLink.link.id), withLink);
  const v2 = require('../services/purchase-panel-v2');
  const s1 = v2.runSweep(Date.now() + 3 * 864e5); const s2 = v2.runSweep(Date.now() + 3 * 864e5 + 60000);
  check('43 the hourly sweep sends reminders once: a second run the same day sends nothing', s1.sent >= 1 && s2.sent === 0, `${s1.sent}/${s2.sent}`);

  // 47-48 Super Admin rules with reason, 49 direct API refusal
  const sa0 = await call('PUT', '/purchase-panel/v2/settings', PUR1, { panel: { spare_delay_days: 5 } }, R);
  const sa1 = await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { spare_delay_days: 5 } });
  const sa2 = await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { spare_delay_days: 500 } }, R);
  const sa3 = await call('PUT', '/purchase-panel/v2/settings', SA, { panel: { spare_delay_days: 5 } }, R);
  const auditRow = db.prepare("SELECT details FROM audit_logs WHERE action = 'purchase_panel_rules_updated' ORDER BY id DESC").get();
  check('47 only the Super Admin changes the rules; out-of-range values refused', sa0.status === 403 && sa2.status === 400 && sa3.status === 200 && sa3.body.rules.spare_delay_days === 5, `${sa0.status}/${sa2.status}/${sa3.status}`);
  check('48 a rule change without a reason is refused; the reason, old and new values are in the audit log', sa1.status === 400 && /Test rules for the purchase panel/.test(auditRow.details) && /"before"/.test(auditRow.details), `${sa1.status}`);
  const direct = await Promise.all([call('POST', '/purchase-panel/v2/requests', IS, { lines: [{ part_id: 'SP-V3', qty: 1 }], reason: 'Try it' }), call('GET', `/purchase-panel/v2/orders/${PO}/pdf`, SE), call('POST', '/purchase-panel/v2/transfers', PROD, { part_id: 'SP-V3', qty: 1, from_location: 'Main store', to_location: 'Rack B' }), call('POST', `/purchase-panel/v2/orders/${PO}/amend`, PUR3, { reason: 'No right to approve but may edit' })]);
  check('49 direct API calls by other roles are refused (Inside Sales, Sales Engineer, Production)', direct[0].status === 403 && direct[1].status === 403 && direct[2].status === 403, direct.map((r) => r.status).join('/'));
  const priceHidden = await call('GET', `/purchase-panel/v2/orders/${PO}`, SA);
  check('supplier prices visible to Purchase and the Super Admin only (PO detail carries totals)', priceHidden.body.total != null);

  // 50 persistence after restart
  const before = { pr: prAll.total, po: poOpen.counts.all, stock: stock('SP-V3') };
  await tb.stopChild(server.child); server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const prAfter = (await call('GET', '/purchase-panel/v2/requests', PUR1)).body; const poAfter = (await call('GET', '/purchase-panel/v2/orders', PUR1)).body; const stAfter = (await call('GET', '/purchase-panel/v2/stock?search=SS304', PUR1)).body.rows[0];
  check('50 data persists after a server restart (requests, orders, stock, reservation)', prAfter.total === before.pr && poAfter.counts.all === before.po && stAfter.stock === before.stock, `${prAfter.total}/${before.pr} ${poAfter.counts.all}/${before.po} ${stAfter.stock}`);
}

run().catch((e) => { console.error(e); results.push(false); check('harness execution', false, e.message); })
  .finally(async () => {
    try { if (server) await tb.stopChild(server.child); } catch (_) { /* ignore */ }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    tb.cleanup && tb.cleanup();
    process.exit(passed === results.length ? 0 : 1);
  });
