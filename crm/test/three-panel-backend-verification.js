'use strict';

/**
 * Three-panel brief (12 Dec 2026): Inside Sales (2.7), Support / Service Coordinator (2.10), AMC Coordinator (2.11).
 * Isolated DB and server, fictional data, no real e-mail / WhatsApp (SMTP and WhatsApp switched off).
 *
 * Covers: Inside Sales panel dashboard (8 cards, sales only), read-only follow-up monitoring + reminder once a day, Service
 * and AMC moved out of Inside Sales (backend refusal, desk queues empty for Inside Sales, Super Admin still sees them),
 * request-type verification hand-over to the Support Coordinator; Support Coordinator 12 cards and every new section
 * (validation, assignment monitoring with read-only recommendations, visits, coverage + request-type correction, spares,
 * service reports + engineer reminder, feedback, exceptions, history, reports + export right, settings by Super Admin
 * only); AMC Coordinator 12 cards, request queue (validate, correct type, register through the existing API, duplicate
 * refused), machine search, quotations, maintenance tracking, exceptions, history, reports, settings incl. reminder
 * periods; state scope and role refusals on every panel.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'three-panel-backend', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', 'x-change-reason': 'three-panel verification' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text(), body: {} };
  let j = null; try { j = await res.json(); } catch (_) { /* empty */ }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action, id) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND (? IS NULL OR entity_id = ?)').get(action, id || null, id || null).n;
const DAY = 86400000;
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
const cardOf = (d, k) => ((d.cards || []).find((c) => c.key === k) || {}).value;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const now = Date.now();
  // Columns that the server adds on first use; make sure they exist before the direct seed.
  const addCol = (t, c, ty) => { const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name); if (!cols.includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${ty}`); };
  [['request_type', 'TEXT'], ['routing_status', 'TEXT'], ['routed_ref', 'TEXT'], ['routing_note', 'TEXT'], ['first_contacted_at', 'INTEGER'], ['sla_deadline', 'INTEGER'], ['sla_breached', 'INTEGER'], ['assigned_at', 'INTEGER'], ['duplicate_hold', 'INTEGER']].forEach(([c, t]) => addCol('leads', c, t));
  [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => addCol('amc', c, t));
  require('../services/service-ops-core').ensureSchema();

  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, city, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,?,?,?,1,0,?, 'Active')");
  const IS = U.run('KA Inside Sales', 'is@t.test', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SC = U.run('KA Support Coordinator', 'sc@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SCTN = U.run('TN Support Coordinator', 'sctn@t.test', 'support', 'state_wise', 'Tamil Nadu', 'Tamil Nadu', 'Chennai', now).lastInsertRowid;
  const AC = U.run('KA AMC Coordinator', 'ac@t.test', 'amc_coordinator', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SM = U.run('KA Service Manager', 'sm@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const E1 = U.run('KA Engineer One', 'e1@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Mysuru', now).lastInsertRowid;
  const E2 = U.run('KA Engineer Two', 'e2@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const ETN = U.run('TN Engineer', 'etn@t.test', 'service_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', 'Chennai', now).lastInsertRowid;
  const SE = U.run('KA Sales Engineer', 'se@t.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SA = users.admin;

  /* ---------------- leads: sales, service-looking, AMC, review */
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type, sla_deadline, first_contacted_at, assigned_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  L.run('ENQ-S1', 'Asha', 'Sales Co 1', '9800000001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'VFFS machine', 'new', null, now - 2 * 3600000, 'sales', null, null, null);
  L.run('ENQ-S2', 'Bala', 'Sales Co 2', '9800000002', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Cup sealing machine', 'assigned', SE, now - 30 * 3600000, 'sales', now - 6 * 3600000, null, now - 29 * 3600000);
  L.run('ENQ-S3', 'Chitra', 'Sales Co 3', '9800000003', 'Karnataka', 'Bengaluru', 'Karnataka', 'Google Ads', 'VFFS machine', 'contacted', SE, now - 50 * 3600000, 'sales', now - 40 * 3600000, now - 45 * 3600000, now - 49 * 3600000);
  L.run('ENQ-SV', 'Deepa', 'Service Co', '9800000004', 'Karnataka', 'Bengaluru', 'Karnataka', 'Service complaint', 'Breakdown repair', 'new', null, now - 3 * 3600000, 'service', null, null, null);
  L.run('ENQ-RV', 'Esha', 'Review Co', '9800000005', 'Karnataka', 'Hubballi', 'Karnataka', 'WhatsApp', 'Machine not working', 'new', null, now - 4 * 3600000, 'review', null, null, null);
  L.run('ENQ-TN', 'Faiz', 'TN Sales', '9800000006', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'VFFS machine', 'new', null, now - 1 * 3600000, 'sales', null, null, null);
  db.prepare("INSERT INTO assignment_history (lead_id, previous_owner_id, new_owner_id, state, reason, method, actor_id, created_at) VALUES ('ENQ-S2', NULL, ?, 'Karnataka', 'initial_assign', 'auto', NULL, ?)").run(SE, now - 29 * 3600000);
  const T = db.prepare('INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at, notes) VALUES (?,?,?,?,?,?,?,?)');
  T.run('TSK-T1', 'ENQ-S3', 'follow-up', SE, dayShift(0), 'open', now - DAY, 'Call back about pack size');
  T.run('TSK-T2', 'ENQ-S3', 'follow-up', SE, dayShift(-2), 'open', now - 3 * DAY, 'Send brochure');
  T.run('TSK-T3', 'ENQ-S3', 'amc renewal', SE, dayShift(0), 'open', now - DAY, 'Not a sales task');

  /* ---------------- service tickets (Karnataka + one Tamil Nadu) */
  const C = db.prepare("INSERT INTO service_complaints (id, name, company, phone, source, product, state, city, branch, complaint, priority, status, owner_id, logged_by, created_at, assigned_at, visit_scheduled_date, resolved_at, machine_serial_number, complaint_category, sla_due_at, lead_id, problem_cause, action_taken, visit_started_at, verified_at, forwarded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  C.run('SC-T1', 'Ganesh', 'Cust T1', '9811111111', 'Phone', 'VFFS 300', 'Karnataka', 'Mysuru', 'Karnataka', 'Sealing jaw not heating properly', 'high', 'new', null, SC, now - 10 * 3600000, null, null, null, 'SN-T1', 'Breakdown', null, null, null, null, null, null, now - 10 * 3600000);
  C.run('SC-T2', 'Hari', 'Cust T2', '9811111112', 'Email', 'VFFS 300', 'Karnataka', 'Bengaluru', 'Karnataka', 'Film tracking drifts after an hour', 'normal', 'assigned', E1, SC, now - 2 * DAY, now - 2 * DAY + 3600000, null, null, 'SN-T2', 'Performance issue', null, null, null, null, null, now - DAY, null);
  C.run('SC-T3', 'Indu', 'Cust T3', '9811111113', 'Phone', 'Cup sealer', 'Karnataka', 'Bengaluru', 'Karnataka', 'Machine stops every few cups', 'urgent', 'visit_scheduled', E2, SC, now - DAY, now - DAY + 3600000, dayShift(0), null, null, 'Breakdown', null, null, null, null, null, now - DAY, null);
  C.run('SC-T4', 'Jaya', 'Cust A1', '9811111114', 'Phone', 'VFFS 300', 'Karnataka', 'Mysuru', 'Karnataka', 'Annual check request from AMC customer', 'normal', 'in_progress', E1, SC, now - 3 * DAY, now - 3 * DAY, dayShift(-2), null, 'SN-A1', 'Preventive maintenance', null, null, null, null, now - 2 * DAY, now - 3 * DAY, null);
  C.run('SC-T5', 'Kiran', 'Cust T5', '9811111115', 'WhatsApp', 'VFFS 300', 'Karnataka', 'Bengaluru', 'Karnataka', 'Heater replaced, check required', 'normal', 'resolved', E2, SC, now - 6 * DAY, now - 6 * DAY, null, now - 5 * DAY, 'SN-T5', 'Breakdown', null, null, 'Heater failed', 'Replaced heater', now - 5.5 * DAY, now - 6 * DAY, null);
  C.run('SC-TN', 'Lata', 'TN Cust', '9811111116', 'Phone', 'VFFS 300', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Tamil Nadu complaint text here', 'normal', 'new', null, SCTN, now - 5 * 3600000, null, null, null, null, 'Breakdown', null, null, null, null, null, null, null);
  // Report for SC-T5 approved, so the customer confirmation (feedback) is pending.
  db.prepare("INSERT INTO service_report_reviews (ticket_id, status, note, decided_by, decided_at, created_at) VALUES ('SC-T5','approved','ok',?,?,?)").run(SM, now - 5 * DAY, now - 5 * DAY);
  // Spare request for SC-T2 waiting 5 days.
  const part = 'SP-T1'; db.prepare("INSERT INTO spare_parts (id, name, sku, stock_qty, reorder_level, created_at) VALUES ('SP-T1','Sealing jaw heater','HTR-1',0,1,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (part_id, qty, requested_by, status, created_at, service_complaint_id) VALUES (?,1,?,'pending',?, 'SC-T2')").run(part, E1, now - 5 * DAY);

  /* ---------------- AMC contracts, visits, requests */
  const LA = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?,?,?,?,'Website','VFFS','won',?)");
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  const A = db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage, renewed_from_id) VALUES (?,?,?,'VFFS 300',?,?,4,'active',?,?,?)");
  const mk = (n, state, days, renewedFrom, startDaysAgo = 300) => { const id = `AMC-X${n}`; LA.run(`ENQ-A${n}`, `Contact A${n}`, `Cust A${n}`, `98200000${n}${n}`, state, state === 'Karnataka' ? 'Mysuru' : 'Chennai', state, now - 500 * DAY); O.run(`ORD-A${n}`, `ENQ-A${n}`, now - 450 * DAY, now - 440 * DAY); A.run(id, `ORD-A${n}`, `ENQ-A${n}`, now - startDaysAgo * DAY, now + days * DAY, 40000, 'non_comprehensive', renewedFrom || null); return id; };
  const X1 = mk(1, 'Karnataka', 20); const X2 = mk(2, 'Karnataka', 200); const X3 = mk(3, 'Karnataka', -15); mk(4, 'Karnataka', 340, 'AMC-OLD', 2); const XTN = mk(5, 'Tamil Nadu', 25);
  // Customer A6: installed machine with no AMC (for a new request).
  LA.run('ENQ-A6', 'Contact A6', 'Cust A6', '9820000066', 'Karnataka', 'Mysuru', 'Karnataka', now - 400 * DAY); O.run('ORD-A6', 'ENQ-A6', now - 300 * DAY, now - 290 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-A1','SN-A1','VFFS 300','ENQ-A1','ORD-A1',?,?)").run(now, now);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-A6','SN-A6','VFFS 300','ENQ-A6','ORD-A6',?,?)").run(now, now);
  db.prepare("UPDATE service_complaints SET lead_id = 'ENQ-A1' WHERE id = 'SC-T4'").run();
  const V = db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at, visit_started_at, action_taken) VALUES (?,?,?,'VFFS 300',?,?,?,'[]',?,?,?,?)");
  V.run('SV-X1', X1, 'ENQ-A1', dayShift(-1), E1, 'completed', now, now, now - DAY, 'Belts changed');
  V.run('SV-X2', X1, 'ENQ-A1', dayShift(2), E1, 'upcoming', now, now, null, null);
  V.run('SV-X3', X2, 'ENQ-A2', dayShift(-4), E2, 'upcoming', now, now, null, null);
  require('../routes/amc').ensureAmcRequests();
  db.prepare("INSERT INTO amc_requests (id, lead_id, order_id, machine, coverage, visits_per_year, duration_months, state, requested_by, status, created_at) VALUES ('AMR-0001','ENQ-A1','ORD-A1','VFFS 300','non_comprehensive',4,12,'Karnataka',?, 'pending', ?)").run(SE, now - 4 * DAY);
  db.prepare("INSERT INTO amc_requests (id, lead_id, order_id, machine, coverage, visits_per_year, duration_months, state, requested_by, status, created_at) VALUES ('AMR-0002','ENQ-A5','ORD-A5','VFFS 300','non_comprehensive',4,12,'Tamil Nadu',?, 'pending', ?)").run(SE, now - DAY);
  // Renewal for X1 with a proposal requested 5 days ago.
  require('../services/amc-coordinator-panel').ensure();
  db.prepare("INSERT INTO amc_renewals (id, amc_id, status, next_followup_date, created_by, created_at, updated_at, requested_by, requested_at) VALUES ('ARN-0001', ?, 'proposal_requested', ?, ?, ?, ?, ?, ?)").run(X1, dayShift(-1), AC, now - 6 * DAY, now - 5 * DAY, AC, now - 5 * DAY);

  /* ================= INSIDE SALES ================= */
  const isd = await call('GET', '/enquiry-desk/panel/dashboard?from=' + dayShift(-30) + '&to=' + dayShift(0), IS);
  const isSc = await call('GET', '/enquiry-desk/panel/dashboard', SC); const isSe = await call('GET', '/enquiry-desk/panel/dashboard', SE);
  check('IS-01 Inside Sales opens its panel; Support Coordinator and Sales Engineer are refused', isd.status === 200 && isSc.status === 403 && isSe.status === 403, `${isd.status}/${isSc.status}/${isSe.status}`);
  check('IS-02 six dashboard summary cards in the redesigned order', JSON.stringify((isd.body.cards || []).map((c) => c.key)) === JSON.stringify(['total', 'today', 'assigned', 'auto', 'manual', 'waiting']), JSON.stringify((isd.body.cards || []).map((c) => c.key)));
  check('IS-03 total counts Karnataka sales enquiries only (service, review and Tamil Nadu left out)', cardOf(isd.body, 'total') === 3, String(cardOf(isd.body, 'total')));
  check('IS-04 every card names the section it opens', (isd.body.cards || []).every((c) => c.target && c.target.section), '');
  check('IS-05 automatically assigned card counts the assignment rule (not manual)', cardOf(isd.body, 'auto') === 1, String(cardOf(isd.body, 'auto')));
  check('IS-06 charts present: funnel, trend, source, state/city, assignment summary, first contact, recent activity', !!(isd.body.funnel && isd.body.trend && isd.body.by_source && (isd.body.by_state || isd.body.by_city) && isd.body.assignment && isd.body.first_contact && isd.body.recent), Object.keys(isd.body).join(','));
  const pf = await call('GET', '/enquiry-desk/panel/dashboard?source=IndiaMART&from=' + dayShift(-30) + '&to=' + dayShift(0), IS);
  check('IS-07 source filter changes the cards', cardOf(pf.body, 'total') === 1, String(cardOf(pf.body, 'total')));
  const fu = await call('GET', '/enquiry-desk/panel/followups?tab=all', IS);
  const fuRows = (fu.body.rows || []);
  check('IS-08 follow-up monitoring lists sales follow-ups only (AMC renewal task left out)', fu.status === 200 && fuRows.some((r) => r.task_id === 'TSK-T1' || r.id === 'TSK-T1' || (r.lead_id === 'ENQ-S3')) && !fuRows.some((r) => (r.task_id || r.id) === 'TSK-T3'), `${fu.status} ${fuRows.length}`);
  check('IS-09 follow-up monitoring is read-only (no call / outcome / date actions offered)', !JSON.stringify(fu.body).match(/"can_(call|log|edit|change)[a-z_]*":true/), '');
  const od = await call('GET', '/enquiry-desk/panel/followups?tab=overdue', IS);
  const s3 = fuRows.find((r) => r.lead_id === 'ENQ-S3');
  check('IS-10 overdue first contact on the overdue tab (contacted enquiry not there); an overdue follow-up shows as overdue next action', (od.body.rows || []).some((r) => r.lead_id === 'ENQ-S2') && !(od.body.rows || []).some((r) => r.lead_id === 'ENQ-S3') && !!s3 && s3.next_action && s3.next_action.overdue === true, JSON.stringify([(od.body.rows || []).map((r) => r.lead_id), s3 && s3.next_action]));
  // Inside Sales must start work before changing anything (existing work lock, 11 Dec 2026).
  const lock = await call('POST', '/enquiry-desk/panel/followups/ENQ-S2/remind', IS, { note: 'Please call the customer today' });
  await call('POST', '/attendance/check-in', IS, { lat: 12.97, lng: 77.59 }); // 23 Dec 2026 (DEF-IS-08): the day starts with check-in
  check('IS-10b before starting work Inside Sales actions are refused by the existing work lock', lock.status === 423, String(lock.status));
  const r1 = await call('POST', '/enquiry-desk/panel/followups/ENQ-S2/remind', IS, { note: 'Please call the customer today' });
  const r2 = await call('POST', '/enquiry-desk/panel/followups/ENQ-S2/remind', IS, { note: 'Please call the customer today' });
  check('IS-11 reminder to the Sales Engineer: sent once a day, audited, second refused', r1.status === 200 && r2.status === 409 && notes(SE, '%ENQ-S2%') >= 1 && audits('inside_sales_followup_reminder', 'ENQ-S2') === 1, `${r1.status}/${r2.status}`);
  const rTn = await call('POST', '/enquiry-desk/panel/followups/ENQ-TN/remind', IS, { note: 'Please call the customer today' });
  check('IS-12 no reminder for an enquiry outside the scope', rTn.status === 404 || rTn.status === 403 || rTn.status === 409, String(rTn.status));

  // Service / AMC moved out of Inside Sales (backend)
  const sPost = await call('POST', '/service-complaints', IS, { name: 'X', phone: '9800000999', complaint: 'Should be refused here', state: 'Karnataka' });
  const sGet = await call('GET', '/service-complaints', IS); const aPost = await call('POST', '/amc/requests', IS, { order_id: 'ORD-A6' }); const aGet = await call('GET', '/amc', IS);
  check('IS-13 Inside Sales refused on service ticket and AMC APIs (create and list), with the moved message', [sPost, sGet, aPost, aGet].every((r) => r.status === 403 && r.body.code === 'MOVED_OUT_OF_INSIDE_SALES'), [sPost, sGet, aPost, aGet].map((r) => r.status).join('/'));
  const scStill = await call('GET', '/service-complaints', SC);
  check('IS-14 the Support Coordinator still uses the same service API (records kept)', scStill.status === 200, String(scStill.status));
  const deskIs = await call('GET', `/enquiry-desk?from=${dayShift(-30)}&to=${dayShift(0)}&queue=service`, IS);
  const deskSa = await call('GET', `/enquiry-desk?from=${dayShift(-30)}&to=${dayShift(0)}&queue=service`, SA);
  check('IS-15 Inside Sales desk has no service / AMC queues; the Super Admin still sees them', deskIs.body.counts && deskIs.body.counts.service === 0 && deskIs.body.counts.amc === 0 && deskSa.body.counts && (deskSa.body.counts.service > 0 || deskSa.body.counts.amc > 0), `${JSON.stringify([deskIs.body.counts && deskIs.body.counts.service, deskIs.body.counts && deskIs.body.counts.amc])} / ${JSON.stringify([deskSa.body.counts && deskSa.body.counts.service, deskSa.body.counts && deskSa.body.counts.amc])}`);
  const deskRv = await call('GET', `/enquiry-desk?from=${dayShift(-30)}&to=${dayShift(0)}&queue=routing`, IS);
  check('IS-16 Request Type Verification queue shows the unclear request', (deskRv.body.items || []).some((r) => r.id === 'ENQ-RV'), JSON.stringify((deskRv.body.items || []).map((r) => r.id)));
  const cls = await call('POST', '/enquiry-desk/routing/ENQ-RV/classify', IS, { type: 'service', reason: 'Customer reports a machine fault' });
  const routed = db.prepare("SELECT request_type, routed_ref FROM leads WHERE id = 'ENQ-RV'").get();
  const scList = await call('GET', '/service-coordinator/v2/list?search=ENQ-RV', SC);
  const scList2 = routed.routed_ref ? await call('GET', `/service-coordinator/v2/list?search=${routed.routed_ref}`, SC) : { body: { rows: [] } };
  check('IS-17 Inside Sales classifies it as service: ticket created and visible to the Support Coordinator', cls.status === 200 && routed.request_type === 'service' && !!routed.routed_ref && (scList2.body.rows || []).length === 1, `${cls.status} ${JSON.stringify(routed)} ${(scList2.body.rows || []).length} ${JSON.stringify(cls.body).slice(0, 120)}`);
  void scList;

  /* ================= SUPPORT COORDINATOR ================= */
  // 20 Dec 2026: deadlines run in working hours; here every hour is a working hour, so the age of a ticket counts in full.
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('support_panel_rules', ?, ?)").run(JSON.stringify({ weekly_off: 'none', work_start: '00:00', work_end: '23:59' }), Date.now());
  const sd = await call('GET', '/service-coordinator/v2/dashboard?period=month', SC);
  const sdIs = await call('GET', '/service-coordinator/v2/dashboard', IS); const sdAc = await call('GET', '/service-coordinator/v2/dashboard', AC); const sdSa = await call('GET', '/service-coordinator/v2/dashboard', SA);
  check('SC-01 Support Coordinator and Super Admin open the panel; Inside Sales and AMC Coordinator refused', sd.status === 200 && sdSa.status === 200 && sdIs.status === 403 && sdAc.status === 403, `${sd.status}/${sdSa.status}/${sdIs.status}/${sdAc.status}`);
  check('SC-02 twelve cards in the brief order', JSON.stringify((sd.body.cards || []).map((c) => c.key)) === JSON.stringify(['total', 'new', 'awaiting_assignment', 'assigned', 'in_progress', 'overdue_response', 'visits_today', 'awaiting_spares', 'pending_reports', 'awaiting_feedback', 'escalated', 'closed']), JSON.stringify((sd.body.cards || []).map((c) => c.key)));
  const cv = (k) => cardOf(sd.body, k);
  // SC-T1 new (+ the ticket routed from ENQ-RV); SC-T2 assigned; SC-T3 visit today; SC-T4 in progress; SC-T5 resolved.
  check('SC-03 card values follow the definitions', cv('new') === 2 && cv('awaiting_assignment') === 2 && cv('assigned') === 2 && cv('in_progress') === 1 && cv('visits_today') === 1 && cv('awaiting_spares') === 1 && cv('awaiting_feedback') === 1 && cv('pending_reports') >= 1,
    JSON.stringify(Object.fromEntries((sd.body.cards || []).map((c) => [c.key, c.value]))));
  check('SC-04 overdue response counts the 10-hour-old unassigned ticket (rule 4 h)', cv('overdue_response') >= 1, String(cv('overdue_response')));
  check('SC-05 Tamil Nadu ticket never counted for the Karnataka coordinator', !JSON.stringify(sd.body).includes('SC-TN'), '');
  check('SC-06 charts: status, category, priority, state, branch, coverage, trend + engineers, upcoming visits, pending actions', ['status', 'category', 'priority', 'state', 'branch', 'coverage', 'trend'].every((k) => Array.isArray(sd.body.charts && sd.body.charts[k])) && Array.isArray(sd.body.engineers) && Array.isArray(sd.body.upcoming_visits) && Array.isArray(sd.body.pending_actions), '');
  const la = await call('GET', '/service-coordinator/v2/list?card=awaiting_assignment', SC);
  check('SC-07 a card opens its filtered list (same number)', la.body.total === cv('awaiting_assignment'), `${la.body.total}`);
  const lTn = await call('GET', '/service-coordinator/v2/list?card=new', SCTN);
  check('SC-08 state scope: the Tamil Nadu coordinator sees only the Tamil Nadu ticket', lTn.body.total === 1 && lTn.body.rows[0].id === 'SC-TN', JSON.stringify((lTn.body.rows || []).map((r) => r.id)));
  // 20 Dec 2026: the queue also holds verified tickets whose warranty / AMC is still unknown; kind=verify is the old list.
  const val = await call('GET', '/service-coordinator/v2/validation?kind=verify', SC);
  const valCov = await call('GET', '/service-coordinator/v2/validation?kind=coverage', SC);
  const vT1 = (val.body.rows || []).find((r) => r.id === 'SC-T1');
  check('SC-09 validation queue: unverified tickets with what is missing', !!vT1 && Array.isArray(vT1.missing) && !(val.body.rows || []).some((r) => r.id === 'SC-T2') && (valCov.body.rows || []).some((r) => r.id === 'SC-T2'), JSON.stringify((val.body.rows || []).map((r) => [r.id, r.missing])));
  const ver = await call('POST', '/service-coordinator/tickets/SC-T1/verify', SC, { note: 'Customer and serial checked' });
  const val2 = await call('GET', '/service-coordinator/v2/validation?kind=verify', SC);
  check('SC-10 verifying removes it from the queue (audited)', ver.status === 200 && !(val2.body.rows || []).some((r) => r.id === 'SC-T1') && audits('service_ticket_verified', 'SC-T1') === 1, String(ver.status));
  const asg = await call('GET', '/service-coordinator/v2/assignment', SC);
  const w1 = ((asg.body.waiting || {}).rows || []).find((r) => r.id === 'SC-T1');
  check('SC-11 assignment monitoring: waiting ticket with read-only recommendations (same state, same city first)', !!w1 && w1.recommended.length >= 1 && w1.recommended[0].name === 'KA Engineer One' && !w1.recommended.some((e) => e.name === 'TN Engineer'), JSON.stringify(w1 && w1.recommended));
  const tryAssign = await call('POST', '/service-complaints/SC-T1/assign', SC, { owner_id: E1 });
  check('SC-12 the coordinator cannot assign an engineer (Service Manager assigns)', tryAssign.status === 403 || tryAssign.status === 404, String(tryAssign.status));
  const vb = await call('GET', '/service-coordinator/v2/visits?tab=today', SC);
  check('SC-13 visit coordination: today tab lists the visit booked for today; started visit counted as done, not overdue', (vb.body.rows || []).some((r) => r.id === 'SC-T3') && vb.body.counts && vb.body.counts.overdue === 0 && vb.body.counts.done >= 1, JSON.stringify(vb.body.counts));
  const cov = await call('GET', '/service-coordinator/v2/coverage', SC);
  const covT4 = (cov.body.rows || []).find((r) => r.id === 'SC-T4');
  check('SC-14 coverage: the AMC customer\'s ticket shows "Under AMC"', !!covT4 && covT4.coverage === 'amc', JSON.stringify(covT4 && covT4.coverage));
  const ct1 = await call('POST', '/service-coordinator/v2/tickets/SC-T2/correct-type', SC, { to_type: 'amc', reason: 'Customer is asking for an AMC, not a repair' });
  const ct2 = await call('POST', '/service-coordinator/v2/tickets/SC-T2/correct-type', SC, { to_type: 'amc', reason: 'Again' });
  check('SC-15 request-type correction: AMC Coordinator notified, ticket kept, second request refused', ct1.status === 200 && ct2.status === 409 && notes(AC, '%SC-T2%') >= 1 && !!db.prepare("SELECT id FROM service_complaints WHERE id = 'SC-T2'").get(), `${ct1.status}/${ct2.status}`);
  const sp = await call('GET', '/service-coordinator/v2/spares', SC);
  check('SC-16 spare parts tracking: pending request listed and flagged overdue (rule 3 days); read-only', (sp.body.rows || []).some((r) => r.ticket === 'SC-T2' && r.overdue) && sp.body.overdue >= 1, JSON.stringify((sp.body.rows || []).map((r) => [r.ticket, r.status, r.overdue])));
  const rep = await call('GET', '/service-coordinator/v2/service-reports', SC);
  check('SC-17 service reports: the in-progress ticket without a report is listed', (rep.body.rows || []).some((r) => r.id === 'SC-T4' && r.state_label === 'Report not written'), JSON.stringify((rep.body.rows || []).map((r) => [r.id, r.state_label])));
  const rm1 = await call('POST', '/service-coordinator/v2/tickets/SC-T4/remind-engineer', SC, { note: 'Please submit today' });
  const rm2 = await call('POST', '/service-coordinator/v2/tickets/SC-T4/remind-engineer', SC, {});
  check('SC-18 reminder to the engineer once a day (bell), audited', rm1.status === 200 && rm2.status === 409 && notes(E1, '%SC-T4%') === 1 && audits('service_report_reminder', 'SC-T4') === 1, `${rm1.status}/${rm2.status}`);
  const fb = await call('GET', '/service-coordinator/v2/feedback', SC);
  check('SC-19 feedback: resolved ticket with approved report waits for the customer (overdue after 3 days)', (fb.body.rows || []).some((r) => r.id === 'SC-T5' && r.overdue), JSON.stringify((fb.body.rows || []).map((r) => [r.id, r.overdue])));
  const cl = await call('POST', '/service-coordinator/tickets/SC-T5/closure-confirmation', SC, { status: 'not_satisfied', customer_name: 'Kiran', method: 'phone', pending_concerns: 'Still not sealing well' });
  const ex = await call('GET', '/service-coordinator/v2/exceptions?kind=not_satisfied', SC);
  check('SC-20 "still not working": nothing closed, Service Manager told, shows on the not-satisfied exception', cl.status === 200 && db.prepare("SELECT status FROM service_complaints WHERE id='SC-T5'").get().status === 'resolved' && (ex.body.rows || []).some((r) => r.id === 'SC-T5') && notes(SM, '%SC-T5%') >= 1, `${cl.status}`);
  check('SC-21 exception queues have counts for every kind', ex.body.counts && Object.keys(ex.body.kinds).every((k) => typeof ex.body.counts[k] === 'number') && ex.body.counts.spares >= 1 && ex.body.counts.type >= 1, JSON.stringify(ex.body.counts));
  const hi = await call('GET', '/service-coordinator/v2/history?q=SN-A1', SC);
  const hiTn = await call('GET', '/service-coordinator/v2/history?q=Tamil', SC);
  check('SC-22 machine history by serial; another state\'s history not shown', (hi.body.tickets || []).some((t) => t.id === 'SC-T4') && !(hiTn.body.tickets || []).some((t) => t.id === 'SC-TN'), '');
  const rp = await call('GET', '/service-coordinator/v2/reports?kind=response_time&period=90d', SC);
  const rp2 = await call('GET', '/service-coordinator/v2/reports?kind=status&period=90d', SC);
  check('SC-23 reports: extra kinds and the existing ones from one endpoint', rp.status === 200 && rp2.status === 200 && rp.body.kinds && rp.body.kinds.spares && rp.body.kinds.status, `${rp.status}/${rp2.status}`);
  const exp = await call('GET', '/service-coordinator/v2/reports/export?kind=engineer_load&period=90d', SC);
  const expSa = await call('GET', '/service-coordinator/v2/reports/export?kind=engineer_load&period=90d', SA);
  check('SC-24 export needs the Export right (coordinator without it refused; Super Admin gets CSV)', exp.status === 403 && expSa.status === 200 && /engineer/.test(expSa.text || ''), `${exp.status}/${expSa.status}`);
  const st0 = await call('PUT', '/service-coordinator/v2/settings', SC, { response_hours: 2 });
  const st1 = await call('PUT', '/service-coordinator/v2/settings', SA, { response_hours: 2 });
  const st2 = await call('PUT', '/service-coordinator/v2/settings', SA, { response_hours: 9999 });
  check('SC-25 settings: Super Admin only, range-checked, audited', st0.status === 403 && st1.status === 200 && st1.body.rules.response_hours === 2 && st2.status === 400 && audits('support_panel_rules_saved') === 1, `${st0.status}/${st1.status}/${st2.status}`);

  /* ================= AMC COORDINATOR ================= */
  const ad = await call('GET', '/amc-coordinator/v2/dashboard?period=month', AC);
  const adSc = await call('GET', '/amc-coordinator/v2/dashboard', SC); const adIs = await call('GET', '/amc-coordinator/v2/dashboard', IS); const adSa = await call('GET', '/amc-coordinator/v2/dashboard', SA);
  check('AC-01 AMC Coordinator and Super Admin open the panel; Support Coordinator and Inside Sales refused', ad.status === 200 && adSa.status === 200 && adSc.status === 403 && adIs.status === 403, `${ad.status}/${adSa.status}/${adSc.status}/${adIs.status}`);
  check('AC-02 twelve cards in the brief order', JSON.stringify((ad.body.cards || []).map((c) => c.key)) === JSON.stringify(['new_requests', 'active', 'upcoming', 'expired', 'renewals_due', 'renewal_fu', 'quotes', 'approvals', 'pm_due', 'pm_overdue', 'pm_done', 'renewed']), JSON.stringify((ad.body.cards || []).map((c) => c.key)));
  const av = (k) => cardOf(ad.body, k);
  check('AC-03 card values: 1 new request (KA only), 3 active, 1 upcoming (20 days), 1 expired, 1 quotation pending, 1 overdue visit, 1 completed, 1 renewed', av('new_requests') === 1 && av('active') === 3 && av('upcoming') === 1 && av('expired') === 1 && av('quotes') === 1 && av('pm_overdue') === 1 && av('pm_done') === 1 && av('renewed') === 1,
    JSON.stringify(Object.fromEntries((ad.body.cards || []).map((c) => [c.key, c.value]))));
  check('AC-04 no automatic renewal (rule shown, no renewal contract created by opening the panel)', ad.body.rules && ad.body.rules.auto_renewal === false && db.prepare('SELECT COUNT(*) n FROM amc WHERE renewed_from_id = ?').get(X1).n === 0, '');
  check('AC-05 charts: status, coverage, state, expiry by month, maintenance by month, renewal funnel', ['status', 'coverage', 'state', 'expiry_by_month', 'pm_by_month', 'renewal_funnel'].every((k) => Array.isArray(ad.body.charts && ad.body.charts[k])), '');
  const aq = await call('GET', '/amc-coordinator/v2/requests', AC);
  check('AC-06 AMC request queue: own state only, existing active contract flagged', aq.body.total === 1 && aq.body.rows[0].id === 'AMR-0001' && aq.body.rows[0].active_amc === X1, JSON.stringify((aq.body.rows || []).map((r) => [r.id, r.active_amc])));
  const vr = await call('POST', '/amc-coordinator/v2/requests/AMR-0001/validate', AC, { note: 'Existing AMC found; customer wants extra visits' });
  const vr2 = await call('POST', '/amc-coordinator/v2/requests/AMR-0001/validate', AC, { note: 'again' });
  const vrTn = await call('POST', '/amc-coordinator/v2/requests/AMR-0002/validate', AC, { note: 'not mine' });
  check('AC-07 validate a request (audited, idempotent); another state\'s request not found', vr.status === 200 && vr2.status === 200 && vr2.body.already === true && vrTn.status === 404 && audits('amc_request_validated', 'AMR-0001') === 1, `${vr.status}/${vr2.status}/${vrTn.status}`);
  const mq = await call('GET', '/amc-coordinator/v2/machines?q=Cust%20A', AC);
  const m6 = (mq.body.rows || []).find((r) => r.order_id === 'ORD-A6'); const m1 = (mq.body.rows || []).find((r) => r.order_id === 'ORD-A1');
  check('AC-08 machine search for registration: active AMC and open request shown; Tamil Nadu machine hidden', !!m6 && !m6.amc && !!m1 && m1.amc && m1.amc.active && m1.open_request === 'AMR-0001' && !(mq.body.rows || []).some((r) => r.order_id === 'ORD-A5'), JSON.stringify((mq.body.rows || []).map((r) => r.order_id)));
  const reg = await call('POST', '/amc/requests', AC, { order_id: 'ORD-A6', coverage: 'non_comprehensive', visits_per_year: 4, duration_months: 12, notes: 'Walk-in request' });
  const reg2 = await call('POST', '/amc/requests', AC, { order_id: 'ORD-A6' });
  check('AC-09 register an AMC request through the existing API; a second open request for the same machine refused', reg.status === 201 && reg2.status === 409, `${reg.status}/${reg2.status}`);
  const crt = await call('POST', `/amc-coordinator/v2/requests/${reg.body.id}/correct-type`, AC, { to_type: 'service', reason: 'Customer actually reports a breakdown' });
  check('AC-10 request-type correction to Service notifies the Support Coordinator', crt.status === 200 && notes(SC, `%${reg.body.id}%`) >= 1, String(crt.status));
  const qt = await call('GET', '/amc-coordinator/v2/quotations?tab=to_prepare', AC);
  check('AC-11 quotations: the requested renewal proposal is waiting to be prepared and flagged overdue (rule 3 days)', (qt.body.rows || []).some((r) => r.id === 'ARN-0001' && r.overdue), JSON.stringify((qt.body.rows || []).map((r) => [r.id, r.status, r.overdue])));
  const vt = await call('GET', '/amc-coordinator/v2/visits?tab=overdue', AC);
  check('AC-12 maintenance visit tracking: overdue tab lists the past-date visit; counts for every tab', (vt.body.rows || []).some((r) => r.id === 'SV-X3') && Object.keys(vt.body.tabs).every((k) => typeof vt.body.counts[k] === 'number'), JSON.stringify(vt.body.counts));
  const ae = await call('GET', '/amc-coordinator/v2/exceptions?kind=expired_no_followup', AC);
  check('AC-13 exceptions: expired contract with no renewal follow-up; counts for every kind', (ae.body.rows || []).some((r) => r.id === X3) && ae.body.counts.pm_overdue >= 1 && ae.body.counts.proposal_waiting >= 1, JSON.stringify(ae.body.counts));
  const ah = await call('GET', '/amc-coordinator/v2/history?q=Cust A1', AC);
  check('AC-14 customer history: contract, visits, renewal, requests and service tickets', (ah.body.contracts || []).some((c) => c.id === X1) && (ah.body.visits || []).length >= 2 && (ah.body.renewals || []).length === 1 && (ah.body.requests || []).length >= 1 && (ah.body.service_tickets || []).some((t) => t.id === 'SC-T4'), '');
  const ar = await call('GET', '/amc-coordinator/v2/reports?kind=requests&period=90d', AC);
  const ar2 = await call('GET', '/amc-coordinator/v2/reports?kind=active', AC);
  check('AC-15 reports: new kinds and the existing ones', ar.status === 200 && ar.body.rows.length >= 1 && ar2.status === 200 && ar.body.kinds.requests && ar.body.kinds.active, `${ar.status}/${ar2.status}`);
  const aex = await call('GET', '/amc-coordinator/v2/reports/export?kind=coverage', AC);
  const aexSa = await call('GET', '/amc-coordinator/v2/reports/export?kind=coverage', SA);
  check('AC-16 export needs the Export right', aex.status === 403 && aexSa.status === 200, `${aex.status}/${aexSa.status}`);
  const as0 = await call('PUT', '/amc-coordinator/v2/settings', AC, { request_overdue_days: 5 });
  const as1 = await call('PUT', '/amc-coordinator/v2/settings', SA, { request_overdue_days: 5, amc_reminder_days: [90, 60, 30, 15, 7] });
  check('AC-17 settings incl. expiry reminder periods: Super Admin only, audited', as0.status === 403 && as1.status === 200 && JSON.stringify(as1.body.reminder_days) === '[90,60,30,15,7]' && audits('amc_panel_rules_saved') === 1, `${as0.status}/${as1.status} ${JSON.stringify(as1.body.reminder_days)}`);
  const aTn = await call('GET', `/amc-coordinator/v2/history?q=${XTN}`, AC);
  check('AC-18 another state\'s contract never appears', !(aTn.body.contracts || []).some((c) => c.id === XTN), '');
  const sweep = require('../services/amc-coordinator-panel').runAmcCoordinatorSweep(); void sweep;
  check('AC-19 the hourly sweep never creates a renewal contract on its own', db.prepare('SELECT COUNT(*) n FROM amc WHERE renewed_from_id IN (?, ?, ?)').get(X1, X2, X3).n === 0, '');

  void E2; void ETN; void SCTN;
}

run().then(() => {
  const passed = results.filter(Boolean).length;
  console.log(`\nTOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  Promise.resolve(tb.stopChild(server && server.child)).finally(() => process.exit(passed === results.length ? 0 : 1));
}).catch((e) => { console.error(e); Promise.resolve(tb.stopChild(server && server.child)).finally(() => process.exit(1)); });
