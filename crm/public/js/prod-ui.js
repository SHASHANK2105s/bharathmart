/* Production panel (spec 2.12). Rebuilt 3 Dec 2026 on the earlier 24 Oct panel.
 * Board: the nine spec cards (Waiting for production, Ready to start, In progress, Delayed, Waiting for materials, Waiting for
 * QC, Waiting for testing, Completed, Ready for dispatch), each opening its filtered list, plus filters (date, order,
 * machine category, project manager, status, priority). Screens: Material requests, Workload, Reports (CSV export behind
 * the export right), Technical approval queue (existing screen).
 * Job page tabs: Overview, Plan & tasks, Stages (configurable, assignee / dates / attachments), BOM & materials (issued /
 * pending / available, Material Requests to Stores), Quality (checklist inspections, reinspection), Testing (parameters,
 * approval), Completion & dispatch (completion approval, dispatch readiness, dispatch if authorised, installation),
 * Issues, Technical changes, Documents, History.
 * Data: /api/production-panel and /api/material-requests. No price, order value or payment term is shown. Every rule is
 * enforced by the server; buttons only appear where the server would allow them. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isProduction = () => { const u = me(); return !!u && u.tier === 'production'; };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtWhen = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const isoDay = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const P = {
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>', play: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4V8z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    flask: '<path d="M9 3h6"/><path d="M10 3v6L4 20h16L14 9V3"/>', flag: '<path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', back: '<path d="m15 18-6-6 6-6"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', users: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/><path d="M19 8v6M22 11h-6"/>', chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  // The nine spec cards, then the extra lists.
  const QUEUE = {
    waiting: { label: 'Waiting for production', icon: 'clock', tone: 'slate', foot: 'released, not started' },
    ready: { label: 'Ready to start', icon: 'play', tone: 'blue', foot: 'cleared for production' },
    in_production: { label: 'In progress', icon: 'gear', tone: 'teal', foot: 'on the shop floor' },
    late: { label: 'Delayed', icon: 'alert', tone: 'red', foot: 'past the target date' },
    waiting_materials: { label: 'Waiting for materials', icon: 'box', tone: 'amber', foot: 'requests or BOM lines open' },
    waiting_qc: { label: 'Waiting for QC', icon: 'eye', tone: 'purple', foot: 'inspection due or failed' },
    waiting_testing: { label: 'Waiting for testing', icon: 'flask', tone: 'purple', foot: 'test due or to approve' },
    completed: { label: 'Completed', icon: 'flag', tone: 'green', foot: 'completion approved' },
    dispatch: { label: 'Ready for dispatch', icon: 'truck', tone: 'green', foot: 'all checks met' },
    clearance: { label: 'Technical clearance', icon: 'shield', tone: 'slate', foot: 'approvals or advance pending' },
    blocked: { label: 'Blocked', icon: 'alert', tone: 'red', foot: 'shortage, issue, hold or change' },
    installation: { label: 'Installation', icon: 'truck', tone: 'purple', foot: 'dispatched, not installed' },
    all: { label: 'All jobs', icon: 'list', tone: 'slate', foot: 'confirmed orders' },
  };
  const CARDS = ['waiting', 'ready', 'in_production', 'late', 'waiting_materials', 'waiting_qc', 'waiting_testing', 'completed', 'dispatch'];
  const EXTRA = ['clearance', 'blocked', 'installation', 'all'];
  const TABS = [['overview', 'Overview'], ['plan', 'Plan & tasks'], ['stages', 'Stages'], ['materials', 'BOM & materials'], ['quality', 'Quality'], ['testing', 'Testing'], ['completion', 'Completion & dispatch'], ['issues', 'Issues'], ['changes', 'Technical changes'], ['documents', 'Documents'], ['history', 'History']];
  const STAGE_LABEL = { pending: 'Not started', in_progress: 'In progress', done: 'Done', not_required: 'Not required' };
  const MAT_LABEL = { required: 'Required', ordered: 'Ordered', short: 'Short', available: 'Available', received: 'Received', issued: 'Issued to job' };
  const MR_LABEL = { submitted: 'Submitted', under_review: 'Under review', available: 'Available', partially_issued: 'Partially issued', issued: 'Issued', purchase_required: 'Purchase required', rejected: 'Rejected', completed: 'Completed' };
  const GATE_NOTE = { materials: 'Needs every BOM line available and every Material Request line issued.', qc: 'Needs a passed quality inspection (Quality tab).', testing: 'Needs an approved machine test (Testing tab).', completion: 'Set by the completion approval (Completion & dispatch tab).', dispatch: 'Needs every dispatch-readiness check (Completion & dispatch tab).' };
  const QC_TEMPLATE = ['Dimensions as per approved drawing', 'Welding, finish and paint', 'Guarding and safety', 'Electrical wiring and earthing', 'Pneumatics and leaks', 'Labelling and name plate'];
  const TEST_TEMPLATE = [['Speed', 'PPM'], ['Fill weight accuracy', 'g'], ['Seal strength / leak test', ''], ['Power consumption', 'kW'], ['Air pressure', 'bar']];

  let st = { screen: 'board', queue: null, page: 1, search: '', filters: {}, job: null, tab: 'overview', full: false, mrStatus: 'open', mrOpen: null, report: 'status', rq: {} };
  let last = null; let detail = null; let loading = false; let mrOptions = null;

  const view = () => document.getElementById('view-production');
  function root() {
    const v = view(); if (!v) return null;
    let r = document.getElementById('prodRoot');
    if (!r) { r = document.createElement('div'); r.id = 'prodRoot'; r.className = 'prod-root'; v.insertBefore(r, v.firstChild); }
    return r;
  }
  function setFull(full) {
    st.full = full; const v = view(); if (!v) return;
    v.classList.toggle('prod-on', !full);
    let back = document.getElementById('prodBackBar');
    if (full && !back) {
      back = document.createElement('div'); back.id = 'prodBackBar'; back.className = 'prod-back';
      back.innerHTML = '<button type="button" class="btn btn-primary btn-sm" id="prodBackBtn">Back to Production panel</button><span class="prod-muted">Technical approval queue (the 7 post-order approvals)</span>';
      v.insertBefore(back, v.firstChild); document.getElementById('prodBackBtn').onclick = () => { setFull(false); load(); };
    }
    if (back) back.hidden = !full;
    if (full && typeof window.renderProduction === 'function') window.renderProduction();
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1>Production</h1><p class="prod-sub">Released orders from technical clearance to completion and dispatch readiness. Prices, discounts and payment terms are not shown here.</p></div>
        <div class="prod-head-ctl" role="toolbar" aria-label="Production screens">
          <button type="button" class="btn btn-ghost prod-btn" data-screen="board">${icon('list', 16)} Jobs</button>
          <button type="button" class="btn btn-ghost prod-btn" data-screen="mrs">${icon('box', 16)} Material requests</button>
          <button type="button" class="btn btn-ghost prod-btn" data-screen="workload">${icon('users', 16)} Workload</button>
          <button type="button" class="btn btn-ghost prod-btn" data-screen="reports">${icon('chart', 16)} Reports</button>
          <button type="button" class="btn btn-ghost prod-btn" id="prodFull">${icon('shield', 16)} Technical approval queue</button></div></header>
      <div id="prodStatus" role="status" aria-live="polite"></div>
      <div id="prodBoard"><div class="prod-kpis prod-kpis-9" id="prodKpis" role="tablist" aria-label="Production dashboard"></div><div id="prodSummary"></div><div id="prodList"></div></div>
      <div id="prodScreen" hidden></div>
      <div id="prodJob" hidden></div>`;
    document.getElementById('prodFull').onclick = () => setFull(true);
    r.querySelectorAll('[data-screen]').forEach((b) => b.addEventListener('click', () => go(b.dataset.screen)));
  }
  function msg(t, tone) { const el = document.getElementById('prodStatus'); if (!el) return; el.className = t ? `prod-status prod-status-${tone || 'info'}` : ''; el.textContent = t || ''; }
  function show(which) {
    document.getElementById('prodBoard').hidden = which !== 'board';
    document.getElementById('prodScreen').hidden = which !== 'screen';
    document.getElementById('prodJob').hidden = which !== 'job';
    document.querySelectorAll('#prodRoot [data-screen]').forEach((b) => b.classList.toggle('on', b.dataset.screen === (st.job ? 'board' : st.screen)));
  }
  function go(screen) { st.screen = screen; st.job = null; detail = null; st.mrOpen = null; if (screen === 'board') load(); else loadScreen(); }

  /* ------------------------------------------------------------------ board */
  async function load() {
    if (loading) return; loading = true;
    if (st.job) { loading = false; return openJob(st.job, true); }
    if (st.screen !== 'board') { loading = false; return loadScreen(); }
    const qs = new URLSearchParams({ page: String(st.page) }); if (st.queue) qs.set('queue', st.queue); if (st.search) qs.set('search', st.search);
    Object.entries(st.filters).forEach(([k, v]) => { if (v) qs.set(k, v); });
    if (!last) document.getElementById('prodKpis').innerHTML = '<div class="prod-kpi prod-skel"></div>'.repeat(9);
    try {
      const data = await api(`/production-panel?${qs}`);
      last = data; st.queue = data.queue; st.page = data.page; msg('');
      if (!st.job && st.screen === 'board') renderBoard();
    }
    catch (e) { msg(e.status === 403 ? 'You do not have access to the Production panel.' : `Could not load the Production panel: ${e.message || 'error'}.`, 'error'); }
    finally { loading = false; }
  }
  const sel = (id, map, cur, any) => `<select id="${id}">${any ? `<option value="">${esc(any)}</option>` : ''}${Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(cur || '') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  function renderBoard() {
    const d = last; const k = d.kpis; const f = d.filters || {}; const fo = d.filter_options || {};
    show('board');
    document.getElementById('prodKpis').innerHTML = CARDS.map((key) => { const q = QUEUE[key]; return `<button type="button" role="tab" aria-selected="${d.queue === key}" class="prod-kpi prod-t-${q.tone} ${d.queue === key ? 'active' : ''}" data-queue="${key}">
      <span class="prod-kpi-ic">${icon(q.icon, 20)}</span><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(q.label)}</span><span class="prod-kpi-v">${num(d.counts[key])}</span><span class="prod-kpi-f">${esc(q.foot)}</span></span></button>`; }).join('');
    document.querySelectorAll('#prodKpis [data-queue]').forEach((b) => b.addEventListener('click', () => { st.queue = b.dataset.queue; st.page = 1; load(); }));
    const chip = (label, value, tone) => `<li class="prod-chip ${value ? `prod-chip-${tone}` : ''}"><b>${num(value)}</b> ${esc(label)}</li>`;
    const extra = EXTRA.map((key) => `<button type="button" class="prod-qlink ${d.queue === key ? 'on' : ''}" data-queue="${key}">${esc(QUEUE[key].label)} <b>${num(d.counts[key])}</b></button>`).join('');
    document.getElementById('prodSummary').innerHTML = `<div class="prod-qlinks" aria-label="Other lists">${extra}</div><ul class="prod-chips" aria-label="At a glance">${chip('due in the next 7 days', k.due_this_week, 'amber')}${chip('material lines short', k.shortages, 'red')}${chip('open issues', k.open_issues, 'red')}${chip('technical changes awaiting approval', k.pending_changes, 'purple')}${chip('jobs without a target date', k.no_target, 'slate')}</ul>`;
    document.querySelectorAll('#prodSummary [data-queue]').forEach((b) => b.addEventListener('click', () => { st.queue = b.dataset.queue; st.page = 1; load(); }));
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    const pms = Object.fromEntries((fo.project_managers || []).map((p) => [p.id, p.name]));
    const machines = Object.fromEntries((fo.machines || []).map((m) => [m, m]));
    const active = Object.values(f).some(Boolean);
    document.getElementById('prodList').innerHTML = `<section class="card prod-list" aria-label="${esc(QUEUE[d.queue].label)}">
      <form class="prod-filters" id="prodFilterForm" role="search"><h2>${icon(QUEUE[d.queue].icon, 18)} ${esc(QUEUE[d.queue].label)} <span class="prod-count">${num(d.total)}</span></h2>
        <label class="prod-search">${icon('search', 16)}<input type="search" id="prodSearch" placeholder="Search order, customer, machine, city..." value="${esc(st.search)}" aria-label="Search jobs"></label>
        <button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Search</button></form>
      <form class="prod-fbar" id="prodFbar" aria-label="Filters">
        <label>From<input type="date" id="pfFrom" value="${esc(f.from || '')}"></label><label>To<input type="date" id="pfTo" value="${esc(f.to || '')}"></label>
        <label>Order no.<input type="text" id="pfOrder" value="${esc(f.order || '')}" maxlength="40" placeholder="ORD-"></label>
        <label>Machine category${sel('pfMachine', machines, f.machine, 'All')}</label><label>Project manager${sel('pfPm', pms, f.pm, 'All')}</label>
        <label>Status${sel('pfStatus', fo.statuses || {}, f.status, 'All')}</label><label>Priority${sel('pfPriority', fo.priorities || {}, f.priority, 'All')}</label>
        <span class="prod-fbar-b"><button type="submit" class="btn btn-ghost prod-btn btn-sm">Apply</button>${active ? '<button type="button" class="prod-act" id="pfClear">Clear filters</button>' : ''}</span></form>
      ${d.items.length ? jobTable(d) : `<div class="prod-empty">${active ? 'No job matches these filters.' : d.queue === 'late' ? 'No job is past its target date.' : 'No jobs in this list.'}</div>`}
      <div class="prod-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)}</span><span class="prod-pages">${pager(d.page, d.pages)}</span></div></section>`;
    const L = document.getElementById('prodList');
    document.getElementById('prodFilterForm').onsubmit = (e) => { e.preventDefault(); st.search = document.getElementById('prodSearch').value.trim(); st.page = 1; load(); };
    document.getElementById('prodFbar').onsubmit = (e) => { e.preventDefault(); st.filters = { from: val('pfFrom'), to: val('pfTo'), order: val('pfOrder'), machine: val('pfMachine'), pm: val('pfPm'), status: val('pfStatus'), priority: val('pfPriority') }; st.page = 1; load(); };
    document.getElementById('pfClear')?.addEventListener('click', () => { st.filters = {}; st.page = 1; load(); });
    L.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(); }));
    L.querySelectorAll('tr[data-job]').forEach((tr) => tr.addEventListener('click', () => openJob(tr.dataset.job)));
    L.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openJob(b.dataset.open); }));
  }
  function phasePill(r) {
    const tone = r.on_hold ? 'hold' : r.phase === 'clearance' ? 'slate' : r.phase === 'ready' ? 'blue' : r.phase === 'in_production' ? 'teal' : r.phase === 'dispatch' ? 'green' : r.phase === 'installation' ? 'purple' : 'done';
    return `<span class="prod-pill prod-p-${tone}">${esc(r.status)}</span>${r.late ? ' <span class="prod-pill prod-p-late">Late</span>' : ''}`;
  }
  const prioPill = (p) => `<span class="prod-pill prod-pr-${esc(p || 'normal')}">${esc({ low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }[p || 'normal'] || p)}</span>`;
  const progress = (p) => `<span class="prod-prog" title="${p.done} of ${p.total} stages"><span style="width:${p.total ? Math.round((p.done / p.total) * 100) : 0}%"></span></span><span class="prod-muted">${p.done}/${p.total}</span>`;
  function jobTable(d) {
    const head = ['Job', 'Machine', 'Priority', 'Status', 'Stages', 'Target date', 'Materials', 'Issues', 'Next step'];
    return `<div class="prod-table-wrap"><table class="prod-table"><thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${d.items.map((r) => `<tr data-job="${esc(r.id)}">
      <th scope="row"><button type="button" class="prod-link" data-open="${esc(r.id)}">${esc(r.customer)}</button><div class="prod-muted">${esc(r.id)}${r.city || r.state ? ` · ${esc([r.city, r.state].filter(Boolean).join(', '))}` : ''}</div></th>
      <td class="prod-wrap">${esc(r.item || '—')}${r.quantity > 1 ? ` × ${num(r.quantity)}` : ''}${r.machine_category ? `<div class="prod-muted">${esc(r.machine_category)}</div>` : ''}</td>
      <td>${prioPill(r.priority)}${r.project_manager ? `<div class="prod-muted">${esc(r.project_manager)}</div>` : ''}</td>
      <td>${phasePill(r)}${r.current_stage_label && r.phase === 'in_production' ? '' : ''}</td><td class="prod-nowrap">${progress(r.progress)}</td>
      <td class="prod-nowrap">${r.target_date ? `<span class="${r.late ? 'prod-late' : ''}">${esc(fmtDay(r.target_date))}</span>` : '<span class="prod-muted">Not set</span>'}</td>
      <td class="prod-nowrap">${r.materials.total ? `${num(r.materials.ready)}/${num(r.materials.total)} ready${r.materials.short ? `<div class="prod-bad">${num(r.materials.short)} short</div>` : ''}` : '<span class="prod-muted">No BOM yet</span>'}${r.open_material_requests ? `<div class="prod-purple">${num(r.open_material_requests)} on request</div>` : ''}</td>
      <td class="prod-nowrap">${r.open_issues ? `<span class="prod-bad">${num(r.open_issues)} open</span>` : '<span class="prod-muted">None</span>'}${r.pending_changes ? `<div class="prod-purple">${num(r.pending_changes)} change pending</div>` : ''}</td>
      <td class="prod-wrap">${esc(r.next)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function pager(page, pages) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="prod-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `data-pg="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    let out = btn(page - 1, '‹', 'Previous page', page <= 1);
    for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) out += btn(p, p, `Page ${p}`, false, p === page);
    return out + btn(page + 1, '›', 'Next page', page >= pages);
  }

  /* ------------------------------------------------------------------ screens: material requests, workload, reports */
  async function loadScreen() {
    show('screen');
    const S = document.getElementById('prodScreen');
    S.innerHTML = '<div class="prod-empty">Loading…</div>';
    try {
      if (st.screen === 'mrs') {
        const data = await api(`/material-requests?status=${encodeURIComponent(st.mrStatus)}`);
        const tabs = [['open', 'Open'], ['awaiting_review', 'Waiting for Stores'], ['partially_issued', 'Partially issued'], ['purchase_required', 'Purchase required'], ['issued', 'Issued'], ['completed', 'Completed'], ['rejected', 'Rejected'], ['all', 'All']];
        S.innerHTML = `<section class="card prod-list"><h2>${icon('box', 18)} Material requests <span class="prod-count">${num(data.total)}</span></h2>
          <p class="prod-muted">One record shared with Purchase / Stores. Stores reviews, issues or sends to purchase; Production sees the result here. Raise a request from a job: BOM & materials.</p>
          <div class="prod-qlinks">${tabs.map(([k, l]) => `<button type="button" class="prod-qlink ${st.mrStatus === k ? 'on' : ''}" data-mrs="${k}">${esc(l)}${data.counts && data.counts[k] != null ? ` <b>${num(data.counts[k])}</b>` : ''}</button>`).join('')}</div>
          ${data.items.length ? mrTable(data.items) : '<div class="prod-empty">No material requests in this list.</div>'}
          <div id="prodMrDetail"></div></section>`;
        S.querySelectorAll('[data-mrs]').forEach((b) => b.addEventListener('click', () => { st.mrStatus = b.dataset.mrs; st.mrOpen = null; loadScreen(); }));
        S.querySelectorAll('[data-mr]').forEach((b) => b.addEventListener('click', () => openMr(b.dataset.mr, 'prodMrDetail')));
        if (st.mrOpen) openMr(st.mrOpen, 'prodMrDetail');
      } else if (st.screen === 'workload') {
        const w = await api('/production-panel/workload');
        S.innerHTML = `<section class="card prod-list"><h2>${icon('users', 18)} Employee workload</h2>
          <p class="prod-muted">Open tasks and stages assigned to each person. ${w.unassigned ? `<b>${num(w.unassigned)}</b> open task${w.unassigned > 1 ? 's have' : ' has'} no one assigned.` : ''}</p>
          ${w.employees.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Employee</th><th scope="col">Open tasks</th><th scope="col">In progress</th><th scope="col">Late</th><th scope="col">Due in 7 days</th><th scope="col">Jobs</th><th scope="col">Open stages</th><th scope="col">Late stages</th></tr></thead><tbody>
            ${w.employees.map((e) => `<tr><th scope="row">${esc(e.name)}</th><td>${num(e.open)}</td><td>${num(e.in_progress)}</td><td class="${e.late ? 'prod-bad' : ''}">${num(e.late)}</td><td>${num(e.due_7d)}</td><td>${num(e.jobs)}</td><td>${num(e.stages)}</td><td class="${e.late_stages ? 'prod-bad' : ''}">${num(e.late_stages)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No tasks or stages are assigned yet. Assign them on a job: Plan & tasks and Stages.</div>'}
          <h2>${icon('gear', 18)} Machine / workstation load</h2>
          ${w.machines.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Machine / workstation</th><th scope="col">Open tasks</th><th scope="col">In progress</th><th scope="col">Late</th><th scope="col">Jobs</th></tr></thead><tbody>
            ${w.machines.map((m) => `<tr><th scope="row">${esc(m.name)}</th><td>${num(m.open)}</td><td>${num(m.in_progress)}</td><td class="${m.late ? 'prod-bad' : ''}">${num(m.late)}</td><td>${num(m.jobs)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prod-muted">Machine load is shown when tasks name a machine or workstation.</p>'}
          <h2>${icon('alert', 18)} Late tasks</h2>
          ${w.late_tasks.length ? `<ul class="prod-recs">${w.late_tasks.map((t) => `<li><div class="prod-rec-h"><button type="button" class="prod-link" data-open="${esc(t.order_id)}">${esc(t.order_id)}</button><b>${esc(t.title)}</b><span class="prod-muted">${esc(t.assignee || 'Unassigned')} · due ${esc(fmtDay(t.planned_end))}</span></div></li>`).join('')}</ul>` : '<p class="prod-muted">No late tasks.</p>'}</section>`;
        S.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openJob(b.dataset.open)));
      } else if (st.screen === 'reports') {
        const qs = new URLSearchParams({ kind: st.report }); Object.entries(st.rq).forEach(([k, v]) => { if (v) qs.set(k, v); });
        const r = await api(`/production-panel/reports?${qs}`);
        S.innerHTML = `<section class="card prod-list"><h2>${icon('chart', 18)} Production reports</h2>
          <form class="prod-fbar" id="prodRepForm"><label>Report${sel('prKind', r.reports, r.kind)}</label>
            <label>From<input type="date" id="prFrom" value="${esc(st.rq.from || '')}"></label><label>To<input type="date" id="prTo" value="${esc(st.rq.to || '')}"></label>
            <label>Order<input type="text" id="prOrder" value="${esc(st.rq.order || '')}" maxlength="40"></label><label>Machine<input type="text" id="prMachine" value="${esc(st.rq.machine || '')}" maxlength="60"></label>
            <label>Status${sel('prStatus', { clearance: 'Awaiting clearance', ready: 'Ready to start', in_production: 'In production', dispatch: 'Ready for dispatch', installation: 'Installation', done: 'Installed' }, st.rq.status, 'All')}</label>
            <span class="prod-fbar-b"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Show</button>${r.can_export ? `<a class="btn btn-ghost prod-btn btn-sm" id="prExport" href="/api/production-panel/reports/export?${esc(qs.toString())}">Export to Excel (CSV)</a>` : '<span class="prod-muted">Export needs the export right.</span>'}</span></form>
          <h3>${esc(r.title)} <span class="prod-count">${num(r.total)}</span></h3>
          ${r.rows.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${r.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((row) => `<tr>${row.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td class="prod-wrap">${esc(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">Nothing to show for these filters.</div>'}</section>`;
        document.getElementById('prodRepForm').onsubmit = (e) => { e.preventDefault(); st.report = val('prKind'); st.rq = { from: val('prFrom'), to: val('prTo'), order: val('prOrder'), machine: val('prMachine'), status: val('prStatus') }; loadScreen(); };
        document.getElementById('prKind').onchange = () => { st.report = val('prKind'); loadScreen(); };
      }
    } catch (e) { S.innerHTML = `<div class="prod-empty">${esc(e.message || 'Could not load this screen.')}</div>`; }
  }
  function mrTable(items) {
    return `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Request</th><th scope="col">Order</th><th scope="col">Materials</th><th scope="col">Priority</th><th scope="col">Required by</th><th scope="col">Status</th></tr></thead><tbody>
      ${items.map((m) => `<tr><th scope="row"><button type="button" class="prod-link" data-mr="${esc(m.id)}">${esc(m.id)}</button><div class="prod-muted">${esc(m.requested_by_name || '')} · ${esc(fmtDay(m.requested_at))}</div></th>
        <td>${esc(m.order_id || '—')}${m.customer ? `<div class="prod-muted">${esc(m.customer)}</div>` : ''}</td>
        <td class="prod-wrap">${m.lines.slice(0, 3).map((l) => `${esc(l.description)}: ${num(l.qty_issued)}/${num(l.qty_requested)}`).join('<br>')}${m.lines.length > 3 ? `<div class="prod-muted">+${m.lines.length - 3} more</div>` : ''}</td>
        <td>${prioPill(m.priority)}</td><td class="prod-nowrap ${m.overdue ? 'prod-late' : ''}">${esc(fmtDay(m.required_by))}</td><td><span class="prod-pill prod-mr-${esc(m.status)}">${esc(MR_LABEL[m.status] || m.status)}</span></td></tr>`).join('')}</tbody></table></div>`;
  }
  async function openMr(id, hostId) {
    st.mrOpen = id;
    const H = document.getElementById(hostId); if (!H) return;
    H.innerHTML = '<div class="prod-empty">Loading request…</div>';
    try {
      const m = await api(`/material-requests/${encodeURIComponent(id)}`);
      const c = m.can || {};
      H.innerHTML = `<div class="prod-mr card"><div class="prod-rec-h"><b>${esc(m.id)}</b><span class="prod-pill prod-mr-${esc(m.status)}">${esc(m.status_label)}</span>${prioPill(m.priority)}<span class="prod-muted">${esc(m.department_label)}${m.order_id ? ` · order ${esc(m.order_id)}` : ''} · required by ${esc(fmtDay(m.required_by))}</span><button type="button" class="prod-act" data-mrclose>Close</button></div>
        ${m.reason ? `<p>${esc(m.reason)}</p>` : ''}${m.stage ? `<p class="prod-muted">Stage: ${esc(m.stage)}</p>` : ''}${m.rejected_reason ? `<p class="prod-bad">Rejected: ${esc(m.rejected_reason)}</p>` : ''}
        <div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Material</th><th scope="col">Code</th><th scope="col">Requested</th><th scope="col">Issued</th><th scope="col">Pending</th><th scope="col">Available</th><th scope="col">Status</th></tr></thead><tbody>
          ${m.lines.map((l) => `<tr><th scope="row">${esc(l.description)}${l.qty_original !== l.qty_requested ? `<div class="prod-muted">originally ${num(l.qty_original)}</div>` : ''}</th><td>${esc(l.item_code || '—')}</td><td>${num(l.qty_requested)} ${esc(l.unit || '')}</td><td>${num(l.qty_issued)}</td><td>${num(l.qty_pending)}</td><td>${l.available_stock != null ? num(l.available_stock) : '—'}</td><td><span class="prod-pill">${esc(l.status_label)}</span>${l.pr_id ? `<div class="prod-muted">${esc(l.pr_id)}</div>` : ''}${l.decision_note ? `<div class="prod-muted">${esc(l.decision_note)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
        ${m.issues.length ? `<h4>Issued by Stores</h4><ul class="prod-recs">${m.issues.map((i) => `<li>${esc(i.id)}: ${num(i.qty)} of ${esc((m.lines.find((l) => l.id === i.line_id) || {}).description || '')} · ${esc(fmtWhen(i.created_at))} by ${esc(i.issued_by_name || '')}${i.received_by ? ` · received by ${esc(i.received_by)}` : ''}${i.location ? ` · ${esc(i.location)}` : ''}</li>`).join('')}</ul>` : ''}
        ${m.returns.length ? `<h4>Returns</h4><ul class="prod-recs">${m.returns.map((r) => `<li>${esc(r.id)}: ${num(r.qty)} (${esc(r.condition)}) · ${esc(r.inspection.replace(/_/g, ' '))}${r.qty_accepted != null ? `, ${num(r.qty_accepted)} back in stock` : ''}${r.inspection_note ? ` · ${esc(r.inspection_note)}` : ''}</li>`).join('')}</ul>` : ''}
        ${m.adjustments.length ? `<h4>Quantity changes</h4><ul class="prod-recs">${m.adjustments.map((a) => `<li>${num(a.old_qty)} → ${num(a.new_qty)}: ${esc(a.reason)} · ${esc(a.status)}${a.decided_by_name ? ` by ${esc(a.decided_by_name)}` : ''}</li>`).join('')}</ul>` : ''}
        ${c.return ? `<form class="prod-form" id="mrRetForm"><b class="prod-f-wide">Return material to Stores</b>${field('From issue', `<select id="mrRetIssue">${m.issues.map((i) => `<option value="${esc(i.id)}">${esc(i.id)} (${num(i.qty)})</option>`).join('')}</select>`)}${field('Quantity', '<input type="number" id="mrRetQty" min="1" step="1">')}${field('Condition', '<select id="mrRetCond"><option value="good">Good</option><option value="damaged">Damaged</option><option value="unusable">Unusable</option></select>')}${field('Remarks', '<input type="text" id="mrRetRem" maxlength="500">', 'prod-f-wide')}<button type="submit" class="btn btn-ghost prod-btn">Record return</button><p class="prod-muted prod-f-wide">Stock changes only after Stores inspects the return.</p></form>` : ''}
        ${c.adjust ? `<form class="prod-form" id="mrAdjForm"><b class="prod-f-wide">Ask to change a quantity</b>${field('Line', `<select id="mrAdjLine">${m.lines.filter((l) => l.status !== 'rejected').map((l) => `<option value="${l.id}">${esc(l.description)} (${num(l.qty_requested)})</option>`).join('')}</select>`)}${field('New quantity', '<input type="number" id="mrAdjQty" min="1" step="1">')}${field('Reason', '<input type="text" id="mrAdjWhy" maxlength="500">', 'prod-f-wide')}<button type="submit" class="btn btn-ghost prod-btn">Send for approval</button></form>` : ''}
        ${c.complete ? '<p><button type="button" class="btn btn-primary prod-btn-primary" id="mrComplete">Mark received and complete</button></p>' : ''}
        <div class="prod-err" id="mrErr" role="alert"></div></div>`;
      const refresh = async () => { if (st.job) { await openJob(st.job, true); } else { await loadScreen(); } };
      const run = async (path, body, ok) => { document.getElementById('mrErr').textContent = ''; try { await api(path, { method: 'POST', body }); if (typeof toast === 'function') toast(ok, 'ok'); st.mrOpen = id; await refresh(); } catch (e) { const el = document.getElementById('mrErr'); if (el) el.textContent = e.message || 'Could not save.'; } };
      H.querySelector('[data-mrclose]').onclick = () => { st.mrOpen = null; H.innerHTML = ''; };
      const f1 = document.getElementById('mrRetForm'); if (f1) f1.onsubmit = (e) => { e.preventDefault(); run(`/material-requests/${encodeURIComponent(id)}/returns`, { issue_id: val('mrRetIssue'), qty: Number(val('mrRetQty')), condition: val('mrRetCond'), remarks: val('mrRetRem') }, 'Return recorded'); };
      const f2 = document.getElementById('mrAdjForm'); if (f2) f2.onsubmit = (e) => { e.preventDefault(); run(`/material-requests/${encodeURIComponent(id)}/adjustments`, { line_id: Number(val('mrAdjLine')), new_qty: Number(val('mrAdjQty')), reason: val('mrAdjWhy') }, 'Change sent for approval'); };
      const b3 = document.getElementById('mrComplete'); if (b3) b3.onclick = () => run(`/material-requests/${encodeURIComponent(id)}/complete`, {}, 'Request completed');
    } catch (e) { H.innerHTML = `<div class="prod-empty">${esc(e.message || 'Could not load the request.')}</div>`; }
  }

  /* ------------------------------------------------------------------ job page */
  async function openJob(id, keepTab) {
    st.job = id; if (!keepTab) { st.tab = 'overview'; st.mrOpen = null; }
    const J = document.getElementById('prodJob'); show('job');
    if (!detail || detail.job.id !== id) J.innerHTML = '<div class="prod-empty">Loading job…</div>';
    try {
      detail = await api(`/production-panel/jobs/${encodeURIComponent(id)}`);
      if (detail.can_edit && !mrOptions) { try { mrOptions = (await api('/material-requests/options')).items || []; } catch (_) { mrOptions = []; } }
      msg(''); renderJob();
    }
    catch (e) { J.innerHTML = `<div class="prod-empty">${esc(e.status === 404 ? 'This job is not available to you.' : `Could not load the job: ${e.message || 'error'}`)}</div><p><button type="button" class="btn btn-ghost prod-btn" id="prodBackJobs">${icon('back', 16)} Back to jobs</button></p>`; document.getElementById('prodBackJobs').onclick = closeJob; }
  }
  function closeJob() { st.job = null; detail = null; st.mrOpen = null; if (st.screen === 'board') load(); else loadScreen(); }
  function renderJob() {
    const d = detail; const j = d.job; const edit = d.can_edit;
    const actions = [];
    if (edit && j.phase === 'ready') actions.push('<button type="button" class="btn btn-primary prod-btn-primary" data-act="start">Start production</button>');
    if (edit && j.phase === 'in_production') actions.push(j.on_hold ? '<button type="button" class="btn btn-primary prod-btn-primary" data-act="resume">Resume job</button>' : '<button type="button" class="btn btn-ghost prod-btn" data-act="hold">Put on hold</button>');
    if (d.can_dispatch && j.phase === 'dispatch') actions.push('<button type="button" class="btn btn-primary prod-btn-primary" data-act="godispatch">Record dispatch</button>');
    const counts = {
      materials: d.materials.length, quality: d.inspections.filter((x) => x.needs_reinspection).length, testing: d.tests.filter((x) => x.status === 'submitted').length,
      issues: d.issues.filter((x) => x.status === 'open').length, changes: d.changes.filter((x) => x.status === 'pending').length, documents: d.documents.filter((x) => !x.superseded).length, plan: d.tasks.filter((t) => t.status !== 'done').length,
    };
    document.getElementById('prodJob').innerHTML = `
      <button type="button" class="prod-backlink" id="prodBackJobs">${icon('back', 16)} ${st.screen === 'board' ? 'All jobs' : 'Back'}</button>
      <section class="card prod-jhead" aria-labelledby="prodJobT">
        <div class="prod-jtitle"><div><h2 id="prodJobT">${esc(j.customer)}</h2><p class="prod-muted">${esc(j.id)} · ${esc(j.item || 'Machine')}${j.quantity > 1 ? ` × ${num(j.quantity)}` : ''}${j.machine_category ? ` · ${esc(j.machine_category)}` : ''} · ${esc([j.city, j.state].filter(Boolean).join(', ') || 'Location not recorded')} · Sales owner ${esc(j.owner)}</p></div>
          <div class="prod-jacts">${actions.join('')}</div></div>
        <div class="prod-jstat">${phasePill(j)} ${prioPill(d.plan.priority)}${d.plan.status === 'confirmed' ? ' <span class="prod-pill prod-p-green">Plan confirmed</span>' : ''}${d.completion.status === 'approved' ? ' <span class="prod-pill prod-p-green">Production completed</span>' : d.completion.status === 'submitted' ? ' <span class="prod-pill prod-p-amber">Completion to approve</span>' : ''}${j.on_hold ? `<span class="prod-hold-note">On hold: ${esc(j.hold_reason || '')}</span>` : ''}</div>
        <dl class="prod-facts">
          <div><dt>Order date</dt><dd>${esc(fmtDay(j.order_date))}</dd></div>
          <div><dt>Required delivery</dt><dd>${esc(fmtDay(j.agreed_delivery_date))}</dd></div>
          <div><dt>Target completion</dt><dd class="${j.late ? 'prod-late' : ''}">${j.target_date ? esc(fmtDay(j.target_date)) : 'Not set'}${j.late ? ' (late)' : ''}</dd></div>
          <div><dt>Current stage</dt><dd>${esc(j.current_stage_label || '—')}</dd></div>
          <div><dt>Stages</dt><dd>${progress(j.progress)}</dd></div>
          <div><dt>Project manager</dt><dd>${esc(d.plan.project_manager || 'Not set')}</dd></div>
        </dl>
        <div class="prod-err" id="prodJobErr" role="alert"></div>
      </section>
      <div class="prod-tabs prod-tabs-wrap" role="tablist" aria-label="Job sections">${TABS.map(([k, label]) => `<button type="button" role="tab" id="prodTab-${k}" aria-selected="${st.tab === k}" aria-controls="prodPane" class="prod-tab ${st.tab === k ? 'on' : ''}" data-tab="${k}">${esc(label)}${counts[k] ? ` <span class="prod-tab-n">${num(counts[k])}</span>` : ''}</button>`).join('')}</div>
      <section class="card prod-pane" id="prodPane" role="tabpanel" aria-labelledby="prodTab-${st.tab}">${pane()}</section>`;
    document.getElementById('prodBackJobs').onclick = closeJob;
    document.querySelectorAll('#prodJob [data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; renderJob(); }));
    document.querySelectorAll('#prodJob [data-act]').forEach((b) => b.addEventListener('click', () => headAction(b.dataset.act)));
    wirePane();
    if (st.tab === 'materials' && st.mrOpen) openMr(st.mrOpen, 'prodJobMr');
  }
  function err(t) { const e = document.getElementById('prodPaneErr') || document.getElementById('prodJobErr'); if (e) e.textContent = t || ''; }
  async function act(path, opts, okText) {
    err('');
    try {
      const out = await api(path, opts);
      if (out && out.job && out.stages) { detail = out; renderJob(); } else await openJob(st.job, true);
      if (okText && typeof toast === 'function') toast(okText, 'ok');
      return out || true;
    } catch (e) { err(e.message || 'Could not save.'); return false; }
  }
  const J = (p) => `/production-panel/jobs/${encodeURIComponent(st.job)}${p || ''}`;
  async function headAction(a) {
    if (a === 'start') {
      err('');
      try { await api(`/orders/${encodeURIComponent(st.job)}`, { method: 'PATCH', body: { stage: 'Production & Dispatch' } }); }
      catch (e) { const pend = e.data && e.data.pending_approvals; err(`${e.message || 'Could not start production.'}${pend && pend.length ? ` (${pend.map((x) => x.replace(/_/g, ' ')).join(', ')})` : ''}`); return; }
      await act(J('/started'), { method: 'POST', body: {} }, 'Production started');
    } else if (a === 'hold') { st.tab = 'overview'; renderJob(); document.getElementById('prodHoldReason')?.focus(); }
    else if (a === 'resume') await act(J(), { method: 'PATCH', body: { hold: false } }, 'Job resumed');
    else if (a === 'godispatch') { st.tab = 'completion'; renderJob(); }
  }

  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  // 23 Dec 2026 (owner decision G): the OFFICIAL delivery (date + proof), recorded here by authorised Dispatch staff; the
  // dealer's acknowledgement and delivery issues on this order, answered here.
  function deliveryBlock(ds) {
    const dv = ds.delivery || {}; const reps = ds.dealer_reports || [];
    const rec = dv.delivered ? `<dl class="prod-kv"><dt>Delivered on</dt><dd>${esc(fmtDay(dv.at))}</dd><dt>Source</dt><dd>${esc(dv.source_label || '')}${dv.recorded_by ? ` · ${esc(dv.recorded_by)}` : ''}</dd>${dv.received_by ? `<dt>Received by</dt><dd>${esc(dv.received_by)}</dd>` : ''}${dv.note ? `<dt>Note</dt><dd>${esc(dv.note)}</dd>` : ''}</dl>${dv.evidence_url ? `<a href="${esc(dv.evidence_url)}" target="_blank" rel="noopener">${icon('file', 14)} Proof of delivery</a>` : ''}`
      : '<p class="prod-muted">Delivery not recorded yet. The order shows as Delivered (to the dealer, Sales and the AMC team) only after it is recorded here.</p>';
    const canFix = ds.can_record_delivery && dv.delivered && dv.source === 'recorded';
    const form = ds.can_record_delivery && (!dv.delivered || dv.source !== 'installation') ? `<form id="prodDelForm" class="prod-form">${field(canFix ? 'Corrected delivery date' : 'Delivery date', `<input type="date" id="pdlDate" value="${esc(isoDay(dv.at || Date.now()))}" max="${esc(isoDay(Date.now()))}">`)}${field('Received by (customer)', `<input type="text" id="pdlBy" maxlength="120" value="${esc(dv.received_by || '')}">`)}
        ${field('Note', '<input type="text" id="pdlNote" maxlength="500">', 'prod-f-wide')}${field(dv.delivered && dv.source === 'recorded' ? 'Proof of delivery (optional: keeps the earlier one)' : 'Proof of delivery (signed LR / challan / photo)', '<input type="file" id="pdlFile" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx">', 'prod-f-wide')}
        ${canFix ? field('Reason for the correction', '<input type="text" id="pdlWhy" maxlength="300">', 'prod-f-wide') : ''}<button type="submit" class="btn btn-primary prod-btn-primary">${icon('check', 16)} ${canFix ? 'Correct the delivery' : 'Record delivery'}</button></form>` : '';
    const list = reps.length ? `<h3>From the dealer</h3><ul class="prod-checks">${reps.map((m) => `<li class="${m.kind === 'delivery_issue' && m.status === 'open' ? 'no' : 'ok'}"><b>${esc(m.label)}</b> · ${esc(m.dealer)} · ${esc(fmtDay(m.at))}${m.body && m.kind === 'delivery_issue' ? `<div>${esc(m.body)}</div>` : ''}
        ${(m.replies || []).map((x) => `<div class="prod-muted">Reply${x.by ? ` by ${esc(x.by)}` : ''}: ${esc(x.body)}</div>`).join('')}
        ${m.kind === 'delivery_issue' && m.status === 'open' ? `<form class="prod-inline" data-dlrrep="${m.id}"><input type="text" maxlength="2000" placeholder="Reply to the dealer" aria-label="Reply to the dealer"><button type="submit" class="prod-act">Send reply</button></form>` : ''}</li>`).join('')}</ul>` : '';
    return `<h3>Delivery</h3>${rec}${form}${list}`;
  }
  const opts = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const staffOpts = (cur, none) => `${none ? `<option value="">${esc(none)}</option>` : ''}${detail.staff.map((u) => `<option value="${u.id}" ${Number(cur) === Number(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}`;
  const ro = () => (detail.can_edit ? '' : '<p class="prod-muted">You can view this job but not change it.</p>');
  const started = () => !['ready', 'clearance'].includes(detail.job.phase) && !detail.job.dispatched;
  const fileLink = (f) => `<a href="/api${J(`/files/doc/${f.id}`)}" target="_blank" rel="noopener">${icon('file', 14)} ${esc(f.original_name || f.title)}</a>`;
  function pane() {
    const d = detail; const j = d.job; const edit = d.can_edit;
    const E = '<div class="prod-err" id="prodPaneErr" role="alert"></div>';
    const locked = d.plan.status === 'confirmed';
    const lockNote = locked ? `<p class="prod-note">The plan was confirmed by ${esc(d.plan.confirmed_by || '—')} on ${esc(fmtDay(d.plan.confirmed_at))}. ${d.can_approve ? 'As an approver you can change it with a reason.' : 'Only an approver can change it.'}</p>` : '';
    const planEdit = edit && (!locked || d.can_approve);
    const reasonField = locked ? field('Reason for changing the confirmed plan', '<input type="text" class="prod-plan-why" maxlength="500">', 'prod-f-wide') : '';
    if (st.tab === 'overview') {
      return `<div class="prod-grid2">
        <div><h3>Approved technical specification</h3>${d.spec_recorded ? `<dl class="prod-kv">${d.spec.map((s) => `<dt>${esc(s.label)}</dt><dd>${s.value ? esc(s.value) : '<span class="prod-muted">Not recorded</span>'}</dd>`).join('')}</dl>` : '<p class="prod-muted">No technical data sheet is recorded for this order.</p>'}
          <p class="prod-muted">The specification is read-only here. Changes go through Technical changes (a revision request for approval).</p></div>
        <div><h3>Technical approvals ${d.frozen ? '<span class="prod-pill prod-p-green">Engineering freeze approved</span>' : '<span class="prod-pill prod-p-slate">Not frozen</span>'}</h3>
          <ul class="prod-appr">${d.approvals.map((a) => `<li><span>${esc(a.label)}</span><span class="prod-pill prod-a-${esc(a.status)}">${esc(a.status.replace(/_/g, ' '))}</span>${a.files.length ? `<span class="prod-muted">${num(a.files.length)} file${a.files.length > 1 ? 's' : ''}</span>` : ''}</li>`).join('')}</ul>
          ${d.advance && d.advance.required && !d.advance.satisfied ? `<p class="prod-warn">${esc(d.advance.message)}</p>` : ''}
          <button type="button" class="btn btn-ghost prod-btn" id="prodOpenApprovals">${icon('shield', 16)} Open technical approval</button>
          <h3>Team</h3><p>${d.plan.team.length ? d.plan.team.map((t) => esc(t.name)).join(', ') : '<span class="prod-muted">No team set (Plan & tasks).</span>'}</p>
          ${j.notes ? `<h3>Production remarks</h3><p>${esc(j.notes)}</p>` : ''}
          ${edit && j.phase === 'in_production' && !j.on_hold ? `<h3>Put on hold</h3><form id="prodHoldForm" class="prod-form">${field('Reason (the sales owner and State Head are told)', '<input type="text" id="prodHoldReason" maxlength="500">', 'prod-f-wide')}<button type="submit" class="btn btn-ghost prod-btn">Put on hold</button></form>` : ''}
          ${E}</div></div>`;
    }
    if (st.tab === 'plan') {
      const team = new Set(d.plan.team.map((t) => Number(t.id)));
      return `${ro()}<div class="prod-plan-h"><b>Plan: ${locked ? 'Confirmed' : 'Draft'}</b>
          ${d.can_approve && !locked ? '<button type="button" class="prod-act prod-act-ok" id="prodPlanConfirm">Confirm plan</button>' : ''}
          ${d.can_approve && locked ? '<input type="text" id="prodReopenWhy" placeholder="Reason to reopen" aria-label="Reason to reopen the plan" maxlength="500"><button type="button" class="prod-act" id="prodPlanReopen">Reopen plan</button>' : ''}</div>${lockNote}
        ${planEdit ? `<form id="prodPlanForm" class="prod-form">
          ${field('Planned start', `<input type="date" id="prodPlanStart" value="${esc(isoDay(j.planned_start))}">`)}${field('Target completion', `<input type="date" id="prodTarget" value="${esc(isoDay(j.target_source === 'job' ? j.target_date : null))}">`)}
          ${field('Priority', `<select id="prodPrio">${opts(d.priorities, d.plan.priority)}</select>`)}${field('Project manager', `<select id="prodPm">${staffOpts(d.plan.project_manager_id, 'Not set')}</select>`)}
          <fieldset class="prod-f prod-f-wide prod-team"><legend>Production team</legend>${d.staff.map((u) => `<label class="prod-check"><input type="checkbox" class="prod-team-in" value="${u.id}" ${team.has(Number(u.id)) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('')}</fieldset>
          ${field(locked ? 'Reason for the change (needed: the plan is confirmed)' : 'Reason for changing the target (needed once a target is set)', '<input type="text" id="prodTargetReason" maxlength="500">', 'prod-f-wide')}
          ${field('Production remarks', `<textarea id="prodNotes" rows="2" maxlength="2000">${esc(j.notes || '')}</textarea>`, 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Save plan</button></form>` : `<p>Planned start ${esc(fmtDay(j.planned_start))} · Target ${esc(fmtDay(j.target_date))} · Priority ${esc(d.plan.priority_label)}</p>`}
        <h3>Tasks</h3>
        ${d.tasks.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Task</th><th scope="col">Stage</th><th scope="col">Assigned to</th><th scope="col">Machine / station</th><th scope="col">Planned</th><th scope="col">Priority</th><th scope="col">Progress</th></tr></thead><tbody>
          ${d.tasks.map((t) => { const mine = Number(t.assignee_id) === Number((me() || {}).id); const can = edit || mine; return `<tr class="${t.status === 'done' ? 'prod-old' : ''}"><th scope="row">${esc(t.title)}${t.notes ? `<div class="prod-muted">${esc(t.notes)}</div>` : ''}</th><td>${esc((d.stages.find((s) => s.key === t.stage) || {}).label || '—')}</td><td>${esc(t.assignee || 'Unassigned')}</td><td>${esc(t.workstation || '—')}</td>
            <td class="prod-nowrap ${t.late ? 'prod-late' : ''}">${esc(fmtDay(t.planned_start))} → ${esc(fmtDay(t.planned_end))}${t.late ? ' (late)' : ''}</td><td>${prioPill(t.priority)}</td>
            <td class="prod-nowrap">${can && t.status !== 'done' ? `<input type="number" class="prod-num" id="ptProg-${t.id}" min="0" max="100" step="5" value="${num(t.progress)}" aria-label="Progress of ${esc(t.title)}">% <button type="button" class="prod-act" data-tprog="${t.id}">Save</button> <button type="button" class="prod-act prod-act-ok" data-tdone="${t.id}">Done</button>` : `${num(t.progress)}% · ${esc(t.status_label)}`}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="prod-empty">No tasks yet. Break the work into tasks and assign them.</div>'}
        ${planEdit && !j.dispatched ? `<h3>Add a task</h3><form id="prodTaskForm" class="prod-form">${field('Task', '<input type="text" id="ptTitle" maxlength="200">', 'prod-f-wide')}
          ${field('Stage', `<select id="ptStage"><option value="">—</option>${d.stages.map((s) => `<option value="${esc(s.key)}">${esc(s.label)}</option>`).join('')}</select>`)}${field('Assign to', `<select id="ptWho">${staffOpts(null, 'Unassigned')}</select>`)}
          ${field('Machine / workstation', '<input type="text" id="ptStation" maxlength="80" placeholder="Laser, CNC 1, Assembly bay">')}${field('Planned start', '<input type="date" id="ptStart">')}${field('Planned end', '<input type="date" id="ptEnd">')}
          ${field('Priority', `<select id="ptPrio">${opts(d.priorities, 'normal')}</select>`)}${reasonField}
          <button type="submit" class="btn btn-primary prod-btn-primary">Add task</button></form>` : ''}${E}`;
    }
    if (st.tab === 'stages') {
      return `${ro()}${lockNote}<ol class="prod-stages">${d.stages.map((s, i) => `<li class="prod-stage prod-st-${esc(s.status)}"><span class="prod-stage-n">${s.status === 'done' ? icon('check', 14) : i + 1}</span>
        <div class="prod-stage-b"><div class="prod-stage-h"><b>${esc(s.label)}</b><span class="prod-pill prod-s-${esc(s.status)}">${esc(STAGE_LABEL[s.status] || s.status)}</span>${s.late ? '<span class="prod-pill prod-p-late">Late</span>' : ''}</div>
          <div class="prod-muted">${s.assignee ? `${esc(s.assignee)} · ` : ''}${s.planned_start || s.planned_end ? `planned ${esc(fmtDay(s.planned_start))} → ${esc(fmtDay(s.planned_end))} · ` : ''}${s.started_at ? `started ${esc(fmtWhen(s.started_at))}` : ''}${s.done_at ? ` · ${s.status === 'done' ? 'done' : 'marked'} ${esc(fmtWhen(s.done_at))} by ${esc(s.done_by || '—')}` : ''}</div>
          ${GATE_NOTE[s.gate] ? `<div class="prod-muted prod-gate">${esc(GATE_NOTE[s.gate])}</div>` : ''}
          ${s.notes ? `<p class="prod-stage-note">${esc(s.notes)}</p>` : ''}
          ${s.files.length ? `<div class="prod-files-in">${s.files.map(fileLink).join(' ')}</div>` : ''}
          ${edit && started() && s.gate !== 'completion' ? `<div class="prod-stage-acts">
            ${s.status === 'pending' ? `<button type="button" class="prod-act" data-stage="${s.key}" data-to="in_progress">Start</button>` : ''}
            ${['pending', 'in_progress'].includes(s.status) ? `<button type="button" class="prod-act prod-act-ok" data-stage="${s.key}" data-to="done">Mark done</button>` : ''}
            ${s.optional && ['pending', 'in_progress'].includes(s.status) ? `<button type="button" class="prod-act" data-stage="${s.key}" data-to="not_required">Not required</button>` : ''}
            ${['done', 'not_required'].includes(s.status) ? `<button type="button" class="prod-act" data-stage="${s.key}" data-to="in_progress">Reopen</button>` : ''}
            <input type="text" class="prod-stage-in" id="prodStageNote-${s.key}" placeholder="Remarks (needed for Not required)" aria-label="Remarks for ${esc(s.label)}" maxlength="1000"></div>` : ''}
          ${planEdit && !j.dispatched ? `<details class="prod-stage-more"><summary>Assign, plan dates, attach a file</summary><div class="prod-stage-acts">
            <select id="psWho-${s.key}" aria-label="Assignee for ${esc(s.label)}">${staffOpts(s.assignee_id, 'Unassigned')}</select>
            <input type="date" id="psStart-${s.key}" value="${esc(isoDay(s.planned_start))}" aria-label="Planned start"><input type="date" id="psEnd-${s.key}" value="${esc(isoDay(s.planned_end))}" aria-label="Planned end">
            ${locked ? `<input type="text" id="psWhy-${s.key}" placeholder="Reason (plan confirmed)" aria-label="Reason" maxlength="500">` : ''}
            <button type="button" class="prod-act" data-splan="${s.key}">Save</button>
            <input type="file" id="psFile-${s.key}" aria-label="Attachment for ${esc(s.label)}" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,.dwg,.dxf,.mp4,.mov,.webm"><button type="button" class="prod-act" data-sfile="${s.key}">Attach</button></div></details>` : ''}
        </div></li>`).join('')}</ol>
        ${!started() && !j.dispatched ? '<p class="prod-muted">Stages open once production has started.</p>' : ''}${E}`;
    }
    if (st.tab === 'materials') {
      const seeStock = d.materials.some((m) => m.available_qty !== undefined);
      return `${ro()}<p class="prod-note">Production never changes stock. Raise a Material Request: Stores checks stock, issues it or sends it to Purchase, and the issued and pending quantities update here.</p>
        ${d.materials.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${edit && !j.dispatched ? '<th scope="col"><span class="sr-only">Select</span></th>' : ''}<th scope="col">Code</th><th scope="col">Material</th><th scope="col">Required</th>${seeStock ? '<th scope="col">Available</th>' : ''}<th scope="col">Issued</th><th scope="col">Pending</th><th scope="col">Status</th><th scope="col">Notes</th></tr></thead><tbody>
        ${d.materials.map((m) => `<tr>${edit && !j.dispatched ? `<td><input type="checkbox" class="prod-bom-pick" value="${m.id}" ${m.on_request ? 'disabled title="Already on a Material Request"' : ''} aria-label="Request ${esc(m.description)}"></td>` : ''}<td>${esc(m.item_code || '—')}</td><th scope="row">${esc(m.description)}</th><td class="prod-nowrap">${m.qty != null ? `${esc(m.qty)} ${esc(m.unit || '')}` : '—'}</td>
          ${seeStock ? `<td class="prod-nowrap">${m.available_qty !== undefined ? num(m.available_qty) : '<span class="prod-muted">not linked</span>'}</td>` : ''}<td>${num(m.issued_qty)}</td><td class="${m.pending_qty ? 'prod-bad' : ''}">${num(m.pending_qty)}</td>
          <td>${edit && !j.dispatched && !m.on_request ? `<select class="prod-mat-st" data-mid="${m.id}" aria-label="Status of ${esc(m.description)}">${opts(MAT_LABEL, m.status)}</select>` : `<span class="prod-pill prod-m-${esc(m.status)}">${esc(MAT_LABEL[m.status] || m.status)}</span>`}${m.mr_ids.length ? `<div class="prod-muted">${m.mr_ids.map(esc).join(', ')}</div>` : ''}</td>
          <td class="prod-wrap">${esc(m.notes || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No BOM lines yet. Add the materials this job needs.</div>'}
        ${edit && !j.dispatched ? `<h3>Raise a Material Request to Stores</h3><form id="prodMrForm" class="prod-form">
          <p class="prod-muted prod-f-wide">Tick BOM lines above and/or add stock items here.</p>
          ${field('Stock item', `<select id="pmrItem"><option value="">Choose an item…</option>${(mrOptions || []).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.sku ? ` (${esc(p.sku)})` : ''}${p.available != null ? ` · ${num(p.available)} available` : ''}</option>`).join('')}</select>`, 'prod-f-wide')}${field('Quantity', '<input type="number" id="pmrQty" min="1" step="1">')}
          ${field('Required by', '<input type="date" id="pmrBy">')}${field('Priority', `<select id="pmrPrio">${opts({ normal: 'Normal', high: 'High', urgent: 'Urgent' }, 'normal')}</select>`)}
          ${field('Production stage', `<select id="pmrStage"><option value="">—</option>${d.stages.map((s) => `<option value="${esc(s.label)}">${esc(s.label)}</option>`).join('')}</select>`)}
          ${field('Reason', '<input type="text" id="pmrWhy" maxlength="500">', 'prod-f-wide')}${field('Remarks', '<input type="text" id="pmrRem" maxlength="1000">', 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Send to Stores</button></form>` : ''}
        <h3>Material Requests for this order</h3>
        ${d.material_requests.length ? mrTable(d.material_requests) : '<p class="prod-muted">No Material Requests yet.</p>'}<div id="prodJobMr"></div>
        ${edit && !j.dispatched ? `<h3>Add a BOM line</h3><form id="prodMatForm" class="prod-form">${field('Item code', '<input type="text" id="pmCode" maxlength="60">')}${field('Description', '<input type="text" id="pmDesc" maxlength="300" required>', 'prod-f-wide')}
          ${field('Quantity', '<input type="number" id="pmQty" min="0" step="any">')}${field('Unit', '<input type="text" id="pmUnit" maxlength="20" placeholder="nos, kg, m">')}${field('Needed by', '<input type="date" id="pmNeed">')}
          ${field('Stock item (optional)', `<select id="pmPart"><option value="">—</option>${(mrOptions || []).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.sku ? ` (${esc(p.sku)})` : ''}</option>`).join('')}</select>`)}
          ${field('Status', `<select id="pmStatus">${opts(MAT_LABEL, 'required')}</select>`)}${field('Notes', '<input type="text" id="pmNotes" maxlength="500">', 'prod-f-wide')}
          <button type="submit" class="btn btn-ghost prod-btn">Add BOM line</button></form><p class="prod-muted">Marking a line Short tells Purchase / Stores and the sales owner.</p>` : ''}${E}`;
    }
    if (st.tab === 'quality') {
      const re = d.inspections.find((x) => x.needs_reinspection);
      return `${ro()}<p class="prod-note">A failed inspection or one that needs rework never moves the job on: it reopens the quality stage and waits for a passed reinspection.</p>
        ${d.inspections.length ? `<ul class="prod-recs">${d.inspections.map((r) => `<li class="${r.needs_reinspection ? 'prod-open' : ''}"><div class="prod-rec-h"><b>QI-${r.id}${r.reinspection_of ? ` (reinspection of QI-${r.reinspection_of})` : ''}</b><span class="prod-pill prod-r-${esc(r.result)}">${esc(r.result_label)}</span><span class="prod-muted">${esc(fmtWhen(r.inspected_at))} · inspector ${esc(r.inspector || '—')}</span>${r.superseded_by ? `<span class="prod-muted">rechecked in QI-${r.superseded_by}</span>` : ''}</div>
          <table class="prod-table prod-table-flat prod-mini"><tbody>${r.checklist.map((c) => `<tr><th scope="row">${esc(c.item)}</th><td><span class="prod-pill prod-r-${esc(c.result)}">${esc(d.check_results[c.result] || c.result)}</span></td><td class="prod-wrap">${esc(c.remark || '')}</td></tr>`).join('')}</tbody></table>
          ${r.defects ? `<p><b>Defects:</b> ${esc(r.defects)}</p>` : ''}${r.corrective_action ? `<p><b>Corrective action:</b> ${esc(r.corrective_action)}${r.corrective_owner ? ` · ${esc(r.corrective_owner)}` : ''}${r.corrective_due ? ` · by ${esc(fmtDay(r.corrective_due))}` : ''}</p>` : ''}${r.remarks ? `<p class="prod-muted">${esc(r.remarks)}</p>` : ''}
          ${r.files.length ? `<div class="prod-files-in">${r.files.map(fileLink).join(' ')}</div>` : ''}
          ${edit ? `<div class="prod-inline"><input type="file" id="piFile-${r.id}" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" aria-label="Photo or document for QI-${r.id}"><button type="button" class="prod-act" data-ifile="${r.id}">Add photo / document</button>${r.needs_reinspection && started() ? `<button type="button" class="prod-act prod-act-ok" data-reinsp="${r.id}">Record reinspection</button>` : ''}</div>` : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No quality inspections yet.</div>'}
        ${d.qc.length ? `<details><summary>Earlier test records (${num(d.qc.length)})</summary><ul class="prod-recs">${d.qc.map((r) => `<li><b>${esc(r.kind_label)}</b> <span class="prod-pill prod-r-${esc(r.result)}">${esc(r.result)}</span> <span class="prod-muted">${esc(fmtWhen(r.tested_at))} · ${esc(r.recorded_by || '—')}</span>${r.notes ? `<p>${esc(r.notes)}</p>` : ''}${r.has_file ? `<a href="/api${J(`/files/qc/${r.id}`)}" target="_blank" rel="noopener">${icon('file', 14)} ${esc(r.file_name || 'Report')}</a>` : ''}</li>`).join('')}</ul></details>` : ''}
        ${edit && started() ? `<h3 id="prodInspT">${st.reinspect ? `Reinspection of QI-${st.reinspect}` : 'Record an inspection'}</h3><form id="prodInspForm" class="prod-form">
          <div class="prod-f-wide"><table class="prod-table prod-table-flat prod-mini" id="pqcRows"><thead><tr><th scope="col">Checklist item</th><th scope="col">Result</th><th scope="col">Remark</th></tr></thead><tbody>
            ${(st.reinspect ? ((d.inspections.find((x) => x.id === st.reinspect) || {}).checklist || []).map((c) => c.item) : QC_TEMPLATE).map((it) => qcRow(it)).join('')}</tbody></table>
            <button type="button" class="prod-act" id="pqcAdd">Add item</button></div>
          ${field('Defects found (needed if not passed)', '<textarea id="pqDefects" rows="2" maxlength="2000"></textarea>', 'prod-f-wide')}
          ${field('Corrective action (needed if not passed)', '<input type="text" id="pqAction" maxlength="1000">', 'prod-f-wide')}${field('Action owner', `<select id="pqOwner">${staffOpts(null, '—')}</select>`)}${field('Action due', '<input type="date" id="pqDue">')}
          ${field('Inspected on', `<input type="date" id="pqDate" value="${esc(isoDay(Date.now()))}" max="${esc(isoDay(Date.now()))}">`)}${field('Remarks', '<input type="text" id="pqRemarks" maxlength="1000">', 'prod-f-wide')}
          ${field('Photo or report (optional)', '<input type="file" id="pqFile" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx">', 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Save inspection</button>${st.reinspect ? '<button type="button" class="prod-act" id="pqCancelRe">Cancel reinspection</button>' : re ? `<span class="prod-muted">QI-${re.id} still needs a reinspection.</span>` : ''}</form>` : ''}${E}`;
    }
    if (st.tab === 'testing') {
      return `${ro()}<p class="prod-note">Testing is complete only when an authorised approver (not the tester) approves a passed test.</p>
        ${d.tests.length ? `<ul class="prod-recs">${d.tests.map((t) => `<li class="${t.status === 'submitted' ? 'prod-open' : ''}"><div class="prod-rec-h"><b>MT-${t.id}: ${esc(t.machine || 'Machine')}</b><span class="prod-pill prod-r-${esc(t.result)}">${t.result === 'pass' ? 'Passed' : 'Failed'}</span><span class="prod-pill prod-t-${esc(t.status)}">${esc(t.status === 'submitted' ? 'Waiting for approval' : t.status === 'approved' ? 'Approved' : 'Not approved')}</span><span class="prod-muted">${esc(fmtWhen(t.tested_at))} · tested by ${esc(t.tester || '—')}</span></div>
          <table class="prod-table prod-table-flat prod-mini"><thead><tr><th scope="col">Parameter</th><th scope="col">Expected</th><th scope="col">Actual</th><th scope="col">Result</th></tr></thead><tbody>${t.parameters.map((p) => `<tr><th scope="row">${esc(p.name)}${p.unit ? ` (${esc(p.unit)})` : ''}</th><td>${esc(p.expected)}</td><td>${esc(p.actual)}</td><td><span class="prod-pill prod-r-${esc(p.result)}">${esc(p.result)}</span></td></tr>`).join('')}</tbody></table>
          ${t.remarks ? `<p>${esc(t.remarks)}</p>` : ''}${t.decided_by ? `<p class="prod-muted">${t.status === 'approved' ? 'Approved' : 'Not approved'} by ${esc(t.decided_by)} on ${esc(fmtDay(t.decided_at))}${t.decision_note ? `: ${esc(t.decision_note)}` : ''}</p>` : ''}
          ${t.files.length ? `<div class="prod-files-in">${t.files.map(fileLink).join(' ')}</div>` : ''}
          <div class="prod-inline">${edit ? `<input type="file" id="ptFile-${t.id}" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.mp4,.mov,.webm" aria-label="Document or video for MT-${t.id}"><button type="button" class="prod-act" data-tfile="${t.id}">Add document / video</button>` : ''}
            ${t.can_decide ? `<input type="text" id="ptNote-${t.id}" placeholder="Note (needed to reject)" aria-label="Decision note" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-tdec="${t.id}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-tdec="${t.id}" data-d="reject">Reject</button>` : t.status === 'submitted' ? `<span class="prod-muted">${Number(t.tester_id) === Number((me() || {}).id) ? 'Waiting for another approver.' : 'Waiting for an approver.'}</span>` : ''}</div></li>`).join('')}</ul>` : '<div class="prod-empty">No machine tests yet.</div>'}
        ${edit && started() ? `<h3>Record a machine test</h3><form id="prodTestForm" class="prod-form">${field('Machine', `<input type="text" id="ptsMachine" maxlength="200" value="${esc(j.item || '')}">`, 'prod-f-wide')}
          <div class="prod-f-wide"><table class="prod-table prod-table-flat prod-mini" id="ptsRows"><thead><tr><th scope="col">Parameter</th><th scope="col">Unit</th><th scope="col">Expected</th><th scope="col">Actual</th><th scope="col">Result</th></tr></thead><tbody>${TEST_TEMPLATE.map(([n, u]) => testRow(n, u)).join('')}</tbody></table>
            <button type="button" class="prod-act" id="ptsAdd">Add parameter</button></div>
          ${field('Tested on', `<input type="date" id="ptsDate" value="${esc(isoDay(Date.now()))}" max="${esc(isoDay(Date.now()))}">`)}${field('Remarks (needed if it failed)', '<textarea id="ptsRemarks" rows="2" maxlength="2000"></textarea>', 'prod-f-wide')}
          ${field('Document or video (optional, up to 10 MB)', '<input type="file" id="ptsFile" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.mp4,.mov,.webm">', 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Save test</button></form>` : ''}${E}`;
    }
    if (st.tab === 'completion') {
      const c = d.completion; const r = d.readiness; const ds = d.dispatch; const ins = d.installation;
      return `<div class="prod-grid2"><div><h3>Production completion</h3>
          <p>${c.status === 'approved' ? `<span class="prod-pill prod-p-green">Completed</span> approved by ${esc(c.decided_by || '—')} on ${esc(fmtDay(c.decided_at))}` : c.status === 'submitted' ? `<span class="prod-pill prod-p-amber">Waiting for approval</span> submitted by ${esc(c.submitted_by || '—')} on ${esc(fmtDay(c.submitted_at))}` : c.status === 'rejected' ? `<span class="prod-pill prod-p-late">Sent back</span> by ${esc(c.decided_by || '—')}` : '<span class="prod-pill prod-p-slate">Not submitted</span>'}</p>
          ${c.note ? `<p class="prod-muted">${esc(c.note)}</p>` : ''}
          ${c.blockers.length && c.status !== 'approved' ? `<ul class="prod-checks">${c.blockers.map((b) => `<li class="no">${esc(b)}</li>`).join('')}</ul>` : ''}
          ${c.can_submit ? `<form id="prodComplForm" class="prod-form">${field('Note (optional)', '<input type="text" id="pcNote" maxlength="500">', 'prod-f-wide')}<button type="submit" class="btn btn-primary prod-btn-primary">Submit for completion</button></form>` : ''}
          ${c.can_decide ? `<div class="prod-inline"><input type="text" id="pcDecNote" placeholder="Note (needed to send back)" aria-label="Decision note" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-cdec="approve">Approve completion</button><button type="button" class="prod-act prod-act-bad" data-cdec="reject">Send back</button></div>` : c.status === 'submitted' ? `<p class="prod-muted">${Number(c.submitted_by_id) === Number((me() || {}).id) ? 'Waiting for another approver.' : 'Waiting for an approver.'}</p>` : ''}
          <h3>Dispatch readiness ${r.ready ? '<span class="prod-pill prod-p-green">Ready</span>' : '<span class="prod-pill prod-p-slate">Not ready</span>'}</h3>
          <ul class="prod-checks">${r.checks.map((x) => `<li class="${x.ok ? 'ok' : 'no'}">${x.ok ? icon('check', 14) : '•'} <b>${esc(x.label)}</b><span class="prod-muted"> · ${esc(x.detail)}</span></li>`).join('')}</ul>
          <p class="prod-muted">Mark the stage Ready for dispatch once every check is met. The Super Admin chooses the checks.</p>
          <h3>Dispatch</h3>
          ${ds.dispatched ? `<dl class="prod-kv"><dt>Dispatched on</dt><dd>${esc(fmtDay(ds.date))}</dd><dt>Carrier</dt><dd>${esc(ds.carrier || '—')}</dd><dt>Vehicle</dt><dd>${esc(ds.vehicle || '—')}</dd><dt>Reference / LR</dt><dd>${esc(ds.reference || '—')}</dd><dt>Notes</dt><dd>${esc(ds.notes || '—')}</dd></dl>${ds.has_file ? `<a href="/api/orders/${encodeURIComponent(st.job)}/dispatch/download" target="_blank" rel="noopener">${icon('file', 14)} Dispatch document</a>` : ''}`
            : j.phase === 'dispatch' && d.can_dispatch ? `<form id="prodDispForm" class="prod-form">${field('Dispatch date', `<input type="date" id="pxDate" value="${esc(isoDay(Date.now()))}">`)}${field('Carrier / transporter', '<input type="text" id="pxCarrier" maxlength="120">')}${field('Vehicle number', '<input type="text" id="pxVehicle" maxlength="30">')}${field('Reference / LR number', '<input type="text" id="pxRef" maxlength="80">')}
              ${field('Notes', '<input type="text" id="pxNotes" maxlength="500">', 'prod-f-wide')}${field('Dispatch document (optional)', '<input type="file" id="pxFile" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx">', 'prod-f-wide')}
              <button type="submit" class="btn btn-primary prod-btn-primary">${icon('truck', 16)} Record dispatch</button></form><p class="prod-muted">The sales owner is told. Accounts payment rules for dispatch still apply.</p>`
            : `<p class="prod-muted">${j.phase === 'dispatch' ? 'Dispatch is recorded by users the Super Admin has authorised (Dispatch & installation right).' : 'Dispatch opens when the job is marked Ready for dispatch.'}</p>`}
          ${ds.dispatched ? deliveryBlock(ds) : ''}</div>
        <div><h3>Installation and commissioning</h3>
          ${ds.dispatched ? `<dl class="prod-kv"><dt>Status</dt><dd>${esc(String(ins.progress || ins.status || 'pending').replace(/_/g, ' '))}</dd><dt>Scheduled</dt><dd>${esc(fmtDay(ins.scheduled))}</dd><dt>Engineer</dt><dd>${esc(ins.engineer || 'Not assigned')}</dd>${ins.completed_at ? `<dt>Completed</dt><dd>${esc(fmtDay(ins.completed_at))}</dd>` : ''}${ins.signoff_name ? `<dt>Customer sign-off</dt><dd>${esc(ins.signoff_name)} · ${esc(fmtDay(ins.signoff_at))}</dd>` : ''}</dl>
            ${edit && d.can_dispatch && !ins.completed_at ? `<form id="prodInsForm" class="prod-form">${field(ins.scheduled ? 'Reschedule to' : 'Installation date', `<input type="date" id="piDate" value="${esc(isoDay(ins.scheduled))}">`)}${ins.scheduled ? field('Reason for rescheduling', '<input type="text" id="piWhy" maxlength="300">', 'prod-f-wide') : ''}<button type="submit" class="btn btn-primary prod-btn-primary">${ins.scheduled ? 'Reschedule' : 'Schedule installation'}</button></form>
              <form id="prodEngForm" class="prod-form">${field('Service engineer', `<select id="peEng"><option value="">Assign automatically (least loaded in the state)</option>${d.engineers.map((e) => `<option value="${e.id}" ${Number(ins.engineer_id) === Number(e.id) ? 'selected' : ''}>${esc(e.name)}${e.state ? ` (${esc(e.state)})` : ''}</option>`).join('')}</select>`, 'prod-f-wide')}<button type="submit" class="btn btn-ghost prod-btn">${ins.engineer ? 'Change engineer' : 'Assign engineer'}</button></form>` : ''}
            <p class="prod-muted">The engineer records start, progress and the customer's sign-off from their app.</p>`
            : '<p class="prod-muted">Installation is coordinated after dispatch.</p>'}</div></div>${E}`;
    }
    if (st.tab === 'issues') {
      return `${ro()}${d.issues.length ? `<ul class="prod-recs">${d.issues.map((r) => `<li class="${r.status === 'open' ? 'prod-open' : ''}"><div class="prod-rec-h"><b>${esc(r.type_label)}</b><span class="prod-pill ${r.status === 'open' ? 'prod-p-late' : 'prod-p-green'}">${r.status === 'open' ? 'Open' : 'Resolved'}</span><span class="prod-muted">${esc(fmtWhen(r.raised_at))} · ${esc(r.raised_by || '—')}${r.impact_days ? ` · about ${num(r.impact_days)} day${r.impact_days > 1 ? 's' : ''} delay` : ''}${r.new_target_date ? ` · new target ${esc(fmtDay(r.new_target_date))}` : ''}</span></div>
          <p>${esc(r.description)}</p>${r.status === 'resolved' ? `<p class="prod-muted">Resolved by ${esc(r.resolved_by || '—')} on ${esc(fmtDay(r.resolved_at))}: ${esc(r.resolution || '')}</p>` : edit ? `<div class="prod-inline"><input type="text" id="prodRes-${r.id}" placeholder="How was it resolved?" aria-label="Resolution" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-resolve="${r.id}">Resolve</button></div>` : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No issues reported.</div>'}
        ${edit && !j.dispatched ? `<h3>Report an issue</h3><form id="prodIssueForm" class="prod-form">${field('Type', `<select id="piType">${opts(d.options.issue_types, 'delay')}</select>`)}${field('Delay (days)', '<input type="number" id="piDays" min="0" max="365">')}${field('New target date', '<input type="date" id="piTarget">')}
          ${field('What happened', '<textarea id="piDesc" rows="2" maxlength="2000"></textarea>', 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Report issue</button></form><p class="prod-muted">Shortages go to Purchase / Stores; delays and other issues to the sales owner and the State Head.</p>` : ''}${E}`;
    }
    if (st.tab === 'changes') {
      const CA = { not_needed: 'Customer approval not needed', required: 'Customer approval required', received: 'Customer approval received' };
      return `${ro()}<p class="prod-muted">Every technical change is approved by someone other than the person who raised it. A change that needs the customer's agreement is approved only after that is recorded. Production never changes the order value: if a change has a commercial impact, Sales revises the quotation.</p>
        ${d.changes.length ? `<ul class="prod-recs">${d.changes.map((c) => `<li class="${c.status === 'pending' ? 'prod-open' : ''}"><div class="prod-rec-h"><b>CR-${c.id}: ${esc(c.title)}</b><span class="prod-pill prod-c-${esc(c.status)}">${esc(c.status === 'pending' ? 'Awaiting approval' : c.status === 'approved' ? 'Approved' : 'Rejected')}</span>${c.commercial_impact ? '<span class="prod-pill prod-p-amber">Commercial impact</span>' : ''}</div>
          <p>${esc(c.description)}</p><p class="prod-muted">Reason: ${esc(c.reason || '—')} · Raised by ${esc(c.requested_by || '—')} on ${esc(fmtDay(c.requested_at))} · ${esc(CA[c.customer_approval] || '')}</p>
          ${c.status !== 'pending' ? `<p class="prod-muted">${c.status === 'approved' ? 'Approved' : 'Rejected'} by ${esc(c.decided_by || '—')} on ${esc(fmtDay(c.decided_at))}${c.decision_note ? `: ${esc(c.decision_note)}` : ''}</p>` : ''}
          ${c.status === 'pending' ? `<div class="prod-inline">${edit && c.customer_approval === 'required' ? `<button type="button" class="prod-act" data-cust="${c.id}">Customer approval received</button>` : ''}
            ${c.can_decide ? `<input type="text" id="prodCrNote-${c.id}" placeholder="Decision note (needed to reject)" aria-label="Decision note" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-decide="${c.id}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-decide="${c.id}" data-d="reject">Reject</button>`
              : `<span class="prod-muted">${Number(c.requested_by_id) === Number((me() || {}).id) ? 'Waiting for another approver.' : c.customer_approval === 'required' ? "Waiting for the customer's approval." : 'Waiting for an approver.'}</span>`}</div>` : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No technical change requests.</div>'}
        ${edit && !j.dispatched ? `<h3>Raise a technical change</h3><form id="prodCrForm" class="prod-form">${field('Title', '<input type="text" id="pcTitle" maxlength="150">', 'prod-f-wide')}${field('What changes', '<textarea id="pcDesc" rows="3" maxlength="3000"></textarea>', 'prod-f-wide')}
          ${field('Why', '<input type="text" id="pcReason" maxlength="1000">', 'prod-f-wide')}${field('Customer approval', `<select id="pcCust">${opts(CA, 'not_needed')}</select>`)}
          <label class="prod-check"><input type="checkbox" id="pcComm"> Affects price or commercial terms (Sales is told)</label>
          <button type="submit" class="btn btn-primary prod-btn-primary">Submit for approval</button></form>` : ''}${E}`;
    }
    if (st.tab === 'documents') {
      const approvedCrs = d.changes.filter((c) => c.status === 'approved');
      const appFiles = d.approvals.flatMap((a) => a.files.map((f) => ({ ...f, label: a.label, item: a.item })));
      return `${ro()}<h3>Production documents</h3>${d.documents.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Revision</th><th scope="col">Uploaded</th><th scope="col">Change</th></tr></thead><tbody>
        ${d.documents.map((x) => `<tr class="${x.superseded ? 'prod-old' : ''}"><th scope="row"><a href="/api${J(`/files/doc/${x.id}`)}" target="_blank" rel="noopener">${esc(x.title)}</a><div class="prod-muted">${esc(x.name)}</div></th><td>${esc(x.type_label)}</td>
          <td class="prod-nowrap">R${num(x.revision)}${x.superseded ? ' <span class="prod-muted">(superseded)</span>' : ' <span class="prod-pill prod-p-green">Current</span>'}</td><td class="prod-nowrap">${esc(fmtDay(x.uploaded_at))}<div class="prod-muted">${esc(x.uploaded_by || '')}</div></td>
          <td class="prod-wrap">${x.change_request_id ? `CR-${x.change_request_id}` : ''}${x.note ? `<div class="prod-muted">${esc(x.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No production documents yet (final drawings, test reports, manuals, handover documents).</div>'}
        <h3>Customer-approved drawings and layouts (technical approval)</h3>${appFiles.length ? `<ul class="prod-files">${appFiles.map((f) => `<li><a href="/api/orders/${encodeURIComponent(st.job)}/approvals/${encodeURIComponent(f.item)}/files/${f.id}/download" target="_blank" rel="noopener">${icon('file', 14)} ${esc(f.name)}</a> <span class="prod-muted">${esc(f.label)} · ${esc(fmtDay(f.at))}</span></li>`).join('')}</ul>` : '<p class="prod-muted">No files on the technical approvals.</p>'}
        ${edit ? `<h3>Upload a document</h3><form id="prodDocForm" class="prod-form">${field('Type', `<select id="pdType">${opts(d.options.doc_types, 'final_drawing')}</select>`)}${field('Title (same title = new revision)', '<input type="text" id="pdTitle" maxlength="150" list="prodDocTitles">', 'prod-f-wide')}
          <datalist id="prodDocTitles">${[...new Set(d.documents.map((x) => x.title))].map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
          ${field('Approved change request (needed for a new revision of a drawing, layout or BOM after the freeze)', `<select id="pdCr"><option value="">None</option>${approvedCrs.map((c) => `<option value="${c.id}">CR-${c.id}: ${esc(c.title)}</option>`).join('')}</select>`, 'prod-f-wide')}
          ${field('What changed (needed for a revision)', '<input type="text" id="pdNote" maxlength="500">', 'prod-f-wide')}${field('File', '<input type="file" id="pdFile" accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,.mp4,.mov,.webm">', 'prod-f-wide')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Upload</button></form>` : ''}${E}`;
    }
    // history
    const NAME = (a) => a.replace(/^production_/, '').replace(/^order_/, 'order ').replace(/_/g, ' ');
    const brief = (x) => { if (!x || typeof x !== 'object') return x ? String(x) : ''; const parts = []; for (const [k, v] of Object.entries(x)) { if (v && typeof v === 'object' && 'from' in v && 'to' in v) parts.push(`${k.replace(/_/g, ' ')}: ${fmtV(v.from)} → ${fmtV(v.to)}`); else if (['from', 'to'].includes(k)) continue; else if (['reason', 'note', 'notes', 'stage', 'label', 'result', 'title'].includes(k) && v) parts.push(`${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`); } if ('from' in x && 'to' in x) parts.unshift(`${fmtV(x.from)} → ${fmtV(x.to)}`); return parts.join(' · '); };
    return d.history.length ? `<ul class="prod-recs prod-hist">${d.history.map((h) => `<li><div class="prod-rec-h"><b>${esc(NAME(h.action))}</b><span class="prod-muted">${esc(fmtWhen(h.at))} · ${esc(h.by || 'System')}</span></div>${brief(h.details) ? `<p class="prod-muted">${esc(brief(h.details))}</p>` : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No activity recorded yet.</div>';
  }
  const fmtV = (v) => (v == null || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : typeof v === 'number' && v > 1e11 ? fmtDay(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));
  function qcRow(item) {
    return `<tr><td><input type="text" class="pqc-item" maxlength="200" value="${esc(item || '')}" aria-label="Checklist item"></td><td><select class="pqc-res" aria-label="Result"><option value="pass">Pass</option><option value="fail">Fail</option><option value="rework">Needs rework</option></select></td><td><input type="text" class="pqc-rem" maxlength="300" aria-label="Remark"></td></tr>`;
  }
  function testRow(name, unit) {
    return `<tr><td><input type="text" class="pts-name" maxlength="120" value="${esc(name || '')}" aria-label="Parameter"></td><td><input type="text" class="pts-unit" maxlength="20" value="${esc(unit || '')}" aria-label="Unit"></td><td><input type="text" class="pts-exp" maxlength="120" aria-label="Expected value"></td><td><input type="text" class="pts-act" maxlength="120" aria-label="Actual value"></td><td><select class="pts-res" aria-label="Result"><option value="pass">Pass</option><option value="fail">Fail</option></select></td></tr>`;
  }

  const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
  const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  async function upload(file, meta, okText) {
    const fd = new FormData(); Object.entries(meta).forEach(([k, v]) => { if (v != null) fd.append(k, v); }); fd.append('file', file);
    return act(J('/documents'), { method: 'POST', body: fd }, okText);
  }
  function wirePane() {
    const on = (id, fn) => { const f = document.getElementById(id); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(); }); };
    const click = (sel2, fn) => document.querySelectorAll(`#prodPane ${sel2}`).forEach((b) => b.addEventListener('click', () => fn(b)));
    document.getElementById('prodOpenApprovals')?.addEventListener('click', () => { if (typeof window.openOrderApprovals === 'function') window.openOrderApprovals(st.job); });
    on('prodHoldForm', () => act(J(), { method: 'PATCH', body: { hold: true, reason: val('prodHoldReason') } }, 'Job put on hold'));
    // plan
    document.getElementById('prodPlanConfirm')?.addEventListener('click', () => act(J('/plan'), { method: 'PATCH', body: { action: 'confirm' } }, 'Plan confirmed'));
    document.getElementById('prodPlanReopen')?.addEventListener('click', () => act(J('/plan'), { method: 'PATCH', body: { action: 'reopen', reason: val('prodReopenWhy') } }, 'Plan reopened'));
    on('prodPlanForm', async () => {
      const d = detail; const reason = val('prodTargetReason');
      const body = { planned_start: val('prodPlanStart') || null, notes: val('prodNotes'), reason };
      const t = val('prodTarget'); if (t || d.job.target_source === 'job') body.target_date = t || null;
      const dateChange = (body.planned_start || null) !== (isoDay(d.job.planned_start) || null) || ('target_date' in body && (body.target_date || null) !== (isoDay(d.job.target_source === 'job' ? d.job.target_date : null) || null));
      if (!dateChange) { delete body.planned_start; delete body.target_date; }
      const team = [...document.querySelectorAll('#prodPane .prod-team-in:checked')].map((x) => Number(x.value));
      const pb = { reason };
      if (val('prodPrio') !== d.plan.priority) pb.priority = val('prodPrio');
      if (Number(val('prodPm') || 0) !== Number(d.plan.project_manager_id || 0)) pb.project_manager_id = val('prodPm') ? Number(val('prodPm')) : null;
      if (JSON.stringify(team.sort()) !== JSON.stringify(d.plan.team.map((x) => Number(x.id)).sort())) pb.team = team;
      err('');
      try {
        if (Object.keys(pb).length > 1) await api(J('/plan'), { method: 'PATCH', body: pb });
        if (dateChange || body.notes !== (d.job.notes || '')) await api(J(), { method: 'PATCH', body });
        if (typeof toast === 'function') toast('Plan saved', 'ok'); await openJob(st.job, true);
      } catch (e) { err(e.message || 'Could not save the plan.'); }
    });
    on('prodTaskForm', () => act(J('/tasks'), { method: 'POST', body: { title: val('ptTitle'), stage: val('ptStage') || null, assignee_id: val('ptWho') ? Number(val('ptWho')) : null, workstation: val('ptStation'), planned_start: val('ptStart') || null, planned_end: val('ptEnd') || null, priority: val('ptPrio'), reason: (document.querySelector('#prodTaskForm .prod-plan-why') || {}).value || '' } }, 'Task added'));
    click('[data-tprog]', (b) => act(J(`/tasks/${b.dataset.tprog}`), { method: 'PATCH', body: { progress: Number(val(`ptProg-${b.dataset.tprog}`)) } }, 'Progress saved'));
    click('[data-tdone]', (b) => act(J(`/tasks/${b.dataset.tdone}`), { method: 'PATCH', body: { status: 'done' } }, 'Task done'));
    // stages
    click('[data-stage]', (b) => act(J(`/stages/${b.dataset.stage}`), { method: 'PATCH', body: { status: b.dataset.to, notes: val(`prodStageNote-${b.dataset.stage}`) } }, 'Stage updated'));
    click('[data-splan]', (b) => { const k = b.dataset.splan; act(J(`/stages/${k}/plan`), { method: 'PATCH', body: { assignee_id: val(`psWho-${k}`) ? Number(val(`psWho-${k}`)) : null, planned_start: val(`psStart-${k}`) || null, planned_end: val(`psEnd-${k}`) || null, reason: val(`psWhy-${k}`) } }, 'Stage plan saved'); });
    click('[data-sfile]', (b) => { const k = b.dataset.sfile; const f = document.getElementById(`psFile-${k}`).files[0]; if (!f) { err('Choose the file to attach.'); return; } const s = detail.stages.find((x) => x.key === k); upload(f, { doc_type: 'stage_file', title: `${s.label}: ${f.name}`.slice(0, 150), stage: k, note: 'Stage attachment' }, 'File attached'); });
    // materials
    on('prodMrForm', () => {
      const ids = [...document.querySelectorAll('#prodPane .prod-bom-pick:checked')].map((x) => Number(x.value));
      const lines = val('pmrItem') ? [{ part_id: val('pmrItem'), qty: Number(val('pmrQty')) }] : [];
      if (!ids.length && !lines.length) { err('Tick BOM lines or choose a stock item.'); return; }
      if (lines.length && !(Number(val('pmrQty')) > 0)) { err('Enter the quantity for the stock item.'); return; }
      const body = { order_id: st.job, priority: val('pmrPrio'), required_by: val('pmrBy') || null, stage: val('pmrStage') || null, reason: val('pmrWhy'), remarks: val('pmrRem'), client_key: uniq() };
      const send = async () => {
        err('');
        try {
          let last2 = null;
          if (ids.length) last2 = await api('/material-requests', { method: 'POST', body: { ...body, material_ids: ids } });
          if (lines.length) last2 = await api('/material-requests', { method: 'POST', body: { ...body, client_key: uniq(), lines } });
          if (typeof toast === 'function') toast(`Material Request ${last2 ? last2.id : ''} sent to Stores`, 'ok');
          st.mrOpen = last2 ? last2.id : null; await openJob(st.job, true);
        } catch (e) { err(e.message || 'Could not send the request.'); }
      };
      send();
    });
    click('[data-mr]', (b) => openMr(b.dataset.mr, 'prodJobMr'));
    on('prodMatForm', () => act(J('/materials'), { method: 'POST', body: { item_code: val('pmCode'), description: val('pmDesc'), qty: val('pmQty'), unit: val('pmUnit'), needed_by: val('pmNeed') || null, status: val('pmStatus'), notes: val('pmNotes'), part_id: val('pmPart') || null } }, 'BOM line added'));
    document.querySelectorAll('#prodPane .prod-mat-st').forEach((s) => s.addEventListener('change', () => act(J(`/materials/${s.dataset.mid}`), { method: 'PATCH', body: { status: s.value } }, 'Material updated')));
    // quality
    document.getElementById('pqcAdd')?.addEventListener('click', () => { document.querySelector('#pqcRows tbody').insertAdjacentHTML('beforeend', qcRow('')); });
    click('[data-reinsp]', (b) => { st.reinspect = Number(b.dataset.reinsp); renderJob(); document.getElementById('prodInspT')?.scrollIntoView({ block: 'start' }); });
    document.getElementById('pqCancelRe')?.addEventListener('click', () => { st.reinspect = null; renderJob(); });
    on('prodInspForm', async () => {
      const checklist = [...document.querySelectorAll('#pqcRows tbody tr')].map((tr) => ({ item: tr.querySelector('.pqc-item').value.trim(), result: tr.querySelector('.pqc-res').value, remark: tr.querySelector('.pqc-rem').value.trim() })).filter((x) => x.item);
      const fileEl = document.getElementById('pqFile'); const f = fileEl && fileEl.files[0]; const reOf = st.reinspect || null;
      st.reinspect = null;
      const out = await act(J('/inspections'), { method: 'POST', body: { checklist, defects: val('pqDefects'), corrective_action: val('pqAction'), corrective_owner_id: val('pqOwner') ? Number(val('pqOwner')) : null, corrective_due: val('pqDue') || null, inspected_at: val('pqDate') || null, remarks: val('pqRemarks'), reinspection_of: reOf } }, 'Inspection saved');
      if (!out) st.reinspect = reOf;
      if (out && out.inspection_id && f) await upload(f, { doc_type: 'qc_photo', title: `QI-${out.inspection_id}: ${f.name}`.slice(0, 150), ref_type: 'inspection', ref_id: out.inspection_id }, 'Photo attached');
    });
    click('[data-ifile]', (b) => { const id = b.dataset.ifile; const f = document.getElementById(`piFile-${id}`).files[0]; if (!f) { err('Choose the photo or document.'); return; } upload(f, { doc_type: 'qc_photo', title: `QI-${id}: ${f.name}`.slice(0, 150), ref_type: 'inspection', ref_id: id }, 'File attached'); });
    // testing
    document.getElementById('ptsAdd')?.addEventListener('click', () => { document.querySelector('#ptsRows tbody').insertAdjacentHTML('beforeend', testRow('', '')); });
    on('prodTestForm', async () => {
      const parameters = [...document.querySelectorAll('#ptsRows tbody tr')].map((tr) => ({ name: tr.querySelector('.pts-name').value.trim(), unit: tr.querySelector('.pts-unit').value.trim(), expected: tr.querySelector('.pts-exp').value.trim(), actual: tr.querySelector('.pts-act').value.trim(), result: tr.querySelector('.pts-res').value })).filter((p) => p.name && (p.expected || p.actual));
      const fileEl = document.getElementById('ptsFile'); const f = fileEl && fileEl.files[0];
      const out = await act(J('/tests'), { method: 'POST', body: { machine: val('ptsMachine'), parameters, tested_at: val('ptsDate') || null, remarks: val('ptsRemarks') } }, 'Test saved');
      if (out && out.test_id && f) await upload(f, { doc_type: /\.(mp4|mov|webm)$/i.test(f.name) ? 'test_video' : 'test_report', title: `MT-${out.test_id}: ${f.name}`.slice(0, 150), ref_type: 'test', ref_id: out.test_id }, 'File attached');
    });
    click('[data-tfile]', (b) => { const id = b.dataset.tfile; const f = document.getElementById(`ptFile-${id}`).files[0]; if (!f) { err('Choose the document or video.'); return; } upload(f, { doc_type: /\.(mp4|mov|webm)$/i.test(f.name) ? 'test_video' : 'test_report', title: `MT-${id}: ${f.name}`.slice(0, 150), ref_type: 'test', ref_id: id }, 'File attached'); });
    click('[data-tdec]', (b) => act(J(`/tests/${b.dataset.tdec}/decision`), { method: 'POST', body: { decision: b.dataset.d, note: val(`ptNote-${b.dataset.tdec}`) } }, b.dataset.d === 'approve' ? 'Test approved' : 'Test rejected'));
    // completion
    on('prodComplForm', () => act(J('/completion'), { method: 'POST', body: { note: val('pcNote') } }, 'Submitted for completion'));
    click('[data-cdec]', (b) => act(J('/completion/decision'), { method: 'POST', body: { decision: b.dataset.cdec, note: val('pcDecNote') } }, b.dataset.cdec === 'approve' ? 'Production completed' : 'Sent back'));
    // issues, changes, documents
    on('prodIssueForm', () => act(J('/issues'), { method: 'POST', body: { type: val('piType'), impact_days: val('piDays'), new_target_date: val('piTarget') || null, description: val('piDesc') } }, 'Issue reported'));
    click('[data-resolve]', (b) => act(J(`/issues/${b.dataset.resolve}/resolve`), { method: 'POST', body: { resolution: val(`prodRes-${b.dataset.resolve}`) } }, 'Issue resolved'));
    on('prodCrForm', () => act(J('/changes'), { method: 'POST', body: { title: val('pcTitle'), description: val('pcDesc'), reason: val('pcReason'), customer_approval: val('pcCust'), commercial_impact: document.getElementById('pcComm').checked } }, 'Change request submitted'));
    click('[data-cust]', (b) => act(J(`/changes/${b.dataset.cust}`), { method: 'PATCH', body: { customer_approval: 'received' } }, 'Customer approval recorded'));
    click('[data-decide]', (b) => act(J(`/changes/${b.dataset.decide}`), { method: 'PATCH', body: { decision: b.dataset.d, note: val(`prodCrNote-${b.dataset.decide}`) } }, b.dataset.d === 'approve' ? 'Change approved' : 'Change rejected'));
    on('prodDocForm', () => {
      const f = document.getElementById('pdFile').files[0]; if (!f) { err('Choose the file to upload.'); return; }
      const fd = new FormData(); fd.append('doc_type', val('pdType')); fd.append('title', val('pdTitle')); fd.append('note', val('pdNote')); if (val('pdCr')) fd.append('change_request_id', val('pdCr')); fd.append('file', f);
      act(J('/documents'), { method: 'POST', body: fd }, 'Document uploaded');
    });
    on('prodDispForm', async () => {
      const fd = new FormData(); fd.append('dispatch_date', val('pxDate')); fd.append('dispatch_carrier', val('pxCarrier')); fd.append('dispatch_vehicle_number', val('pxVehicle')); fd.append('dispatch_reference', val('pxRef')); fd.append('dispatch_notes', val('pxNotes'));
      const f = document.getElementById('pxFile').files[0]; if (f) fd.append('file', f);
      err(''); try { await api(`/orders/${encodeURIComponent(st.job)}/dispatch`, { method: 'PATCH', body: fd }); if (typeof toast === 'function') toast('Dispatch recorded', 'ok'); await openJob(st.job, true); } catch (e) { err(e.message || 'Could not record the dispatch.'); }
    });
    on('prodDelForm', async () => {
      if (!val('pdlDate')) { err('Choose the delivery date.'); return; }
      const fd = new FormData(); fd.append('delivered_on', val('pdlDate')); fd.append('received_by', val('pdlBy')); fd.append('note', val('pdlNote')); if (document.getElementById('pdlWhy')) fd.append('correction_reason', val('pdlWhy'));
      const f = document.getElementById('pdlFile').files[0]; if (f) fd.append('evidence', f);
      err(''); try { await api(`/orders/${encodeURIComponent(st.job)}/delivery`, { method: 'POST', body: fd }); if (typeof toast === 'function') toast('Delivery recorded', 'ok'); await openJob(st.job, true); } catch (e) { err(e.message || 'Could not record the delivery.'); }
    });
    document.querySelectorAll('#prodPane form[data-dlrrep]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault(); const t = f.querySelector('input').value.trim(); if (t.length < 2) { err('Write the reply.'); return; }
      err(''); try { await api('/dealer-admin/messages', { method: 'POST', body: { parent_id: Number(f.dataset.dlrrep), body: t } }); if (typeof toast === 'function') toast('Reply sent to the dealer', 'ok'); await openJob(st.job, true); } catch (x) { err(x.message || 'Could not send the reply.'); }
    }));
    on('prodInsForm', async () => {
      if (!val('piDate')) { err('Choose the installation date.'); return; }
      err(''); try { await api(`/orders/${encodeURIComponent(st.job)}/installation`, { method: 'POST', body: { installation_date: val('piDate'), reason: val('piWhy') || null } }); if (typeof toast === 'function') toast('Installation scheduled', 'ok'); await openJob(st.job, true); } catch (e) { err(e.message || 'Could not schedule the installation.'); }
    });
    on('prodEngForm', async () => {
      const id = val('peEng'); err('');
      try { await api(`/orders/${encodeURIComponent(st.job)}/installation/assign`, { method: 'POST', body: id ? { engineer_id: Number(id) } : {} }); if (typeof toast === 'function') toast('Engineer assigned', 'ok'); await openJob(st.job, true); } catch (e) { err(e.message || 'Could not assign the engineer.'); }
    });
  }

  function activate() {
    const v = view(); if (!v) return;
    if (!isProduction()) { document.getElementById('prodRoot')?.remove(); document.getElementById('prodBackBar')?.remove(); v.classList.remove('prod-on'); return; }
    const r = root(); shell(r); setFull(st.full); if (!st.full) load();
  }
  function watch() {
    const v = view(); if (!v || v.dataset.prodWatch) return;
    v.dataset.prodWatch = '1';
    let wasActive = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (v.classList.contains('active')) activate();
    // The base app re-renders the legacy Production screen on refresh; the panel only reloads its board.
    if (typeof window.refresh === 'function' && !window.refresh.__prod) {
      const orig = window.refresh;
      const wrapped = async function () { const out = await orig.apply(this, arguments); if (isProduction() && v.classList.contains('active') && !st.full && document.getElementById('prodRoot') && !st.job && st.screen === 'board') load(); return out; };
      Object.keys(orig).forEach((key) => { wrapped[key] = orig[key]; }); wrapped.__prod = true; window.refresh = wrapped;
    }
  }
  // Focused navigation for the Production team (prod.css body.prod-nav): no sales tabs, New Enquiry or panel switcher.
  function applyNav() {
    const on = isProduction();
    document.body.classList.toggle('prod-nav', on);
    if (on) { const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = 'Production Panel'; }
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__prod) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { applyNav(); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__prod = true;
  }
  applyNav();
  window.prodPanelOpenJob = (id) => { st.job = null; openJob(id); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
