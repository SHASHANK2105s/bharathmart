/* Technopac CRM — SLA Management & Automatic Escalation Verification Suite */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const http = require('http');

const runId = `AUTOMATED_TEST_SLA_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'sla-escalation', isolate: true });
const dbPath = process.env.TEST_DB_PATH;

const db = require('../db');
const leadsRouter = require('../routes/leads');
const tasksRouter = require('../routes/tasks');
const settingsRouter = require('../routes/settings');
const actionsRouter = require('../routes/actions');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'SLA_ESCALATION_VERIFICATION_REPORT.md');
const results = [];
let server, baseUrl, fatal;
const users = {};

function record(name, expected, actual, pass, section = 'SLA Management & Reassignment') {
  results.push({ name, expected, actual, pass, section });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, role, tier, state, product, scope = 'state_wise') {
  const email = `${runId}-${Object.keys(users).length}@example.invalid`;
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST', ?, ?, ?, ?, ?, ?, 1, 0, ?)
  `).run(name, email, role, tier, scope, state, branchForState(state), product || null, Date.now());
  return {
    id: Number(info.lastInsertRowid),
    name,
    role,
    tier,
    access_scope: scope,
    state,
    branch: branchForState(state),
    email,
  };
}

function token(u) {
  return jwt.sign(u, SECRET, { expiresIn: '1h' });
}

async function api(u, method, url, body) {
  const r = await fetch(baseUrl + url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: u ? `tp_token=${token(u)}` : '',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

function clean() {
  try { server?.close(); } catch (_) {}
  try { db.close(); } catch (_) {}
  ['', '-wal', '-shm'].forEach((s) => {
    try { fs.unlinkSync(dbPath + s); } catch (_) {}
  });
}

function report() {
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  const sections = [...new Set(results.map((r) => r.section))];
  const tbl = (s) => results
    .filter((r) => r.section === s)
    .map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.pass ? 'PASS' : 'FAIL'} |`)
    .join('\n');

  const content = [
    '# Technopac CRM — SLA Management & Automatic Lead Escalation Verification Report',
    '',
    '## Environment & Metadata',
    '',
    `- Test Run: \`${runId}\``,
    `- Node Version: \`${process.version}\``,
    `- Database: \`SQLite (isolated tmpdb: ${dbPath})\``,
    `- Timestamp: \`${new Date().toISOString()}\``,
    '',
    ...sections.flatMap((s) => [
      `## ${s}`,
      '',
      '| Test Scenario | Expected | Actual | Result |',
      '|---|---|---|---|',
      tbl(s),
      '',
    ]),
    '## Summary',
    '',
    `- Total Tests: ${results.length}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    `- Overall Verdict: ${failed === 0 ? 'PASSED (100% PRODUCTION READY)' : 'FAILED'}`,
    '',
  ].join('\n');

  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, content, 'utf8');
}

(async () => {
  try {
    // 1. Setup express application
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads/:leadId/actions', actionsRouter);
    app.use('/api/leads', leadsRouter);
    app.use('/api/tasks', tasksRouter);
    app.use('/api/settings', settingsRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // 2. Setup users across roles
    users.admin = createUser('Super Admin User', 'admin', 'super_admin', 'Maharashtra', null, 'all_india');
    users.manager = createUser('Sales Manager Karnataka', 'staff', 'sales_manager', 'Karnataka', null, 'state_wise');
    users.stateHead = createUser('State Head Karnataka', 'staff', 'state_head', 'Karnataka', null, 'state_wise');
    users.repA = createUser('Sales Engineer A', 'staff', 'sales_engineer', 'Karnataka', 'Processing Machine', 'self_leads_only');
    users.repB = createUser('Sales Engineer B', 'staff', 'sales_engineer', 'Karnataka', 'Processing Machine', 'self_leads_only');
    users.repC = createUser('Sales Engineer C', 'staff', 'sales_engineer', 'Karnataka', 'Processing Machine', 'self_leads_only');
    users.repOtherProd = createUser('Sales Engineer Other', 'staff', 'sales_engineer', 'Karnataka', 'Capping Machine', 'self_leads_only');
    users.repOtherState = createUser('Sales Engineer Tamil', 'staff', 'sales_engineer', 'Tamil Nadu', 'Processing Machine', 'self_leads_only');

    // Structured coverage is now the assignment authority (Batch 1). Configure explicit
    // verified cities and product families instead of relying on legacy text fields.
    const coverage = require('../services/sales-engineer-coverage'); coverage.ensureSchema();
    const cityFor = (state, pattern) => [...coverage.cityCatalog().get(state).values()].find((city) => pattern.test(city));
    const testCity = cityFor('Karnataka', /bengaluru|bangalore/i);
    // 11 Dec 2026 (owner-approved): only Sales Engineers checked in today can receive an enquiry, so the test engineers check in.
    tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer'").all().map((r) => r.id));
    const tamilCity = cityFor('Tamil Nadu', /chennai/i);
    if (!testCity || !tamilCity) throw new Error('SLA test fixture requires verified cities for Karnataka and Tamil Nadu.');
    const addState = db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
    const addProduct = db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
    for (const id of [users.repA.id, users.repB.id, users.repC.id, users.repOtherProd.id, users.repOtherState.id]) {
      addState.run(id, id === users.repOtherState.id ? 'Tamil Nadu' : 'Karnataka', id === users.repOtherState.id ? tamilCity : testCity, 0, Date.now());
      addProduct.run(id, id === users.repOtherProd.id ? 'Capping Machine' : 'Processing Machine', Date.now());
    }

    // Link manager
    db.prepare('UPDATE users SET manager_id = ? WHERE id IN (?, ?, ?)').run(users.manager.id, users.repA.id, users.repB.id, users.repC.id);

    // Section 1: Super Admin SLA Configuration
    let res = await api(users.repA, 'PATCH', '/api/settings/default-lead-sla', { hours: 2 });
    record('Non-admin denied setting SLA', '403', String(res.status), res.status === 403, 'SLA Configuration Tests');

    res = await api(users.admin, 'PATCH', '/api/settings/default-lead-sla', { hours: -1 });
    record('Negative SLA rejected', '400', String(res.status), res.status === 400, 'SLA Configuration Tests');

    res = await api(users.admin, 'PATCH', '/api/settings/default-lead-sla', { hours: 200 });
    record('SLA > 168h rejected', '400', String(res.status), res.status === 400, 'SLA Configuration Tests');

    res = await api(users.admin, 'PATCH', '/api/settings/default-lead-sla', { hours: 2 });
    record('Super Admin updates default SLA to 2h', '200', String(res.status), res.status === 200 && res.data.default_lead_response_sla_hours === 2, 'SLA Configuration Tests');

    let settings = await api(users.admin, 'GET', '/api/settings');
    record('Settings reflects updated default SLA', '2', String(settings.data.default_lead_response_sla_hours), settings.data.default_lead_response_sla_hours === 2, 'SLA Configuration Tests');

    // Section 2: Lead Creation Snapshots SLA and Deadline
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Lead 2h SLA Test',
      phone: '9888800001',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const lead2h = res.data;
    record('Lead created with 2h SLA snapshot', '2', String(lead2h.sla_hours), lead2h.sla_hours === 2, 'Snapshotting Tests');
    const expectedDeadline2h = lead2h.assigned_at + 2 * 3600000;
    record('Lead created with computed sla_deadline', String(expectedDeadline2h), String(lead2h.sla_deadline), Math.abs(lead2h.sla_deadline - expectedDeadline2h) < 2000, 'Snapshotting Tests');

    // Change global default SLA to 6 hours
    await api(users.admin, 'PATCH', '/api/settings/default-lead-sla', { hours: 6 });

    // Verify historical lead retains original 2h SLA
    const historicalLead = (await api(users.admin, 'GET', `/api/leads/${lead2h.id}`)).data;
    record('Historical lead retains original 2h SLA after global change', '2', String(historicalLead.sla_hours), historicalLead.sla_hours === 2 && historicalLead.sla_deadline === lead2h.sla_deadline, 'Snapshotting Tests');

    // Create a new lead under the 6h global SLA
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Lead 6h SLA Test',
      phone: '9888800002',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const lead6h = res.data;
    record('New lead created with updated 6h SLA snapshot', '6', String(lead6h.sla_hours), lead6h.sla_hours === 6, 'Snapshotting Tests');

    // Reset default SLA back to 4 hours for remaining tests
    await api(users.admin, 'PATCH', '/api/settings/default-lead-sla', { hours: 4 });

    // Section 3: Response Conditions Stopping SLA Timer
    // 3a. Call Disposition stops SLA
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Disposition Response Test',
      phone: '9888800003',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const leadDisp = res.data;
    res = await api(users.repA, 'PATCH', `/api/leads/${leadDisp.id}/disposition`, {
      disposition: 'quotation_requested',
      remarks: 'Customer interested in 500ml machine',
    });
    const leadAfterDisp = (await api(users.admin, 'GET', `/api/leads/${leadDisp.id}`)).data;
    record('Call disposition sets first_contacted_at', 'true', String(!!leadAfterDisp.first_contacted_at), !!leadAfterDisp.first_contacted_at && leadAfterDisp.status === 'contacted', 'Response Condition Tests');

    // 3b. Field Action logs stops SLA
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Action Response Test',
      phone: '9888800004',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const leadAct = res.data;
    res = await api(users.repA, 'POST', `/api/leads/${leadAct.id}/actions`, {
      type: 'call',
      notes: 'Called customer directly',
    });
    const leadAfterAct = (await api(users.admin, 'GET', `/api/leads/${leadAct.id}`)).data;
    record('Field action sets first_contacted_at', 'true', String(!!leadAfterAct.first_contacted_at), !!leadAfterAct.first_contacted_at, 'Response Condition Tests');

    // 3c. Activity event stops SLA
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Activity Response Test',
      phone: '9888800005',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const leadActivity = res.data;
    res = await api(users.repA, 'POST', `/api/leads/${leadActivity.id}/activity`, {
      event_type: 'customer_responded',
      channel: 'WhatsApp',
      notes: 'Customer replied with requirements',
    });
    const leadAfterActivity = (await api(users.admin, 'GET', `/api/leads/${leadActivity.id}`)).data;
    record('Activity event customer_responded sets first_contacted_at', 'true', String(!!leadAfterActivity.first_contacted_at), !!leadAfterActivity.first_contacted_at, 'Response Condition Tests');

    // Section 4: SLA Breach & Automatic Reassignment
    // Create an uncontacted lead assigned to repA
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Breach Reassignment Test',
      phone: '9888800006',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const breachLead = res.data;

    // Attach a completed task and an active task to breachLead. POST /api/tasks keeps one active
    // follow-up per lead (a second create updates the open one), so the completed task is created
    // and closed first; the active task is then a separate row.
    const tskDone = (await api(users.repA, 'POST', '/api/tasks', {
      lead_id: breachLead.id,
      type: 'Call',
      due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      due_time: '15:00',
      notes: 'Initial call done',
    })).data;
    db.prepare("UPDATE tasks SET status = 'completed' WHERE id = ?").run(tskDone.id);

    const tskActive = (await api(users.repA, 'POST', '/api/tasks', {
      lead_id: breachLead.id,
      type: 'Call',
      due_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      due_time: '14:00',
      notes: 'Followup active',
    })).data;

    // Simulate SLA expiry: set assigned_at to 5 hours ago and deadline to 1 hour ago
    const pastAssigned = Date.now() - 5 * 3600000;
    const pastDeadline = Date.now() - 1 * 3600000;
    db.prepare('UPDATE leads SET assigned_at = ?, sla_deadline = ? WHERE id = ?').run(pastAssigned, pastDeadline, breachLead.id);

    // Run the background SLA breach sweep
    leadsRouter.runSlaBreachSweep();

    const reassignedLead = (await api(users.admin, 'GET', `/api/leads/${breachLead.id}`)).data;
    record('SLA breached lead reassigned away from Rep A', `!${users.repA.id}`, String(reassignedLead.owner_id), reassignedLead.owner_id !== users.repA.id, 'Automatic Reassignment Tests');
    record('Reassigned to eligible Karnataka Processing rep (B or C)', 'true', String([users.repB.id, users.repC.id].includes(reassignedLead.owner_id)), [users.repB.id, users.repC.id].includes(reassignedLead.owner_id), 'Automatic Reassignment Tests');
    record('Excluded Capping rep and Tamil Nadu rep', 'true', String(![users.repOtherProd.id, users.repOtherState.id].includes(reassignedLead.owner_id)), ![users.repOtherProd.id, users.repOtherState.id].includes(reassignedLead.owner_id), 'Automatic Reassignment Tests');
    record('SLA breach flags stamped on lead', '1', String(reassignedLead.sla_breached), reassignedLead.sla_breached === 1 && reassignedLead.sla_escalated === 1 && reassignedLead.reassignment_type === 'AUTOMATIC_SLA_BREACH', 'Automatic Reassignment Tests');
    record('Previous owner stamped', String(users.repA.id), String(reassignedLead.previous_owner_id), reassignedLead.previous_owner_id === users.repA.id, 'Automatic Reassignment Tests');
    record('Fresh SLA deadline granted to new rep', 'true', String(reassignedLead.sla_deadline > Date.now()), reassignedLead.sla_deadline > Date.now(), 'Automatic Reassignment Tests');

    // Follow-up task ownership transfer
    const activeTaskAfter = db.prepare('SELECT * FROM tasks WHERE id = ?').get(tskActive.id);
    const doneTaskAfter = db.prepare('SELECT * FROM tasks WHERE id = ?').get(tskDone.id);
    record('Active task transferred to new owner', String(reassignedLead.owner_id), String(activeTaskAfter.owner_id), activeTaskAfter.owner_id === reassignedLead.owner_id, 'Task Preservation Tests');
    record('Completed task remains with original rep A', String(users.repA.id), String(doneTaskAfter.owner_id), doneTaskAfter.owner_id === users.repA.id, 'Task Preservation Tests');

    // Audit trail in assignment_history
    const history = db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY created_at DESC').all(breachLead.id);
    const breachAudit = history.find((h) => h.reason === 'sla_breach');
    record('Audit trail logged in assignment_history', 'sla_breach', breachAudit?.reason, !!breachAudit && breachAudit.previous_owner_id === users.repA.id && breachAudit.new_owner_id === reassignedLead.owner_id, 'Audit & Notification Tests');

    // Notifications generated
    const notifs = db.prepare('SELECT * FROM notifications WHERE lead_id = ?').all(breachLead.id);
    const newOwnerNotif = notifs.find((n) => n.user_id === reassignedLead.owner_id);
    const managerNotif = notifs.find((n) => n.user_id === users.manager.id);
    record('New salesperson notified of reassignment', 'true', String(!!newOwnerNotif), !!newOwnerNotif, 'Audit & Notification Tests');
    record('Manager notified of SLA breach escalation', 'true', String(!!managerNotif), !!managerNotif, 'Audit & Notification Tests');
    const prevOwnerNotif = notifs.find((n) => n.user_id === users.repA.id && n.type === 'lead_sla_breached_owner');
    const stateHeadNotif = notifs.find((n) => n.user_id === users.stateHead.id);
    record('Previous owner notified that the lead was reassigned', 'true', String(!!prevOwnerNotif), !!prevOwnerNotif, 'Audit & Notification Tests');
    record('State head notified of SLA breach escalation', 'true', String(!!stateHeadNotif), !!stateHeadNotif, 'Audit & Notification Tests');

    // Section 5: Exclusion of Inactive / On Break / Checked Out Staff
    // Mark repB as 'On Break'
    db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(users.repB.id);

    // Create another lead for Rep A and breach it; Rep B is on break, so must go to Rep C
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Availability Filter Test',
      phone: '9888800007',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Karnataka',
      city: testCity,
      owner_id: users.repA.id,
    });
    const availLead = res.data;
    db.prepare('UPDATE leads SET assigned_at = ?, sla_deadline = ? WHERE id = ?').run(pastAssigned, pastDeadline, availLead.id);

    leadsRouter.runSlaBreachSweep();

    const availLeadAfter = (await api(users.admin, 'GET', `/api/leads/${availLead.id}`)).data;
    record('On-Break rep excluded; assigned to active Rep C', String(users.repC.id), String(availLeadAfter.owner_id), availLeadAfter.owner_id === users.repC.id, 'Availability Filter Tests');

    // Restore repB availability
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(users.repB.id);

    // Section 6: Exhaustion Handling (No eligible backup available)
    // Create lead in Tamil Nadu for users.repOtherState (only 1 rep in Tamil Nadu)
    res = await api(users.admin, 'POST', '/api/leads', {
      name: 'Exhaustion Test Lead',
      phone: '9888800008',
      source: 'Website',
      product: 'Processing Machine',
      state: 'Tamil Nadu',
      city: tamilCity,
      owner_id: users.repOtherState.id,
    });
    const exhaustLead = res.data;
    db.prepare('UPDATE leads SET assigned_at = ?, sla_deadline = ? WHERE id = ?').run(pastAssigned, pastDeadline, exhaustLead.id);

    leadsRouter.runSlaBreachSweep();

    const exhaustAfter = (await api(users.admin, 'GET', `/api/leads/${exhaustLead.id}`)).data;
    record('Exhausted lead stays with current owner', String(users.repOtherState.id), String(exhaustAfter.owner_id), exhaustAfter.owner_id === users.repOtherState.id, 'Exhaustion Handling Tests');
    record('Exhausted lead marked EXHAUSTED and breached', 'EXHAUSTED', exhaustAfter.reassignment_type, exhaustAfter.reassignment_type === 'EXHAUSTED' && exhaustAfter.sla_breached === 1, 'Exhaustion Handling Tests');

    // Idempotency: second sweep must not throw or loop on exhausted lead
    leadsRouter.runSlaBreachSweep();
    const exhaustSecondSweep = (await api(users.admin, 'GET', `/api/leads/${exhaustLead.id}`)).data;
    record('Subsequent sweep skips exhausted lead safely', 'EXHAUSTED', exhaustSecondSweep.reassignment_type, exhaustSecondSweep.reassignment_type === 'EXHAUSTED', 'Exhaustion Handling Tests');

    // Section 7: Manual Reassignment Support
    res = await api(users.admin, 'POST', `/api/leads/${breachLead.id}/assign`, {
      owner_id: users.repA.id,
      reason: 'Manual management reassignment',
    });
    record('Manual reassignment succeeds', '200', String(res.status), res.status === 200, 'Manual Reassignment Tests');
    const manualLead = (await api(users.admin, 'GET', `/api/leads/${breachLead.id}`)).data;
    record('Manual reassignment updates owner and grants fresh deadline', String(users.repA.id), String(manualLead.owner_id), manualLead.owner_id === users.repA.id && manualLead.sla_deadline > Date.now(), 'Manual Reassignment Tests');

  } catch (err) {
    fatal = err;
    record('Harness execution', 'No error', `${err.name}: ${err.message}`, false);
  } finally {
    report();
    clean();
    process.exitCode = results.some((r) => !r.pass) || fatal ? 1 : 0;
  }
})();

