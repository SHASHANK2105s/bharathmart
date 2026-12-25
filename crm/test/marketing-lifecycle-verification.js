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
tb.setup({ name: 'marketing-lifecycle-verification', isolate: true });

const runId = `AUTOMATED_MARKETING_LIFECYCLE_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'MARKETING_LIFECYCLE_TEST_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}

function token(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user, headersOverride = {}) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = { ...headersOverride };
    if (body != null && !(body instanceof Buffer)) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    } else if (body instanceof Buffer) {
      payload = body;
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = [];
      res.on('data', (chunk) => { data.push(chunk); });
      res.on('end', () => {
        const raw = Buffer.concat(data).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope, assignedProducts = null) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const accessScope = scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only');
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(
    name, email, 'test-only', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, assignedProducts || null, Date.now()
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

  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      TEST_DB_PATH: dbPath,
      NODE_ENV: 'test',
      LEAD_WEBHOOK_SECRET: 'test-webhook-secret-xyz',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 60000); // 13 Dec 2026: fresh isolated DB migrations take ~15 s here
    child.stdout.on('data', (buf) => {
      if (buf.toString().includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      console.error('[server stderr]', buf.toString());
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });
}

function cleanup() {
  if (child) {
    try { child.kill(); } catch (_) {}
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    } catch (_) {}
  }
}

async function run() {
  console.log(`Starting Marketing Lifecycle Verification [${runId}] on ${dbPath}`);
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('MKT-APP-500', 'Model APP-500', 450000, Date.now());
  await startServer();

  try {
    // ------------------------------------------------------------------------
    // Step 1: Database Schema & Migration Checks
    // ------------------------------------------------------------------------
    const mktCols = db.prepare("PRAGMA table_info(marketing_campaigns)").all().map((c) => c.name);
    test('Schema: marketing_campaigns has campaign_type', mktCols.includes('campaign_type'), true, mktCols.includes('campaign_type'));
    test('Schema: marketing_campaigns has target_product', mktCols.includes('target_product'), true, mktCols.includes('target_product'));
    test('Schema: marketing_campaigns has target_audience', mktCols.includes('target_audience'), true, mktCols.includes('target_audience'));
    test('Schema: marketing_campaigns has approved_budget', mktCols.includes('approved_budget'), true, mktCols.includes('approved_budget'));
    test('Schema: marketing_campaigns has actual_spend', mktCols.includes('actual_spend'), true, mktCols.includes('actual_spend'));
    test('Schema: marketing_campaigns has expected_leads', mktCols.includes('expected_leads'), true, mktCols.includes('expected_leads'));
    test('Schema: marketing_campaigns has expected_revenue', mktCols.includes('expected_revenue'), true, mktCols.includes('expected_revenue'));
    test('Schema: marketing_campaigns has utm_campaign', mktCols.includes('utm_campaign'), true, mktCols.includes('utm_campaign'));
    test('Schema: marketing_campaigns has activated_at', mktCols.includes('activated_at'), true, mktCols.includes('activated_at'));
    test('Schema: marketing_campaigns has activated_by', mktCols.includes('activated_by'), true, mktCols.includes('activated_by'));
    test('Schema: marketing_campaigns has completed_at', mktCols.includes('completed_at'), true, mktCols.includes('completed_at'));

    const leadCols = db.prepare("PRAGMA table_info(leads)").all().map((c) => c.name);
    test('Schema: leads table has campaign_id', leadCols.includes('campaign_id'), true, leadCols.includes('campaign_id'));

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
    test('Schema: marketing_campaign_files table exists', tables.includes('marketing_campaign_files'), true, tables.includes('marketing_campaign_files'));
    test('Schema: marketing_spend_logs table exists', tables.includes('marketing_spend_logs'), true, tables.includes('marketing_spend_logs'));

    // ------------------------------------------------------------------------
    // Step 2: Setup Users & Roles (Using Technopac operating states: Karnataka & Tamil Nadu)
    // ------------------------------------------------------------------------
    const admin = addUser('Admin User', 'admin.mkt@example.com', 'super_admin', null, 'all_india');
    const stateHeadKA = addUser('Karnataka Head', 'sh.ka.mkt@example.com', 'state_head', 'Karnataka', 'state_wise');
    const stateHeadTN = addUser('Tamil Nadu Head', 'sh.tn.mkt@example.com', 'state_head', 'Tamil Nadu', 'state_wise');
    const repKA = addUser('Sales Rep Karnataka', 'rep.ka.mkt@example.com', 'sales_engineer', 'Karnataka', 'self_leads_only');
    const repTN = addUser('Sales Rep Tamil Nadu', 'rep.tn.mkt@example.com', 'sales_engineer', 'Tamil Nadu', 'self_leads_only');
    // 11 Dec 2026 (mandatory check-in, owner-approved): a Sales Engineer recording an enquiry for themself must be checked in
    // today and cover the state / city / product (structured coverage, 10 Dec 2026).
    for (const [rep, st] of [[repKA, 'Karnataka'], [repTN, 'Tamil Nadu']]) {
      require('../services/sales-engineer-coverage').validateAndSave(rep.id, { states: [{ state: st, all_cities: true }], product_families: [], all_products: true });
      require('./_bootstrap').checkInToday(db, rep.id);
    }

    // ------------------------------------------------------------------------
    // Step 3: Access Control & Permissions
    // ------------------------------------------------------------------------
    const unauth = await request('GET', '/api/marketing');
    test('Auth: Unauthenticated request rejected (401)', unauth.status === 401, 401, unauth.status);

    // ------------------------------------------------------------------------
    // Step 4: Campaign Request Validation
    // ------------------------------------------------------------------------
    const bad1 = await request('POST', '/api/marketing', { title: '', channel: 'Google Ads' }, repKA);
    test('Validation: Rejects empty title (400)', bad1.status === 400, 400, bad1.status);

    const bad2 = await request('POST', '/api/marketing', { title: 'Test', channel: 'Billboards' }, repKA);
    test('Validation: Rejects invalid channel (400)', bad2.status === 400, 400, bad2.status);

    const bad3 = await request('POST', '/api/marketing', { title: 'Test', channel: 'Google Ads', campaign_type: 'invalid_type' }, repKA);
    test('Validation: Rejects invalid campaign_type (400)', bad3.status === 400, 400, bad3.status);

    const bad4 = await request('POST', '/api/marketing', { title: 'Test', channel: 'Google Ads', state: 'Invalid State' }, repKA);
    test('Validation: Rejects unsupported state (400)', bad4.status === 400, 400, bad4.status);

    const bad5 = await request('POST', '/api/marketing', { title: 'Test', channel: 'Google Ads', budget: -500 }, repKA);
    test('Validation: Rejects negative budget (400)', bad5.status === 400, 400, bad5.status);

    // ------------------------------------------------------------------------
    // Step 5: Successful Campaign Creation & Request
    // ------------------------------------------------------------------------
    const reqRes = await request('POST', '/api/marketing', {
      title: 'Karnataka Packaging Expo & Digital Push',
      channel: 'Google Ads',
      campaign_type: 'lead_generation',
      target_product: 'Auto Pouch Packing Machine',
      target_audience: 'Spices & Snacks Manufacturers',
      state: 'Karnataka',
      budget: 60000,
      expected_leads: 40,
      expected_revenue: 2000000,
      start_date: '2026-10-01',
      end_date: '2026-10-31',
      objective: 'Capture Tier-2 FMCG packaging machinery buyers in Bengaluru and Mysuru',
    }, repKA);

    test('Campaign Request: Created successfully (201)', reqRes.status === 201, 201, reqRes.status);
    const cId = reqRes.body.id;
    test('Campaign Request: ID has MKT prefix', /^MKT-\d+$/.test(cId), true, cId);
    test('Campaign Request: Initial status is requested', reqRes.body.status === 'requested', 'requested', reqRes.body.status);
    test('Campaign Request: Requested by repKA', reqRes.body.requested_by === repKA.id, repKA.id, reqRes.body.requested_by);
    test('Campaign Request: Auto-generated UTM tag exists', Boolean(reqRes.body.utm_campaign), true, reqRes.body.utm_campaign);

    const auditReq = db.prepare("SELECT * FROM audit_logs WHERE entity_type='marketing_campaign' AND entity_id=? AND action='marketing_campaign_requested'").get(cId);
    test('Audit: Campaign request audited', Boolean(auditReq), true, Boolean(auditReq));

    // ------------------------------------------------------------------------
    // Step 6: Scoped Visibility
    // ------------------------------------------------------------------------
    const listKA = await request('GET', '/api/marketing', null, repKA);
    test('Visibility: Creator sees own campaign', listKA.body.some((c) => c.id === cId), true, listKA.body.length);

    const listTN = await request('GET', '/api/marketing', null, repTN);
    test('Visibility: Rep in different state does not see Karnataka campaign', !listTN.body.some((c) => c.id === cId), true, listTN.body.length);

    const listAdmin = await request('GET', '/api/marketing', null, admin);
    test('Visibility: Admin sees all campaigns', listAdmin.body.some((c) => c.id === cId), true, listAdmin.body.length);

    // ------------------------------------------------------------------------
    // Step 7: Approval & Review Gate
    // ------------------------------------------------------------------------
    // Staff cannot approve
    const staffApprove = await request('PATCH', `/api/marketing/${cId}/decision`, { status: 'approved' }, repKA);
    test('Review Gate: Non-management cannot decide campaign (403)', staffApprove.status === 403, 403, staffApprove.status);

    // Cross-state management cannot decide
    const crossStateDecide = await request('PATCH', `/api/marketing/${cId}/decision`, { status: 'approved' }, stateHeadTN);
    test('Review Gate: Cross-state management rejected (403)', crossStateDecide.status === 403, 403, crossStateDecide.status);

    // Test rejection validation: Rejection requires notes
    const rejectNoNotes = await request('PATCH', `/api/marketing/${cId}/decision`, { status: 'rejected' }, stateHeadKA);
    test('Review Gate: Rejection without notes rejected (400)', rejectNoNotes.status === 400, 400, rejectNoNotes.status);

    // Create a dummy campaign to test Rejection
    const dummyReq = await request('POST', '/api/marketing', {
      title: 'Rejected Billboard Campaign',
      channel: 'Print',
      state: 'Karnataka',
      budget: 100000,
    }, repKA);
    const dummyId = dummyReq.body.id;

    const rejectRes = await request('PATCH', `/api/marketing/${dummyId}/decision`, {
      status: 'rejected',
      decision_notes: 'Print advertising ROI has been negative for packaging machines. Redirect to Google Ads.',
    }, stateHeadKA);
    test('Review Gate: Valid rejection succeeds', rejectRes.status === 200, 200, rejectRes.status);
    test('Review Gate: Status is rejected', rejectRes.body.status === 'rejected', 'rejected', rejectRes.body.status);
    test('Review Gate: Decision notes persisted', Boolean(rejectRes.body.decision_notes), true, rejectRes.body.decision_notes);

    // Rejection notification sent
    const notifReject = db.prepare("SELECT * FROM notifications WHERE type='marketing_campaign_decision' AND user_id=?").get(repKA.id);
    test('Notification: Decision notification sent to requester', Boolean(notifReject), true, Boolean(notifReject));

    // Now Approve the main campaign
    const approveRes = await request('PATCH', `/api/marketing/${cId}/decision`, {
      status: 'approved',
      approved_budget: 55000,
      decision_notes: 'Approved with ₹55,000 budget cap for Q3.',
    }, stateHeadKA);

    test('Review Gate: Approval succeeds (200)', approveRes.status === 200, 200, approveRes.status);
    test('Review Gate: Status is approved', approveRes.body.status === 'approved', 'approved', approveRes.body.status);
    test('Review Gate: Approved budget persisted', approveRes.body.approved_budget === 55000, 55000, approveRes.body.approved_budget);
    test('Review Gate: Decided by stateHeadKA', approveRes.body.decided_by === stateHeadKA.id, stateHeadKA.id, approveRes.body.decided_by);

    // Idempotent re-approval
    const dupeApprove = await request('PATCH', `/api/marketing/${cId}/decision`, { status: 'approved' }, stateHeadKA);
    test('Review Gate: Duplicate decision is idempotent', dupeApprove.status === 200 && dupeApprove.body.already_decided, true, dupeApprove.body.already_decided);

    // ------------------------------------------------------------------------
    // Step 8: Campaign Activation / Launch
    // ------------------------------------------------------------------------
    // Cannot launch a rejected campaign
    const launchRejected = await request('POST', `/api/marketing/${dummyId}/launch`, {}, repKA);
    test('Activation: Cannot launch rejected campaign (409)', launchRejected.status === 409, 409, launchRejected.status);

    // Launch approved campaign
    const launchRes = await request('POST', `/api/marketing/${cId}/launch`, {}, repKA);
    test('Activation: Launch approved campaign succeeds (200)', launchRes.status === 200, 200, launchRes.status);
    test('Activation: Status is active', launchRes.body.status === 'active', 'active', launchRes.body.status);
    test('Activation: activated_at is timestamped', Boolean(launchRes.body.activated_at), true, Boolean(launchRes.body.activated_at));
    test('Activation: activated_by is repKA', launchRes.body.activated_by === repKA.id, repKA.id, launchRes.body.activated_by);

    // Duplicate launch is idempotent
    const dupeLaunch = await request('POST', `/api/marketing/${cId}/launch`, {}, repKA);
    test('Activation: Duplicate launch is idempotent', dupeLaunch.status === 200 && dupeLaunch.body.already_active, true, dupeLaunch.body.already_active);

    const auditLaunch = db.prepare("SELECT * FROM audit_logs WHERE entity_type='marketing_campaign' AND entity_id=? AND action='marketing_campaign_activated'").get(cId);
    test('Audit: Campaign activation audited', Boolean(auditLaunch), true, Boolean(auditLaunch));

    const notifLaunch = db.prepare("SELECT * FROM notifications WHERE type='marketing_campaign_activated' AND user_id=?").get(repKA.id);
    test('Notification: Activation notification sent', Boolean(notifLaunch), true, Boolean(notifLaunch));

    // ------------------------------------------------------------------------
    // Step 9: Expenditure & Spend Logging
    // ------------------------------------------------------------------------
    const badSpend1 = await request('POST', `/api/marketing/${cId}/spend`, { amount: -100 }, repKA);
    test('Spend: Rejects negative amount (400)', badSpend1.status === 400, 400, badSpend1.status);

    const badSpend2 = await request('POST', `/api/marketing/${dummyId}/spend`, { amount: 5000 }, repKA);
    test('Spend: Rejects spend on rejected campaign (409)', badSpend2.status === 409, 409, badSpend2.status);

    // Record spend 1
    const spend1 = await request('POST', `/api/marketing/${cId}/spend`, {
      amount: 20000,
      spend_date: '2026-10-05',
      description: 'Google Search Ads setup and clicks tranche 1',
    }, repKA);
    test('Spend: Tranche 1 recorded (201)', spend1.status === 201, 201, spend1.status);
    test('Spend: Actual spend updated to 20000', spend1.body.campaign.actual_spend === 20000, 20000, spend1.body.campaign.actual_spend);

    // Record spend 2
    const spend2 = await request('POST', `/api/marketing/${cId}/spend`, {
      amount: 15000,
      spend_date: '2026-10-15',
      description: 'Google Display Network retargeting tranche 2',
    }, stateHeadKA);
    test('Spend: Tranche 2 recorded (201)', spend2.status === 201, 201, spend2.status);
    test('Spend: Cumulative actual spend is 35000', spend2.body.campaign.actual_spend === 35000, 35000, spend2.body.campaign.actual_spend);

    // List spends
    const spendsList = await request('GET', `/api/marketing/${cId}/spends`, null, repKA);
    test('Spend: GET /:id/spends returns 2 spend logs', spendsList.body.length === 2, 2, spendsList.body.length);

    // ------------------------------------------------------------------------
    // Step 10: Campaign Brief / Asset File Uploads
    // ------------------------------------------------------------------------
    const boundary = '----TestBoundary' + Date.now();
    const fileContent = 'Creative Brief: Targeting Pouch Packing Machinery Buyers in Karnataka';
    const multipartBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="brief.txt"\r\nContent-Type: text/plain\r\n\r\n`),
      Buffer.from(fileContent),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const uploadRes = await request('POST', `/api/marketing/${cId}/files`, multipartBody, repKA, {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': multipartBody.length,
    });
    test('Files: Upload creative brief succeeds (201)', uploadRes.status === 201, 201, uploadRes.status);
    test('Files: Stored original name', uploadRes.body.original_name === 'brief.txt', 'brief.txt', uploadRes.body.original_name);

    const filesList = await request('GET', `/api/marketing/${cId}/files`, null, repKA);
    test('Files: GET /:id/files lists uploaded brief', filesList.body.length === 1 && filesList.body[0].original_name === 'brief.txt', true, filesList.body.length);

    const downloadRes = await request('GET', `/api/marketing/${cId}/files/${filesList.body[0].id}/download`, null, repKA);
    test('Files: Download succeeds (200)', downloadRes.status === 200, 200, downloadRes.status);
    test('Files: Download content matches uploaded content', downloadRes.raw.includes('Creative Brief: Targeting Pouch Packing'), true, downloadRes.raw.slice(0, 30));

    // ------------------------------------------------------------------------
    // Step 11: Closed-Loop Lead Generation & Attribution
    // ------------------------------------------------------------------------
    // Attribution Method A: Manual lead capture with explicit campaign_id
    const lead1Res = await request('POST', '/api/leads', {
      name: 'Karnataka Spices Corp',
      phone: '9898000001',
      email: 'buyer@karnatakaspices.com',
      company: 'Karnataka Spices Corp',
      // 11 Dec 2026 SE rule: provider sources (Google Ads, Meta…) arrive automatically; a person records the contact
      // channel and names the provider in Source detail. The campaign link still attributes the enquiry.
      source: 'Phone Call',
      source_detail: 'Google Ads - Search Ads Karnataka',
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Bengaluru',
      campaign_id: cId,
    }, repKA);
    test('Attribution: Manual lead created with campaign_id (201)', lead1Res.status === 201, 201, lead1Res.status);
    const l1 = lead1Res.body;
    test('Attribution: lead1 campaign_id matches cId', l1.campaign_id === cId, cId, l1.campaign_id);

    // Attribution Method B: Manual lead capture with source_detail matching campaign UTM tag
    const campaignRow = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(cId);
    const lead2Res = await request('POST', '/api/leads', {
      name: 'Mysuru Namkeen Works',
      phone: '9898000002',
      email: 'procurement@mysurunamkeen.com',
      company: 'Mysuru Namkeen Works',
      source: 'Phone Call', // 11 Dec 2026 SE rule: provider sources are not keyed by hand
      source_detail: campaignRow.utm_campaign,
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Mysuru',
    }, repKA);
    test('Attribution: Auto-linked via matching UTM source_detail', lead2Res.body.campaign_id === cId, cId, lead2Res.body.campaign_id);
    const l2 = lead2Res.body;

    // Attribution Method C: Webhook lead ingestion with campaign matching cId
    const webhookRes = await request('POST', '/api/leads/webhook', {
      name: 'Hubballi Packagers Ltd',
      phone: '9898000003',
      email: 'director@hubballipack.com',
      company: 'Hubballi Packagers Ltd',
      source: 'Google Ads',
      campaign: cId,
      product: 'Auto Pouch Packing Machine',
      state: 'Karnataka',
      city: 'Hubballi',
    }, null, { 'X-Webhook-Secret': 'test-webhook-secret-xyz' });
    test('Attribution: Webhook lead successfully ingested (201)', webhookRes.status === 201, 201, webhookRes.status);
    const l3 = db.prepare('SELECT * FROM leads WHERE id = ?').get(webhookRes.body.lead_id);
    test('Attribution: Webhook lead attributed to campaign_id', l3.campaign_id === cId, cId, l3.campaign_id);

    // ------------------------------------------------------------------------
    // Step 12: Sales Progression & Conversion Tracking
    // ------------------------------------------------------------------------
    // Move Lead 1 to Quoted and generate Quotation
    // The stage becomes Quoted by itself when the quotation is made (owner decision D2, 18 Dec 2026).
    const quoteRes = await request('POST', '/api/quotations', {
      lead_id: l1.id,
      amount: 450000,
      notes: 'Quotation for Model APP-500 Auto Pouch Packer',
      // Line shape the CRM UI sends; the pricing engine reads quantity/unit_price, not qty/rate.
      items: [{ item_name: 'Model APP-500', quantity: 1, unit_price: 450000 }],
    }, repKA);
    test('Progression: Quotation created for attributed lead (201)', quoteRes.status === 201, 201, quoteRes.status);

    // Mark quotation accepted and call win to create won Order
    db.prepare("UPDATE quotations SET status = 'accepted' WHERE id = ?").run(quoteRes.body.id);
    const orderRes = await request('POST', `/api/quotations/${quoteRes.body.id}/win`, {}, repKA);
    test('Progression: Won order created for attributed lead (200)', orderRes.status === 200, 200, orderRes.status);

    // Move Lead 2 to Contacted
    await request('PATCH', `/api/leads/${l2.id}`, { status: 'contacted', reason: 'Customer was spoken to at the event' }, admin);

    // ------------------------------------------------------------------------
    // Step 13: Closed-Loop Analytics & ROI Engine
    // ------------------------------------------------------------------------
    const analyticsRes = await request('GET', `/api/marketing/${cId}/analytics`, null, repKA);
    test('Analytics: Endpoint returns successfully (200)', analyticsRes.status === 200, 200, analyticsRes.status);

    const sum = analyticsRes.body.summary;
    test('Analytics: Total attributed leads count is 3', sum.total_leads === 3, 3, sum.total_leads);
    test('Analytics: Quotations count is 1', sum.quotations_count === 1, 1, sum.quotations_count);
    test('Analytics: Quotations value is 450000', sum.quotations_value === 450000, 450000, sum.quotations_value);
    test('Analytics: Won orders count is 1', sum.won_orders_count === 1, 1, sum.won_orders_count);
    test('Analytics: Won revenue is 450000', sum.won_revenue === 450000, 450000, sum.won_revenue);
    test('Analytics: Actual spend is 35000', sum.actual_spend === 35000, 35000, sum.actual_spend);

    // Check Cost Per Lead (CPL): 35000 / 3 = 11666.67
    const expectedCpl = +(35000 / 3).toFixed(2);
    test('Analytics: CPL calculated accurately', sum.cost_per_lead === expectedCpl, expectedCpl, sum.cost_per_lead);

    // Check Cost Per Acquisition (CPA): 35000 / 1 = 35000
    test('Analytics: CPA calculated accurately', sum.cost_per_acquisition === 35000, 35000, sum.cost_per_acquisition);

    // Check ROAS: 450000 / 35000 = 12.86
    const expectedRoas = +(450000 / 35000).toFixed(2);
    test('Analytics: ROAS calculated accurately', sum.roas === expectedRoas, expectedRoas, sum.roas);

    // Check Conversion Rate: 1 / 3 * 100 = 33.3%
    test('Analytics: Conversion rate calculated accurately', sum.conversion_rate === 33.3, 33.3, sum.conversion_rate);

    // Check Budget Utilization: 35000 / 55000 * 100 = 63.6%
    const expectedUtil = +((35000 / 55000) * 100).toFixed(1);
    test('Analytics: Budget utilization calculated accurately', sum.budget_utilization_pct === expectedUtil, expectedUtil, sum.budget_utilization_pct);

    // ------------------------------------------------------------------------
    // Step 14: Campaign Completion & Post-Mortem
    // ------------------------------------------------------------------------
    // Cannot complete an unapproved/requested campaign
    const unapprovedReq = await request('POST', '/api/marketing', { title: 'Pending Campaign', channel: 'SEO', state: 'Karnataka' }, repKA);
    const completeUnapproved = await request('PATCH', `/api/marketing/${unapprovedReq.body.id}/complete`, {}, repKA);
    test('Completion: Cannot complete requested campaign (409)', completeUnapproved.status === 409, 409, completeUnapproved.status);

    // Complete the active campaign
    const completeRes = await request('PATCH', `/api/marketing/${cId}/complete`, {
      results_notes: 'Exceeded target ROI with ₹4.5L closed revenue against ₹35k spend (12.8x ROAS). Lead quality very high.',
    }, repKA);

    test('Completion: Mark complete succeeds (200)', completeRes.status === 200, 200, completeRes.status);
    test('Completion: Status is completed', completeRes.body.status === 'completed', 'completed', completeRes.body.status);
    test('Completion: completed_at is timestamped', Boolean(completeRes.body.completed_at), true, Boolean(completeRes.body.completed_at));

    // Duplicate complete is idempotent
    const dupeComplete = await request('PATCH', `/api/marketing/${cId}/complete`, {}, repKA);
    test('Completion: Duplicate complete is idempotent', dupeComplete.status === 200 && dupeComplete.body.already_completed, true, dupeComplete.body.already_completed);

    const auditComplete = db.prepare("SELECT * FROM audit_logs WHERE entity_type='marketing_campaign' AND entity_id=? AND action='marketing_campaign_completed'").get(cId);
    test('Audit: Campaign completion audited', Boolean(auditComplete), true, Boolean(auditComplete));

    const notifComplete = db.prepare("SELECT * FROM notifications WHERE type='marketing_campaign_completed' AND user_id=?").get(repKA.id);
    test('Notification: Completion notification sent', Boolean(notifComplete), true, Boolean(notifComplete));

    // ------------------------------------------------------------------------
    // Step 15: Campaign Cancellation Flow
    // ------------------------------------------------------------------------
    const cancelCandidate = await request('POST', '/api/marketing', { title: 'Trade Fair Booth', channel: 'Trade Show', state: 'Karnataka', budget: 80000 }, repKA);
    const cancelRes = await request('POST', `/api/marketing/${cancelCandidate.body.id}/cancel`, {
      reason: 'Event organizers cancelled exhibition due to hall refurbishment',
    }, repKA);
    test('Cancellation: Cancel campaign succeeds (200)', cancelRes.status === 200, 200, cancelRes.status);
    test('Cancellation: Status is cancelled', cancelRes.body.status === 'cancelled', 'cancelled', cancelRes.body.status);

    // ------------------------------------------------------------------------
    // Step 16: Comprehensive Campaign History
    // ------------------------------------------------------------------------
    const histRes = await request('GET', `/api/marketing/${cId}/history`, null, repKA);
    test('History: GET /:id/history succeeds (200)', histRes.status === 200, 200, histRes.status);
    test('History: Timeline contains lifecycle events', histRes.body.timeline.length >= 6, true, histRes.body.timeline.length);
    test('History: Spends array returned in history', histRes.body.spends.length === 2, 2, histRes.body.spends.length);
    test('History: Files array returned in history', histRes.body.files.length === 1, 1, histRes.body.files.length);
    test('History: Audits array returned in history', histRes.body.audits.length >= 4, true, histRes.body.audits.length);

    console.log('\n----------------------------------------');
    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.filter((r) => !r.passed).length;
    console.log(`TOTAL TESTS: ${results.length} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
    console.log('----------------------------------------\n');

    // Write Markdown report
    let md = `# Technopac CRM — Digital Marketing Lifecycle Verification Report\n\n`;
    md += `**Execution Timestamp**: ${new Date().toISOString()}\n`;
    md += `**Run ID**: \`${runId}\`\n`;
    md += `**Database**: \`${dbPath}\`\n\n`;
    md += `## Summary\n\n`;
    md += `- **Total Tests**: ${results.length}\n`;
    md += `- **Passed**: ${passedCount}\n`;
    md += `- **Failed**: ${failedCount}\n\n`;
    md += `## Detailed Test Results\n\n`;
    md += `| Test Name | Expected | Actual | Status |\n`;
    md += `| :--- | :--- | :--- | :--- |\n`;
    results.forEach((r) => {
      md += `| ${r.name} | \`${r.expected}\` | \`${r.actual}\` | ${r.passed ? '✅ PASS' : '❌ FAIL'} |\n`;
    });
    fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, md);

    if (failedCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    cleanup();
  }
}

run().catch((err) => {
  console.error('Test runner fatal error:', err);
  cleanup();
  process.exit(1);
});
