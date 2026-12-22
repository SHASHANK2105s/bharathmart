'use strict';
/**
 * Unexpected API errors (7 Nov 2026, server.js): the screen gets a plain JSON message with a reference instead of
 * Express's HTML error page, and the detail goes to logs/server-errors.log without the request body or cookies.
 *   E1 a server fault answers 500 JSON with a message and a reference (not HTML)
 *   E2 no code path / stack trace is sent to the browser
 *   E3 the log file gets the reference, the method, the path and the error
 *   E4 nothing from the request body or the sign-in cookie is written to the log
 *   E5 malformed JSON still answers 400 "Invalid JSON in request body"
 *   E6 normal answers are unchanged
 *   E7 a test server writes its log into the test's temporary folder, not the real log
 * Isolated database; a table is dropped on the copy to cause the fault.
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'api-error-handler', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server; let sizeBefore;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
// A test server writes its error log into the test's own temporary folder (server.js).
const LOG = path.join(process.env.TEST_TEMP_ROOT, 'logs', 'server-errors.log');
const REAL_LOG = path.join(__dirname, '..', 'logs', 'server-errors.log');
const realBefore = fs.existsSync(REAL_LOG) ? fs.statSync(REAL_LOG).size : 0;

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(users.admin);
    const tok = jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const call = (method, route, body, raw) => fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tok}` }, body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined) });

    const ok = await call('GET', '/api/notifications/unread-count');
    const okBody = await ok.json().catch(() => null);
    check('E6 normal answers are unchanged', ok.status === 200 && okBody && typeof okBody.unread === 'number', `${ok.status}`);

    sizeBefore = fs.existsSync(LOG) ? fs.statSync(LOG).size : 0;
    db.exec('DROP TABLE notifications');
    const secretText = 'SECRET-BODY-MARKER-7781';
    const bad = await call('POST', '/api/notifications/mark-all-read', { note: secretText });
    const text = await bad.text();
    let body = null; try { body = JSON.parse(text); } catch (_) {}
    check('E1 a server fault answers 500 JSON with a message and a reference', bad.status === 500 && body && /Something went wrong/.test(body.error) && /^E[0-9A-Z]+$/.test(body.ref) && body.error.includes(body.ref),
      `${bad.status} ${text.slice(0, 160)}`);
    check('E2 no code path or stack trace is sent to the browser', !/<html|<pre|\.js:\d+|at \w+ \(|SqliteError|node_modules/i.test(text), text.slice(0, 160));

    await new Promise((r) => setTimeout(r, 200));
    const added = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').slice(sizeBefore) : '';
    check('E3 the log gets the reference, method, path and the error', body && added.includes(body.ref) && added.includes('POST /api/notifications/mark-all-read') && /no such table: notifications/.test(added), added.slice(0, 200));
    check('E4 nothing from the request body or the sign-in cookie is logged', added && !added.includes(secretText) && !added.includes(tok), '');

    check('E7 the real log is not written by a test server', (fs.existsSync(REAL_LOG) ? fs.statSync(REAL_LOG).size : 0) === realBefore);
    const malformed = await call('POST', '/api/leads', null, '{bad json');
    const mBody = await malformed.json().catch(() => null);
    check('E5 malformed JSON still answers 400 "Invalid JSON in request body"', malformed.status === 400 && mBody && mBody.error === 'Invalid JSON in request body', `${malformed.status}`);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    try { if (typeof sizeBefore === 'number' && fs.existsSync(LOG)) fs.truncateSync(LOG, sizeBefore); } catch (_) {} // leave the real log as it was
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
