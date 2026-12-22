'use strict';

/**
 * Approval notifications across the hierarchy:
 *  SE-105  the approver the request is routed to (Branch Head 2%, State Head 6%, Sales Head 9%,
 *          Super Admin 12%) is notified; a revision that needs approval again notifies again.
 *  SE-106  the Sales Engineer is notified when the request is approved or rejected.
 *  SE-107  a quote below the minimum margin, or at/above the high-value amount, needs approval
 *          even with no discount (seeded thresholds, unchanged).
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'approval-notify', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const notified = (qid) => db.prepare("SELECT n.user_id, u.tier FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.type = 'quotation_approval_requested' AND n.entity_id LIKE ?").all(`${qid}:%`);

async function run() {
  const SE = users.rajesh; const BH = users.bhKA; const SH = users.shKA; const SA = users.admin;
  const SALES_HEAD = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at) VALUES ('Notify Sales Head','notify.saleshead@example.invalid','x','staff','sales_head','all_india',1,0,?)`).run(Date.now()).lastInsertRowid);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-AN-1','Notify Buyer','Notify Foods','9876599931','an@foods.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  const addItem = (code, price, cost) => db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?,?,'Packaging Machinery',?,?,10,18,1,?)`).run(code, `Item ${code}`, price, cost, Date.now());
  addItem('AN-STD', 500000, 300000); addItem('AN-THIN', 500000, 480000); addItem('AN-BIG', 3000000, 1500000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const quote = (code, extra = {}) => json('POST', '/api/quotations', { lead_id: 'ENQ-AN-1', item: `Item ${code}`, items: [{ item_name: `Item ${code}`, product_code: code, quantity: 1 }], ...extra }, SE);

  // SE-105: each level is notified.
  const want = { 2: ['branch_head', BH], 6: ['state_head', SH], 9: ['sales_head', SALES_HEAD], 12: ['super_admin', SA] };
  const ids = {};
  for (const pct of [2, 6, 9, 12]) {
    const r = await quote('AN-STD', { discount_pct: pct, discount_reason: `Test ${pct}%` });
    ids[pct] = r.body.id;
    const who = notified(r.body.id);
    const [tier, uid] = want[pct];
    check(`${pct}% request: routed to ${tier}, and that approver is notified (Super Admin too); the requesting engineer is not`,
      r.body.approval_status === 'pending' && r.body.required_approver_tier === tier && who.some((w) => w.user_id === uid) && who.some((w) => w.user_id === SA) && !who.some((w) => w.user_id === SE),
      `tier=${r.body.required_approver_tier} notified=${JSON.stringify(who.map((w) => w.tier))}`);
  }
  const otherBh = users.bhTN;
  check('a Branch Head of another state is not notified about a Karnataka request', !notified(ids[2]).some((w) => w.user_id === otherBh), JSON.stringify(notified(ids[2])));

  // SE-106: decisions reach the engineer.
  const ok = await json('POST', `/api/quotations/${ids[2]}/discount-decision`, { action: 'approved', reason: 'OK' }, BH);
  const okNote = db.prepare("SELECT title FROM notifications WHERE type = 'quotation_event' AND user_id = ? AND title LIKE ?").get(SE, `%${ids[2]} approved%`);
  check('when the Branch Head approves, the Sales Engineer gets an "approved" notification', ok.status === 200 && Boolean(okNote), `${ok.status} ${okNote && okNote.title}`);
  const superAdminMissingReason = await json('POST', `/api/quotations/${ids[12]}/discount-decision`, { action: 'approved' }, SA);
  check('Super Admin approval routed above ordinary limits requires a reason', superAdminMissingReason.status === 400 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(ids[12]).approval_status === 'pending', `${superAdminMissingReason.status} ${superAdminMissingReason.body && superAdminMissingReason.body.error}`);
  const superAdminWithReason = await json('POST', `/api/quotations/${ids[12]}/discount-decision`, { action: 'approved', reason: 'Commercial exception reviewed by company owner' }, SA);
  const superAdminApprovalAudit = db.prepare("SELECT remarks FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approved' ORDER BY id DESC LIMIT 1").get(ids[12]);
  check('Super Admin approval reason is retained in the approval audit history', superAdminWithReason.status === 200 && superAdminApprovalAudit?.remarks === 'Commercial exception reviewed by company owner', `${superAdminWithReason.status} ${superAdminApprovalAudit?.remarks}`);
  const lowerOverrideQuote = await quote('AN-STD', { discount_pct: 12, discount_reason: 'Customer requested an exception' });
  const lowerMissingReason = await json('POST', `/api/quotations/${lowerOverrideQuote.body.id}/discount-decision`, { action: 'approve_lower', approved_discount_pct: 10 }, SA);
  check('Super Admin lower-discount override also requires a reason', lowerMissingReason.status === 400 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(lowerOverrideQuote.body.id).approval_status === 'pending', `${lowerMissingReason.status} ${lowerMissingReason.body && lowerMissingReason.body.error}`);
  const lowerWithReason = await json('POST', `/api/quotations/${lowerOverrideQuote.body.id}/discount-decision`, { action: 'approve_lower', approved_discount_pct: 10, reason: 'Approved at a lower discount after margin review' }, SA);
  const lowerApprovalAudit = db.prepare("SELECT remarks FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approve_lower' ORDER BY id DESC LIMIT 1").get(lowerOverrideQuote.body.id);
  check('Super Admin lower-discount reason is retained in the approval audit history', lowerWithReason.status === 200 && lowerApprovalAudit?.remarks === 'Approved at a lower discount after margin review', `${lowerWithReason.status} ${lowerApprovalAudit?.remarks}`);
  const no = await json('POST', `/api/quotations/${ids[6]}/discount-decision`, { action: 'rejected', reason: 'Too high' }, SH);
  const noNote = db.prepare("SELECT title FROM notifications WHERE type = 'quotation_event' AND user_id = ? AND title LIKE ?").get(SE, `%${ids[6]} rejected%`);
  check('when the State Head rejects, the Sales Engineer gets a "rejected" notification', no.status === 200 && Boolean(noNote), `${no.status} ${noNote && noNote.title}`);

  // SE-105: a revision that needs approval again notifies again (it used to be swallowed).
  const before = notified(ids[2]).filter((w) => w.user_id === BH).length;
  const rev = await json('PUT', `/api/quotations/${ids[2]}`, { items: [{ item_name: 'Item AN-STD', product_code: 'AN-STD', quantity: 1 }], discount_pct: 4, discount_reason: 'Customer asked for more' }, SE);
  const after = notified(ids[2]).filter((w) => w.user_id === BH).length;
  check('a revised quote that needs approval again notifies the Branch Head again (new version, new notification)',
    rev.status === 200 && rev.body.approval_status === 'pending' && Number(rev.body.version_number) === 2 && after === before + 1, `status=${rev.status} approval=${rev.body && rev.body.approval_status} v=${rev.body && rev.body.version_number} bh ${before}->${after}`);

  // SE-107: the margin floor is checked when a discount is applied (engine design: a list price is
  // the approved price). A Branch Head's 1% is within their own 5% authority, so only the margin
  // floor can send the thin-margin quote for approval.
  const bhQuote = (code) => json('POST', '/api/quotations', { lead_id: 'ENQ-AN-1', item: `Item ${code}`, items: [{ item_name: `Item ${code}`, product_code: code, quantity: 1 }], discount_pct: 1, discount_reason: 'Margin test' }, BH);
  const fine = await bhQuote('AN-STD');
  const thin = await bhQuote('AN-THIN');
  check('a 1% discount within the Branch Head\'s authority is approved directly on a normal-margin item', fine.status === 201 && fine.body.approval_status === 'approved', `approval=${fine.body && fine.body.approval_status}`);
  check('the same 1% on an item that falls below the minimum margin goes for higher approval, and that approver is notified',
    thin.status === 201 && thin.body.approval_status === 'pending' && thin.body.required_approver_tier && notified(thin.body.id).length > 0, `approval=${thin.body && thin.body.approval_status} tier=${thin.body && thin.body.required_approver_tier}`);
  const listThin = await quote('AN-THIN');
  check('(design, unchanged) at the list price itself the margin floor is not checked: no approval needed', listThin.body.approval_status === 'not_required', `approval=${listThin.body.approval_status}`);
  const big = await quote('AN-BIG');
  check('at or above the high-value amount with no discount: approval is required and the approver is notified', big.body.approval_status === 'pending' && notified(big.body.id).length > 0, `approval=${big.body.approval_status} total=${big.body.total_amount} tier=${big.body.required_approver_tier}`);
  const plain = await quote('AN-STD');
  check('a normal quote at list price needs no approval and notifies nobody', plain.body.approval_status === 'not_required' && notified(plain.body.id).length === 0, `approval=${plain.body.approval_status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
