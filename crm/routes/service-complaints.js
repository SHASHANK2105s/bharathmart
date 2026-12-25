const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const {
  visibleLeadsFilter, markAssigned, MANAGEMENT_TIERS, managementScopeAllows,
  stateServiceStaffIds,
} = require('./leads');
const { canonicalState, branchForState, getServiceAssignmentRules } = require('./settings');
const {
  notifyServiceComplaintAssigned, notifyServiceComplaintResolved, notifyServiceComplaintClosed, notifyServiceComplaintUnassigned,
} = require('./notifications');
const { audit } = require('./audit-log');
const { requestFeedback } = require('./feedback');
const { awardPoints, getPointValue } = require('./rewards');
const { findBestServiceEngineer, listEligibleServiceEngineers } = require('../services/service-assignment');
const { saveBase64Signature, getSignatureFilePath } = require('../services/signature-storage');
const { checkModulePermission, requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requireAuth);
router.use(require('../middleware/inside-sales-separation').blockInsideSales('service')); // 12 Dec 2026: service / AMC moved out of Inside Sales
router.use(requireControlCentreContext({
  service_tickets: 'service.tickets',
  service_assignment: 'service.assignment',
  purchase_inventory: 'service.spares',
}));

const SERVICE_MGMT_TIERS = [...MANAGEMENT_TIERS, 'service_manager', 'amc_coordinator'];

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('service-complaints');
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function nextComplaintId() {
  return db.nextSequentialId('service_complaints', 'SC-');
}

// Read visibility: in-scope management, assigned owner, logger, service specialists in same state/product team,
// or a sales representative whose own customer/lead this complaint belongs to.
function complaintVisible(row, user, opts = {}) {
  if (!checkModulePermission(user, 'service_tickets', 'V')) return false;
  // 20 Dec 2026: a complaint whose state is not known yet belongs to every coordinator (or only the Super Admin, by setting).
  // 21 Dec 2026 (owner decision B): only through the Location verification queue (opts.location, services/service-ops-core.js
  // locationOnly / locationView), which shows a coordinator of another state just what is needed to find the location.
  if (!row.state && user.tier === 'support' && policy().getRules().unplaced_to === 'coordinators') {
    return !!(opts.location || user.access_scope === 'all_india' || !user.state || Number(row.logged_by) === Number(user.id));
  }
  if (row.lead_id) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(row.lead_id);
    if (lead && visibleLeadsFilter([lead], user).length > 0) return true;
  }
  if (visibleLeadsFilter([row], user).length > 0) return true;
  if (user.tier === 'service_engineer' && stateServiceStaffIds(row.state, row.product).includes(user.id)) return true;
  if (SERVICE_MGMT_TIERS.includes(user.tier) && managementScopeAllows(user, row.state, row)) return true;
  return row.logged_by === user.id;
}

// Mutation permissions: only assigned engineer, in-scope support, or in-scope management.
function complaintMutable(row, user) {
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (!checkModulePermission(user, 'service_tickets', 'E') && !checkModulePermission(user, 'service_tickets', 'C')) return false;
  if (['sales_engineer', 'accounts', 'production', 'sub_marketer'].includes(user.tier)) return false;
  if (user.tier === 'service_engineer' && row.owner_id === user.id) return true;
  if (user.tier === 'support') return user.access_scope === 'all_india' || !user.state || user.state === row.state || (!row.state && policy().getRules().unplaced_to === 'coordinators' && Number(row.logged_by) === Number(user.id));
  return managementScopeAllows(user, row.state, row);
}

// 3 Dec 2026 (spec 2.8): Low / Normal / High / Emergency. 'urgent' keeps its key; its label (Emergency) comes from the
// service rules (services/service-ops-core.js).
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const ops = () => require('../services/service-ops-core');
const policy = () => require('../services/service-policy');
const support = () => require('../services/service-support');
const visitsSvc = () => require('../services/service-visits');
const refuse = (res, e, what) => { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) }); console.error('[service-complaints]', e.message); return res.status(500).json({ error: `Could not ${what}` }); };

// When the visit must be booked after an engineer was assigned (services/service-policy.js).
function slaDeadline(startedAt, priority) { return policy().bookingDue(startedAt, priority); }

// Shared creation logic of every source. 20 Dec 2026 (owner decisions):
//  - the Service Manager assigns; the CRM writes its recommended engineer on the ticket (services/service-recommend.js).
//    Only with the service rule "auto_assign_engineer" (off) the CRM assigns by itself.
//  - opts.allowIncomplete (automatic sources only, never from a request body): a complaint without a state, name, phone or
//    problem text is kept with the list of what is missing (needs_check) instead of being refused.
//  - a possible duplicate is marked, never dropped.
function createComplaintRecordInTransaction(fields, loggedByUserId, loggedByUser = null, opts = {}) {
  ops().ensureSchema();
  const lenient = !!(opts && opts.allowIncomplete === true);
  const needs = new Set();
  const {
    name, phone, email, company, source, product, machine_serial_number, machine_id,
    state, city, priority, lead_id, telephony_call_id, idempotency_key,
  } = fields || {};
  const complaint = fields && fields.complaint ? String(fields.complaint) : '';

  // 1. Idempotency deduplication check
  if (idempotency_key && String(idempotency_key).trim()) {
    const existing = db.prepare('SELECT * FROM service_complaints WHERE idempotency_key = ?').get(String(idempotency_key).trim());
    if (existing) {
      if (Number(existing.logged_by) !== Number(loggedByUserId)) {
        return { ok: false, status: 409, error: 'Idempotency key has already been used' };
      }
      return { ok: true, row: existing, idempotent: true };
    }
  }

  const cleanPhone = phone ? String(phone).trim() : null;

  // 1b. Rapid identical duplicate protection (double-click / network retry within 3 minutes)
  if (cleanPhone && complaint && String(complaint).trim()) {
    const threeMinutesAgo = Date.now() - (3 * 60 * 1000);
    const recentDuplicate = db.prepare(`
      SELECT * FROM service_complaints
      WHERE phone = ? AND lower(trim(complaint)) = lower(trim(?)) AND logged_by = ? AND created_at >= ?
        AND lower(COALESCE(machine_serial_number, '')) = lower(?)
      ORDER BY created_at DESC LIMIT 1
    `).get(cleanPhone, complaint.trim(), loggedByUserId, threeMinutesAgo, machine_serial_number ? String(machine_serial_number).trim() : '');
    if (recentDuplicate) {
      return { ok: true, row: recentDuplicate, idempotent: true };
    }
  }

  const cleanName = name ? String(name).trim() : '';
  if (!cleanName) { if (!lenient) return { ok: false, status: 400, error: 'Customer name is required' }; needs.add('name'); }
  if (!complaint.trim()) { if (!lenient) return { ok: false, status: 400, error: 'Complaint description is required' }; needs.add('details'); }
  if (lenient && String(cleanPhone || '').replace(/\D/g, '').length < 10) needs.add('phone');
  let finalState = canonicalState(state);
  if (!finalState && !lenient) return { ok: false, status: 400, error: "Select one of Technopac's operating branch states" };

  // Phase 1 Scope Check: Service engineers are restricted to logging complaints in their assigned territory
  if (loggedByUser && loggedByUser.tier === 'service_engineer' && loggedByUser.state) {
    if (finalState && finalState !== loggedByUser.state) {
      return {
        ok: false,
        status: 403,
        error: `Service engineers are restricted to logging complaints within their assigned territory (${loggedByUser.state})`
      };
    }
  }

  const finalPriority = PRIORITIES.includes(priority) ? priority : 'normal';
  const cleanEmail = email ? String(email).trim() : null;
  const cleanCity = city ? String(city).trim() : null;
  let cleanCompany = company ? String(company).trim() : null;
  let cleanProduct = product ? String(product).trim() : null;
  let cleanSerial = machine_serial_number ? String(machine_serial_number).trim() : null;
  const cleanIdempotencyKey = idempotency_key ? String(idempotency_key).trim() : null;

  // 2. Machine Context Resolution & Verification (GAP-02 Foundation)
  let resolvedMachineId = machine_id ? String(machine_id).trim() : null;
  let resolvedLeadId = lead_id || null;

  if (resolvedLeadId) {
    const linkedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(resolvedLeadId);
    if (!linkedLead) { if (!lenient) return { ok: false, status: 404, error: 'Customer record not found' }; resolvedLeadId = null; }
    if (linkedLead && loggedByUser && loggedByUser.tier === 'sales_engineer' && visibleLeadsFilter([linkedLead], loggedByUser).length === 0) {
      return { ok: false, status: 403, error: 'Customer record is outside your access scope' };
    }
  }

  // Automatic sources: an unknown machine number, or a machine registered to another customer, is a question for the
  // coordinator ("Whose machine it is"), not a reason to lose the complaint.
  if (lenient && (resolvedMachineId || cleanSerial)) {
    const m = resolvedMachineId ? db.prepare('SELECT * FROM machines WHERE id = ?').get(resolvedMachineId) : db.prepare('SELECT * FROM machines WHERE LOWER(TRIM(serial_number)) = LOWER(?)').get(cleanSerial);
    if (!m) resolvedMachineId = null;
    else if (m.customer_lead_id) {
      const d10 = String(cleanPhone || '').replace(/\D/g, '').slice(-10);
      const caller = resolvedLeadId || (d10.length === 10 ? (db.prepare('SELECT id, phone FROM leads WHERE phone IS NOT NULL ORDER BY created_at DESC').all().find((l) => String(l.phone).replace(/\D/g, '').slice(-10) === d10) || {}).id : null);
      if (caller && String(caller) !== String(m.customer_lead_id)) {
        needs.add('machine_owner'); resolvedMachineId = null; cleanSerial = cleanSerial || m.serial_number; if (!cleanProduct) cleanProduct = m.model_name;
        if (!resolvedLeadId) resolvedLeadId = caller;
      }
    }
  }

  if (resolvedMachineId) {
    const mch = db.prepare('SELECT * FROM machines WHERE id = ?').get(resolvedMachineId);
    if (!mch) return { ok: false, status: 404, error: 'Machine not found' };
    if (mch.customer_lead_id && resolvedLeadId && String(mch.customer_lead_id) !== String(resolvedLeadId)) {
      return { ok: false, status: 400, error: 'Machine does not belong to the specified customer record' };
    }
    if (mch.customer_lead_id && !resolvedLeadId) resolvedLeadId = mch.customer_lead_id;
    if (mch.customer_lead_id && loggedByUser && loggedByUser.tier === 'sales_engineer') {
      const machineLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(mch.customer_lead_id);
      if (machineLead && visibleLeadsFilter([machineLead], loggedByUser).length === 0) {
        return { ok: false, status: 403, error: 'Machine is outside your customer access scope' };
      }
    }
    if (mch) {
      if (!cleanProduct) cleanProduct = mch.model_name;
      if (!cleanSerial && mch.serial_number) cleanSerial = mch.serial_number;
      if (!resolvedLeadId && mch.customer_lead_id) resolvedLeadId = mch.customer_lead_id;
      if (!cleanCompany && mch.customer_lead_id) {
        const lead = db.prepare('SELECT company, city FROM leads WHERE id = ?').get(mch.customer_lead_id);
        if (lead) {
          if (lead.company) cleanCompany = lead.company;
        }
      }
    }
  } else if (cleanSerial && !needs.has('machine_owner')) {
    const mchBySerial = db.prepare('SELECT id, model_name, customer_lead_id FROM machines WHERE LOWER(TRIM(serial_number)) = LOWER(?)').get(cleanSerial);
    if (mchBySerial) {
      if (mchBySerial.customer_lead_id && resolvedLeadId && String(mchBySerial.customer_lead_id) !== String(resolvedLeadId)) {
        return { ok: false, status: 400, error: 'Machine serial number does not belong to the specified customer record' };
      }
      resolvedMachineId = mchBySerial.id;
      if (!cleanProduct) cleanProduct = mchBySerial.model_name;
      if (!resolvedLeadId && mchBySerial.customer_lead_id) resolvedLeadId = mchBySerial.customer_lead_id;
      if (mchBySerial.customer_lead_id && loggedByUser && loggedByUser.tier === 'sales_engineer') {
        const machineLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(mchBySerial.customer_lead_id);
        if (machineLead && visibleLeadsFilter([machineLead], loggedByUser).length === 0) {
          return { ok: false, status: 403, error: 'Machine is outside your customer access scope' };
        }
      }
    }
  }

  // 2b. Known customer lookup & lead linking
  let resolvedCompany = cleanCompany;
  let resolvedCity = cleanCity;

  if (!resolvedLeadId) {
    let existingLead = null;
    if (cleanPhone) {
      const cleanDigits = cleanPhone.replace(/\D/g, '');
      const variants = Array.from(new Set([
        cleanPhone,
        `+${cleanDigits}`,
        cleanDigits,
        cleanDigits.length === 12 && cleanDigits.startsWith('91') ? cleanDigits.slice(2) : null,
        cleanDigits.length === 10 ? `+91${cleanDigits}` : null,
        cleanDigits.length === 10 ? `91${cleanDigits}` : null,
      ])).filter(Boolean);
      const placeholders = variants.map(() => '?').join(',');
      existingLead = db.prepare(`SELECT * FROM leads WHERE phone IN (${placeholders}) ORDER BY created_at DESC LIMIT 1`).get(...variants);
    }
    if (!existingLead && cleanEmail) {
      existingLead = db.prepare('SELECT * FROM leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').get(cleanEmail);
    }

    if (existingLead) {
      if (loggedByUser && loggedByUser.tier === 'sales_engineer' && visibleLeadsFilter([existingLead], loggedByUser).length === 0) {
        return { ok: false, status: 403, error: 'Customer record is outside your access scope' };
      }
      resolvedLeadId = existingLead.id;
      if (!resolvedCompany && existingLead.company) resolvedCompany = existingLead.company;
      if (!resolvedCity && existingLead.city) resolvedCity = existingLead.city;
    } else {
      // Do not pollute Pre-Sales Enquiries with a dummy lead. Service complaints are tracked purely in service_complaints.
      resolvedLeadId = null;
    }
  }

  // 2c. State not given or not one of ours: from the customer / machine owner, else from a PIN code in the message.
  const places = require('../services/india-places');
  const cleanPincode = places.cleanPin(fields && fields.pincode) || (lenient ? places.findPin(city, fields && fields.address, complaint) : null);
  if (!finalState) {
    const known = resolvedLeadId ? db.prepare('SELECT state FROM leads WHERE id = ?').get(resolvedLeadId) : null;
    const pin = cleanPincode ? places.pinInfo(cleanPincode) : null;
    finalState = canonicalState(known && known.state) || canonicalState(pin && pin.state) || null;
    if (!finalState) needs.add('state');
    else if (!resolvedCity && pin && pin.city) resolvedCity = pin.city;
  }
  const preferredLanguage = fields && fields.preferred_language ? require('../config/languages').canonicalLanguage(fields.preferred_language) : null;

  // 3. Who takes it: the Service Manager assigns; the CRM recommends
  let recommended = null;
  let chosen = null;
  let assignmentMethod = null;
  let failureReason = null;

  // 3 Dec 2026 (spec 2.10): a ticket the Support / Service Coordinator creates goes to the Service Manager for review and
  // assignment, always (21 Dec 2026, owner decision: the Service Manager confirms every assignment).
  const svcRules = ops().getRules();
  const crmAssigns = !!(loggedByUser && ['support', 'amc_coordinator'].includes(loggedByUser.tier) ? false : svcRules.auto_assign_engineer);
  const byEngineer = !!(loggedByUser && loggedByUser.tier === 'service_engineer' && finalState && loggedByUser.state === finalState);
  // If logged directly by an active on-duty Service Engineer for their own state, assign to them directly
  if (!finalState) {
    failureReason = 'The state is not known yet';
  } else if (!byEngineer && !crmAssigns) {
    const rec = require('../services/service-recommend');
    const r = rec.recommend({ state: finalState, city: resolvedCity, product: cleanProduct, priority: finalPriority, machine_id: resolvedMachineId, machine_serial_number: cleanSerial, lead_id: resolvedLeadId, preferred_language: preferredLanguage });
    recommended = r.engineer; failureReason = r.engineer ? rec.WAITING : r.reason;
  } else if (loggedByUser && loggedByUser.tier === 'service_engineer' && loggedByUser.state === finalState) {
    const userRow = db.prepare('SELECT availability_status FROM users WHERE id = ?').get(loggedByUser.id);
    if (!userRow || userRow.availability_status === 'Active') {
      chosen = loggedByUser;
      assignmentMethod = 'creator_direct';
      failureReason = null;
    }
  } else {
    const assignmentResult = findBestServiceEngineer({
      state: finalState,
      city: resolvedCity,
      product: cleanProduct,
      priority: finalPriority,
    });
    chosen = assignmentResult.engineer;
    assignmentMethod = assignmentResult.method;
    failureReason = assignmentResult.failureReason;
  }

  const now = Date.now();
  const slaStartedAt = chosen ? now : null;

  const row = {
    id: nextComplaintId(),
    name: cleanName || 'Name not given',
    phone: cleanPhone,
    email: cleanEmail,
    company: resolvedCompany,
    source: source || null,
    product: cleanProduct,
    machine_serial_number: cleanSerial,
    machine_id: resolvedMachineId || null,
    state: finalState || '',
    city: resolvedCity,
    branch: finalState ? branchForState(finalState) : null,
    complaint: complaint.trim() || 'The customer did not describe the problem yet',
    priority: finalPriority,
    status: chosen ? 'assigned' : 'new',
    owner_id: chosen ? chosen.id : null,
    assignment_failure_reason: chosen ? null : failureReason,
    assignment_method: chosen ? assignmentMethod : null,
    idempotency_key: cleanIdempotencyKey,
    resolution_notes: null,
    lead_id: resolvedLeadId,
    logged_by: loggedByUserId,
    assigned_at: chosen ? now : null,
    sla_started_at: slaStartedAt,
    sla_due_at: chosen ? slaDeadline(slaStartedAt, finalPriority) : null,
    sla_breached_at: null,
    escalation_count: 0,
    sla_tried_owners: null,
    visit_scheduled_date: null,
    visit_reschedule_history: '[]',
    visit_started_at: null,
    check_in_gps_lat: null,
    check_in_gps_lng: null,
    check_out_at: null,
    problem_cause: null,
    action_taken: null,
    service_work_notes: null,
    photo_path: null,
    resolved_at: null,
    closed_at: null,
    closed_by: null,
    closure_notes: null,
    updated_at: now,
    created_at: now,
  };

  db.prepare(`INSERT INTO service_complaints
    (id, name, phone, email, company, source, product, machine_serial_number, machine_id, state, city, branch,
     complaint, priority, status, owner_id, assignment_failure_reason, assignment_method, idempotency_key,
     resolution_notes, lead_id, logged_by, assigned_at, sla_started_at, sla_due_at, sla_breached_at,
     escalation_count, sla_tried_owners, visit_scheduled_date, visit_reschedule_history, visit_started_at,
     check_in_gps_lat, check_in_gps_lng, check_out_at, problem_cause, action_taken, service_work_notes,
     photo_path, resolved_at, closed_at, closed_by, closure_notes, updated_at, created_at)
    VALUES (@id,@name,@phone,@email,@company,@source,@product,@machine_serial_number,@machine_id,@state,@city,@branch,
            @complaint,@priority,@status,@owner_id,@assignment_failure_reason,@assignment_method,@idempotency_key,
            @resolution_notes,@lead_id,@logged_by,@assigned_at,@sla_started_at,@sla_due_at,@sla_breached_at,
            @escalation_count,@sla_tried_owners,@visit_scheduled_date,@visit_reschedule_history,@visit_started_at,
            @check_in_gps_lat,@check_in_gps_lng,@check_out_at,@problem_cause,@action_taken,@service_work_notes,
            @photo_path,@resolved_at,@closed_at,@closed_by,@closure_notes,@updated_at,@created_at)`).run(row);

  {
    const core = ops(); core.ensureSchema();
    const category = fields && fields.complaint_category ? String(fields.complaint_category).trim().slice(0, 60) : null;
    const verified = !!(fields && fields.verified && loggedByUser && ['support', 'service_manager'].includes(loggedByUser.tier));
    const onSite = chosen && assignmentMethod === 'creator_direct'; // the engineer already speaks with the customer
    const installed = fields && fields.installation_date && policy().isRealDate(String(fields.installation_date).slice(0, 10)) ? String(fields.installation_date).slice(0, 10) : null;
    db.prepare(`UPDATE service_complaints SET complaint_category = ?, forwarded_at = ?, verified_by = ?, verified_at = ?, needs_check = ?, address = ?, pincode = ?, installation_date = ?, preferred_language = ?,
      deadline_tracked = 1, first_response_at = ?, first_response_by = ?, original_source = ?, recommended_engineer_id = ?, recommended_at = ? WHERE id = ?`)
      .run(category, !chosen && finalState ? now : null, verified ? loggedByUserId : null, verified ? now : null, needs.size ? JSON.stringify([...needs]) : null,
        fields && fields.address ? String(fields.address).trim().slice(0, 500) : null, cleanPincode, installed, preferredLanguage, onSite ? now : null, onSite ? loggedByUserId : null,
        row.source, recommended ? recommended.id : null, recommended ? now : null, row.id);
    const dup = support().detectDuplicate(row);
    if (dup) db.prepare('UPDATE service_complaints SET duplicate_of = ?, duplicate_kind = ? WHERE id = ?').run(dup.id, dup.kind, row.id);
  }

  if (telephony_call_id) {
    try {
      db.prepare('UPDATE telephony_calls SET service_complaint_id = ?, updated_at = ? WHERE id = ?').run(row.id, now, telephony_call_id);
    } catch (_) {}
  }

  if (chosen) {
    markAssigned(chosen.id);
    notifyServiceComplaintAssigned(row, chosen.id);
    audit(loggedByUserId, 'service_complaint_created', 'service_complaint', row.id, {
      state: finalState, assigned_to: chosen.id, method: assignmentMethod, telephony_call_id: telephony_call_id || null, machine_id: row.machine_id,
    });
  } else {
    const rules = getServiceAssignmentRules();
    const fallbackManagerId = rules.fallback_manager_id || 1;
    // Nobody can be recommended: the State Head and the Super Admin hear about it too (the Service Manager always does).
    if (finalState && !recommended) notifyServiceComplaintUnassigned(row, failureReason, fallbackManagerId);
    audit(loggedByUserId, recommended ? 'service_complaint_created' : 'service_complaint_unassigned', 'service_complaint', row.id, {
      state: finalState, reason: failureReason, recommended: recommended ? recommended.id : null, missing: [...needs], fallback_manager_id: fallbackManagerId, telephony_call_id: telephony_call_id || null, machine_id: row.machine_id,
    });
  }
  const stored = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id);
  support().announce(stored, { needs: [...needs], recommended, reason: failureReason, logger: loggedByUser });

  return { ok: true, row: stored };
}

// Serialize duplicate check + insert so concurrent retries cannot both create a ticket.
// The transaction is synchronous and includes the database-backed audit/notification writes.
const createComplaintRecord = db.transaction(createComplaintRecordInTransaction).immediate;

// POST / — create complaint
router.post('/', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'C')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to create service complaints' });
  }
  const result = createComplaintRecord(req.body, req.user.id, req.user);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(201).json(result.row);
});

// GET / — list complaints
router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view service complaints' });
  }
  let query = `
    SELECT c.*, u.name as owner_name,
           m.model_name as machine_model,
           COALESCE(c.machine_serial_number, m.serial_number) as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_complaints c
    LEFT JOIN users u ON u.id = c.owner_id
    LEFT JOIN machines m ON m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
  `;
  const params = [];
  if (req.query.lead_id) {
    query += ' WHERE c.lead_id = ?';
    params.push(req.query.lead_id);
  }
  query += ' ORDER BY c.created_at DESC';
  let rows = db.prepare(query).all(...params);
  rows = rows.filter((r) => complaintVisible(r, req.user));

  const now = Date.now();
  rows.forEach(r => {
    r.warranty_status = r.warranty_end_date
      ? (now <= r.warranty_end_date ? 'Active' : 'Expired')
      : (r.warranty_raw_status || 'Not Available');
  });

  res.json(rows);
});

// GET /unassigned — complaints that need manual assignment / attention
router.get('/unassigned', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view service complaints' });
  }
  let rows = db.prepare(`
    SELECT c.*, u.name as owner_name FROM service_complaints c
    LEFT JOIN users u ON u.id = c.owner_id
    WHERE c.owner_id IS NULL OR c.status = 'new'
    ORDER BY c.created_at DESC
  `).all();
  rows = rows.filter((r) => complaintVisible(r, req.user));
  res.json(rows);
});

// GET /:id — complaint details with machine, warranty and owner context
router.get('/:id', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view service complaints' });
  }
  const row = db.prepare(`
    SELECT c.*, u.name as owner_name,
           m.model_name as machine_model,
           COALESCE(c.machine_serial_number, m.serial_number) as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_complaints c
    LEFT JOIN users u ON u.id = c.owner_id
    LEFT JOIN machines m ON m.id = c.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE c.id = ?
  `).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });

  const now = Date.now();
  row.warranty_status = row.warranty_end_date
    ? (now <= row.warranty_end_date ? 'Active' : 'Expired')
    : (row.warranty_raw_status || 'Not Available');

  res.json(row);
});

// GET /:id/eligible-engineers — lists candidate service engineers and their current workload for reassignment
router.get('/:id/eligible-engineers', requireTier(...SERVICE_MGMT_TIERS, 'support'), (req, res) => {
  if (!checkModulePermission(req.user, 'service_assignment', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view service engineer assignments', module: 'service_assignment' });
  }
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });

  const list = listEligibleServiceEngineers({
    state: row.state,
    city: row.city,
    product: row.product,
  });
  res.json(list);
});

// POST /:id/visit/schedule — schedule a visit (creates/syncs canonical service_visits row)
router.post('/:id/visit/schedule', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to edit service visits', module: 'service_tickets' });
  }
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may schedule visits' });

  if (['resolved', 'closed'].includes(row.status)) {
    return res.status(409).json({ error: `Cannot schedule visit for a ${row.status} complaint` });
  }

  const b = req.body || {};
  try {
    const out = visitsSvc().book(req.user, row.id, { date: b.visit_scheduled_date || b.scheduled_date, reason: b.reason, override: b.override === true });
    return res.json({ ok: true, ...out.row, visit: out.visit, visit_id: out.visit ? out.visit.id : null });
  } catch (e) { return refuse(res, e, 'book the visit'); }
});

// POST /:id/visit/reschedule — move a booked visit (reason needed; services/service-visits.js keeps the history)
router.post('/:id/visit/reschedule', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) return res.status(403).json({ error: 'Your role tier is not permitted to edit service visits', module: 'service_tickets' });
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may reschedule visits' });
  if (row.status !== 'visit_scheduled') return res.status(409).json({ error: 'Visit must be scheduled before it can be rescheduled' });
  const b = req.body || {};
  try {
    const out = visitsSvc().book(req.user, row.id, { date: b.new_date, reason: b.reason, override: b.override === true });
    return res.json({ ok: true, ...out.row, visit: out.visit, visit_id: out.visit ? out.visit.id : null });
  } catch (e) { return refuse(res, e, 'move the visit'); }
});

// POST /:id/visit/cancel — cancel a booked visit (reason needed); the ticket waits for a new date
router.post('/:id/visit/cancel', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) return res.status(403).json({ error: 'Your role tier is not permitted to edit service visits', module: 'service_tickets' });
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may cancel visits' });
  try { return res.json({ ok: true, ...visitsSvc().cancel(req.user, row.id, req.body || {}) }); } catch (e) { return refuse(res, e, 'cancel the visit'); }
});

// POST /:id/visit/start — engineer check-in capturing one-time location snapshot
router.post('/:id/visit/start', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may start visits' });

  // Idempotent on repeat
  if (row.status === 'in_progress') {
    return res.status(200).json({ already_started: true, ...row });
  }

  if (row.status !== 'visit_scheduled') {
    return res.status(409).json({ error: 'Visit must be scheduled before starting' });
  }
  const unpaid = support().paymentBlock(row.id);
  if (unpaid) return res.status(409).json({ error: `${unpaid}. The engineer starts after Accounts confirms it.`, code: 'PAYMENT_NOT_CONFIRMED' });
  const notAccepted = support().chargesBlock(row.id);
  if (notAccepted) return res.status(409).json({ error: `${notAccepted}.`, code: 'CHARGES_NOT_ACCEPTED' });

  const rawLat = req.body.check_in_gps_lat ?? req.body.gps_lat;
  const rawLng = req.body.check_in_gps_lng ?? req.body.gps_lng;
  let lat = null, lng = null;
  if (rawLat !== undefined && rawLat !== null && rawLat !== '') {
    lat = parseFloat(rawLat);
    if (isNaN(lat) || lat < -90 || lat > 90) {
      return res.status(400).json({ error: 'check_in_gps_lat must be a valid latitude between -90 and 90' });
    }
  }
  if (rawLng !== undefined && rawLng !== null && rawLng !== '') {
    lng = parseFloat(rawLng);
    if (isNaN(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'check_in_gps_lng must be a valid longitude between -180 and 180' });
    }
  }

  const now = Date.now();
  db.prepare("UPDATE service_complaints SET status = 'in_progress', visit_started_at = ?, check_in_gps_lat = ?, check_in_gps_lng = ?, updated_at = ? WHERE id = ?")
    .run(now, lat, lng, now, row.id);

  // Sync to canonical service_visits row
  const activeVisit = db.prepare("SELECT * FROM service_visits WHERE service_complaint_id = ? AND status NOT IN ('completed', 'cancelled') ORDER BY scheduled_date DESC LIMIT 1").get(row.id);
  if (activeVisit) {
    db.prepare("UPDATE service_visits SET status = 'in_progress', visit_started_at = COALESCE(visit_started_at, ?), gps_lat = COALESCE(?, gps_lat), gps_lng = COALESCE(?, gps_lng), updated_at = ? WHERE id = ?")
      .run(now, lat, lng, now, activeVisit.id);
  }

  audit(req.user.id, 'service_complaint_visit_started', 'service_complaint', row.id, {
    gps_lat: lat, gps_lng: lng, is_snapshot: true,
    visit_id: activeVisit ? activeVisit.id : null,
  });
  res.json({
    ...db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id),
    visit: activeVisit ? db.prepare('SELECT * FROM service_visits WHERE id = ?').get(activeVisit.id) : null,
  });
});

// POST /:id/service-work — record diagnosis, problem cause, action taken, and notes
router.post('/:id/service-work', upload.single('photo'), (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(404).json({ error: 'Service complaint not found' });
  }
  if (!complaintVisible(row, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  }
  if (!complaintMutable(row, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'Only the assigned Service Engineer or management may record service work' });
  }
  if (req.user.tier === 'support') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: "Support cannot record or change the engineer's diagnosis", code: 'SUPPORT_CANNOT_EDIT_DIAGNOSIS' });
  }

  if (row.status !== 'in_progress' && row.status !== 'resolved') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(409).json({ error: 'Visit must be started before recording service work' });
  }
  // 3 Dec 2026 (spec 2.8): once the engineer has written a report, only that engineer changes it; a manager asks for a
  // correction instead (Service Manager panel > Report review).
  if (!ops().reportEditAllowed(row, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: "Only the assigned engineer changes a submitted report. Ask for a correction from Report review instead.", code: 'REPORT_EDIT_ENGINEER_ONLY' });
  }

  const { problem_cause, action_taken, service_work_notes, diagnosis_notes, machine_condition } = req.body || {};
  const photoPath = req.file ? req.file.filename : row.photo_path;
  const now = Date.now();

  db.prepare(`UPDATE service_complaints SET
    problem_cause = COALESCE(?, problem_cause),
    action_taken = COALESCE(?, action_taken),
    service_work_notes = COALESCE(?, service_work_notes),
    check_out_at = COALESCE(check_out_at, ?),
    photo_path = ?,
    updated_at = ?
    WHERE id = ?`).run(
    problem_cause || null, action_taken || null, service_work_notes || null, now, photoPath || null, now, row.id
  );

  // Sync to canonical service_visits row
  const activeVisit = db.prepare("SELECT * FROM service_visits WHERE service_complaint_id = ? AND status NOT IN ('completed', 'cancelled') ORDER BY scheduled_date DESC LIMIT 1").get(row.id);
  if (activeVisit) {
    db.prepare(`UPDATE service_visits SET
      problem_cause = COALESCE(?, problem_cause),
      action_taken = COALESCE(?, action_taken),
      service_work_notes = COALESCE(?, service_work_notes),
      diagnosis_notes = COALESCE(?, diagnosis_notes),
      machine_condition = COALESCE(?, machine_condition),
      photo_path = COALESCE(?, photo_path),
      check_out_at = COALESCE(check_out_at, ?),
      updated_at = ?
      WHERE id = ?`).run(
        problem_cause || null, action_taken || null, service_work_notes || null, diagnosis_notes || null,
        machine_condition || null, photoPath || null, now, now, activeVisit.id
      );
  }

  ops().onReportSubmitted(row.id, req.user.id);
  audit(req.user.id, 'service_complaint_service_work_recorded', 'service_complaint', row.id, {
    problem_cause: problem_cause || row.problem_cause,
    action_taken: action_taken || row.action_taken,
    visit_id: activeVisit ? activeVisit.id : null,
  });
  res.json({
    ...db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id),
    visit: activeVisit ? db.prepare('SELECT * FROM service_visits WHERE id = ?').get(activeVisit.id) : null,
  });
});

// PATCH /:id/resolve — resolve complaint (sequential status gating, customer signature & idempotency)
router.patch('/:id/resolve', (req, res) => {
  if (!checkModulePermission(req.user, 'service_tickets', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to resolve service complaints', module: 'service_tickets' });
  }
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may resolve this' });
  if (req.user.tier === 'support') return res.status(403).json({ error: "Support cannot record or change the engineer's diagnosis or resolve the ticket", code: 'SUPPORT_CANNOT_EDIT_DIAGNOSIS' });

  // Idempotent on repeat
  if (['resolved', 'closed'].includes(row.status)) {
    return res.status(200).json({ already_resolved: true, ...row });
  }

  // Sequential requirement: complaint cannot be marked resolved before the required service work/visit state
  const hasWork = row.status === 'in_progress' || row.visit_started_at || row.service_work_notes;
  const isRemote = req.body && req.body.remote === true;
  if (!hasWork && !isRemote && row.status === 'new') {
    return res.status(409).json({ error: 'Complaint cannot be marked resolved before visit check-in or service work is recorded' });
  }

  const { resolution_notes, signature_data, problem_cause, action_taken, service_work_notes } = req.body || {};
  let signaturePath = null;
  if (signature_data) {
    try {
      signaturePath = saveBase64Signature(signature_data, `complaint-${row.id}`);
    } catch (sigErr) {
      console.warn('[service-complaint-resolve] signature error:', sigErr.message);
    }
  }

  const now = Date.now();
  db.prepare(`UPDATE service_complaints SET
    status = 'resolved',
    resolution_notes = COALESCE(?, resolution_notes),
    problem_cause = COALESCE(?, problem_cause),
    action_taken = COALESCE(?, action_taken),
    service_work_notes = COALESCE(?, service_work_notes),
    customer_signature_path = COALESCE(?, customer_signature_path),
    check_out_at = COALESCE(check_out_at, ?),
    resolved_at = ?,
    updated_at = ?
    WHERE id = ?`).run(
    resolution_notes || null,
    problem_cause || null,
    action_taken || null,
    service_work_notes || null,
    signaturePath,
    now,
    now,
    now,
    row.id
  );

  // Sync and complete linked active service visit
  const activeVisit = db.prepare("SELECT * FROM service_visits WHERE service_complaint_id = ? AND status != 'completed' ORDER BY scheduled_date DESC LIMIT 1").get(row.id);
  if (activeVisit) {
    db.prepare(`UPDATE service_visits SET
      status = 'completed',
      check_out_at = COALESCE(check_out_at, ?),
      diagnosis_notes = COALESCE(?, diagnosis_notes),
      problem_cause = COALESCE(?, problem_cause),
      action_taken = COALESCE(?, action_taken),
      service_work_notes = COALESCE(?, service_work_notes),
      customer_signature_path = COALESCE(?, customer_signature_path),
      updated_at = ?
      WHERE id = ?`).run(
        now,
        resolution_notes || row.resolution_notes || null,
        problem_cause || row.problem_cause || null,
        action_taken || row.action_taken || null,
        service_work_notes || row.service_work_notes || null,
        signaturePath,
        now,
        activeVisit.id
      );
  }

  ops().onReportSubmitted(row.id, req.user.id);
  requestFeedback('service_completed', 'service_complaint', row.id, row.lead_id);
  if (row.owner_id) awardPoints(row.owner_id, getPointValue('service_completed'), 'service_completed', 'service_complaint', row.id);
  notifyServiceComplaintResolved(row, row.logged_by);
  audit(req.user.id, 'service_complaint_resolved', 'service_complaint', row.id, {
    resolution_notes: resolution_notes || null,
    signature_captured: !!signaturePath,
    visit_id: activeVisit ? activeVisit.id : null,
  });
  res.json({
    ...db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id),
    signature_captured: !!signaturePath,
    visit: activeVisit ? db.prepare('SELECT * FROM service_visits WHERE id = ?').get(activeVisit.id) : null,
  });
});

// POST /:id/reopen — reopen a resolved or closed complaint with audit trail (Phase 2 Lifecycle)
router.post('/:id/reopen', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may reopen this complaint' });

  // 20 Dec 2026 (services/service-support.js): reason, time window and who may reopen come from the settings; the finished
  // cycle (report, visit, closing, rating) is kept as a snapshot before the work starts again.
  try {
    const out = support().reopen(req.user, row.id, req.body || {});
    if (out.requested) return res.status(202).json({ ok: true, ...out });
    return res.json({ ok: true, complaint: out.row, ...out.row });
  } catch (e) { return refuse(res, e, 'reopen the ticket'); }
});

// GET /:id/visits — list all discrete service visits linked to this complaint (Phase 2 Canonical Relation)
router.get('/:id/visits', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });

  const visits = db.prepare(`
    SELECT v.*, u.name as owner_name, u.business_mobile_number as owner_phone,
           m.model_name as machine_model, COALESCE(m.serial_number, '') as machine_serial,
           w.status as warranty_raw_status, w.end_date as warranty_end_date, w.source as warranty_source
    FROM service_visits v
    LEFT JOIN users u ON u.id = v.owner_id
    LEFT JOIN machines m ON m.id = v.machine_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE v.service_complaint_id = ?
    ORDER BY v.scheduled_date ASC
  `).all(row.id);

  const now = Date.now();
  visits.forEach(v => {
    v.warranty_status = v.warranty_end_date
      ? (now <= v.warranty_end_date ? 'Active' : 'Expired')
      : (v.warranty_raw_status || 'Not Available');
  });

  res.json(visits);
});

// GET /:id/signature — view captured customer sign-off signature
router.get('/:id/signature', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'Service complaint outside your access scope' });
  if (!row.customer_signature_path) return res.status(404).json({ error: 'No signature recorded for this service complaint' });
  const filePath = getSignatureFilePath(row.customer_signature_path);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Signature file not found on disk' });
  res.sendFile(filePath);
});

// POST /:id/close — close resolved complaint (with audit, notification, and idempotency)
// Closure rule (spec 2.9 / 2.10): management (Service Manager, State / Branch Head, Super Admin...) closes after review;
// anyone else needs the customer's confirmation: the signature captured at resolution, or a recorded confirmation
// (who confirmed and how). Support never closes a disputed (reopened) complaint; a manager does.
const CONFIRM_METHODS = ['phone', 'whatsapp', 'email', 'in_person'];
let confirmationColumnReady = false;
function ensureConfirmationColumn() {
  if (confirmationColumnReady) return;
  const cols = db.prepare('PRAGMA table_info(service_complaints)').all().map((c) => c.name);
  if (!cols.includes('customer_confirmation')) db.exec('ALTER TABLE service_complaints ADD COLUMN customer_confirmation TEXT');
  confirmationColumnReady = true;
}
function wasReopened(id) {
  return !!db.prepare("SELECT id FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_reopened' LIMIT 1").get(id);
}
// What the customer said last about this round of work (services/service-coordinator-panel.js recordClosure).
function lastAnswer(row) { try { return db.prepare('SELECT status FROM service_closure_confirmations WHERE ticket_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 1').get(row.id, Number(row.reopened_at) || 0) || null; } catch (_) { return null; } }
function closureGate(row, user, body) {
  const manager = user.role === 'admin' || user.tier === 'super_admin' || SERVICE_MGMT_TIERS.includes(user.tier);
  // 20 Dec 2026: a customer who said "not solved" needs a manager and a written reason. An open payment never stops the
  // closing (owner decision): Accounts follows it up on its own.
  const said = lastAnswer(row);
  if (said && ['not_satisfied', 'partly'].includes(said.status)) {
    if (!manager) return { status: 409, code: 'CUSTOMER_NOT_SATISFIED', error: 'The customer said the problem is not solved. The Service Manager decides the next step.' };
    if (String(body.closure_notes || '').trim().length < 5) return { status: 400, code: 'REASON_REQUIRED', error: 'The customer said the problem is not solved. Write what was agreed with the customer before closing.' };
  }
  const disputed = user.tier === 'support' && wasReopened(row.id);
  if (!disputed) {
    // 3 Dec 2026 (spec 2.8 s12 / 2.10 s9): with report review on, the coordinator records the customer's confirmation and
    // closes only after the Service Manager approved the engineer's report. A manager closing it counts as that review,
    // unless a correction is still outstanding. The engineer keeps closing on the customer's own signature / confirmation
    // (spec 2.8: "customer confirmation or authorised review"), except while a correction is outstanding.
    const blocked = ops().closureBlocked(row);
    if (blocked) {
      const rv = ops().latestReview(row.id);
      const correction = !!(rv && rv.status === 'correction_requested');
      if (correction || user.tier === 'support') return { status: 409, code: 'REPORT_REVIEW_PENDING', error: blocked };
    }
    if (manager) return { basis: 'manager_review', approve_report: !!blocked };
  }
  if (user.tier === 'support' && wasReopened(row.id)) {
    return { status: 403, code: 'DISPUTED_NEEDS_MANAGER', error: 'This complaint was reopened (disputed). A Service Manager must review and close it.' };
  }
  // 4 Dec 2026 (spec 2.10 s9): the Super Admin may switch off closing by coordinators (service rules).
  if (user.tier === 'support' && ops().getRules().coordinator_may_close === false) {
    return { status: 403, code: 'COORDINATOR_CLOSE_DISABLED', error: 'Coordinators do not close tickets (service rules). Ask the Service Manager to close it.' };
  }
  if (row.customer_signature_path) return { basis: 'customer_signature' };
  const c = body.customer_confirmation || {};
  const name = String(c.name || '').trim().slice(0, 100);
  const method = String(c.method || '').trim();
  if (name.length >= 2 && CONFIRM_METHODS.includes(method)) return { basis: 'customer_confirmation', confirmation: { name, method, at: Date.now() } };
  return { status: 409, code: 'CUSTOMER_CONFIRMATION_REQUIRED', error: "Closing needs the customer's confirmation (signature, or who confirmed and how: phone, WhatsApp, email or in person) or a Service Manager's review." };
}

router.post('/:id/close', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });
  if (!complaintMutable(row, req.user)) return res.status(403).json({ error: 'Only the assigned Service Engineer or management may close this complaint' });

  // Idempotent on repeat
  if (row.status === 'closed') {
    return res.status(200).json({ already_closed: true, ...row });
  }

  if (row.status !== 'resolved') {
    return res.status(409).json({ error: 'Complaint must be resolved before it can be closed' });
  }

  const { closure_notes } = req.body || {};
  const gate = closureGate(row, req.user, req.body || {});
  if (gate.error) return res.status(gate.status).json({ error: gate.error, code: gate.code });
  ensureConfirmationColumn();
  const now = Date.now();
  db.prepare("UPDATE service_complaints SET status = 'closed', closed_at = ?, closed_by = ?, closure_notes = ?, customer_confirmation = ?, updated_at = ? WHERE id = ?")
    .run(now, req.user.id, (closure_notes || '').trim() || null, gate.confirmation ? JSON.stringify(gate.confirmation) : null, now, row.id);

  if (gate.approve_report) {
    db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, decided_by, decided_at, created_at) VALUES (?, COALESCE((SELECT MAX(version) FROM service_report_revisions WHERE ticket_id = ?), 1), 'approved', 'Approved when the manager closed the ticket', ?, ?, ?)")
      .run(row.id, row.id, req.user.id, now, now);
  }
  audit(req.user.id, 'service_complaint_closed', 'service_complaint', row.id, { closure_notes: (closure_notes || '').trim(), closed_on: gate.basis, customer_confirmation: gate.confirmation || null });
  notifyServiceComplaintClosed(row, row.logged_by);
  const closed = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id);
  res.json({ ok: true, complaint: closed, ...closed });
});

// GET /:id/history — comprehensive service history
router.get('/:id/history', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });

  const owner = row.owner_id ? db.prepare('SELECT id, name, tier, state FROM users WHERE id = ?').get(row.owner_id) : null;
  const logger = row.logged_by ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(row.logged_by) : null;
  const closer = row.closed_by ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(row.closed_by) : null;

  const spares = db.prepare(`
    SELECT r.*, p.name as part_name, p.unit FROM spare_part_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    WHERE r.service_complaint_id = ? ORDER BY r.created_at ASC
  `).all(row.id);

  const feedback = db.prepare(`SELECT * FROM feedback_requests WHERE entity_type = 'service_complaint' AND entity_id = ?`).get(row.id) || null;

  const audits = db.prepare(`
    SELECT a.*, u.name as actor_name FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type = 'service_complaint' AND a.entity_id = ?
    ORDER BY a.created_at ASC
  `).all(row.id);

  res.json({
    complaint: row,
    assigned_engineer: owner,
    logged_by_user: logger,
    closed_by_user: closer,
    visit: {
      scheduled_date: row.visit_scheduled_date,
      reschedule_history: JSON.parse(row.visit_reschedule_history || '[]'),
      started_at: row.visit_started_at,
      check_in_gps: row.check_in_gps_lat ? { lat: row.check_in_gps_lat, lng: row.check_in_gps_lng, type: 'one_time_snapshot' } : null,
      check_out_at: row.check_out_at,
    },
    visits: db.prepare(`
      SELECT v.*, u.name as owner_name FROM service_visits v
      LEFT JOIN users u ON u.id = v.owner_id
      WHERE v.service_complaint_id = ?
      ORDER BY v.scheduled_date ASC
    `).all(row.id),
    service_work: {
      problem_cause: row.problem_cause,
      action_taken: row.action_taken,
      service_work_notes: row.service_work_notes,
      photo_path: row.photo_path,
    },
    spare_requests: spares,
    customer_feedback: feedback,
    history: audits,
    audit_events: audits,
    machine: (() => {
      const mch = row.machine_id ? db.prepare(`
        SELECT m.*, w.status as warranty_raw_status, w.start_date as warranty_start_date,
               w.end_date as warranty_end_date, w.source as warranty_source, w.terms as warranty_terms
        FROM machines m
        LEFT JOIN warranties w ON w.machine_id = m.id
        WHERE m.id = ?
      `).get(row.machine_id) : (row.machine_serial_number ? db.prepare(`
        SELECT m.*, w.status as warranty_raw_status, w.start_date as warranty_start_date,
               w.end_date as warranty_end_date, w.source as warranty_source, w.terms as warranty_terms
        FROM machines m
        LEFT JOIN warranties w ON w.machine_id = m.id
        WHERE m.serial_number = ?
      `).get(row.machine_serial_number) : null);
      if (!mch) return null;
      return {
        ...mch,
        warranty_status: mch.warranty_end_date
          ? (Date.now() <= mch.warranty_end_date ? 'Active' : 'Expired')
          : (mch.warranty_raw_status || 'Not Available')
      };
    })()
  });
});

// GET /:id/photo — serve uploaded service photo
router.get('/:id/photo', (req, res) => {
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row || !row.photo_path) return res.status(404).end();
  if (!complaintVisible(row, req.user)) return res.status(403).end();
  res.sendFile(uploadPaths.readPath('service-complaints', row.id, row.photo_path));
});

// PATCH /:id/reassign — reassign complaint
router.patch('/:id/reassign', requireTier(...SERVICE_MGMT_TIERS, 'support'), (req, res) => {
  // 21 Dec 2026 (owner decision): coordinators never assign an engineer, whatever rights they were given; the Service
  // Manager confirms every assignment.
  if (['support', 'amc_coordinator'].includes(req.user.tier)) return res.status(403).json({ error: 'The Service Manager assigns the engineer', code: 'SERVICE_MANAGER_ASSIGNS', module: 'service_assignment' });
  if (!checkModulePermission(req.user, 'service_assignment', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to reassign service complaints', module: 'service_assignment' });
  }
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Service complaint not found' });
  if (!complaintVisible(row, req.user)) return res.status(403).json({ error: 'This service complaint is outside your access scope' });

  const { owner_id } = req.body || {};
  const newOwner = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'staff' AND tier = 'service_engineer' AND is_active = 1").get(owner_id);
  if (!newOwner) return res.status(400).json({ error: 'owner_id must be an active Service Engineer' });
  if (req.user.role !== 'admin' && req.user.access_scope !== 'all_india' && SERVICE_MGMT_TIERS.includes(req.user.tier) && req.user.state && newOwner.state !== req.user.state) {
    return res.status(400).json({ error: 'owner_id must be a Service Engineer within your own state' });
  }

  const previousOwnerId = row.owner_id;
  // A finished ticket is reopened first (that keeps its history); an engineer on leave or with no free day is not chosen.
  if (['resolved', 'closed'].includes(row.status)) return res.status(409).json({ error: 'This ticket is finished. Reopen it before another engineer is assigned.', code: 'TICKET_FINISHED' });
  if (newOwner.id === previousOwnerId) return res.json(row);
  const onLeave = ops().leaveToday([Number(newOwner.id)]).get(Number(newOwner.id));
  if (onLeave) return res.status(409).json({ error: `${newOwner.name} is on leave until ${onLeave.end_date}`, code: 'ENGINEER_ON_LEAVE' });
  const now = Date.now();
  const keepVisit = row.status === 'visit_scheduled' && row.visit_scheduled_date && !visitsSvc().conflict(newOwner.id, row.visit_scheduled_date, row.id);
  if (row.status === 'visit_scheduled' && !keepVisit) {
    try { visitsSvc().cancel(req.user, row.id, { reason: `Given to ${newOwner.name}, who is not free on ${row.visit_scheduled_date}` }); } catch (e) { return refuse(res, e, 'move the visit'); }
  }
  const nextStatus = row.status === 'in_progress' ? 'in_progress' : keepVisit ? 'visit_scheduled' : 'assigned';
  policy().keepMissedBooking(row, 'engineer changed', now);
  db.prepare("UPDATE service_visits SET owner_id = ?, updated_at = ? WHERE service_complaint_id = ? AND COALESCE(status,'') NOT IN ('completed','cancelled')").run(newOwner.id, now, row.id);
  db.prepare("UPDATE service_complaints SET owner_id = ?, status = ?, assigned_at = ?, sla_started_at = ?, sla_due_at = ?, sla_breached_at = NULL, assignment_failure_reason = NULL, assignment_method = 'manual', updated_at = ? WHERE id = ?")
    .run(newOwner.id, nextStatus, now, now, slaDeadline(now, row.priority), now, row.id);
  markAssigned(newOwner.id);
  notifyServiceComplaintAssigned(row, newOwner.id);
  if (previousOwnerId) ops().ring([previousOwnerId], `unassigned:${row.id}`, `Ticket ${row.id} moved to another engineer`, String((req.body || {}).reason || '').slice(0, 240), row.lead_id);
  const reassignReason = String((req.body || {}).reason || '').trim().slice(0, 500) || null;
  try {
    ops().ensureSchema();
    db.prepare('INSERT INTO service_assignment_history (ticket_id, previous_owner_id, new_owner_id, method, reason, emergency, actor_id, created_at) VALUES (?,?,?,?,?,0,?,?)')
      .run(row.id, previousOwnerId || null, newOwner.id, 'manual', reassignReason, req.user.id, now);
  } catch (_) { /* history never blocks the assignment */ }
  audit(req.user.id, 'service_complaint_reassigned', 'service_complaint', row.id, {
    previous_owner_id: previousOwnerId, new_owner_id: newOwner.id, assignment_method: 'manual', reason: reassignReason,
  });
  res.json(db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(row.id));
});

// Missed deadlines. 20 Dec 2026 (owner decision): a missed deadline reminds and escalates; the engineer is never changed
// automatically. One sweep for the four deadlines: services/service-deadlines.js.
function runServiceComplaintSlaSweep() { return require('../services/service-deadlines').sweep().breached; }

module.exports = router;
module.exports.createComplaintRecord = createComplaintRecord;
module.exports.runServiceComplaintSlaSweep = runServiceComplaintSlaSweep;
module.exports.complaintVisible = complaintVisible;
module.exports.complaintMutable = complaintMutable;
