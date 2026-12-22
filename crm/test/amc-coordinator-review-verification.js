'use strict';

/**
 * AMC Coordinator review (24 Nov 2026), isolated DB / server.
 * The AMC Desk has a "New AMC requests" queue: chatbot / website enquiries for AMC with no contract yet (same rule as the
 * old AMC screen). A request that already has a contract, or a closed enquiry, is not in it.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-coordinator-review', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const amcU = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('AMC Coord', 'amccoord@technopac.test', 'x', 'staff', 'amc_coordinator', 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
  const lead = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, product, source, notes, status, created_at) VALUES (?,?,?,?,'Karnataka','Mysuru',?,?,?,?,?)");
  lead.run('ENQ-AMC-R1', 'Ravi', 'Ravi Foods', '9811200001', 'AMC / Service Only', 'Website Chatbot', 'AMC request\nMachine: Pouch Packing Machine\nEstimated cost: ₹45,000', 'new', now - 3600000);
  lead.run('ENQ-AMC-R2', 'Sita', 'Sita Agro', '9811200002', 'AMC / Service Only', 'Website Chatbot', 'AMC request', 'new', now - 7200000);
  lead.run('ENQ-AMC-LOST', 'Old', 'Old Co', '9811200003', 'AMC / Service Only', 'Website Chatbot', 'AMC request', 'lost', now - 7200000);
  lead.run('ENQ-SALES', 'Buyer', 'Buyer Co', '9811200004', 'Filling Machine', 'Website', 'Wants a quote', 'new', now - 7200000);
  db.pragma('foreign_keys = OFF'); db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-R2', 'ORD-R2', 'ENQ-AMC-R2', 'Pouch', ?, ?, 4, 'active')").run(now, now + 300 * 86400000); db.pragma('foreign_keys = ON'); // fixture contract without an order row

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const d = (await api('GET', '/service-panel/amc?queue=requests', amcU)).body || {};
  const ids = (d.items || []).map((r) => r.id);
  check('the AMC Desk has a "requests" queue', d.queue === 'requests' && d.kind === 'requests', JSON.stringify({ q: d.queue, k: d.kind }));
  check('a chatbot AMC request with no contract is in it', ids.includes('ENQ-AMC-R1'), JSON.stringify(ids));
  check('a request that already has a contract is not', !ids.includes('ENQ-AMC-R2'));
  check('a lost enquiry and a sales enquiry are not', !ids.includes('ENQ-AMC-LOST') && !ids.includes('ENQ-SALES'));
  const r1 = (d.items || []).find((r) => r.id === 'ENQ-AMC-R1') || {};
  check('the row shows the machine and the estimate from the request', r1.item === 'Pouch Packing Machine' && r1.estimated_cost === '45,000', JSON.stringify(r1));
  check('the count is on the tile', d.counts && d.counts.requests === ids.length && ids.length >= 1, JSON.stringify(d.counts));
  const se = await api('GET', '/service-panel/amc', users.rajesh);
  check('a salesman cannot open the AMC Desk', se.status === 403, String(se.status));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
