/**
 * Saved views on the enquiry list (7 Nov 2026, routes/saved-views.js). A "Saved views" picker on the filter bar:
 * choose a view to apply its filters, "Save view" stores the current filters under a name, "Delete" removes it.
 * Applying sets the existing filter controls and fires their own input / change events, so the list filters exactly
 * as if the user had set them by hand.
 */
(function () {
  'use strict';
  const SCREEN = 'leads';
  const CONTROLS = [
    ['search', 'leadSearch', 'value'], ['status', 'leadStatusFilter', 'value'], ['quick', 'leadQuickFilter', 'value'],
    ['state', 'leadStateFilter', 'value'], ['product', 'leadProductFilter', 'value'], ['source', 'leadSourceFilter', 'value'],
    ['mine', 'myLeadsOnly', 'checked'], ['scheduled', 'showScheduled', 'checked'],
    // 13 Dec 2026 filter card: engineer, city and received dates (older views without them still apply).
    ['owner', 'leadOwnerSelect', 'value'], ['city', 'leadCityFilter', 'value'], ['from', 'leadFromDate', 'value'], ['to', 'leadToDate', 'value'],
  ];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let views = [];

  function current() {
    const f = {};
    for (const [key, id, prop] of CONTROLS) { const el = $(id); if (el) f[key] = el[prop]; }
    return f;
  }
  function apply(f) {
    for (const [key, id, prop] of CONTROLS) {
      const el = $(id); if (!el || !(key in f)) continue;
      if (prop === 'checked') { if (el.checked !== Boolean(f[key])) { el.checked = Boolean(f[key]); el.dispatchEvent(new Event('change', { bubbles: true })); } }
      else if (el.tagName === 'SELECT' && f[key] && ![...el.options].some((o) => o.value === f[key])) continue; // an option no longer offered
      else if (el.value !== String(f[key] || '')) { el.value = String(f[key] || ''); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }
    }
  }
  const tell = (msg, kind) => { if (typeof toast === 'function') toast(msg, kind || 'ok'); };

  function render() {
    const sel = $('svPicker'); if (!sel) return;
    sel.innerHTML = `<option value="">Select view${views.length ? ` (${views.length})` : ''}</option>${views.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}`;
    $('svDelete').hidden = true;
  }
  // Waits for the sign-in (17 Nov 2026 crawl: it was asked on the sign-in page and refused with 401).
  let waits = 0;
  async function load() {
    if (typeof currentUser === 'undefined' || !currentUser) { if (++waits < 600) setTimeout(load, 1000); return; }
    if (['dealer', 'dealer_partner'].includes(currentUser.tier)) return; // dealer portal: no internal saved views (spec 2.18)
    if (currentUser.tier === 'crm_admin') return; // 19 Dec 2026 (X2): saved enquiry views are business data, not for IT
    try { const r = await api(`/saved-views?screen=${SCREEN}`); views = r.views || []; } catch (_) { views = []; }
    render();
  }

  function mount() {
    // 13 Dec 2026: on the filter card's last row (beside "Show follow-ups scheduled for later"), which every role sees.
    // Older layout: the search row. (The search box now sits in its own wrapper, so parentElement is not the row.)
    const bar = document.querySelector('#leadsDesktopFilters .enq-row-actions') || ($('leadSearch') && $('leadSearch').closest('.toolbar'));
    if (!bar || $('svPicker')) return Boolean(bar);
    const wrap = document.createElement('span');
    wrap.className = 'sv-wrap';
    wrap.innerHTML = `<label class="sv-label" for="svPicker">Saved views</label><select id="svPicker" aria-label="Saved views"></select>
      <button type="button" class="btn btn-ghost btn-sm" id="svSave" title="Save the current filters as a view"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>Save view</button>
      <button type="button" class="btn btn-ghost btn-sm" id="svDelete" hidden>Delete view</button>`;
    const spacer = bar.querySelector('.spacer');
    if (spacer) bar.insertBefore(wrap, spacer); else bar.appendChild(wrap);
    $('svPicker').onchange = () => {
      const v = views.find((x) => String(x.id) === $('svPicker').value);
      $('svDelete').hidden = !v;
      if (v) { apply(v.filters); tell(`View "${v.name}" applied`); }
    };
    $('svSave').onclick = async () => {
      const chosen = views.find((x) => String(x.id) === $('svPicker').value);
      const name = window.prompt('Name for this view (for example "Karnataka quoted")', chosen ? chosen.name : '');
      if (name === null) return;
      if (!name.trim()) return tell('Give the view a name.', 'error');
      try {
        const saved = await api('/saved-views', { method: 'POST', body: { screen: SCREEN, name: name.trim(), filters: current() } });
        await load(); $('svPicker').value = String(saved.id); $('svDelete').hidden = false;
        tell(`View "${saved.name}" saved`);
      } catch (e) { tell(e.message || 'Could not save the view.', 'error'); }
    };
    $('svDelete').onclick = async () => {
      const v = views.find((x) => String(x.id) === $('svPicker').value); if (!v) return;
      if (!window.confirm(`Delete the view "${v.name}"?`)) return;
      try { await api(`/saved-views/${v.id}`, { method: 'DELETE' }); await load(); tell(`View "${v.name}" deleted`); }
      catch (e) { tell(e.message || 'Could not delete the view.', 'error'); }
    };
    load();
    return true;
  }

  function start() {
    if (mount()) return;
    let tries = 0;
    const t = setInterval(() => { if (mount() || ++tries > 60) clearInterval(t); }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.savedViews = { current, apply, load };
})();
