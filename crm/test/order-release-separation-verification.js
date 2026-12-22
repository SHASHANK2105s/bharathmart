'use strict';
/**
 * Order release separation (5 Dec 2026, owner decision after Copilot round 2). Isolated DB / server.
 * Accounts keeps its authority over the payment side, but payment verification, financial clearance, commercial / order
 * approval and the final production release are separate rights with separate audit records (services/order-release.js).
 *   1-2  Accounts verifies the advance and marks the financial clearance once the payment conditions are met
 *   3    Accounts cannot approve (confirm) the order or release it; clearance changes neither
 *   4    the State Head approves within the financial approval limit the Super Admin sets per user
 *   5    production release only after customer PO + commercial + technical + advance + financial checks
 *   6    Super Admin: the setting, the limits and the four matrix rights are all editable
 *   7    four audit actions, each by the right person
 *   +    orders created before the change (finance_gate NULL) are not blocked; the saved-matrix migration takes only
 *        Accounts' order Approve away
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'order-release-separation', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = {}; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const ITEMS = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze'];
const auditOf = (orderId, action) => db.prepare('SELECT actor_id, details FROM audit_logs WHERE entity_type = ? AND entity_id = ? AND action = ? ORDER BY id DESC').get('order', orderId, action);
const row = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const { SE, SH, ACC, PROD, SA, SH_TN } = { SE: users.rajesh, SH: users.shKA, ACC: users.accounts, PROD: users.production, SA: users.admin, SH_TN: users.shTN };

  // A saved matrix from before the change: Accounts still holds order Approve; a Super Admin edit elsewhere must survive.
  db.prepare("DELETE FROM app_settings WHERE key = 'accounts_order_split_v1'").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('rbac_permission_matrix', ?, ?)")
    .run(JSON.stringify({ accounts: { order_management: ['V', 'E', 'A'], dashboards_reports: ['V'] } }), now);
  // Transfer reports correctly fail until the company bank account exists. Seed one in this disposable database.
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Order release test', 'Test Bank', '887766554433', 'TEST0001234', 'active', ?, ?)").run(ACC, now);

  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-ORS-1','Release Buyer','Release Foods','9820001111','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  const addOrder = (id, { amount = '₹5,00,000', financeGate = 1, advanceGate = 1, approvals = true, confirmed = false } = {}) => {
    db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status, installation_status) VALUES (?, 'ENQ-ORS-1', 'Pouch Packing Machine', ?, ?, ?, 'Order Received', 'pending', 'pending', 'pending')")
      .run(id, amount, now, confirmed ? 'confirmed' : 'pending');
    require('../services/order-release').ensureColumns();
    require('../services/production-advance-gate').ensureColumn();
    db.prepare('UPDATE orders SET finance_gate = ?, advance_gate = ? WHERE id = ?').run(financeGate, advanceGate, id);
    if (approvals) for (const it of ITEMS) db.prepare("INSERT OR REPLACE INTO order_approval_stages (order_id, item, status, updated_at) VALUES (?, ?, 'approved', ?)").run(id, it, now);
  };
  const verifiedAdvance = (id) => db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at) VALUES (?, '50000', 'advance', 'NEFT', 'UTR-ORS', ?, ?, ?)").run(id, now, ACC, now);
  addOrder('ORD-ORS-A');                                   // the main journey
  addOrder('ORD-ORS-HOLD');                                // credit hold blocks the clearance
  addOrder('ORD-ORS-OLD', { financeGate: null, advanceGate: null, confirmed: true }); // created before the change
  addOrder('ORD-ORS-W', { advanceGate: 0, confirmed: true }); // withdraw

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // 8 / migration: the permission table
  const perms = await json('GET', '/orders/ORD-ORS-A/release-checks', ACC);
  const saved = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get().value);
  check('migration: a saved matrix loses only Accounts\' order Approve (V, E kept; other saved edits kept)',
    JSON.stringify(saved.accounts.order_management) === '["V","E"]' && JSON.stringify(saved.accounts.dashboards_reports) === '["V"]', JSON.stringify(saved.accounts));
  const { DEFAULT_PERMISSION_MATRIX: M, CRM_MODULES } = require('../services/rbac-discount-engine');
  const keys = CRM_MODULES.map((m) => m.key);
  check('permission table: three new rights listed (payment verification, financial clearance, production release)', ['payment_verification', 'financial_clearance', 'production_release'].every((k) => keys.includes(k)), keys.join(','));
  check('defaults: Accounts verifies payments and clears, but has no order Approve and no production release',
    M.accounts.payment_verification.includes('A') && M.accounts.financial_clearance.includes('A') && !M.accounts.order_management.includes('A') && !M.accounts.production_release.includes('A'), JSON.stringify({ pv: M.accounts.payment_verification, fc: M.accounts.financial_clearance, om: M.accounts.order_management, pr: M.accounts.production_release }));
  check('defaults: the State Head approves orders and verifies payments, only views the clearance, cannot release; Production releases',
    M.state_head.order_management.includes('A') && M.state_head.payment_verification.includes('A') && JSON.stringify(M.state_head.financial_clearance) === '["V"]' && !M.state_head.production_release.includes('A') && M.production.production_release.includes('A') && !M.production.order_management.includes('A'), '');
  check('release checks endpoint: customer PO plus four release checks; Accounts may clear but not approve or release', perms.status === 200 && perms.body.checks.length === 5 && perms.body.can_clear === true && perms.body.can_approve === false && perms.body.can_release === false, JSON.stringify(perms.body).slice(0, 300));

  // 3: Accounts cannot approve the order
  require('./_bootstrap').givePaymentPlan('ORD-ORS-A'); // D1 (13 Dec 2026): confirmation needs a payment plan
  const accConfirm = await json('POST', '/orders/ORD-ORS-A/confirm', ACC, {});
  check('Accounts cannot confirm the order (403 USE_FINANCIAL_CLEARANCE); the order stays pending', accConfirm.status === 403 && accConfirm.body.code === 'USE_FINANCIAL_CLEARANCE' && row('ORD-ORS-A').confirmation_status === 'pending', `${accConfirm.status} ${accConfirm.body.code}`);

  // 2: clearance only when the configured payment conditions are met
  const early = await json('POST', '/orders/ORD-ORS-A/financial-clearance', ACC, {});
  check('clearance is refused until the advance is verified (409 AWAITING_VERIFIED_ADVANCE)', early.status === 409 && early.body.code === 'AWAITING_VERIFIED_ADVANCE', `${early.status} ${early.body.code}`);

  // 1: Accounts verifies the advance (payment verification right) - the Sales Engineer reports, Accounts checks
  const rep = await json('POST', '/collections/orders/ORD-ORS-A/payments', SE, { amount: 50000, payment_method: 'NEFT', reference_number: 'UTR-ORS-A1', payment_date: new Date().toISOString().slice(0, 10), type: 'advance' });
  const repId = rep.body.report_id;
  // 6: the Super Admin can take payment verification away from Accounts
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify({ ...saved, accounts: { ...saved.accounts, payment_verification: ['V'] } }));
  const noRight = await json('POST', `/collections/reports/${repId}/review`, ACC, { decision: 'verify' });
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify(saved));
  const verify = await json('POST', `/collections/reports/${repId}/review`, ACC, { decision: 'verify', note: 'Matched the bank statement' });
  check('payment verification is its own right: refused when the Super Admin removes it (403), allowed with it (200)', rep.status === 201 && noRight.status === 403 && verify.status === 200, `report=${rep.status} without=${noRight.status} with=${verify.status}`);
  check('audit: payment_report_verified by Accounts', (auditOf('ORD-ORS-A', 'payment_report_verified') || {}).actor_id === ACC, '');

  const shClear = await json('POST', '/orders/ORD-ORS-A/financial-clearance', SH, {});
  const seClear = await json('POST', '/orders/ORD-ORS-A/financial-clearance', SE, {});
  const clear = await json('POST', '/orders/ORD-ORS-A/financial-clearance', ACC, { note: 'Advance received in full' });
  const a1 = row('ORD-ORS-A');
  check('only the financial clearance right clears (State Head 403, Sales Engineer 403, Accounts 200)', shClear.status === 403 && seClear.status === 403 && clear.status === 200 && clear.body.cleared === true, `${shClear.status} ${seClear.status} ${clear.status}`);
  check('clearance does not approve the order or move it (still pending, Order Received)', a1.confirmation_status === 'pending' && a1.stage === 'Order Received' && a1.financial_cleared_by === ACC, JSON.stringify({ c: a1.confirmation_status, s: a1.stage }));
  const clearAudit = auditOf('ORD-ORS-A', 'order_financial_cleared');
  check('audit: order_financial_cleared by Accounts with the note; the enquiry owner is told', clearAudit && clearAudit.actor_id === ACC && /Advance received in full/.test(clearAudit.details)
    && db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = 'ORD-ORS-A:financially_cleared'").get(SE), '');
  const twice = await json('POST', '/orders/ORD-ORS-A/financial-clearance', ACC, {});
  check('clearing twice is harmless (already_cleared)', twice.status === 200 && twice.body.already_cleared === true, `${twice.status}`);

  // credit hold
  verifiedAdvance('ORD-ORS-HOLD');
  db.prepare("UPDATE orders SET credit_hold = 1, credit_hold_reason = 'cheque bounced' WHERE id = 'ORD-ORS-HOLD'").run();
  const held = await json('POST', '/orders/ORD-ORS-HOLD/financial-clearance', ACC, {});
  check('an order on credit hold cannot be cleared (409 CREDIT_HOLD)', held.status === 409 && held.body.code === 'CREDIT_HOLD', `${held.status} ${held.body.code}`);

  // 5: release before the commercial approval
  const relNoApproval = await json('PATCH', '/orders/ORD-ORS-A', PROD, { stage: 'Production & Dispatch' });
  check('release is refused before the commercial approval (409), even with clearance and advance', relNoApproval.status === 409 && /confirmation/i.test(relNoApproval.body.error || ''), `${relNoApproval.status} ${relNoApproval.body.error}`);

  // 4: the State Head approves within the limit the Super Admin set
  db.prepare('UPDATE users SET financial_approval_limit = 100000 WHERE id = ?').run(SH);
  require('./_bootstrap').givePaymentPlan('ORD-ORS-A'); // D1 (13 Dec 2026): confirmation needs a payment plan
  const overLimit = await json('POST', '/orders/ORD-ORS-A/confirm', SH, {});
  db.prepare('UPDATE users SET financial_approval_limit = 1000000 WHERE id = ?').run(SH);
  require('./_bootstrap').givePaymentPlan('ORD-ORS-A'); // D1 (13 Dec 2026): confirmation needs a payment plan
  const otherState = await json('POST', '/orders/ORD-ORS-A/confirm', SH_TN, {});
  require('./_bootstrap').givePaymentPlan('ORD-ORS-A'); // D1 (13 Dec 2026): confirmation needs a payment plan
  const approve = await json('POST', '/orders/ORD-ORS-A/confirm', SH, {});
  check('State Head approval follows the per-user limit (above 1,00,000 limit: 403 EXCEEDS_FINANCIAL_APPROVAL_LIMIT; within 10,00,000: 200)', overLimit.status === 403 && overLimit.body.code === 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT' && approve.status === 200 && approve.body.confirmation_status === 'confirmed', `${overLimit.status} ${approve.status}`);
  check('another state\'s State Head cannot approve it (403)', otherState.status === 403, `${otherState.status}`);
  check('audit: order_confirmed by the State Head', (auditOf('ORD-ORS-A', 'order_confirmed') || {}).actor_id === SH, '');

  // 5: release - who may release
  const accRelease = await json('PATCH', '/orders/ORD-ORS-A', ACC, { stage: 'Production & Dispatch' });
  const shRelease = await json('PATCH', '/orders/ORD-ORS-A', SH, { stage: 'Production & Dispatch' });
  check('Accounts and the State Head cannot release to Production (403 each)', accRelease.status === 403 && shRelease.status === 403, `${accRelease.status} ${shRelease.status}`);
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify({ ...saved, production: { production_release: ['V'] } }));
  const prodNoRight = await json('PATCH', '/orders/ORD-ORS-A', PROD, { stage: 'Production & Dispatch' });
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify(saved));
  check('the production release is its own right: Production without it is refused (403)', prodNoRight.status === 403, `${prodNoRight.status}`);
  const checks = await json('GET', '/orders/ORD-ORS-A/release-checks', PROD);
  check('release checks: customer PO not applicable and all four release checks green', checks.status === 200 && checks.body.ready === true && checks.body.checks.length === 5 && checks.body.checks.every((c) => c.ok) && checks.body.can_release === true, JSON.stringify(checks.body.checks));
  const release = await json('PATCH', '/orders/ORD-ORS-A', PROD, { stage: 'Production & Dispatch' });
  const relAudit = auditOf('ORD-ORS-A', 'order_released_to_production');
  check('Production releases once every check is done (200); who and when are recorded', release.status === 200 && row('ORD-ORS-A').stage === 'Production & Dispatch' && row('ORD-ORS-A').released_to_production_by === PROD, `${release.status} ${release.body.error || ''}`);
  check('audit: order_released_to_production by Production, with the approver, the clearer and all five checks', relAudit && relAudit.actor_id === PROD && JSON.parse(relAudit.details).checks.length === 5 && JSON.parse(relAudit.details).financial_cleared_by === ACC && JSON.parse(relAudit.details).confirmed_by === SH, relAudit && relAudit.details);

  // withdraw
  const wClear = await json('POST', '/orders/ORD-ORS-W/financial-clearance', ACC, {});
  const wNoReason = await json('POST', '/orders/ORD-ORS-W/financial-clearance/withdraw', ACC, {});
  const wOk = await json('POST', '/orders/ORD-ORS-W/financial-clearance/withdraw', ACC, { reason: 'Cheque returned unpaid' });
  const wRelease = await json('PATCH', '/orders/ORD-ORS-W', PROD, { stage: 'Production & Dispatch' });
  const releasedWithdraw = await json('POST', '/orders/ORD-ORS-A/financial-clearance/withdraw', ACC, { reason: 'late' });
  check('a clearance can be withdrawn with a reason (400 without), production is then blocked again (409 AWAITING_FINANCIAL_CLEARANCE)', wClear.status === 200 && wNoReason.status === 400 && wOk.status === 200 && wRelease.status === 409 && wRelease.body.code === 'AWAITING_FINANCIAL_CLEARANCE', `${wClear.status} ${wNoReason.status} ${wOk.status} ${wRelease.status}`);
  check('after the release the clearance cannot be withdrawn (409); audit order_financial_clearance_withdrawn kept', releasedWithdraw.status === 409 && (auditOf('ORD-ORS-W', 'order_financial_clearance_withdrawn') || {}).actor_id === ACC, `${releasedWithdraw.status}`);

  // an order created before the change keeps today's behaviour
  const old = await json('PATCH', '/orders/ORD-ORS-OLD', PROD, { stage: 'Production & Dispatch' });
  check('an order created before the change (no clearance requirement) is not blocked (200)', old.status === 200, `${old.status} ${old.body.error || ''}`);

  // 6: the Super Admin setting (applies to new orders)
  const shSet = await json('PUT', '/settings/financial-clearance-gate', SH, { enabled: false });
  const saOff = await json('PUT', '/settings/financial-clearance-gate', SA, { enabled: false });
  addOrder('ORD-ORS-NEW', { advanceGate: 0, confirmed: true });
  require('../services/order-release').stampNewOrder('ORD-ORS-NEW');
  const newRel = await json('PATCH', '/orders/ORD-ORS-NEW', PROD, { stage: 'Production & Dispatch' });
  const saOn = await json('PUT', '/settings/financial-clearance-gate', SA, { enabled: true });
  const read = await json('GET', '/settings/financial-clearance-gate', SA);
  check('Super Admin switch: only the Super Admin changes it (State Head 403); with it off, a new order needs no clearance', shSet.status === 403 && saOff.status === 200 && row('ORD-ORS-NEW').finance_gate === 0 && newRel.status === 200 && saOn.status === 200 && read.body.enabled === true, `${shSet.status} ${saOff.status} gate=${row('ORD-ORS-NEW').finance_gate} rel=${newRel.status}`);
  check('audit: the Super Admin setting change is recorded', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'settings_changed' AND entity_id = 'require_financial_clearance_before_production' AND actor_id = ?").get(users.admin), '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
