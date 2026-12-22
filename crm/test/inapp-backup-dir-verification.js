'use strict';

/**
 * DEP-3 part 2: the in-app Super Admin backup (POST /api/export/backup) writes to BACKUP_DIR when it
 * is set, says in the response where the file went, and the list/download endpoints use the same
 * folder. Who may use it is unchanged (Super Admin only). The repo's own db/backups is untouched.
 */

const fs = require('fs');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'inapp-backup-dir', isolate: true });
const BACKUPS = path.join(process.env.TEST_TEMP_ROOT, 'volume', 'daily-backups');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');

const REPO_BACKUPS = path.join(__dirname, '..', 'db', 'backups');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: method === 'POST' ? '{}' : undefined });
  const buf = Buffer.from(await res.arrayBuffer());
  let body = null; try { body = JSON.parse(buf.toString('utf8')); } catch (_) {}
  return { status: res.status, body, buf };
}
const listing = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => `${f}|${fs.statSync(path.join(dir, f)).size}`).sort().join('\n') : '(none)');

async function run() {
  const repoBefore = listing(REPO_BACKUPS);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', BACKUP_DIR: BACKUPS } });

  const made = await call('POST', '/api/export/backup', users.admin);
  const where = made.body && made.body.location;
  check('Super Admin backup returns 201 and says where the file went (BACKUP_DIR)',
    made.status === 201 && made.body.ok === true && made.body.folder === path.resolve(BACKUPS) && where === path.join(path.resolve(BACKUPS), made.body.file) && made.body.backup_dir_configured === true,
    JSON.stringify(made.body));
  check('the file exists in BACKUP_DIR and is a valid SQLite database (SQLite backup API)', (() => {
    if (!where || !fs.existsSync(where)) return false;
    const h = new Database(where, { readonly: true }); const ok = h.pragma('integrity_check', { simple: true }) === 'ok' && h.prepare('SELECT COUNT(*) n FROM users').get().n > 0; h.close(); return ok;
  })(), where);
  const list = await call('GET', '/api/export/backups', users.admin);
  check('the backups list reads the same folder', list.status === 200 && Array.isArray(list.body) && list.body.some((f) => f.file === made.body.file), `status=${list.status}`);
  const dl = await call('GET', `/api/export/backups/${made.body.file}/download`, users.admin);
  check('the download returns the same bytes', dl.status === 200 && dl.buf.equals(fs.readFileSync(where)), `status=${dl.status}`);

  const refused = [];
  for (const key of ['bhKA', 'shKA', 'accounts', 'salesDirector', 'rajesh']) refused.push([key, (await call('POST', '/api/export/backup', users[key])).status]);
  const listNo = await call('GET', '/api/export/backups', users.accounts);
  check('who may use it is unchanged: every non-Super-Admin role is refused (403)', refused.every(([, s]) => s === 403) && listNo.status === 403, JSON.stringify(refused));
  // (-wal/-shm side files appear because this test opened the copy to check it.)
  const copies = fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.sqlite') || f.endsWith('.db'));
  check('only one backup file exists in BACKUP_DIR (the refused calls wrote nothing)', copies.length === 1, JSON.stringify(fs.readdirSync(BACKUPS)));
  check("the repository's own db/backups folder is unchanged", listing(REPO_BACKUPS) === repoBefore, '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
