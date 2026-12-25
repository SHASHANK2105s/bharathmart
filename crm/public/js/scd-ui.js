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
      <form class="prod-form prod-inline" id="scdFind">${field('Phone, enquiry / customer no., order no., AMC no., serial no. or name', '<input name="q" minlength="3" required>')}<button class="btn btn-ghost btn-sm">Search</button></form>
      <div id="scdFound"></div>
      <h3 class="prod-h3">2. Complaint</h3>
      <form class="prod-form" id="scdIntake"><div class="svm-grid"><div>
        ${field('Customer name *', '<input name="name" required maxlength="120">')}${field('Company', '<input name="company" maxlength="160">')}
        ${field('Contact number *', '<input name="phone" required inputmode="tel" maxlength="20">')}${field('E-mail', '<input name="email" type="email" maxlength="120">')}
        ${field('City', '<input name="city" maxlength="80">')}${field('State', `<select name="state">${opt(o.states.length ? o.states : [me().state || ''], me().state || '')}</select>`)}
        ${field('Location / address', '<input name="location" maxlength="300">')}${field('PIN code', '<input name="pincode" inputmode="numeric" maxlength="6" pattern="[0-9]{6}">')}
        <input type="hidden" name="lead_id"><input type="hidden" name="machine_id">
      </div><div>
        ${field('Machine', '<input name="product" maxlength="120">')}${field('Serial number', '<input name="machine_serial_number" maxlength="60">')}
        ${field('Installation date (if known)', `<input type="date" name="installation_date" max="${today()}">`)}<p class="prod-mute" id="scdCover">Warranty / AMC: search the machine to see its cover. Without papers it stays "Coverage requires verification", never "chargeable".</p>
        ${field('Received via *', `<select name="source" required>${opt(o.sources, 'Phone')}</select>`)}${field('Complaint category *', `<select name="complaint_category" required>${opt(o.categories, '', 'Choose')}</select>`)}
        ${field('Complaint date', `<input type="date" name="complaint_date" value="${today()}" max="${today()}">`)}${field('Priority asked', `<select name="priority">${opt(['low', 'normal', 'high', 'urgent'].map((k) => [k, d.rules.priority_labels[k]]), 'normal')}</select>`)}
      </div></div>
      ${field('Complaint description *', '<textarea name="complaint" rows="3" required minlength="10"></textarea>')}
      ${field('Photos, videos, documents', '<input type="file" name="files" multiple accept="image/*,video/*,application/pdf">')}
      ${field('Next follow-up', `<input type="date" name="next_followup_date" min="${today()}">`)}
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
          ${r.machines.length ? `<p><b>Machines</b></p>${table(['Machine', 'Serial', 'Customer', 'Installed', 'Coverage', 'Before', ''], r.machines.map((m, i) => `<tr><td>${esc(m.model || '')}${m.order_id ? `<br><small>${esc(m.order_id)}</small>` : ''}</td><td>${esc(m.serial || '')}</td><td>${esc(m.customer || '')}</td><td>${fmtDay(m.installed)}</td><td>${pill(m.coverage_label || 'Coverage requires verification', { amc: 'green', warranty: 'teal', chargeable: 'amber' }[m.coverage] || 'red')}<br><small>${esc(m.coverage_reason || '')}</small></td><td><small>${Number(m.tickets || 0)} ticket(s), ${Number(m.visits || 0)} visit(s), ${Number(m.spare_requests || 0)} spare request(s)${(m.open_tickets || []).length ? `<br>Open: ${m.open_tickets.map(esc).join(', ')}` : ''}</small></td><td><button type="button" class="pp-link" data-mach="${i}">Use</button></td></tr>`))}` : ''}`;
        const form = document.getElementById('scdIntake');
        const set = (k, v) => { const el = form.querySelector(`[name="${k}"]`); if (el && v != null && v !== '') el.value = v; };
        box.querySelectorAll('[data-cust]').forEach((b) => { b.onclick = () => { const c = r.customers[Number(b.dataset.cust)]; set('name', c.name); set('company', c.company); set('phone', c.phone); set('email', c.email); set('city', c.city); set('state', c.state); set('lead_id', c.id); checkDup(); }; });
        box.querySelectorAll('[data-mach]').forEach((b) => { b.onclick = () => { const m = r.machines[Number(b.dataset.mach)]; set('product', m.model); set('machine_serial_number', m.serial); set('machine_id', m.id); set('lead_id', m.lead_id); set('company', m.customer); set('phone', m.phone); set('city', m.city); set('state', m.state); if (m.installed) set('installation_date', m.installed); document.getElementById('scdCover').textContent = `${m.coverage_label || 'Coverage requires verification'}: ${m.coverage_reason || ''}`; checkDup(); }; });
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

  /* 20 Dec 2026 (panel completion): one ticket on one page. Top: the next step and the deadlines. Left: the facts. Right: the
     work, one form per step; the form of the next step is open. Forms save through the v2 endpoints (service-support.js). */
  const COV = { amc: 'green', warranty: 'teal', chargeable: 'amber', unknown: 'red' };
  const DUE = (x) => (x.done ? pill(`${x.label}: done${x.met === false ? ' (late)' : ''}`, x.met === false ? 'amber' : 'green') : pill(`${x.label}: ${x.overdue ? 'late, was due' : 'by'} ${fmtMsT(x.due)}`, x.overdue ? 'red' : 'slate'));
  const localInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const statesList = (cur) => { const all = typeof STATES !== 'undefined' && Array.isArray(STATES) && STATES.length ? STATES : ((st.dash && st.dash.options.states) || []); return cur && !all.includes(cur) ? [cur, ...all] : all; };
  const li = (rows) => `<ul class="svm-list">${rows.join('')}</ul>`;
  const words = (s) => String(s || '').replace(/_/g, ' ');
  /* 21 Dec 2026 (owner decision B): a complaint without a state, seen by a coordinator of another state: only what is needed
     to find the location. One coordinator at a time takes the check; the location change is kept in the history. */
  function renderLocation(d, p, id) {
    const t = d.ticket; const c = d.can; const cl = d.claim; const enc = encodeURIComponent(id);
    const v2 = (path) => `/service-coordinator/v2/tickets/${enc}/${path}`;
    const reached = (d.call_outcomes || []).filter((o) => ['confirmed', 'more_info', 'unavailable', 'no_answer', 'busy', 'call_later', 'wrong_number', 'language'].includes(o.key));
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" id="scdBack">← Back</button><h2 class="prod-h2">${esc(t.id)} · ${esc(t.contact || t.customer || 'Customer')}</h2>${prPill(t)} ${pill('Location verification', 'amber')}</div>
      <div class="sc-next mine" id="scdNext"><div><small>Your next step</small><b>Find the location: state, city or PIN code</b></div></div>
      <div class="svm-grid sc-ticket">
        <div class="svm-box"><h3 class="prod-h3">What you can see</h3>
          <p class="prod-mute">The state of this complaint is not known yet, so you see only what is needed to find it. The complaint itself opens to the coordinators of the state once the location is saved.</p>
          <dl class="svm-dl"><dt>Received</dt><dd>${fmtMsT(t.created_at)} · ${esc(t.source || '—')}</dd><dt>Customer</dt><dd>${esc(t.contact || t.customer || '—')}</dd><dt>Phone</dt><dd>${esc(t.phone || 'no number')}</dd>
          <dt>Place given</dt><dd>${esc([t.address, t.city, t.pincode].filter(Boolean).join(', ') || 'Nothing given')}</dd><dt>Missing</dt><dd>${(d.needs_labels || []).map((x) => pill(x, 'amber')).join(' ') || '—'}</dd></dl></div>
        <div class="svm-box" id="scdWork"><h3 class="prod-h3">Location check</h3>
          ${cl && !c.mine ? `<div class="prod-status prod-status-error" id="scdLocBusy">${esc(cl.by_name || 'Another coordinator')} is checking this location (since ${fmtMsT(cl.at)}). Choose another complaint.</div>`
    : c.mine ? `<p id="scdLocMine">This check is yours until ${fmtMsT(cl.until)}. <button type="button" class="pp-link" id="scdLocRel">Give it back</button></p>`
      : `<p><button type="button" class="btn btn-primary btn-sm prod-btn-primary" id="scdLocTake">I will check it</button> <small class="prod-mute">One coordinator at a time, for ${esc(d.claim_minutes)} minutes.</small></p>`}
          ${c.mine ? `<p>${c.call ? `<button type="button" class="btn btn-ghost btn-sm" id="scdDial" ${t.phone ? '' : 'disabled'}>Call Customer</button> ` : ''}${t.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(String(t.phone).replace(/[^\d+]/g, ''))}">Dial on this phone</a>` : ''}</p><p class="prod-mute" id="scdDialMsg" role="status"></p>
          <form class="prod-form" id="scdLoc">${field('PIN code', `<input name="pincode" inputmode="numeric" maxlength="6" value="${esc(t.pincode || '')}" placeholder="Finds state and city">`)}${field('State', `<select name="state">${opt(statesList(''), '', 'Choose')}</select>`)}${field('City', `<input name="city" maxlength="80" value="${esc(t.city || '')}">`)}${field('Address', `<input name="address" maxlength="500" value="${esc(t.address || '')}">`)}<button class="btn btn-primary btn-sm prod-btn-primary">Save location</button></form>
          ${c.call ? `<form class="prod-form prod-inline" id="scdCall"><input type="hidden" name="call_id" value="">${field('Outcome of the call', `<select name="outcome" required>${opt(reached.map((o) => [o.key, o.label]), '', 'Choose')}</select>`)}${field('What was said', '<input name="notes" maxlength="1500">')}<button class="btn btn-ghost btn-sm">Save call</button></form>` : ''}` : ''}</div>
      </div>`;
    const $1 = (s) => p.querySelector(s);
    $1('#scdBack').onclick = () => { st.ticket = null; if (st.embedded && typeof window.tpScpBack === 'function') { window.tpScpBack(); return; } loadPane(); };
    const again = async () => { await refreshDash(); if (st.ticket === id) loadPane({ quiet: true }); };
    const act = async (url, body, okMsg) => { try { const r = await api(url, { method: 'POST', body }); say((r && r.message) || okMsg); return r; } catch (e) { say(errText(e), 'bad'); return null; } };
    const take = $1('#scdLocTake'); if (take) take.onclick = async () => { await act(v2('location'), {}, 'The location check is yours.'); again(); };
    const rel = $1('#scdLocRel'); if (rel) rel.onclick = async () => { await act(v2('location'), { release: true }, 'Given back.'); again(); };
    const dial = $1('#scdDial'); if (dial) dial.onclick = async () => { const m = document.getElementById('scdDialMsg'); try { const r = await api(v2('call'), { method: 'POST', body: {} }); m.textContent = r.message; const h = p.querySelector('#scdCall [name="call_id"]'); if (h) h.value = r.call_id || ''; } catch (e) { m.textContent = errText(e); } };
    const lf = $1('#scdLoc'); if (lf) lf.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(lf)); const body = {}; Object.entries(v).forEach(([k, x]) => { if (x && String(x) !== String(t[k] || '')) body[k] = x; });
      if (!body.state && !body.pincode) { say('Choose the state or give the PIN code.', 'bad'); return; }
      const r = await act(v2('details'), body, 'Location saved.'); if (r) { if (r.left_your_area) { st.ticket = null; loadPane(); } else again(); } };
    const cf = $1('#scdCall'); if (cf) cf.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(cf)); if (!v.call_id) delete v.call_id; if (await act(v2('call-outcome'), v, 'Call saved.')) again(); };
  }
  async function renderTicket(id, p) {
    const d = await api(`/service-coordinator/tickets/${encodeURIComponent(id)}`);
    if (d.limited) { renderLocation(d, p, id); return; }
    const t = d.ticket; const c = d.can; const nx = d.next_step || {}; const dup = d.duplicate;
    const openForm = st.form || (nx.mine ? nx.form : '') || ''; st.form = '';
    const box = (key, title, html, show = true) => (show ? `<details class="sc-act" data-form="${key}"${openForm === key ? ' open' : ''}><summary>${title}</summary><div class="sc-act-b">${html}</div></details>` : '');
    const confOpts = Object.entries({ confirmed: 'Customer agreed the date', proposed: 'Date proposed, waiting for the customer', reschedule_requested: 'Customer asks for another date', not_reachable: 'Customer not reachable', declined: 'Customer does not want the visit' });
    const needs = t.needs_check || []; const noOutcome = (d.calls_without_outcome || []).filter((x) => x.direction !== 'inbound');
    const nextHtml = nx.label ? `<div class="sc-next${nx.mine ? ' mine' : ''}" id="scdNext"><div><small>${nx.mine ? 'Your next step' : nx.who ? `Now with: ${esc(nx.who)}` : 'Status'}</small><b>${esc(nx.label)}</b></div>${nx.mine && nx.form ? `<button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-go="${esc(nx.form)}">Start</button>` : ''}</div>` : '';
    const callForm = `<p>${esc(t.contact || t.customer)} · <b>${esc(t.phone || 'no number')}</b>${t.preferred_language ? ` · speaks ${esc(t.preferred_language)}` : ''}</p>
      <p><button type="button" class="btn btn-primary btn-sm prod-btn-primary" id="scdDial" ${t.phone ? '' : 'disabled'}>Call Customer</button> ${t.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(String(t.phone).replace(/[^\d+]/g, ''))}">Dial on this phone</a>` : ''}</p>
      <p class="prod-mute" id="scdDialMsg" role="status">${noOutcome.length ? `A call of ${fmtMsT(noOutcome[0].started_at)} has no outcome yet. Choose it below.` : ''}</p>
      <form class="prod-form" id="scdCall"><input type="hidden" name="call_id" value="${noOutcome.length ? esc(noOutcome[0].id) : ''}">
        ${field('Outcome of the call *', `<select name="outcome" required>${opt(d.call_outcomes.filter((o) => o.key !== 'appointment' || (t.engineer_id && t.open)).map((o) => [o.key, o.label]), '', 'Choose')}</select>`)}
        <span data-need="callback" hidden>${field('Next call (empty = the CRM plans it)', `<input type="datetime-local" name="callback_at" min="${localInput(Date.now())}">`)}</span>
        <span data-need="language" hidden>${field('Customer speaks', `<select name="language">${opt(d.languages || [], t.preferred_language, 'Choose')}</select>`)}</span>
        <span data-need="visit_date" hidden>${field('Agreed visit date', `<input type="date" name="visit_date" min="${today()}" value="${esc(t.visit_date && t.visit_date >= today() ? t.visit_date : '')}">`)}</span>
        <span data-need="rating" hidden>${field('Rating (1-5, if given)', '<input type="number" name="feedback_rating" min="1" max="5">')}</span>
        ${field('What was said', '<textarea name="notes" rows="2" maxlength="1500"></textarea>')}<button class="btn btn-primary btn-sm prod-btn-primary">Save outcome</button></form>
      <p class="prod-mute">Busy, no answer and not available: the CRM plans the next call by itself. Choose a time only if the customer asked for one.</p>`;
    const detailsForm = `${needs.length ? `<p>Still missing: ${(d.needs_labels || []).map((x) => pill(x, 'amber')).join(' ')}</p>` : '<p class="prod-mute">Correct a wrong entry here. The old value stays in the history.</p>'}
      <form class="prod-form" id="scdDetails">${field('Customer name', `<input name="name" maxlength="120" value="${esc(needs.includes('name') ? '' : t.contact || '')}">`)}${field('Company', `<input name="company" maxlength="160" value="${esc(t.company || '')}">`)}${field('Phone', `<input name="phone" inputmode="tel" maxlength="20" value="${esc(t.phone || '')}">`)}${field('E-mail', `<input name="email" type="email" maxlength="120" value="${esc(t.email || '')}">`)}
        ${field('PIN code', `<input name="pincode" inputmode="numeric" maxlength="6" value="${esc(t.pincode || '')}" placeholder="Finds state and city">`)}${field('State', `<select name="state" ${t.engineer_id && t.state ? 'disabled' : ''}>${opt(statesList(t.state), t.state, 'Choose')}</select>`)}${field('City', `<input name="city" maxlength="80" value="${esc(t.city || '')}">`)}${field('Address', `<input name="address" maxlength="500" value="${esc(t.address || '')}">`)}
        ${field('Machine serial number', `<input name="machine_serial_number" maxlength="60" value="${esc(t.serial || '')}">`)}${field('Installed on', `<input type="date" name="installation_date" max="${today()}" value="${esc(t.installation_date && /^\d{4}-\d\d-\d\d$/.test(t.installation_date) ? t.installation_date : '')}">`)}${field('Language', `<select name="preferred_language">${opt(d.languages || [], t.preferred_language, 'Not known')}</select>`)}
        ${needs.includes('details') ? field('Problem in the customer\'s words', '<textarea name="complaint" rows="2" minlength="10"></textarea>') : ''}
        ${needs.includes('machine_owner') ? '<label class="prod-check"><input type="checkbox" name="confirm_owner"> This customer really uses this machine</label>' : ''}${needs.includes('wrong_number') ? '<label class="prod-check"><input type="checkbox" name="number_checked"> I checked the number, it is correct</label>' : ''}
        <button class="btn btn-primary btn-sm prod-btn-primary">Save details</button></form>`;
    const dupForm = dup ? `<p><b>${esc(dup.kind_label || 'Possible duplicate')}</b>: ${dup.visible ? tLink(dup.id) : esc(dup.id)}${dup.status ? ` (${esc((STATUS[dup.status] || [dup.status])[0])}, ${fmtMsT(dup.created_at)})` : ''}</p>${dup.complaint ? `<div class="sc-cmp"><div><small>Earlier ticket</small>${esc(dup.complaint)}</div><div><small>This ticket</small>${esc(t.complaint_full)}</div></div>` : ''}
      <form class="prod-form" id="scdDupe">${field('Decision', `<select name="decision" required>${opt([['same', 'Same complaint: join with the earlier ticket'], ['new_fault', 'New fault: keep as its own ticket']], '', 'Choose')}</select>`)}${field('How do you know', '<input name="note" required minlength="5" maxlength="500">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save decision</button></form>` : '';
    const covForm = `<p>${esc(t.coverage_reason || '')}</p><p class="prod-mute">Look at the invoice, warranty card or AMC copy. Missing papers are not a proof that the service is chargeable.</p>
      <form class="prod-form" id="scdCov">${field('The papers show', `<select name="coverage" required>${opt([['warranty', 'Under warranty'], ['amc', 'Active AMC'], ['chargeable', 'Warranty and AMC are over (the Service Manager decides)']], '', 'Choose')}</select>`)}${field('Evidence', `<select name="evidence" required>${opt(Object.entries(d.evidence || {}), '', 'Choose')}</select>`)}${field('Which paper and what it says', '<input name="note" required minlength="10" maxlength="500">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save check</button></form>`;
    const visitForm = c.confirm_visit ? `<form class="prod-form" id="scdVisit">${field('Customer answer', `<select name="status">${opt(confOpts, 'confirmed')}</select>`)}<span data-v="confirmed">${field('Agreed date', `<input type="date" name="confirmed_date" min="${today()}" value="${esc(t.visit_date && t.visit_date >= today() ? t.visit_date : '')}">`)}</span><span data-v="proposed">${field('Proposed date', `<input type="date" name="proposed_date" min="${today()}">`)}</span>${field('Time the customer is available', '<input name="availability" maxlength="300">')}${field('Visit address', `<input name="address" maxlength="500" value="${esc(t.address || '')}">`)}${field('Remarks', '<input name="remarks" maxlength="1000">')}<label class="prod-check" data-v="proposed"><input type="checkbox" name="conflict"> The engineer is not free on this date (tell the Service Manager)</label><button class="btn btn-primary btn-sm prod-btn-primary">Save</button></form>
      <p class="prod-mute">An agreed date is booked with the assigned engineer at once when the engineer is free, it is a working day and no advance payment is waiting. If not, the CRM says why; a clash with the engineer goes to the Service Manager.</p>` : '<p class="prod-mute">The visit date is agreed after the Service Manager assigns an engineer.</p>';
    const closureForm = `<form class="prod-form" id="scdClosure">${field('Customer says', `<select name="status">${opt([['confirmed', 'Problem solved'], ['partly', 'Solved, with concerns'], ['not_satisfied', 'Not satisfied'], ['unreachable', 'Not reachable']], 'confirmed')}</select>`)}${field('Who confirmed', '<input name="customer_name" maxlength="100">')}${field('How', `<select name="method">${opt([['phone', 'Phone'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['in_person', 'In person']], 'phone')}</select>`)}${field('Date', `<input type="date" name="confirmed_on" value="${today()}" max="${today()}">`)}${field('Rating (1-5)', '<input type="number" name="feedback_rating" min="1" max="5">')}${field('Concerns', '<input name="pending_concerns" maxlength="1000">')}${field('Remarks', '<input name="remarks" maxlength="1000">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save answer</button></form>`;
    const histRows = [
      ...(d.visit_history || []).slice().reverse().map((v) => `<li>${fmtMsT(v.rescheduled_at)} · ${v.cancelled ? `visit of ${fmtDay(v.previous_date)} cancelled` : v.previous_date ? `moved from ${fmtDay(v.previous_date)} to ${fmtDay(v.new_date)}` : `booked for ${fmtDay(v.new_date)}`}${v.reason ? ` · ${esc(v.reason)}` : ''}</li>`),
      ...d.visit_confirmations.map((x) => `<li>${fmtMsT(x.created_at)} · ${esc(words(x.status))}${x.proposed_date ? ` · proposed ${fmtDay(x.proposed_date)}` : ''}${x.confirmed_date ? ` · agreed ${fmtDay(x.confirmed_date)}` : ''}${x.remarks ? ` · ${esc(x.remarks)}` : ''} <small>${esc(x.recorded_by_name || '')}</small></li>`)];
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" id="scdBack">← Back</button><h2 class="prod-h2">${esc(t.id)} · ${esc(t.customer)}</h2>${prPill(t)} ${stPill(t.status)} ${pill(t.coverage_label || 'Coverage requires verification', COV[t.coverage] || 'red')} ${t.verified_at ? pill(`Verified by ${t.verified_by_name || ''}`, 'green') : pill('Not verified', 'amber')}${t.reopened ? ` ${pill(`Reopened ${t.reopen_count}×`, 'amber')}` : ''}${t.unhappy ? ` ${pill('Customer not satisfied', 'red')}` : ''}</div>
      ${nextHtml}<div class="sc-due" aria-label="Deadlines">${(t.deadlines || []).filter((x) => x.due).map(DUE).join(' ')}</div>${(d.missed_deadlines || []).length ? `<p class="prod-mute" id="scdMissed">Missed earlier (kept): ${d.missed_deadlines.map((m) => `${esc(m.label)} due ${fmtMsT(m.due_at)}${m.cause ? `, then ${esc(m.cause)}` : ''}`).join(' · ')}</p>` : ''}
      <div class="svm-grid sc-ticket">
        <div class="svm-box"><h3 class="prod-h3">Customer and machine</h3><dl class="svm-dl">
          <dt>Contact</dt><dd>${esc(t.contact || '—')} · ${esc(t.phone || 'no number')} ${esc(t.email || '')}</dd><dt>Place</dt><dd>${esc([t.address, t.city, t.state, t.pincode].filter(Boolean).join(', ') || '—')}</dd>
          <dt>Machine</dt><dd>${esc((t.machine && t.machine.model) || t.product || '—')} ${esc(t.serial || '')}</dd><dt>Installed</dt><dd>${t.installation_date ? (/^\d+$/.test(String(t.installation_date)) ? fmtMs(t.installation_date) : fmtDay(t.installation_date)) : 'Not known'}</dd>
          <dt>Warranty</dt><dd>${t.warranty ? `${esc(t.warranty.status)}${t.warranty.end_day ? ` · to ${fmtDay(t.warranty.end_day)}` : t.warranty.end_date ? ` · to ${fmtMs(t.warranty.end_date)}` : ''}` : 'Not recorded'}</dd><dt>AMC</dt><dd>${t.amc ? `${esc(t.amc.id)} · ${esc(t.amc.status)}${t.amc.expiry_date ? ` · to ${fmtMs(t.amc.expiry_date)}` : ''}` : 'No AMC for this machine'}</dd><dt>Coverage</dt><dd>${esc(t.coverage_reason || t.coverage_label || '')}</dd>
          <dt>Problem</dt><dd>${esc(t.complaint_full)}</dd><dt>Type / source</dt><dd>${esc(t.category || '—')} · ${esc(t.original_source || t.source || '—')}</dd><dt>Received</dt><dd>${fmtMsT(t.created_at)}${t.logged_by_name ? ` by ${esc(t.logged_by_name)}` : ''}</dd>
          <dt>Engineer</dt><dd>${esc(t.engineer || (t.open && t.forwarded_at ? 'Waiting for the Service Manager to assign' : 'Not assigned'))}${!t.engineer && t.open && t.recommended_engineer ? ` <small>(CRM recommends ${esc(t.recommended_engineer)})</small>` : ''}${!t.engineer && !t.recommended_engineer && t.unassigned_reason ? ` <small>(${esc(t.unassigned_reason)})</small>` : ''}</dd>
          <dt>Visit</dt><dd>${t.visit_date ? fmtDay(t.visit_date) : 'Not booked'}${t.visit_overdue ? ` ${pill('Missed', 'red')}` : ''}${t.visit_confirmation ? ` · ${esc({ confirmed: 'customer agreed', changed: 'date changed, ask the customer again' }[t.visit_confirmation.status] || words(t.visit_confirmation.status))}` : ''}</dd>
          <dt>Engineer report</dt><dd>${d.report_status && d.report_status.has_report ? `Written · check: ${esc(words(d.report_status.review))}` : t.awaiting_report ? 'Pending' : '—'}</dd>
          <dt>Payment</dt><dd id="scdSettle">${esc((t.settlement || {}).label || 'Nothing to settle')}${((t.settlement || {}).items || []).map((x) => ` <small>(${esc(x.estimate)}: ${esc(x.terms.toLowerCase())})</small>`).join('')}</dd></dl>
          ${d.payment_block ? `<div class="prod-status prod-status-error">${esc(d.payment_block)}. The engineer starts after that.</div>` : ''}
          ${d.charges_accepted ? `<p class="prod-mute">Charges accepted ${fmtMsT(d.charges_accepted.at)} (${esc(d.charges_accepted.by || '')}): ${esc(d.charges_accepted.note)}</p>` : ''}
          ${(d.location_history || []).length ? `<h3 class="prod-h3">Location changes</h3>${li(d.location_history.map((h) => `<li>${fmtMsT(h.changed_at)}: ${esc(Object.values(h.before).filter(Boolean).join(', ') || 'unknown')} → ${esc(Object.values(h.after).filter(Boolean).join(', '))} <small>${esc(h.changed_by_name || '')}${h.reason ? ` · ${esc(h.reason)}` : ''}</small></li>`))}` : ''}
          ${(d.spares || []).length ? `<h3 class="prod-h3">Spare parts</h3>${li(d.spares.map((s) => `<li>${esc(s.part)} × ${esc(s.qty)} ${pill(s.status_label, s.status === 'issued' ? 'green' : 'blue')}</li>`))}` : ''}
          <h3 class="prod-h3">Photos and documents</h3>${d.files.length ? li(d.files.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.original_name)}</a> <small>${esc(f.uploaded_by_name || '')}</small></li>`)) : '<p class="prod-mute">None.</p>'}
          ${c.upload ? '<form class="prod-form prod-inline" id="scdUp"><input type="file" name="files" multiple accept="image/*,video/*,application/pdf" aria-label="Choose files"><button class="btn btn-ghost btn-sm">Upload</button></form>' : ''}
          <h3 class="prod-h3">Earlier tickets of this customer or machine</h3>${d.history.length ? li(d.history.map((h) => `<li>${tLink(h.id)} ${fmtMs(h.created_at)} · ${esc((STATUS[h.status] || [h.status])[0])} · ${esc(h.complaint)}</li>`)) : '<p class="prod-mute">None.</p>'}</div>
        <div class="svm-box" id="scdWork"><h3 class="prod-h3">Work on this ticket</h3>
          ${box('details', needs.length ? 'Complete the details' : 'Correct the details', detailsForm, c.edit)}
          ${box('duplicate', 'Same complaint or new fault?', dupForm, !!dup && !dup.decision && t.duplicate_open && c.edit)}
          ${box('call', 'Call the customer', callForm, c.call && t.status !== 'closed')}
          ${box('verify', 'Verify', `<form class="prod-form prod-inline" id="scdVerify">${field('What was checked (customer, machine, problem)', '<input name="note" required minlength="3">')}<button class="btn btn-primary btn-sm prod-btn-primary">Mark verified</button></form>`, c.verify)}
          ${box('coverage', 'Check warranty / AMC papers', covForm, c.check_coverage && !d.coverage_proposed)}
          ${d.coverage_proposed ? '<p class="prod-mute" id="scdCovWait">Your finding is with the Service Manager. The coverage stays "requires verification" until the Service Manager decides.</p>' : ''}
          ${box('charges', 'Customer accepts the charges', `<p>${esc(d.charges_block || '')}</p><form class="prod-form" id="scdAcc">${field('How the customer accepted', `<select name="channel" required>${opt([['call', 'Phone call'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp'], ['in_person', 'In person'], ['letter', 'Letter']], 'call')}</select>`)}${field('What was accepted, and who said yes', '<input name="note" required minlength="10" maxlength="500">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save acceptance</button></form>`, c.accept_charges)}
          ${box('visit', 'Visit date with the customer', visitForm, t.open)}
          ${box('closure', 'Customer answer after the work', closureForm, c.closure_confirmation)}
          ${c.close ? '<p><button type="button" class="btn btn-primary btn-sm prod-btn-primary" id="scdClose">Close ticket with the customer\'s confirmation</button></p>' : ''}
          ${box('reopen', 'Open this ticket again', `<form class="prod-form prod-inline" id="scdReopen">${field('Why (what is wrong again)', '<input name="reason" required minlength="5" maxlength="1000">')}<button class="btn btn-ghost btn-sm">Reopen</button></form><p class="prod-mute">${d.reopen_rule && d.reopen_rule.older ? `This work was finished more than ${esc(d.reopen_rule.days)} days ago. Your request goes to a review: the Service Manager writes why the old ticket is opened again. For a new fault, register a new complaint.` : 'The Service Manager decides. The first repair stays in the history.'}</p>`, c.reopen)}
          ${t.reopen_request ? `<p class="prod-mute">Reopening asked: ${esc(t.reopen_request.reason)}. The ${esc(t.reopen_request.decider)} decides.</p>` : ''}
          ${box('priority', 'Change the priority', `<form class="prod-form prod-inline" id="scdPrio">${field('Priority', `<select name="priority">${opt(['low', 'normal', 'high', 'urgent'].map((k) => [k, st.dash ? st.dash.rules.priority_labels[k] : k]), t.priority)}</select>`)}${field('Reason', '<input name="reason" required minlength="3" maxlength="300">')}<button class="btn btn-ghost btn-sm">Save</button></form>`, c.edit)}
          ${box('remark', 'Write a message or remark', `<form class="prod-form" id="scdComm">${field('Channel', `<select name="channel">${opt([['internal', 'Internal remark'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['sms', 'SMS'], ['visit', 'In person']], 'internal')}</select>`)}${field('What was said', '<textarea name="summary" rows="2" required minlength="3"></textarea>')}${field('Customer response', '<input name="customer_response" maxlength="1000">')}${field('Remind me on', `<input type="date" name="next_followup_date" min="${today()}">`)}<button class="btn btn-ghost btn-sm">Save</button></form><p class="prod-mute">This only records what you did; nothing is sent to the customer from here. Calls are saved with "Call the customer".</p>`)}
          ${box('escalate', 'Ask the Service Manager for help', `<form class="prod-form prod-inline" id="scdEsc">${field('Reason', '<input name="reason" required minlength="10">')}${field('Urgency', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], 'normal')}</select>`)}<button class="btn btn-ghost btn-sm">Send</button></form>`, t.status !== 'closed')}
          ${d.escalations.length ? li(d.escalations.map((e) => `<li>${esc(e.id)} ${pill(e.status, e.status === 'open' ? 'red' : 'green')} ${esc(e.reason)}${e.response ? ` – ${esc(e.response)}` : ''}</li>`)) : ''}</div>
      </div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Calls</h3>${(d.calls || []).length ? li(d.calls.map((x) => `<li><b>${esc(x.label)}</b> ${x.reached ? '' : pill('Not reached', 'amber')} · ${fmtMsT(x.created_at)} · ${esc(x.by || '')} · ${esc(x.via)}${x.notes ? `<br>${esc(x.notes)}` : ''}${x.callback_at ? `<br><small>Next call ${fmtMsT(x.callback_at)}${x.callback_done_at ? ', done' : ''}</small>` : ''}</li>`)) : empty('No call recorded yet.')}</div>
        <div class="svm-box"><h3 class="prod-h3">Everything that happened with the customer</h3>${d.comms.length ? li(d.comms.map((x) => `<li><b>${esc(x.channel_label)}</b> · ${esc(x.kind_label)} · ${fmtMsT(x.contact_at)} · ${esc(x.recorded_by_name || '')}<br>${esc(x.summary)}${x.customer_response ? `<br><i>${esc(x.customer_response)}</i>` : ''}${x.next_followup_date ? ` <small>(follow-up ${fmtDay(x.next_followup_date)}${x.followup_done_at ? ', done' : ''})</small>` : ''}</li>`)) : empty('Nothing recorded yet.')}</div>
      </div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Visit dates</h3>${histRows.length ? li(histRows) : '<p class="prod-mute">None.</p>'}</div>
        <div class="svm-box"><h3 class="prod-h3">Customer answers and earlier repairs</h3>${d.closure_confirmations.length ? li(d.closure_confirmations.map((x) => `<li>${fmtDay(x.confirmed_on)} · ${esc(x.status_label)}${x.customer_name ? ` (${esc(x.customer_name)}, ${esc(x.method)})` : ''}${x.feedback_rating ? ` · ${x.feedback_rating}/5` : ''}${x.pending_concerns ? ` · ${esc(x.pending_concerns)}` : ''}</li>`)) : '<p class="prod-mute">No answer yet.</p>'}
          ${(d.reopen_history || []).length ? li(d.reopen_history.map((h) => `<li><b>Reopened ${h.cycle}</b> · ${fmtMsT(h.at)} · ${esc(h.by || '')}: ${esc(h.reason)}<br><small>Before: ${esc(h.engineer || 'no engineer')}${h.resolved_at ? `, finished ${fmtMs(h.resolved_at)}` : ''}${h.resolution ? `, ${esc(h.resolution)}` : ''}${h.rating ? `, rated ${h.rating}/5` : ''}</small></li>`)) : ''}</div>
      </div>`;
    const enc = encodeURIComponent(id); const $1 = (s) => p.querySelector(s);
    $1('#scdBack').onclick = () => { st.ticket = null; if (st.embedded && typeof window.tpScpBack === 'function') { window.tpScpBack(); return; } loadPane(); };
    links(p);
    const show = (key) => { const x = document.querySelector(`#scdPane [data-form="${key}"]`); if (!x) return; x.open = true; x.scrollIntoView({ block: 'center' }); const f = x.querySelector('form input:not([type=hidden]),form select,form textarea'); if (f) f.focus({ preventScroll: true }); };
    p.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => show(b.dataset.go); });
    const post = async (url, body, okMsg) => { try { const r = await api(url, { method: 'POST', body }); say(typeof okMsg === 'function' ? okMsg(r) : okMsg); await refreshDash(); if (st.ticket === id) loadPane({ quiet: true }); return r; } catch (e) { say(errText(e), 'bad'); return null; } };
    const v2 = (path) => `/service-coordinator/v2/tickets/${enc}/${path}`;
    // One submission at a time: a second click while the first one is saving does nothing.
    const form = (sel, fn) => { const f = $1(sel); if (!f) return; f.onsubmit = async (e) => { e.preventDefault(); if (f.dataset.busy) return; f.dataset.busy = '1'; try { await fn(Object.fromEntries(new FormData(f)), f); } finally { delete f.dataset.busy; } }; };
    const checked = (f, k) => { const x = f.querySelector(`[name="${k}"]`); return x ? x.checked : undefined; };
    const dial = $1('#scdDial'); if (dial) dial.onclick = async () => {
      dial.disabled = true; const m = document.getElementById('scdDialMsg');
      try { const r = await api(v2('call'), { method: 'POST', body: {} }); m.textContent = r.message; const h = document.querySelector('#scdCall [name="call_id"]'); if (h) h.value = r.call_id || ''; }
      catch (e) { m.textContent = errText(e); } finally { dial.disabled = false; }
    };
    const cf = $1('#scdCall'); if (cf) {
      const needOf = Object.fromEntries(d.call_outcomes.map((o) => [o.key, o.needs]));
      const sync = () => {
        const o = cf.elements.outcome.value; const need = needOf[o];
        const on = { callback: need === 'callback' || ['busy', 'no_answer', 'unavailable', 'language', 'more_info'].includes(o), language: need === 'language', visit_date: need === 'visit_date', rating: t.status === 'resolved' && ['solved', 'not_satisfied'].includes(o) };
        cf.querySelectorAll('[data-need]').forEach((x) => { const s = !!on[x.dataset.need]; x.hidden = !s; x.querySelectorAll('input,select').forEach((i) => { i.disabled = !s; i.required = s && x.dataset.need === need; }); });
        cf.elements.notes.required = need === 'notes';
      };
      cf.elements.outcome.onchange = sync; sync();
    }
    async function closeTicket(w) {
      const last = d.closure_confirmations.find((x) => x.status === 'confirmed');
      const who = w || (last ? { name: last.customer_name, method: last.method } : null);
      if (!who || !who.name) { say('Save the customer\'s answer first.', 'bad'); return; }
      try { await api(`/service-complaints/${enc}/close`, { method: 'POST', body: { closure_notes: 'Closed on the customer\'s confirmation (coordinator)', customer_confirmation: { name: who.name, method: who.method === 'in_person' ? 'in_person' : who.method } } }); say('Ticket closed.'); await refreshDash(); loadPane({ quiet: true }); }
      catch (e) { say(errText(e), 'bad'); }
    }
    form('#scdCall', async (v) => {
      const body = { ...v }; if (v.callback_at) body.callback_at = new Date(v.callback_at).toISOString(); else delete body.callback_at; if (!body.call_id) delete body.call_id;
      const r = await post(v2('call-outcome'), body, (x) => ['Call saved.', ...(x.messages || [])].join(' '));
      if (r && r.closure && r.closure.may_close && confirm('The customer confirmed. Close the ticket now?')) await closeTicket(r.closure.close_with);
    });
    form('#scdDetails', async (v, f) => {
      const was = { name: needs.includes('name') ? '' : t.contact || '', company: t.company || '', phone: t.phone || '', email: t.email || '', pincode: t.pincode || '', state: t.state || '', city: t.city || '', address: t.address || '', machine_serial_number: t.serial || '', installation_date: t.installation_date || '', preferred_language: t.preferred_language || '' };
      const body = {}; Object.entries(v).forEach(([k, x]) => { if (x !== '' && (!(k in was) || String(x) !== String(was[k]))) body[k] = x; }); ['confirm_owner', 'number_checked'].forEach((k) => { if (checked(f, k)) body[k] = true; });
      if (!Object.keys(body).length) { say('Nothing was changed.', 'bad'); return; }
      const ok = (r) => (r.needs_labels && r.needs_labels.length ? `Saved. Still missing: ${r.needs_labels.join(', ')}.` : r.routed ? 'Saved. The ticket is now with the Service Manager.' : 'Saved.');
      try { const r = await api(v2('details'), { method: 'POST', body }); say(ok(r)); await refreshDash(); loadPane({ quiet: true }); }
      catch (e) { if (/registered to/.test(errText(e)) && confirm(`${errText(e)}\n\nDoes the customer really use this machine?`)) await post(v2('details'), { ...body, confirm_owner: true }, ok); else say(errText(e), 'bad'); }
    });
    form('#scdDupe', (v) => post(v2('duplicate'), v, (r) => (r.joined_to ? `Joined with ${r.joined_to}.` : 'Kept as its own ticket.')));
    form('#scdCov', (v) => post(v2('coverage-check'), v, (r) => r.message || 'Coverage saved.'));
    form('#scdAcc', (v) => post(v2('accept-charges'), v, (r) => r.message || 'Saved.'));
    form('#scdReopen', (v) => post(v2('reopen'), v, (r) => r.message || 'The ticket is open again.'));
    form('#scdPrio', async (v) => { try { await api(`/service-panel/tickets/${enc}/priority`, { method: 'PATCH', body: v }); say('Priority saved.'); await refreshDash(); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } });
    form('#scdVerify', (v) => post(`/service-coordinator/tickets/${enc}/verify`, v, 'Marked verified.'));
    const vf = $1('#scdVisit'); if (vf) {
      const sync = () => vf.querySelectorAll('[data-v]').forEach((x) => { const s = x.dataset.v === vf.elements.status.value || (x.dataset.v === 'proposed' && vf.elements.status.value === 'reschedule_requested'); x.hidden = !s; x.querySelectorAll('input').forEach((i) => { i.disabled = !s; if (i.type === 'date') i.required = s && x.dataset.v === 'confirmed'; }); });
      vf.elements.status.onchange = sync; sync();
    }
    form('#scdVisit', (v) => post(`/service-coordinator/tickets/${enc}/visit-confirmation`, { ...v, conflict: v.conflict === 'on' }, (r) => r.message || 'Saved.'));
    form('#scdClosure', async (v) => {
      const r = await post(`/service-coordinator/tickets/${enc}/closure-confirmation`, v, 'Customer answer saved.');
      if (r && r.may_close && confirm('The customer confirmed. Close the ticket now?')) await closeTicket(r.close_with);
    });
    form('#scdEsc', (v) => post('/service-ops/escalations', { entity_type: 'ticket', entity_id: id, ...v }, 'The Service Manager is asked.'));
    form('#scdComm', (v) => post('/service-ops/comms', { entity_type: 'ticket', entity_id: id, kind: v.channel === 'internal' ? 'internal' : 'communication', ...v }, 'Saved.'));
    form('#scdUp', async (v, f) => { const files = [...f.querySelector('input[type=file]').files]; if (!files.length) { say('Choose a file first.', 'bad'); return; } const up = new FormData(); files.forEach((x) => up.append('files', x)); try { await api(`/service-jobs/tickets/${enc}/files?kind=customer`, { method: 'POST', body: up }); say('Uploaded.'); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } });
    const cb = $1('#scdClose'); if (cb) cb.onclick = () => { if (confirm('Close this ticket on the customer\'s confirmation?')) closeTicket(null); };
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
