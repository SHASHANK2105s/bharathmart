/* Technopac CRM — Phone Call (Panel) Enquiry Workflow Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

const runId = `AUTOMATED_TEST_PHONE_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'phone-call-enquiry', isolate: true });
const dbPath = process.env.TEST_DB_PATH;

const JWT_SECRET = process.env.JWT_SECRET || 'technopac-dev-secret-change-me';

const db = require('../db');
const leadsRouter = require('../routes/leads');
const { computeSlaHours, DISPOSITIONS } = require('../routes/leads');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null) {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role, tier, access_scope: accessScope, state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role, tier, access_scope: accessScope, state, token };
}

async function apiRequest(endpoint, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Cookie'] = `tp_token=${token}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${baseUrl}${endpoint}`, opts);
  let data = null;
  try {
    data = await r.json();
  } catch (_) {
    data = await r.text();
  }
  return { status: r.status, data };
}

async function clean() {
  if (server) {
    await new Promise((resolve) => server.close(resolve)).catch(() => {});
  }
  try { db.close(); } catch (_) {}
  ['', '-wal', '-shm'].forEach((s) => {
    try { fs.unlinkSync(dbPath + s); } catch (_) {}
  });
}

(async () => {
  try {
    // Let the async staged migrations finish before tests run and the DB is closed.
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads', leadsRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Seed test users
    const adminUser = createUser('Super Admin User', `admin-${runId}@technopac.test`, 'admin', 'super_admin', 'all_india', 'Karnataka');
    const repKarnataka = createUser('Karnataka Rep', `rep-kar-${runId}@technopac.test`, 'staff', 'sales_engineer', 'state_wise', 'Karnataka', 'Auto Pouch Packing Machine');
    const repTamilNadu = createUser('Tamil Nadu Rep', `rep-tn-${runId}@technopac.test`, 'staff', 'sales_engineer', 'state_wise', 'Tamil Nadu', 'Carton Sealer');
    tb.checkInToday(db, [repKarnataka.id, repTamilNadu.id]); // 11 Dec 2026: mandatory check-in (owner-approved)
    // 10 Dec 2026 structured coverage: eligibility needs verified state/city/product coverage (this fixture had none).
    require('../services/sales-engineer-coverage').validateAndSave(repKarnataka.id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
    require('../services/sales-engineer-coverage').validateAndSave(repTamilNadu.id, { states: [{ state: 'Tamil Nadu', all_cities: true }], product_families: [], all_products: true });

    // -------------------------------------------------------------
    // Test 1: Create Phone Call Enquiry -> source === 'Phone Call'
    // -------------------------------------------------------------
    const phoneEnquiryPayload = {
      name: 'Ramesh Patel',
      phone: '9845012345',
      email: 'ramesh.patel@patelfoods.in',
      company: 'Patel Foods Pvt Ltd',
      source: 'Phone Call',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Bangalore',
      notes: 'Customer called asking about 1kg pouch packing machine speed and pricing',
    };

    const res1 = await apiRequest('/api/leads', 'POST', phoneEnquiryPayload, adminUser.token);
    record(
      'Test 1: Create Phone Call enquiry returns HTTP 201 and source is "Phone Call"',
      'HTTP 201 with source === "Phone Call"',
      `Status: ${res1.status}, source: ${res1.data?.source}`,
      res1.status === 201 && res1.data?.source === 'Phone Call'
    );
    const createdLeadId = res1.data?.id;

    // -------------------------------------------------------------
    // Test 2: Verify all customer fields stored accurately in DB
    // -------------------------------------------------------------
    const leadRow = db.prepare('SELECT * FROM leads WHERE id = ?').get(createdLeadId);
    const fieldsMatch = leadRow &&
      leadRow.name === 'Ramesh Patel' &&
      leadRow.phone === '9845012345' &&
      leadRow.email === 'ramesh.patel@patelfoods.in' &&
      leadRow.company === 'Patel Foods Pvt Ltd' &&
      leadRow.state === 'Karnataka' &&
      leadRow.city === 'Bengaluru' && // the CRM stores the verified spelling of "Bangalore" (verified city list, 11 Dec 2026)
      leadRow.product === 'Auto Pouch Packing Machine' &&
      leadRow.notes === phoneEnquiryPayload.notes;

    record(
      'Test 2: All customer and requirement details persisted accurately',
      'Matches submitted payload',
      fieldsMatch ? 'All fields match in SQLite database' : 'Mismatch in stored lead columns',
      !!fieldsMatch
    );

    // -------------------------------------------------------------
    // Test 3: Territory routing for Phone Call (State -> Sales Engineer)
    // -------------------------------------------------------------
    const routedToKarnatakaRep = leadRow && leadRow.owner_id === repKarnataka.id && leadRow.status === 'assigned';
    record(
      'Test 3: Territory routing assigns Phone Call lead to matching State Sales Engineer',
      `owner_id: ${repKarnataka.id} (${repKarnataka.name}), status: assigned`,
      `owner_id: ${leadRow?.owner_id}, status: ${leadRow?.status}`,
      !!routedToKarnatakaRep
    );

    // -------------------------------------------------------------
    // Test 4: Dynamic Super Admin SLA applied (never hard-coded)
    // -------------------------------------------------------------
    const expectedSla = computeSlaHours('Phone Call', 'Auto Pouch Packing Machine');
    const slaValid = leadRow && leadRow.sla_hours === expectedSla && leadRow.sla_deadline > Date.now();
    record(
      'Test 4: Dynamic SLA configuration applied to Phone Call lead',
      `sla_hours: ${expectedSla}h and valid future sla_deadline`,
      `sla_hours: ${leadRow?.sla_hours}h, sla_deadline: ${leadRow?.sla_deadline}`,
      !!slaValid
    );

    // -------------------------------------------------------------
    // Test 5: Missing / Unmapped State -> Admin Triage Queue (No 400 error)
    // -------------------------------------------------------------
    const noStatePayload = {
      name: 'Unknown State Caller',
      phone: '9876543210',
      source: 'Phone Call',
      product: 'Filling Machine',
      state: '', // No state provided by caller
      notes: 'Caller did not specify their factory location yet',
    };
    const res5 = await apiRequest('/api/leads', 'POST', noStatePayload, adminUser.token);
    const triageLeadRow = db.prepare('SELECT * FROM leads WHERE id = ?').get(res5.data?.id);
    const triageValid = res5.status === 201 &&
      triageLeadRow &&
      triageLeadRow.owner_id === null &&
      triageLeadRow.status === 'new' &&
      triageLeadRow.state === null;

    record(
      'Test 5: Missing state Phone Call lead placed in Admin Triage Queue without 400 rejection',
      'HTTP 201, owner_id: null, status: "new"',
      `Status: ${res5.status}, owner_id: ${triageLeadRow?.owner_id}, status: ${triageLeadRow?.status}`,
      !!triageValid
    );

    // -------------------------------------------------------------
    // Test 6: Caller Quick Phone Lookup API (/api/leads/lookup-phone)
    // -------------------------------------------------------------
    const res6 = await apiRequest(`/api/leads/lookup-phone?phone=9845012345`, 'GET', null, adminUser.token);
    const lookupFound = res6.status === 200 &&
      res6.data?.found === true &&
      res6.data?.leads?.some((l) => l.id === createdLeadId && l.name === 'Ramesh Patel');

    record(
      'Test 6: Caller quick phone lookup accurately identifies existing customer record',
      `found: true with lead ${createdLeadId}`,
      `Status: ${res6.status}, found: ${res6.data?.found}, match count: ${res6.data?.count}`,
      !!lookupFound
    );

    // -------------------------------------------------------------
    // Test 7: Record Call Outcome against Existing Lead (POST /api/leads/:id/call-log)
    // -------------------------------------------------------------
    const callLogPayload = {
      direction: 'Incoming',
      disposition: 'quotation_requested',
      remarks: 'Customer requested formal quote for 1kg spice packaging unit with nitrogen flush option',
      next_action: 'Generate formal quotation and email customer by 4 PM',
    };
    const res7 = await apiRequest(`/api/leads/${createdLeadId}/call-log`, 'POST', callLogPayload, repKarnataka.token);
    const updatedLeadRow = db.prepare('SELECT * FROM leads WHERE id = ?').get(createdLeadId);
    const callAction = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? AND type = ? ORDER BY created_at DESC LIMIT 1').get(createdLeadId, 'call');
    const activityEvent = db.prepare('SELECT * FROM lead_activity_events WHERE lead_id = ? AND channel = ? ORDER BY created_at DESC LIMIT 1').get(createdLeadId, 'Call');

    const callLogSuccess = (res7.status === 200 || res7.status === 201) &&
      updatedLeadRow.status === 'contacted' &&
      updatedLeadRow.disposition === 'quotation_requested' &&
      callAction && callAction.notes.includes('Quotation Requested') &&
      activityEvent && activityEvent.event_type === 'customer_responded';

    record(
      'Test 7: Call outcome logged to lead actions, activity timeline, and updates disposition',
      'HTTP 201/200, status: "contacted", action and activity events recorded',
      `Status: ${res7.status}, lead status: ${updatedLeadRow?.status}, disposition: ${updatedLeadRow?.disposition}`,
      !!callLogSuccess
    );

    // -------------------------------------------------------------
    // Test 8: Callback Requested schedules Task in `tasks` table
    // -------------------------------------------------------------
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowIso = tomorrow.toISOString();
    const callbackPayload = {
      direction: 'Outgoing',
      disposition: 'interested_followup',
      remarks: 'Spoke with plant manager; requested callback tomorrow to review layout drawings',
      callback_at: tomorrowIso,
      next_action: 'Discuss layout drawings with technical team',
    };

    const res8 = await apiRequest(`/api/leads/${createdLeadId}/call-log`, 'POST', callbackPayload, repKarnataka.token);
    const taskRow = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND type = 'Follow-up Call' AND status IN ('open', 'scheduled')").get(createdLeadId);
    const taskValid = (res8.status === 200 || res8.status === 201) &&
      taskRow &&
      taskRow.owner_id === repKarnataka.id &&
      taskRow.due_at === new Date(tomorrowIso).getTime() &&
      // Follow-ups are created as 'scheduled'; 'open' and 'scheduled' are the same active state.
      ['open', 'scheduled'].includes(taskRow.status);

    record(
      'Test 8: Callback requested creates scheduled task in tasks table',
      'Follow-up Call task created with correct due_at and owner',
      `Status: ${res8.status}, task found: ${!!taskRow}, task due_at: ${taskRow?.due_at}`,
      !!taskValid
    );

    // -------------------------------------------------------------
    // Test 9: Conversation notes and next action captured
    // -------------------------------------------------------------
    const latestAction = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(createdLeadId);
    const notesCaptured = latestAction &&
      latestAction.notes.includes('Outgoing Call: Interested — Follow Up') &&
      latestAction.notes.includes('Next: Discuss layout drawings with technical team');

    record(
      'Test 9: Conversation notes and next action captured in lead actions history',
      'Action note contains direction, outcome, notes, and next action',
      `Action note: "${latestAction?.notes}"`,
      !!notesCaptured
    );

    // -------------------------------------------------------------
    // Test 10: Controlled Deduplication (allow_duplicate: true)
    // -------------------------------------------------------------
    // Attempt 1: Without allow_duplicate -> Expect HTTP 409
    const duplicateAttempt = {
      name: 'Ramesh Patel',
      phone: '9845012345', // Same phone number within 30 days
      source: 'Phone Call',
      product: 'Labeling Machine', // New machine requirement
      state: 'Karnataka',
      notes: 'Customer inquiring about a second machine for bottle labeling',
    };
    const res10Blocked = await apiRequest('/api/leads', 'POST', duplicateAttempt, adminUser.token);
    const isBlocked = res10Blocked.status === 409 && res10Blocked.data?.existing_lead?.id === createdLeadId;

    // Attempt 2: With allow_duplicate: true -> Expect HTTP 201
    const allowedPayload = { ...duplicateAttempt, allow_duplicate: true };
    const res10Allowed = await apiRequest('/api/leads', 'POST', allowedPayload, adminUser.token);
    const secondLeadId = res10Allowed.data?.id;
    const isAllowed = res10Allowed.status === 201 && secondLeadId && secondLeadId !== createdLeadId;

    record(
      'Test 10: Controlled deduplication warns on duplicate (409) and permits new requirement when allow_duplicate is true',
      'Blocked without flag (409), allowed with allow_duplicate (201)',
      `Attempt 1 status: ${res10Blocked.status}, Attempt 2 status: ${res10Allowed.status} (New Lead: ${secondLeadId})`,
      isBlocked && isAllowed
    );

    // -------------------------------------------------------------
    // Test 11: Create Phone Call with Initial Call Log & Callback
    // -------------------------------------------------------------
    const dayAfterTomorrow = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const initialCallLeadPayload = {
      name: 'Anita Desai',
      phone: '9811223344',
      company: 'Desai Confectioneries',
      source: 'Phone Call',
      product: 'Carton Sealer',
      state: 'Tamil Nadu',
      // D-D (P16, fixture only): an enquiry with no city is now held for inside sales (decision D1),
      // so this test enquiry gets a city to be auto-assigned as the test expects. Before: no city.
      city: 'Chennai',
      call_direction: 'Incoming',
      disposition: 'busy_callback',
      callback_at: dayAfterTomorrow.toISOString(),
      call_notes: 'Caller was in a factory shift handover; requested callback in 2 days',
      next_action: 'Call back to confirm machine dimensions',
    };
    const res11 = await apiRequest('/api/leads', 'POST', initialCallLeadPayload, adminUser.token);
    const lead11Id = res11.data?.id;
    const lead11Row = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead11Id);
    const lead11Action = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ?').get(lead11Id);
    const lead11Task = db.prepare('SELECT * FROM tasks WHERE lead_id = ?').get(lead11Id);

    const initCallSuccess = res11.status === 201 &&
      lead11Row &&
      lead11Row.owner_id === repTamilNadu.id &&
      lead11Row.disposition === 'busy_callback' &&
      lead11Action &&
      lead11Task &&
      lead11Task.type === 'Follow-up Call';

    record(
      'Test 11: Phone Call enquiry created with call details, action history, and callback task at inception',
      'HTTP 201, disposition saved, initial call action and task created',
      `Status: ${res11.status}, disposition: ${lead11Row?.disposition}, task ID: ${lead11Task?.id}`,
      !!initCallSuccess
    );

    // -------------------------------------------------------------
    // Test 12: Regression Check — Website source without state still rejects with 400
    // -------------------------------------------------------------
    const invalidWebsitePayload = {
      name: 'Website Visitor',
      phone: '9900112233',
      source: 'Website / Forms',
      product: 'Filling Machine',
      state: '', // Invalid/missing state for website form
    };
    const res12 = await apiRequest('/api/leads', 'POST', invalidWebsitePayload, adminUser.token);
    const websiteRejectionValid = res12.status === 400;

    record(
      'Test 12: Regression test — Standard sources (Website) still require valid branch state',
      'HTTP 400 validation rejection for missing state on Website leads',
      `Status: ${res12.status}, Error: "${res12.data?.error}"`,
      websiteRejectionValid
    );

  } catch (err) {
    console.error('Fatal error during test suite execution:', err);
    record('Fatal Suite Execution', 'Clean test run', String(err), false);
  } finally {
    await clean();
  }

  console.log('\n==================================================');
  console.log('       PHONE CALL ENQUIRY VERIFICATION SUMMARY     ');
  console.log('==================================================');
  const passedCount = results.filter((r) => r.pass).length;
  const totalCount = results.length;
  console.log(`Total: ${totalCount} | Passed: ${passedCount} | Failed: ${totalCount - passedCount}`);
  console.log('==================================================\n');

  if (passedCount !== totalCount) {
    process.exit(1);
  }
})();
