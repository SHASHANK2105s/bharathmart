/* Dealer / Distributor portal (spec 2.18; rebuilt 4 Dec 2026; redesigned 12 Dec 2026 to the owner's "Dealer Panel –
 * Complete View" reference). For dealer logins only: one screen (#view-dealerportal) whose 13 sections are the navy
 * sidebar menu (sh-nav-ui.js DEALER_MENU): Dashboard, New Enquiry, My Enquiries, My Customers, Quotations, Orders &
 * Dispatch, Service Requests, Spare Parts, Product Catalogue, Documents, Reports, Notifications & Announcements, My
 * Profile. All data comes from /api/dealer-portal (scoped to the dealer's own dealership on the server; every id is
 * re-checked there) and the dealer's own /api/notifications. No internal cost, margin, discount authority, internal
 * note or other dealer's record is ever sent to this screen. Other roles see no change. Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isDealer = () => { const u = me(); return !!u && ['dealer', 'dealer_partner'].includes(u.tier); };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => (v == null ? '—' : `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`);
  const fmtDay = (v) => { if (!v) return '—'; const d = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const fmtTime = (v) => { if (!v) return '—'; const d = new Date(Number(v)); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const P = {
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>', truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', check: '<path d="M20 6 9 17l-5-5"/>', box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>', grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>', trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>', download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  };
  const icon = (n, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  // Section keys stay as before (bookmarks, tests and other screens call dealerPortalOpen with them).
  const TABS = [['dashboard', 'Dashboard'], ['register', 'New Enquiry'], ['enquiries', 'My Enquiries'], ['customers', 'My Customers'], ['quotations', 'Quotations'], ['orders', 'Orders & Dispatch'],
    ['service', 'Service Requests'], ['spares', 'Spare Parts Requests'], ['catalogue', 'Product Catalogue'], ['documents', 'Documents'], ['reports', 'Reports'], ['notifications', 'Notifications & Announcements'], ['profile', 'My Profile']];
  // Older keys that now live inside a section.
  const ALIAS = { leads: 'enquiries', dispatch: 'orders', announcements: 'notifications' };
  const SUB_OF = { dispatch: 'dispatch', announcements: 'announcements' };
  const HEAD = {
    register: ['Register New Enquiry', 'Enter your customer\'s details. Technopac checks it and assigns a Sales Engineer automatically.'],
    enquiries: ['My Enquiries', 'Every enquiry your dealership registered, with its current stage.'],
    customers: ['My Customers', 'Customers from your enquiries and orders.'],
    quotations: ['My Quotations', 'Quotations Technopac has sent to your customers. Prices and terms are set by Technopac.'],
    orders: ['Orders & Dispatch', 'Confirmed orders of your customers, production and delivery.'],
    service: ['Service Requests', 'Installation, breakdown and maintenance requests for your customers.'],
    spares: ['Spare Parts Requests', 'Spare parts requested for your customers\' machines.'],
    catalogue: ['Product Catalogue', 'Machines you can offer, with their key features.'],
    documents: ['Documents', 'Quotations, order and dispatch papers, service reports and brochures.'],
    reports: ['Reports', 'Reports on your own enquiries, quotations, orders and service requests.'],
    notifications: ['Notifications & Announcements', 'Updates on your records and news from Technopac.'],
    profile: ['My Profile', 'Your dealership details.'],
  };
  const STAGE_TONE = { submitted: 'blue', duplicate_check: 'amber', assigned: 'amber', qualified: 'amber', quotation_shared: 'purple', converted: 'green', lost: 'late', on_hold: 'hold', linked: 'green', not_accepted: 'late',
    sent: 'amber', viewed: 'amber', accepted: 'green', won: 'green', rejected: 'late', expired: 'slate', revised: 'blue', not_ready: 'slate', ready: 'teal', scheduled: 'blue', in_transit: 'purple', delivered: 'green',
    under_review: 'amber', engineer_assigned: 'blue', visit_scheduled: 'blue', in_progress: 'blue', awaiting_parts: 'amber', resolved: 'green', closed: 'slate', stock_checked: 'blue', quoted: 'purple', approved: 'green', dispatched: 'purple',
    confirmed: 'blue', production: 'blue' };
  const pill = (key, label) => `<span class="dlr-pill dlr-p-${STAGE_TONE[key] || 'slate'}">${esc(label || key)}</span>`;
  const KINDS = {
    enquiry: [['update_request', 'Ask for an update'], ['additional_info', 'Add information'], ['correction', 'Request a correction'], ['message', 'Message']],
    customer: [['additional_info', 'Add information'], ['correction', 'Request a correction'], ['message', 'Message']],
    quotation: [['revision', 'Ask for a revision'], ['feedback', 'Customer feedback'], ['clarification', 'Ask a question'], ['message', 'Message']],
    order: [['update_request', 'Ask for an update'], ['clarification', 'Ask a question'], ['change_request', 'Request a change'], ['delivery_issue', 'Report a delivery issue'], ['message', 'Message']],
    service: [['additional_info', 'Add information'], ['feedback', 'Feedback'], ['reopen', 'Reopen the request'], ['message', 'Message']],
    spare: [['update_request', 'Ask for an update'], ['message', 'Message']],
  };
  const ISSUES = { installation: 'Installation', breakdown: 'Breakdown', maintenance: 'Maintenance', technical: 'Technical issue', spares: 'Spare parts requirement', warranty: 'Warranty claim', delivery: 'Delivery issue', other: 'Other' };
  const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
    'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'];

  let st = { tab: 'dashboard', period: 'all', from: '', to: '', q: {}, detail: null, regDup: null };
  let cache = {}; let reqSeq = 0;

  function view() {
    let v = document.getElementById('view-dealerportal');
    if (!v) {
      const host = document.getElementById('view-dashboard')?.parentNode || document.querySelector('main');
      if (!host) return null;
      v = document.createElement('section'); v.className = 'view'; v.id = 'view-dealerportal'; host.appendChild(v);
    }
    if (!document.getElementById('dlrRoot')) v.innerHTML = '<div class="dlr-root dlr2" id="dlrRoot"></div>';
    return v;
  }
  function setTab(tab, filter) {
    st.tab = ALIAS[tab] || tab; st.q = { ...(filter || {}) }; if (SUB_OF[tab]) st.q.sub = SUB_OF[tab];
    if (!TABS.some(([k]) => k === st.tab)) st.tab = 'dashboard';
    st.detail = null; st.regDup = null;
  }
  function open(tab, filter) {
    const v = view(); if (!v) return;
    if (tab) setTab(tab, filter);
    document.querySelectorAll('.view').forEach((x) => x.classList.remove('active'));
    v.classList.add('active'); window.scrollTo(0, 0);
    document.querySelectorAll('#navList .nav-item').forEach((b) => b.classList.remove('active'));
    shell(); render(); navCue();
  }
  // 23 Dec 2026 (NEW-DEF-03): on a phone the bottom bar scrolls sideways; its right-edge fade shows until the end is reached.
  function navCue() {
    const n = document.getElementById('shdNav'); if (!n || !document.body.classList.contains('dlr-nav')) return;
    const upd = () => n.classList.toggle('dlr-nav-end', n.scrollLeft + n.clientWidth >= n.scrollWidth - 4);
    if (!n.dataset.dlrCue) { n.dataset.dlrCue = '1'; n.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); }
    upd();
  }
  window.dealerPortalOpen = open;
  window.dealerPortalCurrent = () => st.tab;
  function shell() {
    const r = document.getElementById('dlrRoot'); if (!r || r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `<header class="dlr-head"><div class="dlr-head-t"><h1 id="dlrTitle">Dashboard</h1><p class="dlr-sub" id="dlrSub"></p></div><div class="dlr-head-ctl" id="dlrHeadCtl"></div></header>
      <div id="dlrStatus" role="status" aria-live="polite"></div>
      <section class="dlr-pane" id="dlrPane" aria-live="polite"></section>`;
  }
  function go(tab, filter) { setTab(tab, filter); render(); window.scrollTo(0, 0); }
  function say(t, tone) { const el = document.getElementById('dlrStatus'); if (el) { el.className = t ? `prod-status prod-status-${tone || 'info'}` : ''; el.textContent = t || ''; } }
  // 12 Dec 2026: the dealership's own switches, only to hide buttons; the server enforces every one of them.
  const myPerms = async () => { if (!cache.perms || Date.now() - cache.perms.at > 30000) { try { cache.perms = { at: Date.now(), p: (await api('/dealer-portal/permissions')).perms || {} }; } catch (_) { cache.perms = { at: Date.now(), p: {} }; } } return cache.perms.p; };
  const toastOk = (m) => { if (typeof toast === 'function') toast(m, 'ok'); else say(m, 'ok'); };
  // The sidebar highlights the open section (sh-nav-ui.js builds it; the portal changes sections without changing view).
  function navSync() {
    document.querySelectorAll('#shdNav [data-shd-view^="dealerportal"]').forEach((b) => {
      const on = b.dataset.shdView === `dealerportal>${st.tab}`;
      b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      if (b.dataset.shdView === 'dealerportal>notifications') { let n = b.querySelector('.dlr-nav-n'); const c = Number(cache.unread) || 0; if (c && !n) { n = document.createElement('span'); n.className = 'dlr-nav-n'; b.appendChild(n); } if (n) { n.textContent = c; n.hidden = !c; } }
    });
    const root = document.getElementById('dlrRoot'); if (root) root.dataset.section = st.tab;
  }
  function header() {
    const t = document.getElementById('dlrTitle'); const s = document.getElementById('dlrSub'); const c = document.getElementById('dlrHeadCtl'); if (!t) return;
    const h = HEAD[st.tab];
    if (h) { t.textContent = h[0]; s.textContent = h[1]; }
    const btn = (id, label) => `<button type="button" class="dlr-btn dlr-btn-primary" id="${id}">${icon('plus', 16)} ${esc(label)}</button>`;
    c.innerHTML = st.detail ? '' : st.tab === 'service' ? (st.q.newService ? '' : btn('dlrNewSvc', 'Raise Service Request')) : st.tab === 'spares' ? (st.q.newSpare ? '' : btn('dlrNewSpare', 'Request Spare Parts'))
      : ['dashboard', 'enquiries', 'customers', 'catalogue'].includes(st.tab) ? btn('dlrNewLead', 'Register New Enquiry') : '';
    c.querySelector('#dlrNewLead')?.addEventListener('click', () => go('register'));
    c.querySelector('#dlrNewSvc')?.addEventListener('click', () => { st.q.newService = 1; render(); });
    c.querySelector('#dlrNewSpare')?.addEventListener('click', () => { st.q.newSpare = 1; render(); });
  }
  async function render() {
    navSync(); say(''); header();
    const pane = document.getElementById('dlrPane'); if (!pane) return;
    const seq = ++reqSeq;
    pane.innerHTML = '<div class="dlr-empty">Loading…</div>';
    try {
      api('/notifications/unread-count').then((r) => { cache.unread = r.unread; navSync(); bell(); }).catch(() => {});
      const html = st.detail ? await detailPane() : await (PANES[st.tab] || PANES.dashboard)();
      if (seq !== reqSeq) return;
      pane.innerHTML = `${html}<div class="prod-err" id="dlrErr" role="alert"></div>`;
      header(); wire(pane);
    } catch (e) {
      if (seq !== reqSeq) return;
      pane.innerHTML = `<div class="dlr-empty">${esc(e.message || 'Could not load this section.')}</div>`;
    }
  }
  // The header bell shows the dealer's own unread notifications and opens the Notifications section.
  function bell() {
    const n = Number(cache.unread) || 0; const b = document.getElementById('sldsHeaderNotifBadge');
    if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
    const u = document.getElementById('sldsUtilNotifCount'); if (u) u.textContent = n;
    const btnEl = document.getElementById('sldsNotifBtn'); if (btnEl) btnEl.title = n ? `${n} unread notification${n === 1 ? '' : 's'}` : 'No unread notifications';
  }
  document.addEventListener('click', (e) => {
    if (!isDealer() || !e.target.closest('#sldsNotifBtn')) return;
    e.preventDefault(); e.stopImmediatePropagation(); open('notifications');
  }, true);
  const err = (m) => { const e = document.getElementById('dlrErr'); if (e) e.textContent = m || ''; if (m) e.scrollIntoView({ block: 'nearest' }); };
  const field = (label, html, cls) => `<label class="dlr-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows, empty) => (rows.length ? `<div class="dlr-table-wrap"><table class="dlr-table"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="dlr-empty">${esc(empty)}</div>`);
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  // The dashboard keeps its own period; lists show all time unless a dashboard card (or the list's own control) narrows them.
  const periodQ = (dash) => { const p = dash ? { period: st.period, from: st.from, to: st.to } : { period: st.q.period || 'all', from: st.q.from || '', to: st.q.to || '' }; return { period: p.period, from: p.period === 'custom' ? p.from : '', to: p.period === 'custom' ? p.to : '' }; };
  function toolbar(opts = {}) {
    const statuses = opts.statuses || null;
    return `<div class="dlr-tools"><label class="dlr-search">${icon('search', 15)}<input type="search" id="dlrSearch" placeholder="${esc(opts.placeholder || 'Search')}" value="${esc(st.q.search || '')}" aria-label="Search"></label>
      ${statuses ? `<label class="dlr-f dlr-inline"><select id="dlrFilter" data-key="${opts.key || 'status'}" aria-label="Status"><option value="">${esc(opts.allLabel || 'All statuses')}</option>${statuses.map(([k, l]) => `<option value="${k}" ${String(st.q[opts.key || 'status'] || '') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
      ${opts.period ? periodCtl(false) : ''}</div>`;
  }
  function periodCtl(dash) {
    const cur = dash ? { period: st.period, from: st.from, to: st.to } : { period: st.q.period || 'all', from: st.q.from || '', to: st.q.to || '' };
    return `<label class="dlr-f dlr-inline"><select id="dlrPeriod" data-dash="${dash ? 1 : 0}" aria-label="Period"><option value="today" ${cur.period === 'today' ? 'selected' : ''}>Today</option><option value="month" ${cur.period === 'month' ? 'selected' : ''}>This Month</option>
      <option value="90d" ${cur.period === '90d' ? 'selected' : ''}>Last 90 days</option><option value="all" ${cur.period === 'all' ? 'selected' : ''}>All time</option><option value="custom" ${cur.period === 'custom' ? 'selected' : ''}>Custom dates</option></select></label>
      ${cur.period === 'custom' ? `<label class="dlr-f dlr-inline"><span>From</span><input type="date" id="dlrFrom" value="${esc(cur.from)}"></label><label class="dlr-f dlr-inline"><span>To</span><input type="date" id="dlrTo" value="${esc(cur.to)}"></label>` : ''}`;
  }
  function pager(r) {
    const pages = Math.max(1, Math.ceil((r.total || 0) / (r.size || 25)));
    return `<div class="dlr-pager"><span>${num(r.total)} record${r.total === 1 ? '' : 's'}</span><span class="dlr-pages"><button type="button" class="dlr-pg" data-page="${r.page - 1}" ${r.page <= 1 ? 'disabled' : ''} aria-label="Previous page">‹</button>
      <span class="dlr-pgn">Page ${num(r.page)} of ${num(pages)}</span><button type="button" class="dlr-pg" data-page="${r.page + 1}" ${r.page >= pages ? 'disabled' : ''} aria-label="Next page">›</button></span></div>`;
  }
  const listQ = (extra = {}) => qs({ search: st.q.search, page: st.q.page, size: 25, ...extra });
  const openBtn = (type, id, label) => `<button type="button" class="dlr-link" data-open="${type}" data-id="${esc(id)}">${esc(label || id)}</button>`;
  const viewBtn = (type, id) => `<button type="button" class="dlr-act" data-open="${type}" data-id="${esc(id)}">View</button>`;
  // Summary tiles (dashboard, quotations, orders): icon, label, number, hint; a tile opens the matching filtered list.
  const tile = (c, tone, ic) => `<button type="button" class="dlr-kpi prod-kpi dlr-t-${tone}" data-card="${esc(c.key)}" data-tab="${esc(c.tab)}" data-filter='${esc(JSON.stringify(c.filter || {}))}'>
      <span class="dlr-kpi-ic">${icon(ic || 'file', 20)}</span><span class="dlr-kpi-b"><span class="dlr-kpi-l">${esc(c.label)}</span><span class="dlr-kpi-v">${num(c.value)}</span>${c.hint ? `<span class="dlr-kpi-f">${esc(c.hint)}</span>` : ''}</span></button>`;
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
  const subTabs = (list, cur) => `<div class="dlr-subtabs" role="tablist">${list.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === cur}" class="dlr-subtab${k === cur ? ' on' : ''}" data-sub="${k}">${esc(l)}</button>`).join('')}</div>`;
  const CHART_FILTER = { new: { stage: 'submitted' }, in_progress: { stage: 'in_progress' }, quotation: { stage: 'quotation_shared' }, order: { stage: 'converted' }, closed: { stage: 'closed' } };
  function donut(parts) {
    const total = parts.reduce((a, p) => a + p.value, 0); const R = 52; const C = 2 * Math.PI * R; let off = 0;
    const COL = { new: '#16a34a', in_progress: '#1d5fd1', quotation: '#f59e0b', order: '#7c3aed', closed: '#94a3b8' };
    const arcs = total ? parts.filter((p) => p.value).map((p) => { const len = (p.value / total) * C; const a = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${COL[p.key]}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(p.label)}: ${p.value}</title></circle>`; off += len; return a; }).join('') : `<circle cx="70" cy="70" r="${R}" fill="none" stroke="#e5e9f0" stroke-width="18"/>`;
    return `<div class="dlr-donut"><svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="Enquiry status: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}">${arcs}<text x="70" y="68" text-anchor="middle" class="dlr-donut-n">${num(total)}</text><text x="70" y="86" text-anchor="middle" class="dlr-donut-l">Enquiries</text></svg>
      <ul class="dlr-legend">${parts.map((p) => `<li><button type="button" class="dlr-legend-b" data-card="chart-${p.key}" data-tab="enquiries" data-filter='${esc(JSON.stringify(CHART_FILTER[p.key] || {}))}'><i style="background:${COL[p.key]}"></i>${esc(p.label)}<b>${num(p.value)}</b></button></li>`).join('')}</ul></div>`;
  }

  // 23 Dec 2026 (dealer brief E): who handles the enquiry - name, designation, state / branch, assignment status; the
  // official contact only when Technopac allows it for the dealership (the server leaves it out otherwise).
  function engineerCard(e) {
    const g = e.engineer;
    if (!g) return `<div class="dlr-rep dlr-eng" role="status"><span class="dlr-av">?</span><div><b>Awaiting Sales Engineer assignment</b><div class="dlr-muted">Technopac assigns an engineer who covers the customer's area. Your requests on this enquiry reach Technopac meanwhile.</div></div></div>`;
    const where = [g.branch, g.state].filter(Boolean).join(', ');
    const contact = [g.phone, g.email].filter(Boolean);
    return `<div class="dlr-rep dlr-eng"><span class="dlr-av">${esc(initials(g.name || 'TS'))}</span><div><b>${esc(g.label)}</b>${g.designation ? ` <span class="dlr-muted">· ${esc(g.designation)}</span>` : ''}
      ${where ? `<div class="dlr-muted">${esc(where)}</div>` : ''}<div class="dlr-muted">${pill('converted', g.status_label || 'Sales Engineer assigned')}${g.assigned_at ? ` since ${esc(fmtDay(g.assigned_at))}` : ''}</div>
      ${contact.length ? `<div class="dlr-line">${contact.map((x) => esc(x)).join(' · ')}</div>` : ''}
      <div class="dlr-muted">Quotation requests and messages on this enquiry go to this engineer.</div></div></div>`;
  }

  /* ------------------------------------------------------------------ sections */
  const PANES = {
    async dashboard() {
      const d = await api(`/dealer-portal/dashboard?${qs(periodQ(true))}`); cache.dash = d;
      document.getElementById('dlrTitle').textContent = `Welcome, ${d.dealer.name}`;
      document.getElementById('dlrSub').textContent = 'Register enquiries, track progress and raise service or spare requests.';
      const rep = d.dealer.representative;
      const TONES = { my_enquiries: ['blue', 'file'], in_progress: ['amber', 'clock'], quotations: ['purple', 'file'], orders: ['green', 'box'], service_open: ['red', 'tool'] };
      const quick = [['register', 'plus', 'Register New Enquiry', 'Add customer requirement and submit'], ['enquiries', 'file', 'Track My Enquiries', 'Check status, quotation and order progress'],
        ['service', 'tool', 'Raise Service Request', 'Request installation, service or spare parts'], ['catalogue', 'grid', 'Product Catalogue', 'View machines and key features']];
      return `<div class="dlr-tools dlr-tools-end">${periodCtl(true)}</div>
        <div class="dlr-kpis" aria-label="Summary">${(d.summary || []).map((c) => tile(c, TONES[c.key][0], TONES[c.key][1])).join('')}</div>
        <div class="dlr-dash-row">
          <div class="dlr-card"><div class="dlr-card-h"><h3>Enquiry Status</h3></div>${donut(d.chart || [])}</div>
          <div class="dlr-card dlr-card-wide"><div class="dlr-card-h"><h3>Recent Enquiries</h3><button type="button" class="dlr-link" data-go="enquiries">View All →</button></div>
            ${table(['Enquiry ID', 'Customer', 'Requirement', 'Stage'], d.recent_enquiries.map((e) => `<tr><td>${openBtn('enquiry', e.id)}</td><td>${esc(e.customer)}</td><td class="dlr-wrap">${esc(e.machine || e.product_category || '—')}</td><td>${pill(e.stage, e.stage_label)}</td></tr>`), 'Register your first enquiry to see it here.')}</div>
        </div>
        <div class="dlr-quick">${quick.map(([k, ic, t, s]) => `<button type="button" class="dlr-quick-b" data-go="${k}"><span class="dlr-quick-ic">${icon(ic, 22)}</span><b>${esc(t)}</b><span>${esc(s)}</span></button>`).join('')}</div>
        <div class="dlr-dash-row dlr-dash-3">
          <div class="dlr-card"><div class="dlr-card-h"><h3>Your Technopac Sales Engineer</h3></div>${rep ? `<div class="dlr-rep"><span class="dlr-av">${esc(initials(rep.name))}</span><div><b>${esc(rep.name)}</b><div class="dlr-muted">${esc(rep.phone || '')}${rep.phone && rep.email ? ' · ' : ''}${esc(rep.email || '')}</div></div></div>
            <p class="dlr-muted">New enquiries go to this engineer first when they cover the customer's area and are available; otherwise Technopac assigns the next eligible engineer.</p>` : '<p class="dlr-muted">Not assigned yet. Technopac assigns a Sales Engineer to every enquiry automatically.</p>'}</div>
          <div class="dlr-card"><div class="dlr-card-h"><h3>Recent Updates</h3><button type="button" class="dlr-link" data-go="notifications">All →</button></div>${d.notifications.length ? `<ul class="dlr-updates">${d.notifications.slice(0, 5).map((n) => `<li class="${n.status === 'read' ? '' : 'dlr-unread'}"><b>${esc(n.title || 'Update')}</b><span class="dlr-muted">${esc(fmtTime(n.sent_at))}</span></li>`).join('')}</ul>` : '<p class="dlr-muted">No updates yet.</p>'}</div>
          <div class="dlr-card"><div class="dlr-card-h"><h3>Announcements</h3></div>${d.announcements.length ? `<ul class="dlr-updates">${d.announcements.map((a) => `<li><b>${esc(a.title)}</b><span class="dlr-muted">${esc(fmtDay(a.published_at))}</span></li>`).join('')}</ul>` : '<p class="dlr-muted">No announcements.</p>'}</div>
        </div>`;
    },
    async register() {
      const p = cache.portal || (cache.portal = await api('/dealer-portal'));
      let cat = []; try { cat = (cache.cat || (cache.cat = await api('/dealer-portal/catalogue'))).rows.map((x) => x.name); } catch (_) { cat = []; }
      const machines = [...new Set([...cat, ...(p.products || [])])];
      const dup = st.regDup;
      const f = st.regForm || { state: p.dealer.state || '', product_category: st.q.product || '' };
      const inp = (id, label, type = 'text', req = false, max = 120, cls = '', ph = '') => field(`${label}${req ? ' <i class="dlr-req">*</i>' : ''}`, `<input type="${type}" id="rg_${id}" maxlength="${max}" ${req ? 'required' : ''} value="${esc(f[id] || '')}" placeholder="${esc(ph)}">`, cls);
      return `<form class="dlr-card dlr-form" id="dlrRegForm" novalidate>
        ${dup ? `<div class="prod-status prod-status-${['DUPLICATE_YOURS', 'DUPLICATE_SUBMISSION'].includes(dup.code) ? 'error' : 'warn'}" role="alert">${esc(dup.error)} ${['DUPLICATE_YOURS', 'DUPLICATE_SUBMISSION'].includes(dup.code) ? openBtn('enquiry', dup.your_enquiry, `Open ${dup.your_enquiry}`)
          : ['RETURNING_CUSTOMER', 'REPEAT_REASON_REQUIRED'].includes(dup.code) ? `${dup.previous_enquiry ? openBtn('enquiry', dup.previous_enquiry, `Open ${dup.previous_enquiry}`) : ''}${dup.reason_required || dup.code === 'REPEAT_REASON_REQUIRED' ? `<br><label>Why is this a separate requirement? <input id="rgRepeatReason" maxlength="300" placeholder="For example: second machine for a new plant" value="${esc(dup.repeat_reason || '')}"></label>` : ''}<br><button type="button" class="dlr-btn" id="rgNewReq">Register as a new requirement</button>`
          : '<br><button type="button" class="dlr-btn" id="rgConfirm">Send it for a Technopac check</button>'}</div>` : ''}
        <h3 class="dlr-form-h">Customer Details</h3><div class="dlr-grid2">${inp('name', 'Customer Name', 'text', true, 100)}${inp('company', 'Company Name (optional)', 'text', false)}${inp('phone', 'Phone Number', 'tel', true, 20, '', '10-digit mobile')}${inp('email', 'Email', 'email', false)}</div>
        <h3 class="dlr-form-h">Location Details</h3><div class="dlr-grid3">${field('State <i class="dlr-req">*</i>', `<select id="rg_state" required><option value="">Choose the state</option>${STATES.map((x) => `<option ${String(f.state || '').toLowerCase() === x.toLowerCase() ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`)}${inp('city', 'City', 'text', true, 60)}${inp('pincode', 'PIN', 'text', false, 6, '', '6 digits')}</div>
        <h3 class="dlr-form-h">Requirement Details</h3><div class="dlr-grid2">${field('Machine Required <i class="dlr-req">*</i>', `<input type="text" id="rg_product_category" list="dlrProducts" maxlength="80" required value="${esc(f.product_category || '')}" placeholder="Choose or type the machine"><datalist id="dlrProducts">${machines.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`)}
          ${field('Additional Requirement <i class="dlr-req">*</i>', `<textarea id="rg_description" rows="3" maxlength="2000" required placeholder="e.g. 500 g packing, automatic, with printer">${esc(f.description || '')}</textarea>`)}</div>
        <details class="dlr-more"${['contact_person', 'address', 'industry', 'machine_type', 'application', 'capacity', 'quantity', 'timeline', 'budget', 'requirements'].some((k) => f[k]) ? ' open' : ''}><summary>More details (optional)</summary><div class="dlr-grid3">
          ${inp('contact_person', 'Contact person', 'text', false, 100)}${inp('address', 'Address', 'text', false, 300)}${inp('industry', 'Industry', 'text', false, 80)}${inp('machine_type', 'Machine type', 'text', false, 80)}${inp('application', 'Application', 'text', false, 200)}${inp('capacity', 'Capacity / output', 'text', false, 80)}
          ${inp('quantity', 'Quantity', 'number', false, 6)}${inp('timeline', 'Expected purchase timeline', 'text', false, 60)}${inp('budget', 'Budget (if known)', 'text', false, 60)}
          ${field('Customer notes', `<textarea id="rg_requirements" rows="2" maxlength="2000">${esc(f.requirements || '')}</textarea>`, 'dlr-f-wide')}${field('Attachment (PDF, image, drawing)', '<input type="file" id="rg_file" accept=".pdf,.jpg,.jpeg,.png,.webp,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.mp4">', 'dlr-f-wide')}</div></details>
        <p class="dlr-muted">The source is recorded as Dealer / Distributor, with your dealership's name. If the customer is already registered with Technopac you are told, without seeing the other record.</p>
        <div class="dlr-actions"><button type="button" class="dlr-btn" data-go="dashboard">Cancel</button><button type="submit" class="dlr-btn dlr-btn-primary">Submit Enquiry</button></div></form>`;
    },
    async enquiries() {
      const r = await api(`/dealer-portal/enquiries?${listQ({ stage: st.q.stage, ...periodQ() })}`);
      return `<div class="dlr-card">${toolbar({ placeholder: 'Search by customer / enquiry no.', key: 'stage', allLabel: 'All Stages', statuses: [['submitted', 'New'], ['in_progress', 'In Progress'], ['quotation_shared', 'Quotation Sent'], ['converted', 'Order Confirmed'], ['closed', 'Closed – not successful'], ['duplicate_check', 'Duplicate check'], ['on_hold', 'On hold']], period: true })}
        ${table(['Enquiry ID', 'Customer', 'Requirement', 'Location', 'Assigned To', 'Stage', 'Last Update', ''], r.rows.map((e) => `<tr><td>${openBtn('enquiry', e.id)}${e.shared ? '<div class="dlr-muted">shared by Technopac</div>' : ''}</td><td>${esc(e.customer)}</td>
          <td class="dlr-wrap">${esc(e.machine || e.product_category || '—')}</td><td>${esc([e.city, e.state].filter(Boolean).join(', ') || '—')}</td><td>${esc(e.engineer ? e.engineer.label : (e.claim ? '—' : 'Awaiting assignment'))}</td>
          <td>${pill(e.stage, e.stage_label)}${e.decision_note ? `<div class="dlr-muted">${esc(e.decision_note)}</div>` : ''}</td><td class="dlr-nowrap">${esc(fmtDay(e.updated_at))}</td><td>${viewBtn('enquiry', e.id)}</td></tr>`), 'No enquiries match.')}${pager(r)}</div>`;
    },
    async customers() {
      const r = await api(`/dealer-portal/customers?${listQ()}`);
      return `<div class="dlr-card">${toolbar({ placeholder: 'Search name, company, city, phone' })}
        ${table(['Customer', 'Contact', 'Phone', 'Location', 'Enquiries', 'Orders', 'Status', ''], r.rows.map((c) => `<tr><td><div class="dlr-cust"><span class="dlr-av">${esc(initials(c.company || c.name))}</span><span>${openBtn('customer', c.id, c.company || c.name)}</span></div></td><td>${esc(c.contact_person || '—')}</td><td>${esc(c.phone || '—')}</td><td>${esc([c.city, c.state].filter(Boolean).join(', ') || '—')}</td>
          <td>${num(c.enquiries)}</td><td>${num(c.orders)}</td><td>${pill('', c.status)}</td><td>${viewBtn('customer', c.id)}</td></tr>`), 'No customers yet. Customers appear here once you register their enquiries.')}${pager(r)}</div>`;
    },
    async quotations() {
      const r = await api(`/dealer-portal/quotations?${listQ({ status: st.q.status, ...periodQ() })}`); const s = r.summary || {};
      const t = (key, label, value, tone, ic, status) => tile({ key, label, value, tab: 'quotations', filter: status ? { status } : {} }, tone, ic);
      return `<div class="dlr-kpis">${t('q_total', 'Total Quotations', s.total, 'purple', 'file')}${t('q_wait', 'Awaiting Response', s.awaiting, 'amber', 'clock', 'awaiting')}${t('q_acc', 'Accepted', s.accepted, 'green', 'check', 'accepted')}${t('q_rej', 'Not Accepted', s.rejected, 'red', 'x', 'rejected')}${t('q_rev', 'Revised', s.revised, 'teal', 'refresh', 'revised')}</div>
        <div class="dlr-card">${toolbar({ placeholder: 'Search quotation, customer, machine', statuses: [['awaiting', 'Awaiting response'], ['accepted', 'Accepted'], ['won', 'Converted to order'], ['rejected', 'Not accepted'], ['expired', 'Expired'], ['revised', 'Revised (previous version)']], period: true })}
        ${table(['Quotation No.', 'Customer', 'Machine', 'Amount (₹)', 'Sent On', 'Valid Till', 'Status', 'Action'], r.rows.map((q) => `<tr class="${q.superseded ? 'dlr-old' : ''}"><td>${openBtn('quotation', q.id)}<div class="dlr-muted">Version ${num(q.version)}${q.superseded ? ' · previous version' : ''}${q.revision_in_progress ? ' · revision being prepared' : ''}</div></td><td>${esc(q.customer)}</td><td class="dlr-wrap">${esc(q.item || '—')}</td>
          <td class="dlr-nowrap">${q.price != null ? num(q.price) : '—'}</td><td class="dlr-nowrap">${esc(fmtDay(q.sent_at))}</td><td class="dlr-nowrap">${esc(fmtDay(q.valid_till))}</td><td>${pill(q.status, q.superseded ? 'Revised' : ['sent', 'viewed'].includes(q.status) ? 'Awaiting Response' : q.status_label)}${q.acknowledged ? '<div class="dlr-muted">Acknowledged</div>' : ''}</td>
          <td class="dlr-nowrap">${viewBtn('quotation', q.id)}${q.pdf ? ` <a class="dlr-act" href="${esc(q.pdf)}" target="_blank" rel="noopener">Download</a>` : ''}</td></tr>`), 'No quotation has been sent to your customers yet.')}${pager(r)}
        <p class="dlr-muted">Only quotations Technopac has approved and sent to the customer appear here. When a quotation is revised, you see the latest version that was sent; a revision being prepared stays internal until it is sent. Earlier versions are listed on the quotation page.</p></div>`;
    },
    async orders() {
      if (st.q.sub === 'dispatch') return PANES.dispatch();
      if (st.q.sub === 'invoices') return PANES.invoices();
      const r = await api(`/dealer-portal/orders?${listQ({ status: st.q.status, ...periodQ() })}`); const s = r.summary || {};
      const t = (key, label, value, tone, ic, status) => tile({ key, label, value, tab: 'orders', filter: status ? { status } : {} }, tone, ic);
      return `<div class="dlr-kpis dlr-kpis-4">${t('o_total', 'Total Orders', s.total, 'green', 'box')}${t('o_prod', 'In Production', s.production, 'blue', 'chart', 'production')}${t('o_disp', 'Dispatched', s.dispatched, 'purple', 'truck', 'dispatched')}${t('o_del', 'Delivered', s.delivered, 'teal', 'check', 'delivered')}</div>
        <div class="dlr-card">${subTabs([['orders', 'Orders'], ['dispatch', 'Dispatch details'], ['invoices', 'Invoices & Payments']], 'orders')}${toolbar({ placeholder: 'Search order, customer, machine', statuses: [['confirmed', 'Order Confirmed'], ['production', 'In Production'], ['ready', 'Ready for Dispatch'], ['dispatched', 'Dispatched'], ['delivered', 'Delivered']], period: true })}
        ${table(['Order No.', 'Customer', 'Machine', 'Order Date', 'Current Status', 'Expected Dispatch', 'Dispatched On', 'Delivery', ''], r.rows.map((o) => `<tr><td>${openBtn('order', o.id)}</td><td>${esc(o.customer)}</td><td class="dlr-wrap">${esc(o.item || '—')}</td>
          <td class="dlr-nowrap">${esc(fmtDay(o.order_date))}</td><td>${pill(o.customer_status[0], o.customer_status[1])}</td><td class="dlr-nowrap">${esc(fmtDay(o.expected_delivery))}</td><td class="dlr-nowrap">${esc(fmtDay(o.actual_dispatch))}</td><td>${esc(o.delivery_status)}</td><td>${viewBtn('order', o.id)}</td></tr>`), 'No orders yet.')}${pager(r)}</div>`;
    },
    // 12 Dec 2026: Invoices & Payments from the Accounts records, only when Technopac has authorised the dealership.
    async invoices() {
      const tabs = subTabs([['orders', 'Orders'], ['dispatch', 'Dispatch details'], ['invoices', 'Invoices & Payments']], 'invoices');
      let r; try { r = await api(`/dealer-portal/invoices?${qs({ search: st.q.search, status: st.q.status, page: st.q.page })}`); }
      catch (e) { return `<div class="dlr-card">${tabs}<p class="dlr-muted" id="dlrInvOff">${esc(String(e.message || 'Invoices are not shared with your dealership').replace(/\.$/, ''))}. Ask your Technopac sales manager if you need invoice access.</p></div>`; }
      const head = ['Invoice No.', 'Invoice Date', 'Customer', 'Order', 'Amount (₹)'].concat(r.show_payment_status ? ['Payment Status', 'Due Date'] : []).concat(r.show_payment_amounts ? ['Received (₹)', 'Outstanding (₹)'] : []).concat(['']);
      return `<div class="dlr-card">${tabs}${toolbar({ placeholder: 'Search invoice, customer, order', statuses: r.show_payment_status ? [['unpaid', 'Unpaid'], ['partial', 'Partially Paid'], ['paid', 'Paid'], ['overdue', 'Overdue']] : null })}
        ${table(head, r.rows.map((x) => `<tr><td><b>${esc(x.invoice_no)}</b></td><td class="dlr-nowrap">${esc(fmtDay(x.invoice_date))}</td><td>${esc(x.customer)}</td><td>${openBtn('order', x.order_id)}</td><td>${num(x.amount)}</td>
          ${r.show_payment_status ? `<td>${pill({ paid: 'resolved', partial: 'in_progress', unpaid: 'submitted', overdue: 'lost' }[x.payment_status] || 'submitted', x.payment_status_label)}</td><td class="dlr-nowrap">${esc(fmtDay(x.due_date))}</td>` : ''}
          ${r.show_payment_amounts ? `<td>${num(x.received)}</td><td>${num(x.outstanding)}</td>` : ''}
          <td class="dlr-nowrap"><a class="dlr-act" href="${esc(x.view_url)}" target="_blank" rel="noopener">View</a>${x.download_url ? ` <a class="dlr-act" href="${esc(x.download_url)}">Download</a>` : ''}</td></tr>`), 'No invoices shared yet.')}${pager(r)}
        <p class="dlr-muted">Invoices and payments come from Technopac Accounts. Received amounts are payments Accounts has verified. The invoice copy is the printable tax invoice (use Print → Save as PDF).</p></div>`;
    },
    async dispatch() {
      const r = await api(`/dealer-portal/dispatch?${listQ({ status: st.q.status })}`);
      return `<div class="dlr-card">${subTabs([['orders', 'Orders'], ['dispatch', 'Dispatch details'], ['invoices', 'Invoices & Payments']], 'dispatch')}${toolbar({ placeholder: 'Search order, customer, machine', statuses: [['pending', 'Not yet delivered'], ['not_ready', 'Not ready'], ['ready', 'Ready for dispatch'], ['scheduled', 'Scheduled'], ['in_transit', 'In transit'], ['delivered', 'Delivered']] })}
        ${table(['Order', 'Customer', 'Machine', 'Status', 'Dispatched', 'Transporter', 'LR / tracking', 'Expected', 'Delivered'], r.rows.map((x) => `<tr><td>${openBtn('order', x.order_id)}</td><td>${esc(x.customer)}</td><td class="dlr-wrap">${esc(x.product || '—')}</td><td>${pill(x.status, x.status_label)}</td>
          <td class="dlr-nowrap">${esc(fmtDay(x.dispatch_date))}</td><td>${esc(x.transporter || '—')}</td><td>${esc(x.tracking || '—')}</td><td class="dlr-nowrap">${esc(fmtDay(x.expected_delivery))}</td><td class="dlr-nowrap">${esc(fmtDay(x.actual_delivery))}</td></tr>`), 'No dispatches match.')}${pager(r)}</div>`;
    },
    async service() {
      const r = await api(`/dealer-portal/service?${listQ({ status: st.q.status })}`);
      let a = null; try { a = await api('/dealer-portal/amc'); } catch (_) { a = null; }
      return `${st.q.newService ? await serviceForm() : ''}${st.q.newAmc && a && a.enabled ? amcForm(a.options) : ''}
        <div class="dlr-card">${toolbar({ placeholder: 'Search request, customer, machine, serial', statuses: [['open', 'Open'], ['submitted', 'Registered'], ['under_review', 'Under review'], ['engineer_assigned', 'Assigned'], ['visit_scheduled', 'Visit scheduled'], ['in_progress', 'In progress'], ['awaiting_parts', 'Awaiting parts'], ['resolved', 'Resolved'], ['closed', 'Closed']] })}
        ${table(['SR No.', 'Customer', 'Request Type', 'Machine', 'Status', 'Visit', 'Raised', ''], r.rows.map((s) => `<tr><td>${openBtn('service', s.id)}</td><td>${esc(s.customer)}</td><td>${esc(s.category || '—')}</td><td class="dlr-wrap">${esc(s.product || '—')}<div class="dlr-muted">${esc(s.machine_serial || '')}</div></td>
          <td>${pill(s.status, s.status_label)}</td><td class="dlr-nowrap">${esc(fmtDay(s.visit_date))}</td><td class="dlr-nowrap">${esc(fmtDay(s.submitted_at))}</td><td>${viewBtn('service', s.id)}</td></tr>`), 'No service requests yet.')}${pager(r)}</div>${amcCard(a)}`;
    },
    async spares() {
      const r = await api(`/dealer-portal/spares?${listQ({ status: st.q.status })}`);
      return `${st.q.newSpare ? await spareForm() : ''}
        <div class="dlr-card">${toolbar({ placeholder: 'Search part or customer', statuses: [['submitted', 'Submitted'], ['under_review', 'Under review'], ['stock_checked', 'Stock checked'], ['quoted', 'Quotation / approval prepared'], ['approved', 'Approved'], ['dispatched', 'Dispatched'], ['rejected', 'Not possible'], ['closed', 'Closed']] })}
        ${table(['SP No.', 'Customer', 'Part Description', 'Machine / Serial', 'Qty', 'Status', 'Raised', ''], r.rows.map((x) => `<tr><td>${openBtn('spare', x.id)}${x.ticket ? `<div class="dlr-muted">SR ${esc(x.ticket)}</div>` : ''}</td><td>${esc(x.customer || '—')}</td><td class="dlr-wrap">${esc(x.part_name || '—')}<div class="dlr-muted">${esc(x.part_number || '')}</div></td>
          <td>${esc(x.product || x.machine_serial || '—')}</td><td>${num(x.quantity)}</td><td>${pill(x.status_key || 'submitted', x.status)}${x.status_detail ? `<div class="dlr-muted">${esc(x.status_detail)}</div>` : ''}${x.quote ? `<div class="dlr-muted">Price quotation: ${x.quote.quotation ? `${esc(x.quote.label)} ${openBtn('quotation', x.quote.quotation)}` : esc(x.quote.label)}</div>` : ''}</td><td class="dlr-nowrap">${esc(fmtDay(x.requested_at))}</td><td>${viewBtn('spare', x.id)}</td></tr>`), 'No spare parts requests yet.')}${pager(r)}</div>`;
    },
    async catalogue() {
      const r = await api(`/dealer-portal/catalogue?${qs({ search: st.q.search, family: st.q.family })}`);
      const sel = st.q.prod ? r.rows.find((x) => x.code === st.q.prod) : null;
      const pic = (m, big) => (m.image ? `<div class="dlr-prod-img${big ? ' dlr-prod-img-l' : ''} has-img"><img src="${esc(m.image)}" alt="${esc(m.name)}" loading="lazy"></div>` : `<div class="dlr-prod-img" aria-hidden="true">${icon('box', 44)}<span>Photo not available</span></div>`);
      const card = (m) => `<article class="dlr-prod">${pic(m)}<div class="dlr-prod-b"><h3>${esc(m.name)}</h3><p class="dlr-muted">${esc(m.family)}</p>
        ${m.description ? `<p class="dlr-prod-d">${esc(m.description)}</p>` : ''}${m.specs.length ? `<dl class="dlr-spec">${m.specs.slice(0, 3).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '<p class="dlr-muted dlr-prod-none">Specifications not yet available</p>'}</div>
        <div class="dlr-prod-a"><button type="button" class="dlr-btn" data-prod="${esc(m.code)}">View Details →</button><button type="button" class="dlr-btn dlr-btn-primary" data-regprod="${esc(m.name)}">Register Enquiry</button></div></article>`;
      return `${sel ? `<div class="dlr-card dlr-prod-detail"><button type="button" class="prod-backlink" data-prod="">‹ Back to the catalogue</button><div class="dlr-prod-dl">${pic(sel, true)}<div><h2>${esc(sel.name)}</h2><p class="dlr-muted">${esc(sel.family)} · code ${esc(sel.code)}</p></div></div>
          ${sel.description ? `<p>${esc(sel.description)}</p>` : ''}<h3>Specifications</h3>${sel.specs.length ? `<dl class="dlr-spec">${sel.specs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '<p class="dlr-muted">Specifications have not been entered for this machine yet. Ask your Technopac Sales Engineer.</p>'}
          <div class="dlr-actions">${sel.brochure ? `<a class="dlr-btn" href="${esc(sel.brochure)}" target="_blank" rel="noopener">${icon('download', 15)} Brochure</a>` : ''}<button type="button" class="dlr-btn dlr-btn-primary" data-regprod="${esc(sel.name)}">Register Enquiry</button></div></div>` : ''}
        <div class="dlr-tools"><label class="dlr-search">${icon('search', 15)}<input type="search" id="dlrSearch" placeholder="Search machines" value="${esc(st.q.search || '')}" aria-label="Search machines"></label>
          <label class="dlr-f dlr-inline"><select id="dlrFilter" data-key="family" aria-label="Machine family"><option value="">All machine families</option>${r.families.map((x) => `<option ${st.q.family === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
        ${r.missing.length ? `<p class="dlr-note">${r.missing.map(esc).join(' ')}</p>` : ''}
        ${r.rows.length ? `<div class="dlr-prods">${r.rows.map(card).join('')}</div>` : '<div class="dlr-card dlr-empty">No machines match. The catalogue shows the machines in Technopac\'s approved product list that your dealership is authorised to offer.</div>'}
        ${r.brochures.length ? `<div class="dlr-card"><div class="dlr-card-h"><h3>Brochures</h3></div>${table(['Brochure', 'Published', ''], r.brochures.map((b) => `<tr><td>${esc(b.title)}</td><td>${esc(fmtDay(b.published_at))}</td><td><a class="dlr-act" href="${esc(b.file)}" target="_blank" rel="noopener">Download</a></td></tr>`), '')}</div>` : ''}`;
    },
    async documents() {
      const r = await api(`/dealer-portal/documents?${listQ()}`);
      return `<div class="dlr-card">${toolbar({ placeholder: 'Search document name or reference' })}
        ${table(['Document', 'Type', 'Reference', 'Date', ''], r.rows.map((f) => `<tr><td>${esc(f.name)}</td><td>${esc(f.kind)}</td><td>${esc(f.related || '—')}</td><td class="dlr-nowrap">${esc(fmtDay(f.shared_at))}</td>
          <td class="dlr-nowrap"><a class="dlr-act" href="${esc(f.url)}" target="_blank" rel="noopener">View</a> <a class="dlr-act" href="${esc(f.url)}" download>Download</a></td></tr>`), 'No documents yet.')}${pager(r)}
        <form class="dlr-upload" id="dlrGenUpload"><b>Upload a document for Technopac</b>${field('File', '<input type="file" id="gu_file" required>')}${field('What is it', '<input type="text" id="gu_cat" maxlength="40" placeholder="e.g. customer drawing">')}<button type="submit" class="dlr-btn">Upload</button></form></div>`;
    },
    async reports() {
      const key = st.q.report || 'enquiries';
      const r = await api(`/dealer-portal/reports?${qs({ report: key, ...periodQ() })}`);
      const IC = { enquiries: 'chart', status: 'file', quotations: 'file', orders: 'box', dispatch: 'truck', service: 'tool', conversion: 'trend' };
      const HINT = { enquiries: 'All enquiries with stage', status: 'Count by stage', quotations: 'Sent, accepted, revised', orders: 'Confirmed orders', dispatch: 'Dispatch and delivery', service: 'Service requests', conversion: 'Enquiries → quotations → orders' };
      return `<div class="dlr-reports">${r.reports.map((x) => `<button type="button" class="dlr-rep-b${x.key === key ? ' on' : ''}" data-report="${x.key}"><span class="dlr-quick-ic">${icon(IC[x.key] || 'file', 20)}</span><b>${esc(x.label)}</b><span>${esc(HINT[x.key] || '')}</span></button>`).join('')}</div>
        <div class="dlr-card"><div class="dlr-card-h"><h3>${esc(r.label)}</h3><div class="dlr-tools dlr-tools-in">${periodCtl(false)}${r.can_export ? `<a class="dlr-btn" id="dlrExport" href="/api/dealer-portal/reports/export?${qs({ report: key, ...periodQ() })}">${icon('download', 15)} Download CSV</a>` : ''}</div></div>
          ${table(r.head.map(esc), r.rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`), 'No records in this period.')}
          ${key === 'conversion' ? `<p class="dlr-muted">${esc(r.note || '')} Shown as counts, as Technopac reports conversion.</p>` : ''}</div>`;
    },
    async notifications() {
      if (st.q.sub === 'announcements') return PANES.announcements();
      const rows = await api('/notifications?limit=200');
      return `<div class="dlr-card">${subTabs([['notifications', 'Notifications'], ['announcements', 'Announcements']], 'notifications')}<div class="dlr-actions dlr-top"><button type="button" class="dlr-btn" id="dlrReadAll">Mark all as read</button></div>
        ${table(['Notification', 'When', ''], rows.map((n) => `<tr class="${n.status === 'read' ? '' : 'dlr-unread'}"><td><b>${esc(n.title || 'Notification')}</b><div class="dlr-muted dlr-wrap">${esc(n.message || '')}</div></td><td class="dlr-nowrap">${esc(fmtTime(n.sent_at))}</td>
          <td>${n.status === 'read' ? '<span class="dlr-muted">Read</span>' : `<button type="button" class="dlr-act" data-read="${n.id}">Mark read</button>`}</td></tr>`), 'No notifications yet.')}</div>`;
    },
    async announcements() {
      const r = await api('/dealer-portal/announcements');
      return `<div class="dlr-card">${subTabs([['notifications', 'Notifications'], ['announcements', 'Announcements']], 'announcements')}${r.rows.length ? r.rows.map((a) => `<article class="dlr-ann"><h3>${esc(a.title)}</h3><p class="dlr-muted">${esc(String(a.kind || '').replace(/_/g, ' '))} · ${esc(fmtDay(a.published_at))}</p><p class="dlr-pre">${esc(a.body)}</p>
        ${a.file ? `<a class="dlr-act" href="${esc(a.file)}" target="_blank" rel="noopener">Download ${esc(a.file_name || 'attachment')}</a>` : ''}</article>`).join('') : '<div class="dlr-empty">No announcements from Technopac right now.</div>'}</div>`;
    },
    async profile() {
      const p = await api('/dealer-portal/profile');
      const pend = p.requests.find((r) => r.status === 'pending');
      const inp = (k, label, max = 120) => field(label, `<input type="text" id="pf_${k}" maxlength="${max}" value="${esc(p[k === 'name' ? 'dealer_name' : k === 'legal_name' ? 'business_name' : k] || '')}" ${pend && k !== 'contact_person' ? 'disabled' : ''}>`);
      return `<div class="dlr-dash-row"><div class="dlr-card"><div class="dlr-rep dlr-rep-lg"><span class="dlr-av">${esc(initials(p.dealer_name))}</span><div><b>${esc(p.dealer_name)}</b><div class="dlr-muted">${esc(p.type || 'Dealer')} · ${esc(p.dealer_id)}</div></div></div>
          <dl class="dlr-kv"><dt>Company Name</dt><dd>${esc(p.business_name || p.dealer_name || '—')}</dd><dt>Contact Person</dt><dd>${esc(p.contact_person || '—')}</dd><dt>Phone</dt><dd>${esc(p.phone || '—')}</dd><dt>Email</dt><dd>${esc(p.email || '—')}</dd>
          <dt>Address</dt><dd>${esc(p.address || '—')}</dd><dt>City / State</dt><dd>${esc([p.city, p.state].filter(Boolean).join(', ') || '—')}</dd><dt>Territory</dt><dd>${esc(p.territory || '—')}</dd><dt>Authorised products</dt><dd>${p.products.length ? esc(p.products.join(', ')) : 'All products'}</dd>
          <dt>Technopac Sales Engineer</dt><dd>${p.representative ? `${esc(p.representative.name)}<br>${esc(p.representative.phone || '')} ${esc(p.representative.email || '')}` : 'Not assigned yet'}</dd><dt>Account status</dt><dd>${pill(p.status === 'active' ? 'approved' : 'on_hold', p.status)}</dd><dt>Agreement valid to</dt><dd>${esc(fmtDay(p.agreement_end))}</dd><dt>Signed in as</dt><dd>${esc(p.login.name)} (${esc(p.login.email)})</dd></dl>
          <p class="dlr-muted">Territory, products, the assigned engineer, permissions and account status are managed by Technopac. To change your password use the account menu.</p></div>
        <form class="dlr-card dlr-form" id="dlrProfile"><h3 class="dlr-form-h">Edit business details</h3><p class="dlr-muted">The contact person is saved at once. Other changes are sent to Technopac for approval${pend ? '; one request is already waiting, so those fields are locked until it is decided' : ''}.</p>
          <div class="dlr-grid2">${inp('contact_person', 'Contact person', 100)}${inp('name', 'Dealer name', 160)}${inp('legal_name', 'Registered business name', 160)}${inp('email', 'Email')}${inp('phone', 'Phone', 20)}${inp('address', 'Address', 300)}${inp('city', 'City', 60)}${inp('state', 'State', 60)}${inp('gst_number', 'GST number', 20)}
          ${field('Reason for the change', `<input type="text" id="pf_reason" maxlength="300" ${pend ? 'disabled' : ''}>`)}</div><div class="dlr-actions"><button type="submit" class="dlr-btn dlr-btn-primary">Save</button></div></form></div>
        <div class="dlr-card"><div class="dlr-card-h"><h3>Change requests</h3></div>${table(['Requested', 'Changes', 'Status', 'Note'], p.requests.map((r) => `<tr><td class="dlr-nowrap">${esc(fmtDay(r.created_at))}</td><td class="dlr-wrap">${Object.entries(r.changes).map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: ${esc(v.old || '—')} → <b>${esc(v.new)}</b>`).join('<br>')}</td>
          <td>${pill(r.status === 'pending' ? 'submitted' : r.status === 'approved' ? 'approved' : 'rejected', r.status)}</td><td>${esc(r.decision_note || '—')}</td></tr>`), 'No change requests.')}</div>`;
    },
  };

  async function customerOptions(sel) {
    const r = cache.custList || (cache.custList = await api('/dealer-portal/enquiries?size=200&period=all'));
    return `<option value="">Choose the customer</option>${r.rows.filter((e) => !e.claim).map((e) => `<option value="${esc(e.id)}" ${sel === e.id ? 'selected' : ''}>${esc(e.customer)} (${esc(e.id)})</option>`).join('')}`;
  }
  // 12 Dec 2026: AMC enquiries (new AMC / renewal) go to Technopac's AMC Coordinator, not to the Service Desk.
  const AMC_TONE = { with_amc_desk: 'submitted', proposal: 'in_progress', with_customer: 'in_progress', accepted: 'in_progress', contract_created: 'resolved', renewed: 'resolved', declined: 'closed', closed: 'closed' };
  function amcCard(a) {
    if (!a) return '';
    const rows = a.rows || [];
    return `<div class="dlr-card" id="dlrAmcCard"><div class="dlr-card-h"><h3>AMC Enquiries</h3>${a.enabled && !st.q.newAmc ? `<button type="button" class="dlr-btn" id="dlrNewAmc">${icon('plus', 15)} New AMC Enquiry</button>` : ''}</div>
      <p class="dlr-muted">New AMC and AMC renewal enquiries go to Technopac's AMC Coordinator, not to the Service Desk. Contract terms and prices are set by Technopac.${a.enabled ? '' : ' AMC enquiries are not enabled for your dealership.'}</p>
      ${table(['AMC Enquiry No.', 'Type', 'Customer', 'Machine / contract', 'Status', 'Raised', 'Last update'], rows.map((x) => `<tr><td><b>${esc(x.id)}</b><div class="dlr-muted">${esc(x.reference || '')}</div></td><td>${esc(x.kind_label)}</td><td>${esc(x.customer || '—')}</td>
        <td class="dlr-wrap">${esc(x.machine || '—')}${x.contract ? `<div class="dlr-muted">Contract ${esc(x.contract)}</div>` : ''}</td><td>${pill(AMC_TONE[x.status] || 'submitted', x.status_label)}${x.status_detail ? `<div class="dlr-muted">${esc(x.status_detail)}</div>` : ''}</td>
        <td class="dlr-nowrap">${esc(fmtDay(x.submitted_at))}</td><td class="dlr-nowrap">${esc(fmtDay(x.updated_at))}</td></tr>`), 'No AMC enquiries yet.')}</div>`;
  }
  function amcForm(o) {
    const opt = (rows, label) => `<option value="">${label}</option>${rows.map((x) => `<option value="${esc(x.id)}" ${x.eligible ? '' : 'disabled'}>${esc(x.customer)} · ${esc(x.machine || x.id)} (${esc(x.id)}${x.expiry ? `, expires ${esc(fmtDay(x.expiry))}` : ''})${x.reason ? ` — ${esc(x.reason)}` : ''}</option>`).join('')}`;
    return `<form class="dlr-card dlr-form" id="dlrAmcForm" novalidate><h3 class="dlr-form-h">New AMC Enquiry</h3><div class="dlr-grid3">
      ${field('Enquiry type *', `<select id="am_kind" required><option value="new">New AMC</option><option value="renewal">AMC renewal</option></select>`)}
      ${field('Customer machine (confirmed order) *', `<select id="am_order">${opt(o.orders, o.orders.length ? 'Choose the machine' : 'No confirmed orders yet')}</select>`, 'dlr-amc-new')}
      ${field('AMC contract to renew *', `<select id="am_amc">${opt(o.contracts, o.contracts.length ? 'Choose the contract' : 'No AMC contracts for your customers')}</select>`, 'dlr-amc-ren')}
      ${field('Preferred coverage', `<select id="am_cov"><option value="">No preference</option>${Object.entries(o.coverage).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>`, 'dlr-amc-new')}
      ${field('Visits per year', '<input type="number" id="am_visits" min="1" max="12" step="1">', 'dlr-amc-new')}${field('Duration (months)', '<input type="number" id="am_months" min="6" max="60" step="1">', 'dlr-amc-new')}
      ${field('Notes for the AMC Coordinator', '<textarea id="am_notes" rows="2" maxlength="1000"></textarea>', 'dlr-f-wide')}</div>
      <div class="dlr-actions"><button type="submit" class="dlr-btn dlr-btn-primary">Send to the AMC Coordinator</button><button type="button" class="dlr-btn" data-cancel="newAmc">Cancel</button></div></form>`;
  }
  async function serviceForm() {
    const P = await myPerms();
    const cats = Object.entries(ISSUES).filter(([k]) => (k === 'warranty' ? P.allow_warranty !== false : P.allow_service !== false));
    return `<form class="dlr-card dlr-form" id="dlrSvcForm" novalidate><h3 class="dlr-form-h">Raise Service Request</h3><div class="dlr-grid3">
      ${field('Customer *', `<select id="sv_lead" required>${await customerOptions(st.q.lead)}</select>`)}${field('Product / machine', '<input type="text" id="sv_product" maxlength="120">')}${field('Machine serial number', '<input type="text" id="sv_serial" maxlength="60">')}
      ${field('Installation date', '<input type="date" id="sv_inst">')}${field('Request type *', `<select id="sv_cat" required><option value="">Choose</option>${cats.map(([k, v]) => `<option value="${k}" ${st.q.cat === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}${field('Registered machine', '<select id="sv_machine"><option value="">Choose the customer first</option></select>')}<div class="dlr-f dlr-f-wide" id="sv_warranty" hidden></div>
      ${field('Priority', '<select id="sv_pri"><option value="normal">Normal</option><option value="low">Low</option><option value="high">High</option><option value="urgent">Urgent</option></select>')}
      ${field('Contact number at site', '<input type="tel" id="sv_contact" maxlength="20">')}${field('Machine location', '<input type="text" id="sv_loc" maxlength="200">')}
      ${field('Describe the problem *', '<textarea id="sv_desc" rows="3" maxlength="2000" required></textarea>', 'dlr-f-wide')}${field('Photo / video / document (optional)', '<input type="file" id="sv_file" accept=".pdf,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm">', 'dlr-f-wide')}</div>
      <div class="dlr-actions"><button type="submit" class="dlr-btn dlr-btn-primary">Send to the Service Desk</button><button type="button" class="dlr-btn" data-cancel="newService">Cancel</button></div></form>`;
  }
  async function spareForm() {
    const P = await myPerms();
    let tickets = []; try { tickets = (await api('/dealer-portal/service?size=200')).rows; } catch (_) { tickets = []; }
    return `<form class="dlr-card dlr-form" id="dlrSpareForm" novalidate><h3 class="dlr-form-h">Request Spare Parts</h3><div class="dlr-grid3">
      ${field('Customer *', `<select id="sp_lead" required>${await customerOptions(st.q.lead)}</select>`)}${field('Machine serial number', '<input type="text" id="sp_serial" maxlength="60">')}${field('Part name *', '<input type="text" id="sp_part" maxlength="120" required>')}
      ${field('Part number', '<input type="text" id="sp_pno" maxlength="60">')}${field('Quantity *', '<input type="number" id="sp_qty" min="1" step="1" value="1" required>')}
      ${field('Urgency', '<select id="sp_urg"><option value="normal">Normal</option><option value="urgent">Urgent</option><option value="critical">Critical (machine stopped)</option></select>')}
      ${field('Related service request', `<select id="sp_ticket"><option value="">None</option>${tickets.map((t) => `<option value="${esc(t.id)}">${esc(t.id)} · ${esc(t.customer)}</option>`).join('')}</select>`)}
      ${P.allow_spare_quote ? field('Price quotation', '<span class="dlr-check"><input type="checkbox" id="sp_quote"> Also ask Technopac for a price quotation for this part</span>', 'dlr-f-wide') : ''}${field('Notes', '<textarea id="sp_desc" rows="2" maxlength="1000"></textarea>', 'dlr-f-wide')}${field('Photo of the part (optional)', '<input type="file" id="sp_file" accept=".pdf,.jpg,.jpeg,.png,.webp">', 'dlr-f-wide')}</div>
      <div class="dlr-actions"><button type="submit" class="dlr-btn dlr-btn-primary">Send request</button><button type="button" class="dlr-btn" data-cancel="newSpare">Cancel</button></div></form>`;
  }

  /* ------------------------------------------------------------------ record detail */
  function thread(msgs) {
    return `<div class="dlr-thread">${msgs.length ? msgs.map((m) => `<div class="dlr-msg ${m.from_dealer ? 'dlr-msg-me' : 'dlr-msg-tp'}"><div class="dlr-muted">${esc(m.author || '')} · ${esc(m.kind_label)} · ${esc(fmtTime(m.created_at))}</div><div class="dlr-pre">${esc(m.body)}</div></div>`).join('') : '<p class="dlr-muted">No messages yet.</p>'}</div>`;
  }
  const DELIVERY_ISSUES = [['damaged', 'Damaged machine or goods'], ['missing_components', 'Missing components / accessories'], ['wrong_machine', 'Wrong machine or model'], ['delay', 'Delivery delayed'],
    ['transport_docs', 'Transport documents (LR / e-way bill) missing or wrong'], ['missing_invoice', 'Invoice missing or wrong'], ['other', 'Other delivery issue']];
  function actionForm(type, id, extraKinds = []) {
    const kinds = (KINDS[type] || []).filter(([k]) => k !== 'reopen' || extraKinds.includes('reopen'));
    // 19 Dec 2026 (D-2): on an order or customer the dealer says who the question is for; Service, AMC and spare parts
    // questions go to those departments, sales questions to the Sales Engineer.
    const topic = ['order', 'customer'].includes(type) ? field('Question for', '<select class="dlr-topic"><option value="sales">Sales / order</option><option value="service">Service</option><option value="amc">AMC</option><option value="spares">Spare parts</option></select>') : '';
    // 23 Dec 2026 (owner decision G): a delivery issue says what is wrong; that decides which Technopac team answers.
    const cat = kinds.some(([k]) => k === 'delivery_issue') ? `<div class="dlr-cat-wrap" hidden style="display:none">${field('What is wrong with the delivery', `<select class="dlr-cat"><option value="">Choose…</option>${DELIVERY_ISSUES.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>`)}</div>` : '';
    return `<form class="dlr-msgform" data-msg="${type}" data-id="${esc(id)}">${field('Action', `<select class="dlr-kind">${kinds.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>`)}${topic}${cat}
      ${field('Details', '<textarea class="dlr-body" rows="2" maxlength="2000"></textarea>', 'dlr-f-wide')}<button type="submit" class="dlr-btn">Send to Technopac</button></form>`;
  }
  const uploadForm = (type, id) => `<form class="dlr-upload" data-up="${type}" data-id="${esc(id)}">${field('Add a file (PDF, image, video, drawing; up to 25 MB)', '<input type="file" required>')}<button type="submit" class="dlr-btn">Upload</button></form>`;
  const files = (list) => (list && list.length ? `<ul class="dlr-files">${list.map((u) => `<li><a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.original_name || u.name)}</a> <span class="dlr-muted">${esc(fmtDay(u.uploaded_at || u.shared_at))}</span></li>`).join('')}</ul>` : '<p class="dlr-muted">No files.</p>');
  const back = () => `<button type="button" class="prod-backlink" id="dlrBack">‹ Back to ${esc((TABS.find(([k]) => k === st.tab) || [, 'the list'])[1])}</button>`;
  async function detailPane() {
    const { type, id } = st.detail;
    if (type === 'enquiry') {
      const e = await api(`/dealer-portal/enquiries/${encodeURIComponent(id)}`);
      if (e.claim) return `${back()}<div class="dlr-card"><h2>${esc(e.id)} ${pill(e.status === 'pending' ? 'duplicate_check' : e.status === 'accepted' ? 'linked' : 'not_accepted', e.status === 'pending' ? 'Duplicate check' : e.status === 'accepted' ? 'Linked to the existing enquiry' : 'Not accepted')}</h2>
        <p class="dlr-muted">This customer may already be registered with Technopac. Technopac reviews it and tells you the decision.</p><dl class="dlr-kv"><dt>Customer</dt><dd>${e.details.company ? `${esc(e.details.company)} (${esc(e.details.name)})` : esc(e.details.name)}</dd><dt>City</dt><dd>${esc(e.details.city)}</dd><dt>Requirement</dt><dd>${esc(e.details.description)}</dd><dt>Decision note</dt><dd>${esc(e.decision_note || '—')}</dd></dl>
        <h3>Messages</h3>${thread(e.messages)}${actionForm('enquiry', e.id)}</div>`;
      const c = e.customer; const r = e.requirement;
      const tl = (e.timeline || []);
      return `${back()}<div class="dlr-card"><h2>${esc(e.id)} · ${esc(c.company || c.name)} ${pill(e.stage, e.stage_label)}</h2>
        ${engineerCard(e)}
        <ol class="dlr-timeline" aria-label="Enquiry progress">${tl.map((s) => `<li class="${s.done ? 'done' : 'next'}${['closed', 'on_hold'].includes(s.key) ? ' stop' : ''}"><span class="dlr-tl-dot">${s.done ? icon('check', 12) : ''}</span><span class="dlr-tl-l">${esc(s.label)}</span><span class="dlr-tl-t">${s.done ? esc(s.at ? fmtDay(s.at) : '') : 'Next'}</span></li>`).join('')}</ol>
        <div class="dlr-grid">
        <dl class="dlr-kv"><dt>Contact</dt><dd>${esc(c.contact_person || '—')}</dd><dt>Phone</dt><dd>${esc(c.phone || '—')}</dd><dt>Email</dt><dd>${esc(c.email || '—')}</dd><dt>Location</dt><dd>${esc([c.address, c.city, c.state].filter(Boolean).join(', '))}</dd><dt>Industry</dt><dd>${esc(c.industry || '—')}</dd><dt>Submitted</dt><dd>${esc(fmtDay(e.submitted_at))}${e.registered_by ? ` by ${esc(e.registered_by)}` : ''}</dd></dl>
        <dl class="dlr-kv"><dt>Product</dt><dd>${esc(r.product_category || r.product || '—')}</dd><dt>Machine type</dt><dd>${esc(r.machine_type || '—')}</dd><dt>Application</dt><dd>${esc(r.application || '—')}</dd><dt>Capacity</dt><dd>${esc(r.capacity || '—')}</dd><dt>Quantity</dt><dd>${esc(r.quantity || '—')}</dd><dt>Timeline</dt><dd>${esc(r.timeline || '—')}</dd><dt>Requirement</dt><dd class="dlr-pre">${esc(r.description || '—')}</dd></dl></div>
        <h3>Quotation requests</h3>${(e.quote_requests || []).length ? e.quote_requests.map((x) => `<p class="dlr-line"><b>${esc(x.id)}</b> ${pill(x.key === 'sent' ? 'quotation_shared' : 'submitted', x.label)} <span class="dlr-muted">${esc(fmtDay(x.requested_at))}${x.quotation ? ` · ${esc(x.quotation)}` : ''}</span></p>`).join('') : '<p class="dlr-muted">None yet.</p>'}
        ${e.can_request_quote ? `<form class="dlr-inline-form" id="dlrQReq" data-lead="${esc(e.id)}"><input type="text" id="qr_notes" maxlength="1000" placeholder="What should the quotation cover? (optional)" aria-label="Quotation request notes"> <button type="submit" class="dlr-btn dlr-btn-primary" id="dlrReqQuote">Request Quotation</button></form>` : ''}
        <h3>Quotations</h3>${e.quotations.length ? e.quotations.map((q) => `<p class="dlr-line">${openBtn('quotation', q.id)} ${pill(q.status, q.status_label)} ${inr(q.price)}</p>`).join('') : '<p class="dlr-muted">None yet.</p>'}
        <h3>Orders</h3>${e.orders.length ? e.orders.map((o) => `<p class="dlr-line">${openBtn('order', o.id)} <span class="prod-pill">${esc(o.progress)}</span></p>`).join('') : '<p class="dlr-muted">None yet.</p>'}
        <h3>Files</h3>${files(e.uploads)}${uploadForm('enquiry', e.id)}
        <div class="dlr-actions"><button type="button" class="dlr-btn" data-newsvc="${esc(e.id)}">Raise a service request</button><button type="button" class="dlr-btn" data-newspare="${esc(e.id)}">Request spare parts</button></div>
        ${e.communications === false ? '' : `<h3>Messages with Technopac</h3>${thread(e.messages)}${actionForm('enquiry', e.id)}`}</div>`;
    }
    if (type === 'customer') {
      const c = await api(`/dealer-portal/customers/${encodeURIComponent(id)}`);
      return `${back()}<div class="dlr-card"><h2>${esc(c.company || c.name)}</h2><dl class="dlr-kv"><dt>Contact</dt><dd>${esc(c.name)}</dd><dt>Phone</dt><dd>${esc(c.phone || '—')}</dd><dt>Email</dt><dd>${esc(c.email || '—')}</dd><dt>City</dt><dd>${esc([c.city, c.state].filter(Boolean).join(', '))}</dd></dl>
        <h3>Enquiries</h3>${c.enquiries.map((e) => `<p class="dlr-line">${openBtn('enquiry', e.id)} ${pill(e.stage, e.stage_label)} <span class="dlr-muted">${esc(e.product_category || '')}</span></p>`).join('') || '<p class="dlr-muted">None.</p>'}
        <h3>Quotations</h3>${c.quotations.map((q) => `<p class="dlr-line">${openBtn('quotation', q.id)} ${pill(q.status, q.status_label)}</p>`).join('') || '<p class="dlr-muted">None.</p>'}
        <h3>Orders</h3>${c.orders.map((o) => `<p class="dlr-line">${openBtn('order', o.id)} <span class="prod-pill">${esc(o.progress)}</span></p>`).join('') || '<p class="dlr-muted">None.</p>'}
        <h3>Messages with Technopac</h3>${thread(c.messages)}${actionForm('customer', c.id)}</div>`;
    }
    if (type === 'quotation') {
      const q = await api(`/dealer-portal/quotations/${encodeURIComponent(id)}`);
      return `${back()}<div class="dlr-card"><h2>${esc(q.id)} · ${esc(q.customer)} ${pill(q.status, q.status_label)}</h2><dl class="dlr-kv"><dt>Product</dt><dd>${esc(q.product || '—')}</dd><dt>Specifications</dt><dd class="dlr-pre">${esc(q.specifications || '—')}</dd><dt>Quantity</dt><dd>${num(q.quantity)}</dd>
        ${q.price != null ? `<dt>Unit price</dt><dd>${inr(q.unit_price)}</dd><dt>Discount</dt><dd>${q.discount ? `${esc(q.discount.pct)}%` : '—'}</dd><dt>GST</dt><dd>${q.gst_pct != null ? `${esc(q.gst_pct)}%` : '—'}</dd><dt>Total (incl. GST)</dt><dd><b>${inr(q.price)}</b></dd>` : '<dt>Price</dt><dd>Shared by your Technopac representative</dd>'}
        <dt>Version</dt><dd>${num(q.version)}${q.versions && q.versions.length ? ` <span class="dlr-muted">(earlier: ${q.versions.map((x) => `v${num(x.version)}`).join(', ')})</span>` : ''}${q.revision_in_progress ? '<br><span class="prod-pill prod-p-amber">A revised version is being prepared</span> <span class="dlr-muted">You see the version that was sent. The PDF returns when Technopac sends the revision.</span>' : ''}</dd><dt>Sent on</dt><dd>${esc(fmtDay(q.sent_at))}</dd><dt>Valid till</dt><dd>${esc(fmtDay(q.valid_till))}</dd><dt>Payment terms</dt><dd>${esc(q.payment_terms || '—')}${q.payment_plan ? `<br>${q.payment_plan.map((x) => `${esc(x.label)}${x.pct ? ` ${esc(x.pct)}%` : ''}`).join(' · ')}` : ''}</dd>
        <dt>Delivery terms</dt><dd>${esc(q.delivery_terms)}</dd><dt>Warranty</dt><dd>${esc(q.warranty_terms)}</dd></dl>
        <div class="dlr-actions">${q.pdf ? `<a class="dlr-btn" href="${esc(q.pdf)}" target="_blank" rel="noopener">Download PDF</a>` : ''}${q.can_acknowledge ? `<button type="button" class="dlr-btn dlr-btn-primary" data-ack="${esc(q.id)}">Acknowledge receipt</button>` : (q.acknowledged ? '<span class="prod-pill prod-p-green">Acknowledged</span>' : '')}</div>
        <h3>Messages with Technopac</h3>${thread(q.messages)}${actionForm('quotation', q.id)}</div>`;
    }
    if (type === 'order') {
      const o = await api(`/dealer-portal/orders/${encodeURIComponent(id)}`);
      return `${back()}<div class="dlr-card"><h2>${esc(o.id)} · ${esc(o.customer)} <span class="prod-pill">${esc(o.progress)}</span></h2>
        <ol class="dlr-timeline" aria-label="Order progress">${o.progress_steps.map((s, i, all) => `<li class="${s.done ? 'done' : i === all.findIndex((x) => !x.done) ? 'next' : ''}"><span class="dlr-tl-dot">${s.done ? icon('check', 12) : ''}</span><span class="dlr-tl-l">${esc(s.label)}</span></li>`).join('')}</ol>
        <dl class="dlr-kv"><dt>Product</dt><dd>${esc(o.item || '—')}</dd><dt>Quantity</dt><dd>${num(o.quantity)}</dd><dt>Ordered</dt><dd>${esc(fmtDay(o.order_date))}</dd>${o.value != null ? `<dt>Order value</dt><dd>${inr(o.value)}</dd>` : ''}<dt>Quotation</dt><dd>${o.quote_id ? esc(o.quote_id) : '—'}</dd>
        <dt>Expected delivery</dt><dd>${esc(fmtDay(o.expected_delivery))}</dd><dt>Dispatch</dt><dd>${pill(o.dispatch_status, o.dispatch_label)}${o.dispatch ? ` ${esc(fmtDay(o.dispatch.date))}${o.dispatch.carrier ? ` · ${esc(o.dispatch.carrier)}` : ''}${o.dispatch.reference ? ` · LR ${esc(o.dispatch.reference)}` : ''}` : ''}</dd>
        <dt>Installation</dt><dd>${esc(String(o.installation || 'pending').replace(/_/g, ' '))}${o.installation_date ? ` · ${esc(fmtDay(o.installation_date))}` : ''}</dd>${o.payment_status ? `<dt>Payment</dt><dd>${esc(o.payment_status)}</dd>` : ''}</dl>
        <dl class="dlr-kv"><dt>Delivery</dt><dd>${o.delivered_on ? `Delivered on ${esc(fmtDay(o.delivered_on))} <span class="dlr-muted">(recorded by Technopac)</span>` : o.dispatch ? 'Not yet recorded by Technopac' : '—'}${o.acknowledged_at ? `<br><span class="dlr-muted">You acknowledged the customer's delivery on ${esc(fmtDay(o.acknowledged_at))}</span>` : ''}</dd></dl>
        ${o.dispatch && !o.acknowledged_at ? `<div class="dlr-actions"><button type="button" class="dlr-btn" data-delivered="${esc(o.id)}">Acknowledge customer delivery</button><span class="dlr-muted">Optional. Technopac records the official delivery; this only tells Technopac the customer has it.</span></div>` : ''}
        <h3>Documents</h3>${files(o.documents)}${uploadForm('order', o.id)}
        <h3>Messages with Technopac</h3>${thread(o.messages)}${actionForm('order', o.id)}</div>`;
    }
    if (type === 'service') {
      const s = await api(`/dealer-portal/service/${encodeURIComponent(id)}`);
      return `${back()}<div class="dlr-card"><h2>${esc(s.id)} · ${esc(s.customer)} ${pill(s.status, s.status_label)}</h2><dl class="dlr-kv"><dt>Product</dt><dd>${esc(s.product || '—')}</dd><dt>Serial</dt><dd>${esc(s.machine_serial || '—')}</dd><dt>Issue</dt><dd>${esc(s.category || '—')}</dd>${s.machine ? `<dt>Machine</dt><dd>${esc(s.machine.model)}${s.machine.serial_number ? ` · ${esc(s.machine.serial_number)}` : ''}</dd><dt>Warranty</dt><dd>${esc(s.machine.warranty_label)}</dd>` : ''}<dt>Priority</dt><dd>${esc(s.priority || '—')}</dd>
        <dt>Problem</dt><dd class="dlr-pre">${esc(s.description || '—')}</dd><dt>Visit</dt><dd>${esc(fmtDay(s.visit_date))}</dd><dt>Raised</dt><dd>${esc(fmtDay(s.submitted_at))}</dd>${s.resolution ? `<dt>Resolution</dt><dd class="dlr-pre">${esc(s.resolution)}</dd>` : ''}</dl>
        <h3>Files</h3>${files(s.uploads)}${uploadForm('service', s.id)}
        <h3>Messages with Technopac</h3>${thread(s.messages)}${actionForm('service', s.id, ['resolved', 'closed'].includes(s.status) ? ['reopen'] : [])}</div>`;
    }
    if (type === 'spare') {
      const r = await api(`/dealer-portal/spares?size=200`); const x = r.rows.find((y) => y.id === id); if (!x) throw new Error('Request not found');
      return `${back()}<div class="dlr-card"><h2>${esc(x.id)} · ${esc(x.part_name || '')} ${pill(x.status_key || 'submitted', x.status)}</h2><dl class="dlr-kv"><dt>Customer</dt><dd>${esc(x.customer || '—')}</dd><dt>Part number</dt><dd>${esc(x.part_number || '—')}</dd><dt>Quantity</dt><dd>${num(x.quantity)}</dd><dt>Urgency</dt><dd>${esc(x.urgency || 'normal')}</dd>
        <dt>Machine serial</dt><dd>${esc(x.machine_serial || '—')}</dd><dt>Related ticket</dt><dd>${esc(x.ticket || '—')}</dd><dt>Note from Technopac</dt><dd>${esc(x.status_detail || '—')}</dd><dt>Raised</dt><dd>${esc(fmtDay(x.requested_at))}</dd></dl>
        <h3>Files</h3>${uploadForm('spare', x.id)}<h3>Messages with Technopac</h3>${actionForm('spare', x.id)}</div>`;
    }
    return back();
  }

  /* ------------------------------------------------------------------ events */
  const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
  async function upload(type, id, file, category) {
    const f = new FormData(); f.append('file', file); if (category) f.append('category', category);
    return api(`/dealer-portal/uploads/${type}/${encodeURIComponent(id || '-')}`, { method: 'POST', body: f });
  }
  async function guard(btn, fn) { if (btn) btn.disabled = true; err(''); try { await fn(); } catch (x) { err(x.message || 'Something went wrong.'); } finally { if (btn) btn.disabled = false; } }
  function wire(pane) {
    pane.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => { st.detail = { type: b.dataset.open, id: b.dataset.id }; render(); window.scrollTo(0, 0); }));
    pane.querySelector('#dlrBack')?.addEventListener('click', () => { st.detail = null; render(); });
    pane.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => { let f = {}; try { f = JSON.parse(b.dataset.filter || '{}'); } catch (_) { f = {}; } if (st.tab === 'dashboard' && ['enquiries', 'quotations', 'orders'].includes(b.dataset.tab)) Object.assign(f, { period: st.period, from: st.from, to: st.to }); go(b.dataset.tab, f); }));
    // 12 Dec 2026 design: quick actions / View All, sub tabs, catalogue, reports.
    pane.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
    pane.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', () => { st.q = { sub: b.dataset.sub }; render(); }));
    pane.querySelectorAll('[data-prod]').forEach((b) => b.addEventListener('click', () => { st.q.prod = b.dataset.prod || ''; render(); window.scrollTo(0, 0); }));
    pane.querySelectorAll('[data-regprod]').forEach((b) => b.addEventListener('click', () => { st.regForm = null; go('register', { product: b.dataset.regprod }); }));
    pane.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', () => { st.q.report = b.dataset.report; render(); }));
    let t; const s = pane.querySelector('#dlrSearch');
    if (s) s.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q.search = s.value.trim(); st.q.page = 1; render().then(() => { const n = document.getElementById('dlrSearch'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 350); });
    pane.querySelector('#dlrFilter')?.addEventListener('change', (e) => { st.q[e.target.dataset.key] = e.target.value; st.q.page = 1; delete st.q.prod; render(); });
    const dashP = pane.querySelector('#dlrPeriod')?.dataset.dash === '1';
    pane.querySelector('#dlrPeriod')?.addEventListener('change', (e) => { if (dashP) st.period = e.target.value; else { st.q.period = e.target.value; st.q.page = 1; } render(); });
    ['dlrFrom', 'dlrTo'].forEach((idx) => pane.querySelector(`#${idx}`)?.addEventListener('change', () => { const f = val('dlrFrom'); const t2 = val('dlrTo'); if (dashP) { st.from = f; st.to = t2; } else { st.q.from = f; st.q.to = t2; st.q.page = 1; } if (f && t2) render(); }));
    pane.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { st.q.page = Number(b.dataset.page); render(); }));
    pane.querySelector('#dlrNewSvc')?.addEventListener('click', () => { st.q.newService = 1; render(); });
    pane.querySelector('#dlrNewSpare')?.addEventListener('click', () => { st.q.newSpare = 1; render(); });
    pane.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => { delete st.q[b.dataset.cancel]; render(); }));
    pane.querySelectorAll('[data-newsvc]').forEach((b) => b.addEventListener('click', () => go('service', { newService: 1, lead: b.dataset.newsvc })));
    pane.querySelectorAll('[data-newspare]').forEach((b) => b.addEventListener('click', () => go('spares', { newSpare: 1, lead: b.dataset.newspare })));

    const reg = pane.querySelector('#dlrRegForm');
    if (reg) {
      const collect = () => { const o = {}; ['name', 'company', 'contact_person', 'phone', 'email', 'address', 'city', 'state', 'pincode', 'industry', 'product_category', 'machine_type', 'application', 'capacity', 'quantity', 'timeline', 'budget', 'description', 'requirements'].forEach((k) => { o[k] = val(`rg_${k}`); }); return o; };
      const submit = async (confirm, newReq) => {
        const body = collect(); st.regForm = body; const file = (document.getElementById('rg_file') || {}).files?.[0];
        const miss = [['name', 'customer name'], ['phone', 'mobile number'], ['city', 'city'], ['state', 'state'], ['product_category', 'product category'], ['description', 'requirement description']].filter(([k]) => !body[k]).map(([, l]) => l);
        if (miss.length) { err(`Fill in: ${miss.join(', ')}`); return; }
        if (body.phone.replace(/\D/g, '').length < 10) { err('Enter a 10-digit mobile number.'); return; }
        try {
          const out = await api('/dealer-portal/enquiries', { method: 'POST', body: { ...body, quantity: body.quantity || undefined, confirm_duplicate: confirm || undefined, new_requirement: newReq ? true : undefined, repeat_reason: newReq ? newReq.reason || undefined : undefined } });
          if (file && !out.duplicate_check) { try { await upload('enquiry', out.id, file, 'enquiry attachment'); } catch (x) { toastOk(`Registered, but the file could not be uploaded: ${x.message}`); } }
          st.regForm = null; st.regDup = null; cache.custList = null; toastOk(out.duplicate_check ? `Sent for a Technopac duplicate check: ${out.id}` : `Enquiry registered: ${out.id}`);
          st.tab = 'enquiries'; st.q = {}; st.detail = { type: 'enquiry', id: out.id }; render();
        } catch (x) {
          if (x.data && ['POSSIBLE_DUPLICATE', 'DUPLICATE_YOURS', 'DUPLICATE_SUBMISSION', 'RETURNING_CUSTOMER', 'REPEAT_REASON_REQUIRED'].includes(x.data.code)) {
            const keep = st.regDup && st.regDup.code === 'RETURNING_CUSTOMER' && x.data.code === 'REPEAT_REASON_REQUIRED' ? { previous_enquiry: st.regDup.previous_enquiry, reason_required: true } : {};
            st.regDup = { ...keep, ...x.data, error: x.message, repeat_reason: newReq ? newReq.reason : '' }; render(); return;
          }
          err(x.message || 'Could not register the enquiry.');
        }
      };
      reg.addEventListener('submit', (e) => { e.preventDefault(); guard(reg.querySelector('[type=submit]'), () => submit(false)); });
      pane.querySelector('#rgConfirm')?.addEventListener('click', (e) => guard(e.target, () => submit(true)));
      pane.querySelector('#rgNewReq')?.addEventListener('click', (e) => guard(e.target, () => submit(false, { reason: val('rgRepeatReason') })));
    }
    pane.querySelector('#dlrQReq')?.addEventListener('submit', (e) => {
      e.preventDefault(); const fm = e.currentTarget;
      guard(fm.querySelector('[type=submit]'), async () => {
        const out = await api(`/dealer-portal/enquiries/${encodeURIComponent(fm.dataset.lead)}/quote-request`, { method: 'POST', body: { notes: val('qr_notes') } });
        toastOk(`Quotation requested: ${out.id}. ${out.status}.`); render();
      });
    });
    const svLead = pane.querySelector('#sv_lead');
    if (svLead) {
      const loadMachines = async () => {
        const sel = document.getElementById('sv_machine'); const box = document.getElementById('sv_warranty'); if (!sel) return;
        if (!svLead.value) { sel.innerHTML = '<option value="">Choose the customer first</option>'; box.hidden = true; return; }
        let rows = []; try { rows = (await api(`/dealer-portal/machines?lead_id=${encodeURIComponent(svLead.value)}`)).rows; } catch (_) { rows = []; }
        sel.innerHTML = `<option value="">${rows.length ? 'Choose the machine' : 'No registered machine for this customer'}</option>${rows.map((m) => `<option value="${esc(m.id)}">${esc(m.model)}${m.serial_number ? ` · ${esc(m.serial_number)}` : ''}</option>`).join('')}`;
        const show = () => { const m = rows.find((x) => x.id === sel.value); box.hidden = !m; if (m) box.innerHTML = `<span>Warranty</span><div>${pill(m.warranty_status === 'active' ? 'resolved' : m.warranty_status === 'expired' ? 'lost' : 'submitted', m.warranty_label)}${m.warranty_terms ? ` <span class="dlr-muted">${esc(m.warranty_terms)}</span>` : ''}<div class="dlr-muted">Technopac decides every warranty claim.</div></div>`; };
        sel.onchange = show; show();
      };
      svLead.addEventListener('change', loadMachines); loadMachines();
    }
    pane.querySelector('#dlrSvcForm')?.addEventListener('submit', (e) => {
      e.preventDefault(); const f = e.target;
      guard(f.querySelector('[type=submit]'), async () => {
        if (!val('sv_lead') || !val('sv_cat')) throw new Error('Choose the customer and the issue category.');
        if (val('sv_desc').length < 10) throw new Error('Describe the problem (at least 10 characters).');
        if (val('sv_cat') === 'warranty' && !val('sv_machine') && !val('sv_serial')) throw new Error('For a warranty claim choose the registered machine or enter its serial number.');
        const out = await api('/dealer-portal/service', { method: 'POST', body: { machine_id: val('sv_machine') || undefined, lead_id: val('sv_lead'), product: val('sv_product'), machine_serial: val('sv_serial'), installation_date: val('sv_inst'), category: val('sv_cat'), priority: val('sv_pri'), contact: val('sv_contact'), location: val('sv_loc'), description: val('sv_desc') } });
        const file = document.getElementById('sv_file').files[0]; if (file && out.ticket) await upload('service', out.ticket, file, 'service attachment');
        toastOk(`Service request registered: ${out.ticket}`); delete st.q.newService; st.detail = { type: 'service', id: out.ticket }; render();
      });
    });
    pane.querySelector('#dlrNewAmc')?.addEventListener('click', () => { st.q.newAmc = 1; delete st.q.newService; render(); });
    const amForm = pane.querySelector('#dlrAmcForm');
    if (amForm) {
      const sync = () => { const ren = val('am_kind') === 'renewal'; amForm.querySelectorAll('.dlr-amc-new').forEach((x) => { x.hidden = ren; }); amForm.querySelectorAll('.dlr-amc-ren').forEach((x) => { x.hidden = !ren; }); };
      document.getElementById('am_kind').addEventListener('change', sync); sync();
      amForm.addEventListener('submit', (e) => {
        e.preventDefault();
        guard(amForm.querySelector('[type=submit]'), async () => {
          const kind = val('am_kind');
          if (kind === 'new' && !val('am_order')) throw new Error('Choose the customer machine.');
          if (kind === 'renewal' && !val('am_amc')) throw new Error('Choose the AMC contract to renew.');
          const body = kind === 'new' ? { kind, order_id: val('am_order'), coverage: val('am_cov') || undefined, visits_per_year: val('am_visits') || undefined, duration_months: val('am_months') || undefined, notes: val('am_notes') } : { kind, amc_id: val('am_amc'), notes: val('am_notes') };
          const out = await api('/dealer-portal/amc', { method: 'POST', body });
          toastOk(`AMC enquiry registered: ${out.id}`); delete st.q.newAmc; render();
        });
      });
    }
    pane.querySelector('#dlrSpareForm')?.addEventListener('submit', (e) => {
      e.preventDefault(); const f = e.target;
      guard(f.querySelector('[type=submit]'), async () => {
        if (!val('sp_lead') || !val('sp_part')) throw new Error('Choose the customer and enter the part name.');
        const out = await api('/dealer-portal/spares', { method: 'POST', body: { lead_id: val('sp_lead'), machine_serial: val('sp_serial'), part_name: val('sp_part'), part_number: val('sp_pno'), quantity: Number(val('sp_qty')), urgency: val('sp_urg'), related_ticket: val('sp_ticket') || undefined, description: val('sp_desc'), request_quote: !!(document.getElementById('sp_quote') || {}).checked } });
        const file = document.getElementById('sp_file').files[0]; if (file) await upload('spare', out.id, file, 'part photo');
        toastOk(`Spare parts request sent: ${out.id}`); delete st.q.newSpare; render();
      });
    });
    pane.querySelectorAll('form[data-msg] .dlr-kind').forEach((sel) => sel.addEventListener('change', () => {
      const f = sel.closest('form'); const issue = sel.value === 'delivery_issue'; const w = f.querySelector('.dlr-cat-wrap'); if (w) { w.hidden = !issue; w.style.display = issue ? '' : 'none'; }
      const t = f.querySelector('.dlr-topic'); if (t) t.closest('label').style.display = issue ? 'none' : '';
    }));
    pane.querySelectorAll('form[data-msg]').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(f.querySelector('[type=submit]'), async () => {
        const body = f.querySelector('.dlr-body').value.trim(); if (body.length < 3) throw new Error('Write the details.');
        const kindV = f.querySelector('.dlr-kind').value; const catV = f.querySelector('.dlr-cat')?.value || '';
        if (kindV === 'delivery_issue' && !catV) throw new Error('Choose what is wrong with the delivery.');
        await api('/dealer-portal/messages', { method: 'POST', body: { entity_type: f.dataset.msg, entity_id: f.dataset.id, kind: kindV, topic: kindV === 'delivery_issue' ? undefined : (f.querySelector('.dlr-topic')?.value || undefined), category: catV || undefined, body } });
        toastOk('Sent to Technopac'); render();
      });
    }));
    pane.querySelectorAll('form[data-up]').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault(); const file = f.querySelector('input[type=file]').files[0];
      guard(f.querySelector('[type=submit]'), async () => { if (!file) throw new Error('Choose a file.'); await upload(f.dataset.up, f.dataset.id, file); toastOk('File uploaded'); render(); });
    }));
    pane.querySelector('#dlrGenUpload')?.addEventListener('submit', (e) => {
      e.preventDefault(); const file = document.getElementById('gu_file').files[0];
      guard(e.target.querySelector('[type=submit]'), async () => { if (!file) throw new Error('Choose a file.'); await upload('general', null, file, val('gu_cat')); toastOk('File uploaded'); render(); });
    });
    pane.querySelectorAll('[data-ack]').forEach((b) => b.addEventListener('click', () => guard(b, async () => { await api('/dealer-portal/messages', { method: 'POST', body: { entity_type: 'quotation', entity_id: b.dataset.ack, kind: 'acknowledged' } }); toastOk('Quotation acknowledged'); render(); })));
    pane.querySelectorAll('[data-delivered]').forEach((b) => b.addEventListener('click', () => guard(b, async () => {
      if (!window.confirm('Tell Technopac that the customer has received this machine? This does not change the official delivery record.')) return;
      await api('/dealer-portal/messages', { method: 'POST', body: { entity_type: 'order', entity_id: b.dataset.delivered, kind: 'delivery_ack' } }); toastOk('Delivery acknowledged'); render();
    })));
    pane.querySelector('#dlrReadAll')?.addEventListener('click', (e) => guard(e.target, async () => { await api('/notifications/mark-all-read', { method: 'POST' }); render(); }));
    pane.querySelectorAll('[data-read]').forEach((b) => b.addEventListener('click', () => guard(b, async () => { await api(`/notifications/${b.dataset.read}/read`, { method: 'PATCH' }); render(); })));
    pane.querySelector('#dlrProfile')?.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(e.target.querySelector('[type=submit]'), async () => {
        const body = {}; ['contact_person', 'name', 'legal_name', 'email', 'phone', 'address', 'city', 'state', 'gst_number'].forEach((k) => { const el = document.getElementById(`pf_${k}`); if (el && !el.disabled) body[k] = el.value.trim(); });
        body.reason = val('pf_reason');
        const out = await api('/dealer-portal/profile', { method: 'PUT', body });
        toastOk(out.pending_approval.length ? `Sent to Technopac for approval: ${out.pending_approval.join(', ').replace(/_/g, ' ')}` : 'Saved'); render();
      });
    });
  }

  // Navigation (12 Dec 2026): the 13 sections are the sidebar menu (sh-nav-ui.js DEALER_MENU); the portal is the landing screen.
  let navDone = false;
  function applyNav() {
    const on = isDealer();
    document.body.classList.toggle('dlr-nav', on);
    document.getElementById('dlrRail')?.remove();
    if (!on) { navDone = false; return; }
    navDone = true;
    const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = 'Dealer Portal';
    open('dashboard');
    setTimeout(navSync, 300); setTimeout(navCue, 400);
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__dlr) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { setTimeout(applyNav, 0); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__dlr = true;
  }
  // The dealer start-up is quick (app.js bootInner): if sign-in finished before this file loaded, attach now / on load.
  const late = () => { if (isDealer() && !navDone) applyNav(); };
  if (document.readyState !== 'loading') late(); else document.addEventListener('DOMContentLoaded', () => { late(); setTimeout(late, 500); });
})();
