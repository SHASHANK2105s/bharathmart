/**
 * services/secret-crypto.js
 *
 * Encrypts credentials that must not sit in app_settings as plain text, including the IMAP
 * mailbox password and integration credentials.
 *
 * Scheme: AES-256-GCM, random 12-byte IV per encryption, authentication tag stored alongside the
 * ciphertext. Stored form is a single self-describing string:
 *
 *     enc:v1:<base64 iv>:<base64 authTag>:<base64 ciphertext>
 *
 * The dedicated `IMAP_ENCRYPTION_KEY` (base64 of 32 random bytes) is deliberately NOT JWT_SECRET:
 * rotating the JWT secret must not make stored credentials undecryptable, and leaking a JWT
 * signing key must not also leak integration or mailbox credentials.
 *
 * SECURITY: this module never logs, returns or embeds the key. `scripts/generate-imap-encryption-key.js`
 * writes the key into .env without ever printing it.
 *
 * The env var is read once per process and cached, including from the project .env file using the
 * same guarded load pattern as server.js, so that scripts and test harnesses that require this
 * module directly (without booting server.js) still get the key.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENCRYPTION_KEY_ENV = 'IMAP_ENCRYPTION_KEY';
const CIPHER_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;

let cachedKey; // undefined = not resolved yet, null = resolved and absent
let envLoadAttempted = false;

function loadProjectEnvOnce() {
  if (envLoadAttempted) return;
  envLoadAttempted = true;
  const envPath = path.resolve(__dirname, '..', '.env');
  try {
    if (
      (process.env.NODE_ENV !== 'production' || process.env.LOAD_DOTENV_IN_PROD === 'true') &&
      fs.existsSync(envPath) &&
      typeof process.loadEnvFile === 'function'
    ) {
      process.loadEnvFile(envPath);
    }
  } catch (_) {
    // A malformed .env must not stop the app from booting; the key simply resolves to null and
    // callers refuse to persist new secrets rather than storing them in plain text.
  }
}

/**
 * True when this value has already been encrypted by us (i.e. it is NOT plain text).
 * @param {*} value
 * @returns {boolean}
 */
function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(CIPHER_PREFIX);
}

/**
 * Resolves the 32-byte AES key, or null when it is not configured.
 * @returns {Buffer|null}
 */
function getEncryptionKey() {
  if (cachedKey !== undefined) return cachedKey;

  if (!process.env[ENCRYPTION_KEY_ENV]) {
    loadProjectEnvOnce();
  }

  const raw = process.env[ENCRYPTION_KEY_ENV];
  if (!raw || !String(raw).trim()) {
    cachedKey = null;
    return cachedKey;
  }

  try {
    const buf = Buffer.from(String(raw).trim(), 'base64');
    if (buf.length !== KEY_BYTES) {
      cachedKey = null;
      return cachedKey;
    }
    cachedKey = buf;
  } catch (_) {
    cachedKey = null;
  }
  return cachedKey;
}

/**
 * @returns {boolean} whether secrets can currently be encrypted at rest
 */
function isEncryptionAvailable() {
  return getEncryptionKey() !== null;
}

/**
 * Encrypts a plain-text secret.
 *
 * @param {string} plainText
 * @returns {string|null} the stored ciphertext, or null when no key is configured
 *   (callers MUST treat null as "do not persist" — never fall back to plain text).
 */
function encryptSecret(plainText) {
  if (typeof plainText !== 'string' || plainText === '') return null;
  if (isEncrypted(plainText)) return plainText;

  const key = getEncryptionKey();
  if (!key) return null;

  try {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: 16 });
    const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return CIPHER_PREFIX + [iv, authTag, ciphertext].map((b) => b.toString('base64')).join(':');
  } catch (err) {
    console.error('[secret-crypto] Encryption failed:', err.message);
    return null;
  }
}

/**
 * Decrypts a stored secret. A value that is not in our encrypted form is returned unchanged so
 * that a pre-existing plain-text setting keeps working (and gets migrated on next write).
 *
 * @param {string} storedValue
 * @returns {string|null} plain text, or null when the value cannot be decrypted
 */
function decryptSecret(storedValue) {
  if (typeof storedValue !== 'string' || storedValue === '') return null;
  if (!isEncrypted(storedValue)) return storedValue;

  const key = getEncryptionKey();
  if (!key) return null;

  try {
    // The stored form is `enc:v1:<iv>:<tag>:<ciphertext>`, so the first two segments are the
    // scheme marker and the version, not data.
    const [prefix, version, ivB64, tagB64, dataB64] = storedValue.split(':');
    if (prefix !== 'enc' || version !== 'v1' || !ivB64 || !tagB64 || !dataB64) return null;
    // Pin the tag length: without it GCM decipher accepts truncated tags, weakening tamper detection.
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'), 16);
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch (err) {
    // A wrong key or a tampered row must not surface as a usable credential.
    console.error('[secret-crypto] Decryption failed (wrong key or corrupted value).');
    return null;
  }
}

/**
 * Test seam: forces the next getEncryptionKey() call to re-read process.env.
 */
function resetKeyCache() {
  cachedKey = undefined;
  envLoadAttempted = false;
}

module.exports = {
  ENCRYPTION_KEY_ENV,
  CIPHER_PREFIX,
  isEncrypted,
  isEncryptionAvailable,
  getEncryptionKey,
  encryptSecret,
  decryptSecret,
  resetKeyCache,
};
