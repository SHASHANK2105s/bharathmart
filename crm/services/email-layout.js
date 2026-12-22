'use strict';
/**
 * Branded e-mail layout for every e-mail the CRM sends (owner, 3 Nov 2026: the format of the owner's sample,
 * "Your Appointment Letter - Welcome to Technopac").
 *
 *   logo on a curved band -> green/blue rule -> "Dear <name>," -> coloured headline -> message
 *   -> attached files (PDF card) -> details card -> "What happens next" numbered steps -> optional button
 *   -> italic automated-mail note with the contact -> "Regards," sign-off
 *   -> "THINKING BEYOND BOUNDARIES" rule, letterhead e-mail / phone / address, wave band
 *
 * Built for mail apps, not browsers: tables, inline styles, 600 px, no web fonts; logo and bands are inline (cid)
 * PNG attachments (public/img), so they show without "load images". A plain-text copy is always sent too.
 * Company details come only from the letterhead (Setup > Quotation letterhead); nothing is filled in when missing.
 */
const fs = require('fs');
const path = require('path');

const IMG = path.join(__dirname, '..', 'public', 'img');
const ART = {
  logo: { file: path.join(IMG, 'technopac_logo.png'), cid: 'technopac-logo@crm' },
  top: { file: path.join(IMG, 'email', 'email-top.png'), cid: 'technopac-top@crm' },
  rule: { file: path.join(IMG, 'email', 'email-divider.png'), cid: 'technopac-rule@crm' },
  bottom: { file: path.join(IMG, 'email', 'email-bottom.png'), cid: 'technopac-bottom@crm' },
};
const LOGO_CID = ART.logo.cid;

// Headline colour, panel tint and panel icon per kind of message.
const KINDS = {
  success: { head: '#15803d', panel: '#eaf7ef', ring: '#1f9d55', icon: '&#10004;' },
  info: { head: '#0b5ea8', panel: '#eaf3fb', ring: '#1d6fb8', icon: '&#128196;' },
  calendar: { head: '#0b5ea8', panel: '#eaf3fb', ring: '#1d6fb8', icon: '&#128197;' },
  call: { head: '#0f766e', panel: '#e8f6f4', ring: '#0f8a7e', icon: '&#128222;' },
  notice: { head: '#b45309', panel: '#fdf5e8', ring: '#c27803', icon: '&#128276;' },
};

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const has = (k) => fs.existsSync(ART[k].file);
function letterhead() {
  try { return require('./quotation-letterhead').get() || {}; } catch (_) { return {}; }
}
/** "MR TRADERS (Technopac)": the legal name with the brand, as on the owner's sample; the brand alone when unset. */
function brandName(company) {
  const c = String(company || '').trim();
  if (!c) return 'Technopac';
  return /technopac/i.test(c) ? c : `${c} (Technopac)`;
}
const fileSize = (n) => (!(n > 0) ? '' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * render({ kind, title, name, paragraphs, files: [{ name, size }], facts: [{ label, value, big }], steps: [text],
 *          button: { label, url }, contact: { name, phone }, company, preheader, footnote }) -> { html, text, attachments }
 */
function render(opts) {
  const o = opts || {};
  const k = KINDS[o.kind] || KINDS.info;
  const lh = letterhead();
  const company = o.company || lh.company_name || '';
  const brand = brandName(company);
  const paragraphs = (o.paragraphs || []).map((p) => String(p || '').trim()).filter(Boolean);
  const facts = (o.facts || []).filter((f) => f && f.value !== undefined && f.value !== null && String(f.value).trim() !== '');
  const steps = (o.steps || []).map((s) => String(s || '').trim()).filter(Boolean);
  const files = (o.files || []).filter((f) => f && f.name);
  const contact = o.contact && o.contact.name ? o.contact : null;
  const button = o.button && o.button.url && /^https?:\/\//i.test(o.button.url) ? o.button : null;
  const unsubscribeUrl = o.unsubscribeUrl && /^https?:\/\//i.test(o.unsubscribeUrl) ? o.unsubscribeUrl : null; // reminders only (7 Nov 2026)
  const address = (lh.address_lines || []).map((a) => String(a).replace(/[.,\s]+$/, '')).filter(Boolean).join(', ');
  const note = o.footnote || `This is an automated e-mail from ${brand}.${contact ? ` For assistance, contact ${contact.name}${contact.phone ? ` on ${contact.phone}` : ''}.` : ' For assistance, reply to this e-mail.'}`;
  const P = 'font-family:Segoe UI,Helvetica,Arial,sans-serif;';

  const fileCards = files.map((f) => `
    <tr><td style="padding:6px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d5dde5;border-radius:10px;">
        <tr><td width="64" align="center" style="padding:14px 0 14px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="width:40px;height:48px;background:#e5483b;border-radius:6px;color:#fff;font-size:12px;font-weight:700;${P}">${esc((path.extname(f.name).slice(1) || 'FILE').toUpperCase().slice(0, 4))}</td></tr></table>
        </td><td style="padding:14px 16px;${P}">
          <div style="font-size:16px;font-weight:700;color:#111827;word-break:break-all;">${esc(f.name)}</div>
          <div style="font-size:13px;color:#6b7280;padding-top:3px;">${esc([(path.extname(f.name).slice(1) || 'File').toUpperCase(), fileSize(f.size), 'attached'].filter(Boolean).join(' • '))}</div>
        </td></tr>
      </table>
    </td></tr>`).join('');

  const factRows = facts.map((f, i) => `
        <tr><td style="padding:10px 18px;${i ? 'border-top:1px solid #e3e8ee;' : ''}font-size:14px;color:#6b7280;${P}" width="42%">${esc(f.label)}</td>
          <td style="padding:10px 18px;${i ? 'border-top:1px solid #e3e8ee;' : ''}font-size:${f.big ? '20px' : '15px'};font-weight:700;color:${f.big ? k.head : '#111827'};${P}">${esc(f.value)}</td></tr>`).join('');

  const stepRows = steps.map((s, i) => `
            <tr><td valign="top" width="34" style="padding:5px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="width:24px;height:24px;border-radius:12px;background:#bfe8d7;color:#0f5132;font-size:13px;font-weight:700;${P}">${i + 1}</td></tr></table></td>
              <td style="padding:6px 0;font-size:15px;line-height:1.45;color:#1f2937;${P}">${esc(s)}</td></tr>`).join('');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting"><title>${esc(o.title || brand)}</title>
<style>@media (max-width:620px){.wrap{width:100%!important}.pad{padding-left:20px!important;padding-right:20px!important}.hide-sm{display:none!important}}</style>
</head>
<body style="margin:0;padding:0;background:#f1f4f7;">
<div style="display:none;max-height:0;overflow:hidden;color:#f1f4f7;">${esc(o.preheader || o.title || '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f7;"><tr><td align="center" style="padding:24px 10px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;border:1px solid #e3e8ee;border-radius:14px;overflow:hidden;">
  <tr><td align="center" style="padding:26px 24px 10px;${has('top') ? `background-image:url(cid:${ART.top.cid});background-repeat:no-repeat;background-position:top right;background-size:600px 85px;` : ''}">
    ${has('logo') ? `<img src="cid:${ART.logo.cid}" width="260" alt="${esc(brand)}" style="display:block;width:260px;max-width:72%;height:auto;border:0;">` : `<div style="font-size:28px;font-weight:700;color:#0b5ea8;${P}">${esc(brand)}</div>`}
  </td></tr>
  <tr><td class="pad" style="padding:8px 36px 0;">${has('rule') ? `<img src="cid:${ART.rule.cid}" width="528" height="2" alt="" style="display:block;width:100%;height:2px;border:0;">` : '<div style="height:2px;background:#1f9d55;"></div>'}</td></tr>
  <tr><td class="pad" style="padding:26px 40px 0;${P}">
    ${o.name ? `<div style="font-size:23px;font-weight:700;color:#111827;line-height:1.3;">Dear ${esc(o.name)},</div>` : ''}
    ${o.title ? `<div style="font-size:23px;font-weight:700;color:${k.head};line-height:1.3;padding-top:6px;">${esc(o.title)}</div>` : ''}
    <div style="padding-top:12px;">${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.6;color:#1f2937;">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>
  </td></tr>
  ${files.length ? `<tr><td class="pad" style="padding:4px 40px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${fileCards}</table></td></tr>` : ''}
  ${facts.length ? `<tr><td class="pad" style="padding:8px 40px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e8ee;border-radius:10px;background:#fafbfc;">${factRows}</table>
  </td></tr>` : ''}
  ${steps.length ? `<tr><td class="pad" style="padding:12px 40px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${k.panel};border-radius:12px;"><tr>
      <td class="hide-sm" width="78" align="center" valign="middle" style="padding:16px 0 16px 14px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="width:52px;height:52px;border:3px solid ${k.ring};border-radius:12px;font-size:24px;color:${k.ring};${P}">${k.icon}</td></tr></table>
      </td>
      <td class="hide-sm" width="1" style="padding:16px 0;"><div style="width:1px;height:64px;background:#b9d9cd;"></div></td>
      <td style="padding:14px 20px;${P}">
        <div style="font-size:19px;font-weight:700;color:${k.head};padding-bottom:4px;">${esc(o.stepsTitle || 'What happens next')}</div>
        <table role="presentation" cellpadding="0" cellspacing="0">${stepRows}</table>
      </td></tr></table>
  </td></tr>` : ''}
  ${button ? `<tr><td align="center" style="padding:18px 40px 2px;">
    <a href="${esc(button.url)}" style="display:inline-block;background:#0b5ea8;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none;padding:13px 30px;border-radius:8px;${P}">${esc(button.label || 'Open')}</a>
  </td></tr>` : ''}
  <tr><td class="pad" style="padding:20px 40px 0;font-size:13px;line-height:1.55;color:#374151;font-style:italic;${P}">${esc(note)}</td></tr>
  <tr><td class="pad" style="padding:18px 40px 8px;font-size:16px;line-height:1.5;color:#111827;${P}">Regards,<br>${contact ? `<b>${esc(contact.name)}</b><br>` : ''}<b>${esc(brand)}</b></td></tr>
  <tr><td class="pad" style="padding:14px 40px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><div style="height:2px;background:#1f9d55;line-height:2px;font-size:0;">&nbsp;</div></td>
      <td width="1" style="padding:0 14px;white-space:nowrap;font-size:12px;letter-spacing:4px;color:#374151;${P}">THINKING&nbsp;BEYOND&nbsp;BOUNDARIES</td>
      <td><div style="height:2px;background:#1d6fb8;line-height:2px;font-size:0;">&nbsp;</div></td>
    </tr></table>
  </td></tr>
  <tr><td align="center" class="pad" style="padding:8px 40px 6px;font-size:12px;line-height:1.7;color:#4b5563;${P}">
    ${[lh.email ? `<a href="mailto:${esc(lh.email)}" style="color:#4b5563;text-decoration:none;">${esc(lh.email)}</a>` : '', lh.phone ? `<a href="tel:${esc(String(lh.phone).replace(/[^\d+]/g, ''))}" style="color:#4b5563;text-decoration:none;">${esc(lh.phone)}</a>` : ''].filter(Boolean).join('&nbsp;&nbsp;|&nbsp;&nbsp;')}
    ${address || lh.gstin ? `<div style="color:#6b7280;">${esc([company, address, lh.gstin ? `GSTIN ${lh.gstin}` : ''].filter(Boolean).join(' · '))}</div>` : ''}
  </td></tr>
  ${unsubscribeUrl ? `<tr><td align="center" class="pad" style="padding:2px 40px 8px;font-size:12px;line-height:1.6;color:#6b7280;${P}">Do not want these reminders? <a href="${esc(unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline;">Unsubscribe</a></td></tr>` : ''}
  <tr><td style="padding:6px 0 0;line-height:0;font-size:0;">${has('bottom') ? `<img src="cid:${ART.bottom.cid}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;">` : '<div style="height:8px;background:#0f8a7e;"></div>'}</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    o.name ? `Dear ${o.name},` : '', o.title || '', '',
    paragraphs.join('\n\n'),
    files.length ? `\nAttached: ${files.map((f) => f.name).join(', ')}` : '',
    facts.length ? `\n${facts.map((f) => `${f.label}: ${f.value}`).join('\n')}` : '',
    steps.length ? `\n${o.stepsTitle || 'What happens next'}:\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
    button ? `\n${button.label}: ${button.url}` : '',
    `\n${note}`,
    '', 'Regards,', contact ? contact.name : '', brand,
    [lh.email, lh.phone].filter(Boolean).length ? `\n${[lh.email, lh.phone].filter(Boolean).join(' | ')}` : '',
    unsubscribeUrl ? `\nDo not want these reminders? Unsubscribe: ${unsubscribeUrl}` : '',
  ].filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  const attachments = Object.keys(ART).filter(has).map((key) => ({ filename: path.basename(ART[key].file), path: ART[key].file, cid: ART[key].cid }));
  return { html, text, attachments };
}

/** Wrap a plain message (reminders, internal mail) in the same layout: a "Dear X," first line becomes the greeting. */
function wrapPlain({ title, text, kind = 'info', footnote, steps, contact, unsubscribeUrl }) {
  const parts = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let name = null;
  if (parts.length && /^(dear|hello|hi)\s+[^\n]+,?$/i.test(parts[0])) { name = parts.shift().replace(/^(dear|hello|hi)\s+/i, '').replace(/,$/, ''); }
  // A trailing "Regards, X" is drawn by the layout.
  if (parts.length && /^(regards|thanks|thank you|warm regards)[,!]?(\n.*)?$/i.test(parts[parts.length - 1])) parts.pop();
  return render({ kind, title, name, paragraphs: parts, footnote, steps, contact, unsubscribeUrl });
}

module.exports = { render, wrapPlain, brandName, LOGO_CID };
