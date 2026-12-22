'use strict';

/**
 * D-E (decided by project management; reversible): "require verified advance before production".
 * Default ON. An order created while the setting is on cannot move from "Order Received" to
 * "Production & Dispatch" until Accounts has verified the advance:
 *   - with an instalment plan: the first instalment is fully covered by verified money;
 *   - without a plan: at least one verified payment exists.
 * A payment a Sales Engineer only REPORTED (not yet verified) does not count. The existing
 * order-confirmation and Stage 6A technical approval gates are unchanged and still apply.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'production-advance-gate', isolate: true });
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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function seReport(orderId, fields, uid) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  form.append('proof', new Blob([PNG], { type: 'image/png' }), 'receipt.png');
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const ITEMS = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze'];
const stageOf = (oid) => db.prepare('SELECT stage FROM orders WHERE id = ?').get(oid).stage;
let refN = 0;

async function run() {
  const SE = users.rajesh; const ADMIN = users.admin; const ACC = users.accounts;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  for (let i = 1; i <= 7; i += 1) {
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`)
      .run(`ENQ-AG-${i}`, `AG Buyer ${i}`, `AG Foods ${i}`, `98765995${String(i).padStart(2, '0')}`, `ag${i}@foods.test`, SE, Date.now());
  }
  // A price-list item, so the quotes need no approval (hand-typed approval is a separate suite).
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('AG-MACHINE','AG Machine','Packaging Machinery',500000,0,15,18,1,?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // 12 Dec 2026 (Accounts brief §49): since 5 Dec 2026 a bank / UPI payment report needs an active company bank account
  // (collections.js BANK_ACCOUNT_NOT_CONFIGURED). The approved workflow requires it, so this suite adds one fictional
  // account to its own isolated database, as the collections / order-release / instalment suites already do.
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Advance gate test account', 'Test Bank', '000011112222', 'TEST0000001', 'active', ?, ?)").run(ACC, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  async function winOrder(n) {
    const q = await json('POST', '/api/quotations', { lead_id: `ENQ-AG-${n}`, item: 'AG Machine', amount: 500000 }, SE);
    await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, SE);
    await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, SE);
    const w = await json('POST', `/api/quotations/${q.body.id}/win`, {}, SE);
    if (w.status !== 200) throw new Error(`win ${w.status} ${JSON.stringify(w.body)}`);
    return w.body.order_id;
  }
  async function confirmAndApprove(oid) {
    require('./_bootstrap').givePaymentPlan(oid); // D1 (13 Dec 2026): confirmation needs a payment plan
    await json('POST', `/api/orders/${oid}/confirm`, {}, ADMIN);
    for (const it of ITEMS) await json('PATCH', `/api/orders/${oid}/approvals/${it}`, { status: 'approved', notes: 'ok' }, ADMIN);
  }
  // 5 Dec 2026: Accounts' financial clearance is checked after the advance rule, so it is given here (fixture, _bootstrap.js).
  const toProduction = (oid) => { tb.clearFinanceForProduction(oid); return json('PATCH', `/api/orders/${oid}`, { stage: 'Production & Dispatch' }, ADMIN); };
  const accountsPay = (oid, amount) => json('POST', `/api/accounts/orders/${oid}/payments`, { type: 'advance', amount, payment_method: 'NEFT', reference_number: `UTR-AG-${++refN}`, payment_date: today() }, ACC);

  // Setting defaults to ON.
  const s0 = await json('GET', '/api/settings/production-advance-gate', null, ADMIN);
  check('the setting is ON by default', s0.status === 200 && s0.body.enabled === true, JSON.stringify(s0.body));

  // 1. No plan, no payment: blocked even with confirmation and all technical approvals.
  const a = await winOrder(1);
  await confirmAndApprove(a);
  const a1 = await toProduction(a);
  check('NEGATIVE: no verified payment -> moving to production is refused (409, "Awaiting verified advance"), stage unchanged',
    a1.status === 409 && a1.body.code === 'AWAITING_VERIFIED_ADVANCE' && /Awaiting verified advance/.test(a1.body.error) && stageOf(a) === 'Order Received', `${a1.status} ${a1.body && a1.body.code} ${stageOf(a)}`);
  const aView = await json('GET', `/api/orders/${a}`, null, ADMIN);
  check('the order shows advance_gate { required: true, satisfied: false } with the rule', aView.body.advance_gate && aView.body.advance_gate.required === true && aView.body.advance_gate.satisfied === false && /verified payment|fully verified/.test(aView.body.advance_gate.rule) /* D1: every new order has a plan, so the rule names its first instalment */, JSON.stringify(aView.body.advance_gate));

  // 2. A payment the Sales Engineer only reported (pending Accounts check) does not count.
  const rep = await seReport(a, { amount: 100000, payment_method: 'NEFT', reference_number: 'UTR-AG-SE-1', payment_date: today(), notes: 'Advance' }, SE);
  const a2 = await toProduction(a);
  check('NEGATIVE: an SE-reported payment not yet verified by Accounts still blocks production (409)', rep.status === 201 && a2.status === 409 && a2.body.code === 'AWAITING_VERIFIED_ADVANCE' && stageOf(a) === 'Order Received', `report=${rep.status} move=${a2.status}`);
  // A rejected report does not count either.
  const rej = await json('POST', `/api/collections/reports/${rep.body.report_id}/review`, { decision: 'reject', note: 'Not in bank statement' }, ACC);
  const a3 = await toProduction(a);
  check('NEGATIVE: a payment report rejected by Accounts does not count (409)', rej.status === 200 && a3.status === 409, `reject=${rej.status} move=${a3.status}`);
  // Verified by Accounts -> allowed.
  const rep2 = await seReport(a, { amount: 100000, payment_method: 'NEFT', reference_number: 'UTR-AG-SE-2', payment_date: today(), notes: 'Advance' }, SE);
  const ver = await json('POST', `/api/collections/reports/${rep2.body.report_id}/review`, { decision: 'verify', note: 'Matched' }, ACC);
  const a4 = await toProduction(a);
  check('after Accounts verifies the reported advance, the order moves to production (200)', ver.status === 200 && a4.status === 200 && stageOf(a) === 'Production & Dispatch', `verify=${ver.status} move=${a4.status} ${a4.body && a4.body.error}`);

  // 3. With a plan: the first instalment must be fully verified.
  const b = await winOrder(2);
  const plan = await json('PUT', `/api/collections/orders/${b}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: today() },
    { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }] }, SE);
  await confirmAndApprove(b);
  const b1p = await accountsPay(b, 100000);
  const b1 = await toProduction(b);
  check('NEGATIVE: with a 40/60 plan, a verified 1,00,000 against a 2,36,000 advance is not enough (409, rule names the first instalment)',
    plan.status === 200 && b1p.status === 201 && b1.status === 409 && /first instalment "Advance"/.test(b1.body.rule || ''), `plan=${plan.status} pay=${b1p.status} move=${b1.status} rule=${b1.body && b1.body.rule}`);
  const b2p = await accountsPay(b, 136000);
  const b2 = await toProduction(b);
  check('once the first instalment (2,36,000) is fully verified, production is allowed (200)', b2p.status === 201 && b2.status === 200 && stageOf(b) === 'Production & Dispatch', `pay=${b2p.status} move=${b2.status} ${b2.body && b2.body.error}`);

  // 4. The existing technical gates are unchanged: a verified advance does not skip them.
  const c = await winOrder(3);
  require('./_bootstrap').givePaymentPlan(c); // D1 (13 Dec 2026): confirmation needs a payment plan
  await json('POST', `/api/orders/${c}/confirm`, {}, ADMIN);
  await accountsPay(c, 50000);
  const c1 = await toProduction(c);
  check('the Stage 6A technical approvals are still enforced even with a verified advance (409, pending approvals, not the advance code)',
    c1.status === 409 && Array.isArray(c1.body.pending_approvals) && c1.body.pending_approvals.length > 0 && c1.body.code !== 'AWAITING_VERIFIED_ADVANCE', `${c1.status} ${c1.body && c1.body.error}`);

  // 5. The order list carries the status for the "Awaiting verified advance" label.
  const d = await winOrder(4);
  const list = await json('GET', '/api/orders', null, ADMIN);
  const rows = Array.isArray(list.body) ? list.body : (list.body && (list.body.orders || list.body.items)) || [];
  const dRow = rows.find((o) => o.id === d);
  check('GET /api/orders includes advance_gate (required, not yet satisfied) for a new order', list.status === 200 && dRow && dRow.advance_gate && dRow.advance_gate.required === true && dRow.advance_gate.satisfied === false, JSON.stringify(dRow && dRow.advance_gate));

  // 6. Only a Super Admin changes the setting; switching it off restores today's behaviour for new orders.
  const seSet = await json('PUT', '/api/settings/production-advance-gate', { enabled: false }, SE);
  check('a Sales Engineer cannot change the setting (403)', seSet.status === 403, `${seSet.status}`);
  const off = await json('PUT', '/api/settings/production-advance-gate', { enabled: false }, ADMIN);
  const e = await winOrder(5);
  await confirmAndApprove(e);
  const e1 = await toProduction(e);
  check('setting OFF: a new order goes to production without a payment, as before (200)', off.status === 200 && off.body.enabled === false && e1.status === 200, `off=${off.status} move=${e1.status} ${e1.body && e1.body.error}`);
  const on = await json('PUT', '/api/settings/production-advance-gate', { enabled: true }, ADMIN);
  const dStill = db.prepare('SELECT advance_gate FROM orders WHERE id = ?').get(d).advance_gate;
  const eStill = db.prepare('SELECT advance_gate FROM orders WHERE id = ?').get(e).advance_gate;
  check('switching the setting does not rewrite existing orders (each keeps the value it was created with)', on.status === 200 && dStill === 1 && eStill === 0, `d=${dStill} e=${eStill}`);

  // 7. An order that existed before this change (advance_gate NULL) keeps today's behaviour.
  const f = await winOrder(6);
  db.prepare('UPDATE orders SET advance_gate = NULL WHERE id = ?').run(f); // simulates an order created before the column existed
  await confirmAndApprove(f);
  const f1 = await toProduction(f);
  check('an order created before this change (advance_gate empty) is not blocked (200)', f1.status === 200, `${f1.status} ${f1.body && f1.body.error}`);

  // 8. A payment recorded on the Accounts route by a non-Accounts user waits for verification (D-A) and does not count.
  const g = await winOrder(7);
  await confirmAndApprove(g);
  const gPay = await json('POST', `/api/accounts/orders/${g}/payments`, { type: 'advance', amount: 50000, payment_method: 'NEFT', reference_number: 'UTR-AG-ADMIN', payment_date: today() }, ADMIN);
  const g1 = await toProduction(g);
  check('NEGATIVE: a payment entered by Super Admin (pending Accounts verification, 202) does not open production (409)', gPay.status === 202 && g1.status === 409 && g1.body.code === 'AWAITING_VERIFIED_ADVANCE', `pay=${gPay.status} move=${g1.status}`);

  // SE never sees cost or margin through this feature.
  const seView = await json('GET', `/api/orders/${d}`, null, SE);
  check('the advance status shown to the Sales Engineer carries no cost or margin', !/purchase_cost|margin_pct|unit_cost/.test(JSON.stringify(seView.body && seView.body.advance_gate || {})), '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
