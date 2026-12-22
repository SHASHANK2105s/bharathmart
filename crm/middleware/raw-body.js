/**
 * middleware/raw-body.js
 *
 * `express.json()` parses the request body and then DISCARDS the exact bytes that arrived.
 * Meta's X-Hub-Signature-256 is an HMAC over those exact bytes, so verifying a re-serialised
 * `req.body` instead of the wire payload would reject every genuinely signed request (and, worse,
 * teach us to accept a payload that was never signed). The `verify` hook below is the only
 * supported way to keep a copy of the raw Buffer alongside the parsed object.
 *
 * Usage (server.js, and any standalone app that mounts an HMAC-verified webhook):
 *   const { jsonWithRawBody } = require('./middleware/raw-body');
 *   app.use(jsonWithRawBody());
 *
 * A route that depends on the signature MUST fail closed when `req.rawBody` is absent
 * (i.e. when the app was mounted without this middleware) — see services/whatsapp-signature.js.
 */

const express = require('express');

// A body larger than this is not a Meta webhook payload; cap it so a hostile POST cannot make
// the server buffer an unbounded request before the signature is even checked.
const DEFAULT_RAW_BODY_LIMIT = '1mb';

function jsonWithRawBody(options = {}) {
  const { limit = DEFAULT_RAW_BODY_LIMIT, ...rest } = options;
  return express.json({
    limit,
    verify(req, res, buf) {
      req.rawBody = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    },
    ...rest,
  });
}

module.exports = { jsonWithRawBody, DEFAULT_RAW_BODY_LIMIT };
