'use strict';

// 19 Dec 2026 - Product Resource Library on the real screens (headless Chrome, isolated disposable database, fictional
// customer, nothing sent): Sales Engineer customer window (suggestions, preview, photos, share with honest statuses,
// confirm, repeat warning, catalogue, company brochure, History, phone), Super Admin (family approval with preview,
// machine detail, company brochure upload + publish, monitoring, permissions, audit) and IT Administrator (upload waits
// for approval, read-only permissions, refresh keeps approvals).
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'resource-library-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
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
async function shot(name, sel) {
  const dir = process.env.QA_SHOT_DIR; if (!dir) return;
  // the location prompt can come back after check-in; answer it, then show the part being checked
  await ev("(()=>{const b=[...document.querySelectorAll('button[data-a=\"0\"]')].find(x=>/No, thanks/.test(x.textContent)&&x.offsetParent); if(b) b.click(); return true})()").catch(() => {});
  if (sel) await ev(`(()=>{const e=document.querySelector(${J(sel)}); if(e) e.scrollIntoView({block:'start'}); return true})()`).catch(() => {});
  await sleep(350);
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

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SA = users.admin; const now = Date.now();
  const IT = Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,is_active,must_change_password,availability_status,created_at)
    VALUES('RL Browser IT','rl-bit@technopac.test','x','staff','crm_admin','all_india',1,0,'Active',?)`).run(now).lastInsertRowid);
  for (const x of ['lead-first-contact-sla', 'assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake']) { try { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); } catch (_) { /* optional */ } }
  tb.checkInToday(db, [SE]);
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,request_type,disposition,first_contacted_at,first_valid_contact_at)
    VALUES ('ENQ-RB-1','Ravi Demo','Ravi Honey Foods (demo)','9000033333','ravi@example.test','Website','Honey stick packing machine for 10 g pouches','Karnataka','Bengaluru','Karnataka','contacted',?,?,4,?,'sales','interested',?,?)`).run(SE, now - 3600000, now - 7200000, now - 3000000, now - 3000000);
  // product data: snapshot import + approvals done the way the Super Admin would (service calls, isolated DB)
  const rl = require('../services/resource-library');
  const U = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
  rl.importSnapshot(U(IT));
  const honey = db.prepare("SELECT * FROM rl_machines WHERE name LIKE 'Honey stick pouch%'").get();
  rl.approveMachine(U(SA), honey.id, 'Checked (test)');
  rl.approveFamily(U(SA), 'Filling machines', 'Checked (test)');
  const tmp = path.join(process.env.TEST_TEMP_ROOT, 'files'); fs.mkdirSync(tmp, { recursive: true });
  const pdfA = path.join(tmp, 'Company-Brochure-2027.pdf'); fs.writeFileSync(pdfA, '%PDF-1.4\n% demo company brochure A (fictional)\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const pdfB = path.join(tmp, 'Company-Brochure-2027-rev2.pdf'); fs.writeFileSync(pdfB, '%PDF-1.4\n% demo company brochure B (fictional)\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

  server = await tb.startTestServer({ timeoutMs: 120000, env: { RESOURCE_MEDIA_OFFLINE: '1' } });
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
  const stub = "window.__opened=[]; window.open=(u)=>{ window.__opened.push(String(u||'')); return null; }; window.prompt=()=>'checked in the test'; true";

  // ================================================================ Sales Engineer: customer window
  await openAs(SE); await ev(stub);
  await ev("window.openQuickCall('ENQ-RB-1'); true"); await waitFor(wsOpenFor('Ravi Demo'), 'workspace');
  const nextBtn = await soft("!!document.querySelector('#qqNext [data-next-go=\"resources\"]')", 'Next step offers Brochure & catalogue', 15000);
  check('Next step: "Brochure & catalogue" is one tap away', nextBtn);
  if (nextBtn) await ev("document.querySelector('#qqNext [data-next-go=\"resources\"]').click(); true"); else await ev("document.getElementById('qqWsTab-docs').click(); true");
  check('Next step button opens the Documents tab with Brochures & resources', (await soft("document.querySelector('.qq-ws-tabs [aria-selected=\"true\"]')?.dataset.wsTab==='docs' && !!document.querySelector('#qqRes .rl-block')", 'resources shown', 20000)) === true);
  const sug = await waitFor("(()=>{const l=[...document.querySelectorAll('#qqRes .rl-list .rl-item b')].map(b=>b.textContent); return l.length?l:null})()", 'suggestions', 15000).catch(() => []);
  check('Suggestions: the honey stick machine is suggested from the requirement, labelled "please check"', /honey stick/i.test(sug[0] || '') && await ev("/please check/i.test(document.querySelector('#qqRes .rl-why')?.textContent||'')"), J(sug));
  await shot('RL01_SE_resources_suggestions.png', '#qqRes');
  await ev("document.querySelector('#qqRes [data-rl-m] [data-rl-act=\"preview\"]').click(); true");
  check('Preview opens the approved brochure PDF', await soft("window.__opened.some(u=>/\\/api\\/resources\\/files\\/RES-\\d+\\/view/.test(u))", 'preview opened', 15000) === true, J(await ev('window.__opened')));
  await ev("document.querySelector('#qqRes [data-rl-m] [data-rl-act=\"media\"]').click(); true");
  check('Photos & videos: the approved photo is shown', await soft("document.querySelectorAll('#qqRes .rl-media img').length>0", 'photos', 10000) === true);
  await shot('RL02_SE_photos_videos.png', '#qqRes .rl-media');
  await ev("document.querySelector('#qqRes [data-rl-m] [data-rl-act=\"share\"]').click(); true");
  await waitFor("!!document.querySelector('#qqRes [data-rl-form]')", 'share form');
  check('Share form: WhatsApp-on-device first, e-mail marked "not set up", CRM WhatsApp disabled without a provider', await ev("(()=>{const f=document.querySelector('#qqRes [data-rl-form]'); return f.querySelector('input[value=\"whatsapp_app\"]').checked && /not set up/.test(f.textContent) && f.querySelector('input[value=\"whatsapp\"]').disabled})()"));
  await shot('RL03_SE_share_form.png', '#qqRes [data-rl-form]');
  await ev("document.querySelector('#qqRes [data-rl-form] button[type=submit]').click(); true");
  check('WhatsApp opened with the customer number; recorded as "Sharing initiated" (not sent)', await soft("window.__opened.some(u=>/^https:\\/\\/wa\\.me\\/919000033333\\?text=/.test(u)) && [...document.querySelectorAll('#qqRes .rl-hist .rl-chip')].some(c=>/Sharing initiated/.test(c.textContent))", 'initiated', 15000) === true);
  check('Nothing is booked before the engineer confirms', db.prepare("SELECT COUNT(*) n FROM rl_shares WHERE lead_id='ENQ-RB-1' AND status='sharing_initiated'").get().n === 1 && db.prepare("SELECT COUNT(*) n FROM rl_shares WHERE follow_up_at IS NOT NULL").get().n === 0);
  await shot('RL04_SE_sharing_initiated_confirm.png', '#qqRes .rl-hist');
  await ev("document.querySelector('#qqRes [data-rl-confirm$=\":1\"]').click(); true");
  check('"Yes, I sent it" → "Sent (confirmed by the employee)" and a follow-up call booked', await soft("[...document.querySelectorAll('#qqRes .rl-hist .rl-chip')].some(c=>/confirmed by the employee/.test(c.textContent))", 'confirmed', 15000) === true && await soft(() => db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id='ENQ-RB-1' AND status IN ('open','scheduled')").get().n === 1, 'follow-up task', 8000) === true);
  // the same brochure again: warning, then "Send again"
  await ev("document.querySelector('#qqRes [data-rl-m] [data-rl-act=\"share\"]').click(); true");
  await waitFor("!!document.querySelector('#qqRes [data-rl-form]')", 'share form again');
  await ev("document.querySelector('#qqRes [data-rl-form] input[value=\"email\"]').click(); document.querySelector('#qqRes [data-rl-form] button[type=submit]').click(); true");
  check('Repeat share: a warning with the last share, nothing sent yet', await soft("/Already shared on/.test(document.querySelector('#qqRes [data-rl-out]')?.textContent||'') && !!document.querySelector('#qqRes [data-rl-again]')", 'repeat warning', 15000) === true);
  await shot('RL05_SE_repeat_warning.png', '#qqRes [data-rl-out]');
  await ev("document.querySelector('#qqRes [data-rl-again]').click(); true");
  check('E-mail without a provider: "Not sent — provider not set up" (never "Sent")', await soft("[...document.querySelectorAll('#qqRes .rl-hist .rl-chip')].some(c=>/provider not set up/.test(c.textContent))", 'not sent', 15000) === true);
  // catalogue and company brochure
  await ev("(()=>{const s=document.querySelector('#qqRes [data-rl-fam]'); s.value='Filling machines'; document.querySelector('#qqRes [data-rl-cat=\"family\"]').click(); return true})()");
  check('Catalogue: "Filling machines" catalogue made with Preview and Share', await soft("!!document.querySelector('#qqRes [data-rl-catslot] a[href*=\"/view\"]') && !!document.querySelector('#qqRes [data-rl-share-file]')", 'catalogue', 30000) === true);
  check('Company brochure: DEMO label, Share disabled', await ev("/DEMO/.test(document.querySelector('#qqRes [data-rl-company]').closest('.rl-block').textContent) && document.querySelector('#qqRes [data-rl-company]').disabled"));
  await ev("(()=>{const f=document.querySelector('#qqRes [data-rl-search]'); f.querySelector('input').value='weigher'; f.requestSubmit(); return true})()");
  check('Search finds approved machines', await soft("document.querySelectorAll('#qqRes [data-rl-results] .rl-item').length>0", 'search', 10000) === true);
  await shot('RL06_SE_catalogue_company_search.png', '#qqRes [data-rl-catslot]');
  await ev("document.getElementById('qqWsTab-hist').click(); true");
  check('History tab lists the shares as "Brochure / resource shared"', await soft("[...document.querySelectorAll('#qqWsHist *')].some(e=>/Brochure \\/ resource shared/.test(e.textContent))", 'history', 15000) === true);
  // phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ev("document.getElementById('qqWsTab-docs').click(); true"); await sleep(600);
  check('Phone 390 px: the resources block fits without sideways scrolling', await ev("(()=>{const r=document.getElementById('qqRes'); return r && r.scrollWidth<=r.clientWidth+2})()"));
  await shot('RL07_SE_phone.png', '#qqRes');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await closeWs();

  // ================================================================ Super Admin: Company & Product Resources
  await openAs(SA); await ev(stub);
  await ev("window.saConsoleGo('settings', { tab: 'resources' }); true");
  check('Super Admin: System Settings › Company & product resources opens', await soft("!!document.querySelector('#sacEmbed .rla .rla-table tbody tr')", 'admin screen', 30000) === true);
  await shot('RL08_SA_machines.png');
  await ev("(()=>{const b=document.querySelector('#sacEmbed .rla'); b.querySelector('[data-f=\"family\"]').value='Bagging mc'; b.querySelector('[data-rla-filter]').click(); return true})()");
  await waitFor("!!document.querySelector('#sacEmbed [data-rla-famprev]')", 'family review button');
  await ev("document.querySelector('#sacEmbed [data-rla-famprev]').click(); true");
  check('Family approval: preview shows what will and will not be approved before anything changes', await soft("/values will be approved/.test(document.querySelector('#sacEmbed [data-rla-famslot]')?.textContent||'') && /will NOT be approved/.test(document.querySelector('#sacEmbed [data-rla-famslot]').textContent)", 'family preview', 15000) === true && db.prepare("SELECT COUNT(*) n FROM rl_machines WHERE family='Bagging mc' AND status='approved'").get().n === 0);
  await shot('RL09_SA_family_preview.png', '#sacEmbed [data-rla-famslot]');
  await ev("document.querySelector('#sacEmbed [data-rla-famok]').click(); true");
  check('Family approval: one click approves the family', await soft(() => db.prepare("SELECT COUNT(*) n FROM rl_machines WHERE family='Bagging mc' AND status='approved'").get().n >= 10, 'family approved', 20000) === true);
  await waitFor("!!document.querySelector('#sacEmbed .rla [data-f=\"family\"]') && /machines approved/.test(document.querySelector('#sacEmbed [data-rla-msg]')?.textContent||'')", 'list redrawn after approval', 20000);
  await ev(`(()=>{const b=document.querySelector('#sacEmbed .rla'); b.querySelector('[data-f="family"]').value=''; b.querySelector('[data-f="q"]').value='honey stick'; b.querySelector('[data-rla-filter]').click(); return true})()`);
  await waitFor("!!document.querySelector('#sacEmbed [data-rla-open]')", 'machine row');
  await ev("document.querySelector('#sacEmbed [data-rla-open]').click(); true");
  check('Machine detail: every value with its source, status and held reason', await soft("!!document.querySelector('#sacEmbed .rla-detail') && /AI draft/.test(document.querySelector('#sacEmbed .rla-detail').textContent) && /Held/.test(document.querySelector('#sacEmbed .rla-detail').textContent)", 'detail', 15000) === true);
  await shot('RL10_SA_machine_detail.png', '#sacEmbed .rla-detail');
  await ev("[...document.querySelectorAll('#sacEmbed [data-rla-tab]')].find(b=>b.dataset.rlaTab==='company').click(); true");
  await waitFor("!!document.querySelector('#sacEmbed [data-rla-up]')", 'company tab');
  await setFile('#sacEmbed [data-rla-up] input[type=file]', pdfA);
  await ev("(()=>{const f=document.querySelector('#sacEmbed [data-rla-up]'); f.approve_now.checked=true; f.requestSubmit(); return true})()");
  check('Super Admin uploads the company brochure and publishes it', await soft("/approved/.test(document.querySelector('#sacEmbed .rla-card')?.textContent||'') && !/DEMO/.test(document.querySelector('#sacEmbed .rla-card').textContent)", 'published', 20000) === true);
  await shot('RL11_SA_company_brochure.png');
  for (const [tab, shotName, test] of [['monitor', 'RL12_SA_monitoring.png', "!!document.querySelector('#sacEmbed .rla-tiles')"], ['settings', 'RL13_SA_permissions.png', "!!document.querySelector('#sacEmbed [data-save]')"], ['audit', 'RL14_SA_audit.png', "document.querySelectorAll('#sacEmbed .rla-table tbody tr').length>3"]]) {
    await ev(`[...document.querySelectorAll('#sacEmbed [data-rla-tab]')].find(b=>b.dataset.rlaTab==='${tab}').click(); true`);
    check(`Super Admin: ${tab} tab`, await soft(test, tab, 15000) === true); await shot(shotName);
  }

  // ================================================================ IT Administrator
  await openAs(IT); await ev(stub);
  await soft("!!document.querySelector('.it-admin-tab-btn[data-tab=\"resources\"]')", 'IT tabs', 20000);
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"resources\"]').click(); true");
  check('IT Administration: Company & product resources opens (maintenance, not approval)', await soft("/Customer-facing content is approved by the Super Admin/.test(document.querySelector('.rla')?.textContent||'')", 'IT screen', 20000) === true);
  await ev("[...document.querySelectorAll('.rla [data-rla-tab]')].find(b=>b.dataset.rlaTab==='company').click(); true");
  await waitFor("!!document.querySelector('.rla [data-rla-up]')", 'IT company tab');
  check('IT: no "approve now" option', await ev("!document.querySelector('.rla [data-rla-up] [name=approve_now]')"));
  await setFile('.rla [data-rla-up] input[type=file]', pdfB);
  await ev("document.querySelector('.rla [data-rla-up]').requestSubmit(); true");
  check('IT uploads a new version: it waits for the Super Admin (no publish button for IT)', await soft("/Waiting for approval/.test(document.querySelector('.rla')?.textContent||'') && !document.querySelector('.rla [data-fapprove]')", 'pending', 20000) === true);
  await shot('RL15_IT_upload_waits_for_approval.png');
  await ev("[...document.querySelectorAll('.rla [data-rla-tab]')].find(b=>b.dataset.rlaTab==='settings').click(); true");
  check('IT: permissions are read-only', await soft("!!document.querySelector('.rla [data-set]') && [...document.querySelectorAll('.rla [data-set]')].every(i=>i.disabled) && !document.querySelector('.rla [data-save]')", 'read only', 15000) === true);
  await ev("[...document.querySelectorAll('.rla [data-rla-tab]')].find(b=>b.dataset.rlaTab==='review').click(); true");
  await waitFor("!!document.querySelector('.rla [data-rla-refresh]')", 'refresh button');
  await ev("document.querySelector('.rla [data-rla-refresh]').click(); true");
  check('IT: Refresh product data keeps approvals ("0 new machines")', await soft("/Product data refreshed: 0 new machines/.test(document.querySelector('.rla [data-rla-msg]')?.textContent||'')", 'refreshed', 30000) === true && db.prepare("SELECT COUNT(*) n FROM rl_machines WHERE status='approved'").get().n >= 60);
  await shot('RL16_IT_refresh.png');

  // ================================================================ Sales Engineer sees the published brochure
  await openAs(SE); await ev(stub);
  await ev("window.openQuickCall('ENQ-RB-1'); true"); await waitFor(wsOpenFor('Ravi Demo'), 'workspace again');
  await ev("document.getElementById('qqWsTab-docs').click(); true");
  check('Sales Engineer: the published company brochure can now be shared (IT\'s upload is not used until approved)', await soft("!!document.querySelector('#qqRes [data-rl-company]') && !document.querySelector('#qqRes [data-rl-company]').disabled && !/DEMO/.test(document.querySelector('#qqRes [data-rl-company]').closest('.rl-block').textContent)", 'company share enabled', 20000) === true);
  const real = [...new Set(problems)].filter((p) => !/favicon|\/api\/geo|location/i.test(p) && !/ 409 /.test(` ${p} `) && !/^409 /.test(p));
  check('no page errors or unexpected refused requests (409 = the repeat warning, expected)', real.length === 0, J(real));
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
