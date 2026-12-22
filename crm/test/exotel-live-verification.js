// Technopac CRM — Exotel Live Verification Harness (Step 5.4)
//
// STRICT PM SAFETY RULE:
// This script MUST NOT place a real call automatically.
// Running `node test/exotel-live-verification.js` without the explicit flag
// executes the diagnostic readiness check ONLY.

const fs = require('fs');
const path = require('path');

// Auto-load .env
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(envPath); } catch (_) {}
}

const { runDiagnostics } = require('./exotel-readiness-verification');
const db = require('../db');
const telephonyService = require('../services/telephony');
const telephonyConfig = require('../config/telephony');

async function main() {
  const args = process.argv.slice(2);
  const isExplicitApprovedCall = args.includes('--execute-single-real-call');

  // STEP A: Always run the diagnostic readiness check first
  const isReady = await runDiagnostics();

  if (!isExplicitApprovedCall) {
    console.log('------------------------------------------------------------');
    console.log('  [SAFETY NOTICE] LIVE CALL EXECUTION IS LOCKED');
    console.log('  Running this script performs diagnostics ONLY.');
    console.log('  No real or billable Exotel calls have been made.');
    console.log('');
    console.log('  To execute exactly ONE single human-approved real test call:');
    console.log('  1. Ensure all 7 readiness items above are passing [✓].');
    console.log('  2. Confirm with the test salesperson and customer.');
    console.log('  3. Re-run with: node test/exotel-live-verification.js --execute-single-real-call');
    console.log('============================================================\n');
    return;
  }

  // STEP B: Explicit Human-Approved Real Call
  if (!isReady) {
    console.error('\n[ABORTED] Cannot place real call: Readiness checks did not pass 100%.');
    process.exit(1);
  }

  console.log('============================================================');
  console.log('  EXECUTING ONE SINGLE HUMAN-APPROVED REAL EXOTEL TEST CALL');
  console.log('  Parameters: 1 Salesperson | 1 Customer | 0 Retries | 0 Auto-Next');
  console.log('============================================================\n');

  // Fetch designated test salesperson
  const salesperson = db.prepare(`
    SELECT id, name, business_mobile_number FROM users
    WHERE telephony_enabled = 1 AND business_mobile_number IS NOT NULL
    LIMIT 1
  `).get();

  // Fetch designated test customer lead
  const customerLead = db.prepare(`
    SELECT id, name, company, phone FROM leads
    WHERE phone IS NOT NULL AND status NOT IN ('won', 'lost')
    ORDER BY created_at DESC
    LIMIT 1
  `).get();

  console.log(`- Salesperson Leg 1: ${salesperson.name} (${salesperson.business_mobile_number})`);
  console.log(`- Customer Leg 2:    ${customerLead.name} (${customerLead.phone})`);
  console.log(`- ExoPhone Display:  ${telephonyConfig.virtualNumber}`);
  console.log('\nDispatching call to Exotel API (POST /Calls/connect.json)...');

  const result = await telephonyService.initiateClickToCall({
    leadId: customerLead.id,
    recipientNumber: customerLead.phone,
    salespersonId: salesperson.id,
  });

  if (!result.success) {
    console.error('\n[CALL INITIATION FAILED]');
    console.error(`Code:    ${result.code}`);
    console.error(`Message: ${result.message}`);
    process.exit(1);
  }

  console.log('\n============================================================');
  console.log('  [✓] EXOTEL OUTBOUND CALL ACCEPTED');
  console.log('============================================================');
  console.log(`- Internal Call ID: ${result.callId}`);
  console.log(`- Exotel Call SID:  ${result.providerCallId}`);
  console.log(`- Initial Status:   ${result.status}`);
  console.log('\nNext Steps in Verification:');
  console.log('1. Check salesperson mobile — it should ring now.');
  console.log('2. Salesperson answers — customer mobile should ring.');
  console.log('3. Answer customer phone and hold a brief conversation.');
  console.log('4. End the call and inspect the CRM Webhook and Wrap-Up card.');
  console.log('============================================================\n');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
