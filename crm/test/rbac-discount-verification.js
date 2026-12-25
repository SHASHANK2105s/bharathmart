/**
 * Comprehensive Verification Suite for:
 * TECHNOPAC CRM — 4-Level RBAC (19+ Roles, 5 Scopes, 21 Modules),
 * Confidential Margin Masking, Customisable % Discount Approval System,
 * Quotation Revision Control, Temporary Delegation, and Spare Part Sales Reports.
 */
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');

const tb = require('./_bootstrap');
tb.setup({ name: 'rbac-discount-verification', isolate: true });

const runId = `RBAC_DISCOUNT_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const projectRoot = require('path').join(__dirname, '..');

const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)

let child;
let baseUrl;
let port;

function request(method, route, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(route, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers['Cookie'] = cookie;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);

    const req = http.request(url, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        let data = raw;
        try { data = JSON.parse(raw); } catch (_) {}
        const setCookie = res.headers['set-cookie'];
        resolve({
          status: res.statusCode,
          data,
          cookie: setCookie ? setCookie.map((c) => c.split(';')[0]).join('; ') : null,
        });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => request('GET', '/api/quotations').then((res) => {
      if (res.status === 401) return resolve();
      if (Date.now() - started > 90000) return reject(new Error('Server did not become ready'));
      setTimeout(check, 100);
    }).catch(() => {
      if (Date.now() - started > 90000) reject(new Error('Server did not become ready'));
      else setTimeout(check, 100);
    });
    check();
  });
}

async function loginAs(email, password) {
  const res = await request('POST', '/api/auth/login', { body: { email, password } });
  assert.strictEqual(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.cookie;
}

function ensureTestUser({ name, email, password, role, tier, access_scope, state, branch, max_discount_pct, manager_id }) {
  const hash = bcrypt.hashSync(password, 8);
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email);
  if (existing) {
    db.prepare(`
      UPDATE users SET
        name = ?, password_hash = ?, role = ?, tier = ?, access_scope = ?,
        state = ?, branch = ?, max_discount_pct = ?, manager_id = ?,
        is_active = 1, account_status = 'active', must_change_password = 0,
        availability_status = 'Active', delegated_to_user_id = NULL,
        delegation_start_at = NULL, delegation_end_at = NULL
      WHERE id = ?
    `).run(name, hash, role, tier, access_scope, state || null, branch || null, max_discount_pct, manager_id || null, existing.id);
    return existing.id;
  }
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, max_discount_pct, manager_id, is_active, account_status, must_change_password, availability_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', 0, 'Active', ?)
  `).run(name, email, hash, role, tier, access_scope, state || null, branch || null, max_discount_pct, manager_id || null, Date.now());
  return Number(info.lastInsertRowid);
}

async function runTests() {
  console.log('=== Starting Technopac RBAC & Discount Approval Verification ===');

  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const PASS = 'TestPass@123';
    const superAdminId = ensureTestUser({
      name: 'Test Super Admin',
      email: 'verify.superadmin@technopac.com',
      password: PASS,
      role: 'admin',
      tier: 'super_admin',
      access_scope: 'all_india',
      max_discount_pct: 100,
    });
    const crmAdminId = ensureTestUser({
      name: 'Test CRM Admin',
      email: 'verify.crmadmin@technopac.com',
      password: PASS,
      role: 'staff',
      tier: 'crm_admin',
      access_scope: 'all_india',
      max_discount_pct: 0,
    });
    const salesHeadId = ensureTestUser({
      name: 'Test Sales Head',
      email: 'verify.saleshead@technopac.com',
      password: PASS,
      role: 'staff',
      tier: 'sales_head',
      access_scope: 'all_india',
      max_discount_pct: 10,
    });
    const stateHeadId = ensureTestUser({
      name: 'Test State Head KA',
      email: 'verify.statehead.ka@technopac.com',
      password: PASS,
      role: 'staff',
      tier: 'state_head',
      access_scope: 'state_wise',
      state: 'Karnataka',
      branch: 'Karnataka',
      max_discount_pct: 7,
      manager_id: salesHeadId,
    });
    const branchHeadId = ensureTestUser({
      name: 'Test Branch Head KA',
      email: 'verify.branchhead.ka@technopac.com',
      password: PASS,
      role: 'staff',
      tier: 'branch_head',
      access_scope: 'branch_wise',
      state: 'Karnataka',
      branch: 'Karnataka',
      max_discount_pct: 5,
      manager_id: stateHeadId,
    });
    const salesEngId = ensureTestUser({
      name: 'Test Sales Engineer KA',
      email: 'verify.se.ka@technopac.com',
      password: PASS,
      role: 'staff',
      tier: 'sales_engineer',
      access_scope: 'self_leads_only',
      state: 'Karnataka',
      branch: 'Karnataka',
      max_discount_pct: 3,
      manager_id: branchHeadId,
    });

    // Ensure today's attendance is checked_in for staff users so active-presence guard is satisfied
    const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    for (const uid of [superAdminId, crmAdminId, salesHeadId, stateHeadId, branchHeadId, salesEngId]) {
      db.prepare(`
        INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks)
        VALUES (?, ?, ?, 'checked_in', ?, '[]')
        ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL
      `).run(uid, today, Date.now(), Date.now());
    }

    // A free port from the OS; the pid-derived port could clash when suites run back to back.
    port = await tb.findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: projectRoot,
      env: { ...process.env, TEST_DB_PATH: dbPath, PORT: String(port), NODE_ENV: 'test', SMTP_HOST: '', WA_ACCESS_TOKEN: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});
    await waitForServer();

    const saCookie = await loginAs('verify.superadmin@technopac.com', PASS);
    const caCookie = await loginAs('verify.crmadmin@technopac.com', PASS);
    const shCookie = await loginAs('verify.saleshead@technopac.com', PASS);
    const sthCookie = await loginAs('verify.statehead.ka@technopac.com', PASS);
    const bhCookie = await loginAs('verify.branchhead.ka@technopac.com', PASS);
    const seCookie = await loginAs('verify.se.ka@technopac.com', PASS);

    // 1. Verify 19+ Roles & 21 Modules RBAC Matrix
    const rbacRes = await request('GET', '/api/settings/rbac-matrix', { cookie: saCookie });
    assert.strictEqual(rbacRes.status, 200);
    assert.ok(rbacRes.data.roles.length >= 19, 'Expected at least 19 roles in RBAC catalog');
    assert.strictEqual(rbacRes.data.modules.length, 32, 'Expected 32 CRM modules (5 Dec 2026: + Scheduled Report Delivery, Incentive Review, Incentive Approval, Payroll Verification; 3 Dec 2026: + Change Enquiry Stage, Vendor financials, Stock valuation, Service Engineer Assignment; 5 Dec 2026: + Payment verification, Order financial clearance, Release order to production) in RBAC matrix');
    console.log(`✓ [1/7] 4-Level RBAC Catalog & 21-Module Matrix verified (${rbacRes.data.roles.length} roles, ${rbacRes.data.modules.length} modules)`);

    // 2. Verify Product Price List & Confidential Margin Masking
    const plSuperRes = await request('GET', '/api/settings/price-list', { cookie: saCookie });
    assert.strictEqual(plSuperRes.status, 200);
    assert.ok(plSuperRes.data.items.length > 0, 'Expected seeded price list items');
    assert.ok(plSuperRes.data.items[0].purchase_cost !== null && plSuperRes.data.items[0].purchase_cost > 0, 'Super Admin must see confidential purchase_cost');
    assert.ok(plSuperRes.data.items[0].min_margin_pct !== null && plSuperRes.data.items[0].min_margin_pct > 0, 'Super Admin must see confidential min_margin_pct');

    const plSeRes = await request('GET', '/api/settings/price-list', { cookie: seCookie });
    assert.strictEqual(plSeRes.status, 200);
    assert.strictEqual(plSeRes.data.items[0].purchase_cost, null, 'Sales Engineer must NOT see purchase_cost');
    assert.strictEqual(plSeRes.data.items[0].min_margin_pct, null, 'Sales Engineer must NOT see min_margin_pct');

    const plCaRes = await request('GET', '/api/settings/price-list', { cookie: caCookie });
    // Super Admin audit S4 (doc 2.2 "business-data access must be granted separately"; doc 4 price list row): the CRM
    // Administrator has no price-list permission by default, so the list is refused, not shown with costs masked. Was:
    // assert.strictEqual(plCaRes.status, 200);
    // assert.strictEqual(plCaRes.data.items[0].purchase_cost, null, 'CRM Admin must NOT see confidential purchase_cost');
    assert.strictEqual(plCaRes.status, 403, 'CRM Admin must NOT read the price list unless separately granted');
    console.log('✓ [2/7] Product Price List & Confidential Margin Masking verified');

    // Create a test lead owned by Sales Engineer KA
    const leadId = 'LD-VERIFY-' + Date.now();
    db.prepare(`
      INSERT INTO leads (id, name, phone, email, company, source, product, state, branch, city, status, owner_id, created_at)
      VALUES (?, 'Verify Customer Foods', '9880011223', 'verify@customer.com', 'Verify Foods Pvt Ltd', 'Website / Forms', 'Auto Pouch Packing Machine', 'Karnataka', 'Karnataka', 'Bengaluru', 'contacted', ?, ?)
    `).run(leadId, salesEngId, Date.now());

    // D-B (P17): this section is about discount tiers, not hand-typed items, so its item is put on the
    // price list at the same price (totals unchanged). Added after the seeded price-list checks above.
    // Hand-typed approval is covered by hand-typed-approval-verification.js.
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('RBAC-APPM', 'Auto Pouch Packing Machine', 500000, Date.now());
    // 3. Verify Section 3.4 Discount Scenarios 1 to 5 + Mandatory Reason Check
    // 3a: Discount > 0 without reason -> 400
    const noReasonRes = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 2,
        gst_pct: 18,
      },
    });
    assert.strictEqual(noReasonRes.status, 400, 'Expected 400 when discount_pct > 0 and discount_reason is missing');

    // Scenario 1: 2% discount (<= 3% Sales Engineer limit) -> auto-approved
    const q2Res = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 2,
        gst_pct: 18,
        discount_reason: 'Standard repeat client courtesy discount',
      },
    });
    assert.strictEqual(q2Res.status, 201);
    assert.strictEqual(q2Res.data.approval_status, 'approved', 'Scenario 1 (2% discount) should be auto-approved');
    assert.strictEqual(q2Res.data.gross_amount, 500000);
    assert.strictEqual(q2Res.data.discount_amount, 10000);
    assert.strictEqual(q2Res.data.net_amount, 490000);
    assert.strictEqual(q2Res.data.gst_amount, 88200);
    assert.strictEqual(q2Res.data.total_amount, 578200);

    // Scenario 2: 4% discount (> 3%, <= 5%) -> routes to branch_head
    const q4Res = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 4,
        gst_pct: 18,
        discount_reason: 'Competitor price match in Bengaluru',
      },
    });
    assert.strictEqual(q4Res.status, 201);
    assert.strictEqual(q4Res.data.approval_status, 'pending');
    assert.strictEqual(q4Res.data.required_approver_tier, 'branch_head');

    // Verify sending a pending-approval quote is blocked (409)
    const sendBlockedRes = await request('POST', `/api/quotations/${q4Res.data.id}/send`, {
      cookie: seCookie,
      body: { channel: 'WhatsApp' },
    });
    assert.strictEqual(sendBlockedRes.status, 409, 'Sending a pending-approval quote must be blocked with 409');

    // Scenario 3: 6% discount (> 5%, <= 7%) -> routes to state_head
    const q6Res = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 6,
        gst_pct: 18,
        discount_reason: 'Strategic regional account acquisition',
      },
    });
    assert.strictEqual(q6Res.status, 201);
    assert.strictEqual(q6Res.data.approval_status, 'pending');
    assert.strictEqual(q6Res.data.required_approver_tier, 'state_head');

    // Scenario 4: 8% discount (> 7%, <= 10%) -> routes to sales_head
    const q8Res = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 8,
        gst_pct: 18,
        discount_reason: 'Multi-line corporate contract negotiation',
      },
    });
    assert.strictEqual(q8Res.status, 201);
    assert.strictEqual(q8Res.data.approval_status, 'pending');
    assert.strictEqual(q8Res.data.required_approver_tier, 'sales_head');

    // Scenario 5: 12% discount (> 10%) -> routes to super_admin
    const q12Res = await request('POST', '/api/quotations', {
      cookie: seCookie,
      body: {
        lead_id: leadId,
        item: 'Auto Pouch Packing Machine',
        base_selling_price: 500000,
        quantity: 1,
        discount_pct: 12,
        gst_pct: 18,
        discount_reason: 'Flagship exhibition demo unit clearance',
      },
    });
    assert.strictEqual(q12Res.status, 201);
    assert.strictEqual(q12Res.data.approval_status, 'pending');
    assert.strictEqual(q12Res.data.required_approver_tier, 'super_admin');
    console.log('✓ [3/7] All 5 Discount Routing Scenarios (2%, 4%, 6%, 8%, 12%) & Send Block verified');

    // 4. Verify Self-Approval Prevention, Insufficient Authority Rejection, and Approve-with-Lower-Discount
    // 4a: Branch Head (5% max) tries to approve 6% quote -> 403
    const bhOverLimit = await request('POST', `/api/quotations/${q6Res.data.id}/discount-decision`, {
      cookie: bhCookie,
      body: { action: 'approved', comments: 'Trying to approve 6%' },
    });
    assert.strictEqual(bhOverLimit.status, 403, 'Branch Head (5% limit) must not approve 6% discount');

    // 4b: State Head (7% max) approves 6% quote with lower discount (5%) -> auto-recalculates commercials
    const sthApproveLower = await request('POST', `/api/quotations/${q6Res.data.id}/discount-decision`, {
      cookie: sthCookie,
      body: {
        action: 'approve_lower',
        approved_discount_pct: 5,
        comments: 'Approved at 5% maximum regional margin policy',
      },
    });
    assert.strictEqual(sthApproveLower.status, 200);
    assert.strictEqual(sthApproveLower.data.approval_status, 'approved');
    assert.strictEqual(sthApproveLower.data.discount_pct, 5);
    assert.strictEqual(sthApproveLower.data.approved_discount_pct, 5);
    assert.strictEqual(sthApproveLower.data.discount_amount, 25000);
    assert.strictEqual(sthApproveLower.data.net_amount, 475000);
    assert.strictEqual(sthApproveLower.data.gst_amount, 85500);
    assert.strictEqual(sthApproveLower.data.total_amount, 560500);
    console.log('✓ [4/7] Authority Enforcement & Approve-Lower-Discount Auto-Recalculation verified');

    // 5. Verify Post-Approval Edit Re-Approval Gate & Revision Archiving
    // Give this otherwise single-line quote a second persisted line so revision history proves
    // that every prior line survives, not just the legacy quotation header.
    const q6FirstLine = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number, id LIMIT 1').get(q6Res.data.id);
    assert.ok(q6FirstLine, 'Expected the quotation creation path to persist its first line item');
    db.prepare(`
      INSERT INTO quotation_items (
        quotation_id, line_number, product_code, machine_id, item_name, description,
        product_category, quantity, unit_price, gross_amount, discount_pct,
        discount_amount, net_amount, gst_pct, gst_amount, total_amount,
        unit_cost, margin_pct, created_at
      ) VALUES (?, 2, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      q6Res.data.id, 'REVISION-SECOND-LINE', null, 'Conveyor attachment', 'Revision snapshot fixture',
      q6FirstLine.product_category, 2, 12500, 25000, 5, 1250, 23750, 18, 4275, 28025,
      9000, 28, Date.now()
    );
    const q6LinesBeforeRevision = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number, id').all(q6Res.data.id);
    assert.strictEqual(q6LinesBeforeRevision.length, 2, 'Fixture must contain two saved quotation lines');

    const editApprovedRes = await request('PUT', `/api/quotations/${q6Res.data.id}`, {
      cookie: seCookie,
      body: {
        discount_pct: 7,
        discount_reason: 'Customer requested 7% final closing discount',
        revision_reason: 'Revised discount from 5% to 7% after client negotiation',
      },
    });
    assert.strictEqual(editApprovedRes.status, 200);
    // D4 B1 (16 Oct 2026): approve_lower above now archives the submitted v1 and issues v2, so this
    // edit is v3. Previous expectation (superseded): version_number 2, revRes.data[0] = v1.
    assert.strictEqual(editApprovedRes.data.version_number, 3, 'Version number should increment to 3 (v1 submitted, v2 approved lower, v3 this edit)');
    assert.strictEqual(editApprovedRes.data.approval_status, 'pending', 'Increasing discount after approval must re-trigger pending approval');
    assert.strictEqual(editApprovedRes.data.required_approver_tier, 'state_head');

    const revRes = await request('GET', `/api/quotations/${q6Res.data.id}/revisions`, { cookie: seCookie });
    assert.strictEqual(revRes.status, 200);
    assert.strictEqual(revRes.data.length, 2, 'Expected the submitted v1 and the approved v2 archived in quotation_revisions');
    assert.strictEqual(revRes.data[0].version_number, 2);
    assert.strictEqual(revRes.data[1].version_number, 1);
    assert.strictEqual(revRes.data[1].discount_pct, q6Res.data.discount_pct, 'Archived v1 must keep the originally requested discount');
    assert.strictEqual(revRes.data[0].items.length, 2, 'Archived revision must preserve all prior quotation lines');
    for (const [index, priorLine] of q6LinesBeforeRevision.entries()) {
      assert.strictEqual(revRes.data[0].items[index].item_name, priorLine.item_name, `Revision line ${index + 1} item must remain unchanged`);
      assert.strictEqual(revRes.data[0].items[index].unit_price, priorLine.unit_price, `Revision line ${index + 1} price must remain unchanged`);
      assert.strictEqual(revRes.data[0].items[index].quantity, priorLine.quantity, `Revision line ${index + 1} quantity must remain unchanged`);
      assert.strictEqual(revRes.data[0].items[index].discount_pct, priorLine.discount_pct, `Revision line ${index + 1} discount must remain unchanged`);
      assert.ok(!Object.prototype.hasOwnProperty.call(revRes.data[0].items[index], 'unit_cost'), 'Sales Engineer revision history must mask confidential unit cost');
      assert.ok(!Object.prototype.hasOwnProperty.call(revRes.data[0].items[index], 'margin_pct'), 'Sales Engineer revision history must mask confidential margin');
    }
    assert.strictEqual(revRes.data[0].total_amount, 560500, 'Revision header must preserve the prior quotation total');

    // Inject a line-item write failure after the route has started persisting the revision.
    // The quote header, approval row, archived revision and current items must all roll back.
    const q6BeforeRollback = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q6Res.data.id);
    const q6ItemsBeforeRollback = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number, id').all(q6Res.data.id);
    const q6RevisionCountBeforeRollback = db.prepare('SELECT COUNT(*) AS n FROM quotation_revisions WHERE quotation_id = ?').get(q6Res.data.id).n;
    const q6ApprovalCountBeforeRollback = db.prepare('SELECT COUNT(*) AS n FROM quotation_discount_approvals WHERE quotation_id = ?').get(q6Res.data.id).n;
    db.exec(`
      CREATE TRIGGER reject_revision_line BEFORE INSERT ON quotation_items
      WHEN NEW.item_name = 'Rollback Test Failure'
      BEGIN SELECT RAISE(ABORT, 'injected quotation line failure'); END;
    `);
    const failedRevisionRes = await request('PUT', `/api/quotations/${q6Res.data.id}`, {
      cookie: seCookie,
      body: {
        items: [{ item_name: 'Rollback Test Failure', product_category: 'Packaging Machine', quantity: 1, unit_price: 480000, discount_pct: 7, gst_pct: 18 }],
        discount_reason: 'Injected persistence rollback regression',
        revision_reason: 'Rollback test must leave the current quotation untouched',
      },
    });
    db.exec('DROP TRIGGER IF EXISTS reject_revision_line');
    assert.strictEqual(failedRevisionRes.status, 500, 'Injected quotation item persistence failure must return an error');
    const q6AfterRollback = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q6Res.data.id);
    const q6ItemsAfterRollback = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number, id').all(q6Res.data.id);
    assert.strictEqual(q6AfterRollback.version_number, q6BeforeRollback.version_number, 'Failed revision must not increment quotation version');
    assert.strictEqual(q6AfterRollback.discount_pct, q6BeforeRollback.discount_pct, 'Failed revision must not change quotation header terms');
    assert.deepStrictEqual(q6ItemsAfterRollback, q6ItemsBeforeRollback, 'Failed revision must preserve all current line items');
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM quotation_revisions WHERE quotation_id = ?').get(q6Res.data.id).n, q6RevisionCountBeforeRollback, 'Failed revision must not leave a partial history row');
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM quotation_discount_approvals WHERE quotation_id = ?').get(q6Res.data.id).n, q6ApprovalCountBeforeRollback, 'Failed revision must not leave a partial approval row');
    console.log('✓ [5a] Quotation revision failure rolls header, items, revision history, and approval history back atomically');
    console.log('✓ [5/7] Post-Approval Edit Re-Approval Gate & Revision History (v1 -> v2) verified');

    // 6. Verify Temporary Authority Delegation (Sales Head delegates 10% limit to Branch Head)
    const delSetRes = await request('POST', `/api/auth/users/${salesHeadId}/delegate`, {
      cookie: saCookie,
      body: {
        delegated_to_user_id: branchHeadId,
        valid_from: '2020-01-01',
        valid_to: '2030-12-31',
      },
    });
    assert.strictEqual(delSetRes.status, 200);

    // Now Branch Head (with delegated Sales Head 10% authority) can approve the 8% discount quote!
    const bhDelegatedApprove = await request('POST', `/api/quotations/${q8Res.data.id}/discount-decision`, {
      cookie: bhCookie,
      body: {
        action: 'approved',
        comments: 'Approved under delegated Sales Head authority',
      },
    });
    assert.strictEqual(bhDelegatedApprove.status, 200, `Delegated approval failed: ${JSON.stringify(bhDelegatedApprove.data)}`);
    assert.strictEqual(bhDelegatedApprove.data.approval_status, 'approved');

    // Revoke delegation
    const delRevokeRes = await request('DELETE', `/api/auth/users/${salesHeadId}/delegate`, { cookie: saCookie });
    assert.strictEqual(delRevokeRes.status, 200);
    console.log('✓ [6/7] Temporary Delegation of Approval Authority (Set, Exercise, Revoke) verified');

    // 7. Verify Spare Part Sales Revenue Report & Discount Approvals Analytics Report
    const spareRepRes = await request('GET', '/api/reports/spare-sales', { cookie: saCookie });
    assert.strictEqual(spareRepRes.status, 200);
    assert.ok(spareRepRes.data.total_spare_revenue !== undefined, 'Expected total_spare_revenue in /api/reports/spare-sales');

    const discRepRes = await request('GET', '/api/reports/discount-approvals', { cookie: saCookie });
    assert.strictEqual(discRepRes.status, 200);
    assert.ok(discRepRes.data.total_discounted_quotations >= 4, 'Expected discounted quotes in /api/reports/discount-approvals');
    console.log('✓ [7/7] Spare Part Sales Revenue Report & Discount Approval Analytics verified');

    console.log('\n🎉 ALL RBAC, PRICE LIST, DISCOUNT ROUTING, DELEGATION & REVISION TESTS PASSED!');
  } finally {
    if (child && !child.killed) {
      try { child.kill('SIGTERM'); } catch (_) {}
    }
    try { db.close(); } catch (_) {}
  }
}

runTests().catch((err) => {
  console.error('❌ Verification failed:', err);
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch (_) {}
  }
  process.exit(1);
});

