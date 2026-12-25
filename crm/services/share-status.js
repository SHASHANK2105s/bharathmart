'use strict';
// One set of sharing statuses for everything the CRM shares with a customer (19 Dec 2026): product resources
// (brochures, catalogues) and quotations use the same words and the same rule.
//
// The rule (owner, 18-19 Dec 2026): a share is SENT only when a provider (SMTP / WhatsApp Cloud API) accepted it, or
// when the employee confirms they pressed send themselves. Opening WhatsApp or the mail app on the phone is only
// "Sharing initiated" — it is never counted as sent, never moves a quotation to Sent and never books the follow-up.
const STATUS = {
  downloaded:            { label: 'Downloaded',                       success: false, tone: 'muted' },
  sharing_initiated:     { label: 'Sharing initiated (app opened)',   success: false, tone: 'warn' },
  sent:                  { label: 'Sent (provider accepted)',         success: true,  tone: 'ok' },
  sent_confirmed:        { label: 'Sent (confirmed by the employee)', success: true,  tone: 'ok' },
  shared_manually:       { label: 'Sent (confirmed by the employee)', success: true,  tone: 'ok' }, // quotation_sends' older word
  delivered:             { label: 'Delivered (provider confirmed)',   success: true,  tone: 'ok' },
  opened_by_customer:    { label: 'Delivered (customer opened the link)', success: true, tone: 'ok' }, // 21 Dec 2026 (D6)
  not_sent:              { label: 'Not sent — provider not set up',   success: false, tone: 'bad' },
  not_sent_by_employee:  { label: 'Not sent (employee said so)',      success: false, tone: 'muted' },
  failed:                { label: 'Failed',                           success: false, tone: 'bad' },
  blocked:               { label: 'Not sent — number being verified', success: false, tone: 'bad' },
};

/** Status from a notify.js result ({sent, mode, error}). */
function fromProvider(result) {
  if (!result) return 'failed';
  if (result.sent) return 'sent';
  if (result.mode === 'blocked') return 'blocked';
  if (result.error) return 'failed'; // the provider refused it, or the number / address is not valid
  return 'not_sent';                 // no provider set up: nothing left the CRM
}
const isSuccess = (s) => Boolean(STATUS[s] && STATUS[s].success);
const label = (s) => (STATUS[s] ? STATUS[s].label : String(s || ''));

module.exports = { STATUS, fromProvider, isSuccess, label };
