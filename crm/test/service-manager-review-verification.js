'use strict';

/**
 * Service Manager review (24 Nov 2026), isolated DB / server.
 * An unassigned ticket shows how long it waited (late once past the response time) instead of "No SLA"; the engineer
 * list in the ticket shows each engineer's open tickets and whether they are free; the Super Admin can use the desk.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'service-manager-review', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const mgr = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('Svc Manager', 'svcmgr@technopac.test', 'x', 'staff', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
  const ins = db.prepare("INSERT INTO service_complaints (id, name, company, phone, state, city, product, complaint, logged_by, status, priority, owner_id, created_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Filling Machine','Not sealing',?,?,?,?,?)");
  ins.run('SC-SM-OLD', 'Old Co', 'Old Co', '9811100001', users.admin, 'new', 'urgent', null, now - 3 * 86400000);   // waited 3 days
  ins.run('SC-SM-NEW', 'New Co', 'New Co', '9811100002', users.admin, 'new', 'normal', null, now - 600000);         // 10 minutes
  ins.run('SC-SM-A1', 'Busy Co', 'Busy Co', '9811100003', users.admin, 'assigned', 'normal', users.serviceKA, now - 86400000);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const d = (await api('GET', '/service-panel/desk?queue=new&per_page=50', mgr)).body || {};
  const row = (id) => (d.items || []).find((r) => r.id === id) || {};
  check('an unassigned ticket that waited 3 days is "waiting, past the response time" (not "No SLA")', row('SC-SM-OLD').sla === 'waiting_late', JSON.stringify({ sla: row('SC-SM-OLD').sla, q: d.queue }));
  check('a ticket logged 10 minutes ago is "waiting for an engineer"', row('SC-SM-NEW').sla === 'waiting', row('SC-SM-NEW').sla);
  const t = (await api('GET', '/service-panel/tickets/SC-SM-OLD', mgr)).body || {};
  const eng = (t.engineers || []).find((e) => Number(e.id) === Number(users.serviceKA)) || {};
  check('the engineer list shows each engineer\'s open tickets (was never shown)', eng.open === 1, JSON.stringify(t.engineers));
  check('the engineer list says whether each engineer is free now', typeof eng.available === 'boolean');
  const sa = await api('GET', '/service-panel/desk?queue=new', users.admin);
  check('the Super Admin can open the Service Desk', sa.status === 200 && (sa.body.items || []).some((r) => r.id === 'SC-SM-OLD'), String(sa.status));
  const se = await api('GET', '/service-panel/desk', users.rajesh);
  check('a salesman cannot open the Service Desk', se.status === 403, String(se.status));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
