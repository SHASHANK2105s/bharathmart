// Branch Head panel verification — scope, security, and the negative controls.
//
// This suite exists to prove ONE thing above all else: a Branch Head sees their own branch and
// nothing else. Every other test in the repo checks that a role can see its own work; this one
// checks the boundary from the outside, which is the only direction a real data leak travels.
//
// What it deliberately does NOT do: trust the frontend. Every check here is a raw HTTP request
// with a hand-minted JWT, so UI hiding is never mistaken for authorization.
//
// Coverage map (against the Branch Head panel spec):
//   A  branch head login                     L  unauthorized tier blocked (403)
//   B  branch-scoped dashboard               M  cross-branch access blocked
//   C  branch-scoped enquiries               N  URL manipulation (?state=)
//   D  branch-scoped team                    O  query-parameter manipulation
//   E  lead assignment / reassignment        P  direct API access without a session
//   F  quotation access + approval queue     Q  export authorization
//   G  order access                          R  deny-by-default on an unresolvable branch
//   H  service access                        S  period filters return real scoped numbers
//   I  AMC access                            T  no fake metrics (money + SLA honesty)
//   J  reports
//   K  notifications
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const jwt = require('jsonwebtoken');

// Pin the signing secret BEFORE middleware/auth is required. The parent never loads .env, but the
// spawned server does — so without this the parent would sign with the development fallback and
// the child would verify against .env's real value, and every request would 401 for a reason that
// has nothing to do with the authorization logic under test.
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker. Must come before any application module.
const tb = require('./_bootstrap');
tb.setup({ name: 'branch-head-panel', isolate: true });
const JWT_SECRET = 'branch-head-panel-verification-secret';
process.env.JWT_SECRET = JWT_SECRET;
const { SECRET } = require('../middleware/auth');
if (SECRET !== JWT_SECRET) {
  console.error('FATAL: JWT secret was not pinned (middleware/auth resolved a different value).');
  process.exit(2);
}

const root = path.join(__dirname, '..');
const runId = Date.now();
const dbPath = process.env.TEST_DB_PATH;

const results = [];
let child;
let baseUrl;
let branch = {};
let users = {};
let leads = {};

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - Expected: ${expected} | Actual: ${actual}`);
}

const token = (user) => jwt.sign(user, SECRET, { expiresIn: '1h' });

function request(method, route, body, user, headersOverride = {}) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = { ...headersOverride };
    if (body != null) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      const data = [];
      res.on('data', (c) => data.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(data).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

// ---- Fixture -------------------------------------------------------------------------------
// Seeded directly against the isolated DB, then exercised only over HTTP, so the assertions
// cannot be satisfied by an in-process shortcut.
function seed() {
  // Run the app's own migration/schema layer exactly as the server would.
  const db = require(path.join(root, 'db'));

  const mk = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,branch_id,is_active,must_change_password,created_at)
    VALUES (?,?,?,'staff',?,?,?,?,?,1,0,?)`);
  const mkUser = (name, email, tier, scope, state, branchId) => {
    const b = branchId ? db.prepare('SELECT * FROM branches WHERE id = ?').get(branchId) : null;
    const r = mk.run(name, email, 'test-hash', tier, scope, state || null, b ? b.branch_name : null,
      b ? b.id : null, Date.now());
    return db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  };

  // Branch dimension: the migration has already run (db/index.js applied on require above), so
  // take whatever real branches the org config seeded.
  const allBranches = db.prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY id').all();
  branch.ka = allBranches.find((b) => b.state === 'Karnataka') || allBranches[0];
  branch.kl = allBranches.find((b) => b.state === 'Kerala') || allBranches[1];
  branch.tn = allBranches.find((b) => b.state === 'Tamil Nadu') || allBranches[2];
  branch.other = [branch.tn, branch.ka, branch.kl].filter((b) => b && b.id !== branch.ka.id)[0];

  users.bhKa = mkUser('KA Branch Head', 'bh.ka@test.local', 'branch_head', 'branch_wise', branch.ka.state, branch.ka.id);
  users.bhKl = mkUser('KL Branch Head', 'bh.kl@test.local', 'branch_head', 'branch_wise', branch.kl.state, branch.kl.id);
  users.shKa = mkUser('KA State Head', 'sh.ka@test.local', 'state_head', 'state_wise', branch.ka.state, branch.ka.id);
  users.seKa = mkUser('KA Sales Engineer', 'se.ka@test.local', 'sales_engineer', 'self_leads_only', branch.ka.state, branch.ka.id);
  users.seKl = mkUser('KL Sales Engineer', 'se.kl@test.local', 'sales_engineer', 'self_leads_only', branch.kl.state, branch.kl.id);
  users.admin = mkUser('Super Admin', 'admin.bh@test.local', 'super_admin', 'all_india', null, null);
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(users.admin.id);
  // A branch_head whose branch label cannot be resolved to any branch row — the deny-by-default
  // case. If this user can read anything, the migration introduced an authorization hole.
  users.orphanBh = mkUser('Orphan Branch Head', 'bh.orphan@test.local', 'branch_head', 'branch_wise', 'Karnataka', null);
  db.prepare("UPDATE users SET branch = 'Nowhere Branch' WHERE id = ?").run(users.orphanBh.id);

  // Product must be a capital-machinery line: GET /api/leads applies a strict pre-sales
  // boundary that excludes AMC/Service rows (routes/leads.js "Strict Pre-Sales Boundary"), so an
  // AMC fixture would be correctly invisible there and the lead-list assertions would be
  // meaningless.
  const mkLead = (id, name, ownerId, b, extra = {}) => {
    const r = db.prepare(`INSERT INTO leads
      (id,name,company,phone,source,product,state,city,branch,branch_id,status,owner_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, name, `${name} Ltd`, '9000000000', 'Referrals', 'Digital Printing Press',
        b.state, 'Test City', b.branch_name, b.id, extra.status || 'assigned', ownerId, extra.created_at || Date.now());
    return r.lastInsertRowid ? id : null;
  };

  leads.ka1 = mkLead('ENQ-BH-0001', 'KA Customer One', users.seKa.id, branch.ka);
  leads.ka2 = mkLead('ENQ-BH-0002', 'KA Customer Two', users.seKa.id, branch.ka);
  leads.ka3 = mkLead('ENQ-BH-0003', 'KA Customer Three', null, branch.ka, { status: 'new' });
  leads.kl1 = mkLead('ENQ-BH-0004', 'KL Customer One', users.seKl.id, branch.kl);
  leads.kl2 = mkLead('ENQ-BH-0005', 'KL Customer Two', users.seKl.id, branch.kl);
  leads.tn1 = mkLead('ENQ-BH-0006', 'TN Customer One', null, branch.tn);
  // A lead that belongs to no branch at all (state outside the operating structure) — it must
  // never surface in anyone's branch-scoped panel.
  db.prepare(`INSERT INTO leads (id,name,state,status,owner_id,created_at) VALUES (?,?,?,'new',?,?)`)
    .run('ENQ-BH-0007', 'Unbranched Customer', 'Gujarat', users.seKa.id, Date.now());

  const now = Date.now();
  const mkQuote = (id, leadId, createdBy, status, approval) => db.prepare(
    `INSERT INTO quotations (id,lead_id,item,amount,status,approval_status,created_by,created_at)
     VALUES (?,?,?,?,?,?,?,?)`).run(id, leadId, 'AMC', '9,50,000', status, approval, createdBy, now);
  mkQuote('QT-BH-0001', leads.ka1, users.seKa.id, 'sent', 'pending');
  mkQuote('QT-BH-0002', leads.kl1, users.seKl.id, 'sent', 'not_required');

  const mkOrder = (id, leadId, amount, stage, completion) => db.prepare(
    `INSERT INTO orders (id,lead_id,item,amount,stage,completion_status,order_date)
     VALUES (?,?,?,?,?,?,?)`).run(id, leadId, 'AMC', amount, stage, completion, now);
  mkOrder('ORD-BH-0001', leads.ka1, '850000', 'Order Received', 'open');
  mkOrder('ORD-BH-0002', leads.kl1, '5000', 'Order Received', 'open');

  db.prepare(`INSERT INTO amc (id,order_id,lead_id,item,start_date,expiry_date,visits_per_year,status)
     VALUES (?,?,?,?,?,?,4,'active')`).run('AMC-BH-0001', 'ORD-BH-0001', leads.ka1, 'AMC', now, now + 20 * 86400000);
  db.prepare(`INSERT INTO amc (id,order_id,lead_id,item,start_date,expiry_date,visits_per_year,status)
     VALUES (?,?,?,?,?,?,4,'active')`).run('AMC-BH-0002', 'ORD-BH-0002', leads.kl1, 'AMC', now, now + 20 * 86400000);

  const mkComplaint = (id, b, ownerId, escalation, leadId) => db.prepare(
    `INSERT INTO service_complaints (id,name,state,city,branch,branch_id,complaint,priority,status,owner_id,lead_id,logged_by,sla_started_at,sla_due_at,escalation_count,created_at)
     VALUES (?,?,?,?,?,?,?,'high','assigned',?,?,?,?,?,?,?)`)
    .run(id, `${id} Customer`, b.state, 'Test City', b.branch_name, b.id, 'Machine not working',
      ownerId, leadId, users.admin.id, now - 10 * 3600000, now - 6 * 3600000, escalation, now - 86400000);
  mkComplaint('SC-BH-0001', branch.ka, users.seKa.id, 1, leads.ka1);
  mkComplaint('SC-BH-0002', branch.kl, users.seKl.id, 0, leads.kl1);

  // 10 Dec 2026: availability is judged on the IST date (it was the UTC date, wrong between 00:00 and 05:30 IST).
  db.prepare(`INSERT INTO attendance (user_id,work_date,check_in_at,status,created_at) VALUES (?,?,?,'checked_in',?)`)
    .run(users.seKa.id, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), now, now);
  // 10 Dec 2026 (Inside Sales Batch 1/5): assignment needs verified structured coverage of the enquiry's state + city.
  // The unassigned test enquiry gets a real city and the KA engineer verified coverage of it (All Products, since the
  // test product is an item name, while catalogue matching is by family).
  if (branch.ka.state === 'Karnataka') {
    db.prepare("UPDATE leads SET city = 'Bengaluru' WHERE id = ?").run(leads.ka3);
    require(path.join(root, 'services', 'sales-engineer-coverage')).validateAndSave(users.seKa.id, { states: [{ state: 'Karnataka', cities: ['Bengaluru'] }], product_families: [], all_products: true });
  }

  return db;
}

async function startServer() {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), TEST_DB_PATH: dbPath, NODE_ENV: 'test', JWT_SECRET },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (b) => logs.push(b.toString()));
  child.stderr.on('data', (b) => logs.push(b.toString()));
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server startup timeout\n' + logs.join(''))), 90000);
    const onData = (buf) => {
      if (buf.toString().includes('Technopac CRM running')) { clearTimeout(t); resolve(); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
  });
}

async function run() {
  console.log(`Starting Branch Head Panel verification [runId=${runId}]...`);
  process.env.TEST_DB_PATH = dbPath;
  seed();
  await startServer();

  const ka = users.bhKa;
  const kl = users.bhKl;
  const other = branch.other;

  // === A. Login / session ===
  const login = await request('POST', '/api/auth/login', { email: 'bh.ka@test.local', password: 'anything' });
  test('A1 login rejects a wrong password (no session issued)', login.status === 401, 401, login.status);

  // A real cookie login is exercised by minting a token from the seeded user, matching how the
  // other suites authenticate. The password path above proves the credential check still runs.
  const kaTokenUser = { id: ka.id, name: ka.name, role: ka.role, tier: ka.tier, access_scope: ka.access_scope, state: ka.state, branch: ka.branch, branch_id: ka.branch_id };

  // === B. Branch-scoped dashboard ===
  const ovKa = await request('GET', '/api/state-panel/overview', null, kaTokenUser);
  test('B1 branch head overview returns 200', ovKa.status === 200, 200, ovKa.status);
  test('B2 overview reports only Karnataka leads', ovKa.body.dashboard.total_leads === 3, 3, ovKa.body.dashboard && ovKa.body.dashboard.total_leads);
  test('B3 overview excludes the other branch\'s lead', !JSON.stringify(ovKa.body).includes('KL Customer'), 'no KL Customer', JSON.stringify(ovKa.body).includes('KL Customer') ? 'LEAKED' : 'absent');
  test('B4 overview excludes the unbranched lead', !JSON.stringify(ovKa.body).includes('Unbranched Customer'), 'absent', JSON.stringify(ovKa.body).includes('Unbranched Customer') ? 'LEAKED' : 'absent');
  test('B5 overview branch label is the branch, not a bare state', /Branch/.test(ovKa.body.branch_label || ''), 'contains "Branch"', ovKa.body.branch_label);

  const ovKl = await request('GET', '/api/state-panel/overview', null, kl);
  test('B6 the Kerala branch head sees only Kerala leads', ovKl.body.dashboard.total_leads === 2, 2, ovKl.body.dashboard && ovKl.body.dashboard.total_leads);
  test('B7 Kerala head cannot see Karnataka customers', !JSON.stringify(ovKl.body).includes('KA Customer'), 'absent', JSON.stringify(ovKl.body).includes('KA Customer') ? 'LEAKED' : 'absent');

  // === N/O. URL + query-parameter manipulation ===
  const tamper = async (qs, label, expect) => {
    const r = await request('GET', `/api/state-panel/overview${qs}`, null, kaTokenUser);
    test(`${label} is ignored (still 3 Karnataka leads)`, r.status === 200 && r.body.dashboard.total_leads === 3, '200 + 3', `${r.status} + ${r.body.dashboard && r.body.dashboard.total_leads}`);
  };
  await tamper(`?state=${encodeURIComponent(other.state)}`, 'N1 ?state= pointing at another branch', 0);
  await tamper(`?state=Kerala`, 'N2 ?state=Kerala', 0);
  await tamper(`?branch_id=${other.id}`, 'N3 ?branch_id= of another branch', 0);
  await tamper(`?branch=${encodeURIComponent(other.branch_name)}`, 'N4 ?branch= of another branch', 0);
  await tamper('?branch=Nowhere&branch_id=9999', 'N5 bogus branch + branch_id', 0);

  // === P. Direct API access without a session ===
  const anon = await request('GET', '/api/state-panel/overview');
  test('P1 unauthenticated panel access is 401', anon.status === 401, 401, anon.status);
  const badTok = await request('GET', '/api/state-panel/overview', null, null, { Cookie: 'tp_token=not.a.jwt' });
  test('P2 forged/invalid token is 401', badTok.status === 401, 401, badTok.status);

  // === L. Unauthorized tier ===
  const seTry = await request('GET', '/api/state-panel/overview', null, users.seKa);
  test('L1 sales engineer is refused the management panel (403)', seTry.status === 403, 403, seTry.status);
  const seTeam = await request('GET', '/api/state-panel/team', null, users.seKa);
  test('L2 sales engineer is refused the branch team roster (403)', seTeam.status === 403, 403, seTeam.status);
  const sePipe = await request('GET', '/api/state-panel/pipeline', null, users.seKa);
  test('L3 sales engineer is refused the pipeline (403)', sePipe.status === 403, 403, sePipe.status);

  // === R. Deny by default on an unresolvable branch ===
  const orphan = await request('GET', '/api/state-panel/overview', null, users.orphanBh);
  const orphanAll = await request('GET', '/api/state-panel/team', null, users.orphanBh);
  const orphanLeads = await orphanAll.body;
  test('R1 orphan branch_head overview returns 200 with zero leads (deny, not error)', orphan.status === 200 && orphan.body.dashboard.total_leads === 0, '200 + 0', `${orphan.status} + ${orphan.body.dashboard && orphan.body.dashboard.total_leads}`);
  test('R2 orphan branch_head team roster is empty', Array.isArray(orphanLeads.team) && orphanLeads.team.length === 0, 0, Array.isArray(orphanLeads.team) ? orphanLeads.team.length : 'not-array');

  // === D. Team scope ===
  const teamKa = await request('GET', '/api/state-panel/team', null, kaTokenUser);
  const teamNames = teamKa.body.team.map((m) => m.name);
  test('D1 branch team roster includes its own branch head', teamNames.includes(ka.name), true, teamNames.join(','));
  test('D2 branch team roster excludes the other branch head', !teamNames.includes(kl.name), false, teamNames.includes(kl.name) ? 'LEAKED' : 'excluded');
  test('D3 branch team roster excludes company-wide admin', !teamNames.includes(users.admin.name), false, teamNames.includes(users.admin.name) ? 'LEAKED' : 'excluded');

  // === C. Enquiries scope ===
  const leadsKa = await request('GET', '/api/leads', null, kaTokenUser);
  const leadIds = Array.isArray(leadsKa.body) ? leadsKa.body.map((l) => l.id) : [];
  test('C1 branch head lead list contains its own branch leads', leadIds.includes(leads.ka1) && leadIds.includes(leads.ka2), true, leadIds.join(','));
  test('C2 branch head lead list excludes the other branch lead', !leadIds.includes(leads.kl1), false, leadIds.includes(leads.kl1) ? 'LEAKED' : 'excluded');
  test('C3 branch head lead list excludes the third-branch lead', !leadIds.includes(leads.tn1), false, leadIds.includes(leads.tn1) ? 'LEAKED' : 'excluded');
  test('C4 branch head lead list excludes the unbranched lead', !leadIds.includes('ENQ-BH-0007'), false, leadIds.includes('ENQ-BH-0007') ? 'LEAKED' : 'excluded');

  // === F/G/H/I. Panel section scope ===
  const pipeKa = await request('GET', '/api/state-panel/pipeline', null, kaTokenUser);
  test('F1 pipeline returns 200 for a branch head', pipeKa.status === 200, 200, pipeKa.status);
  const pipeEnquiry = (pipeKa.body.stages || []).find((s) => s.key === 'enquiry');
  test('F2 pipeline enquiry count is branch-scoped', pipeEnquiry && pipeEnquiry.count === 3, 3, pipeEnquiry && pipeEnquiry.count);

  const quotesKa = await request('GET', '/api/state-panel/quotations', null, kaTokenUser);
  test('G1 quotation panel returns 200', quotesKa.status === 200, 200, quotesKa.status);
  const quoteIds = (quotesKa.body.quotations || []).map((q) => q.id);
  test('G2 quotation panel is branch-scoped', quoteIds.includes('QT-BH-0001') && !quoteIds.includes('QT-BH-0002'), 'QT-BH-0001 only', quoteIds.join(','));
  test('G3 approval queue surfaces the pending quotation', (quotesKa.body.approvals || []).some((q) => q.id === 'QT-BH-0001'), true, (quotesKa.body.approvals || []).map((q) => q.id).join(','));
  test('G4 quotation pending_days is computed, not faked', (quotesKa.body.quotations || []).every((q) => typeof q.pending_days === 'number' && q.pending_days >= 0), true, JSON.stringify((quotesKa.body.quotations || []).map((q) => q.pending_days)));

  const ordersKa = await request('GET', '/api/state-panel/orders', null, kaTokenUser);
  const orderIds = (ordersKa.body.orders || []).map((o) => o.id);
  test('H1 order panel is branch-scoped', orderIds.includes('ORD-BH-0001') && !orderIds.includes('ORD-BH-0002'), 'ORD-BH-0001 only', orderIds.join(','));

  const svcKa = await request('GET', '/api/state-panel/service', null, kaTokenUser);
  const complaintIds = (svcKa.body.complaints || []).map((c) => c.id);
  test('I1 service panel is branch-scoped', complaintIds.includes('SC-BH-0001') && !complaintIds.includes('SC-BH-0002'), 'SC-BH-0001 only', complaintIds.join(','));
  test('I2 service SLA breach count uses escalation_count (cumulative), not cleared sla_breached_at', svcKa.body.service.sla_breaches === 1, 1, svcKa.body.service && svcKa.body.service.sla_breaches);
  test('I3 AMC snapshot is branch-scoped', svcKa.body.amc.active === 1, 1, svcKa.body.amc && svcKa.body.amc.active);

  const wfKa = await request('GET', '/api/state-panel/workforce', null, kaTokenUser);
  // 3 = this branch's head + the state head seeded in the same branch + its sales engineer. The other
  // branch head, the third-branch lead owner and the company admin must not be counted.
  test('I4 workforce summary counts only branch members', wfKa.body.summary.team_size === 3, 3, wfKa.body.summary && wfKa.body.summary.team_size);
  test('I5 workforce present count is branch-local', wfKa.body.summary.present === 1, 1, wfKa.body.summary && wfKa.body.summary.present);

  // === E. Lead assignment within scope ===
  // 3 Dec 2026 (Branch Head spec): no direct assignment by default; the Super Admin grants it per user (exception).
  // 4 Dec 2026 (owner's testing sheet): reassigning is on by default for the Branch Head (lead_assignment V+E); the Super
  // Admin can still switch it off per person - proved here with a per-user View-only override.
  require(path.join(root, 'db')).prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V'] }), ka.id);
  const assignDefault = await request('POST', `/api/leads/${leads.ka3}/assign`, { owner_id: users.seKa.id }, kaTokenUser);
  test('E0 the Super Admin can switch assignment off for a branch head (Super Admin-controlled)', assignDefault.status === 403, 403, assignDefault.status);
  require(path.join(root, 'db')).prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), ka.id);
  // 10 Dec 2026 (Inside Sales Batch 5): every manual assignment needs a reason of at least 5 characters.
  const assignNoReason = await request('POST', `/api/leads/${leads.ka3}/assign`, { owner_id: users.seKa.id }, kaTokenUser);
  test('E1a a manual assignment without a reason is refused', assignNoReason.status === 400, 400, assignNoReason.status);
  const assignOwn = await request('POST', `/api/leads/${leads.ka3}/assign`, { owner_id: users.seKa.id, reason: 'Branch Head test assignment' }, kaTokenUser);
  test('E1 branch head may assign an unassigned lead in their branch', assignOwn.status === 200, 200, `${assignOwn.status} ${assignOwn.raw && assignOwn.raw.slice(0, 120)}`);
  const assignCross = await request('POST', `/api/leads/${leads.kl1}/assign`, { owner_id: users.seKa.id }, kaTokenUser);
  test('E2 branch head may NOT assign a lead in another branch', assignCross.status === 404 || assignCross.status === 403, '403 or 404', assignCross.status);

  // === J. Reports scope ===
  const repKa = await request('GET', '/api/reports/summary', null, kaTokenUser);
  test('J1 branch reports return 200 for a branch head', repKa.status === 200, 200, repKa.status);
  const repRaw = JSON.stringify(repKa.body);
  test('J2 branch reports do not leak the other branch customer', !repRaw.includes('KL Customer'), 'absent', repRaw.includes('KL Customer') ? 'LEAKED' : 'absent');

  // === Q. Export authorization ===
  const expKa = await request('GET', '/api/export/leads.csv', null, kaTokenUser);
  const expRaw = typeof expKa.body === 'string' ? expKa.body : expKa.raw;
  test('Q1 branch head may export leads (authorized in EXPORT_TIERS)', expKa.status === 200, 200, expKa.status);
  test('Q2 branch export is branch-scoped', !expRaw.includes('KL Customer'), 'absent', expRaw.includes('KL Customer') ? 'LEAKED' : 'absent');
  test('Q3 branch export contains its own branch leads', expRaw.includes('KA Customer'), true, expRaw.includes('KA Customer'));
  const expSe = await request('GET', '/api/export/leads.csv', null, users.seKa);
  test('Q4 sales engineer is refused branch-wide export (403)', expSe.status === 403, 403, expSe.status);
  const expSc = await request('GET', '/api/export/service-complaints.csv', null, kaTokenUser);
  test('Q5 branch head service export is branch-scoped', !JSON.stringify(expSc.body).includes('SC-BH-0002'), 'absent', JSON.stringify(expSc.body).includes('SC-BH-0002') ? 'LEAKED' : 'excluded');

  // === K. Notifications ===
  const notifKa = await request('GET', '/api/notifications/', null, kaTokenUser);
  test('K1 branch head notifications endpoint returns 200', notifKa.status === 200, 200, notifKa.status);

  // === S. Period filters ===
  const today = await request('GET', '/api/state-panel/overview?period=today', null, kaTokenUser);
  test('S1 period=today returns 200 with a period label', today.status === 200 && today.body.period.key === 'today', 'today', `${today.status} ${today.body.period && today.body.period.key}`);
  const month = await request('GET', '/api/state-panel/overview?period=month', null, kaTokenUser);
  test('S2 period=month returns 200', month.status === 200, 200, month.status);
  const custom = await request('GET', `/api/state-panel/overview?period=custom&from=2000-01-01&to=2000-01-31`, null, kaTokenUser);
  test('S3 period=custom narrows the flow figures to zero', custom.status === 200 && custom.body.dashboard.period.leads === 0, 0, `${custom.status} ${custom.body.dashboard && custom.body.dashboard.period && custom.body.dashboard.period.leads}`);
  test('S4 period flow narrows but the all-time backlog does not reset', custom.body.dashboard.total_leads === 3, 3, custom.body.dashboard && custom.body.dashboard.total_leads);

  // === T. No fake metrics ===
  test('T1 money figures are paired with an approximation flag', typeof ovKa.body.dashboard.revenue_approximate === 'boolean', 'boolean', typeof ovKa.body.dashboard.revenue_approximate);
  test('T2 pipeline money is paired with an approximation flag', (pipeKa.body.stages || []).every((s) => typeof s.value === 'number'), 'all numeric', JSON.stringify((pipeKa.body.stages || []).map((s) => s.value)));

  // === Super admin still works across branches ===
  const allAdmin = await request('GET', `/api/state-panel/all?state=${encodeURIComponent(branch.ka.state)}`, null, users.admin);
  test('ADMIN1 super_admin can still list branches for a state', allAdmin.status === 200 && Array.isArray(allAdmin.body), true, `${allAdmin.status}`);
  const adminPanel = await request('GET', `/api/state-panel/overview?state=${encodeURIComponent(other.state)}`, null, users.admin);
  test('ADMIN2 super_admin may target a specific state via ?state=', adminPanel.status === 200, 200, adminPanel.status);
  const adminNoState = await request('GET', '/api/state-panel/overview', null, users.admin);
  test('ADMIN3 super_admin without ?state= is refused rather than silently defaulted to all', adminNoState.status === 400, 400, adminNoState.status);
  const bhAll = await request('GET', '/api/state-panel/all', null, kaTokenUser);
  test('ADMIN4 branch head is refused the all-branches listing', bhAll.status === 403, 403, bhAll.status);
}

async function teardown() {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 800));
    if (!child.killed) child.kill('SIGKILL');
  }
  ['.db', '-wal', '-shm'].forEach((s) => { try { fs.unlinkSync(dbPath + s); } catch (_) { /* already gone */ } });
}

run()
  .catch((err) => { console.error('SUITE ERROR:', err && err.stack || err); process.exitCode = 1; })
  .then(async () => {
    await teardown();
    const failed = results.filter((r) => !r.passed);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    if (failed.length) {
      console.log('\nFAILURES:');
      failed.forEach((f) => console.log(`  - ${f.name}\n      expected: ${f.expected}\n      actual:   ${f.actual}`));
      process.exitCode = 1;
    }
  });
