'use strict';
/**
 * Inside Sales intake workflow (11 Dec 2026, owner-approved workflow corrections 1 and 2).
 *
 *   Enquiry received -> identify request type (Sales / Service / AMC / unclear)
 *     Service  -> Service Desk ticket (routes/service-complaints.js createComplaintRecord, the existing workflow)
 *     AMC      -> AMC Coordinator Desk request (the existing "New AMC requests" queue reads category AMC_REQUEST)
 *     Unclear  -> "Request type to confirm" review queue on the Enquiry Desk (authorised classification)
 *     Sales    -> duplicate check -> possible duplicate HELD for Inside Sales review, otherwise the shared assignment.
 *
 * One module, used by every intake path (webhook / portals / e-mail / WhatsApp / chatbot / manual entry / dealer portal /
 * Excel import), so the rules cannot drift between sources. Nothing here deletes or merges a record: a held enquiry keeps
 * its own row, source, time and submitted text; resolutions are columns plus audit rows.
 */
const crypto = require('crypto');
const db = require('../db');

const POLICY_KEY = 'inside_sales_intake_policy';
const DEFAULT_POLICY = Object.freeze({
  duplicate: { hold_before_assignment: true, window_days: 30, replay_window_hours: 24 },
  routing: {
    unclear_to_review: true,
    service_keywords: ['complaint', 'breakdown', 'not working', 'repair', 'service visit', 'service request', 'technician', 'machine stopped', 'warranty claim'],
    amc_keywords: ['amc', 'annual maintenance', 'maintenance contract'],
  },
});
const CLOSED = ['won', 'lost', 'closed', 'converted'];
const SERVICE_ONLY_PRODUCT = 'AMC / Service Only';

let ready = false;
function ensureSchema() {
  if (ready) return;
  const cols = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
  const add = [
    ['request_type', 'TEXT'], ['routing_status', 'TEXT'], ['routing_note', 'TEXT'], ['routed_ref', 'TEXT'],
    ['duplicate_hold', 'INTEGER DEFAULT 0'], ['duplicate_of', 'TEXT'], ['duplicate_resolution', 'TEXT'],
    ['duplicate_resolved_by', 'INTEGER'], ['duplicate_resolved_at', 'INTEGER'], ['related_lead_id', 'TEXT'], ['intake_fingerprint', 'TEXT'],
  ];
  for (const [c, t] of add) if (!cols.has(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_intake_fingerprint ON leads(intake_fingerprint)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_duplicate_hold ON leads(duplicate_hold)');
  ready = true;
}

/* ------------------------------------------------------------------ policy (Super Admin) */
function cleanList(v, fallback) {
  if (!Array.isArray(v)) return [...fallback];
  return [...new Set(v.map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.length >= 2 && x.length <= 40))].slice(0, 30);
}
function getPolicy() {
  let raw = null;
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(POLICY_KEY); raw = r ? JSON.parse(r.value) : null; } catch (_) { raw = null; }
  const d = { ...DEFAULT_POLICY.duplicate, ...((raw && raw.duplicate) || {}) };
  const r = { ...DEFAULT_POLICY.routing, ...((raw && raw.routing) || {}) };
  const num = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt; };
  return {
    duplicate: { hold_before_assignment: d.hold_before_assignment !== false, window_days: num(d.window_days, 1, 365, 30), replay_window_hours: num(d.replay_window_hours, 1, 168, 24) },
    routing: {
      service_to_service_desk: true, amc_to_amc_desk: true, // fixed by the owner's decision; shown, not switchable
      unclear_to_review: r.unclear_to_review !== false,
      service_keywords: cleanList(r.service_keywords, DEFAULT_POLICY.routing.service_keywords),
      amc_keywords: cleanList(r.amc_keywords, DEFAULT_POLICY.routing.amc_keywords),
    },
  };
}
function validatePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Submit the intake policy.';
  const d = input.duplicate || {}; const r = input.routing || {};
  if (typeof d.hold_before_assignment !== 'boolean') return 'Choose whether possible duplicates are held for review.';
  if (!Number.isInteger(Number(d.window_days)) || Number(d.window_days) < 1 || Number(d.window_days) > 365) return 'The duplicate window must be 1 to 365 days.';
  if (!Number.isInteger(Number(d.replay_window_hours)) || Number(d.replay_window_hours) < 1 || Number(d.replay_window_hours) > 168) return 'The repeat-delivery window must be 1 to 168 hours.';
  if (typeof r.unclear_to_review !== 'boolean') return 'Choose whether unclear requests go to the review queue.';
  for (const k of ['service_keywords', 'amc_keywords']) {
    if (!Array.isArray(r[k]) || !r[k].length || r[k].length > 30) return 'Give 1 to 30 words for each request type.';
    if (r[k].some((w) => typeof w !== 'string' || w.trim().length < 2 || w.trim().length > 40)) return 'Each word must be 2 to 40 characters.';
  }
  return null;
}
function savePolicy(input, actorId) {
  const error = validatePolicy(input); if (error) return { status: 400, error };
  const previous = getPolicy();
  const value = {
    duplicate: { hold_before_assignment: input.duplicate.hold_before_assignment, window_days: Number(input.duplicate.window_days), replay_window_hours: Number(input.duplicate.replay_window_hours) },
    routing: { unclear_to_review: input.routing.unclear_to_review, service_keywords: cleanList(input.routing.service_keywords, []), amc_keywords: cleanList(input.routing.amc_keywords, []) },
  };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(POLICY_KEY, JSON.stringify(value), actorId, Date.now());
  require('../routes/audit-log').audit(actorId, 'inside_sales_intake_policy_changed', 'app_settings', POLICY_KEY, { previous, new: getPolicy() });
  return { status: 200, policy: getPolicy() };
}

/* ------------------------------------------------------------------ request type */
const hit = (text, words) => words.find((w) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i').test(text));
// 23 Dec 2026 (Inside Sales audit DEF-IS-27): built-in after-sales signals, always applied on top of the Super Admin's words,
// so every intake path (webhook, portals, manual entry, dealer, import, and WhatsApp / e-mail after services/lead-classifier)
// reads "spare parts", "broken", "machine stopped", "warranty claim", "error code", "overhaul" or "troubleshoot" the same way
// (a plain "warranty" or "stopped" in a purchase question is not an after-sales signal). A saved
// policy written before these words existed cannot switch them off.
const BUILT_IN_SERVICE_SIGNALS = ['spare part', 'spare parts', 'replacement part', 'replacement parts', 'broken', 'broken down', 'break down', 'breakdown', 'machine stopped', 'has stopped', 'stopped working',
  'not working', 'jammed', 'warranty claim', 'under warranty', 'warranty repair', 'error code', 'fault code', 'alarm tripping', 'overhaul', 'troubleshoot', 'troubleshooting', 'repair', 'servicing', 'technician', 'service engineer', 'service complaint'];
const serviceHit = (text, policy) => hit(text, policy.routing.service_keywords) || hit(text, BUILT_IN_SERVICE_SIGNALS);
/**
 * classify({ request_type, category, campaign, product, text }) -> { type: sales|service|amc|review, reason, confident }
 * An explicit, valid request type (manual entry, chatbot ticket, dealer request) wins. Then the provider's category /
 * campaign. Then the configured words in the product and message. A machine enquiry that mentions AMC stays Sales (the
 * AMC is part of the sales conversation); a machine enquiry that reads like a complaint is unclear -> review.
 */
function classify(input = {}, policy = getPolicy()) {
  const explicit = String(input.request_type || '').trim().toLowerCase();
  if (['sales', 'service', 'amc'].includes(explicit)) return { type: explicit, reason: 'Request type chosen at entry', confident: true };
  if (explicit === 'review') return { type: 'review', reason: 'The person entering it was not sure of the request type', confident: false };
  const cat = String(input.category || '').trim().toUpperCase();
  const campaign = String(input.campaign || '').trim().toLowerCase();
  if (cat === 'TRIAGE_REQUIRED' || input.triage_required === true) return { type: 'review', reason: 'The source marked this request for classification', confident: false };
  if (cat === 'SERVICE' || cat === 'SERVICE_REQUEST' || cat === 'COMPLAINT') return { type: 'service', reason: `Source category ${cat}`, confident: true };
  if (cat === 'AMC_REQUEST' || cat === 'AMC' || campaign === 'amc request') return { type: 'amc', reason: cat ? `Source category ${cat}` : 'AMC campaign', confident: true };
  const product = String(input.product || '').trim();
  // The generic "AMC / Service Only" product name itself says nothing about which of the two is wanted.
  const text = `${product === SERVICE_ONLY_PRODUCT ? '' : product} ${input.text || ''}`.toLowerCase();
  const s = serviceHit(text, policy);
  const a = hit(text, policy.routing.amc_keywords);
  const machine = product && product !== SERVICE_ONLY_PRODUCT;
  if (machine) {
    if (s) return { type: policy.routing.unclear_to_review ? 'review' : 'sales', reason: `A machine enquiry that also mentions "${s}"`, confident: false };
    return { type: 'sales', reason: a ? `Machine enquiry (mentions "${a}" as part of the purchase)` : 'Machine enquiry', confident: true };
  }
  if (s && !a) return { type: 'service', reason: `Mentions "${s}"`, confident: true };
  if (a && !s) return { type: 'amc', reason: `Mentions "${a}"`, confident: true };
  if (s && a) return { type: 'review', reason: `Mentions both "${s}" and "${a}"`, confident: false };
  if (product === SERVICE_ONLY_PRODUCT) return { type: policy.routing.unclear_to_review ? 'review' : 'service', reason: 'Product "AMC / Service Only" without saying service or AMC', confident: false };
  return { type: 'sales', reason: 'No service or AMC signal', confident: true };
}

/* ------------------------------------------------------------------ replay vs genuine repeat */
const digits = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 12 && d.startsWith('91')) d = d.slice(2); return d || null; };
function fingerprint({ source, phone, email, product, text }) {
  const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return crypto.createHash('sha256').update([norm(source), digits(phone) || '', norm(email), norm(product), norm(text)].join('|')).digest('hex').slice(0, 40);
}
/** A provider re-delivering the SAME submission (same source + same contact + same product + same text) inside the window. */
function findReplay(fp, policy = getPolicy(), now = Date.now()) {
  ensureSchema();
  if (!fp) return null;
  return db.prepare('SELECT id, owner_id, status FROM leads WHERE intake_fingerprint = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1')
    .get(fp, now - policy.duplicate.replay_window_hours * 3600000) || null;
}

/* ------------------------------------------------------------------ possible duplicate hold */
const sameProduct = (a, b) => !a || !b || String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
/**
 * The open enquiry this new one may duplicate: same phone, e-mail or GSTIN, still open, inside the window, and the same
 * product (or either product unknown). An existing customer asking for a DIFFERENT machine, or a customer whose earlier
 * enquiry is closed, is not a duplicate.
 */
function duplicateTarget(lead, policy = getPolicy(), now = Date.now()) {
  ensureSchema();
  if (!policy.duplicate.hold_before_assignment) return null;
  const matches = require('./lead-duplicates').findMatches(lead);
  const since = now - policy.duplicate.window_days * 86400000;
  for (const m of matches) {
    const other = db.prepare('SELECT * FROM leads WHERE id = ?').get(m.lead_id);
    if (!other || CLOSED.includes(String(other.status || '').toLowerCase())) continue;
    if (other.duplicate_resolution === 'duplicate') continue; // itself already closed as a duplicate
    if (['service', 'amc'].includes(other.request_type)) continue;
    if (Number(other.created_at || 0) < since) continue;
    if (!sameProduct(other.product, lead.product)) continue;
    return { lead: other, match_on: m.match_on };
  }
  return null;
}
function holdForDuplicate(leadId, target, actorId = null) {
  ensureSchema();
  const reason = `Held for duplicate review: same ${target.match_on} as open enquiry ${target.lead.id}. Not assigned until Inside Sales decides.`;
  db.prepare("UPDATE leads SET duplicate_hold = 1, duplicate_of = ?, assignment_failure_reason = ? WHERE id = ? AND owner_id IS NULL").run(target.lead.id, reason, leadId);
  require('./lead-duplicates').flagPossibleDuplicates(leadId);
  try { require('../routes/audit-log').audit(actorId, 'lead_duplicate_held', 'lead', leadId, { matched_lead_id: target.lead.id, match_on: target.match_on }); } catch (_) {}
  notifyInsideSales(db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId), 'duplicate_review_needed', `Possible duplicate to review: ${leadId}`,
    `Same ${target.match_on} as open enquiry ${target.lead.id}. It is not assigned until you decide.`);
  return reason;
}

function notifyInsideSales(lead, type, title, message) {
  if (!lead) return 0;
  const state = lead.state || null;
  let ids = db.prepare("SELECT id FROM users WHERE tier = 'inside_sales' AND is_active = 1 AND (? IS NULL OR state IS NULL OR state = ? OR access_scope = 'all_india')").all(state, state).map((u) => u.id);
  if (!ids.length) ids = db.prepare("SELECT id FROM users WHERE tier = 'inside_sales' AND is_active = 1").all().map((u) => u.id);
  const { insertNotification } = require('../routes/notifications');
  ids.forEach((uid) => { try { insertNotification(type, 0, { entity_id: `${lead.id}:${type}:${uid}`, lead_id: lead.id, user_id: uid, title, message }); } catch (_) {} });
  return ids.length;
}

const RESOLUTIONS = {
  genuine_new: 'Genuine new enquiry',
  duplicate: 'Duplicate of the existing enquiry',
  link_repeat: 'Genuine repeat, linked to the existing customer',
  keep_pending: 'Kept pending (not enough information)',
};
/**
 * Inside Sales (or a manager / admin) resolves a held possible duplicate. Never deletes or merges.
 *   genuine_new  -> released; the shared assignment service assigns it (or it waits with the reason)
 *   link_repeat  -> released and linked; offered first to the existing enquiry's owner (same checks), else the shared rule
 *   duplicate    -> closed (status lost, reason "Duplicate enquiry") as a duplicate of the existing enquiry; its submitted text stays on its own record and the
 *                   existing enquiry gets an activity note pointing to it (nothing is overwritten)
 *   keep_pending -> stays held; the reason is recorded
 */
function resolveDuplicate(leadId, user, action, reason, isLeadVisible) {
  ensureSchema();
  const dups = require('./lead-duplicates');
  if (!dups.canReview(user)) return { status: 403, error: 'Only Inside Sales, managers or administrators can review possible duplicates.' };
  if (!RESOLUTIONS[action]) return { status: 400, error: 'Choose a resolution.' };
  const why = String(reason || '').replace(/\s+/g, ' ').trim();
  if (why.length < 5) return { status: 400, error: 'Give a reason (at least 5 characters).' };
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId));
  if (!lead || (isLeadVisible && !isLeadVisible(lead, user))) return { status: 404, error: 'Enquiry not found' };
  if (Number(lead.duplicate_hold) !== 1) return { status: 409, error: 'This enquiry is not waiting for a duplicate review.' };
  const existing = lead.duplicate_of ? db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.duplicate_of) : null;
  const now = Date.now();
  const audit = require('../routes/audit-log').audit;
  const flagDecision = action === 'duplicate' ? 'duplicate' : (action === 'keep_pending' ? null : 'not_duplicate');
  if (flagDecision) {
    db.prepare("UPDATE lead_duplicate_flags SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE status = 'open' AND (lead_id = ? OR matched_lead_id = ?)")
      .run(flagDecision, user.id, now, `${RESOLUTIONS[action]}: ${why}`.slice(0, 500), lead.id, lead.id);
  }
  audit(user.id, 'lead_duplicate_resolved', 'lead', lead.id, { resolution: action, label: RESOLUTIONS[action], reason: why, existing_lead_id: existing ? existing.id : null });
  if (action === 'keep_pending') {
    db.prepare('UPDATE leads SET duplicate_resolution = ?, assignment_failure_reason = ? WHERE id = ?').run('keep_pending', `Held for duplicate review: kept pending - ${why}`.slice(0, 500), lead.id);
    return { status: 200, lead_id: lead.id, resolution: action, held: true };
  }
  if (action === 'duplicate') {
    const lossReason = `Duplicate enquiry: same customer as ${existing ? existing.id : lead.duplicate_of}`;
    db.prepare("UPDATE leads SET duplicate_hold = 0, duplicate_resolution = 'duplicate', duplicate_resolved_by = ?, duplicate_resolved_at = ?, status = 'lost', assignment_failure_reason = NULL WHERE id = ?")
      .run(user.id, now, lead.id);
    // The lost reason lives on the activity trail (the same place the Sales report reads it from).
    try { require('./lead-activity').recordLeadActivity({ leadId: lead.id, eventType: 'duplicate_closed', userId: user.id, channel: 'Enquiry Desk',
      notes: `${lossReason}. ${why}`, metadata: { loss_reason: 'Duplicate enquiry', duplicate_of: existing ? existing.id : lead.duplicate_of } }); } catch (_) {}
    if (existing) {
      try { require('./lead-activity').recordLeadActivity({ leadId: existing.id, eventType: 'repeat_enquiry_linked', userId: user.id, channel: lead.source || 'Enquiry',
        notes: `Repeat submission ${lead.id} (${lead.source || 'unknown source'}) was confirmed as a duplicate of this enquiry. Its details are kept on ${lead.id}.`, metadata: { duplicate_lead_id: lead.id } }); } catch (_) {}
    }
    return { status: 200, lead_id: lead.id, resolution: action, closed: true };
  }
  // genuine_new / link_repeat: release, then the ONE shared assignment service.
  db.prepare('UPDATE leads SET duplicate_hold = 0, duplicate_resolution = ?, duplicate_resolved_by = ?, duplicate_resolved_at = ?, related_lead_id = ?, assignment_failure_reason = NULL WHERE id = ?')
    .run(action, user.id, now, action === 'link_repeat' && existing ? existing.id : null, lead.id);
  const assignment = require('./lead-assignment');
  let outcome = null;
  if (action === 'link_repeat' && existing && existing.owner_id) {
    outcome = assignment.assignExisting(lead.id, { targetId: existing.owner_id, method: 'auto', actorId: user.id, historyReason: 'initial_assign', reassignmentType: 'AUTO',
      detail: `Repeat enquiry linked to ${existing.id}: same Sales Engineer as the existing enquiry`, reason: why, alert: false });
  }
  if (!outcome || !outcome.assigned) {
    outcome = assignment.assignExisting(lead.id, { method: 'auto', actorId: user.id, historyReason: 'initial_assign', reassignmentType: 'AUTO', reason: why });
  }
  if (existing && action === 'link_repeat') {
    try { require('./lead-activity').recordLeadActivity({ leadId: existing.id, eventType: 'repeat_enquiry_linked', userId: user.id, channel: lead.source || 'Enquiry',
      notes: `Genuine repeat enquiry ${lead.id} (${lead.source || 'unknown source'}) from the same customer was linked to this enquiry.`, metadata: { repeat_lead_id: lead.id } }); } catch (_) {}
  }
  const after = db.prepare('SELECT owner_id, assignment_failure_reason FROM leads WHERE id = ?').get(lead.id);
  return { status: 200, lead_id: lead.id, resolution: action, assigned_to: after.owner_id || null, waiting_reason: after.owner_id ? null : after.assignment_failure_reason };
}

/* ------------------------------------------------------------------ assignability (used by every assignment path) */
/** Can this enquiry go to a Sales Engineer now? Held duplicates, Service / AMC requests and unclassified requests cannot. */
function blockReason(lead) {
  if (!lead) return null;
  if (Number(lead.duplicate_hold) === 1) return 'held for duplicate review';
  if (lead.request_type === 'review') return 'request type to confirm';
  if (lead.request_type === 'service') return 'sent to the Service Desk';
  if (lead.request_type === 'amc') return 'sent to the AMC Coordinator Desk';
  return null;
}

/* ------------------------------------------------------------------ routing actions */
function integrationUserId() {
  const row = db.prepare("SELECT id FROM users WHERE email = 'chatbot-integration@technopac.com' AND is_active = 1").get();
  return row ? row.id : null;
}
/** Service request -> a Service Desk ticket through the existing creator. Replays are idempotent (same key, same logger). */
function routeService(fields, actor) {
  const loggedBy = actor && actor.id ? actor.id : integrationUserId();
  if (!loggedBy) return { ok: false, reason: 'The Service Desk integration account is not set up, so this service request is waiting for classification.' };
  const result = require('./service-support').intake(fields.source || 'Enquiry', {
    name: fields.name, phone: fields.phone, email: fields.email, company: fields.company, source: fields.source || 'Enquiry',
    product: fields.product && fields.product !== SERVICE_ONLY_PRODUCT ? fields.product : null,
    state: fields.state, city: fields.city, priority: 'normal', lead_id: fields.lead_id || null,
    complaint: [fields.text, fields.reference ? `Reference: ${fields.reference}` : null, `Received through: ${fields.source || 'Enquiry'}`].filter(Boolean).join('\n').slice(0, 4000) || 'Service request',
    idempotency_key: fields.idempotency_key || null, pincode: fields.pincode || null,
  }, loggedBy, actor && actor.tier ? actor : null);
  if (result.queued) return { ok: true, complaint_id: result.reference, replay: false, owner_id: null, queued: true };
  if (!result.ok) return { ok: false, reason: result.error || 'The Service Desk could not accept this request.' };
  try { require('../routes/audit-log').audit(actor ? actor.id : null, 'request_routed_service', 'service_complaint', result.row.id, { source: fields.source || null, reference: fields.reference || null, lead_id: fields.lead_id || null, replay: !!result.idempotent }); } catch (_) {}
  return { ok: true, complaint_id: result.row.id, replay: !!result.idempotent, owner_id: result.row.owner_id || null };
}
/** AMC request -> the AMC Coordinator Desk (its "New AMC requests" queue reads the enquiry); the state's coordinators are told. */
function markAmc(leadId, actorId = null, note = null) {
  ensureSchema();
  db.prepare("UPDATE leads SET request_type = 'amc', routing_status = 'routed', routed_ref = 'AMC desk', category = 'AMC_REQUEST', status = CASE WHEN status IN ('new','request_pending') THEN 'request_pending' ELSE status END, assignment_failure_reason = NULL, routing_note = COALESCE(?, routing_note) WHERE id = ?")
    .run(note, leadId);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  const all = db.prepare("SELECT id, state FROM users WHERE tier = 'amc_coordinator' AND is_active = 1").all();
  const here = all.filter((u) => String(u.state || '').toLowerCase() === String(lead.state || '').toLowerCase());
  const to = (here.length ? here : all).map((u) => u.id);
  const { insertNotification } = require('../routes/notifications');
  to.forEach((uid) => { try { insertNotification('amc_request_new', 0, { entity_id: `intake:${lead.id}:${uid}`, lead_id: lead.id, user_id: uid,
    title: `New AMC request ${lead.id}: ${lead.company || lead.name}`, message: `${lead.city || lead.state || ''} · received through ${lead.source || 'an enquiry'}` }); } catch (_) {} });
  try { require('../routes/audit-log').audit(actorId, 'request_routed_amc', 'lead', leadId, { source: lead.source, sent_to: to.length }); } catch (_) {}
  return to.length;
}
function markReview(leadId, reason) {
  ensureSchema();
  db.prepare("UPDATE leads SET request_type = 'review', routing_status = 'pending_review', status = CASE WHEN status = 'new' THEN 'request_pending' ELSE status END, assignment_failure_reason = ?, routing_note = ? WHERE id = ? AND owner_id IS NULL")
    .run(`Request type to confirm: ${reason}`.slice(0, 500), reason, leadId);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  notifyInsideSales(lead, 'request_type_review', `Request type to confirm: ${leadId}`, `${reason}. Choose Sales, Service or AMC on the Enquiry Desk.`);
}

const CLASSIFIER_TIERS = ['super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'inside_sales'];
const canClassify = (user) => !!user && (user.role === 'admin' || CLASSIFIER_TIERS.includes(user.tier));
/** Authorised classification of a "Request type to confirm" item. Classification only: no technical service / AMC work. */
function classifyReview(leadId, user, type, reason, isLeadVisible) {
  ensureSchema();
  if (!canClassify(user)) return { status: 403, error: 'You cannot classify requests.' };
  if (!['sales', 'service', 'amc'].includes(type)) return { status: 400, error: 'Choose Sales, Service or AMC.' };
  const why = String(reason || '').replace(/\s+/g, ' ').trim();
  if (why.length < 5) return { status: 400, error: 'Give a reason (at least 5 characters).' };
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId));
  if (!lead || (isLeadVisible && !isLeadVisible(lead, user))) return { status: 404, error: 'Enquiry not found' };
  if (lead.request_type !== 'review') return { status: 409, error: 'This request is not waiting for classification.' };
  const audit = require('../routes/audit-log').audit;
  if (type === 'service') {
    const r = routeService({ name: lead.name, phone: lead.phone, email: lead.email, company: lead.company, source: lead.source, product: lead.product, state: lead.state, city: lead.city,
      text: lead.notes, reference: lead.external_lead_id || lead.id, lead_id: lead.id, idempotency_key: `intake-review:${lead.id}` }, user);
    if (!r.ok) return { status: 400, error: r.reason };
    db.prepare("UPDATE leads SET request_type = 'service', routing_status = 'routed', routed_ref = ?, assignment_failure_reason = NULL WHERE id = ?").run(r.complaint_id, lead.id);
    audit(user.id, 'request_type_classified', 'lead', lead.id, { type, reason: why, service_complaint_id: r.complaint_id });
    return { status: 200, lead_id: lead.id, type, routed_ref: r.complaint_id };
  }
  if (type === 'amc') {
    markAmc(lead.id, user.id, why);
    audit(user.id, 'request_type_classified', 'lead', lead.id, { type, reason: why });
    return { status: 200, lead_id: lead.id, type, routed_ref: 'AMC desk' };
  }
  db.prepare("UPDATE leads SET request_type = 'sales', routing_status = NULL, status = CASE WHEN status = 'request_pending' THEN 'new' ELSE status END, assignment_failure_reason = NULL WHERE id = ?").run(lead.id);
  audit(user.id, 'request_type_classified', 'lead', lead.id, { type, reason: why });
  const fresh = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
  const target = duplicateTarget(fresh);
  if (target) { holdForDuplicate(lead.id, target, user.id); return { status: 200, lead_id: lead.id, type, held_for_duplicate_review: true }; }
  const out = require('./lead-assignment').assignExisting(lead.id, { method: 'auto', actorId: user.id, historyReason: 'initial_assign', reassignmentType: 'AUTO', reason: why });
  return { status: 200, lead_id: lead.id, type, assigned_to: out && out.assigned ? out.employee.id : null };
}

/** Routing status rows for the Enquiry Desk ("Request type to confirm" queue). */
function listReview(user, isLeadVisible) {
  ensureSchema();
  return db.prepare("SELECT * FROM leads WHERE request_type = 'review' AND COALESCE(status,'') NOT IN ('won','lost','closed') ORDER BY created_at ASC LIMIT 1000").all()
    .filter((l) => !isLeadVisible || isLeadVisible(l, user));
}

module.exports = { BUILT_IN_SERVICE_SIGNALS,
  POLICY_KEY, DEFAULT_POLICY, RESOLUTIONS, ensureSchema, getPolicy, validatePolicy, savePolicy, classify, fingerprint, findReplay,
  duplicateTarget, holdForDuplicate, resolveDuplicate, blockReason, routeService, markAmc, markReview, classifyReview, canClassify, listReview, notifyInsideSales,
  integrationUserId, SERVICE_ONLY_PRODUCT,
};
