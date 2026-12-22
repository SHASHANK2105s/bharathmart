/**
 * Pilot Feedback & Bug Reporting Verification Suite (Priority 2)
 * Tests:
 * 1. Database schema, column layout, indexes, and sequential ID generation (PFB-xxxx).
 * 2. Attachment validation: 5MB size limit, MIME whitelist (JPEG, PNG, WebP, PDF), sanitized filenames.
 * 3. HTTP submissions with validation errors (empty title, empty description, excessive length, disallowed file types).
 * 4. Multi-role authentication using real Karnataka pilot credentials:
 *    - Rajesh Kumar (ID: 2, sales_engineer, Karnataka)
 *    - Karnataka Branch Head (ID: 14, branch_head, Karnataka)
 *    - Telangana State Head (ID: 11, state_head, Telangana)
 *    - Super Admin (ID: 1, super_admin, all_india)
 * 5. Role-based scoping:
 *    - Frontline sales engineer sees only self-reported tickets.
 *    - Branch Head sees only branch/state tickets.
 *    - Cross-state State Head sees only their respective state tickets.
 *    - Super Admin sees all-India tickets with state/type/status filter support.
 * 6. Strict IDOR protection:
 *    - Cross-user GET /:id rejected with 403 Forbidden for frontline reps.
 *    - Cross-state GET /:id rejected with 403 Forbidden for Branch/State Heads.
 *    - Frontline reps attempting PATCH /:id/status rejected with 403 Forbidden (tier gate).
 *    - Cross-state Branch/State Heads attempting PATCH /:id/status rejected with 403 Forbidden.
 * 7. Management triage & resolution:
 *    - Transition to in_review and resolved with resolution notes.
 *    - Auto-population of resolved_by and resolved_at.
 *    - Append-only audit trail verification in audit_logs.
 * 8. Static attachment delivery via authenticated /uploads/feedback route.
 * 9. Frontend DOM wiring in public/index.html and public/js/app.js.
 */

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');

// Bootstrap MUST be required before ../db: it pins TEST_DB_PATH and JWT_SECRET, which the
// application captures at require time. This suite previously wrote tickets and audit rows into
// the shared development database and logged in as real people; it now uses a throwaway database
// seeded with canonical test actors.
const tb = require('./_bootstrap');
tb.setup({ name: 'pilot-feedback', isolate: true });
const { db } = tb.initIsolatedDb();
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');

let passedTests = 0;
let failedTests = 0;
const testRecords = [];

function assert(condition, message) {
  if (condition) {
    passedTests++;
    console.log(`  PASS: ${message}`);
  } else {
    failedTests++;
    console.error(`  FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runSuite() {
  console.log('================================================================');
  console.log('  TECHNOPAC CRM — PRIORITY 2 PILOT FEEDBACK VERIFICATION SUITE  ');
  console.log('================================================================\n');

  // STEP 1: Schema & Sequential ID Tests
  console.log('[Phase 1] Database Schema & Atomic Sequential IDs');
  const tableInfo = db.prepare("PRAGMA table_info(pilot_feedback)").all();
  assert(tableInfo.length >= 19, `pilot_feedback table exists with 19+ columns (found ${tableInfo.length})`);

  const colNames = tableInfo.map(c => c.name);
  ['id', 'user_id', 'user_name', 'user_role', 'user_tier', 'state', 'branch', 'type', 'severity', 'module', 'title', 'description', 'steps_to_reproduce', 'attachment_url', 'status', 'resolution_notes', 'resolved_by', 'created_at', 'resolved_at'].forEach(col => {
    assert(colNames.includes(col), `Column '${col}' present in pilot_feedback`);
  });

  const indexes = db.prepare("PRAGMA index_list(pilot_feedback)").all().map(i => i.name);
  assert(indexes.includes('idx_pilot_feedback_user_id'), 'idx_pilot_feedback_user_id index present');
  assert(indexes.includes('idx_pilot_feedback_state'), 'idx_pilot_feedback_state index present');
  assert(indexes.includes('idx_pilot_feedback_status'), 'idx_pilot_feedback_status index present');

  const seqId1 = db.nextSequentialId('pilot_feedback', 'PFB-');
  assert(/^PFB-\d{4}$/.test(seqId1), `Sequential ID 1 formatted as PFB-xxxx: ${seqId1}`);
  
  // Insert temporary record with seqId1 to test increment
  db.prepare(`INSERT INTO pilot_feedback (id, user_id, user_name, user_role, user_tier, type, severity, module, title, description, status, created_at)
    VALUES (?, 1, 'Admin', 'admin', 'super_admin', 'general', 'low', 'other', 'Temp', 'Temp', 'open', ?)`).run(seqId1, Date.now());
  
  const seqId2 = db.nextSequentialId('pilot_feedback', 'PFB-');
  assert(/^PFB-\d{4}$/.test(seqId2), `Sequential ID 2 formatted as PFB-xxxx: ${seqId2}`);
  const num1 = parseInt(seqId1.replace('PFB-', ''), 10);
  const num2 = parseInt(seqId2.replace('PFB-', ''), 10);
  assert(num2 === num1 + 1, `Sequential ID strictly increments (${seqId1} -> ${seqId2})`);
  db.prepare('DELETE FROM pilot_feedback WHERE id = ?').run(seqId1);

  // STEP 2: Boot HTTP Express Server
  console.log('\n[Phase 2] Booting Ephemeral HTTP Server with Auth & Pilot Feedback Routes');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(path.join(__dirname, '..', 'public')));
  // Uploads live in the isolated test folder (tb.setup sets UPLOAD_DIR), not the repository's uploads/.
  const UPLOADS_ROOT = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads');
  app.use('/uploads', requireAuth, express.static(UPLOADS_ROOT));

  app.use('/api/auth', require('../routes/auth'));
  app.use('/api', requireAuth, requirePasswordChanged);
  app.use('/api/pilot-feedback', require('../routes/pilot-feedback'));

  const port = await tb.findFreePort();
  const server = http.createServer(app);
  await new Promise(res => server.listen(port, '127.0.0.1', res));
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`  Test server listening on ${baseUrl}`);

  async function login(email, password) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw new Error(`Login failed for ${email} (${res.status})`);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const data = await res.json();
    return { cookie, user: data.user };
  }

  // STEP 3: Multi-Role Pilot Authentication
  // Credentials are the deterministic fixture actors seeded into this suite's isolated database,
  // not real development accounts. The assertions below are about tier and state only.
  console.log('\n[Phase 3] Authenticating Pilot Test Accounts');
  const admin = await login('admin@technopac.com', tb.TEST_USER_PASSWORD);
  assert(admin.user.tier === 'super_admin', 'Admin authenticated as super_admin');

  const rajesh = await login('rajesh@technopac.com', tb.TEST_USER_PASSWORD);
  assert(rajesh.user.tier === 'sales_engineer' && rajesh.user.state === 'Karnataka', 'Rajesh Kumar authenticated as Karnataka sales_engineer');

  const karnatakaBH = await login('branch.karnataka@technopac.com', tb.TEST_USER_PASSWORD);
  assert(karnatakaBH.user.tier === 'branch_head' && karnatakaBH.user.state === 'Karnataka', 'Karnataka Branch Head authenticated as branch_head');

  const telanganaSH = await login('sales.telangana@technopac.com', tb.TEST_USER_PASSWORD);
  assert(telanganaSH.user.tier === 'state_head' && telanganaSH.user.state === 'Telangana', 'Telangana State Head authenticated as state_head');

  // STEP 4: Input Validation
  console.log('\n[Phase 4] Input Validation & Error Handling (POST /api/pilot-feedback)');

  // Missing title
  const noTitleRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ description: 'Valid description without title' }),
  });
  assert(noTitleRes.status === 400, `Missing title returns 400 Bad Request (${noTitleRes.status})`);

  // Missing description
  const noDescRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ title: 'Valid Title' }),
  });
  assert(noDescRes.status === 400, `Missing description returns 400 Bad Request (${noDescRes.status})`);

  // Excessive title (> 200 chars)
  const longTitleRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ title: 'A'.repeat(201), description: 'Desc' }),
  });
  assert(longTitleRes.status === 400, `Title > 200 characters returns 400 (${longTitleRes.status})`);

  // Excessive description (> 5000 chars)
  const longDescRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ title: 'Title', description: 'D'.repeat(5001) }),
  });
  assert(longDescRes.status === 400, `Description > 5000 characters returns 400 (${longDescRes.status})`);

  // STEP 5: Multipart Attachments & Multer Validation
  console.log('\n[Phase 5] File Attachments & MIME Whitelisting');

  // Helper to build multipart/form-data body
  function makeMultipart(fields, file) {
    const boundary = '----PilotFeedbackBoundary' + Math.random().toString(36).substring(2);
    const crlf = '\r\n';
    let parts = [];

    for (const [k, v] of Object.entries(fields)) {
      parts.push(Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="${k}"${crlf}${crlf}${v}${crlf}`));
    }

    if (file) {
      parts.push(Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="attachment"; filename="${file.filename}"${crlf}Content-Type: ${file.contentType}${crlf}${crlf}`));
      parts.push(file.data);
      parts.push(Buffer.from(crlf));
    }

    parts.push(Buffer.from(`--${boundary}--${crlf}`));
    const body = Buffer.concat(parts);
    return { boundary, body, contentType: `multipart/form-data; boundary=${boundary}` };
  }

  // Test disallowed file type (text/plain .sh or .exe)
  const badFile = makeMultipart(
    { title: 'Script bug', description: 'Malicious upload test' },
    { filename: 'exploit.sh', contentType: 'text/x-sh', data: Buffer.from('#!/bin/bash\necho bad') }
  );
  const badFileRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': badFile.contentType, Cookie: rajesh.cookie },
    body: badFile.body,
  });
  assert(badFileRes.status === 400, `Disallowed MIME type text/x-sh rejected with 400 (${badFileRes.status})`);

  // Test oversized file (> 5 MB)
  const oversizedData = Buffer.alloc(5.2 * 1024 * 1024); // 5.2 MB
  const oversizedFile = makeMultipart(
    { title: 'Oversized bug', description: 'File size limit test' },
    { filename: 'big-screenshot.png', contentType: 'image/png', data: oversizedData }
  );
  const oversizedRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': oversizedFile.contentType, Cookie: rajesh.cookie },
    body: oversizedFile.body,
  });
  assert(oversizedRes.status === 400, `Oversized attachment (> 5MB) rejected with 400 (${oversizedRes.status})`);

  // Valid PNG upload by Rajesh Kumar (Karnataka)
  const validPngData = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]); // PNG header
  const validUpload = makeMultipart(
    {
      title: 'Quotation discount calculation error in Peenya client meeting',
      description: 'Applying a 10% discount resets the GST line item to 0% unexpectedly.',
      type: 'bug',
      severity: 'high',
      module: 'quotations',
      steps_to_reproduce: '1. Create Quote\n2. Add packing machine\n3. Apply 10% discount\n4. Observe GST column',
    },
    { filename: 'karnataka-quote-error.png', contentType: 'image/png', data: validPngData }
  );
  const rajeshUploadRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': validUpload.contentType, Cookie: rajesh.cookie },
    body: validUpload.body,
  });
  assert(rajeshUploadRes.status === 201, `Valid submission with PNG created (201 Created)`);
  const rajeshTicket = (await rajeshUploadRes.json()).feedback;
  testRecords.push(rajeshTicket.id);
  assert(rajeshTicket.id.startsWith('PFB-'), `Ticket assigned sequential ID: ${rajeshTicket.id}`);
  assert(rajeshTicket.user_id === rajesh.user.id, `Ticket tied to user ID ${rajesh.user.id}`);
  assert(rajeshTicket.state === 'Karnataka', `Ticket scoped to state Karnataka`);
  assert(rajeshTicket.attachment_url && rajeshTicket.attachment_url.includes('/uploads/feedback/'), `Attachment saved with safe URL: ${rajeshTicket.attachment_url}`);

  // Verify attachment file exists on disk
  const diskPath = path.join(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'), rajeshTicket.attachment_url.replace(/^\/uploads\//, ''));
  assert(fs.existsSync(diskPath), `Uploaded attachment exists on disk at ${diskPath}`);

  // Verify attachment is downloadable via authenticated /uploads route
  const fileDownloadRes = await fetch(`${baseUrl}${rajeshTicket.attachment_url}`, {
    headers: { Cookie: rajesh.cookie }
  });
  assert(fileDownloadRes.status === 200, `Attachment served via authenticated GET ${rajeshTicket.attachment_url} (200 OK)`);

  // Unauthenticated download rejected
  const unauthDownloadRes = await fetch(`${baseUrl}${rajeshTicket.attachment_url}`);
  assert(unauthDownloadRes.status === 401, `Unauthenticated download of attachment rejected with 401 (${unauthDownloadRes.status})`);

  // Create another ticket from Telangana State Head
  const telanganaUploadRes = await fetch(`${baseUrl}/api/pilot-feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: telanganaSH.cookie },
    body: JSON.stringify({
      title: 'Telangana Route Itinerary UI glitch on mobile',
      description: 'Route map markers overlap when visiting multiple clients in Hyderabad HITEC City.',
      type: 'ui_glitch',
      severity: 'medium',
      module: 'expenses',
    }),
  });
  assert(telanganaUploadRes.status === 201, `Telangana feedback created (201 Created)`);
  const telanganaTicket = (await telanganaUploadRes.json()).feedback;
  testRecords.push(telanganaTicket.id);

  // STEP 6: Role-Based Scoping (GET /api/pilot-feedback)
  console.log('\n[Phase 6] Role-Based Scoping on GET /api/pilot-feedback');

  // 1. Rajesh (sales_engineer) should see ONLY his own ticket
  const rajeshListRes = await fetch(`${baseUrl}/api/pilot-feedback`, { headers: { Cookie: rajesh.cookie } });
  const rajeshList = await rajeshListRes.json();
  assert(rajeshList.some(t => t.id === rajeshTicket.id), `Rajesh sees his own ticket ${rajeshTicket.id}`);
  assert(!rajeshList.some(t => t.id === telanganaTicket.id), `Rajesh CANNOT see Telangana ticket ${telanganaTicket.id}`);
  assert(rajeshList.every(t => t.user_id === rajesh.user.id), 'Every ticket in Rajesh list belongs to his user ID');

  // 2. Karnataka Branch Head should see Karnataka tickets, NOT Telangana
  const karnatakaListRes = await fetch(`${baseUrl}/api/pilot-feedback`, { headers: { Cookie: karnatakaBH.cookie } });
  const karnatakaList = await karnatakaListRes.json();
  assert(karnatakaList.some(t => t.id === rajeshTicket.id), `Karnataka Branch Head sees Karnataka ticket ${rajeshTicket.id}`);
  assert(!karnatakaList.some(t => t.id === telanganaTicket.id), `Karnataka Branch Head CANNOT see Telangana ticket ${telanganaTicket.id}`);

  // 3. Telangana State Head should see Telangana tickets, NOT Karnataka
  const telanganaListRes = await fetch(`${baseUrl}/api/pilot-feedback`, { headers: { Cookie: telanganaSH.cookie } });
  const telanganaList = await telanganaListRes.json();
  assert(telanganaList.some(t => t.id === telanganaTicket.id), `Telangana State Head sees Telangana ticket ${telanganaTicket.id}`);
  assert(!telanganaList.some(t => t.id === rajeshTicket.id), `Telangana State Head CANNOT see Karnataka ticket ${rajeshTicket.id}`);

  // 4. Super Admin should see tickets from ALL states
  const adminListRes = await fetch(`${baseUrl}/api/pilot-feedback`, { headers: { Cookie: admin.cookie } });
  const adminList = await adminListRes.json();
  assert(adminList.some(t => t.id === rajeshTicket.id), `Super Admin sees Karnataka ticket ${rajeshTicket.id}`);
  assert(adminList.some(t => t.id === telanganaTicket.id), `Super Admin sees Telangana ticket ${telanganaTicket.id}`);

  // Super Admin state filter
  const adminKarnatakaRes = await fetch(`${baseUrl}/api/pilot-feedback?state=Karnataka`, { headers: { Cookie: admin.cookie } });
  const adminKarnatakaList = await adminKarnatakaRes.json();
  assert(adminKarnatakaList.some(t => t.id === rajeshTicket.id), `Super Admin ?state=Karnataka includes Karnataka ticket`);
  assert(!adminKarnatakaList.some(t => t.id === telanganaTicket.id), `Super Admin ?state=Karnataka excludes Telangana ticket`);

  // STEP 7: Strict IDOR Protection
  console.log('\n[Phase 7] Strict IDOR Protection (GET & PATCH /:id)');

  // Cross-user inspection by sales_engineer: Rajesh trying to view Telangana ticket
  const idorGet1 = await fetch(`${baseUrl}/api/pilot-feedback/${telanganaTicket.id}`, { headers: { Cookie: rajesh.cookie } });
  assert(idorGet1.status === 403, `Frontline rep accessing another user's ticket rejected with 403 Forbidden (${idorGet1.status})`);

  // Cross-state inspection by Branch Head: Karnataka BH trying to view Telangana ticket
  const idorGet2 = await fetch(`${baseUrl}/api/pilot-feedback/${telanganaTicket.id}`, { headers: { Cookie: karnatakaBH.cookie } });
  assert(idorGet2.status === 403, `Branch Head accessing cross-state ticket rejected with 403 Forbidden (${idorGet2.status})`);

  // Frontline rep trying to update ticket status
  const idorPatch1 = await fetch(`${baseUrl}/api/pilot-feedback/${rajeshTicket.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ status: 'resolved' }),
  });
  assert(idorPatch1.status === 403, `Frontline rep attempting PATCH /:id/status rejected with 403 Forbidden (${idorPatch1.status})`);

  // Cross-state State Head trying to update another state's ticket
  const idorPatch2 = await fetch(`${baseUrl}/api/pilot-feedback/${rajeshTicket.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: telanganaSH.cookie },
    body: JSON.stringify({ status: 'in_review' }),
  });
  assert(idorPatch2.status === 403, `Cross-state State Head attempting to resolve Karnataka ticket rejected with 403 Forbidden (${idorPatch2.status})`);

  // PHASE 7B: Branch-scoped authorization, not state-equality.
  // Two branches inside ONE state is precisely the case a `state` comparison gets wrong, and the
  // existing Phase 7 only covers cross-state, so it could never have caught that bug.
  console.log('\n[Phase 7B] Branch-Scoped Authorization Within a Single State');

  const nowTs = Date.now();
  // Reuse an existing fixture password hash so the new actor can log in through the real endpoint.
  const seedHash = db.prepare('SELECT password_hash FROM users WHERE email = ?').get('rajesh@technopac.com').password_hash;

  const siblingBranchId = db.prepare(
    'INSERT INTO branches (code, branch_name, state, is_active, created_at) VALUES (?,?,?,1,?)'
  ).run('ka-sibling', 'Karnataka Second Branch', 'Karnataka', nowTs).lastInsertRowid;

  const kaBranchId = db.prepare(
    'SELECT id FROM branches WHERE branch_name = ? AND state = ?'
  ).get('Karnataka', 'Karnataka')?.id ?? db.prepare(
    'INSERT INTO branches (code, branch_name, state, is_active, created_at) VALUES (?,?,?,1,?)'
  ).run('ka-main', 'Karnataka', 'Karnataka', nowTs).lastInsertRowid;

  db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, branch_id,
                                       is_active, must_change_password, availability_status, created_at)
              VALUES (?,?,?, 'staff','branch_head','branch_wise','Karnataka','Karnataka Second Branch',?, 1, 0, 'Active', ?)`)
    .run('Karnataka Second Branch Head', 'branch.karnataka.sibling@technopac.com', seedHash, siblingBranchId, nowTs);

  const siblingBH = await login('branch.karnataka.sibling@technopac.com', tb.TEST_USER_PASSWORD);
  assert(siblingBH.user.tier === 'branch_head' && siblingBH.user.state === 'Karnataka',
    'Sibling Karnataka Branch Head authenticated as branch_head in the same state');

  // Two tickets, two different branches, ONE shared state.
  const insTicket = (id, branchId, branchLabel, authorId, authorName) => db.prepare(
    `INSERT INTO pilot_feedback (id,user_id,user_name,user_role,user_tier,state,branch,branch_id,
                                  type,severity,module,title,description,status,created_at)
     VALUES (?,?,?, 'staff','branch_head','Karnataka',?,?, 'bug','medium','other',?,?,'open',?)`
  ).run(id, authorId, authorName, branchLabel, branchId, `Ticket for ${branchLabel}`, `Repro for ${branchLabel}`, nowTs);

  insTicket('PFB-KA-MAIN', kaBranchId, 'Karnataka', karnatakaBH.user.id, karnatakaBH.user.name);
  insTicket('PFB-KA-SIBLING', siblingBranchId, 'Karnataka Second Branch', siblingBH.user.id, siblingBH.user.name);

  assert(karnatakaBH.user.state === siblingBH.user.state,
    'Precondition: both branch heads share the state "Karnataka" (so state-equality cannot separate them)');

  // The core regression: same state, different branch => must be refused.
  const sibGet = await fetch(`${baseUrl}/api/pilot-feedback/PFB-KA-SIBLING`, { headers: { Cookie: karnatakaBH.cookie } });
  assert(sibGet.status === 403,
    `Branch Head refused a sibling-branch ticket in the SAME state (${sibGet.status})`);

  const sibPatch = await fetch(`${baseUrl}/api/pilot-feedback/PFB-KA-SIBLING/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: karnatakaBH.cookie },
    body: JSON.stringify({ status: 'in_review' }),
  });
  assert(sibPatch.status === 403,
    `Branch Head refused to triage a sibling-branch ticket in the SAME state (${sibPatch.status})`);

  const siblingUnchanged = db.prepare('SELECT status FROM pilot_feedback WHERE id = ?').get('PFB-KA-SIBLING');
  assert(siblingUnchanged.status === 'open',
    `Sibling ticket was not modified by the denied request (still "${siblingUnchanged.status}")`);

  // The mirror image, to prove the boundary is symmetric rather than one-sided.
  const mirrorPatch = await fetch(`${baseUrl}/api/pilot-feedback/PFB-KA-MAIN/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: siblingBH.cookie },
    body: JSON.stringify({ status: 'in_review' }),
  });
  assert(mirrorPatch.status === 403,
    `Sibling Branch Head equally refused the other branch's ticket (${mirrorPatch.status})`);

  // Each head retains access to their own branch's ticket.
  const ownPatch = await fetch(`${baseUrl}/api/pilot-feedback/PFB-KA-SIBLING/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: siblingBH.cookie },
    body: JSON.stringify({ status: 'in_review' }),
  });
  assert(ownPatch.status === 200, `Sibling Branch Head can still triage their own branch ticket (${ownPatch.status})`);

  // Query params must not widen the ticket scope.
  const tamperPatch = await fetch(
    `${baseUrl}/api/pilot-feedback/PFB-KA-SIBLING/status?branch_id=${siblingBranchId}&branch=Karnataka%20Second%20Branch&state=Karnataka`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: karnatakaBH.cookie },
      body: JSON.stringify({ status: 'resolved' }) });
  assert(tamperPatch.status === 403, `Ticket cannot be unlocked via query params (${tamperPatch.status})`);

  // The list endpoint must not leak the sibling branch's tickets either.
  const kaList = await (await fetch(`${baseUrl}/api/pilot-feedback`, { headers: { Cookie: karnatakaBH.cookie } })).json();
  const kaListIds = (Array.isArray(kaList) ? kaList : []).map(t => t.id);
  assert(!kaListIds.includes('PFB-KA-SIBLING'), 'Branch Head list excludes the sibling-branch ticket');
  assert(kaListIds.includes('PFB-KA-MAIN'), 'Branch Head list still includes their own branch ticket');

  // Super Admin remains company-wide.
  const adminPatch = await fetch(`${baseUrl}/api/pilot-feedback/PFB-KA-MAIN/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
    body: JSON.stringify({ status: 'in_review' }),
  });
  assert(adminPatch.status === 200, `super_admin retains company-wide triage access (${adminPatch.status})`);

  // STEP 8: Management Triage, Resolution & Audit Trail
  console.log('\n[Phase 8] Management Triage, Resolution & Audit Trail');

  // Karnataka Branch Head triage to in_review
  const triageRes = await fetch(`${baseUrl}/api/pilot-feedback/${rajeshTicket.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: karnatakaBH.cookie },
    body: JSON.stringify({ status: 'in_review', resolution_notes: 'Under investigation by Bangalore tech lead' }),
  });
  assert(triageRes.status === 200, `Karnataka Branch Head updated status to in_review (200 OK)`);
  const triagedBody = await triageRes.json();
  assert(triagedBody.feedback.status === 'in_review', `Ticket status updated to 'in_review'`);

  // Super Admin final resolution
  const resolveRes = await fetch(`${baseUrl}/api/pilot-feedback/${rajeshTicket.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
    body: JSON.stringify({
      status: 'resolved',
      resolution_notes: 'Fixed rounding formula in routes/quotations.js. Deployed to production build.',
    }),
  });
  assert(resolveRes.status === 200, `Super Admin resolved ticket (200 OK)`);
  const resolvedBody = await resolveRes.json();
  assert(resolvedBody.feedback.status === 'resolved', `Ticket status updated to 'resolved'`);
  assert(resolvedBody.feedback.resolved_by === admin.user.id, `resolved_by set to Super Admin ID ${admin.user.id}`);
  assert(resolvedBody.feedback.resolved_at != null, `resolved_at timestamp set`);
  // Assert the join resolved to the ACTUAL resolver's name, rather than a hardcoded display
  // string. The previous literal ('Admin') only happened to match one developer's seed data and
  // did not describe the join being verified; comparing against the authenticated admin's own
  // name is a strictly stronger check that the LEFT JOIN resolved.
  assert(resolvedBody.feedback.resolver_name === admin.user.name,
    `resolver_name populated from joined users row (got: ${resolvedBody.feedback.resolver_name})`);

  // Verify Audit Log records
  const submitAudit = db.prepare("SELECT * FROM audit_logs WHERE action = 'pilot_feedback_submitted' AND entity_id = ?").get(rajeshTicket.id);
  assert(submitAudit != null, `Audit trail recorded for submission of ${rajeshTicket.id}`);
  assert(submitAudit.actor_id === rajesh.user.id, `Audit actor is Rajesh Kumar (${rajesh.user.id})`);

  const updateAudit = db.prepare("SELECT * FROM audit_logs WHERE action = 'pilot_feedback_status_updated' AND entity_id = ? ORDER BY id DESC").get(rajeshTicket.id);
  assert(updateAudit != null, `Audit trail recorded for status update of ${rajeshTicket.id}`);
  assert(updateAudit.actor_id === admin.user.id, `Audit actor is Admin (${admin.user.id})`);

  // STEP 9: Frontend DOM Verification
  console.log('\n[Phase 9] Frontend UI Verification (public/index.html & public/js/app.js)');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert(indexHtml.includes('id="navPilotFeedback"'), 'index.html contains #navPilotFeedback in sidebar');
  assert(indexHtml.includes('id="modalPilotFeedback"'), 'index.html contains #modalPilotFeedback submission modal');
  assert(indexHtml.includes('id="modalResolvePilotFeedback"'), 'index.html contains #modalResolvePilotFeedback triage modal');
  assert(indexHtml.includes('id="spPilotFeedbackCard"'), 'index.html contains #spPilotFeedbackCard in State Panel');
  assert(indexHtml.includes('id="spPilotFeedbackCard"') || indexHtml.includes('id="adminPilotFeedbackCard"'), 'index.html contains pilot feedback card in management views');

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  assert(appJs.includes("btn.id === 'navPilotFeedback'"), 'app.js intercepts #navPilotFeedback click');
  assert(appJs.includes('openPilotFeedbackModal'), 'app.js defines openPilotFeedbackModal');
  assert(appJs.includes('loadMyPilotFeedbackHistory'), 'app.js defines loadMyPilotFeedbackHistory');
  assert(appJs.includes('loadStatePilotFeedbackTable'), 'app.js defines loadStatePilotFeedbackTable');
  assert(appJs.includes('loadAdminPilotFeedbackTable'), 'app.js defines loadAdminPilotFeedbackTable');
  assert(appJs.includes('openResolvePilotFeedbackModal'), 'app.js defines openResolvePilotFeedbackModal');
  assert(appJs.includes('adminPilotFeedbackStateFilter'), 'app.js wires adminPilotFeedbackStateFilter');

  // CLEANUP
  console.log('\n[Cleanup] Cleaning up test records and shutting down server');
  for (const recId of testRecords) {
    const rec = db.prepare('SELECT attachment_url FROM pilot_feedback WHERE id = ?').get(recId);
    if (rec && rec.attachment_url) {
      const fPath = path.join(__dirname, '..', rec.attachment_url.replace(/^\//, ''));
      if (fs.existsSync(fPath)) fs.unlinkSync(fPath);
    }
    db.prepare('DELETE FROM pilot_feedback WHERE id = ?').run(recId);
    db.prepare("DELETE FROM audit_logs WHERE entity_type = 'pilot_feedback' AND entity_id = ?").run(recId);
  }
  await new Promise(res => server.close(res));

  console.log('\n================================================================');
  console.log(`  ALL ${passedTests} PILOT FEEDBACK VERIFICATION TESTS PASSED! (0 failures)`);
  console.log('================================================================\n');
}

runSuite().catch(err => {
  console.error('\nSUITE EXECUTION FAILED:', err);
  process.exit(1);
});
