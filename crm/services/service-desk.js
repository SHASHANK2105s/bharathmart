'use strict';

/**
 * Service panels (24 Oct 2026). Read model over the existing service data, plus the few writes the specs need that the
 * existing routes do not have. Every other action (assign / reassign, schedule a visit, close, reopen, spare-part and
 * estimate decisions, AMC renewal and visit changes) goes through the existing routes, whose rules stay in force.
 *
 *  Service Desk (spec 2.8 Service Manager, 2.10 Support / Service Coordinator) - tickets in the user's scope
 *  (routes/service-complaints.js complaintVisible) as work queues: New / unassigned, SLA overdue, Open, Awaiting closure
 *  (resolved), Disputed (reopened), Repeat complaints (same machine within 90 days), Closed in 30 days. Each ticket
 *  carries the machine's warranty and AMC status. The Service Manager also sees spare-part requests and repair estimates
 *  waiting for a decision, AMC renewals due and service revenue (accepted repair estimates).
 *  AMC Desk (spec 2.11 AMC Coordinator) - contracts by renewal window, preventive visits (due, overdue, done) and
 *  installed machines that are AMC-eligible (no active AMC). No AMC price is stored or changed here.
 *
 * Restrictions: Support classifies urgency but never edits the diagnosis or closes a disputed ticket (enforced in
 * routes/service-complaints.js). No sales margin, receipt or invoice is read or changed.
 */

const db = require('../db');

const DAY = 86400000;
const DESK_TIERS = ['service_manager', 'support', 'super_admin'];
const AMC_TIERS = ['amc_coordinator', 'super_admin'];
const MANAGER_TIERS = ['service_manager', 'super_admin'];
const QUEUES = ['unassigned', 'overdue', 'open', 'awaiting_closure', 'disputed', 'repeat', 'closed', 'all'];
const AMC_QUEUES = ['requests', 'due30', 'due90', 'expired', 'visits_due', 'visits_overdue', 'visits_done', 'eligible', 'all'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const OPEN = ['new', 'assigned', 'in_progress'];
const PER_PAGE = 10;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const isManager = (u) => !!u && (MANAGER_TIERS.includes(u.tier) || u.role === 'admin');
const mayDesk = (u) => !!u && (DESK_TIERS.includes(u.tier) || u.role === 'admin');
const mayAmc = (u) => !!u && (AMC_TIERS.includes(u.tier) || u.role === 'admin');
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
const page = (items, q) => {
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const p = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  return { items: items.slice((p - 1) * PER_PAGE, p * PER_PAGE), total: items.length, page: p, pages, per_page: PER_PAGE };
};
const search = (items, q, fields) => {
  const s = txt(q.search, 80).toLowerCase();
  return s ? items.filter((r) => fields.map((f) => r[f]).filter(Boolean).join(' ').toLowerCase().includes(s)) : items;
};

function machineInfo(machineId, serial, leadId) {
  let m = machineId ? db.prepare('SELECT * FROM machines WHERE id = ?').get(machineId) : null;
  if (!m && serial) m = db.prepare('SELECT * FROM machines WHERE LOWER(serial_number) = LOWER(?)').get(String(serial));
  let warranty = null;
  if (m) {
    const w = db.prepare('SELECT * FROM warranties WHERE machine_id = ? ORDER BY end_date DESC LIMIT 1').get(m.id);
    if (w) warranty = { status: require('../routes/machines').computeWarrantyStatus(w), end_date: w.end_date || null };
  }
  const lead = leadId || (m && m.customer_lead_id) || null;
  const now = Date.now();
  let amc = null;
  if (lead) {
    const a = db.prepare("SELECT id, item, expiry_date, status FROM amc WHERE lead_id = ? AND status != 'cancelled' ORDER BY expiry_date DESC LIMIT 1").get(lead);
    if (a) amc = { id: a.id, item: a.item, expiry_date: a.expiry_date, status: a.expiry_date < now ? 'Expired' : a.expiry_date - now <= 30 * DAY ? 'Expiring' : 'Active' };
  }
  return { machine: m ? { id: m.id, model: m.model_name, serial: m.serial_number, status: m.status } : null, warranty, amc };
}

/* ------------------------------------------------------------------ Service Desk */

function ticketRows(user) {
  const { complaintVisible } = require('../routes/service-complaints');
  const rows = db.prepare('SELECT * FROM service_complaints ORDER BY created_at DESC').all().filter((r) => complaintVisible(r, user));
  const nm = names(); const now = Date.now();
  const reopened = new Set(db.prepare("SELECT DISTINCT entity_id FROM audit_logs WHERE entity_type = 'service_complaint' AND action = 'service_complaint_reopened'").all().map((r) => r.entity_id));
  const keyOf = (r) => (r.machine_id ? `m:${r.machine_id}` : r.machine_serial_number ? `s:${String(r.machine_serial_number).toLowerCase()}` : null);
  const byMachine = new Map();
  for (const r of db.prepare('SELECT id, machine_id, machine_serial_number, created_at FROM service_complaints').all()) {
    const k = keyOf(r); if (!k) continue; if (!byMachine.has(k)) byMachine.set(k, []); byMachine.get(k).push(r);
  }
  return rows.map((r) => {
    const k = keyOf(r);
    const repeats = k ? byMachine.get(k).filter((o) => o.id !== r.id && Math.abs(num(o.created_at) - num(r.created_at)) <= 90 * DAY).length : 0;
    const open = OPEN.includes(r.status);
    // 24 Nov 2026: the SLA clock starts when an engineer is assigned; a ticket nobody took showed "No SLA" however long
    // the customer had waited. It now shows how long it has waited, and "late" once that is past the response time.
    const slaHours = (() => { try { return require('../routes/settings').getServiceComplaintSlaHours(); } catch (_) { return 24; } })();
    const waited = now - num(r.created_at);
    const sla = !open ? (r.sla_breached_at ? 'breached' : 'met') : r.sla_due_at ? (r.sla_due_at < now ? 'overdue' : r.sla_due_at - now <= 4 * 3600000 ? 'due_soon' : 'on_track')
      : !r.owner_id ? (waited > slaHours * 3600000 ? 'waiting_late' : 'waiting') : 'not_set';
    const info = machineInfo(r.machine_id, r.machine_serial_number, r.lead_id);
    return {
      id: r.id, customer: r.company || r.name, contact: r.name, phone: r.phone || null, city: r.city || null, state: r.state || null,
      product: r.product || null, serial: r.machine_serial_number || null, complaint: txt(r.complaint, 240), source: r.source || null,
      priority: r.priority, status: r.status, engineer: r.owner_id ? (nm.get(r.owner_id) || 'Unknown user') : null, engineer_id: r.owner_id || null,
      logged_by: nm.get(r.logged_by) || null, created_at: r.created_at, age_hours: Math.max(0, Math.round((now - num(r.created_at)) / 3600000)),
      sla, sla_due_at: r.sla_due_at || null, visit_date: r.visit_scheduled_date || null, resolved_at: r.resolved_at || null, closed_at: r.closed_at || null,
      unassigned_reason: !r.owner_id ? (r.assignment_failure_reason || null) : null, repeat_count: repeats, disputed: reopened.has(r.id) && r.status !== 'closed',
      has_signature: !!r.customer_signature_path, warranty: info.warranty, amc: info.amc, machine: info.machine,
    };
  });
}

function desk(user, q = {}) {
  if (!mayDesk(user)) fail(403, 'The Service Desk is for the Service Manager and Support');
  const rows = ticketRows(user); const now = Date.now();
  const queues = {
    unassigned: rows.filter((r) => r.status === 'new' && !r.engineer_id),
    overdue: rows.filter((r) => r.sla === 'overdue'),
    open: rows.filter((r) => OPEN.includes(r.status)),
    awaiting_closure: rows.filter((r) => r.status === 'resolved'),
    disputed: rows.filter((r) => r.disputed),
    repeat: rows.filter((r) => r.repeat_count > 0 && r.status !== 'closed'),
    closed: rows.filter((r) => r.status === 'closed' && num(r.closed_at) >= now - 30 * DAY),
    all: rows,
  };
  const queue = QUEUES.includes(q.queue) ? q.queue : (queues.unassigned.length ? 'unassigned' : 'open');
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 };
  let list = search(queues[queue], q, ['id', 'customer', 'contact', 'phone', 'city', 'product', 'serial', 'complaint', 'engineer']);
  list = list.slice().sort((a, b) => (Number(b.sla === 'overdue') - Number(a.sla === 'overdue')) || ((rank[a.priority] ?? 3) - (rank[b.priority] ?? 3)) || (num(a.created_at) - num(b.created_at)));
  const manager = isManager(user);
  const extra = manager ? managerData(user) : {};
  return {
    counts: Object.fromEntries(QUEUES.map((k) => [k, queues[k].length])), queue, ...page(list, q),
    kpis: {
      warranty_open: queues.open.filter((r) => r.warranty && r.warranty.status === 'Active').length,
      urgent_open: queues.open.filter((r) => r.priority === 'urgent').length,
      ...(manager ? { spares_pending: extra.spares.length, estimates_pending: extra.estimates.length, amc_due_30: extra.amc_due_30, service_revenue_30d: extra.revenue } : {}),
    },
    role: manager ? 'manager' : 'support', priorities: PRIORITIES, ...(manager ? { spares: extra.spares, estimates: extra.estimates } : {}),
  };
}

function managerData(user) {
  const nm = names(); const now = Date.now();
  const spareScope = (r) => {
    if (user.role === 'admin' || user.tier === 'super_admin' || user.access_scope === 'all_india' || !user.state) return true;
    const u = db.prepare('SELECT state FROM users WHERE id = ?').get(r.requested_by);
    return !!u && u.state === user.state;
  };
  const spares = db.prepare(`SELECT r.id, r.part_id, r.qty, r.notes, r.created_at, r.requested_by, r.service_complaint_id, r.service_visit_id, p.name AS part_name, p.sku, p.stock_qty
    FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id WHERE r.status = 'pending' ORDER BY r.created_at`).all()
    .filter(spareScope).map((r) => ({ id: r.id, part: r.part_name || r.part_id, sku: r.sku, qty: r.qty, in_stock: num(r.stock_qty), notes: r.notes, ticket: r.service_complaint_id || null, visit: r.service_visit_id || null, requested_by: nm.get(r.requested_by) || null, created_at: r.created_at }));
  const { complaintVisible } = require('../routes/service-complaints');
  let estimates = [];
  try {
    estimates = db.prepare(`SELECT e.id, e.complaint_id, e.total_amount, e.created_by, e.created_at, c.company, c.name FROM service_repair_estimates e JOIN service_complaints c ON c.id = e.complaint_id WHERE e.status = 'pending_approval' ORDER BY e.created_at`).all()
      .filter((e) => { const c = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(e.complaint_id); return c && complaintVisible(c, user); })
      .map((e) => ({ id: e.id, ticket: e.complaint_id, customer: e.company || e.name, total: num(e.total_amount), created_by: nm.get(e.created_by) || null, mine: Number(e.created_by) === Number(user.id), created_at: e.created_at }));
  } catch (_) { estimates = []; }
  let revenue = 0;
  try {
    revenue = db.prepare("SELECT e.complaint_id, e.total_amount FROM service_repair_estimates e WHERE e.status = 'accepted' AND COALESCE(e.updated_at, e.created_at) >= ?").all(now - 30 * DAY)
      .filter((e) => { const c = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(e.complaint_id); return c && complaintVisible(c, user); })
      .reduce((s, e) => s + num(e.total_amount), 0);
  } catch (_) { revenue = 0; }
  const amcDue = amcRows(user).filter((a) => a.window === 'due30').length;
  return { spares, estimates, revenue: Math.round(revenue * 100) / 100, amc_due_30: amcDue };
}

function ticketDetail(user, id) {
  if (!mayDesk(user) && !mayAmc(user)) fail(403, 'Not available to your role');
  const row = ticketRows(user).find((r) => r.id === String(id || ''));
  if (!row) fail(404, 'Ticket not found');
  const full = db.prepare('SELECT problem_cause, action_taken, service_work_notes, resolution_notes, closure_notes, visit_started_at, check_out_at FROM service_complaints WHERE id = ?').get(row.id);
  let engineers = [];
  try { engineers = require('../services/service-assignment').listEligibleServiceEngineers(db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id)) || []; } catch (_) { engineers = []; }
  const history = row.machine ? db.prepare("SELECT id, complaint, status, created_at, resolved_at FROM service_complaints WHERE (machine_id = ? OR LOWER(COALESCE(machine_serial_number,'')) = LOWER(?)) AND id != ? ORDER BY created_at DESC LIMIT 10").all(row.machine.id, row.machine.serial || '', row.id) : [];
  // open_complaints_count is the field service-assignment returns (the old open_count / workload never existed, so the
  // open count was never shown); available = checked in and not on a break; qualified = covers this city / product.
  return { ticket: { ...row, ...full }, engineers: engineers.map((e) => ({ id: e.id, name: e.name, open: e.open_complaints_count ?? e.open_count ?? e.workload ?? null, available: e.available !== false, qualified: e.is_qualified !== false, state: e.state || null })).sort((a, b) => (b.available - a.available) || (b.qualified - a.qualified) || ((a.open || 0) - (b.open || 0))), machine_history: history, can_close: isManager(user) || !row.disputed, role: isManager(user) ? 'manager' : 'support' };
}

// Spec 2.8 / 2.10: set the ticket's priority (urgency). A reason is kept in the audit trail.
function setPriority(user, id, body = {}) {
  if (!mayDesk(user)) fail(403, 'The Service Desk is for the Service Manager and Support');
  const { complaintVisible, complaintMutable } = require('../routes/service-complaints');
  const r = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(String(id || ''));
  if (!r || !complaintVisible(r, user)) fail(404, 'Ticket not found');
  if (!complaintMutable(r, user)) fail(403, 'This ticket is outside your scope');
  if (!PRIORITIES.includes(body.priority)) fail(400, 'Priority must be low, normal, high or emergency (urgent)');
  if (r.status === 'closed') fail(409, 'This ticket is closed');
  if (body.priority === r.priority) return ticketDetail(user, r.id);
  const reason = txt(body.reason, 300);
  if (reason.length < 3) fail(400, 'Give the reason for changing the priority');
  db.prepare('UPDATE service_complaints SET priority = ?, updated_at = ? WHERE id = ?').run(body.priority, Date.now(), r.id);
  try { require('../routes/audit-log').audit(user.id, 'service_complaint_priority_changed', 'service_complaint', r.id, { from: r.priority, to: body.priority, reason }); } catch (_) { /* never blocks */ }
  if (r.owner_id && body.priority === 'urgent') {
    try { require('../routes/notifications').insertNotification('order_event', 0, { entity_id: `${r.id}:urgent:${Date.now()}`, lead_id: r.lead_id || null, user_id: r.owner_id, due_at: null, title: `Ticket ${r.id} is now urgent`, message: `${r.company || r.name}: ${reason}` }); } catch (_) { /* never blocks */ }
  }
  return ticketDetail(user, r.id);
}

/* ------------------------------------------------------------------ AMC Desk */

function amcRows(user) {
  const { amcVisible } = require('../routes/amc');
  const now = Date.now();
  const rows = db.prepare(`SELECT a.*, l.company, l.name AS lead_name, l.city, l.state, l.phone FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.status != 'cancelled' ORDER BY a.expiry_date`).all()
    .filter((a) => { try { return amcVisible(a, user); } catch (_) { return false; } });
  const renewed = new Set(rows.filter((a) => a.renewed_from_id).map((a) => a.renewed_from_id));
  const visitQ = db.prepare("SELECT status, scheduled_date FROM service_visits WHERE amc_id = ?");
  let dispositions = {};
  try { dispositions = require('../routes/leads').DISPOSITIONS || {}; } catch (_) { dispositions = {}; }
  return rows.map((a) => {
    const days = Math.floor((num(a.expiry_date) - now) / DAY);
    const isRenewed = a.status === 'renewed' || renewed.has(a.id);
    const window = isRenewed ? 'renewed' : days < 0 ? 'expired' : days <= 30 ? 'due30' : days <= 90 ? 'due90' : 'active';
    const visits = visitQ.all(a.id);
    const done = visits.filter((v) => v.status === 'completed').length;
    return {
      id: a.id, order_id: a.order_id, customer: a.company || a.lead_name || a.lead_id, city: a.city || null, state: a.state || null, phone: a.phone || null, item: a.item || null,
      start_date: a.start_date, expiry_date: a.expiry_date, days_left: days, window, renewed: isRenewed,
      visits: { planned: num(a.visits_per_year), done, scheduled: visits.filter((v) => !['completed', 'cancelled'].includes(v.status)).length, overdue: visits.filter((v) => v.status === 'overdue' || (!['completed', 'cancelled'].includes(v.status) && v.scheduled_date && v.scheduled_date < new Date(now).toISOString().slice(0, 10))).length },
      renewal: a.renewal_disposition ? { disposition: a.renewal_disposition, label: (dispositions[a.renewal_disposition] || {}).label || a.renewal_disposition, at: a.renewal_disposition_updated_at || null, callback_at: a.renewal_callback_at || null, remarks: a.renewal_remarks || null } : null,
    };
  });
}

function amcVisits(user) {
  const { visitVisible } = require('../routes/amc');
  const nm = names(); const today = new Date().toISOString().slice(0, 10);
  return db.prepare(`SELECT v.*, l.company, l.name AS lead_name, l.city FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id WHERE v.amc_id IS NOT NULL ORDER BY v.scheduled_date`).all()
    .filter((v) => { try { return visitVisible(v, user); } catch (_) { return false; } })
    .map((v) => {
      const overdue = !['completed', 'cancelled'].includes(v.status) && (v.status === 'overdue' || (v.scheduled_date && v.scheduled_date < today));
      return { id: v.id, amc_id: v.amc_id, customer: v.company || v.lead_name || v.lead_id, city: v.city || null, item: v.item || null, scheduled_date: v.scheduled_date, status: v.status, overdue, engineer: v.owner_id ? (nm.get(v.owner_id) || 'Unknown user') : null, engineer_id: v.owner_id || null, completed_at: v.check_out_at || null, has_signature: !!v.customer_signature_path };
    });
}

function amcEligible(user) {
  const now = Date.now();
  const withAmc = new Set(db.prepare("SELECT lead_id FROM amc WHERE status != 'cancelled' AND expiry_date >= ?").all(now).map((r) => r.lead_id));
  const visible = (leadId) => { const l = leadId ? db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId) : null; return !!l && (user.role === 'admin' || user.tier === 'super_admin' || require('../routes/leads').visibleLeadsFilter([l], user).length > 0); };
  return db.prepare(`SELECT m.id, m.model_name, m.serial_number, m.customer_lead_id, m.order_id, m.created_at, l.company, l.name AS lead_name, l.city,
      (SELECT end_date FROM warranties w WHERE w.machine_id = m.id ORDER BY end_date DESC LIMIT 1) AS warranty_end
    FROM machines m LEFT JOIN leads l ON l.id = m.customer_lead_id WHERE m.status = 'active'`).all()
    .filter((m) => m.customer_lead_id && !withAmc.has(m.customer_lead_id) && visible(m.customer_lead_id))
    .map((m) => ({ machine_id: m.id, model: m.model_name, serial: m.serial_number, customer: m.company || m.lead_name, city: m.city || null, order_id: m.order_id || null, warranty_end: m.warranty_end || null, warranty_days_left: m.warranty_end ? Math.floor((m.warranty_end - now) / DAY) : null }))
    .sort((a, b) => (a.warranty_days_left ?? 9e9) - (b.warranty_days_left ?? 9e9));
}

// 24 Nov 2026 (AMC Coordinator review): AMC requests from the chatbot / website (an enquiry for "AMC / Service Only", or an
// AMC request note, with no contract yet) were only on the old AMC screen; the desk now has them as its first queue.
// Same rule as GET /api/amc's inbound requests.
function amcRequests(user) {
  const { visibleLeadsFilter } = require('../routes/leads');
  const contracted = new Set(db.prepare('SELECT lead_id FROM amc').all().map((r) => r.lead_id));
  return visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user)
    .filter((l) => (l.product === 'AMC / Service Only' || l.category === 'AMC_REQUEST' || (l.notes && l.notes.includes('AMC request'))) && !contracted.has(l.id) && !['won', 'lost'].includes(l.status))
    .map((l) => {
      const m = l.notes ? l.notes.match(/Machine: ([^\n]+)/i) : null; const c = l.notes ? l.notes.match(/Estimated cost: [₹?]?([0-9,]+)/i) : null;
      return { id: l.id, customer: l.company || l.name || l.id, name: l.name || null, phone: l.phone || null, city: l.city || null, item: m ? m[1].trim() : 'AMC / service', source: l.source || 'Website', received_at: l.created_at, estimated_cost: c ? c[1] : null, owner: l.owner_id ? (names().get(l.owner_id) || null) : null, callback_at: l.callback_at || null };
    })
    .concat(salesmanAmcRequests(user))
    .sort((a, b) => num(b.received_at) - num(a.received_at));
}
// 1 Dec 2026: AMC requests a salesman raised for a machine he sold (routes/amc.js POST /requests), pending ones only.
function salesmanAmcRequests(user) {
  try {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'amc_requests'").get(); if (!has) return [];
    const { visibleLeadsFilter } = require('../routes/leads');
    const rows = db.prepare(`SELECT r.*, l.name, l.company, l.phone, l.city, l.state AS lead_state, u.name AS by_name FROM amc_requests r JOIN leads l ON l.id = r.lead_id LEFT JOIN users u ON u.id = r.requested_by
      WHERE r.status = 'pending'`).all();
    // 12 Dec 2026: requests a dealer raised from the Dealer portal (same table) are labelled with the dealership.
    const dealerOf = (r) => { if (!r.requested_by) return null; const u = db.prepare('SELECT tier, dealer_id FROM users WHERE id = ?').get(r.requested_by); if (!u || !['dealer', 'dealer_partner'].includes(u.tier)) return null; const d = u.dealer_id ? db.prepare('SELECT name FROM dealers WHERE id = ?').get(u.dealer_id) : null; return (d && d.name) || 'Dealer'; };
    const visible = new Set(visibleLeadsFilter(rows.map((r) => ({ ...r, id: r.lead_id, state: r.lead_state })), user).map((l) => l.id));
    return rows.filter((r) => visible.has(r.lead_id)).map((r) => ({ id: r.id, kind: 'salesman', lead_id: r.lead_id, order_id: r.order_id, customer: r.company || r.name || r.lead_id, name: r.name, phone: r.phone, city: r.city,
      item: r.machine || 'AMC', source: dealerOf(r) ? `Dealer · ${dealerOf(r)}` : `Sales Engineer · ${r.by_name || ''}`, received_at: r.created_at, estimated_cost: r.amc_value ? Math.round(r.amc_value).toLocaleString('en-IN') : null,
      owner: r.by_name, coverage: r.coverage, visits_per_year: r.visits_per_year, duration_months: r.duration_months, notes: r.notes }));
  } catch (_) { return []; }
}

function amcDesk(user, q = {}) {
  if (!mayAmc(user)) fail(403, 'The AMC Desk is for the AMC Coordinator');
  const contracts = amcRows(user); const visits = amcVisits(user); const eligible = amcEligible(user); const requests = amcRequests(user);
  const now = Date.now(); const monthAhead = new Date(now + 30 * DAY).toISOString().slice(0, 10);
  const queues = {
    requests,
    due30: contracts.filter((a) => a.window === 'due30'), due90: contracts.filter((a) => a.window === 'due90'), expired: contracts.filter((a) => a.window === 'expired'),
    visits_due: visits.filter((v) => !['completed', 'cancelled'].includes(v.status) && !v.overdue && v.scheduled_date <= monthAhead),
    visits_overdue: visits.filter((v) => v.overdue), visits_done: visits.filter((v) => v.status === 'completed' && num(v.completed_at) >= now - 30 * DAY),
    eligible, all: contracts,
  };
  const queue = AMC_QUEUES.includes(q.queue) ? q.queue : (queues.due30.length ? 'due30' : queues.requests.length ? 'requests' : 'visits_due');
  const fields = queue === 'requests' ? ['id', 'customer', 'name', 'phone', 'city', 'item', 'source'] : queue.startsWith('visits') ? ['id', 'amc_id', 'customer', 'city', 'item', 'engineer'] : queue === 'eligible' ? ['machine_id', 'model', 'serial', 'customer', 'city'] : ['id', 'order_id', 'customer', 'city', 'item'];
  let dispositions = {};
  try { dispositions = require('../routes/leads').DISPOSITIONS || {}; } catch (_) { dispositions = {}; }
  return {
    counts: Object.fromEntries(AMC_QUEUES.map((k) => [k, queues[k].length])), queue, kind: queue === 'requests' ? 'requests' : queue.startsWith('visits') ? 'visits' : queue === 'eligible' ? 'eligible' : 'contracts',
    ...page(search(queues[queue], q, fields), q),
    dispositions: Object.entries(dispositions).map(([key, d]) => ({ key, label: d.label || key, needs_callback: !!d.requires_callback })),
  };
}

module.exports = { desk, ticketDetail, setPriority, amcDesk, DESK_TIERS, AMC_TIERS };
