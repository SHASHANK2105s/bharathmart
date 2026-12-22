'use strict';
/**
 * Pending payments (1 Dec 2026, owner: "a Pending payments option: the outstanding amount, the last payment and what is
 * needed to complete the payment"). Isolated DB / server: GET /api/collections/pending.
 * Proves: the salesman sees his order with outstanding, % paid and the last payment (verified, then a newer one waiting
 * for Accounts); a schedule makes "next to collect" and overdue; another salesman sees nothing; Accounts sees it;
 * totals add up; the bank / UPI details for the reminder come along.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'pending-payments', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
async function report(orderId, fields, uid) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const iso = (days) => new Date(Date.now() + days * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const acc = users.accounts; const otherSe = users.seKA; const now = Date.now();
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, iso(0), now, now);
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-PP-1','Ravi','PP Foods','9876597701','ravi@pp.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, now);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('PP-M', 'PP Machine', 'Packing Machines', 500000, 0, 15, 18, 1, ?)`).run(now);
  // Since 5 Dec 2026 a bank / UPI payment needs a configured company bank account (BANK_ACCOUNT_NOT_CONFIGURED otherwise).
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Test account', 'Test Bank', '556677889900', 'TEST0004321', 'active', ?, ?)`).run(users.accounts, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-PP-1', items: [{ product_code: 'PP-M', item_name: 'PP Machine', quantity: 1 }] }, se);
  const qid = q.body.id || q.body.quotation.id;
  await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const oid = (await json('POST', `/api/quotations/${qid}/win`, {}, se)).body.order_id;

  let r = await json('GET', '/api/collections/pending', null, se);
  let it = ((r.body && r.body.items) || []).find((x) => x.order_id === oid) || {};
  check('a new order with no payment: outstanding 5,90,000, 0% paid, no payment dates, no last payment', r.status === 200 && it.balance === 590000 && it.pct === 0 && it.state === 'no_plan' && it.last_payment === null, JSON.stringify(it).slice(0, 300));

  // schedule: advance 2,36,000 due 3 days ago (overdue), balance later
  await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [{ label: 'Advance', amount: 236000, due_type: 'date', due_date: iso(-3) }, { label: 'Balance before dispatch', amount: 354000, due_type: 'date', due_date: iso(30) }] }, se);
  r = await json('GET', '/api/collections/pending', null, se);
  it = (r.body.items || []).find((x) => x.order_id === oid) || {};
  check('with the schedule: overdue, next to collect = the advance 2,36,000, 3 days overdue', it.state === 'overdue' && it.next_due && it.next_due.amount === 236000 && it.next_due.days_overdue === 3 && it.overdue_amount === 236000, JSON.stringify(it.next_due));

  const rep = await report(oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-PP-1', payment_date: iso(0) }, se);
  await json('POST', `/api/collections/reports/${rep.body.report_id}/review`, { decision: 'verify', note: 'ok' }, acc);
  const rep2 = await report(oid, { amount: 100000, payment_method: 'UPI', reference_number: 'UTR-PP-2', payment_date: iso(0) }, se);
  r = await json('GET', '/api/collections/pending', null, se);
  it = (r.body.items || []).find((x) => x.order_id === oid) || {};
  check('after the advance (verified) and a newer 1,00,000 (not checked yet): 40% paid, outstanding 3,54,000, 1,00,000 waiting for Accounts',
    it.received === 236000 && it.balance === 354000 && it.pct === 40 && it.awaiting === 100000 && rep2.status === 201, JSON.stringify({ r: it.received, b: it.balance, p: it.pct, a: it.awaiting }));
  check('the last payment is the newest one, marked waiting for Accounts, with mode and UTR', it.last_payment && it.last_payment.amount === 100000 && it.last_payment.status === 'pending' && it.last_payment.ref === 'UTR-PP-2' && it.last_payment.method === 'UPI', JSON.stringify(it.last_payment));
  check('next to collect is now the balance before dispatch (upcoming)', it.next_due && it.next_due.label === 'Balance before dispatch' && ['upcoming', 'due_soon'].includes(it.state), JSON.stringify({ s: it.state, n: it.next_due }));
  check('totals add up and the bank / UPI details come with the list', r.body.totals.outstanding >= 354000 && r.body.totals.awaiting >= 100000 && r.body.pay_to && 'account_no' in r.body.pay_to && 'upi' in r.body.pay_to);

  const other = await json('GET', '/api/collections/pending', null, otherSe);
  check('another salesman does not see this order', other.status === 200 && !(other.body.items || []).some((x) => x.order_id === oid));
  const accList = await json('GET', '/api/collections/pending', null, acc);
  check('Accounts sees it, with the salesman named', accList.status === 200 && (accList.body.items || []).some((x) => x.order_id === oid && x.owner) && accList.body.can_verify === true);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
