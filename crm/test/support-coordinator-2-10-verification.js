'use strict';

/**
 * Panel 2.10 Support / Service Coordinator, completion of 20 Dec 2026 (owner brief "Complete Implementation, Automation,
 * Testing and Documentation"). Isolated DB and server, fictional data only, no real e-mail / WhatsApp.
 *
 * Covers the seven P0 items and the new automation:
 *   coverage from verified records only (warranty / AMC / chargeable / requires verification, never "chargeable" by default),
 *   public intake without a state kept in Verification required and shown to all coordinators, nothing returned to the
 *   public about the customer, visit dates (past, impossible, wrong format) refused, coordinator kept out of estimates,
 *   other state hidden, calls with 11 outcomes (unanswered never counts as first response or as connected), duplicates
 *   (marked, decided by a person), reopening with Service Manager approval (older tickets: review) and the finished cycle kept,
 *   payment by coverage and approved terms apart from the technical closing, deadline sweep (remind, escalate, nothing twice, engineer never changed), jobs registered for
 *   IT, intake failure kept and retried, settings saved by the Super Admin only with the reason in the audit log, IT view
 *   without customer data, the same idempotency key sent twice at once gives one ticket, queue counts match the lists.
 */
const tb = require('./_bootstrap');

const HOOK = 'test-2-10-hook-secret-0123456789';
tb.setup({ name: 'support-coordinator-2-10', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  if (uid) h.Cookie = `tp_token=${tokenFor(uid)}`;
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text };
}
const hook = (body) => call('POST', '/service-complaints/webhook', null, body, { 'X-Webhook-Secret': HOOK });
const tk = (id) => db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id);
const noteCount = (uid) => db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ?').get(uid).n;
const notes = (uid, like) => db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const DAY = 86400000; const HOUR = 3600000;
const istDay = (n) => new Date(Date.now() + 5.5 * HOUR + n * DAY).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  require('../services/service-ops-core').ensureSchema();
  // Round-the-clock desk for the test, so working-hour deadlines do not depend on the time the suite runs.
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('support_panel_rules', ?, ?)").run(JSON.stringify({ weekly_off: 'none', work_start: '00:00', work_end: '23:59' }), now);

  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_cities, is_active, must_change_password, created_at, availability_status, skills) VALUES (?,?,'x','staff',?,?,?,?,?,1,0,?,'Active',?)");
  const SC = Number(U.run('KA Coordinator', 'sc210@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', null, now, null).lastInsertRowid);
  const SCTN = Number(U.run('TN Coordinator', 'sctn210@t.test', 'support', 'state_wise', 'Tamil Nadu', 'Tamil Nadu', null, now, null).lastInsertRowid);
  const SM = Number(U.run('KA Service Manager', 'sm210@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', null, now, null).lastInsertRowid);
  const E1 = Number(U.run('KA Engineer', 'e210@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', null, now, 'VFFS').lastInsertRowid);
  const IT = Number(U.run('IT Admin', 'it210@t.test', 'crm_admin', 'all_india', null, null, null, now, null).lastInsertRowid);
  const SA = users.admin; const SH = users.shKA; const ACC = users.accounts;

  // ---- machines and papers (fictional)
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-W1','Asha Rao','Warranty Foods','9811000001','Karnataka','Mysuru','Karnataka','Website','VFFS','won',?)").run(now - 200 * DAY);
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-A1','Bala N','Contract Snacks','9811000002','Karnataka','Bengaluru','Karnataka','Website','VFFS','won',?)").run(now - 900 * DAY);
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-X1','Chitra K','Old Spices','9811000003','Karnataka','Hubballi','Karnataka','Website','VFFS','won',?)").run(now - 1200 * DAY);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  O.run('ORD-W1', 'ENQ-W1', now - 190 * DAY, now - 180 * DAY); O.run('ORD-A1', 'ENQ-A1', now - 890 * DAY, now - 880 * DAY); O.run('ORD-X1', 'ENQ-X1', now - 1190 * DAY, now - 1180 * DAY);
  const M = db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES (?,?,'VFFS 300',?,?,?,?)");
  M.run('MC-W1', 'SN-W1', 'ENQ-W1', 'ORD-W1', now, now); M.run('MC-A1', 'SN-A1', 'ENQ-A1', 'ORD-A1', now, now); M.run('MC-X1', 'SN-X1', 'ENQ-X1', 'ORD-X1', now, now);
  const W = db.prepare('INSERT INTO warranties (id, machine_id, start_date, end_date, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)');
  W.run('WAR-W1', 'MC-W1', now - 180 * DAY, now + 185 * DAY, 'Active', now, now);
  W.run('WAR-A1', 'MC-A1', now - 880 * DAY, now - 515 * DAY, 'Expired', now, now);
  W.run('WAR-X1', 'MC-X1', now - 1180 * DAY, now - 815 * DAY, 'Expired', now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-A1','ORD-A1','ENQ-A1','VFFS 300',?,?,4,'active')").run(now - 100 * DAY, now + 265 * DAY);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', LEAD_WEBHOOK_SECRET: HOOK } });

  /* ============ P0-1 coverage from verified records only */
  const pol = require('../services/service-policy');
  const cov = (ref) => pol.machineCoverage(ref).coverage;
  check('coverage: running warranty = Under warranty', cov({ machine_serial_number: 'SN-W1' }).key === 'warranty');
  check('coverage: warranty over, contract on this machine running = Active AMC', cov({ machine_serial_number: 'SN-A1' }).key === 'amc');
  check('coverage: warranty over and no AMC = Chargeable service', cov({ machine_serial_number: 'SN-X1' }).key === 'chargeable');
  const unk = cov({ machine_serial_number: 'SN-NOT-THERE' });
  check('coverage: unknown serial is "requires verification", never chargeable', unk.key === 'unknown' && /not in the machine register/.test(unk.reason), unk.reason);
  check('coverage: no machine at all is "requires verification"', cov({}).key === 'unknown');

  /* ============ P0-2/P0-3 public intake without a state: kept, needs checking, nothing told back */
  const h1 = await hook({ name: 'Website Visitor', phone: '9822000001', complaint: 'Machine makes loud noise when starting', idempotency_key: 'k210-h1' });
  const t1 = h1.body.id ? tk(h1.body.id) : null;
  let needs1 = []; try { needs1 = JSON.parse((t1 && t1.needs_check) || '[]'); } catch (_) { needs1 = []; }
  check('webhook without a state is stored, not refused', h1.status === 201 && !!t1, `${h1.status} ${h1.text.slice(0, 120)}`);
  check('the missing state is recorded as "to check"', needs1.includes('state'), JSON.stringify(needs1));
  const bad = await call('POST', '/service-complaints/webhook', null, { name: 'x', phone: '9822000009', complaint: 'y' }, { 'X-Webhook-Secret': 'wrong' });
  check('webhook with a wrong secret is refused', bad.status === 401, String(bad.status));
  const vKA = await call('GET', '/service-coordinator/v2/validation?size=100', SC);
  const vTN = await call('GET', '/service-coordinator/v2/validation?size=100', SCTN);
  const inKA = (vKA.body.rows || []).some((r) => r.id === h1.body.id); const inTN = (vTN.body.rows || []).some((r) => r.id === h1.body.id);
  check('a complaint without a state is in Verification required for every coordinator', inKA && inTN, `${vKA.status}/${vTN.status} ${inKA}/${inTN}`);
  const det = await call('GET', `/service-coordinator/v2/validation?kind=details&size=100`, SC);
  check('it is listed under "Missing details"', (det.body.rows || []).some((r) => r.id === h1.body.id));

  const cb = await call('POST', '/chatbot/service-ticket', null, { name: 'Chat Visitor', phone: '9811000001', complaint: 'Film is cutting at the wrong place', idempotency_key: 'k210-cb1' });
  check('chatbot ticket created; the answer holds no customer record (company, place, serial)', cb.status === 201 && !/Warranty Foods|Mysuru|SN-W1|ENQ-W1/.test(cb.text), cb.text.slice(0, 160));
  const look = await call('GET', '/chatbot/customer-lookup?phone=9811000001', null);
  check('public customer lookup tells nothing about a known number', look.status === 200 && !/Asha|Warranty Foods|Mysuru|SN-W1/.test(look.text));
  const st1 = await call('GET', `/chatbot/ticket-status/${cb.body.id}?phone=9800000000`, null);
  const st2 = await call('GET', `/chatbot/ticket-status/${cb.body.id}?phone=9811000001`, null);
  check('ticket status needs the matching phone number', st1.status === 404 && st2.status === 200, `${st1.status}/${st2.status}`);

  /* ============ concurrent submissions with one idempotency key */
  const same = { name: 'Double Click', phone: '9822000077', state: 'Karnataka', city: 'Bengaluru', complaint: 'Heater is not reaching temperature', idempotency_key: 'k210-twice' };
  const [c1, c2] = await Promise.all([hook(same), hook(same)]);
  const twins = db.prepare("SELECT COUNT(*) n FROM service_complaints WHERE idempotency_key = 'k210-twice'").get().n;
  check('the same request sent twice at once makes one ticket', twins === 1 && c1.body.id === c2.body.id, `${c1.status}/${c2.status} n=${twins}`);

  /* ============ coordinator intake (phone), queues and counts */
  const mk = await call('POST', '/service-coordinator/tickets', SC, { name: 'Asha Rao', company: 'Warranty Foods', phone: '9811000001', state: 'Karnataka', city: 'Mysuru', product: 'VFFS 300', machine_serial_number: 'SN-W1', lead_id: 'ENQ-W1', source: 'Email', complaint_category: 'Breakdown', priority: 'urgent', complaint: 'Sealing jaw is not heating at all since morning', confirm_new: true, duplicate_reason: 'Different fault from the chat request', idempotency_key: 'k210-sc1' });
  const T = mk.body.id; const tRow = T ? tk(T) : {};
  check('coordinator registers a ticket; it waits for the Service Manager (no engineer chosen by the CRM)', mk.status === 201 && !tRow.owner_id, `${mk.status} ${mk.text.slice(0, 160)}`);
  check('first response is still open for an e-mail complaint', tRow.deadline_tracked === 1 && !tRow.first_response_at);
  const dash = await call('GET', '/service-coordinator/v2/dashboard', SC);
  const queues = dash.body.queues || [];
  // 21 Dec 2026 (owner decision B): the Location verification queue was added as the eleventh.
  check('11 work queues on the dashboard, Location verification first', queues.length === 11 && queues[0].key === 'location', queues.map((q) => q.key).join(','));
  let match = true; const diff = [];
  for (const q of queues) {
    const l = await call('GET', `/service-coordinator/v2/list?queue=${q.key}&size=100`, SC);
    if (l.body.total !== q.value) { match = false; diff.push(`${q.key}:${q.value}/${l.body.total}`); }
  }
  check('each queue count equals the rows of its list', match, diff.join(' '));
  check('the new ticket is in New and Unassigned', ['new', 'unassigned'].every((k) => (queues.find((q) => q.key === k) || {}).value > 0));

  /* ============ P0-7 other state */
  const other = await call('GET', `/service-coordinator/tickets/${T}`, SCTN);
  const otherCall = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SCTN, { outcome: 'confirmed' });
  check('another state\'s coordinator cannot open or call on the ticket', other.status === 404 && [403, 404].includes(otherCall.status), `${other.status}/${otherCall.status}`);

  /* ============ P0-6 coordinator kept out of estimates */
  const est = await call('POST', '/service-estimates', SC, { complaint_id: T, items: [{ description: 'Heater', qty: 1, rate: 1000 }], tax_rate: 18 });
  check('coordinator cannot create a repair estimate', est.status === 403 && est.body.code === 'ESTIMATE_NOT_ALLOWED', `${est.status} ${est.body.code || ''}`);

  /* ============ §6 calls */
  const dial = await call('POST', `/service-coordinator/v2/tickets/${T}/call`, SC);
  check('without a phone system the CRM says the call was not placed (never "connected")', dial.status === 200 && dial.body.placed === false, dial.text.slice(0, 160));
  const na = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'no_answer' });
  const afterNa = tk(T);
  check('No answer: next call planned by the CRM, not counted as first response', na.status === 200 && na.body.reached === false && !!na.body.callback_at && !afterNa.first_response_at, `${na.status} ${na.text.slice(0, 120)}`);
  const later = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'call_later' });
  check('Call later needs the time of the next call', later.status === 400);
  const appt = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'appointment', visit_date: istDay(2) });
  check('Appointment before an engineer is assigned is refused', appt.status === 409 && appt.body.code === 'ENGINEER_REQUIRED', `${appt.status} ${appt.body.code || ''}`);
  // A call the phone system reports as not answered cannot be saved as reached.
  const cols = db.prepare('PRAGMA table_info(telephony_calls)').all().map((c) => c.name);
  if (!cols.includes('service_complaint_id')) db.exec('ALTER TABLE telephony_calls ADD COLUMN service_complaint_id TEXT');
  db.prepare("INSERT INTO telephony_calls (id, salesperson_id, direction, provider, caller_number, recipient_number, status, started_at, created_at, updated_at, service_complaint_id) VALUES ('CALL-210A', ?, 'outbound', 'test', '9000000000', '9811000001', 'no_answer', ?, ?, ?, ?)").run(SC, now, now, now, T);
  const lie = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'confirmed', call_id: 'CALL-210A' });
  check('a call the phone system did not connect cannot be saved as reached', lie.status === 409 && lie.body.code === 'CALL_NOT_ANSWERED', `${lie.status} ${lie.body.code || ''}`);
  const conf = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'confirmed', notes: 'Customer confirmed the heater fault' });
  const afterConf = tk(T);
  check('Complaint confirmed: first response recorded and the ticket verified', conf.status === 200 && !!afterConf.first_response_at && !!afterConf.verified_at, `${conf.status} fr=${afterConf.first_response_at} v=${afterConf.verified_at}`);
  const hist = await call('GET', `/service-coordinator/v2/tickets/${T}/calls`, SC);
  check('call history keeps every call with 11 outcome choices', (hist.body.calls || []).length >= 2 && (hist.body.outcomes || []).length === 11, `${(hist.body.calls || []).length}/${(hist.body.outcomes || []).length}`);
  const enCall = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, E1, { outcome: 'confirmed' });
  check('a role outside the coordinator desk cannot record coordinator calls', [403, 404].includes(enCall.status), String(enCall.status));

  /* ============ §7 Service Manager assigns; P0-5 visit dates */
  const as = await call('POST', '/service-manager/assign', SM, { ticket_id: T, engineer_id: E1, reason: 'Nearest VFFS engineer' });
  check('the Service Manager assigns the engineer', as.status === 200 && Number(tk(T).owner_id) === E1, `${as.status} ${as.text.slice(0, 160)}`);
  const dates = ['2026-01-05', '2027-02-31', '31/12/2027', 'tomorrow', ''];
  let refused = 0; const codes = [];
  for (const d of dates) { const r = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'appointment', visit_date: d }); codes.push(`${r.status}:${r.body.code || ''}`); if (r.status === 400) refused += 1; }
  check('visit dates in the past, impossible, wrongly written or empty are refused', refused === dates.length, codes.join(' '));
  const smBad = await call('POST', `/service-complaints/${T}/visit/schedule`, SM, { visit_scheduled_date: '2027-02-31' });
  check('the booking address refuses an impossible date too', smBad.status === 400, String(smBad.status));
  const good = await call('POST', `/service-coordinator/v2/tickets/${T}/call-outcome`, SC, { outcome: 'appointment', visit_date: istDay(2), notes: 'Customer free in the morning' });
  check('a real future date the customer agreed is accepted', good.status === 200, `${good.status} ${good.text.slice(0, 160)}`);

  /* ============ duplicates are marked, a person decides */
  const d1 = await hook({ name: 'Asha Rao', phone: '9811000001', state: 'Karnataka', city: 'Mysuru', machine_serial_number: 'SN-W1', complaint: 'Sealing jaw not heating at all since the morning shift', idempotency_key: 'k210-dup1' });
  const dupRow = d1.body.id ? tk(d1.body.id) : {};
  check('a second report of the same fault is kept and marked as a possible duplicate', d1.status === 201 && dupRow.duplicate_of === T, `${d1.status} of=${dupRow.duplicate_of} kind=${dupRow.duplicate_kind}`);
  const dshort = await call('POST', `/service-coordinator/v2/tickets/${d1.body.id}/duplicate`, SC, { decision: 'same', note: '' });
  check('deciding needs a note', dshort.status === 400);
  const dsame = await call('POST', `/service-coordinator/v2/tickets/${d1.body.id}/duplicate`, SC, { decision: 'same', note: 'Same caller, same jaw fault' });
  const dsr = tk(d1.body.id);
  check('"Same complaint" closes the copy and adds it to the original ticket', dsame.status === 200 && dsame.body.joined_to === T && dsr.status === 'closed', `${dsame.status} ${dsr.status}`);
  const d2 = await hook({ name: 'Asha Rao', phone: '9811000001', state: 'Karnataka', city: 'Mysuru', machine_serial_number: 'SN-W1', complaint: 'Printer ribbon jammed and date coding missing', idempotency_key: 'k210-dup2' });
  const dnew = d2.body.id && tk(d2.body.id).duplicate_of ? await call('POST', `/service-coordinator/v2/tickets/${d2.body.id}/duplicate`, SC, { decision: 'new_fault', note: 'Printer fault, not the jaw' }) : { status: 0 };
  check('"New fault" keeps the second ticket open', dnew.status === 200 && tk(d2.body.id).status !== 'closed', `${dnew.status} ${d2.body.id ? tk(d2.body.id).duplicate_of : ''}`);

  /* ============ payment follows coverage and approved terms; it never holds the closing (owner decision 20 Dec) */
  const EST = db.prepare("INSERT INTO service_repair_estimates (id, complaint_id, created_by, status, tax_rate, parts_subtotal, taxable_amount, tax_amount, total_amount, created_at, updated_at) VALUES (?,?,?,'pending_approval',18,1000,1000,180,1180,?,?)");
  const mkT = async (key, phone, serial, name) => { const r = await hook({ name, phone, state: 'Karnataka', city: 'Bengaluru', machine_serial_number: serial, complaint: `Pouch length changes by itself ${key}`, idempotency_key: key }); return r.body.id; };
  const approve = (id, body) => call('POST', `/service-estimates/${id}/decision`, SM, { decision: 'approved', ...body });
  const accept = async (id) => { const a = await call('PATCH', `/service-estimates/${id}/status`, SM, { status: 'sent' }); const b = await call('PATCH', `/service-estimates/${id}/status`, SM, { status: 'accepted' }); return `${a.status}/${b.status}`; };
  const book = (id) => db.prepare("UPDATE service_complaints SET owner_id = ?, assigned_at = ?, status = 'visit_scheduled', visit_scheduled_date = ? WHERE id = ?").run(E1, Date.now(), istDay(0), id);
  const start = (id) => call('POST', `/service-complaints/${id}/visit/start`, E1, {});
  const clearId = (est) => (db.prepare('SELECT id FROM service_payment_clearances WHERE estimate_id = ?').get(est) || {}).id;

  EST.run('SE-W', T, E1, now, now);
  const eW = await approve('SE-W', { coverage_confirmed: true, notes: 'Trying to charge' });
  check('a machine under warranty is never charged', eW.status === 409 && eW.body.code === 'UNDER_WARRANTY', `${eW.status} ${eW.body.code || ''}`);
  const TA = await mkT('k210-amc', '9811000002', 'SN-A1', 'Bala N');
  EST.run('SE-A', TA, E1, now, now);
  const eA1 = await approve('SE-A', {}); const eA2 = await approve('SE-A', { coverage_confirmed: true, notes: 'Crash damage is not in the contract' });
  check('a machine under AMC is charged only with the manager\'s written reason', eA1.status === 409 && eA1.body.code === 'ACTIVE_AMC' && eA2.status === 200, `${eA1.status} ${eA1.body.code || ''} ${eA2.status}`);

  const TX = await mkT('k210-chg', '9811000003', 'SN-X1', 'Chitra K');
  EST.run('SE-X', TX, E1, now, now);
  const eBad = await approve('SE-X', { payment_terms: 'whenever' });
  const eX = await approve('SE-X', { notes: 'Rates checked' }); const acX = await accept('SE-X');
  check('terms are checked; without a choice the customer pays after the work', eBad.status === 400 && eX.status === 200 && eX.body.payment_terms === 'after_work' && acX === '200/200', `${eBad.status} ${eX.status} ${eX.body.payment_terms} ${acX}`);
  book(TX); const sX = await start(TX);
  check('payment after the work: the engineer starts without waiting for Accounts', sX.status === 200 && tk(TX).status === 'in_progress', `${sX.status} ${sX.body.code || ''}`);
  const accNotes = () => notes(ACC, 'Service payment still to check: SE-X');
  const sweepPay = require('../services/service-deadlines');
  sweepPay.sweep(Date.now() + 5 * DAY);
  check('Accounts is not reminded while the work is still going on', accNotes() === 0);
  db.prepare("UPDATE service_complaints SET status = 'resolved', resolved_at = ?, resolution_notes = 'Sensor replaced', updated_at = ? WHERE id = ?").run(Date.now() - HOUR, Date.now(), TX);
  const dX = await call('GET', `/service-coordinator/tickets/${TX}`, SC);
  check('the coordinator sees the money as its own status, without amounts, and the next step is the customer call', dX.body.ticket.settlement.key === 'waiting' && dX.body.next_step.key !== 'payment' && !dX.body.payment_block && !/1180/.test(dX.text), `${dX.body.ticket && dX.body.ticket.settlement.key} ${dX.body.next_step && dX.body.next_step.key}`);
  const clX = await call('POST', `/service-complaints/${TX}/close`, SM, { closure_notes: 'Work done' });
  check('the ticket closes while the payment is still open', clX.status === 200 && tk(TX).status === 'closed', `${clX.status} ${clX.body.code || ''}`);
  const q1 = await call('GET', '/finance/service-payments', ACC);
  const inQ = (q1.body.rows || []).find((r) => r.estimate === 'SE-X');
  check('the open payment stays with Accounts after the closing', !!inQ && inQ.ticket_status === 'closed' && inQ.terms === 'after_work', JSON.stringify(inQ || {}).slice(0, 160));
  sweepPay.sweep(Date.now() + 5 * DAY);
  check('Accounts is reminded once the work is finished, also for a closed ticket', accNotes() === 1, String(accNotes()));
  const scPay = await call('POST', `/finance/service-payments/${clearId('SE-X')}/decision`, SC, { action: 'cleared', reference: 'UTR123' });
  const smPay = await call('POST', `/finance/service-payments/${clearId('SE-X')}/decision`, SM, { action: 'cleared', reference: 'UTR123' });
  check('neither the coordinator nor the Service Manager can confirm a payment', scPay.status === 403 && smPay.status === 403, `${scPay.status}/${smPay.status}`);
  const accPay = await call('POST', `/finance/service-payments/${clearId('SE-X')}/decision`, ACC, { action: 'cleared', reference: 'UTR-TEST-210' });
  const dX2 = await call('GET', `/service-manager/tickets/${TX}`, SM);
  check('Accounts confirms with a reference; the closed ticket shows "settled"', accPay.status === 200 && dX2.body.ticket.settlement.key === 'settled', `${accPay.status} ${dX2.body.ticket && dX2.body.ticket.settlement.key}`);

  const TV = await mkT('k210-adv', '9811000003', 'SN-X1', 'Chitra K');
  await call('POST', `/service-coordinator/v2/tickets/${TV}/call-outcome`, SC, { outcome: 'confirmed', notes: 'Customer confirmed the fault' });
  EST.run('SE-V', TV, E1, now, now);
  const eV = await approve('SE-V', { payment_terms: 'advance', notes: 'New customer terms' }); const acV = await accept('SE-V');
  book(TV); const sV1 = await start(TV);
  check('approved "advance" terms hold the start of the visit', eV.status === 200 && acV === '200/200' && sV1.status === 409 && sV1.body.code === 'PAYMENT_NOT_CONFIRMED', `${eV.status} ${acV} ${sV1.status} ${sV1.body.code || ''}`);
  const dV = await call('GET', `/service-coordinator/tickets/${TV}`, SC);
  check('the coordinator sees that Accounts acts next', dV.body.next_step.key === 'payment' && dV.body.next_step.who === 'Accounts' && !!dV.body.payment_block, JSON.stringify(dV.body.next_step));
  await call('POST', `/finance/service-payments/${clearId('SE-V')}/decision`, ACC, { action: 'cleared', reference: 'UTR-ADV-210' });
  const sV2 = await start(TV);
  check('after Accounts confirms the advance the engineer starts', sV2.status === 200, `${sV2.status} ${sV2.body.code || ''}`);

  /* ============ reopening: the Service Manager approves; older tickets go through a review */
  db.prepare("UPDATE service_complaints SET status = 'closed', resolved_at = ?, closed_at = ?, resolution_notes = 'Heater replaced', updated_at = ? WHERE id = ?").run(Date.now() - 2 * HOUR, Date.now() - HOUR, Date.now(), T);
  const ro = await call('POST', `/service-coordinator/v2/tickets/${T}/reopen`, SC, { reason: 'Heater failed again after two days' });
  check('coordinator asks to reopen; the ticket stays closed until the Service Manager decides', ro.status === 200 && ro.body.requested === true && ro.body.older === false && tk(T).status === 'closed', `${ro.status} ${ro.text.slice(0, 120)}`);
  const rq = await call('GET', '/service-manager/reopen-requests', SM);
  const req = (rq.body.rows || []).find((r) => r.ticket === T);
  check('the request is in the Service Manager\'s list', !!req && req.can_decide === true && req.older === false);
  const ok = req ? await call('POST', `/service-manager/reopen-requests/${req.id}/decision`, SM, { action: 'approve', note: 'Visit again' }) : { status: 0 };
  const re = tk(T); const snap = db.prepare('SELECT * FROM service_reopen_history WHERE ticket_id = ?').get(T);
  let snapStatus = null; try { snapStatus = JSON.parse(snap.snapshot).status; } catch (_) { snapStatus = null; }
  check('approved: the ticket is open again and the finished cycle is kept', ok.status === 200 && ['new', 'assigned'].includes(re.status) && re.reopen_count === 1 && snapStatus === 'closed', `${ok.status} ${re.status} ${snapStatus}`);
  const lq = await call('GET', '/service-coordinator/v2/list?queue=reopened&size=100', SC);
  check('it shows in the Reopened queue', (lq.body.rows || []).some((r) => r.id === T));
  // A ticket finished 45 days ago: a review instead of a refusal.
  const oldEnd = (id) => db.prepare("UPDATE service_complaints SET status = 'closed', resolved_at = ?, closed_at = ? WHERE id = ?").run(Date.now() - 45 * DAY, Date.now() - 45 * DAY, id);
  oldEnd(TX);
  const ow = await call('POST', `/service-coordinator/v2/tickets/${TX}/reopen`, SC, { reason: 'Same sensor fault came back' });
  check('a ticket older than 30 days is sent to a review, not refused', ow.status === 200 && ow.body.requested === true && ow.body.older === true && tk(TX).status === 'closed', `${ow.status} ${ow.text.slice(0, 160)}`);
  const ow2 = await call('POST', `/service-coordinator/v2/tickets/${TX}/reopen`, SC, { reason: 'Same sensor fault came back' });
  check('the same review is not asked twice', ow2.status === 409, String(ow2.status));
  const owSC = await call('POST', `/service-manager/reopen-requests/${ow.body.request_id}/decision`, SC, { action: 'approve', note: 'Please open' });
  const owNo = await call('POST', `/service-manager/reopen-requests/${ow.body.request_id}/decision`, SM, { action: 'approve', note: '' });
  const owYes = await call('POST', `/service-manager/reopen-requests/${ow.body.request_id}/decision`, SM, { action: 'approve', note: 'Same part, our repair' });
  check('the review needs an authorised person and a written note', owSC.status === 403 && owNo.status === 400 && owNo.body.code === 'REVIEW_NOTE_REQUIRED' && owYes.status === 200 && tk(TX).status !== 'closed', `${owSC.status}/${owNo.status}/${owYes.status}`);
  oldEnd(TV);
  const smAsk = await call('POST', `/service-complaints/${TV}/reopen`, SM, { reason: 'Customer called me directly' });
  const smOwn = await call('POST', `/service-manager/reopen-requests/${smAsk.body.request_id}/decision`, SM, { action: 'approve', note: 'My own request' });
  const saYes = await call('POST', `/service-manager/reopen-requests/${smAsk.body.request_id}/decision`, SA, { action: 'approve', note: 'Goodwill, approved' });
  check('the Service Manager\'s own older ticket is decided by the Super Admin', smAsk.status === 202 && smOwn.status === 403 && saYes.status === 200 && notes(SA, `%${TV}%`) > 0, `${smAsk.status}/${smOwn.status}/${saYes.status}`);
  db.prepare("UPDATE service_complaints SET status = 'closed', closed_at = ?, resolved_at = ? WHERE id = ?").run(Date.now(), Date.now(), TA);
  const shAsk = await call('POST', `/service-complaints/${TA}/reopen`, SH, { reason: 'Customer met me at the fair' });
  check('a State Head asks too; only the Service Manager reopens', [202, 403].includes(shAsk.status) && tk(TA).status === 'closed', `${shAsk.status} ${shAsk.text.slice(0, 100)}`);

  /* ============ missed calls: one working hour; no invented resolution deadline */
  const office = { ...pol.DEFAULT_RULES };
  const sat = Date.parse('2026-12-19T18:10:00+05:30');
  check('a call missed at 18:10 on Saturday is escalated at 10:10 on Monday', pol.missedCallDue(sat, office) === Date.parse('2026-12-21T10:10:00+05:30'), new Date(pol.missedCallDue(sat, office)).toISOString());
  check('no resolution deadline unless the Super Admin sets one', pol.resolutionDue(now, 'urgent', office) === null && pol.resolutionDue(now, 'normal', { ...office, resolve_days_normal: 5 }) > now);
  db.prepare("INSERT INTO service_missed_calls (call_id, phone, state, status, created_at) VALUES ('MC-1', '9822000088', 'Karnataka', 'open', ?)").run(Date.now());
  sweepPay.sweep(Date.now() + 50 * 60000); const early = notes(SM, 'Missed service call not returned: 9822000088');
  sweepPay.sweep(Date.now() + 65 * 60000); const lateN = notes(SM, 'Missed service call not returned: 9822000088');
  check('a missed call goes to the Service Manager after the hour, not before', early === 0 && lateN === 1, `${early}/${lateN}`);

  /* ============ deadline sweep: remind, escalate, nothing twice, engineer kept */
  const sw = require('../services/service-deadlines');
  const L2 = await hook({ name: 'Late Customer', phone: '9822000055', state: 'Karnataka', city: 'Bengaluru', priority: 'urgent', complaint: 'Machine completely stopped, line down', idempotency_key: 'k210-late' });
  const LT = L2.body.id;
  db.prepare('UPDATE service_complaints SET owner_id = ?, assigned_at = ?, created_at = ?, sla_started_at = ?, sla_due_at = ? WHERE id = ?').run(E1, Date.now() - 30 * HOUR, Date.now() - 30 * HOUR, Date.now() - 30 * HOUR, Date.now() - 29 * HOUR, LT);
  const r1 = sw.sweep();
  const shAfter1 = noteCount(SH); const saAfter1 = noteCount(SA); const scAfter1 = noteCount(SC);
  const r2 = sw.sweep();
  check('the sweep reminds and escalates a late ticket', r1.late > 0 && r1.escalated > 0, JSON.stringify(r1));
  check('State Head and Super Admin are told "Still not done"', notes(SH, `Still not done:%${LT}`) > 0 && notes(SA, `Still not done:%${LT}`) > 0);
  check('a second run sends nothing twice', noteCount(SH) === shAfter1 && noteCount(SA) === saAfter1 && noteCount(SC) === scAfter1 && r2.reminded === 0 && r2.escalated === 0, JSON.stringify(r2));
  check('the engineer is never changed by a missed deadline', Number(tk(LT).owner_id) === E1);

  /* ============ jobs and IT view */
  const itv = await call('GET', '/it-admin/automation/panels/2-10', IT);
  const keys = (itv.body.jobs || []).map((j) => j.key || j.job_key);
  check('the 5 service jobs are registered for IT', ['service_sla', 'service_coordinator', 'service_manager', 'service_recommendations', 'service_intake_retry'].every((k) => keys.includes(k)), `${itv.status} ${keys.join(',')}`);
  check('the IT view holds no customer name, phone or complaint', itv.status === 200 && !/Asha|Warranty Foods|9811000001|9822000055|Late Customer|Sealing jaw|line down/.test(itv.text));
  const itTicket = await call('GET', `/service-coordinator/tickets/${T}`, IT);
  check('IT cannot open a service ticket', [403, 404].includes(itTicket.status), String(itTicket.status));

  /* ============ intake failure kept and tried again */
  const support = require('../services/service-support');
  process.env.SERVICE_INTAKE_FAIL = '1';
  const q = support.intake('Website Chatbot', { name: 'Stored Later', phone: '9822000066', state: 'Karnataka', complaint: 'Conveyor belt slipping', idempotency_key: 'k210-fail' }, require('../routes/service-complaints-webhook').chatbotIntegrationUserId());
  let retryErr = null; try { support.retryIntake({ all: true }); } catch (e) { retryErr = e.message; }
  delete process.env.SERVICE_INTAKE_FAIL;
  check('a complaint that could not be stored is kept with a WAIT number', q.queued === true && /^WAIT-\d+$/.test(q.reference), JSON.stringify(q));
  check('a failed retry is reported, the complaint stays waiting', !!retryErr && support.intakeHealth().waiting === 1, retryErr || '');
  const rr = support.retryIntake({ all: true });
  const stored = db.prepare("SELECT COUNT(*) n FROM service_complaints WHERE idempotency_key = 'k210-fail'").get().n;
  check('the next try stores it once; nothing is left waiting', rr.stored === 1 && stored === 1 && support.intakeHealth().waiting === 0, JSON.stringify(rr));

  /* ============ 21 Dec 2026 owner decisions A-F and the starting deadlines */
  const office2 = { ...pol.DEFAULT_RULES };
  const satNight = Date.parse('2026-12-19T22:00:00+05:30'); const sat18 = Date.parse('2026-12-19T18:00:00+05:30');
  check('A: an Emergency deadline runs day and night (Saturday 22:00 + 1 hour = 23:00)', pol.firstResponseDue(satNight, 'urgent', office2) === satNight + HOUR);
  check('A: a High deadline counts working hours and the weekly off (Saturday 18:00 + 4 working hours = Monday 13:00)', pol.firstResponseDue(sat18, 'high', office2) === Date.parse('2026-12-21T13:00:00+05:30'), new Date(pol.firstResponseDue(sat18, 'high', office2)).toISOString());
  db.prepare("INSERT INTO company_events (title, event_date, is_corporate_holiday, created_at) VALUES ('Test holiday', '2026-12-21', 1, ?)").run(Date.now());
  check('A: a company holiday is skipped too (Monday holiday: Tuesday 13:00)', pol.firstResponseDue(sat18, 'high', office2) === Date.parse('2026-12-22T13:00:00+05:30'), new Date(pol.firstResponseDue(sat18, 'high', office2)).toISOString());
  db.prepare("DELETE FROM company_events WHERE title = 'Test holiday'").run();
  const D0 = pol.DEFAULT_RULES;
  check('starting values: first contact 1 h / 4 working h / 1 working day; assignment 1 h / 2 / 4 working h; booking 1 h / 2 working h / 1 working day',
    D0.first_response_hours_urgent === 1 && D0.first_response_hours_high === 4 && D0.first_response_days_normal === 1 && D0.assign_hours_urgent === 1 && D0.assign_hours_high === 2 && D0.response_hours === 4
    && D0.book_hours_urgent === 1 && D0.book_hours_high === 2 && D0.book_days_normal === 1 && D0.emergency_round_the_clock === true);
  const fri17 = Date.parse('2026-12-18T17:00:00+05:30');
  check('Normal visit booking: 1 working day (Friday 17:00 -> Saturday 17:00)', pol.bookingDue(fri17, 'normal', office2) === Date.parse('2026-12-19T17:00:00+05:30'), new Date(pol.bookingDue(fri17, 'normal', office2)).toISOString());

  // An overdue deadline is never reset silently: changing the engineer keeps the missed booking deadline.
  const E2 = Number(U.run('KA Engineer Two', 'e210b@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', null, now, 'VFFS').lastInsertRowid);
  const BM = (await hook({ name: 'Booking Late', phone: '9822000101', state: 'Karnataka', city: 'Mysuru', complaint: 'Printer smudging the date code on pouches', idempotency_key: 'k210-bm' })).body.id;
  const dueWas = Date.now() - 2 * DAY;
  db.prepare("UPDATE service_complaints SET owner_id = ?, status = 'assigned', assigned_at = ?, sla_started_at = ?, sla_due_at = ? WHERE id = ?").run(E1, Date.now() - 3 * DAY, Date.now() - 3 * DAY, dueWas, BM);
  const reBM = await call('POST', '/service-manager/assign', SM, { ticket_id: BM, engineer_id: E2, reason: 'First engineer is on another site' });
  const miss = db.prepare("SELECT * FROM service_deadline_misses WHERE ticket_id = ? AND deadline = 'booking'").get(BM);
  const dBM = await call('GET', `/service-coordinator/tickets/${BM}`, SC);
  check('a missed booking deadline is kept when the engineer changes, with the cause', reBM.status === 200 && !!miss && miss.due_at === dueWas && miss.cause === 'engineer changed' && tk(BM).sla_due_at > Date.now(), `${reBM.status} ${JSON.stringify(miss)}`);
  check('the ticket shows the missed deadline after the new cycle starts', (dBM.body.missed_deadlines || []).length === 1 && /engineer changed/.test(JSON.stringify(dBM.body.missed_deadlines)));

  // B: Location verification queue.
  const LQ = (await hook({ name: 'No Place Customer', phone: '9822000102', complaint: 'Filler not dosing properly please help', idempotency_key: 'k210-loc' })).body.id;
  const kaRow = ((await call('GET', '/service-coordinator/tickets?size=200', SC)).body.rows || []).find((r) => r.id === LQ);
  const kaD = await call('GET', `/service-coordinator/tickets/${LQ}`, SC);
  check('B: a complaint without a state is in the shared queue, but another state\'s coordinator sees only what finds the location', !!kaRow && kaRow.limited === true && kaRow.complaint === null && kaD.status === 200 && kaD.body.limited === true && !/dosing/.test(kaD.text) && /9822000102/.test(kaD.text), kaD.text.slice(0, 160));
  const qLoc = await call('GET', '/service-coordinator/v2/dashboard', SC);
  check('B: "Location verification" is one of the work queues', /Location verification/.test(qLoc.text), String(qLoc.status));
  const kaVerify = await call('POST', `/service-coordinator/tickets/${LQ}/verify`, SC, { note: 'checked' });
  const kaOther = await call('POST', `/service-coordinator/v2/tickets/${LQ}/details`, SC, { name: 'Changed Name' });
  const kaLegacy = await call('GET', `/service-complaints/${LQ}`, SC);
  check('B: no other action and no other screen opens the complaint before the location is known', kaVerify.status === 403 && kaVerify.body.code === 'LOCATION_FIRST' && kaOther.status === 403 && [403, 404].includes(kaLegacy.status), `${kaVerify.status}/${kaOther.status}/${kaLegacy.status}`);
  const tnTake = await call('POST', `/service-coordinator/v2/tickets/${LQ}/location`, SCTN, {});
  const kaTake = await call('POST', `/service-coordinator/v2/tickets/${LQ}/location`, SC, {});
  const kaSave = await call('POST', `/service-coordinator/v2/tickets/${LQ}/details`, SC, { state: 'Karnataka' });
  check('B: one coordinator at a time: the second one is told who is checking it', tnTake.status === 200 && kaTake.status === 409 && kaTake.body.code === 'LOCATION_TAKEN' && /TN Coordinator/.test(kaTake.body.error) && kaSave.status === 409, `${tnTake.status}/${kaTake.status}/${kaSave.status}`);
  const tnSave = await call('POST', `/service-coordinator/v2/tickets/${LQ}/details`, SCTN, { state: 'Karnataka', city: 'Hubballi' });
  const locHist = db.prepare("SELECT * FROM service_location_history WHERE ticket_id = ?").all(LQ);
  check('B: the location is saved, kept in the history, and the complaint moves to that state', tnSave.status === 200 && tnSave.body.left_your_area === true && tk(LQ).state === 'Karnataka' && Number(tk(LQ).location_verified_by) === SCTN && locHist.length === 1 && /Karnataka/.test(locHist[0].after) && Number(locHist[0].changed_by) === SCTN, `${tnSave.status} ${JSON.stringify(tnSave.body).slice(0, 120)}`);
  const tnAfter = await call('GET', `/service-coordinator/tickets/${LQ}`, SCTN); const kaAfter = await call('GET', `/service-coordinator/tickets/${LQ}`, SC);
  check('B: afterwards only the coordinators of that state open it, in full', tnAfter.status === 404 && kaAfter.status === 200 && !kaAfter.body.limited && /dosing/.test(kaAfter.text), `${tnAfter.status}/${kaAfter.status}`);
  const kaFix = await call('POST', `/service-coordinator/v2/tickets/${LQ}/details`, SC, { state: 'Tamil Nadu' });
  check('B: correcting a known state needs a reason; nothing changes without it', kaFix.status === 400 && kaFix.body.code === 'REASON_REQUIRED' && tk(LQ).state === 'Karnataka' && db.prepare('SELECT COUNT(*) n FROM service_location_history WHERE ticket_id = ?').get(LQ).n === 1, `${kaFix.status}`);

  // D: the coordinator books the customer's date only when the engineer is free, the day is a working day and no advance payment is open.
  const DB1 = await mkT('k210-book', '9811000031', 'SN-NONE-1', 'Deepa B');
  db.prepare("UPDATE service_complaints SET owner_id = ?, status = 'assigned', assigned_at = ?, sla_started_at = ?, sla_due_at = ? WHERE id = ?").run(E1, Date.now(), Date.now(), Date.now() + DAY, DB1);
  db.prepare("INSERT INTO company_events (title, event_date, is_corporate_holiday, created_at) VALUES ('Test holiday 2', ?, 1, ?)").run(istDay(2), Date.now());
  const onHoliday = await call('POST', `/service-coordinator/tickets/${DB1}/visit-confirmation`, SC, { status: 'confirmed', confirmed_date: istDay(2) });
  check('D: a customer date on a company holiday is kept but not booked; the Service Manager decides', onHoliday.status === 200 && onHoliday.body.booked === false && /holiday/.test(onHoliday.body.message || '') && tk(DB1).status === 'assigned', JSON.stringify(onHoliday.body).slice(0, 160));
  db.prepare("DELETE FROM company_events WHERE title = 'Test holiday 2'").run();
  const okDay = await call('POST', `/service-coordinator/tickets/${DB1}/visit-confirmation`, SC, { status: 'confirmed', confirmed_date: istDay(3) });
  check('D: on a working day with the engineer free the coordinator books it', okDay.status === 200 && okDay.body.booked === true && tk(DB1).status === 'visit_scheduled' && tk(DB1).visit_scheduled_date === istDay(3), JSON.stringify(okDay.body).slice(0, 160));
  const DB2 = await mkT('k210-book2', '9811000032', 'SN-X1', 'Esha V');
  EST.run('SE-D2', DB2, E1, now, now); await approve('SE-D2', { payment_terms: 'advance', notes: 'Advance needed' }); await accept('SE-D2');
  db.prepare("UPDATE service_complaints SET owner_id = ?, status = 'assigned', assigned_at = ?, sla_started_at = ?, sla_due_at = ? WHERE id = ?").run(E1, Date.now(), Date.now(), Date.now() + DAY, DB2);
  const advBook = await call('POST', `/service-coordinator/tickets/${DB2}/visit-confirmation`, SC, { status: 'confirmed', confirmed_date: istDay(3) });
  check('D: with an advance payment not yet confirmed by Accounts the visit is not booked', advBook.status === 200 && advBook.body.booked === false && /Accounts/.test(advBook.body.message || '') && tk(DB2).status === 'assigned', JSON.stringify(advBook.body).slice(0, 180));

  // E: missing papers never make a service chargeable; the Service Manager decides with evidence; the customer accepts first.
  const EC = (await hook({ name: 'Farah C', phone: '9811000033', state: 'Karnataka', city: 'Mangaluru', complaint: 'Labeller skips every tenth bottle', idempotency_key: 'k210-chg-e' })).body.id;
  await call('POST', `/service-coordinator/v2/tickets/${EC}/call-outcome`, SC, { outcome: 'confirmed', notes: 'Customer confirmed the fault' });
  await call('POST', `/service-coordinator/tickets/${EC}/verify`, SC, { note: 'Customer and problem checked' });
  const noEv = await call('POST', `/service-coordinator/v2/tickets/${EC}/coverage-check`, SC, { coverage: 'chargeable', note: 'Customer has no invoice and no AMC copy' });
  const prop = await call('POST', `/service-coordinator/v2/tickets/${EC}/coverage-check`, SC, { coverage: 'chargeable', evidence: 'other', note: 'Customer has no invoice and no AMC copy' });
  const dEC = await call('GET', `/service-coordinator/tickets/${EC}`, SC);
  check('E: evidence is required, and the coordinator\'s "chargeable" stays "requires verification" until the Service Manager decides', noEv.status === 400 && noEv.body.code === 'EVIDENCE_REQUIRED' && prop.status === 200 && prop.body.proposed === true && dEC.body.ticket.coverage === 'unknown' && dEC.body.next_step.key === 'coverage_decision', `${noEv.status}/${prop.status} ${dEC.body.ticket && dEC.body.ticket.coverage} ${JSON.stringify(dEC.body.next_step)}`);
  const smCov = await call('POST', `/service-manager/tickets/${EC}/coverage`, SM, { coverage: 'chargeable', evidence: 'invoice', note: 'Invoice of 2019 seen, one year warranty, no AMC' });
  const auCov = db.prepare("SELECT details FROM audit_logs WHERE action = 'service_coverage_checked' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(EC);
  check('E: the Service Manager decides "chargeable" with evidence and a reason, kept in the audit log', smCov.status === 200 && smCov.body.coverage.key === 'chargeable' && !!auCov && /Invoice/.test(auCov.details), `${smCov.status}`);
  book(EC); const noAcc = await start(EC);
  check('E: chargeable work does not start before the customer accepts the charges', noAcc.status === 409 && noAcc.body.code === 'CHARGES_NOT_ACCEPTED', `${noAcc.status} ${noAcc.body.code || ''}`);
  const acc = await call('POST', `/service-coordinator/v2/tickets/${EC}/accept-charges`, SC, { channel: 'call', note: 'Mr Farah accepted the visit charge on the phone' });
  const yesAcc = await start(EC);
  check('E: after the recorded acceptance the engineer starts', acc.status === 200 && !!tk(EC).charges_accepted_at && yesAcc.status === 200, `${acc.status}/${yesAcc.status} ${yesAcc.body.code || ''}`);

  // F: a reason for every settings change, on the server, for every panel; old value, new value, employee, time, reason kept.
  const noWhy = await call('PUT', '/service-coordinator/v2/settings', SA, { first_response_hours_high: 5 }, { 'X-Change-Reason': '' });
  check('F: a settings change without a reason is refused (428) and nothing changes', noWhy.status === 428 && noWhy.body.code === 'REASON_REQUIRED' && pol.getRules().first_response_hours_high === 4, `${noWhy.status} ${noWhy.text.slice(0, 120)}`);
  const vrNo = await call('PUT', '/settings/visit-reminders', SA, { same_day: false }, { 'X-Change-Reason': '' });
  const vrYes = await call('PUT', '/settings/visit-reminders', SA, { same_day: false }, { 'X-Change-Reason': encodeURIComponent('Customers asked for two days notice') });
  const vrLog = db.prepare("SELECT * FROM config_change_log WHERE request LIKE '%visit-reminders%' ORDER BY id DESC LIMIT 1").get();
  check('F: the same rule holds on another panel\'s settings (visit reminders)', vrNo.status === 428 && vrYes.status === 200 && !!vrLog, `${vrNo.status}/${vrYes.status}`);
  check('F: the change log keeps setting, old value, new value, employee, time and reason', !!vrLog && Number(vrLog.changed_by) === Number(SA) && vrLog.reason === 'Customers asked for two days notice' && vrLog.new_value !== vrLog.old_value && vrLog.changed_at > 0, JSON.stringify(vrLog || {}).slice(0, 200));

  // F across panels: approval reminders (Sales), Branch Head discount limit (Sales management), escalation target (2.5/2.6).
  const otherPanels = [['PUT', '/settings/approval-sla', { reminder_hours: 24, escalation_hours: 48 }], ['PUT', '/settings/salesman-discount-rule', { branch_head_max_pct: 6 }], ['PUT', '/escalation-requests/settings', { target: 'sales_head' }]];
  const otherNo = []; const otherYes = [];
  for (const [m, r, b] of otherPanels) { otherNo.push((await call(m, r, SA, b, { 'X-Change-Reason': '' })).status); otherYes.push((await call(m, r, SA, b, { 'X-Change-Reason': encodeURIComponent('Agreed in the weekly review') })).status); }
  const otherLog = db.prepare("SELECT COUNT(*) AS n FROM config_change_log WHERE reason = 'Agreed in the weekly review'").get().n;
  check('F: other panels\' settings are refused without a reason and saved and logged with one', otherNo.every((s) => s === 428) && otherYes.every((s) => s === 200) && otherLog >= otherPanels.length, `${otherNo}/${otherYes} logged=${otherLog}`);

  /* ============ settings: Super Admin only, reason in the audit log */
  const before = pol.getRules().first_response_hours_urgent;
  const scSet = await call('PUT', '/service-coordinator/v2/settings', SC, { first_response_hours_urgent: 2 }, { 'X-Change-Reason': 'try' });
  check('a coordinator cannot change the settings', scSet.status === 403, String(scSet.status));
  const saSet = await call('PUT', '/service-coordinator/v2/settings', SA, { first_response_hours_urgent: 2 }, { 'X-Change-Reason': 'Night shift starts later' });
  const au = db.prepare("SELECT details FROM audit_logs WHERE action = 'support_panel_rules_saved' ORDER BY id DESC LIMIT 1").get();
  check('the Super Admin changes the emergency first-response time', saSet.status === 200 && pol.getRules().first_response_hours_urgent === 2, `${saSet.status} ${before}->${pol.getRules().first_response_hours_urgent}`);
  check('the change and its reason are in the audit log', !!au && /Night shift starts later/.test(au.details) && /first_response_hours_urgent/.test(au.details), au ? au.details.slice(0, 160) : 'none');
  const outOfRange = await call('PUT', '/service-coordinator/v2/settings', SA, { first_response_hours_urgent: 500 }, { 'X-Change-Reason': 'typo' });
  check('a value outside the allowed range is refused', outOfRange.status === 400, String(outOfRange.status));
  check('default first-response deadlines: Emergency 1 h, High 4 h, Normal 1 working day', pol.DEFAULT_RULES.first_response_hours_urgent === 1 && pol.DEFAULT_RULES.first_response_hours_high === 4 && pol.DEFAULT_RULES.first_response_days_normal === 1);
}

run().then(() => {
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  return tb.stopChild(server && server.child).catch(() => {}).then(() => process.exit(failed ? 1 : 0));
}).catch(async (e) => {
  console.error(e);
  try { await tb.stopChild(server && server.child); } catch (_) { /* ignore */ }
  process.exit(1);
});
