'use strict';

/**
 * Overnight shifts (12 Dec 2026 HR brief: "support overnight shifts", Asia/Kolkata). Isolated database, fictional people.
 * A 22:00-06:00 shift keeps its start date as the work date until the shift has ended (+4 h grace): the 06:00 check-out
 * closes the row opened at 22:00, worked time keeps running after midnight, the 23:30 night close leaves it alone and
 * HR sees the person at work, not a missing punch. Day-shift people are unaffected.
 * The shared functions are called in-process with fixed clock times (the server clock cannot be moved), plus one HTTP
 * check that the live check-out route uses the same rule.
 * Run: node test/hr-overnight-shift-verification.js
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'hr-overnight', isolate: true });
const { db } = tb.initIsolatedDb();

const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const IST = 5.5 * 3600000; const DAY = 86400000;
const istDay = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const at = (date, hm) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * 60000; };

async function run() {
  // The server runs the start-up migrations on the isolated database first.
  const server = await tb.startTestServer();
  const now = Date.now();
  const svc = require('../services/hr-panel'); svc.ensure();
  const ad = require('../services/attendance-day'); ad.ensureColumns();
  // Columns the server adds at start-up (this test calls the services before any server has run on this database).
  const have = db.prepare('PRAGMA table_info(attendance)').all().map((c) => c.name);
  for (const c of ['review_status', 'flag_reason']) if (!have.includes(c)) db.exec(`ALTER TABLE attendance ADD COLUMN ${c} TEXT`);
  const mk = (name, email) => Number(db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department)
    VALUES (?,?,'x','staff','production','self_leads_only','Karnataka','Bengaluru',1,0,?,'Active',?, 'Production')`).run(name, email, now, `TP-N${email.length}`).lastInsertRowid);
  const NIGHT = mk('Fictional Night Worker', 'night.worker@sample.test');
  const DAYW = mk('Fictional Day Worker', 'day.worker@sample.test');
  const HR = Number(db.prepare("SELECT id FROM users WHERE tier = 'super_admin' LIMIT 1").get().id);
  const sh = (name, s, e) => Number(db.prepare("INSERT INTO hr_shifts (name, kind, start_min, end_min, break_minutes, grace_minutes, weekly_off, status, created_by, created_at) VALUES (?, 'custom', ?, ?, 0, 10, '[]', 'active', ?, ?)").run(name, s, e, HR, now).lastInsertRowid);
  const nightId = sh('Night 22:00-06:00', 22 * 60, 6 * 60); const dayId = sh('Day 09:30-18:30', 570, 1110);
  const asg = db.prepare('INSERT INTO hr_shift_assignments (user_id, shift_id, effective_from, reason, changed_by, changed_at) VALUES (?,?,?,?,?,?)');
  asg.run(NIGHT, nightId, '2020-01-01', 'Test', HR, now); asg.run(DAYW, dayId, '2020-01-01', 'Test', HR, now);

  // Fixed dates well in the past so the real clock never interferes: D = 10 days ago, next = D + 1.
  const D = istDay(now - 10 * DAY); const NEXT = istDay(now - 9 * DAY);
  const ins = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, breaks, created_at) VALUES (?, ?, ?, 'checked_in', '[]', ?)");
  const nightRow = Number(ins.run(NIGHT, D, at(D, '22:00'), now).lastInsertRowid);
  const dayRow = Number(ins.run(DAYW, D, at(D, '09:30'), now).lastInsertRowid);

  // 1. Work date after midnight
  check('Overnight: at 05:00 the next morning the punch still belongs to the shift start date', ad.workDateFor(NIGHT, at(NEXT, '05:00')) === D, ad.workDateFor(NIGHT, at(NEXT, '05:00')));
  check('Overnight: after shift end + 4 h grace (10:30) a new punch belongs to the new day', ad.workDateFor(NIGHT, at(NEXT, '10:30')) === NEXT);
  check('Day shift: after midnight the work date is always the calendar day', ad.workDateFor(DAYW, at(NEXT, '05:00')) === NEXT);

  // 2. Worked time keeps running across midnight
  const row = db.prepare('SELECT * FROM attendance WHERE id = ?').get(nightRow);
  const wt = ad.workedTime(row, at(NEXT, '05:00'));
  check('Overnight: worked time at 05:00 is 7 h and still running', wt.minutes === 420 && wt.running === true, JSON.stringify(wt));

  // 3. The 23:30 night close leaves the night shift alone but closes the forgotten day shift
  ad.closeMissedCheckouts(at(D, '23:45'));
  const n1 = db.prepare('SELECT check_out_at FROM attendance WHERE id = ?').get(nightRow); const d1 = db.prepare('SELECT check_out_at, checkout_method FROM attendance WHERE id = ?').get(dayRow);
  check('Night close at 23:45: the night shift stays open; the forgotten day-shift check-out is closed and flagged', n1.check_out_at == null && d1.check_out_at != null && d1.checkout_method === 'auto_last_activity', JSON.stringify({ n1, d1 }));
  ad.closeMissedCheckouts(at(NEXT, '05:00'));
  check('Night close at 05:00 the next morning: the night shift is still open (shift not over)', db.prepare('SELECT check_out_at FROM attendance WHERE id = ?').get(nightRow).check_out_at == null);

  // 4. HR sees the night worker at work (present), not a missing punch, while the shift runs
  const emp = svc._i().empRow(NIGHT);
  const rec = svc.dayRecord(emp, D, { now: at(NEXT, '05:00') });
  check('HR day record at 05:00: present and working, not late, not a missing punch', rec.status === 'present' && rec.working === true && rec.late === false, JSON.stringify({ status: rec.status, working: rec.working, late: rec.late }));

  // 5. Check-out at 06:05: closed on the start date's row, 8 h 05 m, not early
  db.prepare("UPDATE attendance SET check_out_at = ?, status = 'checked_out' WHERE id = ?").run(at(NEXT, '06:05'), nightRow);
  const closedRec = svc.dayRecord(emp, D, { now: at(NEXT, '07:00') });
  check('After the 06:05 check-out: 8 h 05 m worked on the shift start date, present, not early', closedRec.worked_minutes === 485 && closedRec.status === 'present' && closedRec.early === false, JSON.stringify({ m: closedRec.worked_minutes, s: closedRec.status, e: closedRec.early }));
  const early = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?, ?, ?, ?, 'checked_out', '[]', ?)").run(NIGHT, NEXT, at(NEXT, '22:00'), at(istDay(now - 8 * DAY), '04:00'), now).lastInsertRowid;
  const er = svc.dayRecord(emp, NEXT, { now: at(istDay(now - 8 * DAY), '12:00') });
  check('Early departure across midnight: leaving at 04:00 on a shift ending 06:00 is early by 120 min', er.early === true && er.early_minutes === 120, JSON.stringify({ e: er.early, m: er.early_minutes, id: early }));

  // 6. Forgotten overnight check-out: closed after the grace, never cut at midnight
  const D2 = istDay(now - 6 * DAY); const N2 = istDay(now - 5 * DAY);
  const forgot = Number(ins.run(NIGHT, D2, at(D2, '22:00'), now).lastInsertRowid);
  ad.closeMissedCheckouts(at(N2, '10:31'));
  const f = db.prepare('SELECT check_out_at, checkout_method FROM attendance WHERE id = ?').get(forgot);
  check('Forgotten night check-out: closed only after 06:00 + 4 h grace, flagged for review', f.check_out_at != null && f.checkout_method === 'auto_last_activity', JSON.stringify(f));

  // 7. Live route: a night worker who checked in at 22:00 "yesterday" can check out now (only when the real clock is inside the window)
  const nowIst = new Date(now + IST); const nowMin = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
  if (nowMin <= 6 * 60 + 240) {
    const Y = istDay(now - DAY); ins.run(NIGHT, Y, at(Y, '22:00'), now);
    const jwt = require('jsonwebtoken'); const { SECRET } = require('../middleware/auth');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(NIGHT);
    const tok = jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' });
    const r = await fetch(`${server.baseUrl}/api/attendance/check-out`, { method: 'POST', headers: { Cookie: `tp_token=${tok}`, 'content-type': 'application/json' }, body: '{}' });
    check('Live check-out route closes yesterday\'s open night-shift row', r.status === 200 && db.prepare('SELECT check_out_at FROM attendance WHERE user_id = ? AND work_date = ?').get(NIGHT, Y).check_out_at != null, String(r.status));
  } else console.log('NOTE: live check-out route step not run (the real clock is outside 00:00-10:00 IST); the shared rule above is what the route calls.');

  await tb.stopChild(server.child);
  const failed = results.filter((x) => !x).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${results.length - failed} | FAILED: ${failed}`);
  process.exitCode = failed ? 1 : 0;
}
run().catch((e) => { console.error(e); results.push(false); const f = results.filter((x) => !x).length; console.log(`TOTAL: ${results.length} | PASSED: ${results.length - f} | FAILED: ${f}`); process.exitCode = 1; });
