/**
 * Technopac CRM - Sales Engineer Dashboard Final Verification & Browser Audit Suite
 *
 * Runs end-to-end audit:
 * 1. Isolated DB initialization and server startup
 * 2. Real data verification:
 *    - Empty state verification (zero mock companies, proper empty states, zero denominators => N/A)
 *    - Populated state verification (real DB records, accurate KPIs, mathematical formulas, no stale data)
 * 3. Browser rendering & responsive layouts via Chrome Headless CDP
 * 4. Navigation deep links (Customer Requirements & Discount Approvals)
 * 5. Role & Scope Isolation (Sales Engineer cannot access out-of-scope leads/quotes/orders)
 */

const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const tb = require('./_bootstrap');
tb.setup({ name: 'se-browser-and-data-audit', isolate: true });

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let CDP_PORT = null;
const SCREENSHOTS_DIR = path.join(process.env.TEST_ARTIFACT_DIR, 'screenshots');

if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

let chromeProcess = null;
let pageWs = null;
let cdpId = 1;
const cdpPending = new Map();
const consoleErrors = [];
const failedRequests = [];

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close((err) => err ? reject(err) : resolve(port));
    });
  });
}

function sendCdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = cdpId++;
    const timer = setTimeout(() => {
      cdpPending.delete(id);
      reject(new Error(`CDP timeout: ${method}`));
    }, 20000);

    cdpPending.set(id, (res) => {
      clearTimeout(timer);
      if (res.error) reject(new Error(`CDP error in ${method}: ${JSON.stringify(res.error)}`));
      else resolve(res.result);
    });

    if (pageWs && pageWs.readyState === 1) {
      pageWs.send(JSON.stringify({ id, method, params }));
    } else {
      clearTimeout(timer);
      cdpPending.delete(id);
      reject(new Error('CDP WebSocket is not connected'));
    }
  });
}

async function evalJs(expr) {
  const res = await sendCdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return res.result ? res.result.value : null;
}

async function setViewport(width, height) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width <= 768
  });
}

async function captureScreenshot(filename) {
  const filepath = path.join(SCREENSHOTS_DIR, filename);
  const res = await sendCdp('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(res.data, 'base64');
  fs.writeFileSync(filepath, buf);
  console.log(`  [Screenshot] Saved: ${filepath}`);
  const brainDir = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83\\screenshots\\sales_engineer';
  if (fs.existsSync(brainDir)) {
    try {
      fs.writeFileSync(path.join(brainDir, filename), buf);
      console.log(`  [Screenshot] Mirrored to brain: ${path.join(brainDir, filename)}`);
    } catch (_) {}
  }
}

async function run() {
  console.log('======================================================================');
  console.log('TECHNOPAC CRM - SALES ENGINEER DASHBOARD FINAL AUDIT & VERIFICATION');
  console.log('======================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  [PASS] ${message}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${message}`);
      failed++;
    }
  }

  // 1. Setup isolated database
  const { db, users } = tb.initIsolatedDb();
  const server = await tb.startTestServer();
  console.log(`[Test Server] Running on ${server.baseUrl} (pid ${server.child.pid})\n`);

  // 2. Launch Chrome Headless
  console.log('--- Phase 1: Launching Headless Chrome via CDP ---');
  CDP_PORT = await reservePort();
  const tempProfileDir = path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile');
  chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    '--remote-debugging-port=' + CDP_PORT,
    '--no-sandbox',
    '--disable-gpu',
    '--window-size=1440,900',
    '--user-data-dir=' + tempProfileDir
  ]);
  let chromeSpawnError = null;
  chromeProcess.on('error', (err) => { chromeSpawnError = err.message; });

  let versionRes = null;
  for (let i = 0; i < 60; i++) {
    try {
      versionRes = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${CDP_PORT}/json/list`, res => {
          let data = '';
          res.on('data', c => data += c);
          res.on('end', () => resolve(JSON.parse(data)));
        }).on('error', reject);
      });
      if (versionRes && versionRes.length > 0) break;
    } catch (_) {
      await sleep(500);
    }
  }

  assert(versionRes && versionRes.length > 0, 'Headless Chrome started and CDP endpoint available');
  if (!versionRes || versionRes.length === 0) throw new Error(`Chrome CDP did not open on isolated port ${CDP_PORT}${chromeSpawnError ? `: ${chromeSpawnError}` : ''}.`);
  const page = versionRes.find(t => t.type === 'page') || versionRes[0];
  pageWs = new WebSocket(page.webSocketDebuggerUrl);

  await new Promise((res, rej) => {
    pageWs.onopen = res;
    pageWs.onerror = rej;
    pageWs.onmessage = (event) => {
      const parsed = JSON.parse(event.data);
      if (parsed.id && cdpPending.has(parsed.id)) {
        cdpPending.get(parsed.id)(parsed);
        cdpPending.delete(parsed.id);
      } else if (parsed.method === 'Runtime.consoleAPICalled' && parsed.params.type === 'error') {
        consoleErrors.push((parsed.params.args || []).map((arg) => arg.value ?? arg.description ?? '').join(' '));
      } else if (parsed.method === 'Runtime.exceptionThrown') {
        const details = parsed.params.exceptionDetails || {};
        consoleErrors.push(JSON.stringify({
          text: details.text,
          exception: details.exception?.description,
          stack: details.stackTrace?.callFrames?.map((frame) => `${frame.url}:${frame.lineNumber + 1}:${frame.columnNumber + 1}`),
        }));
      } else if (parsed.method === 'Network.responseReceived' && parsed.params.response.status >= 400) {
        failedRequests.push({ status: parsed.params.response.status, url: parsed.params.response.url });
      }
    };
  });

  await sendCdp('Page.enable');
  await sendCdp('Runtime.enable');
  await sendCdp('Network.enable');
  await setViewport(1440, 900);

  // Authenticate through the real API against the isolated fixture, then let the actual app
  // bootstrap the browser session from its HttpOnly cookie. Screenshots and Chrome profile stay
  // under this suite's unique temporary test root.
  console.log('\n--- Phase 2: Sales Engineer Authentication & Panel Initialization ---');
  const loginResponse = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD }),
  });
  const loginData = await loginResponse.json().catch(() => ({}));
  const cookiePair = (loginResponse.headers.get('set-cookie') || '').split(';')[0];
  if (!loginResponse.ok || !cookiePair.startsWith('tp_token=')) {
    throw new Error(`Isolated Sales Engineer login API failed (${loginResponse.status}): ${JSON.stringify(loginData)}`);
  }
  const cookieSet = await sendCdp('Network.setCookie', {
    url: server.baseUrl,
    name: 'tp_token',
    value: cookiePair.slice('tp_token='.length),
    httpOnly: true,
    sameSite: 'Lax',
  });
  const browserCookies = await sendCdp('Network.getCookies', { urls: [server.baseUrl] });
  if (!cookieSet.success || !browserCookies.cookies?.some((cookie) => cookie.name === 'tp_token')) {
    throw new Error(`Could not seed the isolated browser session cookie (set=${cookieSet.success}, cookies=${(browserCookies.cookies || []).map((cookie) => cookie.name).join(',')}).`);
  }
  console.log(`Navigating to ${server.baseUrl}...`);
  await sendCdp('Page.navigate', { url: server.baseUrl });
  const appReadyDeadline = Date.now() + 15000;
  while (Date.now() < appReadyDeadline) {
    const ready = await evalJs(`!!document.getElementById('appShell') && !document.getElementById('appShell').classList.contains('hidden')`);
    if (ready) break;
    await sleep(250);
  }

  const currentUserData = await evalJs(`typeof currentUser !== 'undefined' && currentUser ? ({tier: currentUser.tier, name: currentUser.name}) : null`);
  assert(currentUserData && currentUserData.tier === 'sales_engineer', `Logged in user is sales_engineer (got: ${currentUserData?.tier})`);
  assert(currentUserData && currentUserData.name === 'Rajesh Kumar', `Logged in user name is Rajesh Kumar (got: ${currentUserData?.name})`);
  if (!currentUserData) {
    const authState = await evalJs(`(async()=>{const r=await fetch('/api/auth/me');const login=document.getElementById('loginScreen');const app=document.getElementById('appShell');return {status:r.status,body:await r.text(),login:login?getComputedStyle(login).display:'missing',app:app?app.className:'missing'}})()`);
    throw new Error(`CRM browser bootstrap did not restore the authenticated Sales Engineer session: ${JSON.stringify(authState)}; console=${JSON.stringify(consoleErrors)}; failed=${JSON.stringify(failedRequests)}.`);
  }

  // Switch to Sales Engineer panel if not active
  await evalJs(`if(typeof switchCrmPanel === 'function') switchCrmPanel('sales_engineer')`);
  await sleep(1000);

  const isSeWorkspace = await evalJs(`document.getElementById('appShell').classList.contains('se-workspace')`);
  assert(isSeWorkspace, 'Shell activated .se-workspace mode with dark rail and SE dashboard');

  // 4. Verify Empty State (Zero Demo Data Check)
  console.log('\n--- Phase 3: Zero Demo Data & Empty State Verification ---');
  const greetingName = await evalJs(`document.getElementById('seGreetingName').textContent`);
  const headerName = await evalJs(`document.getElementById('seHeaderUserName').textContent`);
  const headerRole = await evalJs(`document.getElementById('seHeaderUserRole').textContent`);
  const headerInits = await evalJs(`document.getElementById('sldsHeaderInitials').textContent`);
  const istBoundaries = await evalJs(`({
    beforeMonth: getCrmYearMonth(new Date('2026-10-31T18:29:59Z')),
    afterMonth: getCrmYearMonth(new Date('2026-10-31T18:30:00Z')),
    nextDayStart: getCrmBusinessDayBounds(new Date('2026-10-31T18:30:00Z')).start,
  })`);

  assert(greetingName === 'Rajesh', `Greeting uses user's first name dynamically (got: "${greetingName}")`);
  assert(headerName === 'Rajesh Kumar', `Header user name matches authenticated profile (got: "${headerName}")`);
  assert(headerRole.toLowerCase().includes('sales engineer'), `Header user role displays Sales Engineer (got: "${headerRole}")`);
  assert(headerInits === 'RK', `Header initials computed dynamically as RK (got: "${headerInits}")`);
  assert(istBoundaries.beforeMonth === '2026-10' && istBoundaries.afterMonth === '2026-11'
    && istBoundaries.nextDayStart === Date.parse('2026-10-31T18:30:00Z'),
  `Dashboard date helpers follow IST midnight/month boundary (${JSON.stringify(istBoundaries)})`);

  // KPI cards on empty DB
  const kpiAssigned = await evalJs(`document.getElementById('seKpiValAssignedLeads').textContent`);
  const kpiSubAssigned = await evalJs(`document.getElementById('seKpiSubAssignedLeads').textContent`);
  const kpiCalls = await evalJs(`document.getElementById('seKpiValCallsDue').textContent`);
  const kpiSubCalls = await evalJs(`document.getElementById('seKpiSubCallsDue').textContent`);
  const kpiQuotes = await evalJs(`document.getElementById('seKpiValQuotesAwaiting').textContent`);
  const kpiSubQuotes = await evalJs(`document.getElementById('seKpiSubQuotesAwaiting').textContent`);
  const kpiApproval = await evalJs(`document.getElementById('seKpiValAwaitingApproval').textContent`);
  const kpiSubApproval = await evalJs(`document.getElementById('seKpiSubAwaitingApproval').textContent`);
  const kpiDealsWon = await evalJs(`document.getElementById('seKpiValDealsWon').textContent`);
  const kpiSubDealsWon = await evalJs(`document.getElementById('seKpiSubDealsWon').textContent`);

  assert(kpiAssigned === '0', `Empty DB: Assigned leads KPI is 0 (got: ${kpiAssigned})`);
  assert(kpiSubAssigned.includes('0 SLA at risk'), `Empty DB: Subtext shows 0 SLA at risk (got: "${kpiSubAssigned}")`);
  assert(kpiCalls === '0', `Empty DB: Calls due KPI is 0 (got: ${kpiCalls})`);
  assert(kpiSubCalls.includes('Clear for today'), `Empty DB: Calls subtext shows "Clear for today" (got: "${kpiSubCalls}")`);
  assert(kpiQuotes === '0', `Empty DB: Quotes awaiting KPI is 0 (got: ${kpiQuotes})`);
  assert(kpiSubQuotes.includes('Worth ₹0'), `Empty DB: Quotes value is zero (got: "${kpiSubQuotes}")`);
  assert(kpiApproval === '0', `Empty DB: Awaiting approval KPI is 0 (got: ${kpiApproval})`);
  assert(kpiSubApproval.includes('No pending approvals'), `Empty DB: Approvals subtext shows "No pending approvals" (got: "${kpiSubApproval}")`);
  assert(kpiDealsWon === '0', `Empty DB: Deals won KPI is 0 (got: ${kpiDealsWon})`);
  assert(kpiSubDealsWon.includes('Target: N/A'), `Empty DB: Deals subtext shows "Target: N/A" when no target exists (got: "${kpiSubDealsWon}")`);

  // Priorities table on empty DB
  const prioritiesEmpty = await evalJs(`document.getElementById('sePrioritiesTableBody').innerHTML.includes('se-empty-cell')`);
  assert(prioritiesEmpty, 'Priorities table displays clean enterprise empty state (no fake companies)');

  // Monthly progress on empty DB (denominator zero => N/A)
  const progCallsRatio = await evalJs(`document.getElementById('seProgCallsRatio').textContent`);
  const progCallsPct = await evalJs(`document.getElementById('seProgCallsPct').textContent`);
  const progRevRatio = await evalJs(`document.getElementById('seProgRevenueRatio').textContent`);
  const progRevPct = await evalJs(`document.getElementById('seProgRevenuePct').textContent`);

  assert(progCallsRatio.includes('N/A'), `Monthly progress calls ratio shows N/A when target is 0 (got: "${progCallsRatio}")`);
  assert(progCallsPct === 'N/A', `Monthly progress calls percentage displays N/A (got: "${progCallsPct}")`);
  assert(progRevRatio.includes('N/A'), `Monthly progress revenue ratio shows N/A when target is 0 (got: "${progRevRatio}")`);
  assert(progRevPct === 'N/A', `Monthly progress revenue percentage displays N/A (got: "${progRevPct}")`);

  // Bottom 3 tables on empty DB
  const leadsEmpty = await evalJs(`document.getElementById('seBottomRecentLeadsBody').innerHTML.includes('No enquiries assigned yet')`);
  const quotesEmpty = await evalJs(`document.getElementById('seBottomRecentQuotesBody').innerHTML.includes('No quotations generated yet')`);
  const ordersEmpty = await evalJs(`document.getElementById('seBottomRecentOrdersBody').innerHTML.includes('No deals or orders recorded yet')`);

  assert(leadsEmpty, 'Recent Enquiries table shows informative empty state');
  assert(quotesEmpty, 'Recent Quotations table shows informative empty state');
  assert(ordersEmpty, 'Recent Orders table shows informative empty state');

  // Overdue Priority Alert Banner should be hidden when overdue count is 0
  const alertBannerDisplay = await evalJs(`document.getElementById('sePriorityAlertBanner').style.display`);
  assert(alertBannerDisplay === 'none', `Priority Alert Banner is hidden when overdueCount is 0 (got: "${alertBannerDisplay}")`);

  await captureScreenshot('se_dashboard_empty_state_1440.png');

  // 5. Seed Real Records into Isolated DB and Test Populated State
  console.log('\n--- Phase 4: Populated Real Data Verification ---');
  const now = Date.now();
  const currentMonthStr = await evalJs(`getCrmYearMonth(new Date())`);

  // Lead 1: Overdue callback (triggers Priority Alert Banner)
  db.prepare(`
    INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, callback_at, notes, created_at)
    VALUES ('ENQ-SE-001', 'Sunil Narang', '9820011223', 'Narang Agro Foods Pvt Ltd', 'Maharashtra', 'Maharashtra', 'Website', '4-Head Weigher', 'contacted', ?, ?, 'Discuss technical pricing', ?)
  `).run(users.rajesh, now - 26 * 3600000, now - 86400000);

  // Lead 2: SLA at risk (created 47.5 hours ago with 48h SLA)
  db.prepare(`
    INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, sla_hours, sla_deadline, created_at)
    VALUES ('ENQ-SE-002', 'Pooja Iyer', '9845012345', 'Iyer Spices & Condiments', 'Karnataka', 'Karnataka', 'Indiamart', 'Auto Pouch Packing Machine', 'assigned', ?, 48, ?, ?)
  `).run(users.rajesh, now + 1800000, now - 47 * 3600000);

  // Lead 3: Quoted lead with active quotation
  db.prepare(`
    INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, created_at)
    VALUES ('ENQ-SE-003', 'Kiran Patel', '9898055667', 'Gujarat Confectionery LLP', 'Gujarat', 'Gujarat', 'Referral', 'Flow Wrap Machine', 'quoted', ?, ?)
  `).run(users.rajesh, now - 2 * 86400000);

  // Proper closed-won lead/order fixture: a won order must correspond to the CRM won lead
  // lifecycle used by the monthly target API.
  db.prepare(`
    INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, created_at, disposition, disposition_updated_at)
    VALUES ('ENQ-SE-004', 'Anil Shah', '9876543210', 'Shah Foods Pvt Ltd', 'Gujarat', 'Gujarat', 'Referral', 'Carton Sealer', 'won', ?, ?, 'won', ?)
  `).run(users.rajesh, now - 60000, now - 60000);

  // Quotation 1: Active sent quote worth 5.5 Lakhs
  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, created_by, created_at)
    VALUES ('QT-SE-001', 'ENQ-SE-003', 'Flow Wrap Machine 120 PPM', '550000', 'sent', 'approved', ?, ?)
  `).run(users.rajesh, now - 86400000);

  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, created_by, created_at)
    VALUES ('QT-SE-003', 'ENQ-SE-004', 'Carton Sealer Line', '1200000', 'accepted', 'approved', ?, ?)
  `).run(users.rajesh, now - 30000);

  // Quotation 2: Pending discount approval worth 7.2 Lakhs
  db.prepare(`
    INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, approval_reason, created_by, created_at)
    VALUES ('QT-SE-002', 'ENQ-SE-001', '4-Head Linear Weigher Line', '720000', 'draft', 'pending', '7% discount requested for volume deal', ?, ?)
  `).run(users.rajesh, now - 3600000);

  // Order 1: Closed Won Order in current month worth 12.0 Lakhs
  db.prepare(`
    INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, payment_status, order_date)
    VALUES ('ORD-SE-001', 'ENQ-SE-004', 'QT-SE-003', 'Carton Sealer Line', '1200000', 'Confirmed', 'paid', ?)
  `).run(now);

  // Targets for Rajesh in current month
  db.prepare(`
    INSERT INTO user_targets (user_id, month, target_won_deals, target_calls, target_service_sla, created_by, created_at, updated_at)
    VALUES (?, ?, 2, 20, 5, ?, ?, ?)
    ON CONFLICT(user_id, month) DO UPDATE SET target_won_deals=2, target_calls=20, target_service_sla=5
  `).run(users.rajesh, currentMonthStr, users.super_admin, now, now);

  // Refresh client data in browser
  console.log('Refreshing client session with real records...');
  await evalJs(`refresh()`);
  await sleep(2000);

  const [targetYear, targetMonth] = currentMonthStr.split('-').map(Number);
  const nextMonthDate = new Date(Date.UTC(targetYear, targetMonth, 1));
  const nextMonthStr = `${nextMonthDate.getUTCFullYear()}-${String(nextMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const businessMonthStart = Date.parse(`${currentMonthStr}-01T00:00:00+05:30`);
  const businessNextMonthStart = Date.parse(`${nextMonthStr}-01T00:00:00+05:30`);
  const persistedEvidence = {
    openOwnedLeads: db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE owner_id = ? AND status NOT IN ('won','lost')`).get(users.rajesh).n,
    activeSentQuotes: db.prepare(`SELECT COUNT(*) AS n FROM quotations WHERE created_by = ? AND status IN ('sent','viewed','delivered') AND approval_status != 'pending'`).get(users.rajesh).n,
    pendingDiscountQuotes: db.prepare(`SELECT COUNT(*) AS n FROM quotations WHERE created_by = ? AND approval_status = 'pending'`).get(users.rajesh).n,
    wonLeadsThisMonth: db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE owner_id = ? AND status = 'won' AND disposition_updated_at >= ? AND disposition_updated_at < ?`).get(users.rajesh, businessMonthStart, businessNextMonthStart).n,
    currentMonthOrders: db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE stage = 'Confirmed' AND order_date >= ? AND order_date < ?`).get(businessMonthStart, businessNextMonthStart).n,
  };
  assert(persistedEvidence.openOwnedLeads === 3 && persistedEvidence.activeSentQuotes === 1
    && persistedEvidence.pendingDiscountQuotes === 1 && persistedEvidence.wonLeadsThisMonth === 1
    && persistedEvidence.currentMonthOrders === 1,
  `Isolated DB contains the documented dashboard fixture totals (${JSON.stringify(persistedEvidence)})`);

  const populatedDiagnostics = await evalJs(`({
    cache: {
      leads: (cache.leads || []).map(({id, company, status, owner_id, callback_at}) => ({id, company, status, owner_id, callback_at})),
      quotations: (cache.quotations || []).map(({id, lead_id, amount, status, approval_status, created_by, lead_name, company}) => ({id, lead_id, amount, status, approval_status, created_by, lead_name, company})),
      orders: (cache.orders || []).map(({id, lead_id, amount, stage, status, order_date, created_by, lead_name}) => ({id, lead_id, amount, stage, status, order_date, created_by, lead_name})),
    },
    work: window._myWork,
    targets: window._currentTargetProgress,
    tables: ['sePrioritiesTableBody','seBottomRecentLeadsBody','seBottomRecentQuotesBody','seBottomRecentOrdersBody'].map(id => ({id, exists: !!document.getElementById(id), html: document.getElementById(id)?.innerHTML, text: document.getElementById(id)?.innerText})),
    media: {width: innerWidth, clientWidth: document.documentElement.clientWidth, max900: matchMedia('(max-width: 900px)').matches},
    rail: (() => {const e=document.querySelector('.shell.se-workspace .slds-nav-rail'); return e ? {width:getComputedStyle(e).width, minWidth:getComputedStyle(e).minWidth, rect:e.getBoundingClientRect().toJSON()} : null})(),
  })`);
  console.log(`[Diagnostics] Populated client state: ${JSON.stringify(populatedDiagnostics)}`);
  assert(populatedDiagnostics.cache.leads.filter(lead => lead.owner_id === users.rajesh && !['won','lost'].includes(lead.status)).length === persistedEvidence.openOwnedLeads
    && populatedDiagnostics.cache.quotations.filter(quote => quote.created_by === users.rajesh && ['sent','viewed','delivered'].includes(quote.status) && quote.approval_status !== 'pending').length === persistedEvidence.activeSentQuotes
    && populatedDiagnostics.cache.quotations.filter(quote => quote.created_by === users.rajesh && quote.approval_status === 'pending').length === persistedEvidence.pendingDiscountQuotes
    && populatedDiagnostics.cache.orders.filter(order => order.lead_id === 'ENQ-SE-004').length === persistedEvidence.currentMonthOrders,
  'Browser cache records match the isolated database query totals and owner scope');

  // Verify dynamic populated state
  const popKpiAssigned = await evalJs(`document.getElementById('seKpiValAssignedLeads').textContent`);
  const popKpiSubAssigned = await evalJs(`document.getElementById('seKpiSubAssignedLeads').textContent`);
  const popKpiCalls = await evalJs(`document.getElementById('seKpiValCallsDue').textContent`);
  const popKpiOverdue = await evalJs(`document.getElementById('seValOverdueCalls').textContent`);
  const popKpiQuotes = await evalJs(`document.getElementById('seKpiValQuotesAwaiting').textContent`);
  const popKpiSubQuotes = await evalJs(`document.getElementById('seKpiSubQuotesAwaiting').textContent`);
  const popKpiApproval = await evalJs(`document.getElementById('seKpiValAwaitingApproval').textContent`);
  const popKpiSubApproval = await evalJs(`document.getElementById('seKpiSubAwaitingApproval').textContent`);
  const popKpiDealsWon = await evalJs(`document.getElementById('seKpiValDealsWon').textContent`);
  const popKpiSubDealsWon = await evalJs(`document.getElementById('seKpiSubDealsWon').textContent`);

  assert(parseInt(popKpiAssigned, 10) === persistedEvidence.openOwnedLeads, `Populated DB: Assigned/open leads KPI matches persisted open owned leads (got: ${popKpiAssigned})`);
  assert(popKpiSubAssigned.includes('1 SLA at risk'), `Populated DB: Subtext identifies 1 SLA at risk (got: "${popKpiSubAssigned}")`);
  assert(parseInt(popKpiCalls, 10) === 0, `Populated DB: Calls-due-today excludes yesterday's overdue callback (got: ${popKpiCalls})`);
  assert(parseInt(popKpiOverdue, 10) === 1, `Populated DB: Separate overdue counter includes yesterday's callback (got: ${popKpiOverdue})`);
  assert(parseInt(popKpiQuotes, 10) === 1, `Populated DB: Active sent quotes is 1 (got: ${popKpiQuotes})`);
  assert(popKpiSubQuotes.includes('5.5 L') || popKpiSubQuotes.includes('5,50,000'), `Populated DB: Quotes value reflects ₹ 5.5 Lakhs (got: "${popKpiSubQuotes}")`);
  assert(parseInt(popKpiApproval, 10) === 1, `Populated DB: Awaiting approval KPI is 1 (got: ${popKpiApproval})`);
  assert(popKpiSubApproval.includes('1 quotation discount'), `Populated DB: Subtext shows 1 quotation discount (got: "${popKpiSubApproval}")`);
  assert(popKpiDealsWon.includes('1 / 2'), `Populated DB: Deals won shows 1 / 2 against target of 2 (got: "${popKpiDealsWon}")`);
  assert(popKpiSubDealsWon.includes('50% of target'), `Populated DB: Deals won subtext calculates 50% of target (got: "${popKpiSubDealsWon}")`);

  // Verify Priority Alert Banner is active with 1 overdue follow-up
  const popAlertBannerDisplay = await evalJs(`document.getElementById('sePriorityAlertBanner').style.display`);
  const popAlertBannerText = await evalJs(`document.getElementById('seOverdueCountText').textContent`);
  assert(popAlertBannerDisplay === 'flex', `Priority Alert Banner is displayed (got: "${popAlertBannerDisplay}")`);
  // 13 Dec 2026 (D2): overdue = an earlier day OR a missed first contact, so Sunil (callback yesterday) and Pooja (never called, past her time) count.
  assert(popAlertBannerText.includes('2 overdue follow-ups'), `Priority Alert Banner headline shows "2 overdue follow-ups" (got: "${popAlertBannerText}")`);

  // Verify Priorities Table contains the real customer name
  const prioritiesHtml = await evalJs(`document.getElementById('sePrioritiesTableBody').innerHTML`);
  assert(prioritiesHtml.includes('Narang Agro Foods'), 'Priorities table displays real seeded customer Narang Agro Foods');

  // Verify Recent Activities tables
  const recentLeadsHtml = await evalJs(`document.getElementById('seBottomRecentLeadsBody').innerHTML`);
  const recentQuotesHtml = await evalJs(`document.getElementById('seBottomRecentQuotesBody').innerHTML`);
  const recentOrdersHtml = await evalJs(`document.getElementById('seBottomRecentOrdersBody').innerHTML`);

  assert(recentLeadsHtml.includes('Narang Agro Foods') || recentLeadsHtml.includes('Iyer Spices'), 'Recent Enquiries table lists real assigned leads');
  assert(recentQuotesHtml.includes('QT-SE-001') || recentQuotesHtml.includes('5.5 L'), 'Recent Quotations table lists real quotation QT-SE-001');
  assert(recentOrdersHtml.includes('ORD-SE-001') || recentOrdersHtml.includes('12 L'), 'Recent Orders table lists real won order ORD-SE-001');

  // 6. Navigation Actions & Drilldowns Verification
  console.log('\n--- Phase 5: Navigation Items, Aliases & Drilldown Verification ---');

  // Customer Requirements alias check
  const hasReqFunc = await evalJs(`typeof window.filterEnquiriesRequirements === 'function'`);
  assert(hasReqFunc, 'window.filterEnquiriesRequirements handler is defined');
  await evalJs(`window.filterEnquiriesRequirements()`);
  await sleep(1000);
  const activeViewAfterReq = await evalJs(`document.querySelector('.view.active')?.id`);
  assert(activeViewAfterReq === 'view-enquiries', `Customer Requirements opens Enquiries workspace (got: "${activeViewAfterReq}")`);

  // Discount Approvals alias check
  const hasDiscFunc = await evalJs(`typeof window.filterQuotationsPendingApproval === 'function'`);
  assert(hasDiscFunc, 'window.filterQuotationsPendingApproval handler is defined');
  await evalJs(`window.filterQuotationsPendingApproval()`);
  await sleep(1000);
  const activeViewAfterDisc = await evalJs(`document.querySelector('.view.active')?.id`);
  assert(activeViewAfterDisc === 'view-quotations', `Discount Approvals opens Quotations workspace (got: "${activeViewAfterDisc}")`);

  // Return to Overview
  await evalJs(`document.getElementById('seNavOverview').click()`);
  await sleep(1000);
  const activeViewAfterOverview = await evalJs(`document.querySelector('.view.active')?.id`);
  assert(activeViewAfterOverview === 'view-dashboard', `Overview nav item returns to Dashboard (got: "${activeViewAfterOverview}")`);

  // Capture Populated Desktop View (1440x900)
  await captureScreenshot('se_dashboard_populated_1440.png');

  // 7. Responsive Layout Verification (Tablet & Mobile)
  console.log('\n--- Phase 6: Responsive Breakpoints & Viewport Verification ---');

  // Tablet Viewport (1024x768)
  console.log('Testing Tablet Viewport (1024x768)...');
  await setViewport(1024, 768);
  await sleep(1000);
  await captureScreenshot('se_dashboard_tablet_1024.png');

  // Mobile Viewport (390x844 - iPhone 14)
  console.log('Testing Mobile Viewport (390x844)...');
  await setViewport(390, 844);
  await sleep(1000);
  const mobileLayout = await evalJs(`({innerWidth, clientWidth:document.documentElement.clientWidth, scrollWidth:document.documentElement.scrollWidth, max768:matchMedia('(max-width: 768px)').matches, rail:(()=>{const e=document.querySelector('.shell.se-workspace .slds-nav-rail');return {width:getComputedStyle(e).width,height:getComputedStyle(e).height,position:getComputedStyle(e).position,bottom:getComputedStyle(e).bottom,rect:e.getBoundingClientRect().toJSON()}})(), nav:(()=>{const e=document.getElementById('seNavList');return {display:getComputedStyle(e).display,direction:getComputedStyle(e).flexDirection,buttons:[...e.querySelectorAll('.slds-rail-btn')].map(b=>({id:b.id,display:getComputedStyle(b).display,rect:b.getBoundingClientRect().toJSON()}))}})()})`);
  console.log(`[Diagnostics] Mobile layout: ${JSON.stringify(mobileLayout)}`);
  const mobileActiveView = await evalJs(`(async()=>{const button=document.getElementById('seNavQuotations');button.click();await new Promise(r=>setTimeout(r,250));return document.querySelector('.view.active')?.id})()`);
  assert(parseInt(mobileLayout.rail.width, 10) === 390 && parseInt(mobileLayout.rail.height, 10) === 56 && mobileLayout.rail.position === 'fixed', `Mobile navigation converts to a fixed full-width bottom bar (got ${mobileLayout.rail.width}x${mobileLayout.rail.height}, ${mobileLayout.rail.position})`);
  assert(mobileLayout.nav.buttons.some(button => button.id === 'seNavQuotations' && button.rect.width > 0 && button.rect.height > 0), 'Mobile quotation navigation control remains visible and interactive');
  assert(mobileLayout.scrollWidth === mobileLayout.clientWidth, `Mobile page has no horizontal overflow (${mobileLayout.scrollWidth}/${mobileLayout.clientWidth})`);
  assert(mobileActiveView === 'view-quotations', `Mobile navigation opens quotations view (got: ${mobileActiveView})`);
  await captureScreenshot('se_dashboard_mobile_390.png');

  // Reset to Desktop
  await setViewport(1440, 900);
  await sleep(500);

  // 8. Security Scope Check
  console.log('\n--- Phase 7: Server-Side RBAC & Scope Enforcement ---');
  // Attempt to access another salesperson's lead directly
  const otherLeadId = 'ENQ-OTHER-999';
  db.prepare(`
    INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, created_at)
    VALUES (?, 'Secret Corp', '9999988888', 'Other Territory Ltd', 'Delhi', 'Delhi', 'Cold', 'Pouch', 'new', ?, ?)
  `).run(otherLeadId, users.priya, now);

  // Request lead via client api
  const otherLeadFetch = await evalJs(`
    (async () => {
      try {
        const res = await api('/leads/${otherLeadId}');
        return { ok: true, data: res };
      } catch (err) {
        return { ok: false, status: err.status || 403, error: err.message };
      }
    })()
  `);
  assert(!otherLeadFetch.ok && otherLeadFetch.status === 403, `Sales Engineer receives 403 for another salesperson's lead (got: ${JSON.stringify(otherLeadFetch)})`);

  // Exercise the real Sales Engineer field/service flows against this run's isolated records.
  await evalJs(`document.getElementById('seNavVisits').click()`);
  await sleep(300);
  assert(await evalJs(`document.querySelector('.view.active')?.id === 'view-attendance'`), 'Visits & Field Work navigation opens the attendance workspace');
  const checkIn = await evalJs(`(async()=>{
    try {
      const r = await api('/attendance/check-in', {method:'POST', body:{lat:19.0760, lng:72.8777, address:'Isolated browser audit'}});
      if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget();
      if (typeof renderAttendance === 'function') await renderAttendance();
      return {ok:true, data:r};
    } catch(e) {
      return {ok:false, status:e.status||0, error:e.message};
    }
  })()`);
  const attendanceRow = db.prepare('SELECT * FROM attendance WHERE user_id = ? ORDER BY check_in_at DESC LIMIT 1').get(users.rajesh);
  assert(checkIn.ok && attendanceRow && attendanceRow.status === 'checked_in'
    && attendanceRow.check_in_lat === 19.076 && attendanceRow.check_in_lng === 72.8777,
  `Sales Engineer field check-in persists its location snapshot (API=${JSON.stringify(checkIn)}, row=${attendanceRow?.status})`);
  const complaintPayload = {
    name: 'Browser Audit Customer', phone: '9899000101', company: 'Browser Audit Foods',
    product: 'Packing machine', state: 'Karnataka', priority: 'normal',
    complaint: 'Isolated service support enquiry', idempotency_key: 'SE-BROWSER-AUDIT-COMPLAINT-001',
  };
  const serviceComplaint = await evalJs(`(async()=>{try{const r=await api('/service-complaints',{method:'POST',body:${JSON.stringify(complaintPayload)}});return {ok:true,data:r}}catch(e){return {ok:false,status:e.status||0,error:e.message}}})()`);
  const serviceComplaintDuplicate = await evalJs(`(async()=>{try{const r=await api('/service-complaints',{method:'POST',body:${JSON.stringify(complaintPayload)}});return {ok:true,data:r}}catch(e){return {ok:false,status:e.status||0,error:e.message}}})()`);
  const persistedComplaint = serviceComplaint.ok
    ? db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(serviceComplaint.data.id)
    : null;
  const complaintCopies = db.prepare('SELECT COUNT(*) AS count FROM service_complaints WHERE idempotency_key = ?').get(complaintPayload.idempotency_key).count;
  assert(serviceComplaint.ok && persistedComplaint && persistedComplaint.logged_by === users.rajesh,
    `Sales Engineer creates and persists a service enquiry (response=${JSON.stringify(serviceComplaint)})`);
  assert(serviceComplaintDuplicate.ok && serviceComplaintDuplicate.data.id === serviceComplaint.data?.id && complaintCopies === 1,
    `Duplicate service-enquiry submission is idempotent (rows=${complaintCopies})`);

  db.prepare(`INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at)
    VALUES ('SP-SE-BROWSER-001','Audit spare seal kit','AUDIT-SEAL-01','kit',5,1,?)`).run(Date.now());
  const spareRequest = await evalJs(`(async()=>{try{const r=await api('/spares/requests',{method:'POST',body:{part_id:'SP-SE-BROWSER-001',qty:2,notes:'Isolated service enquiry'}});return {ok:true,data:r}}catch(e){return {ok:false,status:e.status||0,error:e.message}}})()`);
  const persistedSpareRequest = spareRequest.ok
    ? db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(spareRequest.data.id)
    : null;
  assert(spareRequest.ok && persistedSpareRequest && persistedSpareRequest.requested_by === users.rajesh
    && persistedSpareRequest.part_id === 'SP-SE-BROWSER-001' && persistedSpareRequest.qty === 2,
  `Sales Engineer creates and persists a spare-parts request (response=${JSON.stringify(spareRequest)})`);

  const checkOut = await evalJs(`(async()=>{
    try {
      const r = await api('/attendance/check-out', {method:'POST', body:{lat:19.0761, lng:72.8778, address:'Audit visit complete'}});
      if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget();
      if (typeof renderAttendance === 'function') await renderAttendance();
      return {ok:true, data:r};
    } catch(e) {
      return {ok:false, status:e.status||0, error:e.message};
    }
  })()`);
  const checkedOutRow = db.prepare('SELECT * FROM attendance WHERE user_id = ? ORDER BY check_in_at DESC LIMIT 1').get(users.rajesh);
  assert(checkOut.ok && checkedOutRow.status === 'checked_out' && checkedOutRow.check_out_at
    && checkedOutRow.check_out_lat === 19.0761 && checkedOutRow.check_out_lng === 72.8778,
  `Sales Engineer field check-out persists its completion/location (API=${JSON.stringify(checkOut)}, row=${checkedOutRow?.status})`);

  const unexpectedFailedRequests = failedRequests.filter((request) =>
    !(request.status === 403 && request.url.includes(`/api/leads/${otherLeadId}`)));
  assert(consoleErrors.length === 0, `Browser console has no errors (${consoleErrors.length})`);
  assert(unexpectedFailedRequests.length === 0, `Browser has no unexpected failed requests (${unexpectedFailedRequests.length})`);
  console.log(`[Diagnostics] Browser console errors: ${JSON.stringify(consoleErrors)}`);

  console.log('\n======================================================================');
  console.log(`FINAL AUDIT SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log('======================================================================\n');

  // Cleanup
  pageWs.close();
  if (chromeProcess) chromeProcess.kill();
  await server.stop();

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

run().catch(err => {
  console.error('Audit crashed with error:', err);
  if (chromeProcess) chromeProcess.kill();
  process.exit(1);
});
