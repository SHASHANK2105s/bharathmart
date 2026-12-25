'use strict';
/**
 * Customer thank-you / update messages after each step (owner, 3 Nov 2026): after a call (connected or missed), a
 * quotation sent, a visit booked, an order confirmed and a payment verified, the customer gets a short message.
 *
 *   E-mail    sent automatically through the configured SMTP account (free with a Gmail app password).
 *   WhatsApp  free mode: the message is prepared and the engineer sends it with one tap from their own WhatsApp
 *             (wa.me link, nothing to pay). When the WhatsApp Cloud API is configured it is sent automatically.
 *
 * Rules: the Super Admin can switch each message off and edit its wording (app_settings 'customer_touchpoints');
 * nothing to customers who opted out, nothing on a wrong number, one "missed call" message per customer per day, the
 * same step for the same record is never sent twice within 10 minutes. Every message is logged in outbound_messages
 * (template 'touchpoint_<event>'); the enquiry timeline is left to the step itself. Delivery never blocks or fails the step itself.
 */
const db = require('../db');
const { sendEmail, sendWhatsApp } = require('./notify');

const KEY = 'customer_touchpoints';
// call_missed_inbound (8 Nov 2026): the customer called the company number and nobody answered.
const EVENTS = ['call_connected', 'call_missed', 'call_missed_inbound', 'quotation_sent', 'visit_booked', 'order_confirmed', 'payment_received'];
const LABEL = {
  call_connected: 'After a call (connected)', call_missed: 'After a call (not connected)', call_missed_inbound: 'Customer called and nobody answered', quotation_sent: 'After a quotation is sent',
  visit_booked: 'After a visit is booked', order_confirmed: 'After an order is confirmed', payment_received: 'After a payment is verified',
};
// Placeholders: {customer} {engineer} {engineer_phone} {company} {product} {next_step} {quotation} {link} {follow_up}
// {visit_date} {purpose} {order} {amount}. A placeholder with no value is dropped with its sentence part.
const DEFAULTS = {
  enabled: true,
  channels: { email: true, whatsapp: true, reply_to_salesperson: true }, // replies to the salesperson's inbox (5 Nov 2026)
  events: {
    call_connected: { enabled: true, subject: 'Thank you for speaking with {company}',
      text: 'Dear {customer},\n\nThank you for speaking with {engineer} from {company} today. {next_step}\n\nFor any help, call or WhatsApp {engineer} on {engineer_phone}.' },
    call_missed: { enabled: true, subject: 'We tried to reach you - {company}',
      text: 'Dear {customer},\n\n{engineer} from {company} tried to call you today about your enquiry. {next_step}\n\nYou can also reach {engineer} on {engineer_phone}.' },
    call_missed_inbound: { enabled: true, subject: 'Sorry we missed your call - {company}',
      text: 'Dear {customer},\n\nThank you for calling {company}. Sorry we could not take your call just now. {engineer} will call you back shortly.\n\nYou can also reach {engineer} on {engineer_phone}.' },
    quotation_sent: { enabled: true, subject: 'Your quotation {quotation} from {company}',
      text: 'Dear {customer},\n\nThank you for your interest in {company}. Your quotation {quotation} for {product} has been shared with you. {link}\n\n{engineer} will call you on {follow_up} to answer any questions.' },
    visit_booked: { enabled: true, subject: 'Visit confirmed - {company}',
      text: 'Dear {customer},\n\nThank you for your time. {engineer} from {company} will visit you on {visit_date} for {purpose}.\n\nFor any change, call {engineer} on {engineer_phone}.' },
    order_confirmed: { enabled: true, subject: 'Thank you for your order {order} - {company}',
      text: 'Dear {customer},\n\nThank you for your order {order} for {product} with {company}. We will keep you updated on production and dispatch.\n\nYour contact: {engineer}, {engineer_phone}.' },
    payment_received: { enabled: true, subject: 'Payment received for order {order} - {company}',
      text: 'Dear {customer},\n\nWe have received your payment of Rs. {amount} for order {order}. Thank you.\n\nYour contact: {engineer}, {engineer_phone}.' },
  },
};
const SIGNATURE = '\n\nRegards,\n{company}';
const NOT_CONNECTED = ['rnr', 'switched_off', 'not_reachable', 'busy_callback', 'no_answer', 'followup_not_connected'];
const NEVER = ['wrong_number'];

function getConfig() {
  let saved = {};
  try { const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); if (row) saved = JSON.parse(row.value) || {}; } catch (_) { saved = {}; }
  const events = {};
  for (const e of EVENTS) events[e] = { ...DEFAULTS.events[e], ...((saved.events || {})[e] || {}) };
  return { enabled: saved.enabled === undefined ? DEFAULTS.enabled : !!saved.enabled, channels: { ...DEFAULTS.channels, ...(saved.channels || {}) }, events, labels: LABEL };
}

function saveConfig(input, userId) {
  const cur = getConfig();
  const events = {};
  for (const e of EVENTS) {
    const inp = ((input && input.events) || {})[e] || {};
    const text = inp.text === undefined ? cur.events[e].text : String(inp.text).trim().slice(0, 1500);
    const subject = inp.subject === undefined ? cur.events[e].subject : String(inp.subject).trim().slice(0, 200);
    if (!text) return { error: `${LABEL[e]}: the message cannot be empty` };
    events[e] = { enabled: inp.enabled === undefined ? cur.events[e].enabled : !!inp.enabled, subject, text };
  }
  const next = {
    enabled: input && input.enabled !== undefined ? !!input.enabled : cur.enabled,
    channels: { email: input && input.channels && input.channels.email !== undefined ? !!input.channels.email : cur.channels.email,
      whatsapp: input && input.channels && input.channels.whatsapp !== undefined ? !!input.channels.whatsapp : cur.channels.whatsapp,
      reply_to_salesperson: input && input.channels && input.channels.reply_to_salesperson !== undefined ? !!input.channels.reply_to_salesperson : cur.channels.reply_to_salesperson },
    events,
  };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(KEY, JSON.stringify(next), userId || null, Date.now());
  try { require('../routes/audit-log').audit(userId, 'customer_touchpoints_updated', 'app_settings', KEY, { enabled: next.enabled, channels: next.channels }); } catch (_) {}
  return { config: getConfig() };
}

/** 10-digit Indian mobile → 91XXXXXXXXXX for WhatsApp; null when it is not a usable number. */
function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return /^91[6-9]\d{9}$/.test(d) ? d : null;
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());

const IST = 5.5 * 3600 * 1000;
function when(ts) {
  if (!(Number(ts) > 0)) return '';
  const d = new Date(Number(ts) + IST);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0'); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
  return `${d.getUTCDate()} ${mon} at ${h}:${m} ${ap}`;
}
function day(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return '';
  return `${Number(m[3])} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1]} ${m[1]}`;
}

/** Fills placeholders; a sentence whose placeholder has no value is left out instead of showing a gap. */
function fill(template, vars) {
  const filled = String(template).split('\n').map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => {
    const keys = [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]);
    return keys.every((k) => vars[k] !== undefined && vars[k] !== null && String(vars[k]).trim() !== '');
  }).map((s) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k]))).join(' ')).join('\n');
  return filled.replace(/\n{3,}/g, '\n\n').trim();
}

// The branded e-mail for each step (services/email-layout.js): headline, detail card and "What happens next".
// The message itself is the Super Admin's editable wording; the greeting, contact and sign-off come from the layout.
const firstUp = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const EMAIL_LOOK = {
  call_connected: (v) => ({ kind: 'call', title: 'Thank you for speaking with us!', facts: [],
    steps: [v.engineer ? `For anything you need, reply to this e-mail or call ${v.engineer}${v.engineer_phone ? ` on ${v.engineer_phone}` : ''}.` : 'For anything you need, reply to this e-mail.'] }),
  call_missed: (v) => ({ kind: 'notice', title: 'Sorry we missed you', facts: [],
    steps: ['We will try to reach you again soon.', v.engineer && v.engineer_phone ? `Or call ${v.engineer} on ${v.engineer_phone} at a time that suits you.` : 'Or reply to this e-mail with a good time to call.'] }),
  call_missed_inbound: (v) => ({ kind: 'notice', title: 'Sorry we missed your call', facts: [],
    steps: [v.engineer ? `${v.engineer} will call you back shortly.` : 'We will call you back shortly.', v.engineer && v.engineer_phone ? `Or call ${v.engineer} on ${v.engineer_phone}.` : 'Or reply to this e-mail with a good time to call.'] }),
  quotation_sent: (v, files) => ({ kind: 'info', title: 'Your quotation is ready',
    facts: [{ label: 'Quotation No.', value: v.quotation }, { label: 'Machine', value: v.product }],
    steps: [files.length ? 'Review the attached quotation and its terms.' : 'Review the quotation we shared with you.', 'To go ahead or ask for a change, reply to this e-mail or call your contact.'],
    button: v.link ? { label: 'View Proposal Online', url: v.link } : null }),
  visit_booked: (v) => ({ kind: 'calendar', title: 'Your visit is confirmed',
    facts: [{ label: 'Visit date', value: v.visit_date }, { label: 'Purpose', value: firstUp(v.purpose) }],
    steps: ['Please keep your product, pack size and output details ready for the meeting.', v.engineer ? `If the date does not suit you, call ${v.engineer}${v.engineer_phone ? ` on ${v.engineer_phone}` : ''}.` : 'If the date does not suit you, reply to this e-mail.'] }),
  order_confirmed: (v) => ({ kind: 'success', title: 'Thank you for your order!',
    facts: [{ label: 'Order ID', value: v.order }, { label: 'Machine', value: v.product }],
    steps: ['We will keep you updated on production and dispatch.', v.order ? `Please quote order ${v.order} in any message to us.` : null] }),
  payment_received: (v) => ({ kind: 'success', title: 'Payment received - thank you!',
    facts: [{ label: 'Order ID', value: v.order }, { label: 'Amount received', value: v.amount ? `\u20B9${v.amount}` : '', big: true }],
    steps: [v.order ? `Your payment is recorded against order ${v.order}.` : 'Your payment is recorded.', 'Please keep this e-mail as our acknowledgement.'] }),
};
function emailFor(event, vars, body, files = []) {
  const look = (EMAIL_LOOK[event] || EMAIL_LOOK.call_connected)(vars, files);
  const parts = String(body).split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
    .filter((x) => !/^Dear\b/i.test(x) && !/^Your contact:/i.test(x) && !/^Regards,/i.test(x) && !/^For any (help|change), call\b/i.test(x) && !/^You can also reach\b/i.test(x))
    // The button already carries the link: no bare URL in the body (the plain-text copy keeps it).
    .map((x) => x.replace(/\bRs\. ?/g, '\u20B9').split(look.button ? look.button.url : '\u0000').join('').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);
  return require('./email-layout').render({ ...look, name: vars.customer, paragraphs: parts, company: vars.company, files,
    contact: vars.engineer ? { name: vars.engineer, phone: vars.engineer_phone } : null, preheader: look.title });
}

function companyName() {
  try { const lh = require('./quotation-letterhead').get(); if (lh && lh.company_name) return lh.company_name; } catch (_) {}
  return 'Technopac';
}

function recentlySent(leadId, event, entityId, windowMs) {
  try {
    return !!db.prepare(`SELECT 1 FROM outbound_messages WHERE lead_id = ? AND template = ? AND (? IS NULL OR entity_id = ?) AND created_at > ? LIMIT 1`)
      .get(leadId, `touchpoint_${event}`, entityId, entityId, Date.now() - windowMs);
  } catch (_) { return false; }
}

function log(row) {
  try { return require('./client-reminders').logOutboundMessage(row); } catch (_) { return null; }
}
function setStatus(id, status, error) {
  if (!id) return;
  try { db.prepare('UPDATE outbound_messages SET status = ?, error_message = ?, sent_at = CASE WHEN ? = \'sent\' THEN ? ELSE sent_at END WHERE id = ?').run(status, error || null, status, Date.now(), id); } catch (_) {}
}

/**
 * Prepares and sends the message for one step. Returns what happened, for the screen:
 *   { event, message, email: { status, to, reason }, whatsapp: { status, to, link, reason } }
 * status: sent | sending | ready (WhatsApp one-tap) | skipped | off.  `delivery` resolves when the e-mail is done.
 */
function notifyCustomer(event, ctx = {}) {
  const out = { event, email: { status: 'off' }, whatsapp: { status: 'off' } };
  let delivery = Promise.resolve();
  try {
    if (!EVENTS.includes(event)) return out;
    const cfg = getConfig();
    const ev = cfg.events[event];
    if (!cfg.enabled || !ev.enabled) return out;
    const lead = ctx.lead || (ctx.leadId ? db.prepare('SELECT * FROM leads WHERE id = ?').get(ctx.leadId) : null);
    if (!lead) return out;
    if (Number(lead.opted_out) === 1) { out.email = out.whatsapp = { status: 'skipped', reason: 'Customer opted out of messages' }; return out; }
    if ((event === 'call_missed' || event === 'call_missed_inbound') && recentlySent(lead.id, event, null, 20 * 3600 * 1000)) {
      out.email = out.whatsapp = { status: 'skipped', reason: 'Already sent a missed-call message to this customer today' }; return out;
    }
    if (recentlySent(lead.id, event, ctx.entityId || null, 10 * 60 * 1000)) {
      out.email = out.whatsapp = { status: 'skipped', reason: 'Already sent for this step' }; return out;
    }
    const eng = ctx.engineer || (lead.owner_id ? db.prepare('SELECT name, email, business_mobile_number FROM users WHERE id = ?').get(lead.owner_id) : null) || {};
    const company = companyName();
    const vars = {
      customer: lead.name || lead.company || 'Customer', company, product: ctx.product || lead.product || '',
      engineer: eng.name || '', engineer_phone: eng.business_mobile_number || '', next_step: ctx.next_step || '',
      quotation: ctx.quotation || '', link: ctx.link || '', follow_up: ctx.follow_up || '', visit_date: ctx.visit_date || '',
      purpose: ctx.purpose || 'the visit', order: ctx.order || '', amount: ctx.amount || '',
    };
    const text = fill(ev.text + SIGNATURE, vars);
    const subject = fill(ev.subject, vars) || `Message from ${company}`;
    out.message = text;
    const base = { template: `touchpoint_${event}`, subject, body: text, entity_type: ctx.entityType || 'lead', entity_id: ctx.entityId || lead.id, lead_id: lead.id };

    // E-mail: automatic.
    if (!cfg.channels.email) out.email = { status: 'off' };
    else if (ctx.skipEmail) out.email = { status: 'skipped', reason: ctx.skipEmail };
    else if (!validEmail(lead.email)) out.email = { status: 'skipped', reason: 'No e-mail address on the enquiry' };
    else {
      const id = log({ ...base, channel: 'Email', recipient: lead.email.trim(), status: 'queued', delivery_mode: 'email' });
      // 18 Dec 2026 (Batch 1, B5): without an e-mail account nothing can leave this server, so say so at once.
      out.email = require('./notify').emailConfigured() ? { status: 'sending', to: lead.email.trim() }
        : { status: 'not_sent', to: lead.email.trim(), reason: 'the e-mail account is not connected on this server' };
      const mail = emailFor(event, vars, fill(ev.text, vars), (ctx.attachments || []).map((f) => ({ name: f.filename, size: f.content ? f.content.length : 0 })));
      delivery = sendEmail({ to: lead.email.trim(), subject, text, html: mail.html, attachments: [...mail.attachments, ...(ctx.attachments || [])], ...require('./notify').replyToFor(eng) })
        .then((r) => { const st = r && r.sent ? 'sent' : (r && r.error ? 'failed' : 'not_sent'); setStatus(id, st, r && r.error); out.email.status = st; if (r && r.mode === 'log') out.email.reason = 'E-mail is not configured on this server (logged only)'; if (r && r.error) out.email.reason = r.error; })
        .catch((e) => { setStatus(id, 'failed', e.message); out.email.status = 'failed'; out.email.reason = e.message; });
    }

    // WhatsApp: automatic with the Cloud API, otherwise one tap from the engineer's WhatsApp (free).
    const wa = waNumber(lead.phone);
    if (!cfg.channels.whatsapp) out.whatsapp = { status: 'off' };
    else if (ctx.skipWhatsApp) out.whatsapp = { status: 'skipped', reason: ctx.skipWhatsApp };
    else if (NEVER.includes(ctx.disposition) || lead.disposition === 'wrong_number') out.whatsapp = { status: 'skipped', reason: 'Inside Sales is verifying this number' };
    else if (!wa) out.whatsapp = { status: 'skipped', reason: 'No valid mobile number on the enquiry' };
    else if (process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID) {
      const id = log({ ...base, channel: 'WhatsApp', recipient: wa, status: 'queued', delivery_mode: 'provider' });
      out.whatsapp = { status: 'sending', to: wa };
      const p = sendWhatsApp({ to: wa, message: text, template: require('./notify').waTemplateFor('update', [vars.customer, fill(ev.text, vars).replace(/^Dear[^\n]*\n+/, '')]) }).then((r) => { const st = r && r.sent ? 'sent' : 'failed'; setStatus(id, st, r && r.error); out.whatsapp.status = st; if (r && r.error) out.whatsapp.reason = r.error; })
        .catch((e) => { setStatus(id, 'failed', e.message); out.whatsapp.status = 'failed'; });
      delivery = Promise.all([delivery, p]);
    } else {
      log({ ...base, channel: 'WhatsApp', recipient: wa, status: 'ready', delivery_mode: 'manual' });
      out.whatsapp = { status: 'ready', to: wa, link: `https://wa.me/${wa}?text=${encodeURIComponent(text)}` };
    }

  } catch (e) {
    console.warn('[customer-touchpoints]', e.message);
  }
  Object.defineProperty(out, 'delivery', { value: delivery, enumerable: false });
  return out;
}

/** The call outcome decides the message: connected → thank you; not connected → we tried to reach you. */
function afterCall(lead, disposition, callbackTs, userId) {
  if (!disposition || NEVER.includes(disposition)) return null;
  const missed = NOT_CONNECTED.includes(disposition);
  let next = '';
  if (Number(callbackTs) > Date.now()) next = `We will call you again on ${when(callbackTs)}.`;
  else if (['quote_required', 'quotation_requested'].includes(disposition)) next = 'We are preparing your quotation and will share it shortly.';
  else if (missed) next = 'We will try again soon.';
  if (['not_interested', 'already_purchased'].includes(disposition)) next = 'Thank you for letting us know. We are here whenever you need us.';
  if (disposition === 'order_confirmed') next = 'Thank you for confirming your order. We will share the order confirmation and next steps shortly.';
  if (disposition === 'payment_done') next = 'Thank you for your payment. Our accounts team will confirm it shortly.';
  if (disposition === 'payment_promised') next = Number(callbackTs) > Date.now() ? `Thank you. As agreed, we look forward to your payment on ${when(callbackTs)}.` : 'Thank you. We look forward to your payment.';
  if (disposition === 'payment_issue') next = 'Thank you for telling us. Our team will look into it and get back to you.';
  return notifyCustomer(missed ? 'call_missed' : 'call_connected', { lead, next_step: next, disposition, userId });
}

module.exports = { KEY, EVENTS, DEFAULTS, getConfig, saveConfig, notifyCustomer, afterCall, waNumber, fill, when, day, emailFor };
