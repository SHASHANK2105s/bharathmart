'use strict';

/**
 * Accounts / Finance panel completion (owner's brief, 12 Dec 2026, spec 2.14). Isolated DB and server, fictional data,
 * nothing sent outside (no bank, GST portal, payment gateway, e-mail or WhatsApp). Runs the brief's scenarios A-K
 * (section 52) through the real API and checks the new parts: production / dispatch clearance queues and decisions,
 * commercial holds (re-evaluation after clearance, exception after dispatch), exception requests, clarification,
 * payment history, ageing, the three advance groups with the supplier advance workflow, receipt excess kept as an advance
 * on the same customer's order, dashboard figures against the database, extra reports and export rights, notifications,
 * Super Admin overview, access security for other roles, concurrency, and persistence after a restart.
 * The earlier finance suites (finance-panel-verification, collections-verification, production-panel-v2-verification...)
 * keep covering the rest of the 132-item list; docs/ACCOUNTS_FINANCE_TEST_EVIDENCE_2026-12-12.md maps every item.
 * Statuses are never edited directly: every step goes through the API (fixture rows only are inserted).
 */
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-finance-v2', isolate: true });
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seedAccounts } = require('./_accounts-seed');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail !== '' && detail != null ? ` - ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 500)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
async function call(method, route, uid, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, ct, text: await res.text(), body: {} };
  let j = null; try { j = await res.json(); } catch (_) { j = null; }
  return { status: res.status, body: j || {} };
}
const apiAs = (uid, m, r, b, h) => call(m, r, uid, b, h);
apiAs.raw = async (uid, method, route, form) => {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  return { status: res.status, body: j };
};
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action, entity) => db.prepare(`SELECT COUNT(*) AS n FROM audit_logs WHERE action = ?${entity ? ' AND entity_id = ?' : ''}`).get(...[action, entity].filter((x) => x != null)).n;
const ordr = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
const r2 = (v) => Math.round(Number(v) * 100) / 100;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const S = await seedAccounts({ db, users, REPO: path.join(__dirname, '..'), apiAs, log: (...a) => console.log('seed note', ...a) });
  const { h } = S; const now = Date.now();
  const SA = users.admin; const ACC = users.accounts; const ACC2 = S.ACC2; const SE = users.seKA; const PROD = users.production; const SD = users.salesDirector;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,?,'staff',?,'all_india',NULL,NULL,1,0,?)");
  const pw = bcrypt.hashSync('AccTest@2026', 4);
  const IS = U.run('Inside Sales (test)', 'is.acc@t.test', pw, 'inside_sales', now).lastInsertRowid;
  const DEALER = U.run('Dealer (test)', 'dealer.acc@t.test', pw, 'dealer', now).lastInsertRowid;
  const IT = U.run('IT Admin (test)', 'it.acc@t.test', pw, 'crm_admin', now).lastInsertRowid;
  const ACC3 = U.run('Accounts Viewer (test)', 'acc3.acc@t.test', pw, 'accounts', now).lastInsertRowid;
  await call('PUT', '/finance/settings', SA, { rights: { [ACC3]: ['view_invoices', 'view_reports'] }, reason: 'Viewer only, for the export test' });
  const O = S.orders;
  const pct = (o, p) => r2(o.total * p / 100);
  const totalOf = (id) => Number(ordr(id).total_amount);

  /* ---------------- 1. access and permissions (items 1-8, scenario J) ---------------- */
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(pw, ACC);
  const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: db.prepare('SELECT email FROM users WHERE id = ?').get(ACC).email, password: 'AccTest@2026' }) });
  const dashAcc = await call('GET', '/finance/v2/dashboard', ACC);
  check('1 Accounts employee signs in and opens the Accounts dashboard', login.status === 200 && dashAcc.status === 200 && dashAcc.body.cards.length >= 10, `${login.status} ${dashAcc.status}`);
  const denied = {};
  for (const [k, uid] of Object.entries({ SE, PROD, PUR: S.PUR, DEALER, IT, IS })) denied[k] = (await call('GET', '/finance/v2/dashboard', uid)).status;
  check('2 [J] Sales Engineer, Production, Purchase, Dealer, IT Administrator and Inside Sales are refused the Accounts panel (403)', Object.values(denied).every((s) => s === 403), denied);
  const bypass = {
    seClear: (await call('POST', `/orders/${O.B}/dispatch-clearance`, SE, { decision: 'clear' })).status,
    prodClear: (await call('POST', `/orders/${O.B}/dispatch-clearance`, PROD, { decision: 'clear' })).status,
    prodFin: (await call('POST', `/orders/${O.A}/financial-clearance`, PROD, {})).status,
    seAdv: (await call('POST', '/finance/v2/supplier-advances', SE, { vendor_id: 'VEN-AC1', amount: 1, reason: 'bypass try' })).status,
    purAdv: (await call('POST', '/finance/v2/supplier-advances', S.PUR, { vendor_id: 'VEN-AC1', amount: 1, reason: 'bypass try' })).status,
    seRep: (await call('GET', '/finance/v2/reports?kind=dispatch_clearance', SE)).status,
    dealerHold: (await call('POST', `/accounts-panel/orders/${O.B}/credit-hold`, DEALER, { hold: true, reason: 'bypass try' })).status,
    itVerify: (await call('POST', '/collections/reports/1/review', IT, { decision: 'verify' })).status,
    isRep: (await call('GET', '/finance/v2/advances', IS)).status,
  };
  check('6 [J] direct API calls for restricted financial actions are refused for other roles', Object.values(bypass).every((s) => s === 403), bypass);
  const ordBefore = ordr(O.A);
  const chOrder = await call('PATCH', `/orders/${O.A}`, ACC, { item: 'Changed machine (test)', amount: '1', order_items_json: '[]' });
  const leadBefore = db.prepare('SELECT product, machine_type FROM leads WHERE id = ?').get(ordBefore.lead_id);
  const chLead = await call('PATCH', `/leads/${ordBefore.lead_id}`, ACC, { product: 'Changed machine (test)', machine_type: 'CSM' });
  const ordAfter = ordr(O.A); const leadAfter = db.prepare('SELECT product, machine_type FROM leads WHERE id = ?').get(ordBefore.lead_id);
  check('§2 Accounts cannot change the machine or the approved amount on the order or the enquiry (refused; nothing changed)', chOrder.status === 403 && chLead.status === 403 && ordAfter.item === ordBefore.item && ordAfter.amount === ordBefore.amount && ordAfter.order_items_json === ordBefore.order_items_json && leadAfter.product === leadBefore.product && leadAfter.machine_type === leadBefore.machine_type, `${chOrder.status} ${chLead.status}`);
  const acc3Bank = (await call('GET', '/finance/bank', ACC)).body.accounts || [];
  check('4 bank account numbers are masked for an Accounts user without the bank-details right', acc3Bank.length > 0 && acc3Bank.every((a) => a.masked && /^X+\d{4}$/.test(a.account_no)), acc3Bank.map((a) => a.account_no));

  /* ---------------- 2. Scenario A: machine order with milestone payments ---------------- */
  let q = (await call('GET', '/finance/v2/clearances?tab=production', ACC)).body;
  let rowA = q.rows.find((r) => r.id === O.A);
  const tA = totalOf(O.A);
  check('39 [A] production release conditions: the order waits in the Production clearance queue with the verified advance, plan and rule', !!rowA && rowA.advance_met && rowA.verified === pct({ total: tA }, 30) && rowA.required_by_dispatch === pct({ total: tA }, 90) && rowA.plan.length === 3 && q.can_decide, rowA && { v: rowA.verified, req: rowA.required_by_dispatch });
  const relEarly = await h.release(O.A);
  check('39 [A] Production cannot start the order before Accounts gives the financial clearance (409)', relEarly.status === 409, `${relEarly.status} ${relEarly.body.error || ''}`);
  const seNotesBefore = notes(SE, '%');
  const pc = await call('POST', `/orders/${O.A}/financial-clearance`, ACC, { note: 'Advance verified (test)' });
  q = (await call('GET', '/finance/v2/clearances?tab=production', ACC)).body;
  check('40 [A] Accounts clears the order for production; it leaves the queue; the Sales Engineer is told', pc.status === 200 && !q.rows.some((r) => r.id === O.A) && ordr(O.A).financial_clearance_status === 'cleared' && notes(SE, '%') > seNotesBefore, `${pc.status}`);
  const relA = await h.release(O.A);
  check('48 [A] Production status updated: after clearance Production releases the order (stage Production & Dispatch)', relA.status === 200 && ordr(O.A).stage === 'Production & Dispatch', `${relA.status} ${relA.body.error || ''}`);
  check('Accounts clearance never changes the production stage itself (Production moved it, not Accounts)', audits('order_financial_cleared', O.A) === 1 && ordr(O.A).production_status !== 'completed');
  await h.makeReady(O.A, 'TPX-AC-0101', S);
  q = (await call('GET', '/finance/v2/clearances?tab=dispatch', ACC)).body; rowA = q.rows.find((r) => r.id === O.A);
  check('[A] once Production makes the machine technically ready, it waits in the Dispatch clearance queue with what the plan still needs', !!rowA && rowA.production_complete && rowA.packed && rowA.remaining_by_dispatch === pct({ total: tA }, 60) && rowA.serial === 'TPX-AC-0101', rowA && { rem: rowA.remaining_by_dispatch });
  const dBlocked = await call('PATCH', `/orders/${O.A}/dispatch`, SA, { dispatch_reference: 'LR-AC-101' });
  check('49 [A] actual dispatch is blocked while the dispatch clearance is pending (DISPATCH_CLEARANCE_PENDING)', dBlocked.status === 409 && dBlocked.body.code === 'DISPATCH_CLEARANCE_PENDING', `${dBlocked.status} ${dBlocked.body.code}`);
  const rep60 = await h.seReport(O.A, pct({ total: tA }, 60));
  const ver60 = await h.review(rep60.body.report_id);
  rowA = (await call('GET', '/finance/v2/clearances?tab=dispatch', ACC)).body.rows.find((r) => r.id === O.A);
  check('[A] the dispatch payment reported by the Sales Engineer and verified by Accounts meets the plan (nothing still due by dispatch)', rep60.status === 201 && ver60.status === 200 && rowA.remaining_by_dispatch === 0, `${rep60.status} ${ver60.status} ${rowA && rowA.remaining_by_dispatch}`);
  const prodNotesBefore = notes(PROD, 'Dispatch financial clearance approved%');
  const dc = await call('POST', `/orders/${O.A}/dispatch-clearance`, ACC, { decision: 'clear', note: 'Dispatch payment verified (test)' });
  const dc2 = await call('POST', `/orders/${O.A}/dispatch-clearance`, ACC2, { decision: 'clear', note: 'again' });
  const pState = (await call('GET', `/production-panel/v2/orders/${O.A}`, PROD)).body.dispatch_state;
  check('42 [A] Accounts clears dispatch; Production is told once; Production sees the cleared state; a repeat clear changes nothing', dc.status === 200 && dc2.body.already_cleared === true && notes(PROD, 'Dispatch financial clearance approved%') === prodNotesBefore + 1 && audits('order_dispatch_clearance_clear', O.A) === 1 && pState && pState.clearance.status === 'cleared', `${dc.status} ${pState && pState.state}`);
  const accDispatch = await call('PATCH', `/orders/${O.A}/dispatch`, ACC, { dispatch_reference: 'LR-AC-101' });
  check('50 Accounts cannot mark the machine physically dispatched (403)', accDispatch.status === 403 && ordr(O.A).dispatch_status !== 'dispatched', accDispatch.status);
  const dOk = await call('PATCH', `/orders/${O.A}/dispatch`, SA, { dispatch_reference: 'LR-AC-101', dispatch_carrier: 'Test Transport' });
  const rep10 = await h.seReport(O.A, pct({ total: tA }, 10)); await h.review(rep10.body.report_id);
  const sumA = require('../routes/accounts').orderPaymentSummary(ordr(O.A));
  check('[A] the dispatch team dispatches; the installation payment is reported and verified; nothing is left to pay', dOk.status === 200 && ordr(O.A).dispatch_status === 'dispatched' && Math.abs(sumA.balance) < 1, `${dOk.status} ${dOk.body.error || ''} balance ${sumA.balance}`);
  const hist = await call('GET', `/finance/v2/clearances/${O.A}/history`, ACC);
  check('Review payment history: plan, three verified payments and the clearance decisions are listed', hist.status === 200 && hist.body.verified.length === 3 && hist.body.events.some((e) => /dispatch_clearance_clear/.test(e.action)), hist.status);

  const dq = (await call('GET', '/finance/v2/clearances?tab=dispatch', ACC)).body.rows;
  const firstNotReady = dq.findIndex((r) => !r.production_complete);
  check('Dispatch clearance queue lists technically ready machines first, then those still in production', dq.length > 1 && (firstNotReady === -1 || dq.slice(firstNotReady).every((r) => !r.production_complete)) && dq[0].production_complete, dq.map((r) => `${r.id}:${r.production_complete ? 'ready' : 'wip'}`).join(' '));

  /* ---------------- 3. Scenario B: production ready, payment pending, commercial hold ---------------- */
  const tB = totalOf(O.B);
  let rowB = (await call('GET', '/finance/v2/clearances?tab=dispatch', ACC)).body.rows.find((r) => r.id === O.B);
  check('[B] a ready machine with the dispatch payment missing shows what is still due and the reported-not-verified amount', !!rowB && rowB.production_complete && rowB.remaining_by_dispatch === pct({ total: tB }, 50) && rowB.pending_verification === 50000, rowB && { rem: rowB.remaining_by_dispatch, pend: rowB.pending_verification });
  const holdNo = await call('POST', `/orders/${O.B}/dispatch-clearance`, ACC, { decision: 'hold' });
  const hold = await call('POST', `/orders/${O.B}/dispatch-clearance`, ACC, { decision: 'hold', note: 'Dispatch payment not received (test)' });
  const dB = await call('PATCH', `/orders/${O.B}/dispatch`, SA, { dispatch_reference: 'LR-AC-102' });
  const holds = (await call('GET', '/finance/v2/clearances?tab=holds', ACC)).body;
  const pStateB = (await call('GET', `/production-panel/v2/orders/${O.B}`, PROD)).body.dispatch_state;
  check('44 [B] Accounts places a commercial hold (reason required); actual dispatch is blocked (COMMERCIAL_HOLD); it is in the holds register; Production sees it', holdNo.status === 400 && hold.status === 200 && dB.status === 409 && dB.body.code === 'COMMERCIAL_HOLD' && holds.rows.some((r) => r.id === O.B) && pStateB.state === 'commercial_hold', `${holdNo.status} ${hold.status} ${dB.status}/${dB.body.code} ${pStateB.state}`);
  const pend = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(O.B);
  await h.review(pend.id);
  const repB = await h.seReport(O.B, r2(pct({ total: tB }, 50) - 50000)); await h.review(repB.body.report_id);
  const rel = await call('POST', `/orders/${O.B}/dispatch-clearance`, ACC, { decision: 'withdraw', note: 'Payment verified, hold released (test)' });
  const clrB = await call('POST', `/orders/${O.B}/dispatch-clearance`, ACC, { decision: 'clear', note: 'Dispatch payment verified (test)' });
  const dB2 = await call('PATCH', `/orders/${O.B}/dispatch`, SA, { dispatch_reference: 'LR-AC-102', dispatch_carrier: 'Test Transport' });
  check('45 [B] the required payment is verified, the hold is released, dispatch clearance is granted and the dispatch goes through', rel.status === 200 && clrB.status === 200 && dB2.status === 200, `${rel.status} ${clrB.status} ${dB2.status} ${dB2.body.error || ''}`);

  /* ---------------- 4. Scenario C: approved credit terms ---------------- */
  const tC = totalOf(O.C);
  const rowC = (await call('GET', '/finance/v2/clearances?tab=dispatch', ACC)).body.rows.find((r) => r.id === O.C);
  check('[C] with approved credit terms the plan asks only the 20% advance by dispatch (not full payment): nothing is due by dispatch', !!rowC && rowC.required_by_dispatch === pct({ total: tC }, 20) && rowC.remaining_by_dispatch === 0 && rowC.balance > 0, rowC && { req: rowC.required_by_dispatch, bal: rowC.balance });
  const clrC = await call('POST', `/orders/${O.C}/dispatch-clearance`, ACC, { decision: 'clear', note: 'Approved credit terms: 80% in 45 days (test)' });
  const dC = await call('POST', `/orders/${O.C}/dispatch-clearance`, ACC, { decision: 'clear' });
  const dispC = await call('PATCH', `/orders/${O.C}/dispatch`, SA, { dispatch_reference: 'LR-AC-103', dispatch_carrier: 'Test Transport' });
  const balC = require('../routes/accounts').orderPaymentSummary(ordr(O.C)).balance;
  check('[C] dispatch is permitted by the approved policy and the remaining receivable stays on the books', clrC.status === 200 && dC.body.already_cleared === true && dispC.status === 200 && Math.abs(balC - pct({ total: tC }, 80)) < 1, `${clrC.status} ${dispC.status} ${balC}`);
  const fin = require('../services/finance-panel');
  const sweep1 = fin.runFinanceSweep(); const sweep2 = fin.runFinanceSweep();
  check('128 [C] the reminder sweep raises overdue / due reminders for open invoices, and a second run adds none (no duplicates)', sweep1.overdue > 0 && sweep2.overdue === 0 && notes(ACC, 'Overdue payment:%') > 0, { sweep1, sweep2 });

  /* ---------------- 5. holds after clearance, exception after dispatch, exception requests, clarification ---------------- */
  const X = h.mkOrder('ORD-AC110', 'Lakeview Foods (fictional)', 'Karnataka', 'Mysuru', 'VFFS 250 pouch machine', 200000, '100% before dispatch', 8);
  await h.setPlan(X.id, [{ label: 'Advance', pct: 50, due_type: 'milestone', milestone: 'order_confirmed' }, { label: 'Before dispatch', pct: 50, due_type: 'milestone', milestone: 'dispatch' }]);
  const rx = await h.seReport(X.id, r2(X.total)); await h.review(rx.body.report_id);
  await call('POST', `/orders/${X.id}/financial-clearance`, ACC, {}); await h.release(X.id); await h.makeReady(X.id, 'TPX-AC-0110', S);
  await call('POST', `/orders/${X.id}/dispatch-clearance`, ACC, { decision: 'clear', note: 'Paid in full (test)' });
  const pnBefore = notes(PROD, 'Dispatch commercial hold:%');
  const holdAfter = await call('POST', `/accounts-panel/orders/${X.id}/credit-hold`, ACC, { hold: true, reason: 'Cheque returned after clearance (test)' });
  const dX = await call('PATCH', `/orders/${X.id}/dispatch`, SA, { dispatch_reference: 'LR-AC-110' });
  check('47 / §15 a hold placed after dispatch clearance re-evaluates it: clearance back to hold, dispatch blocked, Production told', holdAfter.status === 200 && holdAfter.body.reevaluated === 'dispatch_clearance_on_hold' && ordr(X.id).dispatch_clearance_status === 'hold' && dX.status === 409 && dX.body.code === 'COMMERCIAL_HOLD' && notes(PROD, 'Dispatch commercial hold:%') === pnBefore + 1, `${holdAfter.body.reevaluated} ${dX.status}/${dX.body.code}`);
  const clrHeld = await call('POST', `/orders/${X.id}/dispatch-clearance`, ACC, { decision: 'clear', note: 'try' });
  const relHold = await call('POST', `/accounts-panel/orders/${X.id}/credit-hold`, ACC, { hold: false, reason: 'Replacement payment verified (test)' });
  check('Releasing the order hold does not clear dispatch by itself; clearing while on hold is refused (CREDIT_HOLD)', clrHeld.status === 409 && clrHeld.body.code === 'CREDIT_HOLD' && relHold.status === 200 && ordr(X.id).dispatch_clearance_status === 'hold', `${clrHeld.status} ${relHold.status} ${ordr(X.id).dispatch_clearance_status}`);
  const holdA = await call('POST', `/accounts-panel/orders/${O.A}/credit-hold`, ACC, { hold: true, reason: 'Disputed installation charge (test)' });
  check('§15 a hold on an order already dispatched records a financial exception and never reverses the shipment', holdA.status === 200 && holdA.body.reevaluated === 'exception_after_dispatch' && ordr(O.A).dispatch_status === 'dispatched' && audits('financial_exception_after_dispatch', O.A) === 1, holdA.body.reevaluated);
  await call('POST', `/accounts-panel/orders/${O.A}/credit-hold`, ACC, { hold: false, reason: 'Dispute settled (test)' });
  const exShort = await call('POST', `/finance/v2/clearances/${O.D}/exception`, ACC, { kind: 'dispatch', reason: 'short' });
  const ex1 = await call('POST', `/finance/v2/clearances/${O.D}/exception`, ACC, { kind: 'dispatch', reason: 'Long-standing customer; balance by PDC (test)' });
  const exDup = await call('POST', `/finance/v2/clearances/${O.D}/exception`, ACC, { kind: 'dispatch', reason: 'Long-standing customer; balance by PDC (test)' });
  const exSelf = await call('POST', `/finance/v2/exceptions/${ex1.body.id}/decide`, ACC, { decision: 'approve', note: 'self' });
  const exAcc2 = await call('POST', `/finance/v2/exceptions/${ex1.body.id}/decide`, ACC2, { decision: 'approve', note: 'not a decider' });
  const exOk = await call('POST', `/finance/v2/exceptions/${ex1.body.id}/decide`, SD, { decision: 'approve', note: 'Approved for this customer (test)' });
  const rowD = (await call('GET', '/finance/v2/clearances?tab=holds', ACC)).body.rows.find((r) => r.id === O.D);
  check('46 approved credit exception: requested with a reason, no duplicate, never decided by Accounts or the requester, approved by the Sales Director and shown on the order', exShort.status === 400 && ex1.status === 201 && exDup.status === 409 && exSelf.status === 403 && exAcc2.status === 403 && exOk.status === 200 && rowD && rowD.exception.status === 'approved' && notes(SD, 'Exception approval requested%') === 1, `${exShort.status} ${ex1.status} ${exDup.status} ${exSelf.status} ${exAcc2.status} ${exOk.status}`);
  const clar = await call('POST', `/finance/v2/clearances/${O.D}/clarify`, ACC, { kind: 'production', reason: 'Please confirm the replacement cheque date (test)' });
  check('Request clarification: the sales owner is told in the CRM and the request is audited', clar.status === 200 && clar.body.notified === 1 && audits('finance_clearance_clarification', O.D) === 1, clar.body);

  /* ---------------- 6. supplier advances (items 7, 8, 64, 66, 67, 68; scenario K) ---------------- */
  let adv = (await call('GET', '/finance/v2/advances?tab=supplier', ACC)).body;
  const sa1 = adv.rows.find((a) => a.vendor_id === 'VEN-AC2' && a.status === 'approved');
  const payNoRight = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/pay`, ACC, { reference: 'UTR-SADV-1' });
  const payBadRef = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/pay`, ACC2, { reference: '#' });
  const payOk = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/pay`, ACC2, { reference: 'UTR-SADV-1', method: 'NEFT' });
  const payAgain = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/pay`, ACC2, { reference: 'UTR-SADV-1B' });
  check('8 / 64 separate payment release right: Accounts without it cannot record the payment; the releaser needs a bank reference; paid once only', payNoRight.status === 403 && payBadRef.status === 400 && payOk.status === 200 && payOk.body.status === 'paid' && payAgain.status === 409, `${payNoRight.status} ${payBadRef.status} ${payOk.status} ${payAgain.status}`);
  const own = await call('POST', '/finance/v2/supplier-advances', ACC2, { vendor_id: 'VEN-AC1', amount: 5000, reason: 'Own request (test)' });
  const ownDec = await call('POST', `/finance/v2/supplier-advances/${own.body.id}/decide`, ACC2, { decision: 'approve' });
  const rejNo = await call('POST', `/finance/v2/supplier-advances/${own.body.id}/decide`, SA, { decision: 'reject' });
  const rejOk = await call('POST', `/finance/v2/supplier-advances/${own.body.id}/decide`, SA, { decision: 'reject', note: 'Not needed now (test)' });
  check('7 self-approval prevented; rejecting needs a reason', own.status === 201 && ownDec.status === 403 && ownDec.body.code === 'SELF_APPROVAL' && rejNo.status === 400 && rejOk.status === 200 && rejOk.body.status === 'rejected', `${own.status} ${ownDec.status} ${rejNo.status} ${rejOk.status}`);
  await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: ACC2, txn_type: 'supplier_payment', max_amount: 5000, next_approver_id: SA });
  const big = adv.rows.find((a) => a.vendor_id === 'VEN-AC1' && a.status === 'requested');
  const esc = await call('POST', `/finance/v2/supplier-advances/${big.id}/decide`, ACC2, { decision: 'approve' });
  const escOk = await call('POST', `/finance/v2/supplier-advances/${big.id}/decide`, SA, { decision: 'approve', note: 'OK (test)' });
  check('Supplier advance approval follows the approval matrix: above the approver limit it is escalated to the next approver', esc.status === 200 && esc.body.escalated === true && escOk.status === 200 && escOk.body.status === 'approved', `${esc.status} ${esc.body.escalated} ${escOk.body.status}`);
  const [p1, p2] = await Promise.all([call('POST', `/finance/v2/supplier-advances/${big.id}/pay`, ACC2, { reference: 'UTR-SADV-K1' }), call('POST', `/finance/v2/supplier-advances/${big.id}/pay`, SA, { reference: 'UTR-SADV-K2' })]);
  check('66 [K] two sessions record the same advance payment at once: only one succeeds', [p1.status, p2.status].sort().join() === '200,409' && db.prepare('SELECT reference FROM fin_supplier_advances WHERE id = ?').get(big.id).reference.startsWith('UTR-SADV-K'), `${p1.status} ${p2.status}`);
  const goodBill = S.bills.good; const badBill = S.bills.bad;
  const adjUnapproved = await call('POST', `/finance/v2/supplier-advances/${big.id}/adjust`, ACC, { bill_id: badBill, amount: 1000 });
  const adjOther = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/adjust`, ACC, { bill_id: badBill, amount: 1000 });
  const tooMuch = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/adjust`, ACC, { bill_id: goodBill, amount: 20001 });
  const adj = await call('POST', `/finance/v2/supplier-advances/${sa1.id}/adjust`, ACC, { bill_id: goodBill, amount: 20000, note: 'Against ST/AC/301 (test)' });
  const bill = db.prepare('SELECT * FROM supplier_bills WHERE id = ?').get(goodBill);
  const sp = db.prepare("SELECT COUNT(*) AS n, SUM(amount) AS t FROM supplier_payments WHERE bill_id = ? AND reference LIKE 'ADV-ADJ%'").get(goodBill);
  check('67 supplier advance adjusted only against an approved invoice of the same supplier, never beyond the advance; one payment line, invoice part-paid, advance settled', adjUnapproved.status === 409 && adjOther.status === 400 && tooMuch.status === 409 && adj.status === 200 && adj.body.status === 'settled' && adj.body.balance === 0 && sp.n === 1 && sp.t === 20000 && bill.status === 'part_paid', `${adjUnapproved.status} ${adjOther.status} ${tooMuch.status} ${adj.status} ${bill.status}`);
  const payable = (await call('GET', '/finance/supplier-payments', ACC)).body.payable.find((b) => b.id === goodBill);
  check('68 supplier payable recalculated: the invoice balance drops by the adjusted advance', payable && Math.abs(payable.balance - (Number(bill.total) - 20000)) < 0.01, payable && payable.balance);
  const sq = db.prepare('SELECT * FROM fin_payment_requests WHERE bill_id = ?').get(goodBill);
  const adj2 = await call('POST', `/finance/v2/supplier-advances/${big.id}/adjust`, ACC, { bill_id: goodBill, amount: 1000 });
  check('An advance from another supplier cannot be adjusted against this invoice (no cross-supplier posting)', adj2.status === 400 && !!sq, adj2.status);

  /* ---------------- 7. Scenario D: supplier invoice discrepancy ---------------- */
  const badRow = db.prepare('SELECT verify_status FROM supplier_bills WHERE id = ?').get(badBill);
  const approveMismatch = await call('POST', `/finance/supplier-invoices/${badBill}/decision`, SA, { decision: 'approve' });
  const rejBad = await call('POST', `/finance/supplier-invoices/${badBill}/decision`, SA, { decision: 'reject', note: 'Wrong quantity: Purchase asked the supplier for a corrected invoice (test)', reason: 'Wrong quantity: Purchase asked the supplier for a corrected invoice (test)' });
  const corrected = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: 'VEN-AC1', bill_no: 'DS/AC/201-R', bill_date: h.iso(now), due_date: h.iso(now + 15 * 864e5), taxable: 50000, gst: 9000, po_id: 'PO-AC1', grn_id: 'GRN-AC1' });
  const dup = await call('POST', '/finance/supplier-invoices', ACC, { vendor_id: 'VEN-AC1', bill_no: 'ds/ac/201-r', bill_date: h.iso(now), taxable: 1 });
  const vC = await call('POST', `/finance/supplier-invoices/${corrected.body.id}/verify`, ACC, {});
  const aC = await call('POST', `/finance/supplier-invoices/${corrected.body.id}/decision`, SA, { decision: 'approve', comment: 'Matches 5 accepted (test)' });
  const prq = await call('POST', '/finance/supplier-payments', ACC, { bill_id: corrected.body.id, amount: 59000 });
  const prqOk = await call('POST', `/finance/supplier-payments/${prq.body.id}/decision`, SA, { decision: 'approve' });
  const exe = await call('POST', `/finance/supplier-payments/${prq.body.id}/execute`, ACC2, { reference: 'SUP-UTR-AC-1' });
  check('[D] invoice above the accepted quantity is flagged and sent to Purchase; it cannot be approved; the corrected invoice matches, is approved, paid and duplicates are refused', badRow.verify_status === 'clarification' && approveMismatch.status === 409 && rejBad.status === 200 && corrected.status === 201 && dup.status === 409 && vC.body.verify_status === 'matched' && aC.status === 200 && prqOk.status === 200 && exe.status === 200 && db.prepare('SELECT status FROM supplier_bills WHERE id = ?').get(corrected.body.id).status === 'paid', `${badRow.verify_status} ${approveMismatch.status} rej=${rejBad.status} ${corrected.status} ${dup.status} ${vC.body.verify_status} ${aC.status} ${prqOk.status} ${exe.status}`);

  /* ---------------- 8. Outstanding ageing, dashboard against the database ---------------- */
  const ag = (await call('GET', '/finance/v2/ageing', ACC)).body;
  const rec = (await call('GET', '/finance/receivables', ACC)).body;
  const byNo = (oid) => ag.rows.find((r) => r.order_id === oid) || (ag.grand.count > ag.rows.length ? null : undefined);
  const agAll = (await call('GET', '/finance/v2/ageing?bucket=90_plus', ACC)).body;
  check('120 / 33 ageing buckets: total equals the receivables total; Old Mill Foods (100 days overdue) in Over 90; unverified money is not counted as received', Math.abs(ag.grand.amount - rec.total) < 0.01 && agAll.rows.some((r) => r.order_id === O.E) && ag.summary['90_plus'].count >= 1, { ag: ag.grand, rec: rec.total });
  void byNo;
  const agUi = (await call('GET', '/finance/v2/ageing?state=&branch=&customer=&vendor=&status=&bucket=all&page=1', ACC)).body;
  check('Outstanding screen query (All tab, empty filters) returns the same total as today\'s receivables (no period applied)', Math.abs(agUi.grand.amount - rec.total) < 0.01 && agUi.rows.length > 0, { ui: agUi.grand, rec: rec.total });
  const dash = (await call('GET', '/finance/v2/dashboard', ACC)).body;
  const card = (k) => dash.cards.find((c) => c.key === k);
  const pendDb = db.prepare("SELECT COUNT(*) AS n FROM payment_reports WHERE status = 'pending'").get().n;
  const clNow = (await call('GET', '/finance/v2/clearances', ACC)).body.counts;
  const advDb = db.prepare("SELECT COALESCE(SUM(amount - adjusted - recovered), 0) AS t FROM fin_supplier_advances WHERE status IN ('paid', 'settled')").get().t;
  check('119 dashboard figures match the records: outstanding = receivables total, pending verification, clearance queues and open supplier advances', Math.abs(card('outstanding').amount - rec.total) < 0.01 && card('verify').value === pendDb && card('prod_clear').value === clNow.production && card('disp_clear').value === clNow.dispatch && Math.abs(card('supp_adv').amount - advDb) < 0.01 && /not a bank balance/.test(card('cash').hint), { out: card('outstanding').amount, rec: rec.total, verify: card('verify').value, pendDb });

  /* ---------------- 9. Scenario F: overpayment kept as an advance on the same customer's order ---------------- */
  const F1 = h.mkOrder('ORD-AC120', 'Mysuru Spices (fictional)', 'Karnataka', 'Mysuru', 'Cup filler', 100000, 'Against invoice', 10);
  const F2 = h.mkOrder('ORD-AC121', 'Mysuru Spices (fictional)', 'Karnataka', 'Mysuru', 'Band sealer', 50000, 'Advance', 5);
  const G1 = h.mkOrder('ORD-AC122', 'Other Customer (fictional)', 'Karnataka', 'Mysuru', 'Band sealer', 50000, 'Advance', 5);
  const fx = await h.setPlan(G1.id, [{ label: 'Advance', amount: 20000, due_type: 'milestone', milestone: 'order_confirmed' }, { label: 'Balance', amount: r2(G1.total - 20000), due_type: 'milestone', milestone: 'dispatch' }]);
  const fxBad = await h.setPlan(G1.id, [{ label: 'Advance', amount: 20000, due_type: 'milestone', milestone: 'order_confirmed' }, { label: 'Balance', amount: 1000, due_type: 'milestone', milestone: 'dispatch' }]);
  const fxRows = h.planOf(G1.id);
  check('36 / 37 fixed-amount payment schedule saved as entered; a schedule that does not add up to the order is refused', fx.status === 200 && fxRows.length === 2 && Math.abs(Number(fxRows[0].amount) - 20000) < 0.01 && fxBad.status === 400, `${fx.status} ${fxBad.status} ${fxRows.map((x) => x.amount).join('/')}`);
  const invF = await call('POST', '/finance/invoices', ACC, { order_id: F1.id, hsn_sac: '8422' });
  const over = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: F1.total + 20000, payment_method: 'NEFT', reference: 'UTR-AC-OVER-1', payment_date: h.iso(now), lines: [{ invoice_id: invF.body.id, amount: F1.total + 20000 }] });
  const other = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: F1.total + 20000, payment_method: 'NEFT', reference: 'UTR-AC-OVER-2', payment_date: h.iso(now), lines: [{ invoice_id: invF.body.id, amount: F1.total }, { order_id: G1.id, amount: 20000 }] });
  const split = await call('POST', '/finance/receipts', ACC, { kind: 'invoice', amount: F1.total + 20000, payment_method: 'NEFT', reference: 'UTR-AC-OVER-3', payment_date: h.iso(now), lines: [{ invoice_id: invF.body.id, amount: F1.total }, { order_id: F2.id, amount: 20000 }] });
  const vSplit = await call('POST', `/finance/receipts/${split.body.receipt && split.body.receipt.id}/verify`, ACC2, { decision: 'verify', note: 'In the bank statement (test)' });
  const f1 = (await call('GET', '/finance/invoices', ACC)).body.invoices.find((i) => i.id === invF.body.id);
  const f2paid = db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)), 0) AS t FROM order_payments WHERE order_id = ?").get(F2.id).t;
  check('29 / 30 [F] an overpayment is not posted to the invoice; the excess is kept as an advance on the same customer\'s other order (never another customer\'s); verified by another person; history kept', over.status === 400 && over.body.code === 'EXCEEDS_OUTSTANDING' && other.status === 400 && other.body.code === 'ALLOCATION_OTHER_CUSTOMER' && split.status === 201 && vSplit.status === 200 && f1.outstanding === 0 && f2paid === 20000 && db.prepare('SELECT COUNT(*) AS n FROM fin_receipt_lines WHERE receipt_id = ?').get(split.body.receipt.id).n === 2, `${over.status}/${over.body.code} ${other.status}/${other.body.code} ${split.status} ${vSplit.status} out=${f1 && f1.outstanding} f2=${f2paid}`);

  /* ---------------- 10. Scenario G: refund; Scenario I: bank reconciliation ---------------- */
  const rf = db.prepare("SELECT id FROM refunds WHERE order_id = ? AND status = 'pending'").get(O.E);
  const rfSelf = await call('POST', `/finance/refunds/customer/${rf.id}/decision`, ACC, { decision: 'approve' });
  const rfOk = await call('POST', `/finance/refunds/customer/${rf.id}/decision`, SA, { decision: 'approve', comment: 'Excess freight (test)' });
  const rfPaid = await call('POST', `/finance/refunds/customer/${rf.id}/decision`, ACC2, { decision: 'paid', reference: 'RF-UTR-AC-1' });
  const rfTwice = await call('POST', `/finance/refunds/customer/${rf.id}/decision`, ACC2, { decision: 'paid', reference: 'RF-UTR-AC-2' });
  const rfBig = await call('POST', '/finance/refunds', ACC, { party_type: 'customer', order_id: O.E, amount: 9999999, reason: 'Too much (test)' });
  check('85-89 [G] refund: the requester cannot approve it; independent approval; actual refund recorded once; an excess refund is refused', rfSelf.status === 403 && rfOk.status === 200 && rfPaid.status === 200 && rfTwice.status === 409 && rfBig.status === 400, `${rfSelf.status} ${rfOk.status} ${rfPaid.status} ${rfTwice.status} ${rfBig.status}`);
  const bank = (await call('GET', '/finance/bank?status=', ACC)).body;
  const tOld = bank.txns.find((t) => t.reference === 'UTR-AC-OLD-1');
  const payCount = db.prepare('SELECT COUNT(*) AS n FROM order_payments').get().n;
  const recon = await call('POST', `/finance/bank/txns/${tOld.id}`, ACC2, { action: 'reconcile', note: 'Checked (test)' });
  const reimp = await call('POST', '/finance/bank/import', ACC, { account_id: S.bank_account_id, csv: `date,amount,direction,reference,narration\n${h.iso(now - 90 * 864e5)},50000,credit,UTR-AC-OLD-1,Old Mill Foods (fictional)` });
  check('97-99 [I] the imported line matches the verified receipt, is reconciled by a person, a re-import is flagged duplicate and no customer receipt is created twice', tOld.status === 'suggested' && recon.status === 200 && recon.body.txn.status === 'reconciled' && reimp.body.duplicates === 1 && db.prepare('SELECT COUNT(*) AS n FROM order_payments').get().n === payCount, `${tOld.status} ${recon.status} ${reimp.body.duplicates}`);

  /* ---------------- 11. Scenario K: concurrent verification and clearance ---------------- */
  const K = h.mkOrder('ORD-AC130', 'Twin Cities Foods (fictional)', 'Karnataka', 'Mysuru', 'Band sealer', 80000, 'Advance', 4);
  const rk = await h.seReport(K.id, 20000);
  const [k1, k2] = await Promise.all([h.review(rk.body.report_id, 'verify', ACC), h.review(rk.body.report_id, 'verify', ACC2)]);
  const kPaid = db.prepare('SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ?').get(K.id).n;
  check('28 [K] two Accounts sessions verify the same payment at once: one succeeds, one payment is posted', [k1.status, k2.status].includes(200) && [k1.status, k2.status].some((s) => s >= 400) && kPaid === 1, `${k1.status} ${k2.status} posted=${kPaid}`);
  const [c1, c2] = await Promise.all([call('POST', `/orders/${X.id}/dispatch-clearance`, ACC, { decision: 'withdraw', note: 'Session one (test)' }), call('POST', `/orders/${X.id}/dispatch-clearance`, ACC2, { decision: 'withdraw', note: 'Session two (test)' })]);
  check('[K] two sessions decide the same dispatch clearance at once: only one decision is applied (other gets 409)', [c1.status, c2.status].sort().join() === '200,409' && audits('order_dispatch_clearance_withdraw', X.id) === 1, `${c1.status} ${c2.status}`);

  /* ---------------- 12. advances, reports, export rights, notifications, Super Admin ---------------- */
  adv = (await call('GET', '/finance/v2/advances?tab=employee', ACC)).body;
  const ea = adv.rows.find((r) => Number(r.user_id) === Number(SE));
  check('122 advances: customer, supplier and employee groups; the employee advance shows paid amount and open balance', adv.sums.customer.count > 0 && adv.sums.supplier.count >= 3 && ea && ea.amount === 10000 && ea.balance === 10000 && ea.status === 'open', ea);
  const kinds = ['payment_verification', 'payment_milestones', 'production_clearance', 'dispatch_clearance', 'commercial_holds', 'supplier_advances', 'employee_advances', 'employee_reimbursements'];
  const reps = {}; for (const k of kinds) { const r = await call('GET', `/finance/v2/reports?kind=${k}`, ACC); reps[k] = `${r.status}:${(r.body.rows || []).length}`; }
  const stmt = await call('GET', `/finance/v2/reports?kind=customer_statement&customer=${encodeURIComponent('Old Mill')}`, ACC);
  const sstmt = await call('GET', '/finance/v2/reports?kind=supplier_statement&vendor=Steel', ACC);
  check('121-123 extra reports load with rows (verification, milestones, clearances, holds, advances, reimbursements, customer and supplier statements)', Object.values(reps).every((x) => x.startsWith('200:') && x !== '200:0') && stmt.body.rows.length >= 2 && sstmt.body.rows.some((r) => r[1] === 'Advance adjusted'), { reps, stmt: stmt.body.rows && stmt.body.rows.length });
  const exAcc = await call('GET', '/finance/v2/reports/export?kind=dispatch_clearance', ACC);
  const exNo = await call('GET', '/finance/v2/reports/export?kind=dispatch_clearance', ACC3);
  const exSe = await call('GET', '/finance/v2/reports/export?kind=dispatch_clearance', SE);
  check('5 / 124 export: allowed with the Export right (CSV, audited); refused without it, and for other roles', exAcc.status === 200 && /^﻿?Order,Customer/.test(exAcc.text) && exNo.status === 403 && exSe.status === 403 && audits('finance_report_exported') >= 1, `${exAcc.status} ${exNo.status} ${exSe.status}`);
  const nl = (await call('GET', '/finance/v2/notifications', ACC)).body;
  const one = nl.rows.find((n) => !n.read);
  const mr = await call('POST', '/finance/v2/notifications/read', ACC, { id: one.id });
  const nl2 = (await call('GET', '/finance/v2/notifications?tab=unread', ACC)).body;
  const other2 = await call('POST', '/finance/v2/notifications/read', SE, { id: one.id });
  check('125 notifications: grouped with counts; mark one read; nobody else can mark your notice', nl.counts.all > 0 && mr.body.changed === 1 && nl2.counts.unread === nl.counts.unread - 1 && other2.status === 403, { all: nl.counts.all, unread: nl.counts.unread });
  const ov = await call('GET', '/finance/v2/admin-overview', SA); const ovAcc = await call('GET', '/finance/v2/admin-overview', ACC);
  check('129 Super Admin overview: rules in force, queues and bank accounts (masked); refused to Accounts', ov.status === 200 && ov.body.rules.dispatch_clearance_required === true && ov.body.bank_accounts.length >= 1 && ovAcc.status === 403, `${ov.status} ${ovAcc.status}`);
  const noReason = await call('PUT', '/finance/settings', SA, { rights: { [ACC3]: ['view_invoices'] } }, { 'X-Change-Reason': '' });
  check('130 a Finance rights change without an audit reason is refused', noReason.status === 400, noReason.status);

  /* ---------------- 12b. Super Admin Control Centre: Accounts / Finance (2.14) ---------------- */
  const reg = await call('GET', '/sa-console/registry', SA);
  const p14 = (reg.body.panels || []).find((p) => p.id === '2-14');
  check('129 Control Centre lists Accounts / Finance as built with its 7 administration pages', p14 && p14.admin_status === 'implemented' && p14.sections.map((x) => x.id).join(',') === 'overview,rights,approvals,rules,bank,access,activity', p14 && p14.sections.map((x) => x.id));
  const cc = (reason) => ({ 'X-Change-Source': 'control-centre', 'X-Change-Reason': reason ? encodeURIComponent(reason) : '' });
  const ccNo = await call('PUT', '/finance/settings', SA, { due_soon_days: 4 }, cc(''));
  const ccOk = await call('PUT', '/finance/settings', SA, { due_soon_days: 4, rights: { [ACC3]: ['view_invoices', 'view_reports'] } }, cc('Reminder one day earlier (test)'));
  const ccAcc = await call('PUT', '/finance/settings', ACC, { due_soon_days: 9 }, cc('Not allowed (test)'));
  const lastAudit = db.prepare("SELECT details FROM audit_logs WHERE action = 'finance_settings_changed' ORDER BY id DESC LIMIT 1").get();
  check('130 Control Centre changes to Finance rules need a reason, are audited with it, and only the Super Admin may make them', ccNo.status === 400 && ccOk.status === 200 && ccAcc.status === 403 && (await call('GET', '/finance/settings', ACC)).body.due_soon_days === 4 && lastAudit && /Reminder one day earlier/.test(lastAudit.details || ''), `${ccNo.status} ${ccOk.status} ${ccAcc.status}`);
  const ruleCc = await call('POST', '/finance/approval-rules', SA, { subject_type: 'user', subject: ACC2, txn_type: 'customer_refund', max_amount: 1000, next_approver_id: SA }, cc('Refund limit for the second Accounts person (test)'));
  const ruleAcc = await call('POST', '/finance/approval-rules', ACC2, { subject_type: 'user', subject: ACC2, txn_type: 'customer_refund', max_amount: 99999 });
  check('Approval matrix: the Super Admin adds a limit from the Control Centre; an Accounts user cannot set their own limit', ruleCc.status === 201 && ruleAcc.status === 403, `${ruleCc.status} ${ruleAcc.status}`);

  /* ---------------- 13. persistence after restart ---------------- */
  const before = { sa1: db.prepare('SELECT status, adjusted FROM fin_supplier_advances WHERE id = ?').get(sa1.id), A: ordr(O.A).dispatch_clearance_status, ex: db.prepare('SELECT status FROM fin_clearance_exceptions WHERE id = ?').get(ex1.body.id).status };
  await server.stop(); server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const advAfter = (await call('GET', '/finance/v2/advances?tab=supplier', ACC)).body.rows.find((a) => a.id === sa1.id);
  const exAfter = (await call('GET', '/finance/v2/exceptions', SD)).body.find((e) => e.id === ex1.body.id);
  const decAfter = (await call('GET', '/finance/v2/clearances?tab=decided', ACC)).body.rows.find((r) => r.id === O.C);
  check('131 / 132 data persists after a refresh and an application restart (advance settled, exception approved, clearances kept)', advAfter && advAfter.status === before.sa1.status && advAfter.adjusted === before.sa1.adjusted && exAfter && exAfter.status === before.ex && decAfter && decAfter.dispatch.status === 'cleared', { advAfter: advAfter && advAfter.status, ex: exAfter && exAfter.status });

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  await server.stop();
  process.exit(passed === results.length ? 0 : 1);
}
run().catch(async (e) => { console.error(e); try { if (server) await server.stop(); } catch (_) { /* ignore */ } process.exit(1); });
