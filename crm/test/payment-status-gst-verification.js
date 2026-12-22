'use strict';

/**
 * P13c (decided by project management, pending later Accounts review):
 *  a. payable = GST-inclusive total from services/order-balance.js; balance = payable - payments
 *  b. payment cap = the GST-inclusive payable; overpayment refused (existing refusal)
 *  c. fully paid when balance <= 1 rupee (tolerance, residual shown as 0); partial when something is
 *     paid and balance remains; unpaid otherwise
 *  d. amount-only orders: typed amount is before GST
 *  e. legacy orders with no GST breakdown: amount as recorded, nothing added; counted separately as
 *     "GST basis unknown" (a count, never money)
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'payment-status-gst', isolate: true });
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
let refN = 0;
// D-A (P16): payments recorded by Super Admin/management now wait for a second person's check, so every
// payment here is recorded by the Accounts user (straight into the ledger). Callers still pass `admin`. Was:
// const pay = (orderId, amount, admin) => json('POST', `/api/accounts/orders/${orderId}/payments`, { amount, type: 'advance', payment_method: 'bank_transfer', reference_number: `PS-${orderId}-${++refN}` }, admin);
const pay = (orderId, amount, _formerRecorder) => json('POST', `/api/accounts/orders/${orderId}/payments`, { amount, type: 'advance', payment_method: 'bank_transfer', reference_number: `PS-${orderId}-${++refN}` }, users.accounts);

async function winOrder(leadId, quoteBody, se) {
  const q = await json('POST', '/api/quotations', { lead_id: leadId, ...quoteBody }, se);
  if (q.status !== 201) throw new Error(`quote ${q.status} ${JSON.stringify(q.body)}`);
  // D-B (P17): these quotes are hand-typed on purpose (amount-only / typed price line is the scenario),
  // so they now need price approval; the Karnataka Branch Head approves through the real endpoint.
  if (q.body.approval_status === 'pending') {
    const ok = await json('POST', `/api/quotations/${q.body.id}/discount-decision`, { action: 'approved', reason: 'Hand-typed price checked' }, users.bhKA);
    if (ok.status !== 200) throw new Error(`approval ${ok.status} ${JSON.stringify(ok.body)}`);
  }
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const won = await json('POST', `/api/quotations/${q.body.id}/win`, {}, se);
  if (won.status !== 200) throw new Error(`win ${won.status} ${JSON.stringify(won.body)}`);
  return won.body.order_id;
}

function insertDealer(id) {
  const cols = db.prepare('PRAGMA table_info(dealers)').all();
  const row = { id };
  for (const c of cols) {
    if (c.name === 'id' || !c.notnull || c.dflt_value !== null) continue;
    row[c.name] = /(_at|date)$/.test(c.name) ? Date.now() : (c.type.toUpperCase().includes('INT') || c.type.toUpperCase().includes('REAL') ? 0 : `Test ${c.name}`);
  }
  row.status = 'active';
  if (cols.some((c) => c.name === 'state')) row.state = 'Karnataka';
  if (cols.some((c) => c.name === 'name')) row.name = 'PS Test Dealer';
  const keys = Object.keys(row).filter((k) => cols.some((c) => c.name === k));
  db.prepare(`INSERT INTO dealers (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`).run(row);
}

async function run() {
  const se = users.rajesh; const admin = users.admin;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  insertDealer('DLR-PS-1');
  const ins = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,dealer_id,created_at)
    VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,'DLR-PS-1',?)`);
  ins.run('ENQ-PS-1', 'Amount Only', 'AO Co', '9876599501', 'ao@ps.test', se, Date.now());
  ins.run('ENQ-PS-2', 'Price Line', 'PL Co', '9876599502', 'pl@ps.test', se, Date.now());
  ins.run('ENQ-PS-3', 'Legacy', 'LG Co', '9876599503', 'lg@ps.test', se, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // (i) amount-only 5,00,000 + 18% GST
  const ao = await winOrder('ENQ-PS-1', { item: 'AO Machine', amount: 500000 }, se);
  const ao1 = await pay(ao, 500000, admin);
  check('(i) amount-only: paying the typed 5,00,000 leaves 90,000 and the order is partially paid (not fully paid)',
    ao1.status === 201 && ao1.body.payable_incl_gst === 590000 && ao1.body.balance === 90000 && ao1.body.status === 'partial' && ao1.body.is_fully_paid === false,
    `status=${ao1.status} payable=${ao1.body?.payable_incl_gst} balance=${ao1.body?.balance} state=${ao1.body?.status} ${ao1.body?.error || ''}`);
  // (ii) overpayment refused
  const over = await pay(ao, 90001, admin);
  check('(ii) paying 1 rupee more than the 90,000 remaining is refused (400, existing message)', over.status === 400 && /would exceed the order value/.test(over.body?.error || '') && /incl\. GST/.test(over.body?.error || ''), `status=${over.status} ${over.body?.error || ''}`);
  const ao2 = await pay(ao, 90000, admin);
  const aoRow = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(ao);
  check('(i) paying the remaining 90,000 makes it fully paid with balance 0 (stored payment_status paid)',
    ao2.status === 201 && ao2.body.balance === 0 && ao2.body.status === 'paid' && ao2.body.is_fully_paid === true && aoRow.payment_status === 'paid',
    `status=${ao2.status} balance=${ao2.body?.balance} state=${ao2.body?.status} stored=${aoRow.payment_status}`);
  const after = await pay(ao, 1, admin);
  check('(ii) any further payment on a fully paid order is refused (400)', after.status === 400, `status=${after.status}`);

  // (iii) partial + (iv) price-line order behaves the same
  const pl = await winOrder('ENQ-PS-2', { item: 'PL Machine', items: [{ item_name: 'PL Machine', quantity: 1, unit_price: 500000 }] }, se);
  const plRow = db.prepare('SELECT amount, total_amount FROM orders WHERE id = ?').get(pl);
  const pl0 = await json('GET', `/api/orders/${pl}`, null, admin);
  check('(iv) price-line order: stored amount already includes GST (5,90,000), payable 5,90,000, unpaid',
    Number(String(plRow.amount).replace(/[^0-9.]/g, '')) === 590000 && pl0.body?.payment?.payable_incl_gst === 590000 && pl0.body?.payment?.status === 'pending' && pl0.body?.payment?.is_unpaid === true,
    `amount=${plRow.amount} payable=${pl0.body?.payment?.payable_incl_gst} state=${pl0.body?.payment?.status}`);
  const pl1 = await pay(pl, 300000, admin);
  check('(iii) partial: 3,00,000 of 5,90,000 paid -> partial, balance 2,90,000', pl1.status === 201 && pl1.body.status === 'partial' && pl1.body.is_partially_paid === true && pl1.body.balance === 290000, `state=${pl1.body?.status} balance=${pl1.body?.balance}`);
  const plOver = await pay(pl, 290001, admin);
  check('(ii)/(iv) price-line overpayment refused too (400)', plOver.status === 400, `status=${plOver.status}`);
  // Rounding tolerance: leave 0.50 unpaid -> fully paid, balance shown 0.
  const pl2 = await pay(pl, 289999.5, admin);
  check('(c) 1-rupee tolerance: 0.50 left unpaid counts as fully paid and is shown as balance 0', pl2.status === 201 && pl2.body.status === 'paid' && pl2.body.balance === 0, `status=${pl2.status} state=${pl2.body?.status} balance=${pl2.body?.balance}`);

  // (v) legacy order with no GST breakdown: as recorded, counted as "GST basis unknown"
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-PS-LEGACY','ENQ-PS-3','Legacy Machine','2,00,000','Order Received',?)").run(Date.now());
  const lg0 = await json('GET', '/api/orders/ORD-PS-LEGACY', null, admin);
  check('(v) legacy order: payable = amount as recorded (2,00,000), nothing added, basis "as_recorded"',
    lg0.body?.payment?.payable_incl_gst === 200000 && lg0.body?.payment?.balance === 200000 && lg0.body?.payment?.gst_basis === 'as_recorded', JSON.stringify(lg0.body?.payment && { p: lg0.body.payment.payable_incl_gst, b: lg0.body.payment.balance, g: lg0.body.payment.gst_basis }));
  const lgOver = await pay('ORD-PS-LEGACY', 200001, admin);
  const lg1 = await pay('ORD-PS-LEGACY', 200000, admin);
  const lgStored = db.prepare("SELECT amount, total_amount, net_amount FROM orders WHERE id = 'ORD-PS-LEGACY'").get();
  check('(v) legacy order behaves as before: cap at 2,00,000, fully paid at 2,00,000, stored data untouched',
    lgOver.status === 400 && lg1.status === 201 && lg1.body.status === 'paid' && lg1.body.balance === 0 && lgStored.amount === '2,00,000' && lgStored.total_amount === null && lgStored.net_amount === null,
    `over=${lgOver.status} pay=${lg1.status} state=${lg1.body?.status} stored=${JSON.stringify(lgStored)}`);
  const overview = await json('GET', '/api/accounts/overview', null, admin);
  const accRep = await json('GET', '/api/reports/accounts', null, admin);
  check('(v) "GST basis unknown" count = 1 in the accounts overview and the accounts report, separate from money totals',
    overview.body?.gst_basis_unknown_count === 1 && accRep.body?.gst_basis_unknown_count === 1, `overview=${overview.body?.gst_basis_unknown_count} report=${accRep.body?.gst_basis_unknown_count}`);

  // (vi) all views agree with the accounts list. Leave one balance open: a new amount-only order with a part payment.
  const open = await winOrder('ENQ-PS-3', { item: 'Open Machine', amount: 100000 }, se);
  await pay(open, 40000, admin);
  const list = await json('GET', '/api/accounts/orders', null, admin);
  const balances = Object.fromEntries((list.body || []).map((o) => [o.id, o.payment.balance]));
  const listTotal = Object.values(balances).reduce((s, b) => s + b, 0);
  const exec = await json('GET', '/api/reports/executive', null, admin);
  const accRep2 = await json('GET', '/api/reports/accounts', null, admin);
  const ov2 = await json('GET', '/api/accounts/overview', null, admin);
  const dealerOrders = await json('GET', '/api/dealers/DLR-PS-1/orders', null, admin);
  const dealerBal = Object.fromEntries((Array.isArray(dealerOrders.body) ? dealerOrders.body : []).map((o) => [o.id, o.balance_due]));
  const dealerRep = await json('GET', '/api/reports/dealers', null, admin);
  check('(vi) accounts list: open order 1,18,000 - 40,000 = 78,000; settled orders 0', balances[open] === 78000 && balances[ao] === 0 && balances[pl] === 0 && balances['ORD-PS-LEGACY'] === 0, JSON.stringify(balances));
  check('(vi) executive dashboard, accounts report and accounts overview show the same total balance as the accounts list',
    exec.body?.orders?.total_outstanding === listTotal && accRep2.body?.balance_pending === listTotal && ov2.body?.balance_pending === listTotal,
    `list=${listTotal} exec=${exec.body?.orders?.total_outstanding} accRep=${accRep2.body?.balance_pending} overview=${ov2.body?.balance_pending}`);
  check('(vi) dealer order view and dealer report show the same balances', dealerOrders.status === 200 && Object.keys(balances).every((id) => dealerBal[id] === balances[id]) && dealerRep.body?.total_balance === listTotal,
    `dealer=${JSON.stringify(dealerBal)} dealerReport=${dealerRep.body?.total_balance} status=${dealerOrders.status}`);
  check('(vi) paid counts agree: accounts report fully paid 3, partially paid 1; executive the same',
    accRep2.body?.fully_paid_count === 3 && accRep2.body?.partially_paid_count === 1 && exec.body?.orders?.fully_paid_count === 3 && exec.body?.orders?.partially_paid_count === 1,
    `acc=${accRep2.body?.fully_paid_count}/${accRep2.body?.partially_paid_count} exec=${exec.body?.orders?.fully_paid_count}/${exec.body?.orders?.partially_paid_count}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
