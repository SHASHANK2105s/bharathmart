/**
 * Email Enquiries IMAP Poller Service
 *
 * Automatically polls an enquiries mailbox over IMAP, extracts leads, and routes them.
 *
 * Features:
 * - Credentials in Settings (empty or disabled = safe no-op)
 * - Source: 'Email'
 * - Deduplication by Message-ID (external_lead_id) and 30-day sender email
 * - Ignore filters: Bounces, Auto-Replies / Out of Office, and Own-Domain mail (@technopac.in)
 * - Attachment extraction and persistence to uploads/email-enquiries/ and technical_data_files,
 *   with an extension allow-list and per-file / per-email size caps. A rejected attachment is
 *   noted on the lead and never fails the whole email.
 * - Sales vs. Service Intent Classification:
 *     * High-confidence equipment sales -> EQUIPMENT_SALES
 *     * High-confidence service/breakdown/AMC -> SERVICE / AMC_REQUEST
 *     * Low-confidence / mixed / ambiguous -> TRIAGE_REQUIRED (unassigned for human review, never guess silently)
 * - Mock provider support for unit and regression testing without external network access
 *
 * IMAP/MIME handling is done by the `imapflow` and `mailparser` libraries. The hand-written TLS
 * socket + hand-rolled MIME parsing that used to live here has been removed: it never performed
 * a real IMAP session, and a partial implementation of a protocol is worse than a well-tested
 * one. This module has been exercised only against the mock message path — the live path has NOT
 * been tested against a real mail server.
 */

const fs = require('fs');
const path = require('path');
const db = require('../db');
const { audit } = require('../routes/audit-log');
const { ingestLeadRecord, ingestWithAttribution } = require('../routes/webhook');
const { classifyEnquiry } = require('./lead-classifier');
const { encryptSecret, decryptSecret, isEncrypted, isEncryptionAvailable } = require('./secret-crypto');
const { createEmailPollerSweep } = require('./email-poller-sweep');
const captureFailures = require('./enquiry-capture-failures');

const uploadPaths = require('../config/uploads');
const UPLOADS_EMAIL_DIR = uploadPaths.uploadPath('email-enquiries');
if (!fs.existsSync(UPLOADS_EMAIL_DIR)) {
  fs.mkdirSync(UPLOADS_EMAIL_DIR, { recursive: true });
}

const DEFAULT_IMAP_CONFIG = {
  enabled: false,
  host: '',
  port: 993,
  tls: true,
  user: '',
  password: '',
  mailbox: 'INBOX',
  own_domain: 'technopac.in',
  poll_interval_minutes: 15,
  dry_run: false,
  last_polled_at: null,
  last_status: null,
  last_error: null,
};

/**
 * Reads the raw `email_imap_config` row, transparently decrypting the stored password and
 * migrating any pre-existing plain-text value to encrypted form on first read.
 *
 * SAFE DEFAULTS:
 * - If the stored password is plain text and an encryption key is available, it is encrypted and
 *   written back immediately.
 * - If the stored password is plain text and NO key is available, the value is still returned to
 *   the caller (so an existing install keeps working) but a loud warning is logged, because the
 *   password is sitting in the database unencrypted.
 *
 * @param {boolean} [maskPassword=true]
 */
function getImapConfig(maskPassword = true) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'email_imap_config'").get();
  let cfg = row ? { ...DEFAULT_IMAP_CONFIG, ...JSON.parse(row.value) } : { ...DEFAULT_IMAP_CONFIG };
  const storedPassword = typeof cfg.password === 'string' ? cfg.password : '';

  if (storedPassword) {
    if (isEncrypted(storedPassword)) {
      const decrypted = decryptSecret(storedPassword);
      if (decrypted === null) {
        // Key rotated or row tampered with. Do not hand back ciphertext as if it were a password.
        console.error('[email-poller] Stored IMAP password could not be decrypted. Re-enter it in Setup > Communication Gateways.');
        cfg.password = '';
      } else {
        cfg.password = decrypted;
      }
    } else {
      // Migration on first read: an existing plain-text value is upgraded in place.
      const encrypted = encryptSecret(storedPassword);
      if (encrypted) {
        cfg.password = storedPassword;
        persistEncryptedPassword(encrypted, row);
        console.log('[email-poller] Migrated the stored IMAP password from plain text to AES-256-GCM encrypted form.');
      } else {
        cfg.password = storedPassword;
        console.warn(
          '[email-poller] WARNING: the IMAP password is stored in PLAIN TEXT because IMAP_ENCRYPTION_KEY is not configured. ' +
          'Run: node scripts/generate-imap-encryption-key.js, then re-enter the password in Setup.'
        );
      }
    }
  } else {
    cfg.password = '';
  }

  cfg.has_password = Boolean(cfg.password);
  // Reports the state of the STORED value, which after a migration is encrypted even though the
  // value we were handed came from disk as plain text.
  cfg.password_encrypted = isEncrypted(
    (() => {
      try {
        const fresh = db.prepare("SELECT value FROM app_settings WHERE key = 'email_imap_config'").get();
        return fresh ? JSON.parse(fresh.value).password : storedPassword;
      } catch (_) {
        return storedPassword;
      }
    })()
  );
  cfg.encryption_key_configured = isEncryptionAvailable();
  if (maskPassword && cfg.password) {
    cfg.password = '••••••••';
  }
  return cfg;
}

/**
 * Writes back just the password field, preserving every other setting in the row.
 * @param {string} encryptedPassword
 * @param {Object|undefined} existingRow
 */
function persistEncryptedPassword(encryptedPassword, existingRow) {
  try {
    const current = existingRow ? JSON.parse(existingRow.value) : {};
    current.password = encryptedPassword;
    db.prepare(`
      INSERT INTO app_settings (key, value, updated_by, updated_at)
      VALUES ('email_imap_config', ?, NULL, ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
    `).run(JSON.stringify(current), Date.now());
  } catch (err) {
    console.error('[email-poller] Failed to migrate the IMAP password to encrypted form:', err.message);
  }
}

/**
 * Reads the password field exactly as it is stored on disk — ciphertext or plain text, whichever
 * it is — without decrypting. Used when a write must preserve the existing stored value.
 * @returns {string}
 */
function readStoredPassword() {
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'email_imap_config'").get();
    if (!row || !row.value) return '';
    const parsed = JSON.parse(row.value);
    return typeof parsed.password === 'string' ? parsed.password : '';
  } catch (_) {
    return '';
  }
}

/**
 * Updates IMAP configuration in app_settings.
 *
 * The password is encrypted with AES-256-GCM before it is written. If no encryption key is
 * configured the new password is REFUSED rather than stored in plain text — a credential that
 * cannot be protected is not a credential we should keep.
 */
function setImapConfig(updates, updatedBy = 1) {
  const current = getImapConfig(false);
  const next = { ...current };

  if (updates.enabled !== undefined) next.enabled = Boolean(updates.enabled);
  if (updates.host !== undefined) next.host = String(updates.host || '').trim();
  if (updates.port !== undefined) next.port = parseInt(updates.port, 10) || 993;
  if (updates.tls !== undefined) next.tls = updates.tls !== false;
  if (updates.user !== undefined) next.user = String(updates.user || '').trim();
  if (updates.mailbox !== undefined) next.mailbox = String(updates.mailbox || 'INBOX').trim();
  if (updates.own_domain !== undefined) next.own_domain = String(updates.own_domain || 'technopac.in').trim().toLowerCase();
  if (updates.poll_interval_minutes !== undefined) {
    const mins = parseInt(updates.poll_interval_minutes, 10);
    if (mins >= 1 && mins <= 1440) next.poll_interval_minutes = mins;
  }
  if (updates.dry_run !== undefined) next.dry_run = Boolean(updates.dry_run);

  // Only update password if a non-masked value was supplied
  let passwordRejected = false;
  if (updates.password !== undefined && updates.password !== '••••••••' && updates.password !== '') {
    const encrypted = encryptSecret(String(updates.password));
    if (encrypted) {
      next.password = encrypted;
    } else {
      // Keep whatever ciphertext is already on disk. Writing `current.password` here would be
      // wrong when the key is missing: `getImapConfig` returns an empty string in that case, so
      // saving it would silently DELETE the stored credential instead of refusing the change.
      next.password = readStoredPassword();
      passwordRejected = true;
      console.error(
        '[email-poller] REFUSED to store the new IMAP password: no IMAP_ENCRYPTION_KEY is configured, so it would have to be saved in plain text. ' +
        'Run: node scripts/generate-imap-encryption-key.js'
      );
    }
  } else if (updates.password === '') {
    next.password = '';
  }

  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES ('email_imap_config', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at
  `).run(JSON.stringify(next), updatedBy, Date.now());

  // Audit records the shape of the configuration only. The password is never included.
  audit(updatedBy, 'imap_settings_updated', 'app_settings', 'email_imap_config', {
    enabled: next.enabled,
    host: next.host,
    port: next.port,
    user: next.user,
    mailbox: next.mailbox,
    own_domain: next.own_domain,
    dry_run: next.dry_run,
    password_updated: updates.password !== undefined && updates.password !== '••••••••',
    password_encrypted: isEncrypted(next.password),
  });

  const result = getImapConfig(true);
  if (passwordRejected) {
    result.password_rejected = true;
    result.password_rejected_reason = 'Encryption key is not configured; the password was not saved.';
  }
  return result;
}

/**
 * Checks whether an incoming email should be ignored (bounce, auto-reply, or own-domain)
 * @param {Object} email
 * @param {string} [ownDomain='technopac.in']
 * @returns {{ ignore: boolean, reason?: string }}
 */
function shouldIgnoreEmail(email, ownDomain = 'technopac.in') {
  const from = String(email.from || email.sender || '').toLowerCase();
  const subject = String(email.subject || '').toLowerCase();
  const headers = email.headers || {};

  // 1. Own-Domain Filter (e.g. someone from @technopac.in mailing internally)
  const normDomain = ownDomain.toLowerCase().replace(/^@/, '').trim();
  if (normDomain && (from.endsWith(`@${normDomain}`) || from.includes(`@${normDomain}>`) || from.includes(`@${normDomain}`))) {
    return { ignore: true, reason: 'own_domain_sender' };
  }

  // 2. Bounce / Delivery Failure Filter
  const bounceSenders = ['mailer-daemon@', 'postmaster@', 'bounce@', 'noreply@', 'no-reply@'];
  if (bounceSenders.some((b) => from.includes(b))) {
    return { ignore: true, reason: 'bounce_or_noreply_sender' };
  }

  const bounceSubjects = [
    'delivery status notification',
    'undelivered mail returned to sender',
    'mail delivery subsystem',
    'returned mail',
    'failure notice',
    'permanent delivery failure',
    'undeliverable',
  ];
  if (bounceSubjects.some((bs) => subject.includes(bs))) {
    return { ignore: true, reason: 'bounce_subject' };
  }

  // Bounce / Auto-reply Headers
  const autoSubmitted = String(headers['auto-submitted'] || '').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') {
    return { ignore: true, reason: `auto_submitted_header_${autoSubmitted}` };
  }
  const xAutoreply = String(headers['x-autoreply'] || '').toLowerCase();
  if (xAutoreply === 'yes') {
    return { ignore: true, reason: 'x_autoreply_header' };
  }
  const precedence = String(headers.precedence || '').toLowerCase();
  if (['bulk', 'junk', 'bounce', 'auto_reply'].includes(precedence)) {
    return { ignore: true, reason: `precedence_header_${precedence}` };
  }

  // 3. Auto-Reply / Out of Office Filter
  const outOfOfficeKeywords = [
    'automatic reply:',
    'out of office:',
    'auto-reply:',
    'vacation responder:',
    'currently out of the office',
    'autoreply:',
  ];
  if (outOfOfficeKeywords.some((kw) => subject.includes(kw))) {
    return { ignore: true, reason: 'out_of_office_autoreply' };
  }

  return { ignore: false };
}

/**
 * Extracts sender name and clean email address from string or object
 */
function parseSender(from) {
  if (!from) return { name: 'Email Lead', email: null };
  if (typeof from === 'object') {
    return {
      name: from.name || (from.address ? from.address.split('@')[0] : 'Email Lead'),
      email: from.address || from.email || null,
    };
  }
  const str = String(from).trim();
  const match = str.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    const rawName = match[1].replace(/["']/g, '').trim();
    return {
      name: rawName || match[2].split('@')[0],
      email: match[2].trim(),
    };
  }
  return {
    name: str.includes('@') ? str.split('@')[0] : str,
    email: str.includes('@') ? str : null,
  };
}

// The attachment security helpers (extension extraction, filename sanitising, the
// allow-list/size verdict, and the skip-reason text) now live in services/attachment-security.js
// so that routes/leads.js can share them without creating a require cycle. They are
// re-exported from the bottom of this file, so every existing caller is unaffected.
const { attachmentExtension, safeAttachmentName, evaluateAttachment, formatSkippedAttachmentNote } = require('./attachment-security');

/**
 * Stores every allowed attachment of one inbound email against the lead.
 * @param {string} leadId
 * @param {Array} attachments
 * @param {Object} [policy] attachment policy override
 * @returns {{ saved: Array, skipped: Array }}
 */
function saveAttachments(leadId, attachments, policy) {
  if (!Array.isArray(attachments) || !attachments.length) return { saved: [], skipped: [] };
  const effectivePolicy = policy || require('./../routes/settings').getAttachmentPolicy();
  const saved = [];
  const skipped = [];
  const now = Date.now();
  let emailBytes = 0;

  for (const att of attachments) {
    const originalName = String((att && (att.filename || att.name)) || `attachment-${Date.now()}`);
    const verdict = evaluateAttachment(att, effectivePolicy);

    if (!verdict.allowed) {
      skipped.push({ original_name: originalName, reason: verdict.reason, extension: verdict.extension });
      continue;
    }

    // Per-email total cap. Once the budget is used up, everything after it is skipped too.
    const size = verdict.size === null || verdict.size === undefined ? 0 : verdict.size;
    if (emailBytes + size > effectivePolicy.max_email_bytes) {
      skipped.push({ original_name: originalName, reason: 'email_size_limit_reached', extension: verdict.extension });
      continue;
    }

    try {
      const safeName = `${now}-${safeAttachmentName(originalName)}`;
      const targetPath = path.join(UPLOADS_EMAIL_DIR, safeName);

      if (att.content) {
        if (Buffer.isBuffer(att.content)) {
          fs.writeFileSync(targetPath, att.content);
        } else if (typeof att.content === 'string') {
          // Detect base64 or raw string
          const isBase64 = att.encoding === 'base64' || /^[A-Za-z0-9+/=]+$/.test(att.content.slice(0, 100));
          fs.writeFileSync(targetPath, att.content, isBase64 ? 'base64' : 'utf8');
        }
      } else if (att.path && fs.existsSync(att.path)) {
        fs.copyFileSync(att.path, targetPath);
      } else {
        // Placeholder file if attachment content was simulated without binary
        fs.writeFileSync(targetPath, `Email attachment: ${originalName}\nReceived: ${new Date(now).toISOString()}`);
      }

      // File path stored relative to the project root, which is what routes/leads.js resolves
      // the download endpoint against.
      const relPath = uploadPaths.toStoredUploadsPath(targetPath);

      db.prepare(`
        INSERT INTO technical_data_files
          (lead_id, field_name, original_name, file_path, uploaded_by, created_at)
        VALUES
          (?, 'email_attachment', ?, ?, NULL, ?)
      `).run(leadId, originalName, relPath, now);

      emailBytes += size;
      saved.push({ original_name: originalName, file_path: relPath, size: size || null });
    } catch (err) {
      // A single unreadable attachment must not fail the email.
      console.warn('[email-poller] Failed to save attachment:', err.message);
      skipped.push({ original_name: originalName, reason: 'write_failed', extension: verdict.extension });
    }
  }

  return { saved, skipped };
}

/**
 * Ingests a single email message into the CRM
 * @param {Object} message
 * @param {Object} options
 * @returns {Object} result
 */
function ingestEmailMessage(message, options = {}) {
  const { ownDomain = 'technopac.in', dryRun = false } = options;

  // 1. Message-ID Deduplication & Extraction
  const rawMsgId = message.messageId || message.message_id || message.id || message['message-id'];
  const messageId = rawMsgId ? String(rawMsgId).trim() : null;

  if (messageId) {
    const existing = db.prepare('SELECT id, owner_id, status FROM leads WHERE external_lead_id = ?').get(messageId);
    if (existing) {
      captureFailures.resolveByExternalId('Email', messageId, existing.id, 'Matched an enquiry already captured from this email.');
      return {
        success: true,
        action: 'skipped_duplicate',
        reason: 'message_id_already_ingested',
        message_id: messageId,
        lead_id: existing.id,
      };
    }
  }

  // 2. Ignore Filters: Bounces, Out-of-Office, Own-Domain
  const ignoreCheck = shouldIgnoreEmail(message, ownDomain);
  if (ignoreCheck.ignore) {
    return {
      success: true,
      action: 'ignored',
      reason: ignoreCheck.reason,
      message_id: messageId,
    };
  }

  // 3. Sender Extraction
  const sender = parseSender(message.from || message.sender);
  if (!sender.email) {
    captureFailures.recordFailure({ source: 'Email', payload: { source: 'Email', external_lead_id: messageId, messageId, subject: message.subject || '', body: message.body || message.text || '', manual_review_required: true }, reason: 'Sender email could not be parsed; a user with access must verify the sender details before retrying.' });
    return {
      success: false,
      action: 'rejected',
      error: 'Sender email could not be parsed from email payload',
      message_id: messageId,
    };
  }

  // Extract phone number from text if present
  const bodyText = String(message.body || message.text || message.html || '');
  const phoneMatch = bodyText.match(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/);
  const detectedPhone = phoneMatch ? phoneMatch[0].replace(/[\s-]/g, '') : null;

  // Company detection from domain or body
  let company = null;
  const domain = sender.email.split('@')[1];
  const genericDomains = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'rediffmail.com'];
  if (domain && !genericDomains.includes(domain.toLowerCase())) {
    company = domain.split('.')[0];
    company = company.charAt(0).toUpperCase() + company.slice(1);
  }

  // 4. Intent Classification (Sales vs Service vs Triage)
  // Standing rule: Low-confidence sales-vs-service classification goes to triage for a human; never guess silently.
  const classified = classifyEnquiry({
    subject: message.subject,
    body: bodyText,
  });

  const subjectStr = String(message.subject || '(No Subject)').trim();
  const notesHeader = [
    `[Inbound Email Enquiry]`,
    `Subject: ${subjectStr}`,
    `From: ${sender.name} <${sender.email}>`,
    messageId ? `Message-ID: ${messageId}` : null,
    `Classification: ${classified.intent} (${classified.confidence} confidence)`,
    `Reason: ${classified.reason}`,
  ].filter(Boolean).join('\n');

  const fullNotes = `${notesHeader}\n\n${bodyText}`.slice(0, 5000);

  if (dryRun) {
    return {
      success: true,
      action: 'simulated_dry_run',
      message_id: messageId,
      sender,
      classification: classified,
    };
  }

  // 5. Ingestion Engine Call
  const leadPayload = {
    name: sender.name || 'Email Enquirer',
    email: sender.email,
    phone: detectedPhone || undefined,
    company: company || undefined,
    source: 'Email',
    source_detail: `Email: ${subjectStr}`.slice(0, 100),
    external_lead_id: messageId,
    state: classified.extractedState || null,
    city: classified.extractedCity || null,
    product: classified.product || null,
    category: classified.category, // 'EQUIPMENT_SALES', 'SERVICE', 'AMC_REQUEST', or 'TRIAGE_REQUIRED'
    notes: fullNotes,
  };

  const ingestionResult = (ingestWithAttribution || ingestLeadRecord)(leadPayload);

  if (!ingestionResult.ok && !ingestionResult.duplicate) {
    captureFailures.recordFailure({ source: 'Email', payload: { ...message, source: 'Email', external_lead_id: messageId, attachments: (message.attachments || []).map((a) => ({ filename: a.filename || a.name || 'attachment', size: a.size || null, contentType: a.contentType || null })) }, reason: ingestionResult.error || 'Email capture failed' });
    return {
      success: false,
      action: 'ingestion_failed',
      error: ingestionResult.error,
      details: ingestionResult.details,
      message_id: messageId,
    };
  }

  const leadId = ingestionResult.lead_id;
  if (messageId) captureFailures.resolveByExternalId('Email', messageId, leadId, 'Email captured successfully.');

  // 6. Save Attachments. Rejected files are noted on the lead instead of failing the email.
  let savedAttachments = [];
  let skippedAttachments = [];
  if (leadId && message.attachments && Array.isArray(message.attachments) && message.attachments.length) {
    const outcome = saveAttachments(leadId, message.attachments);
    savedAttachments = outcome.saved;
    skippedAttachments = outcome.skipped;

    const noteBlocks = [];
    if (savedAttachments.length) {
      noteBlocks.push(`\n\n[Attachments Saved (${savedAttachments.length})]\n` +
        savedAttachments.map((a) => `• ${a.original_name} (${a.file_path})`).join('\n'));
    }
    const skippedNote = formatSkippedAttachmentNote(skippedAttachments);
    if (skippedNote) noteBlocks.push(skippedNote);
    if (noteBlocks.length) {
      db.prepare("UPDATE leads SET notes = COALESCE(notes, '') || ? WHERE id = ?").run(noteBlocks.join(''), leadId);
    }
  }

  return {
    success: true,
    action: ingestionResult.created ? 'lead_created' : 'lead_updated_duplicate',
    lead_id: leadId,
    status: ingestionResult.status || 'new',
    assigned_to: ingestionResult.assigned_to || null,
    classification: classified,
    attachments_saved: savedAttachments.length,
    attachments_skipped: skippedAttachments,
    duplicate: Boolean(ingestionResult.duplicate),
    message_id: messageId,
  };
}

/**
 * Polls the IMAP mailbox.
 * Supports:
 * - Mock messages array for tests & verification without credentials
 * - Safe no-op when unconfigured or disabled
 * - Real TLS connection when configured
 * 
 * @param {Object} [options]
 * @param {Object} [options.config]
 * @param {Array} [options.mockMessages]
 * @returns {Promise<Object>} poll summary
 */
async function executeImapPoll(options = {}) {
  const config = options.config || getImapConfig(false);
  const now = Date.now();

  // 1. Unconfigured or Disabled Guard: Safe No-Op
  if (!options.mockMessages && (!config.enabled || !config.host || !config.user)) {
    return {
      success: true,
      enabled: false,
      configured: false,
      message: 'Email IMAP poller is unconfigured or disabled — no-op',
      polled: 0,
      created: 0,
      duplicates: 0,
      ignored: 0,
      timestamp: now,
    };
  }

  // 2. Mock Messages Provider (Used for test suites & dry-run verifications)
  if (options.mockMessages && Array.isArray(options.mockMessages)) {
    let createdCount = 0;
    let duplicateCount = 0;
    let ignoredCount = 0;
    const processed = [];

    for (const msg of options.mockMessages) {
      const res = ingestEmailMessage(msg, {
        ownDomain: config.own_domain || 'technopac.in',
        dryRun: config.dry_run,
      });

      if (res.action === 'lead_created') createdCount++;
      else if (res.action === 'skipped_duplicate' || res.action === 'lead_updated_duplicate') duplicateCount++;
      else if (res.action === 'ignored') ignoredCount++;

      processed.push(res);
    }

    return {
      success: true,
      enabled: true,
      configured: true,
      provider: 'mock',
      polled: options.mockMessages.length,
      created: createdCount,
      duplicates: duplicateCount,
      ignored: ignoredCount,
      processed,
      timestamp: now,
    };
  }

  // 3. Real Live IMAP Execution via imapflow.
  //
  // NOT TESTED LIVE. This branch has only ever been exercised against the mock message path and
  // offline unit tests; it has not been run against a real mail server. Treat the first real
  // sweep as a supervised rollout.
  return executeLiveImapPoll(config);
}

/**
 * Normalizes one parsed MIME message into the shape ingestEmailMessage() expects.
 * @param {Object} parsed mailparser output
 * @returns {Object}
 */
function toIngestableMessage(parsed) {
  const from = parsed.from && parsed.from.value && parsed.from.value[0] ? parsed.from.value[0] : null;
  const textBody = [parsed.text, parsed.html].filter(Boolean).join('\n').trim();

  const attachments = (parsed.attachments || []).map((a) => ({
    filename: a.filename || a.cid || `attachment-${a.size || 0}`,
    content: a.content,
    encoding: a.encoding,
    size: a.size,
    contentType: a.contentType,
  }));

  return {
    messageId: parsed.messageId || null,
    subject: parsed.subject || '',
    from: from ? { name: from.name, address: from.address } : null,
    body: textBody,
    text: parsed.text || '',
    html: parsed.html || '',
    headers: parsed.headers || {},
    date: parsed.date || null,
    attachments,
  };
}

/**
 * Connects to the configured mailbox with imapflow, fetches unseen messages, and ingests them.
 * Marks messages as \Seen only when ingestion actually created or updated a lead, so a message
 * that was ignored (a bounce, internal mail) is not silently marked as handled.
 *
 * @param {Object} config
 * @returns {Promise<Object>} poll summary
 */
async function executeLiveImapPoll(config) {
  const { ImapFlow } = require('imapflow');
  const { simpleParser } = require('mailparser');

  const now = Date.now();
  const ownDomain = config.own_domain || 'technopac.in';
  const summary = {
    success: true,
    enabled: true,
    configured: true,
    provider: 'imapflow',
    polled: 0,
    created: 0,
    duplicates: 0,
    ignored: 0,
    processed: [],
    timestamp: now,
  };

  if (!config.password) {
    return {
      ...summary,
      success: false,
      error: 'No mailbox password is configured. Re-enter it in Setup > Communication Gateways.',
    };
  }

  let client;
  try {
    client = new ImapFlow({
      host: config.host,
      port: config.port || 993,
      secure: config.tls !== false,
      auth: { user: config.user, pass: config.password },
      logger: false,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 30000,
    });

    await client.connect();
    const lock = await client.getMailboxLock(config.mailbox || 'INBOX');
    try {
      // Unseen only. Messages already marked \Seen were handled on an earlier sweep.
      for await (const message of client.fetch({ seen: false }, { source: true, envelope: true })) {
        summary.polled++;
        if (!message.source) continue;

        let parsed;
        try {
          parsed = await simpleParser(message.source);
        } catch (parseErr) {
          console.warn('[email-poller] Failed to parse a message:', parseErr.message);
          captureFailures.recordFailure({ source: 'Email', payload: { source: 'Email', external_lead_id: `imap-uid:${message.uid}`, message_uid: message.uid, parse_failed: true }, reason: 'Email could not be parsed; the original message remains unread for the next mailbox poll.' });
          summary.processed.push({ action: 'parse_failed', error: parseErr.message });
          continue;
        }

        const result = ingestEmailMessage(toIngestableMessage(parsed), {
          ownDomain,
          dryRun: config.dry_run,
        });

        summary.processed.push({ action: result.action, lead_id: result.lead_id || null, reason: result.reason || null });
        if (result.action === 'lead_created') summary.created++;
        else if (result.action === 'skipped_duplicate' || result.action === 'lead_updated_duplicate') summary.duplicates++;
        else if (result.action === 'ignored') summary.ignored++;

        // In dry-run, or on a message we skipped entirely, leave it unseen for the next sweep.
        const handled = !config.dry_run && ['lead_created', 'lead_updated_duplicate', 'skipped_duplicate'].includes(result.action);
        if (handled) {
          try {
            await client.messageFlagsAdd(message.uid, ['\\Seen'], { uid: true });
          } catch (flagErr) {
            console.warn('[email-poller] Could not mark a message as seen:', flagErr.message);
          }
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
  } catch (err) {
    console.warn('[email-poller] Live IMAP error:', err.message);
    return {
      ...summary,
      success: false,
      error: err.message,
      timestamp: Date.now(),
    };
  }

  summary.timestamp = Date.now();
  return summary;
}

// 23 Dec 2026 (Inside Sales audit DEF-IS-13): the mailbox pull is an automation job ('email_imap', services/automation-jobs.js)
// with run history, IT alerts, a catch-up run after a restart and Run Now. The time of the last attempt is kept in the
// stored settings, so a restart neither skips a due poll nor polls again early, and a failing mailbox is retried on
// its interval rather than every minute. A run is recorded as failed when the poll reports success: false.
function recordPollState(fields) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'email_imap_config'").get();
  let cfg = {}; try { cfg = row ? JSON.parse(row.value) || {} : {}; } catch (_) { cfg = {}; }
  const next = { ...cfg, ...fields };
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('email_imap_config', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(JSON.stringify(next), Date.now());
}
async function runScheduledEmailPoll({ force = false, now = Date.now() } = {}) {
  const cfg = getImapConfig(false);
  if (!cfg.enabled || !cfg.host || !cfg.user) return { configured: false };
  const last = Number(cfg.last_polled_at) || 0;
  const { isEmailPollDue } = require('./email-poller-sweep');
  if (!force && last && !isEmailPollDue(now, last, cfg.poll_interval_minutes)) return { configured: true, due: 0 };
  recordPollState({ last_polled_at: now });
  let result;
  try { result = await runEmailImapPollerSweep(); } catch (err) { result = { success: false, error: err.message }; }
  if (!result) return { configured: false };
  recordPollState({ last_status: result.success === false ? 'failed' : 'success', last_error: result.success === false ? String(result.error || 'failed').slice(0, 300) : null });
  try { require('./integration-health').record('email_inbox', result.success !== false, result.success === false ? `mailbox poll failed: ${result.error || 'failed'}` : `mailbox read (${Number(result.polled) || 0} message(s))`); } catch (_) { /* optional */ }
  return result.success === false ? result : { success: true, polled: Number(result.polled) || 0, created: Number(result.created) || 0, ignored: Number(result.ignored) || 0 };
}

const runEmailImapPollerSweep = createEmailPollerSweep({
  getConfig: () => getImapConfig(false),
  executePoll: ({ config }) => executeImapPoll({ config }),
  onSuccess: (result) => {
    console.log(`[email-poller] Sweep complete: polled=${result.polled}, created=${result.created}, ignored=${result.ignored}`);
  },
});

module.exports = {
  getImapConfig,
  setImapConfig,
  shouldIgnoreEmail,
  parseSender,
  saveAttachments,
  attachmentExtension,
  safeAttachmentName,
  evaluateAttachment,
  formatSkippedAttachmentNote,
  toIngestableMessage,
  ingestEmailMessage,
  executeImapPoll,
  executeLiveImapPoll,
  runEmailImapPollerSweep,
  runScheduledEmailPoll,
  DEFAULT_IMAP_CONFIG,
};
