/**
 * Sales Engineer Phase 5 Responsive UX Audit Script
 * Audits current responsive behaviour across 7 required viewports via CDP:
 * 1. Desktop: 1366 x 768
 * 2. Laptop: 1440 x 900
 * 3. Tablet Landscape: 1024 x 768
 * 4. Tablet Portrait: 768 x 1024
 * 5. Mobile Large: 430 x 932
 * 6. Mobile Medium: 390 x 844
 * 7. Mobile Small: 360 x 800
 */

const { spawn, fork } = require('child_process');
const path = require('path');
const fs = require('fs');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_PORT = 3110;
const CDP_PORT = 9230;

let serverProcess = null;
let chromeProcess = null;
let pageWs = null;

const VIEWPORTS = [
  { name: 'Desktop', width: 1366, height: 768 },
  { name: 'Laptop', width: 1440, height: 900 },
  { name: 'Tablet Landscape', width: 1024, height: 768 },
  { name: 'Tablet Portrait', width: 768, height: 1024 },
  { name: 'Mobile Large (iPhone 14 Pro Max)', width: 430, height: 932 },
  { name: 'Mobile Medium (iPhone 12/13/14)', width: 390, height: 844 },
  { name: 'Mobile Small (Galaxy S20)', width: 360, height: 800 },
];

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

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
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

async function waitForSelector(selector, timeoutMs = 15000) {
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
    mobile: width < 768,
  });
  await sendCdp('Emulation.setVisibleSize', { width, height });
}

async function main() {
  console.log('===============================================================');
  console.log('   SALES ENGINEER PHASE 5 RESPONSIVE UX AUDIT');
  console.log('   Measuring 7 Viewports across Desktop, Tablet & Mobile');
  console.log('===============================================================');

  // Start server
  console.log(`\nStarting Technopac CRM server on port ${APP_PORT}...`);
  serverProcess = fork(path.join(__dirname, '..', 'server.js'), [], {
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      NODE_ENV: 'test',
      TELEPHONY_MODE: 'simulation',
      JWT_SECRET: 'dev-secret-change-in-production'
    },
    stdio: 'pipe',
  });

  serverProcess.stdout.on('data', d => {
    const s = d.toString();
    if (s.includes('running on')) console.log(s.trim());
  });

  await sleep(2500);

  // Launch Chrome
  console.log(`Launching Google Chrome (Remote Debug Port: ${CDP_PORT})...`);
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
  if (!pageTab) throw new Error('No page tab found');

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
        console.error(`🔴 Browser Console Error: ${text}`);
      }
    }
    if (msg.method === 'Network.responseReceived') {
      const resp = msg.params.response;
      if (resp.status >= 400 && !resp.url.includes('/api/auth/me')) {
        console.warn(`⚠️ Failed HTTP Request: ${resp.status} ${resp.url}`);
      }
    }
  };

  await sendCdp('Runtime.enable');
  await sendCdp('Page.enable');
  await sendCdp('Network.enable');

  // Login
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

  const auditReport = [];

  for (const vp of VIEWPORTS) {
    console.log(`\n===============================================================`);
    console.log(`AUDITING VIEWPORT: ${vp.name} (${vp.width} x ${vp.height})`);
    console.log(`===============================================================`);
    await setViewport(vp.width, vp.height);
    await sleep(600);

    const vpResult = {
      viewport: vp,
      views: {},
      modals: {},
      widgets: {},
    };

    // 1. Audit Dashboard
    await evalJs(`document.querySelector('.slds-rail-btn[data-view="dashboard"]')?.click();`);
    await sleep(400);
    const dashMetrics = await evalJs(`(() => {
      const docW = document.documentElement.scrollWidth;
      const winW = window.innerWidth;
      const bodyW = document.body.scrollWidth;
      const mainEl = document.querySelector('.main');
      const mainRect = mainEl ? mainEl.getBoundingClientRect() : null;
      const railEl = document.getElementById('sldsNavRail');
      const railRect = railEl ? railEl.getBoundingClientRect() : null;
      const headerEl = document.querySelector('.slds-global-header');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
      const heroEl = document.getElementById('sldsWelcomeHero');
      const heroRect = heroEl ? heroEl.getBoundingClientRect() : null;
      const kpisEl = document.getElementById('seKpiGrid');
      const kpisRect = kpisEl ? kpisEl.getBoundingClientRect() : null;

      // Overflow elements
      const all = Array.from(document.querySelectorAll('*'));
      const overflowing = all.filter(el => {
        const r = el.getBoundingClientRect();
        return r.right > winW + 2 && el.offsetWidth > 0;
      }).slice(0, 5).map(el => ({
        tag: el.tagName,
        id: el.id,
        cls: el.className ? String(el.className).slice(0, 30) : '',
        right: Math.round(el.getBoundingClientRect().right),
        width: Math.round(el.getBoundingClientRect().width)
      }));

      return {
        hasPageHScroll: docW > winW || bodyW > winW,
        docW,
        winW,
        mainMarginLeft: mainRect ? Math.round(mainRect.left) : null,
        mainWidth: mainRect ? Math.round(mainRect.width) : null,
        railWidth: railRect ? Math.round(railRect.width) : null,
        headerWidth: headerRect ? Math.round(headerRect.width) : null,
        overflowing
      };
    })()`);
    vpResult.views.dashboard = dashMetrics;
    console.log(`[Dashboard] Horizontal Page Scroll: ${dashMetrics.hasPageHScroll ? '❌ YES (' + dashMetrics.docW + 'px vs ' + vp.width + 'px)' : '✅ NO'}`);
    if (dashMetrics.overflowing.length > 0) {
      console.log(`  Overflow elements:`, dashMetrics.overflowing);
    }

    // 2. Audit Pipeline / Enquiries
    await evalJs(`document.querySelector('.slds-rail-btn[data-view="enquiries"]')?.click();`);
    await sleep(400);
    const leadsMetrics = await evalJs(`(() => {
      const winW = window.innerWidth;
      const tableWrap = document.querySelector('#leadsListViewWrap .slds-listview-table-wrap');
      const table = document.getElementById('leadsTable');
      const filters = document.getElementById('leadFilters');
      const searchBox = document.getElementById('leadSearchInput');

      return {
        hasTableHScroll: tableWrap ? tableWrap.scrollWidth > tableWrap.clientWidth : false,
        tableWrapWidth: tableWrap ? Math.round(tableWrap.getBoundingClientRect().width) : null,
        tableScrollWidth: table ? table.scrollWidth : null,
        tableClientWidth: table ? table.clientWidth : null,
        filtersHeight: filters ? Math.round(filters.getBoundingClientRect().height) : null,
        filtersWrapCount: filters ? filters.children.length : null,
      };
    })()`);
    vpResult.views.enquiries = leadsMetrics;
    console.log(`[Pipeline] Table scrollWidth: ${leadsMetrics.tableScrollWidth}px vs wrap ${leadsMetrics.tableWrapWidth}px (Requires internal/page scroll: ${leadsMetrics.hasTableHScroll})`);
    console.log(`[Pipeline] Filters Bar Height: ${leadsMetrics.filtersHeight}px`);

    // 3. Audit My Day
    await evalJs(`document.querySelector('.slds-rail-btn[data-view="tasks"]')?.click();`);
    await sleep(400);
    const myDayMetrics = await evalJs(`(() => {
      const docW = document.documentElement.scrollWidth;
      const winW = window.innerWidth;
      const queue = document.getElementById('tasksQueueList');
      const queueRect = queue ? queue.getBoundingClientRect() : null;
      return {
        hasHScroll: docW > winW,
        queueWidth: queueRect ? Math.round(queueRect.width) : null,
      };
    })()`);
    vpResult.views.myDay = myDayMetrics;
    console.log(`[My Day] Queue Width: ${myDayMetrics.queueWidth}px, H-Scroll: ${myDayMetrics.hasHScroll}`);

    // 4. Audit Quotations
    await evalJs(`document.querySelector('.slds-rail-btn[data-view="quotations"]')?.click();`);
    await sleep(400);
    const quotesMetrics = await evalJs(`(() => {
      const table = document.getElementById('quotesTable');
      const wrap = document.querySelector('#quotesListViewWrap .slds-listview-table-wrap');
      return {
        tableScrollWidth: table ? table.scrollWidth : null,
        wrapWidth: wrap ? Math.round(wrap.getBoundingClientRect().width) : null,
        hasTableHScroll: wrap ? wrap.scrollWidth > wrap.clientWidth : false,
      };
    })()`);
    vpResult.views.quotations = quotesMetrics;
    console.log(`[Quotations] Table width: ${quotesMetrics.tableScrollWidth}px vs wrap: ${quotesMetrics.wrapWidth}px`);

    // 5. Audit Orders
    await evalJs(`document.querySelector('.slds-rail-btn[data-view="orders"]')?.click();`);
    await sleep(400);
    const ordersMetrics = await evalJs(`(() => {
      const table = document.getElementById('ordersTable');
      const wrap = document.querySelector('#ordersListViewWrap .slds-listview-table-wrap');
      return {
        tableScrollWidth: table ? table.scrollWidth : null,
        wrapWidth: wrap ? Math.round(wrap.getBoundingClientRect().width) : null,
        hasTableHScroll: wrap ? wrap.scrollWidth > wrap.clientWidth : false,
      };
    })()`);
    vpResult.views.orders = ordersMetrics;
    console.log(`[Orders] Table width: ${ordersMetrics.tableScrollWidth}px vs wrap: ${ordersMetrics.wrapWidth}px`);

    // 6. Audit Lead Drawer
    await evalJs(`(() => {
      const targetLeadId = (cache.leads && cache.leads.length) ? cache.leads[0].id : 'ENQ-0139';
      openLeadActions(targetLeadId);
    })()`);
    await sleep(500);
    const drawerMetrics = await evalJs(`(() => {
      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const drawer = document.getElementById('modalLeadActions');
      const box = drawer ? drawer.querySelector('.modal') : null;
      const boxRect = box ? box.getBoundingClientRect() : null;
      const hasOverflow = boxRect ? (boxRect.right > winW || boxRect.width > winW) : false;
      const actions = drawer ? drawer.querySelector('.la-actions') : null;
      return {
        boxWidth: boxRect ? Math.round(boxRect.width) : null,
        boxHeight: boxRect ? Math.round(boxRect.height) : null,
        hasOverflow,
        isFullScreen: boxRect ? boxRect.width >= winW * 0.95 : false,
      };
    })()`);
    vpResult.modals.leadDrawer = drawerMetrics;
    console.log(`[Lead Drawer] Box Width: ${drawerMetrics.boxWidth}px (Viewport: ${vp.width}px), Overflow: ${drawerMetrics.hasOverflow}`);
    await evalJs(`closeModal('modalLeadActions');`);
    await sleep(300);

    // 7. Audit Order Technical Handoff Modal
    await evalJs(`(() => {
      const targetOrderId = (cache.orders && cache.orders.length) ? cache.orders[0].id : 'ORD-0001';
      openOrderTechnicalHandoff(targetOrderId);
    })()`);
    await sleep(500);
    const handoffMetrics = await evalJs(`(() => {
      const winW = window.innerWidth;
      const modal = document.querySelector('#modalOrderTechnicalHandoff .oth-modal-container');
      const modalRect = modal ? modal.getBoundingClientRect() : null;
      return {
        width: modalRect ? Math.round(modalRect.width) : null,
        height: modalRect ? Math.round(modalRect.height) : null,
        hasOverflow: modalRect ? modalRect.right > winW : false,
      };
    })()`);
    vpResult.modals.technicalHandoff = handoffMetrics;
    console.log(`[Technical Handoff] Modal Width: ${handoffMetrics.width}px (Viewport: ${vp.width}px), Overflow: ${handoffMetrics.hasOverflow}`);
    await evalJs(`closeModal('modalOrderTechnicalHandoff');`);
    await sleep(300);

    // 8. Audit Dialer Widget
    await evalJs(`(() => {
      const widget = document.getElementById('crmDialerWidget');
      if (widget) widget.classList.remove('hidden');
    })()`);
    await sleep(300);
    const dialerMetrics = await evalJs(`(() => {
      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const widget = document.getElementById('crmDialerWidget');
      const r = widget ? widget.getBoundingClientRect() : null;
      const utilBar = document.getElementById('sldsUtilityBar');
      const utilRect = utilBar ? utilBar.getBoundingClientRect() : null;
      const overlapsUtilBar = r && utilRect ? (r.bottom > utilRect.top) : false;
      return {
        width: r ? Math.round(r.width) : null,
        right: r ? Math.round(r.right) : null,
        bottom: r ? Math.round(r.bottom) : null,
        overlapsUtilBar,
        isWiderThanScreen: r ? r.width > winW : false,
      };
    })()`);
    vpResult.widgets.dialer = dialerMetrics;
    console.log(`[Softphone CTI] Widget Width: ${dialerMetrics.width}px, Overlaps Utility Bar: ${dialerMetrics.overlapsUtilBar}, Wider Than Screen: ${dialerMetrics.isWiderThanScreen}`);
    await evalJs(`(() => {
      const widget = document.getElementById('crmDialerWidget');
      if (widget) widget.classList.add('hidden');
    })()`);

    auditReport.push(vpResult);
  }

  // Save audit report
  const auditPath = path.join(__dirname, '..', 'scratch', 'responsive-audit-results.json');
  fs.mkdirSync(path.dirname(auditPath), { recursive: true });
  fs.writeFileSync(auditPath, JSON.stringify(auditReport, null, 2));
  console.log(`\nAudit results written to: ${auditPath}`);
}

async function cleanup() {
  try { if (pageWs) pageWs.close(); } catch (_) {}
  try { if (chromeProcess) chromeProcess.kill(); } catch (_) {}
  try { if (serverProcess) serverProcess.kill(); } catch (_) {}
}

main()
  .then(async () => {
    await cleanup();
    process.exit(0);
  })
  .catch(async (e) => {
    console.error('Audit failed:', e);
    await cleanup();
    process.exit(1);
  });
