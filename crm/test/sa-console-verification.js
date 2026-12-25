'use strict';

// Super Admin Control Centre + Inside Sales administration (10 Dec 2026). Isolated disposable DB only; no messages sent.
// Checks: 18-panel registry and per-panel navigation (no cross-panel leakage), Super Admin-only access, real data on the
// Inside Sales pages, the reason/source audit trail, and that Control Centre changes govern the real Inside Sales
// behaviour (coverage -> assignment eligibility, SLA config -> deadline, sources -> source list, alerts -> notification
// delivery, location import -> city list). Also the State Head / Inside Sales privilege boundary fix.
const tb = require('./_bootstrap');
// 24 Dec 2026 (acceptance audit): its own fictional lead secret, so the result no longer depends on the developer's .env
// (without it the sources page names the missing setting, which the secret check below mistook for a leak).
const SA_LEAD_SECRET = 'sa-console-sample-secret-24dec';
tb.setup({ name: 'sa-console', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: SA_LEAD_SECRET } });
const http = require('http'); const express = require('express'); const cookieParser = require('cookie-parser'); const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server; const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, path, id, body, headers = {}) {
  const r = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(id)}`, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json = text; try { json = JSON.parse(text); } catch (_) { /* csv */ }
  return { status: r.status, body: json };
}
const CC = (reason) => ({ 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent(reason) });
const lastAudit = (action, entityId) => { const r = db.prepare(`SELECT * FROM audit_logs WHERE action=? ${entityId ? 'AND entity_id=?' : ''} ORDER BY id DESC LIMIT 1`).get(...[action, entityId].filter(Boolean)); return r ? { ...r, details: JSON.parse(r.details || '{}') } : null; };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const inside = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Inside Sales Desk','inside-cc@technopac.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,'Active',?)`).run(now).lastInsertRowid;
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api', require('../services/change-context').middleware);
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/settings', require('../routes/settings'));
  app.use('/api/admin', require('../routes/admin'));
  app.use('/api/notifications', require('../routes/notifications'));
  app.use('/api/enquiry-desk', require('../routes/enquiry-desk'));
  app.use('/api/sa-console', require('../routes/sa-console'));
  app.use('/api/reports', require('../routes/reports'));
  app.use('/api/export', require('../routes/export'));
  server = http.createServer(app); await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
  server.baseUrl = `http://127.0.0.1:${server.address().port}`;
  const admin = users.admin;

  /* ---- registry and navigation */
  const reg = await api('GET', '/sa-console/registry', admin);
  check('registry lists exactly 18 panels with stable ids 2-1..2-18', reg.status === 200 && reg.body.total === 18 && reg.body.panels.map((p) => p.id).join(',') === Array.from({ length: 18 }, (_, i) => `2-${i + 1}`).join(','));
  check('registry uses the existing panel names (Inside Sales = 2.7)', reg.body.panels.find((p) => p.id === '2-7').name === 'Inside Sales / Enquiry Desk Executive' && reg.body.panels.find((p) => p.id === '2-12').name === 'Production / Project Team');
  check('common sidebar has the 8 company-wide sections in order', reg.body.common.map((s) => s.label).join('|') === 'Overview|Panel Control|Employees & Roles|Approval Matrix|Notifications|Integrations|Audit Logs|System Settings');
  const isPanel = reg.body.panels.find((p) => p.id === '2-7');
  check('Inside Sales panel has its 12 administration sections and status implemented', isPanel.admin_status === 'implemented' && isPanel.sections.length === 12 && isPanel.sections[0].label === 'Dashboard' && isPanel.sections[11].label === 'Activity & Audit History');
  // 11 Dec 2026: the Sales Engineer panel (2.6) gained its own administration workspace.
  // 12 Dec 2026: the Dealer / Distributor panel (2.18) gained its own administration workspace.
  // 12 Dec 2026: the HR / Attendance panel (2.15) gained its own administration workspace.
  // 12 Dec 2026: the Support / Service Coordinator (2.10) and AMC Coordinator (2.11) panels gained their administration workspaces.
  // 12 Dec 2026: the Purchase / Stores / Spare Parts panel (2.13) gained its administration workspace.
  // 12 Dec 2026: the Production / Project Team panel (2.12) gained its administration workspace; the not-built example is now 2.8.
  // 13 Dec 2026: the Accounts / Finance panel (2.14) gained its administration workspace.
  // 13 Dec 2026: the Digital Marketing Manager (2.16) and Executive (2.17) panels gained their administration workspace.
  const others = reg.body.panels.filter((p) => !['2-7', '2-6', '2-18', '2-15', '2-10', '2-11', '2-13', '2-12', '2-14', '2-16', '2-17'].includes(p.id));
  check('only Inside Sales, Sales Engineer, Dealer, HR, Support Coordinator, AMC Coordinator, Purchase, Production, Accounts and the two Digital Marketing panels are marked as built; the other 7 show their real status', reg.body.built === 11 && ['2-6', '2-18', '2-15', '2-10', '2-11', '2-13', '2-12', '2-14', '2-16', '2-17'].every((id) => reg.body.panels.find((p) => p.id === id).admin_status === 'implemented') && others.every((p) => p.admin_status !== 'implemented') && others.filter((p) => p.admin_status === 'not_built').length === 6);
  const prod = reg.body.panels.find((p) => p.id === '2-8');
  check('another panel gets its own navigation with no Inside Sales sections (no cross-panel leakage)', prod.sections.map((s) => s.id).join(',') === 'status,access' && !prod.sections.some((s) => isPanel.sections.some((x) => x.id === s.id && x.id !== 'access')));
  check('a not-built panel refuses an Inside Sales page', (await api('GET', '/sa-console/panels/2-8/sla', admin)).status === 404);

  /* ---- Super Admin only */
  for (const [who, id] of [['Inside Sales', inside], ['State Head', users.shKA], ['Sales Engineer', users.seKA]]) {
    const r = await api('GET', '/sa-console/panels/2-7/coverage', id);
    check(`${who} cannot open the Control Centre API (403)`, r.status === 403, String(r.status));
  }

  /* ---- data on the Inside Sales pages */
  db.prepare(`INSERT INTO leads(id,name,company,phone,city,state,product,source,status,owner_id,created_at) VALUES('ENQ-CC-1','Cust One','Co One','9000000001','Bengaluru','Karnataka','Packing Machine','Website','new',NULL,?)`).run(now);
  db.prepare(`INSERT INTO leads(id,name,company,phone,city,state,product,source,status,owner_id,assigned_at,sla_deadline,created_at) VALUES('ENQ-CC-2','Cust Two','Co Two','9000000002','Mysuru','Karnataka','Packing Machine','IndiaMART','assigned',?,?,?,?)`).run(users.seKA, now - 7200000, now - 3600000, now);
  require('../services/enquiry-capture-failures').recordFailure({ source: 'IndiaMART', payload: { state: 'Karnataka', external_lead_id: 'CC-F1' }, reason: 'QA: missing phone' });
  const dash = await api('GET', '/sa-console/panels/2-7/dashboard', admin);
  check('dashboard cards come from real records (2 enquiries, 1 waiting, 1 overdue, 1 failed capture)', dash.status === 200 && dash.body.cards.total_enquiries === 2 && dash.body.cards.waiting_for_assignment === 1 && dash.body.cards.first_contact_overdue === 1 && dash.body.cards.failed_captures === 1, JSON.stringify(dash.body.cards));
  check('dashboard has all 11 requested cards', Object.keys(dash.body.cards).length === 11 && 'pending_location_verification' in dash.body.cards && 'possible_duplicates' in dash.body.cards);
  const src = await api('GET', '/sa-console/panels/2-7/sources', admin);
  const im = src.body.sources.find((s) => s.key === 'indiamart');
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): 12 connections (Google Ads, Meta, Chatbot, Bharat Mart and Telephony
  // added) plus 5 built-in sources = 17 rows.
  const srcKeys = (src.body.sources || []).map((s) => s.key);
  check('sources page shows 17 sources (all connections incl. Google, Meta, Chatbot, Bharat Mart, Telephony), last enquiry, last failure and reason, never "live"', src.status === 200 && src.body.sources.length === 17 &&
    ['google_ads', 'meta_ads', 'website', 'chatbot', 'bharat_mart', 'indiamart', 'justdial', 'whatsapp', 'email_inbox', 'telephony', 'dealer', 'phone', 'walkin', 'exhibition', 'manual'].every((k) => srcKeys.includes(k)) && im.enquiries === 1 && im.open_failures === 1 && /missing phone/.test(im.last_failure_reason) && !JSON.stringify(src.body).toLowerCase().includes('"live"'));
  check('sources page exposes no secret values', !/LEAD_WEBHOOK_SECRET|password|api_key"\s*:\s*"[^n]/i.test(JSON.stringify(src.body)) && !JSON.stringify(src.body).includes(SA_LEAD_SECRET));
  const acc = await api('GET', '/sa-console/panels/2-7/access', admin);
  check('access page lists the Inside Sales employee and the role matrix', acc.body.employees.length === 1 && acc.body.employees[0].id === inside && acc.body.modules.some((m) => m.key === 'enquiries_leads' && m.actions.includes('V')));
  check('access page shows approvals as not allowed for Inside Sales', acc.body.enforced.some((x) => /Approve/.test(x.action) && x.allowed === false) && !(acc.body.modules.find((m) => m.key === 'discount_approvals') || { actions: [] }).actions.includes('A'));
  const exc = await api('GET', '/sa-console/panels/2-7/exceptions', admin);
  check('exception page reuses the desk queues (unassigned 1, failed 1; 12 queues incl. request type to confirm)', exc.body.counts.unassigned === 1 && exc.body.counts.failed === 1 && exc.body.queues.length === 12 && exc.body.queues.some((q) => q.key === 'routing')); // 11 Dec 2026: + "Request type to confirm"

  /* ---- reason is required for Control Centre writes, and lands in the audit log */
  // 10 Dec 2026: the workload cap was removed (owner), so these use another real assignment rule.
  const noReason = await api('PATCH', '/settings/assignment-rules', admin, { no_connect_max_attempts: 5 }, { 'X-Change-Source': 'control-centre' });
  check('a Control Centre change without a reason is refused (400)', noReason.status === 400 && /reason/i.test(noReason.body.error));
  const changed = await api('PATCH', '/settings/assignment-rules', admin, { no_connect_max_attempts: 5 }, CC('Five tries before closing as lost'));
  const ruleAudit = lastAudit('settings_changed', 'assignment_rules');
  check('assignment rule change is audited with previous, new, reason and source', changed.status === 200 && ruleAudit && ruleAudit.details.reason === 'Five tries before closing as lost' && ruleAudit.details.change_source === 'Super Admin Control Centre' && ruleAudit.details.new_value && ruleAudit.details.new_value.no_connect_max_attempts === 5);
  check('Inside Sales cannot change assignment rules even with the header', (await api('PATCH', '/settings/assignment-rules', inside, { no_connect_max_attempts: 2 }, CC('trying to change'))).status === 403);
  /* ---- no workload cap (removed 10 Dec 2026) */
  const capTry = await api('PATCH', '/settings/assignment-rules', admin, { max_pending_workload: 5 }, CC('Trying to set a workload cap'));
  check('a workload cap can no longer be set (400, nothing saved)', capTry.status === 400 && /no workload cap/i.test(capTry.body.error) && !('max_pending_workload' in require('../routes/settings').getAssignmentRules()), JSON.stringify(capTry.body));
  check('an old screen sending a blank cap still saves its other rules', (await api('PATCH', '/settings/assignment-rules', admin, { max_pending_workload: '', no_connect_max_attempts: 4 }, CC('Old Setup screen save'))).status === 200);
  db.prepare("UPDATE app_settings SET value = json_set(value, '$.max_pending_workload', 1) WHERE key = 'assignment_rules'").run();
  check('a cap saved before the removal is ignored when rules are read', !('max_pending_workload' in require('../routes/settings').getAssignmentRules()));
  const qh = await api('GET', '/reports/queue-health', admin);
  check('Queue Health no longer marks engineers overloaded or states at capacity by a cap', qh.status === 200 && qh.body.overloaded_reps.length === 0 && qh.body.by_state.every((x) => x.at_capacity === false), `${qh.status}`);

  /* ---- end-to-end: coverage governs assignment */
  const before = (await api('GET', '/sa-console/panels/2-7/assignment/preview?state=Karnataka&city=Mysuru', admin)).body;
  const cov = await api('PUT', `/auth/users/${users.seKA}/sales-coverage`, admin, { states: [{ state: 'Karnataka', all_cities: false, cities: ['Bengaluru'] }], all_products: true, product_families: [] }, CC('Karnataka engineer now covers Bengaluru only'));
  const after = (await api('GET', '/sa-console/panels/2-7/assignment/preview?state=Karnataka&city=Mysuru', admin)).body;
  check('changing coverage in the Control Centre changes who is eligible for assignment', cov.status === 200 && before.eligible.some((e) => e.id === users.seKA) && !after.eligible.some((e) => e.id === users.seKA), `${before.eligible.map((e) => e.id)} -> ${after.eligible.map((e) => e.id)}`);
  const covAudit = lastAudit('sales_engineer_coverage_changed', String(users.seKA));
  check('coverage change audit carries the reason', covAudit && covAudit.details.reason === 'Karnataka engineer now covers Bengaluru only');
  const covPage = await api('GET', '/sa-console/panels/2-7/coverage', admin);
  const seRow = covPage.body.engineers.find((u) => u.id === users.seKA);
  check('coverage page shows the saved state and selected city', seRow.states.length === 1 && seRow.states[0].cities.join() === 'Bengaluru' && seRow.states[0].all_cities === false);

  /* ---- end-to-end: SLA settings govern the SLA service */
  const slaSave = await api('PUT', '/settings/lead-first-contact-sla', admin, { enabled: true, deadline_hours: 2, reminder_minutes_before_deadline: [30], escalate_on_overdue: true, recipient_tiers: ['state_head'] }, CC('Two-hour first contact for all sources'));
  const slaSvc = require('../services/lead-first-contact-sla');
  check('SLA saved from the Control Centre is the config the SLA service uses', slaSave.status === 200 && slaSvc.getConfig().deadline_hours === 2 && slaSvc.getConfig().reminder_minutes_before_deadline.join() === '30');
  const slaPage = await api('GET', '/sa-console/panels/2-7/sla', admin);
  check('SLA page states that deadlines are elapsed time (no working calendar)', /Elapsed time/.test(slaPage.body.calendar) && slaPage.body.config.deadline_hours === 2);

  /* ---- end-to-end: alert switch governs notification delivery */
  const { insertNotification } = require('../routes/notifications');
  const offSave = await api('PUT', '/notifications/settings', admin, { disabled: ['enquiry_capture_failed'] }, CC('Too many capture alerts during the trial'));
  const sent = insertNotification('enquiry_capture_failed', 0, { entity_id: 'cc-test-1', user_id: inside, due_at: now, title: 't', message: 'm' });
  check('switching an Inside Sales alert off stops its delivery', offSave.status === 200 && sent === false);
  await api('PUT', '/notifications/settings', admin, { disabled: [] }, CC('Turn capture alerts back on'));

  /* ---- end-to-end: source list and location catalogue */
  const srcList = (await api('GET', '/settings/enquiry-sources', admin)).body.sources;
  const srcSave = await api('PUT', '/settings/enquiry-sources', admin, { sources: srcList.map((s) => ({ ...s, active: s.name === 'LinkedIn' ? false : s.active })) }, CC('LinkedIn not used by the desk'));
  check('switching a source off in the Control Centre changes the live source list', srcSave.status === 200 && require('../routes/settings').getEnquirySources().find((s) => s.name === 'LinkedIn').active === false);
  const stage = await api('POST', '/admin/locations/import-queue', admin, { entries: [{ state: 'Karnataka', city: 'Testpura Nagar', district: 'QA', aliases: [], pincodes: [], source: 'QA reviewed list', last_updated: '2026-12-01' }] }, CC('Add QA town for coverage test'));
  const loc = require('../services/verified-india-locations');
  const notYet = !(loc.options().cities_by_state.Karnataka || []).includes('Testpura Nagar');
  const reviewed = await api('POST', `/admin/locations/import-queue/${stage.body.ids[0]}/review`, admin, { decision: 'approve', reason: 'QA source checked' }, CC('QA source checked'));
  check('a staged city is not used until approved, then joins the verified list', stage.status === 201 && notYet && reviewed.status === 200 && loc.options().cities_by_state.Karnataka.includes('Testpura Nagar'));

  /* ---- 10 Dec 2026: the old Lead SLA editor's default response time and "add a source" now live on Sources */
  const defSla = await api('PATCH', '/settings/default-lead-sla', admin, { hours: 3 }, CC('Default response time for unlisted sources'));
  const defAudit = lastAudit('settings_changed', 'default_lead_response_sla_hours');
  check('default response time saves through the existing endpoint and is audited with the reason', defSla.status === 200 && defAudit && defAudit.details.reason === 'Default response time for unlisted sources', `${defSla.status}`);
  const srcNow = (await api('GET', '/settings/enquiry-sources', admin)).body.sources;
  const addSrc = await api('PUT', '/settings/enquiry-sources', admin, { sources: [...srcNow, { name: 'TradeIndia Test', active: true, sla_hours: 2 }] }, CC('New source from the Sources page'));
  check('a new source can be added from the Sources page and is offered as active', addSrc.status === 200 && (await api('GET', '/settings/enquiry-sources', admin)).body.sources.some((x) => x.name === 'TradeIndia Test' && x.active), `${addSrc.status}`);

  /* ---- 10 Dec 2026: the Accounts screen's Tally status check is not a download */
  const dlCount = () => db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'report_downloaded'").get().n;
  const dlBefore = dlCount();
  const st = await api('GET', '/export/tally/status', admin);
  check('Tally status check works and is not logged as a "report downloaded"', st.status === 200 && typeof st.body.unexported_orders === 'number' && dlCount() === dlBefore, `${st.status} ${dlCount() - dlBefore}`);
  const csvDl = await api('GET', '/export/payments.csv', admin);
  const dlRow = db.prepare("SELECT entity_id, details FROM audit_logs WHERE action = 'report_downloaded' ORDER BY id DESC LIMIT 1").get();
  check('a real report download is still audited', csvDl.status === 200 && dlCount() === dlBefore + 1 && dlRow.entity_id === 'accounts_payments' && /payments/.test(dlRow.details), `${csvDl.status}`);
  check('the Tally status still needs the Export right (Inside Sales refused)', (await api('GET', '/export/tally/status', inside)).status === 403);

  /* ---- activity history and audit page */
  // 10 Dec 2026: downloads are audited per module; only enquiry downloads belong to Inside Sales.
  const dl = db.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, 'report_downloaded', 'export', ?, '{}', ?)");
  dl.run(admin, 'accounts_payments', Date.now()); dl.run(admin, 'enquiries_leads', Date.now());
  // 10 Dec 2026: an Inside Sales sign-in is listed as "Sign-in and session", not as an access change.
  db.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, 'login', 'user', ?, '{}', ?)").run(inside, String(inside), Date.now());
  const act = await api('GET', '/sa-console/panels/2-7/activity', admin);
  const dls = act.body.items.filter((r) => r.action === 'report_downloaded').map((r) => r.entity_id);
  check('Inside Sales activity lists enquiry downloads but not other teams\' downloads', dls.includes('enquiries_leads') && !dls.includes('accounts_payments'), dls.join(', '));
  const cats = new Set(act.body.items.map((r) => r.category));
  check('Inside Sales activity history groups coverage, assignment rule, SLA, notification, location and source changes', ['Coverage change', 'Assignment rule change', 'SLA configuration change', 'Notification change', 'Location correction', 'Integration / source change'].every((c) => cats.has(c)), [...cats].join(', '));
  const signIn = act.body.items.find((r) => r.action === 'login' && String(r.entity_id) === String(inside));
  check('an Inside Sales sign-in is listed as "Sign-in and session" (not "Employee access change")', signIn && signIn.category === 'Sign-in and session' && act.body.categories.includes('Sign-in and session'), JSON.stringify(signIn && signIn.category));
  // 10 Dec 2026: the dashboard's "Location pending" uses the enquiry's received date, like the desk tile. An old
  // enquiry whose location check was created today must not count in today's figures in either place.
  db.prepare("INSERT INTO leads (id,name,phone,source,state,city,branch,status,created_at) VALUES ('ENQ-CC-OLDLOC','Old Loc','9811199999','Website','Karnataka','Mysoor','Karnataka','new',?)").run(Date.now() - 40 * 86400000);
  require('../services/inside-sales-corrections').listLocationQueue({ id: admin, role: 'admin', tier: 'super_admin' }, { status: 'pending' });
  const dash2 = await api('GET', '/sa-console/panels/2-7/dashboard', admin);
  check('dashboard: "Location pending" equals the "Pending location verification" card (same period basis)', dash2.status === 200 && dash2.body.exceptions.location_pending === dash2.body.cards.pending_location_verification, `${dash2.body.exceptions && dash2.body.exceptions.location_pending} vs ${dash2.body.cards && dash2.body.cards.pending_location_verification}`);
  db.prepare("DELETE FROM lead_location_verifications WHERE lead_id = 'ENQ-CC-OLDLOC'").run(); db.prepare("DELETE FROM leads WHERE id = 'ENQ-CC-OLDLOC'").run();
  check('activity rows carry actor, reason and source', act.body.items.filter((r) => r.details && r.details.change_source === 'Super Admin Control Centre').every((r) => r.actor_name && r.details.reason));

  /* ---- overview + approval matrix use real data */
  const ov = await api('GET', '/sa-console/overview', admin);
  const userCount = db.prepare("SELECT COUNT(*) n FROM users WHERE tier NOT IN ('dealer','dealer_partner')").get().n;
  check('overview employee count matches the users table', ov.status === 200 && ov.body.employees.total === userCount && ov.body.panels.total === 18);
  check('overview alerts include the real unassigned enquiry and failed capture', ov.body.alerts.some((a) => a.key === 'unassigned' && a.count === 1) && ov.body.alerts.some((a) => a.key === 'failed_captures' && a.count === 1));
  const am = await api('GET', '/sa-console/approval-matrix', admin);
  check('approval matrix reads the existing role matrix (no second engine)', am.status === 200 && Array.isArray(am.body.approve_rights) && am.body.approve_rights.every((m) => m.approvers.length));

  /* ---- privilege boundary: State Head cannot manage Inside Sales */
  const shEdit = await api('PATCH', `/auth/users/state-team/${inside}`, users.shKA, { tier: 'sales_engineer' });
  check('a State Head cannot re-tier an Inside Sales employee in their state (403)', shEdit.status === 403 && db.prepare('SELECT tier FROM users WHERE id=?').get(inside).tier === 'inside_sales', String(shEdit.status));
  const isSet = await api('PUT', '/enquiry-desk/daily-summary/settings', inside, { enabled: false, time: '09:00', recipient_ids: [], channels: ['in_app'] });
  check('Inside Sales cannot change its own notification schedule (403)', isSet.status === 403);
  const covByIs = await api('PUT', `/auth/users/${users.seKA}/sales-coverage`, inside, { states: [{ state: 'Karnataka', all_cities: true, cities: [] }], all_products: true, product_families: [] });
  check('Inside Sales cannot change Sales Engineer coverage (403)', covByIs.status === 403);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length}, PASSED: ${passed}, FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length ? 0 : 1;
});
