const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const http = require('http');

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-email-meeting-actions', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const actions = require('../routes/actions');
const tasks = require('../routes/tasks');
const { RESPONSES } = require('../services/customer-response');

const results = [];
let server;
let baseUrl;

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name}${detail ? ` — ${detail}` : ''}`);
}

function token(userId) {
  const user = db.prepare(`
    SELECT id, name, email, role, tier, access_scope, state, branch, branch_id
    FROM users WHERE id = ?
  `).get(userId);
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

async function request(userId, method, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Cookie: `tp_token=${token(userId)}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await response.text();
  let data = {};
  try { data = JSON.parse(raw); } catch (_) { data = { body: raw.slice(0, 500) }; }
  return { status: response.status, data };
}

function createLead(ownerId) {
  const id = `SE-EMAIL-MEETING-${Date.now()}-${++createLead.sequence}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO leads (id, name, phone, source, product, state, branch, status, owner_id, sla_hours, assigned_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, 'Interaction test lead', '9000000000', 'Website', 'Processing Machine', 'Karnataka', 'Karnataka', 'assigned', ownerId, 1, now, now);
  return id;
}
createLead.sequence = 0;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/leads/:leadId/actions', actions);
  app.use('/api/tasks', tasks);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  tb.onCleanup(() => new Promise((resolve) => server.close(resolve)));

  const leadId = createLead(users.seKA);
  const email = await request(users.seKA, 'POST', `/api/leads/${leadId}/actions`, {
    type: 'email',
    notes: 'Sent product specifications and requested a suitable meeting time.',
  });
  record('Email activity accepted', email.status === 201, `HTTP ${email.status}`);

  const meeting = await request(users.seKA, 'POST', `/api/leads/${leadId}/actions`, {
    type: 'meeting',
    notes: 'Reviewed capacity and delivery requirements with the customer.',
    direction: 'incoming', contact_name: 'Ms Buyer', communication_at: new Date(Date.now()-3600000).toISOString(),
    purpose: 'Capacity review', customer_requirements: '100 gram and 250 gram packs', customer_questions: 'Can it run three phase power?',
    objections: 'Budget approval is pending', agreed_next_steps: 'Send the specification sheet',
    next_followup_at: new Date(Date.now()+86400000).toISOString(),
  });
  record('Meeting activity accepted', meeting.status === 201, `HTTP ${meeting.status}`);

  const onlineMeeting = await request(users.seKA, 'POST', `/api/leads/${leadId}/actions`, {
    type:'online_meeting', notes:'Discussed the plant layout over a video meeting.', direction:'outgoing',
  });
  record('Online meeting activity accepted', onlineMeeting.status===201, `HTTP ${onlineMeeting.status}`);
  const incomingCall=await request(users.seKA,'POST',`/api/leads/${leadId}/actions`,{type:'call',notes:'Customer called and asked for a machine demonstration.',direction:'incoming',contact_name:'Mr Buyer'});
  const whatsapp=await request(users.seKA,'POST',`/api/leads/${leadId}/actions`,{type:'whatsapp',notes:'Sent the specification sheet and customer confirmed receipt.',direction:'outgoing'});
  record('Incoming call and WhatsApp communication are accepted',incomingCall.status===201&&whatsapp.status===201,`Call ${incomingCall.status}; WhatsApp ${whatsapp.status}`);

  const invalidSummary=await request(users.seKA,'POST',`/api/leads/${leadId}/actions`,{type:'whatsapp',notes:'  '});
  record('Empty customer discussion is rejected',invalidSummary.status===400,`HTTP ${invalidSummary.status}`);
  const invalidDirection=await request(users.seKA,'POST',`/api/leads/${leadId}/actions`,{type:'call',notes:'A valid discussion summary.',direction:'sideways'});
  record('Unsupported call direction is rejected',invalidDirection.status===400,`HTTP ${invalidDirection.status}`);
  const pastFollowup=await request(users.seKA,'POST',`/api/leads/${leadId}/actions`,{type:'email',notes:'A valid summary.',next_followup_at:new Date(Date.now()-60000).toISOString()});
  record('Past follow-up scheduling is rejected',pastFollowup.status===400,`HTTP ${pastFollowup.status}`);

  const rows = db.prepare('SELECT type, notes, direction, contact_name, communication_at, purpose, customer_requirements, customer_questions, objections, agreed_next_steps, next_followup_at FROM lead_actions WHERE lead_id = ? ORDER BY id').all(leadId);
  record(
    'Activity types, summary and customer discussion details persisted',
    rows.length === 5 && rows[0].type === 'email' && rows[1].type === 'meeting' && rows[2].type==='online_meeting' && rows[3].type==='call' && rows[4].type==='whatsapp'
      && rows[0].notes.includes('product specifications') && rows[1].notes.includes('capacity')
      && rows[1].direction==='incoming' && rows[1].contact_name==='Ms Buyer' && rows[1].purpose==='Capacity review'
      && rows[1].customer_requirements.includes('100 gram') && rows[1].customer_questions.includes('three phase')
      && rows[1].objections.includes('Budget') && rows[1].agreed_next_steps.includes('specification') && !!rows[1].next_followup_at,
    JSON.stringify(rows)
  );

  const timeline = await request(users.seKA, 'GET', `/api/leads/${leadId}/actions`);
  record(
    'Activity timeline returns both entries',
    timeline.status === 200 && timeline.data.length === 5
      && timeline.data.some((entry) => entry.type === 'email')
      && timeline.data.some((entry) => entry.type === 'meeting'),
    `HTTP ${timeline.status}; ${timeline.data.length || 0} rows`
  );

  const outsideScope = await request(users.seTN, 'POST', `/api/leads/${leadId}/actions`, {
    type: 'email',
    notes: 'Should not be recorded.',
  });
  record('Cross-scope activity remains forbidden', outsideScope.status === 403, `HTTP ${outsideScope.status}`);

  const auditCount=db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='lead_communication_recorded' AND entity_id IN (SELECT id FROM lead_actions WHERE lead_id=?)").get(leadId).n;
  record('Each customer communication is audited', auditCount===5, `${auditCount} audit rows`);

  const responseLeadIds = {};
  for (const response of Object.keys(RESPONSES)) {
    const id = createLead(users.seKA); responseLeadIds[response] = id;
    const requiresDate = RESPONSES[response].requiredDate;
    const body = {
      type:'call', notes:`Recorded interaction for ${response}.`, customer_response:response,
      response_remarks:response === 'other' || response === 'not_interested' || response === 'price_too_high' ? `Customer response details for ${response}.` : 'Customer shared the next decision.',
      customer_questions:response === 'technical_clarification' ? 'Can the machine run the 50 g pack?' : undefined,
      objections:response === 'price_too_high' ? 'The quoted amount is above the customer budget.' : undefined,
      next_followup_at:requiresDate ? new Date(Date.now()+2*86400000).toISOString() : undefined,
    };
    const saved = await request(users.seKA,'POST',`/api/leads/${id}/actions`,body);
    const row = db.prepare('SELECT * FROM lead_actions WHERE lead_id=?').get(id);
    record(`Customer response option persists: ${response}`,saved.status===201 && row && row.customer_response===response && row.response_assignee_id===users.seKA,
      `HTTP ${saved.status}; status ${row && row.response_status}${saved.data.error ? `; ${saved.data.error}` : ''}`);
  }
  const notInterestedLead = db.prepare('SELECT status, disposition FROM leads WHERE id=?').get(responseLeadIds.not_interested);
  record('Recording a not-interested reaction does not bypass the established call-disposition lifecycle',notInterestedLead.status==='assigned' && !notInterestedLead.disposition,JSON.stringify(notInterestedLead));
  const otherMissing = await request(users.seKA,'POST',`/api/leads/${createLead(users.seKA)}/actions`,{type:'call',notes:'Customer conversation happened.',customer_response:'other'});
  record('Other response requires remarks',otherMissing.status===400,`HTTP ${otherMissing.status}`);
  const invalidResponse = await request(users.seKA,'POST',`/api/leads/${createLead(users.seKA)}/actions`,{type:'call',notes:'Customer conversation happened.',customer_response:'maybe'});
  record('Unsupported customer response is rejected',invalidResponse.status===400,`HTTP ${invalidResponse.status}`);
  const responseTask = db.prepare("SELECT * FROM tasks WHERE response_action_id = (SELECT id FROM lead_actions WHERE lead_id=? AND customer_response='technical_clarification')").get(responseLeadIds.technical_clarification);
  record('Technical clarification creates one linked follow-up task',!!responseTask && responseTask.type==='Other' && responseTask.next_action==='Answer technical question',JSON.stringify(responseTask));
  const assigneeList = responseTask ? await request(users.shKA,'GET',`/api/tasks/${responseTask.id}/assignees`) : { status: 500, data: {} };
  record('State Head sees only eligible same-state Sales Engineers for assignment',assigneeList.status===200 && assigneeList.data.assignees.some((u)=>u.id===users.seKA),`HTTP ${assigneeList.status}; count ${assigneeList.data.assignees?.length||0}`);
  const crossStateAssign = responseTask ? await request(users.shKA,'PATCH',`/api/tasks/${responseTask.id}/assign`,{assignee_id:users.seTN}) : { status: 500 };
  record('Follow-up cannot be assigned across state scope',crossStateAssign.status===400,`HTTP ${crossStateAssign.status}`);
  const assigned = responseTask ? await request(users.shKA,'PATCH',`/api/tasks/${responseTask.id}/assign`,{assignee_id:users.seKA}) : { status: 500, data: {} };
  record('Authorised manager can assign a linked follow-up',assigned.status===200 && assigned.data.task.owner_id===users.seKA,`HTTP ${assigned.status}`);
  // 21 Dec 2026 (system acceptance): the notice type was not registered, so the engineer was never told.
  const handedNotice = responseTask ? db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='followup_assigned' AND user_id=? AND entity_id LIKE ?").get(users.seKA, `${responseTask.id}:%`).n : 0;
  record('The engineer who receives the follow-up gets a bell notice',handedNotice===1,`notices=${handedNotice}`);
  const responseAction = db.prepare("SELECT * FROM lead_actions WHERE lead_id=? AND customer_response='technical_clarification'").get(responseLeadIds.technical_clarification);
  const resolved = await request(users.seKA,'PATCH',`/api/leads/${responseLeadIds.technical_clarification}/actions/${responseAction.id}/response-status`,{response_status:'in_progress',note:'Technical team has the question.'});
  record('Assigned Sales Engineer can update response status and audit it',resolved.status===200 && resolved.data.response_status==='in_progress' && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='customer_response_status_changed' AND entity_id=?").get(String(responseAction.id)).n===1,`HTTP ${resolved.status}; ${resolved.data.response_status}`);
  const completed = responseTask ? await request(users.seKA,'PATCH',`/api/tasks/${responseTask.id}/complete`,{outcome:'Other',notes:'Technical clarification sent to the customer.'}) : { status: 500 };
  const afterComplete = db.prepare('SELECT response_status, objection_status FROM lead_actions WHERE id=?').get(responseAction.id);
  record('Completing linked technical task resolves the response and objection',completed.status===200 && afterComplete.response_status==='resolved' && afterComplete.objection_status==='resolved',`HTTP ${completed.status}; ${JSON.stringify(afterComplete)}`);
  const otherEmployee = await request(users.seTN,'PATCH',`/api/leads/${responseLeadIds.technical_clarification}/actions/${responseAction.id}/response-status`,{response_status:'resolved'});
  record('Response status API rejects an out-of-scope employee',otherEmployee.status===403,`HTTP ${otherEmployee.status}`);

  const invalidType = await request(users.seKA, 'POST', `/api/leads/${leadId}/actions`, {
    type: 'customer_responded',
    notes: 'Must use the controlled activity endpoint.',
  });
  record('Unrecognized action types remain rejected', invalidType.status === 400, `HTTP ${invalidType.status}`);
}

run().catch((error) => {
  console.error(error);
  results.push({ name: 'Suite completed', pass: false, detail: error.message });
}).finally(async () => {
  const failures = results.filter((result) => !result.pass);
  const reportPath = process.env.TEST_ARTIFACT_DIR
    ? require('path').join(process.env.TEST_ARTIFACT_DIR, 'sales-engineer-email-meeting-actions.json')
    : null;
  if (reportPath) {
    require('fs').mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
    require('fs').writeFileSync(reportPath, JSON.stringify({ results, passed: results.length - failures.length, failed: failures.length }, null, 2));
  }
  console.log(`RESULT: ${results.length - failures.length} passed, ${failures.length} failed`);
  await tb.runCleanups();
  if (failures.length) process.exitCode = 1;
});
