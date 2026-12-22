/**
 * TECHNOPAC CRM — SALES ENGINEER PHASE 4 VERIFICATION SUITE
 * Order -> Technical Handoff Continuity & Questionnaire Inheritance
 */

const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const http = require('http');

// Isolated database, migration backups, and cleanup are owned by the shared test bootstrap.
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-order-handoff', isolate: true });

const db = require('../db');
tb.onCleanup(() => { if (db.open) db.close(); });
const auth = require('../routes/auth');
const leads = require('../routes/leads');
const quotations = require('../routes/quotations');
const orders = require('../routes/orders');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

let server;
let baseUrl;
const results = [];

function record(name, expected, actual, pass) {
  results.push({ name, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function makeUser(name, tier, state, accessScope = 'self_leads_only') {
  const email = `${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${Date.now()}@example.com`;
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'HASH', 'staff', ?, ?, ?, ?, 1, 0, ?)
  `).run(name, email, tier, accessScope, state, branchForState(state), Date.now());
  return { id: Number(info.lastInsertRowid), name, email, role: 'staff', tier, access_scope: accessScope, state, branch: branchForState(state) };
}

function userToken(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

async function api(user, method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (user) headers.Cookie = `tp_token=${userToken(user)}`;
  const res = await fetch(baseUrl + url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function createTestLead(ownerId, state = 'Karnataka') {
  const id = db.nextSequentialId('leads', 'ENQ-');
  db.prepare(`
    INSERT INTO leads (id, name, company, phone, email, source, product, state, branch, status, owner_id, created_at)
    VALUES (?, ?, ?, '9876543210', 'client@test.invalid', 'Website', 'Auto Pouch Packing Machine', ?, ?, 'assigned', ?, ?)
  `).run(id, `Client ${id}`, `Company ${id}`, state, branchForState(state), ownerId, Date.now());
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
}

function createCompleteTids(leadId, userId) {
  const res = db.prepare(`
    INSERT INTO technical_data (
      lead_id, requirement_form, technical_input, product_sample_details,
      pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec,
      compressed_air, nitrogen_flushing, plant_layout_note, status, updated_by, created_at, updated_at
    ) VALUES (
      ?, 'Spice Packing Line', 'Continuous VFFS AP-400', 'Chilli Powder 500g (Bulk Density 0.6 g/cc)',
      'Center Seal Pillow Pouch', '200g - 500g', '60 PPM', 'Pneumatic Heat Seal', '415V 3-Phase 5kW',
      '6 bar 12 CFM', 'Required (99.5% purity)', 'Minimum 4m clearance required', 'completed', ?, ?, ?
    )
  `).run(leadId, userId, Date.now(), Date.now());
  return Number(res.lastInsertRowid);
}

function createPartialTids(leadId, userId) {
  const res = db.prepare(`
    INSERT INTO technical_data (
      lead_id, requirement_form, technical_input, pouch_type, speed_ppm, status, updated_by, created_at, updated_at
    ) VALUES (
      ?, 'Liquid Filling Line', 'Liquid Pouch Filler LF-100', '3-Side Seal Pouch', '40 PPM', 'draft', ?, ?, ?
    )
  `).run(leadId, userId, Date.now(), Date.now());
  return Number(res.lastInsertRowid);
}

function createTestQuote(leadId, userId, tidsId, status = 'accepted', item = 'Continuous VFFS AP-400') {
  const qid = db.nextSequentialId('quotations', 'QT-');
  const summary = tidsId ? `Model: ${item} | Format: Center Seal Pillow Pouch | Speed: 60 PPM` : null;
  db.prepare(`
    INSERT INTO quotations (id, lead_id, technical_data_id, item, amount, status, technical_summary, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, '1250000', ?, ?, ?, ?, ?)
  `).run(qid, leadId, tidsId || null, item, status, summary, userId, Date.now(), Date.now());
  return db.prepare('SELECT * FROM quotations WHERE id = ?').get(qid);
}

async function run() {
  console.log('=== TECHNOPAC CRM: SALES ENGINEER PHASE 4 VERIFICATION SUITE ===\n');
  // Let the start-up staged migrations (and their safety backups) finish before the DB is used and closed;
  // otherwise a backup still running at teardown rejects with 'database connection is not open' (exit 1 despite all checks passing).
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', auth);
  app.use('/api/leads', leads);
  app.use('/api/quotations', quotations);
  app.use('/api/orders', orders);

  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Users setup
    const seA = makeUser('Rajesh Kumar', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const seB = makeUser('Priya Sharma', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const prodEng = makeUser('Suresh Production', 'production', 'Karnataka', 'all_india');
    const manager = makeUser('Karnataka State Head', 'branch_head', 'Karnataka', 'branch_wise');
    const outsider = makeUser('Tamil Sales Head', 'branch_head', 'Tamil Nadu', 'branch_wise');

    // ------------------------------------------------------------------------
    // SCENARIO 1: Accepted Quote with Complete TIDS -> Order Conversion
    // ------------------------------------------------------------------------
    const lead1 = createTestLead(seA.id);
    const tids1 = createCompleteTids(lead1.id, seA.id);
    const quote1 = createTestQuote(lead1.id, seA.id, tids1, 'accepted');

    let res = await api(seA, 'POST', `/api/quotations/${quote1.id}/win`, {
      customer_po_number: 'PO/2026/0991',
      customer_po_date: '2026-10-02',
      payment_terms: '30% Advance, 70% Before Dispatch',
      agreed_delivery_date: '2026-11-15'
    });
    const order1Id = res.data.order_id;
    record('[Quote->Order Conversion] Accepted Quote converts to Order', 200, res.status, res.status === 200 && !!order1Id);

    // Verify order linkages and inherited technical data ID
    const order1 = db.prepare('SELECT * FROM orders WHERE id = ?').get(order1Id);
    record('[Traceability] Order linked to source quotation', quote1.id, order1.quote_id, order1.quote_id === quote1.id);
    record('[Traceability] Order linked to source lead', lead1.id, order1.lead_id, order1.lead_id === lead1.id);
    record('[Inheritance] Order technical_data_id matches TIDS', tids1, order1.technical_data_id, order1.technical_data_id === tids1);
    record('[Commercial Terms] Customer PO number carried over', 'PO/2026/0991', order1.customer_po_number, order1.customer_po_number === 'PO/2026/0991');

    // ------------------------------------------------------------------------
    // SCENARIO 2: Order Technical Handoff API & Questionnaire Pre-population
    // ------------------------------------------------------------------------
    res = await api(seA, 'GET', `/api/orders/${order1Id}/technical-handoff`);
    record('[Technical Handoff GET] Accessible by owning Sales Engineer', 200, res.status, res.status === 200);
    record('[Questionnaire Population] Machine / Model pre-populated from TIDS', 'Continuous VFFS AP-400', res.data.technical_data?.technical_input, res.data.technical_data?.technical_input === 'Continuous VFFS AP-400');
    record('[Questionnaire Population] Pouch Format pre-populated from TIDS', 'Center Seal Pillow Pouch', res.data.technical_data?.pouch_type, res.data.technical_data?.pouch_type === 'Center Seal Pillow Pouch');
    record('[Questionnaire Population] Speed PPM pre-populated from TIDS', '60 PPM', res.data.technical_data?.speed_ppm, res.data.technical_data?.speed_ppm === '60 PPM');
    record('[Questionnaire Population] Sealing mechanism pre-populated', 'Pneumatic Heat Seal', res.data.technical_data?.sealing_type, res.data.technical_data?.sealing_type === 'Pneumatic Heat Seal');
    record('[Questionnaire Status] Complete TIDS reports zero missing fields', 0, res.data.missing_fields?.length, res.data.missing_fields?.length === 0);
    record('[Questionnaire Status] Status flagged as Complete', 'Complete', res.data.status, res.data.status === 'Complete');

    // ------------------------------------------------------------------------
    // SCENARIO 3: Partial Technical Data -> Missing Fields Identification
    // ------------------------------------------------------------------------
    const lead2 = createTestLead(seA.id);
    const tids2 = createPartialTids(lead2.id, seA.id);
    const quote2 = createTestQuote(lead2.id, seA.id, tids2, 'accepted', 'Liquid Pouch Filler LF-100');

    res = await api(seA, 'POST', `/api/quotations/${quote2.id}/win`, {
      customer_po_number: 'PO/2026/0992'
    });
    const order2Id = res.data.order_id;
    record('[Quote->Order Conversion] Partial TIDS Quote converts to Order', 200, res.status, res.status === 200);

    res = await api(seA, 'GET', `/api/orders/${order2Id}/technical-handoff`);
    record('[Missing Fields Detection] Identifies missing technical parameters', true, res.data.missing_fields?.length > 0, res.data.missing_fields?.length > 0);
    record('[Missing Fields Detection] Status flagged as Partial', 'Partial', res.data.status, res.data.status === 'Partial');
    record('[Missing Fields Detection] Missing filling range detected', true, res.data.missing_fields.includes('Filling / Dosing Range'), res.data.missing_fields.includes('Filling / Dosing Range'));
    record('[Missing Fields Detection] Missing electrical spec detected', true, res.data.missing_fields.includes('Electrical / Power Utilities'), res.data.missing_fields.includes('Electrical / Power Utilities'));

    // ------------------------------------------------------------------------
    // SCENARIO 4: Downstream Technical Edit & Copy-on-Write Historical Protection
    // ------------------------------------------------------------------------
    // Sales Engineer A completes the missing fields on order2
    const quote2SnapshotBefore = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quote2.id);
    const tids2SnapshotBefore = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(tids2);

    res = await api(seA, 'PATCH', `/api/orders/${order2Id}/technical-handoff`, {
      filling_range: '100ml - 500ml',
      sealing_type: 'Impulse Heat Seal',
      electrical_spec: '220V Single Phase 3kW',
      compressed_air: '6 bar 8 CFM',
      nitrogen_flushing: 'Not required',
      product_sample_details: 'Refined Sunflower Oil (Viscosity 50 cSt)',
      plant_layout_note: 'Standard benchtop layout with 1m clearance',
      notes: 'Customer provided liquid sample on 03/10/2026'
    });
    record('[Downstream Edit] Order Technical Handoff saved', 200, res.status, res.status === 200 && res.data.success);
    record('[Downstream Edit] Order status updated to Complete', 'Complete', res.data.status, res.data.status === 'Complete');

    // Verify Copy-on-Write: Quotation technical snapshot MUST remain unchanged!
    const quote2After = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quote2.id);
    const tids2After = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(tids2);
    const order2After = db.prepare('SELECT * FROM orders WHERE id = ?').get(order2Id);

    record('[Historical Immutability] Original quotation technical_summary untouched', quote2SnapshotBefore.technical_summary, quote2After.technical_summary, quote2SnapshotBefore.technical_summary === quote2After.technical_summary);
    record('[Historical Immutability] Original TIDS row untouched', tids2SnapshotBefore.filling_range, tids2After.filling_range, tids2After.filling_range === null);
    record('[Copy-on-Write Protection] Order points to updated technical row', true, order2After.technical_data_id !== tids2, order2After.technical_data_id !== tids2);

    // ------------------------------------------------------------------------
    // SCENARIO 5: Quote Without TIDS (Item-only Quote) -> Order Conversion
    // ------------------------------------------------------------------------
    const lead3 = createTestLead(seA.id);
    const quote3 = createTestQuote(lead3.id, seA.id, null, 'accepted', 'Granule Packaging Line G-200');

    res = await api(seA, 'POST', `/api/quotations/${quote3.id}/win`, { customer_po_number: 'PO/2026/0993' });
    const order3Id = res.data.order_id;
    record('[No-TIDS Quote Conversion] Quote without TIDS converts cleanly', 200, res.status, res.status === 200);

    res = await api(seA, 'GET', `/api/orders/${order3Id}/technical-handoff`);
    record('[No-TIDS Quote Handoff] Initial technical handoff initialized with item', 'Granule Packaging Line G-200', res.data.technical_data?.technical_input, res.data.technical_data?.technical_input === 'Granule Packaging Line G-200');
    record('[No-TIDS Quote Handoff] Missing parameters properly identified', true, res.data.missing_fields.length > 5, res.data.missing_fields.length > 5);

    // ------------------------------------------------------------------------
    // SCENARIO 6: Conversion Idempotency & Revision Protection
    // ------------------------------------------------------------------------
    // Calling win again on order1
    res = await api(seA, 'POST', `/api/quotations/${quote1.id}/win`, { customer_po_number: 'PO/DUPLICATE' });
    record('[Conversion Idempotency] Duplicate win returns existing order', 200, res.status, res.status === 200 && res.data.already_exists);
    record('[Conversion Idempotency] Returns same order ID', order1Id, res.data.order_id, res.data.order_id === order1Id);

    // Unaccepted quote conversion rejected
    const quoteDraft = createTestQuote(lead1.id, seA.id, tids1, 'draft');
    res = await api(seA, 'POST', `/api/quotations/${quoteDraft.id}/win`, {});
    record('[Revision Gating] Draft/Unaccepted quote cannot convert to order', 409, res.status, res.status === 409);

    // ------------------------------------------------------------------------
    // SCENARIO 7: Downstream Production Workflow Continuity
    // ------------------------------------------------------------------------
    // Production user views approvals
    res = await api(prodEng, 'GET', `/api/orders/${order1Id}/approvals`);
    record('[Production Continuity] Production user accesses order approvals', 200, res.status, res.status === 200);
    record('[Production Continuity] Approvals endpoint carries inherited technical_data', true, !!res.data.technical_data, !!res.data.technical_data);
    record('[Production Continuity] Stage 1 Technical Questionnaire is pending', 'pending', res.data.technical_questionnaire?.status, res.data.technical_questionnaire?.status === 'pending');

    // Production approves Stage 1 (Detailed Technical Questionnaire)
    res = await api(prodEng, 'PATCH', `/api/orders/${order1Id}/approvals/technical_questionnaire`, {
      status: 'approved',
      notes: 'Reviewed and confirmed against sales TIDS'
    });
    record('[Stage 1 Approval] Production approves technical questionnaire', 200, res.status, res.status === 200 && res.data.technical_questionnaire?.status === 'approved');

    // Order technical_approval_status transitions to in_progress
    const order1Prog = db.prepare('SELECT technical_approval_status FROM orders WHERE id = ?').get(order1Id);
    record('[Production Continuity] Order technical_approval_status transitions to in_progress', 'in_progress', order1Prog.technical_approval_status, order1Prog.technical_approval_status === 'in_progress');

    // ------------------------------------------------------------------------
    // SCENARIO 8: RBAC & Security Boundary Enforcement
    // ------------------------------------------------------------------------
    // Sales Engineer B cannot edit Sales Engineer A's order technical handoff
    res = await api(seB, 'PATCH', `/api/orders/${order1Id}/technical-handoff`, {
      speed_ppm: '999 PPM'
    });
    record('[RBAC Security] SE B blocked from editing SE A order technical handoff', 403, res.status, res.status === 403);

    // Outsider cannot access Karnataka order technical handoff
    res = await api(outsider, 'GET', `/api/orders/${order1Id}/technical-handoff`);
    record('[RBAC Security] Outsider blocked from cross-state order technical handoff', 403, res.status, res.status === 403);

    // Sales Engineer cannot approve Stage 6A stages directly
    res = await api(seA, 'PATCH', `/api/orders/${order1Id}/approvals/machine_approval`, {
      status: 'approved'
    });
    record('[RBAC Security] Sales Engineer cannot self-approve Stage 6A engineering stages', 403, res.status, res.status === 403);

  } catch (err) {
    console.error('Fatal execution error:', err);
    record('Harness execution', 'No error', `${err.name}: ${err.message}`, false);
  } finally {
    if (server) server.close();
    try { db.close(); } catch (_) {}

    const passed = results.filter(r => r.pass).length;
    const total = results.length;
    console.log(`\n=============================================================`);
    console.log(`TOTAL CHECKS: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
    console.log(`=============================================================`);
    if (passed === total) {
      console.log('ALL PHASE 4 ORDER TECHNICAL HANDOFF TESTS PASSED WITH 100% SUCCESS.\n');
    }
    process.exitCode = passed === total ? 0 : 1;
  }
}

run();

