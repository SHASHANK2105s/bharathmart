'use strict';

/**
 * Payments recorded against an instalment (Collections): optional instalment_id on a reported
 * payment, its proof image, links kept when the plan is re-saved, and the money rules unchanged
 * (oldest instalment first; the balance moves only after Accounts verifies).
 */

const fs = require('fs');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'instalment-payment', isolate: true });
process.env.UPLOAD_DIR = path.join(process.env.TEST_TEMP_ROOT, 'uploads');
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
async function report(orderId, fields, uid, file) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  if (file) form.append('proof', new Blob([file], { type: 'image/png' }), 'receipt.png');
  const res = await fetch(`${server.baseUrl}/api/collections/orders/${orderId}/payments`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const proofFiles = () => { const d = path.join(process.env.UPLOAD_DIR, 'payment-proofs'); const out = []; (function w(p) { if (!fs.existsSync(p)) return; for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) w(f); else out.push(f); } }(d)); return out; };

async function winOrder(leadId, uid) {
  const q = await json('POST', '/api/quotations', { lead_id: leadId, item: 'IP Machine', amount: 500000 }, uid);
  await json('POST', `/api/quotations/${q.body.id}/send`, { channel: 'Email' }, uid);
  await json('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, uid);
  return (await json('POST', `/api/quotations/${q.body.id}/win`, {}, uid)).body.order_id;
}

async function run() {
  const SE = users.rajesh; const OTHER = users.seTN; const ACC = users.accounts;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  for (const id of ['ENQ-IP-1', 'ENQ-IP-2']) db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(id, 'IP Buyer', 'IP Foods', '98765996' + id.slice(-2), 'ip@foods.test', SE, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('IP-MACHINE', 'IP Machine', 500000, Date.now());
  // Since 5 Dec 2026 a bank / UPI payment needs a configured company bank account (BANK_ACCOUNT_NOT_CONFIGURED otherwise).
  require('../services/finance-panel').ensure();
  db.prepare(`INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Test account', 'Test Bank', '556677889900', 'TEST0004321', 'active', ?, ?)`).run(users.accounts, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: process.env.UPLOAD_DIR } });

  const oid = await winOrder('ENQ-IP-1', SE);
  const oid2 = await winOrder('ENQ-IP-2', SE);
  const plan = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: today() },
    { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }] }, SE);
  const [adv, bal] = plan.body.plan;
  await json('PUT', `/api/collections/orders/${oid2}/plan`, { instalments: [{ label: 'Full', pct: 100, due_type: 'date', due_date: today() }] }, SE);
  const foreignInst = db.prepare('SELECT id FROM order_payment_plan WHERE order_id = ?').get(oid2).id;
  check('setup: 40/60 plan on a 5,90,000 order (2,36,000 + 3,54,000)', plan.status === 200 && adv.amount === 236000 && bal.amount === 354000, `${plan.status} ${adv && adv.amount} ${bal && bal.amount}`);

  // Refusals leave no file behind.
  const filesBefore = proofFiles().length;
  const foreign = await report(oid, { amount: 1000, payment_method: 'NEFT', reference_number: 'UTR-IP-X', payment_date: today(), instalment_id: foreignInst }, SE, PNG);
  const unknown = await report(oid, { amount: 1000, payment_method: 'NEFT', reference_number: 'UTR-IP-Y', payment_date: today(), instalment_id: 999999 }, SE, PNG);
  check("an instalment from another order or an unknown one is refused (400) and no proof file is left behind",
    foreign.status === 400 && unknown.status === 400 && foreign.body.code === 'UNKNOWN_INSTALMENT' && proofFiles().length === filesBefore, `${foreign.status} ${unknown.status} files ${filesBefore}->${proofFiles().length}`);

  // Record the advance against the Advance instalment, with an image proof.
  const r1 = await report(oid, { amount: 236000, payment_method: 'NEFT', reference_number: 'UTR-IP-1', payment_date: today(), instalment_id: adv.id }, SE, PNG);
  const row1 = db.prepare('SELECT * FROM payment_reports WHERE id = ?').get(r1.body && r1.body.report_id);
  check('the payment is recorded against the Advance instalment (id and name stored), status pending', r1.status === 201 && row1.instalment_id === adv.id && row1.instalment_label === 'Advance' && row1.status === 'pending', `${r1.status} ${row1 && row1.instalment_id}`);
  const sum1 = await json('GET', `/api/collections/orders/${oid}`, null, SE);
  const rep1 = sum1.body.reports.find((r) => r.id === row1.id);
  check('the summary shows which instalment and that the proof is an image (no file path is exposed)', rep1 && rep1.instalment_id === adv.id && rep1.instalment_label === 'Advance' && rep1.proof_kind === 'image' && rep1.proof_path === undefined && rep1.has_proof === true, JSON.stringify(rep1 && { i: rep1.instalment_id, k: rep1.proof_kind }));
  check('before verification the balance is unchanged (5,90,000) and 2,36,000 is awaiting the Accounts check', sum1.body.balance_due === 590000 && sum1.body.awaiting_check === 236000, `${sum1.body.balance_due} ${sum1.body.awaiting_check}`);
  const proofOwn = await fetch(`${server.baseUrl}/api/collections/reports/${row1.id}/proof`, { headers: { Cookie: `tp_token=${tokenFor(SE)}` } });
  const proofBytes = Buffer.from(await proofOwn.arrayBuffer());
  const proofOther = await fetch(`${server.baseUrl}/api/collections/reports/${row1.id}/proof`, { headers: { Cookie: `tp_token=${tokenFor(OTHER)}` } });
  check('the proof image opens for the owner (same bytes) and not for another state\'s engineer', proofOwn.status === 200 && proofBytes.equals(PNG) && [403, 404].includes(proofOther.status), `${proofOwn.status} ${proofOther.status}`);

  // Re-saving the plan keeps the link (same position, new instalment row).
  const resave = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: today() },
    { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }] }, SE);
  const newAdv = resave.body.plan[0];
  const relinked = db.prepare('SELECT instalment_id FROM payment_reports WHERE id = ?').get(row1.id).instalment_id;
  check('after the plan is re-saved the payment still points at the Advance instalment (new row id)', resave.status === 200 && newAdv.id !== adv.id && relinked === newAdv.id, `old=${adv.id} new=${newAdv.id} link=${relinked}`);
  const shorter = await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [{ label: 'One payment', pct: 100, due_type: 'date', due_date: today() }] }, SE);
  const afterShort = db.prepare('SELECT instalment_id, instalment_label FROM payment_reports WHERE id = ?').get(row1.id);
  check('if the plan changes shape the link follows the position (1st instalment) and the name snapshot stays "Advance"', shorter.status === 200 && afterShort.instalment_id === shorter.body.plan[0].id && afterShort.instalment_label === 'Advance', JSON.stringify(afterShort));
  await json('PUT', `/api/collections/orders/${oid}/plan`, { instalments: [
    { label: 'Advance', pct: 40, due_type: 'date', due_date: today() },
    { label: 'Before dispatch', pct: 60, due_type: 'milestone', milestone: 'dispatch' }] }, SE);

  // Verification moves the money; it is applied oldest instalment first (rule unchanged).
  const ver = await json('POST', `/api/collections/reports/${row1.id}/review`, { decision: 'verify', note: 'Matched bank' }, ACC);
  const sum2 = await json('GET', `/api/collections/orders/${oid}`, null, SE);
  check('after Accounts verifies: Advance paid, balance 3,54,000, the report shows Verified on the Advance row', ver.status === 200 && sum2.body.plan[0].status === 'paid' && sum2.body.balance_due === 354000 && sum2.body.reports.find((r) => r.id === row1.id).status === 'verified', `${ver.status} ${sum2.body.plan[0].status} ${sum2.body.balance_due}`);

  // Recording without an instalment still works (older screens / no plan).
  const noInst = await report(oid2, { amount: 1000, payment_method: 'UPI', reference_number: 'UTR-IP-2', payment_date: today() }, SE);
  const rowNo = db.prepare('SELECT instalment_id, instalment_label FROM payment_reports WHERE id = ?').get(noInst.body && noInst.body.report_id);
  check('a payment without an instalment is still accepted (instalment left empty)', noInst.status === 201 && rowNo.instalment_id === null && rowNo.instalment_label === null, `${noInst.status}`);
  const audit = db.prepare("SELECT details FROM audit_logs WHERE action = 'payment_reported' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(oid);
  check('the audit row records which instalment the payment was for', audit && JSON.parse(audit.details).instalment_id === row1.instalment_id, audit && audit.details);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
