'use strict';

/**
 * 23 Dec 2026 (owner decision G): the OFFICIAL delivery of an order.
 *
 * An authorised Production / Dispatch employee (Dispatch & installation right, Edit or Approve - the same people who record
 * the dispatch) records the delivery date and evidence (proof of delivery: signed LR / delivery challan / photo). That record
 * alone drives "Delivered": the dealer's order status and dispatch list, the Production dispatch state and AMC eligibility.
 *
 * The dealer may still acknowledge the customer's delivery (dealer_messages kind 'delivery_ack'); it is shown and it alerts
 * Production, but it never changes an official status.
 *
 * History is kept: dealer confirmations made before this change (kind 'delivery_confirmed') were the official marker at the
 * time, so each such order is given an official delivery record dated from that confirmation, marked
 * source = 'dealer_confirmation_legacy' (the message itself is untouched). Orders whose installation has physically started
 * (or finished / been signed off) count as delivered too - the machine cannot be installed before it arrives.
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');

const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const IST = 5.5 * 3600000;
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const audit = (uid, action, id, details) => { try { require('../routes/audit-log').audit(uid, action, 'order', String(id), details || {}); } catch (_) { /* never blocks */ } };
const SOURCES = { recorded: 'Recorded by Dispatch', dealer_confirmation_legacy: 'Dealer confirmation (before 23 Dec 2026)', installation: 'Installation started' };
const EVIDENCE_EXTS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx'];

let ready = false;
function ensureSchema() {
  if (ready) return;
  const cols = new Set(db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  for (const [c, t] of [['delivered_at', 'INTEGER'], ['delivery_received_by', 'TEXT'], ['delivery_note', 'TEXT'], ['delivery_evidence_file', 'TEXT'], ['delivery_evidence_name', 'TEXT'],
    ['delivery_recorded_by', 'INTEGER'], ['delivery_recorded_at', 'INTEGER'], ['delivery_source', 'TEXT']]) {
    if (!cols.has(c)) { try { db.exec(`ALTER TABLE orders ADD COLUMN ${c} ${t}`); } catch (_) { /* added by another process */ } }
  }
  // Preserve history: every earlier dealer confirmation becomes the order's official delivery record (once; idempotent).
  try {
    const hasMsgs = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dealer_messages'").get();
    if (hasMsgs) {
      db.prepare(`UPDATE orders SET delivered_at = (SELECT MIN(m.created_at) FROM dealer_messages m WHERE m.entity_type = 'order' AND m.entity_id = orders.id AND m.kind = 'delivery_confirmed'),
          delivery_source = 'dealer_confirmation_legacy', delivery_recorded_at = ?
        WHERE delivered_at IS NULL AND dispatch_status = 'dispatched'
          AND EXISTS (SELECT 1 FROM dealer_messages m WHERE m.entity_type = 'order' AND m.entity_id = orders.id AND m.kind = 'delivery_confirmed')`).run(Date.now());
    }
  } catch (_) { /* dealer tables not created yet: nothing to carry over */ }
  ready = true;
}

/**
 * The one delivery rule. o: an orders row (any columns; missing ones are read).
 * Returns { delivered, at, source, source_label, recorded_by, received_by, note, has_evidence }.
 */
function info(o) {
  ensureSchema();
  if (!o || !o.id) return { delivered: false, at: null, source: null };
  const need = ['dispatch_status', 'delivered_at', 'delivery_source', 'delivery_recorded_by', 'delivery_recorded_at', 'delivery_received_by', 'delivery_note', 'delivery_evidence_file', 'installation_started_at',
    'installation_customer_signoff_at', 'installation_completed_at', 'installation_status', 'stage'];
  const row = need.every((k) => k in o) ? o : (db.prepare(`SELECT id, ${need.join(', ')} FROM orders WHERE id = ?`).get(o.id) || o);
  if (row.delivered_at) {
    const by = row.delivery_recorded_by ? (db.prepare('SELECT name FROM users WHERE id = ?').get(row.delivery_recorded_by) || {}).name || null : null;
    return { delivered: true, at: Number(row.delivered_at), source: row.delivery_source || 'recorded', source_label: SOURCES[row.delivery_source || 'recorded'], recorded_by: by, recorded_at: row.delivery_recorded_at || null,
      received_by: row.delivery_received_by || null, note: row.delivery_note || null, has_evidence: !!row.delivery_evidence_file };
  }
  const inst = Number(row.installation_started_at) || Number(row.installation_customer_signoff_at) || Number(row.installation_completed_at) || null;
  if (inst || ['in_progress', 'completed'].includes(row.installation_status) || ['Installed', 'After Sales Service'].includes(row.stage)) {
    return { delivered: true, at: inst, source: 'installation', source_label: SOURCES.installation, recorded_by: null, received_by: null, note: null, has_evidence: false };
  }
  return { delivered: false, at: null, source: null };
}
const isDelivered = (o) => info(o).delivered;

function rightToRecord(user) {
  if (!user || user.tier === 'crm_admin' || ['dealer', 'dealer_partner'].includes(user.tier)) return false;
  try { const r = require('./rbac-discount-engine'); return r.checkModulePermission(user, 'dispatch_installation', 'E') || r.checkModulePermission(user, 'dispatch_installation', 'A'); } catch (_) { return false; }
}

/**
 * Record (or correct, with a reason) the official delivery. body: { delivered_on: 'YYYY-MM-DD', received_by, note, correction_reason }.
 * file: the proof of delivery (required for a new record; optional on a correction that keeps the earlier evidence).
 */
function record(user, order, body = {}, file) {
  ensureSchema();
  if (!rightToRecord(user)) fail(403, 'Only authorised Production / Dispatch staff (Dispatch & installation right) record the official delivery', 'DELIVERY_RIGHT');
  if (order.dispatch_status !== 'dispatched') fail(409, 'Record the dispatch first', 'NOT_DISPATCHED');
  const day = txt(body.delivered_on, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail(400, 'Enter the delivery date', 'DELIVERY_DATE');
  const at = Date.parse(`${day}T12:00:00Z`) - IST; // noon in India: the stored day never shifts with the time zone
  if (!Number.isFinite(at)) fail(400, 'Enter a valid delivery date', 'DELIVERY_DATE');
  if (istDay(at) > istDay(Date.now())) fail(400, 'The delivery date cannot be in the future', 'DELIVERY_DATE');
  if (order.dispatch_date && istDay(at) < istDay(order.dispatch_date)) fail(400, `The delivery date cannot be before the dispatch date (${istDay(order.dispatch_date)})`, 'DELIVERY_DATE');
  const correcting = !!order.delivered_at && order.delivery_source === 'recorded';
  const reason = txt(body.correction_reason, 300);
  if (correcting && reason.length < 5) fail(409, 'The delivery is already recorded. To correct it, give the reason (at least 5 characters).', 'ALREADY_DELIVERED');
  if (!file && !(correcting && order.delivery_evidence_file)) fail(400, 'Attach the proof of delivery (signed LR / delivery challan / photo)', 'EVIDENCE_REQUIRED');
  const receivedBy = txt(body.received_by, 120); const note = txt(body.note, 500);
  const now = Date.now();
  db.prepare(`UPDATE orders SET delivered_at = ?, delivery_received_by = ?, delivery_note = ?, delivery_evidence_file = COALESCE(?, delivery_evidence_file), delivery_evidence_name = COALESCE(?, delivery_evidence_name),
      delivery_recorded_by = ?, delivery_recorded_at = ?, delivery_source = 'recorded', updated_at = ? WHERE id = ?`)
    .run(at, receivedBy || null, note || null, file ? file.filename : null, file ? txt(file.originalname, 200) : null, user.id, now, now, order.id);
  audit(user.id, correcting ? 'order_delivery_corrected' : 'order_delivered', order.id, {
    delivered_on: day, received_by: receivedBy || null, has_evidence: !!(file || order.delivery_evidence_file), ...(correcting ? { reason, old: { delivered_on: istDay(order.delivered_at), received_by: order.delivery_received_by || null } } : {}),
    ...(order.delivered_at && !correcting ? { replaced_source: order.delivery_source } : {}),
  });
  // The sales owner and the installation engineer hear it; the dealer is told through the dealer portal event watch.
  try {
    const { insertNotification } = require('../routes/notifications');
    const lead = db.prepare('SELECT owner_id, company, name FROM leads WHERE id = ?').get(order.lead_id) || {};
    for (const uid of [...new Set([lead.owner_id, order.installation_engineer_id].filter(Boolean).map(Number))]) {
      insertNotification('order_event', 0, { entity_id: `${order.id}:delivered:${now}:${uid}`, lead_id: order.lead_id, user_id: uid, due_at: null,
        title: `Order ${order.id} ${correcting ? 'delivery date corrected' : 'delivered'}`, message: `${order.item || 'The machine'} for ${lead.company || lead.name || 'the customer'} was delivered on ${day}${receivedBy ? ` (received by ${receivedBy})` : ''}.` });
    }
  } catch (_) { /* bell is best effort */ }
  return info(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
}
const evidencePath = (o) => (o && o.delivery_evidence_file ? require('../config/uploads').readPath('orders', 'delivery', path.basename(o.delivery_evidence_file)) : null);
const EVIDENCE_DIR = () => require('../config/uploads').uploadPath('orders', 'delivery');

module.exports = { ensureSchema, info, isDelivered, record, rightToRecord, evidencePath, EVIDENCE_DIR, EVIDENCE_EXTS, SOURCES, istDay };
