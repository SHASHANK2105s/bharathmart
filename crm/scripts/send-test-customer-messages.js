'use strict';
/**
 * Live check of the customer messages (3 Nov 2026): sends the six sample messages, in the branded e-mail layout, to the addresses / numbers given, through
 * the e-mail account configured in .env, using the real wording (services/customer-touchpoints.js). Use only your own
 * test addresses. Works on a throw-away database (no CRM data is read or written) and never prints a password.
 *
 *   node scripts/send-test-customer-messages.js --email a@x.com,b@y.com --whatsapp 9448722820,8618435893 [--letterhead lh.json]
 *
 * E-mail: sent for real. WhatsApp (free mode): prints the one-tap links; open one on a phone or WhatsApp Web and press
 * send. With WA_ACCESS_TOKEN / WA_PHONE_NUMBER_ID set it sends through the WhatsApp Cloud API instead.
 */
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = path.join(__dirname, '..');
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') { console.error('Refusing: not on production.'); process.exit(1); }
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? String(process.argv[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : []; };
const emails = arg('email'); const phones = arg('whatsapp');
if (!emails.length && !phones.length) { console.error('Give --email and / or --whatsapp'); process.exit(1); }

try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (_) { /* no .env */ }
// A throw-away database with the same isolation the test suites use (root folder + marker + session id).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-msgtest-'));
const session = require('crypto').randomUUID();
fs.writeFileSync(path.join(tmp, require('../db/migration-backups').ROOT_MARKER), session, { flag: 'wx' });
Object.assign(process.env, { TEST_TEMP_ROOT: tmp, TEST_DB_PATH: path.join(tmp, 'msgtest.db'), TEST_BACKUP_DIR: path.join(tmp, 'backups'), TEST_SESSION_ID: session });

const tp = require('../services/customer-touchpoints');
const { sendEmail, sendWhatsApp } = require('../services/notify');
// --letterhead <file.json>: the company details to show (same fields as Setup > Quotation letterhead), saved only in
// the throw-away database, so the test e-mail carries the real footer and signature.
const lhFile = arg('letterhead')[0];
let company = 'Technopac';
if (lhFile) {
  const saved = require('../services/quotation-letterhead').save(JSON.parse(fs.readFileSync(lhFile, 'utf8')), null);
  if (saved.error) { console.error(`Letterhead refused: ${saved.error}`); process.exit(1); }
  company = saved.value.company_name || company;
}
const vars = { customer: 'Rishitha (test)', engineer: 'TEST Sales Engineer', engineer_phone: '9000011111', company,
  next_step: `We will call you again on ${tp.when(Date.now() + 24 * 3600e3)}.`, quotation: 'QT-TEST-01', product: 'Pouch Packing Machine',
  link: '', follow_up: tp.when(Date.now() + 24 * 3600e3), visit_date: tp.day(new Date(Date.now() + 2 * 86400e3 + 5.5 * 3600e3).toISOString()),
  purpose: 'machine demo', order: 'ORD-TEST-01', amount: '1,50,000' };
const SIGN = '\n\nRegards,\n{company}';
// The branded e-mail (services/email-layout.js) with the plain-text copy, exactly as customers get it.
const samples = ['call_connected', 'quotation_sent', 'payment_received', 'visit_booked', 'order_confirmed', 'call_missed'].map((e) => ({ e,
  subject: `[TEST] ${tp.fill(tp.DEFAULTS.events[e].subject, vars)}`, text: tp.fill(tp.DEFAULTS.events[e].text + SIGN, vars),
  mail: tp.emailFor(e, vars, tp.fill(tp.DEFAULTS.events[e].text, vars)) }));

(async () => {
  console.log(`E-mail account: ${process.env.SMTP_HOST ? `${process.env.SMTP_HOST} (configured)` : 'NOT configured: messages are only logged'}`);
  for (const to of emails) {
    for (const s of samples) {
      const r = await sendEmail({ to, subject: s.subject, text: s.text, html: s.mail.html, attachments: s.mail.attachments });
      console.log(`EMAIL ${r.sent ? 'SENT  ' : 'FAILED'} ${s.e.padEnd(16)} -> ${to}${r.error ? ` (${r.error})` : r.mode === 'log' ? ' (logged only)' : ''}`);
    }
  }
  const live = process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID;
  for (const p of phones) {
    const wa = tp.waNumber(p);
    if (!wa) { console.log(`WHATSAPP INVALID ${p}`); continue; }
    const s = samples[0];
    if (live) { const r = await sendWhatsApp({ to: wa, message: s.text }); console.log(`WHATSAPP ${r.sent ? 'SENT' : 'FAILED'} -> ${wa}${r.error ? ` (${r.error})` : ''}`); }
    else console.log(`WHATSAPP ONE-TAP -> ${wa}\n  https://wa.me/${wa}?text=${encodeURIComponent(s.text)}`);
  }
  try { require('../db').close(); } catch (_) {}
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
})().catch((e) => { console.error('ERROR', e.message); process.exitCode = 1; });
