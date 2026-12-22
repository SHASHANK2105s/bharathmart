'use strict';

/**
 * Expense advances (1 Dec 2026, owner): the Super Admin records the advance paid to a Sales Engineer for expenses; the
 * Sales Engineer sees it with the balance remaining. Isolated DB / server:
 *   1. Only the Super Admin / Accounts may record; the salesman cannot (403) and cannot list everyone.
 *   2. Advance ₹10,000 -> the salesman is notified; the balance is ₹10,000.
 *   3. Approved claims from the advance date reduce the balance; pending ones are shown (balance after pending);
 *      rejected claims and claims before the advance do not count.
 *   4. Returned money lowers it; overspending shows what the company owes; "balance paid" clears it.
 *   5. A wrong entry is cancelled with a reason (kept, not counted); bad input is refused.
 *   6. The Super Admin list shows the employee with the same totals.
 *   7. Rejecting an expense claim needs a reason, and the employee is told it.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'expense-advances', isolate: true });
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
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - n * 864e5));

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SE = users.rajesh;
  db.prepare("UPDATE users SET tier = 'sales_engineer', state = 'Karnataka' WHERE id = ?").run(SE);
  const mk = (name, tier, role = 'staff') => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', ?, ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@adv.test`, role, tier, now).lastInsertRowid;
  const SA = mk('Adv Super Admin', 'super_admin'); const ACC = mk('Adv Accounts', 'accounts');
  const cols = db.prepare('PRAGMA table_info(field_expenses)').all().map((c) => c.name);
  const claim = (date, amount, status) => {
    claim.n = (claim.n || 0) + 1;
    const row = { id: `EXP-ADV-${claim.n}`, user_id: SE, visit_date: date, category: 'Travel', amount, status, created_at: now };
    if (cols.includes('description')) row.description = 'test'; if (cols.includes('notes')) row.notes = 'test';
    const k = Object.keys(row).filter((c) => cols.includes(c));
    db.prepare(`INSERT INTO field_expenses (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((c) => row[c]));
  };
  claim(daysAgo(20), 900, 'approved'); // before the advance: not counted
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const no = await api('POST', '/expense-advances', { user_id: SE, amount: 5000, paid_on: today }, SE);
  const noList = await api('GET', '/expense-advances/all', null, SE);
  check('1 the salesman cannot record an advance or list everyone', no.status === 403 && noList.status === 403, `${no.status} ${noList.status}`);
  const mine0 = await api('GET', '/expense-advances', null, SE);
  check('1b before any advance the salesman sees none', mine0.status === 200 && mine0.body.advance_given === 0 && mine0.body.entries.length === 0);

  const a1 = await api('POST', '/expense-advances', { user_id: SE, kind: 'advance', amount: 10000, paid_on: daysAgo(10), method: 'Bank transfer', reference: 'UTR123', notes: 'December tour' }, SA);
  check('2 the Super Admin records a ₹10,000 advance', a1.status === 201 && a1.body.balance_with_employee === 10000, `${a1.status} ${JSON.stringify(a1.body).slice(0, 160)}`);
  const bell = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND type = 'expense_advance'").all(SE);
  check('2b the salesman gets a notice with the balance', bell.length === 1 && /10,000/.test(bell[0].title) && /still with you/.test(bell[0].message || ''), JSON.stringify(bell[0] || {}).slice(0, 220));

  claim(daysAgo(5), 2500, 'approved'); claim(daysAgo(2), 1200, 'pending'); claim(daysAgo(1), 4000, 'rejected');
  let me = (await api('GET', '/expense-advances', null, SE)).body;
  check('3 approved claims since the advance reduce the balance (2,500); pending 1,200 shown; rejected and earlier ones ignored', me.expenses_approved === 2500 && me.expenses_pending === 1200 && me.balance_with_employee === 7500 && me.totals.balance_after_pending === 6300, JSON.stringify(me.totals));
  check('3b the salesman sees the history and the claims set against it', me.entries.length === 1 && me.entries[0].reference === 'UTR123' && me.entries[0].kind_label === 'Advance given' && me.claims.length === 2);

  const ret = await api('POST', '/expense-advances', { user_id: SE, kind: 'returned', amount: 1300, paid_on: today, method: 'Cash' }, ACC);
  check('4 Accounts records ₹1,300 returned -> balance ₹6,200', ret.status === 201 && ret.body.balance_with_employee === 6200, `${ret.status} ${JSON.stringify(ret.body && ret.body.totals)}`);
  claim(today, 7000, 'approved');
  me = (await api('GET', '/expense-advances', null, SE)).body;
  check('4b overspending shows what the company owes (−₹800)', me.balance_with_employee === -800, JSON.stringify(me.totals));
  const set = await api('POST', '/expense-advances', { user_id: SE, kind: 'settlement', amount: 800, paid_on: today, method: 'UPI' }, SA);
  check('4c "balance paid to employee" clears it to ₹0', set.status === 201 && set.body.balance_with_employee === 0, JSON.stringify(set.body && set.body.totals));

  const bad1 = await api('POST', '/expense-advances', { user_id: SE, amount: 0, paid_on: today }, SA);
  const bad2 = await api('POST', '/expense-advances', { user_id: 999999, amount: 100, paid_on: today }, SA);
  const bad3 = await api('POST', '/expense-advances', { user_id: SE, amount: 100, paid_on: '2999-01-01' }, SA);
  check('5 bad input is refused (zero amount, unknown employee, future date)', bad1.status === 400 && bad2.status === 400 && bad3.status === 400, `${bad1.status} ${bad2.status} ${bad3.status}`);
  const noReason = await api('POST', `/expense-advances/${set.body.id}/cancel`, { reason: '' }, SA);
  const seCancel = await api('POST', `/expense-advances/${set.body.id}/cancel`, { reason: 'mine' }, SE);
  const cancel = await api('POST', `/expense-advances/${set.body.id}/cancel`, { reason: 'Entered twice' }, SA);
  const again = await api('POST', `/expense-advances/${set.body.id}/cancel`, { reason: 'Entered twice' }, SA);
  check('5b a wrong entry is cancelled with a reason (kept in history, no longer counted); the salesman cannot cancel', noReason.status === 400 && seCancel.status === 403 && cancel.status === 200 && again.status === 409
    && cancel.body.balance_with_employee === -800 && cancel.body.entries.some((e) => e.id === set.body.id && e.cancelled_at && e.cancel_reason === 'Entered twice'), `${noReason.status} ${seCancel.status} ${cancel.status} ${again.status}`);
  const audits = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'expense_advance_%'").get();
  check('5c every entry and cancellation is in the audit log', Number(audits.n) === 4, `${audits.n}`);

  const list = await api('GET', '/expense-advances/all', null, SA);
  const row = list.body && list.body.rows.find((r) => r.user.id === SE);
  check('6 the Super Admin list shows the salesman with the same totals and the staff picker', list.status === 200 && row && row.totals.balance === -800 && row.totals.given === 8700 && list.body.staff.some((s) => s.id === SE), JSON.stringify(row && row.totals));
  const exp = db.prepare("SELECT id FROM field_expenses WHERE user_id = ? AND status = 'pending' ORDER BY visit_date LIMIT 1").get(SE);
  const rej0 = await api('PATCH', `/expenses/${exp.id}/status`, { status: 'rejected' }, SA);
  const rej1 = await api('PATCH', `/expenses/${exp.id}/status`, { status: 'rejected', notes: 'No bill attached' }, SA);
  const decided = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND type = 'expense_decision'").all(SE);
  check('7 rejecting a claim needs a reason; the salesman is told the reason', rej0.status === 400 && rej1.status === 200 && decided.some((n) => /No bill attached/.test(n.message || '')), `${rej0.status} ${rej1.status}`);
  const one = await api('GET', `/expense-advances?user_id=${SE}`, null, SA);
  check('6b the Super Admin opens one employee\'s history', one.status === 200 && one.body.entries.length === 3 && one.body.can_record === true);

  // State Head pays a trip advance; employee links the trip's claims; Accounts settles only the balance.
  const SH = mk('Karnataka State Head', 'state_head');
  const OTHER = mk('Tamil Nadu Sales Engineer', 'sales_engineer');
  db.prepare("UPDATE users SET state='Tamil Nadu', branch='Chennai' WHERE id=?").run(OTHER);
  const shAdvance = await api('POST', '/expense-advances', { user_id: SE, amount: 6000, paid_on: daysAgo(1), trip_date: today, notes: 'Mysuru customer visit', method: 'UPI', reference: 'SH-UTR-1' }, SH);
  const shCrossState = await api('POST', '/expense-advances', { user_id: OTHER, amount: 6000, paid_on: today }, SH);
  const shSelf = await api('POST', '/expense-advances', { user_id: SH, amount: 6000, paid_on: today, trip_date: today }, SH);
  const shCrossView = await api('GET', `/expense-advances?user_id=${OTHER}`, null, SH);
  const shWrongKind = await api('POST', '/expense-advances', { user_id: SE, kind: 'returned', amount: 100, paid_on: today }, SH);
  check('8 State Head can record a trip advance only for own-state field engineers; cannot pay self, view other states, or record a return', shAdvance.status === 201 && shCrossState.status === 403 && shSelf.status === 403 && shCrossView.status === 403 && shWrongKind.status === 403, `${shAdvance.status} ${shCrossState.status} ${shSelf.status} ${shCrossView.status} ${shWrongKind.status}`);

  const submit = async (amount, category) => api('POST', '/expenses', { visit_date: today, category, amount, advance_id: String(shAdvance.body.id), notes: 'QA field visit claim' }, SE);
  const trip1 = await submit(7000, 'Travel'); const trip2 = await submit(4000, 'Meals');
  check('9 expense claims save and retain the selected trip advance', trip1.status === 201 && trip2.status === 201 && trip1.body.advance_id === shAdvance.body.id && trip2.body.advance_id === shAdvance.body.id, `${trip1.status}/${trip2.status}`);
  const unlinkedTrip = await api('POST', '/expenses', { visit_date: today, category: 'Travel', amount: 200 }, SE);
  const wrongAdvance = await api('POST', '/expenses', { visit_date: daysAgo(3), category: 'Travel', amount: 200, advance_id: String(shAdvance.body.id) }, SE);
  const wrongTripDate = await api('POST', '/expenses', { visit_date: daysAgo(1), category: 'Travel', amount: 200, advance_id: String(shAdvance.body.id) }, SE);
  check('9b trip-date claims must link to the matching advance and dates must fall inside its range', unlinkedTrip.status === 400 && wrongAdvance.status === 400 && wrongTripDate.status === 400, `${unlinkedTrip.status}/${wrongAdvance.status}/${wrongTripDate.status}`);

  for (const c of [trip1.body, trip2.body]) await api('PATCH', `/expenses/${c.id}/status`, { status: 'approved' }, SA);
  const earlyPay = await api('POST', `/finance/expenses/${trip1.body.id}/pay`, { reference: 'EARLY-1', paid_on: today }, ACC);
  await api('POST', `/finance/expenses/${trip1.body.id}/verify`, { note: 'Receipt checked' }, ACC);
  await api('POST', `/finance/expenses/${trip2.body.id}/verify`, { note: 'Receipt checked' }, ACC);
  const financeRows = (await api('GET', '/finance/expenses?period=all', null, ACC)).body.expenses || [];
  const settlementRow = financeRows.find((x) => x.advance_id === shAdvance.body.id && x.settlement_due > 0);
  check('10 linked trip cannot settle before every receipt is Finance-verified; due is visit total minus advance', earlyPay.status === 409 && settlementRow && settlementRow.settlement_due === 5000, `${earlyPay.status} ${settlementRow && settlementRow.settlement_due}`);
  const overPay = await api('POST', `/finance/expenses/${settlementRow.id}/pay`, { reference: 'NET-UTR-5000', paid_on: today }, ACC);
  const tripPayment = db.prepare('SELECT SUM(payment_amount) amount, COUNT(*) n FROM field_expenses WHERE advance_id = ? AND payment_status = \'paid\'').get(shAdvance.body.id);
  check('10b ₹11,000 approved claims against ₹6,000 advance pay only the ₹5,000 difference once', overPay.status === 200 && Number(tripPayment.amount) === 5000 && Number(tripPayment.n) === 2 && overPay.body.payment_ref === 'NET-UTR-5000', `${overPay.status} ${tripPayment.amount}/${tripPayment.n}`);
  const linkedSettlement = db.prepare("SELECT amount, related_advance_id FROM expense_advances WHERE kind='settlement' AND related_advance_id=? AND reference='NET-UTR-5000'").get(shAdvance.body.id);
  check('10c the net Finance payment is also recorded against the original advance so its remaining balance reconciles to zero', !!linkedSettlement && Number(linkedSettlement.amount) === 5000 && Number(linkedSettlement.related_advance_id) === Number(shAdvance.body.id), JSON.stringify(linkedSettlement));

  const lowAdvance = await api('POST', '/expense-advances', { user_id: SE, amount: 10000, paid_on: today, trip_date: today, notes: 'Low-spend field visit' }, SA);
  const lowClaim = await api('POST', '/expenses', { visit_date: today, category: 'Travel', amount: 4000, advance_id: String(lowAdvance.body.id), notes: 'Low-spend visit' }, SE);
  await api('PATCH', `/expenses/${lowClaim.body.id}/status`, { status: 'approved' }, SA);
  await api('POST', `/finance/expenses/${lowClaim.body.id}/verify`, { note: 'Receipt checked' }, ACC);
  const lowSettle = await api('POST', `/finance/expenses/${lowClaim.body.id}/pay`, { paid_on: today }, ACC);
  const lowRow = db.prepare('SELECT payment_status, payment_amount, payment_ref FROM field_expenses WHERE id = ?').get(lowClaim.body.id);
  check('11 ₹4,000 approved claims against ₹10,000 advance close without creating another cash payment', lowSettle.status === 200 && lowRow.payment_status === 'paid' && Number(lowRow.payment_amount) === 0 && String(lowRow.payment_ref).startsWith('ADVANCE-SETTLED-'), `${lowSettle.status} ${JSON.stringify(lowRow)}`);

  const reducedAdvance = await api('POST', '/expense-advances', { user_id: SE, amount: 10000, paid_on: today, trip_date: today, notes: 'Return-before-reconciliation trip' }, SA);
  const linkedReturn = await api('POST', '/expense-advances', { user_id: SE, kind: 'returned', amount: 3000, paid_on: today, related_advance_id: reducedAdvance.body.id, method: 'UPI', reference: 'RETURN-3000' }, ACC);
  const returnClaim = await api('POST', '/expenses', { visit_date: today, category: 'Travel', amount: 9000, advance_id: String(reducedAdvance.body.id) }, SE);
  await api('PATCH', `/expenses/${returnClaim.body.id}/status`, { status: 'approved' }, SA);
  await api('POST', `/finance/expenses/${returnClaim.body.id}/verify`, { note: 'Receipt checked' }, ACC);
  const returnFinanceRows = (await api('GET', '/finance/expenses?period=all', null, ACC)).body.expenses || [];
  const returnPayRow = returnFinanceRows.find((x) => x.advance_id === reducedAdvance.body.id && x.settlement_due > 0);
  const returnPay = await api('POST', `/finance/expenses/${returnPayRow.id}/pay`, { reference: 'NET-AFTER-RETURN', paid_on: today }, ACC);
  check('12 linked employee return reduces the available trip advance; ₹9,000 costs minus ₹3,000 returned = ₹2,000 paid', linkedReturn.status === 201 && returnPayRow.settlement_due === 2000 && returnPay.status === 200, `${linkedReturn.status} ${returnPayRow.settlement_due} ${returnPay.status}`);
  const cashReport = await api('GET', '/finance/reports?kind=cash_bank&period=all', null, ACC);
  const linkedCashOut = (cashReport.body.rows || []).filter((r) => r[2] === 'Expense claim' && ['NET-UTR-5000', 'NET-AFTER-RETURN'].some((ref) => String(r[3]).includes(ref))).reduce((sum, r) => sum + Number(r[5] || 0), 0);
  check('13 Finance cash/bank reporting records net outflows only (₹5,000 + ₹2,000), not the full expense totals', cashReport.status === 200 && linkedCashOut === 7000, `${cashReport.status} ${linkedCashOut}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
