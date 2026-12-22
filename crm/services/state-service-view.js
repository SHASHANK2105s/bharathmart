'use strict';
/**
 * Service, AMC and spares of the State Head's state / the Branch Head's branch (4 Dec 2026, owner's testing sheet:
 * "AMC, spares and service should be visible for the state"; the same screen for the Branch Head, only the area differs).
 * Read-only: the Service Manager / Service Coordinator / AMC Coordinator keep doing the work in their panels; the State
 * Head and Branch Head see where things stand in their area and can raise a supervision remark from there.
 * Scope: routes/branch-scope.js rowInScope (state_wise -> the state, branch_wise -> the branch).
 *   complaints - service_complaints (state / branch / city on the row)
 *   AMC        - amc via its enquiry (leads.state / branch)
 *   spares     - spare_part_requests via the complaint, the visit's enquiry, or the requester's state / branch
 *   visits     - upcoming service visits (AMC / complaint visits) in the area
 */
const db = require('../db');

const TIERS = ['state_head', 'branch_head', 'sales_manager'];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const istDay = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const lower = (v) => String(v || '').toLowerCase();
const OPEN_C = (s) => !['resolved', 'closed', 'cancelled'].includes(lower(s));

function build(user, q = {}) {
  if (!user || !TIERS.includes(user.tier)) fail(403, 'This screen is for the State Head and the Branch Head');
  const { rowInScope } = require('../routes/branch-scope');
  const inArea = (row) => rowInScope(user, row);
  const today = istDay(Date.now()); const in30 = istDay(Date.now() + 30 * 86400000);
  const users = new Map(db.prepare('SELECT id, name, state, branch, branch_id FROM users').all().map((u) => [u.id, u]));
  const nameOf = (id) => (users.get(id) || {}).name || '';
  const leads = new Map(db.prepare('SELECT id, name, company, state, branch, branch_id, city, owner_id FROM leads').all().map((l) => [l.id, l]));
  const leadRow = (id) => { const l = leads.get(id); return l ? { state: l.state, branch: l.branch, branch_id: l.branch_id, city: l.city } : null; };
  const custOf = (id) => { const l = leads.get(id); return l ? (l.company || l.name || id) : ''; };

  // Complaints
  const complaints = has('service_complaints') ? db.prepare('SELECT * FROM service_complaints ORDER BY created_at DESC').all().filter((c) => inArea({ state: c.state, branch: c.branch, branch_id: c.branch_id, city: c.city })) : [];
  const now = Date.now();
  const cRows = complaints.map((c) => ({ id: c.id, customer: c.company || c.name || '', city: c.city || '', product: c.product || '', priority: c.priority || '', status: c.status || '',
    engineer: nameOf(c.owner_id) || 'Unassigned', created_at: c.created_at, visit_date: c.visit_scheduled_date || null,
    overdue: OPEN_C(c.status) && !!c.sla_due_at && Number(c.sla_due_at) < now, escalated: Number(c.escalation_count) > 0, open: OPEN_C(c.status) }));
  const complaintById = new Map(complaints.map((c) => [c.id, c]));

  // AMC
  const amcs = has('amc') ? db.prepare('SELECT * FROM amc').all().filter((a) => { const r = leadRow(a.lead_id); return r && inArea(r); }) : [];
  const aRows = amcs.map((a) => {
    const exp = String(a.expiry_date || '').slice(0, 10);
    const st = lower(a.status) === 'cancelled' ? 'Cancelled' : exp && exp < today ? 'Expired' : exp && exp <= in30 ? 'Expiring in 30 days' : 'Active';
    return { id: a.id, customer: custOf(a.lead_id), lead_id: a.lead_id, machine: a.item || '', start: String(a.start_date || '').slice(0, 10), expiry: exp, status: st, value: Number(a.amc_value) || null, renewal: a.renewal_disposition || '' };
  }).sort((x, y) => String(x.expiry).localeCompare(String(y.expiry)));

  // Visits (service: AMC or complaint visits) - upcoming and overdue
  const visits = has('service_visits') ? db.prepare("SELECT * FROM service_visits WHERE COALESCE(visit_type, '') != 'sales_field' AND COALESCE(status, '') NOT IN ('completed', 'cancelled')").all().filter((v) => {
    if (v.service_complaint_id && complaintById.has(v.service_complaint_id)) return true;
    const r = leadRow(v.lead_id); return r ? inArea(r) : false;
  }) : [];
  const vRows = visits.map((v) => ({ id: v.id, date: String(v.scheduled_date || '').slice(0, 10), customer: custOf(v.lead_id) || ((complaintById.get(v.service_complaint_id) || {}).company || ''), machine: v.item || '',
    kind: v.amc_id ? `AMC ${v.amc_id}` : v.service_complaint_id ? `Complaint ${v.service_complaint_id}` : 'Service', engineer: nameOf(v.owner_id) || 'Unassigned', status: v.status || '', overdue: String(v.scheduled_date || '') < today }))
    .sort((x, y) => x.date.localeCompare(y.date));

  // Spares
  const parts = has('spare_parts') ? new Map(db.prepare('SELECT * FROM spare_parts').all().map((p) => [p.id, p])) : new Map();
  const visitById = has('service_visits') ? new Map(db.prepare('SELECT id, lead_id, service_complaint_id FROM service_visits').all().map((v) => [v.id, v])) : new Map();
  const spares = has('spare_part_requests') ? db.prepare('SELECT * FROM spare_part_requests ORDER BY created_at DESC').all().filter((s) => {
    const c = s.service_complaint_id && complaintById.get(s.service_complaint_id); if (c) return true;
    if (s.service_complaint_id && has('service_complaints')) { const cc = db.prepare('SELECT state, branch, branch_id, city FROM service_complaints WHERE id = ?').get(s.service_complaint_id); if (cc) return inArea(cc); }
    const v = s.service_visit_id && visitById.get(s.service_visit_id); if (v) { const r = leadRow(v.lead_id); if (r) return inArea(r); }
    const u = users.get(s.requested_by); return u ? inArea({ state: u.state, branch: u.branch, branch_id: u.branch_id }) : false;
  }) : [];
  const sRows = spares.map((s) => { const p = parts.get(s.part_id) || {}; return { id: s.id, part: p.name || p.part_name || `Part ${s.part_id}`, qty: s.qty, status: s.status || '', requested_by: nameOf(s.requested_by), complaint: s.service_complaint_id || '', created_at: s.created_at, decided_by: nameOf(s.decided_by), amount: Number(s.total_amount) || null }; });

  const tab = ['complaints', 'amc', 'visits', 'spares'].includes(q.tab) ? q.tab : 'complaints';
  const list = { complaints: cRows, amc: aRows, visits: vRows, spares: sRows }[tab];
  let items = list;
  if (q.status === 'open') items = tab === 'complaints' ? cRows.filter((c) => c.open) : tab === 'spares' ? sRows.filter((s) => ['pending', 'approved'].includes(lower(s.status))) : tab === 'amc' ? aRows.filter((a) => a.status !== 'Expired' && a.status !== 'Cancelled') : vRows;
  if (q.status === 'attention') items = tab === 'complaints' ? cRows.filter((c) => c.overdue || c.escalated) : tab === 'amc' ? aRows.filter((a) => a.status === 'Expiring in 30 days' || a.status === 'Expired') : tab === 'visits' ? vRows.filter((v) => v.overdue) : sRows.filter((s) => lower(s.status) === 'pending');
  if (q.search) { const s = lower(q.search); items = items.filter((r) => Object.values(r).some((v) => lower(v).includes(s))); }
  let label = user.state || '';
  try { label = require('./state-head-dashboard').scopeLabel(user, user.state); } catch (_) { /* label only */ }
  return {
    scope_label: label, tab, today,
    kpis: {
      open_complaints: cRows.filter((c) => c.open).length, overdue_complaints: cRows.filter((c) => c.overdue).length, escalated: cRows.filter((c) => c.escalated && c.open).length,
      active_amc: aRows.filter((a) => a.status === 'Active' || a.status === 'Expiring in 30 days').length, expiring_amc: aRows.filter((a) => a.status === 'Expiring in 30 days').length,
      visits_due: vRows.length, visits_overdue: vRows.filter((v) => v.overdue).length, spares_pending: sRows.filter((s) => lower(s.status) === 'pending').length,
    },
    counts: { complaints: cRows.length, amc: aRows.length, visits: vRows.length, spares: sRows.length },
    items: items.slice(0, 300), total: items.length,
  };
}

module.exports = { build };
