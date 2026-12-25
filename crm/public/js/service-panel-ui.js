/* Service panels (24 Oct 2026). Loaded after app.js; other roles see no change.
 *  Service Desk (spec 2.8 Service Manager, 2.10 Support / Service Coordinator) takes over "Service & SLA": queue tiles
 *  (New / unassigned, SLA overdue, Open, Awaiting closure, Disputed, Repeat complaints, Closed 30 days, All), a ticket
 *  table and a ticket panel (customer, machine, warranty, AMC, engineer, diagnosis read-only, machine history) with
 *  priority, assign / reassign, schedule visit, close (customer confirmation or manager review) and reopen. The Service
 *  Manager also gets an Approvals section (spare-part requests, repair estimates) and service revenue.
 *  AMC Desk (spec 2.11 AMC Coordinator) takes over "AMC": renewal windows, preventive visits and AMC-eligible machines,
 *  with renewal decisions, renew and visit reschedule / reassign.
 * Data: /api/service-panel; actions reuse /api/service-complaints, /api/amc, /api/spares and /api/service-estimates. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const tier = () => (me() || {}).tier;
  // 24 Nov 2026: the Super Admin (More modules → Service tickets) gets the same Service Desk (the server already allowed it).
  const isDesk = () => ['service_manager', 'support', 'super_admin'].includes(tier());
  const isAmc = () => tier() === 'amc_coordinator';
  // 24 Nov 2026 (Service Coordinator review): the auto-assign reason was a long sentence that made every row tall;
  // the table shows a short form, the full reason stays on hover.
  const shortWhy = (r) => /unavailable|not checked in/i.test(r) ? 'No engineer checked in' : /certified for product/i.test(r) ? 'No engineer for this machine' : /covers city/i.test(r) ? 'No engineer for this city' : /No active service engineer/i.test(r) ? 'No engineer in this state' : /territory/i.test(r) ? 'Outside our states' : r;
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const fmtDay = (v) => { if (!v) return '—'; const d = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const iso = (d) => d.toISOString().slice(0, 10);
  const P = {
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    done: '<path d="M20 6 9 17l-5-5"/>', list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  const DESK_TILES = [['unassigned', 'New / unassigned', 'inbox', 'blue', 'waiting for an engineer'], ['overdue', 'SLA overdue', 'clock', 'red', 'past the response deadline'], ['open', 'Open', 'tool', 'teal', 'assigned or in progress'],
    ['awaiting_closure', 'Awaiting closure', 'check', 'amber', 'resolved, to confirm'], ['disputed', 'Disputed', 'alert', 'purple', 'reopened by the customer'], ['repeat', 'Repeat complaints', 'repeat', 'amber', 'same machine in 90 days'],
    ['closed', 'Closed', 'done', 'green', 'in the last 30 days'], ['all', 'All tickets', 'list', 'slate', 'in your area']];
  const AMC_TILES = [['requests', 'New AMC requests', 'inbox', 'blue', 'from salesmen, chatbot or website'], ['due30', 'Renewal in 30 days', 'clock', 'red', 'contracts expiring soon'], ['due90', 'Renewal in 31-90 days', 'calendar', 'amber', 'plan the proposal'], ['expired', 'Expired', 'alert', 'purple', 'not renewed'],
    ['visits_due', 'Visits due', 'tool', 'blue', 'preventive, next 30 days'], ['visits_overdue', 'Visits overdue', 'clock', 'red', 'past the scheduled date'], ['visits_done', 'Visits done', 'done', 'green', 'in the last 30 days'],
    ['eligible', 'AMC-eligible machines', 'shield', 'teal', 'installed, no active AMC'], ['all', 'All contracts', 'list', 'slate', 'in your area']];
  const ST = { new: ['New', 'blue'], assigned: ['Assigned', 'teal'], in_progress: ['In progress', 'teal'], resolved: ['Resolved', 'amber'], closed: ['Closed', 'green'] };
  const PR = { urgent: ['Emergency', 'late'], high: ['High', 'amber'], normal: ['Normal', 'slate'], low: ['Low', 'slate'] };
  const SLA = { overdue: ['SLA overdue', 'late'], due_soon: ['Due in 4 h', 'amber'], on_track: ['On track', 'green'], met: ['Met', 'green'], breached: ['Breached', 'late'], not_set: ['No SLA', 'slate'], waiting: ['Waiting for an engineer', 'amber'], waiting_late: ['Waiting · past response time', 'late'] };
  const pill = (map, k) => { const [l, t] = map[k] || [k || '—', 'slate']; return `<span class="prod-pill prod-p-${t}">${esc(l)}</span>`; };

  const state = { desk: { queue: null, page: 1, search: '', sel: null }, amc: { queue: null, page: 1, search: '' } };
  let deskData = null; let amcData = null; let busy = false;

  function takeover(viewId, rootId, cls) {
    const v = document.getElementById(viewId); if (!v) return null;
    let r = document.getElementById(rootId);
    if (!r) { r = document.createElement('div'); r.id = rootId; r.className = 'prod-root svc-root'; v.insertBefore(r, v.firstChild); }
    v.classList.add(cls);
    return r;
  }
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const tiles = (defs, counts, cur, attr) => defs.map(([key, label, ic, tone, foot]) => `<button type="button" role="tab" aria-selected="${cur === key}" class="prod-kpi prod-t-${tone} ${cur === key ? 'active' : ''}" ${attr}="${key}">
      <span class="prod-kpi-ic">${icon(ic, 20)}</span><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(label)}</span><span class="prod-kpi-v">${num(counts[key])}</span><span class="prod-kpi-f">${esc(foot)}</span></span></button>`).join('');
  function pager(d, attr) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="prod-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `${attr}="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    let out = btn(d.page - 1, '‹', 'Previous page', d.page <= 1);
    for (let p = Math.max(1, d.page - 2); p <= Math.min(d.pages, d.page + 2); p++) out += btn(p, p, `Page ${p}`, false, p === d.page);
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    return `<div class="prod-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)}</span><span class="prod-pages">${out + btn(d.page + 1, '›', 'Next page', d.page >= d.pages)}</span></div>`;
  }
  const say = (id, t, tone) => { const el = document.getElementById(id); if (el) { el.className = t ? `prod-status prod-status-${tone || 'info'}` : ''; el.textContent = t || ''; } };

  /* ============================================================== Service Desk */
  function deskShell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    const manager = tier() === 'service_manager';
    r.innerHTML = `<header class="prod-head"><div><h1>Service Desk</h1><p class="prod-sub">${manager ? 'Assign engineers, watch SLAs, review and close tickets, and approve spare parts and repair estimates.' : 'Register service calls, check warranty and AMC, forward tickets for assignment and follow up until the customer confirms.'}</p></div>
        <div class="prod-head-ctl"><button type="button" class="btn btn-primary prod-btn-primary" id="svcNewTicket">${icon('plus', 16)} Register a ticket</button></div></header>
      <div id="svcStatus" role="status" aria-live="polite"></div>
      <div class="prod-kpis" id="svcKpis" role="tablist" aria-label="Ticket queues"></div><div id="svcChips"></div>
      <div class="svc-layout"><div class="svc-main" id="svcMain"></div><aside class="card svc-panel" id="svcPanel" aria-label="Ticket details"></aside></div>
      <div id="svcApprovals"></div>`;
    document.getElementById('svcNewTicket').onclick = () => document.getElementById('newServiceComplaintBtn')?.click();
  }
  async function loadDesk(opts = {}) {
    if (busy) return; busy = true;
    const s = state.desk; const qs = new URLSearchParams({ page: String(s.page) }); if (s.queue) qs.set('queue', s.queue); if (s.search) qs.set('search', s.search);
    if (!deskData) document.getElementById('svcKpis').innerHTML = '<div class="prod-kpi prod-skel"></div>'.repeat(8);
    try {
      deskData = await api(`/service-panel/desk?${qs}`); s.queue = deskData.queue; s.page = deskData.page; say('svcStatus', ''); renderDesk();
      const keep = s.sel && deskData.items.some((t) => t.id === s.sel);
      // A background refresh keeps the open ticket as it is while the user is working in it (typing a reason, choosing an engineer).
      const panel = document.getElementById('svcPanel');
      const editing = opts.background && keep && panel && panel.dataset.ticket === s.sel && panel.contains(document.activeElement) && document.activeElement !== panel;
      if (editing) { /* leave the panel untouched */ } else if (keep || deskData.items[0]) selectTicket(keep ? s.sel : deskData.items[0].id); else document.getElementById('svcPanel').innerHTML = '<div class="prod-empty">No ticket selected.</div>';
    } catch (e) { say('svcStatus', e.status === 403 ? 'You do not have access to the Service Desk.' : `Could not load the Service Desk: ${e.message || 'error'}.`, 'error'); }
    finally { busy = false; }
  }
  function renderDesk() {
    const d = deskData; const k = d.kpis; const s = state.desk;
    document.getElementById('svcKpis').innerHTML = tiles(DESK_TILES, d.counts, d.queue, 'data-q');
    document.querySelectorAll('#svcKpis [data-q]').forEach((b) => b.addEventListener('click', () => { s.queue = b.dataset.q; s.page = 1; s.sel = null; loadDesk(); }));
    const chip = (label, value, tone) => `<li class="prod-chip ${value ? `prod-chip-${tone}` : ''}"><b>${value}</b> ${esc(label)}</li>`;
    document.getElementById('svcChips').innerHTML = `<ul class="prod-chips" aria-label="At a glance">${chip('urgent tickets open', num(k.urgent_open), 'red')}${chip('open tickets under warranty', num(k.warranty_open), 'amber')}
      ${d.role === 'manager' ? `${chip('spare-part requests to approve', num(k.spares_pending), 'purple')}${chip('repair estimates to approve', num(k.estimates_pending), 'purple')}${chip('AMC renewals in 30 days', num(k.amc_due_30), 'amber')}${chip('service revenue in 30 days (accepted estimates)', inr(k.service_revenue_30d), 'slate')}` : ''}</ul>`;
    document.getElementById('svcMain').innerHTML = `<section class="card prod-list" aria-label="Tickets">
      <form class="prod-filters" id="svcSearchForm" role="search"><h2>${esc((DESK_TILES.find((t) => t[0] === d.queue) || [])[1] || 'Tickets')} <span class="prod-count">${num(d.total)}</span></h2>
        <label class="prod-search">${icon('search', 16)}<input type="search" id="svcSearch" placeholder="Search ticket, customer, phone, serial..." value="${esc(s.search)}" aria-label="Search tickets"></label>
        <button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Search</button></form>
      ${d.items.length ? `<div class="prod-table-wrap"><table class="prod-table"><thead><tr><th scope="col">Ticket</th><th scope="col">Machine</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">SLA</th><th scope="col">Engineer</th><th scope="col">Cover</th></tr></thead><tbody>
        ${d.items.map((t) => `<tr data-t="${esc(t.id)}" class="${s.sel === t.id ? 'svc-sel' : ''}"><th scope="row"><button type="button" class="prod-link" data-open="${esc(t.id)}">${esc(t.customer)}</button><div class="prod-muted">${esc(t.id)} · ${esc(t.city || t.state || '')} · ${num(t.age_hours)} h</div></th>
          <td class="prod-wrap">${esc(t.product || '—')}${t.serial ? `<div class="prod-muted">${esc(t.serial)}</div>` : ''}${t.repeat_count ? `<div class="prod-bad">${num(t.repeat_count)} other ticket${t.repeat_count > 1 ? 's' : ''} in 90 days</div>` : ''}</td>
          <td>${pill(PR, t.priority)}</td><td>${pill(ST, t.status)}${t.disputed ? ' <span class="prod-pill prod-p-purple">Disputed</span>' : ''}</td><td>${pill(SLA, t.sla)}</td>
          <td class="prod-wrap">${t.engineer ? esc(t.engineer) : `<span class="prod-bad">Unassigned</span>${t.unassigned_reason ? `<div class="prod-muted" title="${esc(t.unassigned_reason)}">${esc(shortWhy(t.unassigned_reason))}</div>` : ''}`}</td>
          <td class="prod-nowrap">${t.warranty ? `<div>Warranty: ${esc(t.warranty.status)}</div>` : ''}${t.amc ? `<div>AMC: ${esc(t.amc.status)}</div>` : ''}${!t.warranty && !t.amc ? '<span class="prod-muted">None found</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No tickets in this queue.</div>'}
      ${pager(d, 'data-pg')}</section>`;
    const M = document.getElementById('svcMain');
    document.getElementById('svcSearchForm').onsubmit = (e) => { e.preventDefault(); s.search = document.getElementById('svcSearch').value.trim(); s.page = 1; loadDesk(); };
    M.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { s.page = Number(b.dataset.pg); loadDesk(); }));
    M.querySelectorAll('tr[data-t]').forEach((tr) => tr.addEventListener('click', () => selectTicket(tr.dataset.t)));
    renderApprovals();
  }
  // Company approval policy (20 Nov 2026): only the Super Admin gives final approvals; the Service Manager recommends.
  const finalOk = () => (typeof window.mayGiveFinalApproval === 'function' ? window.mayGiveFinalApproval() : true);
  function renderApprovals() {
    const d = deskData; const host = document.getElementById('svcApprovals');
    if (d.role !== 'manager') { host.innerHTML = ''; return; }
    host.innerHTML = `<section class="card prod-pane" aria-labelledby="svcApprT"><h3 id="svcApprT">Approvals</h3>
      <h3>Spare-part requests <span class="prod-count">${num(d.spares.length)}</span></h3>
      ${d.spares.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Request</th><th scope="col">Part</th><th scope="col">Qty</th><th scope="col">In stock</th><th scope="col">For</th><th scope="col">Requested by</th><th scope="col">Decision</th></tr></thead><tbody>
        ${d.spares.map((r) => `<tr><th scope="row">${esc(r.id)}<div class="prod-muted">${esc(fmtDay(r.created_at))}</div></th><td class="prod-wrap">${esc(r.part)}<div class="prod-muted">${esc(r.sku || '')}</div></td><td>${num(r.qty)}</td><td class="${r.in_stock < r.qty ? 'prod-bad' : ''}">${num(r.in_stock)}</td><td>${esc(r.ticket || r.visit || '—')}</td><td>${esc(r.requested_by || '—')}</td>
          <td class="prod-nowrap">${finalOk() ? `<button type="button" class="prod-act prod-act-ok" data-spare="${esc(r.id)}" data-to="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-spare="${esc(r.id)}" data-to="rejected">Reject</button>`
            : `<button type="button" class="prod-act" data-spare-rec="${esc(r.id)}" data-rec="approve" title="Goes to the Super Admin, who decides">Recommend</button><button type="button" class="prod-act prod-act-bad" data-spare-rec="${esc(r.id)}" data-rec="reject" title="Goes to the Super Admin, who decides">Recommend reject</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prod-muted">No spare-part requests waiting.</p>'}
      <h3>Repair estimates <span class="prod-count">${num(d.estimates.length)}</span></h3>
      ${d.estimates.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Estimate</th><th scope="col">Customer</th><th scope="col">Ticket</th><th scope="col">Total</th><th scope="col">Prepared by</th><th scope="col">Decision</th></tr></thead><tbody>
        ${d.estimates.map((e) => `<tr><th scope="row">${esc(e.id)}</th><td>${esc(e.customer)}</td><td>${esc(e.ticket)}</td><td class="prod-nowrap">${inr(e.total)}</td><td>${esc(e.created_by || '—')}</td>
          <td class="prod-nowrap">${e.mine ? '<span class="prod-muted">Your own estimate: another approver decides</span>' : `<button type="button" class="prod-act prod-act-ok" data-est="${esc(e.id)}" data-d="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-est="${esc(e.id)}" data-d="rejected">Reject</button>`}</td></tr>`).join('')}</tbody></table></div><p class="prod-muted">Approval stays within your configured financial approval limit; larger estimates are refused and need a higher approver.</p>` : '<p class="prod-muted">No repair estimates waiting.</p>'}
      <div class="prod-err" id="svcApprErr" role="alert"></div></section>`;
    host.querySelectorAll('[data-spare-rec]').forEach((b) => b.addEventListener('click', () => { if (typeof window.recommendApproval === 'function') window.recommendApproval('spare_request', b.dataset.spareRec, b.dataset.rec); }));
    host.querySelectorAll('[data-spare]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/spares/requests/${encodeURIComponent(b.dataset.spare)}`, { method: 'PATCH', body: { status: b.dataset.to } }); if (typeof toast === 'function') toast(`Spare request ${b.dataset.to}`, 'ok'); loadDesk(); }
      catch (e) { document.getElementById('svcApprErr').textContent = e.message || 'Could not save the decision.'; }
    }));
    host.querySelectorAll('[data-est]').forEach((b) => b.addEventListener('click', async () => {
      if (await window.tpDecideEstimate(b.dataset.est, b.dataset.d)) { if (typeof toast === 'function') toast(`Estimate ${b.dataset.d}`, 'ok'); loadDesk(); }
    }));
  }
  async function selectTicket(id) {
    state.desk.sel = id;
    document.querySelectorAll('#svcMain tr[data-t]').forEach((tr) => tr.classList.toggle('svc-sel', tr.dataset.t === id));
    const p = document.getElementById('svcPanel');
    // Switching tickets shows a loading line; reloading the same ticket keeps the current content until the new one arrives.
    if (p.dataset.ticket !== id) p.innerHTML = '<div class="prod-empty">Loading ticket…</div>';
    try { const data = await api(`/service-panel/tickets/${encodeURIComponent(id)}`); if (state.desk.sel !== id) return; renderTicket(data); p.dataset.ticket = id; }
    catch (e) { p.innerHTML = `<div class="prod-empty">${esc(e.status === 404 ? 'This ticket is not available to you.' : `Could not load the ticket: ${e.message || 'error'}`)}</div>`; }
  }
  function renderTicket(d) {
    const t = d.ticket; const manager = d.role === 'manager'; const open = ['new', 'assigned', 'in_progress'].includes(t.status);
    const today = iso(new Date());
    document.getElementById('svcPanel').innerHTML = `
      <div class="svc-p-head"><h2>${esc(t.customer)}</h2><span class="prod-muted">${esc(t.id)} · logged by ${esc(t.logged_by || '—')} · ${esc(fmtDay(t.created_at))}</span>
        <div class="svc-pills">${pill(ST, t.status)} ${pill(PR, t.priority)} ${pill(SLA, t.sla)}${t.disputed ? ' <span class="prod-pill prod-p-purple">Disputed</span>' : ''}</div></div>
      <dl class="prod-kv svc-kv"><dt>Contact</dt><dd>${esc(t.contact || '—')}${t.phone ? ` · ${esc(t.phone)}` : ''}</dd><dt>Place</dt><dd>${esc([t.city, t.state].filter(Boolean).join(', ') || '—')}</dd>
        <dt>Machine</dt><dd>${esc(t.product || '—')}${t.serial ? ` · ${esc(t.serial)}` : ''}</dd>
        <dt>Warranty</dt><dd>${t.warranty ? `${esc(t.warranty.status)}${t.warranty.end_date ? ` (to ${esc(fmtDay(t.warranty.end_date))})` : ''}` : 'Not found'}</dd>
        <dt>AMC</dt><dd>${t.amc ? `${esc(t.amc.status)} · ${esc(t.amc.id)} (to ${esc(fmtDay(t.amc.expiry_date))})` : 'No AMC'}</dd>
        <dt>Complaint</dt><dd>${esc(t.complaint)}</dd><dt>Engineer</dt><dd>${esc(t.engineer || 'Unassigned')}</dd><dt>Visit</dt><dd>${esc(fmtDay(t.visit_date))}</dd>
        ${t.sla_due_at ? `<dt>Respond by</dt><dd>${esc(new Date(t.sla_due_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}</dd>` : ''}</dl>
      ${t.problem_cause || t.action_taken || t.resolution_notes ? `<h3>Engineer's report <span class="prod-muted">(read-only)</span></h3><dl class="prod-kv svc-kv">${t.problem_cause ? `<dt>Cause</dt><dd>${esc(t.problem_cause)}</dd>` : ''}${t.action_taken ? `<dt>Action</dt><dd>${esc(t.action_taken)}</dd>` : ''}${t.resolution_notes ? `<dt>Resolution</dt><dd>${esc(t.resolution_notes)}</dd>` : ''}<dt>Customer sign-off</dt><dd>${t.has_signature ? 'Signature captured' : 'Not captured'}</dd></dl>` : ''}
      ${t.status !== 'closed' ? `<form class="prod-form" id="svcPrioForm">${field('Priority', `<select id="svcPrio">${['low', 'normal', 'high', 'urgent'].map((p) => `<option value="${p}" ${p === t.priority ? 'selected' : ''}>${PR[p][0]}</option>`).join('')}</select>`, 'svc-f-sm')}${field('Reason', '<input type="text" id="svcPrioWhy" maxlength="300">', 'svc-f-lg')}<button type="submit" class="prod-act">Save priority</button></form>` : ''}
      ${open ? `<form class="prod-form" id="svcAssignForm">${field(t.engineer ? 'Reassign to' : 'Assign to', `<select id="svcEng"><option value="">Choose an engineer</option>${d.engineers.map((e) => `<option value="${e.id}" ${Number(e.id) === Number(t.engineer_id) ? 'selected' : ''}>${esc(e.name)} — ${e.available ? 'free now' : 'not checked in / on break'}${e.open != null ? ` · ${num(e.open)} open` : ''}${e.qualified ? '' : ' · other city / machine'}</option>`).join('')}</select>`, 'svc-f-lg')}<button type="submit" class="prod-act prod-act-ok">${t.engineer ? 'Reassign' : 'Assign'}</button></form>
        ${!d.engineers.length ? '<p class="prod-muted">No active Service Engineer covers this state.</p>' : ''}
        ${t.engineer ? `<form class="prod-form" id="svcVisitForm">${field(t.visit_date ? 'Reschedule visit to' : 'Schedule visit on', `<input type="date" id="svcVisitDate" min="${today}" value="${esc(t.visit_date && t.visit_date >= today ? t.visit_date : '')}">`, 'svc-f-sm')}<button type="submit" class="prod-act">${t.visit_date ? 'Reschedule' : 'Schedule'}</button></form>` : ''}` : ''}
      ${t.status === 'resolved' ? (d.can_close ? `<h3>Close the ticket</h3><form class="prod-form" id="svcCloseForm">${manager ? '' : `${field('Customer who confirmed', '<input type="text" id="svcConfName" maxlength="100">', 'svc-f-lg')}${field('How', '<select id="svcConfHow"><option value="phone">Phone</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="in_person">In person</option></select>', 'svc-f-sm')}`}${field('Closure notes', '<input type="text" id="svcCloseNotes" maxlength="500">', 'prod-f-wide')}<button type="submit" class="btn btn-primary prod-btn-primary">Close ticket</button></form><p class="prod-muted">${manager ? 'You close after reviewing the engineer\'s report.' : t.has_signature ? 'The customer signed at resolution.' : 'Closing needs the customer\'s confirmation: who confirmed and how.'}</p>` : '<p class="prod-warn">This ticket was reopened (disputed). A Service Manager must review and close it.</p>') : ''}
      ${['resolved', 'closed'].includes(t.status) ? `<form class="prod-form" id="svcReopenForm">${field('Reopen: reason', '<input type="text" id="svcReopenWhy" maxlength="300">', 'svc-f-lg')}<button type="submit" class="prod-act prod-act-bad">Reopen</button></form>` : ''}
      <div class="prod-err" id="svcTicketErr" role="alert"></div>
      <div class="svc-p-acts"><button type="button" class="prod-act" id="svcHistory">${icon('file', 14)} Full ticket history</button></div>
      ${d.machine_history.length ? `<h3>Earlier tickets on this machine</h3><ul class="svc-hist">${d.machine_history.map((h) => `<li><b>${esc(h.id)}</b> ${esc(fmtDay(h.created_at))} · ${esc((ST[h.status] || [h.status])[0])}<div class="prod-muted">${esc(String(h.complaint || '').slice(0, 120))}</div></li>`).join('')}</ul>` : ''}`;
    const err = (m) => { document.getElementById('svcTicketErr').textContent = m || ''; };
    const run = async (path, opts, ok) => { err(''); try { const r = await api(path, opts); if (typeof toast === 'function') toast((r && r.requested && r.message) || ok, 'ok'); state.desk.sel = t.id; await loadDesk(); } catch (e) { err(e.message || 'Could not save.'); } };
    const on = (id, fn) => { const f = document.getElementById(id); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(); }); };
    const v = (id) => (document.getElementById(id) || {}).value || '';
    on('svcPrioForm', () => run(`/service-panel/tickets/${encodeURIComponent(t.id)}/priority`, { method: 'PATCH', body: { priority: v('svcPrio'), reason: v('svcPrioWhy').trim() } }, 'Priority saved'));
    on('svcAssignForm', () => { if (!v('svcEng')) { err('Choose an engineer.'); return; } run(`/service-complaints/${encodeURIComponent(t.id)}/reassign`, { method: 'PATCH', body: { owner_id: Number(v('svcEng')) } }, 'Engineer assigned'); });
    on('svcVisitForm', () => { if (!v('svcVisitDate')) { err('Choose the visit date.'); return; } run(`/service-complaints/${encodeURIComponent(t.id)}/visit/${t.visit_date ? 'reschedule' : 'schedule'}`, { method: 'POST', body: { visit_scheduled_date: v('svcVisitDate'), scheduled_date: v('svcVisitDate'), new_date: v('svcVisitDate'), reason: 'Rescheduled from the Service Desk' } }, 'Visit saved'); });
    on('svcCloseForm', () => run(`/service-complaints/${encodeURIComponent(t.id)}/close`, { method: 'POST', body: { closure_notes: v('svcCloseNotes').trim(), ...(manager ? {} : { customer_confirmation: { name: v('svcConfName').trim(), method: v('svcConfHow') } }) } }, 'Ticket closed'));
    on('svcReopenForm', () => { if (v('svcReopenWhy').trim().length < 5) { err('Give the reason for reopening (at least 5 characters).'); return; } run(`/service-complaints/${encodeURIComponent(t.id)}/reopen`, { method: 'POST', body: { reason: v('svcReopenWhy').trim() } }, 'Ticket reopened'); });
    document.getElementById('svcHistory').onclick = () => { if (typeof window.openComplaintHistory === 'function') window.openComplaintHistory(t.id); };
  }

  /* ============================================================== AMC Desk */
  function amcShell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `<header class="prod-head"><div><h1>AMC Desk</h1><p class="prod-sub">Renewals, preventive maintenance visits and AMC-eligible machines. AMC pricing and terms come from the approved contract; payments are confirmed by Accounts.</p></div></header>
      <div id="amcStatus" role="status" aria-live="polite"></div>
      <div class="prod-kpis" id="amcKpis" role="tablist" aria-label="AMC queues"></div><div id="amcMain"></div>`;
  }
  async function loadAmc() {
    if (busy) return; busy = true;
    const s = state.amc; const qs = new URLSearchParams({ page: String(s.page) }); if (s.queue) qs.set('queue', s.queue); if (s.search) qs.set('search', s.search);
    if (!amcData) document.getElementById('amcKpis').innerHTML = '<div class="prod-kpi prod-skel"></div>'.repeat(9);
    try { amcData = await api(`/service-panel/amc?${qs}`); s.queue = amcData.queue; s.page = amcData.page; say('amcStatus', ''); renderAmc(); }
    catch (e) { say('amcStatus', e.status === 403 ? 'You do not have access to the AMC Desk.' : `Could not load the AMC Desk: ${e.message || 'error'}.`, 'error'); }
    finally { busy = false; }
  }
  function renderAmc() {
    const d = amcData; const s = state.amc;
    document.getElementById('amcKpis').innerHTML = tiles(AMC_TILES, d.counts, d.queue, 'data-aq');
    document.querySelectorAll('#amcKpis [data-aq]').forEach((b) => b.addEventListener('click', () => { s.queue = b.dataset.aq; s.page = 1; loadAmc(); }));
    // 1 Dec 2026: salesman AMC requests - create the contract on the requested terms, or decline with a reason.
    setTimeout(() => {
      document.querySelectorAll('[data-amc-conv]').forEach((b) => { b.onclick = async () => {
        const start = prompt('Contract start date (YYYY-MM-DD)', new Date().toISOString().slice(0, 10)); if (!start) return;
        try { await api(`/amc/requests/${encodeURIComponent(b.dataset.amcConv)}/prepare`, { method: 'POST', body: { start_date: start } }); if (typeof toast === 'function') toast('Contract prepared and sent for approval', 'ok'); loadAmc(); }
        catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); }
      }; });
      // 21 Dec 2026 (D8): approve / send back, then record the customer's acceptance (the contract activates itself).
      document.querySelectorAll('[data-amc-appr]').forEach((b) => { b.onclick = async () => {
        const back = b.dataset.ret === '1'; const note = back ? prompt('What must change? (the AMC desk sees this)') : ''; if (back && (!note || note.trim().length < 5)) return;
        try { await api(`/amc/requests/${encodeURIComponent(b.dataset.amcAppr)}/approve`, { method: 'POST', body: { decision: back ? 'return' : 'approve', note } }); if (typeof toast === 'function') toast(back ? 'Sent back' : 'Approved', 'ok'); loadAmc(); }
        catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); }
      }; });
      document.querySelectorAll('[data-amc-acc]').forEach((b) => { b.onclick = async () => {
        const how = prompt('How did the customer accept? signed_copy / email / whatsapp / purchase_order', 'signed_copy'); if (!how) return;
        const reference = prompt('Reference (document no., mail date…)'); if (!reference) return;
        try { const r = await api(`/amc/requests/${encodeURIComponent(b.dataset.amcAcc)}/accept`, { method: 'POST', body: { how: how.trim(), reference } }); if (typeof toast === 'function') toast(`Contract ${r.amc_id} active: visits, bills and renewal reminders created`, 'ok'); loadAmc(); }
        catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); }
      }; });
      document.querySelectorAll('[data-amc-decl]').forEach((b) => { b.onclick = async () => {
        const note = prompt('Why decline? (the salesman sees this)'); if (!note) return;
        try { await api(`/amc/requests/${encodeURIComponent(b.dataset.amcDecl)}/decline`, { method: 'POST', body: { note } }); if (typeof toast === 'function') toast('Declined; the salesman is told', 'ok'); loadAmc(); }
        catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); }
      }; });
    }, 0);
    const disp = d.dispositions;
    const today = iso(new Date());
    let body;
    if (d.kind === 'requests') {
      body = d.items.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Customer</th><th scope="col">Machine</th><th scope="col">Received</th><th scope="col">Estimate</th><th scope="col">With</th><th scope="col"></th></tr></thead><tbody>
        ${d.items.map((r) => `<tr><th scope="row">${esc(r.customer)}<div class="prod-muted">${esc(r.id)} · ${esc(r.city || '')}${r.phone ? ` · ${esc(r.phone)}` : ''}</div></th><td class="prod-wrap">${esc(r.item)}</td>
          <td class="prod-nowrap">${esc(fmtDay(r.received_at))}<div class="prod-muted">${esc(r.source)}</div></td><td class="prod-nowrap">${r.estimated_cost ? `₹${esc(r.estimated_cost)}` : '—'}</td><td>${esc(r.owner || 'Not assigned')}</td>
          <td class="svc-amc-acts">${r.kind === 'salesman' ? `<div class="prod-muted" style="margin-bottom:4px;">${esc(String(r.coverage || '').replace(/_/g, ' '))} · ${esc(r.visits_per_year || 4)} visits/yr · ${esc(r.duration_months || 12)} months${r.notes ? ` · “${esc(r.notes)}”` : ''}</div>
            ${r.stage === 'prepared' ? (r.can_approve ? `<button type="button" class="prod-act prod-act-ok" data-amc-appr="${esc(r.id)}">Approve</button><button type="button" class="prod-act" data-amc-appr="${esc(r.id)}" data-ret="1">Send back</button>` : '<span class="prod-muted">Waiting for approval</span>') : r.stage === 'approved' ? `<button type="button" class="prod-act prod-act-ok" data-amc-acc="${esc(r.id)}">Customer accepted</button>` : `<button type="button" class="prod-act prod-act-ok" data-amc-conv="${esc(r.id)}">Prepare contract</button>`}<button type="button" class="prod-act prod-act-bad" data-amc-decl="${esc(r.id)}">Decline</button>`
            : `<button type="button" class="prod-act prod-act-ok" data-amc-req="${esc(r.id)}">Call &amp; follow up</button>`}</td></tr>`).join('')}</tbody></table></div>
        <p class="prod-muted">Call the customer, agree the visits and price on the approved AMC terms, then create the contract (old AMC screen → + Create AMC) once they confirm.</p>` : '<div class="prod-empty">No new AMC requests.</div>';
    } else if (d.kind === 'contracts') {
      body = d.items.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Contract</th><th scope="col">Machine</th><th scope="col">Expires</th><th scope="col">Visits</th><th scope="col">Renewal decision</th><th scope="col"></th></tr></thead><tbody>
        ${d.items.map((a) => `<tr data-amc="${esc(a.id)}"><th scope="row">${esc(a.customer)}<div class="prod-muted">${esc(a.id)} · ${esc(a.city || '')}${a.phone ? ` · ${esc(a.phone)}` : ''}</div></th><td class="prod-wrap">${esc(a.item || '—')}</td>
          <td class="prod-nowrap"><span class="${a.days_left < 0 ? 'prod-bad' : a.days_left <= 30 ? 'prod-late' : ''}">${esc(fmtDay(a.expiry_date))}</span><div class="prod-muted">${a.renewed ? 'Renewed' : a.days_left < 0 ? `${num(-a.days_left)} days ago` : `in ${num(a.days_left)} days`}</div></td>
          <td class="prod-nowrap">${num(a.visits.done)} / ${num(a.visits.planned)} done${a.visits.overdue ? `<div class="prod-bad">${num(a.visits.overdue)} overdue</div>` : ''}</td>
          <td class="prod-wrap">${a.renewal ? `<b>${esc(a.renewal.label)}</b><div class="prod-muted">${esc(fmtDay(a.renewal.at))}${a.renewal.remarks ? ` · ${esc(a.renewal.remarks)}` : ''}</div>` : '<span class="prod-muted">Not recorded</span>'}</td>
          <td class="svc-amc-acts">${a.renewed ? '' : `<select class="prod-mat-st" data-disp="${esc(a.id)}" aria-label="Renewal decision for ${esc(a.customer)}"><option value="">Record decision…</option>${disp.map((x) => `<option value="${esc(x.key)}" data-cb="${x.needs_callback ? 1 : 0}">${esc(x.label)}</option>`).join('')}</select>
            ${(typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'amc_coordinator') ? `<button type="button" class="prod-act" data-amccoord="${esc(a.id)}" title="Renewals go through a proposal approved by the Service Manager (spec 2.11)">Renewal proposal</button>` : `<button type="button" class="prod-act prod-act-ok" data-renew="${esc(a.id)}">Renew (same terms)</button>`}`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No contracts in this queue.</div>';
    } else if (d.kind === 'visits') {
      body = d.items.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Visit</th><th scope="col">Contract</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Engineer</th><th scope="col"></th></tr></thead><tbody>
        ${d.items.map((v) => `<tr><th scope="row">${esc(v.customer)}<div class="prod-muted">${esc(v.id)} · ${esc(v.city || '')}</div></th><td>${esc(v.amc_id)}<div class="prod-muted">${esc(v.item || '')}</div></td>
          <td class="prod-nowrap ${v.overdue ? 'prod-bad' : ''}">${esc(fmtDay(v.scheduled_date))}</td><td>${v.status === 'completed' ? `<span class="prod-pill prod-p-green">Done</span>${v.has_signature ? '<div class="prod-muted">Signed</div>' : ''}` : v.overdue ? '<span class="prod-pill prod-p-late">Overdue</span>' : `<span class="prod-pill prod-p-blue">${esc(v.status)}</span>`}</td>
          <td>${esc(v.engineer || 'Unassigned')}${!v.engineer && v.recommended ? `<div class="prod-muted">CRM recommends ${esc(v.recommended.name || '')}</div>` : ''}</td>
          <td class="svc-amc-acts">${v.status === 'completed' || v.status === 'cancelled' ? '<span class="prod-muted">Service history</span>' : `<input type="date" class="prod-stage-in" data-resch="${esc(v.id)}" min="${today}" aria-label="New date for ${esc(v.id)}"><button type="button" class="prod-act" data-resch-go="${esc(v.id)}">Reschedule</button>${(typeof currentUser !== 'undefined' && currentUser && (currentUser.tier === 'service_manager' || currentUser.tier === 'super_admin' || currentUser.role === 'admin')) ? ` <button type="button" class="prod-act" data-reassign-v="${esc(v.id)}" data-first="${v.engineer ? '' : '1'}" data-rec="${v.recommended ? esc(String(v.recommended.id)) : ''}" title="Only a person assigns or moves a visit (21 Dec 2026)">${v.engineer ? 'Reassign' : 'Assign'}</button>` : ''}`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="prod-empty">No visits in this queue.</div>';
    } else {
      body = d.items.length ? `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr><th scope="col">Customer</th><th scope="col">Machine</th><th scope="col">Serial</th><th scope="col">Warranty</th><th scope="col">Order</th></tr></thead><tbody>
        ${d.items.map((m) => `<tr><th scope="row">${esc(m.customer || '—')}<div class="prod-muted">${esc(m.city || '')}</div></th><td>${esc(m.model || '—')}</td><td>${esc(m.serial || '—')}</td>
          <td class="prod-nowrap">${m.warranty_end ? `${esc(fmtDay(m.warranty_end))}<div class="${m.warranty_days_left < 0 ? 'prod-bad' : m.warranty_days_left <= 90 ? 'prod-late' : 'prod-muted'}">${m.warranty_days_left < 0 ? 'warranty ended' : `ends in ${num(m.warranty_days_left)} days`}</div>` : '<span class="prod-muted">Not recorded</span>'}</td><td>${esc(m.order_id || '—')}</td></tr>`).join('')}</tbody></table></div>
        <p class="prod-muted">Prepare the AMC proposal with the sales owner on the approved AMC terms; the contract is created from the order once the customer agrees.</p>` : '<div class="prod-empty">Every installed machine in your area has an active AMC.</div>';
    }
    document.getElementById('amcMain').innerHTML = `<section class="card prod-list" aria-label="AMC list"><form class="prod-filters" id="amcSearchForm" role="search"><h2>${esc((AMC_TILES.find((t) => t[0] === d.queue) || [])[1] || '')} <span class="prod-count">${num(d.total)}</span></h2>
      <label class="prod-search">${icon('search', 16)}<input type="search" id="amcSearch" placeholder="Search customer, contract, machine..." value="${esc(s.search)}" aria-label="Search"></label><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Search</button></form>
      ${body}${pager(d, 'data-apg')}<div class="prod-err" id="amcErr" role="alert"></div></section>`;
    const M = document.getElementById('amcMain'); const err = (m) => { document.getElementById('amcErr').textContent = m || ''; };
    const run = async (path, opts, ok) => { err(''); try { await api(path, opts); if (typeof toast === 'function') toast(ok, 'ok'); await loadAmc(); } catch (e) { err(e.message || 'Could not save.'); } };
    document.getElementById('amcSearchForm').onsubmit = (e) => { e.preventDefault(); s.search = document.getElementById('amcSearch').value.trim(); s.page = 1; loadAmc(); };
    M.querySelectorAll('[data-apg]').forEach((b) => b.addEventListener('click', () => { s.page = Number(b.dataset.apg); loadAmc(); }));
    M.querySelectorAll('[data-disp]').forEach((sel) => sel.addEventListener('change', () => {
      if (!sel.value) return; const opt = sel.selectedOptions[0]; let callback_at = null;
      if (opt.dataset.cb === '1') { const when = window.prompt('Call back on (YYYY-MM-DD HH:MM):', ''); if (!when) { sel.value = ''; return; } callback_at = new Date(when.replace(' ', 'T')).toISOString(); }
      const remarks = window.prompt('Remarks (optional):', '') || '';
      run(`/amc/${encodeURIComponent(sel.dataset.disp)}/renewal-disposition`, { method: 'PATCH', body: { disposition: sel.value, callback_at, remarks } }, 'Renewal decision saved');
    }));
    M.querySelectorAll('[data-amc-req]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.amcReq; if (typeof window.openQuickCall === 'function') window.openQuickCall(id); else if (typeof window.openLeadActions === 'function') window.openLeadActions(id); }));
    M.querySelectorAll('[data-amccoord]').forEach((b) => b.addEventListener('click', () => { if (typeof window.acdOpenContract === 'function') window.acdOpenContract(b.dataset.amccoord); }));
    M.querySelectorAll('[data-renew]').forEach((b) => b.addEventListener('click', () => { if (window.confirm('Prepare the renewal of this AMC on its present terms and send it for approval? It starts after the customer accepts.')) run(`/amc/${encodeURIComponent(b.dataset.renew)}/renew`, { method: 'POST', body: {} }, 'Renewal sent for approval'); }));
    // 21 Dec 2026 (owner decision C): an overdue visit is never moved automatically; the Service Manager reassigns it here.
    M.querySelectorAll('[data-reassign-v]').forEach((b) => b.addEventListener('click', async () => {
      let eng = []; try { eng = ((await api('/service-manager/workload')) || {}).engineers || []; } catch (_) { eng = []; }
      if (!eng.length) { err('No Service Engineer in your area to choose from.'); return; }
      if (typeof window.tpFormDialog !== 'function') return;
      // 21 Dec 2026 (decision 2.11-1): an unassigned visit is assigned here (the CRM's recommendation first; covers all open visits of the contract).
      const first = b.dataset.first === '1'; const rec = b.dataset.rec;
      const opts = eng.filter((e) => e.active).map((e) => [String(e.id), `${String(e.id) === rec ? '★ Recommended: ' : ''}${e.name} · ${e.open} open${e.on_leave ? ' · on leave' : ''}`]).sort((x, y) => (y[0] === rec) - (x[0] === rec));
      const val = await window.tpFormDialog({ title: `${first ? 'Assign' : 'Reassign'} visit ${b.dataset.reassignV}`, confirmLabel: first ? 'Assign' : 'Reassign',
        fields: [{ name: 'owner_id', label: first ? 'Engineer (for all open visits of this contract)' : 'New engineer', type: 'select', required: true, options: opts },
          first ? { name: 'reason', label: 'Note (optional)', type: 'textarea', rows: 2, maxlength: 300 } : { name: 'reason', label: 'Why does it move?', type: 'textarea', rows: 2, required: true, minlength: 5, maxlength: 300 }], onSubmit: (x) => x });
      if (!val || !val.owner_id) return;
      run(`/amc/visits/${encodeURIComponent(b.dataset.reassignV)}/reassign`, { method: 'PATCH', body: { owner_id: Number(val.owner_id), reason: val.reason } }, first ? 'Engineer assigned' : 'Visit reassigned');
    }));
    M.querySelectorAll('[data-resch-go]').forEach((b) => b.addEventListener('click', () => {
      const inp = M.querySelector(`[data-resch="${CSS.escape(b.dataset.reschGo)}"]`); if (!inp || !inp.value) { err('Choose the new date.'); return; }
      run(`/amc/visits/${encodeURIComponent(b.dataset.reschGo)}/reschedule`, { method: 'POST', body: { new_date: inp.value, scheduled_date: inp.value, reason: 'Rescheduled from the AMC Desk' } }, 'Visit rescheduled');
    }));
  }

  /* ============================================================== activation + navigation */
  function activateDesk() {
    const v = document.getElementById('view-servicecomplaints'); if (!v) return;
    if (!isDesk()) { document.getElementById('svcRoot')?.remove(); v.classList.remove('svc-on'); return; }
    deskShell(takeover('view-servicecomplaints', 'svcRoot', 'svc-on')); loadDesk();
  }
  function activateAmc() {
    const v = document.getElementById('view-amc'); if (!v) return;
    if (!isAmc()) { document.getElementById('amcRoot')?.remove(); v.classList.remove('amc-on'); return; }
    amcShell(takeover('view-amc', 'amcRoot', 'amc-on')); loadAmc();
  }
  function watch(viewId, fn, key) {
    const v = document.getElementById(viewId); if (!v || v.dataset[key]) return;
    v.dataset[key] = '1'; let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) fn(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) fn();
  }
  const NAV = { service_manager: ['svcmgr', 'servicecomplaints', 'amc', 'spares', 'attendance', 'alerts', 'reminders'], support: ['svccoord', 'servicecomplaints', 'amc', 'attendance', 'alerts', 'reminders'], amc_coordinator: ['amccoord', 'amc', 'servicecomplaints', 'attendance', 'alerts', 'reminders'] };
  function applyNav() {
    const allowed = NAV[tier()];
    document.body.classList.toggle('svc-nav', !!allowed);
    document.querySelectorAll('#navList .nav-item').forEach((b) => b.classList.toggle('svc-nav-off', !!allowed && !allowed.includes(b.dataset.view)));
    if (!allowed) return;
    const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = isAmc() ? 'AMC Panel' : 'Service Panel';
    const home = allowed[0]; const active = document.querySelector('.view.active');
    if (!active || !allowed.includes(active.id.replace('view-', ''))) document.querySelector(`#navList .nav-item[data-view="${home}"]`)?.click();
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__svc) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { applyNav(); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__svc = true;
  }
  if (typeof window.refresh === 'function' && !window.refresh.__svc) {
    const orig = window.refresh;
    const wrapped = async function () {
      const out = await orig.apply(this, arguments);
      if (isDesk() && document.getElementById('view-servicecomplaints')?.classList.contains('active') && document.getElementById('svcRoot')) loadDesk({ background: true });
      return out;
    };
    Object.keys(orig).forEach((k) => { wrapped[k] = orig[k]; }); wrapped.__svc = true; window.refresh = wrapped;
  }
  function init() { applyNav(); watch('view-servicecomplaints', activateDesk, 'svcWatch'); watch('view-amc', activateAmc, 'amcWatch'); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
