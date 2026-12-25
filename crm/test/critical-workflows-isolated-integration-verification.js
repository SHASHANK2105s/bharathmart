'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'technopac-isolated-route-integration-key';
process.env.UPLOAD_DIR = path.join(require('os').tmpdir(), 'technopac-isolated-route-test-uploads');

const db = new Database(':memory:');
require('../db/statement-cache').install(db); // the real db module adds statement reuse and db.memo
db.pragma('foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((entry) => entry.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

[
  ['account_status', "TEXT NOT NULL DEFAULT 'active'"],
  ['employee_code', 'TEXT'],
  ['max_discount_pct', 'REAL'],
  ['financial_approval_limit', 'REAL'],
  ['action_permissions', 'TEXT'],
  ['mobile_access', 'INTEGER NOT NULL DEFAULT 1'],
  ['export_allowed', 'INTEGER NOT NULL DEFAULT 0'],
  ['mfa_required', 'INTEGER NOT NULL DEFAULT 0'],
  ['delegated_to_user_id', 'INTEGER'],
  ['delegation_start_at', 'INTEGER'],
  ['delegation_end_at', 'INTEGER'],
  ['branch_id', 'INTEGER'],
  ['assigned_branch_ids', 'TEXT'],
].forEach(([column, definition]) => ensureColumn('users', column, definition));
[
  ['external_lead_id', 'TEXT'],
  ['dealer_id', 'TEXT'],
  ['pincode', 'TEXT'],
  ['area', 'TEXT'],
  ['preferred_language', 'TEXT'],
].forEach(([column, definition]) => ensureColumn('leads', column, definition));

db.nextSequentialId = (table, prefix) => {
  const rows = db.prepare(`SELECT id FROM ${table} WHERE id LIKE ?`).all(`${prefix}%`);
  const max = rows.reduce((highest, row) => {
    const suffix = String(row.id).slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(highest, Number(suffix)) : highest;
  }, 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
};

const dbModulePath = require.resolve('../db');
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: db,
};

const rbac = require('../services/rbac-discount-engine');
const auth = require('../middleware/auth');
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/quotations', require('../routes/quotations'));
app.use('/api/orders', require('../routes/orders'));
const webhookRouter = require('../routes/webhook');
app.use('/api/leads/webhook', webhookRouter);
app.use((err, req, res, next) => {
  console.error('[isolated integration route error]', err.message);
  res.status(500).json({ error: 'Unexpected test route error' });
});

const results = [];
function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function addUser({ name, email, tier, role = 'staff', scope = 'all_india', state = null, maxDiscount = null }) {
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch,
      max_discount_pct, is_active, must_change_password, created_at)
    VALUES (?, ?, 'test-only', ?, ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(name, email, role, tier, scope, state, state, maxDiscount, Date.now());
  return Number(result.lastInsertRowid);
}

function addLead(id, ownerId) {
  db.prepare(`
    INSERT INTO leads (id, name, company, state, city, branch, product, status, owner_id, created_at)
    VALUES (?, 'Isolated Workflow Customer', 'Integration Test Co', 'Karnataka', 'Bengaluru',
      'Karnataka', 'Processing Machine', 'assigned', ?, ?)
  `).run(id, ownerId, Date.now());
}

function addQuote(id, leadId, ownerId, requiredApproverTier, discountPct = 12) {
  const amount = 500000;
  db.prepare(`
    INSERT INTO quotations (
      id, lead_id, item, amount, status, created_by, approval_status,
      required_approver_tier, current_approver_tier, discount_pct, discount_amount,
      gross_amount, net_amount, total_amount, version_number, created_at, updated_at
    ) VALUES (?, ?, 'Processing Machine', ?, 'draft', ?, 'pending', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id, leadId, String(amount), ownerId, requiredApproverTier, requiredApproverTier,
    discountPct, amount * discountPct / 100, amount, amount * (1 - discountPct / 100),
    amount * (1 - discountPct / 100) * 1.18, Date.now(), Date.now()
  );
}

function addInstallationOrder(id, leadId, engineerId, overrides = {}) {
  const values = {
    dispatch_status: 'dispatched',
    installation_status: 'scheduled',
    installation_engineer_id: engineerId,
    installation_started_at: Date.now(),
    installation_customer_signoff_at: Date.now(),
    ...overrides,
  };
  db.prepare(`
    INSERT INTO orders (
      id, lead_id, item, stage, dispatch_status, installation_status,
      installation_engineer_id, installation_started_at, installation_customer_signoff_at,
      order_date, updated_at
    ) VALUES (?, ?, 'Processing Machine', 'Installation', ?, ?, ?, ?, ?, ?, ?)
  `).run(id, leadId, values.dispatch_status, values.installation_status,
    values.installation_engineer_id, values.installation_started_at,
    values.installation_customer_signoff_at, Date.now(), Date.now());
}

function tokenFor(userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  return jwt.sign({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    tier: user.tier,
    access_scope: user.access_scope,
    state: user.state,
    branch: user.branch,
  }, auth.SECRET, { expiresIn: '5m' });
}

async function request(baseUrl, userId, method, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Cookie: `tp_token=${tokenFor(userId)}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed = null;
  try { parsed = await response.json(); } catch (_) {}
  return { status: response.status, body: parsed };
}

async function run() {
  rbac.initRbacAndDiscountTables();
  const superAdminId = addUser({
    name: 'Isolated Super Admin',
    email: 'superadmin.integration@example.invalid',
    tier: 'super_admin',
    role: 'admin',
    maxDiscount: 100,
  });
  const engineerId = addUser({
    name: 'Isolated Sales Engineer',
    email: 'salesengineer.integration@example.invalid',
    tier: 'sales_engineer',
    scope: 'self_leads_only',
    state: 'Karnataka',
    maxDiscount: 0,
  });
  const branchHeadId = addUser({
    name: 'Isolated Branch Head',
    email: 'branchhead.integration@example.invalid',
    tier: 'branch_head',
    scope: 'all_india',
    state: 'Karnataka',
    maxDiscount: 5,
  });
  const serviceEngineerId = addUser({
    name: 'Isolated Service Engineer',
    email: 'serviceengineer.integration@example.invalid',
    tier: 'service_engineer',
    scope: 'self_leads_only',
    state: 'Karnataka',
  });
  const productionId = addUser({
    name: 'Isolated Production User',
    email: 'production.integration@example.invalid',
    tier: 'production',
    scope: 'all_india',
  });
  const otherServiceEngineerId = addUser({
    name: 'Other Isolated Service Engineer',
    email: 'otherservice.integration@example.invalid',
    tier: 'service_engineer',
    scope: 'self_leads_only',
    state: 'Karnataka',
  });
  addUser({
    name: 'Isolated Sales Engineer',
    email: 'salesengineer.lead.integration@example.invalid',
    tier: 'sales_engineer',
    scope: 'self_leads_only',
    state: 'Karnataka',
  });

  addLead('ENQ-INT-QUOTE', engineerId);
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
    .run('integration_credentials', JSON.stringify({
      linkedin_lead_gen_token: 'isolated-test-linkedin-token',
    }), Date.now());
  addQuote('QT-INT-APPROVED', 'ENQ-INT-QUOTE', engineerId, 'super_admin');
  addQuote('QT-INT-LOWER', 'ENQ-INT-QUOTE', engineerId, 'super_admin');
  addQuote('QT-INT-BRANCH', 'ENQ-INT-QUOTE', engineerId, 'branch_head', 2);
  addQuote('QT-INT-REJECT', 'ENQ-INT-QUOTE', engineerId, 'super_admin');

  addLead('ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-SUCCESS', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-ROLLBACK', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-CONFLICT', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-INVALID', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-UNSCHEDULED', 'ENQ-INT-INSTALL', serviceEngineerId, {
    installation_status: 'pending',
  });
  addInstallationOrder('ORD-INT-NO-DISPATCH', 'ENQ-INT-INSTALL', serviceEngineerId, {
    dispatch_status: 'pending',
  });
  addInstallationOrder('ORD-INT-NOT-STARTED', 'ENQ-INT-INSTALL', serviceEngineerId, {
    installation_started_at: null,
  });
  addInstallationOrder('ORD-INT-NO-SIGNOFF', 'ENQ-INT-INSTALL', serviceEngineerId, {
    installation_customer_signoff_at: null,
  });
  addInstallationOrder('ORD-INT-NO-SERIAL', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-UNAUTHORIZED', 'ENQ-INT-INSTALL', serviceEngineerId);
  addInstallationOrder('ORD-INT-OTHER', 'ENQ-INT-INSTALL', serviceEngineerId);
  db.prepare(`
    INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, status, created_at, updated_at)
    VALUES ('MCH-INT-EXISTING', 'TP-INT-TAKEN', 'Existing Machine', 'ENQ-INT-INSTALL',
      'ORD-INT-OTHER', 'active', ?, ?)
  `).run(Date.now(), Date.now());
  db.exec(`
    CREATE TRIGGER fail_installation_completion
    BEFORE UPDATE OF installation_status ON orders
    WHEN OLD.id = 'ORD-INT-ROLLBACK' AND NEW.installation_status = 'completed'
    BEGIN SELECT RAISE(ABORT, 'integration rollback probe'); END;
  `);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const productionQueue = await request(baseUrl, productionId, 'GET', '/api/orders/production-queue');
    check('Production user with production-QC view permission can open the production queue',
      productionQueue.status === 200, String(productionQueue.status));
    rbac.setPermissionMatrix({ production: { production_qc: [] } }, superAdminId);
    const deniedProductionQueue = await request(baseUrl, productionId, 'GET', '/api/orders/production-queue');
    check('Production queue is denied when its matrix view permission is removed',
      deniedProductionQueue.status === 403, String(deniedProductionQueue.status));
    rbac.setPermissionMatrix({ production: { production_qc: ['V', 'C', 'E', 'A'] } }, superAdminId);

    rbac.setPermissionMatrix({ production: { production_qc: ['V'] } }, superAdminId);
    const deniedProductionApproval = await request(baseUrl, productionId, 'PATCH',
      '/api/orders/ORD-INT-SUCCESS/approvals/machine_approval', { status: 'approved' });
    check('Production approval mutation is denied without matrix edit/approve rights',
      deniedProductionApproval.status === 403, String(deniedProductionApproval.status));
    rbac.setPermissionMatrix({ production: { production_qc: ['V', 'C', 'E', 'A'] } }, superAdminId);
    check('Production-QC approve permission is restored in the matrix',
      rbac.checkModulePermission(db.prepare('SELECT * FROM users WHERE id = ?').get(productionId), 'production_qc', 'A'),
      JSON.stringify(rbac.getPermissionMatrix().production.production_qc));
    const allowedProductionApproval = await request(baseUrl, productionId, 'PATCH',
      '/api/orders/ORD-INT-SUCCESS/approvals/machine_approval', { status: 'approved' });
    check('Production approval remains available when matrix approval rights are granted',
      allowedProductionApproval.status === 200 &&
        db.prepare("SELECT status FROM order_approval_stages WHERE order_id = ? AND item = 'machine_approval'")
          .get('ORD-INT-SUCCESS')?.status === 'approved',
      `${allowedProductionApproval.status}/${allowedProductionApproval.body?.error || ''}`);

    const missingReason = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-APPROVED/discount-decision', { action: 'approved' });
    check('Super Admin approval without a reason returns 400 and leaves approval pending',
      missingReason.status === 400 &&
        db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get('QT-INT-APPROVED').approval_status === 'pending',
      String(missingReason.status));
    const blankReason = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-APPROVED/discount-decision', { action: 'approved', reason: '   ' });
    check('Whitespace-only Super Admin approval reason is rejected', blankReason.status === 400, String(blankReason.status));
    const unauthorizedApproval = await request(baseUrl, engineerId, 'POST',
      '/api/quotations/QT-INT-APPROVED/discount-decision', { action: 'approved', reason: 'Not authorized' });
    check('Sales Engineer cannot approve a Super Admin-routed quotation',
      unauthorizedApproval.status === 403, String(unauthorizedApproval.status));

    const approved = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-APPROVED/discount-decision', {
        action: 'approved',
        reason: 'Reviewed commercial exception',
      });
    const approvedHistory = db.prepare(`
      SELECT remarks FROM quotation_discount_approvals
      WHERE quotation_id = ? AND action = 'approved' ORDER BY id DESC LIMIT 1
    `).get('QT-INT-APPROVED');
    const approvedAudit = db.prepare(`
      SELECT details FROM audit_logs
      WHERE entity_type = 'quotation' AND entity_id = ? AND action = 'quotation_approved'
      ORDER BY id DESC LIMIT 1
    `).get('QT-INT-APPROVED');
    check('Super Admin approval reason is retained in approval history and audit details',
      approved.status === 200 &&
        approvedHistory?.remarks === 'Reviewed commercial exception' &&
        JSON.parse(approvedAudit?.details || '{}').remarks === 'Reviewed commercial exception',
      `${approved.status}/${approvedHistory?.remarks}/${approvedAudit?.details}`);

    const lowerMissing = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-LOWER/discount-decision', {
        action: 'approve_lower',
        approved_discount_pct: 10,
      });
    check('Super Admin lower-discount approval without a reason is rejected',
      lowerMissing.status === 400 &&
        db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get('QT-INT-LOWER').approval_status === 'pending',
      String(lowerMissing.status));
    const lowerApproved = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-LOWER/discount-decision', {
        action: 'approve_lower',
        approved_discount_pct: 10,
        reason: 'Approved at a lower discount after margin review',
      });
    const lowerHistory = db.prepare(`
      SELECT remarks FROM quotation_discount_approvals
      WHERE quotation_id = ? AND action = 'approve_lower' ORDER BY id DESC LIMIT 1
    `).get('QT-INT-LOWER');
    const lowerAudit = db.prepare(`
      SELECT details FROM audit_logs
      WHERE entity_type = 'quotation' AND entity_id = ? AND action = 'quotation_approved_lower_discount'
      ORDER BY id DESC LIMIT 1
    `).get('QT-INT-LOWER');
    check('Super Admin lower-discount reason is retained in approval history and audit details',
      lowerApproved.status === 200 &&
        lowerHistory?.remarks === 'Approved at a lower discount after margin review' &&
        JSON.parse(lowerAudit?.details || '{}').remarks === 'Approved at a lower discount after margin review',
      `${lowerApproved.status}/${lowerHistory?.remarks}/${lowerAudit?.details}`);

    const branchApproval = await request(baseUrl, branchHeadId, 'POST',
      '/api/quotations/QT-INT-BRANCH/discount-decision', { action: 'approved' });
    check('Branch Head approval keeps existing no-reason behavior',
      branchApproval.status === 200, `${branchApproval.status}/${branchApproval.body?.error || ''}`);
    const rejectionWithoutReason = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-REJECT/discount-decision', { action: 'rejected' });
    check('Existing rejection reason validation remains enforced',
      rejectionWithoutReason.status === 400, String(rejectionWithoutReason.status));
    const rejectionWithReason = await request(baseUrl, superAdminId, 'POST',
      '/api/quotations/QT-INT-REJECT/discount-decision', {
        action: 'rejected',
        reason: 'Commercial terms were not accepted',
      });
    check('Super Admin rejection with a reason remains available',
      rejectionWithReason.status === 200, String(rejectionWithReason.status));

    const successfulInstall = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-SUCCESS/installation/complete', {
        machine_serial_number: 'TP-INT-SERIAL-001',
      });
    const machine = db.prepare('SELECT * FROM machines WHERE order_id = ?').get('ORD-INT-SUCCESS');
    const warranty = machine && db.prepare('SELECT * FROM warranties WHERE machine_id = ?').get(machine.id);
    check('Installation completion creates the order-linked machine and active warranty',
      successfulInstall.status === 200 &&
        machine?.serial_number === 'TP-INT-SERIAL-001' &&
        machine.customer_lead_id === 'ENQ-INT-INSTALL' &&
        warranty?.status === 'Active' &&
        warranty.start_date === successfulInstall.body.installation_completed_at,
      `${successfulInstall.status}/${machine?.id}/${warranty?.id}`);
    const duplicateInstall = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-SUCCESS/installation/complete', {});
    check('Repeated installation completion is idempotent and does not duplicate records',
      duplicateInstall.status === 200 && duplicateInstall.body.already_completed === true &&
        db.prepare('SELECT COUNT(*) AS n FROM machines WHERE order_id = ?').get('ORD-INT-SUCCESS').n === 1 &&
        db.prepare('SELECT COUNT(*) AS n FROM warranties WHERE machine_id = ?').get(machine.id).n === 1,
      String(duplicateInstall.status));

    const serialConflict = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-CONFLICT/installation/complete', { machine_serial_number: 'TP-INT-TAKEN' });
    check('A serial already assigned to another machine returns 409 without completing installation',
      serialConflict.status === 409 &&
        db.prepare('SELECT installation_status FROM orders WHERE id = ?').get('ORD-INT-CONFLICT').installation_status === 'scheduled',
      String(serialConflict.status));
    const invalidSerial = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-INVALID/installation/complete', { machine_serial_number: 12345 });
    check('Non-text physical serial input is rejected before writes',
      invalidSerial.status === 400 &&
        db.prepare('SELECT COUNT(*) AS n FROM machines WHERE order_id = ?').get('ORD-INT-INVALID').n === 0,
      String(invalidSerial.status));
    const invalidLength = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-INVALID/installation/complete', { machine_serial_number: 'S'.repeat(121) });
    check('Overlong physical serial input is rejected before writes', invalidLength.status === 400, String(invalidLength.status));
    const unscheduled = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-UNSCHEDULED/installation/complete', {});
    check('Installation cannot complete before it is scheduled', unscheduled.status === 409, String(unscheduled.status));
    const undispatched = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-NO-DISPATCH/installation/complete', {});
    check('Installation cannot complete before dispatch is recorded', undispatched.status === 409, String(undispatched.status));
    const notStarted = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-NOT-STARTED/installation/complete', {});
    check('Assigned engineer must start installation before completion', notStarted.status === 409, String(notStarted.status));
    const noSignoff = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-NO-SIGNOFF/installation/complete', {});
    check('Assigned engineer must record customer sign-off before completion', noSignoff.status === 409, String(noSignoff.status));
    const unauthorizedInstall = await request(baseUrl, otherServiceEngineerId, 'POST',
      '/api/orders/ORD-INT-UNAUTHORIZED/installation/complete', {});
    check('Unassigned service engineer cannot complete another engineer installation',
      unauthorizedInstall.status === 403, `${unauthorizedInstall.status}/${unauthorizedInstall.body?.error || ''}`);

    const rollbackResponse = await request(baseUrl, serviceEngineerId, 'POST',
      '/api/orders/ORD-INT-ROLLBACK/installation/complete', {});
    check('Database failure rolls back installation, machine and warranty writes',
      rollbackResponse.status === 500 &&
        db.prepare('SELECT installation_status FROM orders WHERE id = ?').get('ORD-INT-ROLLBACK').installation_status === 'scheduled' &&
        db.prepare('SELECT COUNT(*) AS n FROM machines WHERE order_id = ?').get('ORD-INT-ROLLBACK').n === 0 &&
        db.prepare('SELECT COUNT(*) AS n FROM audit_logs WHERE entity_id = ? AND action = ?').get('ORD-INT-ROLLBACK', 'installation_completed').n === 0,
      String(rollbackResponse.status));

    const noSerialInstall = await request(baseUrl, serviceEngineerId, 'POST',
        '/api/orders/ORD-INT-NO-SERIAL/installation/complete', {});
    const noSerialMachine = db.prepare('SELECT * FROM machines WHERE order_id = ?').get('ORD-INT-NO-SERIAL');
    check('Successful installation without a supplied serial does not fabricate one',
        noSerialInstall.status === 200 && noSerialMachine && noSerialMachine.serial_number === null,
        `${noSerialInstall.status}/${noSerialMachine?.serial_number}`);

    const indiaMartPayload = [{
      UNIQUE_QUERY_ID: 'INDIAMART-ISOLATED-001',
      SENDER_NAME: 'IndiaMART Integration Prospect',
      SENDER_MOBILE: '919877001122',
      SENDER_EMAIL: 'indiamart.integration@example.invalid',
      SENDER_COMPANY: 'IndiaMART Test Company',
      SENDER_STATE: 'Karnataka',
      SENDER_CITY: 'Bengaluru',
      QUERY_PRODUCT_NAME: 'Packaging Machine',
    }];
    const firstPoll = await webhookRouter.executeIndiaMartPoll({
      apiKey: 'isolated-test-key',
      mockResponse: indiaMartPayload,
    });
    check('IndiaMART mock poll ingests a new enquiry without external network access',
      firstPoll.success && firstPoll.polled === 1 && firstPoll.created === 1 &&
        db.prepare('SELECT COUNT(*) AS n FROM leads WHERE external_lead_id = ?').get('INDIAMART-ISOLATED-001').n === 1,
      `${firstPoll.polled}/${firstPoll.created}`);
    const repeatedPoll = await webhookRouter.executeIndiaMartPoll({
      apiKey: 'isolated-test-key',
      mockResponse: indiaMartPayload,
    });
    check('IndiaMART poll deduplicates a repeated provider enquiry',
      repeatedPoll.success && repeatedPoll.created === 0 && repeatedPoll.duplicates === 1 &&
        db.prepare('SELECT COUNT(*) AS n FROM leads WHERE external_lead_id = ?').get('INDIAMART-ISOLATED-001').n === 1,
      `${repeatedPoll.created}/${repeatedPoll.duplicates}`);

    const badLinkedInToken = await fetch(`${baseUrl}/api/leads/webhook/linkedin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LinkedIn-Signature': 'incorrect-test-token' },
      body: JSON.stringify({ lead_id: 'LINKEDIN-ISOLATED-001', name: 'Rejected LinkedIn Test' }),
    });
    check('LinkedIn webhook rejects a mismatched configured token', badLinkedInToken.status === 401);
    const goodLinkedInToken = await fetch(`${baseUrl}/api/leads/webhook/linkedin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-LinkedIn-Signature': 'isolated-test-linkedin-token' },
      body: JSON.stringify({
        lead_id: 'LINKEDIN-ISOLATED-001',
        name: 'LinkedIn Test Prospect',
        phone: '919877001133',
        email: 'linkedin.integration@example.invalid',
        company: 'LinkedIn Integration Test Co',
        state: 'Karnataka',
        city: 'Bengaluru',
        product: 'Packaging Machine',
      }),
    });
    check('LinkedIn webhook accepts the configured token and ingests its test payload',
      goodLinkedInToken.status === 201 &&
        db.prepare('SELECT COUNT(*) AS n FROM leads WHERE external_lead_id = ?').get('LINKEDIN-ISOLATED-001').n === 1,
      String(goodLinkedInToken.status));

    db.prepare('UPDATE app_settings SET value = ? WHERE key = ?')
      .run(JSON.stringify({
        linkedin_lead_gen_token: 'isolated-test-linkedin-token',
        alibaba_credentials: {
          app_id: 'isolated-test-app',
          webhook_secret: 'isolated-alibaba-webhook-secret',
        },
      }), 'integration_credentials');
    const unsignedAlibaba = await fetch(`${baseUrl}/api/leads/webhook/alibaba`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rfq: { buyer_name: 'Unsigned Alibaba Test', phone: '919877001144' } }),
    });
    check('Alibaba webhook rejects a missing secret when one is configured', unsignedAlibaba.status === 401);
    const incorrectAlibaba = await fetch(`${baseUrl}/api/leads/webhook/alibaba`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Alibaba-Signature': 'wrong-secret' },
      body: JSON.stringify({ rfq: { buyer_name: 'Incorrect Alibaba Test', phone: '919877001155' } }),
    });
    check('Alibaba webhook rejects a mismatched configured secret', incorrectAlibaba.status === 401);
    const authorizedAlibaba = await fetch(`${baseUrl}/api/leads/webhook/alibaba`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Alibaba-Signature': 'isolated-alibaba-webhook-secret',
      },
      body: JSON.stringify({
        rfq: {
          buyer_name: 'Authorized Alibaba Test',
          rfq_id: 'ALIBABA-ISOLATED-001',
          phone: '919877001166',
          email: 'authorized.alibaba.integration@example.invalid',
        },
      }),
    });
    check('Alibaba webhook accepts the configured secret and ingests the test payload',
      authorizedAlibaba.status === 201 &&
        db.prepare('SELECT COUNT(*) AS n FROM leads WHERE external_lead_id = ?').get('ALIBABA-ISOLATED-001').n === 1,
      String(authorizedAlibaba.status));

    check('Integration harness did not load the protected P18 migration module',
      !require.cache[path.join(__dirname, '..', 'db', 'migration-backups.js')]);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    db.close();
  }

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (passed !== results.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err.stack || err);
  try { db.close(); } catch (_) {}
  process.exitCode = 1;
});
