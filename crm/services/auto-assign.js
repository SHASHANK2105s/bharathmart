'use strict';
/**
 * Automatic assignment of every open enquiry (4 Dec 2026, owner's testing sheet: "I want all the leads to automatically
 * assign without any manual intervention").
 *
 * New enquiries are already routed when they arrive (webhook, import, manual create: routes/leads.js
 * structured eligibility, then pickLeastLoadedStaff). They stayed "Unassigned" when nobody eligible was available
 * was checked in at that moment, when the enquiry had no state, or when it was created by a seed / old import. This sweep
 * (every 5 minutes) picks those up:
 *   1. an open, unassigned enquiry (status new, details complete, no dealer) of a known verified state, city and product
 *      goes to the lowest-workload ACTIVE Sales Engineer whose structured coverage matches;
 *   2. if no employee is available, it remains in the Enquiry Desk's Unassigned queue for safe handling;
 *   3. an enquiry without a state gets the state from its PIN code / city when that is known (services/india-places), then
 *      step 1-2. Without a PIN, city or state it stays with Inside Sales on the Enquiry Desk to complete the details -
 *      there is no way to know where the customer is.
 * Every assignment is recorded in assignment_history (method 'auto'), audited, and the Sales Engineer is told.
 * The Super Admin can switch it off: assignment_rules.auto_assign_all = false.
 */
const db = require('../db');

const WAIT_MINUTES = 10;

function enabled() {
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'assignment_rules'").get(); const v = r ? JSON.parse(r.value || '{}') : {}; return v.auto_assign_all !== false; } catch (_) { return true; }
}

function inferState(lead) {
  try {
    const places = require('./india-places');
    // The PIN code says the state; without one, a city centre that is listed in only one state.
    const pin = places.findPin(lead.pincode, lead.city);
    const info = pin ? places.pinInfo(pin) : null;
    const st = info && info.state;
    if (!st) return null;
    const { canonicalState } = require('../routes/settings');
    return canonicalState(st) || null;
  } catch (_) { return null; }
}

/** One pass. Returns { checked, assigned: [{ lead_id, owner_id, owner, reason }], waiting: n, no_place: n }. */
function runAutoAssignSweep(opts = {}) {
  const out = { checked: 0, assigned: [], waiting: 0, no_place: 0, language_reassigned: 0, skipped: !enabled() };
  if (out.skipped) { try { out.language_reassigned = require('./language-reassignment').retryPending(); } catch (_) {} return out; }
  try { require('./lead-details-intake').ensureSchema(); } catch (_) { /* optional column */ }
  const assignmentService = require('./lead-assignment');
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  const missingCol = cols.includes('details_missing') ? 'AND COALESCE(details_missing, 0) = 0' : '';
  // 11 Dec 2026: dealer enquiries are retried too (dealer's rep first, same checks, then the shared rule). Possible
  // duplicates held for review and Service / AMC / to-be-classified requests are never picked up by this sweep.
  try { require('./intake-workflow').ensureSchema(); } catch (_) { /* optional columns */ }
  const cols2 = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  const intakeCol = cols2.includes('duplicate_hold') ? "AND COALESCE(duplicate_hold, 0) = 0 AND COALESCE(request_type, 'sales') = 'sales'" : '';
  const rows = db.prepare(`SELECT * FROM leads WHERE owner_id IS NULL AND LOWER(COALESCE(status, 'new')) = 'new' ${missingCol} ${intakeCol} ORDER BY created_at ASC LIMIT 500`).all();
  const now = opts.now || Date.now();
  const { notifyNewEnquiryOwner, notifyNoEligibleSalesEngineer } = require('../routes/notifications');
  for (const l of rows) {
    out.checked += 1;
    const result = assignmentService.withAssignmentLock(() => {
      // Reload inside the write transaction. Two workers cannot both route using the same
      // stale workload snapshot and assign concurrently.
      const fresh = db.prepare(`SELECT * FROM leads WHERE id = ? AND owner_id IS NULL AND LOWER(COALESCE(status, 'new')) = 'new' ${missingCol} ${intakeCol}`).get(l.id);
      if (!fresh) return { skipped: true };
      let state = fresh.state;
      if (!state) {
        // 13 Dec 2026: verified master first (unique city / single-city PIN), then the older PIN helper.
        try { const loc = require('./assignment-policy').resolveLocation({ city: fresh.city, state: null, pincode: fresh.pincode }); if (loc.ok) state = loc.state; } catch (_) { /* fall back below */ }
        if (!state) state = inferState(fresh);
        if (!state) {
          const reason = 'Verified state and city are missing; assignment is held until location is corrected.';
          assignmentService.setFailureInTransaction(fresh.id, reason);
          return { no_place: true, lead: fresh, failureReason: reason };
        }
        db.prepare('UPDATE leads SET state = ? WHERE id = ? AND state IS NULL').run(state, fresh.id);
      }
      const normalized = { ...fresh, state };
      const chosen = assignmentService.choose(normalized);
      if (!chosen) {
        const reason = assignmentService.noEligibleReason(normalized);
        assignmentService.setFailureInTransaction(fresh.id, reason);
        return { waiting: true, lead: normalized, failureReason: reason };
      }
      const reason = `auto-assigned: ${chosen.assign_reason || `${chosen.open} open enquiries, ${chosen.pending} pending calls`}`;
      const assignment = assignmentService.applyInTransaction(normalized, chosen, {
        now, requireUnassigned: true, method: 'auto', historyReason: 'initial_assign',
        reassignmentType: 'AUTO', detail: reason,
      });
      if (!assignment.assigned) return { skipped: true };
      db.prepare('UPDATE leads SET assignment_failure_reason=NULL WHERE id=?').run(fresh.id);
      db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (NULL, ?, ?, ?, ?, ?)').run('lead_auto_assigned', 'lead', fresh.id, JSON.stringify({ owner_id: chosen.id, reason }), now);
      return { assigned: { lead_id: fresh.id, owner_id: chosen.id, owner: chosen.name, reason }, assignedLead: assignment.lead };
    });
    if (result.no_place) {
      out.no_place += 1;
      try { notifyNoEligibleSalesEngineer({ ...result.lead, assignment_failure_reason: result.failureReason }); } catch (_) { /* exception queue remains the source of truth */ }
    }
    else if (result.waiting) {
      out.waiting += 1;
      try { notifyNoEligibleSalesEngineer(result.lead); } catch (_) { /* queue remains the source of truth */ }
    } else if (result.assigned) {
      out.assigned.push(result.assigned);
      try { notifyNewEnquiryOwner(result.assignedLead, result.assigned.owner_id); } catch (_) { /* assignment is already committed */ }
    }
  }
  try { out.language_reassigned = require('./language-reassignment').retryPending(); } catch (e) { console.error('[language-reassignment sweep]', e.message); }
  return out;
}

// 11 Dec 2026 (mandatory check-in): when a Sales Engineer checks in, ends a break or sets the status Active, waiting
// enquiries are re-evaluated straight away (debounced; the same locked sweep, so it is safe to run alongside the timer).
let retryTimer = null;
function scheduleAssignmentRetry(delayMs = 1500) {
  if (retryTimer) return false;
  // Same switch as the timed sweep: test servers keep unassigned flows stable unless AUTO_ASSIGN_SWEEP=1.
  if (process.env.NODE_ENV === 'test' && process.env.AUTO_ASSIGN_SWEEP !== '1') return false;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    try { runAutoAssignSweep(); } catch (e) { console.error('[auto-assign retry]', e.message); }
  }, delayMs);
  if (retryTimer.unref) retryTimer.unref();
  return true;
}

module.exports = { runAutoAssignSweep, scheduleAssignmentRetry, WAIT_MINUTES, enabled };
