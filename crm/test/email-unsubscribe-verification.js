'use strict';
/**
 * Unsubscribe link in customer reminder e-mails (7 Nov 2026, services/unsubscribe.js, routes/unsubscribe.js).
 *   U1 a reminder e-mail carries a visible Unsubscribe link (HTML and text) and the one-click List-Unsubscribe headers
 *   U2 without APP_BASE_URL no link and no headers are added (a link must be absolute)
 *   U3 opening the link (GET) only asks to confirm; the customer is not unsubscribed by a mail scanner opening it
 *   U4 confirming (POST) marks the enquiry opted out and records it on the enquiry's activity
 *   U5 the one-click POST from Gmail / Yahoo works the same way
 *   U6 after unsubscribing, no further reminder e-mail is sent to that customer
 *   U7 an invalid or guessed token gets a plain "not valid" page that names no customer
 *   U8 the link is the same in every reminder to that enquiry and different between enquiries
 * Reminders go on WhatsApp when the customer has a phone (STOP works there), by e-mail otherwise; the test customers
 * have an e-mail only. Isolated database; e-mail is a recording stand-in (nothing is sent).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'email-unsubscribe', isolate: true });
const { db, users } = tb.initIsolatedDb();
process.env.SMTP_HOST = 'stub.invalid'; process.env.SMTP_USER = 'crm.company@example.test'; delete process.env.SMTP_FROM;
const nodemailer = require('nodemailer');
const sent = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'x' }; } });
const cr = require('../services/client-reminders');
const unsub = require('../services/unsubscribe');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const twoDaysAgo = Date.now() - 2 * 86400000 - 3600000;
    const seed = (n) => {
      db.prepare(`INSERT INTO leads (id, name, company, phone, email, state, status, owner_id, assigned_at, created_at)
        VALUES (?, 'Buyer ${n}', 'Unsub Foods ${n}', '', 'buyer${n}@example.test', 'Karnataka', 'quoted', ?, ?, ?)`).run(`ENQ-UNS-${n}`, users.rajesh, twoDaysAgo, twoDaysAgo);
      db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, sent_via, created_by, created_at, updated_at)
        VALUES (?, ?, 'Wrapping Machine', 800000, 'sent', 'Email', ?, ?, ?)`).run(`Q-UNS-${n}`, `ENQ-UNS-${n}`, users.rajesh, twoDaysAgo, twoDaysAgo);
    };
    seed(1); seed(2);
    cr.setRemindersConfig({ enabled: true, dry_run: false });

    // U2 first: no APP_BASE_URL.
    delete process.env.APP_BASE_URL;
    const dbg = await cr.runCustomerRemindersSweep({ force: true, dryRun: false });
    if (process.env.DEBUG_UNSUB) console.log('DEBUG', JSON.stringify(dbg.items.map((i) => [i.entity_id, i.channel, i.recipient, i.action, i.delivery_mode, i.reason])), sent.map((m) => m.to));
    const plain = sent.find((m) => m.to === 'buyer1@example.test');
    check('U2 without APP_BASE_URL: no link and no headers', plain && !/Unsubscribe/.test(plain.html || '') && !(plain.headers && plain.headers['List-Unsubscribe']), plain ? Object.keys(plain.headers || {}).join(',') : 'no mail');

    // U1: with APP_BASE_URL, the next step of the ladder (clear the sent log so it is due again).
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    process.env.APP_BASE_URL = server.baseUrl;
    db.prepare("DELETE FROM outbound_messages WHERE entity_id IN ('Q-UNS-1','Q-UNS-2')").run();
    sent.length = 0;
    await cr.runCustomerRemindersSweep({ force: true, dryRun: false });
    const m1 = sent.find((m) => m.to === 'buyer1@example.test');
    const m2 = sent.find((m) => m.to === 'buyer2@example.test');
    const url1 = unsub.urlFor('ENQ-UNS-1'); const url2 = unsub.urlFor('ENQ-UNS-2');
    check('U1 the reminder e-mail has a visible Unsubscribe link (HTML and text) and one-click headers',
      m1 && (m1.html || '').includes(url1) && />Unsubscribe</.test(m1.html) && (m1.text || '').includes(url1)
        && m1.headers && m1.headers['List-Unsubscribe'] === `<${url1}>` && m1.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click',
      m1 ? JSON.stringify(m1.headers) : 'no mail');
    check('U8 the same link for the same enquiry, a different one for another', url1 && url1 === unsub.urlFor('ENQ-UNS-1') && url2 && url1 !== url2 && m2 && (m2.html || '').includes(url2));

    const token1 = url1.split('/u/')[1];
    const g = await fetch(url1); const gText = await g.text();
    const stillIn = db.prepare("SELECT opted_out FROM leads WHERE id = 'ENQ-UNS-1'").get().opted_out;
    check('U3 opening the link only asks to confirm; not unsubscribed yet', g.status === 200 && /Stop reminder/.test(gText) && /<form method="post"/.test(gText) && !Number(stillIn), `${g.status} opted_out=${stillIn}`);

    const p = await fetch(url1, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
    const pText = await p.text();
    const after = db.prepare("SELECT opted_out FROM leads WHERE id = 'ENQ-UNS-1'").get().opted_out;
    const act = db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id = 'ENQ-UNS-1' AND event_type = 'customer_opt_out'").get().n;
    check('U4 confirming marks the enquiry opted out and records it on the activity', p.status === 200 && /unsubscribed/i.test(pText) && Number(after) === 1 && act >= 1, `opted_out=${after} activity=${act}`);

    const oneClick = await fetch(url2, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
    check('U5 the one-click POST works the same way', oneClick.status === 200 && Number(db.prepare("SELECT opted_out FROM leads WHERE id = 'ENQ-UNS-2'").get().opted_out) === 1);

    db.prepare("DELETE FROM outbound_messages WHERE entity_id IN ('Q-UNS-1','Q-UNS-2')").run();
    sent.length = 0;
    await cr.runCustomerRemindersSweep({ force: true, dryRun: false });
    check('U6 no further reminder e-mail after unsubscribing', !sent.some((m) => /buyer[12]@example\.test/.test(m.to)), sent.map((m) => m.to).join(','));

    const bad = await fetch(`${server.baseUrl}/u/${'A'.repeat(24)}`); const badText = await bad.text();
    const badPost = await fetch(`${server.baseUrl}/u/${token1.slice(0, -2)}xx`, { method: 'POST' });
    check('U7 an invalid or guessed token gets a plain "not valid" page naming no customer', bad.status === 404 && /not valid/.test(badText) && !/Unsub Foods|Buyer/.test(badText) && badPost.status === 404, `${bad.status} ${badPost.status}`);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
