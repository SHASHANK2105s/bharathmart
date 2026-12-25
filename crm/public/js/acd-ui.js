/* AMC Coordinator panel (spec 2.11, 4 Dec 2026). Its own screen ('amccoord' view), first in the AMC Coordinator's menu and
 * under More modules for the Super Admin. Data: /api/amc-coordinator/* and the shared /api/service-ops/* (communication,
 * follow-ups). Contract documents use the existing /api/amc/:id/files. The AMC Desk screen is unchanged.
 * The coordinator never edits prices, terms, coverage or duration, never assigns engineers, never edits reports.
 * Uses api(), toast() from app.js. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSA = () => { const u = me(); return !!u && (u.role === 'admin' || u.tier === 'super_admin'); };
  const mine = () => { const u = me(); return !!u && (u.tier === 'amc_coordinator' || isSA()); };
  const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const fmtMsT = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const inr = (n) => (n == null || n === '' ? '—' : `₹${Math.round(Number(n)).toLocaleString('en-IN')}`);
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const opt = (items, cur, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ''}${items.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'blue'}">${esc(t)}</span>`;
  const empty = (t) => `<div class="prod-empty">${esc(t)}</div>`;
  const say = (t, tone) => { if (typeof toast === 'function') toast(t, tone === 'bad' ? 'error' : 'ok'); };
  const errText = (e) => (e && e.message) || 'Something went wrong';
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const STONE = { active: ['Active', 'green'], expiring: ['Expiring', 'amber'], expired: ['Expired', 'red'], renewed: ['Renewed', 'slate'], cancelled: ['Cancelled', 'slate'] };
  const stPill = (s) => pill((STONE[s] || [s])[0], (STONE[s] || [])[1] || 'slate');
  const RTONE = { proposal_submitted: 'amber', approved: 'teal', customer_accepted: 'green', forwarded: 'green', renewed: 'slate', customer_rejected: 'red', not_interested: 'red', proposal_returned: 'amber' };

  const TABS = [['dashboard', 'Dashboard'], ['contracts', 'Contracts'], ['expiry', 'Expiry'], ['renewals', 'Renewals'], ['pm', 'Maintenance calendar'], ['handover', 'Service Manager handover'], ['tracking', 'Visit tracking'], ['followups', 'Follow-ups'], ['reports', 'Reports']];
  const st = { tab: 'dashboard', period: 'month', from: '', to: '', f: { state: '', branch: '', status: '', customer: '', search: '' }, card: '', dash: null, contract: null, bucket: '', fuKind: '', report: 'active', pmView: 'open' };
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', ...st.f });

  function root() {
    const view = document.getElementById('view-amccoord'); if (!view) return null;
    let r = document.getElementById('acdRoot');
    if (!r) { r = document.createElement('div'); r.id = 'acdRoot'; r.className = 'prod-root svm-root scd-root acd-root'; view.appendChild(r); }
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1 id="acdTitle">AMC Coordinator</h1><p class="prod-sub" id="acdSub">Contracts, expiries, renewals and preventive maintenance.</p></div>
        <form class="prod-head-ctl prod-inline" id="acdPeriod" aria-label="Period">
          ${field('Period', `<select id="acdPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['custom', 'Custom range']], st.period)}</select>`)}
          <span id="acdCustom" hidden>${field('From', '<input type="date" id="acdFrom">')}${field('To', '<input type="date" id="acdTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
        </form></header>
      <form class="prod-fbar svm-filters" id="acdFilters" aria-label="Filters"></form>
      <div class="prod-status prod-status-error" id="acdErr" role="alert" hidden></div>
      <div class="prod-kpis pur-kpis-13 svm-kpis" id="acdKpis" aria-label="Dashboard cards">${Array.from({ length: 12 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
      <div class="prod-tabs" role="tablist" aria-label="AMC sections" id="acdTabs"></div>
      <section class="card prod-pane" id="acdPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#acdPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#acdCustom').hidden = st.period !== 'custom'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#acdPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#acdFrom').value; st.to = r.querySelector('#acdTo').value; if (!st.from || !st.to) { showErr('Choose both dates.'); return; } refresh(); };
  }
  function showErr(t) { const b = document.getElementById('acdErr'); if (!b) return; b.hidden = !t; b.textContent = t || ''; }
  async function refresh() {
    showErr('');
    try { st.dash = await api(`/amc-coordinator/dashboard?${base()}`); renderHead(); renderTabs(); await loadPane(); }
    catch (e) { showErr(errText(e)); document.getElementById('acdKpis').innerHTML = ''; document.getElementById('acdPane').innerHTML = empty('Could not load the panel.'); }
  }
  async function refreshDash() { try { st.dash = await api(`/amc-coordinator/dashboard?${base()}`); renderHead(); } catch (_) { /* keep */ } }
  function renderHead() {
    const d = st.dash; const o = d.options;
    document.getElementById('acdTitle').textContent = `AMC Coordinator · ${d.who.name}`;
    document.getElementById('acdSub').textContent = `${d.who.state} · reminders at ${d.rules.amc_reminder_days.join(' / ')} days · renewals need a proposal approved by the Service Manager`;
    const fl = document.getElementById('acdFilters');
    fl.innerHTML = `${field('State', `<select name="state">${opt(o.states, st.f.state, 'All states')}</select>`)}${field('Branch', `<select name="branch">${opt(o.branches, st.f.branch, 'All branches')}</select>`)}
      ${field('Contract status', `<select name="status">${opt(o.statuses, st.f.status, 'All statuses')}</select>`)}${field('Customer', `<input name="customer" value="${esc(st.f.customer)}" placeholder="Name or phone">`)}
      ${field('Contract / machine', `<input type="search" name="search" value="${esc(st.f.search)}" placeholder="AMC-… or serial">`)}<button type="submit" class="btn btn-ghost btn-sm">Apply</button>`;
    fl.onsubmit = (e) => { e.preventDefault(); new FormData(fl).forEach((v, k) => { st.f[k] = String(v); }); refresh(); };
    fl.querySelectorAll('select').forEach((s) => { s.onchange = () => fl.requestSubmit(); });
    document.getElementById('acdKpis').innerHTML = d.cards.map((c) => `<button type="button" class="prod-kpi${st.card === c.key ? ' active' : ''}" data-card="${c.key}" data-kind="${c.kind}" aria-pressed="${st.card === c.key}" title="${esc(c.hint)}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${c.value.toLocaleString('en-IN')}</span><span class="prod-kpi-f">${esc(c.hint)}</span></span></button>`).join('');
    document.querySelectorAll('#acdKpis [data-card]').forEach((b) => { b.onclick = () => { st.card = b.dataset.card; st.tab = b.dataset.kind === 'visits' ? 'pm' : 'contracts'; st.contract = null; renderHead(); renderTabs(); loadPane(); }; });
  }
  function renderTabs() {
    const t = document.getElementById('acdTabs');
    t.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.tab === k ? ' on' : ''}" aria-selected="${st.tab === k}" data-tab="${k}">${l}</button>`).join('');
    t.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.contract = null; st.card = ''; renderHead(); renderTabs(); loadPane(); }; });
  }
  const pane = () => document.getElementById('acdPane');
  let seq = 0;
  async function loadPane(opts = {}) {
    const my = ++seq; const live = pane();
    if (!opts.quiet) live.innerHTML = '<div class="prod-empty">Loading…</div>';
    const box = document.createElement('div');
    try {
      if (st.contract) await renderContract(st.contract, box);
      else await ({ dashboard: paneDashboard, contracts: paneContracts, expiry: paneExpiry, renewals: paneRenewals, pm: panePm, handover: paneHandover, tracking: paneTracking, followups: paneFollowups, reports: paneReports }[st.tab])(box);
    } catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
    if (my === seq) live.replaceChildren(...box.childNodes);
  }
  const links = (p) => p.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { st.contract = b.dataset.open; loadPane(); }; });
  const cLink = (id) => `<button type="button" class="pp-link" data-open="${esc(id)}">${esc(id)}</button>`;
  const post = async (url, body, okMsg, method) => { try { const r = await api(url, { method: method || 'POST', body }); say(okMsg); await refreshDash(); loadPane({ quiet: true }); return r; } catch (e) { say(errText(e), 'bad'); return null; } };

  /* ---------------- dashboard */
  async function paneDashboard(p) {
    const f = await api(`/amc-coordinator/followups?${base()}`);
    const top = f.items.filter((x) => x.overdue || x.due_today).slice(0, 12);
    p.innerHTML = `<div class="svm-grid"><div><h3 class="prod-h3">Due today and overdue</h3>${top.length ? table(['Due', 'Contract', 'Customer', 'What'], top.map((x) => `<tr><td>${fmtDay(x.due)}${x.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${cLink(x.amc_id)}</td><td>${esc(x.customer)}</td><td>${esc(x.label)}</td></tr>`)) : empty('Nothing due today.')}</div>
      <div><h3 class="prod-h3">Follow-up queues</h3><ul class="svm-list">${Object.entries(f.kinds).map(([k, l]) => `<li>${esc(l)}: <b>${f.counts[k]}</b></li>`).join('')}</ul></div></div>`;
    links(p);
  }

  /* ---------------- contracts */
  async function paneContracts(p) {
    const r = await api(`/amc-coordinator/contracts?${base()}&${qs({ card: st.card })}&size=200`);
    const cardName = st.card ? (st.dash.cards.find((c) => c.key === st.card) || {}).label : '';
    p.innerHTML = `<div class="prod-bar">${cardName ? `${pill(cardName, 'blue')} <button type="button" class="pp-link" id="acdAll">Show all contracts</button>` : ''}<span class="prod-mute">${r.total} contract(s)</span></div>
      ${r.rows.length ? table(['Contract', 'Customer', 'Machine', 'Start – expiry', 'Coverage', 'Visits done / pending', 'Status', 'Renewal', 'Team'], r.rows.map((c) => `<tr>
        <td>${cLink(c.id)}</td><td>${esc(c.customer)}<br><small class="prod-mute">${esc(c.phone || '')}</small></td><td>${esc(c.machine || '—')}<br><small class="prod-mute">${esc(c.serial || '')}</small></td>
        <td>${fmtDay(c.start)} – ${fmtDay(c.expiry)}<br><small class="prod-mute">${c.status === 'expired' ? `${-c.days_left} days ago` : c.status === 'renewed' ? '' : `${c.days_left} days left`}</small></td>
        <td><small>${esc(c.coverage_label)}</small><br><small class="prod-mute">${c.frequency} visits / year</small></td><td>${c.visits_done} / ${c.visits_pending}${c.visits_overdue ? ` ${pill(`${c.visits_overdue} overdue`, 'red')}` : ''}</td>
        <td>${stPill(c.status)}</td><td>${c.renewal ? pill(c.renewal.label, RTONE[c.renewal.status] || 'blue') : '—'}</td><td><small>${esc(c.team || '—')}</small></td></tr>`)) : empty('No contracts match.')}`;
    const a = p.querySelector('#acdAll'); if (a) a.onclick = () => { st.card = ''; renderHead(); loadPane(); };
    links(p);
  }

  async function renderContract(id, p) {
    const d = await api(`/amc-coordinator/contracts/${encodeURIComponent(id)}`);
    const c = d.contract; const co = c.coordination || {};
    const open = d.renewals.find((r) => !['renewed', 'customer_rejected', 'not_interested'].includes(r.status)) || null;
    const canAsk = !open || ['following_up', 'proposal_returned'].includes(open.status);
    p.innerHTML = `<div class="prod-bar"><button type="button" class="btn btn-ghost btn-sm" id="acdBack">← Back</button><h2 class="prod-h2">${esc(c.id)} · ${esc(c.customer)}</h2>${stPill(c.status)}${c.renewal ? pill(c.renewal.label, RTONE[c.renewal.status] || 'blue') : ''}</div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Contract</h3><dl class="svm-dl">
          <dt>Customer</dt><dd>${esc(c.customer)} · ${esc(c.contact || '')} · ${esc(c.phone || '')} ${esc(c.email || '')}</dd><dt>Place</dt><dd>${esc([c.city, c.state].filter(Boolean).join(', ') || '—')} · branch ${esc(c.branch || '—')}</dd>
          <dt>Machine</dt><dd>${esc(c.machine || '—')} ${esc(c.serial || '')} · installed ${fmtDay(c.installed)}</dd><dt>Term</dt><dd>${fmtDay(c.start)} – ${fmtDay(c.expiry)} (${c.duration_months} months)</dd>
          <dt>Coverage</dt><dd>${esc(c.coverage_label)}</dd><dt>Maintenance</dt><dd>${c.frequency} visits a year · ${c.visits_planned} scheduled · ${c.visits_done} done · ${c.visits_pending} pending</dd>
          <dt>Value</dt><dd>${inr(c.value)} <small class="prod-mute">(read only)</small></dd>${d.payments && d.payments.total ? `<dt>Payments</dt><dd>${d.payments.instalments.map((x) => `${esc(x.instalment)} · ${inr(x.amount)} · due ${fmtDay(x.due_date)} · ${pill(x.status === 'received' ? 'Received' : x.past_due ? `${x.days_past_due} days late` : x.status === 'not_received' ? 'Not received' : 'Not due yet', x.status === 'received' ? 'green' : x.past_due ? 'red' : 'slate')}`).join('<br>')}<br><small class="prod-mute">Accounts confirms payments; follow up with the customer when late.</small></dd>` : ''}<dt>Service team</dt><dd>${esc(c.team || '—')}</dd>
          ${d.previous.length ? `<dt>Previous terms</dt><dd>${d.previous.map((x) => `${esc(x.id)} ${fmtDay(x.start)}–${fmtDay(x.expiry)} ${inr(x.value)}`).join('<br>')}</dd>` : ''}</dl>
          <p class="prod-mute">Prices, coverage, duration and terms change only through an approved renewal proposal.</p>
          <form class="prod-form" id="acdCoord"><b>Coordination details</b>${field('Contact person', `<input name="contact_name" value="${esc(co.contact_name || '')}" maxlength="100">`)}${field('Contact number', `<input name="contact_phone" value="${esc(co.contact_phone || '')}" inputmode="tel" maxlength="20">`)}${field('Service location', `<input name="service_location" value="${esc(co.service_location || '')}" maxlength="300">`)}${field('Preferred days', `<input name="preferred_days" value="${esc(co.preferred_days || '')}" maxlength="100">`)}${field('Coordinator notes', `<input name="coordinator_notes" value="${esc(co.coordinator_notes || '')}" maxlength="1000">`)}${d.can.coordinate ? '<button class="btn btn-ghost btn-sm">Save</button>' : ''}</form>
          <p><b>Documents</b></p>${d.files.length ? `<ul class="svm-list">${d.files.map((f) => `<li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.original_name)}</a> <small>${esc(f.uploaded_by_name || '')}</small></li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}
          ${d.can.upload ? '<form class="prod-form prod-inline" id="acdUp"><input type="file" name="file" accept="image/*,application/pdf"><button class="btn btn-ghost btn-sm">Upload</button></form>' : ''}</div>
        <div class="svm-box"><h3 class="prod-h3">Renewal</h3>
          ${open ? `<p>${pill(open.status_label, RTONE[open.status] || 'blue')} ${open.next_followup_date ? `next follow-up ${fmtDay(open.next_followup_date)}` : ''}</p>
            ${open.interest ? `<p>Interest: <b>${esc(open.interest)}</b>${open.objections ? ` · ${esc(open.objections)}` : ''}</p>` : ''}
            ${open.proposed_value ? `<p>Proposal: <b>${inr(open.proposed_value)}</b> · ${esc(open.coverage_label || '')} · ${open.proposed_duration_months} months · ${open.proposed_visits_per_year} visits/yr <small>(by ${esc(open.prepared_by_name || '')}${open.approved_by_name ? `, approved by ${esc(open.approved_by_name)}` : ''})</small></p>` : ''}
            ${open.approval_note ? `<p class="prod-mute">${esc(open.approval_note)}</p>` : ''}` : '<p class="prod-mute">No renewal in progress.</p>'}
          ${c.status !== 'renewed' && c.status !== 'cancelled' ? `<form class="prod-form" id="acdFu"><b>Renewal follow-up</b>${field('Channel', `<select name="channel">${opt([['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['visit', 'In person']], 'call')}</select>`)}${field('Customer interest', `<select name="interest">${opt([['undecided', 'Undecided'], ['interested', 'Interested'], ['not_interested', 'Not interested']], 'undecided')}</select>`)}${field('What was discussed', '<textarea name="summary" rows="2" required minlength="3"></textarea>')}${field('Objections or requests', '<input name="objections" maxlength="1000">')}${field('Customer response', '<input name="customer_response" maxlength="1000">')}${field('Next follow-up', `<input type="date" name="next_followup_date" min="${today()}">`)}<button class="btn btn-ghost btn-sm">Save follow-up</button></form>
            ${!open || ['following_up', 'proposal_requested', 'proposal_returned'].includes(open.status) ? `<form class="prod-form prod-inline" id="acdPrep"><b>Prepare the renewal on the present terms</b><p class="prod-mute">${c.value ? `${inr(c.value)} · ${esc(c.coverage_label)} · ${c.duration_months} months · ${c.frequency} visits a year` : 'The value is not recorded: the Service Manager prepares this renewal.'}${open && open.request_note ? `<br>Asked: ${esc(open.request_note)}` : ''}</p>${field('Start (empty: when the present contract ends)', `<input type="date" name="start_date" min="${esc(c.expiry)}">`)}${field('Note for the approver', '<input name="note" maxlength="500">')}<button class="btn btn-primary btn-sm prod-btn-primary"${c.value ? '' : ' disabled'}>Send for approval</button></form>` : ''}
            ${canAsk ? `<form class="prod-form prod-inline" id="acdAsk">${field('Other price or terms: ask the Service Manager (what the customer wants)', '<input name="note" required minlength="5" maxlength="1000">')}<button class="btn btn-ghost btn-sm">Request proposal</button></form>` : ''}
            ${open && open.status === 'approved' ? `<form class="prod-form prod-inline" id="acdCust">${field('Customer decision', `<select name="decision">${opt([['accepted', 'Accepted'], ['rejected', 'Rejected']], 'accepted')}</select>`)}${field('How the customer accepted', `<select name="accepted_how">${opt([['signed_copy', 'Signed copy received'], ['email', 'Customer e-mail'], ['whatsapp', 'Customer WhatsApp message'], ['purchase_order', 'Customer purchase order']], 'signed_copy')}</select>`)}${field('Reference (document no., mail date)', '<input name="accepted_ref" maxlength="120">')}${field('Note / reason', '<input name="note" maxlength="1000">')}<button class="btn btn-primary btn-sm prod-btn-primary">Save decision</button></form>` : ''}
            ${open && open.status === 'customer_accepted' ? '<button type="button" class="btn btn-primary btn-sm prod-btn-primary" id="acdFwd">Forward to create the renewal contract</button>' : ''}` : ''}
          <h3 class="prod-h3">Maintenance visits</h3>${d.visits.length ? table(['Visit', 'Planned', 'Engineer', 'Customer', 'Report'], d.visits.map((v) => `<tr><td>${esc(v.id)} <small>${v.number}/${v.of}</small></td><td>${fmtDay(v.planned)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${esc(v.engineer || '—')}</td><td>${v.confirmation ? esc(v.confirmation.label) : '—'}</td><td>${esc(v.report)}</td></tr>`)) : '<p class="prod-mute">No visits.</p>'}</div>
      </div>
      <div class="svm-grid">
        <div class="svm-box"><h3 class="prod-h3">Communication</h3>
          <form class="prod-form" id="acdComm">${field('Channel', `<select name="channel">${opt([['call', 'Phone call'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail'], ['visit', 'In person'], ['internal', 'Coordinator remark']], 'call')}</select>`)}${field('Type', `<select name="kind">${opt([['communication', 'Customer communication'], ['renewal', 'Renewal discussion'], ['visit_confirmation', 'Visit confirmation'], ['feedback', 'Customer feedback'], ['internal', 'Coordinator remark']], 'communication')}</select>`)}${field('What was said', '<textarea name="summary" rows="2" required minlength="3"></textarea>')}${field('Next follow-up', `<input type="date" name="next_followup_date" min="${today()}">`)}<button class="btn btn-ghost btn-sm">Save</button></form>
          ${d.comms.length ? `<ul class="svm-list">${d.comms.map((m) => `<li><b>${esc(m.channel_label)}</b> · ${esc(m.kind_label)} · ${fmtMsT(m.contact_at)} · ${esc(m.recorded_by_name || '')}<br>${esc(m.summary)}${m.customer_response ? `<br><i>${esc(m.customer_response)}</i>` : ''}</li>`).join('')}</ul>` : empty('Nothing recorded yet.')}</div>
        <div class="svm-box"><h3 class="prod-h3">History</h3>${d.renewals.length ? `<p><b>Renewals</b></p><ul class="svm-list">${d.renewals.map((r) => `<li>${esc(r.id)} · ${esc(r.status_label)}${r.proposed_value ? ` · ${inr(r.proposed_value)}` : ''}${r.customer_note ? ` · ${esc(r.customer_note)}` : ''}</li>`).join('')}</ul>` : ''}
          ${d.handovers.length ? `<p><b>Handovers</b></p><ul class="svm-list">${d.handovers.map((h) => `<li>${esc(h.id)} · ${esc(h.visit_id)} · ${esc(h.status_label)}</li>`).join('')}</ul>` : ''}
          <p><b>Activity</b></p>${d.activity.length ? `<ul class="svm-list">${d.activity.slice(0, 20).map((a) => `<li>${fmtMsT(a.at)} · ${esc(a.action.replace(/_/g, ' '))} · ${esc(a.by || '')}</li>`).join('')}</ul>` : '<p class="prod-mute">None.</p>'}</div>
      </div>`;
    p.querySelector('#acdBack').onclick = () => { st.contract = null; if (st.embedded && typeof window.tpAcpBack === 'function') { window.tpAcpBack(); return; } loadPane(); };
    const form = (sel, fn) => { const f = p.querySelector(sel); if (f) f.onsubmit = (e) => { e.preventDefault(); fn(Object.fromEntries(new FormData(f)), f); }; };
    form('#acdCoord', (v) => post(`/amc-coordinator/contracts/${encodeURIComponent(id)}/coordination`, v, 'Saved.', 'PUT'));
    form('#acdFu', (v) => post(`/amc-coordinator/renewals/${encodeURIComponent(id)}/followup`, v, 'Follow-up saved.'));
    form('#acdAsk', (v) => post(`/amc-coordinator/renewals/${encodeURIComponent(id)}/request-proposal`, v, 'Proposal requested from the Service Manager.'));
    form('#acdPrep', (v) => post(`/amc/${encodeURIComponent(id)}/renew`, v, 'Renewal sent for approval.'));
    form('#acdCust', (v) => post(`/amc-coordinator/proposals/${encodeURIComponent(open.id)}/customer`, v, v.decision === 'accepted' ? 'Acceptance saved. The renewed contract starts with its visits and bills.' : 'Customer decision saved.'));
    form('#acdComm', (v) => post('/service-ops/comms', { entity_type: 'amc', entity_id: id, ...v }, 'Saved.'));
    form('#acdUp', async (v, f) => { const fd = new FormData(); const file = f.querySelector('input[type=file]').files[0]; if (!file) return; fd.append('file', file); try { await api(`/amc/${encodeURIComponent(id)}/files`, { method: 'POST', body: fd }); say('Uploaded.'); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); } });
    const fw = p.querySelector('#acdFwd'); if (fw) fw.onclick = () => post(`/amc-coordinator/proposals/${encodeURIComponent(open.id)}/forward`, {}, 'Forwarded to the Service Manager.');
  }

  /* ---------------- expiry */
  async function paneExpiry(p) {
    const r = await api(`/amc-coordinator/expiry?${base()}&${qs({ bucket: st.bucket })}`);
    p.innerHTML = `<div class="pp-chips"><button type="button" class="pp-chip${!st.bucket ? ' on' : ''}" data-b="">All</button>${r.periods.map((x) => `<button type="button" class="pp-chip${st.bucket === String(x) ? ' on' : ''}" data-b="${x}">${x} days (${r.buckets[String(x)]})</button>`).join('')}<button type="button" class="pp-chip${st.bucket === 'expired' ? ' on' : ''}" data-b="expired">Expired (${r.buckets.expired})</button></div>
      ${r.rows.length ? table(['Contract', 'Customer', 'Expiry', 'Days', 'Window', 'Renewal', 'Next follow-up'], r.rows.map((c) => `<tr><td>${cLink(c.id)}</td><td>${esc(c.customer)}<br><small>${esc(c.phone || '')}</small></td><td>${fmtDay(c.expiry)}</td><td><span class="${c.days_left < 0 ? 'prod-bad' : c.days_left <= 7 ? 'prod-late' : ''}">${c.days_left}</span></td><td>${c.status === 'expired' ? pill('Expired', 'red') : pill(`≤ ${c.period} days`, c.period <= 30 ? 'amber' : 'blue')}</td><td>${c.renewal ? esc(c.renewal.label) : '—'}</td><td>${c.renewal && c.renewal.next_followup_date ? fmtDay(c.renewal.next_followup_date) : '—'}</td></tr>`)) : empty('No contracts in this window.')}`;
    p.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { st.bucket = b.dataset.b; loadPane(); }; });
    links(p);
  }

  /* ---------------- renewals */
  async function paneRenewals(p) {
    const r = await api(`/amc-coordinator/renewals?${base()}`);
    p.innerHTML = r.rows.length ? table(['Contract', 'Customer', 'Expiry', 'Previous AMC', 'Renewal status', 'Last communication', 'Next follow-up', 'Customer response', 'Proposal'], r.rows.map((x) => `<tr><td>${cLink(x.contract)}</td><td>${esc(x.customer)}<br><small>${esc(x.phone || '')}</small></td><td>${fmtDay(x.expiry)}<br><small>${x.days_left < 0 ? `${-x.days_left} days ago` : `${x.days_left} days`}</small></td>
      <td><small>${inr(x.previous.value)} · ${esc(x.previous.coverage)} · ${x.previous.frequency}/yr</small></td><td>${x.renewal ? pill(x.renewal.status_label, RTONE[x.renewal.status] || 'blue') : pill('Not started', 'amber')}</td>
      <td><small>${x.last_comm ? `${fmtMsT(x.last_comm.at)}: ${esc(x.last_comm.summary)}` : '—'}</small></td><td>${x.next_followup_date ? fmtDay(x.next_followup_date) : '—'}</td><td><small>${esc(x.customer_response || '—')}</small></td>
      <td><small>${x.renewal && x.renewal.proposed_value ? `${inr(x.renewal.proposed_value)}${x.renewal.approved_by_name ? ' · approved' : ''}` : '—'}</small></td></tr>`)) : empty('No contracts in the renewal window.');
    links(p);
  }

  /* ---------------- maintenance calendar */
  async function panePm(p) {
    const r = await api(`/amc-coordinator/pm?${base()}&${qs({ card: st.card, view: st.pmView })}`);
    const cardName = st.card ? (st.dash.cards.find((c) => c.key === st.card) || {}).label : '';
    const weeks = new Map();
    r.rows.forEach((v) => { const d = v.planned ? new Date(`${v.planned}T00:00:00Z`) : null; const k = d ? new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10) : 'none'; if (!weeks.has(k)) weeks.set(k, []); weeks.get(k).push(v); });
    const confOpts = [['proposed', 'Date proposed'], ['confirmed', 'Customer confirmed'], ['reschedule_requested', 'Customer asks another date'], ['not_reachable', 'Not reachable']];
    p.innerHTML = `<div class="prod-bar">${cardName ? `${pill(cardName, 'blue')} <button type="button" class="pp-link" id="acdAllV">Show all visits</button>` : `<div class="pp-chips">${[['open', 'Upcoming'], ['done', 'Completed'], ['all', 'All']].map(([k, l]) => `<button type="button" class="pp-chip${st.pmView === k ? ' on' : ''}" data-pv="${k}">${l}</button>`).join('')}</div>`}<span class="prod-mute">${r.rows.length} visit(s)</span></div>
      ${r.rows.length ? [...weeks.entries()].map(([wk, vs]) => `<h3 class="prod-h3">${wk === 'none' ? 'No date' : `Week of ${fmtDay(wk)}`}</h3>${table(['Visit', 'Contract', 'Customer', 'Machine', 'Date', 'Location', 'Engineer', 'Customer confirmation', 'Previous maintenance', ''], vs.map((v) => `<tr>
        <td>${esc(v.id)}<br><small>${v.number}/${v.of}</small></td><td>${cLink(v.amc_id)}</td><td>${esc(v.customer)}<br><small>${esc(v.phone || '')}</small></td><td>${esc(v.machine || '—')}</td>
        <td>${fmtDay(v.planned)}${v.overdue ? ` ${pill('Overdue', 'red')}` : v.due ? ` ${pill('Due', 'amber')}` : ''}</td><td><small>${esc(v.location || '')}</small></td><td>${esc(v.engineer || 'Service Manager to assign')}</td>
        <td>${v.confirmation ? `${esc(v.confirmation.label)}${v.confirmation.confirmed_date ? ` ${fmtDay(v.confirmation.confirmed_date)}` : v.confirmation.proposed_date ? ` ${fmtDay(v.confirmation.proposed_date)}` : ''}` : pill('Not contacted', 'amber')}</td>
        <td><small>${v.previous ? `${fmtDay(v.previous.date)}: ${esc(v.previous.summary)}` : '—'}</small></td>
        <td>${v.status !== 'completed' && v.status !== 'cancelled' ? `<button type="button" class="pp-link" data-vc="${esc(v.id)}">Confirm date</button>${v.handover ? `<br><small>${esc(v.handover.status.replace(/_/g, ' '))}</small>` : `<br><button type="button" class="pp-link" data-ho="${esc(v.id)}">Hand to Service Manager</button>`}` : ''}</td></tr>`))}`).join('') : empty('No maintenance visits here.')}
      <form class="prod-form" id="acdVcForm" hidden><b id="acdVcTitle"></b>${field('Status', `<select name="status">${opt(confOpts, 'proposed')}</select>`)}${field('Proposed date', '<input type="date" name="proposed_date">')}${field('Confirmed date', '<input type="date" name="confirmed_date">')}${field('Customer availability', '<input name="availability" maxlength="300">')}${field('Remarks', '<input name="remarks" maxlength="1000">')}<label class="prod-check"><input type="checkbox" name="conflict"> Clashes with the engineer's booking (tell the Service Manager)</label><button class="btn btn-primary btn-sm prod-btn-primary">Save</button></form>
      <form class="prod-form" id="acdHoForm" hidden><b id="acdHoTitle"></b>${field('Service type', `<select name="service_type">${opt(st.dash.options.service_types, 'Preventive maintenance')}</select>`)}${field('Priority', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']], 'normal')}</select>`)}${field('Customer instructions', '<input name="instructions" maxlength="1000">')}<p class="prod-mute">Attach drawings or customer documents on the contract (Documents).</p><button class="btn btn-primary btn-sm prod-btn-primary">Send to the Service Manager</button></form>`;
    p.querySelectorAll('[data-pv]').forEach((b) => { b.onclick = () => { st.pmView = b.dataset.pv; loadPane(); }; });
    const all = p.querySelector('#acdAllV'); if (all) all.onclick = () => { st.card = ''; renderHead(); loadPane(); };
    p.querySelectorAll('[data-vc]').forEach((b) => { b.onclick = () => { const f = document.getElementById('acdVcForm'); f.hidden = false; document.getElementById('acdHoForm').hidden = true; f.dataset.visit = b.dataset.vc; document.getElementById('acdVcTitle').textContent = `Visit ${b.dataset.vc}: customer confirmation`; f.scrollIntoView({ block: 'nearest' }); }; });
    p.querySelectorAll('[data-ho]').forEach((b) => { b.onclick = () => { const f = document.getElementById('acdHoForm'); f.hidden = false; document.getElementById('acdVcForm').hidden = true; f.dataset.visit = b.dataset.ho; document.getElementById('acdHoTitle').textContent = `Visit ${b.dataset.ho}: hand over to the Service Manager`; f.scrollIntoView({ block: 'nearest' }); }; });
    const vf = p.querySelector('#acdVcForm'); vf.onsubmit = (e) => { e.preventDefault(); const f = document.getElementById('acdVcForm'); const v = Object.fromEntries(new FormData(f)); post(`/amc-coordinator/pm/${encodeURIComponent(f.dataset.visit)}/confirmation`, { ...v, conflict: v.conflict === 'on' }, 'Visit confirmation saved.'); };
    const hf = p.querySelector('#acdHoForm'); hf.onsubmit = (e) => { e.preventDefault(); const f = document.getElementById('acdHoForm'); post(`/amc-coordinator/pm/${encodeURIComponent(f.dataset.visit)}/handover`, Object.fromEntries(new FormData(f)), 'Sent to the Service Manager.'); };
    links(p);
  }

  /* ---------------- handover */
  async function paneHandover(p) {
    const r = await api('/amc-coordinator/handovers');
    const tone = { submitted: 'amber', under_review: 'blue', engineer_assigned: 'blue', visit_scheduled: 'teal', visit_completed: 'teal', report_pending: 'red', completed: 'green', cancelled: 'slate' };
    p.innerHTML = `<p class="prod-mute">Maintenance visits handed to the Service Manager. The Service Manager assigns the engineer; the status follows the visit.</p>
      ${r.rows.length ? table(['Handover', 'Contract', 'Customer', 'Visit', 'Date', 'Service type', 'Priority', 'Instructions', 'Previous maintenance', 'Engineer', 'Status'], r.rows.map((h) => `<tr><td>${esc(h.id)}<br><small>${fmtMsT(h.created_at)}</small></td><td>${cLink(h.amc_id)}</td><td>${esc(h.customer)}</td><td>${esc(h.visit_id)}</td><td>${fmtDay(h.scheduled_date)}</td><td>${esc(h.service_type)}</td><td>${esc(h.priority)}</td><td><small>${esc(h.instructions || '')}</small></td><td><small>${esc(h.previous_summary || '')}</small></td><td>${esc(h.engineer || '—')}</td><td>${pill(h.status_label, tone[h.status])}</td></tr>`)) : empty('Nothing handed over yet. Use "Hand to Service Manager" in the maintenance calendar.')}`;
    links(p);
  }

  /* ---------------- visit tracking */
  async function paneTracking(p) {
    const r = await api(`/amc-coordinator/pm?${base()}&view=all`);
    p.innerHTML = r.rows.length ? table(['Visit', 'Contract', 'Customer', 'Planned', 'Actual', 'Engineer', 'Service report', 'Customer confirmation', 'Work status', 'Remarks', ''], r.rows.map((v) => `<tr><td>${esc(v.id)} <small>${v.number}/${v.of}</small></td><td>${cLink(v.amc_id)}</td><td>${esc(v.customer)}</td><td>${fmtDay(v.planned)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${fmtDay(v.actual)}</td><td>${esc(v.engineer || '—')}</td>
      <td>${v.report_pending ? pill('Pending', 'red') : esc(v.report)}</td><td>${v.customer_signed ? 'Signed' : v.confirmation ? esc(v.confirmation.label) : '—'}</td><td>${esc(v.work_status || '—')}</td><td><small>${esc(v.remarks || '')}</small></td>
      <td>${v.status !== 'completed' || v.report_pending ? `<button type="button" class="pp-link" data-ru="${esc(v.id)}">Request update</button>` : ''}</td></tr>`)) : empty('No maintenance visits.');
    p.querySelectorAll('[data-ru]').forEach((b) => { b.onclick = async () => { try { const x = await api(`/amc-coordinator/pm/${encodeURIComponent(b.dataset.ru)}/request-update`, { method: 'POST', body: {} }); say(x.already ? 'Already asked today.' : 'Update requested from the engineer and the Service Manager.'); } catch (e) { say(errText(e), 'bad'); } }; });
    links(p);
  }

  /* ---------------- follow-ups */
  async function paneFollowups(p) {
    const r = await api(`/amc-coordinator/followups?${qs({ ...st.f, kind: st.fuKind })}`);
    p.innerHTML = `<div class="pp-chips"><button type="button" class="pp-chip${!st.fuKind ? ' on' : ''}" data-k="">All</button>${Object.entries(r.kinds).map(([k, l]) => `<button type="button" class="pp-chip${st.fuKind === k ? ' on' : ''}" data-k="${k}">${esc(l)} (${r.counts[k]})</button>`).join('')}</div>
      ${r.items.length ? table(['Due', 'Contract', 'Customer', 'Phone', 'What', ''], r.items.map((x) => `<tr><td>${x.due ? fmtDay(x.due) : '—'}${x.overdue ? ` ${pill('Overdue', 'red')}` : x.due_today ? ` ${pill('Today', 'amber')}` : ''}</td><td>${cLink(x.amc_id)}</td><td>${esc(x.customer)}</td><td>${esc(x.phone || '')}</td><td>${esc(x.label)}</td><td>${x.followup_id ? `<button type="button" class="pp-link" data-done="${x.followup_id}">Done</button>` : ''}</td></tr>`)) : empty('No follow-ups.')}`;
    p.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { st.fuKind = b.dataset.k; loadPane(); }; });
    p.querySelectorAll('[data-done]').forEach((b) => { b.onclick = async () => { const note = prompt('What was done?'); if (!note) return; try { await api(`/service-ops/followups/${b.dataset.done}/done`, { method: 'POST', body: { note } }); say('Follow-up closed.'); await refreshDash(); loadPane(); } catch (e) { say(errText(e), 'bad'); } }; });
    links(p);
  }

  /* ---------------- reports */
  const REPORTS = [['active', 'Active AMC contracts'], ['expiring', 'Expiring AMC contracts'], ['expired', 'Expired contracts'], ['renewal_followups', 'Renewal follow-up report'], ['conversion', 'Renewal conversion report'], ['pm_schedule', 'Preventive maintenance schedule'], ['pm_completed', 'Completed maintenance visits'], ['pm_overdue', 'Overdue maintenance visits'], ['customer', 'Customer-wise AMC history'], ['branch', 'Branch-wise AMC report'], ['confirmation', 'Pending customer confirmation']];
  async function paneReports(p) {
    const q = `${base()}&kind=${st.report}`;
    const r = await api(`/amc-coordinator/reports?${q}`);
    p.innerHTML = `<div class="prod-bar">${field('Report', `<select id="acdRep">${opt(REPORTS, st.report)}</select>`)}${r.can_export ? `<a class="btn btn-ghost btn-sm" href="/api/amc-coordinator/reports/export?${q}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Export needs the Export right.</span>'}<span class="prod-mute">${r.rows.length} rows</span></div>
      ${r.rows.length ? table(r.columns.map((c) => esc(c.replace(/_/g, ' '))), r.rows.slice(0, 300).map((row) => `<tr>${r.columns.map((c) => `<td>${esc(row[c] == null ? '' : row[c])}</td>`).join('')}</tr>`)) : empty('No rows for these filters.')}`;
    p.querySelector('#acdRep').onchange = (e) => { st.report = e.target.value; loadPane(); };
  }

  // 12 Dec 2026 (three-panel brief): sidebar sections are drawn by three-panel-ui.js (window.tpAcpManaged); this screen
  // opens embedded (its own cards / tabs hidden) for contracts, expiry, renewals, the maintenance calendar, handover and follow-ups.
  function open() { if (!mine()) return; if (window.tpAcpManaged && !st.embedded) return; const r = root(); if (!r) return; shell(r); r.classList.toggle('tp-embedded', !!st.embedded); r.hidden = false; refresh(); }
  window.acdEmbed = (tab, contractId, card) => { st.embedded = true; if (tab) st.tab = tab; st.contract = contractId || null; st.card = card || ''; open(); };
  window.acdRelease = () => { st.embedded = false; const r = document.getElementById('acdRoot'); if (r) r.hidden = true; };
  function watch() {
    const v = document.getElementById('view-amccoord'); if (!v || v.dataset.acdWatch) return; v.dataset.acdWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) open(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) open();
  }
  // From the AMC Desk ("Renewal proposal"): open this screen on the contract.
  window.acdOpenContract = (id) => {
    st.contract = id; st.tab = 'contracts';
    const b = document.querySelector('#shdNav [data-shd-view="amccoord"]') || document.querySelector('[data-view="amccoord"]');
    if (b) b.click();
    const v = document.getElementById('view-amccoord'); if (v && v.classList.contains('active') && document.getElementById('acdRoot')) loadPane();
  };
  window.acdOpen = open;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
