'use strict';

/**
 * D4 B1: "approve a lower discount" creates a NEW revision. The version the Sales Engineer
 * submitted (requested discount) is archived exactly like the revise flow archives it, the
 * quotation moves to the next version at the approved discount, and earlier snapshots stay
 * immutable. P1/P2 behaviour stays: revision PDF, portal gating, conversion gate, accepted revision.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'approve-lower-revision', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function raw(route, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: userId ? { Cookie: `tp_token=${tokenFor(userId)}` } : {} });
  return { status: res.status, type: res.headers.get('content-type') || '', buf: Buffer.from(await res.arrayBuffer()) };
}
const quote = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
const revs = (id) => db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number, id').all(id);

async function run() {
  const se = users.rajesh; const bh = users.bhKA;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, today, Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-APL-1','Lower Discount Customer','Lower Foods','9876560001','buyer@lowerfoods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // P13 fixture adaptation: the seeded Sales Engineer policy is now 0% (D4). This suite's later 1%
  // edit is meant to stay within the engineer's own limit (so v3 can be shared, accepted and won),
  // and the 4% request must still exceed it; this engineer gets the per-user 3% it was written for.
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id = ?').run(se);
  // D-B (P17): this suite is about approving a lower discount, not hand-typed items, so the item is put on the price list at the same price (totals
  // unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('APL-APPM', 'Auto Pouch Packing Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Sales Engineer asks for 4% (above the seeded engineer limit) -> pending with the Branch Head.
  const created = await json('POST', '/api/quotations', {
    lead_id: 'ENQ-APL-1', item: 'Auto Pouch Packing Machine', discount_pct: 4, discount_reason: 'Competitor offer',
    items: [{ item_name: 'Auto Pouch Packing Machine', quantity: 1, unit_price: 500000 }], valid_till: Date.now() + 15 * 86400000,
  }, se);
  const qid = created.body && created.body.id;
  const before = quote(qid);
  check('precondition: 4% request is pending with the Branch Head at version 1',
    created.status === 201 && before.approval_status === 'pending' && before.required_approver_tier === 'branch_head' && Number(before.version_number) === 1 && revs(qid).length === 0,
    `status=${created.status} approval=${before && before.approval_status} tier=${before && before.required_approver_tier} v=${before && before.version_number}`);

  const decided = await json('POST', `/api/quotations/${qid}/discount-decision`, { action: 'approve_lower', approved_discount_pct: 2, reason: 'Approved at 2%' }, bh);
  const after = quote(qid);
  const r = revs(qid);
  check('approve_lower: quotation moves to version 2 at the approved 2%',
    decided.status === 200 && Number(after.version_number) === 2 && after.approval_status === 'approved' && Number(after.discount_pct) === 2 && Number(after.total_amount) === 578200,
    `status=${decided.status} v=${after.version_number} disc=${after.discount_pct} total=${after.total_amount} ${decided.body?.error || ''}`);
  check('the submitted version 1 is archived unchanged (4%, its own totals, its line items)',
    r.length === 1 && Number(r[0].version_number) === 1 && Number(r[0].discount_pct) === 4 && Number(r[0].total_amount) === Number(before.total_amount)
      && r[0].approval_status === 'pending' && JSON.parse(r[0].items_snapshot_json || '[]').length === 1 && Number(JSON.parse(r[0].items_snapshot_json)[0].discount_pct) === 4,
    `revs=${JSON.stringify(r.map((x) => ({ v: x.version_number, d: x.discount_pct, t: x.total_amount, s: x.approval_status })))}`);
  check('the archived row records why it was superseded and keeps its issue date and validity',
    r.length === 1 && /2%/.test(r[0].revision_reason || '') && Number(r[0].version_issued_at) === Number(before.created_at) && Number(r[0].valid_till) === Number(before.valid_till),
    `reason=${r[0] && r[0].revision_reason} issued=${r[0] && r[0].version_issued_at} created=${before.created_at}`);
  const hist = db.prepare("SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approve_lower'").get(qid);
  check('approval history row: requested 4%, approved 2%, recorded against the new version', hist && Number(hist.requested_discount_pct) === 4 && Number(hist.approved_discount_pct) === 2 && Number(hist.version_number) === 2, JSON.stringify(hist && { v: hist.version_number, req: hist.requested_discount_pct, app: hist.approved_discount_pct }));

  // Sales Engineer view: revision history without margin or cost.
  const seRevs = await json('GET', `/api/quotations/${qid}/revisions`, null, se);
  const seRaw = JSON.stringify(seRevs.body || '');
  check('Sales Engineer sees the archived version without margin or cost fields', seRevs.status === 200 && seRevs.body.length === 1 && !/margin_pct|unit_cost|purchase_cost/.test(seRaw), `status=${seRevs.status} n=${seRevs.body && seRevs.body.length}`);

  // Revision PDFs: archived v1 and current v2 both render.
  const pdf1 = await raw(`/api/quotations/${qid}/pdf?revision=1`, se);
  const pdf2 = await raw(`/api/quotations/${qid}/pdf`, se);
  check('revision PDF: archived version 1 and current version 2 both render as PDF', pdf1.status === 200 && /pdf/.test(pdf1.type) && pdf2.status === 200 && /pdf/.test(pdf2.type), `v1=${pdf1.status} ${pdf1.type} v2=${pdf2.status}`);

  // A later edit archives v2 and leaves v1 untouched.
  const v1Before = JSON.stringify(revs(qid)[0]);
  const edited = await json('PUT', `/api/quotations/${qid}`, { discount_pct: 1, discount_reason: 'Customer accepted 1%', change_reason: 'Reduced to 1%' }, se);
  const r2 = revs(qid);
  check('a later revision archives version 2; the version 1 snapshot is byte-for-byte unchanged',
    edited.status === 200 && Number(quote(qid).version_number) === 3 && r2.length === 2 && JSON.stringify(r2[0]) === v1Before && Number(r2[1].version_number) === 2 && Number(r2[1].discount_pct) === 2,
    `status=${edited.status} v=${quote(qid).version_number} revs=${JSON.stringify(r2.map((x) => [x.version_number, x.discount_pct]))} ${edited.body?.error || ''}`);

  // Portal gating + conversion gate + accepted revision.
  const share = await json('POST', `/api/quotations/${qid}/share-link`, {}, se);
  check('share link is issued for the current version 3', [200, 201].includes(share.status) && Number(share.body.version_number) === 3, `status=${share.status} v=${share.body && share.body.version_number} ${share.body?.error || ''}`);
  const sent = await json('POST', `/api/quotations/${qid}/send`, { channel: 'Email' }, se);
  const accepted = await json('POST', `/api/quotations/${qid}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, se);
  const won = await json('POST', `/api/quotations/${qid}/win`, {}, se);
  const order = won.body && won.body.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(won.body.order_id) : null;
  check('send, accept and win still work; the order is bound to accepted revision 3',
    [200, 201].includes(sent.status) && [200, 201].includes(accepted.status) && won.status === 200 && order && Number(order.accepted_revision) === 3 && Number(quote(qid).accepted_revision) === 3,
    `send=${sent.status} accept=${accepted.status} win=${won.status} order_rev=${order && order.accepted_revision} q_rev=${quote(qid).accepted_revision}`);

  // Self-approval still refused: the Branch Head's own 6% request (above its seeded 5%) is pending, and it cannot approve it.
  const q2 = await json('POST', '/api/quotations', { lead_id: 'ENQ-APL-1', item: 'Band Sealer', discount_pct: 6, discount_reason: 'Bulk', items: [{ item_name: 'Band Sealer', quantity: 1, unit_price: 100000 }] }, bh);
  const self = q2.body && q2.body.id ? await json('POST', `/api/quotations/${q2.body.id}/discount-decision`, { action: 'approve_lower', approved_discount_pct: 1, reason: 'self' }, bh) : { status: 0 };
  check('self-approval stays refused (403) and creates no revision', self.status === 403 && (!q2.body || revs(q2.body.id).length === 0), `create=${q2.status} self=${self.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
