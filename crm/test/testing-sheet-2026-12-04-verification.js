'use strict';

/**
 * Owner's testing sheet (4 Dec 2026, Testing.docx) - State Head / Branch Head panels. Isolated DB / server.
 *  - Reports: every report in one answer (key=all) and one Excel workbook (Summary + one sheet per report).
 *  - Branch Head: screens named for the own branch.
 *  - Supervision: remarks reach the Branch Head(s) without picking one; the Branch Head raises too; problem reports go
 *    to a panel (Accounts) whose user opens and replies; other panels / states stay out.
 *  - Team admin: the State Head adds a Sales Engineer / Branch Head of the state, the Branch Head only Sales Engineers;
 *    monthly incentives for people in scope only.
 *  - Service & AMC view of the area (read-only, scoped).
 *  - Automatic assignment sweep; inactive Sales Engineer rule; manager enquiry view (remarks, sites);
 *    State Head / Sales Manager rights swapped in the permission matrix.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'testing-sheet-2026-12-04', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, raw) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', buf: Buffer.from(await res.arrayBuffer()) };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const SH = users.shKA; const BH = users.bhKA; const SE = users.seKA; const ACC = users.accounts; const SHTN = users.shTN;
  const kaBranch = db.prepare("SELECT id FROM branches WHERE state = 'Karnataka' ORDER BY id LIMIT 1").get();
  if (kaBranch) db.prepare("UPDATE users SET branch_id = ? WHERE id IN (?, ?, ?)").run(kaBranch.id, BH, SE, SH);
  db.prepare("UPDATE users SET access_scope = 'branch_wise' WHERE id = ?").run(BH);
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,branch_id,source,product,status,owner_id,assigned_at,created_at) VALUES (?,?,?,?,?,?,?,?,'Website','Pouch Packing Machine',?,?,?,?)");
  L.run('ENQ-TS-1', 'Sheet Buyer', 'Sheet Foods', '9820000001', 'Karnataka', 'Mysuru', 'Karnataka', kaBranch ? kaBranch.id : null, 'contacted', SE, now, now);
  L.run('ENQ-TS-TN', 'TN Buyer', 'TN Foods', '9820000002', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', null, 'contacted', users.seTN, now, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-TS-1','ENQ-TS-1','machine','400000','Order Received',?,400000)").run(now);
  db.prepare("INSERT INTO service_complaints (id, name, phone, state, city, branch, complaint, priority, status, created_at, logged_by, source, product) VALUES ('SC-TS-1','KA Customer','9820000003','Karnataka','Mysuru','Karnataka','Sealing issue','high','new',?,?,'Phone','Pouch')").run(now, SH);
  db.prepare("INSERT INTO service_complaints (id, name, phone, state, city, branch, complaint, priority, status, created_at, logged_by, source, product) VALUES ('SC-TS-TN','TN Customer','9820000004','Tamil Nadu','Chennai','Tamil Nadu','Motor noise','normal','new',?,?,'Phone','Pouch')").run(now, SH);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- Reports: all in one, and one workbook
  const all = await call('GET', '/state-head/lists/reports?key=all', SH);
  const sales = (all.body.all || []).find((r) => r.key === 'sales') || {};
  check('reports key=all: every report in one answer with columns and rows', all.status === 200 && (all.body.all || []).length >= 10 && sales.rows && sales.rows.length >= 1 && all.body.period, `${all.status} ${(all.body.all || []).length}`);
  // 5 Dec 2026 (owner decision 1): the workbook is a download - it needs Reports Export, off by default for the State Head.
  const wbNo = await call('GET', '/state-head/lists/reports-all.xlsx', SH, null, true);
  check('workbook refused for the State Head without the Export right', wbNo.status === 403, String(wbNo.status));
  db.prepare('UPDATE users SET export_allowed = 1 WHERE id = ?').run(SH);
  const wbRes = await call('GET', '/state-head/lists/reports-all.xlsx', SH, null, true);
  let sheets = [];
  try { const XLSX = require('xlsx'); sheets = XLSX.read(wbRes.buf, { type: 'buffer' }).SheetNames; } catch (_) { sheets = []; }
  check('one Excel workbook: Summary first, then one sheet per report', wbRes.status === 200 && /spreadsheetml/.test(wbRes.type) && sheets[0] === 'Summary' && sheets.length === (all.body.all || []).length + 1, `${wbRes.status} ${sheets.length}: ${sheets.slice(0, 4).join(' | ')}`);
  const accWb = await call('GET', '/state-head/lists/reports-all.xlsx', ACC, null, true);
  check('the workbook is refused to a role without the screen', accWb.status === 403, String(accWb.status));

  // ---- Branch Head: branch-named scope
  const bhDash = await call('GET', '/state-head/dashboard', BH);
  check('Branch Head dashboard is named for the branch', bhDash.status === 200 && /branch/i.test(bhDash.body.scope_label || ''), `${bhDash.status} ${bhDash.body.scope_label}`);

  // ---- Supervision
  const rm = await call('POST', '/supervision', SH, { kind: 'remark', subject_type: 'enquiry', subject_id: 'ENQ-TS-1', title: 'Remark without picking', details: 'This must reach the Branch Head of the branch.' });
  const bhNotif = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'supervision_request' AND user_id = ? AND entity_id LIKE ?").get(BH, `${rm.body.id}:%`).n;
  check('State Head remark without a chosen Branch Head reaches the Branch Head (bell)', rm.status === 201 && rm.body.sent_to >= 1 && bhNotif === 1, `${rm.status} sent_to=${rm.body.sent_to} bell=${bhNotif}`);
  const bhSees = await call('GET', `/supervision/${rm.body.id}`, BH);
  check('the Branch Head opens it', bhSees.status === 200, String(bhSees.status));
  const ex = await call('POST', '/supervision', SH, { kind: 'explanation', subject_type: 'other', title: 'Explain the delay', details: 'Why are follow-ups overdue this week?' });
  const exReply = await call('POST', `/supervision/${ex.body.id}/respond`, BH, { note: 'Two engineers were on leave; covered now.' });
  check('explanation request without a pick goes to the Branch Head, who replies', ex.status === 201 && exReply.status === 200, `${ex.status} ${ex.body.error || ''} ${exReply.status}`);
  const rep = await call('POST', '/supervision', SH, { kind: 'report', subject_type: 'other', target_tier: 'accounts', title: 'Payments not recorded', details: 'Payments of this week are not recorded yet.' });
  const accOpen = await call('GET', `/supervision/${rep.body.id}`, ACC);
  const accReply = await call('POST', `/supervision/${rep.body.id}/respond`, ACC, { note: 'Recorded all of them today.' });
  check('problem report to the Accounts panel: Accounts opens and replies', rep.status === 201 && accOpen.status === 200 && accOpen.body.target_panel === 'Accounts' && accOpen.body.can_respond === true && accReply.status === 200, `${rep.status} ${accOpen.status} ${accReply.status}`);
  const repNoPanel = await call('POST', '/supervision', SH, { kind: 'report', subject_type: 'other', title: 'No panel chosen', details: 'This must be refused without a panel.' });
  const otherSee = await call('GET', `/supervision/${rep.body.id}`, users.production);
  check('a report needs a panel; another panel cannot open it', repNoPanel.status === 400 && otherSee.status === 404, `${repNoPanel.status} ${otherSee.status}`);
  const bhRm = await call('POST', '/supervision', BH, { kind: 'remark', subject_type: 'other', title: 'Branch Head remark', details: 'Branch Head reporting a matter upward.' });
  const shGot = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'supervision_request' AND user_id = ? AND entity_id LIKE ?").get(SH, `${bhRm.body.id}:%`).n;
  check('the Branch Head raises too; without a pick it goes to the State Head', bhRm.status === 201 && shGot === 1, `${bhRm.status} ${bhRm.body.error || ''} bell=${shGot}`);
  const bhTn = await call('POST', '/supervision', BH, { kind: 'remark', subject_type: 'enquiry', subject_id: 'ENQ-TS-TN', title: 'Other state lead', details: 'Must be refused for the Branch Head.' });
  check('Branch Head cannot raise about an enquiry outside the branch', bhTn.status === 403, String(bhTn.status));

  // ---- Team admin
  const ov = await call('GET', '/team-admin', SH);
  const branchId = ((ov.body.branches || [])[0] || {}).id;
  const add = await call('POST', '/team-admin/members', SH, { tier: 'sales_engineer', name: 'Sheet New SE', email: 'sheet.new.se@example.test', password: 'Temp12345', branch_id: branchId });
  const row = add.body.id ? db.prepare('SELECT tier, state, must_change_password, manager_id FROM users WHERE id = ?').get(add.body.id) : {};
  check('State Head adds a Sales Engineer in the own state (must change password)', add.status === 201 && row.tier === 'sales_engineer' && row.state === 'Karnataka' && Number(row.must_change_password) === 1 && Number(row.manager_id) === SH, `${add.status} ${add.body.error || ''} ${JSON.stringify(row)}`);
  const addSA = await call('POST', '/team-admin/members', SH, { tier: 'super_admin', name: 'Nope', email: 'nope@example.test', password: 'Temp12345', branch_id: branchId });
  const bhAddBh = await call('POST', '/team-admin/members', BH, { tier: 'branch_head', name: 'Nope', email: 'nope2@example.test', password: 'Temp12345' });
  const dup = await call('POST', '/team-admin/members', SH, { tier: 'sales_engineer', name: 'Dup', email: 'sheet.new.se@example.test', password: 'Temp12345', branch_id: branchId });
  const seAdd = await call('POST', '/team-admin/members', SE, { tier: 'sales_engineer', name: 'Nope', email: 'nope3@example.test', password: 'Temp12345' });
  check('refused: other roles, Branch Head adding a Branch Head, duplicate e-mail, a Sales Engineer adding anyone', [400, 403].includes(addSA.status) && bhAddBh.status === 403 && dup.status === 409 && seAdd.status === 403, `${addSA.status} ${bhAddBh.status} ${dup.status} ${seAdd.status}`);
  const inc = await call('PUT', `/team-admin/members/${SE}/incentive`, SH, { basis: 'per_order', amount: 2500, target_inr: 600000 });
  const seMine = await call('GET', '/team-admin/my-incentives', SE);
  check('State Head sets a monthly incentive; the Sales Engineer sees it', inc.status === 200 && (seMine.body.items || []).some((i) => i.amount === 2500), `${inc.status} ${inc.body.error || ''}`);
  const incTn = await call('PUT', `/team-admin/members/${users.seTN}/incentive`, SH, { basis: 'per_order', amount: 1000 });
  const incOwn = await call('PUT', `/team-admin/members/${SH}/incentive`, SHTN, { basis: 'per_order', amount: 1000 });
  const incPct = await call('PUT', `/team-admin/members/${SE}/incentive`, BH, { basis: 'percent_of_sales', amount: 50 });
  check('incentive refused: other state, another state head, % above 20', incTn.status === 403 && incOwn.status === 403 && incPct.status === 400, `${incTn.status} ${incOwn.status} ${incPct.status}`);

  // ---- Service & AMC view
  const svc = await call('GET', '/state-head/lists/service?tab=complaints', SH);
  const ids = (svc.body.items || []).map((c) => c.id);
  check('Service & AMC: the state\'s complaints only', svc.status === 200 && ids.includes('SC-TS-1') && !ids.includes('SC-TS-TN'), `${svc.status} ${ids.join(',')}`);
  const svcSe = await call('GET', '/state-head/lists/service', SE);
  check('Service & AMC refused to a Sales Engineer', svcSe.status === 403, String(svcSe.status));

  // ---- Automatic assignment
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,source,product,status,owner_id,created_at) VALUES ('ENQ-TS-AUTO','Auto Buyer','Auto Foods','9820000005','Karnataka','Mysuru','Website','Pouch Packing Machine','new',NULL,?)").run(now - 30 * 60000);
  // 11 Dec 2026 (owner-approved): only Sales Engineers checked in today can receive an enquiry, so the test engineers check in.
  tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer'").all().map((r) => r.id));
  const sweep = require('../services/auto-assign').runAutoAssignSweep({ force: true });
  const auto = db.prepare("SELECT owner_id, status FROM leads WHERE id = 'ENQ-TS-AUTO'").get();
  const owner = auto.owner_id ? db.prepare('SELECT tier, state FROM users WHERE id = ?').get(auto.owner_id) : {};
  check('auto-assign sweep gives an unassigned enquiry to a Sales Engineer of its state', auto.owner_id && owner.tier === 'sales_engineer' && owner.state === 'Karnataka' && auto.status === 'assigned', `${JSON.stringify(auto)} ${JSON.stringify(owner)} ${JSON.stringify(sweep.assigned)}`);

  // ---- Inactive Sales Engineer rule
  const { evaluate } = require('../services/inactivity-alerts');
  const bad = evaluate({ calls: 1, breaks: 5, break_minutes: 90, on_break: false, on_visit: false, working_minutes: 240, idle_minutes: 150 }).map((x) => x.reason);
  const good = evaluate({ calls: 8, breaks: 1, break_minutes: 30, on_break: false, on_visit: false, working_minutes: 240, idle_minutes: 15 });
  check('inactivity rule: few calls, long breaks and idle are flagged; an active day is not', bad.join(',') === 'few_calls,long_breaks,idle' && good.length === 0, bad.join(','));

  // ---- Manager enquiry view
  const view = await call('GET', '/sh-enquiry/ENQ-TS-1', SH);
  const remark = await call('POST', '/sh-enquiry/ENQ-TS-1/remarks', SH, { kind: 'site_visit', remark: 'Visit went well; customer wants a demo.' });
  const viewTn = await call('GET', '/sh-enquiry/ENQ-TS-TN', SH);
  check('manager enquiry view: opens in scope, site-visit remark saved, other state refused', view.status === 200 && remark.status < 300 && [403, 404].includes(viewTn.status), `${view.status} ${remark.status} ${remark.body.error || ''} ${viewTn.status}`);

  // ---- State Head / Sales Manager rights swapped
  const { getPermissionMatrix } = require('../services/rbac-discount-engine');
  const m = getPermissionMatrix();
  const shA = (m.state_head || {}).lead_assignment || []; const smA = (m.sales_manager || {}).lead_assignment || [];
  check('permission matrix: State Head and Sales Manager rows swapped (lead assignment)', shA.includes('C') && !smA.includes('C'), `SH=${shA.join('')} SM=${smA.join('')}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
