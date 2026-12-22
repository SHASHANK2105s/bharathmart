/* Technopac CRM — Website Wizard Enquiry Webhook Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');

const runId = `AUTOMATED_TEST_WIZARD_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'website-wizard-enquiry', isolate: true });
const dbPath = process.env.TEST_DB_PATH;
const TEST_SECRET = 'wizard-test-secret-key-12345';
process.env.LEAD_WEBHOOK_SECRET = TEST_SECRET;

const db = require('../db');
const webhookRouter = require('../routes/webhook');
const leadsRouter = require('../routes/leads');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl, fatal;

function record(name, expected, actual, pass) {
  results.push({ name, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function addUser(name, email, product, state = 'Karnataka') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST', 'staff', 'sales_engineer', 'state_wise', ?, ?, ?, 1, 0, ?)
  `).run(name, email, state, branchForState(state), product || null, Date.now());
  const id = Number(info.lastInsertRowid);
  // 10 Dec 2026 (Inside Sales Batch 1/5): automatic routing needs verified structured coverage and a check-in today.
  // Whole-state coverage (All Cities, All Products) where the state is an operating state; otherwise none, as in real use.
  try {
    require('../services/sales-engineer-coverage').validateAndSave(id, { states: [{ state, all_cities: true }], product_families: [], all_products: true });
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(id, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), Date.now(), Date.now());
  } catch (_) { /* not an operating state: no coverage */ }
  return id;
}

async function postWebhook(body, secret = TEST_SECRET) {
  const r = await fetch(`${baseUrl}/api/leads/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Secret': secret || '',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

function clean() {
  try { server?.close(); } catch (_) {}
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
    app.use('/api/leads/webhook', webhookRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const repA = addUser('Sales Rep A', `${runId}-a@example.com`, 'Processing Machine', 'Karnataka');

    // Test 1: Real-world payload matching the Technopac Admin Panel screenshot
    // (Notice: No state or city provided, as website form doesn't collect them yet)
    const websitePayload = {
      customer_name: 'Sivasubramaniyam. T',
      email: 'sivasubu1305@gmail.com',
      mobile: '6379186796',
      company: 'Photonic System Pvt',
      category: 'Processing',
      suggested_machines: ['Blender', 'Solar Dryers for Processing Food Items'],
      selected_machine: 'Solar Dryers for Processing Food Items',
      enquiry_id: 'WIZ-ENQ-9001',
      industry: 'Manufacturing',
      remarks: 'better career growth',
      requirement_details: {
        proc_machine: 'solar panels',
        proc_capacity_hr: '25',
        proc_product_name: 'Water management system',
        proc_other_spec: 'Yes product is alsp inEB model',
      },
    };

    let res = await postWebhook(websitePayload);
    record('Website wizard payload accepted', '201', String(res.status), res.status === 201 && res.data.created === true);

    const leadId = res.data.lead_id;
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    record('Lead created in database', 'true', String(!!lead), !!lead);
    record('Customer name mapped', websitePayload.customer_name, lead.name, lead.name === websitePayload.customer_name);
    record('Phone / Mobile mapped', websitePayload.mobile, lead.phone, lead.phone === websitePayload.mobile);
    record('Email mapped', websitePayload.email, lead.email, lead.email === websitePayload.email);
    record('Company mapped', websitePayload.company, lead.company, lead.company === websitePayload.company);
    record('Category mapped', 'Processing', lead.category, lead.category === 'Processing');
    record('Selected Machine mapped to Product', websitePayload.selected_machine, lead.product, lead.product === websitePayload.selected_machine);
    record('Source identified as Website Wizard', 'Website / Website Wizard', lead.source, lead.source === 'Website / Website Wizard');
    record('Unique Website Enquiry ID stored', websitePayload.enquiry_id, lead.external_lead_id, lead.external_lead_id === websitePayload.enquiry_id);

    // State & City absence handled safely:
    record('Absence of State handled safely (status=new)', 'new', lead.status, lead.status === 'new' && lead.owner_id === null);

    // Structured notes verification
    const notesContain = [
      'Category: Processing',
      'Selected Machine: Solar Dryers for Processing Food Items',
      'Suggested Machines: Blender, Solar Dryers for Processing Food Items',
      'Machine Requirement: solar panels',
      'Capacity / Hr: 25',
      'Product Name: Water management system',
      'Specifications: Yes product is alsp inEB model',
      'Industry: Manufacturing',
      'Customer Remarks: better career growth',
    ];
    const notesOk = notesContain.every((text) => lead.notes && lead.notes.includes(text));
    record('All wizard details formatted in notes', 'true', String(notesOk), notesOk);

    // Technical Data table verification
    const techData = db.prepare('SELECT * FROM technical_data WHERE lead_id = ?').get(leadId);
    record('Technical data record created', 'true', String(!!techData), !!techData);
    record('Technical capacity captured', '25', techData?.capacity_requirement, techData?.capacity_requirement === '25');
    record('Technical input / spec captured', 'Yes product is alsp inEB model', techData?.technical_input, techData?.technical_input === 'Yes product is alsp inEB model');
    record('Product sample details captured', 'Water management system', techData?.product_sample_details, techData?.product_sample_details === 'Water management system');

    // Test 2: Idempotency & Duplicate Prevention by Website Enquiry ID
    res = await postWebhook(websitePayload);
    record('Re-sending same enquiry_id returns idempotent duplicate', '200', String(res.status), res.status === 200 && res.data.duplicate === true && res.data.created === false);
    const count = db.prepare('SELECT COUNT(*) c FROM leads WHERE external_lead_id = ?').get(websitePayload.enquiry_id).c;
    record('No duplicate lead created in database', '1', String(count), count === 1);

    // Test 3: Website Enquiry WITH State & City provided (automated routing test)
    const payloadWithState = {
      customer_name: 'Arvaind Test',
      mobile: '7894651320',
      email: 'arvaind@example.com',
      company: 'Arvaind Foods',
      category: 'Processing',
      state: 'Karnataka',
      city: 'Bangalore',
      enquiry_id: 'WIZ-ENQ-9002',
    };
    res = await postWebhook(payloadWithState);
    record('Enquiry with State accepted', '201', String(res.status), res.status === 201);
    const leadRouted = db.prepare('SELECT * FROM leads WHERE id = ?').get(res.data.lead_id);
    record('Routed automatically to Karnataka Processing Rep', String(repA), String(leadRouted.owner_id), leadRouted.owner_id === repA && leadRouted.status === 'assigned');
    record('SLA deadline initialized', 'true', String(leadRouted.sla_deadline > Date.now()), leadRouted.sla_deadline > Date.now());

  } catch (err) {
    fatal = err;
    record('Harness execution', 'No error', `${err.name}: ${err.message}`, false);
  } finally {
    clean();
    const passed = results.filter((r) => r.pass).length;
    console.log(`\nWebsite Wizard Test Suite: ${passed}/${results.length} passed.`);
    process.exitCode = results.some((r) => !r.pass) || fatal ? 1 : 0;
  }
})();

