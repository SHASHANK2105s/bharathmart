'use strict';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const {
  TEST_JWT_SECRET, setup, initIsolatedDb, startTestServer, summary,
} = require('./_bootstrap');

setup({ name: 'workflow-extensions', env: { SEED_DEMO_USERS: 'false' } });
const { db, users } = initIsolatedDb();

function insertUser({ name, email, tier, access_scope, state = null, branch = null }) {
  const info = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES (?,?,'test-only-hash','staff',?,?,?, ?,1,0,'Active',?)`)
    .run(name,email,tier,access_scope,state,branch,Date.now());
  return Number(info.lastInsertRowid);
}

const serviceManagerId = insertUser({ name: 'Isolated Service Manager', email: 'workflow-service-manager@test.invalid', tier: 'service_manager', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' });
const marketingManagerId = insertUser({ name: 'Isolated Marketing Manager', email: 'workflow-marketing-manager@test.invalid', tier: 'marketing_manager', access_scope: 'all_india' });
const belowLimitManagerId = insertUser({ name: 'Below Limit Manager', email: 'workflow-below-limit@test.invalid', tier: 'service_manager', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' });
const atLimitManagerId = insertUser({ name: 'At Limit Manager', email: 'workflow-at-limit@test.invalid', tier: 'service_manager', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' });
const aboveLimitManagerId = insertUser({ name: 'Above Limit Manager', email: 'workflow-above-limit@test.invalid', tier: 'service_manager', access_scope: 'state_wise', state: 'Karnataka', branch: 'Karnataka' });
db.prepare('UPDATE users SET financial_approval_limit=? WHERE id=?').run(1858.49, belowLimitManagerId);
db.prepare('UPDATE users SET financial_approval_limit=? WHERE id=?').run(1858.5, atLimitManagerId);
db.prepare('UPDATE users SET financial_approval_limit=? WHERE id=?').run(1858.51, aboveLimitManagerId);

const actorIds = {
  admin: users.admin,
  serviceEngineer: users.serviceKA,
  serviceManager: serviceManagerId,
  marketingManager: marketingManagerId,
  belowLimitManager: belowLimitManagerId,
  atLimitManager: atLimitManagerId,
  aboveLimitManager: aboveLimitManagerId,
  outOfScopeEngineer: users.serviceTN,
};

function cookieFor(userId) {
  return `tp_token=${jwt.sign({ id: userId }, TEST_JWT_SECRET, { expiresIn: '1h' })}`;
}

async function api(baseUrl, path, { actor, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      ...(actor ? { Cookie: cookieFor(actor) } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
}

async function run() {
  const server = await startTestServer();
  try {
    const now = Date.now();
    for (const path of ['/service-estimates', '/field-routes', '/expenses/policy-rates', '/marketing/calendar']) {
      const unauthenticated = await api(server.baseUrl, path);
      assert.equal(unauthenticated.response.status, 401, `${path} must require authentication`);
    }
    db.prepare(`INSERT INTO service_complaints
      (id,name,phone,state,city,complaint,priority,status,owner_id,logged_by,created_at,updated_at)
      VALUES ('SC-WF-0001','Workflow Customer','9000000001','Karnataka','Bengaluru','Machine belt failure','normal','assigned',?,?,?,?)`)
      .run(actorIds.serviceEngineer, actorIds.admin, now, now);

    // Estimate creation, scoped manager approval, PDF gating, and access isolation.
    let result = await api(server.baseUrl, '/service-estimates', {
      actor: actorIds.serviceEngineer, method: 'POST',
      body: { complaint_id: 'SC-WF-0001', tax_rate: 18, discount_pct: 10, items: [
        { item_type: 'part', description: 'Replacement belt', quantity: 2, unit_price: 500 },
        { item_type: 'labour', description: 'On-site labour', quantity: 1, unit_price: 750 },
      ] },
    });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    const estimateId = result.data.id;
    assert.equal(result.data.status, 'pending_approval');
    assert.equal(result.data.parts_subtotal, 1000);
    assert.equal(result.data.labour_subtotal, 750);
    assert.equal(result.data.total_amount, 1858.5);
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/pdf`, { actor: actorIds.serviceEngineer });
    assert.equal(result.response.status, 409, 'PDF must remain gated before manager approval');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/decision`, { actor: actorIds.serviceEngineer, method: 'POST', body: { decision: 'approved' } });
    assert.equal(result.response.status, 403, 'service engineer cannot approve their own estimate');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/decision`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'approved', notes: 'Rates checked' } });
    assert.equal(result.response.status, 409, 'coverage of the machine is unknown: not chargeable without the written confirmation of the manager (20 Dec 2026)');
    assert.equal(result.data.code, 'COVERAGE_NOT_VERIFIED');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/decision`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'approved', notes: 'Rates checked', coverage_confirmed: true } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'approved');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/pdf`, { actor: actorIds.serviceManager });
    assert.equal(result.response.status, 200);
    assert.match(result.response.headers.get('content-type') || '', /application\/pdf/);
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'accepted' } });
    assert.equal(result.response.status, 409, 'an estimate must be sent before customer acceptance');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/status`, { actor: actorIds.outOfScopeEngineer, method: 'PATCH', body: { status: 'sent' } });
    assert.equal(result.response.status, 403, 'out-of-scope user cannot change estimate status');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'sent' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'sent');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'accepted' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'accepted');
    assert.equal(db.prepare('SELECT status FROM service_repair_estimates WHERE id=?').get(estimateId).status, 'accepted', 'accepted status must persist');
    result = await api(server.baseUrl, `/service-estimates/${estimateId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'accepted' } });
    assert.equal(result.response.status, 409, 'duplicate terminal status request must be rejected');

    for (const [actor, expectedStatus] of [[actorIds.belowLimitManager, 403], [actorIds.atLimitManager, 200], [actorIds.aboveLimitManager, 200]]) {
      const created = await api(server.baseUrl, '/service-estimates', {
        actor: actorIds.serviceEngineer, method: 'POST',
        body: { complaint_id: 'SC-WF-0001', tax_rate: 18, discount_pct: 10, items: [
          { item_type: 'part', description: 'Replacement belt', quantity: 2, unit_price: 500 },
          { item_type: 'labour', description: 'On-site labour', quantity: 1, unit_price: 750 },
        ] },
      });
      assert.equal(created.response.status, 201);
      const decision = await api(server.baseUrl, `/service-estimates/${created.data.id}/decision`, { actor, method: 'POST', body: { decision: 'approved', notes: 'Limit check', coverage_confirmed: true } });
      assert.equal(decision.response.status, expectedStatus, JSON.stringify(decision.data));
      if (expectedStatus === 403) assert.equal(decision.data.code, 'FINANCIAL_APPROVAL_LIMIT_EXCEEDED');
      else assert.equal(decision.data.status, 'approved');
    }

    const declinedEstimate = await api(server.baseUrl, '/service-estimates', {
      actor: actorIds.serviceEngineer, method: 'POST',
      body: { complaint_id: 'SC-WF-0001', items: [{ item_type: 'part', description: 'Test part', quantity: 1, unit_price: 100 }] },
    });
    assert.equal(declinedEstimate.response.status, 201);
    result = await api(server.baseUrl, `/service-estimates/${declinedEstimate.data.id}/decision`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'approved', notes: 'Warranty is over', coverage_confirmed: true } });
    assert.equal(result.response.status, 200);
    result = await api(server.baseUrl, `/service-estimates/${declinedEstimate.data.id}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'sent' } });
    assert.equal(result.response.status, 200);
    result = await api(server.baseUrl, `/service-estimates/${declinedEstimate.data.id}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'declined' } });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.status, 'declined');
    result = await api(server.baseUrl, `/service-estimates/${declinedEstimate.data.id}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'sent' } });
    assert.equal(result.response.status, 409, 'declined estimate cannot be reopened');
    result = await api(server.baseUrl, `/service-estimates?complaint_id=SC-WF-0001`, { actor: actorIds.outOfScopeEngineer });
    assert.equal(result.response.status, 403, 'out-of-scope staff cannot read customer estimates');

    // Date-wise route plan with a complaint link, stop transitions and owner scope.
    const routeDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    result = await api(server.baseUrl, '/field-routes', {
      actor: actorIds.serviceEngineer, method: 'PUT',
      body: { route_date: routeDate, owner_id: actorIds.serviceEngineer, stops: [
        { complaint_id: 'SC-WF-0001', planned_time: '10:30', purpose: 'Inspect the belt assembly' },
      ] },
    });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    const routeId = result.data.id;
    const stopId = result.data.stops[0].id;
    assert.equal(result.data.stops[0].customer_name, 'Workflow Customer');
    result = await api(server.baseUrl, `/field-routes/${routeId}/stops/${stopId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'in_progress' } });
    assert.equal(result.response.status, 409, 'visits cannot start before route approval');
    result = await api(server.baseUrl, `/field-routes/${routeId}/submit`, { actor: actorIds.serviceEngineer, method: 'POST', body: {} });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.status, 'pending_approval');
    result = await api(server.baseUrl, `/field-routes/${routeId}/review`, { actor: actorIds.serviceEngineer, method: 'POST', body: { decision: 'approved' } });
    assert.equal(result.response.status, 403, 'assignee cannot self-approve');
    result = await api(server.baseUrl, `/field-routes/${routeId}/review`, { actor: actorIds.outOfScopeEngineer, method: 'POST', body: { decision: 'approved' } });
    assert.equal(result.response.status, 403, 'out-of-scope employee cannot approve');
    result = await api(server.baseUrl, `/field-routes/${routeId}/review`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'approved', comments: 'Route and customer sequence reviewed.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'approved');
    result = await api(server.baseUrl, `/field-routes/${routeId}/review`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'approved' } });
    assert.equal(result.response.status, 409, 'duplicate approval request must be rejected');
    result = await api(server.baseUrl, `/field-routes/${routeId}/history`, { actor: actorIds.serviceEngineer });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.some((entry) => entry.action === 'field_route_plan_approved' && entry.actor_id === actorIds.serviceManager));
    const rejectionDateValue = new Date(`${routeDate}T12:00:00.000Z`);
    rejectionDateValue.setUTCDate(rejectionDateValue.getUTCDate() + 1);
    const rejectionDate = rejectionDateValue.toISOString().slice(0, 10);
    result = await api(server.baseUrl, '/field-routes', {
      actor: actorIds.serviceManager, method: 'PUT',
      body: { route_date: rejectionDate, owner_id: actorIds.serviceEngineer, stops: [
        { complaint_id: 'SC-WF-0001', planned_time: '11:30', purpose: 'Second review route' },
      ] },
    });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    const rejectedRouteId = result.data.id;
    result = await api(server.baseUrl, `/field-routes/${rejectedRouteId}/submit`, { actor: actorIds.serviceManager, method: 'POST', body: {} });
    assert.equal(result.response.status, 200);
    result = await api(server.baseUrl, `/field-routes/${rejectedRouteId}/review`, { actor: actorIds.serviceManager, method: 'POST', body: { decision: 'rejected', comments: 'Please reorder the customer visits.' } });
    assert.equal(result.response.status, 403, 'route creator cannot approve or reject their own plan');
    result = await api(server.baseUrl, `/field-routes/${rejectedRouteId}/review`, { actor: actorIds.admin, method: 'POST', body: { decision: 'rejected', comments: 'Please reorder the customer visits.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'rejected');
    result = await api(server.baseUrl, `/field-routes/${rejectedRouteId}/history`, { actor: actorIds.serviceEngineer });
    assert.ok(result.data.some((entry) => entry.action === 'field_route_plan_rejected' && entry.details.comments === 'Please reorder the customer visits.'));
    result = await api(server.baseUrl, `/field-routes/${routeId}/stops/${stopId}/status`, { actor: actorIds.outOfScopeEngineer, method: 'PATCH', body: { status: 'in_progress' } });
    assert.equal(result.response.status, 403);
    result = await api(server.baseUrl, `/field-routes/${routeId}/stops/${stopId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'in_progress' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    result = await api(server.baseUrl, `/field-routes/${routeId}/stops/${stopId}/status`, { actor: actorIds.serviceEngineer, method: 'PATCH', body: { status: 'completed', outcome: 'Belt replaced; monitor tension next visit.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'completed');

    // Effective dated expenses policy, per-km and cumulative daily caps, receipt flag, approval.
    result = await api(server.baseUrl, '/expenses/policy-rates', {
      actor: actorIds.admin, method: 'POST',
      body: { category: 'Fuel', employee_tier: 'service_engineer', per_km_rate: 15, daily_cap: 400, receipt_threshold: 100, effective_from: routeDate },
    });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    const expenseBody = { visit_date: routeDate, category: 'Fuel', amount: 700, distance_km: 30, route_start: 'Bengaluru', route_destination: 'Customer site' };
    result = await api(server.baseUrl, '/expenses', { actor: actorIds.serviceEngineer, method: 'POST', body: expenseBody });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    assert.equal(result.data.allowed_amount, 400);
    assert.equal(result.data.policy_status, 'review_required');
    assert.match(result.data.policy_message, /Receipt required/);
    const firstExpenseId = result.data.id;
    result = await api(server.baseUrl, '/expenses', { actor: actorIds.serviceEngineer, method: 'POST', body: { ...expenseBody, amount: 50 } });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    assert.equal(result.data.allowed_amount, 0, 'daily cap cannot be evaded by splitting a claim');
    result = await api(server.baseUrl, `/expenses/${firstExpenseId}/status`, { actor: actorIds.admin, method: 'PATCH', body: { status: 'approved', notes: 'Reviewed in isolated test' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'approved');

    // Content calendar, campaign association, reviewer-only decision, and append-only audit history.
    db.prepare(`INSERT INTO marketing_campaigns (id,title,channel,requested_by,status,created_at)
      VALUES ('MKT-WF-001','Workflow campaign','Social Media',?,'approved',?)`).run(actorIds.admin, now);
    result = await api(server.baseUrl, '/marketing/calendar', {
      actor: actorIds.admin, method: 'POST',
      body: { title: 'Product launch creative', channel: 'Social Media', content_type: 'post', campaign_id: 'MKT-WF-001', reviewer_id: actorIds.marketingManager, scheduled_at: `${routeDate}T14:00`, creative_url: 'https://example.invalid/creative', copy_text: 'Product announcement draft.' },
    });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    const contentId = result.data.id;
    assert.equal(result.data.campaign_title, 'Workflow campaign');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/submit`, { actor: actorIds.admin, method: 'POST', body: {} });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'pending_approval');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/review`, { actor: actorIds.admin, method: 'POST', body: { decision: 'approved' } });
    assert.equal(result.response.status, 403, 'content owner cannot approve own creative');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/review`, { actor: actorIds.marketingManager, method: 'POST', body: { decision: 'approved', comments: 'Brand and product details approved.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'approved');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/publish`, { actor: actorIds.admin, method: 'POST', body: {} });
    assert.equal(result.response.status, 400, 'the live link is required (Digital Marketing rule of 5 Dec 2026)');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/publish`, { actor: actorIds.admin, method: 'POST', body: { published_url: 'https://example.invalid/post/1' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'published');
    result = await api(server.baseUrl, `/marketing/calendar/${contentId}/history`, { actor: actorIds.marketingManager });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.length >= 4, 'create, submit, review and publish events should be retained');

    result = await api(server.baseUrl, '/marketing/calendar', {
      actor: actorIds.admin, method: 'POST',
      body: { title: 'Rejected creative test', channel: 'Social Media', content_type: 'post', reviewer_id: actorIds.marketingManager, scheduled_at: `${routeDate}T15:00` },
    });
    assert.equal(result.response.status, 201, JSON.stringify(result.data));
    const rejectedContentId = result.data.id;
    result = await api(server.baseUrl, `/marketing/calendar/${rejectedContentId}/submit`, { actor: actorIds.admin, method: 'POST', body: {} });
    assert.equal(result.response.status, 200);
    result = await api(server.baseUrl, `/marketing/calendar/${rejectedContentId}/review`, { actor: actorIds.marketingManager, method: 'POST', body: { decision: 'rejected', comments: 'The submitted content needs correction.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.status, 'rejected');
    assert.equal(db.prepare('SELECT status FROM marketing_content_calendar WHERE id=?').get(rejectedContentId).status, 'rejected', 'creative rejection must persist');

    // Public feedback works for a complaint without a lead, rejects bad ratings and is one-time.
    const feedbackModule = require('../routes/feedback');
    assert.equal(feedbackModule.requestFeedback('service_completed', 'service_complaint', 'SC-WF-0001', null), true);
    const feedback = db.prepare("SELECT * FROM feedback_requests WHERE entity_type='service_complaint' AND entity_id='SC-WF-0001'").get();
    assert.equal(feedback.lead_id, null);
    result = await api(server.baseUrl, `/feedback/public/${feedback.public_token}`);
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    assert.equal(result.data.customer_name, 'Workflow Customer');
    result = await api(server.baseUrl, `/feedback/public/${feedback.public_token}`, { method: 'POST', body: { rating: 6, comment: 'invalid' } });
    assert.equal(result.response.status, 400);
    result = await api(server.baseUrl, `/feedback/public/${feedback.public_token}`, { method: 'POST', body: { rating: 3, comment: 'Service was completed.' } });
    assert.equal(result.response.status, 200, JSON.stringify(result.data));
    result = await api(server.baseUrl, `/feedback/public/${feedback.public_token}`, { method: 'POST', body: { rating: 4 } });
    assert.equal(result.response.status, 409);

    // Restart against the same isolated database to exercise additive-schema idempotency and
    // prove that workflow records survive a process restart.
    await server.stop();
    const restartedServer = await startTestServer();
    try {
      result = await api(restartedServer.baseUrl, `/field-routes?date=${routeDate}`, { actor: actorIds.serviceEngineer });
      assert.equal(result.response.status, 200, JSON.stringify(result.data));
      assert.equal(result.data.stops[0].status, 'completed');
      assert.equal(restartedServer.logs.some((line) => /migrations are pending/i.test(line)), false, 'repeat startup should not rerun completed migrations');
    } finally {
      await restartedServer.stop();
    }

    const resultSummary = {
      ok: true,
      isolatedDb: true,
      checks: [
        'service estimate calculations, financial limits, approval, status transitions and PDF gating',
        'route planning, approval, rejection, audit history, complaint association, stop transitions and scope',
        'effective-dated expense policy, daily cap, receipt flag and approval',
        'marketing calendar, campaign association, reviewer approval and audit history',
        'public unlinked-complaint feedback, rating validation and one-time submission',
        'repeat server startup on the same isolated database without rerunning completed migrations',
      ],
    };
    console.log(JSON.stringify(summary(resultSummary), null, 2));
  } finally {
    await server.stop();
  }
}

run().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
