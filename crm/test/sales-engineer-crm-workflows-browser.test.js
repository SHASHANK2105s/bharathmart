'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-crm-workflows-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 86400000));
const now = Date.now();
// 11 Dec 2026: a Sales Engineer's own enquiry is assigned to them only with verified structured coverage (10 Dec owner
// rule; the check-in is done below through the API). The fixture now meets that rule instead of the old fallback.
require(path.join(__dirname, '..', 'services', 'sales-engineer-coverage')).validateAndSave(users.rajesh, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });

// 1. Seed CRM Lead
db.prepare(`
  INSERT INTO leads (id, name, company, phone, state, branch, source, product, status, owner_id, created_at)
  VALUES (?, ?, ?, ?, ?, ?, 'Website', 'Packing Machine', 'assigned', ?, ?)
`).run('ENQ-SE-CRM-01', 'Arun Kumar', 'Arun Packwell Pvt Ltd', '9876543210', 'Karnataka', 'Karnataka', users.rajesh, now);
// D-D (P16, fixture only): this suite was written when a Sales Engineer could self-approve up to 3%.
// The default is now 0% (decision D4), so the 2% quote below would wait for the Branch Head and could
// not be accepted. Give this test's engineer a personal 3% limit (users.max_discount_pct override)
// so the scenario it tests is unchanged. Before: no override (role default applies).
db.prepare('UPDATE users SET max_discount_pct = 3 WHERE id = ?').run(users.rajesh);


let ws;
let chrome;
let server;
let otpStub;
const otpDeliveries = [];
let nextId = 0;
const pending = new Map();
const consoleErrors = [];

function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (message) => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails;
    throw new Error(`${details.text || 'Browser evaluation failed'}${details.exception?.description ? `: ${details.exception.description}` : ''}`);
  }
  return result.result?.value;
}

async function waitFor(fn, label, timeout = 10000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function run() {
  const checks = [];
  const check = (name, ok, details = '') => {
    assert.ok(ok, `${name}${details ? `: ${details}` : ''}`);
    checks.push(name);
    console.log(`PASS: ${name}${details ? ` (${details})` : ''}`);
  };

  // D-B (P17): this suite is about the Sales Engineer quote-to-order workflow, not hand-typed items, so its items are put on the price list at the same prices
  // (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('SEC-BAND-SEALER', 'Primary Continuous Band Sealer', 300000, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('SEC-BATCH-CODER', 'Automatic Batch Coder Unit', 200000, Date.now());
  db.prepare('UPDATE users SET business_mobile_number=? WHERE id=?').run('9876500002', users.rajesh);
  await new Promise((resolve) => { otpStub = http.createServer((req, res) => {
    let raw = ''; req.on('data', (b) => { raw += b; }); req.on('end', () => {
      const message = JSON.parse(raw || '{}');
      const code = message.template?.components?.find((x) => x.type === 'body')?.parameters?.[0]?.text;
      otpDeliveries.push({ to: message.to, code, template: message.template?.name });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ messages: [{ id: `wamid.browser.${otpDeliveries.length}` }] }));
    });
  }).listen(0, '127.0.0.1', resolve); });
  server = await tb.startTestServer({ env: {
    WA_ACCESS_TOKEN: 'isolated-test-token', WA_PHONE_NUMBER_ID: 'TEST-PHONE-ID',
    WA_TEMPLATE_VISIT_OTP: 'technopac_visit_otp_auth_test', WA_TEMPLATE_LANG: 'en',
    WA_API_BASE: `http://127.0.0.1:${otpStub.address().port}`,
  } });
  const freePort = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${freePort}`,
    `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`,
  ], { stdio: 'ignore', windowsHide: true });

  let tabs;
  await waitFor(async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${freePort}/json/list`);
      tabs = await res.json();
      return tabs?.find((t) => t.type === 'page');
    } catch (_) { return false; }
  }, 'Chrome CDP page', 20000);

  const page = tabs.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const text = (message.params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
      consoleErrors.push(text);
    }
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');

  // Authenticate as Sales Engineer Rajesh
  const loginRes = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD, portal: 'crm' }),
  });
  check('Sales Engineer CRM authentication API succeeds', loginRes.status === 200);

  const cookieValue = (loginRes.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/)?.[1];
  const cookieSet = await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: cookieValue, httpOnly: true, sameSite: 'Lax' });
  check('Browser receives isolated authenticated session cookie', cookieSet?.success === true);

  // The CRM blocks writes for a self_leads_only user until they are checked in for the day
  // (isAgentBlocked in app.js); without this the Share Link step can never send its request.
  // Same check-in as quotation-share-link-browser.test.js. Setup only, not an assertion.
  const checkInRes = await fetch(`${server.baseUrl}/api/attendance/check-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Cookie: `tp_token=${cookieValue}` },
    body: JSON.stringify({ lat: 12.9716, lng: 77.5946 }),
  });
  if (!checkInRes.ok) throw new Error(`Sales Engineer check-in failed: ${checkInRes.status}`);

  // Create multi-product quotation via API
  const createQuoteRes = await fetch(`${server.baseUrl}/api/quotations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Cookie: `tp_token=${cookieValue}`,
    },
    body: JSON.stringify({
      lead_id: 'ENQ-SE-CRM-01',
      gst_pct: 18,
      discount_reason: 'Repeat customer discount',
      notes: 'Multi-line packaging offer',
      items: [
        {
          item_name: 'Primary Continuous Band Sealer',
          description: 'Servo-driven collar type pouch packing machine',
          product_category: 'Packaging Machine',
          quantity: 2,
          unit_price: 300000,
          discount_pct: 2,
          gst_pct: 18,
        },
        {
          item_name: 'Automatic Batch Coder Unit',
          description: 'Inline batch coding attachment',
          product_category: 'Accessories',
          quantity: 1,
          unit_price: 200000,
          discount_pct: 2,
          gst_pct: 18,
        },
      ],
    }),
  });
  const quoteJson = await createQuoteRes.json();
  check('Multi-product quotation created via API', createQuoteRes.status === 201 && !!quoteJson.id, `status=${createQuoteRes.status}, data=${JSON.stringify(quoteJson)}`);
  const quoteId = quoteJson.id;

  // Accept quotation via customer-response API
  const acceptRes = await fetch(`${server.baseUrl}/api/quotations/${quoteId}/customer-response`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Cookie: `tp_token=${cookieValue}`,
    },
    body: JSON.stringify({
      outcome: 'Accepted',
      notes: 'Customer accepted proposal and issued PO',
    }),
  });
  check('Quotation marked accepted via customer-response', acceptRes.status === 200);

  // Convert to order via API
  const winRes = await fetch(`${server.baseUrl}/api/quotations/${quoteId}/win`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Cookie: `tp_token=${cookieValue}`,
    },
    body: JSON.stringify({
      customer_po_number: 'PO-AP-2026-001',
      payment_terms: '30% Advance, 70% Before Dispatch',
    }),
  });
  const winJson = await winRes.json();
  check('Quotation converted to order via API', winRes.status === 200 && (winJson.order_id || winJson.id), `status=${winRes.status}, data=${JSON.stringify(winJson)}`);

  // Navigate to CRM Index
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'authenticated user box rendered');
  check('CRM Panel loaded with authenticated user and Sales Engineer navigation rail', await evaluate(`!!document.getElementById('seNavVisits') && !!document.getElementById('userBox')?.innerText.trim()`));
  await evaluate(`document.getElementById('seNavOverview')?.click()`);
  await waitFor(() => evaluate(`(document.getElementById('seBottomRecentLeadsBody')?.innerText || '').includes('Arun Packwell Pvt Ltd')`), 'assigned lead loaded in CRM dashboard');

  // Reproduce the user's Sales Engineer header action on an isolated DB. The action is
  // intentionally a modal workflow, not a page redirect; verify the browser click opens
  // the form and that its save request reaches the API and persists the enquiry.
  const newEnquiryPhone = '9912345601';
  await evaluate(`document.getElementById('headerNewEnquiryBtn')?.click()`);
  check('Header New Enquiry opens the capture form', await evaluate(`document.getElementById('modalEnquiry')?.classList.contains('active')`));
  await evaluate(`(() => {
    document.getElementById('f_name').value = 'Isolated New Enquiry QA';
    document.getElementById('f_company').value = 'QA Workflow Foods';
    document.getElementById('f_phone').value = '${newEnquiryPhone}';
    const source = document.getElementById('f_source');
    // Batch 1: provider-only sources (IndiaMART, Website ...) are switched off for a Sales Engineer; pick one they can choose.
    source.value = Array.from(source.options).find(option => option.value && option.value !== 'Phone Call' && !option.disabled)?.value || '';
    source.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await evaluate(`document.getElementById('saveEnquiryBtn')?.click()`);
  // 18 Dec 2026 (Batch 1, B16): the form now marks every missing box at once ("Fill the marked boxes: ..., state, ...")
  // before it reaches the server; the server message about operating branch states is still accepted.
  const stateMsg = () => evaluate(`(() => { const t = document.getElementById('f_save_msg')?.textContent || ''; return t.includes('operating branch states') || /Fill the marked boxes:.*\\bstate\\b/.test(t); })()`);
  await waitFor(stateMsg, 'state validation feedback shown');
  check('Missing operating state is rejected with a clear validation message',
    !db.prepare('SELECT id FROM leads WHERE phone = ?').get(newEnquiryPhone) && await stateMsg());
  await evaluate(`(() => {
    const state = document.getElementById('f_state');
    state.value = 'Karnataka';
    state.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await evaluate(`document.getElementById('saveEnquiryBtn')?.click()`);
  // SE redesign §14 (11 Dec 2026): without a city the enquiry cannot be assigned; the form shows that real reason.
  await waitFor(() => evaluate(`/city/i.test(document.getElementById('f_save_msg')?.textContent || '')`), 'missing-city reason shown');
  check('Missing city is refused with the specific reason (no generic message, nothing saved)',
    !db.prepare('SELECT id FROM leads WHERE phone = ?').get(newEnquiryPhone)
      // 18 Dec 2026 (Batch 1, B16): the form names the missing box itself ("Fill the marked boxes: city.").
      && /Enter the customer.s city|Fill the marked boxes: city\./.test(await evaluate(`document.getElementById('f_save_msg')?.textContent || ''`)),
    await evaluate(`document.getElementById('f_save_msg')?.textContent || ''`));
  await evaluate(`(() => { const c = document.getElementById('f_city'); c.value = 'Bengaluru'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await evaluate(`document.getElementById('saveEnquiryBtn')?.click()`);
  await waitFor(() => Boolean(db.prepare('SELECT id FROM leads WHERE phone = ?').get(newEnquiryPhone)), 'new enquiry API request persisted');
  await waitFor(() => evaluate(`!document.getElementById('modalEnquiry')?.classList.contains('active')`), 'successful capture closed the enquiry form');
  await new Promise((resolve) => setTimeout(resolve, 800));
  const createdEnquiry = db.prepare('SELECT id, name, company, phone, source, status, owner_id FROM leads WHERE phone = ?').get(newEnquiryPhone);
  const captureState = await evaluate(`({modalOpen: document.getElementById('modalEnquiry')?.classList.contains('active'), saveMessage: document.getElementById('f_save_msg')?.textContent || '', buttonText: document.getElementById('saveEnquiryBtn')?.textContent || '', name: document.getElementById('f_name')?.value || '', phone: document.getElementById('f_phone')?.value || '', blocked: typeof isAgentBlocked === 'function' ? isAgentBlocked() : 'unknown'})`);
  check('Captured enquiry is persisted with submitted customer details', createdEnquiry?.name === 'Isolated New Enquiry QA' && createdEnquiry?.company === 'QA Workflow Foods' && createdEnquiry?.phone === newEnquiryPhone,
    JSON.stringify({ record: createdEnquiry || null, browser: captureState }));
  await evaluate(`document.getElementById('headerNewEnquiryBtn')?.click()`);
  check('Reopening New Enquiry clears a previous validation message',
    await evaluate(`document.getElementById('modalEnquiry')?.classList.contains('active') && (!document.getElementById('f_save_msg') || document.getElementById('f_save_msg').style.display === 'none')`));
  await evaluate(`closeModal('modalEnquiry')`);

  // 9 Dec 2026 (owner): Home work tiles open the matching My Day queue, not the legacy Enquiries page.
  await evaluate(`document.getElementById('seToday')?.querySelector('.set-tile[data-focus="uncontacted"]')?.click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-tasks' && /Uncontacted enquiries/i.test(document.querySelector('#smdBox .smd-focus-head h3')?.innerText || '')`), 'uncontacted Home tile opens its My Day queue');
  await waitFor(() => evaluate(`[...document.querySelectorAll('#smdBox .smd-card')].some((card) => card.innerText.includes('Isolated New Enquiry QA'))`), 'newly created assigned enquiry visible in My Day queue');
  check('Uncontacted Home tile opens My Day and shows its Assigned lead',
    createdEnquiry?.status === 'assigned' && Number(createdEnquiry?.owner_id) === Number(users.rajesh)
      && await evaluate(`document.querySelector('.view.active')?.id === 'view-tasks' && /Uncontacted enquiries/i.test(document.querySelector('#smdBox .smd-focus-head h3')?.innerText || '') && [...document.querySelectorAll('#smdBox .smd-card')].some((card) => card.innerText.includes('Isolated New Enquiry QA'))`),
    await evaluate(`JSON.stringify({view:document.querySelector('.view.active')?.id,heading:document.querySelector('#smdBox .smd-focus-head h3')?.innerText,found:[...document.querySelectorAll('#smdBox .smd-card')].some((card) => card.innerText.includes('Isolated New Enquiry QA'))})`));
  // Keep the Enquiries page's own Uncontacted pipeline card connected to the same lead set.
  await evaluate(`document.getElementById('seNavEnquiries')?.click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-enquiries'`), 'Enquiries list opens from navigation');
  await waitFor(() => evaluate(`document.querySelector('#execPipelineRibbon [data-quick-stage="not_called"]')`), 'Uncontacted pipeline card is rendered');
  await evaluate(`document.querySelector('#execPipelineRibbon [data-quick-stage="not_called"]')?.click()`);
  await waitFor(() => evaluate(`window._activeLeadQuickFilter === 'not_called' && (document.getElementById('leadsBody')?.innerText || '').includes('Isolated New Enquiry QA')`), 'Uncontacted pipeline card opens the first-call queue');
  check('Enquiries Uncontacted card matches the Home count and opens the same queue',
    await evaluate(`Number(document.getElementById('eprUncontactedCount')?.textContent) === 1 && window._activeLeadQuickFilter === 'not_called' && (document.getElementById('leadsBody')?.innerText || '').includes('Isolated New Enquiry QA')`));
  await evaluate(`document.getElementById('seNavOverview')?.click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-dashboard'`), 'return to Sales Engineer Home');

  // --- 1. Visits Navigation & Tab Switching in Attendance View ---
  await evaluate(`document.getElementById('seNavVisits').click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-attendance'`), 'View attendance active');
  check('Clicking Visits & Field Work navigates to attendance view', await evaluate(`document.querySelector('.view.active')?.id === 'view-attendance'`));

  await waitFor(() => evaluate(`document.getElementById('attSubPaneVisits')?.style.display !== 'none'`), 'Visits pane visible');
  check('Visits sub-pane is active and Clock sub-pane is hidden', await evaluate(`document.getElementById('attSubPaneVisits')?.style.display !== 'none' && document.getElementById('attSubPaneClock')?.style.display === 'none'`));

  // Test toggling back to clock
  await evaluate(`switchAttSubTab('clock')`);
  check('Switching to punch clock activates clock sub-pane', await evaluate(`document.getElementById('attSubPaneClock')?.style.display !== 'none' && document.getElementById('attSubPaneVisits')?.style.display === 'none'`));

  // Switch back to visits
  await evaluate(`switchAttSubTab('visits')`);
  check('Switching back to visits activates visits sub-pane', await evaluate(`document.getElementById('attSubPaneVisits')?.style.display !== 'none'`));

  // --- 2. Schedule Field Visit Modal & Submission ---
  await evaluate(`openSeScheduleVisitModal('ENQ-SE-CRM-01')`);
  await waitFor(() => evaluate(`document.getElementById('modalSeScheduleVisit')?.classList.contains('active')`), 'Schedule Visit modal opened');
  check('Schedule Visit modal opened with pre-filled lead ID', await evaluate(`document.getElementById('se_vis_lead_select')?.value === 'ENQ-SE-CRM-01'`));

  await evaluate(`(() => {
    document.getElementById('se_vis_date').value = ${JSON.stringify(today)};
    document.getElementById('se_vis_purpose').value = 'Plant Survey and Line Evaluation';
    document.getElementById('se_vis_notes').value = 'Continuous Band Sealer site survey';
  })()`);

  // Submit visit
  await evaluate(`submitSeScheduleVisit(new Event('submit'))`);
  await waitFor(() => {
    const row = db.prepare(`SELECT * FROM service_visits WHERE lead_id = 'ENQ-SE-CRM-01' AND purpose = 'Plant Survey and Line Evaluation'`).get();
    return !!row;
  }, 'Visit record persisted');
  const createdVisit = db.prepare(`SELECT * FROM service_visits WHERE lead_id = 'ENQ-SE-CRM-01' AND purpose = 'Plant Survey and Line Evaluation'`).get();
  check('Field visit created and persisted in database with status scheduled', createdVisit.status === 'scheduled');

  // Verify visit row in visits table
  await waitFor(() => evaluate(`(document.getElementById('seVisitsTbody')?.innerText || '').includes('${createdVisit.id}')`), 'Visit table row rendered');
  check('Field visit rendered in CRM visits table', await evaluate(`(document.getElementById('seVisitsTbody')?.innerText || '').includes('Plant Survey and Line Evaluation')`));
  await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="pending"]')?.click()`);
  check('Visits Pending / In Progress card filters the table to open visits', await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="pending"]')?.getAttribute('aria-pressed') === 'true' && [...document.querySelectorAll('#seVisitsTbody tr')].length === 1 && (document.getElementById('seVisitsTbody')?.innerText || '').includes('${createdVisit.id}')`));
  await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="all"]')?.click()`);
  check('Visits Total card clears the quick filter and shows all visits', await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="all"]')?.getAttribute('aria-pressed') === 'true' && [...document.querySelectorAll('#seVisitsTbody tr')].length === 1`));

  // --- 3. Start Field Visit (GPS Capture) ---
  await evaluate(`(() => {
    navigator.geolocation.getCurrentPosition = (success) => {
      success({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 5 } });
    };
    startSeVisit('${createdVisit.id}');
  })()`);

  await waitFor(() => evaluate(`document.getElementById('modalSeVisitOtp')?.classList.contains('active')`), 'arrival OTP entry modal opened');
  const arrivalCodes = otpDeliveries.slice(-2);
  check('Arrival codes sent to customer and engineer are separate', arrivalCodes.length === 2 && new Set(arrivalCodes.map((x) => x.to)).size === 2 && arrivalCodes[0].code !== arrivalCodes[1].code && arrivalCodes.every((x) => x.template === 'technopac_visit_otp_auth_test'));
  await evaluate(`(() => {
    document.getElementById('seVisitCustomerOtp').value = ${JSON.stringify(arrivalCodes.find((x) => x.to === '919876543210')?.code)};
    document.getElementById('seVisitEngineerOtp').value = ${JSON.stringify(arrivalCodes.find((x) => x.to === '919876500002')?.code)};
    confirmSeVisitOtp();
  })()`);

  await waitFor(() => {
    const v = db.prepare(`SELECT status, gps_lat, gps_lng FROM service_visits WHERE id = ?`).get(createdVisit.id);
    return v?.status === 'in_progress';
  }, 'Visit status updated to in_progress');
  const startedVisit = db.prepare(`SELECT status, gps_lat, gps_lng FROM service_visits WHERE id = ?`).get(createdVisit.id);
  check('Starting field visit captures GPS coordinates and updates status to in_progress', startedVisit.status === 'in_progress' && startedVisit.gps_lat === 12.9716);

  await waitFor(() => evaluate(`!!document.getElementById('seActiveVisitBanner') && getComputedStyle(document.getElementById('seActiveVisitBanner')).display !== 'none'`), 'Active visit banner displayed');
  check('Active visit banner displayed in CRM with visit details', await evaluate(`(document.getElementById('seActiveVisitBanner')?.innerText || '').includes('${createdVisit.id}')`));

  // --- 4. End Field Visit (Outcome & Follow-up Action) ---
  await evaluate(`openSeEndVisitModal('${createdVisit.id}')`);
  await waitFor(() => evaluate(`document.getElementById('modalSeEndVisit')?.classList.contains('active')`), 'End Visit modal opened');
  check('End Visit modal opened successfully', await evaluate(`document.getElementById('modalSeEndVisit')?.classList.contains('active')`));

  await evaluate(`(() => {
    document.getElementById('se_vis_end_notes').value = 'Plant survey completed. Customer requesting proposal for 2 sealers.';
    document.getElementById('se_vis_followup_date').value = ${JSON.stringify(tomorrow)};
    document.getElementById('se_vis_followup_notes').value = 'Share multi-line proposal and confirm advance payment.';
    submitSeEndVisit();
  })()`);

  await waitFor(() => evaluate(`document.getElementById('modalSeVisitOtp')?.classList.contains('active')`), 'departure OTP entry modal opened');
  const departureCodes = otpDeliveries.slice(-2);
  check('Departure codes are newly issued to both recipients', departureCodes.length === 2 && departureCodes.every((x) => x.template === 'technopac_visit_otp_auth_test' && !arrivalCodes.some((a) => a.code === x.code)) && new Set(departureCodes.map((x) => x.to)).size === 2);
  await evaluate(`(() => {
    document.getElementById('seVisitCustomerOtp').value = ${JSON.stringify(departureCodes.find((x) => x.to === '919876543210')?.code)};
    document.getElementById('seVisitEngineerOtp').value = ${JSON.stringify(departureCodes.find((x) => x.to === '919876500002')?.code)};
    confirmSeVisitOtp();
  })()`);

  await waitFor(() => {
    const v = db.prepare(`SELECT status, summary_notes FROM service_visits WHERE id = ?`).get(createdVisit.id);
    return v?.status === 'completed';
  }, 'Visit completed in DB');
  const completedVisit = db.prepare(`SELECT status, summary_notes FROM service_visits WHERE id = ?`).get(createdVisit.id);
  check('Field visit marked completed with outcome notes in DB', completedVisit.status === 'completed' && completedVisit.summary_notes.includes('Plant survey completed'));
  const otpTime = db.prepare('SELECT check_in_verified_at, check_out_verified_at, otp_time_ms FROM service_visits WHERE id=?').get(createdVisit.id);
  check('Browser visit duration uses the two server-verified OTP timestamps', otpTime.check_in_verified_at && otpTime.check_out_verified_at && otpTime.otp_time_ms === otpTime.check_out_verified_at - otpTime.check_in_verified_at);

  await waitFor(() => evaluate(`seVisitsStore.some((v) => v.id === '${createdVisit.id}' && v.status === 'completed')`), 'Completed visit refreshed in browser');
  await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="completed"]')?.click()`);
  check('Visits Completed card opens the completed visit list', await evaluate(`document.querySelector('#seVisitsKpiRow [data-visit-kpi="completed"]')?.getAttribute('aria-pressed') === 'true' && [...document.querySelectorAll('#seVisitsTbody tr')].length === seVisitsStore.filter((v) => v.status === 'completed').length && (document.getElementById('seVisitsTbody')?.innerText || '').includes('${createdVisit.id}')`));

  await waitFor(() => evaluate(`!document.getElementById('seActiveVisitBanner') || getComputedStyle(document.getElementById('seActiveVisitBanner')).display === 'none'`), 'Active visit banner cleared');
  check('Active visit banner cleared after visit completion', await evaluate(`!document.getElementById('seActiveVisitBanner') || getComputedStyle(document.getElementById('seActiveVisitBanner')).display === 'none'`));

  // Check CRM activity logged in lead_actions
  const leadAction = db.prepare(`SELECT * FROM lead_actions WHERE lead_id = 'ENQ-SE-CRM-01' AND type = 'visit'`).get();
  check('Field visit completion writes visit record into CRM lead_actions', !!leadAction && leadAction.notes.includes('Plant survey completed'));

  // Check follow-up task scheduled in tasks
  const followUpTask = db.prepare(`SELECT * FROM tasks WHERE lead_id = 'ENQ-SE-CRM-01' AND status = 'scheduled'`).get();
  check('Field visit completion automatically creates follow-up CRM task', !!followUpTask && followUpTask.notes.includes('Share multi-line proposal'));

  // --- 5. Customer 360 & Scheduling ---
  // 18 Dec 2026 (Batch 2, D1 approved): a Sales Engineer has ONE customer window - the customer workspace. "Customer 360"
  // opens it; its Sales tab books a visit (including "Me - I will visit"). The visit planner keeps pre-filling the enquiry.
  const wsOpen = `!document.getElementById('qqOverlay')?.hidden && !!document.getElementById('qqWsTab-hist') && !document.getElementById('modalLeadActions')?.classList.contains('active')`;
  const closeWs = () => evaluate(`(() => { try { closeQuickCall(); } catch (_) {} return true; })()`);
  await evaluate(`openLeadActions('ENQ-SE-CRM-01')`);
  await waitFor(() => evaluate(wsOpen), 'customer workspace opened');
  check('Customer 360 opens the single customer workspace for the Sales Engineer', await evaluate(wsOpen));
  await evaluate(`document.getElementById('qqWsTab-sales').click()`);
  check('Customer workspace Sales tab can book a visit, including "Me - I will visit"', await evaluate(`!!document.getElementById('qqFvOpen') && !!document.querySelector('#qqFvWho option[value="me"]')`));
  await closeWs();
  await evaluate(`openSeScheduleVisitModal('ENQ-SE-CRM-01')`);
  await waitFor(() => evaluate(`document.getElementById('modalSeScheduleVisit')?.classList.contains('active')`), 'Schedule Visit modal opened');
  check('Scheduling a future visit pre-fills the enquiry', await evaluate(`document.getElementById('se_vis_lead_select')?.value === 'ENQ-SE-CRM-01'`));
  await evaluate(`closeModal('modalSeScheduleVisit')`);

  // --- 6. Customer 360 Deep Links from Quotations & Orders Tables ---
  await evaluate(`document.getElementById('seNavQuotations')?.click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-quotations'`), 'Quotations view active');
  await waitFor(() => evaluate(`!!document.querySelector('#quotesBody a[onclick*="openCustomer360"]')`), 'Quotation customer row loaded');
  check('Quotations view rendered', await evaluate(`document.querySelector('.view.active')?.id === 'view-quotations'`));

  // Check customer link in quotations table
  const quoteCustLinkExists = await evaluate(`!!document.querySelector('#quotesBody a[onclick*="openCustomer360"]')`);
  check('Quotations table wraps customer name in openCustomer360 deep-link', quoteCustLinkExists);

  // Trigger Customer 360 from Quotations
  await evaluate(`document.querySelector('#quotesBody a[onclick*="openCustomer360"]').click()`);
  await waitFor(() => evaluate(wsOpen), 'Customer workspace opened from quotes table');
  check('Clicking customer link in Quotations table opens the customer workspace', await evaluate(wsOpen));
  await closeWs();

  // Switch to Orders view
  await evaluate(`document.getElementById('seNavOrders')?.click()`);
  await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-orders'`), 'Orders view active');
  await waitFor(() => evaluate(`!!document.querySelector('#ordersBody a[onclick*="openCustomer360"]')`), 'Order customer row loaded');
  const orderCustLinkExists = await evaluate(`!!document.querySelector('#ordersBody a[onclick*="openCustomer360"]')`);
  check('Orders table wraps customer name in openCustomer360 deep-link', orderCustLinkExists);

  // Trigger Customer 360 from Orders
  await evaluate(`document.querySelector('#ordersBody a[onclick*="openCustomer360"]').click()`);
  await waitFor(() => evaluate(wsOpen), 'Customer workspace opened from orders table');
  check('Clicking customer link in Orders table opens the customer workspace', await evaluate(wsOpen));
  await closeWs();

  // --- 7. Quotations Multi-Line Item Breakdown & Share Link ---
  await evaluate(`openQuoteDocuments('${quoteId}')`);
  await waitFor(() => evaluate(`document.getElementById('modalQuoteDocuments')?.classList.contains('active')`), 'Quote Documents modal active');
  check('Quote Documents modal opens for multi-line quotation', await evaluate(`document.getElementById('modalQuoteDocuments')?.classList.contains('active')`));

  // Verify multi-line breakdown table rendered
  const multiLineTableRendered = await evaluate(`!!document.getElementById('quote-items-table')`);
  check('Multi-line item breakdown table (#quote-items-table) is rendered in Quote Documents modal', multiLineTableRendered);

  const tableText = await evaluate(`document.getElementById('quote-items-table')?.innerText || ''`);
  check('Multi-line table includes line item names and amounts', tableText.includes('Primary Continuous Band Sealer') && tableText.includes('Automatic Batch Coder Unit'));

  // Verify commercial summary (Gross, Discount, Net, GST, Total)
  const summaryText = await evaluate(`document.getElementById('qd_summary_card')?.innerText || ''`);
  check('Commercial summary card displays Gross, Discount, Net, GST, and Total',
    summaryText.includes('8,00,000') && summaryText.includes('16,000') && summaryText.includes('7,84,000') && summaryText.includes('1,41,120') && summaryText.includes('9,25,120'));

  // Test Share Link Action
  const shareApiRes = await fetch(`${server.baseUrl}/api/quotations/${quoteId}/share-link`, {
    method: 'POST', headers: { Cookie: `tp_token=${cookieValue}` },
  });
  const shareApiJson = await shareApiRes.json();
  check('Authorized share-link API returns an existing /q customer proposal URL',
    shareApiRes.status === 201 && shareApiJson.share_url?.includes('/q/') && !!shareApiJson.token,
    `status=${shareApiRes.status}, body=${JSON.stringify(shareApiJson)}`);

  await evaluate(`(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => { window.__lastCopiedShareUrl = text; }
    } });
    window.prompt = (_message, text) => { window.__lastCopiedShareUrl = text; return text; };
    return generateAndCopyQuoteShareLink('${quoteId}');
  })()`);

  await waitFor(() => evaluate(`!!window.__lastCopiedShareUrl`), 'Share URL generated and copied');
  const shareUrl = await evaluate(`window.__lastCopiedShareUrl`);
  check('Share Link button generates valid share URL and copies to clipboard', shareUrl && shareUrl.includes('/q/'));

  await evaluate(`closeModal('modalQuoteDocuments')`);

  // --- 8. Responsive Layouts Verification ---
  // Tablet (1024x768)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  const tabletScroll = await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`);
  check('Tablet viewport (1024x768) has no horizontal overflow', tabletScroll);

  // Mobile (390x844)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const mobileScroll = await evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`);
  check('Mobile viewport (390x844) has no horizontal overflow', mobileScroll);

  // --- 9. Console Errors Check ---
  check('Zero uncaught browser console errors during entire test run', consoleErrors.length === 0, JSON.stringify(consoleErrors));

  console.log('\n=============================================================');
  console.log(`TOTAL CHECKS: ${checks.length} | PASSED: ${checks.length} | FAILED: 0`);
  console.log('=============================================================\n');
}

run().catch((err) => {
  console.error(err.stack || err);
  process.exitCode = 1;
}).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (otpStub) await new Promise((resolve) => otpStub.close(resolve));
});
