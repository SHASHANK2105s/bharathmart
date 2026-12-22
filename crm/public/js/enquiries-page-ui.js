/**
 * Enquiries page (13 Dec 2026, shared by every panel that opens the enquiry list).
 *  - Search: × clears the text at once and restores the list (other filters kept); Enter searches without a page
 *    reload; Escape clears. The list filters the enquiries already loaded for this person, so there is no server
 *    request that could come back late and overwrite a newer search.
 *  - Clear All: search, received dates, status, engineer, source, state, city, product, quick view, "scheduled for
 *    later", "my leads only", export country, dashboard drill-downs and the saved-view choice (saved views are kept).
 *  - Apply Filters, the "Per page" box above the table, the ⋮ actions menu and the icons on the stage tiles.
 * Every filter control keeps its old id, so renderLeads(), saved views and the role scripts work unchanged.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const FIELDS = ['leadStatusFilter', 'leadQuickFilter', 'leadStateFilter', 'leadProductFilter', 'leadSourceFilter', 'leadOwnerSelect', 'leadCityFilter', 'leadExportCountryFilter', 'leadFromDate', 'leadToDate'];
  const render = () => { try { if (typeof leadsCurrentPage !== 'undefined') leadsCurrentPage = 1; } catch (_) { /* older build */ } if (typeof renderLeads === 'function') renderLeads(); };
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

  function syncClear() {
    const q = $('leadSearch'); const x = $('leadSearchClear');
    if (q && x) x.hidden = !q.value;
    const m = $('leadSearchMobile'); if (q && m && m.value !== q.value) m.value = q.value;
  }

  window.leadFiltersActive = function () {
    if (($('leadSearch') || {}).value) return true;
    if (FIELDS.some((id) => $(id) && $(id).value)) return true;
    if (($('showScheduled') || {}).checked || ($('myLeadsOnly') || {}).checked) return true;
    if (window._activeLeadQuickFilter || window._seMachineFilter) return true;
    try { if (leadOwnerDrilldown) return true; } catch (_) { /* not defined */ }
    return false;
  };

  window.clearLeadSearch = function (keepFocus) {
    const q = $('leadSearch'); if (!q) return;
    q.value = ''; const m = $('leadSearchMobile'); if (m) m.value = '';
    syncClear(); render();
    if (keepFocus) q.focus();
  };

  window.clearAllLeadFilters = function () {
    window.__leadBulkReset = true;
    try {
      ['leadSearch', 'leadSearchMobile'].concat(FIELDS).forEach((id) => { const el = $(id); if (el && el.value) { el.value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); } });
      ['showScheduled', 'myLeadsOnly'].forEach((id) => { const el = $(id); if (el && el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); } });
      ['mf_leadStatusFilter', 'mf_leadQuickFilter', 'mf_leadStateFilter', 'mf_leadProductFilter', 'mf_leadSourceFilter', 'mf_leadExportCountryFilter'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
      const mfMine = $('mf_myLeadsOnly'); if (mfMine) mfMine.checked = false;
      const sv = $('svPicker'); if (sv) { sv.value = ''; const del = $('svDelete'); if (del) del.hidden = true; }
      window._activeLeadQuickFilter = null;
      try { leadOwnerDrilldown = null; } catch (_) { /* not defined */ }
      const bar = $('leadOwnerFilterBar'); if (bar) bar.style.display = 'none';
      if (window._seMachineFilter) { window._seMachineFilter = ''; try { sessionStorage.setItem('tp.seMachine', ''); } catch (_) { /* per page */ } if (typeof window.seMachinePaint === 'function') { try { window.seMachinePaint(); } catch (_) { /* not on screen */ } } }
      document.querySelectorAll('#execPipelineRibbon .exec-stage-card').forEach((c) => c.classList.toggle('active', c.getAttribute('data-stage') === ''));
      document.querySelectorAll('#leadMobileStatusChips .smfb-chip').forEach((b) => b.classList.toggle('active', b.dataset.status === ''));
      if (typeof window.updateMobileFilterCountBadge === 'function') { try { window.updateMobileFilterCountBadge(); } catch (_) { /* mobile only */ } }
      if ($('leadToDate')) $('leadToDate').min = '';
      if ($('leadFromDate')) $('leadFromDate').max = '';
    } finally { window.__leadBulkReset = false; }
    syncClear(); render();
  };

  // ⋮ menu: fixed position so the scrolling table never clips it; closes on outside click, Escape or scroll.
  function closeMenus() {
    document.querySelectorAll('.enq-menu.is-open').forEach((m) => { m.classList.remove('is-open'); m.hidden = true; const b = m.previousElementSibling; if (b) b.setAttribute('aria-expanded', 'false'); });
  }
  window.enqToggleMenu = function (btn, ev) {
    if (ev) ev.stopPropagation();
    const menu = btn.nextElementSibling; if (!menu) return;
    const open = menu.classList.contains('is-open'); closeMenus(); if (open) return;
    menu.hidden = false; menu.classList.add('is-open'); btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect(); const w = menu.offsetWidth || 200; const h = menu.offsetHeight || 120;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
    menu.style.top = `${r.bottom + 4 + h > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
    const first = menu.querySelector('button'); if (first) first.focus();
  };
  document.addEventListener('click', (e) => { if (!e.target.closest('.enq-menu')) closeMenus(); else if (e.target.closest('.enq-menu button')) setTimeout(closeMenus, 0); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
  window.addEventListener('scroll', closeMenus, true);
  window.addEventListener('resize', closeMenus);

  // Stage tiles: an icon in a soft circle beside the text.
  const TILE = {
    '': ['blue', '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2c2.6.1 4.6 1.7 5.1 4.8"/>'],
    new: ['green', '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'],
    assigned: ['blue', '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'],
    not_called: ['violet', '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>'],
    contacted: ['green', '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/><path d="m14 6 2 2 4-4"/>'],
    quoted: ['violet', '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>'],
    won: ['amber', '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'],
  };
  function decorate() {
    document.querySelectorAll('#execPipelineRibbon .exec-stage-card').forEach((c) => {
      if (c.querySelector('.epr-ico')) return;
      const key = c.hasAttribute('data-stage') ? c.getAttribute('data-stage') : c.getAttribute('data-quick-stage');
      const t = TILE[key]; if (!t) return;
      const txt = document.createElement('div'); txt.className = 'epr-txt';
      [...c.children].forEach((ch) => txt.appendChild(ch));
      const ico = document.createElement('div'); ico.className = `epr-ico epr-${t[0]}`; ico.innerHTML = svg(t[1]);
      c.appendChild(ico); c.appendChild(txt);
      c.setAttribute('role', 'button'); c.tabIndex = 0;
      c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } });
    });
    const imp = $('importLeadsBtn'); if (imp && !imp.querySelector('svg')) imp.insertAdjacentHTML('afterbegin', svg('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'));
    const nb = $('newEnquiryBtn2'); if (nb && !nb.querySelector('svg')) { nb.textContent = 'New Enquiry'; nb.insertAdjacentHTML('afterbegin', svg('<path d="M12 5v14M5 12h14"/>')); }
  }

  function wire() {
    const q = $('leadSearch'); if (!q || q.dataset.enqWired) return Boolean(q);
    q.dataset.enqWired = '1';
    q.addEventListener('input', syncClear);
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); syncClear(); render(); }
      else if (e.key === 'Escape' && q.value) { e.preventDefault(); window.clearLeadSearch(true); }
    });
    q.addEventListener('search', syncClear); // the browser's own clear (when shown)
    const x = $('leadSearchClear'); if (x) x.addEventListener('click', () => window.clearLeadSearch(true));
    const all = $('leadClearAll'); if (all) all.addEventListener('click', () => window.clearAllLeadFilters());
    const ap = $('leadApplyFilters'); if (ap) ap.addEventListener('click', () => { syncClear(); render(); });
    const per = $('leadsPerPageTop'); if (per) per.addEventListener('change', () => { if (typeof window.changeLeadsPageSize === 'function') window.changeLeadsPageSize(Number(per.value) || 25); });
    const f = $('leadFromDate'); const t = $('leadToDate');
    if (f && t) { f.addEventListener('change', () => { t.min = f.value || ''; }); t.addEventListener('change', () => { f.max = t.value || ''; }); }
    const m = $('leadSearchMobile');
    if (m) { m.type = 'search'; m.setAttribute('aria-label', 'Search enquiries'); m.placeholder = 'Search customer, company, phone or ID'; m.addEventListener('search', () => { if (typeof window.syncLeadMobileSearch === 'function') window.syncLeadMobileSearch(m.value); syncClear(); }); }
    // Values set by other screens (dashboard links, notifications, saved views) also update the × button.
    const sv = $('svPicker'); if (sv) sv.addEventListener('change', () => setTimeout(syncClear, 0));
    decorate(); syncClear();
    return true;
  }
  function start() {
    if (wire()) { setInterval(syncClear, 1500); return; }
    let n = 0; const t = setInterval(() => { if (wire() || ++n > 40) { clearInterval(t); setInterval(syncClear, 1500); } }, 250);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
