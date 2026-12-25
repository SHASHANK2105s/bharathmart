'use strict';
/**
 * Missed inbound calls (8 Nov 2026): a customer called the company number and nobody answered.
 *   Known customer   a call-back task for their salesperson, due now (it replaces a later call-back: the customer is
 *                    waiting), a bell notification, and the "Sorry we missed your call" message (Setup > Customer
 *                    messages; respects opt-out and at most once a day).
 *   Unknown number   a bell notification to the person the call was routed to and the Inside Sales desk, with the
 *                    number to call back. No enquiry is created from a bare missed call (same rule as WhatsApp STOP).
 * Each call is handled once (telephony_missed_followups).
 */
const db = require('../../db');

const MISSED = new Set(['missed', 'no-answer', 'no_answer', 'busy', 'failed', 'canceled', 'cancelled']);
let ready = false;
function ensureTable() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS telephony_missed_followups (
    call_id TEXT PRIMARY KEY, lead_id TEXT, owner_id INTEGER, task_id TEXT, notified TEXT, customer_message TEXT, created_at INTEGER NOT NULL)`);
  ready = true;
}
function notify(userId, title, message, entityId, leadId) {
  try {
    db.prepare(`INSERT OR IGNORE INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at, lead_id)
      VALUES ('missed_call', 'telephony_call', ?, 0, ?, ?, ?, 'sent', ?, ?)`).run(`${entityId}:${userId}`, userId, title, message, Date.now(), leadId || null);
    return true;
  } catch (_) { return false; }
}

/** Handles a call record that has just ended; does nothing unless it is an inbound call nobody answered. */
function handleCallEnded(call) {
  if (!call || call.direction !== 'inbound' || !MISSED.has(String(call.status || '').toLowerCase())) return { handled: false };
  ensureTable();
  if (db.prepare('SELECT 1 FROM telephony_missed_followups WHERE call_id = ?').get(call.id)) return { handled: false, reason: 'already handled' };
  const now = Date.now();
  const number = call.caller_number || 'Unknown';
  const lead = call.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(call.lead_id) : null;
  const notified = []; let taskId = null; let customerMessage = 'not sent';

  if (String(call.department || '').toLowerCase() === 'service') {
    // 20 Dec 2026: a call to the service line belongs to the service desk (state coordinators, then the Service Manager) and the engineer it rang.
    notified.push(...require('../service-support').onMissedCall(call));
  } else if (lead && lead.owner_id && !['won', 'lost'].includes(lead.status)) {
    try {
      taskId = require('../../routes/leads').upsertFollowUpTask(lead.id, lead.owner_id, now, `Missed call from the customer (${number}) - call back now`);
    } catch (_) { taskId = null; }
    if (notify(lead.owner_id, `Missed call: ${lead.company || lead.name || number}`, `${lead.name || 'The customer'} (${number}) called and nobody answered. A call-back is on your My Day now.`, call.id, lead.id)) notified.push(lead.owner_id);
    try {
      const r = require('../customer-touchpoints').notifyCustomer('call_missed_inbound', { leadId: lead.id, entityType: 'telephony_call', entityId: call.id });
      customerMessage = (r.email && r.email.status) || 'off';
    } catch (_) { customerMessage = 'error'; }
    try { require('../lead-activity').recordLeadActivity({ leadId: lead.id, eventType: 'missed_inbound_call', userId: lead.owner_id, channel: 'Cloud Call', notes: `Missed call from ${number}; call-back set for now` }); } catch (_) { /* optional */ }
  } else {
    const desk = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'inside_sales'").all().map((u) => u.id);
    const who = [...new Set([call.salesperson_id, ...desk].filter(Boolean))];
    const title = lead ? `Missed call: ${lead.company || lead.name || number}` : `Missed call from ${number}`;
    const msg = lead ? `${lead.name || 'A customer'} (${number}) called and nobody answered. Please call back.` : `An unknown number (${number}) called the ${call.department || 'company'} line and nobody answered. Please call back.`;
    // 11 Dec 2026 (owner decision): Inside Sales does not call customers - the desk is told for awareness only.
    const deskSet = new Set(desk.filter((id) => id !== call.salesperson_id));
    const deskMsg = `${lead ? `${lead.name || 'A customer'} (${number})` : `An unknown number (${number})`} called the ${call.department || 'company'} line and nobody answered. It is on the Missed calls list; a Sales Engineer returns the call.`;
    for (const u of who) if (notify(u, title, deskSet.has(u) ? deskMsg : msg, call.id, lead && lead.id)) notified.push(u);
  }
  db.prepare('INSERT OR IGNORE INTO telephony_missed_followups (call_id, lead_id, owner_id, task_id, notified, customer_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(call.id, lead ? lead.id : null, lead ? lead.owner_id : null, taskId || null, JSON.stringify(notified), customerMessage, now);
  return { handled: true, lead_id: lead ? lead.id : null, task_id: taskId || null, notified, customer_message: customerMessage };
}

module.exports = { handleCallEnded, MISSED };
