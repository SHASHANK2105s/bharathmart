'use strict';

/**
 * Super Admin command centre and customer directory (owner, 30 Oct 2026), API level on an isolated database:
 *   A. GET /api/admin/today: every figure against a seeded dataset with exact expected values; period filter;
 *      outstanding equals the Accounts screen; Super Admin only
 *   B. the decision queue: price approvals ('pending'), payment checks, expense claims, spare-part requests, commercial
 *      exceptions; the older Executive Approvals Center now lists pending price approvals too
 *   C. GET /api/admin/customers(/:key): enquiries grouped by phone or GSTIN, consolidated history, filters, Super Admin only
 *   D. an 'overdue' follow-up (set by the follow-up sweep) is still the enquiry's one open call-back
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-command-centre', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const headers = { 'content-type': 'application/json' };
  if (userId) headers.Cookie = `tp_token=${tokenFor(userId)}`;
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now();
const IST = 5.5 * 3600e3; const DAY = 86400e3;
const istDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const today = istDay(now);
const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA; const ACC = users.accounts;

function lead(id, extra = {}) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, email, gst_number, city, state, branch, status, owner_id, created_at, assigned_at, first_contacted_at, callback_at)
    VALUES (?, ?, ?, ?, ?, ?, 'Bengaluru', 'Karnataka', 'Karnataka', ?, ?, ?, ?, ?, ?)`)
    .run(id, extra.name || `${id} Person`, extra.company === undefined ? `${id} Foods` : extra.company, extra.phone || `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      extra.email || null, extra.gst || null, extra.status || 'assigned', extra.owner === undefined ? SE : extra.owner, extra.created || now - 3 * DAY, now - 3 * DAY,
      extra.called === undefined ? now - 2 * DAY : extra.called, extra.callback || null);
}
function quote(id, leadId, extra = {}) {
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, total_amount, valid_till, expected_price)
    VALUES (?, ?, 'L Sealer', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, leadId, String(extra.total || 100000), extra.status || 'sent', now - DAY, SE, extra.approval || 'not_required', extra.total || 100000, extra.valid || '2099-12-31', extra.expected || null);
}

(async () => {
  try {
    await db.stageMigrationsPromise;
    require('../services/collections').ensureSchema();
    require('../services/commercial-exceptions').ensureSchema(); require('../services/lead-duplicates').ensureSchema();
    // The asked-price columns exist once anyone has asked for a better price (routes/quotations.js); this dataset uses them.
    { const qc = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name); if (!qc.includes('expected_price')) db.exec('ALTER TABLE quotations ADD COLUMN expected_price REAL'); }
    for (const t of ['lead_actions', 'tasks', 'quotation_sends', 'order_payments', 'payment_reports', 'orders', 'quotations', 'service_complaints', 'amc', 'field_expenses',
      'spare_part_requests', 'commercial_exceptions', 'lead_duplicate_flags', 'leads']) { try { db.prepare(`DELETE FROM ${t}`).run(); } catch (_) { /* table not in this schema */ } }

    // ---------------------------------------------------------------- dataset
    lead('L-UN', { owner: null, called: null, phone: '9000000001' });                       // unassigned, never called
    lead('L-NC1', { called: null, phone: '9000000002' }); lead('L-NC2', { called: null, phone: '9000000003' }); // assigned, never called
    lead('L-TODAY', { callback: now + 60e3, phone: '9000000004' });                          // call-back later today (1 min from now)
    lead('L-OD1', { callback: now - 3 * 3600e3, phone: '9000000005' }); lead('L-OD2', { callback: now - 2 * DAY, phone: '9000000006' }); // overdue
    lead('L-OLD', { created: now - 400 * DAY, phone: '9000000007' });                       // created long before the period
    lead('L-WON', { status: 'won', phone: '9000000008', gst: '29ABCDE1234F1Z5' });           // closed: not open
    lead('L-WON2', { status: 'won', phone: '9111111111', gst: '29ABCDE1234F1Z5', company: 'L-WON Foods' }); // same GSTIN, other phone -> same customer
    lead('L-LOST', { status: 'lost', phone: '9000000009' });
    lead('L-DUP1', { phone: '+91 90000 00010', company: 'Twin Traders' }); lead('L-DUP2', { phone: '9000000010', company: 'Twin Traders' }); // same phone -> one customer
    // 12 enquiries: open = all except won, won2, lost = 9. New in a period covering the last 30 days = 11 (all but L-OLD).
    quote('Q-ACT', 'L-NC1', { total: 250000 });
    quote('Q-EXP', 'L-NC2', { total: 300000, valid: '2020-01-01' });                          // expired: not active
    quote('Q-PEND', 'L-TODAY', { status: 'sent', approval: 'pending', total: 180000, expected: 150000 });
    quote('Q-WON', 'L-WON', { status: 'won', total: 500000 });
    db.prepare("INSERT INTO quotation_sends (quotation_id, channel, sent_by, created_at, delivery_status, delivery_mode) VALUES ('Q-ACT', 'Email', ?, ?, 'shared_manually', 'manual'), ('Q-ACT', 'WhatsApp', ?, ?, 'sent', 'provider'), ('Q-EXP', 'Email', ?, ?, 'not_sent', 'log')")
      .run(SE, now - DAY, SE, now - 2 * DAY, SE, now - DAY);
    // Orders: one confirmed in the period (5,90,000 incl. GST), one confirmed long ago, one not confirmed.
    db.prepare(`INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status, confirmed_at, total_amount) VALUES
      ('O-NEW', 'L-WON', 'Q-WON', 'L Sealer', '590000', 'Order Received', ?, 'confirmed', ?, 590000),
      ('O-OLD', 'L-WON2', NULL, 'Shrink tunnel', '200000', 'Installed', ?, 'confirmed', ?, 200000),
      ('O-PEND', 'L-LOST', NULL, 'Pouch machine', '100000', 'Order Received', ?, 'pending', NULL, 100000)`)
      .run(now - DAY, now - DAY, now - 400 * DAY, now - 400 * DAY, now - DAY);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at, payment_date) VALUES ('O-NEW', 100000, 'advance', ?, ?), ('O-OLD', 200000, 'full', ?, ?)")
      .run(now - DAY, now - DAY, now - 400 * DAY, now - 400 * DAY);
    db.prepare("INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, status, reported_by, reported_at) VALUES ('O-NEW', 50000, ?, 'UPI', 'pending', ?, ?)").run(now, SE, now - 2 * DAY);
    db.prepare("INSERT INTO service_complaints (id, name, phone, complaint, status, lead_id, state, logged_by, created_at) VALUES ('SC-1', 'x', '1', 'Sealer not heating', 'assigned', 'L-WON', 'Karnataka', ?, ?), ('SC-2', 'x', '1', 'Done', 'closed', 'L-WON', 'Karnataka', ?, ?)").run(SE, now, SE, now);
    db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-1', 'O-OLD', 'L-WON2', 'Shrink tunnel', ?, ?, 2, 'active'), ('AMC-2', 'O-NEW', 'L-WON', 'L Sealer', ?, ?, 2, 'active')")
      .run(now - 300 * DAY, now + 10 * DAY, now - 800 * DAY, now + 200 * DAY);
    db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-CC-1', ?, ?, 'Fuel', 450, 'pending', ?), ('EXP-CC-2', ?, ?, 'Meals', 300, 'approved', ?)").run(SE, today, now - 5 * DAY, SE, today, now);
    db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-CC', 'Heater 400 W', 'HE-400', 'nos', 5, 2, ?)").run(now);
    db.prepare("INSERT INTO spare_part_requests (part_id, qty, requested_by, status, created_at) VALUES ('SP-CC', 2, ?, 'pending', ?)").run(SE, now - DAY);
    db.prepare("INSERT INTO commercial_exceptions (type, order_id, amount, requested_terms, justification, status, requested_by, requested_at) VALUES ('credit_terms', 'O-NEW', 90000, '60 days', 'Repeat customer', 'pending', ?, ?)").run(BH, now - 4 * DAY);

    tb.checkInToday(db, [SE]); // 18 Dec 2026: calls need a check-in since 11 Dec (test setup only)
    server = await tb.startTestServer();
    const from = istDay(now - 29 * DAY);

    // ---------------------------------------------------------------- A. figures
    let r = await call('GET', `/api/admin/today?from=${from}&to=${today}`, null, SA);
    const d = r.body || {};
    check('A1 Super Admin gets the figures (200) with a definition for every figure', r.status === 200 && d.definitions && Object.keys(d.definitions).length >= 15, `status=${r.status}`);
    const e = d.enquiries || {};
    check('A2 enquiries: 9 open, 11 new in the period, 1 unassigned, 2 assigned and never called', e.open === 9 && e.new_in_period === 11 && e.unassigned === 1 && e.awaiting_first_call === 2, JSON.stringify(e));
    check('A3 call-backs: 1 later today, 2 overdue (never counted twice)', e.followups_today === 1 && e.followups_overdue === 2, JSON.stringify(e));
    const q = d.quotations || {};
    check('A4 quotations: 2 active (the expired one is not), ₹4,30,000 quoted, 1 awaiting approval, 1 sent in the period (sent twice = once; log-only not counted)',
      q.active === 2 && q.active_value === 430000 && q.awaiting_approval === 1 && q.sent_in_period === 1, JSON.stringify(q));
    const o = d.orders || {};
    check('A5 orders: 1 confirmed in the period worth ₹5,90,000; collected in the period ₹1,00,000 (verified payments only, not quotations)',
      o.confirmed_in_period === 1 && o.confirmed_value === 590000 && o.collected_in_period === 100000, JSON.stringify(o));
    const acc = await call('GET', '/api/accounts/overview', null, SA);
    check('A6 outstanding is the same figure as the Accounts screen', acc.status === 200 && o.outstanding === Math.round(acc.body.balance_pending * 100) / 100, `today=${o.outstanding} accounts=${acc.body && acc.body.balance_pending}`);
    check('A7 after-sales: 1 open complaint, 1 AMC ending within 30 days', d.after_sales.complaints_open === 1 && d.after_sales.amc_expiring_30d === 1, JSON.stringify(d.after_sales));
    r = await call('GET', `/api/admin/today?from=${istDay(now - 500 * DAY)}&to=${istDay(now - 300 * DAY)}`, null, SA);
    check('A8 another period changes the period figures only (1 old order confirmed, ₹2,00,000 collected; open enquiries unchanged)',
      r.status === 200 && r.body.orders.confirmed_in_period === 1 && r.body.orders.collected_in_period === 200000 && r.body.enquiries.new_in_period === 1 && r.body.enquiries.open === 9, JSON.stringify(r.body && r.body.orders));
    r = await call('GET', '/api/admin/today?from=bad&to=2026-13-40', null, SA);
    check('A9 invalid dates fall back to this month (200, not an error)', r.status === 200 && /^\d{4}-\d{2}-01$/.test(r.body.period.from), JSON.stringify(r.body && r.body.period));
    for (const [who, id] of [['Branch Head', BH], ['Sales Engineer', SE], ['Accounts', ACC]]) {
      r = await call('GET', '/api/admin/today', null, id);
      check(`A10 ${who} cannot read the Super Admin figures (403)`, r.status === 403, `status=${r.status}`);
    }
    r = await call('GET', '/api/admin/today', null, null);
    check('A11 signed out: 401', r.status === 401, `status=${r.status}`);

    // ---------------------------------------------------------------- B. decision queue
    const ap = d.approvals || {};
    const kinds = ap.by_kind || {};
    // Two-panel model (2 Nov 2026): the confirmed order O-NEW has no technical sign-offs yet, so it waits for the Super Admin too.
    check('B1 waiting for a decision: price approval, commercial exception, payment check, expense claim, spare-part request and the order awaiting technical sign-off (6)',
      ap.total === 6 && kinds.discount === 1 && kinds.commercial_exception === 1 && kinds.payment_check === 1 && kinds.expense === 1 && kinds.spare_request === 1 && kinds.technical_gate === 1
      && ap.items.some((i) => i.kind === 'technical_gate' && i.ref === 'O-NEW' && i.open === 'production'), JSON.stringify(kinds));
    const t = (d.team || []).find((u) => Number(u.user_id) === Number(SE));
    check('B1b the Sales Engineer table: Rajesh has 8 open enquiries (the 9th is unassigned), 1 quotation sent, the confirmed order of the period and its value, and 2 overdue call-backs',
      t && t.open_enquiries === 8 && t.quotations_sent === 1 && t.orders === 1 && t.order_value === 590000 && t.overdue_callbacks === 2, JSON.stringify(t));
    const pq = (ap.items || []).find((i) => i.kind === 'discount');
    check('B2 the price approval shows the customer\'s asked price and opens Quotations; the list is oldest first',
      pq && pq.ref === 'Q-PEND' && pq.amount === 150000 && pq.open === 'quotations' && ap.items[0].waiting_days >= ap.items[ap.items.length - 1].waiting_days, JSON.stringify(pq));
    db.prepare("INSERT INTO marketing_campaigns (title, channel, state, budget, status, requested_by, created_at) VALUES ('Diwali IndiaMART push', 'IndiaMART', 'Karnataka', 25000, 'requested', ?, ?)").run(BH, now - 2 * DAY);
    r = await call('GET', '/api/admin/today', null, SA);
    check('B2b a marketing campaign request is in the Super Admin list and opens Marketing', r.status === 200 && r.body.approvals.items.some((i) => i.kind === 'campaign' && i.open === 'marketing' && i.amount === 25000), JSON.stringify(r.body && r.body.approvals.by_kind));
    // Targets (Targets & Rewards) show only when the period is one calendar month.
    const month = today.slice(0, 7);
    db.prepare(`INSERT INTO user_targets (user_id, month, target_won_deals, target_calls, target_revenue, created_by, created_at, updated_at, status) VALUES (?, ?, 1, 40, 1000000, ?, ?, ?, 'assigned')`).run(SE, month, SA, now, now);
    r = await call('GET', `/api/admin/today?from=${month}-01&to=${today}`, null, SA);
    const tm = (r.body.team || []).find((u) => Number(u.user_id) === Number(SE));
    r = await call('GET', `/api/admin/today?from=${from}&to=${today}`, null, SA);
    const tx = (r.body.team || []).find((u) => Number(u.user_id) === Number(SE));
    check('B2c the Sales Engineer table carries the month target (revenue 10,00,000, 40 calls) for a one-month period, and none for a period spanning two months',
      tm && tm.target_month === month && tm.target_revenue === 1000000 && tm.target_calls === 40 && (from.slice(0, 7) === month || (tx && tx.target_month === null && tx.target_revenue === 0)), JSON.stringify({ tm, tx: tx && [tx.target_month, tx.target_revenue] }));
    r = await call('GET', '/api/admin/approvals', null, SA);
    const legacy = JSON.stringify(r.body || {});
    check('B3 the Executive Approvals Center now lists quotations waiting for approval (status "pending")', r.status === 200 && legacy.includes('Q-PEND'), legacy.slice(0, 200));

    // ---------------------------------------------------------------- C. customers
    r = await call('GET', '/api/admin/customers?per_page=100', null, SA);
    const list = r.body || {};
    const twin = (list.items || []).filter((c) => c.customer === 'Twin Traders');
    const gst = (list.items || []).filter((c) => c.gst_number === '29ABCDE1234F1Z5');
    check('C1 customers: 12 enquiries make 10 customers (same phone in two formats = one; same GSTIN with another phone = one)',
      r.status === 200 && list.kpis.customers === 10 && twin.length === 1 && twin[0].enquiries === 2 && gst.length === 1 && gst[0].enquiries === 2, `customers=${list.kpis && list.kpis.customers} twin=${twin.length} gst=${gst.length}`);
    check('C2 the GSTIN customer has 2 orders worth ₹7,90,000, ₹4,90,000 outstanding, 1 open complaint and an active AMC',
      gst[0] && gst[0].orders === 2 && gst[0].order_value === 790000 && gst[0].outstanding === 490000 && gst[0].complaints_open === 1 && gst[0].amc_active === 2, JSON.stringify(gst[0]));
    r = await call('GET', `/api/admin/customers/${encodeURIComponent('L-WON2')}`, null, SA);
    const p = r.body || {};
    check('C3 the profile shows the consolidated history: 2 enquiries, 1 quotation, 2 orders, 2 payments, 2 complaints, 2 AMC contracts',
      r.status === 200 && p.enquiries.length === 2 && p.quotations.length === 1 && p.orders.length === 2 && p.payments.length === 2 && p.complaints.length === 2 && p.amc.length === 2,
      JSON.stringify({ e: p.enquiries && p.enquiries.length, q: p.quotations && p.quotations.length, o: p.orders && p.orders.length, pay: p.payments && p.payments.length }));
    r = await call('GET', '/api/admin/customers?filter=outstanding', null, SA);
    check('C4 filter "money outstanding": only the customers who owe money', r.status === 200 && r.body.items.length === 2 && r.body.items.every((c) => c.outstanding > 0), JSON.stringify((r.body.items || []).map((c) => [c.customer, c.outstanding])));
    r = await call('GET', '/api/admin/customers?search=9000000010', null, SA);
    check('C5 search by phone finds the customer', r.status === 200 && r.body.total === 1 && r.body.items[0].customer === 'Twin Traders');
    r = await call('GET', '/api/admin/customers/NOPE', null, SA);
    check('C6 unknown customer: 404', r.status === 404);
    r = await call('GET', '/api/admin/customers', null, BH);
    check('C7 Branch Head cannot read the company-wide directory (403)', r.status === 403);

    // ---------------------------------------------------------------- D. overdue follow-up stays the one call-back
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at) VALUES ('TSK-CC-OD', 'L-OD1', 'Follow-up Call', ?, ?, ?, 'missed', 'overdue', ?, ?)`)
      .run(SE, istDay(now - DAY), now - DAY, now - 2 * DAY, now - DAY);
    r = await call('POST', '/api/leads/L-OD1/call-log', { direction: 'Outgoing', disposition: 'callback', callback_at: new Date(now + 4 * 3600e3).toISOString() }, SE);
    const open = db.prepare("SELECT id, status FROM tasks WHERE lead_id = 'L-OD1' AND status IN ('open','scheduled','overdue')").all();
    check('D1 a new call-back moves the overdue follow-up (one open, scheduled again) instead of adding a second', r.status === 201 && open.length === 1 && open[0].id === 'TSK-CC-OD' && open[0].status === 'scheduled', JSON.stringify(open));

    // ---------------------------------------------------------------- E. overdue = what the engineer sees on My Day (integration audit, 2 Nov)
    r = await call('GET', `/api/admin/today?from=${from}&to=${today}`, null, SA);
    const before = r.body.enquiries.followups_overdue; const seBefore = (r.body.team.find((u) => u.user_id === SE) || {}).overdue_callbacks;
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at) VALUES
      ('TSK-CC-T1', 'L-NC1', 'Quotation Follow-up', ?, ?, ?, 'no call-back on the enquiry', 'open', ?, ?),
      ('TSK-CC-T2', 'L-WON', 'Follow-up Call', ?, ?, ?, 'enquiry already won', 'open', ?, ?)`)
      .run(SE, istDay(now - 2 * DAY), now - 2 * DAY, now - 3 * DAY, now - 3 * DAY, SE, istDay(now - 2 * DAY), now - 2 * DAY, now - 3 * DAY, now - 3 * DAY);
    r = await call('GET', `/api/admin/today?from=${from}&to=${today}`, null, SA);
    const seAfter = (r.body.team.find((u) => u.user_id === SE) || {}).overdue_callbacks;
    check('E1 an overdue follow-up task counts as an overdue call-back (company and team row); a task on a won enquiry does not',
      r.status === 200 && r.body.enquiries.followups_overdue === before + 1 && seAfter === seBefore + 1, JSON.stringify({ before, after: r.body.enquiries.followups_overdue, seBefore, seAfter }));
    const e0 = r.body.enquiries;
    const LEFT = users.seTN;
    lead('L-LEFT', { owner: LEFT, called: null, phone: '9000000099' });
    db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(LEFT);
    try {
      r = await call('GET', `/api/admin/today?from=${from}&to=${today}`, null, SA);
      const e1 = r.body.enquiries;
      const listed = ((await call('GET', '/api/leads', null, SA)).body || []).find((l) => l.id === 'L-LEFT');
      check('E2 an open enquiry whose salesperson was deactivated counts as unassigned (not as "not called yet"), and the list marks it',
        e1.unassigned === e0.unassigned + 1 && e1.awaiting_first_call === e0.awaiting_first_call && listed && listed.owner_inactive === true,
        JSON.stringify({ before: [e0.unassigned, e0.awaiting_first_call], after: [e1.unassigned, e1.awaiting_first_call], owner_inactive: listed && listed.owner_inactive }));
    } finally { db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').run(LEFT); }
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
