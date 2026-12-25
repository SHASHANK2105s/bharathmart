'use strict';

/**
 * AMC and spare-part requests from the salesman, routed to the panels of the customer's state (1 Dec 2026, owner).
 * Isolated DB / server:
 *   1. A Sales Engineer raises an AMC request on a machine he sold (Karnataka): the Karnataka AMC Coordinator is
 *      notified, the Tamil Nadu one is not; a second open request for the same machine is refused.
 *   2. It appears in the AMC Desk's "New AMC requests" queue with the requested terms.
 *   3. The salesman cannot create the contract; the coordinator prepares it (no contract yet, the Karnataka Service
 *      Manager is asked to approve); the coordinator cannot approve; the Tamil Nadu manager cannot; the Karnataka one
 *      approves; the customer's acceptance is needed (how + reference); then the contract is active with its visits
 *      and billing instalments, the request "converted", the salesman notified; a second acceptance is refused
 *      (owner decision D8, 21 Dec 2026).
 *   4. The coordinator can decline another request with a reason; the salesman is told.
 *   5. A spare-part request rings Purchase & Stores and the Karnataka Service Manager (not the Tamil Nadu one) and
 *      keeps the customer's state.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-spares-requests', isolate: true });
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
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ?').all(uid, type);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SE = users.rajesh;
  db.prepare("UPDATE users SET tier = 'sales_engineer', state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(SE);
  db.prepare("UPDATE users SET is_active = 0 WHERE tier IN ('amc_coordinator', 'service_manager', 'purchase_stores')").run();
  const mk = (name, tier, state, scope) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, ?, ?, 1, 0, ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@req.test`, tier, scope, state, state, now).lastInsertRowid;
  const COORD_KA = mk('AMC Coord KA', 'amc_coordinator', 'Karnataka', 'all_india'); const COORD_TN = mk('AMC Coord TN', 'amc_coordinator', 'Tamil Nadu', 'all_india');
  const SM_KA = mk('Service Mgr KA', 'service_manager', 'Karnataka', 'state_wise'); const SM_TN = mk('Service Mgr TN', 'service_manager', 'Tamil Nadu', 'state_wise');
  const STORES = mk('Stores Head', 'purchase_stores', 'Karnataka', 'all_india');
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)");
  L.run('ENQ-RQ-1', 'Buyer One', 'RQ Foods', '9876500101', SE, now); L.run('ENQ-RQ-2', 'Buyer Two', 'RQ Spices', '9876500102', SE, now);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES (?,?,?,?, 'Installed', ?, ?)");
  O.run('ORD-RQ-1', 'ENQ-RQ-1', 'Pouch Packing Machine', '590000', now - 90 * 864e5, 590000); O.run('ORD-RQ-2', 'ENQ-RQ-2', 'Filling Machine', '410000', now - 60 * 864e5, 410000);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-RQ-1', 'Sealing jaw heater', 'SJH-1', 'pcs', 5, 1, ?)").run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  let r = await api('POST', '/amc/requests', { order_id: 'ORD-RQ-1', coverage: 'comprehensive', visits_per_year: 4, duration_months: 12, amc_value: 60000, notes: 'Quarterly visits please' }, SE);
  const id1 = r.body && r.body.id;
  check('1 the salesman raises an AMC request (AMR-…) for a machine he sold', r.status === 201 && /^AMR-/.test(id1 || ''), `${r.status} ${JSON.stringify(r.body).slice(0, 140)}`);
  check('1b the Karnataka AMC Coordinator is notified, the Tamil Nadu one is not', bells(COORD_KA, 'amc_request_new').length === 1 && bells(COORD_TN, 'amc_request_new').length === 0);
  const dup = await api('POST', '/amc/requests', { order_id: 'ORD-RQ-1' }, SE);
  check('1c a second open request for the same machine is refused', dup.status === 409, `${dup.status}`);
  const desk = await api('GET', '/service-panel/amc?queue=requests', null, COORD_KA);
  const item = ((desk.body && desk.body.items) || []).find((x) => x.id === id1);
  check('2 it is in the AMC Desk "New AMC requests" with the requested terms', desk.status === 200 && item && item.kind === 'salesman' && item.coverage === 'comprehensive' && item.visits_per_year === 4, `${desk.status} ${JSON.stringify(item || {}).slice(0, 160)}`);
  const no = await api('POST', `/amc/requests/${id1}/convert`, { start_date: '2026-12-05' }, SE);
  check('3 the salesman cannot create the contract himself from the request', no.status === 403, `${no.status}`);
  const prep = await api('POST', `/amc/requests/${id1}/convert`, { start_date: '2026-12-05', billing: 'quarterly' }, COORD_KA);
  const det = await api('GET', `/amc/requests/${id1}/details`, null, COORD_KA);
  check('3a the coordinator prepares it: no contract yet, the KA Service Manager is asked to approve; customer/machine details filled automatically',
    prep.status === 202 && prep.body.stage === 'prepared' && !db.prepare("SELECT id FROM amc WHERE order_id = 'ORD-RQ-1'").get() && bells(SM_KA, 'amc_contract_approval').length === 1 && bells(SM_TN, 'amc_contract_approval').length === 0
      && det.status === 200 && det.body.snapshot.customer.company === 'RQ Foods' && det.body.snapshot.machine.order_id === 'ORD-RQ-1' && 'installation' in det.body.snapshot && 'warranty' in det.body.snapshot,
    `${prep.status} ${JSON.stringify(prep.body).slice(0, 160)} det=${det.status}`);
  const early = await api('POST', `/amc/requests/${id1}/accept`, { how: 'email', reference: 'mail 5 Dec' }, COORD_KA);
  const selfAp = await api('POST', `/amc/requests/${id1}/approve`, {}, COORD_KA);
  const tnAp = await api('POST', `/amc/requests/${id1}/approve`, {}, SM_TN);
  check('3a2 no activation before approval; the coordinator and the other state\'s manager cannot approve', early.status === 409 && selfAp.status === 403 && tnAp.status === 403, `${early.status} ${selfAp.status} ${tnAp.status}`);
  const ap = await api('POST', `/amc/requests/${id1}/approve`, { decision: 'approve' }, SM_KA);
  const noHow = await api('POST', `/amc/requests/${id1}/accept`, { reference: 'x' }, COORD_KA);
  const seAcc = await api('POST', `/amc/requests/${id1}/accept`, { how: 'email', reference: 'mail 5 Dec' }, SE);
  check('3a3 approved by the KA manager; the acceptance needs how + reference and the AMC desk', ap.status === 200 && ap.body.stage === 'approved' && noHow.status === 400 && seAcc.status === 403 && !db.prepare("SELECT id FROM amc WHERE order_id = 'ORD-RQ-1'").get(), `${ap.status} ${noHow.status} ${seAcc.status}`);
  const conv = await api('POST', `/amc/requests/${id1}/accept`, { how: 'signed_copy', reference: 'AMC-SIGN-77' }, COORD_KA);
  const again = await api('POST', `/amc/requests/${id1}/accept`, { how: 'signed_copy', reference: 'AMC-SIGN-77' }, COORD_KA);
  const amc = conv.body && conv.body.amc_id ? db.prepare('SELECT * FROM amc WHERE id = ?').get(conv.body.amc_id) : null;
  check('3b after the customer accepts, the contract is active (order, 4 visits a year, 4 quarterly bills, visits planned, acceptance kept); a second acceptance is refused',
    conv.status === 200 && amc && amc.order_id === 'ORD-RQ-1' && Number(amc.visits_per_year) === 4 && amc.status === 'active' && conv.body.billing_instalments === 4 && conv.body.visits_planned > 0
      && amc.accepted_ref === 'AMC-SIGN-77' && Number(amc.approved_by) === SM_KA && again.status === 409 && db.prepare("SELECT COUNT(*) n FROM amc WHERE order_id = 'ORD-RQ-1'").get().n === 1, `${conv.status} ${JSON.stringify(conv.body).slice(0, 140)}`);
  check('3c the request is "converted" and the salesman is notified', db.prepare('SELECT status FROM amc_requests WHERE id = ?').get(id1).status === 'converted' && bells(SE, 'amc_request_done').length === 1);
  const mine = await api('GET', '/amc/requests/mine', null, SE);
  check('3d the salesman\'s list shows the contract number', mine.status === 200 && mine.body.requests.some((x) => x.id === id1 && x.amc_id === conv.body.amc_id));
  const r2 = await api('POST', '/amc/requests', { order_id: 'ORD-RQ-2', visits_per_year: 2 }, SE);
  const dec0 = await api('POST', `/amc/requests/${r2.body.id}/decline`, { note: '' }, COORD_KA);
  const dec = await api('POST', `/amc/requests/${r2.body.id}/decline`, { note: 'Machine is under warranty until March' }, COORD_KA);
  check('4 declining needs a reason; then the request is declined and the salesman told', dec0.status === 400 && dec.status === 200 && db.prepare('SELECT status FROM amc_requests WHERE id = ?').get(r2.body.id).status === 'declined' && bells(SE, 'amc_request_done').length === 2, `${dec0.status} ${dec.status}`);

  const sp = await api('POST', '/spares/requests', { order_id: 'ORD-RQ-1', part_id: 'SP-RQ-1', qty: 2, notes: 'machine stopped' }, SE);
  const spId = sp.body && sp.body.id;
  check('5 the salesman raises a spare-part request', sp.status === 201 && spId, `${sp.status} ${JSON.stringify(sp.body).slice(0, 120)}`);
  check('5b Purchase & Stores and the Karnataka Service Manager are notified, the Tamil Nadu one is not', bells(STORES, 'spare_request_new').length === 1 && bells(SM_KA, 'spare_request_new').length === 1 && bells(SM_TN, 'spare_request_new').length === 0);
  check('5c the request keeps the customer\'s state', db.prepare('SELECT customer_state FROM spare_part_requests WHERE id = ?').get(spId).customer_state === 'Karnataka');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
