'use strict';
/**
 * Important updates for the Super Admin (owner, 4 Nov 2026: "all important updates must reflect in the Super Admin
 * panel"; the team starts with 6-7 salespeople, so the owner follows each step).
 *
 *   Feed   Today > "Important updates": the latest important actions from the audit trail, newest first, with who,
 *          what, the customer and a link (recent()).
 *   Bell   the ones worth acting on also become an in-app notification to every active Super Admin (type
 *          'sa_update'; switch it off in Setup > Staff notifications). Actions by a Super Admin are not sent back
 *          to them.
 * Hooked into routes/audit-log.js audit(): one place, so a new screen that audits an action is covered too.
 */
const db = require('../db');

// action -> [label, open view, bell]
const KINDS = {
  lead_created: ['New enquiry', 'enquiries', false],
  external_lead_received: ['New enquiry (website / portal)', 'enquiries', false],
  existing_customer_enquiry: ['Existing customer enquiry', 'enquiries', true],
  lead_reassigned_leaver: ['Enquiry moved from a leaver', 'enquiries', true],
  lead_duplicate_detected: ['Possible duplicate enquiry', 'enquiries', false],
  quotation_sent: ['Quotation sent to the customer', 'quotations', true],
  quotation_revised: ['Quotation revised', 'quotations', false],
  quotation_customer_response: ['Customer replied to a quotation', 'quotations', true],
  quotation_approved: ['Price approved', 'quotations', false],
  quotation_approved_lower_discount: ['Lower price approved', 'quotations', false],
  quotation_won: ['Quotation won', 'quotations', true],
  order_confirmed: ['Order confirmed', 'orders', true],
  proforma_issued: ['Proforma invoice issued', 'orders', false],
  payment_reported: ['Customer payment reported', 'accounts', true],
  payment_report_verified: ['Payment verified', 'accounts', true],
  payment_recorded: ['Payment recorded', 'accounts', false],
  payment_dispute_raised: ['Payment dispute', 'accounts', true],
  installation_completed: ['Installation completed', 'orders', true],
  service_complaint_created: ['Service complaint', 'servicecomplaints', true],
  service_complaint_unassigned: ['Service complaint (no engineer assigned yet)', 'servicecomplaints', true],
  service_complaint_sla_exhausted: ['Service complaint past its time limit', 'servicecomplaints', false],
  service_complaint_reopened: ['Service complaint reopened', 'servicecomplaints', true],
  spare_request_created: ['Spare-part request', 'servicecomplaints', true],
  visit_request_assigned: ['Field visit assigned to the nearest engineer', 'attendance', true],
  expense_submitted: ['Expense claim submitted', 'expenses', false],
  expense_budget_exceeded: ['Expense budget exceeded', 'expenses', true],
  marketing_campaign_requested: ['Marketing campaign for approval', 'marketing', true],
  marketing_budget_requested: ['Marketing: more budget asked', 'marketing', true],
  marketing_budget_increase_approved: ['Marketing: budget increase approved', 'marketing', false],
  marketing_announcement_posted: ['Marketing announcement', 'marketing', false],
  attendance_auto_checkout: ['Missed check-out (closed at last activity)', 'attendance', true],
  deactivated: ['User deactivated', 'admin', true],
  suspended: ['User suspended', 'admin', true],
  account_locked: ['Account locked (wrong passwords)', 'admin', true],
  password_reset: ['Password reset', 'admin', false],
  security_policy_updated: ['Security settings changed', 'admin', true],
  user_sessions_ended: ['User signed out everywhere', 'admin', false],
  price_list_imported: ['Price list loaded', 'admin', true],
};

const userName = (id) => { if (!id) return 'System'; try { const u = db.prepare('SELECT name FROM users WHERE id = ?').get(id); return u ? u.name : `User ${id}`; } catch (_) { return `User ${id}`; } };
function customerFor(entityType, entityId) {
  try {
    const one = (sql) => { const r = db.prepare(sql).get(String(entityId)); return r ? (r.c || null) : null; };
    if (entityType === 'lead') return one('SELECT COALESCE(company, name) c FROM leads WHERE id = ?');
    if (entityType === 'quotation') return one('SELECT COALESCE(l.company, l.name) c FROM quotations q JOIN leads l ON l.id = q.lead_id WHERE q.id = ?');
    if (entityType === 'order') return one('SELECT COALESCE(l.company, l.name) c FROM orders o JOIN leads l ON l.id = o.lead_id WHERE o.id = ?');
    if (entityType === 'service_complaint') return one('SELECT COALESCE(company, name) c FROM service_complaints WHERE id = ?');
    if (entityType === 'service_visits') return one('SELECT COALESCE(l.company, l.name, v.item) c FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id WHERE v.id = ?');
    if (entityType === 'attendance' || entityType === 'user') return userName(entityId);
  } catch (_) { /* a missing table or column only drops the customer column */ }
  return null;
}

/** Called by audit() after a row is written. */
function onAudit(auditId, actorId, action, entityType, entityId) {
  const kind = KINDS[action];
  if (!kind || !kind[2]) return;
  try {
    const notif = require('../routes/notifications');
    if (notif.isNotificationTypeEnabled && !notif.isNotificationTypeEnabled('sa_update')) return;
    const admins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id).filter((id) => Number(id) !== Number(actorId));
    if (!admins.length) return;
    const who = userName(actorId); const cust = customerFor(entityType, entityId);
    const message = `${who}: ${kind[0].toLowerCase()} ${entityId ? `(${entityId})` : ''}${cust ? ` · ${cust}` : ''}`.replace(/\s+/g, ' ').trim();
    const leadId = entityType === 'lead' ? String(entityId) : null;
    const ins = db.prepare(`INSERT OR IGNORE INTO notifications (type, entity_type, entity_id, day_offset, user_id, lead_id, due_at, title, message, status, sent_at)
      VALUES ('sa_update', 'audit', ?, 0, ?, ?, NULL, ?, ?, 'sent', ?)`);
    for (const id of admins) ins.run(`${auditId}:${id}`, id, leadId, kind[0], message, Date.now());
  } catch (_) { /* a notification never breaks the action */ }
}

/** The feed for Today: important actions of the last `days` days, newest first. */
function recent({ days = 3, limit = 40, now = Date.now() } = {}) {
  const actions = Object.keys(KINDS);
  const rows = db.prepare(`SELECT id, actor_id, action, entity_type, entity_id, created_at FROM audit_logs
    WHERE created_at > ? AND action IN (${actions.map(() => '?').join(',')}) ORDER BY created_at DESC, id DESC LIMIT ?`).all(now - days * 86400000, ...actions, limit);
  return rows.map((r) => ({ id: r.id, at: r.created_at, label: KINDS[r.action][0], kind: r.action, open: KINDS[r.action][1], important: KINDS[r.action][2],
    ref: r.entity_id, who: userName(r.actor_id), customer: customerFor(r.entity_type, r.entity_id) }));
}

module.exports = { KINDS, onAudit, recent };
