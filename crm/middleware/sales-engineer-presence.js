'use strict';

// Batch 1 (11 Dec 2026): the existing Sales Engineer calling rule, enforced on the server as well.
// The screen already locks calling for a self_leads_only employee whose attendance today is not "checked_in"
// (public/js/app.js isAgentBlocked: phone masked, writes refused). That lock lived only in the browser, so a direct
// API call could still log a call. This applies the same rule to the calling endpoints only. It does not change the
// attendance policy and does not block reading or other work.
//
// Final completion (11 Dec 2026, owner decision 3.4): "In Meeting" also stops NEW customer calls (automatic assignment
// already skips an engineer In Meeting - routes/leads.js availability rule). A call that was finished BEFORE the meeting
// started can still be logged while In Meeting, with its real time (communication_at): the time must be after today's
// check-in and before the meeting began, so this cannot be used to work around check-in, check-out or a break.
const db = require('../db');

const MESSAGES = {
  not_started: 'You are not checked in today, so calls cannot be logged. Check in, then save the call again.',
  checked_out: 'You have checked out for today, so calls cannot be logged.',
  on_break: 'You are on a break. End the break (set your status to Active), then save the call again.',
  in_meeting: 'You are In Meeting, so new customer calls are paused. Set your status to Active to call. To record a call you finished before the meeting, enter the time the call took place.',
};

function today() { return require('../services/hrms-geo').getTodayKolkataISO(); }

function callingState(userId) {
  const att = db.prepare('SELECT status FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, today());
  const u = db.prepare('SELECT availability_status FROM users WHERE id = ?').get(userId) || {};
  if (!att) return 'not_started';
  if (att.status === 'checked_out') return 'checked_out';
  if (att.status === 'on_break' || /break|lunch|tea/i.test(String(u.availability_status || ''))) return 'on_break';
  if (att.status !== 'checked_in') return 'not_started';
  if (/meeting/i.test(String(u.availability_status || ''))) return 'in_meeting';
  return 'working';
}

// When the engineer went In Meeting (the audited status change) and when they checked in today.
function meetingWindow(userId) {
  const att = db.prepare('SELECT check_in_at FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, today()) || {};
  let since = null;
  try { const r = db.prepare("SELECT MAX(created_at) t FROM audit_logs WHERE actor_id = ? AND action = 'status_meeting'").get(userId); since = r && r.t ? Number(r.t) : null; } catch (_) { since = null; }
  return { check_in_at: Number(att.check_in_at) || null, meeting_since: since };
}

function refuse(res, state) { return res.status(423).json({ error: MESSAGES[state], code: 'SE_NOT_CHECKED_IN', work_state: state }); }

function requireSalesEngineerCheckedIn(req, res, next) {
  if (!req.user || req.user.tier !== 'sales_engineer') return next();
  let state;
  try { state = callingState(req.user.id); } catch (_) { return next(); } // very old DB without attendance: do not lock out
  if (state === 'working') return next();
  return refuse(res, state);
}

// For the call log only: In Meeting lets the request through, marked, so the route can check the call time after the
// (multipart) body is read. Every other state is refused exactly as above.
function requireSalesEngineerCheckedInOrEarlierCall(req, res, next) {
  if (!req.user || req.user.tier !== 'sales_engineer') return next();
  let state;
  try { state = callingState(req.user.id); } catch (_) { return next(); }
  if (state === 'working') return next();
  if (state === 'in_meeting') { req.seInMeeting = meetingWindow(req.user.id); return next(); }
  return refuse(res, state);
}

// Returns an error message when an In-Meeting call log is not an earlier, completed call; null when it may be saved.
function earlierCallProblem(req) {
  if (!req.seInMeeting) return null;
  const w = req.seInMeeting;
  const raw = req.body && req.body.communication_at;
  const at = raw ? new Date(raw).getTime() : NaN;
  if (!Number.isFinite(at)) return MESSAGES.in_meeting;
  if (w.check_in_at && at < w.check_in_at) return 'That time is before you checked in today. Only calls made after check-in can be logged.';
  if (w.meeting_since && at >= w.meeting_since) return 'That time is during your meeting. New calls are paused while you are In Meeting; enter the time of a call finished before the meeting.';
  if (at > Date.now()) return 'The call time cannot be in the future.';
  return null;
}

module.exports = { requireSalesEngineerCheckedIn, requireSalesEngineerCheckedInOrEarlierCall, earlierCallProblem, callingState, meetingWindow, MESSAGES };
