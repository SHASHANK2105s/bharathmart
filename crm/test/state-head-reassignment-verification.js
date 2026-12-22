process.env.NODE_ENV = 'test';

const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-reassignment', isolate: true });

const { db, users, password } = tb.initIsolatedDb();
let passed = 0;
let failed = 0;
const failures = [];
let ctx;
let base;

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? ` :: ${detail}` : ''}`);
    console.log(`FAIL: ${name}${detail ? ` -- ${detail}` : ''}`);
  }
}

function seedLead(id, name, state, ownerId, status = 'assigned') {
  db.prepare(`INSERT INTO leads (id, name, state, city, branch, status, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, state, state === 'Karnataka' ? 'Bengaluru' : 'Chennai', state, status, ownerId, Date.now());
}

async function login(email) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const cookie = response.headers.get('set-cookie') || '';
  return { status: response.status, token: (cookie.match(/tp_token=[^;]+/) || [''])[0].split('=').slice(1).join('=') };
}

async function request(token, path, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { cookie: `tp_token=${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}

(async () => {
  try {
    await db.stageMigrationsPromise;
    const now = Date.now();
    db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(users.rajesh);
    seedLead('SH-KA-1', 'Karnataka transfer one', 'Karnataka', users.rajesh);
    seedLead('SH-KA-2', 'Karnataka transfer two', 'Karnataka', users.rajesh);
    seedLead('SH-TN-1', 'TN-STATE-SECRET', 'Tamil Nadu', users.priya);
    // 11 Dec 2026 (owner-approved): only Sales Engineers checked in today can receive an enquiry, so the test engineers check in.
    tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer'").all().map((r) => r.id));
    ctx = await tb.startTestServer();
    base = ctx.baseUrl;

    const ka = await login('sales.karnataka.heads@technopac.com');
    const se = await login('sales.karnataka@technopac.com');
    const bh = await login('branch.karnataka@technopac.com');
    check('State Head can authenticate', ka.status === 200 && !!ka.token);
    check('Sales Engineer and Branch Head test actors can authenticate', se.status === 200 && bh.status === 200);

    // 3 Dec 2026 (State Head panel spec): the State Head does not assign by default; the Super Admin grants it as an
    // exception (per-user override of lead_assignment), after which the rules below apply.
    // 4 Dec 2026 (owner's testing sheet: "reassign SE"; then the State Head / Sales Manager rights swap): the State Head now
    // reassigns by default; the Super Admin can still switch it off per person - proved with a View-only override.
    db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V'] }), users.shKA);
    const refused = await request(ka.token, '/api/state-panel/reassign', 'POST', { lead_id: 'SH-KA-1', owner_id: users.seKA, reason: 'try' });
    check('the Super Admin can switch reassignment off for a State Head (403)', refused.status === 403, String(refused.status));
    db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), users.shKA);
    const candidates = await request(ka.token, '/api/state-panel/assignment-candidates');
    check('candidate list contains active Karnataka colleagues', candidates.status === 200 && candidates.data.candidates.some((u) => u.id === users.seKA));
    check('candidate list excludes colleagues from other states', candidates.status === 200 && !candidates.data.candidates.some((u) => u.id === users.seTN));
    const list = await request(ka.token, '/api/state-panel/manageable-enquiries');
    check('manageable list includes the State Head state only', list.status === 200 && list.data.enquiries.some((l) => l.id === 'SH-KA-1') && !list.data.enquiries.some((l) => l.id === 'SH-TN-1'));
    check('inactive employee enquiries are identified for transfer', list.status === 200 && list.data.enquiries.find((l) => l.id === 'SH-KA-1')?.owner_active === 0);

    const missingReason = await request(ka.token, '/api/state-panel/reassign', 'POST', { lead_id: 'SH-KA-1', owner_id: users.seKA });
    check('reassignment requires an audit reason', missingReason.status === 400);
    const outOfState = await request(ka.token, '/api/state-panel/reassign', 'POST', { lead_id: 'SH-TN-1', owner_id: users.seKA, reason: 'Keep coverage local' });
    check('cross-state lead reassignment is refused', outOfState.status === 403);
    const crossStateOwner = await request(ka.token, '/api/state-panel/reassign', 'POST', { lead_id: 'SH-KA-1', owner_id: users.seTN, reason: 'Keep coverage local' });
    check('cross-state owner assignment is refused', crossStateOwner.status === 400);

    const bulk = await request(ka.token, '/api/state-panel/reassign-bulk', 'POST', {
      lead_ids: ['SH-KA-1', 'SH-KA-2'], owner_id: users.seKA, reason: 'Cover departed colleague workload',
    });
    check('bulk reassignment moves open leads to an active colleague', bulk.status === 200 && bulk.data.reassigned === 2);
    check('notification helper confirms both new owners were notified', bulk.status === 200 && bulk.data.notification_failures === 0);
    const moved = db.prepare("SELECT COUNT(*) AS n FROM leads WHERE id IN ('SH-KA-1','SH-KA-2') AND owner_id = ?").get(users.seKA).n;
    check('both lead owners changed in the database', moved === 2);
    // 10 Dec 2026: since Inside Sales Batch 5 the history row keeps a code in `reason` (manual_reassign) and the
    // typed reason in `detail`; both are checked.
    const assignments = db.prepare("SELECT COUNT(*) AS n FROM assignment_history WHERE lead_id IN ('SH-KA-1','SH-KA-2') AND actor_id = ? AND reason = 'manual_reassign' AND detail = ?").get(users.shKA, 'Cover departed colleague workload').n;
    check('each transferred lead has an assignment-history row', assignments === 2);
    const audits = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE actor_id = ? AND action = 'lead_reassigned' AND entity_id IN ('SH-KA-1','SH-KA-2')").get(users.shKA).n;
    check('each transferred lead has an audit event', audits === 2);
    const notifications = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'new_enquiry' AND user_id = ? AND lead_id IN ('SH-KA-1','SH-KA-2')").get(users.seKA).n;
    check('one new-owner notification exists per transferred enquiry', notifications === 2);

    const forbiddenEngineer = await request(se.token, '/api/state-panel/reassign-bulk', 'POST', { lead_ids: ['SH-KA-1'], owner_id: users.seKA, reason: 'No authority' });
    const forbiddenBranchHead = await request(bh.token, '/api/state-panel/reassign-bulk', 'POST', { lead_ids: ['SH-KA-1'], owner_id: users.seKA, reason: 'No authority' });
    check('Sales Engineers cannot use State Head reassignment actions', forbiddenEngineer.status === 403);
    check('Branch Heads cannot use State Head reassignment actions', forbiddenBranchHead.status === 403);

    const panelEndpoints = [
      'overview', 'sales-overview', 'workload', 'alerts', 'pending', 'team', 'pipeline', 'service',
      'workforce', 'quotations', 'orders', 'pre-sales', 'activity', 'response', 'reminders', 'amc',
      'technical-approvals', 'notifications', 'attendance', 'outcomes', 'sources', 'communication',
      'rewards', 'escalations',
    ];
    let endpointsPassed = true;
    for (const endpoint of panelEndpoints) {
      const response = await request(ka.token, `/api/state-panel/${endpoint}`);
      const body = JSON.stringify(response.data || {});
      if (response.status !== 200 || body.includes('TN-STATE-SECRET')) endpointsPassed = false;
    }
    check('all state-panel read endpoints return successfully without other-state marker', endpointsPassed, 'see endpoint responses in isolation if this assertion fails');
    const directOtherLead = await request(ka.token, '/api/leads/SH-TN-1');
    check('direct lead lookup refuses another state', [403, 404].includes(directOtherLead.status));
    const leadList = await request(ka.token, '/api/leads?state=Tamil%20Nadu&limit=500');
    check('lead list query cannot widen State Head scope', leadList.status === 200 && !JSON.stringify(leadList.data).includes('TN-STATE-SECRET'));

    const deniedAllStates = await request(ka.token, '/api/state-panel/all');
    check('State Head cannot access the all-state summary endpoint', deniedAllStates.status === 403);
    const priceWrite = await request(ka.token, '/api/settings/price-list', 'POST', {});
    const matrixWrite = await request(ka.token, '/api/settings/rbac-matrix', 'PUT', {});
    const discountPolicyWrite = await request(ka.token, '/api/settings/discount-policies', 'POST', {});
    const settingsWrite = await request(ka.token, '/api/settings/approval-sla', 'PUT', {});
    check('State Head cannot change company price list', priceWrite.status === 403);
    check('State Head cannot change the permission matrix', matrixWrite.status === 403);
    check('State Head cannot change discount policies', discountPolicyWrite.status === 403);
    check('State Head cannot change system settings', settingsWrite.status === 403);
  } catch (error) {
    check('suite completed without an exception', false, error.message);
  } finally {
    console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
    if (failures.length) failures.forEach((failure) => console.log(`FAIL: ${failure}`));
    try { await db.stageMigrationsPromise; } catch (error) { failed++; console.log(`FAIL: migrations before close: ${error.message}`); }
    try { if (ctx) await ctx.stop(); } catch {}
    try { db.close(); } catch {}
    process.exitCode = failed ? 1 : 0;
  }
})();
