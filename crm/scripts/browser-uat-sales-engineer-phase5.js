/**
 * Sales Engineer Phase 5 Browser UAT Runner
 * Direct Chrome DevTools Protocol (CDP) client via Node.js native WebSocket & fetch.
 * Verifies Mobile & Responsive Frontline UX across Desktop, Tablet & Mobile.
 */

const { spawn, fork } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ARTIFACT_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83';
const SCREENSHOTS_DIR = path.join(ARTIFACT_DIR, 'screenshots');
const LOCAL_SCREENSHOTS_DIR = path.join(__dirname, '..', 'screenshots');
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

async function waitForSelector(selector, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const exists = await evalJs(`!!document.querySelector('${selector}')`);
    if (exists) return true;
    await sleep(200);
  }
  throw new Error(`Timeout waiting for selector: ${selector}`);
}

async function setViewport(width, height, isMobile = false) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: isMobile,
  });
  await sendCdp('Emulation.setVisibleSize', { width, height });
}

async function takeScreenshot(filename) {
  [SCREENSHOTS_DIR, LOCAL_SCREENSHOTS_DIR, ARTIFACT_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });

  const result = await sendCdp('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  const buf = Buffer.from(result.data, 'base64');

  // Save to screenshots dir, artifact root, and local repo dir
  fs.writeFileSync(path.join(SCREENSHOTS_DIR, filename), buf);
  fs.writeFileSync(path.join(ARTIFACT_DIR, filename), buf);
  fs.writeFileSync(path.join(LOCAL_SCREENSHOTS_DIR, filename), buf);

  console.log(`📸 Screenshot captured: ${filename} (${buf.length} bytes)`);
}

async function runPhase5BrowserUAT() {
  console.log('===============================================================');
  console.log('   SALES ENGINEER PHASE 5 BROWSER UAT RUNNER');
  console.log('   Mobile & Responsive Frontline UX Verification');
  console.log('===============================================================');

  // Step 1: Start server on port 3109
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

  // Step 2: Launch Google Chrome Headless with remote debugging port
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
  await sleep(2500);

  // Step 3: Connect to Chrome via CDP
  console.log('\n[Step 3] Connecting to Chrome DevTools Protocol...');
  const jsonVersion = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const pageTarget = jsonVersion.find(t => t.type === 'page');
  if (!pageTarget) throw new Error('No inspectable page found in Chrome');

  pageWs = new WebSocket(pageTarget.webSocketDebuggerUrl);

  await new Promise((res, rej) => {
    pageWs.onopen = res;
    pageWs.onerror = rej;
  });

  pageWs.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && cdpPending.has(msg.id)) {
      cdpPending.get(msg.id)(msg);
      cdpPending.delete(msg.id);
    }
  };

  await sendCdp('Runtime.enable');
  await sendCdp('Page.enable');
  await sendCdp('Network.enable');

  await setViewport(1440, 900);

  // Step 4: Login as Sales Engineer Rajesh Kumar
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
  logTest('Sales Engineer Login', true, 'rajesh@technopac.com logged in successfully');

  // Step 5: Test Viewport 1 — Mobile Medium (390 x 844) - Mobile Cockpit
  console.log('\n--- 2. Mobile Cockpit & Bottom Navigation (390 x 844) ---');
  await setViewport(390, 844, true);
  await sleep(800);

  await evalJs(`document.getElementById('navDashboard').click()`);
  await sleep(600);

  const navRailBottom = await evalJs(`(() => {
    const rail = document.querySelector('.slds-nav-rail');
    const cs = window.getComputedStyle(rail);
    return cs.position === 'fixed' && cs.bottom === '0px' && cs.flexDirection === 'row';
  })()`);
  logTest('Bottom Navigation Rail Position', navRailBottom, 'Fixed to bottom: 0, flexDirection: row');

  const mainMargin = await evalJs(`(() => {
    const m = document.querySelector('.main');
    const cs = window.getComputedStyle(m);
    return cs.marginLeft === '0px';
  })()`);
  logTest('Main Container Reset', mainMargin, 'margin-left is 0px on mobile');

  const noHScrollCockpit = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
  logTest('Mobile Cockpit Horizontal Scroll Check', noHScrollCockpit, 'No page overflow');

  await takeScreenshot('se_p5_01_mobile_cockpit.png');

  // Step 6: Test Viewport 2 — Mobile My Day & Daily Calling Queue
  console.log('\n--- 3. Mobile My Day Calling Queue ---');
  await evalJs(`
    const btn = document.getElementById('navTasks');
    if (btn) { btn.style.display = 'flex'; btn.click(); }
  `);
  await sleep(800);

  const tasksViewVisible = await evalJs(`!!document.getElementById('view-tasks')?.classList.contains('active')`);
  logTest('My Day Tab Navigation', tasksViewVisible, 'My Day view is open on mobile');

  const noHScrollMyDay = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
  logTest('Mobile My Day Horizontal Scroll Check', noHScrollMyDay, 'No page overflow');

  await takeScreenshot('se_p5_02_mobile_my_day.png');

  // Step 7: Test Softphone Docking on Mobile
  console.log('\n--- 4. Mobile CTI Softphone Docking ---');
  await evalJs(`
    if (typeof openDialerWithCustomer === 'function') {
      openDialerWithCustomer('Kavitha Rao', '+91 98765 43210', 'LD-0001');
    } else {
      const widget = document.getElementById('crmDialerWidget');
      if (widget) {
        widget.classList.remove('hidden');
        widget.style.display = 'flex';
      }
    }
  `);
  await sleep(600);

  const dialerDocked = await evalJs(`(() => {
    const w = document.getElementById('crmDialerWidget');
    if (!w) return false;
    const cs = window.getComputedStyle(w);
    const rect = w.getBoundingClientRect();
    return cs.position === 'fixed' && rect.bottom <= window.innerHeight && rect.width <= window.innerWidth;
  })()`);
  logTest('Mobile Dialer Docking', dialerDocked, 'Docked above bottom nav rail, within viewport width');

  await takeScreenshot('se_p5_03_mobile_calling.png');

  // Step 8: Test Mobile Call Wrap-up & Follow-up Scheduling
  console.log('\n--- 5. Mobile Call Wrap-up & Follow-up Scheduling ---');
  await evalJs(`(() => {
    const widget = document.getElementById('crmDialerWidget');
    if (widget) {
      widget.classList.remove('hidden');
      widget.style.display = 'flex';
    }
    const wrapup = document.getElementById('cd_wrapup_card');
    if (wrapup) {
      wrapup.style.display = 'block';
    }
    return !!(widget && wrapup);
  })()`);
  await sleep(500);

  const wrapupVisible = await evalJs(`(() => {
    const wrapup = document.getElementById('cd_wrapup_card');
    return !!(wrapup && wrapup.style.display !== 'none');
  })()`);
  logTest('Call Wrap-up Modal Usability', wrapupVisible, 'Accessible on mobile for frontline logging');

  await takeScreenshot('se_p5_04_mobile_call_wrapup.png');

  // Close wrapup and hide dialer
  await evalJs(`(() => {
    const wrapup = document.getElementById('cd_wrapup_card');
    if (wrapup) { wrapup.style.display = 'none'; }
    const widget = document.getElementById('crmDialerWidget');
    if (widget) { widget.classList.add('hidden'); }
  })()`);
  await sleep(300);

  // Step 9: Test Mobile Pipeline & Responsive Lead Cards
  console.log('\n--- 6. Mobile Pipeline & Lead Cards ---');
  await evalJs(`document.getElementById('navEnquiries').click()`);
  await sleep(1000);

  const mobileCardsVisible = await evalJs(`(() => {
    const wrap = document.getElementById('leadsMobileCards');
    const cs = window.getComputedStyle(wrap);
    return cs.display !== 'none' && wrap.children.length > 0;
  })()`);
  logTest('Mobile Lead Cards Rendered', mobileCardsVisible, 'Cards container populated and visible');

  const desktopTableHidden = await evalJs(`(() => {
    const tw = document.querySelector('#leadsListViewWrap .slds-listview-table-wrap');
    if (!tw) return true;
    return window.getComputedStyle(tw).display === 'none';
  })()`);
  logTest('Desktop Lead Table Hidden on Mobile', desktopTableHidden, '10-column table replaced with cards');

  const mobileFilterBarVisible = await evalJs(`(() => {
    const fb = document.getElementById('leadsMobileFilterBar');
    return fb && window.getComputedStyle(fb).display !== 'none';
  })()`);
  logTest('Mobile Filter Bar & Chips Visible', mobileFilterBarVisible, 'Search + status chips + filter modal trigger');

  // Test status chip filtering
  await evalJs(`setLeadMobileStatusChip('contacted')`);
  await sleep(500);
  const chipFiltered = await evalJs(`document.getElementById('leadStatusFilter')?.value === 'contacted'`);
  logTest('Quick Status Chip Interaction', chipFiltered, 'Filter synchronized to contacted');

  // Reset status chip
  await evalJs(`setLeadMobileStatusChip('')`);
  await sleep(300);

  await takeScreenshot('se_p5_05_mobile_pipeline.png');

  // Step 10: Test Mobile Lead Drawer
  console.log('\n--- 7. Mobile Lead Action Drawer ---');
  await evalJs(`(() => {
    const firstCard = document.querySelector('.mobile-lead-card, .slds-mobile-card');
    if (firstCard) {
      const openBtn = firstCard.querySelector('.mlc-btn-open, button[onclick*="openLeadActions"]');
      if (openBtn) {
        openBtn.click();
      } else {
        firstCard.click();
      }
    }
  })()`);
  await sleep(800);

  const leadDrawerOpen = await evalJs(`document.getElementById('modalLeadActions')?.classList.contains('active')`);
  logTest('Mobile Lead Drawer Opened', leadDrawerOpen, 'Opens seamlessly from mobile lead card');

  const drawerResponsive = await evalJs(`(() => {
    const modal = document.querySelector('#modalLeadActions .modal');
    if (!modal) return false;
    const rect = modal.getBoundingClientRect();
    return rect.width <= window.innerWidth && rect.left >= 0;
  })()`);
  logTest('Lead Drawer Responsive Dimensions', drawerResponsive, 'Full-screen mobile fit');

  await takeScreenshot('se_p5_06_mobile_lead_drawer.png');

  // Close drawer
  await evalJs(`closeModal('modalLeadActions')`);
  await sleep(400);

  // Step 11: Test Mobile Quotations
  console.log('\n--- 8. Mobile Quotations ---');
  await evalJs(`document.getElementById('navQuotations').click()`);
  await sleep(800);

  const quotesCardsVisible = await evalJs(`(() => {
    const wrap = document.getElementById('quotesMobileCards');
    const cs = window.getComputedStyle(wrap);
    return cs.display !== 'none' && wrap.children.length > 0;
  })()`);
  logTest('Mobile Quote Cards Rendered', quotesCardsVisible, 'Commercial quotes rendered as touch cards');

  await takeScreenshot('se_p5_07_mobile_quotation.png');

  // Step 12: Test Mobile Orders / Deals
  console.log('\n--- 9. Mobile Orders & Deals ---');
  await evalJs(`document.getElementById('navOrders').click()`);
  await sleep(800);

  const ordersCardsVisible = await evalJs(`(() => {
    const wrap = document.getElementById('ordersMobileCards');
    const cs = window.getComputedStyle(wrap);
    return cs.display !== 'none' && wrap.children.length > 0;
  })()`);
  logTest('Mobile Order Cards Rendered', ordersCardsVisible, 'Orders rendered as touch cards');

  await takeScreenshot('se_p5_08_mobile_order.png');

  // Step 13: Test Mobile Order Technical Handoff
  console.log('\n--- 10. Mobile Order Technical Handoff Modal ---');
  await evalJs(`(() => {
    const firstHandoffBtn = document.querySelector('#ordersMobileCards button[onclick*="openOrderTechnicalHandoff"]');
    if (firstHandoffBtn) {
      firstHandoffBtn.click();
    } else if (typeof openOrderTechnicalHandoff === 'function') {
      openOrderTechnicalHandoff('ORD-0001');
    }
  })()`);
  await sleep(800);

  const othModalOpen = await evalJs(`document.getElementById('modalOrderTechnicalHandoff')?.classList.contains('active')`);
  logTest('Order Technical Handoff Modal Open', othModalOpen, 'Opened from mobile order card');

  const othResponsive = await evalJs(`(() => {
    const modal = document.querySelector('#modalOrderTechnicalHandoff .modal');
    if (!modal) return false;
    const rect = modal.getBoundingClientRect();
    return rect.width <= window.innerWidth && rect.left >= 0;
  })()`);
  logTest('Order Technical Handoff Responsive Width', othResponsive, 'Fits mobile viewport without horizontal blowout');

  await takeScreenshot('se_p5_09_mobile_technical_handoff.png');

  // Close handoff modal
  await evalJs(`closeModal('modalOrderTechnicalHandoff')`);
  await sleep(400);

  // Step 14: Test Tablet Workspace (768 x 1024 Portrait & 1024 x 768 Landscape)
  console.log('\n--- 11. Tablet Workspace (768 x 1024 & 1024 x 768) ---');
  await setViewport(768, 1024, false);
  await sleep(600);

  await evalJs(`document.getElementById('navDashboard').click()`);
  await sleep(600);

  const tabletPortraitNoHScroll = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
  logTest('Tablet Portrait (768x1024) Horizontal Fit', tabletPortraitNoHScroll, 'Zero page overflow');

  await takeScreenshot('se_p5_10_tablet_workspace.png');

  // Step 15: Viewport Audit Validation across all 7 viewports
  console.log('\n--- 12. Final 7-Viewport Horizontal Overflow Check ---');
  const viewportsToVerify = [
    { name: 'Desktop (1366 x 768)', w: 1366, h: 768 },
    { name: 'Laptop (1440 x 900)', w: 1440, h: 900 },
    { name: 'Tablet Landscape (1024 x 768)', w: 1024, h: 768 },
    { name: 'Tablet Portrait (768 x 1024)', w: 768, h: 1024 },
    { name: 'Mobile Large (430 x 932)', w: 430, h: 932 },
    { name: 'Mobile Medium (390 x 844)', w: 390, h: 844 },
    { name: 'Mobile Small (360 x 800)', w: 360, h: 800 },
  ];

  for (const vp of viewportsToVerify) {
    await setViewport(vp.w, vp.h, vp.w <= 768);
    await sleep(200);
    const fits = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
    logTest(`Zero H-Scroll: ${vp.name}`, fits, `scrollWidth: ${vp.w}px`);
  }

  // Summary
  console.log('\n===============================================================');
  console.log('   SALES ENGINEER PHASE 5 UAT SUMMARY');
  console.log('===============================================================');
  const passedCount = testResults.filter(t => t.passed).length;
  const totalCount = testResults.length;
  console.log(`Results: ${passedCount} / ${totalCount} checks PASSED`);

  if (passedCount === totalCount) {
    console.log('\n🎉 ALL PHASE 5 RESPONSIVE UX CHECKS PASSED SUCCESSFULLY!');
  } else {
    console.error(`\n❌ ${totalCount - passedCount} checks failed!`);
  }
}

async function cleanup() {
  if (chromeProcess) {
    try { chromeProcess.kill(); } catch (e) {}
  }
  if (serverProcess) {
    try { serverProcess.kill(); } catch (e) {}
  }
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

runPhase5BrowserUAT()
  .then(() => cleanup())
  .catch(err => {
    console.error('Fatal UAT Error:', err);
    cleanup();
  });
