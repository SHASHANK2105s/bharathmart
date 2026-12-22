'use strict';
/**
 * Live location of field staff (owner plan item 7, 4 Nov 2026), services/live-location.js:
 *   G1 off by default: nothing is recorded          G2 only the Super Admin switches it on
 *   G3 no consent: refused                          G4 not checked in: refused
 *   G5 checked in, consent given: recorded          G6 on a break: refused
 *   G7 a role that is not tracked: refused          G8 the manager sees the last location today in Team status
 *   G9 consent withdrawn: refused again             G10 consent and settings changes are in the audit log
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'live-location', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const here = { lat: 12.9716, lng: 77.5946, accuracy_m: 25 };

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SA = users.admin; const SH = users.shKA; const AC = users.accounts;
    server = await tb.startTestServer();
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const count = () => db.prepare('SELECT COUNT(*) n FROM staff_locations WHERE user_id = ?').get(SE).n;

    await call('PUT', '/api/attendance/location/settings', { enabled: false }, SA); // 1 Dec 2026: on by default now
    let r = await call('POST', '/api/attendance/location', here, SE);
    check('G1 switched off: nothing is recorded', r.status === 409 && /switched off/.test(r.body.error));
    r = await call('PUT', '/api/attendance/location/settings', { enabled: true }, SE);
    check('G2a a Sales Engineer cannot switch it on', r.status === 403);
    r = await call('PUT', '/api/attendance/location/settings', { enabled: true, interval_minutes: 5, retention_days: 30 }, SA);
    check('G2b the Super Admin switches it on', r.status === 200 && r.body.enabled === true);
    r = await call('POST', '/api/attendance/location', here, SE);
    check('G3 no consent yet: refused', r.status === 409 && /not agreed/.test(r.body.error));
    r = await call('POST', '/api/attendance/location/consent', { consent: true }, SE);
    check('G3b the person agrees', r.status === 200 && r.body.consent === true);
    r = await call('POST', '/api/attendance/location', here, SE);
    check('G4 not checked in: refused', r.status === 409 && /checked in/.test(r.body.error));
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')`).run(SE, today, Date.now() - 3600e3, Date.now());
    r = await call('POST', '/api/attendance/location', here, SE);
    check('G5 checked in and agreed: the reading is stored', r.status === 200 && r.body.ok && count() === 1);
    db.prepare("UPDATE attendance SET status = 'on_break' WHERE user_id = ? AND work_date = ?").run(SE, today);
    db.prepare('UPDATE staff_locations SET recorded_at = recorded_at - 120000 WHERE user_id = ?').run(SE);
    r = await call('POST', '/api/attendance/location', here, SE);
    check('G6 on a break: refused, nothing stored', r.status === 409 && count() === 1);
    db.prepare("UPDATE attendance SET status = 'checked_in' WHERE user_id = ? AND work_date = ?").run(SE, today);
    r = await call('POST', '/api/attendance/location', here, AC);
    check('G7 Accounts is not a tracked role: refused (409, not applicable)', r.status === 409);
    r = await call('GET', '/api/state-head/lists/team', null, SH);
    const row = r.status === 200 ? ((r.body && r.body.items) || []).find((x) => x.id === SE) : null;
    check('G8 the State Head sees the last location today on the team board', row && row.last_location && Math.abs(row.last_location.lat - 12.9716) < 1e-6, JSON.stringify(row && row.last_location));
    r = await call('POST', '/api/attendance/location/consent', { consent: false }, SE);
    db.prepare('UPDATE staff_locations SET recorded_at = recorded_at - 120000 WHERE user_id = ?').run(SE);
    const r2 = await call('POST', '/api/attendance/location', here, SE);
    check('G9 consent withdrawn: refused again', r.status === 200 && r.body.consent === false && r2.status === 409 && count() === 1);
    check('G10 consent and settings changes are in the audit log', ['location_consent_given', 'location_consent_withdrawn', 'gps_tracking_settings_changed'].every((a) => db.prepare('SELECT 1 FROM audit_logs WHERE action = ?').get(a)));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 5000).unref();
  }
})();
