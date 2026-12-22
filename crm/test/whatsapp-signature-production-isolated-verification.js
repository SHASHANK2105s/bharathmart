'use strict';

const path = require('path');

let storedValue = null;
const dbPath = require.resolve('../db');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    prepare: () => ({
      get: () => storedValue ? { value: storedValue } : undefined,
    }),
  },
};

process.env.NODE_ENV = 'production';
const signature = require('../services/whatsapp-signature');
const results = [];

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function invokeMiddleware(req) {
  let statusCode = null;
  let responseBody = null;
  let continued = false;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };
  signature.requireWhatsAppSignature(req, res, () => { continued = true; });
  return { statusCode, responseBody, continued };
}

function run() {
  const blockedStatus = signature.getSignatureCheckStatus();
  check('production reports missing app secret as blocked and required',
    blockedStatus.enabled === false && blockedStatus.required === true && blockedStatus.label === 'BLOCKED');

  const missingSecret = invokeMiddleware({ headers: {}, rawBody: Buffer.from('{}') });
  check('production rejects unsigned requests before processing',
    missingSecret.statusCode === 503 && missingSecret.continued === false &&
      /not configured/.test(missingSecret.responseBody.error));

  const appSecret = 'isolated-test-meta-app-secret';
  storedValue = JSON.stringify({ app_secret: appSecret });
  const rawBody = Buffer.from('{"entry":[{"id":"test"}]}');
  const signed = invokeMiddleware({
    headers: { 'x-hub-signature-256': signature.computeSignature(rawBody, appSecret) },
    rawBody,
  });
  check('production allows a correctly signed request',
    signed.continued === true && signed.statusCode === null);

  const invalid = invokeMiddleware({
    headers: { 'x-hub-signature-256': signature.computeSignature(rawBody, 'wrong-test-secret') },
    rawBody,
  });
  check('production rejects a request signed with the wrong secret',
    invalid.statusCode === 403 && invalid.continued === false);

  process.env.NODE_ENV = 'test';
  storedValue = null;
  const nonProduction = invokeMiddleware({ headers: {}, rawBody: Buffer.from('{}') });
  check('non-production retains legacy no-secret compatibility',
    nonProduction.continued === true && signature.getSignatureCheckStatus().label === 'OFF');

  check('isolated test did not load the protected P18 migration module',
    !require.cache[path.join(__dirname, '..', 'db', 'migration-backups.js')]);

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (passed !== results.length) process.exitCode = 1;
}

run();
