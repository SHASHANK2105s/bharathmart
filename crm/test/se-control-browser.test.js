'use strict';

// 19 Dec 2026 - Controls over the Sales Engineer panel, what people see (headless Chrome, isolated DB, fictional customers,
// nothing sent): State Head puts a customer first and sends a note, the engineer sees it, Branch Head, Sales Manager lands
// on the own panel, Super Admin rules, IT health without customer data, phone width.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-control-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
  const SA = users.admin; const SM = addUser('Manoj Manager', 'scb-sm@technopac.test', 'sales_manager', 'Karnataka'); const SE = addUser('Priya Planner', 'scb-se@technopac.test', 'sales_engineer', 'Karnataka');
  const SH = addUser('Kiran Head', 'scb-sh@technopac.test', 'state_head', 'Karnataka'); const BH = addUser('Bhavna Branch', 'scb-bh@technopac.test', 'branch_head', 'Karnataka'); const IT = addUser('Isha IT', 'scb-it@technopac.test', 'crm_admin', 'Karnataka');
  db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(SM, SE); db.prepare("UPDATE users SET access_scope = 'team_wise' WHERE id = ?").run(SM); db.prepare("UPDATE users SET access_scope = 'branch_wise' WHERE id = ?").run(BH);
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake', 'se-day-plan']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  const now = Date.now(); let n = 0;
  const lead = (name) => { n += 1; const id = `ENQ-CB-${n}`; db.prepare(`INSERT INTO leads (id,name,company,phone,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type) VALUES (?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka','assigned',?,?,4,?,'sales')`).run(id, name, `${name} Foods`, `90005${20000 + n}`, SE, now - (9 - n) * MIN, now - (9 - n) * MIN); return id; };
  const L = ['Asha New', 'Bina New', 'Chitra New'].map(lead); tb.checkInToday(db, [SE]);
  db.prepare("INSERT INTO lead_actions (lead_id,user_id,type,notes,disposition,created_at) VALUES (?,?,'call','x','no_answer',?)").run(L[0], SE, now - MIN);
  server = await tb.startTestServer({ timeoutMs: 120000 });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,1000', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs.find((t) => t.type === 'page'); }, 'Chrome', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const f = pending.get(m.id); pending.delete(m.id); f(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Browser.grantPermissions', { origin: server.baseUrl, permissions: ['geolocation'] }).catch(() => {});
  await cdp('Emulation.setGeolocationOverride', { latitude: 12.97, longitude: 77.59, accuracy: 20 });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const press = (sel) => ev(`(()=>{const b=document.querySelector(${J(sel)}); if(!b) return false; b.click(); return true})()`);
  const text = (sel) => ev(`(document.querySelector(${J(sel)})||{}).innerText||''`);
  const row = `.sec-row[data-sec-id="${SE}"]`;
  const tall = () => ev("Math.max(...[...document.querySelectorAll('.sec-row')].map(r=>r.offsetHeight))"); // a stretched button once made rows a screen high

  // ---- 1. State Head
  await openAs(SH); await ev("window.shxOpen('workforce', { tab: 'team' }); true"); await waitFor("document.querySelector('[data-wf=engineers]')", 'workforce tabs'); await press('[data-wf=engineers]');
  await waitFor(`document.querySelector(${J(row)})`, 'the engineer', 20000); let t = await text(row); await shot('C1-state-head.png');
  check('1 the State Head sees who works, what is left and what customers answered', /Priya Planner/.test(t) && /Working/.test(t) && /still to do/.test(t) && /1 call/.test(t) && /No answer/i.test(t), t);
  check('2 rows stay compact', await tall() < 160, await tall());
  await press(`${row} [data-dayplan]`); const key = `lead:${L[2]}`; await waitFor(`document.querySelector('#dpMember [data-dp-ask="${key}"]')`, 'plan'); await press(`#dpMember [data-dp-ask="${key}"]`);
  await press('[data-dp-askform] [type=submit]'); check('3 a customer is put first only with a reason', await soft("/reason/i.test(document.querySelector('[data-dp-askform] .sf-err').textContent)", 'refusal', 8000));
  await ev("document.getElementById('dpWhy').value='They decide today'; true"); await press('[data-dp-askform] [type=submit]');
  check('4 then it is the first in the plan', await soft(`document.querySelector('#dpMember .dp-row').dataset.dpKey===${J(key)} && !!document.querySelector('#dpMember [data-dp-back]')`, 'first', 10000)); await shot('C2-put-first.png');
  await press('#dpMember [data-dp-view]'); check('5 View opens the enquiry with its reassign and remark tabs', await soft("document.querySelector('dialog[open]') && /Chitra New/.test(document.querySelector('dialog[open]').innerText)", 'enquiry', 12000)); await shot('C3-view.png');
  await ev("document.querySelector('dialog[open]')?.close(); true"); await press('#dpMember [data-dp-close]');
  await press(`${row} [data-sec-note]`); await waitFor("document.getElementById('secNoteText')", 'note'); await ev("document.getElementById('secNoteText').value='Please finish the first calls before lunch'; true"); await press('#secNoteSend');
  check('6 a note is sent and the window closes', await soft("!document.getElementById('secNote')", 'sent', 8000) && !!db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND message LIKE 'Please finish%'").get(SE));
  await press('[data-sec-period=week]'); check('7 the period can be changed', await soft("document.querySelector('[data-sec-period=week]').classList.contains('on')", 'week', 8000));

  // ---- 2. The engineer
  await openAs(SE); await waitFor("document.querySelectorAll('#sfPlan .dp-row').length>0 && !!document.querySelector('.shell.se-workspace') && !document.getElementById('tpBoot')?.offsetParent && !document.getElementById('tpBoot')?.getClientRects().length", "today's plan"); t = await text('#sfPlan .dp-row'); await shot('C4-engineer.png');
  check('8 the Sales Engineer sees who asked and why', /Chitra New/.test(t) && /Kiran Head asks: first: They decide today/.test(t), t);
  check('9 and cannot move that customer down', !(await ev("!!document.querySelector('#sfPlan .dp-row [data-dp-move]') && document.querySelector('#sfPlan .dp-row').contains(document.querySelector('#sfPlan .dp-row [data-dp-move]'))")));
  check('10 one filled button: the next customer', await ev("(()=>{const c=[...document.querySelectorAll('#sfPlan .dp-row .sf-btn')].map(b=>getComputedStyle(b).backgroundColor); return c[0]==='rgb(29, 78, 216)' && c.slice(1).every(x=>x==='rgb(255, 255, 255)')})()"), await ev("[...document.querySelectorAll('#sfPlan .dp-row')].map(r=>r.className+':'+[...r.querySelectorAll('.sf-btn')].map(b=>b.className+'='+getComputedStyle(b).backgroundColor).join(',')).join(' | ')"));

  // ---- 3. Branch Head, Sales Manager
  await openAs(BH); await ev("window.shxOpen('workforce', { tab: 'engineers' }); true"); check('11 the Branch Head has the same screen', await soft(`document.querySelector(${J(row)})`, 'branch', 20000));
  await openAs(SM); check('12 the Sales Manager signs in to the own panel, not to Marketing', await soft("document.querySelector('.view.active')?.id==='view-statepanel' && !!document.querySelector('#smTabs [data-tab=engineers]')", 'panel', 20000), await ev("document.querySelector('.view.active')?.id"));
  await press('#smTabs [data-tab=engineers]'); check('13 with a Sales Engineers tab', await soft(`document.querySelector(${J(row)})`, 'team', 15000)); await shot('C5-sales-manager.png');

  // ---- 4. Super Admin
  await openAs(SA); await ev("sessionStorage.setItem('tp.sac', JSON.stringify({section:'panels',panel:'2-6',ps:'today',tab:{}})); true"); await cdp('Page.reload'); await waitFor('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true', 'CRM loaded', 60000); await press('#navSaConsole');
  await waitFor(`document.querySelector(${J(row)})`, 'all states', 25000); await press('[data-sec-rules] summary'); await waitFor("document.querySelector('[data-k=se_manager_priority]')", 'rules'); await shot('C6-super-admin.png');
  await press('[data-k=se_manager_priority]'); await press('[data-sec-rules] [data-save]'); await waitFor("document.getElementById('sacReasonText')", 'reason'); await ev("document.getElementById('sacReasonText').value='Only I decide the order for now'; document.getElementById('sacReasonForm').requestSubmit(); true");
  check('14 the Super Admin changes a rule, with a reason', await soft(() => require('../services/ops-rules').getRules().se_manager_priority === false, 'saved', 10000));
  await openAs(SH); await ev("window.shxOpen('workforce', { tab: 'engineers' }); true"); await waitFor(`document.querySelector(${J(row)})`, 'again', 20000); await press(`${row} [data-dayplan]`); await waitFor("document.querySelectorAll('#dpMember .dp-row').length>0", 'plan');
  check('15 the State Head then only views the plan', !(await ev("!!document.querySelector('#dpMember [data-dp-ask], #dpMember [data-dp-back]')")));

  // ---- 5. IT
  await openAs(IT); await waitFor("document.querySelector('.it-admin-tab-btn[data-tab=sepanel]')", 'IT tabs', 20000); await press('.it-admin-tab-btn[data-tab=sepanel]'); await waitFor("document.querySelector('#itAdminContent .sec-figs')", 'IT check', 15000); t = await text('#itAdminContent'); await shot('C7-it.png');
  check('16 IT sees whether the panel works, without customers', /Day plans/.test(t) && /Automatic jobs/.test(t) && !/New Foods|Asha New|Chitra New|ENQ-/.test(t), t);

  // ---- 6. Phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await openAs(SH); await ev("window.shxOpen('workforce', { tab: 'engineers' }); true"); await waitFor(`document.querySelector(${J(row)})`, 'phone', 20000); await shot('C8-phone.png');
  check('17 on a phone nothing runs off the side', await ev("[...document.querySelectorAll('.sec *')].every(e=>e.getBoundingClientRect().right<=392)"));
  const bad = [...new Set(problems)].filter((x) => !/favicon|\/api\/geo/.test(x) && !/^400 \/api\/se-control/.test(x));
  check('18 no page errors and no refused requests', bad.length === 0, J(bad));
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
