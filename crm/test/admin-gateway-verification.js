'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'technopac-admin-gateway-isolated-test-key';
process.env.IMAP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

const db = new Database(':memory:');
require('../db/statement-cache').install(db); // the real db module adds statement reuse and db.memo
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((entry) => entry.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

[
  ['account_status', "TEXT NOT NULL DEFAULT 'active'"],
  ['employee_code', 'TEXT'],
  ['department', 'TEXT'],
  ['designation', 'TEXT'],
  ['assigned_cities', 'TEXT'],
  ['assigned_products', 'TEXT'],
  ['dealer_id', 'TEXT'],
  ['max_discount_pct', 'REAL'],
  ['financial_approval_limit', 'REAL'],
  ['action_permissions', 'TEXT'],
  ['mobile_access', 'INTEGER NOT NULL DEFAULT 1'],
  ['export_allowed', 'INTEGER'],
  ['mfa_required', 'INTEGER NOT NULL DEFAULT 0'],
  ['delegated_to_user_id', 'INTEGER'],
  ['delegation_start_at', 'INTEGER'],
  ['delegation_end_at', 'INTEGER'],
  ['delegation_reason', 'TEXT'],
  // 10 Dec 2026: the real database adds these at start-up (nearest-salesman base city, language handover);
  // the user-edit route now reads them, so this in-memory copy needs them too.
  ['base_city', 'TEXT'],
  ['languages', 'TEXT'],
].forEach(([column, definition]) => ensureColumn('users', column, definition));

const dbPath = require.resolve('../db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };

const orderPath = require.resolve('../routes/orders');
require.cache[orderPath] = {
  id: orderPath,
  filename: orderPath,
  loaded: true,
  exports: { pendingApprovalItems: () => [], isFrozen: () => false },
};
const settingsPath = require.resolve('../routes/settings');
require.cache[settingsPath] = {
  id: settingsPath,
  filename: settingsPath,
  loaded: true,
  exports: { getAssignmentRules: () => ({ max_pending_workload: 0 }) },
};

const providerResults = { email: null, whatsapp: null };
const notifyPath = require.resolve('../services/notify');
require.cache[notifyPath] = {
  id: notifyPath,
  filename: notifyPath,
  loaded: true,
  exports: {
    sendEmail: async () => providerResults.email,
    sendWhatsApp: async () => providerResults.whatsapp,
  },
};

const { SECRET } = require('../middleware/auth');
const secretCrypto = require('../services/secret-crypto');
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/admin', require('../routes/admin'));
delete require.cache[settingsPath];
app.use('/api/settings', require('../routes/settings'));
app.use('/api/auth', require('../routes/auth'));
app.use((error, req, res, next) => {
  console.error(`[isolated Admin route error] ${error.message}`);
  res.status(500).json({ error: error.message });
});

const userId = Number(db.prepare(`
  INSERT INTO users (name, email, password_hash, role, tier, access_scope,
    is_active, must_change_password, created_at)
  VALUES ('Admin Test', 'admin-gateway@test.invalid', 'test-only', 'admin',
    'super_admin', 'all_india', 1, 0, ?)
`).run(Date.now()).lastInsertRowid);
const token = jwt.sign({ id: userId }, SECRET, { expiresIn: '5m' });

function request(method, route, sessionToken = token, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const req = http.request({
      host: '127.0.0.1',
      port: server.address().port,
      method,
      path: route,
      headers: {
        ...(sessionToken ? { Cookie: `tp_token=${sessionToken}` } : {}),
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

let total = 0;
let passed = 0;
function check(label, condition, detail = '') {
  total++;
  if (condition) passed++;
  console.log(`${condition ? 'PASS' : 'FAIL'}: ${label}${detail ? ` - ${detail}` : ''}`);
}
function setPermission(tier, moduleKey, actions) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get();
  const matrix = row ? JSON.parse(row.value) : {};
  matrix[tier] = matrix[tier] || {};
  matrix[tier][moduleKey] = actions;
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES ('rbac_permission_matrix', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(JSON.stringify(matrix), userId, Date.now());
}

const server = app.listen(0, '127.0.0.1');

async function run() {
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    providerResults.email = { sent: false, mode: 'log' };
    const emailNotConfigured = await request('POST', '/api/admin/test-email', token, { to: 'test@example.invalid' });
    check('Email log-only test is not reported as successful',
      emailNotConfigured.status === 200 &&
        emailNotConfigured.body.success === false &&
        emailNotConfigured.body.mode === 'log' &&
        emailNotConfigured.body.message.includes('no email was sent'),
      `${emailNotConfigured.status}/${JSON.stringify(emailNotConfigured.body)}`);

    providerResults.email = { sent: true, mode: 'live' };
    const emailSent = await request('POST', '/api/admin/test-email', token, { to: 'test@example.invalid' });
    check('Successful SMTP dispatch is reported as successful',
      emailSent.status === 200 && emailSent.body.success === true && emailSent.body.mode === 'live',
      `${emailSent.status}/${JSON.stringify(emailSent.body)}`);

    providerResults.email = { sent: false, mode: 'log', error: 'SMTP unavailable' };
    const emailFailed = await request('POST', '/api/admin/test-email', token, { to: 'test@example.invalid' });
    check('SMTP failure is reported without a success-shaped fallback',
      emailFailed.status === 200 &&
        emailFailed.body.success === false &&
        emailFailed.body.error === 'SMTP unavailable' &&
        emailFailed.body.message.includes('test failed'),
      `${emailFailed.status}/${JSON.stringify(emailFailed.body)}`);

    providerResults.whatsapp = { sent: false, mode: 'log' };
    const whatsappNotConfigured = await request('POST', '/api/admin/test-whatsapp', token, { to: '+910000000000' });
    check('WhatsApp log-only test is not reported as successful',
      whatsappNotConfigured.status === 200 &&
        whatsappNotConfigured.body.success === false &&
        whatsappNotConfigured.body.mode === 'log' &&
        whatsappNotConfigured.body.message.includes('no message was sent'),
      `${whatsappNotConfigured.status}/${JSON.stringify(whatsappNotConfigured.body)}`);

    providerResults.whatsapp = { sent: true, mode: 'live' };
    const whatsappSent = await request('POST', '/api/admin/test-whatsapp', token, { to: '+910000000000' });
    check('Successful WhatsApp dispatch is reported as successful',
      whatsappSent.status === 200 && whatsappSent.body.success === true && whatsappSent.body.mode === 'live',
      `${whatsappSent.status}/${JSON.stringify(whatsappSent.body)}`);

    providerResults.whatsapp = { sent: false, mode: 'log', error: 'Provider rejected request' };
    const whatsappFailed = await request('POST', '/api/admin/test-whatsapp', token, { to: '+910000000000' });
    check('WhatsApp failure is reported without a success-shaped fallback',
      whatsappFailed.status === 200 &&
        whatsappFailed.body.success === false &&
        whatsappFailed.body.error === 'Provider rejected request' &&
        whatsappFailed.body.message.includes('test failed'),
      `${whatsappFailed.status}/${JSON.stringify(whatsappFailed.body)}`);

    const unauthenticated = await request('POST', '/api/admin/test-email', null, { to: 'test@example.invalid' });
    check('Gateway test endpoints remain protected by Super Admin authentication', unauthenticated.status === 401);

    const integrationSecrets = {
      indiamart_api_key: 'india-test-secret',
      justdial_webhook_secret: 'justdial-test-secret',
      alibaba_credentials: { username: 'test-user', password: 'alibaba-test-secret', webhook_secret: 'alibaba-hook-secret' },
      linkedin_lead_gen_token: 'linkedin-test-secret',
    };
    const integrationUpdate = await request('PATCH', '/api/settings/integrations', token, integrationSecrets);
    const auditEntry = db.prepare(`
      SELECT details FROM audit_logs
      WHERE action = 'settings_changed' AND entity_type = 'app_settings'
        AND entity_id = 'integration_credentials'
      ORDER BY id DESC LIMIT 1
    `).get();
    const auditDetails = JSON.parse(auditEntry?.details || '{}');
    const auditText = JSON.stringify(auditDetails);
    const storedIntegrationCredentials = JSON.parse(
      db.prepare("SELECT value FROM app_settings WHERE key = 'integration_credentials'").get().value
    );
    check('Integration audit records configuration state without storing credentials',
      integrationUpdate.status === 200 &&
        auditDetails.new_value?.indiamart_api_key_configured === true &&
        auditDetails.new_value?.justdial_webhook_secret_configured === true &&
        auditDetails.new_value?.alibaba_credentials_configured === true &&
        auditDetails.new_value?.linkedin_lead_gen_token_configured === true &&
        ![
          integrationSecrets.indiamart_api_key,
          integrationSecrets.justdial_webhook_secret,
          integrationSecrets.alibaba_credentials.password,
          integrationSecrets.alibaba_credentials.webhook_secret,
          integrationSecrets.linkedin_lead_gen_token,
        ].some((secret) => auditText.includes(secret)),
      `${integrationUpdate.status}/${auditText}`);
    check('All integration credentials are encrypted at rest',
      [
        storedIntegrationCredentials.indiamart_api_key,
        storedIntegrationCredentials.justdial_webhook_secret,
        storedIntegrationCredentials.alibaba_credentials,
        storedIntegrationCredentials.linkedin_lead_gen_token,
      ].every((value) => typeof value === 'string' && value.startsWith('enc:v1:')) &&
        storedIntegrationCredentials.alibaba_credentials !== JSON.stringify(integrationSecrets.alibaba_credentials),
      'stored values use enc:v1 ciphertext');

    const integrationSettings = await request('GET', '/api/settings', token);
    const integrationSettingsText = JSON.stringify(integrationSettings.body.integration_config);
    check('Settings API exposes only masked/configured integration state',
      integrationSettings.status === 200 &&
        integrationSettings.body.integrations.alibaba_configured === true &&
        ![
          integrationSecrets.indiamart_api_key,
          integrationSecrets.justdial_webhook_secret,
          integrationSecrets.alibaba_credentials.password,
          integrationSecrets.alibaba_credentials.webhook_secret,
          integrationSecrets.linkedin_lead_gen_token,
        ].some((secret) => integrationSettingsText.includes(secret)));

    process.env.IMAP_ENCRYPTION_KEY = 'invalid-test-key';
    secretCrypto.resetKeyCache();
    const oldIndiaMartCiphertext = storedIntegrationCredentials.indiamart_api_key;
    const missingKeyUpdate = await request('PATCH', '/api/settings/integrations', token, {
      indiamart_api_key: 'must-not-be-stored-in-plaintext',
    });
    const afterMissingKey = JSON.parse(
      db.prepare("SELECT value FROM app_settings WHERE key = 'integration_credentials'").get().value
    );
    check('Missing/invalid encryption key rejects credential updates without plaintext fallback',
      missingKeyUpdate.status === 503 &&
        missingKeyUpdate.body.code === 'INTEGRATION_ENCRYPTION_UNAVAILABLE' &&
        afterMissingKey.indiamart_api_key === oldIndiaMartCiphertext);
    process.env.IMAP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    secretCrypto.resetKeyCache();
    const clientCiphertext = await request('PATCH', '/api/settings/integrations', token, {
      indiamart_api_key: oldIndiaMartCiphertext,
    });
    check('Client-supplied ciphertext cannot bypass server-side encryption',
      clientCiphertext.status === 400 &&
        clientCiphertext.body.error.includes('server-side'));

    db.prepare("UPDATE app_settings SET value = ? WHERE key = 'integration_credentials'")
      .run(JSON.stringify({
        ...storedIntegrationCredentials,
        justdial_webhook_secret: 'enc:v1:corrupted-ciphertext',
      }));
    const invalidCiphertextSettings = await request('GET', '/api/settings', token);
    check('Invalid ciphertext is treated as unavailable and never returned',
      invalidCiphertextSettings.status === 200 &&
        invalidCiphertextSettings.body.integrations.justdial_configured === false &&
        !JSON.stringify(invalidCiphertextSettings.body).includes('corrupted-ciphertext'));

    db.prepare("UPDATE app_settings SET value = ? WHERE key = 'integration_credentials'")
      .run(JSON.stringify(integrationSecrets));
    const legacySettings = await request('GET', '/api/settings', token);
    check('Legacy plaintext credentials remain readable through masked configuration status',
      legacySettings.status === 200 &&
        legacySettings.body.integrations.indiamart_configured === true &&
        !JSON.stringify(legacySettings.body).includes(integrationSecrets.indiamart_api_key));
    const migrateLegacy = await request('PATCH', '/api/settings/integrations', token, {
      linkedin_lead_gen_token: 'rotated-linkedin-test-secret',
    });
    const migratedCredentials = JSON.parse(
      db.prepare("SELECT value FROM app_settings WHERE key = 'integration_credentials'").get().value
    );
    check('Legacy plaintext credentials migrate to ciphertext on the next settings update',
      migrateLegacy.status === 200 &&
        [
          migratedCredentials.indiamart_api_key,
          migratedCredentials.justdial_webhook_secret,
          migratedCredentials.alibaba_credentials,
          migratedCredentials.linkedin_lead_gen_token,
        ].every((value) => typeof value === 'string' && value.startsWith('enc:v1:')));

    const crmAdminId = Number(db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        is_active, must_change_password, created_at)
      VALUES ('CRM Admin Test', 'crm-admin@test.invalid', 'test-only', 'staff',
        'crm_admin', 'all_india', 1, 0, ?)
    `).run(Date.now()).lastInsertRowid);
    const crmAdminToken = jwt.sign({ id: crmAdminId }, SECRET, { expiresIn: '5m' });
    const employeeId = Number(db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        is_active, must_change_password, created_at)
      VALUES ('Employee Test', 'employee@test.invalid', 'test-only', 'staff',
        'sales_engineer', 'self_leads_only', 1, 0, ?)
    `).run(Date.now()).lastInsertRowid);
    const crmCanEditEmployee = await request('PATCH', `/api/auth/users/${employeeId}`, crmAdminToken, {
      department: 'Sales',
    });
    check('CRM Admin with user-role edit permission retains intended employee access',
      crmCanEditEmployee.status === 200 && crmCanEditEmployee.body.department === 'Sales',
      `${crmCanEditEmployee.status}/${crmCanEditEmployee.body.error || ''}`);
    setPermission('crm_admin', 'user_role_management', []);
    const crmDeniedEmployee = await request('PATCH', `/api/auth/users/${employeeId}`, crmAdminToken, {
      department: 'Unauthorized change',
    });
    check('Removing user-role edit permission blocks CRM Admin user updates',
      crmDeniedEmployee.status === 403 &&
        db.prepare('SELECT department FROM users WHERE id = ?').get(employeeId).department === 'Sales',
      `${crmDeniedEmployee.status}/${crmDeniedEmployee.body.error || ''}`);
    setPermission('crm_admin', 'user_role_management', ['V', 'C', 'E', 'R']);

    const salesHeadId = Number(db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        is_active, must_change_password, created_at)
      VALUES ('Sales Head Test', 'sales-head@test.invalid', 'test-only', 'staff',
        'sales_head', 'all_india', 1, 0, ?)
    `).run(Date.now()).lastInsertRowid);
    const salesHeadToken = jwt.sign({ id: salesHeadId }, SECRET, { expiresIn: '5m' });
    const insideSalesId = Number(db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        is_active, must_change_password, created_at)
      VALUES ('Inside Sales Test', 'inside-sales@test.invalid', 'test-only', 'staff',
        'inside_sales', 'state_wise', 1, 0, ?)
    `).run(Date.now()).lastInsertRowid);
    const insideSalesToken = jwt.sign({ id: insideSalesId }, SECRET, { expiresIn: '5m' });
    const deniedPriceList = await request('GET', '/api/settings/price-list', insideSalesToken);
    check('Role without price-list view permission is denied the price list',
      deniedPriceList.status === 403, `${deniedPriceList.status}/${deniedPriceList.body.error || ''}`);
    const allowedPriceList = await request('GET', '/api/settings/price-list', salesHeadToken);
    check('Role with price-list view permission retains authorized catalogue access',
      allowedPriceList.status === 200 && allowedPriceList.body.can_view_confidential_margins === true,
      `${allowedPriceList.status}/${allowedPriceList.body.error || ''}`);
    const deniedCreatePrice = await request('POST', '/api/settings/price-list', salesHeadToken, {
      product_code: 'RBAC-TEST-001',
      product_name: 'Test product',
      base_selling_price: 1,
    });
    check('Price-list mutation is denied when matrix does not grant create/edit',
      deniedCreatePrice.status === 403, `${deniedCreatePrice.status}/${deniedCreatePrice.body.error || ''}`);
    setPermission('sales_head', 'product_master', ['V', 'C', 'E']);
    setPermission('sales_head', 'price_list_margins', ['V', 'C', 'E']);
    const allowedCreatePrice = await request('POST', '/api/settings/price-list', salesHeadToken, {
      product_code: 'RBAC-TEST-001',
      product_name: 'Test product',
      base_selling_price: 1,
    });
    check('Explicit product and pricing create rights preserve price-list write access',
      allowedCreatePrice.status === 201 && allowedCreatePrice.body.product_code === 'RBAC-TEST-001',
      `${allowedCreatePrice.status}/${allowedCreatePrice.body.error || ''}`);

    db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        account_status, is_active, must_change_password, created_at)
      VALUES ('Suspended Admin Test', 'suspended-admin@test.invalid', 'test-only',
        'admin', 'super_admin', 'all_india', 'suspended', 1, 0, ?)
    `).run(Date.now());
    const soleAdminDowngrade = await request('PATCH', `/api/auth/users/${userId}`, token, {
      role: 'staff',
      tier: 'sales_engineer',
    });
    check('Suspended accounts do not count as an active Super Admin safety net',
      soleAdminDowngrade.status === 409 &&
        db.prepare('SELECT tier FROM users WHERE id = ?').get(userId).tier === 'super_admin',
      `${soleAdminDowngrade.status}/${soleAdminDowngrade.body.error || ''}`);

    const selfDeactivate = await request('PATCH', `/api/auth/users/${userId}`, token, { is_active: false });
    check('Existing self-deactivation guard remains unchanged', selfDeactivate.status === 400,
      `${selfDeactivate.status}/${selfDeactivate.body.error || ''}`);

    const secondAdminId = Number(db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope,
        is_active, must_change_password, created_at)
      VALUES ('Second Admin Test', 'second-admin@test.invalid', 'test-only', 'admin',
        'super_admin', 'all_india', 1, 0, ?)
    `).run(Date.now()).lastInsertRowid);
    const secondAdminToken = jwt.sign({ id: secondAdminId }, SECRET, { expiresIn: '5m' });
    const downgradeWithBackupAdmin = await request('PATCH', `/api/auth/users/${userId}`, token, {
      role: 'staff',
      tier: 'sales_engineer',
    });
    check('A Super Admin can be demoted when another active Super Admin remains',
      downgradeWithBackupAdmin.status === 200 &&
        db.prepare(`
          SELECT COUNT(*) AS count FROM users
          WHERE tier = 'super_admin' AND is_active = 1
            AND COALESCE(account_status, 'active') NOT IN ('suspended', 'deactivated')
        `).get().count === 1,
      `${downgradeWithBackupAdmin.status}/${downgradeWithBackupAdmin.body.error || ''}`);

    const lastAdminDowngrade = await request('PATCH', `/api/auth/users/${secondAdminId}`, secondAdminToken, {
      role: 'staff',
      tier: 'sales_engineer',
    });
    check('The remaining Super Admin cannot be demoted',
      lastAdminDowngrade.status === 409 &&
        db.prepare('SELECT tier FROM users WHERE id = ?').get(secondAdminId).tier === 'super_admin',
      `${lastAdminDowngrade.status}/${lastAdminDowngrade.body.error || ''}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  console.log(`TOTAL: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
  if (passed !== total) process.exitCode = 1;
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
