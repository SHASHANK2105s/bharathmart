'use strict';

/**
 * D-C (P16, decided by project management; reversible): when an item's LIST price is already below
 * its minimum margin floor, the approver sees a warning in the approval window. It does not block,
 * does not change routing, and the Sales Engineer never sees margin information.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'margin-floor-warning-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) {} return { status: res.status, body: data, text };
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
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded');
  await new Promise((r) => setTimeout(r, 800));
}
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const SE = users.rajesh; const BH = users.bhKA;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-MF-1','MF Buyer','MF Foods','9876599941','mf@foods.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  // Thin item: list 5,00,000, cost 4,80,000 -> 4% margin against a 10% floor. Normal item: 40% margin.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('MF-THIN','MF Thin Packer','Packaging Machinery',500000,480000,10,18,1,?)`).run(Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('MF-OK','MF Normal Packer','Packaging Machinery',500000,300000,10,18,1,?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const make = (code) => json('POST', '/api/quotations', { lead_id: 'ENQ-MF-1', item: code, items: [{ item_name: code, product_code: code, quantity: 1 }], discount_pct: 2, discount_reason: 'Repeat customer' }, SE);
  const thin = await make('MF-THIN');
  const ok = await make('MF-OK');
  check('routing unchanged: both 2% requests go to the Branch Head (pending)', thin.body.approval_status === 'pending' && ok.body.approval_status === 'pending' && thin.body.required_approver_tier === 'branch_head' && ok.body.required_approver_tier === 'branch_head', `${thin.body.required_approver_tier} ${ok.body.required_approver_tier}`);

  const bhThin = await json('GET', `/api/quotations/${thin.body.id}`, null, BH);
  const bhOk = await json('GET', `/api/quotations/${ok.body.id}`, null, BH);
  check('the approver gets margin_floor_warning = true for the thin item and false for the normal one', bhThin.body.margin_floor_warning === true && bhOk.body.margin_floor_warning === false, `${bhThin.body.margin_floor_warning} ${bhOk.body.margin_floor_warning}`);
  const seThin = await json('GET', `/api/quotations/${thin.body.id}`, null, SE);
  const seList = await json('GET', '/api/quotations', null, SE);
  const seRaw = seThin.text + JSON.stringify(seList.body);
  check('the Sales Engineer never receives the warning flag, cost or margin data (detail and list)', seThin.status === 200 && !('margin_floor_warning' in seThin.body) && !/"margin_floor_warning"|"purchase_cost"|"unit_cost"|"margin_pct"|480000/.test(seRaw), '');

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  await openAs(BH);
  const modalText = async (qid) => {
    await evaluate(`openQuoteDiscountDecisionModal('${qid}')`);
    await waitFor(() => evaluate(`/Customer:/.test(document.getElementById('qdd_summary_box')?.innerText || '') && (document.getElementById('qdd_summary_box')?.innerText || '').includes('${qid}')`), 'modal ' + qid);
    return evaluate(`document.getElementById('qdd_summary_box').innerText`);
  };
  const tThin = await modalText(thin.body.id);
  const tOk = await modalText(ok.body.id);
  check('the Branch Head\'s approval window shows the margin warning for the thin item (no figures), and not for the normal one',
    /Margin warning/.test(tThin) && /below its minimum margin floor/.test(tThin) && !/480,000|4,80,000|4\.0%|margin_pct/.test(tThin) && !/Margin warning/.test(tOk), JSON.stringify({ thinWarn: /Margin warning/.test(tThin), floor: /below its minimum margin floor/.test(tThin), figures: /480,000|4,80,000|4.0%|margin_pct/.test(tThin), okWarn: /Margin warning/.test(tOk), ok: tOk.slice(0, 160) }));
  const decide = await json('POST', `/api/quotations/${thin.body.id}/discount-decision`, { action: 'approved', reason: 'Accepted knowingly' }, BH);
  check('the warning does not block: the Branch Head can still approve', decide.status === 200 && decide.body.approval_status === 'approved', `${decide.status}`);
  check('Branch Head: no failed requests or console errors', problems.length === 0, JSON.stringify(problems));

  await openAs(SE);
  const sePage = await evaluate('document.body.innerText');
  check('the Sales Engineer\'s page shows no margin warning and no margin figures', !/Margin warning|minimum margin floor|4,80,000/.test(sePage), '');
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
