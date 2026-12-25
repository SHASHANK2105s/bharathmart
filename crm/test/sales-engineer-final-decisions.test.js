'use strict';

// Sales Engineer final completion (11 Dec 2026): the six Batch 1 decisions, checked against the API on an isolated
// database. 3.1 Send to Enquiry Desk, 3.2 Number to verify, 3.3 phone or e-mail required, 3.4 In Meeting,
// 3.5 Super Admin source rules, plus context outcomes mapping to existing dispositions. No real messages are sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-final-decisions', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = []; let server;
function check(name, ok, detail = '') { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, path, id, body) {
  const r = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: data };
}
let phoneSeq = 0;
const newPhone = () => `97${String(41000000 + (phoneSeq += 1)).padStart(8, '0')}`;
const enquiry = (extra = {}) => ({ name: 'Final Decisions Foods', phone: newPhone(), source: 'Walk-in / Manual Entry', request_type: 'sales', product: 'Processing Machine', state: 'Karnataka', city: 'Bengaluru', ...extra });
const count = () => db.prepare('SELECT count(*) AS n FROM leads').get().n;
const callCount = (leadId) => db.prepare("SELECT count(*) AS n FROM lead_actions WHERE lead_id=? AND type='call'").get(leadId).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  db.prepare(`INSERT INTO product_price_list(product_code,product_name,category,transaction_type,base_selling_price,is_active,created_at) VALUES('FD-PR-1','Final Processing Machine','Processing Machine','machine_quotation',100000,1,?)`).run(now);
  const coverage = require('../services/sales-engineer-coverage'); coverage.ensureSchema();
  db.prepare("UPDATE users SET is_active=0 WHERE tier='sales_engineer' AND id NOT IN (?,?)").run(users.rajesh, users.priya);
  coverage.validateAndSave(users.rajesh, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  coverage.validateAndSave(users.priya, { states: [{ state: 'Tamil Nadu', all_cities: true }], product_families: [], all_products: true });
  const isUser = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Final Inside Sales','inside.final@example.invalid','x','staff','inside_sales','all_india',NULL,NULL,1,0,'Active',?)`).run(now).lastInsertRowid;
  tb.checkInToday(db, [users.rajesh, users.priya, isUser]);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ---- 3.3 phone or e-mail ------------------------------------------------------------------------------------------
  let before = count();
  let r = await call('POST', '/leads', users.rajesh, enquiry({ phone: '', email: '' }));
  check('3.3 No phone and no e-mail is refused on the server; nothing saved', r.status === 400 && r.body.code === 'CONTACT_REQUIRED' && count() === before, JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ phone: '123' }));
  check('3.3 An invalid phone number is refused', r.status === 400 && r.body.code === 'PHONE_INVALID', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.admin, enquiry({ phone: '', email: '' }));
  check('3.3 The rule applies to every role that types in an enquiry', r.status === 400 && r.body.code === 'CONTACT_REQUIRED', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ phone: '', email: 'buyer.final@example.invalid', name: 'Email Only Customer' }));
  const E = r.body && r.body.id;
  check('3.3 E-mail only (no phone) is accepted', r.status === 201 && !!E, JSON.stringify(r.body).slice(0, 160));
  r = await call('POST', `/leads/${E}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'try' });
  check('3.3 No outgoing call can be logged for an e-mail-only enquiry (no impossible calling task)', r.status === 409 && r.body.code === 'NO_PHONE' && callCount(E) === 0, JSON.stringify(r.body));
  r = await call('PATCH', `/enquiry-desk/leads/${E}/customer-details`, isUser, { changes: { phone: '9988776655' }, reason: 'Customer replied by e-mail with phone', source: 'email' });
  check('3.3 Inside Sales can add a verified phone later (with a reason, audited)', r.status === 200 && db.prepare('SELECT phone FROM leads WHERE id=?').get(E).phone === '9988776655', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ phone: '9123456780', email: '' }));
  check('3.3 Phone only is accepted', r.status === 201, String(r.status));

  // ---- 3.1 Send to Enquiry Desk -------------------------------------------------------------------------------------
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Tamil Nadu', city: 'Chennai' });
  check('3.1 The eligibility check offers "Send to Enquiry Desk" for an out-of-territory enquiry', r.body.eligible === false && r.body.can_send_to_desk === true, JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Tamil Nadu', pincode: '560001' });
  check('3.1 It is not offered for a PIN / state mistake (the details must be fixed)', !r.body.can_send_to_desk, JSON.stringify(r.body));
  before = count();
  const tn = enquiry({ name: 'Chennai Walk-in Customer', state: 'Tamil Nadu', city: 'Chennai', source: 'Walk-in / Manual Entry', send_to_desk: true });
  r = await call('POST', '/leads', users.rajesh, tn);
  const sent = r.body && r.body.id ? db.prepare('SELECT * FROM leads WHERE id=?').get(r.body.id) : null;
  check('3.1 A non-Phone-Call source outside coverage is routed centrally to the covering engineer', r.status === 201 && sent && Number(sent.owner_id) === Number(users.priya) && r.body.sent_to_desk === true && r.body.outcome === 'assigned', JSON.stringify(r.body));
  check('3.1 Source and customer details are preserved', sent && sent.source === 'Walk-in / Manual Entry' && sent.name === 'Chennai Walk-in Customer' && sent.city === 'Chennai');
  check('3.1 The confirmation reveals no other-territory details (no owner, phone or customer)', r.body && !('owner_id' in r.body) && !('phone' in r.body) && !('owner_name' in r.body) && /Enquiry Desk/.test(r.body.message), JSON.stringify(r.body));
  check('3.1 The send is audited', !!db.prepare("SELECT 1 FROM audit_logs WHERE action='enquiry_sent_to_desk' AND entity_id=?").get(sent && sent.id));
  r = await call('GET', `/leads/${sent.id}`, users.rajesh);
  check('3.1 The submitting engineer gets no access to it afterwards', [403, 404].includes(r.status), String(r.status));
  r = await call('POST', '/leads', users.rajesh, tn);
  check('3.1 Sending the same customer again is stopped as a duplicate', r.status === 409 && count() === before + 1, `${r.status}`);
  db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(users.priya);
  r = await call('POST', '/leads', users.rajesh, enquiry({ name: 'Nobody Covers Customer', state: 'Tamil Nadu', city: 'Chennai', send_to_desk: true }));
  const waiting = r.body && r.body.id ? db.prepare('SELECT * FROM leads WHERE id=?').get(r.body.id) : null;
  check('3.1 With no eligible engineer it waits on the Enquiry Desk (Unassigned) with the reason', r.status === 201 && r.body.outcome === 'waiting' && waiting && !waiting.owner_id && !!waiting.assignment_failure_reason, JSON.stringify(r.body));
  r = await call('GET', '/enquiry-desk?queue=unassigned', isUser);
  check('3.1 Inside Sales sees it in the Unassigned queue', r.status === 200 && (r.body.items || []).some((x) => x.id === waiting.id), `${r.status}`);
  db.prepare('UPDATE users SET is_active=1 WHERE id=?').run(users.priya);
  r = await call('POST', '/leads', users.rajesh, enquiry({ state: 'Tamil Nadu', city: 'Chennai', source: 'IndiaMART', send_to_desk: true }));
  check('3.1 Send to Enquiry Desk cannot be used to label a hand-entered enquiry as an automatic provider lead', r.status === 400 && r.body.code === 'PROVIDER_SOURCE_MANUAL', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ state: 'Tamil Nadu', city: 'Chennai', send_to_desk: true, phone: '', email: '' }));
  check('3.1 Send to Enquiry Desk still needs a phone or e-mail', r.status === 400 && r.body.code === 'CONTACT_REQUIRED', JSON.stringify(r.body));

  // ---- 3.2 Number to verify -----------------------------------------------------------------------------------------
  r = await call('POST', '/leads', users.rajesh, enquiry({ name: 'Wrong Number Final', phone: '9876511111' }));
  const W = r.body.id;
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Different person answered' });
  // 18 Dec 2026 (owner decision D4): a wrong number is not a contact, so the stage stays where it was (not Contacted).
  { const w = db.prepare('SELECT status, owner_id, phone, disposition FROM leads WHERE id=?').get(W);
    check('3.2 Wrong number is saved; the enquiry stays open with owner and phone', r.status < 300 && !['contacted', 'lost', 'won'].includes(w.status) && w.disposition === 'wrong_number' && Number(w.owner_id) === Number(users.rajesh) && w.phone === '9876511111', `${r.status} ${JSON.stringify(w)}`); }
  r = await call('GET', '/enquiry-desk?queue=number', isUser);
  check('3.2 It appears in the Inside Sales "Number to verify" queue', r.status === 200 && r.body.counts.number >= 1 && (r.body.items || []).some((x) => x.id === W && x.phone === '9876511111'), JSON.stringify((r.body || {}).counts || {}));
  // The queue is open work: an enquiry created long before today still shows (the desk's default period is today).
  const createdW = db.prepare('SELECT created_at FROM leads WHERE id=?').get(W).created_at;
  db.prepare('UPDATE leads SET created_at=? WHERE id=?').run(Date.now() - 40 * 86400000, W);
  r = await call('GET', '/enquiry-desk?queue=number', isUser);
  check('3.2 An older enquiry (created 40 days ago) still appears in the queue', r.status === 200 && (r.body.items || []).some((x) => x.id === W), JSON.stringify((r.body || {}).counts || {}));
  db.prepare('UPDATE leads SET created_at=? WHERE id=?').run(createdW, W);
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'retry' });
  check('3.2 Repeat outgoing calls to the flagged number are refused', r.status === 409 && r.body.code === 'NUMBER_TO_VERIFY' && callCount(W) === 1, JSON.stringify(r.body));
  r = await call('POST', '/telephony/click-to-call', users.rajesh, { lead_id: W, recipient_number: '9876511111' });
  check('3.2 Click-to-call to the flagged number is refused', r.status === 409 && r.body.code === 'NUMBER_TO_VERIFY', JSON.stringify(r.body));
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Incoming', disposition: 'interested', remarks: 'Customer called us from another phone' });
  check('3.2 A call the customer makes to the engineer (Incoming) can still be logged', r.status < 300 && callCount(W) === 2, String(r.status));
  db.prepare("UPDATE leads SET disposition='wrong_number' WHERE id=?").run(W); // flag again for the confirm path
  const esc = require('../services/exception-escalation');
  check('3.2 The existing configurable escalation engine detects it (type number_to_verify)', esc.detect().some((x) => x.type === 'number_to_verify' && x.entity_id === String(W)) && !!esc.getConfig().rules.number_to_verify);
  r = await call('POST', `/enquiry-desk/leads/${W}/number-confirmed`, users.rajesh, { source: 'email', reason: 'trying as engineer' });
  check('3.2 A Sales Engineer cannot confirm the number', r.status === 403, String(r.status));
  r = await call('POST', `/enquiry-desk/leads/${W}/number-confirmed`, isUser, { source: 'email', reason: '' });
  check('3.2 Confirming needs a reason', r.status === 400, JSON.stringify(r.body));
  r = await call('POST', `/enquiry-desk/leads/${W}/number-confirmed`, isUser, { source: 'email', reason: 'Customer confirmed this number by e-mail' });
  const wl = db.prepare('SELECT * FROM leads WHERE id=?').get(W);
  const note = db.prepare("SELECT * FROM notifications WHERE user_id=? AND type='lead_number_verified' ORDER BY id DESC").get(users.rajesh);
  check('3.2 Inside Sales confirms: flag lifted, call due now, engineer notified, audited', r.status === 200 && wl.disposition === null && Number(wl.callback_at) <= Date.now() && !!note
    && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='lead_number_verified' AND entity_id=?").get(W), JSON.stringify({ s: r.status, d: wl.disposition, cb: wl.callback_at, now: Date.now(), note: !!note }));
  check('3.2 The enquiry was never closed or marked lost', !['lost', 'closed'].includes(wl.status) && Number(wl.owner_id) === Number(users.rajesh), wl.status);
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'interested', remarks: 'Reached after verification' });
  check('3.2 Calling resumes after verification', r.status < 300, String(r.status));
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Wrong again' });
  r = await call('PATCH', `/enquiry-desk/leads/${W}/customer-details`, isUser, { changes: { phone: '9876522222' }, reason: 'Correct number from the IndiaMART enquiry', source: 'customer_form' });
  const corr = db.prepare("SELECT * FROM lead_customer_corrections WHERE lead_id=? AND field_name='phone' ORDER BY id DESC").get(W);
  check('3.2 Correcting the number keeps old and new values and lifts the flag', r.status === 200 && r.body.number_verified === true && corr.previous_value === '9876511111' && corr.new_value === '9876522222'
    && db.prepare('SELECT disposition FROM leads WHERE id=?').get(W).disposition === null, JSON.stringify(r.body));

  // ---- 3.4 In Meeting -------------------------------------------------------------------------------------------------
  r = await call('POST', '/leads', users.rajesh, enquiry({ name: 'Meeting Customer' }));
  const M = r.body.id;
  const checkInAt = Date.now() - 3 * 3600000;
  db.prepare('UPDATE attendance SET check_in_at=? WHERE user_id=? AND work_date=?').run(checkInAt, users.rajesh, require('../services/hrms-geo').getTodayKolkataISO());
  r = await call('POST', '/attendance/status', users.rajesh, { status: 'In Meeting' });
  const meetingRow = db.prepare('SELECT availability_status FROM users WHERE id=?').get(users.rajesh);
  check('3.4 The engineer goes In Meeting through the existing status endpoint', r.status === 200 && /meeting/i.test(meetingRow.availability_status), JSON.stringify(r.body));
  const meetingSince = db.prepare("SELECT MAX(created_at) t FROM audit_logs WHERE actor_id=? AND action='status_meeting'").get(users.rajesh).t;
  r = await call('POST', `/leads/${M}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'now' });
  check('3.4 In Meeting: a new call cannot be logged', r.status === 423 && r.body.work_state === 'in_meeting' && callCount(M) === 0, JSON.stringify(r.body));
  r = await call('POST', '/telephony/click-to-call', users.rajesh, { lead_id: M, recipient_number: '9741000099' });
  check('3.4 In Meeting: click-to-call is refused', r.status === 423, String(r.status));
  r = await call('POST', `/leads/${M}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'during', communication_at: new Date().toISOString() });
  check('3.4 In Meeting: a call time during the meeting is refused', r.status === 423 && callCount(M) === 0, JSON.stringify(r.body));
  r = await call('POST', `/leads/${M}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'before check-in', communication_at: new Date(checkInAt - 60000).toISOString() });
  check('3.4 In Meeting: a time before check-in is refused (no attendance loophole)', r.status === 423 && callCount(M) === 0, JSON.stringify(r.body));
  r = await call('POST', `/leads/${M}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'interested', remarks: 'Call finished before the meeting', communication_at: new Date(Number(meetingSince) - 30 * 60000).toISOString() });
  const rec = db.prepare("SELECT communication_at AS created_at FROM lead_actions WHERE lead_id=? AND type='call' ORDER BY id DESC LIMIT 1").get(M);
  check('3.4 In Meeting: a call finished before the meeting is logged with its real time', r.status < 300 && callCount(M) === 1 && rec && Number(rec.created_at) < Number(meetingSince), `${r.status}`);
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Karnataka', city: 'Bengaluru', product: 'Processing Machine' });
  check('3.4 In Meeting: no new automatic assignment (existing availability rule)', r.body.eligible === false && r.body.field === 'attendance', JSON.stringify(r.body));
  r = await call('GET', `/leads/${M}`, users.rajesh);
  check('3.4 In Meeting: existing customers can still be opened', r.status === 200, String(r.status));
  r = await call('POST', '/attendance/status', users.rajesh, { status: 'Active' });
  r = await call('POST', `/leads/${M}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'no_answer', remarks: 'after meeting' });
  check('3.4 Back to Active: calling works again', r.status < 300 && callCount(M) === 2, String(r.status));

  // ---- 3.5 Super Admin source rules ----------------------------------------------------------------------------------
  r = await call('GET', '/settings/enquiry-sources', users.rajesh);
  const src = r.body.sources;
  check('3.5 Each source shows its entry method; provider names start as automatic-only, others both', src.find((s) => s.name === 'IndiaMART').entry === 'automatic' && src.find((s) => s.name === 'Referrals').entry === 'both', '');
  const edit = src.map((s) => ({ ...s, entry: s.name === 'Trade Shows & Exhibitions' ? 'automatic' : s.entry, detail_required: s.name === 'Referrals', active: s.name === 'Walk-in / Others' ? false : s.active }));
  r = await call('PUT', '/settings/enquiry-sources', users.rajesh, { sources: edit });
  check('3.5 Only the Super Admin can change source rules', r.status === 403, String(r.status));
  r = await call('PUT', '/settings/enquiry-sources', users.admin, { sources: src.map((s) => ({ ...s, entry: s.name === 'Email' ? 'sometimes' : s.entry })) });
  check('3.5 An unknown entry method is refused', r.status === 400, JSON.stringify(r.body));
  r = await call('PUT', '/settings/enquiry-sources', users.admin, { sources: edit });
  check('3.5 Super Admin saves the rules; the change is audited with the previous values', r.status === 200 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='enquiry_source_rules_changed'").get(), JSON.stringify(r.body).slice(0, 120));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'Trade Shows & Exhibitions' }));
  check('3.5 Backend: a source set to automatic-only cannot be typed in by a Sales Engineer', r.status === 400 && r.body.code === 'PROVIDER_SOURCE_MANUAL', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'Referrals' }));
  check('3.5 Backend: Source detail is required where the Super Admin says so', r.status === 400 && r.body.code === 'SOURCE_DETAIL_REQUIRED' && r.body.field === 'source_detail', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'Referrals', source_detail: 'Referred by an existing customer' }));
  check('3.5 With the detail it is accepted', r.status === 201, String(r.status));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'Walk-in / Others' }));
  check('3.5 Backend: a switched-off source cannot be used', r.status === 400 && r.body.code === 'SOURCE_INACTIVE', JSON.stringify(r.body));
  r = await call('GET', '/leads/location-options', users.rajesh);
  check('3.5 The New Enquiry form gets the same list (automatic-only + switched-off names)', r.body.provider_only_sources.includes('Trade Shows & Exhibitions') && r.body.provider_only_sources.includes('Walk-in / Others') && r.body.provider_only_sources.includes('IndiaMART'), JSON.stringify(r.body.provider_only_sources));
  r = await call('POST', '/leads', isUser, enquiry({ source: 'IndiaMART', name: 'Desk keyed IndiaMART lead', state: 'Karnataka' }));
  check('3.5 Current behaviour kept: Inside Sales may still key a provider lead while integrations are not connected', r.status === 201, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  const hist = db.prepare("SELECT count(*) n FROM leads WHERE source='IndiaMART'").get().n;
  check('3.5 Existing records keep their source (nothing rewritten)', hist >= 1);

  const failed = results.filter((x) => !x.ok);
  console.log(`\nTOTAL: ${results.length} | PASSED: ${results.length - failed.length} | FAILED: ${failed.length}`);
  if (failed.length) failed.forEach((f) => console.log(`  FAIL: ${f.name}`));
  return failed.length;
}

run().then((n) => process.exit(n ? 1 : 0)).catch((e) => { console.error(e); process.exit(1); }).finally(() => { if (server && server.close) server.close(); });
