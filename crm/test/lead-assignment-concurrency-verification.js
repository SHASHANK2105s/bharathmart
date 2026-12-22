'use strict';
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-assignment-concurrency', isolate: true, env: { SMTP_HOST: '', SMTP_USER: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const path = require('path');
const { Worker } = require('worker_threads');
const { db, users } = tb.initIsolatedDb();
const coverage = require('../services/sales-engineer-coverage');
const assignment = require('../services/lead-assignment');
const results = [];
let verifiedCity = null;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
function worker(mode, data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(path.join(__dirname, 'lead-assignment-concurrency-worker.js'), { workerData: { mode, ...data }, env: process.env });
    w.once('message', resolve); w.once('error', reject); w.once('exit', (code) => { if (code && code !== 0) reject(new Error(`worker exited ${code}`)); });
  });
}
function addLead(id, fields = {}) {
  const lead = { id, name: `Concurrency ${id}`, phone: `98765${String(id).replace(/\D/g, '').slice(-5).padStart(5, '0')}`,
    source: 'Concurrency QA', product: 'Packaging Machine', state: 'Karnataka', city: verifiedCity, status: 'new',
    owner_id: null, created_at: Date.now(), ...fields };
  const columns = Object.keys(lead);
  db.prepare(`INSERT INTO leads (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`).run(...columns.map((k) => lead[k]));
  return lead;
}
async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  coverage.ensureSchema();
  const now = Date.now();
  const karnatakaCities = coverage.cityCatalog().get('Karnataka');
  verifiedCity = karnatakaCities && [...karnatakaCities.values()].find((city) => /bengaluru|bangalore/i.test(city));
  if (!verifiedCity) throw new Error('Concurrency fixture requires a verified Karnataka city.');
  const engineerIds = [users.seKA, db.prepare("INSERT INTO users(name,email,password_hash,role,tier,state,branch,is_active,availability_status,created_at) VALUES('Batch5 second engineer','b5-second@technopac.test','x','staff','sales_engineer','Karnataka','Karnataka',1,'Active',?)").run(now).lastInsertRowid];
  const otherKarnatakaEngineers = db.prepare("SELECT id FROM users WHERE role='staff' AND tier='sales_engineer' AND state='Karnataka'").all().map((row) => row.id).filter((id) => !engineerIds.includes(id));
  for (const id of otherKarnatakaEngineers) {
    db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(id);
    db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(id);
  }
  const addState = db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
  const addProduct = db.prepare("INSERT OR IGNORE INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,'*',?)");
  for (const id of engineerIds) {
    db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(id);
    db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(id);
    addState.run(id, 'Karnataka', verifiedCity, 0, now);
    addProduct.run(id, now);
  }
  tb.checkInToday(db, engineerIds); // 11 Dec 2026: mandatory check-in (owner-approved)
  const bulkIds = Array.from({ length: 40 }, (_, i) => `B5C-${String(i + 1).padStart(3, '0')}`);
  bulkIds.forEach((id) => addLead(id));
  const a = worker('assign', { leadIds: bulkIds.slice(0, 20) });
  const b = worker('assign', { leadIds: bulkIds.slice(20) });
  const concurrent = await Promise.all([a, b]);
  const concurrentResults = concurrent.flatMap((x) => x.results || []);
  const assigned = concurrentResults.filter((x) => x.assigned);
  check('two independent worker threads assign 40 simultaneous enquiries without lost or duplicate assignments', concurrent.every((x) => x.ok) && assigned.length === 40,
    `assigned=${assigned.length}; no_eligible=${concurrentResults.filter((x) => x.noEligible).length}; conflicts=${concurrentResults.filter((x) => x.conflict).length}; workers=${JSON.stringify(concurrent.map((x) => x.ok ? 'ok' : x.error))}`);
  const historyN = db.prepare(`SELECT COUNT(*) n FROM assignment_history WHERE lead_id IN (${bulkIds.map(() => '?').join(',')})`).get(...bulkIds).n;
  check('each concurrent assignment commits exactly one ownership history row', historyN === 40, `history=${historyN}`);
  const ownerCounts = db.prepare(`SELECT owner_id,COUNT(*) n FROM leads WHERE id IN (${bulkIds.map(() => '?').join(',')}) GROUP BY owner_id`).all(...bulkIds);
  const counts = ownerCounts.map((r) => r.n);
  check('serialized workload selection stays balanced across eligible Sales Engineers', ownerCounts.length === 2 && Math.max(...counts) - Math.min(...counts) <= 1, JSON.stringify(ownerCounts));
  const validOwners = new Set(db.prepare("SELECT id FROM users WHERE tier='sales_engineer' AND is_active=1").all().map((r) => r.id));
  check('all concurrent assignments belong to active Sales Engineers', db.prepare(`SELECT COUNT(*) n FROM leads WHERE id IN (${bulkIds.map(() => '?').join(',')}) AND owner_id NOT IN (${[...validOwners].map(() => '?').join(',')})`).get(...bulkIds, ...validOwners).n === 0);

  const contested = 'B5C-SAME-LEAD'; addLead(contested);
  const sameLead = await Promise.all([worker('assign', { leadIds: [contested], sendNotification: true }), worker('assign', { leadIds: [contested], sendNotification: true })]);
  const sameResults = sameLead.flatMap((x) => x.results || []);
  check('two workers targeting the same enquiry produce one winning assignment and one history event', sameLead.every((x) => x.ok && (x.results || []).length === 1) && sameResults.filter((x) => x.assigned).length === 1 && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(contested).n === 1, JSON.stringify(sameLead));
  check('one successful concurrent assignment emits one owner notification', db.prepare("SELECT COUNT(*) n FROM notifications WHERE lead_id=? AND type='new_enquiry'").get(contested).n === 1);

  const manualRaceId = 'B5C-MANUAL-AUTO-RACE'; addLead(manualRaceId);
  const manualAutoRace = await Promise.all([worker('manual', { leadId: manualRaceId, targetId: engineerIds[0] }), worker('assign', { leadIds: [manualRaceId] })]);
  const manualAutoResults = manualAutoRace.flatMap((x) => x.results || []);
  check('simultaneous manual and automatic assignment cannot create competing owners or duplicate history', manualAutoRace.every((x) => x.ok) && manualAutoResults.filter((x) => x.assigned).length === 1 && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(manualRaceId).n === 1, JSON.stringify(manualAutoRace));

  const recoveryId = 'B5-CAPTURE-IDEMPOTENCY';
  const payload = { external_lead_id: recoveryId, name: 'Concurrent Retry QA', phone: '9876543311', state: 'Karnataka', city: verifiedCity, product: 'Packaging Machine', source: 'Website' };
  const captures = await Promise.all([worker('capture', { payloads: [payload] }), worker('capture', { payloads: [payload] })]);
  const captured = db.prepare('SELECT id,owner_id FROM leads WHERE external_lead_id=?').all(recoveryId);
  check('replayed external webhook reference creates one enquiry across workers', captures.every((x) => x.ok) && captured.length === 1, `rows=${captured.length}`);
  check('concurrent webhook retry creates only one assignment-history event', db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(captured[0]?.id || '').n === (captured[0]?.owner_id ? 1 : 0));

  const rollbackId = 'B5C-ROLLBACK'; addLead(rollbackId);
  const beforeHistory = db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(rollbackId).n;
  const rollbackEmployee = assignment.choose(db.prepare('SELECT * FROM leads WHERE id=?').get(rollbackId));
  const assignedBeforeRollback = db.prepare('SELECT last_assigned_at FROM users WHERE id=?').get(rollbackEmployee.id).last_assigned_at;
  let rolledBack = false;
  try {
    assignment.withAssignmentLock(() => {
      const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(rollbackId);
      const employee = assignment.choose(lead);
      assignment.applyInTransaction(lead, employee, { requireUnassigned: true, historyReason: 'initial_assign' });
      throw new Error('controlled rollback');
    });
  } catch (_) { rolledBack = true; }
  check('database rollback removes owner, history and fairness changes together', rolledBack && db.prepare('SELECT owner_id FROM leads WHERE id=?').get(rollbackId).owner_id == null && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(rollbackId).n === beforeHistory && db.prepare('SELECT last_assigned_at FROM users WHERE id=?').get(rollbackEmployee.id).last_assigned_at === assignedBeforeRollback);

  const noCoverageId = 'B5C-NO-COVERAGE'; addLead(noCoverageId, { city: 'Unverified QA City' });
  const noCoverage = assignment.assignExisting(noCoverageId, { requireUnassigned: true, notify: false, audit: false });
  check('unverified city remains unassigned with a persisted failure reason', noCoverage.noEligible && db.prepare('SELECT owner_id,assignment_failure_reason FROM leads WHERE id=?').get(noCoverageId).owner_id == null && !!db.prepare('SELECT assignment_failure_reason FROM leads WHERE id=?').get(noCoverageId).assignment_failure_reason);

  const restricted = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,state,branch,is_active,availability_status,created_at)
    VALUES('Batch5 restricted engineer','b5-restricted@technopac.test','x','staff','sales_engineer','Karnataka','Karnataka',1,'Active',?)`).run(now).lastInsertRowid;
  coverage.validateAndSave(restricted, { states: [{ state: 'Karnataka', all_cities: false, cities: ['Mysuru'] }], all_products: true, product_families: [] });
  const bengaluruLead = { state: 'Karnataka', city: verifiedCity, product: 'Packaging Machine' };
  check('manual target revalidation rejects a valid engineer outside the enquiry city coverage', assignment.target(bengaluruLead, restricted) === null);
  check('manual target revalidation rejects an invalid employee id and a non-Sales-Engineer role', assignment.target(bengaluruLead, 'not-an-id') === null && assignment.target(bengaluruLead, users.shKA) === null);
  check('manual target revalidation rejects an unsupported state/city pair', assignment.target({ state: 'Tamil Nadu', city: verifiedCity, product: 'Packaging Machine' }, restricted) === null);
  db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(restricted);
  db.prepare("INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,'Processing Machine',?)").run(restricted, Date.now());
  check('manual target revalidation enforces structured product-family restrictions', assignment.target({ state: 'Karnataka', city: 'Mysuru', product: 'Capping Machine' }, restricted) === null);
  db.prepare("UPDATE users SET availability_status='On Break' WHERE id=?").run(restricted);
  check('availability changes take effect in backend assignment eligibility', assignment.target({ state: 'Karnataka', city: 'Mysuru', product: 'Packaging Machine' }, restricted) === null);
  db.prepare("UPDATE users SET availability_status='Active',is_active=0 WHERE id=?").run(restricted);
  check('inactive Sales Engineers are rejected for manual assignment', assignment.target({ state: 'Karnataka', city: 'Mysuru', product: 'Processing Machine' }, restricted) === null);

  const availabilityRaceId = 'B5C-AVAILABILITY-RACE'; addLead(availabilityRaceId);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(engineerIds[0]);
  db.prepare("UPDATE users SET availability_status='On Break' WHERE id=?").run(engineerIds[1]);
  let availabilityWorker;
  db.transaction(() => {
    availabilityWorker = worker('assign', { leadIds: [availabilityRaceId] });
    db.prepare("UPDATE users SET availability_status='On Break' WHERE id=?").run(engineerIds[0]);
  }).immediate();
  const availabilityResult = await availabilityWorker;
  check('availability changed while an assignment waits on the write lock is rechecked before selection', availabilityResult.ok && availabilityResult.results[0].noEligible && db.prepare('SELECT owner_id FROM leads WHERE id=?').get(availabilityRaceId).owner_id == null);

  const coverageRaceId = 'B5C-COVERAGE-RACE'; addLead(coverageRaceId);
  const alternateCity = [...karnatakaCities.values()].find((city) => city !== verifiedCity);
  if (!alternateCity) throw new Error('Concurrency fixture requires a second verified Karnataka city.');
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(engineerIds[0]);
  db.prepare("UPDATE users SET availability_status='On Break' WHERE id=?").run(engineerIds[1]);
  let coverageWorker;
  db.transaction(() => {
    coverageWorker = worker('assign', { leadIds: [coverageRaceId] });
    db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(engineerIds[0]);
    db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)').run(engineerIds[0], 'Karnataka', alternateCity, 0, Date.now());
  }).immediate();
  const coverageResult = await coverageWorker;
  check('coverage changed while an assignment waits on the write lock is rechecked before selection', coverageResult.ok && coverageResult.results[0].noEligible && db.prepare('SELECT owner_id FROM leads WHERE id=?').get(coverageRaceId).owner_id == null);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id IN (?,?)").run(...engineerIds);

  const leaverId = db.prepare("INSERT INTO users(name,email,password_hash,role,tier,state,branch,is_active,availability_status,created_at) VALUES('Batch5 leaver','b5-leaver@technopac.test','x','staff','sales_engineer','Karnataka','Karnataka',1,'Active',?)").run(Date.now()).lastInsertRowid;
  addState.run(leaverId, 'Karnataka', verifiedCity, 0, Date.now()); addProduct.run(leaverId, Date.now());
  const handoverId = 'B5C-LEAVER-HANDOVER'; addLead(handoverId, { owner_id: leaverId, status: 'assigned', assigned_at: Date.now() });
  db.prepare("UPDATE users SET is_active=0 WHERE id=?").run(leaverId);
  const handover = require('../services/leaver-handover').handOver(leaverId, users.admin);
  const handoverLead = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(handoverId);
  check('employee leaver handover uses an eligible Sales Engineer and records assignment history', handover.moved === 1 && engineerIds.includes(handoverLead.owner_id) && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(handoverId).n === 1);

  const noTarget = db.prepare("INSERT INTO users(name,email,password_hash,role,tier,state,branch,is_active,availability_status,created_at) VALUES('Batch5 no-target leaver','b5-no-target@technopac.test','x','staff','sales_engineer','Karnataka','Karnataka',1,'Active',?)").run(Date.now()).lastInsertRowid;
  addState.run(noTarget, 'Karnataka', verifiedCity, 0, Date.now()); addProduct.run(noTarget, Date.now());
  const noHandoverId = 'B5C-LEAVER-UNASSIGNED'; addLead(noHandoverId, { owner_id: noTarget, status: 'assigned', assigned_at: Date.now() });
  db.prepare("UPDATE users SET is_active=0 WHERE id IN (?,?)").run(...engineerIds);
  const noHandover = require('../services/leaver-handover').handOver(noTarget, users.admin);
  const releasedLead = db.prepare('SELECT owner_id,assignment_failure_reason FROM leads WHERE id=?').get(noHandoverId);
  check('leaver handover leaves enquiry unassigned with a reason when no eligible engineer remains', noHandover.unassigned === 1 && releasedLead.owner_id == null && !!releasedLead.assignment_failure_reason && db.prepare('SELECT COUNT(*) n FROM assignment_history WHERE lead_id=?').get(noHandoverId).n === 1);

  const ownersAssignedAt = db.prepare(`SELECT COUNT(*) n FROM leads WHERE id IN (${bulkIds.map(() => '?').join(',')}) AND owner_id IS NOT NULL`).get(...bulkIds).n;
  const histories = db.prepare(`SELECT COUNT(*) n FROM assignment_history WHERE lead_id IN (${bulkIds.map(() => '?').join(',')})`).get(...bulkIds).n;
  check('owner count and history count remain consistent after concurrency and retries', ownersAssignedAt === histories, `owners=${ownersAssignedAt}; history=${histories}`);
}
run().catch((e) => check('concurrency harness', false, e.stack || e.message)).finally(() => {
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  try { db.close(); } catch (_) {}
  process.exitCode = passed === results.length && passed ? 0 : 1;
});
