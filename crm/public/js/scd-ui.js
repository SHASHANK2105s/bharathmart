/* Support / Service Coordinator panel (spec 2.10, 4 Dec 2026). Its own screen ('svccoord' view), first in the
 * coordinator's menu and under More modules for the Super Admin. Data: /api/service-coordinator/* and the shared
 * /api/service-ops/* (communication, follow-ups, escalations). Closing uses /service-complaints/:id/close (closure gate);
 * attachments use /service-jobs/tickets/:id/files (kind "customer"). The Service Desk screen is unchanged.
 * No engineer assignment, no technical edits, no quotation approvals here. Uses api(), toast() from app.js. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSA = () => { const u = me(); return !!u && (u.role === 'admin' || u.tier === 'super_admin'); };
  const mine = () => { const u = me(); return !!u && (u.tier === 'support' || isSA()); };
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
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const PTONE = { urgent: 'red', high: 'amber', normal: 'blue', low: 'slate' };
  const STATUS = { new: ['New', 'teal'], assigned: ['Assigned', 'blue'], visit_scheduled: ['Visit booked', 'blue'], in_progress: ['In progress', 'amber'], resolved: ['Resolved', 'green'], closed: ['Closed', 'slate'] };
  const stPill = (s) => pill((STATUS[s] || [s])[0], (STATUS[s] || [])[1] || 'slate');
  const prPill = (r) => pill(r.priority_label || r.priority, PTONE[r.priority] || 'blue');

  const TABS = [['dashboard', 'Dashboard'], ['intake', 'New complaint'], ['tickets', 'Tickets'], ['visits', 'Visit coordination'], ['followups', 'Follow-ups'], ['escalations', 'Escalations'], ['reports', 'Reports']];
  const st = { tab: 'dashboard', period: 'month', from: '', to: '', f: { state: '', branch: '', cat: '', status: '', customer: '', machine: '', engineer_id: '', search: '' }, card: '', dash: null, ticket: null, fuKind: '', report: 'status', escBox: 'all', found: null, dup: null };
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', ...st.f });

  function root() {
    const view = document.getElementById('view-svccoord'); if (!view) return null;
    let r = document.getElementById('scdRoot');
    if (!r) { r = document.createElement('div'); r.id = 'scdRoot'; r.className = 'prod-root svm-root scd-root'; view.appendChild(r); }
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1 id="scdTitle">Service Coordinator</h1><p class="prod-sub" id="scdSub">Receive complaints, create tickets, talk to customers and follow every ticket to closure.</p></div>
        <form class="prod-head-ctl prod-inline" id="scdPeriod" aria-label="Period">
          ${field('Period', `<select id="scdPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['custom', 'Custom range']], st.period)}</select>`)}
          <span id="scdCustom" hidden>${field('From', '<input type="date" id="scdFrom">')}${field('To', '<input type="date" id="scdTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
        </form></header>
      <form class="prod-fbar svm-filters" id="scdFilters" aria-label="Filters"></form>
      <div class="prod-status prod-status-error" id="scdErr" role="alert" hidden></div>
      <div class="prod-kpis pur-kpis-13 svm-kpis" id="scdKpis" aria-label="Dashboard cards">${Array.from({ length: 13 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
      <div class="prod-tabs" role="tablist" aria-label="Coordinator sections" id="scdTabs"></div>
      <section class="card prod-pane" id="scdPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#scdPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#scdCustom').hidden = st.period !== 'custom'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#scdPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#scdFrom').value; st.to = r.querySelector('#scdTo').value; if (!st.from || !st.to) { showErr('Choose both dates.'); return; } refresh(); };
  }
  function showErr(t) { const b = document.getElementById('scdErr'); if (!b) return; b.hidden = !t; b.textContent = t || ''; }
  async function refresh() {
    showErr('');
    try { st.dash = await api(`/service-coordinator/dashboard?${base()}`); renderHead(); renderTabs(); await loadPane(); }
    catch (e) { showErr(errText(e)); document.getElementById('scdKpis').innerHTML = ''; document.getElementById('scdPane').innerHTML = empty('Could not load the panel.'); }
  }
  async function refreshDash() { try { st.dash = await api(`/service-coordinator/dashboard?${base()}`); renderHead(); } catch (_) { /* keep */ } }
  function renderHead() {
    const d = st.dash; const o = d.options;
    document.getElementById('scdTitle').textContent = `Service Coordinator · ${d.who.name}`;
    document.getElementById('scdSub').textContent = `${d.who.state} · ${d.range.from === d.range.to ? fmtDay(d.range.from) : `${fmtDay(d.range.from)} – ${fmtDay(d.range.to)}`} · new tickets ${d.rules.coordinator_auto_assign ? 'are auto-assigned' : 'go to the Service Manager for assignment'}`;
    const fl = document.getElementById('scdFilters');
    fl.innerHTML = `${field('State', `<select name="state">${opt(o.states, st.f.state, 'All states')}</select>`)}${field('Branch', `<select name="branch">${opt(o.branches, st.f.branch, 'All branches')}</select>`)}
      ${field('Category', `<select name="cat">${opt(o.categories, st.f.cat, 'All categories')}</select>`)}${field('Status', `<select name="status">${opt(Object.entries(STATUS).map(([k, v]) => [k, v[0]]), st.f.status, 'All statuses')}</select>`)}
      ${field('Engineer', `<select name="engineer_id">${opt(o.engineers.map((e) => [e.id, e.name]), st.f.engineer_id, 'All engineers')}</select>`)}
      ${field('Customer', `<input name="customer" value="${esc(st.f.customer)}" placeholder="Name or phone">`)}${field('Machine', `<input name="machine" value="${esc(st.f.machine)}" placeholder="Model or serial">`)}
      ${field('Ticket no. / search', `<input type="search" name="search" value="${esc(st.f.search)}" placeholder="SC-…">`)}<button type="submit" class="btn btn-ghost btn-sm">Apply</button>`;
    fl.onsubmit = (e) => { e.preventDefault(); new FormData(fl).forEach((v, k) => { st.f[k] = String(v); }); refresh(); };
    fl.querySelectorAll('select').forEach((s) => { s.onchange = () => fl.requestSubmit(); });
    document.getElementById('scdKpis').innerHTML = d.cards.map((c) => `<button type="button" class="prod-kpi${st.card === c.key ? ' active' : ''}" data-card="${c.key}" aria-pressed="${st.card === c.key}" title="${esc(c.hint)}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${c.value.toLocaleString('en-IN')}</span><span class="prod-kpi-f">${esc(c.hint)}</span></span></button>`).join('');
    document.querySelectorAll('#scdKpis [data-card]').forEach((b) => { b.onclick = () => { st.card = b.dataset.card; st.tab = 'tickets'; st.ticket = null; renderHead(); renderTabs(); loadPane(); }; });
  }
  function renderTabs() {
    const t = document.getElementById('scdTabs');
    t.innerHTML = TABS.filter(([k]) => k !== 'intake' || st.dash.can.create).map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.tab === k ? ' on' : ''}" aria-selected="${st.tab === k}" data-tab="${k}">${l}</button>`).join('');
    t.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.ticket = null; if (st.tab !== 'tickets') st.card = ''; renderTabs(); loadPane(); }; });
  }
  const pane = () => document.getElementById('scdPane');
  let seq = 0;
  async function loadPane(opts = {}) {
    const my = ++seq; const live = pane();
    if (!opts.quiet) live.innerHTML = '<div class="prod-empty">Loading…</div>';
    const box = document.createElement('div');
    try {
      if (st.ticket) await renderTicket(st.ticket, box);
      else await ({ dashboard: paneDashboard, intake: paneIntake, tickets: paneTickets, visits: paneVisits, followups: paneFollowups, escalations: paneEscalations, reports: paneReports }[st.tab])(box);
    } catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
    if (my === seq) live.replaceChildren(...box.childNodes);
  }
  const links = (p) => p.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { st.ticket = b.dataset.open; st.tab = st.tab === 'intake' ? 'tickets' : st.tab; renderTabs(); loadPane(); }; });
  const tLink = (id) => `<button type="button" class="pp-link" data-open="${esc(id)}">${esc(id)}</button>`;

  /* ---------------- dashboard */
  async function paneDashboard(p) {
    const f = await api('/service-coordinator/followups');
    const top = f.items.filter((x) => x.overdue || x.due_today).slice(0, 12);
    p.innerHTML = `<div class="svm-grid"><div><h3 class="prod-h3">Due today and overdue</h3>${top.length ? table(['Due', 'Ticket', 'Customer', 'What'], top.map((x) => `<tr><td>${fmtDay(x.due)}${x.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${tLink(x.id)}</td><td>${esc(x.customer)}</td><td>${esc(x.label)}</td></tr>`)) : empty('Nothing due today.')}</div>
      <div><h3 class="prod-h3">Follow-up queues</h3><ul class="svm-list">${Object.entries(f.kinds).map(([k, l]) => `<li>${esc(l)}: <b>${f.counts[k]}</b></li>`).join('')}</ul>
      ${st.dash.can.create ? '<button type="button" class="btn btn-primary btn-sm prod-btn-primary" id="scdNew">+ New complaint</button>' : ''}</div></div>`;
    const n = p.querySelector('#scdNew'); if (n) n.onclick = () => { st.tab = 'intake'; renderTabs(); loadPane(); };
    links(p);
  }

  /* ---------------- intake */
  async function paneIntake(p) {
    const d = st.dash; const o = d.options;
    p.innerHTML = `<h3 class="prod-h3">1. Find the customer or machine first</h3>
      <form class="prod-form prod-inline" id="scdFind">${field('Name, company, phone, e-mail or serial no.', '<input name="q" minlength="3" required>')}<button class="btn btn-ghost btn-sm">Search</button></form>
      <div id="scdFound"></div>
      <h3 class="prod-h3">2. Complaint</h3>
      <form class="prod-form" id="scdIntake"><div class="svm-grid"><div>
        ${field('Customer name *', '<input name="name" required maxlength="120">')}${field('Company', '<input name="company" maxlength="160">')}
        ${field('Contact number *', '<input name="phone" required inputmode="tel" maxlength="20">')}${field('E-mail', '<input name="email" type="email" maxlength="120">')}
        ${field('City', '<input name="city" maxlength="80">')}${field('State', `<select name="state">${opt(o.states.length ? o.states : [me().state || ''], me().state || '')}</select>`)}
        ${field('Location / address', '<input name="location" maxlength="300">')}
        <input type="hidden" name="lead_id"><input type="hidden" name="machine_id">
      </div><div>
        ${field('Machine', '<input name="product" maxlength="120">')}${field('Serial number', '<input name="machine_serial_number" maxlength="60">')}
        ${field('Installation date (if known)', '<input type="date" name="installation_date">')}<p class="prod-mute" id="scdCover">Warranty / AMC: search the machine to see its cover.</p>
        ${field('Received via *', `<select name="source" required>${opt(o.sources, 'Phone')}</select>`)}${field('Complaint category *', `<select name="complaint_category" required>${opt(o.categories, '', 'Choose')}</select>`)}
        ${field('Complaint date', `<input type="date" name="complaint_date" value="${today()}" max="${today()}">`)}${field('Priority asked', `<select name="priority">${opt(['low', 'normal', 'high', 'urgent'].map((k) => [k, d.rules.priority_labels[k]]), 'normal')}</select>`)}
      </div></div>
      ${field('Complaint description *', '<textarea name="complaint" rows="3" required minlength="10"></textarea>')}
      ${field('Photos, videos, documents', '<input type="file" name="files" multiple accept="image/*,video/*,application/pdf">')}
      ${field('Next follow-up', '<input type="date" name="next_followup_date">')}
      <label class="prod-check"><input type="checkbox" name="verified"> I checked the customer and machine details</label>
      <div id="scdDup"></div>
      <button class="btn btn-primary btn-sm prod-btn-primary">Create ticket</button></form>`;
    const ff = p.querySelector('#scdFind');
    ff.onsubmit = async (e) => {
      e.preventDefault(); const q = new FormData(ff).get('q');
      try {
        const r = await api(`/service-coordinator/search?q=${encodeURIComponent(q)}`);
        const box = document.getElementById('scdFound');
        box.innerHTML = `${r.customers.length ? `<p><b>Customers</b></p>${table(['Customer', 'Phone', 'Place', ''], r.customers.map((c, i) => `<tr><td>${esc(c.company || c.name)}<br><small>${esc(c.name)}</small></td><td>${esc(c.phone || '')}</td><td>${esc([c.city, c.state].filter(Boolean).join(', '))}</td><td><button type="button" class="pp-link" data-cust="${i}">Use</button></td></tr>`))}` : '<p class="prod-mute">No customer found. Fill the form to log a new customer\'s complaint.</p>'}
          ${r.machines.length ? `<p><b>Machines</b></p>${table(['Machine', 'Serial', 'Customer', 'Installed', 'Warranty', 'AMC', ''], r.machines.map((m, i) => `<tr><td>${esc(m.model || '')}</td><td>${esc(m.serial || '')}</td><td>${esc(m.customer || '')}</td><td>${fmtDay(m.installed)}</td><td>${m.warranty ? esc(m.warranty.status) : '—'}</td><td>${m.amc ? esc(`${m.amc.id} ${m.amc.status}`) : 'No AMC'}</td><td><button type="button" class="pp-link" data-mach="${i}">Use</button></td></tr>`))}` : ''}`;
        const form = document.getElementById('scdIntake');
        const set = (k, v) => { const el = form.querySelector(`[name="${k}"]`); if (el && v != null && v !== '') el.value = v; };
        box.querySelectorAll('[data-cust]').forEach((b) => { b.onclick = () => { const c = r.customers[Number(b.dataset.cust)]; set('name', c.name); set('company', c.company); set('phone', c.phone); set('email', c.email); set('city', c.city); set('state', c.state); set('lead_id', c.id); checkDup(); }; });
        box.querySelectorAll('[data-mach]').forEach((b) => { b.onclick = () => { const m = r.machines[Number(b.dataset.mach)]; set('product', m.model); set('machine_serial_number', m.serial); set('machine_id', m.id); set('lead_id', m.lead_id); set('company', m.customer); set('phone', m.phone); set('city', m.city); set('state', m.state); if (m.installed) set('installation_date', m.installed); document.getElementById('scdCover').textContent = `Warranty: ${m.warranty ? `${m.warranty.status} (to ${fmtDay(m.warranty.end_date)})` : 'not recorded'} · AMC: ${m.amc ? `${m.amc.id} ${m.amc.status}` : 'none'}`; checkDup(); }; });
      } catch (err) { say(errText(err), 'bad'); }
    };
    const form = p.querySelector('#scdIntake');
    async function checkDup() {
      const v = Object.fromEntries(new FormData(document.getElementById('scdIntake')));
      try {
        const r = await api(`/service-coordinator/duplicates?${qs({ phone: v.phone, serial: v.machine_serial_number, machine_id: v.machine_id })}`);
        const box = document.getElementById('scdDup');
        box.innerHTML = r.matches.length ? `<div class="prod-status prod-status-error" role="alert"><b>Possible duplicate:</b> open ticket(s) ${r.matches.map((m) => (m.visible ? tLink(m.id) : esc(m.id))).join(', ')} for this customer / machine. Add the call to that ticket, or tick below to create a new one.
          <label class="prod-check"><input type="checkbox" name="confirm_new"> This is a different complaint</label>${field('Why it is different', '<input name="duplicate_reason" maxlength="300">')}</div>` : '';
        links(box);
      } catch (_) { /* ignore */ }
    }
    form.querySelector('[name="phone"]').onchange = checkDup; form.querySelector('[name="machine_serial_number"]').onchange = checkDup;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form); const body = {}; fd.forEach((v, k) => { if (k !== 'files') body[k] = v; });
      body.verified = fd.get('verified') === 'on'; body.confirm_new = fd.get('confirm_new') === 'on';
      body.idempotency_key = form.dataset.key || (form.dataset.key = `scd-${Date.now()}-${Math.random().toString(16).slice(2)}`);
      try {
        const r = await api('/service-coordinator/tickets', { method: 'POST', body });
        const files = fd.getAll('files').filter((f) => f && f.size);
        if (files.length) { const up = new FormData(); files.forEach((f) => up.append('files', f)); try { await api(`/service-jobs/tickets/${encodeURIComponent(r.id)}/files?kind=customer`, { method: 'POST', body: up }); } catch (err) { say(`Ticket created; attachments not saved: ${errText(err)}`, 'bad'); } }
        say(`Ticket ${r.id} created${r.forwarded ? ' and sent to the Service Manager' : ''}.`);
        await refreshDash(); st.ticket = r.id; st.tab = 'tickets'; renderTabs(); loadPane();
      } catch (err) {
        if (/duplicate|open ticket/i.test(errText(err))) await checkDup();
        say(errText(err), 'bad');
      }
    };
  }

  /* ---------------- tickets */
  async function paneTickets(p) {
    const r = await api(`/service-coordinator/tickets?${base()}&${qs({ card: st.card })}&size=200`);
    const cardName = st.card ? (st.dash.cards.find((c) => c.key === st.card) || {}).label : '';
    p.innerHTML = `<div class="prod-bar">${cardName ? `${pill(cardName, 'blue')} <button type="button" class="pp-link" id="scdAll">Show all tickets</button>` : ''}<span class="prod-mute">${r.total} ticket(s)</span></div>
      ${r.rows.length ? table(['Ticket', 'Customer', 'Machine', 'Category / source', 'Priority', 'Status', 'Engineer', 'Visit', 'Report', 'Flags'], r.rows.map((t) => `<tr>
        <td>${tLink(t.id)}<br><small class="prod-mute">${fmtMs(t.created_at)}</small></td><td>${esc(t.customer)}<br><small class="prod-mute">${esc(t.phone || '')}</small></td>
        <td>${esc((t.machine && t.machine.model) || t.product || '—')}<br><small class="prod-mute">${esc(t.serial || '')}</small></td><td>${esc(t.category || '—')}<br><small class="prod-mute">${esc(t.source || '')}</small></td>
        <td>${prPill(t)}</td><td>${stPill(t.status)}</td><td>${esc(t.engineer || (t.forwarded_at ? 'With the Service Manager' : '—'))}</td><td>${t.visit_date ? fmtDay(t.visit_date) : '—'}${t.visit_confirmation ? `<br><small>${esc(t.visit_confirmation.status)}</small>` : ''}</td>
        <td>${t.awaiting_report ? pill('Pending', 'amber') : t.has_report ? esc(t.review) : '—'}</td>
        <td>${!t.verified_at && t.open ? pill('Verify', 'amber') : ''}${t.delayed ? pill('Delayed', 'red') : ''}${t.escalations_open ? pill('Escalated', 'red') : ''}${t.followups ? pill(`${t.followups} follow-up`, 'blue') : ''}</td></tr>`)) : empty('No tickets match.')}`;
    const a = p.querySelector('#scdAll'); if (a) a.onclick = () => { st.card = ''; renderHead(); loadPane(); };
    links(p);
  }

  async function renderTicket(id, p) {
    const d = await api(`/service-coordinator/tickets/${encodeURIComponent(id)}`);
    const t = d.ticket;
    const confOpts = Object.entries({ proposed: 'Date proposed', confirmed: 'Customer confirmed', reschedule_requested: 'Customer asks another date', not_reachable: 'Not reachable', declined: 'Customer declined' });
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" id="scdBack">← Back</button><h2 class="prod-h2">${esc(t.id)} · ${esc(t.customer)}</h2>${prPill(t)} ${stPill(t.status)}${t.verified_at ? pill(`Verified by ${t.verified_by_name || ''}`, 'green') : pill('Not verified', 'amber')}</div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Customer, machine, status</h3><dl class="svm-dl">
          <dt>Contact</dt><dd>${esc(t.contact || '—')} · ${esc(t.phone || '')} ${esc(t.email || '')}</dd><dt>Location</dt><dd>${esc([t.address, t.city, t.state].filter(Boolean).join(', ') || '—')}</dd>
          <dt>Machine</dt><dd>${esc((t.machine && t.machine.model) || t.product || '—')} ${esc(t.serial || '')}</dd><dt>Warranty</dt><dd>${t.warranty ? esc(t.warranty.status) : '—'}</dd><dt>AMC</dt><dd>${t.amc ? esc(`${t.amc.id} · ${t.amc.status}`) : 'No AMC'}</dd>
          <dt>Category / source</dt><dd>${esc(t.category || '—')} · ${esc(t.source || '—')}</dd><dt>Received</dt><dd>${fmtMsT(t.created_at)} by ${esc(t.logged_by_name || '—')}</dd><dt>Complaint</dt><dd>${esc(t.complaint_full)}</dd>
          <dt>Engineer</dt><dd>${esc(t.engineer || (t.forwarded_at ? 'Waiting for the Service Manager to assign' : 'Not assigned'))}</dd><dt>Visit</dt><dd>${t.visit_date ? fmtDay(t.visit_date) : 'Not booked'}${t.visit_overdue ? ` ${pill('Overdue', 'red')}` : ''}</dd>
          <dt>Engineer report</dt><dd>${d.report_status && d.report_status.has_report ? `Submitted · review: ${esc(d.report_status.review)}` : t.awaiting_report ? 'Pending' : '—'}</dd></dl>
          <p class="prod-mute">The engineer and the Service Manager own the diagnosis and the assignment; this screen does not change them.</p>
          <p><b>Attachments</b></p>${d.files.length ? `<ul class="svm-list">${d.files.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.original_name)}</a> <small>${esc(f.kind)} · ${esc(f.uploaded_by_name || '')}</small></li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          ${d.can.upload ? '<form class="prod-form prod-inline" id="scdUp"><input type="file" name="files" multiple accept="image/*,video/*,application/pdf"><button class="btn btn-ghost btn-sm">Upload</button></form>' : ''}</div>
        <div class="svm-box"><h3 class="prod-h3">Actions</h3>
          ${d.can.verify ? `<form class="prod-form prod-inline" id="scdVerify">${field('Verified (what was checked)', '<input name="note" required minlength="3">')}<button class="btn btn-ghost btn-sm">Mark verified</button></form>` : ''}
          ${d.can.confirm_visit ? `<form class="prod-form prod-inline" id="scdVisit">${field('Visit confirmation', `<select name="status">${opt(confOpts, 'proposed')}</select>`)}${field('Proposed date', '<input type="date" name="proposed_date">')}${field('Confirmed date', '<input type="date" name="confirmed_date">')}${field('Customer availability', '<input name="availability" maxlength="300">')}${field('Visit address', '<input name="address" maxlength="500">')}${field('Remarks', '<input name="remarks" maxlength="1000">')}<label class="prod-check"><input type="checkbox" name="conflict"> Clashes with the engineer's booking (tell the Service Manager)</label><button class="btn btn-ghost btn-sm">Save</button></form>` : '<p class="prod-mute">Visit coordination starts after the Service Manager assigns an engineer.</p>'}
          ${d.can.closure_confirmation ? `<form class="prod-form" id="scdClosure"><b>Customer confirmation of the work</b>${field('Customer says', `<select name="status">${opt([['confirmed', 'Problem solved'], ['partly', 'Solved, with concerns'], ['not_satisfied', 'Not satisfied'], ['unreachable', 'Not reachable']], 'confirmed')}</select>`)}${field('Who confirmed', '<input name="customer_name" maxlength="100">')}${field('How', `<select name="method">${opt([['phone', 'Phone'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['in_person', 'In person']], 'phone')}</select>`)}${field('Date', `<input type="date" name="confirmed_on" value="${today()}" max="${today()}">`)}${field('Feedback (1-5)', '<input type="number" name="feedback_rating" min="1" max="5">')}${field('Pending concerns', '<input name="pending_concerns" maxlength="1000">')}${field('Remarks', '<input name="remarks" maxlength="1000">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save confirmation</button></form>` : ''}
          ${d.closure_confirmations.length ? `<ul class="svm-list">${d.closure_confirmations.map((c) => `<li>${fmtDay(c.confirmed_on)} · ${esc(c.status_label)}${c.customer_name ? ` (${esc(c.customer_name)}, ${esc(c.method)})` : ''}${c.feedback_rating ? ` · ${c.feedback_rating}/5` : ''}${c.pending_concerns ? ` · ${esc(c.pending_concerns)}` : ''}</li>`).join('')}</ul>` : ''}
          ${d.can.close ? '<button type="button" class="btn btn-ghost btn-sm" id="scdClose">Close ticket with the customer\'s confirmation</button>' : ''}
          <form class="prod-form prod-inline" id="scdEsc">${field('Escalate to the Service Manager (reason)', '<input name="reason" required minlength="10">')}${field('Urgency', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], 'normal')}</select>`)}<button class="btn btn-ghost btn-sm">Escalate</button></form>
          ${d.escalations.length ? `<ul class="svm-list">${d.escalations.map((e) => `<li>${esc(e.id)} ${pill(e.status, e.status === 'open' ? 'red' : 'green')} ${esc(e.reason)}${e.response ? ` – ${esc(e.response)}` : ''}</li>`).join('')}</ul>` : ''}</div>
      </div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Customer communication</h3>
          <form class="prod-form" id="scdComm">${field('Channel', `<select name="channel">${opt([['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['visit', 'In person'], ['sms', 'SMS'], ['internal', 'Internal remark']], 'call')}</select>`)}${field('Type', `<select name="kind">${opt([['communication', 'Customer communication'], ['clarification', 'Complaint clarification'], ['visit_confirmation', 'Visit confirmation'], ['followup', 'Follow-up'], ['internal', 'Internal coordination remark']], 'communication')}</select>`)}${field('When', '<input type="datetime-local" name="contact_at">')}${field('What was said', '<textarea name="summary" rows="2" required minlength="3"></textarea>')}${field('Customer response', '<input name="customer_response" maxlength="1000">')}${field('Next follow-up', '<input type="date" name="next_followup_date">')}<button class="btn btn-ghost btn-sm">Save</button></form>
          <p class="prod-mute">Entries are never edited or deleted; a correction is a new entry.</p>
          ${d.comms.length ? `<ul class="svm-list">${d.comms.map((c) => `<li><b>${esc(c.channel_label)}</b> · ${esc(c.kind_label)} · ${fmtMsT(c.contact_at)} · ${esc(c.recorded_by_name || '')}<br>${esc(c.summary)}${c.customer_response ? `<br><i>${esc(c.customer_response)}</i>` : ''}${c.next_followup_date ? ` <small>(follow-up ${fmtDay(c.next_followup_date)}${c.followup_done_at ? ', done' : ''})</small>` : ''}</li>`).join('')}</ul>` : empty('Nothing recorded yet.')}</div>
        <div class="svm-box"><h3 class="prod-h3">Visit confirmations</h3>${d.visit_confirmations.length ? `<ul class="svm-list">${d.visit_confirmations.map((c) => `<li>${fmtMsT(c.created_at)} · ${esc(c.status)}${c.proposed_date ? ` · proposed ${fmtDay(c.proposed_date)}` : ''}${c.confirmed_date ? ` · confirmed ${fmtDay(c.confirmed_date)}` : ''}${c.remarks ? ` · ${esc(c.remarks)}` : ''} <small>${esc(c.recorded_by_name || '')}</small></li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          <h3 class="prod-h3">Earlier tickets (same phone or machine)</h3>${d.history.length ? `<ul class="svm-list">${d.history.map((h) => `<li>${tLink(h.id)} ${fmtMs(h.created_at)} · ${esc(h.status)} · ${esc(h.complaint)}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}</div>
      </div>`;
    p.querySelector('#scdBack').onclick = () => { st.ticket = null; if (st.embedded && typeof window.tpScpBack === 'function') { window.tpScpBack(); return; } loadPane(); };
    links(p);
    const post = async (url, body, okMsg) => { try { const r = await api(url, { method: 'POST', body }); say(okMsg); await refreshDash(); if (st.ticket === id) loadPane({ quiet: true }); return r; } catch (e) { say(errText(e), 'bad'); return null; } };
    const form = (sel, fn) => { const f = p.querySelector(sel); if (f) f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); fn(v, f); }; };
    form('#scdVerify', (v) => post(`/service-coordinator/tickets/${encodeURIComponent(id)}/verify`, v, 'Marked verified.'));
    form('#scdVisit', (v) => post(`/service-coordinator/tickets/${encodeURIComponent(id)}/visit-confirmation`, { ...v, conflict: v.conflict === 'on' }, 'Visit confirmation saved.'));
    form('#scdClosure', async (v) => {
      const r = await post(`/service-coordinator/tickets/${encodeURIComponent(id)}/closure-confirmation`, v, 'Customer confirmation saved.');
      if (r && r.may_close && confirm('The customer confirmed. Close the ticket now?')) closeTicket(r.close_with);
    });
    form('#scdEsc', (v) => post('/service-ops/escalations', { entity_type: 'ticket', entity_id: id, ...v }, 'Escalated to the Service Manager.'));
    form('#scdComm', (v) => post('/service-ops/comms', { entity_type: 'ticket', entity_id: id, ...v, contact_at: v.contact_at ? new Date(v.contact_at).toISOString() : '' }, 'Saved.'));
    form('#scdUp', async (v, f) => { const up = new FormData(); [...f.querySelector('input[type=file]').files].forEach((x) => up.append('files', x)); try { await api(`/service-jobs/tickets/${encodeURIComponent(id)}/files?kind=customer`, { method: 'POST', body: up }); say('Uploaded.'); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } });
    async function closeTicket(w) {
      const last = d.closure_confirmations.find((c) => c.status === 'confirmed');
      const who = w || (last ? { name: last.customer_name, method: last.method } : null);
      if (!who || !who.name) { say('Record the customer\'s confirmation first.', 'bad'); return; }
      try { await api(`/service-complaints/${encodeURIComponent(id)}/close`, { method: 'POST', body: { closure_notes: 'Closed on the customer\'s confirmation (coordinator)', customer_confirmation: { name: who.name, method: who.method === 'in_person' ? 'in_person' : who.method } } }); say('Ticket closed.'); await refreshDash(); loadPane({ quiet: true }); }
      catch (e) { say(errText(e), 'bad'); }
    }
    const cb = p.querySelector('#scdClose'); if (cb) cb.onclick = () => { if (confirm('Close this ticket on the customer\'s confirmation?')) closeTicket(null); };
  }

  /* ---------------- visits */
  async function paneVisits(p) {
    const r = await api(`/service-coordinator/visits?${base()}`);
    p.innerHTML = r.rows.length ? table(['Ticket', 'Customer', 'Machine', 'Engineer', 'Booked', 'Proposed', 'Confirmed', 'Availability', 'Address', 'Customer', 'Visit', 'Remarks'], r.rows.map((v) => `<tr><td>${tLink(v.id)}</td><td>${esc(v.customer)}<br><small>${esc(v.phone || '')}</small></td><td>${esc(v.machine || '—')}</td><td>${esc(v.engineer || '—')}</td><td>${fmtDay(v.visit_date)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${fmtDay(v.proposed_date)}</td><td>${fmtDay(v.confirmed_date)}</td><td>${esc(v.availability || '')}</td><td><small>${esc(v.address || '')}</small></td><td>${v.confirmation ? esc(r.statuses[v.confirmation] || v.confirmation) : pill('Not contacted', 'amber')}</td><td>${v.visit_done ? pill('Done', 'green') : stPill(v.status)}</td><td><small>${esc(v.remarks || '')}</small></td></tr>`))
      : empty('No ticket has an engineer assigned yet.');
    links(p);
  }

  /* ---------------- follow-ups */
  async function paneFollowups(p) {
    const r = await api(`/service-coordinator/followups?${qs({ ...st.f, kind: st.fuKind })}`);
    p.innerHTML = `<div class="pp-chips"><button type="button" class="pp-chip${!st.fuKind ? ' on' : ''}" data-k="">All</button>${Object.entries(r.kinds).map(([k, l]) => `<button type="button" class="pp-chip${st.fuKind === k ? ' on' : ''}" data-k="${k}">${esc(l)} (${r.counts[k]})</button>`).join('')}</div>
      ${r.items.length ? table(['Due', 'Ticket', 'Customer', 'Phone', 'What', 'Engineer', ''], r.items.map((x) => `<tr><td>${fmtDay(x.due)}${x.overdue ? ` ${pill('Overdue', 'red')}` : x.due_today ? ` ${pill('Today', 'amber')}` : ''}</td><td>${tLink(x.id)}</td><td>${esc(x.customer)}</td><td>${esc(x.phone || '')}</td><td>${esc(x.label)}</td><td>${esc(x.engineer || '—')}</td><td>${x.followup_id ? `<button type="button" class="pp-link" data-done="${x.followup_id}">Done</button>` : ''}</td></tr>`)) : empty('No follow-ups.')}`;
    p.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { st.fuKind = b.dataset.k; loadPane(); }; });
    p.querySelectorAll('[data-done]').forEach((b) => { b.onclick = async () => { const note = prompt('What was done?'); if (!note) return; try { await api(`/service-ops/followups/${b.dataset.done}/done`, { method: 'POST', body: { note } }); say('Follow-up closed.'); await refreshDash(); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    links(p);
  }

  /* ---------------- escalations */
  async function paneEscalations(p) {
    const r = await api(`/service-ops/escalations?box=${st.escBox}`);
    p.innerHTML = `<div class="pp-chips">${[['all', 'All'], ['raised', 'Raised by me'], ['received', 'Sent to me']].map(([k, l]) => `<button type="button" class="pp-chip${st.escBox === k ? ' on' : ''}" data-eb="${k}">${l}</button>`).join('')}</div>
      ${r.length ? table(['Escalation', 'Ticket', 'Raised by', 'To', 'Urgency', 'Reason', 'Status'], r.map((e) => `<tr><td>${esc(e.id)}<br><small>${fmtMsT(e.created_at)}</small></td><td>${e.entity_type === 'ticket' ? tLink(e.entity_id) : esc(e.entity_id)}</td><td>${esc(e.raised_by_name || '—')}</td><td>${esc(e.target_label)}</td><td>${esc(e.priority)}</td><td><small>${esc(e.reason)}</small></td><td>${pill(e.status, e.status === 'open' ? 'red' : 'green')}${e.response ? `<br><small>${esc(e.response)}</small>` : ''}</td></tr>`)) : empty('No escalations.')}`;
    p.querySelectorAll('[data-eb]').forEach((b) => { b.onclick = () => { st.escBox = b.dataset.eb; loadPane(); }; });
    links(p);
  }

  /* ---------------- reports */
  const REPORTS = [['intake', 'Complaint intake'], ['creation', 'Ticket creation'], ['status', 'Ticket status'], ['followups', 'Customer follow-ups'], ['visits', 'Visit scheduling'], ['overdue', 'Overdue complaints'], ['confirmation', 'Pending customer confirmation'], ['source', 'Complaint source'], ['customer', 'Customer-wise service history']];
  async function paneReports(p) {
    const q = `${base()}&kind=${st.report}`;
    const r = await api(`/service-coordinator/reports?${q}`);
    p.innerHTML = `<div class="prod-bar">${field('Report', `<select id="scdRep">${opt(REPORTS, st.report)}</select>`)}${r.can_export ? `<a class="btn btn-ghost btn-sm" href="/api/service-coordinator/reports/export?${q}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Export needs the Export right.</span>'}<span class="prod-mute">${r.rows.length} rows</span></div>
      ${r.rows.length ? table(r.columns.map((c) => esc(c.replace(/_/g, ' '))), r.rows.slice(0, 300).map((row) => `<tr>${r.columns.map((c) => `<td>${esc(row[c] == null ? '' : row[c])}</td>`).join('')}</tr>`)) : empty('No rows for these filters.')}`;
    p.querySelector('#scdRep').onchange = (e) => { st.report = e.target.value; loadPane(); };
  }

  // 12 Dec 2026 (three-panel brief): the coordinator's sidebar sections are drawn by three-panel-ui.js, which sets
  // window.tpScpManaged and opens this screen embedded (its own cards / tabs hidden) for the parts it reuses: register
  // a complaint, a ticket's detail, follow-ups and escalations.
  function open() { if (!mine()) return; if (window.tpScpManaged && !st.embedded) return; const r = root(); if (!r) return; shell(r); r.classList.toggle('tp-embedded', !!st.embedded); r.hidden = false; refresh(); }
  window.scdEmbed = (tab, ticketId) => { st.embedded = true; if (tab) st.tab = tab; st.ticket = ticketId || null; if (st.tab !== 'tickets') st.card = ''; open(); };
  window.scdRelease = () => { st.embedded = false; const r = document.getElementById('scdRoot'); if (r) r.hidden = true; };
  function watch() {
    const v = document.getElementById('view-svccoord'); if (!v || v.dataset.scdWatch) return; v.dataset.scdWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) open(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) open();
  }
  window.scdOpen = open;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
