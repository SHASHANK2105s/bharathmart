'use strict';

const cookieParser = require('cookie-parser');
const express = require('express');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');

tb.setup({ name: 'field-route-suggestion', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const fieldRoutes = require('../routes/field-routes');

let server;
let baseUrl;
let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/field-routes', fieldRoutes);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  tb.onCleanup(() => new Promise((resolve) => server.close(resolve)));

  const admin = db.prepare(`
    SELECT id, name, email, role, tier, access_scope, state, branch, branch_id
    FROM users WHERE id = ?
  `).get(users.admin);
  const cookie = `tp_token=${jwt.sign(admin, SECRET, { expiresIn: '1h' })}`;
  const response = await fetch(`${baseUrl}/api/field-routes/optimize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      stops: [
        { customer_name: 'Untimed Zulu', location: 'Zulu City' },
        { customer_name: 'Late timed', location: 'Central', planned_time: '11:30' },
        { customer_name: 'Untimed Alpha', location: 'Alpha City' },
        { customer_name: 'Early timed', location: 'Zulu City', planned_time: '09:00' },
      ],
    }),
  });
  const body = await response.json();
  check('suggestion retains scheduled-first and alphabetical unscheduled ordering',
    response.status === 200
      && body.stops.map((stop) => stop.customer_name).join('|')
        === 'Early timed|Late timed|Untimed Alpha|Untimed Zulu',
    `HTTP ${response.status}; ${JSON.stringify(body.stops?.map((stop) => stop.customer_name))}`);
  check('API explicitly describes its ordering without claiming geographic optimization',
    /planned time/i.test(body.message || '')
      && /alphabetically/i.test(body.message || '')
      && /not distance- or traffic-based routing/i.test(body.message || ''),
    body.message);

  const emptyResponse = await fetch(`${baseUrl}/api/field-routes/optimize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ stops: [] }),
  });
  check('empty suggestion requests remain rejected', emptyResponse.status === 400, `HTTP ${emptyResponse.status}`);
}

run().catch((error) => check('suite completes', false, error.stack || error.message)).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  await tb.runCleanups();
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  process.exitCode = failed === 0 && passed > 0 ? 0 : 1;
});
