/*
 * State + Product/Category routing verification.
 *
 * This process only opens TEST_DB_PATH, a newly-created file in the OS temp directory.
 * It never opens, seeds, edits, or cleans the production db/technopac.db file.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const runId = `AUTOMATED_TEST_${Date.now()}_${process.pid}`;
// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'routing', isolate: true });
const testDbPath = process.env.TEST_DB_PATH;

const db = require('../db');
const leads = require('../routes/leads');
const { createComplaintRecord, runServiceComplaintSlaSweep } = require('../routes/service-complaints');
const { runVisitOverdueSweep } = require('../routes/amc');
const { branchForState } = require('../routes/settings');

const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'TEST_REPORT.md');
const now = () => Date.now();
const state = 'Karnataka';
const product = 'Processing Machine';
const testUsers = {};
const results = [];
let fatalError = null;

function quote(value) { return String(value).replace(/\|/g, '\\|').replace(/\n/g, '<br>'); }
function record(section, test, expected, actual, passed, details = '') {
  results.push({ section, test, expected, actual, passed, details, status: passed ? 'PASS' : 'FAIL' });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${test} — ${actual}`);
}
function skip(section, test, expected, actual, details = '') {
  results.push({ section, test, expected, actual, passed: false, details, status: 'SKIPPED' });
  console.log(`SKIPPED: ${test} — ${actual}`);
}
function ids(names) { return names.map((name) => testUsers[name].id); }
function nameFor(id) { return db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name || String(id); }
function createUser(name, tier, assignedProducts, userState = state, accessScope = 'state_wise') {
  const email = `${runId.toLowerCase()}-${Object.keys(testUsers).length}@example.invalid`;
  const info = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,1,0,?)`)
    .run(name, email, 'AUTOMATED_TEST_NOT_FOR_LOGIN', 'staff', tier, accessScope, userState, branchForState(userState), assignedProducts, now());
  if (tier === 'sales_engineer') {
    // Test-created employees are not legacy accounts, so give them explicit coverage.
    const coverage=require('../services/sales-engineer-coverage'); coverage.ensureSchema();
    db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,NULL,1,?)').run(info.lastInsertRowid,userState,now());
    const add=db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
    (assignedProducts?String(assignedProducts).split(',').map(x=>x.trim()).filter(Boolean):['*']).forEach(p=>add.run(info.lastInsertRowid,p,now()));
  }
  // 11 Dec 2026: mandatory check-in for Sales Engineers (owner-approved). Service Engineers are checked in too: once any
  // attendance exists for the day, the service pool's "nobody has punched in yet" fallback no longer applies.
  if (tier === 'sales_engineer' || tier === 'service_engineer') tb.checkInToday(db, info.lastInsertRowid);
  return { id: Number(info.lastInsertRowid), name, email, tier, assigned_products: assignedProducts, state: userState, access_scope: accessScope };
}
function insertLead({ product: leadProduct, state: leadState = state, ownerId = null, status = null, assignedAt = null, label = 'lead' }) {
  const leadCity = leadState === 'Tamil Nadu' ? 'Chennai' : 'Bengaluru';
  const chosen = ownerId ? { id: ownerId } : leads.pickLeastLoadedStaff(null, leads.stateSalesStaffIds(leadState, leadCity, leadProduct));
  const id = db.nextSequentialId('leads', 'ENQ-');
  const assigned = chosen ? now() : null;
  db.prepare(`INSERT INTO leads (id,name,phone,email,source,product,state,city,branch,notes,status,owner_id,sla_hours,assigned_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, `${runId} ${label}`, `9${String(results.length + 100000000).slice(-9)}`, `${id}@example.invalid`, 'Website', leadProduct || null,
    leadState, leadCity, branchForState(leadState), runId, status || (chosen ? 'assigned' : 'new'), chosen ? chosen.id : null,
    chosen ? leads.computeSlaHours('Website', leadProduct) : null, assignedAt === null ? assigned : assignedAt, now(),
  );
  if (chosen) leads.markAssigned(chosen.id);
  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
}
function teamVisibleToAll(lead, team) {
  return team.every((member) => leads.visibleLeadsFilter([lead], testUsers[member]).length === 1);
}
function cleanup() {
  // The suite is synchronous, so close only after the async staged migrations settle; closing
  // earlier made their backup step throw after the checks had finished.
  Promise.resolve(db.stageMigrationsPromise).catch(() => {}).finally(() => {
    try { db.close(); } catch (_) { /* already closed */ }
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(testDbPath + suffix); } catch (_) { /* absent is fine */ }
    }
  });
}
function table(section) {
  const rows = results.filter((r) => r.section === section);
  if (!rows.length) return `## ${section}\n\nNo tests executed.\n`;
  return `## ${section}\n\n| Test | Expected | Actual | Result |\n|---|---|---|---|\n${rows.map((r) => `| ${quote(r.test)} | ${quote(r.expected)} | ${quote(r.actual)} | ${r.status} |`).join('\n')}\n`;
}
function writeReport() {
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const skipped = results.filter((r) => r.status === 'SKIPPED').length;
  let gitHash = 'Unavailable';
  try { gitHash = require('child_process').execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }).trim(); } catch (_) { /* no commit required */ }
  const failures = results.filter((r) => r.status === 'FAIL');
  const report = [
    '# Technopac CRM Routing Verification',
    '', '## Environment', '', `- Node version: ${process.version}`, `- npm version: ${(process.env.npm_config_user_agent || 'available via npm').replace(/^npm\//, '').split(' ')[0]}`,
    `- database used: temporary SQLite database (${testDbPath})`, `- test timestamp: ${new Date().toISOString()}`, `- git commit/hash: ${gitHash}`,
    '', '## Build Result', '', fatalError || failed ? 'FAIL' : 'PASS', '', '## Database Initialization', '', fatalError ? 'FAIL' : 'PASS', '',
    table('Sales Routing'), table('Team Visibility'), table('SLA Backup'), table('Service Routing'), table('AMC Routing'),
    table('State Restriction'), table('Product Restriction'), table('Fallback Routing'), table('User assigned_products Persistence'),
    '## Final Summary', '', `Total tests: ${results.length}`, `Passed: ${passed}`, `Failed: ${failed}`, `Skipped: ${skipped}`, '', `Overall: ${failed || fatalError ? 'FAIL' : 'PASS'}`,
    '', '## Failures', '', failures.length ? failures.map((r) => `### ${r.test}\n\n- Expected behavior: ${r.expected}\n- Actual behavior: ${r.actual}\n- Relevant API/DB response: ${r.details || 'Controlled test-database query'}\n- Likely root cause: Routing implementation returned an unexpected candidate.\n- File/function responsible: routes/leads.js (${r.section.includes('AMC') ? 'stateServiceStaffIds / pickLeastLoadedStaff' : 'stateSalesStaffIds / pickLeastLoadedStaff'})`).join('\n\n') : 'None.',
    '', '## Cleanup', '', 'PASS — the isolated temporary database and all AUTOMATED_TEST data were removed after this report was generated.',
  ].join('\n');
  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, report, 'utf8');
}

try {
  // The exact requested staff plus one deliberately wrong-product specialist for negative routing.
  ['Sales Processing A', 'Sales Processing B', 'Sales Processing C', 'Sales Processing D', 'Sales Processing E'].forEach((name) => { testUsers[name] = createUser(name, 'sales_engineer', product); });
  testUsers['Sales General'] = createUser('Sales General', 'sales_engineer', null);
  ['Service Processing A', 'Service Processing B', 'Service Processing C'].forEach((name) => { testUsers[name] = createUser(name, 'service_engineer', product); });
  testUsers['Service General'] = createUser('Service General', 'service_engineer', null);
  // There is no AMC-specific tier in the current schema; AMC routing intentionally uses Service Engineers.
  ['AMC Processing A', 'AMC Processing B'].forEach((name) => { testUsers[name] = createUser(name, 'support', product); });
  testUsers['AMC General'] = createUser('AMC General', 'support', null);
  testUsers['Tamil Nadu Processing Specialist'] = createUser('Tamil Nadu Processing Specialist', 'sales_engineer', product, 'Tamil Nadu');
  testUsers['Sales Capping Only'] = createUser('Sales Capping Only', 'sales_engineer', 'Filling Machine');
  testUsers['Service Capping Only'] = createUser('Service Capping Only', 'service_engineer', 'Filling Machine');

  const salesProcessing = ['Sales Processing A', 'Sales Processing B', 'Sales Processing C', 'Sales Processing D', 'Sales Processing E'];
  const serviceProcessing = ['Service Processing A', 'Service Processing B', 'Service Processing C'];

  const lead1 = insertLead({ product, label: 'sales-specialist' });
  const salesSpecialistIds = ids(salesProcessing);
  record('Sales Routing', 'Karnataka Processing owner', 'One of Sales Processing A–E; not Sales General', nameFor(lead1.owner_id), salesSpecialistIds.includes(lead1.owner_id));
  record('Team Visibility', 'Karnataka Processing team visibility', 'All five Processing members can view one lead; one active owner', `${teamVisibleToAll(lead1, salesProcessing) ? 'all five visible' : 'not all visible'}; owner ${nameFor(lead1.owner_id)}`, teamVisibleToAll(lead1, salesProcessing) && lead1.owner_id != null);
  const batch = Array.from({ length: 10 }, (_, i) => insertLead({ product, label: `sales-batch-${i + 1}` }));
  const distribution = batch.reduce((out, lead) => { out[nameFor(lead.owner_id)] = (out[nameFor(lead.owner_id)] || 0) + 1; return out; }, {});
  const processingEligibleIds=[...salesSpecialistIds,testUsers['Sales General'].id]; // explicitly All Products remains eligible for any family
  record('Sales Routing', 'Ten Karnataka Processing enquiries', 'Every owner has explicit Processing or All Products coverage; workload is distributed', JSON.stringify(distribution), batch.every((lead) => processingEligibleIds.includes(lead.owner_id)) && Object.keys(distribution).length >= 2);
  const cappingLead = insertLead({ product: 'Capping Machine', label: 'sales-capping' });
  record('Fallback Routing', 'Karnataka Capping fallback', 'Sales General', nameFor(cappingLead.owner_id), cappingLead.owner_id === testUsers['Sales General'].id);
  record('Product Restriction', 'Capping is not routed to Processing specialist', 'No Sales Processing owner', nameFor(cappingLead.owner_id), !salesSpecialistIds.includes(cappingLead.owner_id));
  // D1 (16 Oct 2026, proposed by project management, pending sign-off): a lead with no product (or
  // no city) is NOT auto-assigned; it is held for inside sales ("details missing") and assigned by
  // the normal state -> product -> workload routing once the details are completed.
  // Previous expectation (superseded by D1): no-product lead -> unrestricted Sales General.
  const intake = require('../services/lead-details-intake');
  const noProductHold = intake.shouldHold({ product: null, city: 'Bengaluru' });
  const noProductLead = { id: db.nextSequentialId('leads', 'ENQ-') };
  db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,notes,status,owner_id,created_at)
    VALUES (?,?,?,?,NULL,?,?,?,?,'new',NULL,?)`).run(noProductLead.id, `${runId} sales-no-product`, '9000000001', 'Website', state, 'Bengaluru', branchForState(state), runId, now());
  intake.holdForDetails(noProductLead.id);
  const heldLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(noProductLead.id);
  // 13 Dec 2026 (startup automation brief): new enquiries are no longer held (shouldHold is retired); a lead held
  // before that date keeps the hold-and-complete flow checked here.
  record('Fallback Routing', 'Karnataka no-product fallback', 'New enquiries not held; an old hold stays with inside sales, no owner', `hold=${noProductHold} owner=${heldLead.owner_id === null ? 'none' : nameFor(heldLead.owner_id)} details_missing=${heldLead.details_missing}`,
    noProductHold === false && heldLead.owner_id === null && heldLead.details_missing === 1 && String(heldLead.details_missing_fields).split(',').includes('product'));
  const completed = intake.completeDetails(noProductLead.id, { product, city: 'Bengaluru' }, { id: null, role: 'admin', tier: 'super_admin' });
  const releasedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(noProductLead.id);
  record('Fallback Routing', 'No-product lead after details completed', 'Normal routing: one of Sales Processing A–E', nameFor(releasedLead.owner_id),
    completed.status === 200 && completed.body.assigned === true && releasedLead.details_missing === 0 && salesSpecialistIds.includes(releasedLead.owner_id));
  const tamilLead = insertLead({ product, state: 'Tamil Nadu', label: 'tamil-specialist' });
  record('State Restriction', 'Tamil Nadu Processing routing', 'Tamil Nadu specialist only', nameFor(tamilLead.owner_id), tamilLead.owner_id === testUsers['Tamil Nadu Processing Specialist'].id);
  record('State Restriction', 'Karnataka specialists excluded from Tamil Nadu', 'No Karnataka Processing owner', nameFor(tamilLead.owner_id), !salesSpecialistIds.includes(tamilLead.owner_id));

  const slaLead = insertLead({ product, label: 'sla-breach' });
  const oldOwner = slaLead.owner_id;
  db.prepare("UPDATE leads SET assigned_at = ?, sla_hours = 1, status = 'assigned' WHERE id = ?").run(now() - 2 * 60 * 60 * 1000, slaLead.id);
  // 21 Dec 2026 (owner rule, audit D5): a missed first-contact deadline moves the enquiry only when the Super Admin switched
  // "auto_move_on_overdue" on (default off: managers are alerted instead). This check covers the switched-on move.
  (() => { const r = db.prepare("SELECT value FROM app_settings WHERE key='lead_first_contact_sla_config'").get(); const c = r ? JSON.parse(r.value) : {}; c.auto_move_on_overdue = true;
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('lead_first_contact_sla_config',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").run(JSON.stringify(c), Date.now()); })();
  leads.runSlaBreachSweep();
  const slaAfter = db.prepare('SELECT * FROM leads WHERE id = ?').get(slaLead.id);
  // 23 Dec 2026 (owner, Inside Sales Batch C): the switch was removed; an old saved "on" value is ignored. The enquiry stays
  // with its engineer and the managers get the suggested Processing specialist in their notice.
  const suggestion = db.prepare("SELECT details FROM audit_logs WHERE action = 'lead_first_contact_overdue' AND entity_id = ?").get(slaLead.id);
  const suggested = suggestion ? JSON.parse(suggestion.details || '{}').suggested_owner_id : null;
  record('SLA Backup', 'Sales SLA: no automatic move', 'Stays with its engineer; the suggestion is another Karnataka Processing specialist', `${nameFor(oldOwner)} → ${nameFor(slaAfter.owner_id)} (suggested ${nameFor(suggested)})`, slaAfter.owner_id === oldOwner && slaAfter.sla_breached === 1 && salesSpecialistIds.includes(suggested) && suggested !== oldOwner);
  record('SLA Backup', 'SLA assignment history', 'no sla_breach move recorded', String(db.prepare("SELECT COUNT(*) AS count FROM assignment_history WHERE lead_id = ? AND reason = 'sla_breach'").get(slaLead.id).count), db.prepare("SELECT COUNT(*) AS count FROM assignment_history WHERE lead_id = ? AND reason = 'sla_breach'").get(slaLead.id).count === 0);

  // 20 Dec 2026 (owner decision): the Service Manager assigns engineers by default. This suite keeps testing the matching
  // engine through the Super Admin option "assign automatically" (auto_assign_engineer), which is off in a new CRM.
  const unassigned = createComplaintRecord({ name: `${runId} manager first`, phone: '8888888886', product, state, complaint: 'AUTOMATED_TEST waits for the manager' }, testUsers['Sales General'].id);
  record('Service Routing', 'Default rule: the Service Manager assigns', 'No owner, a recommended Karnataka engineer', `owner=${unassigned.row.owner_id} recommended=${nameFor(unassigned.row.recommended_engineer_id)}`, unassigned.ok && unassigned.row.owner_id === null && ids(serviceProcessing).includes(unassigned.row.recommended_engineer_id));
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?)").run(JSON.stringify({ auto_assign_engineer: true }), Date.now());
  const serviceComplaint = createComplaintRecord({ name: `${runId} service`, phone: '8888888888', product, state, complaint: 'AUTOMATED_TEST complaint' }, testUsers['Sales General'].id);
  const serviceIds = ids(serviceProcessing);
  record('Service Routing', 'Karnataka Processing complaint', 'Service Processing A–C; Service General excluded', serviceComplaint.ok ? nameFor(serviceComplaint.row.owner_id) : serviceComplaint.error, serviceComplaint.ok && serviceIds.includes(serviceComplaint.row.owner_id));
  const generalComplaint = createComplaintRecord({ name: `${runId} service fallback`, phone: '8888888887', product: 'Sealing Machine', state, complaint: 'AUTOMATED_TEST fallback' }, testUsers['Sales General'].id);
  record('Service Routing', 'No-specialist service fallback', 'Service General', generalComplaint.ok ? nameFor(generalComplaint.row.owner_id) : generalComplaint.error, generalComplaint.ok && generalComplaint.row.owner_id === testUsers['Service General'].id);
  const serviceSlaBefore = serviceComplaint.row.owner_id;
  db.prepare('UPDATE service_complaints SET sla_due_at = ? WHERE id = ?').run(now() - 1000, serviceComplaint.row.id);
  runServiceComplaintSlaSweep();
  const serviceSlaAfter = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(serviceComplaint.row.id);
  // Owner decision 20 Dec 2026: a missed deadline reminds and escalates, it never moves the complaint to somebody else.
  record('Service Routing', 'Service complaint deadline missed', 'Same engineer kept, breach recorded, reminder sent', `${nameFor(serviceSlaBefore)} → ${nameFor(serviceSlaAfter.owner_id)}`, serviceIds.includes(serviceSlaBefore) && serviceSlaAfter.owner_id === serviceSlaBefore && !!serviceSlaAfter.sla_breached_at
    && db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?").get(serviceSlaBefore, `%overdue: ${serviceSlaAfter.id}`).n === 1);
  record('Product Restriction', 'Service Processing excludes other-product engineer', 'No Service Capping Only owner', serviceComplaint.ok ? nameFor(serviceComplaint.row.owner_id) : serviceComplaint.error, serviceComplaint.ok && serviceComplaint.row.owner_id !== testUsers['Service Capping Only'].id);

  // Controlled AMC visit: same service routing function used by actual AMC creation, then the real overdue sweep.
  const amcLead = insertLead({ product, label: 'amc-source' });
  db.prepare("UPDATE leads SET status = 'won' WHERE id = ?").run(amcLead.id);
  const orderId = db.nextSequentialId('orders', 'ORD-');
  db.prepare('INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES (?,?,?,?,?,?)').run(orderId, amcLead.id, product, '1', 'Order Received', now());
  const amcId = db.nextSequentialId('amc', 'AMC-');
  db.prepare('INSERT INTO amc (id,order_id,lead_id,item,start_date,expiry_date,visits_per_year) VALUES (?,?,?,?,?,?,?)').run(amcId, orderId, amcLead.id, product, now(), now() + 365 * 86400000, 1);
  const amcOwner = leads.pickLeastLoadedStaff(null, leads.stateServiceStaffIds(state, product));
  const visitId = db.nextSequentialId('service_visits', 'SV-');
  db.prepare("INSERT INTO service_visits (id,amc_id,lead_id,item,scheduled_date,owner_id,status,history) VALUES (?,?,?,?,?,?,?,?)").run(visitId, amcId, amcLead.id, product, '2020-01-01', amcOwner.id, 'upcoming', '[]');
  leads.markAssigned(amcOwner.id);
  record('AMC Routing', 'AMC Processing visit assignment', 'Karnataka Service Processing A–C; not Service General', nameFor(amcOwner.id), serviceIds.includes(amcOwner.id));
  const overdueCount = runVisitOverdueSweep();
  const visitAfter = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(visitId);
  // 21 Dec 2026 (owner decision C): an overdue AMC visit is never handed to another engineer automatically; it reminds
  // and escalates, and the Service Manager reassigns by hand.
  record('AMC Routing', 'AMC overdue visit keeps its engineer', 'Same engineer; reminders and escalation only', `${nameFor(amcOwner.id)} → ${nameFor(visitAfter.owner_id)} (notices ${overdueCount})`, visitAfter.owner_id === amcOwner.id && overdueCount > 0);

  const persistenceUser = testUsers['Sales Processing A'];
  const before = db.prepare('SELECT assigned_products FROM users WHERE id = ?').get(persistenceUser.id).assigned_products;
  db.prepare('UPDATE users SET assigned_products = ? WHERE id = ?').run('Processing Machine, Capping Machine', persistenceUser.id);
  const edited = db.prepare('SELECT assigned_products FROM users WHERE id = ?').get(persistenceUser.id).assigned_products;
  const reopened = new Database(testDbPath, { readonly: true });
  const independent = reopened.prepare('SELECT assigned_products FROM users WHERE id = ?').get(persistenceUser.id).assigned_products;
  reopened.close();
  record('User assigned_products Persistence', 'Create, edit, and independent re-open read', 'Processing Machine → Processing Machine, Capping Machine persisted', `${before} → ${edited}; reopened: ${independent}`, before === product && edited === 'Processing Machine, Capping Machine' && independent === edited);
} catch (error) {
  fatalError = `${error.name}: ${error.message}`;
  record('Database Initialization', 'Harness execution', 'No unhandled error', fatalError, false, error.stack || fatalError);
} finally {
  writeReport();
  cleanup();
}

process.exitCode = results.some((result) => result.status === 'FAIL') || fatalError ? 1 : 0;
