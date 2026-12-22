'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-field-visit-integration', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { getTodayKolkataISO, parseKolkataDateTime } = require('../services/hrms-geo');

const now = Date.now();
for (const [id, ownerId, state, name] of [
  ['SE-VISIT-LEAD', users.rajesh, 'Karnataka', 'Visit Customer'],
  ['SE-VISIT-PEER', users.priya, 'Tamil Nadu', 'Peer Visit Customer'],
]) {
  db.prepare(`INSERT INTO leads (id,name,company,state,branch,status,owner_id,created_at)
    VALUES (?,?,?, ?,?,'assigned',?,?)`).run(id, name, `${name} Pvt Ltd`, state, state, ownerId, now);
}

// 11 Dec 2026 (fixture aligned, not weakened): a Sales Engineer may book a sales field visit only after the customer's
// requirement is saved (services/customer-requirement.js, 409 otherwise). The assigned lead now carries a real saved
// requirement; the peer lead keeps none, and a separate check below confirms the gate still refuses a lead without one.
db.prepare(`INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)`)
  .run('SE-VISIT-LEAD', 'Turmeric powder, 500 g pouches', '30 pouches per minute', 'draft', now, now);
db.prepare(`INSERT INTO leads (id,name,company,state,branch,status,owner_id,created_at) VALUES (?,?,?,?,?,'assigned',?,?)`)
  .run('SE-VISIT-NOREQ', 'No Requirement Customer', 'No Requirement Customer Pvt Ltd', 'Karnataka', 'Karnataka', users.rajesh, now);

// Visit OTP (owner rule, still required): arrival and departure codes go by WhatsApp to the customer and the engineer.
// A local stub stands in for the WhatsApp API so the isolated test reads the delivered codes; nothing leaves the machine.
const CUSTOMER_PHONE = '9845011111'; const ENGINEER_PHONE = '9876500002';
db.prepare('UPDATE leads SET phone=? WHERE id=?').run(CUSTOMER_PHONE, 'SE-VISIT-LEAD');
db.prepare('UPDATE users SET business_mobile_number=? WHERE id=?').run(ENGINEER_PHONE, users.rajesh);
const otpDeliveries = []; let otpStub;

function cookie(userId) {
  return `tp_token=${jwt.sign({ id: userId }, tb.TEST_JWT_SECRET, { expiresIn: '1h' })}`;
}

async function api(baseUrl, path, { actor = users.rajesh, method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}/api/hrms${path}`, {
    method,
    headers: {
      Cookie: cookie(actor),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
}

async function run() {
  await new Promise((resolve) => { otpStub = http.createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; }); req.on('end', () => {
      const message = JSON.parse(raw || '{}');
      otpDeliveries.push({ to: String(message.to || ''), code: message.template?.components?.find((x) => x.type === 'body')?.parameters?.[0]?.text });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ messages: [{ id: `wamid.visit.${otpDeliveries.length}` }] }));
    });
  }).listen(0, '127.0.0.1', resolve); });
  const server = await tb.startTestServer({ env: { WA_ACCESS_TOKEN: 'isolated-test-token', WA_PHONE_NUMBER_ID: 'TEST-PHONE-ID',
    WA_TEMPLATE_VISIT_OTP: 'technopac_visit_otp_test', WA_TEMPLATE_LANG: 'en', WA_API_BASE: `http://127.0.0.1:${otpStub.address().port}` } });
  // Request real codes from the server and read them from the stub. The 30-second resend wait is simulated by moving the
  // previous request back in this isolated database only (the server rule is unchanged).
  const codes = async (visitId, phase) => {
    try { db.prepare('UPDATE field_visit_otp_challenges SET created_at = created_at - 31000 WHERE visit_id=? AND phase=?').run(visitId, phase); } catch (_) { /* table created on first request */ }
    const before = otpDeliveries.length;
    const r = await api(server.baseUrl, `/visits/${visitId}/otp`, { method: 'POST', body: { phase } });
    if (r.response.status !== 200) throw new Error(`OTP request failed: ${r.response.status} ${JSON.stringify(r.data)}`);
    const sent = otpDeliveries.slice(before);
    const pick = (tail) => (sent.filter((x) => x.to.endsWith(tail) && /^\d{6}$/.test(String(x.code || ''))).pop() || {}).code; // other customer messages (e.g. the visit thank-you) carry no code
    return { otp_challenge_id: r.data.challenge_id, customer_otp: pick(CUSTOMER_PHONE), engineer_otp: pick(ENGINEER_PHONE) };
  };
  const checks = [];
  const check = (name, condition, details = '') => {
    assert.ok(condition, `${name}${details ? `: ${details}` : ''}`);
    checks.push(name);
    console.log(`PASS: ${name}${details ? ` (${details})` : ''}`);
  };

  try {
    const visitDate = getTodayKolkataISO();
    const visitBody = { lead_id: 'SE-VISIT-LEAD', scheduled_date: visitDate, purpose: 'Plant requirements review', item: 'Filling line' };

    let result = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, lead_id: 'SE-VISIT-PEER' } });
    check('Peer lead visit scheduling is denied', result.response.status === 403);
    check('Denied peer scheduling writes no visit', db.prepare('SELECT count(*) AS n FROM service_visits WHERE lead_id=?').get('SE-VISIT-PEER').n === 0);

    result = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, scheduled_date: '2026-02-30' } });
    check('Invalid calendar date is rejected', result.response.status === 400);
    result = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, visit_type: 'installation' } });
    check('Unsupported legacy UI visit type is rejected with canonical validation', result.response.status === 400);
    result = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, visit_type: 'service' } });
    check('Sales Engineer cannot create a service visit', result.response.status === 403);

    result = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, lead_id: 'SE-VISIT-NOREQ' } });
    check('Visit booking is refused until the customer requirement is saved', result.response.status === 409, `status=${result.response.status}`);

    const concurrent = await Promise.all([
      api(server.baseUrl, '/visits', { method: 'POST', body: visitBody }),
      api(server.baseUrl, '/visits', { method: 'POST', body: visitBody }),
    ]);
    check('Concurrent duplicate scheduling resolves as create plus idempotent retry', concurrent.map((r) => r.response.status).sort().join(',') === '200,201');
    const firstVisit = concurrent.find((r) => r.response.status === 201).data.visit;
    check('Created visit links the assigned lead and owner', firstVisit.lead_id === 'SE-VISIT-LEAD' && firstVisit.owner_id === users.rajesh);
    check('Concurrent duplicate request leaves exactly one scheduled visit', db.prepare('SELECT count(*) AS n FROM service_visits WHERE lead_id=? AND purpose=?').get('SE-VISIT-LEAD', visitBody.purpose).n === 1);

    result = await api(server.baseUrl, `/visits/${firstVisit.id}`, { actor: users.priya, method: 'PATCH', body: { purpose: 'Unauthorized edit' } });
    check('Another salesperson cannot edit the visit', result.response.status === 403);
    result = await api(server.baseUrl, '/visits/NO-SUCH-VISIT', { method: 'PATCH', body: { purpose: 'Missing ID' } });
    check('Editing an unknown visit returns 404', result.response.status === 404);
    result = await api(server.baseUrl, `/visits/${firstVisit.id}`, { method: 'PATCH', body: { scheduled_date: '2026-02-30' } });
    check('Editing rejects an invalid calendar date', result.response.status === 400);
    const editedPurpose = 'Plant requirements review updated';
    result = await api(server.baseUrl, `/visits/${firstVisit.id}`, { method: 'PATCH', body: { scheduled_date: visitDate, visit_type: 'sales_field', purpose: editedPurpose } });
    check('Editing updates the existing visit in place', result.response.status === 200 && result.data.visit.id === firstVisit.id && result.data.visit.purpose === editedPurpose);
    check('Visit edit is recorded in existing history and audit log', db.prepare('SELECT json_extract(history,\'$[#-1].event\') AS event FROM service_visits WHERE id=?').get(firstVisit.id).event === 'edited' && db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='edit_field_visit' AND entity_id=?").get(firstVisit.id).n === 1);
    result = await api(server.baseUrl, `/visits/${firstVisit.id}`, { method: 'PATCH', body: { scheduled_date: visitDate, visit_type: 'sales_field', purpose: editedPurpose } });
    check('Duplicate edit submission is idempotent', result.response.status === 200 && result.data.unchanged === true && db.prepare('SELECT count(*) AS n FROM service_visits WHERE id=?').get(firstVisit.id).n === 1);

    result = await api(server.baseUrl, `/visits/${firstVisit.id}/start`, { actor: users.priya, method: 'POST', body: {} });
    check('Another salesperson cannot start the visit', result.response.status === 403);
    result = await api(server.baseUrl, `/visits/${firstVisit.id}/start`, { method: 'POST', body: { gps_lat: 12.9716, gps_lng: 77.5946 } });
    check('Starting without arrival codes is refused (OTP still required)', result.response.status === 400 && result.data.code === 'VISIT_OTP_INVALID', `status=${result.response.status}`);
    result = await api(server.baseUrl, `/visits/${firstVisit.id}/start`, { method: 'POST', body: { gps_lat: 12.9716, gps_lng: 77.5946, ...(await codes(firstVisit.id, 'check_in')) } });
    check('Assigned Sales Engineer starts visit with GPS snapshot', result.response.status === 200 && result.data.visit.status === 'in_progress', JSON.stringify({ status: result.response.status, data: result.data }).slice(0, 300));

    result = await api(server.baseUrl, `/visits/${firstVisit.id}/end`, { method: 'POST', body: { summary_notes: 'Incomplete follow-up payload', next_followup_notes: 'No date supplied' } });
    check('Follow-up notes without a follow-up date are rejected', result.response.status === 400 && db.prepare('SELECT status FROM service_visits WHERE id=?').get(firstVisit.id).status === 'in_progress');

    const followDate = getTodayKolkataISO(new Date(Date.now() + 3 * 86400000));
    const followAt = parseKolkataDateTime(followDate, '10:30');
    db.exec(`CREATE TRIGGER test_fail_visit_followup BEFORE INSERT ON tasks
      WHEN NEW.lead_id='SE-VISIT-LEAD' BEGIN SELECT RAISE(ABORT, 'forced follow-up failure'); END;`);
    const departureCodes = await codes(firstVisit.id, 'check_out');
    result = await api(server.baseUrl, `/visits/${firstVisit.id}/end`, {
      method: 'POST', body: { summary_notes: 'Requirements captured', next_followup_date: followDate, next_followup_time: '10:30', ...departureCodes },
    });
    check('Follow-up persistence failure returns an error', result.response.status === 500);
    check('Failed completion does not spend the departure codes (Batch 1)',
      db.prepare('SELECT status FROM field_visit_otp_challenges WHERE id=?').get(departureCodes.otp_challenge_id).status === 'pending');
    check('Failed completion transaction rolls visit, activity, and callback back',
      db.prepare('SELECT status FROM service_visits WHERE id=?').get(firstVisit.id).status === 'in_progress'
      && db.prepare("SELECT count(*) AS n FROM lead_actions WHERE lead_id=? AND notes LIKE '%HRMS Visit:%'").get('SE-VISIT-LEAD').n === 0
      && db.prepare('SELECT callback_at FROM leads WHERE id=?').get('SE-VISIT-LEAD').callback_at == null);
    db.exec('DROP TRIGGER test_fail_visit_followup');

    result = await api(server.baseUrl, `/visits/${firstVisit.id}/end`, {
      method: 'POST', body: { summary_notes: 'Requirements captured', next_followup_date: followDate, next_followup_time: '10:30', gps_lat: 12.9717, gps_lng: 77.5947, ...departureCodes },
    });
    check('Retry with the same unexpired codes completes after the failure is fixed (Batch 1)', result.response.status === 200, `status=${result.response.status} ${JSON.stringify(result.data).slice(0, 160)}`);
    check('Visit completion schedules follow-up through CRM task system', result.response.status === 200 && result.data.follow_up_scheduled === true);
    check('Codes used for a successful completion are marked used (single use kept)',
      db.prepare('SELECT status FROM field_visit_otp_challenges WHERE id=?').get(departureCodes.otp_challenge_id).status === 'verified');
    const task = db.prepare("SELECT * FROM tasks WHERE lead_id=? AND type='Follow-up Call' AND status='scheduled'").get('SE-VISIT-LEAD');
    check('Follow-up due timestamp uses Asia/Kolkata date/time and syncs lead callback', !!task && task.due_at === followAt && db.prepare('SELECT callback_at FROM leads WHERE id=?').get('SE-VISIT-LEAD').callback_at === followAt);
    check('Completion persists GPS, outcome, CRM activity, task, and audit',
      result.data.visit.status === 'completed'
      && result.data.visit.check_out_lat === 12.9717
      && result.data.visit.summary_notes === 'Requirements captured'
      && db.prepare("SELECT count(*) AS n FROM lead_actions WHERE lead_id=? AND notes LIKE ?").get('SE-VISIT-LEAD', `%[HRMS Visit: ${firstVisit.id}]%`).n === 1
      && db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='complete_field_visit' AND entity_id=?").get(firstVisit.id).n === 1);
    result = await api(server.baseUrl, `/visits/${firstVisit.id}/cancel`, { method: 'POST', body: { reason: 'Too late to cancel' } });
    check('Completed visit cannot be cancelled', result.response.status === 409 && db.prepare('SELECT status FROM service_visits WHERE id=?').get(firstVisit.id).status === 'completed');

    const second = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, purpose: 'Second plant visit' } });
    check('A second distinct visit on the same day is allowed', second.response.status === 201);
    const secondStart = await api(server.baseUrl, `/visits/${second.data.visit.id}/start`, { method: 'POST', body: { gps_lat: 12.9716, gps_lng: 77.5946, ...(await codes(second.data.visit.id, 'check_in')) } });
    if (secondStart.response.status !== 200) throw new Error(`Second visit start failed: ${secondStart.response.status} ${JSON.stringify(secondStart.data)}`);
    const secondCodes = await codes(second.data.visit.id, 'check_out');
    const wrong = await api(server.baseUrl, `/visits/${second.data.visit.id}/end`, { method: 'POST', body: { summary_notes: 'Second visit outcome', ...secondCodes, customer_otp: secondCodes.customer_otp === '000000' ? '111111' : '000000' } });
    check('A wrong departure code is refused and the attempt is still counted (Batch 1)', wrong.response.status === 400
      && db.prepare('SELECT attempts FROM field_visit_otp_challenges WHERE id=?').get(secondCodes.otp_challenge_id).attempts === 1
      && db.prepare('SELECT status FROM service_visits WHERE id=?').get(second.data.visit.id).status === 'in_progress');
    await api(server.baseUrl, `/visits/${second.data.visit.id}/end`, { method: 'POST', body: { summary_notes: 'Second visit outcome', gps_lat: 12.9717, gps_lng: 77.5947, ...secondCodes } });
    check('Same-day distinct visit is preserved as a distinct CRM customer activity',
      db.prepare("SELECT count(*) AS n FROM lead_actions WHERE lead_id=? AND type='visit' AND created_at >= ?").get('SE-VISIT-LEAD', now).n === 2);

    const cancelCreate = await api(server.baseUrl, '/visits', { method: 'POST', body: { ...visitBody, purpose: 'Cancel lifecycle visit' } });
    const cancelId = cancelCreate.data.visit.id;
    const cancelResults = await Promise.all([
      api(server.baseUrl, `/visits/${cancelId}/cancel`, { method: 'POST', body: { reason: 'Customer requested reschedule' } }),
      api(server.baseUrl, `/visits/${cancelId}/cancel`, { method: 'POST', body: { reason: 'Customer requested reschedule' } }),
    ]);
    check('Concurrent cancellation requests persist one terminal cancellation', cancelResults.every((r) => r.response.status === 200) && db.prepare('SELECT status FROM service_visits WHERE id=?').get(cancelId).status === 'cancelled');
    check('Cancellation reason and audit history are persisted', JSON.parse(db.prepare('SELECT history FROM service_visits WHERE id=?').get(cancelId).history).some((event) => event.event === 'cancelled' && event.reason === 'Customer requested reschedule') && db.prepare("SELECT count(*) AS n FROM audit_logs WHERE action='cancel_field_visit' AND entity_id=?").get(cancelId).n === 1);
    check('Cancelled visit cannot be started', (await api(server.baseUrl, `/visits/${cancelId}/start`, { method: 'POST', body: {} })).response.status === 409);

    result = await api(server.baseUrl, `/visits/${firstVisit.id}/end`, { method: 'POST', body: { next_followup_at: 'invalid' } });
    check('Duplicate completion is idempotent and does not duplicate the scheduled follow-up', result.response.status === 200 && result.data.already_completed && db.prepare('SELECT count(*) AS n FROM tasks WHERE lead_id=?').get('SE-VISIT-LEAD').n === 1);
    console.log(JSON.stringify(tb.summary({ checks: checks.length, checkNames: checks, ok: true }), null, 2));
  } finally {
    await tb.stopChild(server.child);
    if (otpStub) await new Promise((resolve) => otpStub.close(resolve));
  }
}

run().catch((err) => {
  console.error(err.stack || err);
  process.exitCode = 1;
});
