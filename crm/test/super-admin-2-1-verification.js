'use strict';

/**
 * Super Admin, requirements section 2.1 (company owner / top management): the items built in the 2.1 round.
 * Each check names the 2.1 line it verifies. Isolated database and server; real API.
 *  - G5 "All sensitive changes must be logged": account access / authority changes audited with before and after.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-2-1', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(section, name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: [${section}] ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, body: data };
}
const auditsFor = (action, entityId) => db.prepare('SELECT * FROM audit_logs WHERE action = ? AND entity_id = ? ORDER BY id').all(action, String(entityId));
const detailsOf = (row) => { try { return JSON.parse(row.details); } catch (_) { return {}; } };

async function run() {
  const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA;
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- G5: sensitive account changes audited with before / after
  const before = db.prepare('SELECT * FROM users WHERE id = ?').get(SE);
  const upd = await api('PATCH', `/auth/users/${SE}`, {
    financial_approval_limit: 250000, export_allowed: true, mfa_required: true, mobile_access: false, manager_id: BH,
  }, SA);
  const rows = auditsFor('access_settings_changed', SE);
  const ch = rows.length ? detailsOf(rows[rows.length - 1]).changes || {} : {};
  check('2.1 sensitive changes logged', 'a change to financial limit, export, MFA, mobile access and manager is audited once with before and after',
    upd.status === 200 && rows.length === 1
      && ch.financial_approval_limit && ch.financial_approval_limit.after === 250000 && ch.financial_approval_limit.before === (before.financial_approval_limit ?? null)
      && ch.export_allowed && ch.export_allowed.after === 1
      && ch.mfa_required && ch.mfa_required.after === 1
      && ch.mobile_access && ch.mobile_access.after === 0
      && ch.manager_id && ch.manager_id.after === BH,
    `${upd.status} rows=${rows.length} ${JSON.stringify(ch)}`);
  const actor = rows.length ? rows[0].actor_id : null;
  check('2.1 sensitive changes logged', 'the entry names who made the change', Number(actor) === Number(SA), `${actor}`);

  const same = await api('PATCH', `/auth/users/${SE}`, { financial_approval_limit: 250000 }, SA);
  check('2.1 sensitive changes logged', 'saving the same values again adds no "changed" entry (no noise)',
    same.status === 200 && auditsFor('access_settings_changed', SE).length === 1, `${auditsFor('access_settings_changed', SE).length}`);

  const perms = await api('PATCH', `/auth/users/${SE}`, { action_permissions: { dealer_management: ['V'] }, max_discount_pct: 4 }, SA);
  const last = detailsOf(auditsFor('access_settings_changed', SE).slice(-1)[0] || {}).changes || {};
  check('2.1 sensitive changes logged', 'per-user permissions and discount authority changes carry before and after',
    perms.status === 200 && last.action_permissions && /dealer_management/.test(String(last.action_permissions.after))
      && last.max_discount_pct && Number(last.max_discount_pct.after) === 4,
    JSON.stringify(last));

  // ---------------- 2.1 separate everyday account: the master Super Admin account is designated, flagged, tagged
  const sa2 = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Owner Everyday', 'owner.everyday@technopac.test', 'x', 'admin', 'super_admin', 'all_india', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  const bhSet = await api('PUT', '/settings/master-account', { user_id: SA }, BH);
  const seGet = await api('GET', '/settings/master-account', null, SE);
  check('2.1 everyday account', 'only a Super Admin can view or designate the master account (403 for others)', bhSet.status === 403 && seGet.status === 403, `${bhSet.status} ${seGet.status}`);
  const notSa = await api('PUT', '/settings/master-account', { user_id: SE }, SA);
  const ghost = await api('PUT', '/settings/master-account', { user_id: 999999 }, SA);
  check('2.1 everyday account', 'the master account must be an existing, active Super Admin (400 otherwise)', notSa.status === 400 && ghost.status === 400, `${notSa.status} ${ghost.status}`);
  const setM = await api('PUT', '/settings/master-account', { user_id: SA }, SA);
  const mPerm = await api('GET', '/settings/my-permissions', null, SA);
  const ePerm = await api('GET', '/settings/my-permissions', null, sa2);
  const sePerm = await api('GET', '/settings/my-permissions', null, SE);
  check('2.1 everyday account', 'the designated account is flagged as master; the everyday Super Admin and other users are not',
    setM.status === 200 && mPerm.body.master_account === true && ePerm.body.master_account === false && sePerm.body.master_account === false,
    `${setM.status} ${mPerm.body.master_account} ${ePerm.body.master_account} ${sePerm.body.master_account}`);
  const designation = db.prepare("SELECT * FROM audit_logs WHERE action = 'settings_changed' AND entity_id = 'master_super_admin_user_id' ORDER BY id DESC LIMIT 1").get();
  check('2.1 everyday account', 'designating the master account is itself audited', Boolean(designation) && Number(designation.actor_id) === Number(SA), `${designation && designation.id}`);
  // Mobile access is off after the first G5 change, so these two calls are real changes (on, then off again).
  await api('PATCH', `/auth/users/${SE}`, { mobile_access: true }, SA);
  await api('PATCH', `/auth/users/${SE}`, { mobile_access: false }, sa2);
  const viaMaster = detailsOf(db.prepare("SELECT * FROM audit_logs WHERE action = 'access_settings_changed' AND actor_id = ? ORDER BY id DESC LIMIT 1").get(SA) || {});
  const viaEveryday = detailsOf(db.prepare("SELECT * FROM audit_logs WHERE action = 'access_settings_changed' AND actor_id = ? ORDER BY id DESC LIMIT 1").get(sa2) || {});
  check('2.1 everyday account', 'actions with the master account are marked via_master_account in the audit trail; everyday-account actions are not',
    viaMaster.via_master_account === true && viaEveryday.via_master_account === undefined, `${viaMaster.via_master_account} ${viaEveryday.via_master_account}`);
  const clear = await api('PUT', '/settings/master-account', { user_id: null }, SA);
  const after = await api('GET', '/settings/my-permissions', null, SA);
  check('2.1 everyday account', 'the designation can be cleared (never blocks the owner)', clear.status === 200 && after.body.master_account === false && after.status === 200, `${clear.status} ${after.body.master_account}`);

  // ---------------- 2.1 approve exceptional credit terms, refunds and commercial deviations
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-CE-KA','CE Buyer','CE Foods','9876500101','ce@foods.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','won',?,?)`).run(SE, Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-CE-TN','TN Buyer','TN Foods','9876500102','tn2@foods.test','Tamil Nadu','Chennai','Tamil Nadu','Website','Pouch Packer','won',?,?)`).run(users.priya, Date.now());
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-CE-1','ENQ-CE-KA','Pouch Packer','1000000','Order Received',?)").run(Date.now());
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-CE-2','ENQ-CE-TN','Pouch Packer','900000','Order Received',?)").run(Date.now());
  const ACC = users.accounts; const PROD = users.production;
  const credit = await api('POST', '/commercial-exceptions', { type: 'credit_terms', order_id: 'ORD-CE-1', requested_terms: '60 days credit on the balance', justification: 'Repeat customer; plant start-up delayed by their utility connection.' }, SE);
  check('2.1 commercial exceptions', 'a Sales Engineer raises an exceptional credit-terms request on an order in scope', credit.status === 200 && credit.body.status === 'pending' && credit.body.requested_by === SE, `${credit.status} ${JSON.stringify(credit.body).slice(0, 160)}`);
  const outScope = await api('POST', '/commercial-exceptions', { type: 'credit_terms', order_id: 'ORD-CE-2', requested_terms: '45 days', justification: 'Not my customer but trying anyway.' }, SE);
  const prodReq = await api('POST', '/commercial-exceptions', { type: 'refund', order_id: 'ORD-CE-1', amount: 5000, justification: 'Production should not raise refunds.' }, PROD);
  check('2.1 commercial exceptions', 'requests outside the requester scope or from roles without order / payment rights are refused (403)', outScope.status === 403 && prodReq.status === 403, `${outScope.status} ${prodReq.status}`);
  const noWhy = await api('POST', '/commercial-exceptions', { type: 'refund', order_id: 'ORD-CE-1', amount: 5000, justification: 'short' }, ACC);
  const noAmt = await api('POST', '/commercial-exceptions', { type: 'refund', order_id: 'ORD-CE-1', justification: 'Customer returned the spare kit unused.' }, ACC);
  const noTerms = await api('POST', '/commercial-exceptions', { type: 'commercial_deviation', order_id: 'ORD-CE-1', justification: 'Deviation without saying what it is.' }, ACC);
  const badType = await api('POST', '/commercial-exceptions', { type: 'free_machine', order_id: 'ORD-CE-1', justification: 'Not a supported exception type.' }, ACC);
  const negAmt = await api('POST', '/commercial-exceptions', { type: 'refund', order_id: 'ORD-CE-1', amount: -5, justification: 'Negative refund amount entered.' }, ACC);
  check('2.1 commercial exceptions', 'requests need a justification, a refund amount, the exact terms / deviation, a known type and a non-negative amount (400)',
    [noWhy, noAmt, noTerms, badType, negAmt].every((r) => r.status === 400), [noWhy, noAmt, noTerms, badType, negAmt].map((r) => r.status).join(' '));
  const dupReq = await api('POST', '/commercial-exceptions', { type: 'credit_terms', order_id: 'ORD-CE-1', requested_terms: '90 days', justification: 'Asking again while the first is pending.' }, SE);
  check('2.1 commercial exceptions', 'a second pending request of the same type on the same order is refused (409)', dupReq.status === 409, `${dupReq.status}`);
  const refund = await api('POST', '/commercial-exceptions', { type: 'refund', order_id: 'ORD-CE-1', amount: 25000, justification: 'Customer returned the spare kit unused; credit note required.' }, ACC);
  const notified = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'commercial_exception_requested' AND entity_id = ? AND user_id = ?").get(String(refund.body.id), SA).n;
  check('2.1 commercial exceptions', 'Accounts raises a refund request and every active Super Admin is notified', refund.status === 200 && notified === 1, `${refund.status} notified=${notified}`);

  const bhDecide = await api('POST', `/commercial-exceptions/${credit.body.id}/decision`, { decision: 'approve', reason: 'Branch head trying to approve' }, BH);
  const accDecide = await api('POST', `/commercial-exceptions/${refund.body.id}/decision`, { decision: 'approve', reason: 'Accounts approving own refund' }, ACC);
  check('2.1 commercial exceptions', 'only a Super Admin can decide (Branch Head and Accounts get 403)', bhDecide.status === 403 && accDecide.status === 403, `${bhDecide.status} ${accDecide.status}`);
  const noReason = await api('POST', `/commercial-exceptions/${credit.body.id}/decision`, { decision: 'approve' }, SA);
  check('2.1 commercial exceptions', 'a decision without a written reason is refused (400)', noReason.status === 400, `${noReason.status}`);
  const approve = await api('POST', `/commercial-exceptions/${credit.body.id}/decision`, { decision: 'approve', reason: 'Approved once: repeat customer with clean payment record.' }, SA);
  const aud = db.prepare("SELECT * FROM audit_logs WHERE action = 'commercial_exception_approved' AND entity_id = ?").get(String(credit.body.id));
  const told = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'commercial_exception_approved' AND user_id = ?").get(SE).n;
  check('2.1 commercial exceptions', 'the Super Admin approves with a reason: status, decider, audit entry and requester notification are recorded',
    approve.status === 200 && approve.body.status === 'approved' && approve.body.decided_by === SA && /clean payment/.test(approve.body.decision_reason)
      && Boolean(aud) && Number(aud.actor_id) === Number(SA) && told === 1,
    `${approve.status} audit=${Boolean(aud)} told=${told}`);
  const again = await api('POST', `/commercial-exceptions/${credit.body.id}/decision`, { decision: 'reject', reason: 'Changing my mind later' }, SA);
  check('2.1 commercial exceptions', 'a decided request cannot be decided again (409)', again.status === 409, `${again.status}`);
  const reject = await api('POST', `/commercial-exceptions/${refund.body.id}/decision`, { decision: 'reject', reason: 'Kit was opened; standard return policy applies.' }, sa2);
  check('2.1 commercial exceptions', 'a second Super Admin can reject with a reason', reject.status === 200 && reject.body.status === 'rejected', `${reject.status}`);

  const saOwn = await api('POST', '/commercial-exceptions', { type: 'commercial_deviation', order_id: 'ORD-CE-1', requested_terms: 'Free on-site training for 2 extra days', justification: 'Owner wants to offer extra training as a goodwill gesture.' }, SA);
  const selfDecide = await api('POST', `/commercial-exceptions/${saOwn.body.id}/decision`, { decision: 'approve', reason: 'Approving my own request' }, SA);
  check('2.1 commercial exceptions', 'nobody decides their own request, not even a Super Admin (403)', saOwn.status === 200 && selfDecide.status === 403, `${saOwn.status} ${selfDecide.status}`);

  const seList = await api('GET', '/commercial-exceptions', null, SE);
  const saList = await api('GET', '/commercial-exceptions', null, SA);
  const seOther = await api('GET', `/commercial-exceptions/${refund.body.id}`, null, SE);
  const detail = await api('GET', `/commercial-exceptions/${credit.body.id}`, null, SE);
  check('2.1 commercial exceptions', 'staff see only their own requests; the Super Admin sees all; the history lists request and decision',
    seList.status === 200 && seList.body.items.every((r) => r.requested_by === SE) && saList.body.items.length === 3 && seOther.status === 403
      && detail.status === 200 && detail.body.events.map((e) => e.event).join(',') === 'requested,approved' && saList.body.can_decide === true && seList.body.can_decide === false,
    `${seList.body.items.length} ${saList.body.items.length} ${seOther.status} ${detail.body.events && detail.body.events.map((e) => e.event)}`);
  const withdraw = await api('POST', `/commercial-exceptions/${saOwn.body.id}/cancel`, { reason: 'Handled in the contract instead' }, SA);
  const otherWithdraw = await api('POST', `/commercial-exceptions/${saOwn.body.id}/cancel`, {}, SE);
  check('2.1 commercial exceptions', 'the requester can withdraw a pending request; nobody else can', withdraw.status === 200 && withdraw.body.status === 'cancelled' && otherWithdraw.status === 403, `${withdraw.status} ${otherWithdraw.status}`);
  const unauth = await fetch(`${server.baseUrl}/api/commercial-exceptions`).then((r) => r.status);
  check('2.1 commercial exceptions', 'the endpoint requires sign-in (401)', unauth === 401, `${unauth}`);

  // ---------------- 2.1 configure enquiry sources
  const src0 = await api('GET', '/settings/enquiry-sources', null, SE);
  const all0 = (src0.body.sources || []);
  check('2.1 enquiry sources', 'every signed-in user can read the source list (defaults: 19 active sources with response hours)',
    src0.status === 200 && all0.length === 19 && all0.every((s) => s.active && s.sla_hours > 0) && src0.body.configured === false, `${src0.status} n=${all0.length}`);
  const asList = (mut) => all0.map((s) => ({ name: s.name, active: s.active, sla_hours: s.sla_hours })).map(mut);
  const bhPut = await api('PUT', '/settings/enquiry-sources', { sources: asList((s) => s) }, BH);
  check('2.1 enquiry sources', 'only a Super Admin can change sources (403 otherwise)', bhPut.status === 403, `${bhPut.status}`);
  const drop = await api('PUT', '/settings/enquiry-sources', { sources: asList((s) => s).filter((s) => s.name !== 'LinkedIn') }, SA);
  const dupe = await api('PUT', '/settings/enquiry-sources', { sources: [...asList((s) => s), { name: 'whatsapp', active: true, sla_hours: 4 }] }, SA);
  const zero = await api('PUT', '/settings/enquiry-sources', { sources: asList((s) => (s.name === 'Email' ? { ...s, sla_hours: 0 } : s)) }, SA);
  const huge = await api('PUT', '/settings/enquiry-sources', { sources: asList((s) => (s.name === 'Email' ? { ...s, sla_hours: 500 } : s)) }, SA);
  const tag = await api('PUT', '/settings/enquiry-sources', { sources: [...asList((s) => s), { name: '<script>x</script>', active: true, sla_hours: 4 }] }, SA);
  const none = await api('PUT', '/settings/enquiry-sources', { sources: asList((s) => ({ ...s, active: false })) }, SA);
  check('2.1 enquiry sources', 'invalid lists are refused: removing a source, duplicates, 0 or >168 hours, markup in names, no active source (400)',
    [drop, dupe, zero, huge, tag, none].every((r) => r.status === 400) && /switched off/.test(drop.body.error || ''), [drop, dupe, zero, huge, tag, none].map((r) => r.status).join(' '));
  const ok = await api('PUT', '/settings/enquiry-sources', { sources: [...asList((s) => (s.name === 'LinkedIn' ? { ...s, active: false } : s.name === 'IndiaMART' ? { ...s, sla_hours: 6 } : s)), { name: 'TradeIndia', active: true, sla_hours: 6 }] }, SA);
  const src1 = await api('GET', '/settings/enquiry-sources', null, SE);
  const byName = Object.fromEntries((src1.body.sources || []).map((s) => [s.name, s]));
  check('2.1 enquiry sources', 'the Super Admin switches a source off, adds one and changes response hours; everyone sees the new list',
    ok.status === 200 && src1.body.configured === true && byName.LinkedIn && byName.LinkedIn.active === false && byName.TradeIndia && byName.TradeIndia.sla_hours === 6 && byName.IndiaMART.sla_hours === 6,
    `${ok.status} ${JSON.stringify({ li: byName.LinkedIn, ti: byName.TradeIndia })}`);
  const slaMap = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'sla_hours'").get().value);
  const srcAudit = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'settings_changed' AND entity_id IN ('enquiry_sources', 'sla_hours')").get().n;
  check('2.1 enquiry sources', 'response hours feed the existing escalation map, and both changes are audited',
    slaMap.TradeIndia === 6 && slaMap.IndiaMART === 6 && srcAudit >= 2, `${slaMap.TradeIndia} ${slaMap.IndiaMART} audits=${srcAudit}`);
  const badPatch = await api('PATCH', '/settings/sla-hours', { Email: -4 }, SA);
  const textPatch = await api('PATCH', '/settings/sla-hours', { Email: 'soon' }, SA);
  check('2.1 enquiry sources', 'the older per-source hours endpoint now refuses negative or non-numeric hours (400)', badPatch.status === 400 && textPatch.status === 400, `${badPatch.status} ${textPatch.status}`);

  // ---------------- 2.1 configure notifications
  const nGet = await api('GET', '/notifications/settings', null, SA);
  const nBh = await api('GET', '/notifications/settings', null, BH);
  const types = nGet.body.types || [];
  check('2.1 notifications', 'the Super Admin sees every notification type, all on by default, approvals / escalations marked mandatory; others get 403',
    nGet.status === 200 && types.length >= 40 && types.every((t) => t.enabled) && types.find((t) => t.type === 'quotation_approval_requested').mandatory === true
      && types.find((t) => t.type === 'new_enquiry').mandatory === false && nBh.status === 403, `${nGet.status} n=${types.length} ${nBh.status}`);
  const lockOff = await api('PUT', '/notifications/settings', { disabled: ['quotation_approval_requested'] }, SA);
  const unknownT = await api('PUT', '/notifications/settings', { disabled: ['made_up_type'] }, SA);
  const bhOff = await api('PUT', '/notifications/settings', { disabled: ['new_enquiry'] }, BH);
  check('2.1 notifications', 'approval / escalation notifications cannot be switched off; unknown types are refused; only a Super Admin may change them',
    lockOff.status === 400 && unknownT.status === 400 && bhOff.status === 403, `${lockOff.status} ${unknownT.status} ${bhOff.status}`);
  const off = await api('PUT', '/notifications/settings', { disabled: ['new_enquiry'] }, SA);
  const notifications = require('../routes/notifications');
  const leadRow = { id: 'ENQ-CE-KA', name: 'CE Buyer', company: 'CE Foods', product: 'Pouch Packer', source: 'Website' };
  const sentWhileOff = notifications.notifyNewEnquiryOwner(leadRow, SE);
  const approvalStill = notifications.notifyLeadCustomerResponded({ ...leadRow, owner_id: SE }, SA, 'Email');
  check('2.1 notifications', 'a switched-off type is not sent; other types still are; the change is audited',
    off.status === 200 && off.body.types.find((t) => t.type === 'new_enquiry').enabled === false && sentWhileOff === false && approvalStill === true
      && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'settings_changed' AND entity_id = 'notification_settings'").get().n === 1,
    `${off.status} off=${sentWhileOff} other=${approvalStill}`);
  const on = await api('PUT', '/notifications/settings', { disabled: [] }, SA);
  const sentWhileOn = notifications.notifyNewEnquiryOwner(leadRow, SE);
  check('2.1 notifications', 'switching it back on resumes sending', on.status === 200 && sentWhileOn === true, `${on.status} ${sentWhileOn}`);

  const pw = await api('PATCH', `/auth/users/${SE}`, { password: 'Reset#Pass2026x', mobile_access: true }, SA);
  const all = db.prepare("SELECT details FROM audit_logs WHERE entity_type = 'user' AND entity_id = ?").all(String(SE)).map((r) => r.details || '').join(' ');
  check('2.1 sensitive changes logged', 'no audit entry contains the password or its hash',
    pw.status === 200 && !all.includes('Reset#Pass2026x') && !/\$2[aby]\$/.test(all) && !/password_hash/.test(all), `${pw.status}`);
}

run().catch((err) => check('harness', 'execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
