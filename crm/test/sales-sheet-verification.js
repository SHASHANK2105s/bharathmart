'use strict';

/**
 * Sales report (owner, 17 Nov 2026), API level on an isolated database with a known dataset:
 *   totals: conversions are a COUNT (orders confirmed; no percentage anywhere), payment received, follow-ups pending
 *   (due today or late), enquiries not answered 3+ times in a row (reset when a call connects), not interested / lost
 *   with the reason the salesman gave and his remarks; by state and by salesman (every total equals its list);
 *   the period (till now / this month / today); scope (a State Head sees only their state; Sales Engineer, Accounts and
 *   IT Administrator refused); the Excel workbook: all sheets, totals, internal links that open the right sheet.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-sheet', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { orderPayable } = require('../services/order-balance');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(route, userId, raw) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: { Cookie: `tp_token=${tokenFor(userId)}` } });
  if (raw) return { status: res.status, type: res.headers.get('content-type') || '', disp: res.headers.get('content-disposition') || '', buf: Buffer.from(await res.arrayBuffer()) };
  let body = null; try { body = await res.json(); } catch (_) {}
  return { status: res.status, body };
}

const now = Date.now(); const DAY = 24 * 3600e3;
const KA = users.rajesh; const TN = users.priya; const ADMIN = users.admin;
function lead(id, state, owner, status, extra = {}) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, state, branch, status, owner_id, disposition, disposition_updated_at, callback_at, created_at, assigned_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, `${id} Buyer`, `${id} Foods`, extra.phone || '9000000000', state, state, status, owner, extra.disposition || null, extra.dispAt || null, extra.callback || null, extra.created || now - 5 * DAY, now - 5 * DAY);
}
function calls(leadId, user, list) {
  list.forEach(([disp, ago, notes], i) => db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES (?, ?, ?, ?, ?, ?)')
    .run(leadId, user, 'call', notes || `Outgoing Call: ${disp}`, now - ago * DAY + i, disp));
}

(async () => {
  try {
    // ---------------------------------------------------------------- dataset
    // Karnataka (Rajesh)
    lead('ENQ-SS-K1', 'Karnataka', KA, 'won');                                    // conversion
    db.prepare(`INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, confirmation_status, confirmed_at)
      VALUES ('ORD-SS-1', 'ENQ-SS-K1', 'Band sealer', '100000', 118000, 'Order Received', ?, 'confirmed', ?)`).run(now - 2 * DAY, now - 2 * DAY);
    db.prepare(`INSERT INTO orders (id, lead_id, item, amount, total_amount, stage, order_date, confirmation_status)
      VALUES ('ORD-SS-UNCONF', 'ENQ-SS-K1', 'Spare', '5000', 5900, 'Order Received', ?, 'pending')`).run(now - DAY);   // not confirmed: not counted
    db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_date, payment_method, reference_number, created_at) VALUES ('ORD-SS-1', 50000, 'advance', ?, 'NEFT', 'UTR-1', ?)").run(now - 60e3, now - 60e3);
    db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_date, payment_method, reference_number, created_at) VALUES ('ORD-SS-1', 20000, 'advance', ?, 'UPI', 'UTR-0', ?)").run(now - 40 * DAY, now - 40 * DAY);
    lead('ENQ-SS-K2', 'Karnataka', KA, 'contacted'); calls('ENQ-SS-K2', KA, [['rnr', 3], ['busy_callback', 2], ['switched_off', 1]]);            // 3 in a row
    lead('ENQ-SS-K3', 'Karnataka', KA, 'contacted'); calls('ENQ-SS-K3', KA, [['rnr', 4], ['rnr', 3], ['interested', 2], ['rnr', 1]]);           // reset by a connected call
    lead('ENQ-SS-K4', 'Karnataka', KA, 'contacted', { callback: now - 2 * DAY });                                                               // follow-up 2 days late
    lead('ENQ-SS-K5', 'Karnataka', KA, 'lost', { disposition: 'rnr', dispAt: now - DAY }); calls('ENQ-SS-K5', KA, [['rnr', 3], ['rnr', 2], ['rnr', 1]]); // lost: not in the open no-answer list
    // Tamil Nadu (Priya)
    lead('ENQ-SS-T1', 'Tamil Nadu', TN, 'lost', { disposition: 'not_interested', dispAt: now - 3 * DAY });
    const note = 'Outgoing Call: Not Interested [Reason: Bought from another supplier] — Took a machine from XYZ last week';
    calls('ENQ-SS-T1', TN, [['not_interested', 3, note]]);
    db.prepare('INSERT INTO lead_activity_events (lead_id, event_type, user_id, channel, notes, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('ENQ-SS-T1', 'customer_responded', TN, 'Call', note, JSON.stringify({ disposition: 'not_interested', loss_reason: 'Bought from another supplier' }), now - 3 * DAY);
    lead('ENQ-SS-T2', 'Tamil Nadu', TN, 'lost', { disposition: 'wrong_number', dispAt: now - 50 * DAY });                                        // lost 50 days ago
    lead('ENQ-SS-T3', 'Tamil Nadu', TN, 'contacted', { callback: now + 2 * DAY });                                                               // follow-up later: not pending

    server = await tb.startTestServer();
    const pay = orderPayable(db.prepare("SELECT * FROM orders WHERE id = 'ORD-SS-1'").get());

    // ---------------------------------------------------------------- till now
    let r = await call('/api/reports/sales-sheet', ADMIN);
    const d = r.body; const t = d && d.totals;
    check('1 Super Admin gets the report (200)', r.status === 200 && !!t, `status=${r.status}`);
    check('2 conversions are a count of confirmed orders (1; the unconfirmed order is not counted) with their value; no percentage anywhere',
      t.conversions === 1 && t.order_value === pay && d.conversions[0].order_id === 'ORD-SS-1' && d.conversions[0].received === 70000 && !JSON.stringify(d).includes('conversion_rate'), JSON.stringify({ c: t.conversions, v: t.order_value, pay }));
    check('3 payment received till now = 70,000 (both payments)', t.payment_received === 70000 && d.payments.length === 2, String(t.payment_received));
    const fu = d.followups.map((x) => x.lead_id);
    check('4 follow-ups pending: only the one due today or earlier (2 days late); a call-back in 2 days is not pending',
      fu.includes('ENQ-SS-K4') && !fu.includes('ENQ-SS-T3') && d.followups.find((x) => x.lead_id === 'ENQ-SS-K4').days_late === 2 && t.followups_overdue >= 1, JSON.stringify(d.followups.map((x) => [x.lead_id, x.days_late])));
    const na = d.no_answer.map((x) => x.lead_id);
    check('5 no answer 3+ in a row: the open enquiry with RNR, busy, switched off; not the one reset by a connected call; not the closed one',
      JSON.stringify(na) === JSON.stringify(['ENQ-SS-K2']) && d.no_answer[0].tries_in_a_row === 3 && t.no_answer_3 === 1, JSON.stringify(na));
    const t1 = d.lost.find((x) => x.lead_id === 'ENQ-SS-T1'); const t2 = d.lost.find((x) => x.lead_id === 'ENQ-SS-T2'); const k5 = d.lost.find((x) => x.lead_id === 'ENQ-SS-K5');
    check("6 not interested comes with the salesman's reason and remarks", t1 && t1.outcome === 'Not interested' && t1.reason === 'Bought from another supplier' && t1.remarks === 'Took a machine from XYZ last week' && t1.salesman === db.prepare('SELECT name FROM users WHERE id = ?').get(TN).name, JSON.stringify(t1));
    check('7 other lost enquiries get a plain reason from the outcome (wrong number, could not reach)', t2 && t2.reason === 'Wrong number' && k5 && k5.outcome === 'Not reachable' && k5.reason === 'Could not reach the customer', JSON.stringify([t2 && t2.reason, k5 && k5.reason]));
    check('8 totals: 3 lost, 1 not interested; reasons counted', t.lost === 3 && t.not_interested === 1 && d.lost_reasons.find((x) => x.reason === 'Bought from another supplier').n === 1, JSON.stringify({ lost: t.lost, ni: t.not_interested, reasons: d.lost_reasons }));
    const ka = d.by_state.find((g) => g.label === 'Karnataka'); const tn = d.by_state.find((g) => g.label === 'Tamil Nadu');
    check('9 by state: Karnataka 1 conversion, 70,000 received, 1 pending follow-up, 1 no-answer, 1 lost; Tamil Nadu 0 conversions, 1 not interested, 2 lost',
      ka.conversions === 1 && ka.payment_received === 70000 && ka.followups_pending === 1 && ka.no_answer_3 === 1 && ka.lost === 1 && tn.conversions === 0 && tn.not_interested === 1 && tn.lost === 2,
      JSON.stringify({ ka, tn }));
    const sum = (k) => d.by_state.reduce((s, g) => s + g[k], 0); const sum2 = (k) => d.by_salesman.reduce((s, g) => s + g[k], 0);
    check('10 every state total and every salesman total equals the overall total',
      ['enquiries', 'conversions', 'followups_pending', 'no_answer_3', 'lost', 'not_interested'].every((k) => sum(k) === t[k] && sum2(k) === t[k]) && sum('payment_received') === t.payment_received);

    // ---------------------------------------------------------------- periods
    r = await call('/api/reports/sales-sheet?period=month', ADMIN);
    check('11 this month: only the payment made this month (50,000); the lost enquiry of 50 days ago drops out; follow-ups and no-answer are unchanged (right-now lists)',
      r.body.totals.payment_received === 50000 && !r.body.lost.some((x) => x.lead_id === 'ENQ-SS-T2') && r.body.totals.no_answer_3 === 1 && r.body.totals.followups_pending === t.followups_pending, JSON.stringify(r.body.totals));
    r = await call('/api/reports/sales-sheet?period=today', ADMIN);
    check('12 today: the 50,000 received today; the order confirmed 2 days ago is not today', r.body.totals.payment_received === 50000 && r.body.totals.conversions === 0, JSON.stringify(r.body.totals));

    // ---------------------------------------------------------------- scope and access
    r = await call('/api/reports/sales-sheet', users.shKA);
    check('13 a Karnataka State Head sees only Karnataka', r.status === 200 && r.body.by_state.every((g) => g.label === 'Karnataka') && !r.body.lost.some((x) => x.state === 'Tamil Nadu'), JSON.stringify(r.body && r.body.by_state.map((g) => g.label)));
    const se = await call('/api/reports/sales-sheet', KA); const acc = await call('/api/reports/sales-sheet', users.accounts);
    const itId = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, created_at) VALUES ('IT Admin', 'it.ss@technopac.test', 'x', 'staff', 'crm_admin', 'all', 1, ?)").run(now).lastInsertRowid;
    const it = await call('/api/reports/sales-sheet', itId);
    check('14 Sales Engineer, Accounts and the IT Administrator are refused (403)', se.status === 403 && acc.status === 403 && it.status === 403, `se=${se.status} acc=${acc.status} it=${it.status}`);

    // ---------------------------------------------------------------- Excel
    const x = await call('/api/reports/sales-sheet.xlsx', ADMIN, true);
    const XLSX = require('xlsx'); const wb = XLSX.read(x.buf, { type: 'buffer' });
    const want = ['Summary', 'By state', 'By salesman', 'Conversions', 'Payments received', 'Pending follow-ups', 'No answer 3+', 'Not interested & lost'];
    check('15 Excel: one workbook with the 8 sheets, as a download', x.status === 200 && /spreadsheetml/.test(x.type) && /attachment; filename="Technopac_Sales_Report_all_/.test(x.disp) && JSON.stringify(wb.SheetNames) === JSON.stringify(want), JSON.stringify(wb.SheetNames));
    const S = wb.Sheets.Summary; const rowOf = (label) => { for (let i = 1; i < 60; i += 1) { const c = S[`A${i}`]; if (c && c.v === label) return i; } return 0; };
    const rc = rowOf('Total conversions (orders confirmed)'); const rp = rowOf('Total payment received');
    check('16 Excel Summary: total conversions 1 and payment received 70,000, each linked to its sheet',
      S[`B${rc}`].v === 1 && S[`B${rp}`].v === 70000 && S[`C${rc}`].l && S[`C${rc}`].l.Target === "#'Conversions'!A1" && S[`C${rp}`].l.Target === "#'Payments received'!A1",
      JSON.stringify({ conv: S[`B${rc}`] && S[`B${rc}`].v, link: S[`C${rc}`] && S[`C${rc}`].l }));
    const L = XLSX.utils.sheet_to_json(wb.Sheets['Not interested & lost'], { header: 1 });
    const niRow = L.find((row) => row.includes('ENQ-SS-T1'));
    check("17 Excel Not interested sheet: outcome, reason given and the salesman's remarks; header links back to the Summary",
      L[0].slice(0, 4).join('|') === "Closed on|Outcome|Reason given|Salesman's remarks" && niRow && niRow[1] === 'Not interested' && niRow[2] === 'Bought from another supplier' && niRow[3] === 'Took a machine from XYZ last week'
        && wb.Sheets['Not interested & lost'].K1 && wb.Sheets['Not interested & lost'].K1.l.Target === "#'Summary'!A1" && !!wb.Sheets['Not interested & lost']['!autofilter'], JSON.stringify(niRow));
    const BS = XLSX.utils.sheet_to_json(wb.Sheets['By state'], { header: 1 }); const kaRow = BS.findIndex((row) => row[0] === 'Karnataka');
    check('18 Excel By state: Karnataka row with its numbers linked to the lists, and a Total row', kaRow > 0 && BS[kaRow][2] === 1 && wb.Sheets['By state'][`C${kaRow + 1}`].l.Target === "#'Conversions'!A1" && BS[BS.length - 1][0] === 'Total' && BS[BS.length - 1][2] === 1, JSON.stringify(BS[kaRow]));
    const se2 = await call('/api/reports/sales-sheet.xlsx', KA, true);
    check('19 Excel download refused to a Sales Engineer (403)', se2.status === 403);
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
