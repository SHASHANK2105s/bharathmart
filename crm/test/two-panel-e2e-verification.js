'use strict';

/**
 * Two-panel operating model, end to end (owner, 2 Nov 2026): only the Super Admin and the calling Sales Engineer use
 * the CRM. The whole sale runs on an isolated database with just those two people:
 *   Super Admin: enquiry in, assignment | Sales Engineer: call, follow-up, quotation with an asked price, share |
 *   Super Admin: price decision | Sales Engineer: win -> order | Super Admin: order confirmation, technical sign-offs |
 *   Sales Engineer: payment reported with proof details | Super Admin: payment verified (maker-checker), production,
 *   dispatch | Super Admin dashboard shows the order, the money collected and nothing left waiting.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'two-panel-e2e', isolate: true });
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
const SA = users.admin; const SE = users.rajesh;
const err = (r) => `${r.status} ${r.body && (r.body.error || r.body.message || '')}`.trim();

(async () => {
  try {
    await db.stageMigrationsPromise;
    // Only these two people may own work in this run: every other active user is switched off.
    // The Accounts reviewer stays: a reported payment needs an active Accounts reviewer (collections rule, 18 Dec 2026); they own no sales work.
    db.prepare("UPDATE users SET is_active = 0 WHERE id NOT IN (?, ?) AND tier IS NOT 'accounts'").run(SA, SE);
    tb.checkInToday(db, [SE]); // 18 Dec 2026: calls need a check-in since 11 Dec (test setup only)
    server = await tb.startTestServer();
    const now = Date.now();

    // ---------------------------------------------------------------- enquiry in, assigned
    let r = await call('POST', '/api/leads', { name: 'Rakesh Gowda', company: 'Two Panel Spices Pvt Ltd', phone: '9876012345', email: 'buy@twopanel.test', source: 'IndiaMART', product: 'Auto Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: '250 g spice pouches' }, SA);
    const leadId = r.body && r.body.id;
    check('1 Super Admin records a new enquiry (201)', r.status === 201 && /^ENQ-/.test(leadId || ''), err(r));
    // 18 Dec 2026: a manual assignment needs a written reason (owner rule) - test setup only.
    r = await call('POST', `/api/leads/${leadId}/assign`, { owner_id: SE, reason: 'Customer asked for this engineer' }, SA);
    let lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    check('2 Super Admin assigns it to the Sales Engineer', r.status === 200 && Number(lead.owner_id) === Number(SE), `${err(r)} owner=${lead.owner_id}`);
    r = await call('GET', '/api/admin/today', null, SA);
    check('3 the Control Tower counts it as assigned but not called yet', r.status === 200 && r.body.enquiries.awaiting_first_call >= 1, JSON.stringify(r.body && r.body.enquiries));

    // ---------------------------------------------------------------- Sales Engineer works it
    r = await call('POST', `/api/leads/${leadId}/call-log`, { direction: 'Outgoing', disposition: 'quote_required', remarks: 'Needs: 2 lines, 40 pouches/min | When: Within a month', next_action: 'Send quotation' }, SE);
    lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    check('4 Sales Engineer logs the call: contacted, first contact recorded', r.status === 201 && lead.status === 'contacted' && lead.first_contacted_at > 0, err(r));
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
      VALUES ('TP-E2E-FFS', 'Auto Pouch Packing Machine', 'Packaging Machinery', 1000000, 0, 15, 18, 1, ?)`).run(now);
    r = await call('POST', '/api/quotations', { lead_id: leadId, item: 'Auto Pouch Packing Machine', amount: '1000000', valid_till: new Date(now + 30 * 86400000).toISOString().slice(0, 10) }, SE);
    const quoteId = r.body && r.body.id;
    check('5 Sales Engineer creates the quotation (201)', r.status === 201 && !!quoteId, err(r));
    r = await call('POST', `/api/quotations/${quoteId}/submit-approval`, {}, SE);
    check('6 Sales Engineer sends it for the Super Admin\'s approval', r.status === 200 && r.body.approval_status === 'pending', err(r));
    r = await call('GET', '/api/admin/today', null, SA);
    check('7 it is in the Super Admin\'s "Waiting for your decision" list', r.status === 200 && r.body.approvals.items.some((i) => i.kind === 'discount' && i.ref === quoteId), JSON.stringify(r.body && r.body.approvals.by_kind));
    r = await call('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'rejected' }, SE);
    check('8 the Sales Engineer cannot approve it (403)', r.status === 403, err(r));
    r = await call('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved', comments: 'Approved for first order' }, SA);
    check('9 Super Admin approves', r.status === 200 && r.body.approval_status === 'approved', err(r));
    r = await call('POST', `/api/quotations/${quoteId}/send`, { channel: 'WhatsApp', delivery: 'manual', note: 'shared from phone' }, SE);
    const fu = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled')").all(leadId);
    check('10 Sales Engineer shares it; one call-back goes on their My Day', r.status === 201 && fu.length === 1 && Number(fu[0].owner_id) === Number(SE), `${err(r)} tasks=${fu.length}`);

    // ---------------------------------------------------------------- order
    r = await call('POST', `/api/quotations/${quoteId}/customer-response`, { outcome: 'Accepted', notes: 'PO coming' }, SE);
    check('11 customer acceptance recorded', r.status === 200, err(r));
    r = await call('POST', `/api/quotations/${quoteId}/win`, { customer_po_number: 'PO-TP-1', payment_terms: '50% advance, 50% before dispatch' }, SE);
    const orderId = r.body && r.body.order_id;
    check('12 Sales Engineer marks it won: the order is created', r.status === 200 && /^ORD-/.test(orderId || ''), err(r));
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    // 18 Dec 2026: an order is confirmed only with a complete customer PO (date, document, value), and Accounts matches
    // payments against an active company bank account - fictional fixtures, test setup only.
    if (!db.prepare('PRAGMA table_info(orders)').all().some((c) => c.name === 'customer_po_amount')) db.exec('ALTER TABLE orders ADD COLUMN customer_po_amount REAL'); // as routes/quotations.js adds it
    db.prepare("UPDATE orders SET customer_po_date = ?, customer_po_file = 'two-panel-po.pdf', customer_po_amount = CAST(REPLACE(COALESCE(NULLIF(amount, ''), '0'), ',', '') AS REAL) WHERE id = ?").run(Date.now(), orderId);
    require('../services/finance-panel').ensure();
    db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Two-panel test', 'Test Bank', '998877665544', 'TEST0001234', 'active', ?, ?)").run(SA, Date.now());
    r = await call('POST', `/api/orders/${orderId}/confirm`, {}, SA);
    check('13 Super Admin confirms the order', r.status === 200 && db.prepare('SELECT confirmation_status FROM orders WHERE id = ?').get(orderId).confirmation_status === 'confirmed', err(r));
    const stages = ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze'];
    let okStages = 0; let lastErr = '';
    for (const st of stages) { r = await call('PATCH', `/api/orders/${orderId}/approvals/${st}`, { status: 'approved', notes: `${st} signed off` }, SA); if (r.status === 200) okStages += 1; else lastErr = `${st}: ${err(r)}`; }
    check('14 Super Admin signs off all 7 technical stages (6A)', okStages === 7, lastErr);

    // ---------------------------------------------------------------- money: maker-checker
    const payable = require('../services/order-balance').orderPayable(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
    const advance = Math.round(payable / 2);
    r = await call('POST', `/api/collections/orders/${orderId}/payments`, { amount: advance, payment_date: new Date().toISOString().slice(0, 10), payment_method: 'NEFT', reference_number: 'UTR-E2E-1', notes: 'advance' }, SE);
    const reportId = r.body && (r.body.report_id || r.body.id);
    check('15 Sales Engineer reports the advance with its UTR; it waits for a check', [200, 201].includes(r.status), err(r));
    r = await call('GET', '/api/admin/today', null, SA);
    check('16 the payment is in the Super Admin\'s decision list', r.status === 200 && r.body.approvals.items.some((i) => i.kind === 'payment_check' && i.ref === orderId), JSON.stringify(r.body && r.body.approvals.by_kind));
    const rep = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(orderId);
    r = await call('POST', `/api/collections/reports/${rep.id}/review`, { decision: 'verify', note: 'Seen in bank statement' }, SE);
    check('17 the Sales Engineer cannot verify their own report', r.status === 403, err(r));
    r = await call('POST', `/api/collections/reports/${rep.id}/review`, { decision: 'verify', note: 'Seen in bank statement' }, SA);
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM order_payments WHERE order_id = ?').get(orderId).s;
    check('18 Super Admin verifies it; the money is in the ledger', r.status === 200 && Math.round(paid) === advance, `${err(r)} paid=${paid} expected=${advance} report=${reportId}`);

    // ---------------------------------------------------------------- production and dispatch
    tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
    r = await call('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, SA);
    check('19 Super Admin releases the order to production (advance verified)', r.status === 200, err(r));
    r = await call('PATCH', `/api/orders/${orderId}/dispatch`, { dispatch_carrier: 'VRL Logistics', dispatch_reference: 'VRL-E2E-1', dispatch_date: new Date().toISOString().slice(0, 10), dispatch_notes: 'Crated' }, SA);
    check('20 Super Admin records the dispatch', r.status === 200, err(r));

    // ---------------------------------------------------------------- dashboard
    r = await call('GET', '/api/admin/today', null, SA);
    const d = r.body || {};
    check('21 the Control Tower shows the confirmed order and the money collected; nothing from this sale is left waiting',
      r.status === 200 && d.orders.confirmed_in_period >= 1 && d.orders.collected_in_period >= advance && !d.approvals.items.some((i) => i.ref === quoteId || i.ref === orderId),
      JSON.stringify({ o: d.orders, waiting: d.approvals && d.approvals.items.map((i) => i.ref) }));
    r = await call('GET', `/api/admin/customers/${leadId}`, null, SA);
    check('22 the customer\'s history has the enquiry, the quotation, the order and the payment', r.status === 200 && r.body.enquiries.length === 1 && r.body.quotations.length >= 1 && r.body.orders.length === 1 && r.body.payments.length === 1, err(r));

    // ---------------------------------------------------------------- nobody else to tell: the Super Admin is told
    const remaining = Math.round(payable - advance);
    r = await call('PUT', `/api/collections/orders/${orderId}/plan`, { reason: 'advance received', instalments: [
      { label: 'Advance', amount: advance, due_type: 'date', due_date: new Date(now - 86400000).toISOString().slice(0, 10) },
      { label: 'Before dispatch', amount: remaining, due_type: 'date', due_date: new Date(now + 10 * 86400000).toISOString().slice(0, 10) },
    ] }, SE);
    const balanceInst = r.body && r.body.plan && r.body.plan.find((i) => i.label === 'Before dispatch');
    check('23 Sales Engineer sets the payment plan (advance paid, balance before dispatch)', r.status === 200 && balanceInst && balanceInst.remaining === remaining, err(r));
    r = await call('POST', `/api/collections/instalments/${balanceInst.id}/dispute`, { note: 'Customer says the freight was included' }, SE);
    const told = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_dispute' AND user_id = ?").get(SA).n;
    check('24 with no Branch Head, the customer\'s payment dispute is notified to the Super Admin', r.status === 200 && told === 1, `${err(r)} notifications=${told}`);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
