const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { userPredicate } = require('./branch-scope');
const { MANAGEMENT_TIERS, WORKFORCE_HUB_TIERS: SHARED_WORKFORCE_HUB_TIERS } = require('./leads');
const { getBreakConfig } = require('./settings');
const { validateGeofence, isLateInKolkata, getTodayKolkataISO, isValidCoordinates } = require('../services/hrms-geo');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);
// Super Admin audit G1 (doc 4, 9): "HR and attendance" follows the editable permission matrix. View rights gate every
// route here, so removing "V" for a role in Setup takes effect without code changes. Every role these routes
// already allowed holds "V" by default; writes keep their own, more specific rules.
router.use(requireModulePermission('hr_attendance', 'V'));
// attendance.checkout_method (4 Nov 2026): additive column, created on first use.
router.use((_req, _res, next) => { try { require('../services/attendance-day').ensureColumns(); } catch (_) {} next(); });

// Tiers allowed to read the company-wide live roster. Shared with routes/dealers.js, which
// guards its staff directory with the same list. Mirrors WORKFORCE_HUB_TIERS in
// public/js/app.js, which hides #execWorkforceHub for everyone outside this list — the
// client-side hide and this server-side check are two halves of the same rule.
const WORKFORCE_HUB_TIERS = SHARED_WORKFORCE_HUB_TIERS;

const VALID_BREAK_TYPES = ['Lunch', 'Lunch Break', 'Tea Break', 'In Meeting', 'Personal', 'Other'];

function todayISO() {
  return getTodayKolkataISO();
}

// Haversine distance in km — used only to flag a check-in as within/outside the branch
// radius, never to reject it (field staff legitimately check in away from the office).
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function withGeofence(row, branchId = null, branchName = null) {
  if (row.check_in_lat == null || row.check_in_lng == null) {
    return { ...row, within_geofence: null, distance_km: null };
  }
  let gf = null;
  if (branchId) {
    gf = db.prepare('SELECT * FROM geofences WHERE branch_id = ?').get(branchId);
  }
  if (!gf && branchName) {
    gf = db.prepare('SELECT * FROM geofences WHERE branch_name = ?').get(branchName);
  }
  if (!gf || gf.lat == null || gf.lng == null) {
    return { ...row, within_geofence: null, distance_km: null };
  }
  const km = distanceKm(row.check_in_lat, row.check_in_lng, gf.lat, gf.lng);
  const radiusKm = (Number(gf.radius_m) || 200) / 1000; // B-5: 200 m default (15 Oct 2026)
  return { ...row, within_geofence: km <= radiusKm, distance_km: +km.toFixed(2) };
}

function formatTimeKolkata(epochMs) {
  if (!epochMs) return null;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(new Date(Number(epochMs))).toUpperCase();
  } catch (_) {
    return null;
  }
}

// Hours of a day (4 Nov 2026, services/attendance-day.js): first check-in to last check-out minus breaks and time
// signed out; an open day counts up to now ("so far"). The older calculation below is kept for reference only.
function computeNetWorkDuration(row) {
  return require('../services/attendance-day').workedTime(row);
}
function computeNetWorkDurationClosedOnly(row) {
  if (!row || !row.check_in_at) return { minutes: 0, label: '—' };
  const end = row.check_out_at ? Number(row.check_out_at) : null;
  if (!end || end < Number(row.check_in_at)) return { minutes: 0, label: '—' };
  let breakMs = 0;
  try {
    const breaks = JSON.parse(row.breaks || '[]');
    for (const b of breaks) {
      if (b.start && b.end && b.end > b.start) breakMs += (b.end - b.start);
    }
  } catch (_) {}
  const netMs = Math.max(0, end - Number(row.check_in_at) - breakMs);
  const totalMins = Math.round(netMs / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return {
    minutes: totalMins,
    label: `${hrs}h ${String(mins).padStart(2, '0')}m`
  };
}

function withUserName(row) {
  const u = db.prepare('SELECT name, employee_code, state, branch, branch_id, availability_status, break_started_at, break_ended_at, break_type FROM users WHERE id = ?').get(row.user_id);
  const breaks = JSON.parse(row.breaks || '[]');
  const currentBreak = breaks.length && breaks[breaks.length - 1].end == null ? breaks[breaks.length - 1] : null;
  const breakStartedAt = currentBreak ? currentBreak.start : (u ? u.break_started_at : null);
  const breakType = currentBreak ? (currentBreak.type || 'Break') : (u ? u.break_type : null);
  const expectedReturn = currentBreak && currentBreak.expected_end ? currentBreak.expected_end : null;
  const effectiveAvailability = (u && u.availability_status)
    ? u.availability_status
    : (row.status === 'checked_in' ? 'Active' : (row.status === 'on_break' ? 'On Break' : 'Not Checked In'));
  const dur = computeNetWorkDuration(row);
  return withGeofence({
    ...row,
    user_name: u ? u.name : null,
    employee_code: u ? u.employee_code : null,
    check_in_ist: formatTimeKolkata(row.check_in_at),
    check_out_ist: formatTimeKolkata(row.check_out_at),
    duration_minutes: dur.minutes,
    duration_label: dur.label,
    duration_running: !!dur.running,
    away_minutes: dur.away_minutes || 0,
    break_minutes: dur.break_minutes || 0,
    timezone: 'Asia/Kolkata',
    availability_status: effectiveAvailability,
    break_started_at: breakStartedAt,
    break_ended_at: u ? u.break_ended_at : null,
    break_type: breakType,
    expected_return: expectedReturn,
  }, u ? u.branch_id : null, u ? u.branch : null);
}

// Visibility scoping for attendance records:
// - Super Admin / Admin: all employees
// - Branch Head: only employees within their own branch (plus self)
// - State Head / Sales Manager: employees within their permitted scope
// - Individual contributors (Sales Engineer, Service Engineer, Accounts, etc.): strictly own records only
// 3 Dec 2026 (owner, State Head review): a State Head / Branch Head sees the employees assigned to their state / branch -
// not company-wide staff whose profile happens to name that state (Super Admin, Sales Head, IT, HR, Accounts ...) and not
// dealer accounts. Their own record always stays.
const AREA_EXCLUDED_TIERS = ['super_admin', 'crm_admin', 'hr_admin', 'sales_head', 'sales_director', 'management_viewer', 'accounts', 'purchase_stores', 'production', 'marketing_manager', 'sub_marketer', 'dealer', 'dealer_partner'];
function visibleUserIds(user) {
  const ids = visibleUserIdsRaw(user);
  if (!user || !['state_head', 'branch_head'].includes(user.tier)) return ids;
  const tierOf = new Map(db.prepare('SELECT id, tier FROM users').all().map((u) => [u.id, u.tier]));
  return ids.filter((id) => Number(id) === Number(user.id) || !AREA_EXCLUDED_TIERS.includes(tierOf.get(id)));
}
function visibleUserIdsRaw(user) {
  if (!user) return [];
  if (user.role === 'admin' || user.tier === 'super_admin') {
    return db.prepare('SELECT id FROM users').all().map((u) => u.id);
  }
  if (!MANAGEMENT_TIERS.includes(user.tier)) {
    return [user.id];
  }
  if (user.tier === 'branch_head') {
    if (user.branch_id) {
      return db.prepare('SELECT id FROM users WHERE id = ? OR branch_id = ? OR (branch_id IS NULL AND LOWER(TRIM(branch)) = LOWER(TRIM(?)))')
        .all(user.id, user.branch_id, user.branch || '').map((u) => u.id);
    }
    if (user.branch) {
      return db.prepare('SELECT id FROM users WHERE id = ? OR LOWER(TRIM(branch)) = LOWER(TRIM(?))')
        .all(user.id, user.branch).map((u) => u.id);
    }
  }
  const scope = userPredicate(user);
  const where = scope.sql ? ` WHERE ${scope.sql}` : '';
  const ids = db.prepare(`SELECT u.id FROM users u${where}`).all(...scope.params).map((u) => u.id);
  if (!ids.includes(user.id)) ids.push(user.id);
  return ids;
}

function resolveTargetUserId(req) {
  if (req.body && req.body.user_id !== undefined && req.body.user_id !== null && req.body.user_id !== '') {
    const targetId = parseInt(req.body.user_id, 10);
    if (isNaN(targetId)) {
      return { error: 'Invalid user_id' };
    }
    if (targetId !== req.user.id) {
      const isMgr = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
      if (!isMgr) {
        return { error: 'Not authorized to record or modify attendance for another employee' };
      }
      const visible = new Set(visibleUserIds(req.user));
      if (req.user.role !== 'admin' && !visible.has(targetId)) {
        return { error: 'Not authorized to manage this user\'s availability' };
      }
      return { userId: targetId };
    }
  }
  return { userId: req.user.id };
}

const multer = require('multer');
const fs = require('fs');
const path = require('path');

const UPLOAD_ROOT = require('../config/uploads').UPLOAD_ROOT;
const SELFIES_DIR = path.join(UPLOAD_ROOT, 'selfies');
if (!fs.existsSync(SELFIES_DIR)) fs.mkdirSync(SELFIES_DIR, { recursive: true });

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const selfieStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, SELFIES_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : '.jpg';
    cb(null, `selfie_${req.user.id}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}${safeExt}`);
  }
});

const uploadSelfieMiddleware = multer({
  storage: selfieStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_IMAGE_EXTS.has(ext) && ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('INVALID_FILE_TYPE'));
    }
  }
}).single('selfie');

function handleSelfieUpload(req, res, next) {
  uploadSelfieMiddleware(req, res, err => {
    if (err) {
      if (err.message === 'INVALID_FILE_TYPE') {
        return res.status(400).json({ error: 'Only JPG, PNG and WebP images are permitted for selfie evidence.' });
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File size exceeds 5MB limit.' });
      }
      return res.status(400).json({ error: 'File upload error.' });
    }
    next();
  });
}

function cleanupUploadedFile(file) {
  if (file && file.path && fs.existsSync(file.path)) {
    try { fs.unlinkSync(file.path); } catch (_) {}
  }
}

// 11 Dec 2026 (mandatory check-in): a Sales Engineer becoming available triggers a safe re-evaluation of waiting enquiries.
router.use((req, res, next) => {
  if (req.method === 'POST' && ['/check-in', '/break-end', '/status'].includes(req.path)) {
    res.on('finish', () => {
      if (res.statusCode < 400 && req.user && req.user.tier === 'sales_engineer') {
        try { require('../services/auto-assign').scheduleAssignmentRetry(); } catch (_) { /* the 5-minute sweep still runs */ }
      }
    });
  }
  next();
});

router.post('/check-in', handleSelfieUpload, (req, res) => {
  const target = resolveTargetUserId(req);
  if (target.error) {
    cleanupUploadedFile(req.file);
    return res.status(403).json({ error: target.error });
  }
  const userId = target.userId;
  const isProxyPunch = Boolean(req.body && req.body.user_id && parseInt(req.body.user_id, 10) !== req.user.id);

  const workDate = require('../services/attendance-day').workDateFor(userId); // today, or the open overnight shift's day
  const existing = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate);
  if (existing && existing.check_out_at) {
    // Checked out earlier today and back at work: the same day resumes; the time in between is not counted.
    cleanupUploadedFile(req.file);
    const resumed = require('../services/attendance-day').resumeCheckedOutDay(existing, req.user.id);
    if (!resumed) return res.status(409).json({ error: 'Already checked in today' });
    return res.status(200).json({ ...withUserName(resumed), resumed: true });
  }
  if (existing) {
    cleanupUploadedFile(req.file);
    return res.status(409).json({ error: 'Already checked in today' });
  }

  const body = req.body || {};
  const lat = body.lat !== undefined ? body.lat : body.gps_lat;
  const lng = body.lng !== undefined ? body.lng : body.gps_lng;
  const address = body.address || body.location_text || body.notes || null;
  const accuracy_m = body.accuracy_m;
  const now = Date.now();

  // Validate coordinates range if supplied
  if ((lat != null || lng != null) && !isValidCoordinates(lat, lng)) {
    cleanupUploadedFile(req.file);
    return res.status(400).json({ error: 'Invalid GPS coordinates: latitude must be between -90 and 90, longitude between -180 and 180.' });
  }

  // Look up target user's branch and tier
  const targetUser = db.prepare('SELECT branch, branch_id, tier, role FROM users WHERE id = ?').get(userId);
  let geofence = null;
  if (targetUser && targetUser.branch_id) {
    geofence = db.prepare('SELECT * FROM geofences WHERE branch_id = ?').get(targetUser.branch_id);
  }
  if (!geofence && targetUser && targetUser.branch) {
    geofence = db.prepare('SELECT * FROM geofences WHERE branch_name = ?').get(targetUser.branch);
  }

  const geoResult = validateGeofence(lat, lng, geofence, accuracy_m);
  const photoFilename = req.file ? req.file.filename : null;

  // 12 Dec 2026 (HR panel completion): the browser's own location error (permission denied, unavailable, timeout) is kept
  // for HR review instead of a bare 'No Geo Location'; the HR accuracy rule (HR settings gps_max_accuracy_m) replaces the
  // fixed 100 m; field and authorised remote employees (hr_profiles.attendance_mode) are not flagged for being away from
  // the branch. The punch is never refused for any of these - they are review flags only.
  const GEO_ERR = { permission_denied: 'GPS permission denied', unavailable: 'Location unavailable', timeout: 'Location timed out', unsupported: 'No location service in this browser' };
  const geoError = GEO_ERR[body.geo_error] ? body.geo_error : null;
  let hrMode = null; let hrAcc = 100; let hrOutside = 0;
  try {
    require('../services/hr-panel').ensure();
    const prof = db.prepare('SELECT attendance_mode, allowed_outside FROM hr_profiles WHERE user_id = ?').get(userId) || {};
    const raw = db.prepare("SELECT value FROM app_settings WHERE key = 'hr_settings'").get(); const cfg = raw ? JSON.parse(raw.value) : {};
    hrMode = prof.attendance_mode || cfg.default_attendance_mode || null; hrAcc = Number(cfg.gps_max_accuracy_m) || 100; hrOutside = Number(prof.allowed_outside) || 0;
  } catch (_) { /* HR settings not set up: the earlier rules apply */ }
  const accNum = accuracy_m != null && accuracy_m !== '' ? Number(accuracy_m) : null;

  // Compile exception flags
  const flags = [];
  if (lat == null && geoError) flags.push(GEO_ERR[geoError]);
  else if (geoResult.flag_reason && /^Low GPS accuracy/.test(geoResult.flag_reason) && accNum != null && accNum <= hrAcc) { /* within the HR accuracy rule */ }
  else if (geoResult.flag_reason && /^Outside geofence/.test(geoResult.flag_reason) && (hrMode === 'field' || ((hrMode === 'remote' || hrMode === 'flexible') && hrOutside === 1))) { /* field / authorised remote attendance */ }
  else if (geoResult.flag_reason) flags.push(geoResult.flag_reason);
  if (accNum != null && accNum > hrAcc && accNum <= 100) flags.push(`Low GPS accuracy (${Math.round(accNum)}m > ${hrAcc}m)`);
  const requiresSelfie = targetUser && ['sales_engineer', 'service_engineer'].includes(targetUser.tier);
  if (!photoFilename && requiresSelfie) flags.push('No selfie evidence');
  if (isProxyPunch) flags.push('Punched by manager');

  const reviewStatus = flags.length > 0 ? 'flagged' : 'normal';
  const flagReason = flags.length > 0 ? flags.join('; ') : null;

  // Lateness calculation in Asia/Kolkata
  const isLate = isLateInKolkata(new Date(now));
  const isLateInt = isLate ? 1 : 0;

  const row = {
    user_id: userId,
    work_date: workDate,
    check_in_at: now,
    check_in_lat: lat != null ? parseFloat(lat) : null,
    check_in_lng: lng != null ? parseFloat(lng) : null,
    check_in_address: address || null,
    check_in_photo: photoFilename,
    check_in_accuracy_m: accuracy_m != null ? parseFloat(accuracy_m) : null,
    check_out_at: null,
    check_out_lat: null,
    check_out_lng: null,
    check_out_address: null,
    check_out_photo: null,
    is_late: isLateInt,
    geo_valid: geoResult.geo_valid,
    flag_reason: flagReason,
    review_status: reviewStatus,
    face_verified: 0,
    status: 'checked_in', // Invariant: Keep checked_in / checked_out
    created_at: now,
    breaks: '[]'
  };

  try {
    const insertResult = db.prepare(`
      INSERT INTO attendance (
        user_id, work_date, check_in_at, check_in_lat, check_in_lng,
        check_in_address, check_in_photo, check_in_accuracy_m, is_late,
        geo_valid, flag_reason, review_status, face_verified,
        status, created_at, breaks
      ) VALUES (
        @user_id, @work_date, @check_in_at, @check_in_lat, @check_in_lng,
        @check_in_address, @check_in_photo, @check_in_accuracy_m, @is_late,
        @geo_valid, @flag_reason, @review_status, @face_verified,
        @status, @created_at, @breaks
      )
    `).run(row);

    const attendanceId = Number(insertResult.lastInsertRowid);
    if (geoError) { try { db.prepare('UPDATE attendance SET geo_error = ? WHERE id = ?').run(geoError, attendanceId); } catch (_) { /* column added by the HR panel */ } }
    db.prepare(`UPDATE users SET availability_status = 'Active', break_started_at = NULL, break_ended_at = NULL, break_type = NULL WHERE id = ?`).run(userId);
    audit(req.user.id, 'check_in', 'attendance', userId, { work_date: workDate, lat, lng, flag_reason: flagReason });

    res.status(201).json(withUserName({
      ...row,
      id: attendanceId
    }));
  } catch (err) {
    cleanupUploadedFile(req.file);
    console.error('[Attendance Check-In Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/check-out', handleSelfieUpload, (req, res) => {
  const target = resolveTargetUserId(req);
  if (target.error) {
    cleanupUploadedFile(req.file);
    return res.status(403).json({ error: target.error });
  }
  const userId = target.userId;
  const isProxyPunch = Boolean(req.body && req.body.user_id && parseInt(req.body.user_id, 10) !== req.user.id);

  const workDate = require('../services/attendance-day').workDateFor(userId); // a 22:00-06:00 shift checks out the next morning
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate);
  if (!row || !row.check_in_at) {
    cleanupUploadedFile(req.file);
    return res.status(400).json({ error: 'No check-in found for today' });
  }
  if (row.status === 'checked_out' || row.check_out_at != null) {
    cleanupUploadedFile(req.file);
    return res.status(409).json({ error: 'Already checked out today' });
  }

  const { lat, lng, address } = req.body;
  if ((lat != null && lng != null) && !isValidCoordinates(lat, lng)) {
    cleanupUploadedFile(req.file);
    return res.status(400).json({ error: 'Invalid GPS coordinates: latitude must be between -90 and 90, longitude between -180 and 180.' });
  }

  const now = Date.now();
  const checkOutAt = Math.max(now, Number(row.check_in_at));
  const checkOutLat = lat != null ? parseFloat(lat) : null;
  const checkOutLng = lng != null ? parseFloat(lng) : null;
  const photoFilename = req.file ? req.file.filename : null;

  let breaks = JSON.parse(row.breaks || '[]');
  if (row.status === 'on_break' && breaks.length && breaks[breaks.length - 1].end == null) {
    breaks[breaks.length - 1].end = checkOutAt;
  }

  let reviewStatus = row.review_status;
  let flagReason = row.flag_reason;
  if (isProxyPunch) {
    reviewStatus = 'flagged';
    const curFlags = flagReason ? flagReason.split('; ') : [];
    if (!curFlags.some(f => f.includes('Punched by manager'))) {
      curFlags.push('Punched by manager');
    }
    flagReason = curFlags.join('; ');
  }

  try {
    const upd = db.prepare(`
      UPDATE attendance SET
        check_out_at = ?, check_out_lat = ?, check_out_lng = ?,
        check_out_address = ?, check_out_photo = ?,
        status = 'checked_out', breaks = ?,
        review_status = ?, flag_reason = ?, checkout_method = ?
      WHERE id = ? AND status != 'checked_out' AND check_out_at IS NULL
    `).run(checkOutAt, checkOutLat, checkOutLng, address || null, photoFilename, JSON.stringify(breaks), reviewStatus, flagReason,
      req.body && req.body.via === 'logout' ? 'logout' : 'manual', row.id);

    if (upd.changes !== 1) {
      cleanupUploadedFile(req.file);
      return res.status(409).json({ error: 'Already checked out today' });
    }

    db.prepare(`UPDATE users SET availability_status = 'Not Checked In', break_ended_at = ? WHERE id = ?`).run(checkOutAt, userId);
    audit(req.user.id, 'check_out', 'attendance', userId, { work_date: workDate, check_out_at: checkOutAt });
    // 18 Dec 2026 (Sales Engineer Batch 4, B12): the day summary fills itself at check-out (Sales Engineers only, else null).
    const daySummary = require('../services/se-day-plan').onCheckOut(userId);

    res.json(withUserName({
      day_summary: daySummary,
      ...row,
      check_out_at: checkOutAt,
      check_out_lat: checkOutLat,
      check_out_lng: checkOutLng,
      check_out_address: address || null,
      check_out_photo: photoFilename,
      status: 'checked_out',
      breaks: JSON.stringify(breaks),
      review_status: reviewStatus,
      flag_reason: flagReason
    }));
  } catch (err) {
    cleanupUploadedFile(req.file);
    console.error('[Attendance Check-Out Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// "Break" — tea/lunch break tracker distinct from Check In/Out.
// Only ACTIVE employees may take a break. Breaks are strictly excluded from new lead routing.
router.post('/break-start', (req, res) => {
  const target = resolveTargetUserId(req);
  if (target.error) return res.status(403).json({ error: target.error });
  const userId = target.userId;

  const workDate = require('../services/attendance-day').workDateFor(userId);
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate);
  if (!row) return res.status(404).json({ error: 'Check in first before starting a break' });
  if (row.status === 'checked_out') return res.status(409).json({ error: 'Cannot start a break after checking out' });
  if (row.status === 'on_break') return res.status(409).json({ error: 'Already on a break' });

  let breakType = (req.body && req.body.break_type ? String(req.body.break_type) : 'Tea Break').trim();
  const match = VALID_BREAK_TYPES.find(b => b.toLowerCase() === breakType.toLowerCase());
  if (!match) {
    return res.status(400).json({ error: `Invalid break type. Allowed: ${VALID_BREAK_TYPES.join(', ')}` });
  }
  breakType = match;

  const breakConfig = getBreakConfig();
  const typeConfig = (breakConfig.types || []).find(t => t.type.toLowerCase() === breakType.toLowerCase());
  const durationMinutes = typeConfig ? typeConfig.duration_minutes : 15;
  const now = Date.now();
  const expectedEnd = now + (durationMinutes * 60 * 1000);

  const breaks = JSON.parse(row.breaks || '[]');
  breaks.push({
    start: now,
    end: null,
    type: breakType,
    expected_end: expectedEnd,
    duration_minutes: durationMinutes,
  });

  db.prepare('UPDATE attendance SET status = ?, breaks = ? WHERE id = ?').run('on_break', JSON.stringify(breaks), row.id);
  db.prepare('UPDATE users SET availability_status = ?, break_started_at = ?, break_ended_at = NULL, break_type = ? WHERE id = ?')
    .run('On Break', now, breakType, userId);

  audit(req.user.id, 'break_started', 'attendance', userId, {
    break_type: breakType,
    start: now,
    expected_end: expectedEnd,
    duration_minutes: durationMinutes,
  });

  res.json(withUserName({ ...row, status: 'on_break', breaks: JSON.stringify(breaks) }));
});

router.post('/break-end', (req, res) => {
  const target = resolveTargetUserId(req);
  if (target.error) return res.status(403).json({ error: target.error });
  const userId = target.userId;

  const workDate = require('../services/attendance-day').workDateFor(userId);
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate);
  if (!row) return res.status(404).json({ error: 'No attendance record for today' });
  if (row.status !== 'on_break') return res.status(409).json({ error: 'Not currently on a break' });

  const now = Date.now();
  const breaks = JSON.parse(row.breaks || '[]');
  let breakDurationMinutes = 0;
  let lastBreakType = 'Break';
  if (breaks.length && breaks[breaks.length - 1].end == null) {
    breaks[breaks.length - 1].end = now;
    lastBreakType = breaks[breaks.length - 1].type || 'Break';
    breakDurationMinutes = Math.round((now - breaks[breaks.length - 1].start) / 60000);
  }

  db.prepare('UPDATE attendance SET status = ?, breaks = ? WHERE id = ?').run('checked_in', JSON.stringify(breaks), row.id);
  db.prepare('UPDATE users SET availability_status = ?, break_ended_at = ?, break_type = NULL WHERE id = ?')
    .run('Active', now, userId);

  audit(req.user.id, 'break_ended', 'attendance', userId, {
    break_type: lastBreakType,
    end: now,
    actual_duration_minutes: breakDurationMinutes,
  });

  res.json(withUserName({ ...row, status: 'checked_in', breaks: JSON.stringify(breaks) }));
});

// POST /api/attendance/status — Universal presence & break switcher
// Handles Active, In Meeting, Tea Break, Lunch Break, Inactive/Offline for a day that has been checked in (no auto check-in)
router.post('/status', (req, res) => {
  const userId = req.user.id;
  const rawStatus = String((req.body && req.body.status) || 'Active').trim();
  const today = todayISO();
  const now = Date.now();

  let targetMode = 'active';
  let breakType = null;

  const lower = rawStatus.toLowerCase();
  if (lower.includes('tea')) {
    targetMode = 'break';
    breakType = 'Tea Break';
  } else if (lower.includes('lunch')) {
    targetMode = 'break';
    breakType = 'Lunch';
  } else if (lower.includes('break') || lower === 'on_break') {
    targetMode = 'break';
    breakType = 'Tea Break';
  } else if (lower.includes('meeting') || lower === 'in_meeting') {
    targetMode = 'meeting';
  } else if (lower.includes('inactive') || lower.includes('offline') || lower === 'checked_out') {
    targetMode = 'inactive';
  } else {
    targetMode = 'active';
  }

  // 23 Dec 2026 (DEF-IS-08): this switcher no longer creates a checked-in day (it used to insert a 'checked_in' row
  // with no GPS / selfie, which let anyone - including a locked Inside Sales employee - skip check-in) and no longer
  // turns a checked-out day back into checked-in (that left check_out_at set). Starting or resuming the day goes
  // through POST /attendance/check-in, which records location/selfie and resumes a checked-out day properly.
  // Going Inactive only changes the availability label.
  const workDate = require('../services/attendance-day').workDateFor(userId); // same day rule as check-in (overnight shifts)
  const att = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, workDate)
    || (workDate !== today ? db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, today) : null);
  if (targetMode === 'inactive') {
    db.prepare('UPDATE users SET availability_status = ?, break_ended_at = ?, break_type = NULL WHERE id = ?')
      .run('Inactive', now, userId);
    audit(userId, 'status_inactive', 'attendance', userId, { status: 'Inactive' });
    return res.json({ ok: true, status: 'Inactive', break_type: null });
  }
  if (!att) {
    return res.status(409).json({ error: 'Check in first: use Check in (location and selfie) to start your work day.', code: 'CHECK_IN_REQUIRED' });
  }
  if (att.status === 'checked_out' || att.check_out_at) {
    return res.status(409).json({ error: 'You have checked out for today. Use Check in again to resume your day.', code: 'CHECKED_OUT' });
  }

  let breaks = JSON.parse(att.breaks || '[]');

  if (targetMode === 'break') {
    if (breaks.length && breaks[breaks.length - 1].end == null) {
      breaks[breaks.length - 1].end = now;
    }
    const duration = breakType === 'Lunch' ? 45 : 15;
    const expectedEnd = now + (duration * 60 * 1000);
    breaks.push({
      start: now,
      end: null,
      type: breakType,
      expected_end: expectedEnd,
      duration_minutes: duration
    });
    db.prepare('UPDATE attendance SET status = ?, breaks = ? WHERE id = ?').run('on_break', JSON.stringify(breaks), att.id);
    db.prepare('UPDATE users SET availability_status = ?, break_started_at = ?, break_ended_at = NULL, break_type = ? WHERE id = ?')
      .run('On Break', now, breakType, userId);

    audit(userId, 'break_started', 'attendance', userId, { break_type: breakType, start: now, expected_end: expectedEnd });
    return res.json({ ok: true, status: 'On Break', break_type: breakType, break_started_at: now, expected_end: expectedEnd });
  }

  // End any open break
  if (breaks.length && breaks[breaks.length - 1].end == null) {
    breaks[breaks.length - 1].end = now;
  }

  if (targetMode === 'active') {
    db.prepare('UPDATE attendance SET status = ?, breaks = ? WHERE id = ?').run('checked_in', JSON.stringify(breaks), att.id);
    db.prepare('UPDATE users SET availability_status = ?, break_ended_at = ?, break_type = NULL WHERE id = ?')
      .run('Active', now, userId);
    audit(userId, 'status_active', 'attendance', userId, { status: 'Active' });
    return res.json({ ok: true, status: 'Active', break_type: null });
  }

  if (targetMode === 'meeting') {
    db.prepare('UPDATE attendance SET status = ?, breaks = ? WHERE id = ?').run('checked_in', JSON.stringify(breaks), att.id);
    db.prepare('UPDATE users SET availability_status = ?, break_ended_at = ?, break_type = NULL WHERE id = ?')
      .run('In Meeting', now, userId);
    audit(userId, 'status_meeting', 'attendance', userId, { status: 'In Meeting' });
    return res.json({ ok: true, status: 'In Meeting', break_type: null });
  }

});

// Live location (4 Nov 2026, services/live-location.js): off until the Super Admin switches it on; the person agrees once;
// a reading is stored only while they are checked in and working.
const liveLoc = require('../services/live-location');
const locSend = (res, fn) => { try { res.json(fn()); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the location' }); } };
router.get('/location/status', (req, res) => locSend(res, () => liveLoc.myStatus(req.user)));
router.post('/location/consent', (req, res) => locSend(res, () => liveLoc.setConsent(req.user, !!(req.body || {}).consent)));
router.post('/location', (req, res) => locSend(res, () => liveLoc.record(req.user, req.body || {})));
router.get('/location/settings', requireTier('super_admin'), (req, res) => res.json(liveLoc.getSettings()));
router.put('/location/settings', requireTier('super_admin'), (req, res) => res.json(liveLoc.saveSettings(req.body || {}, req.user.id)));

// 11 Dec 2026: am I working right now? Drives the Inside Sales screen lock (same rule as the API guard).
router.get('/work-state', (req, res) => {
  res.json(require('../middleware/inside-sales-presence').workState(req.user.id));
});
router.get('/today', (req, res) => {
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;
  if (targetUserId !== req.user.id) {
    const visible = new Set(visibleUserIds(req.user));
    if (req.user.role !== 'admin' && !visible.has(targetUserId)) {
      return res.status(403).json({ error: 'Cannot view attendance outside your scope' });
    }
  }
  const row = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(targetUserId, require('../services/attendance-day').workDateFor(targetUserId));
  res.json(row ? withUserName(row) : null);
});

// GET /api/attendance/live-roster
// Real-time executive workforce monitoring by state/territory:
// provides live call presence, agent availability, breaks, completed calls, and state accordions.
//
// Management-tier only. This response is a company-wide view — every active user's presence,
// break state, location and completed-call counts, grouped by state/territory — so it is an
// oversight tool, not personal attendance data. Without this guard any authenticated
// individual contributor (sales_engineer, service_engineer) could call the route directly and
// read the whole company's workforce and telephony data regardless of the UI hiding it.
// Authorization only: the response body and data for permitted tiers are untouched.
router.get('/live-roster', requireTier(...WORKFORCE_HUB_TIERS), (req, res) => {
  const visible = new Set(visibleUserIds(req.user));
  const today = todayISO();
  const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime();

  const users = db.prepare(`SELECT id, name, email, business_mobile_number as phone, role, tier, state, branch, is_active, 
                                   availability_status, break_type, break_started_at, break_ended_at 
                            FROM users WHERE is_active = 1`).all()
                  .filter(u => visible.has(u.id));

  // Today attendance
  const attRows = db.prepare('SELECT * FROM attendance WHERE work_date = ?').all(today);
  const attMap = new Map();
  attRows.forEach(a => attMap.set(a.user_id, a));

  // Active telephony calls (in-progress, ringing, connected, answered)
  let activeCalls = [];
  try {
    activeCalls = db.prepare("SELECT * FROM telephony_calls WHERE status IN ('ringing', 'in-progress', 'connected', 'answered')").all();
  } catch(e) {}
  const activeCallMap = new Map();
  activeCalls.forEach(c => activeCallMap.set(c.salesperson_id, c));

  // Completed calls today (from telephony_calls + lead_actions)
  const todayCallsMap = new Map();
  try {
    db.prepare("SELECT salesperson_id as user_id, COUNT(*) as c FROM telephony_calls WHERE status = 'completed' AND (started_at >= ? OR created_at >= ?) GROUP BY salesperson_id")
      .all(todayStart, todayStart)
      .forEach(r => todayCallsMap.set(r.user_id, (todayCallsMap.get(r.user_id) || 0) + r.c));
  } catch(e) {}

  try {
    db.prepare("SELECT user_id, COUNT(*) as c FROM lead_actions WHERE type = 'call' AND created_at >= ? GROUP BY user_id")
      .all(todayStart)
      .forEach(r => todayCallsMap.set(r.user_id, (todayCallsMap.get(r.user_id) || 0) + r.c));
  } catch(e) {}

  // Total historical calls per user
  const totalCallsMap = new Map();
  try {
    db.prepare("SELECT user_id, COUNT(*) as c FROM lead_actions WHERE type = 'call' GROUP BY user_id")
      .all()
      .forEach(r => totalCallsMap.set(r.user_id, (totalCallsMap.get(r.user_id) || 0) + r.c));
  } catch(e) {}

  // Active assigned leads count per user
  const leadsCountMap = new Map();
  try {
    db.prepare("SELECT owner_id, COUNT(*) as c FROM leads WHERE status NOT IN ('won', 'lost') GROUP BY owner_id")
      .all()
      .forEach(r => leadsCountMap.set(r.owner_id, r.c));
  } catch(e) {}

  let totalOnCall = 0;
  let totalAvailable = 0;
  let totalOnBreak = 0;
  let totalOffline = 0;
  let totalCallsToday = 0;

  const roster = users.map(u => {
    const att = attMap.get(u.id);
    const activeCall = activeCallMap.get(u.id);
    const isOnCall = !!activeCall;
    const callsToday = todayCallsMap.get(u.id) || 0;
    const callsTotal = totalCallsMap.get(u.id) || 0;
    const activeLeads = leadsCountMap.get(u.id) || 0;
    totalCallsToday += callsToday;

    let status = 'offline';
    if (isOnCall) {
      status = 'on_call';
      totalOnCall++;
    } else if ((att && att.status === 'on_break') || u.availability_status === 'On Break') {
      status = 'on_break';
      totalOnBreak++;
    } else if ((att && att.status === 'checked_in') || u.availability_status === 'Active') {
      status = 'available';
      totalAvailable++;
    } else {
      status = 'offline';
      totalOffline++;
    }

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      role: u.role,
      tier: u.tier,
      state: u.state || 'Corporate HQ',
      branch: u.branch || u.state || 'Corporate HQ',
      status, // 'on_call', 'available', 'on_break', 'offline'
      is_on_call: isOnCall,
      active_call: activeCall || null,
      calls_today: callsToday,
      calls_total: callsTotal,
      active_leads: activeLeads,
      checked_in: !!att,
      check_in_at: att ? att.check_in_at : null,
      check_out_at: att ? att.check_out_at : null,
      break_type: u.break_type || (att && att.status === 'on_break' ? 'Break' : null),
      break_started_at: u.break_started_at
    };
  });

  // Group by state
  const statesObj = {};
  roster.forEach(m => {
    const s = m.state || 'Corporate HQ';
    if (!statesObj[s]) {
      statesObj[s] = {
        state: s,
        members: [],
        total: 0,
        on_call: 0,
        available: 0,
        on_break: 0,
        offline: 0,
        calls_today: 0,
        calls_total: 0
      };
    }
    statesObj[s].members.push(m);
    statesObj[s].total++;
    statesObj[s][m.status]++;
    statesObj[s].calls_today += m.calls_today;
    statesObj[s].calls_total += m.calls_total;
  });

  res.json({
    success: true,
    total_staff: users.length,
    on_call_count: totalOnCall,
    available_count: totalAvailable,
    on_break_count: totalOnBreak,
    offline_count: totalOffline,
    total_calls_today: totalCallsToday,
    states: Object.values(statesObj)
  });
});

// GET /api/attendance/available-agents
// Agent availability roster (check-in state, breaks, assigned lead counts) for management
// surfaces, currently the Expenses staff filter in the UI.
//
// This is NOT a machine-to-machine endpoint. It sits behind router.use(requireAuth) and has
// no API key / HMAC / signature scheme, so an external IVR or telephony provider could never
// call it as written; no IVR integration in this codebase consumes it. It therefore uses the
// same requireTier gate as /live-roster, since it returns company-wide staff names, emails,
// roles, tiers, branches, availability and lead counts, and never scoped its result set to the
// caller. Any real inbound-IVR integration would need a provider-credential auth path here.
//
// CTI / Cloud Telephony readiness layer for querying agent availability before transferring
// incoming calls (e.g. Exotel, Knowlarity, Ozonetel, Twilio).
router.get('/available-agents', requireTier(...WORKFORCE_HUB_TIERS), (req, res) => {
  const { state, product, role } = req.query;
  const today = todayISO();

  let query = `SELECT id, name, email, role, tier, state, branch, is_active, assigned_products,
                      availability_status, break_started_at, break_ended_at, break_type
               FROM users WHERE is_active = 1`;
  const params = [];

  if (state) {
    query += ` AND LOWER(state) = LOWER(?)`;
    params.push(state.trim());
  }
  if (role) {
    query += ` AND (role = ? OR tier = ?)`;
    params.push(role, role);
  }

  const users = db.prepare(query).all(...params);

  const result = users.map((u) => {
    const att = db.prepare('SELECT status, breaks FROM attendance WHERE user_id = ? AND work_date = ?').get(u.id, today);
    const breaks = JSON.parse((att && att.breaks) || '[]');
    const ongoingBreak = breaks.length && breaks[breaks.length - 1].end == null ? breaks[breaks.length - 1] : null;

    let effStatus = 'Not Checked In';
    if (att) {
      if (att.status === 'checked_in') effStatus = 'Active';
      else if (att.status === 'on_break') effStatus = 'On Break';
      else if (att.status === 'checked_out') effStatus = 'Not Checked In';
    } else {
      if (u.availability_status === 'Active') effStatus = 'Active';
      else if (u.availability_status === 'On Break') effStatus = 'On Break';
      else effStatus = 'Not Checked In';
    }

    const leadCount = db.prepare("SELECT COUNT(*) as count FROM leads WHERE owner_id = ? AND status NOT IN ('won', 'lost')").get(u.id).count;

    if (product && u.assigned_products) {
      try {
        const prods = JSON.parse(u.assigned_products);
        if (Array.isArray(prods) && prods.length > 0 && !prods.includes(product)) {
          return null;
        }
      } catch (e) {}
    }

    return {
      agent_id: u.id,
      name: u.name,
      email: u.email,
      state: u.state,
      branch: u.branch,
      role: u.role,
      tier: u.tier,
      availability_status: effStatus,
      is_available_for_calls: effStatus === 'Active',
      active_assigned_leads_count: leadCount,
      break_type: effStatus === 'On Break' ? (ongoingBreak ? ongoingBreak.type : (u.break_type || 'Break')) : null,
      break_started_at: effStatus === 'On Break' ? (ongoingBreak ? ongoingBreak.start : u.break_started_at) : null,
      expected_return: effStatus === 'On Break' ? (ongoingBreak ? ongoingBreak.expected_end : null) : null,
    };
  }).filter(Boolean);

  res.json(result);
});

// GET /api/attendance?date=YYYY-MM-DD&user_id= — own history by default; management tiers
// see everyone their access_scope covers (see visibleUserIds above).
router.get('/', (req, res) => {
  const visible = new Set(visibleUserIds(req.user));
  if (req.query.user_id) {
    const requestedId = parseInt(req.query.user_id, 10);
    if (requestedId !== req.user.id && req.user.role !== 'admin' && !visible.has(requestedId)) {
      return res.status(403).json({ error: 'Cannot view attendance outside your scope' });
    }
  }
  let rows = db.prepare('SELECT * FROM attendance ORDER BY work_date DESC').all()
    .filter((r) => visible.has(r.user_id));
  if (req.query.date) rows = rows.filter((r) => r.work_date === req.query.date);
  if (req.query.user_id) rows = rows.filter((r) => r.user_id === parseInt(req.query.user_id, 10));
  res.json(rows.map(withUserName));
});

// GET /api/attendance/company-day?date=YYYY-MM-DD — every employee of every panel for one day (1 Dec 2026, owner: "all
// these attendance logs must go to the Super Admin panel"). Super Admin (and the HR Administrator): one row per active
// employee - punched in or not - with the panel, state, first punch, last punch, breaks, worked time, late flag and
// geofence result, plus per-panel totals. Dealers are not employees and are left out.
router.get('/company-day', (req, res) => {
  if (!(req.user.role === 'admin' || ['super_admin', 'hr_admin'].includes(req.user.tier))) return res.status(403).json({ error: 'Only the Super Admin or HR sees the attendance of the whole company' });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : getTodayKolkataISO();
  const { PANELS } = require('../config/panels');
  const panelOf = (tier) => { const k = Object.keys(PANELS).find((s) => PANELS[s].tiers.includes(tier)); return k ? PANELS[k].label : (tier ? String(tier).replace(/_/g, ' ') : 'Other'); };
  const staff = db.prepare("SELECT id, name, tier, state, branch, employee_code FROM users WHERE is_active = 1 AND COALESCE(tier, '') NOT IN ('dealer', 'dealer_partner') ORDER BY name").all();
  const rows = new Map(db.prepare('SELECT * FROM attendance WHERE work_date = ?').all(date).map((r) => [r.user_id, r]));
  const out = staff.map((u) => {
    const r = rows.get(u.id);
    const base = { user_id: u.id, name: u.name, employee_code: u.employee_code || null, tier: u.tier, panel: panelOf(u.tier), state: u.state || '', branch: u.branch || '' };
    if (!r) return { ...base, status: 'not_in', status_label: 'Not punched in' };
    const w = withUserName(r);
    let late = false; try { late = !!isLateInKolkata(Number(r.check_in_at)); } catch (_) { late = false; }
    let breaks = []; try { breaks = JSON.parse(r.breaks || '[]'); } catch (_) { breaks = []; }
    const st = r.check_out_at ? 'out' : (r.status === 'on_break' ? 'break' : 'in');
    return { ...base, status: st, status_label: { in: 'Working', break: 'On break', out: 'Punched out' }[st], late,
      first_in: w.check_in_ist, last_out: w.check_out_ist || null, worked: w.duration_label, worked_minutes: w.duration_minutes, break_minutes: w.break_minutes || 0, breaks: breaks.length,
      within_geofence: w.within_geofence != null ? !!w.within_geofence : null, distance_km: w.distance_km != null ? w.distance_km : null,
      check_in_gps: r.check_in_lat != null ? [r.check_in_lat, r.check_in_lng] : null };
  });
  const panels = {};
  out.forEach((r) => { const p = panels[r.panel] || (panels[r.panel] = { panel: r.panel, staff: 0, present: 0, late: 0, not_in: 0 }); p.staff += 1; if (r.status === 'not_in') p.not_in += 1; else p.present += 1; if (r.late) p.late += 1; });
  const n = (f) => out.filter(f).length;
  res.json({ date, rows: out, panels: Object.values(panels).sort((a, b) => a.panel.localeCompare(b.panel)),
    totals: { staff: out.length, present: n((r) => r.status !== 'not_in'), working: n((r) => r.status === 'in'), on_break: n((r) => r.status === 'break'), out: n((r) => r.status === 'out'), late: n((r) => r.late), not_in: n((r) => r.status === 'not_in'), outside_geofence: n((r) => r.within_geofence === false) } });
});

// GET /api/attendance/history — Explicit history endpoint supporting from_date, to_date, month, limit
router.get('/history', (req, res) => {
  const visible = new Set(visibleUserIds(req.user));
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;
  if (targetUserId !== req.user.id && req.user.role !== 'admin' && !visible.has(targetUserId)) {
    return res.status(403).json({ error: 'Cannot view attendance outside your scope' });
  }

  const fromDate = req.query.from_date || req.query.from;
  const toDate = req.query.to_date || req.query.to;
  const { month, limit } = req.query;
  let query = 'SELECT * FROM attendance WHERE user_id = ?';
  const params = [targetUserId];

  if (month && /^\d{4}-\d{2}$/.test(String(month).trim())) {
    query += ' AND work_date LIKE ?';
    params.push(`${String(month).trim()}%`);
  }
  if (fromDate) {
    query += ' AND work_date >= ?';
    params.push(fromDate);
  }
  if (toDate) {
    query += ' AND work_date <= ?';
    params.push(toDate);
  }

  query += ' ORDER BY work_date DESC';
  if (limit) {
    query += ' LIMIT ?';
    params.push(parseInt(limit, 10));
  } else {
    query += ' LIMIT 60';
  }

  const rows = db.prepare(query).all(...params);
  res.json({ success: true, count: rows.length, history: rows.map(withUserName) });
});

// GET /api/attendance/monthly-summary — Authoritative monthly summary in Asia/Kolkata
router.get('/monthly-summary', (req, res) => {
  const visible = new Set(visibleUserIds(req.user));
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;
  if (targetUserId !== req.user.id && req.user.role !== 'admin' && !visible.has(targetUserId)) {
    return res.status(403).json({ error: 'Cannot view attendance summary outside your scope' });
  }

  const today = getTodayKolkataISO();
  const monthKey = (req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month).trim()))
    ? String(req.query.month).trim()
    : today.slice(0, 7);

  const rows = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date LIKE ? ORDER BY work_date ASC')
    .all(targetUserId, `${monthKey}%`)
    .map(withUserName);

  let presentDays = 0;
  let lateDays = 0;
  let checkedInOpenDays = 0;
  let totalMinutes = 0;

  for (const r of rows) {
    if (['checked_in', 'on_break', 'checked_out'].includes(r.status)) {
      presentDays++;
    }
    if (r.is_late === 1) lateDays++;
    if ((r.status === 'checked_in' || r.status === 'on_break') && !r.check_out_at) {
      checkedInOpenDays++;
    }
    totalMinutes += Number(r.duration_minutes || 0);
  }

  let approvedLeaveDays = 0;
  try {
    const lv = db.prepare(`
      SELECT COALESCE(SUM(days_count), 0) as c FROM employee_leaves
      WHERE user_id = ? AND status = 'approved' AND (start_date LIKE ? OR end_date LIKE ?)
    `).get(targetUserId, `${monthKey}%`, `${monthKey}%`);
    approvedLeaveDays = lv ? Number(lv.c || 0) : 0;
  } catch (_) {}

  res.json({
    success: true,
    user_id: targetUserId,
    month: monthKey,
    timezone: 'Asia/Kolkata',
    present_days: presentDays,
    completed_days: Math.max(0, presentDays - checkedInOpenDays),
    open_session_days: checkedInOpenDays,
    late_days: lateDays,
    incomplete_checkout_days: checkedInOpenDays,
    approved_leave_days: approvedLeaveDays,
    total_work_minutes: totalMinutes,
    records: rows
  });
});

module.exports = router;
// H4: the HRMS attendance-policy summary uses this same net-duration calculation (one source of truth).
module.exports.computeNetWorkDuration = computeNetWorkDuration;
