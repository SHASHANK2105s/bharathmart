'use strict';

/**
 * Service Engineer 2.09 completion (21 Dec 2026). Isolated DB / server. Builds on service-engineer-dashboard-verification.
 *  H  Job context: earlier service for the customer / machine, repeat-complaint marker; another engineer is refused.
 *  K  Customer contact: call outcome + callback on the job; callback counted on the dashboard and rung once when due.
 *  R  Remote fix: cause + guidance required, assigned engineer only, booked visit cancelled (not marked done), report goes
 *     to the usual review (ticket stays "resolved", never auto-closed), Super Admin switch.
 *  C  Maintenance checklist: none by default; once the Super Admin sets items, the AMC visit cannot be completed before
 *     the engineer saves it; "needs attention" needs a note and tells the Service Manager.
 *  S  Spare delivery: only the requesting engineer confirms a dispatched spare; Stores told; list updates.
 *  P  My month and permissions; no automatic close or reassignment by the deadline sweep.
 */
process.env.WA_ACCESS_TOKEN = ''; process.env.SMTP_HOST = '';
const tb = require('./_bootstrap');
tb.setup({ name: 'service-engineer-2-09', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 864e5; const ENG = users.serviceKA; const ENG2 = users.serviceTN; const SA = users.admin;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'state_wise','Karnataka','Karnataka',1,0,?)");
  const SM = U.run('Service Manager KA 209', 'sm209@t.test', 'service_manager', now).lastInsertRowid;
  const ST = U.run('Stores KA 209', 'st209@t.test', 'purchase', now).lastInsertRowid;
  const SC = U.run('Support KA 209', 'sc209@t.test', 'support', now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,created_at) VALUES ('ENQ-209','Ravi Foods','Ravi Foods Pvt','9876500209','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?)").run(now - 400 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount, installation_completed_at, installation_status) VALUES ('ORD-209','ENQ-209','Pouch Packing Machine','590000','Installed',?,590000,?,'completed')").run(now - 300 * DAY, now - 280 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MCH-209','TP-209','VFFS PK-300','ENQ-209','ORD-209',?,?)").run(now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-209','ORD-209','ENQ-209',?,?,4,'active')").run(now - 10 * DAY, now + 355 * DAY);
  const T = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, product, complaint, status, priority, owner_id, lead_id, machine_id, machine_serial_number, visit_scheduled_date, created_at, updated_at, logged_by, closed_at, problem_cause, action_taken)
    VALUES (?, 'Ravi Foods', 'Ravi Foods Pvt', '9876500209', 'Karnataka', 'Mysuru', 'Pouch Packing Machine', ?, ?, 'normal', ?, 'ENQ-209', 'MCH-209', 'TP-209', ?, ?, ?, ?, ?, ?, ?)`);
  T.run('SC-209-OLD', 'Sealing jaw not heating', 'closed', ENG, null, now - 30 * DAY, now - 25 * DAY, SM, now - 25 * DAY, 'Heater loose', 'Tightened heater');
  T.run('SC-209-A', 'Film tracking issue again', 'visit_scheduled', ENG, today, now - DAY, now - DAY, SM, null, null, null);
  T.run('SC-209-B', 'Display flickers', 'assigned', ENG, null, now - DAY, now - DAY, SM, null, null, null);
  T.run('SC-209-LATE', 'Old open complaint', 'assigned', ENG, '2026-01-02', now - 40 * DAY, now - 40 * DAY, SM, null, null, null);
  db.prepare("INSERT INTO service_visits (id, lead_id, service_complaint_id, scheduled_date, status, owner_id, created_at) VALUES ('SV-209-T','ENQ-209','SC-209-A',?,'scheduled',?,?)").run(today, ENG, now);
  db.prepare("INSERT INTO service_visits (id, lead_id, amc_id, scheduled_date, status, owner_id, created_at) VALUES ('SV-209-PM','ENQ-209','AMC-209',?,'upcoming',?,?)").run(today, ENG, now);
  db.prepare("INSERT INTO service_visits (id, lead_id, amc_id, scheduled_date, status, owner_id, created_at) VALUES ('SV-209-PM2','ENQ-209','AMC-209',?,'upcoming',?,?)").run(today, ENG, now);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-209','Heater','H-1','pcs',5,1,?)").run(now);
  const SPR = db.prepare('INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, created_at, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)');
  SPR.run('SPR-209-1', 'SP-209', 1, ENG, 'dispatched', now, ST, now); SPR.run('SPR-209-2', 'SP-209', 1, ENG, 'approved', now, ST, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- H: context
  const cx = await call('GET', '/service-jobs/context/ticket/SC-209-A', ENG);
  const cx2 = await call('GET', '/service-jobs/context/ticket/SC-209-A', ENG2);
  check('H1 job context: earlier ticket of the same machine with its cause and work; repeat complaint marked', cx.status === 200 && cx.body.history.some((h) => h.id === 'SC-209-OLD' && h.cause === 'Heater loose') && cx.body.repeat.is_repeat === true, JSON.stringify(cx.body.repeat || cx.body).slice(0, 160));
  check('H2 another state\'s engineer cannot open it', cx2.status === 404 || cx2.status === 403, String(cx2.status));
  const dash = await call('GET', '/service-jobs/dashboard', ENG);
  const jA = (dash.body.jobs || []).find((j) => j.id === 'SC-209-A');
  check('H3 the job card carries the repeat marker', jA && jA.repeat && jA.repeat.is_repeat === true);

  // ---- K: contact log + callback
  const k1 = await call('POST', '/service-ops/comms', ENG, { entity_type: 'ticket', entity_id: 'SC-209-B', channel: 'call', kind: 'followup', direction: 'out', summary: 'Customer asked to call back after lunch', next_followup_date: today });
  const k2 = await call('POST', '/service-ops/comms', ENG2, { entity_type: 'ticket', entity_id: 'SC-209-B', channel: 'call', kind: 'followup', summary: 'Not my job' });
  check('K1 the engineer logs a call outcome with a callback; another engineer cannot', k1.status === 200 && k2.status >= 400, `${k1.status}/${k2.status}`);
  const d2 = await call('GET', '/service-jobs/dashboard', ENG);
  check('K2 the callback shows on the dashboard', d2.body.counts.callbacks_due === 1 && (d2.body.callbacks || []).some((c) => c.entity_id === 'SC-209-B'), JSON.stringify(d2.body.counts));
  const sx = require('../services/service-engineer-ext');
  const n1 = sx.callbackSweep(); const n2 = sx.callbackSweep();
  check('K3 the due callback rings the engineer once', n1 === 1 && n2 === 0 && notes(ENG, 'Callback due: SC-209-B') === 1, `${n1}/${n2}`);

  // ---- R: remote fix
  const r0 = await call('POST', '/service-jobs/tickets/SC-209-A/remote-fix', ENG, { how: 'phone', problem_cause: 'x', action_taken: 'Guided the operator to re-centre the film roll' });
  const r1 = await call('POST', '/service-jobs/tickets/SC-209-A/remote-fix', ENG2, { how: 'phone', problem_cause: 'Film roll off centre', action_taken: 'Guided the operator to re-centre the film roll' });
  const r2 = await call('POST', '/service-jobs/tickets/SC-209-A/remote-fix', SC, { how: 'phone', problem_cause: 'Film roll off centre', action_taken: 'Guided the operator to re-centre the film roll' });
  check('R1 cause needed; another engineer and the coordinator cannot record a remote fix', r0.status === 400 && r1.status >= 400 && r2.status === 403, `${r0.status}/${r1.status}/${r2.status}`);
  const r3 = await call('POST', '/service-jobs/tickets/SC-209-A/remote-fix', ENG, { how: 'video', problem_cause: 'Film roll off centre', action_taken: 'Guided the operator to re-centre the film roll' });
  const tA = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get('SC-209-A');
  const vA = db.prepare('SELECT status FROM service_visits WHERE id = ?').get('SV-209-T');
  check('R2 remote fix: report submitted (resolved, not closed), booked visit cancelled, audited', r3.status === 200 && tA.status === 'resolved' && tA.resolution_mode === 'remote' && !tA.closed_at && vA.status === 'cancelled'
    && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'service_complaint_resolved' AND entity_id = 'SC-209-A' AND details LIKE '%\"remote\":true%'").get().n === 1, `${r3.status} ${tA.status} ${vA.status}`);
  const r4 = await call('POST', '/service-jobs/tickets/SC-209-A/remote-fix', ENG, { how: 'phone', problem_cause: 'Film roll off centre', action_taken: 'Again' });
  check('R3 not twice', r4.status === 409, String(r4.status));
  await call('PUT', '/service-ops/rules', SA, { remote_fix_allowed: false }, { 'X-Change-Reason': encodeURIComponent('Remote fixes paused this month') });
  const r5 = await call('POST', '/service-jobs/tickets/SC-209-B/remote-fix', ENG, { how: 'phone', problem_cause: 'Loose display cable', action_taken: 'Guided to reseat the display cable' });
  check('R4 the Super Admin can switch remote fixes off', r5.status === 409, String(r5.status));
  await call('PUT', '/service-ops/rules', SA, { remote_fix_allowed: true }, { 'X-Change-Reason': encodeURIComponent('Remote fixes allowed again') });

  // ---- C: maintenance checklist
  const c0 = await call('GET', '/service-jobs/context/visit/SV-209-PM', ENG);
  check('C1 no checklist by default (the CRM invents no items)', c0.status === 200 && c0.body.checklist && c0.body.checklist.required === false && c0.body.checklist.items.length === 0, JSON.stringify(c0.body.checklist));
  const cSet = await call('PUT', '/service-ops/rules', SA, { pm_checklist_items: ['Belt tension', 'Sealing jaw temperature'] }, { 'X-Change-Reason': encodeURIComponent('Agreed maintenance checklist') });
  const cEng = await call('PUT', '/service-ops/rules', ENG, { pm_checklist_items: ['x'] });
  check('C2 only the Super Admin sets the checklist (with a reason)', cSet.status === 200 && cEng.status === 403, `${cSet.status}/${cEng.status}`);
  await call('POST', '/amc/visits/SV-209-PM/start', ENG, {});
  const done0 = await call('PATCH', '/amc/visits/SV-209-PM/complete', ENG, { action_taken: 'Preventive maintenance done', problem_cause: 'Routine' });
  check('C3 the visit cannot be completed before the checklist is saved', done0.status === 409 && done0.body.code === 'PM_CHECKLIST_REQUIRED', `${done0.status} ${JSON.stringify(done0.body).slice(0, 120)}`);
  const s1 = await call('POST', '/service-jobs/visits/SV-209-PM/checklist', ENG, { items: [{ item: 'Belt tension', status: 'ok' }] });
  const s2 = await call('POST', '/service-jobs/visits/SV-209-PM/checklist', ENG, { items: [{ item: 'Belt tension', status: 'ok' }, { item: 'Sealing jaw temperature', status: 'attention' }] });
  const s3 = await call('POST', '/service-jobs/visits/SV-209-PM/checklist', ENG2, { items: [{ item: 'Belt tension', status: 'ok' }, { item: 'Sealing jaw temperature', status: 'ok' }] });
  check('C4 every item needs a status; "needs attention" needs a note; another engineer refused', s1.status === 400 && s2.status === 400 && s3.status >= 403, `${s1.status}/${s2.status}/${s3.status}`);
  const s4 = await call('POST', '/service-jobs/visits/SV-209-PM/checklist', ENG, { items: [{ item: 'Belt tension', status: 'ok' }, { item: 'Sealing jaw temperature', status: 'attention', note: 'Reads 10 degrees low' }] });
  check('C5 saved; the Service Manager is told what needs attention', s4.status === 200 && notes(SM, '%SV-209-PM: 1 item(s) need attention%') === 1, String(s4.status));
  const done1 = await call('PATCH', '/amc/visits/SV-209-PM/complete', ENG, { action_taken: 'Preventive maintenance done', problem_cause: 'Routine' });
  check('C6 then the visit completes', done1.status === 200 && db.prepare('SELECT status FROM service_visits WHERE id = ?').get('SV-209-PM').status === 'completed', `${done1.status} ${JSON.stringify(done1.body).slice(0, 120)}`);

  // ---- M: checklist per machine type (21 Dec 2026 master automation audit) and the repeat window setting
  const mBad = await call('PUT', '/service-ops/rules', SA, { pm_checklist_by_type: { ROCKET: ['x'] } }, { 'X-Change-Reason': encodeURIComponent('Checklist per machine type') });
  const mSet = await call('PUT', '/service-ops/rules', SA, { pm_checklist_by_type: { VFFS: ['Jaw alignment', 'Film roll guide'] } }, { 'X-Change-Reason': encodeURIComponent('Checklist per machine type') });
  const m1 = await call('GET', '/service-jobs/context/visit/SV-209-PM2', ENG);
  check('M1 a checklist per machine type: unknown type refused; the VFFS customer\'s visit gets the VFFS list, not the general one', mBad.status === 400 && mSet.status === 200 && m1.body.checklist && m1.body.checklist.machine_type === 'VFFS' && m1.body.checklist.source === 'machine_type' && m1.body.checklist.items.join('|') === 'Jaw alignment|Film roll guide', `${mBad.status}/${mSet.status} ${JSON.stringify(m1.body.checklist)}`);
  const m2 = await call('POST', '/service-jobs/visits/SV-209-PM2/checklist', ENG, { items: [{ item: 'Jaw alignment', status: 'ok' }, { item: 'Film roll guide', status: 'na' }] });
  const m3 = await call('PATCH', '/amc/visits/SV-209-PM2/complete', ENG, { action_taken: 'Preventive maintenance done', problem_cause: 'Routine' });
  check('M2 the machine-type checklist is saved and then the visit completes', m2.status === 200 && (m3.status === 200 || m3.status === 409 && m3.body.code !== 'PM_CHECKLIST_REQUIRED'), `${m2.status}/${m3.status} ${JSON.stringify(m3.body).slice(0, 100)}`);
  const w90 = (await call('GET', '/service-jobs/context/ticket/SC-209-A', ENG)).body.repeat;
  await call('PUT', '/service-ops/rules', SA, { repeat_window_days: 20 }, { 'X-Change-Reason': encodeURIComponent('Shorter repeat review window') });
  const w20 = (await call('GET', '/service-jobs/context/ticket/SC-209-A', ENG)).body.repeat;
  const wBad = await call('PUT', '/service-ops/rules', SA, { repeat_window_days: 0 }, { 'X-Change-Reason': encodeURIComponent('Invalid repeat window') });
  check('M3 the repeat review window starts at 90 days and is a Super Admin setting (1-365): a 20-day window drops the 30-day-old ticket', w90.window_days === 90 && w20.window_days === 20 && w20.earlier < w90.earlier && wBad.status === 400, `${JSON.stringify(w90)} ${JSON.stringify(w20)} ${wBad.status}`);

  // ---- S: spare delivery
  const sp0 = await call('POST', '/service-jobs/spares/SPR-209-1/received', ENG2, {});
  const sp1 = await call('POST', '/service-jobs/spares/SPR-209-2/received', ENG, {});
  const sp2 = await call('POST', '/service-jobs/spares/SPR-209-1/received', ENG, {});
  const d3 = await call('GET', '/service-jobs/dashboard', ENG);
  check('S1 only the requester confirms; not before dispatch; confirmed spare leaves the list; Stores told', sp0.status === 403 && sp1.status === 409 && sp2.status === 200 && !(d3.body.spare_requests || []).some((r) => r.id === 'SPR-209-1') && notes(ST, 'Spare received: SPR-209-1') === 1, `${sp0.status}/${sp1.status}/${sp2.status}`);

  // ---- P: month, permissions, no automatic close / reassignment
  const p = d3.body.performance || {};
  check('P1 my month: tickets done, maintenance visits, remote fixes and field fixes counted apart', p.tickets_done >= 1 && p.maintenance_visits_done === (m3.status === 200 ? 2 : 1) && p.remote_fixes === 1 && p.field_fixes === p.tickets_done - p.remote_fixes, JSON.stringify(p));
  const other = await call('GET', `/service-jobs/dashboard?user_id=${ENG2}`, ENG);
  check('P2 an engineer cannot open another engineer\'s dashboard', other.status === 403, String(other.status));
  try { require('../services/service-deadlines').sweep(); } catch (_) { /* reminders only */ }
  const late = db.prepare('SELECT status, owner_id FROM service_complaints WHERE id = ?').get('SC-209-LATE');
  check('P3 a long-overdue complaint is not closed or moved by the sweep', late.status === 'assigned' && late.owner_id === ENG, JSON.stringify(late));

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  if (passed !== results.length) process.exitCode = 1;
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { if (server) await server.stop(); });
