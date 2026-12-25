'use strict';
/**
 * Service rules shared by every service screen (20 Dec 2026, Support Coordinator 2.10 completion).
 *
 *  1. Settings    app_settings 'support_panel_rules' (Super Admin only). META below is the one list of settings: limits,
 *                 names and groups; the Super Admin screen is drawn from it and the server checks against it.
 *  2. Deadlines   first response, engineer assignment, visit booking and resolution are four separate deadlines. They are
 *                 counted in working hours (company working day, weekly off, company holidays); an Emergency is counted
 *                 round the clock when that setting is on. A missed deadline only reminds and escalates (no reassignment).
 *  3. Visit dates one check for every screen and address that books a visit.
 *  4. Coverage    one decision for "who pays": Under warranty / Active AMC / Chargeable service / Coverage requires
 *                 verification. Missing information is never proof that a service is chargeable.
 */
const db = require('../db');

const HOUR = 3600000; const DAY = 86400000; const IST = 5.5 * HOUR;
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };

/* ------------------------------------------------------------------ 1. settings */
const RULES_KEY = 'support_panel_rules';
const n = (group, label, def, lo, hi) => ({ group, label, def, type: 'number', lo, hi });
const b = (group, label, def) => ({ group, label, def, type: 'boolean' });
const c = (group, label, def, options) => ({ group, label, def, type: 'choice', options });
const t = (group, label, def) => ({ group, label, def, type: 'time' });
const GROUPS = { response: 'First response to the customer', assignment: 'Engineer assignment and visit booking', resolution: 'Resolution', calendar: 'Working hours', escalation: 'Reminders and escalation',
  calls: 'Customer calls', duplicates: 'Duplicates and repeat complaints', visits: 'Visits', closure: 'Feedback, closure and reopening', queues: 'Overdue limits of the queues' };
const META = {
  first_response_hours_urgent: n('response', 'Emergency: call the customer within (hours)', 1, 1, 72),
  first_response_hours_high: n('response', 'High: call the customer within (working hours)', 4, 1, 72),
  first_response_days_normal: n('response', 'Normal: call the customer within (working days)', 1, 1, 30),
  first_response_days_low: n('response', 'Low: call the customer within (working days)', 1, 1, 30),
  assign_hours_urgent: n('assignment', 'Emergency: engineer assigned within (hours)', 1, 1, 72),
  assign_hours_high: n('assignment', 'High: engineer assigned within (working hours)', 2, 1, 72),
  response_hours: n('assignment', 'Normal / Low: engineer assigned within (working hours)', 4, 1, 240),
  book_hours_urgent: n('assignment', 'Emergency: visit booked after assignment within (hours)', 1, 1, 72),
  book_hours_high: n('assignment', 'High: visit booked after assignment within (working hours)', 2, 1, 72),
  // Owner decision 21 Dec 2026: Normal / Low visit booking within 1 working day of the assignment (was the clock-hour company setting).
  book_days_normal: n('assignment', 'Normal / Low: visit booked after assignment within (working days)', 1, 1, 30),
  // Owner decision 20 Dec 2026: no company-wide resolution deadline. 0 = not used; the Super Admin may set one later.
  resolve_days_urgent: n('resolution', 'Emergency: solved within (days, 0 = no deadline)', 0, 0, 60),
  resolve_days_high: n('resolution', 'High: solved within (working days, 0 = no deadline)', 0, 0, 60),
  resolve_days_normal: n('resolution', 'Normal: solved within (working days, 0 = no deadline)', 0, 0, 90),
  resolve_days_low: n('resolution', 'Low: solved within (working days, 0 = no deadline)', 0, 0, 90),
  work_start: t('calendar', 'Service desk opens at', '09:30'),
  work_end: t('calendar', 'Service desk closes at', '18:30'),
  weekly_off: c('calendar', 'Weekly off', 'sunday', { sunday: 'Sunday', saturday_sunday: 'Saturday and Sunday', none: 'No weekly off' }),
  emergency_round_the_clock: b('calendar', 'Emergency deadlines run day and night, also on holidays', true),
  remind_before_minutes: n('escalation', 'Remind this many minutes before a deadline', 30, 5, 1440),
  escalate_after_hours: n('escalation', 'Still not done: tell the next level after (hours past the deadline)', 4, 1, 240),
  escalate_to: c('escalation', 'Next level after the Service Manager', 'state_head', { state_head: 'State Head', branch_head: 'Branch Head', super_admin: 'Super Admin' }),
  escalate_sa_after_hours: n('escalation', 'Still not done: tell the Super Admin after (hours past the deadline)', 24, 1, 720),
  emergency_copy: c('escalation', 'Also tell about every new Emergency', 'none', { none: 'Nobody else', state_head: 'State Head', branch_head: 'Branch Head' }),
  callback_busy_minutes: n('calls', 'Busy: call again after (minutes)', 30, 5, 1440),
  callback_no_answer_minutes: n('calls', 'No answer / customer unavailable: call again after (minutes)', 120, 5, 2880),
  call_attempts_max: n('calls', 'Tell the Service Manager after this many unsuccessful calls', 3, 1, 20),
  missed_call_alert_minutes: n('calls', 'A missed service call not returned goes to the Service Manager after (working minutes)', 60, 5, 1440),
  duplicate_hours: n('duplicates', 'Same customer and same problem again within (hours) is a possible duplicate', 24, 1, 720),
  reopen_window_days: n('duplicates', 'A new complaint on the same machine is a repeat within (days)', 90, 1, 365),
  visit_max_days_ahead: n('visits', 'A visit can be booked at most (days) ahead', 180, 7, 730),
  visits_per_day_max: n('visits', 'Visits one engineer can have on a day', 4, 1, 20),
  coordinator_books_visits: b('visits', 'The coordinator books the date the customer agreed when the engineer is free', true),
  visit_overdue_days: n('visits', 'A booked visit is overdue after its date by (days)', 0, 0, 30),
  negative_rating_max: n('closure', 'A rating of this or lower goes to the Service Manager', 2, 1, 4),
  feedback_overdue_days: n('closure', 'Customer feedback call expected within (days after resolution)', 3, 1, 60),
  reopen_days: n('closure', 'Normal reopening within (days after the work); older tickets go to a review', 30, 1, 365),
  reopen_mode: c('closure', 'When the coordinator reopens a ticket', 'request', { request: 'The Service Manager approves it', direct: 'It opens at once', off: 'Not allowed' }),
  // Owner decision 20 Dec 2026: payment never blocks the technical completion. Only an estimate approved "advance before the
  // visit" holds the visit; every other payment is followed up by Accounts on its own (service-support.js settlement()).
  payment_check: c('closure', 'Payment of chargeable work', 'terms', { terms: 'Follows the payment terms approved on the estimate; Accounts checks it', off: 'Not followed up in the CRM' }),
  report_overdue_hours: n('queues', 'Service report expected within (hours after the visit)', 24, 1, 720),
  spare_overdue_days: n('queues', 'A spare request is overdue after (days)', 3, 1, 60),
  history_years: n('queues', 'Service history shown for (years)', 3, 1, 10),
  unplaced_to: c('queues', 'Complaints without a known state are shown to', 'coordinators', { coordinators: 'All Support Coordinators', super_admin: 'Only the Super Admin' }),
  // Owner decision 21 Dec 2026 (B): one coordinator at a time checks the location of a complaint without a state.
  location_claim_minutes: n('queues', 'A coordinator who takes a location check keeps it for (minutes)', 30, 5, 480),
};
const DEFAULT_RULES = Object.fromEntries(Object.entries(META).map(([k, m]) => [k, m.def]));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
function getRules() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch (_) { saved = {}; }
  const out = { ...DEFAULT_RULES, ...saved };
  // A saved choice that is not offered any more falls back to the default.
  Object.entries(META).forEach(([k, m]) => { if (m.type === 'choice' && !m.options[out[k]]) out[k] = m.def; });
  return out;
}
function saveRules(user, body = {}) {
  if (!user || !(user.role === 'admin' || user.tier === 'super_admin')) fail(403, 'Only the Super Admin changes the Support Coordinator settings');
  const cur = getRules(); const next = { ...cur };
  Object.entries(META).forEach(([k, m]) => {
    if (body[k] === undefined || body[k] === '') return;
    if (m.type === 'number') {
      const v = Number(body[k]);
      if (!Number.isFinite(v) || v < m.lo || v > m.hi) fail(400, `${m.label}: give a number between ${m.lo} and ${m.hi}`);
      next[k] = Math.round(v);
    } else if (m.type === 'boolean') next[k] = body[k] === true || ['true', '1', 'on', 'yes'].includes(String(body[k]).toLowerCase());
    else if (m.type === 'choice') { if (!m.options[body[k]]) fail(400, `${m.label}: choose one of ${Object.values(m.options).join(', ')}`); next[k] = String(body[k]); }
    else { if (!TIME.test(String(body[k]))) fail(400, `${m.label}: give a time like 09:30`); next[k] = String(body[k]); }
  });
  if (next.work_start >= next.work_end) fail(400, 'The service desk must close after it opens');
  if (next.escalate_sa_after_hours < next.escalate_after_hours) fail(400, 'The Super Admin is told after the next level, not before it');
  const changed = Object.keys(META).filter((k) => JSON.stringify(cur[k]) !== JSON.stringify(next[k]));
  const reason = String(body.reason || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(RULES_KEY, JSON.stringify(next), user.id, Date.now());
  try { require('../routes/audit-log').audit(user.id, 'support_panel_rules_saved', 'settings', RULES_KEY, { before: Object.fromEntries(changed.map((k) => [k, cur[k]])), after: Object.fromEntries(changed.map((k) => [k, next[k]])), reason: reason || null }); } catch (_) { /* never block */ }
  return getRules();
}

/* ------------------------------------------------------------------ 2. working time and deadlines */
function companyHoliday(day) { try { return !!db.prepare('SELECT 1 FROM company_events WHERE is_corporate_holiday = 1 AND substr(event_date, 1, 10) = ? LIMIT 1').get(day); } catch (_) { return false; } }
function isWorkingDay(day, rules = getRules()) {
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (rules.weekly_off !== 'none' && wd === 0) return false;
  if (rules.weekly_off === 'saturday_sunday' && wd === 6) return false;
  return !companyHoliday(day);
}
const clock = (day, hhmm) => Date.parse(`${day}T${hhmm}:00Z`) - IST;
/** Adds working time to a moment: 4 working hours from 17:30 end at 12:30 on the next working day (09:30-18:30). */
function addWorkingTime(start, ms, rules = getRules()) {
  let left = Math.max(0, ms); let day = istDay(start); let from = Number(start);
  for (let i = 0; i < 1500; i += 1) {
    if (isWorkingDay(day, rules)) {
      const open = clock(day, rules.work_start); const close = clock(day, rules.work_end);
      const at = Math.max(from, open);
      if (at < close) { if (left <= close - at) return at + left; left -= close - at; }
    }
    day = istDay(clock(day, '12:00') + DAY); from = 0;
  }
  return Number(start) + ms;
}
const workDayMs = (rules) => clock('2026-01-01', rules.work_end) - clock('2026-01-01', rules.work_start);
const nonstop = (p, rules) => p === 'urgent' && rules.emergency_round_the_clock;
const plus = (start, hours, p, rules) => (nonstop(p, rules) ? Number(start) + hours * HOUR : addWorkingTime(start, hours * HOUR, rules));
const plusDays = (start, days, p, rules) => (nonstop(p, rules) ? Number(start) + days * DAY : addWorkingTime(start, days * workDayMs(rules), rules));

function firstResponseDue(start, p, rules = getRules()) {
  if (p === 'urgent') return plus(start, rules.first_response_hours_urgent, p, rules);
  if (p === 'high') return plus(start, rules.first_response_hours_high, p, rules);
  return plusDays(start, p === 'low' ? rules.first_response_days_low : rules.first_response_days_normal, p, rules);
}
const assignmentDue = (start, p, rules = getRules()) => plus(start, p === 'urgent' ? rules.assign_hours_urgent : p === 'high' ? rules.assign_hours_high : rules.response_hours, p, rules);
/** null = no resolution deadline is set for this priority. */
function resolutionDue(start, p, rules = getRules()) {
  const days = num(rules[`resolve_days_${['urgent', 'high', 'low'].includes(p) ? p : 'normal'}`]);
  return days > 0 ? plusDays(start, days, p, rules) : null;
}
/** Visit booking after assignment: Emergency in hours (day and night), High in working hours, Normal / Low in working days. */
function bookingDue(start, p, rules = getRules()) {
  if (p === 'urgent' || p === 'high') return plus(start, p === 'urgent' ? rules.book_hours_urgent : rules.book_hours_high, p, rules);
  return plusDays(start, rules.book_days_normal, p, rules);
}
/**
 * Owner decision 21 Dec 2026: an overdue deadline is never reset silently. Before a new cycle starts (engineer changed, visit
 * cancelled) the missed one is kept in service_deadline_misses with the cause; the deadline job also writes each miss it sees.
 */
function noteMiss(ticketId, deadline, due, now = Date.now(), cause = null) {
  if (!ticketId || !due || Number(due) >= now) return false;
  try {
    db.prepare('INSERT OR IGNORE INTO service_deadline_misses (ticket_id, deadline, due_at, seen_at) VALUES (?, ?, ?, ?)').run(ticketId, deadline, Number(due), now);
    if (cause) db.prepare('UPDATE service_deadline_misses SET restarted_at = COALESCE(restarted_at, ?), cause = COALESCE(cause, ?) WHERE ticket_id = ? AND deadline = ? AND due_at = ?').run(now, cause, ticketId, deadline, Number(due));
    return true;
  } catch (_) { return false; }
}
/** Keeps a missed booking deadline before a new one is set: row = the ticket before the change. */
function keepMissedBooking(row, cause, now = Date.now()) {
  if (!row || !row.owner_id || row.status !== 'assigned' || !row.sla_due_at || Number(row.sla_due_at) >= now) return false;
  const kept = noteMiss(row.id, 'booking', row.sla_due_at, now, cause);
  if (kept) { try { require('../routes/audit-log').audit(null, 'service_deadline_miss_kept', 'service_complaint', row.id, { deadline: 'booking', due: Number(row.sla_due_at), cause }); } catch (_) { /* never block */ } }
  return kept;
}
function missesOf(ticketId) {
  try { return db.prepare('SELECT deadline, due_at, seen_at, restarted_at, cause FROM service_deadline_misses WHERE ticket_id = ? ORDER BY due_at').all(ticketId).map((m) => ({ ...m, label: ({ ...DEADLINES, visit: 'Booked visit' })[m.deadline] || m.deadline })); } catch (_) { return []; }
}
/** When a missed customer call that nobody returned goes to the Service Manager (counted in working time). */
const missedCallDue = (at, rules = getRules()) => addWorkingTime(num(at), rules.missed_call_alert_minutes * 60000, rules);
const OPEN = ['new', 'assigned', 'visit_scheduled', 'in_progress'];
const DEADLINES = { first_response: 'First response', assignment: 'Engineer assignment', booking: 'Visit booking', resolution: 'Resolution' };
/** The four deadlines of a ticket row (service_complaints). */
function deadlines(r, now = Date.now(), rules = getRules()) {
  const open = OPEN.includes(r.status); const base = num(r.reopened_at) || num(r.created_at);
  const one = (key, due, doneAt, done) => ({ key, label: DEADLINES[key], due: due || null, done: !!done, done_at: doneAt || null, overdue: !!(open && !done && due && due < now), met: done && doneAt && due ? doneAt <= due : null });
  const out = [];
  // Tickets created before this measurement existed have no reliable first-response record: not measured, not "late".
  if (r.deadline_tracked) out.push(one('first_response', firstResponseDue(r.created_at, r.priority, rules), r.first_response_at, !!r.first_response_at));
  out.push(one('assignment', assignmentDue(base, r.priority, rules), r.owner_id ? r.assigned_at : null, !!r.owner_id));
  if (r.owner_id) out.push(one('booking', r.sla_due_at, r.visit_booked_at, r.status !== 'assigned'));
  out.push(one('resolution', resolutionDue(base, r.priority, rules), r.resolved_at, !open));
  return out;
}

/* ------------------------------------------------------------------ 3. visit dates */
/** A real calendar date written YYYY-MM-DD (not 2026-02-31, not "tomorrow", not 20/12/2026). */
function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function visitDate(value, label = 'visit date', rules = getRules()) {
  const s = String(value == null ? '' : value).trim();
  if (!s) fail(400, `Choose the ${label}`, { code: 'VISIT_DATE_REQUIRED' });
  if (!isRealDate(s)) fail(400, `The ${label} must be a real date (year-month-day)`, { code: 'VISIT_DATE_INVALID' });
  const today = istDay(Date.now());
  if (s < today) fail(400, `The ${label} cannot be in the past`, { code: 'VISIT_DATE_PAST' });
  if (s > istDay(Date.now() + rules.visit_max_days_ahead * DAY)) fail(400, `The ${label} can be at most ${rules.visit_max_days_ahead} days ahead`, { code: 'VISIT_DATE_TOO_FAR' });
  return s;
}

/* ------------------------------------------------------------------ 4. coverage */
const COVERAGE = { warranty: 'Under warranty', amc: 'Active AMC', chargeable: 'Chargeable service', unknown: 'Coverage requires verification' };
const low = (s) => String(s || '').trim().toLowerCase();
const dayText = (ms) => new Date(Number(ms) + IST).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const overlap = (a, x) => { const p = low(a); const q = low(x); return !!p && !!q && (p.includes(q) || q.includes(p)); };
function amcView(a, now = Date.now()) {
  if (!a) return null;
  const end = num(a.expiry_date); const start = num(a.start_date);
  const status = start > now ? 'Not started' : end < now ? 'Expired' : end - now <= 30 * DAY ? 'Expiring' : 'Active';
  return { id: a.id, item: a.item, start_date: a.start_date || null, expiry_date: a.expiry_date, status };
}
/**
 * Facts and decision for one machine. ref: machine_id, machine_serial_number, lead_id, coverage_check (JSON, a person's
 * check of the papers). The AMC is found through the machine's own order; a contract of the customer for another machine
 * never covers this one.
 */
function machineCoverage(ref) {
  const now = Date.now();
  let m = ref.machine_id ? db.prepare('SELECT * FROM machines WHERE id = ?').get(ref.machine_id) : null;
  if (!m && ref.machine_serial_number) m = db.prepare('SELECT * FROM machines WHERE LOWER(TRIM(serial_number)) = LOWER(TRIM(?))').get(String(ref.machine_serial_number));
  let warranty = null; let installed = null; let wRow = null;
  if (m) {
    try { wRow = db.prepare('SELECT * FROM warranties WHERE machine_id = ? ORDER BY COALESCE(end_date, 0) DESC LIMIT 1').get(m.id) || null; } catch (_) { wRow = null; }
    if (wRow) warranty = { status: require('../routes/machines').computeWarrantyStatus(wRow), start_date: wRow.start_date || null, end_date: wRow.end_date || null, end_day: wRow.end_date ? istDay(wRow.end_date) : null };
    try { const o = m.order_id ? db.prepare('SELECT installation_completed_at FROM orders WHERE id = ?').get(m.order_id) : null; installed = o && o.installation_completed_at ? istDay(o.installation_completed_at) : null; } catch (_) { installed = null; }
  }
  const lead = ref.lead_id || (m && m.customer_lead_id) || null;
  const contracts = (where, p) => { try { return db.prepare(`SELECT * FROM amc WHERE ${where} AND status != 'cancelled' ORDER BY CASE WHEN start_date <= ? AND expiry_date >= ? THEN 0 ELSE 1 END, expiry_date DESC`).all(...p, now, now); } catch (_) { return []; } };
  let amcRow = null; const other = lead ? contracts('lead_id = ?', [lead]) : [];
  if (m && m.order_id) {
    const mine = contracts('order_id = ?', [m.order_id]);
    const onOrder = db.prepare('SELECT COUNT(*) k FROM machines WHERE order_id = ?').get(m.order_id).k;
    amcRow = mine.find((a) => onOrder <= 1 || !a.item || overlap(a.item, m.model_name)) || null;
  } else if (m && lead) {
    // No order on the machine record: only an unmistakable match counts (one machine of this model, contract names it).
    const same = db.prepare('SELECT COUNT(*) k FROM machines WHERE customer_lead_id = ? AND LOWER(model_name) = LOWER(?)').get(lead, m.model_name || '').k;
    if (same === 1) amcRow = other.find((a) => overlap(a.item, m.model_name)) || null;
  }
  const amc = amcView(amcRow, now);
  const otherActive = other.map((a) => amcView(a, now)).find((a) => ['Active', 'Expiring'].includes(a.status) && (!amc || a.id !== amc.id)) || null;
  const machine = m ? { id: m.id, model: m.model_name || m.name, serial: m.serial_number, category: m.category || null, order_id: m.order_id || null, installed } : null;

  const wStatus = low(warranty && warranty.status);
  const wVoid = /void|cancel/.test(low(wRow && wRow.status));
  const wRunning = !!(warranty && warranty.end_date && !wVoid && num(warranty.end_date) >= now && (!warranty.start_date || num(warranty.start_date) <= now));
  const wOver = !!(warranty && (wVoid || (warranty.end_date && num(warranty.end_date) < now)));
  const amcRunning = !!(amc && ['Active', 'Expiring'].includes(amc.status));
  let key; let reason;
  let check = null; try { check = ref.coverage_check ? JSON.parse(ref.coverage_check) : null; } catch (_) { check = null; }
  if (wRunning) { key = 'warranty'; reason = `Warranty of ${m.serial_number || m.model_name} runs to ${dayText(warranty.end_date)}`; }
  else if (amcRunning) { key = 'amc'; reason = `Contract ${amc.id} covers this machine to ${dayText(amc.expiry_date)}`; }
  else if (check && COVERAGE[check.key] && check.key !== 'unknown') { key = check.key; reason = `${check.key === 'chargeable' ? 'Decided' : 'Papers checked'} by ${check.by_name || 'the service team'} on ${dayText(check.at)}${check.evidence ? ` (${check.evidence})` : ''}: ${check.note}`; }
  else if (m && wOver) { key = 'chargeable'; reason = `${wVoid ? 'Warranty is void' : `Warranty ended on ${dayText(warranty.end_date)}`}${amc ? ` and contract ${amc.id} is ${amc.status.toLowerCase()}` : ' and this machine has no AMC'}`; }
  else {
    key = 'unknown';
    if (!m) reason = ref.machine_serial_number ? `Serial number ${ref.machine_serial_number} is not in the machine register` : 'The machine is not identified yet';
    else if (warranty && wStatus === 'active') reason = 'The warranty record has no end date';
    else if (warranty && num(warranty.start_date) > now) reason = 'The warranty has not started yet';
    else reason = 'No warranty record for this machine';
    if (otherActive) reason += `; the customer has contract ${otherActive.id} (${otherActive.item || 'machine not named'}), check whether it covers this machine`;
    if (check && check.key === 'proposed_chargeable') reason += `. ${check.by_name || 'The coordinator'} found${check.evidence ? ` (${check.evidence})` : ''}: ${check.note}. The Service Manager decides`;
  }
  return { machine, warranty, amc, other_amc: otherActive, coverage: { key, label: COVERAGE[key], reason, checked: !!(check && key === check.key && !wRunning && !amcRunning), proposed: key === 'unknown' && !!check && check.key === 'proposed_chargeable' } };
}

module.exports = { RULES_KEY, META, GROUPS, DEFAULT_RULES, getRules, saveRules, HOUR, DAY, istDay, isWorkingDay, addWorkingTime, firstResponseDue, assignmentDue, bookingDue, resolutionDue, missedCallDue, noteMiss, keepMissedBooking, missesOf, deadlines, DEADLINES,
  isRealDate, visitDate, COVERAGE, machineCoverage, dayText };
