'use strict';
/**
 * Starts the CRM on the UAT database (2 Nov 2026), on its own port, with every outbound channel switched off:
 *
 *   node scripts/start-uat-server.js            http://localhost:5100, database db/uat/technopac-uat.db
 *
 * Why: server.js loads the local .env, which holds the development SMTP account. Without this script a UAT server
 * would send real e-mail (the daily summary, quotation e-mails) through that account. Variables already set are not
 * replaced by .env, so the empty values below keep e-mail, WhatsApp and live calls in log / simulation mode.
 * Build the database first with scripts/create-uat-database.js. Refuses NODE_ENV=production and port 5000.
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const UAT_DIR = path.join(ROOT, 'db', 'uat');
const UAT_DB = path.join(UAT_DIR, 'technopac-uat.db');
const PORT = process.env.UAT_PORT || '5100';
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production' || PORT === '5000') { console.error('Refusing: UAT only (not production, not the development port 5000).'); process.exit(1); }
if (!fs.existsSync(UAT_DB)) { console.error('No UAT database yet: run node scripts/create-uat-database.js first.'); process.exit(1); }

const env = {
  ...process.env,
  NODE_ENV: 'development', PORT,
  DATABASE_PATH: UAT_DB, DB_PATH: UAT_DB,
  BACKUP_DIR: path.join(UAT_DIR, 'backups'), UPLOAD_DIR: path.join(UAT_DIR, 'uploads'),
  // Outbound channels off: e-mail and WhatsApp are written to the log, calls are simulated.
  SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: '',
  WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '',
  TELEPHONY_MODE: 'simulation', TELEPHONY_STATUS_CALLBACK_URL: '',
  APP_BASE_URL: `http://localhost:${PORT}`,
};
for (const k of ['TEST_DB_PATH', 'TEST_TEMP_ROOT', 'TEST_BACKUP_DIR', 'TEST_SESSION_ID']) delete env[k];

console.log(`UAT server: http://localhost:${PORT} on ${path.relative(ROOT, UAT_DB)} (e-mail, WhatsApp: log only; calls: simulation)`);
const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code || 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
