'use strict';
// Run: node scripts/inside-sales-automation-preview.js  (TEST ONLY; never against the live DB)
// Startup-friendly Inside Sales automation preview (owner's brief 13 Dec 2026). Isolated throw-away DB, fictional
// engineers and customers, port 5074. "State-level fallback" and "Accept general / unknown machine enquiries" are switched
// ON here only, for the fictional engineers; the working database and real employees are never touched.
// Nothing is e-mailed or sent (SMTP / WhatsApp blanked); no advertising provider is contacted (payloads are simulated).
// Ctrl+C stops it and the temp folder is removed.
const REPO = require('path').join(__dirname, '..');
const tb = require(`${REPO}/test/_bootstrap`);
tb.setup({ name: 'inside-sales-automation-preview', isolate: true });
const bcrypt = require(`${REPO}/node_modules/bcryptjs`);
const jwt = require(`${REPO}/node_modules/jsonwebtoken`);
const { db } = tb.initIsolatedDb();
const { SECRET } = require(`${REPO}/middleware/auth`);
const PORT = Number(process.env.PREVIEW_PORT || 5074);
const PASS = 'IsAuto@2026';
let server;
const istDate = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
async function api(uid, method, route, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) console.log('seed note', method, route, res.status, JSON.stringify(j).slice(0, 160));
  return { status: res.status, body: j };
}

async function run({ keepAlive = true } = {}) {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const hash = bcrypt.hashSync(PASS, 10);
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const policy = require(`${REPO}/services/assignment-policy`); policy.ensureSchema();
  const cov = require(`${REPO}/services/sales-engineer-coverage`); cov.ensureSchema();
  require(`${REPO}/services/intake-workflow`).ensureSchema();
  require(`${REPO}/services/inside-sales-corrections`).ensureSchema(); require(`${REPO}/services/lead-details-intake`).ensureSchema();

  const addUser = (name, email, tier, state, scope, languages) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,languages,created_at)
    VALUES(?,?,?,'staff',?,?,?,?,1,0,'Active',?,?)`).run(name, email, hash, tier, scope, state, state, languages || 'English', Date.now()).lastInsertRowid);
  const checkIn = (uid) => { const now = Date.now(); db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?,?,?,'checked_in',?,'[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, istDate(), now, now); };
  const setCoverage = (uid, state, cities, products, general) => {
    db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(uid); db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(uid);
    const add = db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
    if (cities === 'ALL') add.run(uid, state, null, 1, Date.now()); else cities.forEach((c) => add.run(uid, state, c, 0, Date.now()));
    products.forEach((p) => db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)').run(uid, p, Date.now()));
    db.prepare('UPDATE users SET accepts_general_enquiries=? WHERE id=?').run(general ? 1 : 0, uid);
  };

  // Only the fictional team below receives enquiries in this preview.
  db.prepare('DELETE FROM sales_engineer_state_coverage').run(); db.prepare('DELETE FROM sales_engineer_product_coverage').run();
  const SA = db.prepare("SELECT id FROM users WHERE tier='super_admin' ORDER BY id LIMIT 1").get().id;
  db.prepare(`UPDATE users SET email='sa.auto@technopac.test', password_hash=?, must_change_password=0, is_active=1${ucols.includes('mfa_required') ? ', mfa_required=0' : ''} WHERE id=?`).run(hash, SA);
  const IS = addUser('Demo Inside Sales', 'is.auto@technopac.test', 'inside_sales', null, 'all_india');
  const SM = addUser('Demo Sales Manager KA', 'sm.auto@technopac.test', 'sales_manager', 'Karnataka', 'state_wise');
  const AMC = addUser('Demo AMC Coordinator KA', 'amc.auto@technopac.test', 'amc_coordinator', 'Karnataka', 'state_wise');
  // 13 Dec 2026 (reminders / escalation brief): State Head and IT Administrator logins for the escalation ladder and the
  // IT 'Automation by panel' view. Fictional accounts in the throw-away DB only.
  const SH = addUser('Demo State Head KA', 'sh.auto@technopac.test', 'state_head', 'Karnataka', 'state_wise');
  const IT = addUser('Demo IT Administrator', 'it.auto@technopac.test', 'crm_admin', null, 'all_india');
  const A = addUser('Engineer A (Bengaluru)', 'se-a.auto@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only', 'English, Kannada');
  const B = addUser('Engineer B (Mysuru)', 'se-b.auto@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only', 'English, Hindi');
  const C = addUser('Engineer C (Hubballi)', 'se-c.auto@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only', 'English, Tamil');
  const D = addUser('Engineer D (Bengaluru, Filling only)', 'se-d.auto@technopac.test', 'sales_engineer', 'Karnataka', 'self_leads_only');
  const T = addUser('Engineer T (Chennai)', 'se-t.auto@technopac.test', 'sales_engineer', 'Tamil Nadu', 'self_leads_only', 'English, Tamil');
  setCoverage(A, 'Karnataka', ['Bengaluru'], ['*'], true);
  setCoverage(B, 'Karnataka', ['Mysuru'], ['*'], true);
  setCoverage(C, 'Karnataka', ['Hubballi'], ['*'], true);
  setCoverage(D, 'Karnataka', ['Bengaluru'], ['Filling Machine'], false);
  setCoverage(T, 'Tamil Nadu', ['Chennai'], ['Filling Machine'], false); // limited products, no general flag -> "Not Sure" waits in Tamil Nadu
  if (ucols.includes('mfa_required')) db.prepare("UPDATE users SET mfa_required=0 WHERE email LIKE '%.auto@technopac.test'").run();
  db.prepare('DELETE FROM attendance WHERE work_date=?').run(istDate());
  [IS, SM, AMC, SH, IT, A, B, C, D, T].forEach(checkIn);
  // Existing workload: A 12, B 5, C 8 open enquiries -> B wins a state-only "Not Sure" enquiry.
  let n = 0; const filler = (uid, k, city) => { for (let i = 0; i < k; i += 1) { n += 1; db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,status,owner_id,disposition,created_at,request_type)
    VALUES (?,?,?,'Website','Filling Machine','Karnataka',?,'contacted',?,'interested',?,'sales')`).run(`ENQ-W${String(n).padStart(3, '0')}`, `Existing customer ${n}`, `70000${String(n).padStart(5, '0')}`, city, uid, Date.now() - 2 * 86400000); } };
  filler(A, 12, 'Bengaluru'); filler(B, 5, 'Mysuru'); filler(C, 8, 'Hubballi');
  const mysuru = db.prepare("SELECT id FROM india_location_master WHERE state='Karnataka' AND city='Mysuru'").get();
  if (mysuru) db.prepare("INSERT OR IGNORE INTO india_location_aliases(location_id,alias,source,verification_status) VALUES(?,?,?,'verified')").run(mysuru.id, 'Mysore', 'Preview fixture: common spelling');
  db.prepare("INSERT INTO dealers (id,name,status,state,assigned_sales_rep_id,created_at) VALUES ('DLR-P001','Demo Dealer Hubballi','active','Karnataka',?,?)").run(C, Date.now());
  // An enquiry held under the old "details missing" rule, for the Super Admin preview / re-evaluate card.
  db.prepare(`INSERT INTO leads (id,name,phone,source,state,status,created_at,request_type,details_missing,details_missing_fields) VALUES ('ENQ-HELD-01','Old Held Customer','9000000001','Website','Karnataka','new',?,'sales',1,'product,city')`).run(Date.now() - 3 * 86400000);

  tb.findFreePort = async () => PORT;
  // The automation monitor jobs run in the preview too (first-contact ladder + exception sweep), against the throw-away DB.
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', AUTO_ASSIGN_SWEEP: '1', FIRST_CONTACT_SWEEP: '1', EXCEPTION_ESCALATION_SWEEP: '1', AUTOMATION_STARTUP_DELAY_MS: '5000' } });
  // Super Admin switches the state-level fallback on through the real endpoint, with a reason (audited).
  await api(SA, 'PATCH', '/settings/assignment-rules', { state_level_fallback: true, reason: 'Preview only: city is often missing in startup ad enquiries' });

  const ingest = require(`${REPO}/routes/webhook`).ingestLeadRecord;
  let p = 0; const ph = () => `98450${String(10000 + (++p)).padStart(5, '0')}`;
  const made = [];
  const sim = (label, over) => { const r = ingest({ source: 'Website', phone: ph(), company: `${label.split(':')[0]} Foods`, message: `Simulated payload: ${label}`, ...over }); made.push([label, r.lead_id]); return r; };
  sim('Not Sure, state only (fallback -> B)', { name: 'Karthik Rao', state: 'Karnataka' });
  sim('Known machine, state only (fallback + product -> D)', { name: 'Anita Shah', state: 'Karnataka', product: 'Filling Machine' });
  sim('Known machine + city', { name: 'Ravi Kumar', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' });
  sim('Unlisted machine kept as written', { name: 'Leela Das', state: 'Karnataka', city: 'Bengaluru', product: 'Rice bag stitching robot' });
  sim('City only (state from verified city)', { name: 'Imran Pasha', city: 'Mysuru' });
  sim('Spelling corrected (Mysore -> Mysuru)', { name: 'Sowmya H', state: 'Karnataka', city: 'Mysore' });
  sim('Name not provided', { name: '', state: 'Karnataka', city: 'Hubballi' });
  sim('E-mail only (e-mail follow-up task)', { name: 'Neha Jain', phone: undefined, email: 'neha.demo@example.test', state: 'Karnataka', city: 'Bengaluru' });
  sim('Dealer enquiry (dealer rep C)', { name: 'Dealer Customer', state: 'Karnataka', dealer_id: 'DLR-P001' });
  // Left unresolved on purpose for manual testing.
  sim('UNRESOLVED: uncertain spelling Mysuuru', { name: 'Prakash M', state: 'Karnataka', city: 'Mysuuru' });
  sim('UNRESOLVED: ambiguous city Hosur, no state', { name: 'Hosur Buyer', city: 'Hosur' });
  sim('UNRESOLVED: city/state mismatch', { name: 'Mismatch Buyer', state: 'Tamil Nadu', city: 'Mysuru' });
  sim('UNRESOLVED: no state, no city', { name: 'Unknown Place Buyer' });
  sim('UNRESOLVED: Not Sure in Tamil Nadu (no all-products / general engineer)', { name: 'Chennai Buyer', state: 'Tamil Nadu', city: 'Chennai' });
  sim('UNRESOLVED: no engineer for Andhra Pradesh', { name: 'Vijayawada Buyer', state: 'Andhra Pradesh' });
  sim('UNRESOLVED: request type to confirm', { name: 'Unclear Buyer', state: 'Karnataka', city: 'Bengaluru', request_type: 'review' });
  const lang = sim('Language: needs Bengali (no speaker -> waits)', { name: 'Kolkata Visitor', state: 'Karnataka' });
  const lu = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(lang.lead_id);
  if (lu && lu.owner_id) await api(lu.owner_id, 'POST', `/leads/${lang.lead_id}/language-handover`, { language: 'Bengali', note: 'Customer speaks Bengali only' });
  // ---- First-contact SLA demo (13 Dec 2026): overdue enquiries at each escalation level, an unanswered call that does not
  // stop the ladder, one contacted in time, and a follow-up task due today. Timings are backdated on fictional records only;
  // the business deadline (4 h) and ladder waits are the defaults.
  const sla = require(`${REPO}/services/lead-first-contact-sla`); sla.ensureSchema();
  db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('first_contact_ladder_since',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(Date.now() - 7 * 86400000), Date.now());
  const HOUR = 3600000; let q = 0;
  const slaLead = (owner, hoursAgo, city, over = {}) => { q += 1; const id = `ENQ-SLA-${String(q).padStart(2, '0')}`; const at = Date.now() - hoursAgo * HOUR;
    db.prepare(`INSERT INTO leads (id,name,company,phone,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at)
      VALUES (?,?,?,?,'Website','Filling Machine','Karnataka',?,'Karnataka',?,?,?,4,?,'sales',?,?)`).run(id, over.name || `SLA Demo Buyer ${q}`, `SLA Demo Foods ${q}`, `91100${String(q).padStart(5, '0')}`, city, over.status || 'assigned', owner, at, at - 60000, over.disposition || null, over.contacted || null);
    return id; };
  const s1 = slaLead(A, 6, 'Bengaluru', { name: 'Overdue - State Head told' });
  const s2 = slaLead(C, 26, 'Hubballi', { name: 'Overdue - escalated to Super Admin' });
  const s3 = slaLead(B, 5, 'Mysuru', { name: 'Unanswered call - still overdue', disposition: 'rnr', contacted: Date.now() - 2 * HOUR });
  const s4 = slaLead(B, 1, 'Mysuru', { name: 'Due within the next hours' });
  const s5 = slaLead(A, 3, 'Bengaluru', { name: 'Contacted in time', status: 'contacted', disposition: 'interested', contacted: Date.now() - 2.5 * HOUR });
  sla.markValidContact(s5, Date.now() - 2.5 * HOUR);
  const swept = sla.runSweep(Date.now());
  const smUser = db.prepare('SELECT * FROM users WHERE id=?').get(SM);
  const esc = sla.escalateManual(s2, smUser, 'Preview: no customer contact for over a day');
  db.prepare("INSERT INTO tasks (id, lead_id, type, status, due_date, owner_id, created_at) VALUES ('TSK-SLA-1', ?, 'follow_up', 'open', ?, ?, ?)").run('ENQ-W001', istDate(), A, Date.now());
  console.log(`SLA demo: ${[s1, s2, s3, s4, s5].join(', ')} | sweep ${JSON.stringify(swept)} | ${s2} escalated -> ${esc.level_label || esc.error}`);
  const summary = made.map(([label, id]) => { const l = db.prepare('SELECT id,owner_id,assignment_basis,assignment_failure_reason FROM leads WHERE id=?').get(id) || {};
    const owner = l.owner_id ? db.prepare('SELECT name FROM users WHERE id=?').get(l.owner_id).name : '-';
    return `  ${String(id).padEnd(10)} ${label.padEnd(58)} -> ${owner}${l.assignment_failure_reason ? ` | ${l.assignment_failure_reason.slice(0, 70)}` : ''}`; });
  console.log('Demo enquiries:\n' + summary.join('\n'));
  console.log(`Logins (password ${PASS}): sa.auto@ (Super Admin), is.auto@ (Inside Sales), se-a.auto@ / se-b.auto@ / se-c.auto@ / se-d.auto@ (Sales Engineers), sm.auto@ (Sales Manager), sh.auto@ (State Head), it.auto@ (IT Administrator), amc.auto@ (AMC Coordinator) - all @technopac.test`);
  console.log(`PREVIEW READY ${server.baseUrl.replace('127.0.0.1', 'localhost')}/ (Ctrl+C to stop)`);
  if (keepAlive) setInterval(() => {}, 1 << 30);
  return { server, baseUrl: server.baseUrl, db };
}
// 23 Dec 2026 (Inside Sales Batch C): the browser suites load this preview in their own process (same isolated
// throw-away database, set up by tb.setup above) and stop its server themselves; run on its own it works as before.
if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });
else module.exports = { start: () => run({ keepAlive: false }), stop: async () => { if (server) await tb.stopChild(server.child); server = null; } };
