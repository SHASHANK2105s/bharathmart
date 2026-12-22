'use strict';

// 11 Dec 2026 owner decision: failed captures without a verified operating state go to a central review queue that
// every Inside Sales user can see (minimal details only). Location is confirmed with a reason (audited, originals kept),
// then the capture is retried through the normal capture + shared assignment. Unverifiable input leaves it pending.
// Isolated database only (test/_bootstrap.js); nothing touches db/technopac.db.
const tb = require('./_bootstrap');
tb.setup({ name: 'failed-capture-central-queue', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const failures = require('../services/enquiry-capture-failures');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, path, uid, body) { const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data }; }
const row = (id) => db.prepare('SELECT * FROM enquiry_capture_failures WHERE id=?').get(id);
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const mkInside = (email, state, scope = 'state_wise') => db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,'x','staff','inside_sales',?,?,?,1,0,'Active',?)`).run(`Inside ${state}`, email, scope, state, state, now).lastInsertRowid;
  const insideKA = mkInside('inside-central-ka@technopac.test', 'Karnataka');
  const insideTN = mkInside('inside-central-tn@technopac.test', 'Tamil Nadu');
  // The Karnataka Sales Engineer covers all of Karnataka and is checked in today: the normal rule can choose them.
  require('../services/sales-engineer-coverage').validateAndSave(users.seKA, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(users.seKA, today(), now, now);

  const app = express(); app.use(express.json({ limit: '2mb' })); app.use(cookieParser());
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/enquiry-desk', require('../routes/enquiry-desk'));
  server = http.createServer(app); await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); server.baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Synthetic failures: missing state, unsupported state, and a normal Tamil Nadu failure.
  const noState = failures.recordFailure({ source: 'IndiaMART', reason: 'Temporary capture error', payload: { external_lead_id: 'CQ-NOSTATE-1', name: 'Central Buyer', company: 'Central Foods Pvt Ltd', phone: '9811100001', email: 'buyer@central.test', city: 'Bengaluru', pincode: '560001', product: 'Pouch Packing Machine' } }).id;
  const badState = failures.recordFailure({ source: 'Website', reason: 'state is not a supported Technopac operating state', payload: { external_lead_id: 'CQ-BADSTATE-1', name: 'Atlantis Buyer', phone: '9811100002', state: 'Atlantis', city: 'Somewhere', product: 'Filling Machine' } }).id;
  const tnRow = failures.recordFailure({ source: 'Website', reason: 'Temporary capture error', payload: { external_lead_id: 'CQ-TN-1', name: 'TN Buyer', phone: '9811100003', state: 'Tamil Nadu', city: 'Chennai', product: 'Filling Machine' } }).id;
  const dupRow = failures.recordFailure({ source: 'IndiaMART', reason: 'Temporary capture error', payload: { external_lead_id: 'CQ-NOSTATE-DUP', name: 'Central Buyer', company: 'Central Foods Pvt Ltd', phone: '9811100001', city: 'Bengaluru', product: 'Pouch Packing Machine' } }).id;

  check('missing-state and unsupported-state rows are central; Tamil Nadu row is not', failures.isCentral({ payload: JSON.parse(row(noState).payload_json) }) && failures.isCentral({ payload: JSON.parse(row(badState).payload_json) }) && !failures.isCentral({ payload: JSON.parse(row(tnRow).payload_json) }));
  const noteFor = (uid, id) => db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND entity_id=?").get(uid, `capture-failure:${id}:${uid}`).n;
  check('central failure alerts every Inside Sales user (both states)', noteFor(insideKA, noState) === 1 && noteFor(insideTN, noState) === 1);
  check('state failure alerts only that state\'s Inside Sales', noteFor(insideTN, tnRow) === 1 && noteFor(insideKA, tnRow) === 0);

  const kaList = await api('GET', '/enquiry-desk/failed-captures?status=pending', insideKA);
  const kaIds = (kaList.body?.items || []).map((x) => x.id);
  check('Karnataka Inside Sales sees the central rows', kaList.status === 200 && kaIds.includes(noState) && kaIds.includes(badState));
  check('Karnataka Inside Sales does not see the Tamil Nadu failure', !kaIds.includes(tnRow));
  const tnIds = ((await api('GET', '/enquiry-desk/failed-captures?status=pending', insideTN)).body?.items || []).map((x) => x.id);
  check('Tamil Nadu Inside Sales also sees the central rows', tnIds.includes(noState) && tnIds.includes(tnRow));
  // The desk summary figure "Failed captures" must agree with the queue (central rows included), 11 Dec 2026.
  const kaReport = await api('GET', '/enquiry-desk/reports', insideKA);
  const kaPending = (kaList.body?.items || []).filter((x) => ['pending', 'failed', 'retrying'].includes(x.status)).length;
  check('desk "Failed captures" figure counts the central rows, same as the queue', kaReport.status === 200 && kaReport.body.kpis.failed_captures === kaPending, `${kaReport.status} kpi=${kaReport.body?.kpis?.failed_captures} queue=${kaPending}`);
  const minimal = (kaList.body?.items || []).find((x) => x.id === noState);
  check('central row shows minimal details only (masked phone, no e-mail)', !!minimal && minimal.central === true && minimal.payload.phone_masked === 'xxxxxx0001' && minimal.payload.email === undefined && minimal.payload.phone === undefined && minimal.payload.city === 'Bengaluru' && minimal.payload.pincode === '560001', JSON.stringify(minimal?.payload));
  const adminRow = ((await api('GET', '/enquiry-desk/failed-captures?status=pending', users.admin)).body?.items || []).find((x) => x.id === noState);
  check('Super Admin keeps the full payload for audit', !!adminRow && adminRow.payload.email === 'buyer@central.test' && adminRow.central === true);
  check('Sales Engineer cannot open the failed-capture queue', (await api('GET', '/enquiry-desk/failed-captures', users.seKA)).status === 403);

  const desk = require('../services/enquiry-desk').buildDesk(db.prepare('SELECT * FROM users WHERE id=?').get(insideKA), { queue: 'failed' });
  const deskRow = (desk.queues?.failed || desk.items || []).find((x) => x.failure_id === noState);
  check('Inside Sales desk lists the central row with a Verify location action', !!deskRow && deskRow.needs_location === true && deskRow.payload.email === undefined);

  // Location cannot be set through plain retry by Inside Sales (no reason/audit there).
  const sneaky = await api('POST', `/enquiry-desk/failed-captures/${noState}/retry`, insideKA, { payload: { state: 'Karnataka', city: 'Bengaluru' } });
  check('plain retry cannot set a location on a central row', sneaky.status === 400 && sneaky.body?.code === 'LOCATION_VERIFICATION_REQUIRED');

  // Stays-pending cases.
  const before = row(noState);
  const r1 = await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Bengaluru', reason: '' });
  const r2 = await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Atlantis', city: 'Bengaluru', reason: 'Buyer profile says so' });
  const r3 = await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Unverifiedville', reason: 'Buyer profile says so' });
  const r4 = await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Chennai', reason: 'Buyer profile says so' });
  check('no reason -> refused', r1.status === 400, String(r1.status));
  check('non-operating state -> refused', r2.status === 400, String(r2.status));
  check('city not in the verified list -> refused (no guessing)', r3.status === 400, String(r3.status));
  check('city from another state -> refused', r4.status === 400, String(r4.status));
  const after = row(noState);
  check('refused attempts leave the capture pending and unchanged', after.status === 'pending' && after.payload_json === before.payload_json && after.attempts === before.attempts);
  check('no lead was created by refused attempts', db.prepare("SELECT COUNT(*) n FROM leads WHERE external_lead_id='CQ-NOSTATE-1'").get().n === 0);
  check('Sales Engineer cannot verify a capture location', (await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, users.seKA, { state: 'Karnataka', city: 'Bengaluru', reason: 'not allowed' })).status === 403);
  check('a capture that already has a state is not a central verification', (await api('POST', `/enquiry-desk/failed-captures/${tnRow}/verify-location`, insideTN, { state: 'Tamil Nadu', city: 'Chennai', reason: 'already has a state' })).status === 409);

  // Success case.
  const ok = await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Bengaluru', reason: 'Confirmed on the IndiaMART buyer profile' });
  const lead = ok.body?.lead_id ? db.prepare('SELECT * FROM leads WHERE id=?').get(ok.body.lead_id) : null;
  check('verified capture is retried and creates the enquiry', ok.status === 200 && ok.body.resolved === true && !!lead, JSON.stringify(ok.body).slice(0, 200));
  check('enquiry carries the verified state and city', !!lead && lead.state === 'Karnataka' && /bengaluru/i.test(lead.city || ''));
  check('normal shared assignment chose the eligible, checked-in Sales Engineer', !!lead && Number(lead.owner_id) === Number(users.seKA), `owner=${lead?.owner_id}`);
  const done = row(noState); const kept = JSON.parse(done.payload_json);
  check('capture resolved with attempts recorded', done.status === 'resolved' && done.attempts === 1 && done.resolved_lead_id === ok.body.lead_id);
  check('original location values are preserved', kept._original_location && kept._original_location.state === null && kept._original_location.city === 'Bengaluru' && kept._original_location.pincode === '560001');
  check('verification reason and actor are stored', kept._location_verified && kept._location_verified.by === insideKA && /IndiaMART buyer profile/.test(kept._location_verified.reason));
  const aud = db.prepare("SELECT * FROM audit_logs WHERE action='capture_location_verified' AND entity_id=?").get(String(noState));
  check('location verification is in the audit log', !!aud && Number(aud.user_id ?? aud.actor_id) === Number(insideKA), JSON.stringify(aud || {}).slice(0, 160));
  check('resolved capture cannot be verified again', (await api('POST', `/enquiry-desk/failed-captures/${noState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Bengaluru', reason: 'second attempt' })).status === 409);

  // Duplicate protection on the second capture of the same buyer.
  const leadsBefore = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
  const dup = await api('POST', `/enquiry-desk/failed-captures/${dupRow}/verify-location`, insideTN, { state: 'Karnataka', city: 'Bengaluru', reason: 'Same buyer confirmed on profile' });
  // 11 Dec 2026 (owner-approved duplicate review): a second submission from the same buyer for the same machine is no
  // longer merged into the open enquiry. It is kept as its own record and held for Inside Sales review before assignment.
  const dupLead = dup.body && dup.body.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(dup.body.lead_id) : null;
  check('verified duplicate capture is kept and held for duplicate review (not merged, not assigned)', dup.status === 200 && db.prepare('SELECT COUNT(*) n FROM leads').get().n === leadsBefore + 1
    && dupLead && Number(dupLead.duplicate_hold) === 1 && dupLead.owner_id == null && dupLead.duplicate_of === ok.body.lead_id, JSON.stringify(dup.body).slice(0, 160));

  // Nobody eligible: the capture is created, and the enquiry waits unassigned with a reason (not guessed).
  db.prepare("UPDATE attendance SET status='checked_out' WHERE user_id=?").run(users.seKA);
  const ok2 = await api('POST', `/enquiry-desk/failed-captures/${badState}/verify-location`, insideKA, { state: 'Karnataka', city: 'Mysuru', reason: 'Customer confirmed on a call to the sales line' });
  const lead2 = ok2.body?.lead_id ? db.prepare('SELECT * FROM leads WHERE id=?').get(ok2.body.lead_id) : null;
  check('unsupported-state capture verified to a real state is captured', ok2.status === 200 && !!lead2 && lead2.state === 'Karnataka', JSON.stringify(ok2.body).slice(0, 200));
  check('with no available Sales Engineer it stays unassigned with a reason', !!lead2 && !lead2.owner_id && !!(lead2.assign_reason || lead2.assignment_failure_reason || ''), `owner=${lead2?.owner_id} reason=${lead2?.assign_reason}`);
  check('original unsupported state is preserved', JSON.parse(row(badState).payload_json)._original_location?.state === 'Atlantis');
}

run().catch((e) => { check('suite ran without crashing', false, e.stack); }).finally(() => {
  if (server) server.close();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  tb.teardown && tb.teardown();
  process.exit(passed === results.length ? 0 : 1);
});
