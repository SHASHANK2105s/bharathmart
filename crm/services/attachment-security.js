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

module.exports = {
  attachmentExtension,
  safeAttachmentName,
  evaluateAttachment,
  formatSkippedAttachmentNote,
  SKIP_REASON_TEXT,
};
