'use strict';

/**
 * FT-2 step 2: approved payment-terms templates (Super Admin setting, none seeded) and
 * createPlanFromTemplate (builds order_payment_plan through the existing savePlan; idempotent).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'payment-terms-templates', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const put = (templates, uid) => json('PUT', '/api/settings/payment-terms-templates', { templates }, uid);

async function run() {
  const se = users.rajesh; const admin = users.admin; const bh = users.bhKA; const crm = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at)
    VALUES ('PTT CRM Admin','ptt-crm@example.invalid','x','staff','crm_admin','all_india',1,0,?)`).run(Date.now()).lastInsertRowid);
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-PTT-1','Terms Buyer','PTT Foods','9876599951','ptt@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('PTT-MACHINE', 'PTT Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const empty = await json('GET', '/api/settings/payment-terms-templates', null, se);
  check('none seeded: the list is empty, and every signed-in user can read it', empty.status === 200 && Array.isArray(empty.body.templates) && empty.body.templates.length === 0, JSON.stringify(empty.body));

  const valid = [{ name: 'Fixture 40-50-10', instalments: [
    { label: 'Advance', pct: 40, milestone: 'order_confirmed' }, { label: 'Before dispatch', pct: 50, milestone: 'dispatch' }, { label: 'On installation', pct: 10, milestone: 'installation' }] }];
  const seTry = await put(valid, se); const bhTry = await put(valid, bh); const crmTry = await put(valid, crm);
  check('only Super Admin may edit (Sales Engineer, Branch Head and CRM Admin get 403)', seTry.status === 403 && bhTry.status === 403 && crmTry.status === 403, `se=${seTry.status} bh=${bhTry.status} crm=${crmTry.status}`);
  const bad90 = await put([{ name: 'Bad', instalments: [{ label: 'A', pct: 40, milestone: 'dispatch' }, { label: 'B', pct: 50, milestone: 'dispatch' }] }], admin);
  const bad110 = await put([{ name: 'Bad', instalments: [{ label: 'A', pct: 60, milestone: 'dispatch' }, { label: 'B', pct: 50, milestone: 'dispatch' }] }], admin);
  const noMs = await put([{ name: 'Bad', instalments: [{ label: 'A', pct: 100 }] }], admin);
  const dupName = await put([valid[0], { ...valid[0] }], admin);
  const zero = await put([{ name: 'Bad', instalments: [{ label: 'A', pct: 0, milestone: 'dispatch' }, { label: 'B', pct: 100, milestone: 'dispatch' }] }], admin);
  check('validation: totals of 90% and 110%, a missing due milestone, a duplicate name and a 0% instalment are refused (400)',
    [bad90, bad110, noMs, dupName, zero].every((r) => r.status === 400) && /must total exactly 100/.test(bad90.body.error), `${[bad90, bad110, noMs, dupName, zero].map((r) => r.status).join(',')} ${bad90.body?.error}`);
  const nothingStored = await json('GET', '/api/settings/payment-terms-templates', null, admin);
  check('refused saves store nothing', nothingStored.body.templates.length === 0, '');

  const ok = await put(valid, admin);
  const t = ok.body.templates && ok.body.templates[0];
  check('Super Admin saves a valid template; the server assigns its id', ok.status === 200 && t && /^PT-\d+$/.test(t.id) && t.instalments.length === 3, JSON.stringify(ok.body));
  const auditN = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'settings_changed' AND entity_id = 'payment_terms_templates'").get().n;
  check('the change is audited (settings_changed, before/after)', auditN === 1, `rows=${auditN}`);
  const renamed = await put([{ ...t, name: 'Fixture 40-50-10 (renamed)' }], admin);
  check('editing keeps the template id', renamed.status === 200 && renamed.body.templates[0].id === t.id && renamed.body.templates[0].name === 'Fixture 40-50-10 (renamed)', JSON.stringify(renamed.body.templates[0]));

  // Plan from template on a real order (amount-only 5,00,000 -> payable 5,90,000)
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-PTT-1', item: 'PTT Machine', amount: 500000 }, se);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const oid = (await json('POST', `/api/quotations/${q.body.id}/win`, {}, se)).body.order_id;
  // 13 Dec 2026 (SE corrections D1, rule changed): the only template that fits is applied by the CRM when the order is made
  // (services/payment-plan-auto.js); createPlanFromTemplate stays idempotent on top of it.
  const { createPlanFromTemplate } = require('../services/collections');
  const seUser = db.prepare('SELECT * FROM users WHERE id = ?').get(se);
  const plan = db.prepare('SELECT label, amount, pct, due_type, milestone FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(oid);
  const autoAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_auto' AND entity_id = ? AND details LIKE ?").get(oid, `%${t.id}%`).n;
  check('plan from template: 40 / 50 / 10 % of 5,90,000 = 2,36,000 / 2,95,000 / 59,000, due on the template milestones (applied automatically, audited)',
    autoAudit === 1 && JSON.stringify(plan.map((p) => [p.label, p.amount, p.milestone])) === JSON.stringify([['Advance', 236000, 'order_confirmed'], ['Before dispatch', 295000, 'dispatch'], ['On installation', 59000, 'installation']]),
    `auto=${autoAudit} ${JSON.stringify(plan)}`);
  const second = createPlanFromTemplate(oid, t.id, seUser);
  const planAgain = db.prepare('SELECT COUNT(*) n FROM order_payment_plan WHERE order_id = ?').get(oid).n;
  const createdAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_created' AND entity_id = ?").get(oid).n;
  check('idempotent: a further call leaves the plan untouched (still 3 rows, one creation audit)', second.status === 200 && second.body.created === false && planAgain === 3 && createdAudit === 1, `status=${second.status} rows=${planAgain} created=${createdAudit}`);
  // An order with no plan yet (made directly, no quotation) gets the plan from the template on request.
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-PTT-2', 'ENQ-PTT-1', 'PTT Machine', '590000', 'Order Received', ?, 590000)`).run(Date.now());
  const first = createPlanFromTemplate('ORD-PTT-2', t.id, seUser);
  const fromTplAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_from_template' AND entity_id = 'ORD-PTT-2'").get().n;
  check('createPlanFromTemplate on an order without a plan creates it (201) and audits it once', first.status === 201 && first.body.created === true && fromTplAudit === 1, `status=${first.status} audit=${fromTplAudit}`);
  const missing = createPlanFromTemplate(oid, 'PT-999', seUser);
  const noOrder = createPlanFromTemplate('ORD-NOPE', t.id, seUser);
  check('unknown template or order is refused (404)', missing.status === 404 && noOrder.status === 404, `${missing.status} ${noOrder.status}`);
  const removed = await put([], admin);
  check('Super Admin can remove all templates (back to none)', removed.status === 200 && removed.body.templates.length === 0, '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
