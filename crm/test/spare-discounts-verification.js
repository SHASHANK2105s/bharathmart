'use strict';

const tb = require('./_bootstrap');
tb.setup({ name: 'spare-discounts', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seedDemoCatalog } = require('../services/spare-discounts');

let server;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
};
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({
    id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier,
    access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
};
async function api(method, route, body, uid) {
  const headers = { Cookie: `tp_token=${tokenFor(uid)}` };
  const options = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`${server.baseUrl}/api${route}`, options);
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const se = users.serviceKA;
  const otherSe = users.serviceTN;
  const stateHead = users.shKA;
  const otherStateHead = users.shTN;
  const superAdmin = users.admin;
  const part = seedDemoCatalog()[0];

  db.prepare(`INSERT INTO leads
    (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-SD-1','Ravi Foods','Ravi Foods Pvt','9876501201','Karnataka','Mysuru','Karnataka','Service','Packing Machine','won',?,?)`)
    .run(se, now);
  db.prepare(`INSERT INTO service_complaints
    (id,name,company,phone,state,city,product,complaint,status,priority,owner_id,lead_id,logged_by,created_at,updated_at)
    VALUES ('SC-SD-1','Ravi Foods','Ravi Foods Pvt','9876501201','Karnataka','Mysuru','Packing Machine','Seal needs replacement','in_progress','normal',?,'ENQ-SD-1',?,?,?)`)
    .run(se, se, now, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const policy = await api('GET', '/spare-discounts/policy', undefined, se);
  const catalog = await api('GET', '/spare-discounts/catalog', undefined, se);
  check('service engineer sees the editable workflow limits and demo-only catalog', policy.status === 200
    && policy.body.engineer_max_pct === 3 && policy.body.state_head_max_pct === 6
    && catalog.status === 200 && catalog.body.demo_only === true && catalog.body.parts.length === 3,
  `${policy.status} ${catalog.status}`);
  const protectedCatalog = await api('GET', '/spare-discounts/catalog', undefined, stateHead);
  check('other roles cannot browse the demo offer catalog', protectedCatalog.status === 403, String(protectedCatalog.status));

  const unauthorized = await api('POST', '/spare-discounts/requests', {
    service_complaint_id: 'SC-SD-1', part_id: part.id, qty: 1, requested_discount_pct: 5, reason: 'Customer requested a lower price',
  }, users.rajesh);
  check('only the Service Engineer may create a spare discount request', unauthorized.status === 403, String(unauthorized.status));

  const selfOffer = await api('POST', '/spare-discounts/requests', {
    service_complaint_id: 'SC-SD-1', part_id: part.id, qty: 1, requested_discount_pct: 3, reason: 'Customer accepted an engineer-authorized offer',
  }, se);
  check('a request within the 3% engineer limit becomes an immediate engineer offer', selfOffer.status === 201
    && selfOffer.body.status === 'engineer_offer' && selfOffer.body.offered_discount_pct === 3,
  `${selfOffer.status} ${selfOffer.body && selfOffer.body.status}`);

  const first = await api('POST', '/spare-discounts/requests', {
    service_complaint_id: 'SC-SD-1', part_id: part.id, qty: 2, requested_discount_pct: 5.5, reason: 'Customer asked for a bulk-purchase discount',
  }, se);
  check('request stores requester identity and routes over-3% to State Head', first.status === 201
    && first.body.status === 'pending_state_head' && first.body.requester_name === 'Test Service Engineer'
    && first.body.requested_discount_pct === 5.5, `${first.status} ${first.body && first.body.status}`);
  const stockAfterRequest = db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(part.id).stock_qty;
  check('customer discount request does not reserve or consume inventory', stockAfterRequest === part.stock_qty, String(stockAfterRequest));

  const stateHeadQueue = await api('GET', '/spare-discounts/requests', undefined, stateHead);
  const otherStateQueue = await api('GET', '/spare-discounts/requests', undefined, otherStateHead);
  check('request appears only in the matching State Head queue', stateHeadQueue.status === 200
    && stateHeadQueue.body.some((r) => r.id === first.body.id) && otherStateQueue.body.length === 0,
  `${stateHeadQueue.body.length}/${otherStateQueue.body.length}`);
  const wrongStateDecision = await api('POST', `/spare-discounts/requests/${first.body.id}/state-head-decision`, {
    decision: 'approve', approved_discount_pct: 5.5, note: 'Approved for this customer',
  }, otherStateHead);
  const overLimitDecision = await api('POST', `/spare-discounts/requests/${first.body.id}/state-head-decision`, {
    decision: 'approve', approved_discount_pct: 6.5, note: 'Requested an excessive discount',
  }, stateHead);
  check('State Head scope and the captured 6% approval limit are enforced', wrongStateDecision.status === 403 && overLimitDecision.status === 400,
    `${wrongStateDecision.status}/${overLimitDecision.status}`);
  const stateDecision = await api('POST', `/spare-discounts/requests/${first.body.id}/state-head-decision`, {
    decision: 'approve', approved_discount_pct: 5.5, note: 'Approved within State Head authority',
  }, stateHead);
  check('State Head approval is visible to the original engineer', stateDecision.status === 200
    && stateDecision.body.status === 'state_head_approved' && stateDecision.body.state_head_name === 'Karnataka State Head',
  `${stateDecision.status} ${stateDecision.body && stateDecision.body.status}`);

  const wrongRequester = await api('POST', `/spare-discounts/requests/${first.body.id}/customer-response`, {
    response: 'accepted',
  }, otherSe);
  const escalation = await api('POST', `/spare-discounts/requests/${first.body.id}/customer-response`, {
    response: 'asks_more', requested_discount_pct: 8, note: 'Customer needs a higher discount to proceed',
  }, se);
  check('only the original engineer can escalate the customer response to Super Admin', wrongRequester.status === 403
    && escalation.status === 200 && escalation.body.status === 'pending_super_admin'
    && escalation.body.offered_discount_pct === 5.5,
  `${wrongRequester.status}/${escalation.status}`);

  const approvals = await api('GET', '/admin/approvals', undefined, superAdmin);
  const queueItem = (approvals.body.items || []).find((item) => item.type === 'spare_discount' && item.id === first.body.id);
  const today = await api('GET', '/admin/today', undefined, superAdmin);
  const todayItem = ((today.body.approvals && today.body.approvals.items) || []).find((item) => item.kind === 'spare_discount' && item.id === first.body.id);
  check('Super Admin approvals and Today queue identify the original requester', !!queueItem
    && queueItem.requester === 'Test Service Engineer' && !!todayItem && todayItem.requester === 'Test Service Engineer',
  `${approvals.status}/${today.status}`);

  const noDecisionNote = await api('POST', `/spare-discounts/requests/${first.body.id}/super-admin-decision`, {
    decision: 'approve', approved_discount_pct: 7.5, note: '',
  }, superAdmin);
  const finalDecision = await api('POST', `/spare-discounts/requests/${first.body.id}/super-admin-decision`, {
    decision: 'approve', approved_discount_pct: 7.5, note: 'Approved as an exception for retention',
  }, superAdmin);
  check('Super Admin requires a decision note and can approve within the configured maximum', noDecisionNote.status === 400
    && finalDecision.status === 200 && finalDecision.body.status === 'super_admin_approved'
    && finalDecision.body.offered_discount_pct === 7.5,
  `${noDecisionNote.status}/${finalDecision.status}`);
  const engineerRequests = await api('GET', '/spare-discounts/requests', undefined, se);
  const resolved = engineerRequests.body.find((r) => r.id === first.body.id);
  check('decision and audit history return to the requesting Service Engineer', !!resolved
    && resolved.requester_name === 'Test Service Engineer'
    && resolved.events.some((event) => event.event_type === 'super_admin_approved' && event.actor_name === 'Test Super Admin')
    && db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE entity_type = 'spare_discount_request' AND user_id = ?").get(se).n >= 2,
  resolved && resolved.events.map((event) => event.event_type).join(','));

  const accepted = await api('POST', `/spare-discounts/requests/${first.body.id}/customer-response`, { response: 'accepted' }, se);
  const selfAccepted = await api('POST', `/spare-discounts/requests/${selfOffer.body.id}/customer-response`, { response: 'accepted' }, se);
  const badPolicy = await api('PUT', '/spare-discounts/policy', {
    engineer_max_pct: 7, state_head_max_pct: 6, super_admin_max_pct: 100,
  }, superAdmin);
  const savedPolicy = await api('PUT', '/spare-discounts/policy', {
    engineer_max_pct: 2, state_head_max_pct: 5, super_admin_max_pct: 8,
  }, superAdmin);
  check('engineer offers can be accepted; Super Admin can edit ordered limits', accepted.status === 200
    && accepted.body.status === 'customer_accepted' && selfAccepted.status === 200 && selfAccepted.body.status === 'customer_accepted'
    && badPolicy.status === 400 && savedPolicy.status === 200
    && savedPolicy.body.engineer_max_pct === 2 && savedPolicy.body.state_head_max_pct === 5,
  `${accepted.status}/${badPolicy.status}/${savedPolicy.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
