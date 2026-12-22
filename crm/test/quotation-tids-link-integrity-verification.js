// Isolated API checks that a quotation can only inherit TIDS from its own lead.
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-tids-link-integrity', isolate: true });
const { db, users } = tb.initIsolatedDb();
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const quotations = require('../routes/quotations');
const machines = require('../routes/machines');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/quotations', quotations);
app.use('/api/machines', machines);
const server = app.listen(0, '127.0.0.1');
const listening = new Promise((resolve) => server.once('listening', resolve));
const results = [];
function check(name, pass, actual) {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name}${actual === undefined ? '' : ` — ${actual}`}`);
}
function token(id) {
  const user = db.prepare('SELECT id,email,name,role,tier,access_scope,state,branch FROM users WHERE id=?').get(id);
  return jwt.sign(user, tb.TEST_JWT_SECRET);
}
async function request(body, actor = users.rajesh) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/quotations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `tp_token=${token(actor)}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
async function machineRequest(body, actor = users.rajesh) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/machines`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `tp_token=${token(actor)}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; }
  catch (_) { return { status: res.status, data: { error: text.slice(0, 400) } }; }
}

(async () => {
  try {
    await listening;
    const now = Date.now();
    const addLead = db.prepare(`INSERT INTO leads (id,name,state,branch,status,owner_id,created_at) VALUES (?,?,?,?,'new',?,?)`);
    addLead.run('ENQ-TIDS-A', 'Quotation Customer A', 'Karnataka', 'Karnataka', users.rajesh, now);
    addLead.run('ENQ-TIDS-B', 'Quotation Customer B', 'Karnataka', 'Karnataka', users.rajesh, now);
    addLead.run('ENQ-TIDS-PEER', 'Peer Customer', 'Tamil Nadu', 'Tamil Nadu', users.priya, now);
    const addTids = db.prepare(`INSERT INTO technical_data (lead_id,technical_input,status,created_at,updated_at,updated_by) VALUES (?,?,'completed',?,?,?)`);
    const tidsA = Number(addTids.run('ENQ-TIDS-A', 'Machine A', now, now, users.rajesh).lastInsertRowid);
    const tidsB = Number(addTids.run('ENQ-TIDS-B', 'Machine B', now, now, users.rajesh).lastInsertRowid);
    db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-LINK-A','ENQ-TIDS-A','Machine A','10000','Order Received',?)").run(now);
    const baseline = db.prepare('SELECT COUNT(*) AS n FROM quotations').get().n;

    const mismatch = await request({ lead_id: 'ENQ-TIDS-A', technical_data_id: tidsB, item: 'Machine A', amount: '10000' });
    check('TIDS from a different visible customer is rejected', mismatch.status === 400 && /belong to the quotation lead/i.test(mismatch.data.error), mismatch.status);
    check('Rejected cross-customer TIDS request writes no quote', db.prepare('SELECT COUNT(*) AS n FROM quotations').get().n === baseline);
    const missing = await request({ lead_id: 'ENQ-TIDS-A', technical_data_id: 987654, item: 'Machine A', amount: '10000' });
    check('Missing TIDS returns 404 instead of a database error', missing.status === 404, missing.status);
    const malformed = await request({ lead_id: 'ENQ-TIDS-A', technical_data_id: '1abc', item: 'Machine A', amount: '10000' });
    check('Malformed TIDS ID is rejected as validation error', malformed.status === 400, malformed.status);
    const unauthorized = await request({ lead_id: 'ENQ-TIDS-PEER', technical_data_id: tidsA, item: 'Machine A', amount: '10000' });
    check('Peer lead remains denied before TIDS linkage is processed', unauthorized.status === 403, unauthorized.status);
    const valid = await request({ lead_id: 'ENQ-TIDS-A', technical_data_id: tidsA, item: 'Machine A', amount: '10000' });
    const saved = valid.data.id && db.prepare('SELECT lead_id,technical_data_id FROM quotations WHERE id=?').get(valid.data.id);
    check('Matching lead/TIDS quote persists with both relationship keys', valid.status === 201 && saved && saved.lead_id === 'ENQ-TIDS-A' && saved.technical_data_id === tidsA, valid.status);
    const machineBaseline = db.prepare('SELECT COUNT(*) AS n FROM machines').get().n;
    const linkedMachine = await machineRequest({ model_name: 'Linked Machine', serial_number: 'LINK-ORDER-001', order_id: 'ORD-LINK-A' });
    const persistedMachine = linkedMachine.data.id && db.prepare('SELECT customer_lead_id,order_id FROM machines WHERE id=?').get(linkedMachine.data.id);
    check('Machine created from order inherits its customer link', linkedMachine.status === 201 && persistedMachine && persistedMachine.customer_lead_id === 'ENQ-TIDS-A' && persistedMachine.order_id === 'ORD-LINK-A', `${linkedMachine.status} ${linkedMachine.data.error || ''}`);
    const mismatchMachine = await machineRequest({ model_name: 'Wrong Customer Machine', serial_number: 'LINK-ORDER-002', order_id: 'ORD-LINK-A', customer_lead_id: 'ENQ-TIDS-B' });
    check('Machine cannot link an order to a different customer', mismatchMachine.status === 400 && db.prepare('SELECT COUNT(*) AS n FROM machines').get().n === machineBaseline + 1, mismatchMachine.status);
    const missingOrderMachine = await machineRequest({ model_name: 'Orphan Machine', serial_number: 'LINK-ORDER-003', order_id: 'ORD-LINK-MISSING' });
    check('Missing originating order is rejected without creating machine', missingOrderMachine.status === 404 && db.prepare('SELECT COUNT(*) AS n FROM machines').get().n === machineBaseline + 1, missingOrderMachine.status);
    check('Fixture database has no FK violations', db.pragma('foreign_key_check').length === 0);
  } catch (err) {
    console.error(err.stack || err);
    results.push(false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    const passed = results.filter(Boolean).length;
    console.log(`Summary: ${passed}/${results.length} passed`);
    process.exitCode = passed === results.length ? 0 : 1;
  }
})();
