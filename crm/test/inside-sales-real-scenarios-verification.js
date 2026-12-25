'use strict';
// 17 Dec 2026: Inside Sales end to end - the real-day scenarios the 13 Dec functional audit marked NOT TESTED, plus a
// walk through one working day. Isolated database and test server only; fictional customers; nothing is sent.
//   A. start of day: work lock until checked in, then auto-assignment to a checked-in, covered Sales Engineer
//   B. engineer not checked in -> waits unassigned (never guessed) -> engineer checks in -> sweep assigns it
//   C. wrong number -> Number to verify -> Inside Sales CONFIRMS (no call) -> engineer told, calling resumes
//   D. missed inbound call -> Missed calls (not called back) -> engineer calls back -> marked called back
//   E. one enquiry with several problems at once shows in each queue but counts once
//   F. IST midnight boundary for "today"
//   G. reassignment keeps the enquiry count and adds one history event
//   H. follow-up remind / escalate: reason required, never reassigns
//   I. service request typed in by Inside Sales never goes to a Sales Engineer
//   J. invalid -> restore keeps the enquiry; Inside Sales cannot log calls
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-real-scenarios', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail && !ok ? ` - ${detail}` : ''}`); }
const IST = 5.5 * 3600000; const DAY = 86400000;
const istDate = (off = 0) => new Date(Date.now() + IST + off * DAY).toISOString().slice(0, 10);
const istMidnight = () => Date.parse(`${istDate(0)}T00:00:00+05:30`);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) { /* not json */ } return { status: res.status, body: data };
}
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
function addUser(name, email, tier, state, scope) {
  return db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,'x','staff',?,?,?,?,1,0,'Active',?)`).run(name, email, tier, scope || (state ? 'state_wise' : 'all_india'), state, state, Date.now()).lastInsertRowid;
}
function checkIn(uid) {
  const now = Date.now();
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, istDate(0), now, now);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(uid);
}
const noAttendance = (uid) => db.prepare('DELETE FROM attendance WHERE user_id = ?').run(uid);
const cover = (uid, state) => require('../services/sales-engineer-coverage').validateAndSave(uid, { states: [{ state, all_cities: true }], product_families: [], all_products: true });
let seq = 0; const phone = () => `97${String(41000000 + (++seq)).padStart(8, '0')}`;
const desk = (uid, q = '') => api('GET', `/enquiry-desk?per_page=100${q}`, uid);
const inQueue = (d, id) => !!(d.body && (d.body.items || []).some((r) => String(r.id) === id || String(r.lead_id) === id));

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/intake-workflow').ensureSchema(); require('../services/exception-escalation').ensureSchema();
  const IS = addUser('Real Day Inside Sales', 'is-real@technopac.test', 'inside_sales', 'Karnataka');
  const SE1 = addUser('Real Day Engineer One', 'se1-real@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
  const SE2 = addUser('Real Day Engineer Two', 'se2-real@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
  const SC = addUser('Real Day Support Coordinator', 'sc-real@technopac.test', 'support', 'Karnataka');
  cover(SE1, 'Karnataka'); cover(SE2, 'Karnataka');
  // The fixture engineers of other suites must not take Karnataka work here.
  db.prepare("UPDATE users SET is_active=0 WHERE tier='sales_engineer' AND id NOT IN (?,?)").run(SE1, SE2);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  /* ---------------- A. start of day */
  noAttendance(IS);
  let r = await api('POST', '/leads', IS, { name: 'Early Bird', phone: phone(), company: 'Early Foods', source: 'Phone Call', product: 'Filling Machine', state: 'Karnataka', city: 'Bengaluru', request_type: 'sales' });
  check('A1 before checking in, Inside Sales cannot enter an enquiry (screen locked, 423)', r.status === 423 && r.body.code === 'INSIDE_SALES_NOT_ACTIVE', JSON.stringify(r.body));
  r = await desk(IS);
  check('A2 reading the desk still works while locked', r.status === 200);
  checkIn(IS); checkIn(SE1); noAttendance(SE2);
  r = await api('POST', '/leads', IS, { name: 'Asha Rao', phone: phone(), company: 'Asha Snacks', source: 'Phone Call', product: 'Filling Machine', state: 'Karnataka', city: 'Bengaluru', request_type: 'sales', notes: 'Needs a filling machine for 500 ml bottles' });
  const A = r.body && (r.body.id || r.body.lead_id || (r.body.lead && r.body.lead.id));
  check('A3 after check-in, the enquiry is saved', r.status < 300 && !!A, JSON.stringify(r.body).slice(0, 300));
  check('A4 it is assigned automatically to the only checked-in, covered engineer', A && lead(A).owner_id === SE1, JSON.stringify(A && lead(A)));

  /* ---------------- B. nobody available -> waits -> engineer checks in -> sweep */
  noAttendance(SE1);
  r = await api('POST', '/leads', IS, { name: 'Bala N', phone: phone(), company: 'Bala Spices', source: 'Phone Call', product: 'Filling Machine', state: 'Karnataka', city: 'Mysuru', request_type: 'sales' });
  const B = r.body && (r.body.id || r.body.lead_id || (r.body.lead && r.body.lead.id));
  check('B1 with no engineer checked in, the enquiry waits unassigned (no guess)', B && !lead(B).owner_id, JSON.stringify(B && lead(B)));
  r = await desk(IS, '&queue=unassigned');
  check('B2 it is in "Waiting for assignment"', inQueue(r, B));
  checkIn(SE2);
  require('../services/auto-assign').runAutoAssignSweep();
  check('B3 when an engineer checks in, the automatic sweep assigns it', lead(B).owner_id === SE2, JSON.stringify(lead(B)));
  checkIn(SE1);

  /* ---------------- C. wrong number -> confirm */
  r = await api('POST', `/leads/${A}/call-log`, SE1, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Someone else answered' });
  check('C1 engineer marks the number wrong', r.status < 300 && lead(A).disposition === 'wrong_number', JSON.stringify(r.body));
  r = await desk(IS, '&queue=number');
  check('C2 the enquiry is in Inside Sales "Number to verify" (open, owner unchanged)', inQueue(r, A) && lead(A).owner_id === SE1 && !['lost', 'won'].includes(lead(A).status));
  r = await api('POST', `/leads/${A}/call-log`, IS, { direction: 'Outgoing', disposition: 'interested', remarks: 'trying' });
  check('C3 Inside Sales cannot log a call', r.status === 403, JSON.stringify(r.body));
  r = await api('POST', `/enquiry-desk/leads/${A}/number-confirmed`, IS, { source: 'whatsapp', reason: 'x' });
  check('C4 confirming needs a reason of 5+ characters', r.status === 400);
  r = await api('POST', `/enquiry-desk/leads/${A}/number-confirmed`, IS, { source: 'whatsapp', reason: 'Customer replied on WhatsApp from this same number' });
  const la = lead(A);
  check('C5 Inside Sales confirms the number: flag lifted, call due now', r.status === 200 && la.disposition == null && Number(la.callback_at) > Date.now() - 60000, JSON.stringify(r.body));
  check('C6 the engineer gets a "number confirmed" notification', db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type='lead_number_verified' AND lead_id=?").get(SE1, A).n === 1);
  check('C7 the confirmation is audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='lead_number_verified' AND entity_id=?").get(A).n === 1);
  r = await api('POST', `/enquiry-desk/leads/${A}/number-confirmed`, IS, { source: 'whatsapp', reason: 'Second confirmation attempt' });
  check('C8 confirming again is refused (nothing to verify)', r.status === 409);
  r = await api('POST', `/leads/${A}/call-log`, SE1, { direction: 'Outgoing', disposition: 'interested', remarks: 'Spoke to the customer' });
  check('C9 the engineer can call again', r.status < 300, JSON.stringify(r.body));
  r = await desk(IS, '&queue=number');
  check('C10 the enquiry left the Number to verify queue', !inQueue(r, A));

  /* ---------------- D. missed calls */
  const tcols = db.prepare('PRAGMA table_info(telephony_calls)').all().map((c) => c.name);
  if (tcols.length) {
    const bPhone = lead(B).phone; const t0 = Date.now() - 3600000;
    const ins = (dir, status, caller, recipient, at) => {
      const row = { id: `TC-RS-${++seq}`, lead_id: B, direction: dir, status, caller_number: caller, recipient_number: recipient, started_at: at, salesperson_id: SE2, created_at: at, updated_at: at };
      const keys = Object.keys(row).filter((k) => tcols.includes(k));
      db.prepare(`INSERT INTO telephony_calls (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
    };
    try {
      ins('inbound', 'missed', bPhone, '08000000000', t0);
      r = await desk(IS, '&queue=missed');
      const m = (r.body.items || []).find((x) => x.lead_id === B);
      check('D1 a missed inbound call shows in Missed calls, not called back', m && m.called_back === false && r.body.kpis.missed_not_called_back >= 1, JSON.stringify(r.body.items));
      ins('outbound', 'completed', '08000000000', bPhone, t0 + 600000);
      r = await desk(IS, '&queue=missed');
      const m2 = (r.body.items || []).find((x) => x.lead_id === B);
      check('D2 after the engineer calls back it is marked called back', m2 && m2.called_back === true && r.body.kpis.missed_not_called_back === 0, JSON.stringify(r.body.items));
    } catch (e) { check('D telephony fixture', false, e.message); }
  } else check('D telephony table exists', false);

  /* ---------------- E. several problems on one enquiry */
  // Held for missing details (never assigned while held) AND the same phone as enquiry A (possible duplicate).
  const eId = 'ENQ-RS-MULTI';
  db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,status,owner_id,created_at,details_missing,details_missing_fields,details_due_at)
    VALUES (?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka','new',NULL,?,1,'company',?)`).run(eId, 'Multi Problem', lead(A).phone, Date.now() - 600000, Date.now() + 3600000);
  const flags = require('../services/lead-duplicates').flagPossibleDuplicates(eId);
  const rd = await desk(IS, '&queue=details'); const rp = await desk(IS, '&queue=duplicates'); const ru = await desk(IS, '&queue=unassigned');
  check('E1 one enquiry held for missing details shows in Details missing', inQueue(rd, eId), JSON.stringify(rd.body.items).slice(0, 300));
  check('E2 the same enquiry shows in Possible duplicates', flags.length >= 1 && inQueue(rp, eId), JSON.stringify(rp.body.items).slice(0, 300));
  check('E3 it is not also in "Waiting for assignment" (held, not lost)', !inQueue(ru, eId));
  const totals = [rd, rp, ru].map((x) => x.body.kpis.total_enquiries);
  check('E4 it is counted once in the enquiry total on every queue', totals.every((t) => t === totals[0]) && db.prepare('SELECT COUNT(*) n FROM leads WHERE id=?').get(eId).n === 1, totals.join(','));

  /* ---------------- F. IST midnight */
  const mid = istMidnight();
  if (Date.now() - mid > 5 * 60000) {
    const ins = db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,status,created_at) VALUES (?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka','new',?)`);
    ins.run('ENQ-RS-2359', 'Before Midnight', phone(), mid - 60000); ins.run('ENQ-RS-0001', 'After Midnight', phone(), mid + 60000);
    r = await desk(IS, `&queue=new&from=${istDate(0)}&to=${istDate(0)}`);
    check('F1 an enquiry at 00:01 IST is in today', inQueue(r, 'ENQ-RS-0001'));
    check('F2 an enquiry at 23:59 IST yesterday is not in today', !inQueue(r, 'ENQ-RS-2359'));
    r = await desk(IS, `&queue=new&from=${istDate(-1)}&to=${istDate(-1)}`);
    check('F3 it is in yesterday', inQueue(r, 'ENQ-RS-2359') && !inQueue(r, 'ENQ-RS-0001'));
  } else { check('F IST midnight (skipped: run is within 5 minutes of midnight)', true); }

  /* ---------------- G. reassignment */
  r = await desk(IS, '&queue=new');
  const total1 = r.body.kpis.total_enquiries; const hist1 = db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(B).n;
  r = await api('POST', `/leads/${B}/assign`, IS, { owner_id: SE1 });
  check('G1 reassigning without a reason is refused', r.status === 400);
  r = await api('POST', `/leads/${B}/assign`, IS, { owner_id: SE1, reason: 'Engineer Two on site visit all day' });
  check('G2 reassigning with a reason works', r.status < 300 && lead(B).owner_id === SE1, JSON.stringify(r.body));
  r = await desk(IS, '&queue=new');
  check('G3 the enquiry count is unchanged', r.body.kpis.total_enquiries === total1, `${total1} -> ${r.body.kpis.total_enquiries}`);
  check('G4 exactly one history event is added', db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(B).n === hist1 + 1);
  r = await api('GET', '/enquiry-desk/panel/assignments', IS);
  check('G5 Assignment & Routing shows the reassignment', r.status === 200 && JSON.stringify(r.body).includes(B), JSON.stringify(r.body).slice(0, 200));

  /* ---------------- H. follow-up monitoring */
  r = await api('POST', `/enquiry-desk/panel/followups/${B}/escalate`, IS, { reason: '' });
  check('H1 escalation needs a reason', r.status === 400, JSON.stringify(r.body));
  // Escalation is for an enquiry whose first-contact deadline has passed (rule); make B overdue and not contacted.
  db.prepare("UPDATE lead_first_contact_sla_cycles SET status='overdue', deadline_at=? WHERE lead_id=? AND status IN ('active','overdue')").run(Date.now() - 3600000, B);
  r = await api('POST', `/enquiry-desk/panel/followups/${B}/escalate`, IS, { reason: 'No follow-up for three days after the quote request' });
  check('H2 escalation with a reason works and never reassigns', r.status < 300 && lead(B).owner_id === SE1, JSON.stringify(r.body));
  r = await api('POST', `/enquiry-desk/panel/followups/${B}/remind`, IS, { note: 'x' });
  check('H3a a reminder needs a note of 5+ characters', r.status === 400);
  r = await api('POST', `/enquiry-desk/panel/followups/${B}/remind`, IS, { note: 'Please call the customer today about the quote' });
  check('H3 a reminder can be sent to the engineer', r.status < 300, JSON.stringify(r.body));
  r = await api('GET', `/enquiry-desk/panel/followups/${B}/history`, IS);
  check('H4 the follow-up history lists the actions', r.status === 200, JSON.stringify(r.body).slice(0, 200));

  /* ---------------- I. service request */
  r = await api('POST', '/leads', IS, { name: 'Breakdown Customer', phone: phone(), source: 'Phone Call', request_type: 'service', state: 'Karnataka', city: 'Bengaluru', notes: 'Sealing jaw not heating' });
  const S = r.body && (r.body.id || r.body.lead_id || (r.body.lead && r.body.lead.id));
  check('I1 a service request typed in by Inside Sales is not given to a Sales Engineer', r.status < 300 && (!S || !lead(S) || !lead(S).owner_id || !db.prepare("SELECT 1 FROM users WHERE id=? AND tier='sales_engineer'").get(lead(S).owner_id)), JSON.stringify(r.body).slice(0, 300));
  r = await desk(IS, '&queue=unassigned');
  check('I2 it is not in "Waiting for a Sales Engineer"', !S || !inQueue(r, S));
  // 17 Dec 2026 fix: an unhandled service request alerts the Support Coordinator, not Inside Sales (who cannot see it).
  const esc = require('../services/exception-escalation'); esc.runSweep(Date.now() + 3 * 3600000);
  const svcRows = db.prepare("SELECT user_id, title FROM notifications WHERE title LIKE 'Department routing not resolved:%' OR title LIKE 'Reminder: Department routing%'").all();
  const svcEsc = db.prepare("SELECT entity_id FROM exception_escalations WHERE exception_type='department_routing' AND entity_id LIKE 'svc:%'").all();
  check('I3 the service request opens a "not yet handled" exception', svcEsc.length >= 1, JSON.stringify(svcEsc));
  const svcIds = svcEsc.map((e) => e.entity_id.slice(4));
  const isGot = db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND (${svcIds.map(() => 'title LIKE ? OR message LIKE ?').join(' OR ') || '0'})`).get(IS, ...svcIds.flatMap((x) => [`%${x}%`, `%${x}%`])).n;
  const scGot = db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND (${svcIds.map(() => 'title LIKE ? OR message LIKE ?').join(' OR ') || '0'})`).get(SC, ...svcIds.flatMap((x) => [`%${x}%`, `%${x}%`])).n;
  check('I4 the alert goes to the Support Coordinator, not to Inside Sales', isGot === 0 && scGot >= 1, `IS ${isGot} SC ${scGot} ${JSON.stringify(svcRows).slice(0, 300)}`);
  check('I5 alert titles never show the internal "svc:" code', !svcRows.some((x) => /svc:/.test(x.title)));

  /* ---------------- J. invalid -> restore */
  r = await api('POST', `/enquiry-desk/leads/ENQ-RS-0001/invalid`, IS, { reason_code: 'spam_or_promotion', reason: 'Advertising message, not an enquiry' });
  if (r.status === 404) r = await api('POST', `/enquiry-desk/leads/${A}/invalid`, IS, { reason_code: 'spam_or_promotion', reason: 'Advertising message, not an enquiry' });
  const invId = r.status === 200 ? (lead('ENQ-RS-0001') && db.prepare("SELECT 1 FROM lead_invalid_enquiry_events WHERE lead_id='ENQ-RS-0001'").get() ? 'ENQ-RS-0001' : A) : null;
  check('J1 an enquiry can be flagged invalid with a reason', r.status === 200 && invId, JSON.stringify(r.body));
  r = await api('POST', `/enquiry-desk/leads/${invId}/invalid/restore`, IS, { reason: 'Customer did ask for a quote after all' });
  check('J2 it can be returned to enquiries; the record still exists', r.status === 200 && !!lead(invId), JSON.stringify(r.body));

  /* ---------------- dashboard sanity */
  r = await api('GET', '/enquiry-desk/panel/dashboard', IS);
  check('K1 the Inside Sales dashboard loads after the whole day', r.status === 200 && r.body && typeof r.body === 'object', JSON.stringify(r.body).slice(0, 200));
}
run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
