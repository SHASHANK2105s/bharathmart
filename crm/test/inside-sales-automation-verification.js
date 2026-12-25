'use strict';

// 18 Dec 2026 - Inside Sales automation approved by the owner:
//   1. a location the customer's PIN code settles is fixed by the CRM (no guessing: a contradiction stays with a person);
//   2. Google / Meta TEST leads never become enquiries; they are kept as dismissed records with the reason.
// Isolated database only (test/_bootstrap.js); nothing touches db/technopac.db, nothing is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-automation', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const { db, users } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const J = (v) => JSON.stringify(v);

(async () => {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const corr = require('../services/inside-sales-corrections');
  const fails = require('../services/enquiry-capture-failures');
  const ads = require('../services/ad-lead-connectors');
  require('../services/intake-workflow').ensureSchema(); corr.ensureSchema(); fails.list({ status: 'all' });
  const now = Date.now();
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, pincode, branch, source, product, status, owner_id, created_at, request_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'sales')");
  const add = (id, city, state, pin, owner = null) => L.run(id, `Buyer ${id}`, `Co ${id}`, `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, state, city, pin, state || null, 'Website', 'VFFS machine', owner ? 'assigned' : 'new', owner, now - 3600000);
  const lead = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);

  // ---------------------------------------------------------------- 1. the rule (what may be fixed)
  const rule = (city, state, pin) => corr.autoFixFor({ city, state, pincode: pin });
  check('rule: misspelt "Mysuuru" + Karnataka + PIN 570001 -> Mysuru, Karnataka', J(rule('Mysuuru', 'Karnataka', '570001')) === J({ city: 'Mysuru', state: 'Karnataka' }), J(rule('Mysuuru', 'Karnataka', '570001')));
  check('rule: blank city and state + PIN 570001 -> Mysuru, Karnataka', J(rule('', '', '570001')) === J({ city: 'Mysuru', state: 'Karnataka' }), J(rule('', '', '570001')));
  check('rule: a different real city (Hubballi) with a Mysuru PIN is NOT fixed (contradiction)', rule('Hubballi', 'Karnataka', '570001') === null, J(rule('Hubballi', 'Karnataka', '570001')));
  check('rule: a different town name (Nanjangud) is NOT replaced by the PIN city', rule('Nanjangud', 'Karnataka', '570001') === null, J(rule('Nanjangud', 'Karnataka', '570001')));
  check('rule: the state typed contradicts the PIN (Tamil Nadu vs Karnataka) -> NOT fixed', rule('Mysuuru', 'Tamil Nadu', '570001') === null, J(rule('Mysuuru', 'Tamil Nadu', '570001')));
  check('rule: no PIN code -> NOT fixed (nothing to confirm it)', rule('Mysuuru', 'Karnataka', '') === null, J(rule('Mysuuru', 'Karnataka', '')));
  check('rule: an unknown PIN code -> NOT fixed', rule('Mysuuru', 'Karnataka', '999999') === null, J(rule('Mysuuru', 'Karnataka', '999999')));
  check('rule: an already verified location needs no fix', rule('Mysuru', 'Karnataka', '570001') === null, J(rule('Mysuru', 'Karnataka', '570001')));

  // ---------------------------------------------------------------- 2. the background job
  add('ENQ-AF-1', 'Mysuuru', 'Karnataka', '570001');   // fixable
  add('ENQ-AF-2', '', '', '570001');                   // fixable (blank)
  add('ENQ-AF-3', 'Hubballi', 'Karnataka', '570001');  // contradiction - stays
  add('ENQ-AF-4', 'Mysuuru', 'Karnataka', null);       // no PIN - stays
  tb.checkInToday(db, [users.seKA]);
  const r1 = corr.runLocationAutoFix();
  const fixedIds = r1.fixed.map((f) => f.lead_id).sort();
  check('job: exactly the two PIN-confirmed enquiries are fixed', J(fixedIds) === J(['ENQ-AF-1', 'ENQ-AF-2']), J(r1));
  const a1 = lead('ENQ-AF-1'); const a2 = lead('ENQ-AF-2');
  check('job: the enquiry now has the verified city and state', a1.city === 'Mysuru' && a1.state === 'Karnataka' && a2.city === 'Mysuru' && a2.state === 'Karnataka', J({ a1: [a1.city, a1.state], a2: [a2.city, a2.state] }));
  const v1 = db.prepare("SELECT * FROM lead_location_verifications WHERE lead_id='ENQ-AF-1' ORDER BY id DESC LIMIT 1").get();
  check('job: the review is closed as verified BY THE CRM (no person), with the reason and the typed value kept', v1 && v1.status === 'verified' && v1.verified_by === null && /Corrected automatically: PIN code 570001 confirms Mysuru, Karnataka \(typed: Mysuuru, Karnataka\)/.test(v1.verification_reason || '') && v1.original_city === 'Mysuuru', J(v1));
  const au = db.prepare("SELECT * FROM audit_logs WHERE action='lead_location_auto_corrected' AND entity_id='ENQ-AF-1'").get();
  check('job: an audit entry "lead_location_auto_corrected" records before / after and method automatic', au && /"method":"automatic"/.test(au.details || au.detail || '') && /Mysuuru/.test(au.details || au.detail || ''), au && (au.details || au.detail));
  const p3 = db.prepare("SELECT status FROM lead_location_verifications WHERE lead_id='ENQ-AF-3' ORDER BY id DESC LIMIT 1").get();
  const p4 = db.prepare("SELECT status FROM lead_location_verifications WHERE lead_id='ENQ-AF-4' ORDER BY id DESC LIMIT 1").get();
  check('job: the contradiction and the no-PIN enquiry stay in the Inside Sales location queue', p3 && p3.status === 'pending' && p4 && p4.status === 'pending' && lead('ENQ-AF-3').city === 'Hubballi' && lead('ENQ-AF-4').city === 'Mysuuru', J({ p3, p4 }));
  check('job: after the fix the CRM tries assignment straight away (same path as a manual fix)', r1.fixed.every((f) => 'assigned' in f), J(r1.fixed));
  const r2 = corr.runLocationAutoFix();
  check('job: running again changes nothing (no repeat fix, no second audit)', r2.fixed.length === 0 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='lead_location_auto_corrected'").get().n === 2, J(r2));
  // An enquiry already owned by an engineer is fixed the same way, but its owner is never changed.
  add('ENQ-AF-5', 'Mysuuru', 'Karnataka', '570001', users.seKA);
  corr.runLocationAutoFix();
  check('job: an assigned enquiry gets the fixed city and keeps its engineer', lead('ENQ-AF-5').city === 'Mysuru' && lead('ENQ-AF-5').owner_id === users.seKA, J(lead('ENQ-AF-5')));
  // Switch off
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('inside_sales_location_auto_fix', '0', ?)").run(Date.now());
  add('ENQ-AF-6', 'Mysuuru', 'Karnataka', '570001');
  const r3 = corr.runLocationAutoFix();
  check('switch: with inside_sales_location_auto_fix = 0 nothing is fixed', r3.fixed.length === 0 && lead('ENQ-AF-6').city === 'Mysuuru', J(r3));
  db.prepare("DELETE FROM app_settings WHERE key='inside_sales_location_auto_fix'").run();
  // A person's "further checking" request is respected: the CRM never overrides it.
  const v6 = db.prepare("SELECT id FROM lead_location_verifications WHERE lead_id='ENQ-AF-6' AND status='pending'").get() || (corr.listLocationQueue({ role: 'admin', tier: 'super_admin', id: users.admin }), db.prepare("SELECT id FROM lead_location_verifications WHERE lead_id='ENQ-AF-6' AND status='pending'").get());
  db.prepare("UPDATE lead_location_verifications SET status='follow_up_requested' WHERE id=?").run(v6.id);
  corr.runLocationAutoFix();
  check('job: a location Inside Sales sent for further checking is left alone', lead('ENQ-AF-6').city === 'Mysuuru', lead('ENQ-AF-6').city);

  // ---------------------------------------------------------------- 3. ad test leads
  const G = (o) => ads.isTestLead(o, 'Google Ads'); const M = (f, src = 'Meta Lead Ads') => ads.isTestLead({ field_data: Object.entries(f).map(([name, v]) => ({ name, values: [v] })) }, src);
  const D = (k) => `<test lead: dummy data for ${k}>`;
  check('test lead: Google is_test on a Google Ads lead (and the stored mark of an older delivery) is recognised', G({ is_test: true }) && G({ notes: '[Google Ads test lead - sent from the lead form\'s "Send test data"]\nBudget: x' }));
  check('test lead: Meta Testing Tool data is recognised, with or without its test@fb.com e-mail', M({ full_name: D('full_name'), phone_number: D('phone_number') }) && M({ email: 'test@fb.com', full_name: D('full_name') }));
  // Genuine enquiries: never dismissed for how the name, contact or message looks.
  const genuine = {
    'is_test: false from Google': G({ is_test: false, name: 'Test User', phone: '9811100001' }),
    'name "Test Kumar", e-mail test@company.com (Google)': G({ name: 'Test Kumar', email: 'test@company.com' }),
    'name "Dummy Foods", repeated-digit phone (Meta)': M({ full_name: 'Dummy Foods', phone_number: '9999999999' }),
    'e-mail test@fb.com alone, real name (Meta)': M({ full_name: 'Ravi Kumar', email: 'test@fb.com' }),
    'dummy name but a genuine phone (Meta)': M({ full_name: D('full_name'), phone_number: '+919811100002' }),
    'dummy name but a genuine e-mail (Meta)': M({ full_name: D('full_name'), email: 'ravi@company.in' }),
    'dummy text only in a city / custom answer (Meta)': M({ full_name: 'Ravi', phone_number: '9811100003', city: D('city'), machine: D('machine') }),
    'dummy text for another field, or inside a longer name': M({ full_name: D('phone_number') }) || M({ full_name: `Ravi ${D('full_name')}` }),
    'customer typed the Google mark in an answer': G({ name: 'Ravi', notes: 'Message: [Google Ads test lead - sent from the lead form\'s "Send test data"]' }),
    'website form carrying is_test or dummy text': ads.isTestLead({ source: 'Website', is_test: true, name: 'Ravi' }) || ads.isTestLead({ source: 'Website', field_data: [{ name: 'full_name', values: [D('full_name')] }] }),
    'no source at all': ads.isTestLead({ is_test: true }),
    'message mentions a test run': G({ name: 'Ravi Kumar', notes: 'Wants a test run of the machine before buying' }),
  };
  for (const [what, dismissed] of Object.entries(genuine)) check(`genuine enquiry is never dismissed: ${what}`, dismissed === false);
  const insertFail = db.prepare(`INSERT INTO enquiry_capture_failures (source,external_lead_id,fingerprint,payload_json,failure_reason,status,created_at,updated_at) VALUES (?,?,?,?,?,'pending',?,?)`);
  insertFail.run('Google Ads', 'GA-OLD-TEST', 'fp-old-1', J({ name: 'Test User', state: 'California', notes: '[Google Ads test lead - sent from the lead form\'s "Send test data"]' }), 'State is outside the operating states', now, now);
  insertFail.run('Meta Lead Ads', 'META-OLD-TEST', 'fp-old-2', J({ field_data: [{ name: 'full_name', values: ['<test lead: dummy data for full_name>'] }] }), 'No phone', now, now);
  insertFail.run('Website', 'WEB-REAL', 'fp-old-3', J({ name: 'Real Buyer', state: 'Goa', phone: '9811100000' }), 'State is outside the operating states', now, now);
  insertFail.run('Meta Lead Ads', 'META-REAL-TESTNAME', 'fp-old-4', J({ name: 'Test Kumar', field_data: [{ name: 'full_name', values: ['Test Kumar'] }, { name: 'email', values: ['test@company.com'] }] }), 'State is outside the operating states', now, now);
  const d1 = fails.dismissTestCaptures();
  const row = (ext) => db.prepare('SELECT * FROM enquiry_capture_failures WHERE external_lead_id=?').get(ext);
  check('queue: the two waiting test leads are dismissed by the CRM with the reason', d1.dismissed === 2 && row('GA-OLD-TEST').status === 'dismissed' && /Google Ads test lead/.test(row('GA-OLD-TEST').resolution_note) && row('META-OLD-TEST').status === 'dismissed' && /Meta Lead Ads Testing Tool/.test(row('META-OLD-TEST').resolution_note) && row('GA-OLD-TEST').resolved_by === null, J(d1));
  check('queue: a real failed capture stays for Inside Sales', row('WEB-REAL').status === 'pending' && row('META-REAL-TESTNAME').status === 'pending');
  check('queue: dismissed test leads stay in the records (never deleted)', db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE status='dismissed'").get().n === 2);
  const notesBefore = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
  const rec = fails.recordFailure({ source: 'Google Ads', payload: { lead_id: 'GA-NEW-TEST', is_test: true, name: 'Test' }, reason: 'No phone' });
  check('new failure: a test lead arriving as a failure is stored as dismissed, and nobody gets an alert', rec.dismissed === true && db.prepare('SELECT status FROM enquiry_capture_failures WHERE id=?').get(rec.id).status === 'dismissed' && db.prepare('SELECT COUNT(*) n FROM notifications').get().n === notesBefore, J(rec));
  check('audit: every automatic dismissal is audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='capture_test_lead_dismissed'").get().n === 3);

  // ---------------------------------------------------------------- 4. the real server runs the job by itself
  add('ENQ-AF-7', 'Mysuuru', 'Karnataka', '570001');
  const server = await tb.startTestServer({ timeoutMs: 60000, env: { IS_AUTOMATION: '1', IS_AUTOMATION_FIRST_MS: '1500', IS_AUTOMATION_EVERY_MS: '600000' } });
  let ok = false; for (let i = 0; i < 40 && !ok; i++) { await new Promise((r) => setTimeout(r, 500)); ok = lead('ENQ-AF-7').city === 'Mysuru'; }
  check('server: the background job fixes a new PIN-confirmed location by itself (no one opens the queue)', ok, lead('ENQ-AF-7').city);
  tb.stopChild(server.child);

  const passed = results.filter(Boolean).length;
  console.log(`RESULT: ${passed}/${results.length} passed`);
  process.exitCode = passed === results.length ? 0 : 1;
})().catch((e) => { console.error('FAIL: harness execution -', e && e.stack || e); console.log(`RESULT: ${results.filter(Boolean).length}/${results.length + 1} passed`); process.exitCode = 1; });
