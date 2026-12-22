'use strict';

/**
 * Help & Support -> IT executive (1 Dec 2026, owner: "the help and support option must reach the IT executive").
 * Isolated DB / server:
 *   1. A Sales Engineer's request is saved and rings the bell of every active IT Administrator (crm_admin).
 *   2. The IT Administrator sees it in the list and can set the status with a reply.
 *   3. The reporter gets a bell notice with the reply.
 *   4. A Sales Engineer cannot change a request's status.
 *   5. With no active IT Administrator, the Super Admin gets the request.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'help-support', isolate: true });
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
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ? ORDER BY id DESC').all(uid, type);

async function run() {
  const now = Date.now();
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'crm_admin'").run();
  const IT = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('IT Executive', 'it.exec@technopac.test', 'x', 'staff', 'crm_admin', 'all_india', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(now).lastInsertRowid;
  const SE = users.rajesh;
  const SA = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get().id;
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  let r = await api('POST', '/pilot-feedback', { title: 'Quotation PDF does not open', description: 'Clicking Download shows a blank page', type: 'bug', severity: 'high', module: 'quotations' }, SE);
  const id = r.body && r.body.feedback && r.body.feedback.id;
  check('1 a Sales Engineer\'s help request is saved and says it went to the IT team', r.status === 201 && id && /IT team/.test(r.body.message), `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  const b = bells(IT, 'support_request');
  check('1b the IT executive gets a bell notice with the problem', b.length === 1 && /Help request/.test(b[0].title) && /Quotation PDF/.test(b[0].message), JSON.stringify(b[0] || {}).slice(0, 200));
  const list = await api('GET', '/pilot-feedback', null, IT);
  check('2 the IT executive sees the request in the list', list.status === 200 && Array.isArray(list.body) && list.body.some((t) => t.id === id), `${list.status}`);
  const upd = await api('PATCH', `/pilot-feedback/${id}/status`, { status: 'resolved', resolution_notes: 'Fixed the PDF template, please try again' }, IT);
  check('2b the IT executive sets it resolved with a reply', upd.status === 200 && upd.body.feedback.status === 'resolved', `${upd.status} ${JSON.stringify(upd.body).slice(0, 150)}`);
  const rb = bells(SE, 'support_request_update');
  check('3 the reporter gets a bell notice with the IT reply', rb.length === 1 && /resolved/.test(rb[0].title) && /Fixed the PDF/.test(rb[0].message), JSON.stringify(rb[0] || {}).slice(0, 200));
  const deny = await api('PATCH', `/pilot-feedback/${id}/status`, { status: 'closed' }, SE);
  check('4 a Sales Engineer cannot change a request\'s status', deny.status === 403, `${deny.status}`);

  db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(IT);
  r = await api('POST', '/pilot-feedback', { title: 'Cannot log in on phone', description: 'OTP not coming', type: 'bug', severity: 'medium', module: 'other' }, SE);
  check('5 with no active IT executive, the Super Admin gets the request', r.status === 201 && r.body.sent_to >= 1 && bells(SA, 'support_request').some((n) => /Cannot log in/.test(n.message)), `${r.status} sent_to ${r.body && r.body.sent_to}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
