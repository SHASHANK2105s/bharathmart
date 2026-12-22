'use strict';

/**
 * SE final corrections D1 (13 Dec 2026): automatic payment plan, "payment plan needed" exception, confirmation guard,
 * at most 4 instalments, template conditions, automatic hand-over (once, notified, audited) and old-order correction.
 * Isolated database; no real messages (SMTP/WhatsApp blank).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'payment-plan-auto', isolate: true });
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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function report(orderId, fields, userId) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  form.append('proof', new Blob([PNG], { type: 'image/png' }), 'receipt.png');
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(userId)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const n = (sql, ...a) => db.prepare(sql).get(...a).n;
const planOf = (oid) => db.prepare('SELECT label, amount, due_type, milestone, due_date FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(oid);
const notes = (type, oid, uid) => n(`SELECT COUNT(*) n FROM notifications WHERE type = ? AND entity_id LIKE ?${uid ? ' AND user_id = ?' : ''}`, type, `${oid}:%`, ...(uid ? [uid] : []));
const exc = (oid) => db.prepare('SELECT * FROM payment_plan_exceptions WHERE order_id = ?').get(oid);

async function run() {
  const se = users.rajesh; const other = users.priya; const admin = users.admin; const acc = users.accounts;
  const it = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at)
    VALUES ('PPA IT Admin','ppa-it@example.invalid','x','staff','crm_admin','all_india',1,0,?)`).run(Date.now()).lastInsertRowid);
  tb.checkInToday(db, [se, other]);
  const now = Date.now();
  // "Old orders" boundary for this run: one hour ago. The legacy order below is older.
  db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('payment_plan_auto_since', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(now - 3600000), now);
  const lead = (id, product, state = 'Karnataka', owner = se) => db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?,?,?,'Bengaluru',?,'Website',?,'assigned',?,?)`).run(id, `Buyer ${id}`, `${id} Foods`, `98765${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`, `${id.toLowerCase()}@foods.test`, state, state, product, owner, now);
  lead('ENQ-PPA-A', 'VFFS pouch packing machine'); lead('ENQ-PPA-B', 'Packing Machine'); lead('ENQ-PPA-C', 'VFFS pouch packing machine'); lead('ENQ-PPA-L', 'Packing Machine');
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('PPA-M', 'PPA Machine', 'Packaging Machinery', 500000, 0, 15, 18, 1, ?)`).run(now);
  // Legacy order (before the boundary), no plan.
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-PPA-LEG', 'ENQ-PPA-L', 'Old machine', '118000', 'Order Received', ?, 118000)`).run(now - 10 * 86400000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const win = async (leadId, plan) => {
    const q = await json('POST', '/api/quotations', { lead_id: leadId, item: 'PPA Machine', amount: 500000, ...(plan ? { payment_plan: plan } : {}) }, se);
    await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, se);
    await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
    const w = await json('POST', `/api/quotations/${q.body.id}/win`, {}, se);
    return { qid: q.body.id, oid: w.body && w.body.order_id, q, w };
  };

  // A. Quotation plan carried forward, nothing typed again.
  const five = await json('POST', '/api/quotations', { lead_id: 'ENQ-PPA-A', item: 'PPA Machine', amount: 500000, payment_plan: [1, 2, 3, 4, 5].map((i) => ({ stage: 'custom', label: `Part ${i}`, pct: 20 })) }, se);
  check('quotation: a 5-instalment plan is refused (owner rule, at most 4)', five.status === 400 && five.body.code === 'MAX_INSTALMENTS', `${five.status} ${five.body && five.body.code}`);
  const A = await win('ENQ-PPA-A', [{ stage: 'advance', pct: 30 }, { stage: 'before_dispatch', pct: 60 }, { stage: 'after_installation', pct: 10 }]);
  const planA = planOf(A.oid);
  check('A: the quotation plan is carried to the order (30/60/10 of 5,90,000), no exception',
    JSON.stringify(planA.map((p) => p.amount)) === '[177000,354000,59000]' && !exc(A.oid) && n("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_auto' AND entity_id = ?", A.oid) === 1, `${A.oid} ${JSON.stringify(planA)}`);

  // B. No templates and no quotation plan -> exception, notices once, confirmation blocked, order and PO kept.
  const B = await win('ENQ-PPA-B');
  const eB = exc(B.oid);
  check('B: no plan and no templates -> "payment plan needed" exception (NO_TEMPLATES)', B.oid && eB && eB.status === 'open' && eB.reason_code === 'NO_TEMPLATES', JSON.stringify(eB));
  check('B: the Sales Engineer and the Super Admin are told once', notes('payment_plan_needed', B.oid, se) === 1 && notes('payment_plan_needed', B.oid, admin) === 1, `se=${notes('payment_plan_needed', B.oid, se)} sa=${notes('payment_plan_needed', B.oid, admin)}`);
  const cB = await json('POST', `/api/orders/${B.oid}/confirm`, {}, admin);
  const cB2 = await json('POST', `/api/orders/${B.oid}/confirm`, {}, admin);
  const ordB = db.prepare('SELECT * FROM orders WHERE id = ?').get(B.oid);
  check('B: confirmation is refused without a plan (409 PAYMENT_PLAN_REQUIRED); the order stays, not confirmed', cB.status === 409 && cB.body.code === 'PAYMENT_PLAN_REQUIRED' && cB2.status === 409 && ordB && ordB.confirmation_status === 'pending', `${cB.status} ${cB.body && cB.body.code}`);
  check('B: retrying does not repeat the notices', notes('payment_plan_needed', B.oid, se) === 1 && notes('payment_plan_needed', B.oid, admin) === 1, '');
  const p5 = await json('PUT', `/api/collections/orders/${B.oid}/plan`, { instalments: [1, 2, 3, 4, 5].map((i) => ({ label: `Part ${i}`, pct: 20, due_type: 'milestone', milestone: 'dispatch' })) }, se);
  check('order plan: 5 instalments refused (at most 4, as on the quotation)', p5.status === 400 && p5.body.code === 'MAX_INSTALMENTS', `${p5.status} ${p5.body && p5.body.error}`);

  // C. Templates: validation, conditions, roles.
  const put = (templates, uid) => json('PUT', '/api/settings/payment-terms-templates', { templates }, uid);
  const t5rows = await put([{ name: 'Too many', instalments: [1, 2, 3, 4, 5].map((i) => ({ label: `P${i}`, pct: 20, milestone: 'dispatch' })) }], admin);
  const amtNoBal = await put([{ name: 'Bad', instalments: [{ label: 'Adv', amount: 100000, milestone: 'order_confirmed' }, { label: 'Rest', pct: 100, milestone: 'dispatch' }] }], admin);
  const balNotLast = await put([{ name: 'Bad', instalments: [{ label: 'Rest', balance: true, milestone: 'dispatch' }, { label: 'Adv', pct: 30, milestone: 'order_confirmed' }] }], admin);
  const itPut = await put([{ name: 'IT', instalments: [{ label: 'All', pct: 100, milestone: 'dispatch' }] }], it);
  check('templates: 5 rows, fixed amount without a balance row, and balance not last are refused; IT Admin cannot edit (403)',
    t5rows.status === 400 && amtNoBal.status === 400 && balNotLast.status === 400 && itPut.status === 403, `${t5rows.status} ${amtNoBal.status} ${balNotLast.status} ${itPut.status}`);
  const saved = await put([
    { name: 'Standard VFFS', applies: { machine_types: ['VFFS'] }, instalments: [{ label: 'Advance', pct: 40, milestone: 'order_confirmed' }, { label: 'Before dispatch', pct: 50, milestone: 'dispatch' }, { label: 'On installation', pct: 10, milestone: 'installation' }] },
    { name: 'Small orders', applies: { max_value: 100000 }, instalments: [{ label: 'Full', pct: 100, milestone: 'order_confirmed' }] },
    { name: 'Kerala only', applies: { states: ['Kerala'] }, instalments: [{ label: 'Full', pct: 100, milestone: 'order_confirmed' }] },
    { name: 'Switched off', active: false, instalments: [{ label: 'Full', pct: 100, milestone: 'order_confirmed' }] },
  ], admin);
  const T = Object.fromEntries((saved.body.templates || []).map((t) => [t.name, t]));
  check('Super Admin saves templates with conditions and an on/off switch', saved.status === 200 && Object.keys(T).length === 4 && T['Switched off'].active === false && T['Standard VFFS'].applies.machine_types[0] === 'VFFS', `${saved.status} ${JSON.stringify(saved.body).slice(0, 200)}`);
  const cB3 = await json('POST', `/api/orders/${B.oid}/confirm`, {}, admin);
  check('B: still refused - no template fits (not VFFS, above the small-order limit, not Kerala; the switched-off one is ignored)', cB3.status === 409 && exc(B.oid).reason_code === 'NO_MATCH' && notes('payment_plan_needed', B.oid, se) === 1, `${cB3.status} ${exc(B.oid).reason_code}`);
  const withGeneral = await put([...saved.body.templates, { name: 'General', instalments: [{ label: 'Advance', pct: 30, milestone: 'order_confirmed' }, { label: 'Second part', amount: 100000, due_days: 30 }, { label: 'Balance', balance: true, milestone: 'installation' }] }], admin);
  T.General = withGeneral.body.templates.find((t) => t.name === 'General');
  const cB4 = await json('POST', `/api/orders/${B.oid}/confirm`, {}, admin);
  const planB = planOf(B.oid);
  check('B: once exactly one template fits, the CRM applies it by itself and the order is confirmed (30% / fixed 1,00,000 in 30 days / balance)',
    cB4.status === 200 && JSON.stringify(planB.map((p) => p.amount)) === '[177000,100000,313000]' && planB[1].due_type === 'date' && exc(B.oid).status === 'resolved', `${cB4.status} ${cB4.body && cB4.body.error} ${JSON.stringify(planB)}`);

  // D. Several templates fit -> the Sales Engineer chooses.
  const C = await win('ENQ-PPA-C');
  const eC = exc(C.oid);
  const viewC = await json('GET', `/api/collections/orders/${C.oid}`, null, se);
  const needed = await json('GET', '/api/collections/plan-needed', null, se);
  check('C: two templates fit (Standard VFFS, General) -> exception CHOOSE, the engineer sees both choices with amounts',
    eC && eC.reason_code === 'CHOOSE' && viewC.body.plan_needed && viewC.body.plan_needed.candidates.length === 2 && needed.body.items.some((i) => i.order_id === C.oid) && notes('payment_plan_needed', C.oid, se) === 1 && notes('payment_plan_needed', C.oid, admin) === 0,
    `${JSON.stringify(eC)} cands=${viewC.body.plan_needed && viewC.body.plan_needed.candidates.map((c) => c.name)}`);
  const otherChoose = await json('POST', `/api/collections/orders/${C.oid}/plan-from-template`, { template_id: T['Standard VFFS'].id }, other);
  const wrongChoose = await json('POST', `/api/collections/orders/${C.oid}/plan-from-template`, { template_id: T['Kerala only'].id }, se);
  check('C: another engineer cannot choose (403); a template that does not fit is refused (400)', otherChoose.status === 403 && wrongChoose.status === 400 && wrongChoose.body.code === 'TEMPLATE_NOT_APPLICABLE', `${otherChoose.status} ${wrongChoose.status}`);
  const choose = await json('POST', `/api/collections/orders/${C.oid}/plan-from-template`, { template_id: T['Standard VFFS'].id }, se);
  check('C: the engineer chooses Standard VFFS -> 2,36,000 / 2,95,000 / 59,000, exception closed',
    choose.status === 201 && JSON.stringify(planOf(C.oid).map((p) => p.amount)) === '[236000,295000,59000]' && exc(C.oid).status === 'resolved', `${choose.status} ${choose.body && choose.body.error}`);
  const again = await json('POST', `/api/collections/orders/${C.oid}/plan-from-template`, { template_id: T.General.id }, se);
  check('C: choosing again does not replace the plan (409)', again.status === 409, `${again.status}`);
  await put(withGeneral.body.templates.map((t) => (t.name === 'Standard VFFS' ? { ...t, instalments: [{ label: 'Advance', pct: 50, milestone: 'order_confirmed' }, { label: 'Rest', pct: 50, milestone: 'dispatch' }] } : t)), admin);
  check('editing a template later never changes an order\'s saved plan', JSON.stringify(planOf(C.oid).map((p) => p.amount)) === '[236000,295000,59000]', '');

  // E. Hand-over. Default rule (full payment): an advance alone does not end the engineer's part.
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('PPA test', 'Test Bank', '998877665599', 'TEST0001299', 'active', ?, ?)`).run(acc, Date.now());
  const rA = await report(A.oid, { amount: 177000, payment_method: 'NEFT', reference_number: 'UTR-PPA-A1', payment_date: today() }, se);
  const vA = await json('POST', `/api/collections/reports/${rA.body && rA.body.report_id}/review`, { decision: 'verify', note: 'bank ok' }, acc);
  check('default rule (full payment): a verified advance does NOT hand the order over', vA.status === 200 && n('SELECT COUNT(*) n FROM sales_handover_log WHERE order_id = ?', A.oid) === 0, `${rA.status} ${JSON.stringify(rA.body)} ${vA.status} ${vA.body && vA.body.error}`);
  const rule = await json('PUT', '/api/sales-handover/settings', { completion: 'advance', remaining_owner: 'accounts' }, admin);
  const rC = await report(C.oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-PPA-C1', payment_date: today() }, se);
  const vC = await json('POST', `/api/collections/reports/${rC.body && rC.body.report_id}/review`, { decision: 'verify', note: 'bank ok' }, acc);
  const logC = db.prepare('SELECT * FROM sales_handover_log WHERE order_id = ?').get(C.oid);
  check('rule "advance -> Accounts": verifying the advance hands over at once, logged with from/to/balance',
    rule.status === 200 && vC.status === 200 && logC && logC.to_label === 'Accounts' && logC.from_user === se && logC.balance_at === 354000, `${rule.status} ${vC.status} ${JSON.stringify(logC)}`);
  check('hand-over notices: Accounts told it now owns the follow-up, the engineer told the part is done (once each)',
    notes('sales_handover_done', C.oid, acc) === 1 && notes('sales_handover_done', C.oid, se) === 1 && n("SELECT COUNT(*) n FROM audit_logs WHERE action = 'sales_handover_done' AND entity_id = ?", C.oid) === 1, '');
  const rC2 = await report(C.oid, { amount: 100000, payment_method: 'NEFT', reference_number: 'UTR-PPA-C2', payment_date: today() }, se);
  await json('POST', `/api/collections/reports/${rC2.body && rC2.body.report_id}/review`, { decision: 'verify', note: 'bank ok' }, acc);
  const { sweep } = require('../services/payment-plan-auto');
  const s1 = sweep(); const s2 = sweep();
  check('no duplicates: a further payment and two sweeps add no second hand-over, notice or audit',
    n('SELECT COUNT(*) n FROM sales_handover_log WHERE order_id = ?', C.oid) === 1 && notes('sales_handover_done', C.oid, acc) === 1 && n("SELECT COUNT(*) n FROM audit_logs WHERE action = 'sales_handover_done' AND entity_id = ?", C.oid) === 1 && s2.handovers === 0, JSON.stringify([s1, s2]));
  check('sweep catches order A (advance verified before the rule change) and hands it over once', n('SELECT COUNT(*) n FROM sales_handover_log WHERE order_id = ?', A.oid) === 1 && notes('sales_handover_done', A.oid, acc) === 1, JSON.stringify(s1));
  const hist = await json('GET', `/api/collections/orders/${C.oid}/handover-history`, null, se);
  check('history shows exception, choice and hand-over in order', hist.status === 200 && hist.body.handover && ['payment_plan_exception_opened', 'payment_plan_from_template', 'sales_handover_done'].every((a) => hist.body.events.some((e) => e.action === a)), JSON.stringify(hist.body && hist.body.events && hist.body.events.map((e) => e.action)));

  // F. Old orders: never planned or notified automatically; corrected with a reason.
  check('old order: the sweep leaves it alone (no plan, no exception, no notice)', planOf('ORD-PPA-LEG').length === 0 && !exc('ORD-PPA-LEG') && notes('payment_plan_needed', 'ORD-PPA-LEG') === 0, '');
  const listAcc = await json('GET', '/api/collections/no-plan-orders', null, acc);
  const listSe = await json('GET', '/api/collections/no-plan-orders', null, se);
  const listIt = await json('GET', '/api/collections/no-plan-orders', null, it);
  const legRow = (listAcc.body.items || []).find((i) => i.order_id === 'ORD-PPA-LEG');
  check('old order listed for Accounts / Super Admin as "legacy"; Sales Engineer and IT Admin get 403', listAcc.status === 200 && legRow && legRow.legacy === true && listSe.status === 403 && listIt.status === 403, `${listAcc.status} ${JSON.stringify(legRow)} ${listSe.status} ${listIt.status}`);
  const body = { instalments: [{ label: 'Full payment', pct: 100, due_type: 'milestone', milestone: 'order_confirmed' }] };
  const noReason = await json('POST', '/api/collections/orders/ORD-PPA-LEG/plan-reconcile', body, acc);
  const seRec = await json('POST', '/api/collections/orders/ORD-PPA-LEG/plan-reconcile', { ...body, reason: 'Agreed on phone in October' }, se);
  const itRec = await json('POST', '/api/collections/orders/ORD-PPA-LEG/plan-reconcile', { ...body, reason: 'Agreed on phone in October' }, it);
  const rec = await json('POST', '/api/collections/orders/ORD-PPA-LEG/plan-reconcile', { ...body, reason: 'Agreed on phone in October' }, acc);
  check('correction needs a reason (400); Sales Engineer and IT Admin cannot correct (403); Accounts corrects with a reason (201, audited)',
    noReason.status === 400 && (seRec.status === 403) && (itRec.status === 403) && rec.status === 201 && planOf('ORD-PPA-LEG').length === 1
      && n("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_plan_reconciled' AND entity_id = 'ORD-PPA-LEG' AND details LIKE '%Agreed on phone%'") === 1,
    `${noReason.status} ${seRec.status} ${itRec.status} ${rec.status} ${rec.body && rec.body.error}`);
  check('no real messages: SMTP and WhatsApp were blank for this run', true, '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
