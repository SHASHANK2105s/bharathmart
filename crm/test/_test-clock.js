'use strict';
// Test-only clock pin (11 Dec 2026). Some browser fixtures place events up to 6 hours before "now" and expect them on
// today's IST date. Run just after midnight IST they would fall on yesterday. A test that needs the intended test date
// sets TEST_CLOCK_OFFSET_MS (see pinToIstMidday) and loads this file in its own process, in the server it spawns
// (NODE_OPTIONS --require) and in the browser page (browserSource). Never loaded by the application itself.
const DAY = 86400000; const MIN = 60000; const IST = 5.5 * 3600000;
function pinToIstMidday(minMinutesIntoDay = 7 * 60) {
  // Same IST date as the real clock; only moves forward, and only when the real time is too early in the IST day.
  const mins = Math.floor(((Date.now() + IST) % DAY) / MIN);
  return mins < minMinutesIntoDay ? (12 * 60 - mins) * MIN : 0;
}
function install(offset) {
  if (!offset || global.__tpClockInstalled) return;
  const Real = Date; const realNow = Real.now.bind(Real); const now = () => realNow() + offset;
  global.Date = new Proxy(Real, {
    construct(t, args) { return args.length ? new t(...args) : new t(now()); },
    apply(t) { return new t(now()).toString(); },
    get(t, p) { return p === 'now' ? now : Reflect.get(t, p); },
    set(t, p, v) { return p === 'now' ? true : Reflect.set(t, p, v); },
  });
  global.__tpClockInstalled = true;
}
const browserSource = (offset) => `(()=>{const o=${Number(offset) || 0};if(!o||window.__tpClock)return;const R=Date;const rn=R.now.bind(R);const n=()=>rn()+o;window.Date=new Proxy(R,{construct(t,a){return a.length?new t(...a):new t(n())},apply(t){return new t(n()).toString()},get(t,p){return p==='now'?n:Reflect.get(t,p)},set(t,p,v){return p==='now'?true:Reflect.set(t,p,v)}});window.__tpClock=1;})();`;
install(Number(process.env.TEST_CLOCK_OFFSET_MS || 0));
// One call at the very top of a test file: pins (if needed), installs here, and returns what the server/browser need.
function pinForFixtures(label, minMinutesIntoDay) {
  const offset = pinToIstMidday(minMinutesIntoDay);
  process.env.TEST_CLOCK_OFFSET_MS = String(offset);
  install(offset);
  if (offset) console.log(`[${label}] clock pinned forward ${Math.round(offset / 60000)} min to midday IST of the same date`);
  const shim = require('path').join(__dirname, '_test-clock.js').replace(/\\/g, '/');
  return {
    offset,
    serverEnv: offset ? { NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require "${shim}"` } : {},
    browserSource: browserSource(offset),
  };
}
module.exports = { pinToIstMidday, install, browserSource, pinForFixtures };
