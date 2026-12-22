'use strict';
/**
 * Stable month clock for month-to-date suites (2 Nov 2026). Several suites seed data "N days ago" and then check
 * "this month" figures; in the first days of a month those days fall in the previous month and the suites fail for a
 * reason that is not a product fault. A suite opts in with tb.setup({ stableMonthClock: true }):
 *
 *   - "now" is moved by whole weeks to a day between the 12th and the 18th of the current month (India time), so the
 *     weekday and the time of day stay exactly as in the real run (working-hours and weekend rules behave the same);
 *   - the shift is applied in the test process, in the server it starts (this file is preloaded through NODE_OPTIONS),
 *     and in the browser (tb.browserClockScript(), injected before any page script runs).
 *
 * Assertions are not touched. Loaded with TEST_CLOCK_SHIFT_MS set, it patches Date once per process.
 */
const SHIFT = Number(process.env.TEST_CLOCK_SHIFT_MS || 0);

function weeksShift(now = Date.now()) {
  const IST = 5.5 * 3600 * 1000; const WEEK = 7 * 86400000;
  const day = new Date(now + IST).getUTCDate();
  if (day >= 12 && day <= 18) return 0;
  // Whole weeks towards the middle of the month: +1/+2 weeks early in the month, -1/-2 weeks late in the month.
  const weeks = day < 12 ? Math.ceil((12 - day) / 7) : -Math.ceil((day - 18) / 7);
  return weeks * WEEK;
}

function install(shift) {
  if (!shift || global.Date.__tpShift !== undefined) return;
  const RealDate = global.Date;
  class ShiftedDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + shift); else super(...a); }
    static now() { return RealDate.now() + shift; }
  }
  ShiftedDate.__tpShift = shift;
  global.Date = ShiftedDate;
}

/** The same shift for the browser, as a script for Page.addScriptToEvaluateOnNewDocument (null when no shift). */
function browserScript(shift) {
  if (!shift) return null;
  return `(() => { const S = ${Number(shift)}; const R = Date; if (R.__tpShift !== undefined) return;
    class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + S); else super(...a); } static now() { return R.now() + S; } }
    D.__tpShift = S; window.Date = D; })();`;
}

install(SHIFT);
module.exports = { weeksShift, install, browserScript };
