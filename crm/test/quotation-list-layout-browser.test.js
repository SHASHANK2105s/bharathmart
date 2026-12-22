'use strict';

/**
 * Quotations list layout (headless Chrome over CDP), with quotes in each state:
 *  - each row has ONE status badge plus at most one quiet detail line (no stacked duplicate chips,
 *    no manual status dropdown);
 *  - "Not standard" reasons only on drafts; a won/expired quote never shows them;
 *  - at most two visible action buttons + a "More" menu, which opens fully inside the window;
 *  - a draft shows "—" in Sent Via;
 *  - the manual status route can no longer mark an unapproved quote "accepted" (409).
 * No failed requests or console errors.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-list-layout-browser', isolate: true });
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
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  const SE = users.rajesh;
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('QL-1','QL Auto Pouch Packer','Packaging Machinery',1850000,1200000,10,18,1,?)`).run(Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-QL-1','QL Agro Packaging','QL Agro Packaging','9876599991','ql@agro.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(SE)}` }, body: JSON.stringify({ lat: 12.97, lng: 77.59 }) });
  const line = () => [{ item_name: 'QL Auto Pouch Packer', product_code: 'QL-1', quantity: 1 }];
  const ids = {};
  ids.won = (await json('POST', '/api/quotations', { lead_id: 'ENQ-QL-1', item: 'QL Auto Pouch Packer', items: line() }, SE)).body.id;
  // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
  await json('POST', `/api/quotations/${ids.won}/send`, { channel: 'Email', delivery: 'manual' }, SE);
  await json('POST', `/api/quotations/${ids.won}/customer-response`, { outcome: 'Accepted', channel: 'Email' }, SE);
  await json('POST', `/api/quotations/${ids.won}/win`, {}, SE);
  ids.expired = (await json('POST', '/api/quotations', { lead_id: 'ENQ-QL-1', item: 'typed item', amount: 100000 }, SE)).body.id;
  // D-B (P17): the typed rows stay hand-typed on purpose (they are the "not standard" examples); a hand-typed
  // price now needs approval, so the Karnataka Branch Head approves it through the real endpoint first.
  await json('POST', `/api/quotations/${ids.expired}/discount-decision`, { action: 'approved', reason: 'Typed price checked' }, users.bhKA);
  // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
  await json('POST', `/api/quotations/${ids.expired}/send`, { channel: 'WhatsApp', delivery: 'manual' }, SE);
  db.prepare("UPDATE quotations SET status = 'expired' WHERE id = ?").run(ids.expired);
  ids.pending = (await json('POST', '/api/quotations', { lead_id: 'ENQ-QL-1', item: 'QL Auto Pouch Packer', items: line(), discount_pct: 4, discount_reason: 'Repeat' }, SE)).body.id;
  ids.sent = (await json('POST', '/api/quotations', { lead_id: 'ENQ-QL-1', item: 'QL Auto Pouch Packer', items: line() }, SE)).body.id;
  // Super Admin audit S2: no email / WhatsApp provider in tests, so the send is recorded as a manual share (moves to Sent honestly).
  await json('POST', `/api/quotations/${ids.sent}/send`, { channel: 'Email', delivery: 'manual' }, SE);
  db.prepare('UPDATE quotations SET viewed_at = ? WHERE id = ?').run(Date.now(), ids.sent);
  ids.draft = (await json('POST', '/api/quotations', { lead_id: 'ENQ-QL-1', item: 'Spare sealing jaw (typed)', amount: 45000 }, SE)).body.id;
  await json('POST', `/api/quotations/${ids.draft}/discount-decision`, { action: 'approved', reason: 'Typed price checked' }, users.bhKA); // D-B (P17), as above

  // The manual status route keeps the acceptance gate.
  const sneak = await json('PATCH', `/api/quotations/${ids.pending}/status`, { status: 'accepted' }, SE);
  const stillPending = db.prepare('SELECT status, approval_status FROM quotations WHERE id = ?').get(ids.pending);
  check('the manual status route cannot mark a quote "accepted" while its approval is pending (409, unchanged in the database)', sneak.status === 409 && stillPending.status === 'draft' && stillPending.approval_status === 'pending', `${sneak.status} ${JSON.stringify(stillPending)}`);
  problems = [];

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
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(SE), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded');
  await evaluate(`document.getElementById('seNavQuotations').click()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#quotesBody tr').length >= 5`), 'rows');
  await new Promise((r) => setTimeout(r, 800));

  const rows = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('#quotesBody tr')].map((tr) => {
    const cell = tr.querySelector('.q-status-cell');
    return {
      id: tr.querySelector('.id-cell')?.innerText.trim(),
      badges: cell ? cell.querySelectorAll('.q-status > :first-child').length : 0,
      allBadges: cell ? cell.querySelectorAll('.slds-badge').length : 0,
      selects: tr.querySelectorAll('select').length,
      text: cell ? cell.innerText.replace(/\\s+/g, ' ') : '',
      visibleButtons: [...tr.querySelectorAll('.q-actions > .btn')].length,
      hasMore: !!tr.querySelector('.q-actions details.q-more'),
      sentVia: tr.children[5]?.innerText.trim(),
    }; }))`));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  check('every row has one status line with no status dropdown and no stacked duplicate chips', rows.length === 5 && rows.every((r) => r.badges === 1 && r.selects === 0 && r.allBadges === 1), JSON.stringify(rows.map((r) => [r.id, r.allBadges, r.selects])));
  check('won row: "Order Won" with "Customer accepted" once (no separate Accepted chip / "Customer: Accepted")', /Order Won/.test(byId[ids.won].text) && (byId[ids.won].text.match(/accepted/gi) || []).length === 1 && !/Not standard/.test(byId[ids.won].text), byId[ids.won].text);
  check('pending row: "Pending approval with Branch Head"', /Pending approval/.test(byId[ids.pending].text) && /with Branch Head/.test(byId[ids.pending].text), byId[ids.pending].text);
  check('sent row: "Sent" and "Opened by customer"', /Sent/.test(byId[ids.sent].text) && /Opened by customer/.test(byId[ids.sent].text), byId[ids.sent].text);
  check('"Not standard" reasons only on the draft; the expired and won rows do not show them', /Not standard:/.test(byId[ids.draft].text) && !/Not standard/.test(byId[ids.expired].text) && !/Not standard/.test(byId[ids.won].text), `${byId[ids.draft].text} | ${byId[ids.expired].text}`);
  check('actions: at most two visible buttons plus a More menu on every row', rows.every((r) => r.visibleButtons >= 1 && r.visibleButtons <= 2 && r.hasMore), JSON.stringify(rows.map((r) => [r.id, r.visibleButtons, r.hasMore])));
  check('a draft shows "—" in Sent Via; a sent quote shows its channel', byId[ids.draft].sentVia === '—' && byId[ids.sent].sentVia === 'Email', `${byId[ids.draft].sentVia} ${byId[ids.sent].sentVia}`);
  const actionsKept = await evaluate(`(() => { const tr = [...document.querySelectorAll('#quotesBody tr')].find((t) => t.innerText.includes(${JSON.stringify(ids.sent)}));
    return ['openQuoteDocuments', 'openQuoteDiscountDecisionModal', 'openReviseQuoteModal'].every /* 1 Dec 2026: "Customer reply" removed by the owner */((fn) => !!tr.querySelector('button[onclick*="' + fn + '"]')); })()`);
  check('every previous action is still in the row (main button or More menu)', actionsKept, '');

  // Open the More menu on the last row: it must be fully inside the window (not clipped).
  await evaluate(`(() => { const rows = document.querySelectorAll('#quotesBody tr'); const last = rows[rows.length - 1]; last.scrollIntoView({ block: 'center' }); return true; })()`);
  await new Promise((r) => setTimeout(r, 400)); // let the scroll settle (an open menu closes on scroll)
  await evaluate(`(() => { const rows = document.querySelectorAll('#quotesBody tr'); rows[rows.length - 1].querySelector('details.q-more summary').click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 300));
  const menu = JSON.parse(await evaluate(`(() => { const rows = document.querySelectorAll('#quotesBody tr'); const m = rows[rows.length - 1].querySelector('.q-more-menu') || document.querySelector('.q-more-menu.q-more-float'); const r = m.getBoundingClientRect();
    const btn = m.querySelector('.btn'); const br = btn.getBoundingClientRect(); const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
    return JSON.stringify({ top: r.top, bottom: r.bottom, h: r.height, vh: innerHeight, topElementIsMenuButton: !!(hit && btn.contains(hit)), hit: hit ? (hit.id || '') + '.' + String(hit.className).slice(0, 60) + ' <' + hit.tagName + '> ' + (hit.textContent || '').trim().slice(0, 40) : null }); })()`));
  check('the More menu opens fully inside the window and its first item is clickable (not clipped by the table)', menu.h > 20 && menu.top >= 0 && menu.bottom <= menu.vh && menu.topElementIsMenuButton, JSON.stringify(menu));
  await evaluate(`document.body.click()`);
  const closed = await evaluate(`!document.querySelector('details.q-more[open]')`);
  check('clicking elsewhere closes the menu', closed, '');
  check('no failed requests or console errors', problems.length === 0, JSON.stringify(problems));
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
