/**
 * P2 (SP-15; also exercises SP-10 and SP-14) — one end-to-end HTTP journey:
 * customer response -> revision -> re-approval -> order.
 *
 * Every step runs in sequence against one quotation on a real spawned server with an isolated
 * database. Discount limits are read from the live policy tables in that database (never
 * assumed) and printed as [policy] lines. Checks assert the desired behaviour; a failing check
 * is a defect the journey exposed. [finding] lines are observations that need a decision rather
 * than a code change.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-to-order-journey', isolate: true });

const zlib = require('zlib');
const jwt = require('jsonwebtoken');
const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const { branchForState } = require('../routes/settings');
const { getEffectiveDiscountPolicy, resolveRequiredApproverTier } = require('../services/rbac-discount-engine');

const runId = `P2JRN_${Date.now()}_${process.pid}`;
const results = [];
let baseUrl;
let server;

function check(name, passed, detail) {
  results.push({ name, passed: Boolean(passed) });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - ${detail}`);
}

const SCOPE_BY_TIER = { sales_engineer: 'self_leads_only', branch_head: 'branch_wise', state_head: 'state_wise', sales_head: 'all_india', super_admin: 'all_india' };

function addUser(label, tier, state) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const scope = SCOPE_BY_TIER[tier] || 'self_leads_only';
  const email = `${runId}-${label.replace(/\W+/g, '-').toLowerCase()}@example.invalid`;
  const id = Number(db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,1,0,?)`).run(label, email, 'test-only', role, tier, scope, state || null, state ? branchForState(state) : null, Date.now()).lastInsertRowid);
  return { id, name: label, email, role, tier, access_scope: scope, state: state || null, branch: state ? branchForState(state) : null };
}

async function call(method, route, body, user, { raw = false } = {}) {
  const headers = {};
  if (body != null) headers['Content-Type'] = 'application/json';
  if (user) headers.Cookie = `tp_token=${jwt.sign(user, SECRET, { expiresIn: '1h' })}`;
  if (!raw) headers.Accept = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, { method, headers, body: body == null ? undefined : JSON.stringify(body) });
  if (raw) return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, body: data };
}

// Same extraction as quotation-revision-pdf-portal-verification.js: inflate PDFKit streams and
// decode the hex strings inside TJ/Tj operators.
function pdfText(buf) {
  const src = buf.toString('latin1');
  const out = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length;
    const end = src.indexOf('endstream', start);
    if (end < 0) break;
    const chunk = Buffer.from(src.slice(start, end), 'latin1');
    let content;
    try { content = zlib.inflateSync(chunk).toString('latin1'); } catch (_) { content = chunk.toString('latin1'); }
    for (const op of content.match(/\[[^\]]*\]\s*TJ|<[0-9A-Fa-f]*>\s*Tj/g) || []) {
      out.push((op.match(/<([0-9A-Fa-f]*)>/g) || []).map((h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join(''));
    }
    re.lastIndex = end + 'endstream'.length; // resume after the keyword: the stream pattern also matches inside the word endstream, which skipped every other stream
  }
  return out.join('\n');
}

const quoteRow = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
const orderCount = (id) => db.prepare('SELECT COUNT(*) AS n FROM orders WHERE quote_id = ?').get(id).n;

(async () => {
  try {
    // ---------------------------------------------------------------- fixtures + live policy
    const se = addUser('Journey Sales Engineer', 'sales_engineer', 'Karnataka');
    const outsider = addUser('Journey Outsider SE', 'sales_engineer', 'Tamil Nadu');
    const leadId = db.nextSequentialId('leads', 'ENQ-');
    db.prepare(`INSERT INTO leads (id,name,phone,email,company,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(leadId, 'Journey Customer', '919876500000', `${runId}@example.invalid`, 'Journey Foods Pvt Ltd', 'Website', 'Processing Machine', 'Karnataka', 'Bengaluru', branchForState('Karnataka'), 'P2 journey', 'assigned', se.id, 4, Date.now(), Date.now());
    const now = Date.now();
    const tdId = Number(db.prepare(`INSERT INTO technical_data (lead_id, technical_input, requirement_form, status, created_at, updated_at, updated_by)
      VALUES (?, ?, ?, 'draft', ?, ?, ?)`).run(leadId, 'Journey VFFS spec', 'Journey requirement form', now, now, se.id).lastInsertRowid);

    const ctx = { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' };
    const sePolicy = getEffectiveDiscountPolicy(se, ctx);
    const seMax = Number(sePolicy.max_discount_pct) || 0;
    const v1Disc = seMax + 2;
    const v2Disc = seMax + 1;
    const routing1 = resolveRequiredApproverTier(v1Disc, { ...ctx, creatorTier: 'sales_engineer' });
    console.log(`[policy] sales_engineer max_discount_pct=${seMax} (discount_approval_policies, isolated DB); v1 discount=${v1Disc}%, v2 discount=${v2Disc}%`);
    console.log(`[policy] routing for ${v1Disc}%: required_approver_tier=${routing1.required_approver_tier}, approver max_discount_pct=${routing1.approver_max_discount_pct}`);
    const approver = addUser('Journey Approver', routing1.required_approver_tier, routing1.required_approver_tier === 'super_admin' || routing1.required_approver_tier === 'sales_head' ? null : 'Karnataka');
    const approverMax = Number(getEffectiveDiscountPolicy(approver, ctx).max_discount_pct) || 0;
    console.log(`[policy] approver tier=${approver.tier} max_discount_pct=${approverMax}`);

    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    baseUrl = server.baseUrl;

    // ---------------------------------------------------------------- 1. create above own limit
    const v1Items = [{ item_name: 'JOURNEY-V1-VFFS', quantity: 1, unit_price: 500000 }];
    const created = await call('POST', '/api/quotations', { lead_id: leadId, item: 'JOURNEY-V1-VFFS', items: v1Items, discount_pct: v1Disc, discount_reason: 'Journey: competitive pressure', valid_till: '2099-12-31' }, se);
    const qid = created.body && created.body.id;
    check('1. quote above SE limit is routed to the policy approver',
      created.status === 201 && created.body.approval_status === 'pending' && created.body.required_approver_tier === routing1.required_approver_tier && v1Disc > seMax,
      `status=${created.status} approval=${created.body.approval_status} routed=${created.body.required_approver_tier} expected=${routing1.required_approver_tier} discount=${created.body.discount_pct}% seMax=${seMax}%`);
    check('precondition: both journey discounts are within the routed approver limit', v1Disc <= approverMax && v2Disc <= approverMax, `v1=${v1Disc} v2=${v2Disc} approverMax=${approverMax}`);

    // ---------------------------------------------------------------- 2. self-approval refused, approver approves
    const selfApprove = await call('PATCH', `/api/quotations/${qid}/approval`, { status: 'approved' }, se);
    check('2a. self-approval by the Sales Engineer is refused and nothing changes',
      selfApprove.status === 403 && quoteRow(qid).approval_status === 'pending',
      `status=${selfApprove.status} approval=${quoteRow(qid).approval_status} msg=${selfApprove.body && selfApprove.body.error}`);
    const approve1 = await call('PATCH', `/api/quotations/${qid}/approval`, { status: 'approved' }, approver);
    check('2b. routed approver approves v1', approve1.status === 200 && approve1.body.approval_status === 'approved', `status=${approve1.status} approval=${approve1.body.approval_status}`);

    // ---------------------------------------------------------------- 3. send + customer opens link
    // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
    const send1 = await call('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual' }, se);
    const token = send1.body && send1.body.token;
    const open1 = await call('GET', `/q/${token}?format=json`, null, null);
    check('3. quote sent and customer opens the portal link (200, v1 lines)',
      send1.status === 201 && open1.status === 200 && (open1.body.items || []).some((i) => i.item_name === 'JOURNEY-V1-VFFS'),
      `send=${send1.status} open=${open1.status} status=${quoteRow(qid).status}`);
    check('3b. portal JSON carries no cost/margin fields', !/unit_cost|purchase_cost|margin/i.test(JSON.stringify(open1.body)), 'checked keys/values');

    // ---------------------------------------------------------------- 4. customer requests changes
    const changes = await call('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Requested changes', notes: 'Need lower price and extra film roll', channel: 'Email' }, se);
    const afterChanges = quoteRow(qid);
    check('4. "Requested changes" recorded; quote not accepted and no order',
      changes.status === 200 && afterChanges.customer_response === 'Requested changes' && !['accepted', 'won'].includes(afterChanges.status) && orderCount(qid) === 0,
      `status=${changes.status} response=${afterChanges.customer_response} quoteStatus=${afterChanges.status} orders=${orderCount(qid)}`);

    // ---------------------------------------------------------------- 5. revise v2 -> back to approval; link gated
    const v2Items = [
      { item_name: 'JOURNEY-V2-VFFS', quantity: 1, unit_price: 480000 },
      { item_name: 'JOURNEY-V2-FILM-ROLL', quantity: 2, unit_price: 15000 },
    ];
    const revise = await call('PUT', `/api/quotations/${qid}`, { items: v2Items, discount_pct: v2Disc, discount_reason: 'Journey: customer counter', change_reason: 'Customer requested changes' }, se);
    check('5a. editing the approved quote (v2, new discount) forces re-approval',
      revise.status === 200 && revise.body.version_number === 2 && revise.body.approval_status === 'pending',
      `status=${revise.status} version=${revise.body.version_number} approval=${revise.body.approval_status} discount=${revise.body.discount_pct}%`);
    check('5a2 (fix). revision with new lines and no explicit item renames the quote from the v2 lines',
      revise.body.item === 'JOURNEY-V2-VFFS + JOURNEY-V2-FILM-ROLL (x2)' && quoteRow(qid).item === revise.body.item,
      `item="${revise.body.item}"`);
    const gatedJson = await call('GET', `/q/${token}?format=json`, null, null);
    const gatedPdf = await call('GET', `/q/${token}/pdf`, null, null, { raw: true });
    check('5b. while pending, the SAME link returns 409 (page JSON and PDF)', gatedJson.status === 409 && gatedPdf.status === 409, `json=${gatedJson.status} pdf=${gatedPdf.status}`);
    const beforeAccept = JSON.stringify(quoteRow(qid));
    const gatedAccept = await call('POST', `/q/${token}/respond`, { action: 'accept' }, null);
    check('5c. customer accept while pending is refused and changes nothing',
      gatedAccept.status === 409 && JSON.stringify(quoteRow(qid)) === beforeAccept && orderCount(qid) === 0,
      `status=${gatedAccept.status} unchanged=${JSON.stringify(quoteRow(qid)) === beforeAccept}`);

    // ---------------------------------------------------------------- 6. re-approve, resend, link serves v2
    const approve2 = await call('PATCH', `/api/quotations/${qid}/approval`, { status: 'approved' }, approver);
    // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
    const send2 = await call('POST', `/api/quotations/${qid}/send`, { channel: 'Email', delivery: 'manual' }, se);
    const open2 = await call('GET', `/q/${token}?format=json`, null, null);
    const pdf2 = await call('GET', `/q/${token}/pdf`, null, null, { raw: true });
    const pdf2Text = pdf2.status === 200 ? pdfText(pdf2.buf) : '';
    check('6a. approver re-approves v2 and SE re-sends on the same token',
      approve2.status === 200 && approve2.body.approval_status === 'approved' && send2.status === 201 && send2.body.token === token,
      `approve=${approve2.status}/${approve2.body.approval_status} send=${send2.status} sameToken=${send2.body.token === token}`);
    check('6b. same link now serves v2 (JSON and portal PDF)',
      open2.status === 200 && (open2.body.items || []).some((i) => i.item_name === 'JOURNEY-V2-VFFS') && pdf2.status === 200
        && pdf2Text.includes('JOURNEY-V2-VFFS') && pdf2Text.includes(`Discount (${v2Disc}%)`) && !pdf2Text.includes('JOURNEY-V1-VFFS'),
      `json=${open2.status} pdf=${pdf2.status} pdfHasV2=${pdf2Text.includes('JOURNEY-V2-VFFS')} pdfDiscount${v2Disc}=${pdf2Text.includes(`Discount (${v2Disc}%)`)}`);
    check('6c. customer PDF contains no cost/margin strings', !/unit[_ ]cost|purchase[_ ]cost|margin/i.test(pdf2Text), 'checked');

    // ---------------------------------------------------------------- 7. accept + PO -> one order with v2 values
    const v2Quote = quoteRow(qid);
    const accept = await call('POST', `/q/${token}/respond`, { action: 'accept', notes: 'PO to follow: JRN-PO-001' }, null);
    const sideEffects = () => JSON.stringify({
      q: quoteRow(qid),
      events: db.prepare("SELECT COUNT(*) AS n FROM lead_activity_events WHERE lead_id = ? AND event_type = 'customer_responded'").get(leadId).n,
      audits: db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'quotation' AND entity_id = ?").get(qid).n,
      notifications: db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,
    });
    const beforeDup = sideEffects();
    const dupAccept = await call('POST', `/q/${token}/respond`, { action: 'accept' }, null);
    check('7a2 (fix). repeat accept before conversion is a no-op (200, already_recorded, no new rows)',
      dupAccept.status === 200 && dupAccept.body.already_recorded === true && sideEffects() === beforeDup,
      `status=${dupAccept.status} already=${dupAccept.body && dupAccept.body.already_recorded} unchanged=${sideEffects() === beforeDup}`);
    const win = await call('POST', `/api/quotations/${qid}/win`, { customer_po_number: 'JRN-PO-001', customer_po_date: '2026-10-15', payment_terms: '40/40/20' }, se);
    const orderId = win.body && win.body.order_id;
    const order = orderId ? db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) : null;
    let orderItems = [];
    try { orderItems = JSON.parse((order && order.order_items_json) || '[]').map((i) => i.item_name); } catch (_) {}
    check('7a. customer accepts via the portal (200, quote accepted)', accept.status === 200 && accept.body.status === 'accepted', `status=${accept.status} body=${accept.body && accept.body.status}`);
    check('7b. order created once with PO, quotation link and TIDS/technical handoff link',
      win.status === 200 && order && order.customer_po_number === 'JRN-PO-001' && order.quote_id === qid && order.technical_data_id === tdId && orderCount(qid) === 1,
      `win=${win.status} order=${orderId} po=${order && order.customer_po_number} quote=${order && order.quote_id} td=${order && order.technical_data_id}/${tdId}`);
    check('7c. order carries the v2 commercial values',
      order && Number(order.discount_pct) === Number(v2Quote.discount_pct) && Number(order.discount_pct) === v2Disc
        && Math.abs(Number(order.total_amount) - Number(v2Quote.total_amount)) < 0.01 && Math.abs(Number(order.net_amount) - Number(v2Quote.net_amount)) < 0.01
        && orderItems.includes('JOURNEY-V2-VFFS') && orderItems.includes('JOURNEY-V2-FILM-ROLL') && !orderItems.includes('JOURNEY-V1-VFFS'),
      `order disc=${order && order.discount_pct} total=${order && order.total_amount} items=${JSON.stringify(orderItems)} | v2 disc=${v2Quote.discount_pct} total=${v2Quote.total_amount}`);
    check('7c2 (fix). order item name is the v2 summary, not the v1 product name',
      order && order.item === v2Quote.item && !String(order.item).includes('JOURNEY-V1'), `order.item="${order && order.item}"`);
    const winAgain = await call('POST', `/api/quotations/${qid}/win`, { customer_po_number: 'JRN-PO-001' }, se);
    check('7d. repeating the conversion is idempotent (same order, no duplicate)',
      winAgain.status === 200 && winAgain.body.order_id === orderId && winAgain.body.already_exists === true && orderCount(qid) === 1,
      `status=${winAgain.status} order=${winAgain.body.order_id} already=${winAgain.body.already_exists} count=${orderCount(qid)}`);
    const beforeWonAccept = sideEffects();
    const acceptAgain = await call('POST', `/q/${token}/respond`, { action: 'accept' }, null);
    const rejectAfterWon = await call('POST', `/q/${token}/respond`, { action: 'reject' }, null);
    check('7e. repeat portal accept after conversion creates no second order', orderCount(qid) === 1, `orders=${orderCount(qid)}`);
    check('7f (fix). portal accept/reject on a won quote is refused (409); quote stays won, no new rows',
      acceptAgain.status === 409 && rejectAfterWon.status === 409 && quoteRow(qid).status === 'won' && sideEffects() === beforeWonAccept,
      `accept=${acceptAgain.status} reject=${rejectAfterWon.status} status=${quoteRow(qid).status} unchanged=${sideEffects() === beforeWonAccept}`);

    // ---------------------------------------------------------------- 8. owner sees order; outsider refused
    const ownList = await call('GET', '/api/orders', null, se);
    const ownOrder = await call('GET', `/api/orders/${orderId}`, null, se);
    const ownStages = await call('GET', `/api/orders/${orderId}/approvals`, null, se);
    const ownHandoff = await call('GET', `/api/orders/${orderId}/technical-handoff`, null, se);
    check('8a. owning SE sees the order, its stage and progress, and the technical handoff',
      ownList.status === 200 && ownList.body.some((o) => o.id === orderId) && ownOrder.status === 200 && !!ownOrder.body.stage && ownStages.status === 200 && ownHandoff.status === 200,
      `list=${ownList.status} detail=${ownOrder.status} stage=${ownOrder.body && ownOrder.body.stage} approvals=${ownStages.status} handoff=${ownHandoff.status}`);
    const outsiderCalls = {
      quote: await call('GET', `/api/quotations/${qid}`, null, outsider),
      quotePdf: await call('GET', `/api/quotations/${qid}/pdf`, null, outsider),
      sends: await call('GET', `/api/quotations/${qid}/sends`, null, outsider),
      revisions: await call('GET', `/api/quotations/${qid}/revisions`, null, outsider),
      order: await call('GET', `/api/orders/${orderId}`, null, outsider),
      approvals: await call('GET', `/api/orders/${orderId}/approvals`, null, outsider),
      handoff: await call('GET', `/api/orders/${orderId}/technical-handoff`, null, outsider),
    };
    const outsiderList = await call('GET', '/api/orders', null, outsider);
    const statuses = Object.fromEntries(Object.entries(outsiderCalls).map(([k, v]) => [k, v.status]));
    check('8b. SE from another state gets 403/404 on quote, PDF, sends, revisions, order, progress and handoff; order not listed',
      Object.values(statuses).every((s) => s === 403 || s === 404) && (outsiderList.status !== 200 || !outsiderList.body.some((o) => o.id === orderId)),
      `${JSON.stringify(statuses)} list=${outsiderList.status}`);

    // ---------------------------------------------------------------- 9. audit trail + limits
    const audits = db.prepare("SELECT action, actor_id, details FROM audit_logs WHERE entity_type = 'quotation' AND entity_id = ? ORDER BY id ASC").all(qid)
      .map((a) => ({ ...a, d: a.details ? JSON.parse(a.details) : {} }));
    const trail = audits.map((a) => `${a.action}${a.d.outcome ? `(${a.d.outcome})` : ''}${a.d.approval_status ? `[${a.d.approval_status}]` : ''}`);
    console.log(`[audit] ${trail.join(' -> ')}`);
    const expected = [
      ['submit (created, pending approval)', (a) => a.action === 'quotation_created' && a.d.approval_status === 'pending'],
      ['approve v1', (a) => a.action === 'quotation_approved' && a.actor_id === approver.id],
      ['send v1', (a) => a.action === 'quotation_sent'],
      ['customer response (Requested changes)', (a) => a.action === 'quotation_customer_response' && a.d.outcome === 'Requested changes'],
      ['revise to v2', (a) => a.action === 'quotation_revised' && a.d.new_version === 2],
      ['re-approve v2', (a) => a.action === 'quotation_approved' && a.actor_id === approver.id],
      ['send v2', (a) => a.action === 'quotation_sent'],
      ['customer accept', (a) => a.action === 'quotation_customer_response' && a.d.outcome === 'Accepted'],
      ['order creation', (a) => a.action === 'quotation_won' && a.d.order_id === orderId],
    ];
    let cursor = 0;
    const missing = [];
    for (const [label, match] of expected) {
      const idx = audits.findIndex((a, i) => i >= cursor && match(a));
      if (idx < 0) missing.push(label); else cursor = idx + 1;
    }
    check('9a. audit trail has submit, approve, send, response, revise, re-approve, send, accept, order creation in order',
      missing.length === 0, missing.length ? `missing/out of order: ${missing.join(', ')}` : 'all 9 present in order');
    const portalAcceptAudits = audits.filter((a) => a.action === 'quotation_customer_response' && a.d.outcome === 'Accepted');
    check('9d (fix). portal accept writes exactly one audit row, with no staff actor and source customer_portal',
      portalAcceptAudits.length === 1 && portalAcceptAudits[0].actor_id === null && portalAcceptAudits[0].d.source === 'customer_portal',
      `rows=${portalAcceptAudits.length} actor=${portalAcceptAudits[0] && portalAcceptAudits[0].actor_id} source=${portalAcceptAudits[0] && portalAcceptAudits[0].d.source}`);
    const approvals = db.prepare("SELECT version_number, action, approved_discount_pct, actor_id FROM quotation_discount_approvals WHERE quotation_id = ? AND action IN ('approved','approved_lower') ORDER BY id ASC").all(qid);
    check('9b. every approved discount is within the approver limit',
      approvals.length >= 2 && approvals.every((r) => Number(r.approved_discount_pct) <= approverMax),
      `${JSON.stringify(approvals.map((r) => ({ v: r.version_number, pct: r.approved_discount_pct })))} approverMax=${approverMax}`);
    check('9c. final approved_discount_pct equals the v2 discount (not v1)', Number(quoteRow(qid).approved_discount_pct) === v2Disc, `approved_discount_pct=${quoteRow(qid).approved_discount_pct}`);

    // ---------------------------------------------------------------- 10. which revision is bound
    const finalQ = quoteRow(qid);
    const finalOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const orderDetail = await call('GET', `/api/orders/${orderId}`, null, se);
    const handoffDetail = await call('GET', `/api/orders/${orderId}/technical-handoff`, null, se);
    console.log(`[binding] customer acceptance recorded on quotation ${qid}: accepted_revision=${finalQ.accepted_revision} (quote version_number=${finalQ.version_number})`);
    console.log(`[binding] order ${orderId}: accepted_revision=${finalOrder.accepted_revision}; GET /api/orders/:id -> quote_id=${orderDetail.body.quote_id} accepted_revision=${orderDetail.body.accepted_revision}; technical-handoff -> quote_id=${handoffDetail.body.quote_id} accepted_revision=${handoffDetail.body.accepted_revision}`);
    check('10a. customer acceptance records the revision it accepted (v2)', finalQ.accepted_revision === 2, `quotations.accepted_revision=${finalQ.accepted_revision}`);
    check('10b. order is bound to revision 2', finalOrder.accepted_revision === 2, `orders.accepted_revision=${finalOrder.accepted_revision}`);
    check('10c. order detail and technical-handoff responses show the revision next to the quote number',
      orderDetail.status === 200 && orderDetail.body.quote_id === qid && orderDetail.body.accepted_revision === 2
        && handoffDetail.status === 200 && handoffDetail.body.quote_id === qid && handoffDetail.body.accepted_revision === 2,
      `detail=${orderDetail.body.quote_id}/r${orderDetail.body.accepted_revision} handoff=${handoffDetail.body.quote_id}/r${handoffDetail.body.accepted_revision}`);

    // ---------------------------------------------------------------- 11. conversion gate (P2b)
    // Reproduces ORD-0002 from P2: a quote whose approval is not settled must not be accepted
    // internally or converted to an order. Same 409 rule and message as share/send/portal.
    const GATE_MSG = {
      pending: 'Quotation approval is still pending',
      clarification_requested: 'Quotation requires clarification/revision before sharing',
      rejected: 'Rejected quotations must be revised before sharing',
    };
    const gateEffects = (id) => JSON.stringify({
      q: quoteRow(id),
      lead: db.prepare('SELECT status FROM leads WHERE id = ?').get(leadId),
      events: db.prepare("SELECT COUNT(*) AS n FROM lead_activity_events WHERE lead_id = ?").get(leadId).n,
      audits: db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get().n,
      notifications: db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n,
      orders: db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,
      technical: db.prepare('SELECT COUNT(*) AS n FROM technical_data').get().n,
    });
    const newQuote = async (label, disc) => call('POST', '/api/quotations', {
      lead_id: leadId, item: label, items: [{ item_name: label, quantity: 1, unit_price: 200000 }],
      discount_pct: disc, discount_reason: disc ? 'gate test' : undefined, valid_till: '2099-12-31',
    }, se);
    const decide = async (id, state) => {
      if (state === 'clarification_requested') await call('PATCH', `/api/quotations/${id}/approval`, { status: 'clarification_requested', reason: 'gate test' }, approver);
      if (state === 'rejected') await call('PATCH', `/api/quotations/${id}/approval`, { status: 'rejected', reason: 'gate test' }, approver);
    };
    for (const state of ['pending', 'clarification_requested', 'rejected']) {
      // (a) internal "Accepted" on a quote whose approval is unsettled
      const qa1 = await newQuote(`GATE-ACC-${state}`, v1Disc);
      await decide(qa1.body.id, state);
      const beforeAcc = gateEffects(qa1.body.id);
      const acc = await call('POST', `/api/quotations/${qa1.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Phone' }, se);
      check(`11a. internal customer-response "Accepted" refused while ${state} (409, same message, zero side effects)`,
        quoteRow(qa1.body.id).approval_status === state && acc.status === 409 && acc.body.error === GATE_MSG[state] && gateEffects(qa1.body.id) === beforeAcc,
        `approval=${quoteRow(qa1.body.id).approval_status} status=${acc.status} msg="${acc.body && acc.body.error}" unchanged=${gateEffects(qa1.body.id) === beforeAcc}`);

      // (b) conversion of a quote that was accepted, then revised back into approval
      const qb = await newQuote(`GATE-WIN-${state}`, v1Disc);
      await call('PATCH', `/api/quotations/${qb.body.id}/approval`, { status: 'approved' }, approver);
      await call('POST', `/api/quotations/${qb.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Phone' }, se);
      await call('PUT', `/api/quotations/${qb.body.id}`, { items: [{ item_name: `GATE-WIN-${state}-V2`, quantity: 1, unit_price: 190000 }], discount_pct: v1Disc, discount_reason: 'gate test v2' }, se);
      await decide(qb.body.id, state);
      const row = quoteRow(qb.body.id);
      const beforeWin = gateEffects(qb.body.id);
      const winGated = await call('POST', `/api/quotations/${qb.body.id}/win`, { customer_po_number: `GATE-PO-${state}` }, se);
      check(`11b. conversion refused for an accepted quote whose approval is ${state} (409, same message, no order, zero side effects)`,
        row.status === 'accepted' && row.approval_status === state && winGated.status === 409 && winGated.body.error === GATE_MSG[state] && gateEffects(qb.body.id) === beforeWin,
        `quote status=${row.status} approval=${row.approval_status} win=${winGated.status} msg="${winGated.body && winGated.body.error}" unchanged=${gateEffects(qb.body.id) === beforeWin}`);
    }

    // Behaviour the gate must NOT change: a draft quote needing no approval, and an approved quote.
    // D-B (P17): 11c is "a draft quote needing no approval", which a hand-typed item no longer is, so the item is put on the price list at the same price (totals
    // unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('GATE-DRAFT-0PCT', 'GATE-DRAFT-0PCT', 200000, Date.now());
    const draft = await newQuote('GATE-DRAFT-0PCT', 0);
    const draftAcc = await call('POST', `/api/quotations/${draft.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Phone' }, se);
    const draftWin = await call('POST', `/api/quotations/${draft.body.id}/win`, { customer_po_number: 'GATE-PO-DRAFT' }, se);
    console.log(`[gate] draft quote (status=draft, approval_status=${draft.body.approval_status}): internal Accepted -> ${draftAcc.status}, /win -> ${draftWin.status} order=${draftWin.body && draftWin.body.order_id}`);
    check('11c. draft quote with approval not required: accept and conversion still allowed', draft.body.approval_status === 'not_required' && draftAcc.status === 200 && draftWin.status === 200 && !!draftWin.body.order_id,
      `approval=${draft.body.approval_status} accept=${draftAcc.status} win=${draftWin.status}`);
    const appr = await newQuote('GATE-APPROVED', v1Disc);
    await call('PATCH', `/api/quotations/${appr.body.id}/approval`, { status: 'approved' }, approver);
    const apprAcc = await call('POST', `/api/quotations/${appr.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Phone' }, se);
    const apprWin = await call('POST', `/api/quotations/${appr.body.id}/win`, { customer_po_number: 'GATE-PO-APPR' }, se);
    console.log(`[gate] approved quote (approval_status=${quoteRow(appr.body.id).approval_status}): internal Accepted -> ${apprAcc.status}, /win -> ${apprWin.status} order=${apprWin.body && apprWin.body.order_id}`);
    check('11d. approved quote: accept and conversion unchanged (200, one order, bound to its revision)',
      apprAcc.status === 200 && apprWin.status === 200 && !!apprWin.body.order_id && db.prepare('SELECT accepted_revision FROM orders WHERE id = ?').get(apprWin.body.order_id).accepted_revision === 1,
      `accept=${apprAcc.status} win=${apprWin.status} order=${apprWin.body && apprWin.body.order_id}`);
    const nonAccept = await newQuote('GATE-PENDING-CHANGES', v1Disc);
    const changesWhilePending = await call('POST', `/api/quotations/${nonAccept.body.id}/customer-response`, { outcome: 'Requested changes', channel: 'Phone' }, se);
    check('11e. non-accept responses (Requested changes) are still recorded while pending', changesWhilePending.status === 200, `status=${changesWhilePending.status}`);
  } catch (err) {
    check('harness execution', false, `${err.name}: ${err.message}`);
  } finally {
    if (server) await server.stop();
    try { db.close(); } catch (_) {}
    const passed = results.filter((r) => r.passed).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length ? 0 : 1;
  }
})();
