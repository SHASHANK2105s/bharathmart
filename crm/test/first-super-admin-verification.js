'use strict';

/**
 * DEP-2 part 3: scripts/create-first-super-admin.js on an isolated database that has no Super Admin.
 * Creates one, refuses a second run, signs in through the existing login route (test only), and the
 * password never appears in output, logs, audit rows or the database file.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'first-super-admin', isolate: true });
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const REPO = path.join(__dirname, '..');
const DB_FILE = process.env.TEST_DB_PATH;
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const script = (args, input) => spawnSync(process.execPath, [path.join(REPO, 'scripts', 'create-first-super-admin.js'), ...args], { cwd: REPO, env: tb.spawnEnv({}), input, encoding: 'utf8' });
const readDb = (fn) => { const h = new Database(DB_FILE, { readonly: true }); try { return fn(h); } finally { h.close(); } };

const NAME = `First Owner ${crypto.randomBytes(3).toString('hex')}`;
const EMAIL = `owner.${crypto.randomBytes(4).toString('hex')}@example.invalid`;
const PASSWORD = `Pw-${crypto.randomBytes(9).toString('base64url')}!`;
const secretsIn = (text) => [PASSWORD, EMAIL, NAME].filter((s) => String(text).includes(s)).length;

async function run() {
  // Let the app create an empty database first (no fixture users: they include a Super Admin).
  const init = spawnSync(process.execPath, ['-e', `const db=require(${JSON.stringify(path.join(REPO, 'db'))});(db.stageMigrationsPromise||Promise.resolve()).then(()=>db.close())`], { cwd: REPO, env: tb.spawnEnv({}), encoding: 'utf8' });
  const before = readDb((h) => h.prepare("SELECT COUNT(*) AS n FROM users WHERE tier = 'super_admin' OR role = 'admin'").get().n);
  check('starting point: an isolated database with no Super Admin', init.status === 0 && before === 0, `init=${init.status} super_admins=${before}`);

  const cliPw = script(['--name', NAME, '--email', EMAIL, '--password', PASSWORD]);
  check('a password on the command line is refused (and not echoed)', cliPw.status !== 0 && /not accepted on the command line/.test(cliPw.stderr) && secretsIn(cliPw.stdout + cliPw.stderr) <= 2 && !(cliPw.stdout + cliPw.stderr).includes(PASSWORD), `exit=${cliPw.status}`);
  const shortPw = script(['--name', NAME, '--email', EMAIL, '--password-stdin'], 'short\n');
  check('a password shorter than 12 characters is refused', shortPw.status !== 0 && /at least 12/.test(shortPw.stderr), `exit=${shortPw.status}`);

  const first = script(['--name', NAME, '--email', EMAIL, '--password-stdin'], `${PASSWORD}\n`);
  const firstOut = first.stdout + first.stderr;
  const row = readDb((h) => h.prepare('SELECT * FROM users WHERE email = ?').get(EMAIL));
  check('creates exactly one Super Admin (role admin, tier super_admin, active, must change password)',
    first.status === 0 && /Super Admin account created/.test(firstOut) && row && row.tier === 'super_admin' && row.role === 'admin' && row.is_active === 1 && row.must_change_password === 1
      && readDb((h) => h.prepare("SELECT COUNT(*) AS n FROM users WHERE tier = 'super_admin'").get().n) === 1,
    `exit=${first.status} out="${firstOut.trim().replace(/\s+/g, ' ').slice(0, 160)}"`);
  check('the password is stored only as a bcrypt hash made with the existing scheme (bcryptjs, cost 10)', row && /^\$2[aby]\$10\$/.test(row.password_hash) && bcrypt.compareSync(PASSWORD, row.password_hash), '');
  check('the script output contains neither the name, the email nor the password', secretsIn(firstOut) === 0, '');
  const auditRows = readDb((h) => h.prepare("SELECT * FROM audit_logs WHERE action = 'first_super_admin_created'").all());
  check('one audit row is written, naming the new user id only (no name, email or password)', auditRows.length === 1 && auditRows[0].entity_id === String(row.id) && secretsIn(auditRows[0].details || '') === 0, auditRows[0] && auditRows[0].details);

  const usersBefore = readDb((h) => h.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  const second = script(['--name', 'Someone Else', '--email', 'second.owner@example.invalid', '--password-stdin'], `${PASSWORD}\n`);
  const afterSecond = readDb((h) => h.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  check('a second run is refused while a Super Admin exists (nothing changed)', second.status !== 0 && /already exists/.test(second.stderr) && afterSecond === usersBefore && !readDb((h) => h.prepare("SELECT 1 FROM users WHERE email = 'second.owner@example.invalid'").get()), `exit=${second.status}`);
  const dupEmail = script(['--name', NAME, '--email', EMAIL, '--password-stdin', '--allow-additional-super-admin'], `${PASSWORD}\n`);
  check('with the explicit flag, a duplicate email is still refused', dupEmail.status !== 0 && /already exists/.test(dupEmail.stderr), `exit=${dupEmail.status}`);
  const extra = script(['--name', 'Second Owner', '--email', 'second.owner@example.invalid', '--password-stdin', '--allow-additional-super-admin'], `${PASSWORD}-2\n`);
  check('with --allow-additional-super-admin a second Super Admin can be created on purpose', extra.status === 0 && readDb((h) => h.prepare("SELECT COUNT(*) AS n FROM users WHERE tier = 'super_admin'").get().n) === 2, `exit=${extra.status}`);

  // Sign in through the existing login route (test only; login code unchanged).
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  let body = null; try { body = await login.json(); } catch (_) {}
  const wrong = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: `${PASSWORD}x` }) });
  check('the new account signs in through the existing login route and is told to change its password', login.status === 200 && body && body.must_change_password === true && body.user && body.user.tier === 'super_admin' && wrong.status === 401, `login=${login.status} must_change=${body && body.must_change_password} wrong=${wrong.status}`);
  const logs = server.logs.join('');
  await tb.stopChild(server.child); server = null;

  const dbBytes = [DB_FILE, `${DB_FILE}-wal`].filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f).toString('latin1')).join('');
  const allAudit = readDb((h) => h.prepare('SELECT details FROM audit_logs').all().map((r) => r.details || '').join('\n'));
  check('the password never appears in any script output, any audit row, or the database files', ![first, second, dupEmail, extra, cliPw, shortPw].some((r) => (r.stdout + r.stderr).includes(PASSWORD)) && !allAudit.includes(PASSWORD) && !dbBytes.includes(PASSWORD), '');
  check('the password does not appear in the server log (log captured and non-empty)', logs.length > 0 && !logs.includes(PASSWORD), `log bytes=${logs.length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
