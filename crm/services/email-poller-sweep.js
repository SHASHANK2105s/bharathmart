'use strict';

function createEmailPollerSweep({ getConfig, executePoll, onSuccess = () => {} }) {
  let activeSweep = null;

  return function runEmailPollerSweep() {
    if (activeSweep) return activeSweep;

    const sweep = Promise.resolve().then(async () => {
      const config = getConfig();
      if (!config.enabled || !config.host || !config.user) return null;

      const result = await executePoll({ config });
      if (result.success && result.polled > 0) onSuccess(result);
      return result;
    });

    activeSweep = sweep.finally(() => {
      activeSweep = null;
    });
    return activeSweep;
  };
}

function isEmailPollDue(now, lastStartedAt, intervalMinutes) {
  const interval = Number(intervalMinutes);
  return Number.isFinite(now) &&
    Number.isFinite(lastStartedAt) &&
    Number.isInteger(interval) &&
    interval >= 1 &&
    interval <= 1440 &&
    now - lastStartedAt >= interval * 60 * 1000;
}

module.exports = { createEmailPollerSweep, isEmailPollDue };
