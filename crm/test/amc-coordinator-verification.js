'use strict';

/**
 * AMC Coordinator panel (spec 2.11, 4 Dec 2026). Isolated DB / server.
 * Covers spec s14: contract visibility (state scope), expiry calculations, configurable reminder periods, duplicate
 * reminder prevention, renewal follow-up, proposal request -> preparation (manager) -> approval (AMC Approve, not the
 * preparer) -> customer acceptance / rejection -> forward -> renewal contract on the approved terms, preventive
 * maintenance scheduling and customer visit confirmation, Service Manager handover (no duplicates, status tracking),
 * service report status, permission restrictions (no price / terms / cancel / engineer assignment / report edit /
 * visit completion by the coordinator), audit history, reports and export right.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-coordinator', isolate: true });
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
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?, 'Active')");
  const AC = U.run('KA AMC Coordinator', 'ac@t.test', 'amc_coordinator', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SM = U.run('KA Service Manager', 'sm@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SH = U.run('KA State Head', 'sh@t.test', 'state_head', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const E1 = U.run('KA Engineer', 'e1@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SA = users.admin;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?,?,?,?,'Website','VFFS','won',?)");
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  { const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name); [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); }); }
  require('../services/service-ops-core').ensureSchema();
  const A = db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage) VALUES (?,?,?,'VFFS 300',?,?,4,'active',?,?)");
  const mk = (n, state, days, value) => { const id = `A${n}`; L.run(`ENQ-${id}`, `Contact ${id}`, `Customer ${id}`, `98000001${n}${n}`, state, state === 'Karnataka' ? 'Mysuru' : 'Chennai', state, now - 500 * DAY); O.run(`ORD-${id}`, `ENQ-${id}`, now - 450 * DAY, now - 430 * DAY); A.run(`AMC-${id}`, `ORD-${id}`, `ENQ-${id}`, now - (365 - days) * DAY, now + days * DAY, value, 'non_comprehensive'); return `AMC-${id}`; };
  const A1 = mk(1, 'Karnataka', 20, 40000); const A2 = mk(2, 'Karnataka', 50, 30000); const A3 = mk(3, 'Karnataka', -10, 25000); const A4 = mk(4, 'Karnataka', 200, 50000); const A5 = mk(5, 'Karnataka', 80, 35000); const ATN = mk(6, 'Tamil Nadu', 20, 20000);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-A1','SN-A1','VFFS 300','ENQ-A1','ORD-A1',?,?)").run(now, now);
  const V = db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at, visit_started_at, action_taken) VALUES (?,?,?,'VFFS 300',?,?,?,'[]',?,?,?,?)");
  V.run('SV-1', A1, 'ENQ-A1', dayShift(-90), E1, 'completed', now, now, now - 90 * DAY, 'Changed belts');
  V.run('SV-2', A1, 'ENQ-A1', dayShift(5), E1, 'upcoming', now, now, null, null);
  V.run('SV-3', A1, 'ENQ-A1', dayShift(-3), E1, 'upcoming', now, now, null, null);
  V.run('SV-4', A4, 'ENQ-A4', dayShift(40), null, 'upcoming', now, now, null, null);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- access + visibility
  const dE = await call('GET', '/amc-coordinator/dashboard', E1); const dM = await call('GET', '/amc-coordinator/dashboard', SM);
  const d = await call('GET', '/amc-coordinator/dashboard', AC); const dA = await call('GET', '/amc-coordinator/dashboard', SA);
  check('engineer and Service Manager refused; AMC Coordinator and Super Admin open the panel', dE.status === 403 && dM.status === 403 && d.status === 200 && dA.status === 200, `${dE.status}/${dM.status}/${d.status}/${dA.status}`);
  const card = (k) => ((d.body.cards || []).find((c) => c.key === k) || {}).value;
  check('12 dashboard cards', (d.body.cards || []).length === 12, String((d.body.cards || []).length));
  const list = await call('GET', '/amc-coordinator/contracts', AC); const tn = await call('GET', `/amc-coordinator/contracts/${ATN}`, AC);
  check('contract visibility: another state\'s contract never shows (list, detail)', list.body.rows.length === 5 && !list.body.rows.some((r) => r.id === ATN) && tn.status === 404, `${list.body.rows.length}/${tn.status}`);

  // ---- expiry calculations
  check('expiry cards: active 4, 30 days 1, 60 days 2, expired 1', card('active') === 4 && card('exp30') === 1 && card('exp60') === 2 && card('expired') === 1, JSON.stringify([card('active'), card('exp30'), card('exp60'), card('expired')]));
  const c30 = await call('GET', '/amc-coordinator/contracts?card=exp30', AC);
  check('a card opens its filtered contracts', c30.body.rows.length === 1 && c30.body.rows[0].id === A1);
  const ex = await call('GET', '/amc-coordinator/expiry', AC);
  check('expiry buckets 90 / 60 / 30 / 7 / expired', ex.body.buckets['90'] === 1 && ex.body.buckets['60'] === 1 && ex.body.buckets['30'] === 1 && ex.body.buckets['7'] === 0 && ex.body.buckets.expired === 1, JSON.stringify(ex.body.buckets));
  const det = await call('GET', `/amc-coordinator/contracts/${A1}`, AC);
  const c1 = det.body.contract || {};
  check('contract detail: machine, serial, installation, coverage, frequency, planned / done / pending visits', c1.serial === 'SN-A1' && !!c1.installed && /Non-comprehensive/.test(c1.coverage_label) && c1.frequency === 4 && c1.visits_planned === 3 && c1.visits_done === 1 && c1.visits_pending === 2, JSON.stringify(c1));

  // ---- configurable periods
  const r0 = await call('PUT', '/service-ops/rules', AC, { amc_reminder_days: [45, 15] });
  const r1 = await call('PUT', '/service-ops/rules', SA, { amc_reminder_days: [45, 15] });
  const ex2 = await call('GET', '/amc-coordinator/expiry', AC);
  check('reminder periods are set by the Super Admin only and change the buckets', r0.status === 403 && r1.status === 200 && ex2.body.buckets['45'] === 1 && ex2.body.buckets['15'] === 0 && ex2.body.buckets['60'] === undefined, JSON.stringify(ex2.body.buckets));
  await call('PUT', '/service-ops/rules', SA, { amc_reminder_days: [90, 60, 30, 7] });

  // ---- reminders once + renewal follow-up records
  const sweep = require('../services/amc-coordinator-panel').runAmcCoordinatorSweep;
  const s1 = sweep(); const s2 = sweep();
  check('hourly sweep: expiry reminders per contract and period, follow-up records created', s1.sent > 0 && notes(AC, `AMC expiring in 30 days%${A1}%`) === 1 && notes(AC, `AMC expired: ${A3}%`) === 1 && s1.renewals_started === 5 /* 21 Dec 2026: also the contract of a state without a coordinator */, JSON.stringify(s1));
  check('duplicate reminder prevention (second run sends nothing)', s2.sent === 0 && s2.renewals_started === 0 && notes(AC, `AMC expiring in 30 days%${A1}%`) === 1, JSON.stringify(s2));
  check('no reminder for another state\'s contract', notes(AC, `%${ATN}%`) === 0);

  // ---- coordination fields; no terms
  const co0 = await call('PUT', `/amc-coordinator/contracts/${A1}/coordination`, AC, { contact_name: 'Plant head', amc_value: 1 });
  const co1 = await call('PUT', `/amc-coordinator/contracts/${A1}/coordination`, AC, { contact_name: 'Plant head', contact_phone: '9811111111', service_location: 'Plant 2' });
  check('coordination details saved; price / terms refused (AMC_TERMS_LOCKED), value unchanged', co0.status === 403 && co0.body.code === 'AMC_TERMS_LOCKED' && co1.status === 200 && db.prepare('SELECT amc_value FROM amc WHERE id = ?').get(A1).amc_value === 40000, `${co0.status}/${co1.status}`);

  // ---- renewal follow-up
  const f0 = await call('POST', `/amc-coordinator/renewals/${A1}/followup`, AC, { interest: 'interested', summary: '' });
  const f1 = await call('POST', `/amc-coordinator/renewals/${A1}/followup`, AC, { interest: 'interested', summary: 'Customer wants to renew' });
  const f2 = await call('POST', `/amc-coordinator/renewals/${A1}/followup`, AC, { interest: 'interested', summary: 'Customer wants to renew, asks for 6 visits', objections: 'Price too high last year', customer_response: 'Send proposal', next_followup_date: dayShift(2), channel: 'whatsapp' });
  check('renewal follow-up needs what was said and a next date; saved with interest, objections, response', f0.status === 400 && f1.status === 400 && f2.status === 200 && f2.body.renewal.interest === 'interested' && f2.body.renewal.objections === 'Price too high last year', `${f0.status}/${f1.status}/${f2.status}`);
  check('renewal communication kept against the contract', db.prepare("SELECT COUNT(*) n FROM service_comms WHERE entity_type = 'amc' AND entity_id = ? AND kind = 'renewal'").get(A1).n === 1);

  // ---- proposal: request -> prepare -> approve
  const q0 = await call('POST', `/amc-coordinator/renewals/${A1}/request-proposal`, AC, { note: 'x' });
  const q1 = await call('POST', `/amc-coordinator/renewals/${A1}/request-proposal`, AC, { note: '6 visits a year, comprehensive if possible' });
  const q2 = await call('POST', `/amc-coordinator/renewals/${A1}/request-proposal`, AC, { note: '6 visits a year, comprehensive if possible' });
  const rid = q1.body.id;
  check('proposal request needs details; Service Manager told; a second request refused', q0.status === 400 && q1.status === 200 && notes(SM, `Renewal proposal needed: ${A1}`) === 1 && q2.status === 409, `${q0.status}/${q1.status}/${q2.status}`);
  const p0 = await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, AC, { value: 1000, coverage: 'comprehensive', duration_months: 12, visits_per_year: 6 });
  const p1 = await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, SM, { value: 48000, coverage: 'gold', duration_months: 12, visits_per_year: 6 });
  const p2 = await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, SM, { value: 48000, coverage: 'comprehensive', duration_months: 12, visits_per_year: 6, note: 'Spares included' });
  check('the coordinator cannot change price or terms; the manager prepares them (validated)', p0.status === 403 && p0.body.code === 'AMC_TERMS_CHANGE_NEEDS_MANAGER' && p1.status === 400 && p2.status === 200 && p2.body.changes.length === 3, `${p0.status}/${p1.status}/${p2.status} ${JSON.stringify(p2.body.changes)}`);
  check('approvers told (not the preparer)', notes(SA, `Renewal proposal to approve: ${A1}`) === 1 && notes(SM, `Renewal proposal to approve: ${A1}`) === 0);
  const ap0 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SM, { decision: 'approve' });
  const ap1 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, AC, { decision: 'approve' });
  const ap2 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SA, { decision: 'return' });
  const ap3 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SA, { decision: 'return', note: 'Make it 46,000' });
  check('approval: not by the preparer, not by the coordinator; sending back needs a note', ap0.status === 403 && ap0.body.code === 'AMC_PROPOSAL_SELF_APPROVAL' && ap1.status === 403 && ap2.status === 400 && ap3.status === 200 && notes(SM, `Renewal proposal sent back: ${A1}`) === 1, `${ap0.status}/${ap1.status}/${ap2.status}/${ap3.status}`);
  const cd0 = await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, { decision: 'accepted' });
  await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, SM, { value: 46000, coverage: 'comprehensive', duration_months: 12, visits_per_year: 6, note: 'Spares included, agreed price' });
  const ap4 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SA, { decision: 'approve', note: 'ok' });
  check('the customer decides only on an approved proposal; approval tells the coordinator', cd0.status === 409 && ap4.status === 200 && notes(AC, `Renewal proposal approved: ${A1}`) === 1, `${cd0.status}/${ap4.status}`);
  const pend = await call('GET', '/amc-coordinator/dashboard', AC);
  check('approved proposal counts as a customer confirmation pending', ((pend.body.cards || []).find((c) => c.key === 'confirm') || {}).value >= 1);

  // ---- renew guard, acceptance, forward, renewal on approved terms
  const rg0 = await call('POST', `/amc/${A2}/renew`, AC, { amc_value: 1 });
  check('the coordinator cannot set a price through the renew address', rg0.status === 403 && rg0.body.code === 'AMC_TERMS_CHANGE_NEEDS_MANAGER' && db.prepare('SELECT COUNT(*) n FROM amc WHERE renewed_from_id = ?').get(A2).n === 0, String(rg0.status));
  const acc0 = await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, { decision: 'accepted', note: 'PO to follow' });
  const fin0 = await call('POST', `/amc-coordinator/proposals/${rid}/finalise`, AC, {});
  const acc = await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, { decision: 'accepted', note: 'PO to follow', accepted_how: 'purchase_order', accepted_ref: 'PO-77' });
  const fw = await call('POST', `/amc-coordinator/proposals/${rid}/forward`, AC, { note: 'Start from expiry' });
  check('acceptance needs how and its reference; then the renewal starts by itself, nothing left to forward', acc0.status === 400 && acc0.body.code === 'AMC_ACCEPTANCE_REQUIRED' && acc.status === 200 && acc.body.status === 'renewed' && fw.status === 409 && notes(SM, `Renewal confirmed by the customer: ${A1}`) === 1, `${acc0.status}/${acc.status}/${fw.status}`);
  const rn = await call('POST', `/amc/${A1}/renew`, AC, { amc_value: 1, coverage: 'labour_only', duration_months: 60 });
  const newA = db.prepare('SELECT * FROM amc WHERE id = ?').get(acc.body.new_amc_id || '') || {};
  check('coordinator finalise refused; the new contract has exactly the approved terms; a second renewal is refused', fin0.status === 403 && rn.status === 409 && rn.body.renewed_into === newA.id && newA.accepted_ref === 'PO-77' && Number(newA.approved_by) === Number(SA) && newA.amc_value === 46000 && newA.coverage === 'comprehensive' && newA.visits_per_year === 6 && Math.round((newA.expiry_date - newA.start_date) / (30.44 * DAY)) === 12, JSON.stringify([fin0.status, rn.status, newA.amc_value, newA.coverage, newA.visits_per_year]));
  check('renewal record marked renewed with the new contract', db.prepare('SELECT status, new_amc_id FROM amc_renewals WHERE id = ?').get(rid).new_amc_id === newA.id);

  // second path: State Head prepares, Service Manager approves, Service Manager finalises
  await call('POST', `/amc-coordinator/renewals/${A5}/request-proposal`, AC, { note: 'Same terms as last year' });
  const r5 = db.prepare("SELECT id FROM amc_renewals WHERE amc_id = ? AND status = 'proposal_requested'").get(A5).id;
  const p5 = await call('POST', `/amc-coordinator/proposals/${r5}/prepare`, SH, { value: 35000, coverage: 'non_comprehensive', duration_months: 12, visits_per_year: 4 });
  const a5 = await call('POST', `/amc-coordinator/proposals/${r5}/decision`, SM, { decision: 'approve' });
  const c5 = await call('POST', `/amc-coordinator/proposals/${r5}/customer`, AC, { decision: 'accepted', accepted_how: 'email', accepted_ref: 'Mail 12 Dec' });
  const f5 = await call('POST', `/amc-coordinator/proposals/${r5}/finalise`, SM, {});
  check('State Head prepares, Service Manager approves; it starts with the acceptance and cannot be created twice', p5.status === 200 && a5.status === 200 && f5.status === 409 && db.prepare('SELECT amc_value FROM amc WHERE id = ?').get(c5.body.new_amc_id).amc_value === 35000 && db.prepare('SELECT COUNT(*) n FROM amc WHERE renewed_from_id = ?').get(A5).n === 1, `${p5.status}/${a5.status}/${f5.status}`);

  // rejection path
  await call('POST', `/amc-coordinator/renewals/${A2}/request-proposal`, AC, { note: 'Customer wants a quote' });
  const r2 = db.prepare("SELECT id FROM amc_renewals WHERE amc_id = ? AND status = 'proposal_requested'").get(A2).id;
  await call('POST', `/amc-coordinator/proposals/${r2}/prepare`, SM, { value: 30000, coverage: 'non_comprehensive', duration_months: 12, visits_per_year: 4 });
  await call('POST', `/amc-coordinator/proposals/${r2}/decision`, SA, { decision: 'approve' });
  const rj0 = await call('POST', `/amc-coordinator/proposals/${r2}/customer`, AC, { decision: 'rejected' });
  const rj1 = await call('POST', `/amc-coordinator/proposals/${r2}/customer`, AC, { decision: 'rejected', note: 'Moving to in-house maintenance' });
  check('customer rejection needs the reason; the manager is told', rj0.status === 400 && rj1.status === 200 && notes(SM, `Renewal rejected by the customer: ${A2}`) === 1, `${rj0.status}/${rj1.status}`);
  const pq = await call('GET', '/amc-coordinator/proposals?box=all', SM);
  check('proposal tracking for the manager (all renewals with status)', pq.status === 200 && pq.body.rows.length >= 3 && pq.body.can.prepare === true && pq.body.can.approve === true);

  // ---- permission restrictions on the AMC screens
  const cx = await call('PATCH', `/amc/${A4}/status`, AC, { status: 'cancelled' });
  const rs = await call('PATCH', '/amc/visits/SV-4/reassign', AC, { owner_id: E1 });
  const sw = await call('POST', '/amc/visits/SV-1/service-work', AC, { problem_cause: 'x', action_taken: 'y' });
  const cp = await call('PATCH', '/amc/visits/SV-2/complete', AC, {});
  check('coordinator cannot cancel a contract, assign engineers, write the report or complete a visit', cx.status === 403 && rs.status === 403 && rs.body.module === 'service_assignment' && sw.status === 403 && cp.status === 403, [cx.status, rs.status, sw.status, cp.status].join('/'));

  // ---- preventive maintenance + visit confirmation
  const pm = await call('GET', '/amc-coordinator/pm', AC);
  const sv2 = pm.body.rows.find((v) => v.id === 'SV-2') || {}; const sv3 = pm.body.rows.find((v) => v.id === 'SV-3') || {};
  check('maintenance schedule: visit number, due / overdue, previous maintenance', sv2.due === true && sv3.overdue === true && sv2.number >= 2 && sv2.previous && sv2.previous.id === 'SV-1', JSON.stringify({ sv2, sv3 }).slice(0, 300));
  const vc0 = await call('POST', '/amc-coordinator/pm/SV-2/confirmation', AC, { status: 'proposed' });
  const vc1 = await call('POST', '/amc-coordinator/pm/SV-2/confirmation', AC, { status: 'confirmed', confirmed_date: dayShift(5), availability: 'Morning' });
  const d2 = await call('GET', '/amc-coordinator/dashboard', AC);
  check('customer visit confirmation (date required) shows as a scheduled visit', vc0.status === 400 && vc1.status === 200 && ((d2.body.cards || []).find((c) => c.key === 'pm_scheduled') || {}).value === 1, `${vc0.status}/${vc1.status}`);
  const rr = await call('POST', '/amc-coordinator/pm/SV-3/confirmation', AC, { status: 'reschedule_requested', proposed_date: dayShift(4), remarks: 'Plant shutdown this week' });
  check('a reschedule request goes to the Service Manager', rr.status === 200 && notes(SM, 'Visit reschedule asked%') === 1, String(rr.status));

  // ---- Service Manager handover
  const h1 = await call('POST', '/amc-coordinator/pm/SV-2/handover', AC, { service_type: 'Preventive maintenance', priority: 'high', instructions: 'Gate pass needed' });
  const h2 = await call('POST', '/amc-coordinator/pm/SV-2/handover', AC, {});
  check('handover to the Service Manager; no duplicate for the same visit', h1.status === 201 && notes(SM, 'Maintenance visit to arrange: SV-2%') === 1 && h2.status === 409 && h2.body.code === 'HANDOVER_EXISTS', `${h1.status}/${h2.status}`);
  const hl = await call('GET', '/amc-coordinator/handovers', AC);
  const ho = (hl.body.rows || [])[0] || {};
  check('handover keeps date, priority, instructions and previous maintenance; status Submitted', ho.status === 'submitted' && ho.priority === 'high' && /Gate pass/.test(ho.instructions) && /SV-1/.test(ho.previous_summary), JSON.stringify(ho).slice(0, 300));
  const rv0 = await call('POST', `/amc-coordinator/handovers/${h1.body.id}/review`, AC, {});
  const rv1 = await call('POST', `/amc-coordinator/handovers/${h1.body.id}/review`, SM, { owner_id: E1, note: 'Assigned' });
  check('only the Service Manager reviews / assigns; status follows the visit (scheduled after confirmation)', rv0.status === 403 && rv1.status === 200 && rv1.body.status === 'visit_scheduled', `${rv0.status}/${rv1.status} ${rv1.body.status}`);
  db.prepare("UPDATE service_visits SET status = 'completed', check_out_at = ?, updated_at = ? WHERE id = 'SV-2'").run(now - 2 * DAY, now - 2 * DAY);
  const hl2 = await call('GET', '/amc-coordinator/handovers', AC);
  db.prepare("UPDATE service_visits SET action_taken = 'Replaced jaw heater' WHERE id = 'SV-2'").run();
  const hl3 = await call('GET', '/amc-coordinator/handovers', AC);
  check('service report status tracked: Report pending, then Completed', hl2.body.rows[0].status === 'report_pending' && hl3.body.rows[0].status === 'completed', `${hl2.body.rows[0].status}/${hl3.body.rows[0].status}`);
  const up = await call('POST', '/amc-coordinator/pm/SV-3/request-update', AC, { note: 'Customer asking for the date' });
  const up2 = await call('POST', '/amc-coordinator/pm/SV-3/request-update', AC, { note: 'again' });
  check('request an update from the engineer / manager (once a day)', up.status === 200 && up.body.sent >= 1 && up2.body.already === true && notes(E1, 'Update requested: SV-3%') === 1, `${up.body.sent}/${up2.body.already}`);
  const done = await call('GET', '/amc-coordinator/pm?view=done', AC);
  check('completed visits show the report status', (done.body.rows.find((v) => v.id === 'SV-1') || {}).report === 'Submitted');

  // ---- follow-ups, reports, export, audit
  const fu = await call('GET', '/amc-coordinator/followups', AC);
  check('7 follow-up queues incl. renewal follow-ups and visit confirmations', Object.keys(fu.body.kinds || {}).length === 7 && fu.body.counts.renewal >= 1, JSON.stringify(fu.body.counts));
  const kinds = ['active', 'expiring', 'expired', 'renewal_followups', 'conversion', 'pm_schedule', 'pm_completed', 'pm_overdue', 'customer', 'branch', 'confirmation'];
  const reps = await Promise.all(kinds.map((k) => call('GET', `/amc-coordinator/reports?kind=${k}&period=90d`, AC)));
  check('11 reports load', reps.every((r) => r.status === 200 && Array.isArray(r.body.rows)), reps.map((r) => r.status).join(','));
  const x0 = await call('GET', '/amc-coordinator/reports/export?kind=active', AC);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ amc_management: ['V', 'C', 'E', 'X'] }), AC);
  const x1 = await call('GET', '/amc-coordinator/reports/export?kind=active', AC);
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(AC);
  check('export needs the Export right; CSV; audited', x0.status === 403 && x1.status === 200 && /^﻿?contract,customer/.test(x1.text || '') && audits('amc_report_exported', 'active') === 1, `${x0.status}/${x1.status}`);
  check('audit history: follow-up, request, prepare, approve, return, accept, reject, handover, coordination', ['amc_renewal_followup', 'amc_renewal_proposal_requested', 'amc_renewal_proposal_prepared', 'amc_renewal_proposal_approved', 'amc_renewal_proposal_returned', 'amc_renewal_customer_accepted', 'amc_renewal_customer_rejected', 'amc_pm_handover_created', 'amc_coordination_updated'].every((a) => audits(a) >= 1));
  const hist = await call('GET', `/amc-coordinator/contracts/${A1}`, AC);
  check('contract detail shows renewals, handovers, communication and activity', hist.body.renewals.length >= 1 && hist.body.comms.length >= 1 && hist.body.activity.length >= 1);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
