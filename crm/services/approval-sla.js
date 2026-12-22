/**
 * Pending discount-approval SLA (RBAC doc section 3.5: "automatic reminders for pending approvals"
 * and "escalation of overdue approval requests").
 *
 * Both timings are business policy, so neither has a built-in value: until the Super Admin sets
 * them (PUT /api/settings/approval-sla) the sweep does nothing.
 *
 *   approval_reminder_hours   - once a pending request is this old, remind the approver tier
 *                               it is waiting on (once per pending cycle).
 *   approval_escalation_hours - once it is this old, move it one step up the same ladder the
 *                               manual "escalate" action uses, and notify the new tier and the
 *                               requester. The escalation starts a new pending cycle, so the next
 *                               tier gets its own reminder/escalation window.
 *
 * A "pending cycle" starts at the latest submitted / resubmitted / escalated row in
 * quotation_discount_approvals for the quotation (falling back to the quotation's updated_at for
 * requests that predate that history). Reminders and escalations are recorded as rows in that same
 * history, which is what keeps repeated sweeps idempotent.
 */

const db = require('../db');
const { audit } = require('../routes/audit-log');

const MAX_HOURS = 24 * 30;

/** Follow the configured discount-policy links instead of assuming a fixed job-title ladder. */
function nextConfiguredApproverTier(currentTier, lead, quotation = {}) {
  const central = require('./approval-policy').centralMode();
  if (central) return currentTier === 'super_admin' ? null : 'super_admin';
  if (!currentTier || currentTier === 'super_admin') return null;

  const { getEffectiveDiscountPolicy } = require('./rbac-discount-engine');
  const context = {
    product_category: quotation.product_category || null,
    branch_or_state: (lead && (lead.state || lead.branch)) || null,
    transaction_type: quotation.transaction_type || 'machine_quotation',
  };
  const seen = new Set([currentTier]);
  let tier = currentTier;
  for (let hops = 0; hops < 12; hops += 1) {
    const dummy = { id: 0, role: tier === 'super_admin' ? 'admin' : 'staff', tier,
      state: context.branch_or_state, branch: context.branch_or_state };
    const policy = getEffectiveDiscountPolicy(dummy, context);
    const candidates = [policy.next_approver_tier, policy.further_escalation_tier, policy.final_approver_tier]
      .map((x) => String(x || '').trim()).filter((x, i, all) => x && all.indexOf(x) === i);
    let followed = false;
    for (const candidate of candidates) {
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      if (candidate === 'super_admin') return candidate;
      const available = approversFor(candidate, lead);
      const actuallyCovered = available.filter((id) => {
        const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(id);
        return user && user.tier === candidate;
      });
      if (actuallyCovered.length) return candidate;
      // No employee at this configured tier covers the customer. Follow that tier's own policy
      // rather than assigning an approval that cannot be acted on.
      tier = candidate;
      followed = true;
      break;
    }
    if (!followed) return null;
  }
  return null; // malformed/cyclic policy: fail closed and do not invent another approver.
}

function readHours(key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return null;
  try {
    const v = JSON.parse(row.value);
    return v === null || v === undefined ? null : Number(v);
  } catch (_) { return null; }
}

function getApprovalSlaConfig() {
  return {
    reminder_hours: readHours('approval_reminder_hours'),
    escalation_hours: readHours('approval_escalation_hours'),
  };
}

/** Validates a requested config; returns an error string or null. null values disable a step. */
function validateApprovalSlaConfig({ reminder_hours: r, escalation_hours: e }) {
  for (const [name, v] of [['reminder_hours', r], ['escalation_hours', e]]) {
    if (v === null || v === undefined) continue;
    if (!Number.isFinite(Number(v)) || Number(v) <= 0 || Number(v) > MAX_HOURS) {
      return `${name} must be a positive number of hours up to ${MAX_HOURS}, or null to disable`;
    }
  }
  if (r != null && e != null && Number(e) <= Number(r)) {
    return 'escalation_hours must be greater than reminder_hours';
  }
  return null;
}

function pendingCycleStart(q) {
  const row = db.prepare(`
    SELECT MAX(created_at) AS t FROM quotation_discount_approvals
    WHERE quotation_id = ? AND action IN ('submitted', 'resubmitted', 'escalated')
  `).get(q.id);
  return (row && row.t) || q.updated_at || q.created_at;
}

/** Active users of a tier who can see this quotation's lead (same scope rule as the routes). */
function approversFor(tier, lead) {
  const { quotationVisible } = require('../routes/quotations');
  const rows = db.prepare('SELECT * FROM users WHERE tier = ? AND is_active = 1').all(tier);
  const visible = rows.filter((u) => quotationVisible(lead, u));
  if (visible.length) return visible.map((u) => u.id);
  // Nobody of that tier covers this lead: the Super Admins are the final authority.
  return db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
}

function notify(type, uid, q, cycleStart, title, message) {
  const { insertNotification } = require('../routes/notifications');
  insertNotification(type, 0, {
    entity_id: `${q.id}:${type}:${cycleStart}:${uid}`, lead_id: q.lead_id, user_id: uid, due_at: null, title, message,
  });
}

function historyRow(q, action, escalatedTo, remarks, now) {
  db.prepare(`
    INSERT INTO quotation_discount_approvals (
      quotation_id, version_number, requested_by, requested_by_tier,
      requested_discount_pct, discount_amount, base_amount, net_amount,
      discount_reason, action, actor_id, actor_name, actor_tier,
      escalated_to_tier, remarks, created_at, target_approver_tier
    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 'System (approval SLA)', NULL, ?, ?, ?, ?)
  `).run(
    q.id, Number(q.version_number) || 1, q.created_by || 0,
    Number(q.discount_pct) || 0, q.discount_amount || 0, q.gross_amount || 0, q.net_amount || 0,
    q.discount_reason, action, escalatedTo, remarks, now,
    escalatedTo || q.current_approver_tier || q.required_approver_tier || 'super_admin',
  );
}

function runApprovalSlaSweep(now = Date.now()) {
  const cfg = getApprovalSlaConfig();
  const result = { configured: cfg.reminder_hours != null || cfg.escalation_hours != null, reminded: 0, escalated: 0 };
  if (!result.configured) return result;

  const pending = db.prepare("SELECT * FROM quotations WHERE approval_status = 'pending'").all();
  for (const q of pending) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
    if (!lead) continue;
    const start = pendingCycleStart(q);
    const ageHours = (now - start) / 3600000;
    const tier = q.current_approver_tier || q.required_approver_tier || 'branch_head';

    // Escalation first: an overdue request moves up instead of getting a stale reminder.
    if (cfg.escalation_hours != null && ageHours >= cfg.escalation_hours && tier !== 'super_admin') {
      const nextTier = nextConfiguredApproverTier(tier, lead, q);
      if (!nextTier || nextTier === tier) continue;
      const remarks = `Automatically escalated to ${nextTier}: pending ${Math.floor(ageHours)}h with ${tier} (limit ${cfg.escalation_hours}h)`;
      db.transaction(() => {
        db.prepare('UPDATE quotations SET current_approver_tier = ?, approval_reason = ?, updated_at = ? WHERE id = ?')
          .run(nextTier, remarks, now, q.id);
        historyRow(q, 'escalated', nextTier, remarks, now);
        audit(null, 'quotation_discount_escalated', 'quotation', q.id, {
          automatic: true, from_tier: tier, escalated_to_tier: nextTier,
          pending_hours: Math.floor(ageHours), escalation_hours: cfg.escalation_hours,
          requested_discount_pct: Number(q.discount_pct) || 0,
        });
      })();
      const title = `Approval escalated to you: ${q.id}`;
      const msg = `Quotation ${q.id} (${Number(q.discount_pct) || 0}% discount) was pending ${Math.floor(ageHours)}h with ${tier} and has been escalated to ${nextTier}.`;
      approversFor(nextTier, lead).forEach((uid) => notify('quotation_approval_escalated', uid, q, now, title, msg));
      if (q.created_by) notify('quotation_approval_escalated', q.created_by, q, now, `Your approval request was escalated: ${q.id}`, msg);
      result.escalated += 1;
      continue;
    }

    if (cfg.reminder_hours != null && ageHours >= cfg.reminder_hours) {
      const already = db.prepare(`
        SELECT 1 FROM quotation_discount_approvals
        WHERE quotation_id = ? AND action = 'reminder_sent' AND created_at >= ?
      `).get(q.id, start);
      if (already) continue;
      const remarks = `Reminder: pending ${Math.floor(ageHours)}h with ${tier} (reminder after ${cfg.reminder_hours}h)`;
      historyRow(q, 'reminder_sent', null, remarks, now);
      audit(null, 'quotation_approval_reminder', 'quotation', q.id, {
        approver_tier: tier, pending_hours: Math.floor(ageHours), reminder_hours: cfg.reminder_hours,
      });
      const title = `Approval pending: ${q.id}`;
      const msg = `Quotation ${q.id} (${Number(q.discount_pct) || 0}% discount) has waited ${Math.floor(ageHours)}h for ${tier} approval.`;
      approversFor(tier, lead).forEach((uid) => notify('quotation_approval_reminder', uid, q, start, title, msg));
      result.reminded += 1;
    }
  }
  return result;
}

module.exports = {
  approversFor,
  nextConfiguredApproverTier,
  getApprovalSlaConfig,
  validateApprovalSlaConfig,
  runApprovalSlaSweep,
};
