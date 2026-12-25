'use strict';

// 20 Dec 2026: throwaway database; the code under test saves to or reads from the CRM database.
const tb = require('./_bootstrap');
tb.setup({ name: 'email-poller-health-unit', isolate: true });
tb.initIsolatedDb();

const { getWorkerStatuses, runTrackedSweep } = require('../services/system-status');
const { createEmailPollerSweep, isEmailPollDue } = require('../services/email-poller-sweep');
const results = [];

function check(name, passed, detail = '') {
  results.push(Boolean(passed));
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function worker(key = 'email_imap') {
  return getWorkerStatuses().find((entry) => entry.key === key);
}

async function run() {
  check('email worker begins idle in an isolated process', worker().status === 'idle');
  check('configured 1-minute poll waits until its boundary',
    !isEmailPollDue(159999, 100000, 1) && isEmailPollDue(160000, 100000, 1));
  check('poll interval changes are evaluated against the last start time',
    isEmailPollDue(500000, 100000, 5) && !isEmailPollDue(500000, 100000, 10));
  check('invalid stored poll intervals never trigger a provider request',
    !isEmailPollDue(1000000, 0, 0) && !isEmailPollDue(1000000, 0, 1441));

  let resolvePoll;
  let executions = 0;
  const poller = createEmailPollerSweep({
    getConfig: () => ({ enabled: true, host: 'imap.example.test', user: 'test-user' }),
    executePoll: () => {
      executions++;
      return new Promise((resolve) => { resolvePoll = resolve; });
    },
  });

  const pending = runTrackedSweep('email_imap', poller);
  check('pending IMAP poll is not reported healthy before it settles',
    worker().status === 'idle' && worker().last_run === null,
    `status=${worker().status}`);

  const overlapping = runTrackedSweep('email_imap', poller);
  await new Promise((resolve) => setImmediate(resolve));
  check('overlapping timer tick reuses the active IMAP poll', executions === 1, `executions=${executions}`);

  resolvePoll({ success: true, polled: 3, created: 2 });
  const success = await pending;
  await overlapping;
  check('successful poll is reported healthy after settlement',
    success.success && worker().status === 'healthy' && worker().items_processed === 3,
    `status=${worker().status}, processed=${worker().items_processed}`);

  const failedPoller = createEmailPollerSweep({
    getConfig: () => ({ enabled: true, host: 'imap.example.test', user: 'test-user' }),
    executePoll: async () => ({ success: false, error: 'Mailbox unavailable' }),
  });
  const failure = await runTrackedSweep('email_imap', failedPoller);
  check('provider failure is reflected in worker health',
    failure.success === false && worker().status === 'error' && worker().error === 'Mailbox unavailable',
    `status=${worker().status}, error=${worker().error}`);

  const rejectedPoller = createEmailPollerSweep({
    getConfig: () => ({ enabled: true, host: 'imap.example.test', user: 'test-user' }),
    executePoll: async () => { throw new Error('Unexpected IMAP failure'); },
  });
  let rejectionPropagated = false;
  try {
    await runTrackedSweep('email_imap', rejectedPoller);
  } catch (err) {
    rejectionPropagated = err.message === 'Unexpected IMAP failure';
  }
  check('unexpected poll rejection is recorded and propagated',
    rejectionPropagated && worker().status === 'error' && worker().error === 'Unexpected IMAP failure',
    `status=${worker().status}, error=${worker().error}`);

  const disabledPoller = createEmailPollerSweep({
    getConfig: () => ({ enabled: false, host: '', user: '' }),
    executePoll: async () => { throw new Error('Disabled poller must not connect'); },
  });
  const noOp = await runTrackedSweep('email_imap', disabledPoller);
  check('disabled or unconfigured poller is a no-op and preserves prior health',
    noOp === null && worker().status === 'error' && worker().error === 'Unexpected IMAP failure');

  check('customer-reminder worker begins idle in an isolated process',
    worker('client_reminders').status === 'idle');
  let resolveReminderSweep;
  let reminderExecutions = 0;
  const reminderSweep = () => {
    reminderExecutions++;
    return new Promise((resolve) => { resolveReminderSweep = resolve; });
  };
  const reminderPending = runTrackedSweep('client_reminders', reminderSweep);
  check('pending async reminder sweep is not marked healthy',
    worker('client_reminders').status === 'idle' && worker('client_reminders').last_run === null);
  const repeatedReminder = runTrackedSweep('client_reminders', reminderSweep);
  await new Promise((resolve) => setImmediate(resolve));
  check('overlapping reminder timer tick shares the active sweep', reminderExecutions === 1);
  resolveReminderSweep({ success: true, items_processed: 4 });
  await reminderPending;
  await repeatedReminder;
  check('reminder worker becomes healthy only after the sweep settles',
    worker('client_reminders').status === 'healthy' && worker('client_reminders').items_processed === 4);
  let reminderFailurePropagated = false;
  try {
    await runTrackedSweep('client_reminders', async () => {
      throw new Error('Reminder transport orchestration failed');
    });
  } catch (err) {
    reminderFailurePropagated = err.message === 'Reminder transport orchestration failed';
  }
  check('reminder sweep failures are recorded and propagated',
    reminderFailurePropagated && worker('client_reminders').status === 'error' &&
      worker('client_reminders').error === 'Reminder transport orchestration failed');

  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (passed !== results.length) process.exitCode = 1;
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
