'use strict';

/**
 * FT-2 steps 1-2 in a real browser (headless Chrome over CDP):
 *  - with no approved payment terms, the Sales Engineer's quote form says so and the chooser is disabled;
 *  - the Super Admin adds a template from Setup -> Approved Payment Terms;
 *  - a quote picked from the price list at list price, declared standard and on approved terms shows
 *    the green "Standard price" badge in the quotations list; a hand-typed quote shows the reasons.
 * No margin or cost reaches the Sales Engineer's page.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'standard-deal-browser', isolate: true });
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
const quotesFor = () => db.prepare("SELECT * FROM quotations WHERE lead_id = 'ENQ-SDB-1' ORDER BY rowid").all();
async function signInAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked() && initialLoadComplete === true'), 'writes unblocked', 20000);
}
async function openQuoteForm() {
  await evaluate(`openNewQuoteModal('ENQ-SDB-1')`);
  await waitFor(() => evaluate(`document.getElementById('modalQuote')?.classList.contains('active')`), 'quote modal');
  await waitFor(() => evaluate(`Array.isArray(window._quoteTermsTemplates) && document.getElementById('q_price_list_select').options.length > 1`), 'price list and terms loaded');
}

async function run() {
  const se = users.rajesh; const admin = users.admin;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-SDB-1','Browser Standard Customer','SDB Foods','9876599171','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  // A catalogue item with a confidential cost, so a margin leak would be detectable.
  const plId = Number(db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('SDB-1','SDB Pouch Packer','Packaging Machinery',500000,312345,10,18,1,?)`).run(Date.now()).lastInsertRowid);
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
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */ && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)

  // ---- 1. No templates yet: the Sales Engineer's quote form says so.
  await signInAs(se);
  await openQuoteForm();
  const empty = JSON.parse(await evaluate(`JSON.stringify({ disabled: document.getElementById('q_terms_template').disabled, options: document.getElementById('q_terms_template').options.length, msg: document.getElementById('q_terms_template_msg').textContent, visible: document.getElementById('q_terms_template_msg').offsetParent !== null })`));
  check('with no approved payment terms the chooser is disabled and the form says a Super Admin must add them',
    empty.disabled === true && empty.options === 1 && empty.visible && /No approved payment terms yet\. A Super Admin adds them in Setup/.test(empty.msg), JSON.stringify(empty));

  // ---- 2. Super Admin adds a template in Setup -> Approved Payment Terms.
  await signInAs(admin);
  await evaluate(`document.getElementById('navAdmin').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-admin'`), 'admin view');
  await evaluate(`switchSetupPanel('setup-panel-discounts')`);
  await waitFor(() => evaluate(`document.getElementById('paymentTermsTemplatesCard')?.offsetParent !== null && /No approved payment terms yet/.test(document.getElementById('ptTemplatesList').textContent)`), 'empty templates card');
  check('Setup shows the Approved Payment Terms card to the Super Admin, empty (none seeded)', true, '');
  await evaluate(`(() => { window._ptDraft = { name: 'Fixture 40-60', rows: [{ label: 'Advance', pct: 40, milestone: 'order_confirmed' }, { label: 'Before dispatch', pct: 60, milestone: 'dispatch' }] }; ptRenderEditor(); return true; })()`);
  const totalText = await evaluate(`document.getElementById('ptTotal').textContent`);
  await evaluate(`ptSaveNew()`);
  await waitFor(() => evaluate(`/Fixture 40-60/.test(document.getElementById('ptTemplatesList').textContent)`), 'template listed');
  const stored = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'payment_terms_templates'").get()?.value || '[]');
  check('the Super Admin adds a 40/60 template from the card (total shows 100% ✓) and it is stored', /Total 100% ✓/.test(totalText) && stored.length === 1 && stored[0].name === 'Fixture 40-60', `${totalText} ${JSON.stringify(stored)}`);

  // ---- 3. Sales Engineer: one standard quote and one hand-typed quote.
  await signInAs(se);
  await openQuoteForm();
  const sel = JSON.parse(await evaluate(`JSON.stringify({ disabled: document.getElementById('q_terms_template').disabled, msg: document.getElementById('q_terms_template_msg').textContent, opts: [...document.getElementById('q_terms_template').options].map((o) => o.textContent) })`));
  check('once a template exists the chooser is enabled, lists it with its percentages and the message is gone', sel.disabled === false && sel.msg === '' && sel.opts.some((o) => /Fixture 40-60 \(40% \/ 60%\)/.test(o)), JSON.stringify(sel));
  await evaluate(`(() => { const s = document.getElementById('q_price_list_select'); s.value = '${plId}'; onQuotePriceListSelected(s.value); return true; })()`);
  await evaluate(`(() => { document.getElementById('q_standard_spec').checked = true; document.getElementById('q_terms_template').value = ${JSON.stringify(stored[0].id)}; return true; })()`);
  await evaluate(`document.getElementById('saveQuoteBtn').click()`);
  const q1 = await waitFor(() => quotesFor()[0], 'standard quote saved', 15000);
  await waitFor(() => evaluate(`!document.getElementById('modalQuote')?.classList.contains('active')`), 'modal closed');

  await openQuoteForm();
  await typeInto('q_item', 'Custom SDB Line');
  await typeInto('q_base_price', '300000');
  await evaluate(`document.getElementById('saveQuoteBtn').click()`);
  const q2 = await waitFor(() => quotesFor()[1], 'hand-typed quote saved', 15000);
  // D-B (P17): the hand-typed quote stays hand-typed on purpose (it is the "not standard" example); a hand-typed
  // price now needs approval, so the Karnataka Branch Head approves it through the real endpoint.
  await fetch(`${server.baseUrl}/api/quotations/${q2.id}/discount-decision`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(users.bhKA)}` }, body: JSON.stringify({ action: 'approved', reason: 'Typed price checked' }) });
  // Read again: the first read in this process may miss columns that the server process added when it started.
  Object.assign(q1, db.prepare('SELECT * FROM quotations WHERE id = ?').get(q1.id));
  const line1 = db.prepare('SELECT price_list_item_id FROM quotation_items WHERE quotation_id = ?').all(q1.id);
  check('the form links the price-list pick to the Price Master and stores the declaration and the terms',
    line1.length === 1 && line1[0].price_list_item_id === plId && q1.declared_standard_spec === 1 && q1.payment_terms_template_id === stored[0].id && q2.declared_standard_spec !== 1,
    `lines=${JSON.stringify(line1)} spec=${q1.declared_standard_spec} tpl=${q1.payment_terms_template_id} q2spec=${q2.declared_standard_spec}`);

  // ---- 4. The quotations list shows the badge and the reasons.
  await evaluate(`document.querySelector('.nav-item[data-view="quotations"]:not([style*="display: none"])')?.click() || document.getElementById('seNavQuotations')?.click()`);
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await waitFor(() => evaluate(`(() => { const t = [...document.querySelectorAll('#quotesBody tr')].map((tr) => tr.innerText); return t.some((x) => x.includes(${JSON.stringify(q1.id)})) && t.some((x) => x.includes(${JSON.stringify(q2.id)})); })()`), 'quotations list rows', 15000);
  const r1 = await evaluate(`[...document.querySelectorAll('#quotesBody tr')].map((tr) => tr.innerText).find((t) => t.includes(${JSON.stringify(q1.id)})) || ''`);
  const r2 = await evaluate(`[...document.querySelectorAll('#quotesBody tr')].map((tr) => tr.innerText).find((t) => t.includes(${JSON.stringify(q2.id)})) || ''`);
  const badgeColor = await evaluate(`(() => { const b = [...document.querySelectorAll('#quotesBody .sd-badge')][0]; return b ? getComputedStyle(b).color : ''; })()`);
  check('the standard quote shows the green "✓ Standard price" badge', /✓ Standard price/.test(r1) && !/Not standard/.test(r1) && /rgb\(\s*\d+,\s*1[0-9]{2}/.test(badgeColor), `${r1.replace(/\s+/g, ' ').slice(0, 200)} color=${badgeColor}`);
  check('the hand-typed quote shows the reasons instead (not from price list, spec not declared, no approved terms)',
    /Not standard:/.test(r2) && /is not picked from the price list/.test(r2) && /Standard specification not declared/.test(r2) && /No approved payment terms selected/.test(r2) && !/✓ Standard price/.test(r2), r2.replace(/\s+/g, ' ').slice(0, 300));

  const pageText = await evaluate(`document.body.innerText`);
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
