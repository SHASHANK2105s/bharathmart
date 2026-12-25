/* Technopac CRM — Smart Service Complaint Routing Verification Suite */
const tb = require('./_bootstrap');
tb.setup({ name: 'smart-service-complaint-routing', isolate: true, env: { LEAD_WEBHOOK_SECRET: 'test-service-webhook-secret' } });
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

const JWT_SECRET = tb.TEST_JWT_SECRET;

const db = require('../db');
const { branchForState, getServiceAssignmentRules } = require('../routes/settings');
const { findBestServiceEngineer, listEligibleServiceEngineers } = require('../services/service-assignment');
const serviceComplaintsRouter = require('../routes/service-complaints');
const serviceComplaintsWebhook = require('../routes/service-complaints-webhook');
const chatbotRouter = require('../routes/chatbot');
const settingsRouter = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createEngineer(name, email, state, cities = '', products = '', availability = 'Active', isActive = 1) {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_cities, assigned_products, availability_status, is_active, must_change_password, created_at)
    VALUES (?, ?, 'TEST_HASH', 'staff', 'service_engineer', 'state_wise', ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(name, email, state, branchForState(state), cities, products, availability, isActive, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role: 'staff', tier: 'service_engineer', access_scope: 'state_wise', state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role: 'staff', tier: 'service_engineer', state, token };
}

function createSalesRep(name, email, state = 'Karnataka') {
  const info = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,'TEST_HASH','staff','sales_engineer','self_leads_only',?,?,1,0,?)`).run(name,email,state,branchForState(state),Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state, token };
}

function createAdminUser(name = 'Super Admin', email = 'admin@technopac.in') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, availability_status, is_active, must_change_password, created_at)
    VALUES (?, ?, 'TEST_HASH', 'admin', 'super_admin', 'all_india', 'Karnataka', 'Karnataka', 'Active', 1, 0, ?)
  `).run(name, email, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role: 'admin', tier: 'super_admin', access_scope: 'all_india' }, JWT_SECRET);
  return { id, name, email, role: 'admin', tier: 'super_admin', token };
}

async function apiRequest(endpoint, method = 'GET', body = null, token = null, headersExtra = {}) {
  const headers = { 'Content-Type': 'application/json', ...headersExtra };
  if (token) headers['Cookie'] = `tp_token=${token}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(`${baseUrl}${endpoint}`, opts);
  let data;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, data };
}

async function runVerification() {
  console.log('Starting Technopac Smart Service Complaint Routing Verification...\n');

  // Setup Express server
  const app = express();
  app.use(express.json());
  app.use(cookieParser());

  // Webhooks and chatbot public routes (before requireAuth)
  app.use('/api/service-complaints/webhook', serviceComplaintsWebhook);
  app.use('/api/chatbot', chatbotRouter);

  // Authenticated routes
  app.use('/api/settings', settingsRouter);
  app.use('/api/service-complaints', serviceComplaintsRouter);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  try {
    const admin = createAdminUser();
    // 20 Dec 2026 (owner decision): the Service Manager assigns engineers by default. This suite keeps testing the matching
    // engine through the Super Admin option "assign automatically" (auto_assign_engineer), which is off in a new CRM.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?)").run(JSON.stringify({ auto_assign_engineer: true }), Date.now());
    // The suite runs on an empty isolated DB; add the known-customer fixture explicitly.
    db.prepare(`INSERT INTO leads (id,name,phone,email,company,state,city,branch,product,status,owner_id,created_at)
      VALUES ('ENQ-TEST-ALPHA','Alpha Spices','+919876543210','contact@alphaspices.in','Alpha Spices Pvt Ltd','Karnataka','Bangalore','Karnataka','Auto Pouch Packing Machine','new',?,?)`)
      .run(admin.id, Date.now());

    // 1. Chatbot Webhook Ingestion
    console.log('\n--- Scenario 1: Chatbot Webhook Ingestion ---');
    // Seed engineer for Karnataka
    const engBlr = createEngineer('Ravi Bangalore', 'ravi.blr@technopac.in', 'Karnataka', 'Bangalore, Mysore', 'Auto Pouch Packing Machine', 'Active');

    const webhookRes = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Alpha Spices',
      company: 'Alpha Spices Pvt Ltd',
      phone: '+919876543210',
      email: 'contact@alphaspices.in',
      state: 'Karnataka',
      city: 'Bangalore',
      product: 'Auto Pouch Packing Machine',
      machine_serial_number: 'APM-2026-001',
      complaint: 'Sealing temperature controller not holding setpoint',
      priority: 'high',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'Chatbot Webhook Ingestion returns 201 with ticket',
      201,
      webhookRes.status,
      webhookRes.status === 201 && webhookRes.data.id && webhookRes.data.id.startsWith('SC-')
    );
    record(
      'Chatbot ticket assigned to matching engineer',
      engBlr.id,
      webhookRes.data.owner_id,
      webhookRes.data.owner_id === engBlr.id && webhookRes.data.status === 'assigned'
    );
    record(
      'Chatbot ticket records company and serial number',
      'Alpha Spices Pvt Ltd / APM-2026-001',
      `${webhookRes.data.ticket?.company} / ${webhookRes.data.ticket?.machine_serial_number}`,
      webhookRes.data.ticket?.company === 'Alpha Spices Pvt Ltd' && webhookRes.data.ticket?.machine_serial_number === 'APM-2026-001'
    );

    // 2. Known Customer Deduplication & Lead Linking
    console.log('\n--- Scenario 2: Known Customer Deduplication & Lead Linking ---');
    // Ingest another ticket from the same customer phone '+919876543210' with omitted company & city
    const repeatRes = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Alpha Spices Repeat',
      phone: '+919876543210', // Same phone
      state: 'Karnataka',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Secondary pouch chute misaligned',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    const linkedTicket = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(repeatRes.data.id);
    record(
      'Known customer autofills company from existing lead record',
      'Alpha Spices Pvt Ltd',
      linkedTicket.company,
      linkedTicket.company === 'Alpha Spices Pvt Ltd'
    );
    record(
      'Known customer autofills city from existing lead record',
      'Bangalore',
      linkedTicket.city,
      linkedTicket.city === 'Bangalore'
    );

    // 3. City-Level Territory Match Preferred
    console.log('\n--- Scenario 3: City-Level Territory Match Preferred ---');
    // Ensure operating branches are active for Maharashtra and Gujarat
    db.prepare("INSERT OR IGNORE INTO branches (state, branch_name, is_active, created_at) VALUES ('Maharashtra', 'Maharashtra Branch', 1, ?)").run(Date.now());
    db.prepare("INSERT OR IGNORE INTO branches (state, branch_name, is_active, created_at) VALUES ('Gujarat', 'Gujarat Branch', 1, ?)").run(Date.now());

    // In Maharashtra: Engineer Pune covers Pune, Engineer Mumbai covers Mumbai
    const engPune = createEngineer('Suresh Pune', 'suresh.pune@technopac.in', 'Maharashtra', 'Pune, Satara', '', 'Active');
    const engMumbai = createEngineer('Amit Mumbai', 'amit.mumbai@technopac.in', 'Maharashtra', 'Mumbai, Thane', '', 'Active');

    const puneComplaint = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Pune Confectioneries',
      phone: '+919811122233',
      state: 'Maharashtra',
      city: 'Pune',
      complaint: 'Pouch jamming during cutting stage',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'City-level match assigns to Pune engineer over Mumbai engineer',
      engPune.id,
      puneComplaint.data.owner_id,
      puneComplaint.data.owner_id === engPune.id
    );

    // 4. State-Level Fallback When City Has No Dedicated Engineer
    console.log('\n--- Scenario 4: State-Level Fallback ---');
    // Customer in Nagpur (Maharashtra) where neither engineer specifically has 'Nagpur' in assigned_cities
    const nagpurComplaint = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Vidarbha Agro Oils',
      phone: '+919844455566',
      state: 'Maharashtra',
      city: 'Nagpur',
      complaint: 'Pump vibration excessive',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'State-level fallback assigns to available Maharashtra engineer when city has no match',
      true,
      [engPune.id, engMumbai.id].includes(nagpurComplaint.data.owner_id),
      [engPune.id, engMumbai.id].includes(nagpurComplaint.data.owner_id)
    );

    // 5. Machine / Product Qualification Filtering
    console.log('\n--- Scenario 5: Product Qualification Filtering ---');
    // In Gujarat: Engineer 1 is certified for 'Filling Machine', Engineer 2 is certified for 'Carton Sealer'
    const engFilling = createEngineer('Ketan Filling', 'ketan.filling@technopac.in', 'Gujarat', 'Ahmedabad', 'Filling Machine', 'Active');
    const engSealer = createEngineer('Jignesh Sealer', 'jignesh.sealer@technopac.in', 'Gujarat', 'Ahmedabad', 'Carton Sealer', 'Active');

    const fillingComplaint = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Gujarat Dairy Ltd',
      phone: '+919711223344',
      state: 'Gujarat',
      city: 'Ahmedabad',
      product: 'Filling Machine',
      complaint: 'Liquid nozzle dripping after filling stroke',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'Product qualification assigns Filling Machine ticket to certified Filling engineer',
      engFilling.id,
      fillingComplaint.data.owner_id,
      fillingComplaint.data.owner_id === engFilling.id
    );

    // 6. Availability Enforcement (Excludes On Break / Not Checked In)
    console.log('\n--- Scenario 6: Availability Enforcement ---');
    // In Tamil Nadu:
    // Engineer 1 is 'On Break'
    // Engineer 2 is 'Active'
    const engBreak = createEngineer('Karthik Break', 'karthik.break@technopac.in', 'Tamil Nadu', 'Chennai', '', 'On Break');
    const engActive = createEngineer('Mani Active', 'mani.active@technopac.in', 'Tamil Nadu', 'Chennai', '', 'Active');

    const chennaiComplaint = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Madras Spices',
      phone: '+919611223344',
      state: 'Tamil Nadu',
      city: 'Chennai',
      complaint: 'Auger filler calibration off by 10g',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'Strict availability filter excludes engineer On Break and assigns to Active engineer',
      engActive.id,
      chennaiComplaint.data.owner_id,
      chennaiComplaint.data.owner_id === engActive.id
    );

    // 7. Workload-Based Selection Method (Lowest Open Complaints)
    console.log('\n--- Scenario 7: Workload-Based Selection ---');
    // In Telangana: Eng A has 2 open complaints, Eng B has 0 open complaints
    const engTelA = createEngineer('Venkat Heavy', 'venkat.heavy@technopac.in', 'Telangana', 'Hyderabad', '', 'Active');
    const engTelB = createEngineer('Srinivas Light', 'srinivas.light@technopac.in', 'Telangana', 'Hyderabad', '', 'Active');

    // Give Eng A two open complaints
    const dummyId1 = db.nextSequentialId('service_complaints', 'SC-');
    db.prepare(`INSERT INTO service_complaints (id, name, state, complaint, status, owner_id, logged_by, created_at)
      VALUES (?, 'Dummy 1', 'Telangana', 'Issue 1', 'assigned', ?, ?, ?)`).run(dummyId1, engTelA.id, admin.id, Date.now());
    const dummyId2 = db.nextSequentialId('service_complaints', 'SC-');
    db.prepare(`INSERT INTO service_complaints (id, name, state, complaint, status, owner_id, logged_by, created_at)
      VALUES (?, 'Dummy 2', 'Telangana', 'Issue 2', 'assigned', ?, ?, ?)`).run(dummyId2, engTelA.id, admin.id, Date.now());

    // Make sure rules are set to workload
    db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('service_assignment_rules', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify({ method: 'workload', fallback_manager_id: admin.id, allow_cross_city_fallback: true }), admin.id, Date.now());

    const hydComplaint = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Hyderabad Foods',
      phone: '+919511223344',
      state: 'Telangana',
      city: 'Hyderabad',
      complaint: 'Heater thermocouple loose',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'Workload mode picks engineer with lowest open service complaints count',
      engTelB.id,
      hydComplaint.data.owner_id,
      hydComplaint.data.owner_id === engTelB.id
    );

    // 8. Round-Robin Selection Method
    console.log('\n--- Scenario 8: Round-Robin Selection ---');
    // Change setting to round_robin
    await apiRequest('/api/settings/service-assignment', 'PATCH', {
      method: 'round_robin',
    }, admin.token);

    // Set last_assigned_at: Eng B was just assigned now; Eng A was assigned 2 hours ago
    db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(Date.now() - 7200000, engTelA.id);
    db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(Date.now(), engTelB.id);

    const hydComplaint2 = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Telangana Seeds',
      phone: '+919511223355',
      state: 'Telangana',
      city: 'Hyderabad',
      complaint: 'Bag former collar scratched',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'Round-Robin mode picks engineer who has waited longest (oldest last_assigned_at)',
      engTelA.id,
      hydComplaint2.data.owner_id,
      hydComplaint2.data.owner_id === engTelA.id
    );

    // 9. No-Match Fallback (Unassigned + Explicit Reason + Alert)
    console.log('\n--- Scenario 9: No-Match Fallback & Unassigned Alert ---');
    // Test a state with no engineers at all (e.g. Kerala or West Bengal)
    // First, verify Kerala is a branch state or add it if needed
    const kBranch = db.prepare('SELECT state FROM branches WHERE state = ?').get('Kerala');
    if (!kBranch) {
      db.prepare("INSERT INTO branches (state, branch_name, is_active, created_at) VALUES ('Kerala', 'Kerala Branch', 1, ?)").run(Date.now());
    }

    const unassignedRes = await apiRequest('/api/service-complaints/webhook', 'POST', {
      name: 'Cochin Spices Ltd',
      phone: '+919411223344',
      state: 'Kerala',
      city: 'Kochi',
      complaint: 'Conveyor drive belt snapped',
    }, null, { 'X-Webhook-Secret': 'test-service-webhook-secret' });

    record(
      'No-match complaint is kept safe as new / unassigned (never assigned to unrelated person)',
      null,
      unassignedRes.data.owner_id,
      unassignedRes.data.owner_id === null && unassignedRes.data.status === 'new'
    );
    record(
      'No-match complaint records explicit failure reason',
      true,
      !!unassignedRes.data.assignment_failure_reason,
      unassignedRes.data.assignment_failure_reason && unassignedRes.data.assignment_failure_reason.includes('Kerala')
    );

    // Check notification in database for fallback manager (Super Admin)
    const notif = db.prepare("SELECT * FROM notifications WHERE type = 'service_complaint_unassigned' AND user_id = ?").get(admin.id);
    record(
      'Fallback manager receives actionable unassigned notification alert',
      true,
      !!notif,
      !!notif && notif.title.includes('Unassigned')
    );

    // 10. Manual CRM Staff Entry Uses Same Smart Assignment Pipeline
    console.log('\n--- Scenario 10: Manual CRM Staff Entry ---');
    const manualRes = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Mysore Packaging Hub',
      phone: '+919311223344',
      state: 'Karnataka',
      city: 'Mysore',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Film tracking sensor misalignment reported via call',
    }, admin.token);

    record(
      'Manual CRM entry uses smart routing engine and assigns to city engineer',
      engBlr.id,
      manualRes.data.owner_id,
      manualRes.data.owner_id === engBlr.id && manualRes.data.status === 'assigned'
    );

    // 11. Idempotency Key Prevents Duplicate Tickets
    console.log('\n--- Scenario 11: Idempotency Deduplication ---');
    const idemKey = `IDEM_TEST_${Date.now()}`;
    const idempotencyPayload = {
      name: 'Idempotent Corp',
      phone: '+919211223344',
      state: 'Karnataka',
      city: 'Bangalore',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Encoder wire damaged',
      idempotency_key: idemKey,
    };
    const idemHeaders = { 'X-Webhook-Secret': 'test-service-webhook-secret' };
    const [firstCall, retryCall] = await Promise.all([
      apiRequest('/api/service-complaints/webhook', 'POST', idempotencyPayload, null, idemHeaders),
      apiRequest('/api/service-complaints/webhook', 'POST', idempotencyPayload, null, idemHeaders),
    ]);
    const keyedRows = db.prepare('SELECT COUNT(*) AS n FROM service_complaints WHERE idempotency_key = ?').get(idemKey).n;

    const retryStatuses = [firstCall.status, retryCall.status].sort();
    record(
      'Concurrent submissions yield one create and one idempotent retry for the same ticket',
      '200 + 201; same ID',
      `${retryStatuses.join(' + ')}; ${firstCall.data.id} / ${retryCall.data.id}`,
      retryStatuses[0] === 200 && retryStatuses[1] === 201 && firstCall.data.id === retryCall.data.id
        && (firstCall.data.idempotent || retryCall.data.idempotent)
    );
    record('Concurrent retry creates only one ticket', 1, keyedRows, keyedRows === 1);
    const replayByDifferentActor = await apiRequest('/api/service-complaints', 'POST', {
      ...idempotencyPayload, idempotency_key: idemKey,
    }, admin.token);
    record('Idempotency key replay by a different actor reveals no ticket', 409,
      replayByDifferentActor.status, replayByDifferentActor.status === 409 && !replayByDifferentActor.data.id);

    // 12. Public Customer Chatbot Self-Service API
    console.log('\n--- Scenario 12: Customer Chatbot Self-Service API ---');
    const cbotLookup = await apiRequest('/api/chatbot/customer-lookup?phone=+919876543210', 'GET');
    // 20 Dec 2026, rule conflict: this used to expect the name of a known customer from a public address with no login.
    // Owner's P0 2 (no unauthenticated customer information) forbids that; full evidence: test/public-privacy-verification.js.
    const cbotUnknown = await apiRequest('/api/chatbot/customer-lookup?phone=+919000000001', 'GET');
    record(
      'Public phone lookup gives nothing away: same answer for a known and an unknown number',
      'identical, no customer',
      JSON.stringify(cbotLookup.data),
      cbotLookup.status === 200 && !cbotLookup.data.customer && !/Alpha/.test(JSON.stringify(cbotLookup.data)) && JSON.stringify(cbotLookup.data) === JSON.stringify(cbotUnknown.data)
    );

    const cbotTicketRes = await apiRequest('/api/chatbot/service-ticket', 'POST', {
      name: 'Alpha Spices',
      phone: '+919876543210',
      state: 'Karnataka',
      city: 'Bangalore',
      product: 'Auto Pouch Packing Machine',
      complaint: 'Nitrogen flushing valve not opening',
    });
    record(
      'Public chatbot ticket endpoint creates ticket without requiring credentials',
      201,
      cbotTicketRes.status,
      cbotTicketRes.status === 201 && cbotTicketRes.data.ticket_id && cbotTicketRes.data.ticket_id.startsWith('SC-')
    );

    // 13. Super Admin Settings API
    console.log('\n--- Scenario 13: Super Admin Settings API ---');
    const settingsUpdateRes = await apiRequest('/api/settings/service-assignment', 'PATCH', {
      method: 'workload',
      fallback_manager_id: admin.id,
      allow_cross_city_fallback: true,
    }, admin.token);

    record(
      'Super Admin can update service assignment rules',
      'workload',
      settingsUpdateRes.data.method,
      settingsUpdateRes.status === 200 && settingsUpdateRes.data.method === 'workload'
    );

    // 14. Manual Reassignment API Clears Failure Reason & Updates Lead
    console.log('\n--- Scenario 14: Manual Reassignment API ---');
    const reassignRes = await apiRequest(`/api/service-complaints/${unassignedRes.data.id}/reassign`, 'PATCH', {
      owner_id: engBlr.id,
    }, admin.token);

    record(
      'Manual reassignment succeeds and clears assignment_failure_reason',
      null,
      reassignRes.data.assignment_failure_reason,
      reassignRes.status === 200 && reassignRes.data.owner_id === engBlr.id && reassignRes.data.assignment_failure_reason === null
    );

    // 15. Customer / machine ownership integrity
    console.log('\n--- Scenario 15: Customer and Machine Link Integrity ---');
    const salesRep = createSalesRep('Test Sales Rep', `se.link.${Date.now()}@technopac.test`);
    const linkNow = Date.now();
    db.prepare(`INSERT INTO leads (id,name,state,branch,status,owner_id,created_at) VALUES
      ('ENQ-SVC-LINK-A','Customer A','Karnataka','Karnataka','new',?,?),
      ('ENQ-SVC-LINK-B','Customer B','Karnataka','Karnataka','new',?,?),
      ('ENQ-SVC-LINK-PEER','Peer Customer','Karnataka','Karnataka','new',?,?)`)
      .run(salesRep.id,linkNow,salesRep.id,linkNow,admin.id,linkNow);
    db.prepare(`INSERT INTO machines (id,model_name,customer_lead_id,created_at,updated_at) VALUES
      ('MCH-SVC-LINK-A','Machine A','ENQ-SVC-LINK-A',?,?),
      ('MCH-SVC-LINK-B','Machine B','ENQ-SVC-LINK-B',?,?)`).run(linkNow,linkNow,linkNow,linkNow);
    const complaintCountBeforeLinks = db.prepare('SELECT COUNT(*) AS n FROM service_complaints').get().n;
    const mismatchLink = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Customer A', state: 'Karnataka', complaint: 'Wrong machine link',
      lead_id: 'ENQ-SVC-LINK-A', machine_id: 'MCH-SVC-LINK-B',
    }, salesRep.token);
    record('Complaint rejects a machine owned by a different linked customer', 400, mismatchLink.status, mismatchLink.status === 400);
    const missingMachine = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Customer A', state: 'Karnataka', complaint: 'Missing machine', lead_id: 'ENQ-SVC-LINK-A', machine_id: 'MCH-MISSING',
    }, salesRep.token);
    record('Unknown machine reference returns 404 instead of a database error', 404, missingMachine.status, missingMachine.status === 404);
    const outsideLead = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Peer Customer', state: 'Karnataka', complaint: 'Out-of-scope customer', lead_id: 'ENQ-SVC-LINK-PEER',
    }, salesRep.token);
    record('Sales Engineer cannot attach a complaint to another owner’s customer', 403, outsideLead.status, outsideLead.status === 403);
    const validLink = await apiRequest('/api/service-complaints', 'POST', {
      name: 'Customer A', state: 'Karnataka', complaint: 'Valid machine link',
      lead_id: 'ENQ-SVC-LINK-A', machine_id: 'MCH-SVC-LINK-A',
    }, salesRep.token);
    const savedLink = db.prepare('SELECT lead_id,machine_id FROM service_complaints WHERE id=?').get(validLink.data.id);
    record('Authorized matching customer and machine links persist together', 'ENQ-SVC-LINK-A / MCH-SVC-LINK-A',
      `${savedLink?.lead_id} / ${savedLink?.machine_id}`, validLink.status === 201 && savedLink?.lead_id === 'ENQ-SVC-LINK-A' && savedLink?.machine_id === 'MCH-SVC-LINK-A');
    record('Rejected customer/machine associations create no complaint rows', complaintCountBeforeLinks + 1,
      db.prepare('SELECT COUNT(*) AS n FROM service_complaints').get().n,
      db.prepare('SELECT COUNT(*) AS n FROM service_complaints').get().n === complaintCountBeforeLinks + 1);

    console.log('\n======================================================');
    const passedCount = results.filter((r) => r.pass).length;
    const totalCount = results.length;
    console.log(`Summary: ${passedCount} / ${totalCount} tests PASSED`);
    console.log('======================================================\n');

    return { total: totalCount, passed: passedCount, failed: totalCount - passedCount };
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
  }
}

if (require.main === module) {
  runVerification()
    .then(({ passed, total }) => {
      process.exit(passed === total ? 0 : 1);
    })
    .catch((err) => {
      console.error('Test run failed with error:', err);
      process.exit(1);
    });
}

module.exports = runVerification;
