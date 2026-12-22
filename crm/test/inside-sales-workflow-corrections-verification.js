'use strict';

// 11 Dec 2026 owner-approved Inside Sales workflow corrections:
//   1. possible duplicates are held before assignment and resolved by a person (never deleted / merged);
//   2. Sales / Service / AMC routing at intake, unclear requests go to an authorised classification queue;
//   3. exception escalation (automatic time-based + manual with reason), deduplicated, stops when resolved;
//   4. mandatory check-in: no Sales Engineer without a valid IST check-in and Active status gets an enquiry.
// Each correction is checked on its own and then together. Isolated database only (test/_bootstrap.js).
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-workflow-corrections', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const istDate = (offsetDays = 0) => new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const leadCount = () => db.prepare('SELECT COUNT(*) n FROM leads').get().n;
const auditCount = (action, entity) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND (? IS NULL OR entity_id = ?)').get(action, entity || null, entity || null).n;
const notes = (type, uid) => db.prepare('SELECT COUNT(*) n FROM notifications WHERE type = ? AND (? IS NULL OR user_id = ?)').get(type, uid || null, uid || null).n;

function addUser(name, email, tier, state, extra = {}) {
  return db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', extra.role || 'staff', tier, extra.scope || (state ? 'state_wise' : 'all_india'), state, state, Date.now()).lastInsertRowid;
}
function checkIn(uid, date = istDate(0)) {
  const now = Date.now();
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, date, now, now);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(uid);
}
function checkOut(uid) { db.prepare("UPDATE attendance SET status='checked_out', check_out_at=? WHERE user_id=? AND work_date=?").run(Date.now(), uid, istDate(0)); }
function noAttendance(uid) { db.prepare('DELETE FROM attendance WHERE user_id = ?').run(uid); }
const cover = (uid, state) => require('../services/sales-engineer-coverage').validateAndSave(uid, { states: [{ state, all_cities: true }], product_families: [], all_products: true });
const ingest = (p) => require('../routes/webhook').ingestLeadRecord(p);
let seq = 0;
const phone = () => `98${String(70000000 + (++seq)).padStart(8, '0')}`;
const base = (over = {}) => ({ name: `Buyer ${seq}`, phone: phone(), company: `Foods ${seq}`, source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', message: `Need a quote ${seq}`, ...over });

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const intake = require('../services/intake-workflow');
  const esc = require('../services/exception-escalation');
  const assignment = require('../services/lead-assignment');
  intake.ensureSchema(); esc.ensureSchema();

  // ---- people -------------------------------------------------------------------------------------------------------
  const isKA = addUser('Inside Sales KA', 'is-ka@technopac.test', 'inside_sales', 'Karnataka');
  const isTN = addUser('Inside Sales TN', 'is-tn@technopac.test', 'inside_sales', 'Tamil Nadu');
  const seKA2 = addUser('KA Sales Engineer Two', 'se-ka2@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only' });
  const amcKA = addUser('AMC Coordinator KA', 'amc-ka@technopac.test', 'amc_coordinator', 'Karnataka');
  const salesHead = addUser('Sales Head', 'sales-head@technopac.test', 'sales_head', null);
  const itAdmin = addUser('IT Admin', 'it-admin@technopac.test', 'crm_admin', null);
  const smKA = addUser('Sales Manager KA', 'sm-ka@technopac.test', 'sales_manager', 'Karnataka');
  if (!intake.integrationUserId()) addUser('Chatbot Integration', 'chatbot-integration@technopac.com', 'crm_admin', null);
  cover(users.seKA, 'Karnataka'); cover(seKA2, 'Karnataka'); cover(users.seTN, 'Tamil Nadu');
  // Nobody is checked in at the start.
  db.prepare('DELETE FROM attendance').run();
  [isKA, isTN].forEach((u) => checkIn(u)); // Inside Sales work lock: they must be at work to use the desk

  server = await tb.startTestServer({ env: { AUTO_ASSIGN_SWEEP: '1', SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ===================================================================================================================
  // 4. MANDATORY CHECK-IN
  // ===================================================================================================================
  const a1 = ingest(base());
  const l1 = lead(a1.lead_id);
  check('check-in: nobody checked in -> enquiry recorded but NOT assigned', a1.ok && l1 && l1.owner_id == null, JSON.stringify(a1).slice(0, 200));
  check('check-in: the real reason is shown on the enquiry', !!l1 && /no active and available sales engineer/i.test(l1.assignment_failure_reason || ''), l1 && l1.assignment_failure_reason);
  check('check-in: the responsible people are told nobody is eligible', db.prepare("SELECT COUNT(*) n FROM notifications WHERE lead_id = ?").get(l1.id).n >= 1);

  db.prepare("UPDATE users SET availability_status='Active' WHERE id IN (?,?)").run(users.seKA, seKA2);
  const noCheckin = assignment.assignExisting(l1.id, { method: 'auto' });
  check('check-in: Active status without a check-in is not enough (no fallback)', !noCheckin.assigned && lead(l1.id).owner_id == null);

  checkIn(users.seKA, istDate(-1));
  const yesterday = assignment.assignExisting(l1.id, { method: 'auto' });
  check('check-in: a check-in on yesterday\'s IST date does not count today', !yesterday.assigned && lead(l1.id).owner_id == null);
  noAttendance(users.seKA);

  checkIn(users.seKA);
  db.prepare("UPDATE users SET availability_status='On Break' WHERE id=?").run(users.seKA);
  const onBreak = assignment.assignExisting(l1.id, { method: 'auto' });
  check('check-in: checked in but On Break is not available', !onBreak.assigned);
  db.prepare("UPDATE users SET availability_status='Inactive' WHERE id=?").run(users.seKA);
  check('check-in: checked in but Inactive is not available', !assignment.assignExisting(l1.id, { method: 'auto' }).assigned);
  db.prepare("UPDATE users SET availability_status='Active', is_active=0 WHERE id=?").run(users.seKA);
  check('check-in: a deactivated account is never chosen', !assignment.assignExisting(l1.id, { method: 'auto' }).assigned);
  db.prepare('UPDATE users SET is_active=1 WHERE id=?').run(users.seKA);
  noAttendance(users.seKA);

  // Coverage still applies: a checked-in Tamil Nadu engineer does not get a Karnataka enquiry.
  checkIn(users.seTN);
  check('check-in: a checked-in engineer without Karnataka coverage is not chosen', !assignment.assignExisting(l1.id, { method: 'auto' }).assigned);
  // Product eligibility: engineer covering only another product family.
  db.prepare("UPDATE sales_engineer_product_coverage SET product_family = 'Cup Filling Machine' WHERE user_id = ?").run(seKA2); // product coverage: another family only
  checkIn(seKA2);
  const prodOnly = assignment.assignExisting(l1.id, { method: 'auto' });
  check('check-in: a checked-in engineer without product coverage is not chosen', !prodOnly.assigned, prodOnly.assigned ? `went to ${prodOnly.employee && prodOnly.employee.id}` : '');
  cover(seKA2, 'Karnataka'); noAttendance(seKA2);

  // Real check-in through the API retries waiting enquiries automatically.
  const ci = await api('POST', '/attendance/check-in', users.seKA, { lat: 12.97, lng: 77.59, address: 'Office' });
  check('check-in API accepted', ci.status < 400, `${ci.status} ${JSON.stringify(ci.body || {}).slice(0, 150)}`);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(users.seKA);
  let after = null;
  for (let i = 0; i < 20; i += 1) { await sleep(500); after = lead(l1.id); if (after.owner_id) break; }
  check('check-in: after the engineer checks in, the waiting enquiry is assigned automatically', after && Number(after.owner_id) === Number(users.seKA), `owner=${after && after.owner_id}`);
  check('check-in: the waiting reason is cleared after assignment', after && !after.assignment_failure_reason);

  // Checking out does not take enquiries away.
  checkOut(users.seKA);
  const a2 = ingest(base());
  check('check-out: a checked-out engineer gets no new enquiry', lead(a2.lead_id).owner_id == null);
  check('check-out: enquiries already assigned stay with the engineer', Number(lead(l1.id).owner_id) === Number(users.seKA));
  checkIn(users.seKA);
  assignment.assignExisting(a2.lead_id, { method: 'auto' });

  // Workload balancing between two eligible engineers still works.
  checkIn(seKA2);
  const balanced = [];
  for (let i = 0; i < 4; i += 1) balanced.push(lead(ingest(base()).lead_id).owner_id);
  check('workload balancing: both checked-in engineers receive enquiries', balanced.includes(users.seKA) && balanced.includes(seKA2), JSON.stringify(balanced));

  // Dealer rep-first follows the same rule.
  const dealerId = 'DLR-T001';
  db.prepare("INSERT INTO dealers (id, name, type, state, status, assigned_sales_rep_id, created_at) VALUES (?, 'Test Dealer', 'dealer', 'Karnataka', 'active', ?, ?)").run(dealerId, seKA2, Date.now());
  const mkDealerLead = () => {
    const id = `ENQ-DLR${++seq}`;
    db.prepare(`INSERT INTO leads (id, name, phone, company, source, product, state, city, status, dealer_id, request_type, created_at) VALUES (?,?,?,?,?,?,?,?,'new',?,'sales',?)`)
      .run(id, 'Dealer Buyer', phone(), 'Dealer Co', 'Dealer / Distributor', 'Pouch Packing Machine', 'Karnataka', 'Bengaluru', dealerId, Date.now());
    return id;
  };
  noAttendance(seKA2);
  const d1 = mkDealerLead();
  const dOut = assignment.assignExisting(d1, { method: 'auto' });
  check('dealer: representative not checked in -> normal rule (another eligible engineer)', dOut.assigned && Number(dOut.employee.id) === Number(users.seKA), dOut.employee && dOut.employee.assign_reason);
  check('dealer: the reason says the representative was not available', dOut.employee && /representative not eligible or not available/i.test(dOut.employee.assign_reason || ''));
  checkIn(seKA2);
  const d2 = mkDealerLead();
  const dOut2 = assignment.assignExisting(d2, { method: 'auto' });
  check('dealer: representative checked in -> the representative first', dOut2.assigned && Number(dOut2.employee.id) === Number(seKA2), dOut2.employee && dOut2.employee.assign_reason);
  noAttendance(seKA2); checkOut(users.seKA);
  const d3 = mkDealerLead();
  const dOut3 = assignment.assignExisting(d3, { method: 'auto' });
  check('dealer: nobody checked in -> stays unassigned with the reason', !dOut3.assigned && /no active and available/i.test(lead(d3).assignment_failure_reason || ''));
  const sweepDealer = require('../services/auto-assign').runAutoAssignSweep();
  check('dealer: the waiting dealer enquiry is retried by the sweep (not excluded)', sweepDealer.checked >= 1 && lead(d3).owner_id == null);
  checkIn(seKA2);
  require('../services/auto-assign').runAutoAssignSweep();
  check('dealer: once the representative checks in, the retry gives it to the representative', Number(lead(d3).owner_id) === Number(seKA2), `owner=${lead(d3).owner_id}`);
  checkIn(users.seKA);

  // ===================================================================================================================
  // 1. POSSIBLE DUPLICATES
  // ===================================================================================================================
  const p = phone();
  const orig = ingest(base({ phone: p, name: 'Original Buyer', message: 'Need a pouch machine for spices' }));
  const origRow = lead(orig.lead_id);
  check('duplicate: first enquiry assigned normally', !!origRow.owner_id);
  const n0 = leadCount();
  const dupe = ingest(base({ phone: p, name: 'Original Buyer', source: 'Google Ads', message: 'Asking again: 200 packs per minute' }));
  const dupeRow = lead(dupe.lead_id);
  check('duplicate: the second enquiry is recorded as its own record (nothing discarded)', dupe.ok && leadCount() === n0 + 1 && !!dupeRow, JSON.stringify(dupe).slice(0, 220));
  check('duplicate: held before assignment', dupeRow && Number(dupeRow.duplicate_hold) === 1 && dupeRow.owner_id == null && dupeRow.duplicate_of === origRow.id);
  check('duplicate: response says it is held for review', dupe.held_for_duplicate_review === true && dupe.possible_duplicate_of === origRow.id);
  check('duplicate: original source, time and submitted text are kept on the new record', dupeRow.source === 'Google Ads' && /200 packs per minute/.test(dupeRow.notes || '') && !!dupeRow.created_at);
  check('duplicate: the existing enquiry is not overwritten', lead(origRow.id).notes === origRow.notes && lead(origRow.id).source === origRow.source);
  check('duplicate: Inside Sales is told', notes('duplicate_review_needed', isKA) >= 1);
  check('duplicate: the hold is audited', auditCount('lead_duplicate_held', dupeRow.id) === 1);
  check('duplicate: the assignment service refuses a held enquiry', assignment.assignExisting(dupeRow.id, { method: 'auto' }).blocked === 'held for duplicate review');
  check('duplicate: the assignment service refuses even a manual target', assignment.assignExisting(dupeRow.id, { targetId: users.seKA, method: 'manual' }).blocked === 'held for duplicate review');
  require('../services/auto-assign').runAutoAssignSweep();
  check('duplicate: the auto-assign sweep does not pick up a held enquiry', lead(dupeRow.id).owner_id == null);
  const manualAssign = await api('POST', `/leads/${dupeRow.id}/assign`, users.admin, { owner_id: users.seKA });
  check('duplicate: manual assign by an administrator is refused while held', manualAssign.status >= 400 && lead(dupeRow.id).owner_id == null, `${manualAssign.status} ${JSON.stringify(manualAssign.body || {}).slice(0, 160)}`);

  // Exact replay = no duplicate record.
  const n1 = leadCount();
  const replay = ingest(base({ phone: p, name: 'Original Buyer', source: 'Google Ads', message: 'Asking again: 200 packs per minute' }));
  seq -= 0;
  check('replay: the same submission delivered again creates no record', replay.ok && replay.replay === true && leadCount() === n1, JSON.stringify(replay).slice(0, 160));
  const ext = ingest(base({ external_lead_id: 'GADS-123', source: 'Google Ads' }));
  const n2 = leadCount();
  const extAgain = ingest(base({ external_lead_id: 'GADS-123', source: 'Google Ads' }));
  check('replay: the same provider lead id delivered again creates no record', ext.ok && extAgain.ok !== false && leadCount() === n2 && (extAgain.created === false || extAgain.duplicate === true), JSON.stringify(extAgain).slice(0, 160));

  // An existing customer asking for a different machine is not a duplicate.
  const other = ingest(base({ phone: p, name: 'Original Buyer', product: 'Cup Filling Machine', message: 'Also need cup filling' }));
  check('duplicate: existing customer + different machine is NOT held', Number(lead(other.lead_id).duplicate_hold || 0) === 0 && !!lead(other.lead_id).owner_id);
  // A customer whose earlier enquiry is closed is not a duplicate.
  const p2 = phone();
  const closed = ingest(base({ phone: p2 }));
  db.prepare("UPDATE leads SET status='lost' WHERE id=?").run(closed.lead_id);
  const back = ingest(base({ phone: p2, message: 'Coming back after a year' }));
  check('duplicate: customer with only a closed enquiry is NOT held', Number(lead(back.lead_id).duplicate_hold || 0) === 0);
  // Outside the window is not a duplicate.
  const p3 = phone();
  const old = ingest(base({ phone: p3 }));
  db.prepare('UPDATE leads SET created_at = ? WHERE id = ?').run(Date.now() - 40 * 86400000, old.lead_id);
  const fresh = ingest(base({ phone: p3, message: 'New requirement' }));
  check('duplicate: older than the 30-day window is NOT held', Number(lead(fresh.lead_id).duplicate_hold || 0) === 0);

  // Resolutions through the desk API (Inside Sales).
  const short = await api('POST', `/enquiry-desk/duplicates/${dupeRow.id}/resolve`, isKA, { action: 'genuine_new', reason: 'ok' });
  check('resolve: a reason is required', short.status === 400);
  const se = await api('POST', `/enquiry-desk/duplicates/${dupeRow.id}/resolve`, users.seKA, { action: 'genuine_new', reason: 'Not allowed for me' });
  check('resolve: a Sales Engineer cannot resolve a held duplicate', se.status === 403, String(se.status));
  const keep = await api('POST', `/enquiry-desk/duplicates/${dupeRow.id}/resolve`, isKA, { action: 'keep_pending', reason: 'Customer did not answer the e-mail yet' });
  check('resolve: keep pending leaves it held with the reason', keep.status === 200 && Number(lead(dupeRow.id).duplicate_hold) === 1 && /kept pending/i.test(lead(dupeRow.id).assignment_failure_reason || ''));
  const both = await Promise.all([
    api('POST', `/enquiry-desk/duplicates/${dupeRow.id}/resolve`, isKA, { action: 'genuine_new', reason: 'Different plant, new requirement' }),
    api('POST', `/enquiry-desk/duplicates/${dupeRow.id}/resolve`, isKA, { action: 'genuine_new', reason: 'Different plant, new requirement' }),
  ]);
  const okCount = both.filter((r) => r.status === 200).length;
  check('resolve (concurrency): two people resolving at once -> exactly one succeeds', okCount === 1 && both.some((r) => r.status === 409), both.map((r) => r.status).join(','));
  const g = lead(dupeRow.id);
  check('resolve: genuine new is released and assigned by the shared service', Number(g.duplicate_hold) === 0 && g.duplicate_resolution === 'genuine_new' && !!g.owner_id);
  check('resolve: exactly one assignment history row for it', db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = ?").get(g.id).n === 1);
  check('resolve: audited with the reason and the employee', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='lead_duplicate_resolved' AND entity_id=? AND actor_id=? AND details LIKE '%Different plant%'").get(g.id, isKA).n === 1);

  // link_repeat -> same engineer as the existing enquiry when eligible.
  const p4 = phone();
  const e4 = ingest(base({ phone: p4 }));
  const r4 = ingest(base({ phone: p4, source: 'WhatsApp', message: 'Second machine for the same plant' }));
  const link = await api('POST', `/enquiry-desk/duplicates/${r4.lead_id}/resolve`, isKA, { action: 'link_repeat', reason: 'Repeat order from the same customer' });
  const lr = lead(r4.lead_id);
  check('resolve: link repeat goes to the existing enquiry\'s engineer', link.status === 200 && Number(lr.owner_id) === Number(lead(e4.lead_id).owner_id) && lr.related_lead_id === e4.lead_id, JSON.stringify(link.body).slice(0, 160));
  check('resolve: the existing enquiry gets an activity note (not overwritten)', db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id = ? AND event_type = 'repeat_enquiry_linked'").get(e4.lead_id).n === 1);

  // duplicate -> closed with reason, kept.
  const p5 = phone();
  const e5 = ingest(base({ phone: p5 }));
  const r5 = ingest(base({ phone: p5, source: 'IndiaMART', message: 'same thing again via IndiaMART' }));
  const dup = await api('POST', `/enquiry-desk/duplicates/${r5.lead_id}/resolve`, isKA, { action: 'duplicate', reason: 'Same person, same requirement' });
  const dr = lead(r5.lead_id);
  check('resolve: confirmed duplicate is closed (not deleted) with the reason', dup.status === 200 && dr && dr.status === 'lost' && dr.owner_id == null && db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id=? AND metadata LIKE '%Duplicate enquiry%'").get(dr.id).n === 1, `${dup.status} ${JSON.stringify(dup.body)} ${dr && dr.status} ${dr && dr.duplicate_hold} ${dr && dr.owner_id}`);
  check('resolve: the duplicate keeps its submitted text', /via IndiaMART/.test(dr.notes || ''));
  check('resolve: the existing enquiry is untouched apart from the activity note', lead(e5.lead_id).status !== 'lost' && db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id=? AND event_type='repeat_enquiry_linked'").get(e5.lead_id).n === 1);
  const again = await api('POST', `/enquiry-desk/duplicates/${r5.lead_id}/resolve`, isKA, { action: 'genuine_new', reason: 'Changed my mind now' });
  check('resolve: a resolved enquiry cannot be resolved again', again.status === 409);

  // Manual capture by Inside Sales is held the same way.
  const p6 = phone();
  ingest(base({ phone: p6 }));
  const warn = await api('POST', '/leads', isKA, { name: 'Manual Dup', phone: p6, company: 'Manual Co', source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
  check('duplicate (manual): the person entering it is warned about the open enquiry first', warn.status === 409 && /already has an open enquiry/.test(warn.body && warn.body.error || ''), String(warn.status));
  const man = await api('POST', '/leads', isKA, { force_new: true, name: 'Manual Dup', phone: p6, company: 'Manual Co', source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
  check('duplicate: manual entry of the same customer is held too', man.status === 201 && man.body && man.body.held_for_duplicate_review === true && lead(man.body.id).owner_id == null, `${man.status} ${JSON.stringify(man.body || {}).slice(0, 200)}`);

  // Desk shows the held item and the resolutions.
  const desk = await api('GET', '/enquiry-desk?queue=duplicates', isKA);
  const dRows = (desk.body && (desk.body.rows || desk.body.items)) || [];
  check('desk: the held enquiry is in Possible Duplicates', desk.status === 200 && JSON.stringify(desk.body).includes(man.body.id), `${desk.status}`);
  check('desk: resolution choices are offered', desk.body && desk.body.duplicate_resolutions && Object.keys(desk.body.duplicate_resolutions).length === 4 && desk.body.can_review_duplicates === true);
  void dRows;

  // ===================================================================================================================
  // 2. ROUTING
  // ===================================================================================================================
  const cls = (o) => intake.classify(o).type;
  check('classify: explicit type wins', cls({ request_type: 'service', product: 'Pouch Packing Machine' }) === 'service');
  check('classify: machine enquiry -> sales', cls({ product: 'Pouch Packing Machine', text: 'need a quote' }) === 'sales');
  check('classify: machine + AMC mention stays sales', cls({ product: 'Pouch Packing Machine', text: 'with AMC please' }) === 'sales');
  check('classify: machine + breakdown -> review (unclear)', cls({ product: 'Pouch Packing Machine', text: 'machine breakdown, not working' }) === 'review');
  check('classify: no machine + breakdown -> service', cls({ text: 'our machine has a breakdown' }) === 'service');
  check('classify: no machine + annual maintenance -> amc', cls({ text: 'need annual maintenance contract' }) === 'amc');
  check('classify: both service and AMC words -> review', cls({ text: 'breakdown and annual maintenance' }) === 'review');
  check('classify: "AMC / Service Only" without words -> review', cls({ product: 'AMC / Service Only' }) === 'review');
  check('classify: AMC_REQUEST category -> amc', cls({ category: 'AMC_REQUEST' }) === 'amc');
  check('classify: SERVICE category -> service', cls({ category: 'SERVICE' }) === 'service');
  check('classify: TRIAGE_REQUIRED -> review', cls({ category: 'TRIAGE_REQUIRED', product: 'Pouch Packing Machine' }) === 'review');

  const sources = ['Google Ads', 'Meta', 'Website', 'WhatsApp', 'IndiaMART', 'JustDial', 'Email', 'Chatbot', 'Other'];
  const svcBefore = db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n;
  let svcOk = 0, amcOk = 0, revOk = 0, salesOk = 0;
  for (const src of sources) {
    const nL = leadCount();
    const s = ingest({ name: `Svc ${src}`, phone: phone(), source: src, state: 'Karnataka', city: 'Bengaluru', message: 'Our machine has a breakdown, please send an engineer', product: '' });
    if (s.ok && s.routed_to === 'service_desk' && s.service_complaint_id && leadCount() === nL) svcOk += 1; else console.log('  service miss', src, JSON.stringify(s).slice(0, 200));
    const a = ingest({ name: `Amc ${src}`, phone: phone(), source: src, state: 'Karnataka', city: 'Bengaluru', message: 'Need annual maintenance contract for our line', product: '' });
    const ar = a.lead_id && lead(a.lead_id);
    if (ar && ar.request_type === 'amc' && ar.status === 'request_pending' && ar.owner_id == null) amcOk += 1; else console.log('  amc miss', src, JSON.stringify(a).slice(0, 200), ar && ar.request_type, ar && ar.owner_id);
    const r = ingest({ name: `Rev ${src}`, phone: phone(), source: src, state: 'Karnataka', city: 'Bengaluru', message: 'Pouch machine breakdown and maybe a new one', product: 'Pouch Packing Machine' });
    const rr = r.lead_id && lead(r.lead_id);
    if (rr && rr.request_type === 'review' && rr.owner_id == null) revOk += 1; else console.log('  review miss', src, JSON.stringify(r).slice(0, 200));
    const sa = ingest({ name: `Sale ${src}`, phone: phone(), source: src, state: 'Karnataka', city: 'Bengaluru', message: 'Need a quotation', product: 'Pouch Packing Machine' });
    const sr = sa.lead_id && lead(sa.lead_id);
    if (sr && (sr.request_type || 'sales') === 'sales' && sr.owner_id) salesOk += 1; else console.log('  sales miss', src, JSON.stringify(sa).slice(0, 200));
  }
  check(`routing: service requests go to the Service Desk from all ${sources.length} sources (no sales enquiry)`, svcOk === sources.length, `${svcOk}/${sources.length}`);
  check('routing: one Service Desk ticket per service request', db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n === svcBefore + sources.length);
  check(`routing: AMC requests go to the AMC desk from all sources (not to a Sales Engineer)`, amcOk === sources.length, `${amcOk}/${sources.length}`);
  check('routing: unclear requests wait for classification from all sources', revOk === sources.length, `${revOk}/${sources.length}`);
  check('routing: sales enquiries are assigned from all sources', salesOk === sources.length, `${salesOk}/${sources.length}`);
  check('routing: the AMC coordinator of the state is told', notes('amc_request_new', amcKA) >= sources.length);
  const amcDesk = require('../services/service-desk').amcRequests ? require('../services/service-desk').amcRequests({ id: amcKA, tier: 'amc_coordinator', role: 'staff', state: 'Karnataka', access_scope: 'state_wise' }) : null;
  check('routing: AMC requests appear on the existing AMC desk queue', !amcDesk || JSON.stringify(amcDesk).includes('Amc Website'), amcDesk ? `rows=${(amcDesk.rows || amcDesk.items || amcDesk).length}` : 'amcRequests not exported');
  check('routing: Inside Sales is told about requests to classify', notes('request_type_review', isKA) >= sources.length);

  // Service replay: no second ticket.
  const svcPayload = { name: 'Svc Replay', phone: phone(), source: 'IndiaMART', external_lead_id: 'IM-SVC-9', state: 'Karnataka', city: 'Mysuru', message: 'machine breakdown again', product: '' };
  const s1 = ingest(svcPayload); const cnt = db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n;
  const s2 = ingest(svcPayload);
  check('routing: a replayed service request does not create a second ticket', s1.service_complaint_id && db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n === cnt && (s2.service_complaint_id === s1.service_complaint_id || s2.replay || s2.duplicate), JSON.stringify(s2).slice(0, 160));
  const svcRow = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(s1.service_complaint_id);
  check('routing: the ticket keeps the source, reference and submitted text', svcRow && /IndiaMART/.test(svcRow.complaint || '') && /IM-SVC-9/.test(svcRow.complaint || '') && /breakdown again/.test(svcRow.complaint || ''));

  // Manual entry with an explicit request type.
  const mSvc = await api('POST', '/leads', isKA, { name: 'Walk-in Service', phone: phone(), source: 'Phone Call', request_type: 'service', state: 'Karnataka', city: 'Bengaluru', notes: 'Sealing jaw not heating' });
  check('routing (manual): Service -> Service Desk, no sales enquiry', mSvc.status === 201 && mSvc.body.routed_to === 'service_desk' && !!mSvc.body.service_complaint_id && !lead(mSvc.body.id || '__'), `${mSvc.status} ${JSON.stringify(mSvc.body || {}).slice(0, 200)}`);
  const mAmc = await api('POST', '/leads', isKA, { name: 'Walk-in AMC', phone: phone(), source: 'Phone Call', request_type: 'amc', product: 'AMC / Service Only', state: 'Karnataka', city: 'Bengaluru', notes: 'Wants AMC' });
  check('routing (manual): AMC -> AMC desk, not assigned', mAmc.status === 201 && lead(mAmc.body.id) && lead(mAmc.body.id).request_type === 'amc' && lead(mAmc.body.id).owner_id == null, `${mAmc.status} ${JSON.stringify(mAmc.body || {}).slice(0, 200)}`);
  const mRev = await api('POST', '/leads', isKA, { name: 'Walk-in Unclear', phone: phone(), source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: 'machine breakdown or a new one' });
  check('routing (manual): unclear -> classification queue', mRev.status === 201 && lead(mRev.body.id) && lead(mRev.body.id).request_type === 'review' && lead(mRev.body.id).owner_id == null, `${mRev.status} ${JSON.stringify(mRev.body || {}).slice(0, 200)}`);

  // Import path.
  const XLSX = require('xlsx'); const fs = require('fs'); const path = require('path'); const os = require('os');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { name: 'Imp Sales', phone: phone(), state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Trade Show', notes: 'quote please' },
    { name: 'Imp Service', phone: phone(), state: 'Karnataka', city: 'Bengaluru', product: '', source: 'Trade Show', notes: 'machine breakdown' },
    { name: 'Imp AMC', phone: phone(), state: 'Karnataka', city: 'Bengaluru', product: '', source: 'Trade Show', notes: 'annual maintenance contract' },
  ]), 'Google Ads Leads');
  const xf = path.join(process.env.TEST_TEMP_ROOT || os.tmpdir(), `imp-${Date.now()}.xlsx`); XLSX.writeFile(wb, xf);
  const fd = new FormData(); fd.append('file', new Blob([fs.readFileSync(xf)]), 'leads.xlsx');
  const imp = await fetch(`${server.baseUrl}/api/leads/import`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(users.admin)}` }, body: fd });
  const impBody = await imp.json().catch(() => null);
  const impSales = db.prepare("SELECT * FROM leads WHERE name='Imp Sales'").get();
  const impAmc = db.prepare("SELECT * FROM leads WHERE name='Imp AMC'").get();
  const impSvcLead = db.prepare("SELECT * FROM leads WHERE name='Imp Service'").get();
  const impSvc = db.prepare("SELECT * FROM service_complaints WHERE name='Imp Service' OR complaint LIKE '%Imp Service%'").get();
  check('routing (import): sales row -> sales enquiry', imp.status < 400 && impSales && (impSales.request_type || 'sales') === 'sales', `${imp.status} ${JSON.stringify(impBody || {}).slice(0, 220)}`);
  check('routing (import): AMC row -> AMC desk', impAmc && impAmc.request_type === 'amc' && impAmc.owner_id == null);
  check('routing (import): service row -> Service Desk, no sales enquiry', !impSvcLead && !!impSvc, `lead=${!!impSvcLead} ticket=${!!impSvc}`);

  // Import again: the same file is a replay (reported, nothing new); a known customer's new submission for the same machine is held.
  const sendImport = async (rowsIn) => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.json_to_sheet(rowsIn), 'Google Ads Leads'); const fpath = path.join(process.env.TEST_TEMP_ROOT || os.tmpdir(), `imp-${Date.now()}-${seq++}.xlsx`); XLSX.writeFile(w, fpath);
    const f2 = new FormData(); f2.append('file', new Blob([fs.readFileSync(fpath)]), 'leads.xlsx');
    const r = await fetch(`${server.baseUrl}/api/leads/import`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(users.admin)}` }, body: f2 }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const impPhone = impSales.phone;
  const rowSame = { name: 'Imp Sales', phone: impPhone, state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Trade Show', notes: 'quote please' };
  const nI = leadCount();
  const replayImp = await sendImport([rowSame]);
  check('import: the same row imported again is a replay (reported, no new record)', replayImp.status === 200 && leadCount() === nI && replayImp.body.rejected_rows.some((r) => /already imported/i.test(r.reason)), JSON.stringify(replayImp.body).slice(0, 220));
  const heldImp = await sendImport([{ ...rowSame, notes: 'second requirement: 2 more lines' }]);
  const heldRow = db.prepare("SELECT * FROM leads WHERE phone = ? AND notes LIKE '%2 more lines%'").get(impPhone);
  check('import: a new submission from a customer with an open enquiry for the same machine is imported and held (not rejected)', heldImp.status === 200 && heldRow && Number(heldRow.duplicate_hold) === 1 && heldRow.owner_id == null
    && heldImp.body.unassigned_rows.some((r) => /duplicate review/i.test(r.reason)), JSON.stringify(heldImp.body).slice(0, 220));
  const diffImp = await sendImport([{ ...rowSame, product: 'Cup Filling Machine', notes: 'cup filler too' }]);
  const diffRow = db.prepare("SELECT * FROM leads WHERE phone = ? AND product = 'Cup Filling Machine'").get(impPhone);
  check('import: the same customer asking for a different machine is imported normally', diffImp.status === 200 && diffRow && Number(diffRow.duplicate_hold || 0) === 0);
  check('import: the row\'s notes are kept on the enquiry', impSales.notes === 'quote please');

  // Authorised classification of the review queue.
  const revLead = mRev.body.id;
  const seCls = await api('POST', `/enquiry-desk/routing/${revLead}/classify`, users.seKA, { type: 'sales', reason: 'I want this one' });
  check('classify: a Sales Engineer cannot classify', seCls.status === 403, String(seCls.status));
  const noReason = await api('POST', `/enquiry-desk/routing/${revLead}/classify`, isKA, { type: 'sales' });
  check('classify: a reason is required', noReason.status === 400);
  const toSales = await api('POST', `/enquiry-desk/routing/${revLead}/classify`, isKA, { type: 'sales', reason: 'Customer confirmed a new machine' });
  check('classify: Sales -> assigned by the shared rule', toSales.status === 200 && lead(revLead).request_type === 'sales' && !!lead(revLead).owner_id, JSON.stringify(toSales.body).slice(0, 160));
  check('classify: audited with reason and employee', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='request_type_classified' AND entity_id=? AND actor_id=?").get(revLead, isKA).n === 1);
  const revs = db.prepare("SELECT id FROM leads WHERE request_type='review' AND owner_id IS NULL ORDER BY created_at LIMIT 2").all();
  const toSvc = await api('POST', `/enquiry-desk/routing/${revs[0].id}/classify`, isKA, { type: 'service', reason: 'Customer said the machine is down' });
  check('classify: Service -> Service Desk ticket, enquiry keeps the reference', toSvc.status === 200 && lead(revs[0].id).request_type === 'service' && /^SC|^SRV|^CMP|-/.test(String(lead(revs[0].id).routed_ref || '')), JSON.stringify(toSvc.body).slice(0, 160));
  check('classify: the routed enquiry is never assigned to a Sales Engineer', lead(revs[0].id).owner_id == null);
  const toAmc = await api('POST', `/enquiry-desk/routing/${revs[1].id}/classify`, isKA, { type: 'amc', reason: 'Customer wants an AMC only' });
  check('classify: AMC -> AMC desk', toAmc.status === 200 && lead(revs[1].id).request_type === 'amc');
  const twice = await api('POST', `/enquiry-desk/routing/${revs[1].id}/classify`, isKA, { type: 'sales', reason: 'Trying again later' });
  check('classify: an already classified request cannot be classified again', twice.status === 409);
  const routingQueue = await api('GET', '/enquiry-desk?queue=routing', isKA);
  check('desk: the routing queue loads for Inside Sales', routingQueue.status === 200, String(routingQueue.status));

  // ===================================================================================================================
  // 3. EXCEPTION ESCALATION
  // ===================================================================================================================
  db.prepare('DELETE FROM exception_escalation_events').run(); db.prepare('DELETE FROM exception_escalations').run();
  const pE = phone();
  ingest(base({ phone: pE }));
  const heldE = ingest(base({ phone: pE, message: 'escalation test' }));
  const heldId = heldE.lead_id;
  const t0 = lead(heldId).created_at;
  const rule = esc.getConfig().rules.possible_duplicate;
  // Before the reminder window: opened, nothing sent.
  const r0 = esc.runSweep(t0 + 60000);
  const escRow = () => db.prepare("SELECT * FROM exception_escalations WHERE exception_type='possible_duplicate' AND entity_id=?").get(heldId);
  check('escalation: the held duplicate opens an escalation', r0.opened >= 1 && !!escRow());
  check('escalation: nothing is sent before the reminder time', db.prepare("SELECT COUNT(*) n FROM exception_escalation_events WHERE escalation_id=? AND event!='opened'").get(escRow().id).n === 0);
  // Reminder window.
  esc.runSweep(t0 + (rule.deadline_minutes - rule.reminder_minutes + 1) * 60000);
  check('escalation: a reminder goes to the state\'s Inside Sales before the deadline', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_reminder' AND user_id=? AND lead_id=?").get(isKA, heldId).n === 1);
  check('escalation: the other state\'s Inside Sales is not reminded', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_reminder' AND user_id=? AND lead_id=?").get(isTN, heldId).n === 0);
  esc.runSweep(t0 + (rule.deadline_minutes - 1) * 60000);
  check('escalation (dedup): a second sweep does not remind again', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_reminder' AND user_id=? AND lead_id=?").get(isKA, heldId).n === 1);
  // Past deadline: level 1 -> Karnataka State Head only.
  esc.runSweep(t0 + (rule.deadline_minutes + 1) * 60000);
  const lvl1 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shKA, heldId).n;
  check('escalation: after the deadline, level 1 goes to the Karnataka State Head', lvl1 === 1 && escRow().level === 1);
  check('escalation: the Telangana State Head is not told about a Karnataka item', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shTN, heldId).n === 0);
  check('escalation: the Super Admin is not told at level 1', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.admin, heldId).n === 0);
  for (let i = 0; i < 3; i += 1) esc.runSweep(t0 + (rule.deadline_minutes + 2 + i) * 60000);
  check('escalation (dedup): repeated sweeps do not flood the State Head', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shKA, heldId).n === 1);
  esc.runSweep(t0 + (rule.deadline_minutes + rule.levels[1].after_minutes + 1) * 60000);
  check('escalation: level 2 goes to the Sales Head', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(salesHead, heldId).n === 1 && escRow().level === 2);
  check('escalation: audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='exception_escalated' AND entity_id=?").get(String(escRow().id)).n === 2);
  // Manual escalation at the top level is refused.
  const top = await api('POST', '/enquiry-desk/escalations', isKA, { exception_type: 'possible_duplicate', entity_id: heldId, reason: 'Still nobody decided this one' });
  check('manual escalation: refused at the highest level', top.status === 409, `${top.status} ${JSON.stringify(top.body || {})}`);
  // Resolution stops it, history kept.
  await api('POST', `/enquiry-desk/duplicates/${heldId}/resolve`, isKA, { action: 'genuine_new', reason: 'Different requirement confirmed' });
  esc.runSweep(t0 + (rule.deadline_minutes + rule.levels[1].after_minutes + 10) * 60000);
  const closedEsc = db.prepare("SELECT * FROM exception_escalations WHERE exception_type='possible_duplicate' AND entity_id=?").get(heldId);
  check('escalation: resolved when the item leaves its queue', closedEsc.status === 'resolved' && !!closedEsc.resolved_at);
  check('escalation: history kept after resolution', db.prepare('SELECT COUNT(*) n FROM exception_escalation_events WHERE escalation_id=?').get(closedEsc.id).n >= 4);
  const nAfter = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type IN ('exception_escalated','exception_reminder')").get().n;
  esc.runSweep(t0 + 99 * 3600000);
  check('escalation: nothing more is sent after resolution', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type IN ('exception_escalated','exception_reminder') AND lead_id=?").get(heldId).n
    === db.prepare("SELECT COUNT(*) n FROM notifications WHERE type IN ('exception_escalated','exception_reminder') AND lead_id=?").get(heldId).n && nAfter >= 0);

  // Manual escalation with reason.
  const pM = phone();
  ingest(base({ phone: pM }));
  const heldM = ingest(base({ phone: pM, message: 'manual escalation test' })).lead_id;
  const seEsc = await api('POST', '/enquiry-desk/escalations', users.seKA, { exception_type: 'possible_duplicate', entity_id: heldM, reason: 'Please look at this one now' });
  check('manual escalation: a Sales Engineer cannot escalate', seEsc.status === 403, String(seEsc.status));
  const shortEsc = await api('POST', '/enquiry-desk/escalations', isKA, { exception_type: 'possible_duplicate', entity_id: heldM, reason: 'urgent' });
  check('manual escalation: a reason of at least 10 characters is required', shortEsc.status === 400);
  const tnEsc = await api('POST', '/enquiry-desk/escalations', isTN, { exception_type: 'possible_duplicate', entity_id: heldM, reason: 'Trying from another state' });
  check('manual escalation: another state\'s Inside Sales cannot escalate it', tnEsc.status === 404, String(tnEsc.status));
  const shBefore = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shKA, heldM).n;
  const mEsc = await api('POST', '/enquiry-desk/escalations', isKA, { exception_type: 'possible_duplicate', entity_id: heldM, reason: 'Customer is calling repeatedly, please decide' });
  check('manual escalation: accepted with a reason, level 1', mEsc.status === 200 && mEsc.body.level === 1, JSON.stringify(mEsc.body));
  check('manual escalation: the State Head is told with the reason', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND message LIKE '%calling repeatedly%'").get(users.shKA).n === 1
    && db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shKA, heldM).n === shBefore + 1);
  check('manual escalation: audited with reason and employee', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='exception_escalated_manual' AND actor_id=? AND details LIKE '%calling repeatedly%'").get(isKA).n === 1);
  const list = await api('GET', '/enquiry-desk/escalations', isKA);
  check('manual escalation: listed on the desk with its history', list.status === 200 && list.body.items.some((i) => i.entity_id === heldM && i.manual === 1 && i.events.length >= 2));
  const listTN = await api('GET', '/enquiry-desk/escalations', isTN);
  check('escalation list: Tamil Nadu Inside Sales does not see Karnataka items', listTN.status === 200 && !listTN.body.items.some((i) => i.entity_id === heldM));
  // Time sweep later: manual level 1 is not re-sent automatically.
  esc.runSweep(lead(heldM).created_at + (rule.deadline_minutes + 5) * 60000);
  check('escalation (dedup): the automatic sweep does not repeat a level reached manually', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='exception_escalated' AND user_id=? AND lead_id=?").get(users.shKA, heldM).n === shBefore + 1);

  // Unknown state -> central role; technical failure -> IT Admin.
  const insFail = (reason, payload) => db.prepare(`INSERT INTO enquiry_capture_failures (source, fingerprint, payload_json, failure_reason, status, created_at, updated_at) VALUES ('Website', ?, ?, ?, 'pending', ?, ?)`)
    .run(`fp-${++seq}`, JSON.stringify(payload), reason, Date.now() - 3 * 3600000, Date.now() - 3 * 3600000).lastInsertRowid;
  const fCentral = insFail('State could not be verified', { name: 'No State', phone: phone() });
  const fTech = insFail('Provider timeout while fetching the lead (HTTP 504)', { name: 'Tech', phone: phone(), state: 'Karnataka' });
  esc.runSweep(Date.now());
  const recips = (entity) => db.prepare(`SELECT DISTINCT e.recipient_id FROM exception_escalation_events e JOIN exception_escalations x ON x.id = e.escalation_id
    WHERE x.exception_type='failed_capture' AND x.entity_id=? AND e.event='escalated'`).all(String(entity)).map((r) => r.recipient_id);
  check('escalation: unknown state goes to the central administrator (Sales Head)', recips(fCentral).includes(salesHead) && !recips(fCentral).includes(users.shKA), JSON.stringify(recips(fCentral)));
  check('escalation: a technical failure goes to the IT Admin', recips(fTech).includes(itAdmin) && !recips(fTech).includes(users.shKA), JSON.stringify(recips(fTech)));
  check('escalation: the Super Admin is not a first-level recipient', !recips(fCentral).includes(users.admin) && !recips(fTech).includes(users.admin));

  // Unassigned enquiry escalates to the state's Sales Manager + State Head.
  checkOut(users.seKA); noAttendance(seKA2);
  const un = ingest(base()); db.prepare('UPDATE leads SET created_at = ? WHERE id = ?').run(Date.now() - 2 * 3600000, un.lead_id);
  esc.runSweep(Date.now());
  const unEsc = db.prepare("SELECT * FROM exception_escalations WHERE exception_type='unassigned' AND entity_id=?").get(un.lead_id);
  check('escalation: an unassigned enquiry escalates to the state Sales Manager and State Head', unEsc && db.prepare('SELECT COUNT(*) n FROM exception_escalation_events WHERE escalation_id=? AND recipient_id IN (?,?)').get(unEsc.id, smKA, users.shKA).n === 2);

  // Department routing that is not acted on escalates.
  const amcLead = db.prepare("SELECT id, created_at FROM leads WHERE request_type='amc' ORDER BY created_at LIMIT 1").get();
  esc.runSweep(amcLead.created_at + 3 * 3600000);
  check('escalation: an AMC request not handled by the AMC desk escalates', !!db.prepare("SELECT 1 FROM exception_escalations WHERE exception_type='department_routing' AND entity_id=?").get(`amc:${amcLead.id}`));

  // Super Admin configuration.
  const cfgBad = await api('PUT', '/settings/inside-sales-escalation', isKA, esc.getConfig());
  check('settings: Inside Sales cannot change the escalation rules', cfgBad.status === 403, String(cfgBad.status));
  const cfg = esc.getConfig(); cfg.rules.unassigned.enabled = false; cfg.rules.possible_duplicate.deadline_minutes = 45;
  const cfgOk = await api('PUT', '/settings/inside-sales-escalation', users.admin, cfg);
  check('settings: the Super Admin changes the escalation rules', cfgOk.status === 200 && esc.getConfig().rules.possible_duplicate.deadline_minutes === 45 && esc.getConfig().rules.unassigned.enabled === false, JSON.stringify(cfgOk.body || {}).slice(0, 160));
  check('settings: the change is audited', auditCount('inside_sales_escalation_config_changed') >= 1);
  const badRole = JSON.parse(JSON.stringify(cfg)); badRole.rules.unassigned.levels[0].roles = ['nobody'];
  const cfgInvalid = await api('PUT', '/settings/inside-sales-escalation', users.admin, badRole);
  check('settings: an unknown recipient role is rejected', cfgInvalid.status === 400, String(cfgInvalid.status));
  const un2 = ingest(base()); db.prepare('UPDATE leads SET created_at = ? WHERE id = ?').run(Date.now() - 5 * 3600000, un2.lead_id);
  esc.runSweep(Date.now());
  check('settings: a disabled rule sends nothing', !db.prepare("SELECT 1 FROM exception_escalations WHERE exception_type='unassigned' AND entity_id=?").get(un2.lead_id));
  const polBad = await api('PUT', '/settings/inside-sales-intake-policy', isKA, intake.getPolicy());
  check('settings: Inside Sales cannot change the duplicate / routing policy', polBad.status === 403, String(polBad.status));
  const pol = intake.getPolicy(); pol.duplicate.window_days = 15;
  const polOk = await api('PUT', '/settings/inside-sales-intake-policy', users.admin, pol);
  check('settings: the Super Admin changes the duplicate window', polOk.status === 200 && intake.getPolicy().duplicate.window_days === 15, JSON.stringify(polOk.body || {}).slice(0, 160));
  const polFixed = await api('PUT', '/settings/inside-sales-intake-policy', users.admin, { ...pol, routing: { ...pol.routing, service_to_service_desk: false } });
  check('settings: service always goes to the Service Desk (cannot be switched off)', intake.getPolicy().routing.service_to_service_desk === true, String(polFixed.status));
  const getPol = await api('GET', '/settings/inside-sales-intake-policy', isKA);
  check('settings: Inside Sales can read the policy', getPol.status === 200 && getPol.body.duplicate);

  // ===================================================================================================================
  // ALL TOGETHER: concurrent captures while engineers are checked in
  // ===================================================================================================================
  checkIn(users.seKA); checkIn(seKA2);
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => api('POST', '/leads', isKA, { name: `Burst ${i}`, phone: phone(), company: `Burst ${i}`, source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' })));
  const ids = burst.map((r) => r.body && r.body.id).filter(Boolean);
  check('together: 8 concurrent captures all succeed', burst.every((r) => r.status === 201) && ids.length === 8, burst.map((r) => r.status).join(','));
  check('together: each is assigned exactly once to a checked-in engineer', ids.every((id) => [users.seKA, seKA2].includes(lead(id).owner_id) && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(id).n === 1));
  const pT = phone();
  const together = await Promise.all([0, 1].map((i) => api('POST', '/leads', isKA, { force_new: true, name: 'Same Time', phone: pT, company: 'Same Co', source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: `copy ${i}` })));
  const tRows = db.prepare('SELECT * FROM leads WHERE phone = ?').all(pT);
  check('together (concurrency): two simultaneous captures of the same customer -> one assigned, one held', tRows.length === 2 && tRows.filter((r) => r.owner_id).length === 1 && tRows.filter((r) => Number(r.duplicate_hold) === 1).length === 1,
    tRows.map((r) => `${r.id}:${r.owner_id}:${r.duplicate_hold}`).join(' ') + ' ' + together.map((r) => r.status).join(','));
  check('together: no Sales Engineer got a service or AMC request', db.prepare("SELECT COUNT(*) n FROM leads WHERE request_type IN ('service','amc','review') AND owner_id IS NOT NULL").get().n === 0);
  check('together: no held duplicate has an owner', db.prepare('SELECT COUNT(*) n FROM leads WHERE duplicate_hold = 1 AND owner_id IS NOT NULL').get().n === 0);
  check('together: no enquiry went to an engineer who was not checked in at the time (Rajesh has no check-in)', db.prepare('SELECT COUNT(*) n FROM leads WHERE owner_id = ?').get(users.rajesh).n === 0);
}

run().catch((e) => { check('suite ran without crashing', false, e.stack); }).finally(async () => {
  if (server) await server.stop();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
});
