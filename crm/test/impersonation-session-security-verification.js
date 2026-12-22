'use strict';

/**
 * "View as user" (impersonation) session security, isolated database and server, real login route.
 * Covers: session expiry, impersonation start / exit, role enforcement while viewing as another user, and
 * authentication. The original administrator's session is restored on exit with its ORIGINAL expiry, issue time
 * and MFA state - never a fresh 7-day Super Admin session - and exit is refused (sign in again) when that session
 * has ended, the administrator's password changed, or the account is no longer an active Super Admin.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'impersonation-session-security', isolate: true });
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const { db, users, password } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const MFA_CODE = '246810'; // test-only code for the isolated server; not a credential

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const nowSec = () => Math.floor(Date.now() / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  const c = raw.find((x) => /^tp_token=/.test(x || ''));
  if (!c) return { token: undefined, header: '' };
  return { token: decodeURIComponent(c.split(';')[0].slice('tp_token='.length)), header: c };
}
async function call(method, route, token, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method, headers: { 'content-type': 'application/json', ...(token ? { Cookie: `tp_token=${encodeURIComponent(token)}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; }
  const ck = cookieFrom(res);
  return { status: res.status, body: data, token: ck.token, setCookie: ck.header };
}
async function login(email, extra = {}) {
  const r = await call('POST', '/auth/login', null, { email, password, ...extra });
  if (r.status !== 200 || !r.token) throw new Error(`login ${email} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.token;
}
const claims = (t) => jwt.decode(t) || {};
const maxAgeOf = (h) => { const m = /Max-Age=(\d+)/i.exec(h || ''); return m ? Number(m[1]) : null; };
const emailOf = (id) => db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;

async function run() {
  const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA;
  const sa2 = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Second Owner', 'second.owner@technopac.test', ?, 'admin', 'super_admin', 'all_india', 1, 0, ?)`).run(bcrypt.hashSync(password, 10), Date.now()).lastInsertRowid;
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', MFA_VERIFICATION_CODE: MFA_CODE } });

  // ---------------- authentication basics
  const noCookie = await call('GET', '/auth/me', null);
  const t0 = await login(emailOf(SA));
  const tampered = t0.slice(0, -3) + (t0.slice(-3) === 'AAA' ? 'BBB' : 'AAA');
  const bad = await call('GET', '/auth/me', tampered);
  const expired = jwt.sign({ id: SA, role: 'admin', tier: 'super_admin', exp: nowSec() - 10 }, SECRET);
  const exp = await call('GET', '/auth/me', expired);
  check('authentication: no cookie, a tampered token and an expired token are all refused (401)', noCookie.status === 401 && bad.status === 401 && exp.status === 401, `${noCookie.status} ${bad.status} ${exp.status}`);
  const c0 = claims(t0);
  // Sign-in security (3 Nov 2026): a session lasts at most the policy's absolute_hours (default 12 h), no longer 7 days.
  check('session expiry: a Super Admin (privileged) session lasts the privileged maximum session time (8 hours by default, 5 Dec 2026)', Math.abs((c0.exp - c0.iat) - 8 * 3600) <= 2, `${c0.exp - c0.iat}s`);

  // ---------------- who may start "view as"
  const tBh = await login(emailOf(BH));
  const bhImp = await call('POST', `/auth/users/${SE}/impersonate`, tBh);
  const adminImp = await call('POST', `/auth/users/${sa2}/impersonate`, t0);
  const noImpExit = await call('POST', '/auth/exit-impersonation', t0);
  check('role enforcement: only a Super Admin may view as a user; never another admin; exit without viewing is refused',
    bhImp.status === 403 && adminImp.status === 400 && noImpExit.status === 400, `${bhImp.status} ${adminImp.status} ${noImpExit.status}`);

  // ---------------- start: short, bounded by the admin's own session
  const imp = await call('POST', `/auth/users/${SE}/impersonate`, t0);
  const c1 = claims(imp.token);
  check('start: the view-as session lasts at most 1 hour and never beyond the administrator\'s own session',
    imp.status === 200 && c1.impersonated_by === SA && c1.id === SE && c1.exp <= nowSec() + 3600 + 2 && c1.exp <= c0.exp && c1.admin_session_exp === c0.exp
      && maxAgeOf(imp.setCookie) !== null && maxAgeOf(imp.setCookie) <= 3600 + 2,
    `${imp.status} ttl=${c1.exp - nowSec()} cookieMaxAge=${maxAgeOf(imp.setCookie)}`);
  check('start: the response does not hand out the administrator session details', imp.body && imp.body.user && imp.body.user.admin_session_exp === undefined && imp.body.user.admin_mfa_verified === undefined, JSON.stringify(imp.body && imp.body.user).slice(0, 120));
  const auditStart = db.prepare("SELECT * FROM audit_logs WHERE action = 'impersonation_started' ORDER BY id DESC LIMIT 1").get();
  check('start: audited with the administrator as actor', auditStart && Number(auditStart.actor_id) === SA && auditStart.entity_id === String(SE), `${auditStart && auditStart.actor_id}`);

  // ---------------- role enforcement while viewing as a Sales Engineer
  const me = await call('GET', '/auth/me', imp.token);
  const ov = await call('GET', '/admin/overview', imp.token);
  const ul = await call('GET', '/auth/users', imp.token);
  const nested = await call('POST', `/auth/users/${BH}/impersonate`, imp.token);
  const matrix = await call('PUT', '/settings/rbac-matrix', imp.token, { matrix: { sales_engineer: { dealer_management: ['V', 'C', 'E', 'X'] } } });
  check('role enforcement: while viewing as a Sales Engineer the session has only Sales Engineer rights (Super Admin pages, user list, matrix and nested view-as refused)',
    me.status === 200 && Number((me.body.user || me.body).id) === SE && ov.status === 403 && ul.status === 403 && nested.status === 403 && matrix.status === 403,
    `${me.status} ${ov.status} ${ul.status} ${nested.status} ${matrix.status} ${JSON.stringify(matrix.body).slice(0, 160)}`);

  // ---------------- exit: original session restored, not extended
  await sleep(1100);
  const ex = await call('POST', '/auth/exit-impersonation', imp.token);
  const c2 = claims(ex.token);
  const back = await call('GET', '/admin/overview', ex.token);
  check('exit: the administrator\'s original session comes back with its original expiry and issue time (no fresh 7 days)',
    ex.status === 200 && c2.id === SA && c2.tier === 'super_admin' && c2.exp === c0.exp && c2.iat === c0.iat && c2.impersonated_by === undefined && back.status === 200,
    `${ex.status} exp=${c2.exp} orig=${c0.exp} iat=${c2.iat}/${c0.iat} back=${back.status}`);
  check('exit: the cookie lifetime matches the time left on the original session', Math.abs(maxAgeOf(ex.setCookie) - (c0.exp - nowSec())) <= 3, `${maxAgeOf(ex.setCookie)} vs ${c0.exp - nowSec()}`);
  const auditEnd = db.prepare("SELECT * FROM audit_logs WHERE action = 'impersonation_ended' ORDER BY id DESC LIMIT 1").get();
  check('exit: audited', auditEnd && Number(auditEnd.actor_id) === SA, `${auditEnd && auditEnd.actor_id}`);
  const imp2 = await call('POST', `/auth/users/${SE}/impersonate`, ex.token);
  const ex2 = await call('POST', '/auth/exit-impersonation', imp2.token);
  check('repeating view-as and exit never extends the Super Admin session', imp2.status === 200 && ex2.status === 200 && claims(ex2.token).exp === c0.exp, `${claims(ex2.token).exp} vs ${c0.exp}`);

  // ---------------- expiry of the original session
  const shortAdmin = jwt.sign({ id: SA, name: 'Admin', role: 'admin', tier: 'super_admin', access_scope: 'all_india', exp: nowSec() + 3 }, SECRET);
  const impShort = await call('POST', `/auth/users/${SE}/impersonate`, shortAdmin);
  const cs = claims(impShort.token);
  check('session expiry: a view-as session started near the end of the admin session ends with it', impShort.status === 200 && cs.exp <= nowSec() + 3, `${impShort.status} ttl=${cs.exp - nowSec()}`);
  await sleep(4200);
  const afterExpMe = await call('GET', '/auth/me', impShort.token);
  const afterExpExit = await call('POST', '/auth/exit-impersonation', impShort.token);
  check('session expiry: once it has ended, both the view-as session and exit are refused (401, sign in again)', afterExpMe.status === 401 && afterExpExit.status === 401, `${afterExpMe.status} ${afterExpExit.status}`);
  const stale = jwt.sign({ id: SE, role: 'staff', tier: 'sales_engineer', impersonated_by: SA, admin_session_exp: nowSec() - 5, admin_session_iat: nowSec() - 100, exp: nowSec() + 600 }, SECRET);
  const staleExit = await call('POST', '/auth/exit-impersonation', stale);
  check('session expiry: exit is refused when the recorded admin session has ended, and the cookie is cleared',
    staleExit.status === 401 && staleExit.body.code === 'ADMIN_SESSION_ENDED' && /tp_token=;|Expires=Thu, 01 Jan 1970/i.test(staleExit.setCookie), `${staleExit.status} ${staleExit.body && staleExit.body.code}`);
  const legacy = jwt.sign({ id: SE, role: 'staff', tier: 'sales_engineer', impersonated_by: SA }, SECRET, { expiresIn: '7d' });
  const legacyExit = await call('POST', '/auth/exit-impersonation', legacy);
  check('a view-as token issued before this fix cannot be exchanged for a Super Admin session (401)', legacyExit.status === 401 && !legacyExit.token, `${legacyExit.status}`);

  // ---------------- administrator password changed / role removed / deactivated
  const t2a = await login(emailOf(sa2));
  const impP = await call('POST', `/auth/users/${SE}/impersonate`, t2a);
  await sleep(1100);
  db.prepare('UPDATE users SET password_changed_at = ? WHERE id = ?').run(Date.now(), sa2);
  const pMe = await call('GET', '/auth/me', impP.token);
  const pExit = await call('POST', '/auth/exit-impersonation', impP.token);
  check('a password change of the administrator ends the view-as session and refuses exit (401)', impP.status === 200 && pMe.status === 401 && pExit.status === 401, `${impP.status} ${pMe.status} ${pExit.status}`);

  await sleep(1100);
  const t2b = await login(emailOf(sa2));
  const impR = await call('POST', `/auth/users/${SE}/impersonate`, t2b);
  db.prepare("UPDATE users SET tier = 'branch_head', role = 'staff' WHERE id = ?").run(sa2);
  const rMe = await call('GET', '/auth/me', impR.token);
  const rExit = await call('POST', '/auth/exit-impersonation', impR.token);
  check('an administrator who loses Super Admin rights cannot continue viewing or exit into a Super Admin session',
    impR.status === 200 && [401, 403].includes(rMe.status) && [401, 403].includes(rExit.status) && !(rExit.token && claims(rExit.token).tier === 'super_admin'),
    `${impR.status} ${rMe.status} ${rExit.status}`);
  db.prepare("UPDATE users SET tier = 'super_admin', role = 'admin' WHERE id = ?").run(sa2);

  const t2c = await login(emailOf(sa2));
  const impD = await call('POST', `/auth/users/${SE}/impersonate`, t2c);
  db.prepare("UPDATE users SET is_active = 0, account_status = 'deactivated' WHERE id = ?").run(sa2);
  const dMe = await call('GET', '/auth/me', impD.token);
  const dExit = await call('POST', '/auth/exit-impersonation', impD.token);
  check('a deactivated administrator\'s view-as session and exit are refused', impD.status === 200 && dMe.status === 403 && [401, 403].includes(dExit.status), `${impD.status} ${dMe.status} ${dExit.status}`);
  db.prepare("UPDATE users SET is_active = 1, account_status = 'active' WHERE id = ?").run(sa2);

  // ---------------- MFA state preserved
  db.prepare('UPDATE users SET mfa_required = 1 WHERE id = ?').run(SA);
  const noCode = await call('POST', '/auth/login', null, { email: emailOf(SA), password });
  const tm = await login(emailOf(SA), { mfa_code: MFA_CODE });
  const impM = await call('POST', `/auth/users/${SE}/impersonate`, tm);
  const exM = await call('POST', '/auth/exit-impersonation', impM.token);
  const afterM = await call('GET', '/admin/overview', exM.token);
  check('MFA: an MFA-required administrator keeps the verified state after exit (no lock-out, no MFA bypass)',
    noCode.status === 403 && impM.status === 200 && exM.status === 200 && claims(exM.token).mfa_verified === true && afterM.status === 200,
    `${noCode.status} ${impM.status} ${exM.status} ${afterM.status}`);
  const unverified = jwt.sign({ id: SA, name: 'Admin', role: 'admin', tier: 'super_admin', access_scope: 'all_india' }, SECRET, { expiresIn: '1h' });
  const uImp = await call('POST', `/auth/users/${SE}/impersonate`, unverified);
  check('MFA: a session without MFA verification cannot start viewing as a user', uImp.status === 403, `${uImp.status}`);
  db.prepare('UPDATE users SET mfa_required = 0 WHERE id = ?').run(SA);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
