'use strict';

/**
 * HRMS policy settings (H4 attendance, H5 leave). Stored in app_settings; every change is audited.
 *
 * No company policy is invented here:
 *  - Leave: until HR saves a policy, the entitlements the code already used are kept (marked
 *    "built-in, pending HR confirmation"), so balances do not change on deployment.
 *  - Attendance: until HR saves a policy there is NO shift, grace, required hours or weekly off.
 *    Lateness keeps the existing LATE_CUTOFF behaviour and required / overtime / shortfall are
 *    reported as "not configured" rather than guessed.
 */

const db = require('../db');

const LEAVE_KEY = 'hrms_leave_policy';
const ATTENDANCE_KEY = 'hrms_attendance_policy';
// The values the leave module has always used (routes/hrms.js). Kept as the fallback, not a new policy.
const BUILT_IN_LEAVE = { annual_paid_allowance: 18, casual_allowance: 12, paid_allowance: 15 };

class PolicyError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new PolicyError(status, message); };
const isHrAdmin = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin' || u.role === 'hr_admin' || u.tier === 'hr_admin');

function readSetting(key) {
  try {
    const row = db.prepare('SELECT value, updated_by, updated_at FROM app_settings WHERE key = ?').get(key);
    if (!row) return null;
    return { value: JSON.parse(row.value), updated_by: row.updated_by, updated_at: row.updated_at };
  } catch (_) { return null; }
}
function writeSetting(key, value, actorId) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(key, JSON.stringify(value), actorId, Date.now());
}
function auditChange(actorId, action, before, after) {
  // audit() serialises the details object itself.
  try { require('../routes/audit-log').audit(actorId, action, 'hrms_policy', action, { before, after }); } catch (err) { console.warn('[hrms-policy] audit not saved:', err.message); }
}

/* ----------------------------------------------------------------------------- leave (H5) */
function getLeavePolicy() {
  const s = readSetting(LEAVE_KEY);
  if (s && s.value) return { ...BUILT_IN_LEAVE, ...s.value, source: 'configured', updated_by: s.updated_by, updated_at: s.updated_at };
  return { ...BUILT_IN_LEAVE, source: 'built_in_pending_confirmation' };
}
function leaveAllowance(field) { return Number(getLeavePolicy()[field]); }

function setLeavePolicy(actor, body = {}) {
  if (!isHrAdmin(actor)) fail(403, 'Only Super Admin or HR Admin can change the leave policy');
  const out = {};
  for (const k of Object.keys(BUILT_IN_LEAVE)) {
    const v = Number(body[k]);
    if (body[k] === undefined || body[k] === null || body[k] === '' || !Number.isFinite(v) || v < 0 || v > 365 || Math.round(v * 2) !== v * 2) fail(400, `${k} must be a number of days from 0 to 365 (half days allowed)`);
    out[k] = v;
  }
  if (out.casual_allowance > out.annual_paid_allowance || out.paid_allowance > out.annual_paid_allowance) fail(400, 'Casual and paid allowances cannot exceed the annual paid allowance (balances are capped by it)');
  const before = getLeavePolicy();
  writeSetting(LEAVE_KEY, out, actor.id);
  auditChange(actor.id, 'hrms_leave_policy_updated', before, out);
  return getLeavePolicy();
}

/* ----------------------------------------------------------------------------- attendance (H4) */
const hhmm = (s) => { if (!/^\d{2}:\d{2}$/.test(String(s || ''))) return null; const [h, m] = String(s).split(':').map(Number); return h < 24 && m < 60 ? h * 60 + m : null; };

function getAttendancePolicy() {
  const s = readSetting(ATTENDANCE_KEY);
  if (!s || !s.value) return { configured: false };
  return { configured: true, ...s.value, updated_by: s.updated_by, updated_at: s.updated_at };
}

function setAttendancePolicy(actor, body = {}) {
  if (!isHrAdmin(actor)) fail(403, 'Only Super Admin or HR Admin can change the attendance policy');
  const shift = hhmm(body.shift_start);
  if (shift === null) fail(400, 'shift_start must be a time HH:MM (24-hour)');
  const grace = Number(body.grace_minutes);
  if (!Number.isInteger(grace) || grace < 0 || grace > 240) fail(400, 'grace_minutes must be a whole number from 0 to 240');
  const req = Number(body.required_daily_minutes);
  if (!Number.isInteger(req) || req < 60 || req > 1440) fail(400, 'required_daily_minutes must be a whole number from 60 to 1440');
  const offs = Array.isArray(body.weekly_off_days) ? [...new Set(body.weekly_off_days.map(Number))] : null;
  if (!offs || offs.some((d) => !Number.isInteger(d) || d < 0 || d > 6) || offs.length > 6) fail(400, 'weekly_off_days must be a list of weekdays 0 (Sunday) to 6 (Saturday), not all seven');
  let halfDay = null;
  if (body.half_day_below_minutes !== undefined && body.half_day_below_minutes !== null && body.half_day_below_minutes !== '') {
    halfDay = Number(body.half_day_below_minutes);
    if (!Number.isInteger(halfDay) || halfDay < 1 || halfDay >= req) fail(400, 'half_day_below_minutes must be a whole number below the required daily minutes');
  }
  const out = { shift_start: body.shift_start, grace_minutes: grace, required_daily_minutes: req, weekly_off_days: offs.sort(), half_day_below_minutes: halfDay };
  const before = getAttendancePolicy();
  writeSetting(ATTENDANCE_KEY, out, actor.id);
  auditChange(actor.id, 'hrms_attendance_policy_updated', before, out);
  return getAttendancePolicy();
}

/** Late cutoff (minutes after midnight, Asia/Kolkata) from the policy, or null to keep LATE_CUTOFF. */
function lateCutoffMinutes() {
  const p = getAttendancePolicy();
  if (!p.configured) return null;
  const s = hhmm(p.shift_start);
  return s === null ? null : s + Number(p.grace_minutes || 0);
}

const weekday = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();
const todayIst = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

/**
 * Per-day attendance against the policy for one employee and month. Attendance minutes come from the
 * attendance table only (punch in/out, net of breaks as stored); work-log minutes are a separate measure.
 */
function attendanceSummary(userId, month) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) fail(400, 'month must be YYYY-MM');
  const policy = getAttendancePolicy();
  const user = db.prepare('SELECT id, name, branch_id FROM users WHERE id = ?').get(userId);
  if (!user) fail(404, 'Employee not found');
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const att = new Map(db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date LIKE ?').all(userId, `${month}%`).map((r) => [r.work_date, r]));
  const leaves = db.prepare(`SELECT start_date, end_date, days_count, leave_type FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?`).all(userId, `${month}-31`, `${month}-01`);
  let holidays = new Map();
  try {
    holidays = new Map(db.prepare(`SELECT event_date, title FROM company_events WHERE (is_corporate_holiday = 1 OR event_type = 'holiday') AND event_date LIKE ? AND (target_branch_id IS NULL OR target_branch_id = ?)`).all(`${month}%`, user.branch_id || 0).map((h) => [String(h.event_date).slice(0, 10), h.title]));
  } catch (_) { /* company_events may not exist in a minimal schema */ }
  const today = todayIst();
  const rows = []; const totals = { present: 0, absent: 0, on_leave: 0, holiday: 0, weekly_off: 0, late: 0, missing_punch_out: 0, half_day: 0, worked_minutes: 0, required_minutes: 0, overtime_minutes: 0, shortfall_minutes: 0 };
  for (let d = 1; d <= days; d += 1) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    if (date > today) break;
    const a = att.get(date);
    const onLeave = leaves.find((l) => l.start_date <= date && l.end_date >= date);
    const isHoliday = holidays.has(date);
    const isWeeklyOff = policy.configured && (policy.weekly_off_days || []).includes(weekday(date));
    // Net worked minutes exactly as the attendance screens compute them (check-out - check-in - breaks).
    const worked = a ? require('../routes/attendance').computeNetWorkDuration(a).minutes : 0;
    const openSession = a && !a.check_out_at && date < today;
    let status;
    if (a) status = openSession ? 'missing_punch_out' : 'present';
    else if (onLeave) status = 'on_leave';
    else if (isHoliday) status = 'holiday';
    else if (isWeeklyOff) status = 'weekly_off';
    else if (!policy.configured) status = 'no_record'; // without a weekly-off policy we cannot say it was a working day
    else status = date === today ? 'not_yet' : 'absent';
    const workingDay = policy.configured && !isHoliday && !isWeeklyOff && !onLeave;
    const required = workingDay ? Number(policy.required_daily_minutes) : (policy.configured ? 0 : null);
    let overtime = null; let shortfall = null; let halfDay = false;
    if (policy.configured && a && !openSession) {
      overtime = Math.max(0, worked - required);
      shortfall = workingDay ? Math.max(0, required - worked) : 0;
      halfDay = Boolean(workingDay && policy.half_day_below_minutes && worked < policy.half_day_below_minutes);
    } else if (policy.configured && status === 'absent') { overtime = 0; shortfall = required; }
    const late = a ? a.is_late === 1 : false;
    rows.push({ date, weekday: weekday(date), status, holiday: isHoliday ? holidays.get(date) : null, leave_type: onLeave ? onLeave.leave_type : null,
      check_in_at: a ? a.check_in_at : null, check_out_at: a ? a.check_out_at : null, worked_minutes: a ? worked : 0, late, half_day: halfDay,
      required_minutes: required, overtime_minutes: overtime, shortfall_minutes: shortfall });
    if (status === 'present' || status === 'missing_punch_out') totals.present += 1;
    if (status === 'absent') totals.absent += 1;
    if (status === 'on_leave') totals.on_leave += 1;
    if (status === 'holiday') totals.holiday += 1;
    if (status === 'weekly_off') totals.weekly_off += 1;
    if (status === 'missing_punch_out') totals.missing_punch_out += 1;
    if (late) totals.late += 1;
    if (halfDay) totals.half_day += 1;
    totals.worked_minutes += a ? worked : 0;
    if (required) totals.required_minutes += required;
    if (overtime) totals.overtime_minutes += overtime;
    if (shortfall) totals.shortfall_minutes += shortfall;
  }
  if (!policy.configured) { totals.required_minutes = null; totals.overtime_minutes = null; totals.shortfall_minutes = null; totals.absent = null; }
  return { user_id: userId, employee_name: user.name, month, timezone: 'Asia/Kolkata', policy, days: rows, totals,
    note: policy.configured ? null : 'Attendance policy not configured by HR: required hours, overtime, shortfall, weekly offs and absences are not calculated.' };
}

/* ----------------------------------------------------------------------------- daily work report (H7) */
const WORK_KEY = 'hrms_work_policy';
function getWorkPolicy() {
  const s = readSetting(WORK_KEY);
  if (!s || !s.value) return { configured: false, daily_report_required: false, report_deadline: null };
  return { configured: true, ...s.value, updated_by: s.updated_by, updated_at: s.updated_at };
}
function setWorkPolicy(actor, body = {}) {
  if (!isHrAdmin(actor)) fail(403, 'Only Super Admin or HR Admin can change the daily report policy');
  if (typeof body.daily_report_required !== 'boolean') fail(400, 'daily_report_required must be true or false');
  let deadline = null;
  if (body.daily_report_required) {
    if (hhmm(body.report_deadline) === null) fail(400, 'report_deadline must be a time HH:MM when daily reports are required');
    deadline = body.report_deadline;
  }
  const out = { daily_report_required: body.daily_report_required, report_deadline: deadline };
  const before = getWorkPolicy();
  writeSetting(WORK_KEY, out, actor.id);
  auditChange(actor.id, 'hrms_work_policy_updated', before, out);
  return getWorkPolicy();
}

module.exports = { PolicyError, getWorkPolicy, setWorkPolicy, BUILT_IN_LEAVE, getLeavePolicy, leaveAllowance, setLeavePolicy, getAttendancePolicy, setAttendancePolicy, lateCutoffMinutes, attendanceSummary };
