'use strict';

/**
 * HR / Attendance Administrator panel (spec 2.15, 4 Dec 2026). Reuses what exists - no second employee or login store:
 *  - employees            users (one row per person; login stays with the existing user / invite workflow)
 *  - punches              attendance (check-in / check-out / breaks / GPS, routes/attendance.js) - never overwritten
 *                         silently: a correction keeps the original punch in original_check_in_at / _out_at
 *  - leave                employee_leaves (+ manager / HR steps), corrections attendance_corrections (+ workflow cols)
 * New: hr_profiles (HR-only extras), hr_shifts + hr_shift_assignments (history), hr_holidays, hr_leave_adjustments,
 * hr_documents, hr_settings in app_settings.
 *
 * Decisions (project management, 4 Dec 2026; reversible by setting):
 *  - HR rights (14) are separate from the role matrix: hr_admin gets all, the Super Admin grants subsets per person
 *    (an "HR Executive" preset), plus a state / branch scope. Reporting managers see their own reports only.
 *  - Nothing about pay: no salary, bank or reimbursement field is read or returned by this panel.
 *  - Status is computed from the punches and the assigned shift: late after the grace period, early before the end
 *    less the early grace, half day below the half-day minutes, a missing check-out is "Missing punch" (never a full
 *    day), and nobody is "Absent" for today before the attendance cut-off time.
 *  - GPS is checked only on the punches people already record; there is no background tracking. A punch outside every
 *    approved location is flagged "failed" for review, never changed.
 *  - "Create employee" makes the users row in status 'invited' with no usable password: the Super Admin / IT enables
 *    the login through the existing user screen. Leavers are deactivated (existing flow + leaver hand-over) only on
 *    or after the last working day.
 */

const crypto = require('crypto');
const db = require('../db');

const DAY = 86400000; const IST = 5.5 * 3600000;
const fail = (status, message, code, extra) => { const e = new Error(message); e.status = status; if (code) e.code = code; e.extra = { ...(code ? { code } : {}), ...(extra || {}) }; throw e; };
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
const istDay = (ms = Date.now()) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const istMin = (ms) => { const d = new Date(Number(ms) + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const hhmm = (s) => { if (!/^\d{2}:\d{2}$/.test(String(s || ''))) return null; const [h, m] = String(s).split(':').map(Number); return h < 24 && m < 60 ? h * 60 + m : null; };
const isoOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const atIst = (d, mins) => Date.parse(`${d}T00:00:00Z`) - IST + mins * 60000;
const fmtM = (m) => (m == null ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u ? u.id : null, action, type, String(id), details || {}); } catch (_) { /* never blocks */ } };

const RIGHTS = {
  view_employees: 'View employees', edit_employees: 'Create / edit employee records', manage_status: 'Employee status and exit', view_documents: 'View HR documents (incl. identity)', manage_documents: 'Upload HR documents',
  view_sensitive_fields: 'View unmasked personal / emergency fields', edit_sensitive_fields: 'Edit sensitive profile fields',
  view_attendance: 'View attendance', approve_corrections: 'Approve attendance corrections', review_leave: 'Review leave (HR verification)', approve_leave: 'Approve leave',
  adjust_leave: 'Adjust leave balances', manage_shifts: 'Manage shifts', manage_holidays: 'Manage holidays', view_reports: 'View HR reports', export_reports: 'Export HR reports', manage_settings: 'HR settings',
  // 12 Dec 2026 (HR panel completion): field visits (read only), login activation / deactivation REQUESTS (the Super Admin
  // decides), and salary / payroll documents - the last is never part of any default: the Super Admin grants it per person.
  view_field_visits: 'View travel and field visits', request_account_changes: 'Request login activation / deactivation', view_payroll_documents: 'View salary / payroll documents',
};
const ALL = Object.keys(RIGHTS);
const PRESETS = {
  hr_admin: ALL.filter((r) => r !== 'view_payroll_documents'),
  hr_manager: ['view_employees', 'view_attendance', 'approve_corrections', 'review_leave', 'approve_leave', 'view_reports'],
  hr_executive: ['view_employees', 'edit_employees', 'view_documents', 'manage_documents', 'view_attendance', 'review_leave', 'view_reports', 'view_field_visits', 'request_account_changes'],
  attendance_admin: ['view_employees', 'view_attendance', 'approve_corrections', 'manage_shifts', 'manage_holidays', 'view_reports'],
  leave_admin: ['view_employees', 'review_leave', 'approve_leave', 'adjust_leave', 'view_reports'],
  hr_document_admin: ['view_employees', 'view_documents', 'manage_documents'],
};
const TIER_DEFAULTS = { super_admin: ALL, hr_admin: ALL.filter((r) => r !== 'view_payroll_documents') };
const HR_FEATURE_IDS = {
  'hr.employees': 'employee-records', 'hr.employee_status': 'employment-status-exit', 'hr.attendance': 'attendance',
  'hr.corrections': 'attendance-corrections', 'hr.leave': 'leave-management', 'hr.shifts': 'shifts-holidays',
  'hr.documents': 'employee-documents', 'hr.sensitive_fields': 'sensitive-employee-fields',
  'hr.reports': 'hr-reports', 'hr.settings': 'hr-settings',
};
const HR_RIGHT_FEATURE = {
  view_employees: ['hr.employees', 'V'], edit_employees: ['hr.employees', 'C'], manage_status: ['hr.employee_status', 'E'],
  view_attendance: ['hr.attendance', 'V'], approve_corrections: ['hr.corrections', 'A'],
  review_leave: ['hr.leave', 'V'], approve_leave: ['hr.leave', 'A'], adjust_leave: ['hr.leave', 'E'],
  manage_shifts: ['hr.shifts', 'E'], manage_holidays: ['hr.shifts', 'C'],
  view_documents: ['hr.documents', 'V'], manage_documents: ['hr.documents', 'C'],
  view_sensitive_fields: ['hr.sensitive_fields', 'V'], edit_sensitive_fields: ['hr.sensitive_fields', 'E'],
  view_reports: ['hr.reports', 'V'], export_reports: ['hr.reports', 'X'], manage_settings: ['hr.settings', 'E'],
};
const STATUSES = ['active', 'on_notice', 'resigned', 'terminated', 'retired', 'inactive'];
const EXIT_STATUSES = ['resigned', 'terminated', 'retired', 'inactive'];
const KEY = 'hr_settings';
const DEFAULT_LEAVE_TYPES = [
  { code: 'CL', name: 'Casual Leave', annual: 12, paid: true, doc_required: false, active: true }, { code: 'SL', name: 'Sick Leave', annual: 6, paid: true, doc_required: false, active: true },
  { code: 'EL', name: 'Earned / Privilege Leave', annual: 15, paid: true, doc_required: false, active: true }, { code: 'LOP', name: 'Unpaid Leave', annual: 0, paid: false, doc_required: false, active: true },
  { code: 'CO', name: 'Compensatory Off', annual: 0, paid: true, doc_required: false, active: true },
];
const DEFAULTS = {
  rights: {}, scopes: {}, employee_id_prefix: 'TP-', employee_id_digits: 4, departments: [], designations: [], employment_types: ['Permanent', 'Probation', 'Contract', 'Intern'],
  default_shift_id: null, default_weekly_off: [0], early_grace_minutes: 0, half_day_minutes: 240, attendance_cutoff: '11:00', late_repeat_count: 3,
  leave_types: DEFAULT_LEAVE_TYPES, leave_year_start_month: 1, leave_manager_step: true, leave_hr_verify_step: false,
  gps_required: false, work_locations: [], geofence_radius_m: 200, correction_window_days: 30,
  // 12 Dec 2026 (HR panel completion). Absence: 'shift_end' = nobody is Absent today before their own shift has ended
  // (no universal cut-off); 'cutoff' = the attendance_cutoff time above. People without a shift always use the cut-off.
  absent_marking: 'shift_end', gps_max_accuracy_m: 100, default_attendance_mode: 'office',
  // Onboarding / exit checklists are company policy: empty until HR / the Super Admin enters them (nothing invented).
  onboarding_documents: [], onboarding_checklist: [], exit_checklist: [], exit_documents: [],
  // Login changes: HR requests, the Super Admin decides. auto_deactivate_after_lwd keeps the 4 Dec safety net (the login
  // closes the day after the last working day even if nobody decided) - a management decision, reported.
  deactivation_needs_approval: true, auto_deactivate_after_lwd: true,
  notify_missing_punch: true, notify_gps_exceptions: true, holiday_notice_days: 3, joining_notice_days: 3,
};

/* ------------------------------------------------------------------ schema */
let ready = false;
function addCols(table, defs) { let cols; try { cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name); } catch (_) { return; } if (!cols.length) return; for (const [c, d] of defs) if (!cols.includes(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${d}`); }
function ensure() {
  if (ready) return;
  try { require('./attendance-day').ensureColumns(); } catch (_) { /* checkout_method */ }
  try { require('../routes/staff-scope'); } catch (_) { /* 21 Dec 2026: adds users.avatar_url etc. on a fresh database, also when the HR job runs first */ }
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_leaves (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, leave_type TEXT NOT NULL DEFAULT 'Casual', start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      days_count REAL NOT NULL DEFAULT 1, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', applied_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_notes TEXT);
    CREATE TABLE IF NOT EXISTS attendance_corrections (id INTEGER PRIMARY KEY AUTOINCREMENT, attendance_id INTEGER, user_id INTEGER NOT NULL, work_date TEXT NOT NULL, original_status TEXT, corrected_status TEXT,
      original_check_in INTEGER, corrected_check_in INTEGER, original_check_out INTEGER, corrected_check_out INTEGER, reason TEXT NOT NULL, requested_by INTEGER NOT NULL, approved_by INTEGER,
      status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_profiles (user_id INTEGER PRIMARY KEY, gender TEXT, personal_phone TEXT, employment_type TEXT, work_location TEXT, weekly_off TEXT, attendance_policy TEXT, leave_policy TEXT,
      gps_required INTEGER, allowed_outside INTEGER NOT NULL DEFAULT 0, employment_status TEXT NOT NULL DEFAULT 'active', resignation_date TEXT, last_working_day TEXT, exit_reason TEXT, exit_remarks TEXT,
      clearance_status TEXT, assets_returned INTEGER NOT NULL DEFAULT 0, deactivation_status TEXT, deactivated_at INTEGER, updated_by INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS hr_shifts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'general', start_min INTEGER NOT NULL, end_min INTEGER NOT NULL,
      break_minutes INTEGER NOT NULL DEFAULT 0, grace_minutes INTEGER NOT NULL DEFAULT 0, weekly_off TEXT, department TEXT, branch TEXT, effective_from TEXT, status TEXT NOT NULL DEFAULT 'active',
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS hr_shift_assignments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, shift_id INTEGER NOT NULL, previous_shift_id INTEGER, effective_from TEXT NOT NULL,
      reason TEXT NOT NULL, changed_by INTEGER NOT NULL, changed_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_hr_shift_asg_user ON hr_shift_assignments(user_id, effective_from);
    CREATE TABLE IF NOT EXISTS hr_holidays (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, holiday_date TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'public', state TEXT, branch TEXT, user_ids TEXT,
      description TEXT, status TEXT NOT NULL DEFAULT 'active', created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS hr_leave_adjustments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, leave_code TEXT NOT NULL, year INTEGER NOT NULL, delta REAL NOT NULL, reason TEXT NOT NULL,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_documents (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, entity TEXT NOT NULL DEFAULT 'employee', entity_id TEXT, category TEXT NOT NULL, original_name TEXT, path TEXT NOT NULL,
      mime TEXT, size INTEGER, sensitive INTEGER NOT NULL DEFAULT 0, uploaded_by INTEGER NOT NULL, uploaded_at INTEGER NOT NULL);
  `);
  addCols('attendance', [['original_check_in_at', 'INTEGER'], ['original_check_out_at', 'INTEGER'], ['corrected_by_request', 'INTEGER']]);
  addCols('employee_leaves', [['leave_code', 'TEXT'], ['half_day', 'INTEGER NOT NULL DEFAULT 0'], ['manager_id', 'INTEGER'], ['manager_status', 'TEXT'], ['manager_by', 'INTEGER'], ['manager_at', 'INTEGER'],
    ['manager_note', 'TEXT'], ['hr_verified_by', 'INTEGER'], ['hr_verified_at', 'INTEGER'], ['hr_note', 'TEXT']]);
  addCols('attendance_corrections', [['kind', 'TEXT'], ['decided_at', 'INTEGER'], ['decision_note', 'TEXT'], ['info_note', 'TEXT'], ['employee_reply', 'TEXT']]);
  // 12 Dec 2026 (HR panel completion): see services/hr-ops.js. Two small tables; everything else reuses existing rows.
  addCols('attendance', [['geo_error', 'TEXT']]);
  addCols('hr_profiles', [['attendance_mode', 'TEXT'], ['exit_checklist', 'TEXT']]);
  db.exec(`CREATE TABLE IF NOT EXISTS hr_onboarding (user_id INTEGER PRIMARY KEY, checklist TEXT, started_by INTEGER, started_at INTEGER NOT NULL, completed_at INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS hr_account_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT NOT NULL,
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_reason TEXT, executed_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_hr_account_requests_user ON hr_account_requests(user_id, kind, status);
    CREATE INDEX IF NOT EXISTS idx_hr_documents_user ON hr_documents(user_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_corrections_user ON attendance_corrections(user_id, work_date);`);
  ready = true;
}

/* ------------------------------------------------------------------ settings, rights, scope */
/* 12 Dec 2026 performance: the HR settings, the viewer's rights and scope and the reporting line were re-read from the
 * database once per employee row (about 400 times per page). Request handlers are synchronous (better-sqlite3), so a
 * cache that empties on the next turn of the event loop never crosses requests; every HR settings or rights write
 * empties it at once as well. */
let memo = null;
function memoGet(key, fn) { if (!memo) { memo = new Map(); setImmediate(() => { memo = null; }); } if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); }
function memoReset() { memo = null; }
function settings() {
  const s = memoGet('settings', () => { const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); try { return row ? JSON.parse(row.value) : {}; } catch (_) { return {}; } });
  return { ...DEFAULTS, ...s, rights: { ...(s.rights || {}) }, scopes: { ...(s.scopes || {}) }, leave_types: Array.isArray(s.leave_types) && s.leave_types.length ? s.leave_types : DEFAULT_LEAVE_TYPES };
}
function centralFeatureActions(u, featureKey) {
  if (!u || !featureKey) return null;
  const featureId = HR_FEATURE_IDS[featureKey]; if (!featureId) return null;
  const rows = db.prepare(`SELECT target_type, actions_json FROM rbac_feature_permissions WHERE panel_id = '2-15' AND feature_id = ? AND ((target_type = 'employee' AND target_id = ?) OR (target_type = 'role' AND target_id = 'hr_admin'))`)
    .all(featureId, String(u.id));
  const row = rows.find((x) => x.target_type === 'employee') || (u.tier === 'hr_admin' ? rows.find((x) => x.target_type === 'role') : null);
  if (row) {
    try { const value = JSON.parse(row.actions_json); return Array.isArray(value) ? value : []; }
    catch (_) { return []; }
  }
  return null;
}
function effectiveFeatureActions(u, featureKey) {
  const actions = centralFeatureActions(u, featureKey);
  if (actions !== null) return actions;
  const map = Object.fromEntries(Object.entries(HR_RIGHT_FEATURE).filter(([, v]) => v[0] === featureKey).map(([right, v]) => [v[1], right]));
  return Object.entries(map).filter(([, right]) => rightsFor(u).includes(right)).map(([action]) => action);
}
function rightsFor(u) {
  if (!u) return [];
  if (u.tier === 'super_admin') return ALL.slice();
  return memoGet(`rights:${u.id}:${u.tier}`, () => rightsForUncached(u)).slice();
}
function rightsForUncached(u) {
  const s = settings(); const own = s.rights[String(u.id)];
  const legacy = Array.isArray(own) ? own.filter((r) => RIGHTS[r]) : (TIER_DEFAULTS[u.tier] || []).slice();
  const central = new Map();
  for (const [right, [featureKey]] of Object.entries(HR_RIGHT_FEATURE)) if (!central.has(featureKey)) central.set(featureKey, centralFeatureActions(u, featureKey));
  return ALL.filter((right) => {
    const spec = HR_RIGHT_FEATURE[right];
    const configured = spec ? central.get(spec[0]) : null;
    if (configured !== null && configured !== undefined) return configured.includes(spec[1]);
    if (right === 'view_sensitive_fields') return legacy.includes('view_employees');
    if (right === 'edit_sensitive_fields') return legacy.includes('edit_employees');
    if (right === 'manage_documents') return legacy.includes('view_documents');
    return legacy.includes(right);
  });
}
const has = (u, r) => rightsFor(u).includes(r);
const isHr = (u) => rightsFor(u).length > 0;
function need(u, r) { ensure(); if (!has(u, r)) fail(403, `You do not have the HR right "${RIGHTS[r]}". The Super Admin grants it in HR > Settings.`, 'HR_RIGHT_MISSING', { right: r }); }
function scopeOf(u) {
  if (u.tier === 'super_admin') return null;
  return memoGet(`scope:${u.id}:${u.tier}:${u.state}:${u.branch}:${u.department}`, () => scopeOfUncached(u));
}
function scopeOfUncached(u) {
  const saved = settings().scopes[String(u.id)] || {};
  const states = (saved.states || []).map(low); const branches = (saved.branches || []).map(low); const departments = (saved.departments || []).map(low);
  let selfOnly = false; let teamOnly = false;
  try {
    const { getPanelDataScopeOverrides } = require('./rbac-discount-engine');
    const central = getPanelDataScopeOverrides({ id: u.id, tier: u.tier }, '2-15');
    const keys = [central.role_scope, central.employee_scope].filter(Boolean);
    if (keys.includes('self_leads_only')) selfOnly = true;
    if (keys.includes('team_wise')) teamOnly = true;
    if (keys.includes('branch_wise')) branches.push(low(u.branch) || '__no_branch__');
    if (keys.includes('state_wise')) states.push(low(u.state) || '__no_state__');
    if (keys.includes('department_wise')) departments.push(low(u.department) || '__no_department__');
  } catch (_) { /* legacy HR scope remains in force if central scopes are unavailable */ }
  if (!states.length && !branches.length && !departments.length && !selfOnly && !teamOnly) return null;
  return { states: [...new Set(states)], branches: [...new Set(branches)], departments: [...new Set(departments)], selfOnly, teamOnly };
}
const inScope = (u, emp) => {
  const s = scopeOf(u); if (!s) return true;
  if (s.selfOnly && Number(emp.id) !== Number(u.id)) return false;
  if (s.teamOnly && Number(emp.id) !== Number(u.id) && !reportsOf(u.id).has(Number(emp.id))) return false;
  return (!s.states.length || s.states.includes(low(emp.state))) && (!s.branches.length || s.branches.includes(low(emp.branch))) && (!s.departments.length || s.departments.includes(low(emp.department)));
};
/** Everyone below this person in the reporting line (any depth). */
function reportsOf(uid) { return memoGet(`reports:${Number(uid)}`, () => reportsOfUncached(uid)); }
function reportsOfUncached(uid) {
  const all = db.prepare('SELECT id, manager_id FROM users').all(); const kids = new Map();
  for (const r of all) if (r.manager_id) { const k = kids.get(Number(r.manager_id)) || []; k.push(r.id); kids.set(Number(r.manager_id), k); }
  const out = new Set(); const stack = [...(kids.get(Number(uid)) || [])];
  while (stack.length) { const x = stack.pop(); if (out.has(x) || x === Number(uid)) continue; out.add(x); stack.push(...(kids.get(x) || [])); }
  return out;
}
/** Who can this user see in HR views: 'hr' scope (rights + scope), or own team as manager, or self. */
function visible(u, emp, purpose = 'hr') {
  if (!emp) return false;
  if (Number(emp.id) === Number(u.id)) return purpose !== 'hr' || isHr(u);
  if (isHr(u) && inScope(u, emp)) return true;
  if (purpose === 'team' && reportsOf(u.id).has(Number(emp.id))) return true;
  return false;
}
function holders(right, emp, exceptId) {
  const s = settings();
  return db.prepare("SELECT * FROM users WHERE is_active = 1 AND COALESCE(account_status,'active') NOT IN ('suspended','deactivated','invited') AND (tier IN ('hr_admin','super_admin') OR CAST(id AS TEXT) IN (SELECT value FROM json_each(?)))").all(JSON.stringify(Object.keys(s.rights)))
    .filter((x) => rightsFor(x).includes(right) && Number(x.id) !== Number(exceptId) && (!emp || inScope(x, emp) || x.tier === 'super_admin')).map((x) => x.id);
}
function syncCentralSensitiveRights(actor, uid, rights, reason) {
  const featureId = HR_FEATURE_IDS['hr.sensitive_fields'];
  const targetId = String(uid);
  const row = db.prepare(`SELECT actions_json FROM rbac_feature_permissions
    WHERE target_type = 'employee' AND target_id = ? AND panel_id = '2-15' AND feature_id = ?`).get(targetId, featureId);
  let previous = null;
  if (row) { try { previous = JSON.parse(row.actions_json); } catch (_) { previous = []; } }
  const next = rights === null ? null : [
    ...(rights.includes('view_sensitive_fields') ? ['V'] : []),
    ...(rights.includes('edit_sensitive_fields') ? ['E'] : []),
  ];
  if (JSON.stringify(previous) === JSON.stringify(next)) return;
  if (next === null) {
    db.prepare(`DELETE FROM rbac_feature_permissions WHERE target_type = 'employee' AND target_id = ? AND panel_id = '2-15' AND feature_id = ?`).run(targetId, featureId);
  } else {
    db.prepare(`INSERT INTO rbac_feature_permissions
      (target_type, target_id, panel_id, feature_id, actions_json, reason, updated_by, updated_at)
      VALUES ('employee', ?, '2-15', ?, ?, ?, ?, ?)
      ON CONFLICT(target_type, target_id, panel_id, feature_id) DO UPDATE SET
        actions_json = excluded.actions_json, reason = excluded.reason,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(targetId, featureId, JSON.stringify(next), reason, actor.id, Date.now());
  }
  audit(actor, 'feature_permission_changed', 'rbac_feature_permissions', `employee:${targetId}:2-15:${featureId}`, {
    previous_value: previous, new_value: next, target_type: 'employee', target_id: targetId,
    panel_id: '2-15', feature_id: featureId, reason, source: 'hr_settings',
  });
}
function ring(ids, key, title, message) {
  const { insertNotification } = require('../routes/notifications'); let n = 0;
  for (const uid of [...new Set(ids)].filter(Boolean)) { try { if (insertNotification('order_event', 0, { entity_id: `hr:${key}:${uid}`, lead_id: null, user_id: uid, due_at: null, title, message }) !== false) n++; } catch (_) { /* best effort */ } }
  return n;
}
const EMP_COLS = 'u.id, u.name, u.email, u.tier, u.role, u.state, u.branch, u.department, u.designation, u.employee_code, u.manager_id, u.joining_date, u.business_mobile_number, u.avatar_url, u.dob, u.current_address, u.city, u.pin_code, u.alternate_email, u.emergency_contact_name, u.emergency_contact_relation, u.emergency_contact_phone, u.emergency_contact_address, u.is_active, u.account_status, u.mobile_access, u.created_at';
function empRow(id) {
  ensure();
  const e = db.prepare(`SELECT ${EMP_COLS}, p.* FROM users u LEFT JOIN hr_profiles p ON p.user_id = u.id WHERE u.id = ?`).get(Number(id));
  if (!e) return null; e.id = Number(id); return e;
}

function saveSettings(u, body = {}) {
  ensure(); memoReset();
  const cur = settings(); const next = { ...cur };
  const saOnly = ['rights', 'scopes'].some((k) => body[k] !== undefined);
  if (saOnly && u.tier !== 'super_admin') fail(403, 'Only the Super Admin grants HR rights and scopes', 'HR_SUPER_ADMIN_ONLY');
  if (saOnly && (body.confirmed !== true || txt(body.reason, 500).length < 5)) fail(400, 'Confirm the HR access change and enter an audit reason of at least 5 characters', 'HR_ACCESS_CONFIRMATION_REQUIRED');
  if (!saOnly || Object.keys(body).some((k) => !['rights', 'scopes'].includes(k))) need(u, 'manage_settings');
  // 12 Dec 2026: the login deactivation approval rules belong to the Super Admin (HR cannot loosen its own control).
  if (['deactivation_needs_approval', 'auto_deactivate_after_lwd'].some((k) => body[k] !== undefined) && u.tier !== 'super_admin') fail(403, 'Only the Super Admin changes the login deactivation rules', 'HR_SUPER_ADMIN_ONLY');
  // 12 Dec 2026 (HR panel completion): every HR settings change carries a reason in the audit log.
  if (txt(body.reason, 500).length < 5) fail(400, 'Enter the reason for this change (at least 5 characters); it is kept in the audit log', 'HR_REASON_REQUIRED');
  if (body.rights) {
    next.rights = { ...cur.rights };
    for (const [uid, v] of Object.entries(body.rights)) {
      if (!db.prepare('SELECT id FROM users WHERE id = ?').get(Number(uid))) fail(400, `User ${uid} not found`);
      if (v === null) delete next.rights[uid];
      else { const list = typeof v === 'string' ? (PRESETS[v] || fail(400, `Unknown preset ${v}`)) : v; const bad = list.filter((r) => !RIGHTS[r]); if (bad.length) fail(400, `Unknown right: ${bad.join(', ')}`); next.rights[uid] = [...new Set(list)]; }
    }
  }
  if (body.scopes) { next.scopes = { ...cur.scopes }; for (const [uid, v] of Object.entries(body.scopes)) { if (!v) delete next.scopes[uid]; else next.scopes[uid] = { states: (v.states || []).map((x) => txt(x, 60)).filter(Boolean), branches: (v.branches || []).map((x) => txt(x, 60)).filter(Boolean), departments: (v.departments || []).map((x) => txt(x, 80)).filter(Boolean) }; } }
  const lists = ['departments', 'designations', 'employment_types'];
  for (const k of lists) if (body[k] !== undefined) { if (!Array.isArray(body[k])) fail(400, `${k} must be a list`); next[k] = [...new Set(body[k].map((x) => txt(x, 80)).filter(Boolean))].slice(0, 100); }
  if (body.employee_id_prefix !== undefined) { const p = txt(body.employee_id_prefix, 10).toUpperCase(); if (!/^[A-Z0-9\-\/]{1,10}$/.test(p)) fail(400, 'Employee ID prefix: 1 to 10 letters, digits, - or /'); next.employee_id_prefix = p; }
  const ints = { employee_id_digits: [2, 8], early_grace_minutes: [0, 240], half_day_minutes: [60, 720], late_repeat_count: [2, 31], leave_year_start_month: [1, 12], geofence_radius_m: [25, 20000], correction_window_days: [1, 365], gps_max_accuracy_m: [10, 5000], holiday_notice_days: [0, 30], joining_notice_days: [0, 30] };
  for (const [k, [lo, hi]] of Object.entries(ints)) if (body[k] !== undefined) { const v = Number(body[k]); if (!Number.isInteger(v) || v < lo || v > hi) fail(400, `${k.replace(/_/g, ' ')} must be a whole number from ${lo} to ${hi}`); next[k] = v; }
  if (body.attendance_cutoff !== undefined) { if (hhmm(body.attendance_cutoff) == null) fail(400, 'Attendance cut-off must be HH:MM'); next.attendance_cutoff = body.attendance_cutoff; }
  if (body.default_weekly_off !== undefined) next.default_weekly_off = weeklyOff(body.default_weekly_off);
  if (body.default_shift_id !== undefined) { const v = body.default_shift_id ? Number(body.default_shift_id) : null; if (v && !db.prepare("SELECT id FROM hr_shifts WHERE id = ? AND status = 'active'").get(v)) fail(400, 'Shift not found'); next.default_shift_id = v; }
  for (const k of ['leave_manager_step', 'leave_hr_verify_step', 'gps_required', 'deactivation_needs_approval', 'auto_deactivate_after_lwd', 'notify_missing_punch', 'notify_gps_exceptions']) if (body[k] !== undefined) next[k] = !!body[k];
  if (body.absent_marking !== undefined) { if (!['shift_end', 'cutoff'].includes(body.absent_marking)) fail(400, 'Absence marking: shift_end or cutoff'); next.absent_marking = body.absent_marking; }
  if (body.default_attendance_mode !== undefined) { if (!MODES.includes(body.default_attendance_mode)) fail(400, `Attendance mode: ${MODES.join(', ')}`); next.default_attendance_mode = body.default_attendance_mode; }
  for (const k of ['onboarding_documents', 'onboarding_checklist', 'exit_checklist', 'exit_documents']) if (body[k] !== undefined) { if (!Array.isArray(body[k])) fail(400, `${k.replace(/_/g, ' ')} must be a list`); next[k] = [...new Set(body[k].map((x) => txt(x, 120)).filter(Boolean))].slice(0, 40); }
  for (const k of ['onboarding_documents', 'exit_documents']) if (body[k] !== undefined) { const bad = next[k].filter((c) => !DOC_CATS[c]); if (bad.length) fail(400, `Unknown document type: ${bad.join(', ')}`); }
  if (body.leave_types !== undefined) {
    if (!Array.isArray(body.leave_types) || !body.leave_types.length) fail(400, 'Give at least one leave type');
    const seen = new Set();
    next.leave_types = body.leave_types.map((t) => { const code = txt(t.code, 8).toUpperCase(); if (!/^[A-Z0-9]{1,8}$/.test(code) || seen.has(code)) fail(400, `Leave type code "${t.code}" is not valid or repeated`); seen.add(code); const annual = Number(t.annual); if (!(annual >= 0 && annual <= 365) || Math.round(annual * 2) !== annual * 2) fail(400, `${code}: annual allocation 0 to 365 (half days allowed)`); return { code, name: txt(t.name, 60) || code, annual, paid: t.paid !== false, doc_required: !!t.doc_required, active: t.active !== false }; });
  }
  if (body.work_locations !== undefined) {
    if (!Array.isArray(body.work_locations)) fail(400, 'Work locations must be a list');
    next.work_locations = body.work_locations.slice(0, 50).map((w) => { if (w.kind !== undefined && !['office', 'factory'].includes(w.kind)) fail(400, 'Location type: office or factory'); const lat = Number(w.lat); const lng = Number(w.lng); const r = Number(w.radius_m || next.geofence_radius_m); if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) || !txt(w.name)) fail(400, 'Each work location needs a name, latitude and longitude'); return { name: txt(w.name, 80), kind: w.kind || 'office', lat, lng, radius_m: r > 0 ? r : next.geofence_radius_m }; });
  }
  db.transaction(() => {
    db.prepare('INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at').run(KEY, JSON.stringify(next), u.id, Date.now());
    if (body.rights) for (const [uid, value] of Object.entries(body.rights)) {
      const rights = value === null ? null : next.rights[uid] || [];
      syncCentralSensitiveRights(u, uid, rights, txt(body.reason, 500));
    }
  })();
  memoReset();
  const auditedFields = Object.keys(body).filter((k) => !['reason', 'confirmed'].includes(k));
  audit(u, saOnly ? 'hr_permissions_changed' : 'hr_settings_changed', 'app_settings', KEY, { fields: auditedFields, old: Object.fromEntries(auditedFields.map((k) => [k, cur[k]])), new: Object.fromEntries(auditedFields.map((k) => [k, next[k]])), ...(saOnly ? { reason: txt(body.reason, 500), confirmed: true } : {}) });
  return settingsView(u);
}
function weeklyOff(v) { const arr = (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map((x) => String(x).trim()).filter((x) => x !== '').map(Number); if (arr.some((n) => !Number.isInteger(n) || n < 0 || n > 6)) fail(400, 'Weekly off: weekday numbers 0 (Sunday) to 6 (Saturday)'); return [...new Set(arr)]; }
function settingsView(u) {
  ensure(); const s = settings();
  const out = { my_rights: rightsFor(u), my_scope: scopeOf(u), rights_catalogue: RIGHTS, presets: PRESETS, is_super_admin: u.tier === 'super_admin', can_edit: has(u, 'manage_settings'),
    employee_id_prefix: s.employee_id_prefix, employee_id_digits: s.employee_id_digits, departments: s.departments, designations: s.designations, employment_types: s.employment_types,
    default_shift_id: s.default_shift_id, default_weekly_off: s.default_weekly_off, early_grace_minutes: s.early_grace_minutes, half_day_minutes: s.half_day_minutes, attendance_cutoff: s.attendance_cutoff,
    late_repeat_count: s.late_repeat_count, leave_types: s.leave_types, leave_year_start_month: s.leave_year_start_month, leave_manager_step: s.leave_manager_step, leave_hr_verify_step: s.leave_hr_verify_step,
    gps_required: s.gps_required, work_locations: s.work_locations, geofence_radius_m: s.geofence_radius_m, correction_window_days: s.correction_window_days,
    absent_marking: s.absent_marking, gps_max_accuracy_m: s.gps_max_accuracy_m, default_attendance_mode: s.default_attendance_mode, attendance_modes: MODES, onboarding_documents: s.onboarding_documents, onboarding_checklist: s.onboarding_checklist,
    exit_checklist: s.exit_checklist, exit_documents: s.exit_documents, deactivation_needs_approval: s.deactivation_needs_approval, auto_deactivate_after_lwd: s.auto_deactivate_after_lwd, notify_missing_punch: s.notify_missing_punch,
    notify_gps_exceptions: s.notify_gps_exceptions, holiday_notice_days: s.holiday_notice_days, joining_notice_days: s.joining_notice_days, document_categories: DOC_CATS,
    shifts: db.prepare("SELECT * FROM hr_shifts WHERE status = 'active' ORDER BY name").all().map(shiftOut) };
  if (u.tier === 'super_admin') out.people = db.prepare(`SELECT id, name, tier, state, branch FROM users WHERE is_active = 1 AND (
      tier IN ('hr_admin','super_admin') OR CAST(id AS TEXT) IN (SELECT value FROM json_each(?)) OR
      id IN (SELECT CAST(target_id AS INTEGER) FROM rbac_feature_permissions WHERE target_type = 'employee' AND panel_id = '2-15')
    ) ORDER BY name`).all(JSON.stringify(Object.keys(s.rights)))
    .map((x) => ({ ...x, rights: rightsFor(x), custom: Array.isArray(s.rights[String(x.id)]), scope: scopeOf(x) }));
  return out;
}

/* ------------------------------------------------------------------ shifts and holidays */
const shiftOut = (s) => (s ? { ...s, start: fmtM(s.start_min), end: fmtM(s.end_min), weekly_off: (() => { try { return JSON.parse(s.weekly_off || 'null'); } catch (_) { return null; } })() } : null);
function shiftFor(userId, date) {
  // Cached per request (see memoGet): one read of all assignments and shifts instead of two queries per employee-day.
  const asg = memoGet('shift_asg', () => { const m = new Map(); for (const r of db.prepare('SELECT user_id, shift_id, effective_from FROM hr_shift_assignments ORDER BY effective_from DESC, id DESC').all()) { const k = Number(r.user_id); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; });
  const a = (asg.get(Number(userId)) || []).find((r) => r.effective_from <= date);
  const id = a ? a.shift_id : settings().default_shift_id; if (!id) return null;
  const byId = memoGet('shifts_by_id', () => new Map(db.prepare('SELECT * FROM hr_shifts').all().map((r) => [Number(r.id), r])));
  return shiftOut(byId.get(Number(id)) || null);
}
function saveShift(u, id, body = {}) {
  need(u, 'manage_shifts');
  const cur = id ? db.prepare('SELECT * FROM hr_shifts WHERE id = ?').get(Number(id)) : null; if (id && !cur) fail(404, 'Shift not found');
  const name = txt(body.name !== undefined ? body.name : cur && cur.name, 60); if (name.length < 2) fail(400, 'Enter the shift name');
  const st = body.start !== undefined ? hhmm(body.start) : cur && cur.start_min; const en = body.end !== undefined ? hhmm(body.end) : cur && cur.end_min;
  if (st == null || en == null) fail(400, 'Start and end must be HH:MM'); if (st === en) fail(400, 'Start and end cannot be the same');
  const brk = body.break_minutes !== undefined ? Number(body.break_minutes) : (cur ? cur.break_minutes : 0); const grace = body.grace_minutes !== undefined ? Number(body.grace_minutes) : (cur ? cur.grace_minutes : 0);
  if (!Number.isInteger(brk) || brk < 0 || brk > 240 || !Number.isInteger(grace) || grace < 0 || grace > 240) fail(400, 'Break and grace minutes: whole numbers 0 to 240');
  const kind = ['general', 'morning', 'evening', 'night', 'custom'].includes(body.kind) ? body.kind : (cur ? cur.kind : 'general');
  const wo = body.weekly_off !== undefined ? JSON.stringify(weeklyOff(body.weekly_off)) : (cur ? cur.weekly_off : null);
  const eff = body.effective_from !== undefined ? txt(body.effective_from, 10) || null : (cur ? cur.effective_from : null); if (eff && !isoOk(eff)) fail(400, 'Effective date is not valid');
  const status = body.status === 'inactive' ? 'inactive' : (body.status === 'active' || !cur ? 'active' : cur.status);
  const row = [name, kind, st, en, brk, grace, wo, txt(body.department !== undefined ? body.department : cur && cur.department, 80) || null, txt(body.branch !== undefined ? body.branch : cur && cur.branch, 80) || null, eff, status];
  let sid = cur && cur.id;
  if (cur) db.prepare('UPDATE hr_shifts SET name=?, kind=?, start_min=?, end_min=?, break_minutes=?, grace_minutes=?, weekly_off=?, department=?, branch=?, effective_from=?, status=?, updated_at=? WHERE id=?').run(...row, Date.now(), cur.id);
  else sid = db.prepare('INSERT INTO hr_shifts (name, kind, start_min, end_min, break_minutes, grace_minutes, weekly_off, department, branch, effective_from, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...row, u.id, Date.now()).lastInsertRowid;
  memoReset();
  audit(u, cur ? 'hr_shift_changed' : 'hr_shift_created', 'hr_shift', sid, { old: cur ? shiftOut(cur) : null, new: shiftOut(db.prepare('SELECT * FROM hr_shifts WHERE id = ?').get(sid)) });
  return shifts(u);
}
function shifts(u) {
  ensure(); if (!(has(u, 'manage_shifts') || has(u, 'view_attendance'))) need(u, 'manage_shifts');
  const nm = names();
  const counts = new Map(); const users = db.prepare('SELECT id, state, branch FROM users WHERE is_active = 1').all();
  for (const x of users) { if (!inScope(u, x)) continue; const s = shiftFor(x.id, istDay()); const k = s ? s.id : 0; counts.set(k, (counts.get(k) || 0) + 1); }
  return { shifts: db.prepare('SELECT * FROM hr_shifts ORDER BY status, name').all().map((s) => ({ ...shiftOut(s), employees: counts.get(s.id) || 0 })), unassigned: counts.get(0) || 0, default_shift_id: settings().default_shift_id,
    history: db.prepare('SELECT * FROM hr_shift_assignments ORDER BY changed_at DESC LIMIT 200').all().filter((h) => { const e = empRow(h.user_id); return e && inScope(u, e); }).map((h) => ({ ...h, employee: nm.get(h.user_id), changed_by_name: nm.get(h.changed_by), shift: (db.prepare('SELECT name FROM hr_shifts WHERE id = ?').get(h.shift_id) || {}).name, previous: h.previous_shift_id ? (db.prepare('SELECT name FROM hr_shifts WHERE id = ?').get(h.previous_shift_id) || {}).name : null })),
    can_manage: has(u, 'manage_shifts') };
}
function assignShift(u, body = {}) {
  need(u, 'manage_shifts');
  const sh = db.prepare("SELECT * FROM hr_shifts WHERE id = ? AND status = 'active'").get(Number(body.shift_id)); if (!sh) fail(400, 'Choose an active shift');
  const eff = txt(body.effective_from, 10) || istDay(); if (!isoOk(eff)) fail(400, 'Effective date is not valid');
  const reason = txt(body.reason, 300); if (reason.length < 3) fail(400, 'Give the reason for the shift change');
  let ids = Array.isArray(body.user_ids) ? body.user_ids.map(Number).filter(Boolean) : [];
  if (!ids.length && (body.department || body.branch)) ids = db.prepare('SELECT id FROM users WHERE is_active = 1').all().map((r) => r.id).filter((id) => { const e = empRow(id); return (!body.department || low(e.department) === low(body.department)) && (!body.branch || low(e.branch) === low(body.branch)); });
  if (!ids.length) fail(400, 'Choose the employees, a department or a branch');
  const done = [];
  for (const id of ids) {
    const e = empRow(id); if (!e || !inScope(u, e)) fail(404, `Employee ${id} not found`);
    const prev = shiftFor(id, eff);
    if (prev && prev.id === sh.id) continue;
    db.prepare('INSERT INTO hr_shift_assignments (user_id, shift_id, previous_shift_id, effective_from, reason, changed_by, changed_at) VALUES (?,?,?,?,?,?,?)').run(id, sh.id, prev ? prev.id : null, eff, reason, u.id, Date.now());
    memoReset();
    audit(u, 'hr_shift_assigned', 'user', id, { old: prev ? prev.name : null, new: sh.name, effective_from: eff, reason });
    ring([id], `shift:${id}:${sh.id}:${eff}`, 'Your shift has changed', `${sh.name} (${fmtM(sh.start_min)}–${fmtM(sh.end_min)}) from ${eff}. ${reason}`);
    done.push(id);
  }
  return { assigned: done.length, ...shifts(u) };
}
function holidayApplies(h, emp) {
  if (h.status !== 'active') return false;
  if (h.state && low(h.state) !== low(emp.state)) return false;
  if (h.branch && low(h.branch) !== low(emp.branch)) return false;
  if (h.user_ids) { let ids = []; try { ids = JSON.parse(h.user_ids); } catch (_) { ids = []; } if (ids.length && !ids.map(Number).includes(Number(emp.id))) return false; }
  return true;
}
function holidays(u, q = {}) {
  ensure();
  const year = /^\d{4}$/.test(String(q.year || '')) ? q.year : istDay().slice(0, 4); const nm = names();
  let rows = db.prepare("SELECT * FROM hr_holidays WHERE holiday_date LIKE ? ORDER BY holiday_date").all(`${year}-%`);
  if (!isHr(u)) { const me = empRow(u.id); rows = rows.filter((h) => holidayApplies(h, me)); }
  return { year, holidays: rows.map((h) => ({ ...h, created_by_name: nm.get(h.created_by), user_ids: (() => { try { return JSON.parse(h.user_ids || '[]'); } catch (_) { return []; } })() })), can_manage: has(u, 'manage_holidays') };
}
function saveHoliday(u, id, body = {}) {
  need(u, 'manage_holidays');
  const cur = id ? db.prepare('SELECT * FROM hr_holidays WHERE id = ?').get(Number(id)) : null; if (id && !cur) fail(404, 'Holiday not found');
  const v = { ...(cur || {}), ...body };
  const name = txt(v.name, 80); if (name.length < 2) fail(400, 'Enter the holiday name');
  const date = txt(v.holiday_date, 10); if (!isoOk(date)) fail(400, 'Enter the holiday date');
  const kind = ['public', 'state', 'branch', 'optional', 'company'].includes(v.kind) ? v.kind : 'public';
  const ids = Array.isArray(body.user_ids) ? body.user_ids.map(Number).filter(Boolean) : (cur ? JSON.parse(cur.user_ids || '[]') : []);
  const status = v.status === 'cancelled' ? 'cancelled' : 'active';
  const dup = db.prepare("SELECT id FROM hr_holidays WHERE holiday_date = ? AND status = 'active' AND COALESCE(state,'') = ? AND COALESCE(branch,'') = ? AND id != ?").get(date, txt(v.state, 60), txt(v.branch, 60), cur ? cur.id : 0);
  if (dup && status === 'active') fail(409, 'A holiday for the same date and place already exists', 'HOLIDAY_EXISTS');
  const row = [name, date, kind, txt(v.state, 60) || null, txt(v.branch, 60) || null, ids.length ? JSON.stringify(ids) : null, txt(v.description, 300) || null, status];
  let hid = cur && cur.id;
  if (cur) db.prepare('UPDATE hr_holidays SET name=?, holiday_date=?, kind=?, state=?, branch=?, user_ids=?, description=?, status=?, updated_at=? WHERE id=?').run(...row, Date.now(), cur.id);
  else hid = db.prepare('INSERT INTO hr_holidays (name, holiday_date, kind, state, branch, user_ids, description, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...row, u.id, Date.now()).lastInsertRowid;
  const h = db.prepare('SELECT * FROM hr_holidays WHERE id = ?').get(hid);
  audit(u, cur ? 'hr_holiday_changed' : 'hr_holiday_created', 'hr_holiday', hid, { old: cur || null, new: h });
  if (status === 'active' && (!cur || cur.holiday_date !== date)) {
    const affected = db.prepare("SELECT id FROM users WHERE is_active = 1 AND COALESCE(account_status,'active') = 'active'").all().map((r) => r.id).filter((x) => holidayApplies(h, empRow(x)));
    ring(affected, `hol:${hid}:${date}`, `Holiday: ${name}`, `${date}${h.state ? ` · ${h.state}` : ''}${h.branch ? ` · ${h.branch}` : ''}${h.description ? `. ${h.description}` : ''}`);
  }
  return holidays(u, { year: date.slice(0, 4) });
}

/* ------------------------------------------------------------------ attendance computation */
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x.name]));
function distanceM(a, b, c, d) { const R = 6371000; const dl = (c - a) * Math.PI / 180; const dn = (d - b) * Math.PI / 180; const x = Math.sin(dl / 2) ** 2 + Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(dn / 2) ** 2; return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); }
function locations(emp, s) {
  const out = s.work_locations.map((w) => ({ ...w, kind: w.kind || 'office' }));
  try { const gfs = db.prepare('SELECT g.* FROM geofences g LEFT JOIN branches b ON b.id = g.branch_id WHERE LOWER(COALESCE(g.branch_name, b.branch_name, \'\')) = ? OR LOWER(COALESCE(b.state, \'\')) = ?').all(low(emp.branch), low(emp.state)); for (const g of gfs) if (g.lat != null && g.lng != null) out.push({ name: g.branch_name || 'Branch', lat: g.lat, lng: g.lng, radius_m: g.radius_m || s.geofence_radius_m }); } catch (_) { /* no geofences table */ }
  return out;
}
const GEO_ERRORS = { permission_denied: ['permission_denied', 'Location permission was denied in the browser'], unavailable: ['location_unavailable', 'The device could not find a location'], timeout: ['location_unavailable', 'Location timed out'], unsupported: ['location_unavailable', 'This browser has no location service'] };
const MODES = ['office', 'factory', 'field', 'remote', 'flexible'];
function locationCheck(row, emp, s) {
  const need = emp.gps_required != null ? !!emp.gps_required : s.gps_required;
  const mode = MODES.includes(emp.attendance_mode) ? emp.attendance_mode : (MODES.includes(s.default_attendance_mode) ? s.default_attendance_mode : 'office');
  if (row.check_in_lat == null || row.check_in_lng == null) {
    const ge = GEO_ERRORS[row.geo_error];
    if (ge) return { status: ge[0], note: `${ge[1]}; for HR review (not counted as absence)`, mode };
    return need ? { status: 'unverified', note: 'No GPS on the check-in', mode } : { status: 'not_required', note: null, mode };
  }
  const acc = row.check_in_accuracy_m != null ? Number(row.check_in_accuracy_m) : null;
  if (acc != null && acc > Number(s.gps_max_accuracy_m || 100)) return { status: 'low_accuracy', note: `Location accuracy ${Math.round(acc)} m is worse than the ${s.gps_max_accuracy_m} m rule`, mode, accuracy_m: acc };
  if (mode === 'field') return { status: 'field', note: `Field attendance: location recorded${acc != null ? ` (±${Math.round(acc)} m)` : ''}`, mode, accuracy_m: acc };
  if (mode === 'remote' || mode === 'flexible') { if (Number(emp.allowed_outside) === 1) return { status: 'outside_allowed', note: `${mode === 'remote' ? 'Authorised remote' : 'Flexible'} attendance: location recorded`, mode, accuracy_m: acc }; }
  const all = locations(emp, s); const locs = mode === 'factory' && all.some((l) => l.kind === 'factory') ? all.filter((l) => l.kind === 'factory') : (mode === 'office' && all.some((l) => l.kind === 'office') ? all.filter((l) => l.kind !== 'factory') : all);
  if (!locs.length) return { status: 'no_location_set', note: 'No approved work location configured', mode };
  let best = null; for (const l of locs) { const d = distanceM(row.check_in_lat, row.check_in_lng, l.lat, l.lng); if (!best || d - l.radius_m < best.d - best.r) best = { d, r: l.radius_m, name: l.name }; }
  if (best.d <= best.r) return { status: 'verified', note: `Within ${best.name}`, mode, distance_m: Math.round(best.d), accuracy_m: acc };
  if (Number(emp.allowed_outside) === 1) return { status: 'outside_allowed', note: `${Math.round(best.d)} m from ${best.name} (allowed to work outside)`, mode, distance_m: Math.round(best.d), accuracy_m: acc };
  return { status: 'failed', note: `${Math.round(best.d)} m from ${best.name}, outside the ${best.r} m boundary; flagged for review`, mode, distance_m: Math.round(best.d), accuracy_m: acc };
}
/** Status of one person on one day. ctx caches lookups for a list. */
function dayRecord(emp, date, ctx = {}) {
  const s = ctx.s || settings(); const now = ctx.now || Date.now(); const today = istDay(now);
  const shift = shiftFor(emp.id, date);
  const wo = (shift && shift.weekly_off) || (emp.weekly_off ? weeklyOff(emp.weekly_off) : null) || s.default_weekly_off;
  const row = ctx.rows ? ctx.rows.get(`${emp.id}|${date}`) : db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(emp.id, date);
  const hol = (ctx.hols || db.prepare("SELECT * FROM hr_holidays WHERE holiday_date = ? AND status = 'active'").all(date)).filter((h) => h.holiday_date === date && holidayApplies(h, emp))[0] || null;
  const leave = (ctx.leaves || db.prepare("SELECT * FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?").all(emp.id, date, date)).find((l) => Number(l.user_id) === Number(emp.id) && l.start_date <= date && l.end_date >= date) || null;
  const out = { date, user_id: emp.id, employee: emp.name, employee_code: emp.employee_code, department: emp.department, branch: emp.branch, state: emp.state, shift: shift ? shift.name : null,
    check_in: null, check_out: null, original_check_in: null, original_check_out: null, worked_minutes: 0, break_minutes: 0, status: null, late: false, late_minutes: 0, early: false, early_minutes: 0,
    location: null, corrected: false, attendance_id: null, review_status: null, working: false, mode: emp.attendance_mode || null };
  if (row) {
    const wt = require('./attendance-day').workedTime(row, now);
    Object.assign(out, { attendance_id: row.id, check_in: row.check_in_at, check_out: row.check_out_at, original_check_in: row.original_check_in_at || null, original_check_out: row.original_check_out_at || null,
      worked_minutes: wt.minutes, break_minutes: wt.break_minutes, corrected: !!row.corrected_by_request, review_status: row.review_status || null, review_notes: row.review_notes || null, location: locationCheck(row, emp, s) });
    const autoClosed = row.checkout_method === 'auto_last_activity';
    if (shift) {
      const inMin = istMin(row.check_in_at); const lateBy = inMin - (shift.start_min + shift.grace_minutes);
      if (lateBy > 0) { out.late = true; out.late_minutes = inMin - shift.start_min; }
      if (row.check_out_at && !autoClosed) {
        let end = shift.end_min; let outMin = istMin(row.check_out_at); if (end < shift.start_min) { end += 1440; if (outMin < shift.start_min) outMin += 1440; }
        const earlyBy = end - s.early_grace_minutes - outMin; if (earlyBy > 0) { out.early = true; out.early_minutes = end - outMin; }
      }
    }
    const nightOpen = !row.check_out_at && date < today && (require('./attendance-day').overnightOpenRow(emp.id, now) || {}).id === row.id;
    if (nightOpen) { out.status = 'present'; out.working = true; } // overnight shift still running (12 Dec 2026)
    else if (!row.check_out_at && date < today) out.status = 'missing_punch';
    else if (autoClosed) out.status = 'missing_punch';
    else if (!row.check_out_at) { out.status = 'present'; out.working = true; } // still at work today
    else if (out.worked_minutes < (shift ? Math.min(s.half_day_minutes, Math.round(((shift.end_min - shift.start_min + 1440) % 1440 - shift.break_minutes) / 2)) : s.half_day_minutes)) out.status = 'half_day';
    else out.status = 'present';
    if (hol && out.status === 'present') out.note = `Worked on ${hol.name}`;
  } else if (hol) out.status = 'holiday';
  else if (leave) out.status = Number(leave.half_day) ? 'half_day_leave' : 'on_leave';
  else if (wo.includes(weekday(date))) out.status = 'weekly_off';
  else if (date > today) out.status = 'upcoming';
  else if (date === today && (() => {
    if (shift && s.absent_marking !== 'cutoff') { const endM = shift.end_min <= shift.start_min ? 1440 : shift.end_min; return istMin(now) < endM; }
    return istMin(now) < hhmm(s.attendance_cutoff);
  })()) out.status = 'not_yet';
  else if (emp.joining_date && date < String(emp.joining_date).slice(0, 10)) out.status = 'not_joined';
  else out.status = 'absent';
  if (leave && row) out.note = `${out.note ? `${out.note}; ` : ''}on approved leave`;
  return out;
}
const GEO_EXCEPTION = ['failed', 'unverified', 'low_accuracy', 'permission_denied', 'location_unavailable'];
function employeesIn(u, q = {}, purpose = 'hr') {
  ensure();
  let rows = db.prepare(`SELECT ${EMP_COLS}, p.employment_status, p.gps_required, p.allowed_outside, p.weekly_off, p.employment_type, p.work_location, p.last_working_day, p.attendance_mode FROM users u LEFT JOIN hr_profiles p ON p.user_id = u.id WHERE COALESCE(u.tier,'') NOT IN ('dealer','dealer_partner')`).all();
  rows = rows.filter((e) => visible(u, e, purpose));
  return rows.filter((e) => empMatches(e, q));
}
/** The employee filters every HR list shares (department, branch, state, employment status, one employee, search). */
function empMatches(e, q = {}) {
  const search = low(q.search);
  return (!q.department || low(e.department) === low(q.department)) && (!q.branch || low(e.branch) === low(q.branch)) && (!q.state || low(e.state) === low(q.state))
    && (!q.employee_status || (e.employment_status || (Number(e.is_active) ? 'active' : 'inactive')) === q.employee_status) && (!q.user_id || Number(q.user_id) === Number(e.id))
    && (!search || [e.name, e.employee_code, e.email, e.designation].some((x) => low(x).includes(search)));
}
function attendanceRows(u, q = {}, purpose = 'hr') {
  const from = isoOk(q.from) ? q.from : isoOk(q.date) ? q.date : istDay(); const to = isoOk(q.to) ? q.to : from;
  if (to < from) fail(400, 'The end date is before the start date'); if ((Date.parse(to) - Date.parse(from)) / DAY > 92) fail(400, 'Choose at most 93 days');
  const emps = employeesIn(u, q, purpose).filter((e) => Number(e.is_active) === 1 || (e.last_working_day && e.last_working_day >= from));
  const ids = emps.map((e) => e.id);
  const ctx = { s: settings(), now: Date.now(), rows: new Map(), hols: db.prepare("SELECT * FROM hr_holidays WHERE status = 'active' AND holiday_date BETWEEN ? AND ?").all(from, to), leaves: db.prepare("SELECT * FROM employee_leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ?").all(to, from) };
  if (ids.length) for (const r of db.prepare(`SELECT * FROM attendance WHERE work_date BETWEEN ? AND ? AND user_id IN (${ids.map(() => '?').join(',')})`).all(from, to, ...ids)) ctx.rows.set(`${r.user_id}|${r.work_date}`, r);
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) for (const e of emps) out.push(dayRecord(e, d, ctx));
  return out.filter((r) => !q.status || r.status === q.status || (q.status === 'late' && r.late) || (q.status === 'early' && r.early) || (q.status === 'location_failed' && r.location && GEO_EXCEPTION.includes(r.location.status)) || (q.status === 'working' && r.working) || (q.status === 'not_yet' && r.status === 'not_yet'));
}
function attendance(u, q = {}) {
  need(u, 'view_attendance'); const rows = attendanceRows(u, q);
  // 12 Dec 2026: server-side pages when the screen asks for one (100 rows by default, at most 500); without a page the
  // old response (first 3,000 rows) is kept for existing callers.
  if (q.page === undefined && q.size === undefined) return { rows: rows.slice(0, 3000), total: rows.length, truncated: rows.length > 3000 };
  const size = Math.min(Math.max(parseInt(q.size, 10) || 100, 10), 500); const page = Math.max(parseInt(q.page, 10) || 1, 1);
  return { rows: rows.slice((page - 1) * size, page * size), total: rows.length, page, size, truncated: false };
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(u, q = {}) {
  ensure(); if (!isHr(u)) fail(403, 'The HR panel is for HR users and people the Super Admin has given HR rights', 'HR_NO_ACCESS');
  const today = istDay(); const emps = employeesIn(u, q);
  const active = emps.filter((e) => Number(e.is_active) === 1 && !['invited', 'deactivated', 'suspended'].includes(e.account_status));
  const t = has(u, 'view_attendance') ? attendanceRows(u, { ...q, from: today, to: today }) : [];
  const range = (() => { const p = q.period || 'today'; if (p === 'week') { const d = weekday(today); return [addDays(today, -((d + 6) % 7)), today]; } if (p === 'month') return [`${today.slice(0, 7)}-01`, today]; if (p === 'custom' && isoOk(q.from) && isoOk(q.to)) return [q.from, q.to]; return [today, today]; })();
  const pr = has(u, 'view_attendance') && range[0] !== range[1] ? attendanceRows(u, { ...q, from: range[0], to: range[1] }) : t;
  // 12 Dec 2026: pending counts follow the dashboard filters (same employees as every other card) and leave out the HR
  // person's own requests, which they cannot decide - so each count equals the list its card opens.
  const inView = new Set(emps.map((e) => Number(e.id)));
  const leavesPending = leaveRows(u, { status: 'pending' }).filter((l) => !l.own && inView.has(Number(l.user_id))).length;
  const corrPending = correctionRows(u, { status: 'pending' }).filter((c) => !c.own && inView.has(Number(c.user_id))).length;
  const count = (f) => pr.filter(f).length;
  const card = (key, label, value, tab, filter, hint) => ({ key, label, value, tab, filter: filter || {}, hint });
  const cards = [
    card('total', 'Total employees', emps.length, 'employees', {}, 'All records in your scope'),
    card('active', 'Active employees', active.length, 'employees', { employee_status: 'active' }, 'Active login and employment'),
    card('present', 'Present today', t.filter((r) => ['present', 'half_day', 'missing_punch'].includes(r.status)).length, 'attendance', { status: 'present', from: today, to: today }, 'Checked in today'),
    card('absent', 'Absent today', t.filter((r) => r.status === 'absent').length, 'attendance', { status: 'absent', from: today, to: today }, settings().absent_marking === 'cutoff' ? `After the ${settings().attendance_cutoff} cut-off` : 'Shift over with no check-in'),
    card('leave', 'On leave', t.filter((r) => ['on_leave', 'half_day_leave'].includes(r.status)).length, 'attendance', { status: 'on_leave', from: today, to: today }, 'Approved leave today'),
    card('late', 'Late arrivals', count((r) => r.late), 'attendance', { status: 'late', from: range[0], to: range[1] }, 'After shift start + grace'),
    card('early', 'Early departures', count((r) => r.early), 'attendance', { status: 'early', from: range[0], to: range[1] }, 'Before shift end'),
    card('leave_pending', 'Pending leave requests', leavesPending, 'leave', { status: 'pending' }, 'Waiting for a decision'),
    card('corr_pending', 'Pending attendance corrections', corrPending, 'exceptions', { type: 'correction_request', stage: 'open' }, 'Waiting for HR'),
    card('missing', 'Missing punches', count((r) => r.status === 'missing_punch'), 'attendance', { status: 'missing_punch', from: range[0], to: range[1] }, 'No check-out recorded'),
    // 12 Dec 2026 (HR panel completion)
    card('not_yet', 'Not yet checked in', t.filter((r) => r.status === 'not_yet').length, 'attendance', { status: 'not_yet', from: today, to: today }, 'Shift not over yet; not counted absent'),
    card('gps', 'GPS verification exceptions', count((r) => r.location && GEO_EXCEPTION.includes(r.location.status) && !['reviewed_ok', 'reviewed_rejected'].includes(r.review_status)), 'exceptions', { type: 'gps', from: range[0], to: range[1] }, 'Location not verified; for review'),
  ];
  // Summary cards first, then the action-required group (the UI draws them separately).
  const ACTION = ['late', 'early', 'leave_pending', 'corr_pending', 'missing', 'gps'];
  cards.forEach((c) => { c.group = ACTION.includes(c.key) ? 'action' : 'summary'; });
  // Present today counts everyone who checked in; 'working' is the part still at work.
  const working = t.filter((r) => r.working).length;
  const in30 = addDays(today, 30);
  const upcomingHolidays = has(u, 'view_attendance') || has(u, 'manage_holidays') ? db.prepare("SELECT id, name, holiday_date, kind, state, branch FROM hr_holidays WHERE status = 'active' AND holiday_date BETWEEN ? AND ? ORDER BY holiday_date LIMIT 8").all(today, in30) : [];
  const joinings = emps.filter((e) => e.joining_date && String(e.joining_date).slice(0, 10) >= today && String(e.joining_date).slice(0, 10) <= in30).map((e) => ({ id: e.id, name: e.name, department: e.department, date: String(e.joining_date).slice(0, 10) })).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const exitsSoon = emps.filter((e) => e.last_working_day && e.last_working_day >= today && e.last_working_day <= in30 && e.employment_status && e.employment_status !== 'active').map((e) => ({ id: e.id, name: e.name, department: e.department, date: e.last_working_day })).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const monthFrom = `${today.slice(0, 7)}-01`;
  const ml = new Map(); for (const l of leaveRows(u, {}).filter((x) => !x.own && inView.has(Number(x.user_id)) && x.start_date <= addDays(`${today.slice(0, 7)}-28`, 4) && x.end_date >= monthFrom)) { const a = ml.get(l.leave_name) || { type: l.leave_name, approved: 0, pending: 0, rejected: 0 }; if (a[l.status] !== undefined) a[l.status] += Number(l.days_count) || 0; ml.set(l.leave_name, a); }
  const recentAtt = t.filter((r) => r.check_in).sort((a, b) => Number(b.check_in) - Number(a.check_in)).slice(0, 8).map((r) => ({ user_id: r.user_id, employee: r.employee, department: r.department, check_in: r.check_in, check_out: r.check_out, status: r.status, working: r.working, late: r.late, location: r.location ? r.location.status : null }));
  let pendingRequests = 0; try { pendingRequests = db.prepare("SELECT user_id FROM hr_account_requests WHERE status = 'pending'").all().filter((r) => inView.has(Number(r.user_id))).length; } catch (_) { pendingRequests = 0; }
  const by = (key, list) => { const m = new Map(); for (const e of list) { const k = e[key] || '(not set)'; m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n); };
  const branchAtt = (() => { const m = new Map(); for (const r of t) { const k = r.branch || '(not set)'; const a = m.get(k) || { name: k, present: 0, absent: 0, leave: 0, late: 0 }; if (['present', 'half_day', 'missing_punch'].includes(r.status)) a.present++; if (r.status === 'absent') a.absent++; if (['on_leave', 'half_day_leave'].includes(r.status)) a.leave++; if (r.late) a.late++; m.set(k, a); } return [...m.values()]; })();
  const opts = { departments: [...new Set([...settings().departments, ...emps.map((e) => e.department).filter(Boolean)])].sort(), branches: [...new Set(emps.map((e) => e.branch).filter(Boolean))].sort(), states: [...new Set(emps.map((e) => e.state).filter(Boolean))].sort() };
  let notices = []; try { notices = db.prepare("SELECT title, message, sent_at FROM notifications WHERE user_id = ? AND entity_id LIKE 'hr:%' ORDER BY id DESC LIMIT 8").all(u.id); } catch (_) { notices = []; }
  return { who: { id: u.id, name: u.name, tier: u.tier }, rights: rightsFor(u), scope: scopeOf(u), today, cards, summary: Object.entries(t.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {})).map(([k, n]) => ({ status: k, n })),
    by_department: by('department', active), branch_attendance: branchAtt, recent_leave: leaveRows(u, {}).slice(0, 6), recent_corrections: correctionRows(u, {}).slice(0, 6), notices, options: opts,
    working, department_attendance: (() => { const m = new Map(); for (const r of t) { const k = r.department || '(not set)'; const a = m.get(k) || { name: k, present: 0, absent: 0, leave: 0, not_yet: 0, total: 0 }; a.total++; if (['present', 'half_day', 'missing_punch'].includes(r.status)) a.present++; if (r.status === 'absent') a.absent++; if (['on_leave', 'half_day_leave'].includes(r.status)) a.leave++; if (r.status === 'not_yet') a.not_yet++; m.set(k, a); } return [...m.values()].sort((a, b) => b.total - a.total); })(),
    upcoming_holidays: upcomingHolidays, upcoming_joinings: joinings, upcoming_exits: exitsSoon, monthly_leave: [...ml.values()], recent_attendance: recentAtt, pending_account_requests: pendingRequests,
    period: { from: range[0], to: range[1] } };
}

/* ------------------------------------------------------------------ employees */
function nextEmployeeCode() {
  const s = settings(); const pre = s.employee_id_prefix;
  const rows = db.prepare('SELECT employee_code FROM users WHERE employee_code LIKE ?').all(`${pre}%`);
  const max = rows.reduce((m, r) => Math.max(m, parseInt(String(r.employee_code).slice(pre.length), 10) || 0), 0);
  return `${pre}${String(max + 1).padStart(s.employee_id_digits, '0')}`;
}
function employeeOut(u, e, full) {
  const nm = names(); const status = e.employment_status || (Number(e.is_active) ? 'active' : 'inactive');
  const sensitive = Number(e.id) === Number(u.id) || has(u, 'view_sensitive_fields');
  const mask = (v) => { const x = String(v || ''); if (!x) return v; if (x.includes('@')) { const [a, b] = x.split('@'); return `${a.slice(0, 1)}•••@${b}`; } return x.length <= 4 ? '••••' : `${'•'.repeat(Math.min(8, x.length - 3))}${x.slice(-3)}`; };
  const base = { id: e.id, employee_code: e.employee_code, name: e.name, avatar_url: e.avatar_url, department: e.department, designation: e.designation, branch: e.branch, state: e.state,
    manager_id: e.manager_id, manager: nm.get(e.manager_id) || null, joining_date: e.joining_date, phone: sensitive ? e.business_mobile_number : mask(e.business_mobile_number), employment_status: status, login: e.account_status || (Number(e.is_active) ? 'active' : 'deactivated'), tier: e.tier };
  if (!full) return base;
  const shift = shiftFor(e.id, istDay());
  return { ...base, email: sensitive ? e.email : mask(e.email), dob: sensitive ? e.dob : (e.dob ? 'Restricted' : null), gender: sensitive ? e.gender : (e.gender ? 'Restricted' : null), personal_phone: sensitive ? e.personal_phone : mask(e.personal_phone), current_address: sensitive ? e.current_address : (e.current_address ? 'Restricted' : null), city: sensitive ? e.city : (e.city ? 'Restricted' : null), pin_code: sensitive ? e.pin_code : mask(e.pin_code), alternate_email: sensitive ? e.alternate_email : mask(e.alternate_email),
    emergency: sensitive ? { name: e.emergency_contact_name, relation: e.emergency_contact_relation, phone: e.emergency_contact_phone, address: e.emergency_contact_address } : { name: e.emergency_contact_name ? 'Restricted' : null, relation: e.emergency_contact_relation ? 'Restricted' : null, phone: mask(e.emergency_contact_phone), address: e.emergency_contact_address ? 'Restricted' : null },
    employment_type: e.employment_type, work_location: e.work_location, work: { shift: shift ? shift.name : null, shift_id: shift ? shift.id : null, weekly_off: (shift && shift.weekly_off) || (e.weekly_off ? weeklyOff(e.weekly_off) : settings().default_weekly_off), attendance_policy: e.attendance_policy, leave_policy: e.leave_policy,
      gps_required: e.gps_required != null ? !!e.gps_required : settings().gps_required, allowed_outside: !!Number(e.allowed_outside), attendance_mode: e.attendance_mode || settings().default_attendance_mode, mobile_attendance: e.mobile_access == null ? true : !!Number(e.mobile_access) },
    exit: { resignation_date: e.resignation_date, last_working_day: e.last_working_day, exit_reason: e.exit_reason, exit_remarks: e.exit_remarks, clearance_status: e.clearance_status, assets_returned: !!Number(e.assets_returned), deactivation_status: e.deactivation_status, deactivated_at: e.deactivated_at } };
}
function employees(u, q = {}) {
  need(u, 'view_employees');
  const rows = employeesIn(u, q).map((e) => employeeOut(u, e, false)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const size = Math.min(Math.max(parseInt(q.size, 10) || 50, 10), 500); const page = Math.max(parseInt(q.page, 10) || 1, 1);
  return { total: rows.length, page, size, rows: rows.slice((page - 1) * size, page * size), can_edit: has(u, 'edit_employees'), can_status: has(u, 'manage_status') };
}
function employee(u, id) {
  ensure(); const e = empRow(id);
  if (!e || !(visible(u, e, 'team') || Number(e.id) === Number(u.id))) fail(404, 'Employee not found');
  const hr = isHr(u) && inScope(u, e) && has(u, 'view_employees');
  const self = Number(e.id) === Number(u.id);
  const out = employeeOut(u, e, hr || self);
  out.leave = balances(e.id);
  out.documents = (hr && has(u, 'view_documents')) || self ? documentsFor(u, e.id) : [];
  out.can = { edit: hr && has(u, 'edit_employees'), status: hr && has(u, 'manage_status'), documents: hr && has(u, 'view_documents'), upload_documents: hr && has(u, 'manage_documents') };
  return out;
}
const PROFILE_FIELDS = ['gender', 'personal_phone', 'employment_type', 'work_location', 'weekly_off', 'attendance_policy', 'leave_policy', 'gps_required', 'allowed_outside', 'attendance_mode'];
const USER_FIELDS = { name: 100, department: 80, designation: 80, branch: 80, state: 60, joining_date: 10, dob: 10, current_address: 300, city: 60, pin_code: 10, alternate_email: 120, business_mobile_number: 20, emergency_contact_name: 100, emergency_contact_relation: 40, emergency_contact_phone: 20, emergency_contact_address: 300 };
const SENSITIVE_PROFILE_FIELDS = new Set(['gender', 'personal_phone', 'dob', 'current_address', 'city', 'pin_code', 'alternate_email', 'emergency_contact_name', 'emergency_contact_relation', 'emergency_contact_phone', 'emergency_contact_address']);
const SAFE_TIERS = ['sales_engineer', 'inside_sales', 'service_engineer', 'support', 'amc_coordinator', 'production', 'purchase_stores', 'marketing_manager', 'sub_marketer', 'staff', 'branch_head', 'sales_manager', 'service_manager', 'state_head'];
function upsertProfile(uid, patch, actor) {
  const cur = db.prepare('SELECT * FROM hr_profiles WHERE user_id = ?').get(uid);
  if (!cur) db.prepare('INSERT INTO hr_profiles (user_id, updated_by, updated_at) VALUES (?,?,?)').run(uid, actor.id, Date.now());
  const keys = Object.keys(patch); if (!keys.length) return;
  db.prepare(`UPDATE hr_profiles SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE user_id = ?`).run(...keys.map((k) => patch[k]), actor.id, Date.now(), uid);
}
function validateEmp(body, isCreate) {
  const userPatch = {}; const prof = {};
  for (const [k, max] of Object.entries(USER_FIELDS)) if (body[k] !== undefined) userPatch[k] = txt(body[k], max) || null;
  if (isCreate && (!userPatch.name || userPatch.name.length < 2)) fail(400, 'Enter the full name');
  for (const k of ['joining_date', 'dob']) if (userPatch[k] && !isoOk(userPatch[k])) fail(400, `${k.replace('_', ' ')} must be a date`);
  if (userPatch.dob && userPatch.dob > istDay()) fail(400, 'Date of birth cannot be in the future');
  if (userPatch.business_mobile_number && !/^[0-9+\- ]{7,20}$/.test(userPatch.business_mobile_number)) fail(400, 'Contact number is not valid');
  if (userPatch.alternate_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(userPatch.alternate_email)) fail(400, 'Email is not valid');
  if (body.manager_id !== undefined) { const m = body.manager_id ? Number(body.manager_id) : null; if (m && !db.prepare('SELECT id FROM users WHERE id = ?').get(m)) fail(400, 'Reporting manager not found'); userPatch.manager_id = m; }
  for (const k of PROFILE_FIELDS) if (body[k] !== undefined) {
    if (k === 'weekly_off') prof.weekly_off = body[k] === '' || body[k] == null ? null : JSON.stringify(weeklyOff(body[k]));
    else if (k === 'gps_required') prof.gps_required = body[k] === '' || body[k] == null ? null : (body[k] === true || body[k] === '1' || body[k] === 1 ? 1 : 0);
    else if (k === 'allowed_outside') prof.allowed_outside = body[k] === true || body[k] === '1' || body[k] === 1 ? 1 : 0;
    else if (k === 'attendance_mode') { const m = txt(body[k], 20); if (m && !MODES.includes(m)) fail(400, `Attendance mode: ${MODES.join(', ')}`); prof.attendance_mode = m || null; }
    else if (k === 'gender') { const g = txt(body[k], 20); if (g && !['female', 'male', 'other', 'prefer_not'].includes(g)) fail(400, 'Gender: female, male, other or prefer_not'); prof.gender = g || null; }
    else prof[k] = txt(body[k], k === 'personal_phone' ? 20 : 80) || null;
  }
  if (body.mobile_attendance !== undefined) userPatch.mobile_access = body.mobile_attendance === true || body.mobile_attendance === '1' || body.mobile_attendance === 1 ? 1 : 0;
  // Never anything about pay or credentials.
  for (const k of ['password', 'password_hash', 'salary', 'bank_account', 'bank_ifsc', 'tier', 'role', 'action_permissions', 'financial_approval_limit']) if (body[k] !== undefined && !(isCreate && k === 'tier')) fail(400, `${k} is not changed from the HR panel`, 'HR_FIELD_NOT_ALLOWED');
  return { userPatch, prof };
}
function createEmployee(u, body = {}) {
  need(u, 'edit_employees');
  if (Object.keys(body).some((key) => SENSITIVE_PROFILE_FIELDS.has(key))) { need(u, 'edit_sensitive_fields'); need(u, 'view_sensitive_fields'); }
  const { userPatch, prof } = validateEmp(body, true);
  const email = low(body.email); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Enter the work email');
  if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(email)) fail(409, 'A person with this email already exists; no duplicate employee is created', 'EMPLOYEE_EXISTS');
  const tier = SAFE_TIERS.includes(body.tier) ? body.tier : 'staff';
  let code = txt(body.employee_code, 20).toUpperCase() || nextEmployeeCode();
  if (db.prepare('SELECT id FROM users WHERE UPPER(TRIM(employee_code)) = ?').get(code)) fail(409, 'This employee ID is already used', 'EMPLOYEE_CODE_EXISTS');
  const emp = { ...userPatch, state: userPatch.state || null, branch: userPatch.branch || null };
  if (!inScope(u, emp)) fail(403, 'That state / branch is outside your HR scope', 'HR_SCOPE');
  const unusable = `!invited:${crypto.randomBytes(24).toString('hex')}`;
  const id = db.transaction(() => {
    const cols = ['name', 'email', 'password_hash', 'role', 'tier', 'access_scope', 'is_active', 'must_change_password', 'account_status', 'employee_code', 'created_at', ...Object.keys(userPatch).filter((k) => k !== 'name')];
    const vals = [userPatch.name, email, unusable, 'staff', tier, 'self_leads_only', 0, 1, 'invited', code, Date.now(), ...Object.keys(userPatch).filter((k) => k !== 'name').map((k) => userPatch[k])];
    const nid = db.prepare(`INSERT INTO users (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...vals).lastInsertRowid;
    upsertProfile(nid, { employment_status: 'active', ...prof }, u);
    return nid;
  }).immediate();
  audit(u, 'hr_employee_created', 'user', id, { new: { ...userPatch, email, employee_code: code, tier, login: 'invited (enabled by the Super Admin / IT)' } });
  return employee(u, id);
}
function updateEmployee(u, id, body = {}) {
  need(u, 'edit_employees');
  if (Object.keys(body).some((key) => SENSITIVE_PROFILE_FIELDS.has(key))) need(u, 'edit_sensitive_fields');
  const e = empRow(id); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  if (body.employment_status !== undefined) fail(400, 'Use the status / exit action to change the employment status');
  const { userPatch, prof } = validateEmp(body, false);
  if (userPatch.manager_id && Number(userPatch.manager_id) === Number(e.id)) fail(400, 'A person cannot report to themselves');
  if (userPatch.manager_id && reportsOf(e.id).has(Number(userPatch.manager_id))) fail(400, 'That would create a loop in the reporting line');
  if ((userPatch.state !== undefined || userPatch.branch !== undefined) && !inScope(u, { state: userPatch.state !== undefined ? userPatch.state : e.state, branch: userPatch.branch !== undefined ? userPatch.branch : e.branch })) fail(403, 'That state / branch is outside your HR scope', 'HR_SCOPE');
  const old = {}; const nw = {};
  for (const [k, v] of Object.entries(userPatch)) if (String(e[k] == null ? '' : e[k]) !== String(v == null ? '' : v)) { old[k] = e[k]; nw[k] = v; }
  for (const [k, v] of Object.entries(prof)) if (String(e[k] == null ? '' : e[k]) !== String(v == null ? '' : v)) { old[k] = e[k]; nw[k] = v; }
  if (!Object.keys(nw).length) return employee(u, id);
  db.transaction(() => {
    const uk = Object.keys(userPatch).filter((k) => k in nw);
    if (uk.length) db.prepare(`UPDATE users SET ${uk.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...uk.map((k) => userPatch[k]), e.id);
    const pk = Object.fromEntries(Object.entries(prof).filter(([k]) => k in nw)); upsertProfile(e.id, pk, u);
  }).immediate();
  audit(u, 'hr_employee_updated', 'user', e.id, { old, new: nw, reason: txt(body.reason, 300) || null });
  if (Number(e.id) !== Number(u.id)) ring([e.id], `prof:${e.id}:${Date.now()}`, 'Your HR profile was updated', `Changed: ${Object.keys(nw).join(', ').replace(/_/g, ' ')}`);
  return employee(u, id);
}
function setStatus(u, id, body = {}) {
  need(u, 'manage_status');
  const e = empRow(id); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  if (Number(e.id) === Number(u.id)) fail(403, 'You cannot change your own employment status', 'HR_SELF');
  const status = body.status; if (!STATUSES.includes(status)) fail(400, `Status must be one of ${STATUSES.join(', ')}`);
  const patch = { employment_status: status };
  for (const k of ['resignation_date', 'last_working_day']) if (body[k] !== undefined) { const v = txt(body[k], 10) || null; if (v && !isoOk(v)) fail(400, `${k.replace(/_/g, ' ')} must be a date`); patch[k] = v; }
  for (const [k, m] of [['exit_reason', 200], ['exit_remarks', 500]]) if (body[k] !== undefined) patch[k] = txt(body[k], m) || null;
  if (body.clearance_status !== undefined) { if (!['pending', 'in_progress', 'cleared'].includes(body.clearance_status)) fail(400, 'Clearance: pending, in_progress or cleared'); patch.clearance_status = body.clearance_status; }
  if (body.assets_returned !== undefined) patch.assets_returned = body.assets_returned ? 1 : 0;
  const lwd = patch.last_working_day !== undefined ? patch.last_working_day : e.last_working_day;
  if (EXIT_STATUSES.includes(status) || status === 'on_notice') {
    if (!lwd) fail(400, 'Enter the last working day');
    if (status !== 'inactive' && !(patch.exit_reason || e.exit_reason)) fail(400, 'Enter the exit reason');
    const rd = patch.resignation_date !== undefined ? patch.resignation_date : e.resignation_date; if (rd && lwd < rd) fail(400, 'The last working day cannot be before the resignation date');
    patch.deactivation_status = EXIT_STATUSES.includes(status) ? (lwd < istDay() ? 'due' : `scheduled for ${addDays(lwd, 1)}`) : 'not scheduled';
  }
  if (status === 'active') { patch.deactivation_status = null; patch.last_working_day = body.last_working_day !== undefined ? patch.last_working_day : null; }
  const old = Object.fromEntries(Object.keys(patch).map((k) => [k, e[k] == null ? null : e[k]]));
  upsertProfile(e.id, patch, u);
  audit(u, 'hr_employee_status_changed', 'user', e.id, { old, new: patch, reason: patch.exit_reason || txt(body.reason, 300) || null });
  let deactivated = null;
  if (EXIT_STATUSES.includes(status) && lwd < istDay() && body.deactivate_now) {
    if (settings().deactivation_needs_approval && u.tier !== 'super_admin' && !approvedRequest(e.id, 'deactivation')) fail(409, 'Login deactivation needs the Super Admin\'s approval: use Request deactivation on the Employee Exit page', 'HR_APPROVAL_REQUIRED');
    deactivated = deactivate(u, e.id, 'manual');
  }
  return { ...employee(u, e.id), deactivated };
}
const approvedRequest = (uid, kind) => { try { return !!db.prepare("SELECT 1 FROM hr_account_requests WHERE user_id = ? AND kind = ? AND status = 'approved'").get(Number(uid), kind); } catch (_) { return false; } };
/** The existing deactivation: login blocked, sessions ended, open enquiries handed over. History is kept. */
function deactivate(actor, uid, via) {
  const e = empRow(uid);
  if (!e) return null;
  if (!EXIT_STATUSES.includes(e.employment_status)) fail(409, 'Only a person with an exit status is deactivated here');
  if (!e.last_working_day || e.last_working_day >= istDay()) fail(409, `Deactivation waits until after the last working day (${e.last_working_day || 'not set'})`, 'HR_DEACTIVATION_EARLY');
  if (Number(e.is_active) === 0 && e.account_status === 'deactivated') return { already: true };
  db.prepare("UPDATE users SET is_active = 0, account_status = 'deactivated' WHERE id = ?").run(uid);
  upsertProfile(uid, { deactivation_status: 'deactivated', deactivated_at: Date.now() }, actor);
  let hand = null; try { hand = require('./leaver-handover').handOver(uid, actor.id); } catch (_) { hand = null; }
  audit(actor, 'deactivated', 'user', uid, { name: e.name, is_active: 0, account_status: 'deactivated', via: `hr_${via}`, last_working_day: e.last_working_day, handover: hand });
  const nm = e.manager_id ? [e.manager_id] : [];
  ring([...nm, ...holders('manage_status', e)], `deact:${uid}`, `Account deactivated: ${e.name}`, `Last working day ${e.last_working_day}. Records and history are kept${hand && hand.moved ? `; ${hand.moved} open enquiries handed over` : ''}.`);
  return { deactivated: true, handover: hand };
}
function deactivateNow(u, id) { need(u, 'manage_status'); const e = empRow(id); if (!e || !inScope(u, e)) fail(404, 'Employee not found'); if (Number(e.id) === Number(u.id)) fail(403, 'You cannot deactivate yourself', 'HR_SELF'); if (!e.last_working_day || e.last_working_day >= istDay()) fail(409, `Deactivation waits until after the last working day (${e.last_working_day || 'not set'})`, 'HR_DEACTIVATION_EARLY'); if (settings().deactivation_needs_approval && u.tier !== 'super_admin' && !approvedRequest(id, 'deactivation')) fail(409, 'Login deactivation needs the Super Admin\'s approval: use Request deactivation on the Employee Exit page', 'HR_APPROVAL_REQUIRED'); return { ...deactivate(u, e.id, 'manual'), employee: employee(u, e.id) }; }
function exits(u, q = {}) {
  need(u, 'manage_status');
  return { rows: employeesIn(u, q).filter((e) => e.employment_status && e.employment_status !== 'active').map((e) => employee(u, e.id)).sort((a, b) => String(b.exit.last_working_day || '').localeCompare(String(a.exit.last_working_day || ''))), statuses: STATUSES };
}

/* ------------------------------------------------------------------ documents */
const DOC_CATS = { appointment_letter: 'Appointment letter', offer_letter: 'Offer letter', joining: 'Joining document', identity: 'Identity document', education: 'Education certificate', employment: 'Employment document', exit: 'Exit document', payroll: 'Salary / payroll document', other: 'Other HR document', correction: 'Correction attachment', leave: 'Leave supporting document' };
const SENSITIVE_DOCS = new Set(['identity', 'payroll']);
const docAllowed = (u, d) => d.category !== 'payroll' || has(u, 'view_payroll_documents');
function documentsFor(u, uid) {
  const isHrDoc = isHr(u) && has(u, 'view_documents');
  return db.prepare('SELECT id, user_id, entity, entity_id, category, original_name, mime, size, sensitive, uploaded_by, uploaded_at FROM hr_documents WHERE user_id = ? ORDER BY id DESC').all(Number(uid))
    .filter((d) => (isHrDoc && docAllowed(u, d)) || (Number(uid) === Number(u.id) && !d.sensitive)).map((d) => ({ ...d, category_label: DOC_CATS[d.category] || d.category, url: `/api/hr/documents/${d.id}` }));
}
function addDocument(u, uid, body, file) {
  ensure(); if (!file) fail(400, 'Choose a PDF or image file');
  const cat = DOC_CATS[body.category] ? body.category : 'other'; const e = empRow(uid); if (!e) fail(404, 'Employee not found');
  const self = Number(e.id) === Number(u.id);
  if (['correction', 'leave'].includes(cat)) { if (!self && !(has(u, 'manage_documents') && inScope(u, e))) fail(403, 'Not allowed'); }
  else { need(u, 'manage_documents'); if (!inScope(u, e)) fail(404, 'Employee not found'); if (cat === 'payroll') need(u, 'view_payroll_documents'); }
  const id = db.prepare('INSERT INTO hr_documents (user_id, entity, entity_id, category, original_name, path, mime, size, sensitive, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(e.id, txt(body.entity, 20) || 'employee', txt(body.entity_id, 40) || null, cat, file.originalname, file.relPath, file.mimetype, file.size, SENSITIVE_DOCS.has(cat) ? 1 : 0, u.id, Date.now()).lastInsertRowid;
  audit(u, 'hr_document_uploaded', 'user', e.id, { document_id: id, category: cat, name: file.originalname });
  return documentsFor(u, e.id);
}
function documentFile(u, id) {
  ensure(); const d = db.prepare('SELECT * FROM hr_documents WHERE id = ?').get(Number(id)); if (!d) fail(404, 'Document not found');
  const e = empRow(d.user_id); const self = Number(d.user_id) === Number(u.id);
  const ok = (has(u, 'view_documents') && e && inScope(u, e) && docAllowed(u, d)) || (self && !d.sensitive);
  if (!ok) fail(403, 'This document is restricted to authorised HR users', 'HR_DOCUMENT_RESTRICTED');
  audit(u, 'hr_document_viewed', 'user', d.user_id, { document_id: d.id, category: d.category, sensitive: !!d.sensitive });
  return d;
}

/* ------------------------------------------------------------------ leave */
function leaveYear(date) { const m = settings().leave_year_start_month; const y = parseInt(date.slice(0, 4), 10); const mm = parseInt(date.slice(5, 7), 10); const start = mm >= m ? y : y - 1; return { year: start, from: `${start}-${String(m).padStart(2, '0')}-01`, to: addDays(`${start + 1}-${String(m).padStart(2, '0')}-01`, -1) }; }
const typeOf = (l) => { const types = settings().leave_types; const code = l.leave_code || (types.find((t) => low(t.name).startsWith(low(l.leave_type))) || {}).code || ({ casual: 'CL', sick: 'SL', earned: 'EL', unpaid: 'LOP' })[low(l.leave_type)] || l.leave_type; return code; };
function balances(uid, date = istDay()) {
  ensure(); const y = leaveYear(date); const s = settings();
  const leaves = db.prepare("SELECT * FROM employee_leaves WHERE user_id = ? AND status IN ('approved','pending') AND start_date <= ? AND end_date >= ?").all(Number(uid), y.to, y.from);
  const adj = db.prepare('SELECT leave_code, COALESCE(SUM(delta),0) AS d FROM hr_leave_adjustments WHERE user_id = ? AND year = ? GROUP BY leave_code').all(Number(uid), y.year);
  return { year: y.year, from: y.from, to: y.to, types: s.leave_types.filter((t) => t.active).map((t) => {
    const used = leaves.filter((l) => l.status === 'approved' && typeOf(l) === t.code).reduce((a, l) => a + Number(l.days_count), 0);
    const pending = leaves.filter((l) => l.status === 'pending' && typeOf(l) === t.code).reduce((a, l) => a + Number(l.days_count), 0);
    const adjusted = Number((adj.find((a) => a.leave_code === t.code) || {}).d || 0);
    const allocation = t.annual + adjusted;
    return { code: t.code, name: t.name, paid: t.paid, annual: t.annual, adjusted, allocation, used, pending, available: t.paid ? Math.round((allocation - used - pending) * 2) / 2 : null };
  }) };
}
function workingDays(emp, from, to) {
  const s = settings(); let n = 0; const hols = db.prepare("SELECT * FROM hr_holidays WHERE status = 'active' AND holiday_date BETWEEN ? AND ?").all(from, to);
  for (let d = from; d <= to; d = addDays(d, 1)) { const sh = shiftFor(emp.id, d); const wo = (sh && sh.weekly_off) || (emp.weekly_off ? weeklyOff(emp.weekly_off) : null) || s.default_weekly_off; if (wo.includes(weekday(d))) continue; if (hols.some((h) => h.holiday_date === d && holidayApplies(h, emp))) continue; n++; }
  return n;
}
function leaveOut(l, nm, u) {
  const t = settings().leave_types.find((x) => x.code === typeOf(l));
  return { ...l, leave_code: typeOf(l), leave_name: t ? t.name : l.leave_type, employee: nm.get(l.user_id), manager: nm.get(l.manager_id) || null, manager_by_name: nm.get(l.manager_by) || null, decided_by_name: nm.get(l.decided_by) || null, hr_verified_by_name: nm.get(l.hr_verified_by) || null,
    stage: l.status !== 'pending' ? l.status : (l.manager_id && settings().leave_manager_step && l.manager_status !== 'approved' ? 'with_manager' : (settings().leave_hr_verify_step && !l.hr_verified_at ? 'with_hr_verification' : 'with_hr_approval')),
    own: u ? Number(l.user_id) === Number(u.id) : false };
}
function applyLeave(u, body = {}, forUser) {
  ensure();
  const uid = forUser ? Number(forUser) : u.id; const emp = empRow(uid); if (!emp) fail(404, 'Employee not found');
  if (forUser && Number(forUser) !== Number(u.id)) { need(u, 'approve_leave'); if (!inScope(u, emp)) fail(404, 'Employee not found'); }
  const t = settings().leave_types.find((x) => x.code === txt(body.leave_code, 8).toUpperCase() && x.active); if (!t) fail(400, 'Choose the leave type');
  const from = txt(body.start_date, 10); const to = txt(body.end_date, 10) || from; if (!isoOk(from) || !isoOk(to)) fail(400, 'Enter the start and end dates'); if (to < from) fail(400, 'The end date is before the start date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 90) fail(400, 'At most 90 days in one request');
  const half = !!body.half_day && from === to;
  let days = workingDays(emp, from, to); if (!days) fail(400, 'Those dates are all weekly offs or holidays'); if (half) days = 0.5;
  const reason = txt(body.reason, 500); if (reason.length < 3) fail(400, 'Give the reason');
  if (t.doc_required && !body.document_ok) fail(400, `${t.name} needs a supporting document: upload it after submitting, or tick that you will`, 'DOC_REQUIRED');
  const overlap = db.prepare("SELECT id FROM employee_leaves WHERE user_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ?").get(uid, to, from);
  if (overlap) fail(409, 'You already have leave applied for some of these dates', 'LEAVE_OVERLAP');
  if (t.paid) { const b = balances(uid, from).types.find((x) => x.code === t.code); if (b && days > b.available + 1e-9) fail(400, `Not enough ${t.name} balance: ${b.available} day(s) available`, 'INSUFFICIENT_BALANCE'); }
  const mgr = emp.manager_id ? db.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1").get(emp.manager_id) : null;
  const id = db.prepare('INSERT INTO employee_leaves (user_id, leave_type, leave_code, start_date, end_date, days_count, half_day, reason, status, applied_at, manager_id, manager_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(uid, t.name, t.code, from, to, days, half ? 1 : 0, reason, 'pending', Date.now(), mgr ? mgr.id : null, mgr && settings().leave_manager_step ? 'pending' : null).lastInsertRowid;
  audit(u, 'hr_leave_applied', 'employee_leave', id, { user_id: uid, code: t.code, from, to, days });
  const l = db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(id);
  const to1 = mgr && settings().leave_manager_step ? [mgr.id] : holders(settings().leave_hr_verify_step ? 'review_leave' : 'approve_leave', emp, uid);
  ring(to1, `leave:${id}`, `Leave request: ${emp.name}`, `${t.name}, ${from}${to !== from ? ` to ${to}` : ''} (${days} day${days === 1 ? '' : 's'}). ${reason}`);
  return leaveOut(l, names(), u);
}
function leaveRows(u, q = {}) {
  ensure(); const nm = names(); const team = reportsOf(u.id);
  return db.prepare('SELECT * FROM employee_leaves ORDER BY applied_at DESC').all().filter((l) => {
    if (Number(l.user_id) === Number(u.id)) return q.mine !== false;
    const e = empRow(l.user_id); if (!e || !empMatches(e, { ...q, user_id: null })) return false;
    return ((has(u, 'review_leave') || has(u, 'approve_leave')) && inScope(u, e)) || team.has(Number(l.user_id));
  }).map((l) => leaveOut(l, nm, u)).filter((l) => (!q.status || l.status === q.status) && (!q.user_id || Number(l.user_id) === Number(q.user_id)) && (!q.stage || l.stage === q.stage));
}
function leave(u, q = {}) {
  ensure(); const rows = leaveRows(u, q).filter((l) => !l.own || q.include_own);
  const team = reportsOf(u.id);
  return { rows: rows.map((l) => ({ ...l, can_manager: l.stage === 'with_manager' && (Number(l.manager_id) === Number(u.id) || (team.has(Number(l.user_id)) && !l.own)), can_verify: l.stage === 'with_hr_verification' && has(u, 'review_leave') && !l.own, can_approve: ['with_hr_approval', 'with_hr_verification'].includes(l.stage) && has(u, 'approve_leave') && !l.own })),
    types: settings().leave_types, can_adjust: has(u, 'adjust_leave') };
}
function decideLeave(u, id, body = {}) {
  ensure();
  const l = db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(Number(id)); if (!l) fail(404, 'Leave request not found');
  const emp = empRow(l.user_id);
  if (Number(l.user_id) === Number(u.id)) fail(403, 'Nobody approves their own leave request', 'HR_SELF_APPROVAL');
  if (l.status !== 'pending') fail(409, `This request is already ${l.status}`);
  const step = body.step || 'final'; const decision = body.decision;
  if (!['approve', 'reject', 'verify'].includes(decision)) fail(400, 'Decision must be approve, reject or verify');
  const note = txt(body.note, 500); if (decision === 'reject' && note.length < 3) fail(400, 'Give the reason for rejecting');
  const s = settings(); const lo = leaveOut(l, names(), u);
  const isMgr = Number(l.manager_id) === Number(u.id) || reportsOf(u.id).has(Number(l.user_id));
  const now = Date.now();
  if (lo.stage === 'with_manager' || step === 'manager') {
    if (!isMgr) fail(403, 'This request is with the reporting manager first', 'HR_MANAGER_STEP');
    if (lo.stage !== 'with_manager') fail(409, 'The manager step is already done');
    if (decision === 'reject') { db.prepare("UPDATE employee_leaves SET manager_status = 'rejected', manager_by = ?, manager_at = ?, manager_note = ?, status = 'rejected', decided_by = ?, decided_at = ?, decision_notes = ? WHERE id = ?").run(u.id, now, note, u.id, now, note, l.id); }
    else db.prepare("UPDATE employee_leaves SET manager_status = 'approved', manager_by = ?, manager_at = ?, manager_note = ? WHERE id = ?").run(u.id, now, note || null, l.id);
    audit(u, decision === 'reject' ? 'hr_leave_rejected' : 'hr_leave_manager_approved', 'employee_leave', l.id, { user_id: l.user_id, step: 'manager', note });
    if (decision === 'reject') ring([l.user_id], `leaved:${l.id}`, 'Leave request rejected', `${lo.leave_name} ${l.start_date}: ${note}`);
    else ring(holders(s.leave_hr_verify_step ? 'review_leave' : 'approve_leave', emp, l.user_id), `leavehr:${l.id}`, `Leave to ${s.leave_hr_verify_step ? 'verify' : 'approve'}: ${emp.name}`, `${lo.leave_name} ${l.start_date}${l.end_date !== l.start_date ? ` to ${l.end_date}` : ''}; manager approved.`);
    return leaveOut(db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(l.id), names(), u);
  }
  if (!inScope(u, emp)) fail(404, 'Leave request not found');
  if (decision === 'verify') {
    need(u, 'review_leave'); if (lo.stage !== 'with_hr_verification') fail(409, 'Nothing to verify at this stage');
    const b = balances(l.user_id, l.start_date).types.find((x) => x.code === lo.leave_code);
    db.prepare('UPDATE employee_leaves SET hr_verified_by = ?, hr_verified_at = ?, hr_note = ? WHERE id = ?').run(u.id, now, note || (b && b.paid ? `Balance checked: ${b.available + Number(l.days_count)} before this request` : 'Policy checked'), l.id);
    audit(u, 'hr_leave_verified', 'employee_leave', l.id, { user_id: l.user_id });
    ring(holders('approve_leave', emp, l.user_id).filter((x) => x !== u.id), `leaveap:${l.id}`, `Leave to approve: ${emp.name}`, `${lo.leave_name} ${l.start_date}; verified by HR.`);
    return leaveOut(db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(l.id), names(), u);
  }
  need(u, decision === 'reject' && has(u, 'review_leave') && !has(u, 'approve_leave') ? 'review_leave' : 'approve_leave');
  if (decision === 'approve') {
    const t = s.leave_types.find((x) => x.code === lo.leave_code);
    if (t && t.paid) { const b = balances(l.user_id, l.start_date).types.find((x) => x.code === t.code); if (b && b.available < -1e-9) fail(409, `Balance would go below zero (${b.available})`, 'INSUFFICIENT_BALANCE'); }
  }
  db.prepare('UPDATE employee_leaves SET status = ?, decided_by = ?, decided_at = ?, decision_notes = ?, hr_verified_by = COALESCE(hr_verified_by, ?), hr_verified_at = COALESCE(hr_verified_at, ?) WHERE id = ?').run(decision === 'approve' ? 'approved' : 'rejected', u.id, now, note || null, u.id, now, l.id);
  audit(u, decision === 'approve' ? 'hr_leave_approved' : 'hr_leave_rejected', 'employee_leave', l.id, { user_id: l.user_id, days: l.days_count, code: lo.leave_code, note: note || null });
  ring([l.user_id], `leaved:${l.id}`, `Leave request ${decision === 'approve' ? 'approved' : 'rejected'}`, `${lo.leave_name} ${l.start_date}${l.end_date !== l.start_date ? ` to ${l.end_date}` : ''}${note ? `: ${note}` : ''}`);
  return leaveOut(db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(l.id), names(), u);
}
function cancelLeave(u, id) {
  ensure(); const l = db.prepare('SELECT * FROM employee_leaves WHERE id = ?').get(Number(id)); if (!l || Number(l.user_id) !== Number(u.id)) fail(404, 'Leave request not found');
  if (l.status !== 'pending') fail(409, 'Only a pending request can be withdrawn');
  db.prepare("UPDATE employee_leaves SET status = 'cancelled', decided_at = ? WHERE id = ?").run(Date.now(), l.id);
  audit(u, 'hr_leave_cancelled', 'employee_leave', l.id, {});
  return { ok: true };
}
function adjustBalance(u, body = {}) {
  need(u, 'adjust_leave');
  const e = empRow(body.user_id); if (!e || !inScope(u, e)) fail(404, 'Employee not found');
  if (Number(e.id) === Number(u.id)) fail(403, 'You cannot adjust your own leave balance', 'HR_SELF');
  const t = settings().leave_types.find((x) => x.code === txt(body.leave_code, 8).toUpperCase()); if (!t) fail(400, 'Choose the leave type');
  const delta = Number(body.delta); if (!delta || Math.round(delta * 2) !== delta * 2 || Math.abs(delta) > 365) fail(400, 'Adjustment: non-zero days in steps of 0.5');
  const reason = txt(body.reason, 300); if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  const y = leaveYear(istDay()); const before = balances(e.id).types.find((x) => x.code === t.code);
  db.prepare('INSERT INTO hr_leave_adjustments (user_id, leave_code, year, delta, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?)').run(e.id, t.code, y.year, delta, reason, u.id, Date.now());
  const after = balances(e.id).types.find((x) => x.code === t.code);
  audit(u, 'hr_leave_balance_adjusted', 'user', e.id, { code: t.code, old: before && before.available, new: after && after.available, delta, reason });
  return balances(e.id);
}

/* ------------------------------------------------------------------ corrections */
const KINDS = { missed_check_in: 'Missed check-in', missed_check_out: 'Missed check-out', wrong_time: 'Wrong punch time', gps_failed: 'GPS verification failed', marked_absent: 'Incorrectly marked absent', other: 'Other' };
function correctionRows(u, q = {}) {
  ensure(); const nm = names();
  return db.prepare('SELECT * FROM attendance_corrections ORDER BY created_at DESC').all().filter((c) => {
    if (Number(c.user_id) === Number(u.id)) return true;
    const e = empRow(c.user_id); return e && empMatches(e, { ...q, user_id: null }) && ((has(u, 'approve_corrections') || has(u, 'view_attendance')) && inScope(u, e));
  }).map((c) => ({ ...c, employee: nm.get(c.user_id), approved_by_name: nm.get(c.approved_by) || null, kind_label: KINDS[c.kind] || 'Correction', own: Number(c.user_id) === Number(u.id),
    can_decide: ['pending', 'info_requested'].includes(c.status) && has(u, 'approve_corrections') && Number(c.user_id) !== Number(u.id) }))
    .filter((c) => (!q.status || c.status === q.status) && (!q.user_id || Number(c.user_id) === Number(q.user_id)));
}
function requestCorrection(u, body = {}) {
  ensure(); const emp = empRow(u.id); const s = settings();
  const date = txt(body.work_date, 10); if (!isoOk(date)) fail(400, 'Choose the attendance date'); if (date > istDay()) fail(400, 'You cannot correct a future date');
  if ((Date.parse(istDay()) - Date.parse(date)) / DAY > s.correction_window_days) fail(400, `Corrections are accepted for the last ${s.correction_window_days} days`);
  const kind = KINDS[body.kind] ? body.kind : 'other';
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(u.id, date);
  const ci = body.requested_check_in ? hhmm(body.requested_check_in) : null; const co = body.requested_check_out ? hhmm(body.requested_check_out) : null;
  if ((body.requested_check_in && ci == null) || (body.requested_check_out && co == null)) fail(400, 'Times must be HH:MM');
  if (ci == null && co == null && kind !== 'gps_failed') fail(400, 'Enter the correct check-in and / or check-out time');
  if (!row && ci == null) fail(400, 'There is no punch that day: enter the check-in time');
  const ciMs = ci != null ? atIst(date, ci) : null; let coMs = co != null ? atIst(date, co) : null;
  const effIn = ciMs || (row && row.check_in_at); if (coMs && effIn && coMs <= effIn) coMs += DAY; // night shift
  if (coMs && coMs > Date.now()) fail(400, 'The check-out time is in the future');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  if (db.prepare("SELECT id FROM attendance_corrections WHERE user_id = ? AND work_date = ? AND status IN ('pending','info_requested')").get(u.id, date)) fail(409, 'A correction for this date is already waiting', 'CORRECTION_EXISTS');
  const id = db.prepare('INSERT INTO attendance_corrections (attendance_id, user_id, work_date, original_status, corrected_status, original_check_in, corrected_check_in, original_check_out, corrected_check_out, reason, requested_by, status, created_at, kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(row ? row.id : null, u.id, date, row ? row.status : 'absent', null, row ? row.check_in_at : null, ciMs, row ? row.check_out_at : null, coMs, reason, u.id, 'pending', Date.now(), kind).lastInsertRowid;
  audit(u, 'hr_correction_requested', 'attendance', u.id, { correction_id: id, work_date: date, kind });
  ring(holders('approve_corrections', emp, u.id), `corr:${id}`, `Attendance correction: ${emp.name}`, `${date}: ${KINDS[kind]}. ${reason}`);
  return correctionRows(u, {}).find((c) => c.id === Number(id));
}
function decideCorrection(u, id, body = {}) {
  need(u, 'approve_corrections');
  const c = db.prepare('SELECT * FROM attendance_corrections WHERE id = ?').get(Number(id)); if (!c) fail(404, 'Correction not found');
  const emp = empRow(c.user_id); if (!emp || !inScope(u, emp)) fail(404, 'Correction not found');
  if (Number(c.user_id) === Number(u.id)) fail(403, 'Nobody approves their own correction', 'HR_SELF_APPROVAL');
  if (!['pending', 'info_requested'].includes(c.status)) fail(409, `This correction is already ${c.status}`);
  const decision = body.decision; const note = txt(body.note, 500);
  if (!['approve', 'reject', 'request_info'].includes(decision)) fail(400, 'Decision must be approve, reject or request_info');
  if (decision !== 'approve' && note.length < 3) fail(400, decision === 'reject' ? 'Give the reason for rejecting' : 'Write what information is needed');
  const now = Date.now();
  if (decision === 'request_info') {
    db.prepare("UPDATE attendance_corrections SET status = 'info_requested', info_note = ? WHERE id = ?").run(note, c.id);
    audit(u, 'hr_correction_info_requested', 'attendance', c.user_id, { correction_id: c.id, note });
    ring([c.user_id], `corrinfo:${c.id}:${now}`, 'More information needed for your correction', `${c.work_date}: ${note}`);
    return correctionRows(u, {}).find((x) => x.id === c.id);
  }
  if (decision === 'reject') {
    db.prepare("UPDATE attendance_corrections SET status = 'rejected', approved_by = ?, decided_at = ?, decision_note = ? WHERE id = ?").run(u.id, now, note, c.id);
    audit(u, 'hr_correction_rejected', 'attendance', c.user_id, { correction_id: c.id, note });
    ring([c.user_id], `corrd:${c.id}`, 'Attendance correction rejected', `${c.work_date}: ${note}`);
    return correctionRows(u, {}).find((x) => x.id === c.id);
  }
  // Approve: the attendance row changes only now; the original punch is kept on the row and on the request.
  db.transaction(() => {
    let row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(c.user_id, c.work_date);
    if (!row) {
      const rid = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at, review_status, review_notes, reviewed_by, corrected_by_request) VALUES (?,?,?,?,?, '[]', ?, 'corrected', ?, ?, ?)")
        .run(c.user_id, c.work_date, c.corrected_check_in, c.corrected_check_out, c.corrected_check_out ? 'checked_out' : 'checked_in', now, `Created by correction ${c.id}`, u.id, c.id).lastInsertRowid;
      row = { id: rid };
    } else {
      const newIn = c.corrected_check_in || row.check_in_at; const newOut = c.corrected_check_out || row.check_out_at;
      db.prepare(`UPDATE attendance SET original_check_in_at = COALESCE(original_check_in_at, ?), original_check_out_at = COALESCE(original_check_out_at, ?), check_in_at = ?, check_out_at = ?,
        status = CASE WHEN ? IS NOT NULL THEN 'checked_out' ELSE status END, checkout_method = CASE WHEN ? IS NOT NULL THEN 'corrected' ELSE checkout_method END, review_status = 'corrected', reviewed_by = ?, review_notes = ?, corrected_by_request = ? WHERE id = ?`)
        .run(row.check_in_at, row.check_out_at, newIn, newOut, c.corrected_check_out, c.corrected_check_out, u.id, `Correction ${c.id}: ${note || c.reason}`.slice(0, 500), c.id, row.id);
    }
    db.prepare("UPDATE attendance_corrections SET status = 'approved', approved_by = ?, decided_at = ?, decision_note = ?, attendance_id = ? WHERE id = ?").run(u.id, now, note || null, row.id, c.id);
  }).immediate();
  audit(u, 'hr_correction_approved', 'attendance', c.user_id, { correction_id: c.id, work_date: c.work_date, old: { check_in: c.original_check_in, check_out: c.original_check_out }, new: { check_in: c.corrected_check_in || c.original_check_in, check_out: c.corrected_check_out || c.original_check_out }, reason: c.reason, approver: u.id });
  ring([c.user_id], `corrd:${c.id}`, 'Attendance correction approved', `${c.work_date} has been updated.`);
  return correctionRows(u, {}).find((x) => x.id === c.id);
}
function replyCorrection(u, id, body = {}) {
  ensure(); const c = db.prepare('SELECT * FROM attendance_corrections WHERE id = ?').get(Number(id)); if (!c || Number(c.user_id) !== Number(u.id)) fail(404, 'Correction not found');
  if (c.status !== 'info_requested') fail(409, 'No information was requested');
  const reply = txt(body.reply, 500); if (reply.length < 3) fail(400, 'Write your reply');
  db.prepare("UPDATE attendance_corrections SET status = 'pending', employee_reply = ? WHERE id = ?").run(reply, c.id);
  audit(u, 'hr_correction_replied', 'attendance', u.id, { correction_id: c.id });
  ring(holders('approve_corrections', empRow(u.id), u.id), `corrrep:${c.id}:${Date.now()}`, `Correction reply: ${u.name}`, `${c.work_date}: ${reply}`);
  return correctionRows(u, {}).find((x) => x.id === c.id);
}

/* ------------------------------------------------------------------ self service and team */
function me(u, q = {}) {
  ensure(); const emp = empRow(u.id); if (!emp) fail(404, 'Not found');
  const to = isoOk(q.to) ? q.to : istDay(); const from = isoOk(q.from) ? q.from : addDays(to, -13);
  const ctx = { s: settings(), now: Date.now(), rows: new Map() };
  for (const r of db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date BETWEEN ? AND ?').all(u.id, from, to)) ctx.rows.set(`${u.id}|${r.work_date}`, r);
  const days = []; for (let d = to; d >= from; d = addDays(d, -1)) days.push(dayRecord(emp, d, ctx));
  // 13 Dec 2026 (Inside Sales attendance brief): Inside Sales sees only its own attendance and leave, never a team.
  const nm = names(); const team = u.tier === 'inside_sales' ? [] : [...reportsOf(u.id)];
  return { profile: employeeOut(u, emp, true), attendance: days, leave: balances(u.id), leave_requests: leaveRows(u, {}).filter((l) => l.own), corrections: correctionRows(u, {}).filter((c) => c.own),
    holidays: holidays(u, {}).holidays.filter((h) => holidayApplies(h, emp)), documents: documentsFor(u, u.id), leave_types: settings().leave_types.filter((t) => t.active), kinds: KINDS,
    team: team.length ? { members: team.map((id) => ({ id, name: nm.get(id) })), leave: leave(u, {}).rows.filter((l) => team.includes(Number(l.user_id))),
      today: attendanceRows(u, { from: istDay(), to: istDay() }, 'team').filter((r) => team.includes(Number(r.user_id))) } : null, is_hr: isHr(u) };
}

/* ------------------------------------------------------------------ reports */
const REPORTS = { daily: 'Daily attendance report', monthly: 'Monthly attendance report', summary: 'Employee attendance summary', late: 'Late arrival report', early: 'Early departure report', missing: 'Missing punch report',
  leave_use: 'Leave utilisation report', leave_balance: 'Leave balance report', department: 'Department-wise employee report', branch: 'Branch-wise employee report', joining: 'Employee joining report',
  exit: 'Employee exit report', corrections: 'Attendance correction report', shift: 'Shift-wise attendance report',
  // 12 Dec 2026 (HR panel completion)
  department_att: 'Department-wise attendance report', branch_att: 'Branch-wise attendance report', gps: 'GPS exception report', visits: 'Travel and field-visit report', workforce: 'Active and inactive workforce report' };
const tm = (ms) => (ms ? new Date(Number(ms) + IST).toISOString().slice(11, 16) : '');
const SL = { present: 'Present', half_day: 'Half day', missing_punch: 'Missing punch', absent: 'Absent', on_leave: 'On leave', half_day_leave: 'Half-day leave', weekly_off: 'Weekly off', holiday: 'Holiday', not_yet: 'Not yet in', upcoming: '', not_joined: 'Not joined' };
function report(u, q = {}) {
  need(u, 'view_reports');
  const kind = REPORTS[q.kind] ? q.kind : 'daily'; const today = istDay();
  const from = isoOk(q.from) ? q.from : (kind === 'daily' ? today : `${today.slice(0, 7)}-01`); const to = isoOk(q.to) ? q.to : today;
  let columns = []; let rows = [];
  const att = () => attendanceRows(u, { ...q, from, to: kind === 'daily' ? from : to, status: '' });
  const summarize = (list) => { const m = new Map(); for (const r of list) { const a = m.get(r.user_id) || { r, present: 0, half: 0, absent: 0, leave: 0, late: 0, early: 0, missing: 0, off: 0, mins: 0 }; if (r.status === 'present') a.present++; if (r.status === 'half_day') a.half++; if (r.status === 'absent') a.absent++; if (['on_leave', 'half_day_leave'].includes(r.status)) a.leave++; if (r.late) a.late++; if (r.early) a.early++; if (r.status === 'missing_punch') a.missing++; if (['weekly_off', 'holiday'].includes(r.status)) a.off++; a.mins += r.worked_minutes; m.set(r.user_id, a); } return [...m.values()]; };
  switch (kind) {
    case 'daily': columns = ['Date', 'Employee ID', 'Employee', 'Department', 'Branch', 'Check-in', 'Check-out', 'Hours', 'Status', 'Late / early', 'Location']; rows = att().map((r) => [r.date, r.employee_code || '', r.employee, r.department || '', r.branch || '', tm(r.check_in), tm(r.check_out), (r.worked_minutes / 60).toFixed(2), SL[r.status] || r.status, [r.late ? `Late ${r.late_minutes}m` : '', r.early ? `Early ${r.early_minutes}m` : ''].filter(Boolean).join(', '), r.location ? r.location.status : '']); break;
    case 'monthly': case 'summary': columns = ['Employee ID', 'Employee', 'Department', 'Branch', 'Present', 'Half days', 'Absent', 'Leave', 'Off / holiday', 'Late', 'Early', 'Missing punch', 'Hours']; rows = summarize(att()).map((a) => [a.r.employee_code || '', a.r.employee, a.r.department || '', a.r.branch || '', a.present, a.half, a.absent, a.leave, a.off, a.late, a.early, a.missing, (a.mins / 60).toFixed(1)]); break;
    case 'late': columns = ['Date', 'Employee', 'Shift', 'Check-in', 'Minutes late']; rows = att().filter((r) => r.late).map((r) => [r.date, r.employee, r.shift || '', tm(r.check_in), r.late_minutes]); break;
    case 'early': columns = ['Date', 'Employee', 'Shift', 'Check-out', 'Minutes early']; rows = att().filter((r) => r.early).map((r) => [r.date, r.employee, r.shift || '', tm(r.check_out), r.early_minutes]); break;
    case 'missing': columns = ['Date', 'Employee', 'Branch', 'Check-in', 'Check-out']; rows = att().filter((r) => r.status === 'missing_punch').map((r) => [r.date, r.employee, r.branch || '', tm(r.check_in), r.check_out ? `${tm(r.check_out)} (closed automatically)` : 'none']); break;
    case 'leave_use': { const nm = names(); columns = ['Employee', 'Leave type', 'From', 'To', 'Days', 'Status', 'Decided by']; rows = leaveRows(u, {}).filter((l) => l.start_date <= to && l.end_date >= from).map((l) => [nm.get(l.user_id), l.leave_name, l.start_date, l.end_date, l.days_count, l.status, l.decided_by_name || '']); break; }
    case 'leave_balance': { const types = settings().leave_types.filter((t) => t.active && t.paid); columns = ['Employee ID', 'Employee', ...types.map((t) => `${t.code} available`)]; rows = employeesIn(u, q).filter((e) => Number(e.is_active) === 1).map((e) => { const b = balances(e.id); return [e.employee_code || '', e.name, ...types.map((t) => (b.types.find((x) => x.code === t.code) || {}).available)]; }); break; }
    case 'department': case 'branch': { const key = kind; const m = new Map(); for (const e of employeesIn(u, q)) { const k = e[key] || '(not set)'; const a = m.get(k) || [k, 0, 0, 0]; a[1]++; if (Number(e.is_active) === 1) a[2]++; else a[3]++; m.set(k, a); } columns = [kind === 'department' ? 'Department' : 'Branch', 'Employees', 'Active', 'Inactive']; rows = [...m.values()].sort((a, b) => b[1] - a[1]); break; }
    case 'joining': columns = ['Employee ID', 'Employee', 'Department', 'Designation', 'Branch', 'Joining date']; rows = employeesIn(u, q).filter((e) => e.joining_date && String(e.joining_date).slice(0, 10) >= from && String(e.joining_date).slice(0, 10) <= to).map((e) => [e.employee_code || '', e.name, e.department || '', e.designation || '', e.branch || '', String(e.joining_date).slice(0, 10)]); break;
    case 'exit': columns = ['Employee ID', 'Employee', 'Status', 'Resignation date', 'Last working day', 'Reason', 'Clearance', 'Assets returned', 'Account']; rows = employeesIn(u, q).map((e) => empRow(e.id)).filter((e) => e.employment_status && e.employment_status !== 'active' && (!e.last_working_day || (e.last_working_day >= from && e.last_working_day <= to) || q.all)).map((e) => [e.employee_code || '', e.name, e.employment_status, e.resignation_date || '', e.last_working_day || '', e.exit_reason || '', e.clearance_status || '', Number(e.assets_returned) ? 'Yes' : 'No', e.deactivation_status || (Number(e.is_active) ? 'active' : 'deactivated')]); break;
    case 'corrections': columns = ['Requested', 'Employee', 'Date', 'Type', 'Old in', 'Old out', 'New in', 'New out', 'Reason', 'Status', 'Decided by']; rows = correctionRows(u, {}).filter((c) => c.work_date >= from && c.work_date <= to && !c.own).map((c) => [istDay(c.created_at), c.employee, c.work_date, c.kind_label, tm(c.original_check_in), tm(c.original_check_out), tm(c.corrected_check_in), tm(c.corrected_check_out), c.reason, c.status, c.approved_by_name || '']); break;
    case 'shift': { const m = new Map(); for (const r of att()) { const k = r.shift || '(no shift)'; const a = m.get(k) || [k, 0, 0, 0, 0, 0]; if (['present', 'half_day', 'missing_punch'].includes(r.status)) a[1]++; if (r.status === 'absent') a[2]++; if (r.late) a[3]++; if (r.early) a[4]++; if (r.status === 'missing_punch') a[5]++; m.set(k, a); } columns = ['Shift', 'Present days', 'Absent days', 'Late', 'Early', 'Missing punch']; rows = [...m.values()]; break; }
    case 'department_att': case 'branch_att': { const key = kind === 'department_att' ? 'department' : 'branch'; const m = new Map(); for (const r of att()) { const k = r[key] || '(not set)'; const a = m.get(k) || [k, 0, 0, 0, 0, 0, 0, 0]; if (['present', 'half_day', 'missing_punch'].includes(r.status)) a[1]++; if (r.status === 'absent') a[2]++; if (['on_leave', 'half_day_leave'].includes(r.status)) a[3]++; if (['weekly_off', 'holiday'].includes(r.status)) a[4]++; if (r.late) a[5]++; if (r.early) a[6]++; if (r.status === 'missing_punch') a[7]++; m.set(k, a); } columns = [key === 'department' ? 'Department' : 'Branch', 'Present days', 'Absent days', 'Leave days', 'Off / holiday', 'Late', 'Early', 'Missing punch']; rows = [...m.values()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))); break; }
    case 'gps': columns = ['Date', 'Employee', 'Branch', 'Mode', 'Check-in', 'Result', 'Detail', 'Review']; rows = att().filter((r) => r.location && GEO_EXCEPTION.includes(r.location.status)).map((r) => [r.date, r.employee, r.branch || '', r.location.mode || '', tm(r.check_in), r.location.status, r.location.note || '', r.review_status || 'open']); break;
    case 'visits': { need(u, 'view_field_visits'); const v = require('./hr-ops').visitRows(u, { ...q, from, to }); columns = ['Date', 'Employee', 'Type', 'Purpose', 'Place', 'Status', 'Visit start', 'Visit end', 'Location check']; rows = v.map((x) => [x.date, x.employee, x.visit_type || '', x.purpose || '', x.place || '', x.status || '', tm(x.started_at), tm(x.ended_at), x.location_check]); break; }
    case 'workforce': { const m = new Map(); for (const e of employeesIn(u, q)) { const st = e.employment_status || (Number(e.is_active) ? 'active' : 'inactive'); const login = e.account_status || (Number(e.is_active) ? 'active' : 'deactivated'); const k = `${e.department || '(not set)'}|${st}|${login}`; const a = m.get(k) || [e.department || '(not set)', st, login, 0]; a[3]++; m.set(k, a); } columns = ['Department', 'Employment status', 'Login', 'Employees']; rows = [...m.values()].sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1]))); break; }
    default: break;
  }
  return { kind, title: REPORTS[kind], from, to, columns, rows, catalogue: REPORTS, can_export: has(u, 'export_reports') };
}
function reportExport(u, q = {}) {
  need(u, 'export_reports');
  const r = report(u, q); const fmt = q.format === 'pdf' ? 'pdf' : 'csv';
  audit(u, 'hr_report_exported', 'report', r.kind, { format: fmt, rows: r.rows.length, from: r.from, to: r.to, filters: { department: q.department || null, branch: q.branch || null, state: q.state || null } });
  if (fmt === 'csv') { const { csvEscape } = require('../routes/export'); return { type: 'csv', filename: `hr-${r.kind}-${istDay()}.csv`, body: [r.columns, ...r.rows].map((row) => row.map((v) => csvEscape(v)).join(',')).join('\r\n') }; }
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return { type: 'html', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${e(r.title)}</title><style>body{font:12px Arial,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}th{background:#f3f4f6}@media print{button{display:none}}</style></head><body><button onclick="window.print()">Print / save as PDF</button><h1>${e(r.title)}</h1><p>${e(r.from)} to ${e(r.to)} · exported by ${e(u.name)} · ${e(new Date().toISOString())}</p><table><thead><tr>${r.columns.map((c) => `<th>${e(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((row) => `<tr>${row.map((v) => `<td>${e(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>` };
}

/* ------------------------------------------------------------------ sweep */
function runHrSweep(now = Date.now()) {
  ensure(); const out = { missing: 0, late_repeat: 0, deactivated: 0, gps: 0, holidays: 0, joinings: 0 }; const s = settings(); const yday = addDays(istDay(now), -1);
  const sys = { id: null, tier: 'super_admin', name: 'System' };
  if (s.notify_missing_punch) for (const r of attendanceRows(sys, { from: yday, to: yday, status: 'missing_punch' })) out.missing += ring([r.user_id], `miss:${r.user_id}:${yday}`, 'Missing punch', `No check-out was recorded on ${yday}. If that is wrong, request an attendance correction.`) ? 1 : 0;
  const from = addDays(istDay(now), -29); const lateRows = attendanceRows(sys, { from, to: istDay(now), status: 'late' });
  const lateBy = new Map(); for (const r of lateRows) lateBy.set(r.user_id, (lateBy.get(r.user_id) || 0) + 1);
  const wk = `${istDay(now).slice(0, 4)}-w${Math.floor((Date.parse(istDay(now)) / DAY + 3) / 7)}`;
  for (const [uid, n] of lateBy) if (n >= s.late_repeat_count) { const e = empRow(uid); out.late_repeat += ring([e.manager_id, ...holders('view_attendance', e)], `late:${uid}:${wk}`, `Repeated late arrivals: ${e.name}`, `${n} late arrivals in the last 30 days.`) ? 1 : 0; }
  for (const p of db.prepare(`SELECT user_id FROM hr_profiles WHERE employment_status IN (${EXIT_STATUSES.map(() => '?').join(',')}) AND last_working_day < ? AND COALESCE(deactivation_status,'') != 'deactivated'`).all(...EXIT_STATUSES, istDay(now))) {
    if (!s.auto_deactivate_after_lwd && !approvedRequest(p.user_id, 'deactivation')) continue;
    try { const r = deactivate(sys, p.user_id, 'scheduled'); if (r && r.deactivated) { out.deactivated++; try { db.prepare("UPDATE hr_account_requests SET executed_at = ? WHERE user_id = ? AND kind = 'deactivation' AND status = 'approved' AND executed_at IS NULL").run(Date.now(), p.user_id); } catch (_) { /* none */ } } } catch (_) { /* not yet due */ }
  }
  try { Object.assign(out, require('./hr-ops').sweepNotices(now)); } catch (e) { out.notice_error = e.message; }
  return out;
}

module.exports = {
  ensure, RIGHTS, PRESETS, REPORTS, rightsFor, has, isHr, hasPanelAccess: (u) => isHr(u), featureActionsFor: effectiveFeatureActions, settingsView, saveSettings, dashboard, employees, employee, createEmployee, updateEmployee, setStatus, deactivateNow, exits,
  attendance, dayRecord, shifts, saveShift, assignShift, holidays, saveHoliday, leave, applyLeave, decideLeave, cancelLeave, adjustBalance, balances,
  correctionRows, requestCorrection, decideCorrection, replyCorrection, me, addDocument, documentFile, report, reportExport, runHrSweep, empRow,
  // internals shared with services/hr-ops.js (12 Dec 2026)
  _i: () => ({ need, has, isHr, inScope, scopeOf, settings, employeesIn, attendanceRows, ring, holders, audit, fail, txt, low, istDay, addDays, isoOk, names, empRow, upsertProfile, deactivate, documentsFor, docAllowed, DOC_CATS, leaveRows, correctionRows, balances, locations, shiftFor, holidayApplies, GEO_EXCEPTION, MODES, approvedRequest, employee, SL }),
};
