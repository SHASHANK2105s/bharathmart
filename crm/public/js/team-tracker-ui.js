/* Team Tracker for management roles (23 Oct 2026): "Daily Sales Tracker & Target vs. Achievement".
 * Replaces the Tracker view content for Super Admin, Sales Head / Director, State Head, Branch Head, Sales Manager
 * and Management Viewer; Sales Engineers keep the existing personal tracker. Data: GET /api/reports/daily-tracker
 * (scoped on the server to the viewer's area) with ?tiers=sales_engineer&compare=1. Targets: POST /api/rewards/targets.
 * Monitoring only: no calling controls (customer calls are placed by Sales Engineers). Loaded after app.js. */
(function () {
  'use strict';

  const TEAM_TIERS = ['super_admin', 'sales_head', 'sales_director', 'management_viewer', 'state_head', 'branch_head', 'sales_manager'];
  const TARGET_SETTER_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'];
  const SE_TIERS = 'sales_engineer,sales_executive';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isTeamViewer = () => { const u = me(); return !!u && TEAM_TIERS.includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
  const inrShort = (v) => { const n = Number(v) || 0; if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`; if (n >= 1e5) return `₹${(n / 1e5).toFixed(1)}L`; if (n >= 1e3) return `₹${(n / 1e3).toFixed(1)}K`; return inr(n); };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  let state = { from: '', to: '', userId: '' };
  let last = null; let loading = false;

  const STATUS = {
    on_track: { label: 'On Track', cls: 'tt-ok', icon: '●' },
    needs_attention: { label: 'Needs Attention', cls: 'tt-warn', icon: '●' },
    behind: { label: 'Behind', cls: 'tt-bad', icon: '●' },
    no_target: { label: 'Target not set', cls: 'tt-none', icon: '○' },
  };
  const statusOf = (r) => STATUS[r.pace_status] || STATUS.no_target;

  function delta(cur, prev, { goodWhenUp = true } = {}) {
    if (prev === undefined || prev === null) return '';
    cur = Number(cur) || 0; prev = Number(prev) || 0;
    if (cur === prev) return '<span class="tt-delta tt-flat">No change vs last period</span>';
    if (prev === 0) return `<span class="tt-delta ${goodWhenUp ? 'tt-up-good' : 'tt-up-bad'}"><span aria-hidden="true">▲</span> New vs last period</span>`;
    const pct = Math.round(((cur - prev) / prev) * 100);
    const up = cur > prev; const good = goodWhenUp ? up : !up;
    return `<span class="tt-delta ${good ? 'tt-up-good' : 'tt-up-bad'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> ${up ? '+' : ''}${pct}% vs last period</span>`;
  }

  /* ---------------------------------------------------------------- shell */
  function ensureRoot() {
    const view = document.getElementById('view-dailytracker');
    if (!view) return null;
    let root = document.getElementById('teamTrackerRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'teamTrackerRoot'; root.className = 'tt-root';
      view.insertBefore(root, view.firstChild);
    }
    // The personal tracker's header, filter bar and KPI cards are replaced by the team view. Its target scorecard,
    // date-wise daily rows and record drill-down stay available in a collapsible "Detailed daily records" section
    // (moved, not copied: same elements and ids, filled by the existing loader with the team filters).
    const legacy = [...view.children].filter((el) => el !== root);
    legacy.forEach((el, i) => { el.dataset.ttLegacyIndex = String(i); });
    const detailCards = legacy.filter((el) => el.querySelector('#dsrTargetTableBody, #dsrDailyRowsBody, #dsrDrillBody'));
    legacy.filter((el) => !detailCards.includes(el)).forEach((el) => el.classList.add('tt-hidden-legacy'));
    let details = document.getElementById('ttDetails');
    if (!details) {
      details = document.createElement('details');
      details.id = 'ttDetails'; details.className = 'card tt-details';
      details.innerHTML = '<summary><span>Detailed daily records</span><span class="tt-muted-inline">Target scorecard, date-wise daily rows and record drill-down for the same filters</span></summary><div class="tt-details-body"></div>';
    }
    root.appendChild(details);
    const box = details.querySelector('.tt-details-body');
    detailCards.forEach((el) => box.appendChild(el));
    return root;
  }
  // Put the moved cards back in their original order (a non-team user signs in later in the same tab).
  function restoreLegacy() {
    const view = document.getElementById('view-dailytracker');
    if (!view) return;
    const moved = [...document.querySelectorAll('#ttDetails [data-tt-legacy-index]')];
    const all = [...view.querySelectorAll('[data-tt-legacy-index]')].concat(moved)
      .filter((el, i, arr) => arr.indexOf(el) === i)
      .sort((a, b) => Number(a.dataset.ttLegacyIndex) - Number(b.dataset.ttLegacyIndex));
    all.forEach((el) => { el.classList.remove('tt-hidden-legacy'); view.appendChild(el); });
    document.getElementById('teamTrackerRoot')?.remove();
  }
  // Keep the detailed records on the same filters as the team view, then let the existing loader fill them.
  function loadDetails() {
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setVal('dsrDateFrom', state.from); setVal('dsrDateTo', state.to);
    const userSel = document.getElementById('dsrUserFilter');
    if (userSel) {
      if (state.userId && ![...userSel.options].some((o) => o.value === String(state.userId))) {
        const o = document.createElement('option'); o.value = String(state.userId); o.textContent = String(state.userId); userSel.appendChild(o);
      }
      userSel.value = state.userId || '';
    }
    if (typeof original === 'function') { try { return original(); } catch (_) { return undefined; } }
    return undefined;
  }
  function shell(root) {
    if (root.dataset.ready) return;
    root.dataset.ready = '1';
    const today = new Date(Date.now() + 5.5 * 3600000);
    const dateLabel = today.toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    root.innerHTML = `
      <header class="tt-head">
        <div><p class="eyebrow">Sales Tracker</p><h1>Daily Sales Tracker &amp; Target vs. Achievement</h1>
          <p class="tt-sub">Team activity, follow-ups and target progress</p></div>
        <div class="tt-head-side"><div class="tt-date"><span aria-hidden="true">📅</span> ${esc(dateLabel)}</div>
          <p class="tt-sub">Monitor your team's performance and spot bigger opportunities.</p></div>
      </header>
      <form class="card tt-filters" id="ttFilters" onsubmit="return false" aria-label="Tracker filters">
        <label>From date<input type="date" id="ttFrom"></label>
        <label>To date<input type="date" id="ttTo"></label>
        <label>Team member<select id="ttMember"><option value="">All Sales Engineers</option></select></label>
        <button type="button" class="btn btn-primary" id="ttApply">Apply Filters</button>
        <button type="button" class="btn btn-ghost" id="ttToday">Today</button>
        <button type="button" class="btn btn-ghost" id="ttMtd">This Month (MTD)</button>
        <span class="tt-filter-gap"></span>
        <button type="button" class="btn btn-ghost btn-sm" id="ttCsv" title="Download the tracker for these filters">⬇ CSV</button>
        <button type="button" class="btn btn-ghost btn-sm" id="ttXlsx" title="Download the tracker as an Excel workbook">⬇ Excel</button>
      </form>
      <div id="ttStatus" role="status" aria-live="polite"></div>
      <div id="ttBody"></div>`;
    const set = (from, to) => { state.from = from; state.to = to; document.getElementById('ttFrom').value = from; document.getElementById('ttTo').value = to; };
    document.getElementById('ttApply').onclick = () => {
      const f = document.getElementById('ttFrom').value; const t = document.getElementById('ttTo').value;
      if (!f || !t) return msg('Choose both dates.', 'warn');
      if (f > t) return msg('The start date must be before the end date.', 'warn');
      state.from = f; state.to = t; state.userId = document.getElementById('ttMember').value; load();
    };
    document.getElementById('ttToday').onclick = () => { const d = istToday(); set(d, d); load(); };
    document.getElementById('ttMtd').onclick = () => { const d = istToday(); set(`${d.slice(0, 7)}-01`, d); load(); };
    document.getElementById('ttMember').onchange = (e) => { state.userId = e.target.value; load(); };
    const exp = (fmt) => window.open(`/api/export/daily-tracker.${fmt}?${query(false).toString()}`, '_blank');
    document.getElementById('ttCsv').onclick = () => exp('csv');
    document.getElementById('ttXlsx').onclick = () => exp('xlsx');
    const d = istToday(); set(`${d.slice(0, 7)}-01`, d);
  }
  function msg(text, tone) { const el = document.getElementById('ttStatus'); if (!el) return; el.className = text ? `tt-status tt-status-${tone || 'info'}` : ''; el.textContent = text || ''; }
  function query(withCompare = true) {
    const qs = new URLSearchParams({ date_from: state.from, date_to: state.to, tiers: SE_TIERS });
    if (state.userId) qs.set('user_id', state.userId);
    if (withCompare) qs.set('compare', '1');
    return qs;
  }

  /* ---------------------------------------------------------------- load */
  async function load() {
    if (loading) return; loading = true;
    const body = document.getElementById('ttBody');
    if (!last) body.innerHTML = '<div class="tt-kpis">' + '<div class="tt-kpi tt-skel"></div>'.repeat(7) + '</div>';
    body.setAttribute('aria-busy', 'true'); msg('Loading…');
    try {
      const data = await api(`/reports/daily-tracker?${query().toString()}`);
      last = data; msg(''); render(data);
      loadDetails();
    } catch (e) {
      msg(e.status === 403 ? 'You do not have permission to view the team tracker.' : `Could not load the tracker: ${e.message || 'error'}.`, 'error');
      if (!last) body.innerHTML = '<div class="card tt-empty">The team tracker is unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="ttRetry">Try again</button></div>';
      document.getElementById('ttRetry')?.addEventListener('click', load);
    } finally { loading = false; body.removeAttribute('aria-busy'); }
  }

  /* ---------------------------------------------------------------- render */
  function kpi({ icon, tone, label, value, foot, extra }) {
    return `<div class="tt-kpi tt-tone-${tone}${label === 'Revenue vs Target' ? ' tt-kpi-rev' : ''}" role="group" aria-label="${esc(label)}">
      <div class="tt-kpi-icon" aria-hidden="true">${icon}</div>
      <div class="tt-kpi-main"><div class="tt-kpi-label">${esc(label)}</div><div class="tt-kpi-value">${value}</div>${extra || ''}<div class="tt-kpi-foot">${foot || ''}</div></div></div>`;
  }
  function bar(pct, cls) { const w = Math.max(0, Math.min(100, Number(pct) || 0)); return `<div class="tt-bar" role="presentation"><span class="${cls}" style="width:${w}%"></span></div>`; }
  function pctCls(pct, elapsed) { if (pct === null || pct === undefined) return 'tt-none'; return pct >= elapsed ? 'tt-ok' : pct >= elapsed / 2 ? 'tt-warn' : 'tt-bad'; }

  function render(data) {
    const t = data.totals || {}; const p = (data.previous && data.previous.totals) || null;
    const reps = (data.rep_summary || []);
    const sel = document.getElementById('ttMember');
    if (sel && !state.userId) {
      const current = sel.value;
      sel.innerHTML = '<option value="">All Sales Engineers</option>' + reps.map((r) => `<option value="${esc(r.user_id)}">${esc(r.user_name)}</option>`).join('');
      sel.value = current;
    }
    const elapsed = reps.length ? reps[0].month_elapsed_pct : 100;
    const revPct = t.target_revenue > 0 ? Math.round((t.actual_revenue / t.target_revenue) * 100) : null;
    const pv = (k) => (p ? p[k] : null);

    document.getElementById('ttBody').innerHTML = `
      <div class="tt-kpis">
        ${kpi({ icon: '👥', tone: 'blue', label: 'Assigned Leads', value: num(t.assigned_leads_period), foot: delta(t.assigned_leads_period, pv('assigned_leads_period')), extra: `<div class="tt-kpi-sub">${num(t.assigned_leads_total)} open in total</div>` })}
        ${kpi({ icon: '📞', tone: 'green', label: 'Calls Logged', value: num(t.daily_calls_count), foot: delta(t.daily_calls_count, pv('daily_calls_count')), extra: `<div class="tt-kpi-sub">${num(t.whatsapp_count)} WhatsApp</div><div class="tt-kpi-sub" data-tt-contact="1">${num(t.call_attempts)} call attempts · ${num(t.successful_contacts)} reached · ${num(t.unique_customers_contacted)} customers · ${num(t.pending_callbacks)} call-backs pending</div>` })}
        ${kpi({ icon: '📍', tone: 'violet', label: 'Customer Visits', value: num(t.customer_visits_count), foot: delta(t.customer_visits_count, pv('customer_visits_count')) })}
        ${kpi({ icon: '⚠', tone: 'red', label: 'Overdue Follow-ups', value: num(t.followups_overdue), foot: `<span class="tt-delta tt-flat">Open now, past due date</span>` })}
        ${kpi({ icon: '📄', tone: 'amber', label: 'Quotations Sent', value: num(t.quotations_count), foot: delta(t.quotations_count, pv('quotations_count')), extra: `<div class="tt-kpi-sub">${inrShort(t.quotations_value)}</div>` })}
        ${kpi({ icon: '🏆', tone: 'green', label: 'Orders Won', value: num(t.orders_won_count), foot: delta(t.orders_won_count, pv('orders_won_count')), extra: `<div class="tt-kpi-sub">${inrShort(t.orders_won_value)}</div>` })}
        ${kpi({ icon: '📊', tone: 'blue', label: 'Revenue vs Target', value: `${inrShort(t.actual_revenue)} <span class="tt-of">/ ${t.target_revenue > 0 ? inrShort(t.target_revenue) : 'no target'}</span>`,
          foot: revPct === null ? '<span class="tt-delta tt-flat">Monthly targets not set</span>' : `<div class="tt-rev"><b class="${pctCls(revPct, elapsed)}-text">${revPct}%</b>${bar(revPct, pctCls(revPct, elapsed))}</div>` })}
      </div>
      <div class="tt-row">
        ${targetsCard(data, elapsed)}
        ${followupCard(data)}
      </div>
      ${activityCard(data)}`;

    document.querySelectorAll('#ttBody [data-view-person]').forEach((b) => b.addEventListener('click', () => {
      if (typeof goToEnquiries === 'function') goToEnquiries('', '', Number(b.dataset.viewPerson), b.dataset.name);
    }));
    document.querySelectorAll('#ttBody [data-fu]').forEach((b) => b.addEventListener('click', () => openFollowups(b.dataset.fu)));
    document.getElementById('ttSetTargets')?.addEventListener('click', openTargets);
  }

  function targetsCard(data, elapsed) {
    const reps = data.rep_summary || [];
    const month = data.filters.month;
    const monthLabel = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const canSet = TARGET_SETTER_TIERS.includes((me() || {}).tier);
    const rows = reps.map((r) => {
      const tv = r.target_vs_achievement || {}; const pct = tv.revenue_achievement_pct;
      const cls = pctCls(pct, elapsed);
      return `<tr><th scope="row">${esc(r.user_name)}<span class="tt-muted">${esc(r.branch || '')}</span></th>
        <td>${tv.target_revenue > 0 ? esc(inr(tv.target_revenue)) : '<span class="tt-muted-inline">Not set</span>'}</td>
        <td>${esc(inr(tv.actual_revenue))}</td>
        <td class="tt-bar-cell">${pct === null ? '' : bar(pct, cls)}</td>
        <td class="tt-pct"><b class="${cls}-text">${pct === null ? '—' : `${esc(pct)}%`}</b></td>
        <td class="tt-collect">${Number(r.to_collect) > 0 ? `${esc(inr(r.to_collect))}<span class="tt-muted">${esc(num(r.to_collect_orders))} order${Number(r.to_collect_orders) === 1 ? '' : 's'}</span>${Number(r.to_collect_overdue) > 0 ? `<span class="tt-bad-text tt-overdue">${esc(inr(r.to_collect_overdue))} overdue</span>` : ''}` : '<span class="tt-muted-inline">Nothing due</span>'}</td></tr>`;
    }).join('');
    return `<section class="card tt-card" aria-labelledby="ttTargetsT"><header class="tt-card-head"><h2 id="ttTargetsT"><span aria-hidden="true">🎯</span> Team Target vs Achievement</h2>
        <div class="tt-card-actions"><span class="tt-pill">${esc(monthLabel)} · ${esc(elapsed)}% of month gone</span>${canSet && reps.length ? '<button type="button" class="btn btn-ghost btn-sm" id="ttSetTargets">Set targets</button>' : ''}</div></header>
      ${reps.length ? `<div class="tt-table-wrap"><table class="tt-table"><thead><tr><th scope="col">Sales engineer</th><th scope="col">Target (₹)</th><th scope="col">Achievement (₹)</th><th scope="col"><span class="sr-only">Progress</span></th><th scope="col" class="tt-pct-h">Achieved</th><th scope="col" title="Payment still to be collected on this salesman's orders, as of today">To collect (₹)</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <p class="tt-note">Colour shows pace against the month so far: green on pace, amber under pace, red under half of pace. "To collect" is the payment still due on each salesman's orders today (with GST), the same figure as Reports &gt; Accounts; overdue = past the payment due date, or 7 days after the order when no due date is set.</p>`
        : '<div class="tt-empty">No Sales Engineers in your area.</div>'}</section>`;
  }

  function followupCard(data) {
    const t = data.totals || {};
    const types = (t.followups_by_type || []);
    const max = Math.max(1, ...types.map((x) => x.count));
    const tile = (key, cls, icon, label, value, sub) => `<div class="tt-fu ${cls}"><div class="tt-fu-top"><span aria-hidden="true">${icon}</span> ${esc(label)}</div>
      <div class="tt-fu-v">${num(value)}</div><div class="tt-fu-sub">${esc(sub)}</div>
      <button type="button" class="tt-link" data-fu="${key}" aria-label="View ${esc(label)}">View</button></div>`;
    return `<section class="card tt-card" aria-labelledby="ttFuT"><header class="tt-card-head"><h2 id="ttFuT"><span aria-hidden="true">🕒</span> Follow-up &amp; SLA Overview</h2>
        <button type="button" class="tt-link" data-fu="all">View all</button></header>
      <div class="tt-fus">
        ${tile('overdue', 'tt-fu-bad', '🔔', 'Overdue follow-ups', t.followups_overdue, 'Past the due date')}
        ${tile('today', 'tt-fu-warn', '⏱', 'Due today', t.followups_due_today, 'Due within today')}
        ${tile('upcoming', 'tt-fu-ok', '📅', 'Upcoming', t.followups_upcoming_7d, 'Next 7 days')}
      </div>
      <h3 class="tt-h3">Open follow-ups by type</h3>
      ${types.some((x) => x.count) ? `<div class="tt-types">${types.map((x) => `<div class="tt-type"><span>${esc(x.type)}</span><div class="tt-bar"><span class="tt-type-bar" style="width:${Math.round((x.count / max) * 100)}%"></span></div><b>${num(x.count)}</b></div>`).join('')}</div>`
        : '<div class="tt-empty">No open follow-ups.</div>'}</section>`;
  }

  function activityCard(data) {
    const reps = data.rep_summary || [];
    const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
    const rows = reps.map((r, i) => { const s = statusOf(r); return `<tr>
      <td>${i + 1}</td>
      <th scope="row"><button type="button" class="tt-person" data-view-person="${esc(r.user_id)}" data-name="${esc(r.user_name)}">${esc(r.user_name)}</button></th>
      <td>${num(r.assigned_leads_period)}</td><td>${num(r.daily_calls_count)}<span class="tt-muted" data-tt-contact-row="${esc(r.user_id)}">${num(r.call_attempts)} tries · ${num(r.successful_contacts)} reached · ${num(r.unique_customers_contacted)} customers · ${num(r.pending_callbacks)} call-backs open</span></td><td>${num(r.whatsapp_count)}</td><td>${num(r.customer_visits_count)}</td>
      <td>${num(r.quotations_count)}</td><td>${num(r.orders_won_count)}</td>
      <td class="tt-last">${r.last_activity_at ? `${esc(when(r.last_activity_at))}<span class="tt-muted">${esc(r.last_activity_text || '')}</span>` : '<span class="tt-muted-inline">No activity yet</span>'}</td>
      <td><span class="tt-status-pill ${s.cls}"><span aria-hidden="true">${s.icon}</span> ${esc(s.label)}</span></td>
      <td><button type="button" class="tt-link" data-view-person="${esc(r.user_id)}" data-name="${esc(r.user_name)}">View details →</button></td></tr>`; }).join('');
    return `<section class="card tt-card" aria-labelledby="ttActT"><header class="tt-card-head"><h2 id="ttActT"><span aria-hidden="true">📋</span> Sales Engineer Daily Activity</h2>
        <span class="tt-info"><span aria-hidden="true">ⓘ</span> Monitoring view: customer calls are placed by the customer-facing teams (Sales Engineers, Service and AMC).</span></header>
      ${reps.length ? `<div class="tt-table-wrap"><table class="tt-table tt-activity"><thead><tr><th scope="col">#</th><th scope="col">Sales engineer</th><th scope="col">Leads handled</th><th scope="col">Calls</th><th scope="col">WhatsApp</th><th scope="col">Visits</th><th scope="col">Quotations</th><th scope="col">Orders won</th><th scope="col">Last activity</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <p class="tt-note">Status compares this month's achievement with how much of the month has passed. "Target not set" until a monthly target is entered.</p>`
        : '<div class="tt-empty">No Sales Engineers in your area.</div>'}</section>`;
  }

  /* ---------------------------------------------------------------- dialogs */
  function openFollowups(kind) {
    if (!last) return;
    const today = istToday(); const in7 = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    const names = new Map((last.rep_summary || []).map((r) => [Number(r.user_id), r.user_name]));
    const open = (last.records.followup_reminders || []).filter((x) => !(Number(x.done) === 1 || ['done', 'completed', 'cancelled'].includes(String(x.status || '').toLowerCase())));
    const pick = { overdue: (x) => x.due_date && x.due_date < today, today: (x) => x.due_date === today, upcoming: (x) => x.due_date > today && x.due_date <= in7, all: () => true }[kind] || (() => true);
    // Overdue: the customers whose next call is past due (same list as the figure, call-backs included).
    const base = kind === 'overdue' && Array.isArray(last.records.overdue_calls) ? last.records.overdue_calls : open.filter(pick);
    const list = base.slice().sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
    const title = { overdue: 'Overdue follow-ups', today: 'Follow-ups due today', upcoming: 'Follow-ups in the next 7 days', all: 'All open follow-ups' }[kind] || 'Follow-ups';
    const table = list.length ? `<div class="tt-table-wrap tt-dialog-table"><table class="tt-table"><thead><tr><th scope="col">Due</th><th scope="col">Customer</th><th scope="col">Type</th><th scope="col">Owner</th></tr></thead><tbody>
      ${list.slice(0, 100).map((x) => `<tr><td>${esc(x.due_date || '—')}</td><th scope="row">${esc(x.lead_company || x.lead_name || x.lead_id)}</th><td>${esc(x.type)}</td><td>${esc(names.get(Number(x.owner_id || x.lead_owner_id)) || '—')}</td></tr>`).join('')}
      </tbody></table></div>${list.length > 100 ? '<p class="tt-note">Showing the first 100.</p>' : ''}` : '<div class="tt-empty">Nothing here.</div>';
    if (typeof tpFormDialog === 'function') tpFormDialog({ title, introHtml: table, fields: [], confirmLabel: 'Close', onSubmit: () => true });
  }

  async function openTargets() {
    if (!last) return;
    const reps = last.rep_summary || []; const month = last.filters.month;
    const fields = [];
    for (const r of reps) {
      const tv = r.target_vs_achievement || {};
      fields.push({ name: `rev_${r.user_id}`, label: `${r.user_name}: revenue target (₹)`, type: 'number', min: 0, value: tv.target_revenue > 0 ? String(tv.target_revenue) : '' });
      fields.push({ name: `won_${r.user_id}`, label: `${r.user_name}: orders to win`, type: 'number', min: 0, value: tv.target_won_deals > 0 ? String(tv.target_won_deals) : '' });
    }
    const monthLabel = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const saved = await tpFormDialog({
      title: `Monthly targets · ${monthLabel}`,
      intro: 'Enter the targets your management has agreed. Leave a field empty to keep it as it is. Every change is recorded in the audit trail.',
      confirmLabel: 'Save targets', fields,
      onSubmit: async (v) => {
        let changed = 0;
        for (const r of reps) {
          const rev = v[`rev_${r.user_id}`]; const won = v[`won_${r.user_id}`];
          if (rev === '' && won === '') continue;
          const tv = r.target_vs_achievement || {};
          await api('/rewards/targets', { method: 'POST', body: {
            user_id: r.user_id, month,
            target_revenue: rev === '' ? null : Number(rev),
            target_won_deals: won === '' ? (tv.target_won_deals || 0) : Number(won),
            target_calls: tv.target_calls || 0,
          } });
          changed += 1;
        }
        return { changed };
      },
    });
    if (saved) { if (typeof toast === 'function') toast(`Targets saved for ${saved.changed} ${saved.changed === 1 ? 'person' : 'people'}`, 'ok'); load(); }
  }

  /* ---------------------------------------------------------------- hook into the Tracker view */
  const original = window.loadDailySalesTracker;
  window.loadDailySalesTracker = function () {
    if (!isTeamViewer()) {
      restoreLegacy();
      return typeof original === 'function' ? original.apply(this, arguments) : undefined;
    }
    // Build the shell first (it sets innerHTML), then move the detail cards in, so nothing moved is overwritten.
    const view = document.getElementById('view-dailytracker'); if (!view) return undefined;
    let root = document.getElementById('teamTrackerRoot');
    if (!root) { root = document.createElement('div'); root.id = 'teamTrackerRoot'; root.className = 'tt-root'; view.insertBefore(root, view.firstChild); }
    shell(root); ensureRoot(); return load();
  };
})();
