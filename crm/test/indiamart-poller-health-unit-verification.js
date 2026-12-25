'use strict';

// 20 Dec 2026: throwaway database; the code under test saves to or reads from the CRM database.
const tb = require('./_bootstrap');
tb.setup({ name: 'indiamart-poller-health-unit', isolate: true });
tb.initIsolatedDb();

const { getWorkerStatuses, runTrackedSweep } = require('../services/system-status');
const results = [];

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function worker() {
  return getWorkerStatuses().find((entry) => entry.key === 'indiamart_poller');
}

async function run() {
  check('IndiaMART worker begins idle in an isolated process', worker().status === 'idle');

  let resolvePoll;
  const pending = runTrackedSweep('indiamart_poller', () => new Promise((resolve) => {
    resolvePoll = resolve;
  }));
  check('pending poll is not reported healthy before it settles',
    worker().status === 'idle' && worker().last_run === null,
    `status=${worker().status}`);

  await new Promise((resolve) => setImmediate(resolve));
  resolvePoll({ configured: true, success: true, polled: 3, created: 2, duplicates: 1 });
  const successfulResult = await pending;
  check('successful poll is reported healthy after settlement',
    successfulResult.success && worker().status === 'healthy' && worker().items_processed === 3,
    `status=${worker().status}, processed=${worker().items_processed}`);

  const failedResult = await runTrackedSweep('indiamart_poller', async () => ({
    configured: true,
    success: false,
    error: 'IndiaMART API responded with HTTP status 503',
  }));
  check('failed poll result is reported as an error after settlement',
    failedResult.success === false && worker().status === 'error' &&
      worker().error === failedResult.error,
    `status=${worker().status}, error=${worker().error}`);

  const incompleteResult = await runTrackedSweep('indiamart_poller', async () => ({
    configured: true,
    polled: 1,
  }));
  check('poll result without an explicit success indicator is not marked healthy',
    incompleteResult.success === undefined && worker().status === 'error' &&
      worker().error === 'Sweep did not report success',
    `status=${worker().status}, error=${worker().error}`);

  let rejected = false;
  try {
    await runTrackedSweep('indiamart_poller', async () => {
      throw new Error('Unexpected poll failure');
    });
  } catch (err) {
    rejected = err.message === 'Unexpected poll failure';
  }
  check('unexpected poll rejection is recorded and propagated',
    rejected && worker().status === 'error' && worker().error === 'Unexpected poll failure',
    `status=${worker().status}, error=${worker().error}`);

  const noOpResult = await runTrackedSweep('indiamart_poller', async () => null);
  check('unconfigured no-op does not overwrite the last poll status',
    noOpResult === null && worker().status === 'error' && worker().error === 'Unexpected poll failure');

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (passed !== results.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
