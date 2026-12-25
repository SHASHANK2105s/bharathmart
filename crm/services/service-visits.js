'use strict';
/**
 * Visit booking (20 Dec 2026, Support Coordinator 2.10 completion): one place that books, moves and cancels the visit of
 * a ticket, whoever asks (Service Engineer, manager, or the date a customer agreed with the coordinator).
 *   - the date is a real date, today or later, within the limit of the Super Admin
 *   - an engineer must be assigned first
 *   - no visit on a day the engineer is on approved leave, or already has the allowed number of visits; a manager may
 *     book over it with a reason
 *   - moving or cancelling needs a reason; every change stays in the ticket's visit history and in the audit log
 */
const db = require('../db');
const core = require('./service-ops-core');
const policy = require('./service-policy');

const { txt, fail, isSA, audit } = core;
const MANAGERS = ['service_manager', 'state_head', 'branch_head', 'sales_head', 'sales_director'];
const isManager = (u) => isSA(u) || (!!u && MANAGERS.includes(u.tier));
const activeVisit = (ticketId) => db.prepare("SELECT * FROM service_visits WHERE service_complaint_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled') ORDER BY scheduled_date DESC LIMIT 1").get(ticketId) || null;

/** Why this engineer cannot visit on this day (null when free). */
function conflict(ownerId, day, ticketId = null, rules = policy.getRules()) {
  const who = (db.prepare('SELECT name FROM users WHERE id = ?').get(ownerId) || {}).name || 'The engineer';
  let lv = null; try { lv = db.prepare("SELECT end_date FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?").get(ownerId, day, day); } catch (_) { lv = null; }
  if (lv) return `${who} is on leave on ${day} (until ${lv.end_date})`;
  const n = db.prepare("SELECT COUNT(*) k FROM service_visits WHERE owner_id = ? AND scheduled_date = ? AND COALESCE(status,'') NOT IN ('completed','cancelled') AND COALESCE(service_complaint_id,'') != ?").get(ownerId, day, ticketId || '').k;
  return n >= rules.visits_per_day_max ? `${who} already has ${n} visit${n === 1 ? '' : 's'} on ${day} (limit ${rules.visits_per_day_max})` : null;
}

const bookTx = db.transaction((user, ticketId, opts) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(ticketId);
  if (['resolved', 'closed'].includes(row.status)) fail(409, `Cannot schedule a visit for a ${row.status} complaint`);
  const day = policy.visitDate(opts.date, opts.label);
  if (!row.owner_id) fail(409, 'The Service Manager must assign an engineer before a visit is booked', { code: 'ENGINEER_REQUIRED' });
  const moving = row.status === 'visit_scheduled' && !!row.visit_scheduled_date;
  const reason = txt(opts.reason, 500);
  if (moving && row.visit_scheduled_date === day) return { row, visit: activeVisit(row.id), unchanged: true };
  if (moving && reason.length < 3) fail(400, 'Write why the visit date changes', { code: 'REASON_REQUIRED' });
  const clash = conflict(row.owner_id, day, row.id);
  if (clash) {
    if (!(opts.override && isManager(user))) fail(409, `${clash}. Choose another date${isManager(user) ? ', or book it anyway with a reason' : ' or ask the Service Manager'}.`, { code: 'VISIT_CONFLICT', conflict: clash });
    if (reason.length < 5) fail(400, 'Write why the visit is booked although the engineer is not free', { code: 'REASON_REQUIRED' });
  }
  const now = Date.now();
  let history = []; try { history = JSON.parse(row.visit_reschedule_history || '[]'); } catch (_) { history = []; }
  if (moving) history.push({ previous_date: row.visit_scheduled_date, new_date: day, reason, rescheduled_by: user.id, rescheduled_at: now });
  db.prepare("UPDATE service_complaints SET status = 'visit_scheduled', visit_scheduled_date = ?, visit_reschedule_history = ?, visit_booked_at = COALESCE(visit_booked_at, ?), updated_at = ? WHERE id = ?")
    .run(day, JSON.stringify(history), now, now, row.id);
  let visit = activeVisit(row.id);
  if (!visit) {
    const id = db.nextSequentialId('service_visits', 'SV-');
    const info = policy.machineCoverage(row); const amcId = info.amc && ['Active', 'Expiring'].includes(info.amc.status) ? info.amc.id : null;
    db.prepare(`INSERT INTO service_visits (id, amc_id, service_complaint_id, lead_id, item, scheduled_date, owner_id, status, history, priority, complaint, machine_id, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,'upcoming','[]',?,?,?,?,?)`)
      .run(id, amcId, row.id, row.lead_id || null, row.product || 'General Service Equipment', day, row.owner_id, row.priority || 'normal', row.complaint, row.machine_id || null, now, now);
  } else {
    let vh = []; try { vh = JSON.parse(visit.history || '[]'); } catch (_) { vh = []; }
    if (visit.scheduled_date !== day) vh.push(visit.scheduled_date);
    db.prepare('UPDATE service_visits SET scheduled_date = ?, owner_id = ?, machine_id = COALESCE(?, machine_id), status = ?, history = ?, updated_at = ? WHERE id = ?')
      .run(day, row.owner_id, row.machine_id || null, moving ? 'rescheduled' : 'upcoming', JSON.stringify(vh), now, visit.id);
  }
  visit = activeVisit(row.id);
  audit(user.id, moving ? 'service_complaint_visit_rescheduled' : 'service_complaint_visit_scheduled', 'service_complaint', row.id,
    { previous_date: moving ? row.visit_scheduled_date : undefined, new_date: moving ? day : undefined, visit_scheduled_date: day, reason: reason || null, visit_id: visit ? visit.id : null, over_conflict: clash || undefined, customer_agreed: opts.customerAgreed || undefined });
  return { row: db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id), visit, moved: moving };
}).immediate;

/** opts: { date, label, reason, override, customerAgreed }. Throws { status, message, extra.code }. */
function book(user, ticketId, opts = {}) {
  core.ensureSchema();
  const out = bookTx(user, ticketId, opts);
  if (!out.unchanged) {
    const n = require('../routes/notifications');
    try { if (out.moved) n.notifyServiceComplaintVisitRescheduled(out.row, out.row.owner_id); else n.notifyServiceComplaintVisitScheduled(out.row, out.row.owner_id); } catch (_) { /* never blocks */ }
  }
  return out;
}

function cancel(user, ticketId, opts = {}) {
  core.ensureSchema();
  const reason = txt(opts.reason, 500);
  const tx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(ticketId);
    if (row.status !== 'visit_scheduled') fail(409, 'There is no booked visit to cancel');
    if (reason.length < 5) fail(400, 'Write why the visit is cancelled', { code: 'REASON_REQUIRED' });
    const now = Date.now(); const visit = activeVisit(row.id);
    let history = []; try { history = JSON.parse(row.visit_reschedule_history || '[]'); } catch (_) { history = []; }
    history.push({ previous_date: row.visit_scheduled_date, new_date: null, cancelled: true, reason, rescheduled_by: user.id, rescheduled_at: now });
    if (row.visit_scheduled_date && row.visit_scheduled_date < policy.istDay(now)) policy.noteMiss(row.id, 'visit', Date.parse(`${row.visit_scheduled_date}T18:30:00Z`) - 5.5 * 3600000, now, 'visit cancelled after its date');
    db.prepare("UPDATE service_complaints SET status = 'assigned', visit_scheduled_date = NULL, visit_booked_at = NULL, visit_reschedule_history = ?, sla_started_at = ?, sla_due_at = ?, sla_breached_at = NULL, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(history), now, policy.bookingDue(now, row.priority), now, row.id);
    if (visit) db.prepare("UPDATE service_visits SET status = 'cancelled', summary_notes = COALESCE(summary_notes, ?), updated_at = ? WHERE id = ?").run(`Cancelled: ${reason}`, now, visit.id);
    audit(user.id, 'service_complaint_visit_cancelled', 'service_complaint', row.id, { previous_date: row.visit_scheduled_date, reason, visit_id: visit ? visit.id : null });
    return row;
  });
  const row = tx.immediate();
  const to = [row.owner_id, ...core.coordinatorsFor(row.state)].filter((x) => x && Number(x) !== Number(user.id));
  core.ring(to, `vcancel:${row.id}`, `Visit cancelled: ${row.id}`, `${row.company || row.name}, ${row.visit_scheduled_date}. ${reason} A new date is needed.`.slice(0, 240), row.lead_id);
  return db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id);
}

module.exports = { book, cancel, conflict, activeVisit, isManager };
