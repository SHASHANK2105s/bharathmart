'use strict';

/**
 * Price requests (28 Nov 2026), isolated DB / server.
 * The salesman types the customer's price per machine (line discount) with capacity / speed; the quotation always goes
 * to the Super Admin. The Super Admin sees the machine lines, then approves the customer's price, approves with their
 * own price per machine (at least the customer's price, at most the list price), sends it back with a question, or
 * rejects it. The salesman's Price requests list shows asked vs approved for each machine and the note; another
 * salesman sees none of it.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'price-requests', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const now = Date.now();
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get();
  const SA = sa ? sa.id : db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Owner','owner@pr.test','x','admin','super_admin','all_india','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  const other = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Other SE','other@pr.test','x','staff','sales_engineer','self_leads_only','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)");
  L.run('ENQ-PR-1', 'Ravi', 'PR Foods', '9876571001', 'ravi@prfoods.test', se, now);
  const P = db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?,?,'Packaging Machinery',?,?,5,18,1,?)");
  P.run('PR-VFFS', 'PR VFFS Machine', 100000, 60000, now); P.run('PR-CSM', 'PR Case Sealer', 50000, 30000, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const make = (askPct) => json('POST', '/quotations', { lead_id: 'ENQ-PR-1', discount_reason: 'Competitor offer at a lower price', items: [
    { product_code: 'PR-VFFS', item_name: 'PR VFFS Machine', quantity: 2, description: 'Capacity: 1 kg pouch\nSpeed: 40 per minute', discount_pct: askPct },
    { product_code: 'PR-CSM', item_name: 'PR Case Sealer', quantity: 1 },
  ] }, se);

  // 1. per-machine customer price always goes to the Super Admin
  const q1 = await make(10); const id1 = q1.body && (q1.body.id || (q1.body.quotation && q1.body.quotation.id));
  const qq = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id1) || {};
  check('a per-machine customer price goes to the Super Admin for approval', q1.status < 300 && qq.approval_status === 'pending' && qq.required_approver_tier === 'super_admin', `${q1.status} ${qq.approval_status} ${qq.required_approver_tier}`);
  const it1 = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number').all(id1);
  check('capacity and speed are kept on the machine line (printed on the quotation)', /Capacity: 1 kg pouch/.test(it1[0].description || '') && /Speed: 40 per minute/.test(it1[0].description || ''), it1[0].description);

  // 2. salesman's list: waiting, asked 90,000 for the VFFS, list for the sealer
  let pr = await json('GET', '/quotations/price-requests', null, se);
  let r1 = ((pr.body && pr.body.items) || []).find((x) => x.id === id1) || {};
  check('Price requests: waiting, asked ₹90,000 each for the VFFS (list ₹1,00,000), sealer at list', pr.status === 200 && r1.status === 'waiting' && r1.lines && r1.lines[0].asked_unit === 90000 && r1.lines[0].list_unit === 100000 && r1.lines[1].asked_unit === 50000 && r1.asked_total === 230000, JSON.stringify(r1.lines));
  const otherList = await json('GET', '/quotations/price-requests', null, other);
  check('another salesman does not see these requests', otherList.status === 200 && !((otherList.body.items || []).some((x) => x.id === id1)));

  // 3. Super Admin sees the lines and decides with own prices
  const g = await json('GET', `/quotations/${id1}`, null, SA);
  check('the Super Admin gets the machine lines of the quotation', g.status === 200 && Array.isArray(g.body.items) && g.body.items.length === 2, String(g.body && g.body.items && g.body.items.length));
  const below = await json('PATCH', `/quotations/${id1}/approval`, { action: 'approve_lower', reason: 'x', approved_unit_prices: { 1: 85000 } }, SA);
  const above = await json('PATCH', `/quotations/${id1}/approval`, { action: 'approve_lower', reason: 'x', approved_unit_prices: { 1: 120000 } }, SA);
  check('a price below the customer’s price or above the list price is refused', below.status === 400 && above.status === 400, `${below.status} ${above.status}`);
  const ok = await json('PATCH', `/quotations/${id1}/approval`, { action: 'approve_lower', reason: 'Best price ₹95,000 each', approved_unit_prices: { 1: 95000 } }, SA);
  const qa = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id1);
  const ia = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number').all(id1);
  check('approved with the Super Admin’s price: VFFS ₹95,000 each, sealer unchanged, quotation approved', ok.status === 200 && qa.approval_status === 'approved' && Math.round(ia[0].net_amount) === 190000 && Math.round(ia[1].net_amount) === 50000 && Math.round(qa.net_amount) === 240000, `${ok.status} ${ok.body && ok.body.error} ${qa.approval_status} ${ia.map((x) => x.net_amount)} ${qa.net_amount}`);
  pr = await json('GET', '/quotations/price-requests', null, se);
  r1 = ((pr.body && pr.body.items) || []).find((x) => x.id === id1) || {};
  check('Price requests: “approved at a different price”, asked ₹90,000 → approved ₹95,000, with the note', r1.status === 'changed' && r1.lines[0].asked_unit === 90000 && r1.lines[0].approved_unit === 95000 && r1.approved_total === 240000 && /95,000/.test(r1.decision_note || ''), JSON.stringify({ s: r1.status, l: r1.lines && r1.lines[0], t: r1.approved_total, n: r1.decision_note }));

  // 4. approve as asked, send back, reject
  const q2 = await make(5); const id2 = q2.body.id || q2.body.quotation.id;
  const ap2 = await json('PATCH', `/quotations/${id2}/approval`, { status: 'approved', comments: 'Approved as the customer asked' }, SA);
  const q3 = await make(8); const id3 = q3.body.id || q3.body.quotation.id;
  const sb = await json('PATCH', `/quotations/${id3}/approval`, { status: 'clarification_requested', reason: 'Is the advance 30%?' }, SA);
  const q4 = await make(30); const id4 = q4.body.id || q4.body.quotation.id;
  await json('PATCH', `/quotations/${id4}/approval`, { status: 'rejected', reason: 'Too low for this machine' }, SA);
  pr = await json('GET', '/quotations/price-requests', null, se);
  const by = (id) => ((pr.body.items || []).find((x) => x.id === id) || {});
  check('approved as asked shows “approved” with the asked price', by(id2).status === 'approved' && by(id2).lines[0].approved_unit === 95000, JSON.stringify(by(id2).lines && by(id2).lines[0]));
  check('sent back shows the question; rejected shows the reason', sb.status === 200 && by(id3).status === 'sent_back' && /advance/.test(by(id3).decision_note || '') && by(id4).status === 'rejected' && /Too low/.test(by(id4).decision_note || ''), JSON.stringify([by(id3).status, by(id3).decision_note, by(id4).status]));

  // 5. the salesman sends a list-price quotation to the Super Admin on purpose
  const q5 = await json('POST', '/quotations', { lead_id: 'ENQ-PR-1', request_approval: true, discount_reason: 'Big order, please check terms', items: [{ product_code: 'PR-CSM', item_name: 'PR Case Sealer', quantity: 1 }] }, se);
  const id5 = q5.body && (q5.body.id || (q5.body.quotation && q5.body.quotation.id));
  const r5 = db.prepare('SELECT approval_status, required_approver_tier FROM quotations WHERE id = ?').get(id5) || {};
  const plain = await json('POST', '/quotations', { lead_id: 'ENQ-PR-1', items: [{ product_code: 'PR-CSM', item_name: 'PR Case Sealer', quantity: 1 }] }, se);
  const rp = db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(plain.body.id || plain.body.quotation.id) || {};
  pr = await json('GET', '/quotations/price-requests', null, se);
  check('“Send to Super Admin for approval” at the list price waits for the Super Admin and shows in Price requests; a normal one does not wait',
    r5.approval_status === 'pending' && r5.required_approver_tier === 'super_admin' && ((pr.body.items || []).find((x) => x.id === id5) || {}).status === 'waiting' && rp.approval_status !== 'pending', JSON.stringify([r5, rp]));

  // 6. custom machine (not in the price list): goes to the Super Admin, who may set a higher price
  const q6 = await json('POST', '/quotations', { lead_id: 'ENQ-PR-1', request_approval: true, discount_reason: 'Special filler for jars', items: [
    { item_name: 'Twin-head auger filler', unit_price: 400000, gst_pct: 18, quantity: 1, description: 'SS 304 contact parts\nCapacity: 500 g jar\nSpeed: 30 per minute' },
  ] }, se);
  const id6 = q6.body && (q6.body.id || (q6.body.quotation && q6.body.quotation.id));
  const r6 = db.prepare('SELECT approval_status, required_approver_tier, net_amount FROM quotations WHERE id = ?').get(id6) || {};
  check('a custom machine goes to the Super Admin at the salesman’s price', q6.status < 300 && r6.approval_status === 'pending' && r6.required_approver_tier === 'super_admin' && Math.round(r6.net_amount) === 400000, `${q6.status} ${JSON.stringify(r6)} ${q6.body && q6.body.error}`);
  const up = await json('PATCH', `/quotations/${id6}/approval`, { action: 'approve_lower', reason: 'Price set to ₹4,50,000 for the jar change parts', approved_unit_prices: { 1: 450000 } }, SA);
  const a6 = db.prepare('SELECT approval_status, net_amount FROM quotations WHERE id = ?').get(id6) || {};
  const i6 = db.prepare('SELECT unit_price, net_amount, description FROM quotation_items WHERE quotation_id = ?').get(id6) || {};
  check('the Super Admin sets a higher price on the custom machine; the details stay on the line', up.status === 200 && a6.approval_status === 'approved' && Math.round(a6.net_amount) === 450000 && /SS 304/.test(i6.description || ''), `${up.status} ${up.body && up.body.error} ${JSON.stringify(a6)} ${JSON.stringify(i6)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
