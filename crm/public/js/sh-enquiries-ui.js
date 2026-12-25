/* State Head Enquiries screen (23 Oct 2026, from the owner's mockup).
 * Data: GET /api/state-head/enquiries (one state, scoped on the server). Export: GET /api/state-head/enquiries/export.csv.
 * Priority: PATCH /api/state-head/enquiries/:id/priority (person-set, never derived).
 * Reuses the existing app actions: New Enquiry modal, Excel import (#importFile), openLeadActions(), openReassignLeadModal().
 * Loaded after app.js; uses api(), escapeHtml(), toast(), launchAppView(). Other roles keep the existing Enquiries screen. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // State Heads and Branch Heads share these screens; the server narrows a Branch Head to their branch.
  const isStateHead = () => { const u = me(); return !!u && ['state_head', 'branch_head', 'sales_manager'].includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtIso = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const P = {
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    docplus: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15h6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    x: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    export: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
    dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    pie: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
    bars: '<path d="M3 3v18h18"/><path d="M7 16h8"/><path d="M7 11h12"/><path d="M7 6h4"/>',
    list: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M8 10h8"/><path d="M8 14h8"/><path d="M8 18h5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    award: '<circle cx="12" cy="8" r="6"/><path d="M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"/>', chevron: '<path d="m6 9 6 6 6-6"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;

  // Stage colours (validated categorical set; every slice also carries a legend label and count).
  const STAGE = {
    new: { label: 'New', color: '#2a78d6', cls: 'she-st-new' }, contacted: { label: 'Contacted', color: '#eda100', cls: 'she-st-contacted' },
    visit: { label: 'Site visit', color: '#a78bfa', cls: 'she-st-visit' }, quoted: { label: 'Quoted', color: '#6d3fd1', cls: 'she-st-quoted' },
    negotiation: { label: 'Negotiation', color: '#e87ba4', cls: 'she-st-negotiation' }, won: { label: 'Won', color: '#1baf7a', cls: 'she-st-won' },
    lost: { label: 'Lost', color: '#dc2626', cls: 'she-st-lost' },
  };
  const stageKey = (label) => Object.keys(STAGE).find((k) => STAGE[k].label === label) || 'new';
  const STATUS_LABEL = { new: 'New', assigned: 'Assigned', contacted: 'Contacted', quoted: 'Quoted', won: 'Won', lost: 'Lost' };
  const PRIO_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

  let st = { preset: 'mtd', from: '', to: '', tab: 'all', page: 1, per_page: 10, search: '', branch: '', status: '', assigned: '', source: '', stage: '', conv: 'month' };
  let last = null; let loading = false; let lastLoad = 0; const picked = new Set();

  function range() {
    const t = istToday();
    if (st.preset === 'custom' && st.from && st.to) return { from: st.from, to: st.to };
    if (st.preset === '30d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), to: t };
    if (st.preset === 'qtr') { const m = Number(t.slice(5, 7)); return { from: `${t.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`, to: t }; }
    return { from: `${t.slice(0, 7)}-01`, to: t };
  }
  function query(extra = {}) {
    const r = range();
    const qs = new URLSearchParams({ from: r.from, to: r.to, tab: st.tab, page: String(st.page), per_page: String(st.per_page), conv: st.conv });
    for (const k of ['search', 'branch', 'status', 'assigned', 'source', 'stage']) if (st[k]) qs.set(k, st[k]);
    for (const [k, v] of Object.entries(extra)) qs.set(k, v);
    return qs;
  }

  /* ---------------------------------------------------------------- shell */
  function root() {
    const view = document.getElementById('view-enquiries'); if (!view) return null;
    let r = document.getElementById('sheRoot');
    if (!r) { r = document.createElement('div'); r.id = 'sheRoot'; r.className = 'she-root'; view.insertBefore(r, view.firstChild); }
    if (!view.classList.contains('she-on')) view.classList.add('she-on'); return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="she-head">
        <div><h1>Enquiries</h1><p class="she-sub" id="sheSub">View, assign and monitor all enquiries within your state.</p></div>
        <div class="she-head-right">
          <div class="she-head-ctl">
            <label class="she-ctl she-range">${icon('calendar', 18)}<span class="sr-only">Period</span><select id="shePeriod"><option value="mtd"></option><option value="30d">Last 30 days</option><option value="qtr">This quarter</option><option value="custom">Custom range</option></select></label>
            <span class="she-custom" id="sheCustom" hidden><input type="date" id="sheFrom" aria-label="From"><input type="date" id="sheTo" aria-label="To"><button type="button" class="btn btn-ghost btn-sm" id="sheApplyRange">Apply</button></span>
            <span class="she-ctl she-state" id="sheState" title="Your assigned state"></span>
            <button type="button" class="btn btn-primary she-btn-primary" id="sheNew">${icon('plus', 16)} New Enquiry</button>
          </div>
          <div class="she-head-sub"><button type="button" class="she-import" id="sheAssign" title="Assign or reassign enquiries to Sales Engineers">Assign / Reassign</button>
          <button type="button" class="she-import" id="sheImport" title="Import enquiries from the Meta / Google Ads Excel format">${icon('upload', 16)} Import Enquiries</button></div>
        </div>
      </header>
      <div id="sheStatus" role="status" aria-live="polite"></div>
      <div id="sheKpis" class="she-kpis"></div>
      <div id="sheFilters"></div>
      <div class="she-layout"><div class="she-main" id="sheMain"></div><aside class="she-side" id="sheSide" aria-label="Enquiry analysis"></aside></div>
      <div class="she-bottom" id="sheBottom"></div>`;
    document.getElementById('shePeriod').onchange = (e) => { st.preset = e.target.value; document.getElementById('sheCustom').hidden = st.preset !== 'custom'; if (st.preset !== 'custom') { st.page = 1; load(true); } };
    document.getElementById('sheApplyRange').onclick = () => { const f = document.getElementById('sheFrom').value; const t = document.getElementById('sheTo').value; if (!f || !t || f > t) { msg('Choose a start date on or before the end date.', 'warn'); return; } st.from = f; st.to = t; st.page = 1; load(true); };
    document.getElementById('sheNew').onclick = () => { const b = document.getElementById('newEnquiryBtn2'); if (b) b.click(); else if (typeof openModal === 'function') openModal('modalEnquiry'); };
    document.getElementById('sheAssign').onclick = () => { if (typeof window.shxOpen === 'function') window.shxOpen('assign'); };
    document.getElementById('sheImport').onclick = () => { const f = document.getElementById('importFile'); if (f) f.click(); else msg('Import is not available on this screen.', 'warn'); };
  }
  function msg(t, tone) { const el = document.getElementById('sheStatus'); if (!el) return; el.className = t ? `she-status she-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  /* ---------------------------------------------------------------- data */
  async function load(force) {
    if (loading || (!force && Date.now() - lastLoad < 15000 && last)) return;
    loading = true; lastLoad = Date.now();
    const main = document.getElementById('sheMain');
    if (!last) document.getElementById('sheKpis').innerHTML = '<div class="she-kpi she-skel"></div>'.repeat(7);
    main.setAttribute('aria-busy', 'true');
    try {
      last = await api(`/state-head/enquiries?${query()}`); msg('');
      st.page = last.page;
      render();
    } catch (e) {
      msg(e.status === 403 ? 'You do not have permission to view enquiries.' : `Could not load enquiries: ${e.message || 'error'}.`, 'error');
      if (!last) main.innerHTML = '<div class="card she-empty">Enquiries are unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="sheRetry">Try again</button></div>';
      document.getElementById('sheRetry')?.addEventListener('click', () => load(true));
    } finally { loading = false; main.removeAttribute('aria-busy'); }
  }

  /* ---------------------------------------------------------------- render */
  const pill = (txt, cls, ic) => `<span class="she-pill ${cls}">${ic || ''}${esc(txt)}</span>`;
  const stagePill = (label) => { const k = stageKey(label); return pill(label, STAGE[k].cls, k === 'lost' ? '✕ ' : k === 'won' ? '' : ''); };
  const SLA = { overdue: ['Overdue', 'she-pr-high'], due_today: ['Due Today', 'she-pr-medium'], on_track: ['On Track', 'she-pr-low'], responded: ['Responded', 'she-st-won'], paused: ['Paused: number check', 'she-pr-low'] };
  const slaPill = (k) => (k && SLA[k] ? pill(SLA[k][0], SLA[k][1]) : '<span class="she-muted">—</span>');
  const nextCell = (x) => {
    if (!x.next_action && !x.next_followup) return '—';
    const when = x.next_followup ? `<div class="she-muted">${esc(fmtIso(x.next_followup))}</div>` : '';
    return x.next_action ? `${esc(x.next_action)}${when}` : esc(fmtIso(x.next_followup));
  };
  const prioPill = (p) => (p ? pill(PRIO_LABEL[p], `she-pr-${p}`) : '<span class="she-muted" title="No priority set">—</span>');
  const trend = (v, suffix) => (v === null || v === undefined ? '<span class="she-muted">No earlier data</span>' : `<span class="${v >= 0 ? 'she-good' : 'she-bad'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}%</span>${suffix ? ` <span class="she-muted">${suffix}</span>` : ''}`);
  const share = (v) => (v === null || v === undefined ? '<span class="she-muted">—</span>' : `<span class="she-muted">${v}% of total</span>`);
  // 4 Dec 2026 (owner's testing sheet: "make all these options clickable"): each card filters the list below to its enquiries.
  const CARD_FILTER = { total: { status: '', assigned: '' }, new: { status: 'new', assigned: '' }, assigned: { status: '', assigned: 'any' }, contacted: { status: 'contacted', assigned: '' }, quoted: { status: 'quoted', assigned: '' }, won: { status: 'won', assigned: '' }, lost: { status: 'lost', assigned: '' } };
  const cardOn = (c) => { const f = CARD_FILTER[c]; return !!f && st.status === f.status && st.assigned === f.assigned && (c !== 'total' || (!st.status && !st.assigned)); };
  function kpi(tone, ic, label, value, foot, card) {
    return `<div class="she-kpi she-k-${tone} tp-card-go ${card && cardOn(card) ? 'tp-card-on' : ''}" role="button" tabindex="0" data-card="${esc(card || '')}" aria-label="${esc(label)}: show these enquiries"><div class="she-kpi-ic">${icon(ic, 26)}</div><div class="she-kpi-body"><div class="she-kpi-label">${esc(label)}</div><div class="she-kpi-value">${value}</div><div class="she-kpi-foot">${foot}</div></div></div>`;
  }
  const opt = (list, cur, all, map = (x) => [x, x]) => `<option value="">${all}</option>` + list.map((x) => { const [v, l] = map(x); return `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

  function render() {
    const d = last; const k = d.kpis; const o = d.options;
    // Assigning is a permission (lead_assignment Edit / Approve), off for the State Head by default; the Super Admin can grant it.
    const canAssign = typeof window.tpCan === 'function' ? window.tpCan('lead_assignment', 'E', 'A') !== false : true;
    const ab = document.getElementById('sheAssign'); if (ab) ab.hidden = !canAssign;
    // 3 Dec 2026 (owner): the State Head monitors; entering or importing enquiries is the sales desk's work (the API refuses it).
    if (typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'state_head') ['sheNew', 'sheImport'].forEach((id) => { const el = document.getElementById(id); if (el) { el.hidden = true; el.style.display = 'none'; } });
    document.getElementById('sheSub').textContent = `View${canAssign ? ', assign' : ''} and monitor all enquiries within ${d.scope_label || d.state}.`;
    document.getElementById('sheState').textContent = d.scope_label || d.state; { const el = document.getElementById('sheState'); if (el) el.title = (typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'branch_head') ? 'Your assigned branch' : 'Your assigned state'; }
    const mtd = document.querySelector('#shePeriod option[value="mtd"]');
    if (mtd) mtd.textContent = `${fmtIso(`${istToday().slice(0, 7)}-01`)} - ${fmtIso(istToday())}`;
    if (st.preset !== 'mtd') { const sel = document.querySelector(`#shePeriod option[value="${st.preset}"]`); if (sel && st.preset !== 'custom') sel.textContent = `${fmtIso(d.period.from)} - ${fmtIso(d.period.to)}`; }

    document.getElementById('sheKpis').innerHTML = [
      kpi('blue', 'doc', 'Total Enquiries', num(k.total), trend(k.total_change_pct, 'from previous period'), 'total'),
      kpi('teal', 'docplus', 'New Enquiries', num(k.new), trend(k.new_change_pct), 'new'),
      kpi('purple', 'users', 'Assigned', num(k.assigned), '<span class="she-muted">to Sales Engineers</span>', 'assigned'),
      kpi('orange', 'phone', 'Contacted', num(k.contacted), share(k.contacted_pct), 'contacted'),
      kpi('amber', 'doc', 'Quoted', num(k.quoted), share(k.quoted_pct), 'quoted'),
      kpi('green', 'trophy', 'Won', num(k.won), share(k.won_pct), 'won'),
      kpi('red', 'x', 'Lost', num(k.lost), share(k.lost_pct), 'lost'),
    ].join('');
    document.querySelectorAll('#sheKpis [data-card]').forEach((c) => {
      const go = () => { const f = CARD_FILTER[c.dataset.card]; if (!f) return; Object.assign(st, f, { tab: 'all', stage: '', page: 1 }); picked.clear(); load(true).then(() => document.getElementById('sheMain')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
      c.addEventListener('click', go); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });

    const f = document.getElementById('sheFilters');
    f.innerHTML = `<form class="card she-filters" id="sheFilterForm" role="search">
      <label class="she-search">${icon('search', 18)}<input type="search" id="sheSearch" placeholder="Search by enquiry no, customer name, phone, product, source..." value="${esc(st.search)}" aria-label="Search enquiries"></label>
      <label>City<select id="sheBranch" title="The customer's city (4 Dec 2026: this list was labelled Branch)">${opt(o.branches, st.branch, 'All Cities')}</select></label>
      <label>Status<select id="sheStatusF">${opt(o.statuses, st.status, 'All Statuses', (x) => [x, STATUS_LABEL[x] || x])}</select></label>
      <label>Assigned To<select id="sheAssigned">${opt(o.sales_engineers, st.assigned, 'All Sales Engineers', (x) => [x.id, x.name])}<option value="unassigned" ${st.assigned === 'unassigned' ? 'selected' : ''}>Unassigned</option><option value="any" ${st.assigned === 'any' ? 'selected' : ''}>Any Sales Engineer</option></select></label>
      <label>Source<select id="sheSource">${opt(o.sources, st.source, 'All Sources')}</select></label>
      <label>Stage<select id="sheStage">${opt(o.stages, st.stage, 'All Stages', (x) => [x.key, x.label])}</select></label>
      <button type="submit" class="btn btn-primary she-btn-primary she-apply">Apply Filters</button>
      <button type="button" class="btn btn-ghost she-clear" id="sheClear">Clear</button>
    </form>`;
    document.getElementById('sheFilterForm').onsubmit = (e) => {
      e.preventDefault();
      st.search = document.getElementById('sheSearch').value.trim(); st.branch = document.getElementById('sheBranch').value; st.status = document.getElementById('sheStatusF').value;
      st.assigned = document.getElementById('sheAssigned').value; st.source = document.getElementById('sheSource').value; st.stage = document.getElementById('sheStage').value;
      if (st.stage) st.tab = st.stage; st.page = 1; picked.clear(); load(true);
    };
    document.getElementById('sheClear').onclick = () => { Object.assign(st, { search: '', branch: '', status: '', assigned: '', source: '', stage: '', tab: 'all', page: 1 }); picked.clear(); load(true); };

    renderTable(); renderSide(); renderBottom();
  }

  function renderTable() {
    const d = last;
    const tabs = [['all', 'All Enquiries'], ['new', 'New'], ['contacted', 'Contacted'], ['visit', 'Site visit'], ['quoted', 'Quoted'], ['negotiation', 'Negotiation'], ['won', 'Won'], ['lost', 'Lost']];
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    const allPicked = d.items.length > 0 && d.items.every((x) => picked.has(x.id));
    document.getElementById('sheMain').innerHTML = `<section class="card she-list" aria-label="Enquiries list">
      <div class="she-tabs" role="tablist" aria-label="Enquiry stage">
        ${tabs.map(([key, label]) => `<button type="button" role="tab" class="she-tab ${st.tab === key ? 'active' : ''}" aria-selected="${st.tab === key}" data-tab="${key}">${esc(label)} (${num(d.tabs[key] || 0)})</button>`).join('')}
        <span class="she-tabs-gap"></span>
        <details class="she-export"><summary class="she-export-btn">${icon('export', 15)} Export ${icon('chevron', 14)}</summary>
          <div class="she-menu" role="menu"><button type="button" role="menuitem" data-export="all">Export all ${num(d.total)} filtered enquiries (CSV)</button><button type="button" role="menuitem" data-export="picked" ${picked.size ? '' : 'disabled'}>Export ${picked.size} selected (CSV)</button></div>
        </details>
      </div>
      ${d.items.length ? `<div class="she-table-wrap"><table class="she-table">
        <caption class="sr-only">Enquiries, ${num(d.total)} matching, page ${d.page} of ${d.pages}</caption>
        <thead><tr><th scope="col" class="she-cb"><input type="checkbox" id="shePickAll" aria-label="Select all on this page" ${allPicked ? 'checked' : ''}></th><th scope="col">Enq ID</th><th scope="col">Customer Name</th><th scope="col">Phone</th><th scope="col">Product Interest</th><th scope="col">Source</th><th scope="col">City</th><th scope="col">Stage</th><th scope="col">Assigned To</th><th scope="col">SLA Status</th><th scope="col">Next Action</th><th scope="col">Priority</th><th scope="col">Action</th></tr></thead>
        <tbody>${d.items.map((x) => `<tr data-eid="${esc(x.id)}">
          <td class="she-cb"><input type="checkbox" data-pick="${esc(x.id)}" aria-label="Select ${esc(x.id)}" ${picked.has(x.id) ? 'checked' : ''}></td>
          <td class="she-mono">${esc(x.id)}</td>
          <th scope="row"><button type="button" class="she-link" data-view-lead="${esc(x.id)}">${esc(x.customer)}</button></th>
          <td class="she-mono">${esc(x.phone || '—')}</td><td>${esc(x.product || '—')}</td><td>${esc(x.source)}</td><td>${esc(x.branch)}</td>
          <td>${stagePill(x.stage)}</td><td>${esc(x.assigned_to)}</td><td>${slaPill(x.sla)}</td><td>${nextCell(x)}</td>
          <td>${prioPill(x.priority)}</td>
          <td class="she-act"><button type="button" class="she-btn-view" data-view-lead="${esc(x.id)}">View</button>
            <details class="she-rowmenu"><summary class="she-dots" aria-label="More actions for ${esc(x.id)}">${icon('dots', 16)}</summary>
              <div class="she-menu" role="menu">
                <button type="button" role="menuitem" data-view-lead="${esc(x.id)}">Open enquiry</button>
                ${typeof window.tpCan !== 'function' || window.tpCan('lead_assignment', 'E', 'A') !== false ? `<button type="button" role="menuitem" data-reassign="${esc(x.id)}">${x.owner_id ? 'Reassign' : 'Assign'} Sales Engineer</button>` : ''}
                <div class="she-menu-h">Set priority</div>
                ${['high', 'medium', 'low'].map((p) => `<button type="button" role="menuitemradio" aria-checked="${x.priority === p}" data-prio="${p}" data-id="${esc(x.id)}">${PRIO_LABEL[p]}${x.priority === p ? ' ✓' : ''}</button>`).join('')}
                ${x.priority ? `<button type="button" role="menuitem" data-prio="" data-id="${esc(x.id)}">Clear priority</button>` : ''}
              </div></details></td>
        </tr>`).join('')}</tbody></table></div>` : `<div class="she-empty">No enquiries match these filters for ${esc(fmtIso(d.period.from))} - ${esc(fmtIso(d.period.to))}.</div>`}
      <div class="she-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)} enquiries</span>
        <span class="she-pages">${pager(d.page, d.pages)}
          <label class="she-per"><span class="sr-only">Rows per page</span><select id="shePer">${d.options.per_page.map((n) => `<option value="${n}" ${n === d.per_page ? 'selected' : ''}>${n} per page</option>`).join('')}</select></label></span></div>
    </section>`;
    const m = document.getElementById('sheMain');
    m.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; st.stage = b.dataset.tab === 'all' ? '' : b.dataset.tab; st.page = 1; load(true); }));
    m.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(true); }));
    document.getElementById('shePer').onchange = (e) => { st.per_page = Number(e.target.value); st.page = 1; load(true); };
    m.querySelectorAll('[data-pick]').forEach((c) => c.addEventListener('change', () => { if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); syncExport(); }));
    document.getElementById('shePickAll')?.addEventListener('change', (e) => { d.items.forEach((x) => { if (e.target.checked) picked.add(x.id); else picked.delete(x.id); }); m.querySelectorAll('[data-pick]').forEach((c) => { c.checked = e.target.checked; }); syncExport(); });
    m.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => exportCsv(b.dataset.export === 'picked')));
    m.querySelectorAll('[data-view-lead]').forEach((b) => b.addEventListener('click', () => openLead(b.dataset.viewLead)));
    m.querySelectorAll('[data-reassign]').forEach((b) => b.addEventListener('click', () => reassign(b.dataset.reassign)));
    m.querySelectorAll('[data-prio]').forEach((b) => b.addEventListener('click', () => setPriority(b.dataset.id, b.dataset.prio)));
    closeMenusOnOutside(m);
  }
  function syncExport() {
    const b = document.querySelector('#sheMain [data-export="picked"]'); if (!b) return;
    b.disabled = !picked.size; b.textContent = `Export ${picked.size} selected (CSV)`;
  }
  function pager(page, pages) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="she-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `data-pg="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
    if (page <= 3) [2, 3, 4, 5].forEach((p) => p <= pages && set.add(p));
    const list = [...set].sort((a, b) => a - b);
    let out = btn(page - 1, '‹', 'Previous page', page <= 1); let prev = 0;
    for (const p of list) { if (p - prev > 1) out += '<span class="she-gap">…</span>'; out += btn(p, p, `Page ${p}`, false, p === page); prev = p; }
    return out + btn(page + 1, '›', 'Next page', page >= pages);
  }
  function closeMenusOnOutside(scope) {
    scope.querySelectorAll('details.she-rowmenu, details.she-export').forEach((dd) => dd.addEventListener('toggle', () => { if (dd.open) scope.querySelectorAll('details[open]').forEach((o) => { if (o !== dd) o.open = false; }); }));
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('#sheRoot details')) document.querySelectorAll('#sheRoot details[open]').forEach((o) => { o.open = false; }); });

  /* ---------------------------------------------------------------- side: donut + sources */
  function donut(mix, total) {
    const R = 62; const r = 40; const cx = 80; const cy = 80; const gap = total > 0 ? 0.012 : 0;
    let a0 = -Math.PI / 2; const parts = [];
    const live = mix.filter((m) => m.count > 0);
    for (const m of live) {
      const sweep = (m.count / total) * Math.PI * 2; const a1 = a0 + sweep;
      const s = a0 + (live.length > 1 ? gap : 0); const e = a1 - (live.length > 1 ? gap : 0);
      const large = e - s > Math.PI ? 1 : 0;
      const pt = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`;
      const path = live.length === 1 ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R} L ${cx - 0.01} ${cy - r} A ${r} ${r} 0 1 0 ${cx} ${cy - r} Z`
        : `M ${pt(R, s)} A ${R} ${R} 0 ${large} 1 ${pt(R, e)} L ${pt(r, e)} A ${r} ${r} 0 ${large} 0 ${pt(r, s)} Z`;
      parts.push(`<path d="${path}" fill="${STAGE[m.key].color}" stroke="var(--card, #fff)" stroke-width="1.5" data-tip="${esc(`${m.stage}: ${m.count} (${m.pct}%)`)}"><title>${esc(`${m.stage}: ${m.count} (${m.pct}%)`)}</title></path>`);
      a0 = a1;
    }
    const ring = total ? '' : `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="#e8edf3" stroke-width="${R - r}"/>`;
    return `<svg viewBox="0 0 160 160" class="she-donut" role="img" aria-label="Enquiries by stage: ${esc(mix.map((m) => `${m.stage} ${m.count}`).join(', '))}">${ring}${parts.join('')}
      <text x="80" y="78" text-anchor="middle" class="she-donut-n">${num(total)}</text><text x="80" y="96" text-anchor="middle" class="she-donut-l">Enquiries</text></svg>`;
  }
  function renderSide() {
    const d = last; const total = d.kpis.total;
    const maxSrc = Math.max(1, ...d.sources.map((s) => s.count));
    document.getElementById('sheSide').innerHTML = `
      <section class="card she-card" aria-labelledby="sheStageT"><h2 id="sheStageT"><span class="she-h-ic">${icon('pie', 16)}</span>Enquiries by Stage</h2>
        <div class="she-donut-wrap">${donut(d.stage_mix, total)}
          <ul class="she-legend">${d.stage_mix.map((m) => `<li><span class="she-dot" style="background:${STAGE[m.key].color}"></span><span class="she-leg-l">${esc(m.stage)}</span><span class="she-leg-v">${num(m.count)} <span class="she-muted">(${m.pct === null ? 0 : Math.round(m.pct)}%)</span></span></li>`).join('')}</ul></div>
      </section>
      <section class="card she-card" aria-labelledby="sheSrcT"><h2 id="sheSrcT"><span class="she-h-ic">${icon('bars', 16)}</span>Top Enquiry Sources</h2>
        ${d.sources.length ? `<ul class="she-srcs">${d.sources.map((s) => `<li title="${esc(`${s.source}: ${s.count} (${s.pct}%)`)}"><span class="she-src-l">${esc(s.source)}</span><span class="she-src-bar"><span style="width:${Math.max(3, (s.count / maxSrc) * 100)}%"></span></span><span class="she-src-v">${num(s.count)} <span class="she-muted">(${s.pct === null ? 0 : Math.round(s.pct)}%)</span></span></li>`).join('')}</ul>` : '<div class="she-empty">No enquiries in this period.</div>'}
      </section>`;
  }

  /* ---------------------------------------------------------------- bottom row */
  function renderBottom() {
    const d = last; const c = d.conversion;
    const todayIso = d.today;
    const h = Math.max(1, c.total);
    const seg = (n, cls) => (n > 0 ? `<span class="she-fun ${cls}" style="--h:${Math.max(10, Math.round((n / h) * 46))}px"></span>` : `<span class="she-fun is-zero ${cls}" style="--h:4px"></span>`);
    document.getElementById('sheBottom').innerHTML = `
      <section class="card she-card" aria-labelledby="sheRecT"><div class="she-card-h"><h2 id="sheRecT"><span class="she-h-ic">${icon('list', 16)}</span>Recent Enquiries</h2><button type="button" class="she-viewall" id="sheRecAll">View All</button></div>
        ${d.recent.length ? `<div class="she-table-wrap"><table class="she-table she-compact"><thead><tr><th scope="col">#</th><th scope="col">Date &amp; Time</th><th scope="col">Customer</th><th scope="col">Product</th><th scope="col">Source</th><th scope="col">Assigned To</th></tr></thead><tbody>
          ${d.recent.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(fmtTime(x.created_at))}</td><th scope="row"><button type="button" class="she-link" data-view-lead="${esc(x.id)}">${esc(x.customer)}</button></th><td>${esc(x.product || '—')}</td><td>${esc(x.source)}</td><td>${esc(x.assigned_to)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="she-empty">No enquiries in this period.</div>'}</section>
      <section class="card she-card" aria-labelledby="sheFuT"><div class="she-card-h"><h2 id="sheFuT"><span class="she-h-ic she-h-red">${icon('bell', 16)}</span>Follow-ups Due</h2><button type="button" class="she-viewall" id="sheFuAll">View All</button></div>
        ${d.followups.length ? `<div class="she-table-wrap"><table class="she-table she-compact"><thead><tr><th scope="col">#</th><th scope="col">Due Date</th><th scope="col">Customer</th><th scope="col">Enquiry ID</th><th scope="col">Assigned To</th><th scope="col">Priority</th></tr></thead><tbody>
          ${d.followups.map((x, i) => `<tr><td>${i + 1}</td><td class="${x.due_date <= todayIso ? 'she-due' : ''}">${esc(fmtIso(x.due_date))}${x.overdue ? '<span class="sr-only"> (overdue)</span>' : ''}</td><th scope="row"><button type="button" class="she-link" data-view-lead="${esc(x.enquiry_id)}">${esc(x.customer)}</button></th><td class="she-mono">${esc(x.enquiry_id)}</td><td>${esc(x.assigned_to)}</td><td>${prioPill(x.priority)}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="she-empty">No open follow-ups.</div>'}</section>
      <section class="card she-card" aria-labelledby="sheConvT"><div class="she-card-h"><h2 id="sheConvT"><span class="she-h-ic she-h-green">${icon('award', 16)}</span>Conversion Summary</h2>
          <label class="she-conv-sel"><span class="sr-only">Conversion period</span><select id="sheConv"><option value="month" ${c.key === 'month' ? 'selected' : ''}>This Month</option><option value="quarter" ${c.key === 'quarter' ? 'selected' : ''}>This Quarter</option><option value="year" ${c.key === 'year' ? 'selected' : ''}>This Financial Year</option></select></label></div>
        <div class="she-conv">
          <div><span>Total Enquiries</span><b>${num(c.total)}</b></div>
          <div><span>Converted to Quote</span><b>${num(c.quoted)}</b><em>${c.quoted_pct === null ? '—' : `${c.quoted_pct}%`}</em></div>
          <div><span>Converted to Order</span><b>${num(c.ordered)}</b><em>${c.ordered_pct === null ? '—' : `${c.ordered_pct}%`}</em></div>
        </div>
        <div class="she-funnel" aria-hidden="true">${seg(c.total, 'she-f1')}${seg(c.quoted, 'she-f2')}${seg(c.ordered, 'she-f3')}</div>
        <div class="she-funnel-l"><span><b>${num(c.total)}</b>Enquiries</span><span><b>${num(c.quoted)}</b>Quotations</span><span><b>${num(c.ordered)}</b>Orders</span></div>
        <p class="she-muted she-conv-note">Enquiries created ${esc(fmtIso(c.from))} - ${esc(fmtIso(c.to))} that have at least one quotation / order.</p>
      </section>`;
    const b = document.getElementById('sheBottom');
    b.querySelectorAll('[data-view-lead]').forEach((x) => x.addEventListener('click', () => openLead(x.dataset.viewLead)));
    document.getElementById('sheRecAll').onclick = () => { Object.assign(st, { tab: 'all', stage: '', page: 1 }); load(true).then(() => document.getElementById('sheMain')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
    document.getElementById('sheFuAll').onclick = () => { if (typeof launchAppView === 'function') launchAppView('dailytracker'); };
    document.getElementById('sheConv').onchange = (e) => { st.conv = e.target.value; load(true); };
  }

  /* ---------------------------------------------------------------- actions */
  async function ensureLeadCached(id) {
    if (typeof cache === 'undefined' || !cache) return false;
    cache.leads = cache.leads || [];
    if (cache.leads.some((l) => l.id === id)) return true;
    try { const lead = await api(`/leads/${encodeURIComponent(id)}`); if (lead && lead.id) { cache.leads.push(lead); return true; } } catch (_) { /* handled below */ }
    return false;
  }
  async function openLead(id) {
    if (!(await ensureLeadCached(id))) { msg(`Could not open ${id}. It may be outside your access.`, 'warn'); return; }
    if (typeof window.openLeadActions === 'function') window.openLeadActions(id);
  }
  async function reassign(id) {
    if (!(await ensureLeadCached(id))) { msg(`Could not open ${id}. It may be outside your access.`, 'warn'); return; }
    if (typeof window.openReassignLeadModal === 'function') window.openReassignLeadModal(id);
  }
  async function setPriority(id, p) {
    try {
      await api(`/state-head/enquiries/${encodeURIComponent(id)}/priority`, { method: 'PATCH', body: { priority: p || null } });
      if (typeof toast === 'function') toast(p ? `${id}: priority set to ${PRIO_LABEL[p]}` : `${id}: priority cleared`, 'ok');
      load(true);
    } catch (e) { msg(`Could not set the priority: ${e.message || 'error'}.`, 'error'); }
  }
  async function exportCsv(onlyPicked) {
    const extra = { page: '1' }; if (onlyPicked) { if (!picked.size) return; extra.ids = [...picked].join(','); }
    const qs = query(extra); qs.delete('page'); qs.delete('per_page');
    try {
      const res = await fetch(`/api/state-head/enquiries/export.csv?${qs}`, { credentials: 'include' });
      if (!res.ok) { const j = await res.json().catch(() => ({})); msg(j.error || 'Export failed.', 'error'); return; }
      const blob = await res.blob(); const a = document.createElement('a');
      const cd = res.headers.get('Content-Disposition') || ''; const m = /filename="([^"]+)"/.exec(cd);
      a.href = URL.createObjectURL(blob); a.download = m ? m[1] : 'enquiries.csv'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      document.querySelectorAll('#sheRoot details[open]').forEach((o) => { o.open = false; });
    } catch (e) { msg('Export failed.', 'error'); }
  }

  /* ---------------------------------------------------------------- activation */
  function activate() {
    const view = document.getElementById('view-enquiries'); if (!view) return;
    if (!isStateHead()) { document.getElementById('sheRoot')?.remove(); view.classList.remove('she-on'); return; }
    const r = root(); shell(r); load(!last);
  }
  function watch() {
    const view = document.getElementById('view-enquiries'); if (!view || view.dataset.sheWatch) return;
    view.dataset.sheWatch = '1';
    let wasActive = view.classList.contains('active');
    new MutationObserver(() => { const now = view.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (view.classList.contains('active')) activate();
    // After the shared modals save (assign, new enquiry, import) app.js calls refresh(); reload this screen too.
    if (typeof window.refresh === 'function' && !window.refresh.__she) {
      const orig = window.refresh;
      const wrapped = async function () { const out = await orig.apply(this, arguments); if (isStateHead() && view.classList.contains('active') && document.getElementById('sheRoot')) load(true); return out; };
      wrapped.__she = true; window.refresh = wrapped;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.sheReload = () => load(true);
  // 3 Dec 2026 (State Head QA: dashboard cards / pipeline stages open their records): open Enquiries on one stage tab,
  // for the dashboard's period. Opening it from the menu afterwards keeps the choice until the filters are cleared.
  window.sheOpenWith = ({ tab = 'all', from = '', to = '' } = {}) => {
    st.tab = tab; st.page = 1;
    if (from && to) { st.preset = 'custom'; st.from = from; st.to = to; }
    const b = document.querySelector('#shdNav [data-shd-view="enquiries"]'); if (b) b.click();
    setTimeout(() => load(true), 50);
  };
})();
