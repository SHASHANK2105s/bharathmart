'use strict';
// Run: node scripts/production-preview.js  (TEST ONLY; never against the live DB)
// Production / Project Team panel preview for manual testing: isolated throw-away DB, fictional data, port 5072.
// Same seed as test/production-panel-v2-browser.test.js (test/_production-seed.js). Nothing is e-mailed (SMTP/WhatsApp
// blanked). Ctrl+C stops it and the temp folder is removed.
const REPO = require('path').join(__dirname, '..');
const tb = require(`${REPO}/test/_bootstrap`);
tb.setup({ name: 'production-preview', isolate: true });
const bcrypt = require(`${REPO}/node_modules/bcryptjs`);
const jwt = require(`${REPO}/node_modules/jsonwebtoken`);
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require(`${REPO}/middleware/auth`);
const { seedProduction } = require(`${REPO}/test/_production-seed`);
const PORT = Number(process.env.PREVIEW_PORT || 5072);
const PASS = 'PrdPreview@2026';
let server;
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function apiAs(uid, method, route, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) console.log('seed warning', method, route, res.status, JSON.stringify(j).slice(0, 200));
  return { status: res.status, body: j };
}
apiAs.raw = async (uid, method, route, form) => {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  if (res.status >= 400) console.log('seed warning', method, route, res.status, (await res.text()).slice(0, 200));
  return { status: res.status };
};
async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const hash = bcrypt.hashSync(PASS, 10);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const setLogin = (id, email) => db.prepare(`UPDATE users SET email = ?, password_hash = ?, must_change_password = 0, is_active = 1${cols.includes('mfa_required') ? ', mfa_required = 0' : ''} WHERE id = ?`).run(email, hash, id);
  setLogin(users.admin, 'sa.preview@technopac.test'); setLogin(users.production, 'production.preview@technopac.test'); setLogin(users.accounts, 'accounts.preview@technopac.test');
  // The main production user also approves (A) and exports (X), so every screen and button can be tried.
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'E', 'A', 'X'], production_release: ['V', 'A'] }), users.production);
  tb.findFreePort = async () => PORT; // fixed preview port
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  await seedProduction({ db, users, REPO, apiAs, hash, log: (...a) => console.log('seed note', ...a) });
  if (cols.includes('mfa_required')) db.prepare("UPDATE users SET mfa_required = 0 WHERE email LIKE '%.preview@technopac.test'").run();
  const li = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'production.preview@technopac.test', password: PASS }) });
  console.log(`login check: ${li.status}`);
  console.log(`PREVIEW READY ${server.baseUrl.replace('127.0.0.1', 'localhost')}/production (Ctrl+C to stop)`);
  setInterval(() => {}, 1 << 30);
}
run().catch((e) => { console.error(e); process.exit(1); });
