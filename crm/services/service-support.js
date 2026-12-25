'use strict';
/**
 * Support / Service Coordinator actions (20 Dec 2026, panel 2.10 completion). Built on services/service-ops-core.js
 * (tickets, communication log, notices) and services/service-policy.js (settings, deadlines, coverage).
 *   details      completes a ticket that came in without a state, name, phone, problem or clear machine owner
 *   coverage     records what a person found in the papers when the CRM cannot prove warranty / AMC
 *   calls        calls the customer, records one of 11 outcomes, plans the next call; an unanswered call is never
 *                counted as a first response and never shown as connected
 *   duplicates   flags every possible duplicate (nothing is discarded); a person decides "same complaint" or "new fault"
 *   reopen       window and approval from the settings; the closed cycle is kept as a snapshot
 *   clearances   Accounts confirms the payment of an accepted service estimate; the coordinator only sees the status
 *   feedback     a low rating or an unhappy customer goes to the Service Manager
 *   missed calls service calls nobody answered: the state's coordinators, then the Service Manager
 *   intake       a complaint the database could not store is kept and tried again; it never disappears
 */
const db = require('../db');
const core = require('./service-ops-core');
const policy = require('./service-policy');

const { num, txt, fail, same, isSA, can, audit, names, today, OPEN } = core;
const DAY = 86400000;
const TEAM = ['support', 'service_manager'];
const isTeam = (u) => isSA(u) || (!!u && TEAM.includes(u.tier));
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const row = (id) => db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id);
const needsOf = (t) => { try { const a = JSON.parse(t.needs_check || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
const NEEDS = { name: 'Customer name', phone: 'Phone number', state: 'State', details: 'What the problem is', machine_owner: 'Whose machine it is', wrong_number: 'Correct phone number' };
const superAdmins = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => Number(u.id));

/** Coordinators who answer for this state; a ticket without a state goes to all of them (or the Super Admin, by setting). */
function deskFor(state) {
  if (!state) {
    const all = policy.getRules().unplaced_to === 'super_admin' ? [] : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'support'").all().map((u) => Number(u.id));
    return all.length ? all : superAdmins();
  }
  const here = core.coordinatorsFor(state).map(Number);
  return here.length ? here : superAdmins();
}
/** State Head / Branch Head / Super Admin for a state; the Super Admin when the seat is empty. */
function heads(kind, state) {
  if (kind === 'super_admin') return superAdmins();
  const all = db.prepare('SELECT id, state FROM users WHERE is_active = 1 AND tier = ?').all(kind).filter((u) => same(u.state, state)).map((u) => Number(u.id));
  return all.length ? all : superAdmins();
}
function need(user, id, opts = {}) {
  core.ensureSchema();
  if (!isTeam(user)) fail(403, 'Only the Support Coordinator, the Service Manager and the Super Admin do this');
  if (!can(user, 'service_tickets', 'E')) fail(403, 'Your role needs the service tickets Edit right for this', { module: 'service_tickets' });
  return core.ticketFor(user, id, opts);
}
const noState = (t) => !String(t.state || '').trim();
const clock = (ms) => new Date(Number(ms)).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
/** Owner decision B (21 Dec 2026): one person at a time checks the location of a complaint without a state. */
function holdClaim(user, t) {
  const now = Date.now(); const ttl = policy.getRules().location_claim_minutes * 60000;
  const ch = db.prepare("UPDATE service_complaints SET location_claim_by = ?, location_claim_at = ? WHERE id = ? AND COALESCE(TRIM(state), '') = '' AND (location_claim_by IS NULL OR location_claim_by = ? OR location_claim_at < ?)")
    .run(user.id, now, t.id, user.id, now - ttl);
  if (ch.changes === 1) return now;
  const cur = row(t.id);
  if (!noState(cur)) fail(409, `Another coordinator has just saved the location of this complaint (${cur.state}).`, { code: 'LOCATION_KNOWN' });
  const by = names().get(Number(cur.location_claim_by)) || 'Another coordinator';
  return fail(409, `${by} is checking this location (since ${clock(cur.location_claim_at)}). Choose another complaint.`, { code: 'LOCATION_TAKEN', by });
}
function claimLocation(user, id, body = {}) {
  const t = need(user, id, { location: true });
  if (!noState(t)) fail(409, `The location is already known: ${t.state}`, { code: 'LOCATION_KNOWN' });
  if (body.release) {
    const ch = db.prepare('UPDATE service_complaints SET location_claim_by = NULL, location_claim_at = NULL WHERE id = ? AND location_claim_by = ?').run(t.id, user.id);
    if (ch.changes) audit(user.id, 'service_location_released', 'service_complaint', t.id, {});
    return { ok: true, released: !!ch.changes };
  }
  const at = holdClaim(user, t);
  audit(user.id, 'service_location_taken', 'service_complaint', t.id, {});
  return { ok: true, taken: true, until: at + policy.getRules().location_claim_minutes * 60000, message: `This location check is yours for ${policy.getRules().location_claim_minutes} minutes.` };
}
const LOCATION_FIELDS = ['state', 'city', 'pincode', 'address'];

/* ------------------------------------------------------------------ new ticket: who is told, what is missing */
/** After a ticket of any source is stored. info = { needs, recommended, reason, logger }. */
function announce(t, info = {}) {
  const me = Number((info.logger && info.logger.id) || 0);
  const who = `${t.company || t.name}${t.state ? ` (${t.city ? `${t.city}, ` : ''}${t.state})` : ''}`;
  const label = core.priorityLabel(core.getRules(), t.priority);
  const missing = (info.needs || []).map((k) => NEEDS[k]).filter(Boolean);
  const msg = `${who} via ${t.source || 'CRM'}, ${label}: ${txt(t.complaint, 140)}${missing.length ? `. Missing: ${missing.join(', ')}.` : ''}`;
  core.ringOnce(deskFor(t.state).filter((x) => x !== me), `sc:new:${t.id}`, t.source === 'Dealer / Distributor' ? `Dealer service request: ${t.id}` : `${t.priority === 'urgent' ? 'EMERGENCY: ' : ''}New complaint ${t.id}`, msg, t.lead_id);
  if (t.state && !t.owner_id) {
    core.ringOnce(core.managersFor(t.state).filter((x) => Number(x) !== me), `fwd:${t.id}:0`, `New ticket to review and assign: ${t.id}`,
      `${who}, ${label}. ${info.recommended ? `The CRM recommends ${info.recommended.name}.` : `${info.reason || 'No engineer can be recommended'}.`} ${txt(t.complaint, 120)}`, t.lead_id);
  }
  const copy = policy.getRules().emergency_copy;
  if (t.priority === 'urgent' && copy !== 'none') core.ringOnce(heads(copy, t.state), `emcopy:${t.id}`, `EMERGENCY ticket ${t.id}`, msg, t.lead_id);
}

/* ------------------------------------------------------------------ possible duplicates (every source) */
const wordsOf = (s) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
function alike(a, b) {
  const x = wordsOf(a); const y = wordsOf(b); if (!x.size || !y.size) return 0;
  let k = 0; x.forEach((w) => { if (y.has(w)) k += 1; });
  return k / Math.min(x.size, y.size);
}
const DUP_KIND = { accidental: 'Looks like the same complaint sent twice', other_open: 'The customer already has an open ticket', repeat: 'Same machine had a complaint before (repeat breakdown)' };
/**
 * Compares a ticket with the earlier ones of the same machine or phone number.
 *   accidental  an open ticket of the last hours with the same problem and no different machine
 *   other_open  another open ticket of this machine / customer with a different problem
 *   repeat      a finished ticket on the same machine within the repeat period (information, nothing to decide)
 */
function detectDuplicate(t, rules = policy.getRules()) {
  const d = digits(t.phone); const serial = txt(t.machine_serial_number, 60).toLowerCase();
  if (d.length < 10 && !serial && !t.machine_id) return null;
  const since = num(t.created_at) - Math.max(rules.reopen_window_days, 180) * DAY;
  const list = db.prepare("SELECT * FROM service_complaints WHERE id != ? AND created_at >= ? AND created_at <= ? AND COALESCE(duplicate_decision,'') != 'same' ORDER BY created_at DESC").all(t.id, since, num(t.created_at) + 1);
  const machineOf = (r) => (r.machine_id ? `m${r.machine_id}` : txt(r.machine_serial_number, 60).toLowerCase() || null);
  const mine = machineOf(t);
  const sameMachine = (r) => !!mine && !!machineOf(r) && ((t.machine_id && String(r.machine_id) === String(t.machine_id)) || (!!serial && same(r.machine_serial_number, serial)));
  const otherMachine = (r) => !!mine && !!machineOf(r) && !sameMachine(r);
  const samePhone = (r) => d.length === 10 && digits(r.phone) === d;
  const openRows = list.filter((r) => OPEN.includes(r.status) && (sameMachine(r) || samePhone(r)));
  const twin = openRows.find((r) => !otherMachine(r) && num(t.created_at) - num(r.created_at) <= rules.duplicate_hours * 3600000 && alike(r.complaint, t.complaint) >= 0.6);
  if (twin) return { kind: 'accidental', id: twin.id };
  const other = openRows.find((r) => !otherMachine(r));
  if (other) return { kind: 'other_open', id: other.id };
  const before = list.find((r) => !OPEN.includes(r.status) && sameMachine(r) && num(t.created_at) - num(r.closed_at || r.resolved_at || r.created_at) <= rules.reopen_window_days * DAY);
  return before ? { kind: 'repeat', id: before.id } : null;
}
const finishSideRecords = (ticketId, now) => {
  db.prepare("UPDATE service_visits SET status = 'cancelled', updated_at = ? WHERE service_complaint_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled')").run(now, ticketId);
  db.prepare('UPDATE service_call_outcomes SET callback_done_at = ? WHERE ticket_id = ? AND callback_at IS NOT NULL AND callback_done_at IS NULL').run(now, ticketId);
};
function decideDuplicate(user, id, body = {}) {
  const t = need(user, id);
  if (!t.duplicate_of) fail(409, 'This ticket is not marked as a possible duplicate');
  if (t.duplicate_decision) fail(409, 'This was already decided');
  const decision = ['same', 'new_fault'].includes(body.decision) ? body.decision : null;
  if (!decision) fail(400, 'Choose "Same complaint" or "New fault"');
  const note = txt(body.note, 500); if (note.length < 5) fail(400, 'Write how you know (at least 5 characters)');
  const now = Date.now();
  if (decision === 'new_fault') {
    db.prepare("UPDATE service_complaints SET duplicate_decision = 'new_fault', updated_at = ? WHERE id = ?").run(now, t.id);
    core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: 'internal', kind: 'clarification', summary: `Different from ${t.duplicate_of}: ${note}`, close_open_followups: false });
    audit(user.id, 'service_duplicate_decided', 'service_complaint', t.id, { other: t.duplicate_of, decision, note });
    return { ok: true, decision };
  }
  const other = row(t.duplicate_of);
  if (!other || !OPEN.includes(other.status)) fail(409, `${t.duplicate_of} is already finished, so this complaint must stay open as its own ticket`, { code: 'ORIGINAL_NOT_OPEN' });
  if (!OPEN.includes(t.status)) fail(409, 'This ticket is already finished');
  if (t.status === 'in_progress') fail(409, 'The engineer already works on this ticket');
  db.transaction(() => {
    db.prepare("UPDATE service_complaints SET duplicate_decision = 'same', status = 'closed', closed_at = ?, closed_by = ?, closure_notes = ?, updated_at = ? WHERE id = ?").run(now, user.id, `Same complaint as ${other.id}. ${note}`, now, t.id);
    finishSideRecords(t.id, now);
    db.prepare("INSERT INTO service_comms (entity_type, entity_id, ticket_id, channel, kind, direction, summary, contact_at, recorded_by, recorder_tier, created_at) VALUES ('ticket', ?, ?, 'internal', 'clarification', NULL, ?, ?, ?, ?, ?)")
      .run(other.id, other.id, `Also sent as ${t.id} via ${t.source || 'CRM'}: ${txt(t.complaint, 1200)}`, now, user.id, user.tier || null, now);
    audit(user.id, 'service_duplicate_decided', 'service_complaint', t.id, { other: other.id, decision, note });
    audit(user.id, 'service_duplicate_joined', 'service_complaint', other.id, { from: t.id, note });
  })();
  if (t.owner_id) core.ring([t.owner_id], `dupe:${t.id}`, `Ticket ${t.id} joined with ${other.id}`, `It is the same complaint. Please continue on ${other.id}.`, t.lead_id);
  return { ok: true, decision, joined_to: other.id };
}

/* ------------------------------------------------------------------ complete the details */
function saveDetails(user, id, body = {}) {
  const t = need(user, id, { location: true });
  if (t.status === 'closed') fail(409, 'This ticket is closed');
  const limited = core.locationOnly(t, user);
  if (limited) {
    const other = Object.keys(body).filter((k) => ![...LOCATION_FIELDS, 'reason'].includes(k) && body[k] !== undefined && body[k] !== null && body[k] !== '' && body[k] !== false);
    if (other.length) fail(403, 'Until the location is known you can only fill in the state, city, PIN code and address.', { code: 'LOCATION_FIRST' });
  }
  if (noState(t) && (body.state || body.pincode)) holdClaim(user, t);
  const { canonicalState, branchForState } = require('../routes/settings');
  const next = {};
  const put = (k, v) => { if (v !== undefined && v !== null && v !== '' && String(v) !== String(t[k] || '')) next[k] = v; };
  if (body.name !== undefined) { const v = txt(body.name, 120); if (v.length < 2) fail(400, 'Give the customer name'); put('name', v); }
  if (body.company !== undefined) put('company', txt(body.company, 160));
  if (body.phone !== undefined) { if (digits(body.phone).length !== 10) fail(400, 'Give a 10-digit phone number'); put('phone', txt(body.phone, 20)); }
  if (txt(body.email, 120)) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(txt(body.email, 120))) fail(400, 'This e-mail address is not complete'); put('email', txt(body.email, 120)); }
  if (body.address !== undefined) put('address', txt(body.address, 500));
  if (body.city !== undefined) put('city', txt(body.city, 80));
  if (body.preferred_language) { const l = require('../config/languages').canonicalLanguage(body.preferred_language); if (!l) fail(400, 'Choose a language from the list'); put('preferred_language', l); }
  if (body.installation_date) { if (!policy.isRealDate(String(body.installation_date)) || body.installation_date > today()) fail(400, 'The installation date must be a real date, today or earlier'); put('installation_date', body.installation_date); }
  const places = require('./india-places');
  let pin = null;
  if (txt(body.pincode, 10)) { pin = places.cleanPin(body.pincode); if (!pin) fail(400, 'A PIN code has 6 digits'); put('pincode', pin); }
  let state = body.state ? canonicalState(body.state) : null;
  if (body.state && !state) fail(400, 'Choose a state from the list');
  if (!state && !t.state && pin) { const p = places.pinInfo(pin); state = p ? canonicalState(p.state) : null; if (p && !next.city && !t.city && p.city) next.city = p.city; }
  if (state && state !== t.state) {
    if (t.state && t.owner_id) fail(409, 'An engineer is already assigned. Ask the Service Manager to move the ticket to another state.');
    if (t.state && txt(body.reason, 500).length < 5) fail(400, `Write why the state changes from ${t.state} to ${state}`, { code: 'REASON_REQUIRED' });
    next.state = state; next.branch = branchForState(state);
  }
  if (body.complaint !== undefined) {
    const v = txt(body.complaint, 4000); if (v.length < 10) fail(400, 'Describe the problem (at least 10 characters)');
    if (!needsOf(t).includes('details')) fail(400, 'The customer\'s own words are kept. Add your notes with a call or a remark.');
    put('complaint', v);
  }
  let machine = null;
  if (body.machine_id || txt(body.machine_serial_number, 60)) {
    machine = body.machine_id ? db.prepare('SELECT * FROM machines WHERE id = ?').get(String(body.machine_id)) : db.prepare('SELECT * FROM machines WHERE LOWER(TRIM(serial_number)) = LOWER(?)').get(txt(body.machine_serial_number, 60));
    if (body.machine_id && !machine) fail(404, 'This machine is not in the register');
    if (machine) {
      if (machine.customer_lead_id && t.lead_id && String(machine.customer_lead_id) !== String(t.lead_id) && !body.confirm_owner) {
        const own = db.prepare('SELECT name, company, state FROM leads WHERE id = ?').get(machine.customer_lead_id) || {};
        const show = isSA(user) || user.access_scope === 'all_india' || same(own.state, user.state);
        fail(409, `This machine is registered to ${(show && (own.company || own.name)) || 'another customer'}. Confirm that the customer really uses this machine.`, { code: 'MACHINE_OTHER_CUSTOMER' });
      }
      put('machine_id', machine.id);
      if (machine.serial_number) put('machine_serial_number', machine.serial_number);
      if (!t.product || body.machine_id) put('product', machine.model_name);
      if (!t.lead_id && machine.customer_lead_id) put('lead_id', machine.customer_lead_id);
    } else put('machine_serial_number', txt(body.machine_serial_number, 60));
  }
  if (body.product !== undefined && !next.product) put('product', txt(body.product, 120));
  const had = needsOf(t); const merged = { ...t, ...next };
  const stillMissing = {
    name: () => !next.name, phone: () => digits(merged.phone).length !== 10, state: () => !merged.state, details: () => !next.complaint,
    machine_owner: () => !(machine || body.confirm_owner), wrong_number: () => !(next.phone || body.number_checked),
  };
  const left = had.filter((k) => (stillMissing[k] ? stillMissing[k]() : false));
  if (!Object.keys(next).length && left.length === had.length) return { ok: true, unchanged: true, needs: left, needs_labels: left.map((k) => NEEDS[k]) };
  const now = Date.now();
  const sets = [...Object.keys(next).map((k) => `${k} = @${k}`), 'needs_check = @needs_check', 'updated_at = @updated_at'];
  db.prepare(`UPDATE service_complaints SET ${sets.join(', ')} WHERE id = @id`).run({ ...next, needs_check: left.length ? JSON.stringify(left) : null, updated_at: now, id: t.id });
  // Every change of the location is kept with the old and the new value (owner decision B).
  const locKeys = [...LOCATION_FIELDS, 'branch'].filter((k) => k in next);
  if (locKeys.length) {
    db.prepare('INSERT INTO service_location_history (ticket_id, before, after, reason, changed_by, changed_at) VALUES (?,?,?,?,?,?)')
      .run(t.id, JSON.stringify(Object.fromEntries(locKeys.map((k) => [k, t[k] || null]))), JSON.stringify(Object.fromEntries(locKeys.map((k) => [k, next[k]]))), txt(body.reason, 500) || null, user.id, now);
  }
  if (next.state) {
    db.prepare('UPDATE service_complaints SET location_verified_at = ?, location_verified_by = ?, location_claim_by = NULL, location_claim_at = NULL WHERE id = ?').run(now, user.id, t.id);
    audit(user.id, t.state ? 'service_location_corrected' : 'service_location_verified', 'service_complaint', t.id, { before: t.state || null, after: next.state, reason: txt(body.reason, 500) || null });
  }
  audit(user.id, 'service_ticket_details_completed', 'service_complaint', t.id, { before: Object.fromEntries(Object.keys(next).map((k) => [k, t[k] || null])), after: next, still_missing: left });
  const fresh = row(t.id); let routed = false;
  if ((next.phone || next.machine_serial_number || next.machine_id) && !fresh.duplicate_of) {
    const dup = detectDuplicate(fresh);
    if (dup) db.prepare('UPDATE service_complaints SET duplicate_of = ?, duplicate_kind = ? WHERE id = ?').run(dup.id, dup.kind, t.id);
  }
  if (next.state && !fresh.owner_id) {
    const rec = require('./service-recommend'); const r = rec.recommend(fresh);
    db.prepare('UPDATE service_complaints SET forwarded_at = COALESCE(forwarded_at, ?), recommended_engineer_id = ?, recommended_at = ?, assignment_failure_reason = ? WHERE id = ?')
      .run(now, r.engineer ? r.engineer.id : null, now, r.engineer ? rec.WAITING : r.reason, t.id);
    announce(row(t.id), { needs: left, recommended: r.engineer, reason: r.reason, logger: user }); routed = true;
    audit(user.id, 'service_ticket_routed', 'service_complaint', t.id, { state: fresh.state, recommended: r.engineer ? r.engineer.id : null });
  }
  const outOfArea = !!(limited && next.state && !same(next.state, user.state));
  return { ok: true, needs: left, needs_labels: left.map((k) => NEEDS[k]), routed, state: next.state || t.state || null, left_your_area: outOfArea,
    message: next.state ? (outOfArea ? `Location saved: ${next.state}. The complaint now belongs to the coordinators of ${next.state}.` : `Location saved: ${next.state}.`) : undefined };
}

/* ------------------------------------------------------------------ coverage checked by a person */
function checkCoverage(user, id, body = {}) {
  const t = need(user, id);
  if (t.status === 'closed') fail(409, 'This ticket is closed');
  const facts = policy.machineCoverage({ ...t, coverage_check: null }).coverage;
  if (['warranty', 'amc'].includes(facts.key)) fail(409, `Nothing to check: ${facts.reason}`);
  const key = ['warranty', 'amc', 'chargeable'].includes(body.coverage) ? body.coverage : null;
  if (!key) fail(400, 'Choose what the papers show: warranty, AMC or chargeable');
  const evidence = EVIDENCE[body.evidence] || null;
  if (!evidence) fail(400, 'Choose the evidence: invoice, warranty card, AMC contract, machine register or other paper', { code: 'EVIDENCE_REQUIRED' });
  const note = txt(body.note, 500); if (note.length < 10) fail(400, 'Write which paper you checked (invoice, warranty card, AMC copy) and what it says');
  // Owner decision E (21 Dec 2026): missing papers never make a service chargeable. A coordinator's "chargeable" finding is
  // only sent to the Service Manager; the coverage stays "requires verification" until the Service Manager decides.
  const decides = isSA(user) || user.tier === 'service_manager';
  const stored = key === 'chargeable' && !decides ? 'proposed_chargeable' : key;
  const now = Date.now();
  db.prepare('UPDATE service_complaints SET coverage_check = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ key: stored, evidence, note, by: user.id, by_name: user.name || null, by_tier: user.tier || null, at: now }), now, t.id);
  audit(user.id, stored === 'proposed_chargeable' ? 'service_coverage_proposed' : 'service_coverage_checked', 'service_complaint', t.id, { before: facts.key, after: stored, evidence, note });
  if (stored === 'proposed_chargeable') core.ring(core.managersFor(t.state), `covprop:${t.id}:${now}`, `Decide warranty / AMC or chargeable: ${t.id}`, `${t.company || t.name}: ${evidence}. ${note}`.slice(0, 240), t.lead_id);
  return { ok: true, coverage: policy.machineCoverage(row(t.id)).coverage, proposed: stored === 'proposed_chargeable',
    message: stored === 'proposed_chargeable' ? 'Sent to the Service Manager. The coverage stays "requires verification" until the Service Manager decides.' : 'Coverage saved.' };
}
const EVIDENCE = { invoice: 'Invoice', warranty_card: 'Warranty card', amc_contract: 'AMC contract', register: 'Machine register', other: 'Other paper' };
/** Owner decision E: the customer accepts the charges before chargeable work starts (or accepts the estimate). */
function chargesBlock(ticketId) {
  const t = row(ticketId); if (!t) return null;
  if (policy.machineCoverage(t).coverage.key !== 'chargeable' || t.charges_accepted_at) return null;
  const est = db.prepare("SELECT 1 FROM service_repair_estimates WHERE complaint_id = ? AND status = 'accepted' LIMIT 1").get(ticketId);
  return est ? null : 'This service is chargeable and the customer has not accepted the charges yet. The coordinator records the acceptance, or the customer accepts the estimate';
}
function acceptCharges(user, id, body = {}) {
  const t = need(user, id);
  if (t.status === 'closed') fail(409, 'This ticket is closed');
  if (policy.machineCoverage(t).coverage.key !== 'chargeable') fail(409, 'This service is not chargeable: there are no charges to accept', { code: 'NOT_CHARGEABLE' });
  if (t.charges_accepted_at) return { ok: true, unchanged: true };
  const channel = ['call', 'email', 'whatsapp', 'in_person', 'letter'].includes(body.channel) ? body.channel : null;
  if (!channel) fail(400, 'Choose how the customer accepted: call, e-mail, WhatsApp, in person or letter');
  const note = txt(body.note, 500); if (note.length < 10) fail(400, 'Write what the customer accepted (which charges, who said yes)');
  const now = Date.now();
  db.prepare('UPDATE service_complaints SET charges_accepted_at = ?, charges_accepted_by = ?, charges_accepted_note = ?, updated_at = ? WHERE id = ?').run(now, user.id, `${channel}: ${note}`, now, t.id);
  audit(user.id, 'service_charges_accepted', 'service_complaint', t.id, { channel, note });
  return { ok: true, message: 'The customer\'s acceptance is saved. The engineer can start the work.' };
}

/* ------------------------------------------------------------------ calling the customer */
const OUTCOMES = {
  confirmed: { label: 'Complaint confirmed', reached: true },
  more_info: { label: 'More information required', reached: true, notes: 'Write what is still needed' },
  unavailable: { label: 'Customer unavailable', reached: false, callback: 'callback_no_answer_minutes' },
  no_answer: { label: 'No answer', reached: false, callback: 'callback_no_answer_minutes' },
  busy: { label: 'Busy', reached: false, callback: 'callback_busy_minutes' },
  call_later: { label: 'Call later', reached: true, callback: 'ask' },
  wrong_number: { label: 'Wrong number', reached: false },
  language: { label: 'Language barrier', reached: false, callback: 'callback_no_answer_minutes' },
  appointment: { label: 'Appointment confirmed', reached: true },
  solved: { label: 'Issue resolved', reached: true },
  not_satisfied: { label: 'Customer not satisfied', reached: true, notes: 'Write why the customer is not satisfied' },
};
const NOT_ANSWERED = ['missed', 'no_answer', 'no-answer', 'busy', 'failed', 'cancelled', 'canceled'];
const mayCall = (u) => require('./calling-policy').canPlaceCalls(u);

async function startCall(user, id) {
  const t = need(user, id, { location: true });
  if (core.locationOnly(t, user)) holdClaim(user, t);
  if (!mayCall(user)) fail(403, 'Your role does not call customers', { code: 'CALLING_NOT_ALLOWED' });
  if (digits(t.phone).length !== 10) fail(409, 'This ticket has no complete phone number. Complete the details first.', { code: 'NO_PHONE' });
  if (needsOf(t).includes('wrong_number')) fail(409, 'This number was marked wrong. Put in the correct number first.', { code: 'NUMBER_TO_VERIFY' });
  const tel = require('./telephony');
  const r = await tel.initiateClickToCall({ recipientNumber: t.phone, salespersonId: user.id, department: 'service', leadId: t.lead_id || null });
  if (!r.success) {
    // Honest answer: nothing was dialled. The coordinator dials from the own phone and records the outcome.
    audit(user.id, 'service_call_not_placed', 'service_complaint', t.id, { code: r.code });
    return { placed: false, code: r.code, phone: t.phone, message: 'The CRM did not place this call. Please dial the number on your phone, then choose the outcome below.' };
  }
  tel.linkServiceComplaint(r.callId, t.id);
  audit(user.id, 'service_call_started', 'service_complaint', t.id, { call_id: r.callId, mode: r.mode || null });
  const stored = db.prepare('SELECT provider FROM telephony_calls WHERE id = ?').get(r.callId);
  const simulated = !!stored && stored.provider === 'self_hosted';
  return { placed: true, call_id: r.callId, phone: t.phone, simulated, message: simulated ? 'Test call created: no real phone line is connected yet. Please dial the number on your phone, then choose the outcome below.' : 'Your phone rings first, then the customer is connected. Choose the outcome after the call.' };
}
/** Next call time, counted in the service desk's working hours (an Emergency is called back day and night). */
function callbackTime(minutes, t, now, rules) {
  return t.priority === 'urgent' && rules.emergency_round_the_clock ? now + minutes * 60000 : policy.addWorkingTime(now, minutes * 60000, rules);
}
function recordCall(user, id, body = {}) {
  const t = need(user, id, { location: true });
  if (core.locationOnly(t, user)) holdClaim(user, t);
  if (!mayCall(user)) fail(403, 'Your role does not call customers', { code: 'CALLING_NOT_ALLOWED' });
  const key = Object.prototype.hasOwnProperty.call(OUTCOMES, String(body.outcome)) ? body.outcome : null;
  if (!key) fail(400, 'Choose the outcome of the call');
  if (t.status === 'closed') fail(409, 'This ticket is closed');
  const o = OUTCOMES[key]; const rules = policy.getRules(); const now = Date.now();
  const notes = txt(body.notes, 1500);
  if (o.notes && notes.length < 5) fail(400, o.notes);
  // A real call the CRM placed is checked against the phone system: not answered there means not reached here.
  let call = null;
  if (body.call_id) {
    call = db.prepare('SELECT id, status, provider, service_complaint_id FROM telephony_calls WHERE id = ?').get(String(body.call_id));
    if (!call || String(call.service_complaint_id) !== t.id) fail(400, 'This call does not belong to the ticket');
    if (db.prepare('SELECT 1 FROM service_call_outcomes WHERE call_id = ?').get(call.id)) fail(409, 'The outcome of this call is already saved');
    if (o.reached && NOT_ANSWERED.includes(String(call.status).toLowerCase())) fail(409, 'The phone system says this call was not answered. Choose No answer, Busy or Customer unavailable.', { code: 'CALL_NOT_ANSWERED' });
  }
  const via = call && call.provider !== 'self_hosted' ? 'crm_call' : 'own_phone';
  let callback = null; let auto = 0;
  if (body.callback_at) {
    const at = typeof body.callback_at === 'number' ? body.callback_at : Date.parse(body.callback_at);
    if (!Number.isFinite(at)) fail(400, 'The time of the next call is not a real date and time');
    if (at < now - 60000) fail(400, 'The next call cannot be in the past');
    if (at > now + 60 * DAY) fail(400, 'The next call can be at most 60 days ahead');
    callback = at;
  } else if (o.callback === 'ask') fail(400, 'Choose when the customer wants the next call');
  else if (o.callback) { callback = callbackTime(rules[o.callback], t, now, rules); auto = 1; }
  let language = null;
  if (key === 'language') { language = require('../config/languages').canonicalLanguage(body.language); if (!language) fail(400, 'Choose the language the customer speaks'); }
  if (key === 'appointment') {
    if (!OPEN.includes(t.status)) fail(409, 'This ticket is already resolved. Reopen it if another visit is needed.');
    if (!t.owner_id) fail(409, 'The Service Manager has not assigned an engineer yet, so no visit date can be confirmed. Choose "Call later" or "More information required".', { code: 'ENGINEER_REQUIRED' });
    policy.visitDate(body.visit_date);
  }
  let closing = null;
  if (['solved', 'not_satisfied'].includes(key) && t.status === 'resolved') {
    const rv = core.latestReview(t.id);
    if (!core.getRules().report_review_required || (rv && rv.status === 'approved')) {
      closing = { status: key === 'solved' ? 'confirmed' : 'not_satisfied', customer_name: txt(body.customer_name, 100) || t.name, method: 'phone', feedback_rating: body.feedback_rating || null, pending_concerns: key === 'not_satisfied' ? notes : null, remarks: key === 'solved' ? notes : null };
    }
  }
  const out = { ok: true, outcome: key, label: o.label, reached: o.reached, callback_at: callback, messages: [] };
  if (key === 'appointment') {
    // When the engineer is not free the customer's date is still kept and the Service Manager decides.
    out.visit = confirmDate(user, t.id, { date: body.visit_date, remarks: notes });
    out.messages.push(out.visit.message);
  }
  db.transaction(() => {
    db.prepare('UPDATE service_call_outcomes SET callback_done_at = ? WHERE ticket_id = ? AND callback_at IS NOT NULL AND callback_done_at IS NULL').run(now, t.id);
    db.prepare('INSERT INTO service_call_outcomes (ticket_id, call_id, phone, outcome, placed_via, reached, notes, callback_at, auto_callback, language, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(t.id, call ? call.id : null, t.phone || null, key, via, o.reached ? 1 : 0, notes || null, callback, auto, language, user.id, now);
    core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: 'call', kind: 'communication', direction: 'out', reached: o.reached, summary: `${o.label}${language ? ` (${language})` : ''}${notes ? `: ${notes}` : ''}`, close_open_followups: o.reached });
    if (call) db.prepare('UPDATE telephony_calls SET disposition = ?, notes = ?, updated_at = ? WHERE id = ?').run(key, notes || null, now, call.id);
    if (key === 'confirmed' && !t.verified_at && !needsOf(t).length) {
      db.prepare('UPDATE service_complaints SET verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?').run(user.id, now, now, t.id);
      audit(user.id, 'service_ticket_verified', 'service_complaint', t.id, { note: 'Confirmed with the customer on a call' });
      out.messages.push('The complaint is now marked as verified.');
    }
    if (key === 'wrong_number') {
      db.prepare('UPDATE service_complaints SET needs_check = ?, updated_at = ? WHERE id = ?').run(JSON.stringify([...new Set([...needsOf(t), 'wrong_number'])]), now, t.id);
      out.messages.push('The ticket is back in Verification required until the correct number is put in.');
    }
    if (language) db.prepare('UPDATE service_complaints SET preferred_language = ?, updated_at = ? WHERE id = ?').run(language, now, t.id);
    audit(user.id, 'service_call_outcome', 'service_complaint', t.id, { outcome: key, reached: o.reached, placed_via: via, callback_at: callback, auto_callback: !!auto, notes: notes || null });
  })();
  if (language) {
    const L = require('../config/languages');
    const speakers = db.prepare("SELECT id, name, state, access_scope, languages FROM users WHERE is_active = 1 AND tier IN ('support','service_manager')").all()
      .filter((u) => Number(u.id) !== Number(user.id) && L.speaks(u, language) && (same(u.state, t.state) || u.access_scope === 'all_india'));
    if (speakers.length) core.ring(speakers.map((u) => u.id), `lang:${t.id}`, `Please call ${t.company || t.name} in ${language}`, `${t.id}: ${user.name || 'The coordinator'} could not talk with the customer. ${txt(t.complaint, 140)}`, t.lead_id);
    out.messages.push(speakers.length ? `Asked to call in ${language}: ${speakers.map((u) => u.name).slice(0, 3).join(', ')}.` : `Nobody of the service team in ${t.state || 'this state'} has ${language} on the profile. The engineer recommendation now prefers ${language}.`);
  }
  if (!o.reached) {
    const last = db.prepare('SELECT reached FROM service_call_outcomes WHERE ticket_id = ? ORDER BY id DESC LIMIT 50').all(t.id);
    let k = 0; while (k < last.length && !last[k].reached) k += 1;
    if (k >= rules.call_attempts_max) {
      core.ringOnce(t.state ? core.managersFor(t.state) : superAdmins(), `calls:${t.id}:${t.reopen_count || 0}:${Math.floor(k / rules.call_attempts_max)}`, `Customer not reached after ${k} calls: ${t.id}`, `${t.company || t.name} (${t.phone || 'no number'}). Last try: ${o.label}.`, t.lead_id);
      out.messages.push(`Not reached ${k} times in a row: the Service Manager is told.`);
    }
  }
  if (closing) {
    out.closure = require('./service-coordinator-panel').recordClosure(user, t.id, closing);
    out.messages.push(key === 'solved' ? 'The customer\'s confirmation is saved. You can close the ticket now.' : 'The Service Manager is told that the customer is not satisfied.');
  } else if (key === 'solved') {
    const to = [t.owner_id, ...core.managersFor(t.state)].filter((x) => x && Number(x) !== Number(user.id));
    core.ring(to, `csolved:${t.id}`, `Customer says it is solved: ${t.id}`, `${t.company || t.name}${notes ? `: ${notes}` : ''}. Please finish the report; the ticket stays open until then.`.slice(0, 240), t.lead_id);
    out.messages.push('The ticket stays open: the engineer and the Service Manager are told to finish the report.');
  } else if (key === 'not_satisfied') {
    unhappy(t.id, { text: notes, by: user, source: 'call' }); out.messages.push('The Service Manager is told.');
  }
  if (callback) out.messages.push(`Next call: ${new Date(callback).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${auto ? ' (set by the CRM)' : ''}.`);
  return out;
}
/** The customer agreed a date: the confirmation is kept and, when the engineer is free, the visit is booked or moved. */
function confirmDate(user, ticketId, { date, remarks, availability, address, channel } = {}) {
  const t = core.ticketFor(user, ticketId); const day = policy.visitDate(date, 'confirmed date');
  const r = core.recordVisitConfirmation(user, { ticket_id: t.id, status: 'confirmed', confirmed_date: day, remarks, availability, address, channel: channel || 'call' });
  return { ...r, ...applyConfirmedDate(user, t, day, remarks) };
}
function applyConfirmedDate(user, t, day, remarks) {
  if (t.status === 'visit_scheduled' && t.visit_scheduled_date === day) return { booked: true, message: `The visit on ${day} is confirmed.` };
  let clash = null;
  const manager = isSA(user) || user.tier === 'service_manager';
  if (!policy.getRules().coordinator_books_visits && !manager) clash = 'the Service Manager books the dates';
  else if (!manager && t.priority !== 'urgent' && !policy.isWorkingDay(day)) clash = `${day} is a weekly off or company holiday`;
  else if (!manager && paymentBlock(t.id)) clash = `${paymentBlock(t.id)}; the visit is booked after Accounts confirms it`;
  else {
    try { require('./service-visits').book(user, t.id, { date: day, reason: `Customer agreed ${day}${remarks ? `: ${remarks}` : ''}`, customerAgreed: true }); } catch (e) {
      if (!e.extra || e.extra.code !== 'VISIT_CONFLICT') throw e;
      clash = e.extra.conflict;
    }
  }
  if (!clash) return { booked: true, message: t.visit_scheduled_date ? `The visit is moved to ${day}. The engineer is told.` : `The visit is booked for ${day}. The engineer is told.` };
  core.ring(core.managersFor(t.state), `resched:${t.id}`, `Visit date to decide: ${t.id}`, `${t.company || t.name} wants ${day}: ${clash}.`.slice(0, 240), t.lead_id);
  return { booked: false, conflict: clash, message: `The customer's date is kept, but the visit is not booked: ${clash}. The Service Manager is told.` };
}
function callHistory(user, id) {
  const t = core.ticketFor(user, id); const nm = names();
  const done = db.prepare('SELECT * FROM service_call_outcomes WHERE ticket_id = ? ORDER BY id DESC').all(t.id)
    .map((c) => ({ ...c, label: (OUTCOMES[c.outcome] || {}).label || c.outcome, reached: !!c.reached, by: nm.get(Number(c.recorded_by)) || null, via: c.placed_via === 'crm_call' ? 'CRM call' : 'Own phone' }));
  const known = new Set(done.map((c) => c.call_id).filter(Boolean));
  let open = [];
  try { open = db.prepare('SELECT id, status, started_at, direction, salesperson_id FROM telephony_calls WHERE service_complaint_id = ? ORDER BY started_at DESC LIMIT 20').all(t.id).filter((c) => !known.has(c.id)).map((c) => ({ ...c, by: nm.get(Number(c.salesperson_id)) || null })); } catch (_) { open = []; }
  return { calls: done, without_outcome: open, outcomes: Object.entries(OUTCOMES).map(([key, o]) => ({ key, label: o.label, needs: key === 'call_later' ? 'callback' : key === 'language' ? 'language' : key === 'appointment' ? 'visit_date' : o.notes ? 'notes' : null })) };
}

/* ------------------------------------------------------------------ reopening */
// Owner decisions 20 Dec 2026: the Service Manager approves every reopening. Up to reopen_days after the work the Service
// Manager opens the ticket directly and everybody else asks; an older ticket always goes through a review: somebody asks,
// another authorised person (Service Manager, or the Super Admin when the Service Manager asks) decides with a written note.
const REOPEN_HEADS = ['state_head', 'branch_head', 'sales_head', 'sales_director'];
const finishedAt = (t) => num(t.closed_at || t.resolved_at);
const olderThanWindow = (t, at = Date.now(), rules = policy.getRules()) => { const end = finishedAt(t); return !!end && at - end > rules.reopen_days * DAY; };
/** Who decides a reopening request: the Service Managers of the state; the Super Admin when a Service Manager asked. */
function reopenDeciders(requesterId, state) {
  const asker = db.prepare('SELECT tier FROM users WHERE id = ?').get(requesterId);
  if (asker && asker.tier === 'service_manager') return superAdmins();
  return core.managersFor(state).filter((x) => Number(x) !== Number(requesterId));
}
function reopen(user, id, body = {}) {
  core.ensureSchema();
  const t = core.ticketFor(user, id);
  if (!require('../routes/service-complaints').complaintMutable(t, user)) fail(403, 'Only the service team of this state reopens the ticket');
  if (!['resolved', 'closed'].includes(t.status)) fail(409, 'Only resolved or closed complaints can be reopened');
  if (t.duplicate_decision === 'same') fail(409, `This ticket was joined with ${t.duplicate_of}. Please continue there.`);
  const reason = txt(body.reason, 1000); if (reason.length < 5) fail(400, 'Write why the ticket is reopened (at least 5 characters)', { code: 'REASON_REQUIRED' });
  const rules = policy.getRules(); const manager = user.tier === 'service_manager'; const older = olderThanWindow(t, Date.now(), rules);
  if (!isSA(user) && !manager && !REOPEN_HEADS.includes(user.tier) && rules.reopen_mode === 'off') fail(403, 'The Service Manager reopens tickets. Please ask the Service Manager.', { code: 'REOPEN_NOT_ALLOWED' });
  const direct = isSA(user) || (!older && (manager || rules.reopen_mode === 'direct'));
  const pending = db.prepare("SELECT id FROM service_reopen_requests WHERE ticket_id = ? AND status = 'pending'").get(t.id);
  if (!direct) {
    if (pending) fail(409, 'Reopening is already asked; it waits for the decision', { code: 'REOPEN_ALREADY_ASKED' });
    const rid = Number(db.prepare("INSERT INTO service_reopen_requests (ticket_id, reason, status, requested_by, created_at) VALUES (?, ?, 'pending', ?, ?)").run(t.id, reason, user.id, Date.now()).lastInsertRowid);
    audit(user.id, 'service_reopen_requested', 'service_complaint', t.id, { request: rid, reason, older_than_window: older });
    core.ring(reopenDeciders(user.id, t.state), `reopenreq:${rid}`, `${older ? 'Review: reopen older ticket' : 'Reopen ticket'} ${t.id}?`, `${t.company || t.name}: ${reason}`.slice(0, 240), t.lead_id);
    const who = manager ? 'Super Admin' : 'Service Manager';
    return { requested: true, request_id: rid, older, message: older ? `The work was finished more than ${rules.reopen_days} days ago. The ${who} is asked to review the reopening.` : `The ${who} is asked to approve the reopening.` };
  }
  const out = doReopen(user, t, reason);
  // A request that was still waiting is answered by this decision.
  if (pending) db.prepare("UPDATE service_reopen_requests SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?").run(user.id, Date.now(), 'Reopened directly', pending.id);
  return { reopened: true, row: out };
}
function doReopen(user, t, reason) {
  const now = Date.now();
  const eng = t.owner_id ? db.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND tier = 'service_engineer'").get(t.owner_id) : null;
  db.transaction(() => {
    const cur = row(t.id);
    if (!['resolved', 'closed'].includes(cur.status)) fail(409, 'This ticket was reopened just now by someone else');
    const cycle = num(cur.reopen_count) + 1;
    let rating = null; try { rating = db.prepare("SELECT rating, comment, submitted_at FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(cur.id) || null; } catch (_) { rating = null; }
    // The finished cycle is kept as it was (report, visit, closing, customer answer) before the work fields start again.
    db.prepare('INSERT INTO service_reopen_history (ticket_id, cycle, reason, snapshot, reopened_by, created_at) VALUES (?,?,?,?,?,?)').run(cur.id, cycle, reason, JSON.stringify({ ...cur, feedback: rating }), user.id, now);
    db.prepare(`UPDATE service_complaints SET status = ?, owner_id = ?, assigned_at = ?, sla_started_at = ?, sla_due_at = ?, sla_breached_at = NULL, closed_at = NULL, closed_by = NULL, closure_notes = NULL, resolved_at = NULL, resolution_notes = NULL,
      visit_scheduled_date = NULL, visit_booked_at = NULL, visit_started_at = NULL, check_out_at = NULL, check_in_gps_lat = NULL, check_in_gps_lng = NULL, problem_cause = NULL, action_taken = NULL, service_work_notes = NULL, photo_path = NULL, customer_signature_path = NULL,
      assignment_failure_reason = ?, reopened_at = ?, reopen_count = ?, updated_at = ? WHERE id = ?`)
      .run(eng ? 'assigned' : 'new', eng ? eng.id : null, eng ? now : null, eng ? now : null, eng ? policy.bookingDue(now, cur.priority) : null, eng ? null : 'Reopened: the earlier engineer is not active any more', now, cycle, now, cur.id);
    if (db.prepare('PRAGMA table_info(service_complaints)').all().some((c) => c.name === 'customer_confirmation')) db.prepare('UPDATE service_complaints SET customer_confirmation = NULL WHERE id = ?').run(cur.id);
    // A new report must be reviewed again, and the customer is asked again after the new work.
    db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, decided_by, decided_at, created_at) VALUES (?, COALESCE((SELECT MAX(version) FROM service_report_revisions WHERE ticket_id = ?), 1), 'submitted', ?, ?, ?, ?)").run(cur.id, cur.id, `Reopened (${cycle}): ${reason}`.slice(0, 500), user.id, now, now);
    db.prepare("UPDATE feedback_requests SET kind = ? WHERE entity_type = 'service_complaint' AND entity_id = ? AND kind = 'service_completed'").run(`service_completed_r${cycle}`, cur.id);
    audit(user.id, 'service_complaint_reopened', 'service_complaint', cur.id, { previous_status: cur.status, reason, cycle });
  }).immediate();
  const to = [eng && eng.id, ...core.managersFor(t.state), ...core.coordinatorsFor(t.state)].filter((x) => x && Number(x) !== Number(user.id));
  core.ring(to, `reopened:${t.id}`, `Ticket reopened: ${t.id}`, `${t.company || t.name}: ${reason}`.slice(0, 240), t.lead_id);
  return row(t.id);
}
function decideReopen(user, reqId, body = {}) {
  core.ensureSchema();
  const r = db.prepare('SELECT * FROM service_reopen_requests WHERE id = ?').get(Number(reqId)); if (!r) fail(404, 'Request not found');
  const t = core.ticketFor(user, r.ticket_id);
  if (!(isSA(user) || user.tier === 'service_manager')) fail(403, 'The Service Manager decides about reopening');
  if (r.status !== 'pending') fail(409, 'This request is already decided');
  if (Number(r.requested_by) === Number(user.id)) fail(403, 'You cannot approve your own request');
  const ok = body.action === 'approve'; if (!ok && body.action !== 'reject') fail(400, 'Choose approve or reject');
  const note = txt(body.note, 500); if (!ok && note.length < 5) fail(400, 'Write why the ticket stays closed');
  const older = olderThanWindow(t, r.created_at);
  if (ok && older && note.length < 5) fail(400, `The work was finished more than ${policy.getRules().reopen_days} days before this request. Write why the old ticket is opened again and not a new complaint.`, { code: 'REVIEW_NOTE_REQUIRED' });
  if (ok) doReopen(user, t, `${r.reason}${note ? ` (${note})` : ''}`);
  db.prepare('UPDATE service_reopen_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(ok ? 'approved' : 'rejected', user.id, Date.now(), note || null, r.id);
  audit(user.id, `service_reopen_${ok ? 'approved' : 'rejected'}`, 'service_complaint', t.id, { request: r.id, note, older_than_window: older });
  core.ring([r.requested_by], `reopenans:${r.id}`, `Reopening ${ok ? 'approved' : 'not approved'}: ${t.id}`, note || 'The ticket is open again.', t.lead_id);
  return { ok: true, status: ok ? 'approved' : 'rejected', ticket: t.id };
}
function reopenRequests(user) {
  core.ensureSchema(); const nm = names(); const { complaintVisible } = require('../routes/service-complaints');
  return db.prepare("SELECT * FROM service_reopen_requests WHERE status = 'pending' ORDER BY id").all().map((r) => ({ r, t: row(r.ticket_id) })).filter((x) => x.t && complaintVisible(x.t, user))
    .map(({ r, t }) => ({ id: r.id, ticket: t.id, customer: t.company || t.name, reason: r.reason, asked_by: nm.get(Number(r.requested_by)) || null, at: r.created_at, finished_at: t.closed_at || t.resolved_at,
      older: olderThanWindow(t, r.created_at), window_days: policy.getRules().reopen_days, can_decide: Number(r.requested_by) !== Number(user.id) && (isSA(user) || user.tier === 'service_manager') }));
}
function reopenHistory(ticketId) {
  const nm = names();
  return db.prepare('SELECT * FROM service_reopen_history WHERE ticket_id = ? ORDER BY id DESC').all(ticketId).map((h) => {
    let s = {}; try { s = JSON.parse(h.snapshot); } catch (_) { s = {}; }
    return { cycle: h.cycle, reason: h.reason, at: h.created_at, by: nm.get(Number(h.reopened_by)) || null, engineer: nm.get(Number(s.owner_id)) || null, resolved_at: s.resolved_at || null, closed_at: s.closed_at || null, resolution: s.resolution_notes || s.action_taken || null, rating: (s.feedback && s.feedback.rating) || null };
  });
}

/* ------------------------------------------------------------------ unhappy customers */
function unhappy(ticketId, { rating = null, text = '', by = null, source = 'feedback' } = {}) {
  try {
    core.ensureSchema(); const t = row(ticketId); if (!t) return false;
    if (rating != null && Number(rating) > policy.getRules().negative_rating_max) return false;
    const msg = `${t.company || t.name} ${rating != null ? `rated ${rating} of 5` : 'is not satisfied'}${text ? `: ${txt(text, 160)}` : ''}. Please call the customer and decide the next step.`;
    const n = core.ringOnce([...core.managersFor(t.state), ...deskFor(t.state)].filter((x) => !by || Number(x) !== Number(by.id)), `neg:${t.id}:${t.reopen_count || 0}:${source}:${today()}`, `Unhappy customer: ${t.id}`, msg, t.lead_id);
    if (n) audit(by ? by.id : null, 'service_negative_feedback', 'service_complaint', t.id, { rating, source, text: txt(text, 300) || null });
    return n > 0;
  } catch (e) { console.error('[service feedback]', e.message); return false; }
}
const onFeedback = (f, rating, comment) => (f && f.entity_type === 'service_complaint' ? unhappy(f.entity_id, { rating, text: comment, source: 'rating' }) : false);

/* ------------------------------------------------------------------ payment clearance (Accounts) */
// Owner decision 20 Dec 2026: the technical work and the money are two separate tracks. What has to be paid follows from the
// verified coverage and the terms approved on the estimate. Only "advance before the visit" holds the start of the visit;
// resolving and closing a ticket never wait for a payment. Accounts keeps the open payment, also after the ticket is closed.
const TERMS = { after_work: 'Payment after the work', advance: 'Advance before the engineer starts' };
const SETTLEMENT = { none: 'Nothing to settle', waiting: 'Payment not checked by Accounts yet', not_received: 'Payment not received yet', settled: 'Settled (checked by Accounts)' };
/** The money side of a ticket from its payment checks: [{ estimate_id, status, payment_terms }]. Holds no amounts. */
function settlementOf(clears) {
  const key = !clears.length ? 'none' : clears.some((c) => c.status === 'not_received') ? 'not_received' : clears.some((c) => c.status !== 'cleared') ? 'waiting' : 'settled';
  return { key, label: SETTLEMENT[key], items: clears.map((c) => ({ estimate: c.estimate_id, status: c.status, terms: TERMS[c.payment_terms] || TERMS.after_work })) };
}
function estimateAccepted(estimate, user) {
  core.ensureSchema();
  if (policy.getRules().payment_check === 'off' || !(num(estimate.total_amount) > 0)) return null;
  const ins = db.prepare('INSERT OR IGNORE INTO service_payment_clearances (ticket_id, estimate_id, amount, created_at) VALUES (?,?,?,?)').run(estimate.complaint_id, estimate.id, num(estimate.total_amount), Date.now());
  if (!ins.changes) return null;
  const t = row(estimate.complaint_id);
  const ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'accounts'").all().map((u) => Number(u.id));
  core.ring(ids.length ? ids : superAdmins(), `svcpay:${estimate.id}`, `Service payment to check: ${estimate.id}`, `${t.company || t.name}, ticket ${t.id}. The customer accepted the service estimate. ${estimate.payment_terms === 'advance' ? 'Advance: the engineer starts after you confirm it.' : 'Payment after the work.'}`, t.lead_id);
  audit(user ? user.id : null, 'service_payment_check_opened', 'service_complaint', t.id, { estimate: estimate.id });
  return Number(ins.lastInsertRowid);
}
const mayClear = (u) => isSA(u) || (!!u && u.tier === 'accounts');
const clearRight = (u) => isSA(u) || can(u, 'accounts_payments', 'E') || can(u, 'accounts_payments', 'A');
function clearances(user, q = {}) {
  core.ensureSchema();
  if (!mayClear(user)) fail(403, 'Service payments are confirmed by Accounts');
  if (!can(user, 'accounts_payments', 'V')) fail(403, 'Your role needs the Accounts right', { module: 'accounts_payments' });
  const nm = names(); const all = db.prepare('SELECT c.*, e.payment_terms FROM service_payment_clearances c LEFT JOIN service_repair_estimates e ON e.id = c.estimate_id ORDER BY c.id DESC').all();
  const pick = q.status === 'all' ? all : all.filter((c) => (q.status === 'cleared') === (c.status === 'cleared'));
  return {
    rows: pick.map((c) => {
      const t = row(c.ticket_id) || {};
      return { id: c.id, ticket: c.ticket_id, estimate: c.estimate_id, customer: t.company || t.name || null, state: t.state || null, ticket_status: t.status || null, terms: c.payment_terms || 'after_work', terms_label: TERMS[c.payment_terms] || TERMS.after_work, amount: c.amount, status: c.status, reference: c.reference, note: c.note, decided_by: nm.get(Number(c.decided_by)) || null, decided_at: c.decided_at, asked_at: c.created_at };
    }),
    counts: { waiting: all.filter((c) => c.status !== 'cleared').length, cleared: all.filter((c) => c.status === 'cleared').length }, can_decide: clearRight(user),
  };
}
function decideClearance(user, id, body = {}) {
  core.ensureSchema();
  if (!mayClear(user)) fail(403, 'Service payments are confirmed by Accounts');
  if (!clearRight(user)) fail(403, 'Confirming a payment needs the Accounts Edit right', { module: 'accounts_payments' });
  const c = db.prepare('SELECT * FROM service_payment_clearances WHERE id = ?').get(Number(id)); if (!c) fail(404, 'Payment check not found');
  if (c.status === 'cleared') fail(409, 'This payment is already confirmed');
  const action = ['cleared', 'not_received'].includes(body.action) ? body.action : null; if (!action) fail(400, 'Choose payment confirmed or not received');
  const reference = txt(body.reference, 120); const note = txt(body.note, 500);
  if (action === 'cleared' && reference.length < 3) fail(400, 'Give the receipt or bank reference (or who approved credit)');
  if (action === 'not_received' && note.length < 5) fail(400, 'Write what is missing');
  db.prepare('UPDATE service_payment_clearances SET status = ?, reference = ?, note = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(action, reference || null, note || null, user.id, Date.now(), c.id);
  audit(user.id, `service_payment_${action}`, 'service_complaint', c.ticket_id, { estimate: c.estimate_id, reference: reference || null, note: note || null });
  const t = row(c.ticket_id);
  if (t) core.ring([...core.managersFor(t.state), ...core.coordinatorsFor(t.state)], `svcpaid:${c.id}:${action}`, action === 'cleared' ? `Payment confirmed: ${t.id}` : `Payment not received yet: ${t.id}`, `${t.company || t.name}. ${action === 'cleared' ? 'Accounts confirmed the service payment.' : note}`.slice(0, 240), t.lead_id);
  return { ok: true, status: action };
}
/** Why the visit cannot start yet: an accepted estimate with approved "advance" terms that Accounts has not confirmed. */
function paymentBlock(ticketId) {
  core.ensureSchema();
  if (policy.getRules().payment_check === 'off') return null;
  const c = db.prepare("SELECT c.estimate_id FROM service_payment_clearances c JOIN service_repair_estimates e ON e.id = c.estimate_id WHERE c.ticket_id = ? AND c.status != 'cleared' AND e.payment_terms = 'advance' LIMIT 1").get(ticketId);
  if (!c || policy.machineCoverage(row(ticketId)).coverage.key === 'warranty') return null;
  return `Service estimate ${c.estimate_id} was approved with payment in advance, and Accounts has not confirmed it yet`;
}

/* ------------------------------------------------------------------ "this is not a service request" */
function corrections(user, q = {}) {
  core.ensureSchema(); require('./service-coordinator-ext').ensure();
  const nm = names();
  const desk = isSA(user) || user.tier === 'support' ? ['amc', 'sales'] : user.tier === 'amc_coordinator' ? ['amc'] : user.tier === 'inside_sales' ? ['sales'] : null;
  if (!desk) fail(403, 'These requests are for the AMC Coordinator, Inside Sales, Support and the Super Admin');
  const { complaintVisible } = require('../routes/service-complaints');
  const receiver = ['amc_coordinator', 'inside_sales'].includes(user.tier);
  return db.prepare("SELECT * FROM request_type_corrections WHERE entity_type = 'service_complaint' ORDER BY id DESC").all()
    .filter((c) => desk.includes(c.to_type) && (q.status === 'all' || c.status === (q.status || 'sent'))).map((c) => ({ c, t: row(c.entity_id) }))
    .filter(({ t }) => t && (isSA(user) || user.access_scope === 'all_india' || (receiver ? !t.state || same(t.state, user.state) : complaintVisible(t, user))))
    .map(({ c, t }) => ({ id: c.id, ticket: t.id, customer: t.company || t.name, phone: t.phone, city: t.city, state: t.state, product: t.product, complaint: txt(t.complaint, 300), to: c.to_type, reason: c.reason, status: c.status, raised_by: nm.get(Number(c.raised_by)) || null, at: c.created_at, answer: c.decision_note,
      can_decide: c.status === 'sent' && (isSA(user) || user.tier === (c.to_type === 'amc' ? 'amc_coordinator' : 'inside_sales')) }));
}
function decideCorrection(user, id, body = {}) {
  const item = corrections(user, { status: 'all' }).find((x) => Number(x.id) === Number(id)); if (!item) fail(404, 'Request not found in your area');
  if (item.status !== 'sent') fail(409, 'This request is already answered');
  if (!item.can_decide) fail(403, `The ${item.to === 'amc' ? 'AMC Coordinator' : 'Inside Sales desk'} answers this request`);
  const accept = body.action === 'accept'; if (!accept && body.action !== 'return') fail(400, 'Choose accept or return');
  const note = txt(body.note, 500); if (note.length < 5) fail(400, accept ? 'Write what you did with the request' : 'Write why it is a service request');
  const t = row(item.ticket); const now = Date.now(); let ref = null;
  if (accept) {
    if (!OPEN.includes(t.status)) fail(409, 'The ticket is already finished');
    if (t.status === 'in_progress') fail(409, 'The engineer already works on this ticket');
    // Accepting needs the record that now carries the request, so nothing disappears between two desks.
    ref = txt(body.reference, 40).toUpperCase();
    if (!ref) fail(400, item.to === 'amc' ? 'Give the AMC request, enquiry or contract number that now carries it' : 'Give the enquiry number that now carries it', { code: 'REFERENCE_REQUIRED' });
    const has = (table) => { try { return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(ref); } catch (_) { return false; } };
    if (!(has('leads') || (item.to === 'amc' && (has('amc') || has('amc_requests'))))) fail(400, `${ref} was not found`, { code: 'REFERENCE_NOT_FOUND' });
  }
  db.transaction(() => {
    db.prepare('UPDATE request_type_corrections SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(accept ? 'accepted' : 'returned', user.id, now, ref ? `${note} (${ref})` : note, item.id);
    if (accept) {
      db.prepare("UPDATE service_complaints SET status = 'closed', closed_at = ?, closed_by = ?, closure_notes = ?, updated_at = ? WHERE id = ?").run(now, user.id, `Moved to ${item.to === 'amc' ? 'the AMC desk' : 'sales'} as ${ref}. ${note}`, now, t.id);
      finishSideRecords(t.id, now);
    }
    audit(user.id, `request_type_${accept ? 'accepted' : 'returned'}`, 'service_complaint', t.id, { to: item.to, reference: ref, note });
  })();
  core.ring(deskFor(t.state), `rtcans:${item.id}`, `${accept ? 'Accepted' : 'Sent back'}: ${t.id}`, `${accept ? `Now ${ref}.` : 'It stays a service ticket.'} ${note}`.slice(0, 240), t.lead_id);
  return { ok: true, status: accept ? 'accepted' : 'returned', reference: ref };
}

/* ------------------------------------------------------------------ missed calls on the service number */
function onMissedCall(call) {
  core.ensureSchema();
  const d = digits(call.caller_number);
  const t = d.length === 10 ? db.prepare("SELECT * FROM service_complaints WHERE status != 'closed' ORDER BY created_at DESC").all().find((r) => digits(r.phone) === d) || null : null;
  const lead = !t && call.lead_id ? db.prepare('SELECT id, name, company, state FROM leads WHERE id = ?').get(call.lead_id) : null;
  const state = (t && t.state) || (lead && lead.state) || null;
  if (!db.prepare('INSERT OR IGNORE INTO service_missed_calls (call_id, phone, lead_id, ticket_id, state, created_at) VALUES (?,?,?,?,?,?)').run(call.id, call.caller_number || null, call.lead_id || null, t ? t.id : null, state, Date.now()).changes) return [];
  const who = t ? `${t.company || t.name} (${t.id})` : lead ? lead.company || lead.name : 'A new number';
  const routed = call.salesperson_id ? db.prepare('SELECT id FROM users WHERE id = ? AND is_active = 1').get(call.salesperson_id) : null;
  const to = [...new Set([...deskFor(state), ...(routed ? [Number(routed.id)] : [])])];
  core.ring(to, `missed:${call.id}`, `Missed service call: ${call.caller_number || 'unknown number'}`, `${who} called the service line and nobody answered. Please call back now.`, call.lead_id);
  return to;
}
const mayMissed = (user, m) => isSA(user) || user.access_scope === 'all_india' || !m.state || same(m.state, user.state);
function missedCalls(user, q = {}) {
  core.ensureSchema(); if (!isTeam(user)) fail(403, 'Missed service calls are for the service team');
  const nm = names();
  return db.prepare('SELECT * FROM service_missed_calls ORDER BY created_at DESC LIMIT 500').all().filter((m) => mayMissed(user, m) && (q.status === 'all' || m.status === 'open')).map((m) => {
    const t = m.ticket_id ? row(m.ticket_id) : null; const l = !t && m.lead_id ? db.prepare('SELECT name, company FROM leads WHERE id = ?').get(m.lead_id) : null;
    return { call_id: m.call_id, phone: m.phone, ticket: m.ticket_id, customer: t ? t.company || t.name : l ? l.company || l.name : null, state: m.state, status: m.status, note: m.note, by: nm.get(Number(m.done_by)) || null, at: m.created_at, done_at: m.done_at };
  });
}
function doneMissed(user, callId, body = {}) {
  core.ensureSchema(); if (!isTeam(user)) fail(403, 'Missed service calls are for the service team');
  const m = db.prepare('SELECT * FROM service_missed_calls WHERE call_id = ?').get(String(callId)); if (!m || !mayMissed(user, m)) fail(404, 'Missed call not found in your area');
  if (m.status !== 'open') fail(409, 'This missed call is already answered');
  const note = txt(body.note, 500); if (note.length < 5) fail(400, 'Write what the customer wanted');
  const ticket = txt(body.ticket, 20).toUpperCase(); if (ticket) core.ticketFor(user, ticket);
  db.prepare("UPDATE service_missed_calls SET status = 'done', note = ?, ticket_id = COALESCE(?, ticket_id), done_by = ?, done_at = ? WHERE call_id = ?").run(note, ticket || null, user.id, Date.now(), m.call_id);
  audit(user.id, 'service_missed_call_returned', 'telephony_call', m.call_id, { note, ticket: ticket || m.ticket_id || null });
  return { ok: true };
}

/* ------------------------------------------------------------------ complaints the database could not store */
const RETRY_MS = [60000, 60000, 300000, 900000, 3600000];
function failTest() { if (process.env.SERVICE_INTAKE_FAIL === '1') throw new Error('Simulated storage failure (test switch SERVICE_INTAKE_FAIL)'); }
function keepFailure(source, payload, loggedBy, error) {
  core.ensureSchema(); const now = Date.now(); const key = payload && payload.idempotency_key ? String(payload.idempotency_key) : null;
  if (key) { const had = db.prepare("SELECT id, payload FROM service_intake_failures WHERE status = 'waiting'").all().find((f) => { try { return JSON.parse(f.payload).idempotency_key === key; } catch (_) { return false; } }); if (had) return Number(had.id); }
  const id = Number(db.prepare("INSERT INTO service_intake_failures (source, payload, logged_by, error, status, tries, next_try_at, created_at, updated_at) VALUES (?,?,?,?,'waiting',1,?,?,?)")
    .run(source || null, JSON.stringify(payload || {}), loggedBy || null, txt(error, 500), now + RETRY_MS[0], now, now).lastInsertRowid);
  core.ringOnce(db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'crm_admin'").all().map((u) => Number(u.id)), `intakefail:${id}`, 'A service complaint could not be stored', `Source: ${source || 'unknown'}. The CRM keeps it and tries again. Open IT Admin > Automation.`);
  return id;
}
/** For every public or automatic source: the complaint becomes a ticket, or it is kept for the next try. */
function intake(source, fields, loggedBy, user = null) {
  const { createComplaintRecord } = require('../routes/service-complaints');
  const payload = { ...fields }; if (!payload.idempotency_key) payload.idempotency_key = `intake:${require('crypto').randomBytes(12).toString('hex')}`;
  try {
    failTest();
    return createComplaintRecord(payload, loggedBy, user, { allowIncomplete: true });
  } catch (e) {
    try { return { ok: true, queued: true, reference: `WAIT-${keepFailure(source, payload, loggedBy, e.message)}` }; } catch (e2) {
      console.error('[service intake]', e2.message);
      return { ok: false, status: 503, error: 'We could not save your request just now. Please try again in a few minutes or call us.' };
    }
  }
}
function retryIntake(opts = {}) {
  core.ensureSchema(); const now = Date.now(); const { createComplaintRecord } = require('../routes/service-complaints');
  const rows = db.prepare("SELECT * FROM service_intake_failures WHERE status = 'waiting' AND (next_try_at <= ? OR ? = 1) ORDER BY id LIMIT 100").all(now, opts.all ? 1 : 0);
  let stored = 0; let failed = 0;
  rows.forEach((f) => {
    try {
      failTest();
      const r = createComplaintRecord(JSON.parse(f.payload), f.logged_by, null, { allowIncomplete: true });
      if (!r.ok) throw new Error(r.error || 'not accepted');
      const key = String(JSON.parse(f.payload).idempotency_key || '');
      if (key.startsWith('dealer-request:')) db.prepare('UPDATE dealer_requests SET service_complaint_id = ? WHERE id = ? AND service_complaint_id IS NULL').run(r.row.id, key.slice(15));
      db.prepare("UPDATE service_intake_failures SET status = 'stored', ticket_id = ?, tries = tries + 1, updated_at = ? WHERE id = ?").run(r.row.id, now, f.id); stored += 1;
    } catch (e) {
      const tries = num(f.tries) + 1;
      db.prepare('UPDATE service_intake_failures SET tries = ?, error = ?, next_try_at = ?, updated_at = ? WHERE id = ?').run(tries, txt(e.message, 500), now + RETRY_MS[Math.min(tries, RETRY_MS.length) - 1], now, f.id); failed += 1;
    }
  });
  if (failed) throw new Error(`${failed} complaint(s) could not be stored yet (${stored} stored)`);
  return { tried: rows.length, stored };
}
/** For IT: no customer details, only source, error and progress. */
function intakeHealth() {
  core.ensureSchema();
  return { waiting: db.prepare("SELECT COUNT(*) k FROM service_intake_failures WHERE status = 'waiting'").get().k, rows: db.prepare('SELECT id, source, error, status, tries, next_try_at, created_at, ticket_id FROM service_intake_failures ORDER BY id DESC LIMIT 50').all() };
}

module.exports = { NEEDS, DUP_KIND, OUTCOMES, EVIDENCE, needsOf, deskFor, heads, announce, detectDuplicate, decideDuplicate, saveDetails, checkCoverage, claimLocation, holdClaim, chargesBlock, acceptCharges, startCall, recordCall, callHistory, confirmDate, applyConfirmedDate,
  reopen, decideReopen, reopenRequests, reopenHistory, unhappy, onFeedback, olderThanWindow, reopenDeciders, TERMS, SETTLEMENT, settlementOf, estimateAccepted, clearances, decideClearance, paymentBlock, corrections, decideCorrection, onMissedCall, missedCalls, doneMissed, intake, retryIntake, intakeHealth, keepFailure };
