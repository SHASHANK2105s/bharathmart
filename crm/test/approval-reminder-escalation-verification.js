/**
 * Item 2 / RBAC doc 3.5: automatic reminders for pending discount approvals and escalation of
 * overdue ones. The sweep (services/approval-sla.js) is driven with a simulated clock: each call
 * passes `now` = start of the pending cycle + N hours. The hour values set here are TEST INPUTS,
 * not Technopac policy; the real values are a business decision and start unset.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'approval-reminder-escalation', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');
const { runApprovalSlaSweep } = require('../services/approval-sla');

const results = [];
let server;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
async function call(method, route, body, user) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(user)}` }, body: body == null ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const H = 3600000;
const quote = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
const history = (id, action) => db.prepare('SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? AND action = ? ORDER BY id').all(id, action);
const notes = (id, type) => db.prepare('SELECT user_id FROM notifications WHERE type = ? AND entity_id LIKE ?').all(type, `${id}:%`).map((r) => r.user_id);
const cycleStart = (id) => db.prepare("SELECT MAX(created_at) t FROM quotation_discount_approvals WHERE quotation_id = ? AND action IN ('submitted','resubmitted','escalated')").get(id).t;

(async () => {
  try {
    const admin = row(users.admin);
    const se = row(users.rajesh);
    const bhKA = row(users.bhKA);
    const shKA = row(users.shKA);
    const bhOther = row(users.bhTN); // branch head of another state: must never be notified
    const salesHeadId = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
      VALUES ('SLA Sales Head','sla-sales-head@example.invalid','x','staff','sales_head','all_india',NULL,NULL,1,0,?)`).run(Date.now()).lastInsertRowid);
    const salesHead = row(salesHeadId);
    const salesDirectorId = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
      VALUES ('SLA Sales Director','sla-sales-director@example.invalid','x','staff','sales_director','state_wise','Karnataka','Karnataka',1,0,?)`).run(Date.now()).lastInsertRowid);
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-SLA-1','SLA Customer','SLA Foods','9876509999','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se.id, Date.now());

    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    const ctx = { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' };
    const seMax = Number(getEffectiveDiscountPolicy(se, ctx).max_discount_pct) || 0;
    const shMax = Number(getEffectiveDiscountPolicy(shKA, ctx).max_discount_pct) || 0;
    console.log(`[policy] sales_engineer max=${seMax}%, state_head max=${shMax}% (isolated DB policy tables)`);
    const q = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE', items: [{ item_name: 'SLA-LINE', quantity: 1, unit_price: 200000 }], discount_pct: seMax + 1, discount_reason: 'sla test', valid_till: '2099-12-31' }, se);
    const qid = q.body.id;
    check('precondition: quote pending, routed to branch_head', q.status === 201 && q.body.approval_status === 'pending' && q.body.required_approver_tier === 'branch_head', `${q.status} ${q.body.approval_status}/${q.body.required_approver_tier}`);
    const t0 = cycleStart(qid);

    // ---- 1. unset = no-op
    const cfg0 = await call('GET', '/api/settings/approval-sla', null, admin);
    const sweep0 = runApprovalSlaSweep(t0 + 500 * H);
    check('1. not configured: settings are null and the sweep does nothing', cfg0.status === 200 && cfg0.body.reminder_hours === null && cfg0.body.escalation_hours === null
      && sweep0.configured === false && history(qid, 'reminder_sent').length === 0 && quote(qid).current_approver_tier === 'branch_head', JSON.stringify(cfg0.body));

    // ---- 2. settings API
    const sePut = await call('PUT', '/api/settings/approval-sla', { reminder_hours: 1 }, se);
    const badOrder = await call('PUT', '/api/settings/approval-sla', { reminder_hours: 48, escalation_hours: 24 }, admin);
    const badValue = await call('PUT', '/api/settings/approval-sla', { reminder_hours: -5 }, admin);
    check('2a. only Super Admin can change it; bad values rejected (400)', sePut.status === 403 && badOrder.status === 400 && badValue.status === 400, `se=${sePut.status} order=${badOrder.status} value=${badValue.status}`);
    const put = await call('PUT', '/api/settings/approval-sla', { reminder_hours: 24, escalation_hours: 48 }, admin);
    const settingAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_id IN ('approval_reminder_hours','approval_escalation_hours') OR details LIKE '%approval_reminder_hours%'").get().n;
    check('2b. Super Admin sets 24h reminder / 48h escalation (test values); change is audited', put.status === 200 && put.body.reminder_hours === 24 && put.body.escalation_hours === 48 && settingAudit >= 1, `status=${put.status} audit=${settingAudit}`);

    // ---- 3. reminder
    const s23 = runApprovalSlaSweep(t0 + 23 * H);
    check('3a. before the reminder time: nothing sent', s23.reminded === 0 && notes(qid, 'quotation_approval_reminder').length === 0, JSON.stringify(s23));
    const s25 = runApprovalSlaSweep(t0 + 25 * H);
    const r1 = notes(qid, 'quotation_approval_reminder');
    check('3b. after 24h: reminder to the Karnataka branch head only (not the requester, not another state)',
      s25.reminded === 1 && r1.includes(bhKA.id) && !r1.includes(se.id) && !r1.includes(bhOther.id) && history(qid, 'reminder_sent').length === 1,
      `recipients=${JSON.stringify(r1)} bhKA=${bhKA.id}`);
    check('3c. reminder audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='quotation_approval_reminder' AND entity_id=?").get(qid).n === 1, '');
    const s30 = runApprovalSlaSweep(t0 + 30 * H);
    check('3d. repeated sweep in the same cycle sends no second reminder', s30.reminded === 0 && notes(qid, 'quotation_approval_reminder').length === r1.length && history(qid, 'reminder_sent').length === 1, JSON.stringify(s30));

    // ---- 4. escalation branch_head -> state_head
    const s49 = runApprovalSlaSweep(t0 + 49 * H);
    const afterEsc = quote(qid);
    const escNotes = notes(qid, 'quotation_approval_escalated');
    const escAudit = db.prepare("SELECT details FROM audit_logs WHERE action='quotation_discount_escalated' AND entity_id=? ORDER BY id DESC LIMIT 1").get(qid);
    check('4a. after 48h: escalated to state_head, history row and automatic audit recorded',
      s49.escalated === 1 && afterEsc.current_approver_tier === 'state_head' && afterEsc.approval_status === 'pending' && history(qid, 'escalated').length === 1
        && escAudit && JSON.parse(escAudit.details).automatic === true && JSON.parse(escAudit.details).escalated_to_tier === 'state_head',
      `tier=${afterEsc.current_approver_tier} audit=${escAudit && escAudit.details}`);
    check('4b. escalation notifies the Karnataka state head and the requesting Sales Engineer', escNotes.includes(shKA.id) && escNotes.includes(se.id) && !escNotes.includes(bhOther.id), `recipients=${JSON.stringify(escNotes)}`);

    // ---- 5. new cycle at the next tier: reminder, then escalation to sales_head, then super_admin
    const t1 = cycleStart(qid);
    const s1r = runApprovalSlaSweep(t1 + 25 * H);
    check('5a. new cycle: state head gets its own reminder after 24h', s1r.reminded === 1 && notes(qid, 'quotation_approval_reminder').includes(shKA.id) && history(qid, 'reminder_sent').length === 2, JSON.stringify(s1r));
    runApprovalSlaSweep(t1 + 49 * H);
    check('5b. still overdue: escalated to sales_head and the sales head is notified', quote(qid).current_approver_tier === 'sales_head' && notes(qid, 'quotation_approval_escalated').includes(salesHead.id), `tier=${quote(qid).current_approver_tier}`);
    const t2 = cycleStart(qid);
    runApprovalSlaSweep(t2 + 49 * H);
    check('5c. then escalated to super_admin and the Super Admin is notified', quote(qid).current_approver_tier === 'super_admin' && notes(qid, 'quotation_approval_escalated').includes(admin.id), `tier=${quote(qid).current_approver_tier}`);
    const escCount = history(qid, 'escalated').length;
    const t3 = cycleStart(qid);
    const sTop = runApprovalSlaSweep(t3 + 200 * H);
    const sTop2 = runApprovalSlaSweep(t3 + 300 * H);
    check('5d. at super_admin: no escalation beyond the top; one reminder for the cycle, not repeated',
      sTop.escalated === 0 && sTop2.escalated === 0 && history(qid, 'escalated').length === escCount && sTop.reminded === 1 && sTop2.reminded === 0, `${JSON.stringify(sTop)} ${JSON.stringify(sTop2)}`);

    // ---- 6. approval after escalation stays within the approver's own limit; approved quotes are left alone
    const q2 = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE-2', items: [{ item_name: 'SLA-LINE-2', quantity: 1, unit_price: 150000 }], discount_pct: seMax + 1, discount_reason: 'sla test 2', valid_till: '2099-12-31' }, se);
    const q2id = q2.body.id;
    runApprovalSlaSweep(cycleStart(q2id) + 49 * H);
    const appr = await call('PATCH', `/api/quotations/${q2id}/approval`, { status: 'approved' }, shKA);
    const approved = quote(q2id);
    check('6a. state head approves the escalated request; approved discount within the state head limit',
      quote(q2id).approval_status === 'approved' && appr.status === 200 && Number(approved.approved_discount_pct) <= shMax, `status=${appr.status} approved=${approved.approved_discount_pct} limit=${shMax}`);
    const before = history(q2id, 'reminder_sent').length + history(q2id, 'escalated').length;
    runApprovalSlaSweep(cycleStart(q2id) + 500 * H);
    check('6b. approved quote is not reminded or escalated again', history(q2id, 'reminder_sent').length + history(q2id, 'escalated').length === before, '');

    // ---- 7. manual escalation still uses the same ladder
    const q3 = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE-3', items: [{ item_name: 'SLA-LINE-3', quantity: 1, unit_price: 120000 }], discount_pct: seMax + 1, discount_reason: 'sla test 3', valid_till: '2099-12-31' }, se);
    const man = await call('PATCH', `/api/quotations/${q3.body.id}/approval`, { status: 'escalated', reason: 'needs state head' }, bhKA);
    check('7. manual escalate by the branch head moves to state_head (shared ladder)', man.status === 200 && quote(q3.body.id).current_approver_tier === 'state_head', `status=${man.status} tier=${quote(q3.body.id).current_approver_tier}`);

    // A business administrator changes the actual policy chain. Both SLA and manual paths must follow it.
    db.prepare("UPDATE discount_approval_policies SET next_approver_tier='sales_director' WHERE role_tier='branch_head' AND user_id IS NULL AND status='active'").run();
    const q4 = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE-4', items: [{ item_name: 'SLA-LINE-4', quantity: 1, unit_price: 110000 }], discount_pct: seMax + 1, discount_reason: 'configured route test', valid_till: '2099-12-31' }, se);
    runApprovalSlaSweep(cycleStart(q4.body.id) + 49 * H);
    check('8a. overdue escalation follows the configured Branch Head → Sales Director policy link', quote(q4.body.id).current_approver_tier === 'sales_director' && notes(q4.body.id, 'quotation_approval_escalated').includes(salesDirectorId), `tier=${quote(q4.body.id).current_approver_tier}`);
    const q5 = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE-5', items: [{ item_name: 'SLA-LINE-5', quantity: 1, unit_price: 100000 }], discount_pct: seMax + 1, discount_reason: 'configured route test', valid_till: '2099-12-31' }, se);
    const manualConfigured = await call('PATCH', `/api/quotations/${q5.body.id}/approval`, { status: 'escalated', reason: 'follow configured policy' }, bhKA);
    check('8b. manual escalation follows the same configured Branch Head → Sales Director policy link', manualConfigured.status === 200 && quote(q5.body.id).current_approver_tier === 'sales_director', `status=${manualConfigured.status} tier=${quote(q5.body.id).current_approver_tier}`);

    db.prepare("UPDATE discount_approval_policies SET mandatory_intermediate=1, next_approver_tier='branch_head' WHERE role_tier='sales_engineer' AND user_id IS NULL AND status='active'").run();
    const q6 = await call('POST', '/api/quotations', { lead_id: 'ENQ-SLA-1', item: 'SLA-LINE-6', items: [{ item_name: 'SLA-LINE-6', quantity: 1, unit_price: 100000 }], discount_pct: 9, discount_reason: 'mandatory intermediate test', valid_till: '2099-12-31' }, se);
    const q6Detail = await call('GET', `/api/quotation-approvals/${q6.body.id}`, null, bhKA);
    check('8c. a mandatory intermediate policy routes to its next role before a higher approver, while its discount limit still blocks approval',
      q6.status === 201 && q6.body.required_approver_tier === 'branch_head' && q6Detail.body.can_decide === true && q6Detail.body.can_approve === false,
      `status=${q6.status} route=${q6.body.required_approver_tier} can=${q6Detail.body.can_decide}/${q6Detail.body.can_approve}`);

    // ---- 9. disabling turns the sweep off again
    const off = await call('PUT', '/api/settings/approval-sla', { reminder_hours: null, escalation_hours: null }, admin);
    const sOff = runApprovalSlaSweep(Date.now() + 1000 * H);
    check('9. setting both to null disables the sweep', off.status === 200 && off.body.reminder_hours === null && sOff.configured === false, JSON.stringify(sOff));
  } catch (err) {
    check('harness execution', false, `${err.name}: ${err.message}`);
  } finally {
    if (server) await server.stop();
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    try { db.close(); } catch (_) {}
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
