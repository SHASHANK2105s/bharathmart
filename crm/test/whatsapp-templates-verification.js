'use strict';
/**
 * WhatsApp Cloud API sending (owner plan item 11, 4 Nov 2026), services/notify.js, against a local stand-in for the
 * Graph API (WA_API_BASE), so nothing reaches Meta:
 *   N  numbers in any Indian form become 91XXXXXXXXXX; a bad number is not sent
 *   T  with WA_TEMPLATE_UPDATE set, a message goes as that approved template with the parameters on one line
 *   D  a document is uploaded first and sent as a document message; with a template, as the template's document header
 *   E  an API error is reported, not thrown
 *   O  without WA_ACCESS_TOKEN nothing is sent (logged only)
 */
const http = require('http');
const tb = require('./_bootstrap');
tb.setup({ name: 'whatsapp-templates', isolate: true });

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const calls = [];
let failNext = false;
const mock = http.createServer((req, res) => {
  let body = Buffer.alloc(0);
  req.on('data', (c) => { body = Buffer.concat([body, c]); });
  req.on('end', () => {
    calls.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: body.toString('latin1') });
    if (failNext) { failNext = false; res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":{"message":"bad"}}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(req.url.endsWith('/media') ? '{"id":"MEDIA-123"}' : '{"messages":[{"id":"wamid.1"}]}');
  });
});

(async () => {
  try {
    // 18 Dec 2026: let the database's background set-up finish before the suite ends and removes its temp folder.
    { const db0 = require('../db'); if (db0.stageMigrationsPromise) await db0.stageMigrationsPromise; }
    await new Promise((r) => mock.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${mock.address().port}`;
    Object.assign(process.env, { WA_API_BASE: base, WA_ACCESS_TOKEN: 'test-token', WA_PHONE_NUMBER_ID: 'PHONE1', WA_TEMPLATE_UPDATE: '', WA_TEMPLATE_QUOTATION: '' });
    const notify = require('../services/notify');
    const last = () => JSON.parse(calls[calls.length - 1].body);

    // N
    check('N1 number forms become 91XXXXXXXXXX', ['9448722820', '09448722820', '+91 94487 22820', '919448722820'].every((x) => notify.normalizeWaNumber(x) === '919448722820'));
    let r = await notify.sendWhatsApp({ to: '12345', message: 'x' });
    check('N2 a bad number is not sent', !r.sent && calls.length === 0);

    // plain text
    r = await notify.sendWhatsApp({ to: '9448722820', message: 'Hello' });
    check('P1 plain text to 919448722820 with the token', r.sent && r.kind === 'text' && last().to === '919448722820' && last().text.body === 'Hello' && calls[0].auth === 'Bearer test-token' && calls[0].url === '/PHONE1/messages');

    // T
    process.env.WA_TEMPLATE_UPDATE = 'technopac_update';
    const t = notify.waTemplateFor('update', ['Ravi', 'Thank you for speaking with us.\n\nWe will call you again.']);
    r = await notify.sendWhatsApp({ to: '9448722820', message: 'fallback', template: t });
    const tp = last().template;
    check('T1 with the template set it goes as that template, parameters on one line', r.sent && r.kind === 'template' && tp.name === 'technopac_update' && tp.language.code === 'en'
      && tp.components[0].parameters[0].text === 'Ravi' && !/\n/.test(tp.components[0].parameters[1].text), JSON.stringify(tp));

    // D
    calls.length = 0;
    r = await notify.sendWhatsApp({ to: '9448722820', message: 'Your quotation', document: { buffer: Buffer.from('%PDF-1.4 test'), filename: 'Q.pdf', caption: 'Your quotation' } });
    check('D1 a PDF is uploaded first, then sent as a document message', r.sent && r.kind === 'document' && calls[0].url === '/PHONE1/media' && /multipart\/form-data/.test(calls[0].type) && /%PDF-1.4 test/.test(calls[0].body)
      && last().document.id === 'MEDIA-123' && last().document.filename === 'Q.pdf');
    process.env.WA_TEMPLATE_QUOTATION = 'technopac_quotation';
    calls.length = 0;
    r = await notify.sendWhatsApp({ to: '9448722820', template: notify.waTemplateFor('quotation', ['Ravi', 'MR/M/Q-0007/2026-27', 'Band sealer']), document: { buffer: Buffer.from('%PDF'), filename: 'Q.pdf' } });
    const qt = last().template;
    check('D2 with the quotation template the PDF is the template header and the quotation number a parameter', r.sent && qt.name === 'technopac_quotation' && qt.components[0].type === 'header' && qt.components[0].parameters[0].document.id === 'MEDIA-123'
      && qt.components[1].parameters[1].text === 'MR/M/Q-0007/2026-27', JSON.stringify(qt));

    // E
    failNext = true;
    r = await notify.sendWhatsApp({ to: '9448722820', message: 'x' });
    check('E1 an API error is reported (not thrown)', !r.sent && /400/.test(r.error || ''));

    // O
    process.env.WA_ACCESS_TOKEN = '';
    calls.length = 0;
    r = await notify.sendWhatsApp({ to: '9448722820', message: 'x' });
    check('O1 without the access token nothing is sent', !r.sent && r.mode === 'log' && calls.length === 0);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    mock.close();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 3000).unref();
  }
})();
