const crypto = require('crypto');
const express = require('express');
const db = require('../db');

const router = express.Router();

// Same shared-secret pattern as routes/webhook.js (the leads webhook) — reuses the exact same
// env var, since both are "an external system telling the CRM about a new record" and one
// secret to configure on the caller's side is simpler than two.
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const DEV_SECRET = 'technopac-webhook-dev-secret-change-me';
const INSECURE_WEBHOOK_SECRETS = new Set([
  DEV_SECRET,
  'technopac-dev-secret-change-me',
  'replace-with-a-strong-random-32-byte-secret',
  'changeme',
  'change-me',
  'secret',
]);
const rawWebhookSecret = process.env.LEAD_WEBHOOK_SECRET ? String(process.env.LEAD_WEBHOOK_SECRET).trim() : '';
const isSecureProdWebhookSecret = Boolean(rawWebhookSecret && rawWebhookSecret.length >= 16 && !INSECURE_WEBHOOK_SECRETS.has(rawWebhookSecret));
const WEBHOOK_SECRET = IS_PRODUCTION
  ? (isSecureProdWebhookSecret ? rawWebhookSecret : null)
  : (rawWebhookSecret || DEV_SECRET);

function secretMatches(provided) {
  if (!WEBHOOK_SECRET || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(WEBHOOK_SECRET);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function checkSecret(req, res, next) {
  if (!WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Webhook is not configured on this server' });
  }
  const provided = req.query.secret || req.header('X-Webhook-Secret');
  if (!secretMatches(provided)) return res.status(401).json({ error: 'Invalid or missing webhook secret' });
  next();
}

// The account every webhook-created complaint is attributed to as `logged_by` (service_complaints.
// logged_by is NOT NULL REFERENCES users(id) — there's no "no one" option). Seeded once,
// idempotently, in db/index.js alongside the branches seed. Looked up by email on each call
// rather than cached, since this fires rarely (one call per chatbot ticket, not per page load).
function chatbotIntegrationUserId() {
  const row = db.prepare("SELECT id FROM users WHERE email = 'chatbot-integration@technopac.com'").get();
  return row ? row.id : null;
}

// POST /api/service-complaints/webhook?secret=... — the DocIntel AI chatbot forwards a
// general-category Support Ticket here (never spare_parts — that pipeline stays chatbot-side
// for now). Reuses routes/service-complaints.js's own createComplaintRecord, so a webhook-
// created complaint gets the identical auto-assign/notify/audit behavior as one a staff member
// types in by hand — no second business-logic path to keep in sync.
// Body: { name, phone, email, company, source, product, machine_serial_number, state, city, complaint, priority, idempotency_key }
router.post('/', checkSecret, (req, res) => {
  const loggedBy = chatbotIntegrationUserId();
  if (!loggedBy) {
    return res.status(500).json({ error: 'Integration account not provisioned on this server' });
  }

  const payload = {
    ...req.body,
    source: req.body.source || 'DocIntel AI Chatbot',
  };

  // 20 Dec 2026: an incomplete request becomes a ticket in "Verification required"; a storage failure is kept and retried.
  const result = require('../services/service-support').intake(payload.source, payload, loggedBy);
  if (result.queued) return res.status(202).json({ ok: true, id: result.reference, status: 'received', queued: true });
  if (!result.ok) return res.status(result.status).json({ error: result.error });

  const owner = result.row.owner_id ? db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(result.row.owner_id) : null;

  res.status(result.idempotent ? 200 : 201).json({
    ok: true,
    id: result.row.id,
    status: result.row.status,
    owner_id: result.row.owner_id,
    owner_name: owner ? owner.name : null,
    assignment_failure_reason: result.row.assignment_failure_reason,
    assignment_method: result.row.assignment_method,
    sla_due_at: result.row.sla_due_at,
    idempotent: !!result.idempotent,
    ticket: {
      id: result.row.id,
      name: result.row.name,
      company: result.row.company,
      phone: result.row.phone,
      product: result.row.product,
      machine_serial_number: result.row.machine_serial_number,
      status: result.row.status,
      priority: result.row.priority,
      assigned_engineer: owner ? { id: owner.id, name: owner.name } : null,
      assignment_failure_reason: result.row.assignment_failure_reason,
      sla_due_at: result.row.sla_due_at,
      created_at: result.row.created_at,
    },
  });
});

// GET /api/service-complaints/webhook/customer-lookup?phone=...
router.get('/customer-lookup', checkSecret, (req, res) => {
  let phone = (req.query.phone || '').trim();
  if (!phone) return res.status(400).json({ error: 'phone query parameter is required' });

  const cleanDigits = phone.replace(/\D/g, '');
  const variants = Array.from(new Set([
    phone,
    `+${cleanDigits}`,
    cleanDigits,
    phone.replace(/^\s+/, '+'),
    cleanDigits.length === 12 && cleanDigits.startsWith('91') ? cleanDigits.slice(2) : null,
    cleanDigits.length === 10 ? `+91${cleanDigits}` : null,
    cleanDigits.length === 10 ? `91${cleanDigits}` : null,
  ])).filter(Boolean);

  const placeholders = variants.map(() => '?').join(',');
  const lead = db.prepare(`SELECT id, name, company, email, state, city, product FROM leads WHERE phone IN (${placeholders}) ORDER BY created_at DESC LIMIT 1`).get(...variants);
  if (!lead) return res.json({ found: false });
  res.json({ found: true, customer: lead });
});

module.exports = router;
module.exports.chatbotIntegrationUserId = chatbotIntegrationUserId;
