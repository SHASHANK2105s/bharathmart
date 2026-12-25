'use strict';

/**
 * Startup-friendly assignment policy (13 Dec 2026, owner brief "Inside Sales automation, validation and assignment").
 *
 * ONE place that decides which Sales Engineers are eligible for a confirmed SALES enquiry. Every intake and assignment
 * path already goes through routes/leads.stateSalesStaffIds -> here (manual New Enquiry, provider webhooks, import, the
 * retry sweep, language handover, manual assign / reassign, eligible-engineer preview), so there is no second engine.
 *
 *   Machine requirement   specific  -> the engineer's product coverage (unchanged rule)
 *                         not_sure  -> "Not Sure / Need Guidance": only engineers with "Accept General / Unknown Machine
 *                                      Enquiries" switched on
 *                         others    -> "Others - Machine Not Listed": same general-enquiry engineers. A typed machine name
 *                                      that is not in any master keeps its text; an engineer whose product coverage already
 *                                      matches it stays eligible (nothing is narrowed), general engineers are added.
 *   Location              verified city   -> normal city coverage (All Cities or that city). A known city is never bypassed.
 *                         city missing    -> state-level fallback ON: every engineer covering any city of that verified state
 *                                            fallback OFF: only engineers with All Cities for that state
 *                         city -> state   -> only from a unique verified city (or spelling variation) match
 *                         PIN             -> only from the verified PIN master, and only when it maps to one city
 *                         conflict / unknown / ambiguous -> no assignment; Location Verification queue
 * Availability (active account, today's check-in, status Active, approved leave) and the lowest-workload + fair-rotation
 * choice stay in routes/leads.pickLeastLoadedStaff, unchanged.
 */
const db = require('../db');

const NOT_SURE = 'Not Sure / Need Guidance';
const OTHERS = 'Others — Machine Not Listed';
// The New Enquiry form's fixed list (public/js/app.js PRODUCTS) - known machine names even when the price list is empty.
const FORM_PRODUCTS = ['Auto Pouch Packing Machine', 'Filling Machine', 'Labeling Machine', 'Capping Machine', 'Carton Sealer', 'Shrink Wrap Machine', 'Spare Parts', 'AMC / Service Only'];

let ready = false;
function ensureSchema() {
  if (ready) return;
  const add = (table, col, type) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (cols.length && !cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  // All additive and nullable / defaulted: existing records and screens are unaffected.
  add('leads', 'machine_requirement', 'TEXT');      // specific | not_sure | others
  add('leads', 'machine_description', 'TEXT');      // the customer's own words / original machine name
  add('leads', 'assignment_basis', 'TEXT');         // city | all_cities | state_fallback (+ :general)
  add('leads', 'location_basis', 'TEXT');           // verified | spelling_corrected | state_from_city | pin_mapping | state_only
  add('leads', 'original_location', 'TEXT');        // JSON of the submitted city / state / PIN when the CRM changed them
  add('leads', 'name_missing', 'INTEGER NOT NULL DEFAULT 0');
  add('leads', 'coverage_mismatch', 'TEXT');        // set when newly learnt city / machine is outside the owner's coverage
  add('leads', 'coverage_mismatch_at', 'INTEGER');
  add('leads', 'referred_from', 'TEXT');            // AMC / spare-parts referral made from a sales enquiry
  add('leads', 'referral_type', 'TEXT');
  add('users', 'accepts_general_enquiries', 'INTEGER NOT NULL DEFAULT 0');
  add('assignment_history', 'basis', 'TEXT');
  ready = true;
}

const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
const blank = (v) => v === undefined || v === null || !String(v).trim();
function canonicalState(v) { try { return require('../routes/settings').canonicalState(v) || null; } catch (_) { return null; } }

/* ------------------------------------------------------------------ settings */
function rules() {
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key='assignment_rules'").get(); return r ? (JSON.parse(r.value || '{}') || {}) : {}; } catch (_) { return {}; }
}
/** State-level fallback is OFF unless management switches it on (Super Admin, with a reason). */
function stateFallbackEnabled() { return rules().state_level_fallback === true; }

/* ------------------------------------------------------------------ machine requirement */
function isNotSure(p) { const k = norm(p); return k === norm(NOT_SURE) || ['not sure', 'need guidance', 'not sure / need guidance', 'unknown', 'not known', 'any'].includes(k); }
function isOthers(p) { const k = norm(p); return k === norm(OTHERS) || k === 'others' || k === 'other' || k.startsWith('others —') || k.startsWith('others -') || k === 'machine not listed'; }
let knownCache = { at: 0, set: null };
function knownMachines() {
  if (knownCache.set && Date.now() - knownCache.at < 30000) return knownCache.set;
  const s = new Set(FORM_PRODUCTS.map(norm));
  try { require('./dropdown-lists').allValues('product_categories').forEach((v) => s.add(norm(v))); } catch (_) { /* list not readable */ }
  try { db.prepare("SELECT product_name, product_code, category FROM product_price_list WHERE is_active=1").all().forEach((r) => [r.product_name, r.product_code, r.category].forEach((v) => { if (!blank(v)) s.add(norm(v)); })); } catch (_) { /* no price list */ }
  try { db.prepare("SELECT DISTINCT product_family FROM sales_engineer_product_coverage WHERE product_family != '*'").all().forEach((r) => s.add(norm(r.product_family))); } catch (_) { /* coverage not created yet */ }
  knownCache = { at: Date.now(), set: s };
  return s;
}
/** Which of the three machine kinds a product value is. Never renames a machine. */
function machineKind(product) {
  if (blank(product) || isNotSure(product)) return 'not_sure';
  if (isOthers(product)) return 'others';
  return knownMachines().has(norm(product)) ? 'specific' : 'unlisted';
}
/**
 * Classifies a confirmed sales enquiry's machine. Returns the product value to store (the label for Not Sure / Others
 * chosen from the list; the customer's own text for an unlisted machine), the kind and the description to keep.
 */
function classifyMachine(product, description) {
  const desc = blank(description) ? null : String(description).trim().slice(0, 500);
  const kind = machineKind(product);
  if (kind === 'not_sure') return { kind: 'not_sure', product: NOT_SURE, description: desc };
  if (kind === 'others') return { kind: 'others', product: OTHERS, description: desc };
  if (kind === 'unlisted') return { kind: 'others', product: String(product).trim(), description: desc || String(product).trim() };
  return { kind: 'specific', product: String(product).trim(), description: desc };
}
function machineLabel(lead) {
  const k = lead && lead.machine_requirement;
  if (k === 'not_sure') return NOT_SURE;
  if (k === 'others') return OTHERS;
  return null;
}

/* ------------------------------------------------------------------ location */
function locs() { return require('./verified-india-locations'); }
function pinCities(pin) {
  try {
    const clean = require('./india-places').cleanPin(pin); if (!clean) return [];
    locs().ensureSchema();
    return db.prepare(`SELECT DISTINCT m.state, m.city FROM india_location_pins p JOIN india_location_master m ON m.id=p.location_id
      WHERE p.pincode=? AND p.verification_status='verified' AND m.verification_status='verified'`).all(clean);
  } catch (_) { return []; }
}
/**
 * Works out a verified state (and city when known) for assignment. Never invents a city, never overwrites a conflict.
 * Returns { ok, state, city, basis, changed, reason_code, reason }.
 */
function resolveLocation({ city = null, state = null, pincode = null } = {}) {
  const rawCity = blank(city) ? '' : String(city).trim();
  const rawState = blank(state) ? '' : String(state).trim();
  const canonical = rawState ? canonicalState(rawState) : null;
  if (rawState && !canonical) return { ok: false, reason_code: 'unknown_state', reason: 'The state is not one of the operating states.' };
  const pins = pinCities(pincode);
  const pinStates = [...new Set(pins.map((p) => p.state))];
  if (canonical && pinStates.length && !pinStates.includes(canonical)) return { ok: false, reason_code: 'pincode_state_mismatch', reason: 'The PIN code points to a different state than the entered state.' };
  if (rawCity) {
    const candidates = locs().cityCandidates(rawCity);
    if (canonical) {
      const resolved = locs().resolveCity(rawCity, canonical);
      if (resolved) {
        if (pins.length && !pins.some((p) => p.state === canonical && norm(p.city) === norm(resolved))) return { ok: false, reason_code: 'pincode_city_mismatch', reason: 'The city and PIN code point to different verified locations.' };
        return { ok: true, state: canonical, city: resolved, basis: resolved === rawCity && canonical === rawState ? 'verified' : 'spelling_corrected', changed: resolved !== rawCity };
      }
      if (candidates.length) return { ok: false, reason_code: candidates.length === 1 ? 'city_state_mismatch' : 'ambiguous_city_state', reason: candidates.length === 1 ? `${rawCity} is a verified city in ${candidates[0].state}, not ${canonical}.` : 'This city name appears in more than one state.' };
      return { ok: false, reason_code: 'unknown_city', reason: `"${rawCity}" is not in the verified city list for ${canonical}; the spelling could not be confirmed.` };
    }
    if (candidates.length === 1) {
      if (pins.length && !pins.some((p) => p.state === candidates[0].state && norm(p.city) === norm(candidates[0].city))) return { ok: false, reason_code: 'pincode_city_mismatch', reason: 'The city and PIN code point to different verified locations.' };
      return { ok: true, state: candidates[0].state, city: candidates[0].city, basis: 'state_from_city', changed: true };
    }
    if (candidates.length > 1) return { ok: false, reason_code: 'ambiguous_city_state', reason: 'This city name appears in more than one state; confirm the state.' };
    return { ok: false, reason_code: 'unknown_city', reason: `"${rawCity}" is not in the verified city list and no state was given.` };
  }
  // No city.
  if (pins.length === 1) {
    if (canonical && pins[0].state !== canonical) return { ok: false, reason_code: 'pincode_state_mismatch', reason: 'The PIN code points to a different state than the entered state.' };
    return { ok: true, state: pins[0].state, city: pins[0].city, basis: 'pin_mapping', changed: true };
  }
  if (canonical) return { ok: true, state: canonical, city: null, basis: 'state_only', changed: canonical !== rawState };
  if (pinStates.length === 1) return { ok: true, state: pinStates[0], city: null, basis: 'state_only', changed: true, note: 'The PIN code maps to more than one city, so only the state was used.' };
  return { ok: false, reason_code: pins.length ? 'ambiguous_pincode' : 'missing_city_state', reason: pins.length ? 'The PIN code maps to more than one state.' : 'State and city are both missing and could not be identified.' };
}

/* ------------------------------------------------------------------ eligibility */
function coverageRows(userId, state) {
  return db.prepare('SELECT city, all_cities FROM sales_engineer_state_coverage WHERE user_id=? AND state=?').all(userId, state);
}
/**
 * Coverage eligibility (before availability). Returns { ids, basis, why }.
 * basis: 'city' | 'all_cities' | 'state_fallback'; ':general' is appended when only the general-enquiry flag qualifies.
 */
function eligibility({ state, city, product } = {}) {
  ensureSchema();
  const coverage = require('./sales-engineer-coverage');
  coverage.ensureSchema();
  const places = require('./india-places');
  const canonical = canonicalState(state);
  if (!canonical) return { ids: [], basis: null, why: 'Location needs verification: no verified state.' };
  let resolvedCity = null;
  if (!blank(city)) {
    resolvedCity = coverage.resolveCity(city, canonical);
    if (!resolvedCity) return { ids: [], basis: null, why: `Location needs verification: "${String(city).trim()}" is not a verified city in ${canonical}.` };
  }
  const fallback = stateFallbackEnabled();
  const staff = db.prepare("SELECT id, COALESCE(accepts_general_enquiries,0) AS general FROM users WHERE role='staff' AND tier='sales_engineer' AND is_active=1").all();
  const inState = staff.filter((u) => coverageRows(u.id, canonical).length);
  if (!inState.length) return { ids: [], basis: null, why: `No Sales Engineer is configured for ${canonical}.` };
  let located; let basis;
  if (resolvedCity) {
    located = inState.filter((u) => coverageRows(u.id, canonical).some((r) => Number(r.all_cities) === 1 || places.key(r.city) === places.key(resolvedCity)));
    basis = 'city';
    if (!located.length) return { ids: [], basis, why: `No Sales Engineer covers ${resolvedCity}, ${canonical}.` };
  } else if (fallback) {
    located = inState; basis = 'state_fallback';
  } else {
    located = inState.filter((u) => coverageRows(u.id, canonical).some((r) => Number(r.all_cities) === 1));
    basis = 'all_cities';
    if (!located.length) return { ids: [], basis, why: `City not provided and state-level fallback is off: nobody has All Cities coverage for ${canonical}.` };
  }
  const kind = machineKind(product);
  const leadLike = { state: canonical, city: resolvedCity, product };
  let ids; let general = false;
  if (kind === 'specific') {
    ids = located.filter((u) => productMatches(u.id, leadLike)).map((u) => u.id);
    if (!ids.length) return { ids, basis, why: `No Sales Engineer in ${canonical} is configured for "${product}".` };
  } else if (kind === 'unlisted') {
    const byProduct = located.filter((u) => productMatches(u.id, leadLike)).map((u) => u.id);
    const byGeneral = located.filter((u) => Number(u.general) === 1).map((u) => u.id);
    ids = [...new Set([...byProduct, ...byGeneral])];
    general = !byProduct.length && byGeneral.length > 0;
    if (!ids.length) return { ids, basis, why: `No general-enquiry Sales Engineer is available in ${canonical} for an unlisted machine.` };
  } else {
    // Not Sure / Others / blank (records saved before 13 Dec): an engineer set up for All products handles any machine,
    // so they qualify; "Accept General / Unknown Machine Enquiries" adds engineers whose product list is limited.
    // (13 Dec owner feedback: the New Enquiry engineer list was empty because nobody had the new flag yet.)
    ids = located.filter((u) => Number(u.general) === 1 || productMatches(u.id, leadLike)).map((u) => u.id);
    general = !blank(product);
    if (!ids.length) return { ids, basis, why: `No Sales Engineer in ${canonical} handles all products or accepts general / unknown-machine enquiries.` };
  }
  return { ids, basis: general ? `${basis}:general` : basis, why: null };
}
/**
 * For the New Enquiry picker: every active Sales Engineer with coverage in the state, each with `eligible` and, when
 * not, a short reason (coverage / machine). Availability is added by the caller (pickLeastLoadedStaff).
 */
function stateRoster({ state, city, product } = {}) {
  ensureSchema();
  const coverage = require('./sales-engineer-coverage'); coverage.ensureSchema();
  const places = require('./india-places');
  const canonical = canonicalState(state); if (!canonical) return [];
  const elig = eligibility({ state: canonical, city, product });
  const ok = new Set(elig.ids.map(Number));
  const resolvedCity = blank(city) ? null : coverage.resolveCity(city, canonical);
  const kind = machineKind(product);
  return db.prepare("SELECT id, name, COALESCE(accepts_general_enquiries,0) AS general FROM users WHERE role='staff' AND tier='sales_engineer' AND is_active=1").all()
    .filter((u) => coverageRows(u.id, canonical).length)
    .map((u) => {
      if (ok.has(Number(u.id))) return { id: u.id, name: u.name, eligible: true, why_not: null };
      const rows = coverageRows(u.id, canonical);
      const allCities = rows.some((r) => Number(r.all_cities) === 1);
      let why;
      if (!blank(city) && !resolvedCity) why = 'City not verified yet';
      else if (resolvedCity && !allCities && !rows.some((r) => places.key(r.city) === places.key(resolvedCity))) why = `Does not cover ${resolvedCity}`;
      else if (!resolvedCity && !allCities && !stateFallbackEnabled()) why = 'City not given and this engineer covers only some cities';
      else if (kind === 'specific') why = `Not set up for "${product}"`;
      else why = 'Limited product list and does not accept general / unknown-machine enquiries';
      return { id: u.id, name: u.name, eligible: false, why_not: why };
    });
}
function productMatches(userId, lead) {
  // Same rule as services/sales-engineer-coverage.isEligible's product check (kept there; called through isEligible).
  const coverage = require('./sales-engineer-coverage');
  if (typeof coverage.productMatches === 'function') return coverage.productMatches(userId, lead);
  return coverage.isEligible(userId, lead.state, lead.city || '__none__', lead);
}

/* ------------------------------------------------------------------ wording */
const BASIS_LABEL = {
  city: 'City coverage', all_cities: 'All Cities coverage (city not provided)', state_fallback: 'State-Level Fallback (city not provided)',
  'city:general': 'General Machine Enquiry', 'all_cities:general': 'General Machine Enquiry · All Cities (city not provided)',
  'state_fallback:general': 'General Machine Enquiry · State-Level Fallback', manual: 'Manual assignment',
};
function basisLabel(b) { return BASIS_LABEL[b] || null; }
const REASON_LABEL = {
  initial_assign: 'Initial Automatic Assignment', reassign: 'Reassignment', manual_reassign: 'Manual Reassignment', manual_assign: 'Manual Assignment',
  sla_breach: 'First Contact Deadline Missed', language_reassign: 'Language Reassignment', language_handover: 'Language Reassignment',
  owner_handover_unassigned: 'Owner handover - no eligible engineer', availability_retry: 'Availability-Based Retry', no_answer_handover: 'No-answer handover',
  dealer_rep: 'Dealer representative', state_head_reassign: 'State Head reassignment',
};
/** One readable line for an assignment_history row; the machine-readable code stays in the row. */
function historyLabel(h) {
  if (!h) return '';
  if (!h.new_owner_id) return h.reason === 'owner_handover_unassigned' ? REASON_LABEL.owner_handover_unassigned : 'No Eligible Engineer';
  const method = String(h.method || '').toLowerCase();
  let base = REASON_LABEL[h.reason] || null;
  if (!base) base = method === 'manual' ? (h.previous_owner_id ? 'Manual Reassignment' : 'Manual Assignment') : (h.previous_owner_id ? 'Automatic Reassignment' : 'Initial Automatic Assignment');
  if (method === 'manual' && h.reason === 'initial_assign') base = 'Manual Assignment';
  if (/language/i.test(String(h.detail || '')) && method !== 'manual') base = 'Language Reassignment';
  if (/^auto-assigned:/i.test(String(h.detail || '')) && h.reason === 'initial_assign') base = 'Availability-Based Retry';
  const parts = [base];
  if (/lowest workload/i.test(String(h.detail || ''))) parts.push('Lowest Workload');
  const bl = basisLabel(h.basis); if (bl && h.basis !== 'city' && h.basis !== 'manual') parts.push(bl);
  if (/dealer/i.test(String(h.detail || ''))) parts.push('Dealer representative');
  return parts.join(' · ');
}

/* ------------------------------------------------------------------ follow-up for e-mail-only enquiries */
/** An enquiry with no usable phone gets an e-mail first-contact task instead of an impossible call. Idempotent. */
function ensureEmailFollowUp(leadId, ownerId) {
  try {
    const lead = db.prepare('SELECT id, phone, email, sla_deadline FROM leads WHERE id=?').get(leadId);
    if (!lead || !ownerId || String(lead.phone || '').replace(/\D/g, '').length >= 7 || blank(lead.email)) return null;
    const now = Date.now();
    const open = db.prepare("SELECT id FROM tasks WHERE lead_id=? AND type='Email Follow-up' AND status IN ('open','scheduled','overdue') LIMIT 1").get(leadId);
    const due = Number(lead.sla_deadline) || now + 4 * 3600000;
    const dueDate = new Date(due + 5.5 * 3600000).toISOString().slice(0, 10);
    if (open) { db.prepare('UPDATE tasks SET owner_id=?, updated_at=? WHERE id=?').run(ownerId, now, open.id); return open.id; }
    const id = db.nextSequentialId('tasks', 'TSK-');
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, next_action, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, leadId, 'Email Follow-up', ownerId, dueDate, due,
      `First contact by e-mail: this enquiry has no phone number. Write to ${lead.email}.`, 'Send first e-mail', 'scheduled', now, now);
    return id;
  } catch (e) { console.warn('[assignment-policy] e-mail follow-up not created:', e.message); return null; }
}

/* ------------------------------------------------------------------ coverage mismatch after new details */
/**
 * After the Sales Engineer learns the real city / machine: if the current owner is no longer eligible, flag it for
 * Inside Sales / the manager. Never transfers the enquiry (no authorised automatic rule exists for an active enquiry).
 */
function checkOwnerCoverage(leadId, actorId) {
  ensureSchema();
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!lead || !lead.owner_id || ['won', 'lost', 'closed', 'converted'].includes(String(lead.status || '').toLowerCase())) return null;
  const owner = db.prepare('SELECT id, name, tier FROM users WHERE id=?').get(lead.owner_id);
  if (!owner || owner.tier !== 'sales_engineer') return null;
  const e = eligibility({ state: lead.state, city: lead.city, product: lead.product });
  const ok = e.ids.map(Number).includes(Number(owner.id));
  if (ok) {
    if (lead.coverage_mismatch) db.prepare('UPDATE leads SET coverage_mismatch=NULL, coverage_mismatch_at=NULL WHERE id=?').run(lead.id);
    return { mismatch: false };
  }
  const why = `${owner.name} does not normally cover ${[lead.city, lead.state].filter(Boolean).join(', ') || 'this location'}${lead.product ? ` / ${lead.product}` : ''}. Kept with ${owner.name}; review whether a specialist should help or take over.`;
  const fresh = lead.coverage_mismatch !== why;
  db.prepare('UPDATE leads SET coverage_mismatch=?, coverage_mismatch_at=COALESCE(coverage_mismatch_at, ?) WHERE id=?').run(why, Date.now(), lead.id);
  // Reuse the existing Assignment exceptions queue (services/inside-sales-corrections) - one open row per enquiry.
  try {
    require('./inside-sales-corrections').ensureSchema();
    if (!db.prepare("SELECT id FROM lead_assignment_exceptions WHERE lead_id=? AND status='open'").get(lead.id)) {
      db.prepare(`INSERT INTO lead_assignment_exceptions(lead_id,owner_id,old_state,old_city,new_state,new_city,reason,status,created_at)
        VALUES(?,?,?,?,?,?,?,'open',?)`).run(lead.id, owner.id, null, null, lead.state || null, lead.city || null,
        `Newly identified ${lead.city ? 'city' : 'details'}${lead.product ? ' / machine' : ''} outside the current Sales Engineer's coverage. No reassignment was made.`, Date.now());
    }
  } catch (_) { /* the flag on the enquiry is still set */ }
  if (fresh) {
    try { require('../routes/audit-log').audit(actorId || null, 'lead_coverage_mismatch_flagged', 'lead', lead.id, { owner_id: owner.id, city: lead.city, state: lead.state, product: lead.product }); } catch (_) {}
    try {
      const { insertNotification } = require('../routes/notifications');
      const recipients = db.prepare("SELECT id FROM users WHERE is_active=1 AND (tier='inside_sales' OR (tier IN ('sales_manager','state_head') AND state=?))").all(lead.state || '');
      recipients.forEach((u) => insertNotification('lead_coverage_mismatch', 0, { entity_id: `${lead.id}:coverage:${u.id}:${lead.city || ''}:${lead.product || ''}`, lead_id: lead.id, user_id: u.id, due_at: null,
        title: `Coverage check: ${lead.id}`, message: why }));
    } catch (_) {}
  }
  return { mismatch: true, reason: why };
}

/* ------------------------------------------------------------------ existing held enquiries (brief s23) */
/** Read-only: unassigned enquiries held only for a missing machine / city that the revised rules would now route. */
function heldPreview() {
  ensureSchema();
  try { require('./lead-details-intake').ensureSchema(); } catch (_) {}
  const rows = db.prepare(`SELECT * FROM leads WHERE owner_id IS NULL AND COALESCE(details_missing,0)=1 AND LOWER(COALESCE(status,'new'))='new'
    AND COALESCE(request_type,'sales')='sales' AND COALESCE(duplicate_hold,0)=0 ORDER BY created_at ASC LIMIT 500`).all();
  const leads = require('../routes/leads');
  return rows.map((l) => {
    const loc = resolveLocation({ city: l.city, state: l.state, pincode: l.pincode });
    if (!loc.ok) return { id: l.id, name: l.name, would: 'stay', why: `Location needs verification: ${loc.reason}` };
    const machine = classifyMachine(l.product, l.machine_description);
    const e = eligibility({ state: loc.state, city: loc.city, product: machine.product });
    if (!e.ids.length) return { id: l.id, name: l.name, would: 'stay', why: e.why };
    const pick = leads.pickLeastLoadedStaff(null, e.ids);
    return { id: l.id, name: l.name, state: loc.state, city: loc.city, machine: machine.product, would: pick ? 'assign' : 'wait',
      to: pick ? pick.name : null, basis: basisLabel(e.basis), why: pick ? pick.assign_reason : 'All eligible engineers are unavailable right now.' };
  });
}
/** Applies the preview: releases the old hold and assigns through the shared locked path. Super Admin, with a reason. */
function reevaluateHeld(actorId, reason) {
  ensureSchema();
  const done = [];
  for (const p of heldPreview()) {
    if (p.would === 'stay') continue;
    const l = db.prepare('SELECT * FROM leads WHERE id=?').get(p.id);
    const loc = resolveLocation({ city: l.city, state: l.state, pincode: l.pincode });
    const machine = classifyMachine(l.product, l.machine_description);
    db.prepare(`UPDATE leads SET details_missing=0, details_missing_fields=NULL, state=?, city=?, product=?, machine_requirement=?,
      machine_description=COALESCE(machine_description, ?), location_basis=? WHERE id=? AND owner_id IS NULL`).run(loc.state, loc.city, machine.product, machine.kind, machine.description, loc.basis, l.id);
    try { require('../routes/audit-log').audit(actorId, 'lead_hold_reevaluated', 'lead', l.id, { reason, before: { product: l.product, city: l.city, state: l.state }, after: { product: machine.product, city: loc.city, state: loc.state } }); } catch (_) {}
    const out = require('./lead-assignment').assignExisting(l.id, { actorId, method: 'auto', historyReason: 'initial_assign', reassignmentType: 'AUTO', requireUnassigned: true, reason });
    done.push({ id: l.id, assigned: !!(out && out.assigned), owner_id: out && out.employee ? out.employee.id : null });
  }
  return done;
}

module.exports = {
  NOT_SURE, OTHERS, FORM_PRODUCTS, ensureSchema, stateFallbackEnabled, machineKind, classifyMachine, machineLabel,
  resolveLocation, eligibility, stateRoster, basisLabel, historyLabel, ensureEmailFollowUp, checkOwnerCoverage, heldPreview, reevaluateHeld,
};
