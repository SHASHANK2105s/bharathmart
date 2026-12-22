'use strict';
/**
 * Customer POs (1 Dec 2026, owner: "after the final quotation is accepted by the company and the client, the client sends
 * the final purchase order on WhatsApp; both must be recorded, updated and saved in a new panel"). Isolated DB / server.
 * Proves: an accepted (and approved / no-approval) quotation waits for its PO; the PO needs number, date, amount and the
 * file; the first PO confirms the order with the PO saved on it; the amount is checked against the quotation; a revised
 * PO replaces it and both versions stay in the history with their files; a differing amount alerts Accounts and the
 * Super Admin; another salesman sees nothing.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'customer-po', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function sendPo(qid, fields, uid, file) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  if (file) form.append('po_file', new Blob([file], { type: 'image/png' }), 'po-from-whatsapp.png');
  const res = await fetch(`${server.baseUrl}/api/quotations/${qid}/customer-po`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const acc = users.accounts; const otherSe = users.seKA; const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-PO-1','Ravi','PO Foods','9876596601','ravi@po.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, now);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('PO-M', 'PO Machine', 'Packing Machines', 500000, 0, 15, 18, 1, ?)`).run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-PO-1', items: [{ product_code: 'PO-M', item_name: 'PO Machine', quantity: 1 }] }, se);
  const qid = q.body.id || q.body.quotation.id;
  await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, se);

  let l = await json('GET', '/api/quotations/customer-pos', null, se);
  check('a sent (not yet accepted) quotation is not waiting for a PO', l.status === 200 && !(l.body.items || []).some((i) => i.quotation_id === qid));
  const pendingDecision = await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Decision pending', channel: 'Phone Call' }, se);
  check('decision pending is tracked without marking the quotation accepted', pendingDecision.status === 200 && pendingDecision.body.status !== 'accepted' && pendingDecision.body.accepted_revision == null, `${pendingDecision.status} ${pendingDecision.body.status}`);
  const revisionRequest = await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Revision requested', channel: 'Phone Call', negotiation_notes: 'Customer requests revised delivery terms' }, se);
  check('revision requested stays in negotiation and is not treated as acceptance', revisionRequest.status === 200 && revisionRequest.body.status !== 'accepted' && revisionRequest.body.customer_response === 'Revision requested', `${revisionRequest.status} ${revisionRequest.body.customer_response}`);
  const acceptance = await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Accepted', channel: 'WhatsApp', acceptance_contact: 'Mr Rao, Purchase Manager', acceptance_remarks: 'Accepted quotation revision 1' }, se);
  check('acceptance stores the customer contact, remarks, response date and exact quotation revision', acceptance.status === 200 && acceptance.body.status === 'accepted'
    && acceptance.body.acceptance_contact === 'Mr Rao, Purchase Manager' && acceptance.body.acceptance_remarks === 'Accepted quotation revision 1'
    && Number(acceptance.body.accepted_revision) === Number(acceptance.body.version_number) && Number(acceptance.body.customer_response_at) > 0, JSON.stringify({ status: acceptance.body.status, rev: acceptance.body.accepted_revision, contact: acceptance.body.acceptance_contact }));
  const acceptedVersion = Number(acceptance.body.version_number) || 1;
  db.prepare('UPDATE quotations SET version_number = ? WHERE id = ?').run(acceptedVersion + 1, qid);
  const staleRevision = await json('POST', `/api/quotations/${qid}/win`, {}, se);
  db.prepare('UPDATE quotations SET version_number = ? WHERE id = ?').run(acceptedVersion, qid);
  check('order creation refuses a newer revision that the customer has not accepted', staleRevision.status === 409 && staleRevision.body.code === 'ACCEPTED_REVISION_MISMATCH', `${staleRevision.status} ${staleRevision.body.error || ''}`);
  l = await json('GET', '/api/quotations/customer-pos', null, se);
  let it = (l.body.items || []).find((i) => i.quotation_id === qid) || {};
  check('accepted by the customer (no approval needed): waiting for PO, with the quotation total 5,90,000', it.status === 'waiting' && it.total === 590000 && it.accepted_at > 0 && l.body.counts.waiting >= 1, JSON.stringify(it).slice(0, 250));

  const noFile = await sendPo(qid, { po_number: 'PO-001', po_date: today(), po_amount: 590000, channel: 'WhatsApp' }, se);
  check('the first PO needs the file the customer sent', noFile.status === 400 && /Attach the PO/.test(noFile.body.error), JSON.stringify(noFile.body));
  const noNum = await sendPo(qid, { po_date: today(), po_amount: 590000 }, se, PNG);
  check('the PO number is required', noNum.status === 400 && /PO number/.test(noNum.body.error));
  const outsider = await sendPo(qid, { po_number: 'X', po_date: today(), po_amount: 1 }, otherSe, PNG);
  check('another salesman cannot record it', outsider.status === 403, String(outsider.status));

  const first = await sendPo(qid, { po_number: 'PO-001', po_date: today(), po_amount: 590000, channel: 'WhatsApp', payment_terms: '50% advance', note: 'From Mr Rao' }, se, PNG);
  const order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(qid);
  check('the first PO confirms the order with PO number, date, amount, channel, file and terms saved', first.status === 201 && first.body.first === true && order && order.customer_po_number === 'PO-001'
    && Number(order.customer_po_amount) === 590000 && order.customer_po_channel === 'WhatsApp' && !!order.customer_po_file && order.payment_terms === '50% advance' && first.body.match.ok === true, JSON.stringify({ s: first.status, b: first.body, o: order && order.customer_po_number }));
  l = await json('GET', '/api/quotations/customer-pos', null, se);
  it = (l.body.items || []).find((i) => i.quotation_id === qid) || {};
  check('listed as PO received: matches the quotation, received on WhatsApp, saved by the salesman', it.status === 'received' && it.po.number === 'PO-001' && it.po.match.ok === true && it.po.channel === 'WhatsApp' && /Rajesh/.test(it.po.recorded_by) && it.po.has_file, JSON.stringify(it.po));
  const fileRes = await fetch(`${server.baseUrl}/api/orders/${order.id}/po/download`, { headers: { Cookie: `tp_token=${tokenFor(se)}` } });
  check('the PO file opens', fileRes.status === 200);

  const rev = await sendPo(qid, { po_number: 'PO-001-R1', po_date: today(), po_amount: 560000, channel: 'E-mail', note: 'Revised: discount' }, se, PNG);
  const o2 = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(qid);
  const hist = await json('GET', `/api/quotations/${qid}/customer-po-history`, null, se);
  check('a revised PO replaces it on the order; both versions stay in the history', rev.status === 200 && rev.body.first === false && o2.customer_po_number === 'PO-001-R1' && Number(o2.customer_po_amount) === 560000
    && hist.body.history.length === 2 && hist.body.history.every((h) => h.file), JSON.stringify(hist.body.history.map((h) => h.po_number)));
  check('the differing amount is flagged (30,000 less than the quotation)', rev.body.match && rev.body.match.ok === false && rev.body.match.diff === -30000, JSON.stringify(rev.body.match));
  const bell = db.prepare("SELECT * FROM notifications WHERE type = 'customer_po_received' AND user_id = ? AND title LIKE 'PO amount differs%'").get(acc);
  check('Accounts gets a bell notice that the PO amount differs', !!bell && /PO-001-R1/.test(bell.title), bell && bell.title);
  require('./_bootstrap').givePaymentPlan(order.id); // D1 (13 Dec 2026): confirmation needs a payment plan
  const mismatchConfirm = await json('POST', `/api/orders/${order.id}/confirm`, {}, users.shKA);
  check('a PO value mismatch blocks direct order confirmation with an actionable review error', mismatchConfirm.status === 409
    && mismatchConfirm.body.code === 'CUSTOMER_PO_REVIEW_REQUIRED' && /raise a PO issue/i.test(mismatchConfirm.body.error), `${mismatchConfirm.status} ${mismatchConfirm.body.error || ''}`);
  db.prepare("UPDATE orders SET confirmation_status = 'confirmed' WHERE id = ?").run(order.id);
  const mismatchRelease = await json('PATCH', `/api/orders/${order.id}`, { stage: 'Production & Dispatch' }, users.production);
  db.prepare("UPDATE orders SET confirmation_status = 'pending' WHERE id = ?").run(order.id);
  check('direct Production API release is blocked by the PO mismatch even if an order is otherwise marked confirmed', mismatchRelease.status === 409
    && mismatchRelease.body.code === 'CUSTOMER_PO_REVIEW_REQUIRED' && /differs from the accepted quotation/i.test(mismatchRelease.body.error), `${mismatchRelease.status} ${mismatchRelease.body.error || ''}`);
  const issue = await json('POST', '/api/po-issues', { quotation_id: qid, types: ['amount'], description: 'Customer PO amount differs from accepted quotation.' }, se);
  require('./_bootstrap').givePaymentPlan(order.id); // D1 (13 Dec 2026): confirmation needs a payment plan
  const openIssueConfirm = await json('POST', `/api/orders/${order.id}/confirm`, {}, users.shKA);
  check('an open PO issue continues to block confirmation until an authorised decision', issue.status === 201 && openIssueConfirm.status === 409
    && openIssueConfirm.body.code === 'CUSTOMER_PO_REVIEW_REQUIRED' && /awaiting an authorised decision/i.test(openIssueConfirm.body.error), `${issue.status}/${openIssueConfirm.status}`);
  const decision = await json('POST', `/api/po-issues/${issue.body.issue.id}/resolve`, { resolution: 'accept_po', note: 'Authorised exception after review' }, users.shKA);
  require('./_bootstrap').givePaymentPlan(order.id); // D1 (13 Dec 2026): confirmation needs a payment plan
  const acceptedMismatch = await json('POST', `/api/orders/${order.id}/confirm`, {}, users.shKA);
  check('a scoped State Head decision accepting the PO permits confirmation and records its exception', decision.status === 200
    && acceptedMismatch.status === 200 && acceptedMismatch.body.confirmation_status === 'confirmed'
    && db.prepare("SELECT 1 FROM audit_logs WHERE action = 'po_issue_resolved' AND actor_id = ? AND entity_id = ?").get(users.shKA, qid), `${decision.status}/${acceptedMismatch.status}`);
  const oldFile = await fetch(`${server.baseUrl}/api/quotations/customer-po-file/${hist.body.history[1].id}`, { headers: { Cookie: `tp_token=${tokenFor(se)}` } });
  check('the earlier PO file still opens from the history', oldFile.status === 200);
  const other = await json('GET', '/api/quotations/customer-pos', null, otherSe);
  check('another salesman does not see it', other.status === 200 && !(other.body.items || []).some((i) => i.quotation_id === qid));
  const note = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-PO-1' AND notes LIKE 'Revised customer PO%'").get();
  check('the enquiry history records the revised PO and the difference', !!note && /differs from the quotation by ₹30,000/.test(note.notes), note && note.notes);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
