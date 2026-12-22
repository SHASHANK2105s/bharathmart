// Technopac CRM — Exotel Readiness & Diagnostic Check (Step 5.2)
// STRICT SAFETY RULE: This script performs READ-ONLY diagnostics.
// It MUST NEVER dial, place billable calls, or trigger connect.json.

const fs = require('fs');
const path = require('path');
const http = require('http');

// Auto-load .env
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(envPath); } catch (_) {}
}

const db = require('../db');
const telephonyConfig = require('../config/telephony');
const { normalizePhoneNumber } = require('../services/telephony');

async function checkAccountConnectivity(subdomain, accountSid, apiKey, apiToken) {
  if (!accountSid || !apiKey || !apiToken) {
    return { ok: false, reason: 'Credentials not configured' };
  }

  const url = `https://${subdomain || 'api.exotel.com'}/v1/Accounts/${encodeURIComponent(accountSid)}.json`;
  const auth = 'Basic ' + Buffer.from(`${apiKey}:${apiToken}`).toString('base64');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': auth,
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: true, status: res.status, account: data?.Account?.FriendlyName || accountSid };
    } else if (res.status === 401) {
      return { ok: false, status: 401, reason: 'Authentication failed (Invalid API Key or Token)' };
    } else if (res.status === 404) {
      return { ok: false, status: 404, reason: 'Account SID not found on Exotel' };
    } else {
      return { ok: false, status: res.status, reason: `Exotel returned HTTP ${res.status}` };
    }
  } catch (err) {
    return { ok: false, reason: `Network error connecting to Exotel API (${err.message})` };
  }
}

async function runDiagnostics() {
  console.log('============================================================');
  console.log('  TECHNOPAC CRM — EXOTEL READINESS DIAGNOSTIC CHECK (STEP 5.2)');
  console.log('  Mode: READ-ONLY DIAGNOSTIC (STRICTLY ZERO REAL CALLS)');
  console.log('============================================================\n');

  let passedItems = 0;
  const totalItems = 7;

  // -------------------------------------------------------------
  // 1. Phone Number Normalization Verification
  // -------------------------------------------------------------
  console.log('1. PHONE NUMBER NORMALIZATION ENGINE:');
  const n1 = normalizePhoneNumber('9845012345') === '+919845012345';
  const n2 = normalizePhoneNumber('09845012345') === '+919845012345';
  const n3 = normalizePhoneNumber('+919845012345') === '+919845012345';
  const n4 = normalizePhoneNumber('98450 12345') === '+919845012345';
  const n5 = normalizePhoneNumber('invalid-number') === null;

  if (n1 && n2 && n3 && n4 && n5) {
    passedItems++;
    console.log('   [✓] E.164 normalization verified (10-digit, 0-prefix, +91, whitespace, rejects invalid)');
  } else {
    console.log('   [✗] Normalization check failed');
  }

  // -------------------------------------------------------------
  // 2. Exotel Provider Configuration
  // -------------------------------------------------------------
  console.log('\n2. EXOTEL CREDENTIALS CONFIGURATION:');
  const isEnabled = telephonyConfig.isEnabled;
  const provider = telephonyConfig.provider;
  const sid = telephonyConfig.accountSid;
  const key = telephonyConfig.apiKey;
  const token = telephonyConfig.apiToken;
  const subdomain = telephonyConfig.subdomain || 'api.exotel.com';

  const credsComplete = Boolean(isEnabled && provider === 'exotel' && sid && key && token);
  if (credsComplete) {
    passedItems++;
    const maskedKey = key.slice(0, 4) + '••••••••' + key.slice(-3);
    console.log(`   [✓] Provider: ${provider} (TELEPHONY_ENABLED=true)`);
    console.log(`   [✓] Account SID: ${sid}`);
    console.log(`   [✓] API Key: ${maskedKey}`);
    console.log(`   [✓] API Token: [Configured & Protected]`);
    console.log(`   [✓] Subdomain: ${subdomain}`);
  } else {
    console.log('   [✗] Pending credentials in .env:');
    if (!isEnabled) console.log('       - TELEPHONY_ENABLED is false (must be "true")');
    if (provider !== 'exotel') console.log(`       - TELEPHONY_PROVIDER is "${provider}" (must be "exotel")`);
    if (!sid) console.log('       - TELEPHONY_ACCOUNT_SID is missing');
    if (!key) console.log('       - TELEPHONY_API_KEY is missing');
    if (!token) console.log('       - TELEPHONY_API_TOKEN is missing');
  }

  // -------------------------------------------------------------
  // 3. ExoPhone Virtual Number Configuration
  // -------------------------------------------------------------
  console.log('\n3. EXOPHONE (VIRTUAL CALLER ID):');
  const vNum = telephonyConfig.virtualNumber;
  const normVNum = normalizePhoneNumber(vNum);
  if (normVNum) {
    passedItems++;
    console.log(`   [✓] Virtual ExoPhone: ${normVNum}`);
  } else {
    console.log('   [✗] TELEPHONY_VIRTUAL_NUMBER is missing or invalid in .env');
    console.log('       Expected valid E.164 ExoPhone number (e.g. +918012345678)');
  }

  // -------------------------------------------------------------
  // 4. Salesperson Telephony Profile (Leg 1)
  // -------------------------------------------------------------
  console.log('\n4. SALESPERSON PROFILE (LEG 1 TARGET):');
  const agent = db.prepare(`
    SELECT id, name, email, role, telephony_enabled, business_mobile_number
    FROM users
    WHERE telephony_enabled = 1 AND business_mobile_number IS NOT NULL
    LIMIT 1
  `).get();

  if (agent && normalizePhoneNumber(agent.business_mobile_number)) {
    passedItems++;
    const normAgentPhone = normalizePhoneNumber(agent.business_mobile_number);
    console.log(`   [✓] Assigned Test Salesperson: ${agent.name} (User ID: ${agent.id})`);
    console.log(`   [✓] Salesperson Mobile: ${normAgentPhone}`);
    console.log(`   [✓] Telephony Enabled: 1`);
  } else {
    console.log('   [✗] No user in database with telephony_enabled = 1 and business_mobile_number');
    console.log('       Run the configuration command or update user in SQLite.');
  }

  // -------------------------------------------------------------
  // 5. Customer Test Lead (Leg 2 Target)
  // -------------------------------------------------------------
  console.log('\n5. CUSTOMER TEST LEAD (LEG 2 TARGET):');
  const testLead = db.prepare(`
    SELECT id, name, company, phone, status
    FROM leads
    WHERE phone IS NOT NULL AND status NOT IN ('won', 'lost')
    ORDER BY created_at DESC
    LIMIT 1
  `).get();

  if (testLead && normalizePhoneNumber(testLead.phone)) {
    passedItems++;
    console.log(`   [✓] Lead ID: ${testLead.id}`);
    console.log(`   [✓] Customer Name: ${testLead.name} (${testLead.company || 'Direct'})`);
    console.log(`   [✓] Customer Phone: ${normalizePhoneNumber(testLead.phone)}`);
  } else {
    console.log('   [✗] No active lead with a valid phone number found in database.');
  }

  // -------------------------------------------------------------
  // 6. Public HTTPS Webhook Configuration
  // -------------------------------------------------------------
  console.log('\n6. PUBLIC HTTPS WEBHOOK CONFIGURATION:');
  const publicUrl = process.env.PUBLIC_WEBHOOK_URL || process.env.APP_URL;
  if (publicUrl && (publicUrl.startsWith('https://') || publicUrl.startsWith('http://'))) {
    passedItems++;
    console.log(`   [✓] Public Webhook URL: ${publicUrl}/api/telephony/webhook`);
  } else {
    console.log('   [!] PUBLIC_WEBHOOK_URL is not configured in .env');
    console.log('       (For live Exotel callbacks to localhost:4000, start an HTTPS tunnel such as: ngrok http 4000)');
  }

  // -------------------------------------------------------------
  // 7. Live Account Connectivity Check (Read-Only Ping)
  // -------------------------------------------------------------
  console.log('\n7. LIVE ACCOUNT CONNECTIVITY (SAFE READ-ONLY PING):');
  if (credsComplete) {
    process.stdout.write('   Pinging Exotel API endpoint (GET /v1/Accounts)... ');
    const pingResult = await checkAccountConnectivity(subdomain, sid, key, token);
    if (pingResult.ok) {
      passedItems++;
      console.log(`[✓] SUCCESS (HTTP ${pingResult.status} - Account Active)`);
    } else {
      console.log(`[✗] FAILED (${pingResult.reason})`);
    }
  } else {
    console.log('   [-] Skipped (Awaiting credentials in .env)');
  }

  // -------------------------------------------------------------
  // Final Readiness Verdict
  // -------------------------------------------------------------
  console.log('\n============================================================');
  console.log(`  READINESS SCORE: ${passedItems} / ${totalItems} CHECKS PASSED`);

  if (passedItems === totalItems) {
    console.log('------------------------------------------------------------');
    console.log('  STATUS: ALL CHECKS PASSED');
    console.log('  *** READY FOR ONE REAL TEST CALL ***');
    console.log('------------------------------------------------------------');
    console.log('  STRICT SAFETY NOTICE:');
    console.log('  Zero calls have been placed.');
    console.log('  Waiting for explicit human approval before placing ONE real call.');
    console.log('============================================================\n');
    return true;
  } else {
    console.log('------------------------------------------------------------');
    console.log('  STATUS: PENDING CONFIGURATION');
    console.log('  Please provide the missing configuration items above.');
    console.log('============================================================\n');
    return false;
  }
}

if (require.main === module) {
  runDiagnostics().then(ok => process.exit(ok ? 0 : 1));
}

module.exports = { runDiagnostics };
