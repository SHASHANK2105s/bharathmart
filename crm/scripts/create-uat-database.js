'use strict';

/**
 * Builds a separate UAT database (owner, 2 Nov 2026): a clean schema with no customer data, then the TEST login per
 * panel (scripts/create-test-accounts.js) and the clearly marked DEMO data (scripts/seed-demo-data.js).
 *
 *   node scripts/create-uat-database.js            create db/uat/technopac-uat.db (refuses if it exists)
 *   node scripts/create-uat-database.js --rebuild  back up the existing UAT database, then build it again
 *
 * Then run the UAT server against it (another port, so the development server is not touched):
 *   PowerShell:  $env:DATABASE_PATH="db\uat\technopac-uat.db"; $env:BACKUP_DIR="db\uat\backups"; $env:UPLOAD_DIR="db\uat\uploads"; $env:PORT="5100"; node server.js
 *
 * Safety: refuses NODE_ENV=production; never opens db/technopac.db; copies no customer data (no production database
 * is read). Everything it adds is TEST / DEMO and must not be carried into production.
 */
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') { console.error('Refusing to run: NODE_ENV is production.'); process.exit(1); }
const UAT_DIR = path.join(ROOT, 'db', 'uat');
const UAT_DB = path.join(UAT_DIR, 'technopac-uat.db');
const REBUILD = process.argv.includes('--rebuild');
const env = { ...process.env, NODE_ENV: 'development', DATABASE_PATH: UAT_DB, DB_PATH: UAT_DB, BACKUP_DIR: path.join(UAT_DIR, 'backups'), UPLOAD_DIR: path.join(UAT_DIR, 'uploads') };
for (const k of ['TEST_DB_PATH', 'TEST_TEMP_ROOT', 'TEST_BACKUP_DIR', 'TEST_SESSION_ID']) delete env[k];

fs.mkdirSync(path.join(UAT_DIR, 'backups'), { recursive: true });
if (fs.existsSync(UAT_DB)) {
  if (!REBUILD) { console.error(`UAT database already exists: ${UAT_DB}\nUse --rebuild to back it up and build it again.`); process.exit(1); }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const keep = path.join(UAT_DIR, 'backups', `technopac-uat-before-rebuild-${stamp}.db`);
  fs.copyFileSync(UAT_DB, keep);
  for (const f of [UAT_DB, `${UAT_DB}-wal`, `${UAT_DB}-shm`]) { try { fs.unlinkSync(f); } catch (_) { /* not there */ } }
  console.log(`Backed up the previous UAT database to ${path.relative(ROOT, keep)}`);
}

function step(label, args) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/).filter((l) => l && !/^\[Migration\]|^\[Backup\]/.test(l)).slice(-4).join('\n');
  console.log(`- ${label}: ${r.status === 0 ? 'done' : 'FAILED'}${out ? `\n${out.replace(/^/gm, '    ')}` : ''}`);
  if (r.status !== 0) process.exit(r.status || 1);
}

console.log(`Building the UAT database ${path.relative(ROOT, UAT_DB)}`);
step('schema and migrations', ['-e', "const db = require('./db'); Promise.resolve(db.stageMigrationsPromise).then(() => { db.close(); process.exit(0); }).catch((e) => { console.error(e.message); process.exit(1); });"]);
step('TEST login per panel', [path.join('scripts', 'create-test-accounts.js')]);
step('DEMO data', [path.join('scripts', 'seed-demo-data.js')]);
const Database = require('better-sqlite3');
const db = new Database(UAT_DB, { readonly: true });
const n = (sql) => db.prepare(sql).get().n;
console.log(`UAT database ready: ${n('SELECT COUNT(*) n FROM users')} users, ${n('SELECT COUNT(*) n FROM leads')} enquiries, ${n('SELECT COUNT(*) n FROM quotations')} quotations, ${n('SELECT COUNT(*) n FROM orders')} orders.`);
db.close();
