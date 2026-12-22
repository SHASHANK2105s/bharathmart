'use strict';
/**
 * Sign-in security end to end (owner, 3 Nov 2026): routes/auth.js, middleware/auth.js, services/security.js, server.js.
 *   A  server sessions: sign-in creates one, sign-out ends it (the old cookie stops working), idle and absolute limits
 *   B  e-mail security code: required by policy, wrong / reused / too many tries, resend wait, codes stored only hashed
 *   C  trusted browser skips the code; a different browser does not
 *   D  forgot password: same answer for unknown accounts, weak password refused, reset ends every session
 *   E  change password and "sign out everywhere" end the other sessions; the Super Admin ends a user's sessions
 *   F  turning codes on needs the Super Admin's own test code and signs everyone else out
 *   G  security headers, no caching of API answers, cross-site changes blocked, per-IP limit on failed sign-ins
 *   H  "view as" (impersonation) stays tied to the administrator's session
 *   I  outside the test environment a token without a server session is refused
 * Isolated database; codes go to a capture file (test build only); nothing leaves the machine.
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'security-signin', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const PW = tb.TEST_USER_PASSWORD;
const CAPTURE = path.join(process.env.TEST_TEMP_ROOT, 'otp-capture.jsonl');
let server;

/** A tiny browser: keeps its own cookies. */
function browser(name) {
  const jar = {};
  return {
    name, jar,
    cookie: (k) => jar[k],
    set: (k, v) => { if (v === null) delete jar[k]; else jar[k] = v; },
    async call(method, route, body, extraHeaders = {}) {
      const headers = { 'content-type': 'application/json', ...extraHeaders };
      const c = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); if (c) headers.Cookie = c;
      const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
      for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
        const [pair] = sc.split(';'); const i = pair.indexOf('='); const k = pair.slice(0, i); const v = pair.slice(i + 1);
        if (!v || /Expires=Thu, 01 Jan 1970/i.test(sc)) delete jar[k]; else jar[k] = v;
      }
      let data = null; try { data = await res.json(); } catch (_) {}
      return { status: res.status, body: data || {}, headers: res.headers };
    },
  };
}
const lastCode = (purpose, userId) => {
  const lines = fs.existsSync(CAPTURE) ? fs.readFileSync(CAPTURE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const hit = lines.filter((x) => x.purpose === purpose && Number(x.user_id) === Number(userId)).pop();
  return hit && hit.code;
};
const setPolicy = (p) => db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('security_policy', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(p), Date.now());
const sidOf = (b) => { try { return jwt.decode(decodeURIComponent(b.cookie('tp_token'))).sid; } catch (_) { return null; } };

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SA = users.admin; const BH = users.bhKA;
    const email = (id) => db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;
    server = await tb.startTestServer({ env: { OTP_TEST_CAPTURE_FILE: CAPTURE } });

    // ---------------------------------------------------------------- A. sessions
    const a = browser('a');
    let r = await a.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    const sidA = sidOf(a);
    check('A1 policy off: password sign-in works and the token names a server session', r.status === 200 && r.body.user && sidA && db.prepare('SELECT 1 FROM user_sessions WHERE id = ? AND revoked_at IS NULL').get(sidA), JSON.stringify({ s: r.status, e: r.body.error }));
    check('A2 cookie flags: HttpOnly, SameSite=Lax', /HttpOnly/i.test(r.headers.get('set-cookie') || '') && /SameSite=Lax/i.test(r.headers.get('set-cookie') || ''));
    const stolen = a.cookie('tp_token');
    r = await a.call('GET', '/api/auth/me'); check('A3 the session works', r.status === 200 && r.body.session && r.body.session.idle_minutes === 60);
    r = await a.call('POST', '/api/auth/logout', {});
    const thief = browser('thief'); thief.set('tp_token', stolen);
    r = await thief.call('GET', '/api/auth/me');
    check('A4 after sign-out a copied cookie no longer works (SESSION_ENDED)', r.status === 401 && r.body.code === 'SESSION_ENDED', JSON.stringify(r.body));
    await a.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    db.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?').run(Date.now() - 61 * 60000, sidOf(a));
    r = await a.call('GET', '/api/auth/me');
    check('A5 61 minutes without use: signed out (SESSION_IDLE) with the reason', r.status === 401 && r.body.code === 'SESSION_IDLE' && /not used for a while/.test(r.body.error));
    await a.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    db.prepare('UPDATE user_sessions SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, sidOf(a));
    r = await a.call('GET', '/api/auth/me');
    check('A6 past the maximum session time: signed out (SESSION_EXPIRED)', r.status === 401 && r.body.code === 'SESSION_EXPIRED');

    // ---------------------------------------------------------------- B. e-mail code
    setPolicy({ otp_mode: 'all', trusted_device_days: 30, idle_minutes: 60, absolute_hours: 12, alert_emails: true });
    const b = browser('b');
    r = await b.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    const ch = r.body.challenge_id;
    check('B1 policy "everyone": the password gives a code step, not a session', r.status === 200 && r.body.otp_required === true && ch && !b.cookie('tp_token') && /^ra\*+@/.test(r.body.email_hint || ''), JSON.stringify(r.body));
    const code = lastCode('login', SE);
    const row = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(ch);
    check('B2 the code is stored only as a hash (not in the table or the audit log)', code && row.code_hash && row.code_hash !== code && !row.code_hash.includes(code)
      && !db.prepare("SELECT 1 FROM audit_logs WHERE details LIKE ?").get(`%${code}%`));
    const wrong = code === '000000' ? '111111' : '000000';
    r = await b.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch, code: wrong });
    check('B3 a wrong code is refused and says how many tries are left', r.status === 400 && r.body.code === 'CODE_WRONG' && /4 tries left/.test(r.body.error));
    r = await b.call('POST', '/api/auth/login/resend-otp', { challenge_id: ch });
    check('B4 a new code cannot be asked for within 30 seconds', r.status === 429 && r.body.code === 'RESEND_WAIT');
    r = await b.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch, code });
    const sidB = sidOf(b);
    check('B5 the right code signs in; the session is marked as verified by code', r.status === 200 && r.body.user && sidB && db.prepare('SELECT mfa FROM user_sessions WHERE id = ?').get(sidB).mfa === 1);
    const other = browser('other');
    r = await other.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch, code });
    check('B6 a code works only once', r.status === 400 && r.body.code === 'CODE_EXPIRED');
    const c2 = browser('c2');
    r = await c2.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    const ch2 = r.body.challenge_id;
    for (let i = 0; i < 4; i++) await c2.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch2, code: wrong });
    r = await c2.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch2, code: wrong });
    const r2 = await c2.call('POST', '/api/auth/login/verify-otp', { challenge_id: ch2, code: lastCode('login', SE) });
    check('B7 five wrong codes end the challenge; even the right code then fails', r.status === 429 && r.body.code === 'CODE_LOCKED' && r2.status !== 200);
    db.prepare("UPDATE login_challenges SET expires_at = ? WHERE id = (SELECT id FROM login_challenges WHERE purpose = 'login' ORDER BY created_at DESC LIMIT 1)").run(Date.now() - 1);

    // ---------------------------------------------------------------- C. trusted browser
    const t = browser('t');
    r = await t.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    r = await t.call('POST', '/api/auth/login/verify-otp', { challenge_id: r.body.challenge_id, code: lastCode('login', SE), trust_device: true });
    check('C1 "trust this browser" sets a long-lived browser cookie', r.status === 200 && t.cookie('tp_device'));
    await t.call('POST', '/api/auth/logout', {});
    r = await t.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    check('C2 the trusted browser signs in with the password only', r.status === 200 && r.body.user && !r.body.otp_required && t.cookie('tp_token'));
    const u = browser('u'); u.set('tp_device', t.cookie('tp_device').replace(/.$/, (x) => (x === 'a' ? 'b' : 'a')));
    r = await u.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    check('C3 a forged / other browser still needs the code', r.status === 200 && r.body.otp_required === true);
    db.prepare("UPDATE login_challenges SET used_at = ? WHERE used_at IS NULL").run(Date.now());

    // ---------------------------------------------------------------- D. forgot password
    const f = browser('f');
    const unknown = await f.call('POST', '/api/auth/forgot-password', { email: 'nobody@nowhere.test' });
    const known = await f.call('POST', '/api/auth/forgot-password', { email: email(BH) });
    check('D1 the same answer for an unknown and a known account (no account discovery)', unknown.status === 200 && known.status === 200 && unknown.body.message === known.body.message && unknown.body.challenge_id && known.body.challenge_id);
    const bhSess = browser('bh');
    // BH signs in on another browser first (code step) to prove the reset ends it.
    r = await bhSess.call('POST', '/api/auth/login', { email: email(BH), password: PW });
    r = await bhSess.call('POST', '/api/auth/login/verify-otp', { challenge_id: r.body.challenge_id, code: lastCode('login', BH) });
    const resetCode = db.prepare("SELECT 1 FROM login_challenges WHERE id = ? AND purpose = 'reset'").get(known.body.challenge_id) && (() => {
      const lines = fs.readFileSync(CAPTURE, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.purpose === 'reset' && Number(x.user_id) === Number(BH)); return lines.pop().code; })();
    r = await f.call('POST', '/api/auth/reset-password', { challenge_id: known.body.challenge_id, code: resetCode, new_password: 'short1' });
    check('D2 a weak new password is refused', r.status === 400 && r.body.code === 'WEAK_PASSWORD');
    r = await f.call('POST', '/api/auth/reset-password', { challenge_id: unknown.body.challenge_id, code: '123456', new_password: 'ResetPass2026x' });
    check('D3 the decoy challenge of an unknown account resets nothing', r.status === 400);
    const resetOk = await f.call('POST', '/api/auth/reset-password', { challenge_id: known.body.challenge_id, code: resetCode, new_password: 'ResetPass2026x' });
    const bhMe = await bhSess.call('GET', '/api/auth/me');
    check('D4 the reset works and every session of that user ends', resetOk.status === 200 && bhMe.status === 401, JSON.stringify({ reset: resetOk.status, e: resetOk.body.error, me: bhMe.status }));
    setPolicy({ otp_mode: 'off', trusted_device_days: 30, idle_minutes: 60, absolute_hours: 12, alert_emails: true });
    const oldPw = await f.call('POST', '/api/auth/login', { email: email(BH), password: PW });
    const newPw = await f.call('POST', '/api/auth/login', { email: email(BH), password: 'ResetPass2026x' });
    check('D5 the old password no longer works; the new one does', oldPw.status === 401 && newPw.status === 200);
    check('D6 the reset is in the audit log', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'password_reset' AND actor_id = ?").get(BH));

    // ---------------------------------------------------------------- E. other sessions end
    const p1 = browser('p1'); const p2 = browser('p2');
    await p1.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    await p2.call('POST', '/api/auth/login', { email: email(SE), password: PW });
    r = await p1.call('POST', '/api/auth/change-password', { current_password: PW, new_password: 'ChangedPass2026' });
    const p1me = await p1.call('GET', '/api/auth/me'); const p2me = await p2.call('GET', '/api/auth/me');
    check('E1 change password: this browser stays signed in, the other one is signed out', r.status === 200 && p1me.status === 200 && p2me.status === 401, JSON.stringify({ c: r.status, e: r.body.error, p1: p1me.status, p2: p2me.status }));
    await p2.call('POST', '/api/auth/login', { email: email(SE), password: 'ChangedPass2026' });
    r = await p1.call('POST', '/api/auth/logout-all', {});
    check('E2 "sign out of all devices" ends every session of the user', r.status === 200 && (await p2.call('GET', '/api/auth/me')).status === 401 && (await p1.call('GET', '/api/auth/me')).status === 401);
    const adm = browser('adm');
    await adm.call('POST', '/api/auth/login', { email: email(SA), password: PW });
    await p2.call('POST', '/api/auth/login', { email: email(SE), password: 'ChangedPass2026' });
    const notAdmin = await p2.call('POST', `/api/auth/users/${SA}/end-sessions`, {});
    r = await adm.call('POST', `/api/auth/users/${SE}/end-sessions`, {});
    check('E3 the Super Admin signs a user out everywhere; nobody else may', notAdmin.status === 403 && r.status === 200 && (await p2.call('GET', '/api/auth/me')).status === 401);
    r = await adm.call('GET', '/api/auth/security/sessions');
    check('E4 the Super Admin sees signed-in sessions (no full session ids)', r.status === 200 && Array.isArray(r.body.sessions) && r.body.sessions.every((s) => s.id.length === 12));

    // ---------------------------------------------------------------- F. turning codes on
    r = await adm.call('PUT', '/api/auth/security/policy', { otp_mode: 'all' });
    check('F1 codes cannot be switched on without the Super Admin\'s own test code', r.status === 400 && /test code/i.test(r.body.error));
    const p3 = browser('p3'); await p3.call('POST', '/api/auth/login', { email: email(SE), password: 'ChangedPass2026' });
    const tc = await adm.call('POST', '/api/auth/security/policy/test-code', {});
    r = await adm.call('PUT', '/api/auth/security/policy', { otp_mode: 'all', idle_minutes: 30, test_challenge_id: tc.body.challenge_id, test_code: lastCode('policy_test', SA) });
    check('F2 with the test code it is saved; everyone else is signed out; the Super Admin stays in', r.status === 200 && r.body.policy.otp_mode === 'all' && r.body.sessions_ended >= 1
      && (await p3.call('GET', '/api/auth/me')).status === 401 && (await adm.call('GET', '/api/auth/me')).status === 200, JSON.stringify(r.body));
    const seTry = await p3.call('PUT', '/api/auth/security/policy', { otp_mode: 'off' });
    check('F3 only the Super Admin can change the policy', seTry.status === 401 || seTry.status === 403);
    check('F4 the change is in the audit log', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'security_policy_updated'").get());

    // ---------------------------------------------------------------- H. view as
    const imp = await adm.call('POST', `/api/auth/users/${SE}/impersonate`, {});
    const impSid = sidOf(adm);
    const admSid = db.prepare("SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1").get(SA).id;
    check('H1 "view as" keeps the administrator\'s server session', imp.status === 200 && impSid === admSid && (await adm.call('GET', '/api/auth/me')).status === 200);
    db.prepare('UPDATE user_sessions SET revoked_at = ?, revoked_reason = ? WHERE id = ?').run(Date.now(), 'signed_out', admSid);
    check('H2 ending the administrator\'s session ends the "view as" too', (await adm.call('GET', '/api/auth/me')).status === 401);

    // ---------------------------------------------------------------- G. headers, cross-site, per-IP
    setPolicy({ otp_mode: 'off', trusted_device_days: 30, idle_minutes: 60, absolute_hours: 12, alert_emails: true });
    const g = browser('g'); r = await g.call('POST', '/api/auth/login', { email: email(SA), password: PW });
    r = await g.call('GET', '/api/auth/me');
    const h = (k) => r.headers.get(k) || '';
    check('G1 security headers: nosniff, frame, referrer, permissions, CSP frame-ancestors; no X-Powered-By',
      h('x-content-type-options') === 'nosniff' && h('x-frame-options') === 'SAMEORIGIN' && /strict-origin/.test(h('referrer-policy')) && /geolocation/.test(h('permissions-policy')) && /frame-ancestors 'self'/.test(h('content-security-policy')) && !h('x-powered-by'));
    check('G2 API answers are not cached (Cache-Control: no-store)', h('cache-control') === 'no-store');
    r = await g.call('POST', '/api/auth/logout-all', {}, { Origin: 'https://evil.example' });
    check('G3 a change sent from another website with the sign-in cookie is blocked', r.status === 403 && r.body.code === 'CROSS_SITE_BLOCKED' && (await g.call('GET', '/api/auth/me')).status === 200);
    r = await g.call('POST', '/api/auth/logout', {}, { Origin: server.baseUrl });
    check('G4 the same change from the CRM itself works', r.status === 200);
    let last;
    for (let i = 0; i < 21; i++) last = await g.call('POST', '/api/auth/login', { email: `probe${i}@nowhere.test`, password: 'x' });
    check('G5 many failed sign-ins from one address are stopped (per-IP limit, across accounts)', last.status === 429 && last.body.code === 'TOO_MANY_ATTEMPTS', JSON.stringify(last.body));
    check('G6 failed sign-ins are in the audit log (no password stored)', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'login_failed'").get() && !db.prepare("SELECT 1 FROM audit_logs WHERE action = 'login_failed' AND details LIKE '%\"password%'").get());
    await server.stop(); server = null;

    // ---------------------------------------------------------------- I. outside the test environment
    server = await tb.startTestServer({ env: { NODE_ENV: 'development', OTP_TEST_CAPTURE_FILE: '' } });
    const legacy = browser('legacy');
    const urow = db.prepare('SELECT * FROM users WHERE id = ?').get(SE);
    legacy.set('tp_token', jwt.sign({ id: urow.id, name: urow.name, role: urow.role, tier: urow.tier }, SECRET, { expiresIn: '1h' }));
    r = await legacy.call('GET', '/api/auth/me');
    check('I1 outside the test environment a token without a server session is refused (SESSION_UPGRADE)', r.status === 401 && r.body.code === 'SESSION_UPGRADE', JSON.stringify({ s: r.status, b: r.body }));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 5000).unref();
  }
})();
