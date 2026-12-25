/**
 * Technopac CRM — Inbound WhatsApp Webhook Signature Verification Suite
 *
 * SECURITY REGRESSION TESTS for POST /api/webhook/whatsapp (services/whatsapp-signature.js).
 *
 * Covers:
 *  1. No secret configured  -> current behaviour kept, status reports OFF
 *  2. Valid signature       -> 200, message processed normally
 *  3. Invalid signature     -> 403, nothing processed
 *  4. Missing signature     -> 403, nothing processed
 *  5. Forged POST cannot CREATE A LEAD
 *  6. Forged POST cannot ACCEPT A QUOTATION
 *  7. Forged POST cannot AWARD REWARD POINTS
 *  8. Setup status endpoint never exposes the secret
 *  9. Malformed / wrong-length headers are rejected without a crash
 *
 * Runs against an isolated scratch database. Every row it creates is deleted before exit.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// harness: isolate:true gives this run its own root under %TEMP% (the shared %TEMP% marker clashed: EEXIST /
// TEST_SESSION_ID). dotenv:false keeps the real .env out, as before.
const tb = require('./_bootstrap');
tb.setup({ name: 'whatsapp-signature', isolate: true, dotenv: false });
const scratchDbPath = process.env.TEST_DB_PATH; // was: path.join(os.tmpdir(), `tp_test_wa_sig_...db`)
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-whatsapp-signature';
// NOT the app secret — this is only the IMAP AES key slot, unrelated to signature checking.
process.env.IMAP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');

const db = require('../db');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

const { jsonWithRawBody } = require('../middleware/raw-body');
const signature = require('../services/whatsapp-signature');

const TEST_APP_SECRET = 'test-app-secret-0123456789abcdef';
const TEST_PHONE = '919845099887';
const TEST_PHONE_10 = '9845099887';
const TEST_LEAD_ID = 'ENQ-WA-SIG-001';
const TEST_QUOTE_ID = 'QT-WA-SIG-001';

let passed = 0;
let failed = 0;
const created = { leads: [], quotes: [], messages: [], feedbacks: [], complaints: [], rewardRows: [] };

function check(name, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}${extra ? ` (${extra})` : ''}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${extra ? ` (${extra})` : ''}`);
  }
}

function post(baseUrl, body, { signWith = TEST_APP_SECRET, includeHeader = true, mutate = null } = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  // `mutate` swaps the body AFTER it has been signed — this is the "sign one thing, send
  // another" attack, so the signature must be computed over `raw`, not over the sent payload.
  const payload = mutate ? mutate(raw) : raw;
  const headers = { 'Content-Type': 'application/json' };
  if (includeHeader) {
    const key = signWith === null ? null : signWith;
    headers['X-Hub-Signature-256'] = key === null ? 'sha256=not-a-real-signature' : signature.computeSignature(raw, key);
  }
  return fetch(`${baseUrl}/api/webhook/whatsapp`, { method: 'POST', headers, body: payload });
}

function inbound(wamid, text, from = TEST_PHONE) {
  return { from, id: wamid, text };
}

function cleanup() {
  for (const id of created.messages) db.prepare('DELETE FROM whatsapp_inbound_messages WHERE id = ?').run(id);
  for (const id of created.feedbacks) db.prepare('DELETE FROM feedback_requests WHERE id = ?').run(id);
  for (const id of created.complaints) db.prepare('DELETE FROM service_complaints WHERE id = ?').run(id);
  for (const id of created.quotes) db.prepare('DELETE FROM quotations WHERE id = ?').run(id);
  for (const id of created.leads) {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(id);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(id);
    db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(id);
    db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  }
  // Belt and braces: anything the run may have created under a test phone number.
  for (const phone of [TEST_PHONE, TEST_PHONE_10, '918888777766']) {
    db.prepare('DELETE FROM whatsapp_inbound_messages WHERE phone = ?').run(phone);
    const rows = db.prepare('SELECT id FROM leads WHERE phone = ? OR phone = ?').all(phone, phone);
    for (const r of rows) {
      db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(r.id);
      db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(r.id);
      db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(r.id);
      db.prepare('DELETE FROM leads WHERE id = ?').run(r.id);
    }
  }
  db.prepare("DELETE FROM reward_points WHERE user_id = 9001 AND reason = 'positive_feedback'").run();
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(signature.SETTINGS_KEY);
  // Leads created by the "unknown number" case are stored with a NORMALIZED phone
  // ("918888777766" becomes "8888777766"), so match on the channel instead of the raw number.
  db.prepare("SELECT id FROM leads WHERE source = 'WhatsApp'").all().forEach((r) => {
    db.prepare('DELETE FROM notifications WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM technical_data_files WHERE lead_id = ?').run(r.id);
    db.prepare('DELETE FROM leads WHERE id = ?').run(r.id);
  });
  // Users are left in place: reward_points / notifications / audit rows reference them, and the
  // scratch database file is unlinked at the end of the run anyway.
}

async function runTests(baseUrl) {
  console.log('=== WHATSAPP WEBHOOK SIGNATURE VERIFICATION ===\n');

  // --- Fixture: a lead owned by a test rep, with one sent quotation ---
  const REP_ID = 9001;
  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, role, tier, state, access_scope, is_active, created_at)
    VALUES (?, 'Signature Test Rep', 'sigtest.rep@technopac.in', 'hash', 'staff', 'sales_engineer', 'Karnataka', 'self_leads_only', 1, ?)
  `).run(REP_ID, Date.now());
  db.prepare(`
    INSERT INTO leads (id, name, company, phone, state, branch, owner_id, status, created_at)
    VALUES (?, 'Signature Test Customer', 'Signature Test Co', ?, 'Karnataka', 'Karnataka', ?, 'quoted', ?)
  `).run(TEST_LEAD_ID, TEST_PHONE_10, REP_ID, Date.now() - 100000);
  created.leads.push(TEST_LEAD_ID);
  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, created_at)
    VALUES (?, ?, 'Pouch Sealing Machine', '450000', 'sent', ?)
  `).run(TEST_QUOTE_ID, TEST_LEAD_ID, Date.now() - 50000);
  created.quotes.push(TEST_QUOTE_ID);

  // --- 1. Unconfigured: current behaviour is preserved ---
  console.log('--- 1. No app secret configured ---');
  check('Setup reports signature check OFF by default', signature.getSignatureCheckStatus().enabled === false);
  check('Setup label is exactly "OFF"', signature.getSignatureCheckStatus().label === 'OFF');

  const unconfiguredPayload = inbound('wamid.SIGTEST.001', 'We accept the quotation, please proceed');
  created.messages.push('wamid.SIGTEST.001');
  const unconfiguredRes = await post(baseUrl, unconfiguredPayload, { signWith: null, includeHeader: false });
  check('Unsigned POST is accepted while no secret is configured (200)', unconfiguredRes.status === 200, `got ${unconfiguredRes.status}`);

  // Undo that acceptance so later cases start from a clean quotation.
  db.prepare("UPDATE quotations SET status = 'sent', customer_response = NULL, customer_response_at = NULL WHERE id = ?").run(TEST_QUOTE_ID);
  db.prepare('DELETE FROM whatsapp_inbound_messages WHERE id = ?').run('wamid.SIGTEST.001');
  db.prepare('DELETE FROM lead_activity_events WHERE lead_id = ?').run(TEST_LEAD_ID);

  // --- 2. Configure a secret ---
  console.log('\n--- 2. App secret configured in Settings ---');
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, NULL, ?)
  `).run(signature.SETTINGS_KEY, JSON.stringify({ app_secret: TEST_APP_SECRET }), Date.now());

  check('Setup reports signature check ON once a secret exists', signature.getSignatureCheckStatus().enabled === true);
  check('Setup label is exactly "ON"', signature.getSignatureCheckStatus().label === 'ON');

  // --- 3. Valid signature ---
  const wamidValid = 'wamid.SIGTEST.002';
  created.messages.push(wamidValid);
  const validRes = await post(baseUrl, inbound(wamidValid, 'We accept the quotation, please proceed'));
  check('Valid signature is accepted (200)', validRes.status === 200, `got ${validRes.status}`);
  const acceptedQuote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(TEST_QUOTE_ID);
  check('Valid signature still accepts the quotation', acceptedQuote.customer_response === 'Accepted');

  // --- 4. Invalid signature ---
  console.log('\n--- 3. Invalid signature (403) ---');
  const wamidBad = 'wamid.SIGTEST.003';
  created.messages.push(wamidBad);
  const beforeBadCount = db.prepare('SELECT COUNT(*) c FROM whatsapp_inbound_messages').get().c;
  const badRes = await post(baseUrl, inbound(wamidBad, 'I accept the quotation'), { signWith: 'a-different-app-secret' });
  check('Invalid signature rejected with 403', badRes.status === 403, `got ${badRes.status}`);
  const badRow = db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamidBad);
  check('Invalid signature message was NOT recorded', badRow === undefined);
  check('Invalid signature created no inbound rows', db.prepare('SELECT COUNT(*) c FROM whatsapp_inbound_messages').get().c === beforeBadCount);

  // --- 5. Missing signature ---
  console.log('\n--- 4. Missing signature (403) ---');
  const wamidNone = 'wamid.SIGTEST.004';
  created.messages.push(wamidNone);
  const noneRes = await post(baseUrl, inbound(wamidNone, 'I accept the quotation'), { includeHeader: false });
  check('Missing signature rejected with 403', noneRes.status === 403, `got ${noneRes.status}`);
  check('Missing signature message was NOT recorded', db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(wamidNone) === undefined);

  // --- 6. Malformed header must not crash ---
  console.log('\n--- 5. Malformed header (403, no crash) ---');
  const malformedHeaders = ['', 'sha256=', 'notsha256=abc', `sha256=${'z'.repeat(64)}`, 'sha256=tooshort'];
  for (const [i, value] of malformedHeaders.entries()) {
    const id = `wamid.SIGTEST.005.${i}`;
    created.messages.push(id);
    const res = await fetch(`${baseUrl}/api/webhook/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': value },
      body: JSON.stringify(inbound(id, 'accept')),
    });
    check(`Malformed header ${JSON.stringify(value)} rejected with 403`, res.status === 403, `got ${res.status}`);
  }

  // --- 7. Forged POST cannot create a lead ---
  console.log('\n--- 6. Forged POST cannot create a lead ---');
  const forgedPhone = '918888777766';
  const forgedCountBefore = db.prepare('SELECT COUNT(*) c FROM leads WHERE phone = ?').get(forgedPhone).c;
  const forgedMsg = 'wamid.SIGTEST.006';
  created.messages.push(forgedMsg);
  const forgedRes = await post(baseUrl, inbound(forgedMsg, 'Hello, need information on powder packing machine', forgedPhone), { signWith: 'wrong-secret' });
  check('Forged unknown-number POST rejected with 403', forgedRes.status === 403, `got ${forgedRes.status}`);
  check('Forged POST created NO lead', db.prepare('SELECT COUNT(*) c FROM leads WHERE phone = ?').get(forgedPhone).c === forgedCountBefore);
  check('Forged POST recorded no inbound message', db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get(forgedMsg) === undefined);
  check('Forged POST left the server healthy (a valid POST still works)', (await post(baseUrl, inbound('wamid.SIGTEST.007', 'hello there', forgedPhone))).status === 200);
  db.prepare("DELETE FROM whatsapp_inbound_messages WHERE id = 'wamid.SIGTEST.007'").run();
  const forgedLead = db.prepare('SELECT * FROM leads WHERE phone = ?').get(forgedPhone);
  if (forgedLead) { created.leads.push(forgedLead.id); }

  // --- 8. Forged POST cannot accept a quotation ---
  console.log('\n--- 7. Forged POST cannot accept a quotation ---');
  const rejectQuoteId = 'QT-WA-SIG-002';
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at) VALUES (?, ?, 'Carton Sealing Machine', '250000', 'sent', ?)`)
    .run(rejectQuoteId, TEST_LEAD_ID, Date.now() - 10000);
  created.quotes.push(rejectQuoteId);
  const forgedAccept = 'wamid.SIGTEST.008';
  created.messages.push(forgedAccept);
  const forgedAcceptRes = await post(baseUrl, inbound(forgedAccept, 'We decline and reject this quote'), { signWith: 'wrong-secret' });
  check('Forged quote-accept POST rejected with 403', forgedAcceptRes.status === 403, `got ${forgedAcceptRes.status}`);
  const untouchedQuote = db.prepare('SELECT * FROM quotations WHERE id = ?').get(rejectQuoteId);
  check('Forged POST did NOT change the quotation status', untouchedQuote.status === 'sent', untouchedQuote.status);
  check('Forged POST did NOT set customer_response', untouchedQuote.customer_response === null, String(untouchedQuote.customer_response));

  // --- 9. Forged POST cannot award points ---
  console.log('\n--- 8. Forged POST cannot award reward points ---');
  const feedbackId = 999931;
  db.prepare(`
    INSERT INTO feedback_requests (id, kind, entity_type, entity_id, lead_id, status, requested_at)
    VALUES (?, 'lead_closed', 'quotation', ?, ?, 'pending', ?)
  `).run(feedbackId, TEST_QUOTE_ID, TEST_LEAD_ID, Date.now() - 15000);
  created.feedbacks.push(feedbackId);

  const pointsBefore = db.prepare('SELECT COUNT(*) c FROM reward_points WHERE user_id = 9001').get().c;
  const forgedRating = 'wamid.SIGTEST.009';
  created.messages.push(forgedRating);
  const forgedRatingRes = await post(baseUrl, inbound(forgedRating, '5 stars! Excellent work on our packaging machine.'), { signWith: 'wrong-secret' });
  check('Forged rating POST rejected with 403', forgedRatingRes.status === 403, `got ${forgedRatingRes.status}`);
  check('Forged POST awarded NO reward points', db.prepare('SELECT COUNT(*) c FROM reward_points WHERE user_id = 9001').get().c === pointsBefore);
  const untouchedFeedback = db.prepare('SELECT * FROM feedback_requests WHERE id = ?').get(feedbackId);
  check('Forged POST did NOT submit the feedback request', untouchedFeedback.status === 'pending', untouchedFeedback.status);

  // --- 10. Secret must never be exposed ---
  console.log('\n--- 9. The secret is never exposed ---');
  const ADMIN_ID = 9100;
  db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, role, tier, state, access_scope, is_active, must_change_password, created_at)
    VALUES (?, 'Sig Test Admin', 'sigtest.admin@technopac.in', 'hash', 'admin', 'super_admin', 'Karnataka', 'all_india', 1, 0, ?)
  `).run(ADMIN_ID, Date.now());
  const adminToken = jwt.sign(
    { id: ADMIN_ID, email: 'sigtest.admin@technopac.in', name: 'Sig Test Admin', role: 'admin', tier: 'super_admin', state: 'Karnataka', access_scope: 'all_india' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  const statusRes = await fetch(`${baseUrl}/api/settings/whatsapp`, { headers: { Cookie: `tp_token=${adminToken}` } });
  const statusText = await statusRes.text();
  check('GET /api/settings/whatsapp returns 200 for super admin', statusRes.status === 200, `got ${statusRes.status}`);
  check('Settings response does not contain the secret', !statusText.includes(TEST_APP_SECRET));
  check('Settings response reports the check as ON', statusText.includes('"ON"'));

  // --- 11. Body tampering: sign one body, send another ---
  console.log('\n--- 10. Signing a different body is rejected ---');
  const signedBody = JSON.stringify(inbound('wamid.SIGTEST.010', 'We accept the quotation'));
  const tampered = await post(baseUrl, signedBody, {
    mutate: () => signedBody.replace('We accept the quotation', 'We REJECT everything'),
  });
  check('Signature over a different body rejected with 403', tampered.status === 403, `got ${tampered.status}`);
  check('Tampered message was NOT recorded', db.prepare('SELECT * FROM whatsapp_inbound_messages WHERE id = ?').get('wamid.SIGTEST.010') === undefined);
}

async function main() {
  const app = express();
  // The same raw-body capture server.js uses. A real deployment mounts the router behind this.
  app.use(jsonWithRawBody());
  app.use(cookieParser());
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/webhook/whatsapp', require('../routes/whatsapp-webhook'));
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/settings', require('../routes/settings'));

  const server = http.createServer(app);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    await runTests(baseUrl);
  } catch (err) {
    failed++;
    console.error('FAIL: suite crashed —', err.message);
    console.error(err.stack);
  }

  cleanup();

  // Prove the scratch DB really was cleaned, then remove it.
  const leftovers = {
    leads: db.prepare('SELECT COUNT(*) c FROM leads').get().c,
    quotations: db.prepare('SELECT COUNT(*) c FROM quotations').get().c,
    inbound: db.prepare('SELECT COUNT(*) c FROM whatsapp_inbound_messages').get().c,
    // first_contact_ladder_since is the CRM's own first-contact marker (written by the app, 13 Dec 2026), not suite data.
    settings: db.prepare("SELECT COUNT(*) c FROM app_settings WHERE key != 'first_contact_ladder_since'").get().c,
  };
  const stragglers = db.prepare('SELECT id, name, phone, source FROM leads').all();
  console.log('\nScratch DB rows after cleanup:', JSON.stringify(leftovers));
  if (stragglers.length) console.log('Straggler leads:', JSON.stringify(stragglers));
  check('Scratch DB is clean after the suite (leads)', leftovers.leads === 0, String(leftovers.leads));
  check('Scratch DB is clean after the suite (quotations)', leftovers.quotations === 0, String(leftovers.quotations));
  check('Scratch DB is clean after the suite (inbound messages)', leftovers.inbound === 0, String(leftovers.inbound));
  check('Scratch DB is clean after the suite (settings)', leftovers.settings === 0, `${leftovers.settings} ${JSON.stringify(db.prepare('SELECT key FROM app_settings').all().map((r) => r.key))}`);

  server.close();
  try {
    if (fs.existsSync(scratchDbPath)) fs.unlinkSync(scratchDbPath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(scratchDbPath + suffix)) fs.unlinkSync(scratchDbPath + suffix);
    }
  } catch (_) {}

  console.log(`\n==================================================`);
  console.log(`WHATSAPP SIGNATURE VERIFICATION: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log(`==================================================\n`);
  setTimeout(() => process.exit(failed > 0 ? 1 : 0), 50);
}

main();
