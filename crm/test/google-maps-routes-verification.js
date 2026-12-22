'use strict';

const assert = require('assert');
const { drivingDistance, ROUTES_URL } = require('../services/google-maps-routes');

const checks = [];
async function check(name, fn) {
  try { await fn(); checks.push({ name, ok: true }); }
  catch (error) { checks.push({ name, ok: false, error: error.stack || error.message }); }
}

(async () => {
  await check('requires both locations', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'Bengaluru', destination: '', apiKey: 'test' }), { status: 400 });
  });
  await check('rejects oversized locations', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'x'.repeat(201), destination: 'Mysuru', apiKey: 'test' }), { status: 400 });
  });
  await check('reports missing key clearly', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'Bengaluru', destination: 'Mysuru', apiKey: '' }), { status: 503, code: 'GOOGLE_MAPS_NOT_CONFIGURED' });
  });
  await check('requests a minimal driving route and returns km', async () => {
    let call;
    const out = await drivingDistance({ origin: 'Bengaluru', destination: 'Mysuru', apiKey: 'test-key', fetchImpl: async (...args) => {
      call = args;
      return { ok: true, json: async () => ({ routes: [{ distanceMeters: 143250, duration: '7200s' }] }) };
    } });
    assert.equal(out.distance_km, 143.3);
    assert.equal(out.provider, 'Google Maps');
    assert.equal(call[0], ROUTES_URL);
    assert.equal(call[1].headers['X-Goog-Api-Key'], 'test-key');
    assert.equal(call[1].headers['X-Goog-FieldMask'], 'routes.distanceMeters,routes.duration');
    assert.equal(JSON.parse(call[1].body).travelMode, 'DRIVE');
  });
  await check('handles no matching route', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'Somewhere', destination: 'Elsewhere', apiKey: 'test', fetchImpl: async () => ({ ok: true, json: async () => ({ routes: [] }) }) }), { status: 422, code: 'GOOGLE_MAPS_NO_ROUTE' });
  });
  await check('does not expose Google key in provider error', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'Bengaluru', destination: 'Mysuru', apiKey: 'secret-key', fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'denied for secret-key' } }) }) }), (error) => {
      assert.equal(error.code, 'GOOGLE_MAPS_CONFIG_ERROR');
      assert(!error.message.includes('secret-key'));
      return true;
    });
  });
  await check('handles provider network failure', async () => {
    await assert.rejects(() => drivingDistance({ origin: 'Bengaluru', destination: 'Mysuru', apiKey: 'test', fetchImpl: async () => { throw new Error('socket details'); } }), { status: 502, code: 'GOOGLE_MAPS_UNAVAILABLE' });
  });

  for (const row of checks) console.log(`${row.ok ? 'PASS' : 'FAIL'}: ${row.name}${row.error ? `\n${row.error}` : ''}`);
  console.log(`TOTAL: ${checks.length} | PASSED: ${checks.filter((x) => x.ok).length} | FAILED: ${checks.filter((x) => !x.ok).length}`);
  if (checks.some((x) => !x.ok)) process.exitCode = 1;
})();
