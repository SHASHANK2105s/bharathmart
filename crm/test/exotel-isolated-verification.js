'use strict';
/**
 * Exotel go-live tools on fictional data (21 Dec 2026, system acceptance).
 *
 * test/exotel-readiness-verification.js and test/exotel-live-verification.js are the go-live tools: they read the real .env
 * and the live database, and the second can place ONE real call. They stay as they are. This suite runs their own code on a
 * throwaway database, with a fictional Exotel account and a fake Exotel answering in place of the real one:
 *   - no value of the real .env is used (every key is pre-set empty; loading .env never overwrites a set value);
 *   - every network request goes to the fake; any other address is refused and fails the suite;
 *   - no real call can be placed (fictional host, fictional credentials, fictional numbers).
 */
const fs = require('fs');
const path = require('path');

// 1. Nothing from the real .env: pre-set every key it holds, then the fictional account.
const envFile = path.resolve(__dirname, '../.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = '';
  }
}
const FAKE_HOST = 'exotel.fictional.test';
Object.assign(process.env, {
  TELEPHONY_ENABLED: 'true', TELEPHONY_PROVIDER: 'exotel', TELEPHONY_MODE: 'live',
  TELEPHONY_ACCOUNT_SID: 'fictional-sid-0001', TELEPHONY_API_KEY: 'fictkey0001xyz', TELEPHONY_API_TOKEN: 'fictional-token',
  TELEPHONY_SUBDOMAIN: FAKE_HOST, TELEPHONY_VIRTUAL_NUMBER: '+918000000001', TELEPHONY_SALES_NUMBER: '',
  TELEPHONY_STATUS_CALLBACK_URL: '', PUBLIC_WEBHOOK_URL: 'https://crm.fictional.test', APP_URL: '',
  SMTP_HOST: '', WA_ACCESS_TOKEN: '',
});

// 2. The fake Exotel. Anything not addressed to it is refused.
const sent = []; const refused = [];
let accountStatus = 200; let connectStatus = 200;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  const method = (opts.method || 'GET').toUpperCase();
  if (u.host !== FAKE_HOST) { refused.push(String(url)); throw new Error(`network refused in this test: ${u.host}`); }
  sent.push({ url: String(url), method, body: String(opts.body || ''), auth: (opts.headers || {}).Authorization || '' });
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => 'application/json' }, json: async () => body });
  if (method === 'POST' && u.pathname === '/v1/Accounts/fictional-sid-0001/Calls/connect.json') {
    return connectStatus === 200
      ? answer(200, { Call: { Sid: `fictional-call-${sent.length}`, Status: 'in-progress', Direction: 'outbound-api', DateCreated: new Date().toISOString() } })
      : answer(connectStatus, { RestException: { Message: 'Fictional refusal' } });
  }
  if (method === 'GET' && u.pathname === '/v1/Accounts/fictional-sid-0001.json') {
    return accountStatus === 200 ? answer(200, { Account: { FriendlyName: 'Fictional Packaging Co' } }) : answer(accountStatus, {});
  }
  return answer(404, {});
};

const tb = require('./_bootstrap');
tb.setup({ name: 'exotel-isolated', isolate: true });
const { db, users } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const output = [];
const realLog = console.log; const realErr = console.error; const realWrite = process.stdout.write.bind(process.stdout);
function capture(on) {
  if (on) { console.log = (...a) => { output.push(a.join(' ')); }; console.error = (...a) => { output.push(a.join(' ')); }; process.stdout.write = (t) => { output.push(String(t)); return true; }; }
  else { console.log = realLog; console.error = realErr; process.stdout.write = realWrite; }
}
async function waitForLine(re, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (output.some((l) => re.test(l))) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
}

(async () => {
  let exitCode = null; const realExit = process.exit;
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    // Fictional salesperson (leg 1) and customer (leg 2).
    const agentId = users.rajesh;
    db.prepare("UPDATE users SET telephony_enabled = 1, business_mobile_number = '9800000011', availability_status = 'Active' WHERE id = ?").run(agentId);
    db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES ('ENQ-EXO-1', 'Fictional Buyer', 'Fictional Foods', '9800000099', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'VFFS', 'assigned', ?, ?)")
      .run(agentId, Date.now() + 60000);

    const telephonyConfig = require('../config/telephony');
    check('E0 the fictional account is in use, not the real .env', telephonyConfig.accountSid === 'fictional-sid-0001' && telephonyConfig.subdomain === FAKE_HOST && telephonyConfig.provider === 'exotel', `${telephonyConfig.provider} ${telephonyConfig.subdomain}`);

    // E1 readiness tool: all 7 checks against the fake Exotel.
    const { runDiagnostics } = require('./exotel-readiness-verification');
    capture(true); const ready = await runDiagnostics(); capture(false);
    const ping = sent.filter((s) => s.method === 'GET');
    check('E1 readiness tool: 7 of 7 checks pass with a fictional account, salesperson, customer and webhook', ready === true && output.some((l) => /READINESS SCORE: 7 \/ 7/.test(l)), output.filter((l) => /SCORE|\[✗\]/.test(l)).join(' | '));
    check('E2 the account check is a read-only GET with the account key (no call)', ping.length === 1 && ping[0].auth === `Basic ${Buffer.from('fictkey0001xyz:fictional-token').toString('base64')}` && !sent.some((s) => s.method === 'POST'), JSON.stringify(ping.map((p) => p.url)));

    // E3 refused account: not ready, and it says why.
    accountStatus = 401; output.length = 0;
    capture(true); const notReady = await runDiagnostics(); capture(false);
    check('E3 a refused account (401) is reported: not ready, authentication failed', notReady === false && output.some((l) => /Authentication failed/.test(l)) && output.some((l) => /PENDING CONFIGURATION/.test(l)));
    accountStatus = 200;

    // E4 live tool without the approval flag: diagnostics only, no call.
    process.exit = (c) => { exitCode = c; };
    const livePath = require.resolve('./exotel-live-verification');
    const argv = process.argv;
    output.length = 0; const postsBefore = sent.filter((s) => s.method === 'POST').length;
    process.argv = [argv[0], livePath]; capture(true);
    delete require.cache[livePath]; require(livePath);
    const locked = await waitForLine(/LIVE CALL EXECUTION IS LOCKED/); capture(false);
    check('E4 live tool without the approval flag runs the diagnostics only and places no call', locked && sent.filter((s) => s.method === 'POST').length === postsBefore && exitCode === null, `locked=${locked} exit=${exitCode}`);

    // E5 live tool with the approval flag: exactly one call, to the fake Exotel, recorded.
    output.length = 0;
    process.argv = [argv[0], livePath, '--execute-single-real-call']; capture(true);
    delete require.cache[livePath]; require(livePath);
    const accepted = await waitForLine(/EXOTEL OUTBOUND CALL ACCEPTED|CALL INITIATION FAILED|ABORTED/); capture(false);
    process.argv = argv;
    const posts = sent.filter((s) => s.method === 'POST');
    const form = posts[0] ? new URLSearchParams(posts[0].body) : new URLSearchParams();
    const row = db.prepare("SELECT * FROM telephony_calls WHERE provider = 'exotel' ORDER BY created_at DESC LIMIT 1").get();
    check('E5 with the approval flag exactly one call goes out: salesperson first, then the customer, from the virtual number', accepted && output.some((l) => /EXOTEL OUTBOUND CALL ACCEPTED/.test(l)) && posts.length === 1
      && form.get('From') === '+919800000011' && form.get('To') === '+919800000099' && form.get('CallerId') === '+918000000001', `${posts.length} ${form.toString()} ${output.filter((l) => /FAILED|ABORTED|Code|Message/.test(l)).join(' | ')}`);
    check('E6 the call is recorded as initiated with the provider call id (never assumed answered)', !!row && row.status === 'initiated' && row.provider_call_id === `fictional-call-${sent.indexOf(posts[0]) + 1}` && row.lead_id === 'ENQ-EXO-1' && row.salesperson_id === agentId, JSON.stringify(row && { s: row.status, p: row.provider_call_id, l: row.lead_id }));

    // E7 a refusal from Exotel (e.g. no balance, 403) is passed on and nothing is recorded as placed.
    connectStatus = 403;
    const before = db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE provider = 'exotel'").get().n;
    const refusedCall = await require('../services/telephony').initiateClickToCall({ leadId: 'ENQ-EXO-1', recipientNumber: '9800000099', salespersonId: agentId });
    const after = db.prepare("SELECT COUNT(*) n FROM telephony_calls WHERE provider = 'exotel'").get().n;
    check('E7 an Exotel refusal (403) is shown to the salesperson and no call is recorded as placed', refusedCall.success === false && after === before, JSON.stringify({ code: refusedCall.code, before, after }));
    connectStatus = 200;

    check('E8 no request left for any other address (no real network, no real call)', refused.length === 0 && sent.every((s) => new URL(s.url).host === FAKE_HOST), JSON.stringify(refused));
  } catch (e) {
    capture(false);
    check('harness execution', false, e.stack || e.message);
  } finally {
    process.exit = realExit;
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exit(passed === results.length ? 0 : 1);
  }
})();
