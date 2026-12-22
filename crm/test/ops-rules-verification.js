'use strict';

/**
 * Super Admin operations rules (25 Nov 2026, services/ops-rules.js), isolated DB / server.
 * API: defaults (punch-in on, target date off, PO limit 0); only the Super Admin saves; bad values refused; audited.
 * Punch-in: an engineer who has not punched in is skipped while the rule is on, considered when off; a break always skips.
 * Production: with the rule on, a job without a target date (and no agreed delivery date) cannot move a stage; with a
 * target date it can. Purchase (company policy: only the Super Admin approves): limit 0 = the Purchase head cannot approve
 * a PO; limit set = can approve a priced PO within it, not one above it, not one with an unpriced line, never their own.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'ops-rules', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (id) => { const u = row(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const tryCall = (fn) => { try { fn(); return 'ok'; } catch (e) { return `${e.status || 500} ${e.message}`; } };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', ?, ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
  const SA = U.run('Owner', 'owner@ops.test', 'admin', 'super_admin', now).lastInsertRowid;
  const PUR1 = U.run('Stores Officer', 'stores@ops.test', 'staff', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head', 'phead@ops.test', 'staff', 'purchase_stores', now).lastInsertRowid;
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '\"super_admin\"', ?)").run(now);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const rules = require('../services/ops-rules');

  // ---- API
  const g = await api('GET', '/settings/ops-rules', null, users.rajesh);
  check('defaults: punch-in required, no target-date rule, PO limit 0', g.status === 200 && g.body.rules.service_require_punch_in === true && g.body.rules.production_require_target === false && g.body.rules.purchase_po_limit === 0, JSON.stringify(g.body));
  const notSa = await api('PUT', '/settings/ops-rules', { service_require_punch_in: true, production_require_target: true, purchase_po_limit: 0 }, PUR2);
  const bad = await api('PUT', '/settings/ops-rules', { service_require_punch_in: true, production_require_target: false, purchase_po_limit: -5 }, SA);
  check('only the Super Admin saves; a negative limit is refused', notSa.status === 403 && bad.status === 400, `${notSa.status} ${bad.status}`);
  const ok = await api('PUT', '/settings/ops-rules', { service_require_punch_in: false, production_require_target: true, purchase_po_limit: 50000 }, SA);
  const aud = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'ops_rules_changed'").get().n;
  check('the Super Admin saves the rules and the change is audited', ok.status === 200 && ok.body.rules.purchase_po_limit === 50000 && aud === 1, `${ok.status} audit ${aud}`);

  // ---- Punch-in (rule now off)
  const { isEngineerAvailable } = require('../services/service-assignment');
  const eng = { is_active: 1, availability_status: 'Not Checked In' };
  const offAvail = isEngineerAvailable(eng, new Map(), 1);
  const brk = isEngineerAvailable({ is_active: 1, availability_status: 'On Break' }, new Map(), 1);
  rules.saveRules({ service_require_punch_in: true, production_require_target: true, purchase_po_limit: 50000 });
  const onAvail = isEngineerAvailable(eng, new Map(), 1);
  check('punch-in rule: off = an engineer not punched in gets tickets; on = skipped; on a break = always skipped', offAvail === true && onAvail === false && brk === false, `${offAvail} ${onAvail} ${brk}`);

  // ---- Production target date (rule on)
  const prod = require('../services/production-panel'); prod.ensureSchema();
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-OR1','Ravi','Ops Foods','9845500301','Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(users.rajesh, now - 40 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-OR1','ENQ-OR1','Pouch Packing Machine','500000',?,'confirmed','Production & Dispatch','in_progress','pending')").run(now - 30 * DAY);
  db.prepare("INSERT INTO production_jobs (order_id, status, started_at, created_at) VALUES ('ORD-OR1','in_progress',?,?)").run(now - 10 * DAY, now - 10 * DAY);
  const P = row(users.production);
  const blocked = tryCall(() => prod.setStage(P, 'ORD-OR1', 'material', { status: 'in_progress' }));
  db.prepare('UPDATE production_jobs SET target_date = ? WHERE order_id = ?').run(now + 20 * DAY, 'ORD-OR1');
  const allowed = tryCall(() => prod.setStage(P, 'ORD-OR1', 'material', { status: 'in_progress' }));
  check('target-date rule: a job with no target date cannot move a stage; once set, it can', /^409 .*target completion date/.test(blocked) && allowed === 'ok', `${blocked} | ${allowed}`);

  // ---- Purchase order limit (company policy: Super Admin only)
  const pur = require('../services/purchase-panel'); pur.ensureSchema();
  db.prepare("INSERT INTO vendors (id, name, status, created_at) VALUES ('VEN-OR1','Ops Supplier','active',?)").run(now);
  const po = (id, lines, by = PUR1) => {
    db.prepare("INSERT INTO purchase_orders (id, vendor_id, status, created_by, created_at, submitted_at) VALUES (?, 'VEN-OR1', 'submitted', ?, ?, ?)").run(id, by, now, now);
    for (const [q, price] of lines) db.prepare('INSERT INTO purchase_order_lines (po_id, description, qty, unit, unit_price) VALUES (?, ?, ?, ?, ?)').run(id, 'Part', q, 'nos', price);
  };
  po('PO-OR-SMALL', [[2, 10000]]); po('PO-OR-BIG', [[2, 40000]]); po('PO-OR-NOPRICE', [[1, 5000], [1, null]]); po('PO-OR-OWN', [[1, 1000]], PUR2);
  const H = row(PUR2);
  const small = tryCall(() => pur.decidePo(H, 'PO-OR-SMALL', { decision: 'approve' }));
  const big = tryCall(() => pur.decidePo(H, 'PO-OR-BIG', { decision: 'approve' }));
  const noPrice = tryCall(() => pur.decidePo(H, 'PO-OR-NOPRICE', { decision: 'approve' }));
  const own = tryCall(() => pur.decidePo(H, 'PO-OR-OWN', { decision: 'approve' }));
  check('PO limit ₹50,000: the Purchase head approves a ₹20,000 PO; ₹80,000 and an unpriced line go to the Super Admin; never their own', small === 'ok' && /^403 Above your approval limit/.test(big) && /^403/.test(noPrice) && /^403/.test(own), [small, big, noPrice, own].join(' | '));
  const listed = (pur.orders(H, { status: 'all' }).items || []).find((p) => p.id === 'PO-OR-BIG');
  check('the PO above the limit shows no Approve for the Purchase head', listed && listed.can_decide === false, JSON.stringify(listed && listed.can_decide));
  rules.saveRules({ service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0 });
  po('PO-OR-SMALL2', [[1, 1000]]);
  const zero = tryCall(() => pur.decidePo(H, 'PO-OR-SMALL2', { decision: 'approve' }));
  const saOk = tryCall(() => pur.decidePo(row(SA), 'PO-OR-BIG', { decision: 'approve' }));
  check('limit 0: only the Super Admin approves (the head is refused even for ₹1,000; the Super Admin approves the big one)', /^403/.test(zero) && saOk === 'ok', `${zero} | ${saOk}`);

  // ---- Marketing: budget warning share + campaigns to recommend (manager cannot give the final approval)
  const MM = U.run('Marketing Manager', 'mm@ops.test', 'staff', 'marketing_manager', now).lastInsertRowid;
  const badPct = await api('PUT', '/settings/ops-rules', { service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0, marketing_budget_warn_pct: 30 }, SA);
  const setPct = await api('PUT', '/settings/ops-rules', { service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0, marketing_budget_warn_pct: 60 }, SA);
  check('budget warning: 30% refused (50-100), 60% saved', badPct.status === 400 && setPct.status === 200 && setPct.body.rules.marketing_budget_warn_pct === 60, `${badPct.status} ${setPct.status}`);
  const C = db.prepare("INSERT INTO marketing_campaigns (id, title, channel, budget, approved_budget, actual_spend, status, requested_by, created_at) VALUES (?, ?, 'Google Ads', ?, ?, ?, ?, ?, ?)");
  C.run('MKT-OR1', 'Ops campaign', 100000, 100000, 50000, 'active', MM, now);
  C.run('MKT-OR2', 'Awaiting budget', 40000, null, 0, 'requested', MM, now);
  const sp1 = await api('POST', '/marketing/MKT-OR1/spend', { amount: 5000, description: 'Ads' }, MM);
  const sp2 = await api('POST', '/marketing/MKT-OR1/spend', { amount: 10000, description: 'Ads' }, MM);
  const sp3 = await api('POST', '/marketing/MKT-OR1/spend', { amount: 5000, description: 'Ads' }, MM);
  const warn = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Campaign MKT-OR1 has used%'").get(SA).n;
  check('the Super Admin is told once when spend crosses 60% (55% no, 65% yes, 70% not again)', sp1.status === 201 && sp2.status === 201 && sp3.status === 201 && warn === 1, `${sp1.status} ${sp2.status} ${sp3.status} notices ${warn}`);
  const desk = await api('GET', '/marketing-panel', null, MM);
  check('the Marketing panel uses the setting: MKT-OR1 (70%) is near budget, warning 60%', desk.status === 200 && desk.body.budget_warn_pct === 60 && desk.body.kpis.near_budget >= 1, JSON.stringify(desk.body && { pct: desk.body.budget_warn_pct, near: desk.body.kpis && desk.body.kpis.near_budget }));
  const toRec1 = desk.body.kpis.to_recommend;
  await api('POST', '/approvals/recommend', { type: 'campaign', id: 'MKT-OR2', recommendation: 'approve', remarks: 'Good plan for the expo' }, MM);
  const toRec2 = (await api('GET', '/marketing-panel', null, MM)).body.kpis.to_recommend;
  check('"Campaigns to recommend" drops once the manager has recommended', toRec1 >= 1 && toRec2 === toRec1 - 1, `${toRec1} -> ${toRec2}`);

  // ---- Dealer: agreement / authorised products rule, and dealer-safe alerts
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_products, agreement_end_date, created_at) VALUES (?, ?, 'dealer', 'active', 'Karnataka', ?, ?, ?)");
  D.run('DLR-OR1', 'Valid Dealer', 'Pouch Packing Machine', now + 100 * DAY, now);
  D.run('DLR-OR2', 'Expired Dealer', null, now - 5 * DAY, now);
  const DU = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?, ?, 'x', 'staff', 'dealer', 'self_leads_only', 'Karnataka', 'Karnataka', ?, 1, 0, ?)");
  const DV = DU.run('Valid Dealer User', 'dv@ops.test', 'DLR-OR1', now).lastInsertRowid;
  const DX = DU.run('Expired Dealer User', 'dx@ops.test', 'DLR-OR2', now).lastInsertRowid;
  // Dealer 2.18 (4 Dec 2026): dealers register through the dealer portal, which hands the enquiry to the same leads
  // handler - so the agreement / product rule below still applies there.
  const reg = (uid, product, phone) => api('POST', '/dealer-portal/enquiries', { name: 'Dealer Customer', company: `Co ${phone}`, phone, state: 'Karnataka', city: 'Bengaluru', product, product_category: product, description: 'Needs a machine for a new line' }, uid);
  const offExpired = await reg(DX, 'Filling Machine', '9811300001');
  rules.saveRules({ service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0, dealer_enforce_agreement: true });
  const onExpired = await reg(DX, 'Filling Machine', '9811300002');
  const onWrongProd = await reg(DV, 'Filling Machine', '9811300003');
  const onRightProd = await reg(DV, 'Pouch Packing Machine', '9811300004');
  check('dealer rule off: an expired dealer still registers; on: expired refused, unauthorised product refused, authorised product accepted',
    offExpired.status < 300 && onExpired.status === 403 && onExpired.body.code === 'DEALER_AGREEMENT_ENDED' && onWrongProd.status === 403 && onWrongProd.body.code === 'DEALER_PRODUCT_NOT_AUTHORISED' && onRightProd.status < 300,
    [offExpired.status, onExpired.status, onWrongProd.status, onRightProd.status].join(' '));
  rules.saveRules({ service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0, dealer_enforce_agreement: false });
  const leadId = onRightProd.body && (onRightProd.body.id || (onRightProd.body.lead && onRightProd.body.lead.id));
  db.prepare('UPDATE leads SET sla_breached = 1, first_contacted_at = NULL, disposition = NULL, owner_id = ? WHERE id = ?').run(users.rajesh, leadId);
  // Dealer 2.18: the internal alerts list is fenced off for dealer logins (403 DEALER_SCOPE) - nothing about lateness or
  // the salesman can leak; the dealer follows the enquiry in the portal instead.
  void leadId;
  const al = await api('GET', '/reports/alerts', null, DV);
  check('dealer alerts: the internal alerts list is fenced off for dealers (no lateness or salesman name can leak)',
    al.status === 403 && (al.body || {}).code === 'DEALER_SCOPE', `${al.status} ${JSON.stringify(al.body).slice(0, 160)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
