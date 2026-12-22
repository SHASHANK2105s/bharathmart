'use strict';

/**
 * D-A (P16, decided by project management; reversible): POST /api/accounts/orders/:id/payments by
 * anyone other than the Accounts role creates a PENDING entry in the existing two-person check.
 * A different person verifies it; only then do the ledger, balance, paid status and the lead-owner
 * notification change. Accounts-role behaviour is unchanged.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-route-two-person', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const ledger = (oid) => db.prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY id').all(oid);
const ownerNotes = (oid, uid) => db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'payment_recorded' AND user_id = ? AND lead_id = (SELECT lead_id FROM orders WHERE id = ?)").get(uid, oid).n;

async function winOrder(leadId, uid) {
  const q = await json('POST', '/api/quotations', { lead_id: leadId, item: 'TP Machine', amount: 500000 }, uid);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, uid);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, uid);
  return (await json('POST', `/api/quotations/${q.body.id}/win`, {}, uid)).body.order_id;
}

async function run() {
  const SE = users.rajesh; const SA = users.admin; const ACC = users.accounts; const SH = users.shKA;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  for (const id of ['ENQ-TP-1', 'ENQ-TP-2']) db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(id, 'TP Buyer', 'TP Foods', '98765995' + id.slice(-2), 'tp@foods.test', SE, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('TP-MACHINE', 'TP Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const oid = await winOrder('ENQ-TP-1', SE);
  const oid2 = await winOrder('ENQ-TP-2', SE);
  const statusBefore = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(oid).payment_status;
  const body = { amount: 50000, type: 'advance', payment_method: 'NEFT', reference_number: 'UTR-TP-1', payment_date: today(), idempotency_key: 'idem-tp-1' };

  // Super Admin records -> pending, nothing else moves.
  const sa = await json('POST', `/api/accounts/orders/${oid}/payments`, body, SA);
  const rep = sa.body && db.prepare('SELECT * FROM payment_reports WHERE id = ?').get(sa.body.report_id);
  check('Super Admin: 202 with pending_verification; a pending two-person report exists (type kept, source accounts_route)',
    sa.status === 202 && sa.body.pending_verification === true && rep && rep.status === 'pending' && rep.payment_type === 'advance' && rep.source === 'accounts_route' && rep.reported_by === SA,
    `${sa.status} ${JSON.stringify(rep && { s: rep.status, t: rep.payment_type, src: rep.source })}`);
  check('before verification: no ledger row, balance and paid status unchanged, lead owner not notified',
    ledger(oid).length === 0 && sa.body.balance === 590000 && db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(oid).payment_status === statusBefore && ownerNotes(oid, SE) === 0,
    `ledger=${ledger(oid).length} balance=${sa.body.balance} status=${statusBefore} notes=${ownerNotes(oid, SE)}`);

  // Idempotent: same key / same reference.
  const again = await json('POST', `/api/accounts/orders/${oid}/payments`, body, SA);
  const againRef = await json('POST', `/api/accounts/orders/${oid}/payments`, { ...body, idempotency_key: undefined }, SA);
  check('idempotent: the same idempotency key or the same reference + amount returns "already recorded" and creates nothing new',
    again.status === 200 && again.body.already_recorded === true && again.body.report_id === rep.id && againRef.status === 200 && againRef.body.report_id === rep.id
      && db.prepare('SELECT COUNT(*) n FROM payment_reports WHERE order_id = ?').get(oid).n === 1, `${again.status} ${againRef.status}`);

  // Refusals stay at record time (the pending 50,000 counts against the cap).
  const over = await json('POST', `/api/accounts/orders/${oid}/payments`, { ...body, amount: 540001, reference_number: 'UTR-TP-OVER', idempotency_key: 'idem-over' }, SA);
  const bad = await json('POST', `/api/accounts/orders/${oid}/payments`, { ...body, amount: -5, reference_number: 'UTR-TP-BAD', idempotency_key: 'idem-bad' }, SA);
  const badType = await json('POST', `/api/accounts/orders/${oid}/payments`, { ...body, type: 'deposit', reference_number: 'UTR-TP-T', idempotency_key: 'idem-t' }, SA);
  check('overpayment (counting the pending 50,000), a negative amount and an unknown type are refused (400) at record time',
    over.status === 400 && /exceed the order value/.test(over.body.error) && bad.status === 400 && badType.status === 400, `${over.status} ${bad.status} ${badType.status}`);

  // Two-person check: not the same person; Accounts verifies.
  const selfVerify = await json('POST', `/api/collections/reports/${rep.id}/review`, { decision: 'verify' }, SA);
  check('the Super Admin cannot verify their own entry (403)', selfVerify.status === 403, `${selfVerify.status} ${selfVerify.body && selfVerify.body.error}`);
  const ver = await json('POST', `/api/collections/reports/${rep.id}/review`, { decision: 'verify', note: 'Matched bank' }, ACC);
  const led = ledger(oid);
  const orderAfter = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(oid).payment_status;
  check('after Accounts verifies: one ledger row (type advance, same reference), balance 5,40,000, paid status partial',
    ver.status === 200 && led.length === 1 && led[0].type === 'advance' && led[0].reference_number === 'UTR-TP-1' && ver.body.balance_due === 540000 && orderAfter === 'partial',
    `${ver.status} ledger=${JSON.stringify(led.map((l) => [l.type, l.amount]))} balance=${ver.body && ver.body.balance_due} status=${orderAfter}`);
  check('the lead owner is notified only now (one "payment recorded" notification)', ownerNotes(oid, SE) === 1, `notes=${ownerNotes(oid, SE)}`);
  const auditRows = db.prepare("SELECT actor_id, action, details FROM audit_logs WHERE entity_id = ? AND action IN ('payment_reported','payment_report_verified') ORDER BY id").all(oid);
  const verified = auditRows.find((a) => a.action === 'payment_report_verified');
  check('audit shows both people: reported by the Super Admin, verified by Accounts (recorder and verifier in the details)',
    auditRows.some((a) => a.action === 'payment_reported' && a.actor_id === SA) && verified && verified.actor_id === ACC && JSON.parse(verified.details).recorded_by === SA && JSON.parse(verified.details).verified_by === ACC,
    JSON.stringify(auditRows.map((a) => [a.action, a.actor_id])));
  const afterVerifyDup = await json('POST', `/api/accounts/orders/${oid}/payments`, body, SA);
  check('re-sending the same key after verification still returns "already recorded" (no second ledger row)', afterVerifyDup.status === 200 && afterVerifyDup.body.already_recorded === true && ledger(oid).length === 1, `${afterVerifyDup.status}`);

  // Management (State Head) also goes pending; Accounts is unchanged; Sales Engineer still refused.
  const sh = await json('POST', `/api/accounts/orders/${oid2}/payments`, { amount: 10000, type: 'advance', payment_method: 'NEFT', reference_number: 'UTR-TP-SH', payment_date: today() }, SH);
  check('State Head (management): pending too (202), no ledger row', sh.status === 202 && sh.body.pending_verification === true && ledger(oid2).length === 0, `${sh.status}`);
  const acc = await json('POST', `/api/accounts/orders/${oid2}/payments`, { amount: 20000, type: 'balance', payment_method: 'NEFT', reference_number: 'UTR-TP-ACC', payment_date: today() }, ACC);
  check('Accounts role: unchanged, straight into the ledger (201)', acc.status === 201 && !acc.body.pending_verification && ledger(oid2).length === 1 && ledger(oid2)[0].type === 'balance', `${acc.status}`);
  const se = await json('POST', `/api/accounts/orders/${oid2}/payments`, { amount: 1000, type: 'balance', payment_method: 'NEFT', reference_number: 'UTR-TP-SE', payment_date: today() }, SE);
  check('Sales Engineer: still refused on this route (403)', se.status === 403, `${se.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
