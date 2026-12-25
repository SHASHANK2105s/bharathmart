'use strict';
/**
 * Exception escalation for Inside Sales (11 Dec 2026, owner-approved workflow correction 3).
 *
 * One engine for the unresolved exceptions of the Inside Sales workflow. It does not keep its own copy of the work: on
 * every sweep it reads the existing queues (details missing, held duplicates, location checks, failed captures,
 * unassigned enquiries, assignment exceptions, language handovers, first contact overdue, department routing), opens an
 * escalation for each item, and walks it through the Super Admin's rule:
 *
 *   opened  -> reminder to the responsible team (reminder_minutes before the resolution deadline)
 *           -> deadline passed: level 1 recipients -> level 2 after N more minutes -> level 3 ...
 *   resolved (item left its queue) -> escalation closed, history kept.
 *
 * Recipients: state-specific roles only receive their own state's items; an item with no known state goes to the
 * configured central role; a technical integration failure goes to the IT Admin (crm_admin). The Super Admin is only a
 * recipient where the rule names it (the highest level by default) or when nobody else exists.
 * Delivery reuses routes/notifications.js insertNotification; each person is told at most once per level (unique
 * event row + unique notification entity), so a 5-minute sweep never floods anyone.
 *
 * Level 1 of "details missing" and "first contact overdue" already exists (lead-details-intake -> State Head;
 * lead-first-contact-sla -> its recipients). When that existing alert has fired, this engine records level 1 as done by
 * it and does not send a second copy.
 */
const db = require('../db');

const KEY = 'inside_sales_exception_escalation';
const TYPES = {
  details_missing: 'Missing details',
  possible_duplicate: 'Possible duplicate',
  location_verification: 'Location verification',
  failed_capture: 'Failed capture',
  unassigned: 'Unassigned enquiry',
  assignment_exception: 'Assignment exception',
  language_handover: 'Language-barrier handover',
  first_contact_overdue: 'First contact overdue',
  department_routing: 'Department routing not resolved',
  number_to_verify: 'Wrong number to verify',
};
const STATE_ROLES = ['inside_sales', 'sales_manager', 'state_head', 'branch_head', 'service_manager', 'amc_coordinator'];
const NATIONAL_ROLES = ['sales_head', 'sales_director', 'crm_admin', 'super_admin'];
const ROLES = [...STATE_ROLES, ...NATIONAL_ROLES];
const ROLE_LABEL = { inside_sales: 'Inside Sales', sales_manager: 'Sales Manager', state_head: 'State Head', branch_head: 'Branch Head', service_manager: 'Service Manager',
  amc_coordinator: 'AMC Coordinator', sales_head: 'Sales Head', sales_director: 'Sales Director', crm_admin: 'IT Admin', super_admin: 'Super Admin' };
const L = (after_minutes, roles) => ({ after_minutes, roles });
const DEFAULT_RULES = Object.freeze({
  details_missing: { enabled: true, deadline_minutes: 240, reminder_minutes: 60, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
  possible_duplicate: { enabled: true, deadline_minutes: 120, reminder_minutes: 30, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
  location_verification: { enabled: true, deadline_minutes: 240, reminder_minutes: 60, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
  failed_capture: { enabled: true, deadline_minutes: 60, reminder_minutes: 15, levels: [L(0, ['state_head']), L(240, ['sales_head'])] },
  unassigned: { enabled: true, deadline_minutes: 60, reminder_minutes: 15, levels: [L(0, ['sales_manager', 'state_head']), L(240, ['sales_head']), L(1440, ['super_admin'])] },
  assignment_exception: { enabled: true, deadline_minutes: 240, reminder_minutes: 60, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
  language_handover: { enabled: true, deadline_minutes: 120, reminder_minutes: 30, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
  first_contact_overdue: { enabled: true, deadline_minutes: 0, reminder_minutes: 0, levels: [L(0, ['state_head']), L(240, ['sales_head'])] },
  department_routing: { enabled: true, deadline_minutes: 120, reminder_minutes: 30, levels: [L(0, ['state_head']), L(480, ['sales_head']), L(1440, ['super_admin'])] },
  // 11 Dec 2026: starts with the same values as location_verification (another contact-data check); Super Admin edits it.
  number_to_verify: { enabled: true, deadline_minutes: 240, reminder_minutes: 60, levels: [L(0, ['state_head']), L(480, ['sales_head'])] },
});
const DEFAULT = Object.freeze({ unknown_state_role: 'sales_head', technical_role: 'crm_admin', rules: DEFAULT_RULES });

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS exception_escalations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, exception_type TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
      lead_id TEXT, state TEXT, technical INTEGER NOT NULL DEFAULT 0, summary TEXT, opened_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL,
      level INTEGER NOT NULL DEFAULT 0, reminder_sent_at INTEGER, last_escalated_at INTEGER, manual INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')), resolved_at INTEGER, created_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_exception_escalations_open ON exception_escalations(exception_type, entity_id) WHERE status = 'open';
    CREATE INDEX IF NOT EXISTS idx_exception_escalations_status ON exception_escalations(status, exception_type);
    CREATE TABLE IF NOT EXISTS exception_escalation_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, escalation_id INTEGER NOT NULL REFERENCES exception_escalations(id),
      event TEXT NOT NULL, level INTEGER NOT NULL DEFAULT 0, recipient_id INTEGER, actor_id INTEGER, reason TEXT, delivery TEXT, created_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_exception_escalation_events ON exception_escalation_events(escalation_id, event, level, COALESCE(recipient_id, 0), COALESCE(actor_id, 0), created_at);
    CREATE INDEX IF NOT EXISTS idx_exception_escalation_events_esc ON exception_escalation_events(escalation_id, created_at);`);
  ready = true;
}

/* ------------------------------------------------------------------ configuration */
function normRule(raw, dflt) {
  const r = { ...dflt, ...(raw && typeof raw === 'object' ? raw : {}) };
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isInteger(x) && x >= lo && x <= hi ? x : d; };
  const levels = (Array.isArray(r.levels) ? r.levels : dflt.levels).slice(0, 3)
    .map((lv) => ({ after_minutes: n(lv && lv.after_minutes, 0, 43200, 0), roles: [...new Set((lv && Array.isArray(lv.roles) ? lv.roles : []).filter((x) => ROLES.includes(x)))] }))
    .filter((lv) => lv.roles.length).sort((a, b) => a.after_minutes - b.after_minutes);
  return { enabled: r.enabled !== false, deadline_minutes: n(r.deadline_minutes, 0, 43200, dflt.deadline_minutes), reminder_minutes: n(r.reminder_minutes, 0, 43200, dflt.reminder_minutes), levels: levels.length ? levels : dflt.levels };
}
function getConfig() {
  let raw = null;
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); raw = r ? JSON.parse(r.value) : null; } catch (_) { raw = null; }
  const rules = {};
  for (const t of Object.keys(TYPES)) rules[t] = normRule(raw && raw.rules && raw.rules[t], DEFAULT_RULES[t]);
  return {
    unknown_state_role: raw && NATIONAL_ROLES.includes(raw.unknown_state_role) ? raw.unknown_state_role : DEFAULT.unknown_state_role,
    technical_role: raw && NATIONAL_ROLES.includes(raw.technical_role) ? raw.technical_role : DEFAULT.technical_role,
    rules, types: TYPES, roles: ROLES.map((id) => ({ id, label: ROLE_LABEL[id], state_specific: STATE_ROLES.includes(id) })),
    // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-32): first-contact overdue is escalated by its own ladder
    // (services/lead-first-contact-sla.js); its rule here is never used, so it is not editable here.
    own_ladder: { first_contact_overdue: 'SLA, Reminders & Escalation (first-contact ladder)' },
  };
}
function validateConfig(input) {
  if (!input || typeof input !== 'object' || !input.rules || typeof input.rules !== 'object') return 'Submit the escalation rules.';
  if (input.unknown_state_role && !NATIONAL_ROLES.includes(input.unknown_state_role)) return 'The central recipient must be a company-wide role.';
  if (input.technical_role && !NATIONAL_ROLES.includes(input.technical_role)) return 'The technical recipient must be a company-wide role.';
  for (const [t, r] of Object.entries(input.rules)) {
    if (!TYPES[t]) return `Unknown exception type: ${t}`;
    if (t === 'first_contact_overdue') {
      if (JSON.stringify(normRule(r, DEFAULT_RULES[t])) !== JSON.stringify(getConfig().rules[t])) return 'First contact overdue is escalated by the first-contact ladder. Change it in SLA, Reminders & Escalation.';
      continue;
    }
    if (typeof r.enabled !== 'boolean') return `${TYPES[t]}: choose on or off.`;
    for (const k of ['deadline_minutes', 'reminder_minutes']) if (!Number.isInteger(Number(r[k])) || Number(r[k]) < 0 || Number(r[k]) > 43200) return `${TYPES[t]}: times must be whole minutes from 0 to 43200.`;
    if (Number(r.reminder_minutes) > 0 && Number(r.reminder_minutes) > Number(r.deadline_minutes) && Number(r.deadline_minutes) > 0) return `${TYPES[t]}: the reminder must come before the deadline.`;
    if (!Array.isArray(r.levels) || !r.levels.length || r.levels.length > 3) return `${TYPES[t]}: give 1 to 3 escalation levels.`;
    let prev = -1;
    for (const lv of r.levels) {
      if (!Array.isArray(lv.roles) || !lv.roles.length || lv.roles.some((x) => !ROLES.includes(x))) return `${TYPES[t]}: every level needs at least one valid recipient role.`;
      const a = Number(lv.after_minutes); if (!Number.isInteger(a) || a < 0 || a > 43200 || a <= prev) return `${TYPES[t]}: each level must come later than the one before.`;
      prev = a;
    }
  }
  return null;
}
function saveConfig(input, actorId) {
  const error = validateConfig(input); if (error) return { status: 400, error };
  const previous = getConfig();
  const merged = { ...previous.rules };
  for (const [t, r] of Object.entries(input.rules)) merged[t] = normRule(r, DEFAULT_RULES[t]);
  const value = { unknown_state_role: input.unknown_state_role || previous.unknown_state_role, technical_role: input.technical_role || previous.technical_role, rules: merged };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(KEY, JSON.stringify(value), actorId, Date.now());
  const strip = (c) => ({ unknown_state_role: c.unknown_state_role, technical_role: c.technical_role, rules: c.rules });
  require('../routes/audit-log').audit(actorId, 'inside_sales_escalation_config_changed', 'app_settings', KEY, { previous: strip(previous), new: strip(getConfig()) });
  return { status: 200, config: getConfig() };
}

/* ------------------------------------------------------------------ the open exceptions, read from the existing queues */
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const leadCols = () => new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
const OPEN_LEAD = "COALESCE(l.status,'new') NOT IN ('won','lost','closed','converted')";
const parse = (s) => { try { return JSON.parse(s || '{}'); } catch (_) { return {}; } };
const TECHNICAL = /timeout|timed out|econn|enotfound|http \d{3}|status \d{3}|exception|internal server error|parse|unreadable|credential|token|signature|certificate|mailbox/i;

function detect(now = Date.now()) {
  try { require('./intake-workflow').ensureSchema(); } catch (_) {}
  const cols = leadCols(); const out = [];
  const push = (type, entity_type, entity_id, lead_id, state, since, summary, extra = {}) => out.push({ type, entity_type, entity_id: String(entity_id), lead_id: lead_id || null, state: state || null, since: Number(since) || now, summary, technical: 0, ...extra });
  if (cols.has('details_missing')) {
    db.prepare(`SELECT l.id, l.state, l.created_at, l.name, l.company, l.details_escalated_to FROM leads l WHERE COALESCE(l.details_missing,0) = 1 AND ${OPEN_LEAD}`).all()
      .forEach((l) => push('details_missing', 'lead', l.id, l.id, l.state, l.created_at, `${l.id} ${l.company || l.name || ''}: product or city missing`, { existing_level1: !!l.details_escalated_to }));
  }
  if (cols.has('duplicate_hold')) {
    db.prepare(`SELECT l.id, l.state, l.created_at, l.duplicate_of FROM leads l WHERE COALESCE(l.duplicate_hold,0) = 1 AND ${OPEN_LEAD}`).all()
      .forEach((l) => push('possible_duplicate', 'lead', l.id, l.id, l.state, l.created_at, `${l.id}: possible duplicate of ${l.duplicate_of || 'an open enquiry'}, not assigned`));
  }
  if (has('lead_location_verifications')) {
    db.prepare(`SELECT v.id, v.lead_id, v.created_at, COALESCE(l.state, v.original_state) AS state FROM lead_location_verifications v JOIN leads l ON l.id = v.lead_id WHERE v.status IN ('pending', 'follow_up_requested') AND ${OPEN_LEAD}`).all() // 23 Dec 2026 (DEF-IS-11): a follow-up request is still unresolved
      .forEach((v) => push('location_verification', 'location_verification', v.id, v.lead_id, v.state, v.created_at, `${v.lead_id}: city or state to verify`));
  }
  if (has('enquiry_capture_failures')) {
    const canon = (s) => { try { return require('../routes/settings').canonicalState(s) || null; } catch (_) { return null; } };
    db.prepare("SELECT id, source, payload_json, failure_reason, created_at FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying')").all().forEach((f) => {
      const p = parse(f.payload_json);
      const technical = p.parse_failed || TECHNICAL.test(String(f.failure_reason || '')) ? 1 : 0;
      push('failed_capture', 'capture_failure', f.id, null, canon(p.state || p.customer_state || p.region || p.province), f.created_at, `Failed ${f.source || ''} capture #${f.id}: ${String(f.failure_reason || '').slice(0, 120)}`, { technical });
    });
  }
  {
    const block = cols.has('duplicate_hold') ? "AND COALESCE(l.duplicate_hold,0) = 0 AND COALESCE(l.request_type,'sales') = 'sales'" : '';
    const det = cols.has('details_missing') ? 'AND COALESCE(l.details_missing,0) = 0' : '';
    db.prepare(`SELECT l.id, l.state, l.created_at, l.assignment_failure_reason FROM leads l WHERE l.owner_id IS NULL AND LOWER(COALESCE(l.status,'new')) = 'new' ${det} ${block}`).all()
      .forEach((l) => push('unassigned', 'lead', l.id, l.id, l.state, l.created_at, `${l.id}: waiting for an engineer${l.assignment_failure_reason ? ` (${l.assignment_failure_reason.slice(0, 100)})` : ''}`));
  }
  if (has('lead_assignment_exceptions')) {
    db.prepare(`SELECT x.id, x.lead_id, x.new_state, x.created_at FROM lead_assignment_exceptions x JOIN leads l ON l.id = x.lead_id WHERE x.status = 'open' AND ${OPEN_LEAD}`).all()
      .forEach((x) => push('assignment_exception', 'assignment_exception', x.id, x.lead_id, x.new_state, x.created_at, `${x.lead_id}: owner may not cover the corrected location`));
  }
  // Wrong number to verify (11 Dec 2026): open enquiries whose number a Sales Engineer marked wrong.
  db.prepare(`SELECT l.id, l.state, COALESCE(l.disposition_updated_at, l.created_at) AS since FROM leads l WHERE l.disposition = 'wrong_number' AND ${OPEN_LEAD}`).all()
    .forEach((l) => push('number_to_verify', 'lead', l.id, l.id, l.state, l.since, `${l.id}: phone number to verify`));
  if (has('lead_language_handoffs')) {
    db.prepare(`SELECT h.id, h.lead_id, h.language, h.requested_at, l.state FROM lead_language_handoffs h JOIN leads l ON l.id = h.lead_id WHERE h.status = 'pending' AND ${OPEN_LEAD}`).all()
      .forEach((h) => push('language_handover', 'language_handoff', h.id, h.lead_id, h.state, h.requested_at, `${h.lead_id}: no available ${h.language} speaker`));
  }
  {
    const breached = has('lead_first_contact_sla_events') ? new Set(db.prepare("SELECT DISTINCT lead_id FROM lead_first_contact_sla_events WHERE event_type = 'overdue' AND recipient_id != owner_id").all().map((r) => r.lead_id)) : new Set();
    db.prepare(`SELECT l.id, l.state, l.sla_deadline, l.owner_id FROM leads l WHERE l.owner_id IS NOT NULL AND l.first_contacted_at IS NULL AND l.disposition IS NULL
      AND l.sla_deadline IS NOT NULL AND l.sla_deadline < ? AND LOWER(COALESCE(l.status,'new')) IN ('new','assigned')`).all(now)
      .forEach((l) => push('first_contact_overdue', 'lead', l.id, l.id, l.state, l.sla_deadline, `${l.id}: the Sales Engineer has not contacted the customer`, { existing_level1: breached.has(l.id) }));
    // 13 Dec 2026: an unanswered call does not end the first-contact deadline, so overdue deadline cycles are listed too.
    if (has('lead_first_contact_sla_cycles')) {
      const listed = new Set(out.filter((x) => x.type === 'first_contact_overdue').map((x) => x.entity_id));
      db.prepare(`SELECT l.id, l.state, c.deadline_at FROM lead_first_contact_sla_cycles c JOIN leads l ON l.id = c.lead_id AND l.owner_id = c.owner_id AND l.assigned_at = c.assigned_at
        WHERE c.status = 'overdue' AND COALESCE(l.disposition,'') <> 'wrong_number' AND LOWER(COALESCE(l.status,'new')) NOT IN ('won','lost')`).all()
        .forEach((l) => { if (!listed.has(String(l.id))) push('first_contact_overdue', 'lead', l.id, l.id, l.state, l.deadline_at, `${l.id}: the Sales Engineer has not reached the customer`, { existing_level1: true }); });
    }
  }
  if (cols.has('request_type')) {
    db.prepare(`SELECT l.id, l.state, l.created_at, l.routing_note FROM leads l WHERE l.request_type = 'review' AND ${OPEN_LEAD}`).all()
      .forEach((l) => push('department_routing', 'lead', l.id, l.id, l.state, l.created_at, `${l.id}: request type to confirm (${String(l.routing_note || '').slice(0, 80)})`));
    const contracted = has('amc') ? new Set(db.prepare('SELECT lead_id FROM amc').all().map((r) => r.lead_id)) : new Set();
    db.prepare(`SELECT l.id, l.state, l.created_at FROM leads l WHERE l.request_type = 'amc' AND ${OPEN_LEAD}`).all()
      .filter((l) => !contracted.has(l.id))
      .forEach((l) => push('department_routing', 'lead', `amc:${l.id}`, l.id, l.state, l.created_at, `${l.id}: AMC request not yet handled by the AMC desk`));
    if (has('service_complaints')) {
      db.prepare(`SELECT c.id, c.state, c.created_at, c.lead_id FROM service_complaints c WHERE c.owner_id IS NULL AND COALESCE(c.status,'') NOT IN ('resolved','closed','cancelled')
        AND c.id IN (SELECT routed_ref FROM leads WHERE request_type = 'service' AND routed_ref IS NOT NULL
          UNION SELECT entity_id FROM audit_logs WHERE action = 'request_routed_service')`).all()
        .forEach((c) => push('department_routing', 'service_complaint', `svc:${c.id}`, c.lead_id, c.state, c.created_at, `${c.id}: service request not yet assigned on the Service Desk`));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ recipients */
function usersOf(role, state) {
  if (STATE_ROLES.includes(role)) {
    return db.prepare('SELECT id FROM users WHERE tier = ? AND is_active = 1 AND lower(trim(COALESCE(state,\'\'))) = lower(trim(?))').all(role, String(state || '')).map((u) => u.id);
  }
  return db.prepare('SELECT id FROM users WHERE tier = ? AND is_active = 1').all(role).map((u) => u.id);
}
function recipientsFor(esc, roles, cfg) {
  const ids = new Set(); let route = 'state';
  if (esc.technical) {
    route = 'technical';
    usersOf(cfg.technical_role).forEach((id) => ids.add(id));
    roles.filter((r) => NATIONAL_ROLES.includes(r) && r !== 'crm_admin').forEach((r) => usersOf(r).forEach((id) => ids.add(id)));
  } else if (!esc.state) {
    route = 'central';
    usersOf(cfg.unknown_state_role).forEach((id) => ids.add(id));
    roles.filter((r) => NATIONAL_ROLES.includes(r)).forEach((r) => usersOf(r).forEach((id) => ids.add(id)));
  } else {
    roles.forEach((r) => usersOf(r, esc.state).forEach((id) => ids.add(id)));
  }
  if (!ids.size) { route = `${route}_fallback`; usersOf('super_admin').forEach((id) => ids.add(id)); }
  return { ids: [...ids], route };
}
// 17 Dec 2026 (Inside Sales end-to-end check): service and AMC requests belong to the Support / AMC Coordinator panels
// (12 Dec), so their "not yet handled" reminders and alerts go to that coordinator, not to Inside Sales, who cannot see them.
function coordinatorTeam(esc) {
  const id = String(esc.entity_id || '');
  const tier = id.startsWith('svc:') ? 'support' : id.startsWith('amc:') ? 'amc_coordinator' : null;
  if (!tier) return null;
  const inState = esc.state ? db.prepare("SELECT id FROM users WHERE tier = ? AND is_active = 1 AND lower(trim(COALESCE(state,''))) = lower(trim(?))").all(tier, String(esc.state)).map((u) => u.id) : [];
  if (inState.length) return inState;
  const national = db.prepare("SELECT id FROM users WHERE tier = ? AND is_active = 1 AND access_scope = 'all_india'").all(tier).map((u) => u.id);
  if (national.length) return national;
  return db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
}
const shownId = (esc) => esc.lead_id || String(esc.entity_id || '').replace(/^(svc|amc):/, '');
function teamFor(esc) {
  const coordinators = coordinatorTeam(esc); if (coordinators) return coordinators;
  // Reminder: the team that resolves the exception (Inside Sales of the state; every Inside Sales user for unknown state).
  let ids = esc.state ? usersOf('inside_sales', esc.state) : [];
  if (!ids.length) ids = db.prepare("SELECT id FROM users WHERE tier = 'inside_sales' AND is_active = 1").all().map((u) => u.id);
  return ids;
}

/* ------------------------------------------------------------------ Inside Sales desk alerts (13 Dec 2026) */
// The owner's Notifications brief: Inside Sales sees validation exceptions, failed captures, assignment / language
// failures and unresolved escalations in its bell without looking for them. One notice per exception per person (the
// entity id is unique), never for routine successful assignments, and the Super Admin can switch the type off.
const DESK_ALERT_TYPES = new Set(['details_missing', 'possible_duplicate', 'location_verification', 'failed_capture', 'unassigned', 'assignment_exception', 'language_handover', 'number_to_verify', 'department_routing']);
function alertDesk(esc, kind) {
  try {
    const { insertNotification } = require('../routes/notifications');
    const label = TYPES[esc.exception_type] || esc.exception_type;
    const type = kind === 'unresolved' ? 'is_escalation_unresolved' : 'is_exception_alert';
    teamFor(esc).forEach((uid) => insertNotification(type, 0, { entity_id: `is-exc:${esc.id}:${esc.exception_type}:${kind}:${uid}`, lead_id: esc.lead_id || null, user_id: uid,
      title: kind === 'unresolved' ? `Still unresolved at the top level: ${label}` : `${label}: ${shownId(esc)}`,
      message: `${esc.summary}.${kind === 'unresolved' ? ' It has reached the final escalation level.' : ' Open the queue to resolve it.'}` }));
  } catch (_) { /* a desk alert must never stop the sweep */ }
}

/* ------------------------------------------------------------------ delivery (deduplicated) */
function deliver(esc, event, level, ids, title, message, actorId = null, reason = null) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let sent = 0;
  for (const uid of ids) {
    const seen = db.prepare('SELECT 1 FROM exception_escalation_events WHERE escalation_id = ? AND event = ? AND level = ? AND recipient_id = ?').get(esc.id, event, level, uid);
    if (seen && event !== 'manual') continue;
    let ok = false;
    try { ok = insertNotification(event === 'reminder' ? 'exception_reminder' : 'exception_escalated', 0, { entity_id: `exc:${esc.id}:${event}:${level}:${uid}${event === 'manual' ? `:${now}` : ''}`, lead_id: esc.lead_id || null, user_id: uid, title, message }); } catch (_) { ok = false; }
    db.prepare('INSERT INTO exception_escalation_events (escalation_id, event, level, recipient_id, actor_id, reason, delivery, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(esc.id, event, level, uid, actorId, reason, ok ? 'in_app' : 'not_sent', now);
    sent += 1;
  }
  return sent;
}

/* ------------------------------------------------------------------ sweep */
function runSweep(now = Date.now()) {
  ensureSchema();
  const cfg = getConfig();
  const items = detect(now);
  const seen = new Set();
  const out = { open: 0, opened: 0, reminders: 0, escalated: 0, resolved: 0 };
  const audit = require('../routes/audit-log').audit;
  for (const it of items) {
    const rule = cfg.rules[it.type];
    if (!rule || !rule.enabled) continue;
    const key = `${it.type}|${it.entity_id}`; if (seen.has(key)) continue; seen.add(key);
    let esc = db.prepare("SELECT * FROM exception_escalations WHERE exception_type = ? AND entity_id = ? AND status = 'open'").get(it.type, it.entity_id);
    if (!esc) {
      const deadline = it.since + rule.deadline_minutes * 60000;
      const info = db.prepare(`INSERT INTO exception_escalations (exception_type, entity_type, entity_id, lead_id, state, technical, summary, opened_at, deadline_at, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(it.type, it.entity_type, it.entity_id, it.lead_id, it.state, it.technical, it.summary, it.since, deadline, now);
      esc = db.prepare('SELECT * FROM exception_escalations WHERE id = ?').get(info.lastInsertRowid);
      db.prepare('INSERT INTO exception_escalation_events (escalation_id, event, level, created_at) VALUES (?,?,?,?)').run(esc.id, 'opened', 0, now);
      out.opened += 1;
      if (DESK_ALERT_TYPES.has(it.type) && !it.technical) alertDesk(esc, 'new');
    } else if (esc.state !== it.state || esc.summary !== it.summary) {
      db.prepare('UPDATE exception_escalations SET state = ?, summary = ? WHERE id = ?').run(it.state, it.summary, esc.id);
      esc = { ...esc, state: it.state, summary: it.summary };
    }
    out.open += 1;
    const label = TYPES[it.type];
    // Reminder to the responsible team before the deadline.
    if (rule.reminder_minutes > 0 && !esc.reminder_sent_at && now >= esc.deadline_at - rule.reminder_minutes * 60000 && now < esc.deadline_at) {
      deliver(esc, 'reminder', 0, teamFor(esc), `Reminder: ${label} due soon`, `${esc.summary}. Please resolve it before ${new Date(esc.deadline_at + 19800000).toISOString().slice(11, 16)} IST.`);
      db.prepare('UPDATE exception_escalations SET reminder_sent_at = ? WHERE id = ?').run(now, esc.id);
      out.reminders += 1;
    }
    // Levels after the deadline. First-contact overdue has its own ladder (lead-first-contact-sla: Sales Manager ->
    // State Head -> Super Admin, set in the SLA rules), so it is listed here but not escalated a second time.
    if (it.type === 'first_contact_overdue') continue;
    for (let i = esc.level; i < rule.levels.length; i += 1) {
      const lv = rule.levels[i];
      if (now < esc.deadline_at + lv.after_minutes * 60000) break;
      const level = i + 1;
      if (level === 1 && it.existing_level1) {
        db.prepare("INSERT INTO exception_escalation_events (escalation_id, event, level, reason, created_at) VALUES (?, 'escalated', 1, 'Level 1 sent by the existing alert', ?)").run(esc.id, now);
      } else {
        const { ids, route } = recipientsFor(esc, lv.roles, cfg);
        deliver(esc, 'escalated', level, ids, `Escalated (level ${level}): ${label}`, `${esc.summary}. Unresolved since ${new Date(esc.opened_at + 19800000).toISOString().slice(0, 16).replace('T', ' ')} IST.${route.endsWith('fallback') ? ' Sent to the Super Admin because no other recipient is set up.' : ''}`);
        audit(null, 'exception_escalated', 'exception_escalation', String(esc.id), { exception_type: it.type, entity_id: it.entity_id, level, route, recipients: ids.length });
      }
      db.prepare('UPDATE exception_escalations SET level = ?, last_escalated_at = ? WHERE id = ?').run(level, now, esc.id);
      esc = { ...esc, level };
      out.escalated += 1;
      if (level === rule.levels.length && !it.technical) alertDesk(esc, 'unresolved');
    }
  }
  // Resolved: the item left its queue. Escalation stops; history stays.
  for (const esc of db.prepare("SELECT * FROM exception_escalations WHERE status = 'open'").all()) {
    if (seen.has(`${esc.exception_type}|${esc.entity_id}`)) continue;
    const rule = cfg.rules[esc.exception_type];
    if (rule && !rule.enabled && items.some((it) => it.type === esc.exception_type && it.entity_id === esc.entity_id)) continue; // switched off, still open: leave as it is
    db.prepare("UPDATE exception_escalations SET status = 'resolved', resolved_at = ? WHERE id = ?").run(now, esc.id);
    db.prepare("INSERT INTO exception_escalation_events (escalation_id, event, level, created_at) VALUES (?, 'resolved', ?, ?)").run(esc.id, esc.level, now);
    out.resolved += 1;
  }
  return out;
}

/* ------------------------------------------------------------------ manual escalation */
const MANUAL_TIERS = ['inside_sales', 'sales_manager', 'state_head', 'branch_head', 'sales_head', 'sales_director', 'crm_admin', 'super_admin'];
function canEscalate(user) { return !!user && (user.role === 'admin' || MANUAL_TIERS.includes(user.tier)); }
function escalateManual({ exception_type: type, entity_id: entityId }, user, reason, isVisible) {
  ensureSchema();
  if (!canEscalate(user)) return { status: 403, error: 'You cannot escalate exceptions.' };
  if (!TYPES[type]) return { status: 400, error: 'Choose the exception to escalate.' };
  const why = String(reason || '').replace(/\s+/g, ' ').trim();
  if (why.length < 10) return { status: 400, error: 'Give the reason for escalating (at least 10 characters).' };
  if (type === 'first_contact_overdue') {
    if (isVisible) { const lead = db.prepare('SELECT id, state, owner_id FROM leads WHERE id = ?').get(String(entityId)); if (!lead || !isVisible({ type, entity_id: String(entityId), lead_id: String(entityId), state: lead.state }, user)) return { status: 404, error: 'Exception not found' }; }
    const r = require('./lead-first-contact-sla').escalateManual(String(entityId), user, why);
    return r.status === 200 ? { status: 200, level: r.level, level_label: r.level_label, recipients: r.fired, route: 'first_contact_ladder' } : r;
  }
  const cfg = getConfig(); const rule = cfg.rules[type];
  const it = detect().find((x) => x.type === type && x.entity_id === String(entityId));
  if (!it) return { status: 409, error: 'This exception is already resolved, or it is not an open exception.' };
  if (isVisible && !isVisible(it, user)) return { status: 404, error: 'Exception not found' };
  const now = Date.now();
  let esc = db.prepare("SELECT * FROM exception_escalations WHERE exception_type = ? AND entity_id = ? AND status = 'open'").get(type, it.entity_id);
  if (!esc) {
    const info = db.prepare(`INSERT INTO exception_escalations (exception_type, entity_type, entity_id, lead_id, state, technical, summary, opened_at, deadline_at, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(type, it.entity_type, it.entity_id, it.lead_id, it.state, it.technical, it.summary, it.since, it.since + rule.deadline_minutes * 60000, now);
    esc = db.prepare('SELECT * FROM exception_escalations WHERE id = ?').get(info.lastInsertRowid);
    db.prepare('INSERT INTO exception_escalation_events (escalation_id, event, level, created_at) VALUES (?,?,?,?)').run(esc.id, 'opened', 0, now);
  }
  const level = esc.level + 1;
  if (level > rule.levels.length) return { status: 409, error: 'This exception has already reached the highest escalation level.' };
  const { ids, route } = recipientsFor(esc, rule.levels[level - 1].roles, cfg);
  deliver(esc, 'manual', level, ids, `Escalated by ${user.name || 'a colleague'} (level ${level}): ${TYPES[type]}`, `${esc.summary}. Reason: ${why}`, user.id, why);
  db.prepare('UPDATE exception_escalations SET level = ?, last_escalated_at = ?, manual = 1 WHERE id = ?').run(level, now, esc.id);
  require('../routes/audit-log').audit(user.id, 'exception_escalated_manual', 'exception_escalation', String(esc.id), { exception_type: type, entity_id: it.entity_id, level, reason: why, route, recipients: ids.length });
  return { status: 200, escalation_id: esc.id, level, recipients: ids.length, route };
}

/* ------------------------------------------------------------------ read */
function list({ status = 'open', limit = 200, visible = null, user = null } = {}) {
  ensureSchema();
  const rows = db.prepare(`SELECT * FROM exception_escalations ${status === 'all' ? '' : 'WHERE status = ?'} ORDER BY COALESCE(last_escalated_at, opened_at) DESC LIMIT ?`)
    .all(...(status === 'all' ? [] : [status]), Math.min(1000, Number(limit) || 200));
  return rows.filter((r) => !visible || visible(r, user)).map((r) => ({ ...r, type_label: TYPES[r.exception_type] || r.exception_type,
    events: db.prepare(`SELECT e.event, e.level, e.reason, e.delivery, e.created_at, u.name AS recipient, a.name AS actor FROM exception_escalation_events e
      LEFT JOIN users u ON u.id = e.recipient_id LEFT JOIN users a ON a.id = e.actor_id WHERE e.escalation_id = ? ORDER BY e.created_at, e.id LIMIT 50`).all(r.id) }));
}
/** Open exceptions as the desk can escalate them (type + entity id), for the Escalate button. */
function openItems(now = Date.now()) { return detect(now); }

module.exports = { KEY, TYPES, ROLES, ROLE_LABEL, DEFAULT_RULES, ensureSchema, getConfig, validateConfig, saveConfig, detect, runSweep, escalateManual, canEscalate, list, openItems };
