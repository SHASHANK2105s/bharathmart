'use strict';

/**
 * Stored-XSS sweep (doc 7: security). Script payloads are planted where outsiders and staff can put text -
 * a public enquiry's name / company / city / product (website, IndiaMART, WhatsApp forms) and a user's name -
 * then every screen in the navigation is opened as the Super Admin and as a Branch Head (headless Chrome,
 * isolated database). Pass = no payload ever runs and no payload becomes an element anywhere on any screen.
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'xss-sweep-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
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
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Each payload records which field it came from, so a hit names the field and the screen.
const P = (tag) => `<img src="x" data-xss="${tag}" onerror="(window.__xss=window.__xss||[]).push('${tag}')">${tag}`;
const findHits = `JSON.stringify({ ran: window.__xss || [], elements: [...document.querySelectorAll('[data-xss]')].map((e) => ({ tag: e.getAttribute('data-xss'), at: (e.closest('[id]') || {}).id || e.parentElement.tagName })) })`;

async function sweepAs(uid, label) {
  await cdp('Network.clearBrowserCookies');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await pause(1500);
  const hits = []; const seen = new Set();
  const record = async (screen) => { const h = JSON.parse(await evaluate(findHits)); for (const e of h.elements) { const k = `${screen}|${e.tag}|${e.at}`; if (!seen.has(k)) { seen.add(k); hits.push(k); } } for (const t of h.ran) { const k = `${screen}|ran:${t}`; if (!seen.has(k)) { seen.add(k); hits.push(k); } } };
  await record('landing');
  const navs = JSON.parse(await evaluate(`JSON.stringify([...new Set([...document.querySelectorAll('.nav-item[data-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.view))])`));
  for (const v of navs) {
    await evaluate(`(() => { const b = [...document.querySelectorAll('.nav-item[data-view="${v}"]')].find((x) => x.offsetParent !== null); b && b.click(); return true; })()`);
    await pause(1800);
    await record(v);
  }
  // Panels with their own menu (State Head / Branch Head / Sales Manager: #shdNav) are walked item by item too.
  const panelItems = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('#shdNav .shd-nav-item, #shdNav .shd-nav-sub')].filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim()))`));
  for (const [i, name] of panelItems.entries()) {
    await evaluate(`(() => { const b = [...document.querySelectorAll('#shdNav .shd-nav-item, #shdNav .shd-nav-sub')].filter((x) => x.offsetParent !== null)[${i}]; b && b.click(); return true; })()`);
    await pause(1800);
    await record(`panel:${name}`);
  }
  const screens = navs.length + panelItems.length;
  check(`${label}: no payload runs or becomes an element on any of ${screens} screens`, screens > 0 && hits.length === 0, hits.slice(0, 25).join(' ; ') || (screens ? '' : 'no screen was checked'));
  return hits;
}

async function run() {
  const SE = users.rajesh; const SA = users.admin; const BH = users.bhKA;
  const now = Date.now();
  // Public-form enquiry with hostile name / company / city / product, owned by a Karnataka engineer.
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at,notes) VALUES ('ENQ-XSS-1',?,?,'9876500099','x@x.test','Karnataka',?,'Karnataka','Website',?,'assigned',?,?,?)`)
    .run(P('lead_name'), P('lead_company'), P('lead_city'), P('lead_product'), SE, now, P('lead_notes'));
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-XSS-2',?,?,'9876500098','y@x.test','Karnataka','Mysuru','Karnataka','IndiaMART','Pouch Packer','new',NULL,?)`)
    .run(P('lead2_name'), P('lead2_company'), now);
  // A staff account whose name is hostile (created by an administrator).
  db.prepare(`UPDATE users SET name = ? WHERE id = ?`).run(P('user_name'), users.seKA);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => { const m = JSON.parse(event.data); if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); } };
  await cdp('Page.enable'); await cdp('Runtime.enable');

  await sweepAs(SA, 'Super Admin');
  await sweepAs(BH, 'Branch Head');
  await sweepAs(SE, 'Sales Engineer');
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
