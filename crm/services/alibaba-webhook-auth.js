'use strict';

const crypto = require('crypto');

function verifyAlibabaWebhookAuth(credentials, providedSecret, production = false) {
  const hasSecret = credentials && typeof credentials === 'object' &&
    Object.prototype.hasOwnProperty.call(credentials, 'webhook_secret');

  if (!hasSecret) {
    return production
      ? { ok: false, status: 503, error: 'Alibaba webhook secret must be configured before production use' }
      : { ok: true };
  }

  const expectedSecret = credentials.webhook_secret;
  if (typeof expectedSecret !== 'string' || !expectedSecret.trim()) {
    return { ok: false, status: 503, error: 'Alibaba webhook secret is invalid in integration settings' };
  }
  if (typeof providedSecret !== 'string') {
    return { ok: false, status: 401, error: 'Alibaba authorization secret is required' };
  }

  const provided = Buffer.from(providedSecret);
  const expected = Buffer.from(expectedSecret);
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return { ok: false, status: 401, error: 'Alibaba authorization secret mismatch' };
  }
  return { ok: true };
}

module.exports = { verifyAlibabaWebhookAuth };
