'use strict';
/**
 * Lead scoring (7 Nov 2026, services/lead-scoring.js, Setup > Lead scoring, Quick Call badge).
 *   S1 out of the box: off, no rules, no thresholds; an enquiry has no label
 *   S2 only the Super Admin can read or change the rules
 *   S3 bad rules refused: unknown field, 0 / 101 points, no value, Hot not above Warm, switching on with no rules
 *   S4 scoring adds the points of every matching rule; Hot / Warm / Cold by the owner's thresholds; reasons listed
 *   S5 a salesperson of another state cannot read an enquiry's score; the change is audited
 *   S6 in the browser: the Super Admin adds a rule in Setup and saves; the Quick Call panel shows the label
 *   S7 no console errors
 * Isolated database. The rules used here are test values, not Technopac's.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-scoring', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let server; let ws; let chrome; let nextId = 0;
const pending = new Map(); const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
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
async function openBrowser(userId) {
  if (!chrome) {
    const port = await tb.findFreePort();
    chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
    let tabs;
    await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 20000);
    ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ')}`);
      else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
      else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && /lead-scoring|\/score/.test(m.params.response.url)) problems.push(`${m.params.response.status} ${m.params.response.url}`);
    };
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  }
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 25000);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const admin = users.admin;
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-LS-1','Score Buyer','Score Foods','9876533331','buyer@score.test','Karnataka','Mysuru','Karnataka','IndiaMART','Pouch Packing Machine','quoted',?,?)`).run(se, Date.now());
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, sent_via, created_by, created_at, updated_at) VALUES ('Q-LS-1','ENQ-LS-1','Machine','1500000',1770000,'sent','Email',?,?,?)`).run(se, Date.now(), Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

  const cfg0 = await call('GET', '/settings/lead-scoring', null, admin);
  const sc0 = await call('GET', '/leads/ENQ-LS-1/score', null, se);
  check('S1 out of the box: off, no rules, no thresholds; no label', cfg0.status === 200 && cfg0.body.enabled === false && cfg0.body.rules.length === 0 && cfg0.body.hot_at === null && cfg0.body.warm_at === null && sc0.status === 200 && sc0.body.band === null,
    `${JSON.stringify(cfg0.body).slice(0, 120)} ${JSON.stringify(sc0.body)}`);

  const seRead = await call('GET', '/settings/lead-scoring', null, se);
  const seWrite = await call('PUT', '/settings/lead-scoring', { enabled: false, rules: [] }, se);
  check('S2 only the Super Admin can read or change the rules', seRead.status === 403 && seWrite.status === 403, `${seRead.status} ${seWrite.status}`);

  const bads = await Promise.all([
    call('PUT', '/settings/lead-scoring', { rules: [{ field: 'salary', op: 'is', value: 'x', points: 5 }] }, admin),
    call('PUT', '/settings/lead-scoring', { rules: [{ field: 'source', op: 'is', value: 'IndiaMART', points: 0 }] }, admin),
    call('PUT', '/settings/lead-scoring', { rules: [{ field: 'source', op: 'is', value: 'IndiaMART', points: 101 }] }, admin),
    call('PUT', '/settings/lead-scoring', { rules: [{ field: 'source', op: 'is', value: '', points: 5 }] }, admin),
    call('PUT', '/settings/lead-scoring', { rules: [{ field: 'source', op: 'is', value: 'x', points: 5 }], hot_at: 10, warm_at: 20 }, admin),
    call('PUT', '/settings/lead-scoring', { enabled: true, rules: [], hot_at: 30, warm_at: 10 }, admin),
  ]);
  check('S3 bad rules refused with plain messages', bads.every((r) => r.status === 400 && r.body.error), bads.map((r) => `${r.status}:${(r.body.error || '').slice(0, 40)}`).join(' | '));

  const rules = [
    { field: 'source', op: 'is', value: 'indiamart', points: 10 },
    { field: 'product', op: 'contains', value: 'pouch', points: 15 },
    { field: 'quotation_value', op: 'at_least', value: 1000000, points: 20 },
    { field: 'has_email', op: 'is', value: true, points: 5 },
    { field: 'city', op: 'is', value: 'Chennai', points: 30 },
  ];
  const put = await call('PUT', '/settings/lead-scoring', { enabled: true, rules, hot_at: 40, warm_at: 20 }, admin);
  const sc = await call('GET', '/leads/ENQ-LS-1/score', null, se);
  check('S4 points of every matching rule; Hot from 40; reasons listed', put.status === 200 && sc.body.enabled === true && sc.body.score === 50 && sc.body.band === 'hot' && sc.body.reasons.length === 4 && !sc.body.reasons.some((r) => /Chennai/.test(r)),
    `${put.status} ${JSON.stringify(sc.body)}`);

  const other = await call('GET', '/leads/ENQ-LS-1/score', null, users.priya);
  const audited = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_scoring_updated'").get().n;
  check('S5 another state\'s salesperson cannot read the score; the change is audited', other.status === 403 && audited >= 1, `${other.status} audit=${audited}`);

  // ---- Browser: the Super Admin adds a rule in Setup; the salesperson sees the label.
  await call('PUT', '/settings/lead-scoring', { enabled: false, rules: [], hot_at: null, warm_at: null }, admin);
  await openBrowser(admin);
  await evaluate(`(() => { if (typeof switchSetupPanel === 'function') switchSetupPanel('setup-panel-leadscore'); else window.loadLeadScoringSettings(); return true; })()`);
  await waitFor(() => evaluate(`!!document.getElementById('lscAdd')`), 'lead scoring page', 15000);
  await evaluate(`document.getElementById('lscAdd').click()`);
  await waitFor(() => evaluate(`!!document.querySelector('#lscRules tr[data-i="0"] [data-k="value"]')`), 'rule row');
  await evaluate(`(() => { const tr = document.querySelector('#lscRules tr[data-i="0"]'); tr.querySelector('[data-k="value"]').value = 'IndiaMART'; tr.querySelector('[data-k="points"]').value = '25';
    document.getElementById('lscHot').value = '20'; document.getElementById('lscWarm').value = '10'; document.getElementById('lscEnabled').checked = true; document.getElementById('lscSave').click(); return true; })()`);
  // 11 Dec 2026 (SE final completion §15): since the Control Centre (10 Dec), every Super Admin change asks for an audit
  // reason before it is sent. The test now answers that dialog like the administrator would; the assertion is unchanged.
  const askedReason = await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 5000).catch(() => false);
  if (askedReason) await evaluate(`(() => { document.getElementById('sacReasonText').value = 'Lead scoring rule for IndiaMART enquiries'; document.getElementById('sacReasonForm').requestSubmit(); return true; })()`);
  const savedMsg = await waitFor(() => evaluate(`/Saved/.test((document.getElementById('lscMsg') || {}).textContent || '') ? document.getElementById('lscMsg').textContent : ''`), 'saved', 10000).catch(() => '');
  const stored = JSON.parse((db.prepare("SELECT value FROM app_settings WHERE key = 'lead_scoring'").get() || { value: '{}' }).value);
  await openBrowser(se);
  await evaluate(`window.openQuickCall('ENQ-LS-1')`);
  const badge = await waitFor(() => evaluate(`(document.querySelector('#qqTitle .qq-score') || {}).textContent || ''`), 'score badge', 15000).catch(() => '');
  check('S6 the Super Admin saves a rule in Setup; the Quick Call panel shows the label', savedMsg && stored.enabled === true && stored.rules.length === 1 && stored.rules[0].points === 25 && /Hot · 25/.test(badge), `msg="${savedMsg}" badge="${badge}" ${JSON.stringify(stored)}`);
  check('S7 no console errors', problems.length === 0, JSON.stringify(problems));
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
