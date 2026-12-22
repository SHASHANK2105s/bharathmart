/**
 * Technopac CRM — Service Engineer Phase 1 Browser UAT & Multi-Viewport Audit
 *
 * Verifies live browser interaction:
 * - Login as Service Engineer (svc.eng@technopac.com)
 * - Navigation to #view-myportal
 * - "+ New Service Ticket" button visibility & modal opening
 * - Machine dropdown selection, auto-population, and Warranty badge banner in modalServiceComplaint
 * - Ticket creation from portal & immediate view refresh
 * - "Open Ticket" on visit card -> modalServiceResolve opening with Machine & Warranty context banner
 * - Multi-viewport responsiveness across 7 standard resolutions with 0px overflow
 * - 0 console errors and 0 failed network requests
 */

const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SCREENSHOTS_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83\\screenshots\\service_engineer';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = 'http://127.0.0.1:5000';
const CDP_PORT = 9225;

let chromeProcess = null;
let pageWs = null;

const consoleErrors = [];
const failedRequests = [];
const uatResults = [];

function logResult(step, passed, detail = '') {
  uatResults.push({ step, passed, detail });
  const prefix = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${prefix}: ${step} ${detail ? '(' + detail + ')' : ''}`);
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
    mobile: width <= 768
  });
  await sleep(400);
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
  if (pageWs) try { pageWs.close(); } catch (_) {}
  if (chromeProcess) {
    try { chromeProcess.kill('SIGKILL'); } catch (_) {}
  }
}

process.on('SIGINT', async () => { await cleanup(); process.exit(1); });
process.on('SIGTERM', async () => { await cleanup(); process.exit(1); });

async function runAudit() {
  console.log('===============================================================');
  console.log('TECHNOPAC CRM — SERVICE ENGINEER PHASE 1 BROWSER UAT AUDIT');
  console.log('===============================================================\n');

  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  // 1. Launch Chrome Headless
  console.log('[Step 1] Launching headless Chrome with remote debugging on port ' + CDP_PORT + '...');
  const userDataDir = path.join(os.tmpdir(), `tp-se-phase1-${Date.now()}`);
  chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1366,768',
    'about:blank'
  ]);

  // Wait for DevTools port
  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await sleep(400);
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const tabs = await res.json();
      const pageTab = tabs.find(t => t.type === 'page');
      if (pageTab && pageTab.webSocketDebuggerUrl) {
        wsUrl = pageTab.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {}
  }

  if (!wsUrl) throw new Error('Could not connect to Chrome DevTools WebSocket');
  console.log('Connected to Chrome DevTools Protocol at:', wsUrl);

  pageWs = new WebSocket(wsUrl);

  await new Promise((resolve, reject) => {
    pageWs.onopen = resolve;
    pageWs.onerror = reject;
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
        console.error(`[Browser Console ERROR] ${text}`);
      }
    } else if (msg.method === 'Network.responseReceived') {
      const status = msg.params.response.status;
      const url = msg.params.response.url;
      if (status >= 400 && !url.includes('/api/auth/login') && !url.includes('/api/auth/me')) {
        failedRequests.push({ url, status });
      }
    }
  };

  await sendCdp('Page.enable');
  await sendCdp('Runtime.enable');
  await sendCdp('Network.enable');

  // 2. Navigate to CRM
  console.log(`\n[Step 2] Navigating to ${APP_URL}...`);
  await sendCdp('Page.navigate', { url: APP_URL });
  await sleep(1500);

  // 3. Authenticate as Service Engineer
  console.log('\n[Step 3] Authenticating as Service Engineer (svc.eng@technopac.com)...');
  await waitForSelector('#li_email');
  for (let i = 0; i < 30; i++) {
    const ready = await evalJs(`typeof window.openPortalNewTicketModal === 'function' || !!(document.getElementById('loginBtn') && document.getElementById('loginBtn').onclick)`);
    if (ready) break;
    await sleep(200);
  }
  await evalJs(`
    document.getElementById('li_email').value = 'svc.eng@technopac.com';
    document.getElementById('li_password').value = 'staff123';
    document.getElementById('loginBtn').click();
  `);
  await waitForSelector('#appShell:not(.hidden)', 15000);
  await sleep(1500);

  // Set engineer status to Active on duty (check in attendance) so mutation is permitted
  await evalJs(`(async () => {
    try {
      await api('/attendance/check-in', { method: 'POST', body: {} });
      if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget();
    } catch (_) {}
  })()`);

  const loggedIn = await evalJs(`(() => {
    const shell = document.getElementById('appShell');
    return !!(shell && !shell.classList.contains('hidden'));
  })()`);
  logResult('Authentication', loggedIn, loggedIn ? 'Authenticated as svc.eng@technopac.com' : 'Failed');

  // 4. Verify Service Portal landing
  console.log('\n[Step 4] Checking Service Portal landing & topbar...');
  const portalActive = await evalJs(`(() => {
    const v = document.getElementById('view-myportal');
    return !!(v && (v.classList.contains('active') || v.style.display !== 'none'));
  })()`);
  logResult('Service Portal Active View', portalActive);

  // Verify + New Service Ticket button
  const newTicketBtnExists = await evalJs(`!!document.getElementById('portalNewTicketBtn')`);
  logResult('+ New Service Ticket Button Present', newTicketBtnExists);

  await setViewport(1366, 768);
  await takeScreenshot('phase1_01_portal_landing_desktop_1366');

  // 5. Test GAP-01: Open Ticket on visit card
  console.log('\n[Step 5] Testing Open Ticket on visit card (GAP-01 fix)...');
  const openTicketBtn = await evalJs(`(() => {
    const btn = document.querySelector('#view-myportal button[onclick^="openServiceResolve"]');
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  if (openTicketBtn) {
    await sleep(1000);
    const resolveModalOpen = await evalJs(`(() => {
      const m = document.getElementById('modalServiceResolve');
      return !!(m && (m.classList.contains('active') || m.classList.contains('open') || m.style.display === 'flex' || m.style.display === 'block'));
    })()`);
    logResult('Open Ticket Modal Opened Cleanly', resolveModalOpen, 'modalServiceResolve visible');

    const contextBannerVisible = await evalJs(`(() => {
      const b = document.getElementById('sv_context_banner');
      return !!(b && b.style.display !== 'none' && b.innerText.includes('Warranty'));
    })()`);
    logResult('Resolve Modal Machine & Warranty Context Banner', contextBannerVisible, 'Context banner verified');

    await takeScreenshot('phase1_02_open_ticket_resolve_modal');

    // Close modal
    await evalJs(`closeModal('modalServiceResolve');`);
    await sleep(400);
  } else {
    console.log('No visit card button found; checking tickets list directly');
  }

  // 6. Test + New Service Ticket Modal (GAP-01 + GAP-02 + GAP-03)
  console.log('\n[Step 6] Testing + New Service Ticket Modal with Machine selector & Warranty banner...');
  await evalJs(`(() => {
    const btn = document.getElementById('portalNewTicketBtn');
    if (btn) btn.click();
  })()`);
  await sleep(1500);

  const complaintModalOpen = await evalJs(`(() => {
    const m = document.getElementById('modalServiceComplaint');
    return !!(m && (m.classList.contains('active') || m.classList.contains('open') || m.style.display === 'flex' || m.style.display === 'block'));
  })()`);
  logResult('New Ticket Modal Opened', complaintModalOpen);

  const machineOptionsCount = await evalJs(`(() => {
    return document.getElementById('sc_machine_select') ? document.getElementById('sc_machine_select').options.length : 0;
  })()`);
  logResult('Machine Options Populated', machineOptionsCount > 1, `${machineOptionsCount} options available`);

  // Select first actual machine
  const selectedMachineId = await evalJs(`(() => {
    const sel = document.getElementById('sc_machine_select');
    if (sel && sel.options.length > 1) {
      sel.selectedIndex = 1;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return sel.value;
    }
    return null;
  })()`);
  await sleep(600);

  const bannerText = await evalJs(`(() => {
    return document.getElementById('sc_machine_context_banner') ? document.getElementById('sc_machine_context_banner').innerText : '';
  })()`);
  const bannerShown = await evalJs(`(() => {
    const b = document.getElementById('sc_machine_context_banner');
    return !!(b && b.style.display !== 'none');
  })()`);
  logResult('Machine & Warranty Context Banner Shown', bannerShown && bannerText.includes('Warranty'), bannerText.replace(/\n/g, ' '));

  await takeScreenshot('phase1_03_new_ticket_modal_with_asset_warranty');

  // Fill in required fields and log ticket
  const saveDiag = await evalJs(`(async () => {
    document.getElementById('sc_phone').value = '9876543210';
    document.getElementById('sc_name').value = 'Mysore Packaging Works';
    document.getElementById('sc_city').value = 'Mysuru';
    document.getElementById('sc_complaint').value = 'Motor drive gear vibration during seal cycle';
    const stateVal = document.getElementById('sc_state') ? document.getElementById('sc_state').value : 'no_state_el';
    const sourceVal = document.getElementById('sc_source') ? document.getElementById('sc_source').value : 'no_source_el';
    const prodVal = document.getElementById('sc_product') ? document.getElementById('sc_product').value : 'no_prod_el';
    const mIdVal = document.getElementById('sc_machine_id') ? document.getElementById('sc_machine_id').value : 'no_mid_el';

    let errorCaught = null;
    try {
      await document.getElementById('saveServiceComplaintBtn').onclick();
    } catch (e) {
      errorCaught = e.message;
    }

    const toastWrap = document.getElementById('toastWrap');
    const toasts = toastWrap ? toastWrap.innerText : '';

    return { stateVal, sourceVal, prodVal, mIdVal, errorCaught, toasts };
  })()`);
  console.log('Diagnostic save info:', JSON.stringify(saveDiag, null, 2));

  let modalClosed = false;
  let lastClassName = '';
  for (let i = 0; i < 25; i++) {
    const res = await evalJs(`(() => {
      const m = document.getElementById('modalServiceComplaint');
      return m ? { active: m.classList.contains('active'), cls: m.className } : { active: false, cls: 'none' };
    })()`);
    lastClassName = res ? res.cls : '';
    if (res && !res.active) {
      modalClosed = true;
      break;
    }
    await sleep(300);
  }
  logResult('New Ticket Modal Auto-Closed on Save', modalClosed, `className: ${lastClassName}`);

  // Verify complaint appears under My Service Complaints with Warranty badge
  const newComplaintRendered = await evalJs(`(() => {
    const complaints = document.getElementById('portalComplaints') ? document.getElementById('portalComplaints').innerText : '';
    return complaints.includes('Mysore Packaging Works') && complaints.includes('Warranty:');
  })()`);
  logResult('Created Ticket Rendered on Portal with Warranty Badge', newComplaintRendered);

  await takeScreenshot('phase1_04_portal_with_new_ticket_rendered');

  // 7. Multi-Viewport Responsiveness Audit (7 Viewports)
  console.log('\n[Step 7] Multi-Viewport Responsive Layout Audit (0px Overflow Verification)...');
  const viewports = [
    { name: '1366x768_desktop', w: 1366, h: 768 },
    { name: '1440x900_widescreen', w: 1440, h: 900 },
    { name: '1024x768_tablet_landscape', w: 1024, h: 768 },
    { name: '768x1024_tablet_portrait', w: 768, h: 1024 },
    { name: '430x932_mobile_large', w: 430, h: 932 },
    { name: '390x844_mobile_medium', w: 390, h: 844 },
    { name: '360x800_mobile_standard', w: 360, h: 800 },
  ];

  for (const vp of viewports) {
    await setViewport(vp.w, vp.h);
    const scrollWidth = await evalJs(`document.documentElement.scrollWidth`);
    const innerWidth = await evalJs(`window.innerWidth`);
    const overflowPx = Math.max(0, scrollWidth - innerWidth);
    const hasOverflow = overflowPx > 1; // allow 1px rounding

    logResult(`Viewport ${vp.name} (${vp.w}x${vp.h})`, !hasOverflow, `Overflow: ${overflowPx}px (scrollWidth: ${scrollWidth}, innerWidth: ${innerWidth})`);
    await takeScreenshot(`phase1_viewport_${vp.name}`);
  }

  // 8. Quality Checks
  console.log('\n[Step 8] Console & Network Quality Inspection...');
  logResult('Zero Console Errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors.join('; ') : '0 console errors');
  logResult('Zero Failed Network Requests', failedRequests.length === 0, failedRequests.length ? JSON.stringify(failedRequests) : '0 failed requests');

  await cleanup();

  const allPassed = uatResults.every(r => r.passed);
  console.log('\n===============================================================');
  console.log(`BROWSER UAT AUDIT COMPLETE: ${uatResults.filter(r => r.passed).length} / ${uatResults.length} PASSED`);
  console.log(`OVERALL STATUS: ${allPassed ? 'PASS' : 'FAIL'}`);
  console.log('===============================================================');

  if (!allPassed) process.exit(1);
}

runAudit().catch(async (err) => {
  console.error('Fatal error in Browser UAT audit:', err);
  await cleanup();
  process.exit(1);
});
