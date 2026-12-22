'use strict';

/**
 * P18: behaviour tests for the two rules that mnc-super-admin-verification.js used to check by
 * searching the app.js source text (headless Chrome over CDP, isolated database):
 *  1. "renderQuotes suppresses Submit Approval button for super_admin" - a Super Admin never gets a
 *     Submit Approval button on the quotations list (control: the Sales Engineer does, on the same draft);
 *  2. "renderQuotes renders governed read-only status badge for super_admin" - a Super Admin sees each
 *     quote's status as a read-only badge, with no status dropdown in the row.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-quote-list-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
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
async function openQuotesAs(uid, navSelector, beforeNav) {
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  if (beforeNav) await waitFor(() => evaluate(beforeNav), 'menu ready');
  await waitFor(() => evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(navSelector)})].find((x) => x.offsetParent !== null); if (!b) return false; b.click(); return true; })()`), 'quotations nav');
  await waitFor(() => evaluate(`document.querySelectorAll('#quotesBody tr .q-status-cell').length >= 3`), 'quote rows');
  await new Promise((r) => setTimeout(r, 600));
}
const rowsJs = `JSON.stringify([...document.querySelectorAll('#quotesBody tr')].filter((tr) => tr.querySelector('.q-status-cell')).map((tr) => ({
  id: tr.querySelector('.id-cell')?.innerText.trim(),
  submitButtons: [...tr.querySelectorAll('button')].filter((b) => /Submit Approval/i.test(b.textContent) || /submitQuoteApproval/.test(b.getAttribute('onclick') || '')).length,
  selects: tr.querySelectorAll('select').length,
  badges: tr.querySelector('.q-status-cell').querySelectorAll('.slds-badge').length,
  statusText: tr.querySelector('.q-status-cell').innerText.replace(/\\s+/g, ' ').trim(),
})))`;

async function run() {
  const SE = users.rajesh; const ADMIN = users.admin;
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('SAQ-1','SAQ Pouch Packer','Packaging Machinery',500000,300000,10,18,1,?)`).run(Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SAQ-1','SAQ Buyer','SAQ Foods','9876599971','saq@foods.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(SE)}` }, body: JSON.stringify({ lat: 12.97, lng: 77.59 }) });
  const line = [{ item_name: 'SAQ Pouch Packer', product_code: 'SAQ-1', quantity: 1 }];
  // A draft that needs no approval (the case where Submit Approval is offered), a pending one, a sent one.
  const draft = (await json('POST', '/api/quotations', { lead_id: 'ENQ-SAQ-1', item: 'SAQ Pouch Packer', items: line }, SE)).body;
  const pend = (await json('POST', '/api/quotations', { lead_id: 'ENQ-SAQ-1', item: 'SAQ Pouch Packer', items: line, discount_pct: 4, discount_reason: 'Repeat' }, SE)).body;
  const sent = (await json('POST', '/api/quotations', { lead_id: 'ENQ-SAQ-1', item: 'SAQ Pouch Packer', items: line }, SE)).body;
  await json('POST', `/api/quotations/${sent.id}/send`, { channel: 'Email' }, SE);
  check('setup: a draft needing no approval, a pending quote and a sent quote', draft.approval_status === 'not_required' && pend.approval_status === 'pending', `${draft.approval_status} ${pend.approval_status}`);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // Control: the Sales Engineer is offered Submit Approval on the draft.
  await openQuotesAs(SE, '#seNavQuotations');
  const seRows = JSON.parse(await evaluate(rowsJs));
  const seDraft = seRows.find((r) => r.id === draft.id);
  check('control: the Sales Engineer sees a Submit Approval button on the draft that needs no approval', seDraft && seDraft.submitButtons === 1, JSON.stringify(seDraft));

  // Rule 1 and rule 2 for the Super Admin, same quotes.
  // 10 Dec 2026 (owner's Control Centre brief): for the Super Admin, Quotations is under "Work screens" in the Control Centre sidebar.
  await openQuotesAs(ADMIN, '#navQuotations, #shdNav [data-shd-view="quotations"], #shdNav [data-sac-work="quotations"]', `(() => { const l = document.getElementById('sacWorkList'); if (l && l.hidden) document.getElementById('sacWorkToggle').click(); return true; })()`);
  const saRows = JSON.parse(await evaluate(rowsJs));
  const ids = [draft.id, pend.id, sent.id];
  const mine = saRows.filter((r) => ids.includes(r.id));
  check('the Super Admin sees all three quotes', mine.length === 3, JSON.stringify(saRows.map((r) => r.id)));
  check('rule 1: the Super Admin gets no Submit Approval button on any quote, including the same draft', mine.length === 3 && mine.every((r) => r.submitButtons === 0), JSON.stringify(mine.map((r) => [r.id, r.submitButtons])));
  check('rule 2: the Super Admin sees each status as a read-only badge, with no status dropdown in the row', mine.length === 3 && mine.every((r) => r.badges >= 1 && r.selects === 0), JSON.stringify(mine.map((r) => [r.id, r.badges, r.selects, r.statusText])));
  const fnWorks = await evaluate(`typeof submitQuoteApproval === 'function'`);
  check('the Submit Approval action still exists in the app (hidden for the Super Admin, not removed)', fnWorks === true, '');
  check('no page errors or server errors', problems.length === 0, JSON.stringify(problems));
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
