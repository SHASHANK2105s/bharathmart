'use strict';
/**
 * Working-day hours tied to sign-in / sign-out (owner, 4 Nov 2026: "once the salesperson clicks log out the hours
 * must reflect the total time").
 *
 *   Day total   first check-in to last check-out, minus breaks and time signed out ("away"). While the day is open
 *               the total runs up to now ("so far").
 *   Log out     "Check out & log out" ends the day. "Going out, keep my day open" (lunch, visit, travel) records an
 *               away period: not counted, and it closes by itself at the next sign-in that day.
 *   Come back   checking in again after a check-out the same day resumes the day; the gap is an away period.
 *   Forgot      a day never checked out (browser closed, idle sign-out, phone switched off) is closed every night
 *               after 23:30 IST, and any older open day at once, at the person's LAST CRM ACTIVITY that day (not at
 *               midnight, not at zero), flagged "Missed check-out" for the manager to review.
 * attendance.checkout_method: manual | logout | auto_last_activity.
 */
const db = require('../db');

const AWAY_TYPE = 'Signed out';
const IST = 5.5 * 3600 * 1000;
const NIGHT_CLOSE_MIN = 23 * 60 + 30;

let ready = false;
function ensureColumns() {
  if (ready) return;
  const cols = db.prepare('PRAGMA table_info(attendance)').all().map((c) => c.name);
  if (cols.length && !cols.includes('checkout_method')) { try { db.exec('ALTER TABLE attendance ADD COLUMN checkout_method TEXT'); } catch (_) {} }
  ready = true;
}

const istDate = (ts) => new Date(Number(ts) + IST).toISOString().slice(0, 10);
const istMinutes = (ts) => { const d = new Date(Number(ts) + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
/** End of the IST calendar day of `workDate` (YYYY-MM-DD) in epoch ms. */
const dayEnd = (workDate) => Date.parse(`${workDate}T23:59:59.999Z`) - IST;
const parse = (row) => { try { const b = JSON.parse(row.breaks || '[]'); return Array.isArray(b) ? b : []; } catch (_) { return []; } };

/** Worked time of an attendance row: { minutes, label, running, away_minutes, break_minutes }. */
function workedTime(row, now = Date.now()) {
  if (!row || !row.check_in_at) return { minutes: 0, label: '—', running: false, away_minutes: 0, break_minutes: 0 };
  const start = Number(row.check_in_at);
  let end = row.check_out_at ? Number(row.check_out_at) : null;
  let running = false;
  if (!end) {
    // An open day counts up to now while it is today; an older open day waits for the night close.
    if (row.work_date === istDate(now) || (row.user_id && (overnightOpenRow(row.user_id, now) || {}).id === row.id)) { end = now; running = true; } else return { minutes: 0, label: '—', running: false, away_minutes: 0, break_minutes: 0 };
  }
  if (end < start) return { minutes: 0, label: '—', running, away_minutes: 0, break_minutes: 0 };
  let breakMs = 0; let awayMs = 0;
  for (const b of parse(row)) {
    if (!b || !b.start) continue;
    const s = Math.max(Number(b.start), start); const e = Math.min(b.end ? Number(b.end) : end, end);
    if (e > s) { if (b.away) awayMs += e - s; else breakMs += e - s; }
  }
  const mins = Math.round(Math.max(0, end - start - breakMs - awayMs) / 60000);
  return { minutes: mins, label: `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m${running ? ' so far' : ''}`, running,
    away_minutes: Math.round(awayMs / 60000), break_minutes: Math.round(breakMs / 60000) };
}

const today = () => require('./hrms-geo').getTodayKolkataISO();
/* 12 Dec 2026 (HR panel brief: overnight shifts). Someone whose HR shift ends after midnight (end <= start, e.g.
 * 22:00-06:00) keeps the shift's START date as the work date until the shift has ended plus OVERNIGHT_GRACE_MIN, so the
 * 06:00 check-out closes the row opened at 22:00 the day before and the 23:30 night close leaves it alone. Only people
 * with such a shift are affected; everyone else keeps the calendar day. */
const OVERNIGHT_GRACE_MIN = 240;
function overnightShift(userId, workDate) {
  try { const sh = require('./hr-panel')._i().shiftFor(userId, workDate); return sh && sh.end_min <= sh.start_min ? sh : null; } catch (_) { return null; }
}
/** Epoch ms after which an overnight row of workDate counts as over (shift end on the next day + grace). */
const overnightLimit = (workDate, sh) => Date.parse(`${workDate}T00:00:00Z`) - IST + 86400000 + (sh.end_min + OVERNIGHT_GRACE_MIN) * 60000;
function overnightOpenRow(userId, now = Date.now()) {
  const y = istDate(now - 86400000); const sh = overnightShift(userId, y); if (!sh || now > overnightLimit(y, sh)) return null;
  const r = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, y);
  return r && r.check_in_at && !r.check_out_at ? r : null;
}
/** The work date a punch made now belongs to: today, or yesterday while that day's overnight shift is still open. */
function workDateFor(userId, now = Date.now()) { const r = overnightOpenRow(userId, now); return r ? r.work_date : istDate(now); }
const rowFor = (userId, workDate = today()) => db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate);
function audit(actor, action, userId, details) { try { require('../routes/audit-log').audit(actor, action, 'attendance', userId, details); } catch (_) {} }

/** "Going out, keep my day open": an away period starts now (no new leads while away). */
function startAway(userId, actorId = userId) {
  ensureColumns();
  const row = rowFor(userId);
  if (!row || row.check_out_at) return null;
  const now = Date.now(); const breaks = parse(row);
  const open = breaks.length && !breaks[breaks.length - 1].end ? breaks[breaks.length - 1] : null;
  if (open && open.away) return row;
  if (open) open.end = now; // a running tea / lunch break ends when the person signs out
  breaks.push({ type: AWAY_TYPE, start: now, end: null, away: true });
  db.prepare("UPDATE attendance SET breaks = ?, status = 'on_break' WHERE id = ?").run(JSON.stringify(breaks), row.id);
  db.prepare("UPDATE users SET availability_status = 'On Break', break_started_at = ?, break_type = ? WHERE id = ?").run(now, AWAY_TYPE, userId);
  audit(actorId, 'attendance_signed_out_day_open', userId, { work_date: row.work_date, at: now });
  return rowFor(userId);
}

/** Next sign-in the same day: an open away period ends and the person is Active again. */
function resumeAfterSignIn(userId) {
  ensureColumns();
  const row = rowFor(userId);
  if (!row || row.check_out_at) return null;
  const breaks = parse(row); const last = breaks[breaks.length - 1];
  if (!last || last.end || !last.away) return null;
  const now = Date.now(); last.end = now;
  db.prepare("UPDATE attendance SET breaks = ?, status = 'checked_in' WHERE id = ?").run(JSON.stringify(breaks), row.id);
  db.prepare("UPDATE users SET availability_status = 'Active', break_started_at = NULL, break_ended_at = ?, break_type = NULL WHERE id = ?").run(now, userId);
  audit(userId, 'attendance_day_resumed', userId, { work_date: row.work_date, away_minutes: Math.round((now - Number(last.start)) / 60000) });
  return rowFor(userId);
}

/** Check-in after a check-out the same day: the day resumes; the gap is an away period. Returns the row or null. */
function resumeCheckedOutDay(row, actorId) {
  ensureColumns();
  if (!row || !row.check_out_at) return null;
  const now = Date.now(); const breaks = parse(row);
  breaks.push({ type: AWAY_TYPE, start: Number(row.check_out_at), end: now, away: true });
  const r = db.prepare(`UPDATE attendance SET breaks = ?, status = 'checked_in', check_out_at = NULL, check_out_lat = NULL, check_out_lng = NULL,
      check_out_address = NULL, check_out_photo = NULL, checkout_method = NULL WHERE id = ? AND check_out_at IS NOT NULL`).run(JSON.stringify(breaks), row.id);
  if (r.changes !== 1) return null;
  db.prepare("UPDATE users SET availability_status = 'Active', break_started_at = NULL, break_ended_at = ?, break_type = NULL WHERE id = ?").run(now, row.user_id);
  audit(actorId, 'check_in_resumed', row.user_id, { work_date: row.work_date, away_minutes: Math.round((now - Number(row.check_out_at)) / 60000) });
  return db.prepare('SELECT * FROM attendance WHERE id = ?').get(row.id);
}

/** Last CRM activity of a person on a day (sessions, audit trail), never before check-in. */
function lastActivity(row) {
  const night = overnightShift(row.user_id, row.work_date);
  const from = Number(row.check_in_at); const to = Math.min(night ? overnightLimit(row.work_date, night) : dayEnd(row.work_date), Date.now());
  const vals = [from];
  try { const s = db.prepare('SELECT MAX(last_seen_at) t FROM user_sessions WHERE user_id = ? AND last_seen_at BETWEEN ? AND ?').get(row.user_id, from, to); if (s && s.t) vals.push(Number(s.t)); } catch (_) { /* no sessions table yet */ }
  try { const a = db.prepare("SELECT MAX(created_at) t FROM audit_logs WHERE actor_id = ? AND created_at BETWEEN ? AND ? AND action NOT IN ('attendance_auto_checkout')").get(row.user_id, from, to); if (a && a.t) vals.push(Number(a.t)); } catch (_) {}
  return Math.max(...vals);
}

/** Closes days that were never checked out (see the header). Returns the number closed. */
function closeMissedCheckouts(now = Date.now()) {
  ensureColumns();
  const t = istDate(now);
  const lateNight = istMinutes(now) >= NIGHT_CLOSE_MIN;
  const open = db.prepare("SELECT * FROM attendance WHERE check_in_at IS NOT NULL AND check_out_at IS NULL AND (work_date < ? OR (work_date = ? AND ?))").all(t, t, lateNight ? 1 : 0);
  let closed = 0;
  for (const row of open) {
    // An overnight shift is closed only after its own end (next morning) + grace, and never cut at midnight.
    const night = overnightShift(row.user_id, row.work_date); if (night && now <= overnightLimit(row.work_date, night)) continue;
    const limit = night ? overnightLimit(row.work_date, night) : dayEnd(row.work_date);
    const breaks = parse(row);
    const last = breaks[breaks.length - 1];
    // Signed out "keeping the day open" and never came back: the day ended when they left.
    let end = last && !last.end && last.away ? Number(last.start) : lastActivity(row);
    end = Math.max(Number(row.check_in_at), Math.min(end, limit));
    for (const b of breaks) if (!b.end) b.end = Math.max(Number(b.start), end);
    const hhmm = new Date(end + IST).toISOString().slice(11, 16);
    const flags = row.flag_reason ? String(row.flag_reason).split('; ') : [];
    const note = end === Number(row.check_in_at) ? 'Missed check-out: no CRM activity after check-in' : `Missed check-out: closed at last CRM activity ${hhmm}`;
    if (!flags.some((f) => f.startsWith('Missed check-out'))) flags.push(note);
    const r = db.prepare(`UPDATE attendance SET check_out_at = ?, status = 'checked_out', breaks = ?, review_status = 'flagged', flag_reason = ?, checkout_method = 'auto_last_activity'
      WHERE id = ? AND check_out_at IS NULL`).run(end, JSON.stringify(breaks), flags.join('; '), row.id);
    if (r.changes === 1) {
      closed += 1;
      if (row.work_date === t || row.work_date < t) db.prepare("UPDATE users SET availability_status = 'Not Checked In', break_started_at = NULL, break_type = NULL WHERE id = ? AND NOT EXISTS (SELECT 1 FROM attendance WHERE user_id = ? AND work_date = ? AND check_out_at IS NULL)").run(row.user_id, row.user_id, t);
      audit(null, 'attendance_auto_checkout', row.user_id, { work_date: row.work_date, check_out_at: end, reason: note });
    }
  }
  return closed;
}

module.exports = { AWAY_TYPE, ensureColumns, workDateFor, overnightOpenRow, workedTime, startAway, resumeAfterSignIn, resumeCheckedOutDay, closeMissedCheckouts, lastActivity };
