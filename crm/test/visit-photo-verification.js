'use strict';

/**
 * SP-07: field-visit photos are real uploads with authorised retrieval.
 * API part (multipart) + one browser pass of the End Visit screen (headless Chrome over CDP).
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'visit-photo', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
let otpStub; const otpDeliveries = [];
const pickCode = (sent, tail) => (sent.filter((x) => x.to.endsWith(tail) && /^\d{6}$/.test(String(x.code || ''))).pop() || {}).code;
async function visitCodes(visitId, phase, userId) {
  const before = otpDeliveries.length;
  const r = await json('POST', `/api/hrms/visits/${visitId}/otp`, { phase }, userId);
  if (r.status !== 200) throw new Error(`visit code request ${r.status} ${JSON.stringify(r.body)}`);
  const sent = otpDeliveries.slice(before);
  return { otp_challenge_id: r.body.challenge_id, customer_otp: pickCode(sent, '9876504001'), engineer_otp: pickCode(sent, '9876500002') };
}
async function multipart(route, fields, file, userId) {
  const form = new FormData();
  Object.entries(fields || {}).forEach(([k, v]) => form.append(k, String(v)));
  if (file) form.append('photo', new Blob([file.buf], { type: file.type }), file.name);
  const res = await fetch(`${server.baseUrl}${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(userId)}` }, body: form });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function getPhoto(visitId, kind, userId) {
  const res = await fetch(`${server.baseUrl}/api/hrms/visits/${visitId}/photo?kind=${kind}`, { headers: { Cookie: `tp_token=${tokenFor(userId)}` } });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()) };
}
const visit = (id) => db.prepare('SELECT * FROM service_visits WHERE id = ?').get(id);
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  const se = users.rajesh; const otherSe = users.seTN; const bhKA = users.bhKA; const bhOther = users.bhTN; const admin = users.admin;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-VPH-1','Photo Customer','Photo Foods','9876504001','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // 1 Dec 2026 rule: a Sales Engineer books a field visit only after recording the customer's technical requirement.
  db.prepare("INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES ('ENQ-VPH-1', '500 g pouches of spices', '25 packs per minute', 'submitted', ?, ?)").run(Date.now(), Date.now());
  // Let this process finish its staged migrations before the server opens the same database;
  // otherwise both run them at once and one hits "database is locked".
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // Arrival and departure codes (Batch 1 owner rule, 11 Dec 2026) go by WhatsApp to the customer and the engineer. A local
  // stub stands in for the WhatsApp API so the test reads the delivered codes; nothing leaves the machine.
  db.prepare("UPDATE users SET business_mobile_number = '9876500002' WHERE id = ?").run(se);
  await new Promise((resolve) => { otpStub = require('http').createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; }); req.on('end', () => {
      let m = {}; try { m = JSON.parse(raw || '{}'); } catch (_) {}
      otpDeliveries.push({ to: String(m.to || ''), code: m.template?.components?.find((x) => x.type === 'body')?.parameters?.[0]?.text });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ messages: [{ id: `wamid.photo.${otpDeliveries.length}` }] }));
    });
  }).listen(0, '127.0.0.1', resolve); });
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: 'isolated-test-token', WA_PHONE_NUMBER_ID: 'TEST-PHONE-ID',
    WA_TEMPLATE_VISIT_OTP: 'technopac_visit_otp_test', WA_TEMPLATE_LANG: 'en', WA_API_BASE: `http://127.0.0.1:${otpStub.address().port}` } });

  const created = await json('POST', '/api/hrms/visits', { lead_id: 'ENQ-VPH-1', scheduled_date: today, purpose: 'Photo test visit' }, se);
  const vid = created.body && (created.body.id || (created.body.visit && created.body.visit.id));
  check('precondition: Sales Engineer schedules a visit', created.status === 201 || created.status === 200, `status=${created.status} id=${vid}`);

  // Start: a client-supplied photo_path is ignored; the uploaded file is stored under a server name.
  const badType = await multipart(`/api/hrms/visits/${vid}/start`, { gps_lat: 12.97, gps_lng: 77.59 }, { buf: Buffer.from('not an image'), type: 'text/plain', name: 'x.txt' }, se);
  check('non-image upload rejected (400), visit not started', badType.status === 400 && visit(vid).status !== 'in_progress', `status=${badType.status} visit=${visit(vid).status}`);
  const big = await multipart(`/api/hrms/visits/${vid}/start`, { gps_lat: 12.97, gps_lng: 77.59 }, { buf: Buffer.alloc(5 * 1024 * 1024 + 10, 1), type: 'image/png', name: 'big.png' }, se);
  check('photo over 5 MB rejected (400)', big.status === 400, `status=${big.status}`);
  const arrival = await visitCodes(vid, 'check_in', se);
  const start = await multipart(`/api/hrms/visits/${vid}/start`, { gps_lat: 12.97, gps_lng: 77.59, photo_path: '../../server.js', ...arrival }, { buf: PNG, type: 'image/png', name: 'site.png' }, se);
  const v1 = visit(vid);
  check('start with a photo: stored under a server-generated name, client photo_path ignored',
    start.status === 200 && v1.status === 'in_progress' && /^start-\d+-[a-f0-9]{12}\.png$/.test(v1.photo_path || '') && !String(v1.photo_path).includes('..'),
    `status=${start.status} photo_path=${v1.photo_path} ${(start.body && start.body.error) || ""}`);
  const ownStart = await getPhoto(vid, 'start', se);
  check('owner can view the start photo (same bytes)', ownStart.status === 200 && ownStart.buf.equals(PNG), `status=${ownStart.status} bytes=${ownStart.buf.length}`);

  // Retrieval scope
  const otherView = await getPhoto(vid, 'start', otherSe);
  const bhView = await getPhoto(vid, 'start', bhKA);
  const bhOtherView = await getPhoto(vid, 'start', bhOther);
  const adminView = await getPhoto(vid, 'start', admin);
  check('another Sales Engineer and another branch head get 404; own branch head and Super Admin can view',
    otherView.status === 404 && bhOtherView.status === 404 && bhView.status === 200 && adminView.status === 200,
    `otherSE=${otherView.status} otherBH=${bhOtherView.status} ownBH=${bhView.status} admin=${adminView.status}`);

  // A legacy client-supplied string in the column is never served.
  db.prepare("UPDATE service_visits SET photo_path = '../../server.js' WHERE id = ?").run(vid);
  const legacy = await getPhoto(vid, 'start', se);
  check('a legacy client-supplied path is never served (404)', legacy.status === 404, `status=${legacy.status}`);

  // ---- Browser: End Visit with a site photo
  const login = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD, portal: 'crm' }) });
  const cookie = (login.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${cookie}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  const photoFile = path.join(process.env.TEST_TEMP_ROOT, 'site-completion.png');
  fs.writeFileSync(photoFile, PNG);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('DOM.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: cookie, httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'writes unblocked', 20000);
  await evaluate(`(() => { navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 5 } }); openSeEndVisitModal('${vid}'); })()`);
  await waitFor(() => evaluate(`document.getElementById('modalSeEndVisit')?.classList.contains('active')`), 'end visit modal');
  const { root } = await cdp('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#se_vis_end_photo' });
  await cdp('DOM.setFileInputFiles', { files: [photoFile], nodeId });
  const sentBefore = otpDeliveries.length;
  await evaluate(`(() => { document.getElementById('se_vis_end_notes').value = 'Site inspected; photo attached'; submitSeEndVisit(); })()`);
  // The departure codes window: the engineer types the two codes that arrived by WhatsApp.
  await waitFor(() => evaluate(`!!document.getElementById('seVisitCustomerOtp')?.offsetParent`), 'departure codes window', 20000);
  const sentOut = await waitFor(() => { const x = otpDeliveries.slice(sentBefore); return pickCode(x, '9876504001') && pickCode(x, '9876500002') ? x : null; }, 'departure codes', 15000);
  await evaluate(`(() => { const c = document.getElementById('seVisitCustomerOtp'), e = document.getElementById('seVisitEngineerOtp'); c.value = ${JSON.stringify(pickCode(sentOut, '9876504001'))}; e.value = ${JSON.stringify(pickCode(sentOut, '9876500002'))}; [c, e].forEach((x) => x.dispatchEvent(new Event('input', { bubbles: true }))); confirmSeVisitOtp(); return true; })()`);
  await waitFor(() => visit(vid).status === 'completed', 'visit completed', 20000);
  const done = visit(vid);
  const completion = await getPhoto(vid, 'completion', se);
  check('browser: End Visit with a site photo completes the visit and stores the completion photo',
    done.status === 'completed' && /^completion-\d+-[a-f0-9]{12}\.png$/.test(done.completion_photo_path || '') && completion.status === 200 && completion.buf.equals(PNG),
    `status=${done.status} completion_photo_path=${done.completion_photo_path} get=${completion.status}`);

  await evaluate('loadSeFieldVisits()');
  let link = '';
  try {
    link = await waitFor(() => evaluate(`(() => { const a = [...document.querySelectorAll('#seVisitsTbody a')].find((x) => x.textContent.includes('Site photo')); return a ? a.getAttribute('href') : ''; })()`), 'site photo link');
  } catch (err) {
    const apiRow = await json('GET', '/api/hrms/visits', null, se);
    const row = (Array.isArray(apiRow.body) ? apiRow.body : (apiRow.body && (apiRow.body.visits || apiRow.body.data)) || []).find((x) => x.id === vid);
    const tbody = await evaluate(`JSON.stringify({ store: (typeof seVisitsStore !== 'undefined' && seVisitsStore) ? seVisitsStore.length : null, statusFilter: document.getElementById('seVisitsFilterStatus')?.value, dateFilter: document.getElementById('seVisitsFilterDate')?.value, html: (document.getElementById('seVisitsTbody')?.innerHTML || '').slice(0, 200) })`);
    console.log(`[diag] api row photo cols: ${JSON.stringify(row && { photo_path: row.photo_path, completion_photo_path: row.completion_photo_path })} tbody=${tbody}`);
  }
  check('visit history shows a Site photo link through the authorised route', link === `/api/hrms/visits/${vid}/photo?kind=completion`, `href=${link}`);
  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests on the End Visit screen', problems.length === 0, `${problems.length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  try { otpStub?.close(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
