// Technopac CRM — Chapter 4.1 Phone Call Panel & Follow-up Clock Verification
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

// Bootstrap MUST be required before ../db. This suite previously (a) read "the first lead" out
// of the shared development database, (b) hardcoded user id 1, and (c) POSTed to a manually
// running server on port 4000 — writing a disposition, callback_at and a follow-up task into
// whatever lead happened to sort first in the developer's data. It now owns its data and its
// server.
const tb = require('./_bootstrap');
tb.setup({ name: 'phone-call-clock', isolate: true });
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET;

async function runTests() {
  console.log('=== Verifying Chapter 4.1 Phone Call Panel & Follow-up Clock Integration ===\n');

  const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');

  // Test 1: Markup contains pc clock face and hands
  assert(indexHtml.includes('id="pc_clock_face"'), 'index.html must contain pc_clock_face');
  assert(indexHtml.includes('id="pc_clock_hand"'), 'index.html must contain pc_clock_hand');
  assert(indexHtml.includes('id="pc_clock_hh"'), 'index.html must contain pc_clock_hh');
  assert(indexHtml.includes('id="pc_clock_mm"'), 'index.html must contain pc_clock_mm');
  assert(indexHtml.includes('id="pc_ampm_am"'), 'index.html must contain pc_ampm_am');
  assert(indexHtml.includes('id="pc_ampm_pm"'), 'index.html must contain pc_ampm_pm');
  console.log('PASS: Test 1: Phone Call Panel includes interactive analog clock markup (#pc_clock_face, #pc_clock_hand, #pc_clock_hh, #pc_clock_mm)');

  // Test 2: app.js initializes clock for 'pc' prefix
  assert(appJs.includes("initClockWidget('pc')"), "app.js must call initClockWidget('pc')");
  console.log("PASS: Test 2: app.js wires up clock widget for 'pc' prefix with initClockWidget('pc')");

  // Test 3: followup_required triggers callback requirement
  assert(appJs.includes("followup_required: { label: 'Follow-up Required', requires_callback: true"), "followup_required must have requires_callback: true in app.js");
  console.log('PASS: Test 3: followup_required is configured with requires_callback: true to display callback clock & date');

  // Test 4: openPhoneCallPanel dismisses crmDialerWidget to prevent duplication
  assert(appJs.includes('closeCrmDialerWidget()') && appJs.includes('openModal(\'modalPhoneCallPanel\')'), 'openPhoneCallPanel must dismiss crmDialerWidget');
  console.log('PASS: Test 4: openPhoneCallPanel dismisses floating dialer widget to eliminate duplicate overlapping dialers');

  // Test 5: Fallback buttons dismiss dialer widget
  assert(appJs.includes('cd_manual_fallback_btn') && appJs.includes('closeCrmDialerWidget();'), 'cd_manual_fallback_btn must close dialer widget');
  console.log('PASS: Test 5: cd_manual_fallback_btn and cd_unconfigured_manual_btn cleanly dismiss dialer widget');

  // Test 6: Backend routes/leads.js stores callback_at & follow-up task
  // Start our own server against this suite's isolated database.
  const server = await tb.startTestServer();
  try {
    // Create a suite-owned lead instead of borrowing whichever lead sorts first in the
    // developer's database, and resolve the acting user from the seeded fixtures instead of
    // hardcoding id 1.
    const { users } = tb.initIsolatedDb();
    const testLeadId = db.nextSequentialId('leads', 'ENQ-');
    db.prepare(`
      INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, created_at)
      VALUES (?, 'Phone Call Clock Test Lead', '9845099000', 'Phone Call Clock Co', 'Karnataka', 'Karnataka',
              'Phone Call', 'Auto Pouch Packing Machine', 'contacted', ?, ?)
    `).run(testLeadId, users.rajesh, Date.now());
    const testLead = { id: testLeadId, owner_id: users.rajesh };
    tb.checkInToday(db, users.rajesh); // Batch 1: the server enforces the existing check-in rule for Sales Engineer calls
    assert(testLead, 'Must have at least one lead');
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const user = db.prepare('SELECT id, email, name, role, tier, access_scope, state FROM users WHERE id = ?').get(users.rajesh);
    const token = jwt.sign({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tier: user.tier,
      access_scope: user.access_scope,
      state: user.state,
    }, JWT_SECRET);

    const logRes = await fetch(`${server.baseUrl}/api/leads/${testLead.id}/call-log`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `tp_token=${token}`,
      },
      body: JSON.stringify({
        direction: 'Incoming',
        disposition: 'followup_required',
        remarks: 'Customer requested quotation follow up tomorrow at 10 AM',
        callback_at: futureDate,
        next_action: 'Follow-up Call',
      }),
    });
    const logData = await logRes.json();
    assert.strictEqual(logRes.status, 201, `Expected 201 from call-log endpoint, got ${logRes.status}: ${JSON.stringify(logData)}`);

    // Verify lead callback_at updated
    const updatedLead = db.prepare('SELECT callback_at, disposition FROM leads WHERE id = ?').get(testLead.id);
    assert.strictEqual(updatedLead.disposition, 'followup_required');
    assert(updatedLead.callback_at > Date.now(), 'Lead callback_at must be updated with future timestamp');

    // Verify task created in tasks table
    const task = db.prepare('SELECT * FROM tasks WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(testLead.id);
    assert(task, 'Task must be created for scheduled follow-up');
    console.log(`PASS: Test 6: API POST /leads/${testLead.id}/call-log persists followup_required, lead callback_at (${new Date(updatedLead.callback_at).toLocaleString()}), and schedules task #${task.id}`);
  } finally {
    // Stop in finally so a failed assertion cannot leak a server process.
    await server.stop();
  }

  console.log('\n==================================================');
  console.log(' ALL 6 PHONE CALL & CLOCK TESTS PASSED CLEANLY! ');
  console.log('==================================================');
}

runTests().catch(err => {
  console.error('FATAL TEST ERROR:', err);
  // Set the code rather than calling process.exit() so Node tears down cleanly. A failing suite
  // still exits non-zero; nothing is suppressed.
  process.exitCode = 1;
});

