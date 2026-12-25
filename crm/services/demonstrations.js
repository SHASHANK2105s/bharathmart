'use strict';
/**
 * Machine demonstrations (owner decision D7, 21 Dec 2026).
 *
 *   recorded  -> the approved machine videos from the Product Resource Library (no booking, no department).
 *   online    -> the authorised technical / sales team confirms.
 *   factory   -> Production confirms.
 *   site      -> the authorised service / technical team confirms.
 *
 * The customer and machine details are read from the enquiry (never typed again). A booking checks for clashes
 * (an open demo of the same enquiry; the department's confirmed demos at the same time). The department confirms
 * availability or declines with a reason; nothing is confirmed automatically. The sweep reminds the salesman and
 * the confirming person before the demo, and after the demo time it puts a follow-up call on the salesman's My Day.
 * Customer messages are NOT sent from here (external messaging stays off until the providers are approved).
 */
const db = require('../db');

const MODES = { recorded: 'Recorded video', online: 'Online demonstration', factory: 'Factory demonstration', site: 'Customer-site demonstration' };
const STATUS = { requested: 'Waiting for the department', confirmed: 'Confirmed', declined: 'Declined', done: 'Done', cancelled: 'Cancelled', shared: 'Videos ready to share' };
const DEFAULT_RULES = Object.freeze({
  online_tiers: ['sales_manager', 'sales_head'],
  factory_tiers: ['production'],
  site_tiers: ['service_manager'],
  duration_minutes: 60,
  reminder_hours_before: 24,
  followup_after_hours: 2,
});
const HOUR = 3600000;
const fail = (status, error, extra) => { const e = new Error(error); e.status = status; e.extra = extra; throw e; };
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS demo_requests (
    id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, mode TEXT NOT NULL, machine TEXT, state TEXT, preferred_at INTEGER, duration_min INTEGER,
    status TEXT NOT NULL DEFAULT 'requested', confirmer_id INTEGER, confirmed_at INTEGER, decision_note TEXT, clash_note TEXT,
    videos_json TEXT, snapshot_json TEXT, notes TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER,
    reminded_at INTEGER, followup_task_id TEXT, followup_at INTEGER, completed_by INTEGER, completed_at INTEGER, outcome TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_demo_requests_lead ON demo_requests(lead_id, status)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_demo_requests_time ON demo_requests(status, preferred_at)');
  ready = true;
}

function rules() {
  let saved = {};
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'demo_rules'").get(); saved = r ? JSON.parse(r.value) : {}; } catch (_) { saved = {}; }
  return { ...DEFAULT_RULES, ...(saved && typeof saved === 'object' ? saved : {}) };
}
function saveRules(user, input = {}) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the demonstration rules');
  const cur = rules(); const out = { ...cur };
  const tiers = (k) => { if (input[k] === undefined) return; if (!Array.isArray(input[k]) || !input[k].every((t) => /^[a-z_]{2,40}$/.test(String(t)))) fail(400, `${k} must be a list of role tiers`); out[k] = [...new Set(input[k].map(String))]; };
  ['online_tiers', 'factory_tiers', 'site_tiers'].forEach(tiers);
  const int = (k, lo, hi) => { if (input[k] === undefined) return; const n = Number(input[k]); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, `${k} must be ${lo}–${hi}`); out[k] = n; };
  int('duration_minutes', 15, 480); int('reminder_hours_before', 1, 72); int('followup_after_hours', 1, 72);
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('demo_rules', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at").run(JSON.stringify(out), user.id, Date.now());
  return out;
}

const tiersFor = (mode, r = rules()) => (mode === 'online' ? r.online_tiers : mode === 'factory' ? r.factory_tiers : mode === 'site' ? r.site_tiers : []);
/** The people who confirm a booked demonstration: the mode's tiers, in the customer's state first. */
function confirmersFor(mode, state) {
  const tiers = tiersFor(mode); if (!tiers.length) return [];
  const rows = db.prepare(`SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers);
  const local = rows.filter((u) => same(u.state, state)).map((u) => u.id);
  if (local.length) return local;
  if (mode === 'factory') return rows.map((u) => u.id); // one factory for every state
  const national = rows.filter((u) => u.access_scope === 'all_india').map((u) => u.id);
  return national.length ? national : rows.map((u) => u.id);
}
function mayConfirm(user, d) {
  if (isSA(user)) return true;
  if (!tiersFor(d.mode).includes(user.tier)) return false;
  return d.mode === 'factory' || user.access_scope === 'all_india' || !user.state || same(user.state, d.state);
}

function leadFor(user, leadId) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId || ''));
  if (!lead) fail(404, 'Enquiry not found');
  const { isLeadVisible } = require('../routes/leads');
  if (!isSA(user) && !isLeadVisible(lead, user)) fail(403, 'This enquiry is outside your access scope');
  return lead;
}
function snapshotOf(lead) {
  let machineType = null; try { machineType = (require('./machine-type').attach([{ ...lead }])[0] || {}).machine_type || null; } catch (_) { machineType = null; }
  return { customer: { name: lead.name || null, company: lead.company || null, phone: lead.phone || null, city: lead.city || null, state: lead.state || null },
    machine: { product: lead.product || null, machine_type: machineType, requirement: lead.requirement || lead.notes || null } };
}
/** Approved, customer-ready videos of the machine in the Product Resource Library. */
function approvedVideos(machineName) {
  const name = String(machineName || '').trim(); if (!name) return [];
  try {
    const m = db.prepare("SELECT id, name FROM rl_machines WHERE status = 'approved' AND approved_version > 0 AND (LOWER(name) = LOWER(?) OR LOWER(?) LIKE '%' || LOWER(name) || '%' OR LOWER(name) LIKE '%' || LOWER(?) || '%') ORDER BY LENGTH(name) DESC LIMIT 1").get(name, name, name);
    if (!m) return [];
    return db.prepare("SELECT label, approved_value AS url FROM rl_fields WHERE machine_id = ? AND kind = 'video' AND approved_value IS NOT NULL AND status NOT IN ('held','gone') ORDER BY sort").all(m.id)
      .map((v) => ({ machine: m.name, label: v.label, url: String(v.url).replace(/^"|"$/g, '') }));
  } catch (_) { return []; }
}
/** Confirmed demos of the same people / place that overlap [at, at + minutes). */
function clashes(d, at, minutes, confirmerId) {
  const end = at + minutes * 60000;
  return db.prepare(`SELECT id, lead_id, mode, preferred_at, duration_min, confirmer_id FROM demo_requests WHERE status = 'confirmed' AND id != ? AND preferred_at < ? AND preferred_at + COALESCE(duration_min, 60) * 60000 > ?`)
    .all(d.id || '', end, at).filter((x) => (confirmerId ? Number(x.confirmer_id) === Number(confirmerId) : (x.mode === d.mode && (d.mode === 'factory' || same(x.state, d.state)))));
}

function bell(type, entity, leadId, ids, title, message) {
  try { const { insertNotification } = require('../routes/notifications'); [...new Set(ids.filter(Boolean))].forEach((uid) => insertNotification(type, 0, { entity_id: `${entity}:${uid}`, lead_id: leadId, user_id: uid, title, message })); } catch (_) { /* best effort */ }
}
function audit(userId, action, id, details) { try { require('../routes/audit-log').audit(userId, action, 'demo_request', id, details); } catch (_) { /* best effort */ } }

function view(d, user) {
  const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
  const nm = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || null : null);
  return { id: d.id, lead_id: d.lead_id, mode: d.mode, mode_label: MODES[d.mode], machine: d.machine, state: d.state, preferred_at: d.preferred_at, duration_min: d.duration_min,
    status: d.status, status_label: STATUS[d.status] || d.status, confirmer: nm(d.confirmer_id), decision_note: d.decision_note, clash_note: d.clash_note,
    videos: parse(d.videos_json) || [], snapshot: parse(d.snapshot_json), notes: d.notes, created_by: nm(d.created_by), created_at: d.created_at,
    outcome: d.outcome, completed_at: d.completed_at, followup_task_id: d.followup_task_id,
    can_confirm: d.status === 'requested' && !!user && mayConfirm(user, d), can_complete: d.status === 'confirmed' && !!user && (Number(d.created_by) === Number(user.id) || mayConfirm(user, d) || isSA(user)) };
}

function create(user, b = {}) {
  ensure();
  const lead = leadFor(user, b.lead_id);
  const mode = MODES[b.mode] ? b.mode : fail(400, `Choose the demonstration type: ${Object.keys(MODES).join(', ')}`);
  const r = rules(); const now = Date.now();
  const open = db.prepare("SELECT id, mode FROM demo_requests WHERE lead_id = ? AND mode = ? AND status IN ('requested','confirmed')").get(lead.id, mode);
  if (open) fail(409, `A ${MODES[mode].toLowerCase()} is already open for this enquiry (${open.id})`, { open_id: open.id });
  const machine = String(b.machine || lead.product || '').trim().slice(0, 120) || null;
  const id = db.nextSequentialId('demo_requests', 'DMO-');
  const row = { id, lead_id: lead.id, mode, machine, state: lead.state || null, preferred_at: null, duration_min: null, status: 'requested', clash_note: null,
    videos_json: null, snapshot_json: JSON.stringify(snapshotOf(lead)), notes: String(b.notes || '').trim().slice(0, 300) || null, created_by: user.id, created_at: now, updated_at: now };
  if (mode === 'recorded') {
    const vids = approvedVideos(machine);
    if (!vids.length) fail(409, 'No approved video for this machine in the Product Resource Library yet; ask Marketing / the Sales Head to publish one, or book a live demonstration');
    row.status = 'shared'; row.videos_json = JSON.stringify(vids);
  } else {
    const at = new Date(b.preferred_at || '').getTime();
    if (!Number.isFinite(at) || at < now + 30 * 60000) fail(400, 'Choose a date and time at least 30 minutes from now');
    row.preferred_at = at; row.duration_min = Number.isInteger(Number(b.duration_min)) && Number(b.duration_min) >= 15 && Number(b.duration_min) <= 480 ? Number(b.duration_min) : r.duration_minutes;
    const c = clashes(row, at, row.duration_min);
    if (c.length) row.clash_note = `Clashes with ${c.map((x) => x.id).join(', ')} already confirmed at that time`;
    if (!confirmersFor(mode, row.state).length) fail(409, `Nobody is set up to confirm a ${MODES[mode].toLowerCase()} (Super Admin › demonstration rules)`);
  }
  db.prepare(`INSERT INTO demo_requests (id, lead_id, mode, machine, state, preferred_at, duration_min, status, clash_note, videos_json, snapshot_json, notes, created_by, created_at, updated_at)
    VALUES (@id,@lead_id,@mode,@machine,@state,@preferred_at,@duration_min,@status,@clash_note,@videos_json,@snapshot_json,@notes,@created_by,@created_at,@updated_at)`).run(row);
  audit(user.id, 'demo_requested', id, { lead_id: lead.id, mode });
  if (mode === 'recorded') {
    // The salesman shares the links himself (customer messaging stays off); the follow-up call is set for the next working day.
    scheduleFollowUp(row, lead, now + 24 * HOUR, 'Ask how the demonstration video looked');
  } else {
    const to = confirmersFor(mode, row.state);
    const when = new Date(row.preferred_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    bell('demo_request_new', id, lead.id, to, `${MODES[mode]} requested: ${lead.company || lead.name}`, `${machine || 'Machine'} · ${when}${row.clash_note ? ' · ' + row.clash_note : ''}. Confirm or decline.`);
  }
  return view(db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(id), user);
}

function decide(user, id, b = {}) {
  ensure();
  const d = db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(String(id)); if (!d) fail(404, 'Demonstration not found');
  if (!mayConfirm(user, d)) fail(403, 'Only the authorised department confirms this demonstration');
  if (d.status !== 'requested') fail(409, 'This demonstration is already decided');
  const note = String(b.reason || b.note || '').trim().slice(0, 300);
  const now = Date.now();
  if (b.decision === 'decline') {
    if (note.length < 5) fail(400, 'Say why (at least 5 characters); the salesman sees it');
    db.prepare("UPDATE demo_requests SET status = 'declined', confirmer_id = ?, confirmed_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'requested'").run(user.id, now, note, now, d.id);
    audit(user.id, 'demo_declined', d.id, { reason: note });
    bell('demo_request_done', d.id, d.lead_id, [d.created_by], `Demonstration ${d.id} declined`, note);
    return view(db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(d.id), user);
  }
  if (b.decision !== 'confirm') fail(400, 'decision must be confirm or decline');
  let at = d.preferred_at;
  if (b.new_time) { at = new Date(b.new_time).getTime(); if (!Number.isFinite(at) || at < now) fail(400, 'The new time must be in the future'); }
  const mine = clashes(d, at, d.duration_min || 60, user.id);
  if (mine.length) fail(409, `You already have ${mine.map((x) => x.id).join(', ')} confirmed at that time; choose another time`, { clashes: mine.map((x) => x.id) });
  const changed = db.prepare("UPDATE demo_requests SET status = 'confirmed', confirmer_id = ?, confirmed_at = ?, preferred_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'requested'")
    .run(user.id, now, at, note || null, now, d.id).changes;
  if (!changed) fail(409, 'This demonstration is already decided');
  audit(user.id, 'demo_confirmed', d.id, { moved: at !== d.preferred_at });
  const when = new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  bell('demo_request_done', d.id, d.lead_id, [d.created_by], `Demonstration ${d.id} confirmed for ${when}`, `${MODES[d.mode]} confirmed by ${user.name || 'the department'}${at !== d.preferred_at ? ' (new time)' : ''}. Tell the customer.`);
  return view(db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(d.id), user);
}

function complete(user, id, b = {}) {
  ensure();
  const d = db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(String(id)); if (!d) fail(404, 'Demonstration not found');
  if (!(Number(d.created_by) === Number(user.id) || mayConfirm(user, d) || isSA(user))) fail(403, 'Only the salesman or the department closes this demonstration');
  const cancel = b.cancel === true || b.cancel === 'true';
  if (cancel ? !['requested', 'confirmed'].includes(d.status) : d.status !== 'confirmed') fail(409, cancel ? 'This demonstration is already closed' : 'Only a confirmed demonstration can be marked done');
  const note = String(b.outcome || b.reason || '').trim().slice(0, 300);
  if (note.length < 5) fail(400, cancel ? 'Say why it is cancelled (at least 5 characters)' : 'Write how it went (at least 5 characters)');
  const now = Date.now();
  db.prepare(`UPDATE demo_requests SET status = ?, completed_by = ?, completed_at = ?, outcome = ?, updated_at = ? WHERE id = ? AND status = ?`).run(cancel ? 'cancelled' : 'done', user.id, now, note, now, d.id, d.status);
  audit(user.id, cancel ? 'demo_cancelled' : 'demo_done', d.id, {});
  if (!cancel && !d.followup_task_id) { const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(d.lead_id); if (lead) scheduleFollowUp(d, lead, now + rules().followup_after_hours * HOUR, 'Call the customer after the demonstration'); }
  if (cancel && d.confirmer_id) bell('demo_request_done', `${d.id}:cancel`, d.lead_id, [d.confirmer_id], `Demonstration ${d.id} cancelled`, note);
  return view(db.prepare('SELECT * FROM demo_requests WHERE id = ?').get(d.id), user);
}

function scheduleFollowUp(d, lead, dueTs, label) {
  try {
    const owner = lead.owner_id || d.created_by;
    const tid = require('../routes/leads').upsertFollowUpTask(lead.id, owner, dueTs, `${label} (${d.id})`);
    db.prepare('UPDATE demo_requests SET followup_task_id = ?, followup_at = ? WHERE id = ?').run(tid || null, Date.now(), d.id);
    return tid;
  } catch (e) { console.error('[demos] follow-up', e.message); return null; }
}

function list(user, q = {}) {
  ensure();
  const { visibleLeadsFilter } = require('../routes/leads');
  let rows = db.prepare('SELECT d.*, l.owner_id, l.branch FROM demo_requests d JOIN leads l ON l.id = d.lead_id ORDER BY COALESCE(d.preferred_at, d.created_at) DESC LIMIT 500').all();
  rows = rows.filter((d) => isSA(user) || Number(d.created_by) === Number(user.id) || mayConfirm(user, d) || visibleLeadsFilter([{ id: d.lead_id, state: d.state, owner_id: d.owner_id, branch: d.branch }], user).length > 0);
  if (q.lead_id) rows = rows.filter((d) => d.lead_id === String(q.lead_id));
  if (q.queue === 'to_confirm') rows = rows.filter((d) => d.status === 'requested' && mayConfirm(user, d));
  if (q.status) rows = rows.filter((d) => d.status === q.status);
  return { rows: rows.map((d) => view(d, user)), modes: MODES };
}

/** Sweep: reminders before confirmed demos; follow-up call after the demo time. Each fires once per demo. */
function sweep(now = Date.now()) {
  ensure();
  const r = rules(); let reminded = 0; let followups = 0;
  db.prepare("SELECT * FROM demo_requests WHERE status = 'confirmed' AND reminded_at IS NULL AND preferred_at > ? AND preferred_at <= ?").all(now, now + r.reminder_hours_before * HOUR).forEach((d) => {
    if (!db.prepare('UPDATE demo_requests SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL').run(now, d.id).changes) return;
    const when = new Date(d.preferred_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    bell('demo_reminder', d.id, d.lead_id, [d.created_by, d.confirmer_id], `Demonstration ${d.id} on ${when}`, `${MODES[d.mode]} · ${d.machine || 'machine'}`); reminded++;
  });
  db.prepare("SELECT * FROM demo_requests WHERE status = 'confirmed' AND followup_task_id IS NULL AND preferred_at + COALESCE(duration_min, 60) * 60000 + ? <= ?").all(r.followup_after_hours * HOUR, now).forEach((d) => {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(d.lead_id); if (!lead) return;
    if (db.prepare('UPDATE demo_requests SET followup_at = ? WHERE id = ? AND followup_task_id IS NULL AND followup_at IS NULL').run(now, d.id).changes === 0) return;
    if (scheduleFollowUp(d, lead, now, 'Call the customer after the demonstration; then mark the demonstration done')) followups++;
  });
  return { reminded, followups };
}

module.exports = { MODES, STATUS, DEFAULT_RULES, rules, saveRules, confirmersFor, approvedVideos, create, decide, complete, list, sweep, ensure };
