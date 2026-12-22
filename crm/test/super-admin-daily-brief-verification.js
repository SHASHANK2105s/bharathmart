'use strict';

/**
 * Super Admin daily summary (2 Nov 2026), on an isolated database:
 *   nothing before 09:00 IST; from 09:00 one in-app summary per active Super Admin, never twice the same day;
 *   the text carries the Control Tower figures (yesterday's results, today's work, decisions waiting, outstanding);
 *   it can be switched off in Setup > Staff notifications; the preview is for the Super Admin only.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-daily-brief', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };

(async () => {
  let server;
  try {
    await db.stageMigrationsPromise;
    const SA = users.admin; const SE = users.rajesh;
    const IST = 5.5 * 3600e3; const DAY = 86400e3;
    const day = new Date(Date.now() + IST).toISOString().slice(0, 10);
    const at = (hh, mm, d = day) => Date.parse(`${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
    const yday = new Date(at(12, 0) - DAY + IST).toISOString().slice(0, 10);
    // Yesterday: one new enquiry; today: one overdue call-back on another enquiry.
    db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, status, owner_id, created_at, assigned_at, callback_at) VALUES
      ('ENQ-DB-1', 'Brief One', 'Brief Foods', '9876533333', 'Karnataka', 'Bengaluru', 'Karnataka', 'assigned', ?, ?, ?, NULL),
      ('ENQ-DB-2', 'Brief Two', 'Brief Agro', '9876533334', 'Karnataka', 'Bengaluru', 'Karnataka', 'contacted', ?, ?, ?, ?)`)
      .run(SE, at(15, 0, yday), at(15, 0, yday), SE, at(10, 0, yday) - 3 * DAY, at(10, 0, yday) - 3 * DAY, at(8, 0));
    const brief = require('../services/daily-brief');
    const count = () => db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'daily_brief'").get().n;
    const admins = db.prepare("SELECT COUNT(*) n FROM users WHERE tier = 'super_admin' AND is_active = 1").get().n;

    let r = await brief.run(at(8, 59));
    check('1 nothing is sent before 09:00 IST', r.sent === 0 && count() === 0, JSON.stringify(r));
    r = await brief.run(at(9, 5));
    check('2 from 09:00 every active Super Admin gets one summary in the app', r.sent === admins && count() === admins, `sent=${r.sent} admins=${admins}`);
    r = await brief.run(at(13, 0));
    check('3 a later run the same day sends nothing again', r.sent === 0 && count() === admins, JSON.stringify(r));
    const n = db.prepare("SELECT title, message FROM notifications WHERE type = 'daily_brief' AND user_id = ?").get(SA);
    check('4 the summary carries the figures: yesterday 1 new enquiry; today 1 overdue call-back; decisions waiting; outstanding',
      n && /Daily summary/.test(n.title) && /Yesterday: 1 new enquiry,/.test(n.message) && /Today: 1 overdue call-back,/.test(n.message) && /Waiting for your decision: \d+/.test(n.message) && /Outstanding from customers/.test(n.message), n && n.message);

    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const call = async (method, route, body, uid) => { const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined }); let d = null; try { d = await res.json(); } catch (_) {} return { status: res.status, body: d }; };
    let p = await call('GET', '/api/admin/daily-brief', null, SA);
    check('5 the Super Admin can preview today\'s summary', p.status === 200 && /daily summary/.test(p.body.text) && p.body.send_hour === 9, `${p.status}`);
    p = await call('GET', '/api/admin/daily-brief', null, SE);
    check('6 a Sales Engineer cannot (403)', p.status === 403, `${p.status}`);
    p = await call('GET', '/api/notifications/settings', null, SA);
    const t = (p.body && p.body.types || []).find((x) => x.type === 'daily_brief');
    check('7 it is listed in Setup > Staff notifications as "Daily summary", optional', t && t.group === 'Daily summary' && t.mandatory === false, JSON.stringify(t));
    const off = await call('PUT', '/api/notifications/settings', { disabled: ['daily_brief'] }, SA);
    db.prepare("DELETE FROM notifications WHERE type = 'daily_brief'").run();
    r = await brief.run(at(9, 30, new Date(at(12, 0) + DAY + IST).toISOString().slice(0, 10)));
    check('8 switched off in Setup, it is not sent', [200, 204].includes(off.status) && r.sent === 0 && count() === 0, `${off.status} ${JSON.stringify(off.body)} ${JSON.stringify(r)}`);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
