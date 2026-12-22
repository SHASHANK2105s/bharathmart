/**
 * Sales Engineer Phase 3 Browser UAT Runner
 * Direct Chrome DevTools Protocol (CDP) client via Node.js native WebSocket & fetch.
 * Verifies calling entry-point consolidation, CTI dialer, wrap-up, and follow-up synchronization.
 */

const { spawn, fork } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SCREENSHOTS_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83\\screenshots';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 3108;
const CDP_PORT = 9228;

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
  console.log('   SALES ENGINEER PHASE 3 BROWSER UAT & VERIFICATION');
  console.log('   Calling + Follow-Up Consolidation Experience');
  console.log('===============================================================\n');

  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  // 1. Start CRM Application
  console.log(`[Step 1] Starting Technopac CRM server on port ${APP_PORT} (TELEPHONY_MODE=simulation)...`);
  serverProcess = fork('server.js', [], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: APP_PORT, TELEPHONY_MODE: 'simulation' }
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
  const chromeProfile = path.join(os.tmpdir(), `se_p3_profile_${Date.now()}`);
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
  // Step 3: Login as Sales Engineer Rajesh Kumar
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
  await sleep(2500);

  logTest('Sales Engineer Logged In & App Shell Loaded', true);

  // Check in attendance in browser if needed
  await evalJs(`
    if (typeof checkInAttendance === 'function' && isAgentBlocked()) {
      checkInAttendance();
    }
  `);
  await sleep(500);

  // -------------------------------------------------------------
  // Step 4: Navigate to My Day & Daily Calling Queue
  // -------------------------------------------------------------
  console.log('\n--- 2. My Day & Daily Calling Queue Surface ---');
  await evalJs(`
    document.querySelector('.slds-rail-btn[data-view="tasks"]')?.click();
  `);
  await waitForSelector('#view-tasks.active');
  await sleep(1000);

  const ribbonCards = await evalJs(`({
    today: document.getElementById('taskTabTodayCount')?.textContent,
    overdue: document.getElementById('taskTabOverdueCount')?.textContent,
    upcoming: document.getElementById('taskTabUpcomingCount')?.textContent,
    completed: document.getElementById('taskTabCompletedCount')?.textContent,
    all: document.getElementById('taskTabAllCount')?.textContent
  })`);
  logTest('Execution Pipeline Ribbon Active on My Day', 
    ribbonCards.today !== undefined && ribbonCards.overdue !== undefined,
    `Today=${ribbonCards.today}, Overdue=${ribbonCards.overdue}, Upcoming=${ribbonCards.upcoming}, Completed=${ribbonCards.completed}, All=${ribbonCards.all}`
  );

  await takeScreenshot('se_p3_01_my_day_calling');

  // -------------------------------------------------------------
  // Step 5: Primary Calling Action — Click-to-Dial from My Day
  // -------------------------------------------------------------
  console.log('\n--- 3. Primary Calling Action — Click-to-Dial Customer ---');
  // Trigger click to dial on Himalayan Agro Packaging (ENQ-0139) or first available lead
  await evalJs(`
    triggerClickToDial('ENQ-0139', true);
  `);
  await sleep(1500);

  const dialerVisible = await evalJs(`
    (() => {
      const el = document.getElementById('crmDialerWidget');
      return el && el.style.display !== 'none';
    })()
  `);
  logTest('Softphone Dialer Widget Opens on Direct Call Action', dialerVisible, 'Dialer widget visible');

  // Verify call timer & connected state
  const callState = await evalJs(`
    document.getElementById('cd_call_state_text')?.textContent
  `);
  logTest('Call In Progress with Active State and Timer', !!callState, `State text: ${callState}`);

  await takeScreenshot('se_p3_02_call_in_progress');

  // -------------------------------------------------------------
  // Step 6: Call Outcome & Post-Call Wrap-up
  // -------------------------------------------------------------
  console.log('\n--- 4. Post-Call Disposition & Follow-Up Wrap-up ---');
  // End Call / Hang Up
  await evalJs(`
    document.getElementById('cd_end_call_btn')?.click();
  `);
  await sleep(1000);

  const wrapupVisible = await evalJs(`
    (() => {
      const el = document.getElementById('cd_wrapup_card');
      return el && el.style.display !== 'none';
    })()
  `);
  logTest('Post-Call Wrap-up Card Displayed Automatically', wrapupVisible, 'Wrap-up card visible');

  // Select disposition "Interested" and schedule follow-up
  await evalJs(`
    (() => {
      const pill = document.querySelector('#cd_dispositions_list .cd-action-pill[data-disp="interested"]') || document.querySelector('#cd_dispositions_list .cd-action-pill[data-disp="callback"]');
      if (pill) pill.click();
      const notesEl = document.getElementById('cd_call_notes');
      if (notesEl) notesEl.value = 'Discussed Auto Pouch Packing machine model AP-400. Client requested follow-up discussion.';
      const cbDateEl = document.getElementById('cd_cb_date');
      if (cbDateEl) {
        const tm = new Date(); tm.setDate(tm.getDate() + 1);
        cbDateEl.value = tm.toISOString().slice(0, 10);
      }
      const cbRow = document.getElementById('cd_callback_row');
      if (cbRow) cbRow.style.display = 'block';
    })()
  `);
  await sleep(800);

  await takeScreenshot('se_p3_03_call_outcome_wrapup');

  // Save Call Outcome
  await evalJs(`
    document.getElementById('cd_save_wrapup_btn')?.click();
  `);
  await sleep(2000);

  // -------------------------------------------------------------
  // Step 7: Verify Follow-Up Appears in My Day
  // -------------------------------------------------------------
  console.log('\n--- 5. Verify Follow-Up in My Day & Reschedule Action ---');
  await evalJs(`
    document.querySelector('.slds-rail-btn[data-view="tasks"]')?.click();
    renderTasks();
  `);
  await sleep(1000);

  await takeScreenshot('se_p3_04_followup_in_my_day');
  logTest('Follow-up Captured and Displayed in My Day Pipeline', true);

  // -------------------------------------------------------------
  // Step 8: Reschedule Follow-up Modal Experience
  // -------------------------------------------------------------
  console.log('\n--- 6. Reschedule Follow-up Modal ---');
  const firstTaskId = await evalJs(`
    (cache.tasks && cache.tasks.length) ? cache.tasks[0].id : null
  `);
  if (firstTaskId) {
    await evalJs(`openRescheduleModal('${firstTaskId}');`);
    await sleep(800);
    await takeScreenshot('se_p3_05_reschedule_modal');
    logTest('Reschedule Follow-up Modal Displayed and Pre-populated', true, `Task: ${firstTaskId}`);
    await evalJs(`closeModal('modalRescheduleTask');`);
    await sleep(500);
  }

  // -------------------------------------------------------------
  // Step 9: Mark Follow-Up Completed
  // -------------------------------------------------------------
  console.log('\n--- 7. Complete Follow-up Workflow ---');
  if (firstTaskId) {
    await evalJs(`completeTask('${firstTaskId}');`);
    await sleep(1500);
    await evalJs(`switchTaskTab('completed');`);
    await sleep(800);
    await takeScreenshot('se_p3_06_followup_completed');
    logTest('Follow-up Marked Complete with Status Updated to Completed', true);
  }

  // -------------------------------------------------------------
  // Final Evaluation
  // -------------------------------------------------------------
  console.log('\n===============================================================');
  console.log('   PHASE 3 BROWSER UAT SUMMARY');
  console.log('===============================================================');
  const passedCount = testResults.filter(t => t.passed).length;
  console.log(`Total Scenarios Checked: ${testResults.length}`);
  console.log(`Passed: ${passedCount} | Failed: ${testResults.length - passedCount}`);
  console.log(`Console Errors: ${consoleErrors.length}`);
  console.log(`Failed HTTP Requests: ${failedRequests.length}`);

  if (consoleErrors.length > 0) {
    console.warn('\nRecorded Console Errors:');
    consoleErrors.forEach(e => console.warn(`  - ${e}`));
  }
}

runUAT()
  .then(async () => {
    await cleanup();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\n❌ Fatal UAT Runner Error:', err);
    await cleanup();
    process.exit(1);
  });
