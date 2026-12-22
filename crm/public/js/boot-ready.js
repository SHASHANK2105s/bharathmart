/* Boot cover (30 Oct 2026). After sign-in the app frame first appears with the raw page (old menu, emoji icons) and the
 * new layout is applied a moment later: the menu for the role (sh-nav-ui.js, or the Sales Engineer workspace), the
 * permissions that decide which items show, and the line icons (premium-ui.js). Until that is done the frame stays
 * transparent behind a small "Loading your workspace" cover, so nobody sees the old design flash. It never waits more
 * than 6 seconds, and it does nothing on the sign-in screen. */
(function () {
  'use strict';
  const MAX_WAIT_MS = 6000;
  let shownAt = 0; let done = false;
  const shell = () => document.getElementById('appShell');
  const cover = () => document.getElementById('tpBoot');
  function ready() {
    const u = (typeof currentUser !== 'undefined' && currentUser) || null;
    if (!u) return false;
    if (window._myPermissions === undefined) return false;
    const b = document.body;
    if (u.tier === 'sales_engineer' || b.classList.contains('se-workspace')) return b.classList.contains('se-workspace');
    return !!document.getElementById('shdNav') || b.classList.contains('shd-nav');
  }
  function reveal() {
    done = true;
    const s = shell(); const c = cover();
    // Two frames so the new layout has painted before the cover lifts.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (s) s.classList.remove('tp-booting'); if (c) c.classList.remove('on'); }));
  }
  function tick() {
    if (done) return;
    const s = shell(); if (!s) return;
    if (s.classList.contains('hidden')) { shownAt = 0; const c = cover(); if (c) c.classList.remove('on'); setTimeout(tick, 80); return; }
    if (!shownAt) { shownAt = Date.now(); const c = cover(); if (c) c.classList.add('on'); }
    if (ready() || Date.now() - shownAt > MAX_WAIT_MS) { reveal(); return; }
    setTimeout(tick, 60);
  }
  window.tpBootReveal = reveal;
  tick();
})();
