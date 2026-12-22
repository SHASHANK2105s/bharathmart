'use strict';

/**
 * Team tab "To collect" (19 Nov 2026): GET /api/reports/daily-tracker gives each Sales Engineer the payment still due on
 * their orders today (GST-inclusive, services/order-balance.js), how much of it is overdue, and the number of orders,
 * matching Reports > Accounts by salesperson. Scope: a Karnataka State Head does not see Tamil Nadu money. Isolated DB.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'team-to-collect', isolate: true, stableMonthClock: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const DAY = 86400000;

async function run() {
  const SA = users.admin; const SH = users.shKA; const R = users.rajesh; const S2 = users.seKA; const TN = users.priya;
  const now = Date.now();
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  L.run('ENQ-TC-1', 'TC One', 'Himalayan Agro', '9100000101', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', R, now - 30 * DAY, now - 30 * DAY);
  L.run('ENQ-TC-2', 'TC Two', 'Sri Lakshmi', '9100000102', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Blender', 'won', R, now - 5 * DAY, now - 5 * DAY);
  L.run('ENQ-TC-3', 'TC Three', 'Paid Up Co', '9100000103', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Sealer', 'won', S2, now - 20 * DAY, now - 20 * DAY);
  L.run('ENQ-TC-4', 'TC Four', 'Chennai Foods', '9100000104', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'IndiaMART', 'Pouch Packer', 'won', TN, now - 20 * DAY, now - 20 * DAY);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, payment_due_date) VALUES (?,?,?,?,?,'Order Received',?,?)");
  O.run('ORD-TC-1', 'ENQ-TC-1', 'Pouch Packer', '1000000', 1180000, now - 30 * DAY, null);                             // 30 days old, no due date -> overdue
  O.run('ORD-TC-2', 'ENQ-TC-2', 'Blender', '200000', 236000, now - 2 * DAY, new Date(now + 10 * DAY).toISOString().slice(0, 10)); // not yet due
  O.run('ORD-TC-3', 'ENQ-TC-3', 'Sealer', '100000', 118000, now - 20 * DAY, null);                                   // fully paid
  O.run('ORD-TC-4', 'ENQ-TC-4', 'Pouch Packer', '500000', 590000, now - 20 * DAY, null);                             // Tamil Nadu
  const P = db.prepare('INSERT INTO order_payments (order_id, amount, type, payment_date, payment_method, created_at) VALUES (?,?,?,?,?,?)');
  P.run('ORD-TC-1', '180000', 'advance', now - 10 * DAY, 'NEFT', now - 10 * DAY);
  P.run('ORD-TC-3', '118000', 'full', now - 15 * DAY, 'UPI', now - 15 * DAY);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const r = await api('/reports/daily-tracker?tiers=sales_engineer,sales_executive&compare=1', SA);
  const reps = (r.body && r.body.rep_summary) || [];
  const rr = reps.find((x) => Number(x.user_id) === Number(R)); const s2 = reps.find((x) => Number(x.user_id) === Number(S2)); const tn = reps.find((x) => Number(x.user_id) === Number(TN));
  check('Super Admin: Rajesh has 12,36,000 to collect on 2 orders (10,00,000 left of 11,80,000 + 2,36,000)', rr && rr.to_collect === 1236000 && rr.to_collect_orders === 2, JSON.stringify(rr && { c: rr.to_collect, n: rr.to_collect_orders, o: rr.to_collect_overdue }));
  check('only the order past its 7 days (no due date) is overdue: 10,00,000; the one due in 10 days is not', rr && rr.to_collect_overdue === 1000000, `${rr && rr.to_collect_overdue}`);
  check('a fully paid salesman shows nothing to collect', s2 && s2.to_collect === 0 && s2.to_collect_orders === 0 && s2.to_collect_overdue === 0, JSON.stringify(s2 && { c: s2.to_collect }));
  check('Tamil Nadu salesman: 5,90,000 to collect, overdue', tn && tn.to_collect === 590000 && tn.to_collect_overdue === 590000, JSON.stringify(tn && { c: tn.to_collect, o: tn.to_collect_overdue }));

  const acc = await api('/reports/accounts', SA);
  const accR = ((acc.body && acc.body.by_salesperson) || []).find((x) => x.salesperson === (rr && rr.user_name));
  check('the figure matches Reports > Accounts by salesperson', accR && Math.round(accR.balance) === rr.to_collect, JSON.stringify(accR));

  const sh = await api('/reports/daily-tracker?tiers=sales_engineer,sales_executive', SH);
  const shReps = (sh.body && sh.body.rep_summary) || [];
  check('a Karnataka State Head sees Karnataka money only (no Tamil Nadu salesman or amount)', sh.status === 200 && !shReps.some((x) => Number(x.user_id) === Number(TN))
    && (shReps.find((x) => Number(x.user_id) === Number(R)) || {}).to_collect === 1236000, JSON.stringify(shReps.map((x) => [x.user_name, x.to_collect])));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
