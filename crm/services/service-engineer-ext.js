'use strict';

/**
 * Service Engineer (2.09) completion layer, 21 Dec 2026. Builds on My Portal (routes/service-jobs.js), the 2.10 service
 * core (services/service-ops-core.js: communication log, visit confirmations, rules) and the AMC visit routes.
 *
 *  - Job context for the job sheet: customer / machine service history, repeat-complaint marker, the customer contact log
 *    (call outcomes and callbacks), visit confirmations and the maintenance checklist of an AMC visit.
 *  - Maintenance checklist: the items are set by the Super Admin (service rules pm_checklist_items; empty = no checklist,
 *    the CRM invents no technical items). When set, an AMC visit cannot be completed before the engineer saves it; an item
 *    marked "needs attention" tells the state's Service Manager.
 *  - Spare delivery: the requesting engineer confirms that a dispatched spare reached them (Stores is told).
 *  - My month: completed jobs, time on site, first-visit fixes, reopened tickets, remote fixes, customer rating.
 *  - Callback reminders: an engineer's callback (next follow-up in the contact log) rings them once on the due day.
 * Nothing here closes a complaint or moves an engineer.
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, txt, fail, isSA, today, audit, names } = core;
const ITEM_STATUS = { ok: 'OK', attention: 'Needs attention', na: 'Not applicable' };
const isEngineer = (u) => !!u && u.tier === 'service_engineer';

let ready = false;
function ensure() {
  if (ready) return;
  core.ensureSchema();
  const add = (table, cols) => { let have = []; try { have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name); } catch (_) { return; } if (!have.length) return; cols.forEach(([c, t]) => { if (!have.includes(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${t}`); }); };
  add('service_visits', [['pm_checklist_json', 'TEXT'], ['pm_checklist_at', 'INTEGER'], ['pm_checklist_by', 'INTEGER']]);
  add('spare_part_requests', [['received_at', 'INTEGER'], ['received_by', 'INTEGER']]);
  add('service_complaints', [['resolution_mode', 'TEXT']]);
  ready = true;
}
const checklistItems = () => (Array.isArray(core.getRules().pm_checklist_items) ? core.getRules().pm_checklist_items : []);
/** Machine type of an AMC visit: the contract's item first, else the customer's enquiry (manual type wins there). */
function visitMachineType(v) {
  const MT = require('./machine-type');
  const amc = v.amc_id ? db.prepare('SELECT item FROM amc WHERE id = ?').get(v.amc_id) : null;
  const fromItem = amc && amc.item ? MT.detect(amc.item) : null;
  if (fromItem && fromItem !== 'SERVICE') return fromItem;
  const lead = v.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(v.lead_id) : null;
  if (!lead) return null;
  const t = MT.attach([{ ...lead }])[0].machine_type;
  return t && t !== 'SERVICE' && t !== 'OTHER' ? t : null;
}
/** The checklist for this visit: its machine type's own list when the Super Admin set one, else the general list. */
function checklistFor(v) {
  const rules = core.getRules();
  const type = visitMachineType(v);
  const own = type && Array.isArray((rules.pm_checklist_by_type || {})[type]) ? rules.pm_checklist_by_type[type] : null;
  if (own && own.length) return { items: own, machine_type: type, source: 'machine_type' };
  return { items: checklistItems(), machine_type: type, source: 'general' };
}

/* ------------------------------------------------------------------ access */
function ticketOf(user, id) { return core.ticketFor(user, id); }
function visitOf(user, id) {
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(String(id || ''));
  if (!v || !require('../routes/amc').visitVisible(v, user)) fail(404, 'Visit not found in your area');
  return v;
}

/* ------------------------------------------------------------------ job context */
function historyFor(leadId, machineId, exclude) {
  const nm = names(); const out = [];
  if (leadId || machineId) {
    db.prepare(`SELECT id, complaint, status, problem_cause, action_taken, owner_id, created_at, closed_at, resolved_at, reopen_count, machine_id FROM service_complaints
      WHERE (lead_id = ? OR (? IS NOT NULL AND machine_id = ?)) AND id != ? ORDER BY created_at DESC LIMIT 15`).all(leadId || '', machineId || null, machineId || null, exclude || '')
      .forEach((t) => out.push({ type: 'ticket', id: t.id, date: t.created_at, what: txt(t.complaint, 160), cause: t.problem_cause || null, work: t.action_taken || null, status: t.status, engineer: nm.get(Number(t.owner_id)) || null, reopened: num(t.reopen_count) }));
    db.prepare(`SELECT id, amc_id, scheduled_date, status, action_taken, owner_id, check_out_at FROM service_visits WHERE lead_id = ? AND service_complaint_id IS NULL AND id != ? AND status = 'completed' ORDER BY scheduled_date DESC LIMIT 10`).all(leadId || '', exclude || '')
      .forEach((v) => out.push({ type: v.amc_id ? 'amc_visit' : 'visit', id: v.id, date: v.check_out_at || Date.parse(`${v.scheduled_date}T00:00:00Z`), what: v.amc_id ? `Maintenance visit (${v.amc_id})` : 'Service visit', work: v.action_taken || null, status: v.status, engineer: nm.get(Number(v.owner_id)) || null }));
  }
  return out.sort((a, b) => num(b.date) - num(a.date)).slice(0, 20);
}
/** Repeat complaint: reopened, or another ticket for the same customer / machine within the review window (rule, 90 days). */
function repeatOf(t) {
  const days = Number(core.getRules().repeat_window_days) || 90;
  const since = num(t.created_at) - days * 86400000;
  const earlier = db.prepare('SELECT COUNT(*) n FROM service_complaints WHERE id != ? AND created_at >= ? AND created_at <= ? AND (lead_id = ? OR (? IS NOT NULL AND machine_id = ?))')
    .get(t.id, since, num(t.created_at), t.lead_id || '', t.machine_id || null, t.machine_id || null).n;
  return { reopened: num(t.reopen_count), earlier_90d: earlier, earlier, window_days: days, is_repeat: num(t.reopen_count) > 0 || earlier > 0 };
}
function context(user, kind, id) {
  ensure();
  if (kind === 'ticket') {
    const t = ticketOf(user, id);
    return { kind, id: t.id, history: historyFor(t.lead_id, t.machine_id, t.id), repeat: repeatOf(t), comms: core.commsFor(user, 'ticket', t.id),
      confirmations: confirmations('ticket_id', t.id), resolution_mode: t.resolution_mode || null, remote_fix_allowed: core.getRules().remote_fix_allowed !== false,
      can_remote_fix: ['new', 'assigned', 'visit_scheduled'].includes(t.status) && !t.visit_started_at && core.getRules().remote_fix_allowed !== false };
  }
  if (kind === 'visit') {
    const v = visitOf(user, id);
    const cl = checklistFor(v); const items = cl.items;
    return { kind, id: v.id, history: historyFor(v.lead_id, v.machine_id || null, v.id), repeat: null, comms: core.commsFor(user, 'visit', v.id),
      confirmations: confirmations('visit_id', v.id),
      checklist: v.amc_id && !v.service_complaint_id ? { items, saved: v.pm_checklist_json ? JSON.parse(v.pm_checklist_json) : null, saved_at: v.pm_checklist_at || null, required: items.length > 0, statuses: ITEM_STATUS, machine_type: cl.machine_type, source: cl.source } : null };
  }
  fail(400, 'Unknown job type');
  return null;
}
function confirmations(col, id) {
  try { const nm = names(); return db.prepare(`SELECT * FROM service_visit_confirmations WHERE ${col} = ? ORDER BY id DESC LIMIT 10`).all(id).map((c) => ({ status: c.status, date: c.proposed_date || c.confirmed_date || null, note: c.note || c.remarks || null, by: nm.get(Number(c.recorded_by)) || null, at: c.created_at })); } catch (_) { return []; }
}

/* ------------------------------------------------------------------ preventive maintenance checklist */
function saveChecklist(user, visitId, body = {}) {
  ensure();
  const v = visitOf(user, visitId);
  if (!v.amc_id || v.service_complaint_id) fail(400, 'The checklist belongs to AMC maintenance visits');
  if (!(isSA(user) || Number(v.owner_id) === Number(user.id))) fail(403, 'Only the engineer of this visit fills in the checklist');
  if (v.status === 'completed') fail(409, 'The visit is already completed');
  const cl = checklistFor(v); const items = cl.items; if (!items.length) fail(409, 'No maintenance checklist is set by the Super Admin');
  const given = Array.isArray(body.items) ? body.items : [];
  const out = items.map((label, i) => {
    const g = given.find((x) => txt(x.item, 120) === label) || given[i] || {};
    const status = ITEM_STATUS[g.status] ? g.status : null;
    if (!status) fail(400, `Mark "${label}" as OK, needs attention or not applicable`);
    const note = txt(g.note, 300);
    if (status === 'attention' && note.length < 3) fail(400, `Write what needs attention on "${label}"`);
    return { item: label, status, note: note || null };
  });
  db.prepare('UPDATE service_visits SET pm_checklist_json = ?, pm_checklist_at = ?, pm_checklist_by = ? WHERE id = ?').run(JSON.stringify(out), Date.now(), user.id, v.id);
  audit(user.id, 'pm_checklist_saved', 'service_visit', v.id, { amc_id: v.amc_id, machine_type: cl.machine_type, checklist: cl.source, attention: out.filter((x) => x.status === 'attention').map((x) => x.item) });
  const bad = out.filter((x) => x.status === 'attention');
  if (bad.length) {
    const lead = db.prepare('SELECT state, company, name FROM leads WHERE id = ?').get(v.lead_id) || {};
    core.ringOnce(core.managersFor(lead.state), `pm-attn:${v.id}:${Date.now()}`, `Maintenance visit ${v.id}: ${bad.length} item(s) need attention`,
      `${lead.company || lead.name || 'Customer'}: ${bad.map((x) => `${x.item} (${x.note})`).join('; ')}`.slice(0, 400), v.lead_id);
  }
  return { ok: true, items: out };
}
/** Completing an AMC visit: refused while a configured checklist is not saved. Called from routes/amc.js. */
function checklistBlock(v) {
  ensure();
  if (!v || !v.amc_id || v.service_complaint_id || !checklistFor(v).items.length) return null;
  const fresh = db.prepare('SELECT pm_checklist_json FROM service_visits WHERE id = ?').get(v.id) || {};
  return fresh.pm_checklist_json ? null : 'Fill in the maintenance checklist before completing the visit';
}

/* ------------------------------------------------------------------ spare delivery */
function spareReceived(user, id) {
  ensure();
  const r = db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(String(id || ''));
  if (!r) fail(404, 'Spare request not found');
  if (!(isSA(user) || Number(r.requested_by) === Number(user.id))) fail(403, 'Only the engineer who asked for the spare confirms receipt');
  if (r.status !== 'dispatched') fail(409, r.status === 'pending' || r.status === 'approved' ? 'Stores has not dispatched this spare yet' : `This spare request is ${r.status}`);
  if (r.received_at) return { ok: true, already: true, received_at: r.received_at };
  const now = Date.now();
  db.prepare('UPDATE spare_part_requests SET received_at = ?, received_by = ? WHERE id = ?').run(now, user.id, r.id);
  audit(user.id, 'spare_request_received', 'spare_part_request', r.id, { part_id: r.part_id, qty: r.qty });
  if (r.decided_by) core.ring([r.decided_by], `spare-rcv:${r.id}`, `Spare received: ${r.id}`, `${user.name || 'The engineer'} confirmed that the spare reached them.`, null);
  return { ok: true, received_at: now };
}

/* ------------------------------------------------------------------ remote fix */
/** A ticket fixed by phone / video without a visit: the report goes to the usual review and customer confirmation. */
function remoteFix(user, ticketId, body = {}) {
  ensure();
  if (core.getRules().remote_fix_allowed === false) fail(409, 'Remote fixes are switched off by the Super Admin');
  const t = ticketOf(user, ticketId);
  if (!(isSA(user) || (isEngineer(user) && Number(t.owner_id) === Number(user.id)) || ['service_manager'].includes(user.tier))) fail(403, 'Only the assigned engineer or the Service Manager records a remote fix');
  if (!['new', 'assigned', 'visit_scheduled'].includes(t.status) || t.visit_started_at) fail(409, 'A remote fix is recorded before a visit starts');
  const how = ['phone', 'video', 'whatsapp', 'email'].includes(body.how) ? body.how : null; if (!how) fail(400, 'Say how it was fixed (phone, video, WhatsApp or e-mail)');
  const cause = txt(body.problem_cause, 1000); const action = txt(body.action_taken, 2000);
  if (cause.length < 5) fail(400, 'Write the cause found (at least 5 characters)');
  if (action.length < 5) fail(400, 'Write what the customer was guided to do (at least 5 characters)');
  const now = Date.now();
  db.transaction(() => {
    db.prepare(`UPDATE service_complaints SET status = 'resolved', resolution_mode = 'remote', problem_cause = ?, action_taken = ?, resolution_notes = COALESCE(?, resolution_notes), resolved_at = ?, updated_at = ? WHERE id = ?`)
      .run(cause, action, `Fixed remotely by ${how}`, now, now, t.id);
    // A visit booked for this ticket is no longer needed: cancelled (never marked done).
    db.prepare("UPDATE service_visits SET status = 'cancelled', updated_at = ? WHERE service_complaint_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled')").run(now, t.id);
  })();
  try { core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: how === 'video' || how === 'phone' ? 'call' : how, kind: 'communication', summary: `Remote fix (${how}): ${action}`.slice(0, 2000), close_open_followups: true }); } catch (_) { /* the log never blocks the fix */ }
  // The same follow-on as a resolve after a visit: report review notice, customer feedback request, the logger is told.
  try { core.onReportSubmitted(t.id, user.id); } catch (e) { console.error('[remote fix] review notice', e.message); }
  try { require('../routes/feedback').requestFeedback('service_completed', 'service_complaint', t.id, t.lead_id); } catch (_) { /* best effort */ }
  try { require('../routes/notifications').notifyServiceComplaintResolved(t, t.logged_by); } catch (_) { /* best effort */ }
  audit(user.id, 'service_complaint_resolved', 'service_complaint', t.id, { remote: true, how, problem_cause: cause });
  return { ok: true, status: 'resolved', resolution_mode: 'remote' };
}

/* ------------------------------------------------------------------ my month */
function performance(user, uid) {
  ensure();
  const month = today().slice(0, 7); const start = Date.parse(`${month}-01T00:00:00Z`) - 5.5 * 3600000;
  const closed = db.prepare("SELECT id, reopen_count, resolution_mode, visit_started_at, check_out_at FROM service_complaints WHERE owner_id = ? AND status IN ('resolved','closed') AND COALESCE(resolved_at, closed_at, updated_at) >= ?").all(uid, start);
  const visitsPer = (id) => db.prepare("SELECT COUNT(*) n FROM service_visits WHERE service_complaint_id = ? AND visit_started_at IS NOT NULL").get(id).n;
  const firstFix = closed.filter((t) => !num(t.reopen_count) && (t.resolution_mode === 'remote' || visitsPer(t.id) <= 1)).length;
  const pm = db.prepare("SELECT COUNT(*) n FROM service_visits WHERE owner_id = ? AND service_complaint_id IS NULL AND status = 'completed' AND COALESCE(check_out_at, updated_at) >= ?").get(uid, start).n;
  let rating = null;
  try { const r = db.prepare("SELECT AVG(f.rating) a, COUNT(*) n FROM feedback_requests f JOIN service_complaints c ON c.id = f.entity_id WHERE f.entity_type = 'service_complaint' AND f.status = 'submitted' AND c.owner_id = ? AND COALESCE(f.submitted_at, f.updated_at, f.created_at) >= ?").get(uid, start); rating = r && r.n ? { average: Math.round(r.a * 10) / 10, answers: r.n } : null; } catch (_) { rating = null; }
  const reopened = db.prepare('SELECT COUNT(*) n FROM service_complaints WHERE owner_id = ? AND reopen_count > 0 AND updated_at >= ?').get(uid, start).n;
  return { month, tickets_done: closed.length, maintenance_visits_done: pm, first_visit_fixes: firstFix, first_fix_rate: closed.length ? Math.round((firstFix / closed.length) * 100) : null,
    remote_fixes: closed.filter((t) => t.resolution_mode === 'remote').length, field_fixes: closed.filter((t) => t.resolution_mode !== 'remote').length, reopened, rating };
}

/* ------------------------------------------------------------------ callbacks */
/** Callbacks of the engineer due today or earlier (open follow-ups in the contact log). */
function callbacks(uid) {
  ensure();
  return db.prepare("SELECT id, entity_type, entity_id, next_followup_date, summary FROM service_comms WHERE recorded_by = ? AND next_followup_date IS NOT NULL AND followup_done_at IS NULL ORDER BY next_followup_date").all(uid)
    .map((c) => ({ id: c.id, job: c.entity_type === 'ticket' ? `ticket:${c.entity_id}` : `visit:${c.entity_id}`, entity_id: c.entity_id, due: c.next_followup_date, overdue: c.next_followup_date < today(), summary: txt(c.summary, 160) }));
}
/** Job (every 15 minutes): each due callback rings the engineer who set it, once. */
function callbackSweep() {
  ensure();
  let n = 0;
  db.prepare("SELECT c.id, c.recorded_by, c.entity_type, c.entity_id, c.next_followup_date, c.summary FROM service_comms c JOIN users u ON u.id = c.recorded_by WHERE u.tier = 'service_engineer' AND u.is_active = 1 AND c.next_followup_date IS NOT NULL AND c.next_followup_date <= ? AND c.followup_done_at IS NULL").all(today())
    .forEach((c) => { n += core.ringOnce([c.recorded_by], `se-callback:${c.id}`, `Callback due: ${c.entity_id}`, `You planned to call the customer back on ${c.next_followup_date}: ${txt(c.summary, 160)}`, null); });
  return n;
}

module.exports = { ensure, checklistFor, visitMachineType, context, saveChecklist, checklistBlock, spareReceived, remoteFix, performance, callbacks, callbackSweep, repeatOf, ITEM_STATUS };
