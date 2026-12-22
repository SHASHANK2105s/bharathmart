'use strict';
/**
 * Fictional data for the Accounts / Finance panel (owner's brief 12 Dec 2026, spec 2.14): used by
 * test/accounts-finance-v2-verification.js, test/accounts-finance-browser.test.js and scripts/accounts-preview.js.
 * Isolated DB only. Fixture rows (users, leads, confirmed orders, a vendor, a PO, a goods receipt) are inserted directly,
 * like every other suite; every financial and production step after that goes through the real API.
 * Builds on test/_production-seed.js (Production masters, templates and its own fictional orders).
 */
const DAY = 864e5;
const iso = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
const APPROVALS = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ALL_RIGHTS = ['view_invoices', 'create_invoices', 'record_receipts', 'verify_payments', 'view_bank', 'prepare_supplier_payments', 'approve_supplier_payments', 'execute_payments', 'approve_refunds', 'post_adjustments', 'manage_expenses', 'view_reports', 'export_data'];

function helpers({ db, users, apiAs, REPO }) {
  const now = Date.now();
  const SA = users.admin; const ACC = users.accounts; const SE = users.seKA; const PROD = users.production;
  const B = '/production-panel/v2'; const J = '/production-panel/jobs';
  const lead = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,machine_type,created_at) VALUES (?,?,?,?,?,?,?,'Website',?,'won',?,'VFFS',?)");
  const order = db.prepare(`INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status, quantity, order_items_json,
      net_amount, gst_pct, gst_amount, total_amount, payment_terms, advance_gate, finance_gate) VALUES (?,?,?,?,?,'confirmed','Order Received','pending','pending',1,?,?,18,?,?,?,1,1)`);
  /** A confirmed order (fixture). net = taxable value; total = net + 18% GST. */
  const mkOrder = (id, company, state, city, item, net, terms, daysAgo = 10) => {
    const enq = `ENQ-${id.replace(/^ORD-/, '')}`;
    lead.run(enq, 'Buyer (fictional)', company, `98${String(Math.abs(id.split('').reduce((h, c) => h * 31 + c.charCodeAt(0), 7)) % 1e8).padStart(8, '0')}`, state, city, state, item, SE, now - daysAgo * DAY);
    const gst = Math.round(net * 0.18); const total = net + gst;
    order.run(id, enq, item, String(total), now - daysAgo * DAY, JSON.stringify([{ item_name: item, product_code: `VFFS-${id}`, product_category: 'VFFS', quantity: 1, unit_price: net }]), net, gst, total, terms || null);
    return { id, total };
  };
  const setPlan = (id, instalments) => apiAs(SE, 'PUT', `/collections/orders/${id}/plan`, { instalments });
  let utr = 0;
  /** The Sales Engineer reports a payment the customer made (with a proof image), as on the SE screen. */
  const seReport = async (id, amount, extra = {}) => {
    const form = new FormData();
    const f = { amount, payment_method: 'NEFT', reference_number: extra.ref || `UTR-ACF-${id.slice(-3)}-${++utr}`, payment_date: extra.date || iso(Date.now()), notes: extra.notes || 'Customer payment (fictional)', ...(extra.instalment_id ? { instalment_id: extra.instalment_id } : {}) };
    Object.entries(f).forEach(([k, v]) => form.append(k, String(v)));
    form.append('proof', new Blob([PNG], { type: 'image/png' }), 'receipt.png');
    return apiAs.raw(extra.by || SE, 'POST', `/collections/orders/${id}/payments`, form);
  };
  const review = (reportId, decision = 'verify', by = ACC, note = 'Matched with the bank statement (fictional)') => apiAs(by, 'POST', `/collections/reports/${reportId}/review`, { decision, note });
  const release = async (id) => {
    for (const it of APPROVALS) await apiAs(PROD, 'PATCH', `/orders/${id}/approvals/${it}`, { status: 'approved', notes: `${it} checked` });
    await apiAs(PROD, 'PATCH', `/orders/${id}/approvals/engineering_freeze`, { status: 'approved' });
    return apiAs(PROD, 'PATCH', `/orders/${id}`, { stage: 'Production & Dispatch' });
  };
  /** Production makes the machine technically ready (real API: cards, stages, inspection, FAT, completion, packing). */
  const makeReady = async (id, serial, P) => {
    const st = (key, status, note) => apiAs(PROD, 'PATCH', `${J}/${id}/stages/${key}`, { status, notes: note, reason: note });
    const card = async (body) => (await apiAs(PROD, 'POST', `${B}/orders/${id}/cards`, body)).body.card || {};
    const cact = (uid, cid, body) => apiAs(uid, 'POST', `${B}/cards/${cid}/action`, body);
    await apiAs(PROD, 'POST', `${B}/orders/${id}/accept`, {});
    const c1 = await card({ title: 'Main frame fabrication', operation: 'Welding', stage: 'fabrication', assignee_id: P.FIT, planned_start: iso(now - 6 * DAY), planned_end: iso(now - 4 * DAY), est_hours: 16 });
    await cact(P.FIT, c1.id, { action: 'accept' }); await cact(P.FIT, c1.id, { action: 'start' }); await cact(P.FIT, c1.id, { action: 'submit' }); await cact(PROD, c1.id, { action: 'verify' });
    await st('tech_verification', 'in_progress'); await st('tech_verification', 'done');
    for (const k of ['material_check', 'material']) await st(k, 'not_required', 'Not needed for this machine');
    await st('fabrication', 'in_progress'); await st('fabrication', 'done'); await st('machining', 'not_required', 'Not needed for this machine');
    for (const k of ['assembly', 'electrical']) { await st(k, 'in_progress'); await st(k, 'done'); }
    await apiAs(PROD, 'POST', `${B}/orders/${id}/units/1/serial`, { serial_number: serial });
    await st('qc', 'in_progress');
    await apiAs(P.QL, 'POST', `${B}/orders/${id}/inspections`, { insp_type: 'final', checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'pass' }, { item: 'Guarding and safety covers fitted', result: 'pass' }] });
    await st('qc', 'done'); await st('testing', 'in_progress');
    const t = await apiAs(P.QL, 'POST', `${B}/orders/${id}/tests`, { test_type: 'fat', procedure: '60 minute run (fictional)', parameters: [{ name: 'Output speed', unit: 'packs/min', expected: '40-45', actual: '42', result: 'pass' }, { name: 'Seal integrity (dye test)', expected: 'No leak', actual: 'No leak', result: 'pass' }] });
    await apiAs(PROD, 'POST', `${J}/${id}/tests/${t.body.test_id}/decision`, { decision: 'approve', note: 'Witnessed' });
    await st('testing', 'done');
    await apiAs(PROD, 'POST', `${J}/${id}/completion`, { note: 'Ready' }); await apiAs(P.QL, 'POST', `${J}/${id}/completion/decision`, { decision: 'approve' });
    const fd = new FormData(); fd.append('doc_type', 'test_report'); fd.append('title', 'FAT report (fictional)'); fd.append('file', new Blob(['%PDF-1.4 fictional test report'], { type: 'application/pdf' }), 'fat-report.pdf');
    await apiAs.raw(PROD, 'POST', `${J}/${id}/documents`, fd);
    await apiAs(PROD, 'POST', `${B}/orders/${id}/packed`, { note: 'Packed in 2 crates' });
    await st('dispatch_ready', 'in_progress'); return st('dispatch_ready', 'done');
  };
  const planOf = (id) => db.prepare('SELECT * FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(id);
  void REPO;
  return { SA, ACC, SE, PROD, mkOrder, setPlan, seReport, review, release, makeReady, planOf, iso };
}

/** Fixtures + (states) orders and records in every Accounts state for the preview and the browser test. */
async function seedAccounts({ db, users, REPO, apiAs, hash, log = () => {}, states = true }) {
  const { seedProduction } = require('./_production-seed');
  const P = await seedProduction({ db, users, REPO, apiAs, hash, log });
  const h = helpers({ db, users, apiAs, REPO });
  const { SA, ACC, SE } = h;
  const now = Date.now(); const pw = hash || 'x';
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,?,'staff',?,'all_india',NULL,NULL,1,0,?)");
  const ACC2 = U.run('Accounts Approver (preview)', 'accounts2.preview@technopac.test', pw, 'accounts', now).lastInsertRowid;
  require(`${REPO}/services/accounts-books`).ensureSchema(); require(`${REPO}/services/purchase-panel`).ensureSchema(); require(`${REPO}/services/collections`).ensureSchema();
  require(`${REPO}/services/finance-v2`).ensure();
  db.prepare("UPDATE users SET employee_code = 'EMP-SE-KA', department = 'Sales' WHERE id = ?").run(SE);
  // The Sales Engineer works checked in (the server refuses some SE actions otherwise).
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'").run(SE, iso(now), now, now);
  // Rights: the second Accounts person approves supplier payments / refunds / notes and releases payments (separation of duties).
  await apiAs(SA, 'PUT', '/finance/settings', { rights: { [ACC2]: ALL_RIGHTS }, reason: 'Second Accounts person approves and releases payments (fictional)' });
  await apiAs(ACC, 'PUT', '/accounts-panel/settings', { legal_name: 'Technopac Test Pvt Ltd (fictional)', address: 'Plot 12, Test Industrial Area', city: 'Bengaluru', state: 'Karnataka', pincode: '560058', gstin: '29AAACT1234A1ZX' });
  const bank = await apiAs(ACC2, 'POST', '/finance/bank/accounts', { label: 'Main current account (fictional)', bank_name: 'Test Bank', account_no: '000123456789', ifsc: 'TEST0000123' });
  // Supplier side fixtures: vendor, PO (10 sensors), partial goods receipt (5 accepted).
  db.prepare("INSERT INTO vendors (id, name, state, status, bank_name, bank_account, bank_ifsc, created_at) VALUES ('VEN-AC1', 'Drive Systems (fictional)', 'Karnataka', 'active', 'Test Bank', '111122223333', 'TEST0000999', ?)").run(now);
  db.prepare("INSERT INTO vendors (id, name, state, status, created_at) VALUES ('VEN-AC2', 'Steel Traders (fictional)', 'Tamil Nadu', 'active', ?)").run(now);
  db.prepare("INSERT INTO purchase_orders (id, vendor_id, status, created_by, created_at) VALUES ('PO-AC1','VEN-AC1','partly_received',?,?), ('PO-AC2','VEN-AC2','received',?,?)").run(P.PUR, now - 9 * DAY, P.PUR, now - 9 * DAY);
  const pl1 = db.prepare("INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price, received_qty, accepted_qty) VALUES ('PO-AC1','Proximity sensor',10,'nos',10000,5,5)").run().lastInsertRowid;
  const pl2 = db.prepare("INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price, received_qty, accepted_qty) VALUES ('PO-AC2','SS304 sheet',20,'nos',5000,20,20)").run().lastInsertRowid;
  db.prepare("INSERT INTO goods_receipts (id, po_id, reference, received_by, received_at) VALUES ('GRN-AC1','PO-AC1','DC-AC-1',?,?), ('GRN-AC2','PO-AC2','DC-AC-2',?,?)").run(P.PUR, now - 3 * DAY, P.PUR, now - 4 * DAY);
  db.prepare('INSERT INTO goods_receipt_lines (grn_id, po_line_id, received, accepted, rejected) VALUES (?,?,5,5,0), (?,?,20,20,0)').run('GRN-AC1', pl1, 'GRN-AC2', pl2);
  // Adding an account returns the list of bank accounts.
  const bankId = Array.isArray(bank.body) ? (bank.body.find((a) => a.label === 'Main current account (fictional)') || {}).id : bank.body && bank.body.id;
  if (!bankId) log('bank account', bank.status, bank.body && bank.body.error);
  const out = { ...P, ACC2, bank_account_id: bankId, h };
  if (!states) return out;

  // ---------------- customer orders in every Accounts state (fictional companies) ----------------
  const A = h.mkOrder('ORD-AC101', 'Kaveri Foods (fictional)', 'Karnataka', 'Mysuru', 'VFFS 250 pouch machine', 500000, '30% advance, 60% before dispatch, 10% after installation', 20);
  const Bo = h.mkOrder('ORD-AC102', 'Chennai Snacks (fictional)', 'Tamil Nadu', 'Chennai', 'Collar type VFFS', 400000, '50% advance, 50% before dispatch', 30);
  const C = h.mkOrder('ORD-AC103', 'Hubli Agro (fictional)', 'Karnataka', 'Hubli', 'Cup sealing machine', 300000, 'Approved credit: 20% advance, 80% within 45 days (fictional)', 35);
  const D = h.mkOrder('ORD-AC104', 'Royal Spices (fictional)', 'Karnataka', 'Bengaluru', 'Auger filler VFFS', 250000, '100% before dispatch', 12);
  const E = h.mkOrder('ORD-AC105', 'Old Mill Foods (fictional)', 'Karnataka', 'Mandya', 'Band sealer', 100000, '100% against invoice', 140);
  const pct = (label, p, ms, date) => (ms ? { label, pct: p, due_type: 'milestone', milestone: ms } : { label, pct: p, due_type: 'date', due_date: date });
  await h.setPlan(A.id, [pct('Advance', 30, 'order_confirmed'), pct('Before dispatch', 60, 'dispatch'), pct('After installation', 10, 'installation')]);
  await h.setPlan(Bo.id, [pct('Advance', 50, 'order_confirmed'), pct('Before dispatch', 50, 'dispatch')]);
  await h.setPlan(C.id, [pct('Advance', 20, 'order_confirmed'), pct('Credit balance', 80, null, iso(now + 45 * DAY))]);
  await h.setPlan(D.id, [pct('Advance', 40, 'order_confirmed'), pct('Before dispatch', 60, 'dispatch')]);
  const amt = (o, p) => Math.round(o.total * p) / 100;
  // A: advance reported and verified -> waiting for production clearance
  const rA = await h.seReport(A.id, amt(A, 30)); await h.review(rA.body.report_id);
  // B: advance verified, production cleared, released, machine ready -> waiting for dispatch clearance (dispatch money not paid)
  const rB = await h.seReport(Bo.id, amt(Bo, 50)); await h.review(rB.body.report_id);
  await apiAs(ACC, 'POST', `/orders/${Bo.id}/financial-clearance`, { note: 'Advance verified (fictional)' });
  const relB = await h.release(Bo.id); if (relB.status !== 200) log('release B', relB.status, relB.body.error);
  await h.makeReady(Bo.id, 'TPX-AC-0102', P);
  // C: approved credit terms: 20% advance verified, cleared, ready -> dispatch condition met by the plan
  const rC = await h.seReport(C.id, amt(C, 20)); await h.review(rC.body.report_id);
  await apiAs(ACC, 'POST', `/orders/${C.id}/financial-clearance`, { note: 'Credit terms approved (fictional)' });
  const relC = await h.release(C.id); if (relC.status !== 200) log('release C', relC.status, relC.body.error);
  await h.makeReady(C.id, 'TPX-AC-0103', P);
  // D: advance reported, not yet verified; order on a commercial hold (cheque returned)
  await h.seReport(D.id, amt(D, 40), { ref: 'CHQ-AC-104', notes: 'Cheque deposited (fictional)' });
  await apiAs(ACC, 'POST', `/accounts-panel/orders/${D.id}/credit-hold`, { hold: true, reason: 'Earlier cheque returned by the bank (fictional)' });
  // Invoices (Accounts), for invoices / outstanding / GST
  const inv = async (o, daysAgo, dueAgo) => apiAs(ACC, 'POST', '/finance/invoices', { order_id: o.id, hsn_sac: '8422', invoice_date: iso(now - daysAgo * DAY), due_date: iso(now - dueAgo * DAY) });
  const iB = await inv(Bo, 25, -5); const iC = await inv(C, 50, 20); const iE = await inv(E, 130, 100);
  if (iE.status !== 201) log('invoice E', iE.status, iE.body.error);
  // Old Mill Foods: an earlier partial receipt recorded and verified (by another person)
  if (iE.body && iE.body.id) {
    const rc = await apiAs(ACC, 'POST', '/finance/receipts', { kind: 'invoice', amount: 50000, payment_method: 'RTGS', reference: 'UTR-AC-OLD-1', payment_date: iso(now - 90 * DAY), lines: [{ invoice_id: iE.body.id, amount: 50000 }], idempotency_key: 'seed-old-1' });
    if (rc.body.receipt) await apiAs(ACC2, 'POST', `/finance/receipts/${rc.body.receipt.id}/verify`, { decision: 'verify', note: 'In bank statement (fictional)' });
    await apiAs(ACC, 'POST', `/finance/receivables/${iE.body.id}/notes`, { note: 'Customer promised the balance next week (fictional)', status: 'promised', next_date: iso(now + 5 * DAY) });
  }
  // A payment reported for Chennai Snacks, waiting for verification
  await h.seReport(Bo.id, 50000, { ref: 'UTR-AC-PEND-1', notes: 'Part of dispatch payment (fictional)' });

  // ---------------- supplier side ----------------
  const bad = await apiAs(ACC, 'POST', '/finance/supplier-invoices', { vendor_id: 'VEN-AC1', bill_no: 'DS/AC/201', bill_date: iso(now - 2 * DAY), due_date: iso(now + 20 * DAY), taxable: 100000, gst: 18000, po_id: 'PO-AC1', grn_id: 'GRN-AC1' });
  if (bad.body && bad.body.id) { await apiAs(ACC, 'POST', `/finance/supplier-invoices/${bad.body.id}/verify`, {}); await apiAs(ACC, 'POST', `/finance/supplier-invoices/${bad.body.id}/clarify`, { note: 'Only 5 of 10 sensors accepted; invoice is for 10 (fictional)' }); }
  const good = await apiAs(ACC, 'POST', '/finance/supplier-invoices', { vendor_id: 'VEN-AC2', bill_no: 'ST/AC/301', bill_date: iso(now - 3 * DAY), due_date: iso(now + 3 * DAY), taxable: 100000, gst: 18000, po_id: 'PO-AC2', grn_id: 'GRN-AC2' });
  if (good.body && good.body.id) {
    await apiAs(ACC, 'POST', `/finance/supplier-invoices/${good.body.id}/verify`, {});
    await apiAs(SA, 'POST', `/finance/supplier-invoices/${good.body.id}/decision`, { decision: 'approve', comment: 'Matches GRN-AC2 (fictional)' }); // no approval limit set: the Super Admin gives final approval
    await apiAs(ACC, 'POST', '/finance/supplier-payments', { bill_id: good.body.id, amount: 60000, planned_date: iso(now + DAY), note: 'First part (fictional)' });
  }
  const sadv = await apiAs(ACC, 'POST', '/finance/v2/supplier-advances', { vendor_id: 'VEN-AC2', po_id: 'PO-AC2', amount: 20000, reason: 'Mill booking advance for next lot (fictional)' });
  await apiAs(ACC, 'POST', '/finance/v2/supplier-advances', { vendor_id: 'VEN-AC1', amount: 15000, reason: 'Advance for urgent sensors (fictional)' });
  if (sadv.body && sadv.body.id) await apiAs(SA, 'POST', `/finance/v2/supplier-advances/${sadv.body.id}/decide`, { decision: 'approve', note: 'OK (fictional)' });

  // ---------------- expenses, employee advance, credit note, refund, bank statement ----------------
  const X = db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES (?,?,?,?,?,?, ?, ?)");
  X.run('EXP-AC1', SE, iso(now - 3 * DAY), 'Travel', 2400, 'Customer visit Mysuru (fictional)', 'pending', now); X.run('EXP-AC2', SE, iso(now - 2 * DAY), 'Food', 650, 'Lunch during visit (fictional)', 'pending', now);
  X.run('EXP-AC3', P.FIT, iso(now - 5 * DAY), 'Travel', 1200, 'Site measurement (fictional)', 'approved', now);
  await apiAs(ACC, 'POST', '/expense-advances', { user_id: SE, kind: 'advance', amount: 10000, paid_on: iso(now - 4 * DAY), method: 'NEFT', reference: 'EADV-UTR-1', notes: 'Field visit advance (fictional)', trip_date: iso(now - 3 * DAY), trip_end_date: iso(now - DAY) });
  if (iC.body && iC.body.id) await apiAs(ACC, 'POST', '/finance/credit-notes', { invoice_id: iC.body.id, taxable: 5000, reason: 'Accessory not supplied (fictional)' });
  await apiAs(ACC, 'POST', '/finance/refunds', { party_type: 'customer', order_id: E.id, amount: 2000, reason: 'Excess freight charged (fictional)' });
  if (bankId) {
    const csv = ['date,amount,direction,reference,narration', `${iso(now - 90 * DAY)},50000,credit,UTR-AC-OLD-1,Old Mill Foods (fictional)`, `${iso(now - DAY)},9999,credit,UNKNOWN-AC-1,Unknown credit (fictional)`].join('\n');
    const imp = await apiAs(ACC, 'POST', '/finance/bank/import', { account_id: bankId, csv }); if (imp.status !== 201) log('bank import', imp.status, imp.body.error);
  }
  return { ...out, orders: { ...P.orders, A: A.id, B: Bo.id, C: C.id, D: D.id, E: E.id }, invoices: { B: iB.body && iB.body.id, C: iC.body && iC.body.id, E: iE.body && iE.body.id }, bills: { bad: bad.body && bad.body.id, good: good.body && good.body.id } };
}
module.exports = { seedAccounts, helpers, ALL_RIGHTS };
