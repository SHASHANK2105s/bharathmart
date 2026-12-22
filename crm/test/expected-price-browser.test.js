'use strict';

/**
 * D4 B2 in a real browser (headless Chrome over CDP): the Sales Engineer types the customer's
 * expected price below list with a reason, sees the computed discount %, saves, and the quote is
 * routed for approval to the Super Admin (owner, 3 Nov 2026; before, by the existing bands). No margin or cost reaches the Sales Engineer's page.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'expected-price-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const bodies = [];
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
const typeInto = (id, value) => evaluate(`(() => { const el = document.getElementById('${id}'); el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const latestQuote = () => db.prepare("SELECT * FROM quotations WHERE lead_id = 'ENQ-EPB-1' ORDER BY rowid DESC LIMIT 1").get();

async function run() {
  const se = users.rajesh;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-EPB-1','Browser Expected Customer','EPB Foods','9876599101','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // A catalogue item with a confidential cost exists, so a margin leak would be detectable.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('EPB-1','EPB Pouch Packer','Packaging Machinery',500000,312345,10,18,1,?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the 'database is locked' start race
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const apiResponses = new Map();
  ws.onmessage = async (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived') {
      if (m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
      if (/\/api\/quotations/.test(m.params.response.url)) apiResponses.set(m.params.requestId, m.params.response.url);
    } else if (m.method === 'Network.loadingFinished' && apiResponses.has(m.params.requestId)) {
      try { const b = await cdp('Network.getResponseBody', { requestId: m.params.requestId }); bodies.push(b.body || ''); } catch (_) {}
    }
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked() && initialLoadComplete === true'), 'writes unblocked', 20000);

  // ---- Single-price form: list 5,00,000; customer expects 4,80,000 -> 4% -> Super Admin.
  await evaluate(`openNewQuoteModal('ENQ-EPB-1')`);
  await waitFor(() => evaluate(`document.getElementById('modalQuote')?.classList.contains('active')`), 'quote modal');
  await typeInto('q_item', 'EPB Pouch Packer');
  await typeInto('q_base_price', '500000');
  await typeInto('q_expected_price', '480000');
  const shown = JSON.parse(await evaluate(`JSON.stringify({ pct: document.getElementById('q_discount_pct').value, amt: document.getElementById('q_discount_amount').value, net: document.getElementById('q_net_amount').value, hint: document.getElementById('q_expected_price_hint').textContent, reasonVisible: getComputedStyle(document.getElementById('q_discount_reason_wrap')).display !== 'none' })`));
  check('typing the expected price shows the computed 4% discount, net 4,80,000 and a hint', Number(shown.pct) === 4 && Number(shown.net) === 480000 && /4% below the list value/.test(shown.hint), JSON.stringify(shown));
  check('the mandatory reason field is shown for a below-list price', shown.reasonVisible === true, `reasonVisible=${shown.reasonVisible}`);
  await typeInto('q_discount_reason', 'Customer budget capped at 4.8 lakh');
  await evaluate(`document.getElementById('saveQuoteBtn').click()`);
  const q1 = await waitFor(() => { const q = latestQuote(); return q && q.expected_price === 480000 ? q : null; }, 'quote saved', 15000);
  check('saved: expected price 4,80,000 and reason stored, 4% derived, pending with the Super Admin (customer price)',
    q1.discount_pct === 4 && q1.approval_status === 'pending' && q1.required_approver_tier === 'super_admin' && q1.expected_price_reason === 'Customer budget capped at 4.8 lakh' && q1.net_amount === 480000,
    `disc=${q1.discount_pct} approval=${q1.approval_status} tier=${q1.required_approver_tier} net=${q1.net_amount}`);
  const toastText = await waitFor(() => evaluate(`[...document.querySelectorAll('#toastWrap .toast')].map((t) => t.textContent).join(' | ')`), 'toast');
  check('the Sales Engineer is told the quote went for approval', /routed to branch_head|approval/i.test(toastText), toastText);

  // ---- Line-items form: one line at 5,00,000; expected 4,70,000 -> 6% -> Super Admin.
  await evaluate(`openNewQuoteModal('ENQ-EPB-1')`);
  await waitFor(() => evaluate(`document.getElementById('modalQuote')?.classList.contains('active')`), 'quote modal again');
  await evaluate(`(() => { window._quoteLineItems = [{ item_name: 'EPB Pouch Packer', quantity: 1, unit_price: 500000, gst_pct: 18 }]; window.renderQuoteLineItems(); recalcQuoteCommercials('pct'); return true; })()`);
  await typeInto('q_expected_price', '470000');
  const shown2 = JSON.parse(await evaluate(`JSON.stringify({ pct: document.getElementById('q_discount_pct').value, net: document.getElementById('q_net_amount').value })`));
  check('with line items the form also shows the derived 6% (not overwritten by the line discount)', Number(shown2.pct) === 6 && Number(shown2.net) === 470000, JSON.stringify(shown2));
  await typeInto('q_discount_reason', 'Competitor quote 4.7 lakh');
  await evaluate(`document.getElementById('saveQuoteBtn').click()`);
  const q2 = await waitFor(() => { const q = latestQuote(); return q && q.expected_price === 470000 ? q : null; }, 'line-item quote saved', 15000);
  check('saved: 6% derived and pending with the Super Admin (customer price)', q2.discount_pct === 6 && q2.approval_status === 'pending' && q2.required_approver_tier === 'super_admin', `disc=${q2.discount_pct} tier=${q2.required_approver_tier}`);

  // ---- No margin or cost on the Sales Engineer's page or in what the browser received.
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await new Promise((r) => setTimeout(r, 1000));
  const pageText = await evaluate(`document.body.innerText`);
  const cached = await evaluate(`JSON.stringify((cache.quotations || []).filter((q) => q.lead_id === 'ENQ-EPB-1'))`);
  const received = bodies.join('\n');
  check('no margin or cost in the quotations the Sales Engineer\'s browser received or cached',
    !/"margin_pct"|"unit_cost"|"purchase_cost"|312345/.test(received + cached), `bodies=${bodies.length}`);
  check('the page text shows no margin percentage or the confidential cost', !/margin\s*[:%]|\d+(\.\d+)?\s*%\s*margin|312,?345|3,12,345/i.test(pageText), '');
  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests', problems.length === 0, JSON.stringify(problems));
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
