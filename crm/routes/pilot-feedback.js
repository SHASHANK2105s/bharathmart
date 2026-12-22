/**
 * Pilot Feedback & Bug Reporting Route
 * Allows frontline staff and branch leadership during the pilot run to report
 * issues, feature requests, and workflow glitches with optional screenshot attachments.
 * Enforces role-based jurisdictional scoping, strict IDOR protection, and audit logging.
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { audit } = require('./audit-log');
// Authoritative branch/city scope. pilot_feedback was authorized on free-text `state` equality,
// which is wrong for a branch head: branch and state are no longer the same value, so two branches
// inside one state were indistinguishable and a branch head could triage a sibling branch's ticket.
const { resolveBranchScope, rowInScope } = require('./branch-scope');

const router = express.Router();
router.use(requireAuth);

const UPLOAD_ROOT = require('../config/uploads').uploadPath('feedback');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const ALLOWED_TYPES = ['bug', 'ui_glitch', 'feature_request', 'workflow_issue', 'general'];
const ALLOWED_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const ALLOWED_MODULES = ['leads', 'quotations', 'orders', 'amc', 'service', 'expenses', 'attendance', 'reports', 'other'];
const ALLOWED_STATUSES = ['open', 'in_review', 'resolved', 'closed'];

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_ROOT),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeName = `feedback-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, safeName);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      return cb(new Error('Invalid file type. Only JPEG, PNG, WebP, and PDF attachments are permitted.'));
    }
    cb(null, true);
  },
});

function nextPilotFeedbackId() {
  return db.nextSequentialId('pilot_feedback', 'PFB-');
}

// Help & Support (1 Dec 2026, owner: "the help and support option must reach the IT executive"): every request
// rings the bell of each active IT Administrator (tier crm_admin); when there is none, the Super Admin gets it so a
// request is never lost. The reporter is told when IT changes the status or replies.
const IT_TIERS = ['crm_admin'];
function itRecipients() {
  const it = db.prepare(`SELECT id FROM users WHERE tier IN (${IT_TIERS.map(() => '?').join(',')}) AND is_active = 1`).all(...IT_TIERS);
  return it.length ? it : db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all();
}
function ring(type, ticketId, userIds, title, message) {
  try {
    const { insertNotification } = require('./notifications');
    const stamp = Date.now();
    userIds.forEach((uid) => insertNotification(type, 0, { entity_id: `${ticketId}:${uid}:${stamp}`, user_id: uid, title, message }));
  } catch (_) { /* the bell is best-effort; the request itself is saved */ }
}
const SEV_WORD = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };

// Multer error handling wrapper
function handleUpload(req, res, next) {
  upload.single('attachment')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Attachment exceeds maximum permitted size of 5 MB' });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}

// POST /api/pilot-feedback — Submit pilot feedback or bug report
router.post('/', handleUpload, (req, res) => {
  const { title, description, type, severity, module, steps_to_reproduce } = req.body;

  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Feedback title is required' });
  }
  if (title.trim().length > 200) {
    return res.status(400).json({ error: 'Feedback title must be 200 characters or fewer' });
  }

  if (!description || typeof description !== 'string' || !description.trim()) {
    return res.status(400).json({ error: 'Feedback description is required' });
  }
  if (description.trim().length > 5000) {
    return res.status(400).json({ error: 'Feedback description must be 5000 characters or fewer' });
  }

  const feedbackType = type && ALLOWED_TYPES.includes(type) ? type : 'general';
  const feedbackSeverity = severity && ALLOWED_SEVERITIES.includes(severity) ? severity : 'medium';
  const feedbackModule = module && ALLOWED_MODULES.includes(module) ? module : 'other';

  const attachmentUrl = req.file ? `/uploads/feedback/${req.file.filename}` : null;
  const id = nextPilotFeedbackId();
  const now = Date.now();

  const record = {
    id,
    user_id: req.user.id,
    user_name: req.user.name,
    user_role: req.user.role,
    user_tier: req.user.tier,
    state: req.user.state || null,
    branch: req.user.branch || null,
    type: feedbackType,
    severity: feedbackSeverity,
    module: feedbackModule,
    title: title.trim(),
    description: description.trim(),
    steps_to_reproduce: steps_to_reproduce ? String(steps_to_reproduce).trim() : null,
    attachment_url: attachmentUrl,
    status: 'open',
    resolution_notes: null,
    resolved_by: null,
    created_at: now,
    resolved_at: null,
  };

  db.prepare(`
    INSERT INTO pilot_feedback 
      (id, user_id, user_name, user_role, user_tier, state, branch, type, severity, module, title, description, steps_to_reproduce, attachment_url, status, resolution_notes, resolved_by, created_at, resolved_at)
    VALUES 
      (@id, @user_id, @user_name, @user_role, @user_tier, @state, @branch, @type, @severity, @module, @title, @description, @steps_to_reproduce, @attachment_url, @status, @resolution_notes, @resolved_by, @created_at, @resolved_at)
  `).run(record);

  audit(req.user.id, 'pilot_feedback_submitted', 'pilot_feedback', id, {
    title: record.title,
    type: record.type,
    severity: record.severity,
    module: record.module,
    state: record.state,
  });

  const to = itRecipients();
  ring('support_request', id, to.map((u) => u.id).filter((uid) => Number(uid) !== Number(req.user.id)),
    `${record.severity === 'critical' || record.severity === 'high' ? '⚠ ' : ''}Help request ${id} from ${req.user.name || 'a user'}`,
    `${SEV_WORD[record.severity] || ''} · ${record.module}: ${record.title}`.slice(0, 300));

  res.status(201).json({
    success: true,
    message: `Sent to the IT team (${id}). You will get a bell notice when they reply.`,
    sent_to: to.length,
    feedback: record,
  });
});

// GET /api/pilot-feedback — List pilot feedback with role-based scoping
router.get('/', (req, res) => {
  const { status, type, severity, state } = req.query;
  const clauses = [];
  const params = [];

  // Scoping:
  if (req.user.tier === 'super_admin' || req.user.access_scope === 'all_india') {
    // Super admin sees all, with optional state filter
    if (state) {
      clauses.push('pf.state = ?');
      params.push(state);
    }
  } else if (req.user.tier === 'state_head' || req.user.access_scope === 'state_wise') {
    // State head strictly locked to their state
    clauses.push('pf.state = ?');
    params.push(req.user.state);
  } else if (req.user.tier === 'branch_head' || req.user.access_scope === 'branch_wise') {
    // Branch head locked to their own branch -- resolved through the shared branch-scope helper so
    // the LIST view cannot disagree with the row-level check on PATCH /:id/status. Prefer the
    // indexed branch_id, keeping the legacy free-text label as a fallback for pre-migration rows.
    const scope = resolveBranchScope(req.user);
    if (scope.unrestricted) {
      // no restriction
    } else if (scope.branchIds && scope.branchIds.length) {
      const names = (scope.branches || []).map((b) => b.branch_name).filter(Boolean);
      const parts = [`pf.branch_id IN (${scope.branchIds.map(() => '?').join(',')})`];
      params.push(...scope.branchIds);
      if (names.length) {
        parts.push(`(pf.branch_id IS NULL AND pf.branch IN (${names.map(() => '?').join(',')}))`);
        params.push(...names);
      }
      clauses.push(`(${parts.join(' OR ')})`);
    } else {
      // Unresolvable management scope: match nothing rather than falling back to state.
      clauses.push('1 = 0');
    }
  } else {
    // Regular frontline reps see strictly their own submitted tickets
    clauses.push('pf.user_id = ?');
    params.push(req.user.id);
  }

  // Optional filters
  if (status && ALLOWED_STATUSES.includes(status)) {
    clauses.push('pf.status = ?');
    params.push(status);
  }
  if (type && ALLOWED_TYPES.includes(type)) {
    clauses.push('pf.type = ?');
    params.push(type);
  }
  if (severity && ALLOWED_SEVERITIES.includes(severity)) {
    clauses.push('pf.severity = ?');
    params.push(severity);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT pf.*, u.name AS resolver_name 
    FROM pilot_feedback pf
    LEFT JOIN users u ON pf.resolved_by = u.id
    ${whereSql}
    ORDER BY pf.created_at DESC
  `).all(...params);

  res.json(rows);
});

// GET /api/pilot-feedback/:id — Single ticket inspection with IDOR protection
router.get('/:id', (req, res) => {
  const row = db.prepare(`
    SELECT pf.*, u.name AS resolver_name 
    FROM pilot_feedback pf
    LEFT JOIN users u ON pf.resolved_by = u.id
    WHERE pf.id = ?
  `).get(req.params.id);

  if (!row) return res.status(404).json({ error: 'Pilot feedback ticket not found' });

  // Access validation -- same branch-scope model as the status endpoint below, so a caller who
  // cannot see a ticket also cannot edit it. Previously this compared `state`, which let a branch
  // head in a multi-branch state read a sibling branch's ticket.
  if (req.user.tier !== 'super_admin' && req.user.access_scope !== 'all_india'
      && req.user.tier !== 'state_head' && req.user.tier !== 'branch_head') {
    // Frontline: strictly their own submitted tickets.
    if (row.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied: you can only view your own submitted feedback' });
    }
  } else if (!rowInScope(req.user, row)) {
    return res.status(403).json({ error: 'Access denied: ticket is outside your branch scope' });
  }

  res.json(row);
});

// PATCH /api/pilot-feedback/:id/status — Management status update & triage
router.patch('/:id/status', requireTier(['super_admin', 'crm_admin', 'state_head', 'branch_head']), (req, res) => {
  const { id } = req.params;
  const { status, resolution_notes } = req.body;

  if (!status || !ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Valid status required (${ALLOWED_STATUSES.join(', ')})` });
  }

  const existing = db.prepare('SELECT * FROM pilot_feedback WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pilot feedback ticket not found' });

  // Authorization uses the shared branch-scope model instead of `state` equality.
  //
  // rowInScope reads the caller's OWN branch_id / state / assigned_cities (from the DB row, not
  // from a client-supplied parameter) and compares them against the ticket. Consequences:
  //  - super_admin / all_india: unrestricted, unchanged company-wide access.
  //  - branch_head: the ticket's branch_id must be in the caller's branch set, so a sibling branch
  //    in the same state is now correctly refused (it previously passed on state equality).
  //  - state_head: state scope, as before.
  //  - an unresolvable management scope matches nothing (deny by default), never everything.
  //
  // The tier allow-list on this route is unchanged, so this can only ever narrow access, never
  // broaden it. `pf.branch_id` is the migrated, indexed path; the free-text label remains a
  // transitional fallback inside rowInScope for rows written before the migration.
  if (!rowInScope(req.user, existing)) {
    return res.status(403).json({ error: 'Permission denied: ticket is outside your branch scope' });
  }

  const isResolving = status === 'resolved' || status === 'closed';
  const now = Date.now();

  db.prepare(`
    UPDATE pilot_feedback 
    SET status = ?, 
        resolution_notes = COALESCE(?, resolution_notes),
        resolved_by = CASE WHEN ? THEN ? ELSE resolved_by END,
        resolved_at = CASE WHEN ? THEN ? ELSE resolved_at END
    WHERE id = ?
  `).run(
    status,
    resolution_notes ? String(resolution_notes).trim() : null,
    isResolving ? 1 : 0,
    req.user.id,
    isResolving ? 1 : 0,
    now,
    id
  );

  audit(req.user.id, 'pilot_feedback_status_updated', 'pilot_feedback', id, {
    old_status: existing.status,
    new_status: status,
    resolution_notes: resolution_notes || null,
  });

  const updated = db.prepare(`
    SELECT pf.*, u.name AS resolver_name 
    FROM pilot_feedback pf
    LEFT JOIN users u ON pf.resolved_by = u.id
    WHERE pf.id = ?
  `).get(id);

  if (Number(existing.user_id) !== Number(req.user.id) && (existing.status !== status || resolution_notes)) {
    const word = { open: 'reopened', in_review: 'being looked at', resolved: 'resolved', closed: 'closed' }[status] || status;
    ring('support_request_update', id, [existing.user_id], `Your help request ${id} is ${word}`,
      `${existing.title}${resolution_notes ? ` - IT: ${String(resolution_notes).trim()}` : ''}`.slice(0, 300));
  }

  res.json({
    success: true,
    message: `Ticket ${id} status updated to ${status}`,
    feedback: updated,
  });
});

module.exports = router;

