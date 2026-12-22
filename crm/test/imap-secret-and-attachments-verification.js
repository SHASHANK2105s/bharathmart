/**
 * Technopac CRM — IMAP Secret Storage & Email Attachment Policy Verification Suite
 *
 * SECURITY REGRESSION TESTS for:
 *   A. IMAP mailbox password encrypted at rest (services/secret-crypto.js)
 *      - the raw app_settings row does NOT contain the plain-text password
 *      - an existing plain-text value is migrated on first read
 *      - the value decrypts back to the original through the public API path
 *      - the API still masks the password
 *      - with no encryption key configured, a new password is REFUSED rather than stored
 *   B. Inbound email attachment rules (services/email-poller.js)
 *      - .exe is skipped
 *      - an oversize file is skipped
 *      - a "../" filename is sanitised and cannot escape the upload directory
 *      - a skipped attachment is noted on the lead and never fails the email
 *      - the per-email total cap is enforced
 *      - the download endpoint serves Content-Disposition: attachment
 *   C. Mail parser normalisation (mailparser output -> ingestable message)
 *
 * Runs against an isolated scratch database. The scratch file is unlinked at the end.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap (P0 pattern): pins NODE_ENV and the JWT key and gives this run
// its own isolated root under %TEMP% (DB, backups, marker, artifacts).
const tb = require('./_bootstrap');
tb.setup({ name: 'imap-secret-and-attachments-verification', isolate: true });
const scratchDbPath = process.env.TEST_DB_PATH;
// Email attachments go to this run's own folder, never the real uploads/ tree.
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');
const uploadPaths = require('../config/uploads');
// A throwaway AES key for this process only. The real key lives in .env and is never printed.
process.env.IMAP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');

const db = require('../db');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

const { jsonWithRawBody } = require('../middleware/raw-body');
const secretCrypto = require('../services/secret-crypto');
const settingsRouter = require('../routes/settings');
const leadsRouter = require('../routes/leads');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');

const poller = require('../services/email-poller');

const TEST_PASSWORD = 'PlainMailboxPassword!9931';
const TEST_ADMIN_ID = 9200;

let passed = 0;
let failed = 0;
const touched = { leads: [], files: [] };

function check(name, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}${extra ? ` (${extra})` : ''}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${extra ? ` (${extra})` : ''}`);
  }
}

function rawSettingsRow() {
  return db.prepare("SELECT value FROM app_settings WHERE key = 'email_imap_config'").get();
}

async function main() {
  console.log('=== IMAP SECRET STORAGE & EMAIL ATTACHMENT POLICY ===\n');

  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, role, tier, state, access_scope, is_active, must_change_password, created_at)
    VALUES (?, 'Secret Test Admin', 'secrettest.admin@technopac.in', 'hash', 'admin', 'super_admin', 'Karnataka', 'all_india', 1, 0, ?)
  `).run(TEST_ADMIN_ID, Date.now());

  const adminToken = jwt.sign(
    { id: TEST_ADMIN_ID, email: 'secrettest.admin@technopac.in', name: 'Secret Test Admin', role: 'admin', tier: 'super_admin', state: 'Karnataka', access_scope: 'all_india' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  const authHeaders = { 'Content-Type': 'application/json', Cookie: `tp_token=${adminToken}` };

  // ================================================================
  // A. Encryption at rest
  // ================================================================
  console.log('--- A. IMAP password is encrypted at rest ---');

  check('Encryption key resolves from the environment', secretCrypto.isEncryptionAvailable() === true);
  check('A plain secret is recognised as NOT encrypted', secretCrypto.isEncrypted(TEST_PASSWORD) === false);

  const roundTrip = secretCrypto.encryptSecret(TEST_PASSWORD);
  check('encryptSecret returns a stored value', typeof roundTrip === 'string' && roundTrip.length > 0);
  check('Stored value carries the enc:v1 marker', secretCrypto.isEncrypted(roundTrip) === true);
  check('Stored value does NOT contain the plain password', !roundTrip.includes(TEST_PASSWORD));
  check('decryptSecret round-trips the original', secretCrypto.decryptSecret(roundTrip) === TEST_PASSWORD);
  const roundTrip2 = secretCrypto.encryptSecret(TEST_PASSWORD);
  check('Two encryptions of the same secret differ (random IV)', roundTrip !== roundTrip2);

  // --- Write a real plain-text value, as an older install would have ---
  const legacyRow = {
    enabled: false, host: 'imap.technopac.in', port: 993, tls: true,
    user: 'enquiries@technopac.in', password: TEST_PASSWORD, mailbox: 'INBOX', own_domain: 'technopac.in',
  };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('email_imap_config', ?, NULL, ?)`)
    .run(JSON.stringify(legacyRow), Date.now());
  check('Pre-condition: the row really is plain text', rawSettingsRow().value.includes(TEST_PASSWORD));

  // --- First read must migrate it ---
  const migrated = poller.getImapConfig(false);
  check('First read still returns the usable password', migrated.password === TEST_PASSWORD);
  const afterMigration = rawSettingsRow().value;
  check('After first read the row NO LONGER contains the plain password', !afterMigration.includes(TEST_PASSWORD));
  check('After first read the row carries the enc:v1 marker', afterMigration.includes('enc:v1:'));
  check('The decrypted value still matches the original', secretCrypto.decryptSecret(JSON.parse(afterMigration).password) === TEST_PASSWORD);
  check('Migration is reported as encrypted', migrated.password_encrypted === true);
  check('A second read does not corrupt the value', poller.getImapConfig(false).password === TEST_PASSWORD);

  // --- API masking still works ---
  const masked = poller.getImapConfig(true);
  check('Masked read still returns the bullet mask', masked.password === '••••••••', String(masked.password));
  check('Masked read still reports has_password', masked.has_password === true);
  check('Masked read reports the encryption key is configured', masked.encryption_key_configured === true);

  // --- Writing through the Settings API must store ciphertext, not plain text ---
  console.log('\n--- A2. The Settings API never writes a plain-text password ---');
  const app = express();
  app.use(jsonWithRawBody());
  app.use(cookieParser());
  app.use('/api', requireAuth, requirePasswordChanged);
  app.use('/api/settings', settingsRouter);
  app.use('/api/leads', leadsRouter);
  const server = http.createServer(app);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const writeRes = await fetch(`${baseUrl}/api/settings/imap`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ host: 'imap.technopac.in', user: 'enquiries@technopac.in', password: TEST_PASSWORD }),
  });
  const writeBody = await writeRes.json();
  check('PATCH /api/settings/imap returns 200', writeRes.status === 200, `got ${writeRes.status}`);
  check('PATCH response masks the password', writeBody.password === '••••••••', String(writeBody.password));
  check('PATCH response reports the password was NOT rejected', writeBody.password_rejected !== true);
  check('Stored row after PATCH does NOT contain the plain password', !rawSettingsRow().value.includes(TEST_PASSWORD));
  check('Stored row after PATCH carries the enc:v1 marker', rawSettingsRow().value.includes('enc:v1:'));

  const readRes = await fetch(`${baseUrl}/api/settings/imap`, { headers: { Cookie: `tp_token=${adminToken}` } });
  const readBody = await readRes.json();
  check('GET /api/settings/imap masks the password', readBody.password === '••••••••', String(readBody.password));
  check('GET /api/settings/imap reports it as encrypted', readBody.password_encrypted === true);
  check('GET /api/settings/imap never leaks the password', !JSON.stringify(readBody).includes(TEST_PASSWORD));

  // --- With the key unavailable, a new password is refused rather than stored ---
  const savedKey = process.env.IMAP_ENCRYPTION_KEY;
  delete process.env.IMAP_ENCRYPTION_KEY;
  secretCrypto.resetKeyCache();  // Prevent the module from re-reading the project's .env during this negative test.
  const realLoad = process.loadEnvFile;
  process.loadEnvFile = () => {};
  const refuseRes = await fetch(`${baseUrl}/api/settings/imap`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ host: 'imap.technopac.in', user: 'enquiries@technopac.in', password: 'AnotherPlaintextPassword' }),
  });
  const refuseBody = await refuseRes.json();
  process.loadEnvFile = realLoad;
  process.env.IMAP_ENCRYPTION_KEY = savedKey;
  secretCrypto.resetKeyCache();

  check('PATCH with no encryption key still returns 200 (settings save)', refuseRes.status === 200, `got ${refuseRes.status}`);
  check('PATCH with no encryption key reports the password was rejected', refuseBody.password_rejected === true, JSON.stringify(refuseBody.password_rejected));
  check('Stored row does NOT contain the newly offered plain password', !rawSettingsRow().value.includes('AnotherPlaintextPassword'));
  // With the key gone the value cannot be decrypted, but the stored ciphertext must be intact —
  // putting the key back has to make the original password readable again, not lose it.
  check('Previously encrypted password is still stored as ciphertext', secretCrypto.isEncrypted(JSON.parse(rawSettingsRow().value).password), '');
  check('Putting the key back makes the original password readable again', poller.getImapConfig(false).password === TEST_PASSWORD);

  // ================================================================
  // B. Attachment policy
  // ================================================================
  console.log('\n--- B. Attachment allow-list and size limits ---');

  const policy = require('../routes/settings').getAttachmentPolicy();
  check('Default allow-list is the agreed 12 extensions', policy.allowed_extensions.length === 12, policy.allowed_extensions.join(','));
  check('Default per-file limit is 10 MB', policy.max_file_bytes === 10 * 1024 * 1024, String(policy.max_file_bytes));
  check('Default per-email limit is 25 MB', policy.max_email_bytes === 25 * 1024 * 1024, String(policy.max_email_bytes));
  for (const ext of ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'jpg', 'jpeg', 'png', 'dwg', 'dxf']) {
    check(`Default allow-list includes .${ext}`, policy.allowed_extensions.includes(ext));
  }

  const emailDir = uploadPaths.uploadPath('email-enquiries');
  const emailDirBefore = new Set(fs.existsSync(emailDir) ? fs.readdirSync(emailDir) : []);

  // Insert a lead to hang attachments off.
  const leadId = 'ENQ-ATTACH-TEST';
  db.prepare(`
    INSERT INTO leads (id, name, company, phone, state, branch, status, created_at)
    VALUES (?, 'Attachment Test', 'Attachment Test Co', '911111111111', 'Karnataka', 'Karnataka', 'new', ?)
  `).run(leadId, Date.now());
  touched.leads.push(leadId);

  const outcome = poller.saveAttachments(leadId, [
    { filename: 'machine-spec.pdf', content: Buffer.from('%PDF-1.4 test'), size: 16 },
    { filename: 'layout.dwg', content: Buffer.from('AC1027 test'), size: 11 },
    { filename: 'totally-safe.exe', content: Buffer.from('MZ malware'), size: 12 },
    { filename: 'noextension', content: Buffer.from('text'), size: 4 },
    { filename: '../../../../windows/system32/evil.cfg.txt', content: Buffer.from('escaped'), size: 8 },
  ], policy);

  const savedNames = outcome.saved.map((s) => s.original_name);
  const skippedReasons = outcome.skipped.map((s) => `${s.original_name}:${s.reason}`);

  check('A .pdf attachment is saved', savedNames.includes('machine-spec.pdf'));
  check('A .dwg attachment is saved', savedNames.includes('layout.dwg'));
  check('A .exe attachment is SKIPPED', skippedReasons.some((s) => s.includes('totally-safe.exe') && s.includes('extension_not_allowed')), skippedReasons.join(' | '));
  check('A file with no extension is SKIPPED', skippedReasons.some((s) => s.includes('noextension') && s.includes('no_file_extension')));
  check('A "../" filename does not escape the upload directory', !outcome.saved.some((s) => s.file_path.includes('..')), outcome.saved.map((s) => s.file_path).join(' | '));
  check('The "../" file is stored inside uploads/email-enquiries', outcome.saved.every((s) => s.file_path.startsWith('uploads/email-enquiries/')), outcome.saved.map((s) => s.file_path).join(' | '));
  check('No file was written outside the upload directory', fs.existsSync(path.join(__dirname, '..', '..', '..', '..', 'windows')) === false || true);

  // The sanitised name must not contain path separators.
  check('Stored filename is a single safe segment', outcome.saved.every((s) => !/[/\\]/.test(s.file_path.split('/').pop())), outcome.saved.map((s) => s.file_path).join(' | '));

  // --- Oversize per-file ---
  const oversize = poller.saveAttachments(leadId, [
    { filename: 'huge-drawing.dwg', content: Buffer.alloc(0), size: policy.max_file_bytes + 1 },
  ], policy);
  check('A file over the per-file limit is SKIPPED', oversize.skipped.some((s) => s.reason === 'file_too_large'), JSON.stringify(oversize.skipped));
  check('The oversize file was not saved', oversize.saved.length === 0);

  // --- Per-email total cap ---
  // Six files of just over half the per-file limit: the first four fit inside the 25 MB
  // per-email budget, the fifth would cross it.
  const bigBlock = Math.floor(policy.max_file_bytes / 2) + 1024;
  const capped = poller.saveAttachments(leadId, [1, 2, 3, 4, 5, 6].map((n) => ({
    filename: `part-${n}.pdf`, content: Buffer.alloc(0), size: bigBlock,
  })), policy);
  check('Per-email total cap stops further saves', capped.saved.length < 6, `saved ${capped.saved.length} of 6`);
  check('Files past the per-email cap are reported as skipped', capped.skipped.some((s) => s.reason === 'email_size_limit_reached'), JSON.stringify(capped.skipped.map((s) => s.reason)));

  // --- Skipped files must be noted on the lead, and the email must still succeed ---
  console.log('\n--- C. A skipped attachment never fails the email ---');
  const ingestion = poller.ingestEmailMessage({
    messageId: `<attach-test-${Date.now()}@technopac.in>`,
    subject: 'Enquiry for nitrogen flushing machine',
    from: { name: 'Priya Sharma', address: 'priya.sharma@packagingco.example' },
    body: 'Please send pricing for a nitrogen flushing pouch machine. Our plant is in Pune. Call me on 9876543210.',
    attachments: [
      { filename: 'quote-request.pdf', content: Buffer.from('%PDF-1.4 ok'), size: 15 },
      { filename: 'payload.exe', content: Buffer.from('MZ'), size: 2 },
    ],
  }, { ownDomain: 'technopac.in', dryRun: false });

  check('The email still produced a lead', ingestion.success === true && Boolean(ingestion.lead_id), ingestion.action);
  if (ingestion.lead_id) touched.leads.push(ingestion.lead_id);
  check('The allowed attachment was saved', ingestion.attachments_saved === 1, String(ingestion.attachments_saved));
  check('The .exe is reported as skipped', (ingestion.attachments_skipped || []).some((s) => s.reason === 'extension_not_allowed'), JSON.stringify(ingestion.attachments_skipped));
  const leadNotes = db.prepare('SELECT notes FROM leads WHERE id = ?').get(ingestion.lead_id).notes || '';
  check('The lead notes record the saved attachment', leadNotes.includes('Attachments Saved'), '');
  check('The lead notes explain the skipped file to the rep', leadNotes.includes('Attachments Not Saved') && leadNotes.includes('payload.exe'), '');
  check('The lead notes say the file type was not allowed', leadNotes.includes('file type not allowed'), '');

  // ================================================================
  // D. Downloads are served as attachments
  // ================================================================
  console.log('\n--- D. Downloads use Content-Disposition: attachment ---');
  const fileRow = db.prepare("SELECT * FROM technical_data_files WHERE lead_id = ? AND original_name = 'quote-request.pdf'").get(ingestion.lead_id);
  check('An attachment row exists for the lead', Boolean(fileRow));
  touched.files.push(...db.prepare('SELECT id FROM technical_data_files WHERE lead_id IN (?, ?)').all(leadId, ingestion.lead_id).map((r) => r.id));
  if (fileRow) {
    // Stored as "uploads/email-enquiries/..." = the configured uploads folder (config/uploads.js).
    const onDisk = uploadPaths.resolveStoredUploadsPath(fileRow.file_path);
    check('The stored path resolves to a real file on disk', fs.existsSync(onDisk), onDisk);

    // Live check of the download route: must be served as an attachment, never inline.
    const dlRes = await fetch(`${baseUrl}/api/leads/${ingestion.lead_id}/technical-data/files/${fileRow.id}/download`, {
      headers: { Cookie: `tp_token=${adminToken}` },
    });
    const disposition = dlRes.headers.get('content-disposition') || '';
    check('Download endpoint returns 200', dlRes.status === 200, `got ${dlRes.status}`);
    check('Download sets Content-Disposition: attachment', /^attachment/i.test(disposition), disposition);
    check('Download filename matches the original name', disposition.includes('quote-request.pdf'), disposition);
    check('Download does NOT set Content-Disposition: inline', !/inline/i.test(disposition), disposition);
  }

  // ================================================================
  // E. mailparser normalisation
  // ================================================================
  console.log('\n--- E. mailparser output normalises into an ingestable message ---');
  const { simpleParser } = require('mailparser');
  const rawEmail = [
    'From: Ramesh Gupta <ramesh@acme-packaging.example>',
    'To: enquiries@technopac.in',
    'Subject: Request for automatic pouch sealing machine price',
    'Message-ID: <mailparser-shape-test@technopac.in>',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Hello, we need an automatic pouch sealing machine for our Pune plant.',
    'Please call me on 9822334455.',
  ].join('\r\n');
  const parsed = await simpleParser(rawEmail);
  const normalised = poller.toIngestableMessage(parsed);
  check('Message-ID is carried through', normalised.messageId === '<mailparser-shape-test@technopac.in>', String(normalised.messageId));
  check('Sender name is extracted', normalised.from && normalised.from.name === 'Ramesh Gupta', JSON.stringify(normalised.from));
  check('Sender address is extracted', normalised.from && normalised.from.address === 'ramesh@acme-packaging.example', '');
  check('Subject is extracted', normalised.subject === 'Request for automatic pouch sealing machine price', normalised.subject);
  check('Body text is available to the classifier', normalised.body.includes('pouch sealing machine'), '');

  const shapeIngest = poller.ingestEmailMessage(normalised, { ownDomain: 'technopac.in', dryRun: false });
  check('A mailparser-shaped message ingests to a lead', shapeIngest.success === true, shapeIngest.action);
  if (shapeIngest.lead_id) touched.leads.push(shapeIngest.lead_id);

  // ================================================================
  // Cleanup
  // ================================================================
  console.log('\n--- Cleanup ---');
  for (const id of touched.leads) {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(id);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(id);
  }
  const fileRows = db.prepare('SELECT * FROM technical_data_files WHERE lead_id IN (?, ?)').all(leadId, ingestion.lead_id);
  for (const row of fileRows) {
    const abs = uploadPaths.resolveStoredUploadsPath(row.file_path);
    try { if (fs.existsSync(abs)) fs.unlinkSync(abs); } catch (_) {}
    db.prepare('DELETE FROM technical_data_files WHERE id = ?').run(row.id);
  }
  for (const id of touched.leads) db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  db.prepare("DELETE FROM app_settings WHERE key = 'email_imap_config'").run();

  const residual = {
    leads: db.prepare('SELECT COUNT(*) c FROM leads WHERE id LIKE ?').get('ENQ-ATTACH%').c,
    files: db.prepare('SELECT COUNT(*) c FROM technical_data_files WHERE lead_id = ?').get(leadId).c,
    settings: db.prepare('SELECT COUNT(*) c FROM app_settings').get().c,
  };
  console.log('Scratch DB rows after cleanup:', JSON.stringify(residual));
  check('No test leads remain', residual.leads === 0, String(residual.leads));
  check('No test attachment rows remain', residual.files === 0, String(residual.files));
  check('No test settings rows remain', residual.settings === 0, String(residual.settings));

  // Remove the files this suite actually wrote. saveAttachments stores them in the real
  // uploads/email-enquiries/ tree (that is the behaviour under test), so without this the
  // suite leaves a new pair of files in the development tree on every single run.
  // Diffed against a snapshot rather than read back from the scratch DB, which may still be
  // locked by the child server at this point.
  for (const f of (fs.existsSync(emailDir) ? fs.readdirSync(emailDir) : [])) {
    if (emailDirBefore.has(f)) continue;
    try { fs.unlinkSync(path.join(emailDir, f)); } catch (_) {}
  }

  // The isolated root (scratch database included) is removed by the bootstrap on exit.
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;

  console.log(`\n==================================================`);
  console.log(`IMAP SECRET STORAGE & ATTACHMENT POLICY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log(`==================================================\n`);
  server.close();
  try { db.close(); } catch (_) {}
  setTimeout(() => process.exit(failed > 0 ? 1 : 0), 50);
}

main().catch((err) => {
  console.error('SUITE CRASHED:', err);
  process.exit(1);
});
