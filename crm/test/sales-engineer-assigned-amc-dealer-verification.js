const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const http = require('node:http');

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-assigned-amc-dealer', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const amcRoutes = require('../routes/amc');
const dealerRoutes = require('../routes/dealers');

const results = [];
let server;
let baseUrl;

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` — ${detail}` : ''}`);
}

function token(userId) {
  const user = db.prepare(`
    SELECT id, name, email, role, tier, access_scope, state, branch, branch_id
    FROM users WHERE id = ?
  `).get(userId);
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

async function request(userId, method, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Cookie: `tp_token=${token(userId)}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}

function createLead(id, ownerId) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO leads (id, name, phone, source, product, state, branch, status, owner_id, sla_hours, assigned_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, `Customer ${id}`, '9000000022', 'Website', 'Processing Machine', 'Karnataka', 'Karnataka', 'assigned', ownerId, 1, now, now);
}

function createDealer(id, assignedRepId) {
  db.prepare(`
    INSERT INTO dealers (
      id, name, type, contact_person, phone, email, state, branch, gst_number, address,
      status, notes, assigned_products, assigned_sales_rep_id, commission_rate, credit_limit,
      payment_terms, agreement_start_date, agreement_end_date, created_by, created_at
    ) VALUES (?, ?, 'dealer', 'Partner Contact', '9000000033', 'partner@example.invalid', 'Karnataka',
      'Bangalore Branch', '29ABCDE1234F1Z5', 'Partner Street', 'active', 'internal note',
      'Processing Machine', ?, 7.5, 250000, '60 days net', ?, ?, ?, ?)
  `).run(id, `Assigned Partner ${id}`, assignedRepId, Date.now(), Date.now() + 86400000, users.admin, Date.now());
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;

  createLead('SE-AMC-OWN', users.seKA);
  createLead('SE-AMC-OTHER', users.seTN);
  db.prepare('INSERT INTO orders (id, lead_id, order_date) VALUES (?, ?, ?)').run('SE-AMC-ORDER-OWN', 'SE-AMC-OWN', Date.now());
  db.prepare('INSERT INTO orders (id, lead_id, order_date) VALUES (?, ?, ?)').run('SE-AMC-ORDER-OTHER', 'SE-AMC-OTHER', Date.now());
  db.prepare(`
    INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('SE-AMC-OWN', 'SE-AMC-ORDER-OWN', 'SE-AMC-OWN', 'Processing Machine', Date.now(), Date.now() + 365 * 86400000);
  db.prepare(`
    INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('SE-AMC-OTHER', 'SE-AMC-ORDER-OTHER', 'SE-AMC-OTHER', 'Processing Machine', Date.now(), Date.now() + 365 * 86400000);

  createDealer('SE-DEALER-OWN', users.seKA);
  createDealer('SE-DEALER-OTHER', users.seTN);
  createDealer('SE-DEALER-UNASSIGNED', null);
  const file = db.prepare(`
    INSERT INTO amc_files (amc_id, original_name, file_path, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('SE-AMC-OWN', 'agreement.pdf', 'agreement.pdf', users.admin, Date.now());

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/amc', amcRoutes);
  app.use('/api/dealers', dealerRoutes);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const amcList = await request(users.seKA, 'GET', '/api/amc');
  check(
    'AMC list contains only the Sales Engineer’s own customer contracts',
    amcList.status === 200 && amcList.data.length === 1 && amcList.data[0].id === 'SE-AMC-OWN',
    `HTTP ${amcList.status}; IDs=${JSON.stringify(amcList.data.map((row) => row.id))}`
  );

  const dealerList = await request(users.seKA, 'GET', '/api/dealers');
  check(
    'Dealer list contains only explicitly assigned records',
    dealerList.status === 200 && dealerList.data.length === 1 && dealerList.data[0].id === 'SE-DEALER-OWN',
    `HTTP ${dealerList.status}; IDs=${JSON.stringify(dealerList.data.map((row) => row.id))}`
  );
  const listedDealer = dealerList.data[0] || {};
  check(
    'Dealer list omits financial and internal fields',
    !('commission_rate' in listedDealer) && !('credit_limit' in listedDealer)
      && !('payment_terms' in listedDealer) && !('gst_number' in listedDealer)
      && !('notes' in listedDealer) && !('metrics' in listedDealer),
    JSON.stringify(Object.keys(listedDealer))
  );

  const dealerDetail = await request(users.seKA, 'GET', '/api/dealers/SE-DEALER-OWN');
  check(
    'Assigned dealer detail is a safe summary',
    dealerDetail.status === 200 && dealerDetail.data.id === 'SE-DEALER-OWN'
      && !('commission_rate' in dealerDetail.data) && !('credit_limit' in dealerDetail.data),
    `HTTP ${dealerDetail.status}`
  );
  const otherDealer = await request(users.seKA, 'GET', '/api/dealers/SE-DEALER-OTHER');
  check('Other employee dealer detail is forbidden', otherDealer.status === 403, `HTTP ${otherDealer.status}`);

  const dealerOrders = await request(users.seKA, 'GET', '/api/dealers/SE-DEALER-OWN/orders');
  check('Dealer financial subresources are unavailable', dealerOrders.status === 403, `HTTP ${dealerOrders.status}`);
  const dealerWrite = await request(users.seKA, 'PATCH', '/api/dealers/SE-DEALER-OWN', { name: 'Changed' });
  check('Dealer writes are forbidden', dealerWrite.status === 403, `HTTP ${dealerWrite.status}`);

  // 1 Dec 2026 (owner: "log AMC and spares so both can be recorded and maintained"): a salesman logs the renewal call
  // and renews the AMC of his OWN customer; another salesman's AMC stays out of reach.
  const otherCall = await request(users.seKA, 'PATCH', '/api/amc/SE-AMC-OTHER/renewal-disposition', { disposition: 'interested' });
  check('Another salesman\'s AMC renewal call is forbidden', otherCall.status === 403, `HTTP ${otherCall.status}`);
  const renewalCall = await request(users.seKA, 'PATCH', '/api/amc/SE-AMC-OWN/renewal-disposition', {
    disposition: 'interested',
  });
  check('The salesman logs the renewal call for his own customer\'s AMC', renewalCall.status === 200, `HTTP ${renewalCall.status} ${JSON.stringify(renewalCall.data)}`);
  const otherRenew = await request(users.seKA, 'POST', '/api/amc/SE-AMC-OTHER/renew', {});
  check('Another salesman\'s AMC cannot be renewed', otherRenew.status === 403, `HTTP ${otherRenew.status}`);
  const renewal = await request(users.seKA, 'POST', '/api/amc/SE-AMC-OWN/renew', { amc_value: 60000 });
  check('The salesman asks for the renewal of his own customer\'s AMC; nothing is renewed yet (owner decision 21 Dec 2026)', renewal.status === 202 && renewal.data.stage === 'requested'
    && db.prepare("SELECT COUNT(*) n FROM amc WHERE renewed_from_id = 'SE-AMC-OWN'").get().n === 0, `HTTP ${renewal.status} ${JSON.stringify(renewal.data)}`);
  const upload = await request(users.seKA, 'POST', '/api/amc/SE-AMC-OWN/files', {});
  check('AMC document uploads are forbidden', upload.status === 403, `HTTP ${upload.status}`);
  const remove = await request(users.seKA, 'DELETE', `/api/amc/SE-AMC-OWN/files/${file.lastInsertRowid}`);
  check(
    'AMC document deletion is forbidden without changing the record',
    remove.status === 403 && Boolean(db.prepare('SELECT 1 FROM amc_files WHERE id = ?').get(file.lastInsertRowid)),
    `HTTP ${remove.status}`
  );
}

run().catch((error) => {
  check('Suite completed', false, error.stack || error.message);
}).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await tb.runCleanups();
  const passed = results.filter(Boolean).length;
  const failed = results.length - passed;
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
});
