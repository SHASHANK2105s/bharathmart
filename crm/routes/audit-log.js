const db = require('../db');

// Central, append-only audit trail (`audit_logs` table) — the single helper every router
// should call for a sensitive/mutating action, rather than each router rolling its own INSERT.
// Deliberately has NO dependency on any other route file (not even middleware/auth.js) so it
// can be required from anywhere (routes/auth.js, routes/settings.js, routes/amc.js, etc.)
// without ever creating a circular require — several of those files already require each
// other in various directions.
// Super Admin 2.1: actions taken with the designated master Super Admin account are tagged, so routine work on
// it stands out in the audit trail (the owner should use a separate everyday account). Read directly from
// app_settings to keep this helper free of other route dependencies.
function isMasterAccount(actorId) {
  if (!actorId) return false;
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'master_super_admin_user_id'").get();
    return Boolean(row) && JSON.parse(row.value) != null && Number(JSON.parse(row.value)) === Number(actorId);
  } catch (_) { return false; }
}

function audit(actorId, action, entityType, entityId, details) {
  let tagged = isMasterAccount(actorId) ? { ...(details && typeof details === 'object' ? details : { value: details }), via_master_account: true } : details;
  // 10 Dec 2026: a change made from the Super Admin Control Centre carries the administrator's reason and its source
  // (services/change-context.js). Added only when present; an explicit reason in the details is never overwritten.
  try {
    const ctx = require('../services/change-context').current();
    if (ctx) {
      const base = tagged && typeof tagged === 'object' && !Array.isArray(tagged) ? tagged : (tagged == null ? {} : { value: tagged });
      tagged = { ...base, reason: base.reason || ctx.reason, change_source: ctx.source };
    }
  } catch (_) { /* never blocks the audit row */ }
  const info = db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(actorId || null, action, entityType, String(entityId), tagged ? JSON.stringify(tagged) : null, Date.now());
  // Important updates reach every Super Admin (services/sa-updates.js); loaded on use, so no require cycle here.
  try { require('../services/sa-updates').onAudit(info.lastInsertRowid, actorId, action, entityType, entityId); } catch (_) { /* never blocks the action */ }
}

module.exports = { audit };
