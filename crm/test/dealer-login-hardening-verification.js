'use strict';

/**
 * Dealer login hardening (isolated DB / server). A dealer login must belong to an active dealership: one linked to a
 * suspended / pending / inactive dealership, or to none, is refused at sign-in; an open session ends on the next
 * request once the dealership is suspended, and works again after it is reactivated. A dealer sees only their own
 * dealership's enquiries (through the dealer portal; the internal enquiry API is refused) and is refused the back-office panels. Real login with a password (no forged tokens).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-login-hardening', isolate: true });
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
let server;
const PW = 'Dealer@12345';

async function login(email) {
  const res = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const m = /tp_token=([^;]+)/.exec(res.headers.get('set-cookie') || '');
  let body = null; try { body = await res.json(); } catch (_) {}
  return { status: res.status, body, cookie: m ? m[1] : null };
}
async function get(route, cookie) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: { Cookie: `tp_token=${cookie}` } });
  let body = null; try { body = await res.json(); } catch (_) {}
  return { status: res.status, body };
}
async function postAs(uid, route, body) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  const t = jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' });
  const res = await fetch(`${server.baseUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${t}` }, body: JSON.stringify(body || {}) });
  let out = null; try { out = await res.json(); } catch (_) {}
  return { status: res.status, body: out };
}

async function run() {
  const now = Date.now(); const hash = bcrypt.hashSync(PW, 10);
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, created_at) VALUES (?, ?, 'dealer', ?, 'Karnataka', ?)");
  D.run('DLR-H-A', 'Alpha Traders', 'active', now); D.run('DLR-H-B', 'Beta Traders', 'active', now); D.run('DLR-H-S', 'Suspended Traders', 'suspended', now); D.run('DLR-H-P', 'Pending Traders', 'pending_approval', now);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?, ?, ?, 'staff', 'dealer', 'self_leads_only', 'Karnataka', 'Karnataka', ?, 1, 0, ?)");
  const A = U.run('Dealer Alpha', 'alpha@dealer.test', hash, 'DLR-H-A', now).lastInsertRowid;
  U.run('Dealer Suspended', 'susp@dealer.test', hash, 'DLR-H-S', now); U.run('Dealer Pending', 'pend@dealer.test', hash, 'DLR-H-P', now); U.run('Dealer Unlinked', 'none@dealer.test', hash, null, now);
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at) VALUES (?, ?, ?, ?, 'Karnataka', 'Bengaluru', 'Karnataka', 'Dealer', 'Pouch Packing Machine', 'new', ?, ?, ?)");
  L.run('ENQ-H1', 'Ravi', 'Alpha customer', '9845500501', users.rajesh, 'DLR-H-A', now); L.run('ENQ-H2', 'Suma', 'Beta customer', '9845500502', users.rajesh, 'DLR-H-B', now); L.run('ENQ-H3', 'Anil', 'Direct customer', '9845500503', users.rajesh, null, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const a = await login('alpha@dealer.test');
  const s = await login('susp@dealer.test'); const p = await login('pend@dealer.test'); const n = await login('none@dealer.test');
  check('sign-in: a dealer of an active dealership signs in', a.status === 200 && !!a.cookie, String(a.status));
  check('sign-in: a suspended or pending dealership is refused (DEALER_INACTIVE), with no session cookie', s.status === 403 && s.body.code === 'DEALER_INACTIVE' && !s.cookie && p.status === 403 && p.body.code === 'DEALER_INACTIVE' && /pending_approval/.test(p.body.error), `${s.status} ${p.status}`);
  check('sign-in: a dealer login with no dealership is refused (DEALER_NOT_LINKED)', n.status === 403 && n.body.code === 'DEALER_NOT_LINKED' && !n.cookie, String(n.status));
  // Spec 2.18 (4 Dec 2026): dealers use /api/dealer-portal only; the internal enquiry API is refused (dealer firewall).
  const leads = await get('/api/leads', a.cookie);
  const portal = await get('/api/dealer-portal/enquiries', a.cookie);
  const ids = ((portal.body && portal.body.rows) || []).map((l) => l.id);
  check("scope: the dealer sees only their own dealership's enquiries (portal); the internal enquiry API is refused", leads.status === 403 && leads.body.code === 'DEALER_SCOPE' && portal.status === 200 && ids.includes('ENQ-H1') && !ids.includes('ENQ-H2') && !ids.includes('ENQ-H3'), `${leads.status} ${JSON.stringify(ids)}`);
  const panels = await Promise.all(['/api/production-panel', '/api/purchase-panel', '/api/accounts-panel', '/api/service-panel/desk', '/api/marketing-panel', '/api/state-head/dashboard'].map((r) => get(r, a.cookie)));
  check('scope: the dealer is refused every back-office panel', panels.every((x) => x.status === 403), panels.map((x) => x.status).join(' '));

  const susp = await postAs(users.admin, '/api/dealers/DLR-H-A/suspend', { reason: 'Payment dispute under review' });
  const after = await get('/api/auth/me', a.cookie);
  check('session: once the dealership is suspended, the open session ends on the next request', susp.status === 200 && after.status === 403 && after.body.code === 'DEALER_INACTIVE', `${susp.status} ${after.status}`);
  const again = await login('alpha@dealer.test');
  const react = await postAs(users.admin, '/api/dealers/DLR-H-A/activate', {});
  const back = await login('alpha@dealer.test');
  check('session: sign-in stays refused while suspended and works again after reactivation', again.status === 403 && react.status === 200 && back.status === 200, `${again.status} ${react.status} ${back.status}`);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, users.rajesh);
  const staff = await login('rajesh@technopac.com');
  check('staff sign-in is unaffected by the dealer rule', staff.status === 200 && !!staff.cookie, String(staff.status));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
