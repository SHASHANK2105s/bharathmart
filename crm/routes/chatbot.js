'use strict';
/**
 * Public website chatbot (no login). 20 Dec 2026, privacy containment (Support Coordinator audit F2):
 *   - nothing about an existing customer is ever sent back: no name, company, e-mail, place, product, serial number or
 *     earlier ticket, and not even whether a phone number is known (the answer is the same for every number);
 *   - the status of a ticket needs BOTH the ticket number and the phone number it was raised with; a wrong phone and an
 *     unknown ticket give the same answer, and repeated wrong phones lock that ticket for a while;
 *   - only the fields of the form are accepted; the reply holds the ticket number and nothing read from linked records;
 *   - all three addresses are rate limited.
 * Staff screens do not use these addresses to fill in customer details.
 */
const express = require('express');
const db = require('../db');
const { chatbotIntegrationUserId } = require('./service-complaints-webhook');

const router = express.Router();

// ---------------------------------------------------------------- limits (in memory, per process)
const DEFAULT_LIMITS = { lookup: 20, ticket: 10, status: 20, windowMs: 60 * 1000, wrongPhone: 5, wrongPhoneWindowMs: 15 * 60 * 1000 };
let limits = { ...DEFAULT_LIMITS };
const windows = new Map();
function hit(key, limit, windowMs) {
  const now = Date.now();
  if (windows.size > 5000) for (const [k, v] of windows) if (now >= v.until) windows.delete(k);
  let w = windows.get(key);
  if (!w || now >= w.until) { w = { n: 0, until: now + windowMs }; windows.set(key, w); }
  w.n += 1;
  return w.n > limit ? Math.max(1, Math.ceil((w.until - now) / 1000)) : 0;
}
const exceeded = (key, limit) => { const w = windows.get(key); return w && Date.now() < w.until && w.n >= limit ? Math.max(1, Math.ceil((w.until - Date.now()) / 1000)) : 0; };
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
function tooMany(res, wait) { res.setHeader('Retry-After', String(wait)); return res.status(429).json({ error: 'Too many requests. Please try again in a little while.', retry_after: wait }); }
const limited = (name) => (req, res, next) => { const wait = hit(`${name}:${clientIp(req)}`, limits[name], limits.windowMs); return wait ? tooMany(res, wait) : next(); };

const last10 = (v) => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };

/** GET /api/chatbot/customer-lookup?phone= - kept so an existing chat widget does not break; it tells nothing. */
router.get('/customer-lookup', limited('lookup'), (req, res) => {
  if (!String(req.query.phone || '').trim()) return res.status(400).json({ error: 'phone parameter is required' });
  return res.json({ ok: true, message: 'Thank you. Please continue with your name and the problem; we match your number to our records after you send the request.' });
});

/** POST /api/chatbot/service-ticket - a customer raises a service request. */
const FIELDS = ['name', 'phone', 'email', 'company', 'product', 'machine_serial_number', 'state', 'city', 'address', 'complaint', 'idempotency_key'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const SOURCES = ['Website Chatbot', 'Website'];
router.post('/service-ticket', limited('ticket'), (req, res) => {
  const loggedBy = chatbotIntegrationUserId();
  if (!loggedBy) return res.status(500).json({ error: 'Integration account not provisioned' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const payload = { source: SOURCES.includes(body.source) ? body.source : 'Website Chatbot' };
  FIELDS.forEach((k) => { if (typeof body[k] === 'string' || typeof body[k] === 'number') payload[k] = String(body[k]); });
  if (PRIORITIES.includes(body.priority)) payload.priority = body.priority;

  // Nothing to work with (no number, no e-mail and no problem) is not a request; anything else is kept, even incomplete.
  if (!last10(payload.phone) && !String(payload.email || '').includes('@') && !String(payload.complaint || '').trim()) return res.status(400).json({ error: 'Please give your phone number and describe the problem.' });
  const result = require('../services/service-support').intake(payload.source, payload, loggedBy);
  if (result.queued) return res.status(202).json({ ok: true, ticket_id: result.reference, id: result.reference, status: 'received', summary: { ticket_number: result.reference, status: 'Received. Our service team will contact you', sla_due_at: null } });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  const row = result.row;
  const label = row.owner_id ? 'Given to a service engineer' : 'Registered. Our service team will contact you';
  return res.status(result.idempotent ? 200 : 201).json({
    ok: true, ticket_id: row.id, id: row.id, status: row.status, sla_due_at: row.sla_due_at, idempotent: !!result.idempotent,
    summary: { ticket_number: row.id, status: label, sla_due_at: row.sla_due_at ? new Date(row.sla_due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null },
  });
});

/** GET /api/chatbot/ticket-status/:id?phone= - the ticket number and the phone number must match. */
const STATUS_LABEL = { new: 'Registered', assigned: 'Given to a service engineer', visit_scheduled: 'Visit booked', in_progress: 'Engineer is working on it', resolved: 'Work finished, waiting for your confirmation', closed: 'Closed' };
router.get('/ticket-status/:id', limited('status'), (req, res) => {
  const id = String(req.params.id || '').trim().toUpperCase();
  const phone = last10(req.query.phone);
  if (!phone) return res.status(400).json({ error: 'Enter the ticket number and the 10-digit phone number used for the request.' });
  const lock = `wrong:${id}`;
  const wait = exceeded(lock, limits.wrongPhone);
  if (wait) return tooMany(res, wait);
  const row = db.prepare('SELECT id, phone, status, created_at, visit_scheduled_date, resolved_at FROM service_complaints WHERE id = ?').get(id);
  if (!row || last10(row.phone) !== phone) {
    hit(lock, limits.wrongPhone, limits.wrongPhoneWindowMs);
    return res.status(404).json({ error: 'No request was found with this ticket number and phone number.' });
  }
  return res.json({ id: row.id, status: row.status, status_label: STATUS_LABEL[row.status] || 'In progress', created_at: row.created_at, visit_scheduled_date: row.visit_scheduled_date || null, resolved_at: row.resolved_at || null });
});

module.exports = router;
module.exports.resetLimits = (over = {}) => { windows.clear(); limits = { ...DEFAULT_LIMITS, ...over }; };
