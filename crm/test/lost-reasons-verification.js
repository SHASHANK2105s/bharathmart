'use strict';

/**
 * Verification suite for Super-Admin-editable lost reasons:
 *   1. Default 5 lost reasons available out of the box.
 *   2. Authenticated users (including Sales Engineer) can read the lost reasons list.
 *   3. Non-super_admin users are blocked (403) from editing lost reasons.
 *   4. Validation enforces: 1-50 reasons, max 80 chars, no HTML tags, no duplicate names,
 *      at least one active reason, and existing reasons cannot be dropped (only switched off).
 *   5. Super Admin can add new reasons and toggle reasons active/inactive.
 *   6. Full settings GET /api/settings includes lost_reasons and defaults.
 *   7. Old reasons already stored on enquiries remain preserved and returned in lead detail and Sales report.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'lost-reasons', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign(
    { id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch },
    SECRET,
    { expiresIn: '1h' }
  );
};

let server;
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, {
    method,
    headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}

const ADMIN = users.admin;
const RAJESH = users.rajesh; // Sales Engineer
const now = Date.now();

(async () => {
  try {
    server = await tb.startTestServer();

    // 1. Default lost reasons
    let r = await call('GET', '/api/settings/lost-reasons', null, RAJESH);
    const defNames = ['Price too high', 'Bought from another supplier', 'No requirement now', 'Budget not approved', 'Other'];
    check(
      '1 GET /api/settings/lost-reasons returns default 5 reasons all active for Sales Engineer',
      r.status === 200 && Array.isArray(r.body.reasons) && r.body.reasons.length === 5
        && defNames.every((n) => r.body.reasons.some((x) => x.name === n && x.active === true)),
      JSON.stringify(r.body.reasons)
    );

    // 2. Access control on edit
    r = await call('PUT', '/api/settings/lost-reasons', { reasons: defNames.map((name) => ({ name, active: true })) }, RAJESH);
    check('2 Sales Engineer is refused PUT /api/settings/lost-reasons (403)', r.status === 403, `status=${r.status}`);

    // 3. Validation: empty list
    r = await call('PUT', '/api/settings/lost-reasons', { reasons: [] }, ADMIN);
    check('3 Rejects empty reasons array (400)', r.status === 400 && /1 to 50/.test(r.body.error), r.body.error);

    // 4. Validation: HTML tags or oversized names
    r = await call('PUT', '/api/settings/lost-reasons', {
      reasons: [{ name: '<script>alert(1)</script>', active: true }]
    }, ADMIN);
    check('4 Rejects HTML characters in reason name (400)', r.status === 400 && /cannot contain/.test(r.body.error), r.body.error);

    // 5. Validation: duplicates
    r = await call('PUT', '/api/settings/lost-reasons', {
      reasons: [
        { name: 'Price too high', active: true },
        { name: 'price too high', active: true },
      ]
    }, ADMIN);
    check('5 Rejects duplicate reason names case-insensitively (400)', r.status === 400 && /listed twice/.test(r.body.error), r.body.error);

    // 6. Validation: dropping existing reasons
    r = await call('PUT', '/api/settings/lost-reasons', {
      reasons: [{ name: 'Price too high', active: true }]
    }, ADMIN);
    check('6 Rejects removing existing reasons (cannot be removed, only switched off)', r.status === 400 && /cannot be removed/.test(r.body.error), r.body.error);

    // 7. Validation: deactivating all reasons
    r = await call('PUT', '/api/settings/lost-reasons', {
      reasons: defNames.map((name) => ({ name, active: false }))
    }, ADMIN);
    check('7 Rejects deactivating every reason (at least one active required)', r.status === 400 && /at least one/.test(r.body.error), r.body.error);

    // 8. Super Admin edits: adds new reasons and switches one off
    const updated = [
      { name: 'Price too high', active: true },
      { name: 'Bought from another supplier', active: true },
      { name: 'No requirement now', active: false }, // switched off
      { name: 'Budget not approved', active: true },
      { name: 'Other', active: true },
      { name: 'Customer project cancelled or postponed', active: true }, // new
    ];
    r = await call('PUT', '/api/settings/lost-reasons', { reasons: updated }, ADMIN);
    check(
      '8 Super Admin updates lost reasons (added new, switched off one)',
      r.status === 200 && r.body.configured === true && r.body.reasons.length === 6
        && r.body.reasons.find((x) => x.name === 'No requirement now').active === false
        && r.body.reasons.find((x) => x.name === 'Customer project cancelled or postponed').active === true,
      JSON.stringify(r.body.reasons)
    );

    // 9. Full settings GET /api/settings includes lost_reasons
    r = await call('GET', '/api/settings', null, ADMIN);
    check(
      '9 Full settings GET /api/settings includes lost_reasons and defaults',
      r.status === 200 && Array.isArray(r.body.lost_reasons) && r.body.lost_reasons.length === 6
        && Array.isArray(r.body.lost_reasons_defaults) && r.body.lost_reasons_defaults.length === 5,
      JSON.stringify({ count: r.body.lost_reasons && r.body.lost_reasons.length })
    );

    // 10. Historic preservation: old reason already stored continues to show on enquiry detail
    const oldReason = 'Legacy custom reason before migration';
    db.prepare(`INSERT INTO leads (id, name, company, phone, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-LR-1', 'Historic Customer', 'Old Corp', '9876543210', 'Karnataka', 'Karnataka', 'lost', ?, ?, ?)`).run(RAJESH, now - 50000, now - 50000);
    db.prepare(`INSERT INTO lead_activity_events (lead_id, event_type, user_id, channel, notes, metadata, created_at)
      VALUES ('ENQ-LR-1', 'customer_responded', ?, 'Call', 'Closed old enquiry', ?, ?)`).run(
        RAJESH,
        JSON.stringify({ disposition: 'not_interested', loss_reason: oldReason }),
        now - 40000
      );

    r = await call('GET', '/api/leads/ENQ-LR-1', null, RAJESH);
    check(
      '10 Historic reason already stored on enquiry is preserved on GET /api/leads/:id',
      r.status === 200 && r.body.loss_reason === oldReason,
      r.body.loss_reason
    );

    // 11. Sales report shows both configured reasons and old stored reasons
    r = await call('GET', '/api/reports/sales-sheet?period=all', null, ADMIN);
    const lostList = (r.body && r.body.lost) || [];
    const reportReasons = (r.body && r.body.lost_reasons) || [];
    const historicLostRow = lostList.find((x) => x.lead_id === 'ENQ-LR-1');
    const historicReasonEntry = reportReasons.find((x) => x.reason === oldReason);
    check(
      '11 Sales report includes historic reason in lost sheet and in lost_reasons breakdown',
      historicLostRow && historicLostRow.reason === oldReason && historicReasonEntry && historicReasonEntry.n === 1,
      JSON.stringify({ row: historicLostRow && historicLostRow.reason, entry: historicReasonEntry })
    );

  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
