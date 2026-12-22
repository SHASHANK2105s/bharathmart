const express = require('express');
const db = require('../db');
const { createComplaintRecord } = require('./service-complaints');
const { chatbotIntegrationUserId } = require('./service-complaints-webhook');

const router = express.Router();

function requireChatbotAuthInProd(req, res, next) {
  const configured = (process.env.CHATBOT_API_SECRET || process.env.LEAD_WEBHOOK_SECRET || '').trim();
  if (configured) {
    const provided = req.headers['x-chatbot-secret'] || req.headers['x-webhook-secret'] || '';
    if (provided === configured) return next();
    if (process.env.NODE_ENV === 'production') {
      return res.status(401).json({ error: 'Unauthorized chatbot integration call' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    return res.status(503).json({ error: 'CHATBOT_API_SECRET is not configured in production' });
  }
  return next();
}

router.use(requireChatbotAuthInProd);

/**
 * GET /api/chatbot/customer-lookup?phone=...
 * Allows customer or chatbot widget to lookup existing customer information by phone.
 */
router.get('/customer-lookup', (req, res) => {
  let phone = (req.query.phone || '').trim();
  if (!phone) return res.status(400).json({ error: 'phone parameter is required' });

  // Handle URL '+' space decoding and standard 10/12-digit format variants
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
  const lead = db.prepare(`
    SELECT id, name, company, email, phone, state, city, product
    FROM leads
    WHERE phone IN (${placeholders})
    ORDER BY created_at DESC
    LIMIT 1
  `).get(...variants);

  if (!lead) {
    return res.json({ found: false });
  }

  // Find any previous complaints for this customer
  const complaints = db.prepare(`
    SELECT id, product, machine_serial_number, status, created_at
    FROM service_complaints
    WHERE phone IN (${placeholders})
    ORDER BY created_at DESC
    LIMIT 3
  `).all(...variants);

  res.json({
    found: true,
    customer: {
      id: lead.id,
      name: lead.name,
      company: lead.company,
      email: lead.email,
      phone: lead.phone,
      state: lead.state,
      city: lead.city,
      product: lead.product,
    },
    recent_tickets: complaints,
  });
});

/**
 * POST /api/chatbot/service-ticket
 * Allows website visitors / customers to raise a service complaint directly from chatbot.
 */
router.post('/service-ticket', (req, res) => {
  const loggedBy = chatbotIntegrationUserId();
  if (!loggedBy) {
    return res.status(500).json({ error: 'Integration account not provisioned' });
  }

  const payload = {
    ...req.body,
    source: req.body.source || 'Website Chatbot',
  };

  const result = createComplaintRecord(payload, loggedBy);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  const owner = result.row.owner_id
    ? db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(result.row.owner_id)
    : null;

  res.status(result.idempotent ? 200 : 201).json({
    ok: true,
    ticket_id: result.row.id,
    id: result.row.id,
    status: result.row.status,
    owner_name: owner ? owner.name : null,
    sla_due_at: result.row.sla_due_at,
    assignment_failure_reason: result.row.assignment_failure_reason,
    idempotent: !!result.idempotent,
    summary: {
      ticket_number: result.row.id,
      customer_name: result.row.name,
      company: result.row.company,
      phone: result.row.phone,
      product: result.row.product,
      machine_serial_number: result.row.machine_serial_number,
      state: result.row.state,
      city: result.row.city,
      priority: result.row.priority,
      status: result.row.status === 'assigned' ? 'Assigned to Service Specialist' : 'Registered (Pending Allocation)',
      assigned_engineer: owner ? owner.name : 'Regional Manager Alerted',
      sla_due_at: result.row.sla_due_at ? new Date(result.row.sla_due_at).toLocaleString('en-IN') : null,
    },
  });
});

/**
 * GET /api/chatbot/ticket-status/:id
 * Allows customer to check status of their ticket SC-XXXX by ticket ID and phone.
 */
router.get('/ticket-status/:id', (req, res) => {
  const id = (req.params.id || '').trim();
  const phone = (req.query.phone || '').trim();

  let complaint = null;
  if (phone) {
    complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ? AND phone = ?').get(id, phone);
  } else if (process.env.NODE_ENV === 'production') {
    return res.status(400).json({ error: 'phone parameter is required' });
  } else {
    complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id);
  }

  if (!complaint) {
    return res.status(404).json({ error: 'Service ticket not found' });
  }

  const owner = complaint.owner_id
    ? db.prepare('SELECT name FROM users WHERE id = ?').get(complaint.owner_id)
    : null;

  res.json({
    id: complaint.id,
    status: complaint.status,
    product: complaint.product,
    created_at: complaint.created_at,
    assigned_engineer: owner ? owner.name : null,
    visit_scheduled_date: complaint.visit_scheduled_date,
    resolved_at: complaint.resolved_at,
  });
});

module.exports = router;
