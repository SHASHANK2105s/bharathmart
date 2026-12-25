const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');

// harness: isolate:true gives this run its own root under %TEMP% (the shared %TEMP% marker clashed: EEXIST).
// was: const testDbPath = path.join(require('os').tmpdir(), `technopac-e2e-test-...db`); process.env.TEST_DB_PATH = testDbPath;
const tb = require('./_bootstrap');
tb.setup({ name: 'e2e-complete-lifecycle', isolate: true });
const testDbPath = process.env.TEST_DB_PATH;
process.env.JWT_SECRET = 'test-e2e-production-secret';
process.env.PORT = '0';

// Initialize DB
const db = require('../db');
const notifsModule = require('../routes/notifications');
const leadsModule = require('../routes/leads');
const amcModule = require('../routes/amc');
const tasksModule = require('../routes/tasks');
const quotationsModule = require('../routes/quotations');
const feedbackModule = require('../routes/feedback');
const ordersModule = require('../routes/orders');
const accountsModule = require('../routes/accounts');

// Setup express app
const express = require('express');
const cookieParser = require('cookie-parser');
const app = express();
app.use(express.json());
app.use(cookieParser());

// Mount routers exactly as in server.js
app.use('/api/auth', require('../routes/auth'));
app.use('/api/leads/webhook', require('../routes/webhook'));
app.use('/api/service-complaints/webhook', require('../routes/service-complaints-webhook'));

const { requireAuth, requirePasswordChanged } = require('../middleware/auth');
app.use('/api', requireAuth, requirePasswordChanged);
app.use('/api/leads/:leadId/actions', require('../routes/actions'));
app.use('/api/leads/import', require('../routes/import'));
app.use('/api/leads', leadsModule);
app.use('/api/tasks', tasksModule);
app.use('/api/quotations', quotationsModule);
app.use('/api/orders', ordersModule);
app.use('/api/amc', amcModule);
app.use('/api/service-complaints', require('../routes/service-complaints'));
app.use('/api/reports', require('../routes/reports'));
app.use('/api/notifications', notifsModule);
app.use('/api/feedback', feedbackModule);
app.use('/api/dealers', require('../routes/dealers'));
app.use('/api/rewards', require('../routes/rewards'));
app.use('/api/spares', require('../routes/spares'));
app.use('/api/marketing', require('../routes/marketing'));
app.use('/api/attendance', require('../routes/attendance'));
app.use('/api/portal', require('../routes/portal'));
app.use('/api/settings', require('../routes/settings'));
app.use('/api/admin', require('../routes/admin'));
app.use('/api/state-panel', require('../routes/state-panel'));
app.use('/api/accounts', accountsModule);
app.use('/api/export', require('../routes/export'));

let server;
let baseUrl;

function authCookie(user) {
  const token = jwt.sign(
    { id: user.id, name: user.name, role: user.role, tier: user.tier, access_scope: user.access_scope, state: user.state, branch: user.branch },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  return `tp_token=${token}`;
}

async function request(method, pathUrl, body = null, user = null) {
  const url = new URL(pathUrl, baseUrl);
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (user) headers['Cookie'] = authCookie(user);

  const res = await fetch(url.href, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  });

  let resBody = null;
  const text = await res.text();
  try { resBody = JSON.parse(text); } catch (e) { resBody = text; }
  return { status: res.status, body: resBody };
}

let passed = 0;
let failed = 0;

function assert(description, condition, expected, actual) {
  if (condition) {
    console.log(`PASS: ${description}`);
    passed++;
  } else {
    console.error(`FAIL: ${description} | Expected: ${expected} | Actual: ${actual}`);
    failed++;
  }
}

async function run() {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  try {
    console.log('\n=== STEP 1: DATABASE INTEGRITY & CLEAN INITIALIZATION ===');

    // Check foreign keys
    const fkErrors = db.prepare('PRAGMA foreign_key_check').all();
    assert('1.1 Clean DB initialization with 0 foreign key violations', fkErrors.length === 0, 0, fkErrors.length);

    // Verify key tables exist
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
    const expectedTables = [
      'users', 'leads', 'assignment_history', 'technical_data', 'technical_data_files',
      'lead_actions', 'lead_activity_events', 'tasks', 'quotations', 'quotation_files',
      'orders', 'order_approval_stages', 'order_payments', 'amc', 'service_visits',
      'service_complaints', 'notifications', 'dealers', 'marketing_campaigns',
      'reward_points', 'spare_parts', 'attendance', 'feedback_requests', 'branches', 'app_settings'
    ];
    const missingTables = expectedTables.filter(t => !tables.includes(t));
    assert('1.2 All 25 core CRM domain tables initialized in fresh database', missingTables.length === 0, [], missingTables);

    console.log('\n=== STEP 2: USER PROVISIONING ACROSS ALL 10 ROLE TIERS ===');

    const now = Date.now();
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, manager_id, assigned_products, is_active, must_change_password, created_at)
      VALUES (?, ?, 'hash', ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `);

    const superAdmin = { id: insertUser.run('Super Admin', 'admin@tp.com', 'admin', 'super_admin', 'all_india', null, null, null, null, now).lastInsertRowid, name: 'Super Admin', role: 'admin', tier: 'super_admin', access_scope: 'all_india' };
    const stateHeadKA = { id: insertUser.run('Karnataka State Head', 'sh_ka@tp.com', 'staff', 'state_head', 'state_wise', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Karnataka State Head', role: 'staff', tier: 'state_head', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' };
    const salesMgrKA = { id: insertUser.run('Sales Manager KA', 'sm_ka@tp.com', 'staff', 'sales_manager', 'branch_wise', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Sales Manager KA', role: 'staff', tier: 'sales_manager', access_scope: 'branch_wise', state: 'Karnataka', branch: 'Karnataka' };
    const salesRepKA = { id: insertUser.run('Sales Rep KA', 'rep_ka@tp.com', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', salesMgrKA.id, 'Auto Pouch Packing Machine', now).lastInsertRowid, name: 'Sales Rep KA', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Karnataka' };
    const serviceEngKA = { id: insertUser.run('Service Engg KA', 'se_ka@tp.com', 'staff', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', null, 'Auto Pouch Packing Machine', now).lastInsertRowid, name: 'Service Engg KA', role: 'staff', tier: 'service_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Karnataka' };
    const productionUser = { id: insertUser.run('Production Lead', 'prod@tp.com', 'staff', 'production', 'all_india', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Production Lead', role: 'staff', tier: 'production', access_scope: 'all_india' };
    const accountsUser = { id: insertUser.run('Accounts Lead', 'acc@tp.com', 'staff', 'accounts', 'all_india', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Accounts Lead', role: 'staff', tier: 'accounts', access_scope: 'all_india' };
    const supportUser = { id: insertUser.run('Support Lead', 'sup@tp.com', 'staff', 'support', 'all_india', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Support Lead', role: 'staff', tier: 'support', access_scope: 'all_india' };
    const marketerUser = { id: insertUser.run('Sub Marketer', 'mkt@tp.com', 'staff', 'sub_marketer', 'all_india', 'Karnataka', 'Karnataka', null, null, now).lastInsertRowid, name: 'Sub Marketer', role: 'staff', tier: 'sub_marketer', access_scope: 'all_india' };

    assert('2.1 Users created across all tiers without constraint violations', !!salesRepKA.id && !!serviceEngKA.id, true, true);
    // 21 Dec 2026 (historical failure investigated): since the owner-approved 10 Dec rule an enquiry goes only to a Sales
    // Engineer with VERIFIED coverage of its state and city, and since 11 Dec field staff must be checked in before they
    // change anything. This older fixture predates both, so assignment returned 400 and every later step failed in a
    // chain. The rep gets the same verified coverage and check-in every current suite gives its engineers.
    require('../services/sales-engineer-coverage').validateAndSave(salesRepKA.id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
    tb.checkInToday(db, [salesRepKA.id, serviceEngKA.id]);

    console.log('\n=== STEP 3: FULL UNBROKEN END-TO-END BUSINESS LIFECYCLE ===');

    // 3.1 Lead Ingestion & Category-aware Assignment
    console.log('--- 3.1 Lead Ingestion ---');
    const leadPayload = {
      name: 'Universal Packaging Foods Ltd',
      company: 'Universal Foods Pvt Ltd',
      phone: '9845099887',
      email: 'purchase@universalfoods.in',
      source: 'Website / Forms',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Bangalore',
      notes: 'Requires 2x Auto Pouch lines for 250g spice packaging.',
    };

    const leadRes = await request('POST', '/api/leads', leadPayload, superAdmin);
    assert('3.1.1 Lead captured successfully (201)', leadRes.status === 201, 201, leadRes.status);
    const leadId = leadRes.body.id;
    assert('3.1.2 Lead ID formatted as ENQ-xxxx', leadId.startsWith('ENQ-'), true, leadId);

    // Auto-assign lead to least-loaded specialist in Karnataka for Auto Pouch
    const assignRes = await request('POST', `/api/leads/${leadId}/assign`, {}, superAdmin);
    assert('3.1.3 Auto-assignment succeeds (200)', assignRes.status === 200, 200, assignRes.status);
    const assignedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    assert('3.1.4 Lead assigned to category specialist Sales Rep KA', assignedLead.owner_id === salesRepKA.id, salesRepKA.id, assignedLead.owner_id);
    assert('3.1.5 Assignment history recorded in audit trail', db.prepare('SELECT COUNT(*) as c FROM assignment_history WHERE lead_id = ?').get(leadId).c >= 1, true, true);

    // 3.2 Employee Action & Call Disposition
    console.log('--- 3.2 Employee Action & Disposition ---');
    const dispRes = await request('PATCH', `/api/leads/${leadId}/disposition`, {
      disposition: 'quotation_requested',
      remarks: 'Spoke with Purchase Director Mr. Sharma. Confirmed requirement for 2 packing lines.',
    }, salesRepKA);
    assert('3.2.1 Connected call disposition logged (200)', dispRes.status === 200, 200, dispRes.status);
    const contactedLead = db.prepare('SELECT status FROM leads WHERE id = ?').get(leadId);
    assert('3.2.2 Lead status automatically transitioned to contacted', contactedLead.status === 'contacted', 'contacted', contactedLead.status);

    // 3.3 Follow-up Scheduling
    console.log('--- 3.3 Follow-up Task ---');
    const taskRes = await request('POST', '/api/tasks', {
      lead_id: leadId,
      type: 'Follow-up Call',
      due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      notes: 'Follow-up regarding plant layout drawing and power utility specs.',
    }, salesRepKA);
    assert('3.3.1 Follow-up task scheduled (201)', taskRes.status === 201, 201, taskRes.status);
    const taskId = taskRes.body.id;

    // 3.4 Technical Data Collection (Stage 5A)
    console.log('--- 3.4 Technical Data Collection (5A) ---');
    const techDataRes = await request('POST', `/api/leads/${leadId}/technical-data`, {
      requirement_form: '2x High Speed Form-Fill-Seal lines for ground spices',
      technical_input: 'Film width 420mm, Nitrogen flushing required, 40 pouches/min',
      plant_layout_note: 'Dedicated packing bay 20x40 ft with 12 ft ceiling clearance',
      utility_requirement: '415V 3-Phase 50Hz, Compressed Air 6 Bar 15 CFM',
      product_sample_details: 'Chilli and Turmeric powder samples dispatched for seal testing',
      capacity_requirement: '1200 kg/hr throughput across two lines',
      budget_timeline: 'Budget ₹12 Lakhs; Delivery required within 45 days',
      application_study: 'Spice powder aerated flow study completed. Dual auger doser recommended.',
    }, salesRepKA);
    assert('3.4.1 Technical data saved successfully (201)', techDataRes.status === 201, 201, techDataRes.status);
    const techRow = db.prepare('SELECT * FROM technical_data WHERE lead_id = ?').get(leadId);
    assert('3.4.2 Technical data stored in database', !!techRow && techRow.capacity_requirement.includes('1200 kg/hr'), true, !!techRow);

    // 3.5 Quotation Creation, Approval & Sending
    console.log('--- 3.5 Quotations Workflow ---');
    // D-B (P17): 3.5 tests the manual submit-for-approval flow, not hand-typed items, so the item is put on
    // the price list at the same price (totals unchanged). Hand-typed approval: hand-typed-approval-verification.js.
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('E2E-APPM-2', 'Auto Pouch Packing Machine Lines (2 Units)', 1200000, Date.now());
    const quoteRes = await request('POST', '/api/quotations', {
      lead_id: leadId,
      item: 'Auto Pouch Packing Machine Lines (2 Units)',
      amount: '1200000',
      sent_via: 'WhatsApp',
      valid_till: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    }, salesRepKA);
    assert('3.5.1 Quotation created in draft status (201)', quoteRes.status === 201, 201, quoteRes.status);
    const quoteId = quoteRes.body.id;

    const subAppRes = await request('POST', `/api/quotations/${quoteId}/submit-approval`, {}, salesRepKA);
    assert('3.5.2 Quotation submitted for approval (200)', subAppRes.status === 200, 200, subAppRes.status);

    const appRes = await request('PATCH', `/api/quotations/${quoteId}/approval`, {
      status: 'approved',
    }, stateHeadKA);
    assert('3.5.3 State Head approves quotation (200)', appRes.status === 200, 200, appRes.status);

    const sendRes = await request('POST', `/api/quotations/${quoteId}/send`, { channel: 'WhatsApp' }, salesRepKA);
    assert('3.5.4 Quotation sent via WhatsApp (201)', sendRes.status === 201, 201, sendRes.status);

    // Customer accepts quotation
    const custRespRes = await request('POST', `/api/quotations/${quoteId}/customer-response`, {
      outcome: 'Accepted',
      notes: 'Customer accepted final price ₹12,00,000 and issued Purchase Order PO-9912.',
    }, salesRepKA);
    assert('3.5.5 Customer response recorded as Accepted (200)', custRespRes.status === 200, 200, custRespRes.status);

    // 3.6 Win Quotation -> Auto-create Order
    console.log('--- 3.6 Win Quotation & Order Generation ---');
    const winRes = await request('POST', `/api/quotations/${quoteId}/win`, {}, salesRepKA);
    assert('3.6.1 Quotation marked won (200)', winRes.status === 200, 200, winRes.status);
    const orderId = winRes.body.order_id;
    assert('3.6.2 Order created automatically with ORD- prefix', orderId && orderId.startsWith('ORD-'), true, orderId);

    const wonLead = db.prepare('SELECT status FROM leads WHERE id = ?').get(leadId);
    assert('3.6.3 Lead automatically transitioned to won', wonLead.status === 'won', 'won', wonLead.status);

    // 3.7 Order Technical Approvals & Engineering Freeze (Stage 6A)
    console.log('--- 3.7 Order Technical Approvals & Engineering Freeze ---');
    // Super Admin audit S1 (doc 6.2, 2.4): order confirmation is a commercial check by the regional head, not Production.
    // was: const confirmRes = await request('POST', `/api/orders/${orderId}/confirm`, {}, salesMgrKA);
    require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
    const confirmRes = await request('POST', `/api/orders/${orderId}/confirm`, {}, stateHeadKA);
    assert('3.7.1 Order confirmed by management (200)', confirmRes.status === 200, 200, confirmRes.status);

    // Technical approval stages checklist
    const approvalStages = [
      'technical_questionnaire', 'layout_approval', 'drawing_approval',
      'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze'
    ];
    for (const stage of approvalStages) {
      const res = await request('PATCH', `/api/orders/${orderId}/approvals/${stage}`, {
        status: 'approved',
        notes: `Stage ${stage} reviewed and signed off for production fabrication.`
      }, productionUser);
      assert(`3.7.2 Approval stage ${stage} approved (200)`, res.status === 200, 200, res.status);
    }

    // D-E (P17): production needs an advance verified by Accounts. Refused first (negative), then the
    // suite's own advance (Tranche 1, unchanged) is recorded by Accounts here instead of after installation.
    const prodNoAdvance = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, productionUser);
    assert('D-E: production refused before Accounts has verified the advance (409)', prodNoAdvance.status === 409 && prodNoAdvance.body && prodNoAdvance.body.code === 'AWAITING_VERIFIED_ADVANCE', 409, prodNoAdvance.status);
    // Set payment terms
    await request('PATCH', `/api/accounts/orders/${orderId}/payment-terms`, {
      payment_terms: '40% advance, 40% before dispatch, 20% on commissioning',
    }, accountsUser);

    // P18 (D2, payable includes GST): the 40/40/20% tranches are of the GST-inclusive payable Rs 14,16,000
    // (Rs 12,00,000 + 18% GST), not of the pre-GST Rs 12,00,000. Assertions unchanged.
    // Tranche 1: Advance ₹5,66,400 (was ₹4,80,000 = 40% of the pre-GST amount)
    const pay1 = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      // amount: '480000',
      amount: '566400',
      type: 'advance',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-HDFC-001',
      notes: '40% advance payment against PO.',
      idempotency_key: 'PAY-ADV-001'
    }, accountsUser);
    assert('3.12.1 Advance payment recorded in ledger (201)', pay1.status === 201, 201, pay1.status);
    // 3.8 Production & Dispatch
    console.log('--- 3.8 Production & Dispatch ---');
    // 5 Dec 2026 (owner): Accounts gives the financial clearance (payment side only) before Production can start.
    const prodNoClearance = await request('PATCH', `/api/orders/${orderId}`, { stage: 'Production & Dispatch' }, productionUser);
    assert('3.8.0a Production refused before the financial clearance (409)', prodNoClearance.status === 409, 409, prodNoClearance.status);
    const clearanceRes = await request('POST', `/api/orders/${orderId}/financial-clearance`, { note: 'Advance verified' }, accountsUser);
    assert('3.8.0b Accounts gives the financial clearance (200)', clearanceRes.status === 200, 200, clearanceRes.status);
    const prodStageRes = await request('PATCH', `/api/orders/${orderId}`, {
      stage: 'Production & Dispatch',
    }, productionUser);
    assert('3.8.1 Order advanced to Production & Dispatch stage (200)', prodStageRes.status === 200, 200, prodStageRes.status);

    const dispatchRes = await request('PATCH', `/api/orders/${orderId}/dispatch`, {
      dispatch_carrier: 'VRL Logistics Express',
      dispatch_reference: 'VRL-BLR-88910',
      dispatch_date: new Date().toISOString().slice(0, 10),
      dispatch_notes: '2 crated packing machines loaded with handling sensors.'
    }, productionUser);
    assert('3.8.2 Order dispatched (200)', dispatchRes.status === 200, 200, dispatchRes.status);

    const instStageRes = await request('PATCH', `/api/orders/${orderId}`, {
      stage: 'Installation',
    }, productionUser);
    assert('3.8.3 Order advanced to Installation stage (200)', instStageRes.status === 200, 200, instStageRes.status);

    // 3.9 Installation Workflow
    console.log('--- 3.9 Installation Workflow ---');
    const assignEngRes = await request('POST', `/api/orders/${orderId}/installation/assign`, {
      engineer_id: serviceEngKA.id,
    }, stateHeadKA);
    assert('3.9.1 Installation engineer assigned (200)', assignEngRes.status === 200, 200, assignEngRes.status);

    const schedInstRes = await request('POST', `/api/orders/${orderId}/installation`, {
      installation_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    }, serviceEngKA);
    assert('3.9.2 Installation scheduled (200)', schedInstRes.status === 200, 200, schedInstRes.status);

    // On-site check-in with GPS snapshot
    const startInstRes = await request('POST', `/api/orders/${orderId}/installation/start`, {
      gps_lat: 12.9716,
      gps_lng: 77.5946,
    }, serviceEngKA);
    assert('3.9.3 Engineer check-in with one-time GPS snapshot (200)', startInstRes.status === 200, 200, startInstRes.status);

    // Customer sign-off & completion
    const signoffRes = await request('POST', `/api/orders/${orderId}/installation/sign-off`, {
      customer_name: 'Dr. Ramesh Sharma (VP Operations)',
      signoff_notes: 'Erection, commissioning, calibration, and 1000-pouch test batch completed with zero leakage.'
    }, serviceEngKA);
    assert('3.9.4 Customer sign-off recorded (200)', signoffRes.status === 200, 200, signoffRes.status);

    const compInstRes = await request('POST', `/api/orders/${orderId}/installation/complete`, {
      installation_notes: 'All handover documentation provided. Line handed over to production supervisor.'
    }, serviceEngKA);
    assert('3.9.5 Installation completed (200)', compInstRes.status === 200, 200, compInstRes.status);
    const orderAfterInst = db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId);
    assert('3.9.6 Order transitioned to After Sales Service stage', orderAfterInst.stage === 'After Sales Service', 'After Sales Service', orderAfterInst.stage);

    // 3.10 Service Complaint Resolution
    console.log('--- 3.10 Service Complaint Lifecycle ---');
    const compRes = await request('POST', '/api/service-complaints', {
      name: 'Universal Packaging Foods Ltd',
      phone: '9845099887',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      complaint: 'Sealing temperature controller fluctuation on Line 2 during humid shift.',
      priority: 'high',
      lead_id: leadId,
    }, supportUser);
    assert('3.10.1 Service complaint ticket created (201)', compRes.status === 201, 201, compRes.status);
    const complaintId = compRes.body.id;
    // 4 Dec 2026 (spec 2.8): coordinator tickets wait for the Service Manager; assign the engineer explicitly.
    const svcAssignRes = await request('PATCH', `/api/service-complaints/${complaintId}/reassign`, { owner_id: serviceEngKA.id, reason: 'Nearest engineer' }, superAdmin);
    assert('3.10.1b Service Manager / Super Admin assigns the engineer (200)', svcAssignRes.status === 200, 200, svcAssignRes.status);

    const schedVisitRes = await request('POST', `/api/service-complaints/${complaintId}/visit/schedule`, {
      visit_scheduled_date: new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), // today in India (the server's rule), also after midnight IST
    }, serviceEngKA);
    assert('3.10.2 Complaint service visit scheduled (200)', schedVisitRes.status === 200, 200, schedVisitRes.status);

    const startVisitRes = await request('POST', `/api/service-complaints/${complaintId}/visit/start`, {
      check_in_gps_lat: 12.9716,
      check_in_gps_lng: 77.5946,
    }, serviceEngKA);
    assert('3.10.3 Service engineer check-in with GPS snapshot (200)', startVisitRes.status === 200, 200, startVisitRes.status);

    const workRes = await request('POST', `/api/service-complaints/${complaintId}/service-work`, {
      problem_cause: 'Thermocouple wire terminal loose inside jaw assembly.',
      action_taken: 'Tightened terminal screws and replaced ceramic thermocouple sensor.',
      service_work_notes: 'PID calibrated. Heated seal tested at 180°C for 2 hours with stable temperature.',
    }, serviceEngKA);
    assert('3.10.4 Service diagnosis and work recorded (200)', workRes.status === 200, 200, workRes.status);

    const resolveCompRes = await request('PATCH', `/api/service-complaints/${complaintId}/resolve`, {
      resolution_notes: 'Repaired thermocouple and verified PID controller operation.',
    }, serviceEngKA);
    assert('3.10.5 Service complaint resolved (200)', resolveCompRes.status === 200, 200, resolveCompRes.status);

    // 3.11 AMC Contract Lifecycle
    console.log('--- 3.11 AMC Contract & Preventive Visits ---');
    const amcRes = await request('POST', '/api/amc', {
      accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', // D8, 21 Dec 2026
      order_id: orderId,
      start_date: new Date().toISOString().slice(0, 10),
      duration_months: 12,
      visits_per_year: 4,
      item: 'Comprehensive AMC: 2x Auto Pouch Packing Machines',
    }, superAdmin);
    assert('3.11.1 AMC contract created (201)', amcRes.status === 201, 201, amcRes.status);
    const amcId = amcRes.body.id;
    const visits = db.prepare('SELECT * FROM service_visits WHERE amc_id = ?').all(amcId);
    assert('3.11.2 Quarterly preventive maintenance visits generated', visits.length === 4, 4, visits.length);

    // 3.12 Financial Ledger & Multi-tranche Payments
    console.log('--- 3.12 Payments Ledger ---');
    // D-E (P17): payment terms and the 40% advance (Tranche 1) moved up to before 3.8 Production.

    // Tranche 2: Pre-dispatch ₹5,66,400 (P18; was ₹4,80,000 = 40% of the pre-GST amount)
    const pay2 = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      // amount: '480000',
      amount: '566400',
      type: 'balance',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-HDFC-002',
      notes: '40% payment before dispatch.',
      idempotency_key: 'PAY-DSP-002'
    }, accountsUser);
    assert('3.12.2 Pre-dispatch payment recorded (201)', pay2.status === 201, 201, pay2.status);

    // Tranche 3: Final commissioning balance ₹2,83,200 (P18; was ₹2,40,000 = 20% of the pre-GST amount)
    const pay3 = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      // amount: '240000',
      amount: '283200',
      type: 'balance',
      payment_method: 'bank_transfer',
      reference_number: 'NEFT-HDFC-003',
      notes: '20% final payment post successful commissioning.',
      idempotency_key: 'PAY-FIN-003'
    }, accountsUser);
    assert('3.12.3 Final balance payment recorded (201)', pay3.status === 201, 201, pay3.status);

    const orderFinalPay = db.prepare('SELECT payment_status FROM orders WHERE id = ?').get(orderId);
    assert('3.12.4 Order payment status synchronized to paid', orderFinalPay.payment_status === 'paid', 'paid', orderFinalPay.payment_status);

    // 3.13 Customer Feedback & Rewards
    console.log('--- 3.13 Customer Feedback & Rewards ---');
    const feedbackReq = db.prepare("SELECT * FROM feedback_requests WHERE lead_id = ? AND status = 'pending' LIMIT 1").get(leadId);
    assert('3.13.1 Feedback request automatically generated on service/sale', !!feedbackReq, true, !!feedbackReq);

    if (feedbackReq) {
      const fbSubmit = await request('POST', `/api/feedback/${feedbackReq.id}/submit`, {
        rating: 5,
        comment: 'Exceptional build quality, prompt installation, and great technical support.',
      }, salesRepKA);
      assert('3.13.2 5-star customer feedback submitted (200)', fbSubmit.status === 200, 200, fbSubmit.status);
      const rewardPoints = db.prepare('SELECT SUM(points) as total FROM reward_points WHERE user_id = ?').get(salesRepKA.id)?.total || 0;
      assert('3.13.3 Reward points awarded to staff for positive feedback & win', rewardPoints >= 20, true, rewardPoints);
    }

    console.log('\n=== STEP 4: BACKGROUND SCHEDULER IDEMPOTENCY ===');

    // Run all sweeps in sequence
    const notifCountBefore = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    notifsModule.runReminderSweep();
    quotationsModule.runQuotationExpirySweep();
    tasksModule.runFollowupSweep();
    amcModule.runRenewalReminderSweep();
    amcModule.runAmcExpirySweep();
    amcModule.runVisitOverdueSweep();
    leadsModule.runSlaBreachSweep();

    // Run a second time
    const notifCountMiddle = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    notifsModule.runReminderSweep();
    quotationsModule.runQuotationExpirySweep();
    tasksModule.runFollowupSweep();
    amcModule.runRenewalReminderSweep();
    amcModule.runAmcExpirySweep();
    amcModule.runVisitOverdueSweep();
    leadsModule.runSlaBreachSweep();
    const notifCountAfter = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;

    assert('4.1 All 7 background sweeps execute idempotently with zero duplicates on consecutive runs',
      notifCountMiddle === notifCountAfter,
      notifCountMiddle,
      notifCountAfter
    );

    console.log('\n=== STEP 5: FRONTEND/BACKEND CONTRACT VERIFICATION ===');

    // Read public/js/app.js and extract all api('/path') or api("/path") calls
    const appJsContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
    const apiCallMatches = appJsContent.matchAll(/api\(\s*['"]([^'"]+)['"]/g);
    const invokedPaths = new Set();
    for (const match of apiCallMatches) {
      let endpoint = match[1].split('?')[0]; // strip query string
      invokedPaths.add(endpoint);
    }
    console.log(`Found ${invokedPaths.size} static API invocation patterns in frontend app.js`);
    assert('5.1 Frontend API patterns discovered', invokedPaths.size > 15, true, invokedPaths.size);

    console.log('\n========================================');
    console.log(`E2E REGRESSION SUMMARY: ${passed + failed} assertions | PASSED: ${passed} | FAILED: ${failed}`);
    console.log('========================================');

  } finally {
    if (server) server.close();
    try { fs.unlinkSync(testDbPath); } catch (e) {}
  }

  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
