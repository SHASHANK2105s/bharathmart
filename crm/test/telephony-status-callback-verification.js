'use strict';

/**
 * Exotel status callback (30 Oct 2026): every outbound Exotel call carries the CRM's public webhook address, with the
 * webhook secret as ?token=, so Exotel reports how the call ended (that closes the dialer and opens Log call).
 * Runs the Exotel path with a stand-in fetch: no network, no real account, no live call.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'telephony-status-callback', isolate: true });

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

(async () => {
  try {
    const { db, users } = tb.initIsolatedDb();
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    db.prepare("UPDATE users SET telephony_enabled = 1, business_mobile_number = '9000011110' WHERE id = ?").run(users.rajesh);
    const telephony = require('../services/telephony');
    const base = { isEnabled: true, mode: 'live', provider: 'exotel', accountSid: 'TESTSID', apiKey: 'TESTKEY', apiToken: 'TESTTOKEN', subdomain: 'api.exotel.com',
      salesNumber: '+918000000001', serviceNumber: '+918000000002', recordings: { enabled: false }, getDepartmentNumber() { return '+918000000001'; }, isConfigured() { return true; } };
    let sent = null; let sid = 0;
    const fakeFetch = async (url, init) => { sent = { url, body: String(init && init.body || '') };
      return { ok: true, status: 200, json: async () => ({ Call: { Sid: `EXO-TEST-${++sid}`, Status: 'in-progress' } }), text: async () => '' }; };

    const run = async (cfg) => { sent = null; const r = await telephony.initiateClickToCall({ leadId: null, recipientNumber: '9000077771', salespersonId: users.rajesh }, { fetch: fakeFetch, config: cfg }); return { r, form: sent ? new URLSearchParams(sent.body) : null }; };

    const a = await run({ ...base, statusCallbackUrl: 'https://crm.example.test/api/telephony/webhook', webhookSecret: 's3cret value' });
    check('with a public address and a secret, the call carries StatusCallback with ?token= and asks for the final status',
      a.r.success && a.form && a.form.get('StatusCallback') === 'https://crm.example.test/api/telephony/webhook?token=s3cret%20value' && a.form.get('StatusCallbackEvents[0]') === 'terminal',
      JSON.stringify({ ok: a.r.success, code: a.r.code, cb: a.form && a.form.get('StatusCallback') }));
    const b = await run({ ...base, statusCallbackUrl: 'https://crm.example.test/api/telephony/webhook', webhookSecret: '' });
    check('without a secret the address is sent as it is', b.form && b.form.get('StatusCallback') === 'https://crm.example.test/api/telephony/webhook');
    const c = await run({ ...base, statusCallbackUrl: '', webhookSecret: 'x' });
    check('with no address configured, no StatusCallback is sent (the call still goes)', c.r.success && c.form && !c.form.has('StatusCallback'), JSON.stringify({ ok: c.r.success }));
    const d = await run({ ...base, statusCallbackUrl: 'not a url', webhookSecret: 'x' });
    check('an address that is not http(s) is ignored', d.form && !d.form.has('StatusCallback'));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
