'use strict';
/**
 * One way to send a customer (and the salesman) a message about something done for them (1 Dec 2026, owner: send the
 * appointment / AMC / spare parts / PO acknowledgement to the customer). E-mail when an address is on file (through
 * services/notify.js: logged only, nothing leaves, when SMTP is not configured), plus a ready WhatsApp text and wa.me link
 * the salesman taps. Every send is logged in outbound_messages when that log exists.
 */
const db = require('../db');

const validEmail = (e) => /^\S+@\S+\.\S+$/.test(String(e || '').trim());
function waLink(phone, text) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  const to = d.length === 10 ? `91${d}` : d;
  return to ? { to, link: `https://wa.me/${to}?text=${encodeURIComponent(text)}` } : null;
}
function company() {
  try { const lh = require('./quotation-letterhead').get(); if (lh && lh.company_name) return lh.company_name; } catch (_) { /* default */ }
  return 'Technopac';
}

/**
 * send({ lead, subject, title, lines, user, entity_type, entity_id, template, alsoSalesman })
 * -> { email: 'sent' | 'logged' | 'no_email' | 'failed', salesman_email, whatsapp: { to, link, text } | null }
 */
async function send(o) {
  const { sendEmail } = require('./notify');
  const lead = o.lead || {}; const lines = (o.lines || []).filter(Boolean);
  const name = lead.name || 'Sir / Madam'; const me = (o.user && o.user.name) || company();
  const text = [`Dear ${name},`, '', ...lines, '', `Regards,`, `${me}`, company()].join('\n');
  const html = (() => {
    try { return require('./email-layout').render({ kind: 'success', title: o.title || o.subject, name, company: company(), paragraphs: lines, preheader: o.subject }); }
    catch (_) { return null; }
  })();
  const out = { email: 'no_email', salesman_email: 'skipped', whatsapp: null };
  const log = (row) => { try { return require('./client-reminders').logOutboundMessage(row); } catch (_) { return null; } };
  if (validEmail(lead.email)) {
    try {
      const r = await sendEmail({ to: String(lead.email).trim(), subject: o.subject, text, html: html || undefined });
      out.email = r && r.sent ? 'sent' : 'logged';
      log({ channel: 'Email', recipient: String(lead.email).trim(), template: o.template || 'customer_message', subject: o.subject, body: text, entity_type: o.entity_type, entity_id: o.entity_id, lead_id: lead.id, status: r && r.sent ? 'sent' : 'logged', delivery_mode: 'email' });
    } catch (_) { out.email = 'failed'; }
  }
  if (o.alsoSalesman && o.user && validEmail(o.user.email)) {
    try {
      const st = [`Booked for ${lead.company || lead.name || lead.id}:`, '', ...lines].join('\n');
      const r = await sendEmail({ to: o.user.email, subject: `[Copy] ${o.subject}`, text: st });
      out.salesman_email = r && r.sent ? 'sent' : 'logged';
    } catch (_) { out.salesman_email = 'failed'; }
  }
  // D4 (18 Dec 2026): no WhatsApp link while Inside Sales is verifying this number.
  const wa = lead.disposition === 'wrong_number' ? null : waLink(lead.phone, text);
  if (wa) out.whatsapp = { ...wa, text };
  try {
    if (lead.id && o.user) db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run(lead.id, o.user.id, 'note', `Sent to the customer: ${o.subject}${out.email === 'sent' ? ' (e-mail sent)' : ''}`, Date.now());
  } catch (_) { /* the message is sent either way */ }
  return out;
}

module.exports = { send, waLink, validEmail };
