'use strict';
// 19 Dec 2026 - Controls over the Sales Engineer panel (services/se-control.js): State Head, Branch Head, Sales Manager,
// Super Admin and IT Administrator each get only their own part. ISOLATED database, fictional people; nothing is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-control', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = []; let server;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail !== '' ? ` - ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data, text };
}
const branchId = (state) => { const b = db.prepare('SELECT id, branch_name FROM branches WHERE state = ? ORDER BY id LIMIT 1').get(state); return b || { id: null, branch_name: state }; };
function addUser(name, email, tier, state, o = {}) {
  const b = branchId(state);
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,branch_id,manager_id,is_active,must_change_password,availability_status,created_at) VALUES(?,?,'x','staff',?,?,?,?,?,?,1,?,'Active',?)`)
    .run(name, email, tier, { sales_engineer: 'self_leads_only', branch_head: 'branch_wise', sales_manager: 'team_wise' }[tier] || 'state_wise', state, o.branch || b.branch_name, o.branch ? null : b.id, o.manager || null, o.mustChange ? 1 : 0, Date.now()).lastInsertRowid);
}
async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin;
  const SM = addUser('SC Manager', 'sc-sm@technopac.test', 'sales_manager', 'Karnataka');
  const SE = addUser('SC Asha', 'sc-se@technopac.test', 'sales_engineer', 'Karnataka', { manager: SM }); const SEB = addUser('SC Bala', 'sc-seb@technopac.test', 'sales_engineer', 'Karnataka', { branch: 'Hubballi Test Branch' });
  const SET = addUser('SC Tamil', 'sc-set@technopac.test', 'sales_engineer', 'Tamil Nadu', { mustChange: true });
  const SH = addUser('SC State Head', 'sc-sh@technopac.test', 'state_head', 'Karnataka'); const BH = addUser('SC Branch Head', 'sc-bh@technopac.test', 'branch_head', 'Karnataka');
  const IT = addUser('SC IT', 'sc-it@technopac.test', 'crm_admin', 'Karnataka'); const ACC = addUser('SC Accounts', 'sc-ac@technopac.test', 'accounts', 'Karnataka');
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'design-requests', 'collections']) { try { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); } catch (_) { /* optional */ } }
  tb.checkInToday(db, [SE]);
  const now = Date.now(); let n = 0;
  const lead = (owner, name, state) => { n += 1; const id = `ENQ-SC-${n}`; db.prepare(`INSERT INTO leads (id,name,company,phone,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at) VALUES (?,?,?,?,'Website','Filling Machine',?,'Bengaluru',?,'assigned',?,?,4,?)`).run(id, name, `${name} Foods`, `90004${String(10000 + n)}`, state, state, owner, now - n * 60000, now - n * 60000); return id; };
  const L = ['Kavya', 'Latha', 'Mohan', 'Nisha', 'Omkar'].map((x) => lead(SE, `Cust ${x}`, 'Karnataka')); lead(SEB, 'Cust Branch', 'Karnataka'); lead(SET, 'Cust Tamil', 'Tamil Nadu');
  const call = (u, l, d, at = now - 60000) => db.prepare("INSERT INTO lead_actions (lead_id,user_id,type,notes,disposition,created_at) VALUES (?,?,'call','x',?,?)").run(l, u, d, at);
  call(SE, L[0], 'no_answer', now - 5000); call(SE, L[0], 'not_interested', now - 4000); call(SE, L[0], 'no_answer', now - 8 * 86400000);
  server = await tb.startTestServer();
  const ids = (r) => (r.body.items || []).map((x) => x.id).sort();

  // ---- 1. Who sees whom ----
  let r = await api('GET', '/se-control', SH); check('1 the State Head sees the engineers of the state', r.status === 200 && ids(r).includes(SE) && ids(r).includes(SEB) && !ids(r).includes(SET), r.body);
  const asha = r.body.items.find((x) => x.id === SE);
  check('2 with what customers answered today', asha.calls === 2 && asha.reached === 1 && asha.results.reduce((a, x) => a + x.count, 0) === 2, asha);
  check('3 with work status and the plan for today', asha.status === 'Working' && asha.planned >= 4 && asha.next && /^Cust /.test(asha.next.customer), asha);
  r = await api('GET', '/se-control?period=month', SH); check('4 the last 30 days can be chosen', r.body.items.find((x) => x.id === SE).calls === 3, r.body.period);
  r = await api('GET', '/se-control', BH); check('5 the Branch Head sees only the branch', r.status === 200 && ids(r).includes(SE) && !ids(r).includes(SEB) && !ids(r).includes(SET), r.body);
  r = await api('GET', '/se-control', SM); check('6 the Sales Manager sees only the team', r.status === 200 && ids(r).join() === String(SE), r.body);
  r = await api('GET', '/se-control', SA); check('7 the Super Admin sees every state and may change the rules', r.status === 200 && ids(r).includes(SET) && ids(r).includes(SE) && r.body.can.rules === true && r.body.states.includes('Tamil Nadu'), r.body.can);
  r = await api('GET', '/se-control?state=Tamil%20Nadu', SA); check('8 and can pick one state', ids(r).includes(SET) && !ids(r).includes(SE), ids(r));
  for (const [who, id] of [['Sales Engineer', SE], ['Accounts', ACC]]) { r = await api('GET', '/se-control', id); check(`9 ${who} has no access`, r.status === 403, r.status); }
  r = await api('GET', `/se-control/${SET}`, SH); check('10 another state\'s engineer cannot be opened', r.status === 404, r.status);
  r = await api('GET', `/se-control/${SEB}`, BH); check('11 nor another branch\'s', r.status === 404, r.status);

  // ---- 2. Put a customer first ----
  const key = `lead:${L[4]}`; const pos = async () => (await api('GET', '/se-workboard/plan', SE)).body.items.find((i) => i.key === key);
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key }); check('12 a reason is needed', r.status === 400, r.body);
  const before = db.prepare('SELECT * FROM leads WHERE id = ?').get(L[4]);
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key, reason: 'They <b>decide</b> today' }); check('13 the State Head puts a customer first', r.status === 200 && r.body.plan.items[0].key === key, r.body);
  let mine = await pos(); check('14 the engineer sees who asked and why', mine.position === 1 && mine.asked_by.name === 'SC State Head' && mine.asked_by.reason === 'They bdecide/b today', mine);
  check('15 the enquiry itself is not changed', JSON.stringify(before) === JSON.stringify(db.prepare('SELECT * FROM leads WHERE id = ?').get(L[4])));
  const bell = db.prepare("SELECT * FROM notifications WHERE type = 'manager_remark' AND user_id = ?").all(SE); check('16 one notice in the engineer\'s bell, linked to the customer', bell.length === 1 && bell[0].lead_id === L[4] && /Do this first/.test(bell[0].title), bell);
  r = await api('POST', '/se-workboard/plan/move', SE, { key, position: 'later' }); check('17 the engineer cannot push it back', r.status === 409 && (await pos()).position === 1, r.body);
  check('18 it is in the audit log with the reason', /decide/.test((db.prepare("SELECT details FROM audit_logs WHERE action = 'se_plan_priority_set'").get() || {}).details || ''));
  r = await api('POST', `/se-control/${SE}/priority`, SM, { key: `lead:${L[3]}`, reason: 'Big order' }); check('19 the Sales Manager can as well', r.status === 200, r.body);
  r = await api('POST', `/se-control/${SE}/priority`, BH, { key: `lead:${L[2]}`, reason: 'Visit agreed' }); check('20 and the Branch Head', r.status === 200, r.body);
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key: `lead:${L[1]}`, reason: 'One more' }); check('21 a fourth is refused: three a day', r.status === 409 && /already has 3/.test(r.body.error), r.body);
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key, on: false }); check('22 taking it back returns the automatic order', r.status === 200 && !(await pos()).asked_by, r.body);
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key: 'lead:ENQ-NONE', reason: 'Nothing' }); check('23 a customer outside the plan is refused', r.status === 404, r.status);
  r = await api('POST', `/se-control/${SET}/priority`, SH, { key, reason: 'Other state' }); check('24 nobody outside the area', r.status === 404, r.status);
  r = await api('POST', '/se-workboard/plan/move', SE, { key, position: 'later' }); check('25 the engineer orders the rest as before', r.status === 200, r.body);

  // ---- 3. Notes ----
  r = await api('POST', `/se-control/${SE}/note`, BH, { text: 'ok' }); check('26 an empty note is refused', r.status === 400, r.body);
  r = await api('POST', `/se-control/${SE}/note`, BH, { text: 'Please finish the Mysuru call-backs first' });
  const nt = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND title LIKE 'Note from%'").get(SE); check('27 a note reaches the engineer\'s bell with name and role', r.status === 200 && nt && /SC Branch Head \(Branch Head\)/.test(nt.title) && /Mysuru/.test(nt.message), nt || r.body);

  // ---- 4. Rules: Super Admin only ----
  const cur = (await api('GET', '/settings/ops-rules', SA)).body.rules; check('28 managers may put customers first by default', cur.se_manager_priority === true, cur);
  r = await api('PUT', '/settings/ops-rules', SH, { ...cur, se_manager_priority: false }); check('29 a State Head cannot change the rules', r.status === 403, r.status);
  r = await api('PUT', '/settings/ops-rules', SA, { ...cur, se_manager_priority: 'no' }); check('30 a wrong value is refused', r.status === 400, r.status);
  await api('PUT', '/settings/ops-rules', SA, { ...cur, se_manager_priority: false });
  r = await api('POST', `/se-control/${SE}/priority`, SH, { key, reason: 'Switched off' }); check('31 switched off: managers cannot', r.status === 403, r.body);
  r = await api('POST', `/se-control/${SE}/priority`, SA, { key, reason: 'From the Super Admin' }); check('32 the Super Admin still can', r.status === 200, r.body);
  const older = { ...cur }; delete older.se_manager_priority; r = await api('PUT', '/settings/ops-rules', SA, older); check('33 an older caller keeps the value', r.body.rules && r.body.rules.se_manager_priority === false, r.body);
  await api('PUT', '/settings/ops-rules', SA, { ...cur, se_auto_day_plan: false }); r = await api('GET', '/se-control', SH); check('34 with the day plan off the screen still works', r.status === 200 && r.body.plan_enabled === false && r.body.items.length >= 2, r.body); await api('PUT', '/settings/ops-rules', SA, cur);

  // ---- 5. IT: health only ----
  r = await api('GET', '/se-control', IT); check('35 IT sees the health of the panel', r.status === 200 && r.body.view === 'it' && r.body.checks.length === 3 && r.body.rules.length === 4 && r.body.checks[0].ok, r.body);
  check('36 and which accounts cannot work', r.body.blocked.some((x) => x.id === SET && x.problems.some((p) => /password/.test(p))), r.body.blocked);
  check('37 but no customer, result or amount', !/Cust |ENQ-|not_interested|Not interested|₹/.test(r.text), r.text);
  for (const [w, m, p, b] of [['a plan', 'GET', `/se-control/${SE}`], ['the order', 'POST', `/se-control/${SE}/priority`, { key, reason: 'IT tries' }], ['a note', 'POST', `/se-control/${SE}/note`, { text: 'IT writes a note' }]]) { r = await api(m, p, IT, b); check(`38 IT cannot use ${w}`, r.status === 403, r.status); }
}
(async () => {
  try { await run(); } catch (e) { check('harness execution', false, e.stack || e.message); } finally {
    if (server) await server.stop(); const ok = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${ok} | FAILED: ${results.length - ok}`);
    await tb.runCleanups(); process.exit(ok === results.length ? 0 : 1);
  }
})();
