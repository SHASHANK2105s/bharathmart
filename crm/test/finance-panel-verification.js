'use strict';

/**
 * Accounts / Finance panel (spec 2.14, 4 Dec 2026). Isolated DB / server, sample data only.
 * Spec s19: customer order -> invoice -> advance -> receipt -> outstanding; supplier PO -> goods receipt -> supplier
 * invoice verification -> payment request -> approval -> payment record; partial and multiple receipts, duplicate
 * prevention, overdue ageing, GST, credit / debit notes, refunds, expenses, bank reconciliation, unmatched lines,
 * approval limits + escalation, self-approval prevention, data scope, bank details, MFA, reports and export rights.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'finance-panel', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id, mfa = true) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, ...(mfa ? { mfa_verified: true } : {}) }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, opts = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid, opts.mfa !== false)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text() };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ?').get(action).n;
const day = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department) VALUES (?,?,'x','staff',?,?,?,?,1,0,?, 'Active', ?, ?)");
  const ACC = users.accounts; const SA = users.admin; const DIR = users.salesDirector; const SE = users.rajesh; const EMP = users.seKA;
  const ACC2 = U.run('Accounts Verifier', 'acc2@t.test', 'accounts', 'all_india', 'Karnataka', 'Karnataka', now, 'EMP-A2', 'Accounts').lastInsertRowid;
  const ACCKA = U.run('Accounts Karnataka', 'accka@t.test', 'accounts', 'all_india', 'Karnataka', 'Karnataka', now, 'EMP-A3', 'Accounts').lastInsertRowid;
  const ACC3 = U.run('Legacy Accounts Reviewer', 'acc3@t.test', 'accounts', 'all_india', 'Karnataka', 'Karnataka', now, 'EMP-A4', 'Accounts').lastInsertRowid;
  const addTestBranch = db.prepare('INSERT INTO branches (code, branch_name, state, city, is_active, created_at) VALUES (?,?,?,?,1,?)');
  const testBranchA = addTestBranch.run('FIN-QA-BLR', 'Finance QA Bangalore', 'Karnataka', 'Bangalore', now).lastInsertRowid;
  const testBranchB = addTestBranch.run('FIN-QA-MYS', 'Finance QA Mysore', 'Karnataka', 'Mysore', now).lastInsertRowid;
  const ACCBR = U.run('Branch Scoped Accounts', 'accbr@t.test', 'accounts', 'all_india', 'Karnataka', 'Finance QA Bangalore', now, 'EMP-A5', 'Accounts').lastInsertRowid;
  db.prepare('UPDATE users SET branch_id = ? WHERE id = ?').run(testBranchA, ACCBR);
  const PUR = U.run('Purchase Officer', 'pur@t.test', 'purchase_stores', 'all_india', 'Karnataka', 'Karnataka', now, 'EMP-P1', 'Purchase').lastInsertRowid;
  db.prepare("UPDATE users SET employee_code = 'EMP-S9', department = 'Sales' WHERE id = ?").run(EMP);
  db.prepare(`INSERT INTO app_settings (key,value,updated_by,updated_at) VALUES ('finance_settings',?,?,?)`)
    .run(JSON.stringify({ rights: { [ACC3]: ['view_invoices'] }, scopes: {} }), SA, now);
  require('../services/accounts-books').ensureSchema();
  require('../services/purchase-panel').ensureSchema();
  require('../services/collections').ensureSchema();
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, gst_number, created_at) VALUES (?,?,?,?,?,?,?, 'Website', 'Pouch Packing Machine', 'won', ?, ?, ?)");
  L.run('ENQ-F1', 'Ravi', 'Kaveri Foods', '9845500911', 'Karnataka', 'Bengaluru', 'Bengaluru', SE, '29ABCDE1234F1Z5', now - 40 * DAY);
  L.run('ENQ-F2', 'Arun', 'Chennai Snacks', '9845500912', 'Tamil Nadu', 'Chennai', 'Chennai', SE, null, now - 40 * DAY);
  L.run('ENQ-F3', 'Meena', 'Mysuru Spices', '9845500913', 'Karnataka', 'Mysuru', 'Mysuru', SE, null, now - 40 * DAY);
  L.run('ENQ-F4', 'Old', 'Hubli Agro', '9845500914', 'Karnataka', 'Hubli', 'Hubli', SE, null, now - 140 * DAY);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, net_amount, gst_pct, gst_amount, total_amount) VALUES (?,?,?,?,?,'confirmed',?,?,?,?)");
  O.run('ORD-F1', 'ENQ-F1', 'Pouch Packing Machine PPM-300', '590000', now - 20 * DAY, 500000, 18, 90000, 590000);
  O.run('ORD-F2', 'ENQ-F2', 'Band Sealer', '118000', now - 10 * DAY, 100000, 18, 18000, 118000);
  O.run('ORD-F3', 'ENQ-F3', 'Cup Filler', '236000', now - 5 * DAY, 200000, 18, 36000, 236000);
  O.run('ORD-F4', 'ENQ-F4', 'Sealer', '118000', now - 120 * DAY, 100000, 18, 18000, 118000);
  require('../services/production-advance-gate').gateStatus({ id: 'ORD-F3' });
  db.prepare("UPDATE orders SET advance_gate = 1 WHERE id = 'ORD-F3'").run();
  db.prepare("INSERT INTO vendors (id, name, state, status, bank_name, bank_account, bank_ifsc, created_at) VALUES ('VEN-F1', 'Drive Systems Pvt Ltd', 'Karnataka', 'active', 'Test Bank', '123456789012', 'TEST0001234', ?)").run(now);
  db.prepare("INSERT INTO purchase_orders (id, vendor_id, status, created_by, created_at) VALUES ('PO-F1','VEN-F1','received',?,?), ('PO-F2','VEN-F1','partly_received',?,?)").run(PUR, now - 9 * DAY, PUR, now - 9 * DAY);
  const pl1 = db.prepare("INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price, received_qty, accepted_qty) VALUES ('PO-F1','Gear motor',10,'nos',10000,10,10)").run().lastInsertRowid;
  db.prepare("INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price, received_qty, accepted_qty) VALUES ('PO-F2','Sensor',10,'nos',10000,5,5)").run();
  db.prepare("INSERT INTO goods_receipts (id, po_id, reference, received_by, received_at) VALUES ('GRN-F1','PO-F1','DC-77',?,?)").run(PUR, now - 3 * DAY);
  db.prepare('INSERT INTO goods_receipt_lines (grn_id, po_line_id, received, accepted, rejected) VALUES (?,?,10,10,0)').run('GRN-F1', pl1);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- access and rights
  const putSettings = await fetch(`${server.baseUrl}/api/accounts-panel/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(ACC)}` }, body: JSON.stringify({ legal_name: 'Technopac Test Pvt Ltd', address: 'Plot 12, Peenya Industrial Area', city: 'Bengaluru', state: 'Karnataka', pincode: '560058', gstin: '29AAACT1234A1ZX' }) });
  const purD = await call('GET', '/finance/dashboard', PUR); const seD = await call('GET', '/finance/dashboard', SE);
  const accD = await call('GET', '/finance/dashboard', ACC);
  check('Access: Purchase and Sales users get no finance panel; Accounts gets 16 dashboard cards from records', putSettings.status === 200 && purD.status === 403 && purD.body.code === 'FIN_NO_ACCESS' && seD.status === 403 && accD.status === 200 && accD.body.cards.length === 16, `${putSettings.status} ${purD.status} ${seD.status} ${accD.body.cards && accD.body.cards.length}`);
  const accS = (await call('GET', '/finance/settings', ACC)).body;
  check('Rights: Accounts gets no bank details, approvals, payment execution or adjustments by default', !accS.my_rights.includes('view_bank') && !accS.my_rights.includes('execute_payments') && !accS.my_rights.includes('approve_supplier_payments') && !accS.my_rights.includes('approve_refunds') && !accS.my_rights.includes('post_adjustments') && accS.my_rights.includes('record_receipts') && !accS.users, JSON.stringify(accS.my_rights));
  const noSaSet = await call('PUT', '/finance/settings', ACC, { credit_days: 10 });
  const noSaRule = await call('POST', '/finance/approval-rules', ACC, { subject_type: 'user', subject: ACC, txn_type: 'expense', max_amount: 1000 });
  check('Rights: only the Super Admin changes finance rights and approval limits', noSaSet.status === 403 && noSaRule.status === 403 && noSaRule.body.code === 'FIN_SUPER_ADMIN_ONLY', `${noSaSet.status} ${noSaRule.status}`);
  const legacyRights = (await call('GET', '/finance/settings', ACC3)).body.my_rights;
  const featureDetail = await call('GET', '/admin/control-centre/access/2-14/customer-invoices', SA);
  check('Control Centre migration: existing employee Finance rights are imported unchanged and invoice actions are connected', legacyRights.includes('view_invoices') && !legacyRights.includes('create_invoices') && featureDetail.status === 200 && featureDetail.body.feature.api_feature_key === 'finance.invoices' && featureDetail.body.supported_actions.includes('C'), JSON.stringify({ legacyRights, feature: featureDetail.body.feature }));
  const migrationAudit = db.prepare("SELECT details FROM audit_logs WHERE action='finance_permission_migrated' AND entity_id=?").get(`employee:${ACC3}:2-14:customer-invoices`);
  const migrationDetails = migrationAudit ? JSON.parse(migrationAudit.details) : {};
  check('Control Centre migration audit records the previous and imported permission values', migrationDetails.previous_value === null && Array.isArray(migrationDetails.new_value) && migrationDetails.new_value.includes('V') && migrationDetails.source === 'finance_settings', JSON.stringify(migrationDetails));
  const noConfirm = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'customer-invoices', target_type: 'role', target_id: 'accounts', actions: ['V'], reason: 'Test missing confirmation' });
  check('Control Centre security: a reason is not enough without explicit confirmation', noConfirm.status === 400 && /Confirm/.test(noConfirm.body.error || ''), `${noConfirm.status} ${noConfirm.body.error}`);

  // ---------------- invoices
  const iSe = await call('POST', '/finance/invoices', SE, { order_id: 'ORD-F1', hsn_sac: '8422' });
  const i1 = await call('POST', '/finance/invoices', ACC, { order_id: 'ORD-F1', hsn_sac: '8422', due_date: day(30) });
  const i1dup = await call('POST', '/finance/invoices', ACC, { order_id: 'ORD-F1', hsn_sac: '8422' });
  const i2 = await call('POST', '/finance/invoices', ACC, { order_id: 'ORD-F2', hsn_sac: '8422' });
  const i4 = await call('POST', '/finance/invoices', ACC, { order_id: 'ORD-F4', hsn_sac: '8422' });
  check('Invoice: generated from the confirmed order with due date, CGST+SGST split; one invoice per billing event; IGST inter-state', iSe.status === 403 && i1.status === 201 && i1.body.cgst === 45000 && i1.body.sgst === 45000 && i1.body.outstanding === 590000 && i1.body.due_date > now + 29 * DAY && i1dup.status === 409 && i2.status === 201 && i2.body.igst === 18000 && i4.status === 201,
    `${iSe.status} ${i1.status} ${i1dup.status} ${i2.status} ${i2.body && i2.body.igst}`);
  const stateScope = await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-14', target_type: 'employee', target_id: String(ACC3), scope_key: 'state_wise', reason: 'Limit Finance to assigned state', confirmed: true });
  const stateScopedInvoices = (await call('GET', '/finance/invoices', ACC3)).body.invoices || [];
  const clearStateScope = await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-14', target_type: 'employee', target_id: String(ACC3), scope_key: null, reason: 'Restore inherited Finance scope', confirmed: true });
  check('Control Centre scope: employee state scope filters Finance API results and can be reset', stateScope.status === 200 && !stateScopedInvoices.some((x) => x.order_id === 'ORD-F2') && stateScopedInvoices.some((x) => x.order_id === 'ORD-F1') && clearStateScope.status === 200, JSON.stringify({ orders: stateScopedInvoices.map((x) => x.order_id), status: stateScope.status }));
  check('Notify: a new invoice reaches Accounts users and the sales owner', notes(ACC2, 'New invoice%') >= 1 && notes(SE, 'New invoice%') >= 1);

  // ---------------- advance payment (ORD-F3, verified-advance gate on)
  const adv = await call('POST', '/finance/receipts', ACC, { kind: 'advance', order_id: 'ORD-F3', amount: 50000, payment_method: 'NEFT', reference: 'UTR-A1', payment_date: day(0) });
  const employeeFeature = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: ['C'], reason: 'Temporarily remove receipt verification', confirmed: true });
  const centralVerifyDenied = await call('POST', `/finance/receipts/${adv.body.receipt.id}/verify`, ACC2, { decision: 'verify', note: 'Test central feature restriction' });
  const employeeFeatureReset = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore inherited receipt verification', confirmed: true });
  let advRow = (await call('GET', '/finance/advances', ACC)).body.orders.find((o) => o.order_id === 'ORD-F3');
  check('Advance: recorded as pending; not counted and the order is NOT released before verification', adv.status === 201 && adv.body.receipt.status === 'pending' && advRow.received === 0 && advRow.pending_verification === 50000 && advRow.gate_required === true && advRow.release_condition_met === false && /never releases/.test((await call('GET', '/finance/advances', ACC)).body.note), JSON.stringify(advRow));
  check('Central employee override: Finance API denies receipt verification directly; removing it restores inherited access', employeeFeature.status === 200 && centralVerifyDenied.status === 403 && centralVerifyDenied.body.code === 'FIN_RIGHT_MISSING' && employeeFeatureReset.status === 200, `${employeeFeature.status} ${centralVerifyDenied.status}/${centralVerifyDenied.body.code} ${employeeFeatureReset.status}`);
  const advSelf = await call('POST', `/finance/receipts/${adv.body.receipt.id}/verify`, ACC, { decision: 'verify' });
  const advOk = await call('POST', `/finance/receipts/${adv.body.receipt.id}/verify`, ACC2, { decision: 'verify', note: 'Seen in bank statement' });
  advRow = (await call('GET', '/finance/advances', ACC)).body.orders.find((o) => o.order_id === 'ORD-F3');
  check('Advance: the recorder cannot verify; another verifier can; then it counts and the release condition is met', advSelf.status === 403 && advSelf.body.code === 'FIN_SELF_VERIFY' && advOk.status === 200 && advOk.body.status === 'verified' && advRow.received === 50000 && advRow.release_condition_met === true && advRow.verification_status === 'verified', `${advSelf.status} ${advOk.status} ${JSON.stringify(advRow)}`);

  // ---------------- receipts against invoices
  const r1 = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 200000, payment_method: 'RTGS', reference: 'UTR-P1', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 200000 }], idempotency_key: 'k-r1' });
  const r1again = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 200000, payment_method: 'RTGS', reference: 'UTR-P1', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 200000 }], idempotency_key: 'k-r1' });
  const r1other = await call('POST', '/finance/receipts', ACC2, { kind: 'invoice', amount: 1, payment_method: 'RTGS', reference: 'UTR-ZZ', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 1 }], idempotency_key: 'k-r1' });
  const dupRef = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 1000, payment_method: 'NEFT', reference: 'utr-p1', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 1000 }] });
  const tooMuch = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 400000, payment_method: 'NEFT', reference: 'UTR-BIG', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 400000 }] });
  const badAlloc = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 5000, payment_method: 'NEFT', reference: 'UTR-AL', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 4000 }] });
  const noRef = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 5000, payment_method: 'NEFT', reference: '', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 5000 }] });
  check('Receipt: idempotent resubmission, duplicate UTR (any case) refused, cannot exceed what is open after pending payments, allocation must add up, reference required',
    r1.status === 201 && r1again.status === 201 && r1again.body.idempotent === true && r1other.status === 409 && dupRef.status === 409 && dupRef.body.code === 'DUPLICATE_REFERENCE' && tooMuch.status === 400 && tooMuch.body.code === 'EXCEEDS_OUTSTANDING' && badAlloc.status === 400 && badAlloc.body.code === 'ALLOCATION_MISMATCH' && noRef.status === 400,
    `${r1.status} ${r1again.status} ${r1other.status} ${dupRef.status} ${tooMuch.status}/${tooMuch.body.code} ${badAlloc.status} ${noRef.status}`);
  let inv1 = (await call('GET', '/finance/invoices', ACC)).body.invoices.find((i) => i.id === i1.body.id);
  check('Receipt: an unverified payment does not reduce the outstanding balance', inv1.outstanding === 590000 && inv1.awaiting_verification === 200000 && inv1.status === 'unpaid', JSON.stringify({ o: inv1.outstanding, a: inv1.awaiting_verification }));
  check('Notify: other verifiers are told a payment is waiting', notes(ACC2, 'Payment to verify%') >= 2 && notes(ACC, 'Payment to verify: RCP%') === 0);
  await call('POST', `/finance/receipts/${r1.body.receipt.id}/verify`, ACC2, { decision: 'verify' });
  inv1 = (await call('GET', '/finance/invoices', ACC)).body.invoices.find((i) => i.id === i1.body.id);
  check('Receipt: after verification the outstanding updates (partial payment)', inv1.received === 200000 && inv1.outstanding === 390000 && inv1.status === 'part_paid', JSON.stringify({ r: inv1.received, o: inv1.outstanding, s: inv1.status }));
  const r2 = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 218000, payment_method: 'NEFT', reference: 'UTR-M1', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 100000 }, { invoice_id: i2.body.id, amount: 118000 }] });
  const r2v = await call('POST', `/finance/receipts/${r2.body.receipt && r2.body.receipt.id}/verify`, ACC2, { decision: 'verify' });
  const list2 = (await call('GET', '/finance/invoices', ACC)).body.invoices;
  const a1 = list2.find((i) => i.id === i1.body.id); const a2 = list2.find((i) => i.id === i2.body.id);
  check('Receipt: one payment allocated across two invoices; multiple receipts on one invoice add up', r2.status === 201 && r2v.status === 200 && a1.outstanding === 290000 && a2.outstanding === 0 && a2.status === 'paid', `${r2.status} ${r2v.status} ${a1.outstanding} ${a2.outstanding}`);
  const rj = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: 1000, payment_method: 'UPI', reference: 'UPI-REJ-1', payment_date: day(0), lines: [{ invoice_id: i1.body.id, amount: 1000 }] });
  const rjNo = await call('POST', `/finance/receipts/${rj.body.receipt.id}/verify`, ACC2, { decision: 'reject' });
  const rjOk = await call('POST', `/finance/receipts/${rj.body.receipt.id}/verify`, ACC2, { decision: 'reject', note: 'Not in the bank statement' });
  check('Receipt: a rejection needs a reason; a rejected receipt never counts', rjNo.status === 400 && rjOk.status === 200 && rjOk.body.status === 'rejected' && (await call('GET', '/finance/invoices', ACC)).body.invoices.find((i) => i.id === i1.body.id).outstanding === 290000);

  // ---------------- ageing and collection follow-up (ORD-F4 invoice moved back as sample data)
  db.prepare('UPDATE invoices SET invoice_date = ?, due_date = ? WHERE id = ?').run(now - 100 * DAY, now - 45 * DAY, i4.body.id);
  const rec = (await call('GET', '/finance/receivables', ACC)).body;
  const b3160 = rec.ageing.find((a) => a.key === '31_60'); const notDue = rec.ageing.find((a) => a.key === 'not_due');
  check('Ageing: five buckets; the 45-day-overdue invoice sits in 31–60, current ones in Not yet due; customer and branch summaries', rec.ageing.length === 5 && b3160.amount === 118000 && notDue.amount === 290000 && rec.by_customer.length >= 2 && rec.by_branch.some((x) => x.name === 'Hubli'), JSON.stringify(rec.ageing));
  const cNote = await call('POST', `/finance/receivables/${i4.body.id}/notes`, ACC, { note: 'Customer promised payment by Friday', status: 'promised', next_date: day(3) });
  check('Collection: a follow-up remark is recorded and sets the collection status', cNote.status === 201 && cNote.body.invoices.find((i) => i.id === i4.body.id).collection_status === 'promised');
  const markPaid = await call('PUT', `/finance/invoices/${i4.body.id}/due-date`, SE, { due_date: day(10) });
  check('Collection: users without finance rights cannot touch invoice dates or balances', markPaid.status === 403);

  // ---------------- data scope
  const scope = await call('PUT', '/finance/settings', SA, { scopes: { [ACCKA]: ['Karnataka'] }, reason: 'Limit access to Karnataka' });
  const kaList = (await call('GET', '/finance/invoices', ACCKA)).body.invoices;
  const kaTn = await call('POST', '/finance/receipts', ACCKA, { kind: 'invoice', amount: 10, payment_method: 'NEFT', reference: 'UTR-SC1', payment_date: day(0), lines: [{ invoice_id: i2.body.id, amount: 10 }] });
  check('Scope: a Karnataka-scoped Accounts user sees no Tamil Nadu invoice and cannot post against it', scope.status === 200 && kaList.length >= 2 && !kaList.some((i) => i.state === 'Tamil Nadu') && kaTn.status === 404, `${kaList.map((i) => i.state)} ${kaTn.status}`);

  // ---------------- supplier invoice -> verification -> approval
  const bill1 = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: 'VEN-F1', bill_no: 'DS/101', bill_date: day(-2), due_date: day(20), taxable: 100000, gst: 18000, po_id: 'PO-F1', grn_id: 'GRN-F1' });
  const billDup = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: 'VEN-F1', bill_no: 'ds/101', bill_date: day(-1), taxable: 5 });
  const bill2 = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: 'VEN-F1', bill_no: 'DS/102', bill_date: day(-1), due_date: day(2), taxable: 90000, gst: 16200, po_id: 'PO-F2' });
  check('Supplier invoice: recorded with the PO / GRN link and the CGST+SGST split; duplicate invoice numbers refused', bill1.status === 201 && bill1.body.cgst === 9000 && bill1.body.sgst === 9000 && bill1.body.verify_status === 'pending' && billDup.status === 409 && bill2.status === 201, `${bill1.status} ${billDup.status} ${bill2.status}`);
  const v2 = await call('POST', `/finance/supplier-invoices/${bill2.body.id}/verify`, ACC, {});
  check('Supplier invoice: billed more than the accepted goods is flagged as a quantity / price mismatch', v2.status === 200 && v2.body.verify_status === 'mismatch' && v2.body.match.issues.some((i) => i.kind === 'qty_or_price'), JSON.stringify(v2.body.match && v2.body.match.issues));
  await call('PUT', '/finance/settings', SA, { rights: { [DIR]: ['view_invoices', 'approve_supplier_payments', 'approve_refunds', 'post_adjustments', 'view_reports'] }, reason: 'Grant Finance review tasks' });
  const apMis = await call('POST', `/finance/supplier-invoices/${bill2.body.id}/decision`, DIR, { decision: 'approve' });
  const clar = await call('POST', `/finance/supplier-invoices/${bill2.body.id}/clarify`, ACC, { note: 'Only 5 of 10 sensors accepted; invoice is for 10' });
  check('Supplier invoice: a mismatch is never approved; it is sent to Purchase for clarification', apMis.status === 409 && apMis.body.code === 'BILL_NOT_MATCHED' && clar.status === 200 && clar.body.verify_status === 'clarification' && notes(PUR, 'Clarify supplier invoice%') >= 1, `${apMis.status} ${clar.status}`);
  const v1 = await call('POST', `/finance/supplier-invoices/${bill1.body.id}/verify`, ACC, {});
  const apAcc = await call('POST', `/finance/supplier-invoices/${bill1.body.id}/decision`, ACC, { decision: 'approve' });
  const apDirNo = await call('POST', `/finance/supplier-invoices/${bill1.body.id}/decision`, DIR, { decision: 'approve' });
  check('Supplier invoice: matched with PO + GRN; Accounts cannot approve; an approver without a matrix rule cannot either', v1.body.verify_status === 'matched' && apAcc.status === 403 && apAcc.body.code === 'FIN_RIGHT_MISSING' && apDirNo.status === 403 && apDirNo.body.code === 'FIN_NO_AUTHORITY', `${v1.body.verify_status} ${apAcc.status}/${apAcc.body.code} ${apDirNo.status}/${apDirNo.body.code}`);
  const badRule = await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: DIR, txn_type: 'supplier_bill', max_amount: -5 });
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: DIR, txn_type: 'supplier_bill', max_amount: 500000 });
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: DIR, txn_type: 'supplier_payment', max_amount: 50000, next_approver_id: SA });
  const apDir = await call('POST', `/finance/supplier-invoices/${bill1.body.id}/decision`, DIR, { decision: 'approve', comment: 'Matches GRN-F1' });
  check('Matrix: rules are validated; within the limit the approver approves the supplier invoice', badRule.status === 400 && apDir.status === 200 && apDir.body.bill.verify_status === 'approved', `${badRule.status} ${apDir.status}`);

  // ---------------- payment request -> approval (escalation) -> execution
  const prq = await call('POST', '/finance/supplier-payments', ACC, { bill_id: bill1.body.id, amount: 118000, planned_date: day(1) });
  const prqOver = await call('POST', '/finance/supplier-payments', ACC, { bill_id: bill1.body.id, amount: 1 });
  const prqUnap = await call('POST', '/finance/supplier-payments', ACC, { bill_id: bill2.body.id, amount: 100 });
  check('Payment request: prepared only for an approved invoice and never above what is left to pay', prq.status === 201 && prq.body.status === 'prepared' && prqOver.status === 400 && prqUnap.status === 409 && prqUnap.body.code === 'BILL_NOT_APPROVED', `${prq.status} ${prqOver.status} ${prqUnap.status}`);
  const esc1 = await call('POST', `/finance/supplier-payments/${prq.body.id}/decision`, DIR, { decision: 'approve' });
  const esc2 = await call('POST', `/finance/supplier-payments/${prq.body.id}/decision`, DIR, { decision: 'approve' });
  check('Matrix: above the approver limit the request is escalated to the next approver (not approved)', esc1.status === 200 && esc1.body.result === 'escalated' && esc1.body.request.status === 'prepared' && esc1.body.request.escalated_to === SA && esc2.status === 403 && notes(SA, 'Approval escalated to you%') >= 1, `${esc1.body.result} ${esc2.status}`);
  const saOk = await call('POST', `/finance/supplier-payments/${prq.body.id}/decision`, SA, { decision: 'approve', comment: 'OK to pay' });
  const log = db.prepare("SELECT decision FROM fin_approvals WHERE txn_type = 'supplier_payment' ORDER BY id").all().map((r) => r.decision);
  check('Matrix: the final authority approves; the approval log records escalate then approve with approver and time', saOk.status === 200 && saOk.body.request.status === 'approved' && log.join(',') === 'escalate,approve' && notes(ACC, 'Payment request PRQ%approved%') >= 1, `${saOk.status} ${log}`);
  db.prepare("INSERT INTO fin_payment_requests (request_no, bill_id, amount, status, prepared_by, prepared_at) VALUES ('PRQ-T9', ?, 1, 'prepared', ?, ?)").run(bill1.body.id, SA, now);
  const selfId = db.prepare("SELECT id FROM fin_payment_requests WHERE request_no = 'PRQ-T9'").get().id;
  const saSelfAp = await call('POST', `/finance/supplier-payments/${selfId}/decision`, SA, { decision: 'approve' });
  check('Self-approval: the preparer is refused with FIN_SELF_APPROVAL', saSelfAp.status === 403 && saSelfAp.body.code === 'FIN_SELF_APPROVAL', `${saSelfAp.status} ${saSelfAp.body.code}`);
  db.prepare("UPDATE fin_payment_requests SET status = 'rejected' WHERE id = ?").run(selfId);
  const exAcc = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC, { reference: 'SUP-UTR-1' });
  const oldPay = await call('POST', `/accounts-panel/bills/${bill1.body.id}/payments`, ACC, { amount: 100, reference: 'OLD-UTR-1' });
  const bankAcc = await call('GET', `/finance/supplier-payments/${prq.body.id}/bank`, ACC);
  check('Separation: Accounts cannot execute; the old direct "Record payment" is denied by the central Finance right; vendor bank details are refused', exAcc.status === 403 && oldPay.status === 403 && oldPay.body.code === 'FIN_RIGHT_MISSING' && bankAcc.status === 403, `${exAcc.status} ${oldPay.status}/${oldPay.body.code} ${bankAcc.status}`);
  await call('PUT', '/finance/settings', SA, { rights: { [ACC2]: ['view_invoices', 'record_receipts', 'verify_payments', 'view_bank', 'execute_payments', 'manage_expenses', 'view_reports'] }, mfa_for_privileged: true, reason: 'Grant controlled Finance operations' });
  const exNoMfa = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC2, { reference: 'SUP-UTR-1' }, { mfa: false });
  const bankNoMfa = await call('GET', `/finance/supplier-payments/${prq.body.id}/bank`, ACC2, null, { mfa: false });
  check('MFA: with the setting on, execution and bank details need a sign-in verified with MFA', exNoMfa.status === 403 && exNoMfa.body.code === 'FIN_MFA_REQUIRED' && bankNoMfa.status === 403, `${exNoMfa.status} ${bankNoMfa.status}`);
  const exNoRef = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC2, {});
  const ex = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC2, { reference: 'SUP-UTR-1' });
  const bankOk = await call('GET', `/finance/supplier-payments/${prq.body.id}/bank`, ACC2);
  const b1after = (await call('GET', '/finance/supplier-invoices', ACC)).body.bills.find((b) => b.id === bill1.body.id);
  check('Execution: with a UTR the payment is recorded and the supplier invoice is paid; bank details shown to the authorised user only (audited)', exNoRef.status === 400 && ex.status === 200 && ex.body.status === 'paid' && b1after.balance === 0 && b1after.pay_status === 'paid' && bankOk.status === 200 && bankOk.body.account === '123456789012' && audits('vendor_bank_details_viewed') === 1, `${exNoRef.status} ${ex.status} ${b1after.balance} ${bankOk.body.account}`);
  const denyExecution = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'payments', target_type: 'employee', target_id: String(ACC2), actions: [], reason: 'Block supplier payment execution', confirmed: true });
  const directExecutionDenied = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC2, { reference: 'SUP-UTR-REPLAY' });
  const restoreExecution = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'payments', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore payment execution access', confirmed: true });
  check('Control Centre payment permission: employee denial blocks direct supplier-payment execution API and can be reset', denyExecution.status === 200 && directExecutionDenied.status === 403 && directExecutionDenied.body.code === 'FIN_RIGHT_MISSING' && restoreExecution.status === 200, `${denyExecution.status} ${directExecutionDenied.status}/${directExecutionDenied.body.code} ${restoreExecution.status}`);
  const spAcc = (await call('GET', '/finance/supplier-payments', ACC)).body;
  check('Bank details: Accounts lists supplier payments without bank access', spAcc.can_view_bank === false && spAcc.requests.length >= 1);
  await call('PUT', '/finance/settings', SA, { mfa_for_privileged: false });

  // ---------------- GST (current month, before notes)
  const g = (await call('GET', '/finance/gst', ACC)).body;
  const m = day(0).slice(0, 7); const gm = g.months.find((x) => x.month === m);
  check('GST: output CGST/SGST/IGST from invoices, input from supplier invoices, net liability; no filing claimed', gm && gm.output_cgst === 45000 && gm.output_sgst === 45000 && gm.output_igst === 18000 && gm.input_cgst === 17100 && gm.input_sgst === 17100 && gm.net_liability === 73800 && /does not file/.test(g.filing_status), JSON.stringify(gm));
  const gDir = await call('GET', '/finance/gst', PUR);
  check('GST: users without finance rights get nothing', gDir.status === 403);

  // ---------------- credit note, debit note
  const cn = await call('POST', '/finance/credit-notes', ACC, { invoice_id: i1.body.id, taxable: 10000, reason: 'Accessory not supplied' });
  const cnId = cn.body.credit_notes && cn.body.credit_notes[0].id;
  const cnDirNo = await call('POST', `/finance/credit-notes/${cnId}/decision`, DIR, { decision: 'approve' });
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'tier', subject: 'sales_director', txn_type: 'credit_note', max_amount: 100000 });
  const cnDir = await call('POST', `/finance/credit-notes/${cnId}/decision`, DIR, { decision: 'approve', comment: 'Agreed with customer' });
  const cnRow = cnDir.body.credit_notes && cnDir.body.credit_notes.find((c) => c.id === cnId);
  const invAfterCn = (await call('GET', '/finance/invoices', ACC)).body.invoices.find((i) => i.id === i1.body.id);
  check('Credit note: linked to the invoice, approved through the matrix (role rule), numbered, tax adjusted, invoice balance reduced', cn.status === 201 && cnDirNo.status === 403 && cnDir.status === 200 && cnRow.status === 'approved' && /\/CN\//.test(cnRow.cn_no) && cnRow.cgst === 900 && invAfterCn.credited === 11800 && invAfterCn.outstanding === 278200, `${cnDirNo.status} ${cnDir.status} ${cnRow && cnRow.status} ${invAfterCn.outstanding}`);
  const dn = await call('POST', '/finance/debit-notes', ACC, { against: 'supplier_bill', ref_id: bill1.body.id, taxable: 5000, reason: 'Short supply of one item' });
  const dnId = dn.body.debit_notes && dn.body.debit_notes[0].id;
  const dnOver = await call('POST', '/finance/debit-notes', ACC, { against: 'supplier_bill', ref_id: bill1.body.id, taxable: 999999, reason: 'Too much test' });
  const dnAcc2 = await call('POST', `/finance/debit-notes/${dnId}/decision`, ACC2, { decision: 'approve' });
  const dnRejNo = await call('POST', `/finance/debit-notes/${dnId}/decision`, SA, { decision: 'reject' });
  const dnSa = await call('POST', `/finance/debit-notes/${dnId}/decision`, SA, { decision: 'approve' });
  const dnRow = dnSa.body.debit_notes && dnSa.body.debit_notes.find((d) => d.id === dnId);
  check('Debit note: against a supplier invoice with tax impact; needs the adjustments right; rejection needs a reason; approved and numbered', dn.status === 201 && dnOver.status === 400 && dnAcc2.status === 403 && dnRejNo.status === 400 && dnRow.status === 'approved' && /^DN\//.test(dnRow.dn_no) && dnRow.cgst === 450, `${dn.status} ${dnOver.status} ${dnAcc2.status} ${dnRejNo.status} ${dnRow && dnRow.dn_no}`);

  // ---------------- refunds
  const rf = await call('POST', '/finance/refunds', ACC, { party_type: 'customer', order_id: 'ORD-F1', amount: 10000, reason: 'Accessory not supplied' });
  const rfId = rf.body.customer_refunds && rf.body.customer_refunds[0].id;
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: DIR, txn_type: 'customer_refund', max_amount: 5000 });
  const rfEsc = await call('POST', `/finance/refunds/customer/${rfId}/decision`, DIR, { decision: 'approve' });
  const rfPaidEarly = await call('POST', `/finance/refunds/customer/${rfId}/decision`, ACC2, { decision: 'paid', reference: 'RF-UTR-1' });
  const rfSa = await call('POST', `/finance/refunds/customer/${rfId}/decision`, SA, { decision: 'approve' });
  const rfAccPay = await call('POST', `/finance/refunds/customer/${rfId}/decision`, ACC, { decision: 'paid', reference: 'RF-UTR-1' });
  const rfPaid = await call('POST', `/finance/refunds/customer/${rfId}/decision`, ACC2, { decision: 'paid', reference: 'RF-UTR-1' });
  check('Refund: not processed on creation; escalated above the limit; paid only after approval by someone with the execute right', rf.status === 201 && rf.body.customer_refunds[0].status === 'pending' && rfEsc.body.result === 'escalated' && rfPaidEarly.status === 409 && rfSa.body.result === 'approved' && rfAccPay.status === 403 && rfPaid.status === 200 && rfPaid.body.customer_refunds.find((r) => r.id === rfId).status === 'paid', `${rf.status} ${rfEsc.body.result} ${rfPaidEarly.status} ${rfSa.body.result} ${rfAccPay.status} ${rfPaid.status}`);
  const vrBig = await call('POST', '/finance/refunds', ACC, { party_type: 'vendor', vendor_id: 'VEN-F1', bill_id: bill1.body.id, amount: 200000, reason: 'Overpaid' });
  const vr = await call('POST', '/finance/refunds', ACC, { party_type: 'vendor', vendor_id: 'VEN-F1', bill_id: bill1.body.id, original_reference: 'SUP-UTR-1', amount: 5900, reason: 'Debit note settlement' });
  const vrId = vr.body.vendor_refunds && vr.body.vendor_refunds[0].id;
  await call('POST', `/finance/refunds/vendor/${vrId}/decision`, SA, { decision: 'approve' });
  const vrRec = await call('POST', `/finance/refunds/vendor/${vrId}/decision`, ACC2, { decision: 'received', reference: 'VR-UTR-1' });
  check('Vendor refund: capped at what was paid; approved; money received recorded with a reference', vrBig.status === 400 && vrBig.body.code === 'REFUND_EXCEEDS_PAID' && vr.status === 201 && vrRec.status === 200 && vrRec.body.vendor_refunds.find((r) => r.id === vrId).status === 'received', `${vrBig.status} ${vr.status} ${vrRec.status}`);

  // ---------------- expenses
  const E = db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES (?,?,?,?,?,?, 'pending', ?)");
  E.run('EXP-T1', EMP, day(-2), 'Travel', 2500, 'Customer visit Mysuru', now); E.run('EXP-T2', ACC, day(-1), 'Food', 1000, 'Own claim', now);
  const exList = (await call('GET', '/finance/expenses', ACC)).body.expenses;
  const t1 = exList.find((e) => e.id === 'EXP-T1');
  check('Expenses: listed with employee name, ID, department, category, amount and statuses', t1 && t1.employee_id === 'EMP-S9' && t1.department === 'Sales' && t1.amount === 2500 && t1.status === 'pending', JSON.stringify(t1));
  const vOwn = await call('POST', '/finance/expenses/EXP-T2/verify', ACC, {});
  const vOk = await call('POST', '/finance/expenses/EXP-T1/verify', ACC, { note: 'Bill matches' });
  const dNo = await call('POST', '/finance/expenses/EXP-T1/decision', ACC2, { decision: 'approve' });
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'tier', subject: 'accounts', txn_type: 'expense', max_amount: 2000 });
  const dEsc = await call('POST', '/finance/expenses/EXP-T1/decision', ACC2, { decision: 'approve' });
  const dSa = await call('POST', '/finance/expenses/EXP-T1/decision', SA, { decision: 'approve' });
  const ownAp = await call('POST', '/finance/expenses/EXP-T2/decision', ACC, { decision: 'approve' });
  const pay = await call('POST', '/finance/expenses/EXP-T1/pay', ACC, { reference: 'EXP-UTR-1' });
  check('Expenses: no self-verification or self-approval; approval limit escalates; verified, approved, then paid with a reference', vOwn.status === 403 && vOk.status === 200 && vOk.body.verified && dNo.status === 403 && dEsc.body.result === 'escalated' && dSa.body.result === 'approved' && ownAp.status === 403 && ownAp.body.code === 'FIN_SELF_APPROVAL' && pay.status === 200 && pay.body.payment_status === 'paid',
    `${vOwn.status} ${vOk.status} ${dNo.status} ${dEsc.body.result} ${dSa.body.result} ${ownAp.status} ${pay.status}`);

  // ---------------- bank reconciliation
  const baAcc = await call('POST', '/finance/bank/accounts', ACC, { label: 'Main', bank_name: 'Test Bank', account_no: '998877665544', ifsc: 'TEST0001234' });
  const ba = await call('POST', '/finance/bank/accounts', ACC2, { label: 'Main current account', bank_name: 'Test Bank', account_no: '998877665544', ifsc: 'TEST0001234' });
  const accBank = (await call('GET', '/finance/bank', ACC)).body;
  check('Bank: only the bank-info right adds accounts; others see the number masked', baAcc.status === 403 && ba.status === 201 && accBank.accounts[0].account_no === 'XXXX5544' && accBank.accounts[0].masked === true, `${baAcc.status} ${ba.status} ${accBank.accounts[0] && accBank.accounts[0].account_no}`);
  const accId = accBank.accounts[0].id;
  const scopeBankA = await call('POST', '/finance/bank/accounts', ACC2, { label: 'Scoped Bangalore', bank_name: 'Test Bank', account_no: '998877665501', scope_state: 'Karnataka', scope_branch: 'Finance QA Bangalore' });
  const scopeBankB = await call('POST', '/finance/bank/accounts', ACC2, { label: 'Scoped Mysore', bank_name: 'Test Bank', account_no: '998877665502', scope_state: 'Karnataka', scope_branch: 'Finance QA Mysore' });
  const setBranchScope = await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-14', target_type: 'employee', target_id: String(ACCBR), scope_key: 'branch_wise', reason: 'Limit Finance user to assigned branch', confirmed: true });
  const branchScopedBank = (await call('GET', '/finance/bank', ACCBR)).body.accounts || [];
  const resetBranchScope = await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-14', target_type: 'employee', target_id: String(ACCBR), scope_key: null, reason: 'Restore Finance branch scope', confirmed: true });
  check('Control Centre branch scope: bank-account state/branch assignment limits direct Finance API results', scopeBankA.status === 201 && scopeBankB.status === 201 && setBranchScope.status === 200 && branchScopedBank.some((x) => x.label === 'Scoped Bangalore') && !branchScopedBank.some((x) => x.label === 'Scoped Mysore') && resetBranchScope.status === 200, JSON.stringify(branchScopedBank.map((x) => x.label)));
  const csv = [`date,amount,direction,reference,narration`, `${day(0)},200000,credit,UTR-P1,Kaveri Foods`, `${day(0)},218000,credit,UTR-M1,Kaveri + Chennai`, `${day(0)},9999,credit,UNKNOWN-1,Unknown credit`, `${day(0)},118000,debit,SUP-UTR-1,Drive Systems`, `${day(0)},50000,credit,UTR-A1,Mysuru Spices`, `${day(0)},210000,credit,UTR-M1X,Typo`, `${day(0)},200000,credit,UTR-P1,Kaveri Foods`, `${day(0)},118000,credit,X-REF-9,No reference`].join('\n');
  const imp = await call('POST', '/finance/bank/import', ACC, { account_id: accId, csv });
  check('Bank import: references suggest matches (never auto-reconciled), split receipts add up, duplicates and unmatched lines are identified', imp.status === 201 && imp.body.added === 8 && imp.body.suggested === 4 && imp.body.duplicates === 1 && imp.body.unmatched === 3 && imp.body.summary.reconciled === 0, JSON.stringify({ a: imp.body.added, s: imp.body.suggested, d: imp.body.duplicates, u: imp.body.unmatched, m: imp.body.mismatches }));
  const txns = imp.body.txns;
  const tP1 = txns.find((t) => t.reference === 'UTR-P1' && t.status === 'suggested'); const tUnk = txns.find((t) => t.reference === 'UNKNOWN-1'); const tX = txns.find((t) => t.reference === 'X-REF-9');
  const rcOk = await call('POST', `/finance/bank/txns/${tP1.id}`, ACC, { action: 'reconcile', note: 'Checked' });
  const f1m = db.prepare("SELECT id FROM order_payments WHERE order_id = 'ORD-F1' AND reference_number = 'UTR-M1'").get().id;
  const mmatch = await call('POST', `/finance/bank/txns/${tUnk.id}`, ACC, { action: 'match', kind: 'customer_payment', record_id: String(f1m) });
  const rcMis = await call('POST', `/finance/bank/txns/${tUnk.id}`, ACC2, { action: 'reconcile' });
  check('Bank: a verified suggestion is reconciled by a person; a wrong-amount match is a mismatch and is never reconciled', rcOk.status === 200 && rcOk.body.txn.status === 'reconciled' && mmatch.status === 200 && mmatch.body.txn.status === 'mismatch' && rcMis.status === 409, `${rcOk.status} ${mmatch.body.txn && mmatch.body.txn.status} ${rcMis.status}`);
  const rvNo = await call('POST', `/finance/bank/txns/${tUnk.id}`, ACC, { action: 'review' });
  const rv = await call('POST', `/finance/bank/txns/${tUnk.id}`, ACC, { action: 'review', note: 'Customer unclear; may be a deposit' });
  const rsAcc = await call('POST', `/finance/bank/txns/${tUnk.id}`, ACC, { action: 'resolve', outcome: 'unmatch', note: 'Not ours' });
  const rsSa = await call('POST', `/finance/bank/txns/${tUnk.id}`, SA, { action: 'resolve', outcome: 'unmatch', note: 'Not a CRM payment; leave unmatched' });
  check('Bank: uncertain matches go for review with a remark; only a reviewer with the adjustments right resolves them', rvNo.status === 400 && rv.body.txn.status === 'review' && rsAcc.status === 403 && rsSa.status === 200 && rsSa.body.txn.status === 'unmatched' && rsSa.body.history.length >= 4, `${rvNo.status} ${rv.body.txn && rv.body.txn.status} ${rsAcc.status} ${rsSa.status} ${rsSa.body.history && rsSa.body.history.length}`);
  const f2pay = db.prepare("SELECT id FROM order_payments WHERE order_id = 'ORD-F2'").get().id;
  const mX = await call('POST', `/finance/bank/txns/${tX.id}`, ACC, { action: 'match', kind: 'customer_payment', record_id: String(f2pay) });
  const rcSelf = await call('POST', `/finance/bank/txns/${tX.id}`, ACC, { action: 'reconcile' });
  const rcOther = await call('POST', `/finance/bank/txns/${tX.id}`, ACC2, { action: 'reconcile', note: 'Second check' });
  const hist = (await call('GET', `/finance/bank/txns/${tX.id}/history`, ACC)).body;
  check('Bank: a manual match is confirmed by someone else; the reconciliation history keeps every step', mX.body.txn.status === 'matched' && rcSelf.status === 403 && rcSelf.body.code === 'FIN_SELF_VERIFY' && rcOther.status === 200 && rcOther.body.txn.status === 'reconciled' && hist.map((h) => h.action).join(',') === 'imported,match,reconcile', `${mX.body.txn && mX.body.txn.status} ${rcSelf.status} ${rcOther.status} ${hist.map((h) => h.action)}`);
  check('Notify: unmatched bank lines are reported to verifiers', notes(ACC2, 'Bank statement: lines need matching%') >= 1);

  // ---------------- reports and export
  const kinds = Object.keys((await call('GET', '/finance/reports?kind=sales_invoices', ACC)).body.catalogue);
  const statuses = []; for (const k of kinds) statuses.push((await call('GET', `/finance/reports?kind=${k}&period=fy`, ACC)).status);
  const sales = (await call('GET', '/finance/reports?kind=sales_invoices&period=all', ACC)).body;
  check('Reports: all 19 financial reports load from records', kinds.length === 19 && statuses.every((s) => s === 200) && sales.rows.length === 3, `${kinds.length} ${statuses.join('')} ${sales.rows && sales.rows.length}`);
  const csvAcc = await call('GET', '/finance/reports/export?kind=customer_outstanding&period=all', ACC);
  const csvDir = await call('GET', '/finance/reports/export?kind=customer_outstanding&period=all', DIR);
  const suppDir = await call('GET', '/finance/reports?kind=expenses', DIR);
  check('Export: follows the export right (Accounts yes, the approver without it no); audited', csvAcc.status === 200 && /Customer,Invoice/.test(csvAcc.text) && csvDir.status === 403 && suppDir.status === 403 && audits('finance_report_exported') === 1, `${csvAcc.status} ${csvDir.status} ${suppDir.status}`);

  // ---------------- approvals, sweep, audit
  const apSa = (await call('GET', '/finance/approvals', SA)).body; const rulesAcc = await call('GET', '/finance/approval-rules', ACC);
  check('Approvals: the log shows approver, decision and escalations; the matrix is visible to the Super Admin only', apSa.history.some((a) => a.decision === 'escalate') && apSa.history.every((a) => a.approver && a.at) && rulesAcc.status === 403, `${apSa.history.length} ${rulesAcc.status}`);
  const fin = require('../services/finance-panel');
  const s1 = fin.runFinanceSweep(); const s2 = fin.runFinanceSweep();
  check('Sweep: overdue invoices and due supplier invoices notify once per stage (second run sends nothing new)', s1.overdue >= 1 && s1.bills_due >= 1 && s2.overdue === 0 && s2.bills_due === 0 && notes(SE, 'Overdue payment%') >= 1, JSON.stringify([s1, s2]));
  check('Audit: receipts, verification, supplier payment execution, escalation and Super Admin decisions are audited', audits('finance_receipt_recorded') >= 4 && audits('finance_receipt_verified') >= 3 && audits('supplier_payment_executed') === 1 && audits('finance_approval_escalated') >= 3 && audits('finance_super_admin_decision') >= 3);
  const dashAcc = (await call('GET', '/finance/dashboard?period=month', ACC)).body;
  const card = (k) => dashAcc.cards.find((c) => c.key === k);
  check('Dashboard: totals come from the records (overdue, receivables, received this month, reconciliation pending)', card('overdue_customer').amount === 118000 && card('receivables').amount === 396200 && card('received_period').amount === 468000 && card('recon_pending').value >= 1, JSON.stringify(['overdue_customer', 'receivables', 'received_period', 'recon_pending'].map((k) => [k, card(k).value, card(k).amount])));

  // ---------------- central Control Centre enforcement (direct API calls, no frontend navigation)
  const roleInvoice = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'customer-invoices', target_type: 'role', target_id: 'accounts', actions: ['V'], reason: 'Test invoice create restriction', confirmed: true });
  const directInvoiceDenied = await call('POST', '/finance/invoices', ACC, { order_id: 'ORD-F3', hsn_sac: '8422' });
  const legacyInvoiceDenied = await call('POST', '/accounts-panel/invoices', ACC, { order_id: 'ORD-F3', hsn_sac: '8422' });
  const legacyCancelDenied = await call('POST', `/accounts-panel/invoices/${i1.body.id}/cancel`, ACC, { reason: 'Test central invoice cancellation restriction' });
  const employeeInvoice = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'customer-invoices', target_type: 'employee', target_id: String(ACC2), actions: ['V', 'C'], reason: 'Test employee invoice exception', confirmed: true });
  const employeeCanCreate = (await call('GET', '/finance/invoices', ACC2)).body.can_create;
  const resetEmployeeInvoice = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'customer-invoices', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Remove temporary employee exception', confirmed: true });
  const resetRoleInvoice = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'customer-invoices', target_type: 'role', target_id: 'accounts', actions: null, reason: 'Restore inherited invoice actions', confirmed: true });
  check('Control Centre precedence: role action blocks new and legacy invoice create/cancel APIs; explicit employee override wins and resets cleanly', roleInvoice.status === 200 && directInvoiceDenied.status === 403 && legacyInvoiceDenied.status === 403 && legacyCancelDenied.status === 403 && employeeInvoice.status === 200 && employeeCanCreate === true && resetEmployeeInvoice.status === 200 && resetRoleInvoice.status === 200, `${roleInvoice.status} ${directInvoiceDenied.status} ${legacyInvoiceDenied.status} ${legacyCancelDenied.status} ${employeeInvoice.status} ${employeeCanCreate} ${resetEmployeeInvoice.status} ${resetRoleInvoice.status}`);

  const receiptCreateRestriction = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: ['A'], reason: 'Restrict legacy receipt recording', confirmed: true });
  const paymentsBeforeLegacyAttempt = db.prepare("SELECT COUNT(*) AS n FROM order_payments WHERE order_id='ORD-F3'").get().n;
  const legacyReceiptDenied = await call('POST', '/accounts/orders/ORD-F3/payments', ACC2, { amount: 1, type: 'balance', payment_method: 'UPI', reference_number: 'CENTRAL-RECEIPT-DENY' });
  const paymentsAfterLegacyAttempt = db.prepare("SELECT COUNT(*) AS n FROM order_payments WHERE order_id='ORD-F3'").get().n;
  const resetReceiptCreate = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore legacy receipt recording', confirmed: true });
  const receiptVerifyRestriction = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: ['C'], reason: 'Restrict legacy payment verification', confirmed: true });
  const legacyQueueDenied = await call('GET', '/collections/verification-queue', ACC2);
  const legacyReviewDenied = await call('POST', '/collections/reports/999999/review', ACC2, { action: 'verify', note: 'Direct API permission check' });
  const resetReceiptVerify = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'receivables', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore legacy payment verification', confirmed: true });
  check('Control Centre legacy receipt APIs: recording and verification obey central rights without writing denied payments', receiptCreateRestriction.status === 200 && legacyReceiptDenied.status === 403 && paymentsAfterLegacyAttempt === paymentsBeforeLegacyAttempt && resetReceiptCreate.status === 200 && receiptVerifyRestriction.status === 200 && legacyQueueDenied.status === 403 && legacyReviewDenied.status === 403 && resetReceiptVerify.status === 200, `${receiptCreateRestriction.status} ${legacyReceiptDenied.status} ${paymentsBeforeLegacyAttempt}/${paymentsAfterLegacyAttempt} ${resetReceiptCreate.status} ${receiptVerifyRestriction.status} ${legacyQueueDenied.status}/${legacyReviewDenied.status} ${resetReceiptVerify.status}`);

  const roleExport = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'financial-reports', target_type: 'role', target_id: 'accounts', actions: ['V'], reason: 'Test export restriction', confirmed: true });
  const centralExportDenied = await call('GET', '/finance/reports/export?kind=customer_outstanding&period=all', ACC);
  const legacyExportDenied = await call('GET', '/accounts-panel/reports/gst.csv?period=month', ACC);
  const resetRoleExport = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'financial-reports', target_type: 'role', target_id: 'accounts', actions: null, reason: 'Restore inherited report actions', confirmed: true });
  const sensitiveDataDenied = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'bank-sensitive-data', target_type: 'employee', target_id: String(ACC2), actions: [], reason: 'Hide bank account details', confirmed: true });
  const maskedByCentral = (await call('GET', '/finance/bank', ACC2)).body.accounts[0]?.account_no;
  const resetSensitiveData = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'bank-sensitive-data', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore inherited bank visibility', confirmed: true });
  const supplierRoleRestriction = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'supplier-payables', target_type: 'role', target_id: 'accounts', actions: ['A'], reason: 'Restrict supplier invoice entry', confirmed: true });
  const legacySupplierInvoiceDenied = await call('POST', '/accounts-panel/bills', ACC, { vendor_id: 'VEN-F1', bill_no: 'CENTRAL-DENY', taxable: 1, bill_date: day(0) });
  const resetSupplierRole = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'supplier-payables', target_type: 'role', target_id: 'accounts', actions: null, reason: 'Restore supplier invoice entry', confirmed: true });
  const refundRightsGrant = await call('PUT', '/finance/settings', SA, { rights: { [ACC2]: ['view_invoices', 'record_receipts', 'verify_payments', 'view_bank', 'execute_payments', 'manage_expenses', 'view_reports', 'approve_refunds'] }, reason: 'Grant controlled refund approval for the legacy API check' });
  const refundEmployeeRestriction = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'adjustments-refunds', target_type: 'employee', target_id: String(ACC2), actions: ['C'], reason: 'Restrict refund approvals', confirmed: true });
  const legacyRefundApprovalDenied = await call('POST', `/accounts-panel/refunds/${rfId}/decision`, ACC2, { decision: 'approve', note: 'Direct API permission check' });
  const resetRefundEmployee = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-14', feature_id: 'adjustments-refunds', target_type: 'employee', target_id: String(ACC2), actions: null, reason: 'Restore refund approval', confirmed: true });
  check('Control Centre legacy Books APIs: supplier invoice entry and refund approval honor central feature rights', supplierRoleRestriction.status === 200 && legacySupplierInvoiceDenied.status === 403 && refundRightsGrant.status === 200 && legacyRefundApprovalDenied.status === 403 && resetSupplierRole.status === 200 && refundEmployeeRestriction.status === 200 && resetRefundEmployee.status === 200, `${supplierRoleRestriction.status} ${legacySupplierInvoiceDenied.status} ${refundRightsGrant.status} ${legacyRefundApprovalDenied.status} ${resetSupplierRole.status} ${refundEmployeeRestriction.status} ${resetRefundEmployee.status}`);
  const adminHistory = await call('GET', '/admin/control-centre/access-history', SA);
  check('Control Centre direct API: new and legacy exports plus bank details follow feature rights; changes appear in central audit history', roleExport.status === 200 && centralExportDenied.status === 403 && legacyExportDenied.status === 403 && resetRoleExport.status === 200 && sensitiveDataDenied.status === 200 && maskedByCentral === 'XXXX5544' && resetSensitiveData.status === 200 && adminHistory.status === 200 && adminHistory.body.some((x) => x.action === 'feature_permission_changed' && /2-14/.test(x.entity_id)), `${roleExport.status} ${centralExportDenied.status}/${legacyExportDenied.status} ${resetRoleExport.status} ${maskedByCentral} ${adminHistory.status}`);

  const approvalFeature = await call('GET', '/admin/control-centre/access/2-14/approval-authority', SA);
  check('Control Centre keeps approval-limit editing not connected to its permission editor', approvalFeature.status === 404, String(approvalFeature.status));
}

run().catch((e) => { console.error(e); results.push(false); }).finally(async () => {
  if (server) await tb.stopChild(server.child);
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exit(results.length - p ? 1 : 0);
});
