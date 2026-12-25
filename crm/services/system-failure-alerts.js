'use strict';
// Who hears about a technical failure (17 Dec 2026, owner escalation table):
//   automatic assignment failure, e-mail / WhatsApp integration failure  -> IT Administrator
//   database / backup failure                                            -> IT Administrator, then Super Admin
//   unresolved critical technical issue                                  -> Super Admin
//
// Each watched source keeps a failure streak in the database. When the streak reaches the source's threshold the IT
// Administrators (tier crm_admin) get one bell notice. If the source is still failing `superAdminAfterMs` after the
// IT notice, every Super Admin gets one notice too. When it works again everyone who was told gets one "recovered"
// notice and the streak resets. Nothing here retries or changes business data; it only tells people.
//
// "CRM server down" cannot be reported from inside the CRM (a stopped server sends nothing); that needs an outside
// uptime check such as the Render health check or a free uptime monitor.
const HOUR = 60 * 60 * 1000;

// threshold = failures in a row before IT is told; superAdminAfterMs = time after the IT notice before Super Admin.
const SOURCES = {
  auto_assign:  { label: 'Automatic enquiry assignment', threshold: 3, superAdminAfterMs: 2 * HOUR,
    hint: 'New enquiries are not being given to Sales Engineers. Open IT Admin > System Health & Workers.' },
  daily_backup: { label: 'Daily database backup', threshold: 1, superAdminAfterMs: 4 * HOUR,
    hint: 'No fresh backup copy is being made. Check disk space and the backup folder.' },
  email_imap:   { label: 'E-mail enquiry inbox', threshold: 3, superAdminAfterMs: 24 * HOUR,
    hint: 'E-mailed enquiries are not reaching the CRM. Check the mailbox settings and password.' },
  email_send:   { label: 'Outgoing e-mail (SMTP)', threshold: 3, superAdminAfterMs: 24 * HOUR,
    hint: 'Quotations, notices and reminders are not being e-mailed. Check the SMTP settings.' },
  whatsapp:     { label: 'WhatsApp sending', threshold: 3, superAdminAfterMs: 24 * HOUR,
    hint: 'WhatsApp messages are not going out. Check the WhatsApp token and phone number id.' },
  // 18 Dec 2026 (Sales Engineer Batch 2): the customer window's "Next step" guide. Sales Engineers can still work (the
  // window opens without it), so IT is told after a real streak and the Super Admin only if it lasts a day.
  se_next_step: { label: 'Sales Engineer "Next step" guide', threshold: 5, superAdminAfterMs: 24 * HOUR,
    hint: 'Sales Engineers see "Next step not available" in the customer window; calls and quotations still work. Check the server log for [next-action].' },
  // 19 Dec 2026: Product Resource Library. Product data refresh and PDF making are IT's to fix; a missing photo only
  // leaves the photo out of the brochure, so IT hears after a streak.
  resource_import: { label: 'Product data refresh', threshold: 1, superAdminAfterMs: 24 * HOUR,
    hint: 'The product snapshot could not be imported; the last approved data is still in use. Open Company & Product Resources > Monitoring.' },
  resource_pdf:    { label: 'Brochure / catalogue PDF', threshold: 2, superAdminAfterMs: 8 * HOUR,
    hint: 'Brochures or catalogues could not be made. Open Company & Product Resources > Monitoring and press Regenerate.' },
  resource_media:  { label: 'Machine photo download', threshold: 5, superAdminAfterMs: 48 * HOUR,
    hint: 'Machine photos could not be fetched from the website; brochures are made without the photo. Check the photo links.' },
};

let db = null;
let ready = false;
// Only alerts from a process that already opened the database (the server always has). A helper used on its own,
// e.g. services/notify.js in a script, must not open the database just to record a failure.
function dbLoaded() { try { return Boolean(require.cache[require.resolve('../db')]); } catch (_) { return false; } }
function ensureSchema() {
  if (!db) db = require('../db');
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS system_failure_streaks (
    source TEXT PRIMARY KEY, consecutive_failures INTEGER NOT NULL DEFAULT 0, first_failure_at INTEGER,
    last_failure_at INTEGER, last_error TEXT, it_alerted_at INTEGER, sa_alerted_at INTEGER, updated_at INTEGER NOT NULL)`);
  ready = true;
}

function idsOfTier(tier) {
  return db.prepare('SELECT id FROM users WHERE is_active = 1 AND tier = ?').all(tier).map((u) => Number(u.id));
}

function tell(ids, key, title, message) {
  if (!ids.length) return 0;
  const { insertNotification } = require('../routes/notifications');
  let n = 0;
  ids.forEach((uid) => { if (insertNotification('automation_job_failed', 0, { entity_id: `${key}:${uid}`, user_id: uid, title, message })) n++; });
  return n;
}

function cleanError(err) {
  // keep it short and free of anything that looks like a secret (tokens / passwords in URLs or headers)
  return String((err && err.message) || err || 'Unknown error')
    .replace(/(token|password|secret|key|authorization)\s*[=:]\s*\S+/gi, '$1=***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .slice(0, 200);
}

/** Records one failure of `source`. Returns { it, super_admin } = notices sent now. Never throws. */
function noteFailure(source, error, now = Date.now()) {
  try {
    if (!dbLoaded()) return { it: 0, super_admin: 0 };
    const cfg = SOURCES[source]; if (!cfg) return { it: 0, super_admin: 0 };
    ensureSchema();
    const msg = cleanError(error);
    db.prepare(`INSERT INTO system_failure_streaks (source, consecutive_failures, first_failure_at, last_failure_at, last_error, updated_at)
      VALUES (?, 1, ?, ?, ?, ?)
      ON CONFLICT(source) DO UPDATE SET consecutive_failures = consecutive_failures + 1,
        first_failure_at = COALESCE(first_failure_at, excluded.first_failure_at), last_failure_at = excluded.last_failure_at,
        last_error = excluded.last_error, updated_at = excluded.updated_at`).run(source, now, now, msg, now);
    const row = db.prepare('SELECT * FROM system_failure_streaks WHERE source = ?').get(source);
    const out = { it: 0, super_admin: 0 };
    if (!row.it_alerted_at && row.consecutive_failures >= cfg.threshold) {
      const ids = idsOfTier('crm_admin');
      out.it = tell(ids, `sysfail:${source}:it:${row.first_failure_at}`, `Technical failure: ${cfg.label}`,
        `${cfg.label} failed ${row.consecutive_failures} time(s) in a row. Last error: ${msg}. ${cfg.hint}`);
      // nobody in IT -> go straight to Super Admin so the failure is never unseen
      db.prepare('UPDATE system_failure_streaks SET it_alerted_at = ? WHERE source = ?').run(now, source);
      row.it_alerted_at = now;
      if (!ids.length) row.it_alerted_at = now - cfg.superAdminAfterMs;
    }
    if (row.it_alerted_at && !row.sa_alerted_at && now - Number(row.it_alerted_at) >= cfg.superAdminAfterMs) {
      const hours = Math.max(1, Math.round((now - Number(row.first_failure_at)) / HOUR));
      out.super_admin = tell(idsOfTier('super_admin'), `sysfail:${source}:sa:${row.first_failure_at}`, `Unresolved technical failure: ${cfg.label}`,
        `${cfg.label} has been failing for about ${hours} hour(s) (${row.consecutive_failures} failures) and IT has not fixed it yet. Last error: ${msg}. ${cfg.hint}`);
      db.prepare('UPDATE system_failure_streaks SET sa_alerted_at = ? WHERE source = ?').run(now, source);
    }
    return out;
  } catch (_) { return { it: 0, super_admin: 0 }; } // an alert must never break the job that failed
}

/** Records a success of `source`: ends the streak and tells whoever was alerted that it works again. Never throws. */
function noteSuccess(source, now = Date.now()) {
  try {
    if (!dbLoaded()) return 0;
    if (!SOURCES[source]) return 0;
    ensureSchema();
    const row = db.prepare('SELECT * FROM system_failure_streaks WHERE source = ? AND consecutive_failures > 0').get(source);
    if (!row) return 0;
    db.prepare(`UPDATE system_failure_streaks SET consecutive_failures = 0, first_failure_at = NULL, last_error = NULL,
      it_alerted_at = NULL, sa_alerted_at = NULL, updated_at = ? WHERE source = ?`).run(now, source);
    let n = 0;
    const label = SOURCES[source].label;
    const text = `${label} is working again (it had failed ${row.consecutive_failures} time(s) in a row).`;
    if (row.it_alerted_at) n += tell(idsOfTier('crm_admin'), `sysfail:${source}:ok:${row.first_failure_at}`, `Recovered: ${label}`, text);
    if (row.sa_alerted_at) n += tell(idsOfTier('super_admin'), `sysfail:${source}:ok:${row.first_failure_at}`, `Recovered: ${label}`, text);
    return n;
  } catch (_) { return 0; }
}

/** Current streaks, for IT / Super Admin screens and tests. */
function status() {
  ensureSchema();
  return db.prepare('SELECT * FROM system_failure_streaks ORDER BY source').all()
    .map((r) => ({ ...r, label: SOURCES[r.source] ? SOURCES[r.source].label : r.source }));
}

/** An account was locked after too many wrong passwords: the IT Administrators can unlock it (password reset). */
function accountLocked(user, minutes, now = Date.now()) {
  try {
    if (!dbLoaded()) return 0;
    ensureSchema();
    const name = String((user && user.name) || 'An employee').slice(0, 80);
    return tell(idsOfTier('crm_admin'), `locked:${user && user.id}:${now}`, `Account locked: ${name}`,
      `${name} typed a wrong password too many times and is locked out for ${minutes} minutes. If they still cannot sign in, check it is really them, then reset the password from IT Admin > User & Access Management.`);
  } catch (_) { return 0; }
}

module.exports = { SOURCES, noteFailure, noteSuccess, status, accountLocked, ensureSchema };
