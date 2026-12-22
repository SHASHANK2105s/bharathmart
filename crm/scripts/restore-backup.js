'use strict';

/**
 * Restores a database backup (and optionally its uploads archive) into a NEW folder.
 *
 *   node scripts/restore-backup.js --db <backup.sqlite> [--uploads <uploads.tar.gz>] --target <new folder>
 *
 * Writes <target>/technopac.db and <target>/uploads/. Refuses when the target exists and is not
 * empty, so it can never overwrite a database or uploaded files. It never opens the app's own
 * database (it does not load ../db); point DATABASE_PATH and UPLOAD_DIR at the new folder only
 * after checking it.
 */

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { extractArchive } = require('./lib/upload-archive');

const KEY_TABLES = ['users', 'leads', 'quotations', 'orders', 'order_payments'];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`Unexpected argument: ${a}`);
    const key = a.slice(2);
    const value = argv[i + 1];
    if (!['db', 'uploads', 'target'].includes(key) || value === undefined || value.startsWith('--')) throw new Error(`Bad or incomplete option: ${a}`);
    out[key] = value; i++;
  }
  return out;
}

function isSqliteFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    return buf.toString('latin1') === 'SQLite format 3\0';
  } finally { fs.closeSync(fd); }
}

async function restore({ db: dbFile, uploads, target }) {
  if (!dbFile || !target) throw new Error('Usage: node scripts/restore-backup.js --db <backup.sqlite> [--uploads <uploads.tar.gz>] --target <new folder>');
  const source = path.resolve(dbFile);
  const targetDir = path.resolve(target);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) throw new Error('The database backup file was not found');
  if (!isSqliteFile(source)) throw new Error('The database backup is not a SQLite database file');
  if (uploads && (!fs.existsSync(path.resolve(uploads)) || !fs.statSync(path.resolve(uploads)).isFile())) throw new Error('The uploads archive was not found');
  if (fs.existsSync(targetDir)) {
    if (!fs.statSync(targetDir).isDirectory()) throw new Error('The target exists and is not a folder; refusing to overwrite it');
    if (fs.readdirSync(targetDir).length) throw new Error('The target folder is not empty; restore only into a new or empty folder');
  }
  const restoredDb = path.join(targetDir, 'technopac.db');
  if (fs.existsSync(restoredDb)) throw new Error('A database already exists at the target; refusing to overwrite it');
  fs.mkdirSync(targetDir, { recursive: true });

  // SQLite's own backup API, from a read-only handle on the backup file.
  const src = new Database(source, { readonly: true, fileMustExist: true });
  try { await src.backup(restoredDb); } finally { src.close(); }

  const restored = new Database(restoredDb, { readonly: true, fileMustExist: true });
  let integrity; const counts = {};
  try {
    integrity = restored.pragma('integrity_check', { simple: true });
    for (const t of KEY_TABLES) {
      const exists = restored.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      counts[t] = exists ? restored.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n : null;
    }
  } finally { restored.close(); }

  let uploadResult = null;
  if (uploads) uploadResult = await extractArchive(path.resolve(uploads), path.join(targetDir, 'uploads'));
  return { target: targetDir, database: restoredDb, integrity, counts, uploads: uploadResult };
}

if (require.main === module) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`[Restore] ${e.message}`); process.exit(2); }
  restore(args).then((r) => {
    console.log(`[Restore] Database restored to ${r.database} (integrity: ${r.integrity})`);
    console.log(`[Restore] Row counts: ${KEY_TABLES.map((t) => `${t}=${r.counts[t] === null ? 'n/a' : r.counts[t]}`).join(', ')}`);
    if (r.uploads) console.log(`[Restore] Uploaded files restored: ${r.uploads.files} (${Math.round(r.uploads.bytes / 1024)} KB) to ${path.join(r.target, 'uploads')}`);
    console.log('[Restore] Nothing else was changed. To use it, point DATABASE_PATH and UPLOAD_DIR at this folder.');
    if (r.integrity !== 'ok') process.exitCode = 1;
  }).catch((e) => { console.error(`[Restore] REFUSED/FAILED: ${e.message}`); process.exit(1); });
}

module.exports = { restore, KEY_TABLES };
