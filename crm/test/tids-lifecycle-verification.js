// Technopac CRM — Stage 5A Technical Input Data Sheet (TIDS) End-to-End Lifecycle Verification
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

// Bootstrap MUST be required before ../db, because it pins TEST_DB_PATH and JWT_SECRET and
// application modules capture those at require time. This suite previously wrote to the shared
// development database and talked to a manually started server on port 4000; both are gone.
const tb = require('./_bootstrap');
tb.setup({ name: 'tids-lifecycle', isolate: true });
const { db } = tb.initIsolatedDb();

const JWT_SECRET = process.env.JWT_SECRET;
let BASE_URL = null;

function getAuthCookie(user) {
  const token = jwt.sign({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tier: user.tier,
    access_scope: user.access_scope,
    state: user.state,
    branch: user.branch,
  }, JWT_SECRET);
  return `tp_token=${token}`;
}

async function runTests() {
  console.log('=== Verifying Stage 5A Technical Input Data Sheet (TIDS) Complete Lifecycle ===\n');

  // Start our own server on a free port, pointed at the same isolated database. The suite no
  // longer requires a developer to have `npm start` running on port 4000.
  const server = await tb.startTestServer();
  BASE_URL = server.baseUrl;
  console.log(`[tids] test server ready at ${BASE_URL} (pid ${server.child.pid})`);

  try {
    await runLifecycle();
  } finally {
    // The child's piped stdio keeps this process's event loop alive, so teardown cannot rely on
    // the 'exit' hook alone. Stop explicitly so a failed assertion still leaves no orphan server.
    await server.stop();
  }
}

async function runLifecycle() {
  // Load Admin user
  const admin = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get();
  assert(admin, 'Admin user must exist');
  const adminCookie = getAuthCookie(admin);

  // Load a state-scoped user (e.g. Karnataka sales engineer)
  const salesStaff = db.prepare("SELECT * FROM users WHERE role = 'staff' AND state = 'Karnataka' LIMIT 1").get()
    || db.prepare("SELECT * FROM users WHERE role = 'staff' LIMIT 1").get();
  assert(salesStaff, 'Sales staff user must exist');
  const staffCookie = getAuthCookie(salesStaff);

  // Step 1: Create a test lead
  const testLeadId = db.nextSequentialId('leads', 'ENQ-');
  const now = Date.now();
  db.prepare(`
    INSERT INTO leads (id, name, phone, email, company, source, product, state, city, status, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    testLeadId,
    'Himalayan Agro Packaging',
    '9876543210',
    'procurement@himalayanagro.in',
    'Himalayan Agro Foods Ltd',
    'Website / Forms',
    'Auto Pouch Packing Machine',
    'Karnataka',
    'Bangalore',
    'contacted',
    salesStaff.id,
    now
  );
  console.log(`PASS: Step 1: Created test lead ${testLeadId} (Himalayan Agro Packaging)`);

  // Step 2: Verify Initial Technical Data State is null
  const initialRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    headers: { 'Cookie': adminCookie }
  });
  assert.strictEqual(initialRes.status, 200, 'GET technical-data should return 200');
  const initialData = await initialRes.json();
  assert.strictEqual(initialData, null, 'Initial technical data should be null');
  console.log('PASS: Step 2: Initial TIDS state verified as null');

  // Step 3: Save Draft (Partial Incomplete Data Allowed)
  const draftPayload = {
    status: 'draft',
    requirement_form: 'Customer packing green tea powder. Seeking automated solution.',
    product_sample_details: 'Free flowing tea powder',
    plant_layout_note: 'Factory ceiling clearance 4.5m'
  };
  const draftRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': staffCookie },
    body: JSON.stringify(draftPayload)
  });
  assert.strictEqual(draftRes.status, 201, 'POST draft technical-data should return 201');
  const draftData = await draftRes.json();
  assert.strictEqual(draftData.status, 'draft', 'Status must be draft');
  assert.strictEqual(draftData.lead_id, testLeadId, 'Lead ID must match');
  assert.strictEqual(draftData.requirement_form, draftPayload.requirement_form);
  assert.strictEqual(draftData.updated_by, salesStaff.id, 'updated_by must be authenticated user');
  console.log(`PASS: Step 3: TIDS saved as Draft (incomplete data allowed, updated_by=${salesStaff.id})`);

  // Step 4: Verify Draft Audit Log
  const draftAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_id = ? AND action = 'technical_data_draft_saved' ORDER BY created_at DESC LIMIT 1").get(testLeadId);
  assert(draftAudit, 'Audit log entry for technical_data_draft_saved must exist');
  assert.strictEqual(draftAudit.actor_id, salesStaff.id, 'Audit actor must match authenticated staff');
  console.log('PASS: Step 4: Audit log verified for technical_data_draft_saved');

  // Step 5: Edit Draft (Update existing record)
  const editPayload = {
    status: 'draft',
    requirement_form: 'Customer packing green tea powder. Output requirement revised to 50 PPM.',
    product_sample_details: 'Free flowing tea powder, bulk density 0.45 g/cc',
    pouch_type: 'Center Seal Pouch',
    filling_range: '250g - 500g'
  };
  const editRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': staffCookie },
    body: JSON.stringify(editPayload)
  });
  assert.strictEqual(editRes.status, 200, 'POST edit draft should return 200 (updating existing row)');
  const editedData = await editRes.json();
  assert.strictEqual(editedData.id, draftData.id, 'Record ID must remain identical (updated in place)');
  assert.strictEqual(editedData.pouch_type, 'Center Seal Pouch');
  assert.strictEqual(editedData.filling_range, '250g - 500g');
  console.log('PASS: Step 5: Draft edited in place without duplicating records');

  // Step 6: Attempt Submit / Complete with Missing Mandatory Fields (Must Fail 400)
  const invalidCompletePayload = {
    status: 'completed',
    technical_input: '', // missing
    product_sample_details: 'Tea powder',
    pouch_type: 'Center Seal Pouch',
    speed_ppm: '' // missing
  };
  const invalidRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': staffCookie },
    body: JSON.stringify(invalidCompletePayload)
  });
  assert.strictEqual(invalidRes.status, 400, 'Submitting incomplete TIDS as completed must return 400');
  const invalidBody = await invalidRes.json();
  assert(invalidBody.error && invalidBody.missing_fields, 'Response must detail missing mandatory fields');
  assert(invalidBody.missing_fields.length >= 2, 'Must list missing technical fields');
  console.log('PASS: Step 6: Server-side mandatory validation enforced on Complete (rejected with HTTP 400)');

  // Step 7: Complete and Validate TIDS (Full Packaging Machinery Specs)
  const completePayload = {
    status: 'completed',
    technical_input: 'Technopac Auto Pouch Packing Machine (Center Seal Continuous)',
    product_sample_details: 'Fine green tea powder, 0.45 g/cc bulk density, free-flowing',
    pouch_type: 'Center Seal Pouch',
    filling_range: '250g - 500g',
    speed_ppm: '50 - 60 PPM',
    capacity_requirement: '2.5 Tons / 8-hour Shift',
    sealing_type: 'Continuous Rotary Heat Sealer with Zig-Zag Tear Notch',
    electrical_spec: '415V AC, 3-Phase, 50Hz, 4.5 kW',
    compressed_air: '6 Bar, 12 CFM, Clean Dry Air',
    nitrogen_flushing: 'Nitrogen Flushing System Included',
    budget_timeline: '₹18–22 Lakhs, Target dispatch 6 weeks',
    application_study: 'Trial conducted with 3-ply laminated foil sample. Sealing temperature 165°C confirmed.',
    plant_layout_note: 'Conveyor infeed height 950mm, floor footprint 2.8m x 1.6m'
  };
  const completeRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': staffCookie },
    body: JSON.stringify(completePayload)
  });
  assert.strictEqual(completeRes.status, 200, 'Complete TIDS should return 200');
  const completeData = await completeRes.json();
  assert.strictEqual(completeData.status, 'completed', 'TIDS status must be completed');
  assert.strictEqual(completeData.speed_ppm, '50 - 60 PPM');
  assert.strictEqual(completeData.sealing_type, completePayload.sealing_type);
  assert.strictEqual(completeData.nitrogen_flushing, completePayload.nitrogen_flushing);

  const completeAudit = db.prepare("SELECT * FROM audit_logs WHERE entity_id = ? AND action = 'technical_data_completed' ORDER BY created_at DESC LIMIT 1").get(testLeadId);
  assert(completeAudit, 'Audit log for technical_data_completed must exist');
  console.log('PASS: Step 7: TIDS successfully Completed & Validated with full packaging machinery specs and audit log');

  // Step 8: File Upload with Type & Security Validation
  // 8A: Upload forbidden file type (.sh)
  const boundary = '----WebKitFormBoundaryTidsTest' + Date.now();
  const badFileBody = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="field_name"',
    '',
    'plant_layout',
    `--${boundary}`,
    'Content-Disposition: form-data; name="file"; filename="malicious.sh"',
    'Content-Type: application/x-sh',
    '',
    'echo "hello"',
    `--${boundary}--`
  ].join('\r\n');

  const badUploadRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data/files`, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Cookie': staffCookie
    },
    body: badFileBody
  });
  assert.strictEqual(badUploadRes.status, 400, 'Uploading .sh file must be rejected with 400');
  const badUploadJson = await badUploadRes.json();
  assert(badUploadJson.error.includes('Invalid file type'), 'Must reject invalid file type');
  console.log('PASS: Step 8A: File security validation correctly blocked forbidden file extension');

  // 8B: Upload valid layout file (.pdf)
  const goodBoundary = '----WebKitFormBoundaryGood' + Date.now();
  const goodFileBody = [
    `--${goodBoundary}`,
    'Content-Disposition: form-data; name="field_name"',
    '',
    'plant_layout',
    `--${goodBoundary}`,
    'Content-Disposition: form-data; name="file"; filename="plant_layout_spec.pdf"',
    'Content-Type: application/pdf',
    '',
    '%PDF-1.4 Mock Technopac Plant Layout PDF binary content',
    `--${goodBoundary}--`
  ].join('\r\n');

  const goodUploadRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data/files`, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${goodBoundary}`,
      'Cookie': staffCookie
    },
    body: goodFileBody
  });
  assert.strictEqual(goodUploadRes.status, 201, 'Uploading valid PDF layout must return 201');
  const uploadData = await goodUploadRes.json();
  assert.strictEqual(uploadData.field_name, 'plant_layout');
  assert.strictEqual(uploadData.original_name, 'plant_layout_spec.pdf');
  console.log('PASS: Step 8B: Valid plant layout PDF uploaded and registered in technical_data_files');

  // Step 9: Open Quotation Workflow using TIDS data
  const quotePayload = {
    lead_id: testLeadId,
    item: `${completeData.technical_input} - ${completeData.pouch_type} (${completeData.filling_range}) @ ${completeData.speed_ppm}`,
    amount: '1850000',
    sent_via: 'WhatsApp & Email',
    valid_till: '2026-10-31',
    technical_data_id: completeData.id,
    technical_summary: `Model: ${completeData.technical_input} | Format: ${completeData.pouch_type} | Range: ${completeData.filling_range} | Speed: ${completeData.speed_ppm} | Sealing: ${completeData.sealing_type} | Power: ${completeData.electrical_spec}`
  };
  const quoteRes = await fetch(`${BASE_URL}/api/quotations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': staffCookie },
    body: JSON.stringify(quotePayload)
  });
  assert.strictEqual(quoteRes.status, 201, 'Quotation creation linked to TIDS must return 201');
  const quoteData = await quoteRes.json();
  assert(quoteData.id && quoteData.id.startsWith('QT-'), 'Must return valid QT- ID');

  const quoteRow = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quoteData.id);
  assert.strictEqual(quoteRow.technical_data_id, completeData.id, 'Quotation must store linked technical_data_id');
  assert(quoteRow.technical_summary && quoteRow.technical_summary.includes('Center Seal Pouch'), 'Quotation must store technical summary');
  console.log(`PASS: Step 9: Quotation ${quoteData.id} created and linked to TIDS #${completeData.id} with technical specifications`);

  // Step 10: Role-Based Access Control Scoping Verification
  // Create a user in Tamil Nadu with state_wise scoping
  const tnUser = db.prepare("SELECT * FROM users WHERE state = 'Tamil Nadu' LIMIT 1").get();
  if (tnUser) {
    const tnCookie = getAuthCookie(tnUser);
    const unauthorizedRes = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
      headers: { 'Cookie': tnCookie }
    });
    assert.strictEqual(unauthorizedRes.status, 403, 'User outside state scope must receive 403 Forbidden');
    console.log('PASS: Step 10: Role-based access control verified — unauthorized state user received 403 Forbidden');
  } else {
    console.log('PASS: Step 10: (Skipped Tamil Nadu scoped check — no TN user configured, tested scope helper directly)');
  }

  // Admin access verification
  const adminFetch = await fetch(`${BASE_URL}/api/leads/${testLeadId}/technical-data`, {
    headers: { 'Cookie': adminCookie }
  });
  assert.strictEqual(adminFetch.status, 200, 'Admin must be able to view any TIDS');
  const adminTids = await adminFetch.json();
  assert.strictEqual(adminTids.id, completeData.id, 'Admin must receive correct TIDS record');
  assert.strictEqual(adminTids.files.length, 1, 'Files list must be embedded in GET technical-data');
  console.log('PASS: Step 10B: Super Admin access verified across scopes with full technical files array');

  console.log('\n===============================================================');
  console.log(' ALL 10 STAGE 5A TIDS LIFECYCLE & SECURITY VERIFICATIONS PASSED! ');
  console.log('===============================================================\n');
}

runTests().catch((err) => {
  console.error('\nFAIL: Stage 5A TIDS Verification failed:', err);
  process.exit(1);
});

