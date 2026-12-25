'use strict';

/**
 * Three-panel brief §50 (12 Dec 2026): cross-panel journeys A–F through the real endpoints, isolated DB / server,
 * fictional data, no real e-mail / WhatsApp. Each step is checked from the panel that should see it.
 *  A Sales: Inside Sales registers → eligible Sales Engineer assigned → engineer's call = first contact → Inside Sales
 *    monitoring (dashboard, follow-ups, assignment history) → reports.
 *  B Service: Support Coordinator registers (machine + AMC verified) → Service Manager assigns → engineer books the visit,
 *    asks for a spare, works, reports → Service Manager approves the report → coordinator records feedback and closes →
 *    service history.
 *  C AMC renewal: follow-up → proposal prepared → approved (not by the preparer) → customer accepts → forwarded →
 *    renewed contract with new expiry and maintenance visits.
 *  D AMC preventive maintenance: visit due → customer confirmation → handover → Service Manager assigns → engineer
 *    completes with report → coordinator's tracking shows it done.
 *  E Wrong request type: unclear enquiry → Service (one ticket, source kept, no duplicate); → AMC (listed for the AMC
 *    Coordinator; sent back or handled with a note); a ticket that is really AMC goes to the AMC Coordinator.
 *  F Permission isolation between Inside Sales, Support Coordinator and AMC Coordinator (and state scope).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'three-panel-journeys', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seedThreePanel, dayShift, DAY } = require('./_three-panel-seed');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { /* empty */ }
  return { status: res.status, body: j || {} };
}
const ok2 = (r) => r.status === 200 || r.status === 201;
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id) || {};
const ticket = (id) => db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id) || {};
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action, id) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND entity_id = ?').get(action, String(id)).n;
const card = (d, k) => ((d.cards || []).find((c) => c.key === k) || {}).value;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const S = seedThreePanel(db, users);
  const { IS, SC, AC, SM, E1, SE, SA } = S;
  const now = Date.now();
  // Sales Engineer coverage (Bengaluru, pouch machines) and today's check-in; engineers checked in for visits.
  require('../services/sales-engineer-coverage').ensureSchema();
  db.prepare('INSERT INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) VALUES (?,?,?,0,?)').run(SE, 'Karnataka', 'Bengaluru', now);
  db.prepare('INSERT INTO sales_engineer_product_coverage (user_id, product_family, created_at) VALUES (?,?,?)').run(SE, 'Pouch Packing Machine', now);
  tb.checkInToday(db, [SE, E1]);
  db.prepare("UPDATE spare_parts SET stock_qty = 5 WHERE id = 'SP-T1'").run();
  const TN_AC = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES ('TN AMC Coordinator','actn@t.test','x','staff','amc_coordinator','state_wise','Tamil Nadu','Tamil Nadu',1,0,?, 'Active')").run(now).lastInsertRowid;

  /* ============================================================ A. SALES */
  await call('POST', '/attendance/check-in', IS, { lat: 12.97, lng: 77.59 }); // 23 Dec 2026 (DEF-IS-08): the day starts with check-in
  const c = await call('POST', '/leads', IS, { name: 'Journey Buyer', company: 'Journey Foods', phone: '9877700001', source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: 'Wants a 200 g pouch machine' });
  const jl = lead(c.body.id || (c.body.lead && c.body.lead.id));
  check('A1 Inside Sales registers a sales enquiry', ok2(c) && !!jl.id, `${c.status} ${c.body.error || ''}`);
  check('A2 assigned automatically to the eligible, checked-in Sales Engineer', jl.owner_id === SE && db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = ? AND method = 'auto'").get(jl.id).n >= 1, `owner ${jl.owner_id}`);
  const isCall = await call('POST', `/leads/${jl.id}/call-log`, IS, { direction: 'Outgoing', disposition: 'followup_required', remarks: 'x' });
  check('A3 Inside Sales cannot log a customer call', isCall.status === 403 || isCall.status === 409, String(isCall.status));
  const seCall = await call('POST', `/leads/${jl.id}/call-log`, SE, { direction: 'Outgoing', disposition: 'followup_required', remarks: 'Spoke to the buyer, sending specs', next_action: 'Send brochure', callback_at: `${dayShift(1)}T10:00` });
  check('A4 the Sales Engineer\'s call records the first contact (SLA met)', ok2(seCall) && !!lead(jl.id).first_contacted_at, `${seCall.status} ${seCall.body.error || ''}`);
  const range = `from=${dayShift(-30)}&to=${dayShift(0)}`;
  const d = await call('GET', `/enquiry-desk/panel/dashboard?${range}`, IS);
  check('A5 Inside Sales dashboard counts it (total, automatically assigned)', card(d.body, 'total') >= 4 && card(d.body, 'auto') >= 2, `total ${card(d.body, 'total')} auto ${card(d.body, 'auto')}`);
  const fu = await call('GET', `/enquiry-desk/panel/followups?${range}&tab=completed`, IS);
  check('A6 Follow-up Monitoring shows the completed contact (read-only)', (fu.body.rows || []).some((r) => r.lead_id === jl.id), `${fu.status} ${(fu.body.rows || []).length}`);
  const ah = await call('GET', `/enquiry-desk/panel/assignments?${range}&method=automatic`, IS);
  check('A7 Assignment & Routing history lists the automatic assignment', (ah.body.rows || []).some((r) => r.lead_id === jl.id), String((ah.body.rows || []).length));
  const rep = await call('GET', `/enquiry-desk/reports?${range}`, IS);
  const bySrc = (((rep.body.reports || {}).enquiries || {}).by_source || []).find((x) => /website/i.test(x.source || '')) || {};
  check('A8 reports include it by source', rep.status === 200 && bySrc.count >= 2, JSON.stringify(bySrc));

  /* ============================================================ B. SERVICE */
  const good = { name: 'Contact A1', company: 'Cust A1', phone: '9820000011', state: 'Karnataka', city: 'Mysuru', product: 'VFFS 300', machine_serial_number: 'SN-A1', lead_id: 'ENQ-A1', source: 'Phone', complaint_category: 'Breakdown', priority: 'high', complaint: 'Film cutter jams every 20 packs since morning', verified: true, idempotency_key: 'journey-b-1', confirm_new: true, duplicate_reason: 'Different fault: cutter jams; the open ticket is the annual check' };
  const t = await call('POST', '/service-coordinator/tickets', SC, good);
  const tid = t.body.id;
  check('B1 Support Coordinator registers the complaint (open ticket on the same machine: confirmed as a different fault); it goes to the Service Manager (no engineer)', ok2(t) && !!tid && !ticket(tid).owner_id && !!ticket(tid).forwarded_at, `${t.status} ${t.body.error || ''}`);
  const cov = await call('GET', '/service-coordinator/v2/coverage', SC);
  check('B2 coverage check: machine under an active AMC', ((cov.body.rows || []).find((r) => r.id === tid) || {}).coverage === 'amc', JSON.stringify((cov.body.rows || []).find((r) => r.id === tid) || {}).slice(0, 120));
  const asg = await call('POST', '/service-manager/assign', SM, { ticket_id: tid, engineer_id: E1 });
  check('B3 the Service Manager assigns the engineer', ok2(asg) && ticket(tid).owner_id === E1, `${asg.status} ${asg.body.error || ''}`);
  const scA = await call('POST', '/service-manager/assign', SC, { ticket_id: tid, engineer_id: S.E2 });
  check('B4 the Support Coordinator cannot assign engineers', scA.status === 403, String(scA.status));
  const sch = await call('POST', `/service-complaints/${tid}/visit/schedule`, E1, { visit_scheduled_date: dayShift(0) });
  const vc = await call('POST', `/service-coordinator/tickets/${tid}/visit-confirmation`, SC, { status: 'confirmed', confirmed_date: dayShift(0), availability: '10 am - 1 pm', address: 'Plant 1, Mysuru' });
  check('B5 engineer books the visit; the coordinator confirms it with the customer', ok2(sch) && ok2(vc), `${sch.status}/${vc.status} ${vc.body.error || sch.body.error || ''}`);
  const sp = await call('POST', '/spares/requests', E1, { part_id: 'SP-T1', qty: 1, service_complaint_id: tid, notes: 'Cutter blade' });
  const scSp = await call('GET', '/service-coordinator/v2/spares', SC);
  check('B6 engineer asks for a spare; the coordinator tracks it', ok2(sp) && (scSp.body.rows || []).some((r) => r.ticket === tid), `${sp.status} ${sp.body.error || ''}`);
  await call('POST', `/service-complaints/${tid}/visit/start`, E1, { check_in_gps_lat: 12.3, check_in_gps_lng: 76.6 });
  const sw = await call('POST', `/service-complaints/${tid}/service-work`, E1, { problem_cause: 'Blunt cutter blade', action_taken: 'Replaced blade and adjusted timing', service_work_notes: 'Ran 30 minutes without a jam' });
  const rs = await call('PATCH', `/service-complaints/${tid}/resolve`, E1, { resolution_notes: 'Blade replaced; machine running', problem_cause: 'Blunt cutter blade', action_taken: 'Replaced blade and adjusted timing' });
  if (!ok2(rs)) console.log('resolve:', rs.status, rs.body.error);
  const srp = await call('GET', '/service-coordinator/v2/service-reports', SC);
  check('B7 engineer records the work and resolves; the report waits for the Service Manager\'s review', ok2(sw) && ticket(tid).status === 'resolved' && (srp.body.rows || []).some((r) => r.id === tid), `${sw.status} ${ticket(tid).status} ${sw.body.error || ''}`);
  const rv = await call('POST', `/service-manager/tickets/${tid}/review`, SM, { action: 'approve', note: 'Good report' });
  const fbP = await call('GET', '/service-coordinator/v2/feedback?tab=pending', SC);
  check('B8 Service Manager approves the report; feedback call now due', ok2(rv) && (fbP.body.rows || []).some((r) => r.id === tid), `${rv.status} ${rv.body.error || ''}`);
  const cc = await call('POST', `/service-coordinator/tickets/${tid}/closure-confirmation`, SC, { status: 'confirmed', customer_name: 'Contact A1', method: 'phone', feedback_rating: 5 });
  const cl = await call('POST', `/service-complaints/${tid}/close`, SC, { closure_notes: 'Customer confirmed', customer_confirmation: cc.body.close_with });
  check('B9 the coordinator records the customer\'s confirmation and closes (authorised)', ok2(cc) && ok2(cl) && ticket(tid).status === 'closed', `${cc.status}/${cl.status} ${cl.body.error || cc.body.error || ''}`);
  const hist = await call('GET', '/service-coordinator/v2/history?q=SN-A1', SC);
  const ht = (hist.body.tickets || []).find((x) => x.id === tid) || {};
  check('B10 service history shows the ticket with its feedback', !!ht.id && ht.feedback && ht.feedback.rating === 5, JSON.stringify(ht).slice(0, 160));

  /* ============================================================ C. AMC RENEWAL */
  const X1 = S.X1; const rid = 'ARN-0001';
  const f1 = await call('POST', `/amc-coordinator/renewals/${X1}/followup`, AC, { interest: 'interested', summary: 'Customer wants to renew on the same terms', channel: 'call', next_followup_date: dayShift(2) });
  check('C1 renewal follow-up recorded (contract in the renewal window, proposal already asked for)', ok2(f1), `${f1.status} ${f1.body.error || ''}`);
  const prep = await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, SM, { value: 42000, coverage: 'non_comprehensive', duration_months: 12, visits_per_year: 4, note: 'Same terms, small increase' });
  const selfAp = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SM, { decision: 'approve' });
  const acAp = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, AC, { decision: 'approve' });
  const ap = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SA, { decision: 'approve', note: 'ok' });
  check('C2 proposal prepared by the Service Manager; not approvable by the preparer or the coordinator; approved by the Super Admin', ok2(prep) && selfAp.status === 403 && acAp.status === 403 && ok2(ap), [prep.status, selfAp.status, acAp.status, ap.status].join('/'));
  const qa = await call('GET', '/amc-coordinator/v2/quotations?tab=approved', AC);
  check('C3 the coordinator sees the approved proposal', (qa.body.rows || []).some((r) => r.id === rid), String((qa.body.rows || []).length));
  const acc = await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, { decision: 'accepted', note: 'PO to follow', accepted_how: 'purchase_order', accepted_ref: 'PO-3P-1' });
  check('C4 customer acceptance recorded; the approved renewal starts by itself (owner decision 21 Dec 2026)', ok2(acc) && acc.body.status === 'renewed', `${acc.status} ${JSON.stringify(acc.body)}`);
  const oldA = db.prepare('SELECT * FROM amc WHERE id = ?').get(X1);
  const rn = await call('POST', `/amc/${X1}/renew`, AC, {});
  const newA = db.prepare('SELECT * FROM amc WHERE id = ?').get(acc.body.new_amc_id || '') || {};
  check('C5 renewed contract on exactly the approved terms; new expiry about 12 months after', rn.status === 409 /* never twice */ && newA.amc_value === 42000 && newA.renewed_from_id === X1 && newA.expiry_date > oldA.expiry_date && Math.round((newA.expiry_date - newA.start_date) / (30.44 * DAY)) === 12, `${rn.status} ${rn.body.error || ''} ${newA.amc_value}`);
  const nv = db.prepare('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?').get(newA.id || '').n;
  const ad = await call('GET', '/amc-coordinator/v2/dashboard?period=month', AC);
  const renRow = db.prepare('SELECT status, new_amc_id FROM amc_renewals WHERE id = ?').get(rid) || {};
  check('C6 maintenance schedule created for the new contract; the renewal record points to it (the Renewed card counts it once it starts)', nv === 4 && renRow.new_amc_id === newA.id && ad.status === 200, `visits ${nv} renewal ${JSON.stringify(renRow)}`);
  check('C7 never automatic: no contract renewed without these steps (the other expiring contract stays as it was)', db.prepare("SELECT COUNT(*) n FROM amc WHERE renewed_from_id = 'AMC-X3'").get().n === 0);

  /* ============================================================ D. AMC PREVENTIVE MAINTENANCE */
  db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at) VALUES ('SV-J1', ?, 'ENQ-A2', 'VFFS 300', ?, NULL, 'upcoming', '[]', ?, ?)").run(S.X2, dayShift(2), now, now);
  const due = await call('GET', '/amc-coordinator/v2/visits?tab=due', AC);
  check('D1 maintenance due shows in visit tracking', (due.body.rows || []).some((v) => v.id === 'SV-J1'), JSON.stringify(due.body.counts || {}));
  const conf = await call('POST', '/amc-coordinator/pm/SV-J1/confirmation', AC, { status: 'confirmed', confirmed_date: dayShift(2), availability: 'Morning' });
  const ho = await call('POST', '/amc-coordinator/pm/SV-J1/handover', AC, { service_type: 'Preventive maintenance', priority: 'normal', instructions: 'Gate pass at security' });
  check('D2 customer confirms the date; visit handed to the Service Manager', ok2(conf) && ok2(ho) && !!ho.body.id, `${conf.status}/${ho.status} ${ho.body.error || conf.body.error || ''}`);
  const acAssign = await call('PATCH', '/amc/visits/SV-J1/reassign', AC, { owner_id: E1 });
  const hr = await call('POST', `/amc-coordinator/handovers/${ho.body.id}/review`, SM, { owner_id: E1, note: 'Assigned' });
  check('D3 the coordinator cannot assign; the Service Manager assigns the engineer', acAssign.status === 403 && ok2(hr) && db.prepare("SELECT owner_id FROM service_visits WHERE id = 'SV-J1'").get().owner_id === E1, `${acAssign.status}/${hr.status} ${hr.body.error || ''}`);
  db.prepare("UPDATE service_visits SET scheduled_date = ? WHERE id = 'SV-J1'").run(dayShift(0)); // the visit day
  const st = await call('POST', '/amc/visits/SV-J1/start', E1, { gps_lat: 12.3, gps_lng: 76.6 });
  const w = await call('POST', '/amc/visits/SV-J1/service-work', E1, { problem_cause: 'Routine check', action_taken: 'Cleaned jaws, greased guides', service_work_notes: 'All good', machine_condition: 'optimal' });
  const cp = await call('PATCH', '/amc/visits/SV-J1/complete', E1, { diagnosis_notes: 'Customer signed off' });
  check('D4 engineer completes the maintenance with the report', ok2(st) && ok2(w) && ok2(cp) && db.prepare("SELECT status FROM service_visits WHERE id = 'SV-J1'").get().status === 'completed', [st.status, w.status, cp.status, cp.body.error || w.body.error || st.body.error || ''].join('/'));
  const done = await call('GET', '/amc-coordinator/v2/visits?tab=done', AC);
  const dv = (done.body.rows || []).find((v) => v.id === 'SV-J1') || {};
  check('D5 the coordinator\'s tracking shows it done with the report; schedule updated', !!dv.id && /Submitted|Done|report/i.test(String(dv.report)), JSON.stringify(dv).slice(0, 200));

  /* ============================================================ E. WRONG REQUEST TYPE */
  const LR = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at, request_type, routing_status, routing_note) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka',?,?,'request_pending',?,'review','pending_review','Unclear message')");
  LR.run('ENQ-E1', 'Ekta', 'Unclear One', '9866600001', 'WhatsApp', 'Machine stopped', now - 3600000);
  LR.run('ENQ-E2', 'Farid', 'Unclear Two', '9866600002', 'Google Ads', 'Maintenance contract', now - 3600000);
  LR.run('ENQ-E3', 'Gita', 'Unclear Three', '9866600003', 'Website', 'Annual service', now - 3600000);
  const e1 = await call('POST', '/enquiry-desk/routing/ENQ-E1/classify', IS, { type: 'service', reason: 'Customer says the machine stopped' });
  const ref = lead('ENQ-E1').routed_ref;
  const scList = await call('GET', `/service-coordinator/v2/list?search=${encodeURIComponent(ref || 'none')}`, SC);
  check('E1 Inside Sales sends the unclear request to Service: one ticket for the Support Coordinator, source kept', ok2(e1) && !!ref && (scList.body.rows || []).some((r) => r.id === ref) && lead('ENQ-E1').source === 'WhatsApp' && ticket(ref).source, `${e1.status} ${ref} ${e1.body.error || ''}`);
  const e1b = await call('POST', '/enquiry-desk/routing/ENQ-E1/classify', IS, { type: 'service', reason: 'again' });
  check('E2 classifying again is refused: no duplicate ticket', e1b.status === 409 && db.prepare('SELECT COUNT(*) n FROM service_complaints WHERE phone = ?').get('9866600001').n === 1, String(e1b.status));
  await call('POST', '/enquiry-desk/routing/ENQ-E2/classify', IS, { type: 'amc', reason: 'Asks for a maintenance contract' });
  await call('POST', '/enquiry-desk/routing/ENQ-E3/classify', IS, { type: 'amc', reason: 'Asks for annual service' });
  const intake = await call('GET', '/amc-coordinator/v2/requests?tab=intake', AC);
  const dashAc = await call('GET', '/amc-coordinator/v2/dashboard?period=month', AC);
  check('E3 AMC enquiries reach the AMC Coordinator (From intake tab and the New AMC Requests card)', ['ENQ-E2', 'ENQ-E3'].every((id) => (intake.body.rows || []).some((r) => r.id === id)) && card(dashAc.body, 'new_requests') >= 3 && notes(AC, 'New AMC request ENQ-E2%') === 1, `${intake.status} ${(intake.body.rows || []).map((r) => r.id).join(',')} card ${card(dashAc.body, 'new_requests')}`);
  const tnIntake = await call('GET', '/amc-coordinator/v2/requests?tab=intake', TN_AC);
  check('E4 another state\'s AMC Coordinator does not see them', !(tnIntake.body.rows || []).some((r) => r.id === 'ENQ-E2'), String((tnIntake.body.rows || []).length));
  const na0 = await call('POST', '/amc-coordinator/v2/intake/ENQ-E2/not-amc', AC, { reason: 'no' });
  const na = await call('POST', '/amc-coordinator/v2/intake/ENQ-E2/not-amc', AC, { reason: 'Customer actually wants a new machine' });
  const desk = await call('GET', '/enquiry-desk?queue=routing', IS);
  const inRouting = (desk.body.items || []).some((r) => r.id === 'ENQ-E2');
  check('E5 the AMC Coordinator sends a wrong one back (reason needed) to Inside Sales\' request-type check', na0.status === 400 && ok2(na) && lead('ENQ-E2').request_type === 'review' && inRouting && audits('request_type_correction', 'ENQ-E2') === 1, `${na0.status}/${na.status} routing ${inRouting}`);
  const hd0 = await call('POST', '/amc-coordinator/v2/intake/ENQ-E3/handled', AC, { note: 'ok' });
  const hd = await call('POST', '/amc-coordinator/v2/intake/ENQ-E3/handled', AC, { note: 'Customer has no machine from us; told them to buy one first' });
  const intake2 = await call('GET', '/amc-coordinator/v2/requests?tab=intake', AC);
  check('E6 handled with a note: leaves the list, enquiry kept with the note and audit', hd0.status === 400 && ok2(hd) && !(intake2.body.rows || []).some((r) => r.id === 'ENQ-E3') && lead('ENQ-E3').routing_status === 'handled' && /no machine/.test(lead('ENQ-E3').routing_note) && audits('amc_intake_handled', 'ENQ-E3') === 1, `${hd0.status}/${hd.status}`);
  const ct = await call('POST', '/service-coordinator/v2/tickets/SC-T1/correct-type', SC, { to_type: 'amc', reason: 'Customer wants an AMC quote, not a repair' });
  check('E7 a ticket that is really AMC goes to the AMC Coordinator (ticket kept as it is)', ok2(ct) && notes(AC, '%SC-T1%') >= 1 && ticket('SC-T1').status === 'new', `${ct.status} ${ct.body.error || ''}`);

  /* ============================================================ F. PERMISSION ISOLATION */
  const F = async (uid, path, method = 'GET', body) => (await call(method, path, uid, body)).status;
  const isOut = [await F(IS, '/service-complaints'), await F(IS, '/amc'), await F(IS, '/service-coordinator/v2/dashboard'), await F(IS, '/amc-coordinator/v2/dashboard'), await F(IS, '/service-coordinator/tickets', 'POST', good)];
  check('F1 Inside Sales: no service or AMC records or actions', isOut.every((s) => s === 403), isOut.join('/'));
  const scOut = [await F(SC, '/enquiry-desk/panel/dashboard'), await F(SC, '/amc-coordinator/v2/dashboard'), await F(SC, '/amc-coordinator/v2/requests/AMR-0001/validate', 'POST', { note: 'checked' }), await F(SC, '/service-coordinator/v2/settings', 'PUT', { response_hours: 2 })];
  check('F2 Support Coordinator: no Inside Sales or AMC panel, no settings', scOut.every((s) => s === 403), scOut.join('/'));
  const acOut = [await F(AC, '/enquiry-desk/panel/dashboard'), await F(AC, '/service-coordinator/v2/dashboard'), await F(AC, '/service-manager/assign', 'POST', { ticket_id: 'SC-T1', engineer_id: E1 }), await F(AC, '/amc-coordinator/v2/settings', 'PUT', { request_overdue_days: 9 })];
  check('F3 AMC Coordinator: no Inside Sales or Support panel, no engineer assignment, no settings', acOut.every((s) => s === 403), acOut.join('/'));
  const own = [await F(IS, '/enquiry-desk/panel/dashboard'), await F(SC, '/service-coordinator/v2/dashboard'), await F(AC, '/amc-coordinator/v2/dashboard')];
  check('F4 each role opens its own panel', own.every((s) => s === 200), own.join('/'));
  const tnVal = await F(TN_AC, '/amc-coordinator/v2/requests/AMR-0001/validate', 'POST', { note: 'checked' });
  const tnT = await F(S.SCTN, '/service-coordinator/tickets/SC-T2');
  check('F5 state scope: Tamil Nadu coordinators cannot act on Karnataka records', tnVal === 404 && (tnT === 404 || tnT === 403), `${tnVal}/${tnT}`);
  const seOut = [await F(SE, '/service-coordinator/v2/dashboard'), await F(SE, '/amc-coordinator/v2/dashboard'), await F(SE, '/enquiry-desk/panel/dashboard')];
  check('F6 a Sales Engineer opens none of the three coordinator panels', seOut.every((s) => s === 403), seOut.join('/'));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
