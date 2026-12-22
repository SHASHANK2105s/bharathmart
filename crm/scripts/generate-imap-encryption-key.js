/**
 * scripts/generate-imap-encryption-key.js
 *
 * Generates the AES-256-GCM key used to encrypt integration credentials and the IMAP mailbox
 * password at rest (services/secret-crypto.js), and writes it into .env as IMAP_ENCRYPTION_KEY.
 *
 * The key is a NEW dedicated variable. It is deliberately not JWT_SECRET: rotating the JWT
 * signing secret must not make stored mailbox credentials undecryptable, and a leaked JWT key
 * must not also decrypt a mailbox password.
 *
 * SECURITY: the generated key value is NEVER printed, echoed, logged, or written to any report.
 * Only status lines are printed.
 *
 * Usage:
 *   node scripts/generate-imap-encryption-key.js
 *
 * IMPORTANT: rotating an existing key makes every previously encrypted integration credential
 * and IMAP password undecryptable. Re-enter those credentials in Setup afterwards.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENV_VAR = 'IMAP_ENCRYPTION_KEY';

function main() {
  const envPath = path.resolve(__dirname, '..', '.env');

  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }

  const existing = envContent.match(new RegExp(`^${ENV_VAR}=(.+)$`, 'm'));
  if (existing && existing[1].trim()) {
    // Refuse to silently rotate: an unattended re-run would make the stored mailbox password
    // undecryptable. The operator has to opt in explicitly.
    console.error('------------------------------------------------------------');
    console.error(`✖ ${ENV_VAR} is already present in .env — refusing to overwrite it.`);
    console.error('   Rotating this key makes every encrypted IMAP password unreadable, so');
    console.error('   Super Admin would have to re-enter the mailbox password in Setup.');
    console.error('   If you really intend to rotate it, remove the existing line from .env');
    console.error('   first and run this script again.');
    console.error('------------------------------------------------------------');
    process.exit(1);
  }

  // 32 cryptographically secure random bytes, base64-encoded. Value is never displayed.
  const newKey = crypto.randomBytes(32).toString('base64');
  const line = `${ENV_VAR}=${newKey}`;

  if (existing) {
    envContent = envContent.replace(new RegExp(`^${ENV_VAR}=.*$`, 'm'), line);
  } else {
    envContent = envContent
      ? `${envContent.trimEnd()}\n\n# AES-256-GCM key for stored integration and IMAP credentials (services/secret-crypto.js).\n# Never share, commit, or print this value. Generate with: node scripts/generate-imap-encryption-key.js\n${line}\n`
      : `${line}\n`;
  }

  fs.writeFileSync(envPath, envContent, 'utf8');

  // STRICT SECURITY AUDIT: status only. The key value must never appear in any output.
  console.log('------------------------------------------------------------');
  console.log(`✅ ${ENV_VAR} has been created in .env`);
  console.log('   Format: 32 cryptographically secure random bytes, base64-encoded');
  console.log('   Target: .env (git-ignored, local environment file)');
  console.log('------------------------------------------------------------');
  console.log('⚠️  NEXT STEPS:');
  console.log('   1. Restart the application so the key is picked up:');
  console.log('      pm2 restart technopac-crm   (or restart: node server.js)');
  console.log('   2. Existing plaintext integration credentials are migrated to encrypted');
  console.log('      form on the next authorized integration-settings update.');
  console.log('   3. Re-enter the mailbox password or integration credential if it cannot');
  console.log('      be decrypted after the restart.');
  console.log('------------------------------------------------------------');
}

main();
