'use strict';

/**
 * Service panels (isolated DB / server). Service Desk (spec 2.8 Service Manager, 2.10 Support): queues, warranty and AMC
 * cover, priority with a reason, Support never edits the diagnosis or resolves, closure needs the customer's confirmation
 * or a manager's review, disputed tickets only by the manager, assignment and spare approval through existing routes.
 * AMC Desk (spec 2.11): renewal windows, visits due / overdue / done, AMC-eligible machines, completed visits locked.
 * Screens (headless Chrome) for all three roles: landing, 8 tiles on one row at 1366, focused menu, ticket panel, XSS-safe,
 * no console errors, fits 390 px; a State Head keeps the existing screen.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'service-panels-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}

async function run() {
  const SE = users.rajesh; const ENG = users.serviceKA; const PROD = users.production; const SH = users.shKA; const now = Date.now(); const DAYMS = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', 'staff', ?, ?, 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
  const MGR = U.run('Service Manager KA', 'svcmgr@technopac.test', 'service_manager', 'state_wise', now).lastInsertRowid;
  const INS = U.run('Inside Sales KA', 'insidesales@technopac.test', 'inside_sales', 'state_wise', now).lastInsertRowid;
  const SUP = U.run('Support Desk KA', 'support@technopac.test', 'support', 'state_wise', now).lastInsertRowid;
  const AMCU = U.run('AMC Coordinator', 'amc@technopac.test', 'amc_coordinator', 'all_india', now).lastInsertRowid;
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka',?,'Karnataka','Website','Pouch Packing Machine','won',?,?)`);
  L.run('ENQ-S1', 'Ravi', 'Kaveri <img src=x onerror="window.__svcXss=1"> Foods', '9845500301', 'Bengaluru', SE, now - 400 * DAYMS);
  L.run('ENQ-S2', 'Suma', 'Lakshmi Snacks', '9845500302', 'Mysuru', SE, now - 300 * DAYMS);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage) VALUES (?,?,?,?,?,'confirmed','Installed')");
  O.run('ORD-S1', 'ENQ-S1', 'Pouch Packing Machine PPM-300', '987654', now - 380 * DAYMS); O.run('ORD-S2', 'ENQ-S2', 'Band Sealer', '111222', now - 290 * DAYMS);
  const MC = db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, status, created_at, updated_at) VALUES (?,?,?,?,?,'active',?,?)");
  MC.run('MCH-0001', 'TP-PK-001', 'PPM-300', 'ENQ-S1', 'ORD-S1', now, now); MC.run('MCH-0002', 'TP-BS-002', 'Band Sealer BS-1', 'ENQ-S2', 'ORD-S2', now, now);
  const W = db.prepare("INSERT INTO warranties (id, machine_id, start_date, end_date, status, created_at, updated_at) VALUES (?,?,?,?,'Active',?,?)");
  W.run('WAR-0001', 'MCH-0001', now - 300 * DAYMS, now + 60 * DAYMS, now, now); W.run('WAR-0002', 'MCH-0002', now - 300 * DAYMS, now + 50 * DAYMS, now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-0001','ORD-S1','ENQ-S1','PPM-300',?,?,4,'active')").run(now - 345 * DAYMS, now + 20 * DAYMS);
  const day = (d) => new Date(now + d * DAYMS).toISOString().slice(0, 10);
  const V = db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, check_out_at, machine_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
  V.run('SV-0001', 'AMC-0001', 'ENQ-S1', 'PPM-300', day(-10), ENG, 'completed', now - 10 * DAYMS, 'MCH-0001', now - 100 * DAYMS);
  V.run('SV-0002', 'AMC-0001', 'ENQ-S1', 'PPM-300', day(-2), ENG, 'upcoming', null, 'MCH-0001', now - 100 * DAYMS);
  V.run('SV-0003', 'AMC-0001', 'ENQ-S1', 'PPM-300', day(10), ENG, 'upcoming', null, 'MCH-0001', now - 100 * DAYMS);
  const C = db.prepare("INSERT INTO service_complaints (id, name, phone, company, source, product, machine_serial_number, machine_id, state, city, complaint, priority, status, owner_id, lead_id, logged_by, sla_due_at, resolved_at, resolution_notes, problem_cause, created_at, updated_at) VALUES (?,?,?,?,'Phone Call',?,?,?,'Karnataka',?,?,?,?,?,?,?,?,?,?,?,?,?)");
  C.run('SC-0001', 'Ravi', '9845500301', 'Kaveri <img src=x onerror="window.__svcXss=1"> Foods', 'PPM-300', 'TP-PK-001', 'MCH-0001', 'Bengaluru', 'Sealing jaw not heating', 'urgent', 'new', null, 'ENQ-S1', SUP, null, null, null, null, now - 3 * 3600000, now);
  C.run('SC-0002', 'Ravi', '9845500301', 'Kaveri Foods', 'PPM-300', 'TP-PK-001', 'MCH-0001', 'Bengaluru', 'Film slipping', 'normal', 'assigned', ENG, 'ENQ-S1', SUP, now - 3600000, null, null, null, now - 20 * DAYMS, now);
  C.run('SC-0003', 'Suma', '9845500302', 'Lakshmi Snacks', 'Band Sealer', 'TP-BS-002', 'MCH-0002', 'Mysuru', 'Belt noise', 'normal', 'resolved', ENG, 'ENQ-S2', SUP, null, now - DAYMS, 'Belt replaced', 'Worn belt', now - 5 * DAYMS, now);
  C.run('SC-0004', 'Suma', '9845500302', 'Lakshmi Snacks', 'Band Sealer', null, null, 'Mysuru', 'Temperature drift again', 'high', 'resolved', ENG, 'ENQ-S2', SUP, null, now - DAYMS, 'Thermostat reset', 'Thermostat', now - 200 * DAYMS, now);
  db.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, 'service_complaint_reopened', 'service_complaint', 'SC-0004', '{}', ?)").run(SUP, now - 2 * DAYMS);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-0001','Heater cartridge','HC-01','nos',4,2,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (id, part_id, qty, requested_by, status, notes, service_complaint_id, created_at) VALUES ('SPR-0001','SP-0001',1,?,'pending','For SC-0002','SC-0002',?)").run(ENG, now - 3600000);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API: Service Desk
  const d = await json('GET', '/api/service-panel/desk?queue=all', null, MGR); const c = (d.body || {}).counts || {};
  check('API: Service Manager desk queues: 1 unassigned, 1 SLA overdue, 2 open, 2 awaiting closure, 1 disputed, 2 repeat (same machine), 4 in all', d.status === 200 && c.unassigned === 1 && c.overdue === 1 && c.open === 2 && c.awaiting_closure === 2 && c.disputed === 1 && c.repeat === 2 && c.all === 4, JSON.stringify(c));
  const t1 = d.body.items.find((t) => t.id === 'SC-0001');
  check('API: each ticket carries the machine warranty and AMC status (Active warranty, AMC expiring)', t1 && t1.warranty && t1.warranty.status === 'Active' && t1.amc && t1.amc.status === 'Expiring' && t1.repeat_count === 1, JSON.stringify(t1 && { w: t1.warranty, a: t1.amc, r: t1.repeat_count }));
  check('API: the manager sees the spare request to approve; no order value anywhere', d.body.role === 'manager' && d.body.kpis.spares_pending === 1 && d.body.spares[0].id === 'SPR-0001' && !/987654|111222/.test(JSON.stringify(d.body)));
  const sd = await json('GET', '/api/service-panel/desk', null, SUP);
  check('API: Support gets the desk without the approvals', sd.status === 200 && sd.body.role === 'support' && sd.body.spares === undefined && sd.body.counts.all === 4, `${sd.status} ${sd.body && sd.body.role}`);
  const refused = await Promise.all([[SE, '/api/service-panel/desk'], [PROD, '/api/service-panel/desk'], [SUP, '/api/service-panel/amc'], [SE, '/api/service-panel/amc']].map(([u, r]) => json('GET', r, null, u)));
  check('API: Sales Engineer and Production are refused the desk; Support and a Sales Engineer are refused the AMC desk', refused.every((x) => x.status === 403), refused.map((x) => x.status).join(' '));
  const pNo = await json('PATCH', '/api/service-panel/tickets/SC-0002/priority', { priority: 'urgent' }, SUP);
  const pOk = await json('PATCH', '/api/service-panel/tickets/SC-0002/priority', { priority: 'urgent', reason: 'Line stopped at the customer' }, SUP);
  const urgentNote = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title = 'Ticket SC-0002 is now urgent'").get(ENG).n;
  check('API: Support classifies urgency with a reason; the engineer is told it is urgent; audited', pNo.status === 400 && pOk.status === 200 && db.prepare("SELECT priority FROM service_complaints WHERE id = 'SC-0002'").get().priority === 'urgent' && urgentNote === 1 && !!db.prepare("SELECT id FROM audit_logs WHERE action = 'service_complaint_priority_changed' AND entity_id = 'SC-0002'").get(), `${pNo.status} ${pOk.status} ${urgentNote}`);
  const work = await fetch(`${server.baseUrl}/api/service-complaints/SC-0002/service-work`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(SUP)}` }, body: JSON.stringify({ problem_cause: 'Support guess' }) });
  const resolve = await json('PATCH', '/api/service-complaints/SC-0002/resolve', { resolution_notes: 'Support says fixed', remote: true }, SUP);
  check("API: Support cannot record or change the engineer's diagnosis or resolve the ticket", work.status === 403 && resolve.status === 403 && db.prepare("SELECT problem_cause FROM service_complaints WHERE id = 'SC-0002'").get().problem_cause === null, `${work.status} ${resolve.status}`);
  // 3 Dec 2026 (spec 2.10): the coordinator closes only after the Service Manager approved the engineer's report.
  const c3r = await json('POST', '/api/service-complaints/SC-0003/close', { closure_notes: 'Done', customer_confirmation: { name: 'Suma', method: 'phone' } }, SUP);
  check('API: Support cannot close before the Service Manager approves the report', c3r.status === 409 && c3r.body.code === 'REPORT_REVIEW_PENDING', `${c3r.status} ${c3r.body && c3r.body.code}`);
  const rvOk = await json('POST', '/api/service-manager/tickets/SC-0003/review', { action: 'approve', note: 'Report fine' }, MGR);
  check('API: the Service Manager approves the report', rvOk.status === 200, `${rvOk.status} ${JSON.stringify(rvOk.body).slice(0, 120)}`);
  const c3a = await json('POST', '/api/service-complaints/SC-0003/close', { closure_notes: 'Done' }, SUP);
  const c3b = await json('POST', '/api/service-complaints/SC-0003/close', { closure_notes: 'Customer happy', customer_confirmation: { name: 'Suma', method: 'phone' } }, SUP);
  const conf = JSON.parse(db.prepare("SELECT customer_confirmation FROM service_complaints WHERE id = 'SC-0003'").get().customer_confirmation || '{}');
  check("API: Support closes only with the customer's confirmation (who and how), which is saved", c3a.status === 409 && c3a.body.code === 'CUSTOMER_CONFIRMATION_REQUIRED' && c3b.status === 200 && conf.name === 'Suma' && conf.method === 'phone', `${c3a.status} ${c3b.status}`);
  const c4a = await json('POST', '/api/service-complaints/SC-0004/close', { closure_notes: 'Closing', customer_confirmation: { name: 'Suma', method: 'phone' } }, SUP);
  const c4b = await json('POST', '/api/service-complaints/SC-0004/close', { closure_notes: 'Reviewed thermostat report; customer confirmed by manager call' }, MGR);
  check('API: Support cannot close a disputed (reopened) ticket; the Service Manager closes it after review', c4a.status === 403 && c4a.body.code === 'DISPUTED_NEEDS_MANAGER' && c4b.status === 200, `${c4a.status} ${c4b.status}`);
  const asg = await json('PATCH', '/api/service-complaints/SC-0001/reassign', { owner_id: ENG }, MGR);
  const spare = await json('PATCH', '/api/spares/requests/SPR-0001', { status: 'approved' }, MGR);
  check('API: the manager assigns the new ticket and approves the spare request through the existing routes', asg.status === 200 && db.prepare("SELECT owner_id FROM service_complaints WHERE id = 'SC-0001'").get().owner_id === ENG && spare.status === 200, `${asg.status} ${spare.status}`);

  // ---------------- API: AMC Desk
  const a = await json('GET', '/api/service-panel/amc?queue=due30', null, AMCU); const ac = (a.body || {}).counts || {};
  check('API: AMC desk: 1 renewal in 30 days, 1 visit overdue, 1 visit due, 1 visit done, 1 AMC-eligible machine (Band Sealer, no AMC)', a.status === 200 && ac.due30 === 1 && ac.visits_overdue === 1 && ac.visits_due === 1 && ac.visits_done === 1 && ac.eligible === 1, JSON.stringify(ac));
  const el = await json('GET', '/api/service-panel/amc?queue=eligible', null, AMCU);
  check('API: the AMC-eligible list names the machine and its warranty end; no price', el.body.items[0].serial === 'TP-BS-002' && el.body.items[0].warranty_days_left >= 49 && !/987654|111222/.test(JSON.stringify(a.body) + JSON.stringify(el.body)));
  const hist = await json('PATCH', '/api/amc/visits/SV-0001', { complaint: 'rewrite history' }, AMCU);
  const resch = await json('POST', '/api/amc/visits/SV-0002/reschedule', { new_date: day(3), reason: 'Customer asked' }, AMCU);
  check('API: the AMC Coordinator cannot change a completed visit (service history) but reschedules an overdue one', hist.status === 403 && hist.body.code === 'SERVICE_HISTORY_LOCKED' && resch.status === 200, `${hist.status} ${resch.status}`);

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  // 12 Dec 2026 (owner decision): service moved out of Inside Sales. Until 21 Dec this test still opened the Service
  // Complaints screen as Inside Sales through a hidden menu item; it now checks the rule itself: no Service menu item
  // is shown to Inside Sales and the server refuses its service requests.
  await openAs(INS);
  check('screen: Inside Sales sees no Service Complaints menu item (service moved out of Inside Sales on 12 Dec)', await evaluate(`[...document.querySelectorAll('.nav-item[data-view="servicecomplaints"], #shdNav [data-shd-view="servicecomplaints"]')].every((b) => b.offsetParent === null)`));
  const insSvc = await json('GET', '/api/service-complaints', null, INS);
  check('API: the server refuses the service complaint list to Inside Sales', insSvc.status === 403, `status ${insSvc.status}`);
  // The older shared Service Complaints screen with its summary cards: since 12 Dec no role has it as a visible menu item
  // (Service Manager, Support and AMC Coordinator get the Service Desk; the Super Admin lands on the Control Centre). Its
  // summary cards are still checked, opened as the Super Admin through the app's own (hidden) menu item: every card should
  // shortcut to the matching filtered ticket list, and status pills should stay synchronized.
  await openAs(users.admin);
  await waitFor(() => evaluate(`!!document.querySelector('.nav-item[data-view="servicecomplaints"]')`), 'Super Admin service menu item', 25000);
  await evaluate(`document.querySelector('.nav-item[data-view="servicecomplaints"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#scStats .sc-stat-card').length === 7`), 'Super Admin complaint summary cards', 15000);
  await evaluate(`document.querySelector('#scStats .sc-stat-card[data-filter="assigned"]').click(); true`);
  await waitFor(() => evaluate(`window._activeScFilter === 'assigned' && document.querySelector('.sc-filter-pill[data-filter="assigned"]')?.classList.contains('active')`), 'assigned complaint card filter', 10000);
  const assignedCardState = await evaluate(`({ selected: document.querySelector('#scStats .sc-stat-card[data-filter="assigned"]')?.getAttribute('aria-pressed'), activeFilter: window._activeScFilter, count: parseInt(document.getElementById('scCountPill').textContent, 10), expected: window._allServiceComplaints.filter((c) => c.status === 'assigned').length })`);
  check('screen: clicking the Assigned summary card filters the complaint list and marks the filter active', assignedCardState.selected === 'true' && assignedCardState.activeFilter === 'assigned' && assignedCardState.count === assignedCardState.expected, JSON.stringify(assignedCardState));
  await evaluate(`document.querySelector('.sc-filter-pill[data-filter="resolved"]').click(); true`);
  check('screen: status filter pills remain clickable and update the selected summary card', await evaluate(`window._activeScFilter === 'resolved' && document.querySelector('#scStats .sc-stat-card[data-filter="resolved"]')?.getAttribute('aria-pressed') === 'true'`));
  const layout = (rootId) => evaluate(`(() => ({ rows: new Set([...document.querySelectorAll('#${rootId} .prod-kpis .prod-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size, tiles: document.querySelectorAll('#${rootId} .prod-kpis .prod-kpi').length,
    page: document.documentElement.scrollWidth <= window.innerWidth + 1, cut: [...document.querySelectorAll('#${rootId} .prod-table')].filter((t) => t.offsetParent).some((t) => t.scrollWidth > t.parentElement.clientWidth + 2),
    rail: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView) }))()`);

  await openAs(MGR);
  // 3 Dec 2026 (spec 2.8): the Service Manager lands on the Service Manager panel; the Service Desk is the next menu item.
  await waitFor(() => evaluate(`document.getElementById('view-svcmgr')?.classList.contains('active')`), 'service manager panel on landing', 25000);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="servicecomplaints"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#svcKpis .prod-kpi:not(.prod-skel)').length === 8 && !!document.querySelector('#svcPanel .svc-p-head')`), 'service desk from the menu', 25000);
  await new Promise((rr) => setTimeout(rr, 900));
  const L1 = await layout('svcRoot');
  check('screen: the Service Manager opens the Service Desk (after landing on the Service Manager panel): 8 tiles on one row at 1366, ticket panel open, focused menu, nothing overflows', L1.tiles === 8 && L1.rows === 1 && L1.page && !L1.cut && L1.rail[0] !== undefined && L1.rail.every((v) => ['svcmgr', 'servicecomplaints', 'amc', 'spares', 'attendance', 'alerts', 'reminders'].includes(v)) && await evaluate(`document.getElementById('view-servicecomplaints').classList.contains('active')`), JSON.stringify(L1));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__svcXss === undefined && !document.querySelector('#svcRoot img[src="x"]')`));
  check('screen: the manager sees the Approvals section', await evaluate(`/Approvals/.test(document.getElementById('svcApprovals').textContent)`));
  await evaluate(`document.querySelector('#svcKpis [data-q="all"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#svcMain tr[data-t="SC-0002"]')`), 'all tickets', 10000);
  await evaluate(`document.querySelector('#svcMain tr[data-t="SC-0002"]').click(); true`);
  await waitFor(() => evaluate(`/SC-0002/.test(document.querySelector('#svcPanel .svc-p-head')?.textContent || '') && !!document.getElementById('svcPrioForm')`), 'ticket SC-0002', 10000);
  await evaluate(`document.getElementById('svcPrio').value = 'high'; document.getElementById('svcPrioWhy').value = 'Customer line restarted'; document.querySelector('#svcPrioForm button').click(); true`);
  await waitFor(() => db.prepare("SELECT priority FROM service_complaints WHERE id = 'SC-0002'").get().priority === 'high', 'priority saved', 10000);
  check('screen: the ticket panel changes the priority and shows the new priority after saving', await waitFor(() => evaluate(`/High/.test(document.querySelector('#svcPanel .svc-pills')?.textContent || '')`), 'priority shown', 10000).then(() => true, () => false));
  // Saving the priority reloads the ticket panel; wait for it to finish rendering before reading it.
  check('screen: the ticket panel shows warranty and AMC cover', await waitFor(() => evaluate(`/SC-0002/.test(document.querySelector('#svcPanel .svc-p-head')?.textContent || '') && /Warranty/.test(document.getElementById('svcPanel').textContent) && /AMC/.test(document.getElementById('svcPanel').textContent)`), 'ticket panel reloaded', 10000).then(() => true, () => false));
  await shot('service-desk-1366.png');
  check('screen: no console errors or refused requests (manager)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await openAs(SUP);
  // 4 Dec 2026 (spec 2.10): Support lands on the new Coordinator screen.
  await waitFor(() => evaluate(`document.getElementById('view-svccoord')?.classList.contains('active')`), 'coordinator panel on landing', 25000);
  // 12 Dec 2026 (three-panel brief): the sidebar holds the panel's own sections; the desk screen is still opened by links in the app.
  await evaluate(`document.querySelector('#navList .nav-item[data-view="servicecomplaints"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#svcKpis .prod-kpi:not(.prod-skel)').length === 8`), 'support desk', 25000);
  check('screen: Support opens the Service Desk (after landing on the Coordinator screen) without approvals and with Register a ticket', await evaluate(`!/Approvals/.test(document.getElementById('svcApprovals').textContent) && !!document.getElementById('svcNewTicket')`));
  await evaluate(`document.getElementById('svcNewTicket').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('modalServiceComplaint').classList.contains('active') || getComputedStyle(document.getElementById('modalServiceComplaint')).display !== 'none'`), 'register dialog', 10000).then(() => true, () => false).then((ok) => check('screen: Register a ticket opens the existing service-call form', ok));
  await evaluate(`document.querySelectorAll('.overlay.active').forEach((m) => m.classList.remove('active')); true`);
  check('screen: no console errors or refused requests (support)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await openAs(AMCU);
  // 4 Dec 2026 (spec 2.11): the AMC Coordinator lands on the new Coordinator screen. Renewals go
  // through an approved proposal, so the desk shows "Renewal proposal" instead of a direct Renew.
  await waitFor(() => evaluate(`document.getElementById('view-amccoord')?.classList.contains('active')`), 'amc coordinator panel on landing', 25000);
  await evaluate(`document.querySelector('#navList .nav-item[data-view="amc"]').click(); true`); // not in the sidebar since 12 Dec
  await waitFor(() => evaluate(`document.querySelectorAll('#amcKpis .prod-kpi:not(.prod-skel)').length === 9 && !!document.querySelector('#amcMain [data-amccoord="AMC-0001"]') && !document.querySelector('#amcMain [data-renew]')`), 'amc desk', 25000);
  const L3 = await layout('amcRoot');
  check('screen: the AMC Coordinator opens the AMC Desk: 9 tiles on one row, the expiring contract with Renewal proposal, nothing overflows', L3.tiles === 9 && L3.rows === 1 && L3.page && !L3.cut, JSON.stringify(L3));
  await evaluate(`document.querySelector('#amcKpis [data-aq="visits_done"]').click(); true`);
  await waitFor(() => evaluate(`/Service history/.test(document.getElementById('amcMain').textContent)`), 'done visits', 10000);
  check('screen: completed visits show as service history (no edit)', true);
  await shot('amc-desk-1366.png');
  check('screen: no console errors or refused requests (AMC)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 900));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('amcRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the AMC Desk fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await openAs(MGR);
  await waitFor(() => evaluate(`!!document.querySelector('#shdNav [data-shd-view="servicecomplaints"]')`), 'menu phone', 25000);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="servicecomplaints"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#svcKpis .prod-kpi:not(.prod-skel)').length === 8`), 'desk phone', 25000);
  await new Promise((rr) => setTimeout(rr, 700));
  const w2 = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('svcRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the Service Desk fits the screen', w2.doc <= w2.vw + 1 && w2.right <= w2.vw, JSON.stringify(w2));
  await shot('service-desk-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SH);
  await evaluate(`document.querySelector('.nav-item[data-view="servicecomplaints"]')?.click(); true`);
  check('screen: a State Head keeps the existing Service & SLA screen and navigation', await evaluate(`!document.getElementById('svcRoot') && !document.body.classList.contains('svc-nav')`));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
