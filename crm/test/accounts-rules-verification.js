'use strict';

/**
 * Accounts review (24 Nov 2026), isolated DB / server.
 * One overdue rule (services/payment-rules.js) on the Accounts panel and the Pipeline; the Super Admin sets the days;
 * "No payment dates" queue; Reports no longer fail on text dates; Tally status gives the ids to mark.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'accounts-rules', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/collections').ensureSchema();
  const DAY = 86400000; const now = Date.now();
  const ins = (table, row) => { const c = Object.keys(row); db.prepare(`INSERT INTO ${table} (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => row[k])); };
  const order = (id, ageDays, extra = {}) => {
    ins('leads', { id: `ENQ-${id}`, name: `AR ${id}`, phone: `96${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'Website', product: 'Filling Machine', state: 'Karnataka', status: 'won', owner_id: users.rajesh, created_at: now - (ageDays + 5) * DAY });
    ins('orders', { id, lead_id: `ENQ-${id}`, stage: 'Order Received', confirmation_status: 'confirmed', total_amount: 100000, order_date: now - ageDays * DAY, ...extra });
  };
  order('ORD-AR-OLD', 20);                                   // no dates, 20 days old -> overdue (no_dates)
  order('ORD-AR-NEW', 3);                                    // no dates, 3 days old -> not overdue, but "no dates"
  order('ORD-AR-PLAN', 40);                                  // old, but its instalment is in the future -> NOT overdue
  ins('order_payment_plan', { order_id: 'ORD-AR-PLAN', seq: 1, label: 'Balance', amount: 100000, due_type: 'date', due_date: now + 10 * DAY, created_at: now });
  order('ORD-AR-LATE', 5);                                   // young, but its instalment date has passed -> overdue
  ins('order_payment_plan', { order_id: 'ORD-AR-LATE', seq: 1, label: 'Advance', amount: 40000, due_type: 'date', due_date: now - 3 * DAY, created_at: now });
  ins('order_payment_plan', { order_id: 'ORD-AR-LATE', seq: 2, label: 'Balance', amount: 60000, due_type: 'date', due_date: now + 20 * DAY, created_at: now });
  order('ORD-AR-DUE', 30, { payment_due_date: new Date(now + 5 * DAY).toISOString().slice(0, 10) }); // own due date ahead -> not overdue
  // a payment with a text date (older imported rows) - Reports used to fail on these
  ins('order_payments', { order_id: 'ORD-AR-DUE', amount: 10000, type: 'advance', payment_method: 'NEFT', payment_date: new Date(now).toISOString().slice(0, 10), created_at: now });

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const panel = async (queue) => (await api('GET', `/accounts-panel?queue=${queue}&per_page=50`, users.accounts)).body;
  let all = await panel('all');
  const row = (d, id) => (d.items || []).find((r) => r.id === id) || {};
  check('no payment dates and 20 days old: overdue (reason: no dates)', row(all, 'ORD-AR-OLD').overdue === true && row(all, 'ORD-AR-OLD').overdue_reason === 'no_dates', JSON.stringify(row(all, 'ORD-AR-OLD')));
  check('no payment dates and 3 days old: not overdue yet, but flagged "no dates"', row(all, 'ORD-AR-NEW').overdue === false && row(all, 'ORD-AR-NEW').no_payment_dates === true);
  check('40 days old but the instalment is next week: NOT overdue (the old rule said overdue after 7 days)', row(all, 'ORD-AR-PLAN').overdue === false && row(all, 'ORD-AR-PLAN').no_payment_dates === false);
  check('5 days old but an instalment date has passed: overdue (instalment), ₹40,000 late', row(all, 'ORD-AR-LATE').overdue === true && row(all, 'ORD-AR-LATE').overdue_reason === 'instalment' && row(all, 'ORD-AR-LATE').overdue_amount === 40000, JSON.stringify(row(all, 'ORD-AR-LATE')));
  check('own due date not reached: not overdue', row(all, 'ORD-AR-DUE').overdue === false);
  const nd = await panel('nodates');
  check('"No payment dates" queue = orders with a balance and no dates', nd.queue === 'nodates' && nd.items.map((r) => r.id).sort().join(',') === 'ORD-AR-NEW,ORD-AR-OLD' && nd.kpis.nodates_count === 2, JSON.stringify(nd.items.map((r) => r.id)));
  check('Overdue tile = 2 orders', all.kpis.overdue_count === 2, String(all.kpis.overdue_count));

  // Accounts sets the dates from the "No payment dates" queue
  const plan = await api('PUT', '/collections/orders/ORD-AR-NEW/plan', users.accounts, { instalments: [{ label: 'Advance', amount: 50000, due_type: 'date', due_date: now + 2 * DAY }, { label: 'Balance', amount: 50000, due_type: 'date', due_date: now + 30 * DAY }], reason: 'From the PO payment terms' });
  const nd2 = await panel('nodates');
  check('Accounts can set the instalment dates; the order leaves "No payment dates"', plan.status === 200 && !nd2.items.some((r) => r.id === 'ORD-AR-NEW'), `${plan.status} ${JSON.stringify(plan.body).slice(0, 160)}`);
  // put it back so the counts below are unchanged
  db.prepare("DELETE FROM order_payment_plan WHERE order_id = 'ORD-AR-NEW'").run();

  // the Pipeline's Payments tab agrees
  const pc = (await api('GET', '/reports/pipeline-control', users.admin)).body;
  const pcOver = pc.payments.rows.filter((r) => r.flags.overdue).map((r) => r.order_id).sort().join(',');
  check('Pipeline payments shows the same overdue orders as the Accounts panel', pcOver === 'ORD-AR-LATE,ORD-AR-OLD', pcOver);

  // Super Admin sets the rule
  const deny = await api('PUT', '/settings/payment-rules', users.accounts, { overdue_after_days: 30, reminder_days_before: 3, escalation_days: [7, 15] });
  check('Accounts cannot change the rules (Super Admin only)', deny.status === 403, String(deny.status));
  const bad = await api('PUT', '/settings/payment-rules', users.admin, { overdue_after_days: 30, reminder_days_before: 3, escalation_days: [15, 7] });
  check('escalation steps must be in order', bad.status === 400);
  const ok = await api('PUT', '/settings/payment-rules', users.admin, { overdue_after_days: 30, reminder_days_before: 2, escalation_days: [5, 12] });
  check('Super Admin saves the rules', ok.status === 200 && ok.body.rules.overdue_after_days === 30 && ok.body.rules.escalation_days.join() === '5,12');
  check('the reminders use them too (collections settings)', require('../services/collections').getConfig().reminder_days_before === 2 && require('../services/collections').getConfig().escalation_days.join() === '5,12');
  all = await panel('all');
  check('with 30 days: the 20-day-old order without dates is no longer overdue; the late instalment still is', row(all, 'ORD-AR-OLD').overdue === false && row(all, 'ORD-AR-LATE').overdue === true && all.overdue_rule_days === 30);
  const audit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'payment_rules_changed'").get().n;
  check('the change is in the audit log', audit === 1);
  const read = await api('GET', '/settings/payment-rules', users.accounts);
  check('Accounts can read the rules', read.status === 200 && read.body.rules.overdue_after_days === 30);

  // Reports and Tally
  const rep = await api('GET', '/accounts-panel/reports', users.accounts);
  const month = new Date(now + 5.5 * 3600000).toISOString().slice(0, 7);
  const cash = (rep.body && rep.body.cash || []).find((c) => c.month === month) || {};
  check('Reports load (a payment dated as text no longer breaks them) and count it in this month', rep.status === 200 && cash.received === 10000, `${rep.status} ${JSON.stringify(cash)}`);
  const ts = await api('GET', '/export/tally/status', users.accounts);
  check('Tally status lists the ids still to mark', ts.status === 200 && Array.isArray(ts.body.unexported_order_ids) && ts.body.unexported_order_ids.length === ts.body.unexported_orders && ts.body.unexported_payment_ids.length === ts.body.unexported_payments);
  const mk = await api('POST', '/export/tally/mark-exported', users.accounts, { order_ids: ts.body.unexported_order_ids, payment_ids: ts.body.unexported_payment_ids });
  const ts2 = await api('GET', '/export/tally/status', users.accounts);
  check('marking them clears the list', mk.status === 200 && ts2.body.unexported_orders === 0 && ts2.body.unexported_payments === 0, JSON.stringify(ts2.body && { o: ts2.body.unexported_orders, p: ts2.body.unexported_payments }));
  const se = await api('GET', '/export/tally/status', users.rajesh);
  check('a salesman has no Tally access', se.status === 403, String(se.status));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
