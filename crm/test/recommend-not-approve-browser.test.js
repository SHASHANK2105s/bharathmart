'use strict';

/**
 * Company approval policy on screens (20 Nov 2026): when only the Super Admin gives final approvals, other roles must
 * see "Recommend" (which goes to the Super Admin) instead of Approve / Reject buttons the server refuses with 403.
 * Isolated DB / server, headless Chrome. Checks:
 *   - Super Admin: main Expenses screen offers Approve / Reject.
 *   - State Head: Workforce > Expenses offers Recommend, no Approve; a recommendation is saved and the Super Admin told.
 *   - Sales Director (management): main Expenses screen offers Recommend, no Approve.
 *   - Service Manager: spare-part requests offer Recommend, no Approve.
 *   - Marketing Manager: the Review window of a requested paid campaign offers Recommend, no Approve; it stays requested.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'recommend-not-approve-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map(); let problems = []; const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { } await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function openAs(uid) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await waitFor(() => evaluate('window._approvalMode === "super_admin"'), 'approval policy read', 10000);
}
// Opens a screen by its menu key in whichever menu the role has.
const nav = (key) => evaluate(`(() => { const el = [...document.querySelectorAll('#shdNav [data-shd-view="${key}"], #seNavList .nav-item[data-view="${key}"], #navList .nav-item[data-view="${key}"]')].find((x) => x.offsetParent) || document.querySelector('#navList .nav-item[data-view="${key}"]'); if (el) el.click(); return !!el; })()`);
const buttonsIn = (scope) => evaluate(`[...document.querySelectorAll('${scope} button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim().replace(/\\s+/g, ' '))`);

async function run() {
  const now = Date.now();
  const mk = (name, email, tier, state) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, is_active, must_change_password, created_at) VALUES (?, ?, 'x', 'staff', ?, ?, ?, 1, 0, ?)`).run(name, email, tier, state ? 'state_wise' : 'all_india', state, now).lastInsertRowid;
  const SVC = mk('Test Service Manager', 'svc.mgr@technopac.test', 'service_manager', 'Karnataka');
  const MKT = mk('Test Marketing Manager', 'mkt.mgr@technopac.test', 'marketing_manager', null);
  const MKX = mk('Test Marketing Exec', 'mkt.exec@technopac.test', 'marketing_executive', null);
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('discount_approval_route', '"super_admin"', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(now);
  const day = new Date(now).toISOString().slice(0, 10);
  db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES ('EXP-RNA-1', ?, ?, 'Travel', 760, 'Bus to customer', 'pending', ?)").run(users.rajesh, day, now);
  try { db.prepare("INSERT INTO spare_parts (id, name, sku, stock_qty, unit_price, created_at) VALUES (901, 'Sealing jaw', 'SJ-901', 5, 1200, ?)").run(now); } catch (_) { }
  try { db.prepare("INSERT INTO spare_part_requests (part_id, qty, requested_by, status, notes, created_at) VALUES (901, 1, ?, 'pending', 'Machine down', ?)").run(users.serviceKA, now); } catch (e) { console.log('spare seed:', e.message); }
  try { db.prepare("INSERT INTO marketing_campaigns (id, title, channel, budget, status, requested_by, created_at) VALUES ('CMP-RNA-1', 'Diwali packaging push', 'Google Ads', 50000, 'requested', ?, ?)").run(MKX, now); } catch (e) { console.log('campaign seed:', e.message); }
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 30000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl) && !/\/api\/auth\/me/.test(m.params.response.url)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // Super Admin: Approve on the main Expenses screen
  await openAs(users.admin);
  await evaluate(`(() => { const el = document.querySelector('#navList .nav-item[data-view="expenses"]'); if (el) el.click(); return !!el; })()`);
  await waitFor(() => evaluate(`!!document.getElementById('expTabBtnList')`), 'claims tab'); await evaluate(`document.getElementById('expTabBtnList').click()`);
  let sa = [];
  // 1 Dec 2026: the simple Expenses screen has "Approved" / "Rejected" filter chips - match the row buttons exactly.
  const APPROVE = /^(✓\s*)?Approve$/;
  try { sa = await waitFor(async () => { const b = await buttonsIn('#view-expenses'); return b.some((t) => APPROVE.test(t)) ? b : null; }, 'SA expense buttons', 12000); } catch (_) { sa = await buttonsIn('#view-expenses'); }
  check('Super Admin keeps Approve / Reject on expense claims', sa.some((t) => APPROVE.test(t)) && !sa.some((t) => /^Recommend/.test(t)), JSON.stringify(sa.filter((t) => /Approve|Reject|Recommend/.test(t))));

  // State Head: Workforce > Expenses
  await openAs(users.shKA);
  await nav('shx:workforce');
  await waitFor(() => evaluate(`!![...document.querySelectorAll('button')].find((b) => b.offsetParent && /^\\s*Expenses/.test(b.textContent))`), 'Workforce tabs');
  await evaluate(`[...document.querySelectorAll('button')].find((b) => b.offsetParent && /^\\s*Expenses/.test(b.textContent)).click()`);
  const sh = await waitFor(async () => { const b = await evaluate(`[...document.querySelectorAll('[data-exp-rec], [data-exp]')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())`); return b.length ? b : null; }, 'State Head expense buttons');
  check('State Head sees Recommend, not Approve, on a pending expense', sh.includes('Recommend') && !sh.includes('Approve'), JSON.stringify(sh));
  await evaluate(`window.prompt = () => 'Genuine travel for the Hassan visit'; document.querySelector('[data-exp-rec][data-rec="approve"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM approval_recommendations WHERE entity_type = 'expense' AND entity_id = 'EXP-RNA-1'").get().n === 1, 'recommendation saved');
  const rec = db.prepare("SELECT * FROM approval_recommendations WHERE entity_id = 'EXP-RNA-1'").get();
  const told = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'approval_recommendation' AND user_id = ?").get(users.admin).n;
  check('the State Head\'s recommendation is saved, the claim stays pending, and the Super Admin is told', rec && rec.recommendation === 'approve' && db.prepare("SELECT status FROM field_expenses WHERE id = 'EXP-RNA-1'").get().status === 'pending' && told >= 1, JSON.stringify({ rec: rec && rec.remarks, told }));
  check('no failed requests or errors on the State Head screen', problems.length === 0, JSON.stringify(problems));

  // Sales Director: main Expenses screen
  await openAs(users.salesDirector);
  await nav('expenses');
  await waitFor(() => evaluate(`!!document.getElementById('expTabBtnList')`), 'claims tab'); await evaluate(`document.getElementById('expTabBtnList').click()`);
  let sd = [];
  try { sd = await waitFor(async () => { const b = await buttonsIn('#view-expenses'); return b.some((t) => /^Recommend/.test(t) || APPROVE.test(t)) ? b : null; }, 'director expense buttons', 12000); } catch (_) { sd = await buttonsIn('#view-expenses'); }
  check('Sales Director (management) sees Recommend, not Approve, on expense claims', sd.some((t) => /^Recommend/.test(t)) && !sd.some((t) => APPROVE.test(t)), JSON.stringify(sd.filter((t) => /Approve|Reject|Recommend/.test(t))));

  // Service Manager: spare-part requests
  await openAs(SVC);
  await nav('servicecomplaints');
  let sv = [];
  try { sv = await waitFor(async () => { const b = await buttonsIn('#svcApprovals'); return b.length ? b : null; }, 'service approvals', 15000); } catch (_) { sv = await buttonsIn('#svcApprovals'); }
  check('Service Manager sees Recommend, not Approve, on a spare-part request', sv.includes('Recommend') && !sv.includes('Approve'), JSON.stringify(sv));

  // Marketing Manager: requested campaign. 13 Dec 2026: Campaign Management has one Review button per requested campaign;
  // the decision is chosen in its window. A paid campaign may be recommended there, never approved.
  await openAs(MKT);
  await waitFor(() => evaluate(`!!document.querySelector('#shdNav [data-shd-view="mkm>campaigns"]')`), 'marketing menu', 20000);
  await evaluate(`document.querySelector('#shdNav [data-shd-view="mkm>campaigns"]').click(); true`);
  await waitFor(() => evaluate(`!![...document.querySelectorAll('[data-crev]')].find((b) => b.offsetParent)`), 'campaign Review button', 20000);
  const rowButtons = await evaluate(`[...document.querySelector('[data-crev]').closest('tr').querySelectorAll('button')].map((b) => b.textContent.trim())`);
  await evaluate(`document.querySelector('[data-crev]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('form.tp-modal [name="decision"]')`), 'review window');
  const offered = await evaluate(`[...document.querySelectorAll('form.tp-modal [name="decision"] option')].map((o) => [o.value, o.textContent.trim()])`);
  check('Marketing Manager can recommend a requested paid campaign to the Super Admin; Approve is not offered', offered.some(([v, l]) => v === 'recommend' && /Super Admin/.test(l))
    && !offered.some(([v, l]) => v === 'approve' || /^Approve/.test(l)) && !rowButtons.some((t) => /Approve|Decide/.test(t)), JSON.stringify({ rowButtons, offered }));
  await evaluate(`(() => { const f = document.querySelector('form.tp-modal'); f.elements.decision.value = 'recommend'; f.elements.note.value = 'Good festival season plan'; f.requestSubmit(); return true; })()`);
  await waitFor(() => evaluate(`!document.querySelector('form.tp-modal')`), 'review saved');
  await new Promise((r) => setTimeout(r, 800));
  const camp = db.prepare("SELECT * FROM marketing_campaigns WHERE title = 'Diwali packaging push'").get();
  const cTold = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (title LIKE '%Diwali%' OR message LIKE '%Diwali%')").get(users.admin).n;
  check('the recommended campaign still waits for the Super Admin, who is told', cTold >= 1 && camp.status === 'requested' && !camp.approved_budget && problems.length === 0, JSON.stringify({ status: camp.status, approved: camp.approved_budget, problems }));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) { }
  try { chrome?.kill(); } catch (_) { }
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
