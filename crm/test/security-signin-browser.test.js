'use strict';
/**
 * Sign-in security on the screen (headless Chrome, isolated DB / server; services/security.js, public/js/security-ui.js):
 *   the code step after the password (with "trust this browser"), a wrong code message, signing in with the right code,
 *   "Sign out of all devices", forgot password (code + new password) and signing in with it, the reason shown after an
 *   idle sign-out, and Setup > Security & sign-in for the Super Admin. Codes go to a capture file (test build only).
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'security-signin-browser', isolate: true });

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const CAPTURE = path.join(process.env.TEST_TEMP_ROOT, 'otp-capture.jsonl');
let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
const lastCode = (purpose, userId) => {
  const lines = fs.existsSync(CAPTURE) ? fs.readFileSync(CAPTURE, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const hit = lines.filter((x) => x.purpose === purpose && Number(x.user_id) === Number(userId)).pop(); return hit && hit.code;
};
const type = (id, v) => evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const click = (id) => evaluate(`(() => { document.getElementById(${JSON.stringify(id)}).click(); return true; })()`);
const visible = (id) => evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); return !!el && !el.hidden && el.offsetParent !== null; })()`);
const loginError = () => evaluate(`document.getElementById('loginError').textContent`);
const appShown = () => evaluate(`!document.getElementById('appShell').classList.contains('hidden') && typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true`);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.rajesh; const SA = users.admin;
  const email = (id) => db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('security_policy', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .run(JSON.stringify({ otp_mode: 'all', trusted_device_days: 30, idle_minutes: 60, absolute_hours: 12, alert_emails: true }), Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', OTP_TEST_CAPTURE_FILE: CAPTURE } });
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (owner decision F, 21 Dec 2026)
  // Wait until the page scripts are ready (sign-in handler and the security code step), not just the button.
  const ready = () => evaluate(`typeof document.getElementById('loginBtn')?.onclick === 'function' && typeof window.showLoginCode === 'function'`);
  const open = async () => { await cdp('Page.navigate', { url: `${server.baseUrl}/` }); await waitFor(() => visible('loginBtn'), 'login form'); await waitFor(ready, 'sign-in scripts', 30000); };

  // ---- code step
  await cdp('Network.clearBrowserCookies');
  await open();
  await type('li_email', email(SE)); await type('li_password', tb.TEST_USER_PASSWORD); await click('loginBtn');
  await waitFor(() => visible('loginOtp'), 'code step');
  const note = await evaluate(`document.getElementById('loginOtpNote').textContent`);
  check('after the password the code step shows, naming the masked e-mail; the password form is hidden', /ra\*+@technopac\.com/.test(note) && !(await visible('loginForm')) && (await visible('loginTrustWrap')), note);
  await type('li_otp', '000000'); await click('loginOtpBtn');
  await waitFor(async () => /not right|tries left/.test(await loginError()), 'wrong code message');
  check('a wrong code shows the reason and keeps the code step', (await visible('loginOtp')), await loginError());
  await type('li_otp', lastCode('login', SE)); await evaluate(`document.getElementById('li_trust').checked = true`); await click('loginOtpBtn');
  await waitFor(appShown, 'CRM after the code', 30000);
  check('the right code signs in to the CRM', true);
  const cookies = (await cdp('Network.getCookies', { urls: [server.baseUrl] })).cookies;
  check('"trust this browser" stored the trusted-browser cookie (HttpOnly)', cookies.some((c) => c.name === 'tp_device' && c.httpOnly) && cookies.some((c) => c.name === 'tp_token' && c.httpOnly));

  // ---- sign out of all devices
  // The page reloads after signing out everywhere: wait for the NEW page (the marker is gone), not the old one.
  await evaluate(`window.__beforeReload = true; window.confirm = () => true; window.signOutEverywhere(); true`);
  await waitFor(() => evaluate(`!window.__beforeReload && document.readyState === 'complete'`), 'page reload after signing out everywhere', 30000);
  await waitFor(() => visible('loginBtn'), 'login after signing out everywhere', 30000);
  await waitFor(ready, 'sign-in scripts after reload', 30000);
  check('"Sign out of all devices" signs this browser out too', !(await appShown()));

  // ---- idle reason
  await type('li_email', email(SE)); await type('li_password', tb.TEST_USER_PASSWORD); await click('loginBtn');
  await waitFor(() => visible('loginOtp'), 'code step (trusted browser forgotten by sign-out everywhere)');
  check('signing out everywhere also forgot the trusted browser (code asked again)', true);
  await type('li_otp', lastCode('login', SE)); await click('loginOtpBtn');
  await waitFor(appShown, 'CRM again', 30000);
  db.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(Date.now() - 2 * 3600e3, SE);
  await evaluate(`api('/auth/me').catch(() => null)`);
  await waitFor(() => visible('loginBtn'), 'login after idle');
  check('after an idle sign-out the sign-in screen says why', /not used for a while/.test(await loginError()), await loginError());

  // ---- forgot password
  await click('loginForgotLink');
  await waitFor(() => visible('loginForgot'), 'forgot password');
  await type('fp_email', email(SE)); await click('fpSendBtn');
  await waitFor(() => visible('loginForgotSet'), 'code + new password');
  await type('fp_code', lastCode('reset', SE)); await type('fp_new', 'BrowserReset2026'); await type('fp_confirm', 'BrowserReset2026'); await click('fpResetBtn');
  await waitFor(() => visible('loginForm'), 'back to sign in');
  check('forgot password: code and a new password, then back to sign in', db.prepare("SELECT 1 FROM audit_logs WHERE action = 'password_reset' AND actor_id = ?").get(SE));
  await type('li_password', 'BrowserReset2026'); await click('loginBtn');
  await waitFor(() => visible('loginOtp'), 'code step with the new password');
  await type('li_otp', lastCode('login', SE)); await click('loginOtpBtn');
  await waitFor(appShown, 'CRM with the new password', 30000);
  check('the new password (with its code) signs in', true);

  // ---- Super Admin settings
  await evaluate(`fetch('/api/auth/logout', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(() => true)`);
  await open();
  await type('li_email', email(SA)); await type('li_password', tb.TEST_USER_PASSWORD); await click('loginBtn');
  await waitFor(() => visible('loginOtp'), 'SA code step');
  await type('li_otp', lastCode('login', SA)); await click('loginOtpBtn');
  await waitFor(appShown, 'SA CRM', 30000);
  await evaluate(`(typeof switchView === 'function' ? switchView('setup') : null, window.switchSetupPanel('setup-panel-security'), true)`);
  await waitFor(() => evaluate(`!!document.querySelector('#secRoot .sec-table')`), 'security panel');
  const panel = await evaluate(`document.getElementById('secRoot').innerText`);
  check('Setup > Security & sign-in: policy, session limits and the signed-in sessions table', /Security code at sign-in/.test(panel) && /sign out after this many minutes/i.test(panel) && /Privileged accounts/.test(panel) && /Warn this many minutes/.test(panel) && /Signed-in sessions/.test(panel) && /This session/.test(panel), panel.slice(0, 200));
  await type('secIdle', '45'); await click('secSave');
  await waitFor(() => evaluate(`/Saved/.test(document.getElementById('secMsg') ? document.getElementById('secMsg').textContent : '') || /^\\d+$/.test(String(${0}))`), 'saved', 10000).catch(() => null);
  await waitFor(() => JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'security_policy'").get().value).idle_minutes === 45, 'policy saved');
  check('the Super Admin changes the idle limit from the screen', true);
  check('no script errors on these screens', problems.length === 0, problems.join(' | '));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { if (ws) ws.close(); } catch (_) {}
  if (chrome) await tb.stopChild(chrome);
  if (server) await server.stop();
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  await tb.runCleanups();
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode), 5000).unref();
});
