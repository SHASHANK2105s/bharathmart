'use strict';
// 18 Dec 2026 - Sales Engineer Batch 4: automatic day plan, quotation follow-up calls (day 1, 5, 10), follow-ups that tick
// themselves off, day summary at check-out, team summary for managers, Super Admin switches, access scope.
// ISOLATED disposable database, fictional customers. SMTP / WhatsApp blank: nothing real is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-day-plan', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 900)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, tier === 'sales_engineer' ? 'self_leads_only' : 'state_wise', state, state, Date.now()).lastInsertRowid);
const MIN = 60000; const H = 60 * MIN; const DAY = 24 * H; const IST = 5.5 * H;
const iso = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const at = (date, hm) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * MIN; };
const plus = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const clock = (ts) => new Date(ts + IST).toISOString().slice(11, 16);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin;
  const SE = addUser('DP Priya Engineer', 'dp-se@technopac.test', 'sales_engineer', 'Karnataka'); const SE2 = addUser('DP Other Engineer', 'dp-se2@technopac.test', 'sales_engineer', 'Tamil Nadu');
  const SH = addUser('DP State Head', 'dp-sh@technopac.test', 'state_head', 'Karnataka'); const SH2 = addUser('DP TN Head', 'dp-sh2@technopac.test', 'state_head', 'Tamil Nadu');
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  for (const x of ['assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'design-requests', 'collections']) { try { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); } catch (_) { /* optional */ } }
  const dp = require('../services/se-day-plan');
  const me = () => ({ id: SE, tier: 'sales_engineer', role: 'staff', name: 'DP Priya Engineer' });
  // A Tuesday in the future, so "today", "yesterday" and the follow-up days fall on known working days.
  let T = iso(Date.now() + 7 * DAY); while (new Date(`${T}T00:00:00Z`).getUTCDay() !== 2) T = plus(T, 1);
  const NOW = at(T, '09:35');
  let n = 0;
  const lead = (o = {}) => { n += 1; const id = `ENQ-DP-${n}`; const asg = o.assigned || NOW - 20 * MIN;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,disposition,first_contacted_at,first_valid_contact_at,callback_at,priority)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,?,?,?,?,?)`).run(id, o.name || `Demo Buyer ${n}`, `Demo Foods ${n}`, o.phone === undefined ? `90003${String(10000 + n)}` : o.phone, `dp${n}@example.test`,
      o.status || 'assigned', o.owner || SE, asg, asg, o.disposition || null, o.first || null, o.first || null, o.callback || null, o.hot ? 'high' : 'normal');
    return id; };
  let tk = 0;
  const task = (leadId, dueAt, o = {}) => { tk += 1; const id = `TSK-DP-${tk}`; db.prepare(`INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,notes,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'scheduled',?,?)`).run(id, leadId, o.type || 'Follow-up Call', o.owner || SE, iso(dueAt), dueAt, o.notes || 'Follow up: Interested', dueAt - DAY, o.made || dueAt - DAY); return id; };
  const quote = (leadId, sentAt, o = {}) => { const id = `QT-DP-${leadId.slice(7)}`; db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_at,created_by,approval_status,customer_response,total_amount,updated_at) VALUES (?,?,?,?,?,?,?,'none',?,?,?)`).run(id, leadId, 'Filling Machine FM-200', 500000, o.status || 'sent', sentAt, SE, o.response || null, 590000, sentAt);
    db.prepare("INSERT INTO quotation_sends (quotation_id,channel,sent_by,created_at,delivery_status,delivery_mode) VALUES (?,'Email',?,?,'shared_manually','manual')").run(id, SE, sentAt); return id; };
  const base = { first: NOW - 3 * DAY, status: 'contacted', disposition: 'interested_followup' };
  const req = (id) => db.prepare('INSERT INTO technical_data (lead_id, created_at, updated_at) VALUES (?,?,?)').run(id, NOW, NOW);

  // ---- 1. The plan ----
  const visitLead = lead({ ...base, name: 'Visit Customer' }); task(visitLead, at(plus(T, 3), '11:00'));
  db.prepare("INSERT INTO service_visits (id,lead_id,item,scheduled_date,owner_id,status,visit_type,diagnosis_notes,created_at) VALUES ('SV-DP-1',?,'Customer visit',?,?,'scheduled','sales_field','Time: 14:00 | Needs: demo',?)").run(visitLead, T, SE, NOW - DAY);
  const quoted = lead({ ...base, status: 'quoted', name: 'Quote Customer' }); quote(quoted, at(plus(T, -1), '15:00')); task(quoted, at(T, '09:00'), { notes: 'Follow up: Quotation sent' });
  const promised = lead({ ...base, name: 'Promised Callback' }); req(promised); task(promised, at(T, '10:00'), { notes: 'Follow up: Callback Scheduled' });
  const old = lead({ ...base, name: 'Carried Customer' }); req(old); task(old, at(plus(T, -1), '16:00'));
  const amc = lead({ ...base, status: 'won', name: 'AMC Customer' }); task(amc, at(T, '09:10'), { type: 'AMC Renewal Call', notes: 'Offer AMC' });
  const first = lead({ name: 'First Call Customer' });
  lead({ ...base, disposition: 'quote_required', name: 'Wants Quote' });
  const wrong = lead({ ...base, disposition: 'wrong_number', name: 'Wrong Number' }); task(wrong, at(T, '09:20'));
  const later = lead({ ...base, name: 'Next Week' }); task(later, at(plus(T, 6), '11:00'));
  lead({ ...base, disposition: 'followup_required', name: 'No Step' });
  let p = dp.plan(me(), NOW);
  const names = p.items.map((i) => i.customer); const item = (name) => p.items.find((i) => i.customer === name);
  console.log(p.items.map((i) => `   ${i.from ? clock(i.from) : '--'} ${i.group_label}: ${i.customer}${i.carried_over ? ' [carried]' : ''}`).join('\n'));
  check('1 the new enquiry comes first (it has a deadline)', names[0] === 'First Call Customer', names.join(' > '));
  check('2 a call-back promised for 10:00 is planned at 10:00, not before', clock(item('Promised Callback').from) === '10:00', clock(item('Promised Callback').from));
  check('3 order by importance: late call-back, then quotation, then AMC', names.indexOf('Carried Customer') < names.indexOf('Quote Customer') && names.indexOf('Quote Customer') < names.indexOf('AMC Customer'), names.join(' > '));
  const v = item('Visit Customer');
  check('4 the 14:00 visit starts 30 min earlier for travel and is marked as a visit', v && v.group === 'visit' && clock(v.from) === '13:30' && v.travel_min === 30 && /about 30 min travel/.test(v.action), v && JSON.stringify(v));
  check('5 the visit customer is not listed twice, and a follow-up due next week is not in today\'s plan', names.filter((x) => x === 'Visit Customer').length === 1 && !names.includes('Next Week'));
  check('6 an unfinished call from yesterday is in the plan, marked "carried over" with its date', item('Carried Customer').carried_over === true && item('Carried Customer').since === plus(T, -1) && p.carried_over === 1, JSON.stringify(item('Carried Customer')));
  check('7 a quotation the customer asked for is planned as desk work even without a date', item('Wants Quote') && item('Wants Quote').group === 'desk');
  check('8 a number Inside Sales is checking is not planned; it is listed as waiting with the reason', !names.includes('Wrong Number') && p.waiting.some((w) => w.customer === 'Wrong Number' && /Inside Sales/.test(w.reason)), JSON.stringify(p.waiting));
  check('9 a customer without any next step is counted', p.no_next_step === 1 && !names.includes('No Step'), p.no_next_step);
  check('10 the times never overlap and start inside office hours', p.items.every((i, k) => i.from >= at(T, '09:30') && (k === 0 || i.from >= p.items[k - 1].to)), p.items.map((i) => `${clock(i.from)}-${clock(i.to)}`).join(' '));
  check('11 the plan matches the work board: every due customer is in it', (() => { const b = require('../services/se-workboard').board(me(), NOW); const due = b.rows.filter((r) => (r.overdue || r.today) && !r.cannot_call).map((r) => r.lead_id); const inPlan = new Set(p.items.filter((i) => i.kind === 'lead').map((i) => i.lead_id)); return due.length > 0 && due.every((id) => inPlan.has(id)); })());
  const before = JSON.stringify(db.prepare('SELECT id, due_date, due_at, status FROM tasks ORDER BY id').all());

  // The engineer moves an item
  const mv = (key, position) => dp.move(me(), { key, position }, NOW);
  let m = mv(`lead:${amc}`, 'first'); check('12 "Do first" puts the item on top', m.items[0].lead_id === amc && m.items[0].moved === 'first', m.items[0].customer);
  m = mv(`lead:${amc}`, 'later'); const untimed = m.items.filter((i) => !i.not_before); check('13 "Later today" puts it after the other open items', untimed[untimed.length - 1].lead_id === amc, untimed.map((i) => i.customer).join(' > '));
  m = mv(`lead:${amc}`, 'auto'); check('14 back to the automatic order', !m.items.some((i) => i.moved));
  check('15 moving things around changes no due date and no follow-up (managers still see what is late)', JSON.stringify(db.prepare('SELECT id, due_date, due_at, status FROM tasks ORDER BY id').all()) === before);
  let err = null; try { dp.move(me(), { key: 'lead:ENQ-NOT-MINE', position: 'first' }, NOW); } catch (e) { err = e; } check('16 an item that is not in the plan is refused', err && err.status === 404);
  err = null; try { dp.move({ id: SH, tier: 'state_head' }, { key: `lead:${amc}`, position: 'first' }, NOW); } catch (e) { err = e; } check('17 a manager cannot reorder an engineer\'s day', err && err.status === 403);

  // Re-planning when new work arrives
  const fresh = lead({ name: 'Arrived At Noon', assigned: at(T, '12:00') });
  p = dp.plan(me(), at(T, '12:02'));
  check('18 a new enquiry at 12:00 is in the plan at once (first two places, from 12:05); the rest moves down', p.items.slice(0, 2).some((i) => i.lead_id === fresh) && clock(p.items[0].from) === '12:05', p.items.slice(0, 3).map((i) => `${clock(i.from)} ${i.customer}`).join(', '));
  const q12 = p.items.find((i) => i.lead_id === promised);
  check('19 the 10:00 call-back not made yet is due now, still today (not "carried over")', q12 && !q12.carried_over && q12.from < at(T, '13:30'));

  // Office hours, days off, next day
  p = dp.plan(me(), at(T, '18:20')); check('20 what does not fit before closing time is marked (it is carried over)', p.overflow > 0 && p.items.some((i) => i.overflow), p.overflow);
  p = dp.plan(me(), at(T, '07:00')); check('21 before the office opens the plan starts at opening time', clock(p.items[0].from) === '09:30', clock(p.items[0].from));
  p = dp.plan(me(), at(plus(T, 5), '10:00')); check('22 Sunday: the plan says it is a day off and sets no times', !!p.day_off && p.items.every((i) => i.from === null), JSON.stringify(p.day_off));
  p = dp.plan(me(), at(plus(T, 1), '09:35')); check('23 next day: everything not done is there by itself, marked as carried over', [promised, quoted, first].every((id) => { const i = p.items.find((x) => x.lead_id === id); return i && i.carried_over && i.since === T; }) && p.items.some((i) => i.key === 'visit:SV-DP-1' && i.carried_over), p.items.map((i) => `${i.customer}:${i.since}`).join(' '));
  const sch = dp.schedule([{ id: 'a', minutes: 8 }, { id: 'b', minutes: 8 }, { id: 'c', minutes: 8 }], [{ id: 'T', minutes: 6, not_before: at(T, '10:10') }], at(T, '10:00'), at(T, '18:30'));
  check('24 scheduling: a timed item is not pushed late by a call that would run past its time', sch.map((x) => x.id).join('') === 'aTbc' && clock(sch[1].from) === '10:10', sch.map((x) => `${x.id}${clock(x.from)}`).join(' '));

  // ---- 2. Quotation follow-up calls ----
  const D = (k) => plus(T, k); const ql = lead({ ...base, status: 'quoted', name: 'Series Customer' }); req(ql); const qid = quote(ql, at(T, '12:00')); // sent on Tuesday
  const nx = (day, hm = '11:30') => dp.nextQuotationCall(ql, at(day, hm), SE);
  check('25 sent Tuesday: the first call is Wednesday 11:00 (day 1)', nx(T, '12:30').day === 1 && iso(nx(T, '12:30').at) === D(1) && clock(nx(T, '12:30').at) === '11:00');
  let nn = nx(D(1)); check('26 after the Wednesday call: day 5 is Sunday, so Monday 11:00', nn.day === 5 && iso(nn.at) === D(6) && !nn.last, nn && `${nn.day} ${iso(nn.at)}`);
  nn = nx(D(6)); check('27 then day 10 (Friday), the last one', nn.day === 10 && iso(nn.at) === D(10) && nn.last === true, nn && `${nn.day} ${iso(nn.at)}`);
  check('28 after day 10 there is no further automatic call', nx(D(10)).finished === true);
  const row = (now) => require('../services/se-workboard').board(me(), now, { leadId: ql }).rows[0];
  check('29 on day 10 My Day and the next step ask "still interested?"', /still interested/i.test(row(at(D(10), '10:00')).action) && !/still interested/i.test(row(at(D(1), '10:00')).action) && /still interested/.test(require('../services/next-action').forLead(me(), ql, at(D(10), '10:00')).now.text));
  db.prepare("UPDATE quotations SET customer_response = 'accepted', status = 'accepted' WHERE id = ?").run(qid); check('30 accepted: the series stops', nx(D(1)) === null);
  db.prepare("UPDATE quotations SET customer_response = 'rejected', status = 'rejected' WHERE id = ?").run(qid); check('31 declined: the series stops', nx(D(1)) === null);

  // ---- 3. Through the server: answered call, automatic booking, ticking off ----
  // The records above are dated in the future (a known Tuesday); clear them so "today" holds only what follows.
  db.prepare("UPDATE leads SET status = 'lost' WHERE id LIKE 'ENQ-DP-%'").run(); db.prepare("UPDATE service_visits SET status = 'cancelled' WHERE id = 'SV-DP-1'").run();
  server = await tb.startTestServer(); tb.checkInToday(db, [SE, SE2]);
  const t0 = Date.now(); const lb = { ...base, assigned: t0 - 3 * DAY, first: t0 - 2 * DAY };
  const real = lead({ ...lb, status: 'quoted', name: 'Live Quote' }); req(real); quote(real, t0 - DAY); const rt = task(real, t0 - DAY, { notes: 'Follow up: Quotation sent' });
  let r = await api('POST', `/leads/${real}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Discussing with partner' });
  let tr = db.prepare('SELECT * FROM tasks WHERE id = ?').get(rt);
  check('32 answered call without a date on a sent quotation: the CRM books day 5 by itself', r.status === 201 && r.body.quotation_call && r.body.quotation_call.day === 5 && tr.status === 'scheduled' && Number(tr.due_at) === Number(r.body.quotation_call.at), JSON.stringify({ s: r.status, b: r.body.error, q: r.body.quotation_call, tr }));
  check('33 the booked call says what to ask', /day 5: ask for the customer's decision/.test(tr.notes), tr.notes);
  check('34 one open follow-up per customer only', db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled','overdue')").get(real).n === 1);
  const chosen = new Date(t0 + 2 * DAY); r = await api('POST', `/leads/${real}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', callback_at: chosen.toISOString() });
  tr = db.prepare('SELECT * FROM tasks WHERE id = ?').get(rt); check('35 a date the engineer chose always wins', Number(tr.due_at) === chosen.getTime() && r.body.quotation_call === null, `${tr.due_at} ${chosen.getTime()}`);
  r = await api('GET', `/se-workboard/quotation-call/${real}`, SE); check('36 the call window can ask for the next quotation call date', r.status === 200 && r.body.next && r.body.next.day === 5, JSON.stringify(r.body));
  r = await api('GET', `/se-workboard/quotation-call/${real}`, SE2); check('37 another engineer cannot read it', r.status === 404, r.status);
  const ask = lead({ ...lb, name: 'Asks Quote' }); const at1 = task(ask, t0 - DAY);
  r = await api('POST', `/leads/${ask}/call-log`, SE, { direction: 'Outgoing', disposition: 'quote_required', remarks: 'Send the quotation' });
  tr = db.prepare('SELECT * FROM tasks WHERE id = ?').get(at1); check('38 the follow-up that was due is ticked off by the answered call (next step: prepare the quotation)', r.status === 201 && tr.status === 'completed' && tr.outcome === 'Quote Required', JSON.stringify(tr));
  check('39 and the audit log says it was done by the logged call', db.prepare("SELECT * FROM audit_logs WHERE action = 'followup_completed' AND entity_id = ?").all(at1).some((x) => JSON.stringify(x).includes('call_logged')));
  const plain = lead({ ...lb, name: 'Plain Follow-up' }); req(plain); const at2 = task(plain, t0 - DAY);
  await api('POST', `/leads/${plain}/call-log`, SE, { direction: 'Outgoing', disposition: 'followup_required', remarks: 'Will think' });
  check('40 no customer is left without a next step: with nothing else planned the follow-up stays open', ['scheduled', 'overdue'].includes(db.prepare('SELECT status FROM tasks WHERE id = ?').get(at2).status));
  const una = lead({ ...lb, status: 'quoted', name: 'Unanswered' }); quote(una, t0 - DAY); const at3 = task(una, t0 - DAY);
  r = await api('POST', `/leads/${una}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr' });
  check('41 an unanswered call keeps the existing rule (next try), not the quotation day', r.body.next_try_automatic === true && r.body.quotation_call === null && Number(db.prepare('SELECT due_at FROM tasks WHERE id = ?').get(at3).due_at) === Number(r.body.next_try_at), JSON.stringify({ a: r.body.next_try_automatic, q: r.body.quotation_call }));

  // ---- 4. Endpoints and access ----
  r = await api('GET', '/se-workboard/plan', SE); check('42 GET plan: own plan with items', r.status === 200 && r.body.enabled && r.body.items.length > 0 && r.body.checked_in === true, JSON.stringify(r.body).slice(0, 300));
  check('43 only own customers are in it', r.body.items.every((i) => Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(i.lead_id).owner_id) === SE));
  const key = r.body.items[r.body.items.length - 1].key; const r2 = await api('POST', '/se-workboard/plan/move', SE, { key, position: 'first' }); check('44 the engineer can move an item', r2.status === 200 && r2.body.items[0].key === key, JSON.stringify(r2.body).slice(0, 200));
  r = await api('GET', '/se-workboard/plan', SH); check('45 the own-plan address is for Sales Engineers (State Head 403)', r.status === 403);
  r = await api('GET', '/se-workboard/team', SH); check('46 the State Head sees their own team\'s plans, read-only', r.status === 200 && r.body.items.some((x) => x.id === SE && x.planned > 0) && !r.body.items.some((x) => x.id === SE2), JSON.stringify(r.body).slice(0, 400));
  r = await api('GET', `/se-workboard/team/${SE}`, SH); check('47 and can open one engineer\'s plan', r.status === 200 && r.body.plan.items.length > 0 && r.body.person.name === 'DP Priya Engineer');
  r = await api('GET', `/se-workboard/team/${SE}`, SH2); check('48 another state\'s head cannot', r.status === 404, r.status);
  r = await api('GET', '/se-workboard/team', SE); check('49 a Sales Engineer cannot read the team list', r.status === 403, r.status);

  // ---- 5. Day summary ----
  r = await api('GET', '/se-workboard/day', SE); const s = r.body.summary;
  check('50 summary so far: call attempts and customers reached counted separately', r.status === 200 && r.body.saved === false && s.call_attempts === 5 && s.calls_reached === 4 && s.customers_reached === 3, JSON.stringify(s));
  r = await api('PUT', '/se-workboard/day/note', SE, { note: 'x' }); check('51 no note before check-out', r.status === 409);
  r = await api('POST', '/attendance/check-out', SE, {}); check('52 check-out returns the filled summary', r.status === 200 && r.body.day_summary && /5 call attempts, 3 customers reached/.test(r.body.day_summary.text), JSON.stringify(r.body).slice(0, 500));
  const ds = r.body.day_summary || {};
  check('53 it says what is carried to the next working day, which is not a day off', ds.carried > 0 && !require('../services/working-days').isOff(SE, ds.next_day) && /carried to/.test(ds.text), ds.text);
  r = await api('PUT', '/se-workboard/day/note', SE, { note: 'Visited <b>two</b> sites' }); check('54 the optional note is saved (cleaned)', r.status === 200 && r.body.summary.note === 'Visited btwo/b sites', JSON.stringify(r.body).slice(0, 300));
  tb.checkInToday(db, [SH]); r = await api('POST', '/attendance/check-out', SH, {}); check('55 other roles get no sales summary at check-out', r.status === 200 && !r.body.day_summary, JSON.stringify(r.body).slice(0, 200));
  await api('POST', '/attendance/check-in', SE, {}); r = await api('POST', '/attendance/check-out', SE, {}); check('56 checking in and out again updates the summary and keeps the note', r.body.day_summary && r.body.day_summary.note === 'Visited btwo/b sites' && db.prepare('SELECT COUNT(*) n FROM se_day_summaries WHERE user_id = ?').get(SE).n === 1);

  // ---- 6. Team summary (bell) ----
  const today = iso(Date.now()); const notes = () => db.prepare("SELECT * FROM notifications WHERE type = 'se_team_day_summary'").all();
  let out = dp.run(at(today, '18:55')); check('57 nothing is sent before the set time (19:00)', out.sent === 0 && notes().length === 0);
  dp.run(at(today, '19:05')); const mine = notes().find((x) => Number(x.user_id) === SH);
  check('58 at 19:00 the State Head gets one bell with the team\'s day', !!mine && /DP Priya Engineer: 5 calls, 3 reached/.test(mine.message) && /Note: Visited/.test(mine.message), mine ? mine.message : 'none');
  check('59 it lists only their own people', mine && !/DP Other Engineer/.test(mine.message));
  const cnt = notes().length; dp.run(at(today, '19:15')); dp.run(at(today, '20:00')); check('60 once per manager and day', cnt > 0 && notes().length === cnt);
  out = dp.run(at(today, '23:05')); check('61 somebody who never checked out still gets a saved summary', out.saved === 1 && dp.getSummary(SE2, today).saved_by === 'automatic', JSON.stringify(out));

  // ---- 7. Super Admin rules ----
  const cur = (await api('GET', '/settings/ops-rules', SA)).body.rules;
  check('62 the rules are on by default: plan on, team summary 19:00', cur.se_auto_day_plan === true && cur.se_team_summary_time === '19:00', JSON.stringify(cur));
  r = await api('PUT', '/settings/ops-rules', SE, { ...cur, se_auto_day_plan: false }); check('63 a Sales Engineer cannot change them', r.status === 403);
  r = await api('PUT', '/settings/ops-rules', SA, { ...cur, se_team_summary_time: '09:00' }); check('64 a wrong summary time is refused', r.status === 400, r.status);
  const older = { ...cur }; delete older.se_auto_day_plan; delete older.se_team_summary_time;
  r = await api('PUT', '/settings/ops-rules', SA, older); check('65 an older caller that does not know the new rules keeps them', r.status === 200 && r.body.rules.se_auto_day_plan === true && r.body.rules.se_team_summary_time === '19:00');
  await api('PUT', '/settings/ops-rules', SA, { ...cur, se_auto_day_plan: false });
  r = await api('GET', '/se-workboard/plan', SE); check('66 switched off: no plan, the normal lists stay', r.body.enabled === false && (await api('GET', '/se-workboard', SE)).body.rows.length > 0);
  await api('PUT', '/settings/ops-rules', SA, cur);
  const qr = (await api('GET', '/settings/quotation-followup', SA)).body.rules; check('67 quotation calls: day 1, 5 and 10 by default', qr.callback_after_days === 1 && qr.later_call_days.join() === '5,10');
  const bad = []; for (const l of [[1], [5, 5], [61], [2, 3, 4, 5, 6], ['x']]) { const x = await api('PUT', '/settings/quotation-followup', SA, { ...qr, later_call_days: l }); bad.push(x.status); } check('68 bad days are refused', bad.every((x) => x === 400), bad.join());
  r = await api('PUT', '/settings/quotation-followup', SA, { ...qr, later_call_days: [] }); check('69 an empty list switches the later calls off', r.status === 200 && r.body.rules.later_call_days.length === 0 && dp.nextQuotationCall(real, Date.now(), SE) === null);
  r = await api('PUT', '/settings/quotation-followup', SA, { ...qr, later_call_days: [12, 4] }); check('70 the Super Admin can set other days', r.body.rules.later_call_days.join() === '4,12');
}
(async () => {
  try { await run(); } catch (e) { check('harness execution', false, e.stack || e.message); } finally {
    if (server) await server.stop(); const ok = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${ok} | FAILED: ${results.length - ok}`);
    await tb.runCleanups(); process.exit(ok === results.length ? 0 : 1);
  }
})();
