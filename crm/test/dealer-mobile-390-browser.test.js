'use strict';

/**
 * Dealer portal on a 390 x 844 phone (Antigravity QA round 2, NEW-DEF-03 / NEW-DEF-04, 23 Dec 2026).
 * A dealer login opens all 13 sections: nothing wider than the screen (page or section pane), every section reachable
 * from the bottom bar (it scrolls sideways, with a fade cue until its end), the odd last summary card spans the row,
 * the header chip shows only the initials, and no console errors or failed calls.
 * Also (owner, 23 Dec): employees who answer dealers reach Dealer messages from the screen the bell opens (no new menu).
 * Isolated database, synthetic data only.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-mobile-390-browser', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
// 23 Dec bump: dealer.css 2.3.3, dealer-ui.js 3.4.1
const SECTIONS = ['dashboard', 'register', 'enquiries', 'customers', 'quotations', 'orders', 'service', 'spares', 'catalogue', 'documents', 'reports', 'notifications', 'profile'];

let ws; let chrome; let server; let nextId = 0; let problems = [];
const pending = new Map(); const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 40000);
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(120); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES ('DLR-MOB','Mobile Test Dealers','dealer','active','Karnataka','Mobile Contact','mobile.office@sample.test','9800005001',?,?)").run(users.seKA, now);
  const DL = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at, dealer_id)
    VALUES ('Mobile Dealer Login (test)','mobile.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka',1,0,'Active',?,'DLR-MOB')`).run(now).lastInsertRowid;
  const SUP = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Sample Service Desk','support.mob@sample.test','x','staff','support','state_wise','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  db.prepare(`INSERT INTO leads (id, name, company, phone, city, state, source, product, status, owner_id, dealer_id, created_at)
    VALUES ('ENQ-MOB1','Sample Mobile Buyer','Sample Foods Pvt Ltd','9811600001','Bengaluru','Karnataka','Dealer / Distributor','VFFS','new',?, 'DLR-MOB', ?)`).run(users.seKA, now);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=390,844', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-mob')}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || '').slice(0, 160)}`);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(DL), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && typeof window.dealerPortalOpen === "function"'), 'portal loaded', 40000);
  await sleep(800);

  // Every section: page and pane fit 390 px (the widest offender is reported).
  const bad = [];
  for (const s of SECTIONS) {
    await ev(`window.dealerPortalOpen('${s}'); true`);
    await waitFor(() => ev(`document.getElementById('dlrRoot')?.dataset.section === '${s}' && !/Loading…/.test(document.getElementById('dlrPane')?.textContent || '')`), `section ${s}`, 15000);
    await sleep(500);
    const w = await ev(`(() => { const p = document.getElementById('dlrPane'); const vw = window.innerWidth;
      const wide = [...p.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest('.table-wrap, .dlr-table-wrap, .slds-listview-table-wrap, [style*="overflow"]') && getComputedStyle(e).position !== 'fixed')
        .map((e) => (e.tagName + '.' + String(e.className || '').split(' ')[0] + ' ' + Math.round(e.getBoundingClientRect().right))).slice(0, 3);
      return { doc: document.documentElement.scrollWidth > vw + 1, pane: p.scrollWidth > p.clientWidth + 1, wide }; })()`);
    if (w.doc || w.pane) bad.push(`${s}: ${JSON.stringify(w)}`);
  }
  check('All 13 sections fit 390 px: no page or section-pane overflow', bad.length === 0, bad.join(' | '));

  // Bottom bar: all 13 sections present; it scrolls; the fade cue goes when the end is reached.
  await ev(`window.dealerPortalOpen('dashboard'); true`); await sleep(600);
  const nav = await ev(`(() => { const n = document.getElementById('shdNav'); const items = [...n.querySelectorAll('.shd-nav-item')].filter((b) => getComputedStyle(b).display !== 'none');
    const before = n.classList.contains('dlr-nav-end'); n.scrollLeft = n.scrollWidth; n.dispatchEvent(new Event('scroll'));
    const last = items[items.length - 1].getBoundingClientRect();
    return { count: items.length, scrolls: n.scrollWidth > n.clientWidth, overflowX: getComputedStyle(n).overflowX, cueAtStart: !before, endReached: n.classList.contains('dlr-nav-end'), lastVisible: last.right <= window.innerWidth + 1 && last.left >= 0 }; })()`);
  check('Bottom bar: every section is reachable (scrolls sideways, last item comes into view), fade cue until the end', nav.count >= 13 && nav.scrolls && nav.overflowX === 'auto' && nav.cueAtStart && nav.endReached && nav.lastVisible, JSON.stringify(nav));

  // Dashboard: 5 summary cards, the 5th spans the row; header chip only the initials.
  const dash = await ev(`(() => { const k = [...document.querySelectorAll('#dlrPane .dlr-kpis > *')]; const g = document.querySelector('#dlrPane .dlr-kpis').getBoundingClientRect();
    const last = k[k.length - 1].getBoundingClientRect(); const chip = document.getElementById('seHeaderUserChip').getBoundingClientRect();
    return { cards: k.length, lastFull: Math.abs(last.width - g.width) < 2, chip: Math.round(chip.width) }; })()`);
  check('Dashboard: the odd last summary card spans the full row; the header chip shows only the initials', dash.cards % 2 === 0 || (dash.lastFull && dash.chip <= 48), JSON.stringify(dash));

  // NEW-DEF-02 on screen: engineer phone / e-mail hidden while "Show engineer contact" is off (default).
  const rep = await ev(`(async () => { window.dealerPortalOpen('profile'); await new Promise((r) => setTimeout(r, 1200)); return document.getElementById('dlrPane').textContent; })()`);
  const se = db.prepare('SELECT email, business_mobile_number AS phone FROM users WHERE id = ?').get(users.seKA);
  check('Profile: the Sales Engineer name only (no phone or e-mail) while Show engineer contact is off', !(se.email && rep.includes(se.email)) && !(se.phone && rep.includes(se.phone)), '');
  check('No console errors, uncaught exceptions or failed calls', problems.length === 0, JSON.stringify([...new Set(problems)]));

  // Employees who answer dealers: bell -> Alerts -> "Dealer messages" -> the Messages tab (desktop size).
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const out = {};
  for (const [k, uid] of Object.entries({ production: users.production, accounts: users.accounts, support: SUP, sales_engineer: users.seKA })) {
    tb.checkInToday(db, [uid]);
    await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Network.clearBrowserCookies');
    await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' }); problems = [];
    await cdp('Page.navigate', { url: `${server.baseUrl}/` });
    await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), `${k} loaded`, 40000); await sleep(600);
    await ev(`document.getElementById('sldsNotifBtn').click(); true`);
    const btn = await waitFor(() => ev(`document.getElementById('view-alerts')?.classList.contains('active') && !!document.getElementById('dlaMsgBtn') && getComputedStyle(document.getElementById('dlaMsgBtn')).display !== 'none'`), `${k} dealer messages button`, 10000).catch(() => false);
    if (btn) await ev(`document.getElementById('dlaMsgBtn').click(); true`);
    const opened = btn ? await waitFor(() => ev(`document.getElementById('view-dealeradmin')?.classList.contains('active') && /Messages/.test(document.getElementById('view-dealeradmin').textContent) && !/Loading…/.test(document.getElementById('view-dealeradmin').textContent)`), `${k} messages`, 10000).catch(() => false) : false;
    out[k] = `${!!btn}/${!!opened}/${problems.length}`;
  }
  check('Dealer messages: Production, Accounts, the service desk and the Sales Engineer open them from the bell screen (no new menu), without errors', Object.values(out).every((v) => v === 'true/true/0'), JSON.stringify(out));
}

run().catch((e) => { check('Browser run completed', false, e.stack || e.message); })
  .finally(async () => {
    try { ws && ws.close(); } catch (_) { }
    try { chrome && chrome.kill(); } catch (_) { }
    if (server) await tb.stopChild(server.child);
    const pass = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${pass} | FAILED: ${results.length - pass}`);
    process.exit(pass === results.length ? 0 : 1);
  });
