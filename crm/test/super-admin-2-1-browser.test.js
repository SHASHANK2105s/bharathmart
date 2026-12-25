'use strict';

/**
 * Super Admin 2.1 screens in headless Chrome (isolated database and server):
 *  - master-account reminder banner (shown only for the designated account; can be hidden for the session);
 *  - Setup > Users: designate the master account;
 *  - order screen: "Exception" request dialog (validation, success);
 *  - Control Tower: commercial-exception queue, approve with a mandatory reason, stored-XSS payload shown as text.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-2-1-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
// 10 Dec 2026 (owner's Control Centre brief): the Super Admin now works inside the Control Centre, which asks for a
// reason before any admin change is saved and records it in the audit log. The test answers that dialog like a
// person would, then checks the reason reached the audit log - the saves themselves are checked exactly as before.
async function giveReason(text) {
  await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 15000);
  await evaluate(`(() => { document.getElementById('sacReasonText').value = ${JSON.stringify(text)}; document.getElementById('sacReasonForm').requestSubmit(); return true; })()`);
}
const auditHasReason = (text) => db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE details LIKE ?").get(`%${text}%`).n > 0;
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
const XSS = '<img src=x onerror="window.__ceXss=1">';

async function run() {
  const SA = users.admin; const SE = users.rajesh;
  const sa2 = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Owner Everyday', 'owner.everyday@technopac.test', 'x', 'admin', 'super_admin', 'all_india', 1, 0, ?)`).run(Date.now()).lastInsertRowid;
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-B21','B21 Buyer','B21 Foods','9876500201','b21@foods.test','Karnataka','Bengaluru','Karnataka','Website','Pouch Packer','won',?,?)`).run(SE, Date.now());
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,stage,order_date) VALUES ('ORD-B21','ENQ-B21','Pouch Packer','1000000','Order Received',?)").run(Date.now());
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('master_super_admin_user_id', ?, ?, ?)`).run(JSON.stringify(SA), SA, Date.now());
  // Field staff must be checked in (status Active) before the CRM lets them make changes.
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today, Date.now(), Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // ---- master-account banner
  await openAs(SA);
  const banner = await waitFor(() => evaluate(`(() => { const b = document.getElementById('masterAccountBanner'); return b && !b.hidden && b.offsetParent !== null ? b.innerText : ''; })()`), 'master banner', 15000).catch(() => '');
  check('2.1: the master Super Admin account sees the "use your everyday account" reminder', /everyday account/.test(banner), banner.slice(0, 120));
  await evaluate(`document.getElementById('masterAccountBannerHide').click(); true`);
  check('2.1: the reminder can be hidden for this session', await evaluate(`document.getElementById('masterAccountBanner').hidden === true`));

  // ---- Setup > Users: designate the master account
  await evaluate(`switchSetupPanel('setup-panel-users'); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#masterAccountSelect option').length >= 3`), 'master account options', 15000);
  await evaluate(`(() => { const s = document.getElementById('masterAccountSelect'); s.value = '${sa2}'; document.getElementById('masterAccountSave').click(); return true; })()`);
  await giveReason('Second Super Admin takes over the master account');
  await waitFor(() => JSON.parse((db.prepare("SELECT value FROM app_settings WHERE key = 'master_super_admin_user_id'").get() || {}).value || 'null') === Number(sa2), 'designation saved', 15000).catch(() => false);
  const saved = JSON.parse((db.prepare("SELECT value FROM app_settings WHERE key = 'master_super_admin_user_id'").get() || {}).value || 'null');
  check('2.1: Setup > Users designates the master account from the list of active Super Admins', saved === Number(sa2), `${saved}`);
  // 24 Dec 2026 (acceptance audit, NEW-TEST-04): the setting and its audit row are two separate commits, 1-19 ms apart
  // (measured). Reading the audit table the instant the setting appears could land between them, so wait for the row.
  check('2.1: the designation is audited with the reason given in the Control Centre',
    await waitFor(() => auditHasReason('Second Super Admin takes over the master account'), 'designation audit row', 5000).catch(() => false));
  await waitFor(() => evaluate(`document.getElementById('masterAccountSave').disabled === false && /Saved/.test(document.getElementById('masterAccountStatus').textContent)`), 'save finished', 15000);
  await evaluate(`(() => { const s = document.getElementById('masterAccountSelect'); s.value = '${SA}'; document.getElementById('masterAccountSave').click(); return true; })()`);
  await giveReason('Restore the original master account');
  await waitFor(() => JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'master_super_admin_user_id'").get().value) === Number(SA), 'designation restored', 15000);

  // ---- Setup > Staff Notifications
  await evaluate(`switchSetupPanel('setup-panel-notifications'); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('.notifTypeToggle').length >= 40`), 'notification toggles', 15000);
  const lock = await evaluate(`(() => { const a = document.querySelector('.notifTypeToggle[value="quotation_approval_requested"]'); const n = document.querySelector('.notifTypeToggle[value="new_enquiry"]'); return { lockedOn: a.disabled && a.checked, free: !n.disabled }; })()`);
  check('2.1: Staff Notifications shows approval / escalation types locked on and others switchable', lock.lockedOn && lock.free, JSON.stringify(lock));
  await evaluate(`document.querySelector('.notifTypeToggle[value="new_enquiry"]').checked = false; document.getElementById('saveNotificationSettingsBtn').click(); true`);
  await giveReason('New enquiry alerts are too noisy for staff');
  await waitFor(() => { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'notification_settings'").get(); return r && JSON.parse(r.value).disabled.includes('new_enquiry'); }, 'notification setting saved', 15000).catch(() => false);
  const nset = db.prepare("SELECT value FROM app_settings WHERE key = 'notification_settings'").get();
  check('2.1: switching a notification off from Setup is saved', Boolean(nset) && JSON.parse(nset.value).disabled.join(',') === 'new_enquiry', nset && nset.value);

  // ---- Setup > Lead SLA: enquiry sources
  await evaluate(`switchSetupPanel('setup-panel-leadsla'); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#enquirySourcesBody [data-src-active]').length === 19`), 'source rows', 15000);
  await evaluate(`(() => { document.getElementById('enquirySourceNew').value = 'TradeIndia'; document.getElementById('enquirySourceAddBtn').click();
    const i = [...document.querySelectorAll('#enquirySourcesBody tr')].findIndex((tr) => tr.textContent.includes('LinkedIn'));
    const cb = document.querySelector('#enquirySourcesBody [data-src-active="' + i + '"]'); cb.checked = false; cb.dispatchEvent(new Event('change'));
    document.getElementById('saveSlaHoursBtn').click(); return true; })()`);
  await giveReason('TradeIndia added, LinkedIn paused');
  await waitFor(() => db.prepare("SELECT value FROM app_settings WHERE key = 'enquiry_sources'").get(), 'sources saved', 15000).catch(() => false);
  const srcRow = db.prepare("SELECT value FROM app_settings WHERE key = 'enquiry_sources'").get();
  const srcList = srcRow ? JSON.parse(srcRow.value) : [];
  check('2.1: Setup adds a source and switches one off', srcList.some((s) => s.name === 'TradeIndia' && s.active) && srcList.some((s) => s.name === 'LinkedIn' && s.active === false), `${srcList.length}`);
  await openAs(SA);
  const formOpts = await evaluate(`(() => { const o = [...document.querySelectorAll('#f_source option')]; const li = o.find((x) => x.value === 'LinkedIn'); return { trade: o.some((x) => x.value === 'TradeIndia' && !x.disabled), linkedOff: !!li && li.disabled }; })()`);
  check('2.1: the enquiry form offers the new source and shows the switched-off one disabled', formOpts.trade && formOpts.linkedOff, JSON.stringify(formOpts));

  await openAs(sa2);
  await new Promise((r) => setTimeout(r, 800));
  check('2.1: the everyday Super Admin account does not see the reminder', await evaluate(`document.getElementById('masterAccountBanner').hidden === true`));

  // ---- order screen: request dialog
  problems = [];
  await openAs(SE);
  await evaluate(`(document.querySelector('.nav-item[data-view="orders"]:not([style*="display:none"])') || document.querySelector('.nav-item[data-view="orders"]')).click(); true`);
  const hasBtn = await waitFor(() => evaluate(`!!document.querySelector('[onclick^="openCommercialExceptionRequest"]')`), 'Exception button', 15000).catch(() => false);
  check('2.1: the order screen offers "Exception" to a role that may raise requests', hasBtn === true);
  await evaluate(`openCommercialExceptionRequest('ORD-B21'); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog select[name="type"]')`), 'request dialog', 10000);
  await evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); f.elements.type.value = 'refund'; f.elements.justification.value = 'Customer returned the spare kit unused.'; f.requestSubmit(); return true; })()`);
  const refundErr = await waitFor(() => evaluate(`document.querySelector('.tp-dialog .tp-dialog-formerror')?.textContent || ''`), 'refund validation', 5000).catch(() => '');
  check('2.1: the dialog explains a missing refund amount and stays open (no request sent)', /refund amount/i.test(refundErr) && db.prepare('SELECT COUNT(*) AS n FROM commercial_exceptions').get().n === 0, refundErr);
  await evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); f.elements.type.value = 'credit_terms'; f.elements.requested_terms.value = '60 days credit on the balance'; f.elements.justification.value = 'Repeat customer ${XSS.replace(/"/g, '\\"')}'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare('SELECT COUNT(*) AS n FROM commercial_exceptions').get().n === 1, 'request saved', 10000);
  const req = db.prepare('SELECT * FROM commercial_exceptions').get();
  check('2.1: the Sales Engineer sends a credit-terms request from the dialog', req.type === 'credit_terms' && req.order_id === 'ORD-B21' && req.requested_by === SE && req.status === 'pending', JSON.stringify({ t: req.type, s: req.status }));
  check('2.1: no console errors or refused requests on the Sales Engineer order screen', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- Control Tower: decision queue
  problems = [];
  await openAs(sa2);
  await evaluate(`(document.querySelector('.nav-item[data-view="admintower"]')).style.display = ''; document.querySelector('.nav-item[data-view="admintower"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#ceTowerCard [data-ce-approve]')`), 'pending request in tower', 15000);
  const card = await evaluate(`document.getElementById('ceTowerCard').innerText`);
  check('2.1: the Control Tower lists the pending request with terms, requester and actions', /60 days credit/.test(card) && /Approve/.test(card) && /Reject/.test(card), card.slice(0, 160));
  check('2.1: a script payload in the justification is shown as text and does not run', await evaluate(`window.__ceXss === undefined && document.getElementById('ceTowerCard').innerText.includes('<img')`));
  await evaluate(`document.querySelector('#ceTowerCard [data-ce-approve]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog textarea[name="reason"]')`), 'decision dialog', 10000);
  await evaluate(`document.querySelector('.tp-dialog form').requestSubmit(); true`);
  const reasonErr = await evaluate(`document.querySelector('.tp-dialog [data-field="reason"] .tp-dialog-error').textContent`);
  check('2.1: approving without a reason is stopped in the dialog', /required/i.test(reasonErr) && db.prepare('SELECT status FROM commercial_exceptions').get().status === 'pending', reasonErr);
  await evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); f.elements.reason.value = 'Approved once: clean payment record.'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare('SELECT status FROM commercial_exceptions').get().status === 'approved', 'approved', 10000);
  const dec = db.prepare('SELECT * FROM commercial_exceptions').get();
  check('2.1: the Super Admin approves from the Control Tower with the reason recorded', dec.status === 'approved' && dec.decided_by === Number(sa2) && /clean payment/.test(dec.decision_reason), JSON.stringify({ s: dec.status, by: dec.decided_by }));
  await waitFor(() => evaluate(`/Nothing waiting/.test(document.getElementById('ceTowerCard').innerText)`), 'queue empty', 10000).catch(() => false);
  check('2.1: the queue updates after the decision', await evaluate(`/Nothing waiting/.test(document.getElementById('ceTowerCard').innerText)`));
  check('2.1: no console errors or refused requests on the Control Tower', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---- phone width: dialog fits without horizontal scroll
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await evaluate(`openCommercialExceptionRequest('ORD-B21'); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog select[name="type"]')`), 'dialog at 390', 10000);
  const fit = await evaluate(`(() => { const m = document.querySelector('.tp-dialog .modal').getBoundingClientRect(); return { w: Math.round(m.width), vw: window.innerWidth, doc: document.documentElement.scrollWidth }; })()`);
  check('2.1: at 390 px the dialog fits the screen with no horizontal scroll', fit.w <= fit.vw && fit.doc <= fit.vw, JSON.stringify(fit));
  await cdp('Emulation.clearDeviceMetricsOverride');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
