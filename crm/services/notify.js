// Real email/WhatsApp delivery for customer-facing sends (currently only the quotation
// "send" action). Both functions fall back to a console log when unconfigured, so the app
// keeps working with zero setup — set the env vars below to switch a channel to live delivery.
let nodemailer;
try { nodemailer = require('nodemailer'); } catch (e) { /* not installed in this environment */ }

const SMTP_CONNECTION_TIMEOUT_MS = 15_000;
const SMTP_GREETING_TIMEOUT_MS = 15_000;
const SMTP_SOCKET_TIMEOUT_MS = 60_000;
const WHATSAPP_REQUEST_TIMEOUT_MS = 15_000;

let emailTransport = null;
function getEmailTransport() {
  if (emailTransport) return emailTransport;
  if (!nodemailer || !process.env.SMTP_HOST) return null;
  emailTransport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  });
  return emailTransport;
}

// Reply-To the salesperson (owner, 5 Nov 2026): customer e-mails still go out from the company account (one mailbox,
// its daily limit), but the customer's reply lands in the salesperson's own inbox and the sender shows as
// "Rajesh Kumar | MR TRADERS (Technopac)". Setup > Customer messages > "Replies go to the salesperson" switches it off.
const VALID_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const addressOf = (v) => { const m = /<([^>]+)>/.exec(String(v || '')); return String(m ? m[1] : v || '').trim().toLowerCase(); };
/** person { name, email } -> { replyTo, fromName } for sendEmail, or {} when off / not usable. */
function replyToFor(person) {
  if (!person || !VALID_EMAIL.test(String(person.email || '').trim())) return {};
  try { const tp = require('./customer-touchpoints').getConfig(); if (tp.channels && tp.channels.reply_to_salesperson === false) return {}; } catch (_) { /* default on */ }
  const email = String(person.email).trim();
  if (email.toLowerCase() === addressOf(process.env.SMTP_FROM || process.env.SMTP_USER)) return {};
  return { replyTo: { name: String(person.name || '').trim() || email, address: email }, fromName: String(person.name || '').trim() || null };
}
function brand() {
  try { const lh = require('./quotation-letterhead').get(); return require('./email-layout').brandName(lh && lh.company_name); } catch (_) { return 'Technopac'; }
}

// Live send failures tell IT, then Super Admin (services/system-failure-alerts.js, 17 Dec 2026); never blocks a send.
function failureAlerts(source, err) {
  try { const a = require('./system-failure-alerts'); if (err) a.noteFailure(source, err); else a.noteSuccess(source); } catch (_) { /* optional */ }
  // 23 Dec 2026 (Inside Sales Batch D): a live send the provider accepted (or refused) is the evidence for the status.
  try { require('./integration-health').record(source === 'email_send' ? 'email_smtp' : source, !err, err ? `send failed: ${err.message || err}` : 'message accepted by the provider'); } catch (_) { /* optional */ }
}

// sendEmail({to, subject, text, html, attachments, replyTo, fromName}) -> {sent, mode: 'live'|'log', error?}
// html: the branded layout (services/email-layout.js); text stays as the plain-text copy for every mail app.
// replyTo / fromName: from replyToFor(salesperson); the sending address itself never changes.
async function sendEmail({ to, subject, text, html, attachments, replyTo, fromName, headers }) {
  const transport = getEmailTransport();
  if (!transport || !to) {
    console.log(`[EMAIL:log] to=${to || '(no email on file)'} subject="${subject}" [attachments: ${attachments?.length || 0}]${replyTo ? ` reply-to=${replyTo.address || replyTo}` : ''} — ${text}`);
    return { sent: false, mode: 'log' };
  }
  try {
    const sender = process.env.SMTP_FROM || process.env.SMTP_USER;
    await transport.sendMail({
      from: fromName ? { name: `${fromName} | ${brand()}`, address: addressOf(sender) } : sender,
      to,
      subject,
      text,
      ...(html ? { html } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...(headers && Object.keys(headers).length ? { headers } : {}),
      attachments: attachments || [],
    });
    failureAlerts('email_send', null);
    return { sent: true, mode: 'live' };
  } catch (e) {
    console.log(`[EMAIL:error] to=${to} — ${e.message}`);
    failureAlerts('email_send', e);
    return { sent: false, mode: 'log', error: e.message };
  }
}

// WhatsApp Cloud API (4 Nov 2026: templates and documents).
//   to        any Indian number form (9448722820, 09448722820, +91 94487 22820) becomes 919448722820
//   template  { name, language, params: [..], document: {id, filename} } - Meta-approved template; business-started
//             messages need one. Parameters are flattened to one line (Meta refuses new lines in parameters).
//   document  { buffer, filename, caption } - uploaded to WhatsApp first, then sent as a document message (or as the
//             template's document header when a template is given).
//   message   plain text (only delivered inside the 24-hour window after the customer's last message).
// WA_API_BASE can point the calls elsewhere (tests use a local stand-in); default https://graph.facebook.com/v20.0.
function normalizeWaNumber(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return /^91[6-9]\d{9}$/.test(d) ? d : (/^\d{11,15}$/.test(d) && !d.startsWith('91') ? d : null);
}
const flat = (s) => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 1000);
function waTemplateFor(kind, params) {
  const name = kind === 'quotation' ? process.env.WA_TEMPLATE_QUOTATION : process.env.WA_TEMPLATE_UPDATE;
  return name ? { name, language: process.env.WA_TEMPLATE_LANG || 'en', params } : null;
}

async function uploadWaMedia(buffer, filename, mime = 'application/pdf') {
  const base = process.env.WA_API_BASE || 'https://graph.facebook.com/v20.0';
  const fd = new FormData();
  fd.append('messaging_product', 'whatsapp');
  fd.append('type', mime);
  fd.append('file', new Blob([buffer], { type: mime }), filename);
  const res = await fetch(`${base}/${process.env.WA_PHONE_NUMBER_ID}/media`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WA_ACCESS_TOKEN}` }, body: fd, signal: AbortSignal.timeout(WHATSAPP_REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`WhatsApp media upload responded ${res.status}`);
  const j = await res.json();
  if (!j || !j.id) throw new Error('WhatsApp media upload returned no id');
  return j.id;
}

function numberBeingVerified(number) {
  try {
    const ten = String(number).replace(/\D/g, '').slice(-10);
    return ten.length === 10 && require('../db').prepare("SELECT phone FROM leads WHERE disposition = 'wrong_number' AND COALESCE(status,'') NOT IN ('won','lost')").all()
      .some((l) => String(l.phone || '').replace(/\D/g, '').slice(-10) === ten);
  } catch (_) { return false; }
}
// sendWhatsApp({to, message, template, document}) -> {sent, mode: 'live'|'log', kind?, error?}
async function sendWhatsApp({ to, message, template, document }) {
  const token = process.env.WA_ACCESS_TOKEN;
  const phoneId = process.env.WA_PHONE_NUMBER_ID;
  const number = normalizeWaNumber(to);
  // 18 Dec 2026 (D4): nothing goes to a customer number that Inside Sales is verifying, whichever screen or job sends it.
  if (number && numberBeingVerified(number)) return { sent: false, mode: 'blocked', error: 'Inside Sales is verifying this number; WhatsApp starts again when it is confirmed or corrected.' };
  if (!token || !phoneId || !number) {
    console.log(`[WHATSAPP:log] to=${number || to || '(no phone on file)'} — ${message || (template && template.name) || ''}`);
    return { sent: false, mode: 'log', ...(to && !number ? { error: 'Not a valid mobile number' } : {}) };
  }
  const base = process.env.WA_API_BASE || 'https://graph.facebook.com/v20.0';
  try {
    let mediaId = null;
    if (document && document.buffer) mediaId = await uploadWaMedia(document.buffer, document.filename || 'document.pdf');
    let payload;
    if (template && template.name) {
      const components = [];
      if (mediaId) components.push({ type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename: document.filename || 'document.pdf' } }] });
      if (template.params && template.params.length) components.push({ type: 'body', parameters: template.params.map((p) => ({ type: 'text', text: flat(p) || '-' })) });
      payload = { type: 'template', template: { name: template.name, language: { code: template.language || 'en' }, components } };
    } else if (mediaId) {
      payload = { type: 'document', document: { id: mediaId, filename: document.filename || 'document.pdf', caption: flat(document.caption || message || '').slice(0, 1000) || undefined } };
    } else {
      payload = { type: 'text', text: { body: String(message || '') } };
    }
    const res = await fetch(`${base}/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: number, ...payload }),
      signal: AbortSignal.timeout(WHATSAPP_REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`WhatsApp API responded ${res.status}`);
    failureAlerts('whatsapp', null);
    return { sent: true, mode: 'live', kind: payload.type };
  } catch (e) {
    console.log(`[WHATSAPP:error] to=${number} — ${e.message}`);
    failureAlerts('whatsapp', e);
    return { sent: false, mode: 'log', error: e.message };
  }
}

/** True when an e-mail account is connected, so sendEmail can really send (otherwise it only logs). */
const emailConfigured = () => Boolean(nodemailer && process.env.SMTP_HOST);
module.exports = { emailConfigured, sendEmail, sendWhatsApp, normalizeWaNumber, waTemplateFor, replyToFor };
