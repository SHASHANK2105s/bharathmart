// Branch Head authorization + role-separation security suite.
//
// Covers, for the branch/city scope model and the technical-data gate:
//   - cross-branch denial for leads, enquiries, quotations, orders, complaints, AMC, team, reports, exports
//   - cross-CITY denial via assigned_cities, including query/URL parameter tampering
//   - technical-data: branch head READ ok, WRITE denied; engineers and super_admin keep write
//
// Every negative test asserts the server refuses the request even when the client supplies a
// branch_id / state / city it does not own. The point of these tests is that client-supplied
// scope is never the authorization source.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-pin-0123456789';
process.env.TP_DB_PATH = process.env.TP_DB_PATH || require('path').join(require('os').tmpdir(), 'tp-bh-sec.db');

const path = require('path');
const fs = require('fs');

// MUST be required before any application module: it pins env vars and creates the isolated
// DB, and the app modules capture those variables at require time.
const tb = require('./_bootstrap');
tb.setup({ name: 'branch-head-authorization', isolate: true });

const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { startTestServer } = tb;
const JWT_SECRET = process.env.JWT_SECRET;

// ---- tiny assertion harness -----------------------------------------------
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS: ' + name); }
  else { fail++; failures.push(`${name} :: ${detail || ''}`); console.log(`  FAIL: ${name} -- ${detail || ''}`); }
}
function section(t) { console.log(`\n--- ${t} ---`); }

// ---- fixture users ---------------------------------------------------------
// `require('../db')` (not a raw better-sqlite3 handle) so the app's own bootstrap runs and the
// schema exists before we seed. Requiring it before the handles below is what makes the tables
// available; a raw better-sqlite3 open of a not-yet-created file has no schema at all.
const db = require('../db');
const hash = bcrypt.hashSync('Test@1234', 8);
const now = Date.now();

function ensureBranch(name, state, city) {
  const existing = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name))=lower(trim(?))').get(name);
  if (existing) return existing.id;
  return db.prepare('INSERT INTO branches (code, branch_name, state, city, is_active, created_at) VALUES (?,?,?,?,1,?)')
    .run(String(name).toLowerCase().replace(/\s+/g, '-'), name, state, city, now).lastInsertRowid;
}

const bidKA = ensureBranch('Karnataka', 'Karnataka', null);
const bidTG = ensureBranch('Telangana', 'Telangana', null);

function ensureUser({ name, email, role, tier, scope, state, branch, branchId, cities }) {
  const found = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (found) {
    db.prepare('UPDATE users SET role=?,tier=?,access_scope=?,state=?,branch=?,branch_id=?,assigned_cities=?,password_hash=?,is_active=1 WHERE id=?')
      .run(role, tier, scope, state, branch, branchId, cities, hash, found.id);
    return found.id;
  }
  return db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,branch_id,assigned_cities,availability_status,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?, 'Active', 1, 0, ?)`)
    .run(name, email, hash, role, tier, scope, state, branch, branchId, cities, now).lastInsertRowid;
}

const uKAHead = ensureUser({ name: 'KA Branch Head', email: 'sec.ka.head@t.in', role: 'staff', tier: 'branch_head', scope: 'branch_wise', state: 'Karnataka', branch: 'Karnataka', branchId: bidKA, cities: null });
const uTGHead = ensureUser({ name: 'TG Branch Head', email: 'sec.tg.head@t.in', role: 'staff', tier: 'branch_head', scope: 'branch_wise', state: 'Telangana', branch: 'Telangana', branchId: bidTG, cities: null });
// City-restricted branch head: Karnataka branch, Bangalore only.
const uKACityHead = ensureUser({ name: 'KA City Head', email: 'sec.ka.city@t.in', role: 'staff', tier: 'branch_head', scope: 'branch_wise', state: 'Karnataka', branch: 'Karnataka', branchId: bidKA, cities: 'Bangalore' });
const uKASalesEng = ensureUser({ name: 'KA Sales Eng', email: 'sec.ka.eng@t.in', role: 'staff', tier: 'sales_engineer', scope: 'own', state: 'Karnataka', branch: 'Karnataka', branchId: bidKA, cities: null });
const uKAAdmin = ensureUser({ name: 'Sec Admin', email: 'sec.admin@t.in', role: 'admin', tier: 'super_admin', scope: 'all_india', state: null, branch: null, branchId: null, cities: null });

// The JWT must carry the same identity claims the real login issues (role, tier, access_scope,
// state, branch), otherwise scope resolution degrades to 'own' and every positive check fails for
// reasons unrelated to the authorization logic under test.
const tok = (id, email) => {
  const u = db.prepare('SELECT role,tier,access_scope,state,branch FROM users WHERE id=?').get(id);
  return jwt.sign({ id, email, name: u.name, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, JWT_SECRET, { expiresIn: '2h' });
};
const tkKA = tok(uKAHead, 'sec.ka.head@t.in');
const tkTG = tok(uTGHead, 'sec.tg.head@t.in');
const tkCity = tok(uKACityHead, 'sec.ka.city@t.in');
const tkEng = tok(uKASalesEng, 'sec.ka.eng@t.in');
const tkAdmin = tok(uKAAdmin, 'sec.admin@t.in');

// ---- fixture records -------------------------------------------------------
function ensureLead(id, { name, branch, state, city, owner }) {
  const f = db.prepare('SELECT id FROM leads WHERE id=?').get(id);
  if (f) { db.prepare('UPDATE leads SET name=?,branch=?,state=?,city=?,owner_id=? WHERE id=?').run(name, branch, state, city, owner, id); return id; }
  db.prepare(`INSERT INTO leads (id,name,phone,email,source,status,owner_id,branch,state,city,created_at)
    VALUES (?,?,?,?, 'website','new', ?,?,?,?,?)`).run(id, name, '+9190000000' + Math.floor(Math.random() * 900 + 100), id + '@x.in', owner, branch, state, city, now);
  return id;
}
const leadKA = ensureLead('ENQ-KA-1', { name: 'KA Customer', branch: 'Karnataka', state: 'Karnataka', city: 'Bangalore', owner: uKASalesEng });
const leadKAMys = ensureLead('ENQ-KA-2', { name: 'KA Mysore Customer', branch: 'Karnataka', state: 'Karnataka', city: 'Mysuru', owner: uKASalesEng });
const leadTG = ensureLead('ENQ-TG-1', { name: 'TG Customer', branch: 'Telangana', state: 'Telangana', city: 'Hyderabad', owner: null });

// Branch ids must also be on the rows themselves, since the panel's primary predicate is the
// indexed branch_id column with the free-text label only as a transitional fallback.
db.prepare('UPDATE leads SET branch_id = ? WHERE id IN (?,?)').run(bidKA, leadKA, leadKAMys);
db.prepare('UPDATE leads SET branch_id = ? WHERE id = ?').run(bidTG, leadTG);

// quotation + order hang off the KA lead so branch scoping is exercised transitively
const qid = 'QT-KA-1';
if (!db.prepare('SELECT id FROM quotations WHERE id=?').get(qid)) {
  db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,approval_status,created_at) VALUES (?,?,?,?, 'pending','pending',?)`)
    .run(qid, leadKA, 'Machine', '100000', now);
}
const oid = 'ORD-KA-1';
if (!db.prepare('SELECT id FROM orders WHERE id=?').get(oid)) {
  db.prepare(`INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES (?,?,?,?, 'Order Received',?)`)
    .run(oid, leadKA, 'Machine', '100000', now);
}
const amcId = 'AMC-KA-1';
if (!db.prepare('SELECT id FROM amc WHERE id=?').get(amcId)) {
  db.prepare(`INSERT INTO amc (id,order_id,lead_id,item,start_date,expiry_date,status) VALUES (?,?,?,?,?,?, 'active')`)
    .run(amcId, oid, leadKA, 'Machine', now, now + 31536000000);
}
const scId = 'SC-KA-1';
if (!db.prepare('SELECT id FROM service_complaints WHERE id=?').get(scId)) {
  db.prepare(`INSERT INTO service_complaints (id,name,phone,state,branch,city,product,complaint,status,priority,logged_by,created_at)
    VALUES (?,?,?, 'Karnataka','Karnataka','Bangalore','Machine','Not working','open','normal',?,?)`).run(scId, 'KA Service', '+9191111000', uKASalesEng, now);
}
db.prepare('UPDATE service_complaints SET branch_id = ? WHERE id = ?').run(bidKA, scId);

// ---- harness ---------------------------------------------------------------
let base = '', cookie = '';
const login = async (email) => {
  const r = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test@1234' }),
  });
  const set = r.headers.get('set-cookie') || '';
  cookie = (set.match(/tp_token=[^;]+/) || [''])[0];
  return r.status;
};
const req = async (token, p, method = 'GET', body) => {
  const h = { cookie: `tp_token=${token}` };
  if (body) h['content-type'] = 'application/json';
  const r = await fetch(base + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {}
  return { status: r.status, data: d };
};

(async () => {
  const ctx = await startTestServer();
  base = ctx.baseUrl;
  try {
    section('Setup: cookie login works');
    check('branch head can log in', await login('sec.ka.head@t.in') === 200, 'login failed');
    check('cookie auth established', /tp_token=/.test(cookie), cookie);

    // ------------------------------------------------------------------
    section('1. Cross-branch lead / enquiry denial');
    // GET /api/leads returns a BARE array, not {leads:[...]}. Normalise both shapes so these checks
// assert on real scoping rather than on a response-envelope guess.
const leadList = (d) => Array.isArray(d) ? d : (Array.isArray(d?.leads) ? d.leads : (Array.isArray(d?.data) ? d.data : []));

let r = await req(tkKA, `/api/leads/${leadTG}`);
    check('KA branch head cannot read a Telangana lead', r.status === 403, `got ${r.status}`);
    r = await req(tkKA, '/api/leads?limit=200');
    const kaList = leadList(r.data);
    check('KA lead list excludes the Telangana lead', !kaList.some(l => l.id === leadTG), 'TG lead leaked');
    check('KA lead list includes its own branch lead', kaList.some(l => l.id === leadKA), `own lead missing (saw ${kaList.length} leads)`);
    r = await req(tkTG, '/api/leads?limit=200');
    const tgList = leadList(r.data);
    check('TG lead list excludes the Karnataka lead', !tgList.some(l => l.id === leadKA), 'KA lead leaked to TG');

    section('2. Query/URL parameter tampering is ignored');
    r = await req(tkKA, `/api/leads?branch_id=${bidTG}&state=Telangana&branch=Telangana&city=Hyderabad&limit=200`);
    const tampered = leadList(r.data);
    check('supplying another branch_id does not widen scope', !tampered.some(l => l.id === leadTG), 'TG lead leaked via ?branch_id');
    check('supplying another state does not widen scope', !tampered.some(l => l.id === leadTG), 'TG lead leaked via ?state');
    r = await req(tkKA, `/api/leads/${leadTG}?branch_id=${bidTG}&state=Telangana`);
    check('URL params cannot unlock a cross-branch lead', r.status === 403, `got ${r.status}`);

    section('3. Cross-CITY denial via assigned_cities');
    r = await req(tkCity, '/api/leads?limit=200');
    const cityList = leadList(r.data);
    check('city-restricted head sees the granted city', cityList.some(l => l.id === leadKA), `Bangalore lead missing (saw ${cityList.length} leads)`);
    check('city-restricted head cannot see another city in the same branch', !cityList.some(l => l.id === leadKAMys), 'Mysuru lead leaked to Bangalore-only head');
    r = await req(tkCity, `/api/leads/${leadKAMys}?city=Bangalore&branch_id=${bidKA}`);
    check('cannot unlock another city by passing ?city=', r.status === 403, `got ${r.status}`);

    section('4. Cross-branch quotations / orders / AMC');
    r = await req(tkKA, '/api/state-panel/quotations');
    const qrows = r.data?.quotations || [];
    check('KA head sees its own quotation', qrows.some(q => q.id === qid), 'own quote missing');
    r = await req(tkTG, '/api/state-panel/quotations');
    const tgQuotes = r.data?.quotations || [];
    check('TG head cannot see the KA quotation', !tgQuotes.some(q => q.id === qid), 'quote leaked');
    r = await req(tkTG, '/api/state-panel/orders');
    const tgOrders = r.data?.orders || [];
    check('TG head cannot see the KA order', !tgOrders.some(o => o.id === oid), 'order leaked');
    r = await req(tkTG, `/api/orders/${oid}`);
    check('TG head cannot fetch the KA order directly', [403, 404].includes(r.status), `got ${r.status}`);

    section('5. Cross-branch service complaints');
    r = await req(tkKA, '/api/state-panel/service');
    const svc = r.data?.complaints || r.data?.attention || [];
    check('KA head sees its own complaint', svc.some(c => c.id === scId), 'own complaint missing');
    r = await req(tkTG, '/api/state-panel/service');
    const tgSvc = r.data?.complaints || r.data?.attention || [];
    check('TG head cannot see the KA complaint', !tgSvc.some(c => c.id === scId), 'complaint leaked');
    r = await req(tkTG, `/api/service-complaints/${scId}`);
    check('TG head cannot fetch the KA complaint directly', [403, 404].includes(r.status), `got ${r.status}`);

    section('6. Cross-branch team data');
    r = await req(tkKA, '/api/state-panel/team');
    const kaTeam = r.data?.team || r.data?.members || [];
    const kaIds = kaTeam.map(m => m.id);
    check('KA team includes the KA sales engineer', kaIds.includes(uKASalesEng), 'own SE missing');
    r = await req(tkTG, '/api/state-panel/team');
    const tgTeam = r.data?.team || r.data?.members || [];
    check('TG team excludes the KA sales engineer', !tgTeam.map(m => m.id).includes(uKASalesEng), 'SE leaked across branches');
    r = await req(tkTG, `/api/attendance/live-roster`);
    check('TG cannot read a KA roster', r.status === 403 || !(r.data?.roster || []).some(x => x.id === uKASalesEng), 'SE leaked via roster');

    section('7. Cross-branch AMC');
    r = await req(tkTG, '/api/amc');
    const tgAmc = r.data?.amc || r.data?.contracts || (Array.isArray(r.data) ? r.data : []);
    check('TG head cannot see the KA AMC', !tgAmc.some(a => a.id === amcId), 'AMC leaked');
    r = await req(tkTG, `/api/amc/${amcId}/visits`);
    check('TG head cannot read KA AMC visits', [403, 404].includes(r.status) || !(r.data?.visits || []).length,
      `got ${r.status} body=${JSON.stringify(r.data).slice(0, 120)}`);
    r = await req(tkTG, `/api/amc/${amcId}/history`);
    check('TG head cannot read KA AMC history', [403, 404].includes(r.status) || !JSON.stringify(r.data || '').includes(amcId),
      `got ${r.status} body=${JSON.stringify(r.data).slice(0, 120)}`);
    r = await req(tkTG, `/api/amc/${amcId}/files`);
    check('TG head cannot read KA AMC files', [403, 404].includes(r.status) || !JSON.stringify(r.data || '').length,
      `got ${r.status} body=${JSON.stringify(r.data).slice(0, 120)}`);

    section('8. Cross-branch reports');
    r = await req(tkKA, '/api/reports/executive');
    const kaRep = r.data || {};
    check('KA executive report returns 200', r.status === 200, `got ${r.status}`);
    const kaJson = JSON.stringify(kaRep);
    check('KA executive report contains no Telangana lead id', !kaJson.includes(leadTG), 'TG lead id present in report');

    section('9. Cross-branch exports');
    const xHeaders = { cookie: `tp_token=${tkTG}` };
    const xr = await fetch(`${base}/api/export/leads?format=csv`, { headers: xHeaders });
    const xtxt = xr.status === 200 ? await xr.text() : '';
    check('TG export returns 200', xr.status === 200, `got ${xr.status}`);
    check('TG export contains no KA lead id', !xtxt.includes(leadKA), 'KA lead id present in TG export');

    // ------------------------------------------------------------------
    section('10. TECHNICAL DATA — branch head read allowed, write denied');
    // Give the KA lead a technical_data record so there is real progress to review.
    const tdExists = db.prepare('SELECT id FROM technical_data WHERE lead_id=?').get(leadKA);
    if (!tdExists) {
      db.prepare(`INSERT INTO technical_data (lead_id,status,technical_input,created_at) VALUES (?, 'draft', 'spec', ?)`).run(leadKA, now);
    }
    r = await req(tkKA, `/api/leads/${leadKA}/technical-data`);
    check('branch head CAN read technical progress (review is allowed)', r.status === 200, `got ${r.status}`);
    const before = db.prepare('SELECT status, technical_input FROM technical_data WHERE lead_id=? ORDER BY created_at DESC LIMIT 1').get(leadKA);
    r = await req(tkKA, `/api/leads/${leadKA}/technical-data`, 'POST', { status: 'completed', technical_input: 'HIJACKED BY BRANCH HEAD' });
    check('branch head POST technical-data is REFUSED', r.status === 403, `got ${r.status} (expected 403)`);
    const after = db.prepare('SELECT status, technical_input FROM technical_data WHERE lead_id=? ORDER BY created_at DESC LIMIT 1').get(leadKA);
    check('branch head write did NOT modify the record', after.technical_input === before.technical_input && after.status === before.status,
      `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);

    r = await req(tkCity, `/api/leads/${leadKAMys}/technical-data`, 'POST', { status: 'completed', technical_input: 'CITY HEAD WRITE' });
    check('city-restricted head POST is also refused (or out of scope)', r.status === 403, `got ${r.status}`);

    section('11. TECHNICAL DATA — engineers and super_admin keep write access');
    r = await req(tkEng, `/api/leads/${leadKA}/technical-data`, 'POST', { status: 'draft', technical_input: 'SE entered spec' });
    check('owning sales engineer CAN write technical data', r.status === 200, `got ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
    r = await req(tkAdmin, `/api/leads/${leadKA}/technical-data`, 'POST', { status: 'draft', technical_input: 'Admin correction' });
    check('super_admin CAN write technical data', r.status === 200, `got ${r.status}`);

    section('12. TECHNICAL DATA — engineer cannot write another engineer\'s lead');
    const otherEng = ensureUser({ name: 'Other SE', email: 'sec.other.eng@t.in', role: 'staff', tier: 'sales_engineer', scope: 'own', state: 'Karnataka', branch: 'Karnataka', branchId: bidKA, cities: null });
    const tkOther = tok(otherEng, 'sec.other.eng@t.in');
    r = await req(tkOther, `/api/leads/${leadKA}/technical-data`, 'POST', { status: 'completed', technical_input: 'OTHER SE WRITE' });
    check('a different sales engineer CANNOT write this lead\'s technical data', r.status === 403, `got ${r.status}`);

    section('13. Unauthenticated access');
    r = await req('', `/api/leads/${leadTG}`);
    check('no token is refused', [401, 403].includes(r.status), `got ${r.status}`);
    r = await req('not-a-real-token', '/api/leads');
    check('a forged token is refused', [401, 403].includes(r.status), `got ${r.status}`);

    // ------------------------------------------------------------------
    section('14. New panel endpoints are branch-scoped and read-only where required');
    r = await req(tkKA, '/api/state-panel/pre-sales');
    check('pre-sales endpoint returns 200 for a branch head', r.status === 200, `got ${r.status}`);
    check('pre-sales payload exposes no technical field values', !/technical_input|capacity_requirement|electrical_spec/i.test(JSON.stringify(r.data || '')),
      'technical field values leaked into the panel payload');
    r = await req(tkTG, '/api/state-panel/pre-sales');
    const tgPre = JSON.stringify(r.data || '');
    check('TG pre-sales payload contains no KA lead id', !tgPre.includes(leadKA), 'KA lead leaked via pre-sales');

    r = await req(tkKA, '/api/state-panel/activity');
    check('activity endpoint returns 200 for a branch head', r.status === 200, `got ${r.status}`);
    r = await req(tkTG, '/api/state-panel/activity');
    const tgAct = JSON.stringify(r.data || '');
    check('TG activity payload contains no KA lead id', !tgAct.includes(leadKA), 'KA lead leaked via activity');

    section('15. Escalation is a management action and does not move the order stage');
    const stageBefore = db.prepare('SELECT stage, production_status FROM orders WHERE id=?').get(oid);
    r = await req(tkTG, `/api/orders/${oid}/escalate`, 'POST', { reason: 'cross-branch attempt' });
    check('TG branch head cannot escalate a KA order', [403, 404].includes(r.status), `got ${r.status}`);
    r = await req(tkKA, `/api/orders/${oid}/escalate`, 'POST', { reason: 'stalled at dispatch' });
    check('KA branch head CAN escalate its own order', r.status === 200, `got ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
    const stageAfter = db.prepare('SELECT stage, production_status FROM orders WHERE id=?').get(oid);
    check('escalation did NOT change the order stage', stageAfter.stage === stageBefore.stage && stageAfter.production_status === stageBefore.production_status,
      `before=${JSON.stringify(stageBefore)} after=${JSON.stringify(stageAfter)}`);
    r = await req(tkKA, `/api/orders/${oid}/escalate`, 'POST', { reason: 'x' });
    check('escalation is auditable', !!db.prepare("SELECT id FROM audit_logs WHERE action='order_escalated' AND entity_id=?").get(oid), 'no audit row written');

    section('16. Technical data is read-only for management but still visible to admins');
    r = await req(tkAdmin, `/api/leads/${leadKA}/technical-data`);
    check('super_admin can read technical data', r.status === 200, `got ${r.status}`);
    r = await req(tkAdmin, `/api/leads/${leadTG}/technical-data`);
    check('super_admin is not blocked by branch scope', [200, 404].includes(r.status), `got ${r.status}`);

    // ------------------------------------------------------------------
    section('17. Rewards leaderboard is branch-scoped (was leaking every branch)');
    // Give both branches some points so the ranking is meaningful.
    db.prepare('DELETE FROM reward_points WHERE user_id IN (?,?)').run(uKASalesEng, uKASalesEng + 90000);
    const mkPoints = (uid, pts) => db.prepare(
      `INSERT INTO reward_points (user_id, points, reason, created_at) VALUES (?,?, 'lead_won', ?)`
    ).run(uid, pts, now);
    // A second Karnataka engineer and one Telangana engineer, so cross-branch ranking is testable.
    const uTGSalesEng = ensureUser({ name: 'TG Sales Eng', email: 'sec.tg.eng@t.in', role: 'staff', tier: 'sales_engineer', scope: 'own', state: 'Telangana', branch: 'Telangana', branchId: bidTG, cities: null });
    const uKAEng2 = ensureUser({ name: 'KA Sales Eng 2', email: 'sec.ka.eng2@t.in', role: 'staff', tier: 'sales_engineer', scope: 'own', state: 'Karnataka', branch: 'Karnataka', branchId: bidKA, cities: null });
    mkPoints(uKASalesEng, 500); mkPoints(uKAEng2, 300); mkPoints(uTGSalesEng, 900);

    r = await req(tkKA, '/api/rewards/leaderboard');
    const kaBoard = Array.isArray(r.data) ? r.data : [];
    const kaBoardIds = kaBoard.map(x => x.user_id);
    check('KA leaderboard returns 200', r.status === 200, `got ${r.status}`);
    check('KA leaderboard includes its own engineers', kaBoardIds.includes(uKASalesEng) && kaBoardIds.includes(uKAEng2), `saw ${JSON.stringify(kaBoardIds)}`);
    check('KA leaderboard EXCLUDES the Telangana engineer', !kaBoardIds.includes(uTGSalesEng), 'cross-branch user leaked into leaderboard');
    check('KA leaderboard contains no other-branch names', !JSON.stringify(kaBoard).includes('TG Sales Eng'), 'cross-branch name leaked');
    r = await req(tkTG, '/api/rewards/leaderboard');
    const tgBoardIds = (Array.isArray(r.data) ? r.data : []).map(x => x.user_id);
    check('TG leaderboard EXCLUDES both Karnataka engineers', !tgBoardIds.includes(uKASalesEng) && !tgBoardIds.includes(uKAEng2), 'KA engineers leaked to TG');
    check('TG leaderboard includes its own engineer', tgBoardIds.includes(uTGSalesEng), 'own engineer missing');
    r = await req(tkAdmin, '/api/rewards/leaderboard');
    const adminBoardIds = (Array.isArray(r.data) ? r.data : []).map(x => x.user_id);
    check('super_admin retains company-wide leaderboard', adminBoardIds.includes(uKASalesEng) && adminBoardIds.includes(uTGSalesEng), 'admin lost company-wide view');
    r = await req(tkKA, '/api/rewards/leaderboard?state=Telangana&branch_id=' + bidTG);
    const tamperedBoard = Array.isArray(r.data) ? r.data.map(x => x.user_id) : [];
    check('query params cannot widen the leaderboard', !tamperedBoard.includes(uTGSalesEng), 'leaderboard widened via query params');

    section('18. Tasks are branch-scoped (free-text owner_branch removed)');
    const taskCols = db.prepare('PRAGMA table_info(tasks)').all().map(c => c.name);
    const mkTask = (id, ownerId, leadId) => {
      if (db.prepare('SELECT id FROM tasks WHERE id=?').get(id)) {
        db.prepare('UPDATE tasks SET owner_id=?, lead_id=?, type=?, due_date=? WHERE id=?').run(ownerId, leadId, 'Follow Up', now + 86400000, id);
      } else {
        db.prepare('INSERT INTO tasks (id, owner_id, lead_id, type, due_date, created_at) VALUES (?,?,?,?,?,?)')
          .run(id, ownerId, leadId, 'Follow Up', now + 86400000, now);
      }
    };
    mkTask('TSK-KA-1', uKASalesEng, leadKA);
    mkTask('TSK-TG-1', uTGSalesEng, leadTG);

    r = await req(tkKA, '/api/tasks');
    const kaTasks = Array.isArray(r.data) ? r.data : [];
    const kaTaskIds = kaTasks.map(t => t.id);
    check('KA branch head sees their own branch tasks', kaTaskIds.includes('TSK-KA-1'), `saw ${JSON.stringify(kaTaskIds)}`);
    check('KA branch head does NOT see Telangana tasks', !kaTaskIds.includes('TSK-TG-1'), 'cross-branch task leaked');
    r = await req(tkTG, '/api/tasks');
    const tgTaskIds = (Array.isArray(r.data) ? r.data : []).map(t => t.id);
    check('TG branch head does NOT see Karnataka tasks', !tgTaskIds.includes('TSK-KA-1'), 'cross-branch task leaked to TG');
    check('TG branch head sees their own branch tasks', tgTaskIds.includes('TSK-TG-1'), 'own task missing');
    r = await req(tkAdmin, '/api/tasks');
    check('super_admin still sees all tasks', (Array.isArray(r.data) ? r.data : []).length >= 2, `saw ${(Array.isArray(r.data) ? r.data : []).length}`);

    // ------------------------------------------------------------------
    section('19. Phase B panel endpoints — scoped and readable');
    const newEndpoints = ['response', 'reminders', 'amc', 'technical-approvals', 'notifications', 'attendance', 'outcomes', 'sources', 'communication', 'rewards', 'escalations'];
    for (const ep of newEndpoints) {
      r = await req(tkKA, `/api/state-panel/${ep}`);
      check(`GET /state-panel/${ep} returns 200 for a branch head`, r.status === 200, `got ${r.status} ${JSON.stringify(r.data).slice(0, 100)}`);
      r = await req('', `/api/state-panel/${ep}`);
      check(`/state-panel/${ep} requires auth`, [401, 403].includes(r.status), `got ${r.status}`);
    }

    section('20. Phase B endpoints do not leak across branches');
    for (const ep of newEndpoints) {
      const [own, other] = await Promise.all([req(tkKA, `/api/state-panel/${ep}`), req(tkTG, `/api/state-panel/${ep}`)]);
      const otherText = JSON.stringify(other.data || '');
      const ownText = JSON.stringify(own.data || {});
      // A leak probe must not match a bare numeric user id: String(11) is a substring of 1100,
      // 2115 and so on, which produced false positives against unrelated totals. Rows are matched
      // on their record id and users on their name, both unambiguous.
      const leaks = [leadKA, leadKAMys, scId, qid, oid, amcId, 'KA Sales Eng']
        .filter(id => otherText.includes(String(id)));
      check(`/state-panel/${ep} leaks no Karnataka ids to Telangana`, leaks.length === 0,
        `leaked ${JSON.stringify(leaks)} | TG saw ${otherText.slice(0, 120)}`);
      // Sanity: the KA payload should actually contain its own data, or the scope is simply empty.
      if (ownText.includes(leadKA) || ownText.includes(scId) || ownText.includes('KA Sales Eng')) {
        check(`/state-panel/${ep} does include its own branch data`, true, '');
      }
    }

    section('21. Phase B endpoints ignore client-supplied scope');
    for (const ep of newEndpoints) {
      r = await req(tkKA, `/api/state-panel/${ep}?state=Telangana&branch_id=${bidTG}&branch=Telangana&city=Hyderabad`);
      const text = JSON.stringify(r.data || '');
      const leaks = [leadTG, 'TG Sales Eng'].filter(id => text.includes(String(id)));
      check(`/state-panel/${ep} cannot be widened via query params`, leaks.length === 0, `leaked ${JSON.stringify(leaks)}`);
    }

    // ------------------------------------------------------------------
    section('22. Pilot feedback authorization is branch-scoped, not state-equality');
    // Two branches inside ONE state is exactly the case the old `state` check got wrong, so the
    // fixtures deliberately share a state: KA (bidKA) and KA2 (bidKA2).
    const bidKA2 = ensureBranch('Karnataka Second Branch', 'Karnataka', null);
    const uKA2Head = ensureUser({ name: 'KA2 Branch Head', email: 'sec.ka2.head@t.in', role: 'staff', tier: 'branch_head', scope: 'branch_wise', state: 'Karnataka', branch: 'Karnataka Second Branch', branchId: bidKA2, cities: null });
    const tkKA2 = tok(uKA2Head, 'sec.ka2.head@t.in');

    const mkTicket = (id, branchId, branchLabel, authorId, authorName) => {
      if (db.prepare('SELECT id FROM pilot_feedback WHERE id=?').get(id)) {
        db.prepare('UPDATE pilot_feedback SET branch_id=?, branch=?, state=?, user_id=?, user_name=?, status=? WHERE id=?')
          .run(branchId, branchLabel, 'Karnataka', authorId, authorName, 'open', id);
        return;
      }
      db.prepare(`INSERT INTO pilot_feedback (id,user_id,user_name,user_role,user_tier,state,branch,branch_id,type,severity,module,title,description,status,created_at)
        VALUES (?,?,?, 'staff','branch_head','Karnataka',?,?, 'bug','medium','other',?,?,'open',?)`)
        .run(id, authorId, authorName, branchLabel, branchId, 'Ticket for ' + branchLabel, 'Repro steps for ' + branchLabel, now);
    };
    const tKA = 'PFB-KA-1', tKA2 = 'PFB-KA2-1';
    mkTicket(tKA, bidKA, 'Karnataka', uKAHead, 'KA Branch Head');
    mkTicket(tKA2, bidKA2, 'Karnataka Second Branch', uKA2Head, 'KA2 Branch Head');

    r = await req(tkKA, `/api/pilot-feedback/${tKA}/status`, 'PATCH', { status: 'in_review' });
    check('branch head CAN triage a ticket in their own branch', r.status === 200, `got ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
    r = await req(tkKA, `/api/pilot-feedback/${tKA2}/status`, 'PATCH', { status: 'in_review' });
    check('branch head CANNOT triage a sibling-branch ticket in the SAME state', [403, 404].includes(r.status), `got ${r.status}`);
    check('sibling ticket was NOT modified', db.prepare('SELECT status FROM pilot_feedback WHERE id=?').get(tKA2).status === 'open',
      `status now ${db.prepare('SELECT status FROM pilot_feedback WHERE id=?').get(tKA2).status}`);
    r = await req(tkKA2, `/api/pilot-feedback/${tKA}/status`, 'PATCH', { status: 'resolved' });
    check('the other branch head is equally blocked', [403, 404].includes(r.status), `got ${r.status}`);
    r = await req(tkTG, `/api/pilot-feedback/${tKA}/status`, 'PATCH', { status: 'resolved' });
    check('a Telangana branch head is refused a Karnataka ticket', [403, 404].includes(r.status), `got ${r.status}`);

    r = await req(tkAdmin, `/api/pilot-feedback/${tKA2}/status`, 'PATCH', { status: 'in_review' });
    check('super_admin retains company-wide triage access', r.status === 200, `got ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);

    r = await req(tkKA, '/api/pilot-feedback');
    const kaTickets = Array.isArray(r.data) ? r.data : [];
    check('branch head LIST excludes the sibling-branch ticket', !kaTickets.some(t => t.id === tKA2), 'sibling ticket leaked into list');
    check('branch head LIST includes their own branch ticket', kaTickets.some(t => t.id === tKA), 'own ticket missing from list');
    r = await req(tkKA, `/api/pilot-feedback/${tKA2}`);
    check('branch head cannot READ a sibling-branch ticket', [403, 404].includes(r.status), `got ${r.status}`);

    // Query-parameter tampering must not widen the ticket scope.
    r = await req(tkKA, `/api/pilot-feedback/${tKA2}?branch_id=${bidKA2}&branch=Karnataka%20Second%20Branch&state=Karnataka`, 'PATCH', { status: 'resolved' });
    check('ticket cannot be unlocked via query params', [403, 404].includes(r.status), `got ${r.status}`);

    // Invalid status must still be rejected before any authorization/write happens.
    r = await req(tkKA, `/api/pilot-feedback/${tKA}/status`, 'PATCH', { status: 'not_a_status' });
    check('invalid status is still a 400', r.status === 400, `got ${r.status}`);

  } catch (e) {
    fail++; failures.push('EXCEPTION: ' + e.message + '\n' + (e.stack || '').split('\n').slice(1, 4).join('\n'));
    console.log('\nEXCEPTION:', e.message);
  }

  console.log('\n======================================================');
  console.log(`Summary: ${pass} / ${pass + fail} checks PASSED`);
  if (fail) { console.log('\nFAILURES:'); failures.forEach(f => console.log('  - ' + f)); }
  console.log('======================================================');
  try { db.close(); } catch {}
  try { fs.rmSync(process.env.TP_DB_PATH, { force: true }); } catch {}
  try { await ctx.stop(); } catch {}
  process.exit(fail ? 1 : 0);
})();
