'use strict';

/**
 * HR / Attendance Administrator panel (spec 2.15, 4 Dec 2026). Isolated DB / server, sample employees only.
 * Employee create / edit / duplicate prevention, HR rights + scope, shifts + history, attendance status (late, early,
 * half day, missing punch, weekly off, holiday, leave, absent after the cut-off), GPS flag, corrections (original kept,
 * no self-approval, request info), leave workflow (manager -> HR, balances, overlap, rejection reason, adjustments),
 * holidays, documents (identity restricted), exit + deactivation on the date, reports + export rights, sweep, audit.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'hr-panel', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  if (method === 'PUT' && /^\/hr\/settings/.test(route) && body && !body.reason) body = { ...body, reason: 'Test settings change' };
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv|html/.test(ct)) return { status: res.status, text: await res.text(), ct };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ?').get(action).n;
const IST = 5.5 * 3600000; const DAY = 86400000;
const day = (n) => new Date(Date.now() + IST + n * DAY).toISOString().slice(0, 10);
const at = (date, hm) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * 60000; };
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** n-th most recent past working day (not Sunday), counting from yesterday. */
function pastWorkday(n) { let k = 0; for (let i = 1; i < 60; i++) { const d = day(-i); if (dow(d) !== 0) { k++; if (k === n) return d; } } return null; }
/** next future working day (not Sunday) at least `min` days ahead. */
function futureWorkday(min) { for (let i = min; i < 60; i++) { const d = day(i); if (dow(d) !== 0) return d; } return null; }

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department, manager_id, joining_date) VALUES (?,?,'x','staff',?,'self_leads_only',?,?,1,0,?, 'Active', ?, ?, ?, ?)");
  const SA = users.admin;
  const HR = U.run('Sample HR Admin', 'hr.admin@sample.test', 'hr_admin', 'Karnataka', 'Bengaluru', now, 'TP-0901', 'HR', null, '2024-01-01').lastInsertRowid;
  const HR2 = U.run('Sample HR Approver', 'hr.two@sample.test', 'hr_admin', 'Karnataka', 'Bengaluru', now, 'TP-0902', 'HR', null, '2024-01-01').lastInsertRowid;
  const HRX = U.run('Sample HR Executive', 'hr.exec@sample.test', 'staff', 'Karnataka', 'Bengaluru', now, 'TP-0903', 'HR', null, '2024-01-01').lastInsertRowid;
const HRLEG = U.run('Sample Legacy HR', 'hr.legacy@sample.test', 'staff', 'Karnataka', 'Bengaluru', now, 'TP-0910', 'HR', null, '2024-01-01').lastInsertRowid;
  const HRTN = U.run('Sample HR Tamil Nadu', 'hr.tn@sample.test', 'hr_admin', 'Tamil Nadu', 'Chennai', now, 'TP-0904', 'HR', null, '2024-01-01').lastInsertRowid;
  const MGR = U.run('Sample Sales Manager', 'mgr@sample.test', 'sales_manager', 'Karnataka', 'Bengaluru', now, 'TP-0905', 'Sales', null, '2023-06-01').lastInsertRowid;
  const E1 = U.run('Sample Employee One', 'emp1@sample.test', 'sales_engineer', 'Karnataka', 'Bengaluru', now, 'TP-0906', 'Sales', MGR, '2024-03-01').lastInsertRowid;
  const E2 = U.run('Sample Employee Two', 'emp2@sample.test', 'sales_engineer', 'Karnataka', 'Mysuru', now, 'TP-0907', 'Sales', MGR, '2024-03-01').lastInsertRowid;
  const ETN = U.run('Sample Employee TN', 'emptn@sample.test', 'sales_engineer', 'Tamil Nadu', 'Chennai', now, 'TP-0908', 'Sales', null, '2024-03-01').lastInsertRowid;
  const SE = users.rajesh; const ACC = users.accounts;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- access + rights
  const dHR = await call('GET', '/hr/dashboard', HR); const dSE = await call('GET', '/hr/dashboard', SE); const dACC = await call('GET', '/hr/dashboard', ACC);
  check('Access: HR Admin gets the dashboard with 10 cards; a Sales Engineer and Accounts get no HR panel', dHR.status === 200 && dHR.body.cards.length >= 10 && dSE.status === 403 && dACC.status === 403, `${dHR.status} ${dSE.status} ${dACC.status}`);
  const noConfirm = await call('PUT', '/hr/settings', SA, { rights: { [HRX]: 'hr_executive' } });
  const r1 = await call('PUT', '/hr/settings', HR, { rights: { [HRX]: 'hr_executive' } }); const r2 = await call('PUT', '/hr/settings', SA, { rights: { [HRX]: 'hr_executive' }, scopes: { [HRTN]: { states: ['Tamil Nadu'] } }, reason: 'Assign an HR executive preset', confirmed: true });
  check('Rights: only the Super Admin grants HR rights and scopes; access changes require confirmation and reason; a new HR Executive preset has no sensitive-field access', r1.status === 403 && noConfirm.status === 400 && noConfirm.body.code === 'HR_ACCESS_CONFIRMATION_REQUIRED' && r2.status === 200 && r2.body.people.some((p) => p.id === Number(HRX) && p.rights.includes('view_employees') && !p.rights.includes('approve_leave') && !p.rights.includes('view_sensitive_fields')), `${r1.status} ${noConfirm.status} ${r2.status}`);
  const empSE = await call('GET', '/hr/employees', SE); const corrSE = await call('POST', `/hr/corrections/1/decision`, SE, { decision: 'approve' });
  check('Unauthorised: a non-HR user cannot list employees or decide corrections', empSE.status === 403 && corrSE.status === 403, `${empSE.status} ${corrSE.status}`);

  // ---------------- employees
  const c1 = await call('POST', '/hr/employees', HR, { name: 'Sample New Joiner', email: 'joiner@sample.test', department: 'Service', designation: 'Engineer', branch: 'Bengaluru', state: 'Karnataka', joining_date: day(-3), manager_id: MGR, tier: 'service_engineer', gender: 'female', personal_phone: '9800000001' });
  const NEW = c1.body.id; const nu = NEW ? db.prepare('SELECT * FROM users WHERE id = ?').get(NEW) : {};
  check('Employee: created with the next employee ID; login stays off (invited, unusable password) until IT / Super Admin enables it', c1.status === 201 && /^TP-\d{4}$/.test(c1.body.employee_code) && nu.account_status === 'invited' && Number(nu.is_active) === 0 && String(nu.password_hash).startsWith('!invited:'), `${c1.status} ${c1.body.employee_code} ${nu.account_status}`);
  const dup = await call('POST', '/hr/employees', HR, { name: 'Again', email: 'JOINER@sample.test' }); const dupCode = await call('POST', '/hr/employees', HR, { name: 'Code clash', email: 'x2@sample.test', employee_code: 'TP-0906' });
  check('Employee: duplicate email (any case) and duplicate employee ID are refused - no duplicate records', dup.status === 409 && dup.body.code === 'EMPLOYEE_EXISTS' && dupCode.status === 409, `${dup.status} ${dupCode.status}`);
  const bad = await call('POST', '/hr/employees', HR, { name: 'Bad', email: 'bad@sample.test', dob: '2999-01-01' }); const sal = await call('PUT', `/hr/employees/${E1}`, HR, { salary: 50000 });
  check('Employee: invalid date of birth refused; salary / password / role fields are not accepted from the HR panel', bad.status === 400 && sal.status === 400 && sal.body.code === 'HR_FIELD_NOT_ALLOWED', `${bad.status} ${sal.status}`);
  const ed = await call('PUT', `/hr/employees/${E1}`, HR, { designation: 'Senior Sales Engineer', department: 'Sales', reason: 'Promotion letter' });
  const al = db.prepare("SELECT details FROM audit_logs WHERE action = 'hr_employee_updated' AND entity_id = ? ORDER BY id DESC").get(String(E1));
  check('Employee: edit saves and the audit keeps old and new values with the reason; the employee is told', ed.status === 200 && ed.body.designation === 'Senior Sales Engineer' && al && /"old":\{"designation":[^}]*\},"new":\{"designation":"Senior Sales Engineer"\}/.test(al.details) && /Promotion letter/.test(al.details) && notes(E1, 'Your HR profile was updated') === 1, al && al.details);
  const loop = await call('PUT', `/hr/employees/${MGR}`, HR, { manager_id: E1 });
  check('Employee: a reporting loop (manager reporting to their own report) is refused', loop.status === 400, String(loop.status));
  const one = await call('GET', `/hr/employees/${E1}`, HR); const json = JSON.stringify(one.body);
  check('Employee profile: work, contact, leave balance; no salary, bank or password fields returned', one.status === 200 && one.body.leave && one.body.work && !/salary|bank_account|password/.test(json), Object.keys(one.body).join(','));
  const legacyCfg = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'hr_settings'").get().value);
  legacyCfg.rights[String(HRLEG)] = ['view_employees'];
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'hr_settings'").run(JSON.stringify(legacyCfg));
  const legacyProfile = await call('GET', `/hr/employees/${NEW}`, HRLEG);
  check('Compatibility: an existing HR view grant keeps its earlier unmasked field access until explicitly changed', legacyProfile.status === 200 && legacyProfile.body.personal_phone === '9800000001', `${legacyProfile.status} ${legacyProfile.body.personal_phone}`);
  const tnList = await call('GET', '/hr/employees?size=500', HRTN); const tnSee = await call('GET', `/hr/employees/${E1}`, HRTN); const tnEdit = await call('PUT', `/hr/employees/${E1}`, HRTN, { designation: 'x' });
  check('Scope: a Tamil Nadu-scoped HR user sees only Tamil Nadu employees and cannot open or edit a Karnataka one', tnList.status === 200 && tnList.body.rows.length >= 1 && tnList.body.rows.every((e) => e.state === 'Tamil Nadu') && tnSee.status === 404 && tnEdit.status === 404, `${tnList.body.rows.map((e) => e.state)} ${tnSee.status} ${tnEdit.status}`);
  const xEdit = await call('PUT', `/hr/employees/${E1}`, HRX, { designation: 'Exec edit' }); const xStat = await call('POST', `/hr/employees/${E1}/status`, HRX, { status: 'resigned' });
  check('HR Executive: may edit records but not change employment status (needs that right)', xEdit.status === 200 && xStat.status === 403 && xStat.body.code === 'HR_RIGHT_MISSING', `${xEdit.status} ${xStat.status}`);
  await call('PUT', `/hr/employees/${E1}`, HR, { designation: 'Senior Sales Engineer' });

  // ---------------- shifts
  const sh = await call('POST', '/hr/shifts', HR, { name: 'General 9:30', kind: 'general', start: '09:30', end: '18:30', break_minutes: 60, grace_minutes: 10, weekly_off: [0] });
  const SHIFT = sh.body.shifts && sh.body.shifts.find((s) => s.name === 'General 9:30').id;
  const night = await call('POST', '/hr/shifts', HR, { name: 'Night', kind: 'night', start: '22:00', end: '06:00', break_minutes: 30, grace_minutes: 15 });
  const badSh = await call('POST', '/hr/shifts', HR, { name: 'Bad', start: '25:00', end: '06:00' }); const exSh = await call('POST', '/hr/shifts', HRX, { name: 'Exec', start: '09:00', end: '17:00' });
  check('Shift: created with start, end, break, grace and weekly off (night shift across midnight allowed); invalid time and missing right refused', sh.status === 201 && SHIFT && night.status === 201 && badSh.status === 400 && exSh.status === 403, `${sh.status} ${night.status} ${badSh.status} ${exSh.status}`);
  const asg = await call('POST', '/hr/shift-assignments', HR, { shift_id: SHIFT, user_ids: [E1, E2, MGR, ETN], effective_from: day(-40), reason: 'Standard office shift' });
  const noReason = await call('POST', '/hr/shift-assignments', HR, { shift_id: SHIFT, user_ids: [E1], effective_from: day(-40) });
  check('Shift: assigned with an effective date and reason; the history records old -> new; employees are told; reason required', asg.status === 201 && asg.body.assigned === 4 && asg.body.history.length >= 4 && notes(E1, 'Your shift has changed') === 1 && noReason.status === 400, `${asg.status} ${asg.body.assigned} ${noReason.status}`);

  // ---------------- attendance status
  const d1 = pastWorkday(1); const d2 = pastWorkday(2); const d3 = pastWorkday(3); const d4 = pastWorkday(4); const d5 = pastWorkday(5); const d6 = pastWorkday(6);
  const A = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at, check_in_lat, check_in_lng, checkout_method) VALUES (?,?,?,?,?, '[]', ?, ?, ?, ?)");
  A.run(E1, d1, at(d1, '09:35'), at(d1, '18:40'), 'checked_out', now, null, null, null); // within grace: present
  A.run(E1, d2, at(d2, '10:05'), at(d2, '18:35'), 'checked_out', now, null, null, null); // late 35 min
  A.run(E1, d3, at(d3, '09:30'), at(d3, '17:00'), 'checked_out', now, null, null, null); // early 90 min
  A.run(E1, d4, at(d4, '09:30'), at(d4, '12:00'), 'checked_out', now, null, null, null); // half day
  A.run(E1, d5, at(d5, '09:30'), null, 'checked_in', now, null, null, null); // missing punch
  A.run(E2, d1, at(d1, '09:20'), at(d1, '18:30'), 'checked_out', now, 12.30, 76.65, null); // GPS far from Bengaluru
  // d6 for E1: no row -> absent
  const att = await call('GET', `/hr/attendance?from=${d6}&to=${d1}&user_id=${E1}`, HR);
  const byDate = Object.fromEntries((att.body.rows || []).map((r) => [r.date, r]));
  check('Status: within the grace period = Present; after it = Late with minutes from shift start', byDate[d1] && byDate[d1].status === 'present' && !byDate[d1].late && byDate[d2].late && byDate[d2].late_minutes === 35, JSON.stringify([byDate[d1] && byDate[d1].status, byDate[d2] && byDate[d2].late_minutes]));
  check('Status: leaving before the shift end = Early departure; below the half-day minutes = Half day', byDate[d3].early && byDate[d3].early_minutes === 90 && byDate[d4].status === 'half_day', JSON.stringify([byDate[d3].early_minutes, byDate[d4].status]));
  check('Status: a check-in without a check-out on a past day = Missing punch (never a full day); no punch on a working day = Absent', byDate[d5].status === 'missing_punch' && byDate[d5].worked_minutes === 0 && byDate[d6].status === 'absent', JSON.stringify([byDate[d5].status, byDate[d6].status]));
  const sun = (() => { for (let i = 1; i < 8; i++) if (dow(day(-i)) === 0) return day(-i); return null; })();
  const sunRow = (await call('GET', `/hr/attendance?from=${sun}&to=${sun}&user_id=${E1}`, HR)).body.rows[0];
  check('Status: the weekly off is not absent', sunRow && sunRow.status === 'weekly_off', sunRow && sunRow.status);
  await call('PUT', '/hr/settings', HR, { work_locations: [{ name: 'Bengaluru office', lat: 12.9716, lng: 77.5946, radius_m: 300 }], gps_required: true });
  const gps = (await call('GET', `/hr/attendance?from=${d1}&to=${d1}&user_id=${E2}`, HR)).body.rows[0];
  const e1gps = (await call('GET', `/hr/attendance?from=${d1}&to=${d1}&user_id=${E1}`, HR)).body.rows[0];
  check('GPS: a punch far from every approved location is flagged "failed" for review (not blocked or changed); no GPS when required = unverified', gps.location.status === 'failed' && /km|m from Bengaluru office/.test(gps.location.note) && gps.status === 'present' && e1gps.location.status === 'unverified', JSON.stringify([gps.location, e1gps.location]));
  await call('PUT', `/hr/employees/${E2}`, HR, { allowed_outside: true });
  const gps2 = (await call('GET', `/hr/attendance?from=${d1}&to=${d1}&user_id=${E2}`, HR)).body.rows[0];
  check('GPS: an employee allowed to work outside is shown as "outside allowed"', gps2.location.status === 'outside_allowed', gps2.location.status);
  await call('PUT', '/hr/settings', HR, { gps_required: false });
  const svc = require('../services/hr-panel');
  const emp1 = svc.empRow(E1); const todayD = day(0);
  const early = svc.dayRecord(emp1, todayD, { now: at(todayD, '10:30') }); const later = svc.dayRecord(emp1, todayD, { now: at(todayD, '23:50') });
  check('Status: nobody is Absent for today before the attendance cut-off (shift end by default, no universal 11:00 cut-off); after it they are', dow(todayD) === 0 ? (early.status === 'weekly_off') : (early.status === 'not_yet' && later.status === 'absent'), `${early.status} ${later.status}`);
  const lateFilter = await call('GET', `/hr/attendance?from=${d6}&to=${d1}&status=late`, HR);
  check('Filter: attendance filters by status (late)', lateFilter.status === 200 && lateFilter.body.rows.length >= 1 && lateFilter.body.rows.every((r) => r.late), String(lateFilter.body.rows && lateFilter.body.rows.length));

  const allAtt = await call('GET', `/hr/attendance?from=${d6}&to=${d1}`, HR); const p1 = await call('GET', `/hr/attendance?from=${d6}&to=${d1}&page=1&size=10`, HR); const p2 = await call('GET', `/hr/attendance?from=${d6}&to=${d1}&page=2&size=10`, HR);
  check('Paging: the attendance list is paged on the server (10 per page, same total, no overlap)', p1.status === 200 && p1.body.rows.length === Math.min(10, allAtt.body.total) && p1.body.total === allAtt.body.total && p1.body.page === 1 && (allAtt.body.total <= 10 || !p2.body.rows.some((r) => p1.body.rows.some((q) => q.user_id === r.user_id && q.date === r.date))), `${p1.body.rows && p1.body.rows.length}/${allAtt.body.total}`);

  // ---------------- corrections
  const cr = await call('POST', '/hr/corrections', E1, { work_date: d5, kind: 'missed_check_out', requested_check_out: '18:45', reason: 'Phone battery died at the site' });
  const dupCr = await call('POST', '/hr/corrections', E1, { work_date: d5, kind: 'missed_check_out', requested_check_out: '18:45', reason: 'Again please' });
  const fut = await call('POST', '/hr/corrections', E1, { work_date: day(2), kind: 'other', requested_check_in: '09:30', reason: 'future date' });
  check('Correction: the employee requests it with the reason; one open request per date; future dates refused; HR is told', cr.status === 201 && cr.body.status === 'pending' && dupCr.status === 409 && fut.status === 400 && notes(HR, 'Attendance correction%') >= 1, `${cr.status} ${dupCr.status} ${fut.status}`);
  const rowBefore = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(E1, d5);
  check('Correction: a pending request does not change the attendance', rowBefore.check_out_at == null);
  const selfC = await call('POST', '/hr/corrections', HR, { work_date: d1, kind: 'missed_check_in', requested_check_in: '09:30', reason: 'HR own day test' });
  const selfD = await call('POST', `/hr/corrections/${selfC.body.id}/decision`, HR, { decision: 'approve' });
  check('Correction: nobody approves their own correction', selfD.status === 403 && selfD.body.code === 'HR_SELF_APPROVAL', `${selfC.status} ${selfD.status}`);
  const info = await call('POST', `/hr/corrections/${cr.body.id}/decision`, HR, { decision: 'request_info', note: 'Attach the site visit report' });
  const reply = await call('POST', `/hr/corrections/${cr.body.id}/reply`, E1, { reply: 'Visit report sent to my manager' });
  check('Correction: HR asks for more information; the employee replies and it returns to pending', info.status === 200 && info.body.status === 'info_requested' && reply.status === 200 && reply.body.status === 'pending' && notes(E1, 'More information needed%') === 1, `${info.status} ${reply.status}`);
  const rej0 = await call('POST', `/hr/corrections/${cr.body.id}/decision`, HR, { decision: 'reject' });
  const ap = await call('POST', `/hr/corrections/${cr.body.id}/decision`, HR, { decision: 'approve', note: 'Report seen' });
  const rowAfter = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(E1, d5);
  const rec5 = (await call('GET', `/hr/attendance?from=${d5}&to=${d5}&user_id=${E1}`, HR)).body.rows[0];
  check('Correction: rejection needs a reason; approval updates the punch, keeps the original values and recomputes the status', rej0.status === 400 && ap.status === 200 && rowAfter.check_out_at === at(d5, '18:45') && rowAfter.original_check_in_at === at(d5, '09:30') && rowAfter.original_check_out_at == null && rec5.status === 'present' && rec5.corrected, `${rej0.status} ${ap.status} ${rec5.status}`);
  const aud = db.prepare("SELECT details FROM audit_logs WHERE action = 'hr_correction_approved' ORDER BY id DESC").get();
  check('Correction: the audit records old and new values, reason and approver; the employee is told', aud && /"old"/.test(aud.details) && /"approver"/.test(aud.details) && notes(E1, 'Attendance correction approved') === 1);
  const noPunch = await call('POST', '/hr/corrections', E1, { work_date: d6, kind: 'marked_absent', requested_check_in: '09:30', requested_check_out: '18:30', reason: 'Was at the customer site all day' });
  const apNo = await call('POST', `/hr/corrections/${noPunch.body.id}/decision`, HR2, { decision: 'approve' });
  const rec6 = (await call('GET', `/hr/attendance?from=${d6}&to=${d6}&user_id=${E1}`, HR)).body.rows[0];
  check('Correction: "incorrectly marked absent" on a day with no punch creates the attendance only on approval', noPunch.status === 201 && apNo.status === 200 && rec6.status === 'present' && rec6.corrected, `${noPunch.status} ${apNo.status} ${rec6.status}`);

  // ---------------- leave
  const b0 = (await call('GET', '/hr/me', E1)).body.leave.types.find((t) => t.code === 'CL');
  const fd1 = futureWorkday(10); let fd2 = fd1; for (let i = 1; i < 6; i++) { const d = new Date(Date.parse(`${fd1}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10); if (dow(d) !== 0) { fd2 = d; break; } }
  const lv = await call('POST', '/hr/leave', E1, { leave_code: 'CL', start_date: fd1, end_date: fd2, reason: 'Family function' });
  const b1 = (await call('GET', '/hr/me', E1)).body.leave.types.find((t) => t.code === 'CL');
  check('Leave: applied with type, dates and reason; days skip weekly offs; it goes to the reporting manager first; pending shown in the balance', lv.status === 201 && lv.body.days_count === 2 && lv.body.stage === 'with_manager' && notes(MGR, 'Leave request%') === 1 && b1.pending === 2 && b1.available === b0.available - 2, `${lv.status} ${lv.body.days_count} ${lv.body.stage} ${JSON.stringify(b1)}`);
  const ov = await call('POST', '/hr/leave', E1, { leave_code: 'SL', start_date: fd2, end_date: fd2, reason: 'Overlap test' });
  const big = await call('POST', '/hr/leave', E1, { leave_code: 'SL', start_date: futureWorkday(30), end_date: new Date(Date.parse(`${futureWorkday(30)}T00:00:00Z`) + 20 * DAY).toISOString().slice(0, 10), reason: 'Too many days' });
  check('Leave: overlapping dates refused; more than the balance refused', ov.status === 409 && ov.body.code === 'LEAVE_OVERLAP' && big.status === 400 && big.body.code === 'INSUFFICIENT_BALANCE', `${ov.status} ${big.status}`);
  const hrFirst = await call('POST', `/hr/leave/${lv.body.id}/decision`, HR, { decision: 'approve' });
  const mgrOk = await call('POST', `/hr/leave/${lv.body.id}/decision`, MGR, { decision: 'approve', step: 'manager', note: 'OK from me' });
  check('Leave: HR cannot skip the manager step; the manager approves and HR is told', hrFirst.status === 403 && hrFirst.body.code === 'HR_MANAGER_STEP' && mgrOk.status === 200 && mgrOk.body.stage === 'with_hr_approval' && notes(HR, 'Leave to approve%') >= 1, `${hrFirst.status} ${mgrOk.status} ${mgrOk.body.stage}`);
  const xAp = await call('POST', `/hr/leave/${lv.body.id}/decision`, HRX, { decision: 'approve' });
  const hrOk = await call('POST', `/hr/leave/${lv.body.id}/decision`, HR, { decision: 'approve' });
  const b2 = (await call('GET', '/hr/me', E1)).body.leave.types.find((t) => t.code === 'CL');
  check('Leave: an HR Executive (no approve right) cannot approve; HR approves; used +2, pending 0; the employee is told', xAp.status === 403 && hrOk.status === 200 && hrOk.body.status === 'approved' && b2.used === 2 && b2.pending === 0 && notes(E1, 'Leave request approved') === 1, `${xAp.status} ${hrOk.status} ${JSON.stringify(b2)}`);
  const lvRow = svc.dayRecord(svc.empRow(E1), fd1, {});
  check('Leave: an approved leave day shows as On leave in attendance', lvRow.status === 'on_leave', lvRow.status);
  const hrLv = await call('POST', '/hr/leave', HR, { leave_code: 'CL', start_date: futureWorkday(15), reason: 'HR own leave' });
  const hrSelf = await call('POST', `/hr/leave/${hrLv.body.id}/decision`, HR, { decision: 'approve' });
  const hr2Ok = await call('POST', `/hr/leave/${hrLv.body.id}/decision`, HR2, { decision: 'approve' });
  check('Leave: nobody approves their own leave; another HR approver can', hrSelf.status === 403 && hrSelf.body.code === 'HR_SELF_APPROVAL' && hr2Ok.status === 200, `${hrSelf.status} ${hr2Ok.status}`);
  const lv2 = await call('POST', '/hr/leave', E2, { leave_code: 'SL', start_date: futureWorkday(20), reason: 'Doctor visit', half_day: true });
  const mRej0 = await call('POST', `/hr/leave/${lv2.body.id}/decision`, MGR, { decision: 'reject', step: 'manager' });
  const mRej = await call('POST', `/hr/leave/${lv2.body.id}/decision`, MGR, { decision: 'reject', step: 'manager', note: 'Quarter-end review day' });
  check('Leave: half day counts 0.5; a rejection needs a reason; manager rejection ends the request and the employee is told', lv2.body.days_count === 0.5 && mRej0.status === 400 && mRej.status === 200 && mRej.body.status === 'rejected' && notes(E2, 'Leave request rejected') === 1, `${lv2.body.days_count} ${mRej0.status} ${mRej.status}`);
  const lv3 = await call('POST', '/hr/leave', E2, { leave_code: 'CL', start_date: futureWorkday(25), reason: 'Withdraw me' });
  const wd = await call('POST', `/hr/leave/${lv3.body.id}/cancel`, E2); const wdOther = await call('POST', `/hr/leave/${lv2.body.id}/cancel`, E1);
  check('Leave: the employee withdraws their own pending request; not someone else\'s', wd.status === 200 && wdOther.status === 404, `${wd.status} ${wdOther.status}`);
  await call('PUT', '/hr/settings', HR, { leave_hr_verify_step: true });
  const lv4 = await call('POST', '/hr/leave', ETN, { leave_code: 'EL', start_date: futureWorkday(12), reason: 'Travel home' });
  const ver = await call('POST', `/hr/leave/${lv4.body.id}/decision`, HRTN, { decision: 'verify' });
  const fin4 = await call('POST', `/hr/leave/${lv4.body.id}/decision`, HR2, { decision: 'approve' });
  check('Leave: with no manager and HR verification on, it goes HR verify -> HR approve (two people)', lv4.body.stage === 'with_hr_verification' && ver.status === 200 && ver.body.stage === 'with_hr_approval' && ver.body.hr_verified_by === Number(HRTN) && fin4.status === 200 && fin4.body.status === 'approved', `${lv4.body.stage} ${ver.status} ${fin4.status}`);
  await call('PUT', '/hr/settings', HR, { leave_hr_verify_step: false });
  const adj0 = await call('POST', '/hr/leave/adjustments', HR, { user_id: E1, leave_code: 'CL', delta: 1.5, reason: 'x' });
  const adj = await call('POST', '/hr/leave/adjustments', HR, { user_id: E1, leave_code: 'CL', delta: 1.5, reason: 'Comp for Sunday expo' });
  const adjSelf = await call('POST', '/hr/leave/adjustments', HR, { user_id: HR, leave_code: 'CL', delta: 5, reason: 'Give myself leave' });
  const adjX = await call('POST', '/hr/leave/adjustments', HRX, { user_id: E1, leave_code: 'CL', delta: 1, reason: 'Exec adjusting' });
  check('Balance: an adjustment needs a reason, is audited, never on your own balance, and needs the adjust right', adj0.status === 400 && adj.status === 201 && adj.body.types.find((t) => t.code === 'CL').available === b2.available + 1.5 && adjSelf.status === 403 && adjX.status === 403 && audits('hr_leave_balance_adjusted') === 1, `${adj0.status} ${adj.status} ${adjSelf.status} ${adjX.status}`);

  // ---------------- holidays
  const hd = await call('POST', '/hr/holidays', HR, { name: 'Sample State Day', holiday_date: fd2, kind: 'state', state: 'Karnataka', description: 'Sample holiday' });
  const hdDup = await call('POST', '/hr/holidays', HR, { name: 'Same', holiday_date: fd2, kind: 'state', state: 'Karnataka' });
  const hdX = await call('POST', '/hr/holidays', HRX, { name: 'Exec day', holiday_date: futureWorkday(40) });
  check('Holiday: created for a state; duplicates refused; needs the holiday right; employees of that state are told, others not', hd.status === 201 && hdDup.status === 409 && hdX.status === 403 && notes(E1, 'Holiday:%') === 1 && notes(ETN, 'Holiday:%') === 0, `${hd.status} ${hdDup.status} ${hdX.status}`);
  const hRow = svc.dayRecord(svc.empRow(E2), fd2, {}); const tnRow = svc.dayRecord(svc.empRow(ETN), fd2, {});
  check('Holiday: the day shows as Holiday for Karnataka staff and not for Tamil Nadu', hRow.status === 'holiday' && tnRow.status !== 'holiday', `${hRow.status} ${tnRow.status}`);
  const hl = await call('POST', '/hr/leave', E2, { leave_code: 'CL', start_date: fd1, end_date: fd2, reason: 'Around the holiday' });
  check('Holiday: leave over a holiday does not count the holiday', hl.status === 201 && hl.body.days_count === 1, `${hl.status} ${hl.body.days_count}`);
  const myH = (await call('GET', `/hr/holidays?year=${fd2.slice(0, 4)}`, E1)).body.holidays; // the holiday's own year (late December it is next year)
  check('Holiday: an employee sees the holidays that apply to them', myH.length >= 1 && myH.every((h) => !h.state || h.state === 'Karnataka'));

  // ---------------- documents
  const fd = new FormData(); fd.append('category', 'identity'); fd.append('file', new Blob([Buffer.from('%PDF-1.4 sample id')], { type: 'application/pdf' }), 'sample-id.pdf');
  const up = await fetch(`${server.baseUrl}/api/hr/employees/${E1}/documents`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(HR)}` }, body: fd });
  const upJ = await up.json(); const docId = upJ[0] && upJ[0].id;
  const fdX = new FormData(); fdX.append('category', 'identity'); fdX.append('file', new Blob([Buffer.from('%PDF-1.4')], { type: 'application/pdf' }), 'x.pdf');
  const upSE = await fetch(`${server.baseUrl}/api/hr/employees/${E1}/documents`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(E2)}` }, body: fdX });
  const getHR = await fetch(`${server.baseUrl}/api/hr/documents/${docId}`, { headers: { Cookie: `tp_token=${tokenFor(HR)}` } });
  const getOwn = await fetch(`${server.baseUrl}/api/hr/documents/${docId}`, { headers: { Cookie: `tp_token=${tokenFor(E1)}` } });
  const getOther = await fetch(`${server.baseUrl}/api/hr/documents/${docId}`, { headers: { Cookie: `tp_token=${tokenFor(E2)}` } });
  check('Documents: HR uploads an identity document; only authorised HR opens it (the employee and colleagues are refused); viewing is audited', up.status === 201 && upSE.status === 403 && getHR.status === 200 && getOwn.status === 403 && getOther.status === 403 && audits('hr_document_viewed') >= 1, `${up.status} ${upSE.status} ${getHR.status} ${getOwn.status} ${getOther.status}`);
  const fdL = new FormData(); fdL.append('category', 'leave'); fdL.append('file', new Blob([Buffer.from('%PDF-1.4 med')], { type: 'application/pdf' }), 'medical.pdf');
  const upL = await fetch(`${server.baseUrl}/api/hr/employees/${E1}/documents`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(E1)}` }, body: fdL });
  const fdBad = new FormData(); fdBad.append('category', 'leave'); fdBad.append('file', new Blob([Buffer.from('MZ')], { type: 'application/x-msdownload' }), 'x.exe');
  const upBad = await fetch(`${server.baseUrl}/api/hr/employees/${E1}/documents`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(E1)}` }, body: fdBad });
  check('Documents: an employee attaches a leave document to their own record; non PDF / image files are refused', upL.status === 201 && upBad.status === 400, `${upL.status} ${upBad.status}`);

  // ---------------- exit + deactivation
  const lwdFuture = day(5);
  const exNo = await call('POST', `/hr/employees/${E2}/status`, HR, { status: 'resigned', resignation_date: day(-25) });
  const ex1 = await call('POST', `/hr/employees/${E2}/status`, HR, { status: 'resigned', resignation_date: day(-25), last_working_day: lwdFuture, exit_reason: 'Higher studies', clearance_status: 'in_progress' });
  const early2 = await call('POST', `/hr/employees/${E2}/deactivate`, HR);
  const stillOn = db.prepare('SELECT is_active, account_status FROM users WHERE id = ?').get(E2);
  check('Exit: needs the last working day and reason; before that date the account stays active and early deactivation is refused', exNo.status === 400 && ex1.status === 200 && /scheduled/.test(ex1.body.exit.deactivation_status) && early2.status === 409 && early2.body.code === 'HR_DEACTIVATION_EARLY' && Number(stillOn.is_active) === 1, `${exNo.status} ${ex1.status} ${early2.status} ${ex1.body.exit && ex1.body.exit.deactivation_status}`);
  const selfSt = await call('POST', `/hr/employees/${HR}/status`, HR, { status: 'resigned', last_working_day: day(-1), exit_reason: 'self' });
  check('Exit: nobody changes their own employment status', selfSt.status === 403 && selfSt.body.code === 'HR_SELF', String(selfSt.status));
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES ('ENQ-HR1','Cust','Sample Co','9800000099','Karnataka','Mysuru','Mysuru','Website','Band Sealer','assigned',?,?)").run(E2, now);
  db.prepare('UPDATE hr_profiles SET last_working_day = ? WHERE user_id = ?').run(day(-1), E2);
  const sw = svc.runHrSweep(); const after = db.prepare('SELECT is_active, account_status FROM users WHERE id = ?').get(E2);
  const lead = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-HR1'").get();
  check('Exit: after the last working day the sweep deactivates the login through the existing workflow (history kept, open enquiries to the manager)', sw.deactivated === 1 && Number(after.is_active) === 0 && after.account_status === 'deactivated' && Number(lead.owner_id) !== Number(E2) && db.prepare("SELECT COUNT(*) n FROM attendance WHERE user_id = ?").get(E2).n >= 1 && audits('deactivated') >= 1, `${JSON.stringify(sw)} ${JSON.stringify(after)} ${lead.owner_id}`);
  const exits = await call('GET', '/hr/exits', HR);
  check('Exit: the exit list shows status, last working day, clearance and account state', exits.status === 200 && exits.body.rows.some((e) => e.id === Number(E2) && e.exit.deactivation_status === 'deactivated' && e.exit.clearance_status === 'in_progress'));

  // ---------------- dashboard, team, reports, export, sweep, audit
  const dash = (await call('GET', `/hr/dashboard?period=custom&from=${d6}&to=${d1}`, HR)).body;
  const card = (k) => dash.cards.find((c) => c.key === k).value;
  check('Dashboard: cards come from the records (late, early, missing punches in the period; pending leave and corrections)', card('late') >= 1 && card('early') >= 1 && card('total') >= 8 && typeof card('leave_pending') === 'number', JSON.stringify(dash.cards.map((c) => [c.key, c.value])));
  const meM = (await call('GET', '/hr/me', MGR)).body;
  check('Team: a reporting manager sees their team (members, team leave, today) on My leave & attendance', meM.team && meM.team.members.some((m) => m.id === Number(E1)) && Array.isArray(meM.team.today));
  const mgrHr = await call('GET', '/hr/employees', MGR);
  check('Team: a manager without HR rights still has no HR panel', mgrHr.status === 403, String(mgrHr.status));
  const kinds = ['daily', 'monthly', 'summary', 'late', 'early', 'missing', 'leave_use', 'leave_balance', 'department', 'branch', 'joining', 'exit', 'corrections', 'shift'];
  const reps = []; for (const k of kinds) reps.push(await call('GET', `/hr/reports?kind=${k}&from=${d6}&to=${d1}`, HR));
  check('Reports: all 14 HR reports load from records', reps.every((r) => r.status === 200 && Array.isArray(r.body.columns)) && reps[3].body.rows.length >= 1, reps.map((r) => `${r.status}:${r.body.rows ? r.body.rows.length : '-'}`).join(' '));
  await call('PUT', '/hr/settings', SA, { rights: { [HRX]: ['view_employees', 'view_reports'] }, reason: 'Test report export restriction', confirmed: true });
  const csv = await call('GET', `/hr/reports/export?kind=late&from=${d6}&to=${d1}&format=csv`, HR); const pdf = await call('GET', `/hr/reports/export?kind=summary&from=${d6}&to=${d1}&format=pdf`, HR);
  const exX = await call('GET', `/hr/reports/export?kind=late&format=csv`, HRX); const exSE = await call('GET', `/hr/reports?kind=daily`, SE);
  check('Export: CSV and printable PDF for users with the export right (audited); without it refused; non-HR cannot load reports', csv.status === 200 && /Minutes late/.test(csv.text) && pdf.status === 200 && /<table>/.test(pdf.text) && exX.status === 403 && exSE.status === 403 && audits('hr_report_exported') === 2, `${csv.status} ${pdf.status} ${exX.status} ${exSE.status}`);
  const yd = day(-1);
  db.prepare('DELETE FROM attendance WHERE user_id = ?').run(MGR);
  A.run(MGR, yd, at(yd, '09:31'), null, 'checked_in', now, null, null, null);
  for (const d of [d2, d3, d4]) if (d !== yd) A.run(MGR, d, at(d, '10:15'), at(d, '18:45'), 'checked_out', now, null, null, null);
  const s1 = svc.runHrSweep(); const s2 = svc.runHrSweep();
  check('Sweep: a missing punch yesterday tells the employee; 3 lates in 30 days tell HR; once only (second run sends nothing new)', s1.missing >= 1 && notes(MGR, 'Missing punch') === 1 && s1.late_repeat >= 1 && notes(HR, 'Repeated late arrivals%') === 1 && s2.missing === 0 && s2.late_repeat === 0 && s2.deactivated === 0, JSON.stringify([s1, s2]));
  const centralRole = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'employment-status-exit', target_type: 'role', target_id: 'hr_admin', actions: [], reason: 'Limit HR administrator role for this test', confirmed: true });
  const deniedRoleStatus = await call('POST', `/hr/employees/${E1}/status`, HR, { status: 'active' });
  check('Control Centre role permission: HR role restriction is enforced by direct API access', centralRole.status === 200 && deniedRoleStatus.status === 403 && deniedRoleStatus.body.code === 'HR_RIGHT_MISSING', `${centralRole.status} ${deniedRoleStatus.status}`);
  await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'employment-status-exit', target_type: 'role', target_id: 'hr_admin', actions: null, reason: 'Restore HR administrator role inheritance', confirmed: true });
  const centralStatus = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'employment-status-exit', target_type: 'employee', target_id: HR2, actions: [], reason: 'Restrict the test employee status action', confirmed: true });
  const deniedStatus = await call('POST', `/hr/employees/${E1}/status`, HR2, { status: 'active' });
  const centralSensitive = await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'sensitive-employee-fields', target_type: 'employee', target_id: HRX, actions: ['E'], reason: 'Permit editing only in test', confirmed: true });
  const maskedProfile = await call('GET', `/hr/employees/${E1}`, HRX); const deniedSensitiveEdit = await call('PUT', `/hr/employees/${E1}`, HRX, { personal_phone: '9876543210' });
  const deptScope = await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-15', target_type: 'employee', target_id: HRX, scope_key: 'department_wise', reason: 'Limit test HR access to its department', confirmed: true });
  const deptEmployees = await call('GET', '/hr/employees?size=500', HRX);
  check('Control Centre: employee-specific HR action changes deny direct API requests; sensitive fields remain masked and cannot be edited without view access', centralStatus.status === 200 && deniedStatus.status === 403 && deniedStatus.body.code === 'HR_RIGHT_MISSING' && centralSensitive.status === 200 && maskedProfile.status === 200 && maskedProfile.body.personal_phone !== '9800000001' && deniedSensitiveEdit.status === 403, `${centralStatus.status} ${deniedStatus.status} ${centralSensitive.status} ${deniedSensitiveEdit.status}`);
  check('Control Centre scope: department-wise employee restriction applies to direct HR APIs and is audited', deptScope.status === 200 && deptEmployees.status === 200 && deptEmployees.body.rows.every((x) => x.department === 'HR') && !deptEmployees.body.rows.some((x) => x.id === E1), `${deptScope.status} ${deptEmployees.body.rows.map((x) => x.department).join(',')}`);
  await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'employment-status-exit', target_type: 'employee', target_id: HR2, actions: null, reason: 'Restore test role inheritance', confirmed: true });
  await call('PATCH', '/admin/control-centre/feature-permissions', SA, { panel_id: '2-15', feature_id: 'sensitive-employee-fields', target_type: 'employee', target_id: HRX, actions: null, reason: 'Restore test field inheritance', confirmed: true });
  await call('PATCH', '/admin/control-centre/data-scope', SA, { panel_id: '2-15', target_type: 'employee', target_id: HRX, scope_key: null, reason: 'Restore test scope inheritance', confirmed: true });
  // 12 Dec 2026: with a department filter the pending leave / correction cards equal the lists they open (own requests excluded).
  {
    const pendLeave = db.prepare("SELECT DISTINCT u.department d FROM employee_leaves l JOIN users u ON u.id = l.user_id WHERE l.status = 'pending' AND u.department IS NOT NULL").all().map((r) => r.d);
    const depts = [...new Set([...pendLeave, ...db.prepare("SELECT DISTINCT department d FROM users WHERE department IS NOT NULL LIMIT 3").all().map((r) => r.d)])].slice(0, 4);
    const out = []; let ok = depts.length > 0;
    for (const d of depts) {
      const dash = await call('GET', `/hr/dashboard?department=${encodeURIComponent(d)}`, HR); const card = (k) => dash.body.cards.find((c) => c.key === k).value;
      const lv = await call('GET', `/hr/leave?status=pending&department=${encodeURIComponent(d)}`, HR); const cr = await call('GET', `/hr/corrections?status=pending&department=${encodeURIComponent(d)}`, HR);
      const crN = cr.body.rows.filter((c) => !c.own).length;
      out.push(`${d}: leave ${card('leave_pending')}/${lv.body.rows.length} corr ${card('corr_pending')}/${crN}`);
      ok = ok && dash.status === 200 && card('leave_pending') === lv.body.rows.length && card('corr_pending') === crN && lv.body.rows.every((l) => db.prepare('SELECT department FROM users WHERE id = ?').get(l.user_id).department === d);
    }
    check('Dashboard filters: pending leave and correction cards follow the department filter and equal the lists they open', ok, out.join(' | '));
  }
  check('Audit: employee create / update / status, shifts, corrections, leave decisions, holidays and settings are audited', audits('hr_employee_created') === 1 && audits('hr_employee_updated') >= 2 && audits('hr_employee_status_changed') >= 1 && audits('hr_shift_assigned') >= 4 && audits('hr_correction_approved') === 2 && audits('hr_leave_approved') >= 3 && audits('hr_holiday_created') === 1 && audits('hr_permissions_changed') >= 2 && audits('hr_settings_changed') >= 1);
}

run().catch((e) => { console.error(e); results.push(false); }).finally(async () => {
  if (server) await tb.stopChild(server.child);
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exit(results.length - p ? 1 : 0);
});
