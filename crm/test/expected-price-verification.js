'use strict';

/**
 * D4 B2: the Sales Engineer records the customer's expected price (before GST) and a reason. The
 * discount % = (list - expected) / list, rounded to 2 decimals, and goes through the EXISTING
 * approval routing unchanged (seeded bands; no level, limit or margin visibility changed here).
 * The Sales Engineer and the customer never see margin or cost.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'expected-price', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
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
const LIST = 500000;
const line = () => [{ item_name: 'EP Pouch Packer', product_code: 'EP-PP-1', quantity: 1 }];

async function run() {
  const se = users.rajesh; const bh = users.bhKA; const admin = users.admin;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-EXP-1','Expected Price Customer','EP Foods','9876570001','buyer@epfoods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // Test catalogue item with a confidential cost, so margin exists and can be proven hidden.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('EP-PP-1','EP Pouch Packer','Packaging Machinery',?,300000,10,18,1,?)`).run(LIST, Date.now());
  // P13 fixture adaptation: the seeded Sales Engineer policy is now 0% (D4). The 3% case below checks
  // "within the engineer's own limit", so this engineer gets that limit as an explicit per-user
  // override (previously the seed). The 0% rule itself is covered by se-zero-limit-verification.js.
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id = ?').run(se);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const create =(expected, extra = {}) => json('POST', '/api/quotations', { lead_id: 'ENQ-EXP-1', item: 'EP Pouch Packer', items: line(), expected_price: expected, expected_price_reason: 'Customer budget', ...extra }, se);

  const atList = await create(LIST);
  check('expected price at the list price: 0% discount, no approval needed',
    atList.status === 201 && atList.body.discount_pct === 0 && atList.body.approval_status === 'not_required' && atList.body.expected_price === LIST && atList.body.list_amount === LIST,
    `status=${atList.status} disc=${atList.body?.discount_pct} approval=${atList.body?.approval_status} ${atList.body?.error || ''}`);

  // Below list: the derived %, and (owner, 3 Nov 2026) every customer price goes to the Super Admin, even inside the
  // engineer's own 3%. Before, it followed the seeded bands (engineer 3%, Branch Head 5%, State Head 7%, Sales Head 10%).
  const cases = [
    [485000, 3, 'pending', 'super_admin'],
    [480000, 4, 'pending', 'super_admin'],
    [470000, 6, 'pending', 'super_admin'],
    [455000, 9, 'pending', 'super_admin'],
    [440000, 12, 'pending', 'super_admin'],
  ];
  const ids = {};
  for (const [expected, pct, status, tier] of cases) {
    const r = await create(expected);
    ids[pct] = r.body && r.body.id;
    const stored = r.body && db.prepare('SELECT expected_price, expected_price_reason, discount_pct, net_amount FROM quotations WHERE id = ?').get(r.body.id);
    check(`expected ${expected} -> ${pct}% -> ${tier} (customer price: Super Admin)`,
      r.status === 201 && r.body.discount_pct === pct && r.body.approval_status === status && (r.body.required_approver_tier || null) === tier
        && stored.expected_price === expected && stored.expected_price_reason === 'Customer budget' && stored.net_amount === expected,
      `status=${r.status} disc=${r.body?.discount_pct} approval=${r.body?.approval_status} tier=${r.body?.required_approver_tier} net=${stored && stored.net_amount} ${r.body?.error || ''}`);
  }
  const odd = await create(487654.32);
  check('rounding: (500000 - 487654.32) / 500000 = 2.47% (2 decimals, as the engine rounds)', odd.status === 201 && odd.body.discount_pct === 2.47, `disc=${odd.body?.discount_pct}`);

  // Invalid input refused, nothing created.
  const before = db.prepare('SELECT COUNT(*) n FROM quotations').get().n;
  const bad = [];
  for (const [label, v, extra] of [['negative', -100], ['zero', 0], ['above list', 500001], ['non-numeric', 'abc'], ['3 decimals', '480000.123'], ['with discount_pct', 480000, { discount_pct: 2 }]]) {
    const r = await create(v, extra || {});
    bad.push(`${label}=${r.status}`);
    if (r.status !== 400) bad.push(`(unexpected ${JSON.stringify(r.body)})`);
  }
  const after = db.prepare('SELECT COUNT(*) n FROM quotations').get().n;
  check('negative, zero, above list, non-numeric, 3 decimals, and combined with discount_pct are all refused (400); nothing created',
    bad.every((x) => x.endsWith('=400')) && after === before, `${bad.join(' ')} created=${after - before}`);
  const noReason = await json('POST', '/api/quotations', { lead_id: 'ENQ-EXP-1', item: 'EP Pouch Packer', items: line(), expected_price: 480000 }, se);
  check('below list without a reason is refused by the existing reason rule (400)', noReason.status === 400 && noReason.body.code === 'DISCOUNT_REASON_REQUIRED', `status=${noReason.status} code=${noReason.body?.code}`);

  // Margin hidden from the Sales Engineer, visible to Super Admin (unchanged rule).
  const seView = await json('GET', `/api/quotations/${ids[4]}`, null, se);
  const adminView = await json('GET', `/api/quotations/${ids[4]}`, null, admin);
  const seText = JSON.stringify(seView.body || {});
  check('Sales Engineer quotation view has the expected price but no margin or cost',
    seView.status === 200 && seView.body.expected_price === 480000 && !/"margin_pct"|"unit_cost"|"purchase_cost"/.test(seText) && !seText.includes('300000'),
    `status=${seView.status} keys_ok=${!/"margin_pct"|"unit_cost"/.test(seText)}`);
  check('Super Admin sees the margin on the same quotation (existing visibility rule, unchanged)', adminView.status === 200 && typeof adminView.body.margin_pct === 'number', `margin=${adminView.body?.margin_pct}`);
  const seCreateText = JSON.stringify(atList.body);
  check('the create response to the Sales Engineer carries no margin or cost', !/"margin_pct"|"unit_cost"|"purchase_cost"/.test(seCreateText), '');

  // Approve the 4% request and open the customer portal: no margin or cost there either.
  const approve = await json('POST', `/api/quotations/${ids[4]}/discount-decision`, { action: 'approved', reason: 'OK at expected price' }, admin);
  const share = await json('POST', `/api/quotations/${ids[4]}/share-link`, {}, se);
  const portal = share.body && share.body.token ? await fetch(`${server.baseUrl}/q/${share.body.token}`) : null;
  // CSS (style blocks / attributes) legitimately uses the word margin; check everything else.
  const html = (portal ? await portal.text() : '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/style="[^"]*"/gi, '');
  try { require('fs').mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); require('fs').writeFileSync(require('path').join(process.env.TEST_ARTIFACT_DIR, 'portal.html'), html); } catch (_) {}
  check('Super Admin approves; the customer portal shows the quote without margin, cost or the internal expected-price reason',
    approve.status === 200 && portal && portal.status === 200 && !/margin|purchase[_ ]cost|unit_cost/i.test(html) && !html.includes('300000') && !html.includes('300,000') && !html.includes('3,00,000') && !html.includes('Customer budget'),
    `approve=${approve.status} share=${share.status} portal=${portal && portal.status} len=${html.length} hits=${JSON.stringify([/margin/i, /purchase[_ ]cost/i, /unit_cost/i, /300000|300,000|3,00,000/, /Customer budget/].map((re) => { const m = re.exec(html); return m ? html.slice(Math.max(0, m.index - 50), m.index + 30) : null; }).filter(Boolean))}`);

  // Revise a list-price quote with an expected price: new version, existing re-approval routing.
  const revised = await json('PUT', `/api/quotations/${atList.body.id}`, { expected_price: 480000, expected_price_reason: 'Customer counter-offer' }, se);
  const rv = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number').all(atList.body.id);
  check('revise with an expected price (customer called back): version 2 at 4% pending with the Super Admin; version 1 (list price) archived',
    revised.status === 200 && revised.body.version_number === 2 && revised.body.discount_pct === 4 && revised.body.approval_status === 'pending' && revised.body.required_approver_tier === 'super_admin'
      && rv.length === 1 && rv[0].discount_pct === 0 && rv[0].total_amount === LIST * 1.18,
    `status=${revised.status} v=${revised.body?.version_number} disc=${revised.body?.discount_pct} tier=${revised.body?.required_approver_tier} revs=${JSON.stringify(rv.map((r) => [r.version_number, r.discount_pct, r.total_amount]))} ${revised.body?.error || ''}`);
  const badRevise = await json('PUT', `/api/quotations/${atList.body.id}`, { expected_price: 600000, expected_price_reason: 'x' }, se);
  check('revise with an expected price above the list value is refused (400)', badRevise.status === 400, `status=${badRevise.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
