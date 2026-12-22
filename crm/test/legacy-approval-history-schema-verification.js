'use strict';
/**
 * Older databases (the development DB, and any created before the current schema) have
 * quotation_discount_approvals.target_approver_tier NOT NULL with no default. Every approval-history insert
 * left it out, so on those databases "Customer wants a better price" failed with a 500 ("Request failed", 7 Nov 2026),
 * and so did a new quotation needing approval, escalation, approve / approve lower / reject and the SLA sweep.
 * Every insert now fills it. This suite rebuilds the table in the legacy shape on an isolated DB and runs each path:
 *   L1 a new quotation needing approval (submitted)
 *   L2 escalation by the Branch Head (escalated)
 *   L3 automatic SLA escalation (escalated, system)
 *   L4 the Sales Engineer's "Customer wants a better price" on a sent quotation (resubmitted, to the Super Admin)
 *   L5 the Super Admin approves (approved)
 *   L6 the Super Admin approves a lower discount (approve_lower)
 *   L7 the Super Admin rejects with a reason (rejected)
 *   L8 every history row names the tier the request was for
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'legacy-approval-history', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');
const { runApprovalSlaSweep } = require('../services/approval-sla');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
async function call(method, route, body, u) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(u)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data || {} };
}
const hist = (id) => db.prepare('SELECT action, target_approver_tier FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY id').all(id);
const H = 3600000;

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    // The legacy table shape, exactly as the development database has it.
    db.exec(`DROP TABLE IF EXISTS quotation_discount_approvals;
      CREATE TABLE quotation_discount_approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, quotation_id TEXT NOT NULL, lead_id TEXT, requested_by INTEGER NOT NULL,
        requested_discount_pct REAL NOT NULL, requested_discount_amount REAL NOT NULL DEFAULT 0, base_selling_price REAL NOT NULL DEFAULT 0,
        quantity INTEGER NOT NULL DEFAULT 1, final_quotation_value REAL NOT NULL DEFAULT 0, reason TEXT, target_approver_tier TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', approved_discount_pct REAL, approved_discount_amount REAL, decided_by INTEGER, decided_by_tier TEXT,
        decided_at INTEGER, comments TEXT, created_at INTEGER NOT NULL,
        version_number INTEGER DEFAULT 1, requested_by_tier TEXT, discount_amount REAL DEFAULT 0, base_amount REAL DEFAULT 0, net_amount REAL DEFAULT 0,
        discount_reason TEXT, action TEXT, actor_id INTEGER, actor_name TEXT, actor_tier TEXT, escalated_to_tier TEXT, remarks TEXT);`);
    const se = row(users.rajesh); const bh = row(users.bhKA); const admin = row(users.admin);
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-LEG-1','Legacy Customer','Legacy Foods','9876501111','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se.id, Date.now());
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const seMax = Number(getEffectiveDiscountPolicy(se, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' }).max_discount_pct) || 0;
    const newQuote = (name, extra = {}) => call('POST', '/api/quotations', { lead_id: 'ENQ-LEG-1', item: name, items: [{ item_name: name, quantity: 1, unit_price: 200000 }], valid_till: '2099-12-31', ...extra }, se);

    const q1 = await newQuote('LEG-LINE-1', { discount_pct: seMax + 1, discount_reason: 'legacy test' });
    check('L1 a new quotation needing approval is saved and goes for approval', q1.status === 201 && q1.body.approval_status === 'pending' && hist(q1.body.id).some((h) => h.action === 'submitted'),
      `${q1.status} ${q1.body.approval_status} ${q1.body.error || ''}`);

    const tier1 = q1.body.required_approver_tier;
    const esc = await call('PATCH', `/api/quotations/${q1.body.id}/approval`, { action: 'escalated', reason: 'needs higher authority' }, tier1 === 'branch_head' ? bh : admin);
    check('L2 escalation is saved', esc.status === 200 && hist(q1.body.id).some((h) => h.action === 'escalated'), `${esc.status} ${esc.body.error || ''} (first approver ${tier1})`);

    const q2 = await newQuote('LEG-LINE-2', { discount_pct: seMax + 1, discount_reason: 'legacy sla' });
    db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('approval_escalation_hours', '48', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(admin.id, Date.now());
    const before = hist(q2.body.id).length;
    let sweepError = '';
    try { runApprovalSlaSweep(Date.now() + 100 * H); } catch (e) { sweepError = e.message; }
    const after = hist(q2.body.id);
    check('L3 the automatic SLA escalation is saved', !sweepError && (after.length > before ? after.some((h) => h.action === 'escalated') : q2.body.required_approver_tier === 'super_admin'),
      `${sweepError} rows ${before}->${after.length} tier=${q2.body.required_approver_tier}`);

    // A sent quotation at list price, then the customer asks for less.
    const q3 = await newQuote('LEG-LINE-3');
    db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(q3.body.id);
    const better = (id) => call('PATCH', `/api/quotations/${id}`, { expected_price: '180000', expected_price_reason: 'competitor offer', change_reason: 'Customer asked for 180000: competitor offer' }, se);
    const b3 = await better(q3.body.id);
    check('L4 "Customer wants a better price" is saved and goes to the Super Admin', b3.status === 200 && b3.body.approval_status === 'pending' && b3.body.required_approver_tier === 'super_admin'
      && hist(q3.body.id).some((h) => h.action === 'resubmitted' && h.target_approver_tier === 'super_admin'), `${b3.status} ${b3.body.approval_status}/${b3.body.required_approver_tier} ${b3.body.error || ''}`);

    const a3 = await call('PATCH', `/api/quotations/${q3.body.id}/approval`, { action: 'approved', reason: 'ok, repeat customer' }, admin);
    check('L5 the Super Admin approves it', a3.status === 200 && a3.body.approval_status === 'approved' && hist(q3.body.id).some((h) => h.action === 'approved'), `${a3.status} ${a3.body.error || ''}`);

    const q4 = await newQuote('LEG-LINE-4'); db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(q4.body.id);
    await better(q4.body.id);
    const l4 = await call('PATCH', `/api/quotations/${q4.body.id}/approval`, { action: 'approve_lower', approved_discount_pct: 5, reason: 'meet halfway' }, admin);
    check('L6 the Super Admin approves a lower discount', l4.status === 200 && hist(q4.body.id).some((h) => h.action === 'approve_lower'), `${l4.status} ${l4.body.error || ''}`);

    const q5 = await newQuote('LEG-LINE-5'); db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(q5.body.id);
    await better(q5.body.id);
    const r5 = await call('PATCH', `/api/quotations/${q5.body.id}/approval`, { action: 'rejected', reason: 'price too low' }, admin);
    check('L7 the Super Admin rejects it with a reason', r5.status === 200 && r5.body.approval_status === 'rejected' && hist(q5.body.id).some((h) => h.action === 'rejected'), `${r5.status} ${r5.body.error || ''}`);

    const all = db.prepare('SELECT action, target_approver_tier FROM quotation_discount_approvals').all();
    check('L8 every history row names the tier it was for', all.length >= 8 && all.every((h) => h.target_approver_tier), JSON.stringify(all));
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
