'use strict';

/**
 * Request & escalation routing found in the 20 Nov 2026 Sales Engineer / Super Admin audit (isolated DB / server):
 *   1. A quotation sent back for clarification tells the salesman the approver's QUESTION (it said "waiting for approval").
 *   2. An approved or rejected expense claim is notified to the person who claimed it (it reached nobody).
 *   3. Only the Super Admin TIER gives final approvals: a non-Super-Admin record with role 'admin' (an old HR Admin
 *      login) cannot approve an expense and is not on the final-approver list.
 *   4. The overdue-payment escalation goes to Accounts and the Super Admin, not to that HR Admin login.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'request-routing-audit', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const DAY = 86400000;

async function run() {
  const SA = users.admin; const SE = users.rajesh; const now = Date.now();
  // An old record like the dev DB's "HR Admin": tier hr_admin but role 'admin' (impossible through the user screens).
  const HR = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, is_active, must_change_password, created_at)
    VALUES ('Legacy HR Admin', 'legacy.hr@technopac.test', 'x', 'admin', 'hr_admin', 'all_india', 'Kerala', 1, 0, ?)`).run(now).lastInsertRowid;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at)
    VALUES ('ENQ-RA-1','RA Buyer','RA Foods','9100000201','Karnataka','Mysuru','Karnataka','Website','Pouch Packer','contacted',?,?,?)`).run(SE, now - 40 * DAY, now - 40 * DAY);
  db.prepare("INSERT INTO product_price_list (product_code, product_name, category, transaction_type, base_selling_price, purchase_cost, min_margin_pct, gst_pct, hsn_sac, unit, is_active, created_at) VALUES ('RA-PP-1','RA Pouch Packer','Pouch Packaging','machine_quotation',1000000,700000,15,18,'8422','Nos',1,?)").run(now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, payment_status) VALUES ('ORD-RA-1','ENQ-RA-1','RA Pouch Packer','1000000',1180000,'Order Received',?,'pending')").run(now - 40 * DAY);
  // The company setting in use: the Super Admin is the only final approver (central approval policy).
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '"super_admin"', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. Clarification carries the question
  const q = await api('POST', '/quotations', { lead_id: 'ENQ-RA-1', items: [{ product_code: 'RA-PP-1', item_name: 'RA Pouch Packer', quantity: 1 }], expected_price: '700000', discount_reason: 'Customer has a lower competitor quote' }, SE);
  const qid = q.body && q.body.id;
  check('setup: a 30% lower asked price goes to approval', q.status === 201 && q.body.approval_status === 'pending', `${q.status} ${q.body && q.body.approval_status}`);
  const back = await api('PATCH', `/quotations/${qid}/approval`, { action: 'clarification_requested', reason: 'Attach the competitor quote copy' }, SA);
  const n1 = db.prepare("SELECT title, message FROM notifications WHERE type = 'quotation_event' AND user_id = ? AND entity_id LIKE ?").all(SE, `${qid}:clarification_requested:%`);
  check('1 the salesman is told the approver\'s question, not "waiting for approval"', back.status === 200 && n1.length === 1 && /Attach the competitor quote copy/.test(n1[0].message) && /sent back/.test(n1[0].title) && !/waiting for approval/.test(n1[0].message), JSON.stringify(n1));

  // 2. Expense decision reaches the claimant
  const ex = await api('POST', '/expenses', { visit_date: new Date().toISOString().slice(0, 10), category: 'Travel', amount: 640, notes: 'Bus to RA Foods', lead_id: 'ENQ-RA-1' }, SE);
  const exId = ex.body && ex.body.id;
  // 3a. the legacy role-admin HR login may not decide it
  const hrTry = await api('PATCH', `/expenses/${exId}/status`, { status: 'approved' }, HR);
  check('3 a role-admin login that is not a Super Admin cannot approve an expense (403)', hrTry.status === 403 && db.prepare('SELECT status FROM field_expenses WHERE id = ?').get(exId).status === 'pending', `${hrTry.status} ${JSON.stringify(hrTry.body).slice(0, 120)}`);
  const ok = await api('PATCH', `/expenses/${exId}/status`, { status: 'approved', notes: 'Fine, within the policy' }, SA);
  const n2 = db.prepare("SELECT title, message FROM notifications WHERE type = 'expense_decision' AND user_id = ?").all(SE);
  check('2 the claimant is told the expense was approved, with the approver\'s note', ok.status === 200 && n2.length === 1 && /approved/.test(n2[0].title) && /Fine, within the policy/.test(n2[0].message) && /640/.test(n2[0].message), JSON.stringify(n2));
  const policy = require('../services/approval-policy');
  check('3 the final-approver check is the Super Admin tier only', policy.isFinalApprover({ tier: 'super_admin', role: 'admin' }) && !policy.isFinalApprover({ tier: 'hr_admin', role: 'admin' }));

  // 4. Payment escalation recipients
  require('../routes/notifications').runReminderSweep();
  const ids = db.prepare("SELECT DISTINCT user_id FROM notifications WHERE type = 'payment_escalation' AND entity_id LIKE 'ORD-RA-1:%'").all().map((r) => Number(r.user_id));
  check('4 the overdue-payment escalation reaches the Super Admin and not the HR Admin login', ids.includes(Number(SA)) && !ids.includes(Number(HR)), JSON.stringify(ids));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
