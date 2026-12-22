'use strict';

/**
 * Support / Service Coordinator panel (spec 2.10, 3-4 Dec 2026). One service behind /api/service-coordinator
 * (routes/service-coordinator.js), built on the shared service core (services/service-ops-core.js).
 *
 * The coordinator is the first point of contact: receives complaints from configured channels, searches existing
 * customers / machines first, warns about possible duplicates, creates the ticket through the existing ticket creation
 * (routes/service-complaints.js createComplaintRecord - forwarded to the Service Manager, not auto-assigned by default),
 * records communication, coordinates visits (propose / confirm / reschedule request / conflict to the manager), runs
 * follow-ups, records the customer's closure confirmation and escalates delays. No engineer assignment (needs the
 * service_assignment right), no technical edits, no quotation approval, no inventory, no contract terms.
 *
 * New table: service_closure_confirmations (append-only record of what the customer said at closure).
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, txt, fail, same, isSA, istDay, today, inList, can, audit, names, DAY } = core;

const COORD_TIERS = ['support'];
const mayPanel = (u) => !!u && (isSA(u) || COORD_TIERS.includes(u.tier));
function guard(user) {
  if (!mayPanel(user)) fail(403, 'The Service Coordinator panel is for Support / Service Coordinators and the Super Admin');
  if (!can(user, 'service_tickets', 'V')) fail(403, 'Your role cannot view service tickets', { module: 'service_tickets' });
}

// Intake channels (spec 2.10 s3). "Other configured sources" come from the service rules (intake_sources).
const BASE_SOURCES = ['Phone', 'WhatsApp', 'Email', 'Website', 'Dealer referral', 'Direct customer contact'];
function sources() { const extra = (core.getRules().intake_sources || []).filter(Boolean); return [...new Set([...BASE_SOURCES, ...extra, 'Other'])]; }
const DEFAULT_CATEGORIES = ['Breakdown', 'Performance issue', 'Installation support', 'Preventive maintenance', 'Spare part requirement', 'Warranty claim', 'Training / operation', 'Other'];
function categories() { const c = core.getRules().complaint_categories; return Array.isArray(c) && c.length ? c : DEFAULT_CATEGORIES; }

let ready = false;
function ensure() {
  if (ready) return; core.ensureSchema();
  db.exec(`CREATE TABLE IF NOT EXISTS service_closure_confirmations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id TEXT NOT NULL, status TEXT NOT NULL, confirmed_on TEXT, customer_name TEXT, method TEXT,
    remarks TEXT, feedback_rating INTEGER, pending_concerns TEXT, recorded_by INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
  ready = true;
}
const CLOSE_STATUS = { confirmed: 'Customer confirms the problem is solved', not_satisfied: 'Customer not satisfied', partly: 'Solved, with pending concerns', unreachable: 'Customer not reachable' };

/* ------------------------------------------------------------------ cards */
const CARDS = [
  ['total', 'Total service requests', 'Received in the period'],
  ['new', 'New complaints', 'Not yet with an engineer'],
  ['today', 'Tickets created today', 'Logged today'],
  ['verify', 'Awaiting verification', 'Customer / machine not verified'],
  ['sm_review', 'Awaiting Service Manager', 'Forwarded, no engineer yet'],
  ['assigned', 'Assigned to engineers', 'Engineer assigned, visit not booked'],
  ['visits', 'Visits scheduled', 'Visit booked'],
  ['confirm', 'Customer confirmations pending', 'Visit date or closure not confirmed'],
  ['fu_today', 'Follow-ups due today', 'From the communication log'],
  ['fu_overdue', 'Overdue follow-ups', 'Due date passed'],
  ['report', 'Awaiting engineer report', 'Visit done, no report'],
  ['resolved', 'Resolved', 'Resolved in the period'],
  ['open', 'Open complaints', 'Not yet resolved'],
];
const PERIOD_CARDS = new Set(['total', 'resolved']);
function cardTest(key, r, rg, fu) {
  const t = today();
  const inRange = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  switch (key) {
    case 'total': return inRange(r.created_at);
    case 'new': return r.open && !r.engineer_id;
    case 'today': return istDay(r.created_at) === t;
    case 'verify': return r.open && !r.verified_at;
    case 'sm_review': return r.open && !r.engineer_id && !!r.forwarded_at;
    case 'assigned': return r.status === 'assigned';
    case 'visits': return r.status === 'visit_scheduled';
    case 'confirm': return (r.status === 'visit_scheduled' && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed')) || r.awaiting_confirmation;
    case 'fu_today': return (fu.get(r.id) || []).some((f) => f.due_today);
    case 'fu_overdue': return (fu.get(r.id) || []).some((f) => f.overdue);
    case 'report': return r.awaiting_report;
    case 'resolved': return inRange(r.resolved_at);
    case 'open': return r.open;
    case 'delayed': return r.delayed;
    case 'escalated': return r.escalations_open > 0;
    default: return true;
  }
}
function followupMap(user) {
  const m = new Map();
  core.openFollowups(user, 'ticket').forEach((f) => { if (!m.has(f.entity_id)) m.set(f.entity_id, []); m.get(f.entity_id).push(f); });
  return m;
}
function scoped(user, q = {}) {
  const rules = core.getRules();
  let rows = core.applyTicketFilters(core.ticketRows(user, { rules }), q);
  if (q.source) rows = rows.filter((r) => same(r.source, q.source));
  if (q.cat) rows = rows.filter((r) => same(r.category, q.cat));
  if (q.machine) { const s = String(q.machine).toLowerCase(); rows = rows.filter((r) => [r.product, r.serial, r.machine && r.machine.model].some((v) => String(v || '').toLowerCase().includes(s))); }
  return { rules, rows };
}

function dashboard(user, q = {}) {
  guard(user); ensure();
  const rg = core.range(q);
  const { rules, rows } = scoped(user, q);
  const fu = followupMap(user);
  const cards = CARDS.map(([key, label, hint]) => ({ key, label, hint, period: PERIOD_CARDS.has(key), value: rows.filter((r) => cardTest(key, r, rg, fu)).length }));
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort();
  return {
    range: rg, cards, rules: { priority_labels: rules.priority_labels, report_review_required: rules.report_review_required, coordinator_auto_assign: rules.coordinator_auto_assign },
    options: { states: uniq(rows.map((r) => r.state)), branches: uniq(rows.map((r) => r.branch)), categories: categories(), sources: sources(), engineers: core.engineersInScope(user).map((e) => ({ id: e.id, name: e.name })) },
    who: { name: user.name, state: isSA(user) ? 'All states' : (user.state || '') },
    can: { create: can(user, 'service_tickets', 'C'), assign: can(user, 'service_assignment', 'E'), export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X'), close: mayClose(user, rules) },
  };
}
// Closing on the customer's confirmation: only with the service tickets Edit right and the rule allowing coordinators
// to close (Super Admin), and only when the closure conditions hold (checked again by the close endpoint).
function mayClose(user, rules) { return isSA(user) || (can(user, 'service_tickets', 'E') && (rules || core.getRules()).coordinator_may_close !== false); }

function tickets(user, q = {}) {
  guard(user); ensure();
  const rg = core.range({ ...q, period: q.period || 'all' });
  const { rows } = scoped(user, q);
  const fu = followupMap(user);
  let out = rows;
  if (q.card) out = out.filter((r) => cardTest(q.card, r, rg, fu));
  else if (q.period && q.period !== 'all') out = out.filter((r) => num(r.created_at) >= rg.fromMs && num(r.created_at) <= rg.toMs);
  const page = Math.max(1, Number(q.page) || 1); const size = Math.min(200, Math.max(10, Number(q.size) || 50));
  return { total: out.length, page, size, rows: out.slice((page - 1) * size, page * size).map((r) => ({ ...r, followups: (fu.get(r.id) || []).length })) };
}

function ticketDetail(user, id) {
  guard(user); ensure();
  const t = core.ticketFor(user, id);
  const row = core.ticketRows(user).find((r) => r.id === t.id);
  const nm = names();
  let files = []; try { files = db.prepare('SELECT id, kind, original_name, created_at, uploaded_by FROM service_job_files WHERE complaint_id = ? ORDER BY created_at').all(t.id).map((f) => ({ ...f, url: `/api/service-jobs/files/${f.id}`, uploaded_by_name: nm.get(Number(f.uploaded_by)) || null })); } catch (_) { files = []; }
  const hist = db.prepare(`SELECT id, status, complaint, created_at FROM service_complaints WHERE id != ? AND ((phone IS NOT NULL AND phone = ?) OR (machine_serial_number IS NOT NULL AND LOWER(machine_serial_number) = LOWER(?))) ORDER BY created_at DESC LIMIT 20`).all(t.id, t.phone || null, t.machine_serial_number || null).map((h) => ({ ...h, complaint: txt(h.complaint, 140) }));
  const confs = db.prepare('SELECT * FROM service_visit_confirmations WHERE ticket_id = ? ORDER BY id DESC').all(t.id).map((c) => ({ ...c, recorded_by_name: nm.get(Number(c.recorded_by)) || null }));
  const closure = db.prepare('SELECT * FROM service_closure_confirmations WHERE ticket_id = ? ORDER BY id DESC').all(t.id).map((c) => ({ ...c, status_label: CLOSE_STATUS[c.status] || c.status, recorded_by_name: nm.get(Number(c.recorded_by)) || null }));
  const rules = core.getRules();
  return {
    ticket: { ...row, complaint_full: t.complaint, address: t.address || null, verified_by_name: nm.get(Number(t.verified_by)) || null },
    files, history: hist, visit_confirmations: confs, closure_confirmations: closure,
    comms: core.commsFor(user, 'ticket', t.id),
    escalations: core.escalations(user, {}).filter((e) => e.entity_type === 'ticket' && e.entity_id === t.id),
    report_status: row ? { has_report: row.has_report, review: row.review } : null,
    can: {
      verify: !!row && row.open && !row.verified_at && can(user, 'service_tickets', 'E'),
      confirm_visit: !!row && !!row.engineer_id && row.open,
      closure_confirmation: !!row && row.status === 'resolved',
      close: !!row && row.awaiting_confirmation && mayClose(user, rules),
      upload: !!row && row.status !== 'closed' && (can(user, 'service_tickets', 'C') || can(user, 'service_tickets', 'E')),
    },
  };
}

/* ------------------------------------------------------------------ intake: search, duplicates, create */
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
function search(user, q = {}) {
  guard(user);
  const s = txt(q.q, 80);
  if (s.length < 3) return { customers: [], machines: [] };
  const like = `%${s.toLowerCase()}%`; const d = digits(s);
  const { visibleLeadsFilter } = require('../routes/leads');
  let leads = db.prepare(`SELECT id, name, company, phone, email, city, state FROM leads WHERE LOWER(COALESCE(name,'')) LIKE ? OR LOWER(COALESCE(company,'')) LIKE ? OR LOWER(COALESCE(email,'')) LIKE ? ${d.length >= 6 ? "OR REPLACE(REPLACE(phone,' ',''),'+','') LIKE ?" : ''} ORDER BY created_at DESC LIMIT 40`)
    .all(like, like, like, ...(d.length >= 6 ? [`%${d}%`] : []));
  // Customers of the coordinator's state (the Super Admin sees all); a customer is never created here.
  leads = leads.filter((l) => isSA(user) || user.access_scope === 'all_india' || same(l.state, user.state) || visibleLeadsFilter([l], user).length > 0).slice(0, 15);
  const machines = db.prepare(`SELECT m.id, m.model_name, m.serial_number, m.customer_lead_id, m.order_id, l.company, l.name AS lead_name, l.phone, l.city, l.state FROM machines m LEFT JOIN leads l ON l.id = m.customer_lead_id
    WHERE LOWER(COALESCE(m.serial_number,'')) LIKE ? OR LOWER(COALESCE(m.model_name,'')) LIKE ? OR m.customer_lead_id IN (${inList(leads.map((l) => l.id))}) LIMIT 30`).all(like, like, ...leads.map((l) => l.id))
    .filter((m) => isSA(user) || user.access_scope === 'all_india' || !m.state || same(m.state, user.state)).slice(0, 15)
    .map((m) => { const info = core.machineInfo({ machine_id: m.id, lead_id: m.customer_lead_id }); return { id: m.id, model: m.model_name, serial: m.serial_number, lead_id: m.customer_lead_id, customer: m.company || m.lead_name, phone: m.phone, city: m.city, state: m.state, installed: info.machine ? info.machine.installed : null, warranty: info.warranty, amc: info.amc }; });
  return { customers: leads, machines };
}
// Open tickets that look like the same complaint: same phone or same machine serial, still open.
function duplicates(user, q = {}) {
  guard(user);
  const d = digits(q.phone); const serial = txt(q.serial, 60);
  if (d.length < 6 && !serial && !q.machine_id) return { matches: [] };
  const rows = db.prepare("SELECT * FROM service_complaints WHERE status IN ('new','assigned','visit_scheduled','in_progress') ORDER BY created_at DESC").all()
    .filter((r) => (d.length >= 6 && digits(r.phone) === d) || (serial && same(r.machine_serial_number, serial)) || (q.machine_id && String(r.machine_id) === String(q.machine_id)));
  const { complaintVisible } = require('../routes/service-complaints');
  return { matches: rows.map((r) => (complaintVisible(r, user) ? { id: r.id, status: r.status, customer: r.company || r.name, complaint: txt(r.complaint, 140), created_at: r.created_at, visible: true } : { id: r.id, visible: false, status: r.status })) };
}
function createTicket(user, body = {}) {
  guard(user); ensure();
  if (!can(user, 'service_tickets', 'C')) fail(403, 'Creating service tickets needs the service tickets Create right', { module: 'service_tickets' });
  const source = sources().find((s) => same(s, body.source));
  if (!source) fail(400, 'Choose where the complaint came from');
  const category = categories().find((c) => same(c, body.complaint_category));
  if (!category) fail(400, 'Choose the complaint category');
  if (!core.PRIORITY_KEYS.includes(body.priority || 'normal')) fail(400, 'Choose the priority the customer asked for');
  if (txt(body.complaint, 4000).length < 10) fail(400, 'Describe the complaint (at least 10 characters)');
  if (!txt(body.name, 120)) fail(400, 'Customer name is required');
  if (!digits(body.phone) || digits(body.phone).length < 10) fail(400, 'Give a 10-digit contact number');
  if (body.complaint_date && !core.isDate(body.complaint_date)) fail(400, 'The complaint date must be a date');
  if (body.complaint_date && body.complaint_date > today()) fail(400, 'The complaint date cannot be in the future');
  // A repeated submission (same idempotency key, same coordinator) returns the ticket already created, before any
  // duplicate warning (the first submission is itself the open ticket).
  if (body.idempotency_key && String(body.idempotency_key).trim()) {
    const again = db.prepare('SELECT id, status, owner_id, logged_by FROM service_complaints WHERE idempotency_key = ?').get(String(body.idempotency_key).trim());
    if (again && Number(again.logged_by) === Number(user.id)) return { ok: true, id: again.id, status: again.status, forwarded: !again.owner_id, idempotent: true };
    if (again) fail(409, 'This form was already used; reload and try again');
  }
  // Duplicate prevention: an open ticket for the same phone / machine needs an explicit "create anyway" with a reason.
  const dup = duplicates(user, { phone: body.phone, serial: body.machine_serial_number, machine_id: body.machine_id }).matches;
  if (dup.length && !body.confirm_new) fail(409, `There is already an open ticket for this customer or machine (${dup.map((x) => x.id).join(', ')}). Add to it, or confirm this is a different complaint.`, { code: 'POSSIBLE_DUPLICATE', matches: dup });
  if (dup.length && txt(body.duplicate_reason, 300).length < 5) fail(400, 'Write why this is a different complaint from the open ticket');
  const extra = [
    body.complaint_date && body.complaint_date !== today() ? `Complaint received on ${body.complaint_date}.` : '',
    body.installation_date ? `Installation date (from the customer): ${String(body.installation_date).slice(0, 10)}.` : '',
    body.location ? `Location: ${txt(body.location, 300)}.` : '',
    dup.length ? `Not a duplicate of ${dup.map((x) => x.id).join(', ')}: ${txt(body.duplicate_reason, 300)}` : '',
  ].filter(Boolean).join(' ');
  const { createComplaintRecord } = require('../routes/service-complaints');
  const res = createComplaintRecord({
    name: txt(body.name, 120), phone: txt(body.phone, 20), email: txt(body.email, 120) || null, company: txt(body.company, 160) || null, source,
    product: txt(body.product, 120) || null, machine_serial_number: txt(body.machine_serial_number, 60) || null, machine_id: body.machine_id || null,
    state: body.state || user.state, city: txt(body.city, 80) || null, complaint: `${txt(body.complaint, 4000)}${extra ? `\n\n${extra}` : ''}`,
    priority: body.priority || 'normal', lead_id: body.lead_id || null, idempotency_key: body.idempotency_key || null,
    complaint_category: category, verified: !!body.verified,
  }, user.id, user);
  if (!res.ok) fail(res.status || 400, res.error);
  const row = res.row;
  audit(user.id, 'service_ticket_intake', 'service_complaint', row.id, { source, category, verified: !!body.verified, duplicate_of: dup.map((x) => x.id), requested_priority: body.priority || 'normal' });
  // First communication entry: how the complaint came in.
  try { core.addComm(user, { entity_type: 'ticket', entity_id: row.id, channel: channelOf(source), kind: 'communication', direction: 'in', summary: `Complaint received via ${source}. ${txt(body.complaint, 300)}`, next_followup_date: body.next_followup_date || null }); } catch (_) { /* never block */ }
  return { ok: true, id: row.id, status: row.status, forwarded: !row.owner_id, idempotent: !!res.idempotent };
}
function channelOf(source) { const s = String(source || '').toLowerCase(); return s.includes('whatsapp') ? 'whatsapp' : s.includes('mail') ? 'email' : s.includes('website') ? 'portal' : s.includes('phone') ? 'call' : 'other'; }

function verifyTicket(user, id, body = {}) {
  guard(user); ensure();
  if (!can(user, 'service_tickets', 'E')) fail(403, 'Verifying a ticket needs the service tickets Edit right', { module: 'service_tickets' });
  const t = core.ticketFor(user, id);
  if (t.verified_at) return { ok: true, already: true };
  const note = txt(body.note, 500);
  if (note.length < 3) fail(400, 'Write what was checked (customer, machine, warranty / AMC)');
  db.prepare('UPDATE service_complaints SET verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?').run(user.id, Date.now(), Date.now(), t.id);
  core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: 'internal', kind: 'clarification', summary: `Verified: ${note}`, close_open_followups: false });
  audit(user.id, 'service_ticket_verified', 'service_complaint', t.id, { note });
  return { ok: true };
}

/* ------------------------------------------------------------------ visit coordination */
function visits(user, q = {}) {
  guard(user); ensure();
  const { rows } = scoped(user, q);
  const nm = names();
  return {
    rows: rows.filter((r) => r.open && r.engineer_id).map((r) => {
      const confs = db.prepare('SELECT * FROM service_visit_confirmations WHERE ticket_id = ? ORDER BY id DESC').all(r.id);
      const proposed = confs.find((c) => c.proposed_date); const confirmed = confs.find((c) => c.status === 'confirmed');
      const last = confs[0] || null;
      return { id: r.id, customer: r.customer, phone: r.phone, machine: (r.machine && r.machine.model) || r.product, serial: r.serial, engineer: r.engineer, status: r.status,
        visit_date: r.visit_date, proposed_date: proposed ? proposed.proposed_date : null, confirmed_date: confirmed ? confirmed.confirmed_date : null,
        availability: last ? last.availability : null, address: (last && last.address) || [r.city, r.state].filter(Boolean).join(', '), confirmation: last ? last.status : null,
        remarks: last ? last.remarks : null, by: last ? nm.get(Number(last.recorded_by)) || null : null, visit_done: r.status === 'resolved' || !!r.visit_started_at, overdue: r.visit_overdue };
    }),
    statuses: core.CONFIRM,
  };
}
function confirmVisit(user, id, body = {}) {
  guard(user);
  const t = core.ticketFor(user, id);
  if (!t.owner_id) fail(409, 'The Service Manager has not assigned an engineer yet');
  const r = core.recordVisitConfirmation(user, { ...body, ticket_id: t.id, visit_id: null });
  // A conflict or a request for another date is the Service Manager's to act on (the coordinator does not move the
  // engineer's booking); the shared core already notified the manager.
  return r;
}

/* ------------------------------------------------------------------ follow-ups (spec 2.10 s8) */
function followups(user, q = {}) {
  guard(user); ensure();
  const rules = core.getRules();
  const { rows } = scoped(user, q);
  const t = today(); const now = Date.now();
  const due = (ms, days) => istDay(num(ms) + days * DAY);
  const item = (r, kind, label, dueDate) => ({ id: r.id, customer: r.customer, phone: r.phone, engineer: r.engineer, kind, label, due: dueDate, overdue: dueDate < t, due_today: dueDate === t, status: r.status });
  const list = [];
  rows.forEach((r) => {
    if (r.open && !r.verified_at) list.push(item(r, 'clarify', 'New complaint: verify / clarify', due(r.created_at, 0)));
    if (r.status === 'visit_scheduled' && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed')) list.push(item(r, 'visit_confirm', 'Customer to confirm the visit date', r.visit_date && r.visit_date > t ? due(Date.parse(`${r.visit_date}T00:00:00Z`), -1) : t));
    if (r.visit_confirmation && r.visit_confirmation.status === 'reschedule_requested' && r.open) list.push(item(r, 'reschedule', 'Visit needs another date (with the Service Manager)', t));
    if (r.awaiting_report) list.push(item(r, 'report', 'Engineer report pending', due(r.visit_started_at || r.assigned_at || r.created_at, rules.report_due_hours / 24)));
    if (r.awaiting_confirmation) list.push(item(r, 'closure', 'Customer to confirm the closure', due(r.resolved_at, rules.confirm_due_hours / 24)));
    if (r.escalations_open) list.push(item(r, 'escalated', 'Escalated complaint', t));
  });
  core.openFollowups(user, 'ticket').forEach((f) => {
    const r = rows.find((x) => x.id === f.entity_id); if (!r) return;
    list.push({ ...item(r, 'update', `Customer update: ${txt(f.summary, 80)}`, f.due), followup_id: f.id });
  });
  void now;
  list.sort((a, b) => (b.overdue - a.overdue) || String(a.due).localeCompare(String(b.due)));
  const kinds = { clarify: 'Complaints to clarify', visit_confirm: 'Awaiting visit confirmation', reschedule: 'Visits to reschedule', report: 'Engineer reports pending', update: 'Customers awaiting updates', closure: 'Closure confirmation pending', escalated: 'Escalated complaints' };
  return { items: q.kind ? list.filter((x) => x.kind === q.kind) : list, kinds, counts: Object.fromEntries(Object.keys(kinds).map((k) => [k, list.filter((x) => x.kind === k).length])) };
}

/* ------------------------------------------------------------------ closure confirmation */
function recordClosure(user, id, body = {}) {
  guard(user); ensure();
  const t = core.ticketFor(user, id);
  if (t.status !== 'resolved') fail(409, 'The customer confirms after the engineer has resolved the ticket');
  const rules = core.getRules();
  if (rules.report_review_required) {
    const rv = core.latestReview(t.id);
    if (!rv || rv.status !== 'approved') fail(409, 'The Service Manager has not approved the engineer\'s report yet', { code: 'REPORT_REVIEW_PENDING' });
  }
  const status = CLOSE_STATUS[body.status] ? body.status : null; if (!status) fail(400, 'Choose what the customer said');
  const on = body.confirmed_on ? String(body.confirmed_on).slice(0, 10) : today();
  if (!core.isDate(on) || on > today()) fail(400, 'The confirmation date must be today or earlier');
  const name = txt(body.customer_name, 100); const method = ['phone', 'whatsapp', 'email', 'in_person'].includes(body.method) ? body.method : null;
  if (status !== 'unreachable' && (name.length < 2 || !method)) fail(400, 'Write who confirmed and how (phone, WhatsApp, email or in person)');
  const rating = body.feedback_rating ? Number(body.feedback_rating) : null;
  if (rating != null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) fail(400, 'Feedback is a rating from 1 to 5');
  const concerns = txt(body.pending_concerns, 1000);
  if (['not_satisfied', 'partly'].includes(status) && concerns.length < 5) fail(400, 'Write the customer\'s pending concerns');
  db.prepare('INSERT INTO service_closure_confirmations (ticket_id, status, confirmed_on, customer_name, method, remarks, feedback_rating, pending_concerns, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(t.id, status, on, name || null, method, txt(body.remarks, 1000) || null, rating, concerns || null, user.id, Date.now());
  core.addComm(user, { entity_type: 'ticket', entity_id: t.id, channel: method === 'whatsapp' ? 'whatsapp' : method === 'email' ? 'email' : method === 'in_person' ? 'visit' : 'call', kind: 'feedback',
    summary: `${CLOSE_STATUS[status]}${name ? ` (${name})` : ''}${rating ? ` · ${rating}/5` : ''}${concerns ? ` · concerns: ${concerns}` : ''}${body.remarks ? ` · ${txt(body.remarks, 300)}` : ''}`, close_open_followups: status === 'confirmed' });
  audit(user.id, 'service_closure_confirmation', 'service_complaint', t.id, { status, confirmed_on: on, name, method, rating, concerns });
  // Not satisfied / pending concerns: the Service Manager decides (reopen, revisit); nothing is closed here.
  if (['not_satisfied', 'partly'].includes(status)) core.ring(core.managersFor(t.state), `closure-concern:${t.id}:${Date.now()}`, `Customer not satisfied: ${t.id}`, `${t.company || t.name}: ${concerns}`.slice(0, 240), t.lead_id);
  return { ok: true, status, may_close: status === 'confirmed' && mayClose(user, rules), close_with: status === 'confirmed' ? { name, method } : null };
}

/* ------------------------------------------------------------------ reports */
const REPORTS = { intake: 'Complaint intake', creation: 'Ticket creation', status: 'Ticket status', followups: 'Customer follow-ups', visits: 'Visit scheduling', overdue: 'Overdue complaints', confirmation: 'Pending customer confirmation', source: 'Complaint source', customer: 'Customer-wise service history' };
function report(user, q = {}) {
  guard(user); ensure();
  const kind = REPORTS[q.kind] ? q.kind : 'status';
  const rg = core.range(q);
  const { rows: all } = scoped(user, q);
  const inR = (ms) => ms && num(ms) >= rg.fromMs && num(ms) <= rg.toMs;
  const rows = all.filter((r) => inR(r.created_at));
  const nm = names();
  const base = (r) => ({ id: r.id, created: istDay(r.created_at), customer: r.customer, phone: r.phone, state: r.state, branch: r.branch, source: r.source, category: r.category, priority: r.priority_label, status: r.status, engineer: r.engineer, logged_by: r.logged_by_name });
  let columns; let out;
  switch (kind) {
    case 'intake': columns = ['id', 'created', 'customer', 'phone', 'state', 'source', 'category', 'priority', 'logged_by', 'verified']; out = rows.map((r) => ({ ...base(r), verified: r.verified_at ? 'yes' : 'no' })); break;
    case 'creation': { columns = ['day', 'logged_by', 'tickets', 'forwarded', 'auto_assigned']; const m = new Map(); rows.forEach((r) => { const k = `${istDay(r.created_at)}|${r.logged_by_name || '—'}`; if (!m.has(k)) m.set(k, { day: istDay(r.created_at), logged_by: r.logged_by_name || '—', tickets: 0, forwarded: 0, auto_assigned: 0 }); const x = m.get(k); x.tickets++; if (r.forwarded_at) x.forwarded++; else if (r.engineer_id) x.auto_assigned++; }); out = [...m.values()].sort((a, b) => b.day.localeCompare(a.day)); break; }
    case 'followups': columns = ['due', 'id', 'customer', 'label', 'overdue']; out = followups(user, q).items.map((f) => ({ ...f, overdue: f.overdue ? 'yes' : '' })); break;
    case 'visits': columns = ['id', 'customer', 'engineer', 'visit_date', 'proposed_date', 'confirmed_date', 'confirmation', 'status']; out = visits(user, q).rows; break;
    case 'overdue': columns = ['id', 'created', 'customer', 'priority', 'status', 'engineer', 'age_hours']; out = all.filter((r) => r.delayed).map((r) => ({ ...base(r), age_hours: r.age_hours })); break;
    case 'confirmation': columns = ['id', 'customer', 'phone', 'engineer', 'status', 'waiting_for']; out = all.filter((r) => r.awaiting_confirmation || (r.status === 'visit_scheduled' && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed'))).map((r) => ({ ...base(r), waiting_for: r.awaiting_confirmation ? 'closure' : 'visit date' })); break;
    case 'source': { columns = ['source', 'tickets', 'open', 'resolved']; const m = new Map(); rows.forEach((r) => { const k = r.source || '(not set)'; if (!m.has(k)) m.set(k, { source: k, tickets: 0, open: 0, resolved: 0 }); const x = m.get(k); x.tickets++; if (r.open) x.open++; if (['resolved', 'closed'].includes(r.status)) x.resolved++; }); out = [...m.values()].sort((a, b) => b.tickets - a.tickets); break; }
    case 'customer': { columns = ['customer', 'phone', 'tickets', 'open', 'last_ticket', 'last_date']; const m = new Map(); all.forEach((r) => { const k = digits(r.phone) || r.customer; if (!m.has(k)) m.set(k, { customer: r.customer, phone: r.phone, tickets: 0, open: 0, last_ticket: r.id, last_date: istDay(r.created_at) }); const x = m.get(k); x.tickets++; if (r.open) x.open++; }); out = [...m.values()].sort((a, b) => b.tickets - a.tickets); break; }
    default: columns = ['id', 'created', 'customer', 'state', 'source', 'category', 'priority', 'status', 'engineer']; out = rows.map(base);
  }
  void nm;
  return { kind, title: REPORTS[kind], range: rg, columns, rows: out, can_export: can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X') };
}
function reportCsv(user, q = {}) {
  guard(user);
  if (!(can(user, 'service_tickets', 'X') || can(user, 'dashboards_reports', 'X'))) fail(403, 'Exporting needs the Export right on service tickets or reports', { module: 'service_tickets' });
  const r = report(user, q);
  audit(user.id, 'service_report_exported', 'report', r.kind, { from: r.range.from, to: r.range.to, rows: r.rows.length, panel: 'service_coordinator' });
  return { filename: `coordinator-${r.kind}-${r.range.from}-to-${r.range.to}.csv`, csv: core.toCsv(r.columns, r.rows) };
}

/* ------------------------------------------------------------------ hourly sweep */
function runCoordinatorSweep() {
  ensure();
  const rules = core.getRules();
  const people = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'support'").all();
  let sent = 0; const now = Date.now(); const t = today();
  for (const u of people) {
    let rows; try { rows = core.ticketRows(u, { rules }); } catch (_) { continue; }
    const ring = (key, title, msg) => { sent += core.ringOnce([u.id], `sc:${key}`, title, msg); };
    rows.forEach((r) => {
      if (r.open && !r.verified_at && Number(r.logged_by) !== Number(u.id)) ring(`new:${r.id}`, `New complaint: ${r.id}`, `${r.customer} via ${r.source || 'CRM'}: ${r.complaint.slice(0, 140)}`);
      if (r.open && !r.engineer_id && r.forwarded_at && now - num(r.forwarded_at) > 4 * 3600000) ring(`smwait:${r.id}`, `Still waiting for the Service Manager: ${r.id}`, `${r.customer}: no engineer assigned for ${Math.round((now - num(r.forwarded_at)) / 3600000)} h.`);
      if (r.status === 'visit_scheduled' && r.visit_date && r.visit_date <= istDay(now + 2 * DAY) && !(r.visit_confirmation && r.visit_confirmation.status === 'confirmed')) ring(`vconf:${r.id}:${r.visit_date}`, `Confirm the visit with the customer: ${r.id}`, `${r.customer}: visit on ${r.visit_date} not yet confirmed.`);
      if (r.awaiting_report && now - num(r.visit_started_at || r.assigned_at || r.created_at) > rules.report_due_hours * 3600000) ring(`report:${r.id}`, `Engineer report pending: ${r.id}`, `${r.engineer || 'The engineer'} has not written the report for ${r.customer}.`);
      if (r.delayed) ring(`delay:${r.id}:${t}`, `Delayed ticket: ${r.id}`, `${r.customer} (${r.priority_label}) is delayed.`);
      if (r.awaiting_confirmation) ring(`closure:${r.id}`, `Closure confirmation pending: ${r.id}`, `${r.customer}: call the customer to confirm the work is done.`);
    });
    core.openFollowups(u, 'ticket').filter((f) => f.overdue).forEach((f) => ring(`fu:${f.id}`, `Follow-up overdue: ${f.entity_id}`, `${f.summary.slice(0, 160)} (due ${f.due})`));
  }
  return { coordinators: people.length, sent };
}

module.exports = { CARDS, REPORTS, CLOSE_STATUS, sources, categories, dashboard, tickets, ticketDetail, search, duplicates, createTicket, verifyTicket, visits, confirmVisit, followups, recordClosure, report, reportCsv, runCoordinatorSweep, ensure };
