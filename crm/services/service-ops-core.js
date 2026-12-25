'use strict';

/**
 * Shared core of the service panels (3 Dec 2026): Service Manager (spec 2.8), Support / Service Coordinator (2.10) and
 * AMC Coordinator (2.11). Built on the existing service records - service_complaints (tickets), service_visits, amc,
 * machines / warranties, spare_part_requests, service_repair_estimates, feedback_requests - and their existing scope rules
 * (routes/service-complaints.js complaintVisible / complaintMutable, routes/amc.js amcVisible / visitVisible). Nothing is
 * copied into a second customer, machine, ticket or contract table.
 *
 * New, append-only records shared by the three panels:
 *   service_comms              communication log (call / WhatsApp / e-mail / visit confirmation / internal remark ...)
 *                              against a ticket, an AMC contract or a visit; never edited or deleted
 *   service_escalations        escalations with reason and answer (coordinator -> Service Manager, Service Manager ->
 *                              State Head / Super Admin, AMC Coordinator -> Service Manager)
 *   service_visit_confirmations customer confirmation / proposed date / availability for a visit (latest row counts)
 *   service_report_reviews     the Service Manager's review of an engineer's report (submitted / approved /
 *                              correction requested); service_report_revisions keeps every version the engineer sent
 *   service_assignment_history who assigned which engineer to a ticket, how and why
 *   service_ops_alerts_sent    once-keys so a notice is never sent twice
 * Rules (Super Admin, app_settings 'service_ops_rules'): priority names, overload limit, report review, coordinator
 * ticket forwarding, Service Manager approval limits, AMC reminder periods, follow-up timings.
 */

const db = require('../db');
const { checkModulePermission } = require('./rbac-discount-engine');
const policy = require('./service-policy'); // 20 Dec 2026: deadlines, visit dates, coverage and the panel settings

const DAY = 86400000;
const IST = 5.5 * 3600000;
const RULES_KEY = 'service_ops_rules';
const PRIORITY_KEYS = ['low', 'normal', 'high', 'urgent'];
const OPEN = ['new', 'assigned', 'visit_scheduled', 'in_progress'];
const DEFAULT_RULES = {
  priority_labels: { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Emergency' },
  overload_max: 8,                 // open tickets per Service Engineer before "overloaded"
  report_review_required: true,    // a resolved ticket's report must be approved by the Service Manager before closure
  coordinator_auto_assign: false,  // fixed since 21 Dec 2026 (owner decision): a coordinator's ticket always goes to the Service Manager
  auto_assign_engineer: false,     // 20 Dec 2026 (owner decision): tickets of every other source go to the Service Manager too,
                                   // with the CRM's recommended engineer; true = the CRM assigns without the manager
  coordinator_may_close: true,     // coordinator may close a ticket on the customer's confirmation (approved report needed)
  intake_sources: [],              // extra complaint sources beyond the built-in list (spec 2.10)
  complaint_categories: [],        // empty = built-in categories (spec 2.10)
  sm_estimate_limit: 50000,        // ₹: service quotation total the Service Manager may approve
  sm_discount_limit_pct: 10,       // % : maximum total discount on a service quotation the Service Manager may approve
  sm_waiver_limit: 15000,          // ₹: free service / warranty exception / charge waiver the Service Manager may approve
  report_due_hours: 24,            // engineer report expected within this many hours of the visit start
  confirm_due_hours: 48,           // customer confirmation expected within this many hours of resolution
  followup_due_days: 1,            // default next follow-up for a new complaint needing clarification
  amc_reminder_days: [90, 60, 30, 7],
  amc_visit_notice_days: 7,        // preventive visits due within this many days are "due"
  // 21 Dec 2026 (Service Engineer 2.09): the AMC maintenance checklist (empty = none; the CRM invents no technical items)
  // and whether an engineer may record a fix done by phone / video without a visit.
  pm_checklist_items: [],
  remote_fix_allowed: true,
  // 21 Dec 2026 (master automation audit): a checklist per machine type (code from services/machine-type.js -> items); a
  // visit uses its machine type's list, otherwise the general list above. The CRM never invents technical items.
  pm_checklist_by_type: {},
  repeat_window_days: 90,          // a complaint for the same customer / machine within this many days is marked repeat
};
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => startOf(d) + DAY - 1;
const today = () => istDay(Date.now());
const inList = (ids) => (ids.length ? ids.map(() => '?').join(',') : "''");
const list = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
const can = (u, m, r) => isSA(u) || checkModulePermission(u, m, r);
const csvCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function audit(actorId, action, type, id, details) { try { require('../routes/audit-log').audit(actorId, action, type, id, details); } catch (_) { /* never block */ } }
function names() { return new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name])); }

/* ------------------------------------------------------------------ schema */
let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS service_comms (
      id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, ticket_id TEXT, amc_id TEXT, visit_id TEXT,
      channel TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'communication', direction TEXT, summary TEXT NOT NULL, customer_response TEXT,
      next_followup_date TEXT, followup_done_at INTEGER, contact_at INTEGER NOT NULL, recorded_by INTEGER NOT NULL, recorder_tier TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_comms_entity ON service_comms(entity_type, entity_id);
    CREATE TABLE IF NOT EXISTS service_escalations (
      id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, raised_by INTEGER NOT NULL, raiser_tier TEXT, target_tier TEXT NOT NULL,
      target_ids TEXT, reason TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'open', response TEXT,
      responded_by INTEGER, responded_at INTEGER, state TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_visit_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, visit_id TEXT, ticket_id TEXT, amc_id TEXT, status TEXT NOT NULL, proposed_date TEXT, confirmed_date TEXT,
      availability TEXT, address TEXT, remarks TEXT, recorded_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_report_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, note TEXT,
      decided_by INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_report_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, version INTEGER NOT NULL, snapshot TEXT NOT NULL, submitted_by INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_assignment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, previous_owner_id INTEGER, new_owner_id INTEGER, method TEXT, reason TEXT,
      emergency INTEGER NOT NULL DEFAULT 0, detail TEXT, actor_id INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_ops_alerts_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_call_outcomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, call_id TEXT, phone TEXT, outcome TEXT NOT NULL, placed_via TEXT NOT NULL, reached INTEGER NOT NULL DEFAULT 0,
      notes TEXT, callback_at INTEGER, callback_done_at INTEGER, auto_callback INTEGER NOT NULL DEFAULT 0, language TEXT, recorded_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_call_outcomes_ticket ON service_call_outcomes(ticket_id);
    CREATE TABLE IF NOT EXISTS service_missed_calls (
      call_id TEXT PRIMARY KEY, phone TEXT, lead_id TEXT, ticket_id TEXT, state TEXT, status TEXT NOT NULL DEFAULT 'open', note TEXT, done_by INTEGER, done_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_reopen_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_reopen_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, cycle INTEGER NOT NULL, reason TEXT NOT NULL, snapshot TEXT NOT NULL, reopened_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_payment_clearances (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, estimate_id TEXT NOT NULL UNIQUE, amount REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
      reference TEXT, note TEXT, decided_by INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_deadline_misses (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, deadline TEXT NOT NULL, due_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, restarted_at INTEGER, cause TEXT,
      UNIQUE (ticket_id, deadline, due_at));
    CREATE TABLE IF NOT EXISTS service_location_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, reason TEXT, changed_by INTEGER, changed_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS service_intake_failures (
      id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, payload TEXT NOT NULL, logged_by INTEGER, error TEXT, status TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 1,
      ticket_id TEXT, next_try_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  const cols = db.prepare('PRAGMA table_info(service_complaints)').all().map((c) => c.name);
  if (!cols.includes('complaint_category')) db.exec('ALTER TABLE service_complaints ADD COLUMN complaint_category TEXT');
  if (!cols.includes('forwarded_at')) db.exec('ALTER TABLE service_complaints ADD COLUMN forwarded_at INTEGER');
  if (!cols.includes('verified_by')) db.exec('ALTER TABLE service_complaints ADD COLUMN verified_by INTEGER');
  if (!cols.includes('verified_at')) db.exec('ALTER TABLE service_complaints ADD COLUMN verified_at INTEGER');
  // 20 Dec 2026 (Support Coordinator completion). needs_check: what is still missing on a ticket taken in incomplete (JSON
  // list: name, phone, state, details, machine_owner, wrong_number); the ticket stays in the verification list until empty.
  Object.entries({ needs_check: 'TEXT', address: 'TEXT', pincode: 'TEXT', installation_date: 'TEXT', preferred_language: 'TEXT', deadline_tracked: 'INTEGER', first_response_at: 'INTEGER',
    first_response_by: 'INTEGER', visit_booked_at: 'INTEGER', coverage_check: 'TEXT', duplicate_of: 'TEXT', duplicate_kind: 'TEXT', duplicate_decision: 'TEXT', reopened_at: 'INTEGER',
    reopen_count: 'INTEGER NOT NULL DEFAULT 0', recommended_engineer_id: 'INTEGER', recommended_at: 'INTEGER', original_source: 'TEXT',
    // 21 Dec 2026 (owner decisions B and E): location check taken by one coordinator; customer accepted the charges.
    location_claim_by: 'INTEGER', location_claim_at: 'INTEGER', location_verified_at: 'INTEGER', location_verified_by: 'INTEGER',
    charges_accepted_at: 'INTEGER', charges_accepted_by: 'INTEGER', charges_accepted_note: 'TEXT' })
    .forEach(([k, type]) => { if (!cols.includes(k)) db.exec(`ALTER TABLE service_complaints ADD COLUMN ${k} ${type}`); });
  // Payment terms the approver chose for a chargeable estimate: after_work (default) or advance (before the visit starts).
  const est = db.prepare('PRAGMA table_info(service_repair_estimates)').all().map((c) => c.name);
  if (est.length && !est.includes('payment_terms')) db.exec("ALTER TABLE service_repair_estimates ADD COLUMN payment_terms TEXT NOT NULL DEFAULT 'after_work'");
  ready = true;
}

/* ------------------------------------------------------------------ rules */
function getRules() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch (_) { saved = {}; }
  const out = { ...DEFAULT_RULES, ...saved };
  out.coordinator_auto_assign = false; // an older saved "on" no longer counts
  out.priority_labels = { ...DEFAULT_RULES.priority_labels, ...(saved.priority_labels || {}) };
  out.intake_sources = Array.isArray(saved.intake_sources) ? saved.intake_sources : [];
  out.complaint_categories = Array.isArray(saved.complaint_categories) ? saved.complaint_categories : [];
  out.pm_checklist_items = Array.isArray(saved.pm_checklist_items) ? saved.pm_checklist_items : [];
  out.pm_checklist_by_type = saved.pm_checklist_by_type && typeof saved.pm_checklist_by_type === 'object' && !Array.isArray(saved.pm_checklist_by_type) ? saved.pm_checklist_by_type : {};
  out.repeat_window_days = Number(saved.repeat_window_days) >= 1 && Number(saved.repeat_window_days) <= 365 ? Math.round(Number(saved.repeat_window_days)) : DEFAULT_RULES.repeat_window_days;
  out.amc_reminder_days = Array.isArray(saved.amc_reminder_days) && saved.amc_reminder_days.length ? saved.amc_reminder_days.map(Number).filter((n) => n > 0).sort((a, b) => b - a) : DEFAULT_RULES.amc_reminder_days;
  return out;
}
function saveRules(user, body = {}) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the service rules');
  const cur = getRules(); const b = body || {};
  const intIn = (v, lo, hi, d) => { if (v === undefined || v === '') return d; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) fail(400, `A value must be between ${lo} and ${hi}`); return Math.round(n * 100) / 100; };
  const next = {
    overload_max: intIn(b.overload_max, 1, 200, cur.overload_max),
    report_review_required: b.report_review_required === undefined ? cur.report_review_required : !!b.report_review_required,
    coordinator_auto_assign: false,
    auto_assign_engineer: b.auto_assign_engineer === undefined ? cur.auto_assign_engineer : !!b.auto_assign_engineer,
    sm_estimate_limit: intIn(b.sm_estimate_limit, 0, 1e9, cur.sm_estimate_limit),
    sm_discount_limit_pct: intIn(b.sm_discount_limit_pct, 0, 100, cur.sm_discount_limit_pct),
    sm_waiver_limit: intIn(b.sm_waiver_limit, 0, 1e9, cur.sm_waiver_limit),
    report_due_hours: intIn(b.report_due_hours, 1, 720, cur.report_due_hours),
    confirm_due_hours: intIn(b.confirm_due_hours, 1, 720, cur.confirm_due_hours),
    followup_due_days: intIn(b.followup_due_days, 0, 60, cur.followup_due_days),
    amc_visit_notice_days: intIn(b.amc_visit_notice_days, 1, 90, cur.amc_visit_notice_days),
    coordinator_may_close: b.coordinator_may_close === undefined ? cur.coordinator_may_close : !!b.coordinator_may_close,
    remote_fix_allowed: b.remote_fix_allowed === undefined ? cur.remote_fix_allowed !== false : !!b.remote_fix_allowed,
    pm_checklist_items: cur.pm_checklist_items,
    pm_checklist_by_type: { ...cur.pm_checklist_by_type },
    repeat_window_days: Math.round(intIn(b.repeat_window_days, 1, 365, cur.repeat_window_days)),
    intake_sources: cur.intake_sources,
    complaint_categories: cur.complaint_categories,
    priority_labels: { ...cur.priority_labels },
    amc_reminder_days: cur.amc_reminder_days,
  };
  const names = (v, label) => {
    const arr = (Array.isArray(v) ? v : String(v).split(',')).map((x) => txt(x, 60)).filter(Boolean);
    if (arr.length > 40) fail(400, `At most 40 ${label}`);
    return [...new Set(arr)];
  };
  if (b.intake_sources !== undefined) next.intake_sources = names(b.intake_sources, 'complaint sources');
  if (b.complaint_categories !== undefined) next.complaint_categories = names(b.complaint_categories, 'complaint categories');
  if (b.pm_checklist_items !== undefined) next.pm_checklist_items = (Array.isArray(b.pm_checklist_items) ? b.pm_checklist_items : String(b.pm_checklist_items).split('\n')).map((x) => txt(x, 120)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).slice(0, 40);
  if (b.pm_checklist_by_type !== undefined) {
    if (!b.pm_checklist_by_type || typeof b.pm_checklist_by_type !== 'object' || Array.isArray(b.pm_checklist_by_type)) fail(400, 'Checklists by machine type: give a list per machine type');
    const { LABEL } = require('./machine-type');
    const by = {};
    Object.entries(b.pm_checklist_by_type).forEach(([code, list]) => {
      const c = String(code || '').toUpperCase();
      if (!LABEL[c]) fail(400, `Unknown machine type "${txt(code, 30)}"`);
      const items = (Array.isArray(list) ? list : String(list || '').split('\n')).map((x) => txt(x, 120)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
      if (items.length > 40) fail(400, `At most 40 checklist items for ${LABEL[c]}`);
      if (items.length) by[c] = items; // an empty list removes the machine type's own checklist
    });
    next.pm_checklist_by_type = by;
  }
  if (b.priority_labels) PRIORITY_KEYS.forEach((k) => { const l = txt(b.priority_labels[k], 30); if (b.priority_labels[k] !== undefined) { if (l.length < 2) fail(400, 'Every priority needs a name'); next.priority_labels[k] = l; } });
  if (b.amc_reminder_days !== undefined) {
    const arr = (Array.isArray(b.amc_reminder_days) ? b.amc_reminder_days : String(b.amc_reminder_days).split(',')).map(Number).filter((n) => Number.isFinite(n));
    if (!arr.length || arr.some((n) => n < 1 || n > 365)) fail(400, 'Reminder periods are days between 1 and 365');
    next.amc_reminder_days = [...new Set(arr.map(Math.round))].sort((x, y) => y - x);
  }
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(RULES_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user.id, 'service_rules_saved', 'settings', RULES_KEY, { before: cur, after: next });
  return getRules();
}
const priorityLabel = (rules, p) => (rules.priority_labels[p] || p || '');

/* ------------------------------------------------------------------ range + filters */
function range(q = {}) {
  const t = today(); const p = q.period || 'month';
  let from; let to = t;
  if (p === 'custom') {
    if (!isDate(q.from) || !isDate(q.to)) fail(400, 'Choose both dates for a custom range');
    from = q.from; to = q.to;
    if (from > to) fail(400, 'The start date must be before the end date');
    if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  } else if (p === 'today') from = t;
  else if (p === 'week') { const d = new Date(`${t}T00:00:00Z`); from = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); }
  else if (p === '90d') from = new Date(Date.parse(`${t}T00:00:00Z`) - 89 * DAY).toISOString().slice(0, 10);
  else if (p === 'all') from = '2000-01-01';
  else from = `${t.slice(0, 7)}-01`;
  return { period: ['today', 'week', 'month', '90d', 'custom', 'all'].includes(p) ? p : 'month', from, to, fromMs: startOf(from), toMs: endOf(to) };
}

/* ------------------------------------------------------------------ people */
const SERVICE_ENGINEER = 'service_engineer';
// Service Engineers the user works with: their state (state_wise / branch_wise), their reports (team_wise), everyone
// (all_india / Super Admin).
function engineersInScope(user) {
  const all = db.prepare("SELECT * FROM users WHERE tier = ? AND role = 'staff'").all(SERVICE_ENGINEER);
  if (isSA(user) || user.access_scope === 'all_india') return all;
  if (user.access_scope === 'team_wise') {
    const ids = new Set(require('../routes/branch-scope').getTeamUserIdsRecursive(user.id).map(Number));
    return all.filter((u) => ids.has(Number(u.id)));
  }
  return all.filter((u) => same(u.state, user.state));
}
function leaveToday(ids) {
  const t = today();
  if (!ids.length) return new Map();
  try { return new Map(db.prepare(`SELECT user_id, leave_type, end_date FROM employee_leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ? AND user_id IN (${inList(ids)})`).all(t, t, ...ids).map((r) => [Number(r.user_id), r])); } catch (_) { return new Map(); }
}
function managersFor(state) {
  const sm = db.prepare("SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier = 'service_manager'").all().filter((u) => u.access_scope === 'all_india' || same(u.state, state)).map((u) => u.id);
  return sm.length ? sm : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
}
function coordinatorsFor(state, tier = 'support') {
  return db.prepare('SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier = ?').all(tier).filter((u) => u.access_scope === 'all_india' || same(u.state, state)).map((u) => u.id);
}

/* ------------------------------------------------------------------ notices, once-keys */
function once(key) { ensureSchema(); try { return db.prepare('INSERT OR IGNORE INTO service_ops_alerts_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now()).changes === 1; } catch (_) { return false; } }
function ring(userIds, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `svcops:${key}:${uid}:${now}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
function ringOnce(userIds, key, title, message, leadId) { const ids = [...new Set(userIds.map(Number))].filter((id) => once(`${key}:${id}`)); return ids.length ? ring(ids, key, title, message, leadId) : 0; }

/* ------------------------------------------------------------------ tickets (read model) */
// 20 Dec 2026 (audit F1): one decision for every service screen, by the machine's own warranty and contract.
const machineInfo = (t) => policy.machineCoverage(t);
function latestReview(ticketId) { ensureSchema(); return db.prepare('SELECT * FROM service_report_reviews WHERE ticket_id = ? ORDER BY id DESC LIMIT 1').get(ticketId) || null; }
function latestConfirmation(where, id) { ensureSchema(); return db.prepare(`SELECT * FROM service_visit_confirmations WHERE ${where} = ? ORDER BY id DESC LIMIT 1`).get(id) || null; }
const hasReport = (t) => !!(String(t.problem_cause || '').trim() || String(t.action_taken || '').trim() || String(t.service_work_notes || '').trim());

// All tickets the user may see, each worked out once. Bulk lookups; machine info per ticket (small tables).
function ticketRows(user, opts = {}) {
  ensureSchema();
  const { complaintVisible } = require('../routes/service-complaints');
  const rules = opts.rules || getRules();
  const rows = db.prepare('SELECT * FROM service_complaints ORDER BY created_at DESC').all().filter((r) => complaintVisible(r, user, { location: true }));
  const nm = names(); const now = Date.now(); const t = today(); const pr = policy.getRules(); const REPEAT_MS = pr.reopen_window_days * DAY;
  const keyOf = (r) => (r.machine_id ? `m:${r.machine_id}` : r.machine_serial_number ? `s:${String(r.machine_serial_number).toLowerCase()}` : null);
  const byMachine = new Map();
  db.prepare('SELECT id, machine_id, machine_serial_number, created_at FROM service_complaints').all().forEach((r) => { const k = keyOf(r); if (!k) return; if (!byMachine.has(k)) byMachine.set(k, []); byMachine.get(k).push(r); });
  const ids = rows.map((r) => r.id);
  const callBy = new Map(); const estBy = new Map(); const clearBy = new Map(); const reopenReq = new Map(); const closeBy = new Map();
  const spareBy = new Map(); const visitBy = new Map(); const reviewBy = new Map(); const escBy = new Map(); const confBy = new Map(); const commBy = new Map();
  if (ids.length) {
    db.prepare(`SELECT service_complaint_id AS t, status, qty FROM spare_part_requests WHERE service_complaint_id IN (${inList(ids)})`).all(...ids).forEach((s) => { if (!spareBy.has(s.t)) spareBy.set(s.t, []); spareBy.get(s.t).push(s); });
    db.prepare(`SELECT * FROM service_visits WHERE service_complaint_id IN (${inList(ids)}) ORDER BY scheduled_date`).all(...ids).forEach((v) => { if (!visitBy.has(v.service_complaint_id)) visitBy.set(v.service_complaint_id, []); visitBy.get(v.service_complaint_id).push(v); });
    db.prepare(`SELECT * FROM service_report_reviews WHERE ticket_id IN (${inList(ids)}) ORDER BY id`).all(...ids).forEach((r) => reviewBy.set(r.ticket_id, r));
    db.prepare(`SELECT entity_id, status FROM service_escalations WHERE entity_type = 'ticket' AND entity_id IN (${inList(ids)})`).all(...ids).forEach((e) => { if (!escBy.has(e.entity_id)) escBy.set(e.entity_id, []); escBy.get(e.entity_id).push(e); });
    db.prepare(`SELECT * FROM service_visit_confirmations WHERE ticket_id IN (${inList(ids)}) ORDER BY id`).all(...ids).forEach((c) => confBy.set(c.ticket_id, c));
    db.prepare('SELECT * FROM service_call_outcomes ORDER BY id').all().forEach((c) => { if (!callBy.has(c.ticket_id)) callBy.set(c.ticket_id, []); callBy.get(c.ticket_id).push(c); });
    try { db.prepare('SELECT id, complaint_id, status, created_at, updated_at FROM service_repair_estimates ORDER BY created_at').all().forEach((e) => { if (!estBy.has(e.complaint_id)) estBy.set(e.complaint_id, []); estBy.get(e.complaint_id).push(e); }); } catch (_) { /* no estimates table */ }
    db.prepare('SELECT c.ticket_id, c.estimate_id, c.status, c.created_at, e.payment_terms FROM service_payment_clearances c LEFT JOIN service_repair_estimates e ON e.id = c.estimate_id ORDER BY c.id').all().forEach((x) => { if (!clearBy.has(x.ticket_id)) clearBy.set(x.ticket_id, []); clearBy.get(x.ticket_id).push(x); });
    db.prepare("SELECT q.*, u.tier AS asker_tier FROM service_reopen_requests q LEFT JOIN users u ON u.id = q.requested_by WHERE q.status = 'pending'").all().forEach((x) => reopenReq.set(x.ticket_id, x));
    try { db.prepare('SELECT ticket_id, status, feedback_rating, created_at FROM service_closure_confirmations ORDER BY id').all().forEach((x) => closeBy.set(x.ticket_id, x)); } catch (_) { /* table not created yet */ }
    db.prepare(`SELECT * FROM service_comms WHERE entity_type = 'ticket' AND entity_id IN (${inList(ids)}) ORDER BY id`).all(...ids).forEach((c) => { if (!commBy.has(c.entity_id)) commBy.set(c.entity_id, []); commBy.get(c.entity_id).push(c); });
  }
  let feedback = new Map();
  try { feedback = new Map(db.prepare("SELECT entity_id, rating, comment, status FROM feedback_requests WHERE entity_type = 'service_complaint' ORDER BY id").all().map((f) => [f.entity_id, f])); } catch (_) { feedback = new Map(); }
  const reopened = new Set(db.prepare("SELECT DISTINCT entity_id FROM audit_logs WHERE entity_type = 'service_complaint' AND action = 'service_complaint_reopened'").all().map((r) => r.entity_id));
  return rows.map((r) => {
    const k = keyOf(r);
    const repeats = k ? byMachine.get(k).filter((o) => o.id !== r.id && Math.abs(num(o.created_at) - num(r.created_at)) <= REPEAT_MS).length : 0;
    const info = machineInfo(r);
    const spares = spareBy.get(r.id) || [];
    const visits = visitBy.get(r.id) || [];
    const review = reviewBy.get(r.id) || null;
    const comms = commBy.get(r.id) || [];
    const open = OPEN.includes(r.status);
    const report = hasReport(r);
    const visitDate = r.visit_scheduled_date || (visits.find((v) => !['completed', 'cancelled'].includes(v.status)) || {}).scheduled_date || null;
    const awaitingReport = open && (r.status === 'in_progress' || !!r.visit_started_at || (visitDate && visitDate < t && r.status === 'visit_scheduled')) && !report;
    const reviewState = !report && r.status !== 'resolved' ? 'none' : review ? review.status : (r.status === 'resolved' || r.status === 'closed' ? 'submitted' : (report ? 'draft' : 'none'));
    const awaitingReview = rules.report_review_required && r.status === 'resolved' && reviewState !== 'approved';
    const awaitingConfirm = r.status === 'resolved' && (!rules.report_review_required || reviewState === 'approved');
    const pendingFollow = comms.filter((c) => c.next_followup_date && !c.followup_done_at).sort((a, b) => String(a.next_followup_date).localeCompare(String(b.next_followup_date)));
    const fb = feedback.get(r.id);
    const dl = policy.deadlines(r, now, pr); const late = dl.filter((d) => d.overdue);
    const calls = callBy.get(r.id) || []; const callbacks = calls.filter((c) => c.callback_at && !c.callback_done_at);
    const ests = estBy.get(r.id) || []; const clears = clearBy.get(r.id) || []; const closing = closeBy.get(r.id) || null;
    let needs = []; try { needs = r.needs_check ? JSON.parse(r.needs_check) : []; } catch (_) { needs = []; }
    const answerRow = closing && num(closing.created_at) >= num(r.reopened_at) ? closing : null;
    const rating = (fb && fb.status === 'submitted' ? Number(fb.rating) : null) || (answerRow && Number(answerRow.feedback_rating)) || null;
    const unhappy = r.status !== 'closed' && ((rating && rating <= pr.negative_rating_max) || (answerRow && ['not_satisfied', 'partly'].includes(answerRow.status)));
    return {
      id: r.id, customer: r.company || r.name, contact: r.name, phone: r.phone || null, email: r.email || null, city: r.city || null, state: r.state || null, branch: r.branch || null,
      product: r.product || null, serial: r.machine_serial_number || null, machine: info.machine, warranty: info.warranty, amc: info.amc,
      category: r.complaint_category || null, complaint: txt(r.complaint, 400), source: r.source || null,
      priority: r.priority, priority_label: priorityLabel(rules, r.priority), status: r.status,
      engineer_id: r.owner_id || null, engineer: r.owner_id ? nm.get(Number(r.owner_id)) || 'Unknown user' : null,
      logged_by: r.logged_by || null, logged_by_name: nm.get(Number(r.logged_by)) || null,
      created_at: r.created_at, assigned_at: r.assigned_at || null, visit_date: visitDate, visit_started_at: r.visit_started_at || null,
      resolved_at: r.resolved_at || null, closed_at: r.closed_at || null, forwarded_at: r.forwarded_at || null, verified_at: r.verified_at || null,
      age_hours: Math.max(0, Math.round((now - num(r.created_at)) / 3600000)),
      sla_due_at: r.sla_due_at || null, sla_overdue: open && r.sla_due_at && r.sla_due_at < now,
      visit_overdue: open && !!visitDate && visitDate < t && !r.visit_started_at && r.status !== 'in_progress',
      unassigned_reason: !r.owner_id ? (r.assignment_failure_reason || null) : null,
      repeat_count: repeats, disputed: reopened.has(r.id) && r.status !== 'closed',
      has_report: report, awaiting_report: awaitingReport, review: reviewState, review_note: review ? review.note : null,
      awaiting_review: awaitingReview, awaiting_confirmation: awaitingConfirm,
      spares_pending: spares.filter((s) => ['pending', 'approved'].includes(s.status)).length, spares_total: spares.length,
      amc_related: !!info.amc || visits.some((v) => v.amc_id),
      escalations_open: (escBy.get(r.id) || []).filter((e) => e.status === 'open').length,
      // A confirmation counts for the date the customer agreed; when the booking moved to another day the customer is asked again.
      visit_confirmation: (() => { const c = confBy.get(r.id); if (!c || num(c.created_at) < num(r.reopened_at)) return null; const date = c.confirmed_date || c.proposed_date; const moved = c.status === 'confirmed' && c.confirmed_date && visitDate && c.confirmed_date !== visitDate; return { status: moved ? 'changed' : c.status, date }; })(),
      last_comm_at: comms.length ? num(comms[comms.length - 1].contact_at) : null, next_followup: pendingFollow[0] ? pendingFollow[0].next_followup_date : null,
      feedback: fb && fb.status === 'submitted' ? { rating: fb.rating, comment: fb.comment } : null,
      response_hours: r.assigned_at && r.visit_started_at ? Math.round(((num(r.visit_started_at) - num(r.assigned_at)) / 3600000) * 10) / 10 : null,
      coverage: info.coverage.key, coverage_label: info.coverage.label, coverage_reason: info.coverage.reason, coverage_checked: info.coverage.checked, other_amc: info.other_amc,
      needs_check: needs, address: r.address || null, pincode: r.pincode || null, installation_date: r.installation_date || (info.machine && info.machine.installed) || null, preferred_language: r.preferred_language || null,
      original_source: r.original_source || r.source || null, duplicate_of: r.duplicate_of || null, duplicate_kind: r.duplicate_kind || null, duplicate_open: !!(r.duplicate_of && !r.duplicate_decision && r.duplicate_kind !== 'repeat'), duplicate_decision: r.duplicate_decision || null, order_id: (info.machine && info.machine.order_id) || null, lead_id: r.lead_id || null,
      deadlines: dl, late: late.map((d) => d.key), next_deadline: dl.filter((d) => !d.done && d.due).sort((a, b) => a.due - b.due)[0] || null,
      first_response_at: r.first_response_at || null, first_response_waiting: open && !!r.deadline_tracked && !r.first_response_at,
      calls: calls.length, failed_calls: (() => { let k = 0; for (let i = calls.length - 1; i >= 0 && !calls[i].reached; i -= 1) k += 1; return k; })(), last_call: calls.length ? { outcome: calls[calls.length - 1].outcome, at: calls[calls.length - 1].created_at } : null,
      callback_at: callbacks.length ? Math.min(...callbacks.map((c) => num(c.callback_at))) : null,
      estimate_pending: ests.some((e) => e.status === 'pending_approval'), estimates_accepted: ests.filter((e) => e.status === 'accepted').length, estimate_with_customer: ests.some((e) => ['approved', 'sent'].includes(e.status)), advance_pending: open && info.coverage.key !== 'warranty' && pr.payment_check !== 'off' && clears.some((c) => c.status !== 'cleared' && c.payment_terms === 'advance'), settlement: require('./service-support').settlementOf(clears),
      reopened: num(r.reopen_count) > 0 && r.status !== 'closed', reopen_count: num(r.reopen_count), reopened_at: r.reopened_at || null, reopen_request: reopenReq.get(r.id) ? { id: reopenReq.get(r.id).id, reason: reopenReq.get(r.id).reason, at: reopenReq.get(r.id).created_at, decider: reopenReq.get(r.id).asker_tier === 'service_manager' ? 'Super Admin' : 'Service Manager' } : null,
      rating, unhappy: !!unhappy, recommended_engineer_id: r.recommended_engineer_id || null, recommended_engineer: r.recommended_engineer_id ? nm.get(Number(r.recommended_engineer_id)) || null : null,
      resolution_hours: r.resolved_at ? Math.round(((num(r.resolved_at) - num(r.created_at)) / 3600000) * 10) / 10 : null,
      delayed: open && ((r.sla_due_at && r.sla_due_at < now) || (!!visitDate && visitDate < t && !r.visit_started_at) || (!r.owner_id && now - num(r.created_at) > 24 * 3600000)),
      open, location_pending: open && !r.state, location_claim: claimOf(r, nm, now, pr), location_verified_at: r.location_verified_at || null,
      charges_accepted_at: r.charges_accepted_at || null, coverage_proposed: !!info.coverage.proposed,
    };
  }).map((x, i) => (locationOnly(rows[i], user) ? locationView(x) : x));
}
/* 21 Dec 2026 (owner decision B): a complaint whose state is not known yet sits in a shared Location verification queue. A
   coordinator of another state sees only what is needed to find the location, takes the check (one at a time), and after
   the state is saved the complaint belongs to that state's coordinators only. */
function locationOnly(r, user) {
  return !!r && !String(r.state || '').trim() && !!user && user.tier === 'support' && user.access_scope !== 'all_india' && !!user.state && Number(r.logged_by) !== Number(user.id);
}
function claimOf(r, nm, now, pr) {
  if (!r.location_claim_by || String(r.state || '').trim()) return null;
  const until = num(r.location_claim_at) + num(pr.location_claim_minutes || 30) * 60000;
  return until > now ? { by: Number(r.location_claim_by), by_name: nm.get(Number(r.location_claim_by)) || null, at: num(r.location_claim_at), until } : null;
}
const LOCATION_KEEP = ['id', 'source', 'created_at', 'customer', 'contact', 'phone', 'city', 'pincode', 'address', 'priority', 'priority_label', 'status', 'open',
  'needs_check', 'location_pending', 'location_claim', 'first_response_at', 'first_response_waiting', 'deadline_tracked', 'callback_at', 'calls', 'failed_calls', 'last_call'];
function locationView(x) {
  const o = { state: null, branch: null };
  LOCATION_KEEP.forEach((k) => { if (k in x) o[k] = x[k]; });
  return { ...o, limited: true, complaint: null, product: null, serial: null, machine: null, category: null, coverage: 'unknown', coverage_label: null, coverage_reason: null,
    deadlines: (x.deadlines || []).filter((d) => d.key === 'first_response'), late: (x.late || []).filter((k) => k === 'first_response'), next_deadline: null,
    engineer_id: null, engineer: null, verified_at: null, duplicate_of: null, duplicate_open: false, reopen_request: null, reopened: false, unhappy: false, awaiting_confirmation: false,
    awaiting_report: false, awaiting_review: false, has_report: false, spares_pending: 0, escalations_open: 0, repeat_count: 0, estimate_pending: false, estimate_with_customer: false,
    advance_pending: false, visit_date: null, visit_confirmation: null, visit_overdue: false, delayed: false, email: null };
}
function applyTicketFilters(rows, q = {}) {
  let out = rows;
  if (q.state) out = out.filter((r) => same(r.state, q.state));
  if (q.branch) out = out.filter((r) => same(r.branch, q.branch));
  if (q.engineer_id) out = out.filter((r) => String(r.engineer_id) === String(q.engineer_id));
  if (q.category) out = out.filter((r) => same(r.product, q.category) || same(r.category, q.category) || (r.machine && same(r.machine.category, q.category)));
  if (q.priority) out = out.filter((r) => r.priority === q.priority);
  if (q.status) out = out.filter((r) => r.status === q.status);
  if (q.customer) { const s = String(q.customer).toLowerCase(); out = out.filter((r) => [r.customer, r.contact, r.phone].some((v) => String(v || '').toLowerCase().includes(s))); }
  if (q.search) { const s = String(q.search).trim().toLowerCase(); out = out.filter((r) => [r.id, r.customer, r.contact, r.phone, r.city, r.product, r.serial, r.complaint, r.engineer, r.order_id, r.lead_id, r.amc && r.amc.id, r.machine && r.machine.model, r.machine && r.machine.id].some((v) => String(v || '').toLowerCase().includes(s))); }
  return out;
}
function filterOptions(rows, engineers) {
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort();
  return { states: uniq(rows.map((r) => r.state)), branches: uniq(rows.map((r) => r.branch)), categories: uniq(rows.map((r) => r.product)), engineers: engineers.map((u) => ({ id: u.id, name: u.name })) };
}
/** opts.location: the caller works only on the location (location check, call, location fields). */
function ticketFor(user, id, opts = {}) {
  const { complaintVisible } = require('../routes/service-complaints');
  const r = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(String(id || ''));
  if (!r || !complaintVisible(r, user, { location: true })) fail(404, 'Ticket not found in your area');
  if (locationOnly(r, user) && !opts.location) fail(403, 'Find the location first. Until the state is known you see only what is needed to find it.', { code: 'LOCATION_FIRST' });
  return r;
}

/* ------------------------------------------------------------------ communication log (append-only) */
const CHANNELS = { call: 'Phone call', whatsapp: 'WhatsApp', email: 'E-mail', visit: 'In person / visit', sms: 'SMS', portal: 'Portal / website', internal: 'Internal remark', other: 'Other' };
const COMM_KINDS = { communication: 'Customer communication', clarification: 'Complaint clarification', visit_confirmation: 'Visit confirmation', followup: 'Follow-up', renewal: 'Renewal discussion', feedback: 'Customer feedback', internal: 'Internal remark', update_request: 'Update requested' };
function entityCheck(user, type, id) {
  if (type === 'ticket') { const t = ticketFor(user, id); return { ticket_id: t.id, state: t.state, lead_id: t.lead_id }; }
  if (type === 'amc') {
    const a = db.prepare('SELECT * FROM amc WHERE id = ?').get(String(id || ''));
    if (!a || !require('../routes/amc').amcVisible(a, user)) fail(404, 'AMC contract not found in your area');
    return { amc_id: a.id, lead_id: a.lead_id };
  }
  if (type === 'visit') {
    const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(String(id || ''));
    if (!v) fail(404, 'Visit not found');
    const ok = v.service_complaint_id ? (() => { try { ticketFor(user, v.service_complaint_id); return true; } catch (_) { return false; } })() : require('../routes/amc').visitVisible(v, user);
    if (!ok) fail(404, 'Visit not found in your area');
    return { visit_id: v.id, ticket_id: v.service_complaint_id || null, amc_id: v.amc_id || null, lead_id: v.lead_id };
  }
  fail(400, 'Unknown record type');
  return null;
}
function addComm(user, body = {}) {
  ensureSchema();
  if (!(can(user, 'service_tickets', 'V') || can(user, 'amc_management', 'V'))) fail(403, 'Recording communication needs the service tickets or AMC right');
  const type = String(body.entity_type || ''); const id = txt(body.entity_id, 40);
  const ref = entityCheck(user, type, id);
  const channel = CHANNELS[body.channel] ? body.channel : null;
  if (!channel) fail(400, 'Choose the channel');
  const kind = COMM_KINDS[body.kind] ? body.kind : (channel === 'internal' ? 'internal' : 'communication');
  const summary = txt(body.summary, 2000);
  if (summary.length < 3) fail(400, 'Write what was said or done');
  const next = body.next_followup_date ? String(body.next_followup_date).slice(0, 10) : null;
  if (next && !isDate(next)) fail(400, 'The next follow-up must be a date');
  if (next && next < today()) fail(400, 'The next follow-up cannot be in the past');
  const contactAt = body.contact_at ? Date.parse(body.contact_at) : Date.now();
  if (!Number.isFinite(contactAt) || contactAt > Date.now() + 5 * 60000) fail(400, 'The contact time cannot be in the future');
  const now = Date.now();
  const tx = db.transaction(() => {
    // A new follow-up on the same record closes the earlier open follow-ups (they were acted on now).
    if (body.close_open_followups !== false) db.prepare('UPDATE service_comms SET followup_done_at = ? WHERE entity_type = ? AND entity_id = ? AND next_followup_date IS NOT NULL AND followup_done_at IS NULL').run(now, type, id);
    return db.prepare(`INSERT INTO service_comms (entity_type, entity_id, ticket_id, amc_id, visit_id, channel, kind, direction, summary, customer_response, next_followup_date, contact_at, recorded_by, recorder_tier, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(type, id, ref.ticket_id || null, ref.amc_id || null, ref.visit_id || null, channel, kind, ['in', 'out'].includes(body.direction) ? body.direction : null,
      summary, txt(body.customer_response, 1000) || null, next, contactAt, user.id, user.tier || null, now).lastInsertRowid;
  });
  const cid = tx();
  if (type === 'ticket' && !['internal'].includes(channel) && kind !== 'internal' && body.direction !== 'in' && body.reached !== false) markFirstResponse(id, user.id, contactAt);
  audit(user.id, 'service_comm_recorded', `service_${type}`, id, { comm_id: cid, channel, kind, next_followup_date: next });
  return commsFor(user, type, id);
}
// The first time someone of the team really reached the customer about this ticket (an unanswered call does not count).
function markFirstResponse(ticketId, userId, at = Date.now()) {
  ensureSchema();
  db.prepare('UPDATE service_complaints SET first_response_at = ?, first_response_by = ? WHERE id = ? AND first_response_at IS NULL').run(at, userId || null, ticketId);
}
function commsFor(user, type, id) {
  ensureSchema();
  entityCheck(user, type, id);
  const nm = names();
  const rows = db.prepare('SELECT * FROM service_comms WHERE entity_type = ? AND entity_id = ? ORDER BY contact_at DESC, id DESC').all(type, id);
  // A ticket also shows the communication logged on its visits; a contract shows its visits' too.
  let extra = [];
  if (type === 'ticket') extra = db.prepare("SELECT * FROM service_comms WHERE entity_type = 'visit' AND ticket_id = ?").all(id);
  if (type === 'amc') extra = db.prepare("SELECT * FROM service_comms WHERE entity_type = 'visit' AND amc_id = ?").all(id);
  return [...rows, ...extra].sort((a, b) => num(b.contact_at) - num(a.contact_at)).map((c) => ({ ...c, channel_label: CHANNELS[c.channel] || c.channel, kind_label: COMM_KINDS[c.kind] || c.kind, recorded_by_name: nm.get(Number(c.recorded_by)) || null }));
}
// Open follow-ups the user may see (from the communication log), optionally for one entity type.
function openFollowups(user, type) {
  ensureSchema();
  const rows = db.prepare(`SELECT * FROM service_comms WHERE next_followup_date IS NOT NULL AND followup_done_at IS NULL ${type ? 'AND entity_type = ?' : ''} ORDER BY next_followup_date`).all(...(type ? [type] : []));
  const nm = names(); const t = today();
  return rows.filter((c) => { try { entityCheck(user, c.entity_type, c.entity_id); return true; } catch (_) { return false; } })
    .map((c) => ({ id: c.id, entity_type: c.entity_type, entity_id: c.entity_id, due: c.next_followup_date, overdue: c.next_followup_date < t, due_today: c.next_followup_date === t, summary: c.summary, kind: c.kind, recorded_by_name: nm.get(Number(c.recorded_by)) || null, at: c.contact_at }));
}
function closeFollowup(user, id, body = {}) {
  ensureSchema();
  const c = db.prepare('SELECT * FROM service_comms WHERE id = ?').get(Number(id));
  if (!c) fail(404, 'Follow-up not found');
  entityCheck(user, c.entity_type, c.entity_id);
  if (c.followup_done_at) return { ok: true, already: true };
  const note = txt(body.note, 1000);
  if (note.length < 3) fail(400, 'Write what was done for this follow-up');
  // The original entry is not changed except for its "done" mark; what was done is a new entry.
  db.prepare('UPDATE service_comms SET followup_done_at = ? WHERE id = ?').run(Date.now(), c.id);
  addComm(user, { entity_type: c.entity_type, entity_id: c.entity_id, channel: body.channel || 'call', kind: 'followup', summary: note, next_followup_date: body.next_followup_date || null, close_open_followups: false });
  return { ok: true };
}

/* ------------------------------------------------------------------ escalations */
const ESC_TARGETS = { service_manager: 'Service Manager', state_head: 'State Head', super_admin: 'Super Admin' };
function escalationTarget(user) {
  if (user.tier === 'service_manager') return db.prepare("SELECT 1 FROM users WHERE tier = 'state_head' AND is_active = 1 AND lower(trim(state)) = lower(trim(?))").get(user.state || '') ? 'state_head' : 'super_admin';
  if (['support', 'amc_coordinator', 'service_engineer'].includes(user.tier)) return 'service_manager';
  return 'super_admin';
}
function escalationReceivers(tier, state) {
  if (tier === 'service_manager') return managersFor(state);
  if (tier === 'state_head') { const ids = db.prepare("SELECT id, state FROM users WHERE is_active = 1 AND tier = 'state_head'").all().filter((u) => same(u.state, state)).map((u) => u.id); if (ids.length) return ids; }
  return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
}
function raiseEscalation(user, body = {}) {
  ensureSchema();
  const type = String(body.entity_type || ''); const id = txt(body.entity_id, 40);
  const ref = entityCheck(user, type, id);
  const reason = txt(body.reason, 2000);
  if (reason.length < 10) fail(400, 'Write the reason for the escalation (at least 10 characters)');
  const priority = ['normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const state = ref.ticket_id ? (db.prepare('SELECT state FROM service_complaints WHERE id = ?').get(ref.ticket_id) || {}).state : user.state;
  const target = escalationTarget(user);
  const to = escalationReceivers(target, state || user.state).filter((x) => Number(x) !== Number(user.id));
  const open = db.prepare("SELECT id FROM service_escalations WHERE entity_type = ? AND entity_id = ? AND raised_by = ? AND status = 'open'").get(type, id, user.id);
  if (open) fail(409, `You already have an open escalation on this record (${open.id})`);
  const last = db.prepare("SELECT id FROM service_escalations ORDER BY CAST(SUBSTR(id, 6) AS INTEGER) DESC LIMIT 1").get();
  const eid = `SESC-${String((last ? Number(last.id.slice(5)) : 0) + 1).padStart(4, '0')}`;
  db.prepare(`INSERT INTO service_escalations (id, entity_type, entity_id, raised_by, raiser_tier, target_tier, target_ids, reason, priority, status, state, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'open', ?, ?)`)
    .run(eid, type, id, user.id, user.tier || null, target, JSON.stringify(to), reason, priority, state || null, Date.now());
  audit(user.id, 'service_escalation_raised', `service_${type}`, id, { escalation_id: eid, target, priority, reason });
  ring(to, `esc:${eid}`, `${priority === 'urgent' ? 'URGENT ' : ''}Escalation ${eid}: ${type === 'ticket' ? 'ticket' : type === 'amc' ? 'AMC' : 'visit'} ${id}`, `${user.name || 'A colleague'}: ${reason.slice(0, 220)}`, ref.lead_id || null);
  return { ok: true, id: eid, target, target_label: ESC_TARGETS[target], sent_to: to.length };
}
function respondEscalation(user, id, body = {}) {
  ensureSchema();
  const e = db.prepare('SELECT * FROM service_escalations WHERE id = ?').get(String(id || ''));
  if (!e) fail(404, 'Escalation not found');
  const targets = (() => { try { return JSON.parse(e.target_ids || '[]').map(Number); } catch (_) { return []; } })();
  if (!isSA(user) && !targets.includes(Number(user.id))) fail(403, 'Only the person it was sent to (or the Super Admin) answers it');
  if (e.status !== 'open') fail(409, 'This escalation is already answered');
  const status = ['resolved', 'returned'].includes(body.status) ? body.status : null;
  if (!status) fail(400, 'Choose resolved or returned');
  const note = txt(body.note, 2000); if (note.length < 3) fail(400, 'Write the answer');
  db.prepare('UPDATE service_escalations SET status = ?, response = ?, responded_by = ?, responded_at = ? WHERE id = ?').run(status, note, user.id, Date.now(), e.id);
  audit(user.id, 'service_escalation_answered', `service_${e.entity_type}`, e.entity_id, { escalation_id: e.id, status, note });
  ring([e.raised_by], `escans:${e.id}`, `Escalation ${e.id} ${status === 'resolved' ? 'resolved' : 'returned'}`, note.slice(0, 240));
  return { ok: true };
}
function escalations(user, q = {}) {
  ensureSchema();
  const nm = names();
  const rows = db.prepare('SELECT * FROM service_escalations ORDER BY created_at DESC').all().filter((e) => {
    if (isSA(user)) return true;
    const targets = (() => { try { return JSON.parse(e.target_ids || '[]').map(Number); } catch (_) { return []; } })();
    if (Number(e.raised_by) === Number(user.id) || targets.includes(Number(user.id))) return true;
    try { entityCheck(user, e.entity_type, e.entity_id); return user.tier === 'service_manager'; } catch (_) { return false; }
  });
  const box = q.box || 'all';
  return rows.filter((e) => box === 'all' || (box === 'raised' ? Number(e.raised_by) === Number(user.id) : Number(e.raised_by) !== Number(user.id)))
    .filter((e) => !q.status || q.status === 'all' || e.status === q.status)
    .map((e) => ({ ...e, target_ids: undefined, target_label: ESC_TARGETS[e.target_tier] || e.target_tier, raised_by_name: nm.get(Number(e.raised_by)) || null, responded_by_name: nm.get(Number(e.responded_by)) || null,
      can_respond: e.status === 'open' && (isSA(user) || (() => { try { return JSON.parse(e.target_ids || '[]').map(Number).includes(Number(user.id)); } catch (_) { return false; } })()) }));
}

/* ------------------------------------------------------------------ visit confirmation */
const CONFIRM = { proposed: 'Date proposed', confirmed: 'Customer confirmed', reschedule_requested: 'Customer asked to reschedule', not_reachable: 'Customer not reachable', declined: 'Customer declined' };
function recordVisitConfirmation(user, body = {}) {
  ensureSchema();
  const status = CONFIRM[body.status] ? body.status : null;
  if (!status) fail(400, 'Choose the confirmation status');
  let ref;
  if (body.visit_id) ref = entityCheck(user, 'visit', body.visit_id);
  else if (body.ticket_id) ref = { ...entityCheck(user, 'ticket', body.ticket_id), visit_id: null };
  else fail(400, 'Choose the visit or the ticket');
  const proposed = body.proposed_date ? String(body.proposed_date).slice(0, 10) : null;
  const confirmed = body.confirmed_date ? String(body.confirmed_date).slice(0, 10) : null;
  if (status === 'proposed' || status === 'reschedule_requested') policy.visitDate(proposed, 'proposed date');
  if (status === 'confirmed') policy.visitDate(confirmed || proposed, 'confirmed date');
  const remarks = txt(body.remarks, 1000);
  if (status === 'reschedule_requested' && remarks.length < 3) fail(400, 'Write why the customer wants another date');
  db.prepare(`INSERT INTO service_visit_confirmations (visit_id, ticket_id, amc_id, status, proposed_date, confirmed_date, availability, address, remarks, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(ref.visit_id || null, ref.ticket_id || null, ref.amc_id || null, status, proposed, status === 'confirmed' ? (confirmed || proposed) : null, txt(body.availability, 300) || null, txt(body.address, 500) || null, remarks || null, user.id, Date.now());
  addComm(user, { entity_type: ref.visit_id ? 'visit' : 'ticket', entity_id: ref.visit_id || ref.ticket_id, channel: CHANNELS[body.channel] ? body.channel : 'call', kind: 'visit_confirmation', summary: `${CONFIRM[status]}${proposed ? ` · proposed ${proposed}` : ''}${confirmed ? ` · confirmed ${confirmed}` : ''}${remarks ? ` · ${remarks}` : ''}`, close_open_followups: false });
  audit(user.id, 'service_visit_confirmation', ref.visit_id ? 'service_visit' : 'service_complaint', ref.visit_id || ref.ticket_id, { status, proposed, confirmed, remarks });
  // The Service Manager hears about requests for another date and dates that clash with the engineer's booking.
  if (status === 'reschedule_requested' || (status === 'proposed' && body.conflict)) {
    const st = ref.ticket_id ? (db.prepare('SELECT state FROM service_complaints WHERE id = ?').get(ref.ticket_id) || {}).state : user.state;
    ring(managersFor(st || user.state), `resched:${ref.visit_id || ref.ticket_id}`, `Visit ${status === 'reschedule_requested' ? 'reschedule asked' : 'date conflict'}: ${ref.ticket_id || ref.visit_id}`, `${user.name || 'The coordinator'}: ${proposed ? `customer proposes ${proposed}. ` : ''}${remarks}`.slice(0, 240), ref.lead_id || null);
  }
  return { ok: true, status, date: status === 'confirmed' ? (confirmed || proposed) : proposed };
}

/* ------------------------------------------------------------------ report review (engineer report) */
// Called by the existing engineer routes when an engineer records / resubmits service work or resolves a ticket.
function onReportSubmitted(ticketId, userId) {
  try {
    ensureSchema();
    const t = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(ticketId);
    if (!t || !hasReport(t)) return;
    const last = db.prepare('SELECT MAX(version) v FROM service_report_revisions WHERE ticket_id = ?').get(ticketId).v || 0;
    const snap = { problem_cause: t.problem_cause, action_taken: t.action_taken, service_work_notes: t.service_work_notes, resolution_notes: t.resolution_notes, parts_used: t.parts_used, photo_path: t.photo_path };
    const prev = last ? db.prepare('SELECT snapshot FROM service_report_revisions WHERE ticket_id = ? AND version = ?').get(ticketId, last) : null;
    if (!prev || prev.snapshot !== JSON.stringify(snap)) db.prepare('INSERT INTO service_report_revisions (ticket_id, version, snapshot, submitted_by, created_at) VALUES (?,?,?,?,?)').run(ticketId, last + 1, JSON.stringify(snap), userId || null, Date.now());
    const rv = latestReview(ticketId);
    if (rv && rv.status === 'correction_requested') db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, created_at) VALUES (?, ?, 'submitted', 'Engineer resubmitted after the correction request', ?)").run(ticketId, last + 1, Date.now());
  } catch (_) { /* never block the engineer */ }
}
// May this user change the engineer's report fields? Only the assigned engineer; anyone else uses the correction workflow.
function reportEditAllowed(row, user) {
  if (!hasReport(row)) return true;
  if (user.tier === 'service_engineer' && Number(row.owner_id) === Number(user.id)) return true;
  return false;
}
function reviewReport(user, ticketId, body = {}) {
  ensureSchema();
  if (!(user.tier === 'service_manager' || isSA(user))) fail(403, 'Reports are reviewed by the Service Manager');
  if (!can(user, 'service_tickets', 'A')) fail(403, 'Reviewing reports needs the service tickets Approve right', { module: 'service_tickets' });
  const t = ticketFor(user, ticketId);
  if (!hasReport(t) && t.status !== 'resolved') fail(409, 'The engineer has not submitted a report yet');
  const action = String(body.action || '');
  const note = txt(body.note, 2000);
  const version = db.prepare('SELECT MAX(version) v FROM service_report_revisions WHERE ticket_id = ?').get(t.id).v || 1;
  if (action === 'approve') {
    if (Number(t.owner_id) === Number(user.id)) fail(403, 'You cannot approve a report you wrote');
    db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, decided_by, decided_at, created_at) VALUES (?, ?, 'approved', ?, ?, ?, ?)").run(t.id, version, note || null, user.id, Date.now(), Date.now());
    audit(user.id, 'service_report_approved', 'service_complaint', t.id, { version, note });
    if (t.status === 'resolved') ringOnce(coordinatorsFor(t.state), `confirm:${t.id}:v${version}`, `Customer confirmation needed: ${t.id}`, `The report on ${t.company || t.name} is approved. Record the customer's confirmation to close it.`, t.lead_id);
  } else if (action === 'correction') {
    if (note.length < 5) fail(400, 'Write what the engineer must correct');
    db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, decided_by, decided_at, created_at) VALUES (?, ?, 'correction_requested', ?, ?, ?, ?)").run(t.id, version, note, user.id, Date.now(), Date.now());
    audit(user.id, 'service_report_correction_requested', 'service_complaint', t.id, { version, note });
    if (t.owner_id) ring([t.owner_id], `corr:${t.id}`, `Correct your service report: ${t.id}`, note.slice(0, 240), t.lead_id);
  } else fail(400, 'Choose approve or correction');
  return { ok: true, review: latestReview(t.id) };
}
function reportDetail(user, ticketId) {
  ensureSchema();
  const t = ticketFor(user, ticketId);
  const nm = names();
  let files = []; try { files = db.prepare('SELECT id, kind, original_name, created_at FROM service_job_files WHERE complaint_id = ? ORDER BY created_at').all(t.id); } catch (_) { files = []; }
  let parts = []; try { parts = JSON.parse(t.parts_used || '[]'); } catch (_) { parts = []; }
  const visit = db.prepare("SELECT machine_condition, summary_notes, check_out_at FROM service_visits WHERE service_complaint_id = ? ORDER BY updated_at DESC LIMIT 1").get(t.id) || {};
  let fb = null; try { fb = db.prepare("SELECT rating, comment, status FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(t.id) || null; } catch (_) { fb = null; }
  const info = machineInfo(t);
  return {
    ticket: { id: t.id, customer: t.company || t.name, contact: t.name, phone: t.phone, city: t.city, state: t.state, status: t.status, complaint: t.complaint, engineer: nm.get(Number(t.owner_id)) || null, machine: info.machine, warranty: info.warranty, amc: info.amc },
    report: { diagnosis: t.problem_cause, work_performed: t.action_taken, notes: t.service_work_notes, resolution: t.resolution_notes, parts_used: parts, machine_condition: visit.machine_condition || null, further_action: t.follow_up_reason ? { date: t.follow_up_date, reason: t.follow_up_reason } : null, has_photo: !!t.photo_path, has_signature: !!t.customer_signature_path, files, customer_feedback: fb && fb.status === 'submitted' ? fb : null, engineer_remarks: visit.summary_notes || null },
    reviews: db.prepare('SELECT * FROM service_report_reviews WHERE ticket_id = ? ORDER BY id DESC').all(t.id).map((r) => ({ ...r, decided_by_name: nm.get(Number(r.decided_by)) || null })),
    revisions: db.prepare('SELECT id, version, snapshot, submitted_by, created_at FROM service_report_revisions WHERE ticket_id = ? ORDER BY version DESC').all(t.id).map((r) => ({ ...r, snapshot: JSON.parse(r.snapshot), submitted_by_name: nm.get(Number(r.submitted_by)) || null })),
  };
}
// Closure gate addition: when the rule is on, a resolved ticket closes only after its report is approved.
function closureBlocked(row) {
  try {
    ensureSchema();
    if (!getRules().report_review_required) return null;
    const rv = latestReview(row.id);
    if (rv && rv.status === 'approved') return null;
    return rv && rv.status === 'correction_requested' ? 'The Service Manager asked the engineer to correct the report; it must be resubmitted and approved before closing' : 'The engineer\'s report must be approved by the Service Manager before the ticket is closed';
  } catch (_) { return null; }
}

/* ------------------------------------------------------------------ spare parts (read model) */
const SPARE_STATUS = { submitted: 'Request submitted', under_review: 'Under review', available: 'Available', issued: 'Issued', partially_issued: 'Partially issued', purchase_required: 'Purchase required', rejected: 'Rejected' };
function spareRows(user, opts = {}) {
  const nm = names();
  const seeStock = can(user, 'purchase_inventory', 'V');
  const tickets = new Map((opts.tickets || ticketRows(user)).map((t) => [t.id, t]));
  const stateOk = (r) => { if (isSA(user) || user.access_scope === 'all_india') return true; const u = db.prepare('SELECT state FROM users WHERE id = ?').get(r.requested_by); return !!u && same(u.state, user.state); };
  return db.prepare(`SELECT r.*, p.name AS part_name, p.sku, p.stock_qty FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id ORDER BY r.created_at DESC`).all()
    .filter((r) => (r.service_complaint_id ? tickets.has(r.service_complaint_id) : stateOk(r)))
    .map((r) => {
      const t = r.service_complaint_id ? tickets.get(r.service_complaint_id) : null;
      const stock = num(r.stock_qty);
      let issued = 0; try { issued = num((db.prepare("SELECT COALESCE(SUM(-qty),0) q FROM inventory_movements WHERE ref_type = 'spare_request' AND ref_id = ?").get(r.id) || {}).q); } catch (_) { issued = 0; }
      const st = r.status === 'rejected' ? 'rejected' : r.status === 'dispatched' ? 'issued' : r.status === 'approved' ? (issued > 0 && issued < num(r.qty) ? 'partially_issued' : stock >= num(r.qty) ? 'available' : 'purchase_required')
        : (r.decided_by ? 'under_review' : 'submitted');
      return {
        id: r.id, ticket: r.service_complaint_id || null, visit: r.service_visit_id || null, customer: t ? t.customer : null, machine: t ? (t.machine ? `${t.machine.model || ''} ${t.machine.serial || ''}`.trim() : t.product) : null,
        part: r.part_name || r.part_id, code: r.sku || null, qty: num(r.qty), stock: seeStock ? stock : undefined, requested_at: r.created_at, requested_by: nm.get(Number(r.requested_by)) || null, requested_by_id: r.requested_by,
        urgency: t ? t.priority : 'normal', urgency_label: t ? t.priority_label : 'Normal', status: st, status_label: SPARE_STATUS[st], raw_status: r.status, notes: r.notes || null,
        billable: !!r.is_billable,
      };
    });
}

/* ------------------------------------------------------------------ reports helper */
function toCsv(columns, rows) { return `﻿${[columns.map(csvCell).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))].join('\r\n')}`; }

module.exports = {
  DAY, IST, OPEN, PRIORITY_KEYS, DEFAULT_RULES, CHANNELS, COMM_KINDS, CONFIRM, SPARE_STATUS, ESC_TARGETS,
  num, txt, fail, same, isSA, istDay, isDate, startOf, endOf, today, inList, list, can, audit, names,
  ensureSchema, getRules, saveRules, priorityLabel, range, engineersInScope, leaveToday, managersFor, coordinatorsFor,
  once, ring, ringOnce, machineInfo, ticketRows, applyTicketFilters, filterOptions, ticketFor, locationOnly, hasReport, latestReview, latestConfirmation,
  addComm, commsFor, markFirstResponse, openFollowups, closeFollowup, entityCheck, raiseEscalation, respondEscalation, escalations,
  recordVisitConfirmation, onReportSubmitted, reportEditAllowed, reviewReport, reportDetail, closureBlocked,
  spareRows, toCsv,
};
