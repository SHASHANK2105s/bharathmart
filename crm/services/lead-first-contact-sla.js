'use strict';

// Adds auditable reminders and reporting around the existing lead SLA clock. The clock
// anchor remains leads.assigned_at, which existing assignment paths set. Reading/viewing a
// lead never touches this service. A new assignment creates a new cycle; older cycles remain.
//
// 13 Dec 2026 (owner brief "Automatic reminders, escalations and administration"):
//  - Valid contact only: leads.first_valid_contact_at is set by a real customer response (connected call, customer
//    response, completed visit, stage moved on by the engineer). Unanswered attempts (no answer, busy, switched off,
//    not reachable) keep the deadline running. markValidContact() is the single writer.
//  - Escalation ladder after a missed deadline: Sales Manager (optional) -> State Head -> Super Admin, each level on/off,
//    a waiting time after the previous step, and a fallback when nobody at that level is available (active, not on
//    leave). Escalation is a notice, never an approval and never a change of owner.
//  - Optional working hours + holidays (HR corporate holidays + extra dates): deadlines and waits count working time and
//    nothing is sent outside working hours.
//  - Manual Remind / Escalate (reason required) with per-role permissions; no duplicate notices (unique event rows).
//  - The ladder applies to deadlines missed after it was introduced (ladder_since); older overdue enquiries are listed
//    but not escalated again, so switching it on never floods managers.
const db = require('../db');
const DEFAULT = Object.freeze({
  enabled: true,
  deadline_hours: null, // null preserves source/product SLA hours already stored per lead
  reminder_minutes_before_deadline: [],
  escalate_on_overdue: true,
  recipient_tiers: ['state_head','sales_manager','sales_head','sales_director'],
  calendar: 'elapsed_time',
  // 18 Dec 2026 (owner): repeated wrong-number reports cannot stop the first-contact clock for ever. Each assignment gets
  // at most this many pauses; a later wrong-number report still goes to Inside Sales, but the clock keeps running and the
  // normal overdue escalation applies (audit: first_contact_pause_refused).
  max_number_check_pauses: 2,
  // 21 Dec 2026 (owner rule: do not reassign engineers solely because of inactivity; audit D5): an enquiry with no call by
  // the deadline is NOT moved to another engineer unless the Super Admin switches this on. Managers get the suggestion.
  auto_move_on_overdue: false,
});
const TIERS = new Set(['state_head','sales_manager','sales_head','sales_director','super_admin']);
const LEVEL_KEYS = ['sales_manager', 'state_head', 'super_admin'];
const LEVEL_LABEL = { sales_manager: 'Sales Manager', state_head: 'State Head', super_admin: 'Super Admin' };
const FALLBACK_TIERS = ['next_level', 'sales_head', 'branch_head', 'state_head', 'super_admin'];
const MANUAL_TIERS = ['inside_sales', 'sales_manager', 'state_head', 'branch_head', 'sales_head', 'super_admin'];
const DEFAULT_LADDER = Object.freeze({
  levels: [
    { key: 'sales_manager', enabled: false, wait_minutes: 0, fallback: 'next_level' },
    { key: 'state_head', enabled: true, wait_minutes: 0, fallback: 'next_level' },
    { key: 'super_admin', enabled: true, wait_minutes: 240, fallback: 'next_level' },
  ],
  working_hours: { enabled: false, start: '09:30', end: '18:30', days: [1, 2, 3, 4, 5, 6] },
  holidays: [],
  manual_remind_tiers: ['inside_sales', 'sales_manager', 'state_head', 'super_admin'],
  manual_escalate_tiers: ['inside_sales', 'sales_manager', 'state_head', 'super_admin'],
});
const IST = 5.5 * 3600000;
let schemaReady=false;
function ensureSchema() {
  if(schemaReady)return;
  db.exec(`CREATE TABLE IF NOT EXISTS lead_first_contact_sla_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id TEXT NOT NULL REFERENCES leads(id), owner_id INTEGER NOT NULL REFERENCES users(id),
    assigned_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL, source TEXT, status TEXT NOT NULL DEFAULT 'active'
      CHECK(status IN ('active','contacted_within','contacted_late','overdue','reassigned','closed')),
    first_contact_at INTEGER, breached_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(lead_id,owner_id,assigned_at)
  );
  CREATE INDEX IF NOT EXISTS idx_lead_first_contact_cycles_active ON lead_first_contact_sla_cycles(status,deadline_at);
  CREATE TABLE IF NOT EXISTS lead_first_contact_sla_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, cycle_id INTEGER NOT NULL REFERENCES lead_first_contact_sla_cycles(id),
    lead_id TEXT NOT NULL, owner_id INTEGER NOT NULL, event_type TEXT NOT NULL,
    trigger_at INTEGER NOT NULL, recipient_id INTEGER NOT NULL REFERENCES users(id),
    delivery_status TEXT NOT NULL, failure_detail TEXT, created_at INTEGER NOT NULL,
    UNIQUE(cycle_id,event_type,recipient_id)
  );
  CREATE INDEX IF NOT EXISTS idx_lead_first_contact_sla_events_lead ON lead_first_contact_sla_events(lead_id,created_at DESC);`);
  const add = (table, col, def) => { try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); } catch (_) { /* already there */ } };
  add('leads', 'first_valid_contact_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'ladder', 'INTEGER NOT NULL DEFAULT 0');
  add('lead_first_contact_sla_cycles', 'escalation_step', 'INTEGER NOT NULL DEFAULT -1');
  add('lead_first_contact_sla_cycles', 'escalation_level', 'TEXT');
  add('lead_first_contact_sla_cycles', 'escalated_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'next_escalation_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'last_reminder_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'last_reminder_by', 'TEXT');
  // 18 Dec 2026 (owner decision D4): the clock stands still while Inside Sales verifies a wrong number.
  add('lead_first_contact_sla_cycles', 'paused_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'pause_refused_at', 'INTEGER');
  add('lead_first_contact_sla_cycles', 'pauses', 'TEXT'); // finished pauses: [[from, to], ...]
  add('lead_first_contact_sla_events', 'actor_id', 'INTEGER');
  add('lead_first_contact_sla_events', 'reason', 'TEXT');
  add('lead_first_contact_sla_events', 'retry_count', 'INTEGER NOT NULL DEFAULT 0');
  add('lead_first_contact_sla_events', 'retried_at', 'INTEGER');
  // The moment the ladder starts is stored once, so older overdue enquiries are listed but not escalated again.
  const now = Date.now();
  db.prepare("INSERT OR IGNORE INTO app_settings(key,value,updated_at) VALUES('first_contact_ladder_since',?,?)").run(String(now), now);
  schemaReady=true;
}
function ladderSince() { const r = db.prepare("SELECT value FROM app_settings WHERE key='first_contact_ladder_since'").get(); return r ? Number(r.value) || 0 : 0; }

/* ------------------------------------------------------------------ valid contact */
// The single place that records a valid customer contact for the first-contact deadline.
function markValidContact(leadId, ts = Date.now()) {
  if (!leadId) return;
  try { ensureSchema(); db.prepare('UPDATE leads SET first_valid_contact_at = COALESCE(first_valid_contact_at, ?) WHERE id = ?').run(Number(ts) || Date.now(), String(leadId)); } catch (_) { /* never block the caller */ }
  closeOverdueTasks(leadId, 'completed', 'Valid customer contact recorded');
}

/* ------------------------------------------------------------------ engineer's work item (13 Dec 2026, SE corrections D2) */
// A missed first contact puts one "First Contact Call" task on the assigned engineer's My Day / Calls & Follow-ups, so the
// engineer sees what managers are alerted about. Created once per cycle by the sweep (same flood guard as the ladder);
// completed by the valid contact itself (never by an unanswered attempt); cancelled when the enquiry moves to someone else.
const FC_TASK = 'First Contact Call';
const istDay = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);
function createOverdueTask(cycle, lead, now) {
  try {
    const open = db.prepare("SELECT id FROM tasks WHERE lead_id = ? AND owner_id = ? AND type = ? AND status IN ('open','scheduled','overdue')").get(lead.id, cycle.owner_id, FC_TASK);
    if (open) return null;
    const id = db.nextSequentialId('tasks', 'TSK-');
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, next_action, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?, 'scheduled', ?, ?)`).run(id, lead.id, FC_TASK, cycle.owner_id, istDay(cycle.deadline_at), Number(cycle.deadline_at),
      `First contact overdue since ${istTime(Number(cycle.deadline_at))} IST: call ${lead.company || lead.name || lead.id}. Only a real conversation with the customer closes this.`,
      'Call the customer (first contact)', now, now);
    try { require('../routes/audit-log').audit(null, 'first_contact_task_created', 'lead', lead.id, { task_id: id, cycle_id: cycle.id, owner_id: cycle.owner_id }); } catch (_) { /* never block */ }
    return id;
  } catch (_) { return null; }
}
function closeOverdueTasks(leadId, status, outcome, keepOwnerId = null) {
  try {
    const now = Date.now();
    const col = status === 'cancelled' ? 'cancelled_at' : 'completed_at';
    db.prepare(`UPDATE tasks SET status = ?, ${col} = ?, outcome = COALESCE(outcome, ?), updated_at = ? WHERE lead_id = ? AND type = ? AND status IN ('open','scheduled','overdue')${keepOwnerId ? ' AND owner_id != ?' : ''}`)
      .run(status, now, outcome, now, String(leadId), FC_TASK, ...(keepOwnerId ? [keepOwnerId] : []));
  } catch (_) { /* tasks table missing in a bare test database */ }
}
const UNANSWERED = new Set(['rnr', 'switched_off', 'not_reachable', 'busy_callback', 'no_answer', 'followup_not_connected', 'wrong_number']);
/** Time of the first valid customer contact. Older records (before 13 Dec) have only first_contacted_at: it counts unless
 *  the enquiry's latest call outcome is an unanswered one, so an unanswered call never stops the deadline. */
function validContactAt(lead) {
  if (!lead) return null;
  if (Number(lead.first_valid_contact_at)) return Number(lead.first_valid_contact_at);
  // 18 Dec 2026 (D4): a verified number has no call outcome yet, and its earlier attempts were not a contact.
  const checkedNumber = Number(lead.first_contacted_at) && !lead.disposition && db.prepare("SELECT 1 FROM lead_actions WHERE lead_id=? AND disposition='wrong_number' LIMIT 1").get(lead.id);
  if (Number(lead.first_contacted_at) && !checkedNumber && !UNANSWERED.has(String(lead.disposition || ''))) return Number(lead.first_contacted_at);
  if (Number(lead.first_contacted_at)) {
    try { const r = db.prepare("SELECT MIN(created_at) t FROM lead_activity_events WHERE lead_id=? AND event_type='customer_responded' AND COALESCE(metadata,'') NOT LIKE '%\"disposition\":\"wrong_number\"%'").get(lead.id); if (r && r.t) return Number(r.t); } catch (_) { /* no table */ }
  }
  return null;
}

/* ------------------------------------------------------------------ configuration */
function normLadder(raw, legacyTiers) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const given = Array.isArray(r.levels) ? r.levels : null;
  const levels = LEVEL_KEYS.map((key) => {
    const d = DEFAULT_LADDER.levels.find((x) => x.key === key);
    const g = given ? given.find((x) => x && x.key === key) : null;
    // Before 13 Dec the setting was a list of roles told when overdue; keep honouring it until the ladder is saved.
    const enabledLegacy = !given && Array.isArray(legacyTiers) && legacyTiers.length ? legacyTiers.includes(key) || (key === 'super_admin' && d.enabled) : d.enabled;
    // 13 Dec 2026: Number(null) is 0, so a level never saved used to lose its default wait (Super Admin told at once).
    const wait = g && g.wait_minutes !== null && g.wait_minutes !== undefined && g.wait_minutes !== '' ? Number(g.wait_minutes) : NaN;
    const fb = g && (FALLBACK_TIERS.includes(g.fallback) || (Number.isInteger(Number(g.fallback)) && Number(g.fallback) > 0)) ? g.fallback : d.fallback;
    return { key, label: LEVEL_LABEL[key], enabled: g ? g.enabled === true : enabledLegacy, wait_minutes: Number.isInteger(wait) && wait >= 0 && wait <= 43200 ? wait : d.wait_minutes, fallback: fb };
  });
  const whr = r.working_hours && typeof r.working_hours === 'object' ? r.working_hours : {};
  const hm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
  const days = Array.isArray(whr.days) ? [...new Set(whr.days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : DEFAULT_LADDER.working_hours.days;
  const tiers = (v, d) => (Array.isArray(v) ? [...new Set(v.filter((t) => MANUAL_TIERS.includes(t)))] : d);
  return {
    levels,
    working_hours: { enabled: whr.enabled === true, start: hm(whr.start, '09:30'), end: hm(whr.end, '18:30'), days: days.length ? days : DEFAULT_LADDER.working_hours.days },
    holidays: Array.isArray(r.holidays) ? [...new Set(r.holidays.map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().slice(0, 100) : [],
    manual_remind_tiers: tiers(r.manual_remind_tiers, DEFAULT_LADDER.manual_remind_tiers),
    manual_escalate_tiers: tiers(r.manual_escalate_tiers, DEFAULT_LADDER.manual_escalate_tiers),
  };
}
function getConfig() {
  let raw=null; try { const r=db.prepare("SELECT value FROM app_settings WHERE key='lead_first_contact_sla_config'").get(); raw=r?JSON.parse(r.value):null; } catch(_) {}
  const c={...DEFAULT,...(raw&&typeof raw==='object'?raw:{})};
  const hours=c.deadline_hours==null||c.deadline_hours===''?null:Number(c.deadline_hours);
  const deadlineHours=hours!=null&&Number.isFinite(hours)&&hours>=0.25&&hours<=720?hours:null;
  const reminders=Array.isArray(c.reminder_minutes_before_deadline)?[...new Set(c.reminder_minutes_before_deadline.map(Number))].filter(n=>Number.isInteger(n)&&n>0&&n<=43200&&(deadlineHours==null||n<deadlineHours*60)).sort((a,b)=>b-a):[];
  const tiers=Array.isArray(c.recipient_tiers)?[...new Set(c.recipient_tiers.filter(t=>TIERS.has(t)))]:[];
  const ladder = normLadder(c.escalation, raw && raw.escalation ? null : tiers);
  const wh = ladder.working_hours.enabled;
  const maxPauses=Number.isInteger(Number(c.max_number_check_pauses))&&Number(c.max_number_check_pauses)>=0&&Number(c.max_number_check_pauses)<=10?Number(c.max_number_check_pauses):DEFAULT.max_number_check_pauses;
  // 23 Dec 2026 (owner, Inside Sales Batch C): automatic moving after the first-contact deadline was removed. An old saved
  // 'true' is ignored: the enquiry always stays with its engineer (reminders, escalation and manager suggestions still run).
  return {...c,max_number_check_pauses:maxPauses,auto_move_on_overdue:false,enabled:c.enabled===true,deadline_hours:deadlineHours,escalate_on_overdue:c.escalate_on_overdue!==false,reminder_minutes_before_deadline:reminders,recipient_tiers:tiers,
    escalation: ladder, calendar: wh ? 'working_hours' : 'elapsed_time', working_calendar_connected: wh};
}
function validateConfig(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))return 'Submit SLA settings.';
  if(typeof input.enabled!=='boolean'||typeof input.escalate_on_overdue!=='boolean')return 'Enable and overdue escalation must be on or off.';
  if(input.auto_move_on_overdue!==undefined&&typeof input.auto_move_on_overdue!=='boolean')return 'Automatic move after the deadline must be on or off.';
  if(input.auto_move_on_overdue===true)return 'Automatic moving after the first-contact deadline has been removed. Managers get the overdue alert with a suggested engineer and reassign by hand with a reason.';
  const hours=input.deadline_hours;
  if(hours!==null&&hours!==undefined&&(!Number.isFinite(Number(hours))||Number(hours)<0.25||Number(hours)>720))return 'First-contact deadline must be 0.25 to 720 hours, or blank to use the existing source/product deadline.';
  if(!Array.isArray(input.reminder_minutes_before_deadline)||input.reminder_minutes_before_deadline.length>8)return 'Choose up to eight reminder intervals.';
  const reminders=[...new Set(input.reminder_minutes_before_deadline.map(Number))].sort((a,b)=>b-a);
  if(reminders.some(n=>!Number.isInteger(n)||n<1||n>43200))return 'Reminder intervals must be whole minutes from 1 to 43200.';
  if(hours!=null&&reminders.some(n=>n>=Number(hours)*60))return 'Each reminder must happen before the first-contact deadline.';
  const mp=input.max_number_check_pauses;
  if(mp!==undefined&&mp!==null&&mp!==''&&!(Number.isInteger(Number(mp))&&Number(mp)>=0&&Number(mp)<=10))return 'Wrong-number pauses per assignment must be a whole number from 0 to 10.';
  if(input.recipient_tiers!==undefined&&(!Array.isArray(input.recipient_tiers)||input.recipient_tiers.some(t=>!TIERS.has(t))))return 'One or more escalation recipient roles are not supported.';
  const e = input.escalation;
  if (e !== undefined) {
    if (!e || typeof e !== 'object' || !Array.isArray(e.levels)) return 'Submit the escalation levels.';
    if (e.levels.some((l) => !l || !LEVEL_KEYS.includes(l.key))) return 'Escalation levels are Sales Manager, State Head and Super Admin only.';
    if (new Set(e.levels.map((l) => l.key)).size !== e.levels.length) return 'Each escalation level can appear once.';
    for (const l of e.levels) {
      if (typeof l.enabled !== 'boolean') return `${LEVEL_LABEL[l.key]}: choose on or off.`;
      const w = Number(l.wait_minutes); if (!Number.isInteger(w) || w < 0 || w > 43200) return `${LEVEL_LABEL[l.key]}: waiting time must be whole minutes from 0 to 43200.`;
      const fb = l.fallback;
      if (fb !== undefined && !FALLBACK_TIERS.includes(fb) && !(Number.isInteger(Number(fb)) && Number(fb) > 0)) return `${LEVEL_LABEL[l.key]}: choose a valid fallback recipient.`;
      if (Number.isInteger(Number(fb)) && Number(fb) > 0 && !db.prepare('SELECT 1 FROM users WHERE id=? AND is_active=1').get(Number(fb))) return `${LEVEL_LABEL[l.key]}: the fallback person is not an active employee.`;
    }
    const on = e.levels.filter((l) => l.enabled);
    if (input.escalate_on_overdue && !on.length) return 'Automatic escalation is on, so switch on at least one escalation level.';
    const sa = e.levels.find((l) => l.key === 'super_admin');
    if (sa && sa.enabled && !db.prepare("SELECT 1 FROM users WHERE is_active=1 AND (tier='super_admin' OR role='admin')").get()) return 'There is no active Super Admin to receive the final escalation.';
    const wh = e.working_hours;
    if (wh !== undefined) {
      if (!wh || typeof wh !== 'object' || typeof wh.enabled !== 'boolean') return 'Working hours: choose on or off.';
      const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
      if (!ok(wh.start) || !ok(wh.end) || wh.start >= wh.end) return 'Working hours: the start must be before the end (HH:MM).';
      if (!Array.isArray(wh.days) || !wh.days.length || wh.days.some((d) => !Number.isInteger(Number(d)) || d < 0 || d > 6)) return 'Working hours: choose at least one working day.';
    }
    if (e.holidays !== undefined && (!Array.isArray(e.holidays) || e.holidays.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(String(d))))) return 'Holidays must be dates (YYYY-MM-DD).';
    for (const k of ['manual_remind_tiers', 'manual_escalate_tiers']) if (e[k] !== undefined && (!Array.isArray(e[k]) || e[k].some((t) => !MANUAL_TIERS.includes(t)))) return 'Manual reminder / escalation permissions: unsupported role.';
  }
  return null;
}
function saveConfig(input,actorId,reason) {
  const error=validateConfig(input); if(error)return{status:400,error};
  const why = reason === undefined ? undefined : String(reason || '').trim();
  if (why !== undefined && why.length < 5) return { status: 400, error: 'Give a reason for this change (at least 5 characters).' };
  const old=getConfig();const now=Date.now();
  const config={enabled:input.enabled,deadline_hours:input.deadline_hours==null||input.deadline_hours===''?null:Number(input.deadline_hours),
    reminder_minutes_before_deadline:[...new Set(input.reminder_minutes_before_deadline.map(Number))].sort((a,b)=>b-a),
    escalate_on_overdue:input.escalate_on_overdue,recipient_tiers:[...new Set(input.recipient_tiers||old.recipient_tiers)],calendar:'elapsed_time',
    auto_move_on_overdue:false,
    max_number_check_pauses:input.max_number_check_pauses===undefined||input.max_number_check_pauses===null||input.max_number_check_pauses===''?old.max_number_check_pauses:Number(input.max_number_check_pauses)};
  let storedLadder = null; try { const r = db.prepare("SELECT value FROM app_settings WHERE key='lead_first_contact_sla_config'").get(); storedLadder = r ? JSON.parse(r.value).escalation || null : null; } catch (_) { /* none */ }
  if (input.escalation) config.escalation = normLadder({ ...old.escalation, ...input.escalation }, null);
  else if (storedLadder) config.escalation = old.escalation;
  db.prepare(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('lead_first_contact_sla_config',?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).run(JSON.stringify(config),actorId,now);
  require('../routes/audit-log').audit(actorId,'lead_first_contact_sla_config_changed','app_settings','lead_first_contact_sla_config',{previous:old,new:config,reason:why||null});
  const saved = getConfig();
  return{status:200,config:saved};
}

/* ------------------------------------------------------------------ calendar */
function holidaySet(cfg) {
  const set = new Set(cfg.escalation.holidays || []);
  try { db.prepare('SELECT event_date FROM company_events WHERE is_corporate_holiday = 1').all().forEach((r) => set.add(String(r.event_date).slice(0, 10))); } catch (_) { /* no HR calendar */ }
  return set;
}
const toMin = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
function isWorkingTime(ts, cfg = getConfig()) {
  const wh = cfg.escalation.working_hours; if (!wh.enabled) return true;
  const d = new Date(ts + IST); const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return wh.days.includes(d.getUTCDay()) && !holidaySet(cfg).has(d.toISOString().slice(0, 10)) && mins >= toMin(wh.start) && mins < toMin(wh.end);
}
/** Adds minutes of working time (or plain minutes when working hours are off). */
function addWorking(startMs, minutes, cfg = getConfig()) {
  const wh = cfg.escalation.working_hours;
  if (!wh.enabled) return startMs + minutes * 60000;
  const holidays = holidaySet(cfg); const s = toMin(wh.start); const e = toMin(wh.end);
  let remaining = Math.round(minutes); let t = startMs;
  for (let guard = 0; guard < 800; guard++) {
    const d = new Date(t + IST); const iso = d.toISOString().slice(0, 10);
    const mod = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
    const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST;
    const working = wh.days.includes(d.getUTCDay()) && !holidays.has(iso);
    if (!working || mod >= e) { t = midnight + 24 * 3600000 + s * 60000; continue; }
    if (mod < s) { t = midnight + s * 60000; continue; }
    if (remaining <= 0) return Math.round(t);
    const avail = e - mod;
    if (remaining <= avail) return Math.round(t + remaining * 60000);
    remaining -= avail; t = midnight + 24 * 3600000 + s * 60000;
  }
  return t;
}
function deadlineFor(lead,cfg=getConfig()) {
  const assignedAt=Number(lead.assigned_at)||0;
  const hours = cfg.deadline_hours != null ? Number(cfg.deadline_hours) : null;
  if (cfg.escalation.working_hours.enabled) return addWorking(assignedAt, (hours != null ? hours : Number(lead.sla_hours || 4)) * 60, cfg);
  if(hours!=null)return assignedAt+hours*3600000;
  return Number(lead.sla_deadline)||(assignedAt+Number(lead.sla_hours||4)*3600000);
}

/* ------------------------------------------------------------------ pause while the number is verified (D4, 18 Dec 2026) */
// A Sales Engineer cannot call a wrong number, so the first-contact clock stands still from the moment the number is
// marked wrong until Inside Sales confirms or corrects it. On resume the deadline moves later by exactly the time spent
// waiting: the engineer gets the remaining time back, never a fresh deadline. A deadline that was already missed stays
// missed (status, breached_at and the escalation level are untouched) and is overdue by the same amount as before.
const isPaused = (cycle) => !!(cycle && Number(cycle.paused_at) > 0);
const numberHeld = (lead) => !!lead && lead.disposition === 'wrong_number';
/** True when this assignment has used all its number-check pauses (Super Admin setting max_number_check_pauses). */
function pauseLimitReached(cycle) { return !!cycle && !isPaused(cycle) && pausesOf(cycle).length >= getConfig().max_number_check_pauses; }
function pausesOf(cycle) { try { const p = JSON.parse((cycle && cycle.pauses) || '[]'); return Array.isArray(p) ? p : []; } catch (_) { return []; } }
/** Time of finished pauses that fall after `since` (the waits between escalation levels do not run during a pause). */
function pausedAfter(cycle, since) { return pausesOf(cycle).reduce((t, [a, b]) => t + Math.max(0, Number(b) - Math.max(Number(a), Number(since) || 0)), 0); }
function shiftDeadline(deadline, from, to, cfg) {
  if (!cfg.escalation.working_hours.enabled || deadline <= from) return deadline + Math.max(0, to - from);
  // Working hours: give back the working minutes that were left when the clock stopped.
  let lo = 0; let hi = Math.ceil((deadline - from) / 60000) + 1;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (addWorking(from, mid, cfg) >= deadline) hi = mid; else lo = mid + 1; }
  return addWorking(to, lo, cfg);
}
function cycleOf(lead) {
  return lead && lead.owner_id ? db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? AND owner_id=? AND assigned_at=?').get(lead.id, lead.owner_id, Number(lead.assigned_at) || 0) : null;
}
/** Stops the clock. Returns { paused, remaining_ms, overdue } or null when there is no running first-contact deadline. */
function pauseForNumberCheck(leadId, actorId = null, at = Date.now()) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId));
  if (!lead || !lead.owner_id || !lead.assigned_at || Number(lead.first_valid_contact_at)) return null;
  let cycle = cycleOf(lead);
  if (!cycle) { startAssignmentCycle(lead.id, lead.owner_id, at); cycle = cycleOf(lead); }
  if (!cycle || isPaused(cycle) || !['active', 'overdue'].includes(cycle.status)) return null;
  if (pauseLimitReached(cycle)) {
    if (!Number(cycle.pause_refused_at)) {
      db.prepare('UPDATE lead_first_contact_sla_cycles SET pause_refused_at=?, updated_at=? WHERE id=?').run(Number(at), Date.now(), cycle.id);
      try { require('../routes/audit-log').audit(actorId, 'first_contact_pause_refused', 'lead', lead.id, { cycle_id: cycle.id, reason: 'Wrong number reported again after the pause limit: the first-contact clock keeps running', pauses: pausesOf(cycle).length, limit: getConfig().max_number_check_pauses, deadline_at: Number(cycle.deadline_at), owner_id: cycle.owner_id }); } catch (_) { /* never block */ }
    }
    return { paused: false, limit_reached: true, remaining_ms: Math.max(0, Number(cycle.deadline_at) - Number(at)), overdue: Number(cycle.deadline_at) < Number(at) };
  }
  const from = Math.max(Number(at), Number(cycle.assigned_at));
  db.prepare('UPDATE lead_first_contact_sla_cycles SET paused_at=?, updated_at=? WHERE id=?').run(from, Date.now(), cycle.id);
  const remaining = Number(cycle.deadline_at) - from;
  try { require('../routes/audit-log').audit(actorId, 'first_contact_sla_paused', 'lead', lead.id, { cycle_id: cycle.id, reason: 'Wrong number: waiting for Inside Sales', deadline_at: Number(cycle.deadline_at), remaining_ms: Math.max(0, remaining), already_overdue: remaining < 0, owner_id: cycle.owner_id }); } catch (_) { /* never block */ }
  return { paused: true, remaining_ms: Math.max(0, remaining), overdue: remaining < 0 };
}
/** Starts the clock again with the time that was left. The owner, the violation and the escalation level are not changed. */
function resumeAfterNumberCheck(leadId, actorId = null, at = Date.now()) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId));
  const cycle = cycleOf(lead);
  if (!isPaused(cycle)) return null;
  const cfg = getConfig();
  const from = Number(cycle.paused_at); const to = Math.max(Number(at), from);
  const before = Number(cycle.deadline_at); const after = shiftDeadline(before, from, to, cfg);
  db.prepare('UPDATE lead_first_contact_sla_cycles SET paused_at=NULL, pauses=?, deadline_at=?, next_escalation_at=CASE WHEN next_escalation_at IS NULL THEN NULL ELSE next_escalation_at+? END, updated_at=? WHERE id=?')
    .run(JSON.stringify([...pausesOf(cycle), [from, to]]), after, to - from, Date.now(), cycle.id);
  if (Number(lead.sla_deadline)) db.prepare('UPDATE leads SET sla_deadline=? WHERE id=?').run(Number(lead.sla_deadline) === before ? after : Number(lead.sla_deadline) + (after - before), lead.id);
  const overdue = before < from;
  try { require('../routes/audit-log').audit(actorId, 'first_contact_sla_resumed', 'lead', lead.id, { cycle_id: cycle.id, paused_ms: to - from, previous_deadline_at: before, deadline_at: after, remaining_ms: overdue ? 0 : Math.max(0, before - from), still_overdue: overdue, owner_id: cycle.owner_id }); } catch (_) { /* never block */ }
  return { resumed: true, deadline_at: after, remaining_ms: overdue ? 0 : Math.max(0, before - from), overdue };
}
/** Deadline that counts now for the automatic hand-over: never while paused, later by the pauses after it. */
function effectiveDeadline(lead, cfg = getConfig()) {
  if (numberHeld(lead)) return Infinity;
  ensureSchema();
  const cycle = cycleOf(lead);
  if (isPaused(cycle)) return Infinity;
  return cycle && pausesOf(cycle).length ? Number(cycle.deadline_at) : deadlineFor(lead, cfg);
}
/** True when the deadline was missed before the number check: the enquiry goes back to the same engineer, so the
 *  automatic hand-over to someone else is not applied after the verification (managers already have the escalation). */
function overdueBeforeNumberCheck(lead) {
  ensureSchema();
  const cycle = cycleOf(lead); const p = pausesOf(cycle);
  return !!(p.length && Number(cycle.deadline_at) - pausedAfter(cycle, 0) < Number(p[0][0]));
}

/* ------------------------------------------------------------------ recipients */
function onLeave(ids) {
  if (!ids.length) return new Set();
  const today = new Date(Date.now() + IST).toISOString().slice(0, 10);
  try { return new Set(db.prepare(`SELECT user_id FROM employee_leaves WHERE status='approved' AND start_date<=? AND end_date>=? AND user_id IN (${ids.map(() => '?').join(',')})`).all(today, today, ...ids).map((r) => Number(r.user_id))); } catch (_) { return new Set(); }
}
function available(ids) { const leave = onLeave(ids); return ids.filter((id) => !leave.has(Number(id))); }
function tierUsers(tier, state) {
  const national = tier === 'super_admin' || tier === 'sales_head';
  const rows = tier === 'super_admin'
    ? db.prepare("SELECT id FROM users WHERE is_active=1 AND (tier='super_admin' OR role='admin')").all()
    : national ? db.prepare('SELECT id FROM users WHERE is_active=1 AND tier=?').all(tier)
      : db.prepare("SELECT id FROM users WHERE is_active=1 AND tier=? AND lower(trim(COALESCE(state,'')))=lower(trim(?))").all(tier, String(state || ''));
  return available(rows.map((r) => Number(r.id)));
}
/** People to tell at a ladder level, applying the fallback when nobody at that level is available. */
function levelRecipients(level, lead) {
  const ids = tierUsers(level.key, lead.state);
  if (ids.length) return { ids, via: level.key };
  const fb = level.fallback;
  if (Number.isInteger(Number(fb)) && Number(fb) > 0) {
    const u = available([Number(fb)]).filter((id) => db.prepare('SELECT 1 FROM users WHERE id=? AND is_active=1').get(id));
    if (u.length) return { ids: u, via: `fallback_user:${fb}` };
  } else if (fb && fb !== 'next_level') {
    const u = tierUsers(fb, lead.state); if (u.length) return { ids: u, via: `fallback_role:${fb}` };
  }
  return { ids: [], via: 'skip' };
}
function recipients(lead,ownerId,cfg,type) {
  // Reminders and the overdue notice go to the assigned Sales Engineer; managers are told through the ladder.
  return [Number(ownerId)].filter(Boolean);
}

/* ------------------------------------------------------------------ delivery (deduplicated) */
function send(cycle, lead, type, recipient, triggerAt, title, message, extra = {}) {
  if (db.prepare('SELECT 1 FROM lead_first_contact_sla_events WHERE cycle_id=? AND event_type=? AND recipient_id=?').get(cycle.id, type, recipient)) return false;
  let delivery = 'sent', failure = null;
  try {
    if (process.env.FIRST_CONTACT_FAIL_DELIVERY === '1' && extra.allowFail !== false) throw new Error('Simulated delivery failure (test switch FIRST_CONTACT_FAIL_DELIVERY)');
    const { insertNotification } = require('../routes/notifications');
    const ntype = type === 'overdue' ? 'lead_first_contact_sla_overdue' : type.startsWith('escalation') || type.startsWith('manual_escalation') ? 'lead_first_contact_escalated' : 'lead_first_contact_sla_reminder';
    const inserted = insertNotification(ntype, 0, { entity_id: `first-contact-sla:${cycle.id}:${type}:${recipient}`, lead_id: lead.id, user_id: recipient, title, message });
    if (!inserted) { delivery = 'suppressed'; failure = 'Notification was already present or disabled by notification policy.'; }
  } catch (err) { delivery = 'failed'; failure = String(err.message || err).slice(0, 500); }
  db.prepare(`INSERT OR IGNORE INTO lead_first_contact_sla_events(cycle_id,lead_id,owner_id,event_type,trigger_at,recipient_id,delivery_status,failure_detail,created_at,actor_id,reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(cycle.id, lead.id, cycle.owner_id, type, triggerAt, recipient, delivery, failure, Date.now(), extra.actorId || null, extra.reason || null);
  return delivery === 'sent';
}
function notify(cycle,lead,type,triggerAt,cfg) {
  for(const recipient of recipients(lead,cycle.owner_id,cfg,type)) {
    send(cycle, lead, type, recipient, triggerAt,
      type==='overdue'?`First contact overdue: ${lead.id}`:`First contact due soon: ${lead.id}`,
      type==='overdue'?`Enquiry ${lead.id} has no recorded customer contact by its SLA deadline.`:`Enquiry ${lead.id} needs a customer contact before its SLA deadline.`);
  }
}
const istTime = (ms) => new Date(ms + IST).toISOString().slice(0, 16).replace('T', ' ');

/* ------------------------------------------------------------------ ladder */
function enabledLevels(cfg) { return cfg.escalation.levels.filter((l) => l.enabled); }
/** Fires the next due ladder level(s) for an overdue cycle. Returns the number of levels fired. */
function advanceLadder(cycle, lead, cfg, now, { manual = null } = {}) {
  const levels = enabledLevels(cfg); let fired = 0;
  let step = Number(cycle.escalation_step); let lastAt = Number(cycle.escalated_at) || Number(cycle.breached_at) || Number(cycle.deadline_at);
  let skipped = false;
  for (let i = step + 1; i < levels.length; i += 1) {
    const lv = levels[i];
    const dueAt = skipped ? now : addWorking(lastAt, lv.wait_minutes, cfg) + pausedAfter(cycle, lastAt);
    if (!manual && (now < dueAt || !isWorkingTime(now, cfg))) {
      db.prepare('UPDATE lead_first_contact_sla_cycles SET next_escalation_at=?, updated_at=? WHERE id=?').run(dueAt, now, cycle.id);
      return fired;
    }
    const owner = db.prepare('SELECT name FROM users WHERE id=?').get(cycle.owner_id) || {};
    const { ids, via } = levelRecipients(lv, lead);
    // The first level, when it has no waiting time, is told together with the engineer as part of the overdue notice.
    const type = manual ? `manual_escalation_${lv.key}` : (i === 0 && lv.wait_minutes === 0 ? 'overdue' : `escalation_${lv.key}`);
    const overdueBy = Math.max(0, now - Number(cycle.deadline_at));
    const hrs = Math.floor(overdueBy / 3600000); const mins = Math.round((overdueBy % 3600000) / 60000);
    const title = `${manual ? 'Escalated by ' + (manual.name || 'a colleague') : 'Escalated'} to ${lv.label}: first contact overdue ${lead.id}`;
    const msg = `${lead.company || lead.name || lead.id} (${[lead.city, lead.state].filter(Boolean).join(', ') || 'place not given'}) has had no customer contact from ${owner.name || 'the assigned Sales Engineer'} since ${istTime(Number(cycle.assigned_at))} IST; overdue ${hrs} h ${mins} min.${manual ? ` Reason: ${manual.reason}` : ''} This is a notice: the enquiry stays with the Sales Engineer unless it is reassigned through Assignment & Routing.`;
    if (!ids.length) {
      db.prepare(`INSERT OR IGNORE INTO lead_first_contact_sla_events(cycle_id,lead_id,owner_id,event_type,trigger_at,recipient_id,delivery_status,failure_detail,created_at,actor_id,reason)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(cycle.id, lead.id, cycle.owner_id, `${type}:skipped`, now, cycle.owner_id, 'skipped', `No available ${lv.label} for ${lead.state || 'this enquiry'}; moved to the next level.`, now, manual ? manual.id : null, manual ? manual.reason : null);
    } else {
      ids.forEach((uid) => send(cycle, lead, type, uid, now, title, msg, { actorId: manual ? manual.id : null, reason: manual ? manual.reason : (via !== lv.key ? `Fallback: ${via}` : null) }));
    }
    try { require('../routes/audit-log').audit(manual ? manual.id : null, manual ? 'first_contact_escalated_manual' : 'first_contact_escalated', 'lead', lead.id, { level: lv.key, recipients: ids.length, via, cycle_id: cycle.id, reason: manual ? manual.reason : null }); } catch (_) { /* never block */ }
    step = i; lastAt = now; fired += 1; skipped = !ids.length;
    if (lv.key === 'super_admin' && ids.length) {
      // Unresolved at the final level: the Inside Sales desk of the state (or every desk user) sees it in its bell too.
      try {
        const { insertNotification } = require('../routes/notifications');
        let desk = db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='inside_sales' AND lower(trim(COALESCE(state,'')))=lower(trim(?))").all(String(lead.state || '')).map((u) => u.id);
        if (!desk.length) desk = db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='inside_sales'").all().map((u) => u.id);
        desk.forEach((uid) => insertNotification('is_escalation_unresolved', 0, { entity_id: `is-fc:${cycle.id}:${uid}`, lead_id: lead.id, user_id: uid,
          title: `Still unresolved at the top level: first contact ${lead.id}`, message: `${lead.company || lead.name || lead.id}: no customer contact yet; escalated to the Super Admin.` }));
      } catch (_) { /* never block */ }
    }
    const next = levels[i + 1];
    db.prepare('UPDATE lead_first_contact_sla_cycles SET escalation_step=?, escalation_level=?, escalated_at=?, next_escalation_at=?, updated_at=? WHERE id=?')
      .run(i, lv.key, now, next ? addWorking(now, next.wait_minutes, cfg) : null, now, cycle.id);
    cycle = { ...cycle, escalation_step: i, escalation_level: lv.key, escalated_at: now };
    if (manual && ids.length) break; // a manual escalation moves one level (past any level with nobody available)
  }
  if (step >= levels.length - 1) db.prepare('UPDATE lead_first_contact_sla_cycles SET next_escalation_at=NULL WHERE id=?').run(cycle.id);
  return fired;
}

function startAssignmentCycle(leadId,ownerId,assignedAt=Date.now()) {
  const cfg=getConfig();if(!cfg.enabled||!ownerId)return null;ensureSchema();
  const lead=db.prepare('SELECT * FROM leads WHERE id=? AND owner_id=?').get(leadId,ownerId);if(!lead||!lead.assigned_at)return null;
  const start=Number(lead.assigned_at);if(validContactAt(lead)&&validContactAt(lead)<start)return null;
  const deadline=deadlineFor(lead,cfg);const now=Number(assignedAt)||Date.now();
  db.prepare("UPDATE lead_first_contact_sla_cycles SET status='reassigned',next_escalation_at=NULL,updated_at=? WHERE lead_id=? AND status IN ('active','overdue') AND NOT(owner_id=? AND assigned_at=?)").run(now,leadId,ownerId,start);
  closeOverdueTasks(leadId, 'cancelled', 'Enquiry moved to another engineer', ownerId);
  const existing=db.prepare('SELECT id FROM lead_first_contact_sla_cycles WHERE lead_id=? AND owner_id=? AND assigned_at=?').get(leadId,ownerId,start);
  if(existing)return existing.id;
  const id=db.prepare("INSERT OR IGNORE INTO lead_first_contact_sla_cycles(lead_id,owner_id,assigned_at,deadline_at,source,status,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?)")
    .run(leadId,ownerId,start,deadline,lead.source||null,now,now).lastInsertRowid;
  return Number(id)||null;
}
function runSweep(now=Date.now()) {
  ensureSchema();const cfg=getConfig();const result={enabled:cfg.enabled,started:0,reminded:0,overdue:0,resolved:0,reassigned:0,escalated:0,held_outside_hours:0};if(!cfg.enabled)return result;
  const since = ladderSince();
  const working = isWorkingTime(now, cfg);
  const leads=db.prepare("SELECT * FROM leads WHERE owner_id IS NOT NULL AND assigned_at IS NOT NULL AND status NOT IN ('won','lost')").all();
  const findStmt=db.prepare("SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? AND owner_id=? AND assigned_at=?");
  const find=(leadId,ownerId,assignedAt)=>findStmt.get(leadId,ownerId,assignedAt);
  for(const lead of leads) {
    const assignedAt=Number(lead.assigned_at);if(!assignedAt)continue;
    const contactAt = numberHeld(lead) ? (Number(lead.first_valid_contact_at) || null) : validContactAt(lead);
    if(contactAt&&contactAt<assignedAt)continue;
    const deadline=deadlineFor(lead,cfg);
    let cycle=find(lead.id,lead.owner_id,assignedAt);
    db.prepare("UPDATE lead_first_contact_sla_cycles SET status='reassigned',next_escalation_at=NULL,updated_at=? WHERE lead_id=? AND status IN ('active','overdue') AND NOT(owner_id=? AND assigned_at=?)").run(now,lead.id,lead.owner_id,assignedAt);
    closeOverdueTasks(lead.id, 'cancelled', 'Enquiry moved to another engineer', lead.owner_id);
    if(cycle&&['contacted_within','contacted_late','closed','reassigned'].includes(cycle.status))continue; // settled cycles stay as they are
    if(!cycle){const id=Number(db.prepare(`INSERT OR IGNORE INTO lead_first_contact_sla_cycles(lead_id,owner_id,assigned_at,deadline_at,source,status,created_at,updated_at)
        VALUES(?,?,?,?,?,'active',?,?)`).run(lead.id,lead.owner_id,assignedAt,deadline,lead.source||null,now,now).lastInsertRowid);cycle=db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE id=?').get(id)||find(lead.id,lead.owner_id,assignedAt);result.started++;}
    if(contactAt&&contactAt>=assignedAt) {
      const status=contactAt<=Number(cycle.deadline_at)?'contacted_within':'contacted_late';
      if(cycle.status==='active'||cycle.status==='overdue') {db.prepare('UPDATE lead_first_contact_sla_cycles SET status=?,first_contact_at=?,next_escalation_at=NULL,updated_at=? WHERE id=?').run(status,contactAt,now,cycle.id);result.resolved++;closeOverdueTasks(lead.id,'completed','Valid customer contact recorded');}
      continue;
    }
    // D4: nothing becomes overdue, is reminded or is escalated while Inside Sales verifies the number.
    // After the pause limit the number is still checked by Inside Sales, but the clock and the escalation go on.
    if (numberHeld(lead) && !pauseLimitReached(cycle)) {
      if (!isPaused(cycle)) pauseForNumberCheck(lead.id, null, Math.max(assignedAt, Number(lead.disposition_updated_at) || now));
      closeOverdueTasks(lead.id, 'cancelled', 'Number with Inside Sales to verify');
      result.paused = (result.paused || 0) + 1; continue;
    }
    if (isPaused(cycle)) { resumeAfterNumberCheck(lead.id, null, now); cycle = db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE id=?').get(cycle.id); }
    if(now>Number(cycle.deadline_at)) {
      if(cycle.status!=='overdue') {
        // Flood guard: only deadlines missed after the ladder was introduced, or enquiries assigned within the day before.
        const ladder = Number(cycle.deadline_at) >= since || Number(cycle.assigned_at) >= since - 24 * 3600000 ? 1 : 0;
        db.prepare("UPDATE lead_first_contact_sla_cycles SET status='overdue',breached_at=COALESCE(breached_at,?),ladder=?,updated_at=? WHERE id=?").run(now,ladder,now,cycle.id);
        db.prepare('UPDATE leads SET sla_breached=1,sla_breached_at=COALESCE(sla_breached_at,?) WHERE id=?').run(now,lead.id);result.overdue++;
        cycle = { ...cycle, status: 'overdue', breached_at: cycle.breached_at || now, ladder };
        if (ladder === 1 && createOverdueTask(cycle, lead, now)) result.tasks_created = (result.tasks_created || 0) + 1;
      }
      if (!working) { result.held_outside_hours++; continue; }
      notify(cycle,lead,'overdue',now,cfg);
      if (cfg.escalate_on_overdue && Number(cycle.ladder) === 1) result.escalated += advanceLadder(cycle, lead, cfg, now);
      continue;
    }
    if (!working) continue;
    for(const mins of cfg.reminder_minutes_before_deadline)if(now>=Number(cycle.deadline_at)-mins*60000){
      const before=db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_events WHERE cycle_id=? AND event_type=?").get(cycle.id,`reminder_${mins}`).n;
      if(!before){notify(cycle,lead,`reminder_${mins}`,Number(cycle.deadline_at)-mins*60000,cfg);db.prepare("UPDATE lead_first_contact_sla_cycles SET last_reminder_at=?, last_reminder_by='Automatic reminder' WHERE id=?").run(now,cycle.id);result.reminded++;}
    }
  }
  return result;
}

/* ------------------------------------------------------------------ manual actions */
function currentCycle(leadId) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId));
  if (!lead) return { lead: null, cycle: null };
  const cycle = lead.owner_id ? db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? AND owner_id=? AND assigned_at=?').get(lead.id, lead.owner_id, Number(lead.assigned_at) || 0) : null;
  return { lead, cycle };
}
const mayRemind = (user, cfg) => !!user && (user.tier === 'super_admin' || user.role === 'admin' || cfg.escalation.manual_remind_tiers.includes(user.tier));
const mayEscalate = (user, cfg) => !!user && (user.tier === 'super_admin' || user.role === 'admin' || cfg.escalation.manual_escalate_tiers.includes(user.tier));
/** Manual reminder to the assigned Sales Engineer: once per enquiry per day, no change to the enquiry. */
function remindManual(leadId, user, note) {
  const cfg = getConfig();
  if (!mayRemind(user, cfg)) return { status: 403, error: 'Your role cannot send manual reminders.' };
  const { lead, cycle } = currentCycle(leadId);
  if (!lead) return { status: 404, error: 'Enquiry not found' };
  if (!lead.owner_id) return { status: 409, error: 'This enquiry has no Sales Engineer yet; use Assignment & Routing.' };
  const text = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (text.length < 5) return { status: 400, error: 'Write what the reminder is about (at least 5 characters).' };
  const day = new Date(Date.now() + IST).toISOString().slice(0, 10);
  const core = require('./service-ops-core');
  const sent = core.ringOnce([Number(lead.owner_id)], `is_followup_reminder:${lead.id}:${day}`, `Follow-up reminder: ${lead.id}`, `${user.name || 'A colleague'}: ${text}`, lead.id);
  if (!sent) return { status: 409, error: 'A reminder for this enquiry was already sent today.' };
  const now = Date.now();
  if (cycle) {
    db.prepare(`INSERT OR IGNORE INTO lead_first_contact_sla_events(cycle_id,lead_id,owner_id,event_type,trigger_at,recipient_id,delivery_status,failure_detail,created_at,actor_id,reason)
      VALUES(?,?,?,?,?,?,'sent',NULL,?,?,?)`).run(cycle.id, lead.id, cycle.owner_id, `manual_reminder:${day}`, now, lead.owner_id, now, user.id, text);
    db.prepare('UPDATE lead_first_contact_sla_cycles SET last_reminder_at=?, last_reminder_by=? WHERE id=?').run(now, user.name || 'Manual reminder', cycle.id);
  }
  try { require('../routes/audit-log').audit(user.id, 'first_contact_manual_reminder', 'lead', lead.id, { to: lead.owner_id, note: text }); } catch (_) { /* never block */ }
  return { status: 200, ok: true, sent_to: Number(lead.owner_id) };
}
/** Manual escalation: moves the overdue enquiry to the next enabled level now. Reason required; final level is the end. */
function escalateManual(leadId, user, reason) {
  const cfg = getConfig();
  if (!mayEscalate(user, cfg)) return { status: 403, error: 'Your role cannot escalate enquiries.' };
  const why = String(reason || '').replace(/\s+/g, ' ').trim();
  if (why.length < 10) return { status: 400, error: 'Give the reason for escalating (at least 10 characters).' };
  const { lead, cycle } = currentCycle(leadId);
  if (!lead) return { status: 404, error: 'Enquiry not found' };
  if (cycle && isPaused(cycle)) return { status: 409, error: 'The first-contact deadline is paused: Inside Sales is verifying the phone number. Escalate the number check instead.' };
  if (!cycle || cycle.status !== 'overdue') return { status: 409, error: 'Only an enquiry whose first-contact deadline has passed can be escalated.' };
  const levels = enabledLevels(cfg);
  if (!levels.length) return { status: 409, error: 'No escalation level is switched on.' };
  if (Number(cycle.escalation_step) >= levels.length - 1) return { status: 409, error: 'This enquiry has already reached the final escalation level (Super Admin).' };
  const fired = advanceLadder({ ...cycle, ladder: 1 }, lead, cfg, Date.now(), { manual: { id: user.id, name: user.name, reason: why } });
  db.prepare('UPDATE lead_first_contact_sla_cycles SET ladder=1 WHERE id=?').run(cycle.id);
  const after = db.prepare('SELECT escalation_level FROM lead_first_contact_sla_cycles WHERE id=?').get(cycle.id);
  return { status: 200, ok: true, level: after.escalation_level, level_label: LEVEL_LABEL[after.escalation_level] || null, fired };
}

/* ------------------------------------------------------------------ one overdue rule for every screen */
/** Returns a predicate (lead) => first contact overdue, shared by the desk, dashboards, exceptions and Follow-up
 *  Monitoring so their counts agree. An enquiry with a deadline timer uses the timer (an unanswered call does not
 *  count as contact); an enquiry without one keeps the older rule (no contact time and no call outcome, deadline passed). */
function overdueRule(now = Date.now()) {
  let cycles = new Map();
  try { ensureSchema(); db.prepare("SELECT lead_id, owner_id, assigned_at, status, deadline_at, paused_at, pause_refused_at FROM lead_first_contact_sla_cycles WHERE status IN ('active','overdue','contacted_within','contacted_late')").all().forEach((c) => cycles.set(`${c.lead_id}|${c.owner_id}|${c.assigned_at}`, c)); } catch (_) { cycles = new Map(); }
  return (l) => {
    if (!l || ['won', 'lost'].includes(String(l.status || '').toLowerCase())) return false;
    const c = l.owner_id ? cycles.get(`${l.id}|${l.owner_id}|${Number(l.assigned_at) || 0}`) : null;
    // D4: listed under "Number to verify" with its own deadline while the clock is paused; after the pause limit
    // (pause_refused_at) the clock runs and an overdue enquiry counts as overdue like any other.
    if (numberHeld(l) && !(c && Number(c.pause_refused_at) && !Number(c.paused_at))) return false;
    if (c) return c.status === 'overdue' || (c.status === 'active' && Number(c.deadline_at) < now && !validContactAt(l));
    return !l.first_contacted_at && !l.disposition && (Number(l.sla_breached) === 1 || (Number(l.sla_deadline) > 0 && Number(l.sla_deadline) < now));
  };
}

/* ------------------------------------------------------------------ read model for the screens */
/** SLA facts for the listed enquiries (deadline, overdue, last reminder, level, recipients, next escalation, history). */
function facts(leadIds, now = Date.now()) {
  ensureSchema(); const cfg = getConfig(); const levels = enabledLevels(cfg); const out = new Map();
  if (!leadIds.length) return out;
  const ph = leadIds.map(() => '?').join(',');
  const leads = new Map(db.prepare(`SELECT id, owner_id, assigned_at, state FROM leads WHERE id IN (${ph})`).all(...leadIds).map((l) => [String(l.id), l]));
  const cycles = db.prepare(`SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id IN (${ph}) ORDER BY id`).all(...leadIds);
  const latest = new Map(); cycles.forEach((c) => { const l = leads.get(String(c.lead_id)); if (l && Number(c.owner_id) === Number(l.owner_id) && Number(c.assigned_at) === Number(l.assigned_at)) latest.set(String(c.lead_id), c); });
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  for (const [id, c] of latest) {
    const l = leads.get(id);
    const ev = db.prepare('SELECT event_type, recipient_id, delivery_status, actor_id, reason, created_at FROM lead_first_contact_sla_events WHERE cycle_id=? ORDER BY created_at, id').all(c.id);
    const step = Number(c.escalation_step); const idx = levels.findIndex((x) => x.key === c.escalation_level);
    const cur = c.escalation_level ? cfg.escalation.levels.find((x) => x.key === c.escalation_level) : null;
    const atLevel = (e) => e.delivery_status !== 'skipped' && (e.event_type.endsWith(c.escalation_level) || (e.event_type === 'overdue' && Number(e.recipient_id) !== Number(c.owner_id) && idx === 0));
    const curRecipients = c.escalation_level ? [...new Set(ev.filter(atLevel).map((e) => names.get(Number(e.recipient_id))).filter(Boolean))] : [];
    const nextLv = c.status === 'overdue' ? levels[(idx >= 0 ? idx : step) + 1] || null : levels[0] || null;
    const final = c.status === 'overdue' && levels.length > 0 && (idx >= 0 ? idx : step) >= levels.length - 1;
    out.set(id, {
      cycle_id: c.id, status: c.status, assigned_at: Number(c.assigned_at), deadline_at: Number(c.deadline_at),
      paused: isPaused(c), paused_at: Number(c.paused_at) || null, pauses_used: pausesOf(c).length, pause_limit_reached: !!Number(c.pause_refused_at) && !isPaused(c), remaining_ms: c.status === 'active' ? Math.max(0, Number(c.deadline_at) - (isPaused(c) ? Number(c.paused_at) : now)) : 0,
      overdue_ms: c.status === 'overdue' ? Math.max(0, (isPaused(c) ? Number(c.paused_at) : now) - Number(c.deadline_at)) : 0,
      last_reminder_at: Number(c.last_reminder_at) || null, last_reminder_by: c.last_reminder_by || null,
      level: c.escalation_level || null, level_label: cur ? cur.label : null, level_number: idx >= 0 ? idx + 1 : null,
      recipients: curRecipients, final, ladder: Number(c.ladder) === 1,
      next_escalation_at: c.status === 'overdue' && Number(c.ladder) === 1 && !final ? (Number(c.next_escalation_at) || null) : null,
      next_level_label: c.status === 'overdue' && !final && nextLv ? nextLv.label : null,
      history: ev.map((e) => ({ at: Number(e.created_at), type: e.event_type, to: names.get(Number(e.recipient_id)) || null, by: e.actor_id ? names.get(Number(e.actor_id)) || null : 'Automatic', delivery: e.delivery_status, reason: e.reason || null })),
      state: l.state,
    });
  }
  return out;
}

function report({from=null,to=null}={}) {
  ensureSchema();const params=[];let range='';if(from){range+=' AND c.assigned_at>=?';params.push(Number(from));}if(to){range+=' AND c.assigned_at<=?';params.push(Number(to));}
  const rows=db.prepare(`SELECT c.*,l.source,u.name AS employee FROM lead_first_contact_sla_cycles c JOIN leads l ON l.id=c.lead_id LEFT JOIN users u ON u.id=c.owner_id WHERE 1=1${range}`).all(...params);
  const done=rows.filter(r=>['contacted_within','contacted_late'].includes(r.status));
  const avg=done.length?Math.round(done.reduce((s,r)=>s+Math.max(0,Number(r.first_contact_at)-Number(r.assigned_at)),0)/done.length):null;
  const byEmployee={},bySource={};
  for(const r of rows){for(const [bag,key] of [[byEmployee,r.employee||`Employee ${r.owner_id}`],[bySource,r.source||'Not recorded']]){const x=bag[key]||(bag[key]={assigned:0,within_sla:0,after_sla:0,overdue:0});x.assigned++;if(r.status==='contacted_within')x.within_sla++;if(r.status==='contacted_late')x.after_sla++;if(r.status==='overdue')x.overdue++;}}
  return{total_assigned:rows.length,contacted_within_sla:rows.filter(r=>r.status==='contacted_within').length,contacted_after_sla:rows.filter(r=>r.status==='contacted_late').length,still_overdue:rows.filter(r=>r.status==='overdue').length,average_first_contact_ms:avg,by_employee:byEmployee,by_source:bySource,by_date:groupDate(rows),notification_history:db.prepare(`SELECT e.*,u.name AS recipient FROM lead_first_contact_sla_events e LEFT JOIN users u ON u.id=e.recipient_id ORDER BY e.created_at DESC LIMIT 1000`).all()};
}
function groupDate(rows){const out={};for(const r of rows){const d=new Date(Number(r.assigned_at)+19800000).toISOString().slice(0,10);const x=out[d]||(out[d]={assigned:0,within_sla:0,after_sla:0,overdue:0});x.assigned++;if(r.status==='contacted_within')x.within_sla++;if(r.status==='contacted_late')x.after_sla++;if(r.status==='overdue')x.overdue++;}return out;}

/* ------------------------------------------------------------------ retry of failed notices (IT) */
function failedNotices(limit = 200) {
  ensureSchema();
  return db.prepare(`SELECT e.*, u.name AS recipient FROM lead_first_contact_sla_events e LEFT JOIN users u ON u.id=e.recipient_id
    WHERE e.delivery_status='failed' ORDER BY e.created_at DESC LIMIT ?`).all(Math.min(1000, Number(limit) || 200));
}
/** Re-sends failed notices. The notification entity id is the same, so a notice already delivered is never sent twice. */
function retryFailed(ids, actorId) {
  ensureSchema();
  const rows = Array.isArray(ids) && ids.length
    ? db.prepare(`SELECT * FROM lead_first_contact_sla_events WHERE delivery_status='failed' AND id IN (${ids.map(() => '?').join(',')})`).all(...ids.map(Number))
    : db.prepare("SELECT * FROM lead_first_contact_sla_events WHERE delivery_status='failed'").all();
  let sent = 0, failed = 0;
  const { insertNotification } = require('../routes/notifications');
  for (const e of rows) {
    const lead = db.prepare('SELECT id, name, company FROM leads WHERE id=?').get(e.lead_id) || { id: e.lead_id };
    let status = 'sent', detail = null;
    try {
      if (process.env.FIRST_CONTACT_FAIL_DELIVERY === '1') throw new Error('Simulated delivery failure (test switch FIRST_CONTACT_FAIL_DELIVERY)');
      const ntype = e.event_type === 'overdue' ? 'lead_first_contact_sla_overdue' : /escalation/.test(e.event_type) ? 'lead_first_contact_escalated' : 'lead_first_contact_sla_reminder';
      const ok = insertNotification(ntype, 0, { entity_id: `first-contact-sla:${e.cycle_id}:${e.event_type}:${e.recipient_id}`, lead_id: e.lead_id, user_id: e.recipient_id,
        title: /escalation/.test(e.event_type) ? `Escalated: first contact overdue ${e.lead_id}` : e.event_type === 'overdue' ? `First contact overdue: ${e.lead_id}` : `First contact due soon: ${e.lead_id}`,
        message: `Enquiry ${e.lead_id} (${lead.company || lead.name || ''}) has no recorded customer contact. (Re-sent after a delivery failure.)` });
      if (!ok) { status = 'suppressed'; detail = 'Already delivered or disabled by notification policy.'; }
    } catch (err) { status = 'failed'; detail = String(err.message || err).slice(0, 500); }
    db.prepare('UPDATE lead_first_contact_sla_events SET delivery_status=?, failure_detail=?, retry_count=retry_count+1, retried_at=? WHERE id=?').run(status, detail, Date.now(), e.id);
    if (status === 'failed') failed += 1; else sent += 1;
  }
  try { require('../routes/audit-log').audit(actorId || null, 'first_contact_notices_retried', 'automation', 'lead_first_contact_sla', { requested: rows.length, sent, failed }); } catch (_) { /* never block */ }
  return { requested: rows.length, sent, failed };
}

module.exports={validContactAt,DEFAULT,DEFAULT_LADDER,LEVEL_KEYS,LEVEL_LABEL,MANUAL_TIERS,ensureSchema,getConfig,validateConfig,saveConfig,deadlineFor,startAssignmentCycle,runSweep,report,
  markValidContact,pauseForNumberCheck,resumeAfterNumberCheck,effectiveDeadline,overdueBeforeNumberCheck,overdueRule,isWorkingTime,addWorking,facts,remindManual,escalateManual,mayRemind,mayEscalate,failedNotices,retryFailed,ladderSince};
