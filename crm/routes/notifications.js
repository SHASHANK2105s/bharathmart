const express = require('express');
const db = require('../db');

// The State Head of a state receives the escalations and reminders below. When no active State Head covers the state
// (two-panel model, owner 2 Nov 2026: only the Super Admin and the Sales Engineers), the Super Admin is told instead,
// as for approvals (services/approval-sla.js approversFor). Returns { id } or undefined.
function stateHeadOrAdmin(state) {
  const sh = state ? db.prepare("SELECT id FROM users WHERE state = ? AND tier = 'state_head' AND is_active = 1 LIMIT 1").get(state) : null;
  return sh || db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 ORDER BY id LIMIT 1").get();
}
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const DAY_MS = 24 * 60 * 60 * 1000;

// Stage 09 "Reminder Schedule": each type has its own configurable ladder of day-offsets.
// Editing these lists is the whole knob for "how often does this reminder escalate."
// ('new_enquiry' isn't here — it fires immediately at capture, via notifyNewEnquiryOwner below,
// not on a sweep schedule.)
const REMINDER_SCHEDULE = {
  // Marketing (4 Nov 2026): content due within a day and not submitted; content waiting a day for its reviewer.
  marketing_content_due: [1],
  marketing_review_pending: [1],
  next_followup_due: [0],
  lead_not_responded: [3, 7, 14],
  lead_escalation: [14],
  quotation_expiry: [1, 3, 7],
  quotation_pre_expiry: [7, 3, 1],
  quotation_unresponded_escalation: [7],
  // 19 Dec 2026 (owner decision, AMC option B): the Sales Engineer who owns the customer is told once, 30 days before;
  // the AMC Coordinator of the customer's state gets the renewal notices (routes/amc.js runRenewalReminderSweep).
  amc_renewal: [30],
  service_due: [7, 3, 1],
  service_complaint_due: [1],
  pending_payment: [7, 15, 30],
  payment_escalation: [30],
  installation_due: [3, 1],
};

const ENTITY_TYPE = {
  // 18 Dec 2026: these were sent by the code but not listed here, so every one was silently dropped.
  lead_coverage_mismatch: 'lead', lead_assignment_exception: 'lead', manager_remark: 'lead', customer_site_added: 'lead', customer_po_revised: 'order',
  next_followup_due: 'lead_action', lead_not_responded: 'lead', lead_escalation: 'lead',
  lead_sla_breached_owner: 'lead', lead_sla_breached_manager: 'lead', lead_close_request: 'lead', lead_sla_exhausted: 'lead', lead_assignment_waiting: 'lead', lead_number_verified: 'lead',
  lead_first_contact_sla_reminder: 'lead', lead_first_contact_sla_overdue: 'lead', lead_first_contact_escalated: 'lead', automation_job_failed: 'automation', it_health_report: 'automation', is_exception_alert: 'exception', is_escalation_unresolved: 'exception',
  // 11 Dec 2026: Inside Sales workflow corrections (duplicate review, request-type review, exception escalation).
  duplicate_review_needed: 'lead', request_type_review: 'lead', exception_reminder: 'exception', exception_escalated: 'exception',
  quotation_expiry: 'quotation', quotation_pre_expiry: 'quotation', quotation_unresponded_escalation: 'quotation',
  quotation_approval_requested: 'quotation',
  // 21 Dec 2026 (D6, system acceptance): a product resource sent back for correction tells its uploader; it was not listed, so dropped.
  resource_returned: 'resource', resource_pending_verification: 'resource', resource_pending_approval: 'resource', // the checker and the approver were never told either
  language_handover: 'lead', language_no_speaker: 'lead', language_reassignment_pending: 'lead', enquiry_capture_failed: 'lead', factory_visit_booked: 'lead',
  order_confirmation_confirmed: 'lead', order_confirmation_disputed: 'lead', customer_po_received: 'lead', amc_recorded: 'amc',
  support_request: 'support', support_request_update: 'support', staff_feedback: 'feedback', staff_feedback_reply: 'feedback',
  supervision_request: 'supervision', team_inactivity: 'user', amc_request_new: 'amc', amc_request_done: 'amc', amc_contract_approval: 'amc', demo_request_new: 'lead', demo_request_done: 'lead', demo_reminder: 'lead', amc_contract_approved: 'amc', amc_contract_returned: 'amc', spare_request_new: 'spare_request', expense_advance: 'expense', service_follow_up_recommended: 'service_complaint', po_issue_raised: 'quotation', po_issue_resolved: 'quotation', expense_approval_needed: 'expense', escalation_request: 'escalation', design_request: 'design_request', missing_city_reminder: 'lead',
  // Pending discount-approval SLA (RBAC doc 3.5): reminder to the current approver tier, and the
  // escalation notice to the next tier and the requester.
  quotation_approval_reminder: 'quotation', quotation_approval_escalated: 'quotation',
  // D1: lead held for missing product/city not completed in time -> State Head of that state.
  lead_details_overdue: 'lead',
  // Collections (services/collections.js)
  payment_report_pending: 'payment_report', payment_report_verified: 'payment_report', payment_report_rejected: 'payment_report',
  collection_reminder: 'payment_instalment', collection_due: 'payment_instalment', collection_escalated: 'payment_instalment', collection_dispute: 'payment_instalment', collection_rescheduled: 'payment_instalment', daily_brief: 'digest',
  // 13 Dec 2026 (SE final corrections D1): services/payment-plan-auto.js
  payment_plan_needed: 'order', sales_handover_done: 'order',
  amc_renewal: 'amc', service_due: 'service_visit', service_complaint_due: 'service_complaint',
  pending_payment: 'order', payment_escalation: 'order', installation_due: 'order',
  new_enquiry: 'lead',
  // 13 Dec 2026: Digital Marketing hub notices (services/marketing-hub-core.js notify) - one per item, period and person.
  marketing_event: 'marketing',
  service_visit_assigned: 'service_visit', expense_advance: 'expense_advance', service_visit_reassigned: 'service_visit',
  // 20 Nov 2026 (audit): the claimant is told when the expense claim is approved or rejected (it was silent).
  expense_decision: 'field_expense',
  service_visit_overdue_escalation: 'service_visit',
  // Field visit reminders in the engineer's own account (20 Nov 2026, services/visit-reminders.js).
  visit_reminder: 'service_visit',
  order_approval_event: 'order', order_event: 'order', order_received: 'order',
  amc_renewed: 'amc', quotation_event: 'quotation',
  amc_created: 'amc', spare_request_decision: 'spare_part_request', payment_recorded: 'order',
  service_complaint_assigned: 'service_complaint', service_complaint_reassigned: 'service_complaint',
  service_complaint_resolved: 'service_complaint', service_complaint_sla_exhausted: 'service_complaint',
  service_complaint_unassigned: 'service_complaint',
  service_complaint_visit_scheduled: 'service_complaint', service_complaint_visit_rescheduled: 'service_complaint', service_complaint_closed: 'service_complaint',
  amc_expired: 'amc', service_visit_rescheduled: 'service_visit', service_visit_completed: 'service_visit',
  marketing_campaign_requested: 'marketing_campaign', marketing_campaign_decision: 'marketing_campaign',
  marketing_campaign_activated: 'marketing_campaign', marketing_campaign_completed: 'marketing_campaign',
  dealer_approved: 'dealer', dealer_suspended: 'dealer', dealer_activated: 'dealer', dealer_rep_assigned: 'dealer', dealer_lead_assigned: 'dealer',
  followup_scheduled: 'task', followup_due: 'task', followup_overdue: 'task', followup_assigned: 'task', // 21 Dec 2026: a follow-up handed to another engineer (B10) - was not listed, so the notice was dropped
  lead_customer_responded: 'lead',
  // Important updates to every Super Admin (services/sa-updates.js, 4 Nov 2026).
  sa_update: 'audit',
  // 18 Dec 2026 (Sales Engineer Batch 4): the team's day for State Head / Branch Head / Sales Manager (services/se-day-plan.js).
  se_team_day_summary: 'digest',
  marketing_content_due: 'marketing_content', marketing_review_pending: 'marketing_content',
};

// Each finder returns candidates due for a given offsetDays "rung" of its type's schedule.
// Offset direction depends on the type: overdue-since-anchor for follow-up/lead/quote-expiry/payment,
// or days-remaining-until-deadline for amc/service (the UNIQUE(type,entity,day_offset) constraint on
// `notifications` makes re-matching harmless — it only ever fires once per rung, per entity).
const REMINDER_FINDERS = {
  marketing_content_due(offsetDays) {
    const now = Date.now();
    let rows = [];
    try { rows = db.prepare("SELECT * FROM marketing_content_calendar WHERE status IN ('draft', 'rejected')").all(); } catch (_) { return []; }
    return rows.filter((c) => { const t = Date.parse(c.scheduled_at); return t > now && t - now <= offsetDays * DAY_MS; })
      .map((c) => ({ entity_id: c.id, lead_id: null, user_id: c.owner_id, due_at: Date.parse(c.scheduled_at),
        title: `Content due soon: ${c.title}`, message: `"${c.title}" is scheduled for ${String(c.scheduled_at).replace('T', ' ').slice(0, 16)} and is not yet submitted for approval.` }));
  },
  marketing_review_pending(offsetDays) {
    const before = Date.now() - offsetDays * DAY_MS;
    let rows = [];
    try { rows = db.prepare("SELECT * FROM marketing_content_calendar WHERE status = 'pending_approval' AND reviewer_id IS NOT NULL AND submitted_at <= ?").all(before); } catch (_) { return []; }
    return rows.map((c) => ({ entity_id: c.id, lead_id: null, user_id: c.reviewer_id, due_at: Date.parse(c.scheduled_at) || null,
      title: `Content waiting for your review: ${c.title}`, message: `"${c.title}" has been waiting for your approval for more than ${offsetDays} day(s).` }));
  },
  // "Follow-up reminder" — based on next_followup_at set when logging a Lead Action (routes/actions.js),
  // not the separate tasks.due_date follow-up system. Fires once the due date has arrived/passed.
  next_followup_due(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT la.*, l.owner_id as lead_owner_id, l.status as lead_status FROM lead_actions la
      LEFT JOIN leads l ON l.id = la.lead_id
      WHERE la.next_followup_at IS NOT NULL AND l.status NOT IN ('won','lost')
    `).all()
      .filter((a) => Math.floor((now - new Date(a.next_followup_at).getTime()) / DAY_MS) >= offsetDays)
      .map((a) => ({
        entity_id: a.id, lead_id: a.lead_id, user_id: a.lead_owner_id, due_at: new Date(a.next_followup_at).getTime(),
        title: `Follow-up due on ${a.lead_id}`,
        message: `Next follow-up was scheduled for ${a.next_followup_at}`,
      }));
  },
  // "No action logged in X days" escalation — anchored to the most recent Lead Action, not just
  // lead.created_at, so a lead that's had recent calls/visits logged doesn't falsely escalate.
  lead_not_responded(offsetDays) {
    const now = Date.now();
    const lastActionByLead = {};
    db.prepare('SELECT lead_id, MAX(created_at) as last_at FROM lead_actions GROUP BY lead_id').all()
      .forEach((r) => { lastActionByLead[r.lead_id] = r.last_at; });

    return db.prepare("SELECT * FROM leads WHERE status IN ('new','assigned','contacted')").all()
      .map((l) => ({ ...l, lastActivity: lastActionByLead[l.id] || l.created_at }))
      .filter((l) => Math.floor((now - l.lastActivity) / DAY_MS) >= offsetDays)
      .map((l) => ({
        entity_id: l.id, lead_id: l.id, user_id: l.owner_id, due_at: l.lastActivity,
        title: `Lead ${l.id} (${l.name}) not responded — ${offsetDays}d, escalate`,
        message: `No action logged since ${new Date(l.lastActivity).toISOString().slice(0, 10)}`,
      }));
  },
  // Real escalation, not just another nag to the same owner: the owner's own Sales Manager (via
  // users.manager_id, if one is set) and the lead's State Head each get their own notification
  // row once a lead has gone unresponded long enough. entity_id includes the recipient's id (same
  // trick as notifyNewEnquiryOwner/notifyServiceVisitOwner) so both can be notified for the same
  // lead at the same rung without the UNIQUE(type,entity,day_offset) constraint colliding. Silently
  // notifies whichever of the two exists (a lead in a state with no State Head yet, or an owner
  // with no manager assigned, still notifies the other) rather than blocking on either being unset.
  lead_escalation(offsetDays) {
    const now = Date.now();
    const lastActionByLead = {};
    db.prepare('SELECT lead_id, MAX(created_at) as last_at FROM lead_actions GROUP BY lead_id').all()
      .forEach((r) => { lastActionByLead[r.lead_id] = r.last_at; });

    const leads = db.prepare("SELECT * FROM leads WHERE status IN ('new','assigned','contacted') AND owner_id IS NOT NULL").all()
      .map((l) => ({ ...l, lastActivity: lastActionByLead[l.id] || l.created_at }))
      .filter((l) => Math.floor((now - l.lastActivity) / DAY_MS) >= offsetDays);

    const results = [];
    leads.forEach((l) => {
      const owner = db.prepare('SELECT id, name, manager_id FROM users WHERE id = ?').get(l.owner_id);
      if (!owner) return;
      const recipients = new Set();
      if (owner.manager_id) recipients.add(owner.manager_id);
      const stateHead = stateHeadOrAdmin(l.state);
      if (stateHead) recipients.add(stateHead.id);

      recipients.forEach((uid) => {
        results.push({
          entity_id: `${l.id}:${uid}`, lead_id: l.id, user_id: uid, due_at: l.lastActivity,
          title: `Escalation: Lead ${l.id} (${l.name}) not responded by ${owner.name} — ${offsetDays}d`,
          message: `No action logged since ${new Date(l.lastActivity).toISOString().slice(0, 10)}. Assigned to ${owner.name}.`,
        });
      });
    });
    return results;
  },
  quotation_expiry(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT q.*, l.owner_id as lead_owner_id FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id WHERE q.status IN ('sent', 'expired')
    `).all()
      .filter((q) => q.valid_till && Math.floor((now - new Date(q.valid_till).getTime()) / DAY_MS) >= offsetDays)
      .map((q) => ({
        entity_id: q.id, lead_id: q.lead_id, user_id: q.lead_owner_id, due_at: new Date(q.valid_till).getTime(),
        title: `Quotation ${q.id} expired — ${offsetDays}d ago`,
        message: `Valid till ${q.valid_till}`,
      }));
  },
  quotation_pre_expiry(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT q.*, l.owner_id as lead_owner_id FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id WHERE q.status IN ('sent', 'viewed')
    `).all()
      .filter((q) => {
        if (!q.valid_till) return false;
        const daysToExpiry = Math.ceil((new Date(q.valid_till).getTime() - now) / DAY_MS);
        return daysToExpiry <= offsetDays && daysToExpiry > 0;
      })
      .map((q) => ({
        entity_id: q.id, lead_id: q.lead_id, user_id: q.lead_owner_id, due_at: new Date(q.valid_till).getTime(),
        title: `Quotation ${q.id} expires in ${offsetDays}d`,
        message: `Quotation for ${q.item || 'machinery'} (₹${q.amount || 0}) valid till ${q.valid_till}.`,
      }));
  },
  quotation_unresponded_escalation(offsetDays) {
    const now = Date.now();
    const rows = db.prepare(`
      SELECT q.*, l.owner_id as lead_owner_id, l.state as lead_state, l.name as lead_name
      FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
      WHERE q.status = 'sent' AND (q.customer_response IS NULL OR q.customer_response = '')
    `).all()
      .filter((q) => {
        const anchor = q.updated_at || q.created_at || (q.valid_till ? new Date(q.valid_till).getTime() - 30 * DAY_MS : now);
        return Math.floor((now - anchor) / DAY_MS) >= offsetDays;
      });

    const results = [];
    rows.forEach((q) => {
      const owner = q.lead_owner_id ? db.prepare('SELECT id, name, manager_id FROM users WHERE id = ?').get(q.lead_owner_id) : null;
      const recipients = new Set();
      if (owner && owner.manager_id) recipients.add(owner.manager_id);
      if (q.lead_state) {
        const stateHead = stateHeadOrAdmin(q.lead_state);
        if (stateHead) recipients.add(stateHead.id);
      }
      recipients.forEach((uid) => {
        results.push({
          entity_id: `${q.id}:${uid}`, lead_id: q.lead_id, user_id: uid, due_at: null,
          title: `Escalation: Quotation ${q.id} unresponded — ${offsetDays}d`,
          message: `Quotation ${q.id} (₹${q.amount || 0}) sent to ${q.lead_name || 'customer'} has had no response in ${offsetDays} days.`,
        });
      });
    });
    return results;
  },
  amc_renewal(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT a.*, l.owner_id as lead_owner_id, l.state as lead_state FROM amc a LEFT JOIN leads l ON l.id = a.lead_id
      WHERE a.status = 'active'
    `).all()
      .filter((a) => {
        const daysToExpiry = Math.ceil((a.expiry_date - now) / DAY_MS);
        return daysToExpiry <= offsetDays && daysToExpiry > 0;
      })
      .map((a) => {
        let recipientId = a.lead_owner_id;
        if (!recipientId && a.lead_state) {
          const sh = stateHeadOrAdmin(a.lead_state);
          if (sh) recipientId = sh.id;
        }
        return {
          entity_id: a.id, lead_id: a.lead_id, user_id: recipientId || null, due_at: a.expiry_date,
          title: `AMC ${a.id} renewal due within ${offsetDays}d`,
          message: `Expires ${new Date(a.expiry_date).toISOString().slice(0, 10)}`,
        };
      });
  },
  // Service visits only (5 Nov 2026): sales field visits have their own reminders (services/visit-reminders.js), and a
  // visit tomorrow used to get the 7d, 3d and 1d alerts all at once. Each step now fires only inside its own window
  // (7d: 4-7 days left, 3d: 2-3, 1d: today or tomorrow); cancelled, started and past visits get none.
  service_due(offsetDays) {
    const now = Date.now();
    const steps = [...REMINDER_SCHEDULE.service_due].sort((a, b) => b - a);
    const next = steps[steps.indexOf(offsetDays) + 1];
    const lower = next === undefined ? -1 : next;
    const hasType = db.prepare('PRAGMA table_info(service_visits)').all().some((c) => c.name === 'visit_type');
    return db.prepare(`
      SELECT v.*, l.owner_id as lead_owner_id FROM service_visits v
      LEFT JOIN leads l ON l.id = v.lead_id
      WHERE COALESCE(v.status, '') NOT IN ('completed', 'cancelled', 'in_progress')${hasType ? " AND COALESCE(v.visit_type, '') <> 'sales_field'" : ''}
    `).all()
      .filter((v) => { const left = Math.ceil((new Date(v.scheduled_date).getTime() - now) / DAY_MS); return left <= offsetDays && left > lower; })
      .map((v) => ({
        entity_id: v.id, lead_id: v.lead_id, user_id: v.owner_id || v.lead_owner_id, due_at: new Date(v.scheduled_date).getTime(),
        title: `Service visit ${v.id} due within ${offsetDays}d`,
        message: `Scheduled ${v.scheduled_date}`,
      }));
  },
  service_complaint_due(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT c.* FROM service_complaints c
      WHERE c.status NOT IN ('resolved', 'closed')
        AND c.visit_scheduled_date IS NOT NULL
    `).all()
      .filter((c) => {
        const schedTime = new Date(c.visit_scheduled_date).getTime();
        if (!schedTime) return false;
        const days = Math.ceil((schedTime - now) / DAY_MS);
        return days <= offsetDays && days > 0;
      })
      .map((c) => ({
        entity_id: c.id, lead_id: c.lead_id, user_id: c.owner_id, due_at: new Date(c.visit_scheduled_date).getTime(),
        title: `Service visit due within ${offsetDays}d: Complaint ${c.id}`,
        message: `Visit for complaint ${c.id} (${c.name}) scheduled on ${c.visit_scheduled_date}.`,
      }));
  },
  pending_payment(offsetDays) {
    const cutoff = Date.now() - offsetDays * DAY_MS;
    return db.prepare(`
      SELECT o.*, l.owner_id as lead_owner_id FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id WHERE o.payment_status != 'paid' AND o.order_date <= ?
    `).all(cutoff).map((o) => ({
      entity_id: o.id, lead_id: o.lead_id, user_id: o.lead_owner_id, due_at: o.order_date,
      title: `Order ${o.id} payment pending — ${offsetDays}d since order`,
      message: Number(o.total_amount || o.amount) > 0 ? `Order value: ₹${Number(o.total_amount || o.amount).toLocaleString('en-IN')}` : 'Order value not recorded',
    }));
  },
  payment_escalation(offsetDays) {
    const cutoff = Date.now() - offsetDays * DAY_MS;
    const orders = db.prepare(`
      SELECT o.*, l.owner_id as lead_owner_id, l.state as lead_state, l.name as lead_name
      FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id
      WHERE o.payment_status != 'paid' AND o.order_date <= ?
    `).all(cutoff);

    // Accounts and the Super Admin(s), by tier (20 Nov 2026 audit: role 'admin' also matched the HR Admin login).
    const accountsUsers = db.prepare("SELECT id FROM users WHERE tier IN ('accounts', 'super_admin') AND is_active = 1").all().map((u) => u.id);
    const results = [];
    orders.forEach((o) => {
      const owner = o.lead_owner_id ? db.prepare('SELECT id, name, manager_id FROM users WHERE id = ?').get(o.lead_owner_id) : null;
      const recipients = new Set(accountsUsers);
      if (owner && owner.manager_id) recipients.add(owner.manager_id);
      if (o.lead_state) {
        const stateHead = stateHeadOrAdmin(o.lead_state);
        if (stateHead) recipients.add(stateHead.id);
      }
      recipients.forEach((uid) => {
        results.push({
          entity_id: `${o.id}:${uid}`, lead_id: o.lead_id, user_id: uid, due_at: o.order_date,
          title: `Overdue Payment Escalation: Order ${o.id} (${offsetDays}d)`,
          message: `Order ${o.id} for ${o.lead_name || 'customer'} (₹${o.amount || 0}) has unpaid balance ${offsetDays} days after order.`,
        });
      });
    });
    return results;
  },
  installation_due(offsetDays) {
    const now = Date.now();
    return db.prepare(`
      SELECT o.*, l.owner_id as lead_owner_id, l.name as lead_name FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id
      WHERE o.installation_scheduled_date IS NOT NULL
        AND o.installation_status NOT IN ('completed', 'cancelled')
    `).all()
      .filter((o) => {
        const schedTime = Number(o.installation_scheduled_date);
        if (!schedTime) return false;
        const daysToInstall = Math.ceil((schedTime - now) / DAY_MS);
        return daysToInstall <= offsetDays && daysToInstall > 0;
      })
      .map((o) => ({
        entity_id: o.id, lead_id: o.lead_id, user_id: o.installation_engineer_id || o.lead_owner_id, due_at: o.installation_scheduled_date,
        title: `Installation Due in ${offsetDays}d: Order ${o.id}`,
        message: `Installation for ${o.lead_name || 'customer'} is scheduled for ${new Date(Number(o.installation_scheduled_date)).toISOString().slice(0, 10)}.`,
      }));
  },
};

// Super Admin 2.1: "Configure ... notifications". The Super Admin can switch notification types off. Approval
// requests and escalations stay on: the approval workflow (requirements 3.3-3.5) depends on them reaching the
// right person. Recipients are decided by each workflow and are not configurable here.
const MANDATORY_NOTIFICATION_TYPES = new Set([
  'quotation_approval_requested', 'quotation_approval_reminder', 'quotation_approval_escalated', 'order_approval_event',
  'lead_escalation', 'lead_sla_breached_manager', 'lead_sla_exhausted', 'lead_assignment_waiting', 'lead_details_overdue', 'quotation_unresponded_escalation',
  'lead_first_contact_sla_overdue', 'lead_first_contact_escalated', 'automation_job_failed', 'it_health_report', 'exception_escalated',
  'payment_plan_needed', 'sales_handover_done',
  'service_complaint_sla_exhausted', 'service_visit_overdue_escalation', 'payment_escalation', 'collection_escalated',
  'payment_report_pending', 'marketing_campaign_requested',
]);
const NOTIFICATION_SETTINGS_KEY = 'notification_settings';
function disabledNotificationTypes() {
  try {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(NOTIFICATION_SETTINGS_KEY);
    const v = row ? JSON.parse(row.value) : null;
    return new Set(((v && v.disabled) || []).filter((t) => !MANDATORY_NOTIFICATION_TYPES.has(t)));
  } catch (_) { return new Set(); }
}
function isNotificationTypeEnabled(type) { return MANDATORY_NOTIFICATION_TYPES.has(type) || !disabledNotificationTypes().has(type); }

function insertNotification(type, offsetDays, candidate) {
  if (!ENTITY_TYPE[type]) { console.warn(`[notifications] "${type}" is not in ENTITY_TYPE: the notice was not saved`); return false; }
  if (!isNotificationTypeEnabled(type)) return false;
  const info = db.prepare(`INSERT OR IGNORE INTO notifications
    (type, entity_type, entity_id, day_offset, user_id, lead_id, due_at, title, message, status, sent_at)
    VALUES (?,?,?,?,?,?,?,?,?, 'sent', ?)`)
    // entity_id is TEXT, but some entities (e.g. lead_actions.id) have an INTEGER primary key —
    // binding a raw number there hits SQLite's TEXT-affinity coercion, which stores "12.0" instead
    // of "12". Always bind it as a string.
    .run(type, ENTITY_TYPE[type], String(candidate.entity_id), offsetDays, candidate.user_id,
      candidate.lead_id || null, candidate.due_at || null, candidate.title, candidate.message, Date.now());
  return info.changes > 0;
}

// Walks every type's schedule and logs a notification the first time each entity crosses each rung.
// Called on a timer from server.js.
function runReminderSweep() {
  let created = 0;
  // Quotation reminders follow the Super Admin's rules (Setup > Sales rules > Quotation follow-up, 19 Nov 2026).
  let qRules = null;
  try { qRules = require('./settings').getQuotationFollowupRules(); } catch (_) { qRules = null; }
  const offsetsFor = (type, offsets) => {
    if (!qRules) return offsets;
    if (type === 'quotation_pre_expiry') return qRules.pre_expiry_days;
    if (type === 'quotation_expiry') return qRules.expired_days;
    if (type === 'quotation_unresponded_escalation') return [qRules.no_reply_escalation_days];
    return offsets;
  };
  Object.entries(REMINDER_SCHEDULE).forEach(([type, offsets]) => {
    offsetsFor(type, offsets).forEach((offsetDays) => {
      REMINDER_FINDERS[type](offsetDays).forEach((candidate) => {
        if (insertNotification(type, offsetDays, candidate)) {
          created++;
          console.log(`[NOTIFY] ${type} d${offsetDays} — ${candidate.title}`);
        }
      });
    });
  });
  return created;
}

// "New enquiry captured" — immediate, not sweep-based, fired the moment a lead gets an owner
// (self-capture by staff, or explicit assignment). Called directly from routes/leads.js.
// entity_id is `${leadId}:${ownerId}` so reassigning a lead to a different owner notifies them
// too, without the UNIQUE(type,entity,day_offset) constraint blocking it as a re-fire.
function notifyNewEnquiryOwner(lead, ownerId) {
  return insertNotification('new_enquiry', 0, {
    entity_id: `${lead.id}:${ownerId}`, lead_id: lead.id, user_id: ownerId, due_at: null,
    title: `New enquiry: ${lead.name}`,
    message: `You've been assigned enquiry ${lead.id} (${lead.name})${lead.company ? `, ${lead.company}` : ''} for ${lead.product || 'an unspecified product'} from ${lead.source || 'an unknown source'}.`,
  });
}

// Alert managers once while an eligible Sales Engineer is unavailable. The auto-assignment
// sweep retries the enquiry; INSERT OR IGNORE prevents a notification every five minutes.
function notifyNoEligibleSalesEngineer(lead) {
  const recipients = new Set(db.prepare("SELECT id FROM users WHERE tier='sales_manager' AND is_active=1 AND (? IS NULL OR state=?)")
    .all(lead.state || null, lead.state || null).map((u) => Number(u.id)));
  if (!recipients.size && lead.state) {
    const stateManager = db.prepare("SELECT id FROM users WHERE tier='state_head' AND is_active=1 AND state=? LIMIT 1").get(lead.state);
    if (stateManager) recipients.add(Number(stateManager.id));
  }
  if (!recipients.size) db.prepare("SELECT id FROM users WHERE tier='super_admin' AND is_active=1").all().forEach((u) => recipients.add(Number(u.id)));
  recipients.forEach((uid) => insertNotification('lead_assignment_waiting', 0, {
    entity_id: `${lead.id}:no-eligible:${uid}`, lead_id: lead.id, user_id: uid, due_at: null,
    title: `Enquiry waiting for an engineer: ${lead.id}`,
    message: `${lead.name || 'Customer'}${lead.state ? ` in ${lead.state}` : ''} has no currently eligible Sales Engineer${lead.product ? ` for ${lead.product}` : ''}.${lead.assignment_failure_reason ? ` Reason: ${lead.assignment_failure_reason}` : ''} The CRM will retry automatically.`,
  }));
  return recipients.size;
}

// "New service visit assigned" / "reassigned" — immediate, same pattern as
// notifyNewEnquiryOwner. entity_id includes the owner so a reassignment always fires a fresh
// notification for the new owner rather than being blocked by the UNIQUE(type,entity,day_offset)
// constraint as a re-fire of the same one.
function notifyServiceVisitOwner(visit, ownerId, isReassignment) {
  return insertNotification(isReassignment ? 'service_visit_reassigned' : 'service_visit_assigned', 0, {
    entity_id: `${visit.id}:${ownerId}`, lead_id: visit.lead_id, user_id: ownerId, due_at: new Date(visit.scheduled_date).getTime(),
    title: `${isReassignment ? 'Service visit reassigned to you' : 'New service visit assigned'}: ${visit.id}`,
    message: `${visit.item || 'Service visit'} scheduled ${visit.scheduled_date}.`,
  });
}

// "New service complaint assigned" — immediate, same shape as notifyServiceVisitOwner.
// entity_id includes the owner so a reassignment (routes/service-complaints.js PATCH
// /:id/reassign) always notifies the new owner rather than being blocked as a re-fire of the
// same (type, entity, day_offset) row.
function notifyServiceComplaintAssigned(complaint, ownerId) {
  return insertNotification('service_complaint_assigned', 0, {
    entity_id: `${complaint.id}:${ownerId}`, lead_id: complaint.lead_id || null, user_id: ownerId, due_at: null,
    title: `New service complaint assigned: ${complaint.id}`,
    message: `${complaint.name}: ${complaint.complaint}`,
  });
}

function notifyServiceComplaintReassigned(complaint, ownerId) {
  return insertNotification('service_complaint_reassigned', 0, {
    entity_id: `${complaint.id}:${ownerId}`, lead_id: complaint.lead_id || null, user_id: ownerId, due_at: complaint.sla_due_at || null,
    title: `Service complaint escalated to you: ${complaint.id}`,
    message: `${complaint.name}: SLA breached for the previous owner. You are now the active engineer.`,
  });
}

function notifyFollowup(task, type) {
  const labels = { followup_scheduled: 'Follow-up scheduled', followup_due: 'Follow-up due', followup_overdue: 'Follow-up overdue', followup_assigned: 'Follow-up handed to you' };
  return insertNotification(type, 0, {
    entity_id: `${task.id}:${type}`, lead_id: task.lead_id, user_id: task.owner_id, due_at: task.due_at || null,
    title: `${labels[type]}: ${task.id}`, message: `${task.type}${task.due_date ? ` — ${task.due_date}` : ''}`,
  });
}

function notifyLeadCustomerResponded(lead, actorId, channel) {
  if (!lead.owner_id) return false;
  return insertNotification('lead_customer_responded', 0, {
    entity_id: `${lead.id}:${actorId}:${Date.now()}`, lead_id: lead.id, user_id: lead.owner_id, due_at: null,
    title: `Customer response recorded: ${lead.id}`,
    message: `${channel || 'Customer'} response was recorded for ${lead.name}.`,
  });
}

// "Service complaint resolved" — immediate, fired to whoever originally logged it so they know
// it's been closed out, same "tell the relevant human" pattern as notifyOrderApprovalEvent.
function notifyServiceComplaintResolved(complaint, loggedById) {
  if (!loggedById) return false;
  return insertNotification('service_complaint_resolved', 0, {
    entity_id: `${complaint.id}:resolved`, lead_id: complaint.lead_id || null, user_id: loggedById, due_at: null,
    title: `Service complaint resolved: ${complaint.id}`,
    message: `${complaint.name}'s issue has been marked resolved.`,
  });
}

function notifyServiceComplaintVisitScheduled(complaint, targetUserId) {
  if (!targetUserId) return false;
  return insertNotification('service_complaint_visit_scheduled', 0, {
    entity_id: `${complaint.id}:scheduled:${complaint.visit_scheduled_date}`,
    lead_id: complaint.lead_id || null, user_id: targetUserId, due_at: null,
    title: `Service visit scheduled: ${complaint.id}`,
    message: `Service visit scheduled for ${complaint.name} on ${complaint.visit_scheduled_date}.`,
  });
}

function notifyServiceComplaintVisitRescheduled(complaint, targetUserId) {
  if (!targetUserId) return false;
  return insertNotification('service_complaint_visit_rescheduled', 0, {
    entity_id: `${complaint.id}:rescheduled:${complaint.visit_scheduled_date}`,
    lead_id: complaint.lead_id || null, user_id: targetUserId, due_at: null,
    title: `Service visit rescheduled: ${complaint.id}`,
    message: `Service visit rescheduled for ${complaint.name} to ${complaint.visit_scheduled_date}.`,
  });
}

function notifyServiceComplaintClosed(complaint, targetUserId) {
  if (!targetUserId) return false;
  return insertNotification('service_complaint_closed', 0, {
    entity_id: `${complaint.id}:closed`,
    lead_id: complaint.lead_id || null, user_id: targetUserId, due_at: null,
    title: `Service complaint closed: ${complaint.id}`,
    message: `Service complaint for ${complaint.name} has been closed.`,
  });
}

function notifyAmcExpired(amc, targetUserId) {
  if (!targetUserId) return false;
  return insertNotification('amc_expired', 0, {
    entity_id: `${amc.id}:expired`,
    lead_id: amc.lead_id || null, user_id: targetUserId, due_at: amc.expiry_date || null,
    title: `AMC contract expired: ${amc.id}`,
    message: `AMC ${amc.id} expired on ${new Date(amc.expiry_date).toISOString().slice(0, 10)}.`,
  });
}

const RENEWAL_THRESHOLD_LABEL = { '30_day': '30 days', '15_day': '15 days', '7_day': '7 days', '3_day': '3 days', '1_day': '1 day' };

// "AMC renewal due" — fired once per threshold crossed on the way to expiry (30/15/7/3/1 day),
// distinct from notifyAmcExpired which only fires once the contract has already lapsed.
// Previously routes/amc.js's runRenewalReminderSweep only wrote an amc_renewal_reminders row
// and a console.log — the owning sales rep never actually saw a reminder before the contract
// expired. 'amc_renewal' already existed in ENTITY_TYPE below but nothing called it.
function notifyAmcRenewalDue(amc, targetUserId, thresholdType) {
  if (!targetUserId || thresholdType === 'expired') return false;
  return insertNotification('amc_renewal', 0, {
    entity_id: `${amc.id}:${thresholdType}`,
    lead_id: amc.lead_id || null, user_id: targetUserId, due_at: amc.expiry_date || null,
    title: `AMC renewal due: ${amc.id}`,
    message: `${amc.item || 'AMC contract'} expires in ${RENEWAL_THRESHOLD_LABEL[thresholdType] || 'a few days'} (${new Date(amc.expiry_date).toISOString().slice(0, 10)}).`,
  });
}


// "Order approval stage changed" — immediate, same insertNotification-based pattern as
// notifyNewEnquiryOwner/notifyServiceVisitOwner. entity_id includes the item + status + a
// timestamp bucket so distinct transitions each notify (submitted vs approved vs rejected
// vs a later resubmission all need their own row), while re-hitting the exact same
// transition twice (e.g. a duplicate save) still collapses via the UNIQUE constraint.
const APPROVAL_ITEM_LABELS = {
  technical_questionnaire: 'Technical Questionnaire', layout_approval: 'Layout Approval',
  drawing_approval: 'Drawing Approval', machine_approval: 'Machine Approval',
  utility_confirmation: 'Utility Confirmation', customer_signoff: 'Customer Sign-Off',
  engineering_freeze: 'Final Engineering Freeze',
};
function notifyOrderApprovalEvent(order, item, status, actorId, now) {
  const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(order.lead_id);
  const targetUserId = lead ? lead.owner_id : null;
  if (!targetUserId) return false; // no salesperson to notify (e.g. an unassigned/admin-captured lead)

  const label = APPROVAL_ITEM_LABELS[item] || item;
  const isFreezeApproved = item === 'engineering_freeze' && status === 'approved';
  const title = isFreezeApproved
    ? `Order ${order.id} is Production Ready`
    : `${label} ${status.replace('_', ' ')} — Order ${order.id}`;
  const message = isFreezeApproved
    ? `Final Engineering Freeze complete. ${order.item || 'Order'} is ready for Production/Dispatch.`
    : `${label} for order ${order.id} (${order.item || 'order'}) is now "${status.replace('_', ' ')}".`;
  return insertNotification('order_approval_event', 0, {
    entity_id: `${order.id}:${item}:${status}:${now || Date.now()}`, lead_id: order.lead_id, user_id: targetUserId,
    due_at: null, title, message,
  });
}

// "AMC renewed" — immediate, fired to the contract's own salesperson when a new term is
// created via POST /amc/:id/renew. Distinct from the `amc_renewal` sweep type (which is the
// *upcoming-expiry* reminder on the OLD contract); this one announces the renewal itself, on
// the NEW contract, same immediate-fire pattern as notifyServiceVisitOwner/notifyOrderApprovalEvent.
function notifyAmcRenewed(newAmc, previousAmcId, ownerId) {
  return insertNotification('amc_renewed', 0, {
    entity_id: `${newAmc.id}:${ownerId}`, lead_id: newAmc.lead_id, user_id: ownerId, due_at: newAmc.expiry_date,
    title: `AMC renewed: ${newAmc.id}`,
    message: `${newAmc.item || 'AMC contract'} renewed from ${previousAmcId} — new term runs to ${new Date(newAmc.expiry_date).toISOString().slice(0, 10)}.`,
  });
}

// "Quotation sent" / "Quotation won" — immediate, same insertNotification-based pattern as
// notifyOrderApprovalEvent. entity_id includes the event so a later "won" still notifies even
// though "sent" already fired for the same quotation (each event type notifies once, not once
// ever per quotation). Found missing entirely in the P1 audit — quotation events previously
// generated no in-app notification at all.
function notifyQuotationEvent(quotation, eventType, ownerId) {
  if (!ownerId) return false;
  const titles = {
    sent: `Quotation ${quotation.id} sent`, won: `Quotation ${quotation.id} won — order created`,
    approval_required: `Quotation ${quotation.id} needs approval`, approved: `Quotation ${quotation.id} approved`,
    rejected: `Quotation ${quotation.id} rejected`, customer_response: `Customer responded to quotation ${quotation.id}`,
    clarification_requested: `Quotation ${quotation.id} sent back: please answer and resubmit`,
    expired: `Quotation ${quotation.id} expired`,
    revised: `Quotation ${quotation.id} revised by ${quotation._revised_by || 'your manager'}`,
  };
  const messages = {
    sent: `${quotation.item || 'Quotation'} (₹${quotation.amount}) sent via ${quotation.sent_via || 'a channel'}.`,
    won: `${quotation.item || 'Quotation'} (₹${quotation.amount}) marked won.`,
    approval_required: `${quotation.item || 'Quotation'} (₹${quotation.amount}) is waiting for approval.`,
    approved: `${quotation.item || 'Quotation'} has been approved and can be sent.`,
    rejected: `${quotation.item || 'Quotation'} was rejected${quotation.approval_reason ? `: ${quotation.approval_reason}` : '.'}`,
    // 20 Nov 2026 (audit): a send-back used the "is waiting for approval" text, so the approver's question never reached
    // the salesman. It now carries the question.
    clarification_requested: `The approver asked: ${quotation.approval_reason || 'please check the quotation'}. Revise or reply, then submit it again.`,
    customer_response: `The customer response was recorded as ${quotation.customer_response || 'received'}.`,
    expired: `${quotation.item || 'Quotation'} was not accepted before its validity date.`,
    // 4 Dec 2026: manager revision (services/quotation-manager-revision.js).
    revised: `New value ₹${Math.round(Number(quotation.total_amount) || 0).toLocaleString('en-IN')} (v${quotation.version_number}). ${quotation._revised_outcome === 'sent_to_super_admin' ? 'Waiting for the Super Admin approval.' : 'Approved - open it and send the revised quotation to the customer.'} Note: ${quotation._revised_note || ''}`,
  };
  // Approval decisions can repeat for the same quotation (revise -> resubmit -> decide again) and go to more than one
  // person (enquiry owner and creator), so their key includes the recipient and the decision time; the notifications
  // table is unique on (type, entity_type, entity_id, day_offset). Other events keep their once-per-quotation key.
  const DECISION_EVENTS = ['approved', 'rejected', 'approval_required', 'clarification_requested', 'revised'];
  const entityId = DECISION_EVENTS.includes(eventType) ? `${quotation.id}:${eventType}:${ownerId}:${Date.now()}` : `${quotation.id}:${eventType}`;
  return insertNotification('quotation_event', 0, {
    entity_id: entityId, lead_id: quotation.lead_id, user_id: ownerId, due_at: null,
    title: titles[eventType] || `Quotation ${quotation.id} updated`, message: messages[eventType] || '',
  });
}

function notifyOrderEvent(order, eventType, ownerId) {
  if (!ownerId) return false;
  const labels = {
    confirmed: 'confirmed',
    dispatched: 'dispatched',
    installation_assigned: 'installation engineer assigned',
    installation_scheduled: 'installation scheduled',
    installation_rescheduled: 'installation rescheduled',
    installation_completed: 'installation completed',
    production_start: 'in production',
    production_completed: 'production completed',
    completed: 'completed',
    fully_paid: 'fully paid',
    financially_cleared: 'financially cleared by Accounts',
  };
  return insertNotification('order_event', 0, {
    entity_id: `${order.id}:${eventType}`, lead_id: order.lead_id, user_id: ownerId, due_at: null,
    title: `Order ${order.id} ${labels[eventType] || eventType.replace('_', ' ')}`,
    message: `${order.item || 'Order'} for ${order.lead_name || 'the customer'} is ${labels[eventType] || eventType.replace('_', ' ')}.`,
  });
}

// "AMC contract created" — immediate, fired to the lead's own salesperson. Distinct from (and
// in addition to) notifyServiceVisitOwner, which separately tells the assigned Service Engineer
// about their first visit — found in the P1 audit that only the engineer was ever told, never
// the salesperson whose customer the contract belongs to.
function notifyAmcCreated(amc, ownerId) {
  if (!ownerId) return false;
  return insertNotification('amc_created', 0, {
    entity_id: `${amc.id}:${ownerId}`, lead_id: amc.lead_id, user_id: ownerId, due_at: amc.expiry_date,
    title: `AMC contract created: ${amc.id}`,
    message: `${amc.item || 'AMC contract'} created, valid to ${new Date(amc.expiry_date).toISOString().slice(0, 10)}.`,
  });
}

// "Spare part request approved/rejected/dispatched" — immediate, fired to the requesting
// engineer. Found missing in the P1 audit — a decision on a request previously left the
// requester with no signal besides checking the Spares screen themselves.
function notifySpareRequestDecision(request, status, partName) {
  if (!request.requested_by) return false;
  return insertNotification('spare_request_decision', 0, {
    entity_id: `${request.id}:${status}`, lead_id: null, user_id: request.requested_by, due_at: null,
    title: `Spare request ${request.id} ${status}`,
    message: `Your request for ${request.qty}x ${partName || 'part'} has been ${status}.`,
  });
}

// "Payment recorded" (Accounts/Finance) — immediate, fired to the order's own salesperson.
// entity_id includes the payment's own row id so multiple payments against the same order
// (advance, then balance) each notify — never collapsed into a single "payment happened" event.
function notifyPaymentRecorded(order, amount, type, ownerId, paymentId) {
  if (!ownerId) return false;
  return insertNotification('payment_recorded', 0, {
    entity_id: `${order.id}:${paymentId}`, lead_id: order.lead_id, user_id: ownerId, due_at: null,
    title: `Payment recorded on order ${order.id}`,
    message: `₹${amount.toLocaleString('en-IN')} (${type}) recorded against ${order.item || 'the order'}.`,
  });
}

// "Marketing campaign approved/rejected" — immediate, fired to the requester, same
// decision-notification shape as notifySpareRequestDecision.
function notifyMarketingCampaignDecision(campaign, decidedById) {
  if (!campaign.requested_by) return false;
  return insertNotification('marketing_campaign_decision', 0, {
    entity_id: `${campaign.id}:${campaign.status}`, lead_id: null, user_id: campaign.requested_by, due_at: null,
    title: `Campaign ${campaign.id} ${campaign.status}`,
    message: `"${campaign.title}" (${campaign.channel}) has been ${campaign.status}${campaign.decision_notes ? ': ' + campaign.decision_notes : '.'}`,
  });
}

function notifyMarketingCampaignActivated(campaign, activatedById) {
  if (!campaign.requested_by) return false;
  return insertNotification('marketing_campaign_activated', 0, {
    entity_id: `${campaign.id}:active`, lead_id: null, user_id: campaign.requested_by, due_at: null,
    title: `Campaign ${campaign.id} is now Active`,
    message: `"${campaign.title}" (${campaign.channel}) has launched and is now active for lead generation.`,
  });
}

function notifyMarketingCampaignCompleted(campaign, completedById) {
  if (!campaign.requested_by) return false;
  return insertNotification('marketing_campaign_completed', 0, {
    entity_id: `${campaign.id}:completed`, lead_id: null, user_id: campaign.requested_by, due_at: null,
    title: `Campaign ${campaign.id} completed`,
    message: `"${campaign.title}" has concluded.${campaign.results_notes ? ' Results: ' + campaign.results_notes : ''}`,
  });
}

function notifyDealerApproved(dealer, approverId) {
  if (!dealer.assigned_sales_rep_id) return false;
  return insertNotification('dealer_approved', 0, {
    entity_id: `${dealer.id}:approved`, lead_id: null, user_id: dealer.assigned_sales_rep_id, due_at: null,
    title: `Dealer ${dealer.name} Approved`,
    message: `${dealer.type === 'distributor' ? 'Distributor' : 'Dealer'} "${dealer.name}" (${dealer.state || 'General'}) has been approved.`,
  });
}

function notifyDealerSuspended(dealer, suspenderId, reason) {
  if (!dealer.assigned_sales_rep_id) return false;
  return insertNotification('dealer_suspended', 0, {
    entity_id: `${dealer.id}:suspended`, lead_id: null, user_id: dealer.assigned_sales_rep_id, due_at: null,
    title: `Dealer ${dealer.name} Suspended`,
    message: `${dealer.type === 'distributor' ? 'Distributor' : 'Dealer'} "${dealer.name}" has been suspended: ${reason || 'Administrative action'}.`,
  });
}

function notifyDealerLeadAssigned(dealer, lead, recipientUserId) {
  const userId = recipientUserId || dealer.assigned_sales_rep_id;
  if (!userId) return false;
  return insertNotification('dealer_lead_assigned', 0, {
    entity_id: `${dealer.id}:${lead.id}`, lead_id: lead.id, user_id: userId, due_at: null,
    title: `New Lead from ${dealer.name}`,
    // 11 Dec 2026: say who has it - the dealer's representative gets it first only when eligible and available.
    message: `Enquiry ${lead.id} (${lead.name}, ${lead.product || 'Machinery'}) sourced via ${dealer.name} ${(() => {
      const owner = lead.owner_id == null ? null : Number(lead.owner_id);
      if (owner === Number(userId)) return 'has been assigned to you.';
      if (owner) { const u = db.prepare('SELECT name FROM users WHERE id = ?').get(owner); return `was assigned to ${u ? u.name : 'another Sales Engineer'}: you were not checked in or do not cover its city or product.`; }
      return 'is waiting for assignment: no eligible Sales Engineer is available.';
    })()}`,
  });
}

// Notification types where the obligation genuinely FOLLOWS LEAD OWNERSHIP — a salesperson's
// personal duty to respond, quote, follow up or escalate. Those are the only ones that must be
// hidden from a rep once the lead has been reassigned to somebody else.
//
// Everything else (order events, installation and service-complaint assignments, visits, AMC,
// spares, dealer and marketing work) is an operational task addressed to a NAMED worker who
// does not own the lead and never will. Service Engineers, Production, Accounts and Support all
// have access_scope 'self_leads_only' yet work leads owned by sales reps, so applying the
// owner-ownership rule to those types hid the one and only signal that they had been assigned
// work: a Service Engineer assigned an installation could never see the notification telling
// them so. For those types `n.user_id === req.user.id` is the correct and sufficient check,
// and it is already applied above.
const LEAD_PIPELINE_NOTIFICATION_TYPES = new Set([
  'new_enquiry',
  'lead_not_responded',
  'lead_escalation',
  'lead_customer_responded',
  'lead_sla_breached_owner',
  'lead_sla_breached_manager',
  'lead_sla_exhausted',
  'lead_assignment_waiting',
  'quotation_expiry',
  'quotation_pre_expiry',
  'quotation_unresponded_escalation',
  'next_followup_due',
  'payment_escalation',
]);

// GET /api/notifications?status=sent — everyone sees their own + broadcast (user_id null);
// super_admin sees everything. Gated on tier (not the coarse `role` field) for consistency
// with every other router's authorization vocabulary — behaviorally identical to the previous
// `role === 'staff'` check, since `tier === 'super_admin'` and `role === 'admin'` are enforced
// as equivalent everywhere a user's tier is ever set (see resolveUserFields in routes/auth.js).
// ?limit=N (5 Nov 2026): only the newest N (the bell screen asks for 200; the Super Admin sees every notification in the
// company, which had grown to about 2,000 and slowed every page load). Without it, the full list as before.
// GET /unread-count gives the badge number over the whole list.
function visibleNotifications(user, status) {
  // 13 Dec 2026: other roles read only their own (and, for managers, broadcast) rows instead of the whole table, and each
  // enquiry is looked up once - the Inside Sales page waited on thousands of rows it then threw away.
  const supervisoryTier = ['state_head', 'branch_head', 'sales_manager', 'sales_director'].includes(user.tier);
  let rows = user.tier === 'super_admin' ? db.prepare('SELECT * FROM notifications ORDER BY sent_at DESC').all()
    : db.prepare(`SELECT * FROM notifications WHERE user_id = ?${supervisoryTier ? ' OR user_id IS NULL' : ''} ORDER BY sent_at DESC`).all(user.id);
  if (user.tier !== 'super_admin') {
    const leadStmt = db.prepare('SELECT owner_id, status FROM leads WHERE id = ?'); const leadCache = new Map();
    const leadOf = (id) => { if (!leadCache.has(id)) leadCache.set(id, leadStmt.get(id)); return leadCache.get(id); };
    const isSupervisory = ['state_head', 'branch_head', 'sales_manager', 'sales_director'].includes(user.tier);
    // Broadcast notifications (user_id IS NULL) are triage/escalation items for management tiers only
    rows = rows.filter((n) => n.user_id === user.id || (isSupervisory && n.user_id === null));

    // Filter out notifications pointing to leads that were reassigned away, deleted, or closed as lost
    rows = rows.filter((n) => {
      if (n.lead_id) {
        const lead = leadOf(n.lead_id);
        if (!lead) return false;
        if (user.access_scope === 'self_leads_only'
            && LEAD_PIPELINE_NOTIFICATION_TYPES.has(n.type)
            && lead.owner_id !== user.id) return false;
        if (lead.status === 'lost') return false;
      }
      return true;
    });
  }
  if (status) rows = rows.filter((n) => n.status === status);
  return rows;
}
router.get('/', (req, res) => {
  const rows = visibleNotifications(req.user, req.query.status);
  const limit = parseInt(req.query.limit, 10);
  res.json(Number.isFinite(limit) && limit > 0 ? rows.slice(0, Math.min(limit, 500)) : rows);
});
router.get('/unread-count', (req, res) => {
  const rows = visibleNotifications(req.user, null);
  res.json({ unread: rows.filter((n) => n.status !== 'read').length, total: rows.length });
});

// Response tracking (stage 09 "Response Tracking": Read/Opened/Replied/Accepted/Rejected).
// Status only ever advances forward on the overall record, but each action's own
// timestamp is always stamped (first time only) so out-of-order calls aren't lost.
const RESPONSE_ACTIONS = { read: 'read', open: 'opened', reply: 'replied', accept: 'accepted', reject: 'rejected' };
const STATUS_RANK = { sent: 0, read: 1, opened: 1, replied: 2, accepted: 3, rejected: 3 };

// POST /api/notifications/mark-all-read — mark all visible unread notifications as read
// Super Admin 2.1: notification settings (Super Admin only). Declared before '/:id/:action'.
const NOTIFICATION_GROUP = { lead: 'Enquiries', lead_action: 'Enquiries', task: 'Follow-ups', quotation: 'Quotations', order: 'Orders & payments',
  payment_report: 'Orders & payments', payment_instalment: 'Orders & payments', amc: 'AMC', service_visit: 'Service', service_complaint: 'Service',
  spare_part_request: 'Service', marketing_campaign: 'Marketing', dealer: 'Dealers', digest: 'Daily summary', audit: 'Super Admin updates', marketing_content: 'Marketing' };
const notificationLabel = (t) => t.replace(/_/g, ' ').replace(/\bamc\b/g, 'AMC').replace(/\bsla\b/g, 'SLA').replace(/^./, (c) => c.toUpperCase());
function notificationCatalog() {
  const disabled = disabledNotificationTypes();
  return Object.keys(ENTITY_TYPE).sort().map((type) => ({
    type, label: notificationLabel(type), group: NOTIFICATION_GROUP[ENTITY_TYPE[type]] || 'Other',
    mandatory: MANDATORY_NOTIFICATION_TYPES.has(type), enabled: isNotificationTypeEnabled(type) && !disabled.has(type),
  }));
}
router.get('/settings', (req, res) => {
  if (!req.user || req.user.tier !== 'super_admin') return res.status(403).json({ error: 'Only a Super Admin can configure notifications' });
  res.json({ types: notificationCatalog() });
});
router.put('/settings', (req, res) => {
  if (!req.user || req.user.tier !== 'super_admin') return res.status(403).json({ error: 'Only a Super Admin can configure notifications' });
  const disabled = (req.body || {}).disabled;
  if (!Array.isArray(disabled)) return res.status(400).json({ error: 'disabled must be a list of notification types' });
  const unknown = disabled.filter((t) => !Object.prototype.hasOwnProperty.call(ENTITY_TYPE, t));
  if (unknown.length) return res.status(400).json({ error: `Unknown notification types: ${unknown.join(', ')}` });
  const locked = disabled.filter((t) => MANDATORY_NOTIFICATION_TYPES.has(t));
  if (locked.length) return res.status(400).json({ error: `These approval and escalation notifications cannot be switched off: ${locked.join(', ')}` });
  const before = [...disabledNotificationTypes()].sort();
  const after = [...new Set(disabled)].sort();
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(NOTIFICATION_SETTINGS_KEY, JSON.stringify({ disabled: after }), req.user.id, Date.now());
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    require('./audit-log').audit(req.user.id, 'settings_changed', 'app_settings', NOTIFICATION_SETTINGS_KEY, {
      switched_off: after.filter((t) => !before.includes(t)), switched_on: before.filter((t) => !after.includes(t)),
    });
  }
  res.json({ types: notificationCatalog() });
});

router.post('/mark-all-read', (req, res) => {
  const now = Date.now();
  if (req.user.tier === 'super_admin') {
    db.prepare("UPDATE notifications SET status = 'read', read_at = COALESCE(read_at, ?) WHERE status != 'read'").run(now);
  } else {
    const isSupervisory = ['state_head', 'branch_head', 'sales_manager', 'sales_director'].includes(req.user.tier);
    if (isSupervisory) {
      const scopeBranch = req.user.branch;
      const scopeState = req.user.state;
      const teamUsers = db.prepare(`SELECT id FROM users WHERE (branch = ? OR state = ?) AND is_active = 1`).all(scopeBranch || '', scopeState || '');
      const teamIds = teamUsers.map(u => u.id);
      if (teamIds.length) {
        const inTeam = `IN (${teamIds.map(() => '?').join(',')})`;
        db.prepare(`UPDATE notifications SET status = 'read', read_at = COALESCE(read_at, ?) WHERE (user_id ${inTeam} OR user_id = ? OR user_id IS NULL) AND status != 'read'`).run(now, ...teamIds, req.user.id);
      } else {
        db.prepare("UPDATE notifications SET status = 'read', read_at = COALESCE(read_at, ?) WHERE (user_id = ? OR user_id IS NULL) AND status != 'read'").run(now, req.user.id);
      }
    } else {
      db.prepare("UPDATE notifications SET status = 'read', read_at = COALESCE(read_at, ?) WHERE (user_id = ? OR user_id IS NULL) AND status != 'read'").run(now, req.user.id);
    }
  }
  res.json({ success: true, message: 'All notifications marked as read' });
});

router.patch('/:id/:action', (req, res) => {
  const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!n) return res.status(404).json({ error: 'Notification not found' });
  // Same visibility rule as GET / — your own notifications, any broadcast (user_id null), or
  // super_admin acting on anyone's. Supervisory tiers can also act on team members in their branch/state.
  if (n.user_id !== null && n.user_id !== req.user.id && req.user.tier !== 'super_admin') {
    const isSupervisory = ['state_head', 'branch_head', 'sales_manager', 'sales_director'].includes(req.user.tier);
    let allowed = false;
    if (isSupervisory) {
      const recipient = db.prepare('SELECT state, branch FROM users WHERE id = ?').get(n.user_id);
      if (recipient) {
        if (req.user.tier === 'state_head' && recipient.state === req.user.state) allowed = true;
        else if (req.user.tier === 'branch_head' && (recipient.branch === req.user.branch || recipient.state === req.user.state)) allowed = true;
        else if (req.user.tier === 'sales_manager' && recipient.state === req.user.state) allowed = true;
      }
    }
    if (!allowed) {
      return res.status(403).json({ error: 'Not your notification' });
    }
  }
  if (req.params.action === 'unread') {
    db.prepare("UPDATE notifications SET status = 'sent', read_at = NULL WHERE id = ?").run(n.id);
    return res.json(db.prepare('SELECT * FROM notifications WHERE id = ?').get(n.id));
  }
  const status = RESPONSE_ACTIONS[req.params.action];
  if (!status) return res.status(400).json({ error: 'action must be one of: ' + [...Object.keys(RESPONSE_ACTIONS), 'unread'].join(', ') });

  const newStatus = STATUS_RANK[status] >= STATUS_RANK[n.status] ? status : n.status;
  // Safe to interpolate: `status` is checked against the RESPONSE_ACTIONS whitelist above.
  db.prepare(`UPDATE notifications SET status = ?, ${status}_at = COALESCE(${status}_at, ?) WHERE id = ?`)
    .run(newStatus, Date.now(), n.id);
  res.json(db.prepare('SELECT * FROM notifications WHERE id = ?').get(n.id));
});

/**
 * 21 Dec 2026 (owner rule: no automatic reassignment because of inactivity; audit decision D5): the first-contact deadline
 * passed with no call. The enquiry stays with its engineer; the engineer's manager and the State Head get ONE notice per
 * assignment with the engineer the CRM suggests (coverage + workload), to move it themselves if they decide to.
 */
/** 21 Dec 2026 (audit D3): the State Head of the enquiry's state (Super Admin when none) decides Close / Keep open. */
function notifyLeadCloseRequest(lead, count) {
  const recipients = new Set();
  if (lead.state) { const sh = stateHeadOrAdmin(lead.state); if (sh) recipients.add(sh.id); }
  if (!recipients.size) db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().forEach((u) => recipients.add(u.id));
  recipients.forEach((uid) => insertNotification('lead_close_request', 0, {
    entity_id: `${lead.id}:close-request:${count}:${uid}`, lead_id: lead.id, user_id: uid, due_at: null,
    title: `Close ${lead.name || `enquiry ${lead.id}`}? ${count} unanswered calls`,
    message: `The customer did not answer ${count} calls in a row. The enquiry stays open until you choose Close or Keep open (State Head dashboard, Close requests).`,
  }));
  return recipients.size;
}

function notifyLeadSlaMoveSuggested(lead, ownerId, suggested) {
  const recipients = new Set();
  const owner = ownerId ? db.prepare('SELECT name, manager_id FROM users WHERE id = ?').get(ownerId) : null;
  if (owner && owner.manager_id) recipients.add(owner.manager_id);
  if (lead.state) { const sh = stateHeadOrAdmin(lead.state); if (sh) recipients.add(sh.id); }
  if (!recipients.size) db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().forEach((u) => recipients.add(u.id));
  let sent = 0;
  recipients.forEach((uid) => {
    if (insertNotification('lead_sla_breached_manager', 0, {
      entity_id: `${lead.id}:suggest:${lead.assigned_at || 0}:${uid}`, lead_id: lead.id, user_id: uid, due_at: null,
      title: `Overdue first contact: ${lead.name || `enquiry ${lead.id}`}`,
      message: `${owner ? owner.name : 'The engineer'} has not called yet and the first-contact time has passed. The enquiry stays with them.${suggested ? ` Suggested engineer if you decide to move it: ${suggested.name} (coverage and workload).` : ' No other eligible engineer is free in this territory.'}`,
    })) sent += 1;
  });
  return sent;
}

function notifyLeadSlaBreach(lead, prevOwnerId, newOwnerId, isExhausted) {
  if (isExhausted) {
    const recipients = new Set();
    if (prevOwnerId) {
      const prevOwner = db.prepare('SELECT manager_id FROM users WHERE id = ?').get(prevOwnerId);
      if (prevOwner && prevOwner.manager_id) recipients.add(prevOwner.manager_id);
    }
    if (lead.state) {
      const sh = stateHeadOrAdmin(lead.state);
      if (sh) recipients.add(sh.id);
    }
    const admins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
    if (!recipients.size) admins.forEach((id) => recipients.add(id));

    recipients.forEach((uid) => {
      insertNotification('lead_sla_exhausted', 0, {
        entity_id: `${lead.id}:exhausted:${uid}`, lead_id: lead.id, user_id: uid, due_at: null,
        title: `URGENT: Lead ${lead.id} SLA Breached - No Backup Available`,
        message: `Lead ${lead.id} (${lead.name}) in ${lead.state || 'General'} breached SLA of ${lead.sla_hours || 24}h and has no eligible backup sales reps.`,
      });
    });
    return true;
  }

  // Reassigned
  if (prevOwnerId) {
    insertNotification('lead_sla_breached_owner', 0, {
      entity_id: `${lead.id}:prev:${prevOwnerId}`, lead_id: lead.id, user_id: prevOwnerId, due_at: null,
      title: `Lead SLA breached: ${lead.id}`,
      message: `Lead ${lead.id} (${lead.name}) response SLA was breached. The lead has been reassigned.`,
    });
  }

  const mgrRecipients = new Set();
  if (prevOwnerId) {
    const prevOwner = db.prepare('SELECT manager_id FROM users WHERE id = ?').get(prevOwnerId);
    if (prevOwner && prevOwner.manager_id) mgrRecipients.add(prevOwner.manager_id);
  }
  if (lead.state) {
    const sh = stateHeadOrAdmin(lead.state);
    if (sh) mgrRecipients.add(sh.id);
  }

  mgrRecipients.forEach((uid) => {
    insertNotification('lead_sla_breached_manager', 0, {
      entity_id: `${lead.id}:sla_mgr:${uid}`, lead_id: lead.id, user_id: uid, due_at: null,
      title: `Escalation: Lead ${lead.id} SLA Breached`,
      message: `Lead ${lead.id} (${lead.name}) breached SLA and was reassigned to a backup sales rep.`,
    });
  });

  return true;
}

function notifyQuotationApprovalRequest(quotation, ownerId) {
  const lead = db.prepare('SELECT state FROM leads WHERE id = ?').get(quotation.lead_id);
  const recipients = new Set();
  if (lead && lead.state) {
    const sh = stateHeadOrAdmin(lead.state);
    if (sh) recipients.add(sh.id);
  }
  const admins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
  admins.forEach((id) => recipients.add(id));
  // SE-105: also the approver the request is routed to (Branch Head, Sales Head, ...), using the
  // same lookup as the approval reminders (active users of that tier who can see the lead).
  const current = db.prepare('SELECT current_approver_tier, required_approver_tier FROM quotations WHERE id = ?').get(quotation.id) || quotation;
  const tier = current.current_approver_tier || current.required_approver_tier;
  if (tier) {
    try {
      const fullLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(quotation.lead_id);
      require('../services/approval-sla').approversFor(tier, fullLead).forEach((id) => recipients.add(id));
    } catch (err) {
      console.warn('[notifications] approver lookup failed:', err.message);
    }
  }

  // Who asked, for which customer, how much: enough to decide whether to open it now.
  const leadInfo = db.prepare('SELECT name, company FROM leads WHERE id = ?').get(quotation.lead_id) || {};
  const requester = quotation.created_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(quotation.created_by) : null;
  const pct = Number(quotation.discount_pct || 0);
  const detail = [
    leadInfo.company || leadInfo.name, quotation.item,
    pct > 0 ? `${pct}% discount` : null,
    requester ? `requested by ${requester.name}` : null,
  ].filter(Boolean).join(' · ');
  // Version 1 keeps the original id; a revision that needs approval again gets its own id
  // (insertNotification ignores duplicates, which would otherwise swallow the re-request).
  const version = Number(quotation.version_number) || 1;
  const suffix = version > 1 ? `:v${version}` : '';
  recipients.forEach((uid) => {
    insertNotification('quotation_approval_requested', 0, {
      entity_id: `${quotation.id}:approval_req${suffix}:${uid}`, lead_id: quotation.lead_id, user_id: uid, due_at: null,
      title: `Quotation Approval Requested: ${quotation.id}`,
      message: `Quotation ${quotation.id} (₹${quotation.amount || 0}) requires discount/pricing review and approval.${detail ? ` ${detail}.` : ''}`,
    });
  });
  return true;
}

function notifyOrderReceived(order, salesRepId) {
  const recipients = new Set();
  if (salesRepId) recipients.add(salesRepId);
  if (salesRepId) {
    const rep = db.prepare('SELECT manager_id FROM users WHERE id = ?').get(salesRepId);
    if (rep && rep.manager_id) recipients.add(rep.manager_id);
  }
  const prodUsers = db.prepare("SELECT id FROM users WHERE tier = 'production' AND is_active = 1").all().map((u) => u.id);
  prodUsers.forEach((id) => recipients.add(id));

  recipients.forEach((uid) => {
    insertNotification('order_received', 0, {
      entity_id: `${order.id}:received:${uid}`, lead_id: order.lead_id, user_id: uid, due_at: null,
      title: `New Order Received: ${order.id}`,
      message: `Order ${order.id} for ${order.lead_name || 'customer'} (₹${order.amount || 0}) has been created.`,
    });
  });
  return true;
}

function notifyDealerActivated(dealer, actorId) {
  if (!dealer.assigned_sales_rep_id) return false;
  return insertNotification('dealer_activated', 0, {
    entity_id: `${dealer.id}:activated`, lead_id: null, user_id: dealer.assigned_sales_rep_id, due_at: null,
    title: `Dealer ${dealer.name} Reactivated`,
    message: `${dealer.type === 'distributor' ? 'Distributor' : 'Dealer'} "${dealer.name}" has been reactivated.`,
  });
}

function notifyDealerRepAssigned(dealer, repId, actorId) {
  if (!repId) return false;
  return insertNotification('dealer_rep_assigned', 0, {
    entity_id: `${dealer.id}:rep:${repId}`, lead_id: null, user_id: repId, due_at: null,
    title: `Assigned as Relationship Manager for ${dealer.name}`,
    message: `You have been assigned as the representative for dealer ${dealer.name} (${dealer.state || 'General'}).`,
  });
}

function notifyMarketingCampaignRequested(campaign) {
  const recipients = new Set();
  if (campaign.state) {
    const sh = stateHeadOrAdmin(campaign.state);
    if (sh) recipients.add(sh.id);
  }
  const admins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
  admins.forEach((id) => recipients.add(id));

  recipients.forEach((uid) => {
    insertNotification('marketing_campaign_requested', 0, {
      entity_id: `${campaign.id}:req:${uid}`, lead_id: null, user_id: uid, due_at: null,
      title: `Campaign Approval Requested: ${campaign.id}`,
      message: `Marketing campaign "${campaign.title}" (${campaign.channel}) requested with budget ₹${campaign.budget || 0}.`,
    });
  });
  return true;
}

function notifyServiceComplaintSlaExhausted(complaint) {
  const recipients = new Set();
  if (complaint.state) {
    const sh = stateHeadOrAdmin(complaint.state);
    if (sh) recipients.add(sh.id);
  }
  const supportUsers = db.prepare("SELECT id FROM users WHERE (tier = 'support' OR tier = 'super_admin') AND is_active = 1").all().map((u) => u.id);
  supportUsers.forEach((id) => recipients.add(id));

  recipients.forEach((uid) => {
    insertNotification('service_complaint_sla_exhausted', 0, {
      entity_id: `${complaint.id}:exhausted:${uid}`, lead_id: complaint.lead_id || null, user_id: uid, due_at: null,
      title: `URGENT: Complaint ${complaint.id} SLA Exhausted`,
      message: `Complaint ${complaint.id} (${complaint.name}) in ${complaint.state} has breached SLA with no eligible backup engineers.`,
    });
  });
  return true;
}

function notifyVisitOverdueEscalation(visit, prevOwnerId, newOwnerId, isExhausted) {
  const recipients = new Set();
  if (visit.lead_state) {
    const sh = stateHeadOrAdmin(visit.lead_state);
    if (sh) recipients.add(sh.id);
  }
  if (prevOwnerId) {
    const prev = db.prepare('SELECT manager_id FROM users WHERE id = ?').get(prevOwnerId);
    if (prev && prev.manager_id) recipients.add(prev.manager_id);
  }

  recipients.forEach((uid) => {
    insertNotification('service_visit_overdue_escalation', 0, {
      entity_id: `${visit.id}:overdue_esc:${uid}`, lead_id: visit.lead_id || null, user_id: uid, due_at: null,
      title: isExhausted ? `URGENT: Service Visit ${visit.id} Overdue (No Backup)` : `Escalation: Service Visit ${visit.id} Overdue Reassigned`,
      message: isExhausted
        ? `Service visit ${visit.id} for ${visit.lead_name || 'customer'} is overdue since ${visit.scheduled_date} with no available backup.`
        : `Service visit ${visit.id} for ${visit.lead_name || 'customer'} was overdue since ${visit.scheduled_date} and has been reassigned.`,
    });
  });
  return true;
}

function notifyServiceComplaintUnassigned(complaint, failureReason, fallbackManagerId) {
  const recipients = new Set();
  if (fallbackManagerId) recipients.add(Number(fallbackManagerId));

  // Alert Super Admins
  const superAdmins = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
  superAdmins.forEach((id) => recipients.add(id));

  // Alert Regional State Head if matching state exists
  if (complaint.state) {
    const sh = stateHeadOrAdmin(complaint.state);
    if (sh) recipients.add(sh.id);
  }

  recipients.forEach((uid) => {
    insertNotification('service_complaint_unassigned', 0, {
      entity_id: `${complaint.id}:unassigned:${uid}`,
      lead_id: complaint.lead_id || null,
      user_id: uid,
      due_at: null,
      title: `ATTENTION: Unassigned Service Ticket ${complaint.id}`,
      message: `Ticket ${complaint.id} (${complaint.name || 'Customer'} - ${complaint.product || 'Machinery'}) could not be automatically assigned. Reason: ${failureReason || 'No eligible engineer available'}.`,
    });
  });
  return true;
}

module.exports = router;
module.exports.runReminderSweep = runReminderSweep;
module.exports.notifyLeadSlaMoveSuggested = notifyLeadSlaMoveSuggested;
module.exports.notifyLeadCloseRequest = notifyLeadCloseRequest;
module.exports.isNotificationTypeEnabled = isNotificationTypeEnabled;
module.exports.notifyNewEnquiryOwner = notifyNewEnquiryOwner;
module.exports.notifyNoEligibleSalesEngineer = notifyNoEligibleSalesEngineer;
module.exports.notifyServiceVisitOwner = notifyServiceVisitOwner;
module.exports.notifyServiceComplaintAssigned = notifyServiceComplaintAssigned;
module.exports.notifyServiceComplaintReassigned = notifyServiceComplaintReassigned;
module.exports.notifyServiceComplaintUnassigned = notifyServiceComplaintUnassigned;
module.exports.notifyFollowup = notifyFollowup;
module.exports.notifyLeadCustomerResponded = notifyLeadCustomerResponded;
module.exports.notifyServiceComplaintResolved = notifyServiceComplaintResolved;
module.exports.notifyServiceComplaintVisitScheduled = notifyServiceComplaintVisitScheduled;
module.exports.notifyServiceComplaintVisitRescheduled = notifyServiceComplaintVisitRescheduled;
module.exports.notifyServiceComplaintClosed = notifyServiceComplaintClosed;
module.exports.notifyOrderApprovalEvent = notifyOrderApprovalEvent;
module.exports.notifyAmcRenewed = notifyAmcRenewed;
module.exports.notifyQuotationEvent = notifyQuotationEvent;
module.exports.notifyOrderEvent = notifyOrderEvent;
module.exports.notifyAmcCreated = notifyAmcCreated;
module.exports.notifySpareRequestDecision = notifySpareRequestDecision;
module.exports.notifyPaymentRecorded = notifyPaymentRecorded;
module.exports.notifyMarketingCampaignDecision = notifyMarketingCampaignDecision;
module.exports.notifyMarketingCampaignActivated = notifyMarketingCampaignActivated;
module.exports.notifyMarketingCampaignCompleted = notifyMarketingCampaignCompleted;
module.exports.notifyAmcExpired = notifyAmcExpired;
module.exports.notifyAmcRenewalDue = notifyAmcRenewalDue;
module.exports.notifyDealerApproved = notifyDealerApproved;
module.exports.notifyDealerSuspended = notifyDealerSuspended;
module.exports.notifyDealerActivated = notifyDealerActivated;
module.exports.notifyDealerRepAssigned = notifyDealerRepAssigned;
module.exports.notifyDealerLeadAssigned = notifyDealerLeadAssigned;
module.exports.notifyLeadSlaBreach = notifyLeadSlaBreach;
module.exports.notifyQuotationApprovalRequest = notifyQuotationApprovalRequest;
module.exports.notifyOrderReceived = notifyOrderReceived;
module.exports.notifyMarketingCampaignRequested = notifyMarketingCampaignRequested;
module.exports.notifyServiceComplaintSlaExhausted = notifyServiceComplaintSlaExhausted;
module.exports.notifyVisitOverdueEscalation = notifyVisitOverdueEscalation;
module.exports.insertNotification = insertNotification;
module.exports.REMINDER_SCHEDULE = REMINDER_SCHEDULE;
module.exports.REMINDER_FINDERS = REMINDER_FINDERS;
