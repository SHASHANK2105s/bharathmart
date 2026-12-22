/**
 * services/whatsapp-signature.js
 *
 * Verifies Meta's `X-Hub-Signature-256` header on POST /api/webhook/whatsapp.
 *
 * Meta signs the EXACT bytes it sent:
 *   X-Hub-Signature-256 = "sha256=" + hex( HMAC-SHA256( raw_request_body, app_secret ) )
 *
 * Design decisions (and why):
 *
 * - The app secret lives in app_settings under `whatsapp_app_secret`, written only through the
 *   super_admin-gated Settings route. It is never present in source code, never written to a
 *   log, and never returned by any API (reads are masked to a boolean).
 *
 * - FAIL CLOSED when a secret IS configured. A missing header, a malformed header, a wrong
 *   length, or a mismatch all return 403 before a single row is read or written.
 *
 * - When NO secret is configured, non-production keeps the previous unsigned behavior with a
 *   loud warning. Production fails closed with 503 until an app secret is configured.
 *
 * - `crypto.timingSafeEqual` is used for the comparison, guarded by a length check because it
 *   throws (and would itself become an oracle) on mismatched buffer lengths.
 */

const crypto = require('crypto');
const db = require('../db');

const SETTINGS_KEY = 'whatsapp_app_secret';
const SIGNATURE_HEADER = 'x-hub-signature-256';
const PREFIX = 'sha256=';

// Once per process, so an unconfigured install is noticed in the log without a line per request.
let warnedDisabled = false;

/**
 * Reads the configured WhatsApp app secret, or null when none is set.
 * @returns {string|null}
 */
function getWhatsAppAppSecret() {
  try {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
    if (!row || !row.value) return null;
    let parsed;
    try {
      parsed = JSON.parse(row.value);
    } catch (_) {
      return null;
    }
    const secret = parsed && typeof parsed === 'object' ? parsed.app_secret : parsed;
    const trimmed = typeof secret === 'string' ? secret.trim() : '';
    return trimmed || null;
  } catch (err) {
    console.error('[whatsapp-signature] Failed to read app secret from settings:', err.message);
    return null;
  }
}

/**
 * True when signature enforcement is active.
 * @returns {boolean}
 */
function isSignatureCheckEnabled() {
  return getWhatsAppAppSecret() !== null;
}

/**
 * Non-reversible status for the Settings UI / admin API. Never exposes the secret itself.
 * @returns {{ enabled: boolean, label: string }}
 */
function getSignatureCheckStatus() {
  const enabled = isSignatureCheckEnabled();
  const required = process.env.NODE_ENV === 'production';
  return {
    enabled,
    required,
    label: enabled ? 'ON' : (required ? 'BLOCKED' : 'OFF'),
    header: SIGNATURE_HEADER,
  };
}

/**
 * Computes the expected signature header value for a raw body.
 * @param {Buffer|string} rawBody
 * @param {string} secret
 * @returns {string} e.g. "sha256=ab12..."
 */
function computeSignature(rawBody, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8'));
  return PREFIX + hmac.digest('hex');
}

/**
 * Extracts the digest portion of an incoming header value.
 * @param {*} headerValue
 * @returns {string|null} lowercase hex, or null when the header is absent/malformed
 */
function extractProvidedDigest(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed.toLowerCase().startsWith(PREFIX)) return null;
  const digest = trimmed.slice(PREFIX.length).toLowerCase();
  return /^[0-9a-f]{64}$/.test(digest) ? digest : null;
}

/**
 * Constant-time comparison of an incoming header against the expected digest.
 * @returns {boolean}
 */
function digestsMatch(providedDigest, expectedDigest) {
  if (!providedDigest || !expectedDigest) return false;
  const a = Buffer.from(providedDigest, 'utf8');
  const b = Buffer.from(expectedDigest, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Full verification. Returns a structured result rather than writing the response so the route
 * stays in control of status code and body.
 *
 * @param {import('express').Request} req
 * @param {string} secret
 * @returns {{ ok: boolean, reason: string }}
 */
function verifyWhatsAppSignature(req, secret) {
  // No raw bytes available means the app was mounted without middleware/raw-body.js. We cannot
  // verify, and silently allowing the request would be exactly the backdoor this closes.
  if (!req || !Buffer.isBuffer(req.rawBody)) {
    return { ok: false, reason: 'raw_body_unavailable' };
  }

  const provided = extractProvidedDigest(req.headers ? req.headers[SIGNATURE_HEADER] : null);
  if (!provided) {
    return { ok: false, reason: 'signature_missing_or_malformed' };
  }

  const expected = computeSignature(req.rawBody, secret).slice(PREFIX.length);
  if (!digestsMatch(provided, expected)) {
    return { ok: false, reason: 'signature_mismatch' };
  }

  return { ok: true, reason: 'verified' };
}

const REASON_MESSAGES = {
  raw_body_unavailable: 'Signature check could not run: the raw request body was not captured.',
  signature_missing_or_malformed: 'Missing or malformed X-Hub-Signature-256 header.',
  signature_mismatch: 'X-Hub-Signature-256 does not match the request body.',
};

/**
 * Express middleware. Production fails closed when the secret is absent; non-production keeps
 * the prior unsigned behavior with a one-time warning. Configured secrets are always enforced.
 */
function requireWhatsAppSignature(req, res, next) {
  const secret = getWhatsAppAppSecret();

  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      if (!warnedDisabled) {
        warnedDisabled = true;
        console.error(
          '[whatsapp-signature] WhatsApp app secret is not configured in production. ' +
          'POST /api/webhook/whatsapp will reject unverified payloads until configured.'
        );
      }
      return res.status(503).json({
        error: 'WhatsApp signature verification is not configured; inbound messages are temporarily unavailable.',
      });
    }
    if (!warnedDisabled) {
      warnedDisabled = true;
      console.warn(
        '[whatsapp-signature] WARNING: WhatsApp app secret is not configured in Settings. ' +
        'Signature verification is OFF and POST /api/webhook/whatsapp accepts UNVERIFIED payloads. ' +
        'Set the secret in Setup > Communication Gateways to turn this on.'
      );
    }
    return next();
  }

  const result = verifyWhatsAppSignature(req, secret);
  if (result.ok) return next();

  // Never echo the received digest, the expected digest, or the secret.
  console.warn(`[whatsapp-signature] rejected inbound POST: ${result.reason}`);
  return res.status(403).json({ error: REASON_MESSAGES[result.reason] || 'Signature verification failed' });
}

/**
 * Test seam: forget that the "disabled" warning was already printed.
 */
function resetDisabledWarning() {
  warnedDisabled = false;
}

module.exports = {
  SETTINGS_KEY,
  SIGNATURE_HEADER,
  REASON_MESSAGES,
  getWhatsAppAppSecret,
  isSignatureCheckEnabled,
  getSignatureCheckStatus,
  computeSignature,
  extractProvidedDigest,
  digestsMatch,
  verifyWhatsAppSignature,
  requireWhatsAppSignature,
  resetDisabledWarning,
};
