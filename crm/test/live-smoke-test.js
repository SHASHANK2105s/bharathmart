/**
 * Live HTTP Smoke Test
 * Boots an Express server instance and executes end-to-end HTTP calls against:
 * 1. Static frontend delivery (GET /)
 * 2. Super Admin session authentication (POST /api/auth/login)
 * 3. Administrative system health overview (GET /api/admin/overview)
 * 4. SMTP self-test gateway diagnostic (POST /api/admin/test-email)
 * 5. WhatsApp Cloud API self-test diagnostic (POST /api/admin/test-whatsapp)
 * 6. On-demand online hot backup creation (POST /api/export/backup)
 * 7. Backup archives directory index (GET /api/export/backups)
 * 8. Backup file download verification (GET /api/export/backups/:file/download)
 */

// 20 Dec 2026: throwaway database, backups and uploads (it used to sign in to the development database and write a backup there).
const tb = require('./_bootstrap');
tb.setup({ name: 'live-smoke', isolate: true });
const { db } = tb.initIsolatedDb();
db.prepare("UPDATE users SET password_hash = ? WHERE email = 'admin@technopac.com'").run(require('bcryptjs').hashSync('admin123', 8));
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');

async function runLiveSmokeTest() {
  console.log('=== STARTING LIVE HTTP SERVER SMOKE TEST ===');

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/leads/webhook', require('../routes/webhook'));
  app.use('/api/service-complaints/webhook', require('../routes/service-complaints-webhook'));
  app.use('/api', requireAuth, requirePasswordChanged);
  app.use('/api/leads', require('../routes/leads'));
  app.use('/api/settings', require('../routes/settings'));
  app.use('/api/admin', require('../routes/admin'));
  app.use('/api/export', require('../routes/export'));

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  const TEST_PORT = await tb.findFreePort();
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(TEST_PORT, resolve));
  console.log(`[Smoke] Test server listening on http://127.0.0.1:${TEST_PORT}`);

  const baseUrl = `http://127.0.0.1:${TEST_PORT}`;
  let adminCookie = '';

  try {
    // 1. Static HTML Delivery
    console.log('[Smoke] Test 1: Verifying frontend index delivery...');
    const homeRes = await fetch(`${baseUrl}/`);
    if (homeRes.status !== 200) throw new Error(`GET / returned status ${homeRes.status}`);
    const htmlText = await homeRes.text();
    if (!htmlText.includes('Technopac CRM') || !htmlText.includes('adminIntegrations')) {
      throw new Error('Index HTML missing critical CRM container elements');
    }
    console.log('PASS: 1. Frontend index.html served (200 OK)');

    // 2. Super Admin Login
    console.log('[Smoke] Test 2: Authenticating Super Admin (admin@technopac.com)...');
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@technopac.com', password: 'admin123' }),
    });
    if (loginRes.status !== 200) throw new Error(`Login failed with status ${loginRes.status}`);
    const rawCookie = loginRes.headers.get('set-cookie');
    if (!rawCookie) throw new Error('No set-cookie header received from login');
    adminCookie = rawCookie.split(';')[0];
    const loginBody = await loginRes.json();
    if (loginBody.user.tier !== 'super_admin') throw new Error(`Expected super_admin, got ${loginBody.user.tier}`);
    console.log(`PASS: 2. Super Admin authenticated (ID: ${loginBody.user.id}, Tier: ${loginBody.user.tier})`);

    // 3. Admin Overview
    console.log('[Smoke] Test 3: Fetching admin overview...');
    const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Cookie: adminCookie },
    });
    if (overviewRes.status !== 200) throw new Error(`Overview returned status ${overviewRes.status}`);
    const overviewBody = await overviewRes.json();
    if (!overviewBody.counts || !overviewBody.integrations) throw new Error('Malformed overview payload');
    console.log(`PASS: 3. Admin overview retrieved (Users: ${overviewBody.counts.users}, Leads: ${overviewBody.counts.leads})`);

    // 4. SMTP Self-Test Diagnostic Endpoint
    console.log('[Smoke] Test 4: Invoking SMTP self-test diagnostic gateway...');
    const emailRes = await fetch(`${baseUrl}/api/admin/test-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ to: 'admin@technopac.in' }),
    });
    if (emailRes.status !== 200) throw new Error(`test-email returned status ${emailRes.status}`);
    const emailBody = await emailRes.json();
    // No mail server is set in this throwaway copy: the diagnostic must say honestly that nothing was sent.
    if (emailBody.success !== false || emailBody.mode !== 'log' || !/not configured/i.test(emailBody.message)) throw new Error(`Email test gave a wrong answer: ${JSON.stringify(emailBody)}`);
    console.log(`PASS: 4. SMTP test passed (${emailBody.mode} mode: "${emailBody.message}")`);

    // 5. WhatsApp Self-Test Diagnostic Endpoint
    console.log('[Smoke] Test 5: Invoking WhatsApp Cloud API self-test diagnostic gateway...');
    const waRes = await fetch(`${baseUrl}/api/admin/test-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ to: '+919876543210' }),
    });
    if (waRes.status !== 200) throw new Error(`test-whatsapp returned status ${waRes.status}`);
    const waBody = await waRes.json();
    if (waBody.success !== false || waBody.mode !== 'log' || !/not configured/i.test(waBody.message)) throw new Error(`WhatsApp test gave a wrong answer: ${JSON.stringify(waBody)}`);
    console.log(`PASS: 5. WhatsApp test passed (${waBody.mode} mode: "${waBody.message}")`);

    // 6. On-Demand Hot Backup Generation
    console.log('[Smoke] Test 6: Creating on-demand hot SQLite database backup...');
    const backupRes = await fetch(`${baseUrl}/api/export/backup`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    if (backupRes.status !== 201) throw new Error(`POST /export/backup returned status ${backupRes.status}`);
    const backupBody = await backupRes.json();
    if (!backupBody.ok || !backupBody.file) throw new Error('Backup creation response missing file name');
    console.log(`PASS: 6. On-demand backup created successfully: ${backupBody.file}`);

    // 7. Backup Listing
    console.log('[Smoke] Test 7: Fetching backup listing...');
    const listRes = await fetch(`${baseUrl}/api/export/backups`, {
      headers: { Cookie: adminCookie },
    });
    if (listRes.status !== 200) throw new Error(`GET /export/backups returned status ${listRes.status}`);
    const listBody = await listRes.json();
    if (!Array.isArray(listBody) || !listBody.some((b) => b.file === backupBody.file)) {
      throw new Error('Created backup file not found in backup listing');
    }
    console.log(`PASS: 7. Backup listing retrieved (${listBody.length} total backup archives found)`);

    // 8. Backup Download
    console.log(`[Smoke] Test 8: Downloading backup file (${backupBody.file})...`);
    const dlRes = await fetch(`${baseUrl}/api/export/backups/${backupBody.file}/download`, {
      headers: { Cookie: adminCookie },
    });
    if (dlRes.status !== 200) throw new Error(`Backup download returned status ${dlRes.status}`);
    const dlBuffer = await dlRes.arrayBuffer();
    if (dlBuffer.byteLength < 100000) throw new Error(`Suspiciously small backup file: ${dlBuffer.byteLength} bytes`);
    console.log(`PASS: 8. Backup download verified (${Math.round(dlBuffer.byteLength / 1024)} KB received)`);

    console.log('\n======================================================');
    console.log('LIVE HTTP SMOKE TEST COMPLETE: ALL 8 ASSERTIONS PASSED');
    console.log('======================================================\n');
  } finally {
    server.close();
    console.log('[Smoke] Test server terminated.');
  }
}

runLiveSmokeTest().then(() => process.exit(0)).catch((err) => {
  console.error('[Smoke] TEST SUITE FAILED:', err);
  process.exit(1);
});
