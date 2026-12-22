/**
 * Technopac CRM - Editable Clock, Exact-Minute Scheduling & MNC Auto-Dial Verification
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

// Bootstrap MUST be required before ../db. This suite previously (a) talked to a manually
// started server on port 5000, (b) PATCHed the disposition of a REAL development lead
// (ENQ-0139), and (c) "cleaned up" by rewriting that lead's disposition back to
// 'quotation_requested' — i.e. it mutated development data and then guessed at its original
// value. It now starts its own server against its own throwaway database and owns its own lead.
const tb = require('./_bootstrap');
tb.setup({ name: 'clock-autodial', isolate: true });
// Materialise the isolated DB and seed the canonical actors. The login step below needs a real
// users row to bcrypt-compare against; an empty schema-only database has none.
tb.initIsolatedDb();

let serverBaseUrl = null;

console.log('=== STARTING CLOCK SCHEDULING & MNC AUTO-DIAL VERIFICATION ===\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message}`);
    failed++;
  }
}

// 1. Verify CSS Rules
console.log('--- 1. CSS Verification (Editable Clock & Auto-Dial Pop) ---');
const cssPath = path.join(__dirname, '..', 'public', 'css', 'style.css');
const cssContent = fs.readFileSync(cssPath, 'utf8');

assert(cssContent.includes('.clock-part.active, .clock-part:focus'), 'Clock part has editable active/focus styling');
assert(cssContent.includes('.crm-autodialer-pop'), 'MNC Auto-Dialer pop CSS is defined');
assert(cssContent.includes('.cad-pulse'), 'Live pulse animation defined for Auto-Dialer');
assert(cssContent.includes('.cad-timer-badge'), 'Countdown timer badge defined for Auto-Dialer');
assert(cssContent.includes('.la-quick-time-btn.active'), 'Active preset chip styling defined');

// 2. Verify HTML Markup
console.log('\n--- 2. HTML Markup Verification (#crmAutoDialerPop & Editable Clock) ---');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');

assert(htmlContent.includes('id="crmAutoDialerPop"'), 'Auto-Dialer screen pop #crmAutoDialerPop exists');
assert(htmlContent.includes('id="cadTimerSeconds"'), 'Timer seconds badge #cadTimerSeconds exists');
assert(htmlContent.includes('id="cadConnectNowBtn"'), 'Connect Now button #cadConnectNowBtn exists');
assert(htmlContent.includes('id="cadSnoozeBtn"'), 'Snooze button #cadSnoozeBtn exists');

// Check Enterprise Reschedule Callback components
assert(htmlContent.includes('id="la_callback_wrap"'), 'Reschedule section #la_callback_wrap exists');
assert(htmlContent.includes('id="la_cb_date"'), 'Date input #la_cb_date exists');
assert(htmlContent.includes('id="la_cb_time"'), 'Time input #la_cb_time exists');
assert(htmlContent.includes('Reschedule Callback'), 'Title "Reschedule Callback" rendered');
assert(htmlContent.includes('Choose a convenient time for the next customer follow-up.'), 'Supporting text rendered');

// Check compact quick presets (5 clean MNC options)
assert(htmlContent.includes("setLaCallbackPreset('15m')"), 'Preset "15 min" exists');
assert(htmlContent.includes("setLaCallbackPreset('30m')"), 'Preset "30 min" exists');
assert(htmlContent.includes("setLaCallbackPreset('1h')"), 'Preset "1 hour" exists');
assert(htmlContent.includes("setLaCallbackPreset('2h')"), 'Preset "2 hours" exists');
assert(htmlContent.includes("setLaCallbackPreset('tomorrow')"), 'Preset "Tomorrow" exists');

// Verify integrated interactive analog clock widget
assert(htmlContent.includes('id="la_clock_face"'), 'Interactive analog clock face integrated into reschedule UI');
assert(htmlContent.includes('id="la_clock_hh"'), 'Editable hour input exists');
assert(htmlContent.includes('id="la_clock_mm"'), 'Editable minute input exists');
assert(!htmlContent.includes("addMinutesToClock('la', 2)"), 'Old duplicate minute adders removed');

// 3. Verify JavaScript Logic
console.log('\n--- 3. JavaScript Logic Verification (app.js) ---');
const jsPath = path.join(__dirname, '..', 'public', 'js', 'app.js');
const jsContent = fs.readFileSync(jsPath, 'utf8');

assert(jsContent.includes('window.addMinutesToClock = function'), 'addMinutesToClock exported to window');
assert(jsContent.includes('window.executeAutoDialNow = async function'), 'executeAutoDialNow exported to window');
assert(jsContent.includes('window.snoozeAutoDialer = async function'), 'snoozeAutoDialer exported to window');
assert(jsContent.includes('window.dismissAutoDialerPop = function'), 'dismissAutoDialerPop exported to window');
assert(jsContent.includes('function playCtiChime()'), 'playCtiChime defined with Web Audio API');
assert(jsContent.includes('function checkScheduledCallbacks()'), 'checkScheduledCallbacks defined');
assert(jsContent.includes('checkScheduledCallbacks();'), 'checkScheduledCallbacks hooked into live poller');

// Verify Clock Exact-Minute Math
assert(jsContent.includes('s.minute * 6 - 180'), 'Clock hand rotation uses dynamic 6 degrees/min formula');
assert(!jsContent.includes('Math.round(mm/5)*5'), 'Old 5-minute rounding removed from setClockFromValue24');

// Verify Auto-Dialer Safe Behavior (Zero automatic call firing without human click)
assert(!jsContent.includes('executeAutoDialNow();\n    }'), 'Countdown expiry no longer calls executeAutoDialNow automatically');
assert(/if\s*\(seconds\s*<=\s*0\)\s*\{[\s\S]*?dismissAutoDialerPop\(\);\s*\}/.test(jsContent), 'Countdown expiry safely dismisses popup without placing a call');

// 4. Test In-Memory Clock Logic
console.log('\n--- 4. In-Memory Clock Math & Preset Testing ---');
const clockState = {};
function clockValue24(prefix) {
  const s = clockState[prefix] || { ampm: 'AM', hour: 10, minute: 0 };
  const h24 = s.ampm === 'AM' ? (s.hour === 12 ? 0 : s.hour) : (s.hour === 12 ? 12 : s.hour + 12);
  return String(h24).padStart(2, '0') + ':' + String(s.minute).padStart(2, '0');
}
function setClockFromValue24(prefix, hhmm) {
  const [hh, mm] = (hhmm || '10:00').split(':').map(Number);
  clockState[prefix] = {
    ampm: hh < 12 ? 'AM' : 'PM',
    hour: hh % 12 === 0 ? 12 : hh % 12,
    minute: isNaN(mm) ? 0 : Math.max(0, Math.min(59, mm)),
    mode: 'minute'
  };
}
function addMinutesToClock(prefix, mins) {
  const s = clockState[prefix];
  let totalMinutes = (s.ampm === 'PM' ? (s.hour === 12 ? 12 : s.hour + 12) : (s.hour === 12 ? 0 : s.hour)) * 60 + s.minute + mins;
  totalMinutes = (totalMinutes % 1440 + 1440) % 1440;
  const newH24 = Math.floor(totalMinutes / 60);
  const newMin = totalMinutes % 60;
  s.ampm = newH24 < 12 ? 'AM' : 'PM';
  s.hour = newH24 % 12 === 0 ? 12 : newH24 % 12;
  s.minute = newMin;
}

// Test exact time 14:48 (2:48 PM)
setClockFromValue24('test', '14:48');
assert(clockState['test'].hour === 2, '14:48 parsed as hour 2');
assert(clockState['test'].minute === 48, '14:48 parsed as exact minute 48 (no rounding)');
assert(clockState['test'].ampm === 'PM', '14:48 parsed as PM');
assert(clockValue24('test') === '14:48', 'clockValue24 returns 14:48');

// Test +2m adder: 14:48 + 2m = 14:50
addMinutesToClock('test', 2);
assert(clockState['test'].minute === 50, 'addMinutesToClock(+2) advances 48 -> 50');
assert(clockValue24('test') === '14:50', 'clockValue24 returns 14:50');

// Test hour rollover: 11:58 PM + 5m = 12:03 AM
setClockFromValue24('roll', '23:58');
addMinutesToClock('roll', 5);
assert(clockState['roll'].hour === 12 && clockState['roll'].minute === 3 && clockState['roll'].ampm === 'AM', 'Rollover from 23:58 + 5m correctly produces 00:03 AM (12:03 AM)');

// 5. Live Telephony API Integration Test
function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    // Always talk to the server this suite started. There is no fallback to localhost:5000,
    // because a silent fallback is exactly how this suite used to run against a developer's
    // live server (and its real database) without anyone noticing.
    if (!serverBaseUrl) return reject(new Error('Test server was not started'));
    const url = new URL(path, serverBaseUrl);
    const reqOptions = {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    };
    if (options.token) {
      reqOptions.headers['Authorization'] = `Bearer ${options.token}`;
      reqOptions.headers['Cookie'] = `tp_token=${options.token}`;
    }

    const req = http.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch (e) { parsed = data; }
        resolve({ status: res.statusCode, data: parsed, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

function extractToken(res) {
  const setCookie = res.headers && res.headers['set-cookie'];
  if (!setCookie) return null;
  const cookieStr = Array.isArray(setCookie) ? setCookie.join('; ') : String(setCookie);
  const m = cookieStr.match(/tp_token=([^;]+)/);
  return m ? m[1] : null;
}

async function runLiveTest() {
  let server = null;
  try {
    // Start our own server on a free port, bound to this suite's isolated database.
    server = await tb.startTestServer();
    serverBaseUrl = server.baseUrl;
    console.log(`[clock-autodial] test server ready at ${server.baseUrl} (pid ${server.child.pid})`);

    // 1. Log in as Rajesh Kumar (a seeded fixture actor, not a real account)
    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD }
    });
    const token = extractToken(loginRes);
    assert(token != null, 'Rajesh Kumar logged in successfully');

    // 2. Create OUR OWN lead to schedule the callback on.
    //    The suite used to hardcode ENQ-0139, a row in the shared development database, and then
    //    reset its disposition during teardown — destroying whatever the developer actually had
    //    there. Deterministic test-owned data removes that risk entirely.
    // 11 Dec 2026 (mandatory check-in, owner-approved): a Sales Engineer only receives an enquiry - including one they
    // record themself - when checked in today (IST), Active, and covering the state / city / product.
    {
      const fx = require('../db'); const rid = fx.prepare("SELECT id FROM users WHERE email = 'rajesh@technopac.com'").get().id; const ts = Date.now();
      require('../services/sales-engineer-coverage').validateAndSave(rid, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
      fx.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`)
        .run(rid, new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10), ts, ts);
      fx.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(rid);
    }
    const leadCreateRes = await request('/api/leads', {
      method: 'POST',
      token,
      body: {
        name: 'Clock Autodial Test Lead',
        phone: '9876543210',
        source: 'Phone Call',
        product: 'Auto Pouch Packing Machine',
        state: 'Karnataka',
        // D-D fixture (as phone-call-enquiry Test 11): D1 holds a phone enquiry with no city in the
        // central "details missing" panel with no owner; with the city it is assigned as before.
        city: 'Bengaluru',
        notes: 'Owned by the clock-autodial verification suite',
      }
    });
    const testLeadId = leadCreateRes.data && leadCreateRes.data.id;
    assert(testLeadId != null, `Created suite-owned lead for callback scheduling (id: ${testLeadId})`);

    // 3. Schedule a 2-minute callback on that lead
    const in2Min = new Date(Date.now() + 2 * 60 * 1000).toISOString();    const dispRes = await request(`/api/leads/${testLeadId}/disposition`, {
      method: 'PATCH',
      token,
      body: {
        disposition: 'callback',
        callback_at: in2Min,
        remarks: 'Customer requested 2-minute urgent callback'
      }
    });
    assert(dispRes.status === 200, `PATCH /api/leads/${testLeadId}/disposition returned 200 (got: ${dispRes.status})`);
    assert(dispRes.data && dispRes.data.callback_at != null, 'Lead callback_at saved in DB');
    assert(Number(dispRes.data.callback_at) > Date.now(), `Callback timestamp is strictly in the future: ${dispRes.data.callback_at}`);

    // 4. Test CTI Click-to-Call connection for that lead
    //    Enable telephony on this suite's own actor first. The check below is about how
    //    click-to-call is HANDLED (dialed vs. refused as unconfigured), which is only reachable
    //    once the per-user telephony_enabled gate is passed. Without this the request is stopped
    //    earlier at 422 TELEPHONY_DISABLED_FOR_USER and the assertion measures the wrong thing.
    const db = require('../db');
    db.prepare('UPDATE users SET telephony_enabled = 1, business_mobile_number = ? WHERE id = (SELECT id FROM users WHERE email = ?)').run('+91984501111', 'rajesh@technopac.com');

    const callRes = await request('/api/telephony/click-to-call', {
      method: 'POST',
      token,
      body: {
        lead_id: testLeadId,
        recipient_number: '+919876543210'
      }
    });
    const validTelephonyStatus = callRes.status === 201 || (callRes.status === 503 && callRes.data?.code === 'TELEPHONY_NOT_CONFIGURED');
    assert(validTelephonyStatus, `POST /api/telephony/click-to-call handled safely (status: ${callRes.status}, code: ${callRes.data?.code || 'OK'})`);
    if (callRes.status === 201) {
      assert(callRes.data.call_id != null, `Call ID generated: ${callRes.data.call_id}`);
    } else {
      assert(callRes.data?.code === 'TELEPHONY_NOT_CONFIGURED', 'Returns clean TELEPHONY_NOT_CONFIGURED code when unconfigured');
    }

    console.log('\n==================================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log('==================================================');
  } catch (err) {
    console.error('Test error:', err);
    failed++;
  } finally {
    // Stop the server explicitly. The child's piped stdio keeps this process's event loop
    // alive, so teardown cannot rely on the 'exit' hook alone.
    if (server) await server.stop();
    // No database cleanup is required: every row this suite wrote lives in an isolated SQLite
    // file that the bootstrap removes on exit.
    console.log('\n==================================================');
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log('==================================================');
    // Set the code instead of calling process.exit() so Node can drain and close handles cleanly.
    // A failing suite still fails; nothing is suppressed.
    process.exitCode = failed > 0 ? 1 : 0;
  }
}

runLiveTest();

