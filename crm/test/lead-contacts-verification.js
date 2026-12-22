'use strict';
/**
 * Contact persons on an enquiry (7 Nov 2026, services/lead-contacts.js, routes/lead-contacts.js, Quick Call panel).
 *   C1 the enquiry's salesperson adds a contact (name, role, phone, e-mail); phone stored as a 10-digit mobile
 *   C2 the list shows it; the change is in the audit log and on the enquiry's activity
 *   C3 name and a phone or e-mail are required; a bad phone / e-mail is refused with a plain message
 *   C4 the same person twice is refused
 *   C5 edit changes only what was sent; remove hides it but keeps the row for the audit trail
 *   C6 a salesperson of another state cannot see or change the contacts (scope); a role without enquiry access cannot
 *   C7 in the browser, the Quick Call panel lists the contact, adds one from the form, with no console errors
 * Isolated database.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-contacts', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let server; let ws; let chrome; let nextId = 0;
const pending = new Map(); const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh;
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-CT-1','Main Buyer','Contact Foods','9876511111','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });

  const a = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'Ravi Shetty', role: 'Plant head', phone: '+91 98450 12345', email: 'Ravi@ContactFoods.test' }, se);
  check('C1 the salesperson adds a contact; phone stored as a 10-digit mobile, e-mail in lower case', a.status === 201 && a.body.phone === '9845012345' && a.body.email === 'ravi@contactfoods.test', `${a.status} ${JSON.stringify(a.body)}`);
  const l1 = await call('GET', '/leads/ENQ-CT-1/contacts', null, se);
  const audited = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_contact_added' AND entity_id = 'ENQ-CT-1'").get().n;
  const act = db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id = 'ENQ-CT-1' AND event_type = 'contact_person_updated'").get().n;
  check('C2 the list shows it; audited and on the activity', l1.status === 200 && l1.body.contacts.length === 1 && l1.body.contacts[0].name === 'Ravi Shetty' && audited === 1 && act === 1, `${l1.body.contacts && l1.body.contacts.length} audit=${audited} act=${act}`);

  const noName = await call('POST', '/leads/ENQ-CT-1/contacts', { phone: '9845000000' }, se);
  const noWay = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'No Contact' }, se);
  const badPhone = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'X', phone: '123' }, se);
  const badMail = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'X', email: 'not-an-email' }, se);
  check('C3 name and a phone or e-mail required; bad phone / e-mail refused with a plain message',
    noName.status === 400 && /name/.test(noName.body.error) && noWay.status === 400 && /phone number or an e-mail/.test(noWay.body.error) && badPhone.status === 400 && /valid phone/.test(badPhone.body.error) && badMail.status === 400 && /valid e-mail/.test(badMail.body.error),
    [noName, noWay, badPhone, badMail].map((r) => `${r.status} ${r.body.error}`).join(' | '));
  const dup = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'Ravi S', phone: '09845012345' }, se);
  check('C4 the same person twice is refused', dup.status === 409, `${dup.status} ${dup.body.error}`);

  const id = a.body.id;
  const ed = await call('PATCH', `/leads/ENQ-CT-1/contacts/${id}`, { role: 'Purchase head' }, se);
  const rm = await call('DELETE', `/leads/ENQ-CT-1/contacts/${id}`, null, se);
  const l2 = await call('GET', '/leads/ENQ-CT-1/contacts', null, se);
  const kept = db.prepare('SELECT name, role, removed_at FROM lead_contacts WHERE id = ?').get(id);
  check('C5 edit changes only what was sent; remove hides it but keeps the row', ed.status === 200 && ed.body.role === 'Purchase head' && ed.body.phone === '9845012345' && rm.status === 200 && l2.body.contacts.length === 0 && kept && kept.removed_at && kept.role === 'Purchase head',
    `${ed.status} ${rm.status} left=${l2.body.contacts && l2.body.contacts.length}`);

  const other = await call('GET', '/leads/ENQ-CT-1/contacts', null, users.priya);
  const otherAdd = await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'Intruder', phone: '9845099999' }, users.priya);
  const noModule = await call('GET', '/leads/ENQ-CT-1/contacts', null, users.production);
  check('C6 another state\'s salesperson cannot see or change them; a role without enquiry access cannot',
    other.status === 403 && otherAdd.status === 403 && noModule.status === 403, `${other.status} ${otherAdd.status} ${noModule.status}`);

  // ---- Browser: the Quick Call panel.
  await call('POST', '/leads/ENQ-CT-1/contacts', { name: 'Anita Rao', role: 'Accounts', email: 'accounts@contactfoods.test' }, se);
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((x) => x.value || x.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.includes('/contacts')) problems.push(`${m.params.response.status} ${m.params.response.url}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(se), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true && typeof window.openQuickCall === "function"'), 'CRM loaded', 25000);
  await evaluate(`window.openQuickCall('ENQ-CT-1')`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqContacts .qq-ct')`), 'contact list in the panel', 15000);
  const listed = await evaluate(`document.getElementById('qqContacts').innerText`);
  await evaluate(`document.getElementById('qqCtAdd').click()`);
  await waitFor(() => evaluate(`!!document.getElementById('qqCtName')`), 'add form');
  await evaluate(`(() => { const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }; set('qqCtName', 'Mohan Das'); set('qqCtRole', 'Maintenance'); set('qqCtPhone', '9845077777'); return true; })()`);
  await evaluate(`document.getElementById('qqCtSave').click()`);
  await waitFor(() => evaluate(`/Mohan Das/.test(document.getElementById('qqContacts').innerText)`), 'new contact listed', 15000);
  const saved = db.prepare("SELECT name, role, phone FROM lead_contacts WHERE lead_id = 'ENQ-CT-1' AND name = 'Mohan Das'").get();
  check('C7 the Quick Call panel lists contacts and adds one from the form, with no console errors',
    /Anita Rao/.test(listed) && /Accounts/.test(listed) && saved && saved.phone === '9845077777' && problems.length === 0, `${JSON.stringify(saved)} problems=${JSON.stringify(problems)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
