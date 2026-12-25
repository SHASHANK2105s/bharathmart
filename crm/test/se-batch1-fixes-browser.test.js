'use strict';

// 18 Dec 2026 - Sales Engineer Batch 1, what the employee sees (headless Chrome, isolated DB, fictional customers, nothing
// sent): B1 call results that could not be saved, B2/B3 no stage buttons, B4 lost reason must be chosen, B5 honest e-mail
// text, B6 "All on track" only when nobody is late, B7 one "Start calling" runs the whole list, B14 automatic dates skip
// days off, B16 all missing boxes marked, B17 the real approver is named, B18 filters cleared, B19 small display faults,
// B20 the calls cards keep their numbers; plus the D4 notice and a 390 px wide phone layout.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-batch1-fixes-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let ws; let chrome; let server; let nextId = 0; const pending = new Map(); const problems = [];
const results = []; const J = JSON.stringify;
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 600)}` : ''}`); }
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
const soft = (fn, label, timeout) => waitFor(fn, label, timeout).catch(() => false); // the check that follows reports what was found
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
}
const nav = async (view) => { await ev(`document.querySelector('#seNavList .nav-item[data-view="${view}"]').click(); true`); await waitFor(`document.getElementById('view-${view}').classList.contains('active')`, view); };
const DAY = 86400000; const H = 3600000; const iso = (ms) => new Date(ms + 5.5 * H).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const now = Date.now(); let n = 0;
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  tb.checkInToday(db, [SE]);
  const lead = (name, o = {}) => {
    n += 1; const id = `ENQ-BB-${n}`; const asg = o.assigned || now - 10 * 60000;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at,first_valid_contact_at,callback_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,'sales',?,?,?,?)`).run(id, name, `${name.split(' ')[0]} Foods (demo)`, o.phone === undefined ? `90000${20000 + n}` : o.phone, `buyer${n}@example.test`,
      o.status || 'assigned', SE, asg, asg - 60000, o.disposition || null, o.first || null, o.first || null, o.callback || null);
    return id;
  };
  const task = (id, lid, due, type = 'Follow-up Call') => db.prepare("INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,status,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,'scheduled','Follow up: Interested',?,?)").run(id, lid, type, SE, iso(due), due, now - DAY, now - DAY);
  const tech = lead('Asha Technical'); const price = lead('Bina Price'); const inter = lead('Chitra Interested'); const lost = lead('Dev Lost');
  lead('Esha Late', { assigned: now - 26 * H }); const mail = lead('Farid MailOnly', { phone: '' });
  const talked = { status: 'contacted', disposition: 'interested', first: now - 2 * DAY, assigned: now - 3 * DAY };
  const fu = lead('Gopal Followup', talked); task('TSK-BB-1', fu, now - DAY);
  const fu2 = lead('Hema Followup', talked); task('TSK-BB-2', fu2, now + 60000);
  const wrong = lead('Indu Wrong', { disposition: 'wrong_number' });
  lead('Jaya Scheduled', { ...talked, callback: now + 3 * DAY }); lead('Kiran Scheduled', { ...talked, callback: now + 4 * DAY });
  const won = lead('Lata Payment', { ...talked, status: 'won' });
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,total_amount,stage,order_date,confirmation_status,dispatch_status) VALUES ('ORD-BB-1',?,'Filling Machine','300000',354000,'Order Received',?,'confirmed','pending')").run(won, now - 5 * DAY);
  task('TSK-BB-3', won, now + 60000, 'Payment Follow-up Call');
  require('../services/collections').ensureSchema();
  db.prepare("INSERT INTO order_payment_plan (order_id,seq,label,amount,due_type,due_date,created_at) VALUES ('ORD-BB-1',1,'Advance',100000,'date',?,?)").run(now + 60000, now - 5 * DAY);
  // The two days an automatic date would normally use are company holidays: the CRM must skip them (and Sundays).
  for (const d of [1, 2]) db.prepare("INSERT INTO company_events (title,event_date,is_corporate_holiday,created_at) VALUES ('Demo holiday',?,1,?)").run(iso(now + d * DAY), now);
  db.prepare("INSERT INTO product_price_list (product_code,product_name,category,transaction_type,base_selling_price,purchase_cost,min_margin_pct,gst_pct,unit,is_active,created_at) VALUES ('BB-M','Demo Filling Machine','Packaging','machine_quotation',400000,0,15,18,'Nos',1,?)").run(now);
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
  await openAs(SE);

  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  const calls = (id) => db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='call'").get(id).n;
  const card = async (id) => { await ev(`window.openQuickCall('${id}'); true`); await waitFor(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus') && (document.getElementById('qqTitle')?.textContent||'').includes(${J(L(id).name)})`, `call card ${id}`); };
  const pick = async (status, key) => {
    await ev(`(()=>{const s=document.getElementById('qqCallStatus'); s.value='${status}'; s.dispatchEvent(new Event('change')); const d=document.getElementById('qqDisp'); d.value='${key}'; d.dispatchEvent(new Event('change')); return true})()`);
    await waitFor(`document.getElementById('qqDisp').value==='${key}' && !!document.getElementById('qqSaveCall')`, `outcome ${key}`);
  };
  const set = (id, v) => ev(`(()=>{const e=document.getElementById('${id}'); if(!e) return false; e.value=${J(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true})()`);
  const save = () => ev("document.getElementById('qqSaveCall').click(); true");
  const said = () => ev("(document.getElementById('qqMsg')||{}).textContent||''");
  const close = async () => { await ev('try{closeQuickCall()}catch(_){}; true'); await soft("document.getElementById('qqOverlay').hidden", 'card closed', 8000); };

  // ------------------------------------------------ B6, B19 before any call: the late line and the machine buttons
  await nav('enquiries'); await waitFor("document.querySelectorAll('#leadsBody tr').length>0", 'enquiry list');
  await soft("/late: call now|All on track/.test(document.getElementById('view-enquiries').innerText)", 'queue line', 10000);
  const line = await ev("(document.getElementById('view-enquiries').innerText.match(/[^\\n]*(late: call now|All on track)[^\\n]*/)||[''])[0]");
  await soft("(()=>{const b=document.getElementById('tpBoot'); return !b || !b.offsetParent || getComputedStyle(b).display==='none'})()", 'loading screen gone', 20000); await sleep(800);
  await shot('B06-my-enquiries-late-line.png');
  check('B6 My Enquiries says how many customers are late, not "All on track"', /2 late: call now/.test(line), line);
  const chipJs = "Number((document.querySelector('#view-enquiries .smt-chip[data-mt=\"\"] b')||{}).textContent)";
  await soft(`${chipJs}>0`, 'machine buttons', 10000); const idsJs = "new Set([...document.querySelectorAll('#leadsBody [data-quick-lead]')].map(x=>x.dataset.quickLead)).size";
  await soft(`${chipJs}===${idsJs}`, 'list drawn', 10000); // the list may still be redrawing when the buttons are ready
  const chip = await ev(chipJs); const ids = await ev(idsJs);
  check('B19 machine button "All" counts the same customers as the list', chip > 0 && chip === ids, J({ chip, ids }));
  await ev("(()=>{const c=document.getElementById('showScheduled'); c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true})); return true})()");
  check('B19 with "scheduled for later" ticked the button counts those two customers too', await soft(`${chipJs}===${chip + 2}`, 'two more', 8000), await ev(chipJs));

  // ------------------------------------------------ B18 filters, B20 cards
  await ev("(()=>{const c=document.getElementById('leadSearch'); c.value='Asha'; c.dispatchEvent(new Event('input',{bubbles:true})); c.dispatchEvent(new Event('change',{bubbles:true})); return true})()");
  await nav('tasks'); await waitFor("document.querySelectorAll('#cfPage tbody tr[data-lead]').length>0", 'calls table');
  check('B18 leaving My Enquiries clears its search and filters', await ev("document.getElementById('leadSearch').value==='' && !document.getElementById('showScheduled').checked"));
  const kpis = () => ev("Object.fromEntries([...document.querySelectorAll('#cfPage .cf-kpi')].map(k=>[k.dataset.cfTab,Number(k.querySelector('.cf-kpi-n').textContent)]))");
  const k0 = await kpis(); await shot('B20-calls-before.png');
  await ev("document.querySelector('#cfPage .cf-kpi[data-cf-tab=\"followup\"]').click(); true");
  const k1 = await kpis(); const rows1 = await ev("document.querySelectorAll('#cfPage tbody tr[data-lead]').length"); await shot('B20-calls-followups-pressed.png');
  check('B20 pressing the card "Follow-ups" keeps the numbers on the other cards', J(k0) === J(k1) && k0.fresh > 0 && k0.payment > 0 && rows1 === k1.followup, J({ k0, k1, rows1 }));
  await ev("(()=>{const s=document.querySelector('#cfPage [data-cf-f=status]'); s.value='overdue'; s.dispatchEvent(new Event('change',{bubbles:true})); return true})()");
  await nav('orders'); await nav('tasks'); await soft(async () => J(await kpis()) === J(k0), 'full list again', 10000); const k2 = await kpis();
  check('B18/B20 leaving Calls & Follow-ups and coming back shows the full list again', J(k2) === J(k0) && await ev("document.querySelector('#cfPage [data-cf-f=status]').value==='open'"), J({ k0, k2 }));
  const rowTxt = (id) => ev(`(document.querySelector('#cfPage tr[data-lead="${id}"]')||{}).innerText||''`);
  const tw = await rowTxt(wrong); const tm = await rowTxt(mail);
  check('D4/B19 the calls list shows "Number being verified" and "E-mail only" instead of a Call button', /Number being verified/.test(tw) && /E-mail only/.test(tm) && !/Call Customer/.test(tw + tm), J({ tw, tm }));

  // ------------------------------------------------ My Day: button words
  await nav('dashboard'); await waitFor(`!!document.querySelector('#view-dashboard [data-lead="${mail}"]')`, 'work queue');
  const btn = (id) => ev(`[...document.querySelectorAll('#view-dashboard [data-lead="${id}"]')].map(b=>b.innerText.trim()).join('|')`);
  const mailBtn = await btn(mail); const wrongBtn = await btn(wrong); await shot('B19-my-day.png');
  check('B19 an e-mail-only customer has "Write e-mail", not "Call customer"; a number being verified has "View"', /Write e-mail/.test(mailBtn) && !/Call/.test(mailBtn) && /View/.test(wrongBtn), J({ mailBtn, wrongBtn }));

  // ------------------------------------------------ B1 + B14: three results saved with the date the CRM set
  const okDay = (d) => d > iso(now + 2 * DAY) && new Date(`${d}T00:00:00Z`).getUTCDay() !== 0;
  const fill = { tech_specs: ['qqTechAsk', 'Can it pack 50 g to 1 kg?'], cost_high: ['qqObjReason', 'Says the price is above the budget'], interested: ['qqRemarks', 'Wants a call after the family meeting'] };
  const need = { interested: 'Pouch machine for rice, 1 kg' };
  for (const [id, key] of [[tech, 'tech_specs'], [price, 'cost_high'], [inter, 'interested']]) {
    await card(id); await pick('connected', key);
    await soft(async () => okDay(await ev("(document.getElementById('qqCbDate')||{}).value||''")), 'working day', 8000);
    await set(...fill[key]); if (need[key]) await set('qqNeed', need[key]); const shown = await ev("(document.getElementById('qqCbDate')||{}).value||''");
    await ev("document.getElementById('qqCallSection')?.scrollIntoView({block:'start'}); true"); await shot(`B01-${key}.png`); await save();
    await soft(async () => calls(id) > 0, `${key} saved`, 12000);
    const cb = Number(L(id).callback_at);
    check(`B1/B14 "${key}" saves at the first press with the shown date, on a working day`, calls(id) === 1 && okDay(shown) && cb > 0 && iso(cb) === shown, J({ calls: calls(id), shown, cb, msg: await said() }));
    if (key === 'tech_specs') {
      await soft("!!document.querySelector('#custMsgBar:not([hidden])')", 'customer message bar', 8000);
      const bar = await ev("(document.getElementById('custMsgBar')||{}).innerText||''"); await shot('B05-email-not-sent.png');
      check('B5 the pop-up says the e-mail was not sent, with the reason', /E-mail not sent: .*not connected/.test(bar) && !/E-mail sent/.test(bar), bar);
    }
    await close();
  }

  // ------------------------------------------------ B4 lost reason
  await card(lost); await pick('connected', 'not_interested');
  const first = await ev("(()=>{const s=document.getElementById('qqLoss'); return s.value+'|'+s.options[s.selectedIndex].text})()");
  await set('qqRemarks', 'Not now'); await save(); await soft(async () => /reason/i.test(await said()), 'reason asked', 8000);
  const ask = await said(); await shot('B04-reason-required.png');
  check('B4 no reason is chosen beforehand and Save asks for it; nothing is stored', /^\|Choose a reason/.test(first) && /Choose the reason/.test(ask) && calls(lost) === 0 && L(lost).status === 'assigned', J({ first, ask, st: L(lost).status }));
  const chosen = await ev("(()=>{const s=document.getElementById('qqLoss'); const o=[...s.options].filter(x=>x.value&&!/price/i.test(x.text))[1]; s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true})); return o.value})()");
  await save(); await soft(async () => L(lost).status === 'lost', 'lost saved', 12000);
  const stored = J(db.prepare('SELECT * FROM lead_activity_events WHERE lead_id=?').all(lost)) + J(db.prepare('SELECT details FROM audit_logs WHERE entity_id=?').all(lost));
  check('B4 the chosen reason is the one stored', L(lost).status === 'lost' && stored.includes(chosen) && !/Price too high/i.test(stored), J({ chosen, st: L(lost).status, msg: await said() })); await close();

  // ------------------------------------------------ B2, B3 the older window
  await ev(`(window.openLeadActionsFull || window.openLeadActions)('${fu}'); true`); await waitFor("(document.getElementById('la_path')||{}).innerText", 'older window'); // Batch 2: SEs get the workspace; the older window stays for managers
  const p = await ev("(()=>{const e=document.getElementById('la_path'); return {t:e.innerText, live:[...e.querySelectorAll('button')].filter(b=>!b.disabled&&/setLeadStage/.test(b.getAttribute('onclick')||'')).length}})()"); await shot('B02-no-stage-buttons.png');
  check('B2/B3 the older window only shows the stage: nothing to press, no "Mark Lost", and it says why', p.live === 0 && !/Mark Lost/.test(p.t) && /moves by itself/.test(p.t), J(p));
  const forced = await ev(`api('/leads/${fu}',{method:'PATCH',body:{status:'quoted',reason:'forced from the page'}}).then(()=>'ok',e=>e.data&&e.data.code)`);
  check('B2 a request sent from the page anyway is refused by the server', forced === 'STAGE_FOLLOWS_ACTIVITY' && L(fu).status === 'contacted', forced);
  await ev("(()=>{const m=document.getElementById('la_path').closest('[id^=modal]'); if(m) closeModal(m.id); return true})()");

  // ------------------------------------------------ B7 one press runs the whole list
  await nav('tasks'); await ev('window.seCallsPage.reload().then(()=>true)'); await waitFor("!!document.querySelector('#cfPage [data-cf=start]:not([disabled])')", 'start button');
  const label = await ev("document.querySelector('#cfPage [data-cf=start]').innerText"); const total = Number((label.match(/(\d+) Customer/) || [])[1]);
  await ev("document.querySelector('#cfPage [data-cf=start]').click(); true"); await waitFor("!document.getElementById('qqOverlay').hidden && document.getElementById('qqTitle').textContent.trim()", 'first customer');
  const t1 = await ev("document.getElementById('qqTitle').textContent"); await close();
  await soft("!!document.querySelector('#smdRunBar:not([hidden]) [data-run=next]')", 'Call next bar', 10000); const barTxt = await ev("(document.getElementById('smdRunBar')||{}).innerText||''"); await shot('B07-call-next-bar.png');
  await ev("document.querySelector('#smdRunBar [data-run=next]')?.click(); true"); await soft(`!document.getElementById('qqOverlay').hidden && document.getElementById('qqTitle').textContent!==${J(t1)}`, 'second customer', 15000);
  const t2 = await ev("document.getElementById('qqTitle').textContent"); await close();
  check('B7 on Calls & Follow-ups "Start Calling" runs the whole list, one customer after the other', total >= 2 && new RegExp(`1 of ${total}\\s+done`).test(barTxt) && t2 !== t1, J({ label, barTxt, t1, t2 }));
  await ev("document.querySelector('#smdRunBar [data-run=stop]')?.click(); true");
  await nav('dashboard'); const hasStart = await soft("!!document.querySelector('#view-dashboard [data-start-calls]')", 'My Day start', 10000); await ev("document.querySelector('#view-dashboard [data-start-calls]')?.click(); true");
  const one = await soft("!document.getElementById('qqOverlay').hidden", 'customer opened', 15000);
  check('B7 on My Day one press opens the first customer', hasStart && one); await close(); await ev("document.querySelector('#smdRunBar [data-run=stop]')?.click(); true");

  // ------------------------------------------------ B16, B19 New Enquiry
  await ev("openModal('modalEnquiry'); true"); await waitFor("document.getElementById('modalEnquiry').classList.contains('active') && !!document.querySelector('#modalEnquiry .se-enq-req')", 'new enquiry form');
  const steps = await ev("[...document.querySelectorAll('#modalEnquiry .enq-step')].filter(b=>!b.hidden&&b.offsetParent).map(b=>b.querySelector('b').textContent.trim())");
  check('B19 the steps are numbered 1, 2, 3, 4 without a gap', steps.length >= 4 && steps.every((s, i) => s.startsWith(`${i + 1}.`)), J(steps));
  await ev("document.getElementById('saveEnquiryBtn').click(); true");
  await soft("/Fill the marked boxes/.test(document.getElementById('modalEnquiry').innerText)", 'message', 8000);
  const marked = await ev("['f_name','f_phone','f_source','f_product','f_state','f_city'].filter(id=>{const h=document.getElementById(id+'_se_hint'); return h&&h.dataset.kind==='error'&&h.textContent.trim()})"); await shot('B16-all-missing-boxes.png');
  const stars = await ev("[...document.querySelectorAll('#modalEnquiry label')].filter(l=>l.offsetParent&&(l.innerText.match(/\\*/g)||[]).length>1).map(l=>l.innerText)");
  check('B16 an empty form marks every missing box at once (a blank product stays allowed: saved as Not Sure)', marked.length === 5 && !marked.includes('f_product'), J(marked));
  check('B19 one star per required box', stars.length === 0, J(stars));
  await ev("closeModal('modalEnquiry'); true");

  // ------------------------------------------------ B17 quotation form
  await ev("window.openGenerator('quote'); true"); await waitFor("!!document.getElementById('genLeadSearch')", 'quotation form');
  await waitFor(`[...document.querySelectorAll('#genLeadList option')].some(x=>x.value.includes('${fu2}'))`, 'customer list');
  await ev(`(()=>{const s=document.getElementById('genLeadSearch'); const o=[...document.querySelectorAll('#genLeadList option')].find(x=>x.value.includes('${fu2}')); s.value=o.value; s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); return true})()`);
  await waitFor("((document.querySelector('.gen-facts')||{}).innerText||'').includes('Hema')", 'customer chosen');
  await waitFor("document.querySelectorAll('.gen-machine option').length>1", 'price list');
  await ev("(()=>{const m=document.querySelector('.gen-machine'); m.value='BB-M'; m.dispatchEvent(new Event('change',{bubbles:true})); return true})()"); await waitFor("!!document.querySelector('.gen-line-price')", 'price shown');
  await ev("(()=>{const a=document.getElementById('genAsk'); a.checked=true; a.dispatchEvent(new Event('change',{bubbles:true})); return true})()"); await set('genPrice', '360000');
  await soft("/approval/.test(document.getElementById('genLimit').textContent) && !document.getElementById('genReasonWrap').hidden", 'approver line', 10000);
  const gen = await ev("({l:document.getElementById('genLimit').textContent,w:document.getElementById('genReasonTo').textContent,all:document.getElementById('genRoot').innerText})");
  await ev("document.getElementById('genLimit').scrollIntoView({block:'center'}); true"); await shot('B17-approver.png');
  check('B17 a 10% lower price names the State Head, the same person as the discount rule', /State Head/.test(gen.l) && /State Head/.test(gen.w) && !/Super Admin/.test(gen.l + gen.w), J({ l: gen.l, w: gen.w }));
  check('B19 no programmer\'s note on the quotation form', /Write any extra option/.test(gen.all) && !/TODO|endpoint|schema|backend/i.test(gen.all));
  await set('genPrice', '392000');
  check('B17 a 2% lower price says no approval is needed', await soft("/no approval is needed/.test(document.getElementById('genLimit').textContent)", 'own limit', 8000), await ev("document.getElementById('genLimit').textContent"));

  // ------------------------------------------------ B19 cloud calling message, then the phone width
  const tel = await ev(`api('/telephony/click-to-call',{method:'POST',body:{lead_id:'${fu}',recipient_number:'${L(fu).phone}'}}).then(()=>'ok',e=>e.message)`);
  check('B19 when cloud calling is not set up the message says so, not "Request failed"', tel !== 'ok' && tel !== 'Request failed', tel);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); const wide = [];
  for (const v of ['dashboard', 'tasks', 'enquiries', 'quotations', 'dailytracker']) {
    await nav(v); await sleep(700); // the screens redraw after the new width
    const w = await ev('({s:document.documentElement.scrollWidth,c:document.documentElement.clientWidth})'); if (w.s > w.c + 2) wide.push(`${v}:${w.s}`); await shot(`phone-${v}.png`);
  }
  await card(fu); await pick('connected', 'not_interested'); await shot('phone-call-card.png');
  const cw = await ev("(()=>{const b=document.getElementById('qqSaveCall').getBoundingClientRect(); return {r:b.right, w:innerWidth, s:document.documentElement.scrollWidth}})()"); if (cw.r > cw.w + 1 || cw.s > cw.w + 2) wide.push(`card:${J(cw)}`);
  check('Phone (390 px): My Day, Calls, My Enquiries, Quotations, My Performance and the call card fit without sideways scrolling', wide.length === 0, J(wide));
  const bad = [...new Set(problems)].filter((x) => !/403 \/api\/leads\/ENQ-BB|\/telephony\//.test(x));
  check('no page errors and no refused requests (besides the two tested on purpose)', bad.length === 0, J(bad));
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
