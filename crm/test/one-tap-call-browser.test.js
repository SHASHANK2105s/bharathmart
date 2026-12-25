'use strict';

/**
 * One-tap calling (owner, 30 Oct 2026), headless Chrome, as a Sales Engineer:
 *   A. telephony on (simulation, the same path a live provider uses): tapping the customer's number opens the dialer
 *      panel and places the call at once (no second "Call" press); when the call ends the dialer closes and the Log call
 *      card opens for that customer;
 *   B. no telephony provider (or not switched on for this person): tapping the number does not hang; the Log call card opens with the number and
 *      "Call from my phone" and tells the engineer to dial and come back.
 *   Keypad dialling stays deliberate: triggerClickToDial(lead) without autoCall still does not place a call.
 */
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'one-tap-call-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let ws; let chrome; let nextId = 0; const pending = new Map(); const problems = [];
const cdp = (method, params = {}) => { const id = ++nextId; return new Promise((resolve, reject) => { const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 60000); pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); }); ws.send(JSON.stringify({ id, method, params })); }); };
async function evaluate(expression) { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; }
async function waitFor(fn, label, timeout = 20000) { const end = Date.now() + timeout; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await new Promise((r) => setTimeout(r, 250)); } throw new Error(`Timed out waiting for ${label}`); }
const SHOWN = "((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none' && !el.hidden && !el.classList.contains('hidden'))";

// asForm: the way Exotel posts it (application/x-www-form-urlencoded, CallSid / Status / Duration).
async function providerSays(server, status, seconds, asForm) {
  const row = db.prepare("SELECT provider_call_id FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1' ORDER BY created_at DESC LIMIT 1").get();
  const r = asForm
    ? await fetch(`${server.baseUrl}/api/telephony/webhook`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ CallSid: row.provider_call_id, Status: status, Duration: String(seconds) }).toString() })
    : await fetch(`${server.baseUrl}/api/telephony/webhook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ call_id: row.provider_call_id, status, duration: seconds }) });
  return r.status;
}
async function openAs(server, userId) {
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate("!!document.getElementById('userBox')?.innerText.trim() && typeof isAgentBlocked === 'function' && !isAgentBlocked() && Array.isArray(cache?.leads) && cache.leads.length > 0"), 'CRM loaded', 40000);
  await evaluate("(() => { const b = [...document.querySelectorAll('.nav-item[data-view=\"enquiries\"]')].find((x) => x.getClientRects().length) || document.querySelector('.nav-item[data-view=\"enquiries\"]'); b.click(); return true; })()");
  await waitFor(() => evaluate("!![...document.querySelectorAll('a.tel-link[onclick*=\"ENQ-OTC-1\"]')].find((a) => a.getClientRects().length)"), 'number link in the enquiry list');
}

(async () => {
  let serverA; let serverB;
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const now = Date.now(); const SE = users.rajesh;
    const today = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(SE);
    db.prepare('INSERT INTO attendance (user_id, work_date, check_in_at, check_in_lat, check_in_lng, status, created_at) VALUES (?, ?, ?, 12.97, 77.59, ?, ?)').run(SE, today, now - 3600e3, 'checked_in', now);
    db.prepare("INSERT INTO leads (id, name, company, phone, city, state, branch, status, owner_id, created_at, assigned_at) VALUES ('ENQ-OTC-1', 'Tap Buyer', 'Tap Foods', '9000077771', 'Bengaluru', 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)").run(SE, now - 600e3, now - 600e3);

    const port = await tb.findFreePort();
    chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
    let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs.find((t) => t.type === 'page'); }, 'Chrome', 30000);
    ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
      if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    };
    await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

    // ---------------- A. telephony on (simulation)
    // Telephony is switched on per person by the admin, with the engineer's own mobile (the provider rings it first).
    db.prepare("UPDATE users SET telephony_enabled = 1, business_mobile_number = '9000011110' WHERE id = ?").run(SE);
    serverA = await tb.startTestServer({ env: { TELEPHONY_MODE: 'simulation', TELEPHONY_ENABLED: 'true' } });
    await openAs(serverA, SE);
    const callsBefore = db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n;
    await evaluate("[...document.querySelectorAll('a.tel-link[onclick*=\"ENQ-OTC-1\"]')].find((a) => a.getClientRects().length).click(); true");
    await waitFor(() => db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n > callsBefore, 'call placed', 15000);
    const dialer = await evaluate(`({ open: ${SHOWN}(document.getElementById('crmDialerWidget')), quickOpen: !document.getElementById('qqOverlay') || !document.getElementById('qqOverlay').hidden })`);
    check('A: tapping the number opens the dialer panel and places the call at once (one tap)', dialer.open, JSON.stringify(dialer));
    const hook = await providerSays(serverA, 'completed', 95);
    check('A: the provider reports the end of the call (webhook)', hook === 200, `status=${hook}`);
    await waitFor(() => evaluate("!!document.getElementById('qqOverlay') && !document.getElementById('qqOverlay').hidden && /Tap Buyer/.test(document.getElementById('qqTitle')?.textContent || '')"), 'Log call card after the call', 60000);
    const after = await evaluate(`({ dialerClosed: !${SHOWN}(document.getElementById('crmDialerWidget')), msg: document.getElementById('qqMsg')?.textContent || '', chosen: document.getElementById('qqDisp')?.value || null })`);
    check('A: when the call ends the dialer closes and the Log call card opens for that customer, nothing pre-chosen', after.dialerClosed && /Call ended/i.test(after.msg) && after.chosen === null, JSON.stringify(after));
    await evaluate("closeQuickCall(); true");
    // A call nobody answers: the card opens with "Didn't pick up" chosen, so only the call-back time is left.
    const c2 = db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n;
    await evaluate("[...document.querySelectorAll('a.tel-link[onclick*=\"ENQ-OTC-1\"]')].find((a) => a.getClientRects().length).click(); true");
    await waitFor(() => db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n > c2, 'second call placed', 15000);
    const formHook = await providerSays(serverA, 'no-answer', 0, true);
    check('A: the end of a call posted as a form, the way Exotel sends it, is accepted', formHook === 200, `status=${formHook}`);
    await waitFor(() => evaluate("!document.getElementById('qqOverlay').hidden && document.getElementById('qqCallStatus')?.value === 'not_connected' && document.getElementById('qqDisp')?.value === 'rnr'"), 'Log call card with no answer', 60000);
    // 18 Dec 2026 (owner): the call-back time is asked but optional - left empty, the CRM sets the next try in office hours.
    const na = await evaluate("({ msg: document.getElementById('qqMsg')?.textContent || '', label: document.querySelector('#qqCallbackBox label')?.textContent || '' })");
    check('A: an unanswered call opens the Log call card with "Didn\'t pick up" chosen and the call-back time asked (optional: the CRM sets it)', /not answered/i.test(na.msg) && /call-back time/.test(na.msg) && /Next try/.test(na.label) && /CRM sets it/.test(na.label), JSON.stringify(na));
    await evaluate("closeQuickCall(); true");
    // The keypad path stays deliberate.
    const n2 = db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n;
    await evaluate("triggerClickToDial('ENQ-OTC-1', false, 'direct'); true");
    await new Promise((r) => setTimeout(r, 1500));
    check('A: opening the dialer for a customer without autoCall does not place a call', db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE lead_id = 'ENQ-OTC-1'").get().n === n2);
    await evaluate("typeof closeCrmDialerWidget === 'function' && closeCrmDialerWidget(); true");
    await serverA.stop(); serverA = null;

    // ---------------- B. no telephony provider
    db.prepare('UPDATE users SET telephony_enabled = 0 WHERE id = ?').run(SE);
    serverB = await tb.startTestServer({ env: { TELEPHONY_MODE: 'unconfigured', TELEPHONY_ENABLED: 'false' } });
    await openAs(serverB, SE);
    await evaluate("[...document.querySelectorAll('a.tel-link[onclick*=\"ENQ-OTC-1\"]')].find((a) => a.getClientRects().length).click(); true");
    await waitFor(() => evaluate("!!document.getElementById('qqOverlay') && !document.getElementById('qqOverlay').hidden && /Tap Buyer/.test(document.getElementById('qqTitle')?.textContent || '')"), 'Log call card without telephony', 20000);
    const b = await evaluate("({ msg: document.getElementById('qqMsg')?.textContent || '', dial: document.getElementById('qqDial')?.getAttribute('href') || '' })");
    check('B: with no provider the Log call card opens with the number, "Call from my phone" and what to do', /Dial 9000077771 from your phone/.test(b.msg) && b.dial === 'tel:+919000077771', JSON.stringify(b));
    check('no uncaught errors in the page', problems.length === 0, JSON.stringify(problems));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    try { if (ws) ws.close(); } catch (_) { /* closed */ }
    if (chrome) chrome.kill();
    if (serverA) await serverA.stop();
    if (serverB) await serverB.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
