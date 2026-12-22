/* Friendlier long screens (17 Nov 2026, from the UI sweep). Add-on only: the screens' own code is unchanged.
 *   1. Price list (Setup > Price list & discounts): about 100 machines in one very long table. Now a toolbar above it
 *      - search (code, name, category, HSN), category filter, "N of M machines", and 20 per page with Previous / Next.
 *      Re-applied whenever the table is redrawn (after a save, a price change...).
 *   2. Users and Audit log: one page held both, so "Team & users" ran into hundreds of audit entries. For the Super
 *      Admin's menu, "Team & users" now shows only the users and "Audit log" only the audit trail, each with its title.
 * Loaded after app.js and sh-nav-ui.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------ 1. table tools (search, filter, paging)
  function tableTools({ body, id, noun, filterCol, filterLabel, pageSize = 20 }) {
    const tbody = $(body); if (!tbody || tbody.dataset.ltWired) return;
    tbody.dataset.ltWired = '1';
    const table = tbody.closest('table'); const host = table.closest('div') || table.parentElement;
    const st = { q: '', f: '', page: 1 };
    const bar = document.createElement('div'); bar.className = 'lt-bar'; bar.id = id;
    bar.innerHTML = `<input type="search" class="lt-q" placeholder="Search ${esc(noun)}: code, name, category, HSN…" aria-label="Search ${esc(noun)}">
      <select class="lt-f" aria-label="${esc(filterLabel)}"><option value="">${esc(filterLabel)}: all</option></select>
      <span class="lt-count" aria-live="polite"></span>
      <span class="lt-pages"><button type="button" class="btn btn-ghost btn-sm lt-prev">‹ Previous</button><span class="lt-page"></span><button type="button" class="btn btn-ghost btn-sm lt-next">Next ›</button></span>`;
    host.parentElement.insertBefore(bar, host);
    const rows = () => [...tbody.rows].filter((r) => r.cells.length > 1);
    function apply() {
      const all = rows();
      // category choices from the rows themselves
      const sel = bar.querySelector('.lt-f'); const cats = [...new Set(all.map((r) => (r.cells[filterCol] ? r.cells[filterCol].textContent.trim() : '')).filter((c) => c && c !== '—'))].sort();
      const keep = st.f; sel.innerHTML = `<option value="">${esc(filterLabel)}: all</option>${cats.map((c) => `<option ${c === keep ? 'selected' : ''}>${esc(c)}</option>`).join('')}`;
      if (keep && !cats.includes(keep)) st.f = '';
      const q = st.q.toLowerCase();
      const match = all.filter((r) => (!st.f || (r.cells[filterCol] && r.cells[filterCol].textContent.trim() === st.f)) && (!q || r.textContent.toLowerCase().includes(q)));
      const pages = Math.max(1, Math.ceil(match.length / pageSize)); st.page = Math.min(st.page, pages);
      const from = (st.page - 1) * pageSize; const shown = new Set(match.slice(from, from + pageSize));
      all.forEach((r) => { r.hidden = !shown.has(r); });
      bar.querySelector('.lt-count').textContent = match.length === all.length ? `${all.length} ${noun}` : `${match.length} of ${all.length} ${noun}`;
      bar.querySelector('.lt-page').textContent = pages > 1 ? `Page ${st.page} of ${pages}` : '';
      bar.querySelector('.lt-prev').disabled = st.page <= 1; bar.querySelector('.lt-next').disabled = st.page >= pages;
      bar.querySelector('.lt-pages').hidden = pages <= 1;
      let empty = tbody.querySelector('.lt-empty');
      if (!match.length && all.length) { if (!empty) { empty = tbody.insertRow(); empty.className = 'lt-empty'; const c = empty.insertCell(); c.colSpan = (table.tHead && table.tHead.rows[0] ? table.tHead.rows[0].cells.length : 9); c.textContent = 'Nothing matches the search.'; } } else if (empty) empty.remove();
    }
    bar.querySelector('.lt-q').addEventListener('input', (e) => { st.q = e.target.value.trim(); st.page = 1; apply(); });
    bar.querySelector('.lt-f').addEventListener('change', (e) => { st.f = e.target.value; st.page = 1; apply(); });
    bar.querySelector('.lt-prev').addEventListener('click', () => { st.page -= 1; apply(); table.scrollIntoView({ block: 'nearest' }); });
    bar.querySelector('.lt-next').addEventListener('click', () => { st.page += 1; apply(); table.scrollIntoView({ block: 'nearest' }); });
    // Redraws replace the rows: apply again (ignoring our own "nothing matches" row).
    let busy = false;
    new MutationObserver(() => { if (busy) return; busy = true; requestAnimationFrame(() => { apply(); busy = false; }); }).observe(tbody, { childList: true });
    apply();
  }

  // ------------------------------------------------------------------ 2. users vs audit log
  function usersMode(mode) {
    const view = $('view-users'); const audit = $('auditLogList'); if (!view || !audit) return;
    const auditCard = audit.closest('.card');
    view.dataset.ltMode = mode || '';
    view.querySelectorAll(':scope > *').forEach((el) => {
      if (el.classList.contains('topbar')) return;
      el.classList.toggle('lt-off', (mode === 'users' && el === auditCard) || (mode === 'audit' && el !== auditCard));
    });
    const h1 = view.querySelector(':scope > .topbar h1, :scope > .topbar h2');
    if (h1) { if (!h1.dataset.ltTitle) h1.dataset.ltTitle = h1.textContent; h1.textContent = mode === 'audit' ? 'Audit log' : h1.dataset.ltTitle; }
  }
  function wireUsers() {
    const nav = $('shdNav'); if (!nav || nav.dataset.ltUsers) return;
    nav.dataset.ltUsers = '1';
    nav.addEventListener('click', (e) => {
      const b = e.target.closest('[data-shd-view]'); if (!b) return;
      const v = b.dataset.shdView;
      if (v === 'users') setTimeout(() => usersMode('users'), 0);
      else if (v === 'users>audit') { usersMode('audit'); setTimeout(() => usersMode('audit'), 600); }
    }, true);
  }

  // ------------------------------------------------------------------ 3. "Jump to" bar on the Price list & discounts page
  // The price table started about 2,400px down the page, under the approval, production and payment-term settings.
  function jumpBar() {
    const panel = $('setup-panel-discounts'); if (!panel || $('ltJumpBar')) return;
    const target = (re) => [...panel.querySelectorAll('h3, h4')].find((h) => re.test(h.textContent));
    const links = [['Price list', () => $('ltPriceTools') || target(/Price List Master/i)], ['Discount rules', () => target(/Discount Approval Policies/i)],
      ['Who approves discounts', () => [...document.querySelectorAll('#setup-panel-discounts h3, #setup-panel-discounts h4')].find((h) => /approves a discount/i.test(h.textContent))],
      ['Payment terms', () => target(/Payment Terms/i)]];
    const bar = document.createElement('nav'); bar.id = 'ltJumpBar'; bar.className = 'lt-jump'; bar.setAttribute('aria-label', 'On this page');
    bar.innerHTML = `<span>Jump to:</span>${links.map(([t], i) => `<button type="button" class="lt-jump-btn" data-i="${i}">${esc(t)}</button>`).join('')}`;
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const el = links[Number(b.dataset.i)][1](); if (!el) return;
      const y = el.getBoundingClientRect().top + window.scrollY - 80; window.scrollTo({ top: y, behavior: 'smooth' });
      const focusable = el.querySelector && el.querySelector('input'); if (focusable && b.dataset.i === '0') setTimeout(() => focusable.focus({ preventScroll: true }), 400);
    });
    const header = panel.querySelector('.setup-card-header');
    if (header) header.insertAdjacentElement('afterend', bar); else panel.prepend(bar);
  }

  function start() {
    if ($('priceListMasterBody')) tableTools({ body: 'priceListMasterBody', id: 'ltPriceTools', noun: 'machines', filterCol: 2, filterLabel: 'Category' });
    jumpBar();
    if (document.body.classList.contains('sa-theme')) wireUsers();
  }
  new MutationObserver(() => { if ((!$('ltPriceTools') && $('priceListMasterBody')) || (!$('ltJumpBar') && $('setup-panel-discounts'))) start(); if (document.body.classList.contains('sa-theme') && $('shdNav') && !$('shdNav').dataset.ltUsers) wireUsers(); })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
