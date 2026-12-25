'use strict';

// 18 Dec 2026 - Sales Engineer Batch 2: ONE customer window (D1) with the guided next step, checked on the real screens
// (headless Chrome, isolated disposable database, fictional customers, nothing sent):
//   - every Sales Engineer entry point opens the same workspace: Calls & Follow-ups "Open", My Enquiries (the stage badge
//     that used to open the full window), My Day work queue, the old customer card / openEnquiry, the full-window function
//   - six tabs (Call / Requirement / Sales / Customer / Documents / History); the window opens on the tab of the next step
//   - Next step card: what happened, do now (one primary button opening the right form), who, when, what the CRM does,
//     waiting for which team; other actions one tap away
//   - Customer tab: details, correct details (saved), reminders pause, same customer elsewhere, GST, AMC / spares referral
//   - Documents: upload, refused file type keeps the chosen file, delete (two presses)
//   - History: record a meeting (validation keeps the text), unsaved-text close warning
//   - Super Admin switch hides the guide; a State Head still gets the full enquiry window (other roles unchanged)
//   - phone width: no sideways scrolling, all six tabs reachable, primary button full width
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-workspace-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
  // the one-time "Share your location" prompt (live-location-ui.js) covers the whole screen: answer "No, thanks"
  if (await soft("[...document.querySelectorAll('button[data-a=\"0\"]')].some(x=>/No, thanks/.test(x.textContent))", 'location prompt', 4000)) await ev("[...document.querySelectorAll('button[data-a=\"0\"]')].find(x=>/No, thanks/.test(x.textContent)).click(); true");
}
const openView = async (view) => {
  const ok = await ev(`(()=>{const b=[...document.querySelectorAll('.nav-item[data-view="${view}"]')].find(x=>x.offsetParent); if(!b) return false; b.click(); return true})()`);
  if (!ok) return false;
  return soft(`document.getElementById('view-${view}').classList.contains('active')`, view, 15000);
};
const wsOpenFor = (name) => `!!document.querySelector('#qqOverlay:not([hidden]) .qq-panel.qq-ws') && (document.getElementById('qqTitle')?.textContent||'').includes(${J(name)}) && !!document.getElementById('qqWsTab-hist')`;
const closeWs = async () => { await ev('try{closeQuickCall()}catch(_){}; true'); await soft("document.getElementById('qqOverlay').hidden", 'workspace closed', 8000); };
const selectedTab = () => ev("document.querySelector('.qq-ws-tabs [aria-selected=\"true\"]')?.dataset.wsTab||''");
const fullWindowOpen = () => ev("!!document.getElementById('modalLeadActions')?.classList.contains('active')");
const cardOpen = () => ev("!!document.getElementById('sewCustOverlay') && !document.getElementById('sewCustOverlay').hidden");
async function setFile(selector, file) {
  const { root } = await cdp('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
  await cdp('DOM.setFileInputFiles', { files: [file], nodeId });
}
const DAY = 86400000; const MIN = 60000;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SH = users.shKA; const SA = users.admin; const now = Date.now(); let n = 0;
  const sla = require('../services/lead-first-contact-sla');
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); }
  tb.checkInToday(db, [SE]);
  const lead = (name, o = {}) => {
    n += 1; const id = `ENQ-WS-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at,first_valid_contact_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,'sales',?,?,?)`).run(id, name, `${name.split(' ')[0]} Foods (demo)`, o.phone || `90000${50000 + n}`, `ws${n}@example.test`, o.status || 'assigned', o.owner || SE, now - 30 * MIN, now - 40 * MIN, o.disposition || null, o.contacted ? now - 20 * MIN : null, o.contacted ? now - 20 * MIN : null);
    sla.startAssignmentCycle(id, o.owner || SE, now - 30 * MIN); return id;
  };
  const A = lead('Anil Demo');                                                              // new: nobody called
  const B = lead('Bharat Demo', { status: 'contacted', disposition: 'interested', contacted: true }); // interested, no requirement
  const C = lead('Chetan Demo', { status: 'contacted', disposition: 'quote_required', contacted: true }); // wants a quotation
  db.prepare("INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?, '1 kg pouches of rice', '30 packs per minute', 'submitted', ?, ?)").run(C, now, now);
  const D = lead('Anil Demo second enquiry', { phone: db.prepare('SELECT phone FROM leads WHERE id=?').get(A).phone }); // same phone as A
  const E = lead('Esha Demo', { status: 'won', disposition: 'order_confirmed', contacted: true });
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status, quantity) VALUES ('ORD-WS-1', ?, 'Filling Machine (demo)', 450000, ?, 'confirmed', 'Order Received', 'pending', 'pending', 1)").run(E, new Date(now).toISOString().slice(0, 10));
  sla.runSweep(now);
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id);
  const tmp = path.join(process.env.TEST_TEMP_ROOT, 'files'); fs.mkdirSync(tmp, { recursive: true });
  const okFile = path.join(tmp, 'demo-site-photo-note.txt'); fs.writeFileSync(okFile, 'Demo site note for a fictional customer.');
  const badFile = path.join(tmp, 'not-allowed.exe'); fs.writeFileSync(badFile, 'MZ demo');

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
  // ------------------------------------------------ 1. every entry point opens the same workspace
  const entries = {};
  if (await openView('tasks')) {
    await soft(`!!document.querySelector('[data-cf-log="${A}"]')`, 'calls table row', 20000);
    const label = await ev(`document.querySelector('[data-cf-log="${A}"]')?.innerText||''`);
    await ev(`document.querySelector('[data-cf-log="${A}"]').click(); true`);
    entries.calls = !!(await soft(wsOpenFor('Anil Demo'), 'workspace from Calls', 15000)) && !(await fullWindowOpen());
    check('Calls & Follow-ups: the row button now says "Open" (was "Log Response") and opens the customer workspace', label.trim() === 'Open' && entries.calls, J({ label, entries }));
    await closeWs();
    const kpis = await ev("document.getElementById('cfPage')?.innerText||''");
    check('Calls & Follow-ups: "New enquiries" (was "Fresh Enquiries") - one name everywhere', /New enquiries/.test(kpis) && !/Fresh Enquiries/.test(kpis), kpis.slice(0, 300));
  } else check('Calls & Follow-ups opens', false);
  await openView('enquiries'); await soft("document.querySelectorAll('#leadsBody tr').length>0", 'enquiry list', 15000);
  await ev(`window.openLeadActions('${B}'); true`);
  entries.leadActions = !!(await soft(wsOpenFor('Bharat Demo'), 'workspace from openLeadActions', 15000)) && !(await fullWindowOpen());
  check('My Enquiries / any "open enquiry" link (openLeadActions): the workspace opens, not the full enquiry window', entries.leadActions);
  check('the window opens on the tab of the next step: Requirement for an interested customer without a requirement', (await selectedTab()) === 'req', await selectedTab());
  await closeWs();
  await ev(`window.openCustomerCard('${C}'); true`);
  entries.card = !!(await soft(wsOpenFor('Chetan Demo'), 'workspace from the old customer card', 15000)) && !(await cardOpen());
  check('the old short customer card is retired for the Sales Engineer: it opens the workspace', entries.card);
  check('a customer who wants a quotation opens on the Sales tab', (await selectedTab()) === 'sales', await selectedTab());
  await closeWs();
  await ev(`window.openEnquiry('${A}'); true`);
  check('openEnquiry (lists "Open") opens the workspace too', !!(await soft(wsOpenFor('Anil Demo'), 'workspace from openEnquiry', 15000)) && !(await cardOpen()) && !(await fullWindowOpen()));
  await closeWs();
  if (await openView('dashboard')) {
    await soft(`!!document.querySelector('#sfBoard [data-lead="${A}"]')`, 'My Day work queue', 20000);
    const hit = await ev(`(()=>{const b=document.querySelector('#sfBoard [data-lead="${A}"]'); if(!b) return false; b.click(); return true})()`);
    entries.myday = hit && !!(await soft(wsOpenFor('Anil Demo'), 'workspace from My Day', 15000));
    check('My Day work queue: the button opens the same workspace', entries.myday);
    await closeWs();
  }

  // ------------------------------------------------ 2. the workspace: tabs and the Next step card (new enquiry)
  await ev(`window.openQuickCall('${A}'); true`); await waitFor(wsOpenFor('Anil Demo'), 'workspace A');
  const tabsTxt = await ev("[...document.querySelectorAll('.qq-ws-tabs [role=tab]')].map(t=>t.childNodes[0].textContent.trim()).join('|')");
  check('six tabs, plain names: Call | Requirement | Sales | Customer | Documents | History', tabsTxt === 'Call|Requirement|Sales|Customer|Documents|History', tabsTxt);
  await soft("!!document.getElementById('qqNext')", 'next step card', 10000);
  const nx = await ev("(()=>{const n=document.getElementById('qqNext'); if(!n) return null; const d=document.getElementById('qqNextMore'); const folded=d?!d.open:true; if(d) d.open=true; const out={folded, text:n.innerText}; if(d) d.open=false; return out.folded===undefined?null:Object.assign(out, {now:document.getElementById('qqNextNow')?.innerText, btn:document.getElementById('qqNextGo')?.innerText, primary:document.getElementById('qqNextGo')?.classList.contains('btn-primary'), text:out.text})})()");
  await shot('W1-workspace-new-enquiry-desktop.png');
  check('Next step details are folded when the window opens (one tap on "More options" shows them)', nx && nx.folded === true);
  check('Next step (new enquiry): do now = make the first call, primary button "Call the customer"', nx && /first call/.test(nx.now) && nx.btn === 'Call the customer' && nx.primary, J(nx));
  check('Next step shows what happened, who acts next, when, and what the CRM does by itself', nx && /What happened/.test(nx.text) && /Nobody has called yet/.test(nx.text) && /Who acts next\s*You/.test(nx.text) && /When/.test(nx.text) && /The CRM does by itself/.test(nx.text) && /next try inside office hours/.test(nx.text), nx && nx.text.slice(0, 600));
  check('Other things you can do are one tap away (requirement, quotation, visit, service/AMC/spares, document, meeting/note)', nx && ['Requirement', 'Quotation', 'Book a visit', 'Service, AMC or spares', 'Add a document', 'Record a meeting or note'].every((t) => nx.text.includes(t)), nx && nx.text.slice(-300));
  check('the new enquiry opens on the Call tab', (await selectedTab()) === 'call', await selectedTab());
  await ev("[...document.querySelectorAll('#qqNext [data-next-go]')].find(b=>b.textContent.trim()==='Book a visit').click(); true");
  check('"Book a visit" goes to Sales and opens the visit form directly', (await selectedTab()) === 'sales' && await ev("!document.getElementById('qqFvBox').hidden"));

  // ------------------------------------------------ 3. Customer tab
  await ev("document.getElementById('qqWsTab-cust').click(); true");
  await soft(`(document.getElementById('qqWsSameBody')?.innerText||'').includes('${D}')`, 'same customer elsewhere', 15000);
  const cust = await ev("document.getElementById('qqWsPane-cust')?.innerText||''");
  check('Customer tab: details (contact, company, phone, e-mail, address, machine, enquiry, given to you)', ['Contact person', 'Company', 'Phone', 'E-mail', 'Address', 'Machine asked about', 'Enquiry', 'Given to you'].every((k) => cust.includes(k)), cust.slice(0, 500));
  check('Customer tab: the other enquiry with the same phone is listed (was only in the full window)', cust.includes(D), cust.slice(0, 900));
  check('Customer tab: service, AMC and spare parts in one place, each saying which team gets it', /Service desk/.test(cust) && /AMC Coordinator/.test(cust) && /Stores/.test(cust) && /AMC contracts/.test(cust) && /Service complaints/.test(cust), cust.slice(-600));
  await shot('W2-customer-tab-desktop.png');
  await ev("document.getElementById('qqWsUpd').open=true; const f=document.getElementById('qqWsUpdF'); f.elements.company.value='Anil Foods & Spices (demo)'; f.querySelector('[type=submit]').click(); true");
  await soft("/Details saved/.test(document.getElementById('qqMsg')?.textContent||'')", 'details saved message', 15000);
  check('Correct the customer details: the company is saved and the window stays on Customer', L(A).company === 'Anil Foods & Spices (demo)' && (await selectedTab()) === 'cust' && /Details saved/.test(await ev("document.getElementById('qqMsg').textContent")), J({ c: L(A).company, tab: await selectedTab(), msg: await ev("document.getElementById('qqMsg').textContent") }));
  await sleep(300);
  await ev("document.getElementById('qqWsRemBtn').click(); true");
  await soft("/reminders to this customer are paused/.test(document.getElementById('qqMsg')?.textContent||'')", 'reminders paused message', 15000);
  check('Automatic reminders: Pause reminders works from the Customer tab', Number(L(A).reminders_paused) === 1 && /Turn reminders back on/.test(await ev("document.getElementById('qqWsRem')?.innerText||''")), J({ p: L(A).reminders_paused, msg: await ev("document.getElementById('qqMsg').textContent"), rem: await ev("document.getElementById('qqWsRem')?.innerText||''") }));
  await soft("!!document.getElementById('qqWsGstF')", 'GST form', 10000);
  await ev("const g=document.getElementById('qqWsGstF'); g.elements.gst.value='29ABCDE1234F1Z5'; g.querySelector('button').click(); true");
  await soft(() => String(L(A).gst_number || '').toUpperCase() === '29ABCDE1234F1Z5', 'GST saved', 15000);
  check('GST number saved from the Customer tab', String(L(A).gst_number || '').toUpperCase() === '29ABCDE1234F1Z5', L(A).gst_number);
  // Wait until the window has finished redrawing after the GST save, or the redraw closes the AMC form mid-fill.
  await soft("/GST saved/.test(document.getElementById('qqMsg')?.textContent||'') && !!document.querySelector('#qqWsAfter [data-ref=\"amc\"]')", 'GST message shown', 15000);
  await sleep(500);
  await ev("document.querySelector('#qqWsAfter [data-ref=\"amc\"]').click(); true");
  await soft("document.getElementById('qqWsRefF') && !document.getElementById('qqWsRefF').hidden", 'AMC form open', 10000);
  await ev("document.querySelector('#qqWsRefF textarea').value='Yearly AMC for the filler'; document.querySelector('#qqWsRefF [type=submit]').click(); true");
  await soft("/^(Sent|Already sent earlier):/.test(document.getElementById('qqMsg').textContent)", 'AMC referral sent', 15000);
  const refMsg = await ev("document.getElementById('qqMsg').textContent");
  check('AMC request from the Customer tab: sent, the reference and the receiving team are shown', /^Sent: .+ → /.test(refMsg), J({ refMsg, formHidden: await ev("document.getElementById('qqWsRefF')?.hidden"), probs: problems.slice(-5) }));
  await ev("document.querySelector('#qqWsAfter [data-ws-svc]').click(); true");
  check('"Machine problem or service visit" opens the existing service-desk form in the Customer tab', await ev("!!document.querySelector('#qqWsPane-cust #qqServiceSection') && !document.getElementById('qqServiceSection').hidden && !document.getElementById('qqServiceBox').hidden"));

  // ------------------------------------------------ 4. Documents
  await ev("document.getElementById('qqWsTab-docs').click(); true");
  await soft("!/Loading/.test(document.getElementById('qqDocList')?.innerText||'Loading')", 'documents loaded', 15000);
  await setFile('#qqDocFile', badFile);
  await ev("document.getElementById('qqDocUp').click(); true");
  await soft("document.getElementById('qqMsg').classList.contains('error')", 'refused file', 15000);
  const bad = await ev("({msg:document.getElementById('qqMsg').textContent, kept:document.getElementById('qqDocFile').files.length})");
  check('Documents: a file type that is not allowed is refused with a clear reason, and the chosen file is kept', /still chosen/.test(bad.msg) && bad.kept === 1, J(bad));
  await setFile('#qqDocFile', okFile);
  await ev("document.getElementById('qqDocUp').click(); true");
  await soft("(document.getElementById('qqDocList')?.innerText||'').includes('demo-site-photo-note.txt')", 'uploaded file listed', 15000);
  const docTxt = await ev("document.getElementById('qqDocList')?.innerText||''");
  await shot('W3-documents-tab-desktop.png');
  check('Documents: upload works and the file is listed with who added it', /demo-site-photo-note\.txt/.test(docTxt) && /Karnataka Sales Engineer/.test(docTxt), docTxt.slice(0, 300));
  // 19 Dec 2026: the Documents count shows as soon as the window opens, before the tab is opened
  await closeWs(); await ev(`window.openQuickCall('${A}'); true`); await waitFor(wsOpenFor('Anil Demo'), 'workspace A reopened');
  check('Documents count is on the tab as soon as the window opens', await soft("document.querySelector('#qqWsTab-docs .qq-ws-badge')?.textContent==='1' && document.querySelector('.qq-ws-tabs [aria-selected=\"true\"]')?.dataset.wsTab!=='docs'", 'badge on open', 15000) === true);
  await ev("document.getElementById('qqWsTab-docs').click(); true");
  await soft("!!document.querySelector('[data-doc-del]')", 'documents again', 15000);
  await ev("document.querySelector('[data-doc-del]').click(); true");
  const armed = await ev("document.querySelector('[data-doc-del]')?.textContent||''");
  await ev("document.querySelector('[data-doc-del]').click(); true");
  await soft("!(document.getElementById('qqDocList')?.innerText||'').includes('demo-site-photo-note.txt')", 'file deleted', 15000);
  check('Documents: delete needs a second press ("Press again to delete"), then the file is gone', /Press again/.test(armed) && !(await ev("(document.getElementById('qqDocList')?.innerText||'').includes('demo-site-photo-note.txt')")), armed);

  // ------------------------------------------------ 5. History: record a meeting; unsaved text is protected
  await ev("[...document.querySelectorAll('#qqNext [data-next-go]')].find(b=>b.textContent.trim()==='Record a meeting or note').click(); true");
  await soft("!!document.getElementById('qqActF')", 'activity form', 10000);
  check('"Record a meeting or note" opens the form in History directly', (await selectedTab()) === 'hist');
  await ev("document.getElementById('qqActType').value='meeting'; document.getElementById('qqActWho').value='Mr Anil (owner)'; document.getElementById('qqActSave').click(); true");
  const v1 = await ev("({msg:document.getElementById('qqMsg').textContent, who:document.getElementById('qqActWho').value})");
  check('History form: saving without the discussion says what is missing and keeps what was typed', /Write what was discussed/.test(v1.msg) && v1.who === 'Mr Anil (owner)', J(v1));
  await ev("const t=document.getElementById('qqActNotes'); t.value='Met at their unit, discussed 1 kg pouches'; t.dispatchEvent(new Event('input',{bubbles:true})); true");
  await ev("document.querySelector('#qqBody .qq-x').click(); true");
  const warn = await ev("({msg:document.getElementById('qqMsg').textContent, open:!document.getElementById('qqOverlay').hidden, kept:document.getElementById('qqActNotes')?.value})");
  check('closing with an unsaved meeting note warns first and keeps the text', /not saved yet/.test(warn.msg) && warn.open && /1 kg pouches/.test(warn.kept || ''), J(warn));
  await ev("document.getElementById('qqActSave').click(); true");
  await soft(() => db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='meeting'").get(A).n === 1, 'meeting saved', 15000);
  await soft("(document.getElementById('qqWsHist')?.innerText||'').includes('Meeting')", 'history shows the meeting', 15000);
  check('History: the meeting is saved once and shows in the history', db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='meeting'").get(A).n === 1 && /Meeting/.test(await ev("document.getElementById('qqWsHist')?.innerText||''")));
  // the detail fields of the full window's activity form, the customer's decision and its buttons, every activity type
  await ev("document.getElementById('qqActOpen').click(); true"); await soft("!!document.getElementById('qqActF')", 'activity form again', 10000);
  await ev(`(()=>{const s=(id,v)=>{const e=document.getElementById(id); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));};
    s('qqActType','email'); s('qqActDir','incoming'); s('qqActWho','Browser Buyer'); s('qqActNotes','Customer e-mailed about the price');
    s('qqActResp','price_too_high'); const d=new Date(Date.now()+86400000); s('qqActNext', new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16));
    s('qqAct_purpose','Pricing discussion'); s('qqAct_customer_requirements','100 g pouch, 50 packs/min'); s('qqAct_customer_questions','Three phase power?'); s('qqAct_agreed_next_steps','Send updated specification');
    document.getElementById('qqActSave').click(); return true})()`);
  const v2 = await ev("document.getElementById('qqMsg').textContent");
  check('price too high without a reason: asks why, nothing saved, text kept', /why the customer feels the price is too high/.test(v2) && db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='email'").get(A).n === 0 && await ev("document.getElementById('qqAct_purpose').value==='Pricing discussion'"), v2);
  await ev("document.getElementById('qqWsTab-cust').click(); document.getElementById('qqWsTab-hist').click(); true");
  check('switching tabs keeps every field of the unsaved activity (including the folded details)', await ev("document.getElementById('qqActDir').value==='incoming' && document.getElementById('qqActResp').value==='price_too_high' && document.getElementById('qqAct_customer_questions').value==='Three phase power?'"));
  await ev("(()=>{const o=document.getElementById('qqAct_objections'); o.value='Budget approval pending'; o.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('qqActSave').click(); return true})()");
  await soft(() => db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND type='email'").get(A).n === 1, 'email saved', 15000);
  const em = db.prepare("SELECT * FROM lead_actions WHERE lead_id=? AND type='email'").get(A) || {};
  check('the e-mail is saved with direction, contact, purpose, requirements, questions, objections, next steps, follow-up and the decision', em.direction === 'incoming' && em.contact_name === 'Browser Buyer' && em.purpose === 'Pricing discussion' && /100 g/.test(em.customer_requirements || '') && /Three phase/.test(em.customer_questions || '') && /Budget/.test(em.objections || '') && /specification/.test(em.agreed_next_steps || '') && !!em.next_followup_at && em.customer_response === 'price_too_high' && em.response_status === 'awaiting_action', J(em).slice(0, 600));
  await soft("/Budget approval pending/.test(document.getElementById('qqWsHist')?.innerText||'')", 'history shows details', 15000);
  const ht = await ev("document.getElementById('qqWsHist')?.innerText||''");
  check('History shows the details and the customer\'s decision with its buttons', /the customer contacted us/.test(ht) && /Budget approval pending/.test(ht) && /Price is too high/.test(ht) && /waiting for you/.test(ht) && /Mark in progress/.test(ht) && /Review the price/.test(ht), ht.slice(0, 700));
  await shot('W4b-history-decision-buttons.png');
  await ev("document.querySelector('[data-resp-st$=\":in_progress\"]').click(); true");
  await soft(() => db.prepare('SELECT response_status s FROM lead_actions WHERE id=?').get(em.id).s === 'in_progress', 'in progress', 15000);
  check('"Mark in progress" updates the customer\'s decision', db.prepare('SELECT response_status s FROM lead_actions WHERE id=?').get(em.id).s === 'in_progress');
  await ev("document.getElementById('qqActOpen').click(); true"); await soft("!!document.getElementById('qqActF')", 'activity form 3', 10000);
  await ev("(()=>{const t=document.getElementById('qqActType'); t.value='note'; t.dispatchEvent(new Event('change',{bubbles:true})); const n=document.getElementById('qqActNotes'); n.value='Internal: owner prefers calls after 4 pm'; n.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('qqActSave').click(); return true})()");
  await soft("/owner prefers calls after 4 pm/.test(document.getElementById('qqWsHist')?.innerText||'')", 'note in history', 15000);
  check('an internal note shows in History (online meetings, other discussions and notes were missing before)', /Internal note/.test(await ev("document.getElementById('qqWsHist')?.innerText||''")) && /after 4 pm/.test(await ev("document.getElementById('qqWsHist')?.innerText||''")));
  await shot('W4-history-tab-desktop.png');
  // 19 Dec 2026 follow-ups: "Mark done" asks what was done; History shows each call / decision once
  await soft("!!document.querySelector('[data-resp-done]')", 'mark done button', 10000);
  await ev("document.querySelector('[data-resp-done]').click(); true");
  await soft("!!document.querySelector('.qq-ws-resp-note input')", 'done note box', 8000);
  await ev("document.querySelector('.qq-ws-resp-note').requestSubmit(); true"); await sleep(400);
  check('"Mark done" with no note is not saved (asks what was done)', db.prepare('SELECT response_status s FROM lead_actions WHERE id=?').get(em.id).s === 'in_progress');
  await ev("(()=>{const i=document.querySelector('.qq-ws-resp-note input'); i.value='Sent the revised price; the customer agreed'; document.querySelector('.qq-ws-resp-note').requestSubmit(); return true})()");
  await soft(() => db.prepare('SELECT response_status s FROM lead_actions WHERE id=?').get(em.id).s === 'resolved', 'resolved', 15000);
  check('"Mark done" saves the decision as done with the note, shown in History', db.prepare('SELECT response_status s, response_status_note n FROM lead_actions WHERE id=?').get(em.id).n === 'Sent the revised price; the customer agreed' && await soft("/Note: Sent the revised price/.test(document.getElementById('qqWsHist')?.innerText||'')", 'note shown', 10000) === true);
  const dupCount = await ev("(document.getElementById('qqWsHist')?.innerText||'').split('\\n').filter(l=>/^Customer responded/i.test(l.trim())).length");
  check('History: no separate "Customer responded" line next to the same call / e-mail entry', dupCount === 0, String(dupCount));
  await closeWs();

  // ------------------------------------------------ 6. primary button opens the right form
  await ev(`window.openQuickCall('${C}'); true`); await waitFor(wsOpenFor('Chetan Demo'), 'workspace C');
  await soft("!!document.getElementById('qqNextGo')", 'next button', 10000);
  const cBtn = await ev("document.getElementById('qqNextGo')?.innerText||''");
  await ev("document.getElementById('qqWsTab-hist').click(); document.getElementById('qqNextGo').click(); true");
  const quoteVisible = await ev("(()=>{const s=document.getElementById('qqQuoteSection'); const r=s&&s.getBoundingClientRect(); return {tab:document.querySelector('.qq-ws-tabs [aria-selected=\"true\"]').dataset.wsTab, top:r?Math.round(r.top):-1, focus:document.activeElement&&document.activeElement.className}})()");
  await shot('W5-next-step-prepare-quotation.png');
  check('wants a quotation: primary button "Prepare the quotation" jumps to the quotation form (machine list focused)', cBtn === 'Prepare the quotation' && quoteVisible.tab === 'sales' && /qq-machine/.test(quoteVisible.focus || ''), J({ cBtn, quoteVisible }));

  // ------------------------------------------------ 6b. orders: technical approval steps + technical handoff (was only in the full window)
  await ev(`window.openQuickCall('${E}'); true`); await waitFor(wsOpenFor('Esha Demo'), 'workspace E');
  await ev("document.getElementById('qqWsTab-sales').click(); true");
  await soft("/Questionnaire: /.test(document.getElementById('qqWsOrders')?.innerText||'')", 'order approval steps', 15000);
  const ord = await ev("document.getElementById('qqWsOrders')?.innerText||''");
  check('Sales tab: the order is listed with its technical approval steps (read-only)', /ORD-WS-1/.test(ord) && /Questionnaire: pending/.test(ord) && /Customer sign-off/.test(ord), ord.slice(0, 400));
  await ev("document.querySelector('[data-ws-handoff]').click(); true");
  await soft("document.getElementById('modalOrderTechnicalHandoff')?.classList.contains('active')", 'handoff pop-up', 15000);
  await ev("(()=>{const b=[...document.querySelectorAll('button[data-a=\"0\"]')].find(x=>/No, thanks/.test(x.textContent)); if(b) b.click(); return true})()"); // the one-time location-consent prompt covers the whole screen
  await sleep(300);
  const top = await ev("(()=>{const m=document.querySelector('#modalOrderTechnicalHandoff .modal'); if(!m) return 'no modal'; const r=m.getBoundingClientRect(); const el=document.elementFromPoint(r.left+r.width/2, r.top+Math.min(40, r.height/2)); return el && el.closest('#modalOrderTechnicalHandoff') ? 'modal on top' : (el ? (el.id||el.className) : 'nothing')})()");
  await shot('W5b-technical-handoff-over-workspace.png');
  check('"Technical handoff" opens the existing handoff form ON TOP of the workspace (not hidden behind it)', top === 'modal on top', top);
  await ev("closeModal('modalOrderTechnicalHandoff'); true");
  await closeWs();

  // ------------------------------------------------ 7. phone width
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(400);
  await ev("document.getElementById('qqWsTab-call').click(); true");
  const mob = await ev("(()=>{const p=document.querySelector('#qqOverlay .qq-panel'); const t=document.querySelector('.qq-ws-tabs'); const b=document.getElementById('qqNextGo'); const last=document.getElementById('qqWsTab-hist'); last.scrollIntoView({inline:'end',block:'nearest'}); return {panelOverflow:p.scrollWidth-p.clientWidth, pageOverflow:document.documentElement.scrollWidth-window.innerWidth, tabsScroll:getComputedStyle(t).overflowX, btnW:b?Math.round(b.getBoundingClientRect().width):0, pw:Math.round(p.getBoundingClientRect().width), lastVisible:last.getBoundingClientRect().right<=window.innerWidth+1}})()");
  await shot('W6-workspace-phone.png');
  check('phone (390 px): no sideways scrolling, the tab bar scrolls and the last tab is reachable, Next button full width', mob.panelOverflow <= 1 && mob.pageOverflow <= 1 && mob.tabsScroll === 'auto' && mob.lastVisible && mob.btnW >= mob.pw - 40, J(mob));
  await ev("document.getElementById('qqWsTab-cust').click(); true"); await sleep(300); await shot('W7-customer-tab-phone.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await closeWs();

  // ------------------------------------------------ 8. Super Admin switch, and other roles unchanged
  const ruleRes = await fetch(`${server.baseUrl}/api/settings/ops-rules`, { headers: { Cookie: `tp_token=${tokenFor(SA)}` } }); const rules = (await ruleRes.json()).rules;
  await fetch(`${server.baseUrl}/api/settings/ops-rules`, { method: 'PUT', headers: { Cookie: `tp_token=${tokenFor(SA)}`, 'Content-Type': 'application/json' }, body: J({ ...rules, se_guided_next_step: false }) });
  await ev(`window.openQuickCall('${B}'); true`); await waitFor(wsOpenFor('Bharat Demo'), 'workspace B (guide off)');
  await sleep(500);
  check('guide switched off by the Super Admin: the workspace opens without the Next step card, everything else stays', !(await ev("!!document.getElementById('qqNext')")) && await ev("!!document.getElementById('qqWsTab-docs')"));
  await closeWs();
  await fetch(`${server.baseUrl}/api/settings/ops-rules`, { method: 'PUT', headers: { Cookie: `tp_token=${tokenFor(SA)}`, 'Content-Type': 'application/json' }, body: J({ ...rules, se_guided_next_step: true }) });
  await openAs(SA);
  const saBox = await soft("!!document.getElementById('orSeNext')", 'Super Admin switch', 15000);
  check('Super Admin: Operations rules has the "guided Next step" switch', saBox === true);
  await openAs(SH);
  await ev(`window.openLeadActions('${A}'); true`);
  check('State Head (not a Sales Engineer) still gets the full enquiry window - other roles unchanged', !!(await soft(fullWindowOpen, 'full window for the State Head', 15000)) && await ev("document.getElementById('qqOverlay')?.hidden !== false"));

  const real = [...new Set(problems)].filter((p) => !/favicon|\/api\/geo|location|not-allowed|\/documents$/i.test(p));
  check('no page errors or refused requests (apart from the deliberately refused file type)', real.length === 0, J(real));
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
