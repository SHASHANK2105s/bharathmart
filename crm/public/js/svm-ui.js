/* Service Manager panel (spec 2.8, 3 Dec 2026). Its own screen ('svcmgr' view), first in the Service Manager's menu and
 * under More modules for the Super Admin. Data: /api/service-manager/* (services/service-manager-panel.js) and the shared
 * /api/service-ops/* (communication, escalations, rules). Existing actions are called on their own endpoints: visit
 * booking / rescheduling (/service-complaints/:id/visit/*), closing (/service-complaints/:id/close), AMC visit reschedule
 * (/amc/visits/:id/reschedule), spare decisions (/spares/requests/:id), estimate decisions (/service-estimates/:id/decision).
 * The Service Desk and Service visits screens are unchanged. Uses api(), toast() from app.js; prod-* styles. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSA = () => { const u = me(); return !!u && (u.role === 'admin' || u.tier === 'super_admin'); };
  const mine = () => { const u = me(); return !!u && (u.tier === 'service_manager' || isSA()); };
  const inr = (v) => (v == null ? '—' : `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`);
  const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const fmtMs = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtMsT = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const opt = (items, cur, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ''}${items.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'blue'}">${esc(t)}</span>`;
  const empty = (t) => `<div class="prod-empty">${esc(t)}</div>`;
  const say = (t, tone) => { if (typeof toast === 'function') toast(t, tone === 'bad' ? 'error' : 'ok'); };
  const errText = (e) => (e && e.message) || 'Something went wrong';
  const PTONE = { urgent: 'red', high: 'amber', normal: 'blue', low: 'slate' };
  const STATUS = { new: ['New', 'teal'], assigned: ['Assigned', 'blue'], visit_scheduled: ['Visit booked', 'blue'], in_progress: ['In progress', 'amber'], resolved: ['Resolved', 'green'], closed: ['Closed', 'slate'] };
  const stPill = (s) => pill((STATUS[s] || [s])[0], (STATUS[s] || [])[1] || 'slate');
  const prPill = (r) => pill(r.priority_label || r.priority, PTONE[r.priority] || 'blue');

  const TABS = [['dashboard', 'Dashboard'], ['tickets', 'Tickets'], ['assignment', 'Assignment'], ['visits', 'Visits'], ['reviews', 'Report review'], ['spares', 'Spare parts'],
    ['quotations', 'Quotations & exceptions'], ['amc', 'AMC'], ['complaints', 'Complaints & feedback'], ['performance', 'Engineers'], ['escalations', 'Escalations'], ['reports', 'Reports']];
  const st = { tab: 'dashboard', period: 'month', from: '', to: '', f: { state: '', branch: '', engineer_id: '', category: '', priority: '', status: '', search: '' }, card: '', dash: null, ticket: null, vFrom: '', report: 'status', revBox: 'pending', qStatus: 'pending', escBox: 'all' };
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', ...st.f });

  function root() {
    const view = document.getElementById('view-svcmgr'); if (!view) return null;
    let r = document.getElementById('svmRoot');
    if (!r) { r = document.createElement('div'); r.id = 'svmRoot'; r.className = 'prod-root svm-root'; view.appendChild(r); }
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1 id="svmTitle">Service Manager</h1><p class="prod-sub" id="svmSub">Tickets, engineers, visits, reports, spares, service quotations and AMC service.</p></div>
        <form class="prod-head-ctl prod-inline" id="svmPeriod" aria-label="Period">
          ${field('Period', `<select id="svmPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['custom', 'Custom range']], st.period)}</select>`)}
          <span id="svmCustom" hidden>${field('From', '<input type="date" id="svmFrom">')}${field('To', '<input type="date" id="svmTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
        </form></header>
      <form class="prod-fbar svm-filters" id="svmFilters" aria-label="Filters"></form>
      <div class="prod-status prod-status-error" id="svmErr" role="alert" hidden></div>
      <div class="prod-kpis pur-kpis-13 svm-kpis" id="svmKpis" aria-label="Dashboard cards">${Array.from({ length: 16 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
      <div class="prod-tabs" role="tablist" aria-label="Service Manager sections" id="svmTabs"></div>
      <section class="card prod-pane" id="svmPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#svmPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#svmCustom').hidden = st.period !== 'custom'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#svmPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#svmFrom').value; st.to = r.querySelector('#svmTo').value; if (!st.from || !st.to) { showErr('Choose both dates.'); return; } refresh(); };
  }
  function showErr(t) { const b = document.getElementById('svmErr'); if (!b) return; b.hidden = !t; b.textContent = t || ''; }

  async function refresh() {
    showErr('');
    try { st.dash = await api(`/service-manager/dashboard?${base()}`); renderHead(); renderTabs(); await loadPane(); }
    catch (e) { showErr(errText(e)); document.getElementById('svmKpis').innerHTML = ''; document.getElementById('svmPane').innerHTML = empty('Could not load the panel.'); }
  }
  function renderHead() {
    const d = st.dash;
    document.getElementById('svmTitle').textContent = `Service Manager · ${d.who.name}`;
    document.getElementById('svmSub').textContent = `${d.who.state || ''} · ${d.range.from === d.range.to ? fmtDay(d.range.from) : `${fmtDay(d.range.from)} – ${fmtDay(d.range.to)}`}${d.overloaded.length ? ` · ${d.overloaded.length} engineer(s) overloaded` : ''}${d.escalations_open ? ` · ${d.escalations_open} escalation(s) open` : ''}`;
    const o = d.options;
    const fl = document.getElementById('svmFilters');
    fl.innerHTML = `${field('State', `<select name="state">${opt(o.states, st.f.state, 'All states')}</select>`)}${field('Branch', `<select name="branch">${opt(o.branches, st.f.branch, 'All branches')}</select>`)}
      ${field('Engineer', `<select name="engineer_id">${opt(o.engineers.map((e) => [e.id, e.name]), st.f.engineer_id, 'All engineers')}</select>`)}${field('Machine category', `<select name="category">${opt(o.categories, st.f.category, 'All machines')}</select>`)}
      ${field('Priority', `<select name="priority">${opt(['low', 'normal', 'high', 'urgent'].map((p) => [p, d.rules.priority_labels[p] || p]), st.f.priority, 'All priorities')}</select>`)}
      ${field('Status', `<select name="status">${opt(Object.entries(STATUS).map(([k, v]) => [k, v[0]]), st.f.status, 'All statuses')}</select>`)}
      ${field('Search', `<input type="search" name="search" value="${esc(st.f.search)}" placeholder="Ticket, customer, serial">`)}
      <button type="submit" class="btn btn-ghost btn-sm">Apply</button>`;
    fl.onsubmit = (e) => { e.preventDefault(); new FormData(fl).forEach((v, k) => { st.f[k] = String(v); }); refresh(); };
    fl.querySelectorAll('select').forEach((s) => { s.onchange = () => fl.requestSubmit(); });
    document.getElementById('svmKpis').innerHTML = d.cards.map((c) => `<button type="button" class="prod-kpi${st.card === c.key ? ' active' : ''}" data-card="${c.key}" aria-pressed="${st.card === c.key}" title="${esc(c.hint)}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${c.value.toLocaleString('en-IN')}</span><span class="prod-kpi-f">${esc(c.hint)}</span></span></button>`).join('');
    document.querySelectorAll('#svmKpis [data-card]').forEach((b) => { b.onclick = () => { st.card = b.dataset.card; st.tab = 'tickets'; st.ticket = null; renderHead(); renderTabs(); loadPane(); }; });
  }
  function renderTabs() {
    const tabs = isSA() ? [...TABS, ['rules', 'Rules']] : TABS;
    const t = document.getElementById('svmTabs');
    t.innerHTML = tabs.map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.tab === k ? ' on' : ''}" aria-selected="${st.tab === k}" data-tab="${k}">${l}</button>`).join('');
    t.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.ticket = null; if (st.tab !== 'tickets') st.card = ''; renderTabs(); loadPane(); }; });
  }
  const pane = () => document.getElementById('svmPane');
  // Each load renders into a detached box and is shown only if no newer load started meanwhile (a slow answer never
  // paints over the tab the user moved to).
  let seq = 0;
  async function loadPane(opts = {}) {
    const my = ++seq; const live = pane();
    if (!opts.quiet) live.innerHTML = '<div class="prod-empty">Loading…</div>';
    const box = document.createElement('div');
    try {
      if (st.ticket) await renderTicket(st.ticket, box);
      else {
        const fn = { dashboard: paneDashboard, tickets: paneTickets, assignment: paneAssignment, visits: paneVisits, reviews: paneReviews, spares: paneSpares, quotations: paneQuotations, amc: paneAmc, complaints: paneComplaints, performance: panePerformance, escalations: paneEscalations, reports: paneReports, rules: paneRules }[st.tab];
        await fn(box);
      }
    } catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
    if (my === seq) live.replaceChildren(...box.childNodes);
  }
  const openTicketLinks = (p) => p.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { st.ticket = b.dataset.open; loadPane(); }; });
  const tLink = (id) => `<button type="button" class="pp-link" data-open="${esc(id)}">${esc(id)}</button>`;

  /* ---------------- dashboard */
  async function paneDashboard(p) {
    const d = st.dash;
    p.innerHTML = `<div class="svm-grid">
      <div><h3 class="prod-h3">Needs attention</h3>${d.urgent.length ? table(['Ticket', 'Customer', 'Priority', 'Status', 'Engineer', ''], d.urgent.map((r) => `<tr><td>${tLink(r.id)}</td><td>${esc(r.customer)}</td><td>${prPill(r)}</td><td>${stPill(r.status)}</td><td>${esc(r.engineer || '—')}</td><td>${r.delayed ? pill('Delayed', 'red') : ''}${r.escalations_open ? pill('Escalated', 'amber') : ''}</td></tr>`)) : empty('Nothing urgent, delayed or escalated.')}</div>
      <div><h3 class="prod-h3">Coming visits</h3>${d.upcoming.length ? table(['Date', 'Ticket', 'Customer', 'Engineer'], d.upcoming.map((r) => `<tr><td>${fmtDay(r.visit_date)}</td><td>${tLink(r.id)}</td><td>${esc(r.customer)}</td><td>${esc(r.engineer || '—')}</td></tr>`)) : empty('No visits booked from today.')}
        <h3 class="prod-h3">Overloaded engineers (limit ${d.rules.overload_max})</h3>${d.overloaded.length ? `<ul class="svm-list">${d.overloaded.map((e) => `<li>${esc(e.name)} · ${e.open} open</li>`).join('')}</ul>` : empty('No engineer is over the limit.')}</div></div>`;
    openTicketLinks(p);
  }

  /* ---------------- tickets */
  async function paneTickets(p) {
    const r = await api(`/service-manager/tickets?${base()}&${qs({ card: st.card })}&size=200`);
    const cardName = st.card ? (st.dash.cards.find((c) => c.key === st.card) || {}).label : '';
    p.innerHTML = `<div class="prod-bar">${cardName ? `${pill(cardName, 'blue')} <button type="button" class="pp-link" id="svmAll">Show all tickets</button>` : ''}<span class="prod-mute">${r.total} ticket(s)</span></div>
      ${r.rows.length ? table(['Ticket', 'Customer', 'Machine', 'Priority', 'Status', 'Engineer', 'Visit', 'Warranty / AMC', 'Flags'], r.rows.map((t) => `<tr>
        <td>${tLink(t.id)}<br><small class="prod-mute">${fmtMs(t.created_at)}</small></td><td>${esc(t.customer)}<br><small class="prod-mute">${esc([t.city, t.state].filter(Boolean).join(', '))}</small></td>
        <td>${esc((t.machine && t.machine.model) || t.product || '—')}<br><small class="prod-mute">${esc(t.serial || '')}</small></td><td>${prPill(t)}</td><td>${stPill(t.status)}</td><td>${esc(t.engineer || '—')}</td>
        <td>${t.visit_date ? fmtDay(t.visit_date) : '—'}</td><td>${t.warranty ? esc(t.warranty.status) : '—'}${t.amc ? `<br>${pill(`AMC ${t.amc.status}`, 'teal')}` : ''}</td>
        <td>${t.delayed ? pill('Delayed', 'red') : ''}${t.repeat_count ? pill(`Repeat ×${t.repeat_count}`, 'amber') : ''}${t.awaiting_review ? pill('Review', 'amber') : ''}${t.spares_pending ? pill('Spares', 'blue') : ''}${t.escalations_open ? pill('Escalated', 'red') : ''}</td></tr>`)) : empty('No tickets match.')}`;
    const a = p.querySelector('#svmAll'); if (a) a.onclick = () => { st.card = ''; renderHead(); loadPane(); };
    openTicketLinks(p);
  }

  async function renderTicket(id, p) {
    const d = await api(`/service-manager/tickets/${encodeURIComponent(id)}`);
    const t = d.ticket; const rep = d.report.report;
    const labels = st.dash.rules.priority_labels;
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" id="svmBack">← Back</button><h2 class="prod-h2">${esc(t.id)} · ${esc(t.customer)}</h2>${prPill(t)} ${stPill(t.status)}</div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Customer and machine</h3><dl class="svm-dl">
          <dt>Contact</dt><dd>${esc(t.contact || '—')} · ${esc(t.phone || '')} ${esc(t.email || '')}</dd><dt>Location</dt><dd>${esc([t.address, t.city, t.state].filter(Boolean).join(', ') || '—')}</dd>
          <dt>Machine</dt><dd>${esc((t.machine && t.machine.model) || t.product || '—')} ${esc(t.serial || '')}</dd><dt>Installed</dt><dd>${t.machine && t.machine.installed ? fmtDay(t.machine.installed) : '—'}</dd>
          <dt>Warranty</dt><dd>${t.warranty ? `${esc(t.warranty.status)} (to ${fmtDay(t.warranty.end_date)})` : '—'}</dd><dt>AMC</dt><dd>${t.amc ? `${esc(t.amc.id)} · ${esc(t.amc.status)}` : 'No AMC'}</dd>
          <dt>Category</dt><dd>${esc(t.category || '—')} · source ${esc(t.source || '—')}</dd><dt>Created</dt><dd>${fmtMsT(t.created_at)} by ${esc(t.logged_by_name || '—')}</dd>
          <dt>Complaint</dt><dd>${esc(t.complaint_full)}</dd><dt>Engineer</dt><dd>${esc(t.engineer || 'Not assigned')}${t.unassigned_reason ? ` <small class="prod-mute">(${esc(t.unassigned_reason)})</small>` : ''}</dd>
          <dt>Visit</dt><dd>${t.visit_date ? fmtDay(t.visit_date) : 'Not booked'}${t.visit_confirmation ? ` · customer: ${esc(t.visit_confirmation.status)}` : ''}</dd>
          <dt>Times</dt><dd>response ${t.response_hours != null ? `${t.response_hours} h` : '—'} · resolution ${t.resolution_hours != null ? `${t.resolution_hours} h` : '—'}${t.sla_overdue ? ` ${pill('SLA overdue', 'red')}` : ''}</dd>
          <dt>Payment</dt><dd>${esc((t.settlement || {}).label || 'Nothing to settle')}${((t.settlement || {}).items || []).map((x) => ` <small class="prod-mute">(${esc(x.estimate)}: ${esc(x.terms.toLowerCase())})</small>`).join('')}</dd>
          <dt>Coverage</dt><dd>${esc(t.coverage_label || 'Coverage requires verification')} <small class="prod-mute">${esc(t.coverage_reason || '')}</small>${t.status !== 'closed' && ['unknown', 'chargeable'].includes(t.coverage) ? ' <button type="button" class="pp-link" id="svmCov">Decide with evidence</button>' : ''}</dd></dl>
          ${d.payment_block ? `<div class="prod-status prod-status-error">${esc(d.payment_block)}. The engineer starts after that.</div>` : ''}
          ${d.charges_block ? `<div class="prod-status prod-status-error">${esc(d.charges_block)}. <button type="button" class="pp-link" id="svmAccept">Customer accepted the charges</button></div>` : ''}</div>
        <div class="svm-box"><h3 class="prod-h3">Actions</h3>
          ${d.can.assign ? `<button type="button" class="btn btn-primary btn-sm" id="svmAssignBtn">${t.engineer ? 'Reassign engineer' : 'Assign engineer'}</button>` : ''}
          ${t.status === 'assigned' ? `<form class="prod-form prod-inline" id="svmBook">${field('Book visit on', '<input type="date" name="date" required>')}<button class="btn btn-ghost btn-sm">Book</button></form>` : ''}
          ${t.status === 'visit_scheduled' ? `<form class="prod-form prod-inline" id="svmResch">${field('Move visit to', '<input type="date" name="new_date" required>')}${field('Reason', '<input name="reason" required minlength="3">')}<button class="btn btn-ghost btn-sm">Reschedule</button></form>` : ''}
          ${d.can.priority ? `<form class="prod-form prod-inline" id="svmPrio">${field('Priority', `<select name="priority">${opt(['low', 'normal', 'high', 'urgent'].map((k) => [k, labels[k]]), t.priority)}</select>`)}${field('Reason', '<input name="reason" required minlength="3">')}<button class="btn btn-ghost btn-sm">Change</button></form>` : ''}
          <form class="prod-form prod-inline" id="svmEsc">${field('Escalate (reason)', '<input name="reason" required minlength="10" placeholder="Why it needs the next level">')}${field('Urgency', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], 'normal')}</select>`)}<button class="btn btn-ghost btn-sm">Escalate</button></form>
          ${t.status === 'resolved' ? '<button type="button" class="btn btn-ghost btn-sm" id="svmClose">Close ticket (manager review)</button>' : ''}
          <form class="prod-form prod-inline" id="svmExc">${field('Exception', `<select name="kind">${opt([['charge_waiver', 'Service charge waiver'], ['free_service', 'Free service'], ['warranty_exception', 'Warranty exception'], ['discount', 'Extra discount'], ['other', 'Other']], 'charge_waiver')}</select>`)}${field('Amount ₹', '<input type="number" name="amount" min="0" value="0">')}${field('Reason', '<input name="reason" required minlength="10">')}<button class="btn btn-ghost btn-sm">Request</button></form>
          <div id="svmCand"></div></div>
      </div>
      <div class="svm-box"><h3 class="prod-h3">Engineer report ${pill(t.review, t.review === 'approved' ? 'green' : t.review === 'correction_requested' ? 'red' : 'amber')}</h3>
        ${t.has_report ? `<dl class="svm-dl"><dt>Diagnosis</dt><dd>${esc(rep.diagnosis || '—')}</dd><dt>Work performed</dt><dd>${esc(rep.work_performed || '—')}</dd><dt>Notes</dt><dd>${esc(rep.notes || '—')}</dd><dt>Resolution</dt><dd>${esc(rep.resolution || '—')}</dd>
          <dt>Parts used</dt><dd>${rep.parts_used.length ? esc(rep.parts_used.map((x) => `${x.name || x.part || x.part_id || ''} ×${x.qty || 1}`).join(', ')) : '—'}</dd><dt>Machine condition</dt><dd>${esc(rep.machine_condition || '—')}</dd>
          <dt>Further action</dt><dd>${rep.further_action ? `${fmtDay(rep.further_action.date)}: ${esc(rep.further_action.reason)}` : '—'}</dd><dt>Photos / files</dt><dd>${rep.has_photo ? 'photo · ' : ''}${rep.files.length} file(s)${rep.has_signature ? ' · customer signature' : ''}</dd>
          <dt>Customer feedback</dt><dd>${rep.customer_feedback ? `${esc(rep.customer_feedback.rating)}★ ${esc(rep.customer_feedback.comment || '')}` : '—'}</dd><dt>Engineer remarks</dt><dd>${esc(rep.engineer_remarks || '—')}</dd></dl>
          ${d.can.review ? `<form class="prod-form prod-inline" id="svmReview">${field('Note', '<input name="note" placeholder="Needed for a correction">')}<button type="button" class="btn btn-primary btn-sm" data-rv="approve">Approve report</button><button type="button" class="btn btn-ghost btn-sm" data-rv="correction">Ask for correction</button></form>` : ''}
          ${d.report.reviews.length ? `<p class="prod-mute">History: ${d.report.reviews.map((x) => `${esc(x.status)}${x.decided_by_name ? ` by ${esc(x.decided_by_name)}` : ''} ${fmtMsT(x.decided_at || x.created_at)}${x.note ? ` – ${esc(x.note)}` : ''}`).join(' · ')}</p>` : ''}
          <p class="prod-mute">${d.report.revisions.length} saved version(s) of the report. The report is changed only by the engineer.</p>` : empty('The engineer has not written a report yet.')}</div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Communication and internal remarks</h3>
          <form class="prod-form" id="svmComm">${field('Channel', `<select name="channel">${opt([['internal', 'Internal remark'], ['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['visit', 'In person']], 'internal')}</select>`)}${field('What was said / done', '<textarea name="summary" rows="2" required minlength="3"></textarea>')}${field('Next follow-up', '<input type="date" name="next_followup_date">')}<button class="btn btn-ghost btn-sm">Save</button></form>
          ${d.comms.length ? `<ul class="svm-list">${d.comms.map((c) => `<li><b>${esc(c.channel_label)}</b> · ${fmtMsT(c.contact_at)} · ${esc(c.recorded_by_name || '')}<br>${esc(c.summary)}${c.next_followup_date ? ` <small>(follow-up ${fmtDay(c.next_followup_date)}${c.followup_done_at ? ', done' : ''})</small>` : ''}</li>`).join('')}</ul>` : empty('Nothing recorded yet.')}</div>
        <div class="svm-box"><h3 class="prod-h3">History</h3>
          <p><b>Assignments</b></p>${d.assignments.length ? `<ul class="svm-list">${d.assignments.map((a) => `<li>${fmtMsT(a.created_at)}: ${esc(a.from || '—')} → ${esc(a.to || '—')} by ${esc(a.by || '—')}${a.emergency ? ` ${pill('Emergency', 'red')}` : ''}${a.reason ? ` – ${esc(a.reason)}` : ''}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          ${(d.missed_deadlines || []).length ? `<p><b>Missed deadlines (kept)</b></p><ul class="svm-list">${d.missed_deadlines.map((m) => `<li>${esc(m.label)} due ${fmtMsT(m.due_at)}${m.cause ? ` · then ${esc(m.cause)}` : ''}</li>`).join('')}</ul>` : ''}
          ${(d.location_history || []).length ? `<p><b>Location changes</b></p><ul class="svm-list">${d.location_history.map((h) => `<li>${fmtMsT(h.changed_at)}: ${esc(Object.values(h.before).filter(Boolean).join(', ') || 'unknown')} → ${esc(Object.values(h.after).filter(Boolean).join(', '))} by ${esc(h.changed_by_name || '—')}${h.reason ? ` · ${esc(h.reason)}` : ''}</li>`).join('')}</ul>` : ''}
          <p><b>Escalations</b></p>${d.escalations.length ? `<ul class="svm-list">${d.escalations.map((e) => `<li>${esc(e.id)} ${pill(e.status, e.status === 'open' ? 'red' : 'green')} to ${esc(e.target_label)}: ${esc(e.reason)}${e.response ? ` – ${esc(e.response)}` : ''}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          <p><b>Spare parts</b></p>${d.spares.length ? `<ul class="svm-list">${d.spares.map((s) => `<li>${esc(s.part)} ×${s.qty} · ${esc(s.status_label)}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          <p><b>Service quotations / exceptions</b></p>${d.estimates.length + d.exceptions.length ? `<ul class="svm-list">${d.estimates.map((e) => `<li>${esc(e.id)} ${inr(e.total_amount)} · ${esc(e.status)}${e.payment_terms === 'advance' ? ' · advance before the visit' : ''}</li>`).join('')}${d.exceptions.map((e) => `<li>${esc(e.id)} ${esc(e.kind_label)} ${inr(e.amount)} · ${esc(e.status)}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          <p><b>Earlier tickets on this machine / customer</b></p>${d.history.length ? `<ul class="svm-list">${d.history.map((h) => `<li>${tLink(h.id)} ${fmtMs(h.created_at)} · ${esc(h.status)} · ${esc(h.complaint)}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
        </div></div>`;
    p.querySelector('#svmBack').onclick = () => { st.ticket = null; loadPane(); };
    openTicketLinks(p);
    const post = async (url, body, okMsg, method = 'POST') => { try { await api(url, { method, body }); say(okMsg); await refreshDash(); if (st.ticket === id) loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } };
    const form = (sel, fn) => { const f = p.querySelector(sel); if (f) f.onsubmit = (e) => { e.preventDefault(); fn(Object.fromEntries(new FormData(f))); }; };
    const cov = p.querySelector('#svmCov'); if (cov) cov.onclick = async () => { const r = await window.tpFormDialog({ title: `Warranty / AMC of ${id}`, confirmLabel: 'Save decision',
      fields: [{ name: 'coverage', label: 'Decision', type: 'select', required: true, options: [['warranty', 'Under warranty'], ['amc', 'Active AMC'], ['chargeable', 'Chargeable: warranty and AMC are over']] },
        { name: 'evidence', label: 'Evidence', type: 'select', required: true, options: Object.entries(d.evidence || {}) },
        { name: 'note', label: 'Which paper and what it says (the reason)', type: 'textarea', rows: 3, required: true, minlength: 10, maxlength: 500, hint: 'Missing papers are not a proof that the service is chargeable.' }],
      onSubmit: (v) => api(`/service-manager/tickets/${encodeURIComponent(id)}/coverage`, { method: 'POST', body: v }) }); if (r) { toast('Coverage saved.', 'ok'); renderTicket(id, p); } };
    const acc = p.querySelector('#svmAccept'); if (acc) acc.onclick = async () => { const r = await window.tpFormDialog({ title: `Customer accepts the charges: ${id}`, confirmLabel: 'Save',
      fields: [{ name: 'channel', label: 'How', type: 'select', required: true, options: [['call', 'Phone call'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp'], ['in_person', 'In person'], ['letter', 'Letter']] },
        { name: 'note', label: 'What the customer accepted and who said yes', type: 'textarea', rows: 3, required: true, minlength: 10, maxlength: 500 }],
      onSubmit: (v) => api(`/service-manager/tickets/${encodeURIComponent(id)}/accept-charges`, { method: 'POST', body: v }) }); if (r) { toast('Acceptance saved.', 'ok'); renderTicket(id, p); } };
    form('#svmBook', (v) => post(`/service-complaints/${encodeURIComponent(id)}/visit/schedule`, { scheduled_date: v.date, date: v.date }, 'Visit booked.'));
    form('#svmResch', (v) => post(`/service-complaints/${encodeURIComponent(id)}/visit/reschedule`, v, 'Visit moved.'));
    form('#svmPrio', (v) => post(`/service-manager/tickets/${encodeURIComponent(id)}/priority`, v, 'Priority changed.'));
    form('#svmEsc', (v) => post('/service-ops/escalations', { entity_type: 'ticket', entity_id: id, ...v }, 'Escalation sent.'));
    form('#svmComm', (v) => post('/service-ops/comms', { entity_type: 'ticket', entity_id: id, ...v, kind: v.channel === 'internal' ? 'internal' : 'communication' }, 'Saved.'));
    form('#svmExc', (v) => post('/service-manager/exceptions', { ticket_id: id, ...v }, 'Exception request sent.'));
    const close = p.querySelector('#svmClose'); if (close) close.onclick = () => { if (confirm('Close this ticket as the reviewing manager? The report is approved by this.')) post(`/service-complaints/${encodeURIComponent(id)}/close`, { closure_notes: 'Closed by the Service Manager after review' }, 'Ticket closed.'); };
    p.querySelectorAll('[data-rv]').forEach((b) => { b.onclick = () => post(`/service-manager/tickets/${encodeURIComponent(id)}/review`, { action: b.dataset.rv, note: document.querySelector('#svmReview [name=note]').value }, b.dataset.rv === 'approve' ? 'Report approved.' : 'Correction asked.'); });
    const ab = p.querySelector('#svmAssignBtn'); if (ab) ab.onclick = () => showCandidates(id, false);
  }
  async function refreshDash() { try { st.dash = await api(`/service-manager/dashboard?${base()}`); renderHead(); } catch (_) { /* keep the old numbers */ } }

  async function showCandidates(id, emergency) {
    const box = document.getElementById('svmCand'); if (!box) return;
    box.innerHTML = '<p class="prod-mute">Scoring engineers…</p>';
    try {
      const c = await api(`/service-manager/tickets/${encodeURIComponent(id)}/candidates${emergency ? '?emergency=1' : ''}`);
      box.innerHTML = `<h4 class="prod-h4">Engineers for ${esc(c.ticket.product || 'this machine')} · ${esc(c.ticket.city || c.ticket.state || '')}</h4>
        ${field('Reason (needed to move it from another engineer or for an emergency)', '<input id="svmReason" minlength="5">')}
        ${c.can.emergency && !emergency ? '<button type="button" class="pp-link" id="svmEm">Emergency assignment (allows overloaded engineers)</button>' : ''}
        ${table(['Engineer', 'Score', 'Why', 'Open', ''], c.candidates.map((e) => `<tr class="${e.eligible ? '' : 'prod-mute'}"><td>${esc(e.name)}${e.current ? ` ${pill('Current', 'blue')}` : ''}${e.recommended ? ` ${pill('Recommended', 'green')}` : ''}</td><td>${e.score}</td><td><small>${esc(e.why.join(' · '))}</small>${e.blocked ? `<br>${pill(e.blocked, 'red')}` : ''}</td><td>${e.open}/${c.overload_max}</td>
          <td>${e.eligible && !e.current ? `<button type="button" class="btn btn-primary btn-sm" data-eng="${e.id}">Assign</button>` : ''}</td></tr>`))}`;
      const em = box.querySelector('#svmEm'); if (em) em.onclick = () => showCandidates(id, true);
      box.querySelectorAll('[data-eng]').forEach((b) => {
        b.onclick = async () => {
          const body = { ticket_id: id, engineer_id: Number(b.dataset.eng), reason: box.querySelector('#svmReason').value, emergency };
          const done = async () => { say('Engineer assigned.'); await refreshDash(); if (st.ticket === id) loadPane({ quiet: true }); };
          try { await api('/service-manager/assign', { method: 'POST', body }); await done(); }
          catch (e) {
            // 20 Dec 2026: the engineer already has a visit that day. Only an explicit decision with a reason books anyway.
            if (e.data && e.data.code === 'VISIT_CONFLICT' && confirm(`${errText(e)}\n\nAssign anyway?`)) {
              const why = body.reason && body.reason.length >= 5 ? body.reason : prompt('Why assign despite the clash? (at least 5 characters)') || '';
              try { await api('/service-manager/assign', { method: 'POST', body: { ...body, reason: why, override: true } }); await done(); } catch (e2) { say(errText(e2), 'bad'); }
            } else say(errText(e), 'bad');
          }
        };
      });
    } catch (e) { box.innerHTML = `<div class="prod-status prod-status-error">${esc(errText(e))}</div>`; }
  }

  /* ---------------- assignment */
  async function paneAssignment(p) {
    const [w, rq] = await Promise.all([api('/service-manager/workload'), api('/service-manager/reopen-requests').catch(() => ({ rows: [] }))]);
    const reqs = Array.isArray(rq) ? rq : (rq.rows || []);
    p.innerHTML = `${reqs.length ? `<h3 class="prod-h3">Reopening requests (${reqs.length})</h3>${table(['Ticket', 'Customer', 'Why', 'Asked by', 'Finished', ''], reqs.map((r) => `<tr><td>${tLink(r.ticket)}</td><td>${esc(r.customer)}</td><td>${esc(r.reason)}</td><td>${esc(r.asked_by || '')}<br><small>${fmtMsT(r.at)}</small></td><td>${r.finished_at ? fmtMsT(r.finished_at) : '—'}${r.older ? `<br>${pill(`Older than ${r.window_days} days: review`, 'amber')}` : ''}</td><td>${r.can_decide ? `<button type="button" class="btn btn-primary btn-sm" data-rq="approve|${r.id}|${r.older ? 1 : ''}">Reopen</button> <button type="button" class="btn btn-ghost btn-sm" data-rq="reject|${r.id}">Keep closed</button>` : '<small class="prod-mute">The Super Admin decides</small>'}</td></tr>`))}` : ''}<h3 class="prod-h3">Unassigned tickets (${w.unassigned.length})</h3>
      ${w.unassigned.length ? table(['Ticket', 'Customer', 'Place', 'Machine', 'Priority', 'Waiting', 'Why unassigned'], w.unassigned.map((t) => `<tr><td>${tLink(t.id)}</td><td>${esc(t.customer)}</td><td>${esc([t.city, t.state].filter(Boolean).join(', '))}</td><td>${esc(t.product || '—')}</td><td>${prPill(t)}</td><td>${t.age_hours} h</td><td><small>${esc(t.reason || '')}</small></td></tr>`)) : empty('Every open ticket has an engineer.')}
      <h3 class="prod-h3">Engineer workload (limit ${w.overload_max} open)</h3>
      ${table(['Engineer', 'City', 'Skills', 'Open', 'Emergency', 'Visits today', 'Available'], w.engineers.map((e) => `<tr><td>${esc(e.name)}${e.overloaded ? ` ${pill('Overloaded', 'red')}` : ''}</td><td>${esc(e.city || '—')}</td><td><small>${esc(e.skills || 'General')}</small></td><td>${e.open}</td><td>${e.urgent}</td><td>${e.visits_today}</td><td>${!e.active ? pill('Inactive', 'slate') : e.on_leave ? pill(`Leave to ${fmtDay(e.on_leave)}`, 'amber') : esc(e.availability || 'Active')}</td></tr>`))}
      <h3 class="prod-h3">Assignment history</h3>
      ${w.history.length ? table(['When', 'Ticket', 'From', 'To', 'By', 'Reason'], w.history.map((a) => `<tr><td>${fmtMsT(a.at)}</td><td>${tLink(a.ticket_id)}</td><td>${esc(a.from || '—')}</td><td>${esc(a.to || '—')}${a.emergency ? ` ${pill('Emergency', 'red')}` : ''}</td><td>${esc(a.by || '—')}</td><td>${esc(a.reason || '')}</td></tr>`)) : empty('No assignments made from this panel yet.')}`;
    p.querySelectorAll('[data-rq]').forEach((b) => { b.onclick = async () => { const [action, rid, older] = b.dataset.rq.split('|'); const asked = prompt(action !== 'approve' ? 'Why the ticket stays closed (at least 5 characters)' : older ? 'Older ticket: why is it opened again and not registered as a new complaint? (at least 5 characters)' : 'Note (optional)'); if (asked === null) return; const note = asked.trim(); if ((action === 'reject' || older) && note.length < 5) { say('Please write the reason (at least 5 characters).', 'bad'); return; } try { await api(`/service-manager/reopen-requests/${rid}/decision`, { method: 'POST', body: { action, note } }); say(action === 'approve' ? 'Ticket reopened.' : 'Kept closed.'); await refreshDash(); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    openTicketLinks(p);
  }

  /* ---------------- visits: week calendar + daily list */
  async function paneVisits(p) {
    const t0 = st.vFrom || new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const v = await api(`/service-manager/visits?${qs({ from: t0, state: st.f.state, engineer_id: st.f.engineer_id })}`);
    const days = []; for (let i = 0; i < 7; i++) days.push(new Date(Date.parse(`${v.from}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
    const tone = { overdue: 'red', completed: 'green', in_progress: 'amber', scheduled: 'blue', upcoming: 'blue' };
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" data-shift="-7">← Week</button><b>${fmtDay(v.from)} – ${fmtDay(v.to)}</b><button type="button" class="btn btn-ghost btn-sm" data-shift="7">Week →</button></div>
      <div class="svm-cal">${days.map((d) => `<div class="svm-day"><h4>${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' })}</h4>${v.visits.filter((x) => x.date === d).map((x) => `<div class="svm-ev svm-ev-${x.status}">${x.ticket ? tLink(x.ticket) : esc(x.id)} ${esc(x.customer || '')}<br><small>${esc(x.engineer || 'No engineer')}</small></div>`).join('') || '<p class="prod-mute">—</p>'}</div>`).join('')}</div>
      <h3 class="prod-h3">Visit list</h3>
      ${v.visits.length ? table(['Date', 'Kind', 'Ticket / visit', 'Customer', 'Machine', 'Engineer', 'Location', 'Purpose', 'Status', 'Customer confirmation', 'Engineer remarks', ''], v.visits.map((x) => `<tr><td>${fmtDay(x.date)}</td><td>${x.kind === 'amc' ? 'AMC' : 'Ticket'}</td><td>${x.ticket ? tLink(x.ticket) : esc(x.id)}</td><td>${esc(x.customer || '—')}</td><td>${esc(x.machine || '—')}</td><td>${esc(x.engineer || '—')}</td><td>${esc(x.location)}</td><td>${esc(x.purpose)}</td><td>${pill(x.status, tone[x.status] || 'slate')}</td><td>${x.confirmation ? esc(`${x.confirmation.status}${x.confirmation.date ? ` ${x.confirmation.date}` : ''}`) : '—'}</td><td><small>${esc(x.remarks || '')}</small></td>
        <td>${x.can_reschedule ? `<button type="button" class="pp-link" data-resch="${esc(x.kind)}|${esc(x.kind === 'amc' ? x.id : x.ticket)}">Reschedule</button>` : ''}</td></tr>`)) : empty('No visits in this week.')}`;
    p.querySelectorAll('[data-shift]').forEach((b) => { b.onclick = () => { st.vFrom = new Date(Date.parse(`${v.from}T00:00:00Z`) + Number(b.dataset.shift) * 86400000).toISOString().slice(0, 10); loadPane(); }; });
    p.querySelectorAll('[data-resch]').forEach((b) => {
      b.onclick = async () => {
        const [kind, id] = b.dataset.resch.split('|');
        const date = prompt('New visit date (YYYY-MM-DD)'); if (!date) return;
        const reason = prompt('Reason for the change'); if (!reason) return;
        try {
          if (kind === 'amc') await api(`/amc/visits/${encodeURIComponent(id)}/reschedule`, { method: 'POST', body: { new_date: date, scheduled_date: date, reason } });
          else await api(`/service-complaints/${encodeURIComponent(id)}/visit/reschedule`, { method: 'POST', body: { new_date: date, reason } });
          say('Visit moved.'); loadPane();
        } catch (e) { say(errText(e), 'bad'); }
      };
    });
    openTicketLinks(p);
  }

  /* ---------------- report review */
  async function paneReviews(p) {
    const r = await api(`/service-manager/reviews?${qs({ ...st.f, box: st.revBox })}`);
    const chips = [['pending', 'To review'], ['correction', 'Correction asked'], ['awaiting_report', 'Awaiting report'], ['approved', 'Approved']];
    p.innerHTML = `<div class="pp-chips">${chips.map(([k, l]) => `<button type="button" class="pp-chip${st.revBox === k ? ' on' : ''}" data-box="${k}">${l}</button>`).join('')}</div>
      ${r.rows.length ? table(['Ticket', 'Customer', 'Engineer', 'Status', 'Review', 'Note'], r.rows.map((t) => `<tr><td>${tLink(t.id)}</td><td>${esc(t.customer)}</td><td>${esc(t.engineer || '—')}</td><td>${stPill(t.status)}</td><td>${esc(t.review)}</td><td><small>${esc(t.review_note || '')}</small></td></tr>`)) : empty('Nothing here.')}
      <p class="prod-mute">Open a ticket to read the full report and approve it or ask the engineer for a correction. Reports are never edited here.</p>`;
    p.querySelectorAll('[data-box]').forEach((b) => { b.onclick = () => { st.revBox = b.dataset.box; loadPane(); }; });
    openTicketLinks(p);
  }

  /* ---------------- spares */
  async function paneSpares(p) {
    const r = await api('/service-manager/spares');
    p.innerHTML = `${r.central_approval ? '<p class="prod-mute">Company policy: the Super Admin gives the final decision on spare requests. Forward them to Stores with your note.</p>' : ''}
      ${r.rows.length ? table(['Request', 'Ticket', 'Customer / machine', 'Part', 'Qty', r.stock_visible ? 'In stock' : '', 'Requested', 'Urgency', 'Status', ''], r.rows.map((s) => `<tr><td>${esc(s.id)}</td><td>${s.ticket ? tLink(s.ticket) : '—'}</td><td>${esc(s.customer || '—')}<br><small>${esc(s.machine || '')}</small></td><td>${esc(s.part)}<br><small>${esc(s.code || '')}</small></td><td>${s.qty}</td><td>${r.stock_visible ? esc(s.stock) : ''}</td><td>${fmtMs(s.requested_at)}<br><small>${esc(s.requested_by || '')}</small></td><td>${esc(s.urgency_label)}</td><td>${pill(s.status_label, s.status === 'rejected' ? 'red' : s.status === 'issued' ? 'green' : 'amber')}</td>
        <td>${['submitted', 'under_review'].includes(s.status) && r.can_decide ? `<button type="button" class="pp-link" data-sp="approved|${esc(s.id)}">Approve</button> <button type="button" class="pp-link" data-sp="rejected|${esc(s.id)}">Reject</button>` : ''}${!['rejected', 'issued'].includes(s.status) ? ` <button type="button" class="pp-link" data-fwd="${esc(s.id)}">Forward to Stores</button>` : ''}</td></tr>`)) : empty('No spare part requests.')}
      <p class="prod-mute">Stores issues the parts and changes stock; this panel does not change inventory.</p>`;
    p.querySelectorAll('[data-sp]').forEach((b) => { b.onclick = async () => { const [status, id] = b.dataset.sp.split('|'); const notes = status === 'rejected' ? prompt('Reason for rejecting') : ''; if (status === 'rejected' && !notes) return; try { await api(`/spares/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, notes } }); say('Saved.'); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    p.querySelectorAll('[data-fwd]').forEach((b) => { b.onclick = async () => { const note = prompt('Note for Stores (optional)') || ''; try { await api(`/service-manager/spares/${encodeURIComponent(b.dataset.fwd)}/forward`, { method: 'POST', body: { note } }); say('Forwarded to Stores.'); } catch (e) { say(errText(e), 'bad'); } }; });
    openTicketLinks(p);
  }

  /* ---------------- quotations & exceptions */
  // One decision form for every screen that approves a service estimate (this panel, Service Desk, ticket window). The approver
  // chooses the payment terms; "advance" is the only term that holds the visit. Returns the saved estimate or null.
  window.tpDecideEstimate = (id, decision) => window.tpFormDialog(decision === 'rejected'
    ? { title: `Reject ${id}`, confirmLabel: 'Reject', tone: 'danger', fields: [{ name: 'notes', label: 'Reason', type: 'textarea', rows: 3, required: true, minlength: 4, maxlength: 1000 }],
      onSubmit: (v) => api(`/service-estimates/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { decision, ...v } }) }
    : { title: `Approve ${id}`, confirmLabel: 'Approve',
      fields: [{ name: 'payment_terms', label: 'When the customer pays', type: 'select', required: true, options: [['after_work', 'After the work (the visit is not held)'], ['advance', 'In advance (the engineer starts after Accounts confirms)']] },
        { name: 'cover', label: 'Warranty / AMC', type: 'select', options: [['', 'Use the CRM record'], ['checked', 'I checked the papers: this work is not covered']], hint: 'If the CRM has no proof, or an AMC is active, choose "I checked" and write what the papers say.' },
        { name: 'notes', label: 'Note', type: 'textarea', rows: 3, maxlength: 1000 }],
      onSubmit: (v) => api(`/service-estimates/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { decision, payment_terms: v.payment_terms, notes: v.notes, coverage_confirmed: v.cover === 'checked' } }) });
  async function paneQuotations(p) {
    const r = await api(`/service-manager/quotations?status=${st.qStatus}`);
    p.innerHTML = `<div class="pp-chips">${[['pending', 'Waiting for a decision'], ['done', 'Decided'], ['all', 'All']].map(([k, l]) => `<button type="button" class="pp-chip${st.qStatus === k ? ' on' : ''}" data-qs="${k}">${l}</button>`).join('')}</div>
      <p class="prod-mute">Your limits: estimate up to ${inr(r.limits.estimate)}, discount up to ${r.limits.discount_pct}%, waiver / free service up to ${inr(r.limits.waiver)}. Above them, escalate to the next approver. You cannot approve your own requests.</p>
      <h3 class="prod-h3">Service quotations (estimates)</h3>
      ${r.estimates.length ? table(['Estimate', 'Ticket', 'Customer', 'Total', 'Discount', 'By', 'Status', ''], r.estimates.map((e) => `<tr><td>${esc(e.id)}</td><td>${tLink(e.ticket)}</td><td>${esc(e.customer || '—')}</td><td>${inr(e.total)}</td><td>${e.discount_pct}%</td><td>${esc(e.created_by || '—')}</td><td>${esc(e.status)}${e.over_limit ? ` ${pill('Above your limit', 'red')}` : ''}${e.reviewer ? `<br><small>${esc(e.reviewer)} ${fmtMs(e.reviewed_at)} ${esc(e.notes || '')}</small>${e.status !== 'rejected' && e.payment_terms_label ? `<br><small>${esc(e.payment_terms_label)}</small>` : ''}` : ''}</td>
        <td>${e.can_decide ? `<button type="button" class="pp-link" data-est="approved|${esc(e.id)}">Approve</button> <button type="button" class="pp-link" data-est="rejected|${esc(e.id)}">Reject</button>` : e.status === 'pending_approval' && e.over_limit ? `<button type="button" class="pp-link" data-escq="${esc(e.ticket)}|${esc(e.id)}">Escalate</button>` : ''}</td></tr>`)) : empty('No service quotations.')}
      <h3 class="prod-h3">Free service, warranty exceptions and waivers</h3>
      ${r.exceptions.length ? table(['Request', 'Ticket', 'Customer', 'Kind', 'Amount', 'Reason', 'By', 'Status', ''], r.exceptions.map((e) => `<tr><td>${esc(e.id)}</td><td>${tLink(e.ticket_id)}</td><td>${esc(e.customer || '—')}</td><td>${esc(e.kind_label)}</td><td>${inr(e.amount)}</td><td><small>${esc(e.reason)}</small></td><td>${esc(e.requested_by_name || '—')}</td><td>${esc(e.status)}${e.escalated_to ? ` → ${esc(e.escalated_to)}` : ''}${e.decision_note ? `<br><small>${esc(e.decision_note)}</small>` : ''}</td>
        <td>${e.can_decide ? `<button type="button" class="pp-link" data-exc="approve|${esc(e.id)}">Approve</button> <button type="button" class="pp-link" data-exc="reject|${esc(e.id)}">Reject</button>` : ''}${e.can_escalate ? ` <button type="button" class="pp-link" data-exc="escalate|${esc(e.id)}">Escalate</button>` : ''}</td></tr>`)) : empty('No exception requests.')}`;
    p.querySelectorAll('[data-qs]').forEach((b) => { b.onclick = () => { st.qStatus = b.dataset.qs; loadPane(); }; });
    p.querySelectorAll('[data-est]').forEach((b) => { b.onclick = async () => { const [decision, id] = b.dataset.est.split('|'); if (await window.tpDecideEstimate(id, decision)) { say('Decision saved.'); loadPane(); } }; });
    p.querySelectorAll('[data-escq]').forEach((b) => { b.onclick = async () => { const [ticket, id] = b.dataset.escq.split('|'); const reason = prompt('Why this estimate needs the next approver'); if (!reason) return; try { await api('/service-ops/escalations', { method: 'POST', body: { entity_type: 'ticket', entity_id: ticket, reason: `Estimate ${id} above my limit: ${reason}` } }); say('Escalated.'); } catch (e) { say(errText(e), 'bad'); } }; });
    p.querySelectorAll('[data-exc]').forEach((b) => { b.onclick = async () => { const [action, id] = b.dataset.exc.split('|'); const note = prompt(action === 'approve' ? 'Comment (optional)' : 'Reason') || ''; if (action !== 'approve' && !note) return; try { await api(`/service-manager/exceptions/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { action, note } }); say('Saved.'); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    openTicketLinks(p);
  }

  /* ---------------- AMC */
  async function paneAmc(p) {
    const r = await api(`/service-manager/amc?${qs({ state: st.f.state })}`);
    const tone = { active: 'green', expiring: 'amber', expired: 'red', renewed: 'slate' };
    p.innerHTML = `<p class="prod-mute">${r.expired} expired · ${r.renewals_pending} renewal follow-up(s) pending · maintenance due in the next ${r.notice_days} days: ${r.upcoming_visits.length}. Contract prices, terms and coverage are not changed here.</p>
      ${r.contracts.length ? table(['Contract', 'Customer', 'Machine', 'Valid', 'Status', 'Visits done / pending', 'Next maintenance', 'Renewal'], r.contracts.map((c) => `<tr><td>${esc(c.id)}</td><td>${esc(c.customer || '—')}<br><small>${esc(c.city || '')}</small></td><td>${esc(c.machine || '—')}</td><td>${fmtDay(c.start)} – ${fmtDay(c.expiry)}</td><td>${pill(c.status, tone[c.status])}${c.status !== 'renewed' ? ` <small>${c.days_left} d</small>` : ''}</td><td>${c.visits_done} / ${c.visits_pending}</td><td>${c.next_visit ? `${fmtDay(c.next_visit.date)}${c.next_visit.overdue ? ` ${pill('Overdue', 'red')}` : ''}<br><small>${esc(c.next_visit.engineer || 'No engineer')}</small>` : '—'}</td><td>${esc(c.renewal || '—')}</td></tr>`)) : empty('No AMC contracts in your area.')}`;
    await amcWork(p);
  }

  /* AMC renewal proposals and maintenance handovers from the AMC Coordinator (spec 2.11, 4 Dec 2026). The manager prepares
   * proposals; someone with the AMC Approve right (not the preparer) approves; the manager creates the renewal contract
   * on the approved terms; maintenance handovers are taken here and the engineer assigned. */
  async function amcWork(p) {
    let pr; let ho;
    try { [pr, ho] = await Promise.all([api('/amc-coordinator/proposals?box=todo'), api('/amc-coordinator/handovers?hstatus=submitted')]); } catch (_) { return; }
    const cov = Object.entries(pr.coverage || {});
    const engs = ((st.dash && st.dash.options && st.dash.options.engineers) || []).map((e) => [e.id, e.name]);
    const box = document.createElement('div');
    box.innerHTML = `<h3 class="prod-h3">AMC renewal proposals for you (${pr.rows.length})</h3>${pr.rows.length ? table(['Renewal', 'Contract', 'Customer', 'Expiry', 'Current', 'Asked', 'Status', 'Action'], pr.rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.amc_id)}</td><td>${esc(r.customer || '')}</td><td>${fmtDay(r.expiry)}</td>
        <td><small>${inr(r.current.value)} · ${esc(r.current.coverage || '')} · ${esc(r.current.frequency)}/yr</small></td><td><small>${esc(r.request_note || '')}${r.approval_note ? `<br><i>${esc(r.approval_note)}</i>` : ''}</small></td><td>${pill(r.status_label, 'amber')}</td>
        <td>${['proposal_requested', 'proposal_returned'].includes(r.status) && pr.can.prepare ? `<form class="prod-form prod-inline" data-prep="${esc(r.id)}">${field('Value ₹', `<input name="value" type="number" min="1" required value="${esc(r.proposed_value || r.current.value || '')}">`)}${field('Coverage', `<select name="coverage">${opt(cov, r.proposed_coverage || (r.draft && r.draft.coverage) || 'non_comprehensive')}</select>`)}${field('Months', `<input name="duration_months" type="number" min="6" max="60" value="${esc(r.proposed_duration_months || (r.draft && r.draft.duration_months) || 12)}">`)}${field('Visits/yr', `<input name="visits_per_year" type="number" min="1" max="12" value="${esc(r.proposed_visits_per_year || r.current.frequency || 4)}">`)}${field('Note (needed when price or coverage changes)', '<input name="note" maxlength="500">')}<button class="btn btn-ghost btn-sm">Send for approval</button></form>`
          : r.status === 'proposal_submitted' && pr.can.approve ? `<small>${inr(r.proposed_value)} · ${esc(r.coverage_label || '')} · ${r.proposed_duration_months} m · ${r.proposed_visits_per_year}/yr (by ${esc(r.prepared_by_name || '')})${(r.changes || []).length ? `<br><b>Changed:</b> ${r.changes.map((c) => `${esc(c.label)} ${esc(c.from)} → ${esc(c.to)}`).join('; ')}${r.proposal_note ? ` · ${esc(r.proposal_note)}` : ''}` : '<br>Same terms as the present contract'}</small><form class="prod-form prod-inline" data-dec="${esc(r.id)}">${field('Note', '<input name="note" maxlength="500">')}<button class="btn btn-primary btn-sm prod-btn-primary" value="approve">Approve</button><button class="btn btn-ghost btn-sm" value="return">Send back</button></form>`
          : ['customer_accepted', 'forwarded'].includes(r.status) && pr.can.finalise ? `<small>Customer accepted ${inr(r.proposed_value)}</small><br><button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-fin="${esc(r.id)}" data-acc="${r.accepted_ref ? 1 : ''}">Start the renewed contract</button>` : ''}</td></tr>`)) : '<p class="prod-mute">No renewal proposals waiting for you.</p>'}
      <h3 class="prod-h3">Maintenance visits handed over by the AMC Coordinator (${ho.rows.length})</h3>${ho.rows.length ? table(['Handover', 'Contract', 'Customer', 'Visit', 'Date', 'Type', 'Priority', 'Instructions', 'Previous maintenance', 'Take it'], ho.rows.map((h) => `<tr><td>${esc(h.id)}</td><td>${esc(h.amc_id)}</td><td>${esc(h.customer)}</td><td>${esc(h.visit_id)}</td><td>${fmtDay(h.scheduled_date)}</td><td>${esc(h.service_type)}</td><td>${esc(h.priority)}</td><td><small>${esc(h.instructions || '')}</small></td><td><small>${esc(h.previous_summary || '')}</small></td>
        <td><form class="prod-form prod-inline" data-ho="${esc(h.id)}">${ho.can.assign ? field('Engineer', `<select name="owner_id">${opt(engs, h.engineer_id || '', 'Keep current')}</select>`) : ''}<button class="btn btn-ghost btn-sm">Take</button></form></td></tr>`)) : '<p class="prod-mute">No new handovers.</p>'}`;
    p.appendChild(box);
    const act = async (url, body, msg) => { try { await api(url, { method: 'POST', body }); say(msg); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } };
    box.querySelectorAll('[data-prep]').forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); act(`/amc-coordinator/proposals/${encodeURIComponent(f.dataset.prep)}/prepare`, { ...v, value: Number(v.value), duration_months: Number(v.duration_months), visits_per_year: Number(v.visits_per_year) }, 'Proposal sent for approval.'); }; });
    box.querySelectorAll('[data-dec]').forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); const decision = (e.submitter && e.submitter.value) || 'approve'; act(`/amc-coordinator/proposals/${encodeURIComponent(f.dataset.dec)}/decision`, { decision, note: new FormData(f).get('note') }, decision === 'approve' ? 'Proposal approved.' : 'Sent back.'); }; });
    box.querySelectorAll('[data-fin]').forEach((b) => { b.onclick = async () => {
      const ask = b.dataset.acc ? {} : await window.tpFormDialog({ title: 'How did the customer accept?', fields: [{ name: 'accepted_how', label: 'Accepted by', type: 'select', required: true, options: [['signed_copy', 'Signed copy received'], ['email', 'Customer e-mail'], ['whatsapp', 'Customer WhatsApp message'], ['purchase_order', 'Customer purchase order']] }, { name: 'accepted_ref', label: 'Reference (document no., mail date)', required: true, minlength: 3 }], confirmLabel: 'Start the contract' });
      if (ask) act(`/amc-coordinator/proposals/${encodeURIComponent(b.dataset.fin)}/finalise`, ask, 'Renewed contract started.'); }; });
    box.querySelectorAll('[data-ho]').forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); act(`/amc-coordinator/handovers/${encodeURIComponent(f.dataset.ho)}/review`, v.owner_id ? { owner_id: Number(v.owner_id) } : {}, 'Handover taken.'); }; });
  }

  /* ---------------- complaints & feedback */
  async function paneComplaints(p) {
    const r = await api(`/service-manager/complaints?${qs({ period: st.period === 'custom' ? 'custom' : st.period, from: st.from, to: st.to, ...st.f })}`);
    const list = (title, rows, extra) => `<h3 class="prod-h3">${title} (${rows.length})</h3>${rows.length ? table(['Ticket', 'Customer', 'Engineer', 'Status', 'Priority', extra[0]], rows.slice(0, 50).map((t) => `<tr><td>${tLink(t.id)}</td><td>${esc(t.customer)}</td><td>${esc(t.engineer || '—')}</td><td>${stPill(t.status)}</td><td>${esc(t.priority_label)}</td><td>${extra[1](t)}</td></tr>`)) : '<p class="prod-mute">None.</p>'}`;
    p.innerHTML = `<p>Customer satisfaction: <b>${r.satisfaction != null ? `${r.satisfaction} / 5` : 'no feedback yet'}</b></p>
      ${list('Escalated or disputed', r.escalated, ['Open escalations', (t) => `${t.escalations_open}${t.disputed ? ' · reopened' : ''}`])}
      ${list('Delayed service', r.delayed, ['Age', (t) => `${t.age_hours} h`])}
      ${list('Repeat complaints', r.repeat, ['Repeats', (t) => `×${t.repeat_count}`])}
      ${list('Waiting for customer confirmation', r.awaiting_confirmation, ['Follow-up', (t) => (t.next_followup ? fmtDay(t.next_followup) : '—')])}
      ${list('Customer feedback', r.feedback, ['Rating', (t) => (t.feedback ? `${esc(t.feedback.rating)}★ ${esc(t.feedback.comment || '')}` : '')])}
      <h3 class="prod-h3">Follow-ups (${r.followups.length})</h3>${r.followups.length ? table(['Due', 'Ticket', 'What', 'By', ''], r.followups.map((f) => `<tr><td>${fmtDay(f.due)}${f.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${tLink(f.entity_id)}</td><td>${esc(f.summary)}</td><td>${esc(f.recorded_by_name || '')}</td><td><button type="button" class="pp-link" data-done="${f.id}">Done</button></td></tr>`)) : '<p class="prod-mute">None.</p>'}`;
    p.querySelectorAll('[data-done]').forEach((b) => { b.onclick = async () => { const note = prompt('What was done?'); if (!note) return; try { await api(`/service-ops/followups/${b.dataset.done}/done`, { method: 'POST', body: { note } }); say('Follow-up closed.'); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    openTicketLinks(p);
  }

  /* ---------------- engineers */
  async function panePerformance(p) {
    const r = await api(`/service-manager/performance?${base()}`);
    p.innerHTML = r.engineers.length ? table(['Engineer', 'Assigned', 'Open', 'Completed', 'Pending reports', 'Visits done', 'Overdue visits', 'Avg response (h)', 'Avg resolution (h)', 'Repeat', 'Feedback', 'Spares used', ...(r.attendance_visible ? ['Availability'] : [])], r.engineers.map((e) => `<tr><td>${esc(e.name)}</td><td>${e.assigned}</td><td>${e.open}</td><td>${e.completed}</td><td>${e.pending_reports}</td><td>${e.visits_completed}</td><td>${e.overdue_visits}</td><td>${e.avg_response_hours ?? '—'}</td><td>${e.avg_resolution_hours ?? '—'}</td><td>${e.repeat_complaints}</td><td>${e.feedback_avg != null ? `${e.feedback_avg}★ (${e.feedback_count})` : '—'}</td><td>${e.spares_used}</td>${r.attendance_visible ? `<td>${e.on_leave ? `Leave to ${fmtDay(e.on_leave)}` : esc(e.availability || '—')}</td>` : ''}</tr>`)) : empty('No engineers in your area.');
  }

  /* ---------------- escalations */
  async function paneEscalations(p) {
    const r = await api(`/service-ops/escalations?box=${st.escBox}`);
    p.innerHTML = `<div class="pp-chips">${[['all', 'All'], ['received', 'Sent to me'], ['raised', 'Raised by me']].map(([k, l]) => `<button type="button" class="pp-chip${st.escBox === k ? ' on' : ''}" data-eb="${k}">${l}</button>`).join('')}</div>
      ${r.length ? table(['Escalation', 'Record', 'Raised by', 'To', 'Urgency', 'Reason', 'Status', ''], r.map((e) => `<tr><td>${esc(e.id)}<br><small>${fmtMsT(e.created_at)}</small></td><td>${e.entity_type === 'ticket' ? tLink(e.entity_id) : esc(e.entity_id)}</td><td>${esc(e.raised_by_name || '—')}</td><td>${esc(e.target_label)}</td><td>${esc(e.priority)}</td><td><small>${esc(e.reason)}</small></td><td>${pill(e.status, e.status === 'open' ? 'red' : 'green')}${e.response ? `<br><small>${esc(e.response)}</small>` : ''}</td>
        <td>${e.can_respond ? `<button type="button" class="pp-link" data-er="resolved|${esc(e.id)}">Resolve</button> <button type="button" class="pp-link" data-er="returned|${esc(e.id)}">Return</button>` : ''}</td></tr>`)) : empty('No escalations.')}`;
    p.querySelectorAll('[data-eb]').forEach((b) => { b.onclick = () => { st.escBox = b.dataset.eb; loadPane(); }; });
    p.querySelectorAll('[data-er]').forEach((b) => { b.onclick = async () => { const [status, id] = b.dataset.er.split('|'); const note = prompt('Your answer'); if (!note) return; try { await api(`/service-ops/escalations/${encodeURIComponent(id)}/respond`, { method: 'POST', body: { status, note } }); say('Answered.'); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    openTicketLinks(p);
  }

  /* ---------------- reports */
  const REPORTS = [['status', 'Service ticket status'], ['engineer', 'Engineer performance'], ['branch', 'Branch-wise service'], ['state', 'State-wise service'], ['machine', 'Machine-wise service history'], ['complaints', 'Customer complaints'], ['repeat', 'Repeat complaints'], ['response', 'Response and resolution'], ['visits', 'Visit schedule'], ['spares', 'Spare parts usage'], ['quotations', 'Service quotation approvals'], ['amc', 'AMC service schedule'], ['escalations', 'Escalations']];
  async function paneReports(p) {
    const q = `${base()}&kind=${st.report}`;
    const r = await api(`/service-manager/reports?${q}`);
    p.innerHTML = `<div class="prod-bar">${field('Report', `<select id="svmRep">${opt(REPORTS, st.report)}</select>`)}${r.can_export ? `<a class="btn btn-ghost btn-sm" href="/api/service-manager/reports/export?${q}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Export needs the Export right.</span>'}<span class="prod-mute">${r.rows.length} row(s)</span></div>
      ${r.rows.length ? table(r.columns.map((c) => esc(c.replace(/_/g, ' '))), r.rows.slice(0, 300).map((row) => `<tr>${r.columns.map((c) => `<td>${esc(row[c] == null ? '' : row[c])}</td>`).join('')}</tr>`)) : empty('No rows for these filters.')}`;
    p.querySelector('#svmRep').onchange = (e) => { st.report = e.target.value; loadPane(); };
  }

  /* ---------------- rules (Super Admin) */
  async function paneRules(p) {
    const { rules } = await api('/service-ops/rules');
    const n = (k, l, min, max) => field(l, `<input type="number" name="${k}" value="${esc(rules[k])}" min="${min}" max="${max}" step="any">`);
    p.innerHTML = `<form class="prod-form" id="svmRules"><div class="svm-grid">
      <div>${n('overload_max', 'Overloaded at (open tickets per engineer)', 1, 200)}${n('sm_estimate_limit', 'Service Manager estimate limit ₹', 0, 1e9)}${n('sm_discount_limit_pct', 'Service Manager discount limit %', 0, 100)}${n('sm_waiver_limit', 'Waiver / free service limit ₹', 0, 1e9)}
        ${n('report_due_hours', 'Engineer report due after (hours)', 1, 720)}${n('confirm_due_hours', 'Customer confirmation due after (hours)', 1, 720)}${n('amc_visit_notice_days', 'AMC maintenance notice (days ahead)', 1, 90)}</div>
      <div>${['low', 'normal', 'high', 'urgent'].map((k) => field(`Priority name: ${k}`, `<input name="pl_${k}" value="${esc(rules.priority_labels[k])}" maxlength="30">`)).join('')}
        ${field('AMC reminder periods (days before expiry)', `<input name="amc_reminder_days" value="${esc(rules.amc_reminder_days.join(', '))}">`)}
        <label class="prod-check"><input type="checkbox" name="report_review_required" ${rules.report_review_required ? 'checked' : ''}> The Service Manager approves the engineer's report before the coordinator closes a ticket</label></div></div>
      <button class="btn btn-primary btn-sm prod-btn-primary">Save rules</button></form>`;
    const f = p.querySelector('#svmRules');
    f.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(f); const body = { priority_labels: {} };
      ['overload_max', 'sm_estimate_limit', 'sm_discount_limit_pct', 'sm_waiver_limit', 'report_due_hours', 'confirm_due_hours', 'amc_visit_notice_days', 'amc_reminder_days'].forEach((k) => { body[k] = fd.get(k); });
      ['low', 'normal', 'high', 'urgent'].forEach((k) => { body.priority_labels[k] = fd.get(`pl_${k}`); });
      body.report_review_required = fd.get('report_review_required') === 'on';
      try { await api('/service-ops/rules', { method: 'PUT', body }); say('Service rules saved.'); refresh(); } catch (err) { say(errText(err), 'bad'); }
    };
  }

  /* ---------------- open when the view opens */
  function open() { if (!mine()) return; const r = root(); if (!r) return; shell(r); refresh(); }
  function watch() {
    const v = document.getElementById('view-svcmgr'); if (!v || v.dataset.svmWatch) return; v.dataset.svmWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) open(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) open();
  }
  window.svmOpen = open;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
