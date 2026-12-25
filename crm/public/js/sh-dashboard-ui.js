/* State Head home dashboard (23 Oct 2026, from the owner's mockup). Renders GET /api/state-head/dashboard into the
 * State Panel view for State Heads (other roles keep the existing State Panel). Monitoring only: no calling controls.
 * Loaded after app.js and state-head-ui.js; uses api(), escapeHtml(), goToEnquiries(), openLeadActions(),
 * openQuoteDocuments(); Chart.js is global. Pipeline colours: validated categorical slots 1-6 in fixed order. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // State Heads, Branch Heads and Sales Managers share these screens; the server narrows each to their branch / team.
  const isStateHead = () => { const u = me(); return !!u && ['state_head', 'branch_head', 'sales_manager'].includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const SLOT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#98a2b3'];
  const INK_SOFT = '#5b6475'; const GRID = 'rgba(15, 27, 45, 0.07)';
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
  const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const fmtMs = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtMsTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  let state = { preset: 'mtd', from: '', to: '', state: '' };
  let last = null; let loading = false; const charts = {};

  /* ---------------------------------------------------------------- icons (24px, stroke) */
  const P = {
    enquiry: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15h6"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
    quote: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
    bars: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    rupee: '<path d="M6 3h12"/><path d="M6 8h12"/><path d="m6 13 8.5 8"/><path d="M6 13h3"/><path d="M9 13c6.667 0 6.667-10 0-10"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    headset: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
  };
  const icon = (name, size = 20) => `<svg class="shd-ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;

  /* ---------------------------------------------------------------- period */
  function rangeFor(preset) {
    const t = istToday(); const back = (n) => new Date(Date.parse(`${t}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
    if (preset === 'mtd') return { from: `${t.slice(0, 7)}-01`, to: t, label: 'This Month (MTD)' };
    if (preset === '30d') return { from: back(29), to: t, label: 'Last 30 days' };
    if (preset === 'lm') { const d = new Date(Date.parse(`${t.slice(0, 7)}-01T00:00:00Z`) - 86400000); const e = d.toISOString().slice(0, 10); return { from: `${e.slice(0, 7)}-01`, to: e, label: 'Last month' }; }
    if (preset === 'qtd') { const m = Number(t.slice(5, 7)); const qm = String(m - ((m - 1) % 3)).padStart(2, '0'); return { from: `${t.slice(0, 4)}-${qm}-01`, to: t, label: 'This quarter' }; }
    return { from: state.from, to: state.to, label: 'Custom' };
  }
  const PRESETS = [['mtd', 'This Month (MTD)'], ['30d', 'Last 30 days'], ['lm', 'Last month'], ['qtd', 'This quarter'], ['custom', 'Custom range']];

  /* ---------------------------------------------------------------- shell */
  function root() {
    const view = document.getElementById('view-statepanel'); if (!view) return null;
    let r = document.getElementById('shDashRoot');
    if (!r) { r = document.createElement('div'); r.id = 'shDashRoot'; r.className = 'shd-root'; view.insertBefore(r, view.firstChild); }
    view.classList.add('shd-on');
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="shd-head">
        <div><h1 id="shdTitle">State Head Dashboard</h1><p class="shd-sub">Monitor sales, team performance and customer activity in your area.</p></div>
        <div class="shd-head-controls">
          <div class="shd-range">
            <button type="button" class="shd-select" id="shdRangeBtn" aria-haspopup="true" aria-expanded="false">${icon('calendar', 18)}<span id="shdRangeLabel">This month</span>${icon('chevron', 16)}</button>
            <div class="shd-pop" id="shdRangePop" hidden role="dialog" aria-label="Choose period">
              ${PRESETS.map(([k, l]) => `<button type="button" class="shd-pop-opt" data-preset="${k}">${l}</button>`).join('')}
              <div class="shd-pop-custom" id="shdCustom" hidden>
                <label>From <input type="date" id="shdFrom"></label><label>To <input type="date" id="shdTo"></label>
                <button type="button" class="btn btn-primary btn-sm" id="shdApply">Apply</button>
              </div>
            </div>
          </div>
          <label class="shd-state-wrap"><span class="sr-only">State</span><select class="shd-select" id="shdState" aria-label="State"></select></label>
        </div>
      </header>
      <div id="shdStatus" role="status" aria-live="polite"></div>
      <div id="shdBody"></div>`;
    const pop = document.getElementById('shdRangePop'); const btn = document.getElementById('shdRangeBtn');
    btn.onclick = () => { const open = pop.hidden; pop.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); };
    document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    pop.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.preset === 'custom') { document.getElementById('shdCustom').hidden = false; return; }
      state.preset = b.dataset.preset; pop.hidden = true; load();
    }));
    document.getElementById('shdApply').onclick = () => {
      const f = document.getElementById('shdFrom').value; const t = document.getElementById('shdTo').value;
      if (!f || !t || f > t) { msg('Choose a start date on or before the end date.', 'warn'); return; }
      state = { ...state, preset: 'custom', from: f, to: t }; pop.hidden = true; load();
    };
    document.getElementById('shdState').onchange = (e) => { state.state = e.target.value; load(); };
  }
  function msg(t, tone) { const el = document.getElementById('shdStatus'); if (!el) return; el.className = t ? `shd-status shd-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  /* ---------------------------------------------------------------- load */
  async function load() {
    if (loading) return; loading = true;
    const r = rangeFor(state.preset);
    const qs = new URLSearchParams({ from: r.from, to: r.to }); if (state.state) qs.set('state', state.state);
    const body = document.getElementById('shdBody');
    if (!last) body.innerHTML = `<div class="shd-kpis">${'<div class="shd-kpi shd-skel"></div>'.repeat(6)}</div>`;
    body.setAttribute('aria-busy', 'true'); msg('Loading…');
    try { const data = await api(`/state-head/dashboard?${qs}`); last = data; msg(''); render(data, r); }
    catch (e) {
      msg(e.status === 403 ? 'You do not have permission to view this dashboard.' : `Could not load the dashboard: ${e.message || 'error'}.`, 'error');
      if (!last) body.innerHTML = '<div class="card shd-empty">The dashboard is unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="shdRetry">Try again</button></div>';
      document.getElementById('shdRetry')?.addEventListener('click', load);
    } finally { loading = false; body.removeAttribute('aria-busy'); }
  }

  /* ---------------------------------------------------------------- pieces */
  function delta(cur, prev, { goodWhenUp = true, suffix = 'vs previous period' } = {}) {
    cur = Number(cur) || 0; prev = Number(prev);
    if (!Number.isFinite(prev)) return '';
    if (cur === prev) return `<span class="shd-delta shd-flat">No change ${suffix}</span>`;
    if (prev === 0) return `<span class="shd-delta ${goodWhenUp ? 'shd-good' : 'shd-bad'}"><span aria-hidden="true">▲</span> New <span class="shd-delta-sub">${suffix}</span></span>`;
    const p = Math.round(((cur - prev) / prev) * 100); const up = cur > prev; const good = goodWhenUp ? up : !up;
    return `<span class="shd-delta ${good ? 'shd-good' : 'shd-bad'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> ${up ? '+' : ''}${p}% <span class="shd-delta-sub">${suffix}</span></span>`;
  }
  function kpi(tone, ic, label, value, foot, extraCls = '', goKey = '') {
    return `<div class="shd-kpi ${extraCls}${goKey ? ' shd-kpi-go' : ''}" ${goKey ? `role="button" tabindex="0" data-kgo="${goKey}" title="Open the records"` : 'role="group"'} aria-label="${esc(String(label).replace(/<[^>]+>/g, ' '))}"><div class="shd-kpi-ic shd-t-${tone}">${icon(ic, 24)}</div>
      <div class="shd-kpi-main"><div class="shd-kpi-label">${label}</div><div class="shd-kpi-value">${value}</div><div class="shd-kpi-foot">${foot}</div></div></div>`;
  }
  const bar = (p, cls = '') => `<div class="shd-bar ${cls}" role="presentation"><span style="width:${Math.max(0, Math.min(100, Number(p) || 0))}%"></span></div>`;
  function card(id, ic, tone, title, body, { actions = '', cls = '' } = {}) {
    return `<section class="card shd-card ${cls}" aria-labelledby="${id}"><header class="shd-card-head"><h2 id="${id}"><span class="shd-card-ic shd-t-${tone}">${icon(ic, 18)}</span>${esc(title)}</h2><div class="shd-card-actions">${actions}</div></header>${body}</section>`;
  }
  const viewAll = (key, label = 'View All') => `<button type="button" class="shd-viewall" data-go="${key}">${label}</button>`;
  const periodSelect = (id) => `<select class="shd-mini-select" id="${id}" aria-label="Period">${PRESETS.filter(([k]) => k !== 'custom').map(([k, l]) => `<option value="${k}" ${state.preset === k ? 'selected' : ''}>${l}</option>`).join('')}${state.preset === 'custom' ? '<option value="custom" selected>Custom range</option>' : ''}</select>`;
  const empty = (t) => `<div class="shd-empty">${esc(t)}</div>`;
  const table = (head, rows, cls = '') => `<div class="shd-table-wrap"><table class="shd-table ${cls}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;

  /* ---------------------------------------------------------------- render */
  // 3 Dec 2026 (owner's State Head requirements): Branch Performance per BRANCH - enquiries, pending, quotations, orders,
  // sales vs the month's target, overdue follow-ups and the Branch Head; the State Head can ask that Branch Head for an
  // update (Supervision). Customer-city figures are the separate Customer City Sales Report.
  function branchTable(d) {
    const rows = (d.branches || []); if (!rows.length) return '';
    const canAsk = typeof window.shxOpen === 'function' && typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'state_head';
    const pctTxt = (b) => (b.target_pct === null || b.target_pct === undefined ? '<span class="shd-muted">no target</span>' : `${num(b.target_pct)}%`);
    const head = ['Branch', 'Branch Head', 'Enquiries', 'Pending', 'Quotations', 'Orders won', 'Sales (month)', 'Target (month)', 'Achieved', '<abbr title="Overdue follow-ups">Overdue</abbr>'].concat(canAsk ? ['Action'] : []);
    const body = rows.map((b) => `<tr><th scope="row">${esc(b.name)}</th><td>${b.branch_head ? esc(b.branch_head) : '<span class="shd-muted">not set</span>'}</td><td>${num(b.enquiries)}</td><td>${num(b.pending_enquiries)}</td><td>${num(b.quotations)}</td><td>${num(b.orders)}</td><td>${esc(inr(b.sales_achieved))}</td><td>${b.sales_target ? esc(inr(b.sales_target)) : '<span class="shd-muted">—</span>'}</td><td>${pctTxt(b)}</td><td${b.overdue_followups ? ' class="shd-red"' : ''}>${num(b.overdue_followups)}</td>${canAsk ? `<td><button type="button" class="shd-link" data-askbranch="${esc(b.name)}">Request update</button></td>` : ''}</tr>`).join('');
    return card('shdBranchTblT', 'bars', 'blue', 'Branch Performance', `<div class="shd-table-wrap"><table class="shd-table shd-branch-tbl"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div><p class="shd-note">Enquiries, quotations and orders: the selected period. Pending: open now. Sales and target: ${esc(d.kpis && d.kpis.sales_month ? d.kpis.sales_month : 'this month')}.</p>`, { cls: 'shd-branch-card' });
  }
  function render(d, r) {
    const k = d.kpis;
    // 18 Nov 2026 (role segregation): the Sales Manager runs the sales team - the service tiles and visit list belong to
    // the service team, so their card shows only the team's expenses.
    const salesOnly = (me() || {}).tier === 'sales_manager';
    const tierName = { branch_head: 'Branch Head', sales_manager: 'Sales Manager' }[(me() || {}).tier] || 'State Head';
    document.getElementById('shdTitle').textContent = ['sales_manager', 'branch_head'].includes((me() || {}).tier) ? `${tierName} Dashboard - ${d.scope_label}` : `${d.scope_label || d.state} ${tierName} Dashboard`;
    document.getElementById('shdRangeLabel').textContent = `${fmtDay(d.period.from)} - ${fmtDay(d.period.to)}`;
    const sel = document.getElementById('shdState');
    sel.innerHTML = (d.states || [d.state]).map((s) => `<option value="${esc(s)}" ${s === d.state ? 'selected' : ''}>${esc(s)}</option>`).join('');
    sel.disabled = !d.can_choose_state; sel.title = d.can_choose_state ? 'Choose a state' : 'Your assigned state';
    // 4 Dec 2026 (owner's testing sheet): a Branch Head sees only the own branch - a fixed label, no state chooser.
    const isBh = (me() || {}).tier === 'branch_head';
    const wrap = sel.closest('.shd-state-wrap');
    if (wrap) { wrap.style.display = isBh ? 'none' : ''; let chip = document.getElementById('shdScopeChip'); if (isBh) { if (!chip) { chip = document.createElement('span'); chip.id = 'shdScopeChip'; chip.className = 'shd-select'; chip.style.cssText = 'display:inline-flex;align-items:center;cursor:default;'; wrap.insertAdjacentElement('afterend', chip); } chip.textContent = d.scope_label || 'My branch'; chip.title = 'You see your own branch only'; } else if (chip) chip.remove(); }
    const salesPctTxt = k.sales_pct === null ? 'No target' : `${k.sales_pct}%`;
    const activePct = k.total_sales_engineers ? Math.round((k.active_sales_engineers / k.total_sales_engineers) * 100) : 0;
    const monthLabel = new Date(`${k.sales_month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

    document.getElementById('shdBody').innerHTML = `
      <div class="shd-kpis">
        ${kpi('blue', 'enquiry', 'Total Enquiries', num(k.total_enquiries), delta(k.total_enquiries, k.total_enquiries_prev), '', 'enquiries')}
        ${kpi('red', 'alert', '<span class="shd-red">Pending</span> Follow-ups', `<span class="shd-red">${num(k.pending_followups)}</span>`, `<span class="shd-delta shd-bad"><span aria-hidden="true">▲</span> ${num(k.overdue_followups)} <span class="shd-delta-sub shd-red">overdue</span></span>`, 'shd-kpi-alert', 'followups')}
        ${kpi('violet', 'quote', 'Pending Quotations <span class="shd-kpi-hint" title="All open quotations, whatever their date; the Quotations screen lists the selected period">all open, any date</span>', num(k.pending_quotations), delta(k.quotations_created, k.quotations_created_prev, { suffix: 'created vs previous period' }), '', 'quotations')}
        ${kpi('green', 'trophy', 'Orders Won <span class="shd-kpi-hint" title="Orders dated in the selected period (Won in the pipeline counts enquiries)">orders dated in the period</span>', num(k.orders_won), `${delta(k.orders_won, k.orders_won_prev)}<div class="shd-kpi-money">${esc(inr(k.orders_won_value))}</div>`, '', 'orders')}
        ${kpi('teal', 'target', `Sales vs Target <span class="shd-kpi-label-sub">(${esc(monthLabel)})</span>`, salesPctTxt, k.sales_pct === null ? `<span class="shd-delta shd-flat">${esc(inr(k.sales_actual))} achieved; monthly targets not set</span>` : `${bar(k.sales_pct, 'shd-bar-green')}<div class="shd-kpi-sub">${esc(inr(k.sales_actual))} / ${esc(inr(k.sales_target))}</div>`, '', 'targets')}
        ${kpi('sky', 'users', 'Active Sales Engineers', `${num(k.active_sales_engineers)} / ${num(k.total_sales_engineers)}`, `${bar(activePct, 'shd-bar-green')}<div class="shd-kpi-sub">checked in today${k.total_sales_engineers - k.active_sales_engineers > 0 ? ` · ${num(k.total_sales_engineers - k.active_sales_engineers)} not checked in` : ''}</div>`, '', 'team')}
      </div>
      <div class="shd-grid shd-grid-3">
        ${card('shdPipeT', 'trend', 'blue', `Enquiries Pipeline (${d.scope_label || d.state})`, d.pipeline.total ? `<div class="shd-pipe"><div class="shd-donut"><canvas id="shdDonut" role="img" aria-label="Enquiries by stage"></canvas><div class="shd-donut-center"><b>${num(d.pipeline.total)}</b><span>Enquiries</span></div></div>
            <ul class="shd-legend">${d.pipeline.stages.map((s, i) => `<li role="button" tabindex="0" class="shd-legend-go" data-stage="${esc(s.stage)}" title="Open these enquiries"><span class="shd-dot" style="background:${SLOT[i]}"></span><span class="shd-legend-l">${esc(s.stage)}</span><b>${num(s.count)}</b><span class="shd-legend-p">(${s.pct === null ? 0 : Math.round(s.pct)}%)</span></li>`).join('')}</ul></div>
            <p class="shd-note">Enquiries received in the period, by the stage they are at now. Won here counts enquiries; the Orders Won card counts orders dated in the period.</p>` : empty('No enquiries in this period.'), { actions: periodSelect('shdPeriodA') })}
        ${card('shdBranchT', 'bars', 'blue', 'Branch Performance (Orders Won)', d.branches.some((b) => b.orders) ? '<div class="shd-chart"><canvas id="shdBranch" role="img" aria-label="Orders won by branch"></canvas></div>' : empty('No orders won in this period.'), { actions: periodSelect('shdPeriodB') })}
        ${card('shdTodayT', 'clock', 'blue', "Today's Activity", `<ul class="shd-today">${d.today.map((t) => { const ic = { calls: ['phone', 'violet'], visits: ['user', 'blue'], quotations: ['quote', 'violet'], orders: ['clipboard', 'amber'], followups: ['alarm', 'red'] }[t.key]; return `<li><span class="shd-today-ic shd-t-${ic[1]}">${icon(ic[0], 16)}</span><span class="shd-today-l">${esc(t.label)}</span><b>${num(t.today)}</b>${delta(t.today, t.yesterday, { suffix: '' })}</li>`; }).join('')}</ul><p class="shd-note">Compared with yesterday.</p>`, { actions: viewAll('tracker') })}
      </div>
      ${branchTable(d)}
      <div class="shd-grid shd-grid-3">
        ${card('shdOverT', 'alert', 'red', 'Overdue Follow-ups', d.overdue_followups.length ? table(['#', 'Customer', 'Assigned to', 'Due date', 'Type', 'Action'], d.overdue_followups.map((x, i) => `<tr><td>${i + 1}</td><th scope="row"><button type="button" class="shd-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button></th><td>${esc(x.assigned_to)}</td><td class="shd-red">${esc(fmtDay(x.due_date))}</td><td>${esc(x.type)}</td><td><button type="button" class="shd-btn-view" data-lead="${esc(x.lead_id)}">View</button></td></tr>`).join('')) : empty('No overdue follow-ups.'), { actions: viewAll('tracker'), cls: 'shd-card-red' })}
        ${card('shdQuoteT', 'quote', 'violet', 'Pending Quotations', d.pending_quotations.length ? table(['#', 'QT No', 'Customer', 'Value', 'Stage', 'Created on'], d.pending_quotations.map((x, i) => `<tr><td>${i + 1}</td><td><button type="button" class="shd-link" data-quote="${esc(x.id)}">${esc(x.id)}</button></td><th scope="row"><button type="button" class="shd-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button></th><td>${esc(inr(x.value))}</td><td><span class="shd-stage shd-stage-${x.stage === 'Negotiation' ? 'neg' : x.stage === 'Approval pending' ? 'appr' : 'quote'}">${esc(x.stage)}</span></td><td>${esc(fmtMs(x.created_at))}</td></tr>`).join('')) : empty('No pending quotations.'), { actions: viewAll('quotations') })}
        ${card('shdHighT', 'star', 'amber', 'High Value Opportunities', d.high_value.length ? `${table(['#', 'Customer', 'Product', 'Value', 'Quote valid till'], d.high_value.map((x, i) => `<tr><td>${i + 1}</td><th scope="row"><button type="button" class="shd-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button></th><td>${esc(x.product)}</td><td>${esc(inr(x.value))}</td><td>${esc(x.valid_till ? fmtDay(x.valid_till) : '—')}</td></tr>`).join(''))}<p class="shd-note">${esc(d.high_value_note)}</p>` : empty('No open quoted opportunities.'), { actions: viewAll('quotations'), cls: 'shd-card-amber' })}
      </div>
      <div class="shd-grid shd-grid-3">
        ${card('shdTeamT', 'users', 'blue', 'Team Performance (Sales Engineers)', d.team.length ? table(['#', 'Sales engineer', 'Leads', 'Calls', 'Visits', '<abbr title="Quotations">Quotes</abbr>', '<abbr title="Orders won">Won</abbr>', '<abbr title="Conversion: orders won / leads">Conv.</abbr>'], d.team.map((x, i) => `<tr><td>${i + 1}</td><th scope="row"><button type="button" class="shd-link" data-person="${esc(x.user_id)}" data-name="${esc(x.name)}">${esc(x.name)}</button></th><td>${num(x.leads)}</td><td>${num(x.calls)}</td><td>${num(x.visits)}</td><td>${num(x.quotations)}</td><td>${num(x.orders_won)}</td><td class="${x.conversion_pct !== null && x.conversion_pct < 15 ? 'shd-red' : 'shd-green'}">${x.conversion_pct === null ? '—' : `${x.conversion_pct}%`}</td></tr>`).join('')) : empty('No Sales Engineers in this state.'), { actions: viewAll('tracker') })}
        ${card('shdRecentT', 'clipboard', 'blue', 'Recent Sales Activity', d.recent.length ? table(['#', 'Date &amp; time', 'Sales engineer', 'Activity', 'Customer'], d.recent.map((x, i) => { const ic = { call: ['phone', 'green'], visit: ['pin', 'amber'], quotation: ['quote', 'amber'], followup: ['calendar', 'red'], order: ['trophy', 'green'], whatsapp: ['chat', 'green'], note: ['clipboard', 'blue'] }[x.kind] || ['clipboard', 'blue']; return `<tr><td>${i + 1}</td><td>${esc(fmtMsTime(x.at))}</td><th scope="row">${esc(x.who || '—')}</th><td><span class="shd-act"><span class="shd-act-ic shd-c-${ic[1]}">${icon(ic[0], 14)}</span><span class="shd-act-t">${esc(x.activity.replace(/^./, (c) => c.toUpperCase()))}</span></span></td><td>${esc(x.customer)}</td></tr>`; }).join('')) : empty('No recent activity.'), { actions: viewAll('enquiries') })}
        ${card('shdSvcT', salesOnly ? 'rupee' : 'wrench', 'blue', salesOnly ? 'Team Expenses' : 'Service & Expense Overview', `<div class="shd-svc">
            ${salesOnly ? '' : `<div class="shd-svc-tile"><span class="shd-svc-ic shd-t-blue">${icon('wrench', 18)}</span><div><span class="shd-svc-l">AMC Contracts</span><b>${num(d.service.amc_active)}</b><span class="shd-svc-s shd-red">${num(d.service.amc_expiring_30d)} expiring soon</span></div></div>
            <div class="shd-svc-tile"><span class="shd-svc-ic shd-t-red">${icon('headset', 18)}</span><div><span class="shd-svc-l">Service Requests</span><b>${num(d.service.service_open)}</b><span class="shd-svc-s shd-amber">${num(d.service.service_pending)} pending</span></div></div>`}
            <div class="shd-svc-tile"><span class="shd-svc-ic shd-t-green">${icon('rupee', 18)}</span><div><span class="shd-svc-l">Expenses (MTD)</span><b>${esc(inr(d.service.expenses_month))}</b><button type="button" class="shd-svc-s shd-link" data-go="expenses">${num(d.service.expenses_pending)} pending · View</button></div></div>
          </div>
          ${salesOnly ? '' : `<div class="shd-sub-head"><span class="shd-card-ic shd-t-blue">${icon('calendar', 14)}</span>Upcoming Service Visits ${viewAll('service')}</div>
          ${d.service.upcoming_visits.length ? `<div class="shd-table-wrap"><table class="shd-table shd-compact"><tbody>${d.service.upcoming_visits.map((v) => `<tr><td>${esc(fmtDay(v.date))}</td><th scope="row">${esc(v.customer)}</th><td>${esc(v.machine)}</td><td>${esc(v.engineer)}</td></tr>`).join('')}</tbody></table></div>` : empty('No upcoming service visits.')}`}`, { actions: viewAll(salesOnly ? 'expenses' : 'service') })}
      </div>`;

    // ---- charts
    if (d.pipeline.total && typeof Chart !== 'undefined') {
      if (charts.donut) charts.donut.destroy();
      charts.donut = new Chart(document.getElementById('shdDonut'), { type: 'doughnut',
        data: { labels: d.pipeline.stages.map((s) => s.stage), datasets: [{ data: d.pipeline.stages.map((s) => s.count), backgroundColor: SLOT, borderColor: '#fff', borderWidth: 2, hoverOffset: 4 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.label}: ${num(c.parsed)} (${d.pipeline.total ? Math.round((c.parsed / d.pipeline.total) * 100) : 0}%)` } } } } });
    }
    if (d.branches.some((b) => b.orders) && typeof Chart !== 'undefined') {
      if (charts.branch) charts.branch.destroy();
      const labelsOnTop = { id: 'shdValueLabels', afterDatasetsDraw(chart) { const { ctx } = chart; ctx.save(); ctx.fillStyle = '#0f172a'; ctx.font = '600 12px Inter, sans-serif'; ctx.textAlign = 'center';
        chart.getDatasetMeta(0).data.forEach((b, i) => ctx.fillText(String(chart.data.datasets[0].data[i]), b.x, b.y - 6)); ctx.restore(); } };
      charts.branch = new Chart(document.getElementById('shdBranch'), { type: 'bar', plugins: [labelsOnTop],
        data: { labels: d.branches.map((b) => b.name), datasets: [{ label: 'Orders won', data: d.branches.map((b) => b.orders), backgroundColor: SLOT[0], borderRadius: 4, borderSkipped: 'start', maxBarThickness: 56 }] },
        options: { responsive: true, maintainAspectRatio: false, layout: { padding: { top: 18 } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${num(c.parsed.y)} orders · ${inr(d.branches[c.dataIndex].value)}` } } },
          scales: { x: { grid: { display: false }, border: { display: false }, ticks: { color: INK_SOFT } }, y: { beginAtZero: true, grid: { color: GRID }, border: { display: false }, ticks: { color: INK_SOFT, precision: 0 } } } } });
    }

    // ---- interactions
    const body = document.getElementById('shdBody');
    body.querySelectorAll('[data-lead]').forEach((b) => b.addEventListener('click', () => { if (typeof openLeadActions === 'function') openLeadActions(b.dataset.lead); }));
    body.querySelectorAll('[data-quote]').forEach((b) => b.addEventListener('click', () => { if (typeof openQuoteDocuments === 'function') openQuoteDocuments(b.dataset.quote); }));
    body.querySelectorAll('[data-person]').forEach((b) => b.addEventListener('click', () => { if (typeof goToEnquiries === 'function') goToEnquiries('', '', Number(b.dataset.person), b.dataset.name); }));
    body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
    body.querySelectorAll('[data-askbranch]').forEach((b) => b.addEventListener('click', () => window.shxOpen('supervision', { supForm: true, supPrefill: { kind: 'explanation', subject_type: 'branch', branch: b.dataset.askbranch } })));
    // 3 Dec 2026 (owner): enquiries without a customer city - the owners add it; the State Head can remind them.
    (async () => {
      const card = body.querySelector('section[aria-labelledby="shdBranchT"]'); if (!card) return;
      let m; try { m = await api(`/state-head/enquiries/missing-city${state.state ? `?state=${encodeURIComponent(state.state)}` : ''}`); } catch (_) { return; }
      if (!m || !m.total) return;
      const box = document.createElement('p'); box.className = 'shd-note shd-citymiss';
      const unassigned = (m.owners.find((o) => !o.owner_id) || { enquiries: [] }).enquiries.length;
      box.innerHTML = `${num(m.total)} enquir${m.total === 1 ? 'y has' : 'ies have'} no customer city (owners add it on the enquiry)${unassigned ? `, ${num(unassigned)} not yet assigned` : ''}. <button type="button" class="shd-link" id="shdCityRemind">Remind owners</button>`;
      card.appendChild(box);
      box.querySelector('#shdCityRemind').onclick = async (e) => {
        e.target.disabled = true;
        try { const r = await api('/state-head/enquiries/missing-city/remind', { method: 'POST', body: {} }); box.textContent = `Reminder sent to ${r.owners_told} owner${r.owners_told === 1 ? '' : 's'}${r.unassigned ? `; ${r.unassigned} enquiries are not yet assigned` : ''}.`; }
        catch (err) { e.target.disabled = false; box.insertAdjacentText('beforeend', ` ${err.message || 'Could not send'}`); }
      };
    })();
    // 21 Dec 2026 (audit D3): enquiries the CRM proposes to close after unanswered calls - the State Head decides.
    (async () => {
      if (!['state_head', 'super_admin'].includes((me() || {}).tier)) return;
      let cr; try { cr = await api('/close-requests'); } catch (_) { return; }
      if (!cr || !cr.requests || !cr.requests.length) return;
      const sec = document.createElement('div');
      sec.innerHTML = card('shdCloseT', 'alert', 'amber', `Close requests (${num(cr.requests.length)})`, `${table(['Customer', 'Engineer', 'Unanswered calls', 'Requested', 'Decision'], cr.requests.map((x) => `<tr><th scope="row"><button type="button" class="shd-link" data-lead="${esc(x.id)}">${esc(x.company || x.name || x.id)}</button></th><td>${esc(x.owner_name || '—')}</td><td>${num(x.close_proposed_count || x.no_connect_count)}</td><td>${esc(fmtMs(x.close_proposed_at))}</td><td><button type="button" class="shd-btn-view" data-crq="${esc(x.id)}" data-dec="close">Close</button> <button type="button" class="shd-btn-view" data-crq="${esc(x.id)}" data-dec="keep">Keep open</button></td></tr>`).join(''))}<p class="shd-note">The customer did not answer the set number of calls in a row. Nothing is closed until you decide.</p>`, { cls: 'shd-card-amber' });
      body.insertBefore(sec, body.firstChild);
      sec.querySelectorAll('[data-lead]').forEach((b) => b.addEventListener('click', () => { if (typeof openLeadActions === 'function') openLeadActions(b.dataset.lead); }));
      sec.querySelectorAll('[data-crq]').forEach((b) => b.addEventListener('click', async () => {
        const close = b.dataset.dec === 'close';
        const v = typeof window.tpFormDialog === 'function' ? await window.tpFormDialog({ title: close ? 'Close this enquiry as not reachable?' : 'Keep this enquiry open?', confirmLabel: close ? 'Close enquiry' : 'Keep open',
          fields: [{ name: 'reason', label: 'Reason', type: 'textarea', rows: 2, required: true, minlength: 5, maxlength: 500 }], onSubmit: (x) => x }) : { reason: window.prompt('Reason (at least 5 characters)') || '' };
        if (!v) return;
        b.disabled = true;
        try { await api(`/close-requests/${encodeURIComponent(b.dataset.crq)}`, { method: 'POST', body: { decision: b.dataset.dec, reason: v.reason } }); b.closest('tr').remove(); }
        catch (err) { b.disabled = false; msg(err.message || 'Could not save', 'error'); }
      }));
    })();
    // 3 Dec 2026 (State Head QA): every card and pipeline stage opens its records for the same period.
    const kr = rangeFor(state.preset);
    const STAGE_TAB = { New: 'new', Contacted: 'contacted', 'Site visit': 'visit', Quoted: 'quoted', Negotiation: 'negotiation', Won: 'won', Lost: 'lost' };
    const open = (k) => {
      if (k === 'enquiries' && typeof window.sheOpenWith === 'function') return window.sheOpenWith({ tab: 'all', from: kr.from, to: kr.to });
      if (k === 'followups' && typeof window.shxOpen === 'function') return window.shxOpen('followups', { tab: '' });
      if (k === 'quotations') return go('quotations');
      if (k === 'orders' && typeof window.shxOpen === 'function') return window.shxOpen('orders', { preset: 'mtd' });
      if (k === 'targets' && typeof window.shxOpen === 'function') return window.shxOpen('workforce', { tab: 'targets' });
      if (k === 'team' && typeof window.shxOpen === 'function') return window.shxOpen('workforce', { tab: 'team' });
      return go(k);
    };
    body.querySelectorAll('[data-kgo]').forEach((c) => { c.addEventListener('click', () => open(c.dataset.kgo)); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(c.dataset.kgo); } }); });
    body.querySelectorAll('[data-stage]').forEach((li) => { const fire = () => { if (typeof window.sheOpenWith === 'function') window.sheOpenWith({ tab: STAGE_TAB[li.dataset.stage] || 'all', from: kr.from, to: kr.to }); }; li.addEventListener('click', fire); li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } }); });
    ['shdPeriodA', 'shdPeriodB'].forEach((id) => { const s = document.getElementById(id); if (s) s.onchange = () => { if (s.value !== 'custom') { state.preset = s.value; load(); } }; });
  }
  function go(key) {
    const view = { tracker: 'dailytracker', quotations: 'quotations', enquiries: 'enquiries', service: 'servicecomplaints', expenses: 'expenses' }[key];
    if (key === 'enquiries' && typeof goToEnquiries === 'function') { goToEnquiries(); return; }
    const b = document.querySelector(`.nav-item[data-view="${view}"]:not([style*="display: none"]):not([style*="display:none"])`) || document.querySelector(`.slds-tab[data-view="${view}"]`) || document.querySelector(`.nav-item[data-view="${view}"]`);
    if (b) b.click();
  }

  /* ---------------------------------------------------------------- hook into the State Panel */
  const original = window.renderStatePanel;
  window.renderStatePanel = function () {
    const view = document.getElementById('view-statepanel');
    if (!isStateHead()) {
      document.getElementById('shDashRoot')?.remove(); if (view) view.classList.remove('shd-on');
      return typeof original === 'function' ? original.apply(this, arguments) : undefined;
    }
    const r = root(); if (!r) return undefined;
    shell(r); return load();
  };
})();
