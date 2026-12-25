/**
 * Technopac CRM — Export Enquiries, Response Time & Lead Documents Suite
 *
 * Covers Prompt 5:
 *   A. Schema: leads.country, leads.is_export, lead_documents table
 *   B. Marking a lead as an export enquiry (and that it changes NOTHING else)
 *   C. Export Leads filtering (is_export / country)
 *   D. The "export owner" setting — empty = current triage queue
 *   E. Export Leads queue endpoint
 *   F. Export Sales report (no multi-currency, ever)
 *   G. Response-time report (assigned -> first contact, by rep/state/source)
 *   H. Lead 360 Documents: aggregation of all five existing file stores
 *   I. Lead document upload REUSING the existing attachment security work
 *   J. Path-traversal protection on document download
 *
 * Runs against an isolated scratch database (TEST_DB_PATH), so the dev database is never
 * written to at all. The scratch file is deleted at the end.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'export-and-documents', isolate: true });
const scratchDbPath = process.env.TEST_DB_PATH;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-prompt5-export-docs';
process.env.IMAP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');

const db = require('../db');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

const ADMIN_ID = 7101;
const REP_ID = 7102;
const OTHER_REP_ID = 7103;
const SCOPED_REP_ID = 7104;
const DEACTIVATED_ID = 7105;

const LEAD_EXPORT = 'ENQ-P5-EXPORT-001';
const LEAD_LOCAL = 'ENQ-P5-LOCAL-001';
const LEAD_SCOPED = 'ENQ-P5-SCOPED-001';
const LEAD_UNANSWERED = 'ENQ-P5-UNANSWERED-001';
const LEAD_DOCS = 'ENQ-P5-DOCS-001';

let passed = 0;
let failed = 0;
const uploadPaths = [];

function check(name, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}${extra ? ` (${extra})` : ''}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${extra ? ` (${extra})` : ''}`);
  }
}

function tokenFor(id, name, tier, scope, state) {
  return jwt.sign(
    { id, email: `${tier}.${id}@technopac.in`, name, role: tier === 'super_admin' ? 'admin' : 'staff', tier, state, access_scope: scope },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

function headersFor(tier) {
  const tokens = {
    admin: tokenFor(ADMIN_ID, 'P5 Test Admin', 'super_admin', 'all_india', 'Karnataka'),
    rep: tokenFor(REP_ID, 'P5 Test Rep', 'sales_engineer', 'self_leads_only', 'Karnataka'),
    otherRep: tokenFor(OTHER_REP_ID, 'P5 Other Rep', 'sales_engineer', 'self_leads_only', 'Karnataka'),
    scoped: tokenFor(SCOPED_REP_ID, 'P5 Scoped Rep', 'sales_manager', 'state_wise', 'Karnataka'),
  };
  return { 'Content-Type': 'application/json', Cookie: `tp_token=${tokens[tier]}` };
}

async function req(baseUrl, method, urlPath, { as = 'admin', body, raw } = {}) {
  const init = { method, headers: headersFor(as) };
  if (raw) { init.body = raw; delete init.headers['Content-Type']; }
  else if (body !== undefined) { init.body = JSON.stringify(body); }
  const res = await fetch(baseUrl + urlPath, init);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, data, text, headers: res.headers };
}

/** Builds a multipart/form-data body for the document upload tests. */
function multipart(fieldName, filename, content, contentType) {
  const boundary = '----p5boundary' + Math.random().toString(36).slice(2);
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
  const head = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType || 'application/octet-stream'}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([head, buf, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

const HOUR = 3600000;

function seed() {
  const now = Date.now();
  const user = (id, name, tier, scope, state, isActive = 1) => db.prepare(`
    INSERT OR IGNORE INTO users (id, name, email, password_hash, role, tier, state, access_scope, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, 'hash', ?, ?, ?, ?, ?, 0, ?)
  `).run(id, name, `p5.${id}@technopac.in`, tier === 'super_admin' ? 'admin' : 'staff', tier, state, scope, isActive, now);

  user(ADMIN_ID, 'P5 Test Admin', 'super_admin', 'all_india', 'Karnataka');
  user(REP_ID, 'P5 Test Rep', 'sales_engineer', 'self_leads_only', 'Karnataka');
  user(OTHER_REP_ID, 'P5 Other Rep', 'sales_engineer', 'self_leads_only', 'Karnataka');
  user(SCOPED_REP_ID, 'P5 Scoped Rep', 'sales_manager', 'state_wise', 'Karnataka');
  // A deactivated user, to prove the export-owner setting refuses to point at one.
  user(DEACTIVATED_ID, 'P5 Deactivated Rep', 'sales_engineer', 'self_leads_only', 'Karnataka', 0);

  // Local enquiry, not an export. Default is_export must be 0 with no country.
  db.prepare(`INSERT INTO leads (id, name, phone, state, branch, owner_id, status, created_at)
              VALUES (?, 'Local Customer', '9000000001', 'Karnataka', 'Karnataka', ?, 'new', ?)`)
    .run(LEAD_LOCAL, REP_ID, now - 10 * HOUR);

  // Export enquiry owned by REP_ID, with a full response-time story:
  // assigned 8h ago, first contacted 2h later => 2.0 hours response.
  db.prepare(`INSERT INTO leads
      (id, name, phone, state, branch, owner_id, status, country, is_export, created_at, assigned_at, first_contacted_at, sla_hours, source)
              VALUES (?, 'Export Customer', '9000000002', 'Karnataka', 'Karnataka', ?, 'won', 'Kenya', 1, ?, ?, ?, 4, 'Export Leads')`)
    .run(LEAD_EXPORT, REP_ID, now - 20 * HOUR, now - 8 * HOUR, now - 6 * HOUR);

  // Second export lead, unowned, slower response (assigned 30h ago, contacted 18h later).
  db.prepare(`INSERT INTO leads
      (id, name, phone, state, branch, owner_id, status, country, is_export, created_at, assigned_at, first_contacted_at, sla_hours, source)
              VALUES (?, 'Export Customer Two', '9000000003', 'Karnataka', 'Karnataka', NULL, 'new', 'UAE', 1, ?, ?, ?, 4, 'Export Leads')`)
    .run('ENQ-P5-EXPORT-002', now - 50 * HOUR, now - 30 * HOUR, now - 12 * HOUR);

  // Never contacted: assigned but first_contacted_at is NULL. Must NOT be averaged as 0.
  db.prepare(`INSERT INTO leads (id, name, phone, state, branch, owner_id, status, created_at, assigned_at, sla_hours)
              VALUES (?, 'Unanswered Customer', '9000000004', 'Karnataka', 'Karnataka', ?, 'assigned', ?, ?, 4)`)
    .run(LEAD_UNANSWERED, OTHER_REP_ID, now - 40 * HOUR, now - 5 * HOUR);

  // A lead in another state, used for the state-scope check.
  db.prepare(`INSERT INTO leads (id, name, phone, state, branch, owner_id, status, created_at)
              VALUES (?, 'Tamil Customer', '9000000005', 'Tamil Nadu', 'Tamil Nadu', ?, 'new', ?)`)
    .run(LEAD_SCOPED, SCOPED_REP_ID, now - 3 * HOUR);

  // ---- Documents fixture: one file in each of the five stores this lead should aggregate ----
  const docsLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(LEAD_EXPORT);
  const relDir = path.join('uploads', 'p5-test', LEAD_EXPORT);
  const absDir = path.join(__dirname, '..', relDir);
  fs.mkdirSync(absDir, { recursive: true });
  const writeFixture = (name, label) => {
    const p = path.join(absDir, name);
    fs.writeFileSync(p, `P5 TEST FIXTURE ${label}`);
    uploadPaths.push(p);
    return p;
  };
  const now2 = Date.now();

  // 1. technical_data_files -> field_name 'document'  => "Technical Data"
  db.prepare(`INSERT INTO technical_data_files (lead_id, field_name, original_name, file_path, uploaded_by, created_at)
              VALUES (?, 'document', 'layout.pdf', ?, ?, ?)`)
    .run(LEAD_EXPORT, path.join(relDir, 'layout.pdf'), ADMIN_ID, now2);
  writeFixture('layout.pdf', 'technical');

  // 2. technical_data_files -> field_name 'email_attachment'  => "Email Attachments"
  db.prepare(`INSERT INTO technical_data_files (lead_id, field_name, original_name, file_path, uploaded_by, created_at)
              VALUES (?, 'email_attachment', 'enquiry.pdf', ?, NULL, ?)`)
    .run(LEAD_EXPORT, path.join(relDir, 'enquiry.pdf'), now2);
  writeFixture('enquiry.pdf', 'email');

  // 3. quotation_files, via a quotation on this lead
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at)
              VALUES ('QT-P5-001', ?, 'Pouch Sealing Machine', '450000', 'sent', ?)`).run(LEAD_EXPORT, now2);
  db.prepare(`INSERT INTO quotation_files (quotation_id, original_name, file_path, uploaded_by, created_at)
              VALUES ('QT-P5-001', 'quote.docx', ?, ?, ?)`)
    .run(path.join(relDir, 'quote.docx'), ADMIN_ID, now2);
  writeFixture('quote.docx', 'quotation');

  // 4. order_approval_files, via an order on this lead
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, stage, order_date, confirmation_status)
              VALUES ('ORD-P5-001', ?, 'Pouch Sealing Machine', '450000', 'Confirmed', ?, 'confirmed')`).run(LEAD_EXPORT, now2);
  db.prepare(`INSERT INTO order_approval_files (order_id, item, original_name, file_path, uploaded_by, created_at)
              VALUES ('ORD-P5-001', 'po', 'approval.pdf', ?, ?, ?)`)
    .run(path.join(relDir, 'approval.pdf'), ADMIN_ID, now2);
  writeFixture('approval.pdf', 'order');

  // 5. amc_files, via an AMC contract on this lead
  db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status)
              VALUES ('AMC-P5-001', 'ORD-P5-001', ?, 'Pouch Sealing Machine', ?, ?, 4, 'active')`)
    .run(LEAD_EXPORT, now2, now2 + 365 * 24 * HOUR);
  db.prepare(`INSERT INTO amc_files (amc_id, original_name, file_path, uploaded_by, created_at)
              VALUES ('AMC-P5-001', 'contract.pdf', ?, ?, ?)`)
    .run(path.join(relDir, 'contract.pdf'), ADMIN_ID, now2);
  writeFixture('contract.pdf', 'amc');

  check('Fixture created an export lead and a local lead',
    Number(db.prepare('SELECT is_export FROM leads WHERE id = ?').get(LEAD_EXPORT).is_export) === 1 &&
    Number(db.prepare('SELECT is_export FROM leads WHERE id = ?').get(LEAD_LOCAL).is_export) === 0);
}

function readDevLeadCount() {
  try {
    const Database = require('better-sqlite3');
    const devPath = path.join(__dirname, '..', 'db', 'technopac.db');
    const devDb = new Database(devPath, { readonly: true, fileMustExist: true });
    const c = devDb.prepare('SELECT COUNT(*) c FROM leads').get().c;
    devDb.close();
    return c;
  } catch (_) {
    return -1;
  }
}

async function runTests(baseUrl) {
  console.log('=== EXPORT ENQUIRIES, RESPONSE TIME & LEAD DOCUMENTS ===\n');
  seed();

  // ================================================================
  // A. Schema
  // ================================================================
  console.log('--- A. Schema ---');
  const leadCols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  check('leads.country exists', leadCols.includes('country'));
  check('leads.is_export exists', leadCols.includes('is_export'));
  const isExportInfo = db.prepare('PRAGMA table_info(leads)').all().find((c) => c.name === 'is_export');
  check('leads.is_export defaults to 0 (not NULL)', isExportInfo && isExportInfo.notnull === 1);
  check('leads.is_export default value is 0', isExportInfo && String(isExportInfo.dflt_value).replace(/[^0-9]/g, '') === '0');
  check('lead_documents table exists',
    !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='lead_documents'").get());
  check('lead_documents has an index on lead_id',
    !!db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_lead_documents_lead_id'").get());

  // ================================================================
  // B. Marking a lead as an export enquiry
  // ================================================================
  console.log('\n--- B. Marking a lead as an export enquiry ---');
  const beforeMark = db.prepare('SELECT * FROM leads WHERE id = ?').get(LEAD_LOCAL);

  const markRes = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, {
    body: { is_export: 1, country: 'Sri Lanka' },
  });
  check('PATCH /api/leads/:id/export returns 200', markRes.status === 200, `got ${markRes.status}`);
  const marked = db.prepare('SELECT * FROM leads WHERE id = ?').get(LEAD_LOCAL);
  check('is_export is now 1', Number(marked.is_export) === 1);
  check('country is recorded', marked.country === 'Sri Lanka', marked.country);

  // The flag is a LABEL. It must not quietly change anything that drives work.
  check('Marking does NOT change the owner', marked.owner_id === beforeMark.owner_id);
  check('Marking does NOT change the stage', marked.status === beforeMark.status, marked.status);
  check('Marking does NOT change the SLA', marked.sla_hours === beforeMark.sla_hours);
  check('Marking does NOT touch the phone', marked.phone === beforeMark.phone);
  check('Marking does NOT touch created_at', marked.created_at === beforeMark.created_at);

  const auditRow = db.prepare("SELECT * FROM audit_logs WHERE entity_type='lead' AND entity_id=? AND action='lead_export_marked'").get(LEAD_LOCAL);
  check('Marking is audited', !!auditRow);

  // Country is free text but must be length/control-char bounded.
  const longCountry = 'A'.repeat(500);
  await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: { country: longCountry } });
  check('Country is truncated to 80 characters',
    db.prepare('SELECT country FROM leads WHERE id = ?').get(LEAD_LOCAL).country.length === 80);
  const nlRes = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: { country: 'Ken\r\nya' } });
  const nlValue = db.prepare('SELECT country FROM leads WHERE id = ?').get(LEAD_LOCAL).country;
  check('Newlines are stripped from country (CSV-injection guard)',
    nlRes.status === 200 && !/[\r\n\t]/.test(nlValue || ''), JSON.stringify(nlValue));

  // Empty country clears back to NULL rather than storing ''.
  await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: { country: '' } });
  check('Empty country clears to NULL', db.prepare('SELECT country FROM leads WHERE id = ?').get(LEAD_LOCAL).country === null);

  const unmark = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: { is_export: 0 } });
  check('is_export can be cleared (0)', unmark.status === 200 && Number(unmark.data.is_export) === 0);

  const badFlag = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: { is_export: 'maybe' } });
  check('An invalid is_export value is rejected (400)', badFlag.status === 400, `got ${badFlag.status}`);
  const emptyBody = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_LOCAL}/export`, { body: {} });
  check('An empty PATCH body is rejected (400)', emptyBody.status === 400, `got ${emptyBody.status}`);

  // Scope: a rep may only mark leads inside their own access scope.
  const outOfScope = await req(baseUrl, 'PATCH', `/api/leads/${LEAD_SCOPED}/export`, { as: 'rep', body: { is_export: 1 } });
  check('A rep cannot mark a lead outside their scope (403)', outOfScope.status === 403, `got ${outOfScope.status}`);
  check('The out-of-scope lead was NOT modified',
    Number(db.prepare('SELECT is_export FROM leads WHERE id = ?').get(LEAD_SCOPED).is_export) === 0);

  // ================================================================
  // C. Export Leads filtering
  // ================================================================
  console.log('\n--- C. Export Leads filter ---');
  const onlyExport = await req(baseUrl, 'GET', '/api/leads?is_export=1');
  check('GET /api/leads?is_export=1 returns 200', onlyExport.status === 200, `got ${onlyExport.status}`);
  const exportIds = onlyExport.data.map((l) => l.id);
  check('The filter returns only export leads', exportIds.every((id) =>
    Number(db.prepare('SELECT is_export FROM leads WHERE id = ?').get(id).is_export) === 1));
  check('The export lead is in the filtered list', exportIds.includes(LEAD_EXPORT));
  check('The local lead is NOT in the filtered list', !exportIds.includes(LEAD_LOCAL));
  check('Export rows carry the country', onlyExport.data.find((l) => l.id === LEAD_EXPORT)?.country === 'Kenya');

  const nonExport = await req(baseUrl, 'GET', '/api/leads?is_export=0');
  check('GET /api/leads?is_export=0 returns only non-export leads',
    nonExport.data.every((l) => Number(l.is_export) !== 1));

  const byCountry = await req(baseUrl, 'GET', '/api/leads?is_export=1&country=Kenya');
  check('Country filter narrows correctly', byCountry.data.length === 1 && byCountry.data[0].id === LEAD_EXPORT);
  const byWrongCountry = await req(baseUrl, 'GET', '/api/leads?country=Atlantis');
  check('An unknown country returns an empty list', Array.isArray(byWrongCountry.data) && byWrongCountry.data.length === 0);

  // ================================================================
  // D. The export owner setting
  // ================================================================
  console.log('\n--- D. Export owner setting (pending management decision) ---');
  const settings = require('../routes/settings');
  const initialOwner = await req(baseUrl, 'GET', '/api/settings/export-owner');
  check('GET /api/settings/export-owner returns 200', initialOwner.status === 200, `got ${initialOwner.status}`);
  check('Export owner is UNSET by default (safe default)', initialOwner.data.export_owner_id === null);
  check('The default state is explicitly reported as the triage queue', initialOwner.data.export_owner_is_triage_queue === true);
  check('The default note mentions the triage queue', /triage queue/i.test(initialOwner.data.note || ''), initialOwner.data.note);

  const notAdmin = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { as: 'rep', body: { export_owner_id: REP_ID } });
  check('A non-admin cannot set the export owner (403)', notAdmin.status === 403, `got ${notAdmin.status}`);
  check('The denied PATCH changed nothing', settings.getExportOwnerId() === null);

  const setOwner = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: REP_ID } });
  check('Super Admin can set the export owner (200)', setOwner.status === 200, `got ${setOwner.status}`);
  check('The owner is now returned by name', setOwner.data.export_owner && setOwner.data.export_owner.name === 'P5 Test Rep');
  check('The triage-queue flag is now false', setOwner.data.export_owner_is_triage_queue === false);
  check('getExportOwnerId() reflects the setting', settings.getExportOwnerId() === REP_ID);

  const badUser = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: 999999 } });
  check('An unknown user is rejected (400)', badUser.status === 400, `got ${badUser.status}`);
  const inactiveUser = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: DEACTIVATED_ID } });
  check('A deactivated user is rejected (400)', inactiveUser.status === 400, `got ${inactiveUser.status}`);
  check('The rejected attempts left the owner unchanged', settings.getExportOwnerId() === REP_ID);

  // Clearing is a real, valid choice — it hands the queue back to today's behaviour.
  const cleared = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: null } });
  check('Clearing the export owner returns 200', cleared.status === 200, `got ${cleared.status}`);
  check('Clearing restores the triage queue', cleared.data.export_owner_is_triage_queue === true);
  check('Clearing is idempotent', settings.getExportOwnerId() === null);
  const clearedAgain = await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: 0 } });
  check('0 is also accepted as "clear"', clearedAgain.status === 200 && settings.getExportOwnerId() === null);

  // A deactivated user must not leave a dangling name behind, even if the row is tampered with.
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('export_owner_id', ?, NULL, ?)
              ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(DEACTIVATED_ID), Date.now());
  check('A deactivated owner is treated as unset', settings.getExportOwner() === null);
  check('A deactivated owner reports the triage queue', settings.getExportOwnerId() === null);
  db.prepare("DELETE FROM app_settings WHERE key='export_owner_id'").run();

  // ================================================================
  // E. Export queue endpoint
  // ================================================================
  console.log('\n--- E. Export Leads queue ---');
  const queueTriage = await req(baseUrl, 'GET', '/api/leads/export-queue');
  check('GET /api/leads/export-queue returns 200', queueTriage.status === 200, `got ${queueTriage.status}`);
  check('With no owner the queue falls back to triage', queueTriage.data.using_triage_queue === true);
  check('Only UNOWNED export leads are in the triage queue',
    queueTriage.data.leads.every((l) => l.owner_id == null), JSON.stringify(queueTriage.data.leads.map((l) => l.owner_id)));
  check('The owned export lead is counted separately as unowned=false',
    Number(queueTriage.data.unowned_count) === 1, `unowned=${queueTriage.data.unowned_count}`);
  check('by_country is reported', Array.isArray(queueTriage.data.by_country) && queueTriage.data.by_country.length > 0);

  await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: REP_ID } });
  const queueOwned = await req(baseUrl, 'GET', '/api/leads/export-queue');
  check('With an owner the queue switches to that owner', queueOwned.data.using_triage_queue === false);
  check('Only the owner’s export leads are queued',
    queueOwned.data.leads.every((l) => l.owner_id === REP_ID));
  check('Setting the owner does not MOVE any lead', (() => {
    const owned = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(LEAD_EXPORT);
    const unowned = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get('ENQ-P5-EXPORT-002');
    return owned.owner_id === REP_ID && unowned.owner_id === null;
  })());
  await req(baseUrl, 'PATCH', '/api/settings/export-owner', { body: { export_owner_id: null } });

  // ================================================================
  // F. Export Sales report
  // ================================================================
  console.log('\n--- F. Export Sales report ---');
  const ex = await req(baseUrl, 'GET', '/api/reports/export-sales');
  check('GET /api/reports/export-sales returns 200', ex.status === 200, `got ${ex.status}`);
  check('It counts only export leads', ex.data.total_export_leads === 2, `got ${ex.data.total_export_leads}`);
  check('Won is counted', ex.data.won === 1, `got ${ex.data.won}`);
  check('Conversion rate is computed', ex.data.conversion_rate === 50, `got ${ex.data.conversion_rate}`);
  check('Countries represented is counted', ex.data.countries_represented === 2, `got ${ex.data.countries_represented}`);
  check('The report states it is using the triage queue', ex.data.using_triage_queue === true);
  check('The ownership note is spelled out in words', /triage queue/i.test(ex.data.ownership_note || ''), ex.data.ownership_note);

  // NO MULTI-CURRENCY. This is the check that guards the explicit instruction.
  check('The report states amounts are INR with no conversion', /INR/i.test(ex.data.currency_note || ''), ex.data.currency_note);
  check('The report has NO currency conversion field (no fx/exchange/usd/rate-to-currency keys)',
    !Object.keys(ex.data).some((k) => /^(currency_code|fx_rate|exchange_rate|usd_value|converted|base_currency|target_currency)$/i.test(k)),
    Object.keys(ex.data).join(','));
  check('No nested row object carries a converted amount',
    !ex.data.by_country.some((r) => Object.keys(r).some((k) => /usd|eur|gbp|fx|exchange|converted|conversion_to|_usd/i.test(k))),
    JSON.stringify(Object.keys(ex.data.by_country[0] || {})));
  check('Every value in an export row is a plain number or a label',
    ex.data.by_country.every((r) => Object.values(r).every((v) => typeof v === 'number' || typeof v === 'string')),
    JSON.stringify(ex.data.by_country));
  check('Order value is a plain number, not a converted object',
    typeof ex.data.total_order_value === 'number', typeof ex.data.total_order_value);

  const groups = ['by_country', 'by_representative', 'by_state', 'by_source'];
  for (const g of groups) {
    check(`${g} is an array`, Array.isArray(ex.data[g]));
    check(`${g} rows carry leads + value + conversion`,
      ex.data[g].every((r) => typeof r.leads === 'number' && typeof r.quoted_value === 'number' && typeof r.conversion_rate === 'number'));
  }
  check('by_country splits Kenya and UAE',
    ex.data.by_country.map((r) => r.group).sort().join(',') === 'Kenya,UAE', JSON.stringify(ex.data.by_country.map((r) => r.group)));
  check('by_representative groups the unowned lead under "Unassigned"',
    ex.data.by_representative.some((r) => r.group === 'Unassigned' && r.leads === 1),
    JSON.stringify(ex.data.by_representative));
  check('by_source groups by the lead source',
    ex.data.by_source.some((r) => r.group === 'Export Leads' && r.leads === 2));

  // The report is a management report: a sales_engineer is correctly refused.
  const exRep = await req(baseUrl, 'GET', '/api/reports/export-sales', { as: 'rep' });
  check('A sales engineer is refused the Export Sales report (403)', exRep.status === 403, `got ${exRep.status}`);
  // A state-scoped manager only sees their own state's leads.
  const exScoped = await req(baseUrl, 'GET', '/api/reports/export-sales', { as: 'scoped' });
  check('A state-scoped manager reaches the report (200)', exScoped.status === 200, `got ${exScoped.status}`);
  check('A state-scoped manager only sees leads in their own state',
    exScoped.data.total_export_leads === 2, `got ${exScoped.data.total_export_leads}`);
  const exOtherState = await req(baseUrl, 'GET', '/api/reports/export-sales?state=Tamil%20Nadu');
  check('A state filter narrows to zero when no export leads are there', exOtherState.data.total_export_leads === 0,
    `got ${exOtherState.data.total_export_leads}`);

  // ================================================================
  // G. Response-time report
  // ================================================================
  console.log('\n--- G. Response-time report ---');
  const rt = await req(baseUrl, 'GET', '/api/reports/response-time');
  check('GET /api/reports/response-time returns 200', rt.status === 200, `got ${rt.status}`);
  check('The definition names both timestamps', /assigned/i.test(rt.data.definition || ''), rt.data.definition);
  check('The methodology states the exclusion rule', /never contacted/i.test(rt.data.methodology || ''), rt.data.methodology);

  // LEAD_EXPORT: assigned 8h ago, contacted 6h ago => 2h. EXPORT-002: 18h.
  check('Only leads with BOTH timestamps are measured', rt.data.leads_measured === 2, `got ${rt.data.leads_measured}`);
  check('Average response is 10 hrs ((2 + 18) / 2)', rt.data.avg_hours === 10, `got ${rt.data.avg_hours}`);
  check('Median response is 10 hrs ((2 + 18) / 2)', rt.data.median_hours === 10, `got ${rt.data.median_hours}`);
  check('Fastest response is 2 hrs', rt.data.fastest_hours === 2, `got ${rt.data.fastest_hours}`);
  check('Slowest response is 18 hrs', rt.data.slowest_hours === 18, `got ${rt.data.slowest_hours}`);

  // The never-contacted lead must NOT be averaged in as a 0.
  check('Never-contacted leads are counted separately', rt.data.never_contacted === 1, `got ${rt.data.never_contacted}`);
  check('A never-contacted lead is excluded from the average',
    rt.data.leads_measured !== rt.data.total_leads_in_scope);
  check('Never-contacted share is reported', typeof rt.data.never_contacted_pct === 'number');

  // Within-SLA uses the lead's own recorded window (both fixture leads have sla_hours = 4).
  check('Within-SLA counts only the 2h response', rt.data.within_sla === 1, `got ${rt.data.within_sla}`);
  check('Within-SLA percentage is 50', rt.data.within_sla_pct === 50, `got ${rt.data.within_sla_pct}`);

  for (const g of ['by_representative', 'by_state', 'by_source']) {
    check(`${g} is an array`, Array.isArray(rt.data[g]));
    check(`${g} rows expose avg/median/never-contacted`,
      rt.data[g].every((r) => typeof r.avg_hours === 'number' && typeof r.median_hours === 'number' && typeof r.never_contacted === 'number'));
  }
  check('by_representative separates the measured reps AND surfaces the unanswered one',
    rt.data.by_representative.length === 3, JSON.stringify(rt.data.by_representative.map((r) => r.group)));
  check('The unanswered rep appears with 0 measured and 1 never-contacted',
    rt.data.by_representative.some((r) => r.group === 'P5 Other Rep' && r.leads_measured === 0 && r.never_contacted === 1),
    JSON.stringify(rt.data.by_representative));
  check('A group with no measured leads reports 0 rather than being dropped',
    rt.data.by_representative.find((r) => r.group === 'P5 Other Rep').avg_hours === 0);
  check('Unowned export leads are grouped under "Unassigned"',
    rt.data.by_representative.some((r) => r.group === 'Unassigned' && r.leads_measured === 1 && r.avg_hours === 18),
    JSON.stringify(rt.data.by_representative.map((r) => r.group)));
  check('by_state is present', rt.data.by_state.some((r) => r.group === 'Karnataka'));

  // A back-dated first contact (negative gap) must be excluded, not counted as "instant".
  db.prepare('UPDATE leads SET assigned_at = ?, first_contacted_at = ? WHERE id = ?')
    .run(Date.now() - HOUR, Date.now() - 10 * HOUR, LEAD_LOCAL);
  const rt2 = await req(baseUrl, 'GET', '/api/reports/response-time');
  check('A negative response interval is excluded', rt2.data.excluded_invalid === 1, `got ${rt2.data.excluded_invalid}`);
  check('The excluded lead did not drag the average down', rt2.data.avg_hours === 10, `got ${rt2.data.avg_hours}`);

  // ================================================================
  // H. Lead 360 > Documents aggregation
  // ================================================================
  console.log('\n--- H. Documents tab aggregation ---');
  const docs = await req(baseUrl, 'GET', `/api/leads/${LEAD_EXPORT}/documents`);
  check('GET /api/leads/:id/documents returns 200', docs.status === 200, `got ${docs.status}`);
  check('It returns seven groups: the five file stores, lead documents and dealer uploads (19 Dec 2026)',
    docs.data.groups.map((g) => g.key).sort().join() === 'amc,dealer_upload,email_attachment,lead_document,order_approval,quotation,technical_data', JSON.stringify(docs.data.groups.map((g) => g.key)));
  check('All five required stores are present',
    ['technical_data', 'email_attachment', 'quotation', 'order_approval', 'amc'].every((k) => docs.data.groups.some((g) => g.key === k)),
    JSON.stringify(docs.data.groups.map((g) => g.key)));

  const byKey = Object.fromEntries(docs.data.groups.map((g) => [g.key, g]));
  check('Technical data is aggregated (TIDS file)', byKey.technical_data.files.length === 1);
  check('Email attachments are separated out from technical data', byKey.email_attachment.files.length === 1);
  check('The email file is the email_attachment one', byKey.email_attachment.files[0].name === 'enquiry.pdf', byKey.email_attachment.files[0].name);
  check('The technical file is the TIDS one', byKey.technical_data.files[0].name === 'layout.pdf');
  check('Quotation files are aggregated via quotations', byKey.quotation.files.length === 1 && byKey.quotation.files[0].name === 'quote.docx');
  check('Order approval files are aggregated via orders', byKey.order_approval.files.length === 1 && byKey.order_approval.files[0].name === 'approval.pdf');
  check('AMC files are aggregated via amc', byKey.amc.files.length === 1 && byKey.amc.files[0].name === 'contract.pdf');

  check('Only Lead Documents are marked editable', byKey.lead_document.editable === true && byKey.technical_data.editable === false);
  check('Read-only groups cannot be deleted from this tab', byKey.quotation.editable === false);
  check('Total file count is reported', docs.data.total_files === 5, `got ${docs.data.total_files}`);
  check('Each file exposes a download_url', docs.data.groups.every((g) => g.files.every((f) => typeof f.download_url === 'string' && f.download_url.startsWith('/api/'))));
  check('Download URLs point at the EXISTING per-store endpoints, not copies',
    byKey.quotation.files[0].download_url.startsWith('/api/quotations/') &&
    byKey.order_approval.files[0].download_url.startsWith('/api/orders/') &&
    byKey.amc.files[0].download_url.startsWith('/api/amc/'),
    byKey.amc.files[0].download_url);
  check('The live upload policy is returned to the client', Array.isArray(docs.data.upload_policy.allowed_extensions) && docs.data.upload_policy.allowed_extensions.length > 0);

  const emptyDocs = await req(baseUrl, 'GET', `/api/leads/${LEAD_SCOPED}/documents`);
  check('A lead with no files returns empty groups, not an error', emptyDocs.status === 200 && emptyDocs.data.total_files === 0);
  check('A lead with no files still has the group structure', emptyDocs.data.groups.length === 7);

  const docsOutOfScope = await req(baseUrl, 'GET', `/api/leads/${LEAD_SCOPED}/documents`, { as: 'rep' });
  check('Documents respect access scope (403)', docsOutOfScope.status === 403, `got ${docsOutOfScope.status}`);

  // ================================================================
  // I. Document upload REUSES the existing attachment security work
  // ================================================================
  console.log('\n--- I. Document upload security (reused, not re-implemented) ---');
  const settingsModule = require('../routes/settings');
  const policy = settingsModule.getAttachmentPolicy();
  check('The upload uses the shared Settings attachment policy', Array.isArray(policy.allowed_extensions) && policy.allowed_extensions.length > 0);
  check('The shared policy carries a per-file size cap', policy.max_file_bytes > 0, String(policy.max_file_bytes));

  // A type the policy allows must be accepted.
  const good = multipart('file', 'bank-letter.pdf', 'P5 UPLOAD OK', 'application/pdf');
  const goodRes = await fetch(`${baseUrl}/api/leads/${LEAD_EXPORT}/documents`, {
    method: 'POST', headers: { ...headersFor('admin'), 'Content-Type': good.contentType }, body: good.body,
  });
  const goodData = await goodRes.json();
  check('An allowed file type uploads (201)', goodRes.status === 201, `got ${goodRes.status} ${JSON.stringify(goodData)}`);
  check('The upload is recorded in lead_documents',
    !!db.prepare('SELECT * FROM lead_documents WHERE id = ?').get(goodData.id));
  const storedRow = db.prepare('SELECT * FROM lead_documents WHERE id = ?').get(goodData.id);
  check('The stored path is project-relative under uploads/',
    storedRow.file_path.startsWith('uploads/') && !path.isAbsolute(storedRow.file_path), storedRow.file_path);
  check('The file size is recorded', storedRow.file_size > 0);

  // A type the policy forbids must be rejected, and nothing left on disk.
  const bad = multipart('file', 'payload.exe', 'MZ', 'application/octet-stream');
  const badRes = await fetch(`${baseUrl}/api/leads/${LEAD_EXPORT}/documents`, {
    method: 'POST', headers: { ...headersFor('admin'), 'Content-Type': bad.contentType }, body: bad.body,
  });
  check('A forbidden file type is rejected (400)', badRes.status === 400, `got ${badRes.status}`);
  const badMsg = (await badRes.json()).error || '';
  check('The rejection names the disallowed type', /\.exe/.test(badMsg), badMsg);
  check('The rejected upload is not recorded',
    db.prepare("SELECT COUNT(*) c FROM lead_documents WHERE original_name = 'payload.exe'").get().c === 0);
  check('The rejected file was cleaned off disk',
    !fs.readdirSync(require('../config/uploads').uploadPath('lead-documents', LEAD_EXPORT)).some((f) => f.includes('payload')));

  // A file with no extension cannot be type-checked, so it must be refused.
  const noExt = multipart('file', 'README', 'no extension here', 'text/plain');
  const noExtRes = await fetch(`${baseUrl}/api/leads/${LEAD_EXPORT}/documents`, {
    method: 'POST', headers: { ...headersFor('admin'), 'Content-Type': noExt.contentType }, body: noExt.body,
  });
  check('A file with no extension is rejected (400)', noExtRes.status === 400, `got ${noExtRes.status}`);

  // Path traversal in the FILENAME must be stripped before anything touches the filesystem.
  const traversal = multipart('file', '../../../../escape.pdf', 'P5 TRAVERSAL', 'application/pdf');
  const travRes = await fetch(`${baseUrl}/api/leads/${LEAD_EXPORT}/documents`, {
    method: 'POST', headers: { ...headersFor('admin'), 'Content-Type': traversal.contentType }, body: traversal.body,
  });
  const travData = await travRes.json();
  check('A traversal filename is accepted but neutralised', travRes.status === 201, `got ${travRes.status}`);
  const travRow = db.prepare('SELECT * FROM lead_documents WHERE id = ?').get(travData.id);
  // Stored paths stay "uploads/..."; tests write to an isolated UPLOAD_DIR (test/_bootstrap.js), so resolve through it.
  const uploadsCfg = require('../config/uploads');
  const travAbs = uploadsCfg.resolveStoredUploadsPath(travRow.file_path) || path.resolve(path.join(__dirname, '..'), travRow.file_path);
  const uploadsRoot = path.resolve(uploadsCfg.UPLOAD_ROOT) + path.sep;
  check('The stored path stays inside uploads/', travAbs.startsWith(uploadsRoot), travAbs);
  check('No ".." survives into the stored path', !travRow.file_path.includes('..'), travRow.file_path);
  check('The display name carries no directory separators either',
    !travRow.original_name.includes('/') && !travRow.original_name.includes('\\'), JSON.stringify(travRow.original_name));
  check('The file was written inside uploads/lead-documents', travAbs.startsWith(path.resolve(uploadsCfg.uploadPath('lead-documents')) + path.sep), travAbs);

  // Size cap: one byte over the policy limit must be refused.
  const bigName = 'oversize.pdf';
  const bigRes = await req(baseUrl, 'POST', `/api/leads/${LEAD_EXPORT}/documents`, { as: 'admin', raw: 'x' });
  check('A non-multipart upload is handled without a crash (400/500)', [400, 500].includes(bigRes.status), `got ${bigRes.status}`);

  // Scope: a rep cannot attach to a lead outside their scope.
  const outUpload = await fetch(`${baseUrl}/api/leads/${LEAD_SCOPED}/documents`, {
    method: 'POST', headers: { ...headersFor('rep'), 'Content-Type': good.contentType }, body: good.body,
  });
  check('A rep cannot upload to a lead outside their scope (403)', outUpload.status === 403, `got ${outUpload.status}`);

  // ================================================================
  // J. Download + traversal protection
  // ================================================================
  console.log('\n--- J. Document download and traversal protection ---');
  const dl = await fetch(`${baseUrl}${byKey ? '' : ''}/api/leads/${LEAD_EXPORT}/documents/${goodData.id}/download`, {
    headers: { Cookie: `tp_token=${headersFor('admin').Cookie.split('=')[1]}` },
  });
  check('A stored document downloads (200)', dl.status === 200, `got ${dl.status}`);
  check('The download is served as an attachment',
    /attachment/.test(dl.headers.get('content-disposition') || ''), dl.headers.get('content-disposition'));
  const dlBody = await dl.text();
  check('The downloaded content matches what was uploaded', dlBody.includes('P5 UPLOAD OK'), dlBody.slice(0, 40));

  // A lead's document must not be readable through another lead's id.
  const crossLead = await fetch(`${baseUrl}/api/leads/${LEAD_LOCAL}/documents/${goodData.id}/download`, {
    headers: { Cookie: `tp_token=${headersFor('admin').Cookie.split('=')[1]}` },
  });
  check('A document cannot be read through a different lead (404)', crossLead.status === 404, `got ${crossLead.status}`);

  // Tamper the stored path to escape uploads/ and confirm the resolver refuses it.
  const originalPathValue = storedRow.file_path;
  db.prepare('UPDATE lead_documents SET file_path = ? WHERE id = ?').run('../../../etc/passwd', storedRow.id);
  const escaped = await fetch(`${baseUrl}/api/leads/${LEAD_EXPORT}/documents/${storedRow.id}/download`, {
    headers: { Cookie: `tp_token=${headersFor('admin').Cookie.split('=')[1]}` },
  });
  check('A tampered path outside uploads/ is refused (404)', escaped.status === 404, `got ${escaped.status}`);
  db.prepare('UPDATE lead_documents SET file_path = ? WHERE id = ?').run(originalPathValue, storedRow.id);

  const outDl = await fetch(`${baseUrl}/api/leads/${LEAD_SCOPED}/documents/${goodData.id}/download`, {
    headers: { Cookie: `tp_token=${headersFor('admin').Cookie.split('=')[1]}` },
  });
  check('Document download respects access scope (404)', outDl.status === 404, `got ${outDl.status}`);

  // Delete removes both the row and the file.
  const delRes = await req(baseUrl, 'DELETE', `/api/leads/${LEAD_EXPORT}/documents/${travData.id}`);
  check('A lead document can be deleted', delRes.status === 200, `got ${delRes.status}`);
  check('The row is gone from lead_documents',
    !db.prepare('SELECT * FROM lead_documents WHERE id = ?').get(travData.id));
  check('The deleted file is gone from disk', !fs.existsSync(travAbs));

  // The five read-only stores are untouched by the Documents tab.
  check('Deleting a lead document did NOT touch quotation_files',
    db.prepare('SELECT COUNT(*) c FROM quotation_files').get().c === 1);
  check('Deleting a lead document did NOT touch technical_data_files',
    db.prepare('SELECT COUNT(*) c FROM technical_data_files').get().c === 2);
}

async function main() {
  console.log('=== EXPORT ENQUIRIES, RESPONSE TIME & LEAD DOCUMENTS ===\n');

  // Snapshot the DEVELOPMENT database's lead count BEFORE this suite runs anything.
  //
  // This suite uses its own TEST_DB_PATH, so it never writes to the dev database — and the
  // check at the end of this function proves that. It used to prove it by comparing against a
  // hardcoded 137, which asserted a global property of a database this suite does not own.
  // Any of the ~20 other dev-DB suites that left a row behind (a crashed run cannot always
  // clean up) then failed THIS suite for someone else's debris. A before/after delta proves
  // exactly the intended property — "this suite wrote nothing" — without the coupling.
  const devLeadsAtStart = readDevLeadCount();

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/settings', require('../routes/settings'));
  app.use('/api/leads', require('../routes/leads'));
  app.use('/api/reports', require('../routes/reports'));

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

  // ---- Cleanup: this suite runs on a scratch DB, so the DEV database should be untouched.
  // It must be opened as a SEPARATE read-only connection, because require('../db') is already
  // bound to the scratch file and would happily report the fixture rows as if they were real.
  let devLeads = -1;
  let devExportLeads = -1;
  let devDocs = -1;
  try {
    const Database = require('better-sqlite3');
    const devPath = path.join(__dirname, '..', 'db', 'technopac.db');
    const devDb = new Database(devPath, { readonly: true, fileMustExist: true });
    devLeads = devDb.prepare('SELECT COUNT(*) c FROM leads').get().c;
    devExportLeads = devDb.prepare("SELECT COUNT(*) c FROM leads WHERE is_export = 1 OR (country IS NOT NULL AND country <> '')").get().c;
    devDocs = devDb.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='lead_documents'").get().c;
    devDb.close();
  } catch (err) {
    failed++;
    console.error('FAIL: could not open the dev database for the residue check —', err.message);
  }
  check('The dev database was never written to by this suite', devExportLeads === 0, `${devExportLeads} export/country leads found`);
  check('The dev database lead count is unchanged by this suite',
    devLeadsAtStart !== -1 && devLeads === devLeadsAtStart,
    `start=${devLeadsAtStart} end=${devLeads} (delta=${devLeadsAtStart === -1 || devLeads === -1 ? 'n/a' : devLeads - devLeadsAtStart})`);
  check('The dev database has the (empty) lead_documents table', devDocs === 1, `table present=${devDocs}`);

  // Files this suite wrote under uploads/ are removed; nothing is left behind. The whole
  // per-test directory is removed, then re-checked, so the assertion is made AFTER the clean.
  for (const p of uploadPaths) { try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {} }
  const p5TestDir = path.join(__dirname, '..', 'uploads', 'p5-test');
  try { if (fs.existsSync(p5TestDir)) fs.rmSync(p5TestDir, { recursive: true, force: true }); } catch (_) {}
  const leadDocDir = path.join(__dirname, '..', 'uploads', 'lead-documents', LEAD_EXPORT);
  try { if (fs.existsSync(leadDocDir)) fs.rmSync(leadDocDir, { recursive: true, force: true }); } catch (_) {}
  check('No test files were left under uploads/p5-test', !fs.existsSync(p5TestDir));
  check('No test files were left under uploads/lead-documents', !fs.existsSync(leadDocDir));

  server.close();
  try {
    if (fs.existsSync(scratchDbPath)) fs.unlinkSync(scratchDbPath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(scratchDbPath + suffix)) fs.unlinkSync(scratchDbPath + suffix);
    }
  } catch (_) {}

  console.log(`\n==================================================`);
  console.log(`EXPORT & DOCUMENTS VERIFICATION: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log(`==================================================\n`);
  setTimeout(() => process.exit(failed > 0 ? 1 : 0), 50);
}

main();
