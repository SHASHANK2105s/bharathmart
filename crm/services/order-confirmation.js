'use strict';
/**
 * Order confirmation (1 Dec 2026, owner: "once the quotation is finalised and the payment is made, a WhatsApp message to
 * the customer with all the details of the purchase, the specifications and the agreed terms, so no legal disputes
 * occur between my company and the clients").
 *
 * When Accounts verifies the FIRST payment of an order (the deal is final and money is in), the CRM writes one
 * Order Confirmation, OC-0001...:
 *   - an official PDF: customer, quotation / PO references, every machine with its specifications, quantity, price,
 *     GST and total, the customer's requirement, every payment received (date, mode, UTR), the balance and the payment
 *     schedule, the agreed delivery date, and the full terms & conditions (the same ones the quotation prints);
 *   - its SHA-256 fingerprint, printed on the PDF and stored, with the exact message text: what was sent cannot be
 *     changed afterwards (a resend makes a new version, the old one stays);
 *   - sent on WhatsApp (Cloud API template with the PDF when WA_TEMPLATE_ORDER is set, else the update template with a
 *     summary and the link; without the API a one-tap message for the salesman) and by e-mail with the PDF attached;
 *   - a page for the customer (/oc/<token>): "I confirm these details" or "Something is not right" with a note; name,
 *     time, IP and browser are recorded. A dispute alerts the salesman and the Super Admin at once.
 * The message asks the customer to report any difference within 3 days; otherwise the details stand as agreed.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');

const DISPUTE_DAYS = 3;
let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS order_confirmations (
    id TEXT PRIMARY KEY, order_id TEXT NOT NULL, lead_id TEXT, version INTEGER NOT NULL DEFAULT 1, token TEXT UNIQUE NOT NULL,
    content_json TEXT NOT NULL, message_text TEXT NOT NULL, pdf_file TEXT, sha256 TEXT NOT NULL, trigger TEXT,
    whatsapp_status TEXT, whatsapp_link TEXT, email_status TEXT, sent_by INTEGER, created_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent', responded_at INTEGER, responder_name TEXT, response_note TEXT, responder_ip TEXT, responder_agent TEXT, viewed_at INTEGER)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_order_conf_order ON order_confirmations(order_id)');
  ready = true;
}

const num = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');
const rs = (n) => `Rs. ${num(n)}`;
const day = (v) => { if (!v) return ''; const d = typeof v === 'number' || /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v).length === 10 ? `${v}T00:00:00+05:30` : v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }); };
const baseUrl = () => String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');

/** Everything the confirmation states, read once and frozen into content_json. */
function gather(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id) || {};
  const q = order.quote_id ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(order.quote_id) : null;
  let items = q ? db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id) : [];
  if (!items.length && order.order_items_json) { try { items = JSON.parse(order.order_items_json) || []; } catch (_) { items = []; } }
  if (!items.length) items = [{ item_name: order.item || (q && q.item) || 'Machine', quantity: order.quantity || 1, unit_price: order.base_selling_price || order.net_amount, discount_pct: order.discount_pct || 0, net_amount: order.net_amount, gst_pct: order.gst_pct, gst_amount: order.gst_amount, total_amount: order.total_amount }];
  const lines = items.map((it, i) => {
    const qty = Number(it.quantity) || 1; const unit = Number(it.unit_price) || 0; const disc = Number(it.discount_pct) || 0;
    const net = Number(it.net_amount) || Math.round(unit * qty * (1 - disc / 100)); const gstPct = Number(it.gst_pct != null ? it.gst_pct : 18);
    const gst = Number(it.gst_amount) || Math.round(net * gstPct / 100);
    return { no: i + 1, name: it.item_name || it.product_name || 'Machine', code: it.product_code || '', qty, unit_price: unit, discount_pct: disc,
      net, gst_pct: gstPct, gst, total: Number(it.total_amount) || net + gst,
      specs: String(it.description || '').split(/\r?\n/).map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean).slice(0, 12) };
  });
  const totals = { net: lines.reduce((a, l) => a + l.net, 0), gst: lines.reduce((a, l) => a + l.gst, 0) };
  totals.total = Number(order.total_amount) || totals.net + totals.gst;
  let pay = null; try { pay = require('./collections').summary(order); } catch (_) { pay = null; }
  const td = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(lead.id);
  let requirement = ''; try { const r = td && td.machine_requirement ? JSON.parse(td.machine_requirement) : null; if (r) requirement = require('./machine-match').summary(r); } catch (_) { requirement = ''; }
  const lhSvc = require('./quotation-letterhead'); const lh = lhSvc.get();
  const terms = (lh.terms || []).map(([k, v]) => [k, lhSvc.fill(v, lh)]);
  if (order.payment_terms) terms.unshift(['Payment terms agreed', String(order.payment_terms)]);
  const owner = lead.owner_id ? db.prepare('SELECT name, email, business_mobile_number FROM users WHERE id = ?').get(lead.owner_id) : null;
  return {
    order: { id: order.id, date: order.order_date || order.confirmed_at || order.updated_at, po_number: order.customer_po_number || '', po_date: order.customer_po_date || '',
      delivery_date: order.agreed_delivery_date || '', payment_terms: order.payment_terms || '' },
    quotation: q ? { id: q.id, version: q.version_number || 1, date: q.created_at } : null,
    customer: { name: lead.name || '', company: lead.company || '', phone: lead.phone || '', email: lead.email || '', gstin: lead.gstin || lead.gst_number || '',
      address: [lead.address, lead.city, lead.state, lead.pincode].filter(Boolean).join(', ') },
    seller: { company: lh.company_name || 'Technopac', address: (lh.address_lines || []).join(' '), gstin: lh.gstin || '', phone: lh.phone || '', email: lh.email || '' },
    salesman: owner ? { name: owner.name, phone: owner.business_mobile_number || '', email: owner.email || '' } : null,
    lines, totals, requirement,
    payments: pay ? { payable: pay.payable, received: pay.received, balance: pay.balance_due,
      ledger: (pay.ledger || []).map((p) => ({ date: p.payment_date || p.created_at, amount: Number(p.amount) || 0, method: p.payment_method || '', ref: p.reference_number || '', type: p.type || '' })),
      plan: (pay.plan || []).map((i) => ({ label: i.label, amount: i.amount, due: i.effective_due || i.due_date || i.milestone_label || '', status: i.status })) } : null,
    terms,
  };
}

function messageText(c, oc, link) {
  const L = [];
  L.push(`Order confirmation ${oc} for order ${c.order.id} - ${c.seller.company}`);
  L.push(`Dear ${c.customer.name || 'Customer'},`);
  L.push('Thank you for your order and payment. These are the details we have agreed:');
  c.lines.forEach((l) => L.push(`${l.no}. ${l.name} x ${l.qty}: ${rs(l.net)} + GST ${l.gst_pct}%${l.specs.length ? ` (${l.specs.filter((s) => /capacity|speed|range|output/i.test(s)).slice(0, 2).join('; ') || l.specs[0]})` : ''}`));
  L.push(`Total incl. GST: ${rs(c.totals.total)}`);
  if (c.payments) {
    const last = c.payments.ledger[c.payments.ledger.length - 1];
    L.push(`Received: ${rs(c.payments.received)}${last ? ` (latest ${rs(last.amount)} on ${day(last.date)}${last.method ? `, ${last.method}` : ''}${last.ref ? `, ref ${last.ref}` : ''})` : ''}. Balance: ${rs(c.payments.balance)}`);
  }
  if (c.order.po_number) L.push(`Your PO: ${c.order.po_number}${c.order.po_date ? ` dated ${day(c.order.po_date)}` : ''}`);
  const term = (k) => (c.terms.find(([t]) => t.toLowerCase() === k) || [])[1];
  L.push(`Delivery: ${c.order.delivery_date ? day(c.order.delivery_date) : (term('delivery') || 'as per terms')}`);
  if (c.order.payment_terms || term('payment')) L.push(`Payment: ${c.order.payment_terms || term('payment')}`);
  if (term('warranty period')) L.push(`Warranty: ${String(term('warranty period')).split('.')[0]}.`);
  L.push(link ? `Full order confirmation with all specifications and terms: ${link}` : 'The full order confirmation with all specifications and terms is attached to our e-mail.');
  L.push(`Please check every detail. If anything differs from what was agreed, tell us within ${DISPUTE_DAYS} days${link ? ' using the link' : ''}; otherwise these details stand as agreed.`);
  return L.join('\n');
}

function buildPdf(c, oc, version, createdAt) {
  return new Promise((resolve, reject) => {
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `Order confirmation ${oc}`, Author: c.seller.company } });
    const chunks = []; doc.on('data', (d) => chunks.push(d)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const L = 40; const W = doc.page.width - 80; const navy = '#0f1b3d'; const grey = '#5a6478';
    const ensure = (h) => { if (doc.y + h > doc.page.height - 60) doc.addPage(); };
    const h2 = (t) => { ensure(40); doc.moveDown(0.6); doc.fillColor(navy).font('Helvetica-Bold').fontSize(11).text(t, L); doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).strokeColor('#d5dde8').stroke(); doc.moveDown(0.4); };
    const kv = (k, v) => { if (!v) return; ensure(16); doc.fillColor(grey).font('Helvetica').fontSize(9).text(`${k}: `, L, doc.y, { continued: true }).fillColor('#111').text(String(v)); };
    // Header
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(16).text(c.seller.company, L, 40);
    doc.fillColor(grey).font('Helvetica').fontSize(8.5).text([c.seller.address, c.seller.gstin ? `GSTIN ${c.seller.gstin}` : '', [c.seller.phone, c.seller.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n'), L, doc.y + 2, { width: W * 0.62 });
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(14).text('ORDER CONFIRMATION', L, 40, { width: W, align: 'right' });
    doc.fillColor('#111').font('Helvetica').fontSize(9).text(`${oc}${version > 1 ? ` (version ${version})` : ''}\nDate: ${day(createdAt)}\nOrder: ${c.order.id}`, L, 60, { width: W, align: 'right' });
    doc.y = Math.max(doc.y, 110);
    h2('Customer');
    kv('Name', c.customer.name); kv('Company', c.customer.company); kv('Address', c.customer.address); kv('GSTIN', c.customer.gstin); kv('Phone', c.customer.phone); kv('E-mail', c.customer.email);
    h2('References');
    kv('Order', `${c.order.id}${c.order.date ? ` dated ${day(c.order.date)}` : ''}`);
    if (c.quotation) kv('Quotation', `${c.quotation.id} (revision ${c.quotation.version}) dated ${day(c.quotation.date)}`);
    kv('Customer PO', c.order.po_number ? `${c.order.po_number}${c.order.po_date ? ` dated ${day(c.order.po_date)}` : ''}` : '');
    kv('Agreed delivery', c.order.delivery_date ? day(c.order.delivery_date) : '');
    if (c.salesman) kv('Your contact', [c.salesman.name, c.salesman.phone].filter(Boolean).join(', '));
    h2('Machines and specifications (amounts in INR)');
    c.lines.forEach((l) => {
      ensure(60);
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(10).text(`${l.no}. ${l.name}${l.code ? `  (${l.code})` : ''}`, L);
      doc.font('Helvetica').fontSize(9).fillColor('#111').text(`Quantity ${l.qty}  ·  Unit price ${num(l.unit_price)}${l.discount_pct ? `  ·  Discount ${(+l.discount_pct).toFixed(2)}%` : ''}  ·  Amount ${num(l.net)}  ·  GST ${l.gst_pct}% ${num(l.gst)}  ·  Total ${num(l.total)}`, L + 12, doc.y + 1, { width: W - 12 });
      l.specs.forEach((sp) => { ensure(14); doc.fillColor(grey).text(`•  ${sp}`, L + 12, doc.y, { width: W - 12 }); });
      doc.moveDown(0.4);
    });
    ensure(50);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(navy).text(`Amount ${num(c.totals.net)}   ·   GST ${num(c.totals.gst)}   ·   TOTAL ${num(c.totals.total)}`, L, doc.y, { width: W, align: 'right' });
    if (c.requirement) { h2("Customer's requirement (as recorded)"); doc.font('Helvetica').fontSize(9).fillColor('#111').text(c.requirement, L, doc.y, { width: W }); }
    if (c.payments) {
      h2('Payments');
      c.payments.ledger.forEach((p) => { ensure(14); doc.font('Helvetica').fontSize(9).fillColor('#111').text(`${day(p.date)}  ·  ${num(p.amount)}  ·  ${[p.type, p.method, p.ref ? `ref ${p.ref}` : ''].filter(Boolean).join(', ')}`, L, doc.y); });
      ensure(16); doc.font('Helvetica-Bold').fontSize(9.5).text(`Received ${num(c.payments.received)} of ${num(c.payments.payable)}  ·  Balance ${num(c.payments.balance)}`, L, doc.y + 2);
      if (c.payments.plan.length) { doc.moveDown(0.3); doc.font('Helvetica').fontSize(9).fillColor(grey).text('Payment schedule:', L); c.payments.plan.forEach((i) => { ensure(14); doc.fillColor('#111').text(`${i.label}: ${num(i.amount)}  ·  due ${/^\d+$/.test(String(i.due)) ? day(i.due) : (i.due || 'on milestone')}  ·  ${String(i.status).replace(/_/g, ' ')}`, L + 12, doc.y); }); }
    }
    h2('Terms and conditions agreed');
    c.terms.forEach(([k, v]) => { ensure(28); doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#111').text(`${k}: `, L, doc.y, { continued: true, width: W }).font('Helvetica').text(String(v), { width: W }); doc.moveDown(0.15); });
    h2('Confirmation');
    doc.font('Helvetica').fontSize(9).fillColor('#111').text(`This document records the order exactly as agreed between ${c.seller.company} and the customer, after the customer's payment. Please check every detail. If anything differs from what was agreed, tell us within ${DISPUTE_DAYS} days of receiving it (reply on the confirmation link, WhatsApp or e-mail). Otherwise these details, specifications and terms stand as agreed by both parties.`, L, doc.y, { width: W });
    doc.moveDown(1.2); doc.font('Helvetica-Bold').text(`For ${c.seller.company}`, L); doc.font('Helvetica').fillColor(grey).fontSize(8).text('Computer-generated document; no signature needed.', L);
    // Footer on every page: document id (the fingerprint of the file is kept by the CRM and shown on the confirmation page).
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // writing inside the bottom margin must not open a new page
      doc.font('Helvetica').fontSize(7.5).fillColor(grey).text(`${oc} · Order ${c.order.id} · page ${i + 1} of ${range.count} · generated ${new Date(createdAt).toISOString()}`, L, doc.page.height - 40, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

const pdfDir = () => { const up = require('../config/uploads'); const d = up.uploadPath('order-confirmations'); fs.mkdirSync(d, { recursive: true }); return d; };
function pdfPath(row) { return path.join(require('../config/uploads').readPath('order-confirmations'), row.pdf_file); }

/**
 * Write and send one confirmation. opts: { trigger: 'payment_verified' | 'manual', force }.
 * Returns { status, body } like the other services.
 */
async function send(orderId, user, opts = {}) {
  ensureSchema();
  const prev = db.prepare('SELECT * FROM order_confirmations WHERE order_id = ? ORDER BY version DESC LIMIT 1').get(orderId);
  if (prev && !opts.force) return { status: 200, body: { already: true, confirmation: publicRow(prev) } };
  const c = gather(orderId);
  if (!c) return { status: 404, body: { error: 'Order not found' } };
  const version = prev ? prev.version + 1 : 1;
  const oc = db.nextSequentialId('order_confirmations', 'OC-');
  const token = crypto.randomBytes(18).toString('base64url');
  const createdAt = Date.now();
  const link = baseUrl() ? `${baseUrl()}/oc/${token}` : '';
  const text = messageText(c, oc, link);
  const pdf = await buildPdf(c, oc, version, createdAt);
  const sha = crypto.createHash('sha256').update(pdf).digest('hex');
  const file = `${oc}.pdf`; fs.writeFileSync(path.join(pdfDir(), file), pdf);
  db.prepare(`INSERT INTO order_confirmations (id, order_id, lead_id, version, token, content_json, message_text, pdf_file, sha256, trigger, sent_by, created_at, status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'sent')`).run(oc, orderId, null, version, token, JSON.stringify(c), text, file, sha, opts.trigger || 'manual', user ? user.id : null, createdAt);
  const order = db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(orderId);
  db.prepare('UPDATE order_confirmations SET lead_id = ? WHERE id = ?').run(order.lead_id, oc);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id) || {};
  const { sendEmail, sendWhatsApp, normalizeWaNumber, waTemplateFor } = require('./notify');
  const logMsg = (row) => { try { return require('./client-reminders').logOutboundMessage(row); } catch (_) { return null; } };
  const setMsg = (id, st, err) => { if (!id) return; try { db.prepare("UPDATE outbound_messages SET status = ?, error_message = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END WHERE id = ?").run(st, err || null, st, Date.now(), id); } catch (_) {} };
  const subject = `Order confirmation ${oc} for order ${orderId} - ${c.seller.company}`;
  const base = { template: 'order_confirmation', subject, body: text, entity_type: 'order', entity_id: orderId, lead_id: lead.id };
  const result = { whatsapp: { status: 'off' }, email: { status: 'off' } };
  // E-mail with the PDF.
  if (lead.email && /\S+@\S+\.\S+/.test(lead.email)) {
    const mid = logMsg({ ...base, channel: 'Email', recipient: lead.email.trim(), status: 'queued', delivery_mode: 'email' });
    try {
      const html = require('./email-layout').render({ kind: 'success', title: `Order confirmation ${oc}`, name: c.customer.name, company: c.seller.company,
        paragraphs: text.split('\n').slice(2), files: [{ name: file, size: pdf.length }], preheader: `Order ${orderId}: details, specifications and terms` });
      const r = await sendEmail({ to: lead.email.trim(), subject, text, html: html.html, attachments: [...(html.attachments || []), { filename: file, content: pdf, contentType: 'application/pdf' }] });
      result.email = { status: r && r.sent ? 'sent' : (r && r.mode === 'log' ? 'logged' : 'failed'), to: lead.email.trim(), reason: r && r.error };
      setMsg(mid, r && r.sent ? 'sent' : (r && r.error ? 'failed' : 'not_sent'), r && r.error);
    } catch (e) { result.email = { status: 'failed', reason: e.message }; setMsg(mid, 'failed', e.message); }
  } else result.email = { status: 'skipped', reason: 'No e-mail address on the enquiry' };
  // WhatsApp.
  const wa = normalizeWaNumber(lead.phone);
  if (lead.disposition === 'wrong_number') result.whatsapp = { status: 'skipped', reason: 'Inside Sales is verifying this number' };
  else if (!wa) result.whatsapp = { status: 'skipped', reason: 'No valid mobile number on the enquiry' };
  else if (Number(lead.opted_out) === 1) result.whatsapp = { status: 'skipped', reason: 'Customer opted out of messages' };
  else if (process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID) {
    const mid = logMsg({ ...base, channel: 'WhatsApp', recipient: wa, status: 'queued', delivery_mode: 'provider' });
    const params = [c.customer.name || 'Customer', text.split('\n').slice(2).join(' ')];
    const template = process.env.WA_TEMPLATE_ORDER ? { name: process.env.WA_TEMPLATE_ORDER, language: process.env.WA_TEMPLATE_LANG || 'en', params } : waTemplateFor('update', params);
    try {
      const r = await sendWhatsApp({ to: wa, message: text, template, document: process.env.WA_TEMPLATE_ORDER ? { buffer: pdf, filename: file, caption: subject } : undefined });
      result.whatsapp = { status: r && r.sent ? 'sent' : 'failed', to: wa, reason: r && r.error }; setMsg(mid, r && r.sent ? 'sent' : 'failed', r && r.error);
    } catch (e) { result.whatsapp = { status: 'failed', to: wa, reason: e.message }; setMsg(mid, 'failed', e.message); }
  } else {
    // No WhatsApp Business API yet: the salesman sends it from his own WhatsApp in one tap (free).
    logMsg({ ...base, channel: 'WhatsApp', recipient: wa, status: 'ready', delivery_mode: 'manual' });
    result.whatsapp = { status: 'ready', to: wa, link: `https://wa.me/${wa}?text=${encodeURIComponent(text)}` };
  }
  db.prepare('UPDATE order_confirmations SET whatsapp_status = ?, whatsapp_link = ?, email_status = ? WHERE id = ?').run(result.whatsapp.status, result.whatsapp.link || null, result.email.status, oc);
  if (user || lead.owner_id) db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run(lead.id, user ? user.id : lead.owner_id, 'note',
    `Order confirmation ${oc} (order ${orderId}${version > 1 ? `, version ${version}` : ''}) sent: WhatsApp ${result.whatsapp.status}, e-mail ${result.email.status}. Fingerprint ${sha.slice(0, 16)}…`, createdAt + 1);
  try { require('../routes/audit-log').audit(user ? user.id : null, 'order_confirmation_sent', 'order', orderId, { id: oc, version, sha256: sha, trigger: opts.trigger || 'manual', whatsapp: result.whatsapp.status, email: result.email.status }); } catch (_) {}
  return { status: 201, body: { confirmation: publicRow(db.prepare('SELECT * FROM order_confirmations WHERE id = ?').get(oc)), delivery: result, message: text, link } };
}

/** After a payment is verified: the first verified payment of an order sends the confirmation (once). */
function afterPaymentVerified(orderId, user) {
  try {
    ensureSchema();
    const paid = db.prepare('SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ?').get(orderId).n;
    if (paid < 1) return null;
    if (db.prepare('SELECT 1 FROM order_confirmations WHERE order_id = ? LIMIT 1').get(orderId)) return null;
    return send(orderId, user, { trigger: 'payment_verified' }).catch((e) => { console.warn('[order-confirmation]', e.message); return null; });
  } catch (e) { console.warn('[order-confirmation]', e.message); return null; }
}

function publicRow(r) {
  if (!r) return null;
  return { id: r.id, order_id: r.order_id, version: r.version, created_at: r.created_at, sha256: r.sha256, status: r.status, whatsapp_status: r.whatsapp_status,
    whatsapp_link: r.whatsapp_link, email_status: r.email_status, responded_at: r.responded_at, responder_name: r.responder_name, response_note: r.response_note, viewed_at: r.viewed_at, trigger: r.trigger,
    link: baseUrl() ? `${baseUrl()}/oc/${r.token}` : null };
}
function listFor(orderId) { ensureSchema(); return db.prepare('SELECT * FROM order_confirmations WHERE order_id = ? ORDER BY version DESC').all(orderId).map(publicRow); }
function byToken(token) { ensureSchema(); return db.prepare('SELECT * FROM order_confirmations WHERE token = ?').get(String(token || '')); }

/** The customer's answer: confirm, or dispute with a note. Only the latest version can be answered, once. */
function respond(token, input, meta) {
  const r = byToken(token); if (!r) return { status: 404, body: { error: 'This link is not valid.' } };
  const latest = db.prepare('SELECT id FROM order_confirmations WHERE order_id = ? ORDER BY version DESC LIMIT 1').get(r.order_id);
  if (latest.id !== r.id) return { status: 409, body: { error: 'A newer order confirmation was sent. Please open the latest one.' } };
  if (r.responded_at) return { status: 409, body: { error: `Already answered on ${day(r.responded_at)}.` } };
  const decision = input.decision === 'dispute' ? 'dispute' : input.decision === 'confirm' ? 'confirm' : null;
  if (!decision) return { status: 400, body: { error: 'Choose confirm or report a difference.' } };
  const name = String(input.name || '').replace(/[<>]/g, '').trim().slice(0, 80);
  const note = String(input.note || '').replace(/[<>]/g, '').trim().slice(0, 1000);
  if (name.length < 2) return { status: 400, body: { error: 'Type your name.' } };
  if (decision === 'dispute' && note.length < 5) return { status: 400, body: { error: 'Tell us what is different.' } };
  const now = Date.now(); const status = decision === 'confirm' ? 'confirmed' : 'disputed';
  db.prepare('UPDATE order_confirmations SET status = ?, responded_at = ?, responder_name = ?, response_note = ?, responder_ip = ?, responder_agent = ? WHERE id = ?')
    .run(status, now, name, note || null, String(meta.ip || '').slice(0, 64), String(meta.agent || '').slice(0, 300), r.id);
  // The history row needs a user: the enquiry's owner (the customer has no CRM account); the text says it was the customer.
  const ownerId = (db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(r.lead_id) || {}).owner_id || r.sent_by;
  if (ownerId) db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run(r.lead_id, ownerId, 'note',
    decision === 'confirm' ? `Customer confirmed order confirmation ${r.id} (${name})` : `Customer reported a difference on order confirmation ${r.id} (${name}): ${note}`, now);
  try { require('../routes/audit-log').audit(null, decision === 'confirm' ? 'order_confirmation_confirmed' : 'order_confirmation_disputed', 'order', r.order_id, { id: r.id, name, note, ip: meta.ip }); } catch (_) {}
  // Tell the salesman (and the Super Admin for a dispute).
  try {
    const lead = db.prepare('SELECT id, name, owner_id FROM leads WHERE id = ?').get(r.lead_id) || {};
    const notify = require('../routes/notifications').insertNotification;
    const to = new Set([lead.owner_id].filter(Boolean));
    if (decision === 'dispute') db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().forEach((u) => to.add(u.id));
    to.forEach((uid) => notify(decision === 'confirm' ? 'order_confirmation_confirmed' : 'order_confirmation_disputed', 0, { entity_id: `${r.id}:${uid}`, lead_id: lead.id, user_id: uid,
      title: decision === 'confirm' ? `Customer confirmed ${r.id} (order ${r.order_id})` : `Customer disputes ${r.id} (order ${r.order_id})`,
      message: decision === 'confirm' ? `${name} confirmed the order details, specifications and terms.` : `${name}: ${note} — call the customer and settle it before production.` }));
  } catch (_) { /* bell is best-effort */ }
  return { status: 200, body: { ok: true, status } };
}

module.exports = { ensureSchema, gather, messageText, buildPdf, send, afterPaymentVerified, listFor, byToken, respond, publicRow, pdfPath, DISPUTE_DAYS };
