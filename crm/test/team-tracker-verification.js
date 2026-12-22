'use strict';

/**
 * Team Tracker (management "Daily Sales Tracker & Target vs. Achievement"): GET /api/reports/daily-tracker team fields
 * (?tiers, ?compare, follow-ups by type / due today / upcoming, last activity, pace status), State Head scope, and
 * monthly targets via POST /api/rewards/targets (revenue target, validation, scope, who may set). Isolated DB / server.
 */

const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'team-tracker', isolate: true, stableMonthClock: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const DAY = 86400000;
const istDate = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const SA = users.admin; const SH = users.shKA; const R = users.rajesh; const S2 = users.seKA; const TN = users.priya; const BH = users.bhKA;
  const now = Date.now(); const today = istDate(now); const month = today.slice(0, 7);
  const sh = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Team Sales Head', 'team.saleshead@technopac.test', 'x', 'staff', 'sales_head', 'all_india', 1, 0, ?)`).run(now).lastInsertRowid;
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  L.run('ENQ-TT-1', 'TT One', 'Himalayan Agro', '9100000001', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', R, now - 2 * DAY, now - 2 * DAY);
  L.run('ENQ-TT-2', 'TT Two', 'Sri Lakshmi Industries', '9100000002', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website / Forms', 'Pouch Packer', 'contacted', S2, now - DAY, now - DAY);
  L.run('ENQ-TT-3', 'TT Three', 'Chennai Foods', '9100000003', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'IndiaMART', 'Pouch Packer', 'contacted', TN, now - DAY, now - DAY);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  A.run('ENQ-TT-1', R, 'call', 'Discussed specs', now - 2 * DAY + 3600000);
  A.run('ENQ-TT-1', R, 'whatsapp', 'Sent brochure', now - 2 * DAY + 7200000);
  A.run('ENQ-TT-2', S2, 'site_visit', 'Visited plant', now - 3600000);
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, created_by, created_at) VALUES ('QT-TT-1','ENQ-TT-1','Pouch Packer','1200000','won',?,?)").run(R, now - 2 * DAY + 10800000);
  db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date) VALUES ('ORD-TT-1','ENQ-TT-1','QT-TT-1','Pouch Packer','1000000','Order Received',?)").run(now - DAY);
  const T = db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES (?,?,?,?,?, 'open', ?)");
  T.run('TSK-TT-1', 'ENQ-TT-2', 'Follow-up Call', S2, istDate(now - 2 * DAY), now);   // overdue, call back
  T.run('TSK-TT-2', 'ENQ-TT-2', 'WhatsApp', S2, today, now);                          // due today
  T.run('TSK-TT-3', 'ENQ-TT-1', 'Site Visit', R, istDate(now + 3 * DAY), now);         // upcoming
  T.run('TSK-TT-4', 'ENQ-TT-1', 'Quotation Follow-up', R, istDate(now + 20 * DAY), now); // open, later
  T.run('TSK-TT-5', 'ENQ-TT-3', 'Follow-up Call', TN, istDate(now - DAY), now);        // Tamil Nadu (out of KA scope)
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const from = `${month}-01`;
  // ---------------- targets
  const setRev = await api('POST', '/rewards/targets', { user_id: R, month, target_revenue: 1500000, target_won_deals: 2 }, SH);
  check('a State Head sets a monthly revenue target for a Sales Engineer in their state', setRev.status === 200, `${setRev.status} ${JSON.stringify(setRev.body).slice(0, 100)}`);
  const row = db.prepare('SELECT * FROM user_targets WHERE user_id = ? AND month = ?').get(R, month);
  check('the revenue target is stored (new additive column) and audited', row && row.target_revenue === 1500000 && row.target_won_deals === 2
    && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'target_set' AND entity_id = ?").get(`${R}:${month}`).n === 1, JSON.stringify(row));
  const keep = await api('POST', '/rewards/targets', { user_id: R, month, target_won_deals: 3 }, SH);
  check('saving without a revenue target keeps the existing one', keep.status === 200 && db.prepare('SELECT target_revenue FROM user_targets WHERE user_id = ? AND month = ?').get(R, month).target_revenue === 1500000);
  const neg = await api('POST', '/rewards/targets', { user_id: R, month, target_revenue: -5 }, SH);
  const txt = await api('POST', '/rewards/targets', { user_id: R, month, target_revenue: 'lots' }, SH);
  check('negative or non-numeric revenue targets are refused (400)', neg.status === 400 && txt.status === 400, `${neg.status} ${txt.status}`);
  const outScope = await api('POST', '/rewards/targets', { user_id: TN, month, target_revenue: 1000000 }, SH);
  check('a Karnataka State Head cannot set targets for a Tamil Nadu Sales Engineer (403)', outScope.status === 403, `${outScope.status}`);
  const shSet = await api('POST', '/rewards/targets', { user_id: TN, month, target_revenue: 800000 }, sh);
  check('a Sales Head (all-India) can set targets', shSet.status === 200, `${shSet.status}`);
  const seSet = await api('POST', '/rewards/targets', { user_id: S2, month, target_revenue: 999 }, R);
  check('a Sales Engineer cannot set targets (403)', seSet.status === 403, `${seSet.status}`);

  // ---------------- tracker payload for the State Head
  const r = await api('GET', `/reports/daily-tracker?date_from=${from}&date_to=${today}&tiers=sales_engineer,sales_executive&compare=1`, null, SH);
  const reps = (r.body && r.body.rep_summary) || [];
  const ids = reps.map((x) => x.user_id).sort();
  check('the State Head tracker lists only Sales Engineers in their state', r.status === 200 && ids.includes(R) && ids.includes(S2) && !ids.includes(TN) && !ids.includes(BH) && !ids.includes(SH), JSON.stringify(ids));
  const t = r.body.totals;
  check('follow-ups: overdue, due today and upcoming 7 days are counted (other states excluded)', t.followups_overdue === 1 && t.followups_due_today === 1 && t.followups_upcoming_7d === 1,
    JSON.stringify({ o: t.followups_overdue, d: t.followups_due_today, u: t.followups_upcoming_7d }));
  const byType = Object.fromEntries((t.followups_by_type || []).map((x) => [x.type, x.count]));
  check('open follow-ups are grouped by type', byType['Call back'] === 1 && byType.WhatsApp === 1 && byType['Customer visit'] === 1 && byType['Quotation follow-up'] === 1, JSON.stringify(t.followups_by_type));
  const rj = reps.find((x) => x.user_id === R); const sk = reps.find((x) => x.user_id === S2);
  check('per person: calls, WhatsApp, quotations and orders won are counted', rj.daily_calls_count === 1 && rj.whatsapp_count === 1 && rj.quotations_count === 1 && rj.orders_won_count === 1 && sk.customer_visits_count === 1,
    JSON.stringify({ c: rj.daily_calls_count, w: rj.whatsapp_count, q: rj.quotations_count, o: rj.orders_won_count, v: sk.customer_visits_count }));
  check('per person: last activity is the most recent action, quotation or order', rj.last_activity_at && /Order won - Himalayan Agro/.test(rj.last_activity_text) && /site visit - Sri Lakshmi/i.test(sk.last_activity_text),
    `${rj.last_activity_text} | ${sk.last_activity_text}`);
  const tva = rj.target_vs_achievement;
  check('target vs achievement uses the revenue target that was set', tva.target_revenue === 1500000 && tva.actual_revenue > 0 && tva.revenue_achievement_pct !== null, JSON.stringify(tva).slice(0, 160));
  const expected = tva.revenue_achievement_pct >= rj.month_elapsed_pct ? 'on_track' : tva.revenue_achievement_pct >= rj.month_elapsed_pct / 2 ? 'needs_attention' : 'behind';
  check('status follows achievement vs the share of the month gone; no target -> "no_target"', rj.pace_status === expected && sk.pace_status === 'no_target', `${rj.pace_status} (${tva.revenue_achievement_pct}% vs ${rj.month_elapsed_pct}%) ${sk.pace_status}`);
  check('?compare=1 adds the previous period of the same length', r.body.previous && r.body.previous.totals && r.body.previous.date_to < from, JSON.stringify({ f: r.body.previous && r.body.previous.date_from, t: r.body.previous && r.body.previous.date_to }));
  check('totals add up the revenue targets of the people in view', t.target_revenue === 1500000, `${t.target_revenue}`);

  const all = await api('GET', `/reports/daily-tracker?date_from=${from}&date_to=${today}`, null, SH);
  check('without ?tiers the existing report is unchanged (includes other roles in the area)', all.status === 200 && all.body.rep_summary.length >= reps.length && all.body.previous === undefined, `${all.body.rep_summary.length} vs ${reps.length}`);
  const seOwn = await api('GET', `/reports/daily-tracker?date_from=${from}&date_to=${today}&tiers=sales_engineer`, null, R);
  check('a Sales Engineer still sees only their own row', seOwn.status === 200 && seOwn.body.rep_summary.every((x) => x.user_id === R), JSON.stringify(seOwn.body.rep_summary.map((x) => x.user_id)));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
