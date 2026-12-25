'use strict';

/**
 * B-4 / SP-18: possible duplicates (same normalised phone OR GST number) are flagged for a human,
 * never merged; customer history shows the customer's other enquiries without leaking records
 * outside the viewer's scope. API part + one browser pass (headless Chrome over CDP).
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-duplicate-review', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const flagsFor = (leadId) => db.prepare('SELECT * FROM lead_duplicate_flags WHERE lead_id = ? OR matched_lead_id = ? ORDER BY id').all(leadId, leadId);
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
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openPage(userId) {
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'writes unblocked', 20000);
}

async function run() {
  const se = users.rajesh; const seOther = users.seTN; const bhKA = users.bhKA; const admin = users.admin;
  const now = Date.now();
  const ins = db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?,?,?,'Website','Packing Machine','assigned',?,?)`);
  ins.run('ENQ-DUP-1', 'Anand Rao', 'Anand Foods', '9876511111', 'Karnataka', 'Karnataka', se, now - 3000);
  ins.run('ENQ-DUP-2', 'Anand R', 'Anand Foods Chennai', '+91 98765 11111', 'Tamil Nadu', 'Tamil Nadu', seOther, now - 2000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // GST capture + validation, flagging on the phone match.
  const bad = await json('PATCH', '/api/leads/ENQ-DUP-1/gst', { gst_number: '29ABC' }, se);
  check('invalid GSTIN rejected (400)', bad.status === 400, `status=${bad.status} ${bad.body?.error}`);
  const good = await json('PATCH', '/api/leads/ENQ-DUP-1/gst', { gst_number: '29abcde1234f1z5' }, se);
  const l1 = db.prepare('SELECT gst_number FROM leads WHERE id = ?').get('ENQ-DUP-1');
  check('GST saved normalised; the same-phone enquiry in another state is flagged once',
    good.status === 200 && l1.gst_number === '29ABCDE1234F1Z5' && good.body.new_duplicate_flags === 1 && flagsFor('ENQ-DUP-1').length === 1 && flagsFor('ENQ-DUP-1')[0].match_on === 'phone',
    `status=${good.status} gst=${l1.gst_number} new=${good.body?.new_duplicate_flags} flags=${JSON.stringify(flagsFor('ENQ-DUP-1').map((f) => f.match_on))}`);
  const again = await json('PATCH', '/api/leads/ENQ-DUP-1/gst', { gst_number: '29ABCDE1234F1Z5' }, se);
  check('re-saving does not create a second flag for the same pair', again.status === 200 && again.body.new_duplicate_flags === 0 && flagsFor('ENQ-DUP-1').length === 1, `new=${again.body?.new_duplicate_flags}`);
  const otherScope = await json('PATCH', '/api/leads/ENQ-DUP-2/gst', { gst_number: '33ABCDE1234F1Z5' }, se);
  check("a Sales Engineer cannot edit another engineer's lead GST (403)", otherScope.status === 403, `status=${otherScope.status}`);

  // Customer history: the out-of-scope record is summarised only.
  const hist = await json('GET', '/api/leads/ENQ-DUP-1/customer-history', null, se);
  const rel = hist.body?.related?.find((r) => r.id === 'ENQ-DUP-2');
  check('customer history lists the other enquiry as restricted with no customer details',
    hist.status === 200 && rel && rel.restricted === true && rel.branch === 'Tamil Nadu' && rel.phone === undefined && rel.name === undefined && rel.company === undefined,
    `status=${hist.status} rel=${JSON.stringify(rel)}`);
  const histAdmin = await json('GET', '/api/leads/ENQ-DUP-1/customer-history', null, admin);
  const relAdmin = histAdmin.body?.related?.find((r) => r.id === 'ENQ-DUP-2');
  check('Super Admin sees the full related record with activity counts',
    histAdmin.status === 200 && relAdmin && relAdmin.restricted === false && relAdmin.company === 'Anand Foods Chennai' && relAdmin.quotations === 0,
    `rel=${JSON.stringify(relAdmin)}`);
  // Permission matrix: revoking Customer Database "View" for Sales Engineers closes the history tab.
  const matrixNow = (await json('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix.sales_engineer.customer_database;
  const revoke = await json('PUT', '/api/settings/rbac-matrix', { matrix: { sales_engineer: { customer_database: matrixNow.filter((a) => a !== 'V' && a !== 'E') } } }, admin);
  const histRevoked = await json('GET', '/api/leads/ENQ-DUP-1/customer-history', null, se);
  const gstRevoked = await json('PATCH', '/api/leads/ENQ-DUP-1/gst', { gst_number: '29ABCDE1234F1Z5' }, se);
  await json('PUT', '/api/settings/rbac-matrix', { matrix: { sales_engineer: { customer_database: matrixNow } } }, admin);
  const histRestored = await json('GET', '/api/leads/ENQ-DUP-1/customer-history', null, se);
  check('permission matrix: without Customer Database View/Edit the history and GST edit are refused (403); restoring the right reopens them',
    revoke.status === 200 && histRevoked.status === 403 && histRevoked.body?.module === 'customer_database' && gstRevoked.status === 403 && histRestored.status === 200,
    `put=${revoke.status} hist=${histRevoked.status}/${histRevoked.body?.module} gst=${gstRevoked.status} restored=${histRestored.status}`);
  const histOther = await json('GET', '/api/leads/ENQ-DUP-2/customer-history', null, se);
  check("a Sales Engineer cannot open another engineer's customer history (403)", histOther.status === 403, `status=${histOther.status}`);

  // Review: only reviewers; no merge; one decision per flag.
  const flagId = flagsFor('ENQ-DUP-1')[0].id;
  const seReview = await json('POST', `/api/leads/duplicate-flags/${flagId}/review`, { decision: 'duplicate' }, se);
  check('a Sales Engineer cannot review a possible duplicate (403)', seReview.status === 403, `status=${seReview.status}`);
  const queue = await json('GET', '/api/leads/duplicate-flags?status=open', null, bhKA);
  const qf = queue.body?.flags?.find((f) => f.id === flagId);
  check('branch head sees the flag in the queue; the other-state side stays restricted',
    queue.status === 200 && queue.body.can_review === true && qf && qf.lead.restricted === false && qf.matched_lead.restricted === true && qf.matched_lead.phone === undefined,
    `status=${queue.status} flag=${JSON.stringify(qf && { lead: qf.lead.restricted, matched: qf.matched_lead })}`);
  const badDecision = await json('POST', `/api/leads/duplicate-flags/${flagId}/review`, { decision: 'merge' }, bhKA);
  check('an unknown decision is rejected (400)', badDecision.status === 400, `status=${badDecision.status}`);
  const review = await json('POST', `/api/leads/duplicate-flags/${flagId}/review`, { decision: 'duplicate', note: 'Same company, Chennai unit' }, bhKA);
  const leadsAfter = db.prepare("SELECT id, owner_id, status FROM leads WHERE id IN ('ENQ-DUP-1','ENQ-DUP-2') ORDER BY id").all();
  check('review records the decision and nothing is merged (both leads unchanged)',
    review.status === 200 && review.body.status === 'duplicate' && review.body.reviewed_by === bhKA &&
    leadsAfter.length === 2 && leadsAfter[0].owner_id === se && leadsAfter[1].owner_id === seOther,
    `status=${review.status} leads=${JSON.stringify(leadsAfter)}`);
  const twice = await json('POST', `/api/leads/duplicate-flags/${flagId}/review`, { decision: 'not_duplicate' }, bhKA);
  check('a reviewed flag cannot be reviewed again (409)', twice.status === 409, `status=${twice.status}`);
  const auditRow = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_duplicate_reviewed' AND entity_id = 'ENQ-DUP-1'").get();
  check('the review is audited', auditRow.n === 1, `rows=${auditRow.n}`);

  // Create: GST validated, stored and matched on GST alone.
  const badCreate = await json('POST', '/api/leads', { name: 'Bad GST', phone: '9876522222', state: 'Karnataka', city: 'Bengaluru', source: 'Phone', product: 'Packing Machine', gst_number: 'NOT-A-GSTIN' }, admin);
  check('creating an enquiry with an invalid GSTIN is rejected (400)', badCreate.status === 400, `status=${badCreate.status} ${badCreate.body?.error}`);
  const created = await json('POST', '/api/leads', { name: 'Anand Foods Mysuru', phone: '9876533333', company: 'Anand Foods', state: 'Karnataka', city: 'Mysuru', source: 'Phone', product: 'Packing Machine', gst_number: '29ABCDE1234F1Z5', allow_duplicate: true }, admin);
  const newId = created.body?.id;
  const newFlags = newId ? flagsFor(newId) : [];
  check('a new enquiry with the same GST (different phone) is stored and flagged on GST',
    created.status === 201 && newFlags.some((f) => f.match_on === 'gst' && [f.lead_id, f.matched_lead_id].includes('ENQ-DUP-1')),
    `status=${created.status} id=${newId} flags=${JSON.stringify(newFlags.map((f) => [f.lead_id, f.matched_lead_id, f.match_on]))} ${created.body?.error || ''}`);

  // ---- Browser
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // Sales Engineer: checks in, opens Customer History; no Duplicates queue button.
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }) });
  await openPage(se);
  check('browser: the GST field is on the new-enquiry form', await evaluate(`!!document.getElementById('f_gst')`));
  await new Promise((r) => setTimeout(r, 1700));
  check('browser: the Duplicates queue button is hidden for a Sales Engineer', await evaluate(`document.getElementById('btnDuplicateQueue')?.style.display === 'none'`));
  await evaluate(`openLeadActions('ENQ-DUP-1')`);
  // 18 Dec 2026 (Batch 2, D1): a Sales Engineer has one customer window; the same facts are on its Customer tab.
  await waitFor(() => evaluate(`!!document.querySelector('[data-ws-tab="cust"]')`), 'customer window');
  await evaluate(`document.querySelector('[data-ws-tab="cust"]').click()`);
  const seView = await waitFor(() => evaluate(`(() => { const t = document.getElementById('qqWsSameBody'); const g = document.querySelector('#qqWsGstF [name=gst]'); return t && g ? JSON.stringify({ text: t.innerText, gst: g.value, flags: t.innerText }) : ''; })()`), 'customer history');
  const sv = JSON.parse(seView);
  check('browser: Customer History shows the other enquiry as another branch, with no customer details and no review buttons',
    sv.text.includes('ENQ-DUP-2') && sv.text.includes('Tamil Nadu') && !sv.text.includes('Chennai') && !sv.text.includes('98765') && sv.gst === '29ABCDE1234F1Z5' && !sv.flags.includes('Same customer'),
    seView);

  // Branch head: reviews the open GST flag from the queue.
  await openPage(bhKA);
  await waitFor(() => evaluate(`document.getElementById('btnDuplicateQueue')?.style.display === ''`), 'queue button visible', 5000).catch(() => {});
  check('browser: the Duplicates queue button is visible for a branch head', await evaluate(`document.getElementById('btnDuplicateQueue')?.style.display === ''`));
  await evaluate('openDuplicateQueue()');
  await waitFor(() => evaluate(`document.getElementById('dupQueueBody')?.innerText.includes('${newId}')`), 'queue row');
  const gstFlag = newFlags.find((f) => f.match_on === 'gst');
  await evaluate(`reviewDuplicateFlag(${gstFlag.id}, 'not_duplicate')`);
  await waitFor(() => db.prepare('SELECT status FROM lead_duplicate_flags WHERE id = ?').get(gstFlag.id).status === 'not_duplicate', 'flag reviewed');
  await waitFor(() => evaluate(`!document.getElementById('dupQueueBody')?.innerText.includes('${newId}')`), 'queue refreshed');
  check('browser: branch head marks the GST match as a different customer from the queue; the row leaves the queue', true);
  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests', problems.length === 0, `${problems.length}`);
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
