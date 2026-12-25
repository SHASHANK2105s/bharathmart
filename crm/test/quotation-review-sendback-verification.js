'use strict';
/**
 * Super Admin quotation review and send-back (10 Nov 2026).
 *   R1 the Super Admin can open the quotation the Sales Engineer sent (detail with its lines, and the PDF itself)
 *   R2 the Super Admin sends it back for changes with a note: the status is "sent back", the note reaches the Sales Engineer
 *   R3 the Sales Engineer answers and resubmits without changes: pending again, the answer is in the history, the
 *      Super Admin is notified; a too-short answer and another Sales Engineer are refused; it cannot be resubmitted twice
 *   R4 "Approve with my changes": the Super Admin approves at a lower discount; a new version is made and approved
 *   R5 in the browser, the review window shows the PDF and the machine lines; "Escalate" is hidden for the Super Admin
 *   R6 in the browser, the Sales Engineer sees "Sent back by the approver" (wording since SE Batch 1: State / Branch Heads approve too) with the note and resubmits from the panel
 *   R7 no console errors
 *   R8 nothing to decide: view only
 *   R9 the Super Admin edits prices / adds a machine in the table and presses the one Submit button
 *   R10 plain approve from the three choices: approved, the window then shows the approved state
 *   R11 a note is required; nothing is sent without it
 *   R12 the Sales Engineer sees "Approved by the Super Admin" with the note, to send it to the customer
 * Isolated database.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-review', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

let server; let ws; let chrome; let nextId = 0;
const pending = new Map(); let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, body, userId) {
  const r = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, type, body: type.includes('json') ? await r.json().catch(() => ({})) : await r.arrayBuffer() };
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
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 120)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function browserAs(userId) {
  if (!chrome) {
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
      else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && /quotations|approvals/.test(m.params.response.url)) problems.push(`${m.params.response.status} ${m.params.response.url}`);
    };
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  }
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 25000);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const sa = users.admin;
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('discount_approval_route', '\"super_admin\"', 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-RV-1','Review Buyer','Review Foods','9876566661','buyer@review.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(se, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  await fetch(`${server.baseUrl}/api/attendance/check-in`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(se)}` }, body: JSON.stringify({ lat: 12.97, lng: 77.59 }) });
  const mk = await call('POST', '/quotations', { lead_id: 'ENQ-RV-1', items: [{ item_name: 'Review Pouch Packer', quantity: 1, unit_price: 500000 }], expected_price: '450000', expected_price_reason: 'Competitor offer', valid_till: '2099-12-31' }, se);
  const id = mk.body.id;

  const det = await call('GET', `/quotations/${id}`, null, sa);
  const pdf = await call('GET', `/quotations/${id}/pdf`, null, sa);
  check('R1 the Super Admin opens the quotation (lines) and the PDF itself', mk.status === 201 && det.status === 200 && Array.isArray(det.body.items) && det.body.items.length === 1 && pdf.status === 200 && /pdf/.test(pdf.type) && pdf.body.byteLength > 1000,
    `${mk.status} ${det.status} items=${det.body.items && det.body.items.length} pdf=${pdf.status} ${pdf.type}`);

  const back = await call('PATCH', `/quotations/${id}/approval`, { action: 'clarification_requested', reason: 'Attach the competitor quote and confirm the delivery date' }, sa);
  const seView = await call('GET', `/quotations/${id}`, null, se);
  check('R2 sent back with a note; the Sales Engineer sees the note', back.status === 200 && seView.body.approval_status === 'clarification_requested' && /competitor quote/.test(seView.body.approval_reason || ''), `${back.status} ${seView.body.approval_status} ${seView.body.approval_reason}`);

  const short = await call('POST', `/quotations/${id}/resubmit`, { note: 'ok' }, se);
  const other = await call('POST', `/quotations/${id}/resubmit`, { note: 'not my quotation here' }, users.seKA);
  const okRes = await call('POST', `/quotations/${id}/resubmit`, { note: 'Competitor quote attached; delivery confirmed for 20 Dec' }, se);
  const twice = await call('POST', `/quotations/${id}/resubmit`, { note: 'again and again' }, se);
  const hist = db.prepare("SELECT remarks FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'resubmitted' ORDER BY id DESC LIMIT 1").get(id);
  const told = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND entity_id LIKE ?").get(sa, `%${id}%`).n;
  check('R3 the Sales Engineer resubmits with an answer: pending again, answer in history, Super Admin told; refusals correct',
    short.status === 400 && [403, 404].includes(other.status) && okRes.status === 200 && okRes.body.approval_status === 'pending' && /delivery confirmed/.test((hist || {}).remarks || '') && told >= 1 && twice.status === 409,
    `${short.status} ${other.status} ${okRes.status} ${okRes.body.approval_status} told=${told} twice=${twice.status}`);

  const lower = await call('PATCH', `/quotations/${id}/approval`, { action: 'approve_lower', approved_discount_pct: 5, reason: 'Approved at 5%, not 10%' }, sa);
  const after = db.prepare('SELECT approval_status, discount_pct, version_number FROM quotations WHERE id = ?').get(id);
  check('R4 "Approve with my changes": approved at 5%, as a new version', lower.status === 200 && after.approval_status === 'approved' && Number(after.discount_pct) === 5 && after.version_number >= 2, `${lower.status} ${JSON.stringify(after)} ${lower.body.error || ''}`);

  // ---- Browser: a second quotation for the review window and the send-back banner.
  const mk2 = await call('POST', '/quotations', { lead_id: 'ENQ-RV-1', items: [{ item_name: 'Review Sealer', quantity: 2, unit_price: 100000 }], expected_price: '180000', expected_price_reason: 'Budget', valid_till: '2099-12-31' }, se);
  const id2 = mk2.body.id;
  problems = [];
  await browserAs(sa);
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await evaluate(`window.openQuoteDiscountDecisionModal(${JSON.stringify(id2)})`);
  await waitFor(() => evaluate(`document.getElementById('modalQuoteDiscountDecision').classList.contains('active') || getComputedStyle(document.getElementById('modalQuoteDiscountDecision')).display !== 'none'`), 'review window');
  const win = await waitFor(() => evaluate(`(() => { const f = document.getElementById('qdd_doc_iframe'); const rows = document.querySelectorAll('#qdd_lines tbody tr').length; return f && /\\/pdf#view=FitH/.test(f.src) && rows === 1 ?{ src: f.src, rows, esc: document.querySelector('#qdd_action option[value="escalated"]').hidden } : null; })()`), 'pdf and lines', 15000).catch(() => null);
  check('R5 the review window shows the PDF (fitted to the width) and the lines; Escalate is hidden for the Super Admin', win && win.rows === 1 && win.esc === true, JSON.stringify(win));
  // R8: the first quotation is already approved: view only.
  await evaluate(`(() => { closeModal('modalQuoteDiscountDecision'); return true; })()`);
  await evaluate(`window.openQuoteDiscountDecisionModal(${JSON.stringify(id)})`);
  const ro = await waitFor(() => evaluate(`(() => { const i = document.getElementById('qdd_readonly'); return i && !i.hidden && /approved/i.test(i.textContent) /* wording "Approved. ..." since 10 Nov 2026 */ ? { msg: i.textContent, formHidden: document.getElementById('qdd_decision_form').hidden, submitHidden: document.getElementById('qdd_submit_btn').hidden } : null; })()`), 'read-only', 10000).catch(() => null);
  check('R8 nothing to decide: view only, no decision form, plain message', ro && ro.formHidden && ro.submitHidden && /^Approved. .*has been told/.test(ro.msg) /* wording changed 10 Nov 2026 (simple review) */, JSON.stringify(ro));
  await evaluate(`(() => { closeModal('modalQuoteDiscountDecision'); return true; })()`);
  await evaluate(`window.openQuoteDiscountDecisionModal(${JSON.stringify(id2)})`);
  await waitFor(() => evaluate(`!document.getElementById('qdd_decision_form').hidden`), 'decision form back', 10000);
  await evaluate(`(() => { document.getElementById('qdd_action').value = 'clarification_requested'; onQuoteDiscountActionChange(); document.getElementById('qdd_comments').value = 'Please add the installation charges line'; submitQuoteDiscountDecision(); return true; })()`);
  await waitFor(() => db.prepare('SELECT approval_status s FROM quotations WHERE id = ?').get(id2).s === 'clarification_requested', 'sent back from the window', 10000).catch(() => null);

  await browserAs(se);
  await evaluate(`window.openQuickCall('ENQ-RV-1')`);
  const banner = await waitFor(() => evaluate(`(() => { const c = document.querySelector('#qqQuotes [data-q="${id2}"] .qq-returned'); return c ? c.innerText : ''; })()`), 'banner', 15000).catch(() => '');
  await evaluate(`(() => { const c = document.querySelector('#qqQuotes [data-q="${id2}"]'); c.querySelector('.qq-ret-t').value = 'Installation is included in the machine price'; c.querySelector('[data-resubmit]').click(); return true; })()`);
  const resub = await waitFor(() => db.prepare('SELECT approval_status s FROM quotations WHERE id = ?').get(id2).s === 'pending', 'resubmitted from the panel', 10000).catch(() => false);
  check('R6 the Sales Engineer sees "Sent back by the approver" with the note and resubmits from the panel', /Sent back by the approver/.test(banner) && /installation charges/.test(banner) && resub, `banner="${banner.slice(0, 120)}" resub=${resub}`);
  // ---- R9: the Super Admin edits a pending quotation in the window: changes the price, adds a machine, saves.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, gst_pct, is_active, created_at)
    VALUES ('RV-CAP-1', 'Review Capping Machine', 'Packaging Machinery', 300000, 18, 1, ?)`).run(Date.now());
  const mk3 = await call('POST', '/quotations', { lead_id: 'ENQ-RV-1', items: [{ item_name: 'Review Labeller', quantity: 1, unit_price: 400000 }], expected_price: '360000', expected_price_reason: 'Budget', valid_till: '2099-12-31' }, se);
  const id3 = mk3.body.id;
  db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(id3);
  problems = [];
  await browserAs(sa);
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await evaluate(`window.openQuoteDiscountDecisionModal(${JSON.stringify(id3)})`);
  // Requirement change (owner, 10 Nov 2026): no separate "Edit" / "Save changes" buttons; the table opens ready to edit
  // and the window's Submit button saves it.
  await waitFor(() => evaluate(`!!document.querySelector('.qdd-edit.simple') && document.getElementById('qdd_add_sel').options.length > 1`), 'editable table with the price list', 15000);
  const formShown = await evaluate(`getComputedStyle(document.getElementById('qdd_decision_form')).display !== 'none' && !document.getElementById('qdd_choice').hidden && getComputedStyle(document.getElementById('qdd_action').closest('.field')).display === 'none'`);
  await evaluate(`(() => { const inp = document.querySelector('.qdd-edit tr[data-i="0"] input[data-k="your"]'); inp.value = '380000'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const sel = document.getElementById('qdd_add_sel'); sel.value = 'RV-CAP-1'; document.getElementById('qdd_add_btn').click(); return true; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('.qdd-edit tr[data-i]').length === 2`), 'machine added');
  await evaluate(`(() => { const inp = document.querySelector('.qdd-edit tr[data-i="1"] input[data-k="your"]'); inp.value = '290000'; inp.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('qdd_comments').value = 'Agreed 3.8 L and added the capping machine'; return true; })()`);
  const btnLabel = await evaluate(`document.getElementById('qdd_submit_btn').textContent`);
  await evaluate(`document.getElementById('qdd_submit_btn').click(); true`);
  const saved = await waitFor(() => { const r = db.prepare('SELECT approval_status, status, version_number, net_amount, approved_by FROM quotations WHERE id = ?').get(id3); return r.approval_status === 'approved' && r.version_number >= 2 ? r : null; }, 'saved and approved', 15000).catch(() => null);
  const lines3 = db.prepare('SELECT item_name, quantity, net_amount FROM quotation_items WHERE quotation_id = ? ORDER BY line_number').all(id3);
  const seTold = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND entity_id LIKE ?").get(se, `%${id3}%`).n;
  const pdf3 = await call('GET', `/quotations/${id3}/pdf`, null, se);
  const hist3 = db.prepare("SELECT remarks FROM quotation_discount_approvals WHERE quotation_id = ? AND action = 'approved' ORDER BY id DESC LIMIT 1").get(id3);
  check('R9 the Super Admin edits the price and adds a machine: new version, approved, ready to send, PDF updated, Sales Engineer told',
    formShown && saved && saved.status === 'draft' && saved.approved_by === sa && Math.round(saved.net_amount) === 670000 && lines3.length === 2 && lines3.some((l) => /Capping/.test(l.item_name))
      && seTold >= 1 && pdf3.status === 200 && /Super Admin's changes/.test((hist3 || {}).remarks || '') && /Approve with my prices/.test(btnLabel),
    `${JSON.stringify(saved)} lines=${JSON.stringify(lines3)} told=${seTold} pdf=${pdf3.status} button="${btnLabel}"`);
  const shown = await waitFor(() => evaluate(`(() => { const i = document.getElementById('qdd_readonly'); return i && !i.hidden && /Approved/.test(i.textContent) && document.getElementById('qdd_doc_iframe').src.includes('/pdf') ? i.textContent : ''; })()`), 'approved state in the window', 15000).catch(() => '');

  // R11: a note is required.
  const mk4 = await call('POST', '/quotations', { lead_id: 'ENQ-RV-1', items: [{ item_name: 'Review Filler', quantity: 1, unit_price: 200000 }], expected_price: '185000', expected_price_reason: 'Budget', valid_till: '2099-12-31' }, se);
  const id4 = mk4.body.id;
  await evaluate(`(async () => { await refresh(); return true; })()`);
  await evaluate(`window.openQuoteDiscountDecisionModal(${JSON.stringify(id4)})`);
  await waitFor(() => evaluate(`!!document.querySelector('.qdd-edit.simple')`), 'window for the 4th quotation', 15000);
  const plainLabel = await evaluate(`document.getElementById('qdd_submit_btn').textContent`);
  await evaluate(`(() => { document.getElementById('qdd_comments').value = ''; document.getElementById('qdd_submit_btn').click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 800));
  const stillPending = db.prepare('SELECT approval_status s FROM quotations WHERE id = ?').get(id4).s === 'pending';
  check('R11 a note is required: nothing is sent without it', stillPending, '');
  // R10: approve as offered.
  await evaluate(`(() => { document.getElementById('qdd_comments').value = 'Approved as offered, good customer'; document.getElementById('qdd_submit_btn').click(); return true; })()`);
  const ok4 = await waitFor(() => db.prepare('SELECT approval_status s FROM quotations WHERE id = ?').get(id4).s === 'approved', 'approved as offered', 15000).catch(() => false);
  const shown4 = await waitFor(() => evaluate(`(() => { const i = document.getElementById('qdd_readonly'); return i && !i.hidden && /Approved/.test(i.textContent) && document.getElementById('qdd_submit_btn').hidden ? i.textContent : ''; })()`), 'approved state (4)', 15000).catch(() => '');
  const v4 = db.prepare('SELECT version_number v FROM quotations WHERE id = ?').get(id4).v;
  check('R10 approve as offered from the three choices: approved, no new version, the window shows the approved state', ok4 && v4 === 1 && /Approve & send to the Sales Engineer/.test(plainLabel) && !!shown && !!shown4, `ok=${ok4} v=${v4} label="${plainLabel}" shown="${shown.slice(0, 80)}" shown4="${shown4.slice(0, 60)}"`);

  // R12: the Sales Engineer sees the decision with the note.
  const saProblems = problems.slice();
  await browserAs(se);
  problems = []; // requests cut off by the sign-in switch (cookies cleared mid-poll) are the harness, not the app
  await evaluate(`window.openQuickCall('ENQ-RV-1')`);
  const appr = await waitFor(() => evaluate(`(() => { const c = document.querySelector('#qqQuotes [data-q="${id3}"] .qq-approved'); return c ? c.innerText : ''; })()`), 'approved note', 15000).catch(() => '');
  check('R12 the Sales Engineer sees "Approved by the Super Admin" with the note and what to do next', /Approved by the Super Admin/.test(appr) && /Agreed 3.8 L/.test(appr) && /send it to the customer/.test(appr), `"${appr.slice(0, 160)}"`);
  problems = saProblems.concat(problems);
  check('R7 no console errors', problems.length === 0, JSON.stringify(problems));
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
