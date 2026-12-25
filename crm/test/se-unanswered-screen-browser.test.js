'use strict';

// 18 Dec 2026 - owner's correction "An unanswered call must not be considered successful customer contact" (item 3) and
// the wrong-number follow-up (item 4), checked on the screens the employees use (headless Chrome, isolated DB, fictional
// customers, nothing sent):
//   call card: "No answer" saves without a call-back time; the card says the stage stays and when the CRM will try again
//   My Enquiries: the stage stays "Assigned" and "Attempted - awaiting response (N tries)" shows under it
//   Super Admin: the "Next try after an unanswered call" setting; Team Tracker: attempts / reached / customers / call-backs
//   State Head > Overdue first contact: the enquiry age is shown
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-unanswered-screen', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let ws; let chrome; let server; let nextId = 0; const pending = new Map(); const problems = [];
const results = []; const J = JSON.stringify;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 700)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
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
  await ev('window.confirm=()=>true; window.open=()=>null; true');
  await soft("(()=>{const b=document.getElementById('tpBoot'); return !b || !b.offsetParent || getComputedStyle(b).display==='none'})()", 'loading screen gone', 20000);
}
// Opens a view by clicking the visible menu button for it, as the employee does.
const openView = async (view) => {
  const ok = await ev(`(()=>{const b=[...document.querySelectorAll('.nav-item[data-view="${view}"]')].find(x=>x.offsetParent); if(!b) return false; b.click(); return true})()`);
  if (!ok) return false;
  return soft(`document.getElementById('view-${view}').classList.contains('active')`, view, 15000);
};
const DAY = 86400000; const H = 3600000; const MIN = 60000; const iso = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SH = users.shKA; const SA = users.admin; const now = Date.now(); let n = 0;
  const sla = require('../services/lead-first-contact-sla');
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  tb.checkInToday(db, [SE]);
  const lead = (name, o = {}) => {
    n += 1; const id = `ENQ-UA-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka','assigned',?,?,4,?,'sales')`).run(id, name, `${name.split(' ')[0]} Foods (demo)`, `90000${40000 + n}`, `ua${n}@example.test`, SE, o.assigned || now - 10 * MIN, (o.assigned || now) - 2 * MIN);
    sla.startAssignmentCycle(id, SE, o.assigned || now - 10 * MIN); return id;
  };
  const fresh = lead('Anil Demo'); const old = lead('Bharat Demo', { assigned: now - 3 * DAY });
  sla.runSweep(now);
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);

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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  // ------------------------------------------------ call card: No answer, as the Sales Engineer
  await openAs(SE);
  await openView('enquiries'); await soft("document.querySelectorAll('#leadsBody tr').length>0", 'enquiry list', 15000);
  await ev(`window.openQuickCall('${fresh}'); true`);
  await waitFor(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus') && (document.getElementById('qqTitle')?.textContent||'').includes('Anil Demo')`, 'call card');
  await ev("(()=>{const s=document.getElementById('qqCallStatus'); s.value='not_connected'; s.dispatchEvent(new Event('change')); const d=document.getElementById('qqDisp'); d.value='rnr'; d.dispatchEvent(new Event('change')); return true})()");
  await waitFor("document.getElementById('qqDisp').value==='rnr'", 'outcome No answer');
  const label = await ev("document.querySelector('#qqCallbackBox label')?.innerText||''");
  await shot('U3-call-card-no-answer.png');
  check('call card: "No answer" shows the next try as optional - the CRM sets it', /optional/.test(label) && /CRM sets it/.test(label) && !/required/.test(label), label);
  await ev("document.getElementById('qqSaveCall').click(); true");
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='call'").get(fresh).n === 1, 'call saved', 20000);
  await soft("/next try/.test(document.getElementById('qqMsg')?.textContent||'')", 'saved message', 10000);
  const msg = await ev("document.getElementById('qqMsg')?.textContent||''");
  await shot('U3-call-card-saved.png');
  check('call card: after saving it says the enquiry stays at its stage, shows the contact status and when the CRM will try again', /stays at its stage/.test(msg) && /Attempted - awaiting response/.test(msg) && /The CRM set the next try for/.test(msg), msg);
  check('the stage really stayed "assigned" and a follow-up exists at the next try time', L(fresh).status === 'assigned' && Number(L(fresh).callback_at) > Date.now() && db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id=? AND status IN ('open','scheduled','overdue')").get(fresh).n === 1, J(L(fresh)));
  await ev('try{closeQuickCall()}catch(_){}; true'); await soft("document.getElementById('qqOverlay').hidden", 'card closed', 8000);

  // ------------------------------------------------ My Enquiries: the contact status under the stage
  await ev("(async()=>{ if (typeof loadLeads==='function') await loadLeads(); else if (typeof refresh==='function') await refresh(); return true})()").catch(() => false);
  await openView('dashboard').catch(() => false); await openView('enquiries');
  // The list shows what needs the engineer now; an enquiry whose next try is later is behind "Show follow-ups scheduled for later".
  await soft("!!document.getElementById('showScheduled')", 'show-later box', 10000);
  await ev("(()=>{const c=document.getElementById('showScheduled'); if(c && !c.checked){ c.click(); } return true})()");
  await soft(`!!document.querySelector('#leadsBody .contact-status-chip')`, 'contact status chip', 15000);
  const rowText = await ev(`(()=>{const tr=[...document.querySelectorAll('#leadsBody tr')].find(t=>t.innerText.includes('${fresh}')); return tr ? tr.innerText : ''})()`);
  const chip = await ev(`(()=>{const tr=[...document.querySelectorAll('#leadsBody tr')].find(t=>t.innerText.includes('${fresh}')); const c=tr&&tr.querySelector('.contact-status-chip'); return c ? c.innerText : ''})()`);
  await ev(`(()=>{const tr=[...document.querySelectorAll('#leadsBody tr')].find(t=>t.innerText.includes('${fresh}')); if(tr) tr.scrollIntoView({block:'center'}); return true})()`);
  await shot('U3-my-enquiries-attempted.png');
  check('My Enquiries: the stage still reads "Assigned" and "Attempted - awaiting response (1 try)" is shown under it', /Attempted - awaiting response \(1 try\)/.test(chip) && /assigned/i.test(rowText) && !/contacted/i.test(rowText.replace(chip, '')), J({ chip, rowText: rowText.slice(0, 300) }));

  // ------------------------------------------------ Super Admin: the setting and the Team Tracker counts
  await openAs(SA);
  const settingOk = await soft("!!document.getElementById('ar_naRetryHoursInput')", 'retry hours box', 15000);
  check('Super Admin: the "Next try after an unanswered call (hours)" box is on the Assignment rules form', settingOk === true);
  await soft("!!document.querySelector('[data-sac-work=\"dailytracker\"]')", 'Control Centre work list', 20000);
  await ev("(()=>{const l=document.getElementById('sacWorkList'); if(l) l.hidden=false; const c=document.querySelector('[data-sac-work=\"dailytracker\"]'); if(c){c.click(); return true} return false})()");
  const trOpen = await soft("document.getElementById('view-dailytracker').classList.contains('active')", 'tracker', 15000);
  if (trOpen) {
    await waitFor("!!document.getElementById('ttApply') && !!document.querySelector('#ttMember option')", 'team tracker filters', 20000);
    await ev(`(()=>{document.getElementById('ttFrom').value='${iso(now)}'; document.getElementById('ttTo').value='${iso(now)}'; document.getElementById('ttApply').click(); return true})()`);
    await soft("!!document.querySelector('[data-tt-contact]')", 'contact counts', 15000);
    const kpi = await ev("document.querySelector('[data-tt-contact]')?.innerText||''");
    const repRow = await ev(`document.querySelector('[data-tt-contact-row="${SE}"]')?.innerText||''`);
    await ev("document.querySelector('[data-tt-contact]')?.scrollIntoView({block:'center'}); true"); await shot('U3-team-tracker-counts.png');
    check('Team Tracker: call attempts, reached, customers and pending call-backs are shown, team and per engineer', /1 call attempts/.test(kpi) && /0 reached/.test(kpi) && /1 call-backs pending/.test(kpi) && /1 tries · 0 reached · 0 customers · 1 call-backs open/.test(repRow), J({ kpi, repRow }));
  } else check('Team Tracker opens for the Super Admin', false);

  // ------------------------------------------------ State Head: Overdue first contact shows the enquiry age
  await openAs(SH);
  let fcOpen = await openView('fcmon');
  if (!fcOpen) { await ev("document.getElementById('navFcmon')?.click(); true"); fcOpen = await soft("document.getElementById('view-fcmon').classList.contains('active')", 'fcmon', 10000); }
  if (fcOpen) {
    await soft(`(document.getElementById('fcmonRoot')?.innerText||'').includes('${old}')`, 'overdue row', 20000);
    const age = await ev(`(()=>{const tr=[...document.querySelectorAll('#fcmonRoot tr')].find(t=>t.innerText.includes('${old}')); const a=tr&&tr.querySelector('[data-enquiry-age]'); return a ? a.innerText : ''})()`);
    await ev(`(()=>{const tr=[...document.querySelectorAll('#fcmonRoot tr')].find(t=>t.innerText.includes('${old}')); if(tr) tr.scrollIntoView({block:'center'}); return true})()`); await shot('U4-state-head-enquiry-age.png');
    check('State Head > Overdue first contact: the overall enquiry age is shown (3 days)', /Enquiry age 3d/.test(age), age || J(await ev("(document.getElementById('fcmonRoot')?.innerText||'').slice(0,400)")));
  } else check('State Head opens "Overdue first contact"', false);

  const real = [...new Set(problems)].filter((p) => !/favicon|\/api\/geo|location/i.test(p));
  check('no page errors or refused requests on these screens', real.length === 0, J(real));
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
