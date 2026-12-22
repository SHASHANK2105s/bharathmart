'use strict';

/**
 * SP-19: the Sales Engineer dashboard KPI cards equal direct database counts for that engineer's
 * own leads, quotations and orders, and exclude other engineers' data (headless Chrome over CDP).
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-dashboard-accuracy-browser', isolate: true });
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

function seed() {
  const se = users.rajesh; const other = users.seKA; const now = Date.now();
  const lead = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?, 'Karnataka','Bengaluru','Karnataka','Website','Packing Machine',?,?,?)`);
  [['ENQ-SED-1', 'assigned'], ['ENQ-SED-2', 'contacted'], ['ENQ-SED-3', 'assigned'], ['ENQ-SED-4', 'won'], ['ENQ-SED-5', 'lost']]
    .forEach(([id, st], i) => lead.run(id, `Mine ${i + 1}`, `Mine Co ${i + 1}`, `98765900${10 + i}`, st, se, now - i * 1000));
  [['ENQ-OTH-1', 'assigned'], ['ENQ-OTH-2', 'assigned'], ['ENQ-OTH-3', 'won']]
    .forEach(([id, st], i) => lead.run(id, `Other ${i + 1}`, `Other Co ${i + 1}`, `98765910${10 + i}`, st, other, now - i * 1000));
  const quote = db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,approval_status,created_by,created_at,version_number)
    VALUES (?,?,?,?,?,?,?,?,1)`);
  quote.run('QT-SED-1', 'ENQ-SED-1', 'Machine A', '100000', 'sent', 'approved', se, now);
  quote.run('QT-SED-2', 'ENQ-SED-2', 'Machine B', '200000', 'viewed', 'not_required', se, now);
  quote.run('QT-SED-3', 'ENQ-SED-3', 'Machine C', '300000', 'draft', 'pending', se, now);
  quote.run('QT-SED-4', 'ENQ-SED-1', 'Machine D', '50000', 'draft', 'not_required', se, now);
  quote.run('QT-OTH-1', 'ENQ-OTH-1', 'Machine X', '900000', 'sent', 'approved', other, now);
  quote.run('QT-OTH-2', 'ENQ-OTH-2', 'Machine Y', '800000', 'draft', 'pending', other, now);
  const order = db.prepare('INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES (?,?,?,?,?,?)');
  order.run('ORD-SED-1', 'ENQ-SED-4', 'Machine W', '400000', 'Order Received', now); // stage /win gives a new order
  order.run('ORD-SED-2', 'ENQ-SED-1', 'Machine V', '150000', 'Production & Dispatch', now);
  order.run('ORD-OTH-1', 'ENQ-OTH-3', 'Machine Z', '700000', 'Production & Dispatch', now);
}

// Direct database counts for one engineer (the definitions the cards claim to show).
function expectedFor(userId) {
  const own = db.prepare('SELECT id FROM leads WHERE owner_id = ?').all(userId).map((r) => r.id);
  const ph = own.map(() => '?').join(',') || "''";
  const ym = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 7);
  return {
    open_leads: db.prepare("SELECT COUNT(*) n FROM leads WHERE owner_id = ? AND status NOT IN ('won','lost')").get(userId).n,
    quotes_awaiting: db.prepare(`SELECT COUNT(*) n FROM quotations WHERE (created_by = ? OR lead_id IN (${ph})) AND status IN ('sent','delivered','viewed') AND COALESCE(approval_status,'') != 'pending'`).get(userId, ...own).n,
    quotes_awaiting_value: db.prepare(`SELECT COALESCE(SUM(CAST(amount AS REAL)),0) v FROM quotations WHERE (created_by = ? OR lead_id IN (${ph})) AND status IN ('sent','delivered','viewed') AND COALESCE(approval_status,'') != 'pending'`).get(userId, ...own).v,
    awaiting_approval: db.prepare(`SELECT COUNT(*) n FROM quotations WHERE (created_by = ? OR lead_id IN (${ph})) AND approval_status = 'pending'`).get(userId, ...own).n,
    deals_won_month: db.prepare(`SELECT order_date FROM orders WHERE lead_id IN (${ph}) AND COALESCE(stage,'') NOT IN ('Cancelled','cancelled')`).all(...own)
      .filter((o) => new Date(Number(o.order_date) + 5.5 * 3600000).toISOString().slice(0, 7) === ym).length,
  };
}

async function run() {
  seed();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(users.rajesh)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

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
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(users.rajesh), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate(`document.getElementById('salesmanDashboardView')?.style.display === 'block' && document.getElementById('seKpiValAssignedLeads')?.textContent.trim() !== ''`), 'SE dashboard rendered', 20000);
  await new Promise((r) => setTimeout(r, 1500)); // let async widgets (targets) settle

  const exp = expectedFor(users.rajesh);
  const ui = JSON.parse(await evaluate(`JSON.stringify({
    open_leads: document.getElementById('seKpiValAssignedLeads')?.textContent.trim(),
    quotes_awaiting: document.getElementById('seKpiValQuotesAwaiting')?.textContent.trim(),
    quotes_value: document.getElementById('seKpiSubQuotesAwaiting')?.textContent.trim(),
    awaiting_approval: document.getElementById('seKpiValAwaitingApproval')?.textContent.trim(),
    deals_won: document.getElementById('seKpiValDealsWon')?.textContent.trim(),
    cache_leads: (cache.leads || []).map((l) => l.id),
    cache_quotes: (cache.quotations || []).map((q) => q.id),
    cache_orders: (cache.orders || []).map((o) => o.id),
  })`));
  console.log(`[expected] ${JSON.stringify(exp)}`);
  console.log(`[ui] ${JSON.stringify({ ...ui, cache_leads: undefined, cache_quotes: undefined, cache_orders: undefined })}`);

  check('Assigned (open) leads card = DB count of own leads not won/lost', ui.open_leads === String(exp.open_leads), `ui=${ui.open_leads} db=${exp.open_leads}`);
  check('Quotations awaiting response card = DB count (sent/delivered/viewed, not pending approval)', ui.quotes_awaiting === String(exp.quotes_awaiting), `ui=${ui.quotes_awaiting} db=${exp.quotes_awaiting}`);
  check('awaiting-response value matches the DB sum (3,00,000 shown as 3.0L or similar)', exp.quotes_awaiting_value === 300000 && /3(\.0+)?\s*L|3,00,000|300000|300K/i.test(ui.quotes_value || ''), `ui="${ui.quotes_value}" db=${exp.quotes_awaiting_value}`);
  check('Awaiting approval card = DB count of own quotations pending approval', ui.awaiting_approval === String(exp.awaiting_approval), `ui=${ui.awaiting_approval} db=${exp.awaiting_approval}`);
  check('Deals won this month card = DB count of own orders this month (any live stage, incl. "Order Received")', String(ui.deals_won || '').split('/')[0].trim() === String(exp.deals_won_month), `ui=${ui.deals_won} db=${exp.deals_won_month}`);
  const leaked = [...ui.cache_leads, ...ui.cache_quotes, ...ui.cache_orders].filter((id) => /OTH/.test(id));
  check("no other engineer's leads, quotations or orders reach the Sales Engineer's browser", leaked.length === 0 && ui.cache_leads.includes('ENQ-SED-1'), `leaked=${JSON.stringify(leaked)}`);
  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests on the dashboard', problems.length === 0, `${problems.length}`);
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
