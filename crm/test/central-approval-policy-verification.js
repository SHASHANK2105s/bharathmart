'use strict';
/**
 * Company approval policy (10 Nov 2026, services/approval-policy.js): with "who approves" set to Super Admin, the
 * Super Admin is the only final approver in every department; other roles review and recommend.
 *   A1 a State Head and a Branch Head cannot approve, reject, escalate or return a quotation (403); the Super Admin can
 *   A2 the approval screen tells a State Head to recommend (can_decide false, can_recommend true)
 *   A3 a recommendation is saved, keeps the quotation pending, is shown in the Super Admin's queue and notifies them
 *   A4 a recommendation with no remarks, on a decided request, or from a Sales Engineer is refused
 *   A5 expenses: a Branch Head cannot approve (403); the Super Admin can
 *   A6 purchase requests: Purchase & Stores cannot approve (403); the request is in the Super Admin's queue; the Super Admin approves
 *   A7 refunds: Accounts cannot approve (403); the Super Admin can
 *   A8 marketing campaigns: the Marketing Manager cannot decide (403); spare parts: the Service Manager cannot approve (403)
 *   A9 with the policy off (hierarchy), a Branch Head may still decide expenses as before (configurable for the future)
 * Isolated database.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'central-approval', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const setPolicy = (v) => db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('discount_approval_route', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(v), Date.now());
const addUser = (tier, email) => Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
  VALUES (?,?,?,'staff',?,'state_wise','Karnataka','Karnataka',1,0,?)`).run(`Test ${tier}`, email, 'x', tier, Date.now()).lastInsertRowid);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const se = users.rajesh; const sh = users.shKA; const bh = users.bhKA; const sa = users.admin; const acc = users.accounts;
    const ps = addUser('purchase_stores', 'ps@example.invalid'); const mm = addUser('marketing_manager', 'mm@example.invalid'); const sm = addUser('service_manager', 'sm@example.invalid');
    setPolicy('super_admin');
    const now = Date.now();
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-CA-1','Buyer','CA Foods','9876555551','Karnataka','Bengaluru','Karnataka','Website','Machine','quoted',?,?)`).run(se, now);
    const newQuote = (id) => db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, sent_via, created_by, created_at, updated_at, approval_status, required_approver_tier, current_approver_tier, discount_pct)
      VALUES (?, 'ENQ-CA-1', 'Machine', '100000', 100000, 'draft', 'Email', ?, ?, ?, 'pending', 'branch_head', 'branch_head', 5)`).run(id, se, now, now);
    newQuote('QT-CA-1'); newQuote('QT-CA-2');
    // These two quotations stand for requests outside the salesman discount rule (no approval_rule). The one-time 1 Dec
    // start-up move of pending salesman quotations to the State Head is marked done so it does not re-route them.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sdr_pending_moved_v2', '{}', ?)").run(now);
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    const tries = [];
    for (const [who, action] of [[sh, 'approved'], [bh, 'approved'], [bh, 'rejected'], [sh, 'escalated'], [bh, 'clarification_requested']]) {
      tries.push(await call('PATCH', '/quotations/QT-CA-1/approval', { action, reason: 'reviewed by the head' }, who));
    }
    const saOk = await call('PATCH', '/quotations/QT-CA-2/approval', { action: 'approved', reason: 'approved by the owner' }, sa);
    check('A1 State / Branch Head cannot approve, reject, escalate or return (403); the Super Admin can',
      tries.every((r) => r.status === 403 && r.body.code === 'SUPER_ADMIN_APPROVAL') && db.prepare("SELECT approval_status s FROM quotations WHERE id = 'QT-CA-1'").get().s === 'pending' && saOk.status === 200,
      `${tries.map((r) => r.status).join(',')} sa=${saOk.status} ${saOk.body.error || ''}`);

    const detail = await call('GET', '/quotations/QT-CA-1/approval-detail', null, sh);
    const listRes = await call('GET', '/quotation-approvals', null, sh);
    const row = (listRes.body.items || []).find((x) => x.id === 'QT-CA-1');
    const elig = row || detail.body || {};
    check('A2 the State Head is told to recommend (can_decide false, can_recommend true)', elig.can_decide === false && elig.can_recommend === true && /Super Admin/.test(elig.decide_note || ''), JSON.stringify({ s: listRes.status, d: elig.can_decide, r: elig.can_recommend, n: elig.decide_note }));

    const rec = await call('POST', '/approvals/recommend', { type: 'quotation', id: 'QT-CA-1', recommendation: 'approve', remarks: 'Repeat customer, I suggest approving' }, sh);
    const still = db.prepare("SELECT approval_status s FROM quotations WHERE id = 'QT-CA-1'").get().s;
    const today = await call('GET', '/admin/today', null, sa);
    const qItem = ((today.body.approvals || {}).items || []).find((i) => i.kind === 'discount' && i.id === 'QT-CA-1');
    const notified = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'approval_recommendation' AND user_id = ?").get(sa).n;
    check('A3 a recommendation is saved, the quotation stays pending, the Super Admin sees it in the queue and is notified',
      rec.status === 201 && still === 'pending' && qItem && (qItem.recommendations || []).some((r) => r.recommendation === 'approve' && /Repeat customer/.test(r.remarks)) && notified >= 1,
      `${rec.status} ${still} recs=${qItem && JSON.stringify(qItem.recommendations)} notified=${notified}`);

    const noRemarks = await call('POST', '/approvals/recommend', { type: 'quotation', id: 'QT-CA-1', recommendation: 'approve', remarks: '' }, sh);
    const decided = await call('POST', '/approvals/recommend', { type: 'quotation', id: 'QT-CA-2', recommendation: 'approve', remarks: 'too late now' }, sh);
    const bySe = await call('POST', '/approvals/recommend', { type: 'quotation', id: 'QT-CA-1', recommendation: 'approve', remarks: 'my own quotation' }, se);
    check('A4 refused: no remarks (400), already decided (409), a Sales Engineer (403)', noRemarks.status === 400 && decided.status === 409 && bySe.status === 403, `${noRemarks.status} ${decided.status} ${bySe.status}`);

    db.prepare(`INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-CA-1', ?, '2026-11-09', 'Fuel', 500, 'pending', ?), ('EXP-CA-2', ?, '2026-11-09', 'Fuel', 300, 'pending', ?)`).run(se, now, se, now);
    const bhExp = await call('PATCH', '/expenses/EXP-CA-1/status', { status: 'approved' }, bh);
    const saExp = await call('PATCH', '/expenses/EXP-CA-1/status', { status: 'approved' }, sa);
    check('A5 expenses: the Branch Head cannot approve; the Super Admin can', bhExp.status === 403 && bhExp.body.code === 'SUPER_ADMIN_APPROVAL' && saExp.status === 200, `${bhExp.status} ${saExp.status} ${saExp.body.error || ''}`);

    db.prepare(`INSERT INTO purchase_requests (id, status, reason, requested_by, requested_at, submitted_at) VALUES ('PR-CA-1', 'submitted', 'Bearings for job', ?, ?, ?)`).run(sm, now, now);
    const psPr = await call('POST', '/purchase-panel/requests/PR-CA-1/decision', { decision: 'approve' }, ps);
    const today2 = await call('GET', '/admin/today', null, sa);
    const prInQueue = ((today2.body.approvals || {}).items || []).some((i) => i.kind === 'purchase_request' && i.id === 'PR-CA-1');
    const saPr = await call('POST', '/purchase-panel/requests/PR-CA-1/decision', { decision: 'approve' }, sa);
    check('A6 purchase request: Purchase & Stores cannot approve; it is in the Super Admin\'s queue; the Super Admin approves', psPr.status === 403 && prInQueue && saPr.status === 200,
      `${psPr.status} queue=${prInQueue} sa=${saPr.status} ${saPr.body.error || ''}`);

    db.prepare(`INSERT INTO orders (id, lead_id, item, amount, order_date) VALUES ('ORD-CA-1', 'ENQ-CA-1', 'Machine', '100000', '2026-11-01')`).run();
    const refundId = Number(db.prepare(`INSERT INTO refunds (order_id, amount, reason, status, requested_by, requested_at) VALUES ('ORD-CA-1', 1000, 'Excess paid', 'pending', ?, ?)`).run(sm, now).lastInsertRowid);
    const accRef = await call('POST', `/accounts-panel/refunds/${refundId}/decision`, { decision: 'approve' }, acc);
    const saRef = await call('POST', `/accounts-panel/refunds/${refundId}/decision`, { decision: 'approve' }, sa);
    check('A7 refund: Accounts cannot approve; the Super Admin can', accRef.status === 403 && saRef.status === 200, `${accRef.status} ${saRef.status} ${saRef.body.error || ''}`);

    db.prepare(`INSERT INTO marketing_campaigns (id, title, channel, status, state, requested_by, created_at) VALUES ('MKT-CA-1', 'Expo stall', 'Event', 'requested', 'Karnataka', ?, ?)`).run(mm, now);
    const mmDec = await call('PATCH', '/marketing/MKT-CA-1/decision', { status: 'approved', decision_notes: 'ok' }, mm);
    db.prepare("INSERT INTO spare_parts (id, name, created_at) VALUES ('P-CA-1', 'Test bearing', ?)").run(now);
    db.prepare(`INSERT INTO spare_part_requests (id, part_id, qty, status, requested_by, created_at) VALUES ('SPR-CA-1', 'P-CA-1', 1, 'pending', ?, ?)`).run(users.serviceKA, now);
    const smSpr = await call('PATCH', '/spares/requests/SPR-CA-1', { status: 'approved' }, sm);
    check('A8 marketing campaign and spare part: the Marketing / Service Manager cannot decide', mmDec.status === 403 && smSpr.status === 403, `${mmDec.status} ${smSpr.status}`);

    setPolicy('hierarchy');
    const bhLegacy = await call('PATCH', '/expenses/EXP-CA-2/status', { status: 'approved' }, bh);
    check('A9 with the policy off (hierarchy), the Branch Head decides expenses as before', bhLegacy.status === 200, `${bhLegacy.status} ${bhLegacy.body.error || ''}`);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
