'use strict';

// 11 Dec 2026 (owner): an Inside Sales employee works only while they are Active. Until they start work today, and
// while they are on a break, in a meeting, Inactive or checked out, the screen is locked (public/js/inside-sales-presence.js)
// and the API refuses any change they try to make. Reading is not blocked (the locked screen still has to load).
// Their own status, attendance, notifications, leave/HR self-service and sign-in/out stay open so they can get back to work.
const db = require('../db');

const EXEMPT = ['/api/auth', '/api/attendance', '/api/notifications', '/api/hrms', '/api/hr', '/api/help', '/api/support', '/api/feedback'];
const READ = new Set(['GET', 'HEAD', 'OPTIONS']);

function todayIST() { return require('../services/hrms-geo').getTodayKolkataISO(); }

// One place that answers "is this Inside Sales person working right now?" (also used by GET /api/attendance/work-state).
function workState(userId) {
  const att = db.prepare('SELECT status, breaks FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, todayIST());
  const u = db.prepare('SELECT availability_status, break_type, break_started_at FROM users WHERE id = ?').get(userId) || {};
  const avail = String(u.availability_status || '').trim();
  let state = 'active';
  if (!att) state = 'not_started';
  else if (att.status === 'checked_out') state = 'checked_out';
  else if (att.status === 'on_break' || /break|lunch|tea/i.test(avail)) state = 'on_break';
  else if (/meeting/i.test(avail)) state = 'in_meeting';
  else if (/inactive|offline|not checked in/i.test(avail)) state = 'inactive';
  else if (att.status !== 'checked_in') state = 'not_started';
  return { state, working: state === 'active', break_type: state === 'on_break' ? (u.break_type || 'Break') : null, since: state === 'on_break' ? (u.break_started_at || null) : null };
}

const MESSAGES = {
  not_started: 'You have not started work today. Set your status to Active to continue.',
  on_break: 'You are on a break. Set your status to Active to continue.',
  in_meeting: 'You are In Meeting. Set your status to Active to continue.',
  inactive: 'Your status is Inactive. Set your status to Active to continue.',
  checked_out: 'You have checked out for today. Set your status to Active to continue.',
};

function requireInsideSalesActive(req, res, next) {
  if (!req.user || req.user.tier !== 'inside_sales' || READ.has(req.method)) return next();
  const path = req.originalUrl.split('?')[0];
  if (EXEMPT.some((p) => path === p || path.startsWith(`${p}/`))) return next();
  let ws;
  try { ws = workState(req.user.id); } catch (_) { return next(); } // attendance tables missing (very old DB): do not lock everyone out
  if (ws.working) return next();
  return res.status(423).json({ error: MESSAGES[ws.state] || MESSAGES.not_started, code: 'INSIDE_SALES_NOT_ACTIVE', work_state: ws.state });
}

module.exports = { requireInsideSalesActive, workState };
