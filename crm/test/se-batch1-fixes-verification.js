'use strict';

// 18 Dec 2026 - Sales Engineer Batch 1 (server side): owner decisions D2 (the stage follows recorded work, managers correct
// it with a reason, full history) and D4 (the first-contact clock stands still while Inside Sales checks a wrong number),
// and the audit bugs B2, B3, B4, B5, B8, B9, B10, B11, B12, B13, B14, B15, B21 with their server rules.
// ISOLATED disposable database, fictional customers. SMTP / WhatsApp blank: nothing real is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-batch1-fixes', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, state ? 'state_wise' : 'all_india', state, state, Date.now()).lastInsertRowid);
const MIN = 60000; const H = 60 * MIN; const DAY = 24 * H;
const iso = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SE2 = users.rajesh; const SA = users.admin; const SH = users.shKA; const SHX = users.shTN;
  const IS = addUser('B1 Inside Sales', 'b1-is@technopac.test', 'inside_sales', null);
  const SM = addUser('B1 Sales Manager', 'b1-sm@technopac.test', 'sales_manager', 'Karnataka');
  const now = Date.now(); let n = 0;
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  for (const x of ['assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  const lead = (o = {}) => { n += 1; const id = `ENQ-B1-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,disposition,first_contacted_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka',?,'Karnataka',?,?,?,4,?,?,?)`).run(id, `Demo Buyer ${n}`, `Demo Foods ${n}`, `90000${String(10000 + n)}`, `buyer${n}@example.test`, o.city || 'Bengaluru', o.status || 'assigned', o.owner || SE, o.assigned || now - 10 * MIN, (o.assigned || now) - MIN, o.disposition || null, o.first || null);
    if (o.clock !== false) sla.startAssignmentCycle(id, o.owner || SE, o.assigned || now - 10 * MIN); return id; };
  let t = 0; const task = (leadId, owner, due = now + DAY, o = {}) => { t += 1; const id = `TSK-B1-${t}`;
    db.prepare("INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,status,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,'scheduled',?,?,?)").run(id, leadId, o.type || 'Follow-up Call', owner, iso(due), due, 'Follow up', o.created || now, o.created || now); return id; };
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id); const T = (id) => db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
  const stageAudit = (id) => db.prepare("SELECT actor_id AS user_id, details, created_at FROM audit_logs WHERE entity_id=? AND action='lead_status_changed' ORDER BY id").all(id).map((r) => ({ ...r, d: JSON.parse(r.details) }));
  const cycle = (id) => db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? ORDER BY id DESC').get(id);
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, SE2, IS]);

  // ---------------------------------------------------------------- D2, B2, B3: the stage follows recorded work
  const a = lead();
  for (const to of ['contacted', 'quoted', 'lost']) {
    const r = await api('PATCH', `/leads/${a}`, SE, { status: to, reason: 'I want to move it' });
    check(`D2/B2 Sales Engineer cannot set "${to}" by hand, even with a reason (403)`, r.status === 403 && r.body.code === 'STAGE_FOLLOWS_ACTIVITY' && L(a).status === 'assigned', JSON.stringify(r));
  }
  const isTry = await api('PATCH', `/leads/${a}`, IS, { status: 'contacted', reason: 'trying it' });
  const other = await api('PATCH', `/leads/${a}`, SE2, { status: 'contacted', reason: 'not my customer' });
  const smTry = await api('PATCH', `/leads/${a}`, SM, { status: 'contacted', reason: 'manager without the right' });
  const shOut = await api('PATCH', `/leads/${a}`, SHX, { status: 'contacted', reason: 'another state' });
  check('D2 refused: Inside Sales, another Sales Engineer, a manager without the stage right, a manager of another state', [isTry, other, smTry, shOut].every((r) => r.status === 403) && L(a).status === 'assigned', JSON.stringify([isTry.status, other.status, smTry.status, shOut.status]));
  const noReason = await api('PATCH', `/leads/${a}`, SA, { status: 'contacted' });
  const shortReason = await api('PATCH', `/leads/${a}`, SA, { status: 'lost', reason: 'no' });
  check('D2/B3 an authorised manager must write a reason; nothing changes without it (400)', noReason.status === 400 && shortReason.status === 400 && noReason.body.code === 'STAGE_REASON_REQUIRED' && L(a).status === 'assigned', JSON.stringify([noReason, shortReason]));
  const before = Number(cycle(a).deadline_at);
  const ok = await api('PATCH', `/leads/${a}`, SA, { status: 'contacted', reason: 'Spoken to at the exhibition stand' });
  const au = stageAudit(a); const e0 = au[0] || { d: {} };
  check('D2 a manager corrects the stage with a reason; history keeps previous stage, new stage, employee, time and reason', ok.status === 200 && L(a).status === 'contacted' && au.length === 1 && e0.d.previous_stage === 'assigned' && e0.d.new_stage === 'contacted' && /exhibition/.test(e0.d.reason) && e0.user_id === SA && !!e0.d.employee && Math.abs(e0.d.changed_at - Date.now()) < 60000, JSON.stringify(au));
  check('D2 a correction is also written in the customer history and does not stop or move the first-contact deadline', /Stage corrected: Assigned to Contacted/.test((db.prepare("SELECT notes FROM lead_actions WHERE lead_id=? ORDER BY id DESC").get(a) || {}).notes || '') && !L(a).first_valid_contact_at && Number(cycle(a).deadline_at) === before);
  const wonHand = await api('PATCH', `/leads/${a}`, SA, { status: 'won', reason: 'mark it as won please' });
  check('D2 "Order won" cannot be set by hand without an order (409)', wonHand.status === 409 && L(a).status === 'contacted', JSON.stringify(wonHand));

  const b = lead(); const bt = task(b, SE);
  const tick = await api('PATCH', `/tasks/${bt}/done`, SE, { outcome: 'Done' });
  check('D2 ticking a follow-up off does not move the stage', tick.status === 200 && L(b).status === 'assigned', JSON.stringify(tick).slice(0, 200));
  const b2 = lead(); const called = await api('POST', `/leads/${b2}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Wants a 1 kg pouch machine' });
  const bAudit = stageAudit(b2);
  check('D2 a logged call moves the stage by itself, with history (who, when, which call)', called.status < 300 && L(b2).status === 'contacted' && bAudit.length === 1 && bAudit[0].d.previous_stage === 'assigned' && bAudit[0].d.new_stage === 'contacted' && bAudit[0].user_id === SE && /Call outcome/.test(bAudit[0].d.reason), `${called.status} ${JSON.stringify(bAudit)}`);
  db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('B1-M','B1 Machine','Packaging Machinery',400000,0,15,18,1,?)").run(now);
  const q = await api('POST', '/quotations', SE, { lead_id: b2, item: 'B1 Machine', amount: 400000 });
  const sent = await api('POST', `/quotations/${q.body.id}/send`, SE, { channel: 'Email', delivery: 'manual' });
  check('D2 a quotation moves the stage to "Quotation sent" by itself, with history', L(b2).status === 'quoted' && stageAudit(b2).some((x) => x.d.new_stage === 'quoted'), `${q.status} ${sent.status} ${L(b2).status} ${JSON.stringify(stageAudit(b2))}`);

  // ---------------------------------------------------------------- B4, B8: lost needs a reason; planned calls are closed
  const c = lead(); const ct = task(c, SE); const pay = task(c, SE, now + 2 * DAY, { type: 'Payment Follow-up Call' });
  const lostNo = await api('POST', `/leads/${c}/call-log`, SE, { direction: 'Outgoing', disposition: 'not_interested', remarks: 'No' });
  const lostNo2 = await api('PATCH', `/leads/${c}/disposition`, SE, { disposition: 'not_interested', remarks: 'No' });
  check('B4 "Not interested" without a reason is refused on both call forms; the enquiry stays open', lostNo.status === 400 && lostNo2.status === 400 && L(c).status === 'assigned', JSON.stringify([lostNo, lostNo2]));
  const lostOk = await api('POST', `/leads/${c}/call-log`, SE, { direction: 'Outgoing', disposition: 'not_interested', loss_reason: 'Project postponed', remarks: 'Maybe next year' });
  check('B4 with a chosen reason the enquiry closes and the reason is kept', lostOk.status < 300 && L(c).status === 'lost' && /Project postponed/.test(JSON.stringify(stageAudit(c))), JSON.stringify(lostOk).slice(0, 300));
  const shTasks = await api('GET', '/tasks', SH); const shRow = (shTasks.body || []).find((x) => x.id === ct);
  check('B8 closing the enquiry cancels its planned call, so the State Head\'s list shows no open call; the payment call stays', T(ct).status === 'cancelled' && T(pay).status === 'scheduled' && shRow && shRow.status === 'cancelled', JSON.stringify([T(ct).status, T(pay).status, shRow && shRow.status]));
  const c2 = lead(); const c2t = task(c2, SE); await api('PATCH', `/leads/${c2}`, SA, { status: 'lost', reason: 'Duplicate of another enquiry' });
  check('B8 the same when a manager closes it with a reason', L(c2).status === 'lost' && T(c2t).status === 'cancelled');

  // ---------------------------------------------------------------- B9, B10: transfers and handed follow-ups
  const d = lead(); const dt = task(d, SE);
  const moved = await api('POST', `/leads/${d}/assign`, SA, { owner_id: SE2, reason: 'Engineer is on another project' });
  const shT = ((await api('GET', '/tasks', SH)).body || []).find((x) => x.id === dt);
  check('B9 after a transfer the planned call carries the new engineer\'s name in the manager\'s list', moved.status < 300 && L(d).owner_id === SE2 && T(dt).owner_id === SE2 && shT && shT.owner_name === db.prepare('SELECT name FROM users WHERE id=?').get(SE2).name, `${moved.status} ${JSON.stringify(shT)}`);
  const h = lead({ owner: SE2, status: 'contacted', first: now - H, disposition: 'interested', assigned: now - 3 * DAY }); const none = await api('GET', `/leads/${h}`, SE); const ht = task(h, SE, now + H);
  const open = await api('GET', `/leads/${h}`, SE); const callH = await api('POST', `/leads/${h}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Called for a colleague' });
  const mine = ((await api('GET', '/leads', SE)).body || []); const list = Array.isArray(mine) ? mine : mine.data || [];
  check('B10 without the follow-up the customer is closed to this engineer (403); with it they can open the customer and log the call', none.status === 403 && open.status === 200 && callH.status < 300, JSON.stringify([none.status, open.status, callH.status, callH.body && callH.body.error]));
  check('B10 the enquiry stays with its owner and out of the helper\'s own list', L(h).owner_id === SE2 && !list.some((x) => x.id === h));
  db.prepare("UPDATE tasks SET status='cancelled' WHERE id=?").run(ht); db.prepare("UPDATE tasks SET status='done' WHERE lead_id=? AND owner_id=? AND status!='cancelled'").run(h, SE);
  check('B10 access ends when the follow-up is finished (403)', (await api('GET', `/leads/${h}`, SE)).status === 403);

  // ---------------------------------------------------------------- B5: "sent" only when it was sent
  const m = lead(); const msg = await api('POST', `/leads/${m}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Good call' });
  const cm = (msg.body && msg.body.customer_message) || {};
  check('B5 without an e-mail account the answer says "not sent" with the reason, not "sending"', cm.email && cm.email.status === 'not_sent' && /not connected/.test(cm.email.reason), JSON.stringify(cm).slice(0, 300));

  // ---------------------------------------------------------------- B11, B12: My Performance
  const ins = db.prepare("INSERT INTO field_expenses (id,user_id,visit_date,category,amount,status,created_at) VALUES (?,?,?,?,?,?,?)");
  const monday = (() => { let x = now - 7 * DAY; while (new Date(`${iso(x)}T00:00:00Z`).getUTCDay() !== 1) x -= DAY; return x; })(); const sunday = monday - DAY; const leaveDay = monday + DAY; const holiday = monday + 2 * DAY;
  ins.run('EXP-B1-1', SE, iso(monday), 'Fuel', 420, 'pending', now); ins.run('EXP-B1-2', SE, iso(monday), 'Meals', 300, 'approved', now); ins.run('EXP-B1-3', SE, iso(monday), 'Travel', 640, 'rejected', now); ins.run('EXP-B1-4', SE2, iso(monday), 'Fuel', 999, 'pending', now);
  db.prepare("INSERT INTO company_events (title,event_date,is_corporate_holiday,created_at) VALUES ('Demo holiday',?,1,?)").run(iso(holiday), now);
  db.prepare("INSERT INTO employee_leaves (user_id,leave_type,start_date,end_date,days_count,reason,status,applied_at) VALUES (?,'Casual',?,?,1,'Demo','approved',?)").run(SE, iso(leaveDay), iso(leaveDay), now);
  const perf = (await api('GET', `/reports/daily-tracker?date_from=${iso(sunday)}&date_to=${iso(holiday + DAY)}`, SE)).body;
  check('B11 My Performance counts own claims by date (₹720: pending + approved, rejected left out, nobody else\'s)', perf.totals && perf.totals.expenses_amount === 720, JSON.stringify(perf.totals || perf).slice(0, 300));
  const days = {}; for (const ts of [sunday, monday, leaveDay, holiday]) { // a day without any work is listed when that day is opened
    const one = (await api('GET', `/reports/daily-tracker?date_from=${iso(ts)}&date_to=${iso(ts)}`, SE)).body;
    JSON.stringify(one, (k, v) => { if (v && typeof v === 'object' && v.date === iso(ts) && v.attendance_status && Number(v.user_id) === SE) days[v.date] = v.attendance_status; return v; }); }
  check('B12 Sunday is a weekly off, the company holiday a holiday, approved leave is leave; only a missed working day is absent', days[iso(sunday)] === 'weekly_off' && days[iso(holiday)] === 'holiday' && days[iso(leaveDay)] === 'on_leave' && days[iso(monday)] === 'absent', JSON.stringify(days));

  // ---------------------------------------------------------------- B13: who needs an AMC
  const order = (leadId, id, o) => db.prepare("INSERT INTO orders (id,lead_id,item,amount,total_amount,stage,order_date,confirmation_status,dispatch_status,installation_completed_at) VALUES (?,?,'Filling Machine','300000',354000,?,?,'confirmed',?,?)").run(id, leadId, o.stage, now - 30 * DAY, o.dispatch || 'pending', o.installed || null);
  const w1 = lead({ status: 'won', clock: false }); const w2 = lead({ status: 'won', clock: false }); const w3 = lead({ status: 'won', clock: false });
  order(w1, 'ORD-B1-1', { stage: 'Production & Dispatch' }); order(w2, 'ORD-B1-2', { stage: 'Installed', dispatch: 'delivered', installed: now - 10 * DAY }); order(w3, 'ORD-B1-3', { stage: 'Installed', dispatch: 'delivered', installed: now - 10 * DAY });
  const asked = await api('POST', '/amc/requests', SE, { order_id: 'ORD-B1-3', coverage: 'comprehensive', visits_per_year: 4, duration_months: 12, amc_value: 60000, notes: 'Customer asked' });
  const need = ((await api('GET', '/amc/mine-overview', SE)).body.need || []).map((x) => x.order_id);
  check('B13 "Needs an AMC": only the delivered machine without a request; not the one in production, not the one already asked for', asked.status < 300 && need.length === 1 && need[0] === 'ORD-B1-2', `${asked.status} ${JSON.stringify(need)}`);

  // ---------------------------------------------------------------- B19: money in the payment reminder
  const pr = lead({ status: 'won', clock: false });
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,total_amount,stage,order_date,confirmation_status,dispatch_status,payment_status) VALUES ('ORD-B1-PAY',?,'Filling Machine','1176000',1387680,'Order Received',?,'confirmed','pending','pending')").run(pr, now - 8 * DAY);
  require('../routes/notifications').runReminderSweep();
  const pm = db.prepare("SELECT message FROM notifications WHERE type LIKE 'pending_payment%' AND entity_id LIKE 'ORD-B1-PAY%'").get();
  check('B19 the payment reminder shows the amount in rupees with Indian grouping (₹13,87,680), not "Amount 1387680"', pm && /₹13,87,680/.test(pm.message) && !/Amount: 1387680/.test(pm.message), JSON.stringify(pm));

  // ---------------------------------------------------------------- B14: automatic dates and days off
  const off = (await api('GET', '/leads/working-days', SE)).body.off || [];
  const sundays = off.filter((x) => new Date(`${x}T00:00:00Z`).getUTCDay() === 0).length;
  const wd = require('../services/working-days'); const nextSun = (() => { let x = now + DAY; while (new Date(`${iso(x)}T00:00:00Z`).getUTCDay() !== 0) x += DAY; return x; })();
  check('B14 the call form is told the coming days off (every Sunday) and a date the CRM sets moves from Sunday to the next working day', sundays >= 6 && iso(wd.toWorkingDay(nextSun, SE)) > iso(nextSun) && !wd.isOff(SE, iso(wd.toWorkingDay(nextSun, SE))) && wd.toWorkingDay(nextSun + 3 * DAY, SE) === nextSun + 3 * DAY, JSON.stringify(off));

  // ---------------------------------------------------------------- D4 / B15: the clock while a number is checked
  const g = lead({ assigned: now - 10 * MIN }); const dl0 = Number(cycle(g).deadline_at); const owner0 = L(g).owner_id;
  const bad = await api('POST', `/leads/${g}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Different person' });
  const p0 = cycle(g); const left0 = dl0 - Number(p0.paused_at);
  check('D4 marking the number wrong pauses the first-contact clock; the stage does not move and it is not a contact', bad.status < 300 && Number(p0.paused_at) > 0 && Number(p0.deadline_at) === dl0 && L(g).status === 'assigned' && !L(g).first_contacted_at, JSON.stringify(p0));
  const far = Date.now() + 10 * DAY; sla.runSweep(far);
  check('D4 nothing becomes overdue, is escalated or is handed to someone else while the number is checked', cycle(g).status === 'active' && !cycle(g).escalation_level && L(g).owner_id === owner0 && sla.effectiveDeadline(L(g)) === Infinity, JSON.stringify(cycle(g)));
  const actCall = await api('POST', `/leads/${g}/actions`, SE, { type: 'call', notes: 'trying' }); const actWa = await api('POST', `/leads/${g}/actions`, SE, { type: 'whatsapp', notes: 'trying' });
  const wa = await require('../services/notify').sendWhatsApp({ to: L(g).phone, body: 'test', text: 'test' }).catch((e) => ({ error: e.message }));
  check('D4 calls and WhatsApp to the number are refused on the server until it is verified', actCall.status === 409 && actWa.status === 409 && wa.sent === false && wa.mode === 'blocked', JSON.stringify([actCall.status, actWa.status, wa]));
  // 3 hours of checking (the pause start is moved back; the deadline with it, as if it had been marked 3 hours ago).
  db.prepare('UPDATE lead_first_contact_sla_cycles SET paused_at=paused_at-?, deadline_at=deadline_at-?, assigned_at=assigned_at WHERE id=?').run(3 * H, 3 * H, p0.id); db.prepare('UPDATE leads SET disposition_updated_at=disposition_updated_at-? WHERE id=?').run(3 * H, g);
  const qr = require('../services/inside-sales-corrections').listNumberToVerify(db.prepare('SELECT * FROM users WHERE id=?').get(IS)).find((x) => x.id === g) || {};
  const ee = require('../services/exception-escalation'); ee.ensureSchema(); const rule = ee.getConfig().rules.number_to_verify; ee.runSweep(Date.now() + 2 * H);
  const open4 = db.prepare("SELECT * FROM exception_escalations WHERE exception_type='number_to_verify' AND entity_id=? AND status='open'").get(g);
  const isTold = db.prepare("SELECT COUNT(*) n FROM notifications WHERE lead_id=? AND user_id=?").get(g, IS).n;
  check('D4 the check has its own deadline and escalation, apart from the first-contact clock', rule && rule.enabled && rule.deadline_minutes > 0 && open4 && Number(open4.deadline_at) > 0 && isTold >= 1, JSON.stringify({ rule, open4, isTold }));
  check('D4 Inside Sales sees "verify by", paused clock and the time left', Number(qr.verify_by) > 0 && qr.first_contact_paused === true && Math.abs(qr.first_contact_remaining_ms - left0) < 60000, JSON.stringify(qr));
  const seFix = await api('PATCH', `/enquiry-desk/leads/${g}/customer-details`, SE, { changes: { phone: '9000099999' }, reason: 'my own correction', source: 'email' });
  const fix = await api('PATCH', `/enquiry-desk/leads/${g}/customer-details`, IS, { changes: { phone: '9000099999' }, reason: 'Correct number from the customer e-mail', source: 'email' });
  const p1 = cycle(g); const left1 = Number(p1.deadline_at) - Date.now();
  check('D4 only Inside Sales / managers verify; the clock goes on with the time that was left, not a fresh deadline', seFix.status === 403 && fix.status === 200 && !p1.paused_at && Math.abs(left1 - left0) < 60000, JSON.stringify({ se: seFix.status, is: fix.status, left0, left1 }));
  check('D4 the enquiry is back with the same engineer and calling works again', L(g).owner_id === SE && !L(g).disposition && (await api('POST', `/leads/${g}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Right person now' })).status < 300 && L(g).status === 'contacted');
  const acts = db.prepare("SELECT action FROM audit_logs WHERE entity_id=?").all(g).map((x) => x.action);
  check('D4 history: paused, number corrected, number verified, resumed', ['first_contact_sla_paused', 'first_contact_sla_resumed', 'lead_number_verified', 'lead_customer_details_corrected'].every((x) => acts.includes(x)), acts.join(','));
  const s0 = Date.now(); const k = lead({ assigned: s0 - 3 * DAY }); sla.runSweep(s0); const o0 = cycle(k); const ownerK = L(k).owner_id;
  const wrongLate = await api('POST', `/leads/${k}/call-log`, ownerK, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Wrong person' });
  await api('PATCH', `/enquiry-desk/leads/${k}/customer-details`, IS, { changes: { phone: '9000088888' }, reason: 'Correct number from the customer e-mail', source: 'email' }); sla.runSweep(Date.now());
  const o1 = cycle(k);
  check('D4 a deadline that was already missed stays missed after the check (same start time, level and engineer)', o0.status === 'overdue' && wrongLate.status < 300 && o1.status === 'overdue' && o1.breached_at === o0.breached_at && o1.escalation_level === o0.escalation_level && L(k).owner_id === ownerK, JSON.stringify({ o0, o1 }));

  // ---------------------------------------------------------------- B21: the visit of an own customer
  const v = lead({ status: 'contacted', first: now - H, disposition: 'interested' });
  db.prepare('INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(v, '250 g pouches', '40 packs per minute', 'submitted', now, now);
  require('../services/live-location').ensureSchema(); db.prepare("UPDATE users SET assigned_cities='Bengaluru' WHERE id=?").run(SE);
  const loc = db.prepare('INSERT INTO staff_locations (user_id, lat, lng, accuracy_m, recorded_at) VALUES (?, ?, ?, 20, ?)'); loc.run(SE2, 12.9716, 77.5946, now); loc.run(SE, 12.99, 77.62, now);
  const near = (await api('GET', `/field-assign/nearest?role=sales&location=${encodeURIComponent('12.9716, 77.5946')}&lead_id=${v}`, SE)).body;
  check('B21 another engineer is nearer, but the form recommends the customer\'s own engineer', near.candidates && Number(near.candidates[0].user_id) === SE2 && Number(near.recommended_user_id) === SE, JSON.stringify(near).slice(0, 400));
  const book = await api('POST', '/field-assign/visit-request', SE, { lead_id: v, location: '12.9716, 77.5946', scheduled_date: iso(now + 2 * DAY), notes: 'demo' });
  check('B21 the booking goes to the customer\'s own engineer', book.status === 201 && Number(book.body.visit.owner_id) === SE, JSON.stringify(book).slice(0, 300));
  const v2 = lead({ status: 'contacted', first: now - H, disposition: 'interested' });
  const ready = (await api('GET', `/field-assign/saved-location?lead_id=${v2}`, SE)).body;
  check('B21 the form says at once when the machine requirement is missing', ready.requirement_ok === false, JSON.stringify(ready));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
