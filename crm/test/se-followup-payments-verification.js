'use strict';

/**
 * Sales Engineer follow-ups and payments (owner, 30 Oct 2026), API level on an isolated database:
 *   A. sending a quotation puts one call-back on the owner's My Day: the time picked, else 11:00 tomorrow;
 *      a log-only attempt (not delivered) schedules nothing; the list says when it was last sent
 *   B. the customer's asked price: after the Super Admin decides, the quotation shows it was approved after the last send
 *   C. "customer will pay later": full amount = promise (payment call moves); part amount splits the instalment, the
 *      balance goes on a new date or onto the next instalment; the plan total never changes; checks and scope
 *   D. the payment-call sweep calls on the promised date, not the original due date
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'se-followup-payments', isolate: true });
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
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now();
const IST = 5.5 * 3600e3;
const SE = users.rajesh; const OTHER_SE = users.seTN; const ADMIN = users.admin;
const istDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const dayPlus = (n) => istDay(now + n * 86400e3);

function lead(id, extra = {}) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, city, state, branch, status, owner_id, created_at, assigned_at)
    VALUES (?, ?, ?, '9876500000', 'Bengaluru', 'Karnataka', 'Karnataka', ?, ?, ?, ?)`)
    .run(id, `${id} Customer`, `${id} Foods`, extra.status || 'contacted', extra.owner || SE, now - 3600e3, now - 3600e3);
}
function quote(id, leadId, extra = {}) {
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, base_selling_price, quantity,
    gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type, valid_till)
    VALUES (?, ?, 'L Sealer with shrink tunnel', '385000', ?, ?, ?, ?, 385000, 1, 385000, 0, 0, 385000, 18, 69300, 454300, 'machine_quotation', '2099-12-31')`)
    .run(id, leadId, extra.status || 'draft', now - 1800e3, SE, extra.approval || 'not_required');
}
const openTasks = (leadId) => db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled')").all(leadId);

(async () => {
  try {
    await db.stageMigrationsPromise;
    tb.checkInToday(db, [SE, OTHER_SE]); // Batch 1: the server enforces the existing check-in rule for calls
    server = await tb.startTestServer();

    // ------------------------------------------------------------ A. call-back after a quotation is sent
    lead('ENQ-FP-A'); quote('Q-FP-A', 'ENQ-FP-A');
    let r = await call('POST', '/api/quotations/Q-FP-A/send', { channel: 'Email' }, SE);
    check('A1 a log-only attempt (not delivered) schedules no call-back', r.status === 201 && r.body.delivery_status === 'not_sent' && openTasks('ENQ-FP-A').length === 0, `status=${r.status} tasks=${openTasks('ENQ-FP-A').length}`);
    r = await call('POST', '/api/quotations/Q-FP-A/send', { channel: 'WhatsApp', delivery: 'manual', note: 'shared from my phone' }, SE);
    let t = openTasks('ENQ-FP-A');
    const nextDay = new Date(`${dayPlus(1)}T12:00:00Z`).getUTCDay() === 0 ? dayPlus(2) : dayPlus(1); // automatic dates skip Sunday
    const tomorrow11 = Date.parse(`${nextDay}T11:00:00+05:30`);
    check('A2 a shared quotation puts one call-back on the owner\'s My Day at 11:00 tomorrow', r.status === 201 && t.length === 1 && Number(t[0].owner_id) === Number(SE) && t[0].due_at === tomorrow11 && /Quotation Q-FP-A sent/.test(t[0].notes) && r.body.follow_up_at === tomorrow11,
      `status=${r.status} n=${t.length} due=${t[0] && new Date(t[0].due_at).toISOString()} body=${r.body && r.body.follow_up_at}`);
    const lA = db.prepare('SELECT status, callback_at FROM leads WHERE id = ?').get('ENQ-FP-A');
    check('A3 the enquiry moves to Quoted with the call-back time set', lA.status === 'quoted' && lA.callback_at === tomorrow11, JSON.stringify(lA));
    const in2h = now + 2 * 3600e3;
    r = await call('POST', '/api/quotations/Q-FP-A/send', { channel: 'Email', delivery: 'manual', follow_up_at: in2h }, SE);
    t = openTasks('ENQ-FP-A');
    check('A4 sending again with a chosen time moves the same call-back (still one open task)', r.status === 201 && t.length === 1 && t[0].due_at === in2h, `n=${t.length} due=${t[0] && t[0].due_at}`);
    r = await call('POST', '/api/quotations/Q-FP-A/send', { channel: 'Email', delivery: 'manual', follow_up_at: now + 400 * 86400e3 }, SE);
    t = openTasks('ENQ-FP-A');
    check('A5 a time more than 60 days away is not used (11:00 tomorrow instead)', r.status === 201 && t[0].due_at === tomorrow11, `due=${t[0] && t[0].due_at}`);
    r = await call('GET', '/api/quotations', null, SE);
    const listed = (r.body || []).find((q) => q.id === 'Q-FP-A');
    check('A6 the quotation list says when it was last sent', listed && Number(listed.last_sent_at) >= now, JSON.stringify(listed && listed.last_sent_at));

    // ------------------------------------------------------------ B. asked price approved after the last send
    r = await call('PATCH', '/api/quotations/Q-FP-A', { expected_price: '350000', expected_price_reason: 'Competitor offer' }, SE);
    check('B1 the customer\'s price goes to approval', r.status === 200 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get('Q-FP-A').approval_status === 'pending', `status=${r.status} ${r.body && r.body.error}`);
    r = await call('PATCH', '/api/quotations/Q-FP-A/approval', { action: 'approved', comments: 'Repeat customer' }, ADMIN);
    r = await call('GET', '/api/quotations', null, SE);
    const after = (r.body || []).find((q) => q.id === 'Q-FP-A');
    check('B2 after approval the engineer sees a new price approved after the last send (to send again)', after && after.approval_status === 'approved' && Number(after.expected_price) === 350000 && Number(after.approved_at) > Number(after.last_sent_at),
      JSON.stringify(after && { a: after.approval_status, p: after.expected_price, at: after.approved_at, sent: after.last_sent_at }));
    r = await call('POST', '/api/quotations/Q-FP-A/send', { channel: 'WhatsApp', delivery: 'manual' }, SE);
    const resent = ((await call('GET', '/api/quotations', null, SE)).body || []).find((q) => q.id === 'Q-FP-A');
    check('B3 once forwarded to the customer it no longer asks to be sent', r.status === 201 && Number(resent.last_sent_at) >= Number(resent.approved_at), `status=${r.status} ${r.body && r.body.error}`);

    // ------------------------------------------------------------ C. customer will pay later
    lead('ENQ-FP-O', { status: 'won' }); quote('Q-FP-O', 'ENQ-FP-O', { status: 'won' });
    db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status, dispatch_status) VALUES ('ORD-FP-1', 'ENQ-FP-O', 'Q-FP-O', 'L Sealer', '300000', 'Order Received', ?, 'confirmed', 'pending')").run(now);
    require('../services/collections').ensureSchema();
    r = await call('PUT', '/api/collections/orders/ORD-FP-1/plan', { instalments: [
      { label: 'Advance', amount: 100000, due_type: 'date', due_date: dayPlus(-2) },
      { label: 'Before dispatch', amount: 120000, due_type: 'date', due_date: dayPlus(20) },
      { label: 'Balance', amount: 80000, due_type: 'date', due_date: dayPlus(40) },
    ] }, SE);
    const payable = r.body && r.body.payable;
    check('C0 the plan is set up (3 instalments)', r.status === 200 && r.body.plan.length === 3, `status=${r.status} ${r.body && r.body.error} payable=${payable}`);
    const planOf = async () => (await call('GET', '/api/collections/orders/ORD-FP-1', null, SE)).body.plan;
    let plan = await planOf();
    const adv = plan[0];
    // A payment call already exists for the overdue advance.
    require('../services/payment-calls').runPaymentCallSweep();
    const payCall = () => db.prepare("SELECT * FROM tasks WHERE lead_id = 'ENQ-FP-O' AND type = 'Payment Follow-up Call' AND status IN ('open','scheduled') AND instr(notes, ?) > 0").get(`[PAY:${adv.id}]`);
    check('C1 the overdue advance has a payment call today', payCall() && istDay(payCall().due_at) === dayPlus(0), JSON.stringify(payCall() && payCall().due_date));

    r = await call('POST', `/api/collections/instalments/${adv.id}/reschedule`, { amount: 100000, pay_date: dayPlus(3), note: 'after month end' }, SE);
    plan = await planOf();
    check('C2 the full amount later is a promise: plan unchanged, promise date set, payment call moved to 10:00 that day',
      r.status === 200 && plan.length === 3 && plan[0].amount === 100000 && istDay(plan[0].promise_date) === dayPlus(3) && payCall().due_at === Date.parse(`${dayPlus(3)}T10:00:00+05:30`),
      `status=${r.status} ${r.body && r.body.error} call=${payCall() && payCall().due_date}`);

    r = await call('POST', `/api/collections/instalments/${adv.id}/reschedule`, { amount: 60000, pay_date: dayPlus(2), balance: 'new_date', balance_date: dayPlus(10) }, SE);
    plan = await planOf();
    const total = plan.reduce((s, i) => s + i.amount, 0);
    check('C3 part now, balance on a new date: advance becomes 60,000 promised, a 40,000 "Advance (balance)" instalment follows, total unchanged',
      r.status === 200 && plan.length === 4 && plan[0].amount === 60000 && istDay(plan[0].promise_date) === dayPlus(2) && plan[1].label === 'Advance (balance)' && plan[1].amount === 40000 && istDay(plan[1].due_date) === dayPlus(10) && plan[2].label === 'Before dispatch' && Math.abs(total - payable) < 1,
      `status=${r.status} ${r.body && r.body.error} ${JSON.stringify(plan.map((i) => [i.seq, i.label, i.amount]))}`);
    check('C4 the change is in the audit log', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_instalment_rescheduled' AND entity_id = 'ORD-FP-1'").get().n === 1);

    // Accounts verified 20,000 of the advance; the customer will pay 30,000 more and the rest with the next instalment.
    db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at) VALUES ('ORD-FP-1', 20000, 'advance', ?)").run(now);
    plan = await planOf();
    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 30000, pay_date: dayPlus(1), balance: 'next' }, SE);
    plan = await planOf();
    check('C5 part now, balance with the next instalment: advance = 20,000 paid + 30,000 promised; "Advance (balance)" grows by 10,000; paid money stays',
      r.status === 200 && plan.length === 4 && plan[0].amount === 50000 && plan[0].paid === 20000 && plan[0].remaining === 30000 && plan[1].amount === 50000 && Math.abs(plan.reduce((s, i) => s + i.amount, 0) - payable) < 1,
      `status=${r.status} ${r.body && r.body.error} ${JSON.stringify(plan.map((i) => [i.label, i.amount, i.paid]))}`);

    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 50000, pay_date: dayPlus(1), balance: 'next' }, SE);
    check('C6 more than the open amount is refused (400)', r.status === 400 && /open amount/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 10000, pay_date: dayPlus(-1), balance: 'next' }, SE);
    check('C7 a date in the past is refused (400)', r.status === 400);
    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 10000, pay_date: dayPlus(5), balance: 'new_date', balance_date: dayPlus(4) }, SE);
    check('C8 a balance date before the payment date is refused (400)', r.status === 400);
    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 10000, pay_date: dayPlus(5) }, SE);
    check('C9 part amount without saying when the balance comes is refused (400)', r.status === 400);
    r = await call('POST', `/api/collections/instalments/${plan[3].id}/reschedule`, { amount: 10000, pay_date: dayPlus(45), balance: 'next' }, SE);
    check('C10 "with the next instalment" on the last instalment is refused (400)', r.status === 400 && /no later instalment/.test(r.body.error));
    r = await call('POST', `/api/collections/instalments/${plan[0].id}/reschedule`, { amount: 10000, pay_date: dayPlus(5), balance: 'next' }, OTHER_SE);
    check('C11 another Sales Engineer cannot change it (403)', r.status === 403, `${r.status}`);

    // ------------------------------------------------------------ D. payment call on the promised date
    lead('ENQ-FP-D', { status: 'won' }); quote('Q-FP-D', 'ENQ-FP-D', { status: 'won' });
    db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status, dispatch_status) VALUES ('ORD-FP-2', 'ENQ-FP-D', 'Q-FP-D', 'L Sealer', '100000', 'Order Received', ?, 'confirmed', 'pending')").run(now);
    r = await call('PUT', '/api/collections/orders/ORD-FP-2/plan', { instalments: [{ label: 'Full payment', amount: Number((await call('GET', '/api/collections/orders/ORD-FP-2', null, SE)).body.payable), due_type: 'date', due_date: dayPlus(-1) }] }, SE);
    const inst2 = r.body.plan[0];
    await call('POST', `/api/collections/instalments/${inst2.id}/promise`, { promise_date: dayPlus(4) }, SE);
    const sw = require('../services/payment-calls').runPaymentCallSweep();
    const call2 = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = 'ENQ-FP-D' AND type = 'Payment Follow-up Call'").get().n;
    check('D1 an overdue instalment the customer promised for a later date gets no call today', call2 === 0, `calls=${call2} ${JSON.stringify(sw)}`);
    const later = require('../services/payment-calls').runPaymentCallSweep(Date.parse(`${dayPlus(4)}T09:00:00+05:30`));
    const call3 = db.prepare("SELECT due_at FROM tasks WHERE lead_id = 'ENQ-FP-D' AND type = 'Payment Follow-up Call'").get();
    check('D2 on the promised day the call is put on My Day at 10:00', later.scheduled >= 1 && call3 && call3.due_at === Date.parse(`${dayPlus(4)}T10:00:00+05:30`), JSON.stringify(call3));

    // ------------------------------------------------------------ E. new connected-call dispositions
    lead('ENQ-FP-E1'); lead('ENQ-FP-E2'); lead('ENQ-FP-E3');
    const cbAt = new Date(now + 26 * 3600e3).toISOString();
    for (const [id, disp] of [['ENQ-FP-E1', 'cost_high'], ['ENQ-FP-E2', 'not_responding']]) {
      r = await call('POST', `/api/leads/${id}/call-log`, { direction: 'Outgoing', disposition: disp, remarks: 'test' }, SE);
      const refused = r.status === 400;
      // 11 Dec 2026 (fixture aligned): "Price too high" also needs the customer's reason (price objection details, 9 Dec rule).
      r = await call('POST', `/api/leads/${id}/call-log`, { direction: 'Outgoing', disposition: disp, remarks: 'Customer said the price is high', callback_at: cbAt,
        ...(disp === 'cost_high' ? { interaction_data: { price_objection: { reason: 'Competitor quoted lower' } } } : {}) }, SE);
      const l = db.prepare('SELECT disposition, status, callback_at FROM leads WHERE id = ?').get(id);
      check(`E ${disp}: needs a call-back time; with one it is saved, the enquiry stays open and the call-back is on My Day`, refused && r.status === 201 && l.disposition === disp && l.status === 'contacted' && l.callback_at === Date.parse(cbAt) && openTasks(id).length === 1,
        `refused=${refused} status=${r.status} ${JSON.stringify(l)}`);
    }
    r = await call('POST', '/api/leads/ENQ-FP-E3/call-log', { direction: 'Outgoing', disposition: 'already_purchased', loss_reason: 'Bought from another supplier' }, SE);
    const l3 = db.prepare('SELECT disposition, status FROM leads WHERE id = ?').get('ENQ-FP-E3');
    const n3 = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-FP-E3' ORDER BY id DESC").get();
    // ------------------------------------------------------------ F. one call-back per customer
    lead('ENQ-FP-F');
    const d1 = dayPlus(2); const d2 = dayPlus(3);
    r = await call('POST', '/api/tasks', { lead_id: 'ENQ-FP-F', type: 'Call', due_date: d1, due_time: '10:00', notes: 'first' }, SE);
    const firstId = r.body && r.body.id;
    r = await call('POST', '/api/tasks', { lead_id: 'ENQ-FP-F', type: 'WhatsApp', due_date: d2, due_time: '15:00', notes: 'second' }, SE);
    let fOpen = openTasks('ENQ-FP-F');
    check('F1 scheduling again with another type and date moves the same follow-up (one open, the new time)', r.status === 201 && fOpen.length === 1 && fOpen[0].id === firstId && fOpen[0].due_date === d2 && fOpen[0].type === 'WhatsApp',
      JSON.stringify(fOpen.map((t) => [t.id, t.type, t.due_date])));
    // Older data with two open follow-ups: the next call-back closes the extra one.
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at) VALUES ('TSK-FP-OLD', 'ENQ-FP-F', 'Call', ?, ?, ?, 'legacy duplicate', 'scheduled', ?, ?)`)
      .run(SE, d1, Date.parse(`${d1}T09:00:00+05:30`), now - 86400e3, now - 86400e3);
    r = await call('POST', '/api/leads/ENQ-FP-F/call-log', { direction: 'Outgoing', disposition: 'callback', callback_at: new Date(now + 5 * 3600e3).toISOString() }, SE);
    fOpen = openTasks('ENQ-FP-F');
    const old = db.prepare("SELECT status, outcome FROM tasks WHERE id = 'TSK-FP-OLD'").get();
    check('F2 a new call-back leaves one open follow-up; the extra one is closed as replaced', r.status === 201 && fOpen.length === 1 && old.status === 'cancelled' && /Replaced/.test(old.outcome || ''),
      JSON.stringify({ open: fOpen.map((t) => t.id), old }));
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at) VALUES ('TSK-FP-PAY', 'ENQ-FP-F', 'Payment Follow-up Call', ?, ?, ?, 'pay [PAY:1]', 'scheduled', ?, ?)`)
      .run(SE, dayPlus(0), now + 3600e3, now, now);
    r = await call('POST', '/api/leads/ENQ-FP-F/call-log', { direction: 'Outgoing', disposition: 'callback', callback_at: new Date(now + 6 * 3600e3).toISOString() }, SE);
    const pay = db.prepare("SELECT status FROM tasks WHERE id = 'TSK-FP-PAY'").get();
    check('F3 a payment call is separate: a sales call-back never replaces it', r.status === 201 && pay.status === 'scheduled' && openTasks('ENQ-FP-F').filter((t) => t.type !== 'Payment Follow-up Call').length === 1, JSON.stringify(pay));

    check('E already_purchased: closes the enquiry as lost with the reason in the call note', r.status === 201 && l3.disposition === 'already_purchased' && l3.status === 'lost' && /Already Bought Elsewhere/.test(n3.notes) && /another supplier/.test(n3.notes), JSON.stringify({ l3, n: n3 && n3.notes }));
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
