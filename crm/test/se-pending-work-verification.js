'use strict';

/**
 * Sales Engineer pending work (owner's list, 29 Oct 2026), API level on an isolated database:
 *   A. automatic pipeline stages and conversion rate (conversion = order confirmed)
 *   B. proforma invoice: only from an approved, sent quotation; owner's figures (packing 3%, GST on basic + packing);
 *      numbering; payment received from Accounts' records; PDF; scope; settings and cancel rights
 *   C. price negotiation: the customer's price goes for approval; the decision puts a call on the owner's My Day
 *   D. payment-due calls: one call per due instalment, closed when it is paid
 *   E. nearest field person by GPS, customer visit request, service ranking; scope and role checks
 *   F. expense advances: Super Admin / Accounts record, the employee sees the balance, nobody else
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'se-pending-work', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId, raw) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', buf: Buffer.from(await res.arrayBuffer()) };
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now();
const SE = users.rajesh; const OTHER_SE = users.seTN; const ADMIN = users.admin; const ACC = users.accounts; const BH = users.bhKA;

function lead(id, extra = {}) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, city, state, branch, status, owner_id, disposition, created_at, assigned_at)
    VALUES (?, ?, ?, '9876500000', 'Bengaluru', 'Karnataka', 'Karnataka', ?, ?, ?, ?, ?)`)
    .run(id, `${id} Customer`, `${id} Foods`, extra.status || 'assigned', extra.owner || SE, extra.disposition || null, now - 3600e3, now - 3600e3);
}
function quote(id, leadId, extra = {}) {
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, product_code, base_selling_price, quantity,
    gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type)
    VALUES (?, ?, 'L Sealer with shrink tunnel', '385000', ?, ?, ?, ?, NULL, 385000, 1, 385000, 0, 0, 385000, 18, 69300, 454300, 'machine_quotation')`)
    .run(id, leadId, extra.status || 'sent', now - 1800e3, extra.owner || SE, extra.approval || 'not_required');
}

(async () => {
  try {
    server = await tb.startTestServer();
    // Rajesh is on duty in Bengaluru; another SE in the same state checked in in Mysuru.
    const today = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
    const att = db.prepare('INSERT INTO attendance (user_id, work_date, check_in_at, check_in_lat, check_in_lng, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    att.run(SE, today, now - 7200e3, 12.9716, 77.5946, 'checked_in', now);
    att.run(users.seKA, today, now - 7200e3, 12.2958, 76.6394, 'checked_in', now);
    att.run(users.serviceKA, today, now - 7200e3, 12.98, 77.6, 'checked_in', now);

    // ------------------------------------------------------------ A. pipeline
    lead('ENQ-PW-NEW'); lead('ENQ-PW-INT', { disposition: 'interested', status: 'contacted' }); lead('ENQ-PW-LOST', { status: 'lost' });
    lead('ENQ-PW-SENT', { status: 'quoted' }); quote('Q-PW-SENT', 'ENQ-PW-SENT');
    lead('ENQ-PW-ORD', { status: 'won' }); quote('Q-PW-ORD', 'ENQ-PW-ORD', { status: 'won' });
    db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status, dispatch_status) VALUES ('ORD-PW-1', 'ENQ-PW-ORD', 'Q-PW-ORD', 'L Sealer', '454300', 'Order Received', ?, 'confirmed', 'pending')").run(now);
    let p = await call('GET', '/api/sales-pipeline/summary', null, SE);
    const byKey = (s, k) => (s.stages.find((x) => x.key === k) || {});
    check('A1 pipeline summary for the Sales Engineer (200, own enquiries)', p.status === 200 && p.body.total_enquiries === 5, `status=${p.status} total=${p.body && p.body.total_enquiries}`);
    check('A2 stages are worked out from facts: new / interested / quotation sent / order confirmed / lost',
      byKey(p.body, 'new_enquiry').count === 1 && byKey(p.body, 'interested').count === 1 && byKey(p.body, 'quotation_sent').count === 1 && byKey(p.body, 'order_confirmed').count === 1 && p.body.lost === 1,
      JSON.stringify(p.body.stages.map((s) => [s.key, s.count])));
    check('A3 conversion = orders confirmed / enquiries (1 of 5 = 20%)', p.body.orders_confirmed === 1 && p.body.conversion_rate_pct === 20, `${p.body.orders_confirmed} / ${p.body.conversion_rate_pct}%`);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at) VALUES ('ORD-PW-1', 250000, 'advance', ?)").run(now);
    let st = await call('GET', '/api/sales-pipeline/stages?ids=ENQ-PW-ORD,ENQ-PW-NEW', null, SE);
    check('A4 a recorded payment moves the order to Payment Received', st.body.stages['ENQ-PW-ORD'].key === 'payment_received', JSON.stringify(st.body.stages));
    db.prepare("UPDATE orders SET dispatch_status = 'dispatched', dispatch_date = ? WHERE id = 'ORD-PW-1'").run(now);
    st = await call('GET', '/api/sales-pipeline/stages?ids=ENQ-PW-ORD', null, SE);
    check('A5 dispatch moves it to Delivered', st.body.stages['ENQ-PW-ORD'].key === 'delivered');
    st = await call('GET', '/api/sales-pipeline/stages?ids=ENQ-PW-ORD', null, OTHER_SE);
    check('A6 another Sales Engineer does not see the stage of an enquiry outside their scope', st.status === 200 && !st.body.stages['ENQ-PW-ORD']);

    // ------------------------------------------------------------ B. proforma invoice
    lead('ENQ-PW-PI', { status: 'quoted' }); quote('Q-PW-DRAFT', 'ENQ-PW-PI', { status: 'draft' }); quote('Q-PW-PEND', 'ENQ-PW-PI', { status: 'sent', approval: 'pending' }); quote('Q-PW-PI', 'ENQ-PW-PI');
    const ship = 'ENQ-PW-PI Foods, 16/403 Main Road, Calicut 673104, Ph: 9876500000';
    let r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-DRAFT', consignee: ship }, SE);
    check('B1 no proforma invoice from a quotation not yet sent (409)', r.status === 409 && r.body.code === 'PROFORMA_NOT_READY', `status=${r.status}`);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-PEND', consignee: ship }, SE);
    check('B2 no proforma invoice while the price waits for approval (409)', r.status === 409, `status=${r.status}`);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-PI', consignee: 'short' }, SE);
    check('B3 consignee address is required (400)', r.status === 400);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-PI', consignee: ship }, OTHER_SE);
    check('B4 a Sales Engineer cannot issue one on another engineer\'s quotation (403)', r.status === 403, `status=${r.status}`);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-PI', consignee: ship, buyer_order_no: 'PO-77', amount: 1, grand_total: 1 }, SE);
    const pi = r.body && r.body.proforma;
    check('B5 issued from the sent quotation with the next number PI/MAC/0001 (201)', r.status === 201 && pi && pi.pi_number === 'PI/MAC/0001', `status=${r.status} ${pi && pi.pi_number}`);
    check('B6 owner\'s figures: basic 3,85,000; packing 3% 11,550; GST 18% on basic+packing 71,379; total 4,67,929 (client amounts ignored)',
      pi && pi.basic_amount === 385000 && pi.packing_amount === 11550 && pi.gst_amount === 71379 && pi.grand_total === 467929, pi && JSON.stringify([pi.basic_amount, pi.packing_amount, pi.gst_amount, pi.grand_total]));
    db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status) VALUES ('ORD-PW-2', 'ENQ-PW-PI', 'Q-PW-PI', 'L Sealer', '467929', 'Order Received', ?, 'pending')").run(now);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at) VALUES ('ORD-PW-2', 250000, 'advance', ?)").run(now);
    r = await call('GET', `/api/proforma-invoices/${encodeURIComponent(pi.id)}`, null, SE);
    check('B7 payment received comes from Accounts\' records; balance 2,17,929', r.body.proforma.payment_received === 250000 && r.body.proforma.balance === 217929, JSON.stringify([r.body.proforma.payment_received, r.body.proforma.balance]));
    const pdf = await call('GET', `/api/proforma-invoices/${encodeURIComponent(pi.id)}/pdf`, null, SE, true);
    check('B8 the PDF is served to the owner', pdf.status === 200 && pdf.type.includes('application/pdf') && pdf.buf.slice(0, 4).toString() === '%PDF', `status=${pdf.status} bytes=${pdf.buf.length}`);
    const otherPdf = await call('GET', `/api/proforma-invoices/${encodeURIComponent(pi.id)}/pdf`, null, OTHER_SE, true);
    check('B9 another Sales Engineer cannot open it (403)', otherPdf.status === 403);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PW-PI', consignee: ship }, SE);
    check('B10 the next one is PI/MAC/0002', r.status === 201 && r.body.proforma.pi_number === 'PI/MAC/0002');
    st = await call('GET', '/api/sales-pipeline/stages?ids=ENQ-PW-PI', null, SE);
    check('B11 the enquiry is now at Proforma Invoice Issued', st.body.stages['ENQ-PW-PI'].key === 'proforma_issued', JSON.stringify(st.body.stages));
    r = await call('PUT', '/api/proforma-invoices/settings', { next_number: 500 }, SE);
    check('B12 only Super Admin changes proforma settings (403 for a Sales Engineer)', r.status === 403);
    r = await call('PUT', '/api/proforma-invoices/settings', { next_number: 1 }, ADMIN);
    check('B13 a number already issued cannot be reused (400)', r.status === 400, r.body && r.body.error);
    r = await call('PUT', '/api/proforma-invoices/settings', { next_number: 115 }, ADMIN);
    check('B14 Super Admin sets the next number (200)', r.status === 200 && r.body.settings.next_number === 115);
    r = await call('POST', `/api/proforma-invoices/${encodeURIComponent(pi.id)}/cancel`, { reason: 'wrong address' }, SE);
    check('B15 a Sales Engineer cannot cancel a proforma invoice (403)', r.status === 403);
    r = await call('POST', `/api/proforma-invoices/${encodeURIComponent(pi.id)}/cancel`, { reason: 'wrong address' }, ACC);
    check('B16 Accounts can cancel with a reason (200)', r.status === 200 && r.body.proforma.status === 'cancelled');

    // ------------------------------------------------------------ C. price negotiation
    lead('ENQ-PW-NEG', { status: 'quoted' }); quote('Q-PW-NEG', 'ENQ-PW-NEG');
    r = await call('PATCH', '/api/quotations/Q-PW-NEG', { expected_price: '350000', expected_price_reason: 'Competitor offer' }, SE);
    const negQ = db.prepare('SELECT * FROM quotations WHERE id = ?').get('Q-PW-NEG');
    check('C1 the customer\'s price is saved and goes for approval', r.status === 200 && Number(negQ.expected_price) === 350000 && negQ.approval_status === 'pending', `status=${r.status} approval=${negQ.approval_status} ${r.body && r.body.error}`);
    db.prepare("DELETE FROM tasks WHERE lead_id = 'ENQ-PW-NEG'").run();
    r = await call('PATCH', '/api/quotations/Q-PW-NEG/approval', { action: 'approved', comments: 'OK for repeat customer' }, ADMIN);
    const cb = db.prepare("SELECT * FROM tasks WHERE lead_id = 'ENQ-PW-NEG' AND status IN ('open','scheduled')").get();
    check('C2 the decision puts a call to the customer on the owner\'s My Day', r.status === 200 && cb && Number(cb.owner_id) === Number(SE) && /Price decision on Q-PW-NEG/.test(cb.notes || '') && cb.due_at > now,
      `status=${r.status} ${r.body && r.body.error} task=${cb && cb.notes}`);

    // ------------------------------------------------------------ D. payment-due calls
    require('../services/collections').ensureSchema();
    const plan = db.prepare("INSERT INTO order_payment_plan (order_id, seq, label, amount, due_type, due_date, created_at) VALUES ('ORD-PW-1', ?, ?, ?, 'date', ?, ?)");
    db.prepare('DELETE FROM order_payments WHERE order_id = ?').run('ORD-PW-1');
    plan.run(1, 'Advance', 100000, now - 86400e3, now); plan.run(2, 'Balance', 200000, now + 30 * 86400e3, now);
    const calls = require('../services/payment-calls');
    let sw = calls.runPaymentCallSweep();
    const payTasks = () => db.prepare("SELECT * FROM tasks WHERE lead_id = 'ENQ-PW-ORD' AND type = 'Payment Follow-up Call'").all();
    check('D1 a call is scheduled for the instalment that is due, none for the later one', sw.scheduled === 1 && payTasks().length === 1 && /Advance/.test(payTasks()[0].notes), JSON.stringify(sw));
    calls.runPaymentCallSweep();
    check('D2 running again does not add a second call', payTasks().length === 1);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at) VALUES ('ORD-PW-1', 100000, 'advance', ?)").run(now);
    sw = calls.runPaymentCallSweep();
    check('D3 when the instalment is paid its call closes itself', sw.closed === 1 && payTasks()[0].status === 'completed', JSON.stringify(sw));
    sw = calls.runPaymentCallSweep(now + 31 * 86400e3);
    check('D4 the next instalment gets its own call on its due date', sw.scheduled === 1 && payTasks().length === 2, JSON.stringify(sw));

    // ------------------------------------------------------------ E. nearest field person
    r = await call('GET', '/api/field-assign/nearest?role=sales&location=' + encodeURIComponent('https://www.google.com/maps/place/x/@12.9352,77.6245,15z'), null, BH);
    check('E1 nearest Sales Engineer from a Google Maps link: Rajesh (Bengaluru) before the Mysuru engineer',
      r.status === 200 && r.body.candidates[0].user_id === SE && r.body.candidates[0].distance_km < 10 && r.body.candidates.some((c) => c.user_id === users.seKA), r.body && JSON.stringify(r.body.candidates && r.body.candidates.slice(0, 2)));
    r = await call('GET', '/api/field-assign/nearest?role=sales&location=nowhere', null, BH);
    check('E2 an unreadable location is refused (400)', r.status === 400);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-PW-NEW', location: '12.9352, 77.6245', scheduled_date: today, notes: 'wants a demo' }, BH);
    const v = r.body && r.body.visit;
    check('E3 the Branch Head assigns a customer visit to the nearest Sales Engineer (201)', r.status === 201 && v && Number(v.owner_id) === Number(SE) && v.visit_type === 'sales_field' && Number(v.customer_lat) === 12.9352, `status=${r.status} ${r.body && r.body.error}`);
    const n = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND type = 'service_visit_assigned' AND entity_id LIKE ?").get(SE, `${v && v.id}:%`);
    check('E4 the engineer is notified', !!n);
    // Owner, 5 Nov 2026: a field visit booked by a Sales Engineer goes automatically to whoever is nearest (was: refused).
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-PW-NEW', location: '12.30, 76.64', scheduled_date: today }, SE);
    check('E5a a Sales Engineer cannot book a field visit before recording technical requirements (409)', r.status === 409 && /technical requirement/i.test(r.body && r.body.error || ''), `status=${r.status} ${r.body && r.body.error}`);
    db.prepare(`INSERT INTO technical_data (lead_id, technical_input, requirement_form, status, created_at, updated_at, updated_by)
      VALUES ('ENQ-PW-NEW','Customer needs a pouch packing machine','Pouch packing, 50 packs per minute','completed',?,?,?)`).run(now, now, SE);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-PW-NEW', location: '12.30, 76.64', scheduled_date: today }, SE);
    check('E5b after requirements are saved the visit is assigned to the nearer engineer (201)', r.status === 201 && r.body.assigned_to && r.body.assigned_to.user_id === users.seKA && Number(r.body.visit.owner_id) === Number(users.seKA), `status=${r.status} ${r.body && r.body.error}`);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-PW-NEW', location: '12.93, 77.62', scheduled_date: today, assign_to: OTHER_SE }, BH);
    check('E6 assign_to must be one of the people offered (400)', r.status === 400);
    r = await call('GET', '/api/field-assign/nearest?role=service&lat=12.97&lng=77.59', null, BH);
    check('E7 Service Engineers are ranked the same way (role=service)', r.status === 200 && r.body.candidates[0] && r.body.candidates[0].user_id === users.serviceKA, r.body && JSON.stringify(r.body.candidates && r.body.candidates[0]));

    // ------------------------------------------------------------ F. expense advances
    r = await call('POST', '/api/expense-advances', { user_id: SE, amount: 5000, paid_on: today, method: 'UPI' }, SE);
    check('F1 a Sales Engineer cannot record an advance (403)', r.status === 403);
    r = await call('POST', '/api/expense-advances', { user_id: SE, amount: 5000, paid_on: today, method: 'UPI', reference: 'UTR1' }, ADMIN);
    check('F2 Super Admin records an advance (201)', r.status === 201 && r.body.advance_given === 5000);
    db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-PW-1', ?, ?, 'Meals', 1200, 'approved', ?), ('EXP-PW-2', ?, ?, 'Toll', 300, 'pending', ?)").run(SE, today, now, SE, today, now);
    r = await call('GET', '/api/expense-advances', null, SE);
    check('F3 the engineer sees advance 5,000, approved 1,200, pending 300, balance 3,800', r.status === 200 && r.body.advance_given === 5000 && r.body.expenses_approved === 1200 && r.body.expenses_pending === 300 && r.body.balance_with_employee === 3800, JSON.stringify(r.body && [r.body.advance_given, r.body.expenses_approved, r.body.expenses_pending, r.body.balance_with_employee]));
    r = await call('GET', `/api/expense-advances?user_id=${SE}`, null, OTHER_SE);
    check('F4 another Sales Engineer cannot see them (403)', r.status === 403);
    r = await call('POST', '/api/expense-advances', { user_id: SE, amount: 1000, paid_on: today }, ACC);
    check('F5 Accounts can record an advance too (201)', r.status === 201 && r.body.advance_given === 6000);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
