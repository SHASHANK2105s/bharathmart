/* Super Admin guidance (spec 2.1, 25 Oct 2026): the master administrator account is for configuration and exceptions;
 * routine work should use a separate everyday account. A dismissible notice shows only for the master account
 * (admin@technopac.com); the dismissal lasts for the browser session. Other users see nothing. Loaded after app.js. */
(function () {
  'use strict';
  const MASTER = 'admin@technopac.com';
  function show() {
    const u = typeof currentUser !== 'undefined' ? currentUser : null;
    const old = document.getElementById('saMasterNote');
    if (!u || String(u.email || '').toLowerCase() !== MASTER) { if (old) old.remove(); return; }
    let dismissed = false; try { dismissed = sessionStorage.getItem('saMasterNoteDismissed') === '1'; } catch (_) { dismissed = false; }
    if (dismissed || old) return;
    const main = document.querySelector('main') || document.querySelector('.main'); if (!main) return;
    const n = document.createElement('div'); n.id = 'saMasterNote'; n.setAttribute('role', 'note');
    n.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:space-between;margin:0 0 12px;padding:8px 12px;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12.5px;border:1px solid #fde68a;';
    n.innerHTML = '<span>You are signed in with the <b>master administrator</b> account. Use it for configuration and exceptional approvals only; use a separate everyday account for routine work. Every sensitive change here is logged.</span><button type="button" class="btn btn-ghost btn-xs" id="saMasterNoteClose" aria-label="Dismiss">Dismiss</button>';
    main.insertBefore(n, main.firstChild);
    document.getElementById('saMasterNoteClose').onclick = () => { try { sessionStorage.setItem('saMasterNoteDismissed', '1'); } catch (_) { /* ignore */ } n.remove(); };
  }
  const orig = window.showApp;
  if (typeof orig === 'function' && !orig.__sa) { window.showApp = function () { const r = orig.apply(this, arguments); try { setTimeout(show, 0); } catch (_) { /* never block */ } return r; }; window.showApp.__sa = true; }
  if (document.readyState !== 'loading') show(); else document.addEventListener('DOMContentLoaded', show);
})();
