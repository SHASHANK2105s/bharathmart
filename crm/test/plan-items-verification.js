'use strict';
/**
 * Owner plan items (4 Nov 2026):
 *   D  with the Sales Engineer limit set to 0% and approvals routed to the Super Admin (Setup), a typed discount goes to the Super Admin
 *   L  a leaver's open enquiries go to the reporting manager (or the unassigned queue); their sessions end
 *   S  a service / spare-part request raised by sales reaches the service desk and the Super Admin
 *   A  daily allowance by role and city class; a claim above the day's allowance is held to it
 *   B  budget vs actual: budgets per person and month, actual claims, over-budget flagged to the Super Admin
 *   U  important updates: Today feed and Super Admin bell; an action by the Super Admin is not sent back to them
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'plan-items', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
async function form(route, fields, uid) {
  const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  const res = await fetch(`${server.baseUrl}${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SE2 = users.seKA; const BH = users.bhKA; const SA = users.admin;
    const now = Date.now(); const today = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
      VALUES ('PI-1', 'Plan Item Sealer', 'Band Sealers', 500000, 0, 15, 18, 1, ?)`).run(now);
    for (const u of [SE, SE2]) db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(u, today, now, now);
    const lead = (id, owner) => db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
      VALUES (?,?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Sealer','assigned',?,?)`).run(id, `${id} Customer`, `${id} Foods`, '98765' + id.replace(/\D/g, '').padStart(5, '0').slice(-5), `${id.toLowerCase()}@x.test`, owner, now);
    lead('PI-L1', SE); lead('PI-L2', SE2); lead('PI-L3', SE2);
    db.prepare('UPDATE users SET max_discount_pct = 5 WHERE id = ?').run(SE);
    server = await tb.startTestServer();
    const items = [{ product_code: 'PI-1', quantity: 1 }];

    // D: with the Sales Engineer limit at 0% (Setup) and approvals routed to the Super Admin, a typed discount goes to the Super Admin
    db.prepare('UPDATE users SET max_discount_pct = 0 WHERE id = ?').run(SE);
    db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '\"super_admin\"', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(now);
    let r = await call('POST', '/api/quotations', { lead_id: 'PI-L1', items, discount_pct: 3, discount_reason: 'Asked' }, SE);
    check('D1 Sales Engineer limit 0% + approvals to the Super Admin (both settings): a typed 3% discount goes to the Super Admin', r.status === 201 && r.body.approval_status === 'pending' && r.body.required_approver_tier === 'super_admin', JSON.stringify({ s: r.status, a: r.body && r.body.approval_status, t: r.body && r.body.required_approver_tier }));
    r = await call('POST', '/api/quotations', { lead_id: 'PI-L1', items }, SE);
    check('D3 at the list price nothing needs approval', r.status === 201 && r.body.approval_status === 'not_required');

    // L
    db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(BH, SE2);
    db.prepare(`INSERT INTO tasks (lead_id, type, owner_id, due_date, status, created_at) VALUES ('PI-L2', 'call', ?, ?, 'open', ?)`).run(SE2, today, now);
    r = await call('PATCH', `/api/auth/users/${SE2}`, { is_active: false, account_status: 'deactivated' }, SA);
    const l2 = db.prepare("SELECT owner_id FROM leads WHERE id = 'PI-L2'").get(); const t2 = db.prepare("SELECT owner_id FROM tasks WHERE lead_id = 'PI-L2'").get();
    // 10 Dec 2026 owner rule (services/leaver-handover.js): open enquiries go to an eligible Sales Engineer (verified coverage, lowest
    // workload), not to the manager; the open task follows its enquiry.
    const heir = l2.owner_id ? db.prepare('SELECT tier, is_active FROM users WHERE id = ?').get(l2.owner_id) : null;
    check('L1 deactivating a salesperson moves their open enquiries and tasks to an eligible Sales Engineer', r.status === 200 && r.body.handover && r.body.handover.moved === 2 && l2.owner_id !== SE2 && heir && heir.tier === 'sales_engineer' && heir.is_active === 1 && t2.owner_id === l2.owner_id, JSON.stringify({ s: r.status, h: r.body.handover, l2, t2, heir }));
    check('L2 each move is in the audit log', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_reassigned_leaver'").get().n === 2);
    // 6 Nov 2026: a suspension is temporary, so the person keeps their customers (only a deactivation hands work over).
    const ownedBefore = db.prepare('SELECT COUNT(*) n FROM leads WHERE owner_id = ?').get(SE).n;
    r = await call('PATCH', `/api/auth/users/${SE}`, { account_status: 'suspended' }, SA);
    const ownedAfter = db.prepare('SELECT COUNT(*) n FROM leads WHERE owner_id = ?').get(SE).n;
    check('L3 suspending a salesperson keeps their enquiries with them (no hand-over)', r.status === 200 && !r.body.handover && ownedBefore > 0 && ownedAfter === ownedBefore, JSON.stringify({ s: r.status, h: r.body && r.body.handover, ownedBefore, ownedAfter }));
    await call('PATCH', `/api/auth/users/${SE}`, { account_status: 'active' }, SA);

    // S
    r = await call('POST', '/api/service-complaints', { lead_id: 'PI-L1', name: 'PI-L1 Customer', phone: '9876500001', state: 'Karnataka', city: 'Bengaluru', complaint: '[Spare part needed] heater element (raised by sales)', priority: 'high' }, SE);
    check('S1 a sales engineer raises a spare-part request for their customer; it reaches the service desk', r.status === 201 && r.body && r.body.id, JSON.stringify({ s: r.status, e: r.body && r.body.error }));
    const saBell = () => db.prepare("SELECT title, message FROM notifications WHERE type = 'sa_update' AND user_id = ? ORDER BY id").all(SA);
    check('S2 the Super Admin gets it in the notifications', saBell().some((n) => /^Service complaint/.test(n.title) && /Rajesh/.test(n.message)), JSON.stringify(saBell().map((n) => n.title)));

    // A
    r = await call('POST', '/api/expenses/policy-rates', { category: 'Daily Allowance', employee_tier: 'sales_engineer', city_class: 'metro', daily_cap: 800, effective_from: '2026-01-01' }, SA);
    check('A1 the Super Admin sets a daily allowance for Sales Engineers in metro cities', r.status === 201 && r.body.city_class === 'metro', JSON.stringify(r.body));
    r = await form('/api/expenses', { visit_date: today, category: 'Daily Allowance', amount: 800 }, SE);
    check('A2 a daily-allowance claim without a city class is refused', r.status === 400 && /city class/i.test(r.body.error));
    r = await form('/api/expenses', { visit_date: today, category: 'Daily Allowance', amount: 1000, city_class: 'non_metro' }, SE);
    check('A3 no allowance set for that city class: refused with the reason', r.status === 400 && /No daily allowance/.test(r.body.error));
    r = await form('/api/expenses', { visit_date: today, category: 'Daily Allowance', amount: 1000, city_class: 'metro' }, SE);
    const ev = r.body && db.prepare('SELECT * FROM field_expense_policy_evaluations WHERE expense_id = ?').get(r.body.id);
    check('A4 a metro claim above the day\'s allowance is held to Rs 800 (policy evaluation) and stores the city class', r.status === 201 && ev && Number(ev.allowed_amount) === 800 && db.prepare('SELECT city_class FROM field_expenses WHERE id = ?').get(r.body.id).city_class === 'metro', JSON.stringify({ s: r.status, ev, e: r.body && r.body.error }));

    // B
    const month = today.slice(0, 7);
    r = await call('PUT', '/api/expenses/budgets', { month, user_id: SE, amount: 1500 }, SE);
    check('B1 a Sales Engineer cannot set budgets', r.status === 403);
    r = await call('PUT', '/api/expenses/budgets', { month, user_id: SE, amount: 1500 }, SA);
    check('B2 the Super Admin sets a monthly budget', r.status === 200 && r.body.row && r.body.row.budget === 1500, JSON.stringify(r.body));
    r = await form('/api/expenses', { visit_date: today, category: 'Toll', amount: 700 }, SE);
    r = await call('GET', `/api/expenses/budgets?month=${month}`, null, SA);
    const mine = (r.body.rows || []).find((x) => x.user_id === SE);
    check('B3 budget vs actual: claimed 1,700 against 1,500, over by 200', mine && mine.actual === 1700 && mine.over && mine.remaining === -200 && mine.used_pct === 113, JSON.stringify(mine));
    check('B4 going over the budget is an important update for the Super Admin', saBell().some((n) => /Expense budget exceeded/.test(n.title)));
    r = await call('GET', `/api/expenses/budgets?month=${month}`, null, SE);
    check('B5 a Sales Engineer sees only their own budget line', r.status === 200 && r.body.rows.every((x) => x.user_id === SE) && r.body.can_edit === false);

    // U
    r = await call('GET', '/api/admin/today', null, SA);
    const feed = (r.body && r.body.updates) || [];
    check('U1 Today shows the important updates (newest first, with who and the customer)', r.status === 200 && feed.length >= 4 && feed.some((u) => /^service_complaint_(created|unassigned)$/.test(u.kind) && u.who && u.customer) && feed[0].at >= feed[feed.length - 1].at, JSON.stringify(feed.slice(0, 3)));
    check('U2 actions by the Super Admin are in the feed but not sent back to their own bell', feed.some((u) => u.kind === 'deactivated') && !saBell().some((n) => /User deactivated/.test(n.title)));
    r = await call('GET', '/api/notifications/settings', null, SA);
    check('U3 the Super Admin updates can be switched off like other notifications', r.status === 200 && JSON.stringify(r.body).includes('sa_update'));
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
