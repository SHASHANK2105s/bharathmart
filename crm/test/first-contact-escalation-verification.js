'use strict';

// 13 Dec 2026 - owner brief "Complete automatic reminders, escalations and administration" (20 mandatory end-to-end
// checks) + Follow-up Monitoring corrections. ISOLATED disposable database (test/_bootstrap.js), fictional people,
// controlled clock: the sweep is called with chosen times, business timings are not shortened. No real messages are sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'first-contact-escalation', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data, headers: res.headers };
}
function addUser(name, email, tier, state, extra = {}) {
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', extra.role || 'staff', tier, extra.scope || (state ? 'state_wise' : 'all_india'), state, state, Date.now()).lastInsertRowid);
}
const MIN = 60000; const HOUR = 3600000;
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
const cycle = (id) => db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id=? ORDER BY id DESC').get(id);
const events = (id, type) => db.prepare(`SELECT * FROM lead_first_contact_sla_events WHERE lead_id=?${type ? ' AND event_type LIKE ?' : ''}`).all(...(type ? [id, type] : [id]));
const notices = (uid, leadId) => db.prepare('SELECT * FROM notifications WHERE user_id=? AND lead_id=?').all(uid, leadId);
let n = 0;
function addLead(over = {}) {
  n += 1; const id = over.id || `ENQ-FC-${String(n).padStart(3, '0')}`; const at = over.assigned_at || Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,sla_deadline,created_at,request_type)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, `Demo Buyer ${n}`, `Demo Foods ${n}`, `90000${String(n).padStart(5, '0')}`, 'Website', over.product || 'Filling Machine',
    over.state || 'Karnataka', over.city || 'Bengaluru', over.state || 'Karnataka', 'assigned', over.owner_id, at, 1, at + HOUR, at - MIN, over.request_type || 'sales');
  return id;
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  const SA = users.admin; const SE = users.seKA; const SH = users.shKA; const SETN = users.seTN;
  const SM = addUser('Demo Sales Manager KA', 'fc-sm@technopac.test', 'sales_manager', 'Karnataka');
  const IS = addUser('Demo Inside Sales', 'fc-is@technopac.test', 'inside_sales', null);
  const IT = addUser('Demo IT Administrator', 'fc-it@technopac.test', 'crm_admin', null);
  const SH2 = addUser('Demo Standby Head', 'fc-standby@technopac.test', 'sales_head', null);
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, IS]);
  await api('POST', '/attendance/status', IS, { status: 'Active' });

  // ---- configuration (Super Admin): SM on (0 min), SH after 30 min, SA after 60 min; deadline 1 h; reminder 30 min before
  const ladder = { levels: [{ key: 'sales_manager', enabled: true, wait_minutes: 0, fallback: 'next_level' }, { key: 'state_head', enabled: true, wait_minutes: 30, fallback: 'next_level' }, { key: 'super_admin', enabled: true, wait_minutes: 60, fallback: 'next_level' }],
    working_hours: { enabled: false, start: '09:30', end: '18:30', days: [1, 2, 3, 4, 5, 6] }, holidays: [], manual_remind_tiers: ['inside_sales', 'sales_manager', 'state_head', 'super_admin'], manual_escalate_tiers: ['inside_sales', 'sales_manager', 'state_head', 'super_admin'] };
  const body = { enabled: true, deadline_hours: 1, reminder_minutes_before_deadline: [30], escalate_on_overdue: true, escalation: ladder };
  const denied = await api('PUT', '/first-contact/config', IS, { ...body, reason: 'Inside Sales trying to change it' });
  const deniedIt = await api('PUT', '/first-contact/config', IT, { ...body, reason: 'IT trying to change business timing' });
  const noReason = await api('PUT', '/first-contact/config', SA, body);
  const badWait = await api('PUT', '/first-contact/config', SA, { ...body, escalation: { ...ladder, levels: ladder.levels.map((l) => (l.key === 'state_head' ? { ...l, wait_minutes: -5 } : l)) }, reason: 'Testing validation' });
  const allOff = await api('PUT', '/first-contact/config', SA, { ...body, escalation: { ...ladder, levels: ladder.levels.map((l) => ({ ...l, enabled: false })) }, reason: 'Testing validation' });
  const saved = await api('PUT', '/first-contact/config', SA, { ...body, reason: 'Demo ladder for acceptance test' });
  const auditRow = db.prepare("SELECT details FROM audit_logs WHERE action='lead_first_contact_sla_config_changed' ORDER BY id DESC").get();
  check('17 SLA rules: Inside Sales and IT Administrator refused (403); reason required; invalid wait / no level refused; Super Admin save audited with reason',
    denied.status === 403 && deniedIt.status === 403 && noReason.status === 400 && badWait.status === 400 && allOff.status === 400 && saved.status === 200
    && saved.body.config.escalation.levels[0].enabled === true && /acceptance test/.test(auditRow && auditRow.details),
    JSON.stringify([denied.status, deniedIt.status, noReason.status, badWait.status, allOff.status, saved.status, saved.body.error]));

  // ---- 1-2 timer starts on assignment; reminder to the Sales Engineer only
  const T0 = Date.now() - 2 * MIN;
  const L1 = addLead({ owner_id: SE, assigned_at: T0 });
  require('../routes/leads').recordAssignment(L1, null, SE, 'Karnataka', 'initial_assign', 'auto', SA, 'Test assignment');
  const c1 = cycle(L1);
  check('01 assignment starts the first-contact timer (deadline = assignment + configured 1 h)', c1 && c1.assigned_at === T0 && c1.deadline_at === T0 + HOUR && c1.status === 'active', JSON.stringify(c1));
  sla.runSweep(T0 + 31 * MIN);
  const rem = events(L1, 'reminder_%');
  check('02 reminder 30 min before the deadline goes to the Sales Engineer only, and is recorded as last reminder', rem.length === 1 && rem[0].recipient_id === SE && notices(SM, L1).length === 0 && cycle(L1).last_reminder_at > 0);
  sla.runSweep(T0 + 40 * MIN);
  check('13a repeated sweep before the deadline sends no second reminder', events(L1, 'reminder_%').length === 1);

  // ---- 4-5 deadline missed: SE notice + level 1 Sales Manager at once (wait 0)
  sla.runSweep(T0 + 61 * MIN);
  const c1b = cycle(L1);
  check('04 deadline missed: enquiry flagged overdue, Sales Engineer told', c1b.status === 'overdue' && notices(SE, L1).some((x) => /overdue/i.test(x.title)), c1b.status);
  check('05 level 1 Sales Manager told at the deadline (wait 0); State Head not yet', c1b.escalation_level === 'sales_manager' && notices(SM, L1).length === 1 && notices(SH, L1).length === 0, JSON.stringify({ lvl: c1b.escalation_level, sm: notices(SM, L1).length, sh: notices(SH, L1).length }));
  sla.runSweep(T0 + 80 * MIN);
  check('06a State Head not told before its 30 min wait', notices(SH, L1).length === 0 && cycle(L1).next_escalation_at === c1b.escalated_at + 30 * MIN);
  sla.runSweep(T0 + 92 * MIN);
  check('06 level 2 State Head told after the configured wait', cycle(L1).escalation_level === 'state_head' && notices(SH, L1).length === 1);
  sla.runSweep(T0 + 160 * MIN);
  const c1c = cycle(L1);
  check('07 final level Super Admin told after the wait after the State Head; no next escalation', c1c.escalation_level === 'super_admin' && notices(SA, L1).length === 1 && c1c.next_escalation_at == null);
  for (let i = 0; i < 3; i += 1) sla.runSweep(T0 + (200 + i * 30) * MIN);
  check('13 no duplicate notices after repeated sweeps (each person once per level)', notices(SM, L1).length === 1 && notices(SH, L1).length === 1 && notices(SA, L1).length === 1 && notices(SE, L1).filter((x) => /overdue/i.test(x.title)).length === 1);
  check('14 escalation never changes the owner and writes no assignment history', lead(L1).owner_id === SE && db.prepare("SELECT COUNT(*) c FROM assignment_history WHERE lead_id=? AND reason!='initial_assign'").get(L1).c === 0);

  // ---- 8 disabled level skipped; 9 fallback when nobody available (State Head on leave -> named fallback person)
  await api('PUT', '/first-contact/config', SA, { ...body, escalation: { ...ladder, levels: [{ key: 'sales_manager', enabled: false, wait_minutes: 0 }, { key: 'state_head', enabled: true, wait_minutes: 0, fallback: SH2 }, { key: 'super_admin', enabled: true, wait_minutes: 60, fallback: 'next_level' }] }, reason: 'SM level switched off for test' });
  const T1 = Date.now() - 2 * MIN;
  const L2 = addLead({ owner_id: SE, assigned_at: T1 }); sla.startAssignmentCycle(L2, SE, T1);
  sla.runSweep(T1 + 61 * MIN);
  check('08 switched-off Sales Manager level is skipped: State Head is level 1 now', notices(SM, L2).length === 0 && notices(SH, L2).length === 1 && cycle(L2).escalation_level === 'state_head');
  const today = new Date(Date.now() + 5.5 * HOUR).toISOString().slice(0, 10);
  try { db.prepare(`INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, status, reason, applied_at) VALUES (?, 'Casual', ?, ?, 'approved', 'test leave', ?)`).run(SH, today, today, Date.now()); } catch (e) { check('leave fixture', false, e.message); }
  const L3 = addLead({ owner_id: SE, assigned_at: T1 }); sla.startAssignmentCycle(L3, SE, T1);
  sla.runSweep(T1 + 61 * MIN);
  const fbEv = events(L3, 'overdue').find((e) => e.recipient_id === SH2);
  check('09 State Head on leave -> configured fallback person told instead (reason recorded)', notices(SH, L3).length === 0 && notices(SH2, L3).length === 1 && fbEv && /Fallback/.test(fbEv.reason || ''), JSON.stringify(events(L3).map((e) => [e.event_type, e.recipient_id, e.reason])));
  db.prepare('DELETE FROM employee_leaves WHERE user_id=?').run(SH);

  // ---- 10 valid contact stops escalation; 11 unanswered call does not
  await api('PUT', '/first-contact/config', SA, { ...body, reason: 'Back to the demo ladder' });
  const now = Date.now();
  const L4 = addLead({ owner_id: SE, assigned_at: now - 70 * MIN }); sla.startAssignmentCycle(L4, SE, now - 70 * MIN);
  const L5 = addLead({ owner_id: SE, assigned_at: now - 70 * MIN }); sla.startAssignmentCycle(L5, SE, now - 70 * MIN);
  sla.runSweep(now);
  const okCall = await api('POST', `/leads/${L4}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', next_action: 'Send Product Details', remarks: 'Customer spoke to me' });
  const rnrCall = await api('POST', `/leads/${L5}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'No answer', callback_at: new Date(Date.now() + 2 * HOUR).toISOString() });
  sla.runSweep(now + 31 * MIN); sla.runSweep(now + 120 * MIN);
  check('10 a connected call stops escalation: cycle closed as contacted late, State Head never told', okCall.status === 201 && cycle(L4).status === 'contacted_late' && notices(SH, L4).length === 0 && lead(L4).first_valid_contact_at > 0, `${okCall.status} ${JSON.stringify(okCall.body).slice(0, 120)} ${cycle(L4).status}`);
  check('11 an unanswered call (no answer) does not stop the timer: escalation continues to the State Head', [200, 201].includes(rnrCall.status) && cycle(L5).status === 'overdue' && notices(SH, L5).length === 1 && !lead(L5).first_valid_contact_at, `${rnrCall.status} ${JSON.stringify(rnrCall.body).slice(0, 160)} ${cycle(L5).status}`);

  // ---- 12 restart recovery: a sweep after "downtime" catches up once (State Head after its wait), no repeats
  const L6 = addLead({ owner_id: SE, assigned_at: now - 3 * HOUR }); sla.startAssignmentCycle(L6, SE, now - 3 * HOUR);
  sla.runSweep(now); // first run after the restart: deadline long past -> SE + Sales Manager
  sla.runSweep(now + 31 * MIN); // State Head
  sla.runSweep(now + 31 * MIN);
  check('12 after a restart the first sweep catches up (overdue + level 1), later sweeps continue the ladder without repeats', notices(SM, L6).length === 1 && notices(SH, L6).length === 1 && cycle(L6).escalation_level === 'state_head');

  // ---- 15 manual remind; 16 manual escalate (reason; final level disabled; Sales Engineer refused)
  const L7 = addLead({ owner_id: SE, assigned_at: now - 70 * MIN }); sla.startAssignmentCycle(L7, SE, now - 70 * MIN);
  sla.runSweep(now);
  const r1 = await api('POST', `/enquiry-desk/panel/followups/${L7}/remind`, IS, { note: 'Please call the customer today' });
  const r2 = await api('POST', `/enquiry-desk/panel/followups/${L7}/remind`, IS, { note: 'Please call the customer today' });
  const mon = await api('GET', `/enquiry-desk/panel/followups?tab=overdue&search=${L7}`, IS);
  const row7 = (mon.body.rows || []).find((r) => r.lead_id === L7);
  check('15 Inside Sales Remind: sent once per day (second refused), shown as last reminder on Follow-up Monitoring', r1.status === 200 && r2.status === 409 && row7 && row7.last_reminder_at > 0 && /Demo Inside Sales/.test(row7.last_reminder_by || ''), JSON.stringify([r1.status, r2.status, row7 && row7.last_reminder_by]));
  const e0 = await api('POST', `/enquiry-desk/panel/followups/${L7}/escalate`, IS, { reason: 'short' });
  const e1 = await api('POST', `/enquiry-desk/panel/followups/${L7}/escalate`, IS, { reason: 'Customer is waiting for a callback since morning' });
  const e2 = await api('POST', `/first-contact/leads/${L7}/escalate`, SH, { reason: 'Still nobody has called the customer' });
  const e3 = await api('POST', `/first-contact/leads/${L7}/escalate`, SA, { reason: 'Trying again at the final level' });
  const eSE = await api('POST', `/first-contact/leads/${L7}/escalate`, SE, { reason: 'Engineer trying to escalate own enquiry' });
  const mon2 = await api('GET', `/first-contact/followups?tab=overdue&search=${L7}`, SA);
  const row7b = (mon2.body.rows || []).find((r) => r.lead_id === L7);
  check('16 manual Escalate: reason required; moves one level each time with the reason in the notice; final level -> 409 and Escalate disabled; Sales Engineer refused',
    e0.status === 400 && e1.status === 200 && e1.body.level === 'state_head' && e2.status === 200 && e2.body.level === 'super_admin' && e3.status === 409 && eSE.status === 403
    && row7b && row7b.final === true && row7b.can_escalate === false && notices(SA, L7).some((x) => /nobody has called/.test(x.message)) && lead(L7).owner_id === SE,
    JSON.stringify([e0.status, e1.status, e1.body, e2.status, e3.status, eSE.status, row7b && row7b.can_escalate]));

  // ---- 19 Sales Manager / State Head: notices + scoped overdue monitoring; acknowledging does not resolve
  const L8 = addLead({ owner_id: SETN, assigned_at: now - 70 * MIN, state: 'Tamil Nadu', city: 'Chennai' }); sla.startAssignmentCycle(L8, SETN, now - 70 * MIN);
  sla.runSweep(now);
  const shList = await api('GET', '/first-contact/followups?tab=overdue&size=100', SH);
  const smList = await api('GET', '/first-contact/followups?tab=overdue&size=100', SM);
  const shIds = (shList.body.rows || []).map((r) => r.lead_id);
  const nid = notices(SH, L1)[0] && notices(SH, L1)[0].id;
  const ack = nid ? await api('PATCH', `/notifications/${nid}/read`, SH) : { status: 0 };
  check('19 State Head / Sales Manager see their state\'s overdue enquiries (not Tamil Nadu); marking the notice read does not resolve the deadline',
    shList.status === 200 && smList.status === 200 && shIds.includes(L1) && !shIds.includes(L8) && (smList.body.rows || []).some((r) => r.lead_id === L1)
    && [200, 204].includes(ack.status) && cycle(L1).status === 'overdue', JSON.stringify([shList.status, smList.status, shIds.length, ack.status]));

  // ---- 20 Super Admin unresolved escalations: final-level rows, Escalate disabled
  const saList = await api('GET', '/first-contact/followups?tab=overdue&level=super_admin&size=100', SA);
  check('20 Super Admin unresolved escalations: final-level enquiries listed with Escalate disabled', saList.status === 200 && (saList.body.rows || []).some((r) => r.lead_id === L1 && r.final && !r.can_escalate) && (saList.body.rows || []).every((r) => r.level === 'super_admin'), String((saList.body.rows || []).length));

  // ---- 18 IT Administrator: monitoring, failure, retry, run-now; cannot change business rules
  process.env.FIRST_CONTACT_FAIL_DELIVERY = '1';
  const L9 = addLead({ owner_id: SE, assigned_at: now - 70 * MIN }); sla.startAssignmentCycle(L9, SE, now - 70 * MIN);
  sla.runSweep(now);
  delete process.env.FIRST_CONTACT_FAIL_DELIVERY;
  const failedBefore = events(L9).filter((e) => e.delivery_status === 'failed').length;
  const itView = await api('GET', '/it-admin/automation/panels/2-7', IT);
  const panels = await api('GET', '/it-admin/automation/panels', IT);
  const retry = await api('POST', '/it-admin/automation/failed-notices/retry', IT, {});
  const runNow = await api('POST', '/it-admin/automation/jobs/first_contact_sla/run', IT, {});
  const isIt = await api('GET', '/it-admin/automation/panels/2-7', IS);
  check('18 IT Admin: panel dropdown lists every panel; Inside Sales shows jobs, pending items and failed notices; retry re-sends once; run-now works; Inside Sales cannot open it',
    itView.status === 200 && Array.isArray(itView.body.jobs) && itView.body.jobs.some((j) => j.key === 'first_contact_sla') && failedBefore >= 2 && itView.body.failed_notices.length >= 2
    && panels.status === 200 && panels.body.panels.length >= 10 && retry.status === 200 && retry.body.sent >= 2 && events(L9).every((e) => e.delivery_status !== 'failed')
    && notices(SE, L9).length >= 1 && runNow.status === 200 && isIt.status === 403,
    JSON.stringify([itView.status, itView.body.error, failedBefore, panels.status, panels.body.panels && panels.body.panels.length, retry.status, retry.body, runNow.status, runNow.body.error, isIt.status]));
  const monitor = require('../services/automation-monitor');
  monitor.register('demo_failing_job', { label: 'Demo failing job', panel: 'inside_sales', intervalMs: 60000, fn: () => { throw new Error('boom'); } });
  for (let i = 0; i < 3; i += 1) monitor.run('demo_failing_job', 'manual', IT);
  const itNotice = db.prepare("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND type='automation_job_failed'").get(IT).c;
  monitor.run('demo_failing_job', 'manual', IT);
  check('18b three failures in a row alert the IT Administrator once (not on every failure); job shows as failing', itNotice === 1 && db.prepare("SELECT COUNT(*) c FROM notifications WHERE user_id=? AND type='automation_job_failed'").get(IT).c === 1 && monitor.status('inside_sales').find((j) => j.key === 'demo_failing_job').health === 'failing');

  // ---- 03 working hours: nothing sent outside hours; deadline counts working time
  const cfgWH = { ...body, escalation: { ...ladder, working_hours: { enabled: true, start: '09:30', end: '18:30', days: [0, 1, 2, 3, 4, 5, 6] } }, reason: 'Working hours on for test' };
  const whSave = await api('PUT', '/first-contact/config', SA, cfgWH);
  const cfg = sla.getConfig();
  const ist = (d, hm) => Date.parse(`${d}T${hm}:00Z`) - 5.5 * HOUR;
  // 18 Dec 2026: was a fixed date, which failed once that day arrived. Always the next Friday after today (India time).
  const istDay = new Date(Date.now() + 5.5 * HOUR);
  const friAt = Date.UTC(istDay.getUTCFullYear(), istDay.getUTCMonth(), istDay.getUTCDate() + (((5 - istDay.getUTCDay() + 7) % 7) || 7));
  const fri = new Date(friAt).toISOString().slice(0, 10); const sat = new Date(friAt + 24 * HOUR).toISOString().slice(0, 10);
  const added = sla.addWorking(ist(fri, '17:00'), 120, { ...cfg, escalation: { ...cfg.escalation, working_hours: { enabled: true, start: '09:30', end: '18:30', days: [1, 2, 3, 4, 5, 6] } } });
  const L10 = addLead({ owner_id: SE, assigned_at: now - 70 * MIN }); sla.startAssignmentCycle(L10, SE, now - 70 * MIN);
  db.prepare('UPDATE lead_first_contact_sla_cycles SET deadline_at=? WHERE lead_id=?').run(ist(fri, '01:00'), L10);
  const night = sla.runSweep(ist(fri, '02:00'));
  const heldNotices = notices(SE, L10).length + notices(SM, L10).length;
  sla.runSweep(ist(fri, '10:00'));
  check('03 working hours: overdue flagged at night but notices held until 09:30; Friday 17:00 + 2 working hours = Saturday 10:00',
    whSave.status === 200 && night.held_outside_hours >= 1 && heldNotices === 0 && notices(SE, L10).length >= 1 && notices(SM, L10).length === 1 && added === ist(sat, '10:00'),
    JSON.stringify([whSave.status, night.held_outside_hours, heldNotices, new Date(added + 5.5 * HOUR).toISOString()]));
  await api('PUT', '/first-contact/config', SA, { ...body, reason: 'Working hours off again' });

  // ---- Follow-up Monitoring corrections: sales only, no double counting, empty default date, CSV only with Export
  const LA = addLead({ owner_id: SE, assigned_at: now - 70 * MIN, request_type: 'amc' }); sla.startAssignmentCycle(LA, SE, now - 70 * MIN);
  db.prepare("INSERT INTO tasks (id, lead_id, type, status, due_date, owner_id, created_at) VALUES ('TSK-FC-1', ?, 'follow_up', 'open', ?, ?, ?)").run(L7, today, SE, now);
  const old = addLead({ owner_id: SE, assigned_at: now - 200 * 24 * HOUR }); db.prepare('UPDATE leads SET created_at=? WHERE id=?').run(now - 200 * 24 * HOUR, old);
  const allTab = await api('GET', '/enquiry-desk/panel/followups?tab=all&size=100', IS);
  const ids = (allTab.body.rows || []).map((r) => r.lead_id);
  check('21 Follow-up Monitoring: sales only (AMC request left out), one row per enquiry (no double count), 200-day-old open enquiry still listed with the empty default date',
    allTab.status === 200 && !ids.includes(LA) && ids.filter((x) => x === L7).length === 1 && ids.includes(old) && allTab.body.counts.all === allTab.body.total, JSON.stringify([allTab.status, ids.length, allTab.body.counts]));
  const rowsHaveCols = (allTab.body.rows || []).find((r) => r.lead_id === L1);
  check('22 rows carry deadline, next escalation, level, last reminder and a read-only last contact status; no edit actions', rowsHaveCols && rowsHaveCols.deadline_at && rowsHaveCols.level_label && 'last_reminder_at' in rowsHaveCols && rowsHaveCols.last_contact && allTab.body.read_only === true && !JSON.stringify(allTab.body).match(/"can_(call|log|edit|change)[a-z_]*":true/));
  const csvIs = await api('GET', '/enquiry-desk/panel/followups.csv?tab=all', IS);
  const csvSa = await api('GET', '/first-contact/followups.csv?tab=all', SA);
  check('23 CSV export only with the Export right (Inside Sales without it refused; Super Admin downloads, audited)', allTab.body.can.export === false && csvIs.status === 403 && csvSa.status === 200 && /Enquiry No\./.test(csvSa.body) && db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='report_downloaded' AND actor_id=?").get(SA).c >= 1, `${csvIs.status} ${csvSa.status}`);
  const hist = await api('GET', `/enquiry-desk/panel/followups/${L7}/history`, IS);
  check('24 History shows reminders and escalations with who / when / reason', hist.status === 200 && hist.body.cycles[0].events.some((e) => /Manual escalation/.test(e.what) && e.reason) && hist.body.cycles[0].events.some((e) => /Manual reminder/.test(e.what)));

  // ---- consistency: Exception Queues lists the same overdue first contacts (incl. unanswered) and does not re-escalate
  const exc = require('../services/exception-escalation');
  const det = exc.detect().filter((x) => x.type === 'first_contact_overdue').map((x) => x.entity_id);
  const before = db.prepare("SELECT COUNT(*) c FROM notifications WHERE type='exception_escalated'").get().c;
  exc.runSweep(Date.now() + 10 * HOUR);
  const after = db.prepare("SELECT COUNT(*) c FROM notifications WHERE type='exception_escalated' AND lead_id IN (?,?,?)").get(L1, L5, L7).c;
  check('25 Exception Queues lists the unanswered-call enquiry as overdue and leaves the ladder to the SLA rules (no second escalation)', det.includes(L5) && det.includes(L1) && after === 0, JSON.stringify({ L5: det.includes(L5), before, after }));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { require('../services/automation-monitor').stopAll(); } catch (_) { /* none */ }
  if (server) await server.stop();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && passed > 0 ? 0 : 1;
});
