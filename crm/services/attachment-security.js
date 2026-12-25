/**
 * Attachment security helpers — the single implementation shared by every upload path.
 *
 * These functions used to live in services/email-poller.js. They were moved here because
 * routes/leads.js needs them too, and email-poller.js requires routes/webhook.js (for
 * ingestLeadRecord), which in turn requires routes/leads.js. Requiring the poller from the
 * leads router therefore closed a require cycle, and leads.js's own exports
 * (normalizePhone, nextId, ...) were not yet assigned when webhook.js captured them —
 * producing "normalizePhone is not a function" at call time.
 *
 * The helpers below are pure string/policy functions with no project dependencies, so they
 * belong in a neutral module that anything can require safely. There is still exactly ONE
 * implementation: services/email-poller.js re-exports these same functions, so its public
 * API and every existing caller are unchanged.
 */

/**
 * Extracts a lower-cased file extension (no dot) by looking only at the final segment after
 * the last dot.
 * @param {string} filename
 * @returns {string}
 */
function attachmentExtension(filename) {
  const name = String(filename || '');
  const lastSlash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  const base = lastSlash >= 0 ? name.slice(lastSlash + 1) : name;
  const dot = base.lastIndexOf('.');
  if (dot < 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

/**
 * Reduces an attachment filename to a safe, single-segment on-disk name.
 * Strips every directory component and every character outside [A-Za-z0-9._-], so a name
 * containing "../" can never escape the upload directory.
 * @param {string} filename
 * @returns {string}
 */
function safeAttachmentName(filename) {
  const raw = String(filename || 'attachment');
  const lastSlash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'));
  const base = lastSlash >= 0 ? raw.slice(lastSlash + 1) : raw;
  const cleaned = base.replace(/[^a-zA-Z0-9.\-_]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return cleaned || 'attachment';
}

/**
 * Decides whether a single attachment may be stored, and why not when it may not.
 * This is the one verdict function: the extension allow-list and the size cap both come
 * from the Settings attachment policy, so no upload path can drift from it.
 * @param {Object} att
 * @param {{allowed_extensions: string[], max_file_bytes: number, max_email_bytes: number}} policy
 * @returns {{ allowed: boolean, reason: string, extension: string }}
 */
function evaluateAttachment(att, policy) {
  const originalName = String((att && (att.filename || att.name)) || '');
  const extension = attachmentExtension(originalName);

  if (!extension) {
    return { allowed: false, reason: 'no_file_extension', extension: '' };
  }
  if (!policy.allowed_extensions.includes(extension)) {
    return { allowed: false, reason: 'extension_not_allowed', extension };
  }

  // Prefer the declared size; fall back to measuring the actual content when it is in memory.
  // The LARGER of the two wins, so an understated declared size cannot smuggle a big file past
  // the cap when the bytes are actually available.
  let size = att && typeof att.size === 'number' ? att.size : null;
  if (att && Buffer.isBuffer(att.content)) {
    size = size === null ? att.content.length : Math.max(size, att.content.length);
  }
  if (size !== null && size > policy.max_file_bytes) {
    return { allowed: false, reason: 'file_too_large', extension };
  }

  return { allowed: true, reason: 'ok', extension, size };
}

/** Plain-English reason text for a skip verdict, shown on the lead record. */
const SKIP_REASON_TEXT = {
  extension_not_allowed: 'file type not allowed',
  file_too_large: 'larger than the per-file limit',
  email_size_limit_reached: 'total attachment size for this email was reached',
  no_file_extension: 'no file extension',
  write_failed: 'could not be saved',
};

/**
 * Builds the human-readable note appended to a lead when attachments were skipped, so a rep can
 * see that something arrived but was not stored (and can ask the customer to resend it).
 * @param {Array} skipped
 * @returns {string}
 */
function formatSkippedAttachmentNote(skipped) {
  if (!skipped || !skipped.length) return '';
  const lines = skipped.map((s) => `• ${s.original_name} — ${SKIP_REASON_TEXT[s.reason] || s.reason}`);
  return `\n\n[Attachments Not Saved (${skipped.length})]\n` + lines.join('\n') +
    '\nAsk the customer to resend these in an accepted file type and size.';
}

/**
 * 23 Dec 2026 (dealer QA DEF-01): uploads used to trust the browser's declared type alone, so "evil.html" sent as
 * application/pdf was stored. uploadVerdict() checks the file name's extension against the allow-list AND that the declared
 * type belongs to that extension; fileSignatureOk() then reads the first bytes on disk (or in memory) and refuses a file
 * whose content is not what its extension says (a renamed .exe / .html / .svg). Shared by every dealer upload path.
 */
const UPLOAD_TYPES = {
  pdf: { mime: /^application\/(pdf|x-pdf)$/, sig: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
  jpg: { mime: /^image\/(jpeg|pjpeg)$/, sig: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: /^image\/(jpeg|pjpeg)$/, sig: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { mime: /^image\/png$/, sig: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  webp: { mime: /^image\/webp$/, sig: (b) => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
  mp4: { mime: /^video\/mp4$/, sig: (b) => b.slice(4, 8).toString('latin1') === 'ftyp' },
  mov: { mime: /^video\/quicktime$/, sig: (b) => ['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(b.slice(4, 8).toString('latin1')) },
  webm: { mime: /^video\/webm$/, sig: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  docx: { mime: /^application\/(vnd\.openxmlformats-officedocument\.wordprocessingml\.document|octet-stream|zip)$/, sig: (b) => b[0] === 0x50 && b[1] === 0x4b },
  xlsx: { mime: /^application\/(vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|octet-stream|zip)$/, sig: (b) => b[0] === 0x50 && b[1] === 0x4b },
  doc: { mime: /^application\/(msword|octet-stream)$/, sig: (b) => b.slice(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])) },
  xls: { mime: /^application\/(vnd\.ms-excel|octet-stream)$/, sig: (b) => b.slice(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])) },
  dwg: { mime: /^(image\/vnd\.dwg|application\/(acad|x-acad|autocad_dwg|dwg|x-dwg|octet-stream)|image\/(x-dwg|x-dxf))$/, sig: (b) => b.slice(0, 4).toString('latin1') === 'AC10' },
  // 23 Dec 2026 (R3-DEF-02): a real DXF: binary ("AutoCAD Binary DXF") or ASCII starting with group code 0 + SECTION
  // (optionally after 999 comment lines). Any other text renamed to .dxf is refused.
  dxf: { mime: /^(application\/(dxf|x-dxf|octet-stream)|image\/(vnd\.dxf|x-dxf)|text\/plain)$/, sig: (b) => {
    if (b.slice(0, 18).toString('latin1') === 'AutoCAD Binary DXF') return true;
    const t = b.slice(0, 4096).toString('latin1'); if (t.includes('\0')) return false;
    return /^\uFEFF?(?:[ \t]*999[ \t]*\r?\n[^\r\n]*\r?\n)*[ \t]*0[ \t]*\r?\n[ \t]*SECTION[ \t]*\r?\n/.test(t); } },
};
function uploadVerdict(file, allowedExts) {
  const ext = attachmentExtension(file && file.originalname);
  const allowed = (allowedExts || Object.keys(UPLOAD_TYPES)).filter((e) => UPLOAD_TYPES[e]);
  if (!ext || !allowed.includes(ext)) return { ok: false, ext, reason: `This file type is not allowed. Allowed: ${allowed.join(', ')}` };
  if (!UPLOAD_TYPES[ext].mime.test(String((file && file.mimetype) || '').toLowerCase())) return { ok: false, ext, reason: 'The file content type does not match its name' };
  return { ok: true, ext };
}
function fileSignatureOk(fileOrPath, ext) {
  const t = UPLOAD_TYPES[String(ext || '').toLowerCase()]; if (!t) return false;
  let head;
  try {
    if (Buffer.isBuffer(fileOrPath)) head = fileOrPath.slice(0, 600);
    else if (fileOrPath && Buffer.isBuffer(fileOrPath.buffer)) head = fileOrPath.buffer.slice(0, 600);
    else { const fs = require('fs'); const p = typeof fileOrPath === 'string' ? fileOrPath : fileOrPath && fileOrPath.path; const fd = fs.openSync(p, 'r'); head = Buffer.alloc(600); const n = fs.readSync(fd, head, 0, 600, 0); fs.closeSync(fd); head = head.slice(0, n); }
  } catch (_) { return false; }
  return head.length >= 4 && !!t.sig(head);
}
/** multer fileFilter: refuses a wrong extension or declared type with a readable 400 message instead of silently dropping it. */
const uploadFilter = (allowedExts) => (req, file, cb) => { const v = uploadVerdict(file, allowedExts); if (v.ok) return cb(null, true); const e = new Error(v.reason); e.status = 400; e.code = 'FILE_TYPE_NOT_ALLOWED'; return cb(e); };
/** After a disk upload: true when the stored bytes match the extension; otherwise the file is deleted. */
function keepIfGenuine(file) {
  if (!file) return true;
  const ext = attachmentExtension(file.originalname);
  if (fileSignatureOk(file, ext)) return true;
  if (file.path) { try { require('fs').unlinkSync(file.path); } catch (_) { /* already gone */ } }
  return false;
}
/** SHA-256 of an uploaded file (disk or memory), for "upload once" duplicate checks. */
function fileSha256(file) {
  const crypto = require('crypto');
  try { if (Buffer.isBuffer(file.buffer)) return crypto.createHash('sha256').update(file.buffer).digest('hex'); return crypto.createHash('sha256').update(require('fs').readFileSync(file.path)).digest('hex'); } catch (_) { return null; }
}

module.exports = {
  UPLOAD_TYPES,
  uploadVerdict,
  fileSignatureOk,
  uploadFilter,
  keepIfGenuine,
  fileSha256,
  attachmentExtension,
  safeAttachmentName,
  evaluateAttachment,
  formatSkippedAttachmentNote,
  SKIP_REASON_TEXT,
};
