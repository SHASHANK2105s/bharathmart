'use strict';

/**
 * Super Admin panel fixes in the browser (headless Chrome over CDP, isolated database):
 *  G4  the header shows the signed-in user's own name and role (was "Rajesh Kumar / Sales Engineer" for everyone);
 *  G3  the audit trail loads from the server with filters, total, paging and a CSV link carrying the same filters;
 *      names and record ids are escaped (a user named with HTML is shown as text, nothing runs);
 *  S2  "I shared it myself" records a manual share and moves the quotation to Sent (not system delivery).
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-panel-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const click = (sel, label) => waitFor(() => evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetParent !== null); if (!el) return false; el.click(); return true; })()`), label || sel);
async function openAs(uid) {
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await new Promise((r) => setTimeout(r, 800));
}

async function run() {
  const SA = users.admin; const SE = users.rajesh; const BH = users.bhKA;
  require('../services/field-visit-otp').ensureSchema();
  if (!db.prepare('PRAGMA table_info(service_visits)').all().some((c) => c.name === 'visit_type')) db.exec("ALTER TABLE service_visits ADD COLUMN visit_type TEXT DEFAULT 'service'");
  db.prepare(`INSERT INTO service_visits (id,item,scheduled_date,owner_id,status,visit_type,visit_started_at,check_out_at,check_in_verified_at,check_out_verified_at,otp_time_ms,created_at,updated_at)
    VALUES ('SV-SA-OTP','Demo machine','2026-12-09',?,'completed','sales_field',?,?,?,?,1800000,?,?)`)
    .run(SE, Date.now() - 1800000, Date.now(), Date.now() - 1800000, Date.now(), Date.now(), Date.now());
  // A user whose name is an HTML/script payload: must be shown as text in the audit trail.
  const evil = '<img src=x onerror="window.__pwned=1">Evil Name';
  db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?, 'evil@technopac.test', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(evil, Date.now());
  const evilId = db.prepare("SELECT id FROM users WHERE email = 'evil@technopac.test'").get().id;
  db.prepare(`INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, 'updated', 'user', '<b>x</b>', NULL, ?)`).run(evilId, Date.now());
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')`).run(SE, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SAP-1','SAP Buyer','SAP Foods','9876511111','sap@foods.test','Karnataka','Bengaluru','Karnataka','Website','X','assigned',?,?)`).run(SE, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('SAP-1','SAP Packer','Packaging Machinery',400000,250000,10,18,1,?)`).run(Date.now());
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  // Something to audit: a matrix change.
  const m = await json('GET', '/api/settings/rbac-matrix', null, SA);
  await json('PUT', '/api/settings/rbac-matrix', { matrix: { sales_engineer: { dealer_management: m.body.matrix.sales_engineer.dealer_management } } }, SA);

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); return; }
    if (msg.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`);
    else if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 500 && msg.params.response.url.startsWith(server.baseUrl)) problems.push(`${msg.params.response.status} ${msg.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  // ---------------- G4 header identity
  await openAs(SA);
  const hdr = JSON.parse(await evaluate(`JSON.stringify({ n: document.getElementById('seHeaderUserName').textContent, r: document.getElementById('seHeaderUserRole').textContent })`));
  check('G4: the header shows the Super Admin\'s own name and role (not the Sales Engineer placeholder)', hdr.n === 'Test Super Admin' && hdr.r === 'Super Admin', JSON.stringify(hdr));
  await waitFor(() => evaluate(`(document.getElementById('towerFieldVisitTimesBody')?.innerText || '').includes('SV-SA-OTP')`), 'verified visit times shown in Control Tower');
  check('Super Admin Control Tower shows customer visit, engineer, OTP-confirmed duration and time basis', await evaluate(`(() => { const t = document.getElementById('towerFieldVisitTimesBody')?.innerText || ''; return t.includes('SV-SA-OTP') && t.includes('Rajesh Kumar') && t.includes('Both OTPs') && t.includes('0h 30m'); })()`));
  await openAs(BH);
  const hdrBh = JSON.parse(await evaluate(`JSON.stringify({ n: document.getElementById('seHeaderUserName').textContent, r: document.getElementById('seHeaderUserRole').textContent })`));
  check('G4: a Branch Head sees their own name and "Branch Head"', hdrBh.n === 'Karnataka Branch Head' && hdrBh.r === 'Branch Head', JSON.stringify(hdrBh));

  // ---------------- G3 audit trail
  await openAs(SA);
  // 10 Dec 2026 (owner's Control Centre brief): the Super Admin's audit trail is now the Control Centre's Audit Logs
  // page (same /api/admin/audit-logs, filters and CSV). The checks below are unchanged in substance: total shown,
  // HTML in names escaped, action filter, filtered CSV.
  await click('#shdNav [data-sac="audit"]', 'Audit Logs menu item');
  const AUD = '#sacAuditOut';
  await waitFor(() => evaluate(`document.querySelectorAll('${AUD} tbody tr').length > 0 && /entr/.test(document.querySelector('${AUD} .scc-muted').textContent)`), 'audit trail loaded', 20000);
  check('G3: the audit trail loads from the server with a total', true, await evaluate(`document.querySelector('${AUD} .scc-muted').textContent`));
  const injected = await evaluate(`!!document.querySelector('${AUD} img') || !!document.querySelector('${AUD} b') || window.__pwned === 1`);
  const shownAsText = await evaluate(`document.querySelector('${AUD}').innerText.includes('<img src=x')`);
  const where = await evaluate(`JSON.stringify([...document.querySelectorAll('img[src="x"]')].map((i) => { const c = i.closest('[id]'); return c ? c.id : String(i.parentElement && i.parentElement.className); }))`);
  check('G3: names and record ids are escaped in the audit trail (a user named with HTML is shown as text)', shownAsText && !(await evaluate(`!!document.querySelector('${AUD} img') || !!document.querySelector('${AUD} b')`)), `text=${shownAsText}`);
  check('XSS: the user name payload is not injected or run anywhere on the Super Admin page', !injected && where === '[]', `pwned=${await evaluate('window.__pwned === 1')} injected into: ${where}`);
  await evaluate(`(() => { const f = document.getElementById('sacAuditF'); f.elements.action.value = 'rbac_permission_matrix_updated'; f.requestSubmit(); return true; })()`);
  await waitFor(() => evaluate(`(() => { const rows = [...document.querySelectorAll('${AUD} tbody tr')].map((tr) => (tr.children[2] || {}).innerText || ''); return rows.length > 0 && rows.every((t) => /rbac permission matrix updated/.test(t)); })()`), 'filtered', 10000);
  check('G3: filtering by action shows only matrix changes', true, '');
  const href = await evaluate(`document.getElementById('sacAuditCsv').getAttribute('href')`);
  const csv = await evaluate(`fetch(document.getElementById('sacAuditCsv').getAttribute('href'), { credentials: 'same-origin' }).then(async (r) => ({ s: r.status, t: r.headers.get('content-type'), b: await r.text() }))`);
  check('G3: the CSV link carries the same filter and downloads only those rows', /action=rbac_permission_matrix_updated/.test(href) && csv.s === 200 && /text\/csv/.test(csv.t) && /rbac_permission_matrix_updated/.test(csv.b) && !/Evil Name/.test(csv.b), href);
  await openAs(BH);
  const bhAudit = await json('GET', '/api/admin/audit-logs', null, BH);
  check('G3: a Branch Head cannot read the audit trail (403)', bhAudit.status === 403, `${bhAudit.status}`);

  // ---------------- S2 shared manually
  const q = await json('POST', '/api/quotations', { lead_id: 'ENQ-SAP-1', item: 'SAP Packer', items: [{ item_name: 'SAP Packer', product_code: 'SAP-1', quantity: 1 }] }, SE);
  check('setup: a draft quotation that needs no approval, with no "sent via" yet', q.status === 201 && db.prepare('SELECT sent_via FROM quotations WHERE id = ?').get(q.body.id).sent_via === null, `${q.status}`);
  await openAs(SE);
  await evaluate(`openQuoteDocuments(${JSON.stringify(q.body.id)}); true`);
  await waitFor(() => evaluate(`!!document.getElementById('shareManualQuoteBtn') && document.getElementById('shareManualQuoteBtn').offsetParent !== null`), 'manual share button', 15000);
  // Super Admin 2.1 UI: the browser prompt() was replaced by an in-page dialog; the test fills the dialog's note
  // field instead of stubbing window.prompt (was: window.prompt = () => 'Sent from my phone ...'). Same assertions.
  await evaluate(`document.getElementById('qd_channel').value = 'WhatsApp'; document.getElementById('shareManualQuoteBtn').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.tp-dialog textarea[name="note"]')`), 'manual share dialog', 10000);
  check('UI: "I shared it myself" opens an accessible dialog (not a browser prompt) with the note field focused',
    await evaluate(`(() => { const d = document.querySelector('.tp-dialog [role="dialog"]'); return !!d && d.getAttribute('aria-modal') === 'true' && document.activeElement === document.querySelector('.tp-dialog textarea[name="note"]'); })()`));
  await evaluate(`(() => { const f = document.querySelector('.tp-dialog form'); f.elements.note.value = 'Sent from my phone to the purchase manager'; f.requestSubmit(); return true; })()`);
  await waitFor(() => db.prepare('SELECT status FROM quotations WHERE id = ?').get(q.body.id).status === 'sent', 'quote sent', 15000);
  // 17 Nov 2026: the server writes the audit entry a few statements after it marks the quotation sent; this test reads
  // the database from another process, so it waits for the audit entry too (it read too early on a busy machine).
  await waitFor(() => !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'quotation_sent' AND entity_id = ?").get(q.body.id), 'quote sent audit entry', 15000);
  const row = db.prepare('SELECT status, sent_via FROM quotations WHERE id = ?').get(q.body.id);
  const send = db.prepare('SELECT delivery_status, delivery_mode FROM quotation_sends WHERE quotation_id = ? ORDER BY id DESC LIMIT 1').get(q.body.id);
  const aud = db.prepare("SELECT details FROM audit_logs WHERE action = 'quotation_sent' AND entity_id = ? ORDER BY id DESC LIMIT 1").get(q.body.id);
  check('S2: "I shared it myself" moves the quotation to Sent via WhatsApp', row.status === 'sent' && row.sent_via === 'WhatsApp', JSON.stringify(row));
  check('S2: it is recorded as a manual share with the note, not as system delivery', send.delivery_status === 'shared_manually' && send.delivery_mode === 'manual' && aud && /shared_manually.*true/.test(aud.details) && /purchase manager/.test(aud.details), JSON.stringify(send));
  const pend = await json('POST', '/api/quotations', { lead_id: 'ENQ-SAP-1', item: 'SAP Packer', items: [{ item_name: 'SAP Packer', product_code: 'SAP-1', quantity: 1 }], discount_pct: 9, discount_reason: 'Competitor' }, SE);
  const manualPending = await json('POST', `/api/quotations/${pend.body.id}/send`, { channel: 'Email', delivery: 'manual', note: 'x' }, SE);
  check('S2: a quotation still awaiting approval cannot be "shared manually" either (409)', manualPending.status === 409, `${manualPending.status}`);

  // Panel-wise control centre: use the existing Super Admin Setup, RBAC matrix and audit-backed API.
  await openAs(SA);
  // 10 Dec 2026 (owner's Control Centre brief): the Panel-wise Controls editor now opens from Employees & Roles >
  // Feature access by panel inside the Control Centre, instead of the old Setup menu item.
  await click('#shdNav [data-sac="employees"]', 'Employees & Roles menu item');
  await click('[data-tab-key="employees"][data-tab="features"]', 'Panel-wise Controls navigation');
  await waitFor(() => evaluate(`document.getElementById('view-saconsole')?.classList.contains('active') && !!document.querySelector('#sacRoot #setup-panel-controlcentre')`), 'Control Centre view');
  await waitFor(() => evaluate(`document.getElementById('setup-panel-controlcentre')?.classList.contains('active')`), 'Panel-wise Controls setup panel');
  await waitFor(() => evaluate(`document.querySelectorAll('#saCcPanelList .sa-cc-panel').length === 18`), '18 live panel rows');
  check('Control Centre: its Super Admin navigation opens all 18 panels in the existing editor (inside the Control Centre)',
    await evaluate(`document.querySelectorAll('#saCcPanelList .sa-cc-panel').length === 18`));
  const authorityRule = await json('POST', '/api/finance/approval-rules', {
    subject_type: 'tier', subject: 'accounts', txn_type: 'expense', max_amount: 50000,
    state_scope: 'Karnataka', branch_scope: 'Bangalore',
  }, SA);
  check('setup: the isolated Finance API has a real approval rule for the read-only authority view', authorityRule.status === 201, `${authorityRule.status}`);
  await click('#saCcPanelList button[data-action="toggle-panel"][data-panel-id="2-14"]', 'Accounts / Finance panel');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcPanelList [data-action="select-feature"][data-feature-id="approval-authority"]')`), 'Finance approval authority feature');
  await click('#saCcPanelList [data-action="select-feature"][data-feature-id="approval-authority"]', 'Finance approval authority');
  await waitFor(() => evaluate(`document.querySelector('#saCcDetail')?.innerText.includes('₹50,000')`), 'live Finance approval limit');
  check('Control Centre: Finance approval authority shows real state/branch and amount limits read-only, with recent decision history and no fake edit controls',
    await evaluate(`(() => { const t = document.querySelector('#saCcDetail')?.innerText || ''; return t.includes('Karnataka') && t.includes('Bangalore') && t.includes('₹50,000') && t.includes('Recent Finance approval history') && t.includes('Not Connected') && !document.querySelector('#saCcDetail [data-feature-access] [data-action="save-feature-access"]'); })()`));

  await evaluate(`(() => { const i = document.getElementById('saCcGlobalSearch'); i.value = 'Discount Limit'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(() => evaluate(`document.querySelector('#saCcSearchResults .sa-cc-search-result[data-kind="feature"]')?.textContent.includes('Discount Authority')`), 'feature search');
  await evaluate(`document.querySelector('#saCcSearchResults .sa-cc-search-result[data-kind="feature"]')?.click(); true`);
  await waitFor(() => evaluate(`document.querySelector('#saCcDetail h3')?.textContent === 'Discount Authority'`), 'feature detail');
  check('Control Centre: feature search opens its role/module editor, audit reason and existing settings links',
    await evaluate(`!!document.querySelector('#saCcDetail [data-permission-card] [data-permission-reason]') && !!document.querySelector('#saCcDetail [data-action="save-permissions"]') && !!document.querySelector('#saCcDetail [data-action="open-setup"]')`));

  await evaluate(`(() => { const i = document.getElementById('saCcGlobalSearch'); i.value = 'Enquiries'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const enquiryResult = '#saCcSearchResults button[data-action="search-result"][data-kind="feature"][data-result-id="2-6:enquiries"]';
  await waitFor(() => evaluate(`!!document.querySelector(${JSON.stringify(enquiryResult)})`), 'Sales Engineer enquiry feature search result');
  await click(enquiryResult, 'Sales Engineer enquiry feature');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcDetail [data-feature-access] [data-action="access-tab"][data-tab="role"]')`), 'feature access tabs');
  await click('#saCcDetail [data-action="access-tab"][data-tab="role"]', 'role permissions tab');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcDetail [data-feature-action="V"]')`), 'role feature actions');
  await evaluate(`(() => {
    window.confirm = () => true;
    const inherit = document.querySelector('#saCcDetail [data-feature-inherit]');
    inherit.checked = false;
    inherit.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelectorAll('#saCcDetail [data-feature-action]').forEach((input) => { input.checked = false; });
    document.querySelector('#saCcDetail [data-feature-action="V"]').checked = true;
    document.querySelector('#saCcDetail [data-feature-action="E"]').checked = true;
    document.querySelector('#saCcDetail [data-feature-reason]').value = 'Browser role feature override.';
    document.querySelector('#saCcDetail [data-action="save-feature-access"]').click();
    return true;
  })()`);
  const roleOverrideResult = await waitFor(async () => {
    const row = db.prepare(`SELECT actions_json FROM rbac_feature_permissions WHERE target_type = 'role' AND target_id = 'sales_engineer' AND panel_id = '2-6' AND feature_id = 'enquiries'`).get();
    if (row) return { ok: JSON.stringify(JSON.parse(row.actions_json)) === JSON.stringify(['V', 'E']), actions: row.actions_json };
    const state = JSON.parse(await evaluate(`JSON.stringify({
      message: document.querySelector('#saCcDetail .sa-cc-save-message')?.textContent || '',
      buttonDisabled: document.querySelector('#saCcDetail [data-action="save-feature-access"]')?.disabled,
      selectedFeature: document.querySelector('#saCcDetail [data-feature-access] .sa-cc-access-tabs .is-active')?.dataset.tab || ''
    })`));
    return state.message && !state.buttonDisabled ? { ok: false, state } : false;
  }, 'role feature override save response');
  check('Control Centre: feature role tab saves an audited feature-specific override',
    roleOverrideResult.ok, JSON.stringify(roleOverrideResult));

  const salesEngineerName = db.prepare('SELECT name FROM users WHERE id = ?').get(SE).name;
  await evaluate(`(() => { const i = document.getElementById('saCcGlobalSearch'); i.value = ${JSON.stringify(salesEngineerName)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const employeeResult = `#saCcSearchResults button[data-action="search-result"][data-kind="user"][data-result-id="${SE}"]`;
  await waitFor(() => evaluate(`!!document.querySelector(${JSON.stringify(employeeResult)})`), 'Sales Engineer employee search result');
  await click(employeeResult, 'Sales Engineer employee');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcDetail [data-action="save-feature-access"][data-target-type="employee"]')`), 'employee-specific feature editor');
  await waitFor(() => evaluate(`document.querySelector('#saCcDetail').innerText.includes('Inherited feature actions:')`), 'employee inherited and effective access');
  check('Control Centre: employee search opens the employee-specific access view with role inheritance visible',
    await evaluate(`document.querySelector('#saCcDetail [data-feature-inherit]')?.checked === true && document.querySelector('#saCcDetail').innerText.includes('Inherited feature actions:')`));
  await click('#saCcDetail [data-action="access-tab"][data-tab="data_scope"]', 'data scope tab');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcDetail [data-data-scope]')`), 'connected Sales data scope controls');
  check('Control Centre: employee data-scope tab exposes only the connected scope editor',
    await evaluate(`!!document.querySelector('#saCcDetail [data-data-scope]') && document.querySelector('#saCcDetail [data-action="save-data-scope"]')?.dataset.targetType === 'employee'`));

  await click('#saCcPanelList button[data-action="toggle-panel"][data-panel-id="2-15"]', 'HR / Attendance panel');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcPanelList [data-action="select-feature"][data-feature-id="sensitive-employee-fields"]')`), 'HR sensitive fields feature');
  await click('#saCcPanelList [data-action="select-feature"][data-feature-id="sensitive-employee-fields"]', 'HR sensitive employee fields');
  await waitFor(() => evaluate(`document.querySelector('#saCcDetail h3')?.textContent === 'Sensitive Employee Fields'`), 'HR feature details');
  await click('#saCcDetail [data-action="access-tab"][data-tab="role"]', 'HR role permission tab');
  await waitFor(() => evaluate(`!!document.querySelector('#saCcDetail [data-feature-action="V"]') && !!document.querySelector('#saCcDetail [data-feature-action="E"]')`), 'HR sensitive actions');
  check('Control Centre: HR sensitive-field view and edit actions are connected and separately configurable',
    await evaluate(`(() => { const t = document.querySelector('#saCcDetail')?.innerText || ''; return t.includes('View unmasked personal and emergency fields') && t.includes('Edit sensitive profile fields') && !!document.querySelector('#saCcDetail [data-permission-reason]') && !!document.querySelector('#saCcDetail [data-action="save-feature-access"]'); })()`));

  check('no page errors or server errors', problems.length === 0, JSON.stringify(problems));
}

run().catch(async (err) => {
  let detail = err.stack || err.message;
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      const state = await evaluate(`JSON.stringify({
        url: location.href,
        readyState: document.readyState,
        initialLoadComplete,
        activeNav: document.querySelector('.nav-item.active')?.id || null,
        adminNavDisplay: document.getElementById('navAdmin')?.style.display || null,
        adminViewClasses: document.getElementById('view-admin')?.className || null,
        currentTier: (typeof currentUser !== 'undefined' && currentUser?.tier) || window._activeCrmPanel || null
      })`);
      detail += `\nBrowser state: ${state}\nBrowser errors: ${JSON.stringify(problems)}`;
    } catch (diagnosticError) {
      detail += `\nBrowser diagnostics unavailable: ${diagnosticError.message}`;
    }
  }
  check('harness execution', false, detail);
}).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
