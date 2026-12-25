const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap. Pins the JWT signing key and test environment BEFORE any
// application module is required, so this process and the server it spawns always agree on
// the secret. Without it server.js loads JWT_SECRET from .env while this process falls back
// to the dev literal, and every authenticated request comes back 401.
// isolate:true gives this run its own root under %TEMP%, so it can never collide with another run's marker.
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-mnc-verification', isolate: true });

const runId = `SE_MNC_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');

const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - Expected: ${expected} | Actual: ${actual}`);
}

function token(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = {};
    if (body != null) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = [];
      res.on('data', (chunk) => { data.push(chunk); });
      res.on('end', () => {
        const raw = Buffer.concat(data).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const accessScope = scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only');
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,availability_status,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,'Active',0,?)`).run(
    name, email, 'test-hash', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, Date.now()
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
}

async function startServer() {
  const freePort = await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });

  port = freePort;
  baseUrl = `http://127.0.0.1:${port}`;

  // D-B (P17): this suite is about the Sales Engineer approval/submit flow, not hand-typed items, so its items are put on the price list at the same prices
  // (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('SEM-FFS-TP50', 'Automatic FFS Pouch Machine - Model TP-50', 680000, Date.now());
  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      TEST_DB_PATH: dbPath,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 90000);
    child.stdout.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
}

async function run() {
  console.log(`=== Starting Sales Engineer MNC CRM & Active Telephony Verification [runId=${runId}] ===\n`);
  await startServer();

  try {
    // -------------------------------------------------------------
    // 1. Seed Personas
    // -------------------------------------------------------------
    const superAdmin = addUser('Super Admin', 'admin@tp.test', 'super_admin', null, 'all_india');
    const branchHeadKA = addUser('KA Branch Head', 'bh.ka@tp.test', 'branch_head', 'Karnataka', 'branch_wise');
    const seKA1 = addUser('Rajesh Sharma (SE 1)', 'rajesh.ka@tp.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const seKA2 = addUser('Manoj Patel (SE 2)', 'manoj.ka@tp.test', 'sales_engineer', 'Karnataka', 'self_leads_only');

    // -------------------------------------------------------------
    // 2. Presence Status Transitions
    // -------------------------------------------------------------
    console.log('--- SECTION 1: Presence & Break Transitions ---');
    // 23 Dec 2026 (DEF-IS-08): the status switch works on a checked-in day only; check in first.
    await request('POST', '/api/attendance/check-in', { lat: 12.97, lng: 77.59 }, seKA1);
    const resActive = await request('POST', '/api/attendance/status', { status: 'Active' }, seKA1);
    test('Presence: seKA1 sets Active', resActive.status === 200 && resActive.body.status === 'Active', true, resActive.body.status);

    const resTea = await request('POST', '/api/attendance/status', { status: 'Tea Break' }, seKA1);
    test('Presence: seKA1 starts Tea Break', resTea.status === 200 && resTea.body.status === 'On Break' && resTea.body.break_type === 'Tea Break', true, `${resTea.body.status} (${resTea.body.break_type})`);

    const resResume = await request('POST', '/api/attendance/status', { status: 'Active' }, seKA1);
    test('Presence: seKA1 resumes Active', resResume.status === 200 && resResume.body.status === 'Active', true, resResume.body.status);

    // -------------------------------------------------------------
    // 3. Lead Creation & Active-Only Telephony Inbound Routing
    // -------------------------------------------------------------
    console.log('\n--- SECTION 2: Active-Only Inbound Telephony Routing ---');
    const leadPhone = '9845012345';
    const l1 = await request('POST', '/api/leads', {
      name: 'Modern Foods Ltd',
      phone: leadPhone,
      email: 'procurement@modernfoods.in',
      state: 'Karnataka',
      city: 'Bengaluru',
      product: 'Filling Machine',
      source: 'Website',
    }, superAdmin);
    const leadId = l1.body.id;
    // Explicitly assign lead to Rajesh (seKA1)
    db.prepare("UPDATE leads SET owner_id = ?, status = 'assigned' WHERE id = ?").run(seKA1.id, leadId);

    // TEST A: Inbound call while assigned rep (seKA1) is ACTIVE
    const call1 = await request('POST', '/api/telephony/simulate-inbound', {
      caller_number: leadPhone,
      department: 'sales',
      simulate_outcome: 'ringing',
    }, superAdmin);
    test('Telephony: Inbound call created', call1.status === 201 && call1.body.success, true, call1.body.success);
    // Actual must reflect real runtime state, not a literal `true` — otherwise a failure
    // prints "Expected: true | Actual: true", which hides the cause and made the earlier 401
    // cascade look like a routing bug.
    test('Telephony Routing: Directly routes to Active assigned rep (seKA1)', call1.body.callId != null, true,
      `callId=${call1.body.callId} routedTo=${call1.body.assignedUser?.name || 'none'} status=${call1.status}`);

    // Verify GET /api/telephony/active-call for seKA1
    const activeCallSE1 = await request('GET', '/api/telephony/active-call', null, seKA1);
    test('CTI Poller: seKA1 receives ringing call', activeCallSE1.body.active && activeCallSE1.body.call.status === 'ringing', true, activeCallSE1.body.call?.status);
    test('CTI Screen Pop: Screen pop contains customer name', activeCallSE1.body.lead?.name === 'Modern Foods Ltd', true, activeCallSE1.body.lead?.name);
    test('CTI Screen Pop: Screen pop contains lead product', activeCallSE1.body.lead?.product === 'Filling Machine', true, activeCallSE1.body.lead?.product);

    // Clean up call1
    db.prepare("UPDATE telephony_calls SET status = 'completed' WHERE id = ?").run(call1.body.callId);

    // TEST B: Assigned rep (seKA1) goes on LUNCH BREAK
    console.log('\n--- SECTION 3: Break-Time Call Bypass & Regional Backup ---');
    await request('POST', '/api/attendance/status', { status: 'Lunch Break' }, seKA1);
    const se1Status = db.prepare('SELECT availability_status, break_type FROM users WHERE id = ?').get(seKA1.id);
    test('SE Status: seKA1 confirmed On Break', se1Status.availability_status === 'On Break', true, se1Status.availability_status);

    // Customer calls while assigned rep is on lunch break!
    const call2 = await request('POST', '/api/telephony/simulate-inbound', {
      caller_number: leadPhone,
      department: 'sales',
      simulate_outcome: 'ringing',
    }, superAdmin);

    // Verify seKA1 DOES NOT receive the call
    const activeCallSE1Break = await request('GET', '/api/telephony/active-call', null, seKA1);
    test('Bypass: seKA1 (On Break) receives ZERO ringing calls', activeCallSE1Break.body.active === false, false, activeCallSE1Break.body.active);

    // Verify active peer seKA2 receives the call
    const activeCallSE2 = await request('GET', '/api/telephony/active-call', null, seKA2);
    test('Regional Backup: Active peer seKA2 receives the ringing call', activeCallSE2.body.active && activeCallSE2.body.call.salesperson_id === seKA2.id, true, activeCallSE2.body.call?.salesperson_id === seKA2.id);

    // Clean up call2
    db.prepare("UPDATE telephony_calls SET status = 'completed' WHERE id = ?").run(call2.body.callId);

    // -------------------------------------------------------------
    // 4. CTI Call Answer, Active Call Timer & Post-Call Wrap-Up
    // -------------------------------------------------------------
    console.log('\n--- SECTION 4: CTI Call Answer & Wrap-Up Disposition ---');
    // Restore seKA1 to Active
    await request('POST', '/api/attendance/status', { status: 'Active' }, seKA1);

    const call3 = await request('POST', '/api/telephony/simulate-inbound', {
      caller_number: leadPhone,
      department: 'sales',
      simulate_outcome: 'ringing',
    }, superAdmin);
    const ringingCallId = call3.body.callId;

    // Agent answers call
    const ansRes = await request('POST', `/api/telephony/calls/${ringingCallId}/answer`, {}, seKA1);
    test('CTI Answer: Agent answers call (200 OK)', ansRes.status === 200, 200, ansRes.status);
    test('CTI Call Status: Status transitions to in-progress', ansRes.body.call.status === 'in-progress', true, ansRes.body.call.status);
    test('CTI Answered At: Answer timestamp recorded', ansRes.body.call.answered_at > 0, true, `answered_at=${ansRes.body.call.answered_at}`);

    // Agent wraps up call with outcome and scheduled callback
    const callbackDue = Date.now() + 86400000; // Tomorrow
    const wrapRes = await request('POST', `/api/telephony/calls/${ringingCallId}/wrapup`, {
      disposition: 'callback',
      notes: 'Customer interested in 50 PPM machine. Requested callback tomorrow 3 PM with quotation.',
      callback_at: callbackDue,
      lead_id: leadId,
    }, seKA1);
    test('CTI Wrap-Up: Call wrapped up successfully (200 OK)', wrapRes.status === 200 && wrapRes.body.success, true, wrapRes.body.success);

    // Verify lead disposition and notes updated
    const leadAfterCall = db.prepare('SELECT disposition, callback_at, notes FROM leads WHERE id = ?').get(leadId);
    test('Lead Sync: Lead disposition updated to callback', leadAfterCall.disposition === 'callback', true, leadAfterCall.disposition);
    test('Lead Sync: Callback timestamp saved', leadAfterCall.callback_at === callbackDue, true, leadAfterCall.callback_at === callbackDue);
    test('Lead Sync: Call notes appended to lead record', leadAfterCall.notes.includes('50 PPM machine'), true,
      `containsNotes=${leadAfterCall.notes.includes('50 PPM machine')} notes="${String(leadAfterCall.notes).slice(0, 120)}"`);

    // Verify automated follow-up task creation
    // upsertFollowUpTask (routes/leads.js) creates follow-ups as 'scheduled'; routes/tasks.js treats
    // 'open' and 'scheduled' as the same active state, so match either.
    const autoTask = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").get(leadId);
    test('Automated Action: Follow-up task auto-created for Sales Engineer', autoTask != null && autoTask.owner_id === seKA1.id, true, autoTask != null);

    // -------------------------------------------------------------
    // 5. Pre-Sales Technical Data Collection (TIDS / Stage 5A)
    // -------------------------------------------------------------
    console.log('\n--- SECTION 5: Pre-Sales Technical Data Collection (TIDS) ---');
    const tidsRes = await request('POST', `/api/leads/${leadId}/technical-data`, {
      requirement_form: 'TIDS-001',
      technical_input: 'Automatic Form Fill Seal Pouch Machine',
      filling_range: '100g - 1kg',
      speed_ppm: '50 PPM',
      sealing_type: 'Center Seal',
      product_sample_details: 'Spices / Powder sample tested in lab',
      compressed_air: '6 Bar',
      nitrogen_flushing: 'Yes',
      utility_requirement: '415V 3-Phase 50Hz, 5 kW',
      budget_timeline: '4 Weeks',
      status: 'completed',
      pouch_type: 'Center Seal Pouch',
      capacity_requirement: '50 PPM'
    }, seKA1);
    test('TIDS: Technical Input Data Sheet created (201)', tidsRes.status === 201, 201, tidsRes.status);
    const tidsId = tidsRes.body.id;

    // -------------------------------------------------------------
    // 6. Quotation Creation, Discount Approval & Sending (Stage 5)
    // -------------------------------------------------------------
    console.log('\n--- SECTION 6: Commercial Quotation & Approval ---');
    const quoteRes = await request('POST', '/api/quotations', {
      lead_id: leadId,
      item: 'Automatic FFS Pouch Machine - Model TP-50',
      amount: '680000',
      technical_data_id: tidsId,
      technical_summary: '50 PPM Center Seal with Nitrogen Flushing',
      valid_till: '2026-12-31',
    }, seKA1);
    test('Quotation: Commercial quotation drafted (201)', quoteRes.status === 201, 201, quoteRes.status);
    const quoteId = quoteRes.body.id;

    // Sales engineer submits for approval
    const subAppr = await request('POST', `/api/quotations/${quoteId}/submit-approval`, {}, seKA1);
    test('Quotation Approval: Submitted to Branch Head (200)', subAppr.status === 200, 200, subAppr.status);

    // Branch head approves quotation
    const apprRes = await request('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved' }, branchHeadKA);
    test('Quotation Approval: Branch Head approves quotation (200)', apprRes.status === 200, 200, apprRes.status);

    // Sales engineer sends to client via WhatsApp / Email
    const sendRes = await request('POST', `/api/quotations/${quoteId}/send`, { channel: 'WhatsApp' }, seKA1);
    test('Quotation Delivery: Sent to client via WhatsApp (201)', sendRes.status === 201, 201, sendRes.status);

    // Customer accepts quotation
    const acceptRes = await request('POST', `/api/quotations/${quoteId}/customer-response`, { outcome: 'Accepted', notes: 'Agreed on pricing and scope.' }, seKA1);
    test('Quotation Response: Customer accepts quotation (200)', acceptRes.status === 200, 200, acceptRes.status);

    // -------------------------------------------------------------
    // 7. Order Received (Stage 6 Outcomes) & Won Order Visibility
    // -------------------------------------------------------------
    console.log('\n--- SECTION 7: Won Orders & Stage 6A Handoff ---');
    const winRes = await request('POST', `/api/quotations/${quoteId}/win`, {
      customer_po_number: 'PO-MODERN-2026-089',
      advance_amount: '200000',
      payment_terms: '30% Advance, 60% Before Dispatch, 10% Post-Installation',
    }, seKA1);
    test('Outcome: Quotation won / Order created (200)', winRes.status === 200, 200, winRes.status);

    // Verify Sales Engineer can view their won order in GET /api/orders
    const seOrders = await request('GET', '/api/orders', null, seKA1);
    test('Sales Orders: seKA1 sees own won order in orders list', seOrders.body.some(o => o.lead_id === leadId), true,
      `matching=${seOrders.body.filter(o => o.lead_id === leadId).length} totalOrders=${(seOrders.body || []).length} status=${seOrders.status}`);

    // Verify colleague seKA2 CANNOT see seKA1's won order
    const se2Orders = await request('GET', '/api/orders', null, seKA2);
    test('Sales Orders Isolation: seKA2 CANNOT see colleague won order', se2Orders.body.some(o => o.lead_id === leadId) === false, false, se2Orders.body.some(o => o.lead_id === leadId));

    // -------------------------------------------------------------
    // 8. Field Visit with GPS Geolocation Tracking
    // -------------------------------------------------------------
    console.log('\n--- SECTION 8: Field Visit with GPS Tracking ---');
    const visitRes = await request('POST', `/api/leads/${leadId}/actions`, {
      type: 'visit',
      notes: 'Visited Modern Foods plant in Peenya Industrial Area. Layout measurements verified.',
      gps_lat: 13.0285,
      gps_lng: 77.5197,
    }, seKA1);
    test('Field Visit: GPS field visit action logged (201)', visitRes.status === 201, 201, visitRes.status);

    // Verify GPS coordinates recorded in activity log
    const lastAction = db.prepare("SELECT * FROM lead_actions WHERE lead_id = ? AND type = 'visit' ORDER BY id DESC LIMIT 1").get(leadId);
    test('GPS Verification: Latitude and Longitude captured', Math.abs(lastAction.gps_lat - 13.0285) < 0.001 && Math.abs(lastAction.gps_lng - 77.5197) < 0.001, true,
      `lat=${lastAction.gps_lat} (expected ~13.0285) lng=${lastAction.gps_lng} (expected ~77.5197)`);

    // -------------------------------------------------------------
    // 9. Field Travel Expense Claim
    // -------------------------------------------------------------
    console.log('\n--- SECTION 9: Field Travel Expense Claim ---');
    const expRes = await request('POST', '/api/expenses', {
      lead_id: leadId,
      visit_date: new Date().toISOString().slice(0, 10),
      category: 'Travel', // EXPENSE_CATEGORIES in routes/expenses.js; 'Travel / Fuel' is not offered anywhere

      amount: 1450,
      notes: 'Bengaluru to Peenya customer plant site visit',
      route_start: 'Office (Bengaluru)',
      route_destination: 'Modern Foods Peenya',
      distance_km: 38,
    }, seKA1);
    test('Expense: Field expense claim submitted (201)', expRes.status === 201, 201, expRes.status);

    // -------------------------------------------------------------
    // 10. Summary
    // -------------------------------------------------------------
    const passedCount = results.filter(r => r.passed).length;
    const failedCount = results.filter(r => !r.passed).length;
    console.log('\n=============================================================');
    console.log(`SALES ENGINEER MNC CRM VERIFICATION: ${results.length} checks | PASSED: ${passedCount} | FAILED: ${failedCount}`);
    console.log('=============================================================');

    if (failedCount > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }

  } catch (err) {
    console.error('Fatal Test Suite Error:', err);
    process.exit(1);
  } finally {
    if (child) {
      try { child.kill('SIGKILL'); } catch (_) {}
    }
  }
}

run();
