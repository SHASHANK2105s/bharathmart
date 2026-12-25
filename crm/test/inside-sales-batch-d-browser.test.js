'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 Batch D in a real browser (headless Chrome): Super Admin integration statuses and the
 * source switch (reason dialog), the unanswered-call rules card and the wrong-number pause field; IT Administrator tabs
 * (integrations, failed captures without customer details, location master, notification delivery, backups with real
 * check results and Back up now); Inside Sales full Action Queue paging past 100, the New Enquiry shortcut on the
 * Enquiries page, and the phone menu with five items plus More. Isolated database, server and backup folders,
 * fictional records (test/_inside-sales-batch-c-seed.js). Screenshots go to SHOTS_DIR when it is set (never committed).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
const ENV = { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'batch-d-browser-webhook-secret-01' };
tb.setup({ name: 'inside-sales-batch-d-browser', isolate: true, env: ENV });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seed, H } = require('./_inside-sales-batch-c-seed');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOTS = process.env.SHOTS_DIR || null;

let ws; let chrome; let server; let nextId = 0; const problems = [];
const pending = new Map(); const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id || null }, SECRET, { expiresIn: '1h' }); };
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 60000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, timeout = 30000) { const until = Date.now() + timeout; while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(150); } return null; }
const vis = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; })()`;
const text = (sel) => `(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`;
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64'));
}
async function openAs(uid, w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && !!window.tpRights'), 'app loaded', 60000);
  await sleep(1200);
}
async function api(uid, method, route, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'X-Change-Reason': 'Automated verification (test data)', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  return { status: res.status, body: j };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const S = seed(db, users); const { IS, IT, SE } = S; const SA = users.admin;
  tb.checkInToday(db, [IS, SE, S.SE2, IT]);
  // 105 more unassigned enquiries, so the Action Queue has more than 100 pending records.
  const stmt = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type) VALUES (?,?,?,?, 'Karnataka', 'Hubballi', 'Karnataka', 'Website', 'VFFS machine', 'new', NULL, ?, 'sales')");
  const t0 = Date.now() - 3 * H;
  db.transaction(() => { for (let i = 1; i <= 105; i += 1) stmt.run(`ENQ-DQ${String(i).padStart(3, '0')}`, `Queue Sample ${i}`, `Queue Foods ${i} (sample)`, `98004${String(i).padStart(5, '0')}`, t0 + i * 1000); })();
  const mirrorDir = path.join(process.env.TEST_TEMP_ROOT, 'mirror-copy'); fs.mkdirSync(mirrorDir, { recursive: true }); fs.mkdirSync(process.env.BACKUP_DIR, { recursive: true });
  const junk = path.join(process.env.BACKUP_DIR, 'technopac-backup-2026-12-01-1000000000000.sqlite');
  fs.writeFileSync(junk, 'not a database (sample)'); const old = (Date.now() - 5 * 86400000) / 1000; fs.utimesSync(junk, old, old);
  server = await tb.startTestServer({ env: { ...ENV, BACKUP_MIRROR_DIR: mirrorDir } });
  // A real website delivery, so one connection is "Verified working".
  await fetch(`${server.baseUrl}/api/leads/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Webhook-Secret': ENV.LEAD_WEBHOOK_SECRET }, body: JSON.stringify({ name: 'Web Sample', phone: '9800500001', company: 'Web Foods (sample)', state: 'Karnataka', city: 'Bengaluru', product: 'VFFS machine', source: 'Website' }) });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-isd')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs && tabs.find((t) => t.type === 'page'); }, 'Chrome', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Page.javascriptDialogOpening') { problems.push(`dialog: ${m.params.message}`); ws.send(JSON.stringify({ id: ++nextId, method: 'Page.handleJavaScriptDialog', params: { accept: true } })); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // ============================================================================ Super Admin
  await openAs(SA, 1440, 900);
  await ev("window.saConsoleGo('integrations'); true");
  await waitFor(() => ev("document.querySelectorAll('#view-saconsole [data-int]').length >= 11"), 'integrations table', 20000);
  const intRows = await ev("[...document.querySelectorAll('#view-saconsole [data-int]')].map(r => [r.dataset.int, (r.querySelector('.scc-chip') || {}).textContent || ''])");
  const st = Object.fromEntries(intRows || []);
  check('SA Integrations: every connection with its real status (Website verified, Bharat Mart not configured (no seller allowlist), Chatbot not implemented, Meta not configured)',
    st.website === 'Verified working' && st.bharat_mart === 'Not configured' && st.chatbot === 'Not implemented' && st.meta_ads === 'Not configured', JSON.stringify(intRows));
  await shot('d01-sa-integrations');
  await ev("document.querySelector('#view-saconsole [data-int=\"website\"] [data-int-switch]').click(); true");
  await waitFor(() => ev(vis('#sacReasonForm')), 'reason dialog', 10000);
  await shot('d02-sa-switch-reason');
  await ev("document.getElementById('sacReasonText').value = 'Sample: website form under repair'; document.querySelector('#sacReasonForm button[type=submit]').click(); true");
  const disabled = await waitFor(() => ev("((document.querySelector('#view-saconsole [data-int=\"website\"] .scc-chip') || {}).textContent || '') === 'Disabled'"), 'disabled chip', 15000);
  const apiWeb = (await api(SA, 'GET', '/sa-console/integrations')).body.items.find((i) => i.key === 'website');
  check('SA switch: the reason dialog saves, the row reads "Disabled" after reload, and the server has the switch with the reason',
    !!disabled && apiWeb.status === 'disabled' && apiWeb.switch_reason === 'Sample: website form under repair', `${apiWeb.status} ${apiWeb.switch_reason}`);
  await shot('d03-sa-switched-off');
  await ev("window.saConsoleGo('panels', { panel: '2-7', ps: 'assignment' }); true");
  await waitFor(() => ev("!!document.getElementById('sacCallsF')"), 'calls form', 20000);
  const callsForm = await ev("(() => { const f = document.getElementById('sacCallsF'); return { retry: f.elements.retry && f.elements.retry.value, close: f.elements.closeAfter && f.elements.closeAfter.value }; })()");
  await ev("(() => { const f = document.getElementById('sacCallsF'); f.elements.retry.value = '4'; f.requestSubmit(); })(); true");
  await waitFor(() => ev(vis('#sacReasonForm')), 'reason dialog', 10000);
  await ev("document.getElementById('sacReasonText').value = 'Sample: retry sooner'; document.querySelector('#sacReasonForm button[type=submit]').click(); true");
  const saved = await waitFor(async () => { const r = await api(SA, 'GET', '/settings/assignment-rules'); return Number(r.body.no_answer_retry_hours) === 4 ? r.body : null; }, 'saved', 15000);
  check('SA unanswered-call rules card: shows the saved values and a change is saved on the server', callsForm && Number(callsForm.retry) >= 1 && !!saved, `${JSON.stringify(callsForm)} saved=${!!saved}`);
  await waitFor(() => ev("(() => { const f = document.getElementById('sacCallsF'); return !!f && f.elements.retry.value === '4'; })()"), 'calls form reloaded', 20000);
  await ev("(() => { const f = document.getElementById('sacCallsF'); if (f) f.scrollIntoView({ block: 'center' }); })(); true"); await sleep(300);
  await shot('d04-sa-unanswered-calls');
  await ev("window.saConsoleGo('panels', { panel: '2-7', ps: 'sla' }); true");
  const pauses = await waitFor(() => ev("(() => { const i = document.querySelector('#view-saconsole [name=pauses]'); return i ? i.value : null; })()"), 'pauses field', 20000);
  check('SA SLA rules: the wrong-number pause limit field shows the saved value', pauses !== null && Number(pauses) >= 0, `pauses=${pauses}`);
  await shot('d05-sa-sla-pauses');

  // ============================================================================ IT Administrator
  await openAs(IT, 1440, 900);
  await waitFor(() => ev("!!document.querySelector('.it-admin-tab-btn[data-tab=\"integrations\"]')"), 'IT tabs', 25000);
  const tabTexts = await ev("[...document.querySelectorAll('.it-admin-tab-btn')].map(b => b.dataset.tab)");
  check('IT tabs: Integrations, Failed captures, Location master, Notification delivery and Backups are there', ['integrations', 'captures', 'locations', 'notifhealth', 'backups'].every((t) => (tabTexts || []).includes(t)), JSON.stringify(tabTexts));
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"integrations\"]').click(); true");
  const itInt = await waitFor(() => ev("(() => { const t = document.body.innerText; return /Not implemented/i.test(t) && /Disabled/i.test(t) && /Not configured/i.test(t) ? t : null; })()"), 'IT integrations', 20000);
  check('IT Integrations: the same statuses (Bharat Mart not configured, Chatbot not implemented, Website disabled by the Super Admin), no secret values', !!itInt && !/batch-d-browser-webhook-secret/.test(itInt || ''), (itInt || '').slice(0, 200));
  await shot('d06-it-integrations');
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"captures\"]').click(); true");
  const capT = await waitFor(() => ev("(() => { const b = document.querySelector('[data-itis-retry]'); return b ? document.body.innerText : null; })()"), 'captures', 20000);
  check('IT Failed captures: the technical list with Retry, without customer names or phone numbers', !!capT && !/Kulkarni|98001000/.test(capT || ''), (capT || '').slice(0, 160));
  await shot('d07-it-failed-captures');
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"locations\"]').click(); true");
  const locT = await waitFor(() => ev("document.querySelector('[data-itis-loc-search]') ? document.body.innerText : null"), 'locations', 20000);
  check('IT Location master: PIN / city search and the note that new rows wait for the Super Admin', !!locT && /Super Admin/.test(locT || ''), '');
  await shot('d08-it-location-master');
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"notifhealth\"]').click(); true");
  const nT = await waitFor(() => ev("(() => { const t = document.body.innerText; return /Outgoing e-mail/.test(t) && /WhatsApp/.test(t) ? t : null; })()"), 'notification health', 20000);
  check('IT Notification delivery: e-mail and WhatsApp channel status shown', !!nT, '');
  await shot('d09-it-notification-delivery');
  await ev("document.querySelector('.it-admin-tab-btn[data-tab=\"backups\"]').click(); true");
  const bT = await waitFor(() => ev("(() => { const t = document.body.innerText; return /Back up now/i.test(t) && /Not checked yet/i.test(t) ? t : null; })()"), 'backups', 20000);
  check('IT Backups: the copy shows "Not checked yet" (no fixed success badge)', !!bT && !/Header Validated/.test(bT || ''), '');
  await ev("document.querySelector('[data-itis-verify]').click(); true");
  const failedT = await waitFor(() => ev("/Checked: failed/i.test(document.body.innerText)"), 'verify', 20000);
  check('IT Backups: "Check this copy" on a damaged copy shows "Checked: failed"', !!failedT, '');
  await ev("document.querySelector('[data-itis-backup-run]').click(); true");
  const runT = await waitFor(() => ev("/made and checked/i.test(document.body.innerText) && /Copied and checked/i.test(document.body.innerText)"), 'backup run', 60000);
  check('IT Backups: Back up now makes a checked copy and the second copy reads "Copied and checked"', !!runT, '');
  await shot('d10-it-backups');

  // ============================================================================ Inside Sales
  await openAs(IS, 1440, 900);
  await waitFor(() => ev("!!document.querySelector('#isdActionQueue')"), 'dashboard', 25000);
  const sum = await ev(`({ total: ${text('#isdActionQueue .isd-total')}, open: (document.querySelector('[data-aq-open]') || {}).textContent || '' })`);
  check('Action Queue: the total counts every open record (over 100) and offers the full queue', /^\s*1[0-9]{2} open/.test(sum.total) && /full queue/i.test(sum.open), JSON.stringify(sum));
  await ev("document.querySelector('[data-aq-open]').click(); true");
  const f1 = await waitFor(() => ev("(document.querySelector('[data-aq-full]') || {}).textContent || null"), 'full queue', 20000);
  await shot('d11-is-full-queue-page1');
  await ev("document.querySelector('[data-aq-page=\"1\"]').click(); true");
  const f2 = await waitFor(() => ev("(() => { const t = (document.querySelector('[data-aq-full]') || {}).textContent || ''; return /items 101/.test(t) ? t : null; })()"), 'page 2', 20000);
  const rows2 = await ev("document.querySelectorAll('#isdActionQueue tbody tr').length");
  check('Action Queue: the full queue pages past 100 (items 101 onward are shown)', /items 1–100 of 1\d\d/.test(f1 || '') && !!f2 && rows2 >= 6, `${f1} | ${f2} rows=${rows2}`);
  await shot('d12-is-full-queue-page2');
  await ev("document.querySelector('#shdNav [data-shd-view=\"isp>enquiries\"]').click(); true");
  const pageNew = await waitFor(() => ev(`(${vis('#view-enquiries #newEnquiryBtn2')}) && /New Enquiry/.test(document.getElementById('newEnquiryBtn2').textContent)`), 'Enquiries New Enquiry', 20000);
  await shot('d13a-is-enquiries-page');
  check('Enquiries page keeps its New Enquiry shortcut (the header copies stay hidden)', !!pageNew && !(await ev(vis('#headerNewEnquiryBtn'))) && !(await ev(vis('#newEnquiryBtn'))), '');
  await ev("document.getElementById('newEnquiryBtn2').click(); true");
  const form = await waitFor(() => ev(vis('#modalEnquiry')), 'enquiry form', 15000);
  check('The shortcut opens the New Enquiry form', !!form, '');
  await shot('d13-is-enquiries-new-enquiry');

  // Phone: five items and More.
  await openAs(IS, 390, 844, true);
  await waitFor(() => ev("!!document.getElementById('shdMobMore')"), 'More', 20000);
  const mob = await ev(`(() => { const items = [...document.querySelectorAll('#shdNav > .shd-nav-item, #shdNav .shd-nav-items > .shd-nav-item, #shdNav [data-shd-view]')].filter(b => !b.closest('#shdMobSheet') && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0);
    return { labels: items.map(b => b.textContent.trim()), more: ${vis('#shdMobMore')}, wide: document.documentElement.scrollWidth }; })()`);
  check('Phone (390 px): five menu items plus More, no sideways scroll', mob && mob.labels.filter((l) => l !== 'More').length === 5 && mob.more && mob.wide <= 390, JSON.stringify(mob));
  await shot('d14-is-phone-menu');
  await ev("document.getElementById('shdMobMore').click(); true");
  const sheet = await waitFor(() => ev(`(() => { const s = document.getElementById('shdMobSheet'); return s && !s.hidden ? [...s.querySelectorAll('[data-shd-mob-view]')].map(b => b.textContent.trim()) : null; })()`), 'sheet', 10000);
  check('Phone: More opens the remaining items', Array.isArray(sheet) && sheet.length >= 2, JSON.stringify(sheet));
  await shot('d15-is-phone-more');
  const target = await ev("(() => { const b = document.querySelector('#shdMobSheet [data-shd-mob-view]'); const v = b.dataset.shdMobView; b.click(); return v; })()");
  await sleep(800);
  const after = await ev("({ hidden: document.getElementById('shdMobSheet').hidden, moreActive: document.getElementById('shdMobMore').classList.contains('active'), oneItemPerScreen: new Set([...document.querySelectorAll('#shdNav [data-shd-view]')].map(b => b.dataset.shdView)).size === document.querySelectorAll('#shdNav [data-shd-view]').length })");
  check('Phone: choosing an item in More opens it, closes the sheet and marks More as the current place', after.hidden === true && after.moreActive === true && after.oneItemPerScreen === true, `${target} ${JSON.stringify(after)}`);
  await shot('d16-is-phone-more-item');

  const real = problems.filter((p) => !/favicon/.test(p));
  check('No uncaught script error, browser dialog or server error during the run', real.length === 0, real.join(' | '));
}

run().then(async () => {
  try { ws && ws.close(); } catch (_) { /* closed */ }
  if (chrome) chrome.kill();
  if (server) await tb.stopChild(server.child);
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
}).catch(async (e) => { console.error(e); try { ws && ws.close(); } catch (_) { /* closed */ } if (chrome) chrome.kill(); if (server) await tb.stopChild(server.child); process.exit(1); });
