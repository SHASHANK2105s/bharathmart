'use strict';

/**
 * HR / Attendance panel completion (12 Dec 2026, panel 2.15). The parts the 4 Dec panel did not have, built on the same
 * records and rules (services/hr-panel.js internals); no second employee, attendance, visit or notification store:
 *  - Attendance exceptions desk: missing check-in / check-out, late, early, GPS results (denied, unavailable, low
 *    accuracy, outside the boundary) and correction requests, computed from the punches. Reviewing a GPS exception
 *    records the HR decision on the attendance row (review_status); the punch itself is never changed here.
 *  - GPS & geofencing: approved office / factory locations (HR settings work_locations + branch geofences), attendance
 *    modes, verification history. Distance is computed on the server (haversine); no paid map service.
 *  - Travel & field visits: read-only view of the existing service_visits (Sales and Service Engineers). No customer
 *    requirement, diagnosis or report text is returned.
 *  - Onboarding and exit checklists (hr_onboarding, hr_profiles.exit_checklist) with the company's own items.
 *  - Login activation / deactivation REQUESTS (hr_account_requests): HR asks, the Super Admin decides. Activation issues a
 *    one-time temporary password (the role stays what was set at creation); deactivation uses the existing leaver flow
 *    (sessions end, open enquiries handed over, history kept).
 *  - Documents across employees, HR notifications, reminder notices (holidays, joinings, GPS exceptions).
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const hr = require('./hr-panel');

const I = () => hr._i();
const DAY = 86400000;

/* ------------------------------------------------------------------ attendance exceptions */
const EX_TYPES = {
  missing_check_in: 'Missing check-in', missing_check_out: 'Missing check-out', late: 'Late arrival', early: 'Early departure',
  incorrect_time: 'Incorrect attendance time', gps_denied: 'GPS permission denied', location_unavailable: 'Location unavailable',
  low_accuracy: 'Low GPS accuracy', outside_geofence: 'Outside authorised geofence', correction_request: 'Attendance correction request',
};
const GEO_TYPE = { permission_denied: 'gps_denied', location_unavailable: 'location_unavailable', unverified: 'location_unavailable', low_accuracy: 'low_accuracy', failed: 'outside_geofence' };
const isGpsType = (t) => ['gps_denied', 'location_unavailable', 'low_accuracy', 'outside_geofence'].includes(t);

function range(q, defDays = 6) {
  const { isoOk, istDay, addDays, fail } = I();
  const to = isoOk(q.to) ? q.to : istDay(); const from = isoOk(q.from) ? q.from : addDays(to, -defDays);
  if (to < from) fail(400, 'The end date is before the start date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 92) fail(400, 'Choose at most 93 days');
  return { from, to };
}

function exceptionItems(u, q = {}) {
  const { attendanceRows, correctionRows, GEO_EXCEPTION } = I();
  const { from, to } = range(q);
  const items = [];
  const corrByDay = new Map();
  for (const c of correctionRows(u, {}).filter((x) => !x.own && x.work_date >= from && x.work_date <= to)) corrByDay.set(`${c.user_id}|${c.work_date}`, c);
  for (const r of attendanceRows(u, { ...q, from, to, status: '' })) {
    const base = { user_id: r.user_id, employee: r.employee, employee_code: r.employee_code, department: r.department, branch: r.branch, date: r.date, attendance_id: r.attendance_id, shift: r.shift };
    const corr = corrByDay.get(`${r.user_id}|${r.date}`);
    const fixed = r.corrected || (corr && corr.status === 'approved');
    const state = (open) => (fixed ? 'corrected' : open ? 'open' : 'reviewed');
    if (r.status === 'absent') items.push({ ...base, type: 'missing_check_in', detail: r.shift ? `No check-in for shift ${r.shift}` : 'No check-in on a working day', status: state(true) });
    if (r.status === 'missing_punch') items.push({ ...base, type: 'missing_check_out', detail: r.check_out ? 'Closed automatically: no check-out by the employee' : 'No check-out recorded', status: state(true) });
    if (r.late) items.push({ ...base, type: 'late', detail: `${r.late_minutes} min after shift start`, status: state(true), indicator: true });
    if (r.early) items.push({ ...base, type: 'early', detail: `${r.early_minutes} min before shift end`, status: state(true), indicator: true });
    if (r.location && GEO_EXCEPTION.includes(r.location.status)) {
      const reviewed = ['reviewed_ok', 'reviewed_rejected'].includes(r.review_status);
      items.push({ ...base, type: GEO_TYPE[r.location.status] || 'location_unavailable', detail: r.location.note || '', status: fixed ? 'corrected' : reviewed ? 'reviewed' : 'open', review: reviewed ? { decision: r.review_status === 'reviewed_ok' ? 'accepted' : 'rejected', note: r.review_notes } : null, can_review: !reviewed && I().has(u, 'approve_corrections') && Number(r.user_id) !== Number(u.id) });
    }
  }
  for (const c of corrByDay.values()) {
    items.push({ user_id: c.user_id, employee: c.employee, date: c.work_date, type: c.kind === 'wrong_time' ? 'incorrect_time' : 'correction_request', correction_id: c.id, detail: `${c.kind_label}: ${c.reason}`, status: ['pending', 'info_requested'].includes(c.status) ? 'open' : c.status, can_decide: c.can_decide });
  }
  return items.map((x) => ({ ...x, label: EX_TYPES[x.type] })).sort((a, b) => b.date.localeCompare(a.date) || String(a.employee).localeCompare(String(b.employee)));
}
function exceptions(u, q = {}) {
  I().need(u, 'view_attendance');
  const { from, to } = range(q);
  const all = exceptionItems(u, q);
  const typed = all.filter((x) => (!q.type || x.type === q.type || (q.type === 'gps' && isGpsType(x.type))));
  const stage = q.stage || ''; const rows = typed.filter((x) => !stage || x.status === stage || (stage === 'resolved' && x.status !== 'open'));
  const counts = {}; for (const x of all.filter((y) => y.status === 'open')) counts[x.type] = (counts[x.type] || 0) + 1;
  return { from, to, rows: rows.slice(0, 2000), total: rows.length, open: all.filter((x) => x.status === 'open').length, counts, types: EX_TYPES, can_review: I().has(u, 'approve_corrections') };
}
/** HR decision on a GPS exception. The punch is kept as it is; the decision and reason go on the row and the audit log. */
function reviewException(u, attendanceId, body = {}) {
  const { need, empRow, inScope, fail, txt, audit, ring } = I();
  need(u, 'approve_corrections');
  const row = db.prepare('SELECT * FROM attendance WHERE id = ?').get(Number(attendanceId)); if (!row) fail(404, 'Attendance record not found');
  const emp = empRow(row.user_id); if (!emp || !inScope(u, emp)) fail(404, 'Attendance record not found');
  if (Number(row.user_id) === Number(u.id)) fail(403, 'Nobody reviews their own attendance', 'HR_SELF_APPROVAL');
  const decision = body.decision; if (!['accept', 'reject'].includes(decision)) fail(400, 'Decision must be accept or reject');
  const note = txt(body.note, 500); if (note.length < 3) fail(400, 'Give the reason for this decision');
  if (['reviewed_ok', 'reviewed_rejected'].includes(row.review_status)) fail(409, 'This exception has already been reviewed');
  const next = decision === 'accept' ? 'reviewed_ok' : 'reviewed_rejected';
  db.prepare('UPDATE attendance SET review_status = ?, reviewed_by = ?, review_notes = ? WHERE id = ?').run(next, u.id, `${decision === 'accept' ? 'Accepted' : 'Not accepted'}: ${note}`.slice(0, 500), row.id);
  audit(u, 'hr_attendance_exception_reviewed', 'attendance', row.user_id, { attendance_id: row.id, work_date: row.work_date, old: row.review_status || null, new: next, reason: note, punch_unchanged: true });
  ring([row.user_id], `exrev:${row.id}`, `Attendance location review: ${row.work_date}`, decision === 'accept' ? `HR accepted the location on your ${row.work_date} check-in. ${note}` : `HR did not accept the location on your ${row.work_date} check-in: ${note}. You can request a correction.`);
  return { ok: true, review_status: next };
}

/* ------------------------------------------------------------------ GPS & geofencing */
function gps(u, q = {}) {
  const { need, settings, attendanceRows, has, employeesIn, MODES } = I();
  need(u, 'view_attendance');
  const s = settings(); const { from, to } = range(q, 0);
  let geofences = [];
  try { geofences = db.prepare('SELECT g.id, COALESCE(g.branch_name, b.branch_name) AS name, b.state, g.lat, g.lng, g.radius_m FROM geofences g LEFT JOIN branches b ON b.id = g.branch_id WHERE g.lat IS NOT NULL').all(); } catch (_) { geofences = []; }
  const modes = {}; for (const e of employeesIn(u, q).filter((x) => Number(x.is_active) === 1)) { const m = e.attendance_mode || s.default_attendance_mode; modes[m] = (modes[m] || 0) + 1; }
  const history = attendanceRows(u, { ...q, from, to, status: '' }).filter((r) => r.attendance_id).map((r) => {
    const row = db.prepare('SELECT check_in_lat, check_in_lng, check_in_accuracy_m, geo_error FROM attendance WHERE id = ?').get(r.attendance_id) || {};
    return { date: r.date, user_id: r.user_id, employee: r.employee, branch: r.branch, mode: (r.location && r.location.mode) || null, check_in: r.check_in,
      lat: row.check_in_lat != null ? Math.round(row.check_in_lat * 1e5) / 1e5 : null, lng: row.check_in_lng != null ? Math.round(row.check_in_lng * 1e5) / 1e5 : null,
      accuracy_m: row.check_in_accuracy_m != null ? Math.round(row.check_in_accuracy_m) : null, geo_error: row.geo_error || null,
      result: r.location ? r.location.status : 'not_required', note: r.location ? r.location.note : null, review_status: r.review_status };
  });
  return {
    from, to, rules: { gps_required: !!s.gps_required, gps_max_accuracy_m: s.gps_max_accuracy_m, geofence_radius_m: s.geofence_radius_m, default_attendance_mode: s.default_attendance_mode },
    locations: s.work_locations.map((w, i) => ({ index: i, source: 'HR location', name: w.name, kind: w.kind || 'office', lat: w.lat, lng: w.lng, radius_m: w.radius_m })),
    branch_geofences: geofences.map((g) => ({ source: 'Branch geofence', name: g.name, state: g.state, lat: g.lat, lng: g.lng, radius_m: g.radius_m || 200 })),
    modes, mode_list: MODES, history: history.slice(0, 1000), total: history.length, can_manage: has(u, 'manage_settings'),
    limits: 'Browser location is not tamper-proof (it can be spoofed) and desktop computers often report only an approximate location. Results are for review, never automatic absence.',
  };
}
function saveLocations(u, body = {}) {
  return hr.saveSettings(u, { work_locations: body.work_locations, reason: body.reason, ...(body.gps_max_accuracy_m !== undefined ? { gps_max_accuracy_m: body.gps_max_accuracy_m } : {}), ...(body.geofence_radius_m !== undefined ? { geofence_radius_m: body.geofence_radius_m } : {}) });
}

/* ------------------------------------------------------------------ travel & field visits (read only) */
function visitRows(u, q = {}) {
  const { employeesIn, istDay } = I();
  const { from, to } = range(q, 29);
  const emps = new Map(employeesIn(u, q).map((e) => [Number(e.id), e]));
  if (!emps.size) return [];
  const ids = [...emps.keys()];
  // Columns added by later stages may be missing on an older database: select what exists, NULL for the rest.
  const have = new Set(db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name));
  const col = (c) => (have.has(c) ? `v.${c}` : `NULL AS ${c}`);
  const rows = db.prepare(`SELECT v.id, v.owner_id, v.scheduled_date, v.status, ${['visit_type', 'purpose', 'customer_place', 'visit_started_at', 'check_out_at', 'gps_lat', 'gps_lng', 'check_in_verified_at', 'check_out_verified_at'].map(col).join(', ')}, l.city
    FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id WHERE v.scheduled_date BETWEEN ? AND ? AND v.owner_id IN (${ids.map(() => '?').join(',')}) ORDER BY v.scheduled_date DESC, v.id DESC LIMIT 3000`).all(from, to, ...ids);
  const att = new Map(); for (const a of db.prepare(`SELECT user_id, work_date FROM attendance WHERE work_date BETWEEN ? AND ? AND user_id IN (${ids.map(() => '?').join(',')})`).all(from, to, ...ids)) att.set(`${a.user_id}|${a.work_date}`, true);
  return rows.map((v) => {
    const e = emps.get(Number(v.owner_id)) || {};
    const started = !!v.visit_started_at; const checkedIn = att.has(`${v.owner_id}|${v.scheduled_date}`);
    return { id: v.id, date: v.scheduled_date, user_id: v.owner_id, employee: e.name, department: e.department, branch: e.branch, visit_type: v.visit_type || 'visit', purpose: v.purpose || (v.visit_type === 'service' ? 'Service visit' : 'Customer visit'),
      place: v.customer_place || v.city || null, status: v.status, started_at: v.visit_started_at || null, ended_at: v.check_out_at || null,
      location_check: v.check_in_verified_at ? 'Verified at the customer' : (started && v.gps_lat != null ? 'GPS recorded at start' : started ? 'Started without GPS' : 'Not started'),
      attendance_exception: started && !checkedIn ? 'Visit started without a check-in that day' : (v.scheduled_date < istDay() && !started && !['completed', 'cancelled'].includes(String(v.status)) ? 'Visit date passed without a start' : null) };
  });
}
function visits(u, q = {}) {
  I().need(u, 'view_field_visits');
  const rows = visitRows(u, q); const { from, to } = range(q, 29);
  const by = {}; for (const r of rows) by[r.status || 'scheduled'] = (by[r.status || 'scheduled'] || 0) + 1;
  return { from, to, rows: rows.slice(0, 1000), total: rows.length, by_status: by, exceptions: rows.filter((r) => r.attendance_exception).length, read_only: true,
    note: 'Read only. Customer requirements, quotations, visit reports and service completion are changed only in the Sales / Service screens.' };
}

/* ------------------------------------------------------------------ onboarding */
const parse = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };
function lastRequest(uid, kind) { return db.prepare('SELECT * FROM hr_account_requests WHERE user_id = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(Number(uid), kind) || null; }
function onboardingState(uid) {
  const { empRow, settings, shiftFor, istDay } = I(); const s = settings(); const e = empRow(uid); if (!e) return null;
  const ob = db.prepare('SELECT * FROM hr_onboarding WHERE user_id = ?').get(Number(uid)) || null;
  const done = parse(ob && ob.checklist, {});
  const docs = db.prepare('SELECT DISTINCT category FROM hr_documents WHERE user_id = ?').all(Number(uid)).map((r) => r.category);
  const missingDocs = s.onboarding_documents.filter((c) => !docs.includes(c));
  const shift = shiftFor(uid, e.joining_date && String(e.joining_date).slice(0, 10) > istDay() ? String(e.joining_date).slice(0, 10) : istDay());
  const req = lastRequest(uid, 'activation');
  const loginActive = Number(e.is_active) === 1 && (e.account_status || 'active') === 'active';
  const steps = [
    { key: 'profile', label: 'Employee profile', done: !!(e.department && e.designation && e.joining_date && e.manager_id), detail: ['department', 'designation', 'joining_date', 'manager_id'].filter((k) => !e[k]).map((k) => k.replace(/_id$/, '').replace(/_/g, ' ')).join(', ') || 'Complete' },
    { key: 'documents', label: 'Joining documents', done: missingDocs.length === 0, detail: s.onboarding_documents.length ? (missingDocs.length ? `Missing: ${missingDocs.join(', ')}` : 'All required documents uploaded') : 'No documents required by the company settings' },
    { key: 'configuration', label: 'Shift and attendance mode', done: !!(shift && e.attendance_mode), detail: `${shift ? `Shift ${shift.name}` : 'No shift'} · ${e.attendance_mode ? `mode ${e.attendance_mode}` : 'no attendance mode'}` },
    { key: 'checklist', label: 'Assets and induction checklist', done: s.onboarding_checklist.every((x) => done[x]), detail: s.onboarding_checklist.length ? `${s.onboarding_checklist.filter((x) => done[x]).length} of ${s.onboarding_checklist.length} done` : 'No checklist items in the company settings' },
    { key: 'activation', label: 'CRM login activation (Super Admin approval)', done: loginActive, detail: loginActive ? 'Login active' : req ? `Request ${req.status}${req.decision_reason ? `: ${req.decision_reason}` : ''}` : 'Not requested yet' },
  ];
  const n = steps.filter((x) => x.done).length;
  return { user_id: e.id, name: e.name, employee_code: e.employee_code, department: e.department, designation: e.designation, joining_date: e.joining_date ? String(e.joining_date).slice(0, 10) : null, login: e.account_status || (Number(e.is_active) ? 'active' : 'deactivated'),
    started_at: ob ? ob.started_at : null, completed_at: ob ? ob.completed_at : null, checklist: s.onboarding_checklist.map((x) => ({ item: x, done: !!done[x] })), required_documents: s.onboarding_documents, steps, done: n, total: steps.length, percent: Math.round((n / steps.length) * 100), activation_request: req };
}
function onboardingList(u, q = {}) {
  const { need, employeesIn, istDay, addDays } = I(); need(u, 'view_employees');
  const today = istDay(); const rows = [];
  const started = new Set(db.prepare('SELECT user_id FROM hr_onboarding').all().map((r) => Number(r.user_id)));
  for (const e of employeesIn(u, q)) {
    const jd = e.joining_date ? String(e.joining_date).slice(0, 10) : null;
    if (!(started.has(Number(e.id)) || e.account_status === 'invited' || (jd && jd >= addDays(today, -30)))) continue;
    const st = onboardingState(e.id); if (!st) continue;
    if (q.stage === 'completed' ? !st.completed_at : q.stage === 'all' ? false : !!st.completed_at) continue;
    rows.push(st);
  }
  return { rows: rows.sort((a, b) => String(a.joining_date || '').localeCompare(String(b.joining_date || ''))), can_edit: I().has(u, 'edit_employees'), can_request: I().has(u, 'request_account_changes') };
}
function onboardingStart(u, uid) {
  const { need, empRow, inScope, fail, audit } = I(); need(u, 'edit_employees');
  const e = empRow(uid); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  db.prepare('INSERT OR IGNORE INTO hr_onboarding (user_id, checklist, started_by, started_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(e.id, '{}', u.id, Date.now(), Date.now());
  audit(u, 'hr_onboarding_started', 'user', e.id, {});
  return onboardingState(e.id);
}
function onboardingUpdate(u, uid, body = {}) {
  const { need, empRow, inScope, fail, audit, settings } = I(); need(u, 'edit_employees');
  const e = empRow(uid); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  const items = settings().onboarding_checklist;
  if (!db.prepare('SELECT 1 FROM hr_onboarding WHERE user_id = ?').get(e.id)) onboardingStart(u, uid);
  const ob = db.prepare('SELECT * FROM hr_onboarding WHERE user_id = ?').get(e.id); const cur = parse(ob.checklist, {});
  const next = { ...cur };
  for (const [k, v] of Object.entries(body.checklist || {})) { if (!items.includes(k)) fail(400, `"${k}" is not in the onboarding checklist`); next[k] = !!v; }
  db.prepare('UPDATE hr_onboarding SET checklist = ?, updated_at = ? WHERE user_id = ?').run(JSON.stringify(next), Date.now(), e.id);
  audit(u, 'hr_onboarding_checklist_changed', 'user', e.id, { old: cur, new: next });
  return onboardingState(e.id);
}
function onboardingComplete(u, uid) {
  const { need, empRow, inScope, fail, audit, ring } = I(); need(u, 'edit_employees');
  const e = empRow(uid); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  const st = onboardingState(e.id); const open = st.steps.filter((x) => !x.done);
  if (open.length) fail(409, `Onboarding is not complete: ${open.map((x) => x.label).join(', ')}`, 'ONBOARDING_INCOMPLETE');
  if (!db.prepare('SELECT 1 FROM hr_onboarding WHERE user_id = ?').get(e.id)) db.prepare('INSERT INTO hr_onboarding (user_id, checklist, started_by, started_at) VALUES (?, ?, ?, ?)').run(e.id, '{}', u.id, Date.now());
  db.prepare('UPDATE hr_onboarding SET completed_at = ?, updated_at = ? WHERE user_id = ?').run(Date.now(), Date.now(), e.id);
  audit(u, 'hr_onboarding_completed', 'user', e.id, { note: 'No permission granted by completing onboarding' });
  if (e.manager_id) ring([e.manager_id], `onbdone:${e.id}`, `Onboarding complete: ${e.name}`, 'All onboarding steps are done.');
  return onboardingState(e.id);
}

/* ------------------------------------------------------------------ login activation / deactivation requests */
const superAdmins = () => db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 AND COALESCE(account_status,'active') = 'active'").all().map((r) => r.id);
function requestOut(r, nm) { return { ...r, employee: nm.get(r.user_id) || null, requested_by_name: nm.get(r.requested_by) || null, decided_by_name: nm.get(r.decided_by) || null }; }
function requestAccount(u, uid, body = {}) {
  const { need, empRow, inScope, fail, txt, audit, ring, names } = I(); need(u, 'request_account_changes');
  const e = empRow(uid); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  if (Number(e.id) === Number(u.id)) fail(403, 'You cannot request a login change for yourself', 'HR_SELF');
  const kind = body.kind; if (!['activation', 'deactivation'].includes(kind)) fail(400, 'Request type: activation or deactivation');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  const active = Number(e.is_active) === 1 && (e.account_status || 'active') === 'active';
  if (kind === 'activation' && active) fail(409, 'The login is already active');
  if (kind === 'activation' && (e.employment_status && e.employment_status !== 'active')) fail(409, 'Only an active employee can get a login');
  if (kind === 'deactivation' && !(e.employment_status && e.employment_status !== 'active' && e.last_working_day)) fail(409, 'Set the exit status and last working day first');
  if (db.prepare("SELECT 1 FROM hr_account_requests WHERE user_id = ? AND kind = ? AND status = 'pending'").get(e.id, kind)) fail(409, `A ${kind} request for this employee is already waiting`, 'REQUEST_EXISTS');
  const id = db.prepare('INSERT INTO hr_account_requests (user_id, kind, status, reason, requested_by, requested_at) VALUES (?,?,?,?,?,?)').run(e.id, kind, 'pending', reason, u.id, Date.now()).lastInsertRowid;
  audit(u, kind === 'activation' ? 'hr_activation_requested' : 'hr_deactivation_requested', 'user', e.id, { request_id: id, reason, role: e.tier, last_working_day: e.last_working_day || null });
  ring(superAdmins(), `acct:${id}`, `Login ${kind} request: ${e.name}`, `${kind === 'activation' ? `Role ${e.tier}. ` : `Last working day ${e.last_working_day}. `}${reason} (requested by ${u.name}; decide in Control Centre › HR / Attendance › Account Requests)`);
  return requestOut(db.prepare('SELECT * FROM hr_account_requests WHERE id = ?').get(id), names());
}
function accountRequests(u, q = {}) {
  const { has, empRow, inScope, names, fail } = I();
  if (u.tier !== 'super_admin' && !has(u, 'request_account_changes')) fail(403, 'Not allowed', 'HR_RIGHT_MISSING');
  const nm = names();
  return { rows: db.prepare('SELECT * FROM hr_account_requests ORDER BY (status = \'pending\') DESC, id DESC LIMIT 500').all()
    .filter((r) => u.tier === 'super_admin' || (empRow(r.user_id) && inScope(u, empRow(r.user_id))))
    .filter((r) => !q.status || r.status === q.status).map((r) => requestOut(r, nm)), can_decide: u.tier === 'super_admin' };
}
function tempPassword() { const a = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz'; const d = '23456789'; const b = crypto.randomBytes(12); let s = ''; for (let i = 0; i < 10; i += 1) s += (i % 4 === 3 ? d : a)[b[i] % (i % 4 === 3 ? d.length : a.length)]; return `${s}${d[b[10] % d.length]}`; }
/** Super Admin only. Activation: one-time temporary password, must be changed at first sign-in; the role is unchanged. */
function decideAccount(u, id, body = {}) {
  const { fail, txt, audit, ring, empRow, istDay, names, deactivate, upsertProfile } = I();
  if (u.tier !== 'super_admin') fail(403, 'Only the Super Admin decides login activation and deactivation', 'HR_SUPER_ADMIN_ONLY');
  const r = db.prepare('SELECT * FROM hr_account_requests WHERE id = ?').get(Number(id)); if (!r) fail(404, 'Request not found');
  if (r.status !== 'pending') fail(409, `This request is already ${r.status}`);
  const decision = body.decision; if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give the reason for the decision (at least 5 characters)');
  const e = empRow(r.user_id); if (!e) fail(404, 'Employee not found');
  const now = Date.now(); let out = {};
  if (decision === 'reject') {
    db.prepare("UPDATE hr_account_requests SET status = 'rejected', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?").run(u.id, now, reason, r.id);
  } else if (r.kind === 'activation') {
    const pw = tempPassword();
    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ?, must_change_password = 1, is_active = 1, account_status = 'active' WHERE id = ?").run(bcrypt.hashSync(pw, 10), e.id);
      db.prepare("UPDATE hr_account_requests SET status = 'approved', decided_by = ?, decided_at = ?, decision_reason = ?, executed_at = ? WHERE id = ?").run(u.id, now, reason, now, r.id);
    })();
    out = { temporary_password: pw, note: 'Give this temporary password to the employee once; it must be changed at the first sign-in. The role is the one set when the employee was created.' };
  } else {
    db.prepare("UPDATE hr_account_requests SET status = 'approved', decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?").run(u.id, now, reason, r.id);
    if (e.last_working_day && e.last_working_day < istDay()) {
      const d = deactivate(u, e.id, 'approved'); db.prepare('UPDATE hr_account_requests SET executed_at = ? WHERE id = ?').run(Date.now(), r.id); out = { deactivated: true, handover: d && d.handover };
    } else { upsertProfile(e.id, { deactivation_status: `approved; closes after ${e.last_working_day}` }, u); out = { deactivated: false, scheduled_after: e.last_working_day }; }
  }
  audit(u, `hr_${r.kind}_${decision === 'approve' ? 'approved' : 'rejected'}`, 'user', e.id, { request_id: r.id, reason, requested_by: r.requested_by, ...(out.temporary_password ? { temporary_password_issued: true } : {}), ...(out.deactivated !== undefined ? { deactivated: out.deactivated } : {}) });
  ring([r.requested_by], `acctd:${r.id}`, `Login ${r.kind} ${decision === 'approve' ? 'approved' : 'rejected'}: ${e.name}`, reason);
  return { request: requestOut(db.prepare('SELECT * FROM hr_account_requests WHERE id = ?').get(r.id), names()), ...out };
}

/* ------------------------------------------------------------------ employee exit */
function handoverCounts(uid) {
  const n = (sql, ...a) => { try { return db.prepare(sql).get(...a).n; } catch (_) { return 0; } };
  return {
    open_enquiries: n("SELECT COUNT(*) n FROM leads WHERE owner_id = ? AND lower(coalesce(status,'new')) NOT IN ('won','lost','converted','closed')", uid),
    open_service_visits: n("SELECT COUNT(*) n FROM service_visits WHERE owner_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled')", uid),
    open_service_tickets: n("SELECT COUNT(*) n FROM service_complaints WHERE owner_id = ? AND COALESCE(status,'') NOT IN ('resolved','closed','cancelled')", uid),
    open_tasks: n("SELECT COUNT(*) n FROM tasks WHERE owner_id = ? AND COALESCE(status,'') NOT IN ('done','completed','cancelled')", uid),
  };
}
function exitState(uid) {
  const { empRow, settings } = I(); const s = settings(); const e = empRow(uid); if (!e) return null;
  const items = parse(e.exit_checklist, {});
  const docs = db.prepare('SELECT DISTINCT category FROM hr_documents WHERE user_id = ?').all(Number(uid)).map((r) => r.category);
  const missingDocs = s.exit_documents.filter((c) => !docs.includes(c));
  const h = handoverCounts(e.id); const pendingWork = Object.values(h).reduce((a, b) => a + b, 0);
  const req = lastRequest(uid, 'deactivation');
  const deactivated = (e.account_status === 'deactivated') || Number(e.is_active) === 0;
  const steps = [
    { key: 'initiated', label: 'Exit initiated', done: !!(e.employment_status && e.employment_status !== 'active'), detail: e.exit_reason || '' },
    { key: 'lwd', label: 'Last working day confirmed', done: !!e.last_working_day, detail: e.last_working_day || 'Not set' },
    { key: 'handover', label: 'Work handover', done: pendingWork === 0 || !!items.handover_confirmed, detail: pendingWork ? `${h.open_enquiries} enquiries, ${h.open_service_visits} visits, ${h.open_service_tickets} tickets, ${h.open_tasks} tasks still open (moved through the existing hand-over when the login closes)` : 'Nothing open' },
    { key: 'clearance', label: 'Assets and documents cleared', done: !!Number(e.assets_returned) && s.exit_checklist.every((x) => items[x]) && missingDocs.length === 0, detail: `${Number(e.assets_returned) ? 'Assets returned' : 'Assets not returned'}${s.exit_checklist.length ? ` · checklist ${s.exit_checklist.filter((x) => items[x]).length}/${s.exit_checklist.length}` : ''}${missingDocs.length ? ` · missing ${missingDocs.join(', ')}` : ''}` },
    { key: 'deactivation', label: 'Login deactivation (approval)', done: deactivated, detail: deactivated ? 'Login closed; history kept' : req ? `Request ${req.status}${req.decision_reason ? `: ${req.decision_reason}` : ''}` : 'Not requested' },
  ];
  const n = steps.filter((x) => x.done).length;
  return { user_id: e.id, name: e.name, employee_code: e.employee_code, department: e.department, manager_id: e.manager_id, status: e.employment_status, resignation_date: e.resignation_date, last_working_day: e.last_working_day, exit_reason: e.exit_reason,
    assets_returned: !!Number(e.assets_returned), clearance_status: e.clearance_status, checklist: s.exit_checklist.map((x) => ({ item: x, done: !!items[x] })), handover_confirmed: !!items.handover_confirmed, required_documents: s.exit_documents, handover: h, steps, done: n, total: steps.length, percent: Math.round((n / steps.length) * 100), completed: n === steps.length, deactivation_request: req, login: e.account_status || (Number(e.is_active) ? 'active' : 'deactivated') };
}
function exitList(u, q = {}) {
  const { need, employeesIn, names } = I(); need(u, 'manage_status');
  const nm = names();
  const rows = employeesIn(u, q).filter((e) => e.employment_status && e.employment_status !== 'active').map((e) => ({ ...exitState(e.id), manager: nm.get(e.manager_id) || null }))
    .filter((r) => (q.stage === 'completed' ? r.completed : q.stage === 'all' ? true : !r.completed));
  return { rows: rows.sort((a, b) => String(a.last_working_day || '').localeCompare(String(b.last_working_day || ''))), can_request: I().has(u, 'request_account_changes'), statuses: ['on_notice', 'resigned', 'terminated', 'retired', 'inactive'] };
}
function exitUpdate(u, uid, body = {}) {
  const { need, empRow, inScope, fail, audit, settings, upsertProfile } = I(); need(u, 'manage_status');
  const e = empRow(uid); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  if (!(e.employment_status && e.employment_status !== 'active')) fail(409, 'Start the exit first (status and last working day)');
  const items = settings().exit_checklist; const cur = parse(e.exit_checklist, {}); const next = { ...cur };
  for (const [k, v] of Object.entries(body.checklist || {})) { if (k !== 'handover_confirmed' && !items.includes(k)) fail(400, `"${k}" is not in the exit checklist`); next[k] = !!v; }
  const patch = { exit_checklist: JSON.stringify(next) };
  if (body.assets_returned !== undefined) patch.assets_returned = body.assets_returned ? 1 : 0;
  upsertProfile(e.id, patch, u);
  audit(u, 'hr_exit_checklist_changed', 'user', e.id, { old: { checklist: cur, assets_returned: !!Number(e.assets_returned) }, new: { checklist: next, assets_returned: patch.assets_returned !== undefined ? !!patch.assets_returned : !!Number(e.assets_returned) } });
  return exitState(e.id);
}

/* ------------------------------------------------------------------ documents (all employees in scope) */
function documents(u, q = {}) {
  const { need, employeesIn, docAllowed, DOC_CATS, has, txt, low } = I(); need(u, 'view_documents');
  const emps = new Map(employeesIn(u, q).map((e) => [Number(e.id), e]));
  if (!emps.size) return { rows: [], total: 0, categories: DOC_CATS };
  const ids = [...emps.keys()]; const search = low(txt(q.search, 80));
  const rows = db.prepare(`SELECT id, user_id, category, original_name, mime, size, sensitive, uploaded_by, uploaded_at FROM hr_documents WHERE user_id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 5000`).all(...ids)
    .filter((d) => docAllowed(u, d) && (!q.category || d.category === q.category) && (!q.user_id || Number(d.user_id) === Number(q.user_id)))
    .map((d) => { const e = emps.get(Number(d.user_id)); return { ...d, employee: e.name, employee_code: e.employee_code, department: e.department, category_label: DOC_CATS[d.category] || d.category, url: `/api/hr/documents/${d.id}` }; })
    .filter((d) => !search || [d.employee, d.employee_code, d.original_name].some((x) => low(x).includes(search)));
  const size = Math.min(Math.max(parseInt(q.size, 10) || 50, 10), 200); const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const cats = Object.fromEntries(Object.entries(DOC_CATS).filter(([k]) => k !== 'payroll' || has(u, 'view_payroll_documents')));
  return { rows: rows.slice((page - 1) * size, page * size), total: rows.length, page, size, categories: cats, can_upload: has(u, 'manage_documents'), payroll_visible: has(u, 'view_payroll_documents'),
    rules: 'PDF, JPG, PNG or WEBP, at most 10 MB. Files are stored outside the public folder and opened only through the CRM after a permission check; every view is audited.' };
}

/* ------------------------------------------------------------------ notifications */
const NOTE_GROUP = (key) => (/^(leave|leaved|leavehr|leaveap)/.test(key) ? 'leave' : /^(corr|miss|late|exrev|gps)/.test(key) ? 'attendance' : /^(onb|acct|deact|exit)/.test(key) ? 'hr' : /^(hol|join|shift)/.test(key) ? 'hr' : 'system');
function notifications(u, q = {}) {
  const rows = db.prepare("SELECT id, title, message, sent_at, read_at, entity_id FROM notifications WHERE user_id = ? AND (entity_id LIKE 'hr:%' OR entity_id LIKE 'deact:%') ORDER BY id DESC LIMIT 300").all(u.id)
    .map((n) => { const key = String(n.entity_id).split(':')[1] || ''; return { id: n.id, title: n.title, message: n.message, sent_at: n.sent_at, read: !!n.read_at, group: NOTE_GROUP(key) }; })
    .filter((n) => !q.group || q.group === 'all' || n.group === q.group);
  return { rows, unread: rows.filter((n) => !n.read).length, groups: ['all', 'attendance', 'leave', 'hr', 'system'] };
}
/* ------------------------------------------------------------------ HR audit trail (Super Admin / HR settings holders) */
function auditTrail(u, q = {}) {
  const { has, fail, txt } = I();
  if (u.tier !== 'super_admin' && !has(u, 'manage_settings')) fail(403, 'The HR audit trail is for the Super Admin and HR settings holders', 'HR_NO_ACCESS');
  const where = ["(a.action LIKE 'hr\\_%' ESCAPE '\\' OR a.action = 'deactivated' OR (a.entity_type = 'app_settings' AND a.entity_id = 'hr_settings'))"]; const args = [];
  const s = txt(q.search, 80); if (s) { where.push('(a.action LIKE ? OR a.details LIKE ? OR u.name LIKE ?)'); args.push(`%${s}%`, `%${s}%`, `%${s}%`); }
  const limit = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 200));
  const sql = `FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE ${where.join(' AND ')}`;
  return { total: db.prepare(`SELECT COUNT(*) n ${sql}`).get(...args).n, items: db.prepare(`SELECT a.*, u.name AS actor_name ${sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(...args, limit) };
}
function markRead(u, ids) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean).slice(0, 300);
  if (!list.length) return { updated: 0 };
  const r = db.prepare(`UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND id IN (${list.map(() => '?').join(',')})`).run(Date.now(), u.id, ...list);
  return { updated: r.changes };
}

/* ------------------------------------------------------------------ reminder notices (from the daily HR sweep) */
function sweepNotices(now = Date.now()) {
  const { settings, istDay, addDays, ring, holders, empRow, attendanceRows, GEO_EXCEPTION } = I(); const s = settings(); const today = istDay(now); const out = { gps: 0, holidays: 0, joinings: 0 };
  const sys = { id: null, tier: 'super_admin', name: 'System' };
  if (s.notify_gps_exceptions) {
    const yday = addDays(today, -1);
    for (const r of attendanceRows(sys, { from: yday, to: yday }).filter((x) => x.location && GEO_EXCEPTION.includes(x.location.status))) {
      const e = empRow(r.user_id); out.gps += ring(holders('approve_corrections', e, r.user_id), `gps:${r.user_id}:${yday}`, `GPS exception: ${r.employee}`, `${yday}: ${r.location.note || r.location.status}. Review it on Attendance Exceptions.`) ? 1 : 0;
    }
  }
  if (s.holiday_notice_days > 0) {
    const until = addDays(today, s.holiday_notice_days);
    for (const h of db.prepare("SELECT * FROM hr_holidays WHERE status = 'active' AND holiday_date > ? AND holiday_date <= ?").all(today, until)) {
      const ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND COALESCE(account_status,'active') = 'active'").all().map((x) => x.id).filter((x) => I().holidayApplies(h, empRow(x)));
      out.holidays += ring(ids, `holsoon:${h.id}`, `Upcoming holiday: ${h.name}`, `${h.holiday_date}${h.state ? ` · ${h.state}` : ''}${h.branch ? ` · ${h.branch}` : ''}`);
    }
  }
  if (s.joining_notice_days > 0) {
    const until = addDays(today, s.joining_notice_days);
    for (const e of db.prepare("SELECT id, name, joining_date, manager_id, state, branch, department FROM users WHERE joining_date IS NOT NULL AND substr(joining_date, 1, 10) BETWEEN ? AND ?").all(today, until)) {
      const st = onboardingState(e.id); const open = st ? st.steps.filter((x) => !x.done).map((x) => x.label) : [];
      out.joinings += ring([e.manager_id, ...holders('edit_employees', e)].filter(Boolean), `joinsoon:${e.id}`, `Joining on ${String(e.joining_date).slice(0, 10)}: ${e.name}`, open.length ? `Onboarding still open: ${open.join(', ')}` : 'Onboarding steps are complete.');
    }
  }
  return out;
}

module.exports = {
  EX_TYPES, exceptions, exceptionItems, reviewException, gps, saveLocations, visits, visitRows,
  onboardingList, onboardingState, onboardingStart, onboardingUpdate, onboardingComplete,
  requestAccount, accountRequests, decideAccount, exitList, exitState, exitUpdate, handoverCounts,
  documents, notifications, markRead, sweepNotices, auditTrail };
