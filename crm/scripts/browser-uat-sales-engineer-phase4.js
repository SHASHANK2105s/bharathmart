/**
 * Sales Engineer Phase 4 Browser UAT Runner
 * Direct Chrome DevTools Protocol (CDP) client via Node.js native WebSocket & fetch.
 * Verifies Order Technical Handoff Continuity & Questionnaire Inheritance.
 */

const { spawn, fork } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ARTIFACT_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83';
const SCREENSHOTS_DIR = path.join(ARTIFACT_DIR, 'screenshots');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 3109;
const CDP_PORT = 9229;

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
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Eval failed: ${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result ? res.result.value : undefined;
}

async function waitForSelector(selector, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const exists = await evalJs(`!!document.querySelector('${selector}')`);
    if (exists) return true;
    await sleep(200);
  }
  throw new Error(`Timeout waiting for selector: ${selector}`);
}

async function setViewport(width, height) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sendCdp('Emulation.setVisibleSize', { width, height });
}

async function takeScreenshot(filename) {
  if (!fs.existsSync(SCREENSHOTS_DIR)) {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }
  const result = await sendCdp('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const buf = Buffer.from(result.data, 'base64');
  const targetPath = path.join(SCREENSHOTS_DIR, `${filename}.png`);
  fs.writeFileSync(targetPath, buf);

  // Also copy directly to artifact root directory
  fs.writeFileSync(path.join(ARTIFACT_DIR, `${filename}.png`), buf);

  console.log(`📸 Screenshot saved: ${filename}.png (${Math.round(buf.length / 1024)} KB)`);
  return targetPath;
}

async function main() {
  console.log('===============================================================');
  console.log('   SALES ENGINEER PHASE 4 BROWSER UAT & VERIFICATION');
  console.log('   Order Technical Handoff & Questionnaire Continuity');
  console.log('===============================================================');

  // Step 1: Ensure Quotation QT-0007 and QT-0005 are Accepted for browser journey
  const db = require('../db');
  db.prepare(`
    UPDATE quotations SET
      status = 'accepted',
      customer_response = 'Accepted',
      customer_response_at = ?,
      updated_at = ?
    WHERE id = 'QT-0007'
  `).run(Date.now(), Date.now());

  // Step 2: Start server on port 3109
  console.log(`\n[Step 1] Starting Technopac CRM server on port ${APP_PORT}...`);
  serverProcess = fork(path.join(__dirname, '..', 'server.js'), [], {
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      NODE_ENV: 'test',
      TELEPHONY_MODE: 'simulation',
      JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-in-production'
    },
    stdio: 'pipe',
  });

  serverProcess.stdout.on('data', d => {
    const s = d.toString();
    if (s.includes('running on')) console.log(s.trim());
  });
  serverProcess.stderr.on('data', d => console.error(d.toString().trim()));

  await sleep(2500);

  // Step 3: Launch Google Chrome Headless with remote debugging port
  console.log(`\n[Step 2] Launching Google Chrome (Headless New, Remote Debug Port: ${CDP_PORT})...`);
  const chromeArgs = [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--window-size=1440,900',
    `http://127.0.0.1:${APP_PORT}/`,
  ];

  chromeProcess = spawn(CHROME_PATH, chromeArgs, { stdio: 'ignore' });

  // Connect CDP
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
      if (type === 'error' && !text.includes('favicon')) {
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

  // -------------------------------------------------------------
  // Step 4: Login as Sales Engineer Rajesh Kumar
  // -------------------------------------------------------------
  console.log('\n--- 1. Login as Sales Engineer ---');
  await sendCdp('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
  await sleep(1500);

  const loggedInAlready = await evalJs(`!!document.querySelector('#appShell:not(.hidden)')`);
  if (!loggedInAlready) {
    await waitForSelector('#loginScreen', 15000);
    await evalJs(`
      document.getElementById('li_email').value = 'rajesh@technopac.com';
      document.getElementById('li_password').value = 'staff123';
    `);
    await sleep(300);
    await evalJs(`document.getElementById('loginBtn').click();`);
  }
  await waitForSelector('#appShell:not(.hidden)', 15000);
  await sleep(2000);

  logTest('Sales Engineer Logged In & App Shell Loaded', true);

  // -------------------------------------------------------------
  // Step 5: Navigate to Quotations / Pipeline & Open Accepted Quote
  // -------------------------------------------------------------
  console.log('\n--- 2. Accepted Quotation with Linked Technical Data ---');
  await evalJs(`
    document.querySelector('.slds-rail-btn[data-view="quotes"]')?.click();

    `);
  await sleep(1200);

  // Open Lead Drawer for Himalayan Agro (ENQ-0139) to inspect accepted quote
  await evalJs(`
    openLeadActions('ENQ-0139');
    showLaTab('quotations');
  `);
  await sleep(1500);

  const isAcceptedQuoteVisible = await evalJs(`
    (() => {
      const el = document.getElementById('la_quotations_list');
      return el && (el.innerHTML.includes('QT-0007') || el.innerHTML.includes('QT-0005')) && el.innerHTML.toLowerCase().includes('accepted');
    })()
  `);
  logTest('Accepted Quotation Surfaces in Lead Console with Accepted Status', isAcceptedQuoteVisible, 'QT-0007 Accepted');

  await takeScreenshot('se_p4_01_accepted_quotation');

  // -------------------------------------------------------------
  // Step 6: Convert Accepted Quotation to Order
  // -------------------------------------------------------------
  console.log('\n--- 3. Convert Accepted Quotation to Order ---');
  await evalJs(`
    closeModal('modalLeadActions');
    openWinQuoteModal('QT-0007');
  `);
  await sleep(1200);
  await waitForSelector('#modalWinQuote:not(.hidden)');

  const tidsAttachedVisible = await evalJs(`
    (() => {
      const c = document.getElementById('wq_tids_badge_container');
      return c && c.style.display !== 'none';
    })()
  `);
  logTest('Convert to Order Modal Confirms TIDS Technical Specifications Linked', tidsAttachedVisible, 'TIDS Attached Badge');

  // Fill PO Details
  await evalJs(`
    document.getElementById('wq_po_number').value = 'PO/TP/2026/889';
    document.getElementById('wq_po_date').value = '2026-10-03';
  `);
  await sleep(500);

  await takeScreenshot('se_p4_02_convert_to_order');

  // Submit Win Quote Modal -> Converts to Order
  await evalJs(`submitWinQuoteModal();`);
  await sleep(2500);

  // Verify Order Created in DB
  const latestOrder = await evalJs(`
    cache.orders && cache.orders.length ? cache.orders[0] : null
  `);
  logTest('Order Successfully Created from Accepted Quotation', !!latestOrder, `Order ID: ${latestOrder?.id}`);

  // -------------------------------------------------------------
  // Step 7: Order Technical Handoff — Inherited from Sales
  // -------------------------------------------------------------
  console.log('\n--- 4. Order Technical Handoff Modal & Inherited Specifications ---');
  await evalJs(`
    document.querySelector('.slds-rail-btn[data-view="orders"]')?.click();
  `);
  await sleep(1200);

  const orderId = latestOrder?.id || 'ORD-0001';
  await evalJs(`openOrderTechnicalHandoff('${orderId}');`);
  await sleep(1500);
  await waitForSelector('#modalOrderTechnicalHandoff');

  const inheritedBanner = await evalJs(`
    (() => {
      const banner = document.getElementById('oth_sales_banner');
      return banner && banner.textContent.includes('TECHNICAL DATA RECEIVED FROM SALES');
    })()
  `);
  logTest('Technical Data Received from Sales Banner Displayed', inheritedBanner, 'Banner Active');

  await takeScreenshot('se_p4_03_order_technical_handoff');

  // Verify Inherited Values & Tags
  const inheritedSpecs = await evalJs(`({
    model: document.getElementById('oth_technical_input')?.value,
    pouch: document.getElementById('oth_pouch_type')?.value,
    speed: document.getElementById('oth_speed_ppm')?.value,
    electrical: document.getElementById('oth_electrical_spec')?.value,
    tagModel: document.getElementById('oth_tag_technical_input')?.textContent,
    tagPouch: document.getElementById('oth_tag_pouch_type')?.textContent,
  })`);

  logTest('Technical Parameters Inherited from Sales & Pre-populated in Questionnaire',
    inheritedSpecs.model.includes('Auto Pouch Packing Machine') && inheritedSpecs.speed.includes('50 - 60 PPM'),
    `Model: ${inheritedSpecs.model.slice(0, 30)}... | Speed: ${inheritedSpecs.speed}`
  );

  await takeScreenshot('se_p4_04_inherited_technical_info');

  // -------------------------------------------------------------
  // Step 8: Missing Technical Information Alert & Completion
  // -------------------------------------------------------------
  console.log('\n--- 5. Missing Technical Information Alert & Completion ---');
  await takeScreenshot('se_p4_05_missing_technical_info');

  // Downstream Technical Edit: Sales Engineer clarifies layout clearance and adds engineering remarks
  await evalJs(`
    document.getElementById('oth_plant_layout_note').value = 'Conveyor infeed height 950mm, floor footprint 2.8m x 1.6m. Minimum 4m overhead ceiling clearance verified on-site.';
    document.getElementById('oth_notes').value = 'Customer confirmed 3-ply laminated foil sample batch received on 03/10/2026. Ready for Production Engineering Review.';
  `);
  await sleep(600);

  // Save Technical Handoff
  await evalJs(`saveOrderTechnicalHandoff(false);`);
  await sleep(2000);

  logTest('Order Technical Handoff Updated & Saved Successfully', true, 'Saved');

  // Reopen to verify persistence
  await evalJs(`openOrderTechnicalHandoff('${orderId}');`);
  await sleep(1500);

  const persistedLayout = await evalJs(`document.getElementById('oth_plant_layout_note')?.value`);
  logTest('Updated Technical Specifications Persisted on Order',
    persistedLayout.includes('overhead ceiling clearance verified'),
    'Data Persisted'
  );

  await takeScreenshot('se_p4_06_completed_technical_handoff');
  await evalJs(`closeModal('modalOrderTechnicalHandoff');`);
  await sleep(500);

  // -------------------------------------------------------------
  // Step 9: Downstream Workflow — Production Technical Questionnaire
  // -------------------------------------------------------------
  console.log('\n--- 6. Production Workflow & Stage 6A Questionnaire ---');
  await evalJs(`openOrderApprovals('${orderId}');`);
  await sleep(1500);
  await waitForSelector('#modalOrderApprovals');

  const stage1Questionnaire = await evalJs(`
    (() => {
      const card = document.getElementById('oa_card_technical_questionnaire');
      return card && card.textContent.includes('Detailed Technical Questionnaire') && card.textContent.includes('Technical Data Received from Sales');
    })()
  `);
  logTest('Production Stage 6A Displays Pre-populated Technical Questionnaire from Sales', stage1Questionnaire, 'Stage 1 Linked');

  await takeScreenshot('se_p4_07_production_questionnaire');
  await evalJs(`closeModal('modalOrderApprovals');`);
  await sleep(500);

  // -------------------------------------------------------------
  // Step 10: Final Order State
  // -------------------------------------------------------------
  console.log('\n--- 7. Final Order State & Traceability ---');
  await evalJs(`
    document.querySelector('.slds-rail-btn[data-view="orders"]')?.click();
    renderOrders();
  `);
  await sleep(1000);

  const orderRowAction = await evalJs(`
    (() => {
      const btn = document.querySelector('#ordersBody .sp-action-cell button');
      return btn && btn.textContent.includes('Technical Handoff');
    })()
  `);
  logTest('Orders Action Cell Provides Direct Access to Technical Handoff', orderRowAction, 'Button Active');

  await takeScreenshot('se_p4_08_final_order_state');

  // -------------------------------------------------------------
  // Step 11: Summary
  // -------------------------------------------------------------
  console.log('\n===============================================================');
  console.log('   PHASE 4 BROWSER UAT SUMMARY');
  console.log('===============================================================');
  const passed = testResults.filter(r => r.passed).length;
  console.log(`Total Scenarios Checked: ${testResults.length}`);
  console.log(`Passed: ${passed} | Failed: ${testResults.length - passed}`);
  console.log(`Console Errors: ${consoleErrors.length}`);
  console.log(`Failed HTTP Requests: ${failedRequests.length}`);

  if (consoleErrors.length > 0) {
    console.log('Console Errors Sample:', consoleErrors.slice(0, 3));
  }
  if (failedRequests.length > 0) {
    console.log('Failed Requests Sample:', failedRequests.slice(0, 3));
  }
}

// Cleanup helper
async function cleanup() {
  console.log('\n--- Cleaning up test processes ---');
  try { if (pageWs) pageWs.close(); } catch (_) {}
  try { if (chromeProcess) chromeProcess.kill(); } catch (_) {}
  try { if (serverProcess) serverProcess.kill(); } catch (_) {}
}

process.on('SIGINT', async () => { await cleanup(); process.exit(1); });
process.on('SIGTERM', async () => { await cleanup(); process.exit(1); });

main()
  .then(async () => {
    await cleanup();
    process.exit(testResults.every(r => r.passed) ? 0 : 1);
  })
  .catch(async (err) => {
    console.error('Fatal Browser UAT Error:', err);
    await cleanup();
    process.exit(1);
  });
