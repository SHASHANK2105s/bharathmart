'use strict';

/**
 * Super-Admin-editable quotation follow-up rules (19 Nov 2026), isolated DB / server:
 *   1. Defaults equal the old fixed values (call-back 11:00 next day; before expiry 7/3/1; after 1/3/7; escalate at 7).
 *   2. Only the Super Admin may change them (Sales Engineer 403); bad values are refused.
 *   3. The call-back after sending uses the rule; a requested time still wins; a same-day time already passed moves on.
 *   4. The reminder sweep uses the new "before expiry" day (a quotation 10 days from expiry gets a d10 reminder).
 *   5. The change is in the audit log.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-followup-rules', isolate: true });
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
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const ADMIN = users.admin; const RAJESH = users.rajesh;
const IST = 5.5 * 3600 * 1000;
const istParts = (t) => { const d = new Date(t + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes() }; };
const istAt = (y, m, d, hh, mm) => Date.UTC(y, m, d, hh, mm) - IST;
const dayDiff = (a, b) => { const A = istParts(a); const B = istParts(b); return Math.round((Date.UTC(A.y, A.m, A.d) - Date.UTC(B.y, B.m, B.d)) / 86400000); };
const good = { callback_after_days: 2, callback_time: '15:30', pre_expiry_days: [10, 2], expired_days: [2, 5], no_reply_escalation_days: 4 };

(async () => {
  try {
    server = await tb.startTestServer();
    const { quotationFollowUpAt } = require('../routes/quotations');

    let r = await call('GET', '/api/settings/quotation-followup', null, RAJESH);
    const d = r.body && r.body.rules;
    check('1 defaults are the old fixed values', r.status === 200 && r.body.configured === false && d.callback_after_days === 1 && d.callback_time === '11:00'
      && d.pre_expiry_days.join() === '7,3,1' && d.expired_days.join() === '1,3,7' && d.no_reply_escalation_days === 7, JSON.stringify(d));

    // With the defaults, the call-back is 11:00 IST the next day, as before.
    const morning = istAt(2026, 10, 19, 9, 30); // 09:30 IST
    let t = istParts(quotationFollowUpAt(null, morning));
    check('2 default call-back: 11:00 the next day (unchanged behaviour)', dayDiff(quotationFollowUpAt(null, morning), morning) === 1 && t.hh === 11 && t.mm === 0, JSON.stringify(t));

    r = await call('PUT', '/api/settings/quotation-followup', good, RAJESH);
    check('3 a Sales Engineer cannot change the rules (403)', r.status === 403, `status=${r.status}`);
    const bad = [
      [{ callback_after_days: 15 }, /0 to 14/], [{ callback_time: '7:00' }, /HH:MM/], [{ callback_time: '22:00' }, /working hours/],
      [{ pre_expiry_days: [] }, /1 to 5/], [{ pre_expiry_days: [3, 3] }, /twice/], [{ expired_days: [0] }, /1 to 60/],
      [{ expired_days: [1, 2, 3, 4, 5, 6] }, /1 to 5/], [{ no_reply_escalation_days: 0 }, /1 to 60/],
    ];
    const refused = [];
    for (const [mod, re] of bad) { const x = await call('PUT', '/api/settings/quotation-followup', { ...good, ...mod }, ADMIN); refused.push(x.status === 400 && re.test(x.body.error) ? 'ok' : `${JSON.stringify(mod)}=>${x.status} ${x.body && x.body.error}`); }
    check('4 bad values are refused with a clear message (8 cases)', refused.every((x) => x === 'ok'), refused.filter((x) => x !== 'ok').join(' | '));

    r = await call('PUT', '/api/settings/quotation-followup', good, ADMIN);
    check('5 Super Admin saves new rules', r.status === 200 && r.body.configured === true && r.body.rules.callback_time === '15:30' && r.body.rules.pre_expiry_days.join() === '10,2'
      && r.body.rules.expired_days.join() === '2,5' && r.body.rules.no_reply_escalation_days === 4, JSON.stringify(r.body && r.body.rules));

    t = istParts(quotationFollowUpAt(null, morning));
    check('6 call-back now follows the rule: 15:30, two days later', dayDiff(quotationFollowUpAt(null, morning), morning) === 2 && t.hh === 15 && t.mm === 30, JSON.stringify(t));
    const asked = morning + 5 * 3600 * 1000;
    check('7 a call-back time the salesman picked still wins', quotationFollowUpAt(asked, morning) === asked);

    await call('PUT', '/api/settings/quotation-followup', { ...good, callback_after_days: 0, callback_time: '11:00' }, ADMIN);
    const afternoon = istAt(2026, 10, 19, 15, 30); // 15:30 IST, after 11:00
    const sameDay = quotationFollowUpAt(null, afternoon); t = istParts(sameDay);
    check('8 a same-day 11:00 call-back already passed moves to 11:00 the next day', dayDiff(sameDay, afternoon) === 1 && t.hh === 11, JSON.stringify(t));
    check('9 a same-day 11:00 call-back still ahead stays today', dayDiff(quotationFollowUpAt(null, morning), morning) === 0);
    await call('PUT', '/api/settings/quotation-followup', good, ADMIN);

    // Reminder sweep: a sent quotation expiring in 10 days gets the new "10 days before" reminder (the old schedule had no d10).
    const now = Date.now();
    const valid = new Date(now + 9.5 * 86400000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO leads (id, name, company, phone, state, branch, status, owner_id, created_at, assigned_at)
      VALUES ('ENQ-QF-1', 'Quote Customer', 'Quote Co', '9876505678', 'Karnataka', 'Karnataka', 'quoted', ?, ?, ?)`).run(RAJESH, now - 86400000, now - 86400000);
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, valid_till, status, created_by, created_at, updated_at)
      VALUES ('QT-QF-1', 'ENQ-QF-1', 'Pouch machine', '250000', ?, 'sent', ?, ?, ?)`).run(valid, RAJESH, now - 3600000, now - 3600000);
    require('../routes/notifications').runReminderSweep();
    const rows = db.prepare("SELECT type, day_offset, user_id FROM notifications WHERE entity_id = 'QT-QF-1'").all();
    check('10 the reminder sweep uses the new "before expiry" days (d10 reminder to the salesman)', rows.some((x) => x.type === 'quotation_pre_expiry' && x.day_offset === 10 && Number(x.user_id) === Number(RAJESH))
      && !rows.some((x) => x.type === 'quotation_pre_expiry' && x.day_offset === 7), JSON.stringify(rows));

    const auditRow = db.prepare("SELECT * FROM audit_logs WHERE entity_id = 'quotation_followup_rules' ORDER BY id DESC LIMIT 1").get();
    check('11 the change is in the audit log with who made it', auditRow && Number(auditRow.actor_id) === Number(ADMIN));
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
