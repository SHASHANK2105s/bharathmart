'use strict';

// 13 Dec 2026 - owner brief "Startup-friendly Inside Sales automation, validation and assignment".
// Verifies the 55 mandatory scenarios against the real routes and services on an ISOLATED, disposable database
// (test/_bootstrap.js). Fictional people and customers only; no real e-mail / SMS / WhatsApp is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-automation', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 300)}` : ''}`); }
const istDate = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) { /* no body */ } return { status: res.status, body: data };
}
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const history = (id) => db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY id').all(id);
function addUser(name, email, tier, state, extra = {}) {
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,languages,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?,?)`).run(name, email, 'x', extra.role || 'staff', tier, extra.scope || (state ? 'state_wise' : 'all_india'), state, state, extra.languages || 'English', Date.now()).lastInsertRowid);
}
function checkIn(uid) {
  const now = Date.now();
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, istDate(), now, now);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(uid);
}
// Coverage rows written directly (the Super Admin editor validates the same shape).
function setCoverage(uid, state, cities, products, general) {
  require('../services/sales-engineer-coverage').ensureSchema();
  db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(uid);
  db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(uid);
  const add = db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
  if (cities === 'ALL') add.run(uid, state, null, 1, Date.now()); else cities.forEach((c) => add.run(uid, state, c, 0, Date.now()));
  products.forEach((p) => db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)').run(uid, p, Date.now()));
  db.prepare('UPDATE users SET accepts_general_enquiries=? WHERE id=?').run(general ? 1 : 0, uid);
}
let fillerSeq = 0;
function giveWorkload(uid, n) {
  for (let i = 0; i < n; i += 1) {
    fillerSeq += 1;
    db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,status,owner_id,disposition,created_at,request_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,'sales')`)
      .run(`ENQ-W${String(fillerSeq).padStart(4, '0')}`, `Existing customer ${fillerSeq}`, `70000${String(fillerSeq).padStart(5, '0')}`, 'Website', 'Filling Machine', 'Karnataka', 'Bengaluru', 'contacted', uid, 'interested', Date.now() - 86400000);
  }
}
const openCount = (uid) => db.prepare("SELECT COUNT(*) n FROM leads WHERE owner_id=? AND status NOT IN ('won','lost')").get(uid).n;
const ingest = (p) => require('../routes/webhook').ingestLeadRecord(p);
let seq = 0;
const phone = () => `91${String(10000000 + (++seq)).padStart(8, '0')}`;
const web = (over = {}) => ({ name: `Demo Buyer ${seq + 1}`, phone: phone(), company: `Demo Foods ${seq}`, source: 'Website', state: 'Karnataka', message: `Enquiry ${seq}`, ...over });

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const policy = require('../services/assignment-policy'); policy.ensureSchema();
  const intake = require('../services/intake-workflow'); intake.ensureSchema();
  require('../services/inside-sales-corrections').ensureSchema();

  // ---- fictional people --------------------------------------------------------------------------------------------
  const SA = db.prepare("SELECT id FROM users WHERE tier='super_admin' LIMIT 1").get()?.id || addUser('Demo Super Admin', 'sa@technopac.test', 'super_admin', null, { role: 'admin' });
  const IS = addUser('Demo Inside Sales', 'is@technopac.test', 'inside_sales', null, { scope: 'all_india' });
  const SM = addUser('Demo Sales Manager KA', 'sm@technopac.test', 'sales_manager', 'Karnataka');
  const AMC = addUser('Demo AMC Coordinator KA', 'amc@technopac.test', 'amc_coordinator', 'Karnataka');
  if (!intake.integrationUserId()) addUser('Chatbot Integration', 'chatbot-integration@technopac.com', 'crm_admin', null);
  // Every existing engineer starts with no coverage, so only the fictional team below receives enquiries.
  db.prepare("SELECT id FROM users WHERE tier='sales_engineer'").all().forEach((u) => setCoverage(u.id, 'Karnataka', [], [], false));
  db.prepare("DELETE FROM sales_engineer_state_coverage").run();
  const A = addUser('Engineer A (Bengaluru)', 'se-a@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only', languages: 'English, Kannada' });
  const B = addUser('Engineer B (Mysuru)', 'se-b@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only', languages: 'English, Hindi' });
  const C = addUser('Engineer C (Hubballi)', 'se-c@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only', languages: 'English, Tamil' });
  const D = addUser('Engineer D (Bengaluru, Filling only)', 'se-d@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only' });
  setCoverage(A, 'Karnataka', ['Bengaluru'], ['*'], true);
  setCoverage(B, 'Karnataka', ['Mysuru'], ['*'], true);
  setCoverage(C, 'Karnataka', ['Hubballi'], ['*'], true);
  setCoverage(D, 'Karnataka', ['Bengaluru'], ['Filling Machine'], false);
  const TN = users.seTN; setCoverage(TN, 'Tamil Nadu', ['Chennai'], ['Filling Machine'], false); db.prepare("UPDATE users SET is_active=1, languages='English, Tamil' WHERE id=?").run(TN);
  const TG1 = addUser('Engineer TG1 (Hyderabad)', 'se-tg1@technopac.test', 'sales_engineer', 'Telangana', { scope: 'self_leads_only' });
  const TG2 = addUser('Engineer TG2 (Hyderabad)', 'se-tg2@technopac.test', 'sales_engineer', 'Telangana', { scope: 'self_leads_only' });
  setCoverage(TG1, 'Telangana', 'ALL', ['*'], true); setCoverage(TG2, 'Telangana', 'ALL', ['*'], true);
  const KL1 = addUser('Engineer KL1', 'se-kl1@technopac.test', 'sales_engineer', 'Kerala', { scope: 'self_leads_only' });
  const KL2 = addUser('Engineer KL2', 'se-kl2@technopac.test', 'sales_engineer', 'Kerala', { scope: 'self_leads_only' });
  setCoverage(KL1, 'Kerala', 'ALL', ['*'], true); setCoverage(KL2, 'Kerala', 'ALL', ['*'], true);
  db.prepare('UPDATE users SET last_assigned_at=? WHERE id=?').run(1000, KL1); db.prepare('UPDATE users SET last_assigned_at=? WHERE id=?').run(2000, KL2);
  giveWorkload(A, 12); giveWorkload(B, 5); giveWorkload(C, 8); giveWorkload(TG2, 3);
  db.prepare('DELETE FROM attendance').run();
  [IS, SM, AMC, A, B, C, D, TN, TG1, TG2, KL1, KL2].forEach(checkIn);
  // A verified spelling variation, and a dealer whose representative is Engineer C.
  const mysuru = db.prepare("SELECT id FROM india_location_master WHERE state='Karnataka' AND city='Mysuru'").get();
  db.prepare("INSERT OR IGNORE INTO india_location_aliases(location_id,alias,source,verification_status) VALUES(?,?,?,'verified')").run(mysuru.id, 'Mysore', 'Test fixture: common spelling');
  db.prepare("INSERT INTO dealers (id,name,status,state,assigned_sales_rep_id,created_at) VALUES ('DLR-T001','Demo Dealer Hubballi','active','Karnataka',?,?)").run(C, Date.now());

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ===== 54 (part) Super Admin switches the state-level fallback ON, with a reason ===================================
  const noReason = await api('PATCH', '/settings/assignment-rules', SA, { state_level_fallback: true });
  check('54a fallback change without a reason is refused', noReason.status === 400, JSON.stringify(noReason.body));
  const onRes = await api('PATCH', '/settings/assignment-rules', SA, { state_level_fallback: true, reason: 'Startup demo: city often missing in ads' });
  check('54b fallback switched on with a reason, recorded in the audit history', onRes.status === 200 && policy.stateFallbackEnabled()
    && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='assignment_state_fallback_changed' AND details LIKE '%city often missing%'").get().n === 1, JSON.stringify(onRes.body));

  // ===== 7, 8, 28: verified state, no city, no machine -> lowest workload across different city coverage ================
  const r8 = ingest(web({ name: 'Karthik Rao', company: 'Rao Spices' }));
  const l8 = lead(r8.lead_id);
  check('7 state known, city and machine missing -> assigned automatically (not held)', l8.owner_id != null && Number(l8.details_missing || 0) === 0, `owner=${l8.owner_id} reason=${l8.assignment_failure_reason}`);
  check('8 state-level fallback picks Engineer B (Mysuru, 5 open) over A (Bengaluru, 12) and C (Hubballi, 8)', Number(l8.owner_id) === B, `owner=${l8.owner_id}`);
  check('7b machine classified "Not Sure / Need Guidance"; basis recorded as State-Level Fallback + General', l8.product === policy.NOT_SURE && l8.machine_requirement === 'not_sure' && l8.assignment_basis === 'state_fallback:general', `${l8.product} ${l8.machine_requirement} ${l8.assignment_basis}`);
  const h8 = history(l8.id);
  check('28 multiple eligible engineers -> history says Lowest Workload and State-Level Fallback', h8.length === 1 && /Lowest workload/i.test(h8[0].detail || '') && /State-Level Fallback/.test(policy.historyLabel(h8[0])), policy.historyLabel(h8[0] || {}));

  // ===== 6: state known, city missing, machine known ==================================================================
  const r6 = ingest(web({ product: 'Filling Machine' }));
  const l6 = lead(r6.lead_id);
  check('6 state + machine, city missing -> state fallback with product eligibility (Engineer D, Filling, 0 open)', Number(l6.owner_id) === D && l6.assignment_basis === 'state_fallback' && l6.machine_requirement === 'specific', `owner=${l6.owner_id} basis=${l6.assignment_basis}`);

  // ===== 1: known machine with eligible engineer ======================================================================
  const r1 = ingest(web({ product: 'Filling Machine', city: 'Bengaluru' }));
  const l1 = lead(r1.lead_id);
  check('1 known machine + city -> product-eligible engineer with lowest workload (D)', Number(l1.owner_id) === D && l1.assignment_basis === 'city', `owner=${l1.owner_id}`);

  // ===== 2, 34: missing machine -> general-enquiry engineer only ======================================================
  const r2 = ingest(web({ city: 'Bengaluru', name: 'Meera Nair' }));
  const l2 = lead(r2.lead_id);
  check('2 missing machine -> general-enquiry engineer A (Bengaluru) receives it', Number(l2.owner_id) === A && l2.machine_requirement === 'not_sure', `owner=${l2.owner_id}`);
  check('34 general-enquiry eligibility enforced: D (Bengaluru, fewer enquiries, no general flag) is skipped', Number(l2.owner_id) !== D && openCount(D) < openCount(A));

  // ===== 4: unlisted machine, description kept ========================================================================
  const r4 = ingest(web({ city: 'Bengaluru', product: 'Rice bag stitching robot' }));
  const l4 = lead(r4.lead_id);
  check('4 unlisted machine -> Others classification, the customer\'s own words kept, assigned', l4.machine_requirement === 'others' && l4.product === 'Rice bag stitching robot' && l4.machine_description === 'Rice bag stitching robot' && Number(l4.owner_id) === A, `${l4.machine_requirement} ${l4.product} owner=${l4.owner_id}`);

  // ===== 33: product eligibility ======================================================================================
  const r33 = ingest(web({ city: 'Bengaluru', product: 'Capping Machine' }));
  check('33 product eligibility enforced: Capping Machine never goes to D (Filling only)', Number(lead(r33.lead_id).owner_id) === A, `owner=${lead(r33.lead_id).owner_id}`);

  // ===== 11: known city must not bypass city coverage =================================================================
  const r11 = ingest(web({ city: 'Mysuru', product: 'Filling Machine' }));
  check('11 known city (Mysuru) keeps city coverage: B gets it, not D (Bengaluru, lowest workload)', Number(lead(r11.lead_id).owner_id) === B && lead(r11.lead_id).assignment_basis === 'city');

  // ===== 3: missing machine, no general engineer ======================================================================
  const r3 = ingest(web({ state: 'Tamil Nadu', city: 'Chennai' }));
  const l3 = lead(r3.lead_id);
  check('3 missing machine without a general-enquiry engineer -> kept unassigned with the specific reason', l3.owner_id == null && /general/i.test(l3.assignment_failure_reason || ''), l3.assignment_failure_reason);

  setCoverage(TN, 'Tamil Nadu', ['Chennai'], ['*'], false);
  check('3b an engineer set up for All products takes a "Not Sure" enquiry even without the general flag', policy.eligibility({ state: 'Tamil Nadu', city: 'Chennai', product: policy.NOT_SURE }).ids.map(Number).includes(Number(TN)));
  setCoverage(TN, 'Tamil Nadu', ['Chennai'], ['Filling Machine'], false);

  // ===== 29: equal workload -> fair rotation ==========================================================================
  const rot = [ingest(web({ state: 'Kerala' })), ingest(web({ state: 'Kerala' })), ingest(web({ state: 'Kerala' }))].map((r) => Number(lead(r.lead_id).owner_id));
  check('29 equal workload -> least recently assigned first, then rotation (KL1, KL2, KL1)', JSON.stringify(rot) === JSON.stringify([KL1, KL2, KL1]), JSON.stringify(rot));

  // ===== 30, 31, 32: inactive / unavailable / not checked in excluded =================================================
  const tg = (over = {}) => lead(ingest(web({ state: 'Telangana', city: 'Hyderabad', ...over })).lead_id);
  db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(TG1);
  check('30 inactive engineer excluded (TG1 has fewer enquiries but is inactive)', Number(tg().owner_id) === TG2);
  db.prepare('UPDATE users SET is_active=1, availability_status=? WHERE id=?').run('On Break', TG1);
  check('31 unavailable engineer (On Break) excluded', Number(tg().owner_id) === TG2);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(TG1);
  db.prepare('DELETE FROM attendance WHERE user_id=?').run(TG1);
  check('32 attendance enforced: TG1 not checked in today is excluded', Number(tg().owner_id) === TG2);
  checkIn(TG1);

  // ===== 14: valid PIN, reliable mapping ==============================================================================
  const l14 = lead(ingest(web({ state: undefined, pincode: '500003' })).lead_id);
  check('14 valid PIN -> city and state from the verified PIN master, assigned', l14.state === 'Telangana' && l14.city === 'Hyderabad' && l14.location_basis === 'pin_mapping' && Number(l14.owner_id) === TG1, `${l14.state} ${l14.city} ${l14.location_basis} owner=${l14.owner_id}`);

  // ===== 12, 17, 18, 15, 16, 19: location identification =============================================================
  const l12 = lead(ingest(web({ state: undefined, city: 'Mysuru' })).lead_id);
  check('12 state missing, city uniquely identifiable -> state from the verified master, original kept', l12.state === 'Karnataka' && l12.location_basis === 'state_from_city' && /"state":null/.test(l12.original_location || '') && l12.owner_id != null, `${l12.state} ${l12.location_basis} ${l12.original_location}`);
  const l17 = lead(ingest(web({ city: 'Mysore' })).lead_id);
  check('17 reliable spelling (Mysore) standardised to Mysuru, original spelling kept', l17.city === 'Mysuru' && l17.location_basis === 'spelling_corrected' && /Mysore/.test(l17.original_location || '') && Number(l17.owner_id) === B, `${l17.city} ${l17.original_location}`);
  const l18 = lead(ingest(web({ city: 'Mysuuru' })).lead_id);
  check('18 uncertain spelling (Mysuuru) not guessed: kept as typed, unassigned, Location Verification', l18.city === 'Mysuuru' && l18.owner_id == null && /Location needs verification/.test(l18.assignment_failure_reason || ''), l18.assignment_failure_reason);
  const l15 = lead(ingest(web({ state: undefined, city: 'Hosur' })).lead_id);
  check('15 ambiguous city (Hosur: Karnataka and Tamil Nadu) -> not guessed, Location Verification', l15.owner_id == null && !l15.state && /more than one state/.test(l15.assignment_failure_reason || ''), l15.assignment_failure_reason);
  const l16 = lead(ingest(web({ state: 'Tamil Nadu', city: 'Mysuru' })).lead_id);
  check('16 city/state mismatch -> kept as submitted, not overwritten, Location Verification', l16.state === 'Tamil Nadu' && l16.city === 'Mysuru' && l16.owner_id == null && /Location needs verification/.test(l16.assignment_failure_reason || ''));
  const l19 = lead(ingest(web({ state: undefined })).lead_id);
  check('19 state and city both unavailable -> preserved, unassigned, Location Verification', !!l19 && l19.owner_id == null && /both missing/i.test(l19.assignment_failure_reason || ''), l19 && l19.assignment_failure_reason);
  const locQ = require('../services/inside-sales-corrections').listLocationQueue(db.prepare('SELECT * FROM users WHERE id=?').get(IS), { status: 'pending' });
  const qIds = new Set((locQ.items || []).map((x) => x.lead_id));
  check('15/16/18/19 all four appear in the Location Verification queue; state-only enquiries do not', [l15.id, l16.id, l18.id, l19.id].every((id) => qIds.has(id)) && !qIds.has(l8.id) && !qIds.has(l6.id), JSON.stringify([...qIds]));

  // ===== 51: validation correction retries assignment automatically ===================================================
  const row16 = (locQ.items || []).find((x) => x.lead_id === l16.id);
  const ver = require('../services/inside-sales-corrections').verifyLocation(row16.id, { state: 'Karnataka', city: 'Mysuru', reason: 'Customer confirmed Mysuru, Karnataka' }, db.prepare('SELECT * FROM users WHERE id=?').get(IS));
  check('51 correcting the location assigns automatically (no extra manual step)', ver.status === 200 && lead(l16.id).owner_id != null && ver.body.assigned, JSON.stringify(ver.body));

  // ===== 13, 21, 22, 24: optional information never blocks ============================================================
  const l13 = lead(ingest(web({ city: 'Hubballi', product: 'Filling Machine', company: undefined, gst_number: undefined, email: undefined })).lead_id);
  check('13/21/22/24 no PIN, no company, no GST, phone without e-mail -> assigned', l13.owner_id != null && !l13.company && !l13.email, `owner=${l13.owner_id}`);
  check('24b phone enquiry gets no e-mail-only task', !db.prepare("SELECT id FROM tasks WHERE lead_id=? AND type='Email Follow-up'").get(l13.id));

  // ===== 23: missing name from automated intake =======================================================================
  const r23 = ingest(web({ name: '' }));
  const l23 = lead(r23.lead_id);
  check('23 automated source without a name -> kept, marked "Name not provided", assigned', r23.ok && l23.name === 'Name not provided' && Number(l23.name_missing) === 1 && l23.owner_id != null, JSON.stringify(r23).slice(0, 160));

  // ===== 25, 27: e-mail only ==========================================================================================
  const r25 = ingest(web({ phone: undefined, email: 'emailonly@example.test', city: 'Bengaluru' }));
  const l25 = lead(r25.lead_id);
  const t25 = db.prepare("SELECT * FROM tasks WHERE lead_id=? AND type='Email Follow-up'").get(l25.id);
  check('25 valid e-mail without phone -> assigned', l25.owner_id != null && !l25.phone);
  check('27 e-mail-only enquiry gets an e-mail first-contact task for the owner (not a phone call)', t25 && Number(t25.owner_id) === Number(l25.owner_id) && /e-mail/i.test(t25.notes || ''), t25 && t25.notes);

  // ===== 26: no usable contact ========================================================================================
  const r26 = ingest(web({ phone: undefined, email: undefined }));
  const m26 = await api('POST', '/leads', IS, { name: 'No Contact', source: 'Phone Call', state: 'Karnataka', product: '' });
  check('26 no phone and no e-mail -> refused by both the provider intake and the form (validation queue)', r26.ok === false && m26.status === 400 && /phone|e-mail/i.test(m26.body.error || ''), `${r26.error} / ${m26.body && m26.body.error}`);

  // ===== manual New Enquiry form: state only + Not Sure (brief s18) ====================================================
  const m18 = await api('POST', '/leads', IS, { name: 'Form Customer', phone: phone(), source: 'Phone Call', state: 'Karnataka', product: 'Not Sure / Need Guidance', request_type: 'sales' });
  check('18-form New Enquiry with state only and "Not Sure" -> created and assigned by state-level fallback', m18.status === 201 && m18.body.owner_id != null && lead(m18.body.id).assignment_basis === 'state_fallback:general', JSON.stringify(m18.body).slice(0, 200));
  const mOthers = await api('POST', '/leads', IS, { name: 'Form Others', phone: phone(), source: 'Phone Call', state: 'Karnataka', city: 'Bengaluru', product: 'Others — Machine Not Listed', machine_description: 'Pickle jar capping and labelling line', request_type: 'sales' });
  check('4-form "Others — Machine Not Listed" keeps the description and is assigned', mOthers.status === 201 && lead(mOthers.body.id).machine_description === 'Pickle jar capping and labelling line' && lead(mOthers.body.id).machine_requirement === 'others' && mOthers.body.owner_id != null);

  // ===== 5, 20: Sales Engineer records the actual machine / city ======================================================
  const before5 = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
  const u5 = await api('POST', `/leads/${l2.id}/requirement-update`, A, { product: 'Filling Machine' });
  check('5 actual machine recorded by the owner on the SAME enquiry, history kept', u5.status === 200 && lead(l2.id).product === 'Filling Machine' && lead(l2.id).machine_requirement === 'specific'
    && db.prepare('SELECT COUNT(*) n FROM leads').get().n === before5 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='lead_requirement_updated' AND entity_id=? AND details LIKE '%Not Sure%'").get(l2.id).n === 1, JSON.stringify(u5.body).slice(0, 200));
  const u20 = await api('POST', `/leads/${l8.id}/requirement-update`, B, { city: 'Hubballi' });
  const ex20 = db.prepare("SELECT * FROM lead_assignment_exceptions WHERE lead_id=? AND status='open'").get(l8.id);
  check('20 newly identified city outside the owner\'s coverage -> flagged for review, owner NOT changed', u20.status === 200 && Number(lead(l8.id).owner_id) === B && !!lead(l8.id).coverage_mismatch && !!ex20 && !!u20.body.coverage_mismatch, JSON.stringify(u20.body.coverage_mismatch));
  const is5 = await api('POST', `/leads/${l4.id}/requirement-update`, IS, { product: 'Filling Machine' });
  check('55a Inside Sales cannot change the machine / technical requirement', is5.status === 403, JSON.stringify(is5.body));

  // ===== 9, 10, 36: fallback off, All Cities, automatic retry ==========================================================
  await api('PATCH', '/settings/assignment-rules', SA, { state_level_fallback: false, reason: 'Testing the off position' });
  const l9 = lead(ingest(web({})).lead_id);
  check('9 fallback OFF: state-only enquiry waits (nobody has All Cities) with the reason', l9.owner_id == null && /fallback is off/i.test(l9.assignment_failure_reason || ''), l9.assignment_failure_reason);
  const E = addUser('Engineer E (All Karnataka)', 'se-e@technopac.test', 'sales_engineer', 'Karnataka', { scope: 'self_leads_only' });
  setCoverage(E, 'Karnataka', 'ALL', ['*'], true); checkIn(E);
  const sweep = require('../services/auto-assign').runAutoAssignSweep();
  check('10/36 fallback OFF + All Cities engineer -> the waiting enquiry is retried and assigned automatically', Number(lead(l9.id).owner_id) === E && lead(l9.id).assignment_basis === 'all_cities:general', `owner=${lead(l9.id).owner_id} swept=${sweep.assigned.length}`);
  check('36b the retry is labelled Availability-Based Retry in the history', /Availability-Based Retry/.test(policy.historyLabel(history(l9.id).slice(-1)[0] || {})));
  await api('PATCH', '/settings/assignment-rules', SA, { state_level_fallback: true, reason: 'Back on for the startup demo' });

  // ===== 35: no eligible engineer, no duplicate events =================================================================
  db.prepare("DELETE FROM sales_engineer_state_coverage WHERE state='Andhra Pradesh'").run();
  const l35 = lead(ingest(web({ state: 'Andhra Pradesh' })).lead_id);
  const n35 = db.prepare('SELECT COUNT(*) n FROM notifications WHERE lead_id=?').get(l35.id).n;
  require('../services/auto-assign').runAutoAssignSweep(); require('../services/auto-assign').runAutoAssignSweep();
  check('35 no eligible engineer -> preserved, reason "No Sales Engineer is configured for Andhra Pradesh", managers told once', l35.owner_id == null && /configured for Andhra Pradesh/.test(l35.assignment_failure_reason || '') && n35 >= 1
    && db.prepare('SELECT COUNT(*) n FROM notifications WHERE lead_id=?').get(l35.id).n === n35 && history(l35.id).length === 0, `${l35.assignment_failure_reason} notes=${n35}`);

  // ===== 37, 38: dealer representative =================================================================================
  const l37 = lead(ingest(web({ dealer_id: 'DLR-T001' })).lead_id);
  check('37 dealer enquiry -> the dealer\'s eligible representative (C) even though B has fewer enquiries', Number(l37.owner_id) === C && /Dealer's own sales representative/.test(history(l37.id)[0].detail || ''), `owner=${l37.owner_id}`);
  db.prepare("UPDATE users SET availability_status='In Meeting' WHERE id=?").run(C);
  const l38 = lead(ingest(web({ dealer_id: 'DLR-T001' })).lead_id);
  check('38 dealer representative unavailable -> normal rule, reason says so', l38.owner_id != null && Number(l38.owner_id) !== C && /not eligible or not available/.test(history(l38.id)[0].detail || ''), history(l38.id)[0] && history(l38.id)[0].detail);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(C);

  // ===== 39, 40: manual assignment =====================================================================================
  const m39a = await api('POST', `/leads/${l38.id}/assign`, IS, { owner_id: C });
  const m39 = await api('POST', `/leads/${l38.id}/assign`, IS, { owner_id: C, reason: 'Customer asked for the Hubballi engineer' });
  const h39 = history(l38.id).slice(-1)[0];
  check('39 manual reassignment needs a reason; recorded with previous/new engineer, actor and reason', m39a.status === 400 && m39.status === 200 && Number(lead(l38.id).owner_id) === C && h39.method === 'manual' && Number(h39.actor_id) === IS && Number(h39.new_owner_id) === C && h39.previous_owner_id && /Hubballi engineer/.test(h39.detail || ''), JSON.stringify(m39.body).slice(0, 160));
  const m40 = await api('POST', `/leads/${l38.id}/assign`, IS, { owner_id: TN, reason: 'Trying an engineer from another state' });
  check('40 manual assignment to an ineligible engineer (other state) is refused by the server', m40.status >= 400 && Number(lead(l38.id).owner_id) === C, `${m40.status} ${JSON.stringify(m40.body)}`);
  const m40b = await api('POST', '/leads', IS, { name: 'Manual Pick', phone: phone(), source: 'Phone Call', state: 'Karnataka', city: 'Mysuru', product: 'Filling Machine', owner_id: D, assign_reason: 'Wants the Bengaluru engineer' });
  check('40b New Enquiry form cannot pick an engineer outside the known city (D does not cover Mysuru)', m40b.status === 400, JSON.stringify(m40b.body));
  const prev = await api('GET', '/leads/eligible-engineers-preview?state=Karnataka&product=', IS);
  check('16/39 manual list (state only) lists only eligible engineers - general ones under the fallback', prev.status === 200 && prev.body.engineers.every((e) => [A, B, C, E].includes(Number(e.id))) && !prev.body.engineers.some((e) => Number(e.id) === D), JSON.stringify(prev.body.engineers.map((e) => e.id)));

  const ros = await api('GET', `/leads/eligible-engineers-preview?state=Karnataka&city=Bengaluru&product=${encodeURIComponent(policy.OTHERS)}`, IS);
  const rD = (ros.body.roster || []).find((e) => Number(e.id) === D); const rB = (ros.body.roster || []).find((e) => Number(e.id) === B); const rA = (ros.body.roster || []).find((e) => Number(e.id) === A);
  check('picker: every Karnataka engineer is listed; only eligible + available ones are selectable, others say why', ros.status === 200 && rA && rA.selectable && rD && !rD.selectable && /general/i.test(rD.why_not || '') && rB && !rB.selectable && /Does not cover Bengaluru/.test(rB.why_not || '')
    && ros.body.engineers.every((e) => ros.body.roster.find((r) => r.id === e.id).selectable), JSON.stringify(ros.body.roster && ros.body.roster.map((e) => [e.id, e.selectable, e.why_not])));
  db.prepare('DELETE FROM attendance WHERE user_id=?').run(A);
  const ros2 = await api('GET', `/leads/eligible-engineers-preview?state=Karnataka&city=Bengaluru&product=${encodeURIComponent(policy.OTHERS)}`, IS);
  check('picker: an eligible engineer who has not checked in is shown greyed with "Not checked in today"', /Not checked in today/.test(((ros2.body.roster || []).find((e) => Number(e.id) === A) || {}).why_not || ''));
  checkIn(A);

  // ===== 41: concurrency ===============================================================================================
  const par = await Promise.all(Array.from({ length: 8 }, (_, i) => api('POST', '/leads', IS, { name: `Parallel ${i}`, phone: phone(), source: 'Phone Call', state: 'Karnataka', product: '', request_type: 'sales' })));
  const parIds = par.map((r) => r.body && r.body.id).filter(Boolean);
  check('41 eight simultaneous enquiries -> each saved once, each assigned once (one history row each)', parIds.length === 8 && new Set(parIds).size === 8 && parIds.every((id) => history(id).length === 1 && lead(id).owner_id != null), JSON.stringify(par.map((r) => r.status)));

  // ===== 42: existing active enquiry is not moved ======================================================================
  const own42 = Number(lead(l1.id).owner_id); const h42 = history(l1.id).length;
  giveWorkload(own42, 20); require('../services/auto-assign').runAutoAssignSweep();
  check('42 an assigned enquiry is not transferred when workloads change', Number(lead(l1.id).owner_id) === own42 && history(l1.id).length === h42);

  // ===== 43, 44: language reassignment =================================================================================
  // Same rules as normal assignment: C (Hubballi) cannot take a Mysuru enquiry, but can take a state-only one under the fallback.
  const langMys = await api('POST', `/leads/${r11.lead_id}/language-handover`, B, { language: 'Tamil', note: 'Customer speaks only Tamil' });
  check('43a language reassignment keeps city coverage: no Tamil speaker covers Mysuru -> waits, owner unchanged', langMys.status === 202 && Number(lead(r11.lead_id).owner_id) === B, `${langMys.status} ${JSON.stringify(langMys.body).slice(0, 120)}`);
  const l43 = lead(ingest(web({ name: 'Tamil Customer' })).lead_id);
  db.prepare('UPDATE leads SET owner_id=? WHERE id=?').run(B, l43.id);
  const lang = await api('POST', `/leads/${l43.id}/language-handover`, B, { language: 'Tamil', note: 'Customer speaks only Tamil' });
  check('43 language barrier (state-only, Not Sure) -> the eligible Tamil-speaking engineer C receives it automatically; history kept', [200, 201].includes(lang.status) && Number(lead(l43.id).owner_id) === C && history(l43.id).some((h) => h.reason === 'language_reassignment' || /language/i.test(h.reason || '')), `${lang.status} ${JSON.stringify(lang.body).slice(0, 160)}`);
  const lang2 = await api('POST', `/leads/${l12.id}/language-handover`, Number(lead(l12.id).owner_id), { language: 'Bengali' });
  check('44 no engineer speaks the language -> waits in Language Reassignment, owner unchanged', lang2.status === 202 && lang2.body.pending && db.prepare("SELECT COUNT(*) n FROM lead_language_handoffs WHERE lead_id=? AND status='pending'").get(l12.id).n === 1, JSON.stringify(lang2.body).slice(0, 160));

  // ===== 45, 46: duplicate provider submission vs genuine repeat =======================================================
  const ext = `META-${Date.now()}`; const p45 = phone();
  const d1 = ingest(web({ external_lead_id: ext, phone: p45, city: 'Bengaluru', product: 'Filling Machine' }));
  const d2 = ingest(web({ external_lead_id: ext, phone: p45, city: 'Bengaluru', product: 'Filling Machine' }));
  check('45 the same provider submission delivered twice -> one enquiry', d1.created && d2.created === false && d2.lead_id === d1.lead_id);
  const d3 = ingest(web({ phone: p45, city: 'Bengaluru', product: 'Capping Machine', message: 'Also need a capping machine' }));
  check('46 genuine repeat (same customer, another machine) -> a new enquiry is kept, never merged', d3.created && d3.lead_id !== d1.lead_id && !!lead(d3.lead_id) && !!lead(d1.lead_id));

  // ===== 47, 48: AMC and spare parts referral ==========================================================================
  const ref47 = await api('POST', `/leads/${l2.id}/referral`, A, { type: 'amc' });
  const amcLead = ref47.body && lead(ref47.body.reference);
  check('47 AMC referral -> linked request on the AMC Coordinator Desk, coordinator told, no details needed', ref47.status === 201 && amcLead && amcLead.request_type === 'amc' && amcLead.referred_from === l2.id
    && db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND lead_id=?").get(AMC, amcLead.id).n >= 1 && lead(l2.id).owner_id === A, JSON.stringify(ref47.body));
  const ref47b = await api('POST', `/leads/${l2.id}/referral`, A, { type: 'amc' });
  check('47b the same AMC referral is not created twice', ref47b.status === 200 && ref47b.body.reference === ref47.body.reference);
  const ref48 = await api('POST', `/leads/${l2.id}/referral`, A, { type: 'spares', requirement: 'Sealing jaw for an old machine' });
  const svc = ref48.body && db.prepare('SELECT * FROM service_complaints WHERE id=?').get(ref48.body.reference);
  check('48 spare parts referral -> Service Desk ticket linked to the enquiry, with the requirement', ref48.status === 201 && svc && svc.lead_id === l2.id && /Sealing jaw/.test(svc.complaint || svc.description || ''), JSON.stringify(ref48.body));
  const ref55 = await api('POST', `/leads/${l2.id}/referral`, B, { type: 'amc' });
  check('55b another engineer cannot refer someone else\'s enquiry', ref55.status === 403 || ref55.status === 404, String(ref55.status));

  // ===== 49: unclear request type ======================================================================================
  const l49 = lead(ingest(web({ city: 'Bengaluru', request_type: 'review' })).lead_id);
  check('49 unclear request type -> Request Type to Confirm, not sent to a Sales Engineer', l49.request_type === 'review' && l49.owner_id == null);

  // ===== 50, 53: first-contact reminders / escalation and the repeated-history root cause =============================
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  sla.saveConfig({ enabled: true, deadline_hours: 1, reminder_minutes_before_deadline: [30], escalate_on_overdue: true, recipient_tiers: ['sales_manager'] }, SA);
  const l50 = tg();
  db.prepare('UPDATE lead_first_contact_sla_cycles SET deadline_at=? WHERE lead_id=?').run(Date.now() - 60000, l50.id);
  db.prepare('UPDATE leads SET sla_deadline=? WHERE id=?').run(Date.now() - 60000, l50.id);
  sla.runSweep(); const n50 = db.prepare('SELECT COUNT(*) n FROM notifications WHERE lead_id=?').get(l50.id).n; sla.runSweep();
  check('50 overdue first contact -> reminder / escalation notices, not repeated on the next run', n50 >= 2 && db.prepare('SELECT COUNT(*) n FROM notifications WHERE lead_id=?').get(l50.id).n === n50, `notices=${n50}`);
  const leadsRoute = require('../routes/leads');
  for (let i = 0; i < 5; i += 1) { db.prepare("UPDATE leads SET sla_deadline=?, assigned_at=? WHERE id=?").run(Date.now() - 60000, Date.now() - 7200000, l50.id); leadsRoute.runSlaBreachSweep(); }
  const breaches = history(l50.id).filter((h) => h.reason === 'sla_breach');
  check('53 deadline sweep no longer bounces the enquiry back and forth: at most one move per engineer, then escalation', breaches.length <= 1 && lead(l50.id).reassignment_type === 'EXHAUSTED', `breach rows=${breaches.length} type=${lead(l50.id).reassignment_type}`);

  // ===== 52: dashboard / queue consistency =============================================================================
  const asg = await api('GET', '/enquiry-desk/panel/assignments?from=2026-06-01&to=2027-05-31', IS);
  const dbPending = db.prepare(`SELECT COUNT(*) n FROM leads WHERE owner_id IS NULL AND LOWER(COALESCE(status,'new'))='new' AND COALESCE(request_type,'sales')='sales' AND COALESCE(duplicate_hold,0)=0`).get().n;
  check('52 Assignment & Routing "pending attempts" equals the waiting enquiries in the database; workload listed', asg.status === 200 && asg.body.pending.length === dbPending && asg.body.workload.length >= 5, `${asg.status} ${JSON.stringify(asg.body).slice(0,200)} ${asg.body && asg.body.pending && asg.body.pending.length} vs ${dbPending}`);
  const fb = await api('GET', '/enquiry-desk/panel/assignments?from=2026-06-01&to=2027-05-31&method=state_fallback', IS);
  const gen = await api('GET', '/enquiry-desk/panel/assignments?from=2026-06-01&to=2027-05-31&method=general', IS);
  check('52b history filters for state-level fallback and general enquiries, with readable reasons', fb.body.total >= 3 && fb.body.rows.every((r) => /State-Level Fallback/.test(r.reason_label)) && gen.body.total >= 2, `fallback=${fb.body.total} general=${gen.body.total}`);
  const refQ = await api('GET', `/enquiry-desk/panel/assignments?from=2026-06-01&to=2027-05-31&ref=${l8.id}`, IS);
  check('52c enquiry reference filter', refQ.body.rows.length >= 1 && refQ.body.rows.every((r) => r.lead_id === l8.id));
  const rep = require('../services/inside-sales-analytics').build(db.prepare('SELECT * FROM users WHERE id=?').get(IS), { from: '2026-06-01', to: '2027-05-31' });
  const ru = rep.reports.assignments.rules; const bm = rep.reports.enquiries.by_machine;
  check('21/53 reports count distinct enquiries separately from assignment events; fallback / general visible', ru && ru.distinct_enquiries <= ru.events && ru.state_fallback >= 3 && ru.general >= 2 && bm.find((x) => x.key === 'not_sure').count >= 3, JSON.stringify(ru));

  // ===== s23: enquiries held earlier for a missing machine / city ======================================================
  db.prepare(`INSERT INTO leads (id,name,phone,source,state,status,created_at,request_type,details_missing,details_missing_fields) VALUES ('ENQ-HELD1','Old Held Customer','9000000001','Website','Karnataka','new',?, 'sales',1,'product,city')`).run(Date.now() - 3 * 86400000);
  const hp = await api('GET', '/settings/assignment-rules/held-preview', SA);
  check('s23 preview lists the old held enquiry as "would be assigned" (nothing changed yet)', hp.status === 200 && hp.body.items.some((x) => x.id === 'ENQ-HELD1' && x.would === 'assign') && lead('ENQ-HELD1').owner_id == null);
  const rv0 = await api('POST', '/settings/assignment-rules/reevaluate-held', SA, { confirm: true });
  const rv = await api('POST', '/settings/assignment-rules/reevaluate-held', SA, { confirm: true, reason: 'Apply the approved startup rules to old holds' });
  check('s23 re-evaluation needs a reason, keeps the reference and assigns it once', rv0.status === 400 && rv.status === 200 && lead('ENQ-HELD1').owner_id != null && history('ENQ-HELD1').length === 1 && lead('ENQ-HELD1').product === policy.NOT_SURE);

  // ===== 54: Super Admin configuration audit (general flag) ============================================================
  const covNo = await api('PUT', `/auth/users/${D}/sales-coverage`, SA, { states: [{ state: 'Karnataka', cities: ['Bengaluru'] }], all_products: true, product_families: [], accepts_general_enquiries: true });
  const covYes = await api('PUT', `/auth/users/${D}/sales-coverage`, SA, { states: [{ state: 'Karnataka', cities: ['Bengaluru'] }], all_products: true, product_families: [], accepts_general_enquiries: true, reason: 'D now handles guidance enquiries' });
  check('54c "Accept General / Unknown Machine Enquiries" needs a reason and is audited', covNo.status === 400 && covYes.status === 200 && covYes.body.coverage.accepts_general_enquiries === true
    && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='sales_engineer_coverage_changed' AND details LIKE '%guidance enquiries%'").get().n === 1, `${covNo.status} ${covYes.status}`);

  // ===== 55: unauthorised access =======================================================================================
  const u1 = await api('PATCH', '/settings/assignment-rules', IS, { state_level_fallback: false, reason: 'not allowed to do this' });
  const u2 = await api('GET', '/settings/assignment-rules/held-preview', IS);
  const u3 = await api('POST', '/settings/assignment-rules/reevaluate-held', A, { confirm: true, reason: 'not allowed either' });
  const u4 = await api('GET', '/leads/eligible-engineers-preview?state=Karnataka', A);
  const u5x = await api('PUT', `/auth/users/${A}/sales-coverage`, IS, { states: [{ state: 'Karnataka', all_cities: true }], all_products: true, product_families: [], accepts_general_enquiries: true, reason: 'self promotion' });
  const u6 = await api('POST', `/leads/${l2.id}/requirement-update`, C, { product: 'Capping Machine' });
  check('55c Inside Sales / Sales Engineers cannot change assignment policy, coverage, previews or others\' enquiries', [u1, u2, u3, u4, u5x].every((r) => r.status === 403) && [403, 404].includes(u6.status),
    [u1, u2, u3, u4, u5x, u6].map((r) => r.status).join(','));
  check('55d Inside Sales still cannot log customer calls', (await api('POST', `/leads/${l2.id}/call-log`, IS, { direction: 'Outgoing', disposition: 'interested' })).status === 403);

  const passed = results.filter(Boolean).length;
  console.log(`\nTOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
}

run().catch((e) => { console.error(e); results.push(false); console.log(`\nTOTAL: ${results.length} | PASSED: ${results.filter(Boolean).length} | FAILED: ${results.filter((x) => !x).length}`); })
  .finally(async () => { if (server) await server.stop(); process.exit(results.every(Boolean) ? 0 : 1); });
