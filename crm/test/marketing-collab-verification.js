'use strict';
/**
 * Marketing team collaboration (owner plan item 5, 4 Nov 2026), services/marketing-collab.js:
 *   T  team board: executives post updates; only a manager posts an announcement and pins
 *   C  discussion thread on a campaign and a content item; counts shown in the panel data
 *   B  budget increase: asked with a reason on an approved / running campaign; decided by a manager, never by the
 *      person who asked; approval raises the approved budget; one pending request at a time; Super Admin told
 *   R  reminders: content due within a day and not submitted -> owner; waiting more than a day -> reviewer
 *   X  people outside marketing cannot use it
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'marketing-collab', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const now = Date.now();
    const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
    const MGR = U.run('Marketing Manager', 'mktmgr@technopac.test', 'marketing_manager', now).lastInsertRowid;
    const MGR2 = U.run('Second Manager', 'mktmgr2@technopac.test', 'marketing_manager', now).lastInsertRowid;
    const EXE = U.run('Marketing Executive', 'mktexe@technopac.test', 'sub_marketer', now).lastInsertRowid;
    const SE = users.rajesh; const SA = users.admin;
    db.prepare(`INSERT INTO marketing_campaigns (id, title, channel, budget, approved_budget, actual_spend, status, requested_by, created_at)
      VALUES ('MKT-0001', 'Pouch machine leads', 'Google Ads', 50000, 50000, 40000, 'active', ?, ?)`).run(EXE, now);
    db.prepare(`INSERT INTO marketing_campaigns (id, title, channel, budget, status, requested_by, created_at) VALUES ('MKT-0002', 'Draft idea', 'Social Media', 10000, 'requested', ?, ?)`).run(EXE, now);
    const soon = new Date(now + 12 * 3600e3).toISOString();
    db.prepare(`INSERT INTO marketing_content_calendar (id, title, channel, content_type, scheduled_at, owner_id, reviewer_id, status, created_at, updated_at)
      VALUES ('MCC-0001', 'Reel: band sealer demo', 'Instagram', 'video', ?, ?, ?, 'draft', ?, ?)`).run(soon, EXE, MGR, now, now);
    db.prepare(`INSERT INTO marketing_content_calendar (id, title, channel, content_type, scheduled_at, owner_id, reviewer_id, status, submitted_at, created_at, updated_at)
      VALUES ('MCC-0002', 'Ad creative: FFS offer', 'Facebook', 'ad', ?, ?, ?, 'pending_approval', ?, ?, ?)`).run(new Date(now + 5 * 86400e3).toISOString(), EXE, MGR, now - 2 * 86400e3, now, now);
    server = await tb.startTestServer();

    // T
    let r = await call('POST', '/api/marketing-panel/team', { body: 'Shot the band sealer video today' }, EXE);
    check('T1 an executive posts a team update', r.status === 200 && r.body.posts.some((p) => /band sealer video/.test(p.body)), JSON.stringify({ s: r.status, e: r.body && r.body.error }));
    r = await call('POST', '/api/marketing-panel/team', { body: 'Office closed Friday', kind: 'announcement', pinned: true }, EXE);
    check('T2 an executive cannot post an announcement', r.status === 403);
    r = await call('POST', '/api/marketing-panel/team', { body: 'Expo in Chennai on 20 Nov: all hands', kind: 'announcement', pinned: true }, MGR);
    check('T3 the manager posts a pinned announcement; it is listed first', r.status === 200 && r.body.posts[0].kind === 'announcement' && r.body.posts[0].pinned);

    // C
    r = await call('POST', '/api/marketing-panel/comments/campaign/MKT-0001', { body: 'CPL is Rs 420, leads look good' }, EXE);
    const r2 = await call('POST', '/api/marketing-panel/comments/content/MCC-0002', { body: 'Client wants the price in the headline' }, MGR);
    check('C1 comments on a campaign and on a content item', r.status === 200 && r.body.comments.length === 1 && r2.status === 200 && r2.body.comments[0].author === 'Marketing Manager');
    r = await call('POST', '/api/marketing-panel/comments/campaign/NOPE', { body: 'x' }, EXE);
    check('C2 a comment on something that does not exist is refused', r.status === 404);
    r = await call('GET', '/api/marketing-panel', null, MGR);
    check('C3 the panel data carries the comment counts', r.status === 200 && r.body.comment_counts['campaign:MKT-0001'] === 1 && r.body.comment_counts['content:MCC-0002'] === 1);

    // B
    r = await call('POST', '/api/marketing-panel/campaigns/MKT-0002/budget-request', { amount: 5000, reason: 'More reach' }, EXE);
    check('B1 more budget only for an approved or running campaign', r.status === 409);
    r = await call('POST', '/api/marketing-panel/campaigns/MKT-0001/budget-request', { amount: 20000, reason: 'Leads are good, extend 2 weeks' }, EXE);
    const reqId = r.body && r.body.requests && r.body.requests[0] && r.body.requests[0].id;
    check('B2 the executive asks for Rs 20,000 more with a reason', r.status === 200 && reqId && r.body.requests[0].status === 'pending');
    r = await call('POST', '/api/marketing-panel/campaigns/MKT-0001/budget-request', { amount: 1000, reason: 'Again' }, EXE);
    check('B3 one pending request per campaign', r.status === 409);
    r = await call('POST', `/api/marketing-panel/budget-requests/${reqId}/decision`, { decision: 'approved' }, EXE);
    check('B4 the executive cannot decide it', r.status === 403);
    r = await call('POST', `/api/marketing-panel/budget-requests/${reqId}/decision`, { decision: 'approved' }, MGR);
    const camp = db.prepare("SELECT approved_budget FROM marketing_campaigns WHERE id = 'MKT-0001'").get();
    check('B5 the manager approves: the approved budget goes from 50,000 to 70,000', r.status === 200 && camp.approved_budget === 70000);
    r = await call('POST', '/api/marketing-panel/campaigns/MKT-0001/budget-request', { amount: 5000, reason: 'Manager top-up' }, MGR);
    const own = r.body.requests.find((x) => x.status === 'pending');
    r = await call('POST', `/api/marketing-panel/budget-requests/${own.id}/decision`, { decision: 'approved' }, MGR);
    check('B6 nobody decides their own budget request', r.status === 403);
    r = await call('POST', `/api/marketing-panel/budget-requests/${own.id}/decision`, { decision: 'rejected', note: 'Not this month' }, MGR2);
    check('B7 another manager refuses it with a reason; the budget stays', r.status === 200 && db.prepare("SELECT approved_budget FROM marketing_campaigns WHERE id = 'MKT-0001'").get().approved_budget === 70000);
    check('B8 the Super Admin is told when more budget is asked', !!db.prepare("SELECT 1 FROM notifications WHERE type = 'sa_update' AND user_id = ? AND title LIKE 'Marketing: more budget asked%'").get(SA));

    // R
    require('../routes/notifications').runReminderSweep();
    const n1 = db.prepare("SELECT * FROM notifications WHERE type = 'marketing_content_due' AND entity_id = 'MCC-0001'").get();
    const n2 = db.prepare("SELECT * FROM notifications WHERE type = 'marketing_review_pending' AND entity_id = 'MCC-0002'").get();
    check('R1 content due within a day and not submitted: the owner is reminded', n1 && Number(n1.user_id) === Number(EXE));
    check('R2 content waiting more than a day: the reviewer is reminded', n2 && Number(n2.user_id) === Number(MGR));

    // X
    r = await call('GET', '/api/marketing-panel/team', null, SE);
    check('X1 a Sales Engineer cannot use the marketing team board', r.status === 403);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 5000).unref();
  }
})();
