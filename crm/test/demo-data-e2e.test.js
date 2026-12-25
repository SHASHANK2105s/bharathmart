'use strict';

/**
 * End to end with the DEMO data (isolated database): runs scripts/create-test-accounts.js and scripts/seed-demo-data.js
 * (add, re-add, --reset, --remove), signs in through the real login API / login form as each role with the test
 * password, checks every panel's numbers against the demo data (State Head, Branch Head, Sales Manager, Inside Sales,
 * Accounts, Sales Engineer), then walks every State Head screen in headless Chrome, approves a quotation, assigns an
 * enquiry, and checks the Enquiry Desk and Accounts screens - with no console errors or refused requests.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn, spawnSync } = require('child_process');
const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'demo-data-e2e', isolate: true, stableMonthClock: true });

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db } = tb.initIsolatedDb();
const ROOT = path.join(__dirname, '..');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const runScript = (file, ...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', file), ...args], { env: { ...process.env, DATABASE_PATH: db.name, DB_PATH: db.name, NODE_ENV: 'development' }, encoding: 'utf8', cwd: ROOT });
const demoCount = () => ['leads', 'quotations', 'orders', 'tasks', 'field_expenses', 'dealers'].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE id LIKE '%DEMO%'`).get().n).join('/');

const cookies = {};
async function login(email) {
  const res = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Test@1234' }) });
  const set = res.headers.get('set-cookie') || ''; const m = /tp_token=([^;]+)/.exec(set);
  if (m) cookies[email] = m[1];
  return res.status;
}
async function as(email, route) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: { Cookie: `tp_token=${cookies[email]}` } });
  let body = null; try { body = await res.json(); } catch (_) {}
  return { status: res.status, body };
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 120)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
// Real sign-in through the login form at a panel address.
async function signIn(slug, email) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies'); problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/${slug}` });
  await waitFor(() => evaluate(`typeof document.getElementById('loginBtn')?.onclick === 'function' && !document.getElementById('loginScreen').classList.contains('hidden')`), `${slug} login`, 30000);
  await evaluate(`document.getElementById('li_email').value = '${email}'; document.getElementById('li_password').value = 'Test@1234'; document.getElementById('loginBtn').click(); true`);
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), `${slug} app`, 40000);
  // The signed-out session check on the login page (401 /api/auth/me) is expected; record problems from here on.
  problems = [];
}
const nav = (label) => evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === '${label}').click(); true`);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // Tables the CRM creates on first use (as on a database that has been used): duplicates and payment reports.
  require('../services/lead-duplicates').ensureSchema();
  require('../services/collections').verificationQueue(() => false);
  require('../services/production-panel').ensureSchema();
  require('../services/purchase-panel').ensureSchema();
  require('../services/marketing-desk').ensureSchema();
  require('../services/dealer-portal').ensureSchema();
  // ---------------- scripts
  const acc = runScript('create-test-accounts.js');
  const before = runScript('seed-demo-data.js', '--remove');
  const noAcc = db.prepare("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@technopac.test'").get().n;
  check('test accounts are created first', acc.status === 0 && noAcc >= 18, `${acc.status} ${noAcc}`);
  const add = runScript('seed-demo-data.js', '--without-today');
  check('demo data is added (24 enquiries / 8 quotations / 4 orders / 9 follow-ups / 5 expenses / 3 dealers)', add.status === 0 && demoCount() === '24/8/4/9/5/3', `${add.status} ${demoCount()} ${(add.stderr || '').slice(0, 200)}`);
  const again = runScript('seed-demo-data.js', '--without-today');
  check('running it again does not duplicate anything', again.status === 0 && /already present/.test(again.stdout) && demoCount() === '24/8/4/9/5/3', demoCount());
  const reset = runScript('seed-demo-data.js', '--reset', '--without-today');
  check('--reset recreates the same demo set', reset.status === 0 && demoCount() === '24/8/4/9/5/3', demoCount());
  const backups = fs.readdirSync(path.join(path.dirname(db.name), 'backups')).filter((f) => f.startsWith('before-demo-data-'));
  check('every run makes a backup first', backups.length >= 4 && before.status === 0, `${backups.length}`);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const roles = ['statehead', 'branchhead', 'salesmanager', 'insidesales', 'accounts', 'salesengineer', 'production', 'purchase', 'purchasehead', 'servicemanager', 'support', 'amccoordinator', 'marketing', 'marketingexec', 'dealer'];
  const st = {}; for (const r of roles) st[r] = await login(`${r}@technopac.test`);
  check('every role signs in through the real login with the test password', roles.every((r) => st[r] === 200), JSON.stringify(st));
  const S = (r, route) => as(`${r}@technopac.test`, route);
  const pp = (await S('production', '/api/production-panel?queue=all')).body || {}; const pc = pp.counts || {};
  const p2 = (await S('production', '/api/production-panel/jobs/ORD-DEMO-02')).body || {};
  const svcDesk = (await S('servicemanager', '/api/service-panel/desk?queue=all')).body || {}; const smc = svcDesk.counts || {};
  const am = ((await S('amccoordinator', '/api/service-panel/amc')).body || {}).counts || {};
  check('Service: the Service Manager sees 4 demo tickets (1 unassigned, 1 SLA overdue, 3 open, 1 awaiting closure, repeat complaints on both machines) and the spare request; the AMC Coordinator sees the renewal in 25 days, 1 visit overdue, 1 due, 1 done and the AMC-eligible pouch machine',
    smc.all >= 4 && smc.unassigned >= 1 && smc.overdue >= 1 && smc.awaiting_closure >= 1 && smc.repeat >= 2 && (svcDesk.spares || []).some((r) => r.id === 'SPR-DEMO-01') && am.due30 >= 1 && am.visits_overdue >= 1 && am.visits_due >= 1 && am.visits_done >= 1 && am.eligible >= 1,
    JSON.stringify({ desk: smc, amc: am }));
  const mm = ((await S('marketing', '/api/marketing-panel')).body || {}); const me2 = ((await S('marketingexec', '/api/marketing-panel')).body || {});
  const mc = (mm.campaigns || []).find((c) => c.id === 'MKT-DEMO-01') || {};
  check('Marketing: the manager sees 1 active campaign (41,000 of 75,000 spent, 4 enquiries), 1 budget request and 1 reel to review; the executive sees their reel waiting, the post to publish and no money figure',
    mm.kpis && mm.kpis.active === 1 && mm.kpis.to_approve === 1 && mm.kpis.content_to_review === 1 && mc.spent === 41000 && mc.approved_budget === 75000 && mc.leads === 4 && me2.kpis && me2.kpis.waiting === 1 && me2.kpis.to_publish === 1 && (me2.campaigns || []).every((c) => !('spent' in c) && !('approved_budget' in c) && !('won_value' in c)),
    JSON.stringify({ m: mm.kpis, e: me2.kpis, mc: { spent: mc.spent, approved: mc.approved_budget, leads: mc.leads } }));
  const dp = (await S('dealer', '/api/dealer-portal')).body || {};
  check('Dealer: the test dealer login works as DEMO Shree Traders and sees only its own enquiry (ENQ-DEMO-07)', dp.dealer && dp.dealer.id === 'DLR-DEMO-01' && (dp.leads || []).map((l) => l.id).join() === 'ENQ-DEMO-07', JSON.stringify({ d: dp.dealer && dp.dealer.id, l: (dp.leads || []).map((l) => l.id) }));
  const pk = ((await S('purchase', '/api/purchase-panel')).body || {}).kpis || {}; const hk = ((await S('purchasehead', '/api/purchase-panel')).body || {}).kpis || {};
  check('Purchase / Stores: 1 production shortage (servo drive), 2 low-stock items, 1 open PO for the pneumatic kit, 2 vendors; the request for Teflon tape waits for the Purchase Head, not its requester',
    pk.shortages === 1 && pk.low_stock === 2 && pk.open_pos === 1 && pk.vendors === 2 && pk.prs_to_approve === 0 && hk.prs_to_approve === 1, JSON.stringify(pk));
  check('Production: demo jobs in every queue (clearance 1, in production 1 and blocked, ready to dispatch 1, installation 1); ORD-DEMO-02 has the short servo drive and a change awaiting approval; no value shown',
    pc.clearance === 1 && pc.in_production === 1 && pc.blocked === 1 && pc.dispatch === 1 && pc.installation === 1 && pc.all === 4
      && p2.materials && p2.materials.some((m) => m.status === 'short' && /Servo/.test(m.description)) && p2.changes.some((c) => c.status === 'pending') && !/2250000|"amount"/.test(JSON.stringify(pp) + JSON.stringify(p2)),
    JSON.stringify(pc));
  const Y = '?from=2026-01-01';

  // ---------------- State Head numbers
  const enq = (await S('statehead', `/api/state-head/enquiries${Y}&per_page=50`)).body;
  check('State Head: 24 Karnataka demo enquiries; Won 3, Lost 2; SLA and next action filled', enq.total === 24 && enq.tabs.won === 3 && enq.tabs.lost === 2 && enq.items.some((x) => x.sla === 'overdue') && enq.items.some((x) => x.next_action), `${enq.total} won=${enq.tabs.won} lost=${enq.tabs.lost}`);
  const qa = (await S('statehead', `/api/quotation-approvals${Y}`)).body;
  check('State Head: 8 quotations; 3 pending approval; High Value and Lost tabs filled', qa.counts.all === 8 && qa.counts.pending === 3 && qa.counts.lost === 1 && (qa.high_value_threshold ? qa.counts.high_value >= 1 : true), JSON.stringify(qa.counts));
  const L = async (k, q = '') => (await S('statehead', `/api/state-head/lists/${k}${Y}${q}`)).body;
  const [cus, ord, fu, vi, team, tg, rep] = [await L('customers'), await L('orders'), await L('followups'), await L('visits'), await L('team'), await L('targets'), await L('reports')];
  const tStatus = Object.fromEntries(team.items.map((x) => [x.name, x.status]));
  check('State Head lists: 24 customers, 4 orders (1 on credit hold), follow-ups 8 open (3 overdue / 2 today / 3 upcoming), 5 visits & meetings', cus.total === 24 && ord.total === 4 && ord.kpis.on_hold === 1 && fu.tabs.all === 8 && fu.tabs.overdue === 3 && fu.tabs.today === 2 && fu.tabs.upcoming === 3 && vi.total === 5, `${cus.total} ${ord.total} ${JSON.stringify(fu.tabs)} ${vi.total}`);
  check('State Head team: DEMO Priya S on leave, DEMO Former Engineer inactive; targets set for 3 people', tStatus['DEMO Priya S'] === 'On leave' && tStatus['DEMO Former Engineer'] === 'Inactive' && tg.items.filter((x) => x.target).length === 3 && rep.reports.length === 11, JSON.stringify(tStatus));
  const unav = (await S('statehead', '/api/state-head/enquiries?scope=open&owner_unavailable=1&per_page=50')).body;
  check('State Head: 6 open enquiries belong to people on leave or who left (ready to reassign)', unav.total === 6, `${unav.total} ${unav.items.map((x) => x.id)}`);
  const dash = (await S('statehead', `/api/state-head/dashboard${Y}`)).body;
  check('State Head dashboard has the demo figures', dash.kpis.total_enquiries === 24 && dash.pipeline.total === 24, JSON.stringify(dash.kpis).slice(0, 160));

  // ---------------- other roles
  const bh = (await S('branchhead', `/api/state-head/enquiries${Y}`)).body;
  const sm = (await S('salesmanager', `/api/state-head/enquiries${Y}&per_page=50`)).body;
  check('Branch Head sees the Karnataka branch (24); Sales Manager sees their team only (21 assigned to the 5 people who report to them)', bh.total === 24 && sm.total === 21 && sm.scope_label === 'My Team', `bh=${bh.total} sm=${sm.total}`);
  const desk = (await S('insidesales', '/api/enquiry-desk')).body;
  check('Inside Sales desk: 3 unassigned, 4 overdue first response, 1 possible duplicate, 1 missed call not called back', desk.counts.unassigned === 3 && desk.counts.overdue === 4 && desk.counts.duplicates === 1 && desk.counts.missed === 1 && desk.kpis.missed_not_called_back === 1, JSON.stringify(desk.counts));
  const ac = (await S('accounts', '/api/accounts-panel')).body;
  check('Accounts: 1 payment to verify, outstanding ₹22,00,000, overdue ₹20,55,000 on 2 orders, 1 credit hold', ac.kpis.to_verify === 1 && ac.kpis.outstanding === 2200000 && ac.kpis.overdue === 2055000 && ac.kpis.overdue_count === 2 && ac.kpis.on_hold === 1, JSON.stringify(ac.kpis));
  const mine = (await S('salesengineer', '/api/leads')).body;
  const perms = (await S('salesengineer', '/api/settings/my-permissions')).body;
  check('Sales Engineer sees only their own 5 demo enquiries and can call', Array.isArray(mine) && mine.filter((l) => String(l.id).startsWith('ENQ-DEMO-')).length === 5 && perms.panels.calling === true, `${Array.isArray(mine) && mine.length}`);
  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _d = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(db.prepare("SELECT id FROM users WHERE email = 'insidesales@technopac.test'").get().id, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(db.prepare("SELECT id FROM users WHERE email = 'insidesales@technopac.test'").get().id); }
  const newLead = await fetch(`${server.baseUrl}/api/leads`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${cookies['insidesales@technopac.test']}` }, body: JSON.stringify({ name: 'Real Customer', phone: '9000099999', state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', source: 'Website' }) });
  const created = await newLead.json().catch(() => ({}));
  check('a real new enquiry still gets a normal number (demo ids do not disturb ENQ- numbering)', /^ENQ-\d{4}$/.test(String(created.id || '')), `${newLead.status} ${created.id}`);

  // ---------------- browser: every State Head screen, real sign-in
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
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
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); }

  // 3 Dec 2026 (owner): a State Head assigns only when the Super Admin grants it - grant it for the assign step below.
  db.prepare("UPDATE users SET action_permissions = ? WHERE email = 'statehead@technopac.test'").run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }));
  await signIn('statehead', 'statehead@technopac.test');
  check('browser: the State Head signs in at /statehead and the address stays /statehead', await evaluate(`location.pathname === '/statehead' && !!document.getElementById('shdNav')`));
  const seen = {};
  const visit = async (label, ready, timeout = 25000) => { await nav(label); try { await waitFor(() => evaluate(ready), label, timeout); seen[label] = true; } catch (_) { seen[label] = false; } };
  await visit('Home', `document.querySelectorAll('#shDashRoot .shd-kpi:not(.shd-skel)').length === 6`);
  await shot('demo-home.png');
  await visit('Tracker', `document.querySelectorAll('#shtMain tbody tr').length >= 1`);
  await visit('Enquiries', `document.querySelectorAll('#sheMain tbody tr').length >= 1`);
  await shot('demo-enquiries.png');
  await visit('Customers', `document.querySelectorAll('#shxBody tbody tr').length >= 1`);
  await visit('Quotations', `document.querySelectorAll('#shqMain tbody tr[data-qid]').length >= 1`);
  await shot('demo-quotations.png');
  await visit('Orders', `document.querySelectorAll('#shxBody tbody tr').length >= 1`);
  await visit('Dealers', `document.querySelectorAll('#shxBody tbody tr').length === 4 && [...document.querySelectorAll('#shxBody tbody tr')].filter((r) => /DEMO/.test(r.textContent)).length === 3 && /TEST Dealer/.test(document.getElementById('shxBody').textContent)`); // 3 demo dealers + the test dealer of dealer@technopac.test
  await visit('Workforce', `document.querySelectorAll('#shxBody tbody tr').length >= 1`);
  // 24 Nov 2026 (owner): Service left the State Head menu and Pipeline was added after Home.
  await visit('Pipeline', `document.getElementById('view-pipeline')?.classList.contains('active')`);
  await visit('Reports', `document.querySelectorAll('#shxBody [data-report]').length === 11`);
  check('browser: every State Head menu screen opens with the demo data', Object.values(seen).every(Boolean) && Object.keys(seen).length === 10, JSON.stringify(seen));

  // Approve the quotation waiting for the State Head, from the Quotations screen.
  await nav('Quotations');
  await waitFor(() => evaluate(`!!document.querySelector('#shqMain [data-open="QT-DEMO-01"]')`), 'QT-DEMO-01 row', 20000);
  await evaluate(`document.querySelector('#shqMain [data-open="QT-DEMO-01"]').click(); true`);
  await waitFor(() => evaluate(`(document.querySelector('#shqPanel .shq-panel-qt')?.textContent || '').startsWith('QT-DEMO-01') && !!document.getElementById('shqApprove') && !document.getElementById('shqApprove').disabled`), 'QT-DEMO-01 panel', 20000);
  await evaluate(`document.getElementById('shqRemarks') && (document.getElementById('shqRemarks').value = 'Approved for demo'); document.getElementById('shqApprove').click(); true`);
  await waitFor(() => db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-DEMO-01'").get().approval_status === 'approved', 'approved', 15000);
  check('browser: the State Head approves QT-DEMO-01 (6%) from the Quotations screen', true);

  // Assign an unassigned enquiry from the Assign / Reassign screen.
  await nav('Enquiries'); await waitFor(() => evaluate(`!!document.getElementById('sheAssign')`), 'enquiries', 20000);
  await evaluate(`document.getElementById('sheAssign').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#shxBody tr[data-id="ENQ-DEMO-11"] .shx-to')`), 'assign row', 20000);
  const to = await evaluate(`document.querySelector('#shxBody tr[data-id="ENQ-DEMO-11"] .shx-to option:nth-child(2)').value`);
  tb.checkInToday(db, [Number(to)]); // 11 Dec 2026 owner rule: a Sales Engineer gets a new enquiry only when checked in today
  await evaluate(`(() => { document.querySelector('#shxBody tr[data-id="ENQ-DEMO-11"] .shx-to').value = '${to}'; document.querySelector('#shxBody [data-assign="ENQ-DEMO-11"]').click(); return true; })()`);
  // 21 Dec 2026: a manual assignment asks for the reason (owner rule, 18 Dec); the screen now asks and sends it.
  await waitFor(() => evaluate(`(() => { const o = [...document.querySelectorAll('.tp-dialog')].find((x) => /Reason for this assignment/.test(x.textContent)); if (!o) return false;
    const t = o.querySelector('[data-field="reason"] textarea'); t.value = 'Demo assignment to the nearest free engineer'; t.dispatchEvent(new Event('input', { bubbles: true })); o.querySelector('[data-confirm]').click(); return true; })()`), 'assignment reason window', 10000);
  await waitFor(() => String(db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-DEMO-11'").get().owner_id) === String(to), 'assigned', 15000)
    .catch(async (e) => { throw new Error(`${e.message}: ${await evaluate("document.getElementById('shxStatus')?.textContent || ''").catch(() => '')}`); });
  check('browser: the written reason is kept in the assignment history', /Demo/.test((db.prepare("SELECT detail FROM assignment_history WHERE lead_id = 'ENQ-DEMO-11' ORDER BY id DESC LIMIT 1").get() || {}).detail || ''));
  check('browser: ENQ-DEMO-11 is assigned from Assign / Reassign', true);
  check('browser: no console errors or refused requests on the State Head screens', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // Enquiry Desk and Accounts screens.
  await signIn('insidesales', 'insidesales@technopac.test');
  await evaluate(`(document.querySelector('.nav-item[data-view="enquiries"]:not([style*="display:none"])') || document.querySelector('[data-view="enquiries"]'))?.click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#deskKpis .desk-kpi:not(.desk-skel)').length === 14`), 'desk', 25000);
  check('browser: Inside Sales gets the Enquiry Desk with the demo queues', await evaluate(`/Missed calls/.test(document.getElementById('deskKpis').textContent)`) && [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('demo-desk.png');
  await signIn('accounts', 'accounts@technopac.test');
  await evaluate(`(document.querySelector('.nav-item[data-view="accounts"]:not([style*="display:none"])') || document.querySelector('[data-view="accounts"]'))?.click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#acctKpis .acct-kpi:not(.acct-skel)').length === 8 /* 24 Nov 2026: + No payment dates; 5 Dec 2026: + To clear for production */`), 'accounts', 25000);
  await waitFor(() => evaluate(`/Payment\w*\s*to\s*verify\s*1(?!\d)/i.test(document.getElementById('acctKpis').textContent)`), 'payment to verify tile', 15000).catch(() => {});
  const acctTiles = await evaluate(`document.getElementById('acctKpis').textContent.replace(/\s+/g, ' ').trim()`);
  check('browser: Accounts gets the panel with the payment to verify and the credit hold', /Payment\w*\s*to\s*verify\s*1(?!\d)/i.test(acctTiles) && [...new Set(problems)].length === 0, `${acctTiles.slice(0, 220)} ${JSON.stringify([...new Set(problems)])}`);

  // ---------------- remove
  const rm = runScript('seed-demo-data.js', '--remove');
  const left = demoCount(); const accountsLeft = db.prepare("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@technopac.test' AND email NOT LIKE 'demo.%'").get().n;
  check('--remove takes the demo rows out and keeps the test accounts and the real enquiry', rm.status === 0 && left === '0/0/0/0/0/0' && accountsLeft >= 18 && !!db.prepare('SELECT id FROM leads WHERE id = ?').get(created.id), `${left} accounts=${accountsLeft}`);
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
