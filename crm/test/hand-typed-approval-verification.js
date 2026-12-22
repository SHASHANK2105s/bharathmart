'use strict';

/**
 * D-B (decided by project management; reversible): a quotation containing an item that is NOT on the
 * price list (typed in by hand, or only in the machines table) needs approval at any price, routed to
 * the Branch Head and up by the existing levels. Price-list items at list price still need none.
 * Existing quotations are not changed.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'hand-typed-approval', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const SE = users.rajesh; const BH = users.bhKA; const SA = users.admin;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-HT-1','HT Buyer','HT Foods','9876599951','ht@foods.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('HT-PL-1','HT Listed Packer','Packaging Machinery',500000,300000,10,18,1,?)`).run(Date.now());
  // A machines-catalogue row that is NOT on the price list (same columns sprint2-workflows uses).
  let machinesCatalogue = false;
  try { db.prepare(`INSERT INTO machines (id, serial_number, model_name, status, created_at, updated_at, code, name, category, base_price, min_selling_price, tax_rate, is_active) VALUES ('MACH-HT-1','SN-HT-1','HT Machine Only','active',?,?,'HT-MC-1','HT Machine Only','Packaging Machinery',400000,0,18,1)`).run(Date.now(), Date.now()); machinesCatalogue = true; } catch (e) { console.log(`[info] machines insert failed: ${e.message}`); }
  // An existing quotation (before this rule) with a hand-typed item and no approval.
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_by, approval_status, version_number, created_at, updated_at) VALUES ('QT-LEGACY-1','ENQ-HT-1','Old typed item','100000','draft',?,'not_required',1,?,?)`).run(SE, Date.now(), Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Hand-typed at any price -> approval, Branch Head first.
  for (const amount of [1000, 500000, 900000]) {
    const r = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: `Typed machine ${amount}`, amount }, SE);
    const log = db.prepare("SELECT discount_reason, remarks FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY id LIMIT 1").get(r.body.id);
    check(`hand-typed item at ₹${amount.toLocaleString('en-IN')}: approval required, routed to the Branch Head, reason says it is not on the price list`,
      r.status === 201 && r.body.approval_status === 'pending' && r.body.required_approver_tier === 'branch_head' && /not on the price list/i.test((log && (log.discount_reason + ' ' + log.remarks)) || ''),
      `${r.status} ${r.body.approval_status} ${r.body.required_approver_tier} ${log && log.discount_reason}`);
  }
  const typed = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'Typed machine to send', amount: 250000 }, SE);
  const sendBefore = await json('POST', `/api/quotations/${typed.body.id}/send`, { channel: 'Email' }, SE);
  check('a pending hand-typed quote cannot be sent before approval (409)', sendBefore.status === 409, `${sendBefore.status}`);
  const ok = await json('POST', `/api/quotations/${typed.body.id}/discount-decision`, { action: 'approved', reason: 'Price checked' }, BH);
  const sendAfter = await json('POST', `/api/quotations/${typed.body.id}/send`, { channel: 'Email' }, SE);
  check('after the Branch Head approves, it can be sent', ok.status === 200 && sendAfter.status === 201, `${ok.status} ${sendAfter.status}`);
  const detail = await json('GET', `/api/quotations/${typed.body.id}`, null, SE);
  check('the standard-deal check still says not standard for a hand-typed item', detail.body.standard_deal && detail.body.standard_deal.standard === false && /not picked from the price list|No price lines/.test(detail.body.standard_deal.reasons.join(' ')), JSON.stringify(detail.body.standard_deal && detail.body.standard_deal.reasons));

  // Price-list items at list price still need no approval (by code, and by exact name).
  const byCode = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'HT Listed Packer', items: [{ item_name: 'HT Listed Packer', product_code: 'HT-PL-1', quantity: 1 }] }, SE);
  const byName = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'HT Listed Packer', amount: 123 }, SE);
  check('a price-list item at list price needs no approval (picked by code)', byCode.status === 201 && byCode.body.approval_status === 'not_required', `${byCode.body.approval_status}`);
  check('an item that matches a price-list name is priced from the price list and needs no approval', byName.status === 201 && byName.body.approval_status === 'not_required' && Number(byName.body.base_selling_price) === 500000, `${byName.body.approval_status} base=${byName.body.base_selling_price}`);
  const mixed = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'Mixed', items: [{ item_name: 'HT Listed Packer', product_code: 'HT-PL-1', quantity: 1 }, { item_name: 'Typed spare kit', unit_price: 15000, quantity: 1 }] }, SE);
  check('one hand-typed line in a multi-line quote is enough to need approval', mixed.status === 201 && mixed.body.approval_status === 'pending' && mixed.body.required_approver_tier === 'branch_head', `${mixed.body.approval_status}`);
  const mc = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'HT Machine Only', items: [{ machine_id: 'MACH-HT-1', item_name: 'HT Machine Only', quantity: 1, unit_price: 400000 }] }, SE);
  check('an item only in the machines table (not the price list) counts as hand-typed', machinesCatalogue && mc.status === 201 && mc.body.approval_status === 'pending', `${mc.body.approval_status} machinesCatalogue=${machinesCatalogue}`);

  // Revisions: a changed hand-typed price needs fresh approval; an unchanged one does not.
  const revChanged = await json('PUT', `/api/quotations/${typed.body.id}`, { item: 'Typed machine to send', amount: 260000, base_selling_price: 260000 }, SE);
  check('revising an approved hand-typed quote with a new price needs approval again', revChanged.status === 200 && revChanged.body.approval_status === 'pending', `${revChanged.status} ${revChanged.body && revChanged.body.approval_status}`);
  const revSame = await json('PUT', `/api/quotations/${byCode.body.id}`, { notes: 'No price change' }, SE);
  check('revising a price-list quote without changing prices keeps it not requiring approval', revSame.status === 200 && revSame.body.approval_status === 'not_required', `${revSame.status} ${revSame.body && revSame.body.approval_status}`);

  // Super Admin is exempt (as for the margin and floor rules); existing quotes are untouched.
  const sa = await json('POST', '/api/quotations', { lead_id: 'ENQ-HT-1', item: 'Typed by admin', amount: 300000 }, SA);
  check('a Super Admin\'s hand-typed quote needs no approval (final authority)', sa.status === 201 && sa.body.approval_status === 'not_required', `${sa.body.approval_status}`);
  const legacy = db.prepare("SELECT approval_status, status FROM quotations WHERE id = 'QT-LEGACY-1'").get();
  check('an existing hand-typed quotation is not changed (still not_required, still draft)', legacy.approval_status === 'not_required' && legacy.status === 'draft', JSON.stringify(legacy));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
