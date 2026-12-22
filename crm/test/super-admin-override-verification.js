'use strict';

/**
 * Super Admin overrides (spec 2.1, isolated DB / server): an approval that overrides the configured limits (a quotation
 * that needs Super Admin for floor price / margin, or a discount above the approver's authority) needs a reason of at
 * least 5 characters and is written to the audit log as approval_limit_override; a normal approval within authority
 * needs no reason and is not flagged as an override.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-override', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
let server;
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function patch(route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method: 'PATCH', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: JSON.stringify(body) });
  let out = null; try { out = await res.json(); } catch (_) {}
  return { status: res.status, body: out };
}

async function run() {
  const now = Date.now(); const SE = users.rajesh; const ADMIN = users.admin;
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES ('ENQ-O1','Ravi','Kaveri Foods','9845500801','Karnataka','Bengaluru','Karnataka','Website','Pouch Packing Machine','quoted',?,?)").run(SE, now);
  const Q = db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, required_approver_tier, current_approver_tier, created_by, gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, version_number, created_at, updated_at) VALUES (?, 'ENQ-O1', 'Pouch Packing Machine', '500000', 'draft', 'pending', ?, ?, ?, 500000, ?, ?, ?, 18, ?, ?, 1, ?, ?)");
  Q.run('QT-O1', 'super_admin', 'super_admin', SE, 3, 15000, 485000, 87300, 572300, now, now);
  Q.run('QT-O2', 'state_head', 'state_head', SE, 2, 10000, 490000, 88200, 578200, now, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const noReason = await patch('/api/quotations/QT-O1/approval', { action: 'approved' }, ADMIN);
  check('an exception that needs Super Admin cannot be approved without a reason', noReason.status === 400 && /reason/i.test(noReason.body.error || ''), `${noReason.status} ${JSON.stringify(noReason.body)}`);
  const shortReason = await patch('/api/quotations/QT-O1/approval', { action: 'approved', reason: 'ok' }, ADMIN);
  check('a too-short reason is refused', shortReason.status === 400, String(shortReason.status));
  const ok = await patch('/api/quotations/QT-O1/approval', { action: 'approved', reason: 'Strategic customer, board approved the floor price' }, ADMIN);
  const log = db.prepare("SELECT details FROM audit_logs WHERE action = 'approval_limit_override' AND entity_id = 'QT-O1'").get();
  check('with a reason it is approved and logged as an override with the reason', ok.status === 200 && db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-O1'").get().approval_status === 'approved' && log && /board approved/.test(log.details), `${ok.status} ${log ? 'logged' : 'no log'}`);
  const normal = await patch('/api/quotations/QT-O2/approval', { action: 'approved' }, ADMIN);
  const normalLog = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'approval_limit_override' AND entity_id = 'QT-O2'").get().n;
  check('a normal approval within authority needs no reason and is not flagged as an override', normal.status === 200 && normalLog === 0, `${normal.status} ${normalLog}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
