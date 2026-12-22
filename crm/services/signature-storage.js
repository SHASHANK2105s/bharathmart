const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const uploadPaths = require('../config/uploads');
const SIGNATURES_DIR = uploadPaths.uploadPath('signatures');
if (!fs.existsSync(SIGNATURES_DIR)) {
  fs.mkdirSync(SIGNATURES_DIR, { recursive: true });
}

/**
 * Saves a base64 signature string to an image file on disk
 * @param {string} base64Data - e.g. "data:image/png;base64,iVBORw..."
 * @param {string} prefix - e.g. "inst-ORD-0001" or "sc-SC-0001"
 * @returns {string|null} - relative filename or null if invalid/empty
 */
function saveBase64Signature(base64Data, prefix = 'sig') {
  if (!base64Data || typeof base64Data !== 'string') return null;
  const match = base64Data.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : (match[1] || 'png');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 50) return null; // Reject trivial / blank canvas
  const safePrefix = prefix.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  const filename = `${safePrefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(SIGNATURES_DIR, filename), buffer);
  return filename;
}

/**
 * Resolves full path to a saved signature image
 * @param {string} filename
 * @returns {string|null}
 */
function getSignatureFilePath(filename) {
  if (!filename) return null;
  const safeFilename = path.basename(filename);
  const fullPath = uploadPaths.readPath('signatures', safeFilename);
  return fs.existsSync(fullPath) ? fullPath : null;
}

module.exports = { saveBase64Signature, getSignatureFilePath, SIGNATURES_DIR };
