/* Phone menu for the Super Admin and the Sales Engineer (17 Nov 2026, found by the phone-width UI sweep).
 *   Super Admin: the grouped menu (26 items, 6 groups) was squeezed into the 56px bottom bar - headings showed as
 *                letters and a group's items sat on top of each other.
 *   Sales Engineer: the 9 items ran into each other ("Quotations Proforma invoices Orders & p...").
 * Now, like most phone apps: the bar shows the four daily items and a Menu button; Menu opens the whole menu as a
 * full-screen list; choosing an item closes it. Desktop is unchanged. Styles: public/css/sa-command.css (Super Admin)
 * and public/css/se-simple.css (Sales Engineer), both under max-width: 768px. Loaded after sh-nav-ui.js. */
(function () {
  'use strict';
  const PANELS = [
    // 10 Dec 2026: the Super Admin menu is now the Control Centre menu (sa-console-ui.js), whose items carry data-sac.
    { body: 'sa-theme', nav: '#shdNav', item: '[data-sac]', key: 'sac', primary: ['overview', 'panels', 'employees', 'audit'] },
    { body: 'se-workspace', nav: '#seNavList', item: '.nav-item[data-view]', key: 'view', primary: ['dashboard', 'tasks', 'enquiries', 'quotations'] },
    { body: 'hr-workspace', nav: '#shdNav', item: '[data-shd-view]', key: 'shdView', primary: ['dashboard', 'hrpanel', 'attendance', 'alerts'] },
  ];
  const ICON_MENU = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const panel = () => PANELS.find((p) => document.body.classList.contains(p.body) && document.querySelector(p.nav) && getComputedStyle(document.querySelector(p.nav)).display !== 'none');

  function setOpen(open) {
    document.body.classList.toggle('sa-mob-open', open);
    const b = document.getElementById('saMobMenuBtn'); if (!b) return;
    b.setAttribute('aria-expanded', String(open));
    b.innerHTML = `${open ? ICON_CLOSE : ICON_MENU}<span>${open ? 'Close' : 'Menu'}</span>`;
    const p = panel(); if (open && p) document.querySelector(p.nav).scrollTop = 0;
  }
  function markActive() {
    const b = document.getElementById('saMobMenuBtn'); const p = panel(); if (!b || !p) return;
    const active = document.querySelector(`${p.nav} ${p.item}.active`);
    b.classList.toggle('active', !!active && !active.classList.contains('sa-mob-primary'));
  }
  function setup() {
    const p = panel(); if (!p) return;
    const n = document.querySelector(p.nav);
    n.querySelectorAll(p.item).forEach((x) => x.classList.toggle('sa-mob-primary', p.primary.includes(x.dataset[p.key])));
    if (!n.dataset.saMob) {
      n.dataset.saMob = '1';
      n.addEventListener('click', (e) => { if (e.target.closest(p.item)) { setOpen(false); setTimeout(markActive, 0); } });
    }
    let b = document.getElementById('saMobMenuBtn');
    const rail = n.closest('.slds-nav-rail') || n.parentElement || document.body;
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = 'saMobMenuBtn'; b.className = 'sa-mob-menu-btn';
      b.setAttribute('aria-label', 'All menu items');
      b.addEventListener('click', () => setOpen(!document.body.classList.contains('sa-mob-open')));
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('sa-mob-open')) setOpen(false); });
    }
    // Inside the menu bar itself (it sits on its own top layer), right after the menu.
    if (b.parentElement !== rail) rail.appendChild(b);
    b.setAttribute('aria-controls', n.id);
    setOpen(document.body.classList.contains('sa-mob-open'));
    markActive();
  }
  // Menus are (re)drawn after sign-in and when the role's rights load; mark them again whenever that happens.
  new MutationObserver(() => {
    const p = panel(); if (!p) return;
    const n = document.querySelector(p.nav);
    // 10 Dec 2026: re-run setup only when a primary item is still unmarked. The old test (no .sa-mob-primary at all)
    // looped for ever when a menu had none of the primary keys: setup changes classes, which fires this observer again.
    const unmarked = [...n.querySelectorAll(p.item)].some((x) => p.primary.includes(x.dataset[p.key]) && !x.classList.contains('sa-mob-primary'));
    if (!n.dataset.saMob || !document.getElementById('saMobMenuBtn') || unmarked) setup();
    markActive();
  // 'style' too: the Sales Engineer menu is shown by clearing its inline display:none.
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
