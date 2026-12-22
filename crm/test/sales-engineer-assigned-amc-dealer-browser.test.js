const path = require('node:path');
const { spawn } = require('node:child_process');

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-assigned-amc-dealer-browser', isolate: true });
const { db, users } = tb.initIsolatedDb();

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const results = [];
const consoleErrors = [];
const failedRequests = [];
const pending = new Map();
let browser;
let socket;
let server;
let commandId = 0;
let baseUrl;

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` — ${detail}` : ''}`);
}

function cdp(method, params = {}) {
  const id = ++commandId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 15000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

async function waitFor(predicate, label, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function createFixtures() {
  const now = Date.now();
  const lead = (id, ownerId) => db.prepare(`
    INSERT INTO leads (id, name, phone, source, product, state, branch, status, owner_id, sla_hours, assigned_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, `Customer ${id}`, '9000000044', 'Website', 'Processing Machine', 'Karnataka', 'Karnataka', 'assigned', ownerId, 1, now, now);

  lead('SE-AMC-BROWSER-OWN', users.seKA);
  lead('SE-AMC-BROWSER-OTHER', users.seTN);
  db.prepare('INSERT INTO orders (id, lead_id, order_date) VALUES (?, ?, ?)').run('SE-AMC-BROWSER-ORDER-OWN', 'SE-AMC-BROWSER-OWN', now);
  db.prepare('INSERT INTO orders (id, lead_id, order_date) VALUES (?, ?, ?)').run('SE-AMC-BROWSER-ORDER-OTHER', 'SE-AMC-BROWSER-OTHER', now);
  const createAmc = db.prepare(`
    INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  createAmc.run('SE-AMC-BROWSER-OWN', 'SE-AMC-BROWSER-ORDER-OWN', 'SE-AMC-BROWSER-OWN', 'Processing Machine', now, now + 365 * 86400000);
  createAmc.run('SE-AMC-BROWSER-OTHER', 'SE-AMC-BROWSER-ORDER-OTHER', 'SE-AMC-BROWSER-OTHER', 'Processing Machine', now, now + 365 * 86400000);

  const createDealer = db.prepare(`
    INSERT INTO dealers (
      id, name, type, contact_person, phone, email, state, branch, status, assigned_products,
      assigned_sales_rep_id, commission_rate, credit_limit, created_by, created_at
    ) VALUES (?, ?, 'dealer', 'Browser Contact', '9000000055', 'dealer@example.invalid',
      'Karnataka', 'Bangalore Branch', 'active', 'Processing Machine', ?, 8, 300000, ?, ?)
  `);
  createDealer.run('SE-DEALER-BROWSER-OWN', 'Assigned Browser Dealer', users.seKA, users.admin, now);
  createDealer.run('SE-DEALER-BROWSER-OTHER', 'Other Browser Dealer', users.seTN, users.admin, now);
}

async function startChrome(cookie) {
  const port = await tb.findFreePort();
  browser = spawn(CHROME_PATH, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--window-size=390,844',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`,
  ], { stdio: 'ignore', windowsHide: true });

  let pages;
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    pages = await response.json();
    return pages.find((page) => page.type === 'page');
  }, 'Chrome CDP page');

  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push((message.params.args || []).map((arg) => arg.value || arg.description || '').join(' '));
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'uncaught exception');
    }
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
      failedRequests.push(`${message.params.response.status} ${message.params.response.url.replace(baseUrl, '')}`);
    }
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Network.setCookie', {
    url: baseUrl,
    name: 'tp_token',
    value: cookie,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

async function stopChrome() {
  if (!browser || browser.exitCode !== null || browser.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 5000);
    browser.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    browser.kill();
  });
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  createFixtures();
  server = await tb.startTestServer();
  baseUrl = server.baseUrl;

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'sales.karnataka@technopac.com',
      password: tb.TEST_USER_PASSWORD,
      portal: 'crm',
    }),
  });
  const cookie = (login.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  check('Sales Engineer login succeeds', login.status === 200 && Boolean(cookie), `HTTP ${login.status}`);
  if (!cookie) throw new Error('Login response did not contain an authenticated session cookie');

  await fetch(`${baseUrl}/api/attendance/check-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `tp_token=${cookie}` },
    body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }),
  });

  await startChrome(cookie);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.navigate', { url: `${baseUrl}/` });
  await waitFor(() => evaluate('!!document.getElementById("userBox")?.innerText.trim()'), 'CRM page load');
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'active Sales Engineer session');

  // Owner, 16 Nov 2026 ("only the necessary"): AMC and Dealers left the Sales Engineer menu. The screens and their
  // read-only server rules are unchanged (checked below by opening them directly).
  check('AMC and Dealers are not in the Sales Engineer menu (simplified menu), but their screens still exist', await evaluate(`['amc','dealers'].every((view) => {
    const button = document.querySelector('#seNavList .nav-item[data-view="' + view + '"]');
    return button && getComputedStyle(button).display === 'none';
  })`));

  await evaluate(`document.querySelector('#seNavList .nav-item[data-view="amc"]').click()`);
  await waitFor(() => evaluate(`document.querySelector('#view-amc')?.classList.contains('active')
    && document.querySelector('#amcBody')?.innerText.includes('SE-AMC-BROWSER-OWN')`), 'assigned AMC row');
  const amcView = await evaluate(`({
    own: document.getElementById('amcBody').innerText.includes('SE-AMC-BROWSER-OWN'),
    other: document.getElementById('amcBody').innerText.includes('SE-AMC-BROWSER-OTHER'),
    addHidden: getComputedStyle(document.getElementById('newAmcBtn')).display === 'none',
    selected: document.querySelectorAll('#amcBody .amc-row-check').length,
    exports: document.getElementById('amcBulkBar').innerText.trim(),
    renewActions: [...document.getElementById('amcBody').querySelectorAll('button')].some((button) => /renewal call|renew|cancel/i.test(button.innerText)),
    documents: [...document.getElementById('amcBody').querySelectorAll('button')].some((button) => /documents/i.test(button.innerText)),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  })`);
  check('AMC view is scoped and read-only', amcView.own && !amcView.other && amcView.addHidden
    && amcView.selected === 0 && !amcView.exports && !amcView.renewActions && amcView.documents,
  JSON.stringify(amcView));
  check('AMC view has no page-level horizontal overflow at 390px', !amcView.overflow);

  await evaluate(`document.querySelector('#seNavList .nav-item[data-view="dealers"]').click()`);
  await waitFor(() => evaluate(`document.querySelector('#view-dealers')?.classList.contains('active')
    && document.querySelector('#dealersBody')?.innerText.includes('SE-DEALER-BROWSER-OWN')`), 'assigned dealer row');
  const dealerView = await evaluate(`({
    own: document.getElementById('dealersBody').innerText.includes('SE-DEALER-BROWSER-OWN'),
    other: document.getElementById('dealersBody').innerText.includes('SE-DEALER-BROWSER-OTHER'),
    addHidden: getComputedStyle(document.getElementById('newDealerBtn')).display === 'none',
    selection: document.querySelectorAll('#dealersBody .dealers-row-check').length,
    exports: document.getElementById('dealersBulkBar').innerText.trim(),
    financial: /commission|credit limit|payment terms|revenue/i.test(document.getElementById('dealersBody').innerText),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  })`);
  check('Dealer view shows only assigned records with no financial or write controls',
    dealerView.own && !dealerView.other && dealerView.addHidden && dealerView.selection === 0
      && !dealerView.exports && !dealerView.financial,
    JSON.stringify(dealerView));
  check('Dealer view has no page-level horizontal overflow at 390px', !dealerView.overflow);

  check('No browser console errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));
  check('No failed browser requests', failedRequests.length === 0, JSON.stringify(failedRequests));
}

run().catch((error) => {
  check('Browser test harness completed', false, error.stack || error.message);
}).finally(async () => {
  try { socket?.close(); } catch (_) {}
  await stopChrome();
  if (server) await server.stop();
  await tb.runCleanups();
  const passed = results.filter(Boolean).length;
  const failed = results.length - passed;
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
});
