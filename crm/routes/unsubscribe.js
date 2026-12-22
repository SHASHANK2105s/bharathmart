'use strict';
/**
 * Public unsubscribe page for customer reminder e-mails (services/unsubscribe.js).
 *   GET  /u/:token  asks the customer to confirm (link scanners in mail systems open links; a GET never unsubscribes)
 *   POST /u/:token  marks the enquiry opted out; also the one-click List-Unsubscribe POST from Gmail / Yahoo
 * No sign-in. An unknown token gets a plain "link not valid" page that says nothing about any customer.
 */
const express = require('express');
const unsub = require('../services/unsubscribe');

const router = express.Router();
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function brand() {
  try { return require('../services/email-layout').brandName((require('../services/quotation-letterhead').get() || {}).company_name); } catch (_) { return 'Technopac'; }
}
function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:#f3f5f8;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#111827}
main{max-width:520px;margin:48px auto;padding:28px 24px;background:#fff;border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,.06)}
h1{font-size:20px;margin:0 0 12px}p{line-height:1.55;color:#374151}button{background:#0b5ea8;color:#fff;border:0;border-radius:8px;padding:12px 22px;font-size:15px;cursor:pointer}
.muted{font-size:13px;color:#6b7280}</style></head><body><main>${body}</main></body></html>`;
}

router.get('/:token', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const lead = unsub.leadByToken(req.params.token);
  if (!lead) return res.status(404).send(page('Link not valid', '<h1>This link is not valid</h1><p>Please contact us if you want to stop receiving reminders.</p>'));
  if (Number(lead.opted_out)) return res.send(page('Unsubscribed', `<h1>You are unsubscribed</h1><p>${esc(brand())} will not send you automated reminders any more.</p>`));
  res.send(page('Stop reminders', `<h1>Stop reminder e-mails?</h1>
<p>${esc(brand())} sends reminders about your enquiry, quotation, payments and service. Press the button to stop all automated reminders.</p>
<form method="post" action="/u/${esc(req.params.token)}"><button type="submit">Stop reminders</button></form>
<p class="muted">You can still contact us at any time, and your salesperson can still reply to you.</p>`));
});

router.post('/:token', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const lead = unsub.unsubscribe(req.params.token);
  if (!lead) return res.status(404).send(page('Link not valid', '<h1>This link is not valid</h1><p>Please contact us if you want to stop receiving reminders.</p>'));
  res.send(page('Unsubscribed', `<h1>You are unsubscribed</h1><p>${esc(brand())} will not send you automated reminders any more. If this was a mistake, tell your salesperson.</p>`));
});

module.exports = router;
