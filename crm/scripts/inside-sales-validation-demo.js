'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const APP_ROOT = path.resolve(__dirname, '..');
const ROOT_MARKER = '.technopac-test-root';
const MANIFEST = 'inside-sales-validation-demo.json';
const DEMO_KIND = 'technopac-inside-sales-validation-demo';
const ROOT = path.resolve(process.env.TP_INSIDE_SALES_DEMO_ROOT
  || path.join(os.tmpdir(), 'technopac-test-inside-sales-validation-demo'));
const PASSWORD = 'DemoValidation!2026';
const PHONE_BASE = '20255501';
const DEMO_NAME = 'DEMO-VALIDATION';

function assertSafeRoot(root, sessionId) {
  const resolved = path.resolve(root);
  const temp = fs.realpathSync(os.tmpdir());
  if (path.dirname(resolved) !== temp || path.basename(resolved) !== path.basename(ROOT)) {
    throw new Error(`Refusing unexpected demo root: ${resolved}`);
  }
  const stat = fs.lstatSync(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(resolved) !== resolved) {
    throw new Error('The demo root must be a real, non-symlink directory.');
  }
  const marker = fs.readFileSync(path.join(resolved, ROOT_MARKER), 'utf8').trim();
  const manifest = JSON.parse(fs.readFileSync(path.join(resolved, MANIFEST), 'utf8'));
  if (marker !== sessionId || manifest.kind !== DEMO_KIND || manifest.session_id !== sessionId) {
    throw new Error('The demo root marker or manifest does not match; refusing to use it.');
  }
  return manifest;
}

function openRoot() {
  if (!fs.existsSync(ROOT)) {
    fs.mkdirSync(ROOT, { recursive: false });
    const sessionId = crypto.randomUUID().replace(/-/g, '');
    const now = Date.now();
    const manifest = {
      kind: DEMO_KIND,
      session_id: sessionId,
      created_at: now,
      demo_date: new Date(now + 5.5 * 3600000).toISOString().slice(0, 10),
      records: {},
      rejected_intake: [],
      before_counts: null,
      after_counts: null,
      server: null,
    };
    fs.writeFileSync(path.join(ROOT, ROOT_MARKER), sessionId, { flag: 'wx' });
    fs.writeFileSync(path.join(ROOT, MANIFEST), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  }
  const initial = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST), 'utf8'));
  return assertSafeRoot(ROOT, initial.session_id);
}

let manifest = openRoot();
const dbPath = path.join(ROOT, 'crm.sqlite');
const backupPath = path.join(ROOT, 'backups');
fs.mkdirSync(backupPath, { recursive: true });
let runningServer = null;

const tb = require('../test/_bootstrap');
tb.setup({
  name: 'inside-sales-validation-demo',
  isolate: false,
  env: {
    TEST_TEMP_ROOT: ROOT,
    TEST_DB_PATH: dbPath,
    TEST_BACKUP_DIR: backupPath,
    TEST_SESSION_ID: manifest.session_id,
    TEST_ARTIFACT_DIR: path.join(ROOT, 'artifacts'),
    BACKUP_DIR: path.join(ROOT, 'app-backups'),
    UPLOAD_DIR: path.join(ROOT, 'uploads'),
    SMTP_HOST: '',
    WA_ACCESS_TOKEN: '',
    WA_PHONE_NUMBER_ID: '',
    TELEPHONY_MODE: 'simulation',
  },
});

const db = require('../db');
const { SECRET } = require('../middleware/auth');
const coverage = require('../services/sales-engineer-coverage');

function writeManifest() {
  fs.writeFileSync(path.join(ROOT, MANIFEST), JSON.stringify(manifest, null, 2), 'utf8');
}

function todayIst() {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
}

function ensureBranch(code, name, state, city) {
  const existing = db.prepare('SELECT * FROM branches WHERE code=?').get(code);
  if (existing) {
    if (existing.state !== state || existing.city !== city) throw new Error(`Unexpected branch fixture conflict: ${code}`);
    return existing.id;
  }
  return db.prepare(`INSERT INTO branches (code,branch_name,state,city,is_active,created_at)
    VALUES (?,?,?,?,1,?)`).run(code, name, state, city, Date.now()).lastInsertRowid;
}

function ensureUser(key, data) {
  const email = data.email.toLowerCase();
  let row = db.prepare('SELECT * FROM users WHERE lower(email)=?').get(email);
  if (row) {
    if (!String(row.name).startsWith(DEMO_NAME) || row.tier !== data.tier || row.role !== data.role) {
      throw new Error(`Refusing to overwrite a non-demo user with email ${email}`);
    }
    return Number(row.id);
  }
  const id = Number(db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,
     availability_status,employee_code,department,designation,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,'Active',?,?,?,?)`).run(
      `${DEMO_NAME} ${data.name}`, email, bcrypt.hashSync(PASSWORD, 10), data.role, data.tier,
      data.scope || 'all_india', data.state || null, data.state || null,
      `DV-${key.toUpperCase()}`, data.department || null, data.designation || null, Date.now(),
    ).lastInsertRowid);
  manifest.users ||= {};
  manifest.users[key] = id;
  writeManifest();
  return id;
}

function addAttendance(userId) {
  const now = Date.now();
  db.prepare(`INSERT INTO attendance (user_id,work_date,check_in_at,status,created_at,breaks)
    VALUES (?,?,?,'checked_in',?,'[]')
    ON CONFLICT(user_id,work_date) DO UPDATE SET status='checked_in',check_out_at=NULL`)
    .run(userId, todayIst(), now, now);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(userId);
}

function tokenFor(userId) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!u) throw new Error(`Demo user ${userId} does not exist.`);
  return jwt.sign({
    id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier,
    access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true,
  }, SECRET, { expiresIn: '12h' });
}

async function fetchJson(url, { userId, method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      ...(userId ? { Cookie: `tp_token=${tokenFor(userId)}` } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  });
  let payload;
  try { payload = await response.json(); } catch (_) { payload = null; }
  return { status: response.status, ok: response.ok, body: payload };
}

async function ensureServer() {
  if (manifest.server?.port) {
    try {
      const response = await fetch(`http://127.0.0.1:${manifest.server.port}/`, { signal: AbortSignal.timeout(1000) });
      if (response.status < 500) return `http://127.0.0.1:${manifest.server.port}`;
    } catch (_) {}
  }
  const server = await tb.startTestServer({ timeoutMs: 120000 });
  runningServer = server;
  manifest.server = { port: server.port, pid: server.child.pid, started_at: Date.now() };
  writeManifest();
  return server.baseUrl;
}

async function ensureLead(baseUrl, actorId, ref, fields) {
  const company = `${DEMO_NAME} ${manifest.demo_date.replace(/-/g, '')} ${ref}`;
  const existing = db.prepare('SELECT id FROM leads WHERE company=?').get(company);
  if (existing) {
    manifest.records[ref] = String(existing.id);
    return { id: String(existing.id), created: false };
  }
  const body = {
    name: `${DEMO_NAME} ${ref} Contact`,
    company,
    phone: fields.phone || null,
    email: fields.email || `${ref.toLowerCase()}@example.invalid`,
    source: fields.source || 'Phone Call',
    source_detail: fields.source_detail || `Simulation only; reference ${ref}`,
    product: fields.product === undefined ? 'Pouch Packing Machine' : fields.product,
    state: fields.state === undefined ? 'Karnataka' : fields.state,
    city: fields.city === undefined ? 'Bengaluru' : fields.city,
    pincode: fields.pincode || undefined,
    notes: `${DEMO_NAME} reference ${ref}. ${fields.notes || 'Fictional training enquiry; do not contact.'}`,
    request_type: fields.request_type,
    allow_duplicate: fields.allow_duplicate === true,
  };
  for (const key of Object.keys(body)) if (body[key] === undefined || body[key] === null) delete body[key];
  const result = await fetchJson(`${baseUrl}/api/leads`, { userId: actorId, method: 'POST', body });
  if (result.status !== 201) throw new Error(`Intake failed for ${ref}: HTTP ${result.status} ${JSON.stringify(result.body)}`);
  const id = String(result.body.id);
  manifest.records[ref] = id;
  writeManifest();
  return { id, created: true, result: result.body };
}

function recordRef(ref) {
  const id = manifest.records[ref];
  if (!id) throw new Error(`Missing seeded reference ${ref}`);
  return id;
}

async function ensureInvalid(baseUrl, actorId, ref, reasonCode, reason) {
  const id = recordRef(ref);
  const latest = db.prepare('SELECT event FROM lead_invalid_enquiry_events WHERE lead_id=? ORDER BY id DESC LIMIT 1').get(id);
  if (latest?.event === 'marked_invalid') return;
  const result = await fetchJson(`${baseUrl}/api/enquiry-desk/leads/${encodeURIComponent(id)}/invalid`, {
    userId: actorId, method: 'POST', body: { reason_code: reasonCode, reason },
  });
  if (result.status !== 200) throw new Error(`Could not flag ${ref} invalid: HTTP ${result.status} ${JSON.stringify(result.body)}`);
}

async function ensureWrongNumber(baseUrl, ref, remarks, engineerId) {
  const id = recordRef(ref);
  const lead = db.prepare('SELECT disposition FROM leads WHERE id=?').get(id);
  if (lead?.disposition === 'wrong_number') return;
  const result = await fetchJson(`${baseUrl}/api/leads/${encodeURIComponent(id)}/call-log`, {
    userId: engineerId,
    method: 'POST',
    body: { direction: 'Outgoing', disposition: 'wrong_number', remarks },
  });
  if (result.status !== 201 && result.status !== 200) {
    throw new Error(`Sales Engineer call outcome failed for ${ref}: HTTP ${result.status} ${JSON.stringify(result.body)}`);
  }
}

function createUsers() {
  const now = Date.now();
  for (const [code, name, state, city] of [
    ['KA-CITY', 'Karnataka City Branch', 'Karnataka', 'Bengaluru'],
    ['TN-CITY', 'Tamil Nadu City Branch', 'Tamil Nadu', 'Chennai'],
    ['AP-CITY', 'Andhra Pradesh City Branch', 'Andhra Pradesh', 'Vijayawada'],
    ['MH-CITY', 'Maharashtra City Branch', 'Maharashtra', 'Pune'],
  ]) ensureBranch(`DV-${code}`, `${DEMO_NAME} ${name}`, state, city);

  const ids = {
    inside: ensureUser('inside', { name: 'Inside Sales', email: 'demo.insidesales@example.invalid', role: 'staff', tier: 'inside_sales', designation: 'Inside Sales Demo' }),
    admin: ensureUser('admin', { name: 'Super Admin', email: 'demo.superadmin@example.invalid', role: 'admin', tier: 'super_admin', designation: 'Demo Administrator' }),
    seKa1: ensureUser('se-ka-1', { name: 'Sales Engineer Karnataka 1', email: 'demo.se.ka1@example.invalid', role: 'staff', tier: 'sales_engineer', scope: 'self_leads_only', state: 'Karnataka', department: 'Sales', designation: 'Sales Engineer' }),
    seKa2: ensureUser('se-ka-2', { name: 'Sales Engineer Karnataka 2', email: 'demo.se.ka2@example.invalid', role: 'staff', tier: 'sales_engineer', scope: 'self_leads_only', state: 'Karnataka', department: 'Sales', designation: 'Sales Engineer' }),
    seKa3: ensureUser('se-ka-3', { name: 'Sales Engineer Karnataka 3', email: 'demo.se.ka3@example.invalid', role: 'staff', tier: 'sales_engineer', scope: 'self_leads_only', state: 'Karnataka', department: 'Sales', designation: 'Sales Engineer' }),
    seTn: ensureUser('se-tn', { name: 'Sales Engineer Tamil Nadu', email: 'demo.se.tn@example.invalid', role: 'staff', tier: 'sales_engineer', scope: 'self_leads_only', state: 'Tamil Nadu', department: 'Sales', designation: 'Sales Engineer' }),
    seAp: ensureUser('se-ap', { name: 'Sales Engineer Andhra Pradesh', email: 'demo.se.ap@example.invalid', role: 'staff', tier: 'sales_engineer', scope: 'self_leads_only', state: 'Andhra Pradesh', department: 'Sales', designation: 'Sales Engineer' }),
    amc: ensureUser('amc', { name: 'AMC Coordinator', email: 'demo.amc@example.invalid', role: 'staff', tier: 'amc_coordinator', scope: 'state_wise', state: 'Karnataka', department: 'AMC', designation: 'AMC Coordinator' }),
  };

  const engineerCoverage = [
    [ids.seKa1, [{ state: 'Karnataka', all_cities: true }]],
    [ids.seKa2, [{ state: 'Karnataka', all_cities: true }, { state: 'Tamil Nadu', all_cities: true }]],
    [ids.seKa3, [{ state: 'Karnataka', all_cities: true }, { state: 'Andhra Pradesh', all_cities: true }]],
    [ids.seTn, [{ state: 'Tamil Nadu', all_cities: true }]],
    [ids.seAp, [{ state: 'Andhra Pradesh', all_cities: true }]],
  ];
  for (const [id, states] of engineerCoverage) {
    coverage.validateAndSave(id, { states, product_families: [], all_products: true });
    addAttendance(id);
  }
  addAttendance(ids.inside);
  return ids;
}

async function rejectedIntakeProbes(baseUrl, actorId) {
  if (manifest.rejected_intake.length) return;
  const cases = [
    ['invalid_phone', { name: `${DEMO_NAME} invalid-phone probe`, phone: '12x', email: 'probe-phone@example.invalid', state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Phone Call' }],
    ['invalid_email', { name: `${DEMO_NAME} invalid-email probe`, phone: `${PHONE_BASE}91`, email: 'not-an-email', state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Phone Call' }],
    ['no_usable_contact', { name: `${DEMO_NAME} no-contact probe`, state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Phone Call' }],
  ];
  for (const [scenario, body] of cases) {
    const result = await fetchJson(`${baseUrl}/api/leads`, { userId: actorId, method: 'POST', body });
    if (result.status !== 400) throw new Error(`Expected intake to reject ${scenario}; got HTTP ${result.status}`);
    manifest.rejected_intake.push({ scenario, status: result.status, code: result.body?.code || null, error: result.body?.error || null });
  }
  writeManifest();
}

async function seed(baseUrl, ids) {
  const before = await fetchJson(`${baseUrl}/api/enquiry-desk?from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });
  if (!before.ok) throw new Error(`Could not read the initial Inside Sales desk: HTTP ${before.status}`);
  manifest.before_counts ||= before.body.counts;

  let phoneSequence = 1;
  const nextPhone = () => `${PHONE_BASE}${String(phoneSequence++).padStart(2, '0')}`;
  const fixedPhone = (n) => `${PHONE_BASE}${String(n).padStart(2, '0')}`;
  const make = async (ref, fields = {}) => ensureLead(baseUrl, ids.inside, ref, fields);

  const detailCases = [
    ['DM01-PRODUCT-MISSING', { product: null, notes: 'Customer did not identify the machine or product.' }],
    ['DM02-CITY-MISSING', { city: null, notes: 'Customer gave a machine requirement but did not give a city.' }],
    ['DM03-STATE-AND-LOCATION-MISSING', { source: 'Phone Call', state: null, city: null, product: null, notes: 'No state, city or machine requirement was captured.' }],
    ['DM04-MULTIPLE-DETAILS-MISSING', { city: null, product: null, notes: 'Both the city and machine requirement are missing.' }],
    ['DM05-MACHINE-NOT-IDENTIFIED', { product: null, notes: 'Customer wants a packaging solution but has not identified a machine.' }],
  ];
  for (const [ref, fields] of detailCases) await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, { phone: nextPhone(), ...fields });

  const duplicatePairs = [
    ['DUP01-PHONE-SOURCE', 'Website', 'Meta Ads', 'Pouch Packing Machine', 'Pouch Packing Machine', fixedPhone(81), fixedPhone(81), 'dup01a@example.invalid', 'dup01b@example.invalid'],
    ['DUP02-EMAIL-SOURCE', 'Google Ads', 'IndiaMART', 'Filling Machine', 'Filling Machine', fixedPhone(82), fixedPhone(83), 'dup02@example.invalid', 'dup02@example.invalid'],
    ['DUP03-DIFFERENT-MACHINE', 'Website', 'Walk-in / Manual Entry', 'Pouch Packing Machine', 'Filling Machine', fixedPhone(84), fixedPhone(84), 'dup03a@example.invalid', 'dup03b@example.invalid'],
    ['DUP04-GENUINE-REPEAT', 'Phone Call', 'Referrals', 'Labeling Machine', 'Labeling Machine', fixedPhone(85), fixedPhone(85), 'dup04@example.invalid', 'dup04@example.invalid'],
    ['DUP05-SAME-REQUIREMENT-SOURCES', 'Google Ads', 'Meta Ads', 'Filling Machine', 'Filling Machine', fixedPhone(86), fixedPhone(86), 'dup05a@example.invalid', 'dup05b@example.invalid'],
  ];
  for (const [ref, firstSource, secondSource, firstProduct, secondProduct, firstPhone, secondPhone, firstEmail, secondEmail] of duplicatePairs) {
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}-ORIGINAL`, {
      phone: firstPhone, email: firstEmail, source: firstSource, product: firstProduct,
      notes: `Original matching enquiry for ${ref}.`,
    });
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}-FOLLOWUP`, {
      phone: secondPhone, email: secondEmail, source: secondSource, product: secondProduct,
      allow_duplicate: true,
      notes: `Second simulated source submission for ${ref}; retain as a separate enquiry.`,
    });
  }

  const invalidCases = [
    ['INV01-SPAM', 'spam_or_promotion', 'Promotional spam with no genuine machine enquiry.', 'Unsolicited promotion; no buying requirement.'],
    ['INV02-UNRELATED', 'unrelated', 'The message is unrelated to Technopac products or services.', 'Unrelated request for a personal loan.'],
    ['INV03-INCORRECT-CONTACT', 'incorrect_contact', 'The person reached confirmed this contact does not belong to the named customer.', 'Customer identity could not be verified.'],
    ['INV04-OTHER-REASON', 'other', 'The submitted enquiry was explicitly reviewed and found invalid.', 'No coherent request was provided.'],
    ['INV05-MEANINGLESS', 'unrelated', 'The enquiry contains meaningless text and no identifiable requirement.', 'Message: test abc xyz.'],
  ];
  for (const [ref, reasonCode, reason, notes] of invalidCases) {
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, { phone: nextPhone(), notes });
    await ensureInvalid(baseUrl, ids.inside, `${manifest.demo_date.replace(/-/g, '')}-${ref}`, reasonCode, reason);
  }

  const locationCases = [
    ['LOC01-MISSPELLED-CITY', { state: 'Karnataka', city: 'Bangaluru', notes: 'City name entered with a spelling error.' }],
    ['LOC02-CITY-STATE-MISMATCH', { state: 'Karnataka', city: 'Coimbatore', notes: 'Entered city belongs to a different state.' }],
    ['LOC03-AMBIGUOUS-CITY', { source: 'Phone Call', state: null, city: 'Aurangabad', notes: 'City name could refer to more than one state.' }],
    ['LOC04-PIN-CITY-MISMATCH', { state: 'Karnataka', city: 'Mysuru', pincode: '560001', notes: 'PIN code does not match the entered city.' }],
    ['LOC05-LOCATION-INSUFFICIENT', { source: 'Phone Call', state: null, city: null, notes: 'The caller could not provide enough location information.' }],
  ];
  for (const [ref, fields] of locationCases) await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, { phone: nextPhone(), ...fields });

  const numberCases = [
    ['NUM01-WRONG-PHONE', 'Wrong phone number; the submitted number belongs to somebody else.'],
    ['NUM02-WRONG-PERSON', 'Wrong person answered and could not identify the customer.'],
    ['NUM03-CORRECTION-NEEDED', 'Customer contact number requires correction before another call.'],
    ['NUM04-INVALID-REPORTED', 'The engineer reported that the number is invalid.'],
    ['NUM05-NEW-NUMBER-AVAILABLE', 'Customer supplied a corrected test number for Inside Sales to record: 2025550199.'],
  ];
  for (let i = 0; i < numberCases.length; i++) {
    const [ref, remarks] = numberCases[i];
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, { phone: nextPhone(), notes: `Sales Engineer call scenario: ${remarks}` });
    const id = recordRef(`${manifest.demo_date.replace(/-/g, '')}-${ref}`);
    const owner = Number(db.prepare('SELECT owner_id FROM leads WHERE id=?').get(id)?.owner_id);
    if (!owner) throw new Error(`${ref} did not reach an eligible Sales Engineer before the call outcome.`);
    await ensureWrongNumber(baseUrl, `${manifest.demo_date.replace(/-/g, '')}-${ref}`, remarks, owner);
  }

  const reviewCases = [
    ['TYPE01-NEW-MACHINE-SALES', 'Customer asked about a new packaging machine but did not confirm whether they want a quote or service.'],
    ['TYPE02-SERVICE-COMPLAINT', 'Machine is stopped; customer is unsure whether to request a repair visit or a replacement.'],
    ['TYPE03-NEW-AMC', 'Customer wants annual maintenance but did not confirm whether an existing contract exists.'],
    ['TYPE04-AMC-RENEWAL', 'Customer mentions an AMC renewal and requests a follow-up, but the contract status is unclear.'],
    ['TYPE05-SPARE-PARTS', 'Customer needs a spare part but has not identified the machine or part number.'],
  ];
  for (const [ref, notes] of reviewCases) {
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, {
      request_type: 'review', product: 'AMC / Service Only', notes,
    });
  }

  for (const [ref, source] of [
    ['VALID01-GOOGLE-ADS', 'Google Ads'],
    ['VALID02-META-ADS', 'Meta Ads'],
    ['VALID03-WEBSITE', 'Website'],
    ['VALID04-INDIAMART', 'IndiaMART'],
    ['VALID05-WALKIN', 'Walk-in / Manual Entry'],
  ]) {
    await make(`${manifest.demo_date.replace(/-/g, '')}-${ref}`, {
      source, source_detail: 'Simulated source only; no external integration was called.',
      phone: nextPhone(),
      product: 'Pouch Packing Machine',
      notes: 'Complete fictional sales enquiry for comparison; no customer contact permitted.',
    });
  }

  await make(`${manifest.demo_date.replace(/-/g, '')}-NO-ELIGIBLE-ENGINEER`, {
    state: 'Maharashtra', city: 'Pune', source: 'Website',
    product: 'Pouch Packing Machine',
    notes: 'Assignment exception demonstration: no demo Sales Engineer has Maharashtra coverage.',
  });

  await rejectedIntakeProbes(baseUrl, ids.inside);
  const after = await fetchJson(`${baseUrl}/api/enquiry-desk?from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });
  if (!after.ok) throw new Error(`Could not verify the populated desk: HTTP ${after.status}`);
  manifest.after_counts = after.body.counts;
  manifest.last_seeded_at = Date.now();
  writeManifest();

  const checks = {};
  for (const queue of ['details', 'duplicates', 'invalid', 'location', 'number', 'routing']) {
    const result = await fetchJson(`${baseUrl}/api/enquiry-desk?queue=${queue}&from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });
    if (!result.ok) throw new Error(`Could not verify ${queue} queue: HTTP ${result.status}`);
    checks[queue] = { card_count: result.body.counts[queue], filtered_total: result.body.total, visible: result.body.items.length };
    if (checks[queue].card_count !== checks[queue].filtered_total) {
      throw new Error(`${queue} card/list mismatch: ${checks[queue].card_count} versus ${checks[queue].filtered_total}`);
    }
  }
  const pagination = await fetchJson(`${baseUrl}/api/enquiry-desk?queue=details&per_page=2&page=2&from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });
  const search = await fetchJson(`${baseUrl}/api/enquiry-desk?queue=new&search=VALID01-GOOGLE-ADS&from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });
  const clear = await fetchJson(`${baseUrl}/api/enquiry-desk?queue=new&from=${manifest.demo_date}&to=${manifest.demo_date}`, { userId: ids.inside });

  console.log(JSON.stringify({
    url: baseUrl,
    demo_date_ist: manifest.demo_date,
    isolated_database: dbPath,
    login: { inside_sales: 'demo.insidesales@example.invalid', password: PASSWORD },
    demo_users: Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, db.prepare('SELECT email FROM users WHERE id=?').get(id).email])),
    before_counts: manifest.before_counts,
    queue_checks: checks,
    search_test: { status: search.status, total: search.body?.total },
    clear_filter_test: { status: clear.status, total: clear.body?.total },
    pagination_test: { status: pagination.status, page: pagination.body?.page, pages: pagination.body?.pages, per_page: pagination.body?.per_page },
    rejected_intake: manifest.rejected_intake,
    references: manifest.records,
    after_counts: manifest.after_counts,
    session_id_for_scoped_removal: manifest.session_id,
  }, null, 2));
}

async function main() {
  const mode = process.argv[2] || 'seed';
  if (mode === 'remove') {
    const confirm = process.argv.find((arg) => arg.startsWith('--confirm='))?.slice('--confirm='.length);
    if (confirm !== manifest.session_id) {
      throw new Error(`Removal refused. Stop the demo server, then rerun with --confirm=${manifest.session_id}`);
    }
    if (manifest.server?.port) {
      try {
        await fetch(`http://127.0.0.1:${manifest.server.port}/`, { signal: AbortSignal.timeout(1000) });
        throw new Error(`Demo server still responds on port ${manifest.server.port}; stop it before removal.`);
      } catch (error) {
        if (error.message.includes('still responds')) throw error;
      }
    }
    await db.stageMigrationsPromise;
    db.close();
    assertSafeRoot(ROOT, manifest.session_id);
    const tmp = fs.realpathSync(os.tmpdir());
    if (path.dirname(ROOT) !== tmp || !path.basename(ROOT).startsWith('technopac-test-inside-sales-validation-demo')) {
      throw new Error('Refusing to remove a path outside the named temporary demo directory.');
    }
    fs.rmSync(ROOT, { recursive: true, force: false });
    console.log(`Removed isolated demo database and demo artifacts at ${ROOT}`);
    return;
  }

  await db.stageMigrationsPromise;
  if (mode === 'status') {
    const rows = db.prepare(`SELECT id,company,status,owner_id,details_missing,duplicate_hold,request_type,disposition
      FROM leads WHERE company LIKE ? ORDER BY created_at`).all(`${DEMO_NAME}%`);
    console.log(JSON.stringify({ root: ROOT, database: dbPath, demo_date_ist: manifest.demo_date, server: manifest.server, records: rows }, null, 2));
    db.close();
    return;
  }
  if (mode !== 'seed') throw new Error('Use: seed, status, or remove --confirm=<session_id>');
  const ids = createUsers();
  const baseUrl = await ensureServer();
  try {
    await seed(baseUrl, ids);
  } catch (error) {
    console.error(error.stack || error.message);
    process.exitCode = 1;
    if (runningServer) await runningServer.stop();
    db.close();
    return;
  }
  console.log(`Demo CRM remains available at ${baseUrl}. Press Ctrl+C to stop this launcher.`);
  await new Promise((resolve) => {
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      if (runningServer) await runningServer.stop();
      db.close();
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  db.close();
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
  try { db.close(); } catch (_) {}
});
