'use strict';

/**
 * Collections (17 Oct 2026): instalment payment plan, payments recorded by the Sales Engineer and
 * checked by Accounts (maker-checker), promise-to-pay, disputes, and reminders/escalation
 * (3 days before, due day, Branch Head at 7 days overdue, State Head at 15 - user's choice).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'collections', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function report(orderId, fields, userId, file) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  if (file) form.append('proof', new Blob([file], { type: 'image/png' }), 'receipt.png');
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(userId)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const se = users.rajesh; const otherSe = users.seKA; const acc = users.accounts; const bh = users.bhKA; const sh = users.shKA;
  const d = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, d, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-COL-1','Collections Buyer','Col Foods','9876599701','col@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('COL-MACHINE', 'Col Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Order: amount-only quotation of 5,00,000 -> payable 5,90,000 incl. GST.
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-COL-1', item: 'Col Machine', amount: 500000 }, se);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const won = await json('POST', `/api/quotations/${q.body.id}/win`, {}, se);
  const oid = won.body.order_id;
  const s0 = await json('GET', `/api/collections/orders/${oid}`, null, se);
  check('order owner sees payable 5,90,000 incl. GST, no plan yet, and may manage it', s0.status === 200 && s0.body.payable === 590000 && s0.body.has_plan === false && s0.body.can_manage === true, `status=${s0.status} payable=${s0.body?.payable}`);
  const other = await json('GET', `/api/collections/orders/${oid}`, null, otherSe);
  check("another engineer cannot see this order's collections (403)", other.status === 403, `status=${other.status}`);

  // Plan
  const bad = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [{ label: 'Advance', amount: 100000, due_type: 'date', due_date: today() }] }, se);
  check('a plan that does not add up to the payable is refused with the difference', bad.status === 400 && bad.body.code === 'PLAN_TOTAL_MISMATCH', `status=${bad.status} ${bad.body?.error}`);
  const otherPlan = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [{ label: 'X', pct: 100, due_type: 'date', due_date: today() }] }, otherSe);
  check("another engineer cannot set this order's plan (403)", otherPlan.status === 403, `status=${otherPlan.status}`);
  const plan = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: addDays(2) },
    { label: 'Before dispatch', pct: 50, due_type: 'milestone', milestone: 'dispatch' },
    { label: 'On installation', pct: 10, due_type: 'milestone', milestone: 'installation' },
  ] }, se);
  const amounts = plan.body?.plan?.map((i) => i.amount);
  check('40 / 50 / 10 % plan saved as 2,36,000 / 2,95,000 / 59,000 (adds up to 5,90,000)', plan.status === 200 && JSON.stringify(amounts) === '[236000,295000,59000]', `status=${plan.status} ${JSON.stringify(amounts)} ${plan.body?.error || ''}`);
  check('milestone instalments wait for their milestone; the advance is due within the reminder window', plan.body.plan[0].status === 'due_soon' && plan.body.plan[1].status === 'waiting_milestone' && plan.body.plan[2].status === 'waiting_milestone', JSON.stringify(plan.body.plan.map((i) => i.status)));

  // Engineer reports a payment -> awaiting Accounts check, balance unchanged.
  const noRef = await report(oid, { amount: 236000, payment_method: 'NEFT', payment_date: today() }, se);
  check('a bank payment without UTR/reference is refused', noRef.status === 400, `status=${noRef.status}`);
  const missingBank = await report(oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-NO-BANK', payment_date: today() }, se);
  check('a bank payment is not accepted when no company bank account is configured, and explains how to fix it', missingBank.status === 409 && missingBank.body.code === 'BANK_ACCOUNT_NOT_CONFIGURED' && /Finance.*Bank Accounts/i.test(missingBank.body.error) && db.prepare('SELECT COUNT(*) n FROM payment_reports WHERE order_id = ?').get(oid).n === 0,
    `status=${missingBank.status} ${missingBank.body?.error || ''}`);
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Collections test', 'Test Bank', '998877665544', 'TEST0001234', 'active', ?, ?)`).run(acc, Date.now());
  db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(acc);
  const missingReviewer = await report(oid, { amount: 236000, payment_method: 'Cash', payment_date: today() }, se);
  check('a payment cannot be orphaned when no active Accounts verifier exists; the screen receives a setup instruction', missingReviewer.status === 503 && missingReviewer.body.code === 'ACCOUNTS_REVIEWER_UNAVAILABLE' && /Super Admin/i.test(missingReviewer.body.error), `status=${missingReviewer.status} ${missingReviewer.body?.error || ''}`);
  db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').run(acc);
  const rep1 = await report(oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-ADV-001', payment_date: today(), notes: 'Advance' }, se, PNG);
  check('engineer records the advance with proof: awaiting check, balance still 5,90,000, plan not yet paid',
    rep1.status === 201 && rep1.body.awaiting_check === 236000 && rep1.body.received === 0 && rep1.body.balance_due === 590000 && rep1.body.plan[0].status !== 'paid',
    `status=${rep1.status} awaiting=${rep1.body?.awaiting_check} balance=${rep1.body?.balance_due} ${rep1.body?.error || ''}`);
  const ledgerBefore = db.prepare('SELECT COUNT(*) n FROM order_payments WHERE order_id = ?').get(oid).n;
  check('nothing is written to the verified ledger (order_payments) until Accounts checks it', ledgerBefore === 0, `rows=${ledgerBefore}`);
  const dup = await report(oid, { amount: 1000, payment_method: 'NEFT', reference_number: 'UTR-ADV-001', payment_date: today() }, se);
  check('the same reference number cannot be recorded twice (409)', dup.status === 409, `status=${dup.status}`);
  const over = await report(oid, { amount: 354001, payment_method: 'RTGS', reference_number: 'UTR-OVER', payment_date: today() }, se);
  check('a report above what is still open (incl. payments awaiting check) is refused', over.status === 400 && over.body.code === 'EXCEEDS_OPEN_BALANCE', `status=${over.status}`);
  const proofOwn = await fetch(`${server.baseUrl}/api/collections/reports/${rep1.body.report_id}/proof`, { headers: { Cookie: `tp_token=${tokenFor(se)}` } });
  const proofOther = await fetch(`${server.baseUrl}/api/collections/reports/${rep1.body.report_id}/proof`, { headers: { Cookie: `tp_token=${tokenFor(otherSe)}` } });
  const proofBytes = Buffer.from(await proofOwn.arrayBuffer());
  check('proof is viewable by the owner (same bytes) and not by another engineer', proofOwn.status === 200 && proofBytes.equals(PNG) && proofOther.status === 404, `own=${proofOwn.status} other=${proofOther.status}`);

  // Accounts check
  const seVerify = await json('POST', `/api/collections/reports/${rep1.body.report_id}/review`, { decision: 'verify' }, se);
  check('a Sales Engineer cannot verify payments (403)', seVerify.status === 403, `status=${seVerify.status}`);
  const queue = await json('GET', '/api/collections/verification-queue', null, acc);
  check('Accounts sees the payment in its verification queue', queue.status === 200 && queue.body.reports.some((r) => r.id === rep1.body.report_id && r.has_proof === true), `status=${queue.status} n=${queue.body?.reports?.length}`);
  const ver = await json('POST', `/api/collections/reports/${rep1.body.report_id}/review`, { decision: 'verify', note: 'Matched in HDFC statement' }, acc);
  const ledger = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').all(oid);
  check('Accounts verifies: written to the ledger, received 2,36,000, balance 3,54,000, advance instalment paid',
    ver.status === 200 && ver.body.received === 236000 && ver.body.balance_due === 354000 && ver.body.awaiting_check === 0 && ver.body.plan[0].status === 'paid' && ledger.length === 1 && ledger[0].reference_number === 'UTR-ADV-001',
    `status=${ver.status} received=${ver.body?.received} balance=${ver.body?.balance_due} plan0=${ver.body?.plan?.[0]?.status} ledger=${ledger.length}`);
  const again = await json('POST', `/api/collections/reports/${rep1.body.report_id}/review`, { decision: 'verify' }, acc);
  check('a payment cannot be verified twice (409)', again.status === 409, `status=${again.status}`);
  const orderRow = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(oid);
  check('order payment status becomes partial', orderRow.payment_status === 'partial', orderRow.payment_status);

  // Reject path + self-verification
  const rep2 = await report(oid, { amount: 50000, payment_method: 'UPI', reference_number: 'UPI-WRONG', payment_date: today() }, se);
  const rejNoReason = await json('POST', `/api/collections/reports/${rep2.body.report_id}/review`, { decision: 'reject' }, acc);
  const rej = await json('POST', `/api/collections/reports/${rep2.body.report_id}/review`, { decision: 'reject', note: 'Not found in bank statement' }, acc);
  check('rejecting needs a reason; a rejected payment never reaches the ledger', rejNoReason.status === 400 && rej.status === 200 && rej.body.received === 236000 && db.prepare('SELECT COUNT(*) n FROM order_payments WHERE order_id = ?').get(oid).n === 1, `noReason=${rejNoReason.status} rej=${rej.status}`);
  const rep3 = await report(oid, { amount: 10000, payment_method: 'Cash', payment_date: today() }, bh);
  const selfVer = await json('POST', `/api/collections/reports/${rep3.body.report_id}/review`, { decision: 'verify' }, bh);
  check('nobody verifies a payment they recorded themselves (Branch Head, 403)', rep3.status === 201 && selfVer.status === 403, `report=${rep3.status} self=${selfVer.status}`);
  await json('POST', `/api/collections/reports/${rep3.body.report_id}/review`, { decision: 'reject', note: 'Test cleanup' }, acc);

  // Plan change after money received needs a reason
  const scheduledDateTime = `${addDays(40)}T15:30`;
  const expectedScheduleAt = Date.parse(`${scheduledDateTime}:00+05:30`);
  const change = { instalments: [
    { label: 'Advance', amount: 236000, due_type: 'date', due_date: addDays(2) },
    { label: 'Before dispatch', amount: 295000, due_type: 'milestone', milestone: 'dispatch' },
    { label: 'On installation', amount: 59000, due_type: 'date', due_date: scheduledDateTime },
  ] };
  const noReason = await json('PUT', `/api/collections/orders/${oid}/plan`, change, se);
  const withReason = await json('PUT', `/api/collections/orders/${oid}/plan`, { ...change, reason: 'Customer asked for a fixed installation date' }, se);
  const auditN = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_changed' AND entity_id = ?").get(oid).n;
  check('changing the plan after a payment needs a reason, and the change is audited', noReason.status === 400 && noReason.body.code === 'REASON_REQUIRED' && withReason.status === 200 && auditN === 1, `noReason=${noReason.status} withReason=${withReason.status} audit=${auditN}`);
  check('a scheduled payment date and time is stored as the exact IST instant', withReason.status === 200 && Number(withReason.body.plan.find((i) => i.label === 'On installation')?.due_date) === expectedScheduleAt,
    `expected=${expectedScheduleAt} actual=${withReason.body?.plan?.find((i) => i.label === 'On installation')?.due_date}`);

  // Milestone reached -> due date fills in
  db.prepare("UPDATE orders SET dispatch_date = ?, dispatch_status = 'dispatched' WHERE id = ?").run(Date.now(), oid);
  const s2 = await json('GET', `/api/collections/orders/${oid}`, null, se);
  check('when dispatch happens, the "Before dispatch" instalment becomes due today with its date filled in', s2.body.plan[1].status === 'due_today' && Number.isFinite(s2.body.plan[1].effective_due) && s2.body.next_due.label === 'Before dispatch', `status=${s2.body.plan[1].status} next=${s2.body.next_due?.label}`);
  const mine = await json('GET', '/api/collections/mine', null, se);
  check("the engineer's collections list shows the due instalment with its open amount", mine.status === 200 && mine.body.items.some((i) => i.order_id === oid && i.label === 'Before dispatch' && i.remaining === 295000), JSON.stringify(mine.body?.items?.map((i) => [i.label, i.remaining, i.status])));
  const otherMine = await json('GET', '/api/collections/mine', null, otherSe);
  check("another engineer's collections list does not include it", otherMine.body.items.length === 0, `n=${otherMine.body.items.length}`);

  // Promise + dispute
  const instId = s2.body.plan[1].id;
  const promise = await json('POST', `/api/collections/instalments/${instId}/promise`, { promise_date: addDays(5), note: 'Will pay after board approval' }, se);
  const mine2 = await json('GET', '/api/collections/mine', null, se);
  const it = mine2.body.items.find((i) => i.instalment_id === instId);
  check('promise-to-pay moves the follow-up date (not the due date)', promise.status === 200 && it && it.promise_date && it.follow_on === it.promise_date && it.due !== it.promise_date, JSON.stringify(it && { due: it.due, promise: it.promise_date, follow: it.follow_on }));
  const disp = await json('POST', `/api/collections/instalments/${instId}/dispute`, { note: 'Customer says the price excludes GST' }, se);
  const dispNotif = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_dispute' AND user_id = ?").get(bh).n;
  check('a dispute notifies the Branch Head immediately', disp.status === 200 && dispNotif === 1, `status=${disp.status} notifs=${dispNotif}`);

  // Sweep: reminders and escalation (3 days before, due day, +7 Branch Head, +15 State Head)
  const { runCollectionsSweep } = require('../services/collections');
  const instRows = db.prepare('SELECT * FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(oid);
  db.prepare('UPDATE order_payment_plan SET due_date = ? WHERE id = ?').run(Date.now() + 2 * 86400000, instRows[2].id); // installation instalment due in 2 days
  const sw1 = runCollectionsSweep(Date.now());
  const remind = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_reminder' AND user_id = ?").get(se).n;
  const dueNow = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_due' AND user_id = ?").get(se).n;
  check('sweep: a reminder for the instalment due in 2 days and a "collect today" for the dispatch instalment', remind >= 1 && dueNow >= 1, `sweep=${JSON.stringify(sw1)} remind=${remind} due=${dueNow}`);
  const sw8 = runCollectionsSweep(Date.now() + 8 * 86400000);
  const bhEsc = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_escalated' AND user_id = ?").get(bh).n;
  const shEsc0 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_escalated' AND user_id = ?").get(sh).n;
  check('8 days overdue: escalated to the Branch Head, not yet the State Head', bhEsc >= 1 && shEsc0 === 0, `sweep=${JSON.stringify(sw8)} bh=${bhEsc} sh=${shEsc0}`);
  const sw16 = runCollectionsSweep(Date.now() + 16 * 86400000);
  const shEsc = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'collection_escalated' AND user_id = ?").get(sh).n;
  const swAgain = runCollectionsSweep(Date.now() + 16 * 86400000);
  check('16 days overdue: escalated to the State Head; running the sweep again sends nothing new', shEsc >= 1 && swAgain.reminders + swAgain.due_today + swAgain.escalated_branch + swAgain.escalated_state === 0, `sweep16=${JSON.stringify(sw16)} again=${JSON.stringify(swAgain)}`);

  // Pay the rest -> fully paid
  const rest = await report(oid, { amount: 354000, payment_method: 'RTGS', reference_number: 'UTR-REST-002', payment_date: today() }, se);
  const verRest = await json('POST', `/api/collections/reports/${rest.body.report_id}/review`, { decision: 'verify' }, acc);
  const fin = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(oid);
  check('remaining 3,54,000 verified: balance 0, every instalment paid, order fully paid', verRest.status === 200 && verRest.body.balance_due === 0 && verRest.body.plan.every((i) => i.status === 'paid') && fin.payment_status === 'paid', `balance=${verRest.body?.balance_due} plan=${JSON.stringify(verRest.body?.plan?.map((i) => i.status))} status=${fin.payment_status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
