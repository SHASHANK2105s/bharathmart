'use strict';
/**
 * Field visit notices for the assigned engineer (20 Nov 2026), isolated DB; e-mails captured, nothing leaves the machine.
 *   B1 Super Admin books a visit for a customer (nearest engineer): the engineer gets a bell notification and a booking
 *      e-mail is logged for him; the customer's booking confirmation is logged too.
 *   B2 a salesman books his own visit: booking e-mail logged for him, no bell notice to himself.
 *   B3 the day before (10:30): customer and engineer reminder e-mails, AND a "Reminder: visit tomorrow" bell
 *      notification in the engineer's account; running again creates nothing twice.
 *   B4 the engineer sees the reminder in his own notifications (API), the customer phone and place are in it.
 *   B5 an engineer with no e-mail address still gets the reminder in his account.
 *   B6 on the day (08:30): a second, "today" reminder in his account.
 *   B7 Super Admin switches engineer reminders off: no e-mail and no bell reminder for the engineer.
 *   B8 the booking e-mail to the engineer has the customer, phone, date / time, map button and a calendar entry.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'visit-engineer-notice', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const notify = require('../services/notify');
const sent = [];
notify.sendEmail = async (m) => { sent.push(m); return { sent: true, mode: 'live' }; };
const vr = require('../services/visit-reminders');
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { } return { status: res.status, body: data };
}
const at = (iso, hhmm) => Date.parse(`${iso}T${hhmm}:00+05:30`);
const istDay = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SA = users.admin; const SE = users.rajesh; const now = Date.now();
    db.prepare("UPDATE users SET business_mobile_number = '9800011122', email = 'rajesh.engineer@example.test' WHERE id = ?").run(SE);
    db.prepare(`INSERT INTO leads (id, name, company, phone, email, city, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-VE-1', 'Ravi', 'Mysuru Foods', '9876501111', 'buyer.ve@example.test', 'Mysuru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(SE, now, now);
    // 18 Dec 2026: a field visit needs the customer's machine requirement first (owner rule) - test setup only.
    db.prepare("INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES ('ENQ-VE-1', '250 g pouches', '40 packs per minute', 'submitted', ?, ?)").run(now, now);
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const day = addDays(istDay(now), 3);

    // B1 Super Admin books (nearest engineer by area)
    let r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-VE-1', role: 'sales', location: 'Mysuru 570018', scheduled_date: day, time: '11:00', purpose: 'Machine demo' }, SA);
    const v1 = r.body && r.body.visit; const eng1 = v1 && v1.owner_id;
    await new Promise((x) => setTimeout(x, 800));
    const bell1 = eng1 ? db.prepare("SELECT title FROM notifications WHERE type = 'service_visit_assigned' AND user_id = ? AND entity_id LIKE ?").all(eng1, `${v1.id}:%`) : [];
    const log1 = v1 ? db.prepare("SELECT audience, status FROM visit_reminder_log WHERE visit_id = ? AND kind = 'booked'").all(v1.id) : [];
    check('B1 booked by the Super Admin: the engineer has a bell notification and a booking e-mail was sent to him', r.status === 201 && bell1.length === 1 && log1.some((x) => x.audience === `engineer:${eng1}`),
      `${r.status} bell=${JSON.stringify(bell1)} log=${JSON.stringify(log1)} ${r.status !== 201 ? JSON.stringify(r.body).slice(0, 160) : ''}`);
    const conf = db.prepare("SELECT COUNT(*) n FROM outbound_messages WHERE entity_id = ? ").get(v1 ? v1.id : '').n;
    check('B1b the customer\'s booking confirmation is recorded', conf >= 1, `outbound=${conf}`);

    // B2 the salesman books his own visit
    r = await call('POST', '/api/hrms/visits', { lead_id: 'ENQ-VE-1', scheduled_date: addDays(day, 1), visit_type: 'sales_field', purpose: 'Site survey', notes: 'Time: 15:00' }, SE);
    const v2 = r.body && (r.body.visit || r.body);
    await new Promise((x) => setTimeout(x, 800));
    const log2 = v2 && v2.id ? db.prepare("SELECT audience FROM visit_reminder_log WHERE visit_id = ? AND kind = 'booked'").all(v2.id) : [];
    const self = v2 && v2.id ? db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'service_visit_assigned' AND entity_id LIKE ?").get(`${v2.id}:%`).n : -1;
    check('B2 own booking: booking e-mail logged for the salesman, no bell notice to himself', (r.status === 201 || r.status === 200) && log2.some((x) => x.audience === `engineer:${SE}`) && self === 0, `${r.status} log=${JSON.stringify(log2)} self=${self} ${JSON.stringify(r.body).slice(0, 120)}`);

    // In-process sweeps on a visit owned by Rajesh, booked long ago.
    const D = addDays(day, 5); const DM1 = addDays(D, -1);
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, created_at, updated_at)
      VALUES ('SV-VE-9', 'ENQ-VE-1', 'x', ?, ?, 'scheduled', 'sales_field', 'Machine demo', 'Time: 11:00 | place: Mysuru, Karnataka, 570018', ?, ?)`).run(D, SE, now - 86400000 * 5, now - 86400000 * 5);
    sent.length = 0;
    let s = await vr.runVisitReminderSweep(at(DM1, '10:30'));
    const bell = () => db.prepare("SELECT title, message FROM notifications WHERE type = 'visit_reminder' AND user_id = ? AND entity_id LIKE 'SV-VE-9:%' ORDER BY id").all(SE);
    check('B3 the day before: customer and engineer e-mails, and a "Reminder: visit tomorrow" in the engineer\'s account', sent.some((m) => m.to === 'buyer.ve@example.test') && sent.some((m) => m.to === 'rajesh.engineer@example.test') && bell().length === 1 && /^Reminder: visit tomorrow - Mysuru Foods at 11:00 am/.test(bell()[0].title),
      `${JSON.stringify(s)} ${JSON.stringify(bell())}`);
    const before = sent.length; await vr.runVisitReminderSweep(at(DM1, '11:00'));
    check('B3b running again sends nothing twice and adds no second notification', sent.length === before && bell().length === 1, `${sent.length - before} new e-mails, ${bell().length} notifications`);

    r = await call('GET', '/api/notifications?limit=200', null, SE);
    const mine = (Array.isArray(r.body) ? r.body : (r.body && (r.body.notifications || r.body.items)) || []).filter((n) => n.type === 'visit_reminder');
    check('B4 the engineer sees the reminder in his own notifications, with the customer phone and place', mine.length === 1 && /9876501111/.test(mine[0].message) && /Mysuru/.test(mine[0].message), JSON.stringify(mine.map((n) => n.message)));

    // B5 engineer without e-mail
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, created_at, updated_at)
      VALUES ('SV-VE-10', 'ENQ-VE-1', 'x', ?, ?, 'scheduled', 'sales_field', 'Price discussion', 'Time: 16:00', ?, ?)`).run(D, users.seKA, now - 86400000 * 5, now - 86400000 * 5);
    db.prepare("UPDATE users SET email = '' WHERE id = ?").run(users.seKA);
    await vr.runVisitReminderSweep(at(DM1, '12:00'));
    const noMail = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'visit_reminder' AND user_id = ? AND entity_id LIKE 'SV-VE-10:%'").get(users.seKA).n;
    check('B5 an engineer with no e-mail address still gets the reminder in his account', noMail === 1, `${noMail}`);

    // B6 on the day
    await vr.runVisitReminderSweep(at(D, '08:30'));
    check('B6 on the day: a second, "today" reminder in his account', bell().length === 2 && /^Reminder: visit today/.test(bell()[1].title), JSON.stringify(bell().map((b) => b.title)));

    // B7 engineer reminders off
    vr.saveConfig({ engineer: false }, SA);
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, created_at, updated_at)
      VALUES ('SV-VE-11', 'ENQ-VE-1', 'x', ?, ?, 'scheduled', 'sales_field', 'Machine demo', 'Time: 17:00', ?, ?)`).run(D, SE, now - 86400000 * 5, now - 86400000 * 5);
    sent.length = 0;
    await vr.runVisitReminderSweep(at(D, '09:00'));
    const offBell = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'visit_reminder' AND entity_id LIKE 'SV-VE-11:%'").get().n;
    check('B7 engineer reminders switched off: no engineer e-mail and no bell reminder', !sent.some((m) => m.to === 'rajesh.engineer@example.test') && offBell === 0, `${sent.map((m) => m.to).join(',')} bell=${offBell}`);
    vr.saveConfig({ engineer: true }, SA);

    // B8 booking e-mail content (in-process call)
    sent.length = 0;
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, customer_lat, customer_lng, created_at, updated_at)
      VALUES ('SV-VE-12', 'ENQ-VE-1', 'x', ?, ?, 'scheduled', 'sales_field', 'Machine demo', 'Time: 11:30', 12.30, 76.64, ?, ?)`).run(D, SE, now, now);
    const res = await vr.notifyEngineerBooked('SV-VE-12', { actorId: SA });
    const m = sent.find((x) => x.to === 'rajesh.engineer@example.test');
    const cal = m && (m.attachments || []).some((a) => /\.ics$/i.test(a.filename || '') || /calendar/i.test(a.contentType || ''));
    check('B8 booking e-mail: subject, customer, phone, time, booked-by, map button and a calendar entry', res.email === 'sent' && m && /^New visit assigned to you: Mysuru Foods/.test(m.subject) && /9876501111/.test(m.text) && /11:30 am/.test(m.text) && /booked for you by/.test(m.text) && /maps\.google\.com/.test(m.html || m.text) && cal,
      `${JSON.stringify(res)} ${m && m.subject} cal=${cal}`);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await tb.stopChild(server.child);
    try { db.close(); } catch (_) { }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
