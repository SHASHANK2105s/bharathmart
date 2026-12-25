'use strict';
/**
 * Order confirmation (1 Dec 2026, owner: "once the quotation is finalised and the payment is made, a WhatsApp message to
 * the customer with all the details of the purchase, the specifications and the agreed terms, so no legal disputes").
 * Isolated DB / server, real flow: quotation (machine with specifications) -> accepted -> order -> the salesman records
 * the advance -> Accounts verifies it -> the confirmation is written and sent automatically, once.
 * Proves: the PDF is stored and its SHA-256 matches; the message has the machine, totals, payment, delivery and terms;
 * WhatsApp is a one-tap message without the API; the customer page shows specifications and terms; a dispute alerts
 * the salesman and the Super Admin; only the latest version can be answered; a resend needs a reason; a salesman who
 * cannot see the order gets nothing.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'order-confirmation', isolate: true });
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const fs = require('fs');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; const text = await res.text(); try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, body: data };
}
async function report(orderId, fields, uid) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const waitFor = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 200)); } return null; };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const acc = users.accounts; const otherSe = users.seKA; const now = Date.now();
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get();
  const SA = sa ? sa.id : db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Owner','owner@oc.test','x','admin','super_admin','all_india','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today(), now, now);
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-OC-1','Ravi Kumar','OC Spices','9876598801','ravi@ocspices.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, now);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, description, is_active, created_at)
    VALUES ('OC-VFFS', 'OC Auger VFFS Machine', 'Packing Machines', 500000, 0, 15, 18, 'Auger filler for powder\nSS 304 contact parts', 1, ?)`).run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', APP_BASE_URL: 'https://crm.example.test' } });

  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-OC-1', items: [{ product_code: 'OC-VFFS', item_name: 'OC Auger VFFS Machine', quantity: 1,
    description: 'Auger filler for powder\nSS 304 contact parts\nCapacity: 500 g, 1 kg\nSpeed: 20 per minute' }] }, se);
  const qid = q.body.id || (q.body.quotation && q.body.quotation.id);
  await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const won = await json('POST', `/api/quotations/${qid}/win`, {}, se);
  const oid = won.body.order_id;
  db.prepare("UPDATE orders SET customer_po_number = 'PO-778', customer_po_date = ?, agreed_delivery_date = '2027-02-15' WHERE id = ?").run(today(), oid);
  check('setup: quotation accepted, order created', !!oid, JSON.stringify(won.body).slice(0, 200));

  const before = await json('POST', `/api/order-confirmations/${oid}/send`, {}, se);
  check('no confirmation before a verified payment (409)', before.status === 409 && before.body.code === 'NO_VERIFIED_PAYMENT', String(before.status));
  // Bank payments need an active company bank account (collections rule, 12 Dec 2026); fictional account.
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Confirmation test account', 'Test Bank', '112233445577', 'TEST0001234', 'active', ?, ?)").run(acc, Date.now());
  const rep = await report(oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-OC-001', payment_date: today(), notes: 'Advance' }, se);
  check('a recorded (not yet verified) payment sends nothing', rep.status === 201 && !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'order_confirmations'").get()
    || !db.prepare('SELECT 1 FROM order_confirmations WHERE order_id = ?').get(oid), `${rep.status}`);
  const ver = await json('POST', `/api/collections/reports/${rep.body.report_id}/review`, { decision: 'verify', note: 'Matched in bank' }, acc);
  const oc1 = await waitFor(() => { try { const r = db.prepare('SELECT * FROM order_confirmations WHERE order_id = ?').get(oid); return r && r.whatsapp_status ? r : null; } catch (_) { return null; } });
  check('Accounts verifies the advance -> order confirmation OC-0001 is written automatically', ver.status === 200 && oc1 && oc1.id === 'OC-0001' && oc1.trigger === 'payment_verified', `${ver.status} ${oc1 && oc1.id}`);
  if (!oc1) return;
  const file = require('../services/order-confirmation').pdfPath(oc1);
  const pdf = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
  check('the PDF is stored and its SHA-256 fingerprint matches the one recorded', pdf.length > 1000 && pdf.slice(0, 4).toString() === '%PDF' && crypto.createHash('sha256').update(pdf).digest('hex') === oc1.sha256, `${pdf.length} bytes`);
  const t = oc1.message_text;
  check('the message has the machine, specs, total incl. GST, payment received with UTR, balance, PO, delivery date, payment and warranty terms and the link',
    /OC Auger VFFS Machine x 1/.test(t) && /Capacity: 500 g, 1 kg/.test(t) && /Total incl\. GST: Rs\. 5,90,000/.test(t) && /UTR-OC-001/.test(t) && /Balance: Rs\. 3,54,000/.test(t)
      && /PO: PO-778/.test(t) && /Delivery: 15 Feb 2027/.test(t) && /Payment:/.test(t) && /Warranty:/.test(t) && t.includes(`https://crm.example.test/oc/${oc1.token}`) && /within 3 days/.test(t), t);
  check('without the WhatsApp API: a one-tap WhatsApp message for the salesman to the customer number; e-mail logged with the PDF', oc1.whatsapp_status === 'ready' && /wa\.me\/919876598801/.test(oc1.whatsapp_link || '') && ['logged', 'sent'].includes(oc1.email_status), `${oc1.whatsapp_status} ${oc1.email_status}`);
  const content = JSON.parse(oc1.content_json);
  check('the frozen content has the terms & conditions (warranty, cancellation, jurisdiction) and the payment ledger', content.terms.some(([k]) => /Warranty/.test(k)) && content.terms.some(([k]) => /Cancellation/.test(k)) && content.terms.some(([k]) => /Dispute/.test(k)) && content.payments.ledger.length === 1);

  const again = await json('POST', `/api/collections/reports/${(await report(oid, { amount: 10000, payment_method: 'UPI', reference_number: 'UTR-OC-002', payment_date: today() }, se)).body.report_id}/review`, { decision: 'verify' }, acc);
  await new Promise((r) => setTimeout(r, 800));
  check('a second verified payment does not send another confirmation', again.status === 200 && db.prepare('SELECT COUNT(*) n FROM order_confirmations WHERE order_id = ?').get(oid).n === 1);

  const outsider = await json('GET', `/api/order-confirmations/${oid}`, null, otherSe);
  check('a salesman who cannot see the order cannot see its confirmations', outsider.status === 403, String(outsider.status));
  const list = await json('GET', `/api/order-confirmations/${oid}`, null, se);
  check('the salesman sees the confirmation with its status and fingerprint', list.status === 200 && list.body.confirmations[0].id === 'OC-0001' && list.body.confirmations[0].sha256 === oc1.sha256);

  const page = await json('GET', `/oc/${oc1.token}`);
  check('the customer page shows the machine, specifications, payments, terms and the fingerprint (no sign-in)', page.status === 200 && /OC Auger VFFS Machine/.test(page.body) && /SS 304 contact parts/.test(page.body) && /UTR-OC-001/.test(page.body) && /Warranty/.test(page.body) && page.body.includes(oc1.sha256));
  const pdfRes = await fetch(`${server.baseUrl}/oc/${oc1.token}/pdf`);
  check('the customer can open the PDF', pdfRes.status === 200 && /pdf/.test(pdfRes.headers.get('content-type') || ''));
  const bad = await json('GET', '/oc/not-a-token');
  check('a wrong link shows nothing', bad.status === 404);

  const noNote = await json('POST', `/oc/${oc1.token}/respond`, { decision: 'dispute', name: 'Ravi' });
  check('reporting a difference needs a note', noNote.status === 400);
  const resendNoReason = await json('POST', `/api/order-confirmations/${oid}/send`, {}, se);
  check('a new version needs a reason', resendNoReason.status === 400 && resendNoReason.body.code === 'REASON_REQUIRED');
  const v2 = await json('POST', `/api/order-confirmations/${oid}/send`, { reason: 'Delivery date moved to March' }, se);
  check('a new version is OC-0002, version 2 (the old one stays)', v2.status === 201 && v2.body.confirmation.id === 'OC-0002' && v2.body.confirmation.version === 2 && db.prepare('SELECT COUNT(*) n FROM order_confirmations WHERE order_id = ?').get(oid).n === 2);
  const oldAns = await json('POST', `/oc/${oc1.token}/respond`, { decision: 'confirm', name: 'Ravi Kumar' });
  check('the old version can no longer be answered', oldAns.status === 409);
  const tok2 = db.prepare("SELECT token FROM order_confirmations WHERE id = 'OC-0002'").get().token;
  const dis = await json('POST', `/oc/${tok2}/respond`, { decision: 'dispute', name: 'Ravi Kumar', note: 'We agreed 2 years warranty' });
  const row2 = db.prepare("SELECT * FROM order_confirmations WHERE id = 'OC-0002'").get();
  const bellSa = db.prepare("SELECT * FROM notifications WHERE type = 'order_confirmation_disputed' AND user_id = ?").get(SA);
  const bellSe = db.prepare("SELECT * FROM notifications WHERE type = 'order_confirmation_disputed' AND user_id = ?").get(se);
  check('the customer reports a difference: saved with name and time; the salesman and the Super Admin are alerted', dis.status === 200 && row2.status === 'disputed' && row2.responder_name === 'Ravi Kumar' && row2.responded_at > 0 && !!bellSa && !!bellSe && /2 years warranty/.test(bellSa.message), JSON.stringify(dis.body));
  const twice = await json('POST', `/oc/${tok2}/respond`, { decision: 'confirm', name: 'Ravi Kumar' });
  check('an answer cannot be changed afterwards', twice.status === 409);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
