'use strict';

// 20 Dec 2026: throwaway database; the code under test saves to or reads from the CRM database.
const tb = require('./_bootstrap');
tb.setup({ name: 'outbound-provider-timeout', isolate: true });
tb.initIsolatedDb();

const nodemailerPath = require.resolve('nodemailer');
let smtpOptions;
let mailShouldFail = false;
require.cache[nodemailerPath] = {
  id: nodemailerPath,
  filename: nodemailerPath,
  loaded: true,
  exports: {
    createTransport(options) {
      smtpOptions = options;
      return {
        async sendMail() {
          if (mailShouldFail) throw new Error('Simulated SMTP failure');
          return { messageId: 'test-only-message-id' };
        },
      };
    },
  },
};

process.env.SMTP_HOST = 'smtp.test.invalid';
process.env.SMTP_PORT = '587';
process.env.SMTP_USER = 'test-only@example.invalid';
process.env.SMTP_PASS = 'test-only-smtp-password';
process.env.WA_ACCESS_TOKEN = 'test-only-whatsapp-token';
process.env.WA_PHONE_NUMBER_ID = 'test-only-phone-id';

const { sendEmail, sendWhatsApp } = require('../services/notify');
const results = [];

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

async function run() {
  const emailSuccess = await sendEmail({
    to: 'customer@example.invalid',
    subject: 'Test-only notification',
    text: 'Isolated provider timeout test',
  });
  check('SMTP transport uses bounded connection, greeting, and socket timeouts',
    smtpOptions.connectionTimeout === 15_000 &&
      smtpOptions.greetingTimeout === 15_000 &&
      smtpOptions.socketTimeout === 60_000);
  check('successful mocked SMTP delivery retains the live-success result shape',
    emailSuccess.sent === true && emailSuccess.mode === 'live');

  mailShouldFail = true;
  const emailFailure = await sendEmail({
    to: 'customer@example.invalid',
    subject: 'Test-only failure',
    text: 'No real email is sent',
  });
  check('SMTP errors are returned explicitly without throwing from the sender',
    emailFailure.sent === false && emailFailure.mode === 'log' &&
      emailFailure.error === 'Simulated SMTP failure');

  const originalFetch = global.fetch;
  const originalTimeout = AbortSignal.timeout;
  let configuredWhatsAppTimeout = null;
  let capturedSignal = null;
  AbortSignal.timeout = (timeoutMs) => {
    configuredWhatsAppTimeout = timeoutMs;
    return originalTimeout(5);
  };
  global.fetch = (_url, options) => {
    capturedSignal = options.signal;
    return new Promise((_resolve, reject) => {
      if (capturedSignal.aborted) {
        reject(capturedSignal.reason);
        return;
      }
      const keepAlive = setTimeout(() => {}, 100);
      capturedSignal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(capturedSignal.reason);
      }, { once: true });
    });
  };

  try {
    const whatsappFailure = await sendWhatsApp({
      to: '919800000000',
      message: 'Test-only reminder',
    });
    check('WhatsApp API request has a bounded timeout',
      configuredWhatsAppTimeout === 15_000 && capturedSignal instanceof AbortSignal);
    check('a timed-out WhatsApp request returns an explicit unsent result',
      whatsappFailure.sent === false && whatsappFailure.mode === 'log' &&
        /timed out|timeout/i.test(whatsappFailure.error || ''));
  } finally {
    global.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  }

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (passed !== results.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
