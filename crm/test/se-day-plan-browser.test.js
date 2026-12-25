'use strict';

// 18 Dec 2026 - Sales Engineer Batch 4, what people see (headless Chrome, isolated DB, fictional customers, nothing sent):
// today's plan on My Day, "Do first" / "Automatic order", Start calling in plan order, quotation follow-up day in the call
// card, day summary after check-out, location question only at check-in, the manager's read-only plan, the Super Admin
// switches, and a 390 px wide phone.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-day-plan-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let ws; let chrome; let server; let nextId = 0; const pending = new Map(); const problems = [];
const results = []; const J = JSON.stringify;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 700)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 60000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(J(m.error))); else resolve(m.result); });
    ws.send(J({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, timeout = 30000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = typeof fn === 'string' ? await ev(fn) : await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(100); }
  throw new Error(`Timed out waiting for ${label}`);
}
const soft = (fn, label, timeout) => waitFor(fn, label, timeout).catch(() => false);
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR; if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
async function openAs(id) {
  await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(id), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true', 'CRM loaded', 60000);
  await soft("(()=>{const b=document.getElementById('tpBoot'); return !b || !b.offsetParent || getComputedStyle(b).display==='none'})()", 'loading screen gone', 20000);
  await ev('window.confirm=()=>true; window.open=()=>null; true');
}
const nav = async (view) => { await ev(`document.querySelector('#seNavList .nav-item[data-view="${view}"]').click(); true`); await waitFor(`document.getElementById('view-${view}').classList.contains('active')`, view); };
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, tier === 'sales_engineer' ? 'self_leads_only' : 'state_wise', state, state, Date.now()).lastInsertRowid);
const MIN = 60000; const H = 3600000; const DAY = 24 * H; const iso = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin; const SE = addUser('Priya Planner', 'dpb-se@technopac.test', 'sales_engineer', 'Karnataka'); const SH = addUser('Kiran Head', 'dpb-sh@technopac.test', 'state_head', 'Karnataka');
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake', 'se-day-plan']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  const now = Date.now(); let n = 0;
  const lead = (name, o = {}) => {
    n += 1; const id = `ENQ-DB-${n}`; const asg = o.assigned || now - 10 * MIN;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at,first_valid_contact_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,'sales',?,?,?)`).run(id, name, `${name.split(' ')[0]} Foods (demo)`, `90004${20000 + n}`, `dpb${n}@example.test`, o.status || 'assigned', SE, asg, asg - MIN, o.disposition || null, o.first || null, o.first || null);
    return id;
  };
  const task = (id, lid, due) => db.prepare("INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,status,notes,created_at,updated_at) VALUES (?,?,'Follow-up Call',?,?,?,'scheduled','Follow up: Interested',?,?)").run(id, lid, SE, iso(due), due, now - 5 * DAY, now - 5 * DAY);
  const talked = { status: 'contacted', disposition: 'interested_followup', first: now - 5 * DAY, assigned: now - 6 * DAY };
  const fresh = lead('Asha New'); // the first call of the day
  const carried = lead('Bina Carried', talked); task('TSK-DB-1', carried, now - 2 * DAY);
  const quoted = lead('Chitra Quoted', { ...talked, status: 'quoted' }); task('TSK-DB-2', quoted, now - DAY);
  db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,created_at,created_by,approval_status,total_amount,updated_at) VALUES ('QT-DB-1',?,'Filling Machine FM-200',500000,'sent',?,?,'none',590000,?)").run(quoted, now - 2 * DAY, SE, now - 2 * DAY);
  db.prepare("INSERT INTO quotation_sends (quotation_id,channel,sent_by,created_at,delivery_status,delivery_mode) VALUES ('QT-DB-1','Email',?,?,'shared_manually','manual')").run(SE, now - 2 * DAY);
  for (let i = 1; i <= 5; i += 1) task(`TSK-DB-X${i}`, lead(`Extra ${'ABCDE'[i - 1]} Customer`, talked), now - DAY - i * MIN);
  const site = lead('Dev Visit', talked); task('TSK-DB-3', site, now + 4 * DAY);
  db.prepare("INSERT INTO service_visits (id,lead_id,item,scheduled_date,owner_id,status,visit_type,diagnosis_notes,created_at) VALUES ('SV-DB-1',?,'Customer visit',?,?,'scheduled','sales_field','Needs: demo',?)").run(site, iso(now), SE, now - DAY);
  const wrong = lead('Esha Wrong', { ...talked, disposition: 'wrong_number' }); task('TSK-DB-4', wrong, now - DAY);
  const expected = require('../services/se-day-plan').nextQuotationCall(quoted, now, SE);
  server = await tb.startTestServer({ timeoutMs: 120000 });
  const asUser = (id, method, p, body) => fetch(`${server.baseUrl}/api${p}`, { method, headers: { Cookie: `tp_token=${tokenFor(id)}`, 'Content-Type': 'application/json' }, body: body && J(body) });
  await asUser(SA, 'PUT', '/attendance/location/settings', { enabled: true, interval_minutes: 5, retention_days: 30 });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs.find((t) => t.type === 'page'); }, 'Chrome', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const f = pending.get(m.id); pending.delete(m.id); f(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    // 428 = the server asking for the reason of a settings change (decision F, 21 Dec); the screen asks and sends it again,
    // which the saved values in checks 24-26 prove. Every other refused request still counts.
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window
  await cdp('Browser.grantPermissions', { origin: server.baseUrl, permissions: ['geolocation'] }).catch(() => {});
  await cdp('Emulation.setGeolocationOverride', { latitude: 12.97, longitude: 77.59, accuracy: 20 });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await openAs(SE);

  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  const order = () => ev("[...document.querySelectorAll('#sfPlan .dp-row')].map(r=>r.dataset.dpKey)");
  const rowTxt = (key) => ev(`(document.querySelector('#sfPlan [data-dp-key="${key}"]')||{}).innerText||''`);
  const press = (sel) => ev(`(()=>{const b=document.querySelector(${J(sel)}); if(!b) return false; b.click(); return true})()`);
  const locAsk = "!!document.querySelector('[data-loc-ask]')";

  // ---- 1. The plan on My Day, before check-in
  await waitFor("document.querySelectorAll('#sfPlan .dp-row').length>0", "today's plan");
  await sleep(3600); // the old question appeared 3 seconds after sign-in: a fixed wait is the only way to see that it stays away
  check('1 the location question does not appear after sign-in', !(await ev(locAsk)));
  const o1 = await order(); const head1 = await ev("document.querySelector('#sfPlan .dp-head p').innerText"); await shot('D1-plan-before-check-in.png');
  check('2 the new enquiry is first; the first 6 items are shown with "Show all 9"', o1[0] === `lead:${fresh}` && o1.length === 6 && /Show all 9/.test(await ev("document.getElementById('dpAll').innerText")), J(o1));
  check('3 the plan says how much there is and to check in first', /9 things to do/.test(head1) && /Check in to start/.test(head1), head1);
  check('4 a call missed on an earlier day is marked "Carried over since ..."', /Carried over since \d/.test(await rowTxt(`lead:${carried}`)), await rowTxt(`lead:${carried}`));
  check('4b a missed call comes with the call-backs, before the quotation and before the visit', o1.indexOf(`lead:${carried}`) === 1 && !o1.includes('visit:SV-DB-1') && /Call back/.test(await rowTxt(`lead:${carried}`)), J(o1));
  check('4c no time after office hours is shown', await ev("[...document.querySelectorAll('#sfPlan .dp-row')].every(r=>!/If time is left/.test(r.innerText) || !/\\d:\\d\\d/.test(r.querySelector('.dp-time').textContent))"), await ev("document.querySelector('#sfPlan').innerText"));
  check('5 the number Inside Sales is checking is not planned; it is under "Waiting for others"', !o1.includes(`lead:${wrong}`) && /Esha Wrong.*Inside Sales/s.test(await ev("document.querySelector('#sfPlan .dp-wait').textContent")));
  check('6 the work queue below is still complete, with its own filter', await ev(`document.querySelectorAll('#sfBoard .sf-queue [data-lead]').length>=10 && !!document.querySelector('#sfBoard .sf-queue [data-lead="${carried}"]')`));
  const place = await ev("(()=>{const y=(s)=>document.querySelector(s).getBoundingClientRect().top; return [y('#sfBoard .sf-cards'),y('#sfPlan'),y('#sfBoard .sf-queue')]})()");
  check('7 order on the page: cards, plan, work queue', place[0] < place[1] && place[1] < place[2], J(place));

  // ---- 2. Check-in: the question comes now, once
  // The visible control: the status menu in the top bar, "Active" (the check-in of a Sales Engineer).
  await press('#sldsPresencePillBtn'); await press('#sldsPresenceMenu [data-status="Active"]');
  const asked = await soft(locAsk, 'location question', 20000); await shot('D2-location-question.png');
  check('8 the location question appears right after check-in', asked === true && !!db.prepare('SELECT 1 FROM attendance WHERE user_id=? AND work_date=?').get(SE, iso(now)));
  await press('[data-loc-ask] button[data-a="0"]');
  check('9 after check-in the plan no longer asks to check in', await soft("!/Check in to start/.test(document.querySelector('#sfPlan .dp-head p').innerText)", 'plan refreshed', 12000));

  // ---- 3. Change the order for today
  await press('#dpAll');
  const due = db.prepare("SELECT due_date FROM tasks WHERE id='TSK-DB-2'").get().due_date;
  await press(`#sfPlan [data-dp-move="first"][data-key="lead:${quoted}"]`);
  const moved = await soft(async () => (await order())[0] === `lead:${quoted}`, 'moved first', 10000); await shot('D3-do-first.png');
  check('10 "Do first" puts the customer on top and says so', moved && /You put this first/.test(await rowTxt(`lead:${quoted}`)), J(await order()));
  check('11 the due date did not change', db.prepare("SELECT due_date FROM tasks WHERE id='TSK-DB-2'").get().due_date === due);
  await nav('tasks'); await waitFor("!!document.querySelector('#cfPage [data-cf=start]:not([disabled])')", 'start button');
  await press('#cfPage [data-cf=start]'); await waitFor("!document.getElementById('qqOverlay').hidden && document.getElementById('qqTitle')?.textContent.trim()", 'first customer');
  const t1 = await ev("document.getElementById('qqTitle').textContent");
  check('12 "Start calling" opens the customer that is first in the plan', /Chitra Quoted/.test(t1), t1);

  // ---- 4. Quotation follow-up day in the call card (this customer has a quotation that was sent two days ago)
  await waitFor("!!document.getElementById('qqCallStatus')", 'call form');
  await ev("(()=>{const s=document.getElementById('qqCallStatus'); s.value='connected'; s.dispatchEvent(new Event('change')); const d=document.getElementById('qqDisp'); d.value='followup'; d.dispatchEvent(new Event('change')); return true})()");
  const dayTxt = await soft("/day 5 after the quotation/.test((document.getElementById('qqCbAutoTxt')||{}).textContent||'') && document.getElementById('qqCbAutoTxt').textContent", 'quotation day', 10000); await shot('D4-quotation-day.png');
  check('13 "Follow up later" shows the next quotation follow-up day by itself', !!dayTxt, await ev("(document.getElementById('qqCbAutoTxt')||{}).textContent"));
  await ev("(()=>{document.querySelector('[data-fu-why^=Decision]').click(); const r=document.getElementById('qqRemarks'); r.value='Asked for two more days'; r.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('qqSaveCall').click(); return true})()");
  await soft(() => Number(L(quoted).callback_at) > now, 'call saved', 12000);
  check('14 the saved next call is that day', expected && iso(Number(L(quoted).callback_at)) === iso(expected.at), J({ saved: L(quoted).callback_at, expected, msg: await ev("(document.getElementById('qqMsg')||{}).textContent") }));
  await ev('try{closeQuickCall()}catch(_){}; true'); await soft("document.getElementById('qqOverlay').hidden", 'card closed', 8000); await ev("document.querySelector('#smdRunBar [data-run=stop]')?.click(); true");
  await nav('dashboard');
  check('15 the finished customer leaves the plan and is counted as done today', await soft(`!document.querySelector('#sfPlan [data-dp-key="lead:${quoted}"]') && /1 customer done today/.test(document.querySelector('#sfPlan .dp-head p').innerText)`, 'plan refreshed', 15000), await ev("document.querySelector('#sfPlan').innerText"));

  // ---- 5. Show all, the visit, back to the automatic order
  if (!(await ev("document.getElementById('dpAll')?.getAttribute('aria-expanded')==='true'"))) await press('#dpAll'); const all = await order();
  check('16 "Show all" shows everything, and the visit is planned with its travel time', all.length === 8 && /Visit/.test(await rowTxt('visit:SV-DB-1')) && /min travel/.test(await rowTxt('visit:SV-DB-1')), J(all));
  await press(`#sfPlan [data-dp-move="later"][data-key="lead:${fresh}"]`); await soft(async () => (await order())[0] !== `lead:${fresh}`, 'moved later', 10000);
  const sawLater = /You moved this to the end/.test(await rowTxt(`lead:${fresh}`));
  await press(`#sfPlan [data-dp-move="auto"][data-key="lead:${fresh}"]`);
  check('17 "Later today" and "Automatic order" both work', sawLater && await soft(async () => (await order())[0] === `lead:${fresh}`, 'automatic order', 10000));
  await press('#sfPlan [data-dp-open="visit:SV-DB-1"]');
  check('18 "Open visits" on a planned visit opens the visits screen', await soft("document.querySelector('.view.active').id!=='view-dashboard'", 'visits', 8000), await ev("document.querySelector('.view.active').id"));

  // ---- 5b. Screens that were out of date (19 Dec 2026): the plan after a saved call, the search, a design request just sent
  await nav('dashboard'); await waitFor("document.querySelectorAll('#sfPlan .dp-row').length>0", 'plan again');
  const firstCard = () => ev("document.querySelector('#sfBoard [data-card=new] .sf-card-n').textContent"); const n0 = await firstCard();
  await ev(`window.openQuickCall(${J(fresh)}); true`); await waitFor("!!document.getElementById('qqCallStatus')", 'call form');
  await ev("(()=>{const s=document.getElementById('qqCallStatus'); s.value='not_connected'; s.dispatchEvent(new Event('change')); const d=document.getElementById('qqDisp'); d.value='rnr'; d.dispatchEvent(new Event('change')); document.getElementById('qqSaveCall').click(); return true})()");
  await soft(() => L(fresh).disposition === 'rnr', 'unanswered call saved', 12000); await ev('try{closeQuickCall()}catch(_){}; true');
  check('18b after the customer window closes, the cards and the plan are up to date without leaving My Day', await soft(async () => Number(await firstCard()) === Number(n0) - 1 && !/Make the first call/.test(await rowTxt(`lead:${fresh}`)), 'My Day refreshed', 8000), J({ before: n0, after: await firstCard(), row: await rowTxt(`lead:${fresh}`) }));
  await ev("document.getElementById('seNavEnquiries').click(); true"); await waitFor("document.querySelector('.view.active').id==='view-enquiries'", 'enquiries');
  await ev("(()=>{const s=document.getElementById('leadSearch'); s.value='Chitra'; s.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('leadApplyFilters')?.click(); return true})()");
  check('18c a customer whose call-back is on a later day is found by a search', await soft("/Chitra Quoted/.test(document.getElementById('leadsTable').innerText)", 'found', 8000), await ev("document.getElementById('leadsTable').innerText.slice(0,300)"));
  await ev("document.getElementById('leadClearAll')?.click(); document.getElementById('seNavDesign').click(); true"); await waitFor("!!document.getElementById('drNew')", 'design page'); await press('#drNew');
  await ev(`(()=>{document.getElementById('drLead').value=${J(fresh)}; const n=document.getElementById('drNote'); n.value='Small space, 25 jars per minute'; n.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('drSubmit').click(); return true})()`);
  check('18d a design request just sent is in the list at once, with the confirmation', await soft("/Asha New/.test((document.querySelector('#drBody .sf-dr-item')||{}).innerText||'') && /Sent to/.test(document.getElementById('drBody').innerText)", 'design listed', 10000), await ev("document.getElementById('drBody').innerText.slice(0,300)"));
  await nav('dashboard');

  // ---- 6. Phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await nav('dashboard'); await sleep(500);
  await ev("document.getElementById('sfPlan').scrollIntoView(); true"); await shot('D5-phone-plan.png');
  const w = await ev("({s:document.documentElement.scrollWidth,c:document.documentElement.clientWidth,b:Math.max(...[...document.querySelectorAll('#sfPlan button')].map(b=>b.getBoundingClientRect().right)),h:Math.min(...[...document.querySelectorAll('#sfPlan button')].map(b=>b.getBoundingClientRect().height))})");
  check('19 phone (390 px): the plan fits and every button is at least 40 px high', w.s <= w.c + 2 && w.b <= w.c && w.h >= 40, J(w));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  // ---- 7. Check-out: the summary is already made
  // The visible control: log out, "Check out & log out (end my day)".
  const before = problems.length; await press('#logoutBtn'); await waitFor("document.getElementById('modalUnifiedLogoutConfirm')?.style.display==='flex'", 'log-out window'); await press('#btnLogoutCheckoutFirst');
  await soft("!!document.getElementById('dpDay')", 'day window', 20000); const dayWin = await ev("(document.getElementById('dpDay')||{}).innerText||''"); await shot('D6-your-day.png');
  check('20 after check-out "Your day" shows the counted work and what is carried over', /2 call attempts, 1 customer reached/.test(dayWin) && /Carried over/i.test(dayWin) && /no report to write/.test(dayWin), dayWin);
  await ev("document.getElementById('dpNote').value='Chitra wants a demo on Monday'; document.getElementById('dpDayDone').click(); true");
  await soft("!document.getElementById('dpDay')", 'window closed', 8000);
  check('20b closing "Your day" signs the person out', await soft("fetch('/api/auth/me').then((r)=>r.status===401)", 'signed out', 15000));
  for (let i = problems.length - 1; i >= before; i -= 1) if (problems[i].startsWith('401 ')) problems.splice(i, 1); // signed out: the refusals are expected
  check('21 the optional note is saved with the summary', (db.prepare('SELECT note FROM se_day_summaries WHERE user_id=?').get(SE) || {}).note === 'Chitra wants a demo on Monday');

  // ---- 8. The State Head sees the plan, read-only
  await openAs(SH); await ev("window.shxOpen('workforce', { tab: 'team' }); true");
  await waitFor(`!!document.querySelector('[data-dayplan="${SE}"]')`, "manager's button", 20000); await press(`[data-dayplan="${SE}"]`);
  await waitFor("document.querySelectorAll('#dpMember .dp-row').length>0", 'plan window'); const mgr = await ev("({t:document.getElementById('dpMember').innerText, b:[...document.querySelectorAll('#dpMember button')].map(b=>b.innerText.trim())})"); await shot('D7-manager-plan.png');
  // 19 Dec 2026: the check used to name "Asha New". She has a no-answer call by now, and its retry is later today on a
  // working day but the next working day on a Saturday evening, so the check failed by the clock alone. It now compares
  // the window with the server's own plan for that engineer at this moment: every planned customer must be shown.
  const srvPlan = require('../services/se-day-plan').plan(db.prepare('SELECT * FROM users WHERE id = ?').get(SE), Date.now());
  const missing = (srvPlan.items || []).map((i) => i.customer).filter((c) => !mgr.t.includes(c));
  check('22 the State Head opens the plan of a Sales Engineer with the note and every planned customer; only View, Put first and Close', /Priya Planner/.test(mgr.t) && (srvPlan.items || []).length > 0 && !missing.length && /Chitra wants a demo/.test(mgr.t) && mgr.b.every((x) => ['View', 'Put first', 'Close'].includes(x)) && mgr.b.includes('Put first'), J({ missing, planned: (srvPlan.items || []).length, mgr }));
  await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); true"); check('23 Escape closes the window', !(await ev("!!document.getElementById('dpMember')")));

  // ---- 9. Super Admin switches
  await openAs(SA); await ev("document.getElementById('navAdmin').click(); true"); await waitFor("document.querySelector('.view.active')?.id==='view-admin'", 'Setup');
  await ev("switchSetupPanel('setup-panel-salesrules'); true"); await waitFor("document.getElementById('qfCallbackDays').value!==''", 'quotation rules');
  const q0 = await ev("document.getElementById('qfLaterDays').value"); await ev("document.getElementById('qfLaterDays').value='4, 9'; document.getElementById('saveQuotationFollowupBtn').click(); true");
  const rules = async (p) => (await (await asUser(SA, 'GET', p)).json()).rules;
  check('24 Setup shows the later quotation call days (5, 10) and saves a change', q0 === '5, 10' && await soft(async () => J((await rules('/settings/quotation-followup')).later_call_days) === '[4,9]', 'saved', 10000), q0);
  await ev("(()=>{const p=document.getElementById('opsRulesCard').closest('[id^=setup-panel]'); if(p) switchSetupPanel(p.id); document.getElementById('opsRulesCard').scrollIntoView(); return true})()");
  await soft("document.getElementById('orSeTeamTime').value==='19:00' && document.getElementById('orSePlan').checked", 'rules loaded', 12000); await shot('D8-super-admin-rules.png');
  const r0 = await ev("[document.getElementById('orSePlan').checked,document.getElementById('orSeTeamTime').value].join()");
  await ev("document.getElementById('orSePlan').checked=false; document.getElementById('orSeTeamTime').value='20:15'; document.getElementById('orSave').click(); true");
  const r1 = await soft(async () => { const r = await rules('/settings/ops-rules'); return r.se_auto_day_plan === false && r.se_team_summary_time === '20:15'; }, 'rules saved', 10000);
  check('25 Operations rules: day plan on and 19:00 by default; both can be changed', r0 === 'true,19:00' && r1, r0);
  await openAs(SE); await waitFor("document.querySelectorAll('#sfBoard .sf-queue [data-lead]').length>0", 'work queue');
  check('26 switched off: My Day shows the work queue without a plan', await soft("document.getElementById('sfPlan').hidden && !document.querySelector('#sfPlan .dp')", 'no plan', 10000));

  // ---- 10. 19 Dec 2026: the order form starts with the terms of the quotation; notices without a label show their title only
  require('../services/salesman-discount-rule').ensureColumns(); tb.checkInToday(db, SE); // the person checked out in part 8
  await openAs(SE);
  const terms = async () => { await ev("cache.quotations=[]; openWinQuoteModal('QT-DB-1'); true"); await soft("document.getElementById('modalWinQuote').classList.contains('active')", 'order form', 10000); await sleep(400); return ev("(()=>{const s=document.getElementById('wq_payment_terms_preset'); return s.value+'|'+s.options[s.selectedIndex].textContent})()"); };
  const t0 = await terms();
  db.prepare("UPDATE quotations SET status='accepted', payment_plan=? WHERE id='QT-DB-1'").run(J([{ stage: 'advance', label: 'Advance with the purchase order', pct: 50 }, { stage: 'before_dispatch', label: 'Before dispatch', pct: 50 }]));
  const t1b = await terms(); await shot('D9-order-terms.png');
  check('28 the order form starts with the terms of the quotation, not a fixed 30/70', t0 === '|Standard terms printed on the quotation' && t1b === '|As agreed: 50% Advance with the purchase order, 50% Before dispatch', `${t0} / ${t1b}`);
  await ev("window.__t=[]; (()=>{const o=window.toast||toast; window.toast=(m,k)=>{window.__t.push(String(m)); return o(m,k)}})(); document.getElementById('wq_po_number').value='PO-DB-1'; submitWinQuoteModal(); true");
  const ord = await soft(() => db.prepare("SELECT id, payment_terms FROM orders WHERE quote_id='QT-DB-1'").get(), 'order', 20000);
  check('29 the order keeps the agreed terms', ord && ord.payment_terms === '50% advance with the purchase order, 50% before dispatch', `${J(ord)} ${await ev("JSON.stringify([window.__t, currentUser.availability_status])")}`);
  await soft("!document.getElementById('modalWinQuote').classList.contains('active')", 'order form closed', 15000);
  await ev(`openOrderPayments('${ord && ord.id}'); true`);
  await soft("document.getElementById('colPayError')", 'payment window', 10000);
  check('30 the payment window has no empty red box', await ev("(()=>{const e=document.getElementById('colPayError'); return !!e && getComputedStyle(e).display==='none'})()"));
  require('../routes/notifications').insertNotification('visit_reminder', 0, { entity_id: 'dpb-x', lead_id: quoted, user_id: SE, due_at: null, title: 'Reminder: visit today', message: 'Demo' });
  await openAs(SE); await ev("document.querySelector('[data-view=alerts]').click(); true").catch(() => {});
  const nt = await soft("[...document.querySelectorAll('.notif-row .title')].map(x=>x.textContent.trim()).find(x=>/Reminder: visit today/.test(x))", 'notice', 12000);
  check('31 a notice shows plain words, never an internal code', nt === 'Reminder: visit today', nt);

  const bad = [...new Set(problems)].filter((x) => !/favicon|\/api\/geo/.test(x));
  check('27 no page errors and no refused requests', bad.length === 0, J(bad));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ }
  try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
