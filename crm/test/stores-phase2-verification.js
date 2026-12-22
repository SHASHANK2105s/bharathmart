'use strict';

/**
 * Phase 2, Purchase / Stores (spec 2.13, 3 Dec 2026). Isolated DB / server.
 * Covers: Super Admin rules (locations, self-approval exception), vendor financial fields restricted, PR estimated price
 * + MR link, PO tax / terms / payment terms restricted, no self-approval (and the audited exception), GRN with damaged /
 * rejected / missing / batch / partial / inspect-later, discrepancies resolved separately, low / out-of-stock notices,
 * transfers between stores, adjustments with approval, reconciliation (stale count refused), 13-card dashboard with
 * filtered lists, reports + valuation right + export right (CSV-safe), vendor bills, documents, overdue sweep, the
 * MR -> PR -> PO -> GRN chain, Production kept out, ledger consistency and audit.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'stores-phase2', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text(), headers: res.headers };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
async function upload(route, uid, fields, file) {
  const fd = new FormData(); Object.entries(fields).forEach(([k, v]) => fd.append(k, String(v)));
  if (file) fd.append('file', new Blob([file.content]), file.name);
  const res = await fetch(`${server.baseUrl}/api${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const stock = (id) => db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(id).stock_qty;
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',NULL,NULL,1,0,?)");
  const PUR1 = U.run('Stores Officer', 'st1@p2.test', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head', 'st2@p2.test', 'purchase_stores', now).lastInsertRowid;
  const PUR3 = U.run('Stores Trainee', 'st3@p2.test', 'purchase_stores', now).lastInsertRowid;
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ purchase_inventory: ['V', 'C', 'E'] }), PUR3); // no approve, no export
  const SA = users.admin; const PROD = users.production; const SE = users.seKA;
  require('../services/machine-type').ensureColumn();
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-S2','Buyer','S2 Foods','9820000002','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-S2','ENQ-S2','VFFS machine','900000',?, 'confirmed','Production & Dispatch','in_production','pending')").run(now);
  const P = db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, created_at) VALUES (?,?,?,?,?,?,?,?,?)");
  P.run('SP-S2-1', 'Sealing jaw', 'SJ-21', 'pcs', 0, 0, 4500, 1800, now);
  P.run('SP-S2-2', 'Heater', 'HT-21', 'pcs', 0, 5, 900, 300, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- Super Admin rules
  const r0 = await call('PUT', '/purchase-panel/config', PUR2, { locations: ['X'] });
  const r1 = await call('PUT', '/purchase-panel/config', SA, { locations: ['Main store', 'Rack B', 'Site store'], self_approval_exception: false });
  check('rules: only the Super Admin sets the store locations and the self-approval exception', r0.status === 403 && r1.status === 200 && r1.body.rules.locations.length === 3, `${r0.status} ${r1.status}`);

  // ---- vendors: financial fields restricted
  const v0 = await call('POST', '/purchase-panel/vendors', PUR1, { name: 'Bank Vendor', bank_account: '123456789' });
  const v1 = await call('POST', '/purchase-panel/vendors', PUR1, { name: 'Steel House', code: 'STH', phone: '9845000000', email: 'a@b.in', gstin: '29AAACS1234K1Z9', categories: 'Sheets' });
  const VEN = v1.body.id;
  const vb = await call('PATCH', `/purchase-panel/vendors/${VEN}`, SA, { bank_name: 'HDFC', bank_account: '50100012345678', bank_ifsc: 'HDFC0001234', payment_terms: '30 days from GRN' });
  const vBad = await call('PATCH', `/purchase-panel/vendors/${VEN}`, SA, { bank_ifsc: 'BAD' });
  const listP = await call('GET', '/purchase-panel/vendors', PUR1);
  const detP = await call('GET', `/purchase-panel/vendors/${VEN}`, PUR1);
  const detS = await call('GET', `/purchase-panel/vendors/${VEN}`, SA);
  check('vendors: bank details and payment terms need the vendor financial right; Purchase never sees them; the Super Admin does', v0.status === 403 && v1.status === 200 && v1.body.code === 'STH' && vb.status === 200 && vBad.status === 400
    && !/50100012345678|30 days/.test(JSON.stringify(listP.body)) && !/50100012345678/.test(JSON.stringify(detP.body)) && detS.body.vendor.bank_account === '50100012345678' && detS.body.vendor.payment_terms === '30 days from GRN', `${v0.status} ${v1.status} ${vb.status} ${vBad.status}`);

  // ---- MR -> PR (linked) -> PO -> GRN
  const mr = await call('POST', '/material-requests', PROD, { order_id: 'ORD-S2', lines: [{ part_id: 'SP-S2-1', qty: 10 }], reason: 'Jaw set', priority: 'high', client_key: 's2-mr' });
  const MR = mr.body.id; const L = mr.body.lines[0].id;
  const toPur = await call('POST', `/material-requests/${MR}/lines/${L}/decision`, PUR1, { decision: 'purchase', note: 'No stock' });
  const prRow = db.prepare('SELECT * FROM purchase_requests WHERE mr_id = ?').get(MR);
  check('MR: sending a line to Purchase raises a PR linked to the MR', mr.status === 201 && toPur.status === 200 && prRow && prRow.status === 'submitted', `${mr.status} ${toPur.status}`);
  const prSelf = await call('POST', `/purchase-panel/requests/${prRow.id}/decision`, PUR1, { decision: 'approve' });
  const prOk = await call('POST', `/purchase-panel/requests/${prRow.id}/decision`, PUR2, { decision: 'approve' });
  check('PR: no self-approval; another approver approves', prSelf.status === 403 && prOk.status === 200, `${prSelf.status} ${prOk.status}`);
  const pr2 = await call('POST', '/purchase-panel/requests', PUR1, { reason: 'Heater stock for service', lines: [{ part_id: 'SP-S2-2', qty: 8, est_price: 320 }], submit: true });
  const pr2Stores3 = await call('GET', '/purchase-panel/requests?status=all', PUR1);
  check('PR: estimated price is kept for Purchase', pr2.status === 200 && pr2Stores3.body.items.find((r) => r.id === pr2.body.id).lines[0].est_price === 320, String(pr2.status));

  const poPay = await call('POST', '/purchase-panel/orders', PUR1, { pr_id: prRow.id, vendor_id: VEN, payment_terms: 'Advance', expected_date: new Date(now + 5 * 86400000).toISOString().slice(0, 10) });
  const po = await call('POST', '/purchase-panel/orders', PUR1, { pr_id: prRow.id, vendor_id: VEN, terms: 'Delivery at Bengaluru works, packed', expected_date: new Date(now - 2 * 86400000).toISOString().slice(0, 10), lines: [{ pr_line_id: db.prepare('SELECT id FROM purchase_request_lines WHERE pr_id = ?').get(prRow.id).id, unit_price: 1000, tax_pct: 18 }] });
  const PO = po.body.id; const POL = po.body.lines[0].id;
  const poRow = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(PO);
  check('PO: rate, tax and terms are kept; payment terms need the vendor financial right and are copied from the vendor', poPay.status === 403 && po.status === 200 && po.body.value_with_tax === 11800 && poRow.terms && poRow.payment_terms === '30 days from GRN' && po.body.payment_terms === undefined, `${poPay.status} ${po.status} ${po.body.value_with_tax}`);
  const early = await call('POST', `/purchase-panel/orders/${PO}/sent`, PUR1);
  await call('POST', `/purchase-panel/orders/${PO}/submit`, PUR1);
  const poSelf = await call('POST', `/purchase-panel/orders/${PO}/decision`, PUR1, { decision: 'approve' });
  const poOk = await call('POST', `/purchase-panel/orders/${PO}/decision`, PUR2, { decision: 'approve' });
  const sent = await call('POST', `/purchase-panel/orders/${PO}/sent`, PUR1);
  check('PO: cannot be released before approval; no self-approval; approved by another, then released', early.status === 409 && poSelf.status === 403 && poOk.status === 200 && sent.status === 200, `${early.status} ${poSelf.status} ${poOk.status} ${sent.status}`);

  // GRN 1: partial, damaged, rejected, missing, batch, location
  const g1 = await call('POST', `/purchase-panel/orders/${PO}/receive`, PUR1, { reference: 'DC-1', lines: [{ po_line_id: POL, received: 6, invoiced: 7, accepted: 4, damaged: 1, batch: 'B-77', location: 'Rack B', remarks: 'One dented, one wrong size' }] });
  const disc = db.prepare('SELECT kind, qty FROM grn_discrepancies WHERE po_id = ? ORDER BY kind').all(PO).map((d) => `${d.kind}:${d.qty}`).join(',');
  const mvG = db.prepare("SELECT * FROM stock_movements WHERE part_id = 'SP-S2-1' AND type = 'grn'").get();
  check('GRN: only accepted goods enter stock (at the chosen store, with batch); rejected, damaged and missing quantities are recorded separately', g1.status === 200 && stock('SP-S2-1') === 4 && mvG.location === 'Rack B' && mvG.batch === 'B-77' && disc === 'damaged:1,missing:1,rejected:1' && db.prepare('SELECT status FROM purchase_orders WHERE id = ?').get(PO).status === 'partly_received', `${g1.status} ${disc}`);
  check('GRN notices: quantity mismatch, damaged / rejected goods, and goods received for the MR', notes(PUR2, 'Quantity mismatch:%') === 1 && notes(PUR2, 'Damaged / rejected goods:%') === 1 && notes(PROD, `Goods received for ${MR}`) === 1);
  const over = await call('POST', `/purchase-panel/orders/${PO}/receive`, PUR1, { lines: [{ po_line_id: POL, received: 7 }] });
  const g2 = await call('POST', `/purchase-panel/orders/${PO}/receive`, PUR1, { inspect_later: true, lines: [{ po_line_id: POL, received: 3 }] });
  const GRN2 = g2.body.grn_id;
  const over2 = await call('POST', `/purchase-panel/orders/${PO}/receive`, PUR1, { lines: [{ po_line_id: POL, received: 4 }] });
  check('GRN: partial deliveries; goods waiting for inspection are not in stock yet and count against what is still due', over.status === 400 && g2.status === 200 && stock('SP-S2-1') === 4 && over2.status === 400 && db.prepare('SELECT inspection_status FROM goods_receipts WHERE id = ?').get(GRN2).inspection_status === 'pending', `${over.status} ${g2.status} ${over2.status}`);
  const glId = db.prepare('SELECT id FROM goods_receipt_lines WHERE grn_id = ?').get(GRN2).id;
  const insNo = await call('POST', `/purchase-panel/grn/${GRN2}/inspect`, PUR1, { lines: [] });
  const ins = await call('POST', `/purchase-panel/grn/${GRN2}/inspect`, PUR1, { lines: [{ line_id: glId, accepted: 3 }] });
  const ins2 = await call('POST', `/purchase-panel/grn/${GRN2}/inspect`, PUR1, { lines: [{ line_id: glId, accepted: 3 }] });
  check('GRN inspection: every line needs a result; accepted goods enter stock once', insNo.status === 400 && ins.status === 200 && stock('SP-S2-1') === 7 && ins2.status === 409, `${insNo.status} ${ins.status} ${ins2.status}`);
  const dId = db.prepare("SELECT id FROM grn_discrepancies WHERE po_id = ? AND kind = 'damaged'").get(PO).id;
  const resNo = await call('POST', `/purchase-panel/discrepancies/${dId}/resolve`, PUR1, { resolution: 'credit_note' });
  const res = await call('POST', `/purchase-panel/discrepancies/${dId}/resolve`, PUR1, { resolution: 'credit_note', note: 'Credit note CN-55 from Steel House' });
  check('discrepancy: resolution needs a note; a credit note closes that quantity on the PO (still due 3 -> 2)', resNo.status === 400 && res.status === 200 && db.prepare('SELECT qty FROM purchase_order_lines WHERE id = ?').get(POL).qty === 9, `${resNo.status} ${res.status}`);

  // ---- adjustments with approval
  const adj = await call('POST', '/purchase-panel/stock/SP-S2-2/adjust', PUR1, { delta: 6, reason: 'Opening count in rack C', client_key: 'adj-1' });
  const adjDup = await call('POST', '/purchase-panel/stock/SP-S2-2/adjust', PUR1, { delta: 6, reason: 'Opening count in rack C', client_key: 'adj-1' });
  const ADJ = adj.body.adjustment.id;
  const aSelf = await call('POST', `/purchase-panel/adjustments/${ADJ}/decision`, PUR1, { decision: 'approve' });
  const aNoRight = await call('POST', `/purchase-panel/adjustments/${ADJ}/decision`, PUR3, { decision: 'approve' });
  const aRejNo = await call('POST', `/purchase-panel/adjustments/${ADJ}/decision`, PUR2, { decision: 'reject' });
  const before = stock('SP-S2-2');
  const aOk = await call('POST', `/purchase-panel/adjustments/${ADJ}/decision`, PUR2, { decision: 'approve' });
  const aTwice = await call('POST', `/purchase-panel/adjustments/${ADJ}/decision`, PUR2, { decision: 'approve' });
  check('adjustment: a request (double submit returns the same one); not by the requester or someone without approve; rejection needs a reason; stock moves only on approval, once', adj.status === 200 && adjDup.body.duplicate === true && aSelf.status === 403 && aNoRight.status === 403 && aRejNo.status === 400 && before === 0 && aOk.status === 200 && stock('SP-S2-2') === 6 && aTwice.status === 409, `${aSelf.status} ${aNoRight.status} ${aRejNo.status} ${aOk.status} ${aTwice.status}`);
  const prodAdj = await call('POST', '/purchase-panel/stock/SP-S2-2/adjust', PROD, { delta: 5, reason: 'Production wants it' });
  const prodDash = await call('GET', '/purchase-panel/dashboard', PROD);
  check('Production cannot adjust stock or open the Stores dashboard', prodAdj.status === 403 && prodDash.status === 403, `${prodAdj.status} ${prodDash.status}`);

  // ---- low / out of stock notices (heater reorder level 5, stock 6)
  const lowAdj = await call('POST', '/purchase-panel/stock/SP-S2-2/adjust', SA, { delta: -2, reason: 'Two heaters burnt at test' });
  const outAdj = await call('POST', '/purchase-panel/stock/SP-S2-2/adjust', SA, { delta: -4, reason: 'Sent back to vendor for repair' });
  check('alerts: crossing the reorder level and reaching zero tell Stores', lowAdj.status === 200 && outAdj.status === 200 && notes(PUR1, 'Low stock: Heater') === 1 && notes(PUR1, 'Out of stock: Heater') === 1);

  // ---- transfers (sealing jaw: 7 at Rack B)
  const locs0 = (await call('GET', '/purchase-panel/stock/SP-S2-1/locations', PUR1)).body.locations;
  const tSame = await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 1, from_location: 'Rack B', to_location: 'Rack B' });
  const tUnknown = await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 1, from_location: 'Rack B', to_location: 'Moon' });
  const tMore = await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 5, from_location: 'Rack B', to_location: 'Site store' });
  const tOk = await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 2, from_location: 'Rack B', to_location: 'Site store', client_key: 'trf-1' });
  const tDup = await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 2, from_location: 'Rack B', to_location: 'Site store', client_key: 'trf-1' });
  const at = (list, l) => (list.find((x) => x.location === l) || {}).qty || 0;
  check('transfer: between two known stores, never more than the store holds; total stock unchanged; double submit not repeated', at(locs0, 'Rack B') === 4 && at(locs0, 'Main store') === 3 && tSame.status === 400 && tUnknown.status === 400 && tMore.status === 409 && tOk.status === 200 && tDup.body.duplicate === true && at(tOk.body.locations, 'Rack B') === 2 && at(tOk.body.locations, 'Site store') === 2 && stock('SP-S2-1') === 7, `${tSame.status} ${tUnknown.status} ${tMore.status} ${tOk.status} ${JSON.stringify(locs0)}`);

  // ---- reconciliation
  const cNo = await call('POST', '/purchase-panel/reconciliations', PUR1, { location: 'Site store', lines: [{ part_id: 'SP-S2-1', counted: 1 }] });
  const c1 = await call('POST', '/purchase-panel/reconciliations', PUR1, { location: 'Site store', lines: [{ part_id: 'SP-S2-1', counted: 1, reason: 'One missing at count' }] });
  await call('POST', '/purchase-panel/transfers', PUR1, { part_id: 'SP-S2-1', qty: 1, from_location: 'Rack B', to_location: 'Site store' });
  const cStale = await call('POST', `/purchase-panel/reconciliations/${c1.body.id}/decision`, PUR2, { decision: 'approve' });
  const c2 = await call('POST', '/purchase-panel/reconciliations', PUR1, { location: 'Site store', lines: [{ part_id: 'SP-S2-1', counted: 2, reason: 'One missing at recount' }] });
  const cSelf = await call('POST', `/purchase-panel/reconciliations/${c2.body.id}/decision`, PUR1, { decision: 'approve' });
  const cOk = await call('POST', `/purchase-panel/reconciliations/${c2.body.id}/decision`, PUR2, { decision: 'approve' });
  const recMv = db.prepare("SELECT * FROM stock_movements WHERE type = 'reconciliation'").all();
  check('reconciliation: a difference needs a reason; a stale count is refused; no self-approval; approval posts the variance at that store', cNo.status === 400 && c1.status === 200 && c1.body.lines[0].variance === -1 && cStale.status === 409 && cSelf.status === 403 && cOk.status === 200 && recMv.length === 1 && recMv[0].qty === -1 && recMv[0].location === 'Site store' && stock('SP-S2-1') === 6, `${cNo.status} ${c1.status} ${cStale.status} ${cSelf.status} ${cOk.status}`);

  // ---- self-approval exception (configured + audited)
  const pr3 = await call('POST', '/purchase-panel/requests', PUR2, { reason: 'Urgent jaw for breakdown', lines: [{ part_id: 'SP-S2-1', qty: 1 }], submit: true });
  const exOff = await call('POST', `/purchase-panel/requests/${pr3.body.id}/decision`, PUR2, { decision: 'approve' });
  await call('PUT', '/purchase-panel/config', SA, { self_approval_exception: true });
  const exOn = await call('POST', `/purchase-panel/requests/${pr3.body.id}/decision`, PUR2, { decision: 'approve', note: 'Breakdown, approved under the exception' });
  await call('PUT', '/purchase-panel/config', SA, { self_approval_exception: false });
  const exAudit = db.prepare("SELECT details FROM audit_logs WHERE action = 'purchase_request_approved' AND entity_id = ?").get(pr3.body.id);
  check('self-approval: refused by default; allowed only when the Super Admin turns the exception on, and audited as self-approved', exOff.status === 403 && exOn.status === 200 && db.prepare('SELECT self_approved FROM purchase_requests WHERE id = ?').get(pr3.body.id).self_approved === 1 && /"self_approved":true/.test(exAudit.details), `${exOff.status} ${exOn.status}`);

  // ---- dashboard
  const dS = await call('GET', '/purchase-panel/dashboard', SA);
  const dP = await call('GET', '/purchase-panel/dashboard?card=po_awaiting', PUR1);
  const card = (d, k) => (d.body.cards.find((c) => c.key === k) || {}).count;
  const dV = await call('GET', `/purchase-panel/dashboard?card=po_awaiting&vendor=VEN-NONE`, PUR1);
  check('dashboard: 13 cards for the Super Admin (vendor bills need the financial right, so 12 for Purchase); a card opens its list with the same count; the vendor filter applies', dS.body.cards.length === 13 && dP.body.cards.length === 12 && card(dP, 'po_awaiting') === dP.body.items.length && dP.body.items.some((x) => x.id === PO) && card(dV, 'po_awaiting') === 0 && card(dS, 'out_of_stock') >= 1, `${dS.body.cards.length} ${dP.body.cards.length}`);
  const bill0 = await call('PATCH', `/purchase-panel/grn/${g1.body.grn_id}/bill`, PUR1, { bill_no: 'INV-1' });
  const billsBefore = card(dS, 'vendor_bills');
  const bill1 = await call('PATCH', `/purchase-panel/grn/${g1.body.grn_id}/bill`, SA, { bill_no: 'INV-1', bill_date: new Date().toISOString().slice(0, 10), amount: 4720 });
  const billsAfter = card(await call('GET', '/purchase-panel/dashboard', SA), 'vendor_bills');
  check('vendor bills: only with the vendor financial right; recording one clears it from Pending vendor bills', bill0.status === 403 && bill1.status === 200 && billsAfter === billsBefore - 1, `${bill0.status} ${bill1.status} ${billsBefore}->${billsAfter}`);

  // ---- reports
  const rStock = await call('GET', '/purchase-panel/reports?kind=stock', PUR1);
  const rValP = await call('GET', '/purchase-panel/reports?kind=valuation', PUR1);
  const rValS = await call('GET', '/purchase-panel/reports?kind=valuation', SA);
  const rRec = await call('GET', '/purchase-panel/reports?kind=received', PUR1);
  const rBad = await call('GET', '/purchase-panel/reports?kind=rejected_damaged', PUR1);
  check('reports: stock shows reserved / available; valuation only with the valuation right (latest PO rate); received and rejected / damaged reports', rStock.status === 200 && rStock.body.columns.includes('Reserved') && rValP.status === 403 && rValS.status === 200 && rValS.body.rows.find((r) => r[0] === 'SJ-21')[5] === 1000 && rRec.body.rows.length >= 2 && rBad.body.rows.length === 3 && !rStock.body.reports.valuation, `${rValP.status} ${rValS.status}`);
  db.prepare("UPDATE spare_parts SET name = '=HYPERLINK(1)' WHERE id = 'SP-S2-2'").run();
  const ex = await call('GET', '/purchase-panel/reports/export?kind=stock', PUR1);
  const exNo = await call('GET', '/purchase-panel/reports/export?kind=stock', PUR3);
  check('export: needs the export right; CSV cells cannot start a formula; audited', ex.status === 200 && /'=HYPERLINK/.test(ex.text) && exNo.status === 403 && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'stores_report_exported'").get().n === 1, `${ex.status} ${exNo.status}`);

  // ---- documents
  const doc = await upload('/purchase-panel/documents', PUR1, { ref_type: 'po', ref_id: PO, title: 'Vendor quotation' }, { name: 'quote.pdf', content: '%PDF quote' });
  const docBad = await upload('/purchase-panel/documents', PUR1, { ref_type: 'po', ref_id: PO }, { name: 'x.exe', content: 'MZ' });
  const dl = await fetch(`${server.baseUrl}/api/purchase-panel/documents/${doc.body.document_id}`, { headers: { Cookie: `tp_token=${tokenFor(PUR2)}` } });
  check('documents: attach to a PO, bad types refused, download works', doc.status === 200 && docBad.status === 400 && dl.status === 200 && /quote/.test(await dl.text()), `${doc.status} ${docBad.status} ${dl.status}`);

  // ---- overdue sweep (the PO expected 2 days ago)
  const sp = require('../services/stores-plan');
  const s1 = sp.runStoresSweep(); const s2 = sp.runStoresSweep();
  check('sweep: an overdue delivery is notified once a day', s1.overdue >= 1 && s1.sent >= 1 && s2.sent === 0 && notes(PUR1, `Delivery overdue: ${PO}`) === 1, JSON.stringify([s1, s2]));

  // ---- MR finish: Stores approves and issues from the received stock
  const ap = await call('POST', `/material-requests/${MR}/lines/${L}/decision`, PUR1, { decision: 'approve', qty: 6 });
  const issWrong = await call('POST', `/material-requests/${MR}/issue`, PUR1, { line_id: L, qty: 5, received_by: 'Fitter Ravi', location: 'Rack B', client_key: 's2-iss-0' });
  const iss = await call('POST', `/material-requests/${MR}/issue`, PUR1, { line_id: L, qty: 3, received_by: 'Fitter Ravi', location: 'Main store', client_key: 's2-iss' });
  const mrNow = await call('GET', `/material-requests/${MR}`, PROD);
  check('MR -> issue: Stores approves and issues from the received goods at a store that holds them (not from a store that does not); Production sees the status', ap.status === 200 && issWrong.status === 409 && iss.status === 200 && ['partially_issued', 'purchase_required'].includes(mrNow.body.status) && stock('SP-S2-1') === 3, `${ap.status} ${issWrong.status} ${iss.status} ${mrNow.body.status}`);

  // ---- ledger and audit
  check('ledger: every touched item matches its movement chain', require('../services/inventory').ledgerCheck().length === 0, JSON.stringify(require('../services/inventory').ledgerCheck()));
  const acts = new Set(db.prepare('SELECT DISTINCT action FROM audit_logs').all().map((a) => a.action));
  const need = ['stores_rules_updated', 'vendor_created', 'vendor_updated', 'purchase_request_created', 'purchase_request_approved', 'purchase_order_created', 'purchase_order_approved', 'purchase_order_sent', 'goods_received', 'goods_inspected', 'grn_discrepancy_resolved', 'stock_adjustment_requested', 'stock_adjusted', 'stock_transferred', 'stock_count_submitted', 'stock_count_approved', 'vendor_bill_recorded', 'stores_document_uploaded', 'stores_report_exported', 'material_issued'];
  check('audit: every Purchase / Stores action is logged', need.every((a) => acts.has(a)), need.filter((a) => !acts.has(a)).join(',') || 'all');
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
