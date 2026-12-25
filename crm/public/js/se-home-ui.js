/* Sales Engineer Home in a widget layout (owner, 30 Oct 2026):
 *   welcome bar (greeting, date, refresh) -> compact KPI strip ->
 *   four "My" widgets: Today's Calls, Enquiries, Quotations, Orders ->
 *   two tables: My Open Tasks | My Visits -> Monthly Progress.
 * The existing blocks (KPIs, Today's Priorities, recent enquiries / quotations / orders, progress) are moved into the new
 * layout as they are, so their data, ids and behaviour do not change; "My Today's Calls" and "My Visits" are new and
 * read the same data as My Day and Visits. Loaded after app.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const fmtTime = (ts) => { const n = Number(ts); return n ? new Date(n).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : ''; };
  const VISIT_STATUS = { scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };

  function card(id, title, viewAll) {
    const c = document.createElement('div'); c.className = 'se-bottom-card seh-card'; c.id = id;
    c.innerHTML = `<div class="se-card-header-bar"><h4 class="se-card-title">${esc(title)} <span class="seh-count" data-count></span></h4>
      ${viewAll ? `<button type="button" class="se-card-action-link seh-viewall" data-go="${esc(viewAll)}">View All &rarr;</button>` : ''}</div><div class="seh-body"></div>`;
    const go = c.querySelector('[data-go]'); if (go) go.onclick = () => { const b = document.querySelector(`#seNavList .nav-item[data-view="${viewAll}"]`); if (b) b.click(); };
    return c;
  }
  const retitle = (bodyId, title) => {
    const body = $(bodyId); const cardEl = body && body.closest('.se-bottom-card, .se-priorities-card, .se-progress-card');
    const h = cardEl && cardEl.querySelector('.se-card-title'); if (h && h.dataset.sehTitle !== title) { h.textContent = title; h.dataset.sehTitle = title; }
    if (cardEl) cardEl.classList.add('seh-card');
    return cardEl;
  };

  // ---------------------------------------------------------------- layout (once)
  function layout() {
    const root = $('salesmanDashboardView'); if (!root || root.dataset.sehLayout) return !!root;
    const banner = root.querySelector('.se-dash-banner'); const kpis = root.querySelector('.se-kpi-cards-grid');
    const middle = root.querySelector('.se-middle-grid'); const bottom = root.querySelector('.se-bottom-activity-grid');
    if (!banner || !kpis || !middle || !bottom) return false;
    root.dataset.sehLayout = '1'; root.classList.add('seh-home');
    // Welcome bar: initials tile and a refresh button; the quote card is dropped from view.
    const greet = banner.querySelector('.se-banner-greeting');
    if (greet && !$('sehInitials')) {
      const tile = document.createElement('div'); tile.id = 'sehInitials'; tile.className = 'seh-initials'; tile.setAttribute('aria-hidden', 'true');
      greet.insertBefore(tile, greet.firstChild);
    }
    if (!$('sehRefresh')) {
      const r = document.createElement('button'); r.type = 'button'; r.id = 'sehRefresh'; r.className = 'seh-refresh'; r.title = 'Refresh'; r.setAttribute('aria-label', 'Refresh the home page');
      r.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
      r.onclick = async () => { r.classList.add('spin'); try { if (typeof loadAll === 'function') await loadAll(); } catch (_) { /* toast shown by app */ } r.classList.remove('spin'); render(true); };
      banner.appendChild(r);
    }
    // Four widgets.
    const widgets = document.createElement('div'); widgets.className = 'seh-widgets';
    const calls = card('sehCallsCard', "My Today's Calls", 'tasks');
    widgets.appendChild(calls);
    const leadsCard = retitle('seBottomRecentLeadsBody', 'My Enquiries');
    const quotesCard = retitle('seBottomRecentQuotesBody', 'My Quotations');
    const ordersCard = retitle('seBottomRecentOrdersBody', 'My Orders');
    [leadsCard, quotesCard, ordersCard].forEach((c) => { if (c) widgets.appendChild(c); });
    // Two tables.
    const two = document.createElement('div'); two.className = 'seh-two';
    const tasks = retitle('sePrioritiesTableBody', 'My Open Tasks');
    const visits = card('sehVisitsCard', 'My Visits', 'attendance');
    visits.querySelector('[data-go]').onclick = () => { const b = $('seNavVisits'); if (b) b.click(); };
    if (tasks) two.appendChild(tasks); two.appendChild(visits);
    const progress = middle.querySelector('.se-progress-card');
    kpis.insertAdjacentElement('afterend', widgets);
    widgets.insertAdjacentElement('afterend', two);
    if (progress) { progress.classList.add('seh-progress'); two.insertAdjacentElement('afterend', progress); }
    middle.hidden = true; bottom.hidden = true; // now empty
    return true;
  }

  // ---------------------------------------------------------------- new widgets
  function renderCalls() {
    const body = $('sehCallsCard') && $('sehCallsCard').querySelector('.seh-body'); if (!body) return;
    const today = typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10);
    const items = (typeof buildMyDayItems === 'function' ? buildMyDayItems() : [])
      .filter((t) => (typeof isTaskActive !== 'function' || isTaskActive(t)) && t.due_date && t.due_date <= today && (t._kind === 'callback' || t._kind === 'newlead' || /call/i.test(String(t.type || ''))))
      .sort((a, b) => { if (typeof window.taskRank !== 'function') return (Number(a.due_at) || 0) - (Number(b.due_at) || 0); const ra = window.taskRank(a); const rb = window.taskRank(b); return ra[0] - rb[0] || ra[1] - rb[1]; });
    $('sehCallsCard').querySelector('[data-count]').textContent = items.length ? `(${items.length})` : '';
    if (!items.length) { body.innerHTML = '<p class="seh-empty">No calls due today.</p>'; return; }
    body.innerHTML = `<ul class="seh-list">${items.slice(0, 8).map((t) => {
      const overdue = t.due_date < today;
      return `<li><div class="seh-li-main"><b>${esc(t.lead_name || t.lead_id || 'Customer')}</b>
        <span>${esc(t._kind === 'newlead' ? 'New enquiry' : (t.type || 'Call'))}${t.due_at ? ` · ${esc(fmtTime(t.due_at))}` : ''}${overdue ? ' · <em class="seh-late">overdue</em>' : ''}</span></div>
        ${t.lead_id && typeof window.canUseQuickCall === 'function' && window.canUseQuickCall() ? `<button type="button" class="seh-mini" data-log="${esc(t.lead_id)}">Open</button>` : ''}</li>`;
    }).join('')}</ul>`;
    body.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => window.openQuickCall(b.dataset.log); });
  }

  let visitsAt = 0; let visitsCache = [];
  async function renderVisits(force) {
    const body = $('sehVisitsCard') && $('sehVisitsCard').querySelector('.seh-body'); if (!body) return;
    if (force || Date.now() - visitsAt > 60000) {
      try { const r = await api('/hrms/visits'); visitsCache = (r && r.visits) || []; visitsAt = Date.now(); } catch (_) { /* keep last list */ }
    }
    const today = typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10);
    const list = visitsCache.filter((v) => v.status !== 'cancelled' && (v.status !== 'completed' || String(v.scheduled_date) >= today))
      .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date)));
    $('sehVisitsCard').querySelector('[data-count]').textContent = list.length ? `(${list.length})` : '';
    if (!list.length) { body.innerHTML = '<p class="seh-empty">No visits planned. Book one from a customer (Sales tab, “Book a visit”) or Visits.</p>'; return; }
    body.innerHTML = `<div class="se-table-container"><table class="se-dashboard-table"><thead><tr><th>Customer</th><th>Purpose</th><th>Date</th><th>Status</th></tr></thead><tbody>
      ${list.slice(0, 10).map((v) => `<tr><td><b>${esc(v.customer_name || v.item || v.lead_id || '')}</b></td><td>${esc(v.purpose || '')}</td>
        <td>${esc(String(v.scheduled_date || '').split('-').reverse().join('/'))}${v.scheduled_date === today ? ' <span class="seh-today">today</span>' : ''}</td>
        <td><span class="seh-status s-${esc(v.status || '')}">${esc(VISIT_STATUS[v.status] || v.status || '')}</span></td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function initials() {
    const u = (typeof currentUser !== 'undefined' && currentUser) || null; const el = $('sehInitials'); if (!el || !u) return;
    el.textContent = String(u.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'SE';
  }

  function counts() {
    // Widget counts from the rows the app rendered.
    [['seBottomRecentLeadsBody'], ['seBottomRecentQuotesBody'], ['seBottomRecentOrdersBody'], ['sePrioritiesTableBody']].forEach(([id]) => {
      const body = $(id); const c = body && body.closest('.seh-card'); if (!c) return;
      const n = body.querySelectorAll('tr:not(:has(.se-empty-cell)):not(:has(td[colspan]))').length;
      let badge = c.querySelector('.se-card-title [data-count]');
      if (!badge) { badge = document.createElement('span'); badge.className = 'seh-count'; badge.setAttribute('data-count', ''); c.querySelector('.se-card-title').appendChild(badge); }
      badge.textContent = n ? ` (${n})` : '';
    });
  }

  let t = null;
  function render(force) {
    // Nothing to load before someone has signed in (the sign-in page used to request /api/hrms/visits and get 401).
    if (typeof currentUser === 'undefined' || !currentUser) return;
    if (['dealer', 'dealer_partner'].includes(currentUser.tier)) return; // dealer portal (spec 2.18): no internal home screen
    if (!layout()) return;
    initials(); renderCalls(); counts(); renderVisits(force);
    if (typeof window.renderSePipeline === 'function') window.renderSePipeline(force);
  }
  function schedule() { clearTimeout(t); t = setTimeout(() => render(false), 120); }

  function start() {
    const root = $('salesmanDashboardView'); if (!root) return;
    layout();
    // Re-render the new widgets whenever the app re-renders the dashboard data.
    // Our own widgets and counters are ignored, so updating them does not trigger another render.
    const own = (n) => { const el = n && (n.nodeType === 1 ? n : n.parentElement); return !!(el && el.closest && el.closest('#sehCallsCard, #sehVisitsCard, #sePipelineStrip, [data-count], #sehInitials')); };
    new MutationObserver((recs) => { if (recs.some((r) => !own(r.target))) schedule(); }).observe(root, { childList: true, subtree: true, characterData: true });
    const dash = $('view-dashboard'); if (dash) new MutationObserver(() => { if (dash.classList.contains('active')) schedule(); }).observe(dash, { attributes: true, attributeFilter: ['class'] });
    schedule();
  }
  window.renderSeHome = () => render(true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
