'use strict';

/**
 * Branch Head panel spec (3 Dec 2026). Isolated DB / server. Karnataka has two branches: Bengaluru (the default
 * "Karnataka" branch of the seeded users) and Mysuru (its own Branch Head and Sales Engineer).
 *   1. Data access: the Mysuru Branch Head calls every endpoint the State Head panel uses (with ?state= / ?branch=
 *      tampering) - nothing of Bengaluru (marker BLRSECRET) or Tamil Nadu (TNSECRET) appears; Mysuru (MYSVISIBLE) does.
 *      The State Head still sees both Karnataka branches and not Tamil Nadu.
 *   2. URL / record id: opening a Bengaluru enquiry / quotation / order by id is refused.
 *   3. No direct assignment by default (403); the Super Admin can grant it per user.
 *   4. Approval limits are independent: Branch Head limit 0 -> a 5% request goes to the State Head; set 6% -> it goes
 *      to the Mysuru Branch Head, who may approve it; 8% (above 6) goes to the State Head; the State Head limit is not
 *      copied; the Branch Head escalates a request -> it moves to the State Head.
 *   5. Escalations: the Branch Head raises one (record must be in the branch) -> the Karnataka State Head is told,
 *      resolves it; the Super Admin can switch the target to the Sales Head.
 *   6. The Branch Head cannot change Super Admin settings.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'branch-head-spec', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, branch_id: u.branch_id, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (_) { }
  return { status: res.status, text, body: json };
}
const get = (r, u) => call('GET', r, null, u);
const Q = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ?').all(uid, type);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const day = new Date().toISOString().slice(0, 10);
  const SA = users.admin; const SH = users.shKA; const SE_BLR = users.rajesh;
  db.prepare("UPDATE users SET tier = 'sales_engineer', state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(SE_BLR);
  const mys = db.prepare("INSERT INTO branches (code, branch_name, state, city, is_active, created_at) VALUES ('KA-MYS2','Mysuru Branch','Karnataka','Mysuru',1,?)").run(now).lastInsertRowid;
  const mk = (name, tier, scope, state, branch, branchId) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, branch_id, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, ?, ?, ?, 1, 0, ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@bhs.test`, tier, scope, state, branch, branchId, now).lastInsertRowid;
  const BH = mk('Mysuru Branch Head', 'branch_head', 'branch_wise', 'Karnataka', 'Mysuru Branch', mys);
  const SE_MYS = mk('MYSVISIBLE Engineer', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Mysuru Branch', mys);
  const BLR_EMP = mk('BLRSECRET Employee', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', null);
  const TN_SE = mk('TNSECRET Engineer', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', null);
  const SHEAD = mk('Sales Head One', 'sales_head', 'all_india', 'Karnataka', 'Karnataka', null);
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,branch_id,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,'Website','Pouch Packing Machine',?,?,?)");
  L.run('ENQ-MYS-1', 'MYSVISIBLE Buyer', 'MYSVISIBLE Foods', '9811100001', 'Karnataka', 'Mysuru', 'Mysuru Branch', mys, 'assigned', SE_MYS, now);
  L.run('ENQ-MYS-2', 'MYSVISIBLE Two', 'MYSVISIBLE Spices', '9811100002', 'Karnataka', 'Mysuru', 'Mysuru Branch', mys, 'assigned', SE_MYS, now);
  L.run('ENQ-BLR-1', 'BLRSECRET Buyer', 'BLRSECRET Foods', '9811100003', 'Karnataka', 'Bengaluru', 'Karnataka', null, 'quoted', SE_BLR, now);
  L.run('ENQ-BLR-2', 'BLRSECRET Won', 'BLRSECRET Mills', '9811100004', 'Karnataka', 'Bengaluru', 'Karnataka', null, 'won', BLR_EMP, now);
  L.run('ENQ-TN-1', 'TNSECRET Buyer', 'TNSECRET Foods', '9811100005', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', null, 'quoted', TN_SE, now);
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, approval_status, created_by, created_at) VALUES ('QT-BLR-1','ENQ-BLR-1','BLRSECRET machine','500000',590000,'sent','pending',?,?)").run(SE_BLR, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-BLR-1','ENQ-BLR-2','BLRSECRET order','700000','Order Received',?,700000)").run(now);
  db.prepare("INSERT INTO tasks (id, lead_id, type, status, owner_id, due_date, notes, created_at) VALUES ('TSK-BLR-1','ENQ-BLR-1','follow-up','open',?,?,'BLRSECRET call back',?)").run(SE_BLR, day, now);
  db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES ('EXP-BLR-1', ?, ?, 'Travel', 999, 'BLRSECRET bus', 'pending', ?)").run(BLR_EMP, day, now);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at) VALUES (?, ?, ?, 'checked_in', ?)").run(BLR_EMP, day, now, now);
  db.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, 'lead_status_changed', 'lead', 'ENQ-BLR-1', ?, ?)").run(SE_BLR, JSON.stringify({ note: 'BLRSECRET moved' }), now);
  db.prepare("INSERT INTO lead_documents (lead_id, category, original_name, file_path, uploaded_by, created_at) VALUES ('ENQ-BLR-1','Drawing','BLRSECRET.pdf','uploads/x.pdf',?,?)").run(SE_BLR, now);
  const P = db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?,?,'Packaging Machinery',?,?,5,18,1,?)");
  P.run('BHS-VFFS', 'BHS VFFS Machine', 1000000, 500000, now);
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '\"super_admin\"', ?)").run(now);
  // Since the coverage rule (10 Dec 2026) a manual assignment target must cover the state / city and be checked in.
  const cov = require('../services/sales-engineer-coverage'); cov.ensureSchema();
  cov.validateAndSave(SE_MYS, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  tb.checkInToday(db, [SE_MYS]);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. data access
  const routes = ['/state-head/dashboard', '/state-head/enquiries', '/state-head/tracker', '/state-head/lists/history', '/state-head/lists/documents',
    ...['customers', 'orders', 'followups', 'visits', 'targets', 'team'].map((k) => `/state-head/lists/${k}`),
    ...['sales', 'performance', 'response', 'lost', 'source', 'product', 'revenue', 'forecast'].map((k) => `/state-head/lists/reports?key=${k}`),
    '/leads', '/quotations', '/orders', '/expenses', '/attendance', '/tasks', '/quotations/customer-pos', '/po-issues?status=all', '/quotation-approvals', '/dealers',
    '/reports/summary', '/reports/alerts', '/service-complaints', '/amc', '/customers', '/escalation-requests'];
  const leaks = []; const errs = [];
  for (const r of routes) {
    for (const t of ['', 'state=Tamil%20Nadu', 'branch=Karnataka', `branch_id=1`]) {
      const res = await get(r + (t ? `${r.includes('?') ? '&' : '?'}${t}` : ''), BH);
      if (res.status >= 500) errs.push(`${res.status} ${r} ${t}`);
      if (/BLRSECRET|TNSECRET/.test(res.text)) leaks.push(`${r} ${t}`);
    }
  }
  check(`1 the Mysuru Branch Head never sees Bengaluru or Tamil Nadu data (${routes.length} endpoints x 4 tamperings)`, leaks.length === 0, JSON.stringify(leaks));
  check('1b no server errors', errs.length === 0, JSON.stringify(errs));
  const bhEnq = await get('/state-head/enquiries', BH);
  check('1c the Branch Head sees the Mysuru enquiries, labelled with the branch', bhEnq.status === 200 && bhEnq.body.total === 2 && /Mysuru Branch/.test(bhEnq.body.scope_label || ''), `${bhEnq.status} ${bhEnq.body && bhEnq.body.total} ${bhEnq.body && bhEnq.body.scope_label}`);
  const bhRep = await get('/state-head/lists/reports', BH);
  check('1d reports are branch reports for the Branch Head ("Branch Sales Report")', bhRep.status === 200 && bhRep.body.reports.some((r) => r.title === 'Branch Sales Report') && !bhRep.body.reports.some((r) => /State-wise|Branch-wise/.test(r.title)));
  const shEnq = await get('/state-head/enquiries?per_page=50', SH);
  check('1e the State Head still sees both Karnataka branches (and no Tamil Nadu)', shEnq.status === 200 && shEnq.text.includes('MYSVISIBLE') && shEnq.text.includes('BLRSECRET') && !shEnq.text.includes('TNSECRET'), String(shEnq.status));
  const shRep = await get('/state-head/lists/reports', SH);
  check('1f the State Head sees the branch-wise report and a separate customer-city report (3 Dec 2026)', shRep.body.reports.some((r) => r.title === 'Branch-wise Sales Report') && shRep.body.reports.some((r) => r.key === 'city'));

  // 2. URL / record id
  const direct = await Promise.all(['/leads/ENQ-BLR-1', '/quotations/QT-BLR-1', '/orders/ORD-BLR-1', '/expenses/EXP-BLR-1', '/leads/ENQ-TN-1'].map((r) => get(r, BH)));
  check('2 opening a Bengaluru / Tamil Nadu record by id is refused', direct.every((d) => [403, 404].includes(d.status) && !/BLRSECRET|TNSECRET/.test(d.text)), JSON.stringify(direct.map((d) => d.status)));

  // 3. assignment
  // 4 Dec 2026 (owner's testing sheet: "reassign SE ... all the same for the Branch Head"): reassigning within the branch
  // is now on by default (lead_assignment V+E); the Super Admin can still switch it off per person.
  const asg = await call('POST', '/leads/ENQ-MYS-1/assign', { owner_id: SE_MYS, reason: 'Branch workload balancing' }, BH); // a reason is required for manual reassignment (Inside Sales acceptance, 11 Dec)
  check('3 the Branch Head can reassign an enquiry of the branch by default', asg.status === 200, `${asg.status} ${(asg.body && asg.body.error) || ''}`);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), BH);
  const perms = await get('/settings/my-permissions', BH);
  check('3b the Super Admin can grant it to this Branch Head (exception)', perms.status === 200 && perms.body.modules.lead_assignment.includes('E'), JSON.stringify(perms.body && perms.body.modules && perms.body.modules.lead_assignment));
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(BH);

  // 4. approval limits
  const make = (lead, pct, uid) => call('POST', '/quotations', { lead_id: lead, discount_reason: 'Competitor offer', items: [{ product_code: 'BHS-VFFS', item_name: 'BHS VFFS Machine', quantity: 1, discount_pct: pct }] }, uid);
  const qid = (r) => r.body && (r.body.id || (r.body.quotation && r.body.quotation.id));
  let r = await make('ENQ-MYS-1', 5, SE_MYS); let q = Q(qid(r));
  check('4 Branch Head limit 0 (default): a 5% request goes to the State Head, not the Branch Head', q.approval_status === 'pending' && q.approval_rule === 'state_head', `${q.approval_status} ${q.approval_rule}`);
  const shNow = (await get('/settings/salesman-discount-rule', SA)).body;
  const set = await call('PUT', '/settings/salesman-discount-rule', { branch_head_max_pct: 6 }, SA);
  check('4b the Super Admin sets the Branch Head limit to 6%; the State Head limit is unchanged (not copied either way)', set.status === 200 && set.body.branch_head_max_pct === 6 && set.body.state_head_max_pct === shNow.state_head_max_pct, `${set.status} ${JSON.stringify(set.body)}`);
  r = await make('ENQ-MYS-2', 5, SE_MYS); const id5 = qid(r); q = Q(id5);
  const bhBell = bells(BH, 'quotation_approval_requested').length;
  check('4c a 5% request now waits for the Mysuru Branch Head (who is told)', q.approval_rule === 'branch_head' && q.required_approver_tier === 'branch_head' && bhBell >= 1, `${q.approval_rule} ${q.required_approver_tier} bells=${bhBell}`);
  const shTry = await call('POST', `/quotations/${id5}/discount-decision`, { action: 'approved', reason: 'try' }, users.shTN);
  const bhOk = await call('POST', `/quotations/${id5}/discount-decision`, { action: 'approved', reason: 'Within my branch limit' }, BH);
  check('4d the Branch Head approves it (another state\'s State Head cannot)', shTry.status === 403 && bhOk.status === 200 && Q(id5).approval_status === 'approved', `${shTry.status} ${bhOk.status}`);
  r = await make('ENQ-MYS-1', 8, SE_MYS); const id8 = qid(r); q = Q(id8);
  const bh8 = await call('POST', `/quotations/${id8}/discount-decision`, { action: 'approved', reason: 'try' }, BH);
  check('4e 8% (above the 6% Branch Head limit) goes to the State Head; the Branch Head cannot approve it', q.approval_rule === 'state_head' && bh8.status === 403, `${q.approval_rule} ${bh8.status}`);
  r = await make('ENQ-MYS-2', 4, SE_MYS); const id4 = qid(r);
  const esc = await call('POST', `/quotations/${id4}/discount-decision`, { action: 'escalated', reason: 'Customer is a key account - please decide' }, BH);
  q = Q(id4);
  check('4f the Branch Head escalates a request: it moves to the State Head, who is told', esc.status === 200 && q.approval_rule === 'state_head' && q.current_approver_tier === 'state_head' && bells(SH, 'quotation_approval_requested').some((n) => /Escalated by the Branch Head/.test(n.title)), `${esc.status} ${q.approval_rule} ${q.current_approver_tier}`);
  await call('PUT', '/settings/salesman-discount-rule', { branch_head_max_pct: 0 }, SA);

  // 5. escalations
  const badRec = await call('POST', '/escalation-requests', { subject_type: 'enquiry', subject_id: 'ENQ-BLR-1', title: 'Stuck enquiry', details: 'Customer not answering for a week' }, BH);
  const e1 = await call('POST', '/escalation-requests', { subject_type: 'enquiry', subject_id: 'ENQ-MYS-1', title: 'Customer wants a factory visit', details: 'Needs a State Head call to confirm the visit date', priority: 'high' }, BH);
  check('5 the Branch Head escalates a Mysuru enquiry to the State Head (a Bengaluru record is refused)', badRec.status === 403 && e1.status === 201 && e1.body.target === 'state_head' && bells(SH, 'escalation_request').length === 1, `${badRec.status} ${e1.status} ${JSON.stringify(e1.body)}`);
  const seEsc = await call('POST', '/escalation-requests', { title: 'x x x x x', details: 'yyyyyyyyyyyy' }, SE_MYS);
  const shList = await get('/escalation-requests?box=incoming', SH);
  const tnList = await get('/escalation-requests?box=incoming', users.shTN);
  // 12 Dec 2026 (owner brief §8): a Sales Engineer may now raise a help / transfer request, but only about their own
  // enquiry and only of those two kinds; a general escalation from a Sales Engineer is still refused (400 / 403).
  check('5b a Sales Engineer cannot raise a general escalation; the Karnataka State Head sees it, the Tamil Nadu one does not', [400, 403].includes(seEsc.status) && shList.body.items.some((x) => x.id === e1.body.id && x.can_respond) && !tnList.body.items.some((x) => x.id === e1.body.id), `${seEsc.status}`);
  const resp = await call('POST', `/escalation-requests/${e1.body.id}/respond`, { status: 'resolved', note: 'Visit confirmed for Friday' }, SH);
  check('5c the State Head resolves it and the Branch Head is told', resp.status === 200 && bells(BH, 'escalation_request').some((n) => /resolved/.test(n.title)), String(resp.status));
  const tgt = await call('PUT', '/escalation-requests/settings', { target: 'sales_head' }, SA);
  const e2 = await call('POST', '/escalation-requests', { subject_type: 'team', title: 'Engineer on long leave', details: 'Need a replacement for the Mysuru branch' }, BH);
  check('5d the Super Admin switches the target to the Sales Head; the next escalation goes there', tgt.status === 200 && e2.body.target === 'sales_head' && bells(SHEAD, 'escalation_request').length === 1, `${tgt.status} ${JSON.stringify(e2.body)}`);

  // 6. Super Admin settings
  const s1 = await call('PUT', '/settings/salesman-discount-rule', { branch_head_max_pct: 50 }, BH);
  const s2 = await call('PUT', '/escalation-requests/settings', { target: 'super_admin' }, BH);
  const s3 = await call('POST', '/expenses/policy-rates', { category: 'Travel', per_km_rate: 9, effective_from: day }, BH);
  check('6 the Branch Head cannot change Super Admin settings (discount rule, escalation target, travel rates)', [s1, s2, s3].every((x) => x.status === 403), JSON.stringify([s1.status, s2.status, s3.status]));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
