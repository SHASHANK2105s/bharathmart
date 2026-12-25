'use strict';

// 23 Dec 2026 (DEF-IS-18): one constant-time comparison for webhook secrets and verify tokens. Both sides are hashed
// first, so neither the content nor the length of the stored secret leaks through response timing. An empty or
// missing expected secret never matches.
const crypto = require('crypto');

function safeEqual(provided, expected) {
  if (typeof expected !== 'string' || !expected) return false;
  if (provided == null) return false;
  const a = crypto.createHash('sha256').update(String(provided)).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = { safeEqual };
