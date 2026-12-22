'use strict';

/**
 * D2 (provisional until Accounts confirms): balance due = total payable INCLUDING GST - payments,
 * one shared calculation (services/order-balance.js). GST is counted exactly once for both order
 * kinds created by POST /quotations/:id/win:
 *   - price-line quotation: orders.amount already holds the GST-inclusive total;
 *   - amount-only quotation: orders.amount holds the typed pre-GST figure.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'order-balance-gst', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { orderPayable, balanceDue } = require('../services/order-balance');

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

async function winOrder(leadId, quoteBody, se) {
  const q = await json('POST', '/api/quotations', { lead_id: leadId, ...quoteBody }, se);
  if (q.status !== 201) throw new Error(`quote ${q.status} ${JSON.stringify(q.body)}`);
  // D-B (P17): these quotes are hand-typed on purpose (amount-only / typed price line is the scenario),
  // so they now need price approval; the Karnataka Branch Head approves through the real endpoint.
  if (q.body.approval_status === 'pending') {
    const ok = await json('POST', `/api/quotations/${q.body.id}/discount-decision`, { action: 'approved', reason: 'Hand-typed price checked' }, users.bhKA);
    if (ok.status !== 200) throw new Error(`approval ${ok.status} ${JSON.stringify(ok.body)}`);
  }
  const sent = await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  const acc = await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const won = await json('POST', `/api/quotations/${q.body.id}/win`, {}, se);
  if (won.status !== 200) throw new Error(`win ${won.status} send=${sent.status} accept=${acc.status} ${JSON.stringify(won.body)}`);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(won.body.order_id);
}

async function run() {
  const se = users.rajesh; const admin = users.admin;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  const ins = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`);
  ins.run('ENQ-OB-1', 'Price Line Buyer', 'PL Foods', '9876599401', 'pl@foods.test', se, Date.now());
  ins.run('ENQ-OB-2', 'Amount Only Buyer', 'AO Foods', '9876599402', 'ao@foods.test', se, Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the 'database is locked' start race
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const pl = await winOrder('ENQ-OB-1', { item: 'PL Machine', items: [{ item_name: 'PL Machine', quantity: 1, unit_price: 100000 }] }, se);
  const ao = await winOrder('ENQ-OB-2', { item: 'AO Machine', amount: 100000 }, se);
  check('price-line order: stored amount already includes GST (1,18,000), total_amount the same',
    Number(String(pl.amount).replace(/[^0-9.]/g, '')) === 118000 && pl.total_amount === 118000 && pl.gst_amount === 18000, `amount=${pl.amount} total=${pl.total_amount} gst=${pl.gst_amount}`);
  check('amount-only order: stored amount is the typed pre-GST 1,00,000; total_amount 1,18,000',
    Number(String(ao.amount).replace(/[^0-9.]/g, '')) === 100000 && ao.total_amount === 118000 && ao.gst_amount === 18000, `amount=${ao.amount} total=${ao.total_amount} gst=${ao.gst_amount}`);
  check('payable counts GST exactly once for both: 1,18,000 each (not 1,39,240 and not 1,00,000)', orderPayable(pl) === 118000 && orderPayable(ao) === 118000, `pl=${orderPayable(pl)} ao=${orderPayable(ao)}`);

  for (const o of [pl, ao]) {
    // D-A (P16): payments recorded by Super Admin/management now wait for a second person's check, so the
    // recording user is the Accounts user (records straight into the ledger, as this suite needs). Was:
    // const pay = await json('POST', `/api/accounts/orders/${o.id}/payments`, { amount: 50000, type: 'advance', payment_method: 'bank_transfer', reference_number: `REF-${o.id}` }, admin);
    const pay = await json('POST', `/api/accounts/orders/${o.id}/payments`, { amount: 50000, type: 'advance', payment_method: 'bank_transfer', reference_number: `REF-${o.id}` }, users.accounts);
    if (pay.status !== 201) throw new Error(`payment ${pay.status} ${JSON.stringify(pay.body)}`);
  }
  check('balance due after a 50,000 advance is 68,000 for both order kinds', balanceDue(pl) === 68000 && balanceDue(ao) === 68000, `pl=${balanceDue(pl)} ao=${balanceDue(ao)}`);
  const acc = await json('GET', '/api/accounts/orders', null, admin);
  const row = (id) => (Array.isArray(acc.body) ? acc.body : []).find((x) => x.id === id);
  check('Accounts order list shows balance 68,000 for both', acc.status === 200 && row(pl.id)?.payment?.balance === 68000 && row(ao.id)?.payment?.balance === 68000,
    `status=${acc.status} pl=${row(pl.id)?.payment?.balance} ao=${row(ao.id)?.payment?.balance}`);
  const exec = await json('GET', '/api/reports/executive', null, admin);
  check('Executive dashboard outstanding = 1,36,000 (68,000 x 2)', exec.status === 200 && exec.body.orders.total_outstanding === 136000, `status=${exec.status} outstanding=${exec.body?.orders?.total_outstanding}`);
  const accRep = await json('GET', '/api/reports/accounts', null, admin);
  check('Accounts report balance pending = 1,36,000', accRep.status === 200 && accRep.body.balance_pending === 136000, `status=${accRep.status} pending=${accRep.body?.balance_pending}`);

  // Rows without the engine's breakdown (legacy/manual).
  check('legacy row with net + GST columns: payable = net + GST', orderPayable({ net_amount: 200000, gst_amount: 36000 }) === 236000 && orderPayable({ net_amount: 200000, gst_pct: 12 }) === 224000, '');
  check('legacy row with only a stored amount: taken as recorded (no GST added, basis unknown)', orderPayable({ amount: '2,50,000' }) === 250000, '');
  check('overpayment never shows a negative balance', balanceDue({ id: 'X', total_amount: 1000 }, 1500) === 0, '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
