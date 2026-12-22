
/**
--- TECHNOPAC BAGKUP ROUTINE ---
  BACKUP_DIR             destination folder (default <app>/db/backups)
  BACKUP_RETENTION_DAYS  delete this script's backups older than this many days (default 30)
  The uploads folder (UPLOAD_DIR, default <app>/uploads) is archived next to each database copy.
*/
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { UPLOAD_ROOT } = require('../config/uploads');
const { createArchive } = require('./lib/upload-archive');

function resolveBackupDir(env = process.env) {
  return env.BACKUP_DIR ? path.resolve(env.BACKUP_DIR) : path.join(__dirname, '..', 'db', 'backups');
}
const BACKUP_DIR = resolveBackupDir();

function retentionDays(env = process.env) {
  const raw = env.BACKUP_RETENTION_DAYS;
  if (raw === undefined || raw === '') return 30;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('BACKUP_RETENTION_DAYS must be a positive number of days');
  return n;
}

async function runDailyBackup(){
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
  const stat = fs.statSync(dest);
  console.log(`[Backup] Successfully created ${filename} (${Math.round(stat.size / 1024)} KB) in ${Date.now() - start}ms`);

  // Uploaded files, archived beside the database copy (same date and stamp).
  const uploadsName = `technopac-uploads-${dateStr}-${stamp}.tar.gz`;
  const archived = await createArchive(UPLOAD_ROOT, path.join(BACKUP_DIR, uploadsName), { exclude: [BACKUP_DIR] });
  console.log(`[Backup] Archived ${archived.files} uploaded file(s) (${Math.round(archived.bytes / 1024)} KB) to ${uploadsName}`);

  // Prune backups older than the retention period
  const RETENTION_MS = days * 86400 * 1000;
  const files = fs.readdirSync(BACKUP_DIR);
  let pruned = 0;
  for(const f of files){
    // Only this routine's own copies (7 Nov 2026): before, every .db / .sqlite older than the retention period in the
    // folder was deleted, including the safety copies taken before migrations and price-list loads.
    const isDbCopy = /^technopac-backup-.*.sqlite$/.test(f);
    const isUploadsArchive = /^technopac-uploads-.*\.tar\.gz$/.test(f);
    if(!isDbCopy && !isUploadsArchive) continue;
    const filePath = path.join(BACKUP_DIR, f);
    const s = fs.statSync(filePath);
    if(Date.now() - s.mtimeMs > RETENTION_MS){
      fs.unlinkSync(filePath);
      pruned++;
    }
  }
  if(pruned > 0) console.log(`[Backup] Pruned ${pruned} backup(s) older than ${days} days`);
  return { file: filename, folder: BACKUP_DIR, bytes: stat.size, uploads_archive: uploadsName, uploaded_files: archived.files, pruned, ms: Date.now() - start };
}

if (require.main === module) {
  runDailyBackup().then(() => { try { db.close(); } catch (_) {} }).catch(err => {
    console.error('[Backup] FAILED;', err);
    process.exit(1);
  });
}

module.exports = { resolveBackupDir, retentionDays, runDailyBackup };
