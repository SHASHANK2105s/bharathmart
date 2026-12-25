
/**
--- TECHNOPAC BAGKUP ROUTINE ---
  BACKUP_DIR             destination folder (default <app>/db/backups)
  BACKUP_RETENTION_DAYS  delete this script's backups older than this many days (default 30)
  The uploads folder (UPLOAD_DIR, default <app>/uploads) is archived next to each database copy.
  BACKUP_MIRROR_DIR      optional second folder on ANOTHER disk / machine (a mounted network drive, a synced cloud
                         folder); both files are copied there too and pruned with the same retention (21 Dec 2026).
  Every database copy is checked (21 Dec 2026): it must open, pass SQLite's quick_check and hold the same tables as the
  live database. A copy that fails is renamed *.bad and the run fails, so IT is alerted instead of trusting a bad copy.
*/
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { UPLOAD_ROOT } = require('../config/uploads');
const { createArchive } = require('./lib/upload-archive');

function resolveBackupDir(env = process.env) {
  return env.BACKUP_DIR ? path.resolve(env.BACKUP_DIR) : path.join(__dirname, '..', 'db', 'backups');
}

function resolveMirrorDir(env = process.env) {
  return env.BACKUP_MIRROR_DIR ? path.resolve(env.BACKUP_MIRROR_DIR) : null;
}

/** Opens the copy read-only: quick_check must say ok and the copy must hold every table of the live database. */
function verifyCopy(file) {
  const Database = require('better-sqlite3');
  const copy = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const check = copy.prepare('PRAGMA quick_check').all().map((r) => Object.values(r)[0]);
    if (check.length !== 1 || check[0] !== 'ok') throw new Error(`quick_check: ${check.slice(0, 3).join('; ')}`);
    const live = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
    const got = copy.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
    if (got < live) throw new Error(`the copy has ${got} tables, the live database ${live}`);
    return { ok: true, tables: got };
  } finally { copy.close(); }
}

function prune(dir, days) {
  const RETENTION_MS = days * 86400 * 1000;
  let pruned = 0;
  for (const f of fs.readdirSync(dir)) {
    // Only this routine's own copies (7 Nov 2026): before, every .db / .sqlite older than the retention period in the
    // folder was deleted, including the safety copies taken before migrations and price-list loads.
    if (!/^technopac-backup-.*\.sqlite(\.bad)?$/.test(f) && !/^technopac-uploads-.*\.tar\.gz$/.test(f)) continue;
    const filePath = path.join(dir, f);
    if (Date.now() - fs.statSync(filePath).mtimeMs > RETENTION_MS) { fs.unlinkSync(filePath); pruned++; }
  }
  return pruned;
}

function retentionDays(env = process.env) {
  const raw = env.BACKUP_RETENTION_DAYS;
  if (raw === undefined || raw === '') return 30;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('BACKUP_RETENTION_DAYS must be a positive number of days');
  return n;
}

async function runDailyBackup(){
  const BACKUP_DIR = resolveBackupDir(); // read at each run (21 Dec 2026): a changed BACKUP_DIR applies without a restart
  const days = retentionDays();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  console.log('[Backup] Starting non-blocking online SQLite backup...');
  const start = Date.now();
  const dateStr = new Date().toISOString().slice(0, 10);
  const stamp = Date.now();
  const filename = `technopac-backup-${dateStr}-${stamp}.sqlite`;
  const dest = path.join(BACKUP_DIR, filename);

  await db.backup(dest);
  let verified;
  try { verified = verifyCopy(dest); } catch (e) {
    try { fs.renameSync(dest, `${dest}.bad`); } catch (_) { /* keep for inspection */ }
    throw new Error(`The backup copy failed its check (${e.message}); kept as ${filename}.bad`);
  }
  const stat = fs.statSync(dest);
  console.log(`[Backup] Successfully created ${filename} (${Math.round(stat.size / 1024)} KB) in ${Date.now() - start}ms`);

  // Uploaded files, archived beside the database copy (same date and stamp).
  const uploadsName = `technopac-uploads-${dateStr}-${stamp}.tar.gz`;
  const archived = await createArchive(UPLOAD_ROOT, path.join(BACKUP_DIR, uploadsName), { exclude: [BACKUP_DIR] });
  console.log(`[Backup] Archived ${archived.files} uploaded file(s) (${Math.round(archived.bytes / 1024)} KB) to ${uploadsName}`);

  // Prune backups older than the retention period
  const pruned = prune(BACKUP_DIR, days);
  if(pruned > 0) console.log(`[Backup] Pruned ${pruned} backup(s) older than ${days} days`);
  const out = { file: filename, folder: BACKUP_DIR, bytes: stat.size, uploads_archive: uploadsName, uploaded_files: archived.files, pruned, verified: verified.ok, tables: verified.tables, mirrored: false, ms: Date.now() - start };

  // Second copy outside this disk (optional). The local copy is already good; a failed mirror still fails the run so IT knows.
  const mirror = resolveMirrorDir();
  if (mirror) {
    try {
      fs.mkdirSync(mirror, { recursive: true });
      fs.copyFileSync(dest, path.join(mirror, filename));
      fs.copyFileSync(path.join(BACKUP_DIR, uploadsName), path.join(mirror, uploadsName));
      verifyCopy(path.join(mirror, filename));
      prune(mirror, days);
      out.mirrored = true; out.mirror = mirror;
    } catch (e) {
      const err = new Error(`Backup ${filename} is good, but the second copy to BACKUP_MIRROR_DIR failed: ${e.message}`);
      err.partial = out; throw err;
    }
  }
  // 21 Dec 2026 (owner decision): encrypted, independent off-site copy (services/backup-offsite.js) when IT has set one up.
  try {
    const off = await require('../services/backup-offsite').shipOffsite([dest, path.join(BACKUP_DIR, uploadsName)]);
    out.offsite = Boolean(off.shipped); out.offsite_files = off.files || 0;
  } catch (e) {
    const err = new Error(`Backup ${filename} is good, but the encrypted off-site copy failed: ${e.message}`);
    err.partial = out; throw err;
  }
  return out;
}

if (require.main === module) {
  runDailyBackup().then(() => { try { db.close(); } catch (_) {} }).catch(err => {
    console.error('[Backup] FAILED;', err);
    process.exit(1);
  });
}

module.exports = { resolveBackupDir, resolveMirrorDir, retentionDays, runDailyBackup, verifyCopy };
