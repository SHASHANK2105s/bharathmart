'use strict';

/**
 * SP-13 / SP-14 browser check (headless Chrome over CDP, same bootstrap and driving approach as
 * sales-engineer-crm-workflows-browser.test.js):
 *   - Sales Engineer clicks the real Share Link button; clipboard path and prompt() fallback path
 *     both state which revision the link points to (read from the rendered toast / prompt text).
 *   - The customer opens the link: 200 while approved, the 409 "unavailable" page while a revised
 *     quote is pending approval, and the v2 proposal after re-approval.
 *   - Console errors, uncaught exceptions and failed network requests are recorded.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-share-link-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');

const LEAD_ID = 'ENQ-SHARE-BR-01';
db.prepare(`INSERT INTO leads (id, name, company, phone, state, branch, source, product, status, owner_id, created_at)
  VALUES (?, 'Share Browser Customer', 'Share Browser Foods', '9876500001', 'Karnataka', 'Karnataka', 'Website', 'Packing Machine', 'assigned', ?, ?)`)
  .run(LEAD_ID, users.rajesh, Date.now());

let ws;
let chrome;
let server;
let nextId = 0;
const pending = new Map();
const consoleErrors = [];
const failedRequests = [];
const documents = [];
const results = [];
const allResponses = [];
const requestUrls = new Map();
let loadEvents = 0;

function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}

async function waitFor(fn, label, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function api(method, route, body, token) {
  const res = await fetch(`${server.baseUrl}${route}`, {
    method,
    headers: { 'content-type': 'application/json', Cookie: `tp_token=${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}

async function openPortal(url) {
  const before = documents.length;
  const loadsBefore = loadEvents;
  await cdp('Page.navigate', { url });
  // Wait for the NEW document's load event; readyState alone can still be the previous page.
  await waitFor(() => documents.length > before && loadEvents > loadsBefore, `portal document ${url}`);
  return { status: documents[documents.length - 1].status, text: await evaluate('document.body ? document.body.innerText : ""') };
}

// Click the real Share Link button in the Quote Documents modal and return what the user sees.
async function clickShareLink(quoteId, mode) {
  await evaluate(`openQuoteDocuments(${JSON.stringify(quoteId)})`);
  await waitFor(() => evaluate(`document.getElementById('modalQuoteDocuments')?.classList.contains('active') && !!document.querySelector('#modalQuoteDocuments button[onclick*="generateAndCopyQuoteShareLink"]')`), 'Share Link button rendered');
  await evaluate(`(() => {
    window.__copied = null; window.__promptMsg = null; window.__promptVal = null;
    document.getElementById('toastWrap').innerHTML = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: ${mode === 'clipboard'
        ? 'async (text) => { window.__copied = text; }'
        : 'async () => { throw new Error("clipboard blocked (test)"); }'}
    } });
    window.prompt = (msg, val) => { window.__promptMsg = msg; window.__promptVal = val; return val; };
    document.querySelector('#modalQuoteDocuments button[onclick*="generateAndCopyQuoteShareLink"]').click();
  })()`);
  let out;
  try {
    out = mode === 'clipboard'
      ? await waitFor(() => evaluate(`window.__copied && (document.getElementById('toastWrap').textContent || '').trim() ? { url: window.__copied, text: document.getElementById('toastWrap').textContent.trim(), prompt: window.__promptMsg } : null`), 'clipboard toast')
      : await waitFor(() => evaluate(`window.__promptVal ? { url: window.__promptVal, text: window.__promptMsg, copied: window.__copied } : null`), 'prompt fallback');
  } catch (err) {
    const state = await evaluate(`JSON.stringify({ copied: window.__copied, promptMsg: window.__promptMsg, toast: document.getElementById('toastWrap').innerHTML, clipboardType: typeof navigator.clipboard?.writeText, fn: typeof window.generateAndCopyQuoteShareLink, btn: (document.querySelector('#modalQuoteDocuments button[onclick*=\"generateAndCopyQuoteShareLink\"]')||{}).outerHTML })`);
    const sent = [...requestUrls.values()].filter((u) => u.includes('share-link'));
    let direct;
    try { direct = await evaluate(`(async () => { const t0 = Date.now(); await generateAndCopyQuoteShareLink(${JSON.stringify(quoteId)}); return JSON.stringify({ ms: Date.now() - t0, copied: window.__copied, promptVal: window.__promptVal, toast: document.getElementById('toastWrap').textContent }); })()`); } catch (e) { direct = `threw ${e.message}`; }
    throw new Error(`${err.message}; shareLinkRequestsSent=${JSON.stringify(sent)}; directCall=${direct}; page state=${state}; console=${JSON.stringify(consoleErrors)}; failed=${JSON.stringify(failedRequests)}; responses=${JSON.stringify(allResponses.filter((r) => r.includes('/api/')).slice(-8))}`);
  }
  await evaluate(`closeModal('modalQuoteDocuments')`);
  return out;
}

async function run() {
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`,
  ], { stdio: 'ignore', windowsHide: true });

  let tabs;
  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    tabs = await res.json();
    return tabs?.find((t) => t.type === 'page');
  }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push((m.params.args || []).map((a) => a.value || a.description || '').join(' '));
    } else if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    } else if (m.method === 'Network.requestWillBeSent') {
      requestUrls.set(m.params.requestId, m.params.request.url);
    } else if (m.method === 'Network.responseReceived') {
      const { response, type } = m.params;
      allResponses.push(`${response.status} ${response.url.replace(/^https?:\/\/[^/]+/, '')}`);
      if (type === 'Document') documents.push({ url: response.url, status: response.status });
      else if (response.status >= 400) failedRequests.push(`${response.status} ${response.url}`);
    } else if (m.method === 'Page.loadEventFired') {
      loadEvents += 1;
    } else if (m.method === 'Network.loadingFailed' && !m.params.canceled) {
      failedRequests.push(`${m.params.errorText} ${requestUrls.get(m.params.requestId) || m.params.requestId}`);
    }
  };
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');

  // Real login for the Sales Engineer (browser session); the approver acts through the API.
  const login = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD, portal: 'crm' }),
  });
  const seToken = (login.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  check('Sales Engineer logs in', login.status === 200 && !!seToken, `status=${login.status}`);
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: seToken, httpOnly: true, sameSite: 'Lax' });
  // The CRM blocks writes for a self_leads_only user until they are checked in for the day
  // (isAgentBlocked in app.js), so check in exactly as employee-break-routing-verification does.
  const checkIn = await fetch(`${server.baseUrl}/api/attendance/check-in`, {
    method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${seToken}` },
    body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }),
  });
  check('Sales Engineer checks in for the day (required before CRM writes)', checkIn.status === 200 || checkIn.status === 201, `status=${checkIn.status}`);
  const approverRow = db.prepare('SELECT * FROM users WHERE id = ?').get(users.bhKA);
  const approverToken = jwt.sign({ id: approverRow.id, name: approverRow.name, email: approverRow.email, role: approverRow.role, tier: approverRow.tier, access_scope: approverRow.access_scope, state: approverRow.state, branch: approverRow.branch }, SECRET, { expiresIn: '1h' });

  const seRow = db.prepare('SELECT * FROM users WHERE id = ?').get(users.rajesh);
  const seMax = Number(getEffectiveDiscountPolicy(seRow, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' }).max_discount_pct) || 0;
  const approverMax = Number(getEffectiveDiscountPolicy(approverRow, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' }).max_discount_pct) || 0;
  const disc = seMax + 1;
  console.log(`[policy] sales_engineer max=${seMax}%, branch_head max=${approverMax}%, discount used=${disc}% (isolated DB policy tables)`);

  // v1: above SE limit -> pending -> branch head approves.
  const created = await api('POST', '/api/quotations', { lead_id: LEAD_ID, item: 'SHARE-BR-V1-SEALER', items: [{ item_name: 'SHARE-BR-V1-SEALER', quantity: 1, unit_price: 400000 }], discount_pct: disc, discount_reason: 'browser share test', valid_till: '2099-12-31' }, seToken);
  const qid = created.body?.id;
  const appr1 = await api('PATCH', `/api/quotations/${qid}/approval`, { status: 'approved' }, approverToken);
  check('precondition: v1 created pending and approved by branch head', created.status === 201 && created.body.approval_status === 'pending' && appr1.status === 200 && appr1.body.approval_status === 'approved',
    `create=${created.status}/${created.body?.approval_status} approve=${appr1.status}/${appr1.body?.approval_status}`);

  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'CRM loaded: attendance state loaded (writes unblocked)', 20000);

  // Share Link: clipboard path and prompt() fallback path.
  const viaClipboard = await clickShareLink(qid, 'clipboard');
  check('SP-13 clipboard path: link copied and toast states the revision',
    viaClipboard.url.includes('/q/') && viaClipboard.text.includes('current revision v1') && viaClipboard.prompt === null,
    `toast="${viaClipboard.text}"`);
  const viaPrompt = await clickShareLink(qid, 'prompt');
  check('SP-13 prompt() fallback path: prompt shows the link and states the revision',
    viaPrompt.url === viaClipboard.url && viaPrompt.text.includes('current revision v1') && viaPrompt.copied === null,
    `prompt="${viaPrompt.text}"`);
  const shareUrl = viaClipboard.url;

  // Customer opens the link while approved.
  const open1 = await openPortal(shareUrl);
  check('SP-14 customer opens the approved link: 200 with v1 proposal', open1.status === 200 && open1.text.includes('SHARE-BR-V1-SEALER'), `status=${open1.status}`);

  // Revise to v2 above SE limit -> pending; same link shows the 409 page.
  const rev = await api('PUT', `/api/quotations/${qid}`, { items: [{ item_name: 'SHARE-BR-V2-SEALER', quantity: 1, unit_price: 380000 }], discount_pct: disc, discount_reason: 'browser share test v2', change_reason: 'customer change' }, seToken);
  check('precondition: v2 revision is pending approval', rev.status === 200 && rev.body.version_number === 2 && rev.body.approval_status === 'pending', `status=${rev.status} v=${rev.body?.version_number} approval=${rev.body?.approval_status}`);
  const gated = await openPortal(shareUrl);
  check('SP-14 same link while pending: 409 "unavailable" page, no quote content',
    gated.status === 409 && gated.text.includes('Quotation Unavailable') && gated.text.includes('approval is still pending')
      && !gated.text.includes('SHARE-BR-V2') && !gated.text.includes('SHARE-BR-V1'),
    `status=${gated.status} text="${gated.text.replace(/\s+/g, ' ').slice(0, 140)}"`);

  // Re-approve; same link serves v2; Share Link now names v2.
  const appr2 = await api('PATCH', `/api/quotations/${qid}/approval`, { status: 'approved' }, approverToken);
  const open2 = await openPortal(shareUrl);
  check('SP-14 after re-approval the same link shows the v2 proposal',
    appr2.status === 200 && open2.status === 200 && open2.text.includes('SHARE-BR-V2-SEALER') && !open2.text.includes('SHARE-BR-V1-SEALER'),
    `approve=${appr2.status} status=${open2.status} text="${open2.text.replace(/\s+/g, ' ').slice(0, 160)}"`);
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM reloaded', 20000);
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'CRM reloaded: attendance state loaded (writes unblocked)', 20000);
  const viaClipboard2 = await clickShareLink(qid, 'clipboard');
  check('SP-13 after revision the Share Link names v2 and keeps the same URL',
    viaClipboard2.text.includes('current revision v2') && viaClipboard2.url === shareUrl, `toast="${viaClipboard2.text}"`);

  // Console and network.
  const unexpectedFailures = failedRequests.filter((f) => !/\/q\/[a-f0-9]+/.test(f));
  console.log(`[browser] documents: ${JSON.stringify(documents.map((d) => `${d.status} ${d.url.replace(server.baseUrl, '')}`))}`);
  console.log(`[browser] console errors: ${JSON.stringify(consoleErrors)}`);
  console.log(`[browser] failed/4xx-5xx sub-requests: ${JSON.stringify(failedRequests)}`);
  check('no browser console errors or uncaught exceptions', consoleErrors.length === 0, `${consoleErrors.length} error(s)`);
  check('no failed network requests other than the expected portal 409 document', unexpectedFailures.length === 0, `${unexpectedFailures.length} unexpected`);
}

run().catch((err) => {
  check('harness execution', false, err.stack || err.message);
}).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
