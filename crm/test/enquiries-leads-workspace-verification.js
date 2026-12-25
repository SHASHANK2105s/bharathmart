// Targeted HTTP checks for enquiry validation, ownership, search integration and pipeline audit.
// All database and migration artifacts are confined to the bootstrap's unique temp root.
const tb = require('./_bootstrap');
tb.setup({ name: 'enquiries-leads-workspace', isolate: true });

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const db = require('../db');
tb.onCleanup(() => { if (db.open) db.close(); });
const leadsRouter = require('../routes/leads');
const users = tb.seedFixtureUsers(db);
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/leads', leadsRouter);

function token(userId) {
  const user = db.prepare('SELECT id,email,name,role,tier,access_scope,state,branch FROM users WHERE id=?').get(userId);
  return jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '5m' });
}

function request(base, userId, method, path, body) {
  return fetch(`${base}${path}`, {
    method,
    headers: { cookie: `tp_token=${token(userId)}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (response) => ({ status: response.status, body: await response.json() }));
}

(async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let passed = 0;
  const check = (name, condition, actual) => {
    assert.ok(condition, `${name}; actual=${JSON.stringify(actual)}`);
    passed++;
    console.log(`PASS ${name}`);
  };
  try {
    const engineer = users.rajesh;
    // 11 Dec 2026 (owner-approved): an enquiry can be given only to a Sales Engineer checked in today.
    tb.checkInToday(db, [engineer, users.priya]);
    // Structured coverage has been the assignment authority since 10 Dec 2026 (Batch 1); the fixture engineer covers Karnataka.
    require('../services/sales-engineer-coverage').validateAndSave(engineer, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
    const otherEngineer = users.priya;
    const admin = users.admin;
    const createBase = { name: `Workspace Test ${Date.now()}`, phone: '9822201234', source: 'Website', state: 'Karnataka', city: 'Bengaluru' }; // a verified city: needed to match coverage since 10 Dec 2026

    let result = await request(base, engineer, 'POST', '/api/leads', { ...createBase, name: '   ' });
    check('blank customer name rejected', result.status === 400, result);
    result = await request(base, engineer, 'POST', '/api/leads', { ...createBase, email: 'bad-address' });
    check('invalid email rejected', result.status === 400, result);
    result = await request(base, engineer, 'POST', '/api/leads', { ...createBase, owner_id: otherEngineer });
    check('individual contributor cannot assign another owner', result.status === 403, result);

    result = await request(base, admin, 'POST', '/api/leads', { ...createBase, owner_id: engineer });
    check('authorized manager can create scoped owned enquiry', result.status === 201 && result.body.owner_id === engineer, result);
    const leadId = result.body.id;

    result = await request(base, engineer, 'GET', `/api/leads?q=${encodeURIComponent(createBase.name)}`);
    check('authorized lead list returns scoped enquiry records', result.status === 200 && result.body.some((row) => row.id === leadId), result.status);
    result = await request(base, engineer, 'GET', `/api/leads?q=${encodeURIComponent(createBase.name)}&page=1&page_size=1&sort=name&direction=asc`);
    check('server search and pagination return a scoped page envelope', result.status === 200 && result.body.total === 1 && result.body.data[0]?.id === leadId, result);
    result = await request(base, otherEngineer, 'GET', `/api/leads/${encodeURIComponent(leadId)}`);
    check('cross-owner direct lead access denied', result.status === 403, result);

    result = await request(base, engineer, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'contacted' });
    // 18 Dec 2026 (owner decision D2): the stage follows recorded work; only a manager corrects it, with a reason.
    check('a Sales Engineer cannot change the stage by hand', result.status === 403 && result.body.code === 'STAGE_FOLLOWS_ACTIVITY', result);
    result = await request(base, admin, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'contacted' });
    check('a manager must give a reason for a stage correction', result.status === 400 && result.body.code === 'STAGE_REASON_REQUIRED', result);
    result = await request(base, admin, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'contacted', reason: 'Customer was spoken to at the exhibition' });
    check('valid lead transition persists', result.status === 200 && result.body.status === 'contacted', result);
    const auditCount = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type='lead' AND entity_id=? AND action='lead_status_changed'").get(leadId).n;
    check('transition has audit history', auditCount === 1, auditCount);
    result = await request(base, engineer, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'contacted' });
    check('duplicate status request is idempotent', result.status === 200 && result.body.status === 'contacted', result);
    result = await request(base, admin, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'won', reason: 'Trying to mark it won by hand' });
    check('unsupported transition is rejected', result.status === 409, result);
    result = await request(base, otherEngineer, 'PATCH', `/api/leads/${encodeURIComponent(leadId)}`, { status: 'quoted' });
    check('unauthorized transition is denied', result.status === 403, result);

    console.log(`RESULT ${passed} passed, 0 failed`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
