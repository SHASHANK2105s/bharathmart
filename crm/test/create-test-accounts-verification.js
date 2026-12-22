'use strict';

/**
 * scripts/create-test-accounts.js on an ISOLATED database: it backs the database up next to itself, creates one
 * active test account per panel (config/panels.js) with the test password and the right tier, resets
 * admin@technopac.com to the same password, makes the test Sales Engineer report to the test Sales Manager, is safe to
 * re-run (no duplicates), refuses NODE_ENV=production, and every account can sign in through the real login API.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'create-test-accounts', isolate: true });

const { db } = tb.initIsolatedDb();
const { PANELS } = require('../config/panels');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const SCRIPT = path.join(__dirname, '..', 'scripts', 'create-test-accounts.js');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const dbFile = db.name;
  const env = { ...process.env, DATABASE_PATH: dbFile, DB_PATH: dbFile, NODE_ENV: 'development' };
  const runScript = (extra = {}) => spawnSync(process.execPath, [SCRIPT], { env: { ...env, ...extra }, encoding: 'utf8', cwd: path.join(__dirname, '..') });

  const prod = runScript({ NODE_ENV: 'production' });
  check('refuses to run when NODE_ENV=production', prod.status === 1 && /Refusing to run/.test(prod.stderr), `${prod.status}`);

  const first = runScript();
  check('runs on a development database', first.status === 0, (first.stderr || '').slice(0, 200));
  const backups = fs.readdirSync(path.join(path.dirname(dbFile), 'backups')).filter((f) => f.startsWith('before-test-accounts-'));
  check('writes a backup next to the database first', backups.length === 1, backups.join(','));

  const rows = db.prepare("SELECT * FROM users WHERE email LIKE '%@technopac.test'").all();
  const bySlug = Object.fromEntries(rows.map((r) => [r.email.split('@')[0], r]));
  const wrong = Object.entries(PANELS).filter(([slug, p]) => !bySlug[slug] || !p.tiers.includes(bySlug[slug].tier) || Number(bySlug[slug].is_active) !== 1 || Number(bySlug[slug].must_change_password) !== 0);
  check('one active test account per panel (plus the Production Head, Purchase Head and Marketing Executive) with the right tier and no forced password change', Object.keys(PANELS).length + 3 === rows.length && bySlug.marketingexec && bySlug.marketingexec.tier === 'sub_marketer' && bySlug.productionhead && bySlug.productionhead.tier === 'production' && Number(bySlug.productionhead.is_active) === 1 && bySlug.purchasehead && bySlug.purchasehead.tier === 'purchase_stores' && Number(bySlug.purchasehead.is_active) === 1 && wrong.length === 0, wrong.map(([s]) => s).join(',') || `${rows.length} accounts`);
  check('the test Sales Engineer reports to the test Sales Manager', Number(bySlug.salesengineer.manager_id) === Number(bySlug.salesmanager.id));

  const second = runScript();
  const again = db.prepare("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@technopac.test'").get().n;
  check('re-running resets the same accounts (no duplicates)', second.status === 0 && again === rows.length && /reset/.test(second.stdout), `${again}`);

  // Every account signs in through the real login API with the test password.
  const server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  try {
    const login = async (email, password) => (await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).status;
    const failed = [];
    for (const slug of Object.keys(PANELS)) { const st = await login(`${slug}@technopac.test`, 'Test@1234'); if (st !== 200) failed.push(`${slug}:${st}`); }
    check('every test account signs in with Test@1234', failed.length === 0, failed.join(' ') || 'all 200');
    check('admin@technopac.com signs in with the test password', await login('admin@technopac.com', 'Test@1234') === 200);
    check('a wrong password is still refused', await login('statehead@technopac.test', 'wrong-password') === 401);
  } finally { await tb.stopChild(server.child); }
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
