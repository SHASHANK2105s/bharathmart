const express = require('express');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { MANAGEMENT_TIERS, visibleLeadsFilter } = require('./leads');

const router = express.Router();
router.use(requireAuth);

const PORTAL_TIERS = ['service_engineer', 'support', ...MANAGEMENT_TIERS];

// GET /api/portal/service-engineer/summary — everything a Service Engineer needs on one
// screen, categorized the same "what should I do right now" way as leads' GET /my-work.
// Every bucket is derived from tables that already exist (service_visits, tasks, amc,
// spare_part_requests) filtered to this engineer's own owner_id — no new schema.
router.get('/service-engineer/summary', requireTier(...PORTAL_TIERS), (req, res) => {
  const now = Date.now();
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const todayStartTs = todayStart.getTime();
  const todayEndTs = todayStartTs + 24 * 60 * 60 * 1000;
  const today = new Date().toISOString().slice(0, 10);

  const visits = db.prepare(`
    SELECT v.*,
           COALESCE(l.name, c.name, 'Customer') as lead_name,
           COALESCE(l.phone, c.phone) as lead_phone,
           COALESCE(l.state, c.state) as lead_state,
           c.id as complaint_id, c.complaint as complaint_text, c.status as complaint_status,
           m.id as machine_id, m.model_name as machine_model,
           COALESCE(m.serial_number, c.machine_serial_number, '') as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_visits v
    LEFT JOIN leads l ON l.id = v.lead_id
    LEFT JOIN amc a ON a.id = v.amc_id
    LEFT JOIN service_complaints c ON c.id = v.service_complaint_id
    LEFT JOIN machines m ON m.id = v.machine_id OR m.order_id = a.order_id OR m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE v.owner_id = ?
  `).all(req.user.id);

  visits.forEach((v) => {
    v.warranty_status = v.warranty_end_date
      ? (now <= v.warranty_end_date ? 'Active' : 'Expired')
      : (v.warranty_raw_status || 'Not Available');
  });

  const openVisits = visits.filter((v) => v.status !== 'completed');
  const visitTs = (v) => new Date(v.scheduled_date).getTime();
  const overdueVisits = openVisits.filter((v) => visitTs(v) < todayStartTs).sort((a, b) => visitTs(a) - visitTs(b));
  const todayVisits = openVisits.filter((v) => visitTs(v) >= todayStartTs && visitTs(v) < todayEndTs);
  const upcomingVisits = openVisits.filter((v) => visitTs(v) >= todayEndTs).sort((a, b) => visitTs(a) - visitTs(b));
  const completedVisits = visits.filter((v) => v.status === 'completed').sort((a, b) => visitTs(b) - visitTs(a)).slice(0, 20);

  const tasks = db.prepare(`
    SELECT t.*, l.name as lead_name, l.phone as lead_phone FROM tasks t
    LEFT JOIN leads l ON l.id = t.lead_id
    WHERE t.owner_id = ? AND t.status = 'open'
    ORDER BY COALESCE(t.due_at, 0) ASC, t.due_date ASC
  `).all(req.user.id);
  const followupsDue = tasks.filter((t) => (t.due_date && t.due_date <= today) || (t.due_at && t.due_at <= now));

  const spareRequests = db.prepare(`
    SELECT r.*, p.name as part_name FROM spare_part_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    WHERE r.requested_by = ? ORDER BY r.created_at DESC LIMIT 10
  `).all(req.user.id);

  const engineerLeadIds = new Set(visits.map((v) => v.lead_id).filter(Boolean));
  const pendingAmc = engineerLeadIds.size
    ? db.prepare(`
        SELECT a.*, l.name as lead_name FROM amc a LEFT JOIN leads l ON l.id = a.lead_id
        WHERE a.lead_id IN (${[...engineerLeadIds].map(() => '?').join(',')}) AND a.expiry_date > ?
        ORDER BY a.expiry_date ASC
      `).all(...engineerLeadIds, now)
    : [];

  // Standalone and linked service complaints assigned to this engineer (routes/service-complaints.js) —
  // includes visit count and latest visit status for lifecycle tracking.
  const openComplaints = db.prepare(`
    SELECT c.*,
           m.model_name as machine_model,
           COALESCE(c.machine_serial_number, m.serial_number) as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source,
           (SELECT COUNT(*) FROM service_visits sv WHERE sv.service_complaint_id = c.id) as visit_count,
           (SELECT sv.status FROM service_visits sv WHERE sv.service_complaint_id = c.id ORDER BY sv.scheduled_date DESC LIMIT 1) as latest_visit_status
    FROM service_complaints c
    LEFT JOIN machines m ON m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE c.owner_id = ? AND c.status NOT IN ('resolved', 'closed')
    ORDER BY c.created_at ASC
  `).all(req.user.id);

  openComplaints.forEach((c) => {
    c.warranty_status = c.warranty_end_date
      ? (now <= c.warranty_end_date ? 'Active' : 'Expired')
      : (c.warranty_raw_status || 'Not Available');
  });

  // Assigned machine installations for this engineer
  const openInstallations = db.prepare(`
    SELECT o.*, l.name as lead_name, l.phone as lead_phone, l.state as lead_state, l.city as lead_city
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.installation_engineer_id = ? AND o.installation_status != 'completed'
    ORDER BY o.installation_scheduled_date ASC
  `).all(req.user.id);

  res.json({
    overdue_visits: overdueVisits,
    today_visits: todayVisits,
    upcoming_visits: upcomingVisits,
    completed_visits: completedVisits,
    followups_due: followupsDue,
    spare_requests: spareRequests,
    pending_amc: pendingAmc,
    open_complaints: openComplaints,
    open_installations: openInstallations,
  });
});

// GET /api/portal/service-engineer/customer-history/:leadId — every past visit + the AMC
// record for one customer. Was previously only filtering the `visits` array by ownership —
// the full `lead` row (name/phone/email/notes) and every `amc` row (contract value/dates)
// were returned unfiltered to ANY authenticated user regardless of relationship to the lead
// (a confirmed IDOR, found in the CRM-wide audit). Now gated the same way every other
// per-resource lookup in this app is: a management tier sees any lead within their own
// access scope (visibleLeadsFilter, not a blanket MANAGEMENT_TIERS bypass); an individual
// contributor (Service Engineer/Sales Engineer) must own at least one service visit against
// this specific lead — a Service Engineer legitimately needs this even though they never own
// the LEAD itself, only the VISITS (same reasoning as amc.js's amcVisible).
router.get('/service-engineer/customer-history/:leadId', (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  const ownsAVisit = !!db.prepare('SELECT 1 FROM service_visits WHERE lead_id = ? AND owner_id = ?').get(req.params.leadId, req.user.id);
  const ownsAComplaint = !!db.prepare('SELECT 1 FROM service_complaints WHERE lead_id = ? AND owner_id = ?').get(req.params.leadId, req.user.id);
  const visible = (isManagement && visibleLeadsFilter([lead], req.user).length > 0) || ownsAVisit || ownsAComplaint;
  if (!visible) return res.status(403).json({ error: 'This customer is outside your access scope' });

  let visits = db.prepare(`
    SELECT v.*, u.name as owner_name FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    WHERE v.lead_id = ? ORDER BY v.scheduled_date DESC
  `).all(req.params.leadId);
  if (!isManagement) visits = visits.filter((v) => v.owner_id === req.user.id);

  let complaints = db.prepare(`
    SELECT c.*, u.name as owner_name FROM service_complaints c
    LEFT JOIN users u ON u.id = c.owner_id
    WHERE c.lead_id = ? ORDER BY c.created_at DESC
  `).all(req.params.leadId);
  if (!isManagement) complaints = complaints.filter((c) => c.owner_id === req.user.id);

  const amcRecords = db.prepare('SELECT * FROM amc WHERE lead_id = ? ORDER BY expiry_date DESC').all(req.params.leadId);
  res.json({ lead, visits, amc: amcRecords, complaints });
});

module.exports = router;
