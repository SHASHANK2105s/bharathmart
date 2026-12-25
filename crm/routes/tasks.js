const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { MANAGEMENT_TIERS, isLeadVisible, managementScopeAllows } = require('./leads');
const { notifyFollowup } = require('./notifications');
const { audit } = require('./audit-log');
const { recordLeadActivity } = require('../services/lead-activity');
// Authoritative branch/city scope. Replaces the old free-text `owner_branch === req.user.branch`
// comparison so task visibility cannot diverge from every other scoped route.
const { resolveBranchScope } = require('./branch-scope');
const { getTodayKolkataISO, parseKolkataDateTime } = require('../services/hrms-geo');
const { requireControlCentreContext, requireModulePermission } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requireAuth);
router.use((req, res, next) => require('../services/inside-sales-policy').blockInsideSalesSalesActivity(req, res, next));
router.use(requireControlCentreContext({ calls_whatsapp_followups: 'sales.followups' }));

function nextId() {
  return db.nextSequentialId('tasks', 'TSK-');
}
const FOLLOWUP_TYPES = ['Call', 'WhatsApp', 'Email', 'Meeting', 'Site Visit', 'Other', 'Follow-up Call'];
const OUTCOMES = ['Customer Interested', 'Customer Requested Quotation', 'Customer Requested Callback', 'Customer Not Interested', 'Customer Unreachable', 'Meeting Completed', 'Site Visit Required', 'Other'];
function taskDueAt(body) {
  if (body.due_at) { const ts = new Date(body.due_at).getTime(); if (Number.isFinite(ts)) return ts; }
  if (!body.due_date) return null;
  const ts = parseKolkataDateTime(body.due_date, body.due_time || '09:00');
  return Number.isFinite(ts) ? ts : null;
}
function canManage(task, user) {
  if (task.owner_id === user.id) return true;
  if (!(user.role === 'admin' || MANAGEMENT_TIERS.includes(user.tier))) return false;
  if (user.role === 'admin') return true;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(task.lead_id);
  return !!(lead && managementScopeAllows(user, lead.state, lead));
}

function resolveResponseForTask(task, actorId, outcome) {
  if (!task.response_action_id) return;
  const response = db.prepare('SELECT * FROM lead_actions WHERE id = ? AND lead_id = ?').get(task.response_action_id, task.lead_id);
  if (!response || response.response_status === 'resolved') return;
  const now = Date.now();
  db.prepare("UPDATE lead_actions SET response_status = 'resolved', response_status_note = COALESCE(?, response_status_note), response_updated_at = ?, response_updated_by = ?, objection_status = CASE WHEN objection_status IS NULL THEN NULL ELSE 'resolved' END WHERE id = ?")
    .run(outcome ? `Follow-up completed: ${String(outcome).slice(0, 300)}` : 'Follow-up completed', now, actorId, response.id);
  audit(actorId, 'customer_response_action_completed', 'lead_action', response.id, { task_id: task.id, previous_status: response.response_status, new_status: 'resolved' });
}

// 22 Dec 2026 (performance): the follow-up list read. Someone who sees only their own work (scope 'own', alone or inside an
// intersection) reads only their own follow-ups; everyone else reads them all, as before. matchesTaskOwner still decides
// every row, so who sees what is unchanged.
const TASK_LIST_SQL = `
    SELECT t.*, u.name as owner_name, u.state as owner_state, u.branch as owner_branch,
           u.branch_id as owner_branch_id, l.name as lead_name, l.phone as lead_phone,
           l.status as _lead_status, l.owner_id as _lead_owner, l.assigned_at as _lead_assigned
    FROM tasks t
    LEFT JOIN users u ON u.id = t.owner_id
    LEFT JOIN leads l ON l.id = t.lead_id`;
function readTaskRows(user) {
  const scope = resolveBranchScope(user);
  const own = user.role !== 'admin' && scope && !scope.unrestricted
    && (scope.kind === 'own' ? scope : scope.kind === 'intersection' ? (scope.restrictions || []).find((r) => r.kind === 'own') : null);
  let rows = own ? db.prepare(`${TASK_LIST_SQL}\n    WHERE t.owner_id = ?\n    ORDER BY t.due_date ASC, t.rowid`).all(own.selfId)
    : db.prepare(`${TASK_LIST_SQL}\n    ORDER BY t.due_date ASC\n  `).all();
  if (user.role !== 'admin' && !scope.unrestricted) rows = rows.filter((t) => matchesTaskOwner(t, scope));
  return rows;
}

// Visibility gated the same access_scope way as every other list in the app (leads, orders,
// amc, attendance) — a State Head/Branch Head/Sales Manager sees their whole team's follow-ups,
// not just their own; an individual contributor sees only their own.
router.get('/', requireModulePermission('calls_whatsapp_followups', 'V', { emptyListOnDeny: true }), (req, res) => {
  const rows = readTaskRows(req.user);
  // 18 Dec 2026 (D3): why an open follow-up is no longer its owner's work (enquiry lost, or moved to another engineer).
  const { staleReason } = require('../services/se-workboard');
  res.json(rows.map(({ _lead_status, _lead_owner, _lead_assigned, ...t }) => ({
    ...t, stale_reason: t.lead_id ? staleReason(t, { status: _lead_status, owner_id: _lead_owner, assigned_at: _lead_assigned }) : null,
  })));
});

// Row-level equivalent of userPredicateFromScope for a task's owner.
//
// A task has no city of its own, so an explicit `assigned_cities` restriction is NOT applied
// here: there is nothing truthful to compare it against, and guessing a city from the task's lead
// would be a fabrication. Branch scope is enforced; city scope continues to be enforced on the
// city-bearing records themselves (leads, service complaints) in the routes that own them. The
// consequence is deliberate and conservative: a branch head with a city grant sees their branch's
// tasks, not only the city-restricted subset.
function matchesTaskOwner(task, scope) {
  if (!scope || scope.kind === 'deny') return false;
  if (scope.unrestricted) return true;
  if (scope.kind === 'intersection') {
    return (scope.restrictions || []).every((restriction) => matchesTaskOwner(task, restriction));
  }
  if (scope.kind === 'own') return task.owner_id === scope.selfId;
  if (scope.kind === 'team') return Array.isArray(scope.teamIds) && scope.teamIds.includes(Number(task.owner_id));

  const branchId = task.owner_branch_id;
  const branchLabel = task.owner_branch;
  const state = task.owner_state;

  if (scope.branchIds && scope.branchIds.length) {
    if (branchId != null) return scope.branchIds.includes(branchId);
    // Transitional: a task whose owner predates branch_id still resolves by exact branch label.
    return !!(branchLabel && scope.branches.some((b) => b.branch_name === branchLabel));
  }
  if (scope.states && scope.states.length) return !!(state && scope.states.includes(state));
  return false;   // unresolvable management scope: match nothing, never everything
}

function syncLeadCallbackAfterTaskUpdate(leadId) {
  if (!leadId) return;
  try {
    const nextTask = db.prepare(`
      SELECT due_at FROM tasks
      WHERE lead_id = ? AND status IN ('open', 'scheduled') AND due_at IS NOT NULL
      ORDER BY due_at ASC LIMIT 1
    `).get(leadId);

    if (nextTask && nextTask.due_at) {
      db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?')
        .run(nextTask.due_at, leadId);
    } else {
      db.prepare('UPDATE leads SET callback_at = NULL WHERE id = ?')
        .run(leadId);
    }
  } catch (err) {
    console.warn('[Tasks] Could not sync lead callback_at:', err.message);
  }
}

router.post('/', requireModulePermission('calls_whatsapp_followups', 'C'), (req, res) => {
  const { lead_id, type, due_date, notes, next_action } = req.body;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead_id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  // Assignee is always the lead's owner (falling back to whoever's creating it) — matches the
  // rest of the app's ownership model; the frontend shows this as an auto-filled read-only field.
  const ownerId = lead.owner_id || req.user.id;
  if (!FOLLOWUP_TYPES.includes(type)) return res.status(400).json({ error: 'Invalid follow-up type' });
  const dueAt = taskDueAt(req.body);
  if (!dueAt || dueAt <= Date.now()) return res.status(400).json({ error: 'A future follow-up date and time are required' });

  // One open call-back per enquiry (owner, 30 Oct 2026): scheduling again moves the existing follow-up instead of
  // adding a second one; payment calls are separate.
  const existing = db.prepare(`
    SELECT id FROM tasks
    WHERE lead_id = ? AND status IN ('open', 'scheduled', 'overdue') AND type != 'Payment Follow-up Call'
    ORDER BY (type = ?) DESC, COALESCE(updated_at, created_at) DESC LIMIT 1
  `).get(lead_id, type);

  let id;
  const now = Date.now();
  if (existing) {
    id = existing.id;
    db.prepare(`UPDATE tasks SET type = ?, owner_id = ?, due_date = ?, due_at = ?, notes = ?, next_action = ?, status = 'scheduled', updated_at = ? WHERE id = ?`)
      .run(type, ownerId, due_date, dueAt, notes || null, next_action || null, now, id);
  } else {
    id = nextId();
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, next_action, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, lead_id, type, ownerId, due_date, dueAt, notes || null, next_action || null, 'scheduled', now, now);
  }

  // Canonical synchronization: keep leads.callback_at synchronized with the follow-up task
  db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(dueAt, lead_id);
  require('./leads').supersedeOtherFollowUps(lead_id, id);

  const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  recordLeadActivity({ leadId: lead_id, eventType: 'follow_up_scheduled', userId: req.user.id, channel: type, notes: notes || null, metadata: { task_id: id, due_at: dueAt } });
  notifyFollowup(created, 'followup_scheduled'); audit(req.user.id, 'followup_scheduled', 'task', id, { lead_id, owner_id: ownerId });
  res.status(201).json({ id });
});

router.get('/lead/:leadId', requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  res.json(db.prepare('SELECT * FROM tasks WHERE lead_id = ? ORDER BY COALESCE(due_at, created_at) ASC').all(lead.id));
});

router.get('/:id/assignees', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Follow-up not found' });
  if (!(req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier))) return res.status(403).json({ error: 'Only an authorised manager can assign follow-ups.' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(task.lead_id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This follow-up is outside your access scope.' });
  const assignees = db.prepare("SELECT id, name FROM users WHERE tier = 'sales_engineer' AND is_active = 1 AND account_status = 'active' AND lower(trim(COALESCE(state,''))) = lower(trim(?)) ORDER BY name").all(lead.state || '');
  res.json({ assignees, current_assignee_id: task.owner_id });
});

// Managers may reassign an existing follow-up, but only to a Sales Engineer responsible for
// the same lead state. This remains within the existing follow-up permission and scope system.
router.patch('/:id/assign', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Follow-up not found' });
  if (!(req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier))) return res.status(403).json({ error: 'Only an authorised manager can assign follow-ups.' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(task.lead_id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This follow-up is outside your access scope.' });
  const assigneeId = Number(req.body && req.body.assignee_id);
  const assignee = Number.isSafeInteger(assigneeId) && assigneeId > 0
    ? db.prepare("SELECT id, name, tier, state FROM users WHERE id = ? AND is_active = 1 AND account_status = 'active'").get(assigneeId)
    : null;
  if (!assignee || assignee.tier !== 'sales_engineer') return res.status(400).json({ error: 'Choose an active Sales Engineer.' });
  if (String(assignee.state || '').trim().toLowerCase() !== String(lead.state || '').trim().toLowerCase()) return res.status(400).json({ error: 'Assign this follow-up to a Sales Engineer in the enquiry’s state.' });
  const now = Date.now();
  const previousOwnerId = task.owner_id;
  db.prepare('UPDATE tasks SET owner_id = ?, updated_at = ? WHERE id = ?').run(assignee.id, now, task.id);
  audit(req.user.id, 'followup_assigned', 'task', task.id, { lead_id: task.lead_id, previous_owner_id: previousOwnerId, new_owner_id: assignee.id });
  if (task.response_action_id) {
    db.prepare('UPDATE lead_actions SET response_assignee_id = ?, response_updated_at = ?, response_updated_by = ? WHERE id = ? AND lead_id = ?')
      .run(assignee.id, now, req.user.id, task.response_action_id, task.lead_id);
    audit(req.user.id, 'customer_response_reassigned', 'lead_action', task.response_action_id, { lead_id: task.lead_id, previous_owner_id: previousOwnerId, new_owner_id: assignee.id, task_id: task.id });
  }
  const assigned = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id);
  try { notifyFollowup(assigned, 'followup_assigned'); } catch (_) { /* existing reminder sweep remains a fallback */ }
  res.json({ task: assigned, assignee: { id: assignee.id, name: assignee.name } });
});

router.patch('/:id/reschedule', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (!canManage(task, req.user)) return res.status(403).json({ error: 'Not your task' });
  const { due_date, notes, next_action } = req.body || {};
  const dueAt = taskDueAt(req.body);
  if (!dueAt || dueAt <= Date.now()) return res.status(400).json({ error: 'A future follow-up date and time are required' });
  const now = Date.now();
  const dDate = due_date || getTodayKolkataISO(new Date(dueAt));
  db.prepare(`
    UPDATE tasks
    SET due_date = ?,
        due_at = ?,
        notes = COALESCE(?, notes),
        next_action = COALESCE(?, next_action),
        status = 'scheduled',
        updated_at = ?
    WHERE id = ?
  `).run(dDate, dueAt, notes || null, next_action || null, now, task.id);

  // Synchronize leads.callback_at
  db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(dueAt, task.lead_id);
  audit(req.user.id, 'followup_rescheduled', 'task', task.id, { due_at: dueAt });
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id));
});

router.patch('/:id/complete', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (!canManage(task, req.user)) return res.status(403).json({ error: 'Not your task' });
  const { outcome, notes, next_action } = req.body || {};
  const finalOutcome = outcome || 'Customer Interested';
  if (!OUTCOMES.includes(finalOutcome)) return res.status(400).json({ error: 'A valid follow-up outcome is required' });
  const now = Date.now();
  db.prepare("UPDATE tasks SET status = 'completed', outcome = ?, notes = COALESCE(?, notes), next_action = COALESCE(?, next_action), completed_at = ?, completed_by = ?, updated_at = ? WHERE id = ?")
    .run(finalOutcome, notes || null, next_action || null, now, req.user.id, now, task.id);
  resolveResponseForTask(task, req.user.id, notes || finalOutcome);
  syncLeadCallbackAfterTaskUpdate(task.lead_id);
  audit(req.user.id, 'followup_completed', 'task', task.id, { outcome: finalOutcome });
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id));
});

router.patch('/:id/cancel', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (!canManage(task, req.user)) return res.status(403).json({ error: 'Not your task' });
  const now = Date.now();
  db.prepare("UPDATE tasks SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, updated_at = ? WHERE id = ?").run(now, req.user.id, now, task.id);
  syncLeadCallbackAfterTaskUpdate(task.lead_id);
  audit(req.user.id, 'followup_cancelled', 'task', task.id, {});
  res.json({ ok: true });
});

router.patch('/:id/done', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  if (!isManagement && task.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Not your task' });
  }
  // Found in the P1 audit: the isManagement bypass above had no state check, so a State
  // Head/Branch Head/Sales Manager could complete ANY task company-wide. super_admin stays
  // unconditional; other management tiers are now confined to their own scope.
  if (isManagement && req.user.role !== 'admin') {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(task.lead_id);
    if (!lead || !managementScopeAllows(req.user, lead.state, lead)) {
      return res.status(403).json({ error: 'Not your task' });
    }
  }
  db.prepare("UPDATE tasks SET status = 'done', updated_at = ? WHERE id = ?").run(Date.now(), task.id);
  resolveResponseForTask(task, req.user.id, 'Marked done');
  syncLeadCallbackAfterTaskUpdate(task.lead_id);
  // 18 Dec 2026 (D2): ticking a follow-up off no longer moves the enquiry to "Contacted"; a recorded call, visit or
  // quotation does that.
  res.json({ ok: true });
});

module.exports = router;
module.exports.runFollowupSweep = function runFollowupSweep() {
  const now = Date.now(); let changed = 0;
  db.prepare("SELECT * FROM tasks WHERE status IN ('open','scheduled') AND due_at IS NOT NULL AND due_at <= ?").all(now).forEach((task) => {
    db.prepare("UPDATE tasks SET status = 'overdue', updated_at = ? WHERE id = ?").run(now, task.id);
    notifyFollowup(task, 'followup_overdue'); changed++;
  });
  db.prepare("SELECT * FROM tasks WHERE status IN ('open','scheduled') AND due_at IS NOT NULL AND due_at > ? AND due_at <= ?").all(now, now + 60 * 60 * 1000)
    .forEach((task) => notifyFollowup(task, 'followup_due'));
  return changed;
};
module.exports.readTaskRows = readTaskRows; // 22 Dec 2026: compared with the full read by test/lead-scope-read-verification.js
module.exports.matchesTaskOwner = matchesTaskOwner;
