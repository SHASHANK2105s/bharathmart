'use strict';
/**
 * Customer PO issues (1 Dec 2026, owner: "if the company PO and the customer PO do not match, raise an issue that reaches
 * both the Super Admin and the State Head"). Isolated DB / server:
 *   1. No issue before a PO is recorded; the salesman raises one on a PO that differs (what differs + ours vs PO).
 *   2. Every Super Admin and the Karnataka State Head get a bell notice; the Tamil Nadu State Head does not.
 *   3. One open issue per PO; the card on Customer POs shows it (and the open count); the Super Admin's approvals
 *      queue lists it.
 *   4. The salesman and the Tamil Nadu State Head cannot decide; the Karnataka State Head decides with a note; the
 *      salesman is told. A Service Engineer cannot raise one.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'po-issues', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function sendPo(qid, fields, uid) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  form.append('po_file', new Blob([PNG], { type: 'image/png' }), 'po.png');
  const res = await fetch(`${server.baseUrl}/api/quotations/${qid}/customer-po`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ?').all(uid, type);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const SA = users.admin; const SH_KA = users.shKA; const SH_TN = users.shTN; const ENG = users.serviceKA; const now = Date.now();
  db.prepare("UPDATE users SET state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(se);
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-PI-1','Ravi','PI Foods','9876596611','ravi@pi.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, now);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('PI-M', 'PI Machine', 'Packing Machines', 500000, 0, 15, 18, 1, ?)`).run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-PI-1', items: [{ product_code: 'PI-M', item_name: 'PI Machine', quantity: 1 }] }, se);
  const qid = q.body.id || q.body.quotation.id;
  await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, se);
  await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Accepted', channel: 'WhatsApp' }, se);
  const early = await json('POST', '/api/po-issues', { quotation_id: qid, types: ['amount'], description: 'Amount is different from ours' }, se);
  check('1 no issue can be raised before the PO is recorded (409)', early.status === 409, `${early.status} ${JSON.stringify(early.body)}`);
  const po = await sendPo(qid, { po_number: 'PO-PI-1', po_date: today(), po_amount: 540000, channel: 'WhatsApp' }, se);
  check('1b the PO is recorded and its amount differs', po.status === 201 && po.body.match && po.body.match.ok === false, `${po.status} ${JSON.stringify(po.body && po.body.match)}`);

  const bad = await json('POST', '/api/po-issues', { quotation_id: qid, types: [], description: 'x' }, se);
  const r = await json('POST', '/api/po-issues', { quotation_id: qid, types: ['amount', 'payment_terms'], description: 'PO is 50,000 less and asks for 10% advance instead of 30%' }, se);
  const issue = r.body && r.body.issue;
  check('1c the salesman raises the issue (what differs; ours vs PO filled from the quotation and the PO)', bad.status === 400 && r.status === 201 && /^PI-/.test(issue.id) && issue.types.length === 2 && /5,90,000/.test(issue.our_value) && /5,40,000/.test(issue.po_value), `${bad.status} ${r.status} ${JSON.stringify(issue).slice(0, 220)}`);
  check('2 the Super Admin and the Karnataka State Head are notified; the Tamil Nadu State Head is not',
    bells(SA, 'po_issue_raised').length === 1 && bells(SH_KA, 'po_issue_raised').length === 1 && bells(SH_TN, 'po_issue_raised').length === 0 && r.body.sent_to.super_admin >= 1 && r.body.sent_to.state_head === 1, JSON.stringify(r.body.sent_to));
  const dup = await json('POST', '/api/po-issues', { quotation_id: qid, types: ['other'], description: 'Another issue for the same PO' }, se);
  const list = await json('GET', '/api/quotations/customer-pos', null, SH_KA);
  const card = (list.body.items || []).find((i) => i.quotation_id === qid);
  check('3 one open issue per PO; the State Head\'s Customer POs card shows it with the open count', dup.status === 409 && card && card.issue && card.issue.id === issue.id && card.issue.can_decide === true && list.body.counts.issues_open === 1, `${dup.status} ${JSON.stringify(card && card.issue && card.issue.status)}`);
  const today2 = require('../services/admin-today');
  const fn = today2.build || today2.today || today2.getToday || today2.default;
  let inQueue = null;
  if (typeof fn === 'function') { try { const out = await fn({ id: SA, role: 'admin', tier: 'super_admin' }); inQueue = JSON.stringify(out).includes(issue.id); } catch (_) { inQueue = null; } }
  if (inQueue === null) { const t = await json('GET', '/api/admin/today', null, SA); inQueue = t.status === 200 ? JSON.stringify(t.body).includes(issue.id) : false; }
  check('3b the Super Admin\'s approvals queue lists it', inQueue === true);

  const seDecide = await json('POST', `/api/po-issues/${issue.id}/resolve`, { resolution: 'revised_po', note: 'Ask for a new PO' }, se);
  const tnDecide = await json('POST', `/api/po-issues/${issue.id}/resolve`, { resolution: 'revised_po', note: 'Ask for a new PO' }, SH_TN);
  const noNote = await json('POST', `/api/po-issues/${issue.id}/resolve`, { resolution: 'revised_po', note: '' }, SH_KA);
  const ok = await json('POST', `/api/po-issues/${issue.id}/resolve`, { resolution: 'revised_po', note: 'Customer to send a PO for 5,90,000 with 30% advance' }, SH_KA);
  check('4 the salesman and the Tamil Nadu State Head cannot decide; a note is required; the Karnataka State Head decides',
    seDecide.status === 403 && tnDecide.status === 403 && noNote.status === 400 && ok.status === 200 && ok.body.issue.status === 'resolved', `${seDecide.status} ${tnDecide.status} ${noNote.status} ${ok.status}`);
  check('4b the salesman and the Super Admin are told the decision', bells(se, 'po_issue_resolved').length === 1 && bells(SA, 'po_issue_resolved').length === 1);
  const eng = await json('POST', '/api/po-issues', { quotation_id: qid, types: ['other'], description: 'Service engineer trying' }, ENG);
  check('4c a Service Engineer cannot raise a PO issue', eng.status === 403, `${eng.status}`);
  const audits = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action IN ('po_issue_raised', 'po_issue_resolved')").get().n;
  check('4d raising and deciding are in the audit log', Number(audits) === 2, `${audits}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
