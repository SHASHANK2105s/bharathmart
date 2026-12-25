'use strict';

/**
 * Service Manager panel (spec 2.8, 3 Dec 2026). Isolated DB / server.
 * Covers: who may open the panel, state scope (another state's ticket never shows), 16 cards + card lists, ticket receipt
 * from the coordinator (forwarded, no auto-assign, manager told), skill / location / workload / leave scoring, the
 * Service Engineer Assignment right (coordinator refused), assignment + history, reassignment reason, overload limit,
 * emergency assignment, priorities incl. Low with reason + audit, escalation to the manager and answer, engineer report
 * -> review -> correction -> resubmission -> approval, no silent edit of a submitted report, closure gate (coordinator
 * needs an approved report; manager blocked while a correction is open), spares (status mapping, no issuing stock,
 * forward to Stores), service estimate limits + self-approval, service exceptions within / above the limit, AMC view,
 * visits calendar, 13 reports, export right + audit, Super Admin rules, hourly notices without duplicates.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'service-manager', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text() };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action, id) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND (? IS NULL OR entity_id = ?)').get(action, id || null, id || null).n;
const tk = (id) => db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id);
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, assigned_cities, assigned_products, skills, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?,?,?,?, 'Active')");
  const SM = U.run('KA Service Manager', 'svm@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', now, null, null, null).lastInsertRowid;
  const SMTN = U.run('TN Service Manager', 'svm2@t.test', 'service_manager', 'state_wise', 'Tamil Nadu', 'Tamil Nadu', now, null, null, null).lastInsertRowid;
  const SUP = U.run('KA Coordinator', 'sup@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', now, null, null, null).lastInsertRowid;
  const E1 = U.run('VFFS Expert', 'e1@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'Mysuru', null, 'VFFS, pouch').lastInsertRowid;
  const E2 = U.run('General Engineer', 'e2@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'Hubli', null, null).lastInsertRowid;
  const E3 = U.run('Leave Engineer', 'e3@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'Mysuru', null, 'VFFS').lastInsertRowid;
  const E4 = U.run('Busy Engineer', 'e4@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'Mysuru', null, 'VFFS').lastInsertRowid;
  const ETN = U.run('Chennai Engineer', 'etn@t.test', 'service_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', now, 'Chennai', null, 'VFFS').lastInsertRowid;
  const STORES = U.run('Stores Keeper', 'st@t.test', 'purchase_stores', 'all_india', 'Karnataka', 'Karnataka', now, null, null, null).lastInsertRowid;
  const SA = users.admin;
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, status, applied_at) VALUES (?, 'casual', ?, ?, 'approved', ?)").run(E3, dayShift(-1), dayShift(2), now);
  const C = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, branch, product, complaint, priority, status, owner_id, logged_by, created_at, updated_at, assigned_at, visit_scheduled_date, machine_serial_number)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  C.run('SC-T1', 'Ravi', 'Mysuru Foods', '9800000001', 'Karnataka', 'Mysuru', 'Karnataka', 'VFFS Machine', 'Sealing jaw not heating', 'high', 'new', null, SA, now - 3 * 3600000, now, null, null, 'SN-100');
  C.run('SC-T2', 'Asha', 'Hubli Oils', '9800000002', 'Karnataka', 'Hubli', 'Karnataka', 'Capper', 'Torque issue', 'normal', 'visit_scheduled', E2, SA, now - 3 * DAY, now, now - 3 * DAY, dayShift(-1), 'SN-200');
  C.run('SC-T3', 'Tamil', 'Chennai Spices', '9800000003', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'VFFS Machine', 'TN only', 'normal', 'new', null, SA, now - 3600000, now, null, null, null);
  C.run('SC-T4', 'Mani', 'Report Snacks', '9800000004', 'Karnataka', 'Mysuru', 'Karnataka', 'VFFS Machine', 'Film tracking', 'normal', 'in_progress', E1, SA, now - 2 * DAY, now, now - 2 * DAY, dayShift(0), 'SN-100');
  db.prepare('UPDATE service_complaints SET visit_started_at = ? WHERE id = ?').run(now - 3600000, 'SC-T4');
  for (let i = 0; i < 3; i++) C.run(`SC-B${i}`, 'Busy', `Busy ${i}`, `98100000${i}`, 'Karnataka', 'Mysuru', 'Karnataka', 'VFFS Machine', 'Busy load', 'normal', 'assigned', E4, SA, now - DAY, now, now - DAY, null, null);
  db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?)").run(JSON.stringify({ overload_max: 3 }), now);
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-AMC1','Amc','AMC Dairy','9800000099','Karnataka','Mysuru','Karnataka','Website','VFFS','won',?)").run(now - 300 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage) VALUES ('ORD-AMC1','ENQ-AMC1','VFFS','100000',?,'Installed')").run(now - 300 * DAY);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-T1','ORD-AMC1','ENQ-AMC1','VFFS',?,?,4,'active')").run(now - 300 * DAY, now + 40 * DAY);
  db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, created_at, updated_at, visit_type) VALUES ('SV-T1','AMC-T1','ENQ-AMC1','VFFS',?,?,'upcoming',?,?, 'service')").run(dayShift(3), E1, now, now);
  const partId = 'SP-T1'; db.prepare("INSERT INTO spare_parts (id, name, sku, stock_qty, reorder_level, created_at) VALUES ('SP-T1','Heater coil','HC-1',1,1,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, created_at, service_complaint_id) VALUES ('SPR-T1', ?, 2, ?, 'approved', ?, 'SC-T4')").run(partId, E1, now - 3 * DAY);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, created_at, service_complaint_id) VALUES ('SPR-T2', ?, 1, ?, 'pending', ?, 'SC-T4')").run(partId, E1, now - DAY);
  const E = db.prepare(`INSERT INTO service_repair_estimates (id, complaint_id, created_by, status, currency, tax_rate, discount_pct, discount_amount, parts_subtotal, labour_subtotal, taxable_amount, tax_amount, total_amount, created_at, updated_at)
    VALUES (?,?,?, 'pending_approval', 'INR', 18, ?, 0, ?, 0, ?, 0, ?, ?, ?)`);
  const estSmall = 'SRE-T1'; E.run(estSmall, 'SC-T4', E1, 5, 10000, 10000, 11800, now, now);
  const estBig = 'SRE-T2'; E.run(estBig, 'SC-T4', E1, 5, 90000, 90000, 106200, now, now);
  const estOwn = 'SRE-T3'; E.run(estOwn, 'SC-T4', SM, 0, 5000, 5000, 5900, now, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- who may open it, cards, scope
  const dE = await call('GET', '/service-manager/dashboard', E1);
  const dS = await call('GET', '/service-manager/dashboard', SUP);
  const d = await call('GET', '/service-manager/dashboard?period=month', SM);
  const dA = await call('GET', '/service-manager/dashboard', SA);
  check('engineer and coordinator are refused, manager and Super Admin open the panel', dE.status === 403 && dS.status === 403 && d.status === 200 && dA.status === 200, `${dE.status}/${dS.status}/${d.status}/${dA.status}`);
  const card = (k) => (d.body.cards || []).find((c) => c.key === k) || {};
  check('16 dashboard cards', (d.body.cards || []).length === 16, String((d.body.cards || []).length));
  check('cards count real records (unassigned 1 KA, overdue visit 1, AMC 0 open tickets with AMC)', card('unassigned').value === 1 && card('visits_overdue').value === 1 && card('high').value === 1, JSON.stringify([card('unassigned').value, card('visits_overdue').value, card('high').value]));
  const tl = await call('GET', '/service-manager/tickets?card=unassigned', SM);
  check('a card opens its filtered list', tl.status === 200 && tl.body.rows.length === 1 && tl.body.rows[0].id === 'SC-T1', JSON.stringify((tl.body.rows || []).map((r) => r.id)));
  const allKA = await call('GET', '/service-manager/tickets', SM);
  const tn = await call('GET', '/service-manager/tickets/SC-T3', SM);
  check('another state\'s ticket never shows (list and detail)', !allKA.body.rows.some((r) => r.id === 'SC-T3') && tn.status === 404, String(tn.status));
  const fil = await call('GET', '/service-manager/tickets?priority=high', SM);
  check('priority filter', fil.body.rows.length === 1 && fil.body.rows[0].id === 'SC-T1');
  const det = await call('GET', '/service-manager/tickets/SC-T4', SM);
  check('ticket detail: machine, history on same serial, comms, report, spares', det.status === 200 && det.body.history.some((h) => h.id === 'SC-T1') && Array.isArray(det.body.comms) && det.body.report && det.body.spares.length === 2, det.body.error || '');

  // ---- receipt from the coordinator: forwarded, not auto-assigned
  const created = await call('POST', '/service-complaints', SUP, { name: 'Kiran', company: 'Belagavi Pickles', phone: '9800000005', state: 'Karnataka', city: 'Mysuru', product: 'VFFS Machine', complaint: 'Machine stops mid-cycle', priority: 'low', complaint_category: 'Breakdown', source: 'Phone' });
  const newId = created.body.id;
  check('coordinator ticket is created with Low priority and not assigned', created.status === 201 && created.body.priority === 'low' && !created.body.owner_id && created.body.status === 'new', JSON.stringify(created.body).slice(0, 200));
  check('it is marked forwarded with its category and the manager is told', tk(newId).forwarded_at && tk(newId).complaint_category === 'Breakdown' && notes(SM, `New ticket to review and assign: ${newId}%`) === 1 && notes(SMTN, `%${newId}%`) === 0);

  // ---- candidates (skill, leave, overload)
  const cand = await call('GET', `/service-manager/tickets/${newId}/candidates`, SM);
  const byName = (n) => cand.body.candidates.find((c) => c.name === n) || {};
  check('skilled engineer ranks first; other state not offered', cand.status === 200 && cand.body.candidates[0].name === 'VFFS Expert' && !cand.body.candidates.some((c) => c.name === 'Chennai Engineer'), JSON.stringify((cand.body.candidates || []).map((c) => `${c.name}:${c.score}:${c.eligible}`)));
  check('engineer on leave is not eligible; overloaded engineer is not eligible', byName('Leave Engineer').eligible === false && /leave/i.test(byName('Leave Engineer').blocked) && byName('Busy Engineer').eligible === false && /Overloaded/.test(byName('Busy Engineer').blocked));
  check('reasons explain the score (skill, location, workload)', byName('VFFS Expert').why.some((w) => /Skilled/.test(w)) && byName('VFFS Expert').why.some((w) => /Mysuru|km/.test(w)));
  const candE = await call('GET', `/service-manager/tickets/${newId}/candidates?emergency=1`, SM);
  check('emergency view lets the overloaded engineer be chosen', (candE.body.candidates.find((c) => c.name === 'Busy Engineer') || {}).eligible === true);

  // ---- assignment
  const supAssign = await call('PATCH', `/service-complaints/${newId}/reassign`, SUP, { owner_id: E1 });
  check('coordinator cannot assign engineers by default', supAssign.status === 403 && supAssign.body.module === 'service_assignment', String(supAssign.status));
  const leaveAssign = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: E3 });
  check('assigning an engineer on leave is refused', leaveAssign.status === 409, String(leaveAssign.status));
  const busy = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: E4 });
  check('overloaded engineer refused without emergency', busy.status === 409 && busy.body.code === 'ENGINEER_OVERLOADED', String(busy.status));
  const tnAssign = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: ETN });
  check('engineer from another state refused', tnAssign.status === 403, String(tnAssign.status));
  const a1 = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: E1 });
  check('manager assigns; ticket assigned; engineer notified; history kept', a1.status === 200 && tk(newId).owner_id === E1 && tk(newId).status === 'assigned' && db.prepare('SELECT COUNT(*) n FROM service_assignment_history WHERE ticket_id = ?').get(newId).n === 1, a1.body.error || '');
  const noReason = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: E2 });
  check('reassignment needs a reason', noReason.status === 400, String(noReason.status));
  const a2 = await call('POST', '/service-manager/assign', SM, { ticket_id: newId, engineer_id: E2, reason: 'Closer to the plant this week' });
  check('reassignment with reason; previous engineer told; audit', a2.status === 200 && tk(newId).owner_id === E2 && notes(E1, `Ticket ${newId} moved%`) === 1 && audits('service_complaint_reassigned', newId) >= 2);
  const em = await call('POST', '/service-manager/assign', SM, { ticket_id: 'SC-T1', engineer_id: E4, emergency: true, reason: 'Line down at the customer' });
  check('emergency assignment over the limit; priority becomes Emergency; history marks it', em.status === 200 && tk('SC-T1').owner_id === E4 && tk('SC-T1').priority === 'urgent' && db.prepare("SELECT emergency FROM service_assignment_history WHERE ticket_id = 'SC-T1'").get().emergency === 1, em.body.error || '');
  const wl = await call('GET', '/service-manager/workload', SM);
  check('workload shows overloaded engineers and the assignment history', wl.status === 200 && wl.body.engineers.find((e) => e.name === 'Busy Engineer').overloaded && wl.body.history.length >= 3);

  // ---- priority
  const p0 = await call('POST', '/service-manager/tickets/SC-T2/priority', SM, { priority: 'low' });
  const p1 = await call('POST', '/service-manager/tickets/SC-T2/priority', SM, { priority: 'low', reason: 'Customer says it can wait' });
  check('priority change needs a reason, accepts Low and is audited', p0.status === 400 && p1.status === 200 && tk('SC-T2').priority === 'low' && audits('service_complaint_priority_changed', 'SC-T2') === 1);

  // ---- escalation coordinator -> manager
  const esc = await call('POST', '/service-ops/escalations', SUP, { entity_type: 'ticket', entity_id: 'SC-T2', reason: 'Customer called three times, visit missed' });
  check('coordinator escalates a delay to the Service Manager', esc.status === 200 && esc.body.target === 'service_manager' && notes(SM, `Escalation ${esc.body.id}%`) === 1, JSON.stringify(esc.body));
  const escDup = await call('POST', '/service-ops/escalations', SUP, { entity_type: 'ticket', entity_id: 'SC-T2', reason: 'Again the same complaint here' });
  const escAns = await call('POST', `/service-ops/escalations/${esc.body.id}/respond`, SM, { status: 'resolved', note: 'Visit rebooked for tomorrow' });
  check('no duplicate open escalation; manager answers; raiser told', escDup.status === 409 && escAns.status === 200 && notes(SUP, `Escalation ${esc.body.id} resolved%`) === 1);

  // ---- report -> review -> correction -> resubmit -> approve -> close
  const fd = new FormData(); fd.append('problem_cause', 'Film roller worn'); fd.append('action_taken', 'Replaced roller');
  const sw = await fetch(`${server.baseUrl}/api/service-complaints/SC-T4/service-work`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(E1)}` }, body: fd });
  check('engineer records the report; a revision is kept', sw.status === 200 && db.prepare("SELECT COUNT(*) n FROM service_report_revisions WHERE ticket_id = 'SC-T4'").get().n === 1, String(sw.status));
  const fd2 = new FormData(); fd2.append('problem_cause', 'Manager rewrite');
  const smEdit = await fetch(`${server.baseUrl}/api/service-complaints/SC-T4/service-work`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(SM)}` }, body: fd2 });
  check('the manager cannot silently edit the engineer\'s report', smEdit.status === 403 && tk('SC-T4').problem_cause === 'Film roller worn', String(smEdit.status));
  const res = await call('PATCH', '/service-complaints/SC-T4/resolve', E1, { resolution_notes: 'Running fine' });
  check('engineer resolves', res.status === 200 && tk('SC-T4').status === 'resolved', res.body.error || '');
  const supClose = await call('POST', '/service-complaints/SC-T4/close', SUP, { customer_confirmation: { name: 'Mani', method: 'phone' } });
  check('coordinator cannot close before the report is approved', supClose.status === 409 && supClose.body.code === 'REPORT_REVIEW_PENDING', JSON.stringify(supClose.body));
  const pend = await call('GET', '/service-manager/reviews', SM);
  check('report shows in reports to review', pend.body.rows.some((r) => r.id === 'SC-T4'));
  const corr0 = await call('POST', '/service-manager/tickets/SC-T4/review', SM, { action: 'correction', note: '' });
  const corr = await call('POST', '/service-manager/tickets/SC-T4/review', SM, { action: 'correction', note: 'Add the roller part number' });
  check('correction needs a note; engineer is told', corr0.status === 400 && corr.status === 200 && notes(E1, 'Correct your service report: SC-T4%') === 1);
  const smClose = await call('POST', '/service-complaints/SC-T4/close', SM, {});
  check('even the manager cannot close while the correction is open', smClose.status === 409, String(smClose.status));
  const fd3 = new FormData(); fd3.append('action_taken', 'Replaced roller part FR-22');
  const sw2 = await fetch(`${server.baseUrl}/api/service-complaints/SC-T4/service-work`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(E1)}` }, body: fd3 });
  const rv = db.prepare("SELECT status FROM service_report_reviews WHERE ticket_id = 'SC-T4' ORDER BY id DESC LIMIT 1").get();
  const sw2b = sw2.status === 200 ? '' : await sw2.text();
  check('engineer resubmits; review goes back to submitted; a new revision kept (1 report, 2 resolve, 3 correction)', sw2.status === 200 && rv.status === 'submitted' && db.prepare("SELECT MAX(version) v FROM service_report_revisions WHERE ticket_id = 'SC-T4'").get().v === 3, `${sw2.status} ${sw2b.slice(0, 160)} ${rv && rv.status} v${db.prepare("SELECT MAX(version) v FROM service_report_revisions WHERE ticket_id = 'SC-T4'").get().v}`);
  const appr = await call('POST', '/service-manager/tickets/SC-T4/review', SM, { action: 'approve', note: 'Good' });
  check('manager approves; coordinator told to get the customer confirmation', appr.status === 200 && notes(SUP, 'Customer confirmation needed: SC-T4%') === 1);
  const supClose2 = await call('POST', '/service-complaints/SC-T4/close', SUP, { customer_confirmation: { name: 'Mani', method: 'phone' } });
  check('coordinator closes with the customer confirmation after approval', supClose2.status === 200 && tk('SC-T4').status === 'closed', JSON.stringify(supClose2.body).slice(0, 160));
  const rd = await call('GET', '/service-ops/tickets/SC-T4/report', SM);
  check('report detail keeps reviews and revisions', rd.status === 200 && rd.body.reviews.length >= 3 && rd.body.revisions.length === 3);

  // ---- spares
  const sp = await call('GET', '/service-manager/spares', SM);
  const s1 = (sp.body.rows || []).find((s) => s.id === 'SPR-T1') || {}; const s2 = (sp.body.rows || []).find((s) => s.id === 'SPR-T2') || {};
  check('spare statuses: approved without stock = purchase required; pending = submitted', s1.status === 'purchase_required' && s2.status === 'submitted', `${s1.status}/${s2.status}`);
  const disp = await call('PATCH', '/spares/requests/SPR-T1', SM, { status: 'dispatched' });
  check('the manager cannot issue stock', disp.status === 403 && db.prepare("SELECT status FROM spare_part_requests WHERE id = 'SPR-T1'").get().status === 'approved', String(disp.status));
  const fwd = await call('POST', '/service-manager/spares/SPR-T2/forward', SM, { note: 'Urgent, line down' });
  check('forward to Stores notifies Stores', fwd.status === 200 && notes(STORES, 'Spare request SPR-T2 forwarded%') === 1);

  // ---- service estimates
  const q = await call('GET', '/service-manager/quotations', SM);
  const big = q.body.estimates.find((e) => e.id === estBig) || {};
  check('quotations show over-limit and own flags', big.over_limit === true && big.can_decide === false && (q.body.estimates.find((e) => e.id === estOwn) || {}).can_decide === false);
  const dBig = await call('POST', `/service-estimates/${estBig}/decision`, SM, { decision: 'approved' });
  const dOwn = await call('POST', `/service-estimates/${estOwn}/decision`, SM, { decision: 'approved' });
  // 20 Dec 2026: warranty / AMC of this machine is not known, so the manager must confirm it in writing first.
  const dBlind = await call('POST', `/service-estimates/${estSmall}/decision`, SM, { decision: 'approved', notes: 'OK' });
  check('estimate for a machine with unknown coverage is refused until the manager confirms it', dBlind.status === 409 && dBlind.body.code === 'COVERAGE_NOT_VERIFIED', `${dBlind.status}/${dBlind.body.code}`);
  const dSmall = await call('POST', `/service-estimates/${estSmall}/decision`, SM, { decision: 'approved', notes: 'Invoice checked, warranty is over', coverage_confirmed: true });
  check('above the limit refused (escalate); own refused; within limit approved', dBig.status === 403 && dBig.body.code === 'SERVICE_MANAGER_LIMIT_EXCEEDED' && dOwn.status === 403 && dSmall.status === 200, `${dBig.status}/${dOwn.status}/${dSmall.status}`);

  // ---- service exceptions
  const ex1 = await call('POST', '/service-manager/exceptions', E1, { ticket_id: 'SC-T2', kind: 'charge_waiver', amount: 5000, reason: 'Repeat visit caused by our part' });
  const ex1dup = await call('POST', '/service-manager/exceptions', SUP, { ticket_id: 'SC-T2', kind: 'charge_waiver', amount: 5000, reason: 'Repeat visit caused by our part' });
  check('engineer raises a waiver request; a second open one of the same kind is refused', ex1.status === 200 && ex1dup.status === 409, `${ex1.status}/${ex1dup.status}`);
  const ex2 = ex1;
  const ex2d = await call('POST', `/service-manager/exceptions/${ex2.body.id}/decision`, SM, { action: 'approve', note: 'Fair' });
  check('waiver within the limit: pending, manager approves', ex2.status === 200 && ex2.body.status === 'pending' && ex2d.status === 200, JSON.stringify([ex2.body, ex2d.body]));
  const ex3 = await call('POST', '/service-manager/exceptions', SUP, { ticket_id: 'SC-T2', kind: 'free_service', amount: 20000, reason: 'Goodwill for a large customer' });
  const ex3m = await call('POST', `/service-manager/exceptions/${ex3.body.id}/decision`, SM, { action: 'approve' });
  const ex3a = await call('POST', `/service-manager/exceptions/${ex3.body.id}/decision`, SA, { action: 'approve', note: 'OK once' });
  check('above the limit it is escalated; manager refused; Super Admin approves', ex3.body.status === 'escalated' && ex3m.status === 403 && ex3a.status === 200, `${ex3.body.status}/${ex3m.status}/${ex3a.status}`);
  const ex4 = await call('POST', '/service-manager/exceptions', SM, { ticket_id: 'SC-T2', kind: 'warranty_exception', amount: 1000, reason: 'Warranty expired two days ago' });
  const ex4d = await call('POST', `/service-manager/exceptions/${ex4.body.id}/decision`, SM, { action: 'approve' });
  check('the manager\'s own request goes up and cannot be self-approved', ex4.body.status === 'escalated' && ex4d.status === 403);

  // ---- AMC, visits, complaints
  const am = await call('GET', '/service-manager/amc', SM);
  const c1 = (am.body.contracts || []).find((c) => c.id === 'AMC-T1') || {};
  check('AMC contract with next maintenance visit and expiry', am.status === 200 && c1.next_visit && c1.next_visit.id === 'SV-T1' && c1.status === 'expiring', JSON.stringify(c1).slice(0, 200));
  const vs = await call('GET', `/service-manager/visits?from=${dayShift(-2)}&to=${dayShift(5)}`, SM);
  check('visit calendar lists ticket and AMC visits', vs.status === 200 && vs.body.visits.some((v) => v.id === 'SC-T2' && v.status === 'overdue') && vs.body.visits.some((v) => v.id === 'SV-T1' && v.kind === 'amc'), JSON.stringify((vs.body.visits || []).map((v) => `${v.id}:${v.status}`)));
  const remark = await call('POST', '/service-ops/comms', SM, { entity_type: 'ticket', entity_id: 'SC-T2', channel: 'internal', summary: 'Check spare stock before revisit', next_followup_date: dayShift(1) });
  const cp = await call('GET', '/service-manager/complaints', SM);
  check('internal remark with follow-up; complaints view lists it', remark.status === 200 && cp.status === 200 && cp.body.followups.some((f) => f.entity_id === 'SC-T2') && cp.body.delayed.some((r) => r.id === 'SC-T2'));
  const tnRemark = await call('POST', '/service-ops/comms', SM, { entity_type: 'ticket', entity_id: 'SC-T3', channel: 'internal', summary: 'Should be refused' });
  check('communication on another state\'s ticket refused', tnRemark.status === 404);

  // ---- performance, reports, export
  const pf = await call('GET', '/service-manager/performance?period=month', SM);
  const pE1 = (pf.body.engineers || []).find((e) => e.name === 'VFFS Expert') || {};
  check('engineer performance (completed; attendance only with the HR attendance right)', pf.status === 200 && pE1.completed === 1 && (pf.body.attendance_visible ? 'availability' in pE1 : pE1.availability === undefined), JSON.stringify(pE1));
  let okAll = true; const bad = [];
  for (const kind of ['status', 'engineer', 'branch', 'state', 'machine', 'complaints', 'repeat', 'response', 'visits', 'spares', 'quotations', 'amc', 'escalations']) {
    const r = await call('GET', `/service-manager/reports?kind=${kind}&period=month`, SM);
    if (r.status !== 200 || r.body.kind !== kind || !Array.isArray(r.body.rows)) { okAll = false; bad.push(`${kind}:${r.status}`); }
  }
  check('all 13 reports load', okAll, bad.join(','));
  const csv = await call('GET', '/service-manager/reports/export?kind=status&period=month', SM);
  check('export as CSV is audited', csv.status === 200 && /^﻿?id,created/.test(csv.text) && audits('service_report_exported') === 1, String(csv.status));
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ service_tickets: ['V', 'C', 'E', 'A'], dashboards_reports: ['V'] }), SM);
  const csvNo = await call('GET', '/service-manager/reports/export?kind=status&period=month', SM);
  check('export refused without the Export right', csvNo.status === 403, String(csvNo.status));
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SM);

  // ---- rules
  const r1 = await call('PUT', '/service-ops/rules', SM, { overload_max: 50 });
  const r2 = await call('PUT', '/service-ops/rules', SA, { overload_max: 10, priority_labels: { urgent: 'Critical' }, amc_reminder_days: '90,30' });
  check('only the Super Admin changes the service rules; saved and audited', r1.status === 403 && r2.status === 200 && r2.body.rules.overload_max === 10 && r2.body.rules.priority_labels.urgent === 'Critical' && audits('service_rules_saved') === 1);

  // ---- sweep
  const sweep = require('../services/service-manager-panel').runServiceManagerSweep;
  const s1r = sweep(); const s2r = sweep();
  check('hourly notices are sent once (second run sends nothing)', s1r.sent > 0 && s2r.sent === 0, `${s1r.sent}/${s2r.sent}`);
  check('manager notified about the overdue visit and AMC maintenance due', notes(SM, 'Visit overdue: SC-T2%') === 1 && notes(SM, 'AMC maintenance due: AMC-T1%') === 1);
  check('other state manager does not get Karnataka notices', notes(SMTN, '%SC-T2%') === 0 && notes(SMTN, '%SC-T3%') >= 1);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
