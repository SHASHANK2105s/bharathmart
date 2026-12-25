'use strict';

/**
 * Team Status (24 Oct 2026): live board of the sales calling staff (Sales Engineers + Inside Sales) in the viewer's
 * area, and a Calling & Attendance report for a date range. Scope as the other panel screens: State Head -> their
 * state, Branch Head -> branch, Sales Manager -> team. Monitoring only.
 *
 * Sources (nothing invented):
 *   status now      users.availability_status / break_type (header status pill), attendance today, telephony_calls in
 *                   progress, approved leave, the HR attendance policy (shift start, grace, weekly off)
 *   login / logout  attendance.check_in_at / check_out_at;  breaks: attendance.breaks [{start,end,type,duration_minutes}]
 *   calls           lead_actions type 'call' by the person (outcome from lead_actions.disposition, else the note text)
 *   pending calls   callbacks due by today, open call follow-ups due by today, own open enquiries never contacted
 *   field visits    sales field visits (service_visits visit_type 'sales_field': start, check-out, GPS) and the day's
 *                   route-plan stops (field_route_plans / field_route_stops) as the planned count
 * "Absent" / "Week off" are only used when HR has configured the attendance policy; otherwise "Not checked in".
 */

const db = require('../db');
const { resolveState, scopeLabel, teamInScope } = require('./state-head-dashboard');

const DAY = 86400000; const IST = 5.5 * 3600000;
const CALLER_TIERS = ['sales_engineer', 'sales_executive', 'inside_sales'];
// Outcomes where the customer was not reached. Everything else with an outcome counts as reached.
const NOT_REACHED = ['no_answer', 'not_reachable', 'rnr', 'switched_off', 'busy_callback', 'wrong_number'];
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const inList = (ids) => ids.map(() => '?').join(',');
const hhmm = (s) => { const m = /^(\d{2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const clock = (ms) => (ms ? new Date(Number(ms) + IST).toISOString().slice(11, 16) : null);

function dispositionMap() {
  let D = {}; try { D = require('../routes/leads').DISPOSITIONS || {}; } catch (_) { D = {}; }
  // Longest label first, so "Interested — Follow Up" wins over "Interested" when reading old note text.
  const byLabel = Object.entries(D).map(([k, v]) => [k, String(v.label || k)]).sort((a, b) => b[1].length - a[1].length);
  const labelOf = (k) => (D[k] ? D[k].label : String(k || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
  const fromNote = (note) => { const t = String(note || '').trim().toLowerCase(); const hit = byLabel.find(([, l]) => t.startsWith(l.toLowerCase())); return hit ? hit[0] : null; };
  return { labelOf, fromNote };
}

function people(user, q) {
  const state = resolveState(user, q.state, { team: true });
  if (!state) fail(400, 'No active state is configured');
  const all = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active, account_status, availability_status, break_type, break_started_at FROM users').all();
  const list = all.filter((u) => CALLER_TIERS.includes(u.tier) && (user.tier === 'sales_manager' || same(u.state, state)) && teamInScope(user, u));
  return { state, label: scopeLabel(user, state), list };
}

function policyNow() {
  let p = { configured: false };
  try { p = require('./hrms-policy').getAttendancePolicy(); } catch (_) { p = { configured: false }; }
  const shift = p.configured ? hhmm(p.shift_start) : null;
  return { configured: Boolean(p.configured && shift !== null), shift, grace: num(p.grace_minutes), offDays: Array.isArray(p.weekly_off_days) ? p.weekly_off_days.map(Number) : [] };
}

function breaksOf(att, now) {
  let b = []; try { b = JSON.parse((att && att.breaks) || '[]'); } catch (_) { b = []; }
  let minutes = 0; let over = 0; let current = null;
  for (const x of b) {
    const end = x.end || now; const mins = Math.max(0, (end - num(x.start)) / 60000); minutes += mins;
    if (x.duration_minutes && mins > Number(x.duration_minutes) + 0.5) over += 1;
    if (!x.end) current = { type: x.type || 'Break', since: num(x.start), minutes: Math.round(mins), allowed: x.duration_minutes || null };
  }
  return { count: b.length, minutes: Math.round(minutes), over, current };
}

// Calls by a person in [from, to] with their outcomes.
function callsFor(ids, fromMs, toMs) {
  if (!ids.length) return [];
  const cols = new Set(db.prepare('PRAGMA table_info(lead_actions)').all().map((c) => c.name));
  return db.prepare(`SELECT user_id, lead_id, notes, created_at${cols.has('disposition') ? ', disposition' : ''} FROM lead_actions WHERE type = 'call' AND user_id IN (${inList(ids)}) AND created_at BETWEEN ? AND ?`).all(...ids, fromMs, toMs);
}

function buildTeamStatus(user, q = {}) {
  const { label, list } = people(user, q);
  const now = Date.now(); const today = istDay(now); const dayStart = startOf(today);
  const pol = policyNow(); const minutesNow = Math.floor(((now + IST) % DAY) / 60000);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const ids = list.map((u) => u.id);
  const q1 = (sql, ...a) => (ids.length ? db.prepare(sql.replace('@U', inList(ids))).all(...ids, ...a) : []);
  const att = new Map(q1('SELECT * FROM attendance WHERE user_id IN (@U) AND work_date = ?', today).map((r) => [r.user_id, r]));
  let leave = new Set(); try { leave = new Set(q1("SELECT user_id FROM employee_leaves WHERE user_id IN (@U) AND status = 'approved' AND start_date <= ? AND end_date >= ?", today, today).map((r) => r.user_id)); } catch (_) { leave = new Set(); }
  let onCall = new Set(); try { onCall = new Set(q1("SELECT salesperson_id AS u FROM telephony_calls WHERE salesperson_id IN (@U) AND ended_at IS NULL AND status IN ('initiated','ringing','answered','in_progress') AND started_at > ?", now - 2 * 3600000).map((r) => r.u)); } catch (_) { onCall = new Set(); }
  const { labelOf, fromNote } = dispositionMap();
  // Live location (services/live-location.js): last reading today, only when the Super Admin has switched it on.
  let locs = new Map(); try { locs = require('./live-location').lastToday(ids); } catch (_) { /* no location data */ }
  const calls = callsFor(ids, dayStart, now);
  const lastCall = new Map(q1("SELECT user_id, MAX(created_at) AS at FROM lead_actions WHERE type = 'call' AND user_id IN (@U)").map((r) => [r.user_id, num(r.at)]));
  const endToday = startOf(today) + DAY - 1;
  const leads = q1('SELECT id, owner_id, status, first_contacted_at, callback_at FROM leads WHERE owner_id IN (@U)');
  const open = leads.filter((l) => !['won', 'lost'].includes(String(l.status || '').toLowerCase()));
  const leadOwner = new Map(leads.map((l) => [l.id, l.owner_id]));
  let tasks = []; try { tasks = ids.length ? db.prepare(`SELECT * FROM tasks WHERE due_date IS NOT NULL AND due_date <= ? AND (owner_id IN (${inList(ids)}) OR lead_id IN (SELECT id FROM leads WHERE owner_id IN (${inList(ids)})))`).all(today, ...ids, ...ids) : []; } catch (_) { tasks = []; }
  let visits = []; try { visits = q1("SELECT owner_id, lead_id, status, visit_started_at, check_out_at, gps_lat, created_at FROM service_visits WHERE owner_id IN (@U) AND scheduled_date = ? AND COALESCE(visit_type, 'sales_field') = 'sales_field' AND status != 'cancelled'", today); } catch (_) { visits = []; }
  let planned = new Map(); try { planned = new Map(q1('SELECT p.owner_id AS u, COUNT(*) AS n FROM field_route_stops s JOIN field_route_plans p ON p.id = s.route_plan_id WHERE p.owner_id IN (@U) AND p.route_date = ? GROUP BY p.owner_id', today).map((r) => [r.u, r.n])); } catch (_) { planned = new Map(); }
  const custName = new Map(); try { const vl = [...new Set(visits.map((v) => v.lead_id).filter(Boolean))]; if (vl.length) for (const l of db.prepare(`SELECT id, name, company FROM leads WHERE id IN (${inList(vl)})`).all(...vl)) custName.set(l.id, l.company || l.name); } catch (_) { /* names optional */ }
  const openTask = (t) => !(Number(t.done) === 1 || ['done', 'completed', 'cancelled'].includes(String(t.status || '').toLowerCase()));
  const callTask = (t) => /call|follow/i.test(String(t.type || ''));

  const myVisits = (uid) => visits.filter((v) => Number(v.owner_id) === Number(uid));
  const rows = list.map((u) => {
    const a = att.get(u.id); const br = breaksOf(a, now);
    const active = Number(u.is_active) === 1 && (!u.account_status || u.account_status === 'active');
    let status; let detail = null;
    if (!active) status = 'Inactive';
    else if (leave.has(u.id)) status = 'On leave';
    else if (!a && pol.configured && pol.offDays.includes(weekday)) status = 'Week off';
    else if (!a) status = pol.configured && minutesNow > pol.shift + pol.grace ? 'Absent' : 'Not checked in';
    else if (a.check_out_at) status = 'Logged out';
    else if (onCall.has(u.id)) status = 'On call';
    else if (myVisits(u.id).some((v) => v.status === 'in_progress' && !v.check_out_at)) { const v = myVisits(u.id).find((x) => x.status === 'in_progress' && !x.check_out_at); status = 'On field visit'; detail = `at ${custName.get(v.lead_id) || 'customer'}, ${Math.max(0, Math.round((now - num(v.visit_started_at || v.created_at)) / 60000))} min`; }
    else if (br.current || String(a.status) === 'on_break' || /break/i.test(String(u.availability_status || ''))) { status = 'On break'; detail = br.current ? `${br.current.type}, ${br.current.minutes} min${br.current.allowed && br.current.minutes > br.current.allowed ? ' (over)' : ''}` : (u.break_type || null); }
    else if (/meeting/i.test(String(u.availability_status || ''))) status = 'In meeting';
    else status = 'Active';
    const mine = calls.filter((c) => c.user_id === u.id);
    const outcomes = {};
    for (const c of mine) { const k = c.disposition || fromNote(c.notes) || 'not_recorded'; outcomes[k] = (outcomes[k] || 0) + 1; }
    const known = mine.length - (outcomes.not_recorded || 0);
    const reached = Object.entries(outcomes).filter(([k]) => k !== 'not_recorded' && !NOT_REACHED.includes(k)).reduce((s, [, n]) => s + n, 0);
    const myOpen = open.filter((l) => Number(l.owner_id) === u.id);
    const callbacks = myOpen.filter((l) => num(l.callback_at) > 0 && num(l.callback_at) <= endToday).length;
    const dueCalls = tasks.filter((t) => openTask(t) && callTask(t) && Number(t.owner_id || leadOwner.get(t.lead_id)) === u.id).length;
    const firstCalls = myOpen.filter((l) => !l.first_contacted_at).length;
    const workMin = a ? Math.max(0, Math.round(((num(a.check_out_at) || now) - num(a.check_in_at)) / 60000) - br.minutes) : 0;
    return {
      id: u.id, name: u.name, role: u.tier === 'inside_sales' ? 'Inside Sales' : 'Sales Engineer', branch: u.branch || '—',
      status, status_detail: detail, login: a ? num(a.check_in_at) : null, logout: a ? (num(a.check_out_at) || null) : null,
      breaks: br.count, break_minutes: br.minutes, breaks_over: br.over, working_minutes: workMin,
      calls_today: mine.length, reached, reach_pct: known ? Math.round((reached / known) * 100) : null,
      outcomes: Object.entries(outcomes).sort((x, y) => y[1] - x[1]).map(([k, n]) => ({ key: k, label: k === 'not_recorded' ? 'Outcome not recorded' : labelOf(k), count: n })),
      pending: { callbacks, due_calls: dueCalls, first_calls: firstCalls, total: callbacks + dueCalls + firstCalls },
      last_call: lastCall.get(u.id) || null, open_enquiries: myOpen.length, last_location: locs.get(u.id) || null,
      visits: (() => { const mv = myVisits(u.id); const done = mv.filter((v) => v.status === 'completed'); const mins = mv.reduce((sum, v) => sum + (v.visit_started_at ? Math.max(0, ((num(v.check_out_at) || (v.status === 'in_progress' ? now : num(v.visit_started_at))) - num(v.visit_started_at)) / 60000) : 0), 0);
        return { done: done.length, in_progress: mv.filter((v) => v.status === 'in_progress').length, planned: Math.max(planned.get(u.id) || 0, mv.length), minutes: Math.round(mins), gps: mv.filter((v) => v.gps_lat != null).length }; })(),
    };
  }).sort((x, y) => x.name.localeCompare(y.name));
  const c = (s) => rows.filter((r) => r.status === s).length;
  return {
    scope_label: label, today, generated_at: now, policy: { configured: pol.configured, shift_start: pol.configured ? `${String(Math.floor(pol.shift / 60)).padStart(2, '0')}:${String(pol.shift % 60).padStart(2, '0')}` : null, grace_minutes: pol.configured ? pol.grace : null },
    kpis: { people: rows.length, active: c('Active') + c('In meeting') + c('On call') + c('On field visit'), on_call: c('On call'), in_field: c('On field visit'), visits_done: rows.reduce((sum, r) => sum + r.visits.done, 0), on_break: c('On break'), absent: pol.configured ? c('Absent') : null, not_checked_in: c('Not checked in'), on_leave: c('On leave') + c('Week off'), logged_out: c('Logged out'), calls_today: rows.reduce((s, r) => s + r.calls_today, 0), pending_calls: rows.reduce((s, r) => s + r.pending.total, 0), unavailable_with_work: rows.filter((r) => ['On leave', 'Inactive', 'Week off'].includes(r.status) && r.open_enquiries > 0).length },
    items: rows,
  };
}

// Calling & Attendance report for a date range (<= 92 days), one row per person.
function callingReport(user, q = {}) {
  const { label, list } = people(user, q);
  const today = istDay(Date.now());
  const to = isDate(q.to) ? q.to : today; const from = isDate(q.from) ? q.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 92) fail(400, 'Choose a period of at most three months');
  const fromMs = startOf(from); const toMs = startOf(to) + DAY - 1;
  const ids = list.map((u) => u.id);
  const att = ids.length ? db.prepare(`SELECT * FROM attendance WHERE user_id IN (${inList(ids)}) AND work_date BETWEEN ? AND ?`).all(...ids, from, to) : [];
  let leaveDays = new Map(); try { if (ids.length) for (const r of db.prepare(`SELECT user_id, start_date, end_date FROM employee_leaves WHERE status = 'approved' AND user_id IN (${inList(ids)}) AND end_date >= ? AND start_date <= ?`).all(...ids, from, to)) { const s = r.start_date < from ? from : r.start_date; const e = r.end_date > to ? to : r.end_date; leaveDays.set(r.user_id, (leaveDays.get(r.user_id) || 0) + Math.round((Date.parse(e) - Date.parse(s)) / DAY) + 1); } } catch (_) { leaveDays = new Map(); }
  const { labelOf, fromNote } = dispositionMap();
  const calls = callsFor(ids, fromMs, toMs);
  const avgClock = (vals) => { const v = vals.filter(Boolean).map((ms) => ((ms + IST) % DAY) / 60000); if (!v.length) return '—'; const m = Math.round(v.reduce((s, x) => s + x, 0) / v.length); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const allOutcomes = new Set();
  const rows = list.map((u) => {
    const mine = att.filter((a) => a.user_id === u.id);
    let breakMin = 0; let over = 0; let work = 0;
    for (const a of mine) { const b = breaksOf(a, num(a.check_out_at) || Date.now()); breakMin += b.minutes; over += b.over; work += Math.max(0, ((num(a.check_out_at) || (a.work_date === today ? Date.now() : num(a.check_in_at))) - num(a.check_in_at)) / 60000 - b.minutes); }
    let vis = []; try { vis = db.prepare("SELECT status, visit_started_at, check_out_at FROM service_visits WHERE owner_id = ? AND scheduled_date BETWEEN ? AND ? AND COALESCE(visit_type, 'sales_field') = 'sales_field' AND status = 'completed'").all(u.id, from, to); } catch (_) { vis = []; }
    const fieldMin = vis.reduce((sum, v) => sum + (v.visit_started_at && v.check_out_at ? Math.max(0, (num(v.check_out_at) - num(v.visit_started_at)) / 60000) : 0), 0);
    const cs = calls.filter((c) => c.user_id === u.id); const oc = {};
    for (const c of cs) { const k = c.disposition || fromNote(c.notes) || 'not_recorded'; oc[k] = (oc[k] || 0) + 1; allOutcomes.add(k); }
    const known = cs.length - (oc.not_recorded || 0);
    const reached = Object.entries(oc).filter(([k]) => k !== 'not_recorded' && !NOT_REACHED.includes(k)).reduce((s, [, n]) => s + n, 0);
    return { name: u.name, role: u.tier === 'inside_sales' ? 'Inside Sales' : 'Sales Engineer', days: mine.length, leave: leaveDays.get(u.id) || 0, login: avgClock(mine.map((a) => num(a.check_in_at))), logout: avgClock(mine.map((a) => num(a.check_out_at))), hours: Math.round((work / 60) * 10) / 10, breakMin: Math.round(breakMin), over, calls: cs.length, reached, reach: known ? Math.round((reached / known) * 100) : '—', oc, visits: vis.length, fieldHours: Math.round((fieldMin / 60) * 10) / 10 };
  });
  const outcomeKeys = [...allOutcomes].sort((a, b) => (a === 'not_recorded') - (b === 'not_recorded') || a.localeCompare(b));
  const columns = ['Person', 'Role', 'Days present', 'Leave days', 'Avg login', 'Avg logout', 'Working hours', 'Break minutes', 'Breaks over limit', 'Field visits', 'Field hours', 'Calls', 'Reached customer', 'Reach %', ...outcomeKeys.map((k) => (k === 'not_recorded' ? 'Outcome not recorded' : labelOf(k)))];
  const out = rows.map((r) => [r.name, r.role, r.days, r.leave, r.login, r.logout, r.hours, r.breakMin, r.over, r.visits, r.fieldHours, r.calls, r.reached, r.reach, ...outcomeKeys.map((k) => r.oc[k] || 0)]);
  return { scope_label: label, period: { from, to }, columns, rows: out };
}

module.exports = { buildTeamStatus, callingReport, people, NOT_REACHED };
