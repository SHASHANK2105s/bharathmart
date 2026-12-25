'use strict';

/**
 * Setup > Sales rules: the "Call outcomes" and "Quotation follow-up" editors (19 Nov 2026) in a real browser (headless
 * Chrome over CDP, isolated DB / server; harness as approval-sla-settings-browser.test.js). The Super Admin renames an
 * outcome, switches one off and changes the follow-up days; then a Sales Engineer's Log call card shows the new name and
 * no longer offers the switched-off outcome. The values typed here are test inputs, not Technopac policy.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-rules-editors-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { } await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' });
};
const setting = (key) => { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : null; };
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function openSalesRules() {
  await evaluate(`document.getElementById('navAdmin').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-admin'`), 'admin view');
  await evaluate(`switchSetupPanel('setup-panel-salesrules')`);
  await waitFor(() => evaluate(`document.querySelectorAll('#callOutcomesBody [data-outcome-label]').length === 21 && document.getElementById('qfCallbackDays').value !== ''`), 'both editors loaded');
}

async function run() {
  const SE = users.rajesh; const SA = users.admin; const now = Date.now();
  db.prepare("INSERT INTO leads (id, name, company, phone, email, city, state, branch, source, product, status, owner_id, created_at) VALUES ('ENQ-SR1','Rules Buyer','Fictional Foods','9000077777','rules@example.test','Mysuru','Karnataka','Karnataka','Website','Filling Machine','contacted',?,?)").run(SE, now - 86400000);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 30000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */ && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)

  // ---- Super Admin ----
  await openAs(SA);
  await openSalesRules();
  const ed = await evaluate(`({ rows: [...document.querySelectorAll('#callOutcomesBody tr')].map((tr) => tr.querySelector('input[type=text]').value),
    qf: ['qfCallbackDays','qfCallbackTime','qfPreExpiry','qfExpired','qfEscalate'].map((id) => document.getElementById(id).value) })`);
  check('Super Admin sees the 10 call outcomes with their standard names and the follow-up rules with the standard values',
    ed.rows[0] === 'Wants quotation' && ed.rows[16] === 'Invalid / wrong number' && ed.qf.join('|') === '1|11:00|7, 3, 1|1, 3, 7|7', JSON.stringify(ed));

  await evaluate(`(() => { document.getElementById('toastWrap').innerHTML = '';
    const q = document.querySelector('#callOutcomesBody [data-outcome-label="0"]'); q.value = 'Send quotation'; q.dispatchEvent(new Event('input'));
    const c = document.querySelector('#callOutcomesBody [data-outcome-active="5"]'); c.checked = false; c.dispatchEvent(new Event('change'));
    document.getElementById('saveCallOutcomesBtn').click(); })()`);
  await waitFor(() => evaluate(`/Saved/.test(document.getElementById('callOutcomesStatus').textContent)`), 'outcomes saved');
  const co = setting('call_outcomes') || [];
  check('renaming "Wants a quotation" and switching off "Price too high" is saved', co.find((o) => o.key === 'quote')?.label === 'Send quotation' && co.find((o) => o.key === 'cost_high')?.active === false, JSON.stringify(co.slice(0, 4)));

  await evaluate(`(() => { const set = (id, v) => { document.getElementById(id).value = v; };
    set('qfCallbackDays', '2'); set('qfCallbackTime', '15:30'); set('qfPreExpiry', '10, 2'); set('qfExpired', '2 5'); set('qfEscalate', '4');
    document.getElementById('saveQuotationFollowupBtn').click(); })()`);
  await waitFor(() => evaluate(`/Saved/.test(document.getElementById('qfStatus').textContent)`), 'follow-up saved');
  const qf = setting('quotation_followup_rules');
  check('changing the quotation follow-up rules is saved (days typed with commas or spaces)', qf && qf.callback_after_days === 2 && qf.callback_time === '15:30' && qf.pre_expiry_days.join() === '10,2' && qf.expired_days.join() === '2,5' && qf.no_reply_escalation_days === 4, JSON.stringify(qf));

  const before = problems.length;
  await evaluate(`(() => { document.getElementById('qfEscalate').value = '0'; document.getElementById('saveQuotationFollowupBtn').click(); })()`);
  await waitFor(() => evaluate(`/Not saved/.test(document.getElementById('qfStatus').textContent)`), 'refusal shown');
  check('a wrong value shows the reason and changes nothing', setting('quotation_followup_rules').no_reply_escalation_days === 4, await evaluate(`document.getElementById('qfStatus').textContent`));
  const i400 = problems.findIndex((p, i) => i >= before && p.startsWith('400 /api/settings/quotation-followup'));
  if (i400 >= 0) problems.splice(i400, 1);

  await openAs(SA); await openSalesRules();
  const re = await evaluate(`({ q: document.querySelector('#callOutcomesBody [data-outcome-label="0"]').value, c: document.querySelector('#callOutcomesBody [data-outcome-active="5"]').checked, d: document.getElementById('qfCallbackDays').value })`);
  check('after reload the editors show the saved values', re.q === 'Send quotation' && re.c === false && re.d === '2', JSON.stringify(re));
  check('no console errors or failed requests on the Super Admin screen (expected 400 aside)', problems.length === 0, JSON.stringify(problems));

  // ---- Sales Engineer: the Log call card follows the Super Admin's list ----
  await openAs(SE);
  await evaluate(`(() => { const b = [...document.querySelectorAll('.nav-item[data-view="enquiries"]')].find((x) => x.offsetParent) || document.querySelector('.nav-item[data-view="enquiries"]'); b.click(); return true; })()`);
  await evaluate(`(() => { const c = document.getElementById('showScheduled'); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } return true; })()`);
  await waitFor(() => evaluate(`!![...document.querySelectorAll('[data-quick-lead="ENQ-SR1"]')].find((b) => b.offsetParent)`), 'Update button', 15000);
  await evaluate(`[...document.querySelectorAll('[data-quick-lead="ENQ-SR1"]')].find((b) => b.offsetParent).click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus')`), 'Log call card', 15000);
  const opts = await evaluate(`(() => { const s = document.getElementById('qqCallStatus'); s.value = 'connected'; s.dispatchEvent(new Event('change'));
    return { list: [...document.querySelectorAll('#qqDisp option')].filter((o) => o.value).map((o) => o.textContent.trim()), chips: [...document.querySelectorAll('[data-chip-disp]')].map((b) => b.dataset.chipDisp) }; })()`);
  // 12 Dec 2026 (SE workflow brief §3): connected outcomes start with "Interested" and include "Wrong number" (11 shown with one switched off).
  check('the Log call card shows "Send quotation" and no longer offers "Price too high"', opts.list.includes('Send quotation') && !opts.list.includes('Wants quotation') && !opts.list.includes('Price too high') && opts.list.length === 11 && !opts.chips.includes('cost_high'), JSON.stringify(opts));
  const nc = await evaluate(`(() => { const s = document.getElementById('qqCallStatus'); s.value = 'not_connected'; s.dispatchEvent(new Event('change'));
    return [...document.querySelectorAll('#qqDisp option')].filter((o) => o.value).map((o) => o.textContent.trim()); })()`);
  check('the "Not connected" outcomes are unchanged', nc.join('|') === 'No answer|Busy / call cut|Switched off|Not reachable|Plan a follow-up|Invalid / wrong number' /* 12 Dec 2026 owner brief §3 */, nc.join('|'));
  check('no console errors or failed requests for the Sales Engineer', problems.length === 0, JSON.stringify(problems));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { }
  try { chrome?.kill(); } catch (_) { }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
