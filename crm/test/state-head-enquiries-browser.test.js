'use strict';

/**
 * State Head Enquiries screen (isolated DB / server). API: one state only (a State Head cannot widen it), status KPIs,
 * derived stage tabs, filters, pagination, person-set priority (validated, scoped, audited), CSV export (same filters,
 * formula-safe, audited), and the Excel import keeps a State Head's rows inside their own state.
 * Screen (headless Chrome): opened from the State Head sidebar, 7 KPI tiles, filters, stage tabs with counts, table,
 * donut + sources, Recent Enquiries, Follow-ups Due, Conversion Summary, priority from the row menu, XSS-safe,
 * no console errors, 390 px without horizontal scroll; a Sales Engineer keeps the existing Enquiries screen.
 * Screenshots: QA_SHOT_DIR.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-enquiries-browser', isolate: true });
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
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
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}

async function run() {
  const SE = users.rajesh; const SH = users.shKA; const SE_TN = users.priya;
  const now = Date.now();
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at,first_contacted_at) VALUES (?,?,?,?,?,'Karnataka',?,'Karnataka',?,?,?,?,?,?)`);
  // 10 Karnataka enquiries this month: status new 2, assigned 3, contacted 2, quoted 1, won 1, lost 1.
  const seed = [
    ['ENQ-0150', 'Kaveri Foods Pvt Ltd', 'Bengaluru', 'Website', 'Pouch Packing Machine', 'new', null, null],
    ['ENQ-0149', 'Sri Lakshmi Industries', 'Mysuru', 'IndiaMART', 'Filling Machine', 'new', null, null],
    ['ENQ-0148', 'Himalayan Agro', 'Hubli', 'JustDial', 'Multi-Track Machine', 'assigned', SE, null],
    ['ENQ-0147', 'Global <img src=x onerror="window.__sheXss=1"> Packs', 'Mangaluru', 'TradeIndia', 'Carton Sealing Machine', 'assigned', SE, null],
    ['ENQ-0146', 'GreenTech Industries', 'Bengaluru', 'Website', 'Labeling Machine', 'assigned', SE, null],
    ['ENQ-0145', 'Venkatesh Foods', 'Mysuru', 'Referral', 'Spare Parts', 'contacted', SE, now - 3600000],
    ['ENQ-0144', '=HYPERLINK("http://x")', 'Hubli', 'Website', 'Pouch Packing Machine', 'contacted', SE, now - 3600000],
    ['ENQ-0143', 'Karnataka Packaging', 'Mangaluru', 'IndiaMART', 'Filling Machine', 'quoted', SE, now - 3600000],
    ['ENQ-0142', 'Agro Machines Distributors', 'Bengaluru', 'JustDial', 'Multi-Track Machine', 'won', SE, now - 3600000],
    ['ENQ-0141', 'Industrial Solutions', 'Hubli', 'Referral', 'Carton Sealing Machine', 'lost', SE, now - 3600000],
  ];
  seed.forEach(([id, co, city, src, prod, st, owner, fc], i) => L.run(id, co, co, `98450000${String(i).padStart(2, '0')}`, `e${i}@enq.test`, city, src, prod, st, owner, now - i * 60000, fc));
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-TN-9','Chennai Foods','Chennai Foods','9876500999','Tamil Nadu','Chennai','Tamil Nadu','Website','Pouch Packing Machine','assigned',?,?)`).run(SE_TN, now);
  db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-E1','ENQ-0148','Follow-up Call',?,?,'open',?), ('TSK-E2','ENQ-0145','Customer Visit',?,?,'open',?)`).run(SE, today, now, SE, '2099-01-05', now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // A quotation for ENQ-0146 through the real API, then the customer asks for changes -> Negotiation stage.
  const q = (await json('POST', '/api/quotations', { lead_id: 'ENQ-0146', item: 'Labeling Machine', discount_pct: 0, items: [{ item_name: 'Labeling Machine', quantity: 1, unit_price: 300000 }], valid_till: now + 30 * 86400000 }, SE)).body;
  // Sent to the customer first (24 Nov 2026: the CRM's stage rule counts only a quotation that went out), then changes asked.
  if (q && q.id) db.prepare("UPDATE quotations SET status = 'sent', customer_response = 'changes requested' WHERE id = ?").run(q.id);

  // ---------------- API
  const base = await json('GET', '/api/state-head/enquiries', null, SH);
  const d = base.body || {}; const k = d.kpis || {};
  check('API: the State Head gets Karnataka with status KPIs (10 total: new 2, assigned to Sales Engineers 8, contacted 2, quoted 1, won 1, lost 1)', base.status === 200 && d.state === 'Karnataka' && k.total === 10 && k.new === 2 && k.assigned === 8 && k.contacted === 2 && k.quoted === 1 && k.won === 1 && k.lost === 1, JSON.stringify(k));
  check('API: the Tamil Nadu enquiry is never listed, and ?state= cannot widen a State Head', !(d.items || []).some((x) => x.id === 'ENQ-TN-9') && (await json('GET', '/api/state-head/enquiries?state=Tamil%20Nadu', null, SH)).body.state === 'Karnataka');
  check('API: derived stage tabs (Negotiation from the customer asking for changes)', d.tabs && d.tabs.all === 10 && d.tabs.new === 4 && d.tabs.contacted === 2 && d.tabs.quoted === 1 && d.tabs.negotiation === 1 && d.tabs.won === 1 && d.tabs.lost === 1, JSON.stringify(d.tabs));
  check('API: stage mix, sources (Website 3 first) and conversion summary come from the data', d.stage_mix.reduce((s, m) => s + m.count, 0) === 10 && d.sources[0].source === 'Website' && d.sources[0].count === 3 && d.conversion.total === 10 && d.conversion.quoted === 1, `${JSON.stringify(d.sources[0])} conv=${JSON.stringify(d.conversion)}`);
  check('API: follow-ups due lists the open tasks in due order, today first', d.followups.length === 2 && d.followups[0].enquiry_id === 'ENQ-0148' && d.followups[0].due_today === true && d.followups_due === 1, JSON.stringify(d.followups.map((f) => f.enquiry_id)));
  check('API: no priority is invented - every enquiry starts with none', d.items.every((x) => x.priority === null));
  const pg = (await json('GET', '/api/state-head/enquiries?per_page=10&page=1&tab=new&source=Website', null, SH)).body;
  check('API: tab + source filters and pagination', pg.total === 1 && pg.items[0].id === 'ENQ-0150' && pg.pages === 1, `${pg.total} ${pg.items.map((x) => x.id)}`);
  const se403 = await json('GET', '/api/state-head/enquiries', null, SE);
  check('API: a Sales Engineer cannot open the state-wide Enquiries payload', se403.status === 403, `${se403.status}`);

  const pOk = await json('PATCH', '/api/state-head/enquiries/ENQ-0150/priority', { priority: 'high' }, SH);
  const pBad = await json('PATCH', '/api/state-head/enquiries/ENQ-0150/priority', { priority: 'urgent' }, SH);
  const pTn = await json('PATCH', '/api/state-head/enquiries/ENQ-TN-9/priority', { priority: 'low' }, SH);
  const pAudit = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'enquiry_priority_set' AND entity_id = 'ENQ-0150'").get().n;
  check('API: priority is set by a person, validated, audited, and refused outside the state', pOk.status === 200 && db.prepare("SELECT priority FROM leads WHERE id='ENQ-0150'").get().priority === 'high' && pBad.status === 400 && pTn.status === 404 && db.prepare("SELECT priority FROM leads WHERE id='ENQ-TN-9'").get().priority === null && pAudit === 1, `${pOk.status} ${pBad.status} ${pTn.status} audit=${pAudit}`);

  const csvRes = await fetch(`${server.baseUrl}/api/state-head/enquiries/export.csv?tab=all`, { headers: { Cookie: `tp_token=${tokenFor(SH)}` } });
  const csv = await csvRes.text(); const lines = csv.split('\n');
  check('API: CSV export has the screen columns, 10 Karnataka rows, no Tamil Nadu, formula text neutralised, and is audited', csvRes.status === 200 && lines[0].startsWith('Enquiry ID,Created,Customer') && lines.length === 11 && !csv.includes('ENQ-TN-9') && csv.includes(`"'=HYPERLINK(""http://x"")"`) && db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'enquiries_exported'").get().n === 1, `${csvRes.status} lines=${lines.length}`);
  const csvSel = await (await fetch(`${server.baseUrl}/api/state-head/enquiries/export.csv?ids=ENQ-0150,ENQ-TN-9`, { headers: { Cookie: `tp_token=${tokenFor(SH)}` } })).text();
  check('API: exporting selected rows cannot pull in another state', csvSel.split('\n').length === 2 && csvSel.includes('ENQ-0150') && !csvSel.includes('ENQ-TN-9'));

  // Import: a State Head's rows stay in their state (blank -> theirs, other state -> skipped).
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { 'Full Name': 'Import KA', 'Phone Number': '9000000101', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' },
    { 'Full Name': 'Import Blank', 'Phone Number': '9000000102', State: '', City: 'Mysuru', 'Product Interest': 'Filling Machine' },
    { 'Full Name': 'Import TN', 'Phone Number': '9000000103', State: 'Tamil Nadu', City: 'Chennai', 'Product Interest': 'Filling Machine' },
  ]), 'Meta Ads Leads');
  const xfd = new FormData(); xfd.append('file', new Blob([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })]), 'leads.xlsx');
  // 3 Dec 2026 (owner): the State Head is read only - importing enquiries is the sales desk's work; the server refuses it.
  const impRes = await fetch(`${server.baseUrl}/api/leads/import`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(SH)}` }, body: xfd }); const imp = await impRes.json();
  const impStates = db.prepare("SELECT name, state FROM leads WHERE name LIKE 'Import %' ORDER BY name").all();
  check('API: a State Head import is refused (read only) and adds no rows', impRes.status === 403 && impStates.length === 0, `${JSON.stringify(imp)} ${JSON.stringify(impStates)}`);
  // Keep the imported rows out of the screen checks below (created long before the period).
  db.prepare("UPDATE leads SET created_at = ? WHERE name LIKE 'Import %'").run(now - 400 * 86400000);

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1672,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  await openAs(SH);
  await evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === 'Enquiries').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheRoot .she-kpi:not(.she-skel)').length === 7 && !!document.querySelector('#sheMain tbody tr')`), 'enquiries screen', 25000);
  await new Promise((r) => setTimeout(r, 400));
  const info = await evaluate(`(() => ({
    kpis: [...document.querySelectorAll('.she-kpi')].map((k) => k.querySelector('.she-kpi-label').textContent + '=' + k.querySelector('.she-kpi-value').textContent),
    tabs: [...document.querySelectorAll('.she-tab')].map((t) => t.textContent.trim()),
    rows: [...document.querySelectorAll('#sheMain tbody tr')].map((tr) => tr.dataset.eid),
    cols: [...document.querySelectorAll('#sheMain thead th')].map((t) => t.textContent.trim()).filter(Boolean),
    state: document.getElementById('sheState').textContent,
    oldHidden: [...document.querySelectorAll('#view-enquiries > :not(#sheRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    side: [...document.querySelectorAll('#sheSide h2')].map((h) => h.textContent.trim()),
    bottom: [...document.querySelectorAll('#sheBottom h2')].map((h) => h.textContent.trim()),
    legend: document.querySelectorAll('.she-legend li').length, donut: document.querySelectorAll('.she-donut path').length,
    prio: document.querySelector('#sheMain tr[data-eid="ENQ-0150"] .she-pr-high')?.textContent,
    due: document.querySelector('#sheBottom .she-due')?.textContent
  }))()`);
  check('screen: opened from the sidebar with 7 KPI tiles, Karnataka shown, the old screen hidden', info.kpis.length === 7 && info.kpis[0] === 'Total Enquiries=10' && info.state === 'Karnataka' && info.oldHidden, info.kpis.join(' | '));
  check('screen: stage tabs with counts and the mockup columns', info.tabs.length === 8 && info.tabs[0] === 'All Enquiries (10)' && info.tabs.includes('Negotiation (1)') && ['Enq ID', 'Customer Name', 'Phone', 'Product Interest', 'Source', 'City', 'Stage', 'Assigned To', 'SLA Status', 'Next Action', 'Priority', 'Action'].every((c) => info.cols.includes(c)), `${info.tabs.join(', ')} || ${info.cols.join(',')}`);
  check('screen: 10 Karnataka rows, Tamil Nadu absent, the person-set priority shown', info.rows.length === 10 && !info.rows.includes('ENQ-TN-9') && info.prio === 'High', `${info.rows.length} prio=${info.prio}`);
  check('screen: Enquiries by Stage (7 legend rows) and Top Enquiry Sources; bottom row Recent / Follow-ups Due / Conversion', info.side.join('|') === 'Enquiries by Stage|Top Enquiry Sources' && info.legend === 7 && info.donut >= 6 && info.bottom.join('|') === 'Recent Enquiries|Follow-ups Due|Conversion Summary' && Boolean(info.due), `${info.side.join('|')} legend=${info.legend} donut=${info.donut} ${info.bottom.join('|')}`);
  check('screen: a script payload in a customer name is shown as text and does not run', await evaluate(`window.__sheXss === undefined && !document.querySelector('#sheRoot img[src="x"]')`));
  check('screen: no console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('enquiries-1672.png');

  // Tab + priority from the row menu.
  await evaluate(`document.querySelector('.she-tab[data-tab="new"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length === 4 && document.querySelector('.she-tab.active').dataset.tab === 'new'`), 'new tab', 10000);
  check('screen: the New tab narrows the table to 4 rows', true);
  await evaluate(`document.querySelector('#sheMain tr[data-eid="ENQ-0149"] .she-rowmenu summary').click(); true`);
  await evaluate(`document.querySelector('#sheMain tr[data-eid="ENQ-0149"] [data-prio="medium"]').click(); true`);
  await waitFor(() => db.prepare("SELECT priority FROM leads WHERE id='ENQ-0149'").get().priority === 'medium', 'priority saved', 10000);
  await waitFor(() => evaluate(`document.querySelector('#sheMain tr[data-eid="ENQ-0149"] .she-pr-medium')?.textContent === 'Medium'`), 'priority shown', 10000);
  check('screen: Set priority from the row menu saves through the server and shows Medium', true);

  // Filters: source = Website.
  await evaluate(`document.querySelector('.she-tab[data-tab="all"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelector('.she-tab.active')?.dataset.tab === 'all' && document.querySelectorAll('#sheMain tbody tr').length === 10`), 'all tab', 10000);
  await evaluate(`document.getElementById('sheSource').value = 'Website'; document.querySelector('#sheFilterForm .she-apply').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length === 3`), 'source filter', 10000);
  check('screen: Apply Filters (Source = Website) shows the 3 website enquiries', true);
  await evaluate(`document.getElementById('sheClear').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length === 10`), 'clear', 10000);
  check('screen: no console errors after tabs, priority and filters', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // Phone width.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((r) => setTimeout(r, 700));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth })`);
  check('screen: at 390 px there is no horizontal page scroll', w.doc <= w.vw + 1, JSON.stringify(w));
  await shot('enquiries-390.png');
  await cdp('Emulation.clearDeviceMetricsOverride');

  // A Sales Engineer keeps the existing Enquiries screen.
  await openAs(SE);
  await evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="enquiries"]'))?.click(); true`);
  await new Promise((r) => setTimeout(r, 1200));
  check('screen: a Sales Engineer keeps the existing Enquiries screen', await evaluate(`!document.getElementById('sheRoot') && !document.getElementById('view-enquiries').classList.contains('she-on')`));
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
