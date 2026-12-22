'use strict';

/**
 * D1 "Details missing" screen in a real browser (headless Chrome over CDP). Inside sales opens the
 * list from the enquiries header, fills in the missing product, presses "Save & assign"; the lead is
 * assigned by normal routing and leaves the list. A Sales Engineer does not get the button.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'details-missing-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const intake = require('../services/lead-details-intake');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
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
async function openPage(userId) {
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'writes unblocked', 20000);
}

async function run() {
  const insideSales = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES ('Inside Sales KA','inside.ka.browser@example.invalid','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?)`).run(Date.now()).lastInsertRowid);
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,status,created_at)
    VALUES ('ENQ-DMB-1','Missing Product Co','DMB Foods','9876580001','Karnataka','Bengaluru','Karnataka','Website','new',?)`).run(Date.now());
  intake.holdForDetails('ENQ-DMB-1');
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  for (const uid of [insideSales, users.rajesh]) {
    await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  }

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
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // Sales Engineer: no button.
  await openPage(users.rajesh);
  await new Promise((r) => setTimeout(r, 1700));
  check('Sales Engineer does not see the "Details missing" button', await evaluate(`document.getElementById('btnDetailsMissingQueue')?.style.display === 'none'`));

  // Inside sales: open the list from the button.
  await openPage(insideSales);
  await waitFor(() => evaluate(`document.getElementById('btnDetailsMissingQueue')?.style.display === ''`), 'button visible', 5000).catch(() => {});
  check('inside sales sees the "Details missing" button', await evaluate(`document.getElementById('btnDetailsMissingQueue')?.style.display === ''`));
  const landingProblems = problems.length; // page-load requests are not this screen's
  await evaluate(`document.getElementById('btnDetailsMissingQueue').click()`);
  const rowText = await waitFor(() => evaluate(`(() => { const r = document.querySelector('#detailsMissingBody tr[data-lead="ENQ-DMB-1"]'); return r ? r.innerText : ''; })()`), 'held lead row');
  check('the list shows the held enquiry with what is missing and its deadline', rowText.includes('ENQ-DMB-1') && rowText.includes('product') && /Waiting|Overdue/.test(rowText), rowText.replace(/\s+/g, ' ').slice(0, 160));

  // Fill in the product and press Save & assign.
  await evaluate(`(() => { const el = document.getElementById('dm_product_ENQ-DMB-1'); el.value = 'Packing Machine'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`document.querySelector('#detailsMissingBody tr[data-lead="ENQ-DMB-1"] button').click()`);
  await waitFor(() => db.prepare('SELECT owner_id FROM leads WHERE id = ?').get('ENQ-DMB-1').owner_id, 'lead assigned', 15000);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-DMB-1');
  const kaSe = db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND state = 'Karnataka' AND is_active = 1").all().map((u) => u.id);
  check('Save & assign: product stored, flag cleared, assigned to a Karnataka Sales Engineer', lead.product === 'Packing Machine' && lead.details_missing === 0 && kaSe.includes(lead.owner_id) && lead.status === 'assigned', `product=${lead.product} flag=${lead.details_missing} owner=${lead.owner_id}`);
  await waitFor(() => evaluate(`!document.querySelector('#detailsMissingBody tr[data-lead="ENQ-DMB-1"]')`), 'row leaves the list');
  check('the enquiry leaves the list after it is assigned', true);
  const toastText = await evaluate(`[...document.querySelectorAll('#toastWrap .toast')].map((t) => t.textContent).join(' | ')`);
  check('a confirmation names the assignment', /assigned to/i.test(toastText), toastText);

  console.log(`[browser] page-load problems (not from this screen; reported separately): ${JSON.stringify(problems.slice(0, landingProblems))}`);
  const screenProblems = problems.slice(landingProblems);
  check('the Details missing screen itself causes no console errors/warnings or failed requests', screenProblems.length === 0, JSON.stringify(screenProblems));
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
