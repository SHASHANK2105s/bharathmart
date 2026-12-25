'use strict';
/**
 * Customer messages after each step (owner, 3 Nov 2026): call connected / missed, quotation sent, visit booked, order
 * confirmed, payment verified. Checks the wording, the one-tap WhatsApp link (free mode), the e-mail, the safeguards
 * (opt-out, wrong number, one missed-call message a day, no repeat of the same step) and the Super Admin settings.
 * Isolated database; outbound channels are off, so nothing leaves the machine (e-mail goes to the log).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'customer-messages', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now();
const SE = users.rajesh; const SA = users.admin;
const IST = 5.5 * 3600e3;
const dayPlus = (n) => new Date(now + n * 86400e3 + IST).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function lead(id, extra = {}) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, email, product, city, state, branch, status, owner_id, created_at, assigned_at, opted_out)
    VALUES (?, ?, ?, ?, ?, 'Pouch Packing Machine', 'Bengaluru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?, ?)`)
    .run(id, extra.name || `${id} Customer`, `${id} Foods`, extra.phone === undefined ? '9448722820' : extra.phone, extra.email === undefined ? 'buyer@example.test' : extra.email,
      SE, now - 3600e3, now - 3600e3, extra.optedOut ? 1 : 0);
}
const msgs = (leadId) => db.prepare("SELECT channel, template, status, recipient, body, subject FROM outbound_messages WHERE lead_id = ? AND template LIKE 'touchpoint_%' ORDER BY created_at").all(leadId);
const callLog = (leadId, body) => call('POST', `/api/leads/${leadId}/call-log`, { direction: 'Outgoing', ...body }, SE);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    require('../services/collections').ensureSchema();
    db.prepare("UPDATE users SET name = 'Arjun Rao', business_mobile_number = '9000011111' WHERE id = ?").run(SE);
    lead('L-CM1', { name: 'Ravi Kumar' }); lead('L-CM2'); lead('L-CM3', { optedOut: true }); lead('L-CM4', { email: '' }); lead('L-CM5'); lead('L-CM6'); lead('L-CM7');
    // Since 11 Dec 2026 a Sales Engineer must be checked in before the CRM accepts calls (fixture alignment, 18 Dec 2026).
    tb.checkInToday(db, [SE]);
    // Since 11 Dec 2026 a sales visit needs the customer's requirement on file (services/customer-requirement.js).
    db.prepare("INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES ('L-CM6','250 g pouches','40 packs per minute','submitted',?,?)").run(now, now);
    server = await tb.startTestServer();

    // ---------------------------------------------------------------- A. after a call
    const cb = new Date(now + 26 * 3600e3).toISOString();
    let r = await callLog('L-CM1', { disposition: 'interested_followup', callback_at: cb, remarks: 'wants a demo' });
    const m = (r.body || {}).customer_message || {};
    check('A1 connected call: the response carries the customer message (call_connected)', r.status === 201 && m.event === 'call_connected', JSON.stringify({ status: r.status, event: m.event }));
    check('A2 the message thanks the customer by name, names the engineer and the next call time, ends with the company',
      /Dear Ravi Kumar/.test(m.message || '') && /Thank you for speaking with Arjun Rao from Technopac today\./.test(m.message || '') && /We will call you again on \d+ \w{3} at \d+:\d\d (am|pm)\./.test(m.message || '')
      && /9000011111/.test(m.message || '') && /Regards,\nTechnopac$/.test(m.message || ''), JSON.stringify(m.message));
    check('A3 WhatsApp free mode: a one-tap link to 91 + the customer number with the message typed',
      m.whatsapp && m.whatsapp.status === 'ready' && m.whatsapp.link.startsWith('https://wa.me/919448722820?text=') && decodeURIComponent(m.whatsapp.link.split('text=')[1]) === m.message, JSON.stringify(m.whatsapp && { s: m.whatsapp.status, to: m.whatsapp.to }));
    // 18 Dec 2026 (Sales Engineer Batch 1, B5): with no e-mail account connected nothing can leave, so the answer says
    // "not sent" with the reason at once instead of "sending"; with an account it is "sending" until the server accepts it.
    check('A4 e-mail is addressed to the customer and its true state is reported (no mail account here: not sent, with the reason)', m.email && m.email.to === 'buyer@example.test' && (process.env.SMTP_HOST ? ['sending', 'sent'].includes(m.email.status) : m.email.status === 'not_sent' && /not connected/.test(m.email.reason || '')), JSON.stringify(m.email));
    await sleep(500);
    const logged = msgs('L-CM1');
    check('A5 both are logged (e-mail + WhatsApp, template touchpoint_call_connected); with no mail server here the e-mail is "not_sent", never "sent"',
      logged.length === 2 && logged.every((x) => x.template === 'touchpoint_call_connected') && logged.find((x) => x.channel === 'Email').status === 'not_sent' && logged.find((x) => x.channel === 'WhatsApp').status === 'ready',
      JSON.stringify(logged.map((x) => [x.channel, x.status])));
    check('A6 the e-mail subject is the friendly one', (logged.find((x) => x.channel === 'Email') || {}).subject === 'Thank you for speaking with Technopac');

    r = await callLog('L-CM2', { disposition: 'rnr', callback_at: new Date(now + 3 * 3600e3).toISOString() });
    const missed = (r.body || {}).customer_message || {};
    check('A7 not connected (RNR): "tried to call you" with the next try', missed.event === 'call_missed' && /tried to call you today about your enquiry\./.test(missed.message || '') && /We will call you again on/.test(missed.message || ''), JSON.stringify(missed.message));
    r = await callLog('L-CM2', { disposition: 'switched_off', callback_at: new Date(now + 5 * 3600e3).toISOString() });
    const missed2 = (r.body || {}).customer_message || {};
    check('A8 a second missed call the same day sends nothing more (one missed-call message a day)', missed2.email.status === 'skipped' && missed2.whatsapp.status === 'skipped' && msgs('L-CM2').length === 2, JSON.stringify(missed2.email));

    r = await callLog('L-CM5', { disposition: 'wrong_number' });
    check('A9 wrong number: no message at all', r.status === 201 && r.body.customer_message === null && msgs('L-CM5').length === 0);
    r = await callLog('L-CM3', { disposition: 'interested' });
    check('A10 customer who opted out: nothing sent, the reason is given', r.body.customer_message.email.status === 'skipped' && /opted out/.test(r.body.customer_message.email.reason) && msgs('L-CM3').length === 0);
    r = await callLog('L-CM4', { disposition: 'interested' });
    check('A11 no e-mail on the enquiry: e-mail skipped with the reason, WhatsApp still offered', r.body.customer_message.email.status === 'skipped' && /No e-mail/.test(r.body.customer_message.email.reason) && r.body.customer_message.whatsapp.status === 'ready');

    // ---------------------------------------------------------------- B. visit, order, payment
    r = await call('POST', '/api/hrms/visits', { lead_id: 'L-CM6', scheduled_date: dayPlus(2), purpose: 'Machine demo', visit_type: 'sales_field' }, SE);
    const vm = (r.body || {}).customer_message || {};
    const [y, mo, d] = dayPlus(2).split('-');
    check('B1 visit booked: the customer is told the date and the purpose', r.status === 201 && vm.event === 'visit_booked'
      && vm.message.includes(`will visit you on ${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mo) - 1]} ${y} for machine demo.`), JSON.stringify({ status: r.status, msg: vm.message }));
    r = await call('POST', '/api/hrms/visits', { lead_id: 'L-CM6', scheduled_date: dayPlus(2), purpose: 'Machine demo', visit_type: 'sales_field' }, SE);
    check('B2 booking the same visit again sends nothing', r.body && !r.body.customer_message);

    db.prepare(`INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, confirmation_status) VALUES ('ORD-CM1', 'L-CM7', 'Pouch Packing Machine', '500000', 590000, 'Order Received', ?, 'pending')`).run(now);
    require('./_bootstrap').givePaymentPlan('ORD-CM1'); // D1 (13 Dec 2026): confirmation needs a payment plan
    r = await call('POST', '/api/orders/ORD-CM1/confirm', null, SA);
    const om = (r.body || {}).customer_message || {};
    check('B3 order confirmed by the Super Admin: thank-you for the order', r.status === 200 && om.event === 'order_confirmed' && /Thank you for your order ORD-CM1 for Pouch Packing Machine with Technopac\./.test(om.message || ''), JSON.stringify({ s: r.status, m: om.message }));
    const rep = db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, status, reported_by, reported_at)
      VALUES ('ORD-CM1', 150000, ?, 'NEFT', 'UTR123', 'pending', ?, ?)`).run(now, SE, now);
    r = await call('POST', `/api/collections/reports/${rep.lastInsertRowid}/review`, { decision: 'verify' }, SA);
    const pm = (r.body || {}).customer_message || {};
    check('B4 payment verified: the customer is told the amount received', r.status === 200 && pm.event === 'payment_received' && /received your payment of Rs\. 1,50,000 for order ORD-CM1/.test(pm.message || ''), JSON.stringify({ s: r.status, m: pm.message, e: r.body && r.body.error }));

    // ---------------------------------------------------------------- D. quotation shared on WhatsApp
    const lh = { company_name: 'CM Test Traders', address_lines: ['1, Test Road,', 'Bengaluru - 560 058, Karnataka'], state: 'Karnataka', gstin: '29AAACT1234A1ZX', email: 'sales@example.test', phone: '9000000000',
      works_city: 'Bengaluru', ref_prefix: 'CM/Q-', signatory_name: 'A. Tester', signatory_title: 'Director' };
    check('D0 setup: test letterhead completed', (await call('PUT', '/api/settings/quotation-letterhead', lh, SA)).status === 200);
    lead('L-CMQ', { name: 'Suresh' });
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, base_selling_price, quantity, gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type, valid_till)
      VALUES ('Q-CM1', 'L-CMQ', 'Pouch Packing Machine', '500000', 'draft', ?, ?, 'not_required', 500000, 1, 500000, 0, 0, 500000, 18, 90000, 590000, 'machine_quotation', '2099-12-31')`).run(now, SE);
    r = await call('POST', '/api/quotations/Q-CM1/send', { channel: 'WhatsApp', delivery: 'manual' }, SE);
    const qm = (r.body || {}).customer_message || {};
    check('D1 quotation shared on WhatsApp: thank-you names the quotation and the follow-up call, from the letterhead company', r.status === 201 && qm.event === 'quotation_sent'
      && /Thank you for your interest in CM Test Traders\. Your quotation Q-CM1 for Pouch Packing Machine has been shared with you\./.test(qm.message || '') && /will call you on \d+ \w{3} at/.test(qm.message || ''), JSON.stringify({ s: r.status, m: qm.message, e: r.body && r.body.error }));
    check('D2 no second WhatsApp (the quotation itself went on WhatsApp); the e-mail copy goes out', qm.whatsapp && qm.whatsapp.status === 'skipped' && qm.email && qm.email.to === 'buyer@example.test' && qm.email.status !== 'skipped'
      && db.prepare("SELECT COUNT(*) n FROM outbound_messages WHERE lead_id = 'L-CMQ' AND template = 'touchpoint_quotation_sent' AND channel = 'Email'").get().n === 1, JSON.stringify({ wa: qm.whatsapp, email: qm.email }));

    // ---------------------------------------------------------------- C. Super Admin settings
    r = await call('GET', '/api/settings/customer-messages', null, SE);
    check('C1 a Sales Engineer cannot read or change the message settings (403)', r.status === 403);
    r = await call('GET', '/api/settings/customer-messages', null, SA);
    // 8 Nov 2026: + call_missed_inbound (the customer called and nobody answered), 7 steps (was 6).
    check('C2 the Super Admin sees every step with its wording, and the channel modes', r.status === 200 && Object.keys(r.body.events).length === 7 && 'call_missed_inbound' in r.body.events && r.body.whatsapp_mode === 'one_tap' && r.body.email_configured === false);
    r = await call('PUT', '/api/settings/customer-messages', { events: { call_connected: { text: '  ' } } }, SA);
    check('C3 an empty message is refused (400)', r.status === 400);
    r = await call('PUT', '/api/settings/customer-messages', { events: { call_connected: { enabled: false }, call_missed: { text: 'Hello {customer}, sorry we missed you. {next_step}' } } }, SA);
    check('C4 the Super Admin switches one message off and rewrites another', r.status === 200 && r.body.events.call_connected.enabled === false);
    lead('L-CM8'); lead('L-CM9', { name: 'Meena' });
    r = await callLog('L-CM8', { disposition: 'interested' });
    check('C5 a switched-off message is not sent', r.body.customer_message.email.status === 'off' && r.body.customer_message.whatsapp.status === 'off' && msgs('L-CM8').length === 0);
    r = await callLog('L-CM9', { disposition: 'no_answer' });
    // 18 Dec 2026: an unanswered call now gets an automatic next try, so {next_step} names that time.
    check('C6 the rewritten wording is used', /^Hello Meena, sorry we missed you\. We will (try again soon|call you again on \d{1,2} \w{3} at \d{1,2}:\d{2} [ap]m)\./.test(r.body.customer_message.message || ''), JSON.stringify(r.body.customer_message.message));
    r = await call('PUT', '/api/settings/customer-messages', { enabled: false }, SA);
    lead('L-CM10');
    r = await callLog('L-CM10', { disposition: 'no_answer' });
    check('C7 the master switch off: nothing to any customer', r.body.customer_message.email.status === 'off' && msgs('L-CM10').length === 0);
    check('C8 nothing left the machine: no message is marked "sent" on a server without a mail account',
      db.prepare("SELECT COUNT(*) n FROM outbound_messages WHERE template LIKE 'touchpoint_%' AND status = 'sent'").get().n === 0);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
