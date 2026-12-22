/**
 * D1 (proposed by project management 16 Oct 2026, pending management sign-off):
 * a sales enquiry with no product or no city is NOT auto-assigned to a Sales Engineer.
 *
 *   1. It stays in the central enquiry panel, marked "details missing" (leads.details_missing = 1).
 *   2. Inside sales has `lead_details_completion_hours` WORKING hours (default 2) to complete it.
 *   3. Once product, city and state are all present, normal assignment runs
 *      (state -> city -> product -> workload: stateSalesStaffIds + pickLeastLoadedStaff).
 *   4. Not completed in time -> escalated to the State Head(s) of that state (notification + audit).
 *      The State Head may complete the details or assign manually (POST /api/leads/:id/assign).
 *   5. No state either -> it stays with inside sales and shows as overdue; nobody to escalate to.
 *
 * Working hours (IST): `lead_details_working_hours` = { start, end, days }, default Mon-Sat
 * 09:30-18:30, corporate holidays (company_events.is_corporate_holiday) skipped. There was no
 * working-hours calendar in the CRM before this; the default is a PM proposal to be confirmed.
 */

const db = require('../db');
const { audit } = require('../routes/audit-log');

const DEFAULT_COMPLETION_HOURS = 2;
const DEFAULT_WORKING_HOURS = { start: '09:30', end: '18:30', days: [1, 2, 3, 4, 5, 6] }; // 0 = Sunday
const IST_OFFSET_MS = 5.5 * 3600000;
const COMPLETER_TIERS = ['super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'inside_sales'];

let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return;
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  // Additive, nullable / defaulted: existing leads are unaffected.
  const add = [
    ['details_missing', 'INTEGER NOT NULL DEFAULT 0'],
    ['details_missing_fields', 'TEXT'],
    ['details_due_at', 'INTEGER'],
    ['details_escalated_at', 'INTEGER'],
    ['details_escalated_to', 'INTEGER'],
  ];
  for (const [name, type] of add) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE leads ADD COLUMN ${name} ${type}`);
  }
  schemaReady = true;
}

function readSetting(key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return undefined;
  try { return JSON.parse(row.value); } catch (_) { return undefined; }
}

function getConfig() {
  const hours = readSetting('lead_details_completion_hours');
  const wh = readSetting('lead_details_working_hours') || {};
  return {
    completion_hours: Number.isFinite(Number(hours)) && Number(hours) > 0 ? Number(hours) : DEFAULT_COMPLETION_HOURS,
    working_hours: {
      start: typeof wh.start === 'string' ? wh.start : DEFAULT_WORKING_HOURS.start,
      end: typeof wh.end === 'string' ? wh.end : DEFAULT_WORKING_HOURS.end,
      days: Array.isArray(wh.days) && wh.days.length ? wh.days.map(Number) : DEFAULT_WORKING_HOURS.days,
    },
  };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function validateConfig({ completion_hours: h, working_hours: wh }) {
  if (h !== undefined && (!Number.isFinite(Number(h)) || Number(h) <= 0 || Number(h) > 72)) return 'completion_hours must be a positive number of working hours up to 72';
  if (wh !== undefined) {
    if (!wh || !HHMM.test(wh.start || '') || !HHMM.test(wh.end || '')) return 'working_hours.start and working_hours.end must be HH:MM';
    if (toMinutes(wh.end) <= toMinutes(wh.start)) return 'working_hours.end must be after working_hours.start';
    if (!Array.isArray(wh.days) || !wh.days.length || wh.days.some((d) => !Number.isInteger(Number(d)) || Number(d) < 0 || Number(d) > 6)) return 'working_hours.days must list weekdays 0 (Sunday) to 6 (Saturday)';
  }
  return null;
}

function toMinutes(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }

function holidaySet() {
  try {
    const cols = db.prepare('PRAGMA table_info(company_events)').all().map((c) => c.name);
    if (!cols.includes('is_corporate_holiday')) return new Set();
    return new Set(db.prepare('SELECT event_date FROM company_events WHERE is_corporate_holiday = 1').all().map((r) => String(r.event_date).slice(0, 10)));
  } catch (_) { return new Set(); }
}

/** Adds `hours` of IST working time to `startMs`. */
function addWorkingHours(startMs, hours, wh = getConfig().working_hours) {
  const holidays = holidaySet();
  const dayStart = toMinutes(wh.start);
  const dayEnd = toMinutes(wh.end);
  let remaining = Math.round(hours * 60); // minutes
  let t = startMs;
  for (let guard = 0; guard < 400 && remaining > 0; guard++) {
    const ist = new Date(t + IST_OFFSET_MS);
    const dateIso = ist.toISOString().slice(0, 10);
    const minuteOfDay = ist.getUTCHours() * 60 + ist.getUTCMinutes() + ist.getUTCSeconds() / 60;
    const midnightUtcMs = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS;
    const working = wh.days.includes(ist.getUTCDay()) && !holidays.has(dateIso);
    if (!working || minuteOfDay >= dayEnd) { t = midnightUtcMs + 24 * 3600000 + dayStart * 60000; continue; }
    if (minuteOfDay < dayStart) { t = midnightUtcMs + dayStart * 60000; continue; }
    const available = dayEnd - minuteOfDay;
    if (remaining <= available) return Math.round(t + remaining * 60000);
    remaining -= available;
    t = midnightUtcMs + 24 * 3600000 + dayStart * 60000;
  }
  return t;
}

const blank = (v) => v === undefined || v === null || !String(v).trim();
/** Missing fields that stop auto-assignment: product and city (state is reported too). */
function missingFields({ product, city, state }) {
  const out = [];
  if (blank(product)) out.push('product');
  if (blank(city)) out.push('city');
  if (blank(state)) out.push('state');
  return out;
}
/**
 * D1 hold rule - RETIRED for new enquiries on 13 Dec 2026 (owner's startup automation brief s3, s4, s8): a missing machine
 * is classified "Not Sure / Need Guidance" and a missing city with a verified state uses the state-level fallback, so
 * neither holds a genuine sales enquiry any more. An enquiry whose location cannot be identified stays unassigned with
 * its reason and appears in Location Verification (services/assignment-policy.resolveLocation). Enquiries already held
 * keep working through completeDetails / the Super Admin re-evaluation preview.
 */
function shouldHold() {
  return false;
}

/** Marks a freshly created, unowned lead as "details missing" with its working-hours deadline. */
function holdForDetails(leadId, { actorId = null, now = Date.now() } = {}) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead || lead.owner_id) return null;
  const fields = missingFields(lead);
  const cfg = getConfig();
  const due = addWorkingHours(now, cfg.completion_hours, cfg.working_hours);
  db.prepare("UPDATE leads SET details_missing = 1, details_missing_fields = ?, details_due_at = ?, details_escalated_at = NULL, details_escalated_to = NULL, status = 'new' WHERE id = ?")
    .run(fields.join(','), due, lead.id);
  audit(actorId, 'lead_details_missing_hold', 'lead', lead.id, { missing: fields, due_at: due, completion_hours: cfg.completion_hours });
  return { missing: fields, due_at: due };
}

/** Escalates overdue held leads to the State Head of the lead's state. Idempotent. */
function runDetailsMissingSweep(now = Date.now()) {
  ensureSchema();
  const { insertNotification } = require('../routes/notifications');
  const rows = db.prepare(`SELECT * FROM leads WHERE details_missing = 1 AND owner_id IS NULL
    AND details_due_at IS NOT NULL AND details_due_at <= ? AND details_escalated_at IS NULL`).all(now);
  let escalated = 0; let noState = 0;
  for (const lead of rows) {
    let heads = blank(lead.state) ? [] : db.prepare("SELECT id, name FROM users WHERE tier = 'state_head' AND is_active = 1 AND lower(trim(state)) = lower(trim(?))").all(lead.state);
    // A state with no State Head (two-panel model, 2 Nov 2026): the Super Admin completes the details instead.
    if (!blank(lead.state) && !heads.length) heads = db.prepare("SELECT id, name FROM users WHERE tier = 'super_admin' AND is_active = 1 ORDER BY id LIMIT 1").all();
    if (!heads.length) {
      // No state (or no State Head configured): it stays with inside sales in the overdue list.
      db.prepare('UPDATE leads SET details_escalated_at = ?, details_escalated_to = NULL WHERE id = ?').run(now, lead.id);
      audit(null, 'lead_details_overdue_unescalated', 'lead', lead.id, { reason: blank(lead.state) ? 'state_missing' : 'no_state_head', missing: lead.details_missing_fields });
      noState++;
      continue;
    }
    for (const h of heads) {
      insertNotification('lead_details_overdue', 0, {
        entity_id: `${lead.id}:details:${h.id}`, lead_id: lead.id, user_id: h.id, due_at: lead.details_due_at,
        title: `Enquiry ${lead.id}: details still missing`,
        message: `Enquiry ${lead.id} (${lead.name}) is missing ${lead.details_missing_fields || 'details'} and was not completed by inside sales in time. Complete the details or assign it manually.`,
      });
    }
    db.prepare('UPDATE leads SET details_escalated_at = ?, details_escalated_to = ? WHERE id = ?').run(now, heads[0].id, lead.id);
    audit(null, 'lead_details_escalated', 'lead', lead.id, { to_state_head_ids: heads.map((h) => h.id), missing: lead.details_missing_fields, due_at: lead.details_due_at });
    escalated++;
  }
  return { checked: rows.length, escalated, no_state_head: noState };
}

function canComplete(user) {
  return !!user && (user.role === 'admin' || COMPLETER_TIERS.includes(user.tier));
}

/**
 * Completes missing details on a held lead; when product, city and state are all present it
 * clears the flag and runs normal assignment. Returns { status, body }.
 */
function completeDetails(leadId, input, user) {
  ensureSchema();
  const leads = require('../routes/leads');
  const { canonicalState, branchForState } = require('../routes/settings');
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return { status: 404, body: { error: 'Lead not found' } };
  if (!canComplete(user)) return { status: 403, body: { error: 'Only inside sales, managers or administrators can complete enquiry details' } };
  if (!leads.isLeadVisible(lead, user) && !(user.tier === 'inside_sales' && blank(lead.state))) {
    return { status: 403, body: { error: 'This lead is outside your access scope' } };
  }
  // PIN code (20 Nov 2026): optional; fills a missing city / state and gives the nearest salesman.
  const places = require('./india-places');
  const pin = places.cleanPin(input.pincode);
  if (!blank(input.pincode) && !pin) return { status: 400, body: { error: 'Enter the PIN code as 6 digits, e.g. 570018' } };
  const pinInfo = places.pinInfo(pin || lead.pincode);
  const next = {
    product: blank(input.product) ? lead.product : String(input.product).trim(),
    city: blank(input.city) ? (lead.city || (pinInfo && pinInfo.city) || null) : String(input.city).trim(),
    state: blank(input.state) ? (lead.state || (pinInfo ? canonicalState(pinInfo.state) : null)) : (canonicalState(input.state) || String(input.state).trim()),
  };
  db.prepare('UPDATE leads SET product = ?, city = ?, state = ?, branch = COALESCE(?, branch), pincode = COALESCE(?, pincode) WHERE id = ?')
    .run(next.product || null, next.city || null, next.state || null, next.state ? branchForState(next.state) : null, pin || null, lead.id);
  const stillMissing = missingFields(next);
  audit(user.id, 'lead_details_completed', 'lead', lead.id, { before: { product: lead.product, city: lead.city, state: lead.state }, after: next, still_missing: stillMissing });
  if (stillMissing.length) {
    db.prepare('UPDATE leads SET details_missing_fields = ? WHERE id = ?').run(stillMissing.join(','), lead.id);
    return { status: 200, body: { ...db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id), assigned: false, still_missing: stillMissing } };
  }
  db.prepare('UPDATE leads SET details_missing = 0, details_missing_fields = NULL WHERE id = ?').run(lead.id);
  if (lead.owner_id) return { status: 200, body: { ...db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id), assigned: false, still_missing: [] } };
  // Assignment is re-evaluated under the shared SQLite write lock, so a coverage or
  // availability change between form submission and commit cannot produce a stale owner.
  const assignment = require('./lead-assignment').assignExisting(lead.id, {
    actorId: user.id, method: 'auto', historyReason: 'initial_assign',
    reassignmentType: 'AUTO', requireUnassigned: true,
  });
  const fresh = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
  return { status: 200, body: { ...fresh, assigned: !!assignment.assigned, still_missing: [],
    ...(!assignment.assigned ? { note: 'No eligible, available Sales Engineer currently covers this verified location and product. The enquiry remains in the Unassigned queue.' } : {}) } };
}

/** Central panel list: held leads the user can see, with overdue / escalated markers. */
function listDetailsMissing(user, now = Date.now()) {
  ensureSchema();
  const leads = require('../routes/leads');
  const rows = db.prepare('SELECT * FROM leads WHERE details_missing = 1 AND owner_id IS NULL ORDER BY details_due_at ASC LIMIT 500').all();
  return rows
    .filter((l) => leads.isLeadVisible(l, user) || (user.tier === 'inside_sales' && blank(l.state)) || user.role === 'admin')
    .map((l) => ({
      id: l.id, name: l.name, company: l.company, phone: l.phone, source: l.source, state: l.state, city: l.city, pincode: l.pincode || null, product: l.product,
      missing: (l.details_missing_fields || '').split(',').filter(Boolean), created_at: l.created_at, due_at: l.details_due_at,
      overdue: Boolean(l.details_due_at && l.details_due_at <= now), escalated_at: l.details_escalated_at, escalated_to: l.details_escalated_to,
    }));
}

module.exports = {
  ensureSchema, getConfig, validateConfig, addWorkingHours, missingFields, shouldHold, holdForDetails,
  runDetailsMissingSweep, completeDetails, listDetailsMissing, canComplete,
  DEFAULT_COMPLETION_HOURS, DEFAULT_WORKING_HOURS,
};
