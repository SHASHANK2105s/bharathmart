'use strict';

/**
 * Open items closed on 17 Nov 2026, API level on an isolated database:
 *   A. Pay by UPI on the proforma invoice
 *      - only the Super Admin sets the UPI ID / payee / limit; a malformed UPI ID and an impossible limit are refused;
 *      - no UPI ID: nothing changes (no UPI line, no link);
 *      - amount due within the limit: the WhatsApp text carries a upi:// tap-to-pay link with the exact amount, the
 *        payee and the PI number; above the limit: it says pay by NEFT / RTGS instead (no link);
 *      - the PI PDF still builds with the UPI line.
 *   B. The 9 am daily summary carries the Sales report figures (conversions as a count, money received, no answer 3+,
 *      not interested yesterday with the main reason), equal to the Sales report.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'upi-and-daily-brief', isolate: true });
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
async function call(method, route, body, userId, raw) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now(); const DAY = 24 * 3600e3;
const SE = users.rajesh; const ADMIN = users.admin;
const lead = (id, extra = {}) => db.prepare(`INSERT INTO leads (id, name, company, phone, state, status, owner_id, disposition, disposition_updated_at, created_at)
  VALUES (?, ?, ?, '9876500088', 'Karnataka', ?, ?, ?, ?, ?)`).run(id, `${id} Buyer`, `${id} Foods`, extra.status || 'quoted', SE, extra.disposition || null, extra.dispAt || null, now - 5 * DAY);
const quote = (id, leadId, base) => db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, base_selling_price, quantity,
  gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type)
  VALUES (?, ?, 'Band sealer', ?, 'sent', ?, ?, 'not_required', ?, 1, ?, 0, 0, ?, 18, ?, ?, 'machine_quotation')`).run(id, leadId, String(base), now - DAY, SE, base, base, base, base * 0.18, base * 1.18);

(async () => {
  try {
    server = await tb.startTestServer();
    const ship = 'Buyer Foods, 16/403 Main Road, Bengaluru 560001, Ph: 9876500088';
    lead('ENQ-UPI-S'); quote('Q-UPI-S', 'ENQ-UPI-S', 50000);    // small: within the UPI limit
    lead('ENQ-UPI-B'); quote('Q-UPI-B', 'ENQ-UPI-B', 500000);   // big: above it
    const small = (await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-UPI-S', consignee: ship }, SE)).body.proforma;
    const big = (await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-UPI-B', consignee: ship }, SE)).body.proforma;

    // ---------------------------------------------------------------- A. UPI
    let r = await call('POST', `/api/proforma-invoices/${small.id}/send`, { channel: 'whatsapp' }, SE);
    check('A1 no UPI ID set: nothing changes (no UPI link in the message)', r.status === 200 && !/upi:\/\//.test(r.body.whatsapp_text) && r.body.upi === null, r.body && r.body.whatsapp_text);

    const se = await call('PUT', '/api/proforma-invoices/settings', { upi_id: 'technopac@okhdfcbank' }, SE);
    const badId = await call('PUT', '/api/proforma-invoices/settings', { upi_id: 'not a upi id' }, ADMIN);
    const badMax = await call('PUT', '/api/proforma-invoices/settings', { upi_id: 'technopac@okhdfcbank', upi_max_amount: 0 }, ADMIN);
    r = await call('PUT', '/api/proforma-invoices/settings', { upi_id: 'Technopac@OKHDFCBANK', upi_payee_name: 'Technopac Machines', upi_max_amount: 100000 }, ADMIN);
    check('A2 only the Super Admin sets UPI (403 for a salesman); a malformed UPI ID or a zero limit is refused (400); saved in lower case',
      se.status === 403 && badId.status === 400 && badMax.status === 400 && r.status === 200 && r.body.settings.upi_id === 'technopac@okhdfcbank' && r.body.settings.upi_max_amount === 100000,
      `${se.status} ${badId.status} ${badMax.status} ${r.status} ${r.body && JSON.stringify(r.body.settings && r.body.settings.upi_id)}`);

    r = await call('POST', `/api/proforma-invoices/${small.id}/send`, { channel: 'whatsapp' }, SE);
    const link = (String(r.body.whatsapp_text).match(/upi:\/\/pay\?\S+/) || [])[0] || '';
    const q = new URLSearchParams(link.split('?')[1] || '');
    const due = small.balance;
    check('A3 within the UPI limit: a tap-to-pay link with the exact amount due, the payee and the PI number',
      r.status === 200 && q.get('pa') === 'technopac@okhdfcbank' && q.get('pn') === 'Technopac Machines' && Number(q.get('am')) === Number(due.toFixed(2)) && q.get('cu') === 'INR' && /PI\/MAC\/0001/.test(q.get('tn')),
      JSON.stringify({ link, due }));
    r = await call('POST', `/api/proforma-invoices/${big.id}/send`, { channel: 'whatsapp' }, SE);
    check('A4 above the UPI limit: no link; the message says pay by NEFT / RTGS', r.status === 200 && !/upi:\/\//.test(r.body.whatsapp_text) && /NEFT \/ RTGS/.test(r.body.whatsapp_text) && r.body.upi.over_limit === true, r.body && r.body.whatsapp_text);
    const pdf = await call('GET', `/api/proforma-invoices/${small.id}/pdf`, null, SE, true);
    check('A5 the PI PDF still builds with the UPI line', pdf.status === 200 && pdf.buf.slice(0, 4).toString() === '%PDF', `status=${pdf.status} bytes=${pdf.buf.length}`);
    const pi = require('../services/proforma-invoice');
    const cancelled = pi.upiPayment({ ...pi.view(pi.get(small.id)), status: 'cancelled' });
    check('A6 a cancelled PI never offers UPI', cancelled === null);

    // ---------------------------------------------------------------- B. daily summary
    db.prepare(`INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, confirmation_status, confirmed_at) VALUES ('ORD-UPI-1', 'ENQ-UPI-S', 'Band sealer', '50000', 59000, 'Order Received', ?, 'confirmed', ?)`).run(now - 3 * DAY, now - 3 * DAY);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_date, created_at) VALUES ('ORD-UPI-1', 20000, 'advance', ?, ?)").run(now - 2 * DAY, now - 2 * DAY);
    const IST = 5.5 * 3600e3; const ymid = Date.parse(`${new Date(now + IST - DAY).toISOString().slice(0, 10)}T12:00:00+05:30`);
    lead('ENQ-UPI-NI', { status: 'lost', disposition: 'not_interested', dispAt: ymid });
    db.prepare('INSERT INTO lead_activity_events (lead_id, event_type, user_id, channel, notes, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('ENQ-UPI-NI', 'customer_responded', SE, 'Call', 'Outgoing Call: Not Interested [Reason: Bought from another supplier]', JSON.stringify({ disposition: 'not_interested', loss_reason: 'Bought from another supplier' }), ymid);
    const brief = require('../services/daily-brief').build(now);
    const sheet = (await call('GET', '/api/reports/sales-sheet', null, ADMIN)).body.totals;
    check('B1 the 9 am summary carries the Sales report figures, equal to the Sales report: conversions as a count, money received, no answer 3+',
      brief.sales && brief.sales.conversions === sheet.conversions && brief.sales.payment_received === sheet.payment_received
        && new RegExp(`Till now: ${sheet.conversions} conversion`).test(brief.text) && /Not answered 3\+ times in a row:/.test(brief.text) && !/conversion rate|%/.test(brief.text.split('Till now')[1] || ''),
      brief.text.split('\n').filter((l) => /Till now|Not answered/.test(l)).join(' | '));
    check('B2 not interested yesterday is counted with the main reason the salesman gave', /Not interested yesterday: 1 \(main reason: Bought from another supplier\)/.test(brief.text), brief.text.split('\n').find((l) => /Not interested yesterday/.test(l)));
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
