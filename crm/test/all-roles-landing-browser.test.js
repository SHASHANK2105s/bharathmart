'use strict';

/**
 * Every role's landing page (all 21 roles of the permission matrix) loads without a refused or failed request
 * and without console errors (headless Chrome, isolated database). Guards against a permission change that
 * leaves a screen asking for data the role may no longer see (doc 4: "no access by default", but no broken pages).
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'all-roles-landing-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db } = tb.initIsolatedDb();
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const { DEFAULT_PERMISSION_MATRIX } = require('../services/rbac-discount-engine');
  const tiers = Object.keys(DEFAULT_PERMISSION_MATRIX);
  const ids = {};
  // A dealer login always belongs to an active dealership (middleware/auth.js dealerAccessBlock).
  db.prepare("INSERT OR IGNORE INTO dealers (id, name, type, status, state, created_at) VALUES ('DLR-LAND-1', 'Landing Dealer', 'dealer', 'active', 'Karnataka', ?)").run(Date.now());
  for (const tier of tiers) {
    const scope = ['super_admin', 'crm_admin', 'accounts', 'hr_admin', 'sales_director', 'sales_head', 'management_viewer', 'production', 'purchase_stores'].includes(tier) ? 'all_india' : (tier === 'state_head' ? 'state_wise' : (tier === 'branch_head' ? 'branch_wise' : 'self_leads_only'));
    ids[tier] = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
      VALUES (?, ?, 'x', ?, ?, ?, 'Karnataka', 'Karnataka', 1, 0, ?)`).run(`Landing ${tier}`, `landing.${tier}@technopac.test`, tier === 'super_admin' ? 'admin' : 'staff', tier, scope, Date.now()).lastInsertRowid;
    if (['dealer', 'dealer_partner'].includes(tier)) db.prepare("UPDATE users SET dealer_id = 'DLR-LAND-1' WHERE id = ?").run(ids[tier]);
  }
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
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 120)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 120)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  for (const tier of tiers) {
    await cdp('Page.navigate', { url: 'about:blank' });
    await new Promise((r) => setTimeout(r, 200));
    await cdp('Network.clearBrowserCookies');
    await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(ids[tier]), httpOnly: true, sameSite: 'Lax' });
    problems = [];
    await cdp('Page.navigate', { url: `${server.baseUrl}/` });
    let loaded = false;
    try { loaded = await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'loaded', 25000); } catch (_) { loaded = false; }
    await new Promise((r) => setTimeout(r, 1200));
    const unique = [...new Set(problems)];
    check(`${tier}: landing page loads with no refused / failed requests or console errors`, loaded && unique.length === 0, `loaded=${loaded} ${JSON.stringify(unique)}`);
  }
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
