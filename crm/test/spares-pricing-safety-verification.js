// Isolated API verification for inventory-only spare requisitions and pricing safety.
const tb = require('./_bootstrap');
tb.setup({ name: 'spares-pricing-safety-verification', isolate: true });
const { db, users } = tb.initIsolatedDb();
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const spares = require('../routes/spares');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/spares', spares);
const server = app.listen(0, '127.0.0.1');
const listening = new Promise((resolve) => server.once('listening', resolve));
const results = [];
function check(name, pass, details = '') {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name}${details ? ` — ${details}` : ''}`);
}
function token(id) {
  const user = db.prepare('SELECT id,email,name,role,tier,access_scope,state,branch FROM users WHERE id=?').get(id);
  return jwt.sign(user, tb.TEST_JWT_SECRET);
}
async function request(method, url, body, actor = users.admin) {
  const headers = {};
  if (actor) headers.cookie = `tp_token=${token(actor)}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

(async () => {
  try {
    await listening;
    const created = await request('POST', '/api/spares/parts', { name: 'Test sensor', sku: 'SENSOR-1', stock_qty: 8 });
    const partId = created.data.id;
    check('Part creation accepts inventory fields without a price', created.status === 201 && !!partId);
    const partStored = db.prepare('SELECT unit_price,supplier_cost FROM spare_parts WHERE id=?').get(partId);
    check('New part commercial values remain NULL', !!partStored && partStored.unit_price === null && partStored.supplier_cost === null);
    const pricing = await request('POST', '/api/spares/parts', { name: 'Priced sensor', unit_price: 2500, gst_pct: 18 });
    check('Part creation rejects unconfigured price and tax inputs', pricing.status === 409 && pricing.data.code === 'SPARE_PRICING_POLICY_UNCONFIGURED');
    const catalog = await request('GET', '/api/spares/parts');
    check('Catalog response omits commercial fields', catalog.status === 200 && !('unit_price' in catalog.data[0]) && !('supplier_cost' in catalog.data[0]));

    const now = Date.now();
    const addLead = db.prepare(`INSERT INTO leads (id,name,state,branch,status,owner_id,created_at) VALUES (?,?,?,?,'new',?,?)`);
    addLead.run('ENQ-SPARE-A', 'Own Customer A', 'Karnataka', 'Karnataka', users.rajesh, now);
    addLead.run('ENQ-SPARE-B', 'Own Customer B', 'Karnataka', 'Karnataka', users.rajesh, now);
    addLead.run('ENQ-SPARE-PEER', 'Peer Customer', 'Tamil Nadu', 'Tamil Nadu', users.priya, now);
    const addMachine = db.prepare(`INSERT INTO machines (id,model_name,customer_lead_id,created_at,updated_at) VALUES (?,?,?, ?, ?)`);
    addMachine.run('MCH-SPARE-A', 'Machine A', 'ENQ-SPARE-A', now, now);
    addMachine.run('MCH-SPARE-B', 'Machine B', 'ENQ-SPARE-B', now, now);
    addMachine.run('MCH-SPARE-PEER', 'Peer Machine', 'ENQ-SPARE-PEER', now, now);
    const addComplaint = db.prepare(`INSERT INTO service_complaints (id,name,state,complaint,lead_id,machine_id,logged_by,created_at) VALUES (?,?,?,?,?,?,?,?)`);
    addComplaint.run('SC-SPARE-A', 'Own Customer A', 'Karnataka', 'Service A', 'ENQ-SPARE-A', 'MCH-SPARE-A', users.rajesh, now);
    addComplaint.run('SC-SPARE-B', 'Own Customer B', 'Karnataka', 'Service B', 'ENQ-SPARE-B', 'MCH-SPARE-B', users.rajesh, now);
    addComplaint.run('SC-SPARE-PEER', 'Peer Customer', 'Tamil Nadu', 'Peer Service', 'ENQ-SPARE-PEER', 'MCH-SPARE-PEER', users.priya, now);
    const addVisit = db.prepare(`INSERT INTO service_visits (id,service_complaint_id,lead_id,machine_id,scheduled_date,owner_id,status,created_at) VALUES (?,?,?,?,?,?,?,?)`);
    addVisit.run('SV-SPARE-A', 'SC-SPARE-A', 'ENQ-SPARE-A', 'MCH-SPARE-A', '2026-10-14', users.rajesh, 'upcoming', now);
    addVisit.run('SV-SPARE-B', 'SC-SPARE-B', 'ENQ-SPARE-B', 'MCH-SPARE-B', '2026-10-14', users.rajesh, 'upcoming', now);
    db.prepare(`INSERT INTO orders (id,lead_id,item,amount,order_date) VALUES ('ORD-SPARE-A','ENQ-SPARE-A','Machine A','1000',?)`).run(now);
    check('Linked workflow fixtures satisfy database foreign keys', db.pragma('foreign_key_check').length === 0);

    const req = await request('POST', '/api/spares/requests', { part_id: partId, qty: 2, notes: 'For service visit' }, users.rajesh);
    const stored = db.prepare('SELECT unit_price,total_amount,is_billable,qty FROM spare_part_requests WHERE id=?').get(req.data.id);
    check('Sales Engineer can create an inventory requisition', req.status === 201 && !!req.data.id);
    check('Request persists as non-billable with no invented price', !!stored && stored.qty === 2 && stored.is_billable === 0 && stored.unit_price === null && stored.total_amount === null);
    check('Request response exposes blocked billing state without amounts', req.data.billing_status === 'unavailable_pending_approved_policy' && !('unit_price' in req.data) && !('total_amount' in req.data));
    const linkedValid = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-SPARE-A', service_visit_id: 'SV-SPARE-A', machine_id: 'MCH-SPARE-A',
    }, users.rajesh);
    check('Matching complaint, visit, customer, and machine links are accepted', linkedValid.status === 201 && linkedValid.data.lead_id === undefined && linkedValid.data.service_complaint_id === 'SC-SPARE-A' && linkedValid.data.machine_id === 'MCH-SPARE-A');
    const beforeInvalidLinks = db.prepare('SELECT COUNT(*) AS n FROM spare_part_requests').get().n;
    const mismatchedVisit = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-SPARE-A', service_visit_id: 'SV-SPARE-B',
    }, users.rajesh);
    check('Individually visible but cross-customer complaint/visit links are rejected', mismatchedVisit.status === 400);
    const mismatchedMachine = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-SPARE-A', machine_id: 'MCH-SPARE-B',
    }, users.rajesh);
    check('Machine cannot be substituted across visible customer records', mismatchedMachine.status === 400);
    const mismatchedOrder = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-SPARE-B', order_id: 'ORD-SPARE-A',
    }, users.rajesh);
    check('Order and complaint must refer to the same customer', mismatchedOrder.status === 400);
    const peerComplaint = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-SPARE-PEER',
    }, users.rajesh);
    check('Peer customer complaint reference is denied', peerComplaint.status === 403);
    const peerOrder = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, order_id: 'ORD-SPARE-A',
    }, users.priya);
    check('Peer salesperson cannot use another owner’s order reference', peerOrder.status === 403);
    const missingComplaint = await request('POST', '/api/spares/requests', {
      part_id: partId, qty: 1, service_complaint_id: 'SC-MISSING',
    }, users.rajesh);
    check('Missing complaint returns 404 without a partial requisition', missingComplaint.status === 404 && db.prepare('SELECT COUNT(*) AS n FROM spare_part_requests').get().n === beforeInvalidLinks);
    const own = await request('GET', '/api/spares/requests', undefined, users.rajesh);
    check('Requester can read own request without legacy financial data', own.status === 200 && own.data.some((r) => r.id === req.data.id && !('unit_price' in r) && !('total_amount' in r)));
    const [dispatchOne, dispatchRetry] = await Promise.all([
      request('PATCH', `/api/spares/requests/${req.data.id}`, { status: 'dispatched' }),
      request('PATCH', `/api/spares/requests/${req.data.id}`, { status: 'dispatched' }),
    ]);
    const stockAfterDispatch = db.prepare('SELECT stock_qty FROM spare_parts WHERE id=?').get(partId).stock_qty;
    check('Concurrent dispatch retries both resolve successfully', dispatchOne.status === 200 && dispatchRetry.status === 200);
    check('Concurrent dispatch deducts stock exactly once', stockAfterDispatch === 6);
    const changeDispatched = await request('PATCH', `/api/spares/requests/${req.data.id}`, { status: 'rejected' });
    check('Dispatched request cannot be changed to a second terminal decision', changeDispatched.status === 409 && db.prepare('SELECT status FROM spare_part_requests WHERE id=?').get(req.data.id).status === 'dispatched');
    const tampered = await request('POST', '/api/spares/requests', { part_id: partId, qty: 1, unit_price: 0.01, currency: 'INR' }, users.rajesh);
    check('Client price/currency tampering is rejected', tampered.status === 409);
    const billable = await request('POST', '/api/spares/requests', { part_id: partId, qty: 1, is_billable: true }, users.rajesh);
    check('Client cannot mark a request billable', billable.status === 409);
    const invalidQty = await request('POST', '/api/spares/requests', { part_id: partId, qty: 1.5 }, users.rajesh);
    check('Fractional quantity is rejected', invalidQty.status === 400);
    const noAuth = await request('GET', '/api/spares/parts', undefined, null);
    check('Unauthenticated catalog request is denied', noAuth.status === 401);
    const rowsBeforeReplay = db.prepare('SELECT COUNT(*) AS n FROM spare_part_requests').get().n;
    const invalids = await Promise.all([
      request('POST', '/api/spares/requests', { part_id: partId, qty: 0 }, users.rajesh),
      request('POST', '/api/spares/requests', { part_id: partId, qty: '2junk' }, users.rajesh),
    ]);
    check('Zero and malformed quantities are rejected', invalids.every((r) => r.status === 400));
    check('Rejected requests do not write rows', db.prepare('SELECT COUNT(*) AS n FROM spare_part_requests').get().n === rowsBeforeReplay);
  } catch (err) {
    console.error(err.stack || err);
    results.push({ name: 'unexpected suite error', pass: false });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    const passed = results.filter((r) => r.pass).length;
    console.log(`Summary: ${passed}/${results.length} passed`);
    process.exitCode = passed === results.length ? 0 : 1;
  }
})();
