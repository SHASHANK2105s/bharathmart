'use strict';

// Sales Engineer Batch 1 (11 Dec 2026): functional corrections, checked against the API on an isolated database.
// New Enquiry (verified city, coverage, PIN, provider sources, duplicates, unauthorised self-assignment), enquiries
// outside coverage, wrong-number status, check-in enforcement for calling, call logging / call-back validation.
// No real messages: SMTP and WhatsApp are blank in the test server.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-batch1-corrections', isolate: true });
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
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const setAttendance = (id, status) => {
  db.prepare('DELETE FROM attendance WHERE user_id=? AND work_date=?').run(id, today());
  if (status) db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, ?, ?, '[]')").run(id, today(), Date.now(), status, Date.now());
};
const callCount = (leadId) => db.prepare("SELECT count(*) AS n FROM lead_actions WHERE lead_id=? AND type='call'").get(leadId).n;
const enquiry = (extra = {}) => ({ name: 'Batch One Foods', phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'Walk-in / Manual Entry', request_type: 'sales', product: 'Processing Machine', state: 'Karnataka', city: 'Bengaluru', ...extra });

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const addCatalog = db.prepare(`INSERT INTO product_price_list(product_code,product_name,category,transaction_type,base_selling_price,is_active,created_at) VALUES(?,?,?,'machine_quotation',100000,1,?)`);
  addCatalog.run('B1-PR-1', 'Batch1 Processing Machine', 'Processing Machine', now);
  addCatalog.run('B1-FL-1', 'Batch1 Filling Machine', 'Filling Machine', now);
  const coverage = require('../services/sales-engineer-coverage'); coverage.ensureSchema();
  // Only three Sales Engineers take part: Rajesh (Karnataka, all products), Priya (Tamil Nadu, all products) and the
  // Karnataka SE (Karnataka, Processing Machine only, used for the product-coverage case).
  db.prepare("UPDATE users SET is_active=0 WHERE tier='sales_engineer' AND id NOT IN (?,?,?)").run(users.rajesh, users.priya, users.seKA);
  coverage.validateAndSave(users.rajesh, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  coverage.validateAndSave(users.priya, { states: [{ state: 'Tamil Nadu', all_cities: true }], product_families: [], all_products: true });
  coverage.validateAndSave(users.seKA, { states: [{ state: 'Karnataka', all_cities: true }], product_families: ['Processing Machine'], all_products: false });
  const isUser = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Batch1 Inside Sales','inside.batch1@example.invalid','x','staff','inside_sales','all_india',NULL,NULL,1,0,'Active',?)`).run(now).lastInsertRowid;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ---- New Enquiry ------------------------------------------------------------------------------------------------
  let r = await call('GET', '/leads/location-options', users.rajesh);
  check('New Enquiry: verified city list is available to the Sales Engineer', r.status === 200 && (r.body.cities_by_state.Karnataka || []).includes('Bengaluru') && r.body.provider_only_sources.includes('IndiaMART'), String(r.status));

  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Karnataka', city: 'Bengaluru', product: 'Processing Machine' });
  check('Eligibility check: not checked in is reported before saving', r.status === 200 && r.body.eligible === false && r.body.field === 'attendance' && /not checked in/i.test(r.body.reason), JSON.stringify(r.body));
  let before = db.prepare('SELECT count(*) AS n FROM leads').get().n;
  r = await call('POST', '/leads', users.rajesh, enquiry());
  check('New Enquiry while not checked in is refused with the real reason and nothing is saved', r.status === 400 && /not checked in/i.test(r.body.error) && db.prepare('SELECT count(*) AS n FROM leads').get().n === before, JSON.stringify(r.body));

  tb.checkInToday(db, [users.rajesh, users.priya, users.seKA]);
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Karnataka', city: 'Bengaluru', product: 'Processing Machine' });
  check('Eligibility check: covered, verified and checked in = eligible', r.status === 200 && r.body.eligible === true && r.body.location.verified === true, JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Karnataka', city: '' });
  check('Eligibility check: missing city points at the city field', r.body.eligible === false && r.body.field === 'city' && /city/i.test(r.body.reason), JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Karnataka', city: 'Atlantis Nagar' });
  check('Eligibility check: unverified city points at the city field', r.body.eligible === false && r.body.field === 'city' && /not a verified city/i.test(r.body.reason), JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Tamil Nadu', city: 'Chennai' });
  check('Eligibility check: state outside coverage is explained', r.body.eligible === false && r.body.field === 'coverage' && /does not include Tamil Nadu/i.test(r.body.reason), JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.seKA, { state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' });
  check('Eligibility check: product outside coverage points at the product field', r.body.eligible === false && r.body.field === 'product', JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.rajesh, { state: 'Tamil Nadu', pincode: '560001' });
  check('Eligibility check: PIN code in another state points at the PIN field', r.body.eligible === false && r.body.field === 'pincode', JSON.stringify(r.body));
  r = await call('POST', '/leads/self-assign-check', users.admin, { state: 'Karnataka', city: 'Bengaluru' });
  check('Eligibility check does not apply to other roles', r.status === 200 && r.body.applies === false);

  const good = enquiry({ name: 'Batch One Valid Customer' });
  r = await call('POST', '/leads', users.rajesh, good);
  const created = r.body || {};
  const row = created.id ? db.prepare('SELECT * FROM leads WHERE id=?').get(created.id) : null;
  check('Valid New Enquiry is created, saved and assigned to the Sales Engineer', r.status === 201 && row && Number(row.owner_id) === Number(users.rajesh) && row.status === 'assigned' && row.city === 'Bengaluru', JSON.stringify(r.body).slice(0, 200));
  r = await call('GET', '/leads', users.rajesh);
  const list = Array.isArray(r.body) ? r.body : (r.body && (r.body.leads || r.body.items)) || [];
  check('The new enquiry appears in the Sales Engineer’s own list', list.some((l) => l.id === created.id), `count=${list.length}`);

  before = db.prepare('SELECT count(*) AS n FROM leads').get().n;
  r = await call('POST', '/leads', users.rajesh, enquiry({ city: '' }));
  check('Missing city is refused with the city reason; nothing saved', r.status === 400 && /city/i.test(r.body.error) && db.prepare('SELECT count(*) AS n FROM leads').get().n === before, JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ city: 'Atlantis Nagar' }));
  check('Unverified city is refused with the verified-city reason', r.status === 400 && /not a verified city/i.test(r.body.error), JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ state: 'Tamil Nadu', city: '', pincode: '560001' }));
  check('State and PIN code mismatch is refused', r.status === 400 && /PIN code/i.test(r.body.error), JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ state: 'Tamil Nadu', city: 'Chennai' }));
  check('Enquiry outside the territory is refused for self-assignment with the coverage reason; nothing saved', r.status === 400 && /does not include Tamil Nadu/i.test(r.body.error) && db.prepare('SELECT count(*) AS n FROM leads').get().n === before, JSON.stringify(r.body));
  r = await call('POST', '/leads', users.seKA, enquiry({ product: 'Filling Machine' }));
  check('Enquiry outside machine coverage is refused with the product reason', r.status === 400 && /product coverage/i.test(r.body.error), JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ owner_id: users.priya }));
  check('A Sales Engineer cannot assign an enquiry to someone else', r.status === 403, JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'IndiaMART' }));
  check('A hand-entered enquiry cannot be labelled as an IndiaMART provider lead', r.status === 400 && r.body.code === 'PROVIDER_SOURCE_MANUAL' && r.body.field === 'source', JSON.stringify(r.body));
  r = await call('POST', '/leads', users.rajesh, enquiry({ source: 'Referrals', source_detail: 'Found us on IndiaMART' }));
  check('The platform can still be named in Source detail with a manual source', r.status === 201, JSON.stringify(r.body).slice(0, 160));
  r = await call('POST', '/leads', users.admin, enquiry({ source: 'IndiaMART', name: 'Admin import check' }));
  check('The provider-source rule applies to Sales Engineers only (other roles unchanged)', !(r.body && r.body.code === 'PROVIDER_SOURCE_MANUAL'), `status=${r.status}`);

  const dupBody = enquiry({ name: 'Double Click Customer' });
  const both = await Promise.all([call('POST', '/leads', users.rajesh, dupBody), call('POST', '/leads', users.rajesh, dupBody)]);
  check('Two identical submissions create one enquiry (second is refused as a duplicate)', both.map((x) => x.status).sort().join(',') === '201,409'
    && db.prepare('SELECT count(*) AS n FROM leads WHERE phone=?').get(dupBody.phone).n === 1, both.map((x) => x.status).join(','));

  // ---- Outside coverage: existing central route (source Phone Call) ----------------------------------------------
  r = await call('POST', '/leads', users.rajesh, enquiry({ name: 'Chennai Phone Customer', source: 'Phone Call', state: 'Tamil Nadu', city: 'Chennai' }));
  const central = r.body && r.body.id ? db.prepare('SELECT * FROM leads WHERE id=?').get(r.body.id) : null;
  check('Existing route: a Phone Call enquiry outside coverage is assigned centrally to the covering engineer', r.status === 201 && central && Number(central.owner_id) === Number(users.priya), JSON.stringify(r.body).slice(0, 200));
  r = central ? await call('GET', `/leads/${central.id}`, users.rajesh) : { status: 0 };
  check('The submitting engineer gets no access to the other territory’s enquiry', [403, 404].includes(r.status), String(r.status));

  // ---- Check-in enforcement for calling ---------------------------------------------------------------------------
  const L = created.id;
  const logBody = { direction: 'Outgoing', disposition: 'no_answer', remarks: 'Batch1 check' };
  setAttendance(users.rajesh, null);
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, logBody);
  check('Not checked in: direct API call log is refused (423) and nothing is written', r.status === 423 && r.body.code === 'SE_NOT_CHECKED_IN' && r.body.work_state === 'not_started' && callCount(L) === 0, JSON.stringify(r.body));
  setAttendance(users.rajesh, 'checked_out');
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, logBody);
  check('Checked out: call log is refused', r.status === 423 && r.body.work_state === 'checked_out' && callCount(L) === 0, JSON.stringify(r.body));
  setAttendance(users.rajesh, 'on_break');
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, logBody);
  check('On break: call log is refused', r.status === 423 && r.body.work_state === 'on_break' && callCount(L) === 0, JSON.stringify(r.body));
  r = await call('PATCH', `/leads/${L}/disposition`, users.rajesh, { disposition: 'no_answer' });
  check('On break: the older disposition endpoint is refused too', r.status === 423, String(r.status));
  r = await call('POST', '/telephony/click-to-call', users.rajesh, { lead_id: L });
  check('On break: click-to-call is refused', r.status === 423, String(r.status));
  r = await call('GET', `/leads/${L}`, users.rajesh);
  check('Reading the customer stays allowed while not working', r.status === 200, String(r.status));
  setAttendance(users.rajesh, 'checked_in');
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(users.rajesh);
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, logBody);
  check('Checked in and active: the call is saved once', r.status < 300 && callCount(L) === 1, `status=${r.status}`);
  db.prepare('UPDATE users SET is_active=0 WHERE id=?').run(users.seKA);
  r = await call('POST', `/leads/${L}/call-log`, users.seKA, logBody);
  check('Inactive account: refused at sign-in level', [401, 403].includes(r.status), String(r.status));
  db.prepare('UPDATE users SET is_active=1 WHERE id=?').run(users.seKA);

  // ---- Call logging rules -------------------------------------------------------------------------------------------
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'callback', remarks: 'Past', callback_at: new Date(Date.now() - 3600000).toISOString() });
  check('Call-back in the past is refused; no call written', r.status === 400 && callCount(L) === 1, JSON.stringify(r.body));
  const future = new Date(Date.now() + 2 * 86400000).toISOString();
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'callback', remarks: 'Customer asked for Thursday', callback_at: future });
  const task = db.prepare("SELECT * FROM tasks WHERE lead_id=? AND status='scheduled' ORDER BY rowid DESC").get(L);
  const lastCall = db.prepare("SELECT notes FROM lead_actions WHERE lead_id=? AND type='call' ORDER BY id DESC").get(L);
  check('Call-back in the future is saved, a follow-up task is scheduled and the remark is kept', r.status < 300 && task && Math.abs(Number(task.due_at) - Date.parse(future)) < 1000 && /Customer asked for Thursday/.test(lastCall.notes), JSON.stringify(r.body).slice(0, 160));
  r = await call('POST', `/leads/${L}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'interested', remarks: 'Connected, wants details later' });
  check('A connected call is saved without any technical requirement', r.status < 300 && callCount(L) === 3, `status=${r.status}`);

  // ---- Wrong number -------------------------------------------------------------------------------------------------
  const wn = await call('POST', '/leads', users.rajesh, enquiry({ name: 'Wrong Number Customer', phone: '9876500011' }));
  const W = wn.body.id;
  r = await call('POST', `/leads/${W}/call-log`, users.rajesh, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Person said wrong number' });
  const wl = db.prepare('SELECT * FROM leads WHERE id=?').get(W);
  const act = db.prepare("SELECT metadata FROM lead_activity_events WHERE lead_id=? ORDER BY id DESC LIMIT 1").get(W);
  check('Wrong number keeps the enquiry open with its original phone and call history', // 18 Dec 2026 (owner decision D4): a wrong number is not a contact, so the stage stays where it was.
    r.status < 300 && !['contacted', 'lost', 'won'].includes(wl.status) && wl.disposition === 'wrong_number' && wl.phone === '9876500011' && callCount(W) === 1 && Number(wl.owner_id) === Number(users.rajesh), `${wl.status} ${wl.phone}`);
  check('Wrong number is flagged in the activity record', !!act && JSON.parse(act.metadata || '{}').phone_invalid === true);
  const eng = require('../routes/leads').getLeadEngagementState(wl);
  check('Status shown is "Number to verify", not Lost / Closed / Archived', eng.code === 'NUMBER_TO_VERIFY' && !/lost|closed|archiv/i.test(`${eng.label} ${eng.nextAction}`), JSON.stringify(eng));
  setAttendance(isUser, 'checked_in');
  r = await call('PATCH', `/enquiry-desk/leads/${W}/customer-details`, isUser, { changes: { phone: '9876500022' }, reason: 'Customer e-mailed the correct number', source: 'email' });
  const corr = db.prepare('SELECT * FROM lead_customer_corrections WHERE lead_id=? AND field_name=?').get(W, 'phone');
  check('Existing Inside Sales correction updates the number with a reason and keeps the old number in history', r.status === 200 && db.prepare('SELECT phone FROM leads WHERE id=?').get(W).phone === '9876500022' && corr && corr.previous_value === '9876500011', JSON.stringify(r.body));

  const failed = results.filter((x) => !x.ok);
  console.log(`\nTOTAL: ${results.length} | PASSED: ${results.length - failed.length} | FAILED: ${failed.length}`);
  if (failed.length) failed.forEach((f) => console.log(`  FAIL: ${f.name}`));
  return failed.length;
}

run().then((n) => process.exit(n ? 1 : 0)).catch((e) => { console.error(e); process.exit(1); });
