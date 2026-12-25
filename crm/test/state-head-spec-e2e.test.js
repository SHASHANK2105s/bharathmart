'use strict';

/**
 * State Head end-to-end acceptance against spec 2.3 (isolated DB / server, realistic Karnataka data + a Tamil Nadu
 * control set): every permission (view enquiries / customers / dealers / employees; assign and reassign; monitor
 * response times, follow-ups, quotations, conversions, targets; pending / high-value / lost; approve within authority;
 * visits, expenses, service escalations; reports; reassign when absent or left) and every restriction (other states,
 * base prices / settings, discounts beyond authority), then the new screen pieces in headless Chrome.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
// Month-to-date figures: a stable clock in the middle of the month (test/_clock.js), so the seeded days stay in it.
tb.setup({ name: 'state-head-spec-e2e', isolate: true, stableMonthClock: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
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
  const SH = users.shKA; const RAJ = users.rajesh; const SEK = users.seKA; const SE_TN = users.priya; const now = Date.now(); const DAYMS = 86400000;
  const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10); const month = today.slice(0, 7);
  const yesterday = new Date(now + 5.5 * 3600000 - DAYMS).toISOString().slice(0, 10);
  const LEFT = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Former Sales Engineer', 'left.se@technopac.test', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 0, 0, ?)`).run(now).lastInsertRowid;
  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,assigned_at,sla_deadline,first_contacted_at,disposition) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  L.run('E2E-1', 'Ravi', 'Kaveri Foods', '9845700001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'contacted', RAJ, now - 6 * DAYMS, now - 6 * DAYMS, now - 6 * DAYMS + 4 * 3600000, now - 6 * DAYMS + 3600000, null);
  L.run('E2E-2', 'Suma', 'Sri Lakshmi Industries', '9845700002', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Filling Machine', 'assigned', RAJ, now - 2 * DAYMS, now - 2 * DAYMS, now - DAYMS, null, null);
  L.run('E2E-3', 'Anil', 'Hubli Agro', '9845700003', 'Karnataka', 'Hubli', 'Karnataka', 'JustDial', 'Labeling Machine', 'assigned', LEFT, now - 3 * DAYMS, now - 3 * DAYMS, now + DAYMS, null, null);
  L.run('E2E-4', 'Kiran', 'Global Packs', '9845700004', 'Karnataka', 'Mangaluru', 'Karnataka', 'Website', 'Carton Sealing Machine', 'new', null, now - DAYMS, null, null, null, null);
  L.run('E2E-5', 'Mohan', 'Lost Co', '9845700005', 'Karnataka', 'Bengaluru', 'Karnataka', 'Referral', 'Pouch Packing Machine', 'lost', SEK, now - 5 * DAYMS, now - 5 * DAYMS, null, now - 5 * DAYMS, 'price_too_high');
  L.run('E2E-6', 'Gopal', 'GreenTech Industries', '9845700006', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'won', SEK, now - 8 * DAYMS, now - 8 * DAYMS, null, now - 8 * DAYMS, null);
  L.run('E2E-TN', 'Chennai', 'Chennai Foods', '9845700099', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'Pouch Packing Machine', 'assigned', SE_TN, now - DAYMS, now - DAYMS, null, null, null);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status) VALUES ('ORD-E2E-6','E2E-6','Pouch Packing Machine','600000',?,'confirmed')").run(now - 2 * DAYMS);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-E2E-1','E2E-2','Follow-up Call',?,?,'open',?)").run(RAJ, yesterday, now);
  db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, gps_lat, gps_lng, created_at) VALUES ('E2E-1', ?, 'visit', 'Demo at customer site', 12.97, 77.59, ?), ('E2E-1', ?, 'call', 'Discussed quotation', NULL, NULL, ?)").run(RAJ, now - 3600000, RAJ, now - 2 * 3600000);
  db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES ('EXP-E2E-1', ?, ?, 'Travel', 1500, 'Visit to Hubli', 'pending', ?)").run(SEK, today, now);
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, days_count, status, applied_at) VALUES (?, 'Casual', ?, ?, 1, 'approved', ?)").run(RAJ, today, today, now);
  db.prepare('INSERT INTO user_targets (user_id, month, target_revenue, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(SEK, month, 2000000, now, now);
  db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id IN (?, ?)').run(RAJ, SEK);
  db.prepare("INSERT INTO dealers (id, name, contact_person, phone, state, branch, status, created_at) VALUES ('DLR-E2E-K','Shree Traders','Rajesh','9845700101','Karnataka','Karnataka','active',?), ('DLR-E2E-T','Chennai Dealers','Ravi','9845700109','Tamil Nadu','Tamil Nadu','active',?)").run(now, now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  // 3 Dec 2026: State Head assignment is a Super Admin-granted exception (off by default); this suite covers the screen with it granted.
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), SH);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const sh = (m, p, b) => json(m, p, b, SH);
  const mkQ = async (lead, price, disc) => (await json('POST', '/api/quotations', { lead_id: lead, item: 'Pouch Packing Machine', discount_pct: disc, discount_reason: 'Competitor offer', items: [{ item_name: 'Pouch Packing Machine', quantity: 1, unit_price: price }], valid_till: now + 30 * DAYMS }, SEK)).body;
  db.prepare("UPDATE leads SET owner_id = ? WHERE id = 'E2E-1'").run(SEK); // the quoting engineer owns the enquiry while quoting
  const q1 = await mkQ('E2E-1', 500000, 6);       // within State Head authority
  const q2 = await mkQ('E2E-1', 5000000, 6);      // high value -> routed above the State Head by the configured policy
  db.prepare("UPDATE leads SET owner_id = ? WHERE id = 'E2E-1'").run(RAJ);
  db.prepare("UPDATE quotations SET status = 'rejected', customer_response = 'Price too high' WHERE id = ?").run(q2.id === undefined ? '' : q2.id);
  const q3 = await mkQ('E2E-2', 300000, 2);       // a later quotation to stay pending / open
  db.prepare("UPDATE quotations SET status = 'viewed', customer_response = 'Viewed' WHERE id = ?").run(q3.id);

  // ---- 1. View state-wise enquiries, customers, dealers and employees
  const enq = (await sh('GET', '/api/state-head/enquiries?from=2026-01-01')).body;
  const cus = (await sh('GET', '/api/state-head/lists/customers')).body;
  const dls = (await sh('GET', '/api/dealers')).body;
  const team = (await sh('GET', '/api/state-head/lists/team')).body;
  const st = Object.fromEntries((team.items || []).map((r) => [r.name, r.status]));
  check('2.3 view: Karnataka enquiries (6), customers (6) and dealers (1) only - nothing from Tamil Nadu', enq.total === 6 && cus.total === 6 && Array.isArray(dls) && dls.length === 1 && !JSON.stringify([enq, cus, dls]).includes('Chennai'), `${enq.total} ${cus.total} ${dls.length}`);
  check('2.3 view employees: the team shows who is on leave today and who has left', st['Rajesh Kumar'] === 'On leave' && st['Former Sales Engineer'] === 'Inactive' && team.kpis.unavailable_with_work === 2, JSON.stringify(st));

  // ---- 8. Reassign leads when employees are absent or leave
  const unav = (await sh('GET', '/api/state-head/enquiries?scope=open&owner_unavailable=1&per_page=50')).body;
  const unavIds = unav.items.map((x) => x.id).sort();
  check('2.3 absent / left: "owners on leave or inactive" lists exactly their open enquiries (E2E-1, E2E-2 on leave; E2E-3 left)', JSON.stringify(unavIds) === '["E2E-1","E2E-2","E2E-3"]', unavIds.join(','));

  // ---- 2. Assign and reassign between branches and sales teams
  tb.checkInToday(db, [SEK]); // 11 Dec 2026 rule: an enquiry is assigned only to an engineer who is checked in, and with a reason
  const a1 = await sh('POST', '/api/leads/E2E-4/assign', { owner_id: SEK, reason: 'Owner on leave (test)' });
  const a2 = await sh('POST', '/api/leads/E2E-3/assign', { owner_id: SEK, reason: 'Former employee (test)' });
  const hist = db.prepare("SELECT COUNT(*) AS n FROM assignment_history WHERE lead_id IN ('E2E-3','E2E-4')").get().n;
  check('2.3 assign / reassign: an unassigned enquiry and one left by a former employee are reassigned, with history', a1.status === 200 && a2.status === 200 && Number(db.prepare("SELECT owner_id FROM leads WHERE id='E2E-3'").get().owner_id) === Number(SEK) && hist >= 2, `${a1.status} ${a2.status} history=${hist} ${JSON.stringify([a1.body, a2.body]).slice(0, 400)}`);
  const aTN = await sh('POST', '/api/leads/E2E-TN/assign', { owner_id: SEK, reason: 'Out of state (test)' });
  check('2.3 restriction: reassigning a Tamil Nadu enquiry is refused', aTN.status === 403 || aTN.status === 404, `${aTN.status}`);

  // ---- 3. Monitor response times, follow-ups, quotations, conversions and targets
  const e2 = (await sh('GET', '/api/state-head/enquiries?from=2026-01-01&search=E2E-2')).body.items[0];
  const fu = (await sh('GET', '/api/state-head/lists/followups')).body;
  const resp = (await sh('GET', '/api/state-head/lists/reports?key=response&from=2026-01-01')).body;
  const tg = (await sh('GET', '/api/state-head/lists/targets')).body;
  const sek = tg.items.find((x) => x.id === SEK);
  check('2.3 monitor: SLA status (E2E-2 overdue, never contacted), overdue follow-up, response-time report, conversion and target vs achievement', e2.sla === 'overdue' && fu.tabs.overdue === 1 && resp.rows.length >= 2 && enq.conversion.total >= 0 && sek.target === 2000000 && sek.achievement === 600000 && sek.completion_pct === 30, `${e2.sla} ${fu.tabs.overdue} ${resp.rows.length} ${JSON.stringify(sek)}`);

  // ---- 4. Pending quotations, high-value opportunities, lost leads
  const qa = (await sh('GET', '/api/quotation-approvals?from=2026-01-01')).body;
  const hv = qa.high_value_threshold;
  check('2.3 quotations: pending approvals listed; High Value uses the active policy threshold (or says none); Lost lists the rejected quote', qa.counts.pending >= 1 && (hv ? qa.counts.high_value >= 1 : qa.counts.high_value === 0) && qa.counts.lost === 1, `pending=${qa.counts.pending} hv=${hv} high=${qa.counts.high_value} lost=${qa.counts.lost}`);
  const lostEnq = (await sh('GET', '/api/state-head/enquiries?from=2026-01-01&tab=lost')).body;
  const lostRep = (await sh('GET', '/api/state-head/lists/reports?key=lost&from=2026-01-01')).body;
  check('2.3 lost leads: the Lost tab and the Lost Leads Analysis (reason recorded) agree', lostEnq.total === 1 && lostRep.rows.length === 1 && lostRep.rows[0][1] === 1, `${lostEnq.total} ${JSON.stringify(lostRep.rows)}`);

  // ---- 5. Approve discounts within the configured authority (and not beyond)
  const ok = await sh('POST', `/api/quotations/${q1.id}/discount-decision`, { action: 'approved', reason: 'Within my authority' });
  db.prepare("UPDATE quotations SET status = 'draft', approval_status = 'pending' WHERE id = ?").run(q2.id);
  const beyond = await sh('POST', `/api/quotations/${q2.id}/discount-decision`, { action: 'approved', reason: 'Trying to approve' });
  check('2.3 approvals: a discount within the State Head authority is approved; one routed above them is refused', ok.status === 200 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q1.id).approval_status === 'approved' && beyond.status >= 400 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q2.id).approval_status === 'pending', `${ok.status} ${beyond.status} ${beyond.body && beyond.body.error}`);

  // ---- 6. Monitor customer visits, expenses and service escalations
  const vi = (await sh('GET', '/api/state-head/lists/visits')).body;
  const ex = (await sh('GET', `/api/expenses?from_date=${today}&to_date=${today}`)).body;
  const exOk = await sh('PATCH', '/api/expenses/EXP-E2E-1/status', { status: 'approved', notes: 'ok' });
  const svc = await sh('GET', '/api/state-head/lists/reports?key=service&from=2026-01-01');
  check('2.3 monitor visits (1, with GPS), expenses (claim listed and approved) and service escalations (report available)', vi.total === 1 && vi.kpis.with_gps === 1 && Array.isArray(ex) && ex.some((x) => x.id === 'EXP-E2E-1') && exOk.status === 200 && svc.status === 200, `${vi.total} ${ex.length} ${exOk.status} ${svc.status}`);

  // ---- 7. State-wise sales and employee performance reports
  const reports = (await sh('GET', '/api/state-head/lists/reports')).body.reports;
  const sales = (await sh('GET', '/api/state-head/lists/reports?key=sales&from=2026-01-01')).body;
  const perf = (await sh('GET', '/api/state-head/lists/reports?key=performance&from=2026-01-01')).body;
  const forecast = (await sh('GET', '/api/state-head/lists/reports?key=forecast&from=2026-01-01')).body;
  check('2.3 reports: 11 reports (3 Dec 2026: + Customer City); State-wise Sales has the Karnataka order (6,00,000); Employee Performance per Sales Engineer; Forecast pipeline from open quotes', reports.length === 11 && sales.rows.some((r) => r[2] === 600000) && perf.rows.length >= 2 && forecast.rows.length >= 1, `${reports.length} ${JSON.stringify(sales.rows)} ${forecast.rows.map((r) => r[0])}`);

  // ---- Restrictions
  const wide = (await sh('GET', '/api/state-head/enquiries?state=Tamil%20Nadu')).body;
  const tnLead = await sh('GET', '/api/leads/E2E-TN');
  check('2.3 restriction: no other state (state switch ignored, Tamil Nadu enquiry not readable)', wide.state === 'Karnataka' && (tnLead.status === 403 || tnLead.status === 404), `${wide.state} ${tnLead.status}`);
  const price = await sh('POST', '/api/settings/price-list', { product_name: 'X', base_price: 1 });
  const sla = await sh('PATCH', '/api/settings/sla-hours', { default: 1 });
  const pol = await sh('POST', '/api/settings/discount-policies', { tier: 'sales_engineer', max_discount_pct: 50 });
  check('2.3 restriction: base prices, SLA settings and discount policies cannot be changed by a State Head', [price, sla, pol].every((r) => r.status === 403), [price, sla, pol].map((r) => r.status).join(' '));

  // ---------------- screens (the new pieces)
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1600,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  { const clock = tb.browserClockScript(); if (clock) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: clock }); }
  const nav = (label) => evaluate(`[...document.querySelectorAll('#shdNav .shd-nav-item')].find((b) => b.textContent.trim() === '${label}').click(); true`);
  db.prepare("UPDATE leads SET owner_id = ? WHERE id = 'E2E-3'").run(LEFT); // put one enquiry back with the former employee for the screen check

  await openAs(SH);
  const head = await evaluate(`(() => { const h = document.querySelector('.slds-global-header').getBoundingClientRect(); const r = document.querySelector('.slds-nav-rail').getBoundingClientRect(); return { headerLeft: Math.round(h.left), railTop: Math.round(r.top), headerH: Math.round(h.height), launcher: getComputedStyle(document.getElementById('sldsAppLauncherBtn')).display }; })()`);
  check('screen: header spans the full width and the menu starts below it (mockup alignment); launcher hidden', head.headerLeft === 0 && head.railTop >= head.headerH - 1 && head.launcher === 'none', JSON.stringify(head));
  await nav('Enquiries'); await waitFor(() => evaluate(`document.querySelectorAll('#sheMain tbody tr').length >= 1`), 'enquiries', 25000);
  check('screen: Enquiries shows SLA Status and Next Action columns with an Overdue SLA', await evaluate(`[...document.querySelectorAll('#sheMain thead th')].some((t) => /SLA Status/.test(t.textContent)) && [...document.querySelectorAll('#sheMain thead th')].some((t) => /Next Action/.test(t.textContent)) && /Overdue/.test(document.getElementById('sheMain').textContent)`));
  await evaluate(`document.getElementById('sheAssign').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('shx_unavailable')`), 'assign', 20000);
  await evaluate(`(() => { const c = document.getElementById('shx_unavailable'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#shxBody tr[data-id]').length === 3`), 'unavailable filter', 15000);
  check('screen: Assign "Only owners on leave or inactive" shows the 3 enquiries with On leave / Inactive tags', await evaluate(`/On leave today/.test(document.getElementById('shxBody').textContent) && /Inactive \\/ left/.test(document.getElementById('shxBody').textContent)`));
  await nav('Workforce'); await waitFor(() => evaluate(`!!document.querySelector('[data-wf="team"]')`), 'workforce', 20000);
  await evaluate(`document.querySelector('[data-wf="team"]').click(); true`);
  await waitFor(() => evaluate(`/On leave/.test(document.getElementById('shxBody').textContent) && !!document.getElementById('shxGoAssign')`), 'team tab', 20000);
  check('screen: Workforce > Team shows today\'s status and a "Reassign them" prompt', true);
  await nav('Quotations'); await waitFor(() => evaluate(`document.querySelectorAll('.shq-tab').length === 8`), 'quotations', 25000);
  check('screen: Quotations has High Value and Lost tabs (the lost quote was put back to pending above, so Lost shows 0 here)', await evaluate(`[...document.querySelectorAll('.shq-tab')].map((t) => t.textContent).join('|').includes('High Value') && [...document.querySelectorAll('.shq-tab')].map((t) => t.textContent).join('|').includes('Lost (')`));
  await nav('Reports'); await waitFor(() => evaluate(`document.querySelectorAll('#shxBody [data-report]').length === 11`), 'reports', 20000);
  check('screen: Reports lists 11 reports', true);
  check('screen: no console errors or refused requests across the journey', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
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
