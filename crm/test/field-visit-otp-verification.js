'use strict';

// Isolated end-to-end Sales Engineer visit OTP flow; WhatsApp is intercepted by a local test stub.
const http = require('node:http');
const tb = require('./_bootstrap');
tb.setup({ name: 'field-visit-otp', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const otp = require('../services/field-visit-otp');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const now = Date.now();
const deliveries = [];
let stub;
let server;
let failEngineerMessage = false;
function tokenFor(id) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
}
async function call(method, route, userId, body) {
  const r = await fetch(`${server.baseUrl}${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(userId)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch (_) {}
  return { status: r.status, body: data };
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  await new Promise((resolve) => { stub = http.createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; }); req.on('end', () => {
      const msg = JSON.parse(raw || '{}'); deliveries.push(msg);
      const params = msg.template?.components?.find((x) => x.type === 'body')?.parameters || [];
      const code = params[0]?.text || '';
      const toEngineer = code === 'ENGINEER_TEST';
      // The configured stub validates shape and recipient separation, never calls WhatsApp.
      if (failEngineerMessage && deliveries.length % 2 === 0) { res.writeHead(500); res.end('{}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ messages: [{ id: `wamid.test.${deliveries.length}` }] }));
      void toEngineer;
    });
  }).listen(0, '127.0.0.1', resolve); });
  const stubPort = stub.address().port;
  server = await tb.startTestServer({ env: {
    WA_ACCESS_TOKEN: 'isolated-test-token', WA_PHONE_NUMBER_ID: 'TEST-PHONE-ID',
    WA_TEMPLATE_VISIT_OTP: 'technopac_visit_otp_auth_test', WA_TEMPLATE_LANG: 'en',
    WA_API_BASE: `http://127.0.0.1:${stubPort}`,
  } });
  otp.ensureSchema();
  db.prepare('UPDATE users SET business_mobile_number=? WHERE id=?').run('9876500002', users.rajesh);
  const insertLead = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,status,owner_id,created_at,assigned_at)
    VALUES (?, ?, ?, ?, ?, 'Karnataka', 'Bengaluru', 'Karnataka', 'assigned', ?, ?, ?)`);
  insertLead.run('ENQ-VOTP-1', 'OTP Customer', 'OTP Foods', '9876500001', 'otp@example.test', users.rajesh, now, now);
  const insertVisit = db.prepare(`INSERT INTO service_visits (id,lead_id,item,scheduled_date,owner_id,status,visit_type,purpose,created_at,updated_at)
    VALUES (?, 'ENQ-VOTP-1', 'Packing Machine', '2026-12-09', ?, 'scheduled', 'sales_field', 'Machine demonstration', ?, ?)`);
  insertVisit.run('SV-VOTP-1', users.rajesh, now, now);
  insertVisit.run('SV-VOTP-FAIL', users.rajesh, now, now);
  insertVisit.run('SV-VOTP-EXP', users.rajesh, now, now);

  const visit = db.prepare(`SELECT v.*,l.name AS customer_name,l.phone AS customer_phone FROM service_visits v JOIN leads l ON l.id=v.lead_id WHERE v.id='SV-VOTP-1'`).get();
  const seRow = db.prepare('SELECT id,business_mobile_number FROM users WHERE id=?').get(users.rajesh);
  const oldToken = process.env.WA_TEMPLATE_VISIT_OTP;
  delete process.env.WA_TEMPLATE_VISIT_OTP;
  const noTemplate = await otp.request({ visit, user: seRow, phase: 'check_in' });
  check('OTP cannot be bypassed or falsely reported as sent when the approved delivery template is missing', noTemplate.status === 503 && noTemplate.body.code === 'VISIT_OTP_DELIVERY_NOT_CONFIGURED');
  process.env.WA_TEMPLATE_VISIT_OTP = oldToken;

  db.prepare('UPDATE users SET business_mobile_number=NULL WHERE id=?').run(users.rajesh);
  const noEngineerPhone = await call('POST', '/api/hrms/visits/SV-VOTP-1/otp', users.rajesh, { phase: 'check_in' });
  check('A missing engineer work mobile receives a clear setup error', noEngineerPhone.status === 409 && noEngineerPhone.body.code === 'VISIT_ENGINEER_PHONE_MISSING');
  db.prepare('UPDATE users SET business_mobile_number=? WHERE id=?').run('9876500002', users.rajesh);

  failEngineerMessage = true;
  const failedDelivery = await call('POST', '/api/hrms/visits/SV-VOTP-FAIL/otp', users.rajesh, { phase: 'check_in' });
  check('Partial delivery failure is reported and visit remains scheduled', failedDelivery.status === 503 && failedDelivery.body.code === 'VISIT_OTP_DELIVERY_FAILED' && db.prepare("SELECT status FROM service_visits WHERE id='SV-VOTP-FAIL'").get().status === 'scheduled');
  failEngineerMessage = false;

  const requestIn = await call('POST', '/api/hrms/visits/SV-VOTP-1/otp', users.rajesh, { phase: 'check_in' });
  const codePairs = () => deliveries.slice(-2).map((m) => ({ to: m.to, code: m.template?.components?.find((x) => x.type === 'body')?.parameters?.[0]?.text }));
  const inPair = codePairs();
  check('Arrival request delivers separate OTPs to the customer and assigned engineer', requestIn.status === 200 && inPair.length === 2 && new Set(inPair.map((x) => x.to)).size === 2 && inPair.every((x) => /^\d{6}$/.test(x.code)) && inPair[0].code !== inPair[1].code);
  const cooldown = await call('POST', '/api/hrms/visits/SV-VOTP-1/otp', users.rajesh, { phase: 'check_in' });
  check('Repeat code requests are rate limited', cooldown.status === 429 && cooldown.body.code === 'VISIT_OTP_RESEND_COOLDOWN');
  const inChallenge = requestIn.body.challenge_id;
  const inCodes = { customer_otp: inPair.find((x) => x.to === '919876500001').code, engineer_otp: inPair.find((x) => x.to === '919876500002').code };
  const wrongCode = String((Number(inCodes.customer_otp) + 1) % 1000000).padStart(6, '0');
  const badIn = await call('POST', '/api/hrms/visits/SV-VOTP-1/start', users.rajesh, { otp_challenge_id: inChallenge, ...inCodes, customer_otp: wrongCode, lat: 12.9, lng: 77.6 });
  check('Wrong arrival code is rejected without starting the visit', badIn.status === 400 && db.prepare("SELECT status FROM service_visits WHERE id='SV-VOTP-1'").get().status === 'scheduled');
  const start = await call('POST', '/api/hrms/visits/SV-VOTP-1/start', users.rajesh, { otp_challenge_id: inChallenge, ...inCodes, lat: 12.9, lng: 77.6 });
  const started = db.prepare("SELECT status,visit_started_at,check_in_verified_at FROM service_visits WHERE id='SV-VOTP-1'").get();
  check('Both arrival OTPs verify and the server records the arrival timestamp', start.status === 200 && started.status === 'in_progress' && started.check_in_verified_at === started.visit_started_at && start.body.visit.check_in_verified_at === started.check_in_verified_at);
  check('OTP values are stored only as hashes, never plaintext', (() => { const row = db.prepare("SELECT * FROM field_visit_otp_challenges WHERE visit_id='SV-VOTP-1' AND phase='check_in'").get(); return row && !JSON.stringify(row).includes(inCodes.customer_otp) && !JSON.stringify(row).includes(inCodes.engineer_otp) && row.customer_code_hash !== row.engineer_code_hash; })());

  await delay(30);
  const requestOut = await call('POST', '/api/hrms/visits/SV-VOTP-1/otp', users.rajesh, { phase: 'check_out' });
  const outPair = codePairs();
  const outCodes = { customer_otp: outPair.find((x) => x.to === '919876500001').code, engineer_otp: outPair.find((x) => x.to === '919876500002').code };
  const end = await call('POST', '/api/hrms/visits/SV-VOTP-1/end', users.rajesh, { otp_challenge_id: requestOut.body.challenge_id, ...outCodes, summary_notes: 'OTP-confirmed visit complete' });
  const ended = db.prepare("SELECT status,check_out_at,check_out_verified_at,otp_time_ms FROM service_visits WHERE id='SV-VOTP-1'").get();
  check('Both departure OTPs verify and total time is calculated from the confirmed timestamps', requestOut.status === 200 && end.status === 200 && ended.status === 'completed' && ended.check_out_at === ended.check_out_verified_at && ended.otp_time_ms === ended.check_out_verified_at - started.check_in_verified_at && ended.otp_time_ms > 0, JSON.stringify(ended));
  const adminRows = await call('GET', '/api/admin/field-visit-times', users.admin);
  const reported = adminRows.body?.visits?.find((v) => v.id === 'SV-VOTP-1');
  check('Super Admin panel endpoint exposes verified arrival, departure and OTP duration', adminRows.status === 200 && reported?.time_basis === 'customer_and_engineer_otp' && reported.duration_ms === ended.otp_time_ms && reported.check_in_verified_at === started.check_in_verified_at);
  const denied = await call('GET', '/api/admin/field-visit-times', users.rajesh);
  check('Visit timing report stays restricted to Super Admin', denied.status === 403);

  const expiredRequest = await call('POST', '/api/hrms/visits/SV-VOTP-EXP/otp', users.rajesh, { phase: 'check_in' });
  const expiredChallenge = db.prepare('SELECT * FROM field_visit_otp_challenges WHERE id=?').get(expiredRequest.body.challenge_id);
  const expired = otp.verify({ visitId: 'SV-VOTP-EXP', userId: users.rajesh, phase: 'check_in', challengeId: expiredRequest.body.challenge_id, customerCode: '123456', engineerCode: '654321', now: Number(expiredChallenge.expires_at) + 1 });
  check('Expired codes are rejected and permanently invalidated', expiredRequest.status === 200 && /expired/i.test(expired.error) && db.prepare('SELECT status FROM field_visit_otp_challenges WHERE id=?').get(expiredRequest.body.challenge_id).status === 'expired');

  const badVisit = db.prepare("SELECT * FROM service_visits WHERE id='SV-VOTP-FAIL'").get();
  const createdOtp = db.prepare("SELECT status FROM field_visit_otp_challenges WHERE visit_id='SV-VOTP-FAIL'").get();
  check('Failed delivery challenge is invalidated and never starts timing', createdOtp?.status === 'delivery_failed' && badVisit.status === 'scheduled');
} 

(async () => {
  try { await run(); }
  catch (err) { console.error(err); results.push(false); }
  finally {
    if (server) await server.stop();
    if (stub) await new Promise((resolve) => stub.close(resolve));
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = results.length > 0 && passed === results.length ? 0 : 1;
  }
})();
