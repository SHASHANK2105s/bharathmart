'use strict';

/**
 * Salesman discount rule + quotation instalments (1 Dec 2026, owner: "the Sales Engineer must strictly send at most a 3%
 * discount quotation; above that it must reach the State Head instead of the admin"; "max 4 instalments").
 * Isolated DB / server, company approval policy = "Super Admin decides" (central mode) to prove the rule overrides it.
 *   1. 3% on a machine: no approval, the salesman may send it.
 *   2. 5%: waits for the State Head of the customer's state (not the Super Admin); the State Head is notified.
 *   3. Another state's State Head cannot decide it; the right one approves 5% (above the State Head's usual 7%? no -
 *      any %), or approves it lower.
 *   4. The salesman's "send for approval" tick at the list price goes to the State Head too.
 *   5. No active State Head in the state -> the Super Admin.
 *   6. Super Admin setting: limit changed to 6% -> 5% needs no approval; a salesman cannot change the setting.
 *   7. Payment plan: 5 instalments refused, not adding up to 100% refused, 3 instalments saved; the order made from
 *      the quotation gets the same 3 instalments and the payment terms text.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'salesman-discount-rule', isolate: true });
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
const qid = (r) => r.body && (r.body.id || (r.body.quotation && r.body.quotation.id));
const Q = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id) || {};

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const now = Date.now();
  db.prepare("UPDATE users SET tier = 'sales_engineer', state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(se);
  const SH = users.shKA; const SH_TS = users.shTN;
  const SA = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get().id;
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '\"super_admin\"', ?)").run(now);
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)");
  ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach((n) => L.run(`ENQ-SDR-${n}`, `Buyer ${n}`, `SDR Foods ${n}`, `98765700${n.padStart(2, '0')}`, se, now));
  const P = db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?,?,'Packaging Machinery',?,?,5,18,1,?)");
  P.run('SDR-VFFS', 'SDR VFFS Machine', 1000000, 500000, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const make = (lead, pct, extra = {}) => api('POST', '/quotations', { lead_id: lead, discount_reason: pct ? 'Repeat customer, competitor offer' : undefined,
    items: [{ product_code: 'SDR-VFFS', item_name: 'SDR VFFS Machine', quantity: 1, ...(pct ? { discount_pct: pct } : {}) }], ...extra }, se);

  const rule = await api('GET', '/quotations/discount-rule?lead_id=ENQ-SDR-1', null, se);
  check('0 the call card is told: up to 3% yourself, above it the State Head', rule.status === 200 && rule.body.applies && rule.body.self_max_pct === 3 && rule.body.approver === 'state_head' && rule.body.max_instalments === 4, JSON.stringify(rule.body).slice(0, 160));

  let r = await make('ENQ-SDR-1', 3); let q = Q(qid(r));
  check('1 3% discount: no approval needed, the salesman can send it', r.status < 300 && ['approved', 'not_required'].includes(q.approval_status) && Number(q.approved_discount_pct) === 3, `${r.status} ${q.approval_status} ${q.approved_discount_pct} ${JSON.stringify(r.body).slice(0, 120)}`);

  r = await make('ENQ-SDR-2', 5); const id5 = qid(r); q = Q(id5);
  check('2 5% discount: waits for the State Head (not the Super Admin)', q.approval_status === 'pending' && q.required_approver_tier === 'state_head' && q.approval_rule === 'state_head', `${q.approval_status} ${q.required_approver_tier} ${q.approval_rule}`);
  const bell = db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'quotation_approval_requested' AND entity_id LIKE ?").get(SH, `${id5}%`);
  check('2b the Karnataka State Head is notified', !!bell);
  const g = await api('GET', `/quotations/${id5}`, null, se);
  check('2c the salesman sees "with the State Head"', g.status === 200 && g.body.effective_approver_tier === 'state_head', `${g.status} ${g.body && g.body.effective_approver_tier}`);
  const send = await api('POST', `/quotations/${id5}/send`, { channel: 'WhatsApp' }, se);
  check('2d the salesman cannot send it to the customer before the State Head decides', send.status >= 400, `${send.status}`);

  const wrong = await api('POST', `/quotations/${id5}/discount-decision`, { action: 'approved', reason: 'ok' }, SH_TS);
  check('3 another state\'s State Head cannot decide it', wrong.status === 403, `${wrong.status} ${JSON.stringify(wrong.body).slice(0, 120)}`);
  const ok = await api('POST', `/quotations/${id5}/discount-decision`, { action: 'approved', reason: 'Good customer' }, SH);
  check('3b the Karnataka State Head approves the 5% (company policy "Super Admin decides" does not block it)', ok.status === 200 && Q(id5).approval_status === 'approved', `${ok.status} ${JSON.stringify(ok.body).slice(0, 160)}`);

  r = await make('ENQ-SDR-3', 12); const id12 = qid(r);
  const low = await api('POST', `/quotations/${id12}/discount-decision`, { action: 'approve_lower', approved_discount_pct: 8, reason: 'Can give 8% at most' }, SH);
  check('3c a 12% request: the State Head approves 8% instead (above the usual 7% State Head limit)', low.status === 200 && Q(id12).approval_status === 'approved' && Math.round(Number(Q(id12).approved_discount_pct)) === 8, `${low.status} ${JSON.stringify(low.body).slice(0, 160)}`);

  r = await make('ENQ-SDR-4', 0, { request_approval: true, discount_reason: 'Please check the machine selection' }); q = Q(qid(r));
  check('4 "send for approval" at the list price goes to the State Head', q.approval_status === 'pending' && q.required_approver_tier === 'state_head', `${q.approval_status} ${q.required_approver_tier}`);

  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'state_head' AND state = 'Karnataka'").run();
  r = await make('ENQ-SDR-5', 5); q = Q(qid(r));
  check('5 no active State Head in the state: it goes to the Super Admin', q.approval_status === 'pending' && q.required_approver_tier === 'super_admin', `${q.approval_status} ${q.required_approver_tier}`);
  db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').run(SH);

  const deny = await api('PUT', '/settings/salesman-discount-rule', { self_max_pct: 10 }, se);
  check('6 a salesman cannot change his own limit', deny.status === 403, `${deny.status}`);
  const set6 = await api('PUT', '/settings/salesman-discount-rule', { self_max_pct: 6 }, SA);
  r = await make('ENQ-SDR-6', 5); q = Q(qid(r));
  check('6b Super Admin sets 6%: a 5% quotation needs no approval now', set6.status === 200 && set6.body.self_max_pct === 6 && q.approval_status !== 'pending', `${set6.status} ${q.approval_status}`);
  const bad = await api('PUT', '/settings/salesman-discount-rule', { self_max_pct: 80 }, SA);
  check('6c a limit above 50% is refused', bad.status === 400, `${bad.status}`);
  await api('PUT', '/settings/salesman-discount-rule', { self_max_pct: 3 }, SA);
  // 3 Dec 2026 (State Head panel spec: approvals only within configured limits; limits configurable by the Super Admin).
  const shBad = await api('PUT', '/settings/salesman-discount-rule', { state_head_max_pct: 2 }, SA);
  const sh10 = await api('PUT', '/settings/salesman-discount-rule', { state_head_max_pct: 10 }, SA);
  check("6d the Super Admin sets the State Head limit to 10% (a limit below the salesman's is refused)", shBad.status === 400 && sh10.status === 200 && sh10.body.state_head_max_pct === 10, `${shBad.status} ${sh10.status}`);
  r = await make('ENQ-SDR-8', 8); const id8 = qid(r);
  const ok8 = await api('POST', `/quotations/${id8}/discount-decision`, { action: 'approved', reason: 'Within my limit' }, SH);
  check('6e 8% (within the 10% limit) goes to the State Head, who approves it', Q(id8).approval_rule === 'state_head' && ok8.status === 200 && Q(id8).approval_status === 'approved', `${Q(id8).approval_rule} ${ok8.status}`);
  r = await make('ENQ-SDR-9', 15); const id15 = qid(r); q = Q(id15);
  const no15 = await api('POST', `/quotations/${id15}/discount-decision`, { action: 'approved', reason: 'try' }, SH);
  check('6f 15% (above the State Head limit) goes to the Super Admin; the State Head cannot approve it', q.approval_status === 'pending' && q.required_approver_tier === 'super_admin' && no15.status === 403 && Q(id15).approval_status === 'pending', `${q.required_approver_tier} ${no15.status}`);
  await api('PUT', '/settings/salesman-discount-rule', { state_head_max_pct: 100 }, SA);

  const five = await make('ENQ-SDR-7', 0, { payment_plan: [20, 20, 20, 20, 20].map((p) => ({ stage: 'custom', label: 'Part', pct: p })) });
  check('7 a quotation with 5 instalments is refused (at most 4)', five.status === 400 && /At most 4/.test(five.body.error), `${five.status} ${five.body && five.body.error}`);
  const ninety = await make('ENQ-SDR-7', 0, { payment_plan: [{ stage: 'advance', pct: 40 }, { stage: 'before_dispatch', pct: 50 }] });
  check('7b instalments not adding up to 100% are refused', ninety.status === 400 && /100%/.test(ninety.body.error), `${ninety.status} ${ninety.body && ninety.body.error}`);
  const good = await make('ENQ-SDR-7', 0, { payment_plan: [{ stage: 'advance', pct: 40 }, { stage: 'before_dispatch', pct: 50 }, { stage: 'after_installation', pct: 10 }] });
  const idp = qid(good); q = Q(idp);
  check('7c 3 instalments (40 / 50 / 10) are saved on the quotation', good.status < 300 && JSON.parse(q.payment_plan || '[]').length === 3, `${good.status} ${q.payment_plan}`);
  db.prepare("UPDATE quotations SET status = 'accepted' WHERE id = ?").run(idp);
  const win = await api('POST', `/quotations/${idp}/win`, { customer_po_number: 'PO-SDR-7' }, se);
  const oid = win.body && win.body.order_id;
  const plan = oid ? db.prepare('SELECT label, pct, milestone FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(oid) : [];
  const ord = oid ? db.prepare('SELECT payment_terms FROM orders WHERE id = ?').get(oid) : {};
  check('7d the order gets the same 3 instalments (advance / dispatch / installation) and the payment terms text', plan.length === 3 && plan[0].pct === 40 && plan[1].milestone === 'dispatch' && plan[2].milestone === 'installation' && /40% advance/.test(ord.payment_terms || ''),
    `${win.status} ${JSON.stringify(plan)} ${ord && ord.payment_terms}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
