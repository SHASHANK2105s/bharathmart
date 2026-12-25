const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { awardPoints, getPointValue } = require('./rewards');

const router = express.Router();
const publicRouter = express.Router();

function isValidPublicToken(token) {
  return /^[a-f0-9]{48}$/.test(String(token || ''));
}

// In-memory sliding rate limiting stores for public feedback endpoints
const publicFeedbackRateLimits = {
  ipGetWindows: new Map(),
  ipPostWindows: new Map(),
  failedTokenAttempts: new Map(),
};

let rateLimitConfig = {
  getLimit: 60,
  getWindowMs: 60 * 1000,
  postLimit: 10,
  postWindowMs: 60 * 1000,
  invalidTokenLimit: 15,
  invalidTokenWindowMs: 5 * 60 * 1000,
};

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return String(forwarded).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || '127.0.0.1';
}

function checkRateLimit(map, key, limit, windowMs) {
  const now = Date.now();
  let entry = map.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { count: 1, windowStart: now };
    map.set(key, entry);
    return { allowed: true, remaining: limit - 1, retryAfter: 0, entry };
  }
  if (entry.count >= limit) {
    const retryAfter = Math.ceil((entry.windowStart + windowMs - now) / 1000);
    return { allowed: false, remaining: 0, retryAfter: Math.max(1, retryAfter), entry };
  }
  entry.count++;
  return { allowed: true, remaining: limit - entry.count, retryAfter: 0, entry };
}

function recordInvalidAttempt(ip) {
  const now = Date.now();
  let entry = publicFeedbackRateLimits.failedTokenAttempts.get(ip);
  if (!entry || now - entry.windowStart >= rateLimitConfig.invalidTokenWindowMs) {
    publicFeedbackRateLimits.failedTokenAttempts.set(ip, { count: 1, windowStart: now });
  } else {
    entry.count++;
  }
}

// Customer links are bearer tokens with 192 bits of entropy. Keep these endpoints before the
// staff authentication middleware; the customer page receives no internal record identifiers.
publicRouter.get('/public/:token', (req, res) => {
  const ip = getClientIp(req);
  const getRate = checkRateLimit(publicFeedbackRateLimits.ipGetWindows, ip, rateLimitConfig.getLimit, rateLimitConfig.getWindowMs);
  if (!getRate.allowed) {
    res.setHeader('Retry-After', String(getRate.retryAfter));
    return res.status(429).json({ error: 'Too many feedback requests. Please try again later.', retry_after: getRate.retryAfter });
  }

  const failedTokenRate = checkRateLimit(publicFeedbackRateLimits.failedTokenAttempts, ip, rateLimitConfig.invalidTokenLimit, rateLimitConfig.invalidTokenWindowMs);
  if (!failedTokenRate.allowed) {
    res.setHeader('Retry-After', String(failedTokenRate.retryAfter));
    return res.status(429).json({ error: 'Too many invalid feedback link attempts. Please try again later.', retry_after: failedTokenRate.retryAfter });
  }

  if (!isValidPublicToken(req.params.token)) {
    recordInvalidAttempt(ip);
    return res.status(404).json({ error: 'Feedback link not found' });
  }

  const row = db.prepare(`
    SELECT f.kind, f.status, f.requested_at, COALESCE(l.name, sc.name) AS customer_name
    FROM feedback_requests f
    LEFT JOIN leads l ON l.id = f.lead_id
    LEFT JOIN service_complaints sc ON f.entity_type = 'service_complaint' AND sc.id = f.entity_id
    WHERE f.public_token = ?
  `).get(req.params.token);

  if (!row) {
    recordInvalidAttempt(ip);
    return res.status(404).json({ error: 'Feedback link not found or expired' });
  }

  res.json({
    success: true,
    status: row.status,
    customer_name: row.customer_name || null,
    kind: row.kind,
    submitted: row.status === 'submitted'
  });
});

publicRouter.post('/public/:token', (req, res) => {
  const ip = getClientIp(req);
  const postRate = checkRateLimit(publicFeedbackRateLimits.ipPostWindows, ip, rateLimitConfig.postLimit, rateLimitConfig.postWindowMs);
  if (!postRate.allowed) {
    res.setHeader('Retry-After', String(postRate.retryAfter));
    return res.status(429).json({ error: 'Too many feedback submissions. Please try again later.', retry_after: postRate.retryAfter });
  }

  if (!isValidPublicToken(req.params.token)) {
    recordInvalidAttempt(ip);
    return res.status(404).json({ error: 'Feedback link not found' });
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const rating = Number(req.body && req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Please choose a rating from 1 to 5 stars.' });
  }

  const rawComment = (req.body && req.body.comment);
  if (typeof rawComment === 'string' && rawComment.length > 5000) {
    return res.status(400).json({ error: 'Feedback comment cannot exceed 5000 characters.' });
  }
  const comment = String(rawComment || '').trim().slice(0, 2000);

  const feedback = db.prepare('SELECT * FROM feedback_requests WHERE public_token = ?').get(req.params.token);
  if (!feedback) {
    recordInvalidAttempt(ip);
    return res.status(404).json({ error: 'Feedback link not found or expired' });
  }
  if (feedback.status === 'submitted') return res.status(409).json({ error: 'Feedback has already been submitted' });

  const submittedAt = Date.now();
  const result = db.prepare(`
    UPDATE feedback_requests
    SET rating = ?, comment = ?, status = 'submitted', submitted_at = ?
    WHERE id = ? AND status = 'pending'
  `).run(rating, comment, submittedAt, feedback.id);
  if (!result.changes) return res.status(409).json({ error: 'Feedback has already been submitted' });
  require('../services/service-support').onFeedback(feedback, rating, comment); // low service rating -> Service Manager

  if (rating >= 4) {
    let pointOwner = null;
    if (feedback.entity_type === 'service_complaint') {
      const complaint = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(feedback.entity_id);
      if (complaint) pointOwner = complaint.owner_id;
    } else if (feedback.entity_type === 'service_visit') {
      const visit = db.prepare('SELECT owner_id FROM service_visits WHERE id = ?').get(feedback.entity_id);
      if (visit) pointOwner = visit.owner_id;
    } else if (feedback.lead_id) {
      const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(feedback.lead_id);
      if (lead) pointOwner = lead.owner_id;
    }
    if (pointOwner) awardPoints(pointOwner, getPointValue('positive_feedback'), 'positive_feedback', 'feedback_request', feedback.id);
  }

  res.json({ success: true, message: 'Thank you. Your feedback has been recorded.' });
});

router.use(requireAuth);

const KINDS = ['lead_closed', 'service_completed', 'amc_completed'];

// Called from other routers at the moment a lead closes won, a service visit completes,
// or (via runAmcCompletionSweep below) an AMC contract's term ends. Dedups on
// (kind, entity_type, entity_id) so re-triggering the same event is a no-op.
function requestFeedback(kind, entityType, entityId, leadId) {
  let targetLeadId = leadId;
  if (!targetLeadId && entityType === 'service_complaint') {
    const c = db.prepare('SELECT lead_id FROM service_complaints WHERE id = ?').get(entityId);
    if (c && c.lead_id) targetLeadId = c.lead_id;
  }
  // Keep unlinked service complaints in the feedback flow without inventing a pre-sales lead.
  if (!targetLeadId && entityType !== 'service_complaint') return false;
  // Business rule (15 Oct 2026): an unlinked complaint gets a feedback request only when the
  // complaint itself carries a customer contact to send it to.
  if (!targetLeadId && entityType === 'service_complaint') {
    const contact = db.prepare('SELECT phone, email FROM service_complaints WHERE id = ?').get(entityId);
    const hasContact = contact && (String(contact.phone || '').trim() || String(contact.email || '').trim());
    if (!hasContact) return false;
  }
  const info = db.prepare(`INSERT OR IGNORE INTO feedback_requests
    (kind, entity_type, entity_id, lead_id, public_token, status, requested_at)
    VALUES (?,?,?,?, lower(hex(randomblob(24))), 'pending', ?)`).run(kind, entityType, entityId, targetLeadId || null, Date.now());
  if (info.changes) console.log(`[FEEDBACK] Requested ${kind} feedback for ${entityType} ${entityId} (lead ${targetLeadId})`);
  return info.changes > 0;
}

// AMC-completed: no explicit "mark AMC done" action exists, so a contract is considered
// complete once its term has run out. Called on a timer from server.js.
function runAmcCompletionSweep() {
  const now = Date.now();
  const rows = db.prepare('SELECT * FROM amc WHERE expiry_date <= ?').all(now);
  let created = 0;
  rows.forEach((amc) => {
    if (requestFeedback('amc_completed', 'amc', amc.id, amc.lead_id)) created++;
  });
  return created;
}

// GET /api/feedback?status=pending — scoped the same way every other per-lead list in the app
// is (visibleLeadsFilter), reusing it here — found in the P1 audit that this previously used
// the coarse `role==='staff'` check alone, which under-showed a State Head/Branch Head/Sales
// Manager to only feedback for leads they personally own, not their whole team's, unlike every
// other list endpoint. Lazy import avoids the leads.js -> feedback.js -> leads.js startup
// cycle (leads.js requires feedback.js for requestFeedback) — same pattern already used in
// middleware/auth.js's requirePasswordChanged and routes/rewards.js's POST /.
router.get('/', (req, res) => {
  const { visibleLeadsFilter, MANAGEMENT_TIERS, managementScopeAllows } = require('./leads');
  let rows = db.prepare(`
    SELECT f.*, l.name as lead_name, sc.name AS service_customer_name FROM feedback_requests f
    LEFT JOIN leads l ON l.id = f.lead_id
    LEFT JOIN service_complaints sc ON f.entity_type = 'service_complaint' AND sc.id = f.entity_id
    ORDER BY f.requested_at DESC
  `).all();
  if (req.user.role !== 'admin') {
    const visibleLeadIds = new Set(require('./leads').readVisibleLeads(req.user, 'rowid').map((l) => l.id));
    rows = rows.filter((r) => {
      if (r.lead_id && visibleLeadIds.has(r.lead_id)) return true;
      if (r.entity_type !== 'service_complaint') return false;
      const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(r.entity_id);
      if (!complaint) return false;
      if (Number(complaint.owner_id) === Number(req.user.id) || Number(complaint.logged_by) === Number(req.user.id)) return true;
      return MANAGEMENT_TIERS.includes(req.user.tier) && managementScopeAllows(req.user, complaint.state, complaint);
    });
  }
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  res.json(rows);
});

// POST /:id/submit — capture the customer's rating (1-5) + comment. Found during the CRM-wide
// audit: this had no ownership check at all — any staff member could submit feedback for any
// lead's feedback request, fraudulently awarding another rep's points and permanently
// consuming the one legitimate submission slot (status flips to 'submitted' either way). Now
// gated the same way GET / already scopes its own list (role==='staff' -&gt; must own the lead).
router.post('/:id/submit', (req, res) => {
  const f = db.prepare('SELECT * FROM feedback_requests WHERE id = ?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'Feedback request not found' });
  if (req.user.role === 'staff') {
    let allowed = false;
    const lead = f.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(f.lead_id) : null;
    if (lead && lead.owner_id === req.user.id) allowed = true;
    if (f.entity_type === 'service_complaint') {
      const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(f.entity_id);
      if (complaint && (complaint.owner_id === req.user.id || complaint.logged_by === req.user.id)) allowed = true;
    }
    if (f.entity_type === 'service_visit') {
      const visit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(f.entity_id);
      if (visit && visit.owner_id === req.user.id) allowed = true;
    }
    const { MANAGEMENT_TIERS, visibleLeadsFilter } = require('./leads');
    if (!allowed && MANAGEMENT_TIERS.includes(req.user.tier)) {
      if (lead && visibleLeadsFilter([lead], req.user).length > 0) allowed = true;
      else if (req.user.access_scope === 'all_india') allowed = true;
    }
    if (!allowed) {
      return res.status(403).json({ error: 'This feedback request is outside your access scope' });
    }
  }
  if (f.status === 'submitted') return res.status(409).json({ error: 'Feedback already submitted' });

  const rating = parseInt(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'rating must be an integer from 1 to 5' });
  }

  db.prepare("UPDATE feedback_requests SET rating = ?, comment = ?, status = 'submitted', submitted_at = ? WHERE id = ?")
    .run(rating, req.body.comment || '', Date.now(), f.id);
  require('../services/service-support').onFeedback(f, rating, req.body.comment || '');

  if (rating >= 4) {
    let pointOwner = null;
    if (f.entity_type === 'service_complaint') {
      const complaint = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(f.entity_id);
      if (complaint && complaint.owner_id) pointOwner = complaint.owner_id;
    } else if (f.entity_type === 'service_visit') {
      const visit = db.prepare('SELECT owner_id FROM service_visits WHERE id = ?').get(f.entity_id);
      if (visit && visit.owner_id) pointOwner = visit.owner_id;
    }
    if (!pointOwner && f.lead_id) {
      const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(f.lead_id);
      if (lead && lead.owner_id) pointOwner = lead.owner_id;
    }
    if (pointOwner) {
      awardPoints(pointOwner, getPointValue('positive_feedback'), 'positive_feedback', 'feedback_request', f.id);
    }
  }

  res.json(db.prepare('SELECT * FROM feedback_requests WHERE id = ?').get(f.id));
});

// GET /reports/summary — response rate, average rating overall + per kind, distribution, recent comments
router.get('/reports/summary', requireAdmin, (req, res) => {
  const all = db.prepare('SELECT * FROM feedback_requests').all();
  const submitted = all.filter((r) => r.status === 'submitted');
  const avg = (rows) => (rows.length ? +(rows.reduce((s, r) => s + r.rating, 0) / rows.length).toFixed(2) : null);

  const byKind = {};
  KINDS.forEach((kind) => {
    const rows = submitted.filter((r) => r.kind === kind);
    byKind[kind] = { requested: all.filter((r) => r.kind === kind).length, submitted: rows.length, avg_rating: avg(rows) };
  });

  res.json({
    total_requested: all.length,
    total_submitted: submitted.length,
    response_rate: all.length ? +((submitted.length / all.length) * 100).toFixed(1) : 0,
    overall_avg_rating: avg(submitted),
    by_kind: byKind,
    rating_distribution: [1, 2, 3, 4, 5].map((star) => ({ star, count: submitted.filter((r) => r.rating === star).length })),
    recent_comments: submitted.filter((r) => r.comment).sort((a, b) => b.submitted_at - a.submitted_at).slice(0, 10)
      .map((r) => ({ kind: r.kind, rating: r.rating, comment: r.comment, submitted_at: r.submitted_at })),
  });
});

module.exports = router;
module.exports.requestFeedback = requestFeedback;
module.exports.runAmcCompletionSweep = runAmcCompletionSweep;
module.exports.publicRouter = publicRouter;
module.exports.resetPublicRateLimits = () => {
  publicFeedbackRateLimits.ipGetWindows.clear();
  publicFeedbackRateLimits.ipPostWindows.clear();
  publicFeedbackRateLimits.failedTokenAttempts.clear();
};
module.exports.setPublicRateLimitConfig = (cfg) => {
  rateLimitConfig = { ...rateLimitConfig, ...cfg };
};
module.exports.getPublicRateLimitConfig = () => ({ ...rateLimitConfig });

