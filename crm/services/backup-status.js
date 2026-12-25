'use strict';
// Backup status for the IT Administrator (23 Dec 2026, Inside Sales Batch D, DEF-IS-25). Before, the Backups tab put a
// fixed green "Header Validated" badge on every file without checking anything. Now every line shows a real result:
//   - each check opens the copy read-only, runs SQLite's quick_check and compares its tables with the live database
//     (scripts/daily-backup.js verifyCopy, the same check the backup routine runs), and is stored in backup_checks;
//   - a copy never checked says "Not checked yet"; a failed check, or a copy the routine set aside as *.bad, says so;
//   - "Back up now" runs the normal backup routine (database + uploads, checked copy, mirror, off-site) and records the
//     result; a failure is reported as a failure and alerts like a failed scheduled run;
//   - the second copy (BACKUP_MIRROR_DIR) is checked by looking for the newest copy in that folder, not by the setting.
// Nothing here restores, deletes or changes business data.
const fs = require('fs');
const path = require('path');

const COPY = /^technopac-backup-.*\.sqlite(\.bad)?$/;
let ready = false;
let running = null;
const lazyDb = () => require('../db');

function ensureSchema() {
  if (ready) return;
  lazyDb().exec(`CREATE TABLE IF NOT EXISTS backup_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, location TEXT NOT NULL, ok INTEGER NOT NULL, tables INTEGER, detail TEXT,
    trigger TEXT NOT NULL, actor_id INTEGER, checked_at INTEGER NOT NULL)`);
  lazyDb().exec('CREATE INDEX IF NOT EXISTS idx_backup_checks_file ON backup_checks(file, checked_at)');
  ready = true;
}
const routine = () => require('../scripts/daily-backup');
const backupDir = () => routine().resolveBackupDir();
const mirrorDir = () => routine().resolveMirrorDir();
const cleanErr = (e) => String((e && e.message) || e || 'failed').replace(/(password|secret|token|key)=\S+/gi, '$1=[hidden]').slice(0, 300);

function store(file, location, ok, tables, detail, trigger, actorId) {
  ensureSchema();
  lazyDb().prepare('INSERT INTO backup_checks (file, location, ok, tables, detail, trigger, actor_id, checked_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(file, location, ok ? 1 : 0, tables == null ? null : tables, detail ? String(detail).slice(0, 300) : null, trigger, actorId || null, Date.now());
}
function lastCheck(file, location) {
  ensureSchema();
  return lazyDb().prepare('SELECT ok, tables, detail, trigger, checked_at FROM backup_checks WHERE file=? AND location=? ORDER BY checked_at DESC, id DESC LIMIT 1').get(file, location) || null;
}

function filesIn(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => COPY.test(f)).map((f) => { const st = fs.statSync(path.join(dir, f)); return { file: f, bytes: st.size, at: st.mtimeMs }; })
    .sort((a, b) => b.at - a.at);
}

function mirrorStatus(latest) {
  const dir = mirrorDir();
  if (!dir) return { configured: false, state: 'not_set', label: 'Not set', detail: 'Backups stay on this server only. Set BACKUP_MIRROR_DIR to a folder on another disk or machine.' };
  if (!fs.existsSync(dir)) return { configured: true, state: 'missing', label: 'Folder not found', detail: 'The second-copy folder does not exist or is not mounted.' };
  if (!latest) return { configured: true, state: 'empty', label: 'No copy yet', detail: 'No local backup exists yet, so nothing has been mirrored.' };
  const p = path.join(dir, latest.file);
  if (!fs.existsSync(p)) return { configured: true, state: 'behind', label: 'Newest copy missing', detail: `${latest.file} is not in the second folder.` };
  const size = fs.statSync(p).size;
  if (size !== latest.bytes) return { configured: true, state: 'mismatch', label: 'Size differs', detail: `The second copy of ${latest.file} has a different size.` };
  const chk = lastCheck(latest.file, 'mirror');
  return { configured: true, state: chk ? (chk.ok ? 'verified' : 'failed') : 'present', label: chk ? (chk.ok ? 'Copied and checked' : 'Check failed') : 'Copied (not checked yet)', detail: chk ? (chk.ok ? `${chk.tables} tables` : chk.detail) : 'Same file and size as the newest local copy.' };
}

/** The IT Backups tab. */
function status() {
  ensureSchema();
  const dir = backupDir();
  const files = filesIn(dir).map((f) => {
    const bad = /\.bad$/.test(f.file);
    const chk = lastCheck(f.file, 'local');
    const verification = bad ? { state: 'failed', label: 'Failed when made (set aside)', detail: 'The backup routine found a problem and kept it as .bad; it is never used.' }
      : chk ? { state: chk.ok ? 'passed' : 'failed', label: chk.ok ? 'Checked: passed' : 'Checked: failed', detail: chk.ok ? `${chk.tables} tables, integrity ok` : chk.detail, checked_at: chk.checked_at, trigger: chk.trigger }
        : { state: 'not_checked', label: 'Not checked yet', detail: 'Use Check this copy.' };
    return { file: f.file, bytes: f.bytes, created_at: f.at, bad, verification };
  });
  const good = files.filter((f) => !f.bad);
  const latest = good[0] ? { file: good[0].file, bytes: good[0].bytes, at: good[0].created_at } : null;
  let auto = { enabled: false }; try { auto = { enabled: require('./auto-backup').enabled() }; } catch (_) { /* optional */ }
  let streak = null; try { require('./system-failure-alerts').ensureSchema(); streak = lazyDb().prepare("SELECT consecutive_failures, last_error, last_failure_at FROM system_failure_streaks WHERE source='daily_backup' AND consecutive_failures > 0").get() || null; } catch (_) { streak = null; }
  let offsite = null; try { const off = require('./backup-offsite'); const st = off.status(); const rt = off.lastRestoreTest(); offsite = { configured: !!st.configured, restore_test: rt ? { ok: !!rt.ok, at: rt.at, tables: rt.tables || null, error: rt.ok ? null : cleanErr(rt.error) } : null }; } catch (_) { offsite = null; }
  // One line per run: the local copy and its second copy (when one was made or failed) count together, so a run whose
  // second copy failed is shown as failed.
  const raw = lazyDb().prepare("SELECT file, location, ok, detail, trigger, checked_at FROM backup_checks WHERE trigger IN ('manual','scheduled') ORDER BY checked_at DESC, id DESC LIMIT 40").all();
  const runs = [];
  for (const r of raw) {
    const same = runs.find((x) => x.file === r.file && x.trigger === r.trigger && Math.abs(x.checked_at - r.checked_at) < 120000 && !x.parts.includes(r.location));
    if (same) { same.parts.push(r.location); if (!r.ok) { same.ok = 0; same.detail = r.detail || same.detail; } continue; }
    runs.push({ file: r.file, ok: r.ok ? 1 : 0, detail: r.detail, trigger: r.trigger, checked_at: r.checked_at, parts: [r.location] });
  }
  runs.splice(10);
  return { folder_set: !!process.env.BACKUP_DIR, automatic: auto.enabled, files, latest, mirror: mirrorStatus(latest), offsite, failing: streak ? { count: streak.consecutive_failures, error: cleanErr(streak.last_error), at: streak.last_failure_at } : null,
    recent_runs: runs, running: !!running };
}

/** Checks one copy (local, and the mirror copy when present). Only a file name from the backup folder is accepted. */
function verify(file, actorId) {
  const name = path.basename(String(file || ''));
  if (!COPY.test(name) || /\.bad$/.test(name)) { const e = new Error('Choose a backup copy from the list.'); e.status = 400; throw e; }
  const p = path.join(backupDir(), name);
  if (!fs.existsSync(p)) { const e = new Error('That backup copy is not in the backup folder.'); e.status = 404; throw e; }
  const out = { file: name, local: null, mirror: null };
  try { const r = routine().verifyCopy(p); store(name, 'local', true, r.tables, null, 'verify', actorId); out.local = { ok: true, tables: r.tables }; }
  catch (e) { store(name, 'local', false, null, cleanErr(e), 'verify', actorId); out.local = { ok: false, error: cleanErr(e) }; }
  const md = mirrorDir();
  if (md && fs.existsSync(path.join(md, name))) {
    try { const r = routine().verifyCopy(path.join(md, name)); store(name, 'mirror', true, r.tables, null, 'verify', actorId); out.mirror = { ok: true, tables: r.tables }; }
    catch (e) { store(name, 'mirror', false, null, cleanErr(e), 'verify', actorId); out.mirror = { ok: false, error: cleanErr(e) }; }
  }
  try { require('../routes/audit-log').audit(actorId, 'backup_verified', 'backup', name, { local: out.local && out.local.ok, mirror: out.mirror ? out.mirror.ok : null }); } catch (_) { /* optional */ }
  return out;
}

/** Records the result of a backup run (scheduled job or Back up now). */
function recordRun(result, trigger, actorId) {
  if (result && result.file) {
    store(result.file, 'local', result.verified !== false, result.tables, null, trigger, actorId);
    if (result.mirrored) store(result.file, 'mirror', true, result.tables, null, trigger, actorId);
  }
}

/** "Back up now": one run at a time; the outcome is stored and alerted like the scheduled run. */
async function runNow(actorId) {
  if (running) { const e = new Error('A backup is already running.'); e.status = 409; throw e; }
  const alerts = (() => { try { return require('./system-failure-alerts'); } catch (_) { return null; } })();
  running = (async () => {
    try {
      const r = await routine().runDailyBackup();
      recordRun(r, 'manual', actorId);
      if (alerts) alerts.noteSuccess('daily_backup');
      try { require('../routes/audit-log').audit(actorId, 'backup_run_manual', 'backup', r.file, { ok: true, mirrored: !!r.mirrored, offsite: !!r.offsite }); } catch (_) { /* optional */ }
      return { ok: true, file: r.file, bytes: r.bytes, tables: r.tables, mirrored: !!r.mirrored, offsite: !!r.offsite, uploaded_files: r.uploaded_files };
    } catch (e) {
      const partial = e && e.partial;
      if (partial && partial.file) store(partial.file, 'local', true, partial.tables, null, 'manual', actorId);
      store(partial && partial.file ? partial.file : '(no copy)', partial && partial.file ? 'mirror' : 'local', false, null, cleanErr(e), 'manual', actorId);
      if (alerts) alerts.noteFailure('daily_backup', e);
      try { require('../routes/audit-log').audit(actorId, 'backup_run_manual', 'backup', partial && partial.file ? partial.file : null, { ok: false, error: cleanErr(e) }); } catch (_) { /* optional */ }
      return { ok: false, error: cleanErr(e), file: partial && partial.file ? partial.file : null };
    }
  })();
  try { return await running; } finally { running = null; }
}

module.exports = { status, verify, runNow, recordRun, mirrorStatus, ensureSchema };
