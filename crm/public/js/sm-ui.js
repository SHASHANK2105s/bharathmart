/* Sales Manager panel (spec 2.5, 3 Dec 2026). Takes over the Team Panel ('statepanel' view) for the sales_manager tier
 * only; State Head and Branch Head keep their screens (sh-dashboard-ui.js). Data: /api/sales-manager/* (services/
 * sales-manager.js). Monitoring + assignment + discount decisions within authority; no stage edits (escalate instead),
 * no deletion of history. Uses api(), openLeadActions(), toast() from app.js; prod-* styles from prod.css / pur.css.
 * Also drives the Super Admin "Sales Manager rules" card (#smRulesCard) in Setup → Operations rules. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSM = () => { const u = me(); return !!u && u.tier === 'sales_manager'; };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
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

  const TABS = [['dashboard', 'Dashboard'], ['enquiries', 'Enquiries'], ['assignment', 'Assignment'], ['pipeline', 'Pipeline'], ['engineers', 'Sales Engineers'], ['performance', 'Performance'], ['activity', 'Activity'], ['quotations', 'Quotations'], ['highvalue', 'High value'], ['reports', 'Reports']];
  const TONE = { total: 'blue', new: 'teal', unassigned: 'amber', assigned: 'blue', in_progress: 'teal', due_today: 'amber', overdue: 'amber', visits: 'green', quote_prep: 'submitted', quote_approval: 'amber', quote_sent: 'green', high_value: 'submitted', won: 'green', lost: 'amber' };
  const st = { tab: 'dashboard', card: 'unassigned', period: 'month', from: '', to: '', managerId: '', data: null, dash: null, sel: new Set(), enqF: { flag: 'open', search: '', owner_id: '', stage: '' }, pf: {}, af: {}, qf: 'pending_approval', report: 'source', escFor: null, qHist: {} };
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', manager_id: st.managerId });

  function root() {
    const view = document.getElementById('view-statepanel'); if (!view) return null;
    document.getElementById('shDashRoot')?.remove(); view.classList.remove('shd-on');
    let r = document.getElementById('smRoot');
    if (!r) { r = document.createElement('div'); r.id = 'smRoot'; r.className = 'prod-root sm-root'; view.insertBefore(r, view.firstChild); }
    view.classList.add('sm-on');
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1 id="smTitle">Sales Manager</h1><p class="prod-sub" id="smSub">Assign enquiries, follow the team's pipeline, quotations and discounts.</p></div>
        <form class="prod-head-ctl prod-inline" id="smPeriod" aria-label="Period">
          <span id="smMgrBox"></span>
          ${field('Period', `<select id="smPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['custom', 'Custom range']], st.period)}</select>`)}
          <span id="smCustom" hidden>${field('From', '<input type="date" id="smFrom">')}${field('To', '<input type="date" id="smTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
        </form></header>
      <div class="prod-status prod-status-error" id="smErr" role="alert" hidden></div>
      <div class="prod-kpis pur-kpis-13" id="smKpis" aria-label="Dashboard cards">${Array.from({ length: 14 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
      <div class="prod-tabs" role="tablist" aria-label="Sales Manager sections" id="smTabs"></div>
      <section class="card prod-pane" id="smPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#smPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#smCustom').hidden = st.period !== 'custom'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#smPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#smFrom').value; st.to = r.querySelector('#smTo').value; if (!st.from || !st.to) { showErr('Choose both dates.'); return; } refresh(); };
  }
  function showErr(t) { const b = document.getElementById('smErr'); if (!b) return; b.hidden = !t; b.textContent = t || ''; }

  async function refresh() {
    showErr('');
    try {
      st.dash = await api(`/sales-manager/dashboard?${base()}&card=${encodeURIComponent(st.card || '')}`);
      renderHead(); renderTabs(); await loadPane();
    } catch (e) { showErr(errText(e)); document.getElementById('smKpis').innerHTML = ''; document.getElementById('smPane').innerHTML = empty('Could not load the panel.'); }
  }
  function renderHead() {
    const d = st.dash;
    document.getElementById('smTitle').textContent = `Sales Manager · ${d.manager.name}`;
    document.getElementById('smSub').textContent = `${num(d.team_size)} Sales Engineer${d.team_size === 1 ? '' : 's'} · ${d.range.from === d.range.to ? fmtDay(d.range.from) : `${fmtDay(d.range.from)} – ${fmtDay(d.range.to)}`} · high value from ${inr(d.rules.high_value_threshold)}`;
    const mb = document.getElementById('smMgrBox');
    if (d.managers && d.managers.length) {
      mb.innerHTML = field('Sales Manager', `<select id="smMgr">${opt(d.managers.map((m) => [m.id, `${m.name}${m.state ? ` (${m.state})` : ''}`]), d.manager.id)}</select>`);
      mb.querySelector('#smMgr').onchange = (e) => { st.managerId = e.target.value; st.sel.clear(); refresh(); };
    } else mb.innerHTML = '';
    document.getElementById('smKpis').innerHTML = d.cards.map((c) => `<button type="button" class="prod-kpi prod-t-${TONE[c.key] || 'blue'} ${st.tab === 'dashboard' && st.card === c.key ? 'active' : ''}" data-card="${esc(c.key)}" aria-pressed="${st.tab === 'dashboard' && st.card === c.key}" title="${esc(c.hint)}">
      <span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${num(c.count)}</span><span class="prod-kpi-f">${esc(c.period ? 'in the period' : 'now')}</span></span></button>`).join('');
    document.querySelectorAll('#smKpis [data-card]').forEach((b) => { b.onclick = () => { st.card = b.dataset.card; st.tab = 'dashboard'; refresh(); }; });
  }
  function renderTabs() {
    document.getElementById('smTabs').innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" class="prod-tab ${st.tab === k ? 'on' : ''}" aria-selected="${st.tab === k}" aria-controls="smPane" data-tab="${k}">${esc(l)}</button>`).join('');
    document.querySelectorAll('#smTabs [data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.escFor = null; renderTabs(); renderHead(); loadPane(); }; });
  }
  async function loadPane() {
    const pane = document.getElementById('smPane');
    pane.innerHTML = '<div class="prod-empty">Loading…</div>';
    const m = st.managerId ? `&manager_id=${encodeURIComponent(st.managerId)}` : '';
    try {
      if (st.tab === 'dashboard') { pane.innerHTML = dashPane(); }
      else if (st.tab === 'engineers') { st.data = {}; await window.seControl.render(pane); return; }
      else if (st.tab === 'enquiries') { st.data = await api(`/sales-manager/enquiries?${qs(st.enqF)}${m}`); pane.innerHTML = enqPane(); }
      else if (st.tab === 'assignment') { st.data = await api(`/sales-manager/assignment?${m.slice(1)}`); pane.innerHTML = assignPane(); }
      else if (st.tab === 'pipeline') { st.data = await api(`/sales-manager/pipeline?${qs({ owner_id: st.pf.pipeOwner || '' })}${m}`); pane.innerHTML = pipePane(); }
      else if (st.tab === 'performance') { st.data = await api(`/sales-manager/performance?${base()}&${qs({ user_id: st.pf.user_id || '', branch: st.pf.branch || '', state: st.pf.state || '', category: st.pf.category || '' })}`); pane.innerHTML = perfPane(); }
      else if (st.tab === 'activity') { st.data = await api(`/sales-manager/activity?${base()}&${qs(st.af)}`); pane.innerHTML = actPane(); }
      else if (st.tab === 'quotations') { st.data = await api(`/sales-manager/quotations?${qs({ status: st.qf })}${m}`); pane.innerHTML = quotePane(); }
      else if (st.tab === 'highvalue') { st.data = await api(`/sales-manager/high-value?${m.slice(1)}`); pane.innerHTML = hvPane(); }
      else if (st.tab === 'reports') { st.data = await api(`/sales-manager/reports?${base()}&kind=${encodeURIComponent(st.report)}`); pane.innerHTML = repPane(); }
      wire(pane);
    } catch (e) { pane.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
  }

  /* ---------------------------------------------------------------- shared bits */
  const stageTone = (s) => ({ won: 'green', lost: 'amber', negotiation: 'purple', quote_sent: 'teal', quote_prep: 'blue', new: 'blue' }[s] || 'blue');
  function enqTable(rows, opts = {}) {
    const money = st.dash && st.dash.can.money;
    if (!rows.length) return empty(opts.empty || 'No enquiries here.');
    const head = [...(opts.select ? ['<span class="sr-only">Select</span>'] : []), 'Enquiry', 'Customer', 'Contact', 'City / state', 'Source', 'Product', ...(money ? ['Value'] : []), 'Priority', 'Stage', 'Sales Engineer', 'Last follow-up', 'Next follow-up', 'Age', ''];
    return table(head, rows.map((x) => `<tr>
      ${opts.select ? `<td><input type="checkbox" data-sel="${esc(x.id)}" ${st.sel.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.id)}"></td>` : ''}
      <th scope="row" class="prod-nowrap">${esc(x.id)}${x.duplicate_of && x.duplicate_of.length ? ` ${pill('Duplicate?', 'amber')}` : ''}${x.incomplete && x.incomplete.length ? ` <span title="Missing: ${esc(x.incomplete.join(', '))}">${pill('Incomplete', 'amber')}</span>` : ''}</th>
      <td>${esc(x.customer || '—')}</td><td class="prod-nowrap">${esc(x.contact_name || '')}<br><span class="prod-muted">${esc(x.phone || x.email || '')}</span></td>
      <td>${esc([x.city, x.state].filter(Boolean).join(', ') || '—')}</td><td>${esc(x.source || '—')}</td><td>${esc(x.product || '—')}</td>
      ${money ? `<td class="prod-nowrap">${x.value ? inr(x.value) : '—'}</td>` : ''}
      <td>${esc(x.priority || 'normal')}</td><td>${pill(x.stage_label, stageTone(x.stage))}${x.stalled ? ` ${pill('Stalled', 'amber')}` : ''}</td>
      <td>${x.unassigned ? pill('Unassigned', 'amber') : esc(x.owner_name || '—')}</td>
      <td class="prod-nowrap">${esc(fmtMs(x.last_followup_at))}</td><td class="prod-nowrap ${x.overdue ? 'prod-bad' : ''}">${esc(fmtDay(x.next_followup))}</td>
      <td class="prod-nowrap">${num(x.age_days)} d</td>
      <td class="prod-nowrap"><button type="button" class="prod-act" data-open="${esc(x.id)}">Open</button>${opts.escalate && !x.unassigned && !['won', 'lost'].includes(x.stage) ? `<button type="button" class="prod-act" data-esc="${esc(x.id)}">Escalate</button>` : ''}</td></tr>
      ${st.escFor === x.id ? `<tr><td colspan="${head.length}">${escForm(x)}</td></tr>` : ''}`));
  }
  function escForm(x) {
    return `<form class="prod-form" id="smEscForm" data-id="${esc(x.id)}" aria-label="Escalate ${esc(x.id)}">
      ${field('What is stuck', `<input type="text" id="smEscT" maxlength="160" required value="${esc(`${x.id}: ${x.stalled ? 'no activity' : 'needs attention'}`)}">`, 'prod-f-wide')}
      ${field('Reason / what you need', '<textarea id="smEscD" rows="2" maxlength="2000" required placeholder="What has been tried, what is needed (at least 10 characters)"></textarea>', 'prod-f-wide')}
      ${field('Priority', `<select id="smEscP">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], 'normal')}</select>`)}
      <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Send escalation</button><button type="button" class="btn btn-ghost btn-sm" data-esc-cancel="1">Cancel</button></div></form>`;
  }

  /* ---------------------------------------------------------------- panes */
  function dashPane() {
    const d = st.dash; const c = d.cards.find((x) => x.key === d.card);
    if (!c) return empty('Choose a card above to see its records.');
    return `<h2 class="prod-plan-h">${esc(c.label)} <span class="prod-count">${num(d.items.length)}</span></h2><p class="prod-muted">${esc(c.hint)}</p>${enqTable(d.items, { escalate: true, empty: 'Nothing here for this period.' })}`;
  }
  function enqPane() {
    const d = st.data; const f = st.enqF;
    const canAssign = d.can.assign;
    return `<form class="prod-fbar" id="smEnqF" aria-label="Enquiry filters">
        ${field('Search', `<input type="search" id="smEnqS" value="${esc(f.search)}" placeholder="Number, customer, phone, city">`)}
        ${field('Show', `<select id="smEnqFlag">${opt([['open', 'Open enquiries'], ['', 'All'], ['unassigned', 'Unassigned'], ['overdue', 'Overdue follow-up'], ['stalled', 'Stalled'], ['duplicate', `Possible duplicates (${d.flags.duplicate})`], ['incomplete', `Incomplete details (${d.flags.incomplete})`]], f.flag)}</select>`)}
        ${field('Stage', `<select id="smEnqStage">${opt(d.stages.map((s) => [s.key, s.label]), f.stage, 'Any stage')}</select>`)}
        ${field('Sales Engineer', `<select id="smEnqOwner">${opt(d.team.map((u) => [u.id, u.name]), f.owner_id, 'Anyone')}</select>`)}
        <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></div></form>
      ${canAssign ? reassignBar(d.team) : ''}
      <p class="prod-muted">${num(d.total)} enquir${d.total === 1 ? 'y' : 'ies'}${d.total > d.items.length ? `, first ${num(d.items.length)} shown` : ''}. Stages are moved by the Sales Engineer; use Escalate when one needs attention.</p>
      ${enqTable(d.items, { select: canAssign, escalate: true })}`;
  }
  function reassignBar(team) {
    return `<form class="prod-fbar" id="smReassign" aria-label="Assign or reassign the selected enquiries">
      <span class="prod-muted"><b id="smSelN">${num(st.sel.size)}</b> selected</span>
      ${field('To', `<select id="smRaTo">${opt(team.map((u) => [u.id, u.name]), '', 'Choose a Sales Engineer')}</select>`)}
      ${field('Reason (needed to reassign)', '<input type="text" id="smRaWhy" maxlength="300" placeholder="Why it moves">', 'prod-f-wide')}
      <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Assign selected</button></div></form>`;
  }
  function assignPane() {
    const d = st.data;
    const results = st.lastAssign ? `<div class="prod-note" role="status">${st.lastAssign.results.map((r) => `${esc(r.lead_id)}: ${r.ok ? `${r.preview ? 'would go to' : 'assigned to'} <b>${esc(r.user_name)}</b> (${esc(r.why)})` : `<span class="prod-bad">${esc(r.error)}</span>`}`).join('<br>')}</div>` : '';
    return `${d.alerts.length ? `<div class="prod-status prod-status-warn" role="alert">${d.alerts.map(esc).join('<br>')}</div>` : ''}
      <h2 class="prod-plan-h">Unassigned enquiries <span class="prod-count">${num(d.queue.length)}</span></h2>
      ${d.can_assign ? `<form class="prod-fbar" id="smAssignF" aria-label="Assign">
        <span class="prod-muted"><b id="smSelN">${num(st.sel.size)}</b> selected</span>
        ${field('Method', `<select id="smMethod">${opt([...Object.entries(d.methods), ['manual', 'Manual: choose the engineer']], st.method || 'combined')}</select>`)}
        ${field('Engineer (manual)', `<select id="smManual">${opt(d.workload.filter((w) => w.available).map((w) => [w.id, `${w.name} (${w.open} open)`]), '', 'Choose')}</select>`)}
        <div class="prod-inline"><button type="button" class="btn btn-ghost btn-sm" id="smPreview">Preview</button><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Assign selected</button><button type="button" class="btn btn-ghost btn-sm" id="smSelAll">Select all</button></div></form>` : '<p class="prod-muted">You can see the queue; assigning needs the lead assignment right.</p>'}
      ${results}
      ${enqTable(d.queue, { select: d.can_assign, empty: 'Every enquiry in your area has a Sales Engineer.' })}
      <h2 class="prod-plan-h">Team workload</h2>
      ${d.workload.length ? table(['Sales Engineer', 'Available', 'Open', 'Overdue', 'Assigned (7 days)', 'Territory', 'Products / skills'], d.workload.map((w) => `<tr><th scope="row">${esc(w.name)}</th>
        <td>${w.on_leave ? pill(`On leave to ${fmtDay(w.on_leave.until)}`, 'amber') : w.inactive ? pill('Inactive', 'amber') : pill('Available', 'green')}</td>
        <td>${num(w.open)}</td><td>${num(w.overdue)}</td><td>${num(w.assigned_7d)}</td>
        <td class="prod-wrap">${esc(w.territory.join(', ') || w.state || '—')}</td><td class="prod-wrap">${esc(w.products.join(', ') || '—')}</td></tr>`)) : empty('No Sales Engineers report to you yet. Ask the Super Admin to set you as their manager.')}
      <h2 class="prod-plan-h">Assignment history</h2>
      ${d.history.length ? table(['When', 'Enquiry', 'From', 'To', 'How', 'By'], d.history.slice(0, 100).map((h) => `<tr><td class="prod-nowrap">${esc(fmtMsT(h.created_at))}</td><th scope="row">${esc(h.lead_id)}</th><td>${esc(h.previous_owner_name || '—')}</td><td>${esc(h.new_owner_name || '—')}</td><td class="prod-wrap">${esc(h.detail || h.reason || h.method)}</td><td>${esc(h.actor_name || 'System')}</td></tr>`)) : empty('No assignments yet.')}`;
  }
  function pipePane() {
    const d = st.data; const money = st.dash.can.money;
    return `<form class="prod-fbar" id="smPipeF" aria-label="Pipeline filter">${field('Sales Engineer', `<select id="smPipeOwner">${opt(d.team.map((u) => [u.id, u.name]), st.pf.pipeOwner || '', 'Whole team')}</select>`)}</form>
      <div class="sm-board" role="list" aria-label="Pipeline stages">${d.columns.map((c) => `<section class="sm-col" role="listitem" aria-label="${esc(c.label)}"><header><b>${esc(c.label)}</b> <span class="prod-count">${num(c.count)}</span>${money && c.value ? `<span class="prod-muted"> · ${inr(c.value)}</span>` : ''}</header>
        ${c.items.length ? `<ul>${c.items.map((x) => `<li><button type="button" class="sm-card ${x.stalled ? 'sm-stalled' : ''}" data-open="${esc(x.id)}"><b>${esc(x.customer || x.id)}</b><span class="prod-muted">${esc(x.id)} · ${esc(x.owner_name || 'Unassigned')} · ${num(x.age_days)} d${x.stalled ? ' · stalled' : ''}</span></button></li>`).join('')}</ul>${c.count > c.items.length ? `<p class="prod-muted">+${num(c.count - c.items.length)} more (Enquiries tab)</p>` : ''}` : '<p class="prod-muted">None</p>'}</section>`).join('')}</div>
      <h2 class="prod-plan-h">Stalled enquiries <span class="prod-count">${num(d.stalled.length)}</span></h2><p class="prod-muted">No activity for more than ${num(d.stalled_days)} days. ${d.can_stage ? '' : 'Stages are moved by the Sales Engineer; escalate when one needs attention.'}</p>
      ${enqTable(d.stalled, { escalate: true, empty: 'Nothing is stalled.' })}
      <h2 class="prod-plan-h">My escalations</h2>
      ${d.escalations.length ? table(['Escalation', 'About', 'Title', 'Priority', 'Status', 'Raised', 'Answer'], d.escalations.map((e) => `<tr><th scope="row">${esc(e.id)}</th><td>${esc(e.subject_id || e.subject_type)}</td><td class="prod-wrap">${esc(e.title)}</td><td>${esc(e.priority)}</td><td>${pill(e.status, e.status === 'open' ? 'amber' : 'green')}</td><td class="prod-nowrap">${esc(fmtMs(e.created_at))}</td><td class="prod-wrap">${esc(e.response_note || '—')}</td></tr>`)) : empty('No escalations raised.')}`;
  }
  function perfPane() {
    const d = st.data; const f = d.filters; const money = st.dash.can.money;
    return `<form class="prod-fbar" id="smPerfF" aria-label="Performance filters">
        ${field('Employee', `<select id="smPfU">${opt(f.team.map((u) => [u.id, u.name]), st.pf.user_id || '', 'Whole team')}</select>`)}
        ${field('Branch', `<select id="smPfB">${opt(f.branches, st.pf.branch || '', 'All')}</select>`)}
        ${field('State', `<select id="smPfS">${opt(f.states, st.pf.state || '', 'All')}</select>`)}
        ${field('Product category', `<select id="smPfC">${opt(f.categories, st.pf.category || '', 'All')}</select>`)}
        <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></div></form>
      <p class="prod-muted">${esc(d.conversion_note)} Targets: ${esc(d.rows[0] ? d.rows[0].target.month : '')}.</p>
      ${d.rows.length ? table(['Sales Engineer', 'Assigned', 'Pending', 'Follow-ups done', 'Overdue', 'Calls', 'Meetings', 'Site visits', 'Quotes prepared', 'Quotes sent', 'Won', 'Lost', 'Conversion', ...(money ? ['Order value'] : []), 'Target', 'Achieved'], d.rows.map((x) => `<tr><th scope="row">${esc(x.name)}</th>
        <td>${num(x.assigned)}</td><td>${num(x.pending)}</td><td>${num(x.followups_done)}</td><td class="${x.overdue_followups ? 'prod-bad' : ''}">${num(x.overdue_followups)}</td><td>${num(x.calls)}</td><td>${num(x.meetings)}</td><td>${num(x.site_visits)}</td>
        <td>${num(x.quotes_prepared)}</td><td>${num(x.quotes_sent)}</td><td>${num(x.won)}</td><td>${num(x.lost)}</td><td>${x.conversion_pct == null ? '—' : `${x.conversion_pct}%`}</td>
        ${money ? `<td class="prod-nowrap">${inr(x.revenue)}</td>` : ''}<td class="prod-nowrap">${x.target.won_deals ? `${num(x.target.won_deals)} orders` : ''}${money && x.target.revenue ? ` · ${inr(x.target.revenue)}` : ''}${!x.target.won_deals && !x.target.revenue ? '—' : ''}</td>
        <td>${x.achievement_pct == null ? '—' : pill(`${x.achievement_pct}%`, x.achievement_pct >= 80 ? 'green' : x.achievement_pct >= 50 ? 'blue' : 'amber')}</td></tr>`)) : empty('No Sales Engineers match these filters.')}`;
  }
  function actPane() {
    const d = st.data; const KIND = { call: 'Call', whatsapp: 'WhatsApp', email: 'E-mail', meeting: 'Meeting', visit: 'Site visit', requirement: 'Requirement', document: 'Document', followup: 'Follow-up', note: 'Note' };
    return `<form class="prod-fbar" id="smActF" aria-label="Activity filters">
        ${field('Type', `<select id="smAfK">${opt(Object.entries(KIND), st.af.kind || '', 'All activity')}</select>`)}
        ${field('Team member', `<select id="smAfU">${opt(d.team.map((u) => [u.id, u.name]), st.af.user_id || '', 'Everyone')}</select>`)}
        <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></div></form>
      <p class="prod-muted">${esc(d.note)}</p>
      <h2 class="prod-plan-h">Missing follow-ups <span class="prod-count">${num(d.missing_followups.length)}</span></h2><p class="prod-muted">Open enquiries with no next follow-up date.</p>
      ${enqTable(d.missing_followups.slice(0, 50), { escalate: true, empty: 'Every open enquiry has a next follow-up.' })}
      <h2 class="prod-plan-h">Inactive enquiries <span class="prod-count">${num(d.inactive.length)}</span></h2><p class="prod-muted">No activity for more than ${num(d.stalled_days)} days.</p>
      ${enqTable(d.inactive.slice(0, 50), { escalate: true, empty: 'No inactive enquiries.' })}
      <h2 class="prod-plan-h">Team activity <span class="prod-count">${num(d.feed.length)}</span></h2>
      ${d.feed.length ? table(['When', 'Type', 'Enquiry', 'Customer', 'By', 'What happened', 'Next action'], d.feed.map((x) => `<tr><td class="prod-nowrap">${esc(fmtMsT(x.at))}</td><td>${esc(KIND[x.kind] || x.kind)}</td><th scope="row"><button type="button" class="prod-link" data-open="${esc(x.lead_id)}">${esc(x.lead_id)}</button></th><td>${esc(x.customer || '')}</td><td>${esc(x.user || '—')}</td><td class="prod-wrap">${esc(x.text)}</td><td class="prod-nowrap">${esc(x.next ? (typeof x.next === 'number' ? fmtMs(x.next) : x.next) : '')}</td></tr>`)) : empty('No activity in this period.')}`;
  }
  function quotePane() {
    const d = st.data; const money = d.can_money;
    const chips = [['pending_approval', 'Awaiting approval'], ['draft', 'In preparation'], ['sent', 'Sent'], ['closed', 'Closed'], ['', 'All']];
    return `<div class="prod-chips" role="group" aria-label="Quotation status">${chips.map(([k, l]) => `<button type="button" class="prod-chip ${st.qf === k ? 'on' : ''}" aria-pressed="${st.qf === k}" data-qf="${k}">${esc(l)}</button>`).join('')}</div>
      <p class="prod-muted">${esc(d.note)} Discount limits are the maximum total discount each approver may allow (Setup → Price list & discounts).</p>
      ${d.to_prepare.length ? `<h2 class="prod-plan-h">Quotation asked for, not prepared yet <span class="prod-count">${num(d.to_prepare.length)}</span></h2>${enqTable(d.to_prepare, { escalate: true })}` : ''}
      <h2 class="prod-plan-h">Quotations <span class="prod-count">${num(d.total)}</span></h2>
      ${d.items.length ? table(['Quotation', 'Customer', 'Sales Engineer', 'Status', 'Approval', 'Discount', ...(money ? ['Value'] : []), 'Version', 'Updated', ''], d.items.map((x) => `<tr>
        <th scope="row">${esc(x.id)}${d.delayed.includes(x.id) ? ` ${pill('Delayed', 'amber')}` : ''}</th><td>${esc(x.customer || '—')}</td><td>${esc(x.owner_name || '—')}</td><td>${esc(x.status)}</td>
        <td>${x.approval_status === 'pending' ? pill(`Pending${x.current_approver_tier ? ` · ${x.current_approver_tier.replace(/_/g, ' ')}` : ''}`, 'amber') : esc(x.approval_status || '—')}</td>
        <td>${x.discount_pct ? `${x.discount_pct}%` : '—'}${x.discount_reason ? `<br><span class="prod-muted">${esc(x.discount_reason)}</span>` : ''}</td>${money ? `<td class="prod-nowrap">${inr(x.value)}</td>` : ''}
        <td>v${num(x.version)}</td><td class="prod-nowrap">${esc(fmtMs(x.updated_at || x.created_at))}</td>
        <td>${x.approval_status === 'pending' ? decideBox(x) : ''}<button type="button" class="prod-act" data-qhist="${esc(x.id)}">${st.qHist[x.id] ? 'Hide history' : 'History'}</button></td></tr>
        ${st.qHist[x.id] ? `<tr><td colspan="${money ? 10 : 9}">${histHtml(st.qHist[x.id])}</td></tr>` : ''}`)) : empty('No quotations here.')}`;
  }
  function decideBox(x) {
    if (x.can_decide) {
      return `<div class="prod-inline"><input type="text" id="qN-${esc(x.id)}" maxlength="300" placeholder="Note (needed to reject / escalate)" aria-label="Decision note for ${esc(x.id)}">
        <button type="button" class="prod-act prod-act-ok" data-qd="${esc(x.id)}" data-a="approved">Approve ${esc(x.discount_pct)}%</button><button type="button" class="prod-act" data-qd="${esc(x.id)}" data-a="rejected">Reject</button><button type="button" class="prod-act" data-qd="${esc(x.id)}" data-a="escalated">Escalate</button></div>`;
    }
    const own = /own/i.test(x.decide_note || '');
    return `<p class="prod-muted">${esc(x.decide_note || '')}</p>${own ? '' : `<div class="prod-inline"><input type="text" id="qN-${esc(x.id)}" maxlength="300" placeholder="Why it goes up" aria-label="Escalation note for ${esc(x.id)}"><button type="button" class="prod-act" data-qd="${esc(x.id)}" data-a="escalated">Escalate</button></div>`}`;
  }
  function histHtml(h) {
    return `<div class="prod-hist"><b>Approval history</b>${h.approvals.length ? `<ul>${h.approvals.map((a) => `<li>${esc(fmtMsT(a.created_at))} · ${esc(a.action || a.status)} · ${esc(a.actor_name || '')} ${a.requested_discount_pct != null ? `· ${esc(a.requested_discount_pct)}% asked` : ''}${a.approved_discount_pct != null ? ` · ${esc(a.approved_discount_pct)}% approved` : ''}${a.escalated_to_tier ? ` · to ${esc(a.escalated_to_tier.replace(/_/g, ' '))}` : ''}${a.remarks || a.comments ? ` · ${esc(a.remarks || a.comments)}` : ''}</li>`).join('')}</ul>` : '<p class="prod-muted">No approval steps yet.</p>'}
      <b>Revisions</b>${h.revisions.length ? `<ul>${h.revisions.map((r) => `<li>v${esc(r.version_number)} · ${esc(fmtMsT(r.created_at))}${r.discount_pct != null ? ` · ${esc(r.discount_pct)}% discount` : ''}${r.approval_status ? ` · ${esc(r.approval_status)}` : ''}${r.revision_reason || r.change_reason ? ` · ${esc(r.revision_reason || r.change_reason)}` : ''}</li>`).join('')}</ul>` : '<p class="prod-muted">No earlier versions. A change to an approved quotation\'s price or discount creates a new version and asks for approval again when it is above the engineer\'s own limit.</p>'}</div>`;
  }
  function hvPane() {
    const d = st.data;
    return `<p class="prod-muted">Open enquiries worth ${inr(d.threshold)} or more (set by the Super Admin). ${esc(d.note)}</p>
      ${d.items.length ? table(['Customer', 'Enquiry', 'Value', 'Machine', 'Sales Engineer', 'Stage', 'Expected close', 'Last activity', 'Next action', 'Risk', ''], d.items.map((x) => `<tr>
        <td>${esc(x.customer || '—')}</td><th scope="row">${esc(x.id)}</th><td class="prod-nowrap">${inr(x.value)}</td><td>${esc(x.product || x.machine_type || '—')}</td><td>${esc(x.owner_name || 'Unassigned')}</td>
        <td>${pill(x.stage_label, stageTone(x.stage))}</td><td class="prod-nowrap">${esc(fmtDay(x.expected_close_date))}</td><td class="prod-nowrap">${esc(fmtMs(x.last_activity_at))}</td><td>${esc(x.next_action || '—')}</td>
        <td>${pill(x.risk === 'high' ? 'At risk' : x.risk === 'watch' ? 'Watch' : 'On track', x.risk === 'ok' ? 'green' : 'amber')}${x.risks.length ? `<br><span class="prod-muted">${esc(x.risks.join(' · '))}</span>` : ''}</td>
        <td class="prod-nowrap"><button type="button" class="prod-act" data-open="${esc(x.id)}">Open</button><button type="button" class="prod-act" data-esc="${esc(x.id)}">Escalate</button></td></tr>
        ${st.escFor === x.id ? `<tr><td colspan="11">${escForm(x)}</td></tr>` : ''}`)) : empty('No open high-value opportunities.')}`;
  }
  function repPane() {
    const d = st.data;
    const label = (c) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
    const cell = (v) => (v == null ? '' : typeof v === 'number' ? num(v) : esc(v));
    return `<form class="prod-fbar" id="smRepF" aria-label="Report">${field('Report', `<select id="smRepK">${opt(Object.entries(d.kinds).map(([k, l]) => [k, `${l} report`]), st.report)}</select>`)}
      <div class="prod-inline">${d.can_export ? `<a class="btn btn-ghost btn-sm prod-btn" id="smRepX" href="/api/sales-manager/reports/export?${base()}&kind=${encodeURIComponent(st.report)}">Export (Excel / CSV)</a>` : '<span class="prod-muted">Export needs the reports Export right.</span>'}</div></form>
      <p class="prod-muted">${esc(d.title)} report · ${esc(fmtDay(d.range.from))} – ${esc(fmtDay(d.range.to))}</p>
      ${d.rows.length ? table(d.columns.map((c) => esc(label(c))), d.rows.slice(0, 500).map((r) => `<tr>${d.columns.map((c, i) => (i === 0 ? `<th scope="row">${cell(r[c])}</th>` : `<td class="prod-wrap">${cell(r[c])}</td>`)).join('')}</tr>`)) : empty('No rows for this period.')}`;
  }

  /* ---------------------------------------------------------------- events */
  function selN() { document.querySelectorAll('#smSelN').forEach((x) => { x.textContent = num(st.sel.size); }); }
  async function doAssign(body) {
    try {
      const r = await api(`/sales-manager/assign${st.managerId ? `?manager_id=${encodeURIComponent(st.managerId)}` : ''}`, { method: 'POST', body });
      st.lastAssign = r;
      if (!body.preview) { say(`${r.assigned} assigned${r.failed ? `, ${r.failed} not assigned` : ''}`, r.failed && !r.assigned ? 'bad' : 'ok'); st.sel.clear(); st.dash = await api(`/sales-manager/dashboard?${base()}&card=${encodeURIComponent(st.card || '')}`); renderHead(); }
      await loadPane();
    } catch (e) { say(errText(e), 'bad'); }
  }
  function wire(pane) {
    pane.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { if (typeof window.openLeadActions === 'function') window.openLeadActions(b.dataset.open); }; });
    pane.querySelectorAll('[data-sel]').forEach((c) => { c.onchange = () => { if (c.checked) st.sel.add(c.dataset.sel); else st.sel.delete(c.dataset.sel); selN(); }; });
    pane.querySelectorAll('[data-esc]').forEach((b) => { b.onclick = () => { st.escFor = st.escFor === b.dataset.esc ? null : b.dataset.esc; rerender(); }; });
    pane.querySelectorAll('[data-esc-cancel]').forEach((b) => { b.onclick = () => { st.escFor = null; rerender(); }; });
    const ef = pane.querySelector('#smEscForm');
    if (ef) {
      ef.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api('/escalation-requests', { method: 'POST', body: { subject_type: 'enquiry', subject_id: ef.dataset.id, title: pane.querySelector('#smEscT').value, details: pane.querySelector('#smEscD').value, priority: pane.querySelector('#smEscP').value } });
          say(`Escalation ${r.id} sent to the ${r.target_label}`); st.escFor = null; rerender();
        } catch (err) { say(errText(err), 'bad'); }
      };
    }
    const enq = pane.querySelector('#smEnqF');
    if (enq) enq.onsubmit = (e) => { e.preventDefault(); st.enqF = { search: pane.querySelector('#smEnqS').value.trim(), flag: pane.querySelector('#smEnqFlag').value, stage: pane.querySelector('#smEnqStage').value, owner_id: pane.querySelector('#smEnqOwner').value }; loadPane(); };
    const ra = pane.querySelector('#smReassign');
    if (ra) ra.onsubmit = (e) => { e.preventDefault(); const to = pane.querySelector('#smRaTo').value; if (!st.sel.size) { say('Select at least one enquiry', 'bad'); return; } if (!to) { say('Choose the Sales Engineer', 'bad'); return; } doAssign({ method: 'manual', user_id: Number(to), lead_ids: [...st.sel], reason: pane.querySelector('#smRaWhy').value.trim() }); };
    const af = pane.querySelector('#smAssignF');
    if (af) {
      const body = (preview) => { const method = pane.querySelector('#smMethod').value; st.method = method; return { method, user_id: method === 'manual' ? Number(pane.querySelector('#smManual').value) || null : undefined, lead_ids: [...st.sel], preview }; };
      const ok = () => { if (!st.sel.size) { say('Select at least one enquiry', 'bad'); return false; } if (pane.querySelector('#smMethod').value === 'manual' && !pane.querySelector('#smManual').value) { say('Choose the engineer for a manual assignment', 'bad'); return false; } return true; };
      af.onsubmit = (e) => { e.preventDefault(); if (ok()) doAssign(body(false)); };
      pane.querySelector('#smPreview').onclick = () => { if (ok()) doAssign(body(true)); };
      pane.querySelector('#smSelAll').onclick = () => { st.data.queue.forEach((x) => st.sel.add(x.id)); pane.querySelectorAll('[data-sel]').forEach((c) => { c.checked = true; }); selN(); };
    }
    const po = pane.querySelector('#smPipeOwner'); if (po) po.onchange = () => { st.pf.pipeOwner = po.value; loadPane(); };
    const pf = pane.querySelector('#smPerfF');
    if (pf) pf.onsubmit = (e) => { e.preventDefault(); Object.assign(st.pf, { user_id: pane.querySelector('#smPfU').value, branch: pane.querySelector('#smPfB').value, state: pane.querySelector('#smPfS').value, category: pane.querySelector('#smPfC').value }); loadPane(); };
    const acf = pane.querySelector('#smActF');
    if (acf) acf.onsubmit = (e) => { e.preventDefault(); st.af = { kind: pane.querySelector('#smAfK').value, user_id: pane.querySelector('#smAfU').value }; loadPane(); };
    pane.querySelectorAll('[data-qf]').forEach((b) => { b.onclick = () => { st.qf = b.dataset.qf; loadPane(); }; });
    pane.querySelectorAll('[data-qhist]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.qhist;
        if (st.qHist[id]) { delete st.qHist[id]; rerender(); return; }
        try { st.qHist[id] = await api(`/sales-manager/quotations/${encodeURIComponent(id)}/history${st.managerId ? `?manager_id=${encodeURIComponent(st.managerId)}` : ''}`); rerender(); } catch (e) { say(errText(e), 'bad'); }
      };
    });
    pane.querySelectorAll('[data-qd]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.qd; const action = b.dataset.a; const note = (pane.querySelector(`#qN-${CSS.escape(id)}`) || {}).value || '';
        if (['rejected', 'escalated'].includes(action) && note.trim().length < 3) { say('Write a short note first', 'bad'); return; }
        b.disabled = true;
        try { await api(`/quotations/${encodeURIComponent(id)}/discount-decision`, { method: 'POST', body: { action, reason: note.trim() || undefined } }); say(`${id}: ${action === 'approved' ? 'approved' : action === 'rejected' ? 'rejected' : 'escalated'}`); delete st.qHist[id]; await refresh(); }
        catch (e) { b.disabled = false; say(errText(e), 'bad'); }
      };
    });
    const rk = pane.querySelector('#smRepK'); if (rk) rk.onchange = () => { st.report = rk.value; loadPane(); };
  }
  function rerender() {
    const pane = document.getElementById('smPane');
    const f = { dashboard: dashPane, enquiries: enqPane, assignment: assignPane, pipeline: pipePane, performance: perfPane, activity: actPane, quotations: quotePane, highvalue: hvPane, reports: repPane }[st.tab];
    if (!f || (st.tab !== 'dashboard' && !st.data)) return loadPane();
    pane.innerHTML = f(); wire(pane); return undefined;
  }

  /* ---------------------------------------------------------------- hook into the Team Panel (Sales Managers only) */
  const original = window.renderStatePanel;
  window.renderStatePanel = function () {
    const view = document.getElementById('view-statepanel');
    if (!isSM()) {
      document.getElementById('smRoot')?.remove(); if (view) view.classList.remove('sm-on');
      return typeof original === 'function' ? original.apply(this, arguments) : undefined;
    }
    const r = root(); if (!r) return undefined;
    shell(r); return refresh();
  };

  /* ---------------------------------------------------------------- Super Admin rules card */
  function startRules() {
    const card = document.getElementById('smRulesCard'); if (!card) return;
    const $ = (id) => document.getElementById(id);
    const msg = (t, tone) => { const m = $('smrMsg'); if (!m) return; m.style.color = tone === 'ok' ? '#067647' : tone === 'bad' ? '#b42318' : ''; m.textContent = t || ''; };
    let loaded = false;
    const NUMS = [['high_value_threshold', 'smrHv'], ['stalled_days', 'smrStall'], ['unassigned_alert_hours', 'smrUnas'], ['quote_delay_days', 'smrQd'], ['target_alert_pct', 'smrTgt']];
    const fill = (r) => {
      NUMS.forEach(([k, id]) => { $(id).value = r[k]; });
      $('smrStages').innerHTML = r.stages.map((s) => `<tr><td><input type="text" data-sk="${esc(s.key)}" value="${esc(s.label)}" maxlength="60" aria-label="Stage name" style="width:100%;min-width:180px;"></td>
        <td>${s.locked ? '<span class="sub" style="font-size:12px;">Always on</span>' : `<label class="chk"><input type="checkbox" data-sa="${esc(s.key)}" ${s.active ? 'checked' : ''}> In use</label>`}</td></tr>`).join('');
    };
    const load = async () => { try { fill((await api('/sales-manager/config')).rules); loaded = true; msg(''); } catch (e) { msg(errText(e), 'bad'); } };
    $('smrSave').onclick = async () => {
      msg('Saving…');
      const body = {}; NUMS.forEach(([k, id]) => { body[k] = Number($(id).value); });
      body.stages = [...document.querySelectorAll('#smrStages [data-sk]')].map((x) => { const a = document.querySelector(`#smrStages [data-sa="${x.dataset.sk}"]`); return { key: x.dataset.sk, label: x.value.trim(), active: a ? a.checked : true }; });
      try { fill((await api('/sales-manager/config', { method: 'PUT', body })).rules); msg('Sales Manager rules saved.', 'ok'); say('Sales Manager rules saved'); } catch (e) { msg(errText(e), 'bad'); }
    };
    new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && !loaded) load(); }).observe(card);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startRules); else startRules();
})();
