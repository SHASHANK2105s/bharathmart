'use strict';

/**
 * Approver screen for the Sales Engineer discount flow, in headless Chrome over CDP.
 * For Branch Head, State Head, Sales Head and Sales Director: the landing page is checked (failed
 * requests reported), then on the Quotations screen each approver handles four pending requests at
 * its own seeded band: Approve, Approve lower, Reject, Request clarification. Asserted: the screen
 * works and the approval steps cause no failed quotation/approval request and no console error.
 * Other refused background requests are reported (SP-22c), not asserted.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'approver-screen-browser', isolate: true });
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
async function api(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const quote = (id) => db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);

async function openPage(userId) {
  await cdp('Page.navigate', { url: 'about:blank' });
  await waitFor(() => evaluate(`location.href === 'about:blank' && document.readyState === 'complete'`), 'blank');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked() && initialLoadComplete === true'), 'loaded + unblocked', 20000);
  await new Promise((r) => setTimeout(r, 2500));
}
async function gotoQuotations() {
  const clicked = await evaluate(`(() => { const b = document.querySelector('.nav-item[data-view="quotations"]') || document.querySelector('.slds-tab[data-view="quotations"]') || document.querySelector('[data-view="quotations"]'); if (!b) return false; b.click(); return true; })()`);
  if (!clicked) return false;
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-quotations'`), 'quotations view');
  return true;
}
const rowHas = (qid, text) => `[...document.querySelectorAll('#quotesBody tr')].find((tr) => tr.textContent.includes('${qid}'))?.querySelector('button[onclick*="${text}"]')`;

async function decide(qid, action, { pct, note }) {
  await evaluate(`openQuoteDiscountDecisionModal('${qid}')`);
  await waitFor(() => evaluate(`document.getElementById('qdd_quote_id')?.value === '${qid}'`), `decision modal ${qid}`);
  await evaluate(`(() => { const a = document.getElementById('qdd_action'); a.value = '${action}'; a.dispatchEvent(new Event('change', { bubbles: true }));
    ${pct !== undefined ? `document.getElementById('qdd_approved_pct').value = '${pct}';` : ''}
    document.getElementById('qdd_comments').value = ${JSON.stringify(note)}; return true; })()`);
  await evaluate(`submitQuoteDiscountDecision()`);
}

async function run() {
  const se = users.rajesh;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-APR-1','Approver Customer','APR Foods','9876599201','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  const salesHead = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES ('Test Sales Head','sales.head.apr@example.invalid','x','staff','sales_head','all_india',NULL,NULL,1,0,?)`).run(Date.now()).lastInsertRowid);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const approvers = [
    { label: 'branch_head', id: users.bhKA, pct: 4, tier: 'branch_head', lower: 2 },
    { label: 'state_head', id: users.shKA, pct: 6, tier: 'state_head', lower: 5 },
    { label: 'sales_head', id: salesHead, pct: 9, tier: 'sales_head', lower: 8 },
    { label: 'sales_director', id: users.salesDirector, pct: 9, tier: 'sales_head', lower: 8 },
  ];
  for (const a of [se, ...approvers.map((x) => x.id)]) {
    await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(a)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  }

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  for (const a of approvers) {
    // Four pending requests from the Sales Engineer at this approver's band.
    const ids = [];
    for (const kind of ['approve', 'lower', 'reject', 'clarify']) {
      const r = await api('POST', '/api/quotations', { lead_id: 'ENQ-APR-1', item: `APR ${a.label} ${kind}`, discount_pct: a.pct, discount_reason: `${kind} test`, items: [{ item_name: `APR ${a.label} ${kind}`, quantity: 1, unit_price: 500000 }] }, se);
      ids.push(r.body && r.body.id);
    }
    const tiersOk = ids.every((id) => id && quote(id).approval_status === 'pending' && quote(id).required_approver_tier === a.tier);
    check(`${a.label}: four ${a.pct}% requests are pending with ${a.tier} (seeded bands, unchanged)`, tiersOk, JSON.stringify(ids.map((id) => id && [quote(id).approval_status, quote(id).required_approver_tier])));

    await openPage(a.id);
    console.log(`[landing] ${a.label}: ${problems.length} problem(s) ${JSON.stringify(problems)}`);
    check(`${a.label}: landing page has 0 failed requests and 0 console errors/warnings`, problems.length === 0, JSON.stringify(problems));
    problems = [];
    const nav = await gotoQuotations();
    check(`${a.label}: Quotations screen opens`, nav, '');
    if (!nav) continue;
    const listed = await waitFor(() => evaluate(`${JSON.stringify(ids)}.every((id) => [...document.querySelectorAll('#quotesBody tr')].some((tr) => tr.textContent.includes(id)))`), 'pending rows', 15000).catch(() => false);
    const buttons = await evaluate(`${JSON.stringify(ids)}.every((id) => !!(${rowHas('${id}', 'approveQuote').replace(/'\$\{id\}'/g, 'id')}) && !!(${rowHas('${id}', 'openQuoteDiscountDecisionModal').replace(/'\$\{id\}'/g, 'id')}))`).catch(() => false);
    check(`${a.label}: the pending requests are listed with Approve and Discount Review actions`, listed && buttons, `listed=${listed} buttons=${buttons}`);

    // Approve (row button)
    await evaluate(`${rowHas(ids[0], 'approveQuote')}.click()`);
    await waitFor(() => quote(ids[0]).approval_status === 'approved', 'approved', 15000).catch(() => {});
    // Approve lower, reject, clarify (Discount Review modal)
    await decide(ids[1], 'approve_lower', { pct: a.lower, note: `Approved at ${a.lower}%` });
    await waitFor(() => quote(ids[1]).approval_status === 'approved', 'approved lower', 15000).catch(() => {});
    await decide(ids[2], 'rejected', { note: 'Discount not justified' });
    await waitFor(() => quote(ids[2]).approval_status === 'rejected', 'rejected', 15000).catch(() => {});
    await decide(ids[3], 'clarification_requested', { note: 'Share the competitor quote' });
    await waitFor(() => quote(ids[3]).approval_status === 'clarification_requested', 'clarify', 15000).catch(() => {});
    const q = ids.map(quote);
    check(`${a.label}: Approve -> approved at ${a.pct}%`, q[0].approval_status === 'approved' && q[0].approved_by === a.id && q[0].discount_pct === a.pct, `${q[0].approval_status} by=${q[0].approved_by}`);
    check(`${a.label}: Approve lower -> approved at ${a.lower}% as version 2`, q[1].approval_status === 'approved' && q[1].discount_pct === a.lower && Number(q[1].version_number) === 2, `${q[1].approval_status} disc=${q[1].discount_pct} v=${q[1].version_number}`);
    check(`${a.label}: Reject -> rejected with the reason`, q[2].approval_status === 'rejected' && q[2].approval_reason === 'Discount not justified', `${q[2].approval_status} reason=${q[2].approval_reason}`);
    check(`${a.label}: Request clarification -> clarification_requested with the note`, q[3].approval_status === 'clarification_requested' && q[3].approval_reason === 'Share the competitor quote', `${q[3].approval_status}`);
    console.log(`[approval-screen] ${a.label}: ${problems.length} problem(s) ${JSON.stringify(problems)}`);
    // Blocking = a failed quotation/approval request or a console error. Other refused background
    // requests (SP-22c: state-panel/report widgets for tiers those routes do not admit) are reported.
    const blocking = problems.filter((x) => /\/api\/quotations|uncaught|^error/.test(x));
    check(`${a.label}: the approval steps cause no failed quotation/approval request and no console error`, blocking.length === 0, JSON.stringify(blocking));
    // P13 (SP-22c): every approver, Sales Head and Sales Director included, now has NO refused request
    // or console warning at all after the decisions (refreshes re-render the dashboard).
    check(`${a.label}: 0 failed requests and 0 console errors/warnings after the approval decisions`, problems.length === 0, JSON.stringify(problems));
  }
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
