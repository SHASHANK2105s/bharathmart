'use strict';

/**
 * Super Admin Pipeline (24 Nov 2026), isolated DB / server.
 * Checks: each enquiry lands at the same stage as the call-card stage bar; stage / state / salesperson counts all add
 * up to the list; calls, overdue follow-ups, no next step, not called and unassigned are counted right; filters work
 * and junk filters are ignored; a salesman is refused; a state head sees only their state; the Excel file opens.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'pipeline-control', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(route, uid, raw = false) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', size: (await res.arrayBuffer()).byteLength };
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const DAY = 86400000; const now = Date.now();
  const ins = (table, row) => { const c = Object.keys(row); db.prepare(`INSERT INTO ${table} (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => row[k])); };
  const lead = (id, extra) => ins('leads', { id, name: `PC ${id}`, phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', status: 'assigned', owner_id: users.rajesh, created_at: now - 3 * DAY, ...extra });
  const call = (leadId, disposition, at, uid = users.rajesh) => ins('lead_actions', { lead_id: leadId, user_id: uid, type: 'call', disposition, created_at: at });

  lead('ENQ-PC-NEW', {});                                                        // new, never called, no next step
  lead('ENQ-PC-RNR', { callback_at: now - DAY });                                // called, not answered, follow-up overdue
  call('ENQ-PC-RNR', 'rnr', now - 2 * DAY); call('ENQ-PC-RNR', 'switched_off', now - 1000);
  lead('ENQ-PC-CON', { status: 'contacted', first_contacted_at: now - 2 * DAY, callback_at: now + DAY }); // contacted, next step set
  call('ENQ-PC-CON', 'interested', now - 2 * DAY);
  lead('ENQ-PC-QT', { status: 'quoted', first_contacted_at: now - 20 * DAY, state: 'Tamil Nadu', owner_id: users.priya, created_at: now - 40 * DAY });
  ins('quotations', { id: 'QT-PC-1', lead_id: 'ENQ-PC-QT', item: 'Machine', amount: 500000, total_amount: 590000, status: 'sent', approval_status: 'not_required', created_at: now - 15 * DAY });
  call('ENQ-PC-QT', 'quote_required', now - 20 * DAY, users.priya);
  lead('ENQ-PC-LOST', { status: 'lost', state: 'Telangana', owner_id: users.suresh, disposition_updated_at: now - DAY });
  lead('ENQ-PC-UN', { owner_id: null, state: 'Telangana' });                       // unassigned
  lead('ENQ-PC-WON', { status: 'won', first_contacted_at: now - 9 * DAY, state: 'Tamil Nadu', owner_id: users.priya });
  ins('quotations', { id: 'QT-PC-W', lead_id: 'ENQ-PC-WON', item: 'Machine', amount: 300000, status: 'won', approval_status: 'not_required', created_at: now - 5 * DAY });
  ins('orders', { id: 'ORD-PC-W', lead_id: 'ENQ-PC-WON', quote_id: 'QT-PC-W', stage: 'Order Received', amount: 354000, order_date: now - DAY });

  // the stage matches the call card's stage bar
  const { leadPipeline } = require('../services/lead-pipeline');
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const r = await api('/reports/pipeline-control', users.admin);
  check('Super Admin gets the pipeline', r.status === 200 && Array.isArray(r.body.rows), String(r.status));
  const d = r.body; const row = (id) => d.rows.find((x) => x.lead_id === id) || {};
  const same = ['ENQ-PC-NEW', 'ENQ-PC-RNR', 'ENQ-PC-CON', 'ENQ-PC-QT', 'ENQ-PC-LOST', 'ENQ-PC-WON'].every((id) => {
    const p = leadPipeline(db.prepare('SELECT * FROM leads WHERE id = ?').get(id)); return row(id).stage === (p.current === 'closed' ? 'won' : p.current); });
  check('every enquiry is at the same stage as its call-card stage bar', same, JSON.stringify(d.rows.map((x) => `${x.lead_id}:${x.stage}`)));
  check('stages as expected (new, new, contacted, quoted, lost, won)', row('ENQ-PC-NEW').stage === 'new' && row('ENQ-PC-RNR').stage === 'new' && row('ENQ-PC-CON').stage === 'contacted' && row('ENQ-PC-QT').stage === 'quoted' && row('ENQ-PC-LOST').stage === 'lost' && row('ENQ-PC-WON').stage === 'won');
  const total = d.stages.reduce((t, s) => t + s.count, 0);
  check('stage counts add up to the list', total === d.rows.length, `${total} vs ${d.rows.length}`);
  check('state rows add up to the list', d.by_state.reduce((t, g) => t + g.total, 0) === d.rows.length);
  check('salesperson rows add up to the list (unassigned included)', d.by_salesman.reduce((t, g) => t + g.total, 0) === d.rows.length && d.by_salesman.some((g) => g.key === 'none' && g.total >= 1));
  check('Tamil Nadu: 1 quoted + 1 won', (d.by_state.find((g) => g.label === 'Tamil Nadu') || {}).stages.quoted === 1 && d.by_state.find((g) => g.label === 'Tamil Nadu').stages.won === 1);
  check('calls: 2 tries, 0 answered, last outcome shown', row('ENQ-PC-RNR').calls === 2 && row('ENQ-PC-RNR').answered === 0 && /Switched off/.test(row('ENQ-PC-RNR').last_outcome), JSON.stringify(row('ENQ-PC-RNR')));
  check('calls today counted (the 2nd try was today)', row('ENQ-PC-RNR').calls_today === 1 && d.tiles.calls_today >= 1);
  check('follow-up overdue flagged', row('ENQ-PC-RNR').followup_overdue && !row('ENQ-PC-CON').followup_overdue);
  check('no next step flagged only where nothing is set', row('ENQ-PC-NEW').no_next_step && !row('ENQ-PC-CON').no_next_step && !row('ENQ-PC-LOST').no_next_step);
  check('not called yet = new and never called', row('ENQ-PC-NEW').not_called && !row('ENQ-PC-RNR').not_called);
  check('unassigned open enquiry counted', d.tiles.unassigned === d.rows.filter((x) => x.owner_id == null && ['new', 'contacted', 'visit', 'quoted', 'negotiation'].includes(x.stage)).length && d.tiles.unassigned >= 1);
  check('quoted value = the quotation sent (incl. GST)', row('ENQ-PC-QT').value === 590000, String(row('ENQ-PC-QT').value));
  check('stuck: 15 days at Quoted is stuck', row('ENQ-PC-QT').stuck === true);
  const raj = d.by_salesman.find((g) => g.key === String(users.rajesh));
  check('calls each person made are counted', raj && raj.calls_made_period === 3 && raj.calls_made_today === 1, JSON.stringify(raj && { p: raj.calls_made_period, t: raj.calls_made_today }));
  check('a salesperson with no enquiries still shows', d.by_salesman.some((g) => g.key === String(users.kiran) && g.total === 0));

  // filters
  const tn = await api('/reports/pipeline-control?state=Tamil%20Nadu', users.admin);
  check('state filter', tn.body.rows.length === 2 && tn.body.rows.every((x) => x.state === 'Tamil Nadu'));
  const un = await api('/reports/pipeline-control?owner=none', users.admin);
  check('"Unassigned" filter', un.body.rows.length >= 1 && un.body.rows.every((x) => x.owner_id == null));
  const mo = await api('/reports/pipeline-control?period=month', users.admin);
  check('period "this month" drops enquiries from before the month', !mo.body.rows.some((x) => x.lead_id === 'ENQ-PC-QT') || new Date(now - 40 * DAY + 5.5 * 3600e3).getUTCMonth() === new Date(now + 5.5 * 3600e3).getUTCMonth());
  const junk = await api("/reports/pipeline-control?owner=1%20OR%201%3D1&period=all'--", users.admin);
  check('junk filters are ignored, not run', junk.status === 200 && junk.body.filters.owner === '' && junk.body.period === 'all' && junk.body.rows.length === d.rows.length);

  // payments
  require('../services/collections').ensureSchema();
  lead('ENQ-PC-W2', { status: 'won', first_contacted_at: now - 30 * DAY, state: 'Kerala', owner_id: users.seKL });
  ins('orders', { id: 'ORD-PC-2', lead_id: 'ENQ-PC-W2', stage: 'Order Received', confirmation_status: 'confirmed', total_amount: 1000000, order_date: now - 20 * DAY });
  ins('order_payments', { order_id: 'ORD-PC-2', amount: 300000, type: 'advance', payment_method: 'NEFT', payment_date: now - 15 * DAY, created_at: now - 15 * DAY });
  ins('order_payment_plan', { order_id: 'ORD-PC-2', seq: 1, label: 'Advance', amount: 300000, due_type: 'date', due_date: now - 18 * DAY, created_at: now });
  ins('order_payment_plan', { order_id: 'ORD-PC-2', seq: 2, label: 'Instalment 1', amount: 350000, due_type: 'date', due_date: now - 5 * DAY, created_at: now });
  ins('order_payment_plan', { order_id: 'ORD-PC-2', seq: 3, label: 'Instalment 2', amount: 350000, due_type: 'date', due_date: now + 25 * DAY, created_at: now, promise_date: now + 2 * DAY });
  ins('payment_reports', { order_id: 'ORD-PC-2', amount: 100000, payment_date: now, payment_method: 'UPI', status: 'pending', reported_by: users.seKL, reported_at: now });
  const pr = (await api('/reports/pipeline-control', users.admin)).body;
  const o2 = (pr.payments && pr.payments.rows.find((x) => x.order_id === 'ORD-PC-2')) || {};
  check('payments: received = verified entries only (₹3 L), ₹1 L waits for Accounts, ₹7 L still to collect', o2.received === 300000 && o2.awaiting === 100000 && o2.balance === 700000, JSON.stringify({ r: o2.received, a: o2.awaiting, b: o2.balance }));
  check('payments: next instalment is the overdue one, 5 days late, ₹3.5 L overdue', o2.next && o2.next.label === 'Instalment 1' && o2.next.status === 'overdue' && o2.next.days_overdue === 5 && o2.overdue_amount === 350000, JSON.stringify(o2.next));
  check('payments: promise and the with-Accounts flag shown', o2.flags.promised && o2.flags.with_accounts && !o2.flags.no_plan);
  const o1 = pr.payments.rows.find((x) => x.order_id === 'ORD-PC-W') || {};
  check('payments: an order with money due and no dates is flagged "no plan"', o1.flags && o1.flags.no_plan && o1.balance > 0, JSON.stringify(o1.flags));
  const T = pr.payments.totals;
  check('payments: totals add up to the rows', T.balance === pr.payments.rows.reduce((t, x) => t + x.balance, 0) && T.overdue === pr.payments.rows.filter((x) => x.flags.overdue).length && T.orders === pr.payments.rows.length);
  check('payments: Kerala row carries the overdue money', (pr.payments.by_state.find((g) => g.label === 'Kerala') || {}).overdue_amount === 350000);
  const kl = (await api('/reports/pipeline-control?state=Kerala&period=month', users.admin)).body;
  check('payments: state filter applies, the period does not', kl.payments.rows.length === 1 && kl.payments.rows[0].order_id === 'ORD-PC-2');
  const xlp = await api('/reports/pipeline-control.xlsx', users.admin, true);
  check('Excel still downloads with the payment sheets', xlp.status === 200 && xlp.size > 1000);

  // access
  const se =await api('/reports/pipeline-control', users.rajesh);
  check('a salesman is refused', se.status === 403, String(se.status));
  const sh = await api('/reports/pipeline-control', users.shTN);
  check('a state head sees only their own state', sh.status === 200 && sh.body.rows.length >= 1 && sh.body.rows.every((x) => x.state === 'Telangana'), `${sh.status} ${sh.body && sh.body.rows && sh.body.rows.map((x) => x.state).join(',')}`);
  const xl = await api('/reports/pipeline-control.xlsx', users.admin, true);
  check('Excel downloads', xl.status === 200 && /spreadsheet/.test(xl.type) && xl.size > 1000, `${xl.status} ${xl.type} ${xl.size}`);
  const xs = await api('/reports/pipeline-control.xlsx', users.rajesh, true);
  check('a salesman cannot download the Excel', xs.status === 403);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
