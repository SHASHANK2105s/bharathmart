// Technopac CRM — Sales Engineer Phase 3 Verification Suite
// Verification of Calling + Follow-Up Consolidation, Telephony, Task Synchronization, Deduplication, and RBAC

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-calling-followup', isolate: true, env: { TELEPHONY_MODE: 'simulation', TELEPHONY_PROVIDER: 'self_hosted' } });
const { startTestServer } = tb;

const http = require('http');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { getKolkataDayBounds, getTodayKolkataISO, parseKolkataDateTime } = require('../services/hrms-geo');

let srv;
let baseUrl;

function record(name, expected, actual, pass, category = 'General') {
  const result = { name, expected, actual, pass, category };
  results.push(result);
  console.log(`${pass ? 'PASS' : 'FAIL'}: [${category}] ${name} — ${actual}`);
}

const results = [];

function tokenFor(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tier: user.tier,
      state: user.state,
      branch: user.branch,
      branch_id: user.branch_id,
      access_scope: user.access_scope
    },
    process.env.JWT_SECRET
  );
}

function api(user, method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {
      'Content-Type': 'application/json',
      'X-Automated-Test': '1',
    };
    if (user && user._token) {
      headers['Cookie'] = `tp_token=${user._token}`;
    }
    const req = http.request(`${baseUrl}${path}`, {
      method,
      headers: {
        ...headers,
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, data: json, raw: data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runSuite() {
  console.log('=== TECHNOPAC CRM: SALES ENGINEER PHASE 3 CALLING & FOLLOW-UP SUITE ===\n');

  srv = await startTestServer({ env: { TELEPHONY_MODE: 'simulation', TELEPHONY_PROVIDER: 'self_hosted' } });
  baseUrl = srv.baseUrl;

  try {
    // Sales Engineer A (Rajesh Kumar - id: 2)
    let seARow = db.prepare("SELECT * FROM users WHERE email = 'rajesh@technopac.com'").get();
    if (!seARow) {
      const bInfo = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, tier, state, branch, branch_id, access_scope, is_active, must_change_password, availability_status, telephony_enabled, created_at)
        VALUES ('Rajesh Kumar', 'rajesh@technopac.com', 'dummy', 'staff', 'sales_engineer', 'Karnataka', 'Bangalore Branch', 2, 'self_leads_only', 1, 0, 'Active', 1, ?)
      `).run(Date.now());
      seARow = db.prepare('SELECT * FROM users WHERE id = ?').get(bInfo.lastInsertRowid);
    }
    const seA = { ...seARow, _token: tokenFor(seARow) };

    // Check in attendance for SE A to avoid isAgentBlocked()
    const todayStr = getTodayKolkataISO();
    const existingAttA = db.prepare('SELECT id FROM attendance WHERE user_id = ? AND work_date = ?').get(seA.id, todayStr);
    if (existingAttA) {
      db.prepare("UPDATE attendance SET status = 'checked_in', check_in_at = ? WHERE id = ?").run(Date.now(), existingAttA.id);
    } else {
      db.prepare("INSERT INTO attendance (user_id, work_date, status, check_in_at, created_at) VALUES (?, ?, 'checked_in', ?, ?)").run(seA.id, todayStr, Date.now(), Date.now());
    }

    // Sales Engineer B (another territory)
    let seBRow = db.prepare("SELECT * FROM users WHERE email = 'se_b_test@technopac.com'").get();
    if (!seBRow) {
      const bInfo = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, tier, state, branch, branch_id, access_scope, is_active, must_change_password, availability_status, created_at)
        VALUES ('SE Test B', 'se_b_test@technopac.com', 'dummy', 'staff', 'sales_engineer', 'Maharashtra', 'Mumbai Branch', 1, 'self_leads_only', 1, 0, 'Active', ?)
      `).run(Date.now());
      seBRow = db.prepare('SELECT * FROM users WHERE id = ?').get(bInfo.lastInsertRowid);
    }
    const seB = { ...seBRow, _token: tokenFor(seBRow) };

    // Create lead for SE A
    const leadAId = 'ENQ-P3-TEST-A-' + Date.now().toString().slice(-6);
    db.prepare(`
      INSERT INTO leads (id, name, phone, email, company, product, state, branch, branch_id, owner_id, status, created_at)
      VALUES (?, 'Alpha Industries Pvt Ltd', '9876543210', 'alpha@example.com', 'Alpha Industries', 'Auto Pouch Packing Machine', 'Karnataka', 'Bangalore Branch', 2, ?, 'assigned', ?)
    `).run(leadAId, seA.id, Date.now());

    // Create lead for SE B
    const leadBId = 'ENQ-P3-TEST-B-' + Date.now().toString().slice(-6);
    db.prepare(`
      INSERT INTO leads (id, name, phone, email, company, product, state, branch, branch_id, owner_id, status, created_at)
      VALUES (?, 'Beta Foods Corp', '9876500000', 'beta@example.com', 'Beta Foods', 'Liquid Filling Machine', 'Maharashtra', 'Mumbai Branch', 1, ?, 'assigned', ?)
    `).run(leadBId, seB.id, Date.now());

    // -------------------------------------------------------------
    // TEST SECTION 1: CTI Calling & Post-Call Wrap-up Lifecycle
    // -------------------------------------------------------------
    const callRes = await api(seA, 'POST', '/api/telephony/click-to-call', {
      lead_id: leadAId,
      recipient_number: '9876543210'
    });
    record('CTI Click-to-Call Initiation', 201, callRes.status, callRes.status === 201 && callRes.data && callRes.data.call_id, 'Calling Workflow');
    const callId = callRes.data ? callRes.data.call_id : null;

    // Wrap up the call with interested outcome & callback scheduled
    const futureCallbackTs = Date.now() + 24 * 3600 * 1000;
    const futureCallbackIso = new Date(futureCallbackTs).toISOString();
    const wrapupRes = await api(seA, 'POST', `/api/telephony/calls/${callId}/wrapup`, {
      lead_id: leadAId,
      disposition: 'callback',
      notes: 'Customer interested in Auto Pouch machine. Follow up tomorrow.',
      callback_at: futureCallbackIso
    });
    record('Post-Call Wrap-Up Saved', 200, wrapupRes.status, wrapupRes.status === 200 && wrapupRes.data.success, 'Calling Workflow');

    // Verify database updates
    const callRow = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(callId);
    record('Telephony Call Status Completed', 'completed', callRow ? callRow.status : null, callRow && callRow.status === 'completed', 'Calling Workflow');

    const leadARow1 = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadAId);
    record('Lead Disposition & Callback Synchronized', true, Boolean(leadARow1 && leadARow1.callback_at && leadARow1.disposition === 'callback'), Boolean(leadARow1 && leadARow1.callback_at && leadARow1.disposition === 'callback'), 'Follow-Up Synchronization');

    const taskRow1 = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").get(leadAId);
    record('Canonical Follow-Up Task Created from Wrap-up', true, Boolean(taskRow1 && taskRow1.due_at), Boolean(taskRow1 && taskRow1.due_at), 'Follow-Up Synchronization');

    // -------------------------------------------------------------
    // TEST SECTION 2: Follow-Up Scheduling from Multiple Entry Points
    // -------------------------------------------------------------
    // Entry Point 2: From Lead Drawer Actions tab (lead_actions)
    const futureActionCallback = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    // Sales Engineer visits now require a saved customer technical requirement first.
    db.prepare(`INSERT INTO technical_data (lead_id, product_sample_details, status, created_at, updated_at, updated_by)
      VALUES (?, 'Customer packs dry powder in 100 g pouches', 'draft', ?, ?, ?)`).run(leadAId, Date.now(), Date.now(), seA.id);
    const actionRes = await api(seA, 'POST', `/api/leads/${leadAId}/actions`, {
      type: 'visit',
      notes: 'Client site visited in Pune. Demo scheduled.',
      next_followup_at: futureActionCallback
    });
    record('Lead Actions Logging with Next Follow-Up', 201, actionRes.status, actionRes.status === 201, 'Follow-Up Creation');

    const taskRow2 = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").get(leadAId);
    const leadARow2 = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadAId);
    record('Lead Actions Synchronized into Task Table', true, Boolean(taskRow2 && taskRow2.due_at === new Date(futureActionCallback).getTime()), Boolean(taskRow2 && taskRow2.due_at === new Date(futureActionCallback).getTime()), 'Follow-Up Creation');
    record('Lead callback_at Synchronized from Lead Action', true, Boolean(leadARow2 && leadARow2.callback_at === new Date(futureActionCallback).getTime()), Boolean(leadARow2 && leadARow2.callback_at === new Date(futureActionCallback).getTime()), 'Follow-Up Creation');

    // Entry Point 3: From My Day / Add Task modal (/api/tasks POST)
    const futureDateStr = getTodayKolkataISO(new Date(Date.now() + 72 * 3600 * 1000));
    const postTaskRes = await api(seA, 'POST', '/api/tasks', {
      lead_id: leadAId,
      type: 'Call',
      due_date: futureDateStr,
      due_time: '14:30',
      notes: 'Final quotation discussion with technical committee',
      next_action: 'Close commercial proposal'
    });
    record('My Day Add Follow-Up Task API', 201, postTaskRes.status, postTaskRes.status === 201, 'My Day Workflow');

    const leadARow3 = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadAId);
    const expectedDueAt3 = parseKolkataDateTime(futureDateStr, '14:30');
    record('leads.callback_at Synchronized from POST /api/tasks', expectedDueAt3, leadARow3 ? leadARow3.callback_at : null, leadARow3 && leadARow3.callback_at === expectedDueAt3, 'My Day Workflow');

    // -------------------------------------------------------------
    // TEST SECTION 3: Duplicate Follow-Up Protection
    // -------------------------------------------------------------
    // Scheduling another call for the exact same lead and date should update, not create duplicate
    const activeTasksCountBefore = db.prepare("SELECT COUNT(*) c FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").get(leadAId).c;
    const dupRes = await api(seA, 'POST', '/api/tasks', {
      lead_id: leadAId,
      type: 'Call',
      due_date: futureDateStr,
      due_time: '16:00',
      notes: 'Updated follow-up time to 4:00 PM',
      next_action: 'Close commercial proposal'
    });
    record('Duplicate Follow-Up Request Handled', 201, dupRes.status, dupRes.status === 201, 'Deduplication');
    const activeTasksCountAfter = db.prepare("SELECT COUNT(*) c FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").get(leadAId).c;
    record('Duplicate Task Prevention (No Extra Task Spawned)', activeTasksCountBefore, activeTasksCountAfter, activeTasksCountBefore === activeTasksCountAfter, 'Deduplication');

    // -------------------------------------------------------------
    // TEST SECTION 4: Rescheduling Workflow
    // -------------------------------------------------------------
    const latestTask = db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled') ORDER BY due_at DESC").get(leadAId);
    const rescheduledDateStr = getTodayKolkataISO(new Date(Date.now() + 96 * 3600 * 1000));
    const rescheduleRes = await api(seA, 'PATCH', `/api/tasks/${latestTask.id}/reschedule`, {
      due_date: rescheduledDateStr,
      due_time: '11:00',
      notes: 'Rescheduled as client was traveling',
      next_action: 'Commercial review'
    });
    record('Reschedule Follow-Up Endpoint', 200, rescheduleRes.status, rescheduleRes.status === 200, 'Follow-Up Editing');
    const expectedRescheduledAt = parseKolkataDateTime(rescheduledDateStr, '11:00');
    const taskAfterReschedule = db.prepare('SELECT * FROM tasks WHERE id = ?').get(latestTask.id);
    const leadAfterReschedule = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadAId);
    record('Task due_at Updated on Reschedule', expectedRescheduledAt, taskAfterReschedule ? taskAfterReschedule.due_at : null, taskAfterReschedule && taskAfterReschedule.due_at === expectedRescheduledAt, 'Follow-Up Editing');
    record('Lead callback_at Synchronized on Reschedule', expectedRescheduledAt, leadAfterReschedule ? leadAfterReschedule.callback_at : null, leadAfterReschedule && leadAfterReschedule.callback_at === expectedRescheduledAt, 'Follow-Up Editing');

    // -------------------------------------------------------------
    // TEST SECTION 5: My Day / Daily Calling Queue Visibility
    // -------------------------------------------------------------
    // Temporarily set the task due_date to today so it appears in today's calling queue
    const todayIso = getTodayKolkataISO();
    db.prepare('UPDATE tasks SET due_date = ?, due_at = ? WHERE id = ?').run(todayIso, Date.now() + 3600000, latestTask.id);
    db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(Date.now() + 3600000, leadAId);

    const myWorkRes = await api(seA, 'GET', '/api/leads/my-work');
    record('My Work Endpoint Accessible', 200, myWorkRes.status, myWorkRes.status === 200, 'My Day Queue');
    const followupsDueToday = (myWorkRes.data && myWorkRes.data.followups_due_today) || [];
    const isLeadInMyWork = followupsDueToday.some(t => t.lead_id === leadAId || t.id === latestTask.id);
    record('Follow-Up Visible in My Work Today Queue', true, isLeadInMyWork, isLeadInMyWork, 'My Day Queue');

    // Exercise the API's real date filters at the two adjacent instants around IST midnight.
    const dayBounds = getKolkataDayBounds(new Date());
    const summaryBeforeBoundary = await api(seA, 'GET', '/api/leads/today-summary');
    const beforeMidnight = dayBounds.start - 1;
    const atMidnight = dayBounds.start;
    const beforeDate = getTodayKolkataISO(new Date(beforeMidnight));
    const boundaryLeadIds = {
      before: `ENQ-P3-IST-BEFORE-${Date.now()}`,
      at: `ENQ-P3-IST-AT-${Date.now()}`,
    };
    for (const [key, callbackAt] of [['before', beforeMidnight], ['at', atMidnight]]) {
      db.prepare(`INSERT INTO leads
        (id, name, phone, state, branch, owner_id, status, callback_at, created_at)
        VALUES (?, ?, ?, 'Karnataka', 'Bangalore Branch', ?, 'assigned', ?, ?)`)
        .run(boundaryLeadIds[key], `IST Boundary ${key}`, key === 'before' ? '9876501001' : '9876501002', seA.id, callbackAt, Date.now());
      const dueDate = key === 'before' ? beforeDate : dayBounds.date;
      db.prepare(`INSERT INTO tasks
        (id, lead_id, type, owner_id, due_date, due_at, status, created_at, updated_at)
        VALUES (?, ?, 'Call', ?, ?, ?, 'scheduled', ?, ?)`)
        .run(`TSK-P3-IST-${key}`, boundaryLeadIds[key], seA.id, dueDate, callbackAt, Date.now(), Date.now());
    }
    const boundaryWork = await api(seA, 'GET', '/api/leads/my-work');
    const boundarySummary = await api(seA, 'GET', '/api/leads/today-summary');
    const containsLead = (rows, id) => Array.isArray(rows) && rows.some((row) => row.lead_id === id || row.id === id);
    const beforeIsOverdueCall = containsLead(boundaryWork.data?.overdue_calls, boundaryLeadIds.before);
    const atIsCurrentCall = containsLead(boundaryWork.data?.calls_due_now, boundaryLeadIds.at);
    const beforeIsOverdueTask = containsLead(boundaryWork.data?.overdue_followups, boundaryLeadIds.before);
    const atIsTodayTask = containsLead(boundaryWork.data?.followups_due_today, boundaryLeadIds.at);
    record('IST boundary: callback before midnight is overdue', true, beforeIsOverdueCall, beforeIsOverdueCall, 'Business-Day Boundaries');
    record('IST boundary: callback at midnight is current-day work', true, atIsCurrentCall, atIsCurrentCall, 'Business-Day Boundaries');
    record('IST boundary: task before midnight is overdue', true, beforeIsOverdueTask, beforeIsOverdueTask, 'Business-Day Boundaries');
    record('IST boundary: task at midnight is due today', true, atIsTodayTask, atIsTodayTask, 'Business-Day Boundaries');
    const expectedBoundaryReminderCount = Number(summaryBeforeBoundary.data?.reminders_today || 0) + 1;
    record('IST boundary: daily summary adds the callback at midnight, excluding yesterday', expectedBoundaryReminderCount,
      boundarySummary.data?.reminders_today, Number(boundarySummary.data?.reminders_today) === expectedBoundaryReminderCount, 'Business-Day Boundaries');

    // -------------------------------------------------------------
    // TEST SECTION 6: Follow-Up Completion & Overdue Cleanup
    // -------------------------------------------------------------
    const completeRes = await api(seA, 'PATCH', `/api/tasks/${latestTask.id}/complete`, {
      outcome: 'Customer Interested',
      notes: 'Customer agreed to proposal. Moving to formal quotation.'
    });
    record('Complete Follow-Up via My Day Action', 200, completeRes.status, completeRes.status === 200, 'Completion Lifecycle');

    const completedTask = db.prepare('SELECT * FROM tasks WHERE id = ?').get(latestTask.id);
    record('Task Marked Completed in DB', 'completed', completedTask ? completedTask.status : null, completedTask && completedTask.status === 'completed', 'Completion Lifecycle');

    // Complete all remaining open tasks for leadAId to verify that when no tasks remain, callback_at becomes NULL
    const remainingTasks = db.prepare("SELECT id FROM tasks WHERE lead_id = ? AND status IN ('open', 'scheduled')").all(leadAId);
    for (const rt of remainingTasks) {
      await api(seA, 'PATCH', `/api/tasks/${rt.id}/complete`, { outcome: 'Customer Interested' });
    }

    // Check leads.callback_at cleared when no other active tasks remain
    const leadAfterComplete = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadAId);
    record('Lead callback_at Cleared After Completion', null, leadAfterComplete ? leadAfterComplete.callback_at : null, leadAfterComplete && leadAfterComplete.callback_at === null, 'Completion Lifecycle');

    // -------------------------------------------------------------
    // TEST SECTION 7: Security & Cross-Lead RBAC Isolation
    // -------------------------------------------------------------
    // SE A attempts to call SE B's lead
    const crossCall = await api(seA, 'POST', '/api/telephony/click-to-call', {
      lead_id: leadBId,
      recipient_number: '9876500000'
    });
    record('RBAC: SE A Cannot Call SE B Lead', 403, crossCall.status, crossCall.status === 403, 'Security & RBAC');

    // SE A attempts to schedule follow-up on SE B's lead
    const crossTask = await api(seA, 'POST', '/api/tasks', {
      lead_id: leadBId,
      type: 'Call',
      due_date: futureDateStr,
      notes: 'Tampering attempt'
    });
    record('RBAC: SE A Cannot Add Task to SE B Lead', 403, crossTask.status, crossTask.status === 403, 'Security & RBAC');

    // Create a task on SE B's lead owned by SE B
    const taskBId = 'TSK-B-' + Date.now().toString().slice(-6);
    db.prepare(`
      INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, status, created_at, updated_at)
      VALUES (?, ?, 'Call', ?, ?, ?, 'scheduled', ?, ?)
    `).run(taskBId, leadBId, seB.id, futureDateStr, Date.now() + 86400000, Date.now(), Date.now());

    // SE A attempts to complete SE B's task
    const crossComplete = await api(seA, 'PATCH', `/api/tasks/${taskBId}/complete`, {
      outcome: 'Customer Interested'
    });
    record('RBAC: SE A Cannot Complete SE B Task', 403, crossComplete.status, crossComplete.status === 403, 'Security & RBAC');

    // SE A attempts to cancel SE B's task
    const crossCancel = await api(seA, 'PATCH', `/api/tasks/${taskBId}/cancel`, {});
    record('RBAC: SE A Cannot Cancel SE B Task', 403, crossCancel.status, crossCancel.status === 403, 'Security & RBAC');

    // SE A attempts to reschedule SE B's task
    const crossReschedule = await api(seA, 'PATCH', `/api/tasks/${taskBId}/reschedule`, {
      due_date: futureDateStr
    });
    record('RBAC: SE A Cannot Reschedule SE B Task', 403, crossReschedule.status, crossReschedule.status === 403, 'Security & RBAC');

  } catch (err) {
    console.error('Test Suite Error:', err);
    record('Suite Execution', 'No uncaught exception', err.message, false, 'Fatal');
  } finally {
    if (srv) await srv.stop();
  }

  const failed = results.filter(r => !r.pass);
  console.log('\n=============================================================');
  console.log(`TOTAL CHECKS: ${results.length} | PASSED: ${results.length - failed.length} | FAILED: ${failed.length}`);
  console.log('=============================================================');

  if (failed.length > 0) {
    console.error('FAILED CHECKS:');
    failed.forEach(f => console.error(`  - [${f.category}] ${f.name} (Expected: ${f.expected}, Actual: ${f.actual})`));
    process.exitCode = 1;
  } else {
    console.log('ALL PHASE 3 CALLING & FOLLOW-UP TESTS PASSED WITH 100% SUCCESS.');
    process.exitCode = 0;
  }
}

runSuite();
