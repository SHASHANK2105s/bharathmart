'use strict';

/**
 * Super-Admin-editable call outcomes on the Log call card (19 Nov 2026), isolated DB / server:
 *   1. The 10 standard outcomes (6 connected, 4 not connected) come back for any signed-in user, all switched on.
 *   2. Only the Super Admin may change them (Sales Engineer 403).
 *   3. Validation: unknown / added codes, a missing (deleted) outcome, empty or over-long names, < >, the same name twice
 *      in one group, and switching off every outcome of a group are all refused.
 *   4. Super Admin renames one and switches one off; the list keeps the order, the standard name and the group.
 *   5. "Use the standard names" (sending the standard labels) restores them.
 *   6. The change is recorded in the audit log.
 *   7. Logging a call with an existing disposition still works after the change (rules are untouched).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'call-outcomes', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const ADMIN = users.admin; const RAJESH = users.rajesh;
const KEYS = ['quote', 'visit', 'requirement', 'tech_specs', 'interested', 'cost_high', 'callback', 'disconnected', 'followup', 'language', 'not_interested', 'rnr', 'busy_callback', 'switched_off', 'not_reachable', 'nc_followup', 'wrong_number', 'order_confirmed', 'payment_done', 'payment_promised', 'payment_issue'];

(async () => {
  try {
    // Batch 1 (11 Dec 2026): the server now enforces the existing rule that a Sales Engineer logs calls only while checked in.
    tb.checkInToday(db, RAJESH);
    server = await tb.startTestServer();
    let r = await call('GET', '/api/settings/call-outcomes', null, RAJESH);
    const std = (r.body && r.body.outcomes) || [];
    check('1 standard list: 20 outcomes in card order, 11 connected + 5 not connected (30 Nov 2026: + requirement, technical specs, disconnected, follow-ups, language) + 4 not connected + 1 order + 3 payment (22 Nov 2026), all on, not yet configured',
      r.status === 200 && std.map((o) => o.key).join() === KEYS.join() && std.filter((o) => o.group === 'connected').length === 11 && std.filter((o) => o.group === 'payment').length === 3
        && std.every((o) => o.active === true && o.label === o.default_label) && r.body.configured === false, JSON.stringify(std.map((o) => o.key)));
    const body = (mod) => ({ outcomes: std.map((o) => ({ key: o.key, label: o.label, active: true, ...(mod[o.key] || {}) })) });

    r = await call('PUT', '/api/settings/call-outcomes', body({}), RAJESH);
    check('2 a Sales Engineer cannot change call outcomes (403)', r.status === 403, `status=${r.status}`);

    r = await call('PUT', '/api/settings/call-outcomes', { outcomes: [...body({}).outcomes, { key: 'site_visit_done', label: 'Visit done', active: true }] }, ADMIN);
    check('3 an outcome cannot be added', r.status === 400 && /cannot be added/.test(r.body.error), r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', { outcomes: body({}).outcomes.filter((o) => o.key !== 'wrong_number') }, ADMIN);
    check('4 an outcome cannot be deleted, only switched off', r.status === 400 && /cannot be removed/.test(r.body.error) && /wrong number/i.test(r.body.error), r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', body({ quote: { label: '   ' } }), ADMIN);
    check('5 an empty name is refused', r.status === 400 && /at most 40/.test(r.body.error), r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', body({ quote: { label: 'x'.repeat(41) } }), ADMIN);
    check('6 a name over 40 characters is refused', r.status === 400, r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', body({ quote: { label: '<img src=x onerror=alert(1)>' } }), ADMIN);
    check('7 < and > are refused in a name', r.status === 400 && /cannot contain/.test(r.body.error), r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', body({ callback: { label: 'Interested - call back later' } }), ADMIN);
    check('8 two connected outcomes with the same name are refused', r.status === 400 && /both called/.test(r.body.error), r.body && r.body.error);
    r = await call('PUT', '/api/settings/call-outcomes', body({ rnr: { active: false }, busy_callback: { active: false }, switched_off: { active: false }, not_reachable: { active: false }, nc_followup: { active: false }, wrong_number: { active: false } }), ADMIN);
    check('9 switching off every "Not connected" outcome is refused', r.status === 400 && /Not connected/.test(r.body.error), r.body && r.body.error);

    r = await call('PUT', '/api/settings/call-outcomes', body({ quote: { label: 'Send quotation' }, cost_high: { active: false } }), ADMIN);
    const saved = (r.body && r.body.outcomes) || [];
    const q = saved.find((o) => o.key === 'quote'); const c = saved.find((o) => o.key === 'cost_high');
    check('10 Super Admin renames "Wants a quotation" and switches off "Price too high"',
      r.status === 200 && r.body.configured === true && q.label === 'Send quotation' && q.default_label === 'Wants quotation' && q.group === 'connected'
        && c.active === false && saved.map((o) => o.key).join() === KEYS.join(), JSON.stringify({ q, c }));
    r = await call('GET', '/api/settings/call-outcomes', null, RAJESH);
    check('11 staff read the changed names and the switched-off outcome', r.status === 200 && r.body.outcomes.find((o) => o.key === 'quote').label === 'Send quotation'
      && r.body.outcomes.find((o) => o.key === 'cost_high').active === false);

    const auditRow = db.prepare("SELECT * FROM audit_logs WHERE entity_id = 'call_outcomes' ORDER BY id DESC LIMIT 1").get();
    check('12 the change is in the audit log with who made it', auditRow && Number(auditRow.actor_id) === Number(ADMIN), JSON.stringify(auditRow && { user: auditRow.actor_id, action: auditRow.action }));

    r = await call('PUT', '/api/settings/call-outcomes', { outcomes: std.map((o) => ({ key: o.key, label: o.default_label, active: true })) }, ADMIN);
    check('13 the standard names can be restored', r.status === 200 && r.body.outcomes.every((o) => o.label === o.default_label && o.active));

    db.prepare(`INSERT INTO leads (id, name, company, phone, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-CO-1', 'Call Customer', 'Call Co', '9876501234', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(RAJESH, Date.now() - 60000, Date.now() - 60000);
    r = await call('PATCH', '/api/leads/ENQ-CO-1/disposition', { disposition: 'quote_required', call_notes: 'needs 2 machines' }, RAJESH);
    check('14 logging a call still works the same after the change (rules untouched)', r.status === 200, `status=${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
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
