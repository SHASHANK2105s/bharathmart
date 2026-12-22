/* Technopac CRM — Social Media Lead Form Webhook Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');

const runId = `AUTOMATED_TEST_SOCIAL_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'social-media-lead-webhook', isolate: true });
const dbPath = process.env.TEST_DB_PATH;
const TEST_SECRET = 'technopac-social-webhook-secret-98765';
process.env.LEAD_WEBHOOK_SECRET = TEST_SECRET;

const db = require('../db');
const webhookRouter = require('../routes/webhook');
const { branchForState, getSlaHours } = require('../routes/settings');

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

async function getWebhook(queryString = '') {
  const r = await fetch(`${baseUrl}/api/leads/webhook${queryString ? `?${queryString}` : ''}`);
  const text = await r.text();
  return { status: r.status, body: text };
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

    // Seed sales reps for territory routing
    const repKarnataka = addUser('Karnataka Rep', `${runId}-kar@example.com`, 'Auto Pouch Packing Machine', 'Karnataka');
    const repMaharashtra = addUser('Maharashtra Rep', `${runId}-mah@example.com`, 'Auto Pouch Packing Machine', 'Maharashtra');

    // Seed marketing campaign in CRM marketing module for closed-loop campaign attribution
    db.prepare(`INSERT INTO marketing_campaigns (id, title, channel, utm_campaign, requested_by, created_at)
      VALUES ('CAMP-META-001', 'Meta Machinery Promo 2026', 'Social Media', 'CAMP-META-001', ?, ?)`).run(repKarnataka, Date.now());

    // Meta Webhook Verification Handshake Test (hub.challenge)
    const challengeCode = 'meta_test_challenge_12345';
    const handshakeRes = await getWebhook(`hub.mode=subscribe&hub.verify_token=${TEST_SECRET}&hub.challenge=${challengeCode}`);
    record('Meta Webhook Handshake (hub.challenge)', challengeCode, handshakeRes.body, handshakeRes.status === 200 && handshakeRes.body === challengeCode);

    // Test 1: Submit Social Media Lead Form -> HTTP 201, lead created
    const socialPayload = {
      source: 'Social Media',
      platform: 'Facebook',
      lead_id: `meta-lead-${Date.now()}-001`,
      customer_name: 'Vikram Sharma',
      mobile: '9845012345',
      customer_email: 'vikram.sharma@sharmapack.com',
      company_name: 'Sharma Packaging Solutions',
      state: 'Karnataka',
      city: 'Bangalore',
      machine_requirement: 'Auto Pouch Packing Machine',
      campaign_name: 'Meta Machinery Promo 2026',
      campaign_id: 'CAMP-META-001',
      form_name: 'Packaging Machine Lead Form',
      form_id: 'FORM-998877',
      notes: 'Customer looking for packaging line quotation.',
    };

    const res1 = await postWebhook(socialPayload);
    record('Test 1: Submit Social Media Lead Form -> HTTP 201', '201', String(res1.status), res1.status === 201 && res1.data.created === true);

    const leadId1 = res1.data.lead_id;
    const lead1 = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId1);
    record('Test 1: Lead persisted in CRM database', 'true', String(!!lead1), !!lead1);

    // Test 2: Verify Source = "Social Media"
    record('Test 2: Source is "Social Media"', 'Social Media', lead1.source, lead1.source === 'Social Media');

    // Test 3: Field Mapping: Customer Name, Phone, Email, Company, State, Product
    const fieldsMapped = (
      lead1.name === socialPayload.customer_name &&
      lead1.phone === socialPayload.mobile &&
      lead1.email === socialPayload.customer_email &&
      lead1.company === socialPayload.company_name &&
      lead1.state === 'Karnataka' &&
      lead1.product === 'Auto Pouch Packing Machine' &&
      lead1.external_lead_id === socialPayload.lead_id
    );
    record('Test 3: Customer details & fields mapped correctly', 'true', String(fieldsMapped), fieldsMapped);

    // Test 4: Campaign/Form information stored in source_detail, notes, and marketing_campaigns link
    const campaignLinkOk = lead1.campaign_id === 'CAMP-META-001';
    const sourceDetailOk = lead1.source_detail && lead1.source_detail.includes('Meta Machinery Promo 2026') && lead1.source_detail.includes('Packaging Machine Lead Form');
    const notesContain = [
      '[Social Media Lead Details]',
      'Platform: Facebook',
      'Campaign: Meta Machinery Promo 2026',
      'Lead Form: Packaging Machine Lead Form',
      `Lead ID: ${socialPayload.lead_id}`,
      'Customer looking for packaging line quotation.',
    ];
    const notesOk = notesContain.every((text) => lead1.notes && lead1.notes.includes(text));
    record('Test 4: Campaign and Form info stored in source_detail, notes, and campaign_id link', 'true', String(campaignLinkOk && sourceDetailOk && notesOk), campaignLinkOk && sourceDetailOk && notesOk);

    // Test 5: State-based routing applied to local sales rep
    record('Test 5: State-based routing assigns to Karnataka sales rep', String(repKarnataka), String(lead1.owner_id), lead1.owner_id === repKarnataka && lead1.status === 'assigned');

    // Test 6: SLA deadline started & dynamic from Super Admin settings (not hard-coded)
    const expectedSlaHours = getSlaHours('Social Media', 'Auto Pouch Packing Machine');
    const slaCorrect = lead1.sla_hours === expectedSlaHours && lead1.sla_deadline > Date.now();
    record('Test 6: Configured SLA window and deadline initialized', `SLA hours: ${expectedSlaHours}`, `SLA hours: ${lead1.sla_hours}, deadline: ${lead1.sla_deadline}`, slaCorrect);

    // Test 7: Duplicate prevention: Re-sending same Lead ID returns HTTP 200 with { duplicate: true }
    const dupeRes = await postWebhook(socialPayload);
    const dupeCount = db.prepare('SELECT COUNT(*) c FROM leads WHERE external_lead_id = ?').get(socialPayload.lead_id).c;
    record('Test 7: Duplicate replay of Lead ID returns HTTP 200 with duplicate=true', '200 duplicate', `${dupeRes.status} duplicate=${dupeRes.data?.duplicate}`, dupeRes.status === 200 && dupeRes.data?.duplicate === true && dupeRes.data?.created === false);
    record('Test 7: No duplicate row created in database', '1', String(dupeCount), dupeCount === 1);

    // Test 8: Lead without State -> HTTP 201, created in status: 'new', owner_id: null (Admin triage queue)
    const unmappedStatePayload = {
      source: 'Social Media',
      platform: 'Instagram',
      lead_id: `meta-lead-${Date.now()}-002`,
      customer_name: 'Pooja Verma',
      mobile: '9820011223',
      customer_email: 'pooja.verma@vermaenterprises.in',
      company_name: 'Verma Enterprises',
      // No state provided
      machine_requirement: 'Filling Machine',
      campaign_name: 'Instagram Growth Campaign',
      form_name: 'Fast Enquiry Form',
    };
    const res8 = await postWebhook(unmappedStatePayload);
    record('Test 8: Lead without State accepted with HTTP 201', '201', String(res8.status), res8.status === 201 && res8.data.created === true);

    const lead8 = db.prepare('SELECT * FROM leads WHERE id = ?').get(res8.data.lead_id);
    record('Test 8: Lead without State placed in Admin queue (status=new, owner_id=null)', 'new / null', `${lead8.status} / ${lead8.owner_id}`, lead8.status === 'new' && lead8.owner_id === null && lead8.assigned_at === null);

  } catch (err) {
    fatal = err;
    record('Harness execution', 'No error', `${err.name}: ${err.message}`, false);
  } finally {
    clean();
    const passed = results.filter((r) => r.pass).length;
    console.log(`\nSocial Media Webhook Verification Suite: ${passed}/${results.length} passed.`);
    process.exitCode = results.some((r) => !r.pass) || fatal ? 1 : 0;
  }
})();
