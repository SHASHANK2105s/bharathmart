'use strict';

/**
 * Super Admin Sales Analytics: GET /api/admin/analytics computes correct figures from a known dataset, honours the
 * filters and the previous-period comparison, ages receivables, and stays Super Admin only (margins are confidential).
 * Isolated database and server.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-analytics', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const DAY = 86400000;
const ist = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const SA = users.admin; const SE = users.rajesh; const SE2 = users.priya; const BH = users.bhKA;
  const now = Date.now();
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,first_contacted_at,sla_breached)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  // In period (last 10 days): 4 Karnataka, 2 Tamil Nadu
  L.run('ENQ-AN-1', 'A1', 'Co1', '9000000001', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', SE, now - 9 * DAY, now - 9 * DAY, now - 9 * DAY + 2 * 3600000, 0);
  L.run('ENQ-AN-2', 'A2', 'Co2', '9000000002', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'lost', SE, now - 8 * DAY, now - 8 * DAY, now - 8 * DAY + 3600000, 0);
  L.run('ENQ-AN-3', 'A3', 'Co3', '9000000003', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website / Forms', 'Cup Sealer', 'contacted', SE, now - 7 * DAY, now - 7 * DAY, now - 7 * DAY + 10 * 3600000, 1);
  L.run('ENQ-AN-4', 'A4', 'Co4', '9000000004', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website / Forms', 'Cup Sealer', 'new', null, now - 6 * DAY, null, null, 0);
  L.run('ENQ-AN-5', 'A5', 'Co5', '9000000005', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'IndiaMART', 'Pouch Packer', 'won', SE2, now - 5 * DAY, now - 5 * DAY, now - 5 * DAY + 3 * 3600000, 0);
  L.run('ENQ-AN-6', 'A6', 'Co6', '9000000006', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'JustDial', 'Pouch Packer', 'quoted', SE2, now - 4 * DAY, now - 4 * DAY, now - 4 * DAY + 3600000, 0);
  // Previous period (11-20 days ago): 2 Karnataka enquiries, 1 won
  L.run('ENQ-AN-P1', 'P1', 'CoP1', '9000000011', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', SE, now - 15 * DAY, now - 15 * DAY, now - 15 * DAY + 3600000, 0);
  L.run('ENQ-AN-P2', 'P2', 'CoP2', '9000000012', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'contacted', SE, now - 14 * DAY, now - 14 * DAY, now - 14 * DAY + 3600000, 0);

  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, loss_reason, competitor_name, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  Q.run('QT-AN-1', 'ENQ-AN-1', 'Pouch Packer', '1000000', 'won', 'approved', null, null, SE, now - 9 * DAY);
  Q.run('QT-AN-2', 'ENQ-AN-2', 'Pouch Packer', '800000', 'lost', 'not_required', 'Price too high', 'RivalPack', SE, now - 8 * DAY);
  Q.run('QT-AN-6', 'ENQ-AN-6', 'Pouch Packer', '600000', 'sent', 'pending', null, null, SE2, now - 4 * DAY);

  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date) VALUES (?,?,?,?, 'Order Received', ?)");
  O.run('ORD-AN-1', 'ENQ-AN-1', 'Pouch Packer', '1000000', now - 7 * DAY);
  O.run('ORD-AN-5', 'ENQ-AN-5', 'Pouch Packer', '500000', now - 3 * DAY);
  O.run('ORD-AN-P1', 'ENQ-AN-P1', 'Pouch Packer', '400000', now - 100 * DAY); // old order, outside period, still owed
  const P = db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_method, payment_date, recorded_by, created_at) VALUES (?,?,?,?,?,?,?)");
  P.run('ORD-AN-1', '300000', 'advance', 'NEFT', now - 6 * DAY, SA, now - 6 * DAY);
  P.run('ORD-AN-P1', '100000', 'advance', 'NEFT', now - 90 * DAY, SA, now - 90 * DAY);

  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // quotation_items is created by the discount engine at server start; seed discounts and margins after it exists.
  const hasItems = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='quotation_items'").get();
  if (hasItems) {
    const I = db.prepare('INSERT INTO quotation_items (quotation_id, line_number, item_name, product_category, quantity, unit_price, gross_amount, discount_pct, discount_amount, net_amount, total_amount, margin_pct, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    I.run('QT-AN-1', 1, 'Pouch Packer', 'Packaging Machinery', 1, 1000000, 1000000, 5, 50000, 950000, 950000, 20, now);
    I.run('QT-AN-2', 1, 'Pouch Packer', 'Packaging Machinery', 1, 800000, 800000, 0, 0, 800000, 800000, 30, now);
  }

  const from = ist(now - 10 * DAY); const to = ist(now);
  const r = await api(`/admin/analytics?from=${from}&to=${to}`, SA);
  const k = r.body && r.body.kpis;
  check('the Super Admin gets the analytics payload', r.status === 200 && k, `${r.status}`);
  check('enquiries, win rate and response SLA are computed from the period', k.enquiries === 6 && k.win_rate_pct === 66.7 && k.response_within_sla_pct === 80,
    JSON.stringify({ e: k.enquiries, w: k.win_rate_pct, s: k.response_within_sla_pct }));
  check('median first reply is computed in hours', k.median_first_response_hours === 2, `${k.median_first_response_hours}`);
  check('orders booked, collected and quotation value are summed from records', k.orders === 2 && k.order_value === 1500000 && k.collected === 300000 && k.quotations === 3 && k.quotation_value === 2400000,
    JSON.stringify({ o: k.orders, v: k.order_value, c: k.collected, q: k.quotations, qv: k.quotation_value }));
  check('outstanding receivables include older orders and are aged by order date', k.outstanding === 1500000 && k.outstanding_orders === 3
    && r.body.receivables[0].amount === 1200000 && r.body.receivables[3].amount === 300000, JSON.stringify(r.body.receivables));
  if (hasItems) check('average discount and margin are weighted by quoted value', k.avg_discount_pct === 2.8 && k.avg_margin_pct === 24.6 /* (20*9.5L + 30*8L) / 17.5L = 24.57 */, `${k.avg_discount_pct} ${k.avg_margin_pct}`);
  check('the previous period is compared (2 enquiries, 1 of 1 decided won)', r.body.previous.enquiries === 2 && r.body.previous.win_rate_pct === 100, JSON.stringify(r.body.previous).slice(0, 120));
  const fun = r.body.funnel.map((s) => s.count).join(',');
  // Quoted = has a quotation or was won (won enquiry 5 counts as having passed the quote stage): 1, 2, 5, 6.
  check('the funnel counts enquiries, contacted, quoted and won', fun === '6,5,4,2', fun);
  const im = r.body.sources.find((s) => s.source === 'IndiaMART');
  check('sources show enquiries, wins, win rate and value booked', im && im.enquiries === 3 && im.won === 2 && im.win_rate_pct === 66.7 && im.order_value === 1500000, JSON.stringify(im));
  const ka = r.body.geography.rows.find((g) => g.name === 'Karnataka');
  check('geography is by state for All India', r.body.geography.level === 'state' && ka && ka.enquiries === 4 && ka.order_value === 1000000, JSON.stringify(ka));
  const top = r.body.leaderboard[0];
  check('the leaderboard ranks by value booked with SLA misses', top && top.user_id === SE && top.order_value === 1000000 && top.sla_breaches === 1 && top.won === 1, JSON.stringify(top));
  check('loss reasons and competitors are listed', r.body.losses.reasons[0].reason === 'Price too high' && r.body.losses.competitors[0].name === 'RivalPack', JSON.stringify(r.body.losses));
  check('approvals are counted by status', r.body.approvals.pending === 1 && r.body.approvals.approved === 1, JSON.stringify(r.body.approvals));
  check('the not-yet-contacted count covers open enquiries without a first reply', k.not_contacted === 1, `${k.not_contacted}`);

  const kaOnly = await api(`/admin/analytics?from=${from}&to=${to}&state=Karnataka`, SA);
  check('the state filter narrows every figure and switches geography to branches', kaOnly.body.kpis.enquiries === 4 && kaOnly.body.kpis.order_value === 1000000 && kaOnly.body.geography.level === 'branch',
    `${kaOnly.body.kpis.enquiries} ${kaOnly.body.kpis.order_value} ${kaOnly.body.geography.level}`);
  const cup = await api(`/admin/analytics?from=${from}&to=${to}&product=Cup%20Sealer`, SA);
  check('the product filter narrows enquiries', cup.body.kpis.enquiries === 2 && cup.body.kpis.orders === 0, `${cup.body.kpis.enquiries}`);
  const bad = await api('/admin/analytics?from=2026-10-20&to=2026-10-01', SA);
  const tooLong = await api('/admin/analytics?from=2020-01-01&to=2026-10-01', SA);
  check('reversed or over-long periods are refused (400)', bad.status === 400 && tooLong.status === 400, `${bad.status} ${tooLong.status}`);
  const long = await api('/admin/analytics?from=2026-01-01&to=2026-10-01', SA);
  check('long periods are bucketed by month, short ones by week', long.body.filters.bucket === 'month' && r.body.filters.bucket === 'week', `${long.body.filters.bucket} ${r.body.filters.bucket}`);

  const crm = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('An CRM', 'an.crm@technopac.test', 'x', 'staff', 'crm_admin', 'all_india', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  const denied = await Promise.all([BH, SE, users.shKA, users.accounts, crm].map((id) => api('/admin/analytics', id)));
  check('only the Super Admin can read analytics (Branch Head, Sales Engineer, State Head, Accounts, CRM Admin get 403)', denied.every((d) => d.status === 403), denied.map((d) => d.status).join(' '));
  const unauth = await fetch(`${server.baseUrl}/api/admin/analytics`).then((x) => x.status);
  check('analytics require sign-in (401)', unauth === 401, `${unauth}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
