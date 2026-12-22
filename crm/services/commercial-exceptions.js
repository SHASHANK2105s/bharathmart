'use strict';

/**
 * Super Admin 2.1: "Approve exceptional discounts, credit terms, refunds and commercial deviations."
 * Discounts already have their own approval chain (services/rbac-discount-engine.js). This service covers the
 * other three: a request raised against an order by someone allowed to work on orders or payments, decided
 * ONLY by a Super Admin with a written reason, with full history, audit and notifications.
 *
 * No thresholds, percentages or terms are invented here: the requester states the amount / terms, and the
 * decision is the Super Admin's. Nothing in this service changes the order itself; an approved exception is
 * the recorded authority for the person who then applies it in the normal workflow.
 */

const db = require('../db');
const { audit } = require('../routes/audit-log');
const { checkModulePermission } = require('./rbac-discount-engine');

const TYPES = {
  credit_terms: 'Exceptional credit terms',
  refund: 'Refund',
  commercial_deviation: 'Commercial deviation',
};
const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS commercial_exceptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      order_id TEXT NOT NULL,
      amount REAL,
      requested_terms TEXT,
      justification TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requested_by INTEGER NOT NULL,
      requested_at INTEGER NOT NULL,
      decided_by INTEGER,
      decided_at INTEGER,
      decision_reason TEXT,
      FOREIGN KEY(requested_by) REFERENCES users(id),
      FOREIGN KEY(decided_by) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_commercial_exceptions_status ON commercial_exceptions(status, requested_at);
    CREATE INDEX IF NOT EXISTS idx_commercial_exceptions_order ON commercial_exceptions(order_id);
    CREATE TABLE IF NOT EXISTS commercial_exception_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exception_id INTEGER NOT NULL,
      actor_id INTEGER,
      event TEXT NOT NULL,
      note TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(exception_id) REFERENCES commercial_exceptions(id)
    );
  `);
  schemaReady = true;
}

function fail(status, message, code) { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; }
const isSuperAdmin = (u) => Boolean(u) && u.tier === 'super_admin';
function canRequest(u) {
  return checkModulePermission(u, 'order_management', 'C') || checkModulePermission(u, 'accounts_payments', 'E');
}
function cleanText(v, max) { if (v === undefined || v === null) return null; const s = String(v).trim(); return s ? s : null; }

function addEvent(id, actorId, event, note) {
  db.prepare('INSERT INTO commercial_exception_events (exception_id, actor_id, event, note, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, actorId || null, event, note || null, Date.now());
}

// The notifications table is unique on (type, entity_type, entity_id, day_offset) and has no user column in
// that key, so each recipient gets its own day_offset (its user id) to avoid collisions.
function notify(userId, type, exceptionId, title, message, leadId) {
  try {
    db.prepare(`INSERT OR IGNORE INTO notifications (type, entity_type, entity_id, day_offset, user_id, lead_id, title, message, status, sent_at)
      VALUES (?, 'commercial_exception', ?, ?, ?, ?, ?, ?, 'sent', ?)`)
      .run(type, String(exceptionId), Number(userId), userId, leadId || null, title, message || null, Date.now());
  } catch (_) { /* a notification must never block the request itself */ }
}

function decorate(row) {
  if (!row) return row;
  const names = db.prepare('SELECT id, name FROM users WHERE id IN (?, ?)').all(row.requested_by || 0, row.decided_by || 0);
  const nameOf = (id) => (names.find((n) => Number(n.id) === Number(id)) || {}).name || null;
  const order = db.prepare('SELECT o.id, o.lead_id, o.item, o.amount, o.stage, l.name AS customer_name, l.company AS customer_company FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(row.order_id);
  return {
    ...row,
    type_label: TYPES[row.type] || row.type,
    requested_by_name: nameOf(row.requested_by),
    decided_by_name: nameOf(row.decided_by),
    order: order || null,
  };
}

function getRow(id) { ensureSchema(); return db.prepare('SELECT * FROM commercial_exceptions WHERE id = ?').get(Number(id)); }

function createRequest(actor, body = {}, { visibleOrder }) {
  ensureSchema();
  if (!canRequest(actor)) fail(403, 'Your role cannot raise commercial exception requests');
  const type = String(body.type || '');
  if (!TYPES[type]) fail(400, `Type must be one of: ${Object.keys(TYPES).join(', ')}`);
  const orderId = cleanText(body.order_id);
  if (!orderId) fail(400, 'Choose the order this request is about');
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) fail(404, 'Order not found');
  if (!visibleOrder(order, actor)) fail(403, 'This order is outside your access scope');

  if (body.justification !== undefined && body.justification !== null && String(body.justification).length > 2000) fail(400, 'Justification must be 2000 characters or fewer');
  const justification = cleanText(body.justification);
  if (!justification || justification.length < 10) fail(400, 'Explain why the exception is needed (at least 10 characters)');
  if (body.requested_terms !== undefined && body.requested_terms !== null && String(body.requested_terms).length > 500) fail(400, 'Requested terms must be 500 characters or fewer');
  const terms = cleanText(body.requested_terms);
  if ((type === 'credit_terms' || type === 'commercial_deviation') && !terms) fail(400, 'State the exact terms or deviation requested');

  let amount = null;
  if (body.amount !== undefined && body.amount !== null && body.amount !== '') {
    amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0) fail(400, 'Amount must be a number of 0 or more');
  }
  if (type === 'refund' && !(amount > 0)) fail(400, 'State the refund amount');

  const dup = db.prepare("SELECT id FROM commercial_exceptions WHERE order_id = ? AND type = ? AND status = 'pending'").get(orderId, type);
  if (dup) fail(409, `A ${TYPES[type].toLowerCase()} request for this order is already waiting for a decision (request #${dup.id})`, 'DUPLICATE_PENDING');

  const now = Date.now();
  const info = db.prepare(`INSERT INTO commercial_exceptions (type, order_id, amount, requested_terms, justification, status, requested_by, requested_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`).run(type, orderId, amount, terms, justification, actor.id, now);
  const id = Number(info.lastInsertRowid);
  addEvent(id, actor.id, 'requested', justification);
  audit(actor.id, 'commercial_exception_requested', 'commercial_exception', id, { type, order_id: orderId, amount, requested_terms: terms });
  const admins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 AND COALESCE(account_status, 'active') = 'active'").all();
  for (const a of admins) {
    if (Number(a.id) === Number(actor.id)) continue;
    notify(a.id, 'commercial_exception_requested', id, `${TYPES[type]} requested for ${orderId}`, `${actor.name || 'A colleague'} asks for a decision.`, order.lead_id);
  }
  return decorate(getRow(id));
}

function listRequests(actor, q = {}) {
  ensureSchema();
  const where = []; const args = [];
  if (!isSuperAdmin(actor)) { where.push('requested_by = ?'); args.push(actor.id); }
  if (q.status) { if (!STATUSES.includes(q.status)) fail(400, `status must be one of: ${STATUSES.join(', ')}`); where.push('status = ?'); args.push(q.status); }
  if (q.type) { if (!TYPES[q.type]) fail(400, `type must be one of: ${Object.keys(TYPES).join(', ')}`); where.push('type = ?'); args.push(q.type); }
  if (q.order_id) { where.push('order_id = ?'); args.push(String(q.order_id)); }
  const rows = db.prepare(`SELECT * FROM commercial_exceptions ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, requested_at DESC LIMIT 500`).all(...args);
  return { items: rows.map(decorate), types: TYPES };
}

function getRequest(actor, id) {
  const row = getRow(id);
  if (!row) fail(404, 'Request not found');
  if (!isSuperAdmin(actor) && Number(row.requested_by) !== Number(actor.id)) fail(403, 'You can only view your own requests');
  const events = db.prepare(`SELECT e.*, u.name AS actor_name FROM commercial_exception_events e LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.exception_id = ? ORDER BY e.id`).all(row.id);
  return { ...decorate(row), events };
}

function decide(actor, id, body = {}) {
  if (!isSuperAdmin(actor)) fail(403, 'Only a Super Admin can decide commercial exceptions');
  const row = getRow(id);
  if (!row) fail(404, 'Request not found');
  if (row.status !== 'pending') fail(409, `This request is already ${row.status}`, 'NOT_PENDING');
  if (Number(row.requested_by) === Number(actor.id)) fail(403, 'You raised this request; another Super Admin must decide it (use your everyday account to raise requests)', 'SELF_DECISION');
  const decision = String(body.decision || '');
  if (!['approve', 'reject'].includes(decision)) fail(400, 'decision must be approve or reject');
  if (body.reason !== undefined && body.reason !== null && String(body.reason).length > 2000) fail(400, 'Reason must be 2000 characters or fewer');
  const reason = cleanText(body.reason);
  if (!reason || reason.length < 5) fail(400, 'A written reason is required for every decision');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const now = Date.now();
  const changed = db.prepare("UPDATE commercial_exceptions SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ? AND status = 'pending'")
    .run(status, actor.id, now, reason, row.id).changes;
  if (!changed) fail(409, 'This request was decided a moment ago; reload to see the decision', 'NOT_PENDING');
  addEvent(row.id, actor.id, status, reason);
  audit(actor.id, `commercial_exception_${status}`, 'commercial_exception', row.id, { type: row.type, order_id: row.order_id, amount: row.amount, requested_terms: row.requested_terms, reason });
  const order = db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(row.order_id);
  notify(row.requested_by, `commercial_exception_${status}`, row.id, `${TYPES[row.type] || row.type} ${status} for ${row.order_id}`, reason, order && order.lead_id);
  return decorate(getRow(row.id));
}

function cancel(actor, id, body = {}) {
  const row = getRow(id);
  if (!row) fail(404, 'Request not found');
  if (Number(row.requested_by) !== Number(actor.id)) fail(403, 'Only the person who raised the request can withdraw it');
  if (row.status !== 'pending') fail(409, `This request is already ${row.status}`, 'NOT_PENDING');
  const note = cleanText(body.reason);
  db.prepare("UPDATE commercial_exceptions SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(row.id);
  addEvent(row.id, actor.id, 'cancelled', note);
  audit(actor.id, 'commercial_exception_cancelled', 'commercial_exception', row.id, { type: row.type, order_id: row.order_id, reason: note });
  return decorate(getRow(row.id));
}

function pendingCount() { ensureSchema(); return db.prepare("SELECT COUNT(*) AS n FROM commercial_exceptions WHERE status = 'pending'").get().n; }

module.exports = { TYPES, STATUSES, ensureSchema, canRequest, createRequest, listRequests, getRequest, decide, cancel, pendingCount };
