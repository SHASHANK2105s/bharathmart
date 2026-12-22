'use strict';

/**
 * Send Feedback -> digital marketing (1 Dec 2026, owner). Isolated DB / server.
 *   1. A Sales Engineer sends feedback; every active marketer (manager + executive) gets a bell notice.
 *   2. The marketer sees it; the salesman sees only his own.
 *   3. A salesman cannot answer feedback; the marketer replies and marks it done, and the sender is told.
 *   4. Empty feedback is refused.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'staff-feedback', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ?').all(uid, type);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  db.prepare("UPDATE users SET is_active = 0 WHERE tier IN ('marketing_manager', 'sub_marketer')").run();
  const mk = (name, tier) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(name, `${tier}@sfb.test`, tier, now).lastInsertRowid;
  const MGR = mk('Marketing Manager', 'marketing_manager'); const EXEC = mk('Marketing Exec', 'sub_marketer');
  const SE = users.rajesh; const OTHER = users.priya || users.arjun;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const r = await api('POST', '/staff-feedback', { topic: 'customer', message: 'Customers in Hubballi ask for a Kannada brochure', rating: 4 }, SE);
  check('1 the salesman sends feedback', r.status === 201 && r.body.sent_to === 2, JSON.stringify(r.body));
  check('1b both marketers get a bell notice', bells(MGR, 'staff_feedback').length === 1 && bells(EXEC, 'staff_feedback').length === 1);
  const list = await api('GET', '/staff-feedback', null, MGR);
  const item = (list.body.items || [])[0] || {};
  check('2 the marketer sees it with topic, rating and sender', list.status === 200 && item.topic_label === 'What customers say' && item.rating === 4 && item.user_name, JSON.stringify(item).slice(0, 160));
  if (OTHER) { const o = await api('GET', '/staff-feedback', null, OTHER); check('2b another salesman does not see it', o.status === 200 && !(o.body.items || []).length); }
  const deny = await api('PATCH', `/staff-feedback/${item.id}`, { status: 'done' }, SE);
  check('3 a salesman cannot answer feedback', deny.status === 403, `${deny.status}`);
  const done = await api('PATCH', `/staff-feedback/${item.id}`, { status: 'done', reply: 'Kannada brochure is being printed' }, MGR);
  check('3b the marketer replies and marks it done; the sender is told', done.status === 200 && done.body.item.status === 'done' && bells(SE, 'staff_feedback_reply').some((n) => /Kannada brochure/.test(n.message)));
  const empty = await api('POST', '/staff-feedback', { topic: 'other', message: ' ' }, SE);
  check('4 empty feedback is refused', empty.status === 400);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
