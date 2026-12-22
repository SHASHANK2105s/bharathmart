'use strict';
/**
 * Two fixes (5 Nov 2026):
 *   S  service-visit "due within" alerts (routes/notifications.js service_due): service visits only, one step at a time
 *      S1 a service visit tomorrow gets only the 1-day alert (not 7d + 3d + 1d at once)
 *      S2 a service visit in 5 days gets only the 7-day alert; in 3 days only the 3-day alert
 *      S3 sales field visits, cancelled and past visits get none
 *   N  notification list: ?limit gives the newest N; /unread-count counts every unread one
 *      N1 the Super Admin's list with ?limit=200 returns 200, newest first
 *      N2 the unread count covers the whole list, not just the 200 shown
 *      N3 without ?limit the full list comes back as before
 *      N4 a Sales Engineer's count covers only their own notifications
 * Isolated database.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'visit-due-notif-list', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(route, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SVC = users.serviceKA; const SE = users.rajesh; const SA = users.admin;
    const N = require('../routes/notifications');
    const now = Date.now();
    const day = (n) => new Date(now + n * 86400e3 + 5.5 * 3600e3).toISOString().slice(0, 10);
    const visit = db.prepare(`INSERT INTO service_visits (id, item, scheduled_date, owner_id, status, visit_type, created_at, updated_at) VALUES (?, 'x', ?, ?, ?, ?, ?, ?)`);
    visit.run('SV-ND-1', day(1), SVC, 'scheduled', 'service', now, now);
    visit.run('SV-ND-5', day(5), SVC, 'scheduled', 'service', now, now);
    visit.run('SV-ND-3', day(3), SVC, 'scheduled', 'service', now, now);
    visit.run('SV-ND-SALES', day(1), SE, 'scheduled', 'sales_field', now, now);
    visit.run('SV-ND-CANC', day(1), SVC, 'cancelled', 'service', now, now);
    visit.run('SV-ND-PAST', day(-2), SVC, 'scheduled', 'service', now, now);
    const due = {};
    for (const off of N.REMINDER_SCHEDULE.service_due) N.REMINDER_FINDERS.service_due(off).forEach((c) => { (due[c.entity_id] = due[c.entity_id] || []).push(off); });
    check('S1 a service visit tomorrow gets only the 1-day alert', JSON.stringify(due['SV-ND-1']) === '[1]', JSON.stringify(due['SV-ND-1']));
    check('S2 in 5 days only the 7-day alert; in 3 days only the 3-day alert', JSON.stringify(due['SV-ND-5']) === '[7]' && JSON.stringify(due['SV-ND-3']) === '[3]', JSON.stringify([due['SV-ND-5'], due['SV-ND-3']]));
    check('S3 sales field visits, cancelled and past visits get none', !due['SV-ND-SALES'] && !due['SV-ND-CANC'] && !due['SV-ND-PAST'], JSON.stringify(Object.keys(due)));

    const ins = db.prepare(`INSERT INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at) VALUES ('task_due', 'task', ?, 0, ?, 'T', 'M', ?, ?)`);
    db.transaction(() => { for (let i = 0; i < 260; i++) ins.run(`ND-${i}`, SE, i % 2 ? 'read' : 'sent', now - i * 1000); })();
    server = await tb.startTestServer();
    const allUnread = db.prepare("SELECT COUNT(*) n FROM notifications WHERE status != 'read'").get().n;
    const total = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
    let r = await call('/api/notifications?limit=200', SA);
    check('N1 the Super Admin\'s list with ?limit=200 returns 200, newest first', r.status === 200 && r.body.length === 200 && r.body[0].sent_at >= r.body[199].sent_at, `${r.status} ${r.body && r.body.length}`);
    r = await call('/api/notifications/unread-count', SA);
    check('N2 the unread count covers the whole list', r.status === 200 && r.body.unread === allUnread && r.body.total === total, JSON.stringify(r.body) + ` expected ${allUnread}/${total}`);
    r = await call('/api/notifications', SA);
    check('N3 without ?limit the full list comes back as before', r.status === 200 && r.body.length === total);
    r = await call('/api/notifications/unread-count', SE);
    const mine = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND status != 'read'").get(SE).n;
    check('N4 a Sales Engineer\'s count covers only their own notifications', r.status === 200 && r.body.unread <= mine && r.body.unread >= 130, `${r.status} ${JSON.stringify(r.body)} own unread ${mine}`);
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
