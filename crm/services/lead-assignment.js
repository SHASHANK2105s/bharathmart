'use strict';

// One concurrency-safe assignment path for Sales Engineer ownership changes.
// SQLite's BEGIN IMMEDIATE serializes the eligibility/workload read with the owner write,
// history row, fairness timestamp and SLA-cycle record across independent DB connections.
const db = require('../db');

function leadRules() { return require('../routes/leads'); }
function intakeBlock(lead) {
  if (!lead) return null;
  // Re-read the flags from the row: callers may pass an object built before the hold was written.
  const row = lead.id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id) : null;
  try { return require('./intake-workflow').blockReason(row || lead); } catch (_) { return null; }
}

function withAssignmentLock(work) {
  if (db.inTransaction) return work();
  return db.transaction(work).immediate();
}

// 11 Dec 2026 (owner decision): a dealer's enquiry goes first to the dealer's own sales representative - but only when
// that person passes exactly the same checks as anyone else (active, checked in and available, verified state + city +
// product coverage). Otherwise the normal rule below decides. Same lock, same engine: no separate dealer path.
function dealerRepId(lead) {
  if (!lead || !lead.dealer_id) return null;
  const d = db.prepare('SELECT assigned_sales_rep_id AS rep FROM dealers WHERE id = ?').get(lead.dealer_id);
  const id = d && Number(d.rep);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function policy() { return require('./assignment-policy'); }
/** 13 Dec 2026: the specific reason nobody could receive the enquiry (coverage first, then availability). */
function noEligibleReason(lead) {
  try {
    const e = policy().eligibility({ state: lead.state, city: lead.city, product: lead.product });
    if (!e.ids.length) return e.why;
    return 'No active and available Sales Engineer right now: every eligible engineer is not checked in today, on a break, in a meeting or on leave. The CRM retries automatically.';
  } catch (_) { return 'No active and available Sales Engineer has verified state, city and product coverage.'; }
}

function choose(lead, options = {}) {
  const rules = leadRules();
  let basis = null;
  try { basis = policy().eligibility({ state: lead.state, city: lead.city, product: lead.product }).basis; } catch (_) { /* wording only */ }
  const tag = (pick) => { if (pick && basis) pick.assign_basis = basis; return pick; };
  let candidates = rules.stateSalesStaffIds(lead.state, lead.city, lead.product);
  if (Array.isArray(options.candidateIds)) {
    const allow = new Set(options.candidateIds.map(Number));
    candidates = candidates.filter((id) => allow.has(Number(id)));
  }
  const exclude = options.excludeUserId == null ? null : Number(options.excludeUserId);
  const rep = dealerRepId(lead);
  if (rep && rep !== exclude && candidates.map(Number).includes(rep)) {
    const own = rules.pickLeastLoadedStaff(exclude, [rep]);
    if (own) return tag({ ...own, assign_reason: "Dealer's own sales representative (eligible and available)" });
  }
  const pick = rules.pickLeastLoadedStaff(exclude, candidates);
  if (pick && rep && Number(pick.id) !== rep) {
    pick.assign_reason = `${pick.assign_reason || 'Normal assignment rule'} (dealer's representative not eligible or not available now)`;
  }
  return tag(pick);
}

function target(lead, targetId) {
  const id = Number(targetId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const eligibleIds = leadRules().stateSalesStaffIds(lead.state, lead.city, lead.product);
  if (!eligibleIds.includes(id)) return null;
  return leadRules().pickLeastLoadedStaff(null, [id]);
}

// Must run while holding withAssignmentLock. A history event and fairness update are written
// only if the compare-and-set ownership update succeeds.
function applyInTransaction(lead, employee, options = {}) {
  if (!lead || !employee) return { assigned: false, reason: 'no_eligible_engineer' };
  // 11 Dec 2026 (owner-approved workflow): a possible duplicate held for review, a Service / AMC request and a request
  // whose type is still to be confirmed never go to a Sales Engineer, whichever path asks (auto, manual, sweep, dealer).
  const blocked = intakeBlock(lead);
  if (blocked) return { assigned: false, blocked, lead };
  const now = Number(options.now) || Date.now();
  const previous = lead.owner_id == null ? null : Number(lead.owner_id);
  if (previous === Number(employee.id)) return { assigned: false, unchanged: true, lead, employee };
  if (options.requireUnassigned && previous != null) return { assigned: false, conflict: true, lead };
  if (options.expectedOwnerId !== undefined && previous !== (options.expectedOwnerId == null ? null : Number(options.expectedOwnerId))) {
    return { assigned: false, conflict: true, lead };
  }
  if (['won', 'lost', 'closed', 'converted'].includes(String(lead.status || '').toLowerCase())) {
    return { assigned: false, closed: true, lead };
  }

  const rules = leadRules();
  const hours = Number(options.slaHours) || rules.computeSlaHours(lead.source, lead.product) || 4;
  const deadline = Number(options.slaDeadline) || now + hours * 3600000;
  const status = options.status || (['new', 'request_pending'].includes(String(lead.status || '').toLowerCase()) ? 'assigned' : lead.status);
  const nowExpr = options.keepSla ? 'sla_deadline' : '?';
  const params = options.keepSla
    ? [employee.id, status, now, now, options.reason || null, options.reassignmentType || null, lead.id, previous]
    : [employee.id, status, hours, deadline, now, now, options.reason || null, options.reassignmentType || null, lead.id, previous];
  const sql = options.keepSla
    ? `UPDATE leads SET previous_owner_id=owner_id,owner_id=?,status=?,assigned_at=?,
         reassigned_at=CASE WHEN owner_id IS NULL THEN reassigned_at ELSE ? END,
         reassignment_reason=COALESCE(?,reassignment_reason),reassignment_type=COALESCE(?,reassignment_type)
       WHERE id=? AND COALESCE(owner_id,-1)=COALESCE(?,-1) AND status NOT IN ('won','lost','closed','converted')`
    : `UPDATE leads SET previous_owner_id=owner_id,owner_id=?,status=?,sla_hours=?,sla_deadline=?,assigned_at=?,
         reassigned_at=CASE WHEN owner_id IS NULL THEN reassigned_at ELSE ? END,
         reassignment_reason=COALESCE(?,reassignment_reason),reassignment_type=COALESCE(?,reassignment_type)
       WHERE id=? AND COALESCE(owner_id,-1)=COALESCE(?,-1) AND status NOT IN ('won','lost','closed','converted')`;
  const updated = db.prepare(sql).run(...params);
  if (!updated.changes) return { assigned: false, conflict: true, lead };
  // 18 Dec 2026 (Batch 1, B9): the previous owner's planned calls go with the customer, whichever route moved it, so a
  // manager's list never shows them under the old name. Follow-ups another person holds are not touched.
  if (previous != null) {
    const moved = db.prepare("UPDATE tasks SET owner_id=?,updated_at=? WHERE lead_id=? AND owner_id=? AND status IN ('open','scheduled','overdue')").run(employee.id, now, lead.id, previous).changes;
    if (moved) { try { require('../routes/audit-log').audit(options.actorId || null, 'followups_moved_with_enquiry', 'lead', lead.id, { from: previous, to: employee.id, count: moved }); } catch (_) { /* audit is best-effort */ } }
  }

  rules.markAssigned(employee.id);
  const historyId = rules.recordAssignment(
    lead.id, previous, employee.id, lead.state,
    options.historyReason || (previous == null ? 'initial_assign' : 'reassign'),
    options.method || 'auto', options.actorId || null,
    options.detail || employee.assign_reason || null
  );
  // 13 Dec 2026: which rule qualified the engineer (city / All Cities / state-level fallback / general enquiry), kept on
  // the enquiry and on its history row so reports can tell fallback and general assignments apart.
  const basis = (options.method === 'manual') ? 'manual' : (options.basis || employee.assign_basis || null);
  if (basis) {
    try {
      db.prepare('UPDATE leads SET assignment_basis=? WHERE id=?').run(basis, lead.id);
      if (historyId) db.prepare('UPDATE assignment_history SET basis=? WHERE id=?').run(basis, historyId);
    } catch (_) { /* columns added by assignment-policy.ensureSchema */ }
  }
  return {
    assigned: true,
    lead: { ...lead, previous_owner_id: previous, owner_id: employee.id, status, assigned_at: now,
      sla_hours: options.keepSla ? lead.sla_hours : hours,
      sla_deadline: options.keepSla ? lead.sla_deadline : deadline },
    employee,
    previous_owner_id: previous,
    reason: options.detail || employee.assign_reason || null,
    method: options.method || 'auto',
  };
}

function setFailureInTransaction(leadId, reason) {
  return db.prepare('UPDATE leads SET assignment_failure_reason=? WHERE id=? AND owner_id IS NULL').run(String(reason || 'No eligible Sales Engineer is configured.'), leadId).changes;
}

function releaseInTransaction(lead, options = {}) {
  if (!lead || lead.owner_id == null) return { assigned: false, unchanged: true, lead };
  const now = Number(options.now) || Date.now();
  const updated = db.prepare(`UPDATE leads SET previous_owner_id=owner_id,owner_id=NULL,status='new',assigned_at=NULL,
    sla_hours=NULL,sla_deadline=NULL,assignment_failure_reason=? WHERE id=? AND owner_id=?`)
    .run(String(options.failureReason || 'No eligible Sales Engineer is available after owner handover.'), lead.id, lead.owner_id);
  if (!updated.changes) return { assigned: false, conflict: true, lead };
  leadRules().recordAssignment(lead.id, lead.owner_id, null, lead.state, options.historyReason || 'owner_handover_unassigned',
    options.method || 'system', options.actorId || null, options.detail || options.failureReason || null);
  return { assigned: false, released: true, previous_owner_id: Number(lead.owner_id), lead: { ...lead, previous_owner_id: Number(lead.owner_id), owner_id: null, status: 'new', assigned_at: null } };
}

// Convenience for an already-created open lead. Notifications/audit are intentionally after
// commit so network/provider work cannot extend the SQLite write lock.
function assignExisting(leadId, options = {}) {
  const outcome = withAssignmentLock(() => {
    const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId));
    if (!lead) return { notFound: true };
    const blocked = intakeBlock(lead);
    if (blocked) return { assigned: false, blocked, lead };
    const employee = options.targetId != null ? target(lead, options.targetId) : choose(lead, options);
    if (!employee) {
      const failureReason = options.failureReason || noEligibleReason(lead);
      if (lead.owner_id == null) setFailureInTransaction(lead.id, failureReason);
      return { assigned: false, noEligible: true, lead, failureReason };
    }
    const result = applyInTransaction(lead, employee, options);
    if (result.assigned) db.prepare('UPDATE leads SET assignment_failure_reason=NULL WHERE id=?').run(lead.id);
    return result;
  });

  if (outcome && outcome.assigned) {
    if (options.notify !== false) {
      try { require('../routes/notifications').notifyNewEnquiryOwner(outcome.lead, outcome.employee.id); } catch (_) {}
    }
    if (options.audit !== false) {
      try { require('../routes/audit-log').audit(options.actorId || null, outcome.previous_owner_id == null ? 'lead_assigned' : 'lead_reassigned', 'lead', outcome.lead.id,
        { previous_owner_id: outcome.previous_owner_id, new_owner_id: outcome.employee.id, method: outcome.method, reason: options.reason || outcome.reason || null }); } catch (_) {}
    }
  } else if (outcome && outcome.noEligible && options.alert !== false) {
    try { require('../routes/notifications').notifyNoEligibleSalesEngineer(outcome.lead); } catch (_) {}
  }
  return outcome;
}

module.exports = { intakeBlock, withAssignmentLock, noEligibleReason, choose, target, applyInTransaction, setFailureInTransaction, releaseInTransaction, assignExisting };
