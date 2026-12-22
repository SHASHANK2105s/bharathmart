'use strict';

// Sales Engineer end-to-end flow (12 Dec 2026, owner workflow image + brief "User-Friendly Workflow and UI Improvements"):
// My Day work board stages and counters, PO awaited, payment hand-over rule (Advance -> Accounts), minimum advance,
// Accounts verification still required, remaining payment owner, management help / ownership transfer, new call
// outcomes mapping to existing dispositions. Isolated database, fictional customers, nothing sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-flow-completion', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = []; let server;
function check(name, ok, detail = '') { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET); };
async function call(method, path, id, body) {
  const r = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: data };
}
async function report(orderId, fields, userId) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  const r = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(userId)}` }, body: form });
  let data = null; try { data = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const acc = users.accounts; const sh = users.shKA; const admin = users.admin;
  const now = Date.now();
  tb.checkInToday(db, [se]);
  db.prepare("UPDATE users SET state='Karnataka' WHERE id IN (?,?)").run(se, sh);
  const ins = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,source,product,status,owner_id,created_at,priority,disposition) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  ins.run('ENQ-FL-NEW', 'Flow New Customer', 'New Foods', '9000022201', 'Karnataka', 'Mysuru', 'Website', 'Pouch Packing Machine', 'assigned', se, now, 'high', null);
  ins.run('ENQ-FL-REQ', 'Flow Req Customer', 'Req Traders', '9000022202', 'Karnataka', 'Bengaluru', 'Website', 'VFFS', 'contacted', se, now, null, 'interested');
  ins.run('ENQ-FL-PO', 'Flow PO Customer', 'PO Enterprises', '9000022203', 'Karnataka', 'Hubballi', 'Website', 'Multi-head Weigher', 'quoted', se, now, null, null);
  ins.run('ENQ-FL-PAY', 'Flow Pay Customer', 'Pay Foods', '9000022204', 'Karnataka', 'Bengaluru', 'Website', 'Complete Packing Solution', 'quoted', se, now, null, null);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('FL-M','Flow Machine','Packaging Machinery',500000,0,15,18,1,?)`).run(now);
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Flow test', 'Test Bank', '112233445566', 'TEST0009999', 'active', ?, ?)`).run(acc, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // Quotation accepted, no order -> PO awaited.
  let q = await call('POST', '/quotations', se, { lead_id: 'ENQ-FL-PO', item: 'Flow Machine', amount: 500000 });
  await call('POST', `/quotations/${q.body.id}/send`, se, { channel: 'Email' });
  await call('POST', `/quotations/${q.body.id}/customer-response`, se, { outcome: 'Accepted', channel: 'Email' });
  // Order for the payment customer.
  const q2 = await call('POST', '/quotations', se, { lead_id: 'ENQ-FL-PAY', item: 'Flow Machine', amount: 500000 });
  await call('POST', `/quotations/${q2.body.id}/send`, se, { channel: 'Email' });
  await call('POST', `/quotations/${q2.body.id}/customer-response`, se, { outcome: 'Accepted', channel: 'Email' });
  const won = await call('POST', `/quotations/${q2.body.id}/win`, se, {});
  const oid = won.body && won.body.order_id;
  check('Fixture: order created from the accepted quotation', !!oid, JSON.stringify(won.body).slice(0, 200));

  // ---- Super Admin rule: min advance + responsibility ends at advance, remaining -> Accounts --------------------------
  let r = await call('PUT', '/sales-handover/settings', se, { completion: 'advance', remaining_owner: 'accounts' });
  check('Only the Super Admin sets the payment hand-over rule', r.status === 403, String(r.status));
  r = await call('PUT', '/sales-handover/settings', admin, { completion: 'full', remaining_owner: 'accounts' });
  check('"Full payment" with a hand-over owner is refused (nothing would remain)', r.status === 400, JSON.stringify(r.body));
  r = await call('PUT', '/sales-handover/settings', admin, { completion: 'advance', remaining_owner: 'accounts', min_advance_pct: 30 });
  check('Super Admin sets: responsibility ends at the advance, Accounts follows up the rest, minimum advance 30% (audited)', r.status === 200 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='sales_handover_rule_changed'").get(), JSON.stringify(r.body));
  r = await call('PUT', `/collections/orders/${oid}/plan`, se, { instalments: [{ label: 'Advance', pct: 20, due_type: 'date', due_date: addDays(2) }, { label: 'Before dispatch', pct: 70, due_type: 'milestone', milestone: 'dispatch' }, { label: 'After installation', pct: 10, due_type: 'milestone', milestone: 'installation' }] });
  check('A plan with a 20% advance is refused under the 30% minimum', r.status === 400 && r.body.code === 'MIN_ADVANCE', JSON.stringify(r.body).slice(0, 200));
  r = await call('PUT', `/collections/orders/${oid}/plan`, se, { instalments: [{ label: 'Advance', pct: 30, due_type: 'date', due_date: today() }, { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }, { label: 'After installation', pct: 10, due_type: 'milestone', milestone: 'installation' }] });
  check('30 / 60 / 10 plan accepted (example only, chosen per order)', r.status === 200 && r.body.plan.length === 3, `${r.status} ${JSON.stringify(r.body).slice(0, 150)}`);

  // ---- My Day board ---------------------------------------------------------------------------------------------------
  r = await call('GET', '/se-workboard', se);
  const row = (id) => (r.body.rows || []).find((x) => x.lead_id === id) || {};
  check('Board: new enquiry -> "New Enquiry", make the first call', row('ENQ-FL-NEW').stage === 'new' && row('ENQ-FL-NEW').do === 'call', JSON.stringify(row('ENQ-FL-NEW')));
  check('Board: interested without requirement -> "Requirement"', row('ENQ-FL-REQ').stage === 'requirement', row('ENQ-FL-REQ').stage);
  check('Board: accepted quotation without an order -> "PO Awaited"', row('ENQ-FL-PO').stage === 'po', row('ENQ-FL-PO').stage);
  check('Board: order with money due -> "Payment Pending" with the amount in the next action', row('ENQ-FL-PAY').stage === 'payment' && /₹/.test(row('ENQ-FL-PAY').action), row('ENQ-FL-PAY').action);
  const c = r.body.counters || {};
  check('Board counters: new 1, HOT 1, requirements 1, PO awaited 1, payment follow-ups 1', c.new_enquiries === 1 && c.hot === 1 && c.requirements === 1 && c.po === 1 && c.payments === 1, JSON.stringify(c));
  r = await call('GET', '/se-workboard', users.priya);
  check('Another engineer sees none of these customers', (r.body.rows || []).every((x) => !String(x.lead_id).startsWith('ENQ-FL-')), String((r.body.rows || []).length));

  // ---- Payment reported, Accounts verifies, hand-over --------------------------------------------------------------
  r = await report(oid, { amount: 177000, payment_method: 'NEFT', reference_number: 'UTR-FLOW-ADV', payment_date: today(), notes: 'Advance' }, se);
  check('Sales Engineer reports the advance: waiting for Accounts (not counted yet)', r.status === 201 && r.body.received === 0, `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  r = await call('GET', `/collections/orders/${oid}`, se);
  check('Before Accounts verifies, the Sales Engineer still owns the follow-up', r.body.handover && r.body.handover.completed === false, JSON.stringify(r.body.handover));
  const rep = db.prepare("SELECT id FROM payment_reports WHERE order_id=? AND reference_number='UTR-FLOW-ADV'").get(oid);
  r = await call('POST', `/collections/reports/${rep.id}/review`, se, { decision: 'verify' });
  check('The Sales Engineer cannot verify the payment', r.status === 403, String(r.status));
  r = await call('POST', `/collections/reports/${rep.id}/review`, acc, { decision: 'verify', note: 'Matched' });
  check('Accounts verifies the advance', r.status === 200, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  r = await call('GET', `/collections/orders/${oid}`, se);
  check('After the verified advance the Sales Engineer\'s responsibility is complete; the rest is handed to Accounts', r.body.handover && r.body.handover.completed && r.body.handover.handed_over && /Accounts/.test(r.body.handover.follow_up_owner_label), JSON.stringify(r.body.handover));
  r = await call('GET', '/sales-handover/remaining', acc);
  check('Accounts sees the remaining payment follow-up (an authorised owner)', (r.body.items || []).some((i) => i.order_id === oid), JSON.stringify(r.body).slice(0, 200));
  r = await call('GET', '/collections/mine', se);
  check('The order leaves the Sales Engineer\'s collections list', r.status === 200 && !(r.body.items || []).some((i) => i.order_id === oid), JSON.stringify(r.body).slice(0, 160));
  r = await call('GET', '/se-workboard', se);
  check('...and the My Day board', !(r.body.rows || []).some((x) => x.lead_id === 'ENQ-FL-PAY'), JSON.stringify((r.body.rows || []).map((x) => x.lead_id)));
  const planBefore = db.prepare('SELECT label, amount FROM order_payment_plan WHERE order_id=? ORDER BY seq').all(oid);
  r = await call('PUT', '/settings/payment-terms-templates', admin, { templates: [{ name: 'Standard 3 instalments', instalments: [{ label: 'Advance', pct: 40, milestone: 'order_confirmed' }, { label: 'Before dispatch', pct: 50, milestone: 'dispatch' }, { label: 'After installation', pct: 10, milestone: 'installation' }] }] });
  const planAfter = db.prepare('SELECT label, amount FROM order_payment_plan WHERE order_id=? ORDER BY seq').all(oid);
  check('Changing a Super Admin template does not change a confirmed order\'s plan', r.status === 200 && JSON.stringify(planBefore) === JSON.stringify(planAfter), `${r.status}`);
  r = await call('PUT', '/sales-handover/settings', admin, { completion: 'full', remaining_owner: 'sales_engineer', min_advance_pct: 0 });
  r = await call('GET', `/collections/orders/${oid}`, se);
  check('Default rule (full payment) gives the follow-up back to the Sales Engineer', r.body.handover && !r.body.handover.handed_over && r.body.handover.completed === false, JSON.stringify(r.body.handover));

  // ---- Management help / ownership transfer --------------------------------------------------------------------------
  r = await call('POST', '/escalation-requests', se, { kind: 'help', subject_id: 'ENQ-FL-NEW', title: 'Help needed on ENQ-FL-NEW', details: 'Customer wants the State Head to join the price talk' });
  check('Sales Engineer asks the State Head for help on an own enquiry', r.status === 201 && r.body.target === 'state_head', JSON.stringify(r.body));
  r = await call('POST', '/escalation-requests', se, { kind: 'help', subject_id: 'ENQ-FL-NEW', title: 'Help again', details: 'Second request on the same enquiry' });
  check('A second open help request on the same enquiry is refused', r.status === 409, String(r.status));
  ins.run('ENQ-FL-OTHER', 'Other Owner Customer', 'Other', '9000022209', 'Tamil Nadu', 'Chennai', 'Website', 'VFFS', 'assigned', users.priya, now, null, null);
  r = await call('POST', '/escalation-requests', se, { kind: 'transfer', subject_id: 'ENQ-FL-OTHER', title: 'Transfer', details: 'Not my enquiry at all here' });
  check('Cannot ask about another engineer\'s enquiry', r.status === 403, String(r.status));
  r = await call('POST', '/escalation-requests', se, { kind: 'transfer', subject_id: 'ENQ-FL-NEW', title: 'Transfer request for ENQ-FL-NEW', details: 'Large group order, management should handle it' });
  const tid = r.body && r.body.id;
  check('Sales Engineer requests an ownership transfer; the enquiry stays theirs meanwhile', r.status === 201 && db.prepare('SELECT owner_id FROM leads WHERE id=?').get('ENQ-FL-NEW').owner_id === se, JSON.stringify(r.body));
  r = await call('POST', `/escalation-requests/${tid}/respond`, sh, { status: 'returned', note: 'Keep handling it, I will join the call' });
  check('State Head declines: the Sales Engineer keeps the customer', r.status === 200 && db.prepare('SELECT owner_id FROM leads WHERE id=?').get('ENQ-FL-NEW').owner_id === se, JSON.stringify(r.body));
  r = await call('POST', '/escalation-requests', se, { kind: 'transfer', subject_id: 'ENQ-FL-NEW', title: 'Transfer request for ENQ-FL-NEW', details: 'Customer insists on a senior contact' });
  const tid2 = r.body.id;
  r = await call('POST', `/escalation-requests/${tid2}/respond`, sh, { status: 'resolved', note: 'Accepted, I will handle it' });
  const moved = db.prepare('SELECT owner_id, previous_owner_id, reassignment_type FROM leads WHERE id=?').get('ENQ-FL-NEW');
  check('State Head accepts: the enquiry moves to the State Head, previous owner kept, audited', r.status === 200 && moved.owner_id === sh && moved.previous_owner_id === se && moved.reassignment_type === 'management_transfer' && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='lead_transferred_to_management'").get(), JSON.stringify(moved));

  // ---- Call outcomes: new UI labels map to existing dispositions -----------------------------------------------------
  r = await call('POST', '/leads/ENQ-FL-REQ/call-log', se, { direction: 'Outgoing', disposition: 'not_reachable', remarks: 'Not reachable', callback_at: new Date(Date.now() + 86400000).toISOString() });
  check('"Not reachable" is accepted by the existing call engine', [200, 201].includes(r.status), `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  r = await call('POST', '/leads/ENQ-FL-PO/call-log', se, { direction: 'Outgoing', disposition: 'followup_required', remarks: 'Quotation accepted · PO awaited (follow up for the PO)', callback_at: new Date(Date.now() + 2 * 86400000).toISOString() });
  const poQuote = db.prepare("SELECT status FROM quotations WHERE lead_id='ENQ-FL-PO'").get();
  check('"PO awaited" saves a follow-up without creating an order or changing the quotation', [200, 201].includes(r.status) && !db.prepare("SELECT 1 FROM orders WHERE lead_id='ENQ-FL-PO'").get() && poQuote.status === 'accepted', `${r.status} ${poQuote.status}`);
  const tasks = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id='ENQ-FL-PO' AND status IN ('open','scheduled','overdue')").get().n;
  r = await call('POST', '/leads/ENQ-FL-PO/call-log', se, { direction: 'Outgoing', disposition: 'followup_required', remarks: 'PO awaited again', callback_at: new Date(Date.now() + 3 * 86400000).toISOString() });
  const tasks2 = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id='ENQ-FL-PO' AND status IN ('open','scheduled','overdue')").get().n;
  check('A second PO follow-up does not pile up duplicate open tasks', tasks2 <= Math.max(1, tasks), `${tasks} -> ${tasks2}`);
}

run().catch((e) => { console.error(e); check('Suite ran without crashing', false, e.message); }).finally(async () => {
  try { if (server) await server.close(); } catch (_) { /* ignore */ }
  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  failed.forEach((f) => console.log(`  FAIL: ${f.name}`));
  process.exit(failed.length ? 1 : 0);
});
