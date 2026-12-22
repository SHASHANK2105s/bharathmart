'use strict';

/**
 * One-time setup: creates the first Super Admin account in an empty production database.
 *
 *   node scripts/create-first-super-admin.js --name "<full name>" --email <email>
 *       -> asks for the password twice (hidden)
 *   ... --password-stdin       read the password from standard input instead (first line)
 *   ... --allow-additional-super-admin   create one even though a Super Admin already exists
 *
 * Name, email and password are never written to a file, printed or logged. There is deliberately
 * no --password flag: a password on the command line ends up in shell history and process lists.
 * Uses the app's existing password scheme (bcryptjs, cost 10) and its audit helper; the account
 * must change its password at first sign-in (must_change_password = 1). Login code is untouched.
 */

const readline = require('readline');

const MIN_PASSWORD = 12; // same minimum the change-password route enforces

function parseArgs(argv) {
  const out = { name: null, email: null, passwordStdin: false, allowAdditional: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--password-stdin') out.passwordStdin = true;
    else if (a === '--allow-additional-super-admin') out.allowAdditional = true;
    else if (a === '--name' || a === '--email') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      out[a.slice(2)] = v; i++;
    } else if (a.startsWith('--password')) {
      throw new Error('Passwords are not accepted on the command line; use the prompt or --password-stdin');
    } else throw new Error(`Unknown option: ${a}`);
  }
  return out;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(question); };
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

function readStdinLine() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => resolve(data.split(/\r?\n/)[0]));
    process.stdin.on('error', reject);
  });
}

async function collect(args) {
  const interactive = process.stdin.isTTY;
  let { name, email } = args;
  if (!name && interactive) name = await ask('Full name: ');
  if (!email && interactive) email = await ask('Email: ');
  let password;
  if (args.passwordStdin) password = await readStdinLine();
  else if (interactive) {
    password = await ask('Password (hidden): ', { hidden: true });
    const again = await ask('Repeat password: ', { hidden: true });
    if (password !== again) throw new Error('The two passwords do not match');
  } else throw new Error('No terminal for the password prompt; pass --password-stdin and pipe the password in');
  name = String(name || '').trim();
  email = String(email || '').trim().toLowerCase();
  if (!name || name.length > 100) throw new Error('A name (up to 100 characters) is required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid email address is required');
  if (!password || password.length < MIN_PASSWORD) throw new Error(`The password must contain at least ${MIN_PASSWORD} characters`);
  return { name, email, password };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const input = await collect(args);

  const bcrypt = require('bcryptjs');
  const db = require('../db');
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const { audit } = require('../routes/audit-log');
  try {
    const existing = db.prepare("SELECT COUNT(*) AS n FROM users WHERE tier = 'super_admin' OR role = 'admin'").get().n;
    if (existing > 0 && !args.allowAdditional) {
      throw new Error(`A Super Admin already exists (${existing}). Nothing was changed. Use --allow-additional-super-admin only if another one is really needed.`);
    }
    if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(input.email)) {
      throw new Error('An account with that email already exists. Nothing was changed.');
    }
    const id = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, tier, access_scope, account_status, is_active, must_change_password, created_at)
        VALUES (?, ?, ?, 'admin', 'super_admin', 'all_india', 'active', 1, 1, ?)
      `).run(input.name, input.email, bcrypt.hashSync(input.password, 10), Date.now());
      audit(null, 'first_super_admin_created', 'user', info.lastInsertRowid, {
        via: 'scripts/create-first-super-admin.js', additional: existing > 0, must_change_password: true,
      });
      return info.lastInsertRowid;
    })();
    console.log(`[Setup] Super Admin account created (user id ${id}). Sign in with the email you entered; the first sign-in asks for a new password.`);
  } finally {
    try { db.close(); } catch (_) {}
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(`[Setup] ${e.message}`); process.exit(1); });
}

module.exports = { parseArgs };
