// Technopac CRM — Telephony Readiness Verification Check (Step 5.2)
const fs = require('fs');
const path = require('path');

// Auto-load .env
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(envPath); } catch (_) {}
}

const db = require('../db');
const telephonyConfig = require('../config/telephony');
const { normalizePhoneNumber } = require('../services/telephony');

async function runReadinessCheck() {
  console.log('==================================================');
  console.log('  TECHNOPAC CRM — EXOTEL READINESS CHECK (STEP 5.2)');
  console.log('==================================================\n');

  let allPassed = true;

  // 1. CREDENTIALS CHECK
  console.log('1. PROVIDER CREDENTIALS:');
  const isEnabled = telephonyConfig.isEnabled;
  const provider = telephonyConfig.provider;
  const sid = telephonyConfig.accountSid;
  const key = telephonyConfig.apiKey;
  const token = telephonyConfig.apiToken;

  const credsPresent = Boolean(isEnabled && provider === 'exotel' && sid && key && token);
  if (credsPresent) {
    const maskedKey = key.slice(0, 4) + '...' + key.slice(-3);
    console.log(`   [✓] Provider: ${provider} (Enabled: ${isEnabled})`);
    console.log(`   [✓] Account SID: ${sid}`);
    console.log(`   [✓] API Key: ${maskedKey}`);
    console.log(`   [✓] API Token: [Configured]`);
  } else {
    allPassed = false;
    console.log('   [✗] Credentials incomplete or unconfigured:');
    if (!isEnabled) console.log('       - TELEPHONY_ENABLED is not set to true');
    if (provider !== 'exotel') console.log(`       - TELEPHONY_PROVIDER is '${provider}' (expected 'exotel')`);
    if (!sid) console.log('       - TELEPHONY_ACCOUNT_SID is missing');
    if (!key) console.log('       - TELEPHONY_API_KEY is missing');
    if (!token) console.log('       - TELEPHONY_API_TOKEN is missing');
  }

  // 2. EXOPHONE (VIRTUAL NUMBER)
  console.log('\n2. EXOPHONE (VIRTUAL NUMBER):');
  const vNum = telephonyConfig.virtualNumber;
  const normVNum = normalizePhoneNumber(vNum);
  if (normVNum) {
    console.log(`   [✓] Virtual Number (ExoPhone): ${normVNum}`);
  } else {
    allPassed = false;
    console.log('   [✗] TELEPHONY_VIRTUAL_NUMBER is missing or invalid.');
    console.log('       Expected E.164 format (e.g. +918012345678 or 08012345678)');
  }

  // 3. SALESPERSON TELEPHONY PROFILE
  console.log('\n3. SALESPERSON PROFILE:');
  const agent = db.prepare(`
    SELECT id, name, email, role, telephony_enabled, business_mobile_number
    FROM users
    WHERE telephony_enabled = 1 AND business_mobile_number IS NOT NULL
    LIMIT 1
  `).get();

  if (agent && normalizePhoneNumber(agent.business_mobile_number)) {
    const normAgentPhone = normalizePhoneNumber(agent.business_mobile_number);
    console.log(`   [✓] Active Telephony Agent: ${agent.name} (ID: ${agent.id}, Role: ${agent.role})`);
    console.log(`   [✓] Agent Mobile: ${normAgentPhone}`);
  } else {
    allPassed = false;
    console.log('   [✗] No active user with telephony_enabled = 1 and a valid mobile number found in database.');
    const candidate = db.prepare("SELECT id, name, role FROM users WHERE role IN ('staff', 'admin') LIMIT 3").all();
    console.log('       Available candidate users to enable:');
    candidate.forEach(c => console.log(`       - User ID ${c.id}: ${c.name} (${c.role})`));
  }

  // 4. CUSTOMER TEST LEAD
  console.log('\n4. CUSTOMER TEST TARGET:');
  const lead = db.prepare(`
    SELECT id, name, company, phone, status
    FROM leads
    WHERE phone IS NOT NULL AND status NOT IN ('won', 'lost')
    ORDER BY created_at DESC
    LIMIT 1
  `).get();

  if (lead && normalizePhoneNumber(lead.phone)) {
    console.log(`   [✓] Test Lead: ${lead.name} (${lead.company || 'Direct'}) [ID: ${lead.id}]`);
    console.log(`   [✓] Customer Phone: ${normalizePhoneNumber(lead.phone)}`);
  } else {
    allPassed = false;
    console.log('   [✗] No actionable test lead with valid phone number found.');
  }

  // 5. WEBHOOK READINESS
  console.log('\n5. WEBHOOK CONFIGURATION:');
  console.log('   Endpoint: POST /api/telephony/webhook');
  if (telephonyConfig.webhookSecret) {
    console.log('   [✓] Webhook Secret Authentication: Configured');
  } else {
    console.log('   [i] Webhook Secret Authentication: None (Open / Exotel IP delivery)');
  }
  const publicUrl = process.env.PUBLIC_WEBHOOK_URL || process.env.APP_URL;
  if (publicUrl) {
    console.log(`   [✓] Public Webhook URL: ${publicUrl}/api/telephony/webhook`);
  } else {
    console.log('   [!] PUBLIC_WEBHOOK_URL not set in .env.');
    console.log('       For live Exotel callbacks to localhost, an HTTPS tunnel (e.g. ngrok http 4000) is recommended.');
  }

  console.log('\n==================================================');
  if (allPassed) {
    console.log('  STATUS: ALL 5 CHECKS PASSED — READY FOR STEP 5.3');
  } else {
    console.log('  STATUS: PENDING CONFIGURATION ITEMS ABOVE');
  }
  console.log('==================================================');

  return allPassed;
}

if (require.main === module) {
  runReadinessCheck().then(ok => process.exit(ok ? 0 : 1));
}

module.exports = { runReadinessCheck };
