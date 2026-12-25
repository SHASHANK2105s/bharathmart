'use strict';

// 23 Dec 2026 - dealer briefs D, E, F on the real screens (headless Chrome, isolated disposable database, fictional data):
//   E  Dealer > My Enquiries > View shows the engineer card (name, designation, state / branch) or "Awaiting Sales Engineer assignment"
//   F  the Sales Engineer's My Day lists "Dealers waiting for you"; Open goes to the customer window, where the dealer card sits
//      above the six tabs; the engineer replies from the card and the message leaves the card; the quotation request shows
//      in the Sales tab
//   D  Inside Sales has a "Dealer Duplicate Checks" menu item that opens the duplicate-check queue
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-se-communication-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(id), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  try { await waitFor('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true', 'CRM loaded', 60000); }
  catch (e) { console.log('LOAD DIAG', J(problems.slice(-8)), (await ev("location.href+' | '+document.body.innerText.slice(0,300)").catch(() => ''))); throw e; }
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
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? J(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {} };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SE = users.seKA;
  db.prepare("UPDATE users SET designation = 'Senior Sales Engineer' WHERE id = ?").run(SE);
  const IS = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Sample Inside Sales KA','is.ka@sample.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  tb.checkInToday(db, [IS, SE]);
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, created_at) VALUES ('DLR-SB1','Sample Sigma Dealers','dealer','active','Karnataka','Sigma Contact','sigma.office@sample.test','9800004100',?)").run(now);
  const UD = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Sigma Login','sigma.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka','DLR-SB1',1,0,?)").run(now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Dealer / Distributor','VFFS Machine',?,?, 'DLR-SB1', ?, ?)");
  L.run('ENQ-SB1', 'Asha Sample', 'Sigma Customer Foods', '9811400001', 'contacted', SE, now - 9000, now - 8000);
  L.run('ENQ-SB2', 'Bala Sample', 'Sigma Second Customer', '9811400002', 'new', null, now - 7000, null);

  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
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

  // ------------------------------------------------ E: the dealer sees who handles the enquiry
  await openAs(UD);
  const dnav = async (section) => { await ev(`document.querySelector('#shdNav [data-shd-view="dealerportal>${section}"]').click(); true`); return soft(`document.getElementById('dlrRoot')?.dataset.section === '${section}' && !/Loading…/.test(document.getElementById('dlrPane').textContent)`, `section ${section}`, 15000); };
  await dnav('enquiries');
  const listTxt = await ev("document.getElementById('dlrPane')?.textContent||''");
  check('E: the enquiry list names the engineer or says "Awaiting assignment"', /Karnataka Sales Engineer/.test(listTxt) && /Awaiting assignment/.test(listTxt), listTxt.slice(0, 300));
  await ev("document.querySelector('#dlrPane [data-open=\"enquiry\"][data-id=\"ENQ-SB1\"]').click(); true");
  const card1 = await soft("document.querySelector('#dlrPane .dlr-eng')?.textContent", 'engineer card', 15000);
  check('E: View shows the engineer card with name, designation and state / branch', /Karnataka Sales Engineer/.test(card1 || '') && /Senior Sales Engineer/.test(card1 || '') && /Karnataka/.test(card1 || ''), card1);
  await shot('E-engineer-card.png');
  await ev("document.getElementById('dlrBack')?.click(); true"); await soft("!!document.querySelector('#dlrPane [data-open=\"enquiry\"][data-id=\"ENQ-SB2\"]')", 'list back', 10000);
  await ev("document.querySelector('#dlrPane [data-open=\"enquiry\"][data-id=\"ENQ-SB2\"]').click(); true");
  const card2 = await soft("document.querySelector('#dlrPane .dlr-eng')?.textContent", 'awaiting card', 15000);
  check('E: an enquiry without an engineer shows "Awaiting Sales Engineer assignment"', /Awaiting Sales Engineer assignment/.test(card2 || ''), card2);

  // the dealer asks for a quotation and sends a message on ENQ-SB1 (API, as the dealer)
  const qr = await call('POST', '/dealer-portal/enquiries/ENQ-SB1/quote-request', UD, { notes: 'Customer wants 2 lines' });
  const msg = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'enquiry', entity_id: 'ENQ-SB1', kind: 'additional_info', body: 'Customer also needs a printer.' });
  check('dealer request and message saved', [200, 201].includes(qr.status) && [200, 201].includes(msg.status), `${qr.status} ${msg.status}`);

  // ------------------------------------------------ F: the engineer
  await openAs(SE);
  await openView('tasks');
  const strip = await soft("document.querySelector('#view-tasks .smd-dealer')?.textContent", 'My Day dealer strip', 20000);
  check('F: My Day shows "Dealers waiting for you" with both items', /Dealers waiting for you/.test(strip || '') && (await ev("document.querySelectorAll('#view-tasks .smd-dealer li').length")) === 2, strip);
  await shot('F-myday-strip.png');
  await ev("document.querySelector('#view-tasks .smd-dealer [data-smd=\"open\"][data-lead=\"ENQ-SB1\"]').click(); true");
  const opened = await soft(wsOpenFor('Asha Sample'), 'workspace from My Day', 15000);
  const dcard = await soft("document.getElementById('qqDealerCard')?.textContent", 'dealer card', 15000);
  const aboveTabs = await ev("(()=>{const c=document.getElementById('qqDealerCard'), t=document.querySelector('.qq-ws-tabs'); return !!(c&&t) && !!(c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)})()");
  const nTabs = await ev("document.querySelectorAll('.qq-ws-tabs [data-ws-tab]').length");
  check('F: Open goes to the customer window; the dealer card sits above the tabs (still six tabs)', !!opened && /printer/.test(dcard || '') && /asked for a quotation/.test(dcard || '') && aboveTabs && nTabs === 6, `${opened} ${aboveTabs} tabs=${nTabs} ${String(dcard).slice(0, 200)}`);
  const inSales = await ev("!!document.querySelector('#qqWsDealerQuotes') && /Dealer quotation requests/.test(document.getElementById('qqWsDealerQuotes').textContent)");
  check('F: the quotation request is listed in the Sales tab', inSales);
  await shot('F-workspace-card.png');
  await ev("document.querySelector('#qqDealerCard [data-dlr-reply]').click(); true");
  await soft("!!document.querySelector('#qqDealerCard [data-dlr-box]:not([hidden]) textarea')", 'reply box', 5000);
  await ev("(()=>{const t=document.querySelector('#qqDealerCard [data-dlr-box]:not([hidden]) textarea'); t.value='Noted, I will add the printer.'; t.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#qqDealerCard [data-dlr-send]').click(); return true})()");
  const after = await soft("(()=>{const c=document.getElementById('qqDealerCard'); return c && !/printer/.test(c.textContent) && /asked for a quotation/.test(c.textContent) ? c.textContent : ''})()", 'card after reply', 15000);
  const saved = db.prepare("SELECT COUNT(*) AS n FROM dealer_messages WHERE from_dealer = 0 AND body LIKE '%add the printer%'").get().n;
  check('F: the reply is sent from the card; the message leaves the card, the quotation request stays', !!after && saved === 1, `saved=${saved} ${String(after).slice(0, 160)}`);
  await closeWs();

  // ------------------------------------------------ D: Inside Sales menu item
  await openAs(IS);
  const item = await soft("(()=>{const b=document.querySelector('#shdNav [data-shd-view=\"dealeradmin>claims\"]'); return b && b.offsetParent ? b.textContent : ''})()", 'IS menu item', 15000);
  check('D: Inside Sales has a "Dealer Duplicate Checks" menu item', /Dealer Duplicate Checks/.test(item || ''), item);
  await ev("document.querySelector('#shdNav [data-shd-view=\"dealeradmin>claims\"]')?.click(); true");
  const queue = await soft("document.getElementById('view-dealeradmin')?.classList.contains('active') && !!document.getElementById('dlaPane') && !/Loading/.test(document.getElementById('dlaPane').textContent) ? document.getElementById('dlaPane').textContent : ''", 'claims queue', 15000);
  check('D: the menu item opens the duplicate-check queue', !!queue, String(queue).slice(0, 200));
  await shot('D-is-claims.png');

  const real = [...new Set(problems)].filter((p) => !/favicon|\/api\/geo|location/i.test(p));
  check('no page errors or refused requests', real.length === 0, J(real));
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
