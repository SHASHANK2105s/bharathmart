'use strict';

const db = require('../db');
const { audit } = require('../routes/audit-log');
const { notifyNewEnquiryOwner } = require('../routes/notifications');

const OPEN_LEAD_SQL = "lower(coalesce(l.status, 'new')) NOT IN ('won', 'lost', 'converted', 'closed')";
const eligibleTiers = ['sales_engineer', 'inside_sales', 'branch_head', 'sales_manager'];

function resolveState(user, requestedState) {
  if (!user) return null;
  if (user.tier === 'state_head') return user.state || null;
  if (user.tier === 'super_admin') return requestedState ? String(requestedState).trim() : null;
  return null;
}

function sameState(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function getCandidates(user, requestedState) {
  const state = resolveState(user, requestedState);
  if (!state) return { status: 403, body: { error: 'A State Head can act only within their assigned state' } };
  const tiers = eligibleTiers.map(() => '?').join(',');
  const candidates = db.prepare(`
    SELECT id, name, tier, state, branch, branch_id
      FROM users
     WHERE is_active = 1 AND lower(trim(state)) = lower(trim(?))
       AND tier IN (${tiers})
     ORDER BY branch, name
  `).all(state, ...eligibleTiers);
  return { status: 200, body: { state, candidates } };
}

function getManageableEnquiries(user, requestedState) {
  const state = resolveState(user, requestedState);
  if (!state) return { status: 403, body: { error: 'A State Head can act only within their assigned state' } };
  const rows = db.prepare(`
    SELECT l.id, l.name, l.city, l.product, l.status, l.state, l.branch,
           l.owner_id, l.created_at, u.name AS owner_name, u.is_active AS owner_active,
           u.availability_status AS owner_availability
      FROM leads l
      LEFT JOIN users u ON u.id = l.owner_id
     WHERE lower(trim(l.state)) = lower(trim(?)) AND ${OPEN_LEAD_SQL}
     ORDER BY CASE WHEN u.id IS NULL OR u.is_active = 0 THEN 0 ELSE 1 END,
              l.created_at DESC
     LIMIT 300
  `).all(state);
  return { status: 200, body: { state, enquiries: rows } };
}

function validateTarget(state, rawTargetId) {
  const targetId = Number(rawTargetId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0) {
    return { error: 'Choose an active colleague in your state' };
  }
  const target = db.prepare(`
    SELECT id, name, tier, state, branch, branch_id
      FROM users
     WHERE id = ? AND is_active = 1 AND tier IN (${eligibleTiers.map(() => '?').join(',')})
  `).get(targetId, ...eligibleTiers);
  if (!target || !sameState(target.state, state)) {
    return { error: 'The selected owner must be active and in your state' };
  }
  return { target };
}

function validateReason(rawReason) {
  const reason = String(rawReason || '').trim();
  return reason.length >= 3 && reason.length <= 500 ? reason : null;
}

function updateAssignment(lead, target, actor, reason) {
  const assignment = require('./lead-assignment');
  const currentTarget = assignment.target(lead, target.id);
  if (!currentTarget) throw Object.assign(new Error(`Selected engineer no longer covers enquiry ${lead.id} or is unavailable`), { status: 409 });
  const outcome = assignment.applyInTransaction(lead, currentTarget, {
    method: 'manual', actorId: actor.id, historyReason: lead.owner_id ? 'manual_reassign' : 'initial_assign',
    detail: reason, reason, reassignmentType: 'MANUAL', status: 'assigned',
  });
  if (!outcome.assigned) throw Object.assign(new Error(`Enquiry ${lead.id} changed during reassignment`), { status: 409 });
  db.prepare('UPDATE leads SET branch=?,branch_id=? WHERE id=?').run(target.branch || lead.branch || null, target.branch_id || null, lead.id);
  return { ...outcome.lead, branch: target.branch || lead.branch || null, branch_id: target.branch_id || lead.branch_id || null };
}

function reassign(user, requestedState, leadIds, rawTargetId, rawReason) {
  const state = resolveState(user, requestedState);
  if (!state) return { status: 403, body: { error: 'A State Head can act only within their assigned state' } };
  const reason = validateReason(rawReason);
  if (!reason) return { status: 400, body: { error: 'Enter a reason between 3 and 500 characters' } };
  const targetResult = validateTarget(state, rawTargetId);
  if (targetResult.error) return { status: 400, body: { error: targetResult.error } };
  const ids = [...new Set((Array.isArray(leadIds) ? leadIds : [leadIds]).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length || ids.length > 100) return { status: 400, body: { error: 'Select between 1 and 100 open enquiries' } };

  const results = [];
  const tx = db.transaction(() => {
    for (const id of ids) {
      const lead = db.prepare(`SELECT * FROM leads l WHERE l.id = ? AND lower(trim(l.state)) = lower(trim(?)) AND ${OPEN_LEAD_SQL}`).get(id, state);
      if (!lead) throw Object.assign(new Error(`Enquiry ${id} is missing, closed, or outside your state`), { status: 403 });
      if (Number(lead.owner_id) === targetResult.target.id) throw Object.assign(new Error(`Enquiry ${id} is already assigned to that colleague`), { status: 400 });
      const updated = updateAssignment(lead, targetResult.target, user, reason);
      results.push(updated);
    }
  });
  // 10 Dec 2026 fix: this used to be `db.transaction(...).immediate()` followed by `tx()`. `.immediate()` already RUNS
  // the transaction (outside the try, so a 409 escaped as an unhandled error), and `tx()` then threw "not a function":
  // the enquiries moved but the State Head got a 500 and no notification / audit row was written.
  try {
    tx.immediate();
  } catch (error) {
    return { status: error.status || 500, body: { error: error.status ? error.message : 'Reassignment could not be completed' } };
  }

  let notificationFailures = 0;
  for (const lead of results) {
    try { notifyNewEnquiryOwner(lead, targetResult.target.id); } catch (error) {
      // The ownership and audit rows remain committed; surface a warning for notification repair.
      lead.notification_error = true;
      notificationFailures++;
    }
    try { audit(user.id, 'lead_reassigned', 'lead', lead.id, { previous_owner_id: lead.previous_owner_id || null,
      new_owner_id: targetResult.target.id, branch: lead.branch || null, state: lead.state, reason }); } catch (_) {}
  }
  return { status: 200, body: { reassigned: results.length, notification_failures: notificationFailures, owner: targetResult.target.name, results } };
}

module.exports = { getCandidates, getManageableEnquiries, reassign };
