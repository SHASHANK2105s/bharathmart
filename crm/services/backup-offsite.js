'use strict';
/**
 * Encrypted, independent off-site backups and the restore test (owner decision, 21 Dec 2026):
 *   "Production must use persistent storage. Implement support for encrypted independent off-site backups, retention
 *    policies, backup failure alerts and isolated restoration testing. A second folder on the same disk is not sufficient
 *    disaster recovery. Do not purchase hosting or storage yet."
 *
 * Nothing here buys or creates storage. It works as soon as IT sets the environment:
 *   BACKUP_ENCRYPTION_KEY     32-byte key, 64 hex characters or base64. Kept OUTSIDE the backups (password manager);
 *                             without it an off-site copy cannot be restored. Required for any off-site copy.
 *   BACKUP_OFFSITE_DIR        a folder on another machine / network drive / cloud-sync folder (encrypted files only), and/or
 *   BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_REGION, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY, BACKUP_S3_PREFIX
 *                             any S3-compatible object storage (AWS S3, Backblaze B2, Cloudflare R2, Wasabi, MinIO).
 *   BACKUP_OFFSITE_RETENTION_DAYS  days to keep off-site copies in BACKUP_OFFSITE_DIR (default 90). For object storage,
 *                             set the bucket's own lifecycle rule to the same number of days.
 *
 * File format (.tpbk): "TPBK1" + 12-byte IV + AES-256-GCM ciphertext + 16-byte tag.
 * The restore test decrypts the newest off-site (or local) copy into a new temporary folder, opens it read-only, runs
 * quick_check and compares its tables with the live database, then deletes the temporary folder. It never touches the
 * live database.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const http = require('http');

const MAGIC = Buffer.from('TPBK1');
const DAY = 86400000;
const OWN = /^technopac-(backup|uploads)-.*\.(sqlite|tar\.gz)\.tpbk$/;

function keyFrom(env = process.env) {
  const raw = String(env.BACKUP_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (k.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64)');
  return k;
}
function s3Config(env = process.env) {
  const c = { endpoint: env.BACKUP_S3_ENDPOINT, bucket: env.BACKUP_S3_BUCKET, region: env.BACKUP_S3_REGION || 'us-east-1', accessKey: env.BACKUP_S3_ACCESS_KEY, secretKey: env.BACKUP_S3_SECRET_KEY, prefix: String(env.BACKUP_S3_PREFIX || 'technopac-crm/').replace(/^\/+/, '') };
  return c.endpoint && c.bucket && c.accessKey && c.secretKey ? c : null;
}
function offsiteDir(env = process.env) { return env.BACKUP_OFFSITE_DIR ? path.resolve(env.BACKUP_OFFSITE_DIR) : null; }
function retentionDays(env = process.env) { const n = Number(env.BACKUP_OFFSITE_RETENTION_DAYS || 90); return Number.isFinite(n) && n > 0 ? n : 90; }
/** What is set up (for the IT health report). Never returns the key or secrets. */
function status(env = process.env) {
  let keyOk = false; let keyError = null; try { keyOk = Boolean(keyFrom(env)); } catch (e) { keyError = e.message; }
  const dir = offsiteDir(env); const s3 = s3Config(env);
  return { encryption: keyOk, key_error: keyError, offsite_dir: Boolean(dir), s3: Boolean(s3), configured: keyOk && Boolean(dir || s3), retention_days: retentionDays(env) };
}

/** Encrypts src -> dest (streaming, constant memory). */
function encryptFile(src, dest, key) {
  return new Promise((resolve, reject) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const out = fs.createWriteStream(dest);
    out.write(Buffer.concat([MAGIC, iv]));
    const input = fs.createReadStream(src);
    input.on('error', reject); out.on('error', reject);
    input.pipe(cipher).on('error', reject).pipe(out, { end: false });
    cipher.on('end', () => { out.end(cipher.getAuthTag(), () => resolve({ bytes: fs.statSync(dest).size })); });
  });
}
/** Decrypts src -> dest; throws when the key is wrong or the file was changed. */
function decryptFile(src, dest, key) {
  const size = fs.statSync(src).size;
  if (size < MAGIC.length + 12 + 16) throw new Error('Not a TECHNOPAC encrypted backup (too short)');
  const fd = fs.openSync(src, 'r');
  try {
    const head = Buffer.alloc(MAGIC.length + 12); fs.readSync(fd, head, 0, head.length, 0);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not a TECHNOPAC encrypted backup');
    const tag = Buffer.alloc(16); fs.readSync(fd, tag, 0, 16, size - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length)); decipher.setAuthTag(tag);
    const out = fs.openSync(dest, 'w');
    try {
      const chunk = Buffer.alloc(1 << 20); let pos = head.length; const end = size - 16;
      while (pos < end) { const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, end - pos), pos); fs.writeSync(out, decipher.update(chunk.subarray(0, n))); pos += n; }
      fs.writeSync(out, decipher.final()); // throws "Unsupported state or unable to authenticate data" on a wrong key / changed file
    } finally { fs.closeSync(out); }
  } catch (e) { try { fs.unlinkSync(dest); } catch (_) { /* nothing written */ } throw e; } finally { fs.closeSync(fd); }
  return { bytes: fs.statSync(dest).size };
}

// ---- S3-compatible upload (AWS Signature V4), no SDK ----
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
function s3Put(cfg, key, filePath) {
  return new Promise((resolve, reject) => {
    const body = fs.readFileSync(filePath);
    const u = new URL(cfg.endpoint);
    const objectPath = `/${cfg.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
    const now = new Date(); const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''); const day = amzDate.slice(0, 8);
    const payloadHash = sha256hex(body);
    const headers = { host: u.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate, 'content-type': 'application/octet-stream', 'content-length': String(body.length) };
    const signed = Object.keys(headers).filter((h) => h !== 'content-length').sort();
    const canonical = ['PUT', objectPath, '', signed.map((h) => `${h}:${headers[h]}\n`).join(''), signed.join(';'), payloadHash].join('\n');
    const scope = `${day}/${cfg.region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
    const kSign = hmac(hmac(hmac(hmac(`AWS4${cfg.secretKey}`, day), cfg.region), 's3'), 'aws4_request');
    headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${crypto.createHmac('sha256', kSign).update(toSign).digest('hex')}`;
    const req = (u.protocol === 'http:' ? http : https).request({ method: 'PUT', hostname: u.hostname, port: u.port || undefined, path: objectPath, headers, timeout: 10 * 60 * 1000 }, (res) => {
      let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => (res.statusCode >= 200 && res.statusCode < 300 ? resolve({ status: res.statusCode }) : reject(new Error(`object storage answered ${res.statusCode}: ${text.slice(0, 160)}`))));
    });
    req.on('timeout', () => req.destroy(new Error('object storage did not answer in time')));
    req.on('error', reject); req.end(body);
  });
}

function prune(dir, days) {
  let pruned = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!OWN.test(f)) continue;
    const p = path.join(dir, f);
    if (Date.now() - fs.statSync(p).mtimeMs > days * DAY) { fs.unlinkSync(p); pruned++; }
  }
  return pruned;
}

/** Encrypts the given local backup files and copies them off-site. Throws (so IT is alerted) when any target fails. */
async function shipOffsite(files, env = process.env) {
  const st = status(env);
  if (!st.offsite_dir && !st.s3) return { shipped: false, reason: 'not configured' };
  const key = keyFrom(env);
  if (!key) throw new Error('An off-site copy is set up but BACKUP_ENCRYPTION_KEY is missing; nothing leaves the server unencrypted');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-offsite-'));
  const out = { shipped: true, files: 0, bytes: 0, dir: false, s3: false, pruned: 0 };
  try {
    const enc = [];
    for (const f of files) {
      const dest = path.join(work, `${path.basename(f)}.tpbk`);
      const r = await encryptFile(f, dest, key); enc.push(dest); out.bytes += r.bytes;
    }
    const dir = offsiteDir(env);
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      enc.forEach((e) => fs.copyFileSync(e, path.join(dir, path.basename(e))));
      // The copy must decrypt back (proves the key and the target): the database copy is checked byte for byte.
      const dbEnc = enc.find((e) => /\.sqlite\.tpbk$/.test(e));
      if (dbEnc) { const back = path.join(work, 'check.sqlite'); decryptFile(path.join(dir, path.basename(dbEnc)), back, key); fs.unlinkSync(back); }
      out.pruned = prune(dir, retentionDays(env)); out.dir = true;
    }
    const s3 = s3Config(env);
    if (s3) { for (const e of enc) await s3Put(s3, `${s3.prefix}${path.basename(e)}`, e); out.s3 = true; }
    out.files = enc.length;
    return out;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

/** Newest encrypted database copy in the off-site folder, else the newest local copy. */
function newestCopy(env = process.env) {
  const pick = (dir, re) => {
    if (!dir || !fs.existsSync(dir)) return null;
    return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => ({ file: path.join(dir, f), at: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at)[0] || null;
  };
  const off = pick(offsiteDir(env), /^technopac-backup-.*\.sqlite\.tpbk$/);
  if (off) return { ...off, encrypted: true, where: 'offsite' };
  const local = pick(require('../scripts/daily-backup').resolveBackupDir(env), /^technopac-backup-.*\.sqlite$/);
  return local ? { ...local, encrypted: false, where: 'local' } : null;
}

/**
 * Isolated restore test: the newest copy is decrypted / copied into a NEW temporary folder and opened read-only there.
 * The live database is only read (its table list). The temporary folder is always deleted.
 */
function restoreTest(env = process.env, { liveDb = null } = {}) {
  const copy = newestCopy(env);
  if (!copy) throw new Error('No backup copy found to test');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-restore-test-'));
  const Database = require('better-sqlite3');
  const started = Date.now();
  try {
    const target = path.join(work, 'restored.sqlite');
    if (copy.encrypted) { const key = keyFrom(env); if (!key) throw new Error('BACKUP_ENCRYPTION_KEY is missing; the off-site copy cannot be restored'); decryptFile(copy.file, target, key); }
    else fs.copyFileSync(copy.file, target);
    const r = new Database(target, { readonly: true, fileMustExist: true });
    try {
      const check = r.prepare('PRAGMA quick_check').all().map((x) => Object.values(x)[0]);
      if (check.length !== 1 || check[0] !== 'ok') throw new Error(`quick_check failed: ${check.slice(0, 3).join('; ')}`);
      const restoredTables = new Set(r.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
      const live = liveDb || require('../db');
      const liveTables = live.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
      // A table made after the copy was taken (an additive column / table) is reported, not a failure.
      const missing = liveTables.filter((t) => !restoredTables.has(t));
      const users = restoredTables.has('users') ? r.prepare('SELECT COUNT(*) n FROM users').get().n : 0;
      if (!users) throw new Error('The restored copy has no users');
      const leads = restoredTables.has('leads') ? r.prepare('SELECT COUNT(*) n FROM leads').get().n : 0;
      return { ok: true, copy: path.basename(copy.file), where: copy.where, encrypted: copy.encrypted, age_hours: Math.round((Date.now() - copy.at) / 3600000), tables: restoredTables.size,
        tables_newer_than_copy: missing.length, users, leads, ms: Date.now() - started };
    } finally { r.close(); }
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

/** Weekly restore test for the job engine; the last result is kept for the IT health report. */
const LAST_KEY = 'backup_restore_test_last';
function runRestoreTestDue(now = Date.now(), env = process.env) {
  const db = require('../db');
  let last = null; try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(LAST_KEY); last = r ? JSON.parse(r.value) : null; } catch (_) { last = null; }
  if (last && last.ok && now - Number(last.at) < 7 * DAY) return { ran: false };
  let result;
  try { result = { ...restoreTest(env), at: now }; } catch (e) { result = { ok: false, error: String(e.message).slice(0, 200), at: now }; }
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, NULL, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(LAST_KEY, JSON.stringify(result), now);
  if (!result.ok) throw new Error(`Backup restore test failed: ${result.error}`);
  return { ran: true, ok: true, tables: result.tables, encrypted: result.encrypted };
}
function lastRestoreTest() {
  try { const r = require('../db').prepare('SELECT value FROM app_settings WHERE key = ?').get(LAST_KEY); return r ? JSON.parse(r.value) : null; } catch (_) { return null; }
}

/** Production storage check: the database must live on a persistent disk. */
function storageWarning(env = process.env) {
  if (env.NODE_ENV !== 'production') return null;
  const dbPath = String(env.DATABASE_PATH || env.DB_PATH || '');
  // Render / Railway: the app folder is rebuilt on every deploy; only a mounted disk keeps data.
  if ((env.RENDER || env.RAILWAY_ENVIRONMENT) && !dbPath) return 'The database is in the app folder, which is wiped on every deploy: set DATABASE_PATH (and UPLOAD_DIR) to a persistent disk before real use';
  if ((env.RENDER || env.RAILWAY_ENVIRONMENT) && !/^\/(var\/data|data|mnt)\//.test(dbPath)) return `DATABASE_PATH (${dbPath}) does not look like a persistent disk mount`;
  return null;
}

module.exports = { keyFrom, s3Config, offsiteDir, status, encryptFile, decryptFile, s3Put, shipOffsite, newestCopy, restoreTest, runRestoreTestDue, lastRestoreTest, storageWarning, prune, OWN };
