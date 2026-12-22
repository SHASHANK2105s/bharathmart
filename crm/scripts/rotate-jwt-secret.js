/**
 * scripts/rotate-jwt-secret.js
 *
 * Rotates the application's JWT signing secret:
 * 1. Generates a cryptographically secure 64-character random hex string.
 * 2. Updates or inserts JWT_SECRET into the local .env file.
 * 3. Informs the operator that all active user JWT sessions are invalidated.
 *
 * SECURITY: NEVER prints, echoes, or logs the generated secret value to stdout, stderr, or files.
 *
 * Usage:
 *   node scripts/rotate-jwt-secret.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function rotateJwtSecret() {
  const envPath = path.resolve(__dirname, '..', '.env');
  
  // Generate 32 cryptographically secure random bytes = 64 hex characters
  const newSecret = crypto.randomBytes(32).toString('hex');

  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }

  const jwtSecretPattern = /^JWT_SECRET=.*$/m;
  if (jwtSecretPattern.test(envContent)) {
    envContent = envContent.replace(jwtSecretPattern, `JWT_SECRET=${newSecret}`);
  } else {
    envContent = envContent ? `${envContent.trimEnd()}\nJWT_SECRET=${newSecret}\n` : `JWT_SECRET=${newSecret}\n`;
  }

  fs.writeFileSync(envPath, envContent, 'utf8');

  // STRICT SECURITY AUDIT: Only print operation status and rotation instructions.
  // DO NOT print or echo the secret value.
  console.log('------------------------------------------------------------');
  console.log('✅ JWT_SECRET has been successfully rotated in .env');
  console.log('   Format: 64-character cryptographically secure hex');
  console.log('   Target: .env (git-ignored, local environment file)');
  console.log('------------------------------------------------------------');
  console.log('⚠️  ROTATION NOTICE & NEXT STEPS:');
  console.log('   1. All existing browser cookies and JWT tokens are now invalidated.');
  console.log('   2. All logged-in staff and administrators must log in again.');
  console.log('   3. If running via PM2 or systemd in production, reload the service:');
  console.log('      pm2 restart technopac-crm (or restart node server)');
  console.log('------------------------------------------------------------');
}

rotateJwtSecret();
