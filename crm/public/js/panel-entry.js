/* Panel sign-in addresses (24 Oct 2026). http://<host>/<slug> (config/panels.js, served as /js/panels-config.js)
 * shows the login titled for that panel; after sign-in an account whose tier does not belong to the panel is signed
 * out again with a link to its own address. Plain "/" keeps working for everyone and then shows the user's own panel
 * address. Super Admin "View as" sessions are left alone. This is a convenience only: every permission is enforced on
 * the server. Loaded after app.js. */
(function () {
  'use strict';

  const PANELS = window.CRM_PANELS || {};
  const slugNow = () => String(location.pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const slugFor = (tier) => Object.keys(PANELS).find((s) => PANELS[s].tiers.includes(tier)) || null;
  const current = slugNow();
  const panel = PANELS[current] || null;

  // Login page title for this panel.
  function titleLogin() {
    if (!panel) return;
    const card = document.querySelector('#loginScreen .login-card');
    const h2 = card && card.querySelector('h2'); const sub = card && card.querySelector('.sub');
    if (h2) h2.innerHTML = `<span class="h-dark"></span> <span class="h-blue">Login</span>`;
    if (h2) h2.querySelector('.h-dark').textContent = panel.label;
    if (sub) sub.textContent = 'TECHNOPAC CRM · SIGN IN TO CONTINUE';
    document.title = `${panel.label} Login · Technopac CRM`;
    // Message carried over from a sign-in with the wrong account (see below).
    const wrong = new URLSearchParams(location.search).get('wrong');
    if (wrong && PANELS[wrong]) {
      const err = document.getElementById('loginError');
      if (err) {
        err.textContent = '';
        err.append(`This sign-in page is for ${panel.label}. Your account belongs to ${PANELS[wrong].label}: please use `);
        const a = document.createElement('a'); a.href = `/${wrong}`; a.textContent = `${location.origin}/${wrong}`; err.append(a, '.');
      }
      history.replaceState(null, '', `/${current}`);
    }
  }

  async function wrongPanel(own) {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (_) { /* still leave */ }
    location.replace(`/${current}?wrong=${encodeURIComponent(own || '')}`);
  }

  const original = window.showApp;
  if (typeof original === 'function') {
    window.showApp = function () {
      const u = (typeof currentUser !== 'undefined' && currentUser) || null;
      if (u && !u.impersonated_by) {
        const own = slugFor(u.tier);
        if (panel && !panel.tiers.includes(u.tier)) { wrongPanel(own); return undefined; }
        // 24 Dec 2026 (NEW-IS-04): keep a screen address (#enquiries ...) when / becomes the panel's own address.
        if (!panel && own && current === '') history.replaceState(null, '', `/${own}${location.hash || ''}`);
      }
      return original.apply(this, arguments);
    };
  }
  // Sign-in page: Show / Hide for the password (26 Oct 2026).
  function wirePasswordToggle() {
    const btn = document.getElementById('li_pw_toggle'); const input = document.getElementById('li_password');
    if (!btn || !input || btn.dataset.wired) return; btn.dataset.wired = '1';
    btn.addEventListener('click', () => {
      const show = input.type === 'password'; input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show'; btn.setAttribute('aria-pressed', String(show)); btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); input.focus();
    });
  }
  const start = () => { titleLogin(); wirePasswordToggle(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
