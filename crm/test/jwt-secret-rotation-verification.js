/**
 * test/jwt-secret-rotation-verification.js
 *
 * Verification suite for JWT Secret Rotation, Git-Ignored Status, and Secret Hygiene:
 * 1. Confirms .env is ignored by git and not tracked in the index.
 * 2. Confirms docs (including CRM_COMPLETE_GUIDE.md) contain no literal JWT secret.
 * 3. Tests scripts/rotate-jwt-secret.js:
 *    - Validates execution produces exit code 0.
 *    - Validates console output does not print or leak the secret.
 *    - Validates the resulting JWT_SECRET in .env is exactly 64 hexadecimal characters.
 *    - Validates that consecutive rotations produce different cryptographically random secrets.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message}`);
    failed++;
  }
}

console.log('=== STARTING JWT SECRET ROTATION & HYGIENE VERIFICATION ===\n');

// 1. Git-Ignored & Untracked Verification
console.log('--- 1. Git Status & .gitignore Verification ---');
const gitignoreContent = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
assert(/^\.env\b/m.test(gitignoreContent), '.gitignore explicitly ignores .env');

let trackedFiles = '';
try {
  trackedFiles = execSync('git ls-files .env', { cwd: rootDir, encoding: 'utf8' }).trim();
} catch (e) {
  trackedFiles = 'error';
}
assert(trackedFiles === '', '.env is NOT tracked in git index');

// 2. Documentation Hygiene Verification
console.log('\n--- 2. Documentation Hygiene Verification ---');
const guidePath = path.join(rootDir, 'docs', 'CRM_COMPLETE_GUIDE.md');
assert(fs.existsSync(guidePath), 'docs/CRM_COMPLETE_GUIDE.md exists');
const guideContent = fs.readFileSync(guidePath, 'utf8');
assert(!guideContent.includes('technopac-jwt-secret-key-2026-production'), 'CRM_COMPLETE_GUIDE.md does not contain literal development JWT secret');
assert(guideContent.includes('scripts/rotate-jwt-secret.js'), 'CRM_COMPLETE_GUIDE.md documents the rotation script');
assert(guideContent.includes('invalidat'), 'CRM_COMPLETE_GUIDE.md documents session invalidation on rotation');

// Scan all markdown files in docs/ for any literal technopac-jwt
const docsDir = path.join(rootDir, 'docs');
const docFiles = fs.readdirSync(docsDir).filter(f => f.endsWith('.md'));
let anyDocLeaked = false;
for (const file of docFiles) {
  const content = fs.readFileSync(path.join(docsDir, file), 'utf8');
  if (content.includes('technopac-jwt-secret-key-2026-production')) {
    anyDocLeaked = true;
    console.error(`Leak detected in ${file}`);
  }
}
assert(!anyDocLeaked, 'Zero documentation files in docs/ leak literal secret values');

// 3. Rotation Script Verification
console.log('\n--- 3. Rotation Script Functionality & Output Sanitization ---');
// 20 Dec 2026: the script changes the .env next to it, so it runs as a copy in a throwaway folder;
// running it here used to change the real .env and sign everybody out.
const workDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'technopac-jwt-rotation-'));
fs.mkdirSync(path.join(workDir, 'scripts'));
fs.writeFileSync(path.join(workDir, '.env'), 'PORT=1\nJWT_SECRET=old-fictional-secret\n');
process.on('exit', () => fs.rmSync(workDir, { recursive: true, force: true }));
const scriptPath = path.join(workDir, 'scripts', 'rotate-jwt-secret.js');
fs.copyFileSync(path.join(rootDir, 'scripts', 'rotate-jwt-secret.js'), scriptPath);
assert(fs.existsSync(scriptPath), 'scripts/rotate-jwt-secret.js exists');

// Execute rotation script and capture output
let runOutput = '';
try {
  runOutput = execSync(`node "${scriptPath}"`, { cwd: workDir, encoding: 'utf8' });
  assert(true, 'rotate-jwt-secret.js executed successfully (exit code 0)');
} catch (e) {
  assert(false, `rotate-jwt-secret.js failed: ${e.message}`);
}

// Read .env without printing it
const envPath = path.join(workDir, '.env');
assert(fs.existsSync(envPath), '.env file exists');
const envContent = fs.readFileSync(envPath, 'utf8');

const secretMatch = envContent.match(/^JWT_SECRET=([^\r\n]+)/m);
assert(secretMatch !== null, 'JWT_SECRET exists in .env');

if (secretMatch) {
  const secretLength = secretMatch[1].length;
  assert(secretLength === 64, `Generated secret length is exactly 64 characters (got: ${secretLength})`);
  assert(/^[a-f0-9]{64}$/.test(secretMatch[1]), 'Generated secret format is valid 64-character lowercase hex');
  
  // Verify output NEVER contained the secret or even a 16-char chunk of it
  const secretLeakedInOutput = runOutput.includes(secretMatch[1]) || runOutput.includes(secretMatch[1].substring(0, 16));
  assert(!secretLeakedInOutput, 'Terminal output does NOT print or leak the secret');
}

// Test consecutive rotation changes the secret
const firstSecret = secretMatch ? secretMatch[1] : '';
execSync(`node "${scriptPath}"`, { cwd: workDir, encoding: 'utf8' });
const envContent2 = fs.readFileSync(envPath, 'utf8');
const secretMatch2 = envContent2.match(/^JWT_SECRET=([^\r\n]+)/m);
const secondSecret = secretMatch2 ? secretMatch2[1] : '';

assert(secondSecret.length === 64, 'Second rotation also produced exactly 64 characters');
assert(firstSecret !== secondSecret, 'Consecutive rotations generate different cryptographic random secrets');

console.log('\n==================================================');
console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
console.log('==================================================\n');

process.exit(failed > 0 ? 1 : 0);
