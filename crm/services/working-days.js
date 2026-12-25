'use strict';
/**
 * Working days of one employee (18 Dec 2026, Sales Engineer Batch 1: B12, B14). One source for both questions:
 *   - which coming days are off, so a call date the CRM sets by itself never falls on a Sunday, holiday or leave;
 *   - why a past day has no punch (weekly off / holiday / leave / absent) on My Performance.
 * The rules are HR's own (services/hr-panel.js dayRecord: shift or personal weekly off, HR holidays for the person's
 * state / branch, approved leave) plus the company calendar (company_events marked as a corporate holiday).
 */
const db = require('../db');
const IST = 5.5 * 3600000; const DAY = 86400000;
const isoOf = (ts) => new Date(ts + IST).toISOString().slice(0, 10);

function companyHoliday(date) {
  try { return !!db.prepare('SELECT 1 FROM company_events WHERE is_corporate_holiday = 1 AND substr(event_date, 1, 10) = ? LIMIT 1').get(date); } catch (_) { return false; }
}
/** HR's status for a day without a punch: holiday | on_leave | half_day_leave | weekly_off | upcoming | not_yet | not_joined | absent. */
function statusOf(userId, date, emp) {
  const hr = require('./hr-panel');
  const e = emp || hr.empRow(userId); if (!e) return null;
  const s = hr.dayRecord(e, date).status;
  return ['absent', 'not_yet', 'upcoming'].includes(s) && companyHoliday(date) ? 'holiday' : s;
}
function isOff(userId, date, emp) {
  let s = null; try { s = statusOf(userId, date, emp); } catch (_) { s = null; }
  if (s == null) return new Date(`${date}T00:00:00Z`).getUTCDay() === 0 || companyHoliday(date); // no employee record: Sunday rule
  return ['holiday', 'weekly_off', 'on_leave'].includes(s);
}
/** The days off in the next `days` days (today included). */
function upcomingOff(userId, days = 45, now = Date.now()) {
  let emp = null; try { emp = require('./hr-panel').empRow(userId); } catch (_) { emp = null; }
  const off = []; for (let i = 0; i <= days; i += 1) { const d = isoOf(now + i * DAY); if (isOff(userId, d, emp)) off.push(d); }
  return off;
}
/** Moves a time the CRM chose itself to the employee's next working day, same clock time. Dates people choose are never changed. */
function toWorkingDay(ts, userId) {
  let emp = null; try { emp = userId ? require('./hr-panel').empRow(userId) : null; } catch (_) { emp = null; }
  let t = Number(ts); for (let i = 0; i < 14 && isOff(userId, isoOf(t), emp); i += 1) t += DAY;
  return t;
}
module.exports = { statusOf, isOff, upcomingOff, toWorkingDay };
