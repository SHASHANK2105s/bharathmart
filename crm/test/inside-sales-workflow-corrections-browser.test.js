'use strict';

/**
 * 11 Dec 2026 owner-approved Inside Sales workflow corrections, on screen (isolated DB / server, headless Chrome):
 *   desktop 1366 px - Enquiry Desk: a held possible duplicate shows Held + the four decisions + Escalate; Escalate asks a
 *   reason and records it; "Genuine new" releases and assigns; "Request type to confirm" offers Sales / Service / AMC and
 *   Service opens a Service Desk ticket; New Enquiry has the Request type field and a Service entry goes to the Service Desk;
 *   Super Admin Control Centre: duplicate rules, request-type routing words, escalation rules (saved with a reason) and
 *   the check-in monitor;
 *   phone 390 px - the desk queue and the decision dialog fit the screen.
 * No console errors or refused requests. Screenshots: QA_SHOT_DIR.
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-workflow-corrections-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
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
const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
function checkIn(uid) {
  const t = Date.now();
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, istToday(), t, t);
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(uid);
}
// Fill a desk dialog's textarea and submit it.
const submitDialog = (textareaId, text) => evaluate(`(() => { const t = document.getElementById('${textareaId}'); t.value = ${JSON.stringify(text)}; t.closest('form').requestSubmit(); return true; })()`);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const IS = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('Karnataka Inside Sales', 'is.ka@technopac.test', 'x', 'staff', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
  db.prepare(`INSERT OR IGNORE INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Chatbot Integration', 'chatbot-integration@technopac.com', 'x', 'staff', 'crm_admin', 'all_india', NULL, NULL, 1, 0, ?)`).run(now);
  checkIn(IS);
  require('../services/sales-engineer-coverage').validateAndSave(users.seKA, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  checkIn(users.seKA);
  const ingest = (p) => require('../routes/webhook').ingestLeadRecord(p);
  const first = ingest({ name: 'Ravi Foods', phone: '9845011111', source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: 'Need a pouch machine' });
  const held = ingest({ name: 'Ravi Foods', phone: '9845011111', source: 'Google Ads', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: 'Second form: 2 lines' });
  const unclear = ingest({ name: 'Unclear Plast', phone: '9845022222', source: 'JustDial', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru', notes: 'machine breakdown, maybe need a new one' });
  check('fixtures: one held duplicate and one request to confirm', held.held_for_duplicate_review === true && db.prepare('SELECT request_type FROM leads WHERE id = ?').get(unclear.lead_id).request_type === 'review',
    JSON.stringify({ first: first.lead_id, held: held.held_for_duplicate_review, unclear: unclear.lead_id }));

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const openEnquiries = () => evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.slds-rail-btn[data-view="enquiries"]') || document.querySelector('[data-view="enquiries"]'))?.click(); true`);
  const openQueue = async (q, ready) => { await evaluate(`document.querySelector('#deskKpis [data-queue="${q}"]').click(); true`); await waitFor(() => evaluate(ready), `${q} queue`, 15000); };

  // ---------------- Inside Sales, desktop
  await openAs(IS);
  await openEnquiries();
  // 12 Dec 2026 (three-panel brief §5): Service complaints / AMC requests tiles moved out of Inside Sales -> 14 tiles.
  // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-19): the retired "missing details" tile is hidden while it is empty -> 13 here.
  await waitFor(() => evaluate(`document.querySelectorAll('#deskKpis .desk-kpi:not(.desk-skel)').length >= 13`), 'enquiry desk', 25000);
  check('desk: a "Request type to confirm" tile is shown with its count', await evaluate(`/Request type to confirm/.test(document.querySelector('#deskKpis [data-queue="routing"]')?.textContent || '') && /1/.test(document.querySelector('#deskKpis [data-queue="routing"] .desk-kpi-v')?.textContent || '')`));
  await openQueue('duplicates', `!!document.querySelector('#deskMain [data-dupres="${held.lead_id}"]')`);
  const dupInfo = await evaluate(`(() => { const row = document.querySelector('#deskMain [data-dupres="${held.lead_id}"]').closest('tr'); return {
    text: row.textContent, actions: [...row.querySelectorAll('[data-dupres]')].map((b) => b.dataset.action), esc: !!row.querySelector('[data-escalate-type="possible_duplicate"]') }; })()`);
  check('desk: the held duplicate shows "Held, not assigned" and the four decisions', /Held, not assigned/.test(dupInfo.text) && dupInfo.actions.join(',') === 'genuine_new,link_repeat,duplicate,keep_pending', JSON.stringify(dupInfo));
  check('desk: the held duplicate has an Escalate button', dupInfo.esc);
  await shot('corrections-desk-duplicates-1366.png');

  await evaluate(`document.querySelector('#deskMain [data-escalate-type="possible_duplicate"][data-escalate-id="${held.lead_id}"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('deskEscReason')`), 'escalate dialog');
  await shot('corrections-escalate-dialog-1366.png');
  await submitDialog('deskEscReason', 'Customer has called twice about this, please decide');
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'exception_escalated_manual' AND actor_id = ?").get(IS).n === 1, 'manual escalation saved', 10000);
  check('desk: Escalate with a reason is saved and audited, the State Head is told', db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'exception_escalated' AND user_id = ?").get(users.shKA).n === 1);
  await waitFor(() => evaluate(`/Escalate \\(L1\\)/.test(document.querySelector('#deskMain [data-escalate-id="${held.lead_id}"]')?.textContent || '')`), 'level shown on the button', 10000).catch(() => false);
  check('desk: the button shows the level reached', await evaluate(`/L1/.test(document.querySelector('#deskMain [data-escalate-id="${held.lead_id}"]')?.textContent || '')`));

  await evaluate(`document.querySelector('#deskMain [data-dupres="${held.lead_id}"][data-action="genuine_new"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('deskDupReason')`), 'duplicate decision dialog');
  await submitDialog('deskDupReason', 'Second plant in Hosur, a new requirement');
  await waitFor(() => Number(db.prepare('SELECT duplicate_hold FROM leads WHERE id = ?').get(held.lead_id).duplicate_hold) === 0, 'duplicate released', 10000);
  // Release and assignment are separate writes: wait for the owner too before checking it (no race under load).
  await waitFor(() => db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(held.lead_id).owner_id != null, 'released enquiry assigned', 10000).catch(() => {});
  check('desk: "Genuine new" releases the enquiry and it is assigned to the checked-in engineer', Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(held.lead_id).owner_id) === Number(users.seKA));

  await openQueue('routing', `!!document.querySelector('#deskMain [data-classify="${unclear.lead_id}"]')`);
  const rInfo = await evaluate(`[...document.querySelector('#deskMain [data-classify="${unclear.lead_id}"]').closest('tr').querySelectorAll('[data-classify]')].map((b) => b.dataset.type).join(',')`);
  check('desk: the request to confirm offers Sales, Service and AMC', rInfo === 'sales,service,amc', rInfo);
  await shot('corrections-desk-routing-1366.png');
  await evaluate(`document.querySelector('#deskMain [data-classify="${unclear.lead_id}"][data-type="service"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('deskClsReason')`), 'classify dialog');
  await submitDialog('deskClsReason', 'Customer says the machine stopped working');
  await waitFor(() => db.prepare('SELECT request_type FROM leads WHERE id = ?').get(unclear.lead_id).request_type === 'service', 'classified as service', 10000);
  const routedRef = db.prepare('SELECT routed_ref FROM leads WHERE id = ?').get(unclear.lead_id).routed_ref;
  check('desk: "Service" opens a Service Desk ticket and the enquiry keeps its reference', !!routedRef && !!db.prepare('SELECT id FROM service_complaints WHERE id = ?').get(routedRef), String(routedRef));

  // New Enquiry: request type field; Service goes to the Service Desk.
  await evaluate(`openModal('modalEnquiry'); true`);
  await waitFor(() => evaluate(`!!document.getElementById('f_request_type') && document.getElementById('modalEnquiry').classList.contains('active')`), 'new enquiry form');
  const opts = await evaluate(`[...document.getElementById('f_request_type').options].map((o) => o.value).join(',')`);
  check('new enquiry: Request type offers Sales, Service, AMC and Not sure (Sales by default)', opts === 'sales,service,amc,review' && await evaluate(`document.getElementById('f_request_type').value === 'sales'`), opts);
  const before = db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n;
  await evaluate(`(() => { const set = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); };
    set('f_name', 'Walk-in Service Customer'); set('f_phone', '9845033333'); set('f_company', 'Walkin Snacks');
    const src = document.getElementById('f_source'); src.value = [...src.options].some((o) => o.value === 'Website') ? 'Website' : src.options[1].value; src.dispatchEvent(new Event('change'));
    set('f_request_type', 'service'); const stSel = document.getElementById('f_state'); stSel.value = 'Karnataka'; stSel.dispatchEvent(new Event('change')); set('f_city', 'Bengaluru'); set('f_notes', 'Sealing jaw not heating');
    return true; })()`);
  await sleep(400);
  await evaluate(`document.getElementById('saveEnquiryBtn').click(); true`);
  await waitFor(() => db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n === before + 1, 'service ticket from the form', 15000).catch(() => false);
  check('new enquiry: a Service request goes to the Service Desk (ticket, no sales enquiry)', db.prepare('SELECT COUNT(*) n FROM service_complaints').get().n === before + 1
    && !db.prepare("SELECT 1 FROM leads WHERE phone = '9845033333'").get(), await evaluate(`document.getElementById('f_save_msg')?.textContent || ''`));
  check('desk: no console errors or refused requests (Inside Sales)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---------------- phone 390 px
  const p2 = ingest({ name: 'Ravi Foods', phone: '9845011111', source: 'WhatsApp', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru', notes: 'Third message from WhatsApp' });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await openAs(IS); await openEnquiries();
  await waitFor(() => evaluate(`document.querySelectorAll('#deskKpis .desk-kpi:not(.desk-skel)').length >= 13`), 'enquiry desk (390)', 25000);
  await openQueue('duplicates', `!!document.querySelector('#deskMain [data-dupres="${p2.lead_id}"]')`);
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('deskRoot').getBoundingClientRect().right) })`);
  check('phone 390: the duplicates queue fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('corrections-desk-duplicates-390.png');
  await evaluate(`document.querySelector('#deskMain [data-dupres="${p2.lead_id}"][data-action="link_repeat"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('deskDupReason')`), 'dialog (390)');
  const dlg = await evaluate(`(() => { const m = document.querySelector('.desk-action-modal').getBoundingClientRect(); return { vw: window.innerWidth, left: Math.round(m.left), right: Math.round(m.right) }; })()`);
  check('phone 390: the decision dialog fits the screen', dlg.left >= 0 && dlg.right <= dlg.vw, JSON.stringify(dlg));
  await shot('corrections-link-dialog-390.png');
  await submitDialog('deskDupReason', 'Same customer, repeat order for the same plant');
  await waitFor(() => db.prepare('SELECT related_lead_id FROM leads WHERE id = ?').get(p2.lead_id).related_lead_id === first.lead_id, 'linked as repeat', 10000);
  // Link and owner are separate writes: wait for the owner too (no race under load).
  await waitFor(() => Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(p2.lead_id).owner_id) === Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(first.lead_id).owner_id), 'repeat given to the same engineer', 10000).catch(() => {});
  check('phone 390: "Link as repeat" links it to the existing enquiry and gives it to the same engineer', Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(p2.lead_id).owner_id) === Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(first.lead_id).owner_id));
  check('phone 390: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---------------- Super Admin Control Centre, desktop
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await openAs(users.admin);
  const page = async (ps, sel) => { await evaluate(`saConsoleGo('panels', { panel: '2-7', ps: '${ps}' }); true`); await waitFor(() => evaluate(`!!document.querySelector('${sel}')`), `SA ${ps}`, 20000); };
  const answerReason = async (text) => { await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason prompt', 10000); await evaluate(`document.getElementById('sacReasonText').value = ${JSON.stringify(text)}; document.getElementById('sacReasonForm').requestSubmit(); true`); };

  await page('workflow', '#sacDupF');
  check('Super Admin: Workflow shows the duplicate rules with the hold, window and repeat-delivery settings', await evaluate(`(() => { const f = document.getElementById('sacDupF'); return f.elements.hold.checked && f.elements.days.value === '30' && f.elements.hours.value === '24'; })()`));
  await evaluate(`(() => { const f = document.getElementById('sacDupF'); f.elements.days.value = '21'; f.requestSubmit(); return true; })()`);
  await answerReason('Owner asked for a three-week duplicate window');
  await waitFor(() => require('../services/intake-workflow').getPolicy().duplicate.window_days === 21, 'duplicate window saved', 10000);
  check('Super Admin: the duplicate window is saved with a reason and audited', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'inside_sales_intake_policy_changed'").get().n >= 1);
  await shot('corrections-sa-duplicates-1366.png');

  await page('routing', '#sacRouteF');
  check('Super Admin: Service & AMC Routing shows the request-type rule and the routing words', await evaluate(`/Request type at intake/.test(document.getElementById('sacRoot').textContent) && /breakdown/.test(document.querySelector('#sacRouteF [name=svc]').value)`));
  await shot('corrections-sa-routing-1366.png');

  await page('exceptions', '#sacEscF');
  const escInfo = await evaluate(`({ rules: document.querySelectorAll('#sacEscF details.scc-esc-rule').length, ownLadder: !!document.querySelector('#sacRoot [data-own-ladder]'), open: /Open escalations \\(1\\)/.test(document.getElementById('sacRoot').textContent) })`);
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-32): "First contact overdue" is escalated by its own first-contact ladder, so
  // its rule is not edited here (a note links to SLA, Reminders & Escalation): 9 editable rules of the ten types.
  check('Super Admin: Exception Management shows the nine editable escalation rules, the first-contact ladder note and the open escalation', escInfo.rules === 9 && escInfo.ownLadder && escInfo.open, JSON.stringify(escInfo));
  await evaluate(`(() => { const f = document.getElementById('sacEscF'); f.querySelector('[data-dl="possible_duplicate"]').value = '90'; f.requestSubmit(); return true; })()`);
  await answerReason('Duplicates should be decided within 90 minutes');
  await waitFor(() => require('../services/exception-escalation').getConfig().rules.possible_duplicate.deadline_minutes === 90, 'escalation rule saved', 10000);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'inside_sales_escalation_config_changed'").get().n >= 1, 'escalation change audited', 10000).catch(() => {});
  check('Super Admin: an escalation deadline is saved with a reason; other rules are unchanged', require('../services/exception-escalation').getConfig().rules.unassigned.deadline_minutes === 60
    && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'inside_sales_escalation_config_changed'").get().n === 1,
    JSON.stringify({ unassigned: require('../services/exception-escalation').getConfig().rules.unassigned.deadline_minutes, audits: db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'inside_sales_escalation_config_changed'").get().n }));
  await shot('corrections-sa-escalation-1366.png');

  await page('assignment', '#sacPrevF');
  check('Super Admin: Assignment shows the check-in monitor with who cannot receive and why', await evaluate(`/Check-in today/.test(document.getElementById('sacRoot').textContent) && /Not checked in today/.test(document.getElementById('sacRoot').textContent)`));
  await shot('corrections-sa-checkin-1366.png');
  check('Super Admin: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
