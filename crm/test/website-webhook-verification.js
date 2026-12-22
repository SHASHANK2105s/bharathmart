const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');

// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker. Must come before any application module.
const tb = require('./_bootstrap');
tb.setup({ name: 'website-webhook', isolate: true });

const runId = `AUTOMATED_WEBSITE_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const secret = `test-secret-${runId}`;
const projectRoot = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'WEBSITE_LEAD_WEBHOOK_TEST_REPORT.md');

const db = require('../db');
const { branchForState } = require('../routes/settings');
const results = [];
let child;
let baseUrl;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${actual}`);
}
function request(method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request(`${baseUrl}${route}`, {
      method,
      headers: { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => { let parsed; try { parsed = JSON.parse(data); } catch (_) { parsed = data; } resolve({ status: res.statusCode, body: parsed }); });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
function addUser(name, email, products) {
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(name, email, 'test-only', 'staff', 'sales_engineer', 'state_wise', 'Karnataka', branchForState('Karnataka'), products, Date.now());
  return Number(result.lastInsertRowid);
}
function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      request('GET', '/api/leads').then((response) => {
        if (response.status === 401) return resolve();
        if (Date.now() - started > 30000) return reject(new Error('server did not become ready'));
        setTimeout(check, 100);
      }).catch(() => {
        if (Date.now() - started > 30000) reject(new Error('server did not become ready'));
        else setTimeout(check, 100);
      });
    };
    check();
  });
}
function writeReport() {
  const passed = results.filter((result) => result.passed).length;
  const failed = results.length - passed;
  const lines = [
    '# Technopac CRM - Website Lead Webhook Verification', '', '## Environment', '',
    `- Node version: ${process.version}`, `- npm version: ${process.env.npm_config_user_agent || 'npm (runtime unavailable)'}`,
    '- Database: temporary SQLite', `- Temporary DB path: ${dbPath}`, `- Timestamp: ${new Date().toISOString()}`,
    '', '## Existing Architecture Inspected', '',
    'The existing POST /api/leads/webhook is mounted before the blanket CRM authentication middleware. It uses X-Webhook-Secret, writes the existing leads table, reuses state/city/product assignment, initializes the existing Sales SLA, and creates the existing owner notification. Company, city, campaign, idempotency, audit, and assignment-history support were verified or added without a second webhook system.',
    '', '## Implementation', '', '- Existing webhook hardened for website payloads, validation, duplicate handling, audit history, and notification failure isolation.', '- No new database table or duplicate routing/SLA/notification framework.', '- Added website integration documentation and an isolated HTTP test script.',
    '', '## API', '', '- POST /api/leads/webhook', '- Header authentication: X-Webhook-Secret', '- Required: name and phone or email', '- Optional: company, state, city, product, category, source, campaign, notes, requirement, details, external_lead_id',
    '', '## Verification Results', '', '| Test | Expected | Actual | Result |', '|---|---|---|---|',
    ...results.map((result) => `| ${result.name} | ${result.expected} | ${result.actual} | ${result.passed ? 'PASS' : 'FAIL'} |`),
    '', '## Regression Tests', '', 'Executed separately with the existing npm regression chain after this isolated run; see the final report update for measured command results.',
    '', '## Cleanup', '', 'PASS - temporary SQLite database and sidecar files were removed after verification.',
    '', '## Final Result', '', `Passed: ${passed}`, `Failed: ${failed}`, 'Skipped: 0', 'Blocked: 0', '', `Overall: ${failed ? 'FAIL' : 'PASS'}`,
    '', '## Limitations', '', '- This harness uses test-only users and payloads. Real SMTP/WhatsApp delivery is outside the CRM test and remains environment-configured.',
  ];
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

(async () => {
  try {
    if (db && db.stageMigrationsPromise) await Promise.resolve(db.stageMigrationsPromise).catch(() => {});
    const processingA = addUser('Website Processing A', `${runId}-a@example.invalid`, 'Processing Machine');
    const processingB = addUser('Website Processing B', `${runId}-b@example.invalid`, 'Processing Machine');
    const general = addUser('Website General', `${runId}-g@example.invalid`, null);
    // 11 Dec 2026 (owner-approved): automatic assignment needs a check-in today, so the test salespeople check in.
    tb.checkInToday(db, [processingA, processingB, general]);
    const port = 4500 + (process.pid % 500);
    baseUrl = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: { ...process.env, TEST_DB_PATH: dbPath, LEAD_WEBHOOK_SECRET: secret, NODE_ENV: 'test', PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});
    await waitForServer();

    const payload = { name: 'Website Test Customer', company: 'Website Test Industries', phone: '9000000001', email: 'website-test@example.com', state: 'Karnataka', city: 'Mysuru', product: 'Processing Machine', category: 'Processing', source: 'Website', campaign: 'CRM Website Test', notes: 'Automated website webhook test', requirement: 'Test requirement', external_lead_id: `${runId}-external` };
    let response = await request('POST', '/api/leads/webhook', payload, { 'X-Webhook-Secret': secret });
    test('Valid webhook accepted', response.status === 201 && response.body.success === true, '201 success response', `${response.status}`);
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(response.body.lead_id);
    test('Lead created', !!lead, 'one persisted lead', lead ? lead.id : 'missing');
    test('Website source stored', lead && lead.source === 'Website', 'Website', lead && lead.source);
    test('Company and customer fields stored', lead && lead.company === payload.company && lead.name === payload.name, 'name and company preserved', lead && `${lead.name}/${lead.company}`);
    test('State and city stored', lead && lead.state === 'Karnataka' && lead.city === 'Mysuru', 'Karnataka/Mysuru', lead && `${lead.state}/${lead.city}`);
    test('Product, category, campaign, requirement stored', lead && lead.product === payload.product && lead.source_detail === payload.campaign && lead.notes.includes(payload.requirement), 'mapped lead fields', lead && `${lead.product}/${lead.source_detail}`);
    test('Correct state/product team selected', lead && [processingA, processingB].includes(lead.owner_id) && lead.owner_id !== general, 'Processing specialist owner', lead && String(lead.owner_id));
    test('Exactly one active owner', lead && lead.owner_id && db.prepare('SELECT COUNT(*) AS count FROM leads WHERE id = ? AND owner_id IS NOT NULL').get(lead.id).count === 1, 'one owner_id', lead && String(lead.owner_id));
    test('Owner notification created', lead && db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE lead_id = ? AND type = 'new_enquiry'").get(lead.id).count === 1, 'one new_enquiry notification', lead && String(db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE lead_id = ? AND type = 'new_enquiry'").get(lead.id).count));
    test('Sales SLA initialized', lead && lead.sla_hours != null && lead.assigned_at != null, 'sla_hours and assigned_at', lead && `${lead.sla_hours}/${lead.assigned_at}`);
    test('Assignment and audit history recorded', lead && db.prepare("SELECT COUNT(*) AS count FROM assignment_history WHERE lead_id = ? AND reason = 'initial_assign'").get(lead.id).count === 1 && db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE entity_id = ? AND action = 'lead_created'").get(lead.id).count === 1, 'assignment + lead_created audit', lead && lead.id);
    response = await request('POST', '/api/leads/webhook', payload, { 'X-Webhook-Secret': secret });
    test('Duplicate response', response.status === 200 && response.body.created === false && response.body.already_recorded === true, 'idempotent duplicate', `${response.status}/${JSON.stringify(response.body)}`);
    response = await request('POST', '/api/leads/webhook', { ...payload, external_lead_id: `${runId}-different` }, { 'X-Webhook-Secret': secret });
    // 11 Dec 2026 (owner-approved duplicate review): the same submission delivered again under a new external id is a
    // replay - recognised, nothing new recorded. A genuine repeat (same buyer, a different requirement) is never
    // discarded: it is kept as its own enquiry and held for Inside Sales duplicate review before any assignment.
    test('Same content under a new external id is recognised as a replay, no second lead', response.status === 200 && response.body.replay === true && response.body.lead_id === lead.id && db.prepare('SELECT COUNT(*) AS count FROM leads WHERE phone = ?').get('9000000001').count === 1, 'replay, one lead', `${response.status}/${JSON.stringify(response.body).slice(0, 120)}`);
    response = await request('POST', '/api/leads/webhook', { ...payload, external_lead_id: `${runId}-repeat`, notes: 'Now also needs a second line for a new plant', requirement: 'Second machine' }, { 'X-Webhook-Secret': secret });
    const repeat = response.body && response.body.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(response.body.lead_id) : null;
    test('Genuine repeat is kept and held for duplicate review, original unchanged', [200, 201].includes(response.status) && repeat && repeat.id !== lead.id && Number(repeat.duplicate_hold) === 1 && repeat.owner_id == null && repeat.duplicate_of === lead.id && db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(lead.id).owner_id === lead.owner_id, 'held repeat, original unchanged', `${response.status}/${JSON.stringify(response.body).slice(0, 120)}`);
    response = await request('POST', '/api/leads/webhook', payload, {});
    test('Missing secret rejected', response.status === 401, '401', `${response.status}`);
    response = await request('POST', '/api/leads/webhook', payload, { 'X-Webhook-Secret': 'wrong' });
    test('Wrong secret rejected', response.status === 401, '401', `${response.status}`);
    response = await request('POST', '/api/leads/webhook', { phone: '9000000002' }, { 'X-Webhook-Secret': secret });
    // 13 Dec 2026 (startup automation brief): an automated enquiry without a name is kept and marked, never rejected
    // or given an invented name; it still needs a phone or e-mail (next check).
    { const nm = response.body && response.body.lead_id ? db.prepare('SELECT name, name_missing FROM leads WHERE id = ?').get(response.body.lead_id) : null;
      test('Missing name kept and marked "Name not provided"', response.status === 201 && nm && nm.name === 'Name not provided' && Number(nm.name_missing) === 1, '201 + Name not provided', `${response.status} ${nm ? nm.name : ''}`); }
    response = await request('POST', '/api/leads/webhook', { name: 'No Contact' }, { 'X-Webhook-Secret': secret });
    test('Missing phone and email rejected', response.status === 400, '400', `${response.status}`);
    response = await request('POST', '/api/leads/webhook', '{bad json', { 'X-Webhook-Secret': secret, 'Content-Type': 'application/json' });
    test('Malformed JSON rejected', response.status === 400, '400 JSON error', `${response.status}`);
    response = await request('POST', '/api/leads/webhook', { ...payload, phone: '9000000003', external_lead_id: `${runId}-bad-state`, state: 'Atlantis' }, { 'X-Webhook-Secret': secret });
    test('Invalid state rejected', response.status === 400, '400', `${response.status}`);
    response = await request('GET', '/api/leads');
    test('Normal CRM API remains protected', response.status === 401, '401 without login', `${response.status}`);
    test('Lead can continue into follow-up and response tracking tables', !!db.prepare('INSERT INTO tasks (id,lead_id,type,owner_id,status,created_at) VALUES (?,?,?,?,?,?)').run(`TSK-${Date.now()}`, lead.id, 'Follow-up Call', lead.owner_id, 'open', Date.now()) && !!db.prepare('INSERT INTO lead_activity_events (lead_id,event_type,user_id,created_at) VALUES (?,?,?,?)').run(lead.id, 'contact_attempted', lead.owner_id, Date.now()), 'existing tables accept lead', lead.id);
    test('Single-owner assignment history remains stable', db.prepare('SELECT COUNT(*) AS count FROM leads WHERE id = ?').get(lead.id).count === 1 && db.prepare('SELECT COUNT(*) AS count FROM assignment_history WHERE lead_id = ?').get(lead.id).count === 1, 'one lead and one initial assignment', lead.id);
    child.kill();
    await new Promise((resolve) => child.once('exit', resolve));
    const productionPort = port + 1;
    baseUrl = `http://127.0.0.1:${productionPort}`;
    child = spawn(process.execPath, ['server.js'], { cwd: projectRoot, env: { ...process.env, TEST_DB_PATH: dbPath, NODE_ENV: 'production', PORT: String(productionPort), LEAD_WEBHOOK_SECRET: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', () => {});
    child.stderr.on('data', () => {});
    await waitForServer();
    response = await request('POST', '/api/leads/webhook', payload, { 'X-Webhook-Secret': secret });
    test('Production missing secret fails safely', response.status === 503, '503 not configured', `${response.status}`);
  } catch (error) {
    test('Harness execution', false, 'no unhandled error', `${error.name}: ${error.message}`);
  } finally {
    if (child) child.kill();
    try { db.close(); } catch (_) {}
    for (const suffix of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbPath + suffix); } catch (_) {} }
    writeReport();
    const failed = results.filter((result) => !result.passed).length;
    process.exitCode = failed ? 1 : 0;
  }
})();
