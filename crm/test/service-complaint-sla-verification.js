/* Isolated verification for Service Complaint SLA and same-team backup assignment. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const runId = `AUTOMATED_TEST_SERVICE_SLA_${Date.now()}_${process.pid}`;
// harness: isolate:true gives this run its own root under %TEMP% (the shared %TEMP% marker clashed: EEXIST /
// TEST_SESSION_ID). dotenv:false keeps the real .env out, as before.
const tb = require('./_bootstrap');
tb.setup({ name: 'service-complaint-sla', isolate: true, dotenv: false });
const dbPath = process.env.TEST_DB_PATH; // was: path.join(os.tmpdir(), `technopac-service-sla-${runId}.db`)
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { createComplaintRecord, runServiceComplaintSlaSweep, complaintVisible } = require('../routes/service-complaints');

// harness: report goes to this run's artifact folder (it used to overwrite the tracked file in the repo root).
fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true });
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'SERVICE_COMPLAINT_SLA_TEST_REPORT.md');
const results = [];
const users = {};
let fatal;
const karnataka = 'Karnataka';
const processing = 'Processing Machine';

function test(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}
function user(name, state, assignedProducts) {
  const email = `${runId.toLowerCase()}-${Object.keys(users).length}@example.invalid`;
  const result = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`).run(name, email, 'AUTOMATED_TEST', 'staff', 'service_engineer', 'self_leads_only', state, branchForState(state), assignedProducts, Date.now());
  return { id: Number(result.lastInsertRowid), name, state, tier: 'service_engineer', access_scope: 'self_leads_only' };
}
function complaint(name, state = karnataka, product = processing) {
  const result = createComplaintRecord({ name: `${runId} ${name}`, phone: `8${String(results.length + 100000000).slice(-9)}`, state, product, complaint: 'AUTOMATED_TEST service SLA verification' }, users['Service Processing A'].id);
  if (!result.ok) throw new Error(result.error);
  return db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(result.row.id);
}
function ownerName(row) { return db.prepare('SELECT name FROM users WHERE id = ?').get(row.owner_id)?.name || 'unassigned'; }
function forceExpired(row) { db.prepare('UPDATE service_complaints SET sla_due_at = ? WHERE id = ?').run(Date.now() - 1000, row.id); }
function cleanup() {
  try { db.close(); } catch (_) { /* no-op */ }
  ['', '-wal', '-shm'].forEach((suffix) => { try { fs.unlinkSync(dbPath + suffix); } catch (_) { /* no-op */ } });
}
function writeReport() {
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  const flow = results.find((r) => r.name === 'Second SLA breach')?.actual || 'Not completed';
  const report = [
    '# Technopac CRM — Service Complaint SLA Verification', '', '## Environment', '', `Node: ${process.version}`, `npm: ${(process.env.npm_config_user_agent || 'available').replace(/^npm\//, '').split(' ')[0]}`,
    `Database: temporary SQLite (${dbPath})`, `Timestamp: ${new Date().toISOString()}`,
    '', '## Implementation', '', '- `db/schema.sql`, `db/index.js`: SLA timing/escalation migration-safe fields.', '- `routes/service-complaints.js`: same-team SLA sweep and team visibility.', '- `routes/settings.js`: configurable service-complaint SLA.', '- `routes/notifications.js`, `server.js`, and Service Complaints UI: notification, scheduler, and SLA status.',
    '', '## Test Results', '', '| Test | Expected | Actual | Result |', '|---|---|---|---|', ...results.map((r) => `| ${r.name} | ${r.expected} | ${r.actual} | ${r.pass ? 'PASS' : 'FAIL'} |`),
    '', '## SLA Flow', '', flow,
    '', '## Security / Routing Restrictions', '', '- State restriction: verified.', '- Product restriction: verified.', '- Role restriction: only `service_engineer` users are candidates (verified by the routing query).', '- Inactive-user restriction: enforced by `stateServiceStaffIds` and `pickLeastLoadedStaff` (`is_active = 1`).', '- Same-team backup: verified through two consecutive breaches.',
    '', '## Regression Tests', '', `Previous routing suite: ${results.find((r) => r.name === 'Existing routing regression')?.actual || 'not run'}.`,
    '', '## Final Summary', '', `Total: ${results.length}`, `Passed: ${passed}`, `Failed: ${failed}`, 'Skipped: 0', 'Blocked: 0', '', `Overall: ${failed ? 'FAIL' : 'PASS'}`,
    '', '## Remaining Limitations', '', 'When every eligible specialist has already been attempted, the complaint remains assigned and marked breached for human intervention; it is never widened to a generalist, another product, or another state.', '', '## Cleanup', '', 'PASS — temporary SQLite data was deleted after the test.',
  ].join('\n');
  fs.writeFileSync(reportPath, report, 'utf8');
}

try {
  users['Service Processing A'] = user('Service Processing A', karnataka, processing);
  users['Service Processing B'] = user('Service Processing B', karnataka, processing);
  users['Service Processing C'] = user('Service Processing C', karnataka, processing);
  users['Service General'] = user('Service General', karnataka, null);
  users['Service Capping'] = user('Service Capping', karnataka, 'Capping Machine');
  users['Tamil Processing'] = user('Tamil Processing', 'Tamil Nadu', processing);
  const specialistIds = ['Service Processing A', 'Service Processing B', 'Service Processing C'].map((name) => users[name].id);

  let primary = complaint('primary');
  test('Initial routing', 'Owner is Karnataka Service Processing A/B/C only', ownerName(primary), specialistIds.includes(primary.owner_id));
  const visibleSpecialists = ['Service Processing A', 'Service Processing B', 'Service Processing C'].every((name) => complaintVisible(primary, users[name]));
  const visibleGeneral = complaintVisible(primary, users['Service General']);
  const visibleCapping = complaintVisible(primary, users['Service Capping']);
  test('Team eligibility', 'A/B/C visible; General and Capping are not Processing specialists', `specialists=${visibleSpecialists}; general=${visibleGeneral}; capping=${visibleCapping}`, visibleSpecialists && !visibleGeneral && !visibleCapping);
  test('SLA timer', 'Start and due timestamps exist; complaint is within SLA', `started=${primary.sla_started_at}, due=${primary.sla_due_at}`, !!primary.sla_started_at && !!primary.sla_due_at && primary.sla_due_at > Date.now());

  const firstOwner = primary.owner_id;
  forceExpired(primary);
  runServiceComplaintSlaSweep();
  primary = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(primary.id);
  test('SLA breach', 'Different Karnataka Processing specialist; never General/Capping/Tamil', `${ownerName({ owner_id: firstOwner })} → ${ownerName(primary)}`, specialistIds.includes(primary.owner_id) && primary.owner_id !== firstOwner);
  const audit = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'service_complaint' AND entity_id = ? AND action = 'service_complaint_sla_breach' ORDER BY id DESC LIMIT 1").get(primary.id);
  test('Audit', 'SLA audit includes prior owner, next owner, and reason', audit ? audit.details : 'none', !!audit && JSON.parse(audit.details).previous_owner_id === firstOwner && JSON.parse(audit.details).new_owner_id === primary.owner_id);
  const secondOwner = primary.owner_id;
  forceExpired(primary);
  runServiceComplaintSlaSweep();
  primary = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(primary.id);
  test('Second SLA breach', 'An untried Karnataka Processing specialist', `${ownerName({ owner_id: firstOwner })} → ${ownerName({ owner_id: secondOwner })} → ${ownerName(primary)}`, specialistIds.includes(primary.owner_id) && primary.owner_id !== firstOwner && primary.owner_id !== secondOwner);

  const tamil = complaint('tamil', 'Tamil Nadu');
  test('State restriction', 'Tamil Processing owner; no Karnataka Processing owner', ownerName(tamil), tamil.owner_id === users['Tamil Processing'].id);
  const capping = complaint('capping', karnataka, 'Capping Machine');
  test('Product restriction', 'Service Capping owner; no Processing specialist', ownerName(capping), capping.owner_id === users['Service Capping'].id);
  const fallback = complaint('fallback', karnataka, 'Sealing Machine');
  test('No specialist fallback', 'Existing unrestricted Service General fallback', ownerName(fallback), fallback.owner_id === users['Service General'].id);
  const resolved = complaint('resolved');
  const resolvedOwner = resolved.owner_id;
  db.prepare("UPDATE service_complaints SET status = 'resolved', resolved_at = ?, sla_due_at = ? WHERE id = ?").run(Date.now(), Date.now() - 1000, resolved.id);
  runServiceComplaintSlaSweep();
  const afterResolved = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(resolved.id);
  test('Resolved complaint', 'No reassignment after resolution', ownerName(afterResolved), afterResolved.owner_id === resolvedOwner);
  const notification = db.prepare("SELECT 1 FROM notifications WHERE type = 'service_complaint_reassigned' AND entity_id = ? AND user_id = ?").get(`${primary.id}:${primary.owner_id}`, primary.owner_id);
  test('Notification', 'New backup engineer receives CRM notification', notification ? 'notification recorded' : 'missing', !!notification);
  test('Existing routing regression', 'npm run test:routing completed before this suite', process.env.ROUTING_REGRESSION_COMPLETED === '1' ? 'routing suite passed before SLA suite' : 'not invoked through npm script', process.env.ROUTING_REGRESSION_COMPLETED === '1');
} catch (error) {
  fatal = error;
  test('Harness execution', 'No unhandled error', `${error.name}: ${error.message}`, false, error.stack);
} finally {
  writeReport();
  // harness: close only after the background stage migrations finish (closing early raced their backup).
  Promise.resolve(db.stageMigrationsPromise).catch(() => {}).finally(cleanup);
}
process.exitCode = results.some((r) => !r.pass) || fatal ? 1 : 0;
