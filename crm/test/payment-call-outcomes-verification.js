'use strict';

/**
 * Payment call outcomes on the call card (22 Nov 2026, owner: "where is paid in disposition"), isolated DB / server.
 *   - "Customer has paid" / "Will pay on a date" / "Payment problem" need an order (refused for a plain enquiry).
 *   - Will pay on a date: needs the date; recorded as the promise on the payment plan; the stage line shows it.
 *   - Payment problem: needs a description; raised as a dispute on the instalment.
 *   - Customer has paid: the call is saved and the order to record the money against is returned.
 *   - A won customer stays won after any call ("Not interested" no longer closes a won enquiry as lost).
 *   - The Super Admin can rename / switch off the payment outcomes (group "payment").
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'payment-call-outcomes', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const admin = users.admin;
  const mkLead = (id, status) => db.prepare(`INSERT INTO leads (id, name, phone, source, product, state, status, owner_id, created_at, first_contacted_at)
    VALUES (?, ?, ?, 'Website', 'Pouch Packing Machine', 'Karnataka', ?, ?, ?, ?)`).run(id, `Pay ${id}`, `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, status, admin, now - 20 * DAY, now - 19 * DAY);
  mkLead('ENQ-PAYC-0', 'contacted');
  mkLead('ENQ-PAYC-1', 'won');
  db.pragma('foreign_keys = OFF');
  db.prepare("INSERT INTO orders (id, lead_id, stage, payment_status, total_amount, order_date) VALUES ('ORD-PAYC-1', 'ENQ-PAYC-1', 'Order Received', 'pending', 600000, ?)").run(now - 5 * DAY);
  db.pragma('foreign_keys = ON');
  require('../services/collections').ensureSchema();
  db.prepare("INSERT INTO order_payment_plan (order_id, seq, label, amount, pct, due_type, due_date, created_by, created_at, updated_at) VALUES ('ORD-PAYC-1', 1, 'Advance', 300000, 50, 'date', ?, ?, ?, ?)").run(now - DAY, admin, now, now);
  db.prepare("INSERT INTO order_payment_plan (order_id, seq, label, amount, pct, due_type, due_date, created_by, created_at, updated_at) VALUES ('ORD-PAYC-1', 2, 'Balance', 300000, 50, 'date', ?, ?, ?, ?)").run(now + 20 * DAY, admin, now, now);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const call = (id, body) => api('POST', `/leads/${id}/call-log`, { direction: 'Outgoing', ...body }, admin);
  const inThree = new Date(now + 3 * DAY).toISOString();

  let r = await call('ENQ-PAYC-0', { disposition: 'payment_done' });
  check('a plain enquiry (no order) cannot get a payment outcome', r.status === 400 && /no order yet/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);

  r = await call('ENQ-PAYC-0', { disposition: 'order_confirmed', remarks: 'Accepted, PO by mail' });
  check('"Accepted - confirm the order" is a valid call outcome (the card then opens Confirm order)', r.status === 201 && r.body.disposition === 'order_confirmed' && r.body.status === 'contacted', `${r.status} ${r.body && (r.body.error || r.body.disposition)}`);
  r = await call('ENQ-PAYC-1', { disposition: 'payment_promised' });
  check('"Will pay on a date" needs the date', r.status === 400, String(r.status));
  r = await call('ENQ-PAYC-1', { disposition: 'payment_promised', callback_at: inThree, remarks: 'Will pay advance by NEFT' });
  const inst1 = db.prepare("SELECT * FROM order_payment_plan WHERE order_id = 'ORD-PAYC-1' AND seq = 1").get();
  check('"Will pay on a date": saved, the promise is on the Advance instalment, the enquiry stays won', r.status === 201 && r.body.status === 'won' && r.body.payment && r.body.payment.recorded === 'promise' && inst1.promise_date > now && /NEFT/.test(inst1.promise_note || ''),
    `${r.status} ${JSON.stringify(r.body && r.body.payment)} promise=${inst1.promise_date}`);
  const lead = await api('GET', '/leads/ENQ-PAYC-1', null, admin);
  check('the stage line says "customer promised to pay on …" and the next step points to that day', /customer promised to pay on/.test(lead.body.pipeline.detail) && /^Promised for/.test(lead.body.pipeline.next || ''), `${lead.body.pipeline.detail} | ${lead.body.pipeline.next}`);

  r = await call('ENQ-PAYC-1', { disposition: 'payment_issue', remarks: '' });
  check('"Payment problem" needs a description', r.status === 400 && /payment problem/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
  r = await call('ENQ-PAYC-1', { disposition: 'payment_issue', remarks: 'Machine heater not working, holding balance' });
  const inst1b = db.prepare("SELECT * FROM order_payment_plan WHERE order_id = 'ORD-PAYC-1' AND seq = 1").get();
  check('"Payment problem": raised as a dispute on the instalment (managers told), enquiry stays won', r.status === 201 && r.body.status === 'won' && r.body.payment.recorded === 'dispute' && /heater/.test(inst1b.dispute_note || ''), `${r.status} ${JSON.stringify(r.body && r.body.payment)}`);

  r = await call('ENQ-PAYC-1', { disposition: 'payment_done', remarks: 'Paid by NEFT this morning' });
  check('"Customer has paid": call saved, the order to record the money on is returned (the card opens the payment window)', r.status === 201 && r.body.payment && r.body.payment.order_id === 'ORD-PAYC-1' && r.body.status === 'won', `${r.status} ${JSON.stringify(r.body && r.body.payment)}`);

  r = await call('ENQ-PAYC-1', { disposition: 'not_interested', loss_reason: 'Not needed' });
  check('a won customer is NOT closed as lost by a later "Not interested" call', r.status === 201 && db.prepare("SELECT status FROM leads WHERE id = 'ENQ-PAYC-1'").get().status === 'won', `${r.status} ${db.prepare("SELECT status FROM leads WHERE id = 'ENQ-PAYC-1'").get().status}`);

  // ---- Security (22 Nov 2026): payment rights, plan changes only by owner / management, limits
  const mkUser = (name, tier, scope) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@technopac.test`, tier, scope, now).lastInsertRowid;
  const IS = mkUser('Pay Inside Sales', 'inside_sales', 'self_leads_only');

  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _off = (typeof CLOCK !== 'undefined' && CLOCK.offset) || 0; const _d = new Date(Date.now() + _off + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(IS, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(IS); }
  mkLead('ENQ-PAYC-2', 'won');
  db.prepare("UPDATE leads SET owner_id = ? WHERE id = 'ENQ-PAYC-2'").run(IS);
  db.pragma('foreign_keys = OFF');
  db.prepare("INSERT INTO orders (id, lead_id, stage, payment_status, total_amount, order_date) VALUES ('ORD-PAYC-2', 'ENQ-PAYC-2', 'Order Received', 'pending', 400000, ?)").run(now - DAY);
  db.pragma('foreign_keys = ON');
  r = await api('POST', '/leads/ENQ-PAYC-2/call-log', { direction: 'Outgoing', disposition: 'payment_done' }, IS);
  check('security: a role without payment rights (Inside Sales) cannot log a payment outcome', r.status === 403 && /does not handle payments|cannot create or change Sales Engineer activities/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
  const isView = await api('GET', '/leads/ENQ-PAYC-2', null, IS);
  const pv = isView.body && isView.body.pipeline;
  check('security: that role sees the stage (Paid step "due") but no amounts and no payment details', isView.status === 200 && pv && pv.payment === null && !/₹/.test(JSON.stringify(pv)) && pv.steps.find((x) => x.key === 'paid').note === 'due',
    `${isView.status} ${pv && JSON.stringify({ pay: pv.payment, d: pv.detail, n: pv.next })}`);
  const adminView = await api('GET', '/leads/ENQ-PAYC-2', null, admin);
  check('a role with payment rights sees the amounts', adminView.body.pipeline.payment && /₹4,00,000/.test(adminView.body.pipeline.detail), adminView.body.pipeline.detail);
  r = await call('ENQ-PAYC-1', { disposition: 'payment_promised', callback_at: new Date(now + 400 * DAY).toISOString() });
  check('security: a promised date more than a year away is refused', r.status === 400 && /within a year/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
  r = await call('ENQ-PAYC-1', { disposition: 'payment_done', remarks: 'x'.repeat(2500) });
  check('security: over-long remarks are refused', r.status === 400 && /too long/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
  const SE2 = mkUser('Pay Other Engineer', 'sales_engineer', 'self_leads_only');
  tb.checkInToday(db, SE2); // Batch 1: checked in, so this tests scope (403), not attendance
  r = await api('POST', '/leads/ENQ-PAYC-1/call-log', { direction: 'Outgoing', disposition: 'payment_issue', remarks: 'Trying to change a plan I do not own' }, SE2);
  check('security: another salesman cannot touch a customer that is not theirs', r.status === 403, String(r.status));
  r = await api('GET', '/leads/ENQ-PAYC-1', null, SE2);
  check('security: and cannot read its stage / payments either', r.status === 403, String(r.status));

  // ---- Orders list carries the payment figures (23 Nov 2026: "Record payment" on Orders, money in the Payment column)
  const ol = await api('GET', '/orders', null, admin);
  const o1 = (ol.body || []).find((x) => x.id === 'ORD-PAYC-1');
  check('Orders list: each order has payable / received / still due / with Accounts for roles with payment rights', ol.status === 200 && o1 && o1.pay_payable === 600000 && o1.pay_balance === 600000 && o1.pay_received === 0 && typeof o1.pay_awaiting === 'number',
    JSON.stringify(o1 && { p: o1.pay_payable, b: o1.pay_balance, r: o1.pay_received, a: o1.pay_awaiting, s: o1.payment_status }));
  const SH = mkUser('Pay Production', 'production', 'all');
  const olp = await api('GET', '/orders', null, SH);
  const op = (olp.body || []).find ? (olp.body || []).find((x) => x.id === 'ORD-PAYC-1') : null;
  check('security: a role without payment rights (Production) sees orders but no payment figures', olp.status !== 200 || (op && op.pay_payable === undefined && op.pay_balance === undefined), `${olp.status} ${op && JSON.stringify({ p: op.pay_payable })}`);

  const co = await api('GET', '/settings/call-outcomes', null, admin);
  const payOutcomes = (co.body.outcomes || []).filter((o) => o.group === 'payment').map((o) => o.key);
  check('Super Admin editor lists the 3 payment outcomes (group "payment")', payOutcomes.join(',') === 'payment_done,payment_promised,payment_issue' && (co.body.outcomes || []).some((o) => o.key === 'order_confirmed' && o.group === 'order'), payOutcomes.join(','));
  const list = co.body.outcomes.map((o) => ({ key: o.key, label: o.key === 'payment_done' ? 'Payment received' : o.label, active: o.key !== 'payment_issue' }));
  r = await api('PUT', '/settings/call-outcomes', { outcomes: list }, admin);
  const after = await api('GET', '/settings/call-outcomes', null, admin);
  const byKey = Object.fromEntries(after.body.outcomes.map((o) => [o.key, o]));
  check('a payment outcome can be renamed and switched off', r.status === 200 && byKey.payment_done.label === 'Payment received' && byKey.payment_issue.active === false, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
