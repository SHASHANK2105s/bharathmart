'use strict';
/**
 * Leaver hand-over (owner plan item 8, 4 Nov 2026). When a user is deactivated or suspended:
 *   - their open enquiries move to an eligible Sales Engineer (verified coverage, lowest workload; 10 Dec 2026 rule),
 *     otherwise to the unassigned queue (owner cleared) with a no-eligible-engineer notice, for the authorised person;
 *   - their open follow-up tasks follow the enquiry;
 *   - every session and trusted browser of the user ends at once.
 * Every moved enquiry is recorded in the audit log with the old and new owner.
 */
const db = require('../db');

const OPEN = "lower(coalesce(status, 'new')) NOT IN ('won', 'lost', 'converted', 'closed')";
function handOver(userId, actorId) {
  const user = db.prepare('SELECT id, name, manager_id FROM users WHERE id = ?').get(userId);
  if (!user) return { moved: 0, to: null };
  const assignment = require('./lead-assignment');
  const leads = db.prepare(`SELECT id FROM leads WHERE owner_id = ? AND ${OPEN}`).all(userId);
  const changes = [];
  const taskCols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
  assignment.withAssignmentLock(() => {
    for (const item of leads) {
      const lead = db.prepare('SELECT * FROM leads WHERE id=? AND owner_id=?').get(item.id, userId);
      if (!lead) continue;
      const next = assignment.choose(lead, { excludeUserId: userId });
      const result = next
        ? assignment.applyInTransaction(lead, next, { expectedOwnerId: userId, method: 'system', historyReason: 'owner_handover', detail: 'Previous owner deactivated or suspended.' })
        : assignment.releaseInTransaction(lead, { actorId, method: 'system', historyReason: 'owner_handover_unassigned', failureReason: 'No active, available Sales Engineer has verified coverage for this enquiry after owner handover.' });
      if (result.conflict) continue;
      const newOwnerId = result.assigned ? result.employee.id : null;
      if (taskCols.includes('lead_id') && taskCols.includes('owner_id')) {
        db.prepare(`UPDATE tasks SET owner_id = ? WHERE lead_id = ? AND owner_id = ? ${taskCols.includes('status') ? "AND lower(coalesce(status, 'open')) NOT IN ('done', 'completed', 'cancelled')" : ''}`)
          .run(newOwnerId, item.id, userId);
      }
      changes.push({ leadId: item.id, newOwnerId, previousOwnerId: userId, noEligible: !!result.released });
    }
  });
  for (const change of changes) {
    try { require('../routes/audit-log').audit(actorId, change.newOwnerId ? 'lead_reassigned_leaver' : 'lead_unassigned_leaver', 'lead', change.leadId, { from_user: userId, to_user: change.newOwnerId, reason: 'owner deactivated or suspended' }); } catch (_) {}
    if (change.newOwnerId) {
      try { require('../routes/notifications').notifyNewEnquiryOwner(db.prepare('SELECT * FROM leads WHERE id=?').get(change.leadId), change.newOwnerId); } catch (_) {}
    } else if (change.noEligible) {
      try { require('../routes/notifications').notifyNoEligibleSalesEngineer(db.prepare('SELECT * FROM leads WHERE id=?').get(change.leadId)); } catch (_) {}
    }
  }
  try { const sec = require('./security'); sec.endUserSessions(userId, 'account_deactivated'); sec.forgetDevices(userId); } catch (_) {}
  const owners = [...new Set(changes.map((x) => x.newOwnerId).filter(Boolean))];
  const target = owners.length === 1 ? db.prepare('SELECT id,name FROM users WHERE id=?').get(owners[0]) : null;
  return { moved: changes.length, to: target || null, unassigned: changes.filter((x) => !x.newOwnerId).length };
}

module.exports = { handOver };
