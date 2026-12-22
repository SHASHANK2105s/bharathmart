'use strict';
/**
 * Branded e-mail layout (owner, 3 Nov 2026: the format of the owner's sample e-mail), services/email-layout.js:
 *   E1-E6  the six step messages: greeting, headline, message, detail card, next steps, contact, footer from the letterhead
 *   E7     names typed by people cannot inject HTML
 *   E8     logo and bands go as inline (cid) attachments; a plain-text copy is always there
 *   E9     no invented company details: with no letterhead e-mail / phone the footer leaves them out
 *   E10    reminders and internal mail use the same layout (wrapPlain)
 *   E11    a quotation send by e-mail goes out with the HTML and the PDF card (SMTP off: logged)
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'email-layout', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

(async () => {
  let server;
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const layout = require('../services/email-layout');
    const tp = require('../services/customer-touchpoints');
    const lhs = require('../services/quotation-letterhead');

    const bare = layout.render({ kind: 'success', title: 'Payment received', name: 'A', paragraphs: ['x'] });
    check('E9 no letterhead yet: no e-mail, phone, address or GSTIN is invented in the footer', !/mailto:|tel:|GSTIN/.test(bare.html) && /Regards,<br><b>Technopac<\/b>/.test(bare.html));

    const lh = { company_name: 'EL Test Traders', address_lines: ['1, Test Road,', 'Bengaluru - 560 058, Karnataka'], state: 'Karnataka', gstin: '29AAACT1234A1ZX', email: 'sales@example.test', phone: '9000000000',
      works_city: 'Bengaluru', ref_prefix: 'EL/Q-', signatory_name: 'A. Tester', signatory_title: 'Director' };
    check('setup: test letterhead saved', !lhs.save(lh, users.admin).error);
    const vars = { customer: 'Ravi Kumar', engineer: 'Arjun Rao', engineer_phone: '9000011111', company: 'EL Test Traders', product: 'Pouch Packing Machine',
      next_step: 'We will call you again on 4 Nov at 11:00 am.', quotation: 'EL/Q-0007/2026-27', link: 'https://crm.example.test/q/tok', follow_up: '4 Nov at 11:00 am',
      visit_date: '5 Nov 2026', purpose: 'machine demo', order: 'ORD-0042', amount: '1,50,000' };
    const mails = {};
    for (const e of tp.EVENTS) mails[e] = tp.emailFor(e, vars, tp.fill(tp.DEFAULTS.events[e].text, vars), e === 'quotation_sent' ? [{ name: 'Q.pdf', size: 250000 }] : []);
    const has = (e, ...res) => res.every((re) => re.test(mails[e].html));
    check('E1 payment: greeting, headline, amount (Rs symbol), order, next steps, contact in the note',
      has('payment_received', /Dear Ravi Kumar,/, /Payment received - thank you!/, /Amount received/, /₹1,50,000/, /ORD-0042/, /What happens next/, /For assistance, contact Arjun Rao on 9000011111\./));
    check('E2 quotation: number, machine, attached PDF card, "View Proposal Online" button; the link is not repeated as text',
      has('quotation_sent', /Your quotation is ready/, /EL\/Q-0007\/2026-27/, /Q\.pdf/, /244 KB/, /View Proposal Online/, /href="https:\/\/crm\.example\.test\/q\/tok"/)
      && (mails.quotation_sent.html.match(/crm\.example\.test\/q\/tok/g) || []).length === 1);
    check('E3 order, visit, calls: their own headlines', has('order_confirmed', /Thank you for your order!/, /ORD-0042/) && has('visit_booked', /Your visit is confirmed/, /5 Nov 2026/, /Machine demo/)
      && has('call_connected', /Thank you for speaking with us!/) && has('call_missed', /Sorry we missed you/));
    check('E4 footer from the letterhead (e-mail, phone, address, GSTIN, tagline); signed by the engineer and the company',
      has('payment_received', /mailto:sales@example\.test/, /9000000000/, /Bengaluru - 560 058, Karnataka/, /GSTIN 29AAACT1234A1ZX/, /THINKING&nbsp;BEYOND&nbsp;BOUNDARIES/,
        /Regards,<br><b>Arjun Rao<\/b><br><b>EL Test Traders \(Technopac\)<\/b>/));
    check('E5 no placeholder or "undefined" left in any e-mail', Object.values(mails).every((m) => !/\{\w+\}|undefined|null<|NaN/.test(m.html + m.text)));
    check('E6 the contact is not repeated: "Your contact" / "For any change, call" paragraphs are left to the layout',
      !/Your contact:|For any change, call/.test(mails.order_confirmed.html + mails.visit_booked.html) && (mails.order_confirmed.html.match(/9000011111/g) || []).length === 1);
    const evil = tp.emailFor('payment_received', { ...vars, customer: '<script>alert(1)</script>', order: '"><img src=x onerror=1>' }, 'Dear x,\n\nHello <b>there</b>');
    check('E7 names and text are escaped (no HTML injection)', !/<script>|<img src=x|<b>there<\/b>/.test(evil.html) && /&lt;script&gt;/.test(evil.html));
    const pm = mails.payment_received;
    check('E8 logo and bands are inline cid attachments used by the HTML; the plain text has the key lines',
      pm.attachments.length === 4 && pm.attachments.every((a) => a.cid && pm.html.includes(`cid:${a.cid}`)) && pm.attachments.some((a) => a.cid === layout.LOGO_CID)
      && /Payment received - thank you!/.test(pm.text) && /Amount received: ₹1,50,000/.test(pm.text) && /1\. Your payment is recorded/.test(pm.text) && /Regards,\nArjun Rao\nEL Test Traders \(Technopac\)/.test(pm.text), pm.text);
    const rem = layout.wrapPlain({ kind: 'notice', title: 'Payment Reminder', text: 'Dear Acme Foods,\n\nThis is a friendly reminder.\n\nRegards,\nTechnopac' });
    check('E10 reminders / internal mail: greeting lifted, trailing "Regards" drawn once by the layout', /Dear Acme Foods,/.test(rem.html) && (rem.html.match(/Regards,/g) || []).length === 1 && /friendly reminder/.test(rem.html));

    // E11: the real quotation e-mail path, SMTP off (the bootstrap blanks it): the mail is built and logged.
    db.prepare(`INSERT INTO leads (id, name, company, phone, email, product, city, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('L-EL1', 'Ravi Kumar', 'EL Foods', '9448722820', 'buyer@example.test', 'Pouch Packing Machine', 'Bengaluru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(users.rajesh, Date.now(), Date.now());
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, base_selling_price, quantity, gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type, valid_till)
      VALUES ('QT-0007', 'L-EL1', 'Pouch Packing Machine', '590000', 'draft', ?, ?, 'not_required', 500000, 1, 500000, 0, 0, 500000, 18, 90000, 590000, 'machine_quotation', '2099-12-31')`).run(Date.now(), users.rajesh);
    server = await tb.startTestServer();
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(users.rajesh);
    const token = jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
    const res = await fetch(`${server.baseUrl}/api/quotations/QT-0007/send`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${token}` }, body: JSON.stringify({ channel: 'Email' }) });
    const body = await res.json().catch(() => ({}));
    const sends = db.prepare("SELECT delivery_status, delivery_mode FROM quotation_sends WHERE quotation_id = 'QT-0007'").all();
    check('E11 quotation e-mail send works with the branded e-mail (SMTP off here: recorded, not sent)', res.status === 201 && sends.length === 1, JSON.stringify({ s: res.status, e: body.error, sends }));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    // No process.exit(): the process ends once its handles close (an immediate exit trips a Windows libuv assertion).
    setTimeout(() => process.exit(process.exitCode), 5000).unref();
  }
})();
