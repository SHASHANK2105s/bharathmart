#!/usr/bin/env node
'use strict';
/**
 * Safe preview server for AI agents (17 Nov 2026).
 *
 * Copies the dev database READ-ONLY into a temp folder, then starts the CRM on its own port against that copy, with
 * e-mail and WhatsApp switched off. The dev database (db/technopac.db) and the owner's server (port 5000) are never
 * touched.
 *
 * Usage (from tp_crm/tp_crm):
 *   node scripts/agent/preview.js            # fresh copy, port 5055
 *   node scripts/agent/preview.js --port 5056
 *   node scripts/agent/preview.js --keep     # reuse the last copy (keeps data you created while previewing)
 *
 * Server code is loaded once at start: after changing a file under routes/ or services/, stop and start it again.
 * Static files (public/) are read fresh on every request.
 * Test logins on the copy: <slug>@technopac.test / Test@1234, e.g. superadmin, salesengineer.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const port = Number((args[args.indexOf('--port') + 1]) || 0) || 5055;
const keep = args.includes('--keep');
if (port === 5000 || port === 4000) { console.error('Refusing: ports 5000 and 4000 belong to the owner\'s server.'); process.exit(1); }

const SESSION = 'agentpreview01';
const dir = path.join(os.tmpdir(), 'technopac-agent-preview');
const dbCopy = path.join(dir, 'preview.db');

function portFree(p) {
  return new Promise((resolve) => { const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true))).listen(p, '127.0.0.1'); });
}

(async () => {
  if (!(await portFree(port))) { console.error(`Port ${port} is in use. Stop that process first, or pass --port <another>.`); process.exit(1); }
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.technopac-test-root'), SESSION);
  if (!keep || !fs.existsSync(dbCopy)) {
    for (const f of [dbCopy, `${dbCopy}-wal`, `${dbCopy}-shm`]) { try { fs.rmSync(f, { force: true }); } catch (_) { /* in use: reported below */ } }
    const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
    const src = new Database(path.join(ROOT, 'db', 'technopac.db'), { readonly: true, fileMustExist: true });
    await src.backup(dbCopy); src.close();
    console.log(`Copied the dev database (read-only) to ${dbCopy}`);
  } else console.log(`Reusing ${dbCopy}`);

  const env = {
    ...process.env,
    // 1 Dec 2026: files the preview writes (PDFs, uploads) go to a temp folder, never the dev uploads/ folder; existing
    // files are still read from uploads/ (config/uploads.js falls back to the old location).
    UPLOAD_DIR: require('path').join(require('os').tmpdir(), 'technopac-agent-preview', 'uploads'),
    TEST_TEMP_ROOT: fs.realpathSync(dir), TEST_DB_PATH: path.join(fs.realpathSync(dir), 'preview.db'), TEST_BACKUP_DIR: path.join(fs.realpathSync(dir), 'backups'), TEST_SESSION_ID: SESSION,
    PORT: String(port), SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '',
  };
  console.log(`Starting the CRM on http://localhost:${port} (Ctrl+C to stop). E-mail and WhatsApp are off.`);
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'inherit' });
  const stop = () => { child.kill(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  child.on('exit', (code) => process.exit(code || 0));
})().catch((e) => { console.error(e.message); process.exit(1); });
