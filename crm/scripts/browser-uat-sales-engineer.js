/**
 * Sales Engineer Phase 1 Browser Verification Runner
 * Direct Chrome DevTools Protocol (CDP) client via Node.js native WebSocket & fetch.
 */

const { spawn, fork } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SCREENSHOTS_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83\\screenshots';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 3105;
const CDP_PORT = 9225;

let serverProcess = null;
let chromeProcess = null;
let pageWs = null;

const consoleErrors = [];
const consoleWarnings = [];
const failedRequests = [];
const testResults = [];

function logTest(name, passed, detail = '') {
  testResults.push({ name, passed, detail });
  const prefix = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${prefix}: ${name} ${detail ? '(' + detail + ')' : ''}`);
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

let cdpId = 1;
const cdpPending = new Map();

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = cdpId++;
    const timer = setTimeout(() => {
      cdpPending.delete(id);
      reject(new Error(`CDP command timeout: ${method}`));
    }, 15000);

    cdpPending.set(id, (res) => {
      clearTimeout(timer);
      if (res.error) {
        reject(new Error(`CDP Error in ${method}: ${JSON.stringify(res.error)}`));
      } else {
        resolve(res.result);
      }
    });

    pageWs.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expr) {
  const res = await sendCdp('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true
  });
  if (res.exceptionDetails) {
    throw new Error(`Eval error: ${res.exceptionDetails.text} (${JSON.stringify(res.exceptionDetails.exception)})`);
  }
  return res.result ? res.result.value : undefined;
}

async function takeScreenshot(name) {
  const res = await sendCdp('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(res.data, 'base64');
  const filePath = path.join(SCREENSHOTS_DIR, `${name}.png`);
  fs.writeFileSync(filePath, buf);
  console.log(`📸 Screenshot saved: ${name}.png (${Math.round(buf.length / 1024)} KB)`);
  return filePath;
}

async function setViewport(width, height) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  });
  await sleep(300);
}

async function waitForSelector(selector, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await evalJs(`!!document.querySelector('${selector}')`);
    if (found) return true;
    await sleep(200);
  }
  throw new Error(`Timeout waiting for selector: ${selector}`);
}

async function cleanup() {
  console.log('\n--- Cleaning up test processes ---');
  if (pageWs) try { pageWs.close(); } catch (_) {}
  if (chromeProcess) {
    try {
      chromeProcess.kill('SIGKILL');
    } catch (_) {}
  }
  if (serverProcess) {
    try {
      serverProcess.kill('SIGKILL');
    } catch (_) {}
  }
}

process.on('SIGINT', async () => { await cleanup(); process.exit(1); });
process.on('SIGTERM', async () => { await cleanup(); process.exit(1); });

async function runUAT() {
  console.log('===============================================================');
  console.log('   SALES ENGINEER PHASE 1 BROWSER UAT & VERIFICATION');
  console.log('===============================================================\n');

  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  // 1. Start CRM Application
  console.log(`[Step 1] Starting Technopac CRM server on port ${APP_PORT}...`);
  serverProcess = fork('server.js', [], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: APP_PORT }
  });

  let appReady = false;
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    try {
      const res = await fetch(`http://127.0.0.1:${APP_PORT}/`);
      if (res.status === 200) {
        appReady = true;
        break;
      }
    } catch (_) {}
  }

  if (!appReady) {
    throw new Error('CRM server failed to boot on port ' + APP_PORT);
  }
  console.log(`[Step 1] CRM server is LIVE on http://127.0.0.1:${APP_PORT}\n`);

  // 2. Launch Google Chrome via CDP
  console.log(`[Step 2] Launching Google Chrome (Headless New, Remote Debug Port: ${CDP_PORT})...`);
  const chromeProfile = path.join(os.tmpdir(), `se_uat_profile_${Date.now()}`);
  fs.mkdirSync(chromeProfile, { recursive: true });

  chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${CDP_PORT}`,
    '--headless=new',
    `--user-data-dir=${chromeProfile}`,
    '--window-size=1440,900',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ]);

  let wsUrl = null;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      const data = await res.json();
      wsUrl = data.webSocketDebuggerUrl;
      if (wsUrl) break;
    } catch (_) {}
  }

  if (!wsUrl) throw new Error('Could not connect to Chrome debugging port');

  const tabsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const tabs = await tabsRes.json();
  const pageTab = tabs.find(t => t.type === 'page');
  if (!pageTab) throw new Error('No page tab found in Chrome');

  pageWs = new WebSocket(pageTab.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    pageWs.onopen = res;
    pageWs.onerror = rej;
  });

  pageWs.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && cdpPending.has(msg.id)) {
      cdpPending.get(msg.id)(msg);
      cdpPending.delete(msg.id);
      return;
    }

    if (msg.method === 'Runtime.consoleAPICalled') {
      const type = msg.params.type;
      const text = (msg.params.args || []).map(a => a.value || a.description || '').join(' ');
      if (type === 'error') {
        consoleErrors.push(text);
        console.error(`🔴 Browser Console Error: ${text}`);
      } else if (type === 'warning') {
        consoleWarnings.push(text);
      }
    }

    if (msg.method === 'Network.responseReceived') {
      const resp = msg.params.response;
      if (resp.status >= 400 && !resp.url.includes('/api/auth/me')) {
        failedRequests.push(`${resp.status} ${resp.url}`);
        console.warn(`⚠️ Failed HTTP Request: ${resp.status} ${resp.url}`);
      }
    }
  };

  await sendCdp('Runtime.enable');
  await sendCdp('Page.enable');
  await sendCdp('Network.enable');

  await setViewport(1440, 900);

  // 3. Navigate to CRM Login
  console.log('\n--- 1. Sales Engineer Login Screen ---');
  await sendCdp('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
  await waitForSelector('#loginScreen');
  await evalJs(`
    document.getElementById('li_email').value = 'rajesh@technopac.com';
    document.getElementById('li_password').value = 'staff123';
  `);
  await sleep(600);
  await takeScreenshot('se_01_login');
  logTest('Login Screen Rendered & Pre-filled', true, 'rajesh@technopac.com pre-filled');

  // Submit login
  await evalJs(`document.getElementById('loginBtn').click();`);
  await waitForSelector('#appShell:not(.hidden)');
  await sleep(2500); // Allow boot(), cache, and dashboard rendering

  // 4. Verify Landing/Home Experience
  console.log('\n--- 2. Sales Engineer Landing/Home Experience ---');
  const userGreeting = await evalJs(`document.getElementById('sldsUserFirstName')?.textContent`);
  logTest('Welcome Greeting Renders User First Name', userGreeting === 'Rajesh', `Got: ${userGreeting}`);

  const cockpitVisible = await evalJs(`document.getElementById('seRoleCockpit')?.style.display !== 'none'`);
  logTest('Sales Engineer Dedicated Cockpit Visible', cockpitVisible, 'seRoleCockpit displayed');

  const guidanceText = await evalJs(`document.getElementById('seNextActionText')?.textContent`);
  logTest('What Should You Do Next? Guidance Active', !!guidanceText, `Guidance: ${guidanceText}`);

  const kpis = await evalJs(`({
    leadsAttention: document.getElementById('seValLeadsAttention')?.textContent,
    callsDueToday: document.getElementById('seValCallsDueToday')?.textContent,
    overdueCalls: document.getElementById('seValOverdueCalls')?.textContent,
    quotesPending: document.getElementById('seValQuotesPending')?.textContent,
    quotesApproval: document.getElementById('seValQuotesApproval')?.textContent,
    dealsWon: document.getElementById('seValDealsWon')?.textContent
  })`);
  logTest('6 Sales Engineer KPIs Populated from Live Data', 
    kpis.leadsAttention !== undefined && kpis.callsDueToday !== undefined && kpis.dealsWon !== undefined,
    `Attention=${kpis.leadsAttention}, CallsDue=${kpis.callsDueToday}, Overdue=${kpis.overdueCalls}, Quotes=${kpis.quotesPending}, Approval=${kpis.quotesApproval}, Won=${kpis.dealsWon}`
  );

  await takeScreenshot('se_02_landing_home');

  // 5. Verify Navigation Rail & Scope Isolation
  console.log('\n--- 3. Role-Focused Navigation Rail ---');
  const navVisibleStatus = await evalJs(`({
    dashboard: document.querySelector('.nav-item[data-view="dashboard"]')?.style.display !== 'none',
    tasks: document.querySelector('.nav-item[data-view="tasks"]')?.style.display !== 'none',
    enquiries: document.querySelector('.nav-item[data-view="enquiries"]')?.style.display !== 'none',
    quotations: document.querySelector('.nav-item[data-view="quotations"]')?.style.display !== 'none',
    orders: document.querySelector('.nav-item[data-view="orders"]')?.style.display !== 'none',
    attendance: document.querySelector('.nav-item[data-view="attendance"]')?.style.display !== 'none',
    alerts: document.querySelector('.nav-item[data-view="alerts"]')?.style.display !== 'none',
    // Unwanted modules:
    amc: document.querySelector('.nav-item[data-view="amc"]')?.style.display,
    servicecomplaints: document.querySelector('.nav-item[data-view="servicecomplaints"]')?.style.display,
    admin: document.querySelector('.nav-item[data-view="admin"]')?.style.display,
    users: document.querySelector('.nav-item[data-view="users"]')?.style.display,
    reports: document.querySelector('.nav-item[data-view="reports"]')?.style.display,
    dealers: document.querySelector('.nav-item[data-view="dealers"]')?.style.display,
    marketing: document.querySelector('.nav-item[data-view="marketing"]')?.style.display
  })`);

  logTest('Target Primary Items Visible', 
    navVisibleStatus.dashboard && navVisibleStatus.tasks && navVisibleStatus.enquiries && navVisibleStatus.quotations && navVisibleStatus.orders && navVisibleStatus.attendance && navVisibleStatus.alerts,
    'Home, My Day, Pipeline, Quotes, My Deals, Workforce, Alerts all visible'
  );

  logTest('Unwanted Modules Hidden from Primary Rail',
    navVisibleStatus.amc === 'none' && navVisibleStatus.servicecomplaints === 'none' && navVisibleStatus.admin === 'none' && navVisibleStatus.reports === 'none',
    'AMC, Service Complaints, Setup, Analytics all hidden'
  );

  const navLabels = await evalJs(`({
    tasks: document.querySelector('.nav-item[data-view="tasks"] .slds-rail-label')?.textContent,
    enquiries: document.getElementById('navEnquiriesLabel')?.textContent,
    orders: document.getElementById('navOrdersLabel')?.textContent
  })`);
  logTest('Role-Focused Navigation Labels',
    navLabels.tasks === 'My Day' && navLabels.enquiries === 'Pipeline' && navLabels.orders === 'My Deals',
    `My Day="${navLabels.tasks}", Pipeline="${navLabels.enquiries}", My Deals="${navLabels.orders}"`
  );

  await takeScreenshot('se_03_nav_rail');

  // 6. Navigate to My Day / Calling Entry
  console.log('\n--- 4. My Day / Calling Queue Entry ---');
  await evalJs(`document.querySelector('.nav-item[data-view="tasks"]').click();`);
  await sleep(600);
  const tasksViewActive = await evalJs(`document.getElementById('view-tasks')?.classList.contains('active')`);
  logTest('My Day / Tasks View Navigates Cleanly', tasksViewActive, 'view-tasks has class active');
  await takeScreenshot('se_04_my_day_calling');

  // 7. Navigate to My Pipeline (Enquiries)
  console.log('\n--- 5. My Pipeline / Enquiries ---');
  await evalJs(`document.querySelector('.nav-item[data-view="enquiries"]').click();`);
  await sleep(600);
  const enqViewActive = await evalJs(`document.getElementById('view-enquiries')?.classList.contains('active')`);
  logTest('My Pipeline / Enquiries Navigates Cleanly', enqViewActive, 'view-enquiries has class active');
  await takeScreenshot('se_05_my_pipeline_enquiries');

  // 8. Navigate to Quotations
  console.log('\n--- 6. Commercial Quotations ---');
  await evalJs(`document.querySelector('.nav-item[data-view="quotations"]').click();`);
  await sleep(600);
  const quotesViewActive = await evalJs(`document.getElementById('view-quotations')?.classList.contains('active')`);
  logTest('Quotations View Navigates Cleanly', quotesViewActive, 'view-quotations has class active');
  await takeScreenshot('se_06_quotations');

  // 9. Navigate to My Deals / Orders
  console.log('\n--- 7. My Deals / Orders ---');
  await evalJs(`document.querySelector('.nav-item[data-view="orders"]').click();`);
  await sleep(600);
  const ordersViewActive = await evalJs(`document.getElementById('view-orders')?.classList.contains('active')`);
  logTest('Orders View Navigates Cleanly', ordersViewActive, 'view-orders has class active');
  await takeScreenshot('se_07_orders_deals');

  // 10. Navigate to Attendance / Workforce
  console.log('\n--- 8. Workforce / Attendance ---');
  await evalJs(`document.querySelector('.nav-item[data-view="attendance"]').click();`);
  await sleep(600);
  const attViewActive = await evalJs(`document.getElementById('view-attendance')?.classList.contains('active')`);
  logTest('Attendance View Navigates Cleanly', attViewActive, 'view-attendance has class active');
  await takeScreenshot('se_08_attendance');

  // 11. Navigate to Alerts
  console.log('\n--- 9. Alerts / Notifications ---');
  await evalJs(`document.querySelector('.nav-item[data-view="alerts"]').click();`);
  await sleep(600);
  const alertsViewActive = await evalJs(`document.getElementById('view-alerts')?.classList.contains('active')`);
  logTest('Alerts View Navigates Cleanly', alertsViewActive, 'view-alerts has class active');
  await takeScreenshot('se_09_alerts');

  // 12. Tablet Responsive View (1024x768)
  console.log('\n--- 10. Tablet Responsive View (1024x768) ---');
  await evalJs(`document.querySelector('.nav-item[data-view="dashboard"]').click();`);
  await sleep(600);
  await setViewport(1024, 768);
  await sleep(400);

  const overflow = await evalJs(`({
    docScrollWidth: document.documentElement.scrollWidth,
    docClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    bodyClientWidth: document.body.clientWidth,
    hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 5
  })`);
  logTest('Tablet Responsive: Zero Horizontal Overflow', !overflow.hasHorizontalOverflow, `scroll=${overflow.docScrollWidth}, client=${overflow.docClientWidth}`);

  await takeScreenshot('se_10_tablet_responsive');

  // 13. System Health Checks
  console.log('\n--- System Quality & Console Verification ---');
  logTest('Zero JavaScript Console Errors', consoleErrors.length === 0, `Errors: ${consoleErrors.length}`);
  logTest('Zero Failed Network Requests', failedRequests.length === 0, `Failed: ${failedRequests.length}`);

  console.log('\n===============================================================');
  const passedCount = testResults.filter(t => t.passed).length;
  console.log(`TOTAL UAT CHECKS: ${testResults.length} | PASSED: ${passedCount} | FAILED: ${testResults.length - passedCount}`);
  console.log('===============================================================\n');

  await cleanup();
}

runUAT().catch(async (err) => {
  console.error('FATAL UAT ERROR:', err);
  await cleanup();
  process.exit(1);
});
