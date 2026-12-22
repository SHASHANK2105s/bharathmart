'use strict';

// Two-party arrival/departure confirmation for Sales Engineer customer visits.
// Codes are never stored or logged in plaintext. Delivery is only reported successful when the
// configured WhatsApp Cloud API accepts both independently generated recipient codes.
const crypto = require('crypto');
const db = require('../db');
const { sendWhatsApp } = require('./notify');

const TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const RESEND_WAIT_MS = 30 * 1000;
const MAX_REQUESTS_PER_HOUR = 5;

function ensureSchema() {
  db.exec(`CREATE TABLE IF NOT EXISTS field_visit_otp_challenges (
    id TEXT PRIMARY KEY,
    visit_id TEXT NOT NULL,
    phase TEXT NOT NULL CHECK (phase IN ('check_in','check_out')),
    owner_id INTEGER NOT NULL,
    customer_code_hash TEXT NOT NULL,
    engineer_code_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','expired','delivery_failed','locked')),
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    customer_sent_at INTEGER,
    engineer_sent_at INTEGER,
    verified_at INTEGER,
    FOREIGN KEY(visit_id) REFERENCES service_visits(id),
    FOREIGN KEY(owner_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_field_visit_otp_visit ON field_visit_otp_challenges(visit_id, phase, created_at);`);
  const cols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
  const add = (name, sql) => { if (!cols.includes(name)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${sql}`); };
  add('check_in_verified_at', 'check_in_verified_at INTEGER');
  add('check_out_verified_at', 'check_out_verified_at INTEGER');
  add('otp_time_ms', 'otp_time_ms INTEGER');
}

function keyedHash(challengeId, code, recipient) {
  const { SECRET } = require('../middleware/auth');
  const key = process.env.JWT_SECRET || SECRET;
  return crypto.createHmac('sha256', key).update(`${challengeId}:${recipient}:${code}`).digest();
}
function equalCode(expectedHex, challengeId, code, recipient) {
  const expected = Buffer.from(String(expectedHex || ''), 'hex');
  const actual = keyedHash(challengeId, code, recipient);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
function phone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  if (d.length === 10) return `91${d}`;
  return /^91[6-9]\d{9}$/.test(d) ? d : null;
}

async function request({ visit, user, phase }) {
  ensureSchema();
  if (!['check_in', 'check_out'].includes(phase)) return { status: 400, body: { error: 'Choose arrival or departure verification.' } };
  if (!process.env.WA_ACCESS_TOKEN || !process.env.WA_PHONE_NUMBER_ID || !process.env.WA_TEMPLATE_VISIT_OTP) {
    return { status: 503, body: { error: 'Visit OTP delivery is not configured. Ask the CRM administrator to connect WhatsApp and approve the Technopac visit OTP template before recording this visit.', code: 'VISIT_OTP_DELIVERY_NOT_CONFIGURED' } };
  }
  const customerNumber = phone(visit.customer_phone);
  const engineerNumber = phone(user.business_mobile_number);
  if (!customerNumber) return { status: 409, body: { error: 'This customer has no valid mobile number. Update the customer contact before starting OTP verification.', code: 'VISIT_CUSTOMER_PHONE_MISSING' } };
  if (!engineerNumber) return { status: 409, body: { error: 'Your registered work mobile number is missing or invalid. Ask the administrator to update your employee contact before starting OTP verification.', code: 'VISIT_ENGINEER_PHONE_MISSING' } };

  const id = crypto.randomUUID();
  const now = Date.now();
  const previous = db.prepare('SELECT created_at FROM field_visit_otp_challenges WHERE visit_id=? AND phase=? ORDER BY created_at DESC LIMIT 1').get(visit.id, phase);
  if (previous && now - Number(previous.created_at) < RESEND_WAIT_MS) {
    return { status: 429, body: { error: 'Please wait 30 seconds before requesting new visit codes.', code: 'VISIT_OTP_RESEND_COOLDOWN' } };
  }
  const requests = db.prepare('SELECT COUNT(*) AS n FROM field_visit_otp_challenges WHERE visit_id=? AND phase=? AND created_at>?').get(visit.id, phase, now - 60 * 60 * 1000).n;
  if (requests >= MAX_REQUESTS_PER_HOUR) return { status: 429, body: { error: 'Too many code requests for this visit. Wait one hour or ask the CRM administrator to review it.', code: 'VISIT_OTP_RATE_LIMIT' } };
  const customerCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const engineerCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const expires = now + TTL_MS;
  const eventLabel = phase === 'check_in' ? 'site arrival' : 'site departure';
  db.prepare("UPDATE field_visit_otp_challenges SET status='expired' WHERE visit_id=? AND phase=? AND status='pending'").run(visit.id, phase);
  db.prepare(`INSERT INTO field_visit_otp_challenges
    (id, visit_id, phase, owner_id, customer_code_hash, engineer_code_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, visit.id, phase, user.id, keyedHash(id, customerCode, 'customer').toString('hex'), keyedHash(id, engineerCode, 'engineer').toString('hex'), now, expires);

  const template = { name: process.env.WA_TEMPLATE_VISIT_OTP, language: process.env.WA_TEMPLATE_LANG || 'en', params: [customerCode, eventLabel, visit.id] };
  const engineerTemplate = { ...template, params: [engineerCode, eventLabel, visit.id] };
  const [customerDelivery, engineerDelivery] = await Promise.all([
    sendWhatsApp({ to: customerNumber, template }),
    sendWhatsApp({ to: engineerNumber, template: engineerTemplate }),
  ]);
  const sentAt = Date.now();
  if (!customerDelivery.sent || !engineerDelivery.sent) {
    db.prepare("UPDATE field_visit_otp_challenges SET status='delivery_failed' WHERE id=? AND status='pending'").run(id);
    return { status: 503, body: { error: 'The arrival/departure code could not be delivered to both the customer and your work mobile. Check both phone numbers and WhatsApp delivery, then request new codes. No visit time was recorded.', code: 'VISIT_OTP_DELIVERY_FAILED' } };
  }
  db.prepare('UPDATE field_visit_otp_challenges SET customer_sent_at=?, engineer_sent_at=? WHERE id=?').run(sentAt, sentAt, id);
  return { status: 200, body: { challenge_id: id, phase, expires_at: expires, delivery: 'whatsapp_to_customer_and_engineer' } };
}

function verify({ visitId, userId, phase, challengeId, customerCode, engineerCode, now = Date.now() }) {
  ensureSchema();
  const c = db.prepare('SELECT * FROM field_visit_otp_challenges WHERE id=? AND visit_id=? AND phase=? AND owner_id=?').get(challengeId, visitId, phase, userId);
  if (!c) return { error: 'Request new verification codes; this code request does not match the visit.' };
  if (c.status !== 'pending') return { error: c.status === 'expired' ? 'These codes have expired. Request new codes.' : 'These codes can no longer be used. Request new codes.' };
  if (now > Number(c.expires_at)) {
    db.prepare("UPDATE field_visit_otp_challenges SET status='expired' WHERE id=?").run(c.id);
    return { error: 'These codes have expired. Request new codes.' };
  }
  const customer = String(customerCode || '').trim(); const engineer = String(engineerCode || '').trim();
  const good = /^\d{6}$/.test(customer) && /^\d{6}$/.test(engineer)
    && equalCode(c.customer_code_hash, c.id, customer, 'customer')
    && equalCode(c.engineer_code_hash, c.id, engineer, 'engineer');
  if (!good) {
    const attempts = Number(c.attempts) + 1;
    db.prepare('UPDATE field_visit_otp_challenges SET attempts=?, status=? WHERE id=?').run(attempts, attempts >= MAX_ATTEMPTS ? 'locked' : 'pending', c.id);
    return { error: attempts >= MAX_ATTEMPTS ? 'Too many wrong attempts. Request new codes.' : `The ${!/^\d{6}$/.test(customer) || !equalCode(c.customer_code_hash, c.id, customer, 'customer') ? 'customer' : 'engineer'} code is incorrect. Check it and try again.`, locked: attempts >= MAX_ATTEMPTS };
  }
  const result = db.prepare("UPDATE field_visit_otp_challenges SET status='verified', verified_at=? WHERE id=? AND status='pending'").run(now, c.id);
  if (!result.changes) return { error: 'These codes have already been used. Request new codes.' };
  return { verified_at: now };
}

module.exports = { ensureSchema, request, verify, TTL_MS, MAX_ATTEMPTS };
