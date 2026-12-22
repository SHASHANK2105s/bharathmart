'use strict';

/**
 * State Head home dashboard API (GET /api/state-head/dashboard): exact figures from a seeded Karnataka dataset, state
 * scope (a State Head cannot widen it; Tamil Nadu data never appears), who may open it, and input validation.
 * Isolated database and server.
 */

const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'state-head-dashboard', isolate: true, stableMonthClock: true });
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
const DAY = 86400000; const H = 3600000;
const ist = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10);

async function run() {
  const SH = users.shKA; const R = users.rajesh; const S = users.seKA; const TN = users.priya; const SA = users.admin;
  const now = Date.now(); const today = ist(now);
  const todayStart = Date.parse(`${today}T00:00:00Z`) - 5.5 * H;
  const t0 = Math.max(todayStart + 60 * 1000, now - 60 * 1000); // a moment today (IST)
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,first_contacted_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  L.run('ENQ-SHD-1', 'A', 'Kaveri Foods', '9300000001', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', R, now - 5 * DAY, now - 5 * DAY, now - 5 * DAY + H);
  L.run('ENQ-SHD-2', 'B', 'Sri Lakshmi', '9300000002', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Filling Machine', 'quoted', R, now - 4 * DAY, now - 4 * DAY, now - 4 * DAY + H);
  L.run('ENQ-SHD-3', 'C', 'Himalayan Agro', '9300000003', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website / Forms', 'Cup Sealer', 'contacted', S, now - 4 * DAY, now - 4 * DAY, now - 4 * DAY + H);
  L.run('ENQ-SHD-4', 'D', 'Global Packs', '9300000004', 'Karnataka', 'Hubli', 'Karnataka', 'JustDial', 'Cup Sealer', 'contacted', S, now - 3 * DAY, now - 3 * DAY, now - 3 * DAY + H);
  L.run('ENQ-SHD-5', 'E', 'GreenTech', '9300000005', 'Karnataka', 'Mangaluru', 'Karnataka', 'WhatsApp', 'Cup Sealer', 'new', S, now - 3 * DAY, now - 3 * DAY, null);
  L.run('ENQ-SHD-6', 'F', 'Lost Co', '9300000006', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'lost', R, now - 2 * DAY, now - 2 * DAY, now - 2 * DAY + H);
  L.run('ENQ-SHD-7', 'G', 'Venkatesh Foods', '9300000007', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'quoted', S, now - 2 * DAY, now - 2 * DAY, now - 2 * DAY + H);
  L.run('ENQ-SHD-8', 'H', 'Spice Co', '9300000008', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'won', S, now - 2 * DAY, now - 2 * DAY, now - 2 * DAY + H);
  L.run('ENQ-SHD-P1', 'P', 'Prev Co', '9300000011', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packer', 'contacted', R, now - 15 * DAY, now - 15 * DAY, now - 15 * DAY + H);
  L.run('ENQ-SHD-TN', 'T', 'Chennai Co', '9300000021', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'IndiaMART', 'Pouch Packer', 'won', TN, now - 2 * DAY, now - 2 * DAY, now - 2 * DAY + H);
  db.prepare("INSERT INTO technical_data (lead_id, updated_by, created_at, updated_at) VALUES ('ENQ-SHD-3', ?, ?, ?)").run(S, now, now);
  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, customer_response, valid_till, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  Q.run('QT-SHD-1', 'ENQ-SHD-1', 'Pouch Packer', '500000', 'won', 'approved', null, null, R, now - 5 * DAY + 2 * H);
  Q.run('QT-SHD-2', 'ENQ-SHD-2', 'Filling Machine', '800000', 'sent', 'not_required', 'Requested changes', ist(now + 10 * DAY), R, now - 4 * DAY + 2 * H);
  Q.run('QT-SHD-7', 'ENQ-SHD-7', 'Pouch Packer', '300000', 'sent', 'pending', null, ist(now + 20 * DAY), S, t0);
  Q.run('QT-SHD-TN', 'ENQ-SHD-TN', 'Pouch Packer', '900000', 'sent', 'not_required', null, null, TN, now - 2 * DAY);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date) VALUES (?,?,?,?, 'Order Received', ?)");
  O.run('ORD-SHD-1', 'ENQ-SHD-1', 'Pouch Packer', '500000', now - 3 * DAY);
  O.run('ORD-SHD-8', 'ENQ-SHD-8', 'Pouch Packer', '200000', t0);
  O.run('ORD-SHD-TN', 'ENQ-SHD-TN', 'Pouch Packer', '900000', now - DAY);
  const T = db.prepare('INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, completed_at, created_at) VALUES (?,?,?,?,?,?,?,?)');
  T.run('TSK-SHD-1', 'ENQ-SHD-4', 'Follow-up Call', S, ist(now - 2 * DAY), 'open', null, now - 3 * DAY);
  T.run('TSK-SHD-2', 'ENQ-SHD-3', 'Site Visit', S, today, 'open', null, now - 3 * DAY);
  T.run('TSK-SHD-3', 'ENQ-SHD-2', 'Quotation Follow-up', R, today, 'completed', t0, now - 3 * DAY);
  T.run('TSK-SHD-TN', 'ENQ-SHD-TN', 'Follow-up Call', TN, ist(now - 3 * DAY), 'open', null, now - 3 * DAY);
  const A = db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)');
  A.run('ENQ-SHD-2', R, 'call', 'Discussed', t0);
  A.run('ENQ-SHD-3', S, 'site_visit', 'Visited', t0);
  A.run('ENQ-SHD-4', S, 'call', 'Spoke', todayStart - 2 * H);
  A.run('ENQ-SHD-TN', TN, 'call', 'TN call', t0);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')`).run(R, today, now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-SHD-1','ORD-SHD-1','ENQ-SHD-1','Pouch Packer',?,?,4,'active')").run(now - 300 * DAY, now + 10 * DAY);
  db.prepare("INSERT INTO service_complaints (id, name, state, complaint, logged_by, status, created_at) VALUES ('SC-SHD-1','Kaveri Foods','Karnataka','Sealing issue',?,'new',?)").run(SA, now);
  db.prepare("INSERT INTO service_complaints (id, name, state, complaint, logged_by, status, created_at) VALUES ('SC-SHD-TN','Chennai Co','Tamil Nadu','Noise',?,'new',?)").run(SA, now);
  db.prepare("INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status) VALUES ('SV-SHD-1','ENQ-SHD-1','Spice Pouch Machine',?,?,'scheduled')").run(ist(now + 2 * DAY), S);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  db.prepare("INSERT INTO user_targets (user_id, month, target_won_deals, target_calls, target_service_sla, target_revenue, created_by, created_at, updated_at) VALUES (?, ?, 2, 0, 0, 1000000, ?, ?, ?)").run(R, today.slice(0, 7), SH, now, now);
  try { db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-T1', ?, ?, 'Travel', 1500, 'pending', ?)").run(R, today, now); } catch (e) { console.log('expense seed skipped:', e.message); }

  const from = ist(now - 9 * DAY);
  const r = await api(`/state-head/dashboard?from=${from}&to=${today}&state=Tamil%20Nadu`, SH);
  const k = r.body && r.body.kpis;
  check('the State Head gets the dashboard for their own state even when another state is requested', r.status === 200 && r.body.state === 'Karnataka' && r.body.can_choose_state === false, `${r.status} ${r.body && r.body.state}`);
  check('KPIs: enquiries in period (8) vs previous period (1)', k.total_enquiries === 8 && k.total_enquiries_prev === 1, `${k.total_enquiries} ${k.total_enquiries_prev}`);
  check('KPIs: pending follow-ups 2, of which overdue 1 (Tamil Nadu excluded)', k.pending_followups === 2 && k.overdue_followups === 1, `${k.pending_followups} ${k.overdue_followups}`);
  check('KPIs: pending quotations 2; quotations created in period 3', k.pending_quotations === 2 && k.quotations_created === 3, `${k.pending_quotations} ${k.quotations_created}`);
  check('KPIs: orders won 2 worth 7,00,000', k.orders_won === 2 && k.orders_won_value === 700000, `${k.orders_won} ${k.orders_won_value}`);
  check('KPIs: sales vs target 70% (7,00,000 of a 10,00,000 monthly target)', k.sales_target === 1000000 && k.sales_actual === 700000 && k.sales_pct === 70, `${k.sales_actual}/${k.sales_target} ${k.sales_pct}`);
  check('KPIs: active Sales Engineers 1 / 2 (checked in today)', k.active_sales_engineers === 1 && k.total_sales_engineers === 2, `${k.active_sales_engineers}/${k.total_sales_engineers}`);
  const st = Object.fromEntries(r.body.pipeline.stages.map((s) => [s.stage, s.count]));
  // 24 Nov 2026: the CRM's one stage rule (services/lead-pipeline.js, same as the call card and the Super Admin Pipeline).
  // ENQ-SHD-3 (technical data, no quotation) used to be "Qualified" - a stage no other screen had - and is Contacted.
  // ENQ-SHD-2 (customer "Requested changes") and ENQ-SHD-7 (lower price waiting for approval) are both Negotiation.
  check('pipeline: New 1, Contacted 2, Site visit 0, Quoted 0, Negotiation 2, Won 2, Lost 1 (3 Dec 2026: Lost is a stage too); same stages as the call card',
    Object.keys(st).join('|') === 'New|Contacted|Site visit|Quoted|Negotiation|Won|Lost' && st.Lost === 1 && st.New === 1 && st.Contacted === 2 && st['Site visit'] === 0 && st.Quoted === 0 && st.Negotiation === 2 && st.Won === 2 && r.body.pipeline.lost === 1 && r.body.pipeline.total === 8, JSON.stringify(st));
  const br = Object.fromEntries(r.body.branches.map((b) => [b.name, b.orders]));
  check('branch performance: orders won by BRANCH (3 Dec 2026, owner): both Karnataka orders under the Karnataka branch, none from Tamil Nadu', br.Karnataka === 2 && !br.Chennai && !br['Tamil Nadu'], JSON.stringify(r.body.branches));
  const td = Object.fromEntries(r.body.today.map((x) => [x.key, x]));
  check("today's activity: calls 1 (yesterday 1), visits 1, quotations 1, orders 1, follow-ups completed 1",
    td.calls.today === 1 && td.calls.yesterday === 1 && td.visits.today === 1 && td.quotations.today === 1 && td.orders.today === 1 && td.followups.today === 1, JSON.stringify(r.body.today.map((x) => [x.key, x.today, x.yesterday])));
  const ov = r.body.overdue_followups;
  check('overdue follow-ups list the customer, assignee, due date and type', ov.length === 1 && ov[0].customer === 'Global Packs' && ov[0].type === 'Follow-up Call' && ov[0].assigned_to === db.prepare('SELECT name FROM users WHERE id = ?').get(S).name, JSON.stringify(ov));
  const pq = Object.fromEntries(r.body.pending_quotations.map((x) => [x.id, x.stage]));
  check('pending quotations show Negotiation (customer asked for changes) and Approval pending', pq['QT-SHD-2'] === 'Negotiation' && pq['QT-SHD-7'] === 'Approval pending' && !pq['QT-SHD-TN'], JSON.stringify(pq));
  check('high value opportunities rank open quoted enquiries by value', r.body.high_value[0] && r.body.high_value[0].customer === 'Sri Lakshmi' && r.body.high_value[0].value === 800000 && r.body.high_value.length === 2, JSON.stringify(r.body.high_value.map((x) => [x.customer, x.value])));
  const team = Object.fromEntries(r.body.team.map((x) => [x.user_id, x]));
  check('team performance: leads, orders won and conversion per Sales Engineer', team[R].leads === 3 && team[R].orders_won === 1 && team[R].conversion_pct === 33 && team[S].leads === 5 && team[S].orders_won === 1 && team[S].conversion_pct === 20,
    JSON.stringify(Object.values(team).map((x) => [x.name, x.leads, x.orders_won, x.conversion_pct])));
  check('recent sales activity lists the latest events, newest first, Karnataka only', r.body.recent.length === 5 && r.body.recent.every((e, i, a) => i === 0 || a[i - 1].at >= e.at) && !r.body.recent.some((e) => e.customer === 'Chennai Co'), JSON.stringify(r.body.recent.map((e) => e.activity)));
  const sv = r.body.service;
  check('service & expenses: AMC 1 (1 expiring), service requests 1 (1 pending), upcoming visit listed', sv.amc_active === 1 && sv.amc_expiring_30d === 1 && sv.service_open === 1 && sv.service_pending === 1 && sv.upcoming_visits.length === 1 && sv.upcoming_visits[0].machine === 'Spice Pouch Machine', JSON.stringify(sv));
  check('expenses this month for the state team are summed with the pending count', sv.expenses_month === 1500 && sv.expenses_pending === 1, `${sv.expenses_month} ${sv.expenses_pending}`);
  check('no cost or margin fields are returned', !/purchase_cost|margin/i.test(JSON.stringify(r.body)));

  const saTn = await api(`/state-head/dashboard?from=${from}&to=${today}&state=Tamil%20Nadu`, SA);
  check('the Super Admin can choose a state (Tamil Nadu shows only Tamil Nadu)', saTn.status === 200 && saTn.body.state === 'Tamil Nadu' && saTn.body.kpis.total_enquiries === 1 && saTn.body.can_choose_state === true, `${saTn.status} ${saTn.body && saTn.body.kpis.total_enquiries}`);
  const SM = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Karnataka Sales Manager', 'sm.ka.' || abs(random()) || '@technopac.test', 'x', 'staff', 'sales_manager', 'team_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  const smTeam = await api('/state-head/dashboard', SM);
  check('a Sales Manager gets their team view (24 Oct: Sales Managers share the panel, narrowed to their team)', smTeam.status === 200 && smTeam.body.scope_label === 'My Team', `${smTeam.status} ${smTeam.body && smTeam.body.scope_label}`);
  const denied = await Promise.all([users.production, R, users.accounts].map((id) => api('/state-head/dashboard', id)));
  const bhOwn = await api('/state-head/dashboard?state=Tamil%20Nadu', users.bhKA);
  check('a Branch Head gets their own state only (24 Oct: Branch Heads share the panel, narrowed to their branch)', bhOwn.status === 200 && bhOwn.body.state === 'Karnataka', `${bhOwn.status} ${bhOwn.body && bhOwn.body.state}`);
  check('Production, Sales Engineer and Accounts are refused (403)', denied.every((d) => d.status === 403), denied.map((d) => d.status).join(' '));
  const bad = await api('/state-head/dashboard?from=2026-10-20&to=2026-10-01', SH);
  const unknown = await api('/state-head/dashboard?state=Atlantis', SA);
  check('reversed dates and unknown states are refused (400)', bad.status === 400 && unknown.status === 400, `${bad.status} ${unknown.status}`);
  const unauth = await fetch(`${server.baseUrl}/api/state-head/dashboard`).then((x) => x.status);
  check('the dashboard requires sign-in (401)', unauth === 401, `${unauth}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
