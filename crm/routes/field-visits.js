'use strict';
/**
 * CRM field visits: schedule, start (GPS + photo), end, cancel and photos. Served at /api/hrms/visits... so the
 * existing app and links keep working (moved out of routes/hrms.js on 29 Oct 2026 when HRMS moved to its own
 * application; logic unchanged apart from no longer refreshing the HR performance scorecard).
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../db');
const customerRequirement = require('../services/customer-requirement');
const { requireAuth } = require('../middleware/auth');
const { isLeadVisible, upsertFollowUpTask } = require('./leads');
const { parseKolkataDateTime, getTodayKolkataISO } = require('../services/hrms-geo');
const { audit } = require('./audit-log');
const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.UPLOAD_ROOT;
const { isSuperAdmin, isManagerOrAdmin, validateBranchQueryParam, buildUserBranchSqlPredicate, canAccessEmployee } = require('./staff-scope');

const router = express.Router();
router.use(requireAuth);

function formatVisitTimeKolkata(epochMsOrStr) {
  if (!epochMsOrStr) return null;
  if (typeof epochMsOrStr === 'string' && /^\d{1,2}:\d{2}/.test(epochMsOrStr.trim())) {
    return epochMsOrStr.trim();
  }
  const num = Number(epochMsOrStr);
  const d = !isNaN(num) && num > 1000000000 ? new Date(num) : new Date(epochMsOrStr);
  if (isNaN(d.getTime())) return String(epochMsOrStr);
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d).toUpperCase();
  } catch (_) {
    return null;
  }
}

function enrichVisitRecord(v) {
  if (!v) return null;
  const custName = v.customer_name || v.lead_name || (v.item && !['Customer Visit', 'Service Call'].includes(v.item) ? v.item : null) || 'Customer Site';
  return {
    ...v,
    customer_name: custName,
    visit_started_ist: formatVisitTimeKolkata(v.visit_started_at),
    check_out_ist: formatVisitTimeKolkata(v.check_out_at),
    timezone: 'Asia/Kolkata'
  };
}

// 3. Field Visits — List (Scoped to employee, branch, or company-wide)
router.get('/visits', requireAuth, (req, res) => {
  try {
    const branchValidation = validateBranchQueryParam(req);
    if (!branchValidation.allowed) {
      return res.status(403).json({ error: branchValidation.error });
    }

    const isSA = isSuperAdmin(req.user);
    const isBH = req.user.role === 'branch_head' || req.user.tier === 'branch_head';
    const { status, date, limit } = req.query;

    let query = `
      SELECT v.*, u.name as engineer_name, u.tier as engineer_tier, u.branch as engineer_branch, u.branch_id as engineer_branch_id,
             l.name as customer_name, l.phone as customer_phone, l.company as customer_company, l.city as customer_city
      FROM service_visits v
      LEFT JOIN users u ON u.id = v.owner_id
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE 1=1
    `;
    const params = [];

    // Role Scoping:
    // Individual contributors: own visits ONLY
    if (!isSA && !isBH) {
      query += ` AND v.owner_id = ?`;
      params.push(req.user.id);
    } else if (isBH && !isSA) {
      // Branch Head: own branch team visits only (including legacy null-branch_id fallback)
      const pred = buildUserBranchSqlPredicate(req.user, 'u', {
        branchId: branchValidation.effectiveBranchId,
        branchName: branchValidation.effectiveBranchName
      });
      query += ` AND ${pred.sql}`;
      params.push(...pred.params);
    } else if (isSA && (branchValidation.effectiveBranchId || branchValidation.effectiveBranchName)) {
      const pred = buildUserBranchSqlPredicate(req.user, 'u', {
        branchId: branchValidation.effectiveBranchId,
        branchName: branchValidation.effectiveBranchName
      });
      query += ` AND ${pred.sql}`;
      params.push(...pred.params);
    }

    // Specific user filter
    if (req.query.user_id) {
      const requestedUid = parseInt(req.query.user_id, 10);
      if (Number.isNaN(requestedUid)) {
        return res.status(400).json({ error: 'Invalid user_id parameter' });
      }
      if (isSA) {
        query += ` AND v.owner_id = ?`;
        params.push(requestedUid);
      } else if (isBH) {
        if (!canAccessEmployee(req.user, requestedUid)) {
          return res.status(403).json({ error: 'Cannot view visits outside your branch' });
        }
        query += ` AND v.owner_id = ?`;
        params.push(requestedUid);
      } else if (requestedUid !== req.user.id) {
        return res.status(403).json({ error: "Cannot view another engineer's field visits" });
      }
    }

    if (status) {
      query += ` AND v.status = ?`;
      params.push(status);
    }
    if (date) {
      query += ` AND v.scheduled_date = ?`;
      params.push(date);
    }

    query += ` ORDER BY v.scheduled_date DESC, v.id DESC LIMIT ?`;
    params.push(Math.min(100, Math.max(1, parseInt(limit, 10) || 50)));

    const visits = db.prepare(query).all(...params).map(enrichVisitRecord);
    res.json({ success: true, count: visits.length, visits });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Field Visits — Active In-Progress Visit
router.get('/visits/active', requireAuth, (req, res) => {
  try {
    const active = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone, l.company as customer_company, l.city as customer_city
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.owner_id = ? AND v.status = 'in_progress'
      ORDER BY v.visit_started_at DESC LIMIT 1
    `).get(req.user.id);

    const enriched = enrichVisitRecord(active);
    res.json({ success: true, visit: enriched, active_visit: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sales Engineer arrival/departure OTP: the customer and assigned engineer receive distinct codes.
router.post('/visits/:id/otp', requireAuth, async (req, res) => {
  try {
    const phase = String(req.body?.phase || '');
    const visit = db.prepare(`SELECT v.*, l.name AS customer_name, l.phone AS customer_phone
      FROM service_visits v LEFT JOIN leads l ON l.id=v.lead_id WHERE v.id=?`).get(req.params.id);
    if (!visit) return res.status(404).json({ error: 'Visit not found' });
    if (visit.owner_id !== req.user.id || req.user.tier !== 'sales_engineer' || visit.visit_type !== 'sales_field') {
      return res.status(403).json({ error: 'Only the assigned Sales Engineer can request customer visit verification.' });
    }
    if (phase === 'check_in' && visit.status !== 'scheduled') return res.status(409).json({ error: 'Only a scheduled visit can request arrival codes.' });
    if (phase === 'check_out' && (visit.status !== 'in_progress' || !visit.check_in_verified_at)) return res.status(409).json({ error: 'Verify arrival before requesting departure codes.' });
    const engineer = db.prepare('SELECT id, business_mobile_number FROM users WHERE id=? AND is_active=1').get(req.user.id);
    if (!engineer) return res.status(403).json({ error: 'Your employee account is inactive.' });
    const r = await require('../services/field-visit-otp').request({ visit, user: engineer, phase });
    return res.status(r.status).json(r.body);
  } catch (err) {
    return res.status(500).json({ error: 'Could not request visit verification codes. Try again or ask the CRM administrator.', code: 'VISIT_OTP_REQUEST_FAILED' });
  }
});

// 5. Field Visits — Create / Schedule Visit
router.post('/visits', requireAuth, (req, res) => {
  try {
    const { lead_id, customer_name, scheduled_date, purpose, item, visit_type, notes } = req.body;
    const today = getTodayKolkataISO();
    const visitDate = scheduled_date || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(visitDate))) {
      return res.status(400).json({ error: 'scheduled_date must be a valid YYYY-MM-DD date' });
    }
    const dateCheck = new Date(`${visitDate}T00:00:00.000Z`);
    if (!Number.isFinite(dateCheck.getTime()) || dateCheck.toISOString().slice(0, 10) !== visitDate) {
      return res.status(400).json({ error: 'scheduled_date must be a valid YYYY-MM-DD date' });
    }

    // Default visit type based on role
    const defaultType = (req.user.tier === 'sales_engineer') ? 'sales_field' : 'service';
    const rawType = visit_type || defaultType;
    const type = String(rawType).trim().toLowerCase() === 'sales' ? 'sales_field' : String(rawType).trim().toLowerCase();
    if (!['sales_field', 'service'].includes(type)) {
      return res.status(400).json({ error: 'visit_type must be sales_field or service' });
    }
    if (req.user.tier === 'sales_engineer' && type !== 'sales_field') {
      return res.status(403).json({ error: 'Sales Engineers may only schedule sales field visits' });
    }

    let resolvedLeadId = lead_id || null;
    let resolvedCustomerName = customer_name ? String(customer_name).trim() : null;
    if (resolvedLeadId) {
      const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(resolvedLeadId);
      if (!lead) return res.status(404).json({ error: 'Lead/Customer not found' });
      if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'Lead/Customer is outside your access scope' });
      if (req.user.tier === 'sales_engineer' && type === 'sales_field' && !customerRequirement.hasCustomerRequirement(lead.id)) return res.status(409).json({ error: 'Record the customer’s technical requirement before booking a field visit.' });
      if (!resolvedCustomerName) resolvedCustomerName = lead.name;
    } else if (resolvedCustomerName) {
      const matchedLead = db.prepare('SELECT * FROM leads WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) OR LOWER(TRIM(company)) = LOWER(TRIM(?)) LIMIT 1')
        .get(resolvedCustomerName, resolvedCustomerName);
      if (matchedLead) {
        if (!isLeadVisible(matchedLead, req.user)) return res.status(403).json({ error: 'Matched Lead/Customer is outside your access scope' });
        resolvedLeadId = matchedLead.id;
      }
    }

    const finalItem = item || resolvedCustomerName || (type === 'sales_field' ? 'Customer Visit' : 'Service Call');
    const finalPurpose = purpose || (type === 'sales_field' ? 'Sales / Client Discussion' : 'Machine Maintenance / Breakdown');
    const now = Date.now();

    // Serialize duplicate check and insert so concurrent retries cannot create two visits.
    const createVisit = db.transaction(() => {
    const recentDup = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.owner_id = ?
        AND v.scheduled_date = ?
        AND COALESCE(v.lead_id, '') = COALESCE(?, '')
        AND LOWER(TRIM(COALESCE(v.item, ''))) = LOWER(TRIM(?))
        AND LOWER(TRIM(COALESCE(v.purpose, ''))) = LOWER(TRIM(?))
        AND v.created_at >= ?
      ORDER BY v.created_at DESC LIMIT 1
    `).get(req.user.id, visitDate, resolvedLeadId || '', finalItem, finalPurpose, now - 30000);

    if (recentDup) return { duplicate: true, visit: recentDup };

    const visitId = db.nextSequentialId('service_visits', 'SV-');

    db.prepare(`
      INSERT INTO service_visits (
        id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose,
        diagnosis_notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?)
    `).run(
      visitId,
      resolvedLeadId,
      finalItem,
      visitDate,
      req.user.id,
      type,
      finalPurpose,
      notes || null,
      now,
      now
    );

    audit(req.user.id, 'create_field_visit', 'service_visits', visitId, `Scheduled ${type} visit for ${visitDate}`);
    // E-mail the engineer the visit with a calendar entry (20 Nov 2026); reminders follow the day before and on the day.
    require('../services/visit-reminders').notifyEngineerBooked(visitId, { actorId: req.user.id }).catch((e) => console.warn('[visit] engineer booking e-mail failed:', e.message));

    const created = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.id = ?
    `).get(visitId);

    return { duplicate: false, visit: created };
    }).immediate();

    // Visit confirmation to the customer (owner, 3 Nov 2026); a repeated booking of the same visit sends nothing.
    const v = createVisit.visit;
    const tp = require('../services/customer-touchpoints');
    const customerMessage = !createVisit.duplicate && v && v.lead_id
      ? tp.notifyCustomer('visit_booked', { leadId: v.lead_id, entityType: 'visit', entityId: v.id, visit_date: tp.day(v.scheduled_date),
        purpose: v.purpose ? String(v.purpose).toLowerCase() : 'the visit', userId: req.user.id })
      : null;
    return res.status(createVisit.duplicate ? 200 : 201).json({
      success: true,
      ...(createVisit.duplicate ? { deduplicated: true } : {}),
      visit: enrichVisitRecord(createVisit.visit),
      customer_message: customerMessage,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit an unstarted field visit in place; lead/customer identity is immutable here.
router.patch('/visits/:id', requireAuth, (req, res) => {
  try {
    const current = db.prepare(`SELECT v.*, l.name AS customer_name, l.phone AS customer_phone
      FROM service_visits v LEFT JOIN leads l ON l.id=v.lead_id WHERE v.id=?`).get(req.params.id);
    if (!current) return res.status(404).json({ error: 'Visit not found' });
    if (current.owner_id !== req.user.id && !isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Cannot edit a visit assigned to another engineer' });
    }
    if (current.lead_id) {
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(current.lead_id);
      if (!lead) return res.status(409).json({ error: 'Linked CRM lead no longer exists' });
      if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'Linked CRM lead is outside your access scope' });
    }
    if (!['scheduled', 'upcoming', 'due', 'overdue', 'rescheduled'].includes(String(current.status).toLowerCase())) {
      return res.status(409).json({ error: `Cannot edit a visit in status '${current.status}'` });
    }

    const body = req.body || {};
    const scheduledDate = body.scheduled_date === undefined ? current.scheduled_date : String(body.scheduled_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return res.status(400).json({ error: 'scheduled_date must be a valid YYYY-MM-DD date' });
    const dateCheck = new Date(`${scheduledDate}T00:00:00.000Z`);
    if (!Number.isFinite(dateCheck.getTime()) || dateCheck.toISOString().slice(0, 10) !== scheduledDate) {
      return res.status(400).json({ error: 'scheduled_date must be a valid YYYY-MM-DD date' });
    }

    let visitType = current.visit_type || 'service';
    if (body.visit_type !== undefined) {
      const requestedType = String(body.visit_type).trim().toLowerCase();
      visitType = requestedType === 'sales' ? 'sales_field' : requestedType;
      if (!['sales_field', 'service'].includes(visitType)) return res.status(400).json({ error: 'visit_type must be sales_field or service' });
      if (req.user.tier === 'sales_engineer' && visitType !== 'sales_field') return res.status(403).json({ error: 'Sales Engineers may only schedule sales field visits' });
    }
    const purpose = body.purpose === undefined ? current.purpose : String(body.purpose || '').trim();
    const item = body.item === undefined ? current.item : String(body.item || '').trim();
    if (!purpose || purpose.length > 500) return res.status(400).json({ error: 'purpose is required and must not exceed 500 characters' });
    if (!item || item.length > 200) return res.status(400).json({ error: 'item is required and must not exceed 200 characters' });

    const now = Date.now();
    const update = db.transaction(() => {
      const latest = db.prepare('SELECT * FROM service_visits WHERE id=?').get(current.id);
      if (!latest) return { missing: true };
      if (!['scheduled', 'upcoming', 'due', 'overdue', 'rescheduled'].includes(String(latest.status).toLowerCase())) return { conflict: latest.status };
      const changed = latest.scheduled_date !== scheduledDate || latest.visit_type !== visitType || latest.purpose !== purpose || latest.item !== item;
      if (!changed) return { unchanged: true, visit: latest };
      let history = [];
      try { history = JSON.parse(latest.history || '[]'); if (!Array.isArray(history)) history = []; } catch (_) { history = []; }
      history.push({ event: 'edited', at: now, by: req.user.id, from: { scheduled_date: latest.scheduled_date, visit_type: latest.visit_type, purpose: latest.purpose, item: latest.item }, to: { scheduled_date: scheduledDate, visit_type: visitType, purpose, item } });
      const result = db.prepare(`UPDATE service_visits SET scheduled_date=?, visit_type=?, purpose=?, item=?, history=?, updated_at=?
        WHERE id=? AND status IN ('scheduled','upcoming','due','overdue','rescheduled')`)
        .run(scheduledDate, visitType, purpose, item, JSON.stringify(history), now, current.id);
      if (result.changes !== 1) return { conflict: latest.status };
      audit(req.user.id, 'edit_field_visit', 'service_visits', current.id, `Updated field visit ${current.id}`);
      return { visit: db.prepare(`SELECT v.*, l.name AS customer_name, l.phone AS customer_phone FROM service_visits v LEFT JOIN leads l ON l.id=v.lead_id WHERE v.id=?`).get(current.id) };
    }).immediate();
    if (update.missing) return res.status(404).json({ error: 'Visit not found' });
    if (update.conflict) return res.status(409).json({ error: `Cannot edit a visit in status '${update.conflict}'` });
    res.json({ success: true, unchanged: !!update.unchanged, visit: enrichVisitRecord(update.visit) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cancel an unstarted visit, preserving the event in the existing JSON history column.
router.post('/visits/:id/cancel', requireAuth, (req, res) => {
  try {
    const current = db.prepare('SELECT * FROM service_visits WHERE id=?').get(req.params.id);
    if (!current) return res.status(404).json({ error: 'Visit not found' });
    if (current.owner_id !== req.user.id && !isSuperAdmin(req.user)) return res.status(403).json({ error: 'Cannot cancel a visit assigned to another engineer' });
    if (current.lead_id) {
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(current.lead_id);
      if (!lead) return res.status(409).json({ error: 'Linked CRM lead no longer exists' });
      if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'Linked CRM lead is outside your access scope' });
    }
    if (current.status === 'cancelled') return res.json({ success: true, already_cancelled: true, visit: enrichVisitRecord(current) });
    if (!['scheduled', 'upcoming', 'due', 'overdue', 'rescheduled'].includes(String(current.status).toLowerCase())) {
      return res.status(409).json({ error: `Cannot cancel a visit in status '${current.status}'` });
    }
    const reason = String((req.body || {}).reason || '').trim();
    if (reason.length > 500) return res.status(400).json({ error: 'Cancellation reason cannot exceed 500 characters' });
    const now = Date.now();
    const cancel = db.transaction(() => {
      const latest = db.prepare('SELECT * FROM service_visits WHERE id=?').get(current.id);
      if (!latest) return { missing: true };
      if (latest.status === 'cancelled') return { already_cancelled: true, visit: latest };
      if (!['scheduled', 'upcoming', 'due', 'overdue', 'rescheduled'].includes(String(latest.status).toLowerCase())) return { conflict: latest.status };
      let history = [];
      try { history = JSON.parse(latest.history || '[]'); if (!Array.isArray(history)) history = []; } catch (_) { history = []; }
      history.push({ event: 'cancelled', at: now, by: req.user.id, reason: reason || null, previous_status: latest.status });
      const result = db.prepare(`UPDATE service_visits SET status='cancelled', history=?, updated_at=?
        WHERE id=? AND status IN ('scheduled','upcoming','due','overdue','rescheduled')`).run(JSON.stringify(history), now, current.id);
      if (result.changes !== 1) return { conflict: latest.status };
      audit(req.user.id, 'cancel_field_visit', 'service_visits', current.id, `Cancelled field visit ${current.id}${reason ? `: ${reason}` : ''}`);
      return { visit: db.prepare('SELECT * FROM service_visits WHERE id=?').get(current.id) };
    }).immediate();
    if (cancel.missing) return res.status(404).json({ error: 'Visit not found' });
    if (cancel.conflict) return res.status(409).json({ error: `Cannot cancel a visit in status '${cancel.conflict}'` });
    res.json({ success: true, already_cancelled: !!cancel.already_cancelled, visit: enrichVisitRecord(cancel.visit) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Field Visits — Start Visit (GPS + optional photo + note)
// ---- Field-visit photos (SP-07) -------------------------------------------------------------
// Photos are uploaded as files (multipart field "photo"); the server picks the file name and the
// folder (uploads/visits/<visitId>/). A photo_path sent in the request body is never trusted.
const VISIT_PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const visitPhotoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, 'visits', String(req.params.id).replace(/[^A-Za-z0-9_-]/g, '_'));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, `${req.path.endsWith('/end') ? 'completion' : 'start'}-${Date.now()}-${require('crypto').randomBytes(6).toString('hex')}${VISIT_PHOTO_TYPES[file.mimetype]}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (VISIT_PHOTO_TYPES[file.mimetype] ? cb(null, true) : cb(new Error('Only JPEG, PNG or WebP photos are allowed'))),
});
function acceptVisitPhoto(req, res, next) {
  visitPhotoUpload.single('photo')(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next()));
}
let completionPhotoColumnReady = false;
function ensureCompletionPhotoColumn() {
  if (completionPhotoColumnReady) return;
  const cols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
  // Additive, nullable: the photo taken when the visit is completed.
  if (!cols.includes('completion_photo_path')) db.exec('ALTER TABLE service_visits ADD COLUMN completion_photo_path TEXT');
  completionPhotoColumnReady = true;
}
// Same visibility as GET /visits: Super Admin all, Branch Head own branch team, others own visits.
function canViewVisit(user, visitId) {
  if (isSuperAdmin(user)) return true;
  const v = db.prepare('SELECT owner_id FROM service_visits WHERE id = ?').get(visitId);
  if (!v) return false;
  if (v.owner_id === user.id) return true;
  const isBH = user.role === 'branch_head' || user.tier === 'branch_head';
  if (!isBH) return false;
  const pred = buildUserBranchSqlPredicate(user, 'u', {});
  return !!db.prepare(`SELECT 1 FROM service_visits v LEFT JOIN users u ON u.id = v.owner_id WHERE v.id = ? AND ${pred.sql}`).get(visitId, ...pred.params);
}

router.get('/visits/:id/photo', requireAuth, (req, res) => {
  const kind = req.query.kind === 'completion' ? 'completion' : 'start';
  if (!canViewVisit(req.user, req.params.id)) return res.status(404).json({ error: 'Visit photo not found' });
  ensureCompletionPhotoColumn();
  const v = db.prepare('SELECT id, photo_path, completion_photo_path FROM service_visits WHERE id = ?').get(req.params.id);
  const name = v && (kind === 'completion' ? v.completion_photo_path : v.photo_path);
  // Only server-generated names in this visit's folder are served (older client-supplied strings are not).
  if (!name || !/^(start|completion)-\d+-[a-f0-9]{12}\.(jpg|png|webp)$/.test(name)) return res.status(404).json({ error: 'Visit photo not found' });
  const dir = path.resolve(UPLOAD_ROOT, 'visits', String(v.id).replace(/[^A-Za-z0-9_-]/g, '_'));
  if (path.dirname(path.resolve(dir, name)) !== dir) return res.status(404).json({ error: 'Visit photo not found' });
  const file = path.resolve(uploadPaths.readPath('visits', path.basename(dir), name));
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Visit photo not found' });
  res.sendFile(file);
});

router.post('/visits/:id/start', requireAuth, acceptVisitPhoto, (req, res) => {
  try {
    const v = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.id = ?
    `).get(req.params.id);
    if (!v) return res.status(404).json({ error: 'Visit not found' });

    // IDOR Check: Only assigned owner or Super Admin
    if (v.owner_id !== req.user.id && !isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Cannot start a visit assigned to another engineer' });
    }

    if (v.status === 'completed') {
      return res.status(409).json({ error: 'Visit is already completed' });
    }
    if (v.status === 'cancelled') {
      return res.status(409).json({ error: 'Cannot start a cancelled visit' });
    }
    if (v.status === 'in_progress' && v.visit_started_at) {
      return res.json({ success: true, already_started: true, status: 'in_progress', visit: enrichVisitRecord(v) });
    }

    const body = req.body || {};
    let verifiedAt = null;
    const rawLat = body.gps_lat !== undefined ? body.gps_lat : body.lat;
    const rawLng = body.gps_lng !== undefined ? body.gps_lng : body.lng;
    const { notes } = body;
    const photo_path = req.file ? req.file.filename : null; // never a client-supplied path
    let lat = null, lng = null;
    if (rawLat !== undefined && rawLat !== null && rawLat !== '') {
      lat = parseFloat(rawLat);
      if (isNaN(lat) || lat < -90 || lat > 90) return res.status(400).json({ error: 'Invalid latitude' });
    }
    if (rawLng !== undefined && rawLng !== null && rawLng !== '') {
      lng = parseFloat(rawLng);
      if (isNaN(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: 'Invalid longitude' });
    }

    // Batch 1 (11 Dec 2026): arrival codes are used and the visit started in one transaction, so a failed start does not
    // spend the codes.
    const startVisit = db.transaction(() => {
    if (req.user.tier === 'sales_engineer' && v.visit_type === 'sales_field') {
      const verified = require('../services/field-visit-otp').verify({
        visitId: v.id, userId: req.user.id, phase: 'check_in', challengeId: body.otp_challenge_id,
        customerCode: body.customer_otp, engineerCode: body.engineer_otp,
      });
      if (verified.error) return { otpError: verified };
      verifiedAt = verified.verified_at;
    }

    const now = verifiedAt || Date.now();
    db.prepare(`
      UPDATE service_visits SET
        status = 'in_progress',
        visit_started_at = COALESCE(visit_started_at, ?),
        check_in_verified_at = COALESCE(check_in_verified_at, ?),
        gps_lat = COALESCE(?, gps_lat),
        gps_lng = COALESCE(?, gps_lng),
        photo_path = COALESCE(?, photo_path),
        diagnosis_notes = COALESCE(?, diagnosis_notes),
        updated_at = ?
      WHERE id = ?
    `).run(now, verifiedAt, lat, lng, photo_path || null, notes || null, Date.now(), v.id);

    audit(req.user.id, 'start_field_visit', 'service_visits', v.id, `Started field visit ${v.id}`);
    return {};
    }).immediate();
    if (startVisit.otpError) return res.status(startVisit.otpError.locked ? 429 : 400).json({ error: startVisit.otpError.error, code: 'VISIT_OTP_INVALID' });

    const updated = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.id = ?
    `).get(v.id);
    res.json({ success: true, status: 'in_progress', visit: enrichVisitRecord(updated) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Field Visits — End Visit (GPS + notes)
router.post('/visits/:id/end', requireAuth, acceptVisitPhoto, (req, res) => {
  try {
    const v = db.prepare(`
      SELECT v.*, l.name as customer_name, l.phone as customer_phone
      FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.id = ?
    `).get(req.params.id);
    if (!v) return res.status(404).json({ error: 'Visit not found' });

    // IDOR Check: Only assigned owner or Super Admin
    if (v.owner_id !== req.user.id && !isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Cannot end a visit assigned to another engineer' });
    }

    if (v.status === 'completed') {
      return res.json({ success: true, already_completed: true, status: 'completed', visit: enrichVisitRecord(v) });
    }

    if (v.status !== 'in_progress') {
      return res.status(409).json({ error: `Cannot end a visit in status '${v.status}' (must be 'in_progress')` });
    }

    const body = req.body || {};
    const rawLat = body.gps_lat !== undefined ? body.gps_lat : body.lat;
    const rawLng = body.gps_lng !== undefined ? body.gps_lng : body.lng;
    const { notes, summary_notes, action_taken } = body;
    let verifiedAt = null;
    let lat = null, lng = null;
    if (rawLat !== undefined && rawLat !== null && rawLat !== '') {
      lat = parseFloat(rawLat);
      if (isNaN(lat) || lat < -90 || lat > 90) return res.status(400).json({ error: 'Invalid latitude' });
    }
    if (rawLng !== undefined && rawLng !== null && rawLng !== '') {
      lng = parseFloat(rawLng);
      if (isNaN(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: 'Invalid longitude' });
    }

    const now = Date.now();
    const cleanNotes = summary_notes || notes || action_taken || null;
    const hasNextFollowUp = body.next_followup_at !== undefined || body.next_followup_date !== undefined;
    if (!hasNextFollowUp && (body.next_followup_time !== undefined || body.next_followup_notes !== undefined)) {
      return res.status(400).json({ error: 'A next follow-up date is required when time or follow-up notes are provided' });
    }
    if (body.next_followup_notes !== undefined && String(body.next_followup_notes || '').trim().length > 500) {
      return res.status(400).json({ error: 'Follow-up notes cannot exceed 500 characters' });
    }
    let nextFollowUpAt = null;
    if (hasNextFollowUp) {
      if (!v.lead_id) return res.status(400).json({ error: 'A linked CRM lead is required to schedule a follow-up' });
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(v.lead_id);
      if (!lead) return res.status(404).json({ error: 'Linked CRM lead was not found' });
      if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'Linked CRM lead is outside your access scope' });
      if (body.next_followup_date !== undefined) {
        nextFollowUpAt = parseKolkataDateTime(String(body.next_followup_date), String(body.next_followup_time || '09:00'));
      } else if (typeof body.next_followup_at === 'number') {
        nextFollowUpAt = body.next_followup_at;
      } else {
        const rawFollowUp = String(body.next_followup_at || '').trim();
        const localDateTime = rawFollowUp.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})$/);
        nextFollowUpAt = localDateTime
          ? parseKolkataDateTime(localDateTime[1], localDateTime[2])
          : Date.parse(rawFollowUp);
      }
      if (!Number.isFinite(nextFollowUpAt) || nextFollowUpAt <= now) {
        return res.status(400).json({ error: 'next_followup_at must be a valid future date and time' });
      }
    }

    const needsOtp = req.user.tier === 'sales_engineer' && v.visit_type === 'sales_field';
    if (needsOtp && !v.check_in_verified_at) return res.status(409).json({ error: 'This visit has no verified arrival time. Ask the CRM administrator to review it before completing.' });
    let checkOutAt = Math.max(now, Number(v.visit_started_at || 0));
    let otpDurationMs = null;

    ensureCompletionPhotoColumn();
    // Batch 1 (11 Dec 2026): the departure codes are checked inside the completion transaction. Before, they were marked
    // used first, so a failed save (e.g. the follow-up task) left the visit open with spent codes and the engineer had to
    // request and wait for new ones. Now a failed completion rolls the code use back too; the same codes can be retried
    // until they expire. A wrong code still counts as an attempt (returned, not thrown, so that update is kept), and
    // codes used for a successful completion can never be used again.
    const completeVisit = db.transaction(() => {
      const current = db.prepare('SELECT * FROM service_visits WHERE id=?').get(v.id);
      if (!current) return { missing: true };
      if (current.status === 'completed') return { already_completed: true, visit: current };
      if (current.status !== 'in_progress') return { conflict: current.status };
      if (needsOtp) {
        const verified = require('../services/field-visit-otp').verify({
          visitId: v.id, userId: req.user.id, phase: 'check_out', challengeId: body.otp_challenge_id,
          customerCode: body.customer_otp, engineerCode: body.engineer_otp,
        });
        if (verified.error) return { otpError: verified };
        verifiedAt = verified.verified_at;
        checkOutAt = Math.max(verifiedAt, Number(v.visit_started_at || 0));
        otpDurationMs = checkOutAt - Number(v.check_in_verified_at);
      }

      db.prepare(`
      UPDATE service_visits SET
        status = 'completed',
        check_out_at = ?,
        check_out_verified_at = COALESCE(?, check_out_verified_at),
        otp_time_ms = COALESCE(?, otp_time_ms),
        check_out_lat = COALESCE(?, check_out_lat),
        check_out_lng = COALESCE(?, check_out_lng),
        service_work_notes = COALESCE(?, service_work_notes),
        summary_notes = COALESCE(?, summary_notes),
        action_taken = COALESCE(?, action_taken),
        completion_photo_path = COALESCE(?, completion_photo_path),
        updated_at = ?
      WHERE id = ?
      `).run(checkOutAt, verifiedAt, otpDurationMs, lat, lng, cleanNotes, cleanNotes, action_taken || null, req.file ? req.file.filename : null, now, v.id);

    // Reconcile HRMS completed visit into CRM lead_actions timeline when linked to a lead
    // Deduplicate by visit ID so distinct visits on the same day remain distinct activities.
    if (v.lead_id && v.owner_id) {
      const marker = `[HRMS Visit: ${v.id}]`;
      const alreadySynced = db.prepare("SELECT 1 FROM lead_actions WHERE lead_id=? AND user_id=? AND type='visit' AND instr(COALESCE(notes,''),?)>0 LIMIT 1")
        .get(v.lead_id, v.owner_id, marker);
      if (!alreadySynced) {
          const syncNote = `${cleanNotes || `Completed field visit (${v.purpose || v.item || 'Client Visit'})`} ${marker}`;
          db.prepare(`
            INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at)
            VALUES (?, ?, 'visit', ?, ?)
          `).run(v.lead_id, v.owner_id, syncNote, checkOutAt);
          db.prepare('UPDATE leads SET first_contacted_at=COALESCE(first_contacted_at,?) WHERE id=?')
            .run(checkOutAt, v.lead_id);
          require('../services/lead-first-contact-sla').markValidContact(v.lead_id, checkOutAt);
      }
    }

    if (nextFollowUpAt) {
      const lead = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(v.lead_id);
      const followUpNotes = String(body.next_followup_notes || '').trim();
      const followUpLabel = followUpNotes ? `Customer visit ${v.id}: ${followUpNotes}` : `Customer visit ${v.id}`;
      const taskId = upsertFollowUpTask(v.lead_id, lead.owner_id || v.owner_id, nextFollowUpAt, followUpLabel, 'Follow-up Call');
      if (!taskId) throw new Error('Could not assign a CRM follow-up for the completed visit');
    }

    audit(req.user.id, 'complete_field_visit', 'service_visits', v.id, `Completed field visit ${v.id}`);
    return {
      already_completed: false,
      visit: db.prepare(`SELECT v.*, l.name AS customer_name, l.phone AS customer_phone FROM service_visits v LEFT JOIN leads l ON l.id=v.lead_id WHERE v.id=?`).get(v.id),
    };
    }).immediate();

    if (completeVisit.otpError) return res.status(completeVisit.otpError.locked ? 429 : 400).json({ error: completeVisit.otpError.error, code: 'VISIT_OTP_INVALID' });
    if (completeVisit.missing) return res.status(404).json({ error: 'Visit not found' });
    if (completeVisit.conflict) return res.status(409).json({ error: `Cannot end a visit in status '${completeVisit.conflict}'` });
    if (completeVisit.already_completed) return res.json({ success: true, already_completed: true, status: 'completed', visit: enrichVisitRecord(completeVisit.visit) });

    // Monthly HR scorecards are now computed by the HRMS application (technopac-hrms), not here.

    res.json({ success: true, status: 'completed', visit: enrichVisitRecord(completeVisit.visit), follow_up_scheduled: !!nextFollowUpAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
