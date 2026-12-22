'use strict';
/**
 * Replies go to the salesperson (owner, 5 Nov 2026; services/notify.js replyToFor): customer e-mails still go out from
 * the company account, with Reply-To the salesperson and the sender name "Name | brand". The mail transport is a
 * stand-in that records each message (nothing is sent):
 *   T1 a step message (visit booked) carries Reply-To the enquiry's salesperson and their name as the sender name
 *   T2 the sending address stays the company account
 *   T3 the visit reminder to the customer replies to the engineer who visits
 *   T4 switched off in Setup: no Reply-To, plain company sender
 *   T5 no usable e-mail on the person, or the person is the company mailbox itself: no Reply-To
 *   T6 the engineer's own reminder and the Super Admin summary carry no Reply-To
 * Isolated database.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'reply-to-salesperson', isolate: true });
const { db, users } = tb.initIsolatedDb();
process.env.SMTP_HOST = 'stub.invalid'; process.env.SMTP_USER = 'crm.company@example.test'; delete process.env.SMTP_FROM;
const nodemailer = require('nodemailer');
const sent = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'x' }; } });
const notify = require('../services/notify');
const tp = require('../services/customer-touchpoints');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh;
    const se = db.prepare('SELECT name, email FROM users WHERE id = ?').get(SE);
    db.prepare(`INSERT INTO leads (id, name, company, phone, email, city, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-RT-1', 'Asha', 'Asha Foods', '9876500000', 'buyer@example.test', 'Bengaluru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(SE, Date.now(), Date.now());

    let out = tp.notifyCustomer('visit_booked', { leadId: 'ENQ-RT-1', entityType: 'visit', entityId: 'SV-RT-1', visit_date: '10 Dec 2026', purpose: 'machine demo' });
    await out.delivery;
    const m1 = sent.pop();
    check('T1 a step message replies to the enquiry\'s salesperson, with their name as the sender name', m1 && m1.replyTo && m1.replyTo.address === se.email && m1.replyTo.name === se.name && m1.from && /^Rajesh Kumar \| /.test(m1.from.name),
      JSON.stringify(m1 && { from: m1.from, replyTo: m1.replyTo }));
    check('T2 the sending address stays the company account', m1 && m1.from.address === 'crm.company@example.test' && m1.to === 'buyer@example.test');

    const svCols = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
    ['customer_lat', 'customer_lng'].forEach((c) => { if (!svCols.includes(c)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${c} REAL`); });
    const old = Date.parse('2026-12-01T10:00:00+05:30');
    db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, created_at, updated_at)
      VALUES ('SV-RT-1', 'ENQ-RT-1', 'x', '2026-12-10', ?, 'scheduled', 'sales_field', 'Machine demo', 'Time: 11:00', ?, ?)`).run(users.seKA, old, old);
    const eng2 = db.prepare('SELECT name, email FROM users WHERE id = ?').get(users.seKA);
    await require('../services/visit-reminders').runVisitReminderSweep(Date.parse('2026-12-09T10:15:00+05:30'));
    const toCustomer = sent.filter((m) => m.to === 'buyer@example.test');
    const toEngineer = sent.filter((m) => m.to === eng2.email);
    const toAdmins = sent.filter((m) => m.to !== 'buyer@example.test' && m.to !== eng2.email);
    check('T3 the visit reminder to the customer replies to the engineer who visits', toCustomer.length === 1 && toCustomer[0].replyTo && toCustomer[0].replyTo.address === eng2.email, JSON.stringify(toCustomer[0] && toCustomer[0].replyTo));
    check('T6 the engineer\'s own reminder and the Super Admin summary carry no Reply-To', toEngineer.length === 1 && !toEngineer[0].replyTo && toAdmins.length > 0 && toAdmins.every((m) => !m.replyTo), `${toEngineer.length} ${toAdmins.length}`);
    sent.length = 0;

    tp.saveConfig({ channels: { reply_to_salesperson: false } }, users.admin);
    out = tp.notifyCustomer('order_confirmed', { leadId: 'ENQ-RT-1', entityType: 'order', entityId: 'ORD-RT-1', order: 'ORD-RT-1' });
    await out.delivery;
    const m4 = sent.pop();
    check('T4 switched off in Setup: no Reply-To, plain company sender', m4 && !m4.replyTo && m4.from === 'crm.company@example.test', JSON.stringify(m4 && { from: m4.from, replyTo: m4.replyTo }));
    tp.saveConfig({ channels: { reply_to_salesperson: true } }, users.admin);

    check('T5 no usable e-mail, or the company mailbox itself: no Reply-To', JSON.stringify(notify.replyToFor({ name: 'X', email: 'not-an-email' })) === '{}'
      && JSON.stringify(notify.replyToFor({ name: 'CRM', email: 'Crm.Company@example.test' })) === '{}' && JSON.stringify(notify.replyToFor(null)) === '{}'
      && notify.replyToFor({ name: 'Rajesh Kumar', email: se.email }).replyTo.address === se.email);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 3000).unref();
  }
})();
