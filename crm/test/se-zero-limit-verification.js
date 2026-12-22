'use strict';

/**
 * D4 (proposed decision, pending management): a quote at the price-list price needs no approval;
 * ANY price below it needs head approval, so the Sales Engineer self-approval limit is 0% - set in
 * the seeded policy data, not in code. Other seeded levels are unchanged (5/7/10%).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'se-zero-limit', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');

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
const LIST = 500000;
const line = () => [{ item_name: 'ZL Pouch Packer', product_code: 'ZL-PP-1', quantity: 1 }];

async function run() {
  const se = users.rajesh; const bh = users.bhKA; const admin = users.admin;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-ZL-1','Zero Limit Customer','ZL Foods','9876599301','buyer@zlfoods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('ZL-PP-1','ZL Pouch Packer','Packaging Machinery',?,320000,10,18,1,?)`).run(LIST, Date.now());

  // Policy data, not code.
  const seRow = db.prepare("SELECT * FROM discount_approval_policies WHERE role_tier = 'sales_engineer' AND user_id IS NULL AND status = 'active'").get();
  const seUser = db.prepare('SELECT * FROM users WHERE id = ?').get(se);
  const eff = getEffectiveDiscountPolicy(seUser, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' });
  check('the seeded Sales Engineer policy row is 0% and labelled as a proposed decision pending management',
    seRow && seRow.max_discount_pct === 0 && /pending management/i.test(seRow.policy_name || '') && eff.max_discount_pct === 0 && seUser.max_discount_pct === null,
    `row=${seRow && seRow.max_discount_pct} name="${seRow && seRow.policy_name}" effective=${eff.max_discount_pct} user_override=${seUser.max_discount_pct}`);
  const others = db.prepare("SELECT role_tier, max_discount_pct, min_margin_pct, high_value_threshold, policy_name FROM discount_approval_policies WHERE user_id IS NULL AND role_tier IN ('branch_head','state_head','sales_head') ORDER BY max_discount_pct").all();
  check('other seeded levels unchanged (Branch Head 5, State Head 7, Sales Head 10, 15% margin, Rs 25 lakh) and labelled provisional',
    JSON.stringify(others.map((o) => [o.role_tier, o.max_discount_pct])) === JSON.stringify([['branch_head', 5], ['state_head', 7], ['sales_head', 10]])
      && others.every((o) => o.min_margin_pct === 15 && o.high_value_threshold === 2500000 && /provisional, pending management/.test(o.policy_name || '')),
    JSON.stringify(others));

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const create = (extra) => json('POST', '/api/quotations', { lead_id: 'ENQ-ZL-1', item: 'ZL Pouch Packer', items: line(), ...extra }, se);

  const atList = await create({});
  check('a quote at the price-list price needs no approval', atList.status === 201 && atList.body.discount_pct === 0 && atList.body.approval_status === 'not_required', `status=${atList.status} approval=${atList.body?.approval_status}`);
  const tiny = await create({ expected_price: 499500, expected_price_reason: 'Rounding off' });
  // Owner (3 Nov 2026): a customer's price is decided by the Super Admin (it went to the Branch Head before).
  check('any customer price below list (0.1%) needs approval, by the Super Admin', tiny.status === 201 && tiny.body.discount_pct === 0.1 && tiny.body.approval_status === 'pending' && tiny.body.required_approver_tier === 'super_admin', `disc=${tiny.body?.discount_pct} tier=${tiny.body?.required_approver_tier}`);
  const two = await create({ discount_pct: 2, discount_reason: 'Repeat customer' });
  check('a 2% discount (previously self-approved at 3%) now routes to the Branch Head', two.status === 201 && two.body.approval_status === 'pending' && two.body.required_approver_tier === 'branch_head', `tier=${two.body?.required_approver_tier}`);
  const six = await create({ discount_pct: 6, discount_reason: 'Competitor price' });
  check('a 6% request goes to the State Head (seeded band, unchanged)', six.status === 201 && six.body.approval_status === 'pending' && six.body.required_approver_tier === 'state_head', `tier=${six.body?.required_approver_tier}`);

  // Self-approval refused: the Branch Head's own 6% request is pending (above its 5%) and it cannot approve it.
  const own = await json('POST', '/api/quotations', { lead_id: 'ENQ-ZL-1', item: 'ZL Pouch Packer', items: line(), discount_pct: 6, discount_reason: 'BH own' }, bh);
  const self = await json('POST', `/api/quotations/${own.body && own.body.id}/discount-decision`, { action: 'approved', reason: 'self' }, bh);
  check('self-approval stays refused (403)', own.status === 201 && own.body.approval_status === 'pending' && self.status === 403, `create=${own.status}/${own.body?.approval_status} self=${self.status}`);

  // Branch Head approves the 2% request; no margin or cost reaches the Sales Engineer or the customer.
  const approved = await json('POST', `/api/quotations/${two.body.id}/discount-decision`, { action: 'approved', reason: 'OK' }, bh);
  const seView = await json('GET', `/api/quotations/${two.body.id}`, null, se);
  const seList = await json('GET', '/api/quotations', null, se);
  const seText = JSON.stringify([seView.body, seList.body, atList.body, tiny.body, two.body]);
  check('the Sales Engineer sees no margin or cost (create responses, quotation, list)', approved.status === 200 && seView.status === 200 && !/"margin_pct"|"unit_cost"|"purchase_cost"|320000/.test(seText), `approve=${approved.status}`);
  const adminView = await json('GET', `/api/quotations/${two.body.id}`, null, admin);
  check('Super Admin still sees the margin (visibility rule unchanged)', typeof adminView.body?.margin_pct === 'number', `margin=${adminView.body?.margin_pct}`);
  const share = await json('POST', `/api/quotations/${two.body.id}/share-link`, {}, se);
  const portal = await fetch(`${server.baseUrl}/q/${share.body && share.body.token}`);
  const html = (await portal.text()).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/style="[^"]*"/gi, '');
  check('the customer portal page shows no margin or cost', portal.status === 200 && !/margin|purchase[_ ]cost|unit_cost/i.test(html) && !/320000|320,000|3,20,000/.test(html), `portal=${portal.status}`);
  const pdf = await fetch(`${server.baseUrl}/q/${share.body && share.body.token}/pdf`);
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  const pdfLatin = pdfBuf.toString('latin1');
  check('the customer PDF renders and its uncompressed text contains no margin or cost',
    pdf.status === 200 && pdfLatin.startsWith('%PDF') && !/margin|purchase cost|320000|3,20,000/i.test(pdfLatin),
    `status=${pdf.status} bytes=${pdfBuf.length} (content streams may be compressed; see report)`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
