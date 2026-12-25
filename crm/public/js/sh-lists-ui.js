/* State Head screen set, part 2 (24 Oct 2026, owner's 12-screen mockup; spec 2.3): Customers, Assign / Reassign,
 * Orders, Dealers, Follow-ups & Reminders, Customer Visits, Workforce (Sales Targets & Achievement, Expenses) and
 * Reports. One extra view (#view-shx) hosts them; window.shxOpen(key) switches to it. Same look as the Enquiries
 * screen (sh-enquiries.css classes). Data: /api/state-head/lists/:key (scoped on the server), /api/dealers,
 * /api/expenses, /api/state-head/enquiries. Actions reuse existing endpoints: POST /leads/:id/assign, PATCH
 * /expenses/:id/status, openLeadActions, openDealer360, openDealerModal, openOrderPayments. For State Heads, Branch
 * Heads and Sales Managers; other roles never see these screens. Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const PANEL_TIERS = ['state_head', 'branch_head', 'sales_manager'];
  const allowed = () => { const u = me(); return !!u && PANEL_TIERS.includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const lakh = (v) => { const n = Number(v) || 0; return n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : inr(n); };
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtIso = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const pill = (txt, tone) => `<span class="she-pill shx-p-${tone}">${esc(txt)}</span>`;
  const tone = (s) => ({ Completed: 'green', Dispatched: 'purple', 'Ready to Dispatch': 'amber', 'In Production': 'blue', Confirmed: 'green', Received: 'slate', Pending: 'amber', Overdue: 'red', 'Due Today': 'amber', Upcoming: 'blue', active: 'green', inactive: 'red', suspended: 'red', pending_approval: 'amber', approved: 'green', rejected: 'red', pending: 'amber', Direct: 'blue', Dealer: 'purple' }[s] || 'slate');
  const PRIO = { high: 'High', medium: 'Medium', low: 'Low' };
  const ICON = { blue: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>', green: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', amber: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>', red: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>', purple: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>', teal: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>' };
  const svg = (n, sz = 24) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[n] || ICON.blue}</svg>`;

  let key = null; let st = {}; let data = null; let loadSeq = 0;
  const TITLES = {
    customers: ['Customers', 'View all customers'], assign: ['Assign / Reassign Enquiries', 'Assign enquiries to Sales Engineers'],
    orders: ['Orders', 'Track confirmed orders and fulfilment status'], dealers: ['Dealers', 'View and manage dealers'],
    followups: ['Follow-ups & Reminders', 'Monitor upcoming and overdue follow-ups'], visits: ['Customer Visits', 'Track customer visits and meeting outcomes'],
    workforce: ['Workforce', 'Team targets, achievement and expenses'], reports: ['Reports', 'Sales, performance and operational reports'],
    // 3 Dec 2026 (State Head panel spec 3-4): every important action in scope, and the documents of the customers in scope.
    history: ['Activity history', 'Every important action recorded in the CRM'], documents: ['Documents', 'Customer documents, purchase orders and quotations'],
    escalations: ['Escalations', 'Unresolved matters raised to the higher authority'],
    profile: ['My profile', 'Your account details and password'],
    supervision: ['Supervision', 'Remarks, delayed-enquiry flags, requests and problem reports, and their resolution'],
    service: ['Service & AMC', 'Service complaints, AMC contracts, service visits and spare requests in your area (view only)'],
  };

  /* ---------------------------------------------------------------- view */
  function view() {
    let v = document.getElementById('view-shx');
    if (!v) {
      const host = document.getElementById('view-statepanel')?.parentNode || document.querySelector('main');
      if (!host) return null;
      v = document.createElement('section'); v.className = 'view'; v.id = 'view-shx';
      v.innerHTML = '<div class="she-root shx-root" id="shxRoot"></div>'; host.appendChild(v);
    }
    return v;
  }
  window.shxCurrent = () => key;
  // 3 Dec 2026 (owner): the profile popover offers "My profile & password" to the State Head.
  function addProfileLink() {
    const pop = document.getElementById('modalUserProfile');
    if (!pop || document.getElementById('shxProfileLink') || typeof currentUser === 'undefined' || !currentUser || currentUser.tier !== 'state_head') return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'shxProfileLink'; btn.className = 'btn btn-ghost btn-sm shx-prof-link'; btn.textContent = 'My profile & password';
    btn.onclick = () => { pop.style.display = 'none'; window.shxOpen('profile'); };
    pop.appendChild(btn);
  }
  setInterval(addProfileLink, 1500);
  window.shxOpen = (k, opts = {}) => {
    if (!allowed() || !TITLES[k]) return;
    const v = view(); if (!v) return;
    if (key !== k) st = { page: 1, ...opts }; else Object.assign(st, opts);
    key = k; data = null;
    document.querySelectorAll('.view').forEach((x) => x.classList.remove('active'));
    v.classList.add('active'); window.scrollTo(0, 0);
    shell(); load();
    if (typeof window.shdNavSync === 'function') window.shdNavSync();
  };
  const range = () => { const t = istToday(); if (st.preset === '30d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), to: t }; if (st.preset === 'qtr') { const m = Number(t.slice(5, 7)); return { from: `${t.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`, to: t }; } return { from: `${t.slice(0, 7)}-01`, to: t }; };
  const periodSelect = () => `<label class="she-ctl"><span class="sr-only">Period</span><select id="shxPeriod"><option value="mtd" ${!st.preset || st.preset === 'mtd' ? 'selected' : ''}>This month</option><option value="30d" ${st.preset === '30d' ? 'selected' : ''}>Last 30 days</option><option value="qtr" ${st.preset === 'qtr' ? 'selected' : ''}>This quarter</option></select></label>`;
  const opt = (list, cur, all, map = (x) => [x, x]) => `<option value="">${all}</option>` + (list || []).map((x) => { const [v, l] = map(x); return `<option value="${esc(v)}" ${String(cur || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

  function shell() {
    const r = document.getElementById('shxRoot'); const [title, sub] = TITLES[key];
    const sub2 = key === 'followups' || key === 'visits'
      ? `<div class="shx-seg" role="tablist" aria-label="Tracker"><button type="button" role="tab" data-go="tracker">Activity</button><button type="button" role="tab" class="${key === 'followups' ? 'on' : ''}" data-go="followups">Follow-ups &amp; Reminders</button><button type="button" role="tab" class="${key === 'visits' ? 'on' : ''}" data-go="visits">Customer Visits</button></div>` : '';
    r.innerHTML = `${sub2}<header class="she-head"><div><h1>${esc(title)}</h1><p class="she-sub" id="shxSub">${esc(sub)}.</p></div><div class="she-head-ctl" id="shxHeadCtl"></div></header>
      <div id="shxStatus" role="status" aria-live="polite"></div><div id="shxBody"><div class="she-kpis">${'<div class="she-kpi she-skel"></div>'.repeat(4)}</div></div>`;
    r.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.go === 'tracker') goView('dailytracker'); else window.shxOpen(b.dataset.go); }));
  }
  function goView(v) { const b = document.querySelector(`#shdNav [data-shd-view="${v}"]`); if (b) b.click(); else if (typeof launchAppView === 'function') launchAppView(v); }
  function msg(t, tn) { const el = document.getElementById('shxStatus'); if (!el) return; el.className = t ? `she-status she-status-${tn || 'info'}` : ''; el.textContent = t || ''; }
  const sub = (scope) => { const s = document.getElementById('shxSub'); if (s && scope) s.textContent = `${TITLES[key][1]} within ${scope}.`; };

  async function load() {
    const seq = ++loadSeq;
    const k = key;
    try {
      if (k === 'dealers') { const rows = await api('/dealers'); data = { rows }; }
      else if (k === 'escalations') data = await api(`/escalation-requests?${new URLSearchParams({ box: st.box || 'all', status: st.status || 'open' })}`);
      else if (k === 'profile') data = await api('/auth/my-profile');
      else if (k === 'supervision') {
        const raiser = me() && ['state_head', 'branch_head'].includes(me().tier);
        const tab = st.tab || (raiser ? 'track' : 'incoming');
        const [list, opts, delayed, detail] = await Promise.all([
          tab === 'delayed' ? Promise.resolve(null) : api(`/supervision?${new URLSearchParams({ box: tab === 'incoming' ? 'incoming' : 'all', status: st.status || 'open', ...(st.kind ? { kind: st.kind } : {}) })}`),
          raiser ? api('/supervision/options') : Promise.resolve(null),
          tab === 'delayed' ? api('/supervision/delayed') : Promise.resolve(null),
          st.detail ? api(`/supervision/${encodeURIComponent(st.detail)}`).catch(() => null) : Promise.resolve(null)]);
        data = { tab, raiser, list, opts, delayed, detail };
      }
      else if (k === 'assign') { data = await api(`/state-head/enquiries?${new URLSearchParams({ per_page: '50', page: String(st.page || 1), tab: 'all', ...(st.search ? { search: st.search } : {}), ...(st.assigned ? { assigned: st.assigned } : {}), ...(st.unavailable ? { owner_unavailable: '1' } : {}), scope: 'open' })}`); }
      else if (k === 'workforce') {
        if ((st.tab || 'team') === 'team') data = { tab: 'team', t: await api('/state-head/lists/team') };
        else if (st.tab === 'targets') data = { tab: 'targets', t: await api(`/state-head/lists/targets?${new URLSearchParams(st.month ? { month: st.month } : {})}`) };
        else if (st.tab === 'engineers') data = { tab: 'engineers' }; // se-control-ui.js reads its own data
        else if (st.tab === 'people') data = { tab: 'people', p: await api(`/team-admin?${new URLSearchParams(st.incMonth ? { month: st.incMonth } : {})}`) };
        else { const r = range(); data = { tab: 'expenses', rows: await api(`/expenses?${new URLSearchParams({ from_date: r.from, to_date: r.to, ...(st.status ? { status: st.status } : {}) })}`), team: (await api('/state-head/lists/followups?per_page=10')).options.sales_engineers, policy: await api('/approvals/policy').catch(() => null) }; }
      } else {
        const r = range(); const qs = new URLSearchParams({ page: String(st.page || 1), from: r.from, to: r.to });
        for (const f of ['search', 'branch', 'status', 'type', 'tab', 'assigned', 'key', 'kind', 'actor']) if (st[f]) qs.set(f, st[f]);
        data = await api(`/state-head/lists/${k}?${qs}`);
      }
      if (k !== key || seq !== loadSeq) return; msg(''); render();
    } catch (e) {
      if (k !== key || seq !== loadSeq) return;
      msg(e.status === 403 ? 'You do not have access to this screen.' : `Could not load: ${e.message || 'error'}.`, 'error');
      document.getElementById('shxBody').innerHTML = '';
    }
  }

  /* ---------------------------------------------------------------- shared pieces */
  // 4 Dec 2026 (owner's testing sheet: "make all the cards clickable"): a 5th tile value makes the card a button (data-kgo).
  const kpis = (tiles) => `<div class="she-kpis shx-kpis">${tiles.map(([tn, label, value, foot, go]) => `<div class="she-kpi she-k-${tn}${go ? ` tp-card-go${st.kgo === go ? ' tp-card-on' : ''}" role="button" tabindex="0" data-kgo="${esc(go)}` : '" role="group'}" aria-label="${esc(label)}"><div class="she-kpi-ic">${svg(tn)}</div><div class="she-kpi-body"><div class="she-kpi-label">${esc(label)}</div><div class="she-kpi-value">${value}</div><div class="she-kpi-foot"><span class="she-muted">${foot || ''}</span></div></div></div>`).join('')}</div>`;
  const filters = (inner, withApply = true) => `<form class="card she-filters" id="shxFilters" role="search"><label class="she-search">${svg('search', 18)}<span class="sr-only">Search</span><input type="search" id="shxSearch" placeholder="Search..." value="${esc(st.search || '')}"></label>${inner}${withApply ? '<button type="submit" class="btn btn-primary she-btn-primary she-apply">Apply Filters</button><button type="button" class="btn btn-ghost she-clear" id="shxClear">Clear</button>' : ''}</form>`;
  function bindFilters(fields) {
    const f = document.getElementById('shxFilters'); if (!f) return;
    f.onsubmit = (e) => { e.preventDefault(); st.search = document.getElementById('shxSearch').value.trim(); for (const id of fields) st[id] = document.getElementById(`shx_${id}`)?.value || ''; st.page = 1; load(); };
    document.getElementById('shxClear')?.addEventListener('click', () => { st.search = ''; for (const id of fields) st[id] = ''; st.page = 1; load(); });
  }
  const sel = (id, label, list, all, map) => `<label>${esc(label)}<select id="shx_${id}">${opt(list, st[id], all, map)}</select></label>`;
  const table = (cols, rows) => `<div class="she-table-wrap"><table class="she-table shx-table"><thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  function pager(d) {
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    let b = `<button type="button" class="she-pg" ${d.page <= 1 ? 'disabled' : `data-pg="${d.page - 1}"`} aria-label="Previous page">‹</button>`;
    for (let p = Math.max(1, d.page - 2); p <= Math.min(d.pages, d.page + 2); p++) b += `<button type="button" class="she-pg ${p === d.page ? 'active' : ''}" data-pg="${p}" aria-label="Page ${p}" ${p === d.page ? 'aria-current="page"' : ''}>${p}</button>`;
    b += `<button type="button" class="she-pg" ${d.page >= d.pages ? 'disabled' : `data-pg="${d.page + 1}"`} aria-label="Next page">›</button>`;
    return `<div class="she-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)}</span><span class="she-pages">${b}</span></div>`;
  }
  function bindCommon(body) {
    body.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(); }));
    body.querySelectorAll('[data-lead]').forEach((b) => b.addEventListener('click', () => openLead(b.dataset.lead)));
    document.getElementById('shxPeriod')?.addEventListener('change', (e) => { st.preset = e.target.value; st.page = 1; load(); });
  }
  const empty = (t) => `<div class="she-empty">${esc(t)}</div>`;
  const leadLink = (id, label) => `<button type="button" class="she-link" data-lead="${esc(id)}">${esc(label)}</button>`;

  /* ---------------------------------------------------------------- screens */
  function render() {
    const body = document.getElementById('shxBody'); const ctl = document.getElementById('shxHeadCtl'); const d = data; ctl.innerHTML = '';
    if (key === 'customers') {
      sub(d.scope_label);
      body.innerHTML = kpis([['blue', 'Customers', num(d.kpis.customers), 'with at least one enquiry'], ['green', 'With orders', num(d.kpis.with_orders), 'have placed an order'], ['purple', 'Through dealers', num(d.kpis.dealer_customers), 'enquiry came via a dealer']])
        + filters(sel('branch', 'Branch', d.options.branches, 'All Branches') + sel('type', 'Customer Type', d.options.types, 'All Customer Types'))
        + `<section class="card she-list">${d.items.length ? table(['Customer', 'Contact Person', 'Phone', 'City', 'Customer Type', 'Enquiries', 'Orders', 'Last Activity', 'Action'], d.items.map((x) => `<tr><th scope="row">${leadLink(x.latest_lead_id, x.customer)}</th><td>${esc(x.contact || '—')}</td><td class="she-mono">${esc(x.phone || '—')}</td><td>${esc(x.city)}</td><td>${pill(x.type, tone(x.type))}</td><td>${num(x.enquiries)}</td><td>${num(x.orders)}</td><td>${esc(fmtDay(x.last_activity))}</td><td><button type="button" class="she-btn-view" data-lead="${esc(x.latest_lead_id)}">View</button></td></tr>`)) : empty('No customers match these filters.')}${pager(d)}</section>`;
      bindFilters(['branch', 'type']);
    } else if (key === 'orders') {
      sub(d.scope_label); ctl.innerHTML = periodSelect();
      body.innerHTML = kpis([['blue', 'Orders', num(d.kpis.orders), 'in the period'], ['green', 'Order value', lakh(d.kpis.value), 'in the period'], ['amber', 'Pending dispatch', num(d.kpis.pending_dispatch), 'all open orders'], ['red', 'On credit hold', num(d.kpis.on_hold), 'flagged by Accounts']])
        + filters(sel('branch', 'Branch', d.options.branches, 'All Branches') + sel('status', 'Status', d.options.statuses, 'All Status'))
        + `<section class="card she-list">${d.items.length ? table(['Order No', 'Customer', 'Item', 'Value', 'Order Date', 'Status', 'Dispatch', 'Owner', 'Action'], d.items.map((o) => `<tr><td class="she-mono">${esc(o.id)}</td><th scope="row">${leadLink(o.lead_id, o.customer)}</th><td>${esc(o.item || '—')}</td><td class="shx-num">${o.value ? inr(o.value) : '<span class="she-muted">Not recorded</span>'}</td><td>${esc(fmtDay(o.order_date))}</td><td>${pill(o.status, tone(o.status))}${o.credit_hold ? ` ${pill('Credit hold', 'red')}` : ''}</td><td>${pill(o.dispatch, tone(o.dispatch))}</td><td>${esc(o.owner)}</td><td><button type="button" class="she-btn-view" data-order="${esc(o.id)}">View</button></td></tr>`)) : empty('No orders in this period.')}${pager(d)}</section>`;
      bindFilters(['branch', 'status']);
      body.querySelectorAll('[data-order]').forEach((b) => b.addEventListener('click', () => { if (typeof window.openOrderPayments === 'function') window.openOrderPayments(b.dataset.order); }));
    } else if (key === 'dealers') {
      const s = String(st.search || '').toLowerCase();
      const rows = (d.rows || []).filter((x) => (!st.status || x.status === st.status) && (!st.branch || String(x.branch || x.state || '') === st.branch) && (!s || [x.name, x.contact_person, x.phone, x.branch].filter(Boolean).join(' ').toLowerCase().includes(s)));
      const cnt = (v) => (d.rows || []).filter((x) => x.status === v).length;
      // 3 Dec 2026 (owner): dealers come through the dealer-onboarding workflow - "+ Add Dealer" only with dealer Create.
      ctl.innerHTML = typeof window.tpCan !== 'function' || window.tpCan('dealer_management', 'C') !== false ? `<button type="button" class="btn btn-primary she-btn-primary" id="shxAddDealer">+ Add Dealer</button>` : '';
      body.innerHTML = kpis([['blue', 'Dealers', num((d.rows || []).length), 'in your area'], ['green', 'Active', num(cnt('active')), ''], ['amber', 'Pending approval', num(cnt('pending_approval')), ''], ['red', 'Inactive / suspended', num(cnt('inactive') + cnt('suspended')), '']])
        + filters(sel('branch', 'Branch', [...new Set((d.rows || []).map((x) => x.branch || x.state).filter(Boolean))].sort(), 'All Branches') + sel('status', 'Status', ['active', 'pending_approval', 'suspended', 'inactive'], 'All Status', (x) => [x, x.replace('_', ' ')]))
        + `<section class="card she-list">${rows.length ? table(['Dealer Name', 'Contact Person', 'Phone', 'Branch', 'Status', 'Sales Engineer', 'Action'], rows.map((x) => `<tr><th scope="row"><button type="button" class="she-link" data-dealer="${esc(x.id)}">${esc(x.name)}</button></th><td>${esc(x.contact_person || '—')}</td><td class="she-mono">${esc(x.phone || '—')}</td><td>${esc(x.branch || x.state || '—')}</td><td>${pill(String(x.status || '').replace('_', ' '), tone(x.status))}</td><td>${esc(x.assigned_sales_rep_name || '—')}</td><td><button type="button" class="she-btn-view" data-dealer="${esc(x.id)}">View</button></td></tr>`)) : empty('No dealers match these filters.')}</section>`;
      bindFilters(['branch', 'status']);
      body.querySelectorAll('[data-dealer]').forEach((b) => b.addEventListener('click', () => { if (typeof window.openDealer360 === 'function') window.openDealer360(b.dataset.dealer); }));
      const addDl = document.getElementById('shxAddDealer'); if (addDl) addDl.onclick = () => { if (typeof window.openDealerModal === 'function') window.openDealerModal(); };
    } else if (key === 'followups') {
      sub(d.scope_label);
      const tabs = [['', 'All', d.tabs.all], ['overdue', 'Overdue', d.tabs.overdue], ['today', 'Due Today', d.tabs.today], ['upcoming', 'Upcoming', d.tabs.upcoming], ['completed', 'Completed', d.tabs.completed]];
      body.innerHTML = filters(sel('assigned', 'Assigned To', d.options.sales_engineers, 'All Sales Engineers', (x) => [x.id, x.name]))
        + `<section class="card she-list"><div class="she-tabs" role="tablist">${tabs.map(([k, l, n]) => `<button type="button" role="tab" class="she-tab ${String(st.tab || '') === k ? 'active' : ''}" aria-selected="${String(st.tab || '') === k}" data-tab="${k}">${l} (${num(n)})</button>`).join('')}</div>
          ${d.items.length ? table(['Due Date', 'Customer', 'Type', 'Next Action', 'Assigned To', 'Status', 'Priority', 'Action'], d.items.map((t) => `<tr><td>${esc(t.due_at ? fmtTime(t.due_at) : fmtIso(t.due_date))}</td><th scope="row">${leadLink(t.lead_id, t.customer)}</th><td>${esc(t.type)}</td><td>${esc(t.next_action || '—')}</td><td>${esc(t.assigned_to)}</td><td>${pill(t.status, tone(t.status))}</td><td>${t.priority ? pill(PRIO[t.priority], t.priority === 'high' ? 'red' : t.priority === 'medium' ? 'amber' : 'blue') : '<span class="she-muted">—</span>'}</td><td><button type="button" class="she-btn-view" data-lead="${esc(t.lead_id)}">View</button></td></tr>`)) : empty('No follow-ups here.')}${pager(d)}</section>`;
      bindFilters(['assigned']);
      body.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; st.page = 1; load(); }));
    } else if (key === 'visits') {
      sub(d.scope_label); ctl.innerHTML = periodSelect();
      body.innerHTML = kpis([['blue', 'Visits & meetings', num(d.kpis.visits), 'in the period'], ['green', 'With GPS check-in', num(d.kpis.with_gps), ''], ['purple', 'Sales Engineers', num(d.kpis.engineers), 'who visited customers']])
        + filters(sel('branch', 'Branch', d.options.branches, 'All Branches') + sel('assigned', 'Sales Engineer', d.options.sales_engineers, 'All Sales Engineers', (x) => [x.id, x.name]))
        + `<section class="card she-list">${d.items.length ? table(['Date', 'Sales Engineer', 'Customer', 'Location', 'Purpose', 'Notes', 'Outcome', 'Action'], d.items.map((v) => `<tr><td>${esc(fmtTime(v.at))}</td><td>${esc(v.engineer)}</td><th scope="row">${leadLink(v.lead_id, v.customer)}</th><td>${esc(v.location)}</td><td>${esc(v.purpose)}</td><td class="shx-wrap">${esc(v.notes || '—')}</td><td>${pill(v.outcome, tone(v.outcome))}</td><td><button type="button" class="she-btn-view" data-lead="${esc(v.lead_id)}">View</button></td></tr>`)) : empty('No customer visits in this period.')}${pager(d)}</section>`;
      bindFilters(['branch', 'assigned']);
    } else if (key === 'history') {
      sub(d.scope_label); ctl.innerHTML = periodSelect() + '<button type="button" class="btn btn-ghost she-clear" id="shxHBack">← Reports</button>';
      const KL = { all: 'All', enquiry: 'Enquiries & calls', quotation: 'Quotations & approvals', order: 'Orders & payments', expense: 'Expenses', service: 'Service & AMC', targets: 'Targets & performance', people: 'People & attendance', other: 'Other' };
      body.innerHTML = filters(sel('actor', 'Done by', d.options.actors, 'Everyone', (x) => [x.id, x.name]))
        + `<section class="card she-list"><div class="she-tabs" role="tablist">${d.kinds.map((k) => `<button type="button" role="tab" class="she-tab ${String(st.kind || 'all') === k ? 'active' : ''}" aria-selected="${String(st.kind || 'all') === k}" data-kind="${k}">${esc(KL[k] || k)} (${num(d.counts[k] || 0)})</button>`).join('')}</div>
          ${d.items.length ? table(['When', 'Done by', 'Action', 'Record', 'Details'], d.items.map((h) => `<tr><td>${esc(fmtTime(h.at))}</td><td>${esc(h.who)}</td><th scope="row">${esc(h.label)}</th><td class="she-mono">${/^lead/.test(h.entity_type) ? leadLink(h.entity_id, h.entity_id) : esc(`${h.entity_type} ${h.entity_id}`)}</td><td class="she-muted">${esc(h.details || '—')}</td></tr>`)) + pager(d) : empty('No recorded action matches.')}</section>`;
      bindFilters(['actor']);
      body.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { st.kind = b.dataset.kind === 'all' ? '' : b.dataset.kind; st.page = 1; load(); }));
      document.getElementById('shxHBack').onclick = () => window.shxOpen('reports');
    } else if (key === 'profile') {
      // 3 Dec 2026 (owner, State Head review): basic profile + self-service password change (POST /api/auth/change-password:
      // checks the current password, at least 12 characters with letters and a number, signs out other devices).
      const sub3 = document.getElementById('shxSub'); if (sub3) sub3.textContent = 'Your account details. Ask the Super Admin or HR to change them.';
      const row = (k2, v) => `<div class="shx-prof-row"><span>${esc(k2)}</span><b>${esc(v || '—')}</b></div>`;
      body.innerHTML = `<div class="shx-prof">
        <section class="card shx-prof-card"><h2>Account</h2>
          ${row('Name', d.name)}${row('Employee code', d.employee_code)}${row('Role', d.role_label)}${row('Assigned state', d.state)}${row('Branch', d.branch)}
          ${row('Designation', d.designation)}${row('Reports to', d.manager)}${row('E-mail', d.email)}${row('Mobile', d.phone)}
          ${row('Last sign-in', d.last_login_at ? fmtTime(d.last_login_at) : '')}${row('Password last changed', d.password_changed_at ? fmtTime(d.password_changed_at) : 'not changed yet')}</section>
        <section class="card shx-prof-card"><h2>Change password</h2>
          <form id="shxPwForm" autocomplete="off" class="shx-pw">
            <label>Current password<input type="password" name="current" required autocomplete="current-password"></label>
            <label>New password<input type="password" name="next" required minlength="12" autocomplete="new-password"></label>
            <label>Confirm new password<input type="password" name="again" required minlength="12" autocomplete="new-password"></label>
            <p class="she-muted">At least 12 characters, with letters and at least one number. Other devices are signed out; this one stays signed in.</p>
            <button type="submit" class="btn btn-primary she-btn-primary">Change password</button> <span id="shxPwMsg" role="status"></span>
          </form></section></div>`;
      const f = document.getElementById('shxPwForm');
      f.onsubmit = async (e) => {
        e.preventDefault(); const m = document.getElementById('shxPwMsg'); const v = Object.fromEntries(new FormData(f).entries());
        if (v.next !== v.again) { m.textContent = 'The two new passwords do not match.'; m.className = 'shx-pw-bad'; return; }
        try { await api('/auth/change-password', { method: 'POST', body: { current_password: v.current, new_password: v.next } }); f.reset(); m.textContent = 'Password changed.'; m.className = 'shx-pw-ok'; }
        catch (err) { m.textContent = err.message || 'Could not change the password.'; m.className = 'shx-pw-bad'; }
      };
    } else if (key === 'supervision') {
      // 3 Dec 2026 (owner's State Head requirements): the State Head supervises instead of doing sales work - monitoring
      // remarks, delayed-enquiry flags, explanation / corrective-action requests to a Branch Head - and tracks each one
      // to resolution. Branch Heads (and enquiry owners, for flags) see what was sent to them and reply here.
      if (st.flash) { msg(st.flash, 'info'); st.flash = ''; }
      const KL = { remark: ['Remark', 'slate'], flag: ['Delay flag', 'red'], explanation: ['Explanation', 'blue'], corrective: ['Corrective action', 'amber'], report: ['Problem report', 'red'] };
      // 4 Dec 2026 (owner's testing sheet): the Branch Head raises too, and both can send a problem report to a panel.
      const isBhR = (me() || {}).tier === 'branch_head';
      const whoLbl = isBhR ? 'Sales Engineer / State Head' : 'Branch Head';
      const SL = { open: ['Open', 'amber'], responded: ['Replied', 'blue'], resolved: ['Resolved', 'green'], noted: ['Noted', 'slate'] };
      ctl.innerHTML = d.raiser ? `<button type="button" class="btn btn-primary she-btn-primary" id="shxSupNew">New remark / request</button> <button type="button" class="btn btn-secondary" id="shxSupReport">Report a problem to a panel</button> <button type="button" class="btn btn-ghost she-clear" id="shxSupEsc">${isBhR ? 'Escalate to State Head' : 'Escalate to Sales Head'}</button>` : '';
      const sub4 = document.getElementById('shxSub'); if (sub4) sub4.textContent = d.raiser ? (isBhR ? 'Remarks, flags and requests to your branch team or the State Head, and problem reports to other panels; track each one until it is resolved.' : 'Remarks, delayed-enquiry flags and requests to your Branch Heads, and problem reports to other panels; track each one until it is resolved.') : 'Requests and flags sent to you; reply to each one here.';
      const tabs = (d.raiser ? [['track', 'Tracking'], ['delayed', 'Delayed enquiries']] : []).concat([['incoming', 'Sent to me']]);
      const pre = st.supPrefill || {}; const o = d.opts || { branch_heads: [], branches: [] };
      const people = o.people || (o.branch_heads || []).map((h) => ({ ...h, tier: 'branch_head' }));
      const tierName = { sales_engineer: 'Sales Engineer', state_head: 'State Head', branch_head: 'Branch Head' };
      const todayIso = istToday();
      const form = d.raiser && st.supForm ? `<form class="card she-filters shx-escform" id="shxSupForm"><div class="shx-escgrid">
          <label>Action<select name="kind" id="shxSupKindSel">${[['remark', 'Add monitoring remark'], ['flag', 'Flag delayed enquiry'], ['explanation', `Request explanation / update from ${isBhR ? 'a team member' : 'Branch Head'}`], ['corrective', `Request corrective action from ${isBhR ? 'a team member' : 'Branch Head'}`], ['report', 'Report a problem to a panel']].map(([k2, l]) => `<option value="${k2}" ${pre.kind === k2 ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>About<select name="subject_type">${[['enquiry', 'Enquiry'], ['branch', 'Branch'], ['performance', 'Performance issue'], ['other', 'Other matter']].map(([k2, l]) => `<option value="${k2}" ${pre.subject_type === k2 ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Enquiry no. <small>(for an enquiry)</small><input name="subject_id" maxlength="40" placeholder="e.g. ENQ-0123" value="${esc(pre.subject_id || '')}"></label>
          <label>Branch<select name="branch"><option value="">—</option>${[...new Set([...(o.branches || []), ...(pre.branch ? [pre.branch] : [])])].map((b) => `<option ${pre.branch === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
          <label data-sup-for="person">${whoLbl} <small>(empty = ${esc(o.default_to || 'automatic')})</small><select name="assignee_id"><option value="">Automatic</option>${people.map((h) => `<option value="${h.id}" ${(pre.assignee_id && Number(pre.assignee_id) === h.id) || (!pre.assignee_id && pre.branch && h.branch === pre.branch && people.filter((x) => x.branch === pre.branch).length === 1) ? 'selected' : ''}>${esc(h.name)}${isBhR ? ` · ${esc(tierName[h.tier] || h.tier)}` : (h.branch ? ` (${esc(h.branch)})` : '')}</option>`).join('')}</select></label>
          <label data-sup-for="panel">Send to panel<select name="target_tier"><option value="">Choose the panel</option>${Object.entries(o.panels || {}).map(([k2, l]) => `<option value="${k2}" ${pre.target_tier === k2 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Reply by <small>(optional)</small><input type="date" name="due_date" min="${todayIso}" value="${esc(pre.due_date || '')}"></label>
          <label class="shx-escwide">Title<input name="title" required minlength="5" maxlength="160" placeholder="e.g. No follow-up for 10 days" value="${esc(pre.title || '')}"></label>
          <label class="shx-escwide">Comment<textarea name="details" required minlength="10" maxlength="2000" rows="3" placeholder="What you observed and what you expect"></textarea></label></div>
          <p class="she-muted">${isBhR ? 'A remark is kept on record and sent to the person chosen (or the State Head). A delay flag tells the enquiry owner and the State Head. A request goes to the person chosen, who replies from the bell.' : 'A remark is kept on record and sent to the Branch Head chosen, else to the Branch Head(s) of the branch. A delay flag tells the enquiry owner and the Branch Head(s). A request goes to the Branch Head, who replies here.'} A problem report goes to everyone of the chosen panel in your state, who reply from the bell.</p>
          <div class="shx-escacts"><button type="submit" class="btn btn-primary she-btn-primary">Save</button><button type="button" class="btn btn-ghost she-clear" id="shxSupCancel">Cancel</button></div></form>` : '';
      let listHtml = '';
      if (d.tab === 'delayed') {
        const dl = d.delayed || { items: [], total: 0 };
        listHtml = dl.items.length ? `<p class="she-muted shx-supnote">${num(dl.total)} open enquir${dl.total === 1 ? 'y' : 'ies'} with an overdue follow-up or no recorded action for 7+ days${dl.total > dl.items.length ? ` (first ${dl.items.length} shown)` : ''}.</p>` + table(['Enquiry', 'Customer', 'Owner', 'Branch', 'Why', 'Action'], dl.items.map((x) => `<tr><td>${leadLink(x.id, x.id)}</td><th scope="row">${esc(x.customer)}</th><td>${esc(x.owner)}</td><td>${esc(x.branch || '—')}</td><td>${esc(x.reason)}</td><td>${x.flagged ? pill('Flagged', 'red') : `<button type="button" class="she-btn-view" data-supflag="${esc(x.id)}" data-supbranch="${esc(x.branch || '')}">Flag</button>`}</td></tr>`)) : empty('No delayed enquiries: every open enquiry has a recent action and no overdue follow-up.');
      } else {
        const L2 = d.list || { items: [], counts: {} }; const c = L2.counts || {};
        listHtml = `<div class="she-kpis shx-supkpis">${[['Open', c.open, 'amber'], ['Replied', c.responded, 'blue'], ['Overdue', c.overdue, 'red'], ['Resolved', c.resolved, 'green']].map(([l, n, t]) => `<div class="she-kpi shx-supkpi shx-p-${t}"><span>${l}</span><b>${num(n || 0)}</b></div>`).join('')}</div>
          <div class="she-tabs shx-supfilter">${[['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(([k2, l]) => `<button type="button" class="she-tab ${String(st.status || 'open') === k2 ? 'active' : ''}" data-supstatus="${k2}">${l}</button>`).join('')}
          ${d.tab === 'track' ? `<select class="shx-supkind" id="shxSupKind" aria-label="Type"><option value="">All types</option>${Object.entries(KL).map(([k2, v]) => `<option value="${k2}" ${st.kind === k2 ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>` : ''}</div>`
          + (L2.items.length ? table(['No.', 'Raised', 'Type', 'About', 'Title', 'Sent to', 'Reply by', 'Status', 'Action'], L2.items.map((x) => `<tr${x.overdue ? ' class="shx-sup-overdue"' : ''}><td>${esc(x.id)}</td><td>${esc(fmtTime(x.created_at))}<div class="she-muted">${esc(x.raised_by_name)}</div></td><td>${pill(...(KL[x.kind] || KL.remark))}</td>
              <td>${x.subject_type === 'enquiry' && x.subject_id ? leadLink(x.subject_id, x.subject_label || x.subject_id) : esc(x.subject_label || x.subject_label_type)}${x.branch && x.subject_type !== 'branch' ? `<div class="she-muted">${esc(x.branch)}</div>` : ''}</td>
              <th scope="row">${esc(x.title)}<div class="she-muted">${esc((x.details || '').slice(0, 160))}</div></th><td>${x.target_panel ? `<b>${esc(x.target_panel)}</b><div class="she-muted">` : ''}${esc(x.assignees.map((a) => a.name).join(', ') || '—')}${x.target_panel ? '</div>' : ''}</td>
              <td>${x.due_date ? `${esc(fmtIso(x.due_date))}${x.overdue ? ` ${pill('Overdue', 'red')}` : ''}` : '—'}</td><td>${pill(...(SL[x.status] || SL.open))}</td>
              <td><button type="button" class="she-btn-view" data-supview="${esc(x.id)}">History</button>${x.can_respond ? ` <button type="button" class="she-btn-view" data-supreply="${esc(x.id)}">Reply</button>` : ''}${x.can_resolve ? ` <button type="button" class="she-btn-view" data-supresolve="${esc(x.id)}">Resolve</button>` : ''}${x.can_reopen ? ` <button type="button" class="she-btn-view" data-supback="${esc(x.id)}">Send back</button>` : ''}</td></tr>`)) : empty(st.status === 'closed' ? 'Nothing closed yet.' : d.tab === 'incoming' ? 'Nothing is waiting for your reply.' : 'No open remarks or requests.'));
      }
      const det = d.detail ? `<section class="card shx-supdetail" id="shxSupDetail" aria-label="History of ${esc(d.detail.id)}"><header class="shx-supdet-head"><h2>${esc(d.detail.id)} · ${esc(d.detail.title)}</h2><button type="button" class="btn btn-ghost she-clear" id="shxSupClose">Close</button></header>
          <ol class="shx-suptimeline">${(d.detail.activity || []).map((a) => `<li><b>${esc(a.user_name || '—')}</b> <span class="she-muted">${esc(fmtTime(a.created_at))}</span> ${pill(({ created: 'Raised', responded: 'Replied', resolved: 'Resolved', sent_back: 'Sent back' })[a.action] || a.action, ({ created: 'slate', responded: 'blue', resolved: 'green', sent_back: 'amber' })[a.action] || 'slate')} <span class="she-muted">status: ${esc((SL[a.status_after] || [a.status_after])[0])}</span><div>${esc(a.note || '')}</div></li>`).join('')}</ol></section>` : '';
      body.innerHTML = form + det + `<section class="card she-list"><div class="she-tabs" role="tablist">${tabs.map(([k2, l]) => `<button type="button" role="tab" class="she-tab ${d.tab === k2 ? 'active' : ''}" aria-selected="${d.tab === k2}" data-suptab="${k2}">${l}</button>`).join('')}</div>${listHtml}</section>`;
      const nb2 = document.getElementById('shxSupNew'); if (nb2) nb2.onclick = () => { st.supForm = true; st.supPrefill = null; render(); };
      const rp2 = document.getElementById('shxSupReport'); if (rp2) rp2.onclick = () => { st.supForm = true; st.supPrefill = { kind: 'report', subject_type: 'other' }; render(); };
      const ksel = document.getElementById('shxSupKindSel');
      const syncKind = () => { if (!ksel) return; const rep = ksel.value === 'report'; body.querySelectorAll('[data-sup-for="person"]').forEach((x) => { x.style.display = rep ? 'none' : ''; }); body.querySelectorAll('[data-sup-for="panel"]').forEach((x) => { x.style.display = rep ? '' : 'none'; const s = x.querySelector('select'); if (s) s.required = rep; }); };
      if (ksel) { ksel.onchange = syncKind; syncKind(); }
      const eb = document.getElementById('shxSupEsc'); if (eb) eb.onclick = () => window.shxOpen('escalations', { escForm: true });
      const cf2 = document.getElementById('shxSupCancel'); if (cf2) cf2.onclick = () => { st.supForm = false; st.supPrefill = null; render(); };
      const cl = document.getElementById('shxSupClose'); if (cl) cl.onclick = () => { st.detail = null; load(); };
      const f2 = document.getElementById('shxSupForm');
      if (f2) f2.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f2).entries());
        Object.keys(v).forEach((k2) => { if (v[k2] === '') delete v[k2]; });
        try { const r = await api('/supervision', { method: 'POST', body: v }); st.supForm = false; st.supPrefill = null; st.tab = 'track'; st.status = r.status === 'noted' ? 'all' : 'open'; st.flash = `${r.id} saved${r.sent_to ? `; sent to ${(r.sent_to_names || []).slice(0, 4).join(', ') || r.sent_to}${(r.sent_to_names || []).length > 4 ? ` and ${r.sent_to_names.length - 4} more` : ''}` : ''}.`; load(); } catch (err) { msg(err.message || 'Could not save.', 'error'); } };
      body.querySelectorAll('[data-suptab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.suptab; st.detail = null; load(); }));
      body.querySelectorAll('[data-supstatus]').forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.supstatus; load(); }));
      const ks = document.getElementById('shxSupKind'); if (ks) ks.onchange = () => { st.kind = ks.value; load(); };
      body.querySelectorAll('[data-supview]').forEach((b) => b.addEventListener('click', () => { st.detail = b.dataset.supview; load(); }));
      body.querySelectorAll('[data-supflag]').forEach((b) => b.addEventListener('click', () => { st.supForm = true; st.supPrefill = { kind: 'flag', subject_type: 'enquiry', subject_id: b.dataset.supflag, branch: b.dataset.supbranch, title: 'Enquiry without proper follow-up' }; window.scrollTo(0, 0); render(); }));
      const act = async (id, path, ask, done) => { const note = prompt(ask); if (!note) return;
        try { await api(`/supervision/${encodeURIComponent(id)}/${path}`, { method: 'POST', body: { note } }); st.flash = done; load(); } catch (err) { msg(err.message || 'Could not save.', 'error'); } };
      body.querySelectorAll('[data-supreply]').forEach((b) => b.addEventListener('click', () => act(b.dataset.supreply, 'respond', 'Your reply / update:', 'Reply sent.')));
      body.querySelectorAll('[data-supresolve]').forEach((b) => b.addEventListener('click', () => act(b.dataset.supresolve, 'resolve', 'Closing note (what was done):', 'Marked resolved.')));
      body.querySelectorAll('[data-supback]').forEach((b) => b.addEventListener('click', () => act(b.dataset.supback, 'reopen', 'Why is the reply not enough? (sent back to the addressee)', 'Sent back.')));
      bindCommon(body);
    } else if (key === 'escalations') {
      // 3 Dec 2026 (Branch Head spec): raise unresolved matters to the configured higher authority; the receiver answers.
      if (st.flash) { msg(st.flash, 'info'); st.flash = ''; }
      ctl.innerHTML = '<button type="button" class="btn btn-ghost she-clear" id="shxHBack">← Reports</button>' + (d.can_raise ? '<button type="button" class="btn btn-primary she-btn-primary" id="shxEscNew">New escalation</button>' : '');
      const sub2 = document.getElementById('shxSub'); if (sub2) sub2.textContent = d.can_raise ? `Unresolved matters you raise go to the ${d.targets[d.target] || 'higher authority'}.` : 'Matters escalated to you by Branch Heads and Sales Managers.';
      const PR = { normal: ['Normal', 'slate'], high: ['High', 'amber'], urgent: ['Urgent', 'red'] };
      const STL = { open: ['Open', 'amber'], resolved: ['Resolved', 'green'], returned: ['Sent back', 'slate'] };
      const pre = st.escPrefill || {};
      const form = st.escForm ? `<form class="card she-filters shx-escform" id="shxEscForm"><div class="shx-escgrid">
          <label>About<select name="subject_type">${Object.entries(d.subjects).map(([k2, l]) => `<option value="${esc(k2)}" ${pre.subject_type === k2 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label>Record no. <small>(optional: ENQ- / QT- / ORD-)</small><input name="subject_id" maxlength="40" placeholder="e.g. ENQ-0123" value="${esc(pre.subject_id || '')}"></label>
          <label>Priority<select name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
          <label class="shx-escwide">Title<input name="title" required minlength="5" maxlength="160" placeholder="What is stuck"></label>
          <label class="shx-escwide">Details<textarea name="details" required minlength="10" maxlength="2000" rows="3" placeholder="What you tried and what you need from the ${esc(d.targets[d.target] || 'higher authority')}"></textarea></label></div>
          <div class="shx-escacts"><button type="submit" class="btn btn-primary she-btn-primary">Send escalation</button><button type="button" class="btn btn-ghost she-clear" id="shxEscCancel">Cancel</button></div></form>` : '';
      body.innerHTML = form + `<section class="card she-list"><div class="she-tabs" role="tablist">${[['all', 'All'], ['raised', 'Raised by me'], ['incoming', 'Sent to me']].map(([k2, l]) => `<button type="button" role="tab" class="she-tab ${String(st.box || 'all') === k2 ? 'active' : ''}" data-box="${k2}">${l}</button>`).join('')}
          <span class="shx-escstatus">${[['open', 'Open'], ['closed', 'Answered'], ['all', 'All']].map(([k2, l]) => `<button type="button" class="she-tab ${String(st.status || 'open') === k2 ? 'active' : ''}" data-estatus="${k2}">${l}</button>`).join('')}</span></div>
        ${d.items.length ? table(['Raised', 'By', 'About', 'Title', 'Priority', 'To', 'Status', 'Action'], d.items.map((x) => `<tr><td>${esc(fmtTime(x.created_at))}</td><td>${esc(x.raised_by_name)}</td><td>${x.subject_id ? (x.subject_type === 'enquiry' ? leadLink(x.subject_id, `${x.subject_label} ${x.subject_id}`) : esc(`${x.subject_label} ${x.subject_id}`)) : esc(x.subject_label)}</td>
          <th scope="row">${x.kind && x.kind !== 'escalation' ? `<span class="she-muted">${esc(x.kind_label)} · </span>` : ''}${esc(x.title)}<div class="she-muted">${esc(x.details || '')}</div>${x.response_note ? `<div class="shx-escnote">${esc(x.responded_by_name)}: ${esc(x.response_note)}</div>` : ''}</th><td>${pill(...(PR[x.priority] || PR.normal))}</td><td>${esc(x.target_label)}</td><td>${pill(...(STL[x.status] || STL.open))}</td>
          <td>${x.can_respond ? `<button type="button" class="she-btn-view" data-esc-ok="${esc(x.id)}" data-kind="${esc(x.kind || '')}">${x.kind === 'transfer' ? 'Accept transfer' : 'Resolve'}</button> <button type="button" class="she-btn-view" data-esc-back="${esc(x.id)}" data-kind="${esc(x.kind || '')}">${x.kind === 'transfer' ? 'Decline' : 'Send back'}</button>` : '—'}</td></tr>`)) : empty(st.status === 'closed' ? 'No answered escalations.' : 'No open escalations.')}</section>`;
      document.getElementById('shxHBack').onclick = () => window.shxOpen('reports');
      const nb = document.getElementById('shxEscNew'); if (nb) nb.onclick = () => { st.escForm = true; render(); };
      const cf = document.getElementById('shxEscCancel'); if (cf) cf.onclick = () => { st.escForm = false; render(); };
      const f = document.getElementById('shxEscForm');
      if (f) f.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f).entries());
        try { const r = await api('/escalation-requests', { method: 'POST', body: v }); st.escForm = false; st.escPrefill = null; st.flash = `Escalation ${r.id} sent to the ${r.target_label}.`; load(); } catch (err) { msg(err.message || 'Could not send.', 'error'); } };
      body.querySelectorAll('[data-box]').forEach((b) => b.addEventListener('click', () => { st.box = b.dataset.box; load(); }));
      body.querySelectorAll('[data-estatus]').forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.estatus; load(); }));
      const answer = async (id, status, kind) => { const note = prompt(kind === 'transfer' ? (status === 'resolved' ? 'Accepting moves this enquiry to you. Note for the Sales Engineer:' : 'Why is the transfer declined? (the Sales Engineer keeps the customer)') : status === 'resolved' ? 'How was it resolved? (the person who raised it sees this)' : 'Why are you sending it back? (the person who raised it sees this)'); if (!note) return;
        try { await api(`/escalation-requests/${encodeURIComponent(id)}/respond`, { method: 'POST', body: { status, note } }); st.flash = kind === 'transfer' && status === 'resolved' ? 'Transfer accepted: the enquiry is now yours.' : 'Answer saved; the person who raised it was told.'; load(); } catch (err) { msg(err.message || 'Could not save.', 'error'); } };
      body.querySelectorAll('[data-esc-ok]').forEach((b) => b.addEventListener('click', () => answer(b.dataset.escOk, 'resolved', b.dataset.kind)));
      body.querySelectorAll('[data-esc-back]').forEach((b) => b.addEventListener('click', () => answer(b.dataset.escBack, 'returned', b.dataset.kind)));
      bindCommon(body);
    } else if (key === 'documents') {
      sub(d.scope_label); ctl.innerHTML = '<button type="button" class="btn btn-ghost she-clear" id="shxHBack">← Reports</button>';
      const TL = { all: 'All', customer: 'Customer documents', po: 'Customer POs', quotation: 'Quotations' };
      body.innerHTML = filters('')
        + `<section class="card she-list"><div class="she-tabs" role="tablist">${['all', 'customer', 'po', 'quotation'].map((k) => `<button type="button" role="tab" class="she-tab ${String(st.type || 'all') === k ? 'active' : ''}" aria-selected="${String(st.type || 'all') === k}" data-dtype="${k}">${esc(TL[k])} (${num(d.counts[k] || 0)})</button>`).join('')}</div>
          ${d.items.length ? table(['Document', 'Type', 'Customer', 'Added', 'By', 'Open'], d.items.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.type_label)}</td><td>${leadLink(x.lead_id, x.customer)}</td><td>${esc(fmtTime(x.at))}</td><td>${esc(x.by || '—')}</td><td><a class="she-btn-view" href="${esc(x.url)}" target="_blank" rel="noopener">Open</a></td></tr>`)) + pager(d) : empty('No documents yet for the customers in your scope.')}</section>`;
      bindFilters([]);
      body.querySelectorAll('[data-dtype]').forEach((b) => b.addEventListener('click', () => { st.type = b.dataset.dtype === 'all' ? '' : b.dataset.dtype; st.page = 1; load(); }));
      document.getElementById('shxHBack').onclick = () => window.shxOpen('reports');
    } else if (key === 'assign') renderAssign(body, ctl, d);
    else if (key === 'workforce') renderWorkforce(body, ctl, d);
    else if (key === 'reports') renderReports(body, ctl, d);
    else if (key === 'service') renderService(body, ctl, d);
    bindCommon(body);
  }

  function renderAssign(body, ctl, d) {
    sub(d.scope_label || d.state);
    // 3 Dec 2026: assigning needs lead_assignment Edit / Approve (Super Admin-controlled; off for the State Head by default).
    if (typeof window.tpCan === 'function' && window.tpCan('lead_assignment', 'E', 'A') === false) {
      ctl.innerHTML = '<button type="button" class="btn btn-ghost she-clear" id="shxBack">Back</button>';
      body.innerHTML = '<section class="card she-list"><div class="she-empty" style="padding:28px;text-align:center;"><b>Assigning enquiries is not part of your role.</b><p class="she-muted">Enquiries are assigned automatically (nearest Sales Engineer) or by Inside Sales. The Super Admin can give you this permission under Setup &gt; Roles &amp; access.</p></div></section>';
      document.getElementById('shxBack').onclick = () => goView('enquiries');
      return;
    }
    ctl.innerHTML = '<button type="button" class="btn btn-ghost she-clear" id="shxBack">Back</button><button type="button" class="btn btn-primary she-btn-primary" id="shxBulk" disabled>Reassign Selected</button>';
    const ses = d.options.sales_engineers;
    const open = d.items.filter((x) => !['won', 'lost'].includes(x.status));
    const AV = { inactive: ['Inactive / left', 'red'], on_leave: ['On leave today', 'amber'], not_checked_in: ['Not checked in', 'slate'] };
    const avail = (x) => (x.owner_availability && AV[x.owner_availability] ? `<div>${pill(AV[x.owner_availability][0], AV[x.owner_availability][1])}</div>` : '');
    body.innerHTML = filters(sel('assigned', 'Current assignee', [...ses, { id: 'unassigned', name: 'Unassigned' }], 'Anyone', (x) => [x.id, x.name])
      + `<label class="shx-check"><input type="checkbox" id="shx_unavailable" ${st.unavailable ? 'checked' : ''}> Only owners on leave or inactive</label>`)
      + `<section class="card she-list">${open.length ? table(['<input type="checkbox" id="shxAll" aria-label="Select all">', 'Enq ID', 'Customer', 'Current Assignee', 'Current Branch', 'Stage', 'Assign To', 'Action'], open.map((x) => `<tr data-id="${esc(x.id)}"><td><input type="checkbox" class="shx-pick" aria-label="Select ${esc(x.id)}"></td><td class="she-mono">${esc(x.id)}</td><th scope="row">${leadLink(x.id, x.customer)}</th><td>${esc(x.assigned_to)}${avail(x)}</td><td>${esc(x.branch)}</td><td>${esc(x.stage)}</td>
        <td><select class="shx-to" aria-label="Assign ${esc(x.id)} to"><option value="">Choose…</option>${ses.filter((u) => u.id !== x.owner_id).map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></td>
        <td><button type="button" class="she-btn-view" data-assign="${esc(x.id)}">${x.owner_id ? 'Reassign' : 'Assign'}</button></td></tr>`)) : empty('No open enquiries to assign.')}
        <p class="she-muted shx-note">Showing open enquiries (won and lost ones are not reassigned). Each change is recorded in the assignment history.</p>${pager(d)}</section>`;
    bindFilters(['assigned']);
    document.getElementById('shx_unavailable').onchange = (e) => { st.unavailable = e.target.checked; st.page = 1; load(); };
    document.getElementById('shxBack').onclick = () => goView('enquiries');
    const picks = () => [...body.querySelectorAll('tr[data-id]')].filter((tr) => tr.querySelector('.shx-pick').checked);
    const syncBulk = () => { document.getElementById('shxBulk').disabled = !picks().length; };
    body.querySelectorAll('.shx-pick').forEach((c) => c.addEventListener('change', syncBulk));
    document.getElementById('shxAll')?.addEventListener('change', (e) => { body.querySelectorAll('.shx-pick').forEach((c) => { c.checked = e.target.checked; }); syncBulk(); });
    // 21 Dec 2026 (system acceptance): a manual assignment needs a written reason (owner rule, 18 Dec); this screen sent none,
    // so the server refused every assignment made here. One reason is asked per click (also for a bulk assignment).
    const askReason = async (n) => {
      const title = n > 1 ? `Reason for assigning ${n} enquiries` : 'Reason for this assignment';
      if (typeof window.tpFormDialog === 'function') {
        const v = await window.tpFormDialog({ title, confirmLabel: 'Assign', intro: 'Kept in the assignment history of the enquiry.',
          fields: [{ name: 'reason', label: 'Reason', type: 'textarea', rows: 3, required: true, minlength: 5, maxlength: 500 }], onSubmit: (x) => x });
        return v && v.reason ? String(v.reason).trim() : '';
      }
      const r = window.prompt(`${title} (at least 5 characters)`); return r ? r.trim() : '';
    };
    const assignOne = async (tr, reason) => {
      const to = tr.querySelector('.shx-to').value; if (!to) return { id: tr.dataset.id, ok: false, error: 'Choose a Sales Engineer' };
      try { await api(`/leads/${encodeURIComponent(tr.dataset.id)}/assign`, { method: 'POST', body: { owner_id: Number(to), reason } }); return { id: tr.dataset.id, ok: true }; } catch (e) { return { id: tr.dataset.id, ok: false, error: e.message }; }
    };
    body.querySelectorAll('[data-assign]').forEach((b) => b.addEventListener('click', async () => {
      const tr = b.closest('tr'); if (!tr.querySelector('.shx-to').value) { msg(`${tr.dataset.id}: Choose a Sales Engineer`, 'warn'); return; }
      const reason = await askReason(1); if (reason.length < 5) { msg('Not assigned: write a reason of at least 5 characters.', 'warn'); return; }
      const r = await assignOne(tr, reason); if (r.ok) { if (typeof toast === 'function') toast(`${r.id} assigned`, 'ok'); load(); } else msg(`${r.id}: ${r.error}`, 'warn');
    }));
    document.getElementById('shxBulk').onclick = async () => {
      const rows = picks(); const results = [];
      const reason = rows.length ? await askReason(rows.length) : '';
      if (rows.length && reason.length < 5) { msg('Not assigned: write a reason of at least 5 characters.', 'warn'); return; }
      for (const tr of rows) results.push(await assignOne(tr, reason));
      const bad = results.filter((x) => !x.ok);
      if (typeof toast === 'function') toast(`${results.length - bad.length} of ${results.length} enquiries assigned`, bad.length ? '' : 'ok');
      if (bad.length) msg(bad.map((x) => `${x.id}: ${x.error}`).join(' · '), 'warn');
      load();
    };
  }

  // 4 Dec 2026 (owner's testing sheet: "the State Head, like the Super Admin, can add a user and set incentives; the same
  // for the Branch Head"): services/team-admin.js - SH adds Sales Engineers / Branch Heads of the state, BH adds Sales
  // Engineers of the branch; both set a monthly incentive for their team members.
  function renderPeople(body, ctl, p, tabBar) {
    sub(p.scope); ctl.innerHTML = `<label class="she-ctl"><span class="sr-only">Month</span><input type="month" id="shxIncMonth" value="${esc(p.month)}"></label>`;
    const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
    const incTxt = (i) => (!i ? '<span class="she-muted">Not set</span>' : `${esc(i.basis === 'percent_of_sales' ? `${i.amount}% of sales` : `${inr(i.amount)} ${i.basis === 'per_order' ? 'per order' : 'on target'}`)}${i.target_inr ? `<div class="she-muted">Target ${esc(inr(i.target_inr))}</div>` : ''}${i.note ? `<div class="she-muted">${esc(i.note)}</div>` : ''}<div class="she-muted">by ${esc(i.set_by)}</div>`);
    const editing = st.incFor ? p.members.find((m) => Number(m.id) === Number(st.incFor)) : null;
    const ei = (editing && editing.incentive) || {};
    const addForm = st.addMember ? `<form class="card she-filters shx-escform" id="shxAddMem"><h3 class="sev-h3">Add a team member</h3><div class="shx-escgrid">
        <label>Role<select name="tier" required>${p.can_add.map((t) => `<option value="${esc(t.tier)}">${esc(t.label)}</option>`).join('')}</select></label>
        <label>Branch<select name="branch_id" required ${p.branches.length === 1 ? 'disabled' : ''}>${p.branches.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label>
        <label>Full name<input name="name" required minlength="2" maxlength="80" autocomplete="off"></label>
        <label>E-mail (sign-in)<input name="email" type="email" required maxlength="120" autocomplete="off"></label>
        <label>Mobile <small>(optional)</small><input name="phone" inputmode="tel" maxlength="15"></label>
        <label>Base city / PIN <small>(for nearest-enquiry assignment)</small><input name="base_city" maxlength="80"></label>
        <label class="shx-escwide">Temporary password <small>(8+ characters, letters and numbers; they must change it at first sign-in)</small><input name="password" type="text" required minlength="8" maxlength="64" autocomplete="new-password"></label></div>
        <p class="she-muted">The account is created in your ${esc(p.scope)} with the standard ${esc(p.can_add.map((t) => t.label).join(' / '))} rights. The Super Admin is told and can change it in Users.</p>
        <div class="shx-escacts"><button type="submit" class="btn btn-primary she-btn-primary">Create account</button><button type="button" class="btn btn-ghost she-clear" id="shxAddMemCancel">Cancel</button></div></form>` : '';
    const incForm = editing ? `<form class="card she-filters shx-escform" id="shxIncForm"><h3 class="sev-h3">Incentive for ${esc(editing.name)} · ${esc(p.month)}</h3><div class="shx-escgrid">
        <label>How it is earned<select name="basis" required>${Object.entries(p.basis).map(([k2, l]) => `<option value="${esc(k2)}" ${ei.basis === k2 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Amount (₹, or % for "% of sales")<input name="amount" type="number" min="0.01" step="0.01" required value="${esc(ei.amount || '')}"></label>
        <label>Target (₹) <small>(needed for "when the target is met")</small><input name="target_inr" type="number" min="0" step="1" value="${esc(ei.target_inr || '')}"></label>
        <label class="shx-escwide">Note <small>(optional)</small><input name="note" maxlength="300" value="${esc(ei.note || '')}"></label></div>
        <p class="she-muted">Saved as a record for payroll / Accounts and the person is told. Nothing is paid from here.</p>
        <div class="shx-escacts"><button type="submit" class="btn btn-primary she-btn-primary">Save incentive</button><button type="button" class="btn btn-ghost she-clear" id="shxIncCancel">Cancel</button></div></form>` : '';
    body.innerHTML = `${tabBar}${addForm}${incForm}<section class="card she-list"><div class="shx-rhead"><h2>Team members</h2><span class="she-muted">${num(p.members.length)} in ${esc(p.scope)}</span><button type="button" class="btn btn-primary she-btn-primary" id="shxAddMemBtn">Add team member</button></div>
      ${p.members.length ? table(['Name', 'Role', 'Branch', 'Status', `Incentive · ${esc(p.month)}`, 'Action'], p.members.map((m) => `<tr><th scope="row">${esc(m.name)}<div class="she-muted">${esc(m.email || '')}</div></th><td>${esc(m.tier_label)}</td><td>${esc(m.branch || '—')}</td><td>${m.active ? pill('Active', 'green') : pill('Inactive', 'slate')}</td><td>${incTxt(m.incentive)}</td><td><button type="button" class="she-btn-view" data-inc="${esc(m.id)}">${m.incentive ? 'Change incentive' : 'Set incentive'}</button></td></tr>`)) : empty('No team members yet.')}</section>`;
    body.querySelectorAll('[data-wf]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.wf === 'attendance') { goView('attendance'); return; } st.tab = b.dataset.wf; st.page = 1; data = null; load(); }));
    const mm = document.getElementById('shxIncMonth'); if (mm) mm.onchange = () => { if (/^\d{4}-\d{2}$/.test(mm.value)) { st.incMonth = mm.value; st.incFor = null; load(); } };
    document.getElementById('shxAddMemBtn').onclick = () => { st.addMember = true; st.incFor = null; render(); };
    body.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => { st.incFor = Number(b.dataset.inc); st.addMember = false; render(); window.scrollTo(0, 0); }));
    const c1 = document.getElementById('shxAddMemCancel'); if (c1) c1.onclick = () => { st.addMember = false; render(); };
    const c2 = document.getElementById('shxIncCancel'); if (c2) c2.onclick = () => { st.incFor = null; render(); };
    const f1 = document.getElementById('shxAddMem');
    if (f1) f1.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f1).entries()); if (!v.branch_id && p.branches.length === 1) v.branch_id = p.branches[0].id;
      try { const r = await api('/team-admin/members', { method: 'POST', body: v }); st.addMember = false; await load(); msg(`${r.name} added as ${r.tier_label} (${r.branch}). Sign-in: ${r.email} with the temporary password; they must change it at first sign-in.`, 'info'); } catch (err) { msg(err.message || 'Could not add the member.', 'error'); } };
    const f2 = document.getElementById('shxIncForm');
    if (f2) f2.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f2).entries()); v.month = p.month;
      try { await api(`/team-admin/members/${encodeURIComponent(st.incFor)}/incentive`, { method: 'PUT', body: v }); st.incFor = null; await load(); msg(`Incentive saved for ${editing.name}; they were told.`, 'info'); } catch (err) { msg(err.message || 'Could not save the incentive.', 'error'); } };
    // 5 Dec 2026 (owner decision 3): the month's incentives after it ends - calculate, review eligibility, follow approval and payroll.
    if (window.incentivePayroll) { const host = document.createElement('section'); host.className = 'card she-list incp'; host.id = 'shxIncPay'; body.appendChild(host); window.incentivePayroll.render(host); }
  }

  function renderWorkforce(body, ctl, d) {
    const tabBar = `<div class="shx-seg" role="tablist" aria-label="Workforce"><button type="button" role="tab" class="${d.tab === 'team' ? 'on' : ''}" data-wf="team">Team Status</button><button type="button" role="tab" class="${d.tab === 'engineers' ? 'on' : ''}" data-wf="engineers">Sales Engineers</button><button type="button" role="tab" class="${d.tab === 'targets' ? 'on' : ''}" data-wf="targets">Sales Targets &amp; Achievement</button><button type="button" role="tab" class="${d.tab === 'expenses' ? 'on' : ''}" data-wf="expenses">Expenses</button><button type="button" role="tab" class="${d.tab === 'people' ? 'on' : ''}" data-wf="people">Add member &amp; incentives</button><button type="button" role="tab" data-wf="attendance">Attendance details</button></div>`;
    if (d.tab === 'engineers') { sub('your area'); body.innerHTML = `${tabBar}<div id="shxSec"></div>`; body.querySelectorAll('[data-wf]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.wf === 'attendance') { goView('attendance'); return; } st.tab = b.dataset.wf; st.page = 1; data = null; load(); })); window.seControl.render(document.getElementById('shxSec')); return; }
    if (d.tab === 'people') { renderPeople(body, ctl, d.p, tabBar); return; }
    if (d.tab === 'team') {
      const t = d.t; const k = t.kpis; sub(t.scope_label);
      const TONE = { Active: 'green', 'On call': 'blue', 'On field visit': 'teal', 'In meeting': 'purple', 'On break': 'amber', 'Logged out': 'slate', 'Not checked in': 'slate', Absent: 'red', 'On leave': 'amber', 'Week off': 'slate', Inactive: 'red' };
      const hm = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '—');
      const tm = (ms) => (ms ? new Date(Number(ms)).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
      const fStatus = st.teamStatus || '';
      let rows = t.items.filter((r) => !fStatus || (fStatus === 'away' ? ['Absent', 'Not checked in'].includes(r.status) : fStatus === 'leave' ? ['On leave', 'Week off'].includes(r.status) : r.status === fStatus));
      if (st.kgo === 'sort:calls') rows = rows.slice().sort((a, b) => (b.calls_today || 0) - (a.calls_today || 0));
      if (st.kgo === 'sort:pending') rows = rows.slice().sort((a, b) => ((b.pending && b.pending.total) || 0) - ((a.pending && a.pending.total) || 0));
      const chips = (r) => (r.outcomes.length ? r.outcomes.slice(0, 3).map((o) => `<span class="shx-chip" title="${esc(o.label)}">${esc(o.label)} <b>${num(o.count)}</b></span>`).join('') + (r.outcomes.length > 3 ? `<span class="shx-chip" title="${esc(r.outcomes.slice(3).map((o) => `${o.label}: ${o.count}`).join(', '))}">+${r.outcomes.length - 3}</span>` : '') : '<span class="she-muted">—</span>');
      const awayTile = k.absent === null ? ['slate', 'Not checked in', num(k.not_checked_in), 'shift time not set by HR'] : ['red', 'Absent', num(k.absent), `after ${esc(t.policy.shift_start)} + ${num(t.policy.grace_minutes)} min`];
      body.innerHTML = tabBar
        + `<p class="shx-live" role="status">Live · updated ${esc(tm(t.generated_at))} · refreshes every minute${t.policy.configured ? '' : ' · "Absent" and "Week off" appear once HR sets the shift time and weekly off (HRMS attendance policy).'}</p>`
        + kpis([['green', 'Active now', num(k.active), 'incl. on a call / meeting', 'Active'], ['blue', 'On a call', num(k.on_call), 'through the CRM dialler', 'On call'], ['teal', 'In the field', num(k.in_field), `${num(k.visits_done)} visits done today`, 'On field visit'], ['amber', 'On break', num(k.on_break), '', 'On break'], [...awayTile, 'away'], ['purple', 'On leave / week off', num(k.on_leave), '', 'leave'], ['teal', 'Calls today', num(k.calls_today), 'saved call outcomes', 'sort:calls'], ['red', 'Pending calls', num(k.pending_calls), 'callbacks · due · first calls', 'sort:pending']])
        + (k.unavailable_with_work ? `<p class="she-status she-status-warn">${num(k.unavailable_with_work)} people on leave or inactive still own open enquiries. ${typeof window.tpCan !== 'function' || window.tpCan('lead_assignment', 'E', 'A') !== false ? '<button type="button" class="she-link" id="shxGoAssign">Reassign them</button>' : 'Ask the Super Admin or Inside Sales to move their work.'}</p>` : '')
        + `<form class="card she-filters" id="shxFilters" role="search"><label>Show<select id="shx_status"><option value="">Everyone</option>${[['Active', 'Active'], ['On call', 'On a call'], ['On field visit', 'In the field'], ['On break', 'On break'], ['In meeting', 'In meeting'], ['away', 'Absent / not checked in'], ['leave', 'On leave / week off'], ['Logged out', 'Logged out']].map(([v, l]) => `<option value="${v}" ${fStatus === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></form>`
        + `<section class="card she-list">${rows.length ? table(['Name', 'Status now', 'Login', 'Logout', 'Breaks', 'Working', 'Field visits', 'Calls today', 'By outcome', 'Pending calls', 'Last call', ...(rows.some((x) => x.last_location) ? ['Last location'] : [])], rows.map((r) => `<tr>
            <th scope="row">${esc(r.name)}<div class="she-muted">${esc(r.role)} · ${esc(r.branch)}</div>${r.role === 'Sales Engineer' && window.seDayPlan ? `<button type="button" class="she-link" data-dayplan="${esc(r.id)}" data-name="${esc(r.name)}">Today's plan</button>` : ''}</th>
            <td>${pill(r.status, TONE[r.status] || 'slate')}${r.status_detail ? `<div class="she-muted${/over/.test(r.status_detail) ? ' shx-bad' : ''}">${esc(r.status_detail)}</div>` : ''}</td>
            <td>${esc(tm(r.login))}</td><td>${esc(tm(r.logout))}</td>
            <td>${r.breaks ? `${num(r.breaks)} · ${num(r.break_minutes)} min${r.breaks_over ? `<div class="shx-bad">${num(r.breaks_over)} over limit</div>` : ''}` : '—'}</td>
            <td>${esc(hm(r.working_minutes))}</td>
            <td>${r.visits.planned || r.visits.done ? `<b>${num(r.visits.done)}</b> / ${num(r.visits.planned)}<div class="she-muted">${num(r.visits.minutes)} min${r.visits.gps ? ` · ${num(r.visits.gps)} GPS` : ''}</div>` : '—'}</td>
            <td><b>${num(r.calls_today)}</b>${r.reach_pct !== null ? `<div class="she-muted">${num(r.reach_pct)}% reached</div>` : ''}</td>
            <td class="shx-wrap">${chips(r)}</td>
            <td title="Callbacks due ${r.pending.callbacks} · follow-up calls due ${r.pending.due_calls} · first calls ${r.pending.first_calls}">${r.pending.total ? `<b class="${r.pending.total ? 'shx-bad' : ''}">${num(r.pending.total)}</b><div class="she-muted">${num(r.pending.callbacks)} cb · ${num(r.pending.due_calls)} due · ${num(r.pending.first_calls)} new</div>` : '0'}</td>
            <td>${esc(r.last_call ? fmtTime(r.last_call) : '—')}</td>${rows.some((x) => x.last_location) ? `<td>${r.last_location ? `<a href="https://www.google.com/maps?q=${encodeURIComponent(r.last_location.lat + ',' + r.last_location.lng)}" target="_blank" rel="noopener noreferrer">Map</a><div class="she-muted">${esc(fmtTime(r.last_location.recorded_at))}</div>` : '—'}</td>` : ''}</tr>`)) : empty('Nobody matches this filter.')}</section>`;
      body.querySelectorAll('[data-dayplan]').forEach((b) => { b.onclick = () => window.seDayPlan.openMember(b.dataset.dayplan, b.dataset.name); });
      document.getElementById('shxGoAssign')?.addEventListener('click', () => window.shxOpen('assign', { unavailable: true }));
      document.getElementById('shx_status').onchange = (e) => { st.teamStatus = e.target.value; st.kgo = e.target.value || ''; render(); };
      body.querySelectorAll('[data-kgo]').forEach((c) => {
        const go = () => { const g = c.dataset.kgo; const off = st.kgo === g; st.kgo = off ? '' : g; st.teamStatus = off || g.startsWith('sort:') ? '' : g; render(); document.querySelector('#shxBody .she-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
        c.addEventListener('click', go); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
      // Live refresh while this tab is on screen.
      clearInterval(window.__shxTeamTimer);
      window.__shxTeamTimer = setInterval(() => { const v = document.getElementById('view-shx'); if (key === 'workforce' && (st.tab || 'team') === 'team' && v && v.classList.contains('active') && !document.hidden) load(); else clearInterval(window.__shxTeamTimer); }, 60000);
    } else if (d.tab === 'targets') {
      const t = d.t; sub(t.scope_label);
      ctl.innerHTML = `<label class="she-ctl"><span class="sr-only">Month</span><input type="month" id="shxMonth" value="${esc(t.month)}"></label>`;
      const k = t.kpis;
      body.innerHTML = tabBar + kpis([['blue', 'Target', k.target ? lakh(k.target) : 'Not set', t.targets_set ? `${num(t.targets_set)} people have a target` : 'monthly targets not set yet'], ['green', 'Achievement', lakh(k.achievement), 'orders won this month'], ['amber', 'Completion', k.completion_pct === null ? '—' : `${k.completion_pct}%`, 'of the target'], ['purple', 'Orders Won', num(k.orders_won), ''], ['teal', 'Avg. Conversion', k.avg_conversion_pct === null ? '—' : `${k.avg_conversion_pct}%`, 'orders / enquiries']])
        + `<section class="card she-list">${t.items.length ? table(['Sales Engineer', 'Branch', 'Target', 'Achievement', 'Completion', 'Orders Won', 'Conversion'], t.items.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${esc(r.branch)}</td><td class="shx-num">${r.target ? inr(r.target) : '<span class="she-muted">Not set</span>'}</td><td class="shx-num">${inr(r.achievement)}</td><td>${r.completion_pct === null ? '<span class="she-muted">—</span>' : `<span class="shx-bar"><span style="width:${Math.min(100, r.completion_pct)}%"></span></span> ${r.completion_pct}%`}</td><td>${num(r.orders_won)}</td><td>${r.conversion_pct === null ? '—' : `${r.conversion_pct}%`}</td></tr>`)) : empty('No Sales Engineers in your area.')}
          <p class="she-muted shx-note">Targets are set by management (Set targets on the team tracker). Where no target is set, completion is not shown.</p></section>`;
      document.getElementById('shxMonth').onchange = (e) => { st.month = e.target.value; load(); };
    } else {
      sub(null); ctl.innerHTML = periodSelect();
      const rows = (d.rows || []).filter((x) => (!st.assigned || String(x.user_id) === String(st.assigned)) && (!st.search || [x.employee_name, x.category, x.notes].filter(Boolean).join(' ').toLowerCase().includes(String(st.search).toLowerCase())));
      const sum = (f) => rows.filter(f).reduce((s, x) => s + (Number(x.amount) || 0), 0);
      // Company approval policy (20 Nov 2026 fix): when only the Super Admin decides, other roles recommend instead of
      // seeing Approve / Reject buttons that the server refuses (services/approval-policy.js).
      const canDecide = !(d.policy && d.policy.mode === 'super_admin') || ((me() || {}).tier === 'super_admin');
      body.innerHTML = tabBar + kpis([['blue', 'Claimed', inr(sum(() => true)), `${num(rows.length)} claims`], ['amber', 'Pending', inr(sum((x) => x.status === 'pending')), 'waiting for a decision'], ['green', 'Approved', inr(sum((x) => x.status === 'approved')), ''], ['red', 'Rejected', inr(sum((x) => x.status === 'rejected')), '']])
        + filters(sel('assigned', 'Employee', d.team, 'All Employees', (x) => [x.id, x.name]) + sel('status', 'Status', ['pending', 'approved', 'rejected'], 'All Status', (x) => [x, x[0].toUpperCase() + x.slice(1)]))
        + `<section class="card she-list">${rows.length ? table(['Date', 'Employee', 'Type', 'Amount', 'Notes', 'Status', 'Action'], rows.map((x) => `<tr><td>${esc(fmtIso(x.visit_date))}</td><th scope="row">${esc(x.employee_name || '—')}</th><td>${esc(x.category || '—')}</td><td class="shx-num">${inr(x.amount)}</td><td class="shx-wrap">${esc(x.notes || '—')}</td><td>${pill(String(x.status || '').replace(/^\w/, (c) => c.toUpperCase()), tone(x.status))}</td>
          <td>${x.status !== 'pending' || Number(x.user_id) === Number((me() || {}).id) ? '<span class="she-muted">—</span>'
            : canDecide ? `<button type="button" class="she-btn-view" data-exp="${esc(x.id)}" data-st="approved">Approve</button> <button type="button" class="she-btn-view shx-bad" data-exp="${esc(x.id)}" data-st="rejected">Reject</button>`
              : `<button type="button" class="she-btn-view" data-exp-rec="${esc(x.id)}" data-rec="approve" title="Your recommendation goes to the Super Admin">Recommend</button> <button type="button" class="she-btn-view shx-bad" data-exp-rec="${esc(x.id)}" data-rec="reject" title="Your recommendation goes to the Super Admin">Recommend reject</button>`}</td></tr>`)) : empty('No expense claims in this period.')}
          ${!canDecide && rows.some((x) => x.status === 'pending') ? '<p class="she-muted shx-note">Only the Super Admin approves expense claims. Your recommendation is shown to the Super Admin with the claim.</p>' : ''}</section>`;
      bindFilters(['assigned', 'status']);
      body.querySelectorAll('[data-exp-rec]').forEach((b) => b.addEventListener('click', async () => {
        const remarks = (window.prompt(b.dataset.rec === 'approve' ? 'Why should the Super Admin approve this claim?' : 'Why should the Super Admin reject this claim?', '') || '').trim();
        if (remarks.length < 5) { msg('Write a few words for the Super Admin (at least 5 characters).', 'warn'); return; }
        try { await api('/approvals/recommend', { method: 'POST', body: { type: 'expense', id: b.dataset.expRec, recommendation: b.dataset.rec, remarks } }); if (typeof toast === 'function') toast('Recommendation sent to the Super Admin', 'ok'); msg('Sent. The Super Admin gives the final decision.', 'ok'); } catch (e) { msg(e.message || 'Could not send the recommendation.', 'error'); }
      }));
      body.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', async () => {
        let notes = '';
        if (b.dataset.st === 'rejected') { notes = window.prompt('Reason for rejecting this expense:', '') || ''; if (!notes.trim()) { msg('A reason is needed to reject an expense.', 'warn'); return; } }
        try { await api(`/expenses/${encodeURIComponent(b.dataset.exp)}/status`, { method: 'PATCH', body: { status: b.dataset.st, notes } }); if (typeof toast === 'function') toast(`Expense ${b.dataset.st}`, 'ok'); load(); } catch (e) { msg(e.message || 'Could not update the expense.', 'error'); }
      }));
    }
    body.querySelectorAll('[data-wf]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.wf === 'attendance') { goView('attendance'); return; } st.tab = b.dataset.wf; st.page = 1; data = null; load(); }));
  }

  // 4 Dec 2026 (owner's testing sheet): service, AMC and spares of the area - read-only (services/state-service-view.js).
  function renderService(body, ctl, d) {
    sub(d.scope_label);
    ctl.innerHTML = `<label class="she-ctl"><span class="sr-only">Search</span><input type="search" id="shxSvcSearch" placeholder="Search customer, engineer, number" value="${esc(st.search || '')}"></label>`;
    const k = d.kpis; const tab = d.tab;
    const tiles = [['complaints', 'Open complaints', num(k.open_complaints), `${num(k.overdue_complaints)} past the deadline · ${num(k.escalated)} escalated`, 'complaints:open'],
      ['quotations', 'AMC contracts', num(k.active_amc), `${num(k.expiring_amc)} expiring in 30 days`, 'amc:open'],
      ['visits', 'Service visits due', num(k.visits_due), `${num(k.visits_overdue)} overdue`, 'visits:'],
      ['orders', 'Spare requests waiting', num(k.spares_pending), 'waiting for a decision', 'spares:attention']];
    const T = { complaints: ['Complaints', d.counts.complaints], amc: ['AMC', d.counts.amc], visits: ['Service visits', d.counts.visits], spares: ['Spare requests', d.counts.spares] };
    const pillS = (s) => { const l = String(s || '').toLowerCase(); return pill(s || '—', /resolv|closed|complet|dispatch|active$/.test(l) ? 'green' : /expired|reject|overdue/.test(l) ? 'red' : /pending|expiring|open|new|assigned/.test(l) ? 'amber' : 'slate'); };
    const fmtD = (v) => (v ? esc(fmtIso(String(v).slice(0, 10))) : '—');
    const tbl = {
      complaints: () => table(['No.', 'Customer', 'City', 'Product', 'Priority', 'Engineer', 'Visit', 'Status'], d.items.map((c) => `<tr${c.overdue ? ' class="shx-sup-overdue"' : ''}><td>${esc(c.id)}</td><th scope="row">${esc(c.customer)}</th><td>${esc(c.city || '—')}</td><td>${esc(c.product || '—')}</td><td>${esc(c.priority || '—')}</td><td>${esc(c.engineer)}</td><td>${fmtD(c.visit_date)}</td><td>${pillS(c.status)}${c.overdue ? ` ${pill('Past deadline', 'red')}` : ''}${c.escalated && c.open ? ` ${pill('Escalated', 'amber')}` : ''}</td></tr>`)),
      amc: () => table(['AMC', 'Customer', 'Machine', 'Start', 'Expiry', 'Value', 'Renewal', 'Status'], d.items.map((a) => `<tr><td>${esc(a.id)}</td><th scope="row">${a.lead_id ? leadLink(a.lead_id, a.customer || a.lead_id) : esc(a.customer)}</th><td>${esc(a.machine || '—')}</td><td>${fmtD(a.start)}</td><td>${fmtD(a.expiry)}</td><td class="shx-num">${a.value ? `₹${esc(Number(a.value).toLocaleString('en-IN'))}` : '—'}</td><td>${esc(a.renewal || '—')}</td><td>${pillS(a.status)}</td></tr>`)),
      visits: () => table(['Visit', 'Date', 'Customer', 'Machine', 'For', 'Engineer', 'Status'], d.items.map((v) => `<tr${v.overdue ? ' class="shx-sup-overdue"' : ''}><td>${esc(v.id)}</td><td>${fmtD(v.date)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><th scope="row">${esc(v.customer || '—')}</th><td>${esc(v.machine || '—')}</td><td>${esc(v.kind)}</td><td>${esc(v.engineer)}</td><td>${pillS(v.status)}</td></tr>`)),
      spares: () => table(['Request', 'Part', 'Qty', 'Requested by', 'Complaint', 'Raised', 'Decided by', 'Status'], d.items.map((s) => `<tr><td>${esc(s.id)}</td><th scope="row">${esc(s.part)}</th><td class="shx-num">${esc(s.qty)}</td><td>${esc(s.requested_by || '—')}</td><td>${esc(s.complaint || '—')}</td><td>${esc(fmtTime(s.created_at))}</td><td>${esc(s.decided_by || '—')}</td><td>${pillS(s.status)}</td></tr>`)),
    };
    body.innerHTML = `${kpis(tiles)}<section class="card she-list"><div class="she-tabs" role="tablist">${Object.entries(T).map(([k2, [l, n]]) => `<button type="button" role="tab" class="she-tab ${tab === k2 ? 'active' : ''}" aria-selected="${tab === k2}" data-svctab="${k2}">${l} <span class="she-muted">${num(n)}</span></button>`).join('')}
      <span class="qrv-gap"></span>${[['', 'All'], ['open', 'Open'], ['attention', 'Needs attention']].map(([k2, l]) => `<button type="button" class="she-tab ${String(st.status || '') === k2 ? 'active' : ''}" data-svcst="${k2}">${l}</button>`).join('')}</div>
      ${d.items.length ? tbl[tab]() : empty('Nothing here for your area.')}${d.total > d.items.length ? `<p class="she-muted">First ${num(d.items.length)} of ${num(d.total)} shown - search to narrow.</p>` : ''}
      <p class="she-muted">View only. The Service Manager, Service Coordinator and AMC Coordinator act on these; use Supervision to send them a remark or a problem report.</p></section>`;
    body.querySelectorAll('[data-svctab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.svctab; st.status = ''; st.kgo = ''; load(); }));
    body.querySelectorAll('[data-svcst]').forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.svcst; st.kgo = ''; load(); }));
    body.querySelectorAll('[data-kgo]').forEach((c) => { const go = () => { const [t2, s2] = c.dataset.kgo.split(':'); st.tab = t2; st.status = s2 || ''; st.kgo = c.dataset.kgo; load(); }; c.addEventListener('click', go); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); });
    const sb = document.getElementById('shxSvcSearch'); if (sb) { let tmr; sb.oninput = () => { clearTimeout(tmr); tmr = setTimeout(() => { st.search = sb.value.trim(); load(); }, 350); }; }
    bindCommon(body);
  }

  function renderReports(body, ctl, d) {
    sub(d.scope_label); ctl.innerHTML = periodSelect();
    // 4 Dec 2026 (owner's testing sheet): "View all reports" on top - every report on one page - and one Excel workbook.
    const xlsxUrl = () => { const r = range(); return `/api/state-head/lists/reports-all.xlsx?${new URLSearchParams({ from: r.from, to: r.to })}`; };
    const allBar = `<section class="card shx-allrep"><div><b>All reports in one place</b><p class="she-muted">See every report below each other, or download them as one Excel workbook (a Summary sheet, then one sheet per report).</p></div><div class="shx-allrep-acts"><button type="button" class="btn btn-secondary" id="shxAllView">View all reports</button><a class="btn btn-primary she-btn-primary" id="shxAllXlsx" href="${esc(xlsxUrl())}" download>Download all (Excel)</a></div></section>`;
    const cell = (c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td class="${typeof c === 'number' ? 'shx-num' : ''}">${esc(typeof c === 'number' && c >= 1000 ? c.toLocaleString('en-IN') : c)}</td>`);
    if (st.key === 'all') {
      body.innerHTML = `<section class="card she-list"><div class="shx-rhead"><button type="button" class="btn btn-ghost she-clear" id="shxRBack">← Reports list</button><h2>All reports</h2><span class="she-muted">${esc(fmtIso(d.period.from))} - ${esc(fmtIso(d.period.to))}</span><a class="btn btn-primary she-btn-primary" href="${esc(xlsxUrl())}" download>Download all (Excel)</a></div>
        <nav class="shx-allrep-toc" aria-label="Reports on this page">${d.all.map((r) => `<a href="#shxRep-${esc(r.key)}">${esc(r.title)}</a>`).join('')}</nav></section>
        ${d.all.map((r) => `<section class="card she-list shx-allrep-one" id="shxRep-${esc(r.key)}" aria-labelledby="shxRepT-${esc(r.key)}"><div class="shx-rhead"><h3 id="shxRepT-${esc(r.key)}">${esc(r.title)}</h3><span class="she-muted">${esc(r.desc || '')}</span><button type="button" class="btn btn-ghost" data-report="${esc(r.key)}">Open</button></div>${r.rows.length ? table(r.columns.map(esc), r.rows.map((row) => `<tr>${row.map(cell).join('')}</tr>`)) : empty('No data for this period.')}</section>`).join('')}`;
      document.getElementById('shxRBack').onclick = () => { st.key = ''; load(); };
      body.querySelectorAll('.shx-allrep-toc a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); const t = document.getElementById(a.getAttribute('href').slice(1)); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    } else if (!st.key) {
      body.innerHTML = `${allBar}<div class="shx-quick"><button type="button" class="btn btn-secondary" data-shx-open="history">Activity history</button><button type="button" class="btn btn-secondary" data-shx-open="documents">Documents</button><button type="button" class="btn btn-secondary" data-shx-open="escalations">Escalations</button></div><section class="card shx-reports"><ul>${d.reports.map((r, i) => `<li><span class="shx-r-ic shx-r-${i}"></span><div><b>${esc(r.title)}</b><p class="she-muted">${esc(r.desc)}</p></div><button type="button" class="she-btn-view" data-report="${esc(r.key)}">View Report</button></li>`).join('')}</ul></section>`;
    } else {
      const csv = () => [d.columns, ...d.rows].map((row) => row.map((c) => { const s = String(c == null ? '' : c); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; }).join(',')).join('\n');
      body.innerHTML = `<section class="card she-list"><div class="shx-rhead"><button type="button" class="btn btn-ghost she-clear" id="shxRBack">← All reports</button><h2>${esc(d.report.title)}</h2><span class="she-muted">${esc(fmtIso(d.period.from))} - ${esc(fmtIso(d.period.to))}</span><button type="button" class="btn btn-primary she-btn-primary" id="shxCsv">Download CSV</button></div>
        ${d.rows.length ? table(d.columns.map(esc), d.rows.map((row) => `<tr>${row.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td class="${typeof c === 'number' ? 'shx-num' : ''}">${esc(typeof c === 'number' && c >= 1000 ? c.toLocaleString('en-IN') : c)}</td>`)).join('')}</tr>`)) : empty('No data for this period.')}</section>`;
      document.getElementById('shxRBack').onclick = () => { st.key = ''; load(); };
      document.getElementById('shxCsv').insertAdjacentHTML('afterend', '<button type="button" class="btn btn-secondary" id="shxAllView2">View all reports</button>');
      document.getElementById('shxAllView2').onclick = () => { st.key = 'all'; load(); };
      document.getElementById('shxCsv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = `${d.report.key}-report-${d.period.from}-to-${d.period.to}.csv`; document.body.appendChild(a); a.click(); a.remove(); };
    }
    body.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', () => { st.key = b.dataset.report; load(); }));
    const av = document.getElementById('shxAllView'); if (av) av.onclick = () => { st.key = 'all'; load(); };
    body.querySelectorAll('[data-shx-open]').forEach((b) => b.addEventListener('click', () => window.shxOpen(b.dataset.shxOpen)));
  }

  async function openLead(id) {
    if (typeof cache !== 'undefined' && cache) {
      cache.leads = cache.leads || [];
      if (!cache.leads.some((l) => l.id === id)) { try { const l = await api(`/leads/${encodeURIComponent(id)}`); if (l && l.id) cache.leads.push(l); } catch (_) { msg(`Could not open ${id}.`, 'warn'); return; } }
    }
    if (typeof window.openLeadActions === 'function') window.openLeadActions(id);
  }
})();
