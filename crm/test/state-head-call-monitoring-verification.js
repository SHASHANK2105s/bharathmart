'use strict';

process.env.NODE_ENV = 'test';
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-call-monitoring', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) passed++;
  else failed++;
  console.log(`${condition ? 'PASS' : 'FAIL'}: ${name}${detail ? ` -- ${detail}` : ''}`);
}

function tokenFor(id) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role, tier: user.tier,
    access_scope: user.access_scope, state: user.state, branch: user.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' });
}

async function request(userId, method, path, body) {
  const response = await fetch(`${server.baseUrl}/api${path}`, {
    method,
    headers: { cookie: `tp_token=${tokenFor(userId)}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}

(async () => {
  try {
    await db.stageMigrationsPromise;
    const now = Date.now();
    db.prepare(`INSERT INTO leads (id, name, company, state, city, branch, status, owner_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'contacted', ?, ?)`)
      .run('SH-CALL-KA', 'Karnataka call buyer', 'Karnataka Foods', 'Karnataka', 'Bengaluru', 'Karnataka', users.rajesh, now);
    db.prepare(`INSERT INTO leads (id, name, company, state, city, branch, status, owner_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'contacted', ?, ?)`)
      .run('SH-CALL-TN', 'TN-PRIVATE-CALL-RECORD', 'TN Private Company', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', users.priya, now);
    const insertCall = db.prepare(`INSERT INTO telephony_calls
      (id, lead_id, salesperson_id, department, direction, caller_number, recipient_number, status, started_at, duration_seconds, disposition, created_at, updated_at)
      VALUES (?, ?, ?, 'sales', 'outbound', '0000000000', '0000000000', 'completed', ?, 95, 'Connected', ?, ?)`);
    insertCall.run('CALL-SH-KA', 'SH-CALL-KA', users.rajesh, now, now, now);
    insertCall.run('CALL-SH-TN', 'SH-CALL-TN', users.priya, now, now, now);
    await db.stageMigrationsPromise;
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    const activity = await request(users.shKA, 'GET', '/state-panel/call-activity');
    const serialized = JSON.stringify(activity.data);
    check('State Head call activity endpoint is available', activity.status === 200, String(activity.status));
    check('call monitoring includes outcomes, timestamps and durations', serialized.includes('Connected') && serialized.includes(String(now)) && serialized.includes('95'));
    check('call activity stays within the assigned state', serialized.includes('Karnataka call buyer') && !serialized.includes('TN-PRIVATE-CALL-RECORD'));
    const history = await request(users.shKA, 'GET', '/telephony/calls/recent');
    check('general State Head call history is limited to the assigned state', history.status === 200 && history.data.scope === 'state' && JSON.stringify(history.data).includes('CALL-SH-KA') && !JSON.stringify(history.data).includes('CALL-SH-TN'));
    const ownStateCall = await request(users.shKA, 'GET', '/telephony/calls/CALL-SH-KA');
    const otherStateCall = await request(users.shKA, 'GET', '/telephony/calls/CALL-SH-TN');
    check('State Head can inspect a call record within their state', ownStateCall.status === 200, String(ownStateCall.status));
    check('State Head cannot inspect an out-of-state call record', otherStateCall.status === 403, String(otherStateCall.status));

    for (const action of ['answer', 'decline', 'wrapup']) {
      const result = await request(users.shKA, 'POST', `/telephony/calls/CALL-SH-TN/${action}`, { disposition: 'Connected' });
      check(`State Head cannot ${action} calls (read-only)`, result.status === 403 && result.data.code === 'CALLING_NOT_PERMITTED', `${result.status} ${result.data.code || ''}`);
    }
    const link = await request(users.shKA, 'POST', '/telephony/calls/CALL-SH-KA/link-complaint', { service_complaint_id: 'SC-TEST' });
    check('State Head cannot change call records by linking complaints', link.status === 403 && link.data.code === 'CALLING_NOT_PERMITTED', `${link.status} ${link.data.code || ''}`);
    const branchHead = await request(users.bhKA, 'GET', '/state-panel/call-activity');
    check('Branch Head cannot use the State Head call activity endpoint', branchHead.status === 403, String(branchHead.status));
  } catch (error) {
    check('call monitoring suite completes', false, error.stack || error.message);
  } finally {
    try { await db.stageMigrationsPromise; } catch {}
    if (server) await tb.stopChild(server.child);
    try { db.close(); } catch {}
    console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
    process.exitCode = failed ? 1 : 0;
  }
})();
