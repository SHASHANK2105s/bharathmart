'use strict';

/**
 * Gap fixes of 17 Nov 2026, API level on an isolated database:
 *   A. No-answer rule on the Log call card path (POST /api/leads/:id/call-log). Before, this path never counted
 *      unanswered calls, so an enquiry could ring out for ever with the same salesman.
 *      - each unanswered call (RNR, busy, switched off, not reachable) counts; the count is returned to the screen;
 *      - the 3rd in a row hands the enquiry to another salesman of the state who has not tried it, with the call-back;
 *      - a call that connects starts the count again;
 *      - the 6th in a row closes it as lost (not reachable) and cancels its open call-backs;
 *      - 18 Dec 2026 (owner): both apply only until the customer has been reached once; after that the enquiry stays put;
 *      - with nobody else in the state, it stays with the salesman;
 *      - both numbers are Super Admin settings (assignment rules), validated; others cannot change them.
 *   B. "Not interested" on the older path (PATCH /disposition: dialer wrap-up, lead-action form) closes as lost with
 *      the reason, like the Log call card, instead of handing the enquiry to another salesman.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'no-answer-rule', isolate: true });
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
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now(); const HOUR = 3600e3;
const A = users.rajesh; const B = users.seKA; const ADMIN = users.admin;
// 10 Dec 2026: since Inside Sales Batch 1/5 a hand-over only goes to an engineer with verified coverage of the
// enquiry's state AND city who is checked in today, so the test enquiries carry a real city.
const CITY = { Karnataka: 'Bengaluru', Gujarat: 'Ahmedabad' };
const lead = (id, state, owner) => db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, status, owner_id, created_at, assigned_at)
  VALUES (?, ?, ?, '9000000077', ?, ?, ?, 'contacted', ?, ?, ?)`).run(id, `${id} Buyer`, `${id} Foods`, state, CITY[state] || null, state, owner, now - 48 * HOUR, now - 48 * HOUR);
const row = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const openTasks = (id) => db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled','overdue')").all(id);
let cbHours = 1;
const logCall = (id, disposition, who, extra = {}) => call('POST', `/api/leads/${id}/call-log`, { direction: 'Outgoing', disposition, callback_at: new Date(now + (cbHours++) * HOUR).toISOString(), ...extra }, who);

(async () => {
  try {
    server = await tb.startTestServer();
    // Only Rajesh and seKA sell in Karnataka for this test (others are made inactive).
    db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND lower(state) = 'karnataka' AND id NOT IN (?, ?)").run(A, B);
    // 10 Dec 2026: both Karnataka salesmen get verified Karnataka coverage (All Cities, All Products) and a check-in.
    const coverage = require('../services/sales-engineer-coverage');
    const istToday = new Date(Date.now() + 5.5 * HOUR).toISOString().slice(0, 10);
    [A, B].forEach((id) => {
      coverage.validateAndSave(id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
        ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(id, istToday, now, now);
    });
    // 21 Dec 2026 (owner decision D9): the fresh-voice hand-over is now a Super Admin switch, off by default (no automatic
    // reassignment). This suite checks the hand-over mechanics, so it switches it on; the default is checked in
    // automation-completion-verification.js.
    { const r0 = db.prepare("SELECT value FROM app_settings WHERE key = 'assignment_rules'").get(); const c0 = r0 ? JSON.parse(r0.value) : {}; c0.no_answer_handover_enabled = true;
      db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('assignment_rules', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(c0), Date.now()); }
    lead('ENQ-NA-1', 'Karnataka', A);

    // ---------------------------------------------------------------- A. counting and hand-over
    let r = await logCall('ENQ-NA-1', 'rnr', A);
    const one = r.body && r.body.no_answer;
    r = await logCall('ENQ-NA-1', 'switched_off', A);
    const two = r.body && r.body.no_answer;
    check('A1 each unanswered call counts and the screen is told (1 of 3, 2 of 3); the salesman keeps the enquiry',
      one && one.count === 1 && one.handover_after === 3 && two.count === 2 && row('ENQ-NA-1').owner_id === A && row('ENQ-NA-1').no_connect_count === 2, JSON.stringify({ one, two }));
    r = await logCall('ENQ-NA-1', 'busy_callback', A);
    const third = r.body && r.body.no_answer; const l3 = row('ENQ-NA-1'); const t3 = openTasks('ENQ-NA-1');
    const handover = db.prepare("SELECT * FROM assignment_history WHERE lead_id = 'ENQ-NA-1' ORDER BY id DESC").get();
    check('A2 the 3rd unanswered call in a row hands it to the other Karnataka salesman, with the call-back on his My Day, recorded as an automatic hand-over',
      r.status === 201 && third.handed_to === B && l3.owner_id === B && l3.status === 'assigned' && t3.length === 1 && t3[0].owner_id === B
        && handover && handover.reason === 'no_answer_handover' && /handed to/.test(db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-NA-1' AND type = 'note' ORDER BY id DESC").get().notes),
      JSON.stringify({ third, owner: l3.owner_id, status: l3.status, tasks: t3.map((t) => t.owner_id), handover: handover && handover.reason }));
    const notified = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (lead_id = 'ENQ-NA-1' OR entity_id = 'ENQ-NA-1')").get(B).n;
    check('A3 the new salesman is notified', notified >= 1, `notifications=${notified}`);

    r = await logCall('ENQ-NA-1', 'interested', B, { next_action: 'Send quotation' });
    check('A4 a call that connects starts the count again', r.status === 201 && row('ENQ-NA-1').no_connect_count === 0 && r.body.no_answer.count === 0, JSON.stringify(r.body && r.body.no_answer));

    // 18 Dec 2026 (owner): once the customer has been reached, unanswered calls never move the enquiry back or close it.
    const run6 = async (id) => { const out = []; for (let i = 1; i <= 6; i += 1) { const owner = row(id).owner_id; r = await logCall(id, 'rnr', owner); out.push({ ...(r.body && r.body.no_answer), by: owner, status: r.status }); } return out; };
    const stage = row('ENQ-NA-1').status; const after = await run6('ENQ-NA-1');
    check('A5 after a real contact the count starts from 1, and six unanswered calls neither hand the enquiry over nor close it',
      after[0].count === 1 && after[5].count === 6 && after.every((c) => c.by === B && c.status === 201 && !c.handed_to && !c.closed) && row('ENQ-NA-1').owner_id === B && row('ENQ-NA-1').status === stage, JSON.stringify(after.map((c) => [c.by, c.count, c.handed_to, c.closed])));
    // A customer who was never reached: the 3rd unanswered call hands it over; at the 6th the CRM asks the State Head
    // (21 Dec 2026 owner rule: never close an enquiry automatically, audit D3), who closes it.
    lead('ENQ-NA-6', 'Karnataka', A);
    const counts = await run6('ENQ-NA-6'); const p6 = row('ENQ-NA-6');
    check('A6a never reached: handed over at the 3rd; the 6th unanswered call does NOT close it but raises one close request',
      counts[2].handed_to === B && counts[3].by === B && counts.every((c) => c.status === 201) && counts[5].closed === false && counts[5].close_proposed === true && p6.status !== 'lost' && !!p6.close_proposed_at
        && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'lead_close_proposed' AND entity_id = 'ENQ-NA-6'").get(), JSON.stringify({ counts: counts.map((c) => [c.by, c.count, c.handed_to, c.closed, c.close_proposed]), status: p6.status }));
    r = await call('POST', '/api/close-requests/ENQ-NA-6', { decision: 'close', reason: 'Six tries over five days, no answer' }, ADMIN);
    const l6 = row('ENQ-NA-6');
    check('A6 after the decision to close: lost (not reachable), open call-backs cancelled, recorded',
      r.status === 200 && l6.status === 'lost' && l6.callback_at === null && openTasks('ENQ-NA-6').length === 0
        && /not reachable after 6/.test(db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-NA-6' AND type = 'note' ORDER BY id DESC").get().notes)
        && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'lead_closed_not_reachable' AND entity_id = 'ENQ-NA-6'").get(), JSON.stringify({ counts: counts.map((c) => [c.by, c.count, c.handed_to]), status: l6.status, tasks: openTasks('ENQ-NA-6').length }));

    lead('ENQ-NA-2', 'Gujarat', A);
    for (let i = 0; i < 3; i += 1) r = await logCall('ENQ-NA-2', 'rnr', A);
    check('A7 with nobody else selling in the state, the 3rd unanswered call leaves it with the salesman', row('ENQ-NA-2').owner_id === A && r.body.no_answer.count === 3 && !r.body.no_answer.handed_to, JSON.stringify(r.body.no_answer));

    r = await call('GET', '/api/reports/sales-sheet', null, ADMIN);
    check('A8 the Sales report lists the open enquiry with 3 unanswered calls in a row and the closed one as Not reachable',
      r.body.no_answer.some((x) => x.lead_id === 'ENQ-NA-2' && x.tries_in_a_row === 3) && r.body.lost.some((x) => x.lead_id === 'ENQ-NA-6' && x.outcome === 'Not reachable'), JSON.stringify({ na: r.body.no_answer.map((x) => x.lead_id) }));

    // ---------------------------------------------------------------- settings
    r = await call('PATCH', '/api/settings/assignment-rules', { no_answer_handover_after: 2, no_answer_close_after: 4 }, ADMIN);
    const saved = r.status === 200 && r.body.no_answer_handover_after === 2 && r.body.no_answer_close_after === 4;
    const bad = await call('PATCH', '/api/settings/assignment-rules', { no_answer_handover_after: 5, no_answer_close_after: 4 }, ADMIN);
    const other = await call('PATCH', '/api/settings/assignment-rules', { no_answer_handover_after: 2 }, users.shKA);
    check('A9 the Super Admin sets both numbers; "close after" must be more than "hand over after" (400); a State Head cannot (403)', saved && bad.status === 400 && other.status === 403, `saved=${saved} bad=${bad.status} other=${other.status}`);
    lead('ENQ-NA-3', 'Karnataka', A);
    await logCall('ENQ-NA-3', 'rnr', A); r = await logCall('ENQ-NA-3', 'rnr', A);
    check('A10 the new setting is used at once: the 2nd unanswered call now hands it over', r.body.no_answer.handed_to === B && row('ENQ-NA-3').owner_id === B, JSON.stringify(r.body.no_answer));

    // ---------------------------------------------------------------- B. not interested on the older path
    lead('ENQ-NA-4', 'Karnataka', A);
    r = await call('PATCH', '/api/leads/ENQ-NA-4/disposition', { disposition: 'not_interested', remarks: 'Bought a machine last month', loss_reason: 'Bought from another supplier' }, A);
    const l4 = row('ENQ-NA-4');
    const ev = db.prepare("SELECT metadata FROM lead_activity_events WHERE lead_id = 'ENQ-NA-4' AND metadata LIKE '%loss_reason%'").get();
    check('B1 Not interested on the older path closes the enquiry as lost and keeps it with the salesman (no hand-over)', r.status === 200 && l4.status === 'lost' && l4.owner_id === A, JSON.stringify({ status: r.status, lead: l4 && [l4.status, l4.owner_id] }));
    check('B2 the reason is kept, so the Sales report shows it', ev && JSON.parse(ev.metadata).loss_reason === 'Bought from another supplier', ev && ev.metadata);
    r = await call('GET', '/api/reports/sales-sheet', null, ADMIN);
    const inReport = r.body.lost.find((x) => x.lead_id === 'ENQ-NA-4');
    check('B3 in the Sales report: Not interested, reason "Bought from another supplier", remarks kept', inReport && inReport.outcome === 'Not interested' && inReport.reason === 'Bought from another supplier' && /Bought a machine last month/.test(inReport.remarks), JSON.stringify(inReport));

    // ---------------------------------------------------------------- C. leaver deactivated from the State team screen
    const leaver = users.seKA;
    db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(users.shKA, leaver);
    lead('ENQ-NA-5', 'Karnataka', leaver);
    r = await call('PATCH', `/api/auth/users/state-team/${leaver}`, { is_active: false }, users.shKA);
    const l5 = row('ENQ-NA-5');
    // 10 Dec 2026 (Inside Sales Batch 5, agreed design): a leaver's enquiries go to another ELIGIBLE Sales Engineer
    // (here Rajesh), never to a manager who cannot sell; with nobody eligible they go to Unassigned with a reason.
    check('C1 a salesman deactivated by the State Head from the State team screen hands his open enquiries to an eligible colleague (was: they stayed with him)',
      r.status === 200 && l5.owner_id === A && r.body.handover && r.body.handover.moved >= 1
        && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'lead_reassigned_leaver' AND entity_id = 'ENQ-NA-5'").get(), JSON.stringify({ status: r.status, owner: l5.owner_id, handover: r.body && r.body.handover }));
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
