/* Shared permission check for screens (3 Dec 2026, State Head panel spec: "keep role permissions separate from the UI;
 * do not hardcode role-specific access rules into shared components").
 * A screen asks tpCan('lead_assignment', 'E', 'A') instead of testing tiers. The answer comes from the signed-in user's
 * effective rights - the Super Admin's role matrix plus any per-user exception - served by GET /api/settings/my-permissions
 * (window._myPermissions). The server enforces the same rights on every route; this only hides what would be refused.
 *   tpCan(module, ...actions)  true / false; null while the rights are still loading
 *   tpWhenRights(fn)           runs fn once the rights are known (at most 20 s)
 * Actions: V view, C create, E edit, A approve/assign, X export, R reassign, D delete. */
(function () {
  'use strict';
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  window.tpCan = function (moduleKey, ...actions) {
    const u = me(); if (!u) return false;
    if (u.role === 'admin' || u.tier === 'super_admin') return true;
    const m = window._myPermissions;
    if (m === undefined) return null;
    if (!m) return false;
    const list = Array.isArray(m[moduleKey]) ? m[moduleKey] : [];
    return (actions.length ? actions : ['V']).some((a) => list.includes(a));
  };
  window.tpWhenRights = function (fn) {
    if (window._myPermissions !== undefined) { fn(); return; }
    const t0 = Date.now();
    const iv = setInterval(() => { if (window._myPermissions !== undefined || Date.now() - t0 > 20000) { clearInterval(iv); fn(); } }, 250);
  };
})();
