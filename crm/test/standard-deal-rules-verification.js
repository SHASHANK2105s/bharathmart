'use strict';

/**
 * FT-2 step 1: isStandardDeal - each of the four rules passes and fails independently.
 * (1) every line linked to an active Price Master item (by a code the request supplied),
 * (2) at the CURRENT list price, no discount, no expected price below list,
 * (3) standard specification declared by the quote owner (audited),
 * (4) an approved payment-terms template selected.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'standard-deal-rules', isolate: true });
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

async function run() {
  const se = users.rajesh; const bh = users.bhKA; const admin = users.admin; const otherSe = users.seKA;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-SD-1','Standard Buyer','SD Foods','9876599901','sd@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  const pl = db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('SD-PP-1','SD Pouch Packer','Packaging Machinery',500000,300000,10,18,1,?)`).run(Date.now());
  const plId = Number(pl.lastInsertRowid);
  db.prepare("INSERT INTO machines (id, model_name, code, name, base_price, is_active, status, created_at, updated_at) VALUES ('MCH-SD-ONLY','Machine Only Sealer','MCH-SD-ONLY','Machine Only Sealer',400000,1,'active',?,?)").run(Date.now(), Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // A template (test fixture data, created through the Super Admin API).
  const tpl = await json('PUT', '/api/settings/payment-terms-templates', { templates: [{ name: 'Fixture terms', instalments: [
    { label: 'Advance', pct: 30, milestone: 'order_confirmed' }, { label: 'Balance', pct: 70, milestone: 'dispatch' }] }] }, admin);
  const tplId = tpl.body.templates[0].id;
  const line = (extra = {}) => [{ item_name: 'SD Pouch Packer', product_code: 'SD-PP-1', quantity: 1, ...extra }];
  const make = async (body) => json('POST', '/api/quotations', { lead_id: 'ENQ-SD-1', item: 'SD Pouch Packer', ...body }, se);
  const detail = async (id) => (await json('GET', `/api/quotations/${id}`, null, se)).body.standard_deal;

  // All four pass
  const std = await make({ items: line(), declared_standard_spec: true, payment_terms_template_id: tplId });
  const sd = await detail(std.body.id);
  const rows = db.prepare('SELECT price_list_item_id, unit_price FROM quotation_items WHERE quotation_id = ?').all(std.body.id);
  check('price-list line by product code: linked to the price-list item, all four checks pass -> standard',
    std.status === 201 && rows[0].price_list_item_id === plId && sd.standard === true && Object.values(sd.checks).every(Boolean) && sd.reasons.length === 0,
    `status=${std.status} link=${rows[0] && rows[0].price_list_item_id} sd=${JSON.stringify(sd)}`);
  const list = await json('GET', '/api/quotations', null, se);
  check('the quotations list carries the same result', list.body.find((q) => q.id === std.body.id)?.standard_deal?.standard === true, '');

  // Rule 1 alone fails: hand-typed name equal to the price-list name (no code supplied)
  const typed = await make({ items: [{ item_name: 'SD Pouch Packer', quantity: 1, unit_price: 500000 }], declared_standard_spec: true, payment_terms_template_id: tplId });
  const sdTyped = await detail(typed.body.id);
  check('a hand-typed name equal to a price-list name is NOT from the Price Master (no link stored)',
    sdTyped.standard === false && sdTyped.checks.fromPriceMaster === false && sdTyped.checks.standardSpec && sdTyped.checks.standardTerms && db.prepare('SELECT price_list_item_id FROM quotation_items WHERE quotation_id = ?').get(typed.body.id).price_list_item_id === null,
    JSON.stringify(sdTyped));
  const mach = await make({ items: [{ item_name: 'Machine Only Sealer', machine_id: 'MCH-SD-ONLY', quantity: 1 }], declared_standard_spec: true, payment_terms_template_id: tplId });
  const sdMach = await detail(mach.body.id);
  check('a line priced only from the machines table is NOT standard', mach.status === 201 && sdMach.standard === false && sdMach.checks.fromPriceMaster === false, `status=${mach.status} ${JSON.stringify(sdMach.checks)} ${mach.body?.error || ''}`);

  // Rule 2 alone fails: discount; expected price below list
  const disc = await make({ items: line(), discount_pct: 2, discount_reason: 'Repeat customer', declared_standard_spec: true, payment_terms_template_id: tplId });
  const sdDisc = await detail(disc.body.id);
  check('a discount fails only the list-price rule', sdDisc.standard === false && sdDisc.checks.atListPrice === false && sdDisc.checks.fromPriceMaster && sdDisc.checks.standardSpec && sdDisc.checks.standardTerms, JSON.stringify(sdDisc));
  const exp = await make({ items: line(), expected_price: 480000, expected_price_reason: 'Budget', declared_standard_spec: true, payment_terms_template_id: tplId });
  const sdExp = await detail(exp.body.id);
  check('an expected price below list is NOT standard', sdExp.standard === false && sdExp.checks.atListPrice === false && sdExp.reasons.some((r) => /expected price/.test(r) || /discount/.test(r)), JSON.stringify(sdExp));

  // Rule 3 alone fails; rule 4 alone fails
  const noSpec = await make({ items: line(), payment_terms_template_id: tplId });
  const sdNoSpec = await detail(noSpec.body.id);
  check('without the declared standard specification only rule 3 fails', sdNoSpec.standard === false && sdNoSpec.checks.standardSpec === false && sdNoSpec.checks.fromPriceMaster && sdNoSpec.checks.atListPrice && sdNoSpec.checks.standardTerms, JSON.stringify(sdNoSpec.checks));
  const noTerms = await make({ items: line(), declared_standard_spec: true });
  const sdNoTerms = await detail(noTerms.body.id);
  check('without an approved payment-terms template only rule 4 fails', sdNoTerms.standard === false && sdNoTerms.checks.standardTerms === false && sdNoTerms.checks.fromPriceMaster && sdNoTerms.checks.atListPrice && sdNoTerms.checks.standardSpec, JSON.stringify(sdNoTerms.checks));
  const badTpl = await json('PATCH', `/api/quotations/${noTerms.body.id}/standard-terms`, { payment_terms_template_id: 'PT-999' }, se);
  check('an unknown template id is refused (400)', badTpl.status === 400, `status=${badTpl.status}`);

  // Owner-only + audit
  const bhSet = await json('PATCH', `/api/quotations/${noSpec.body.id}/standard-terms`, { declared_standard_spec: true }, bh);
  const otherSet = await json('PATCH', `/api/quotations/${noSpec.body.id}/standard-terms`, { declared_standard_spec: true }, otherSe);
  const ownerSet = await json('PATCH', `/api/quotations/${noSpec.body.id}/standard-terms`, { declared_standard_spec: true }, se);
  const auditN = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'quotation_standard_terms_set' AND entity_id = ?").get(noSpec.body.id).n;
  check('only the quote owner can declare it (Branch Head 403, other engineer 403); the owner can, and it is audited',
    bhSet.status === 403 && otherSet.status === 403 && ownerSet.status === 200 && ownerSet.body.standard_deal.standard === true && auditN === 2,
    `bh=${bhSet.status} other=${otherSet.status} owner=${ownerSet.status} audit=${auditN}`);

  // Price list changes after the quote -> no longer standard
  const up = await json('PUT', `/api/settings/price-list/${plId}`, { base_selling_price: 520000 }, admin);
  const sdAfter = await detail(std.body.id);
  check('a price-list change after the quote makes it non-standard (current list price differs)', up.status === 200 && sdAfter.standard === false && sdAfter.checks.atListPrice === false && /current list price/.test(sdAfter.reasons.join(' ')), `put=${up.status} ${JSON.stringify(sdAfter)}`);
  await json('PUT', `/api/settings/price-list/${plId}`, { base_selling_price: 500000 }, admin);
  const sdBack = await detail(std.body.id);
  check('back at the list price it is standard again (the check is live, nothing stored)', sdBack.standard === true, JSON.stringify(sdBack.checks));
  db.prepare('UPDATE product_price_list SET is_active = 0 WHERE id = ?').run(plId);
  const sdInactive = await detail(std.body.id);
  check('a deactivated price-list item is not from the Price Master', sdInactive.standard === false && sdInactive.checks.fromPriceMaster === false, JSON.stringify(sdInactive.checks));
  db.prepare('UPDATE product_price_list SET is_active = 1 WHERE id = ?').run(plId);

  // Revision without new lines keeps the link
  const rev = await json('PUT', `/api/quotations/${std.body.id}`, { valid_till: '2099-12-31', change_reason: 'Validity extended' }, se);
  const sdRev = await detail(std.body.id);
  check('editing a standard quote without changing lines keeps it standard', rev.status === 200 && sdRev.standard === true, `status=${rev.status} ${JSON.stringify(sdRev.checks)}`);

  // Legacy rows (no link) stay non-standard
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, created_by, created_at, version_number) VALUES ('QT-SD-LEGACY','ENQ-SD-1','SD Pouch Packer','500000','draft','not_required',?,?,1)").run(se, Date.now());
  db.prepare("INSERT INTO quotation_items (quotation_id, line_number, product_code, item_name, quantity, unit_price, gross_amount, net_amount, created_at) VALUES ('QT-SD-LEGACY',1,'SD-PP-1','SD Pouch Packer',1,500000,500000,500000,?)").run(Date.now());
  const sdLegacy = await detail('QT-SD-LEGACY');
  check('an existing line without price_list_item_id (NULL) is not standard', sdLegacy.standard === false && sdLegacy.checks.fromPriceMaster === false, JSON.stringify(sdLegacy.checks));

  // No margin or cost in what the engineer receives
  const seText = JSON.stringify([await json('GET', `/api/quotations/${std.body.id}`, null, se), list.body]);
  check('the standard-deal result shows no margin or cost to the Sales Engineer', !/"margin_pct"|"unit_cost"|"purchase_cost"|300000/.test(seText), '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
