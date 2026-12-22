'use strict';
/**
 * Calendar file on visit reminder e-mails (7 Nov 2026, services/calendar-invite.js, services/visit-reminders.js).
 *   K1 a timed visit: a valid calendar file, 11:00-12:00 India time, the visit's place and the customer
 *   K2 a visit without a time is an all-day entry on that date
 *   K3 the customer's and the engineer's reminders carry visit.ics; the Super Admin summary does not
 *   K4 the same visit has the same calendar ID in both e-mails (one entry, updated, not two)
 *   K5 commas, semicolons and new lines in names are escaped; long lines are folded at 75 bytes
 *   K6 a bad date gives no file (and the e-mail still goes)
 * Isolated database; e-mail is a recording stand-in (nothing is sent).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'visit-calendar-invite', isolate: true });
const { db, users } = tb.initIsolatedDb();
process.env.SMTP_HOST = 'stub.invalid'; process.env.SMTP_USER = 'crm.company@example.test'; delete process.env.SMTP_FROM;
const nodemailer = require('nodemailer');
const sent = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'x' }; } });
const cal = require('../services/calendar-invite');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const icsOf = (m) => ((m && m.attachments) || []).find((a) => a.filename === 'visit.ics');

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const ics = cal.icsFor({ uid: 'SV-1@technopac-crm', date: '2026-12-10', time: '11:00', summary: 'Visit SV-1: Asha Foods', location: 'Mysuru, Karnataka', description: 'Line one\nLine two', now: Date.UTC(2026, 11, 1) });
    check('K1 a valid calendar file, 11:00-12:00 India time, with place and summary',
      /^BEGIN:VCALENDAR\r\n/.test(ics) && /\r\nEND:VCALENDAR\r\n$/.test(ics) && ics.includes('METHOD:PUBLISH') && ics.includes('DTSTART;TZID=Asia/Kolkata:20261210T110000') && ics.includes('DTEND;TZID=Asia/Kolkata:20261210T120000')
        && ics.includes('TZOFFSETTO:+0530') && ics.includes('LOCATION:Mysuru\\, Karnataka') && ics.includes('SUMMARY:Visit SV-1: Asha Foods') && ics.includes('DESCRIPTION:Line one\\nLine two'), ics.split('\r\n').slice(0, 14).join(' | '));
    const allDay = cal.icsFor({ uid: 'SV-2@x', date: '2026-12-31', summary: 'All day' });
    check('K2 a visit without a time is an all-day entry', allDay.includes('DTSTART;VALUE=DATE:20261231') && allDay.includes('DTEND;VALUE=DATE:20270101') && !allDay.includes('VTIMEZONE'));
    const long = cal.icsFor({ uid: 'u', date: '2026-12-10', summary: `Sharma; Sons, ${'ठ'.repeat(40)}` });
    const longOk = long.split('\r\n').every((l) => Buffer.byteLength(l) <= 75) && long.includes('Sharma\\; Sons\\,');
    check('K5 special characters escaped; lines folded at 75 bytes (Hindi characters kept whole)', longOk);
    check('K6 a bad date gives no file', cal.icsFor({ uid: 'u', date: '10/12/2026' }) === null && cal.attachmentFor({ uid: 'u', date: 'x' }) === null);

    // A booked visit tomorrow; the day-before sweep at 10:15 IST.
    const svCols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
    ['customer_lat', 'customer_lng'].forEach((c) => { if (!svCols.includes(c)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${c} REAL`); });
    db.prepare(`INSERT INTO leads (id, name, company, phone, email, city, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-CAL-1', 'Asha', 'Asha Foods', '9876500000', 'buyer@example.test', 'Mysuru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(users.rajesh, Date.now(), Date.now());
    const old = Date.parse('2026-12-01T10:00:00+05:30');
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, customer_lat, customer_lng, created_at, updated_at)
      VALUES ('SV-CAL-1', 'ENQ-CAL-1', 'x', '2026-12-10', ?, 'scheduled', 'sales_field', 'Machine demo', 'Time: 11:00', 12.2958, 76.6394, ?, ?)`).run(users.seKA, old, old);
    const eng = db.prepare('SELECT email FROM users WHERE id = ?').get(users.seKA);
    await require('../services/visit-reminders').runVisitReminderSweep(Date.parse('2026-12-09T10:15:00+05:30'));
    const toCustomer = sent.find((m) => m.to === 'buyer@example.test');
    const toEngineer = sent.find((m) => m.to === eng.email);
    const toAdmins = sent.filter((m) => m.to !== 'buyer@example.test' && m.to !== eng.email);
    const c = icsOf(toCustomer); const e = icsOf(toEngineer);
    check('K3 the customer and the engineer get visit.ics; the Super Admin summary does not',
      c && e && /text\/calendar/.test(c.contentType) && String(c.content).includes('DTSTART;TZID=Asia/Kolkata:20261210T110000') && String(e.content).includes('maps.google.com/?q=12.2958,76.6394')
        && toAdmins.length > 0 && toAdmins.every((m) => !icsOf(m)), `${!!c} ${!!e} admins=${toAdmins.length}`);
    const uid = (x) => (/UID:([^\r\n]+)/.exec(String(x.content)) || [])[1];
    check('K4 the same calendar ID in both e-mails', c && e && uid(c) === 'SV-CAL-1@technopac-crm' && uid(c) === uid(e), `${c && uid(c)} ${e && uid(e)}`);
  } catch (err) {
    console.error(err); results.push(false);
  } finally {
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
