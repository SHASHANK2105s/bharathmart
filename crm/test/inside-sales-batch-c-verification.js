'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 independent audit, Batch C (UI and workflow simplification): DEF-IS-19, 20, 21, 22, 23,
 * 30 and 31 plus the owner's decision to remove the automatic move after a missed first-contact deadline. Server side
 * here; the screens are checked in inside-sales-batch-c-browser.test.js. Isolated database and server, fictional records
 * (test/_inside-sales-batch-c-seed.js), nothing sent outside.
 *
 * Every check uses records that exist (an empty list or a 404 never passes) and the checks that prove a fix fail on the
 * code before it (commit 01b6c05).
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-batch-c', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seed, H } = require('./_inside-sales-batch-c-seed');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const J = (v) => JSON.stringify(v);
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id || null }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const headers = { 'X-Change-Reason': 'Automated verification (test data)' };
  if (uid) headers.Cookie = `tp_token=${tokenFor(uid)}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${server.baseUrl}${route.startsWith('/api') ? '' : '/api'}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text };
}
const src = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const S = seed(db, users); const { IS, SE, SE2 } = S; const SA = users.admin;
  tb.checkInToday(db, [IS, SE, SE2]);
  // An old saved setting that still has the removed switch on (it must be ignored).
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('lead_first_contact_sla_config', ?, ?)")
    .run(J({ ...require('../services/lead-first-contact-sla').DEFAULT, enabled: true, auto_move_on_overdue: true }), Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ------------------------------------------------------------------------------------------- DEF-IS-19 Missing Details
  const monitor = require('../services/automation-monitor');
  const before = new Set(monitor.jobs.keys());
  const registry = require('../services/automation-jobs');
  registry.registerAll({ live: false, all: true });
  const prevEnv = process.env.NODE_ENV; process.env.NODE_ENV = 'production'; registry.registerAll({ live: false, all: true }); process.env.NODE_ENV = prevEnv;
  const keys = [...monitor.jobs.keys()].filter((k) => !before.has(k));
  check('DEF-IS-19 the 5-minute "missing details" job is retired (49 jobs, lead_details_missing gone, the other Inside Sales jobs kept)',
    keys.length === 49 && !keys.includes('lead_details_missing') && ['lead_sla', 'first_contact_sla', 'exception_escalation', 'auto_assign'].every((k) => keys.includes(k)), `${keys.length} jobs: ${keys.filter((k) => /lead|assign|contact|exception/.test(k)).join(',')}`);
  check('DEF-IS-19 nobody can start the retired job by hand any more (maintenance list and system status)', !/lead_details_missing\s*:/.test(src('services/maintenance.js')) && !/['"]lead_details_missing['"]\s*[,:]/.test(src('services/system-status.js').replace(/\/\/.*$/gm, '')));
  const deskIS = await call('GET', '/enquiry-desk', IS);
  const detQ = await call('GET', '/enquiry-desk?queue=details&per_page=50', IS);
  const detIds = ((detQ.body.items || detQ.body.queue_items || detQ.body.rows || [])).map((r) => String(r.id || r.lead_id));
  check('DEF-IS-19 an older held record is kept and reachable: the "older records" queue still lists ENQ-C09',
    deskIS.status === 200 && Number(deskIS.body.counts && deskIS.body.counts.details) === 1 && (detIds.includes('ENQ-C09') || detQ.text.includes('ENQ-C09')), `${deskIS.status} details=${deskIS.body.counts && deskIS.body.counts.details} ids=${detIds.join(',')}`);
  const wf = await call('GET', '/sa-console/panels/2-7/workflow', SA);
  check('DEF-IS-19 the Super Admin sees the hold as retired, with the number of older records still waiting',
    wf.status === 200 && wf.body.details_missing && wf.body.details_missing.retired === true && Number(wf.body.details_missing.waiting) === 1, `${wf.status} ${J(wf.body.details_missing)}`);

  // ------------------------------------------------------------------------------------------- DEF-IS-20 counts agree
  const desk = (await call('GET', '/enquiry-desk', IS)).body;
  const reports = await call('GET', '/enquiry-desk/reports', IS);
  const dash = await call('GET', '/enquiry-desk/panel/dashboard', IS);
  const summary = require('../services/inside-sales-daily-summary').build(db.prepare('SELECT * FROM users WHERE id = ?').get(IS));
  const sumFig = (summary && (summary.figures || summary)) || {};
  const waiting = [desk.counts && desk.counts.unassigned, reports.body.kpis && reports.body.kpis.waiting_for_assignment, reports.body.reports && reports.body.reports.assignments && reports.body.reports.assignments.unassigned,
    dash.body.assignment && dash.body.assignment.waiting, sumFig.unassigned].map(Number);
  const unIds = (desk.queues && desk.queues.unassigned ? desk.queues.unassigned : []).map((r) => String(r.id));
  check('DEF-IS-20 "waiting for assignment" is one number everywhere (desk, Reports KPI, Reports table, Dashboard, daily summary)',
    waiting.every((x) => x === waiting[0]) && waiting[0] >= 2, `${J(waiting)}`);
  check('DEF-IS-20 waiting counts open unassigned sales work only (held duplicate, request-type review and the older held record are in their own queues)',
    (unIds.length === 0 || (unIds.includes('ENQ-C01') && !unIds.includes('ENQ-C02') && !unIds.includes('ENQ-C04') && !unIds.includes('ENQ-C09'))) && waiting[0] === Number(desk.counts.unassigned), `unassigned ids ${unIds.join(',')}`);
  const k = reports.body.kpis || {};
  check('DEF-IS-20 automatically assigned counts distinct enquiries, not assignment events (4 enquiries, 5 automatic events)',
    Number(k.automatically_assigned) === 4 && Number(k.automatic_assignment_events) === 5 && Number(k.manually_assigned) === 1, `${J({ auto: k.automatically_assigned, autoEvents: k.automatic_assignment_events, manual: k.manually_assigned, events: k.assignment_events })}`);
  check('DEF-IS-20 the desk shows the same distinct figure as Reports (no event count put in its place)',
    Number(desk.kpis && desk.kpis.automatically_assigned) === Number(k.automatically_assigned), `${desk.kpis && desk.kpis.automatically_assigned} vs ${k.automatically_assigned}`);
  const stateRow = (desk.state_report || []).find((r) => r.state === 'Karnataka') || {};
  check('DEF-IS-20 overdue first contact: state table, desk, Reports and daily summary use the one rule (ENQ-C07)',
    Number(desk.counts.overdue) === 1 && Number(stateRow.overdue) === 1 && Number(k.first_contact_overdue) === 1 && Number(sumFig.overdue_first_contacts) === 1,
    `${J({ desk: desk.counts.overdue, state: stateRow.overdue, reports: k.first_contact_overdue, summary: sumFig.overdue_first_contacts })}`);
  const ef = reports.body.reports && reports.body.reports.enquiries;
  check('DEF-IS-20 the Reports funnel and trend count the same enquiries as "Enquiries received"',
    ef && Array.isArray(ef.funnel) && ef.funnel[0].count === ef.total && Array.isArray(ef.trend) && ef.trend.reduce((s, x) => s + x.count, 0) === ef.total, ef ? `${ef.total} ${J(ef.funnel)}` : 'missing');

  // ------------------------------------------------------------------------------------------- Dashboard Action Queue
  const aq = dash.body.action_queue || {};
  const types = ['unassigned', 'duplicates', 'location', 'routing', 'number', 'failed', 'language'];
  const counts = aq.counts || {};
  const items = aq.items || [];
  check('Dashboard: one Action Queue with all seven kinds of work from the fictional records',
    dash.status === 200 && types.every((t) => Number(counts[t]) >= 1), `${dash.status} ${J(counts)}`);
  check('Dashboard: queue totals add up and match "Needs Manual Attention"',
    Number(aq.total) === types.reduce((s, t) => s + Number(counts[t] || 0), 0) && items.length === Number(aq.total)
    && Number(((dash.body.headline || []).find((x) => x.key === 'attention') || {}).value) === Number(aq.total), `${aq.total} items=${items.length} ${J(dash.body.headline)}`);
  check('Dashboard: oldest pending work first',
    items.length > 2 && items.every((r, i) => i === 0 || Number(items[i - 1].since || 0) <= Number(r.since || 0)) && items[0].lead_id === 'ENQ-C09' && items[1].lead_id === 'ENQ-C01', items.slice(0, 4).map((r) => `${r.queue}:${r.lead_id || r.id}`).join(' '));
  check('Dashboard: every row says which queue resolves it (failed captures have no enquiry yet)',
    items.every((r) => types.includes(r.queue) && (r.queue === 'failed' ? r.lead_id === null : !!r.lead_id)), J(items.map((r) => [r.queue, r.lead_id])));
  const head = Object.fromEntries((dash.body.headline || []).map((x) => [x.key, Number(x.value)]));
  check('Dashboard: the four headline figures (new today, needs attention, overdue first contact, open dealer items)',
    ['new_today', 'attention', 'overdue', 'dealer'].every((x) => x in head) && head.overdue === 1 && head.new_today >= 3, J(head));
  check('Dashboard: assignment workload, history and the other queues are still there',
    !!dash.body.assignment && Array.isArray(dash.body.other_queues) && dash.body.other_queues.some((x) => x.queue === 'details' && x.count === 1) && Array.isArray(dash.body.by_engineer || dash.body.engineers || dash.body.cards), J(Object.keys(dash.body)));

  // ------------------------------------------------------------------------------------------- DEF-IS-22 Dealer Desk
  const ov = await call('GET', '/dealer-admin/overview', IS);
  check('DEF-IS-22 Dealer Desk counts on the Dashboard are the Dealer screen\'s own counts (1 check, 1 message)',
    ov.status === 200 && Number(ov.body.queues && ov.body.queues.claims) === 1 && Number(ov.body.queues && ov.body.queues.messages) === 1
    && dash.body.dealer && dash.body.dealer.claims === 1 && dash.body.dealer.messages === 1 && head.dealer === 2, `${ov.status} ${J(ov.body.queues)} ${J(dash.body.dealer)}`);
  check('DEF-IS-22 accepted Dealer rights unchanged: Inside Sales decides checks and answers messages, does not manage dealers',
    ov.body.can && ov.body.can.claims === true && ov.body.can.answer === true && ov.body.can.manage === false, J(ov.body.can));

  // ------------------------------------------------------------------------------------------- DEF-IS-21 Import Leads
  const imp = await call('POST', '/leads/import', IS);
  const impSA = await call('POST', '/leads/import', SA);
  check('DEF-IS-21 the server refuses an import from Inside Sales and accepts the request shape from the Super Admin',
    imp.status === 403 && impSA.status !== 403 && impSA.status !== 404, `${imp.status} / ${impSA.status}`);
  check('DEF-IS-21 the Import Leads button needs the same right as the server (create right AND a management role)',
    /#importLeadsBtn, #sheImport',\s*\(\)\s*=>\s*has\('enquiries_leads',\s*'C'\)\s*&&\s*tierIn\(\.\.\.MGMT\)\(\)/.test(src('public/js/role-actions-ui.js')));

  // ------------------------------------------------------------------------------------------- Owner decision: no auto-move
  const sla = require('../services/lead-first-contact-sla');
  check('Auto-move removed: an old saved "move automatically" setting is read as off', sla.getConfig().auto_move_on_overdue === false && sla.getConfig().enabled === true);
  const rowBefore = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-C07'").get();
  const histBefore = db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = 'ENQ-C07'").get().n;
  const swept = require('../routes/leads').runSlaBreachSweep();
  const rowAfter = db.prepare("SELECT owner_id, sla_breached, sla_escalated FROM leads WHERE id = 'ENQ-C07'").get();
  const histAfter = db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = 'ENQ-C07'").get().n;
  const aud = db.prepare("SELECT details FROM audit_logs WHERE action = 'lead_first_contact_overdue' AND entity_id = 'ENQ-C07'").all();
  check('Auto-move removed: a missed deadline never moves the enquiry, even with a second eligible engineer (owner and history unchanged)',
    swept >= 1 && Number(rowAfter.owner_id) === Number(rowBefore.owner_id) && Number(rowAfter.owner_id) === SE && histAfter === histBefore, `swept ${swept} owner ${rowBefore.owner_id}->${rowAfter.owner_id} history ${histBefore}->${histAfter}`);
  check('Auto-move removed: the enquiry is marked overdue and escalated, recorded once as "not moved"',
    Number(rowAfter.sla_breached) === 1 && Number(rowAfter.sla_escalated) === 1 && aud.length === 1 && /"moved":false/.test(aud[0].details || ''), `${J(rowAfter)} audit ${J(aud)}`);
  const sugg = db.prepare("SELECT COUNT(*) n FROM notifications WHERE (lead_id = 'ENQ-C07' OR entity_id LIKE '%ENQ-C07%')").get().n;
  check('Auto-move removed: managers still get the overdue notice with a suggestion', sugg >= 1, `${sugg} notices`);
  const cfgGet = await call('GET', '/first-contact/config', SA);
  const cfgOn = await call('PUT', '/first-contact/config', SA, { ...(cfgGet.body.config || cfgGet.body), auto_move_on_overdue: true, reason: 'Trying to switch the removed move back on' });
  const cfgOff = await call('PUT', '/first-contact/config', SA, { ...(cfgGet.body.config || cfgGet.body), auto_move_on_overdue: false, reason: 'Saving the other settings' });
  check('Auto-move removed: the Super Admin can no longer switch it on (400), other settings still save', cfgOn.status === 400 && cfgOff.status === 200, `${cfgOn.status} ${cfgOn.text.slice(0, 160)} / ${cfgOff.status} ${cfgOff.text.slice(0, 160)}`);
  check('Auto-move removed: the Super Admin screen has no switch for it', !/name="auto_move_on_overdue"|data-automove/.test(src('public/js/first-contact-ui.js')) && /data-no-automove/.test(src('public/js/first-contact-ui.js')));

  // ------------------------------------------------------------------------------------------- DEF-IS-30 New Enquiry
  const emailOnly = await call('POST', '/leads', IS, { name: 'Anita Rao', company: 'Rao Rusks (sample)', email: 'anita.rusks@sample.test', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Email', request_type: 'sales' });
  const neither = await call('POST', '/leads', IS, { name: 'No Contact', company: 'Nobody Foods (sample)', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Phone', request_type: 'sales' });
  check('DEF-IS-30 phone OR e-mail: e-mail alone is enough, neither is refused', emailOnly.status === 201 && neither.status === 400, `${emailOnly.status} ${emailOnly.text.slice(0, 160)} / ${neither.status} ${neither.text.slice(0, 160)}`);
  const auto = await call('POST', '/leads', IS, { name: 'Vinay Hegde', company: 'Hegde Cashews (sample)', phone: '9800109902', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Phone', request_type: 'sales' });
  const manual = await call('POST', '/leads', IS, { name: 'Sunita Kamath', company: 'Kamath Coffee (sample)', phone: '9800109903', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Phone', request_type: 'sales', owner_id: SE, assign_reason: 'Customer asked for the Karnataka engineer (sample)' });
  check('DEF-IS-30 the create result carries what the "Enquiry created" box shows: ID, how it was assigned, the engineer and the deadline',
    auto.status === 201 && auto.body.id && (auto.body.owner_id ? auto.body.assignment_method === 'auto' && !!auto.body.owner_name && !!auto.body.sla_deadline : !!auto.body.assignment_failure_reason)
    && manual.status === 201 && Number(manual.body.owner_id) === SE && manual.body.assignment_method === 'manual', `${auto.status} ${J({ id: auto.body.id, m: auto.body.assignment_method, o: auto.body.owner_name, d: auto.body.sla_deadline, f: auto.body.assignment_failure_reason })} / ${manual.status} ${J({ id: manual.body.id, m: manual.body.assignment_method, o: manual.body.owner_id, e: manual.body.error })}`);

  const noProduct = await call('POST', '/leads', IS, { name: 'Rohan Desai', company: 'Desai Foods (sample)', phone: '9800109901', state: 'Karnataka', city: 'Bengaluru', source: 'Phone', request_type: 'sales', assign_mode: 'auto' });
  const np = noProduct.body.id ? db.prepare('SELECT details_missing FROM leads WHERE id = ?').get(noProduct.body.id) : null;
  check('DEF-IS-19 a new enquiry without a product is not held for missing details', noProduct.status === 201 && np && Number(np.details_missing || 0) === 0, `${noProduct.status} ${noProduct.text.slice(0, 200)}`);

  // ------------------------------------------------------------------------------------------- menu (DEF-IS-31)
  const nav = src('public/js/sh-nav-ui.js');
  const menu = (nav.match(/const IS_MENU = \[([\s\S]*?)\];/) || [])[1] || '';
  const labels = [...menu.matchAll(/\['[^']+',\s*'([^']+)'/g)].map((m) => m[1]);
  check('Menu: the six approved items, then Notifications and My Attendance',
    J(labels) === J(['Dashboard', 'Enquiries', 'New Enquiry', 'Follow-ups & SLA', 'Dealer Desk', 'Reports & Analytics', 'Notifications', 'My Attendance']), J(labels));
}

run().then(() => {
  const ok = results.every(Boolean);
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
  return tb.stopChild(server && server.child).then(() => { db.close(); process.exit(ok ? 0 : 1); });
}).catch(async (e) => { console.error('FATAL', e && e.stack || e); try { await tb.stopChild(server && server.child); } catch (_) { /* ignore */ } try { db.close(); } catch (_) { /* ignore */ } process.exit(1); });
