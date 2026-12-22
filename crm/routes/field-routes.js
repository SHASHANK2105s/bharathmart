'use strict';

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');
const { checkModulePermission } = require('../services/rbac-discount-engine');
const { managementScopeAllows, isLeadVisible } = require('./leads');
const serviceComplaints = require('./service-complaints');

const router = express.Router();
router.use(requireAuth);
const MANAGERS = new Set(['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager', 'amc_coordinator']);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function canManageOwner(user, owner) {
  return user.role === 'admin' || (MANAGERS.has(user.tier) && managementScopeAllows(user, owner.state, owner));
}
function getPlan(id) {
  const row = db.prepare(`SELECT p.*, u.name AS owner_name, u.tier AS owner_tier, u.state AS owner_state, u.branch AS owner_branch
    FROM field_route_plans p JOIN users u ON u.id=p.owner_id WHERE p.id=?`).get(id);
  if (!row) return null;
  row.stops = db.prepare('SELECT * FROM field_route_stops WHERE route_plan_id=? ORDER BY sequence_no,id').all(id);
  return row;
}
function userCanSeePlan(plan, user) {
  return Number(plan.owner_id) === Number(user.id) || canManageOwner(user, { id: plan.owner_id, state: plan.owner_state, branch: plan.owner_branch });
}
function isRealDate(value) {
  if (!datePattern.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function validateStopLink(stop, user) {
  const links = ['lead_id', 'complaint_id', 'service_visit_id'].filter((key) => stop[key]);
  if (links.length > 1) return { error: 'A stop can link to only one CRM record.' };
  if (stop.lead_id) {
    const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(stop.lead_id));
    if (!lead || !isLeadVisible(lead, user)) return { error: 'Linked lead was not found or is outside your access scope.' };
    return { lead, customer_name: lead.name, location: [lead.city, lead.state].filter(Boolean).join(', ') };
  }
  if (stop.complaint_id) {
    const complaint = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(String(stop.complaint_id));
    if (!complaint || !serviceComplaints.complaintVisible(complaint, user)) return { error: 'Linked complaint was not found or is outside your access scope.' };
    return { complaint, customer_name: complaint.name, location: [complaint.city, complaint.state].filter(Boolean).join(', ') };
  }
  if (stop.service_visit_id) {
    const visit = db.prepare('SELECT * FROM service_visits WHERE id=?').get(String(stop.service_visit_id));
    if (!visit) return { error: 'Linked service visit was not found.' };
    if (visit.service_complaint_id) {
      const complaint = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(visit.service_complaint_id);
      if (!complaint || !serviceComplaints.complaintVisible(complaint, user)) return { error: 'Linked service visit is outside your access scope.' };
      return { visit, complaint, customer_name: complaint.name, location: [complaint.city, complaint.state].filter(Boolean).join(', ') };
    }
    if (visit.lead_id) {
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(visit.lead_id);
      if (!lead || !isLeadVisible(lead, user)) return { error: 'Linked service visit is outside your access scope.' };
      return { visit, lead, customer_name: lead.name, location: [lead.city, lead.state].filter(Boolean).join(', ') };
    }
  }
  const name = String(stop.customer_name || '').trim();
  if (!name || name.length > 180) return { error: 'Customer name is required for an unlinked stop.' };
  return { customer_name: name, location: String(stop.location || '').trim().slice(0, 300) };
}

router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V')) return res.status(403).json({ error: 'Your role cannot view field routes' });
  const date = String(req.query.date || '').trim();
  if (!isRealDate(date)) return res.status(400).json({ error: 'date must be a valid YYYY-MM-DD calendar date' });
  const requestedUser = req.query.user_id ? Number(req.query.user_id) : Number(req.user.id);
  if (!Number.isInteger(requestedUser) || requestedUser <= 0) return res.status(400).json({ error: 'user_id is invalid' });
  const owner = db.prepare('SELECT id,name,tier,state,branch FROM users WHERE id=? AND is_active=1').get(requestedUser);
  if (!owner) return res.status(404).json({ error: 'Employee not found' });
  if (requestedUser !== Number(req.user.id) && !canManageOwner(req.user, owner)) return res.status(403).json({ error: 'Route plan outside your management scope' });
  const plan = db.prepare('SELECT id FROM field_route_plans WHERE route_date=? AND owner_id=?').get(date, requestedUser);
  return res.json(plan ? getPlan(plan.id) : { id: null, route_date: date, owner_id: owner.id, owner_name: owner.name, status: 'planned', stops: [] });
});

router.get('/weekly', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V')) return res.status(403).json({ error: 'Your role cannot view field routes' });
  const startDate = String(req.query.start_date || '').trim();
  const endDate = String(req.query.end_date || '').trim();
  if (!isRealDate(startDate) || !isRealDate(endDate)) {
    return res.status(400).json({ error: 'start_date and end_date must be valid YYYY-MM-DD calendar dates' });
  }
  const requestedUser = req.query.user_id ? Number(req.query.user_id) : Number(req.user.id);
  if (!Number.isInteger(requestedUser) || requestedUser <= 0) return res.status(400).json({ error: 'user_id is invalid' });
  const owner = db.prepare('SELECT id,name,tier,state,branch FROM users WHERE id=? AND is_active=1').get(requestedUser);
  if (!owner) return res.status(404).json({ error: 'Employee not found' });
  if (requestedUser !== Number(req.user.id) && !canManageOwner(req.user, owner)) {
    return res.status(403).json({ error: 'Route plan outside your management scope' });
  }
  const plans = db.prepare(`
    SELECT p.*, u.name AS owner_name, u.tier AS owner_tier, u.state AS owner_state, u.branch AS owner_branch
    FROM field_route_plans p
    JOIN users u ON u.id = p.owner_id
    WHERE p.owner_id = ? AND p.route_date BETWEEN ? AND ?
    ORDER BY p.route_date ASC
  `).all(requestedUser, startDate, endDate);

  const enriched = plans.map(p => {
    p.stops = db.prepare('SELECT * FROM field_route_stops WHERE route_plan_id=? ORDER BY sequence_no, id').all(p.id);
    return p;
  });
  return res.json({
    owner_id: owner.id,
    owner_name: owner.name,
    start_date: startDate,
    end_date: endDate,
    plans: enriched,
    total_stops: enriched.reduce((sum, p) => sum + (p.stops?.length || 0), 0),
  });
});

router.post('/optimize', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'C')) return res.status(403).json({ error: 'Your role cannot optimize route plans' });
  const stops = req.body && Array.isArray(req.body.stops) ? req.body.stops : [];
  if (!stops.length) return res.status(400).json({ error: 'Provide at least one stop to optimize.' });

  // Sequence timed stops first, then sort unscheduled stops alphabetically by place.
  const timed = [];
  const untimed = [];
  stops.forEach((s) => {
    if (s.planned_time && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.planned_time).trim())) {
      timed.push({ ...s });
    } else {
      untimed.push({ ...s });
    }
  });

  timed.sort((a, b) => String(a.planned_time).localeCompare(String(b.planned_time)));
  untimed.sort((a, b) => String(a.location || a.customer_name || '').localeCompare(String(b.location || b.customer_name || '')));

  const optimizedStops = [...timed, ...untimed].map((s, idx) => ({
    ...s,
    sequence_no: idx + 1,
  }));

  return res.json({
    optimized: true,
    total_stops: optimizedStops.length,
    stops: optimizedStops,
    message: 'Timed stops are ordered by planned time; untimed stops are sorted alphabetically by location. This is not distance- or traffic-based routing.',
  });
});


router.put('/', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'C')) return res.status(403).json({ error: 'Your role cannot create route plans' });
  const routeDate = String(req.body.route_date || '').trim();
  const ownerId = Number(req.body.owner_id || req.user.id);
  const stops = req.body.stops;
  if (!isRealDate(routeDate)) return res.status(400).json({ error: 'Route date must be a valid YYYY-MM-DD calendar date' });
  if (!Array.isArray(stops) || stops.length > 40) return res.status(400).json({ error: 'A route must contain no more than 40 stops.' });
  const owner = db.prepare('SELECT id,name,tier,state,branch FROM users WHERE id=? AND is_active=1').get(ownerId);
  if (!owner) return res.status(404).json({ error: 'Assigned employee not found' });
  const isManager = canManageOwner(req.user, owner);
  if (ownerId !== Number(req.user.id) && !isManager) return res.status(403).json({ error: 'You cannot assign a route outside your management scope' });
  const preparedStops = [];
  for (let i = 0; i < stops.length; i++) {
    const source = stops[i] || {};
    const linked = validateStopLink(source, req.user);
    if (linked.error) return res.status(400).json({ error: `Stop ${i + 1}: ${linked.error}` });
    if (ownerId !== Number(req.user.id)) {
      const ownerAccess = validateStopLink(source, owner);
      if (ownerAccess.error) return res.status(403).json({ error: `Stop ${i + 1}: assigned employee does not have access to the linked CRM record.` });
    }
    const plannedTime = String(source.planned_time || '').trim();
    if (plannedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(plannedTime)) return res.status(400).json({ error: `Stop ${i + 1}: planned_time must use HH:MM.` });
    preparedStops.push({
      sequence_no: i + 1,
      lead_id: source.lead_id || null,
      complaint_id: source.complaint_id || null,
      service_visit_id: source.service_visit_id || null,
      customer_name: linked.customer_name,
      location: linked.location || String(source.location || '').trim().slice(0, 300) || null,
      planned_time: plannedTime || null,
      purpose: String(source.purpose || '').trim().slice(0, 500) || null,
    });
  }
  const now = Date.now();
  const upsertPlan = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM field_route_plans WHERE route_date=? AND owner_id=?').get(routeDate, ownerId);
    if (existing && !['planned', 'rejected'].includes(existing.status)) throw new Error('This route cannot be edited after submission or start.');
    const id = existing?.id || db.nextSequentialId('field_route_plans', 'RP-');
    if (existing) {
      db.prepare("UPDATE field_route_plans SET notes=?,status='planned',updated_at=? WHERE id=?").run(String(req.body.notes || '').trim().slice(0, 2000) || null, now, id);
      db.prepare('DELETE FROM field_route_stops WHERE route_plan_id=?').run(id);
    } else {
      db.prepare(`INSERT INTO field_route_plans (id,route_date,owner_id,created_by,status,notes,created_at,updated_at)
        VALUES (?,?,?,?,'planned',?,?,?)`).run(id, routeDate, ownerId, req.user.id, String(req.body.notes || '').trim().slice(0, 2000) || null, now, now);
    }
    const insert = db.prepare(`INSERT INTO field_route_stops
      (route_plan_id,sequence_no,lead_id,complaint_id,service_visit_id,customer_name,location,planned_time,purpose,status,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,'planned',?,?)`);
    preparedStops.forEach((stop) => insert.run(id, stop.sequence_no, stop.lead_id, stop.complaint_id, stop.service_visit_id, stop.customer_name, stop.location, stop.planned_time, stop.purpose, now, now));
    return id;
  });
  try {
    const id = upsertPlan();
    audit(req.user.id, 'field_route_plan_saved', 'field_route_plan', id, { route_date: routeDate, owner_id: ownerId, stops: preparedStops.length });
    return res.json(getPlan(id));
  } catch (err) { return res.status(409).json({ error: err.message || 'Could not save route plan' }); }
});

router.post('/:planId/submit', (req, res) => {
  const plan = getPlan(req.params.planId);
  if (!plan) return res.status(404).json({ error: 'Route plan not found' });
  if (!userCanSeePlan(plan, req.user)) return res.status(403).json({ error: 'Route plan outside your access scope' });
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) return res.status(403).json({ error: 'Your role cannot submit route plans' });
  if (!['planned', 'rejected'].includes(plan.status)) return res.status(409).json({ error: `Cannot submit a ${plan.status} route plan` });
  if (!plan.stops.length) return res.status(400).json({ error: 'Add at least one customer visit before submitting this route plan.' });
  const now = Date.now();
  db.prepare("UPDATE field_route_plans SET status='pending_approval',updated_at=? WHERE id=?").run(now, plan.id);
  audit(req.user.id, 'field_route_plan_submitted', 'field_route_plan', plan.id, { owner_id: plan.owner_id, route_date: plan.route_date });
  return res.json(getPlan(plan.id));
});

router.post('/:planId/review', (req, res) => {
  const plan = getPlan(req.params.planId);
  if (!plan) return res.status(404).json({ error: 'Route plan not found' });
  if (!canManageOwner(req.user, { id: plan.owner_id, state: plan.owner_state, branch: plan.owner_branch })) {
    return res.status(403).json({ error: 'Only an in-scope manager can review this route plan' });
  }
  if (Number(plan.created_by) === Number(req.user.id) || Number(plan.owner_id) === Number(req.user.id)) {
    return res.status(403).json({ error: 'You cannot approve a route plan you created or are assigned to' });
  }
  if (plan.status !== 'pending_approval') return res.status(409).json({ error: 'Only pending route plans can be reviewed' });
  const decision = String(req.body.decision || '').trim().toLowerCase();
  const comments = String(req.body.comments || '').trim().slice(0, 2000);
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be approved or rejected' });
  if (decision === 'rejected' && comments.length < 4) return res.status(400).json({ error: 'Add a short reason when rejecting a route plan.' });
  const now = Date.now();
  db.prepare('UPDATE field_route_plans SET status=?,updated_at=? WHERE id=?').run(decision, now, plan.id);
  audit(req.user.id, `field_route_plan_${decision}`, 'field_route_plan', plan.id, { owner_id: plan.owner_id, route_date: plan.route_date, comments: comments || null });
  return res.json(getPlan(plan.id));
});

router.get('/:planId/history', (req, res) => {
  const plan = getPlan(req.params.planId);
  if (!plan) return res.status(404).json({ error: 'Route plan not found' });
  if (!userCanSeePlan(plan, req.user)) return res.status(403).json({ error: 'Route plan outside your access scope' });
  const rows = db.prepare(`SELECT a.id,a.actor_id,u.name AS actor_name,a.action,a.details,a.created_at
    FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.entity_type='field_route_plan' AND a.entity_id=? AND a.action LIKE 'field_route_plan_%'
    ORDER BY a.id`).all(String(plan.id));
  return res.json(rows.map((row) => ({ ...row, details: row.details ? JSON.parse(row.details) : null })));
});

router.patch('/:planId/stops/:stopId/status', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) return res.status(403).json({ error: 'Your role cannot update route stops' });
  const plan = getPlan(req.params.planId);
  if (!plan) return res.status(404).json({ error: 'Route plan not found' });
  if (!userCanSeePlan(plan, req.user)) return res.status(403).json({ error: 'Route plan outside your access scope' });
  const stop = plan.stops.find((entry) => String(entry.id) === String(req.params.stopId));
  if (!stop) return res.status(404).json({ error: 'Route stop not found' });
  if (!['approved', 'in_progress'].includes(plan.status)) return res.status(409).json({ error: 'Route stops can be updated only after plan approval' });
  const nextStatus = String(req.body.status || '').toLowerCase();
  if (!['in_progress', 'completed', 'skipped'].includes(nextStatus)) return res.status(400).json({ error: 'Status must be in_progress, completed or skipped' });
  const isOwner = Number(plan.owner_id) === Number(req.user.id);
  if (!isOwner && !canManageOwner(req.user, { id: plan.owner_id, state: plan.owner_state, branch: plan.owner_branch })) return res.status(403).json({ error: 'Only the assignee or an in-scope manager can update this stop' });
  const transitions = { planned: ['in_progress', 'skipped'], in_progress: ['completed', 'skipped'] };
  if (!(transitions[stop.status] || []).includes(nextStatus)) return res.status(409).json({ error: `Cannot move a ${stop.status} stop to ${nextStatus}` });
  const outcomeText = String(req.body.outcome || '').trim();
  if (nextStatus === 'completed' && outcomeText.length < 4) return res.status(400).json({ error: 'Add a short outcome or next step before completing this visit.' });
  const now = Date.now();
  db.prepare(`UPDATE field_route_stops SET status=?,outcome=?,started_at=CASE WHEN ?='in_progress' THEN COALESCE(started_at,?) ELSE started_at END,
    completed_at=CASE WHEN ? IN ('completed','skipped') THEN ? ELSE completed_at END,updated_at=? WHERE id=?`)
    .run(nextStatus, outcomeText.slice(0, 1000) || null, nextStatus, now, nextStatus, now, now, stop.id);
  const unfinished = db.prepare("SELECT count(*) AS count FROM field_route_stops WHERE route_plan_id=? AND status IN ('planned','in_progress')").get(plan.id).count;
  const hasStarted = db.prepare("SELECT count(*) AS count FROM field_route_stops WHERE route_plan_id=? AND status!='planned'").get(plan.id).count > 0;
  const planStatus = unfinished === 0 ? 'completed' : (hasStarted ? 'in_progress' : 'planned');
  db.prepare('UPDATE field_route_plans SET status=?,updated_at=? WHERE id=?').run(planStatus, now, plan.id);
  audit(req.user.id, 'field_route_stop_status_changed', 'field_route_plan', plan.id, { stop_id: stop.id, status: nextStatus });
  return res.json(getPlan(plan.id));
});

module.exports = router;
