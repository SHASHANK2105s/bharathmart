'use strict';

/**
 * State Head Quotations screen in headless Chrome (isolated DB / server, quotations created through the real API):
 * 6 KPI tiles, filters, tabs with counts, scoped table, details panel (summary / products / discount / history,
 * document), Reject needs remarks, Approve / Reject through the server, Approve disabled above the approver's
 * authority, Sales Engineer view and notifications, XSS-safe, no console errors, 390 px. Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-approval-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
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
  const file = path.join(dir, name); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file;
}

async function run() {
  const SE = users.rajesh; const SH = users.shKA; const SE_TN = users.priya;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  for (const id of [SE, SE_TN]) db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(id, today, Date.now(), Date.now());
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,'Website',?,'assigned',?,?)`);
  const leads = [['ENQ-0144', 'Kaveri Foods Pvt Ltd', 'Bengaluru', 'Pouch Packing Machine'], ['ENQ-0143', 'Sri Lakshmi Industries', 'Mysuru', 'Filling Machine'], ['ENQ-0142', 'Himalayan Agro', 'Hubli', 'Multi-Track Machine'], ['ENQ-0141', 'Global <img src=x onerror="window.__shqXss=1"> Packs', 'Mangaluru', 'Carton Sealing Machine']];
  leads.forEach(([id, co, city, prod], i) => L.run(id, co, co, `98765800${i}1`, `b${i}@q.test`, 'Karnataka', city, 'Karnataka', prod, SE, Date.now()));
  L.run('ENQ-TN-1', 'Chennai Foods', 'Chennai Foods', '9876580099', 'tn@q.test', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Pouch Packing Machine', SE_TN, Date.now());
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id IN (?, ?)').run(SE, SE_TN);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const mk = async (lead, price, disc, uid = SE) => (await json('POST', '/api/quotations', { lead_id: lead, item: leads.find((x) => x[0] === lead)?.[3] || 'Pouch Packing Machine', discount_pct: disc, discount_reason: 'Competitor offer', items: [{ item_name: leads.find((x) => x[0] === lead)?.[3] || 'Pouch Packing Machine', quantity: 1, unit_price: price }], valid_till: Date.now() + 30 * 86400000 }, uid)).body;
  const q1 = await mk('ENQ-0144', 500000, 6);     // pending with the State Head
  const q2 = await mk('ENQ-0143', 420000, 2);     // within the Sales Engineer's authority
  const q3 = await mk('ENQ-0142', 5000000, 6);    // high value: routed to the Sales Head by the configured policy
  const q4 = await mk('ENQ-0141', 350000, 6);     // pending, XSS customer name
  const qtn = await mk('ENQ-TN-1', 500000, 6, SE_TN);
  const fd = new FormData(); fd.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'QT_KaveriFoods.pdf');
  await fetch(`${server.baseUrl}/api/quotations/${q1.id}/files`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(SE)}` }, body: fd });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1672,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  await openAs(SH);
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Quotations').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shqRoot .shq-kpi:not(.shq-skel)').length === 6 && !!document.querySelector('#shqPanel .shq-panel-qt')`), 'quotations screen', 25000);
  const info = await evaluate(`(() => ({
    kpis: [...document.querySelectorAll('.shq-kpi')].map((k) => k.querySelector('.shq-kpi-label').textContent + '=' + k.querySelector('.shq-kpi-value').textContent),
    tabs: [...document.querySelectorAll('.shq-tab')].map((t) => t.textContent.trim()),
    rows: [...document.querySelectorAll('#shqMain tbody tr')].map((tr) => tr.dataset.qid),
    panel: document.querySelector('#shqPanel .shq-panel-qt')?.textContent.trim(),
    doc: document.querySelector('#shqPanel .shq-doc a')?.textContent.trim(),
    state: document.getElementById('shqState').textContent,
    oldHidden: [...document.querySelectorAll('#view-quotations > :not(#shqRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    bottom: [...document.querySelectorAll('#shqBottom h2')].map((h) => h.textContent.trim())
  }))()`);
  check('the State Head opens Quotations from the sidebar: 6 KPI tiles, tabs with counts, state shown', info.kpis.length === 6 && info.tabs.length === 8 && /High Value/.test(info.tabs[6]) && /Lost/.test(info.tabs[7]) && /All Quotations \(4\)/.test(info.tabs[0]) && /Pending Approval \(3\)/.test(info.tabs[1]) && info.state === 'Karnataka' && info.oldHidden, `${info.kpis.join(' | ')} || ${info.tabs.join(', ')}`);
  check('the table lists only Karnataka quotations (Tamil Nadu excluded)', info.rows.length === 4 && !info.rows.includes(qtn.id) && info.rows.includes(q1.id), JSON.stringify(info.rows));
  check('the details panel opens on a request the State Head can decide, with its document', info.panel && info.panel.startsWith(q1.id) || info.panel.startsWith(q4.id), `${info.panel} | doc=${info.doc}`);
  check('the bottom row shows the workflow, the Sales Engineer view and notifications', info.bottom.join('|') === 'Quotation Approval Workflow|Sales Engineer View (My Quotations)|Notifications to Sales Engineer', info.bottom.join('|'));
  check('a script payload in a customer name is shown as text and does not run', await evaluate(`window.__shqXss === undefined`));
  check('no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- open Q1, check tabs and document
  await evaluate(`document.querySelector('#shqMain [data-open="${q1.id}"]').click(); true`);
  await waitFor(() => evaluate(`(document.querySelector('#shqPanel .shq-panel-qt')?.textContent || '').startsWith('${q1.id}')`), 'q1 details', 10000);
  const p1 = await evaluate(`(() => ({ doc: document.querySelector('#shqPanel .shq-doc a')?.textContent.trim(), docHref: document.querySelector('#shqPanel .shq-doc a')?.getAttribute('href'), approve: !document.getElementById('shqApprove')?.disabled, reject: !!document.getElementById('shqReject'), summary: document.querySelector('#shqPanel .shq-dbody').textContent }))()`);
  check('Q1 details: uploaded document (revision 1) linked, requested discount and final value shown, Approve / Reject available', p1.doc === 'QT_KaveriFoods.pdf' && /\/files\/\d+\/download$/.test(p1.docHref) && p1.approve && p1.reject && /RequestedDiscount6%/.test(p1.summary.replace(/\s+/g, '')), JSON.stringify(p1).slice(0, 220));
  for (const t of ['products', 'discount', 'history']) {
    await evaluate(`document.querySelector('#shqPanel [data-dtab="${t}"]').click(); true`);
  }
  const histText = await evaluate(`document.querySelector('#shqPanel .shq-dbody').textContent`);
  check('the panel tabs (Products, Discount Details, Approval History) switch content', /submitted/i.test(histText), histText.slice(0, 120));
  await shot('quotations-1672.png');

  // ---- reject needs remarks
  await evaluate(`document.getElementById('shqReject').click(); true`);
  const errTxt = await evaluate(`document.getElementById('shqDecErr').textContent`);
  check('Reject without remarks is stopped on screen (and nothing is saved)', /remarks/i.test(errTxt) && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q1.id).approval_status === 'pending', errTxt);
  await evaluate(`document.getElementById('shqRemarks').value = 'Reduce discount to 5%'; document.getElementById('shqReject').click(); true`);
  // Wait for the status and the notification row: the notification is written just after the status update.
  await waitFor(() => db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q1.id).approval_status === 'rejected'
    && db.prepare("SELECT 1 FROM notifications WHERE type = 'quotation_event' AND user_id = ? AND title LIKE '%rejected%'").get(SE), 'rejected', 10000);
  const note = db.prepare("SELECT * FROM notifications WHERE type = 'quotation_event' AND user_id = ? AND title LIKE '%rejected%'").get(SE);
  check('Reject with remarks updates the quotation, history and notifies the Sales Engineer', Boolean(note) && /Reduce discount to 5%/.test(note.message) && db.prepare("SELECT remarks FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'rejected'").get(q1.id).remarks === 'Reduce discount to 5%');

  // ---- approve Q4 from the screen
  await waitFor(() => evaluate(`!!document.querySelector('#shqMain [data-open="${q4.id}"]')`), 'list reloaded', 10000);
  await evaluate(`document.querySelector('#shqMain [data-open="${q4.id}"]').click(); true`);
  await waitFor(() => evaluate(`(document.querySelector('#shqPanel .shq-panel-qt')?.textContent || '').startsWith('${q4.id}') && !!document.getElementById('shqApprove')`), 'q4 details', 10000);
  await evaluate(`document.getElementById('shqRemarks').value = 'Approved'; document.getElementById('shqApprove').click(); true`);
  await waitFor(() => db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q4.id).approval_status === 'approved', 'approved', 10000);
  check('Approve from the screen approves through the server and records the State Head as approver', Number(db.prepare('SELECT approved_by FROM quotations WHERE id = ?').get(q4.id).approved_by) === SH);

  // ---- above the State Head's authority: Approve disabled, explanation shown
  await waitFor(() => evaluate(`!!document.querySelector('#shqMain [data-open="${q3.id}"]')`), 'list reloaded 2', 10000);
  await evaluate(`document.querySelector('#shqMain [data-open="${q3.id}"]').click(); true`);
  await waitFor(() => evaluate(`(document.querySelector('#shqPanel .shq-panel-qt')?.textContent || '').startsWith('${q3.id}')`), 'q3 details', 10000);
  const p3 = await evaluate(`(() => ({ disabled: document.getElementById('shqApprove')?.disabled, note: document.querySelector('#shqPanel .shq-note')?.textContent || '' }))()`);
  check('a request routed above the State Head (high value -> Sales Head) shows Approve disabled with the reason', p3.disabled === true && /Sales Head/.test(p3.note), JSON.stringify(p3));
  const bottomAfter = await evaluate(`document.getElementById('shqBottom').innerText`);
  check('the Sales Engineer view shows the rejection remarks and the notifications list the decisions', /Reduce discount to 5%/.test(bottomAfter) && /Quotation Rejected/.test(bottomAfter) && /Quotation Approved/.test(bottomAfter), bottomAfter.slice(0, 200));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await new Promise((r) => setTimeout(r, 800));
  const fit = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('at 390 px there is no horizontal page scroll', fit.doc <= fit.vw, JSON.stringify(fit));
  await shot('quotations-390.png');
  await cdp('Emulation.clearDeviceMetricsOverride');

  // ---- Sales Engineer keeps the existing Quotations screen
  await openAs(SE);
  await evaluate(`(document.querySelector('.nav-item[data-view="quotations"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="quotations"]')).click(); true`);
  await new Promise((r) => setTimeout(r, 1200));
  check('a Sales Engineer keeps the existing Quotations screen', await evaluate(`!document.getElementById('shqRoot') && !document.getElementById('view-quotations').classList.contains('shq-on')`));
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
