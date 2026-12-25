const path = require('node:path');
const { spawn } = require('node:child_process');

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-email-meeting-actions-browser', isolate: true });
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
  const result = await cdp('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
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
    } catch (_) {
      // Page startup can temporarily make selectors unavailable.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function createLead() {
  const id = `SE-ACTION-BROWSER-${Date.now()}`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO leads (id, name, phone, source, product, state, branch, status, owner_id, sla_hours, assigned_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, 'Browser activity lead', '9000000011', 'Website', 'Processing Machine', 'Karnataka', 'Karnataka', 'assigned', users.seKA, 1, now, now);
  return id;
}

async function openChrome(cookie) {
  const port = await tb.findFreePort();
  browser = spawn(CHROME_PATH, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--window-size=1440,950',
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
  const leadId = createLead();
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

  await openChrome(cookie);
  await cdp('Page.navigate', { url: `${baseUrl}/` });
  await waitFor(() => evaluate('!!document.getElementById("userBox")?.innerText.trim()'), 'CRM page load');
  await waitFor(() => evaluate('typeof isAgentBlocked === "function" && !isAgentBlocked()'), 'active Sales Engineer session');
  // 18 Dec 2026 (Batch 2): a Sales Engineer now records these in the customer workspace History (se-workspace-browser.test.js);
  // this suite keeps checking the full enquiry window's form, which managers still use.
  await evaluate(`(window.openLeadActionsFull || openLeadActions)('${leadId}')`);
  await waitFor(() => evaluate('document.getElementById("modalLeadActions")?.classList.contains("active")'), 'Lead Actions modal');

  check('Call, WhatsApp, email, meetings, visit and other discussion options are present', await evaluate(`(() => {
    const select = document.getElementById('la_action_type');
    return ['call','whatsapp','email','meeting','online_meeting','visit','other'].every(k=>select?.querySelector('option[value="'+k+'"]'));
  })()`));
  check('Field Visit GPS guidance is visible by default', await evaluate(`getComputedStyle(document.getElementById('la_action_gps_hint').parentElement).display !== 'none'`));

  await evaluate(`(() => { const s=document.getElementById('la_action_type'); s.value='email'; s.dispatchEvent(new Event('change')); document.getElementById('la_save_action_btn').click(); })()`);
  await waitFor(()=>evaluate(`/summary/i.test(document.querySelector('#toastWrap .toast')?.textContent||'')`),'meaningful summary validation',5000);
  check('Empty communication summary is rejected before the API call',db.prepare('SELECT COUNT(*) n FROM lead_actions WHERE lead_id=?').get(leadId).n===0);

  await evaluate(`(() => {
    const select = document.getElementById('la_action_type');
    select.value = 'email';
    select.dispatchEvent(new Event('change'));
    document.getElementById('la_action_notes').value = 'Browser-tested email details';
    document.getElementById('la_action_direction').value = 'incoming';
    document.getElementById('la_action_contact').value = 'Browser Buyer';
    document.getElementById('la_action_purpose').value = 'Pricing discussion';
    document.getElementById('la_action_requirements').value = '100 g pouch, 50 packs/min';
    document.getElementById('la_action_questions').value = 'Can the machine use three phase power?';
    document.getElementById('la_action_objections').value = 'Budget approval pending';
    document.getElementById('la_action_next_steps').value = 'Send updated specification';
    const d=new Date(Date.now()+86400000); document.getElementById('la_action_followup').value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
    document.getElementById('la_save_action_btn').click();
  })()`);
  await waitFor(() => db.prepare('SELECT 1 FROM lead_actions WHERE lead_id = ? AND type = ?').get(leadId, 'email'), 'Email action saved');
  await waitFor(() => evaluate(`document.getElementById('la_action_notes')?.value === ''`), 'Email form reset after save');
  check('Email save hides visit-only GPS guidance', await evaluate(`getComputedStyle(document.getElementById('la_action_gps_hint').parentElement).display === 'none'`));
  check('Email save clears details and persists the activity', await evaluate(`document.getElementById('la_action_notes').value === ''`)
    && db.prepare('SELECT notes FROM lead_actions WHERE lead_id = ? AND type = ?').get(leadId, 'email')?.notes === 'Browser-tested email details');
  const emailAction=db.prepare('SELECT * FROM lead_actions WHERE lead_id=? AND type=?').get(leadId,'email');
  check('The communication form persists contact, direction, requirements, discussion, next step and scheduled follow-up',emailAction.direction==='incoming'&&emailAction.contact_name==='Browser Buyer'&&emailAction.purpose==='Pricing discussion'&&emailAction.customer_requirements.includes('100 g')&&emailAction.customer_questions.includes('three phase')&&emailAction.objections.includes('Budget')&&emailAction.agreed_next_steps.includes('updated specification')&&!!emailAction.next_followup_at,JSON.stringify({direction:emailAction.direction,contact:emailAction.contact_name,followup:emailAction.next_followup_at}));
  await waitFor(()=>evaluate(`/Browser Buyer/.test(document.getElementById('la_timeline').innerText)&&/Budget approval pending/.test(document.getElementById('la_timeline').innerText)&&/Send updated specification/.test(document.getElementById('la_timeline').innerText)`),'communication timeline refresh');
  check('The timeline displays the recorded communication details',await evaluate(`document.getElementById('la_timeline').innerText`));

  await evaluate(`(() => {
    const select = document.getElementById('la_action_type');
    select.value = 'meeting';
    select.dispatchEvent(new Event('change'));
    document.getElementById('la_action_notes').value = 'Browser-tested meeting details';
    document.getElementById('la_save_action_btn').click();
  })()`);
  await waitFor(() => db.prepare('SELECT 1 FROM lead_actions WHERE lead_id = ? AND type = ?').get(leadId, 'meeting'), 'Meeting action saved');
  check('Meeting save hides visit-only GPS guidance', await evaluate(`getComputedStyle(document.getElementById('la_action_gps_hint').parentElement).display === 'none'`));
  check('Meeting activity is persisted', db.prepare('SELECT notes FROM lead_actions WHERE lead_id = ? AND type = ?').get(leadId, 'meeting')?.notes === 'Browser-tested meeting details');

  await evaluate(`(() => {
    const type=document.getElementById('la_action_type'); type.value='call'; type.dispatchEvent(new Event('change'));
    document.getElementById('la_action_notes').value='Customer asked for a quotation after discussing the machine.';
    document.getElementById('la_action_customer_response').value='wants_quotation';
    document.getElementById('la_action_response_remarks').value='Send the approved quotation for the discussed configuration.';
    document.getElementById('la_save_action_btn').click();
  })()`);
  await waitFor(() => db.prepare("SELECT 1 FROM lead_actions WHERE lead_id=? AND customer_response='wants_quotation'").get(leadId), 'quotation request response saved');
  const quotationResponse=db.prepare("SELECT * FROM lead_actions WHERE lead_id=? AND customer_response='wants_quotation'").get(leadId);
  check('Customer quotation response saves from the interaction form', quotationResponse.response_status==='awaiting_action' && quotationResponse.response_remarks.includes('approved quotation'));
  await waitFor(()=>evaluate(`/Wants a quotation/.test(document.getElementById('la_timeline').innerText)`),'response appears in interaction timeline');
  check('Timeline shows the response and offers its quotation next step', await evaluate(`/Prepare quotation/.test(document.getElementById('la_timeline').innerText)`));
  await evaluate(`document.querySelector('.la-response-controls button[onclick*="in_progress"]')?.click()`);
  await waitFor(()=>db.prepare('SELECT response_status FROM lead_actions WHERE id=?').get(quotationResponse.id)?.response_status==='in_progress','response status update from timeline');
  check('Sales Engineer can move the response to in progress from the timeline', db.prepare('SELECT response_status FROM lead_actions WHERE id=?').get(quotationResponse.id)?.response_status==='in_progress');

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
