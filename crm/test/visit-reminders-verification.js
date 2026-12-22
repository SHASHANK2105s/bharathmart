'use strict';
/**
 * Visit reminder e-mails (owner, 5 Nov 2026; services/visit-reminders.js). The sweep is run at chosen India times and
 * every e-mail is captured (nothing leaves the machine):
 *   R1 before 10:00 the day before: nothing           R2 from 10:00: customer, engineer and one Super Admin summary
 *   R3 running again sends nothing twice              R4 the morning of the visit: the on-the-day reminders
 *   R5 after the visit time: no late reminder         R6 booked under 3 hours ago: the customer is not reminded again
 *   R7 cancelled visit: nothing; opted-out customer: only the engineer
 *   R8 rescheduled: reminded again for the new date   R9 reassigned: the new engineer is reminded
 *   R10 customer messages off / summary off are respected
 *   R11 the e-mails carry the right facts and no cost or margin
 *   R12 settings: Super Admin only; a visit booked from the customer panel confirms to the customer
 * Isolated database.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'visit-reminders', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const notify = require('../services/notify');
const sent = [];
notify.sendEmail = async (m) => { sent.push(m); return { sent: true, mode: 'live' }; };
const vr = require('../services/visit-reminders');
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const at = (iso, hhmm) => Date.parse(`${iso}T${hhmm}:00+05:30`);
const D = '2026-12-10'; const DM1 = '2026-12-09'; const DP1 = '2026-12-11';
const to = (addr) => sent.filter((m) => m.to === addr);
const take = () => sent.splice(0, sent.length);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SE2 = users.seKA; const SA = users.admin;
    const email = (id) => db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;
    db.prepare("UPDATE users SET business_mobile_number = '9800011122' WHERE id = ?").run(SE);
    const saEmails = db.prepare("SELECT email FROM users WHERE tier = 'super_admin' AND COALESCE(is_active, 1) = 1").all().map((u) => u.email);
    const lead = (id, mail, extra = '') => db.prepare(`INSERT INTO leads (id, name, company, phone, email, city, state, branch, status, owner_id, created_at, assigned_at${extra ? ', opted_out' : ''})
      VALUES (?, ?, ?, '9876500000', ?, 'Bengaluru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?${extra ? ', 1' : ''})`).run(id, `${id} Person`, `${id} Foods`, mail, SE, Date.now(), Date.now());
    lead('ENQ-VR-1', 'buyer1@example.test'); lead('ENQ-VR-2', 'buyer2@example.test'); lead('ENQ-VR-3', 'buyer3@example.test', 'opt');
    const old = at('2026-12-01', '10:00');
    const svCols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
    ['customer_lat', 'customer_lng'].forEach((c) => { if (!svCols.includes(c)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${c} REAL`); }); // as routes/sales-workflow.js does
    const visit = (id, leadId, date, notes, extra = {}) => db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, customer_lat, customer_lng, created_at, updated_at)
      VALUES (?, ?, 'x', ?, ?, ?, 'sales_field', 'Machine demo', ?, ?, ?, ?, ?)`).run(id, leadId, date, extra.owner || SE, extra.status || 'scheduled', notes, extra.lat || null, extra.lng || null, extra.created || old, extra.created || old);
    visit('SV-VR-1', 'ENQ-VR-1', D, 'Time: 11:00 | wants to see the shrink tunnel | Customer location: 12.9, 77.6 (https://maps.google.com/?q=12.9,77.6); place: Mysuru, Karnataka, 570004; 5 km from Rajesh Kumar (GPS)', { lat: 12.9, lng: 77.6 });
    visit('SV-VR-2', 'ENQ-VR-2', D, 'Time: 09:00');
    visit('SV-VR-3', 'ENQ-VR-3', D, 'Time: 15:00');
    visit('SV-VR-X', 'ENQ-VR-2', D, 'Time: 12:00', { status: 'cancelled' });
    visit('SV-VR-NEW', 'ENQ-VR-2', D, 'Time: 16:00', { created: at(DM1, '08:00') });

    let r = await vr.runVisitReminderSweep(at(DM1, '09:30'));
    check('R1 before 10:00 the day before: nothing', sent.length === 0, JSON.stringify(r));

    r = await vr.runVisitReminderSweep(at(DM1, '10:15'));
    const day = take();
    const c1 = day.filter((m) => m.to === 'buyer1@example.test'); const eng = day.filter((m) => m.to === email(SE)); const sa = day.filter((m) => saEmails.includes(m.to));
    check('R2 the day before: customer, engineer and one Super Admin summary', c1.length === 1 && /tomorrow/i.test(c1[0].subject) && eng.length === 4 && sa.length === saEmails.length && saEmails.length > 0
      && /Tomorrow's field visits \(4\)/.test(sa[0].subject), `customer=${c1.length} engineer=${eng.length} sa=${sa.length}/${saEmails.length} ${sa[0] && sa[0].subject}`);
    check('R6 booked under 3 hours ago: the customer is not reminded (the engineer is)', !day.some((m) => m.to === 'buyer2@example.test' && /16|4:00 pm/.test(m.text)) && eng.some((m) => /SV-VR-NEW/.test(m.subject)));
    check('R7 cancelled visit: nothing; opted-out customer: only the engineer', !day.some((m) => /SV-VR-X/.test(m.subject + m.text)) && !day.some((m) => m.to === 'buyer3@example.test') && eng.some((m) => /SV-VR-3/.test(m.subject)));
    const cust = c1[0];
    check('R11 the customer e-mail: date, time, purpose, engineer and number; no cost or margin', /11:00 am/.test(cust.text) && /Machine demo/.test(cust.text) && /Rajesh Kumar/.test(cust.text) && /9800011122/.test(cust.text)
      && /Thursday, 10 Dec 2026/.test(cust.text) && cust.html && !/margin|cost price|purchase price/i.test(cust.text) && !/cost price|purchase price|margin\s*%/i.test(cust.html.replace(/style="[^"]*"/g, '')), cust.text.slice(0, 300));
    const e1 = eng.find((m) => /SV-VR-1/.test(m.subject));
    check('R11b the engineer e-mail: customer, phone, note and the map link', e1 && /ENQ-VR-1 Foods/.test(e1.text) && /9876500000/.test(e1.text) && /shrink tunnel/.test(e1.text) && /maps\.google\.com\/\?q=12\.9,77\.6/.test(e1.html) && !/Customer location:/.test(e1.text.split('Note:')[1] || ''), e1 && e1.text.slice(0, 300));
    check('R13 the place is the visit\'s own (from the Maps link), not the enquiry\'s city (owner, 5 Nov 2026)', e1 && /Place: Mysuru, Karnataka, 570004/.test(e1.text) && !/Place: Bengaluru/.test(e1.text) && /\(Mysuru\)/.test(sa[0].text), e1 && (e1.text.match(/Place:[^\n]*/) || [''])[0]);
    check('R11c the summary lists the visits in time order with the engineer', /9:00 am[\s\S]*11:00 am[\s\S]*3:00 pm[\s\S]*4:00 pm/.test(sa[0].text) && /Rajesh Kumar/.test(sa[0].text), sa[0].text.slice(0, 400));

    r = await vr.runVisitReminderSweep(at(DM1, '10:30'));
    check('R3 running again sends nothing twice', sent.length === 0, JSON.stringify(r));

    r = await vr.runVisitReminderSweep(at(D, '08:15'));
    const morning = take();
    check('R4 the morning of the visit: the on-the-day reminders', morning.some((m) => m.to === 'buyer1@example.test' && /today at 11:00 am/i.test(m.subject)) && morning.filter((m) => m.to === email(SE)).length === 4
      && morning.some((m) => saEmails.includes(m.to) && /Today's field visits/.test(m.subject)), morning.map((m) => `${m.to}: ${m.subject}`).join(' | '));
    db.prepare("DELETE FROM visit_reminder_log WHERE visit_id = 'SV-VR-2' AND kind = 'same_day'").run();
    await vr.runVisitReminderSweep(at(D, '09:30'));
    check('R5 after the visit time: no late reminder', !take().some((m) => /SV-VR-2/.test(m.subject) || m.to === 'buyer2@example.test'));

    db.prepare("UPDATE service_visits SET scheduled_date = ?, status = 'rescheduled' WHERE id = 'SV-VR-1'").run(DP1);
    await vr.runVisitReminderSweep(at(D, '10:15'));
    const moved = take();
    check('R8 rescheduled: reminded again for the new date', moved.some((m) => m.to === 'buyer1@example.test' && /11 Dec 2026/.test(m.subject)) && moved.some((m) => m.to === email(SE) && /SV-VR-1/.test(m.subject)));

    db.prepare('UPDATE service_visits SET owner_id = ? WHERE id = ?').run(SE2, 'SV-VR-1');
    await vr.runVisitReminderSweep(at(DP1, '08:15'));
    const re = take();
    check('R9 reassigned: the new engineer gets the reminder, and the customer is told who comes', re.some((m) => m.to === email(SE2) && /SV-VR-1/.test(m.subject)) && !re.some((m) => m.to === email(SE))
      && re.some((m) => m.to === 'buyer1@example.test' && /Karnataka Sales Engineer/.test(m.text)));

    visit('SV-VR-4', 'ENQ-VR-2', '2026-12-20', 'Time: 11:00');
    db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('customer_touchpoints', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify({ enabled: false }), Date.now());
    const tpKey = require('../services/customer-touchpoints').KEY;
    if (tpKey !== 'customer_touchpoints') db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(tpKey, JSON.stringify({ enabled: false }), Date.now());
    vr.saveConfig({ super_admin: false }, SA);
    await vr.runVisitReminderSweep(at('2026-12-19', '10:15'));
    const off = take();
    check('R10 customer messages off and the summary off are respected (the engineer is still reminded)', !off.some((m) => m.to === 'buyer2@example.test') && !off.some((m) => saEmails.includes(m.to)) && off.some((m) => m.to === email(SE) && /SV-VR-4/.test(m.subject)),
      off.map((m) => m.to).join(','));

    server = await tb.startTestServer();
    let g = await call('PUT', '/api/settings/visit-reminders', { customer: false }, SE);
    const g2 = await call('PUT', '/api/settings/visit-reminders', { super_admin: true }, SA);
    check('R12 settings: Super Admin only', g.status === 403 && g2.status === 200 && g2.body.super_admin === true);
    db.prepare(`UPDATE app_settings SET value = ? WHERE key = ?`).run(JSON.stringify({ enabled: true }), tpKey);
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_in_lat, check_in_lng, status, created_at, breaks) VALUES (?, ?, ?, 12.97, 77.59, 'checked_in', ?, '[]')").run(SE, today, Date.now() - 3600e3, Date.now());
    g = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-VR-1', location: '12.97, 77.59', scheduled_date: today, scheduled_time: '17:00', purpose: 'Machine demo' }, SA);
    check('R12b a visit booked from the customer panel sends the booking confirmation to the customer', g.status === 201 && g.body.customer_message && ['sending', 'sent', 'not_sent'].includes(g.body.customer_message.email.status) && g.body.customer_message.email.to === 'buyer1@example.test',
      `status=${g.status} ${JSON.stringify(g.body && (g.body.customer_message || g.body.error))}`);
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
