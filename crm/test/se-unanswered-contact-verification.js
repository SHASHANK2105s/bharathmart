'use strict';

// 18 Dec 2026 - owner's corrections after Sales Engineer Batch 1 (items 3 and 4):
//   3. An unanswered call is an attempt, not a contact: a new enquiry stays New/Assigned, a separate contact status says
//      "Attempted - awaiting response (N tries)", every attempt is in the history, the next try is set automatically inside
//      office hours, the first-contact clock keeps running, one open follow-up per enquiry, reports split attempts /
//      successful contacts / unique customers / pending call-backs, and a later-stage customer never moves back.
//   4. Wrong number (D4 kept): the clock resumes with the time left, a missed deadline stays missed, and repeated
//      wrong-number reports cannot pause the clock for ever (max_number_check_pauses). Managers see the enquiry age.
// ISOLATED disposable database, fictional customers. SMTP / WhatsApp blank: nothing real is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-unanswered-contact', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, state ? 'state_wise' : 'all_india', state, state, Date.now()).lastInsertRowid);
const MIN = 60000; const H = 60 * MIN; const DAY = 24 * H; const IST = 5.5 * H;
const iso = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const istMinutes = (ms) => { const d = new Date(ms + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const istDow = (ms) => new Date(ms + IST).getUTCDay();
const atIst = (date, hh, mm = 0) => Date.parse(`${date}T00:00:00Z`) - IST + (hh * 60 + mm) * MIN;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SA = users.admin;
  const IS = addUser('UC Inside Sales', 'uc-is@technopac.test', 'inside_sales', null);
  const now = Date.now(); let n = 0;
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  for (const x of ['assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  const lead = (o = {}) => { n += 1; const id = `ENQ-UC-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,disposition,first_contacted_at,first_valid_contact_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,?,?,?)`).run(id, `Demo Buyer ${n}`, `Demo Foods ${n}`, `90001${String(10000 + n)}`, `ucbuyer${n}@example.test`, o.status || 'assigned', o.owner || SE, o.assigned || now - 10 * MIN, o.created || (o.assigned || now) - MIN, o.disposition || null, o.first || null, o.valid || null);
    if (o.clock !== false) sla.startAssignmentCycle(id, o.owner || SE, o.assigned || now - 10 * MIN); return id; };
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  const cycle = (id) => db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? ORDER BY id DESC').get(id);
  const openTasks = (id) => db.prepare("SELECT * FROM tasks WHERE lead_id=? AND status IN ('open','scheduled','overdue')").all(id);
  const calls = (id) => db.prepare("SELECT * FROM lead_actions WHERE lead_id=? AND type='call' ORDER BY id").all(id);
  const insideHours = (ts) => { const m = istMinutes(ts); return m >= 9 * 60 + 30 && m <= 18 * 60 + 15 && istDow(ts) !== 0; };
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, IS]);

  // ---------------------------------------------------------------- 3a. a new enquiry, not answered
  const a = lead();
  const dl0 = Number(cycle(a).deadline_at);
  const r1 = await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'Rang, no answer' });
  check('3 an unanswered call needs no call-back time from the engineer (saved, 201)', r1.status === 201, JSON.stringify(r1).slice(0, 300));
  check('3 the sales stage stays where it was (not "Contacted")', L(a).status === 'assigned', L(a).status);
  check('3 a separate contact status says "Attempted - awaiting response (1 try)"', r1.body.contact_status && r1.body.contact_status.code === 'attempted' && /Attempted - awaiting response \(1 try\)/.test(r1.body.contact_status.label), JSON.stringify(r1.body.contact_status));
  check('3 the CRM sets the next try by itself, inside office hours, and says it did', r1.body.next_try_automatic === true && Number(r1.body.next_try_at) > Date.now() && insideHours(Number(r1.body.next_try_at)) && Number(L(a).callback_at) === Number(r1.body.next_try_at), JSON.stringify({ at: r1.body.next_try_at, ist: new Date(Number(r1.body.next_try_at) + IST).toISOString() }));
  check('3 an unanswered call is not a contact: no valid-contact time, first-contact clock still running with the same deadline', !L(a).first_valid_contact_at && cycle(a).status === 'active' && Number(cycle(a).deadline_at) === dl0, JSON.stringify(cycle(a)));
  const r2 = await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'switched_off', remarks: 'Phone off' });
  check('3 every attempt is in the customer history (2 call rows) and the status counts them (2 tries)', calls(a).length === 2 && r2.body.contact_status && /\(2 tries\)/.test(r2.body.contact_status.label), JSON.stringify(calls(a).map((c) => c.disposition)));
  check('3 one open follow-up for the enquiry, never a duplicate', openTasks(a).length === 1, JSON.stringify(openTasks(a).map((t) => [t.id, t.due_at])));
  const own = Date.now() + 2 * DAY;
  const r3 = await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'busy_callback', remarks: 'Busy', callback_at: new Date(own).toISOString() });
  check('3 a time the engineer chose is kept as it is (not automatic), still one follow-up', r3.status === 201 && r3.body.next_try_automatic === false && Math.abs(Number(L(a).callback_at) - own) < 1000 && openTasks(a).length === 1, JSON.stringify({ s: r3.status, auto: r3.body.next_try_automatic, cb: L(a).callback_at, tasks: openTasks(a).length }));
  const one = (await api('GET', `/leads/${a}`, SE)).body;
  const list = (await api('GET', '/leads', SE)).body; const row = (Array.isArray(list) ? list : list.data || []).find((x) => x.id === a) || {};
  check('3 the enquiry and the enquiry list both carry the contact status', one.contact_status && one.contact_status.code === 'attempted' && one.contact_status.attempts === 3 && row.contact_status && row.contact_status.code === 'attempted', JSON.stringify({ one: one.contact_status, row: row.contact_status }));
  const answered = await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Picked up, wants a 1 kg pouch machine' });
  sla.runSweep(Date.now()); // the deadline record settles on the next automatic sweep (every few minutes)
  check('3 when the customer answers: stage Contacted, status Contacted, valid-contact time set, clock stopped', answered.status === 201 && L(a).status === 'contacted' && answered.body.contact_status.code === 'contacted' && Number(L(a).first_valid_contact_at) > 0 && ['contacted_within', 'contacted_late'].includes(cycle(a).status), JSON.stringify({ st: L(a).status, cs: answered.body.contact_status, c: cycle(a).status }));

  // ---------------------------------------------------------------- 3b. "Not connected - follow-up planned" and the dialer path
  const b = lead();
  const plan = await api('PATCH', `/leads/${b}/disposition`, SE, { disposition: 'followup_not_connected', callback_at: new Date(Date.now() + DAY).toISOString(), remarks: 'Will try on WhatsApp' });
  check('3 "Not connected - follow-up planned" (dialer/lead form) does not move the stage and is not a contact', plan.status === 200 && L(b).status === 'assigned' && !L(b).first_valid_contact_at && cycle(b).status === 'active', JSON.stringify({ s: plan.status, st: L(b).status, c: cycle(b).status, e: plan.body.error }));
  const c = lead();
  const d1 = await api('PATCH', `/leads/${c}/disposition`, SE, { disposition: 'rnr' });
  check('3 dialer wrap-up: an unanswered call without a time is saved with an automatic next try inside office hours', d1.status === 200 && Number(d1.body.next_try_at) > Date.now() && insideHours(Number(d1.body.next_try_at)) && Number(L(c).callback_at) === Number(d1.body.next_try_at), JSON.stringify(d1).slice(0, 300));
  check('3 dialer wrap-up: the enquiry is not closed and the stage does not change when nobody else is free', ['assigned', 'new'].includes(L(c).status) && L(c).owner_id === SE && openTasks(c).length === 1, JSON.stringify({ st: L(c).status, o: L(c).owner_id, t: openTasks(c).length }));
  const past = await api('PATCH', `/leads/${c}/disposition`, SE, { disposition: 'rnr', callback_at: new Date(Date.now() - H).toISOString() });
  check('3 a call-back time in the past is refused with a plain message', past.status === 400 && /future/.test(past.body.error), JSON.stringify(past));

  // ---------------------------------------------------------------- 3c. a customer at a later stage
  const q = lead({ status: 'quoted', first: now - 5 * DAY, valid: now - 5 * DAY, assigned: now - 6 * DAY });
  for (let i = 0; i < 4; i += 1) await api('POST', `/leads/${q}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: `Quote follow-up ${i + 1}, no answer` });
  check('3 a quoted customer who does not answer 4 times stays "Quotation sent", with the same engineer, not closed', L(q).status === 'quoted' && L(q).owner_id === SE && calls(q).length === 4, JSON.stringify({ st: L(q).status, o: L(q).owner_id }));
  const qd = await api('PATCH', `/leads/${q}/disposition`, SE, { disposition: 'not_reachable' });
  check('3 the dialer path does the same for a later-stage customer (no hand-over, no close, stage kept)', qd.status === 200 && L(q).status === 'quoted' && L(q).owner_id === SE && qd.body.contact_status.code === 'contacted', JSON.stringify({ s: qd.status, st: L(q).status, cs: qd.body.contact_status }));

  // ---------------------------------------------------------------- 3d. the automatic next try (office hours, days off)
  const cs = require('../services/contact-status');
  let sat = Date.now() + DAY; while (istDow(sat) !== 6) sat += DAY;
  const satEve = atIst(iso(sat), 17, 0); const monAfter = atIst(iso(satEve + 2 * DAY), 10, 0);
  check('3 Saturday 5 pm + 3 hours is after closing: the next try is Monday 10:00 (Sunday is off)', cs.nextTryAt(satEve, SE) === monAfter, new Date(cs.nextTryAt(satEve, SE) + IST).toISOString());
  let mon = Date.now() + DAY; while (istDow(mon) !== 1) mon += DAY;
  check('3 Monday 11:00 + 3 hours = Monday 14:00; Monday 6:00 (before opening) = Monday 10:00', cs.nextTryAt(atIst(iso(mon), 11), SE) === atIst(iso(mon), 14) && cs.nextTryAt(atIst(iso(mon), 6), SE) === atIst(iso(mon), 10), [cs.nextTryAt(atIst(iso(mon), 11), SE), cs.nextTryAt(atIst(iso(mon), 6), SE)].map((x) => new Date(x + IST).toISOString()).join(' '));
  const bad = await api('PATCH', '/settings/assignment-rules', SA, { no_answer_retry_hours: 49 });
  const set = await api('PATCH', '/settings/assignment-rules', SA, { no_answer_retry_hours: 5 });
  const seTry = await api('PATCH', '/settings/assignment-rules', SE, { no_answer_retry_hours: 1 });
  check('3 the Super Admin sets the hours (1 to 48); others cannot', bad.status === 400 && set.status === 200 && seTry.status === 403 && cs.retryHours() === 5 && cs.nextTryAt(atIst(iso(mon), 10), SE) === atIst(iso(mon), 15), JSON.stringify([bad.status, set.status, seTry.status, cs.retryHours()]));
  await api('PATCH', '/settings/assignment-rules', SA, { no_answer_retry_hours: 3 });

  // ---------------------------------------------------------------- 3e. reports
  const today = iso(Date.now());
  const tr = await api('GET', `/reports/daily-tracker?date_from=${today}&date_to=${today}&user_id=${SE}`, SA);
  const rep = ((tr.body && tr.body.rep_summary) || []).find((r) => Number(r.user_id) === SE) || {};
  const mine = db.prepare("SELECT * FROM lead_actions WHERE user_id=? AND type='call' AND created_at >= ?").all(SE, atIst(today, 0));
  const reached = mine.filter((x) => !cs.isUnanswered(x.disposition) && x.disposition !== 'wrong_number');
  check('3 the Daily Tracker splits call attempts, successful contacts and unique customers contacted', tr.status === 200 && rep.call_attempts === mine.length && rep.successful_contacts === reached.length && rep.unique_customers_contacted === new Set(reached.map((x) => x.lead_id)).size && rep.call_attempts > rep.successful_contacts, JSON.stringify({ s: tr.status, rep: { a: rep.call_attempts, s: rep.successful_contacts, u: rep.unique_customers_contacted, p: rep.pending_callbacks }, mine: mine.length, reached: reached.length }));
  check('3 the Daily Tracker shows pending call-backs and team totals', rep.pending_callbacks >= 3 && tr.body.totals.call_attempts >= rep.call_attempts && tr.body.totals.unique_customers_contacted >= rep.unique_customers_contacted && typeof tr.body.totals.pending_callbacks === 'number', JSON.stringify(tr.body.totals).slice(0, 400));

  // ---------------------------------------------------------------- 4. wrong number: resume, keep violations, pause limit
  const confirm = (id) => api('POST', `/enquiry-desk/leads/${id}/number-confirmed`, IS, { reason: 'Checked against the customer e-mail signature', source: 'email' });
  const w = lead({ assigned: now - 10 * MIN }); const w0 = Number(cycle(w).deadline_at);
  await api('POST', `/leads/${w}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Different person' });
  const wp = cycle(w); const left0 = w0 - Number(wp.paused_at);
  db.prepare('UPDATE lead_first_contact_sla_cycles SET paused_at=paused_at-?, deadline_at=deadline_at-? WHERE id=?').run(2 * H, 2 * H, wp.id);
  const c1 = await confirm(w); const left1 = Number(cycle(w).deadline_at) - Date.now();
  check('4 after Inside Sales confirms the number the clock resumes with the time that was left (not a fresh deadline)', c1.status === 200 && !cycle(w).paused_at && Math.abs(left1 - left0) < 60000 && JSON.parse(cycle(w).pauses).length === 1, JSON.stringify({ s: c1.status, left0, left1, c: cycle(w) }));
  await api('POST', `/leads/${w}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Still the wrong person' });
  check('4 a second wrong-number report pauses again (within the limit of 2)', Number(cycle(w).paused_at) > 0, JSON.stringify(cycle(w)));
  await confirm(w);
  const third = await api('POST', `/leads/${w}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Wrong again' });
  const w3 = cycle(w); const acts = db.prepare('SELECT action FROM audit_logs WHERE entity_id=?').all(w).map((x) => x.action);
  check('4 a third report goes to Inside Sales but does NOT stop the clock (limit reached, recorded in the audit)', third.status < 300 && L(w).disposition === 'wrong_number' && !w3.paused_at && Number(w3.pause_refused_at) > 0 && JSON.parse(w3.pauses).length === 2 && acts.includes('first_contact_pause_refused'), JSON.stringify({ s: third.status, w3, acts }));
  db.prepare('UPDATE lead_first_contact_sla_cycles SET deadline_at=? WHERE id=?').run(Date.now() - 5 * MIN, w3.id);
  sla.runSweep(Date.now());
  check('4 after the limit the deadline runs out as normal: overdue and counted as overdue for managers', cycle(w).status === 'overdue' && sla.overdueRule()(L(w)) === true, JSON.stringify(cycle(w)));
  check('4 no hand-over to another engineer while the number is still with Inside Sales (nobody could call it)', L(w).owner_id === SE && sla.effectiveDeadline(L(w)) === Infinity);
  const held = lead({ assigned: now - 10 * MIN });
  await api('POST', `/leads/${held}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Different person' });
  db.prepare('UPDATE lead_first_contact_sla_cycles SET deadline_at=? WHERE lead_id=?').run(Date.now() - 5 * MIN, held); sla.runSweep(Date.now());
  check('4 within the limit a paused enquiry is not overdue (D4 kept)', cycle(held).status === 'active' && sla.overdueRule()(L(held)) === false, JSON.stringify(cycle(held)));
  const k = lead({ assigned: now - 3 * DAY }); sla.runSweep(Date.now()); const k0 = cycle(k);
  await api('POST', `/leads/${k}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Wrong person' });
  await confirm(k); sla.runSweep(Date.now()); const k1 = cycle(k);
  check('4 a deadline missed before the number check stays missed afterwards (same breach time and level)', k0.status === 'overdue' && k1.status === 'overdue' && k1.breached_at === k0.breached_at && k1.escalation_level === k0.escalation_level, JSON.stringify({ k0, k1 }));
  const cfgBad = sla.saveConfig({ ...sla.getConfig(), max_number_check_pauses: 11 }, SA, 'testing the limit');
  check('4 the pause limit is a Super Admin setting (0 to 10), 2 by default', sla.getConfig().max_number_check_pauses === 2 && cfgBad.status === 400, JSON.stringify(cfgBad));
  const isRow = require('../services/inside-sales-corrections').listNumberToVerify(db.prepare('SELECT * FROM users WHERE id=?').get(IS)).find((x) => x.id === w) || {};
  check('4 Inside Sales keeps its own "verify by" deadline and sees that the pause limit is reached', Number(isRow.verify_by) > 0 && isRow.first_contact_pause_limit_reached === true && Number(isRow.enquiry_received_at) > 0, JSON.stringify(isRow));
  const mon2 = require('../services/first-contact-monitor').build(db.prepare('SELECT * FROM users WHERE id=?').get(SA));
  const mrow = (Array.isArray(mon2) ? mon2 : []).find((x) => x.lead_id === k) || {};
  const wrow = (Array.isArray(mon2) ? mon2 : []).find((x) => x.lead_id === w) || {};
  check('4 managers see the overall enquiry age (from when it was received, pauses included)', mrow.enquiry_age_ms >= 3 * DAY && Number(mrow.received_at) > 0, JSON.stringify(mrow).slice(0, 300));
  check('4 the monitor does not call it "paused" after the limit', wrow.paused === false && /pause limit reached/.test(wrow.kind_label || ''), JSON.stringify({ p: wrow.paused, k: wrow.kind_label }));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  process.exitCode = failed ? 1 : 0;
});
