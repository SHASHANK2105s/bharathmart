/* State Head Tracker (24 Oct 2026, from the owner's mockup): calls, visits, follow-ups, meetings, quotations and tasks
 * across the State Head's state. Data: GET /api/state-head/tracker (scoped on the server). Monitoring only - no calling
 * controls. Add Activity opens the existing follow-up / task dialog (openFollowupTask) so the State Head can assign work.
 * Hooks loadDailySalesTracker (loaded after team-tracker-ui.js): State Heads get this screen, every other role falls
 * through unchanged. Uses api(), escapeHtml(), toast(), openLeadActions(). */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // State Heads and Branch Heads share these screens; the server narrows a Branch Head to their branch.
  const isStateHead = () => { const u = me(); return !!u && ['state_head', 'branch_head', 'sales_manager'].includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtClock = (ms) => (ms ? new Date(Number(ms)).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
  const fmtIso = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const shortDates = (t) => String(t || '').replace(/\d{4}-\d{2}-\d{2}/g, (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }));
  const dur = (s) => (s ? (s >= 60 ? `${Math.round(s / 60)} min` : `${s} sec`) : '—');
  const P = {
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    clip: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h6"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    target: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    activity: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>', bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    visit: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
    meeting: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/>',
    followup: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>', task: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  const TYPE = {
    call: { label: 'Call', icon: 'phone', cls: 'sht-ty-call' }, visit: { label: 'Customer Visit', icon: 'visit', cls: 'sht-ty-visit' },
    followup: { label: 'Follow-up', icon: 'followup', cls: 'sht-ty-followup' }, quotation: { label: 'Quotation', icon: 'doc', cls: 'sht-ty-quotation' },
    meeting: { label: 'Meeting', icon: 'meeting', cls: 'sht-ty-meeting' }, task: { label: 'Task', icon: 'task', cls: 'sht-ty-task' },
  };
  const STATUS = { completed: 'Completed', pending: 'Pending', overdue: 'Overdue' };
  const PRIO = { high: 'High', medium: 'Medium', low: 'Low' };

  let st = { preset: 'mtd', from: '', to: '', branch: '', tab: 'all', page: 1, per_page: 10, search: '', type: '', assigned: '', status: '', priority: '', month: '', day: '', recent: 'calls' };
  let last = null; let loading = false;

  function range() {
    const t = istToday();
    if (st.preset === 'custom' && st.from && st.to) return { from: st.from, to: st.to };
    if (st.preset === '7d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10), to: t };
    if (st.preset === '30d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), to: t };
    return { from: `${t.slice(0, 7)}-01`, to: t };
  }

  /* ---------------------------------------------------------------- shell */
  function root() {
    const view = document.getElementById('view-dailytracker'); if (!view) return null;
    let r = document.getElementById('shtRoot');
    if (!r) { r = document.createElement('div'); r.id = 'shtRoot'; r.className = 'sht-root'; view.insertBefore(r, view.firstChild); }
    view.classList.add('sht-on'); return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <div class="shx-seg" role="tablist" aria-label="Tracker"><button type="button" role="tab" class="on" aria-selected="true">Activity</button><button type="button" role="tab" data-shx="followups">Follow-ups &amp; Reminders</button><button type="button" role="tab" data-shx="visits">Customer Visits</button></div>
      <header class="sht-head">
        <div><h1>Tracker</h1><p class="sht-sub" id="shtSub">Track calls, visits, follow-ups, tasks and team activities across your state.</p></div>
        <div class="sht-head-ctl">
          <label class="sht-ctl">${icon('calendar', 18)}<span class="sr-only">Period</span><select id="shtPeriod"><option value="mtd"></option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="custom">Custom range</option></select></label>
          <span class="sht-custom" id="shtCustom" hidden><input type="date" id="shtFrom" aria-label="From"><input type="date" id="shtTo" aria-label="To"><button type="button" class="btn btn-ghost btn-sm" id="shtApplyRange">Apply</button></span>
          <label class="sht-ctl sht-branch"><span class="sr-only">City</span><select id="shtBranch" title="The customer's city"><option value="">All Cities</option></select></label>
        </div>
      </header>
      <div id="shtStatus" role="status" aria-live="polite"></div>
      <div class="sht-kpis" id="shtKpis"></div>
      <div id="shtFilters"></div>
      <div id="shtMain"></div>
      <div class="sht-bottom" id="shtBottom"></div>`;
    document.getElementById('shtPeriod').onchange = (e) => { st.preset = e.target.value; document.getElementById('shtCustom').hidden = st.preset !== 'custom'; if (st.preset !== 'custom') { st.page = 1; load(); } };
    document.getElementById('shtApplyRange').onclick = () => { const f = document.getElementById('shtFrom').value; const t = document.getElementById('shtTo').value; if (!f || !t || f > t) { msg('Choose a start date on or before the end date.', 'warn'); return; } st.from = f; st.to = t; st.page = 1; load(); };
    r.querySelectorAll('[data-shx]').forEach((b) => b.addEventListener('click', () => { if (typeof window.shxOpen === 'function') window.shxOpen(b.dataset.shx); }));
    document.getElementById('shtBranch').onchange = (e) => { st.branch = e.target.value; st.page = 1; load(); };
  }
  function msg(t, tone) { const el = document.getElementById('shtStatus'); if (!el) return; el.className = t ? `sht-status sht-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  /* ---------------------------------------------------------------- data */
  async function load() {
    if (loading) return; loading = true;
    const r = range();
    const qs = new URLSearchParams({ from: r.from, to: r.to, tab: st.tab, page: String(st.page), per_page: String(st.per_page) });
    for (const k of ['branch', 'search', 'type', 'assigned', 'status', 'priority', 'month', 'day']) if (st[k]) qs.set(k, st[k]);
    if (!last) document.getElementById('shtKpis').innerHTML = '<div class="sht-kpi sht-skel"></div>'.repeat(6);
    try {
      last = await api(`/state-head/tracker?${qs}`); msg(''); st.page = last.page;
      render();
    } catch (e) {
      msg(e.status === 403 ? 'You do not have permission to view the tracker.' : `Could not load the tracker: ${e.message || 'error'}.`, 'error');
      if (!last) document.getElementById('shtMain').innerHTML = '<div class="card sht-empty">The tracker is unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="shtRetry">Try again</button></div>';
      document.getElementById('shtRetry')?.addEventListener('click', load);
    } finally { loading = false; }
  }

  /* ---------------------------------------------------------------- render */
  const pill = (txt, cls) => `<span class="sht-pill ${cls}">${esc(txt)}</span>`;
  const prioPill = (p) => (p ? pill(PRIO[p], `sht-pr-${p}`) : '<span class="sht-muted" title="No priority set on the enquiry">—</span>');
  const statusPill = (s) => pill(STATUS[s] || s, `sht-s-${s}`);
  const typeCell = (t) => `<span class="sht-type ${TYPE[t].cls}">${icon(TYPE[t].icon, 16)}<span>${esc(TYPE[t].label)}</span></span>`;
  const trend = (v) => (v === null || v === undefined ? '<span class="sht-muted">No earlier data</span>' : `<span class="${v >= 0 ? 'sht-good' : 'sht-bad'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}%</span> <span class="sht-muted">from previous period</span>`);
  const overdueFoot = (n) => (n > 0 ? `<span class="sht-bad">▲ ${num(n)}</span> <span class="sht-bad-soft">overdue</span>` : '<span class="sht-muted">None overdue</span>');
  // 4 Dec 2026 (owner's testing sheet: "make all these options clickable"): each card filters the activity list.
  const CARD = { calls: { tab: 'call', type: '', status: '' }, visits: { tab: 'visit', type: '', status: '' }, followups: { tab: 'followup', type: '', status: '' },
    quotations: { tab: 'all', type: 'quotation', status: '' }, done: { tab: 'task', type: '', status: 'completed' }, pending: { tab: 'task', type: '', status: 'pending' } };
  const cardOn = (c) => { const f = CARD[c]; return !!f && st.tab === f.tab && (st.type || '') === f.type && (st.status || '') === f.status; };
  function kpi(tone, ic, label, value, foot, title, card) {
    return `<div class="sht-kpi sht-k-${tone} tp-card-go ${card && cardOn(card) ? 'tp-card-on' : ''}" role="button" tabindex="0" data-card="${esc(card || '')}" aria-label="${esc(label)}: show these activities" ${title ? `title="${esc(title)}"` : ''}><div class="sht-kpi-ic">${icon(ic, 28)}</div><div><div class="sht-kpi-label">${esc(label)}</div><div class="sht-kpi-value">${value}</div><div class="sht-kpi-foot">${foot}</div></div></div>`;
  }
  const opt = (list, cur, all, map = (x) => [x, x]) => `<option value="">${all}</option>` + list.map((x) => { const [v, l] = map(x); return `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

  function render() {
    const d = last; const k = d.kpis; const o = d.options;
    document.getElementById('shtSub').textContent = `Track calls, visits, follow-ups, tasks and team activities across ${d.scope_label || d.state}.`;
    const mtd = document.querySelector('#shtPeriod option[value="mtd"]'); if (mtd) mtd.textContent = `${fmtIso(`${istToday().slice(0, 7)}-01`)} - ${fmtIso(istToday())}`;
    const br = document.getElementById('shtBranch'); br.innerHTML = opt(o.branches, st.branch, 'All Cities');
    document.getElementById('shtKpis').innerHTML = [
      kpi('blue', 'phone', 'Total Calls', num(k.calls), trend(k.calls_change_pct), 'Calls logged on enquiries in the period', 'calls'),
      kpi('sky', 'users', 'Customer Visits', num(k.visits), trend(k.visits_change_pct), 'Customer visits logged in the period', 'visits'),
      kpi('red', 'clip', 'Follow-ups', num(k.followups), overdueFoot(k.followups_overdue), 'Follow-up tasks due in the period; overdue = open and past due', 'followups'),
      kpi('purple', 'doc', 'Quotations', num(k.quotations), trend(k.quotations_change_pct), 'Quotations created in the period', 'quotations'),
      kpi('green', 'target', 'Tasks Completed', num(k.tasks_completed), trend(k.tasks_completed_change_pct), 'Tasks marked done in the period', 'done'),
      kpi('rose', 'alarm', 'Pending Tasks', num(k.pending_tasks), overdueFoot(k.pending_overdue), 'All open tasks today', 'pending'),
    ].join('');
    document.querySelectorAll('#shtKpis [data-card]').forEach((c) => {
      const go = () => { const f = CARD[c.dataset.card]; if (!f) return; Object.assign(st, f, { page: 1 }); Promise.resolve(load()).then(() => document.getElementById('shtMain')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
      c.addEventListener('click', go); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });

    document.getElementById('shtFilters').innerHTML = `<form class="card sht-filters" id="shtFilterForm" role="search">
      <label class="sht-search">${icon('search', 18)}<input type="search" id="shtSearch" placeholder="Search by customer, lead, activity, employee..." value="${esc(st.search)}" aria-label="Search activities"></label>
      <label>Activity Type<select id="shtType">${opt(o.types, st.type, 'All Types', (x) => [x.key, x.label])}</select></label>
      <label>Assigned To<select id="shtAssigned">${opt(o.sales_engineers, st.assigned, 'All Sales Engineers', (x) => [x.id, x.name])}</select></label>
      <label>Status<select id="shtStatusF">${opt(o.statuses, st.status, 'All Statuses', (x) => [x, STATUS[x]])}</select></label>
      <label>Priority<select id="shtPriority">${opt(o.priorities, st.priority, 'All Priorities', (x) => [x, PRIO[x]])}<option value="none" ${st.priority === 'none' ? 'selected' : ''}>Not set</option></select></label>
      <button type="submit" class="btn btn-primary sht-btn-primary sht-apply">Apply Filters</button>
      <button type="button" class="btn btn-ghost sht-clear" id="shtClear">Clear</button>
      <button type="button" class="btn btn-primary sht-btn-primary sht-add" id="shtAdd">${icon('plus', 16)} Add Activity</button>
    </form>`;
    document.getElementById('shtFilterForm').onsubmit = (e) => {
      e.preventDefault();
      st.search = document.getElementById('shtSearch').value.trim(); st.type = document.getElementById('shtType').value; st.assigned = document.getElementById('shtAssigned').value;
      st.status = document.getElementById('shtStatusF').value; st.priority = document.getElementById('shtPriority').value;
      st.tab = st.type && st.type !== 'quotation' ? st.type : 'all'; st.page = 1; load();
    };
    document.getElementById('shtClear').onclick = () => { Object.assign(st, { search: '', type: '', assigned: '', status: '', priority: '', tab: 'all', page: 1 }); load(); };
    document.getElementById('shtAdd').onclick = () => { if (typeof window.openFollowupTask === 'function') window.openFollowupTask(); else msg('The task dialog is not available.', 'warn'); };
    renderTable(); renderBottom();
  }

  function renderTable() {
    const d = last;
    const tabs = [['all', 'Activities'], ['call', 'Calls'], ['visit', 'Visits'], ['followup', 'Follow-ups'], ['meeting', 'Meetings'], ['task', 'Tasks']];
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    document.getElementById('shtMain').innerHTML = `<section class="card sht-list" aria-label="Activities">
      <div class="sht-tabs" role="tablist" aria-label="Activity type">
        ${tabs.map(([key, label], i) => `<button type="button" role="tab" class="sht-tab ${st.tab === key ? 'active' : ''} ${i === 0 ? 'sht-tab-first' : ''}" aria-selected="${st.tab === key}" data-tab="${key}">${i === 0 ? `<span class="sht-tab-ic">${icon('activity', 16)}</span>` : ''}${esc(label)} (${num(d.tabs[key] || 0)})</button>`).join('')}
      </div>
      ${d.items.length ? `<div class="sht-table-wrap"><table class="sht-table">
        <caption class="sr-only">Activities, ${num(d.total)} matching, page ${d.page} of ${d.pages}</caption>
        <thead><tr><th scope="col" class="sht-cb"><span class="sr-only">Select</span><input type="checkbox" id="shtPickAll" aria-label="Select all on this page"></th><th scope="col">Date &amp; Time</th><th scope="col">Type</th><th scope="col">Customer / Lead</th><th scope="col">Subject / Notes</th><th scope="col">Assigned To</th><th scope="col">Status</th><th scope="col">Priority <span title="Priority is set on the enquiry">${icon('info', 13)}</span></th><th scope="col">Next Action</th><th scope="col">Actions</th></tr></thead>
        <tbody>${d.items.map((x) => `<tr data-key="${esc(x.key)}">
          <td class="sht-cb"><input type="checkbox" aria-label="Select activity on ${esc(x.customer)}"></td>
          <td>${esc(fmtTime(x.at))}</td><td>${typeCell(x.type)}</td>
          <th scope="row"><button type="button" class="sht-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button></th>
          <td class="sht-subj">${esc(x.subject)}</td><td>${esc(x.assigned_to)}</td><td>${statusPill(x.status)}</td><td>${prioPill(x.priority)}</td>
          <td class="sht-next">${esc(shortDates(x.next_action) || '—')}</td>
          <td class="sht-act"><button type="button" class="sht-btn-view" data-lead="${esc(x.lead_id)}">View</button>
            <details class="sht-rowmenu"><summary class="sht-dots" aria-label="More actions">${icon('dots', 16)}</summary>
              <div class="sht-menu" role="menu"><button type="button" role="menuitem" data-lead="${esc(x.lead_id)}">Open enquiry</button>
                <div class="sht-menu-h">Enquiry priority</div>
                ${['high', 'medium', 'low'].map((p) => `<button type="button" role="menuitemradio" aria-checked="${x.priority === p}" data-prio="${p}" data-id="${esc(x.lead_id)}">${PRIO[p]}${x.priority === p ? ' ✓' : ''}</button>`).join('')}
                ${x.priority ? `<button type="button" role="menuitem" data-prio="" data-id="${esc(x.lead_id)}">Clear priority</button>` : ''}
              </div></details></td></tr>`).join('')}</tbody></table></div>` : `<div class="sht-empty">No activities match these filters for ${esc(fmtIso(d.period.from))} - ${esc(fmtIso(d.period.to))}.</div>`}
      <div class="sht-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)} activities</span>
        <span class="sht-pages">${pager(d.page, d.pages)}<label><span class="sr-only">Rows per page</span><select id="shtPer">${d.options.per_page.map((n) => `<option value="${n}" ${n === d.per_page ? 'selected' : ''}>${n} per page</option>`).join('')}</select></label></span></div>
    </section>`;
    const m = document.getElementById('shtMain');
    m.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; st.type = b.dataset.tab === 'all' ? '' : b.dataset.tab; st.page = 1; load(); }));
    m.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(); }));
    document.getElementById('shtPer')?.addEventListener('change', (e) => { st.per_page = Number(e.target.value); st.page = 1; load(); });
    document.getElementById('shtPickAll')?.addEventListener('change', (e) => m.querySelectorAll('tbody input[type="checkbox"]').forEach((c) => { c.checked = e.target.checked; }));
    m.querySelectorAll('[data-lead]').forEach((b) => b.addEventListener('click', () => openLead(b.dataset.lead)));
    m.querySelectorAll('[data-prio]').forEach((b) => b.addEventListener('click', () => setPriority(b.dataset.id, b.dataset.prio)));
    m.querySelectorAll('details.sht-rowmenu').forEach((dd) => dd.addEventListener('toggle', () => { if (dd.open) m.querySelectorAll('details[open]').forEach((x) => { if (x !== dd) x.open = false; }); }));
  }
  function pager(page, pages) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="sht-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `data-pg="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
    const list = [...set].sort((a, b) => a - b); let out = btn(page - 1, '‹', 'Previous page', page <= 1); let prev = 0;
    for (const p of list) { if (p - prev > 1) out += '<span class="sht-gap">…</span>'; out += btn(p, p, `Page ${p}`, false, p === page); prev = p; }
    return out + btn(page + 1, '›', 'Next page', page >= pages);
  }

  /* ---------------------------------------------------------------- bottom row */
  function calendar(s, today) {
    const [y, m] = s.month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1)); const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate(); const lead = first.getUTCDay();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<span class="sht-cal-x"></span>');
    for (let dd = 1; dd <= daysIn; dd++) {
      const iso = `${s.month}-${String(dd).padStart(2, '0')}`; const n = s.days[iso] || 0;
      cells.push(`<button type="button" class="sht-cal-d ${iso === s.day ? 'sel' : ''} ${iso === today ? 'today' : ''} ${n ? 'has' : ''}" data-day="${iso}" aria-label="${esc(fmtIso(iso))}${n ? `, ${n} scheduled` : ''}" aria-pressed="${iso === s.day}">${dd}</button>`);
    }
    const title = first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `<div class="sht-cal"><div class="sht-cal-h"><button type="button" class="sht-cal-nav" data-mon="-1" aria-label="Previous month">${icon('left', 16)}</button><b>${esc(title)}</b><button type="button" class="sht-cal-nav" data-mon="1" aria-label="Next month">${icon('right', 16)}</button></div>
      <div class="sht-cal-g" role="group" aria-label="${esc(title)}">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => `<span class="sht-cal-w">${w}</span>`).join('')}${cells.join('')}</div></div>`;
  }
  function renderBottom() {
    const d = last; const s = d.schedule;
    const recent = st.recent === 'visits' ? d.recent_visits : d.recent_calls;
    document.getElementById('shtBottom').innerHTML = `
      <section class="card sht-card" aria-labelledby="shtSchT"><div class="sht-card-h"><h2 id="shtSchT"><span class="sht-h-ic">${icon('calendar', 16)}</span>Team Schedule</h2><button type="button" class="sht-viewall" id="shtSchAll">View All</button></div>
        <div class="sht-sched">${calendar(s, d.today)}
          <div class="sht-agenda"><b class="sht-agenda-d">${esc(fmtIso(s.day))}</b>
            ${s.agenda.length ? `<ul>${s.agenda.map((a) => `<li class="${TYPE[a.type].cls}"><span class="sht-agenda-t">${a.timed ? esc(fmtClock(a.at)) : 'All day'}</span><span class="sht-dot"></span><span class="sht-agenda-b"><b>${esc(TYPE[a.type].label)}</b><button type="button" class="sht-link sht-agenda-c" data-lead="${esc(a.lead_id)}">${esc(a.customer)}</button></span></li>`).join('')}</ul>` : '<p class="sht-muted">Nothing scheduled.</p>'}
          </div></div></section>
      <section class="card sht-card" aria-labelledby="shtUpT"><div class="sht-card-h"><h2 id="shtUpT"><span class="sht-h-ic sht-h-red">${icon('bell', 16)}</span>Upcoming Follow-ups (${num(d.upcoming_total)})</h2><button type="button" class="sht-viewall" id="shtUpAll">View All</button></div>
        ${d.upcoming.length ? `<div class="sht-table-wrap"><table class="sht-table sht-compact"><thead><tr><th scope="col">Due Date</th><th scope="col">Customer</th><th scope="col">Type</th><th scope="col">Assigned To</th><th scope="col">Priority</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>
          ${d.upcoming.map((x) => `<tr><td class="${x.due_today ? 'sht-due' : ''}">${esc(fmtIso(x.due_date))}</td><th scope="row"><button type="button" class="sht-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button></th><td><span class="sht-type ${TYPE[x.type].cls}" title="${esc(x.subject)}">${icon(TYPE[x.type].icon, 14)}<span>${esc(x.subject || TYPE[x.type].label)}</span></span></td><td>${esc(x.assigned_to)}</td><td>${prioPill(x.priority)}</td><td><button type="button" class="sht-btn-view" data-lead="${esc(x.lead_id)}">View</button></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="sht-empty">No upcoming follow-ups.</div>'}</section>
      <section class="card sht-card" aria-labelledby="shtRcT"><div class="sht-card-h"><h2 id="shtRcT"><span class="sht-h-ic">${icon('phone', 16)}</span>Recent Calls &amp; Visits</h2></div>
        <div class="sht-rtabs" role="tablist"><button type="button" role="tab" class="sht-rtab ${st.recent === 'calls' ? 'active' : ''}" aria-selected="${st.recent === 'calls'}" data-recent="calls">Recent Calls</button><button type="button" role="tab" class="sht-rtab ${st.recent === 'visits' ? 'active' : ''}" aria-selected="${st.recent === 'visits'}" data-recent="visits">Recent Visits</button></div>
        ${recent.length ? `<ul class="sht-recent">${recent.map((x) => `<li><span class="sht-r-ic">${icon(st.recent === 'visits' ? 'visit' : 'phone', 15)}</span><button type="button" class="sht-link" data-lead="${esc(x.lead_id)}">${esc(x.customer)}</button><span class="sht-r-at">${esc(fmtTime(x.at))}</span><span class="sht-r-d">${st.recent === 'visits' ? esc(x.assigned_to) : `${icon('phone', 12)} ${esc(dur(x.duration_seconds))}`}</span></li>`).join('')}</ul>` : `<div class="sht-empty">No ${st.recent === 'visits' ? 'visits' : 'calls'} logged yet.</div>`}
        <p class="sht-muted sht-note">Monitoring only. Customer calls are placed by the customer-facing teams.</p></section>`;
    const b = document.getElementById('shtBottom');
    b.querySelectorAll('[data-lead]').forEach((x) => x.addEventListener('click', () => openLead(x.dataset.lead)));
    b.querySelectorAll('[data-day]').forEach((x) => x.addEventListener('click', () => { st.month = s.month; st.day = x.dataset.day; load(); }));
    b.querySelectorAll('[data-mon]').forEach((x) => x.addEventListener('click', () => {
      const [y, m] = s.month.split('-').map(Number); const nd = new Date(Date.UTC(y, m - 1 + Number(x.dataset.mon), 1));
      st.month = nd.toISOString().slice(0, 7); st.day = ''; load();
    }));
    b.querySelectorAll('[data-recent]').forEach((x) => x.addEventListener('click', () => { st.recent = x.dataset.recent; renderBottom(); }));
    document.getElementById('shtSchAll').onclick = () => { Object.assign(st, { tab: 'all', type: '', status: '', page: 1 }); load(); document.getElementById('shtMain')?.scrollIntoView({ behavior: 'smooth' }); };
    document.getElementById('shtUpAll').onclick = () => { Object.assign(st, { tab: 'followup', type: 'followup', status: '', page: 1 }); load(); document.getElementById('shtMain')?.scrollIntoView({ behavior: 'smooth' }); };
  }

  /* ---------------------------------------------------------------- actions */
  async function openLead(id) {
    if (typeof cache !== 'undefined' && cache) {
      cache.leads = cache.leads || [];
      if (!cache.leads.some((l) => l.id === id)) { try { const l = await api(`/leads/${encodeURIComponent(id)}`); if (l && l.id) cache.leads.push(l); } catch (_) { msg(`Could not open ${id}. It may be outside your access.`, 'warn'); return; } }
    }
    if (typeof window.openLeadActions === 'function') window.openLeadActions(id);
  }
  async function setPriority(id, p) {
    try {
      await api(`/state-head/enquiries/${encodeURIComponent(id)}/priority`, { method: 'PATCH', body: { priority: p || null } });
      if (typeof toast === 'function') toast(p ? `${id}: priority set to ${PRIO[p]}` : `${id}: priority cleared`, 'ok');
      load();
    } catch (e) { msg(`Could not set the priority: ${e.message || 'error'}.`, 'error'); }
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('#shtRoot details')) document.querySelectorAll('#shtRoot details[open]').forEach((o) => { o.open = false; }); });

  /* ---------------------------------------------------------------- hook into the Tracker view */
  const original = window.loadDailySalesTracker;
  window.loadDailySalesTracker = function () {
    const view = document.getElementById('view-dailytracker');
    if (!isStateHead()) {
      document.getElementById('shtRoot')?.remove(); view?.classList.remove('sht-on');
      return typeof original === 'function' ? original.apply(this, arguments) : undefined;
    }
    const r = root(); if (!r) return undefined; shell(r); return load();
  };
  // After the task dialog saves, app.js calls refresh(); reload the tracker if it is showing.
  if (typeof window.refresh === 'function' && !window.refresh.__sht) {
    const orig = window.refresh;
    const wrapped = async function () { const out = await orig.apply(this, arguments); if (isStateHead() && document.getElementById('view-dailytracker')?.classList.contains('active') && document.getElementById('shtRoot')) load(); return out; };
    wrapped.__sht = true; Object.keys(orig).forEach((k) => { wrapped[k] = orig[k]; }); window.refresh = wrapped;
  }
})();
