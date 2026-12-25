'use strict';

/**
 * UI/UX pass (17 Oct 2026), headless Chrome over CDP:
 *  1. My Day is the one list of calls and follow-ups: callbacks on my own leads appear next to
 *     follow-up tasks (no duplicate when a task already covers that lead and day), and Home's
 *     "Calls Due Today" equals My Day's count of calls due today.
 *  2. The bell count equals the "Needs your attention" count on the Notifications page.
 *  3. Enquiries says in plain words how many later-callback leads are hidden, and "Show them" works.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'my-day-unified-browser', isolate: true });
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
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const istDate = (ts) => new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10);
const istTime = (ts) => new Date(ts + 5.5 * 3600000).toISOString().slice(11, 16);

async function run() {
  const se = users.rajesh; const other = users.seKA;
  const now = Date.now(); const day = 86400000;
  const soon = now + 5 * 60000; // still today unless the run starts in the last 5 minutes of the IST day
  const lead = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,callback_at,created_at)
    VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','contacted',?,?,?)`);
  lead.run('ENQ-MD-A', 'Callback Today', 'A Foods', '9876599601', se, now - 10 * 60000, now - 3 * day); // due now (today)
  lead.run('ENQ-MD-B', 'Callback Yesterday', 'B Foods', '9876599602', se, now - day, now - 4 * day);     // overdue
  lead.run('ENQ-MD-C', 'Callback Tomorrow', 'C Foods', '9876599603', se, now + day, now - 2 * day);       // later: hidden on Enquiries
  lead.run('ENQ-MD-D', 'Task And Callback', 'D Foods', '9876599604', se, soon, now - 2 * day);           // task covers it: no duplicate
  lead.run('ENQ-MD-E', 'Task Only', 'E Foods', '9876599605', se, null, now - 2 * day);
  lead.run('ENQ-MD-X', 'Other Engineer', 'X Foods', '9876599606', other, now - 10 * 60000, now - day);  // not mine
  // An SLA-breached new lead so the bell has something to count.
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,assigned_at,sla_hours,sla_deadline,created_at) VALUES ('ENQ-MD-S','SLA Breach','S Foods','9876599607','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?,1,?,?)").run(se, now - 5 * 3600000, now - 4 * 3600000, now - 5 * 3600000);
  const insertResponse = db.prepare(`INSERT INTO lead_actions (lead_id,user_id,type,notes,communication_at,created_at,customer_response,response_remarks,response_status,response_assignee_id)
    VALUES (?,?,'call',?,?,?, ?,?,'awaiting_action',?)`);
  insertResponse.run('ENQ-MD-A',se,'Asked a technical question.',now,now,'technical_clarification','Can this machine use three phase power?',se);
  insertResponse.run('ENQ-MD-E',se,'Customer requested a quotation.',now,now,'wants_quotation','Prepare the discussed configuration.',se);
  db.prepare(`INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at) VALUES ('QT-MD-REPLY','ENQ-MD-A','Packing Machine','100000','sent',?,?)`).run(se,now-day);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  for (const id of ['ENQ-MD-D', 'ENQ-MD-E']) {
    const t = await json('POST', '/api/tasks', { lead_id: id, type: 'Call', due_date: istDate(soon), due_time: istTime(soon), notes: `Call ${id}` }, se);
    if (![200, 201].includes(t.status)) throw new Error(`task ${id}: ${t.status} ${JSON.stringify(t.body)}`);
  }
  db.prepare(`INSERT INTO tasks (id,lead_id,type,owner_id,status,completed_at,completed_by,created_at,outcome)
    VALUES ('TSK-MD-COMP','ENQ-MD-A','Customer meeting',?,'completed',?,?,?,'Requirement confirmed')`).run(se, now, se, now);
  db.prepare(`INSERT INTO service_visits (id,lead_id,scheduled_date,owner_id,status,visit_type,purpose,check_out_at,created_at)
    VALUES ('SV-MD-COMP','ENQ-MD-A',?,?,'completed','sales_field','Machine demonstration',?,?)`).run(istDate(now), se, now, now);
  db.prepare(`INSERT INTO quotation_sends (quotation_id,channel,sent_by,created_at,delivery_status)
    VALUES ('QT-MD-REPLY','WhatsApp',?,?,'sent')`).run(se, now);
  const myWork = await json('GET','/api/leads/my-work',null,se);
  check('My Work API returns pending customer responses, quotation prep requests and sent quotes awaiting a reply', myWork.status===200
    && myWork.body.customer_responses_pending?.some((r)=>r.customer_response==='technical_clarification'&&r.lead_id==='ENQ-MD-A')
    && myWork.body.quotations_to_prepare?.some((r)=>r.customer_response==='wants_quotation'&&r.lead_id==='ENQ-MD-E')
    && myWork.body.quotations_awaiting_customer_response?.some((q)=>q.id==='QT-MD-REPLY'), JSON.stringify({status:myWork.status, error:myWork.body?.error,
      responses:myWork.body?.customer_responses_pending?.length, prepare:myWork.body?.quotations_to_prepare?.length, quoteReplies:myWork.body?.quotations_awaiting_customer_response?.map((q)=>q.id)}));
  check('My Work completed-today summary uses only the signed-in engineer’s visible activity records', myWork.status === 200
    && Array.isArray(myWork.body.completed_today)
    && myWork.body.completed_today.some((a) => a.lead_id === 'ENQ-MD-A' && a.record_type === 'activity' && a.activity_type === 'call' && a.title === 'call logged')
    && myWork.body.completed_today.some((a) => a.record_type === 'task' && a.id === 'TSK-MD-COMP')
    && myWork.body.completed_today.some((a) => a.record_type === 'visit' && a.id === 'SV-MD-COMP')
    && myWork.body.completed_today.some((a) => a.record_type === 'quotation' && a.quotation_id === 'QT-MD-REPLY')
    && !myWork.body.completed_today.some((a) => a.lead_id === 'ENQ-MD-X'), JSON.stringify({ completed: myWork.body?.completed_today?.length,
      own: myWork.body?.completed_today?.filter((a) => a.lead_id === 'ENQ-MD-A').length, otherEngineerVisible: myWork.body?.completed_today?.some((a) => a.lead_id === 'ENQ-MD-X') }));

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
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && document.body.classList.contains("se-workspace")'), 'SE workspace loaded', 20000);
  await new Promise((r) => setTimeout(r, 2000));

  // 1. Home and My Day agree.
  const homeCalls = await evaluate(`document.getElementById('seKpiValCallsDue')?.textContent.trim()`);
  await evaluate(`document.getElementById('seNavTasks').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-tasks'`), 'My Day view');
  await evaluate(`switchTaskTab ? switchTaskTab('all') : null`);
  await new Promise((r) => setTimeout(r, 500));
  const myDay = JSON.parse(await evaluate(`JSON.stringify({
    today: document.getElementById('taskTabTodayCount')?.textContent.trim(),
    overdue: document.getElementById('taskTabOverdueCount')?.textContent.trim(),
    rows: [...document.querySelectorAll('#tasksBody tr')].map((tr) => tr.innerText.replace(/\\s+/g, ' ')),
    callsDue: myCallsDueTodayCount(),
  })`));
  const rowFor = (needle) => myDay.rows.filter((r) => r.includes(needle));
  // 26 Oct 2026 (owner): an enquiry assigned to me and never called (S) is a call due now and is listed as 'New enquiry'.
  check('Home "Calls Due Today" = 4 = My Day calls due today (callback A + call tasks D and E + uncalled new enquiry S)', homeCalls === '4' && myDay.callsDue === 4 && myDay.today === '4' && rowFor('SLA Breach').length === 1 && /New enquiry/.test(rowFor('SLA Breach')[0]), `home=${homeCalls} shared=${myDay.callsDue} myDayToday=${myDay.today}`);
  check('My Day lists the callback on my lead as a "Callback" row with Call and Open', rowFor('Callback Today').length === 1 && /Callback/.test(rowFor('Callback Today')[0]) && /Call/.test(rowFor('Callback Today')[0]) && /Open/.test(rowFor('Callback Today')[0]), JSON.stringify(rowFor('Callback Today')));
  check('yesterday\'s callback is listed as overdue, not as due today', myDay.overdue === '1' && rowFor('Callback Yesterday').length === 1 && /Overdue/.test(rowFor('Callback Yesterday')[0]), `overdue=${myDay.overdue} row=${JSON.stringify(rowFor('Callback Yesterday'))}`);
  check('a lead with both a task and a callback today appears once (no duplicate)', rowFor('Task And Callback').length === 1, `rows=${rowFor('Task And Callback').length}`);
  check('another engineer\'s callback is not in my My Day', rowFor('Other Engineer').length === 0, '');
  // Simple My Day (18 Nov 2026): the "To call now" tab = due today + late, from the same shared list; one card per item,
  // each with Log call; the Late group holds yesterday's callback.
  const smd = JSON.parse(await evaluate(`(() => { const t0 = todayISO(); const open = buildMyDayItems().filter(isTaskActive);
    return JSON.stringify({ tab: document.querySelector('.smd-tab.on')?.textContent.trim(), cards: document.querySelectorAll('.smd-card').length,
      logs: document.querySelectorAll('.smd-card [data-smd="log"]').length, due: open.filter((x) => x.due_date && x.due_date <= t0).length,
      lateTxt: document.querySelector('.smd-step[data-step="late"]')?.innerText || '', plan: [...document.querySelectorAll('.smd-plan-l')].map((x) => x.textContent).join('|') }); })()`));
  // 9 Dec 2026 (owner): add a visible quotation follow-up work card to the daily plan as well as its detailed tab.
  check('simple My Day: "To call now" shows every due and late customer once, each with Log call, and the plan includes quotation follow-ups; yesterday\'s callback is overdue',
    /To call now/.test(smd.tab || '') && smd.cards === smd.due && smd.logs === smd.cards && smd.cards >= 5 && /Callback Yesterday/i.test(smd.lateTxt) && smd.plan === "All calls|New enquiries|Follow-ups|Payment follow-ups|Quotation follow-ups", JSON.stringify({ ...smd, lateTxt: smd.lateTxt.slice(0, 120) }));

  // 9 Dec 2026: My Day quotations are scheduled work, not the whole "awaiting reply" pipeline.
  await evaluate(`(() => { const d = todayISO(); const at = (day) => Date.parse(day + 'T00:15:00+05:30');
    window._myWork = window._myWork || {};
    window._myWork.quotations_awaiting_followup = [
      { id: 'QT-TODAY', lead_id: 'ENQ-MD-A', lead_name: 'Today quote', quote_no: 'QT-TODAY', status: 'sent', next_followup_at: Math.floor(at(d) / 1000) },
      { id: 'QT-YESTERDAY', lead_id: 'ENQ-MD-B', lead_name: 'Yesterday quote', quote_no: 'QT-YESTERDAY', status: 'sent', next_followup_at: at(todayISO(-1)) },
      { id: 'QT-TOMORROW', lead_id: 'ENQ-MD-C', lead_name: 'Tomorrow quote', quote_no: 'QT-TOMORROW', status: 'viewed', next_followup_at: at(todayISO(1)) },
      { id: 'QT-UNSCHEDULED', lead_id: 'ENQ-MD-D', lead_name: 'Unscheduled quote', quote_no: 'QT-UNSCHEDULED', status: 'sent', next_followup_at: null },
      { id: 'QT-DRAFT', lead_id: 'ENQ-MD-E', lead_name: 'Draft quote', quote_no: 'QT-DRAFT', status: 'draft', next_followup_at: at(d) },
    ]; window.renderSeMyDay(); })()`);
  const quoteTab = await evaluate(`(() => { const b = document.querySelector('.smd-tab[data-tab="quotations"]'); return b && b.textContent.replace(/\\s+/g, ' ').trim(); })()`);
  check('quotation follow-up tab counts only quotations scheduled for today', /1$/.test(quoteTab || ''), quoteTab || 'tab missing');
  await evaluate(`document.querySelector('.smd-tab[data-tab="quotations"]').click()`);
  const quoteView = JSON.parse(await evaluate(`JSON.stringify({
    cards: document.querySelectorAll('#smdBox .smd-ribbon .smd-rc').length,
    selected: document.querySelector('.smd-ribbon [data-filt="quote"]')?.getAttribute('aria-selected'),
    rows: [...document.querySelectorAll('#smdBox .smd-card')].map((x) => x.innerText),
    heading: document.querySelector('#smdBox .smd-focus-head h3')?.innerText,
  })`));
  check('opening quotation follow-ups keeps all five pipeline cards visible and shows only today\'s scheduled quotation',
    quoteView.cards === 5 && quoteView.selected === 'true' && quoteView.rows.length === 1 && /Today quote/.test(quoteView.rows[0]) && !/Yesterday quote|Tomorrow quote|Unscheduled quote|Draft quote/.test(quoteView.rows.join(' ')) && /scheduled today/i.test(quoteView.heading || ''), JSON.stringify(quoteView));
  await evaluate(`document.querySelector('#smdBox .smd-ribbon [data-filt="quote"]').click()`);
  const quoteCardClick = await evaluate(`document.querySelectorAll('#smdBox .smd-ribbon .smd-rc').length === 5 && document.querySelector('.smd-tab[data-tab="quotations"]')?.getAttribute('aria-selected') === 'true'`);
  check('clicking the quotation pipeline card keeps the pipeline visible and opens the scheduled-today queue', quoteCardClick, '');
  const machinePick = JSON.parse(await evaluate(`(() => {
    const lead = cache.leads.find((l) => l.id === 'ENQ-MD-A'); if (lead) lead.machine_type = 'VFFS';
    window.seMachinePaint(); const select = document.getElementById('smtMyDaySelect');
    if (!select || ![...select.options].some((o) => o.value === 'VFFS')) return JSON.stringify({missing: true});
    select.value = 'VFFS'; select.dispatchEvent(new Event('change', {bubbles: true}));
    return JSON.stringify({filter: window._seMachineFilter, selected: document.getElementById('smtMyDaySelect')?.value,
      quoteCount: document.querySelectorAll('#smdBox .smd-card').length,
      todayQuote: [...document.querySelectorAll('#smdBox .smd-card')].some((x) => x.innerText.includes('Today quote')),
      cards: document.querySelectorAll('#smdBox .smd-ribbon .smd-rc').length,
      help: document.querySelector('#smtMyDay .smt-filter-help')?.innerText});
  })()`));
  check('machine dropdown filters My Day immediately and keeps the quotation queue available',
    machinePick.filter === 'VFFS' && machinePick.selected === 'VFFS' && machinePick.quoteCount === 1 && machinePick.todayQuote && machinePick.cards === 5 && /Showing only VFFS work/.test(machinePick.help || ''), JSON.stringify(machinePick));
  const machineReset = await evaluate(`(() => { const s = document.getElementById('smtMyDaySelect'); if (!s) return false; s.value = ''; s.dispatchEvent(new Event('change', {bubbles: true})); return window._seMachineFilter === '' && document.getElementById('smtMyDaySelect')?.value === '' && document.querySelectorAll('#smdBox .smd-card').length === 1; })()`);
  check('All machines clears the machine filter and restores the same scheduled quote', machineReset, '');

  await evaluate(`(() => {
    window._myWork.customer_responses_pending=[{id:9001,lead_id:'ENQ-MD-A',lead_name:'Callback Today',customer_response:'technical_clarification',response_remarks:'Confirm three phase power',response_status:'awaiting_action',machine_type:'VFFS'}];
    window._myWork.quotations_awaiting_customer_response=[{id:9002,lead_id:'ENQ-MD-A',lead_name:'Callback Today',quote_no:'QT-MD-REPLY',status:'sent',machine_type:'VFFS'}];
    window.renderSeMyDay();
  })()`);
  const responseTab = await evaluate(`document.querySelector('.smd-tab[data-tab="responses"]')?.textContent.replace(/\\s+/g,' ').trim()`);
  check('My Day adds a Customer responses tab when responses or sent quotations need action', /Customer responses 2/.test(responseTab || ''), responseTab || 'tab missing');
  await evaluate(`document.querySelector('.smd-tab[data-tab="responses"]')?.click()`);
  const responseCards = await evaluate(`JSON.stringify({ text:document.querySelector('#smdBox .smd-body')?.innerText||'', buttons:[...document.querySelectorAll('#smdBox .smd-main')].map(b=>b.textContent.trim()) })`);
  const responseView = JSON.parse(responseCards || '{}');
  check('My Day response queue provides direct actions for technical responses and quotation replies', /Confirm three phase power/.test(responseView.text) && /QT-MD-REPLY/.test(responseView.text) && responseView.buttons.includes('Review response') && responseView.buttons.includes('Review quote'), JSON.stringify(responseView));
  await evaluate(`(() => { window._myWork.completed_today=[{id:71,lead_id:'ENQ-MD-A',lead_name:'Callback Today · A Foods',record_type:'activity',title:'Call logged',detail:'Customer confirmed three phase power',completed_at:Date.now(),machine_type:'VFFS'}]; window.renderSeMyDay(); document.querySelector('.smd-tab[data-tab="completed"]')?.click(); })()`);
  const completedView = JSON.parse(await evaluate(`JSON.stringify({ heading:document.querySelector('#smdBox .smd-focus-head h3')?.innerText||'', text:document.querySelector('#smdBox .smd-body')?.innerText||'', button:document.querySelector('#smdBox [data-completed]')?.textContent.trim()||'' })`));
  check('My Day Completed today tab shows a real linked activity in a plain, readable timeline', /Work you completed today 1/.test(completedView.heading)
    && /Callback Today/.test(completedView.text) && /three phase power/.test(completedView.text) && completedView.button === 'Open enquiry', JSON.stringify(completedView));

  // 2. Bell = "Needs your attention".
  await evaluate(`document.getElementById('sldsNotifBtn').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-alerts'`), 'notifications view');
  await waitFor(() => evaluate(`(document.getElementById('alertCountPill')?.textContent || '') !== ''`), 'alert count', 8000).catch(() => {});
  const bell = JSON.parse(await evaluate(`JSON.stringify({
    badge: document.getElementById('sldsHeaderNotifBadge')?.textContent.trim(),
    pill: document.getElementById('alertCountPill')?.textContent.trim(),
    rows: document.querySelectorAll('#alertList .alert-row').length,
    firstHeading: document.querySelector('#view-alerts .card h3')?.innerText.trim(),
    title: document.getElementById('sldsNotifBtn')?.title,
  })`));
  check('the bell badge equals the "Needs your attention" count and rows, which come first on the page',
    Number(bell.badge || 0) > 0 && Number(bell.badge) === Number(bell.pill || 0) && Number(bell.pill || 0) === bell.rows && /^Needs your attention/.test(bell.firstHeading) && /unread notification|needs? your attention/.test(bell.title || ''),
    JSON.stringify(bell));

  // 3. Enquiries notice for hidden later callbacks.
  await evaluate(`document.getElementById('seNavEnquiries').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-enquiries'`), 'enquiries view');
  const notice = await waitFor(() => evaluate(`(() => { const n = document.getElementById('leadsScheduledNotice'); return n && n.style.display !== 'none' ? n.innerText.replace(/\\s+/g, ' ') : ''; })()`), 'scheduled notice', 8000).catch(() => '');
  const hiddenNow = await evaluate(`![...document.querySelectorAll('#leadsBody tr')].some((tr) => tr.textContent.includes('ENQ-MD-C'))`);
  // C (tomorrow), D and E (creating a Call follow-up also sets the lead's callback, a few minutes ahead).
  check('Enquiries says "3 enquiries have a callback later" (C, D, E) and they are hidden', /3 enquiries have a callback later/.test(notice) && hiddenNow, `notice="${notice}" hidden=${hiddenNow}`);
  await evaluate(`document.querySelector('#leadsScheduledNotice button').click()`);
  await waitFor(() => evaluate(`[...document.querySelectorAll('#leadsBody tr')].some((tr) => tr.textContent.includes('ENQ-MD-C'))`), 'scheduled lead shown', 8000).catch(() => {});
  const shown = JSON.parse(await evaluate(`JSON.stringify({ c: [...document.querySelectorAll('#leadsBody tr')].some((tr) => tr.textContent.includes('ENQ-MD-C')), noticeHidden: document.getElementById('leadsScheduledNotice').style.display === 'none' })`));
  check('"Show them" reveals the hidden enquiries and the notice goes away', shown.c && shown.noticeHidden, JSON.stringify(shown));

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
