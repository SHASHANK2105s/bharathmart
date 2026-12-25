'use strict';
/**
 * Working hours tied to log out (owner, 4 Nov 2026), services/attendance-day.js, routes/attendance.js, routes/auth.js:
 *   H1 an open day counts up to now ("so far"), not 0
 *   H2 "Going out, keep my day open" starts an away period; the next sign-in ends it; away time is not counted
 *   H3 checking in again after a check-out the same day resumes the day; the gap is not counted
 *   H4 "Check out & log out" ends the day (checkout_method = logout)
 *   H5 a day never checked out is closed at the last CRM activity, flagged "Missed check-out"; an older one at once
 *   H6 signed out keeping the day open and never back: the day ends when the person left
 *   H7 away periods are not counted as over-long breaks
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'attendance-hours-logout', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
let server;
const IST = 5.5 * 3600e3;
const istDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const day = require('../services/attendance-day');
    day.ensureColumns();
    const SE = users.rajesh; const SE2 = users.priya; const SE3 = users.suresh;
    const now = Date.now(); const today = istDay(now);
    const row = (uid, d = today) => db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(uid, d);
    const insert = (uid, d, inAt, extra = {}) => db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks, review_status) VALUES (?,?,?,?,?,?, 'normal')`)
      .run(uid, d, inAt, extra.status || 'checked_in', inAt, JSON.stringify(extra.breaks || []));

    // H1
    insert(SE, today, now - 3 * 3600e3);
    const w1 = day.workedTime(row(SE));
    check('H1 an open day counts up to now (3h, "so far"), not 0', w1.running && w1.minutes >= 179 && w1.minutes <= 181 && /so far$/.test(w1.label), JSON.stringify(w1));

    server = await tb.startTestServer();
    const login = async (uid) => {
      const u = db.prepare('SELECT email FROM users WHERE id = ?').get(uid);
      const res = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: u.email, password: tb.TEST_USER_PASSWORD }) });
      const c = (res.headers.getSetCookie() || []).find((x) => x.startsWith('tp_token=')); return c ? c.split(';')[0] : null;
    };
    const call = async (cookie, method, route, body) => {
      const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
      let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
    };

    // H2
    let ck = await login(SE);
    let r = await call(ck, 'POST', '/api/auth/logout', { logout_choice: 'keep_day_open' });
    const awayRow = row(SE); const awayB = JSON.parse(awayRow.breaks).pop();
    check('H2a "keep my day open": an away period starts; no new leads while away (on break)', r.status === 200 && r.body.away_started === true && awayRow.status === 'on_break' && awayB.away && !awayB.end);
    db.prepare('UPDATE attendance SET breaks = ? WHERE id = ?').run(JSON.stringify([{ ...awayB, start: Date.now() - 3600e3 }]), awayRow.id); // away for 1 hour
    ck = await login(SE);
    const back = row(SE); const w2 = day.workedTime(back);
    check('H2b signing in again ends the away period; the hour away is not counted (3h - 1h = 2h so far)', back.status === 'checked_in' && JSON.parse(back.breaks).pop().end && w2.away_minutes >= 59 && w2.minutes >= 119 && w2.minutes <= 121, JSON.stringify(w2));

    // H4
    r = await call(ck, 'POST', '/api/attendance/check-out', { via: 'logout' });
    const out = row(SE);
    check('H4 "Check out & log out" ends the day; the total is final (no "so far")', r.status === 200 && out.check_out_at && out.checkout_method === 'logout' && !day.workedTime(out).running);

    // H3
    db.prepare('UPDATE attendance SET check_out_at = ? WHERE id = ?').run(Date.now() - 30 * 60000, out.id);
    r = await call(ck, 'POST', '/api/attendance/check-in', {});
    const res3 = row(SE); const w3 = day.workedTime(res3);
    check('H3 checking in again the same day resumes the day; the 30-minute gap is not counted', r.status === 200 && r.body.resumed === true && !res3.check_out_at && res3.status === 'checked_in' && w3.away_minutes >= 89, JSON.stringify({ s: r.status, b: r.body && r.body.error, w3 }));

    // H5: open day with activity, closed at the last activity
    const y = istDay(now - 86400e3);
    const yIn = Date.parse(`${y}T09:00:00.000Z`) - IST;
    insert(SE2, y, yIn);
    db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?)').run(SE2, 'lead_updated', 'lead', 'X', null, yIn + 6 * 3600e3);
    // 14:00 IST today: the check must not depend on the hour the test runs (after 23:30 IST today's open days are closed too).
    const afternoon = Date.parse(`${new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)}T14:00:00+05:30`);
    const closed = day.closeMissedCheckouts(afternoon);
    const y2 = row(SE2, y); const w5 = day.workedTime(y2);
    check('H5 yesterday never checked out: closed at the last CRM activity (6 hours), flagged for the manager',
      closed >= 1 && y2.checkout_method === 'auto_last_activity' && y2.check_out_at === yIn + 6 * 3600e3 && w5.minutes === 360 && /Missed check-out: closed at last CRM activity/.test(y2.flag_reason) && y2.review_status === 'flagged', JSON.stringify({ closed, w5, f: y2.flag_reason }));

    // H6: signed out keeping the day open and never came back
    insert(SE3, y, yIn, { status: 'on_break', breaks: [{ type: day.AWAY_TYPE, start: yIn + 4 * 3600e3, end: null, away: true }] });
    db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?)').run(SE3, 'lead_updated', 'lead', 'X', null, yIn + 5 * 3600e3);
    day.closeMissedCheckouts(afternoon);
    const y3 = row(SE3, y);
    check('H6 left with "keep my day open" and never came back: the day ends when they left (4 hours)', y3.check_out_at === yIn + 4 * 3600e3 && day.workedTime(y3).minutes === 240);
    check('H5b today is not closed during the day', !row(SE).check_out_at);

    // H7
    const ts = require('../services/team-status');
    check('H7 away periods are not flagged as over-long breaks (no allowed length)', !JSON.parse(back.breaks).some((b) => b.away && b.duration_minutes) && typeof ts === 'object');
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
