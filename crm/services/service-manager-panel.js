'use strict';

/**
 * Service Manager panel (spec 2.8, 3 Dec 2026). One service behind /api/service-manager (routes/service-manager.js).
 * Built on the shared service core (services/service-ops-core.js) and the existing service records: tickets
 * (service_complaints), visits (service_visits), AMC (amc), spares (spare_part_requests), service estimates
 * (service_repair_estimates) and feedback. Nothing is copied into new ticket, customer, machine or contract tables.
 *
 * Who: the Service Manager (their configured state / team scope through complaintVisible) and the Super Admin.
 * Rights: service_tickets V to open, service_assignment E to assign (A = emergency assignment over the overload limit),
 * service_tickets A to review reports, service_tickets X (or dashboards_reports X) to export.
 *
 * New tables here: service_exceptions (free service / warranty exception / charge waiver / other deviation) with the
 * Service Manager's limit from the service rules and escalation above it.
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, txt, fail, same, isSA, istDay, today, inList, can, audit, names, DAY } = core;

const mayPanel = (u) => !!u && (isSA(u) || u.tier === 'service_manager');
function guard(user) {
  if (!mayPanel(user)) fail(403, 'The Service Manager panel is for Service Managers and the Super Admin');
  if (!can(user, 'service_tickets', 'V')) fail(403, 'Your role cannot view service tickets', { module: 'service_tickets' });
}

/* ------------------------------------------------------------------ cards */
const CARDS = [
  ['total', 'Total service tickets', 'Logged in the period'],
  ['new', 'New complaints', 'Not yet assigned or reviewed'],
  ['unassigned', 'Unassigned tickets', 'Open, no engineer'],
  ['assigned', 'Assigned tickets', 'Engineer assigned, visit not booked'],
  ['open', 'Open tickets', 'Not yet resolved'],
  ['high', 'High priority', 'Open, high'],
  ['emergency', 'Emergency requests', 'Open, emergency'],
  ['visits_today', 'Visits today', 'Booked for today'],
  ['visits_overdue', 'Overdue visits', 'Visit date passed, not started'],
  ['awaiting_report', 'Awaiting engineer report', 'Visit done, no report'],
  ['awaiting_review', 'Reports to review', 'Resolved, report not approved'],
  ['spares_pending', 'Spare parts pending', 'Requests not yet issued'],
  ['awaiting_confirmation', 'Awaiting customer confirmation', 'Report approved, not closed'],
  ['resolved', 'Resolved', 'Resolved in the period'],
  ['closed', 'Closed', 'Closed in the period'],
  ['amc', 'AMC-related requests', 'Open, customer has an AMC'],
];
// Snapshot cards ignore the period (they are "now"); the rest count records of the period.
const PERIOD_CARDS = new Set(['total', 'resolved', 'closed']);
function cardTest(key, r, rg) {
  const t = today();
  const inRange = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  switch (key) {
    case 'total': return inRange(r.created_at);
    case 'new': return r.status === 'new';
    case 'unassigned': return r.open && !r.engineer_id;
    case 'assigned': return r.status === 'assigned';
    case 'open': return r.open;
    case 'high': return r.open && r.priority === 'high';
    case 'emergency': return r.open && r.priority === 'urgent';
    case 'visits_today': return r.open && r.visit_date === t;
    case 'visits_overdue': return r.visit_overdue;
    case 'awaiting_report': return r.awaiting_report;
    case 'awaiting_review': return r.awaiting_review;
    case 'spares_pending': return r.spares_pending > 0;
    case 'awaiting_confirmation': return r.awaiting_confirmation;
    case 'resolved': return inRange(r.resolved_at);
    case 'closed': return r.status === 'closed' && inRange(r.closed_at);
    case 'amc': return r.open && r.amc_related;
    case 'delayed': return r.delayed;
    case 'repeat': return r.repeat_count > 0;
    case 'escalated': return r.escalations_open > 0;
    case 'disputed': return r.disputed;
    default: return true;
  }
}

function scopedRows(user, q = {}) {
  const rules = core.getRules();
  const rows = core.applyTicketFilters(core.ticketRows(user, { rules }), q);
  return { rules, rows };
}

function dashboard(user, q = {}) {
  guard(user);
  const rg = core.range(q);
  const { rules, rows } = scopedRows(user, q);
  const cards = CARDS.map(([key, label, hint]) => ({ key, label, hint, period: PERIOD_CARDS.has(key), value: rows.filter((r) => cardTest(key, r, rg)).length }));
  const engineers = core.engineersInScope(user).filter((u) => u.is_active === 1);
  const load = workloadMap(engineers.map((e) => e.id));
  const overloaded = engineers.filter((e) => (load.get(Number(e.id)) || 0) >= rules.overload_max).map((e) => ({ id: e.id, name: e.name, open: load.get(Number(e.id)) || 0 }));
  const t = today();
  const upcoming = rows.filter((r) => r.open && r.visit_date && r.visit_date >= t).sort((a, b) => String(a.visit_date).localeCompare(String(b.visit_date))).slice(0, 8)
    .map((r) => ({ id: r.id, customer: r.customer, engineer: r.engineer, visit_date: r.visit_date, priority_label: r.priority_label }));
  const urgent = rows.filter((r) => r.open && (r.priority === 'urgent' || r.delayed || r.escalations_open)).slice(0, 10)
    .map((r) => ({ id: r.id, customer: r.customer, priority: r.priority, priority_label: r.priority_label, status: r.status, engineer: r.engineer, delayed: r.delayed, escalations_open: r.escalations_open }));
  return {
    range: rg, cards, rules: { priority_labels: rules.priority_labels, overload_max: rules.overload_max, report_review_required: rules.report_review_required },
    options: core.filterOptions(rows, engineers), overloaded, upcoming, urgent,
    escalations_open: core.escalations(user, { status: 'open' }).length,
    who: { name: user.name, state: isSA(user) ? 'All states' : (user.state || ''), scope: user.access_scope || null },
    can: { assign: can(user, 'service_assignment', 'E'), emergency: can(user, 'service_assignment', 'A'), review: can(user, 'service_tickets', 'A'), export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X') },
  };
}

/* ------------------------------------------------------------------ tickets */
function tickets(user, q = {}) {
  guard(user);
  const rg = core.range({ ...q, period: q.period || 'all' });
  const { rows } = scopedRows(user, q);
  let out = rows;
  if (q.card) out = out.filter((r) => cardTest(q.card, r, rg));
  else if (q.period && q.period !== 'all') out = out.filter((r) => num(r.created_at) >= rg.fromMs && num(r.created_at) <= rg.toMs);
  const total = out.length;
  const page = Math.max(1, Number(q.page) || 1); const size = Math.min(200, Math.max(10, Number(q.size) || 50));
  return { total, page, size, rows: out.slice((page - 1) * size, page * size) };
}

function ticketDetail(user, id) {
  guard(user);
  const t = core.ticketFor(user, id);
  const row = core.ticketRows(user).find((r) => r.id === t.id);
  const nm = names();
  // Previous service history: other tickets on the same machine, else the same customer phone.
  const hist = db.prepare(`SELECT id, status, priority, complaint, created_at, resolved_at, owner_id FROM service_complaints
    WHERE id != ? AND ((machine_id IS NOT NULL AND machine_id = ?) OR (machine_serial_number IS NOT NULL AND LOWER(machine_serial_number) = LOWER(?)) OR (phone IS NOT NULL AND phone = ?))
    ORDER BY created_at DESC LIMIT 20`).all(t.id, t.machine_id || null, t.machine_serial_number || null, t.phone || null)
    .map((h) => ({ ...h, complaint: txt(h.complaint, 160), engineer: nm.get(Number(h.owner_id)) || null }));
  core.ensureSchema();
  const assignments = db.prepare('SELECT * FROM service_assignment_history WHERE ticket_id = ? ORDER BY id DESC').all(t.id)
    .map((a) => ({ ...a, from: nm.get(Number(a.previous_owner_id)) || null, to: nm.get(Number(a.new_owner_id)) || null, by: nm.get(Number(a.actor_id)) || null }));
  const visits = db.prepare('SELECT id, scheduled_date, status, owner_id, purpose, summary_notes, history FROM service_visits WHERE service_complaint_id = ? ORDER BY scheduled_date DESC').all(t.id)
    .map((v) => ({ ...v, engineer: nm.get(Number(v.owner_id)) || null }));
  let reschedules = []; try { reschedules = JSON.parse(t.visit_reschedule_history || '[]'); } catch (_) { reschedules = []; }
  const estimates = db.prepare('SELECT id, status, total_amount, discount_pct, created_by, reviewer_id, reviewed_at, approval_notes, created_at FROM service_repair_estimates WHERE complaint_id = ? ORDER BY created_at DESC').all(t.id)
    .map((e) => ({ ...e, created_by_name: nm.get(Number(e.created_by)) || null, reviewer_name: nm.get(Number(e.reviewer_id)) || null }));
  ensureExceptions();
  const exceptions = db.prepare('SELECT * FROM service_exceptions WHERE ticket_id = ? ORDER BY created_at DESC').all(t.id).map(exceptionOut(nm));
  return {
    ticket: { ...row, address: t.address || null, complaint_full: t.complaint, visit_reschedules: reschedules, closure_notes: t.closure_notes || null },
    history: hist, assignments, visits, estimates, exceptions,
    comms: core.commsFor(user, 'ticket', t.id),
    escalations: core.escalations(user, {}).filter((e) => e.entity_type === 'ticket' && e.entity_id === t.id),
    report: core.reportDetail(user, t.id),
    spares: core.spareRows(user, { tickets: row ? [row] : [] }).filter((s) => s.ticket === t.id),
    can: { assign: can(user, 'service_assignment', 'E') && row && row.open, review: can(user, 'service_tickets', 'A') && !!row && (row.has_report || row.status === 'resolved') && row.status !== 'closed', priority: !!row && row.status !== 'closed' },
  };
}

/* ------------------------------------------------------------------ assignment */
function workloadMap(ids) {
  if (!ids.length) return new Map();
  return new Map(db.prepare(`SELECT owner_id, COUNT(*) n FROM service_complaints WHERE status IN ('new','assigned','visit_scheduled','in_progress') AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(...ids).map((r) => [Number(r.owner_id), r.n]));
}
const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

// Every in-scope engineer scored for this ticket. Technical skill and urgency come first, then travel (distance or
// city / state cover), then availability and workload. Engineers on leave or inactive are listed but not eligible;
// overloaded engineers are eligible only for an emergency assignment.
function candidates(user, id, q = {}) {
  guard(user);
  const t = core.ticketFor(user, id);
  const rules = core.getRules();
  const emergency = q.emergency === '1' || q.emergency === true || t.priority === 'urgent';
  const pool = core.engineersInScope(user).filter((e) => isSA(user) || user.access_scope === 'all_india' || same(e.state, t.state) || user.access_scope === 'team_wise');
  const ids = pool.map((e) => Number(e.id));
  const load = workloadMap(ids);
  const leave = core.leaveToday(ids);
  const { isEngineerAvailable } = require('./service-assignment');
  const att = new Map(); let attCount = 0;
  try { db.prepare('SELECT user_id, status FROM attendance WHERE work_date = ?').all(new Date().toISOString().slice(0, 10)).forEach((r) => { att.set(r.user_id, r.status); attCount++; }); } catch (_) { /* no attendance table */ }
  const near = require('./nearest-staff');
  let dist = new Map();
  try {
    const loc = near.savedCustomerLocation(t.lead_id);
    if (loc) { const r = near.rank(loc, { role: 'service', limit: 500 }); if (r && r.candidates) dist = new Map(r.candidates.map((c) => [Number(c.user_id), c.distance_km])); }
  } catch (_) { dist = new Map(); }
  const t0 = today();
  const visitsToday = new Map(ids.length ? db.prepare(`SELECT owner_id, COUNT(*) n FROM service_visits WHERE scheduled_date = ? AND COALESCE(status,'') NOT IN ('cancelled','completed') AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(t0, ...ids).map((r) => [Number(r.owner_id), r.n]) : []);
  const info = core.machineInfo(t);
  const need = new Set([...words(t.product), ...words(info.machine && info.machine.category), ...words(info.machine && info.machine.model)]);
  const out = pool.map((e) => {
    const why = []; let score = 0; let eligible = true; let blocked = null;
    const skills = [...words(e.skills), ...words(e.assigned_products)];
    const hit = skills.filter((s) => need.has(s));
    if (!skills.length) { score += 15; why.push('General engineer (no skills listed)'); }
    else if (hit.length) { score += 40; why.push(`Skilled: ${[...new Set(hit)].join(', ')}`); }
    else why.push('No matching machine skill');
    const km = dist.get(Number(e.id));
    const cities = [...String(e.assigned_cities || '').split(','), e.base_city, e.city].map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
    if (km != null) { const p = Math.max(0, 30 - Math.round(km / 5)); score += p; why.push(`${Math.round(km)} km away`); }
    else if (t.city && cities.includes(String(t.city).trim().toLowerCase())) { score += 25; why.push(`Covers ${t.city}`); }
    else if (same(e.state, t.state)) { score += 10; why.push(`Works in ${t.state}`); }
    else why.push('Outside the customer\'s state');
    const open = load.get(Number(e.id)) || 0;
    score -= open * 3; why.push(`${open} open ticket${open === 1 ? '' : 's'}`);
    const vt = visitsToday.get(Number(e.id)) || 0;
    if (['urgent', 'high'].includes(t.priority) || emergency) { score -= vt * 5; if (vt) why.push(`${vt} visit${vt === 1 ? '' : 's'} today`); }
    const available = isEngineerAvailable({ ...e, is_active: e.is_active }, att, attCount);
    if (!available) { score -= emergency ? 25 : 10; why.push('Not on duty right now'); }
    const lv = leave.get(Number(e.id));
    if (e.is_active !== 1) { eligible = false; blocked = 'Inactive'; }
    else if (lv) { eligible = false; blocked = `On ${lv.leave_type || ''} leave until ${lv.end_date}`.replace('  ', ' '); }
    else if (open >= rules.overload_max) {
      if (emergency) { score -= 20; why.push(`Overloaded (${open}/${rules.overload_max}): emergency only`); }
      else { eligible = false; blocked = `Overloaded (${open} of ${rules.overload_max} open)`; }
    }
    return { id: e.id, name: e.name, state: e.state, city: e.base_city || e.city || null, skills: e.skills || e.assigned_products || null, open, visits_today: vt, available, distance_km: km != null ? Math.round(km) : null, score, eligible, blocked, why, current: Number(t.owner_id) === Number(e.id) };
  });
  out.sort((a, b) => (b.eligible - a.eligible) || (b.score - a.score) || (a.open - b.open));
  return { ticket: { id: t.id, customer: t.company || t.name, city: t.city, state: t.state, product: t.product, priority: t.priority, priority_label: core.priorityLabel(rules, t.priority), engineer_id: t.owner_id || null, status: t.status },
    emergency, overload_max: rules.overload_max, candidates: out, can: { assign: can(user, 'service_assignment', 'E'), emergency: can(user, 'service_assignment', 'A') } };
}

function assign(user, body = {}) {
  guard(user);
  if (!can(user, 'service_assignment', 'E')) fail(403, 'Assigning Service Engineers needs the Service Engineer Assignment right', { module: 'service_assignment' });
  const t = core.ticketFor(user, body.ticket_id);
  const { complaintMutable } = require('../routes/service-complaints');
  if (!complaintMutable(t, user)) fail(403, 'This ticket is outside your scope');
  if (!core.OPEN.includes(t.status)) fail(409, 'Only open tickets are assigned');
  const emergency = !!body.emergency;
  if (emergency && !can(user, 'service_assignment', 'A')) fail(403, 'Emergency assignment needs the Approve right on Service Engineer Assignment', { module: 'service_assignment' });
  const eng = db.prepare("SELECT * FROM users WHERE id = ? AND tier = 'service_engineer' AND role = 'staff'").get(Number(body.engineer_id));
  if (!eng) fail(400, 'Choose a Service Engineer');
  if (eng.is_active !== 1) fail(409, 'This engineer is inactive');
  if (!core.engineersInScope(user).some((e) => Number(e.id) === Number(eng.id))) fail(403, 'This engineer is outside your team or state');
  if (!isSA(user) && user.access_scope !== 'all_india' && user.access_scope !== 'team_wise' && !same(eng.state, t.state)) fail(400, 'Choose an engineer in the customer\'s state');
  const lv = core.leaveToday([Number(eng.id)]).get(Number(eng.id));
  if (lv) fail(409, `${eng.name} is on leave until ${lv.end_date}`);
  const rules = core.getRules();
  const open = workloadMap([Number(eng.id)]).get(Number(eng.id)) || 0;
  if (open >= rules.overload_max && !emergency) fail(409, `${eng.name} already has ${open} open tickets (limit ${rules.overload_max}). Choose another engineer or use emergency assignment.`, { code: 'ENGINEER_OVERLOADED' });
  const prev = t.owner_id ? Number(t.owner_id) : null;
  if (prev === Number(eng.id)) return { ok: true, unchanged: true, ticket_id: t.id };
  const reason = txt(body.reason, 500);
  if (prev && reason.length < 5) fail(400, 'Write why the ticket moves to another engineer');
  if (emergency && reason.length < 5) fail(400, 'Write why this is an emergency assignment');
  const now = Date.now();
  const status = ['new', 'assigned'].includes(t.status) ? 'assigned' : t.status;
  const priority = emergency ? 'urgent' : t.priority;
  const slaHours = (() => { try { return require('../routes/settings').getServiceComplaintSlaHours(); } catch (_) { return 24; } })();
  const tx = db.transaction(() => {
    const ch = db.prepare(`UPDATE service_complaints SET owner_id = ?, status = ?, priority = ?, assigned_at = ?, sla_started_at = ?, sla_due_at = ?, sla_breached_at = NULL,
      assignment_failure_reason = NULL, assignment_method = ?, updated_at = ? WHERE id = ? AND COALESCE(owner_id, 0) = ?`)
      .run(eng.id, status, priority, now, now, now + slaHours * 3600000, emergency ? 'emergency' : 'service_manager', now, t.id, prev || 0);
    if (ch.changes !== 1) fail(409, 'Someone else changed this ticket just now. Refresh and try again.');
    db.prepare("UPDATE service_visits SET owner_id = ?, updated_at = ? WHERE service_complaint_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled')").run(eng.id, now, t.id);
    core.ensureSchema();
    db.prepare('INSERT INTO service_assignment_history (ticket_id, previous_owner_id, new_owner_id, method, reason, emergency, detail, actor_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(t.id, prev, eng.id, emergency ? 'emergency' : 'manual', reason || null, emergency ? 1 : 0, JSON.stringify({ open_before: open, priority_before: t.priority }), user.id, now);
    db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(now, eng.id);
  });
  tx();
  audit(user.id, 'service_complaint_reassigned', 'service_complaint', t.id, { previous_owner_id: prev, new_owner_id: eng.id, assignment_method: emergency ? 'emergency' : 'service_manager', reason: reason || null, emergency, priority_before: t.priority });
  try { require('../routes/notifications').notifyServiceComplaintAssigned({ ...t, priority }, eng.id); } catch (_) { /* never blocks */ }
  if (emergency) core.ring([eng.id], `emerg-assign:${t.id}`, `EMERGENCY ticket ${t.id}`, `${t.company || t.name}, ${t.city || t.state}: ${reason}`.slice(0, 240), t.lead_id);
  if (prev) core.ring([prev], `unassigned:${t.id}`, `Ticket ${t.id} moved to another engineer`, reason.slice(0, 240), t.lead_id);
  return { ok: true, ticket_id: t.id, engineer: eng.name, emergency };
}

function setPriority(user, id, body = {}) {
  guard(user);
  if (!can(user, 'service_tickets', 'E')) fail(403, 'Changing priority needs the service tickets Edit right', { module: 'service_tickets' });
  const t = core.ticketFor(user, id);
  if (!core.PRIORITY_KEYS.includes(body.priority)) fail(400, 'Choose Low, Normal, High or Emergency');
  if (t.status === 'closed') fail(409, 'This ticket is closed');
  if (body.priority === t.priority) return { ok: true, unchanged: true };
  const reason = txt(body.reason, 300);
  if (reason.length < 3) fail(400, 'Give the reason for changing the priority');
  db.prepare('UPDATE service_complaints SET priority = ?, updated_at = ? WHERE id = ?').run(body.priority, Date.now(), t.id);
  audit(user.id, 'service_complaint_priority_changed', 'service_complaint', t.id, { from: t.priority, to: body.priority, reason });
  const rules = core.getRules();
  if (t.owner_id && body.priority === 'urgent') core.ring([t.owner_id], `prio:${t.id}`, `Ticket ${t.id} is now ${rules.priority_labels.urgent}`, `${t.company || t.name}: ${reason}`, t.lead_id);
  return { ok: true, priority: body.priority };
}

function workload(user) {
  guard(user);
  const rules = core.getRules();
  const engineers = core.engineersInScope(user);
  const ids = engineers.map((e) => Number(e.id));
  const load = workloadMap(ids); const leave = core.leaveToday(ids);
  const t = today();
  const vt = new Map(ids.length ? db.prepare(`SELECT owner_id, COUNT(*) n FROM service_visits WHERE scheduled_date = ? AND COALESCE(status,'') NOT IN ('cancelled','completed') AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(t, ...ids).map((r) => [Number(r.owner_id), r.n]) : []);
  const urgent = new Map(ids.length ? db.prepare(`SELECT owner_id, COUNT(*) n FROM service_complaints WHERE priority = 'urgent' AND status IN ('new','assigned','visit_scheduled','in_progress') AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(...ids).map((r) => [Number(r.owner_id), r.n]) : []);
  const { rows } = scopedRows(user, {});
  return {
    overload_max: rules.overload_max,
    engineers: engineers.map((e) => {
      const open = load.get(Number(e.id)) || 0; const lv = leave.get(Number(e.id));
      return { id: e.id, name: e.name, state: e.state, city: e.base_city || e.city || null, skills: e.skills || e.assigned_products || null, active: e.is_active === 1,
        open, urgent: urgent.get(Number(e.id)) || 0, visits_today: vt.get(Number(e.id)) || 0, on_leave: lv ? lv.end_date : null, availability: e.availability_status || null,
        overloaded: open >= rules.overload_max };
    }).sort((a, b) => b.open - a.open),
    unassigned: rows.filter((r) => r.open && !r.engineer_id).map((r) => ({ id: r.id, customer: r.customer, city: r.city, state: r.state, product: r.product, priority: r.priority, priority_label: r.priority_label, age_hours: r.age_hours, reason: r.unassigned_reason, forwarded_at: r.forwarded_at })),
    history: assignmentHistory(user, 40),
  };
}
function assignmentHistory(user, limit = 100) {
  core.ensureSchema();
  const visible = new Set(core.ticketRows(user).map((r) => r.id));
  const nm = names();
  return db.prepare('SELECT * FROM service_assignment_history ORDER BY id DESC LIMIT 2000').all().filter((a) => visible.has(a.ticket_id)).slice(0, limit)
    .map((a) => ({ id: a.id, ticket_id: a.ticket_id, from: nm.get(Number(a.previous_owner_id)) || null, to: nm.get(Number(a.new_owner_id)) || null, method: a.method, reason: a.reason, emergency: !!a.emergency, by: nm.get(Number(a.actor_id)) || null, at: a.created_at }));
}

/* ------------------------------------------------------------------ performance */
function performance(user, q = {}) {
  guard(user);
  const rg = core.range(q);
  const { rows } = scopedRows(user, q);
  const seeAttendance = isSA(user) || can(user, 'hr_attendance', 'V');
  let engineers = core.engineersInScope(user);
  if (q.engineer_id) engineers = engineers.filter((e) => String(e.id) === String(q.engineer_id));
  const ids = engineers.map((e) => Number(e.id));
  const leave = core.leaveToday(ids);
  const inR = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  const visitsDone = new Map(ids.length ? db.prepare(`SELECT owner_id, COUNT(*) n FROM service_visits WHERE status = 'completed' AND owner_id IN (${inList(ids)}) AND scheduled_date BETWEEN ? AND ? GROUP BY owner_id`).all(...ids, rg.from, rg.to).map((r) => [Number(r.owner_id), r.n]) : []);
  const spares = new Map(ids.length ? db.prepare(`SELECT requested_by, COALESCE(SUM(qty),0) q FROM spare_part_requests WHERE status = 'dispatched' AND requested_by IN (${inList(ids)}) AND created_at BETWEEN ? AND ? GROUP BY requested_by`).all(...ids, rg.fromMs, rg.toMs).map((r) => [Number(r.requested_by), r.q]) : []);
  const avg = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);
  return {
    range: rg, attendance_visible: seeAttendance,
    engineers: engineers.map((e) => {
      const mine = rows.filter((r) => Number(r.engineer_id) === Number(e.id));
      const period = mine.filter((r) => inR(r.assigned_at || r.created_at));
      const done = mine.filter((r) => inR(r.resolved_at));
      const ratings = mine.filter((r) => r.feedback && r.feedback.rating && inR(r.resolved_at)).map((r) => Number(r.feedback.rating));
      return {
        id: e.id, name: e.name, state: e.state,
        assigned: period.length, open: mine.filter((r) => r.open).length, completed: done.length,
        pending_reports: mine.filter((r) => r.awaiting_report).length, visits_completed: visitsDone.get(Number(e.id)) || 0,
        overdue_visits: mine.filter((r) => r.visit_overdue).length,
        avg_response_hours: avg(period.map((r) => r.response_hours).filter((x) => x != null)),
        avg_resolution_hours: avg(done.map((r) => r.resolution_hours).filter((x) => x != null)),
        repeat_complaints: done.filter((r) => r.repeat_count > 0).length,
        feedback_avg: avg(ratings), feedback_count: ratings.length, spares_used: spares.get(Number(e.id)) || 0,
        ...(seeAttendance ? { availability: e.availability_status || null, on_leave: leave.get(Number(e.id)) ? leave.get(Number(e.id)).end_date : null } : {}),
      };
    }),
  };
}

/* ------------------------------------------------------------------ visits */
function visits(user, q = {}) {
  guard(user);
  const t = today();
  const from = core.isDate(q.from) ? q.from : t;
  const to = core.isDate(q.to) ? q.to : new Date(Date.parse(`${from}T00:00:00Z`) + 6 * DAY).toISOString().slice(0, 10);
  if (from > to) fail(400, 'The start date must be before the end date');
  const { rows } = scopedRows(user, q);
  const nm = names();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = [];
  rows.filter((r) => r.visit_date && r.visit_date >= from && r.visit_date <= to && r.status !== 'closed').forEach((r) => {
    const v = db.prepare('SELECT summary_notes, status FROM service_visits WHERE service_complaint_id = ? ORDER BY scheduled_date DESC LIMIT 1').get(r.id) || {};
    out.push({ kind: 'ticket', id: r.id, ticket: r.id, customer: r.customer, machine: r.machine ? `${r.machine.model || ''} ${r.machine.serial || ''}`.trim() : r.product, engineer: r.engineer, engineer_id: r.engineer_id,
      date: r.visit_date, location: [r.city, r.state].filter(Boolean).join(', '), purpose: 'Complaint visit', status: r.status === 'in_progress' ? 'in_progress' : r.visit_overdue ? 'overdue' : r.status === 'resolved' ? 'completed' : 'scheduled',
      confirmation: r.visit_confirmation, remarks: v.summary_notes || null, priority_label: r.priority_label, can_reschedule: r.status === 'visit_scheduled' });
  });
  const { visitVisible } = require('../routes/amc');
  db.prepare("SELECT v.*, a.lead_id AS amc_lead, l.company, l.name AS lead_name, l.city, l.state FROM service_visits v LEFT JOIN amc a ON a.id = v.amc_id LEFT JOIN leads l ON l.id = COALESCE(v.lead_id, a.lead_id) WHERE v.amc_id IS NOT NULL AND v.scheduled_date BETWEEN ? AND ?")
    .all(from, to).filter((v) => { try { return visitVisible(v, user) && (!q.state || same(v.state, q.state)) && (!q.engineer_id || String(v.owner_id) === String(q.engineer_id)); } catch (_) { return false; } })
    .forEach((v) => {
      const c = core.latestConfirmation('visit_id', v.id);
      out.push({ kind: 'amc', id: v.id, ticket: v.service_complaint_id || null, amc_id: v.amc_id, customer: v.company || v.lead_name || null, machine: v.item || null, engineer: nm.get(Number(v.owner_id)) || null, engineer_id: v.owner_id,
        date: v.scheduled_date, location: [v.city, v.state].filter(Boolean).join(', '), purpose: v.purpose || 'AMC preventive maintenance', status: v.status === 'completed' ? 'completed' : (v.scheduled_date < t && v.status !== 'cancelled' ? 'overdue' : v.status),
        confirmation: c ? { status: c.status, date: c.confirmed_date || c.proposed_date } : null, remarks: v.summary_notes || null, priority_label: null, can_reschedule: !['completed', 'cancelled'].includes(v.status) });
    });
  out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  void byId;
  return { from, to, visits: out };
}

/* ------------------------------------------------------------------ report review */
function reviews(user, q = {}) {
  guard(user);
  const { rows } = scopedRows(user, q);
  const box = q.box || 'pending';
  const pick = box === 'pending' ? rows.filter((r) => r.awaiting_review || (r.has_report && r.review === 'submitted' && r.status !== 'closed'))
    : box === 'correction' ? rows.filter((r) => r.review === 'correction_requested')
      : box === 'awaiting_report' ? rows.filter((r) => r.awaiting_report)
        : rows.filter((r) => r.review === 'approved');
  return { box, rows: pick.map((r) => ({ id: r.id, customer: r.customer, engineer: r.engineer, status: r.status, review: r.review, review_note: r.review_note, resolved_at: r.resolved_at, machine: r.machine, priority_label: r.priority_label })), can_review: can(user, 'service_tickets', 'A') };
}
function review(user, id, body) { guard(user); return core.reviewReport(user, id, body); }

/* ------------------------------------------------------------------ spares */
function spares(user, q = {}) {
  guard(user);
  const { rows } = scopedRows(user, {});
  let list = core.spareRows(user, { tickets: rows });
  if (q.status) list = list.filter((s) => s.status === q.status);
  let central = false; try { central = !require('./approval-policy').mayDecide(user, true); } catch (_) { central = false; }
  return { rows: list, statuses: core.SPARE_STATUS, stock_visible: can(user, 'purchase_inventory', 'V'), can_decide: can(user, 'purchase_inventory', 'A') && !central, central_approval: central };
}
// Forward a request to Stores / Purchase (and the Super Admin when central approval is on), with the manager's note.
function forwardSpare(user, id, body = {}) {
  guard(user);
  const r = db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(String(id || ''));
  if (!r) fail(404, 'Spare request not found');
  const row = core.spareRows(user).find((s) => String(s.id) === String(r.id));
  if (!row) fail(404, 'Spare request not found in your area');
  if (['rejected', 'dispatched'].includes(r.status)) fail(409, 'This request is already closed');
  const note = txt(body.note, 500);
  const stores = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier IN ('purchase_stores','super_admin')").all().map((u) => u.id);
  core.ring(stores, `spare-fwd:${r.id}:${Date.now()}`, `Spare request ${r.id} forwarded by the Service Manager`, `${row.part} x ${row.qty}${row.ticket ? ` for ticket ${row.ticket}` : ''}. ${note}`.slice(0, 240));
  if (row.ticket) core.addComm(user, { entity_type: 'ticket', entity_id: row.ticket, channel: 'internal', kind: 'internal', summary: `Spare request ${r.id} (${row.part} x ${row.qty}) forwarded to Stores. ${note}`.trim(), close_open_followups: false });
  audit(user.id, 'spare_request_forwarded', 'spare_part_request', r.id, { note, to: stores.length });
  return { ok: true, sent_to: stores.length };
}

/* ------------------------------------------------------------------ service quotations + exceptions */
let excReady = false;
function ensureExceptions() {
  if (excReady) return;
  db.exec(`CREATE TABLE IF NOT EXISTS service_exceptions (
    id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
    escalated_to TEXT, escalated_by INTEGER, escalated_at INTEGER, state TEXT, created_at INTEGER NOT NULL)`);
  excReady = true;
}
const EXC_KINDS = { free_service: 'Free service', warranty_exception: 'Warranty exception', charge_waiver: 'Service charge waiver', discount: 'Extra discount', other: 'Other commercial deviation' };
const exceptionOut = (nm) => (e) => ({ ...e, kind_label: EXC_KINDS[e.kind] || e.kind, requested_by_name: nm.get(Number(e.requested_by)) || null, decided_by_name: nm.get(Number(e.decided_by)) || null });

function quotations(user, q = {}) {
  guard(user);
  const rules = core.getRules();
  const { rows } = scopedRows(user, {});
  const byId = new Map(rows.map((r) => [r.id, r]));
  const nm = names();
  const ids = [...byId.keys()];
  const est = ids.length ? db.prepare(`SELECT * FROM service_repair_estimates WHERE complaint_id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids) : [];
  ensureExceptions();
  const exc = ids.length ? db.prepare(`SELECT * FROM service_exceptions WHERE ticket_id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids) : [];
  const status = q.status || 'pending';
  const estOut = est.filter((e) => status === 'all' || (status === 'pending' ? e.status === 'pending_approval' : e.status !== 'pending_approval')).map((e) => {
    const t = byId.get(e.complaint_id);
    const over = Number(e.total_amount) > Number(rules.sm_estimate_limit) || Number(e.discount_pct || 0) > Number(rules.sm_discount_limit_pct);
    return { id: e.id, ticket: e.complaint_id, customer: t ? t.customer : null, status: e.status, total: num(e.total_amount), discount_pct: num(e.discount_pct), labour: num(e.labour_subtotal), parts: num(e.parts_subtotal),
      created_by: nm.get(Number(e.created_by)) || null, created_at: e.created_at, reviewer: nm.get(Number(e.reviewer_id)) || null, reviewed_at: e.reviewed_at, notes: e.approval_notes,
      over_limit: over, own: Number(e.created_by) === Number(user.id),
      can_decide: e.status === 'pending_approval' && Number(e.created_by) !== Number(user.id) && (isSA(user) || !over) };
  });
  const excOut = exc.filter((e) => status === 'all' || (status === 'pending' ? ['pending', 'escalated'].includes(e.status) : !['pending', 'escalated'].includes(e.status))).map(exceptionOut(nm)).map((e) => ({
    ...e, customer: byId.get(e.ticket_id) ? byId.get(e.ticket_id).customer : null, over_limit: num(e.amount) > Number(rules.sm_waiver_limit),
    can_decide: canDecideException(user, e, rules), can_escalate: e.status === 'pending' && user.tier === 'service_manager',
  }));
  return { estimates: estOut, exceptions: excOut, limits: { estimate: rules.sm_estimate_limit, discount_pct: rules.sm_discount_limit_pct, waiver: rules.sm_waiver_limit }, kinds: EXC_KINDS };
}
function canDecideException(user, e, rules) {
  if (!['pending', 'escalated'].includes(e.status)) return false;
  if (Number(e.requested_by) === Number(user.id)) return false;
  if (isSA(user)) return true;
  if (user.tier === 'service_manager') return e.status === 'pending' && num(e.amount) <= Number(rules.sm_waiver_limit) && can(user, 'service_tickets', 'A');
  if (user.tier === 'state_head') return e.status === 'escalated' && same(e.state, user.state);
  return false;
}
function requestException(user, body = {}) {
  if (!can(user, 'service_tickets', 'C') && !can(user, 'service_tickets', 'E')) fail(403, 'Requesting a service exception needs the service tickets Create or Edit right', { module: 'service_tickets' });
  const t = core.ticketFor(user, body.ticket_id);
  const kind = EXC_KINDS[body.kind] ? body.kind : null; if (!kind) fail(400, 'Choose the kind of exception');
  const amount = Number(body.amount || 0); if (!Number.isFinite(amount) || amount < 0 || amount > 1e8) fail(400, 'Give the amount in rupees (0 or more)');
  const reason = txt(body.reason, 1000); if (reason.length < 10) fail(400, 'Write the reason (at least 10 characters)');
  ensureExceptions();
  const open = db.prepare("SELECT id FROM service_exceptions WHERE ticket_id = ? AND kind = ? AND status IN ('pending','escalated')").get(t.id, kind);
  if (open) fail(409, `There is already an open ${EXC_KINDS[kind].toLowerCase()} request on this ticket (${open.id})`);
  const last = db.prepare("SELECT id FROM service_exceptions ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1").get();
  const id = `SEX-${String((last ? Number(last.id.slice(4)) : 0) + 1).padStart(4, '0')}`;
  const rules = core.getRules();
  // A Service Manager's own request, or one above their limit, goes straight up (they cannot approve it themselves).
  const up = user.tier === 'service_manager' || amount > Number(rules.sm_waiver_limit);
  const toTier = up ? (user.tier === 'service_manager' || amount > Number(rules.sm_waiver_limit) ? upTier(t.state) : null) : null;
  db.prepare(`INSERT INTO service_exceptions (id, ticket_id, kind, amount, reason, status, requested_by, escalated_to, escalated_by, escalated_at, state, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, t.id, kind, amount, reason, up ? 'escalated' : 'pending', user.id, toTier, up ? user.id : null, up ? Date.now() : null, t.state || null, Date.now());
  audit(user.id, 'service_exception_requested', 'service_complaint', t.id, { exception_id: id, kind, amount, reason, escalated_to: toTier });
  const to = up ? upReceivers(toTier, t.state) : core.managersFor(t.state);
  core.ring(to.filter((x) => Number(x) !== Number(user.id)), `exc:${id}`, `${EXC_KINDS[kind]} to decide: ${id}`, `Ticket ${t.id} (${t.company || t.name}), Rs ${amount.toLocaleString('en-IN')}: ${reason}`.slice(0, 240), t.lead_id);
  return { ok: true, id, status: up ? 'escalated' : 'pending', escalated_to: toTier };
}
function upTier(state) { return db.prepare("SELECT 1 FROM users WHERE tier = 'state_head' AND is_active = 1 AND lower(trim(state)) = lower(trim(?))").get(state || '') ? 'state_head' : 'super_admin'; }
function upReceivers(tier, state) {
  if (tier === 'state_head') { const ids = db.prepare("SELECT id, state FROM users WHERE is_active = 1 AND tier = 'state_head'").all().filter((u) => same(u.state, state)).map((u) => u.id); if (ids.length) return ids; }
  return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
}
function decideException(user, id, body = {}) {
  ensureExceptions();
  const e = db.prepare('SELECT * FROM service_exceptions WHERE id = ?').get(String(id || ''));
  if (!e) fail(404, 'Exception request not found');
  core.ticketFor(user, e.ticket_id);
  const rules = core.getRules();
  const action = String(body.action || '');
  const note = txt(body.note, 1000);
  if (action === 'escalate') {
    if (e.status !== 'pending' || user.tier !== 'service_manager') fail(409, 'Only a pending request is escalated by the Service Manager');
    if (note.length < 5) fail(400, 'Write why you escalate it');
    const tier = upTier(e.state);
    db.prepare("UPDATE service_exceptions SET status = 'escalated', escalated_to = ?, escalated_by = ?, escalated_at = ?, decision_note = ? WHERE id = ?").run(tier, user.id, Date.now(), note, e.id);
    audit(user.id, 'service_exception_escalated', 'service_complaint', e.ticket_id, { exception_id: e.id, to: tier, note });
    core.ring(upReceivers(tier, e.state), `exc-up:${e.id}`, `Service exception escalated: ${e.id}`, `${EXC_KINDS[e.kind]} Rs ${num(e.amount).toLocaleString('en-IN')} on ticket ${e.ticket_id}. ${note}`.slice(0, 240));
    return { ok: true, status: 'escalated', to: tier };
  }
  if (!['approve', 'reject'].includes(action)) fail(400, 'Choose approve, reject or escalate');
  if (Number(e.requested_by) === Number(user.id)) fail(403, 'You cannot decide your own request');
  if (!canDecideException(user, e, rules)) {
    if (user.tier === 'service_manager' && num(e.amount) > Number(rules.sm_waiver_limit)) fail(403, `Above your limit (Rs ${Number(rules.sm_waiver_limit).toLocaleString('en-IN')}). Escalate it.`, { code: 'SERVICE_MANAGER_LIMIT_EXCEEDED' });
    fail(403, 'You cannot decide this request');
  }
  if (action === 'reject' && note.length < 4) fail(400, 'Give the reason for rejecting');
  const st = action === 'approve' ? 'approved' : 'rejected';
  db.prepare('UPDATE service_exceptions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(st, user.id, Date.now(), note || null, e.id);
  audit(user.id, `service_exception_${st}`, 'service_complaint', e.ticket_id, { exception_id: e.id, kind: e.kind, amount: e.amount, note });
  core.ring([e.requested_by], `exc-done:${e.id}`, `Service exception ${e.id} ${st}`, `${EXC_KINDS[e.kind]} on ticket ${e.ticket_id}. ${note}`.slice(0, 240));
  return { ok: true, status: st };
}

/* ------------------------------------------------------------------ AMC coordination (read; contract terms stay locked) */
function amc(user, q = {}) {
  guard(user);
  if (!can(user, 'amc_management', 'V')) fail(403, 'Your role cannot view AMC contracts', { module: 'amc_management' });
  const { amcVisible } = require('../routes/amc');
  const rules = core.getRules();
  const now = Date.now(); const t = today();
  const nm = names();
  const rows = db.prepare("SELECT a.*, l.company, l.name AS lead_name, l.city, l.state, l.phone FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status NOT IN ('cancelled') ORDER BY a.expiry_date")
    .all().filter((a) => { try { return amcVisible(a, user); } catch (_) { return false; } }).filter((a) => !q.state || same(a.state, q.state));
  const ids = rows.map((a) => a.id);
  const visitsBy = new Map();
  if (ids.length) db.prepare(`SELECT id, amc_id, scheduled_date, status, owner_id FROM service_visits WHERE amc_id IN (${inList(ids)}) ORDER BY scheduled_date`).all(...ids).forEach((v) => { if (!visitsBy.has(v.amc_id)) visitsBy.set(v.amc_id, []); visitsBy.get(v.amc_id).push(v); });
  const contracts = rows.map((a) => {
    const vs = visitsBy.get(a.id) || [];
    const next = vs.find((v) => !['completed', 'cancelled'].includes(v.status));
    const daysLeft = Math.ceil((num(a.expiry_date) - now) / DAY);
    return { id: a.id, customer: a.company || a.lead_name, city: a.city, state: a.state, machine: a.item, start: a.start_date ? istDay(a.start_date) : null, expiry: a.expiry_date ? istDay(a.expiry_date) : null,
      days_left: daysLeft, status: a.status === 'renewed' ? 'renewed' : daysLeft < 0 ? 'expired' : daysLeft <= 60 ? 'expiring' : 'active', visits_per_year: a.visits_per_year,
      visits_done: vs.filter((v) => v.status === 'completed').length, visits_pending: vs.filter((v) => !['completed', 'cancelled'].includes(v.status)).length,
      next_visit: next ? { id: next.id, date: next.scheduled_date, engineer: nm.get(Number(next.owner_id)) || null, overdue: next.scheduled_date < t } : null,
      renewal: a.renewal_disposition || null, renewal_callback: a.renewal_callback_at || null };
  });
  const horizon = new Date(Date.parse(`${t}T00:00:00Z`) + rules.amc_visit_notice_days * DAY).toISOString().slice(0, 10);
  return {
    contracts,
    upcoming_visits: contracts.filter((c) => c.next_visit && c.next_visit.date <= horizon).map((c) => ({ amc_id: c.id, customer: c.customer, ...c.next_visit })),
    expired: contracts.filter((c) => c.status === 'expired').length,
    renewals_pending: contracts.filter((c) => c.status !== 'renewed' && c.days_left <= 90 && !['renewed', 'not_renewing'].includes(c.renewal)).length,
    notice_days: rules.amc_visit_notice_days,
  };
}

/* ------------------------------------------------------------------ complaints & feedback */
function complaints(user, q = {}) {
  guard(user);
  const rg = core.range({ ...q, period: q.period || '90d' });
  const { rows } = scopedRows(user, q);
  const inR = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  const slim = (r) => ({ id: r.id, customer: r.customer, engineer: r.engineer, status: r.status, priority_label: r.priority_label, age_hours: r.age_hours, repeat_count: r.repeat_count, escalations_open: r.escalations_open, delayed: r.delayed, feedback: r.feedback, next_followup: r.next_followup, disputed: r.disputed });
  const fb = rows.filter((r) => r.feedback && inR(r.resolved_at || r.created_at));
  return {
    range: rg,
    open: rows.filter((r) => r.open).map(slim),
    repeat: rows.filter((r) => r.repeat_count > 0 && inR(r.created_at)).map(slim),
    escalated: rows.filter((r) => r.escalations_open > 0 || r.disputed).map(slim),
    delayed: rows.filter((r) => r.delayed).map(slim),
    awaiting_confirmation: rows.filter((r) => r.awaiting_confirmation).map(slim),
    feedback: fb.map(slim),
    satisfaction: fb.length ? Math.round((fb.reduce((s, r) => s + Number(r.feedback.rating || 0), 0) / fb.length) * 10) / 10 : null,
    followups: core.openFollowups(user, 'ticket'),
  };
}

/* ------------------------------------------------------------------ reports */
const REPORTS = {
  status: 'Service ticket status', engineer: 'Engineer performance', branch: 'Branch-wise service', state: 'State-wise service', machine: 'Machine-wise service history',
  complaints: 'Customer complaints', repeat: 'Repeat complaints', response: 'Response and resolution', visits: 'Visit schedule', spares: 'Spare parts usage',
  quotations: 'Service quotation approvals', amc: 'AMC service schedule', escalations: 'Escalations',
};
function report(user, q = {}) {
  guard(user);
  const kind = REPORTS[q.kind] ? q.kind : 'status';
  const rg = core.range(q);
  const { rules, rows: all } = scopedRows(user, q);
  const inR = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  const rows = all.filter((r) => inR(r.created_at));
  const group = (key) => {
    const m = new Map();
    rows.forEach((r) => { const k = key(r) || '(not set)'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    return [...m.entries()].map(([k, list]) => ({ group: k, tickets: list.length, open: list.filter((r) => r.open).length, resolved: list.filter((r) => ['resolved', 'closed'].includes(r.status)).length, delayed: list.filter((r) => r.delayed).length, emergency: list.filter((r) => r.priority === 'urgent').length }));
  };
  const tcols = ['id', 'created', 'customer', 'state', 'branch', 'product', 'serial', 'priority', 'status', 'engineer', 'visit_date', 'resolved'];
  const trow = (r) => ({ id: r.id, created: istDay(r.created_at), customer: r.customer, state: r.state, branch: r.branch, product: r.product, serial: r.serial, priority: r.priority_label, status: r.status, engineer: r.engineer, visit_date: r.visit_date, resolved: r.resolved_at ? istDay(r.resolved_at) : '' });
  let columns; let out;
  switch (kind) {
    case 'engineer': { const p = performance(user, q); columns = ['name', 'assigned', 'open', 'completed', 'pending_reports', 'visits_completed', 'overdue_visits', 'avg_response_hours', 'avg_resolution_hours', 'repeat_complaints', 'feedback_avg', 'spares_used']; out = p.engineers; break; }
    case 'branch': columns = ['group', 'tickets', 'open', 'resolved', 'delayed', 'emergency']; out = group((r) => r.branch); break;
    case 'state': columns = ['group', 'tickets', 'open', 'resolved', 'delayed', 'emergency']; out = group((r) => r.state); break;
    case 'machine': columns = ['machine', 'serial', 'tickets', 'last_ticket', 'last_status']; {
      const m = new Map(); all.forEach((r) => { const k = r.serial || (r.machine && r.machine.serial) || r.product; if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
      out = [...m.entries()].map(([k, l]) => ({ machine: (l[0].machine && l[0].machine.model) || l[0].product, serial: k, tickets: l.length, last_ticket: l[0].id, last_status: l[0].status })).sort((a, b) => b.tickets - a.tickets);
    } break;
    case 'complaints': columns = [...tcols, 'complaint', 'source']; out = rows.map((r) => ({ ...trow(r), complaint: r.complaint, source: r.source })); break;
    case 'repeat': columns = [...tcols, 'repeat_count']; out = rows.filter((r) => r.repeat_count > 0).map((r) => ({ ...trow(r), repeat_count: r.repeat_count })); break;
    case 'response': columns = [...tcols, 'response_hours', 'resolution_hours', 'sla_overdue']; out = rows.map((r) => ({ ...trow(r), response_hours: r.response_hours, resolution_hours: r.resolution_hours, sla_overdue: r.sla_overdue ? 'yes' : '' })); break;
    case 'visits': { const v = visits(user, { ...q, from: rg.from, to: rg.to }); columns = ['date', 'kind', 'id', 'customer', 'machine', 'engineer', 'location', 'purpose', 'status']; out = v.visits; break; }
    case 'spares': { columns = ['id', 'ticket', 'customer', 'part', 'code', 'qty', 'requested_by', 'status_label', 'requested']; out = core.spareRows(user, { tickets: all }).filter((s) => inR(s.requested_at)).map((s) => ({ ...s, requested: istDay(s.requested_at) })); break; }
    case 'quotations': { const qq = quotations(user, { status: 'all' }); columns = ['id', 'ticket', 'customer', 'status', 'total', 'discount_pct', 'created_by', 'reviewer', 'notes']; out = qq.estimates.filter((e) => inR(e.created_at)); break; }
    case 'amc': { const a = amc(user, q); columns = ['id', 'customer', 'state', 'machine', 'start', 'expiry', 'status', 'visits_per_year', 'visits_done', 'visits_pending', 'next_visit_date', 'next_engineer']; out = a.contracts.map((c) => ({ ...c, next_visit_date: c.next_visit ? c.next_visit.date : '', next_engineer: c.next_visit ? c.next_visit.engineer : '' })); break; }
    case 'escalations': columns = ['id', 'entity_type', 'entity_id', 'raised_by_name', 'target_label', 'priority', 'status', 'reason', 'response', 'created']; out = core.escalations(user, {}).filter((e) => inR(e.created_at)).map((e) => ({ ...e, created: istDay(e.created_at) })); break;
    default: columns = tcols; out = rows.map(trow);
  }
  void rules;
  return { kind, title: REPORTS[kind], range: rg, columns, rows: out, can_export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X') };
}
function reportCsv(user, q = {}) {
  guard(user);
  if (!(can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X'))) fail(403, 'Exporting needs the Export right on service tickets or reports', { module: 'service_tickets' });
  const r = report(user, q);
  audit(user.id, 'service_report_exported', 'report', r.kind, { from: r.range.from, to: r.range.to, rows: r.rows.length, panel: 'service_manager' });
  return { filename: `service-${r.kind}-${r.range.from}-to-${r.range.to}.csv`, csv: core.toCsv(r.columns, r.rows) };
}

/* ------------------------------------------------------------------ hourly sweep */
function runServiceManagerSweep() {
  core.ensureSchema();
  const rules = core.getRules();
  const managers = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'service_manager'").all();
  let sent = 0; const now = Date.now(); const t = today();
  for (const m of managers) {
    let rows; try { rows = core.ticketRows(m, { rules }); } catch (_) { continue; }
    const ring = (key, title, msg, lead) => { sent += core.ringOnce([m.id], `sm:${key}`, title, msg, lead); };
    rows.forEach((r) => {
      if (r.open && !r.engineer_id) ring(`unassigned:${r.id}`, `Ticket ${r.id} needs an engineer`, `${r.customer} (${r.city || r.state}) - ${r.priority_label}. ${r.unassigned_reason || ''}`.trim());
      if (r.open && r.priority === 'urgent') ring(`emergency:${r.id}`, `${rules.priority_labels.urgent}: ${r.id}`, `${r.customer}: ${r.complaint.slice(0, 160)}`);
      if (r.visit_overdue) ring(`vover:${r.id}:${r.visit_date}`, `Visit overdue: ${r.id}`, `${r.engineer || 'No engineer'} was due at ${r.customer} on ${r.visit_date}.`);
      if (r.awaiting_report && (now - num(r.visit_started_at || r.assigned_at || r.created_at)) > rules.report_due_hours * 3600000) ring(`report:${r.id}`, `Engineer report pending: ${r.id}`, `${r.engineer || 'The engineer'} has not written the report for ${r.customer}.`);
      if (r.awaiting_review) ring(`review:${r.id}`, `Report to review: ${r.id}`, `${r.engineer || 'The engineer'} resolved ${r.customer}. Review the report.`);
      if (r.repeat_count > 0 && now - num(r.created_at) < 7 * DAY) ring(`repeat:${r.id}`, `Repeat complaint: ${r.id}`, `${r.customer}: ${r.repeat_count} other ticket(s) on this machine in 90 days.`);
      if (r.awaiting_confirmation && r.resolved_at && now - num(r.resolved_at) > rules.confirm_due_hours * 3600000) ring(`closure:${r.id}`, `Ticket waiting to close: ${r.id}`, `${r.customer}: customer confirmation still pending.`);
    });
    try {
      core.spareRows(m, { tickets: rows }).forEach((s) => {
        if (['submitted', 'under_review'].includes(s.status)) ring(`spare:${s.id}`, `Spare request ${s.id} to review`, `${s.part} x ${s.qty}${s.ticket ? ` for ${s.ticket}` : ''} by ${s.requested_by || 'an engineer'}.`);
        if (s.status === 'purchase_required' && now - num(s.requested_at) > 2 * DAY) ring(`spare-delay:${s.id}`, `Spare part delayed: ${s.id}`, `${s.part} x ${s.qty} is not in stock yet${s.ticket ? ` (ticket ${s.ticket})` : ''}.`);
      });
    } catch (_) { /* keep going */ }
    try {
      const horizon = new Date(Date.parse(`${t}T00:00:00Z`) + rules.amc_visit_notice_days * DAY).toISOString().slice(0, 10);
      amc(m, {}).contracts.forEach((c) => { if (c.next_visit && c.next_visit.date <= horizon) ring(`pm:${c.next_visit.id}`, `AMC maintenance due: ${c.id}`, `${c.customer}: visit on ${c.next_visit.date}${c.next_visit.engineer ? ` (${c.next_visit.engineer})` : ' - no engineer yet'}.`); });
    } catch (_) { /* AMC right may be off */ }
  }
  return { managers: managers.length, sent };
}

module.exports = {
  CARDS, REPORTS, EXC_KINDS, dashboard, tickets, ticketDetail, candidates, assign, setPriority, workload, assignmentHistory, performance, visits,
  reviews, review, spares, forwardSpare, quotations, requestException, decideException, amc, complaints, report, reportCsv,
  runServiceManagerSweep, ensureExceptions,
};
