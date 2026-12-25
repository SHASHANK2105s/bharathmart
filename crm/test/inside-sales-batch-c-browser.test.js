'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 Batch C in a real browser (headless Chrome): the six-item menu with Notifications and
 * My Attendance as utilities, the one-person Dashboard and its Action Queue, Resolve opening the right queue, New Enquiry
 * opening directly with the corrected fields and the "Enquiry created" result, one status pill (DEF-IS-23), Import Leads
 * hidden (DEF-IS-21), Dealer Desk tabs (DEF-IS-22), notification links, Reports matching the Dashboard, and the 390 px
 * phone layout (DEF-IS-31). Isolated database and server, fictional records (test/_inside-sales-batch-c-seed.js).
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-batch-c-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { seed } = require('./_inside-sales-batch-c-seed');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let ws; let chrome; let server; let nextId = 0; let problems = [];
const pending = new Map(); const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id || null }, SECRET, { expiresIn: '2h' }); };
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

async function openAs(uid, w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && !!window.tpRights'), 'app loaded', 60000);
  await sleep(1200);
}
async function navTo(view) { await ev(`document.querySelector('#shdNav [data-shd-view=${JSON.stringify(view)}]').click(); true`); await sleep(400); }

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const S = seed(db, users); const { IS, IT, SE } = S;
  tb.checkInToday(db, [IS, SE, S.SE2, IT]);
  const N = require('../routes/notifications').insertNotification;
  N('order_event', 0, { entity_id: `dlmsg:1:${IS}`, user_id: IS, title: 'Dealer message: Sahyadri Packaging Partners (sample)', message: 'Can you confirm this customer?' });
  N('order_event', 0, { entity_id: `dlclaim:DCL-0001:${IS}`, user_id: IS, title: 'Dealer duplicate check DCL-0001', message: 'Matches ENQ-C08' });
  N('is_exception_alert', 0, { entity_id: `is-exc:1:possible_duplicate:raised:${IS}`, user_id: IS, title: 'Possible duplicate held: ENQ-C02', message: 'Same phone as ENQ-C08', lead_id: 'ENQ-C02' });
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-isc')}`], { stdio: 'ignore', windowsHide: true });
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

  // ---------------------------------------------------------------------------------------------- desktop 1440 x 900
  await openAs(IS, 1440, 900);
  await waitFor(() => ev('document.querySelectorAll("#shdNav [data-shd-view]").length >= 8'), 'menu');
  const menu = await ev('[...document.querySelectorAll("#shdNav [data-shd-view]")].filter(b => getComputedStyle(b).display !== "none").map(b => b.textContent.trim())');
  check('Menu: Dashboard, Enquiries, New Enquiry, Follow-ups & SLA, Dealer Desk, Reports & Analytics, then Notifications and My Attendance',
    JSON.stringify(menu) === JSON.stringify(['Dashboard', 'Enquiries', 'New Enquiry', 'Follow-ups & SLA', 'Dealer Desk', 'Reports & Analytics', 'Notifications', 'My Attendance']), JSON.stringify(menu));

  // DEF-IS-23: one status, no break pill while Active
  const pills = await ev(`({ presence: ${vis('#sldsPresencePillWrap')}, brk: ${vis('#sldsActiveBreakPill')}, text: (document.getElementById('sldsPresencePillWrap')||{}).textContent?.trim().replace(/\\s+/g,' ') })`);
  check('DEF-IS-23 one status for Inside Sales: "Active" only, no "On Tea Break · Resume" pill beside it', pills.presence && !pills.brk && /Active/.test(pills.text || ''), JSON.stringify(pills));
  check('DEF-IS-31 one New Enquiry button: the header copies are hidden (the menu item stays)', !(await ev(vis('#headerNewEnquiryBtn'))) && !(await ev(vis('#newEnquiryBtn'))));

  // Dashboard
  await navTo('isp>dashboard');
  await waitFor(() => ev('document.querySelectorAll("#isdActionQueue tbody tr").length > 0'), 'dashboard');
  const dash = await ev(`({ kpis: [...document.querySelectorAll('.isd-kpi')].map(k => k.dataset.isdKpi + '=' + k.querySelector('b').textContent.trim()), rows: document.querySelectorAll('#isdActionQueue tbody tr').length,
    total: (document.querySelector('#isdActionQueue .isd-total')||{}).textContent, chips: document.querySelectorAll('#isdActionQueue [data-aq]').length, first: (document.querySelector('#isdActionQueue tbody tr [data-lead]')||{}).textContent,
    side: [...document.querySelectorAll('.isd-side h2')].map(h => h.textContent), heads: document.querySelectorAll('#view-ispanel h1').length })`);
  check('Dashboard: four headline figures (new today, needs attention, overdue first contact, open dealer items)',
    JSON.stringify(dash.kpis.map((x) => x.split('=')[0])) === JSON.stringify(['new_today', 'attention', 'overdue', 'dealer']) && dash.kpis.includes('attention=9') && dash.kpis.includes('overdue=1') && dash.kpis.includes('dealer=2'), JSON.stringify(dash.kpis));
  check('Dashboard: one Action Queue, all 9 items listed oldest first, a chip per type', dash.rows === 9 && /9 open/.test(dash.total) && dash.chips === 8 && dash.first === 'ENQ-C09', JSON.stringify(dash));
  check('Dashboard: Assignment & Routing and the other queues are reachable from the side, one page title', JSON.stringify(dash.side) === JSON.stringify(['Assignment & Routing', 'Other queues']) && dash.heads === 1, JSON.stringify(dash.side) + ` h1=${dash.heads}`);
  await ev(`document.querySelector('#isdActionQueue [data-aq="duplicates"]').click(); true`); await sleep(300);
  const dupRows = await ev('[...document.querySelectorAll("#isdActionQueue tbody tr [data-lead]")].map(b => b.textContent)');
  check('Dashboard: a chip shows only that kind of work', JSON.stringify(dupRows) === JSON.stringify(['ENQ-C02']), JSON.stringify(dupRows));
  await ev(`document.querySelector('#isdActionQueue [data-resolve="duplicates"]').click(); true`);
  const resolved = await waitFor(() => ev(`(() => { const r = document.getElementById('deskRoot'); if (!r || !r.classList.contains('desk-exc') || !document.getElementById('view-enquiries').classList.contains('active')) return null;
    const s = document.querySelector('#deskRoot input[type=search], #deskSearch'); return { title: (document.getElementById('deskTitle')||{}).textContent, search: s ? s.value : null, back: ${vis('#deskToDash')}, newBtn: ${vis('#deskNew')}, text: r.textContent.includes('ENQ-C02') || document.getElementById('view-enquiries').textContent.includes('Iyer Spices') }; })()`), 'resolve');
  check('Resolve opens the queue that holds the actions, already searched for that enquiry, with a way back and no extra New Enquiry button',
    resolved && resolved.title === 'Action Queue' && resolved.back && !resolved.newBtn && resolved.text, JSON.stringify(resolved));
  check('The Dashboard menu item stays highlighted while a queue is open', await ev(`document.querySelector('#shdNav [data-shd-view="isp>dashboard"]').classList.contains('active')`));
  await ev(`document.getElementById('deskToDash').click(); true`);
  check('Back to Dashboard returns to the Dashboard', !!(await waitFor(() => ev('document.getElementById("view-ispanel").classList.contains("active") && !!document.getElementById("isdActionQueue")'), 'back')));

  // Assignment & Routing (workload, history) still reachable
  await ev(`document.querySelector('[data-isd-assign]').click(); true`);
  const asg = await waitFor(() => ev(`(() => { const v = document.getElementById('view-ispanel'); if (!v.querySelector('[data-isd-dash]')) return null; return { title: (v.querySelector('h1')||{}).textContent, cards: v.querySelectorAll('.tp-card[data-q]').length }; })()`), 'assignment');
  check('Assignment & Routing (workload, pending attempts, history) opens from the Dashboard with its own title', asg && /Assignment & Routing/.test(asg.title) && asg.cards >= 3, JSON.stringify(asg));

  // Enquiries: Import Leads hidden (DEF-IS-21), no "Back to Enquiry Desk" bar
  await navTo('isp>enquiries');
  await waitFor(() => ev('document.getElementById("view-enquiries").classList.contains("active") && !document.getElementById("view-enquiries").classList.contains("desk-on")'), 'enquiries');
  await sleep(800);
  check('DEF-IS-21 Import Leads is hidden for Inside Sales (no import right)', !(await ev(vis('#importLeadsBtn'))));
  check('Enquiries opens the list directly (no "Back to Enquiry Desk" bar)', !(await ev(vis('#deskBackBar'))));

  // New Enquiry opens directly (DEF-IS-30)
  await navTo('isp>dashboard'); await sleep(1200);
  await navTo('isp>new');
  const opened = await waitFor(() => ev('document.getElementById("modalEnquiry").classList.contains("active")'), 'new enquiry', 8000);
  const form = await ev(`({ cards: document.querySelectorAll('#view-ispanel .tp-card, #view-ispanel [data-is-new]').length && document.getElementById('view-ispanel').classList.contains('active') && ${vis('#view-ispanel [data-is-new]')},
    phoneStar: !!document.querySelector('label[for="f_phone"] .enq-req'), phoneHint: (document.querySelector('label[for="f_phone"]')||{}).textContent, emailHint: (document.querySelector('label[for="f_email"]')||{}).textContent,
    manualShown: ${vis('#f_assign_reason')}, engShown: ${vis('#f_assign_search')}, descShown: ${vis('#f_machine_desc_wrap')},
    scrollers: [...document.querySelectorAll('#modalEnquiry *')].filter(e => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 2; }).map(e => e.className || e.id) })`);
  check('DEF-IS-30 New Enquiry opens the form directly from the menu (no in-between page)', !!opened && !form.cards, JSON.stringify({ opened, cards: form.cards }));
  check('DEF-IS-30 phone OR e-mail: neither is marked as required on its own', !form.phoneStar && /or e-mail/.test(form.phoneHint) && /or phone/.test(form.emailHint), JSON.stringify(form));
  check('DEF-IS-30 the manual-assignment fields appear only after choosing a specific engineer', !form.manualShown && !form.engShown, JSON.stringify(form));
  check('DEF-IS-30 "Machine in the customer\'s words" is hidden until Others / Not Sure is chosen', !form.descShown);
  check('DEF-IS-31 one scroll area in the New Enquiry page (no second scrollbar)', form.scrollers.length <= 1, JSON.stringify(form.scrollers));
  await ev(`document.querySelector('#enqSecAssign input[value="manual"]').click(); true`); await sleep(300);
  check('DEF-IS-30 choosing "Assign to a specific Sales Engineer" shows the engineer picker and the reason', await ev(`${vis('#f_assign_reason')} && ${vis('#f_assign_search')}`));
  await ev(`document.querySelector('#enqSecAssign input[value="auto"]').click(); true`); await sleep(200);
  const prodOK = await ev(`(() => { const s = document.getElementById('f_product'); const o = [...s.options].find(x => /not sure/i.test(x.textContent)); if (!o) return false; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(200);
  check('DEF-IS-30 the customer-worded machine field appears for "Not Sure"', prodOK && (await ev(vis('#f_machine_desc_wrap'))));
  // Fill and create
  await ev(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('f_name', 'Deepak Shenoy'); set('f_company', 'Shenoy Sweets (sample)'); set('f_phone', '9800109955');
    const src = document.getElementById('f_source'); src.value = [...src.options].map(o => o.value).find(v => v) || ''; src.dispatchEvent(new Event('change', { bubbles: true }));
    const p = document.getElementById('f_product'); p.value = [...p.options].map(o => o.value).find(v => /vffs/i.test(v)) || [...p.options].map(o => o.value).find(v => v && !/not sure|others/i.test(v)); p.dispatchEvent(new Event('change', { bubbles: true }));
    const st = document.getElementById('f_state'); st.value = 'Karnataka'; st.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(900);
  await ev(`(() => { const c = document.getElementById('f_city'); if (c.tagName === 'SELECT') { const o = [...c.options].find(x => /bengaluru|bangalore/i.test(x.textContent)) || [...c.options].find(x => x.value); if (o) c.value = o.value; } else c.value = 'Bengaluru'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(600);
  await ev(`document.getElementById('saveEnquiryBtn').click(); true`);
  const res = await waitFor(() => ev(`(() => { const o = document.getElementById('enqResult'); if (!o) return null; const g = (k) => (o.querySelector('[data-er="' + k + '"]')||{}).textContent || ''; return { id: g('id'), result: g('result'), who: g('who'), next: g('next'), open: !!o.querySelector('[data-er-open]') }; })()`), 'result', 20000);
  check('DEF-IS-30 after saving: enquiry ID, assignment result, engineer (or reason) and the next action are shown',
    res && /^ENQ-/.test(res.id) && /Assigned|Not assigned|Held|Sent/.test(res.result) && res.who.length > 3 && res.next.length > 20, JSON.stringify(res) + ` ${problems.slice(-3).join(' | ')}`);
  await ev(`document.querySelector('#enqResult [data-er-done]')?.click(); true`); await sleep(300);

  // Follow-ups & SLA: one title, tabs without a scrollbar
  await navTo('isp>followups');
  const fu = await waitFor(() => ev(`(() => { const v = document.getElementById('view-ispanel'); const t = v.querySelector('.fc-tabs'); if (!t) return null; return { h1: [...v.querySelectorAll('h1,h2')].filter(h => /Follow-up/.test(h.textContent)).map(h => h.textContent.trim()), scroll: t.scrollWidth > t.clientWidth + 1 }; })()`), 'followups');
  check('DEF-IS-31 Follow-ups & SLA: one title (no doubled heading) and tabs without a sideways scrollbar', fu && fu.h1.length === 1 && fu.h1[0] === 'Follow-ups & SLA' && !fu.scroll, JSON.stringify(fu));

  // Dealer Desk tabs (DEF-IS-22)
  await navTo('dealeradmin>claims');
  const dd = await waitFor(() => ev(`(() => { const v = document.getElementById('view-dealeradmin'); if (!v || !v.classList.contains('active') || /Loading/.test(v.textContent) || !document.getElementById('dlaTabs')?.children.length) return null;
    return { title: (v.querySelector('h1')||{}).textContent, tabs: [...document.querySelectorAll('#dlaTabs button')].map(b => b.textContent.replace(/\\d+/g, '').trim()), dealersBtn: !!v.querySelector('[data-dla-dealers], #dlaToDealers'), claim: v.textContent.includes('DCL-0001'), menuOn: document.querySelector('#shdNav [data-shd-view="dealeradmin>claims"]').classList.contains('active') }; })()`), 'dealer desk');
  check('DEF-IS-22 Dealer Desk: duplicate checks and dealer messages as tabs, the pending check listed, the menu item highlighted',
    dd && dd.title === 'Dealer Desk' && dd.tabs.length === 2 && dd.tabs.some((t) => /Duplicate/i.test(t)) && dd.tabs.some((t) => /Message/i.test(t)) && dd.claim && dd.menuOn && !dd.dealersBtn, JSON.stringify(dd));
  await ev(`[...document.querySelectorAll('#dlaTabs button')].find(b => /Message/i.test(b.textContent)).click(); true`);
  const msg = await waitFor(() => ev(`/confirm whether this customer/i.test(document.getElementById('dlaPane').textContent)`), 'messages');
  check('DEF-IS-22 dealer messages stay available in the Dealer Desk (the open question is listed)', !!msg);

  // Notification links open the consolidated workspaces
  const openNotice = async (re) => {
    await navTo('isp>notifications');
    await waitFor(() => ev(`[...document.querySelectorAll('#view-ispanel [data-nopen]')].length >= 3`), 'notices');
    return ev(`(() => { const b = [...document.querySelectorAll('#view-ispanel [data-nopen]')].find(x => ${re}.test(x.textContent)); if (!b) return false; b.click(); return true; })()`);
  };
  let ok1 = await openNotice('/Dealer message/');
  const n1 = ok1 && await waitFor(() => ev(`document.getElementById('view-dealeradmin')?.classList.contains('active') && /Message/i.test((document.querySelector('#dlaTabs .on, #dlaTabs [aria-selected="true"], #dlaTabs .active')||{}).textContent || '')`), 'dlmsg');
  ok1 = await openNotice('/duplicate check DCL/i');
  const n2 = ok1 && await waitFor(() => ev(`document.getElementById('view-dealeradmin')?.classList.contains('active') && /Duplicate/i.test((document.querySelector('#dlaTabs .on, #dlaTabs [aria-selected="true"], #dlaTabs .active')||{}).textContent || '')`), 'dlclaim');
  ok1 = await openNotice('/Possible duplicate held/');
  const n3 = ok1 && await waitFor(() => ev(`document.getElementById('deskRoot')?.classList.contains('desk-exc') && document.getElementById('view-enquiries').classList.contains('active') && /duplicate/i.test(document.getElementById('view-enquiries').textContent)`), 'is-exc');
  check('Notification links open the consolidated places: dealer message → Dealer Desk › Messages, duplicate check → Dealer Desk › Duplicate checks, held duplicate → Action Queue', !!n1 && !!n2 && !!n3, JSON.stringify({ n1, n2, n3 }));

  // Reports agree with the Dashboard
  await navTo('isp>reports');
  const rep = await waitFor(() => ev(`(() => { const k = document.querySelector('[data-isr-kpis]'); if (!k) return null; const m = {}; k.querySelectorAll('.isr-kpi').forEach(x => { m[x.querySelector('span').textContent] = Number(x.querySelector('b').textContent.replace(/\\D/g, '')); }); return m; })()`), 'reports');
  const dashNow = await ev(`fetch('/api/enquiry-desk/panel/dashboard').then(r => r.json()).then(d => ({ attention: d.action_queue.total, waiting: d.assignment.waiting }))`);
  check('Reports: "Needs manual attention" and "Waiting for assignment" equal the Dashboard', rep && rep['Needs manual attention'] === dashNow.attention && rep['Waiting for assignment'] === dashNow.waiting, JSON.stringify({ rep, dashNow }));
  check('Reports: the charts moved from the Dashboard are here (funnel, source share, daily trend)', await ev(`!!document.querySelector('[data-isr-donut]') && !!document.querySelector('[data-isr-trend]') && /Enquiry funnel/.test(document.getElementById('view-ispanel').textContent)`));
  check('Desktop run without page errors or server errors', problems.length === 0, problems.join(' | '));

  // ---------------------------------------------------------------------------------------------- IT Admin: no leakage
  problems = [];
  await openAs(IT, 1440, 900);
  check('DEF-IS-23 no break pill leaks to another role (IT Admin)', !(await ev(vis('#sldsActiveBreakPill'))));

  // ---------------------------------------------------------------------------------------------- phone 390 x 844
  problems = [];
  await openAs(IS, 390, 844, true);
  await ev(`window.tpPanel.isp.open('dashboard'); true`);
  await waitFor(() => ev('document.querySelectorAll("#isdActionQueue tbody tr").length > 0'), 'dashboard 390');
  await sleep(500);
  const m1 = await ev(`({ wide: document.documentElement.scrollWidth, header: ${vis('#headerNewEnquiryBtn')}, cell: (() => { const td = document.querySelector('#isdActionQueue tbody td[data-label="Waiting"]'); if (!td) return null; const r = td.getBoundingClientRect(); const s = td.querySelector('small').getBoundingClientRect(); return s.left > r.left + 60 ? true : ['td', Math.round(r.left), 'small', Math.round(s.left), 'pad', getComputedStyle(td).paddingLeft, 'disp', getComputedStyle(td).display, 'vw', innerWidth].join(' '); })() })`);
  check('DEF-IS-31 390 px: the Dashboard fits the screen, Action Queue rows become readable cards, no wrapped header button', m1.wide <= 390 && !m1.header && m1.cell === true, JSON.stringify(m1));
  await ev(`window.tpPanel.isp.open('new'); true`);
  await waitFor(() => ev('document.getElementById("modalEnquiry").classList.contains("active")'), 'new 390');
  await sleep(500);
  const m2 = await ev(`(() => { const b = document.getElementById('saveEnquiryBtn').getBoundingClientRect(); const nav = document.getElementById('shdNav'); const n = nav ? nav.getBoundingClientRect() : { top: innerHeight }; return { createBottom: Math.round(b.bottom), navTop: Math.round(n.top), wide: document.documentElement.scrollWidth }; })()`);
  check('DEF-IS-31 390 px: Create stays above the bottom menu and nothing is wider than the screen', m2.createBottom <= m2.navTop && m2.wide <= 390, JSON.stringify(m2));
  await ev(`document.querySelector('#modalEnquiry [data-close], #modalEnquiry .modal-close')?.click(); true`); await sleep(400);
  for (const s of ['followups', 'reports']) {
    await ev(`window.tpPanel.isp.open('${s}'); true`); await sleep(2200);
    const w = await ev('document.documentElement.scrollWidth');
    check(`DEF-IS-31 390 px: ${s} fits the screen`, w <= 390, `${w}px`);
  }
  await ev(`window.dealerAdminOpen('claims'); true`); await sleep(2200);
  check('DEF-IS-31 390 px: Dealer Desk fits the screen', (await ev('document.documentElement.scrollWidth')) <= 390);
  check('Phone run without page errors or server errors', problems.length === 0, problems.join(' | '));
}

run().catch((e) => { check('Browser run completed', false, e.stack || e.message); })
  .finally(async () => {
    try { ws && ws.close(); } catch (_) { /* ignore */ }
    try { chrome && chrome.kill(); } catch (_) { /* ignore */ }
    if (server) await tb.stopChild(server.child);
    const pass = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${pass} | FAILED: ${results.length - pass}`);
    process.exit(pass === results.length ? 0 : 1);
  });
