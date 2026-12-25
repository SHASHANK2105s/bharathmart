'use strict';

/**
 * Enquiry Desk for Inside Sales (isolated DB / server). API: queue counts from real records (unassigned, overdue first
 * response, details missing, possible duplicates, missed calls with called-back status, new), state scope (no Tamil
 * Nadu), search, permissions flags, other roles refused. Screen (headless Chrome): Enquiries opens as the desk for
 * Inside Sales with all 8 queues; Call / Assign / Complete & assign / duplicate review / Call back reuse the existing
 * dialogs and endpoints; Full enquiry list and back; XSS-safe; no console errors; fits 390 px; a Sales Engineer keeps
 * the existing screen. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
// 11 Dec 2026: fixtures are created up to 5 hours before "now" and the desk opens on today's IST date; pin the clock
// (this process, the server and the page) to midday of the same IST date when run just after midnight. Assertions unchanged.
const CLOCK = require('./_test-clock').pinForFixtures('enquiry-desk-browser');
const tb = require('./_bootstrap');
tb.setup({ name: 'enquiry-desk-browser', isolate: true });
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
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}

async function run() {
  const SE = users.rajesh; const now = Date.now(); const MIN = 60000;
  const IS = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Karnataka Enquiry Desk', 'desk.ka@technopac.test', 'x', 'staff', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(now).lastInsertRowid;

  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _off = (typeof CLOCK !== 'undefined' && CLOCK.offset) || 0; const _d = new Date(Date.now() + _off + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(IS, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(IS); }
  require('../services/lead-details-intake').ensureSchema();
  require('../services/lead-duplicates').ensureSchema();
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,sla_deadline,first_contacted_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  L.run('ENQ-D1', 'Ravi', 'Kaveri Foods', '9845400001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'new', null, now + 3 * 3600000, null, now - 10 * MIN);
  L.run('ENQ-D2', 'Suma', 'Global <img src=x onerror="window.__deskXss=1"> Packs', '9845400002', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Filling Machine', 'new', null, now - 30 * MIN, null, now - 5 * 3600000);
  L.run('ENQ-D3', 'Anil', 'Hubli Agro', '9845400003', 'Karnataka', 'Hubli', 'Karnataka', 'JustDial', 'Labeling Machine', 'contacted', SE, now - 60 * MIN, now - 90 * MIN, now - 4 * 3600000);
  L.run('ENQ-D4', 'Kiran', 'No Details Co', '9845400004', 'Karnataka', null, 'Karnataka', 'Website', null, 'new', null, null, null, now - 20 * MIN);
  db.prepare("UPDATE leads SET details_missing = 1, details_missing_fields = 'product,city', details_due_at = ? WHERE id = 'ENQ-D4'").run(now + 2 * 3600000);
  L.run('ENQ-D5', 'Dup One', 'Twin Foods', '9845400005', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'assigned', SE, null, now - 30 * MIN, now - 3 * 3600000);
  L.run('ENQ-D6', 'Dup Two', 'Twin Foods Pvt Ltd', '9845400005', 'Karnataka', 'Bengaluru', 'Karnataka', 'IndiaMART', 'Pouch Packing Machine', 'assigned', SE, null, now - 20 * MIN, now - 2 * 3600000);
  L.run('ENQ-DTN', 'Chennai', 'Chennai Foods', '9845400099', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'Pouch Packing Machine', 'new', null, now - 60 * MIN, null, now - 15 * MIN);
  const flag = db.prepare("INSERT INTO lead_duplicate_flags (lead_id, matched_lead_id, match_on, status, created_at) VALUES ('ENQ-D6','ENQ-D5','phone','open',?)").run(now - MIN).lastInsertRowid;
  const C = db.prepare(`INSERT INTO telephony_calls (id, lead_id, salesperson_id, direction, caller_number, recipient_number, status, started_at, duration_seconds, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?)`);
  C.run('CALL-D1', null, IS, 'inbound', '9845400001', '08000000000', 'missed', now - 30 * MIN, now, now);
  C.run('CALL-D2', null, IS, 'inbound', '9845400003', '08000000000', 'no_answer', now - 60 * MIN, now, now);
  C.run('CALL-D3', 'ENQ-D3', IS, 'outbound', '08000000000', '9845400003', 'completed', now - 50 * MIN, now, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  require('../services/enquiry-capture-failures').recordFailure({ source:'Website', payload:{ external_lead_id:'QA-FAILED-CAPTURE', name:'QA Failed Capture', phone:'9845409999', state:'Karnataka' }, reason:'Missing required product detail' });
  db.prepare(`INSERT INTO lead_language_handoffs (lead_id,language,status,requested_by,previous_owner_id,reason,requested_at)
    VALUES ('ENQ-D5','Tamil','pending',?,?,?,?)`).run(IS,SE,'Waiting for a Tamil-speaking employee',now-MIN);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', ...CLOCK.serverEnv } });

  // ---------------- API
  const r = await json('GET', '/api/enquiry-desk', null, IS); const d = r.body || {};
  check('API: queue counts from the records include both new exception queues', r.status === 200 && d.counts.unassigned === 2 && d.counts.overdue === 1 && d.counts.details === 1 && d.counts.duplicates === 1 && d.counts.missed === 2 && d.kpis.missed_not_called_back === 1 && d.counts.new === 6 && d.counts.failed === 1 && d.counts.language === 1, JSON.stringify(d.counts));
  check('API: the default queue is Unassigned, oldest first, and never shows the Tamil Nadu enquiry', d.queue === 'unassigned' && d.items.map((x) => x.id).join() === 'ENQ-D2,ENQ-D1' && !JSON.stringify(d).includes('ENQ-DTN'), d.items.map((x) => x.id).join());
  const ov = (await json('GET', '/api/enquiry-desk?queue=overdue', null, IS)).body;
  check('API: overdue first response = never contacted and past the deadline', ov.items.length === 1 && ov.items[0].id === 'ENQ-D2', ov.items.map((x) => x.id).join());
  const ms = (await json('GET', '/api/enquiry-desk?queue=missed', null, IS)).body;
  const cb = Object.fromEntries(ms.items.map((x) => [x.id, x.called_back]));
  check('API: missed calls are matched to enquiries by phone and show whether they were called back', cb['CALL-D1'] === false && cb['CALL-D2'] === true && ms.items.find((x) => x.id === 'CALL-D1').lead_id === 'ENQ-D1', JSON.stringify(ms.items.map((x) => [x.id, x.lead_id, x.called_back])));
  const sr = (await json('GET', '/api/enquiry-desk?queue=new&search=hubli', null, IS)).body;
  check('API: search inside a queue', sr.total === 1 && sr.items[0].id === 'ENQ-D3', `${sr.total}`);
  check('API: Inside Sales can review duplicates and complete details but cannot log Sales Engineer calls', d.can_call === false && d.can_review_duplicates === true && d.can_complete_details === true, JSON.stringify({ c: d.can_call, r: d.can_review_duplicates, k: d.can_complete_details }));
  const denied = await Promise.all([SE, users.shKA, users.accounts].map((id) => json('GET', '/api/enquiry-desk', null, id)));
  check('API: Sales Engineer, State Head and Accounts are refused (403)', denied.every((x) => x.status === 403), denied.map((x) => x.status).join(' '));

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  if (CLOCK.offset) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK.browserSource });
  const openEnquiries = () => evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.slds-rail-btn[data-view="enquiries"]') || document.querySelector('[data-view="enquiries"]'))?.click(); true`);

  await openAs(IS);
  await openEnquiries();
  // 10 Dec 2026: Inside Sales Batches 2-5 added six queues (needs attention, location verification, invalid,
  // assignment exceptions, service complaints, AMC requests), so the desk now has 14 tiles; every count is still checked.
  // 11 Dec 2026 (owner-approved routing correction): + "Request type to confirm" -> 15 tiles. 11 Dec 2026 (SE final brief §3.2): + "Number to verify" -> 16 tiles.
  // 12 Dec 2026 (three-panel brief §5): the Service complaints and AMC requests tiles moved to the Support / AMC Coordinator
  // panels and are no longer shown to Inside Sales -> 14 tiles. Every remaining count is still checked.
  await waitFor(() => evaluate(`document.querySelectorAll('#deskKpis .desk-kpi:not(.desk-skel)').length === 14 && document.querySelectorAll('#deskMain .desk-list tbody tr').length === 2`), 'enquiry desk', 25000);
  const info = await evaluate(`(() => ({
    tiles: [...document.querySelectorAll('#deskKpis .desk-kpi')].map((k) => k.querySelector('.desk-kpi-l').textContent + '=' + k.querySelector('.desk-kpi-v').textContent),
    oldHidden: [...document.querySelectorAll('#view-enquiries > :not(#deskRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    call: document.querySelectorAll('#deskMain [data-call], #deskMain [data-log]').length, /* 19 Nov 2026: rows offer Log call (call card dials + records) */ assign: document.querySelectorAll('#deskMain [data-assign]').length
  }))()`);
  check('screen: Inside Sales opens Enquiries as the Enquiry Desk with all 14 queue tiles (no Service / AMC); the old list is hidden', info.tiles.join('|') === 'Unassigned=2|Overdue first response=1|Older records: missing details=1|Needs attention=2|Possible duplicates=1|Missed calls=2|New today=6|Failed captures=1|Language reassignment=1|Location verification=1|Invalid enquiries=0|Assignment exceptions=0|Request type to confirm=0|Number to verify=0' && info.oldHidden, info.tiles.join('|'));
  // 10 Dec 2026: the Needs attention tile printed "undefined" as its sub-label.
  const kpiText = await evaluate(`document.getElementById('deskKpis').textContent`);
  check('screen: every queue tile has a proper sub-label (no "undefined")', !/undefined/.test(kpiText), kpiText.replace(/\s+/g, ' ').slice(0, 200));
  check('screen: each unassigned enquiry has Assign and no call action for Inside Sales', info.call === 0 && info.assign === 2, JSON.stringify(info));
  await evaluate(`document.querySelector('#deskKpis [data-queue="failed"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-capture-retry]') && !!document.querySelector('#deskMain [data-capture-dismiss]')`), 'failed capture queue', 10000);
  check('screen: failed capture queue exposes safe retry and reasoned dismiss actions', await evaluate(`/Missing required product detail/.test(document.getElementById('deskMain').textContent)`));
  await evaluate(`document.querySelector('#deskKpis [data-queue="language"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-open="ENQ-D5"]')`), 'language queue', 10000);
  check('screen: pending language handoff shows its requested language and current owner', await evaluate(`/Tamil/.test(document.getElementById('deskMain').textContent) && /Waiting for a Tamil-speaking employee/.test(document.getElementById('deskMain').textContent)`));
  await evaluate(`document.querySelector('#deskPeriod').value='custom'; document.querySelector('#deskPeriod').dispatchEvent(new Event('change')); true`);
  check('screen: custom date range exposes both date pickers', await evaluate(`!document.getElementById('deskFromWrap').hidden && !document.getElementById('deskToWrap').hidden`));
  await evaluate(`document.querySelector('#deskPeriod').value='today'; document.querySelector('#deskPeriod').dispatchEvent(new Event('change')); document.querySelector('#deskKpis [data-queue="unassigned"]').click(); true`);
  check('screen: a script payload in a customer name is shown as text and does not run', await evaluate(`window.__deskXss === undefined && !document.querySelector('#deskRoot img[src="x"]')`));
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('desk-1600.png');

  // 11 Dec 2026: the period change + Unassigned click reload the list; wait for the row instead of racing it.
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-assign="ENQ-D2"]')`), 'unassigned list reloaded', 10000);
  await evaluate(`document.querySelector('#deskMain [data-assign="ENQ-D2"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('lead_reassign_id')?.value === 'ENQ-D2' && getComputedStyle(document.getElementById('lead_reassign_id').closest('.overlay, .modal-overlay, [id^="modal"]') || document.body).display !== 'none'`), 'assign dialog', 10000);
  check('screen: Assign opens the existing assignment dialog for that enquiry', true);
  await evaluate(`document.querySelectorAll('.overlay.active, .modal.active').forEach((m) => m.classList.remove('active')); (typeof closeModal === 'function') && document.querySelectorAll('[id^="modal"]').forEach((m) => { try { closeModal(m.id); } catch (_) {} }); true`);

  await evaluate(`document.querySelector('#deskKpis [data-queue="duplicates"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-review][data-decision="not_duplicate"]')`), 'duplicates queue', 10000);
  await evaluate(`document.querySelector('#deskMain [data-review][data-decision="not_duplicate"]').click(); true`);
  await waitFor(() => db.prepare('SELECT status FROM lead_duplicate_flags WHERE id = ?').get(flag).status === 'not_duplicate', 'review saved', 10000);
  await waitFor(() => evaluate(`document.querySelector('#deskKpis [data-queue="duplicates"] .desk-kpi-v').textContent === '0'`), 'duplicates cleared', 10000);
  check('screen: "Not duplicate" saves the review through the server and clears the queue', true);

  await evaluate(`document.querySelector('#deskKpis [data-queue="missed"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#deskMain .desk-list tbody tr').length === 2`), 'missed queue', 10000);
  check('screen: Missed calls shows both calls and callback status without allowing Inside Sales to call', await evaluate(`document.querySelectorAll('#deskMain .desk-list tbody tr').length === 2 && document.querySelectorAll('#deskMain [data-call]').length === 0 && /Not yet/.test(document.getElementById('deskMain').textContent) && /Yes/.test(document.getElementById('deskMain').textContent)`));

  await evaluate(`document.querySelector('#deskKpis [data-queue="details"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-details]')`), 'details queue', 10000);
  await evaluate(`document.querySelector('#deskMain [data-details]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('detailsMissingOverlay')`), 'details dialog', 10000);
  check('screen: "Complete & assign" opens the existing details dialog', true);
  await evaluate(`document.getElementById('detailsMissingOverlay')?.remove(); true`);

  await evaluate(`document.getElementById('deskFull').click(); true`);
  await new Promise((rr) => setTimeout(rr, 500));
  const full = await evaluate(`({ desk: getComputedStyle(document.getElementById('deskRoot')).display, back: !document.getElementById('deskBackBar').hidden, list: [...document.querySelectorAll('#view-enquiries > :not(#deskRoot):not(#deskBackBar)')].some((el) => getComputedStyle(el).display !== 'none') })`);
  await evaluate(`document.getElementById('deskBackBtn').click(); true`);
  await new Promise((rr) => setTimeout(rr, 500));
  const back = await evaluate(`getComputedStyle(document.getElementById('deskRoot')).display !== 'none'`);
  check('screen: "Full enquiry list" shows the existing list, and "Back to Enquiry Desk" returns', full.desk === 'none' && full.back && full.list && back, JSON.stringify({ full, back }));
  check('screen: no console errors after the queue actions', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 700));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('deskRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the desk fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('desk-390.png');

  // 11 Dec 2026: a failed capture without a state is in the central queue; Verify location works at phone width.
  const central = require('../services/enquiry-capture-failures').recordFailure({ source: 'IndiaMART', payload: { external_lead_id: 'QA-CENTRAL-1', name: 'QA Central Buyer', phone: '9845408888', email: 'central@qa.test', city: 'Bengaluru', product: 'Pouch Packing Machine' }, reason: 'Temporary capture error' }).id;
  await evaluate(`document.querySelector('#deskKpis [data-queue="unassigned"]').click(); true`);
  await new Promise((rr) => setTimeout(rr, 400));
  await evaluate(`document.querySelector('#deskKpis [data-queue="failed"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#deskMain [data-capture-location="${central}"]')`), 'central capture row', 10000);
  check('screen (390 px): a capture with no state shows "Verify location" and no e-mail address', await evaluate(`/No verified state/.test(document.getElementById('deskMain').textContent) && !/central@qa\.test/.test(document.getElementById('deskMain').textContent)`));
  await evaluate(`document.querySelector('#deskMain [data-capture-location="${central}"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('capVerifyState')`), 'verify location dialog', 10000);
  const dlg = await evaluate(`(() => { const m = document.querySelector('.desk-action-modal').getBoundingClientRect(); return { vw: window.innerWidth, left: Math.round(m.left), right: Math.round(m.right), nothingChosen: document.getElementById('capVerifyState').value === '' }; })()`);
  check('screen (390 px): the dialog fits the phone and pre-selects nothing (no guessing)', dlg.left >= 0 && dlg.right <= dlg.vw && dlg.nothingChosen, JSON.stringify(dlg));
  await evaluate(`(() => { const st = document.getElementById('capVerifyState'); st.value = 'Karnataka'; st.dispatchEvent(new Event('change')); const c = document.getElementById('capVerifyCity'); c.value = [...c.options].find((o) => o.value === 'Bengaluru') ? 'Bengaluru' : c.options[1].value; document.getElementById('capVerifyReason').value = 'Confirmed on the IndiaMART buyer profile'; document.querySelector('.desk-action-modal form').requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare('SELECT status FROM enquiry_capture_failures WHERE id = ?').get(central).status === 'resolved', 'central capture resolved', 15000);
  const capLead = db.prepare('SELECT resolved_lead_id FROM enquiry_capture_failures WHERE id = ?').get(central).resolved_lead_id;
  check('screen (390 px): Save and assign verifies the location and captures the enquiry with that state', !!capLead && db.prepare('SELECT state FROM leads WHERE id = ?').get(capLead).state === 'Karnataka', String(capLead));
  check('screen: no console errors after verifying a capture location', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await cdp('Emulation.clearDeviceMetricsOverride');

  await openAs(SE);
  await openEnquiries();
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: a Sales Engineer keeps the existing Enquiries screen', await evaluate(`!document.getElementById('deskRoot') && !document.getElementById('view-enquiries').classList.contains('desk-on')`));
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
