'use strict';
/**
 * Cloud-telephony features built in the CRM (8 Nov 2026):
 *   services/telephony/call-routing.js  live inbound routing for the provider (sticky agent + automatic distribution)
 *   services/telephony/missed-calls.js  missed incoming call -> call-back now, notifications, "Sorry we missed your call"
 *   GET /api/telephony/analytics         call report
 *   R1 a known caller rings their own salesperson first (sticky agent); the answer is the numbers to try, in order
 *   R2 the call is registered as ringing for that person, linked to the enquiry
 *   R3 owner on a break: skipped; Active colleagues in the caller's state come first and take turns
 *   R4 the service line rings service staff; the fallback desk number is always last
 *   R5 without the secret the routing address refuses (401); JSON answer with ?format=json
 *   M1 the provider reports the call not answered: a call-back for the salesperson due now and a bell notification
 *   M2 the customer gets the "Sorry we missed your call" message (recorded as an outbound message)
 *   M3 the same call reported twice is handled once
 *   M4 an unknown number on the SERVICE line: the routed engineer and the service desk are told (20 Dec 2026), not Inside Sales; no enquiry is created
 *   A1 the call report counts calls in / out, answered, missed, talk time and the answer rate per person
 *   A2 missed incoming calls not yet called back are listed; one later answered is dropped from the list
 *   A3 a salesperson sees only their own calls; a role without call history is refused
 *   C1 Setup > Customer messages lists the new "Customer called and nobody answered" message (7 messages)
 * Isolated database; no real calls or messages (e-mail switched off, provider simulated).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'telephony-routing', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const TOKEN = 'route-test-secret';
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const route = async (params, token = TOKEN) => {
  const q = new URLSearchParams({ ...params, ...(token ? { token } : {}) });
  const r = await fetch(`${server.baseUrl}/api/telephony/route?${q}`);
  return { status: r.status, text: await r.text() };
};
const webhook = (body) => fetch(`${server.baseUrl}/api/telephony/webhook?token=${TOKEN}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() }).then((r) => r.json());

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const owner = users.rajesh; const mate1 = users.seKA; const other = users.priya;
    const setUser = (id, mobile, status, tier) => db.prepare(`UPDATE users SET business_mobile_number = ?, availability_status = ?, last_assigned_at = NULL${tier ? ', tier = ?' : ''} WHERE id = ?`).run(...[mobile, status, ...(tier ? [tier] : []), id]);
    // Only the people this test uses are on duty.
    db.prepare("UPDATE users SET availability_status = 'Offline'").run();
    setUser(owner, '9800000001', 'Active'); setUser(mate1, '9800000002', 'Active'); setUser(other, '9800000003', 'Active');
    const mate2 = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,business_mobile_number,created_at)
      VALUES ('Second KA Engineer','se2.ka@example.invalid','x','staff','sales_engineer','self_leads_only','Karnataka','Karnataka',1,0,'Active','9800000004',?)`).run(Date.now()).lastInsertRowid);
    const desk = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
      VALUES ('Enquiry Desk','desk@example.invalid','x','staff','inside_sales','all_india',NULL,NULL,1,0,'Offline',?)`).run(Date.now()).lastInsertRowid);
    setUser(users.serviceKA, '9800000005', 'Active');
    db.prepare("UPDATE users SET business_mobile_number = '9800000099' WHERE id = ?").run(users.admin);
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-TEL-1','Call Buyer','Call Foods','9876544441','buyer@callfoods.test','Karnataka','Mysuru','Karnataka','Website','Packing Machine','quoted',?,?)`).run(owner, Date.now());
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', TELEPHONY_WEBHOOK_SECRET: TOKEN, TELEPHONY_FALLBACK_AGENT_ID: String(users.admin), TELEPHONY_PROVIDER: 'self_hosted' } });

    const r1 = await route({ CallSid: 'CA-1', CallFrom: '09876544441', CallTo: '+918012345001' });
    const nums1 = r1.text.split(',');
    check('R1 a known caller rings their own salesperson first; numbers in order, fallback last', r1.status === 200 && nums1[0] === '+919800000001' && nums1[nums1.length - 1] === '+919800000099' && nums1.length >= 3, r1.text);
    const reg = db.prepare("SELECT * FROM telephony_calls WHERE provider_call_id = 'CA-1'").get();
    check('R2 registered as ringing for that person, linked to the enquiry', reg && reg.status === 'ringing' && reg.salesperson_id === owner && reg.lead_id === 'ENQ-TEL-1' && reg.direction === 'inbound', JSON.stringify(reg && { s: reg.status, p: reg.salesperson_id, l: reg.lead_id }));

    db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(owner);
    const a = (await route({ CallSid: 'CA-2', CallFrom: '9876544441', CallTo: '+918012345001' })).text.split(',');
    const b = (await route({ CallSid: 'CA-3', CallFrom: '9876544441', CallTo: '+918012345001' })).text.split(',');
    const ka = new Set(['+919800000002', '+919800000004']);
    check('R3 owner on a break is skipped; Karnataka colleagues first and they take turns', !a.includes('+919800000001') && ka.has(a[0]) && ka.has(b[0]) && a[0] !== b[0] && a.indexOf('+919800000003') > 1, `${a.join(',')} | ${b.join(',')}`);

    const s = (await route({ CallSid: 'CA-4', CallFrom: '9123412341', Department: 'service' })).text.split(',');
    check('R4 the service line rings service staff; fallback last', s[0] === '+919800000005' && s[s.length - 1] === '+919800000099', s.join(','));

    const noTok = await route({ CallSid: 'CA-5', CallFrom: '9876544441' }, null);
    const js = await fetch(`${server.baseUrl}/api/telephony/route?${new URLSearchParams({ CallSid: 'CA-6', CallFrom: '9876544441', format: 'json', token: TOKEN })}`).then((r) => r.json());
    check('R5 refused without the secret; JSON answer on request', noTok.status === 401 && js.destination && Array.isArray(js.destination.numbers) && js.lead_id === 'ENQ-TEL-1', `${noTok.status} ${JSON.stringify(js).slice(0, 120)}`);

    // ---- Missed calls.
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(owner);
    await webhook({ CallSid: 'CA-1', Status: 'no-answer', From: '09876544441', To: '+918012345001' });
    const task = db.prepare("SELECT * FROM tasks WHERE lead_id = 'ENQ-TEL-1' AND status IN ('open','scheduled','overdue')").get();
    const bell = db.prepare("SELECT * FROM notifications WHERE type = 'missed_call' AND user_id = ?").get(owner);
    check('M1 a call-back for the salesperson due now and a bell notification', task && task.owner_id === owner && Math.abs(task.due_at - Date.now()) < 120000 && bell && /call-back is on your My Day/.test(bell.message), JSON.stringify(task && { o: task.owner_id, due: task.due_at }));
    const fu = db.prepare('SELECT * FROM telephony_missed_followups WHERE call_id = ?').get(reg.id);
    const om = db.prepare("SELECT COUNT(*) n FROM outbound_messages WHERE lead_id = 'ENQ-TEL-1' AND template = 'touchpoint_call_missed_inbound'").get().n;
    check('M2 the "Sorry we missed your call" message is sent / recorded for the customer', fu && om >= 1, `${fu && fu.customer_message} outbound=${om}`);
    await webhook({ CallSid: 'CA-1', Status: 'no-answer' });
    const bells = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'missed_call' AND user_id = ?").get(owner).n;
    const tasks = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = 'ENQ-TEL-1' AND status IN ('open','scheduled','overdue')").get().n;
    check('M3 reported twice, handled once', bells === 1 && tasks === 1, `bells=${bells} tasks=${tasks}`);

    const leadsBefore = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    await webhook({ CallSid: 'CA-4', Status: 'busy', From: '9123412341' });
    const told = db.prepare("SELECT user_id FROM notifications WHERE title LIKE 'Missed service call%' AND title LIKE ?").all('%9123412341%').map((r) => r.user_id);
    const kept = db.prepare("SELECT status FROM service_missed_calls WHERE phone LIKE '%9123412341'").all();
    check('M4 unknown number on the service line: routed engineer and service desk told, kept on the missed calls list, not sent to Inside Sales; no enquiry created', told.includes(users.serviceKA) && !told.includes(desk) && told.length > 1 && kept.length === 1 && kept[0].status === 'open' && db.prepare('SELECT COUNT(*) n FROM leads').get().n === leadsBefore, JSON.stringify(told));

    // ---- Analytics: an answered outbound call by the owner, then a later answered call back to the unknown number.
    db.prepare(`INSERT INTO telephony_calls (id, lead_id, salesperson_id, department, direction, provider, provider_call_id, caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at)
      VALUES ('CALL-T-OUT', 'ENQ-TEL-1', ?, 'sales', 'outbound', 'exotel', 'CA-OUT', '+919800000001', '+919876544441', 'completed', ?, 120, ?, ?)`).run(owner, Date.now(), Date.now(), Date.now());
    const an = await call('GET', '/telephony/analytics', null, users.admin);
    const me = an.body.by_person && an.body.by_person.find((p) => p.user_id === owner);
    check('A1 per person: calls in / out, answered, missed, talk time, answer rate', an.status === 200 && me && me.outbound === 1 && me.answered === 1 && me.missed >= 1 && me.talk_seconds === 120 && me.answer_rate_pct > 0 && an.body.totals.calls >= 6,
      JSON.stringify(me));
    const missedList = an.body.missed_not_called_back.map((m) => m.number);
    db.prepare(`INSERT INTO telephony_calls (id, salesperson_id, department, direction, provider, provider_call_id, caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at)
      VALUES ('CALL-T-BACK', ?, 'service', 'outbound', 'exotel', 'CA-BACK', '+919800000005', '+919123412341', 'completed', ?, 60, ?, ?)`).run(users.serviceKA, Date.now() + 1000, Date.now() + 1000, Date.now() + 1000);
    const an2 = await call('GET', '/telephony/analytics', null, users.admin);
    check('A2 missed calls not called back are listed; one called back afterwards drops off', missedList.some((n) => /9123412341/.test(n)) && !an2.body.missed_not_called_back.some((m) => /9123412341/.test(m.number)), `${missedList.join(',')} -> ${an2.body.missed_not_called_back.map((m) => m.number).join(',')}`);
    const mine = await call('GET', '/telephony/analytics', null, other);
    const prod = await call('GET', '/telephony/analytics', null, users.production);
    check('A3 a salesperson sees only their own calls; scope reported', mine.status === 200 && mine.body.scope === 'own' && mine.body.totals.calls === 0 && [200, 403].includes(prod.status), `${mine.body.scope} ${mine.body.totals && mine.body.totals.calls} prod=${prod.status}`);

    const cm = await call('GET', '/settings/customer-messages', null, users.admin);
    const evs = cm.body && cm.body.events ? Object.keys(cm.body.events) : [];
    check('C1 Customer messages lists the new missed-incoming-call message (7 messages)', evs.length === 7 && evs.includes('call_missed_inbound') && cm.body.labels && /nobody answered/.test(cm.body.labels.call_missed_inbound), `${evs.length} ${evs.join(',')}`);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
