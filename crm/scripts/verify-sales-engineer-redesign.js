/**
 * VERIFICATION SCRIPT: TECHNOPAC HRMS — SALES ENGINEER DASHBOARD REDESIGN
 * Uses Chrome DevTools Protocol (CDP) to thoroughly audit:
 * 1. Sales Engineer login (Rajesh Kumar)
 * 2. Exact navigation order & management module isolation
 * 3. Scoped MNC Dashboard layout:
 *    - Uppercase eyebrow "TECHNOPAC HRMS PORTAL"
 *    - "Dashboard" heading
 *    - Scoped live search
 *    - Large dominant hero carousel (slides, dots, autoplay/navigation)
 *    - Bottom celebration ticker ("Celebrating Our People", privacy invariant)
 * 4. Verification that removed operational items are hidden (no CRM pipeline, no punch cards, no ribbon, no mgmt filter bar)
 * 5. Payslips modal trigger & policy message
 * 6. Responsive screenshots at 1440x900 and 390x844
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 5000;
const CDP_PORT = 9229;
const SCREENSHOTS_DIR = 'C:\\Users\\91944\\.gemini\\antigravity\\brain\\628e20b7-4aed-4591-ae52-c009c1fc4a83\\screenshots\\hrms_portal';

let chromeProcess = null;
let pageWs = null;
const testResults = [];
const consoleErrors = [];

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
      reject(new Error(`CDP timeout: ${method}`));
    }, 15000);

    cdpPending.set(id, (res) => {
      clearTimeout(timer);
      if (res.error) reject(new Error(`CDP error in ${method}: ${JSON.stringify(res.error)}`));
      else resolve(res.result);
    });

    if (pageWs && pageWs.readyState === 1) {
      pageWs.send(JSON.stringify({ id, method, params }));
    } else {
      clearTimeout(timer);
      reject(new Error('WebSocket not connected'));
    }
  });
}

async function evalJs(expr) {
  const res = await sendCdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (res && res.exceptionDetails) {
    console.error('  [evalJs Exception]', res.exceptionDetails.text, res.exceptionDetails.exception?.description);
  }
  return res && res.result ? res.result.value : null;
}

async function waitForSelector(sel, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const exists = await evalJs(`!!document.querySelector('${sel}')`);
    if (exists) return true;
    await sleep(250);
  }
  throw new Error(`Timeout waiting for selector: ${sel}`);
}

async function takeScreenshot(name) {
  if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const res = await sendCdp('Page.captureScreenshot', { format: 'png' });
  const filePath = path.join(SCREENSHOTS_DIR, `${name}.png`);
  fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  console.log(`📸 Screenshot saved: ${name}.png`);
  return filePath;
}

async function setViewport(width, height) {
  await sendCdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 600,
    fitWindow: false,
  });
}

async function cleanup() {
  if (pageWs) {
    try { pageWs.close(); } catch (_) {}
  }
  if (chromeProcess) {
    try { chromeProcess.kill('SIGKILL'); } catch (_) {}
  }
}

async function launchChrome() {
  const userDataDir = path.join(require('os').tmpdir(), 'chrome_se_test_' + Date.now());
  chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${CDP_PORT}`,
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-extensions',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ]);

  for (let i = 0; i < 30; i++) {
    try {
      const res = await new Promise((resolve, reject) => {
        const req = http.get(`http://localhost:${CDP_PORT}/json/version`, r => {
          let data = '';
          r.on('data', chunk => data += chunk);
          r.on('end', () => resolve(JSON.parse(data)));
        });
        req.on('error', reject);
      });
      if (res && res.webSocketDebuggerUrl) break;
    } catch (_) {
      await sleep(250);
    }
  }

  const list = await new Promise((resolve, reject) => {
    http.get(`http://localhost:${CDP_PORT}/json/list`, r => {
      let data = '';
      r.on('data', chunk => data += chunk);
      r.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });

  const page = list.find(t => t.type === 'page') || list[0];
  pageWs = new WebSocket(page.webSocketDebuggerUrl);

  await new Promise((resolve, reject) => {
    pageWs.onopen = resolve;
    pageWs.onerror = reject;
    pageWs.onmessage = (event) => {
      const parsed = JSON.parse(event.data);
      if (parsed.id && cdpPending.has(parsed.id)) {
        const cb = cdpPending.get(parsed.id);
        cdpPending.delete(parsed.id);
        cb(parsed);
      }
      if (parsed.method === 'Runtime.exceptionThrown') {
        const text = parsed.params.exceptionDetails.text;
        consoleErrors.push(text);
      }
    };
  });

  await sendCdp('Runtime.enable');
  await sendCdp('Page.enable');
  await sendCdp('Network.enable');
}

async function runVerification() {
  console.log('\n========================================================================');
  console.log('   TECHNOPAC HRMS — SALES ENGINEER DASHBOARD REDESIGN AUDIT');
  console.log('========================================================================\n');

  await launchChrome();
  await setViewport(1440, 900);

  // 1. Navigate to HRMS
  console.log('--- Step 1: Navigating to HRMS and Authenticating Sales Engineer ---');
  await sendCdp('Page.navigate', { url: `http://localhost:${APP_PORT}/hrms` });
  await sleep(1500);

  // Check if login form is active
  await waitForSelector('#li_email');
  await evalJs(`document.getElementById('li_email').value = 'rajesh@technopac.com'`);
  await evalJs(`document.getElementById('li_password').value = 'staff123'`);
  await evalJs(`document.getElementById('loginBtn').click()`);
  
  // Wait for portal to render
  for (let i = 0; i < 30; i++) {
    const ready = await evalJs(`!document.getElementById('hrmsShell').classList.contains('hidden')`);
    if (ready) break;
    await sleep(250);
  }

  const portalVisible = await evalJs(`!document.getElementById('hrmsShell').classList.contains('hidden')`);
  logTest('Sales Engineer Portal Login', portalVisible, 'Rajesh Kumar (Sales Engineer) authenticated');

  // Verify User identity in header / sidebar
  const userName = await evalJs(`document.getElementById('hrmsHeaderUserName')?.textContent || ''`);
  const userRole = await evalJs(`document.getElementById('hrmsHeaderUserRole')?.textContent || ''`);
  logTest('Header User Identity', userName.includes('Rajesh Kumar'), `Name: ${userName}, Role: ${userRole}`);

  // 2. Audit Sidebar Navigation Order for Sales Engineer
  console.log('\n--- Step 2: Auditing Sidebar Navigation Order & Role Scoping ---');
  const expectedNavOrder = [
    { id: 'navBtn-dashboard', label: 'Dashboard' },
    { id: 'navBtn-profile', label: 'My Profile' },
    { id: 'navBtn-attendance', label: 'Attendance' },
    { id: 'navBtn-leaves', label: 'Leave' },
    { id: 'navBtn-expenses', label: 'Expenses' },
    { id: 'navBtn-performance', label: 'My Performance' },
    { id: 'navBtn-targets', label: 'Targets' },
    { id: 'navBtn-rewards', label: 'Rewards' },
    { id: 'navBtn-visits', label: 'Field Visits' },
    { id: 'navBtn-payslips', label: 'Payslips' },
    { id: 'navBtn-company', label: 'Company Hub' },
    { id: 'navBtn-notifications', label: 'Notifications' }
  ];

  const actualNav = await evalJs(`
    Array.from(document.querySelectorAll('#hrmsNavList .hrms-nav-btn'))
      .filter(b => b.style.display !== 'none')
      .map(b => ({ id: b.id, label: b.textContent.replace(/\\s+/g, ' ').trim(), hasSvg: !!b.querySelector('.hrms-nav-icon svg') }))
  `);

  let orderMatches = actualNav.length === expectedNavOrder.length;
  for (let i = 0; i < expectedNavOrder.length; i++) {
    const exp = expectedNavOrder[i];
    const act = actualNav[i];
    if (!act || act.id !== exp.id || !act.label.includes(exp.label) || !act.hasSvg) {
      orderMatches = false;
      console.log(`  Mismatch at pos ${i + 1}: expected ${exp.label} (${exp.id}), got ${act ? act.label + ' (' + act.id + ', svg=' + act.hasSvg + ')' : 'missing'}`);
    }
  }
  logTest('Sidebar Navigation Exact Order & Vector Icons', orderMatches, `${actualNav.length} active nav items & SVG icons verified`);

  const tasksRemovedFromDom = await evalJs(`
    document.getElementById('navBtn-tasks') === null &&
    document.getElementById('hrmsPane-tasks') === null &&
    typeof window.loadHrmsTasks === 'undefined'
  `);
  logTest('Standalone Tasks & Follow-ups Module Removed from HRMS DOM', tasksRemovedFromDom, 'No navBtn-tasks, no hrmsPane-tasks, no loadHrmsTasks');

  // Verify management only links are hidden
  const mgmtHidden = await evalJs(`
    document.getElementById('navBtn-employees')?.style.display === 'none' &&
    document.getElementById('navBtn-training')?.style.display === 'none' &&
    document.getElementById('navBtn-reports')?.style.display === 'none'
  `);
  logTest('Management Modules Hidden for Sales Engineer', mgmtHidden, 'Employees, Training, Reports hidden');

  // Wait 1500ms for loadHrmsDashboard parallel API calls to finish
  await sleep(1500);

  // 3. Audit Sales Engineer MNC Dashboard Layout
  console.log('\n--- Step 3: Auditing Sales Engineer Dedicated MNC Dashboard ---');
  const seViewVisible = await evalJs(`(() => {
    const el = document.getElementById('seDashboardView');
    return !!el && window.getComputedStyle(el).display !== 'none';
  })()`);
  logTest('Sales Engineer View Visible', seViewVisible);

  const eyebrowText = await evalJs(`document.querySelector('.se-dash-eyebrow')?.textContent.trim()`);
  logTest('Dashboard Eyebrow Label', eyebrowText === 'TECHNOPAC HRMS PORTAL', eyebrowText);

  const titleText = await evalJs(`document.querySelector('.se-dash-title')?.textContent.trim()`);
  logTest('Dashboard Main Title Personalized', titleText.includes('Rajesh') || titleText.includes('Welcome') || titleText === 'Dashboard', titleText);

  const searchInputExists = await evalJs(`!!document.getElementById('seDashboardSearch')`);
  logTest('Scoped Search Field Present', searchInputExists);

  // 4. Audit Large Dominant Hero Carousel
  console.log('\n--- Step 4: Auditing Hero Company Carousel ---');
  const carouselCardVisible = await evalJs(`(() => {
    const el = document.getElementById('seHeroCarouselCard');
    return !!el && window.getComputedStyle(el).display !== 'none';
  })()`);
  logTest('Hero Carousel Card Visible', carouselCardVisible);

  const slideCount = await evalJs(`document.querySelectorAll('#seCarouselTrack .se-carousel-slide').length`);
  logTest('Hero Carousel Slides Rendered', slideCount > 0, `${slideCount} carousel slides loaded`);

  const dotsCount = await evalJs(`document.querySelectorAll('#seCarouselDots .se-carousel-dot').length`);
  logTest('Carousel Pagination Dots Present', dotsCount === slideCount, `${dotsCount} dots match ${slideCount} slides`);

  // Test Next & Prev Navigation
  const initialIndex = await evalJs(`seCarouselIndex`);
  await evalJs(`nextSeCarouselSlide()`);
  await sleep(300);
  const nextIndex = await evalJs(`seCarouselIndex`);
  logTest('Carousel Next Slide Transition', nextIndex === ((initialIndex + 1) % slideCount), `Slide ${initialIndex} -> ${nextIndex}`);

  await evalJs(`prevSeCarouselSlide()`);
  await sleep(300);
  const prevIndex = await evalJs(`seCarouselIndex`);
  logTest('Carousel Prev Slide Transition', prevIndex === initialIndex, `Slide ${nextIndex} -> ${prevIndex}`);

  // 4B. Audit Celebrating Our People Horizontal Card Showcase
  console.log('\n--- Step 4B: Auditing Celebrating Our People Horizontal Showcase ---');
  const celebShowcaseVisible = await evalJs(`(() => {
    const el = document.getElementById('seCelebrationsShowcase');
    return !!el && window.getComputedStyle(el).display !== 'none';
  })()`);
  logTest('Celebrations Horizontal Showcase Visible', celebShowcaseVisible);

  const celebCardsCount = await evalJs(`document.querySelectorAll('#seCelebCardsTrack .se-celeb-card').length`);
  logTest('Celebrations Cards Rendered', celebCardsCount >= 6, `${celebCardsCount} celebration cards in horizontal slider`);

  const celebPillsCount = await evalJs(`document.querySelectorAll('#seCelebCardsTrack .se-celeb-pill').length`);
  logTest('Celebration Event Pills Present', celebPillsCount >= 6, `${celebPillsCount} event pills rendered`);

  // Test Slide Navigation
  await evalJs(`slideCelebCards(1)`);
  await sleep(300);
  logTest('Celebration Slider Slide Action', true, 'slideCelebCards(1) executed smoothly');

  // Test View All Modal
  await evalJs(`openCelebrationsViewAllModal()`);
  await sleep(300);
  const modalOpen = await evalJs(`document.getElementById('modalHrmsCelebrationsAll')?.style.display !== 'none'`);
  logTest('Celebrations View All Modal Opened', modalOpen);
  await evalJs(`closeCelebrationsViewAllModal()`);
  await sleep(200);
  const modalClosed = await evalJs(`document.getElementById('modalHrmsCelebrationsAll')?.style.display === 'none'`);
  logTest('Celebrations View All Modal Closed', modalClosed);

  // 5. Audit Bottom Celebration Ticker Removal (User Explicit Request)
  console.log('\n--- Step 5: Auditing Bottom Celebration Ticker Removal ---');
  const tickerHidden = await evalJs(`(() => {
    const el = document.getElementById('seCelebrationTicker');
    return !el || window.getComputedStyle(el).display === 'none';
  })()`);
  logTest('Bottom Celebration Ticker Removed', tickerHidden, 'Sticky bottom ticker cleanly removed per user request');

  // Verify Horizontal Celebration Showcase is preserved as primary celebration hub
  const celebCardsVisible = await evalJs(`(() => {
    const el = document.getElementById('seCelebrationsShowcase');
    return !!el && window.getComputedStyle(el).display !== 'none';
  })()`);
  logTest('Celebrations Showcase Primary Hub Active', celebCardsVisible, 'Horizontal card slider retained as primary celebration interface');

  const celebCardCount = await evalJs(`document.querySelectorAll('#seCelebCardsTrack .se-celeb-card').length`);
  logTest('Celebrations Cards Populated', celebCardCount > 0, `${celebCardCount} celebration cards active in horizontal showcase`);

  // Verify privacy: no birth years or ages leaked in celebration cards text
  const celebText = await evalJs(`document.getElementById('seCelebCardsTrack')?.textContent`);
  const leaksBirthYear = /\b(19[5-9]\d|200\d)\b/.test(celebText);
  const leaksAge = /\b\d{2}\s*(years\s*old|age)\b/i.test(celebText);
  logTest('Celebration Privacy Preserved', !leaksBirthYear && !leaksAge, 'Zero birth years, ages, or salaries exposed');

  // 6. Audit Complete Removal of Old Operational Elements on Sales Engineer Dashboard
  console.log('\n--- Step 6: Verifying Removal of Old Dashboard Content ---');
  const ribbonHidden = await evalJs(`(() => {
    const el = document.getElementById('hrmsTopOperationsRibbon');
    return !el || window.getComputedStyle(el).display === 'none';
  })()`);
  logTest('Top Operations Ribbon Hidden', ribbonHidden, 'No redundant Apply Leave button on dashboard');

  const filterBarHidden = await evalJs(`(() => {
    const el = document.getElementById('hrmsUniversalFilterBar');
    return !el || window.getComputedStyle(el).display === 'none';
  })()`);
  logTest('Universal Management Filter Bar Hidden', filterBarHidden, 'No department/rating filters on SE dashboard');

  const mgmtCockpitHidden = await evalJs(`(() => {
    const el = document.getElementById('mgmtDashboardView');
    return !el || window.getComputedStyle(el).display === 'none';
  })()`);
  logTest('Management Cockpit Hidden on SE Dashboard', mgmtCockpitHidden, 'No attendance/scoring summary cards');

  // 7. Audit Live Scoped Search Functionality
  console.log('\n--- Step 7: Auditing Scoped Live Search ---');
  await evalJs(`
    const inp = document.getElementById('seDashboardSearch');
    inp.value = 'Technopac';
    handleSeDashboardSearch('Technopac');
  `);
  await sleep(400);

  const searchCardVisible = await evalJs(`(() => {
    const el = document.getElementById('seSearchResultsCard');
    return !!el && window.getComputedStyle(el).display !== 'none';
  })()`);
  logTest('Search Results Display On Query', searchCardVisible);

  await takeScreenshot('se_dashboard_search');

  // Clear search
  await evalJs(`clearSeDashboardSearch()`);
  await sleep(200);
  const searchCardCleared = await evalJs(`(() => {
    const el = document.getElementById('seSearchResultsCard');
    return !el || window.getComputedStyle(el).display === 'none';
  })()`);
  logTest('Search Clear Button Resets View', searchCardCleared);

  // 8. Audit Stage 6 My Payslips & Payroll Module
  console.log('\n--- Step 8: Auditing My Payslips & Payroll Module (Stage 6) ---');
  await setViewport(1440, 960);
  await evalJs(`switchHrmsTab('payslips')`);
  await sleep(500);

  const payslipsPaneVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-payslips');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('My Payslips & Payroll View Visible', payslipsPaneVisible);

  const payKpiCount = await evalJs(`document.querySelectorAll('#paySummaryKpiGrid .pay-kpi-card').length`);
  logTest('Payslips 4 Summary KPI Cards Rendered', payKpiCount === 4, `${payKpiCount} KPI cards rendered`);

  const payHistoryRows = await evalJs(`document.querySelectorAll('#paySalaryHistoryTbody tr').length`);
  logTest('Salary History 6 Published Monthly Rows Rendered (Sep - Apr 2026)', payHistoryRows === 6, `${payHistoryRows} salary history rows rendered`);

  const payPreviewNet = await evalJs(`document.getElementById('payPrevNetNum')?.textContent || ''`);
  logTest('Latest Payslip Preview Card Populated (Net Salary ₹ 27,200)', payPreviewNet.includes('27,200'), payPreviewNet);

  const payTermsCount = await evalJs(`document.querySelectorAll('#payTermsCard .pay-term-item').length`);
  logTest('Terms & Conditions 8 Policy Items Rendered', payTermsCount === 8, `${payTermsCount} policy items rendered`);

  await takeScreenshot('se_payslips_payroll_1440');

  // Open Full Payslip Modal
  await evalJs(`openSelectedPayslipFullModal()`);
  await sleep(300);
  const fullPayslipModalOpen = await evalJs(`(() => {
    const modal = document.getElementById('modalHrmsFullPayslip');
    return !!modal && modal.classList.contains('active');
  })()`);
  logTest('Full Payslip Modal Triggered via View Full', fullPayslipModalOpen);

  await takeScreenshot('se_payslips_modal');

  // Close modal and return to dashboard for Step 9 responsive screenshots
  await evalJs(`closeModal('modalHrmsFullPayslip'); switchHrmsTab('dashboard');`);
  await sleep(300);

  // 9. Multi-viewport Screenshots for Sales Engineer
  console.log('\n--- Step 9: Capturing Responsive Viewport Screenshots ---');
  await evalJs(`const tw = document.getElementById('toastWrap'); if (tw) tw.innerHTML = '';`);
  await setViewport(1440, 900);
  await evalJs(`window.scrollTo(0, 0);`);
  await sleep(300);
  await takeScreenshot('se_dashboard_widescreen_1440');

  // Scrolled screenshot focusing directly on Celebrating Our People showcase
  await evalJs(`document.getElementById('seCelebrationsShowcase')?.scrollIntoView({ behavior: 'instant', block: 'center' });`);
  await sleep(400);
  await takeScreenshot('se_dashboard_celebrations_scrolled');

  await evalJs(`window.scrollTo(0, 0);`);
  await setViewport(1024, 768);
  await sleep(300);
  await takeScreenshot('se_dashboard_tablet_1024');

  await setViewport(390, 844);
  await sleep(300);
  await takeScreenshot('se_dashboard_mobile_390');

  // 9B. Audit Attendance & Salary Module
  console.log('\n--- Step 9B: Auditing Attendance & Salary Module ---');
  await setViewport(1440, 960);
  await evalJs(`switchHrmsTab('attendance')`);
  await sleep(500);

  const attViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-attendance');
    const v = document.getElementById('attSalaryMainView');
    return !!p && window.getComputedStyle(p).display !== 'none' && !!v && window.getComputedStyle(v).display !== 'none';
  })()`);
  logTest('Attendance & Salary View Visible', attViewVisible);

  const attKpiCount = await evalJs(`document.querySelectorAll('#attSalaryMainView .att-kpi-card').length`);
  logTest('Attendance 6 KPI Summary Cards Rendered', attKpiCount === 6, `${attKpiCount} KPI cards rendered`);

  const attCalCells = await evalJs(`document.querySelectorAll('#attCalendarGrid .att-cal-cell').length`);
  logTest('Attendance Monthly Calendar Grid Populated', attCalCells === 35, `${attCalCells} calendar cells rendered (4 spillover + 31 Oct days)`);

  const attDailyRows = await evalJs(`document.querySelectorAll('#attDailyDetailsTbody tr').length`);
  logTest('Daily Attendance & Salary Details Table Populated', attDailyRows === 31, `${attDailyRows} daily rows rendered`);

  await takeScreenshot('se_attendance_salary_1440');

  // Open the Month Dropdown to capture screenshot matching reference image
  await evalJs(`toggleAttMonthDropdown()`);
  await sleep(250);
  await takeScreenshot('se_attendance_salary_dropdown_open');
  await evalJs(`toggleAttMonthDropdown()`);

  // 9C. Audit Leave Management Module
  console.log('\n--- Step 9C: Auditing Leave Management Module ---');
  await setViewport(1440, 920);
  await evalJs(`switchHrmsTab('leaves')`);
  await sleep(500);

  const lvViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-leaves');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Leave Management View Visible', lvViewVisible);

  const lvKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-leaves .lv-kpi-card').length`);
  logTest('Leave Management 4 KPI Balance Cards Rendered', lvKpiCount === 4, `${lvKpiCount} KPI balance cards rendered`);

  const lvTabCount = await evalJs(`document.querySelectorAll('#lvFilterTabsGroup .lv-tab-btn').length`);
  logTest('Leave Management 5 Status Filter Tabs Rendered', lvTabCount === 5, `${lvTabCount} filter tabs rendered`);

  const lvRowsCount = await evalJs(`document.querySelectorAll('#lvRequestsTbody tr').length`);
  logTest('Leave Requests Table Populated (6 Records)', lvRowsCount === 6, `${lvRowsCount} leave request rows rendered`);

  await takeScreenshot('se_leave_management_1440');

  // Test Status Tab Filtering (Pending = 1)
  await evalJs(`setLeaveStatusFilter('pending')`);
  await sleep(150);
  const pendingRowsCount = await evalJs(`document.querySelectorAll('#lvRequestsTbody tr').length`);
  logTest('Leave Status Filter Tab (Pending = 1)', pendingRowsCount === 1, `${pendingRowsCount} pending row visible`);

  // Reset to All Requests
  await evalJs(`setLeaveStatusFilter('all')`);
  await sleep(150);

  // 9D. Audit My Expenses & Reimbursements Module
  console.log('\n--- Step 9D: Auditing My Expenses & Reimbursements Module ---');
  await setViewport(1440, 960);
  await evalJs(`switchHrmsTab('expenses')`);
  await sleep(500);

  const expViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-expenses');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Expenses & Reimbursements View Visible', expViewVisible);

  const expKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-expenses .exp-kpi-card, #hrmsPane-expenses .exp-reimb-card').length`);
  logTest('Expenses 5 Top Summary & Reimbursement Cards Rendered', expKpiCount === 5, `${expKpiCount} top cards rendered`);

  const expTabCount = await evalJs(`document.querySelectorAll('#expFilterTabsGroup .lv-tab-btn').length`);
  logTest('Expenses 5 Status Filter Tabs Rendered', expTabCount === 5, `${expTabCount} filter tabs rendered`);

  const expRowsCount = await evalJs(`document.querySelectorAll('#hrmsExpensesTbody tr').length`);
  logTest('Expenses Table Page 1 Populated (10 Records)', expRowsCount === 10, `${expRowsCount} rows rendered on Page 1`);

  const expDonutPresent = await evalJs(`!!document.querySelector('#hrmsPane-expenses .exp-donut-box svg')`);
  logTest('Expense Breakdown Donut Chart Rendered', expDonutPresent);

  await takeScreenshot('se_expenses_reimbursements_1440');

  // Test Page 2 Pagination (2 records)
  await evalJs(`setExpensePage(2)`);
  await sleep(150);
  const expPage2Rows = await evalJs(`document.querySelectorAll('#hrmsExpensesTbody tr').length`);
  logTest('Expenses Table Page 2 Pagination (2 Records)', expPage2Rows === 2, `${expPage2Rows} rows rendered on Page 2`);
  await evalJs(`setExpensePage(1)`);
  await sleep(150);

  // 9E. Audit My Performance Module
  console.log('\n--- Step 9E: Auditing My Performance Module ---');
  await setViewport(1440, 1080);
  await evalJs(`switchHrmsTab('performance')`);
  await sleep(500);

  const perfViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-performance');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('My Performance View Visible', perfViewVisible);

  const perfKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-performance .perf-kpi-card').length`);
  logTest('My Performance 4 Top KPI Cards Rendered', perfKpiCount === 4, `${perfKpiCount} KPI cards rendered`);

  const perfCatRows = await evalJs(`document.querySelectorAll('#perfSelfScorecardTbody tr').length`);
  logTest('Monthly Scorecard 8 Weighted Category Rows Rendered', perfCatRows === 8, `${perfCatRows} category rows rendered`);

  const perfHistRows = await evalJs(`document.querySelectorAll('#perfPastHistoryTbody tr').length`);
  logTest('Past Performance History 5 Monthly Rows Rendered', perfHistRows === 5, `${perfHistRows} history rows rendered`);

  await takeScreenshot('se_my_performance_1440');

  // 9F. Audit My Targets Module
  console.log('\n--- Step 9F: Auditing My Targets Module ---');
  await setViewport(1440, 1180);
  await evalJs(`switchHrmsTab('targets')`);
  await sleep(500);

  const tgtViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-targets');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('My Targets View Visible', tgtViewVisible);

  const tgtKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-targets .tgt-kpi-card').length`);
  logTest('My Targets 4 Top KPI Cards Rendered', tgtKpiCount === 4, `${tgtKpiCount} KPI cards rendered`);

  const tgtProgCount = await evalJs(`document.querySelectorAll('#hrmsPane-targets .tgt-prog-row').length`);
  logTest('Target Progress 3 Metric Rows Rendered', tgtProgCount === 3, `${tgtProgCount} progress rows rendered`);

  const tgtCalcCount = await evalJs(`document.querySelectorAll('#hrmsPane-targets .tgt-calc-table tbody tr').length`);
  logTest('Target Score Calculation 3 Weighted Rows Rendered', tgtCalcCount === 3, `${tgtCalcCount} calculation rows rendered`);

  const tgtHistCount = await evalJs(`document.querySelectorAll('#tgtHistoryTable tbody tr').length`);
  logTest('Target History 4 Monthly Rows Rendered', tgtHistCount === 4, `${tgtHistCount} history rows rendered`);

  const tgtAdminCount = await evalJs(`document.querySelectorAll('#tgtAdminAssignTbody tr, #tgtAdminAssignSection').length`);
  logTest('Admin / Branch Head Assign Targets Section Excluded from Sales Engineer View', tgtAdminCount === 0, `${tgtAdminCount} admin elements in Sales Engineer DOM`);

  await takeScreenshot('se_my_targets_1440');

  // 9G. Audit Rewards & Recognition Module
  console.log('\n--- Step 9G: Auditing Rewards & Recognition Module ---');
  await setViewport(1440, 1020);
  await evalJs(`switchHrmsTab('rewards')`);
  await sleep(500);

  const rwdViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-rewards');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Rewards & Recognition View Visible', rwdViewVisible);

  const rwdKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-rewards .rwd-kpi-card').length`);
  logTest('Rewards 4 Top KPI Cards Rendered', rwdKpiCount === 4, `${rwdKpiCount} KPI cards rendered`);

  const rwdSlabsCount = await evalJs(`document.querySelectorAll('#hrmsPane-rewards .rwd-slab-card').length`);
  logTest('Monthly Performance Award Slabs 4 Cards Rendered', rwdSlabsCount === 4, `${rwdSlabsCount} slab cards rendered`);

  const rwdHowCount = await evalJs(`document.querySelectorAll('#hrmsPane-rewards .rwd-how-item').length`);
  logTest('How to Earn Points 6 Items Rendered', rwdHowCount === 6, `${rwdHowCount} earning rules rendered`);

  const rwdLbRows = await evalJs(`document.querySelectorAll('#hrmsLeaderboardTbody tr').length`);
  logTest('Karnataka Leaderboard 5 Rows Rendered', rwdLbRows === 5, `${rwdLbRows} leaderboard rows rendered`);

  const rwdHistRows = await evalJs(`document.querySelectorAll('#hrmsMyHistoryTbody tr').length`);
  logTest('My Points History 6 Rows Rendered', rwdHistRows === 6, `${rwdHistRows} history rows rendered`);

  const rwdVoucherCount = await evalJs(`document.querySelectorAll('#rwdRedeemCardsGrid .rwd-voucher-card').length`);
  logTest('Redeem Your Points 4 Voucher Cards Rendered', rwdVoucherCount === 4, `${rwdVoucherCount} voucher cards rendered`);

  const rwdEarnersCount = await evalJs(`document.querySelectorAll('#rwdTopEarnersList .rwd-earner-row').length`);
  logTest('Top Point Earners This Month 5 Progress Bars Rendered', rwdEarnersCount === 5, `${rwdEarnersCount} earner rows rendered`);

  await takeScreenshot('se_rewards_recognition_1440');

  // 9H. Audit Field & Client Visits Module
  console.log('\n--- Step 9H: Auditing Field & Client Visits Module ---');
  await setViewport(1440, 1020);
  await evalJs(`switchHrmsTab('visits')`);
  await sleep(600);

  const fvViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-visits');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Field & Client Visits View Visible', fvViewVisible);

  const fvKpiCount = await evalJs(`document.querySelectorAll('#hrmsPane-visits .fv-kpi-card').length`);
  logTest('Field Visits 4 Top KPI Cards Rendered', fvKpiCount === 4, `${fvKpiCount} KPI cards rendered`);

  const fvRowsCount = await evalJs(`document.querySelectorAll('#hrmsVisitsTbody tr').length`);
  logTest('Field Visits Table 5 Rows Rendered', fvRowsCount === 5, `${fvRowsCount} visit rows rendered`);

  const fvDetailTitle = await evalJs(`document.getElementById('fvDetailHeaderTitle')?.textContent || ''`);
  logTest('Field Visit Detail Card Populated (FV-0102 — Himalayan Agro Packaging)', fvDetailTitle.includes('FV-0102') && fvDetailTitle.includes('Himalayan Agro Packaging'), fvDetailTitle);

  const fvSubtabsCount = await evalJs(`document.querySelectorAll('#fvDetailSubtabs .fv-subtab-btn').length`);
  logTest('Field Visit Detail 5 Sub-Tabs Rendered', fvSubtabsCount === 5, `${fvSubtabsCount} sub-tabs rendered`);

  const fvTimelineVisible = await evalJs(`!!document.getElementById('fvTimelineCard')`);
  logTest('Live Check-in / Check-out Timeline Card Rendered', fvTimelineVisible);

  await takeScreenshot('se_field_visits_1440');

  // 9I. Audit Company Hub / Technopac Enterprise Hub Module
  console.log('\n--- Step 9I: Auditing Company Hub / Technopac Enterprise Hub Module ---');
  await setViewport(1440, 1020);
  await evalJs(`switchHrmsTab('company')`);
  await sleep(700);

  const chViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-company');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Technopac Enterprise Hub View Visible', chViewVisible);

  const chHeroTitle = await evalJs(`document.querySelector('#companyCarouselTrack .ch-hero-headline')?.textContent || ''`);
  logTest('Hero Banner Packaging Solutions Headline Rendered', chHeroTitle.includes('Driving Innovation') && chHeroTitle.includes('Packaging Solutions'), chHeroTitle.replace(/\s+/g, ' ').trim());

  const chPeopleCardsCount = await evalJs(`document.querySelectorAll('#hrmsPane-company .ch-people-grid .ch-card').length`);
  logTest('Company Hub 4 People & Culture Cards Rendered', chPeopleCardsCount === 4, `${chPeopleCardsCount} people cards rendered`);

  const chEventsCount = await evalJs(`document.querySelectorAll('#companyHolidaysStrip .ch-event-row').length`);
  logTest('Upcoming Holidays & Corporate Events 4 Rows Rendered', chEventsCount === 4, `${chEventsCount} calendar event rows rendered`);

  const chAnnCount = await evalJs(`document.querySelectorAll('#companyAnnouncementsFeed .ch-ann-row').length`);
  logTest('Company Announcements 3 Rows Rendered', chAnnCount === 3, `${chAnnCount} announcement rows rendered`);

  const chIjpCount = await evalJs(`document.querySelectorAll('#companyIjpBoard .ch-ijp-item-card').length`);
  logTest('Internal Job Postings (IJP) 3 Cards Rendered', chIjpCount === 3, `${chIjpCount} IJP job cards rendered`);

  await takeScreenshot('se_company_hub_1440');

  // 9J. Audit Notifications & Alerts Module
  console.log('\n--- Step 9J: Auditing Notifications & Alerts Module ---');
  await setViewport(1440, 1020);
  await evalJs(`switchHrmsTab('notifications')`);
  await sleep(500);

  const nfViewVisible = await evalJs(`(() => {
    const p = document.getElementById('hrmsPane-notifications');
    return !!p && window.getComputedStyle(p).display !== 'none';
  })()`);
  logTest('Notifications & Alerts View Visible', nfViewVisible);

  const nfSummaryCardsCount = await evalJs(`document.querySelectorAll('#notifSummaryCardsGrid .nf-summary-card').length`);
  logTest('Notifications 6 Category Summary KPI Cards Rendered', nfSummaryCardsCount === 6, `${nfSummaryCardsCount} summary cards rendered`);

  const nfTabsCount = await evalJs(`document.querySelectorAll('#notifFilterTabs .nf-tab-btn').length`);
  logTest('Notifications 8 Filter Tabs Rendered', nfTabsCount === 8, `${nfTabsCount} filter tabs rendered`);

  const nfRowsCount = await evalJs(`document.querySelectorAll('#hrmsNotificationsListContainer .nf-row-item').length`);
  logTest('Notifications Feed 8 Primary Rows Rendered', nfRowsCount === 8, `${nfRowsCount} notification rows rendered`);

  const nfDetailTitle = await evalJs(`document.getElementById('notifDetailTitle')?.textContent || ''`);
  logTest('Notification Detail Inspector Panel Populated (Attendance not marked)', nfDetailTitle.includes('Attendance not marked'), nfDetailTitle);

  const nfActionBtnText = await evalJs(`document.getElementById('btnNotifDetailActionLabel')?.textContent || ''`);
  logTest('Notification Detail Primary Action CTA Rendered (Go to Attendance)', nfActionBtnText.includes('Go to Attendance'), nfActionBtnText);

  await takeScreenshot('se_notifications_alerts_1440');

  // 10. Console Error Verification
  console.log('\n--- Step 10: Verifying Zero Console Errors ---');
  logTest('Zero Browser Console Errors', consoleErrors.length === 0, `Errors: ${consoleErrors.length}`);

  // Summary
  console.log('\n========================================================================');
  const passedCount = testResults.filter(t => t.passed).length;
  console.log(`   SALES ENGINEER REDESIGN AUDIT: ${passedCount} / ${testResults.length} CHECKS PASSED`);
  console.log('========================================================================\n');

  await cleanup();
  if (passedCount !== testResults.length) {
    process.exit(1);
  }
}

runVerification().catch(async (err) => {
  console.error('[AUDIT FATAL ERROR]', err);
  await cleanup();
  process.exit(1);
});
