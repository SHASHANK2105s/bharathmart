'use strict';

/**
 * Item 2 UI: Setup > Discounts > "Pending Approval Reminders & Overdue Escalation" card in a real
 * browser (headless Chrome over CDP; same harness as permission-matrix-editor-browser.test.js).
 * The hour values typed here are TEST INPUTS, not Technopac policy.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'approval-sla-settings-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { getApprovalSlaConfig } = require('../services/approval-sla');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];

function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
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
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function openDiscountsPanel() {
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await evaluate(`document.getElementById('navAdmin').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-admin'`), 'admin view');
  await evaluate(`switchSetupPanel('setup-panel-discounts')`);
  await waitFor(() => evaluate(`(document.getElementById('apSlaStatus')?.textContent || '').trim().length > 0`), 'approval SLA card status');
}
async function save(reminder, escalation) {
  await evaluate(`(() => {
    document.getElementById('toastWrap').innerHTML = '';
    document.getElementById('apSlaReminderHours').value = ${JSON.stringify(reminder)};
    document.getElementById('apSlaEscalationHours').value = ${JSON.stringify(escalation)};
    document.querySelector('#approvalSlaCard button').click();
  })()`);
  return waitFor(() => evaluate(`(document.getElementById('toastWrap').textContent || '').trim()`), 'save toast');
}

async function run() {
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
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
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(users.admin), httpOnly: true, sameSite: 'Lax' });

  await openDiscountsPanel();
  const initial = await evaluate(`({ status: document.getElementById('apSlaStatus').textContent.trim(), r: document.getElementById('apSlaReminderHours').value, e: document.getElementById('apSlaEscalationHours').value })`);
  check('card shows the unset state ("Off") with empty fields', initial.status.startsWith('Off') && initial.r === '' && initial.e === '', JSON.stringify(initial));

  const toast1 = await save('24', '48');
  const saved = getApprovalSlaConfig();
  check('Super Admin saves 24h / 48h (test values): toast, stored values, status line', toast1.includes('saved') && saved.reminder_hours === 24 && saved.escalation_hours === 48
    && (await evaluate(`document.getElementById('apSlaStatus').textContent`)).includes('reminder after 24h'), `toast="${toast1}" saved=${JSON.stringify(saved)}`);

  await openDiscountsPanel();
  const reloaded = await evaluate(`({ r: document.getElementById('apSlaReminderHours').value, e: document.getElementById('apSlaEscalationHours').value })`);
  check('after reload the card shows the saved values', reloaded.r === '24' && reloaded.e === '48', JSON.stringify(reloaded));

  const errorsBefore = problems.length;
  const toast2 = await save('48', '24');
  const afterBad = getApprovalSlaConfig();
  check('invalid pair (escalate before remind) shows the error and saves nothing', toast2.includes('greater than') && afterBad.reminder_hours === 24 && afterBad.escalation_hours === 48, `toast="${toast2}"`);
  // The rejected save is an expected 400; drop only that entry from the problem list.
  const idx400 = problems.findIndex((p, i) => i >= errorsBefore && p.startsWith('400 /api/settings/approval-sla'));
  check('the invalid save was refused by the server with 400', idx400 >= 0, '');
  if (idx400 >= 0) problems.splice(idx400, 1);

  const toast3 = await save('', '');
  check('clearing both fields turns it off', toast3.includes('saved') && getApprovalSlaConfig().reminder_hours === null && getApprovalSlaConfig().escalation_hours === null
    && (await evaluate(`document.getElementById('apSlaStatus').textContent`)).startsWith('Off'), `toast="${toast3}"`);

  console.log(`[browser] unexpected console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests on the Discounts screen (expected 400 aside)', problems.length === 0, `${problems.length}`);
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
