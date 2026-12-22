'use strict';

const tb = require('./_bootstrap');
tb.setup({ name: 'codex-quotation-manager-revision', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
};
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    tier: u.tier,
    access_scope: u.access_scope,
    state: u.state,
    branch: u.branch,
    mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
};
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method,
    headers: {
      Cookie: `tp_token=${tokenFor(uid)}`,
      'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let response = {};
  try { response = await res.json(); } catch (_) {}
  return { status: res.status, body: response };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const se = users.rajesh;
  const sh = users.shKA;
  const sa = users.admin;
  db.prepare(`INSERT INTO leads
    (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at)
    VALUES ('ENQ-CODEX-REV', 'Revision Buyer', 'Revision Foods', '9812345678',
      'Karnataka', 'Bengaluru', 'Karnataka', 'Website',
      'Pouch Packing Machine', 'assigned', ?, ?)`).run(se, now);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const limit = await call('PUT', '/settings/salesman-discount-rule', sa, { state_head_max_pct: 4 });
  check('Super Admin can configure the State Head revision limit', limit.status === 200
    && Number(limit.body.state_head_max_pct) === 4, `${limit.status} ${JSON.stringify(limit.body)}`);

  const created = await call('POST', '/quotations', se, {
    lead_id: 'ENQ-CODEX-REV',
    item: 'Pouch Packing Machine',
    discount_pct: 0,
    discount_reason: 'Initial customer quotation',
    items: [{ item_name: 'Pouch Packing Machine', quantity: 1, unit_price: 500000 }],
    valid_till: now + 30 * 86400000,
  });
  const quotationId = created.body.id;
  check('Sales Engineer creates the quotation fixture', created.status === 201 && Boolean(quotationId),
    `${created.status} ${created.body.error || ''}`);
  if (!quotationId) return;

  const within = await call('POST', `/quotations/${quotationId}/manager-revision`, sh, {
    lines: [{ line_number: 1, discount_pct: 2 }],
    reason: 'Approved two percent discount',
  });
  const revised = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  const revisionCount = db.prepare('SELECT COUNT(*) AS n FROM quotation_revisions WHERE quotation_id = ?').get(quotationId).n;
  check('within-limit edit is approved and returned as a new draft version',
    within.status === 200 && within.body.outcome === 'approved'
      && revised.approval_status === 'approved' && revised.status === 'draft'
      && Number(revised.version_number) === 2 && revisionCount === 1,
    `${within.status} ${within.body.outcome || within.body.error || ''} v${revised.version_number}${within.status === 500 ? ` ${server.logs.join('').slice(-1800)}` : ''}`);

  const over = await call('POST', `/quotations/${quotationId}/manager-revision`, sh, {
    lines: [{ line_number: 1, discount_pct: 6 }],
    reason: 'Customer requests six percent',
  });
  const escalated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  const approval = db.prepare(`SELECT * FROM quotation_discount_approvals
    WHERE quotation_id = ? AND action = 'escalated' ORDER BY id DESC LIMIT 1`).get(quotationId);
  check('above-limit edit is routed to the Super Admin, not approved by the State Head',
    over.status === 200 && over.body.outcome === 'sent_to_super_admin'
      && escalated.approval_status === 'pending'
      && escalated.required_approver_tier === 'super_admin'
      && approval && approval.target_approver_tier === 'super_admin',
    `${over.status} ${over.body.outcome || over.body.error || ''} ${escalated.required_approver_tier}${over.status === 500 ? ` ${server.logs.join('').slice(-1800)}` : ''}`);

  db.prepare('UPDATE quotations SET created_by = ? WHERE id = ?').run(sh, quotationId);
  const own = await call('POST', `/quotations/${quotationId}/manager-revision`, sh, {
    lines: [{ line_number: 1, discount_pct: 3 }],
    reason: 'Attempt to revise own quotation',
  });
  check('State Head cannot use manager revision on their own quotation',
    own.status === 409 && own.body.code === 'REVISION_NOT_ALLOWED',
    `${own.status} ${own.body.code || own.body.error || ''}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
