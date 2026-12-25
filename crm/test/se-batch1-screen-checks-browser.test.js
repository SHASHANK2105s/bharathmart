'use strict';

// 18 Dec 2026 - Sales Engineer Batch 1, the three fixes that were first checked on the server only, now checked on the
// screens the employee really uses (headless Chrome, isolated DB, fictional customers, nothing sent):
//   B12 Daily Tracker: a day without a punch says Weekly off / Holiday / On leave / Absent (Sales Engineer and State Head)
//   B17 call card: the real approver is named when a discounted quotation is made, when the customer wants a better price
//       and when a quotation is sent back - never "Super Admin" when the State Head decides
//   B21 call card > field visit > "Assign the nearest engineer": the customer's own engineer is proposed and booked even
//       when another engineer is nearer; without the machine requirement the form says so at once.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-batch1-screen-checks', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
  const SE = users.seKA; const SE2 = users.rajesh; const SH = users.shKA; const now = Date.now(); let n = 0;
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  tb.checkInToday(db, [SE, SE2]);
  const seName = db.prepare('SELECT name FROM users WHERE id=?').get(SE).name;
  const lead = (name, o = {}) => {
    n += 1; const id = `ENQ-SC-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at,first_valid_contact_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,'sales','interested',?,?)`).run(id, name, `${name.split(' ')[0]} Foods (demo)`, `90000${30000 + n}`, `buyer${n}@example.test`,
      'contacted', SE, now - 3 * DAY, now - 3 * DAY - MIN, now - 2 * DAY, now - 2 * DAY);
    if (o.requirement !== false) db.prepare('INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(id, '250 g pouches', '40 packs per minute', 'submitted', now, now);
    return id;
  };
  db.prepare("INSERT INTO product_price_list (product_code,product_name,category,transaction_type,base_selling_price,purchase_cost,min_margin_pct,gst_pct,unit,is_active,created_at) VALUES ('SC-M','Demo Filling Machine','Packaging','machine_quotation',400000,0,15,18,'Nos',1,?)").run(now);
  const qCols = new Set(db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name));
  const quote = (id, leadId, o) => {
    db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,approval_status,approval_reason,created_by,created_at) VALUES (?,?,'Demo Filling Machine','472000',?,?,?,?,?)")
      .run(id, leadId, o.status, o.approval, o.reason || null, SE, now - DAY);
    const extra = { net_amount: 400000, total_amount: 472000, base_selling_price: 400000, quantity: 1, gross_amount: 400000, discount_pct: 0, gst_pct: 18, updated_at: now - DAY };
    for (const [k, v] of Object.entries(extra)) if (qCols.has(k)) db.prepare(`UPDATE quotations SET ${k}=? WHERE id=?`).run(v, id);
  };

  // B12 days: last week's Sunday, the Monday nobody worked, a leave day and a company holiday.
  const monday = (() => { let x = now - 7 * DAY; while (new Date(`${iso(x)}T00:00:00Z`).getUTCDay() !== 1) x -= DAY; return x; })();
  const sunday = monday - DAY; const leaveDay = monday + DAY; const holiday = monday + 2 * DAY;
  db.prepare("INSERT INTO company_events (title,event_date,is_corporate_holiday,created_at) VALUES ('Demo holiday',?,1,?)").run(iso(holiday), now);
  db.prepare("INSERT INTO employee_leaves (user_id,leave_type,start_date,end_date,days_count,reason,status,applied_at) VALUES (?,'Casual',?,?,1,'Demo','approved',?)").run(SE, iso(leaveDay), iso(leaveDay), now);

  // B17 / B21 customers
  const better = lead('Arun Better'); quote('QT-SC-1', better, { status: 'sent', approval: 'approved' });
  const back = lead('Bala Sentback'); quote('QT-SC-2', back, { status: 'draft', approval: 'clarification_requested', reason: 'Please confirm the quantity (demo)' });
  const newq = lead('Chandra Newquote');
  const visit = lead('Deepa Visit'); const noReq = lead('Ella Norequirement', { requirement: false });
  require('../services/live-location').ensureSchema(); db.prepare("UPDATE users SET assigned_cities='Bengaluru' WHERE id=?").run(SE);
  const loc = db.prepare('INSERT INTO staff_locations (user_id, lat, lng, accuracy_m, recorded_at) VALUES (?, ?, ?, 20, ?)'); loc.run(SE2, 12.9716, 77.5946, now); loc.run(SE, 12.99, 77.62, now);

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

  // ------------------------------------------------ B12 Daily Tracker, as the Sales Engineer
  await openAs(SE);
  const opened = await openView('dailytracker');
  check('B12 the Sales Engineer opens "Daily Tracker" from the menu', opened);
  // A day without any work is listed when that one day is chosen (the tracker's own rule).
  const dayBadge = async (ts, userId) => {
    await ev(`(()=>{document.getElementById('dsrDateFrom').value='${iso(ts)}'; document.getElementById('dsrDateTo').value='${iso(ts)}'; ${userId ? `const u=document.getElementById('dsrUserFilter'); if(u){ if(![...u.options].some(o=>o.value==='${userId}')){const o=document.createElement('option');o.value='${userId}';u.appendChild(o);} u.value='${userId}'; }` : ''} loadDailySalesTracker(); return true})()`);
    await soft(`(document.getElementById('dsrDailyRowsBody')?.innerText||'').includes('${iso(ts)}')`, `row ${iso(ts)}`, 15000);
    return ev(`(()=>{const tr=[...document.querySelectorAll('#dsrDailyRowsBody tr')].find(t=>t.innerText.includes('${iso(ts)}')); return tr ? [...tr.querySelectorAll('.badge')].map(b=>b.innerText.trim()).join(' | ') : ''})()`);
  };
  const seen = {};
  for (const [k, ts] of [['sunday', sunday], ['monday', monday], ['leave', leaveDay], ['holiday', holiday]]) seen[k] = await dayBadge(ts);
  await shot('B12-daily-tracker-holiday.png');
  check('B12 Sunday shows "Weekly off", not "Absent"', /Weekly off/.test(seen.sunday) && !/Absent/.test(seen.sunday), J(seen));
  check('B12 the company holiday shows "Holiday"', /Holiday/.test(seen.holiday) && !/Absent/.test(seen.holiday), J(seen));
  check('B12 the approved leave day shows "On leave"', /On leave/.test(seen.leave) && !/Absent/.test(seen.leave), J(seen));
  check('B12 only the working day without a check-in shows "Absent"', /Absent/.test(seen.monday), J(seen));

  // ------------------------------------------------ B17 call card, as the Sales Engineer
  await openView('enquiries'); await soft("document.querySelectorAll('#leadsBody tr').length>0", 'enquiry list', 15000);
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  const card = async (id) => { await ev(`window.openQuickCall('${id}'); true`); await waitFor(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus') && (document.getElementById('qqTitle')?.textContent||'').includes(${J(L(id).name)})`, `call card ${id}`); };
  const pick = async (status, key) => {
    await ev(`(()=>{const s=document.getElementById('qqCallStatus'); s.value='${status}'; s.dispatchEvent(new Event('change')); const d=document.getElementById('qqDisp'); d.value='${key}'; d.dispatchEvent(new Event('change')); return true})()`);
    await waitFor(`document.getElementById('qqDisp').value==='${key}'`, `outcome ${key}`);
  };
  const close = async () => { await ev('try{closeQuickCall()}catch(_){}; true'); await soft("document.getElementById('qqOverlay').hidden", 'card closed', 8000); };

  // (a) a new quotation 10% below the list price: the card names the State Head before and after sending.
  await card(newq); await pick('connected', 'quote');
  await waitFor("!!document.querySelector('#qqLines .qq-machine')", 'machine line', 15000);
  await soft("[...document.querySelectorAll('#qqLines .qq-machine option')].some(o=>o.value==='SC-M')", 'price list machine', 15000);
  await ev("(()=>{const s=document.querySelector('#qqLines .qq-machine'); s.value='SC-M'; s.dispatchEvent(new Event('change')); return true})()");
  await soft("!!document.querySelector('#qqLines .qq-ask')", 'price box', 8000);
  await ev("(()=>{const a=document.querySelector('#qqLines .qq-ask'); a.value='360000'; a.dispatchEvent(new Event('input')); return true})()");
  await soft("/approves the price/.test(document.getElementById('qqLimit')?.textContent||'')", 'approval hint', 10000);
  const limitText = await ev("document.getElementById('qqLimit')?.textContent||''");
  const reasonLabel = await ev("document.getElementById('qqReasonLabel')?.innerText||''");
  await shot('B17-call-card-approver-hint.png');
  check('B17 call card: a 10% lower price says the State Head approves it, not the Super Admin', /State Head/.test(limitText) && !/Super Admin/.test(limitText) && /State Head/.test(reasonLabel), J({ limitText, reasonLabel }));
  await ev("(()=>{const r=document.getElementById('qqReason'); r.value='Competitor offer received, repeat customer (demo)'; r.dispatchEvent(new Event('input')); document.getElementById('qqGenerate').click(); return true})()");
  await waitFor(() => db.prepare('SELECT COUNT(*) n FROM quotations WHERE lead_id=?').get(newq).n === 1, 'quotation saved', 20000);
  await soft("/Sent to the/.test(document.getElementById('qqMsg')?.textContent||'')", 'sent message', 10000);
  const sentMsg = await ev("document.getElementById('qqMsg')?.textContent||''");
  const qNew = db.prepare('SELECT * FROM quotations WHERE lead_id=?').get(newq);
  const stateTxt = await ev(`(document.querySelector('#qqQuotes [data-q="${qNew.id}"] .qq-result-state')||{}).textContent||''`);
  await shot('B17-call-card-sent-to-state-head.png');
  check('B17 call card: after saving it says "Sent to the State Head" and the quotation waits for the State Head', qNew.approval_status === 'pending' && /Sent to the State Head/.test(sentMsg) && /State Head/.test(stateTxt) && !/Super Admin/.test(sentMsg + stateTxt), J({ sentMsg, stateTxt, tier: qNew.effective_approver_tier || qNew.required_approver_tier }));
  await close();

  // (b) the customer wants a better price on a quotation already sent.
  await card(better); await pick('connected', 'quote');
  await waitFor("!!document.querySelector('#qqQuotes [data-q=\"QT-SC-1\"] [data-act=\"better\"]')", 'better price button', 15000);
  await ev("document.querySelector('#qqQuotes [data-q=\"QT-SC-1\"] [data-act=\"better\"]').click(); true");
  await waitFor("!!document.getElementById('sewBpSend')", 'better price form');
  const bpText = await ev("document.getElementById('sewBpSend').closest('dialog,.sew-dlg,[role=dialog]')?.innerText || document.body.innerText");
  await shot('B17-better-price-form.png');
  check('B17 better price form: says it "goes for approval" and does not promise the Super Admin; the button reads "Send for approval"', /goes for approval/.test(bpText) && !/Super Admin/.test(bpText) && (await ev("document.getElementById('sewBpSend').textContent")) === 'Send for approval', bpText.slice(0, 400));
  await ev("(()=>{document.getElementById('sewBpPrice').value='360000'; document.getElementById('sewBpReason').value='Customer has a lower competitor offer (demo)'; document.getElementById('sewBpSend').click(); return true})()");
  await soft("/for a revised price/.test(document.body.innerText)", 'better price sent', 15000);
  const bpNote = await ev("(document.body.innerText.match(/Sent to [^\\n]*revised price[^\\n]*/)||[''])[0]");
  await shot('B17-better-price-sent.png');
  check('B17 better price: the confirmation names the State Head who decides', /Sent to the State Head for a revised price/.test(bpNote), bpNote || 'no confirmation found');
  await close();

  // (c) a quotation sent back by the approver.
  await card(back); await pick('connected', 'quote');
  await soft("/Sent back by/.test(document.getElementById('qqQuotes')?.innerText||'')", 'sent back note', 15000);
  const backTxt = await ev("document.getElementById('qqQuotes')?.innerText||''");
  await shot('B17-sent-back.png');
  check('B17 a sent-back quotation says "Sent back by the approver" with the note, never "by the Super Admin"', /Sent back by the approver/.test(backTxt) && /confirm the quantity/.test(backTxt) && !/Super Admin/.test(backTxt), backTxt.slice(0, 400));
  await close();

  // ------------------------------------------------ B21 call card > Field visit > nearest engineer
  const toVisitForm = async (id) => {
    await card(id); await pick('connected', 'visit');
    await waitFor("!!document.querySelector('[data-visit-who=\"salesman\"]')", 'who visits');
    await ev("document.querySelector('[data-visit-who=\"salesman\"]').click(); true");
    await waitFor("!!document.getElementById('qqVisit')", 'nearest engineer link');
    await ev("document.getElementById('qqVisit').click(); true");
    await waitFor("!!document.getElementById('sewVrFind')", 'visit form');
    await waitFor(`document.getElementById('sewVrLead').value==='${id}'`, 'customer chosen in the visit form', 8000);
  };
  await toVisitForm(visit);
  await sleep(800);
  check('B21 with the requirement saved the form lets the engineer search', !(await ev("document.getElementById('sewVrFind').disabled")));
  await ev("(()=>{document.getElementById('sewVrLoc').value='12.9716, 77.5946'; document.getElementById('sewVrFind').click(); return true})()");
  await waitFor("document.querySelectorAll('#sewVrList input[name=sewVrPick]').length>=2", 'engineer list', 15000);
  const vr = await ev("(()=>{const r=[...document.querySelectorAll('#sewVrList input[name=sewVrPick]')]; const box=document.getElementById('sewVrFind').closest('dialog,.sew-dlg,[role=dialog]'); return {first:r[0].value, checked:(r.find(x=>x.checked)||{}).value, names:[...document.querySelectorAll('#sewVrList b')].map(b=>b.textContent), text:(box||document.body).innerText}})()");
  await shot('B21-visit-form-own-engineer.png');
  check('B21 another engineer is nearer, but the form proposes and ticks the customer\'s own engineer and says why',
    Number(vr.first) === SE && Number(vr.checked) === SE && new RegExp(`${seName} is suggested`).test(vr.text) && /Nearest by distance/.test(vr.text), J({ ...vr, text: vr.text.slice(0, 300) }));
  await ev("document.getElementById('sewVrBook').click(); true");
  // The confirmation is a short notice: read it as soon as it appears.
  const bookNote = await waitFor("(document.body.innerText.match(/Visit [^\\n]*assigned to[^\\n]*/)||[''])[0]", 'booking note', 15000).catch(() => '');
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM service_visits WHERE lead_id=?").get(visit)?.n > 0, 'visit booked', 15000).catch(() => false);
  const booked = (() => { try { return db.prepare('SELECT id, owner_id, visit_type, status FROM service_visits WHERE lead_id=? ORDER BY rowid DESC').get(visit); } catch (_) { return null; } })();
  check('B21 "Assign visit" books it for the customer\'s own engineer and says so', booked && Number(booked.owner_id) === SE && new RegExp(seName).test(bookNote), J({ booked, bookNote }));
  await close();

  // The call card does not even offer "Wants a visit" until the requirement is saved ...
  await card(noReq);
  await ev("(()=>{const s=document.getElementById('qqCallStatus'); s.value='connected'; s.dispatchEvent(new Event('change')); return true})()");
  await soft("!!document.querySelector('#qqDisp option[value=\"visit\"]')", 'outcome list', 8000);
  check('B21 call card: "Wants a visit" cannot be chosen before the customer requirement is saved', await ev("document.querySelector('#qqDisp option[value=\"visit\"]')?.disabled === true"));
  await close();
  // ... and the "Customer asked for a visit" button says what is missing as soon as that customer is chosen.
  await openView('attendance');
  await waitFor("!!document.getElementById('btnSeVisitRequest')", 'Customer asked for a visit button', 15000);
  await ev("document.getElementById('btnSeVisitRequest').click(); true");
  await waitFor("!!document.getElementById('sewVrFind')", 'visit form');
  await ev(`(()=>{const s=document.getElementById('sewVrLead'); if(![...s.options].some(o=>o.value==='${noReq}')) return false; s.value='${noReq}'; s.dispatchEvent(new Event('change')); return true})()`);
  await soft("/Record what the customer needs first/.test(document.getElementById('sewVrFind').closest('dialog,.sew-dlg,[role=dialog]')?.innerText||document.body.innerText)", 'requirement message', 10000);
  const nr = await ev("({find:document.getElementById('sewVrFind').disabled, book:document.getElementById('sewVrBook').disabled, text:(document.getElementById('sewVrFind').closest('dialog,.sew-dlg,[role=dialog]')||document.body).innerText})");
  await shot('B21-visit-form-requirement-missing.png');
  check('B21 without the machine requirement the form says what to do and both buttons stay off', nr.find && nr.book && /Record what the customer needs first/.test(nr.text), J({ ...nr, text: nr.text.slice(0, 300) }));
  await close();

  // ------------------------------------------------ B12 the same days as a manager sees them: the Super Admin opens
  // "Calls & follow-ups" (the Daily Tracker) under the business screens of the Control Centre. (The State Head panel has
  // no Daily Tracker screen; their team view is Workforce.)
  await openAs(users.admin);
  await soft("!!document.querySelector('[data-sac-work=\"dailytracker\"]')", 'Control Centre work list', 20000);
  await ev("(()=>{const l=document.getElementById('sacWorkList'); if(l) l.hidden=false; const c=document.querySelector('[data-sac-work=\"dailytracker\"]'); if(c){c.click(); return true} return false})()");
  const saOpened = await soft("document.getElementById('view-dailytracker').classList.contains('active')", 'tracker from the Control Centre', 15000);
  check('B12 the Super Admin opens "Calls & follow-ups" (Daily Tracker) from the Control Centre', saOpened, saOpened ? '' : J(await ev("({card:!!document.querySelector('[data-kgo=\"tracker\"]'), kgo:[...document.querySelectorAll('[data-kgo]')].map(x=>x.dataset.kgo), active:document.querySelector('.view.active')?.id, navs:[...document.querySelectorAll('.nav-item[data-view]')].filter(x=>x.offsetParent).map(x=>x.dataset.view)})")));
  if (saOpened) {
    // Managers get the Team Tracker: choose the day and the engineer, Apply, then open "Detailed daily records".
    const teamDay = async (ts) => {
      await waitFor("!!document.getElementById('ttApply') && !!document.querySelector('#ttMember option')", 'team tracker filters', 20000);
      await ev(`(()=>{document.getElementById('ttFrom').value='${iso(ts)}'; document.getElementById('ttTo').value='${iso(ts)}'; const m=document.getElementById('ttMember'); if([...m.options].some(o=>o.value==='${SE}')) m.value='${SE}'; document.getElementById('ttApply').click(); const d=document.getElementById('ttDetails'); if(d) d.open=true; return true})()`);
      await soft(`(document.getElementById('dsrDailyRowsBody')?.innerText||'').includes('${iso(ts)}')`, `manager row ${iso(ts)}`, 15000);
      return ev(`(()=>{const tr=[...document.querySelectorAll('#dsrDailyRowsBody tr')].find(t=>t.innerText.includes('${iso(ts)}') && t.innerText.includes(${J(seName)})); return tr ? [...tr.querySelectorAll('.badge')].map(b=>b.innerText.trim()).join(' | ') : ''})()`);
    };
    const saSun = await teamDay(sunday);
    await ev("document.getElementById('dsrDailyRowsTable')?.scrollIntoView({block:'center'}); true"); await shot('B12-team-tracker-super-admin.png');
    const saMon = await teamDay(monday);
    check('B12 the manager (Team Tracker > Detailed daily records) sees the engineer\'s Sunday as "Weekly off" and the missed working day as "Absent"', /Weekly off/.test(saSun) && /Absent/.test(saMon), J({ saSun, saMon }));
  }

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
