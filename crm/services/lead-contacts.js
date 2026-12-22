'use strict';
/**
 * Contact persons on an enquiry (7 Nov 2026, gap analysis: MNC CRMs keep several people per customer: buyer, plant
 * head, accounts). The enquiry's own name / phone / e-mail stay the main contact; these are the other people.
 * Table lead_contacts (additive). Removing a contact keeps the row (removed_at) for the audit trail.
 */
const db = require('../db');

let ready = false;
function ensureTable() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS lead_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT,
    phone TEXT,
    email TEXT,
    notes TEXT,
    created_by INTEGER,
    created_at INTEGER NOT NULL,
    updated_by INTEGER,
    updated_at INTEGER,
    removed_by INTEGER,
    removed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_lead_contacts_lead ON lead_contacts(lead_id, removed_at);`);
  ready = true;
}

const MAX_PER_LEAD = 20;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(body) {
  const b = body || {};
  const out = {};
  const errors = [];
  const text = (v, max) => (v === undefined || v === null ? undefined : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
  out.name = text(b.name, 80);
  out.role = text(b.role, 60);
  out.notes = text(b.notes, 300);
  if (b.phone !== undefined && b.phone !== null && String(b.phone).trim() !== '') {
    const digits = String(b.phone).replace(/\D/g, '');
    const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
    if (local.length === 10 && /^[6-9]/.test(local)) out.phone = local;
    else if (digits.length >= 8 && digits.length <= 15) out.phone = `+${digits}`;
    else errors.push('Enter a valid phone number (10-digit mobile, or with country code).');
  } else if (b.phone !== undefined) out.phone = null;
  if (b.email !== undefined && b.email !== null && String(b.email).trim() !== '') {
    const e = String(b.email).trim().toLowerCase();
    if (!EMAIL.test(e) || e.length > 120) errors.push('Enter a valid e-mail address.'); else out.email = e;
  } else if (b.email !== undefined) out.email = null;
  return { values: out, errors };
}

function list(leadId) {
  ensureTable();
  return db.prepare(`SELECT c.id, c.lead_id, c.name, c.role, c.phone, c.email, c.notes, c.created_at, c.updated_at, u.name AS added_by
    FROM lead_contacts c LEFT JOIN users u ON u.id = c.created_by WHERE c.lead_id = ? AND c.removed_at IS NULL ORDER BY c.id`).all(leadId);
}

function fail(status, error) { const e = new Error(error); e.status = status; throw e; }

function add(leadId, body, user) {
  ensureTable();
  const { values, errors } = clean(body);
  if (!values.name) errors.unshift('Enter the contact person\'s name.');
  if (!values.phone && !values.email && !errors.length) errors.push('Give a phone number or an e-mail address.');
  if (errors.length) fail(400, errors.join(' '));
  const n = db.prepare('SELECT COUNT(*) n FROM lead_contacts WHERE lead_id = ? AND removed_at IS NULL').get(leadId).n;
  if (n >= MAX_PER_LEAD) fail(400, `An enquiry can have up to ${MAX_PER_LEAD} contact persons.`);
  const dup = db.prepare(`SELECT id FROM lead_contacts WHERE lead_id = ? AND removed_at IS NULL AND ((? IS NOT NULL AND phone = ?) OR (? IS NOT NULL AND email = ?))`)
    .get(leadId, values.phone || null, values.phone || null, values.email || null, values.email || null);
  if (dup) fail(409, 'This person is already in the contact list.');
  const now = Date.now();
  const r = db.prepare('INSERT INTO lead_contacts (lead_id, name, role, phone, email, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(leadId, values.name, values.role || null, values.phone || null, values.email || null, values.notes || null, user.id, now);
  return db.prepare('SELECT * FROM lead_contacts WHERE id = ?').get(r.lastInsertRowid);
}

function update(leadId, id, body, user) {
  ensureTable();
  const row = db.prepare('SELECT * FROM lead_contacts WHERE id = ? AND lead_id = ? AND removed_at IS NULL').get(id, leadId);
  if (!row) fail(404, 'Contact not found');
  const { values, errors } = clean(body);
  if (values.name === '') errors.unshift('Enter the contact person\'s name.');
  const next = { ...row, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) };
  if (!next.phone && !next.email) errors.push('Give a phone number or an e-mail address.');
  if (errors.length) fail(400, errors.join(' '));
  db.prepare('UPDATE lead_contacts SET name = ?, role = ?, phone = ?, email = ?, notes = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .run(next.name, next.role || null, next.phone || null, next.email || null, next.notes || null, user.id, Date.now(), id);
  return { before: row, after: db.prepare('SELECT * FROM lead_contacts WHERE id = ?').get(id) };
}

function remove(leadId, id, user) {
  ensureTable();
  const row = db.prepare('SELECT * FROM lead_contacts WHERE id = ? AND lead_id = ? AND removed_at IS NULL').get(id, leadId);
  if (!row) fail(404, 'Contact not found');
  db.prepare('UPDATE lead_contacts SET removed_by = ?, removed_at = ? WHERE id = ?').run(user.id, Date.now(), id);
  return row;
}

module.exports = { ensureTable, list, add, update, remove, clean, MAX_PER_LEAD };
