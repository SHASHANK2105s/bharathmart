/* Super Admin command centre (redesign 14 Nov 2026, replaces the 10 Nov single-scroll dashboard).
 * The Control Tower used to be one ~5,600px page: a welcome card, nine KPI cards, the full decision table, the
 * command-centre figures, graphs, the team table and the legacy fold, with several figures shown two or three times.
 * It is now one header and six tabs, each answering one question:
 *   Overview   - "What needs me, and how is the business doing?" (attention strip, 6 KPIs, 2 charts, decision preview,
 *                activity, branches, targets). Data: GET /api/admin/dashboard + GET /api/admin/today (this month).
 *   Approvals  - the full decision queue + commercial exceptions (sa-today-ui.js / ceTowerCard, unchanged logic).
 *   Team       - the Sales Engineer table for the chosen period (sa-today-ui.js).
 *   Trends     - period figures and business graphs (sa-today-ui.js).
 *   Activity   - important updates of the last 3 days (sa-today-ui.js).
 *   System     - the older Control Tower sections (branch matrix, SLA, system health) and maintenance jobs.
 * Nothing is deleted: the other scripts still render their sections; this file only arranges them (CSS by tab).
 * Read-only; every figure opens its list. Chart colours: the CRM's validated pair (#2a78d6 / #eb6834). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const inr = (n) => { const v = Number(n) || 0; const a = Math.abs(v); if (a >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`; if (a >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`; return `₹${Math.round(v).toLocaleString('en-IN')}`; };
  const C1 = '#2a78d6'; const C2 = '#eb6834'; const GRID = '#eef2f6'; const TICK = '#64748b';
  const STATUS = [['new', 'New', '#2a78d6'], ['assigned', 'Assigned', '#7b61c4'], ['contacted', 'Contacted', '#d4a017'], ['quoted', 'Quotation sent', '#1b9e77'], ['won', 'Order won', '#2f855a'], ['lost', 'Lost', '#9aa5b1']];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const charts = {};
  const ICON = {
    approvals: '<path d="M9 12l2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="3"/>',
    overdue: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
    unassigned: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    service: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    orders: '<path d="M6 7h12l-1 12H7L6 7z"/><path d="M9 7a3 3 0 016 0"/>', collected: '<path d="M4 7h16v10H4z"/><circle cx="12" cy="12" r="2.5"/>',
    outstanding: '<path d="M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6"/>', pipeline: '<path d="M3 4h18l-7 8v6l-4 2v-8L3 4z"/>',
    enquiries: '<path d="M4 4h16v12H5.2L4 17.2V4z"/>', people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c1-3.5 3.5-5 6-5s5 1.5 6 5M15 15c2.5 0 4.5 1.5 5.5 4.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const svg = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ''}</svg>`;
  function go(view, then) { const b = document.querySelector(`#shdNav [data-shd-view="${view}"]`) || document.querySelector(`#navList .nav-item[data-view="${view}"]`); if (b) b.click(); if (then) setTimeout(then, 450); }
  const isSa = () => { const u = typeof currentUser !== 'undefined' ? currentUser : null; return !!u && (u.tier === 'super_admin' || u.role === 'admin'); };

  /* ---------------------------------------------------------------- tabs */
  const TABS = [
    ['overview', 'Overview'], ['approvals', 'Approvals'], ['team', 'Team'], ['trends', 'Trends'], ['activity', 'Activity'], ['system', 'System'],
  ];
  let tab = 'overview';
  try { const s = sessionStorage.getItem('tp.saTab'); if (TABS.some(([k]) => k === s)) tab = s; } catch (_) { /* per tab only */ }
  function setTab(k, focus) {
    if (!TABS.some(([t]) => t === k)) k = 'overview';
    tab = k; try { sessionStorage.setItem('tp.saTab', k); } catch (_) { /* ignore */ }
    const view = $('view-admintower'); if (view) view.dataset.satab = k;
    document.querySelectorAll('#saTabs [data-tab]').forEach((b) => { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    if (k === 'system') { const m = $('satMore'); if (m) m.open = true; }
    if (k === 'overview') Object.values(charts).forEach((c) => { try { c.resize(); } catch (_) { /* gone */ } });
    window.scrollTo({ top: 0 });
    // The sidebar has its own "Approvals" entry: highlight it (not Dashboard) while the Approvals tab is open.
    setTimeout(() => {
      const dash = document.querySelector('#shdNav [data-shd-view="admintower"]'); const appr = document.querySelector('#shdNav [data-shd-view="admintower>queue"]');
      if (!dash || !appr || !view || !view.classList.contains('active')) return;
      const a = k === 'approvals';
      appr.classList.toggle('active', a); dash.classList.toggle('active', !a);
      if (a) { appr.setAttribute('aria-current', 'page'); dash.removeAttribute('aria-current'); } else { dash.setAttribute('aria-current', 'page'); appr.removeAttribute('aria-current'); }
    }, 0);
  }
  window.saTab = (k) => setTab(k);
  function tabCount(k, n) { const b = document.querySelector(`#saTabs [data-tab="${k}"] .sad-tab-n`); if (b) { b.textContent = n ? num(n) : ''; b.hidden = !n; } }

  // Header: date + greeting under the title, owner actions (from the old "Quick actions" card) at the right, tabs below.
  function arrangeHeader(view) {
    const top = view.querySelector('.topbar'); if (!top) return;
    if (!$('sadGreet')) {
      const left = top.firstElementChild;
      const eb = left && left.querySelector('.eyebrow');
      const ist = new Date(Date.now() + 5.5 * 3600e3);
      if (eb) eb.textContent = `${DAYS[ist.getUTCDay()]}, ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
      const p = document.createElement('p'); p.id = 'sadGreet'; p.className = 'sad-greet'; left && left.appendChild(p);
    }
    const qa = $('towerAddUserBtn') && $('towerAddUserBtn').closest('.card');
    const right = top.lastElementChild;
    if (qa && right && !qa.dataset.sadMoved) {
      qa.dataset.sadMoved = '1';
      const btns = qa.querySelector('div'); if (btns) { btns.classList.add('sad-actions'); right.appendChild(btns); }
      qa.classList.add('sad-qa-empty');
    }
    if (!$('saTabs')) {
      const nav = document.createElement('div'); nav.id = 'saTabs'; nav.className = 'sad-tabs'; nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', 'Dashboard sections');
      nav.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="false" tabindex="-1">${esc(l)}<span class="sad-tab-n" hidden></span></button>`).join('');
      top.insertAdjacentElement('afterend', nav);
      nav.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
      nav.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        const i = TABS.findIndex(([k]) => k === tab); const n = TABS.length;
        const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
        e.preventDefault(); setTab(TABS[j][0], true);
      });
    }
    setTab(tab);
  }

  // sa-today-ui.js folds every older Control Tower section into "More detail" when it mounts. The tabs and the overview
  // always sit directly under the header, whichever script ran first (re-checked whenever the view's children change).
  function place(view, el) {
    const top = view.querySelector(':scope > .topbar'); const tabs = $('saTabs'); const box = el || $('saDash');
    if (!top || !tabs) return;
    if (tabs.previousElementSibling !== top) top.insertAdjacentElement('afterend', tabs);
    if (box && box.previousElementSibling !== tabs) tabs.insertAdjacentElement('afterend', box);
  }
  function watch(view) {
    if (view.dataset.sadWatch) return; view.dataset.sadWatch = '1';
    new MutationObserver(() => place(view)).observe(view, { childList: true });
  }

  /* ---------------------------------------------------------------- overview */
  const attn = (key, n, label, hint, tone, target) => `<button type="button" class="sad-attn-tile ${n ? `t-${tone}` : 't-ok'}" data-sad-go="${esc(target)}">
      <span class="sad-attn-ico">${svg(key, 18)}</span>
      <span class="sad-attn-body"><span class="sad-attn-n">${num(n)}</span><span class="sad-attn-l">${esc(label)}</span><span class="sad-attn-h">${esc(n ? hint : 'All clear')}</span></span>
      <span class="sad-attn-go">${svg('arrow', 16)}</span></button>`;
  const kpi = (key, label, value, sub, target, def) => `<button type="button" class="sad-kpi" data-sad-go="${esc(target)}" title="${esc(def || '')}">
      <span class="sad-kpi-top"><span class="sad-kpi-l">${esc(label)}</span><span class="sad-kpi-ico">${svg(key, 16)}</span></span>
      <span class="sad-kpi-v">${value}</span><span class="sad-kpi-s">${sub}</span></button>`;
  function ago(t) { const m = Math.round((Date.now() - t) / 60000); if (m < 60) return `${Math.max(m, 1)} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`; }
  const card = (title, sub, body, extra = '', action = '') => `<section class="sad-card ${extra}"><header class="sad-card-h"><div><h3>${esc(title)}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${action}</header>${body}</section>`;
  const linkBtn = (label, target) => `<button type="button" class="sad-link" data-sad-go="${esc(target)}">${esc(label)} ${svg('arrow', 14)}</button>`;

  async function render() {
    const view = $('view-admintower'); if (!view || typeof api !== 'function' || !isSa()) return;
    document.body.classList.add('sad-on');
    let box = $('saDash');
    if (!box) { box = document.createElement('div'); box.id = 'saDash'; }
    arrangeHeader(view);
    place(view, box); watch(view);
    if (!box.dataset.ready) box.innerHTML = '<div class="sad-skel" aria-busy="true"><span></span><span></span><span></span><span></span></div>';
    const t = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    let d; let today;
    try { [d, today] = await Promise.all([api('/admin/dashboard'), api(`/admin/today?from=${t.slice(0, 7)}-01&to=${t}`).catch(() => null)]); }
    catch (e) { box.innerHTML = `<div class="sad-card sad-empty" role="alert">Could not load the dashboard: ${esc(e.message || '')} <button type="button" class="btn btn-ghost btn-sm" id="sadRetry">Try again</button></div>`; const r = $('sadRetry'); if (r) r.onclick = () => render(); return; }
    const c = d.counts; const o = (today && today.orders) || {}; const q = (today && today.quotations) || {}; const as = (today && today.after_sales) || {};
    const ap = (today && today.approvals) || { total: c.quotations_pending_approval || 0, items: [] };
    const pending = ap.total || 0;
    const name = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? String(currentUser.name).split(' ')[0] : '';
    const hour = new Date(Date.now() + 5.5 * 3600e3).getUTCHours();
    const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const needs = [pending && `${num(pending)} decision${pending === 1 ? '' : 's'}`, c.overdue_followups && `${num(c.overdue_followups)} overdue call-back${c.overdue_followups === 1 ? '' : 's'}`].filter(Boolean);
    const g = $('sadGreet'); if (g) g.textContent = `${greet}${name ? `, ${name}` : ''}. ${needs.length ? `${needs.join(' and ')} need${needs.length === 1 && !/s$/.test(needs[0]) ? 's' : ''} your attention.` : 'Nothing needs your attention right now.'}`;
    tabCount('approvals', pending); tabCount('activity', (today && today.updates || []).length);
    const statusRows = STATUS.map(([k, l, col]) => ({ k, l, col, n: (d.status.find((s) => s.status === k) || {}).n || 0 })).filter((s) => s.n);
    const statusTotal = statusRows.reduce((s, r) => s + r.n, 0);
    const monthName = MONTHS[Number(d.month.slice(5, 7)) - 1];
    const top5 = (ap.items || []).slice(0, 5);

    box.innerHTML = `
      <div class="sad-attn" role="group" aria-label="Needs your attention">
        ${attn('approvals', pending, 'Decisions waiting', 'Approvals, payments, claims', 'amber', 'tab:approvals')}
        ${attn('overdue', c.overdue_followups, 'Overdue call-backs', 'Customers waiting for a call', 'red', 'alerts')}
        ${attn('unassigned', c.unassigned_open, 'Unassigned enquiries', 'No salesperson yet', 'amber', 'enquiries')}
        ${attn('service', as.complaints_open, 'Open service tickets', 'Not yet resolved', 'blue', 'servicecomplaints')}
      </div>

      <div class="sad-sec-h"><h2>Business this month</h2><span>${esc(monthName)} ${esc(d.month.slice(0, 4))} · click a figure to open its list</span></div>
      <div class="sad-kpis">
        ${kpi('orders', 'Orders confirmed', inr(o.confirmed_value), `${num(o.confirmed_in_period)} order${o.confirmed_in_period === 1 ? '' : 's'} incl. GST`, 'orders', 'Value of orders confirmed this month, including GST')}
        ${kpi('collected', 'Money collected', inr(o.collected_in_period), 'payments recorded in Accounts', 'accounts', 'Only payments recorded in Accounts; never quotation amounts')}
        ${kpi('outstanding', 'Outstanding', inr(o.outstanding), 'customers still to pay', 'accounts', 'Same calculation as the Accounts screen')}
        ${kpi('pipeline', 'Active pipeline', inr(q.active_value), `${num(q.active)} live quotation${q.active === 1 ? '' : 's'}`, 'quotations', 'Value of quotations sent and not yet won, lost or expired')}
        ${kpi('enquiries', 'New enquiries', num(c.new_this_month), `${num(c.total_enquiries)} in all · ${num(c.assigned_open)} open`, 'enquiries', 'Enquiries created since the 1st of this month')}
        ${kpi('people', 'Team today', `${num(c.signed_in_today)}<small> / ${num(c.active_users)}</small>`, 'signed in · active users', 'attendance', 'Active users who signed in today')}
      </div>

      <div class="sad-grid g-21">
        ${card('Sales and collections', 'Order value and money collected, last 12 months', '<div class="sad-chart"><canvas id="sadMonthly" role="img" aria-label="Order value and money collected by month"></canvas></div>')}
        ${card('Enquiries by stage', `${num(statusTotal)} enquiries in all`, statusTotal ? `<div class="sad-donut"><div class="sad-chart sm"><canvas id="sadStatus" role="img" aria-label="Enquiries by stage"></canvas><div class="sad-donut-c"><b>${num(statusTotal)}</b><span>total</span></div></div>
          <ul class="sad-legend">${statusRows.map((s) => `<li><i style="background:${s.col}"></i><span>${esc(s.l)}</span><b>${num(s.n)}</b><em>${Math.round((s.n / statusTotal) * 100)}%</em></li>`).join('')}</ul></div>` : '<div class="sad-empty">No enquiries yet.</div>')}
      </div>

      <div class="sad-grid g-11">
        ${card('Waiting for your decision', pending ? `${num(pending)} in all · oldest first` : 'Nothing waiting', top5.length ? `<ul class="sad-dec">${top5.map((i) => `<li><button type="button" data-sad-go="tab:approvals">
            <span class="sad-dec-k">${esc(i.label)}</span>
            <span class="sad-dec-m"><b>${esc(i.ref)}</b>${i.customer ? ` · ${esc(i.customer)}` : ''}<small>${esc(i.detail || '')}${i.requester ? ` · ${esc(i.requester)}` : ''}</small></span>
            <span class="sad-dec-a">${i.amount ? inr(i.amount) : ''}</span>
            <span class="sad-age ${i.waiting_days >= 7 ? 'late' : i.waiting_days >= 3 ? 'warn' : ''}">${i.waiting_days ? `${i.waiting_days}d` : 'today'}</span></button></li>`).join('')}</ul>` : '<div class="sad-empty">You are all caught up.</div>', '', pending ? linkBtn(`Review all ${num(pending)}`, 'tab:approvals') : '')}
        ${card('Recent activity', 'The latest important actions', d.activity.length ? `<ul class="sad-act">${d.activity.slice(0, 7).map((a) => `<li><span class="sad-av">${esc(String(a.who || '?').trim().charAt(0).toUpperCase())}</span><span class="sad-act-m"><b>${esc(a.who)}</b> ${esc(a.what)} ${a.ref ? `<b>${esc(a.ref)}</b>` : ''}</span><span class="sad-act-t">${esc(ago(a.at))}</span></li>`).join('')}</ul>` : '<div class="sad-empty">No activity yet.</div>', '', linkBtn('Audit log', 'users>audit'))}
      </div>

      <div class="sad-grid g-11">
        ${card('Branch performance', 'Order value by branch or state, all time · enquiries and orders on hover', d.branches.length ? '<div class="sad-chart"><canvas id="sadBranches" role="img" aria-label="Order value by branch"></canvas></div>' : '<div class="sad-empty">No branch data yet.</div>')}
        ${card(`Target vs achievement`, `${esc(monthName)} · sales target against orders confirmed`, d.targets.length ? '<div class="sad-chart"><canvas id="sadTargets" role="img" aria-label="Sales target against achievement by person"></canvas></div>' : `<div class="sad-empty"><b>No targets set for ${esc(monthName)}.</b><br>Set monthly targets so progress shows here. <button type="button" class="sad-link" data-sad-go="rewards">Set targets ${svg('arrow', 14)}</button></div>`)}
      </div>`;
    box.dataset.ready = '1';
    box.querySelectorAll('[data-sad-go]').forEach((b) => { b.onclick = () => {
      const target = b.dataset.sadGo; if (!target) return;
      if (target.startsWith('tab:')) return setTab(target.slice(4));
      if (target.includes('>')) { const n = document.querySelector(`#shdNav [data-shd-view="${target}"]`); if (n) return n.click(); return go(target.split('>')[0]); }
      go(target);
    }; });
    draw(d, statusRows);
  }

  function draw(d, statusRows) {
    if (typeof Chart === 'undefined') return;
    Object.values(charts).forEach((ch) => { try { ch.destroy(); } catch (_) { /* gone */ } });
    const font = { family: "'Inter', system-ui, sans-serif", size: 12 };
    const base = { responsive: true, maintainAspectRatio: false, animation: { duration: 300 }, plugins: { legend: { align: 'end', labels: { color: '#334155', boxWidth: 8, boxHeight: 8, usePointStyle: true, font } }, tooltip: { backgroundColor: '#0f172a', padding: 10, cornerRadius: 8, titleFont: { ...font, weight: '600' }, bodyFont: font } } };
    const money = (v) => inr(v);
    const st = $('sadStatus');
    if (st) charts.status = new Chart(st, { type: 'doughnut', data: { labels: statusRows.map((s) => s.l), datasets: [{ data: statusRows.map((s) => s.n), backgroundColor: statusRows.map((s) => s.col), borderColor: '#fff', borderWidth: 2, hoverOffset: 4 }] },
      options: { ...base, cutout: '72%', plugins: { ...base.plugins, legend: { display: false } } } });
    const mo = $('sadMonthly');
    if (mo) charts.monthly = new Chart(mo, { type: 'bar', data: { labels: d.monthly.map((m) => `${MON[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(2, 4)}`),
      datasets: [
        { label: 'Order value', data: d.monthly.map((m) => m.order_value), backgroundColor: C1, borderRadius: 4, maxBarThickness: 18 },
        { label: 'Collected', data: d.monthly.map((m) => m.collected), backgroundColor: C2, borderRadius: 4, maxBarThickness: 18 },
      ] },
      options: { ...base, interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: { color: TICK, font } }, y: { grid: { color: GRID }, border: { display: false }, ticks: { color: TICK, font, callback: money, maxTicksLimit: 6 }, beginAtZero: true } },
        plugins: { ...base.plugins, tooltip: { ...base.plugins.tooltip, callbacks: { label: (ctx) => `${ctx.dataset.label}: ${money(ctx.parsed.y)}` } } } } });
    const bb = $('sadBranches');
    if (bb) charts.branches = new Chart(bb, { type: 'bar', data: { labels: d.branches.map((b) => b.branch), datasets: [{ label: 'Order value', data: d.branches.map((b) => b.order_value), backgroundColor: C1, borderRadius: 4, maxBarThickness: 16 }] },
      options: { ...base, indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { ...base.plugins.tooltip, callbacks: { label: (ctx) => { const b = d.branches[ctx.dataIndex]; return [`Order value: ${money(b.order_value)}`, `Orders: ${num(b.orders)}`, `Enquiries: ${num(b.enquiries)}`]; } } } },
        scales: { x: { grid: { color: GRID }, border: { display: false }, ticks: { color: TICK, font, callback: money, maxTicksLimit: 6 }, beginAtZero: true }, y: { grid: { display: false }, ticks: { color: '#334155', font } } } } });
    const tg = $('sadTargets');
    if (tg) charts.targets = new Chart(tg, { type: 'bar', data: { labels: d.targets.map((t) => t.name), datasets: [
      { label: 'Target', data: d.targets.map((t) => t.target_revenue), backgroundColor: '#c9d8ee', borderRadius: 4, maxBarThickness: 14 },
      { label: 'Achieved', data: d.targets.map((t) => t.achieved_revenue), backgroundColor: C1, borderRadius: 4, maxBarThickness: 14 }] },
      options: { ...base, indexAxis: 'y', plugins: { ...base.plugins, tooltip: { ...base.plugins.tooltip, callbacks: { label: (ctx) => `${ctx.dataset.label}: ${money(ctx.parsed.x)}`, afterBody: (items) => { const t = d.targets[items[0].dataIndex]; return t.target_revenue ? `${Math.round((t.achieved_revenue / t.target_revenue) * 100)}% of target · ${t.achieved_deals} order${t.achieved_deals === 1 ? '' : 's'}` : ''; } } } },
        scales: { x: { grid: { color: GRID }, border: { display: false }, ticks: { color: TICK, font, callback: money, maxTicksLimit: 6 }, beginAtZero: true }, y: { grid: { display: false }, ticks: { color: '#334155', font } } } } });
  }

  // Shown whenever the Control Tower is drawn.
  function hook() {
    if (typeof window.renderAdminTower !== 'function' || window.renderAdminTower.__sad) return false;
    const original = window.renderAdminTower;
    window.renderAdminTower = async function () { const r = await original.apply(this, arguments); render().catch(() => {}); return r; };
    window.renderAdminTower.__sad = true;
    return true;
  }
  if (!hook()) { let n = 0; const t = setInterval(() => { if (hook() || ++n > 40) clearInterval(t); }, 250); }
  window.renderSaDashboard = render;
})();
