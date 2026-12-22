/* Digital Marketing workspace (owner's brief, 13 Dec 2026): Digital Marketing Manager (spec 2.15) and Digital Marketing
 * Executive (spec 2.16) panels, 14 sidebar modules each, navy-and-white layout, drawn with the shared panel kit
 * (three-panel-ui.js window.tpKit) in views 'mkmpanel' (Manager) and 'mkepanel' (Executive).
 *   Manager:   Dashboard · Strategy & Master Plan · Campaign Management · Content & Approvals · Content Calendar ·
 *              Channel Management · Publishing & CRM · Leads & Sales Attribution · Budget & Financial Control ·
 *              Feedback & Optimisation · Team & Task Management · Assets & Templates · Reports & Analytics ·
 *              Notifications & Settings
 *   Executive: Dashboard · My Tasks · Content Calendar · Campaigns (with Strategy & Plans) · Content Library ·
 *              Channel Execution · Publishing & CRM · Leads & Enquiries · Analytics & Performance (with Feedback &
 *              Optimisation) · Reports · Team & Collaboration · Assets & Templates · Notifications · Profile & Settings
 * Data: /api/marketing-hub/* (services/marketing-hub*.js) plus the existing /api/marketing (campaign decisions, content
 * submit / review / publish, spend) and /api/marketing-panel (plans, work items, allocations, costs, schedules).
 * Every rule is checked by the server again; buttons only appear where the action is open. Money figures come only for
 * the Manager / Super Admin (the server leaves them out for executives). The older Marketing screen (view 'marketing')
 * is unchanged. Uses api() and toast() from app.js. */
(function () {
  'use strict';
  const K = window.tpKit; if (!K) return;
  const { esc, me, isSA, n, fmtDay, fmtMs, istToday, qs, say, errText, call, pill, empty, table, opt, field, btn, columns, tabs, pager, ask, act, makePanel, wire } = K;
  const H = '/marketing-hub';
  let META = null;
  const meta = async (fresh) => { if (!META || fresh) META = await api(`${H}/meta`); return META; };
  const inr = (v) => (v == null || v === '' ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  const pct = (v) => (v == null ? '—' : `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`);
  const dash = (v) => (v == null || v === '' ? '—' : esc(v));
  const isMgr = () => { const u = me(); return !!u && (u.tier === 'marketing_manager' || isSA()); };
  const uid = () => Number((me() || {}).id);
  const CH_KEYS = ['seo', 'meta', 'google', 'youtube', 'website', 'social'];
  const TONE = { draft: 'grey', requested: 'amber', manager_review: 'amber', budget_approval: 'amber', approved: 'blue', scheduled: 'blue', active: 'green', paused: 'amber', completed: 'green', performance_review: 'amber', archived: 'grey', rejected: 'red', cancelled: 'grey',
    pending_approval: 'amber', published: 'green', publish_failed: 'red', planned: 'grey', in_progress: 'blue', in_review: 'amber', done: 'green', blocked: 'red', awaiting_approval: 'amber', pending: 'amber', not_required: 'grey', submitted: 'amber' };
  const cap = (x) => { const t = String(x || ''); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
  const st = (key, label) => pill(cap(label || String(key || '').replace(/_/g, ' ')), TONE[key] || 'blue');
  const span = (a, b) => (a || b ? `${fmtDay(a)} – ${fmtDay(b)}` : '<span class="mk-mute">No dates set</span>');
  const dt = (v) => (v ? String(v).replace('T', ' ').slice(0, 16) : '—');

  /* ------------------------------------------------------------------ shared bits */
  function mcards(list) {
    return `<div class="mk-cards" role="list">${(list || []).map((c) => `<button type="button" role="listitem" class="mk-card${c.tone === 'bad' && c.value ? ' mk-card-bad' : ''}" data-go="${esc(c.go || '')}">
      <span class="mk-card-l">${esc(c.label)}</span><span class="mk-card-v">${c.value == null ? '<small>Unavailable</small>' : c.money ? inr(c.value) : n(c.value)}</span></button>`).join('')}</div>`;
  }
  const box = (title, html, extra) => `<section class="mk-box"><div class="mk-box-h"><h3>${esc(title)}</h3>${extra || ''}</div>${html}</section>`;
  function funnel(f) {
    if (!f) return empty('No enquiries yet.');
    const steps = [['Enquiries', f.leads], ['Qualified', f.qualified], ['With quotation', f.leads_with_quotation], ['Confirmed orders', f.orders]];
    const max = Math.max(1, f.leads || 0);
    return `<ul class="mk-funnel">${steps.map(([l, v]) => `<li><span>${esc(l)}</span><span class="mk-fbar"><span style="width:${Math.max(2, ((v || 0) / max) * 100)}%"></span></span><b>${n(v)}</b></li>`).join('')}</ul>
      <p class="mk-mute">Lead → quotation ${pct(f.lead_to_quotation_pct)} · quotation → order ${pct(f.quotation_to_order_pct)} · average first response ${f.avg_response_hours == null ? 'Unavailable' : `${f.avg_response_hours} h`}</p>`;
  }
  function channelTable(rows, money) {
    if (!rows || !rows.length) return empty('No channel data yet.');
    return table(['Channel', 'Impressions', 'Clicks', 'CTR', 'Enquiries', 'Qualified', 'Quotations', 'Orders', ...(money ? ['Spend', 'CPL', 'CPQL', 'Order value', 'ROAS'] : [])],
      rows.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td>${c.impressions == null ? '<span class="mk-mute">Unavailable</span>' : n(c.impressions)}</td><td>${c.clicks == null ? '<span class="mk-mute">Unavailable</span>' : n(c.clicks)}</td><td>${pct(c.ctr_pct)}</td><td>${n(c.leads)}</td><td>${n(c.qualified)}</td><td>${n(c.quotations)}</td><td>${n(c.orders)}</td>${money ? `<td>${inr(c.spend)}</td><td>${inr(c.cpl)}</td><td>${inr(c.cpql)}</td><td>${inr(c.order_value)}</td><td>${c.roas == null ? '—' : `${c.roas}×`}</td>` : ''}</tr>`));
  }
  const alertList = (a) => (a && a.length ? `<ul class="mk-alerts">${a.map((x) => `<li class="mk-al-${esc(x.level)}"><button type="button" class="mk-link" data-go="${esc(x.go || '')}">${esc(x.text)}</button></li>`).join('')}</ul>` : empty('No alerts.'));
  const taskLine = (t) => `<li><span>${st(t.status, t.status_label)}</span> <b>${esc(t.title)}</b> <small class="mk-mute">${esc(t.channel || '')} · due ${fmtDay(t.due)}${t.owner ? ` · ${esc(t.owner)}` : ''}</small>${t.overdue ? ' ' + pill('Overdue', 'red') : ''}</li>`;
  const taskList = (rows) => (rows && rows.length ? `<ul class="mk-list">${rows.map(taskLine).join('')}</ul>` : empty('Nothing due.'));
  function filterBar(P, fields, keys) {
    return `<form class="mk-filters" data-mkf>${fields.join('')}<button type="submit" class="btn btn-primary btn-sm">Apply</button>${btn('data-mkclear', 'Clear')}</form>`;
  }
  function bindBar(P, root, keys) {
    const f = root.querySelector('[data-mkf]'); if (!f) return;
    f.onsubmit = (e) => { e.preventDefault(); keys.forEach((k) => { if (f.elements[k]) P.st.f[k] = f.elements[k].value; }); P.st.page = 1; P.render(); };
    f.querySelectorAll('select').forEach((s) => { s.onchange = () => f.requestSubmit(); });
    const c = f.querySelector('[data-mkclear]'); if (c) c.onclick = () => { keys.forEach((k) => { delete P.st.f[k]; }); P.st.page = 1; P.render(); };
  }
  const dateFields = (P) => [field('From', `<input type="date" name="from" value="${esc(P.st.f.from || '')}">`), field('To', `<input type="date" name="to" value="${esc(P.st.f.to || '')}">`)];
  const chanField = (P, m, mine) => field('Channel', `<select name="channel">${opt((mine ? m.my_channels : CH_KEYS).map((k) => [k, m.channels[k].label]), P.st.f.channel, 'All channels')}</select>`);
  function goWire(P, root) { root.querySelectorAll('[data-go]').forEach((b) => { if (!b.dataset.go) return; b.onclick = () => P.open(P.goMap[b.dataset.go] || b.dataset.go); }); }
  const execs = (m) => (m.team || []).filter((u) => u.tier === 'sub_marketer');
  const managers = (m) => (m.team || []).filter((u) => u.tier === 'marketing_manager');
  function info(title, html) {
    const ov = document.createElement('div'); ov.className = 'tp-modal-ov';
    ov.innerHTML = `<div class="tp-modal mk-info" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${html}<div class="tp-modal-act"><button type="button" class="btn btn-primary btn-sm" data-x>Close</button></div></div>`;
    document.body.appendChild(ov); const close = () => ov.remove();
    ov.querySelector('[data-x]').onclick = close; ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }); ov.querySelector('[data-x]').focus();
  }

  /* ------------------------------------------------------------------ Dashboard */
  async function paneDashboard(P, root) {
    const m = await meta(); const f = P.st.f;
    const d = await api(`${H}/dashboard?${qs({ from: f.from, to: f.to, channel: f.channel })}`);
    const mgr = d.role === 'manager';
    root.innerHTML = `${filterBar(P, [...dateFields(P), chanField(P, m, !mgr)])}
      ${mcards(d.cards)}
      <div class="mk-grid2">${box('Enquiry funnel', funnel(d.funnel))}${box('Alerts', alertList(d.alerts))}</div>
      ${box('Channel performance', channelTable(d.channels, mgr), d.unattributed ? `<span class="mk-mute">${n(d.unattributed)} enquiries unattributed</span>` : '')}
      <div class="mk-grid2">${box(mgr ? 'Upcoming team tasks' : 'My upcoming tasks', taskList(d.upcoming))}
      ${mgr ? box('Waiting for my approval', d.approvals.length ? `<ul class="mk-list">${d.approvals.map((a) => `<li>${pill(a.label, 'amber')} <b>${esc(a.title)}</b> <small class="mk-mute">${a.by ? esc(a.by) + ' · ' : ''}${fmtMs(a.since)}</small></li>`).join('')}</ul>` : empty('Nothing is waiting for you.'))
        : box('Enquiries by day', columns(d.trend, 'date', 'leads'))}</div>
      <p class="mk-mute mk-classic">The earlier Marketing screen (work plan tabs) is still available: <button type="button" class="btn btn-ghost btn-sm" data-classic>Open the earlier Marketing screen</button></p>`;
    bindBar(P, root, ['from', 'to', 'channel']); goWire(P, root);
    const cl = root.querySelector('[data-classic]'); if (cl) cl.onclick = () => { const b = document.querySelector('#navList .nav-item[data-view="marketing"]'); if (b) b.click(); else say('The earlier Marketing screen is not available for your role.', true); };
  }

  /* ------------------------------------------------------------------ Strategy & plans */
  async function paneStrategy(P, root) {
    const wp = await api(`${H}/plans`); const mgr = isMgr();
    const plans = wp.plans || [];
    root.innerHTML = `<div class="mk-bar"><p class="mk-mute">The master plan sets objectives, products, segments, geography, channels and targets. The Super Admin approves it; a change to an approved plan's budget sends it back for approval. Everyone can add research.</p>${mgr && !isSA() ? btn('data-newplan', '+ New plan', 'btn-primary') : ''}</div>
      ${plans.length ? `<div class="mk-plans">${plans.map((p) => `<button type="button" class="mk-plan" data-plan="${esc(p.id)}"><b>${esc(p.title)}</b><span>${span(p.start_date, p.end_date)}</span>
        <span>${st(p.approval_status || 'draft', `Approval: ${(p.approval_status || 'draft').replace(/_/g, ' ')}`)} ${st(p.status)}</span>${p.lead_target ? `<span class="mk-mute">Lead target ${n(p.lead_target)}</span>` : ''}</button>`).join('')}</div>` : empty('No marketing plan yet.')}`;
    wire(root, '[data-plan]', (b) => P.open('plan', { id: b.dataset.plan, from: P.st.section }));
    const nb = root.querySelector('[data-newplan]');
    if (nb) nb.onclick = async () => {
      const v = await ask('New marketing plan', [{ name: 'title', label: 'Plan name', required: true }, { name: 'planning_cycle', label: 'Cycle', type: 'select', options: [['annual', 'Annual'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly']], value: 'quarterly', required: true },
        { name: 'start_date', label: 'Start', type: 'date', required: true }, { name: 'end_date', label: 'End', type: 'date', required: true }, { name: 'lead_target', label: 'Lead target', type: 'number' }, { name: 'revenue_target', label: 'Revenue target (₹)', type: 'number' },
        { name: 'business_goals', label: 'Business objectives', type: 'textarea' }, { name: 'geography', label: 'Target geography (states / cities)' }], 'Create plan');
      if (v) act(() => call('POST', '/marketing-panel/plans', v), 'Plan created', (r) => P.open('plan', { id: r.id, from: P.st.section }));
    };
  }
  async function panePlan(P, root) {
    const id = P.st.params.id; const p = await api(`${H}/plans/${encodeURIComponent(id)}`); const mgr = isMgr(); const m = await meta();
    const row = (l, v) => `<tr><th scope="row">${esc(l)}</th><td>${v == null || v === '' ? '—' : esc(v)}</td></tr>`;
    root.innerHTML = `<div class="mk-bar">${btn('data-back', '‹ Back')} <b>${esc(p.title)}</b> ${st(p.approval_status || 'draft', `Approval: ${(p.approval_status || 'draft').replace(/_/g, ' ')}`)}
      ${mgr && !isSA() ? btn('data-edit', 'Edit strategy') : ''}${mgr && !isSA() && ['draft', 'rejected', 'changes_requested'].includes(p.approval_status || 'draft') ? btn('data-submit', 'Submit to Super Admin', 'btn-primary') : ''}
      ${isSA() && p.approval_status === 'submitted' ? btn('data-approve', 'Approve', 'btn-primary') + btn('data-return', 'Return for changes') : ''}${btn('data-research', '+ Add research')}</div>
      <div class="mk-grid2">${box('Strategy', `<table class="mk-kv">${row('Period', p.start_date || p.end_date ? `${fmtDay(p.start_date)} – ${fmtDay(p.end_date)}` : 'No dates set')}${row('Cycle', p.planning_cycle)}${row('Objectives', p.business_goals)}${row('Products', p.products || p.product_category)}${row('Segments / industries', p.segments || p.industries)}
        ${row('Geography', p.states_cities || p.geography)}${row('Audience & personas', [p.target_audience, p.personas].filter(Boolean).join(' · '))}${row('Channels', (p.channels || []).map((k) => (m.channels[k] || {}).label || k).join(', '))}${row('Key activities', p.key_activities)}
        ${row('Lead target', p.lead_target)}${mgr ? row('Revenue target', p.revenue_target == null ? null : inr(p.revenue_target)) + row('Proposed budget', p.proposed_budget == null ? null : inr(p.proposed_budget)) : ''}${row('Progress', `${p.progress_pct}% (${p.work_done} of ${p.work_total} tasks)`)}${row('Approved by', p.approver)}</table>`)}
        ${box('Research & contributions', p.research.length ? `<ul class="mk-list">${p.research.map((r) => `<li>${pill(r.kind, 'blue')} ${esc(r.body)} <small class="mk-mute">${esc(r.author || '')} · ${fmtMs(r.created_at)}</small></li>`).join('')}</ul>` : empty('No research yet.'))}</div>
      <div class="mk-grid2">${box('Linked campaigns', p.campaigns.length ? `<ul class="mk-list">${p.campaigns.map((c) => `<li>${st(c.status)} <b>${esc(c.title)}</b> <small class="mk-mute">${esc(c.channel)}</small></li>`).join('')}</ul>` : empty('No campaigns linked.'))}
        ${box('History', p.history.length ? `<ul class="mk-list">${p.history.map((h) => `<li>${esc(String(h.action).replace(/^marketing_/, '').replace(/_/g, ' '))} <small class="mk-mute">${esc(h.actor || '')} · ${fmtMs(h.created_at)}</small></li>`).join('')}</ul>` : empty('No history yet.'))}</div>`;
    root.querySelector('[data-back]').onclick = () => P.open(P.st.params.from || 'strategy');
    const on = (sel, fn) => { const b = root.querySelector(sel); if (b) b.onclick = fn; };
    on('[data-submit]', () => act(() => call('POST', `${H}/plans/${id}/submit`), 'Sent to the Super Admin', () => P.render()));
    on('[data-approve]', () => act(() => call('POST', `${H}/plans/${id}/decide`, { decision: 'approved' }), 'Plan approved', () => P.render()));
    on('[data-return]', async () => { const v = await ask('Return the plan', [{ name: 'note', label: 'What should change', type: 'textarea', required: true, min: 5 }], 'Return'); if (v) act(() => call('POST', `${H}/plans/${id}/decide`, { decision: 'changes_requested', note: v.note }), 'Returned', () => P.render()); });
    on('[data-research]', async () => { const v = await ask('Add research', [{ name: 'kind', label: 'Type', type: 'select', required: true, options: [['keyword', 'Keyword research'], ['competitor', 'Competitor'], ['market', 'Market'], ['audience', 'Audience'], ['other', 'Other']] }, { name: 'body', label: 'Findings', type: 'textarea', required: true, min: 5 }], 'Add'); if (v) act(() => call('POST', `${H}/plans/${id}/research`, v), 'Research added', () => P.render()); });
    on('[data-edit]', async () => {
      const v = await ask('Edit strategy', [{ name: 'products', label: 'Products', value: p.products || '' }, { name: 'segments', label: 'Segments / industries', value: p.segments || '' }, { name: 'states_cities', label: 'States / cities', value: p.states_cities || '' },
        { name: 'personas', label: 'Personas', type: 'textarea', value: p.personas || '' }, { name: 'key_activities', label: 'Key activities', type: 'textarea', value: p.key_activities || '' }, { name: 'channels', label: `Channels (${CH_KEYS.join(', ')})`, value: (p.channels || []).join(', ') },
        { name: 'proposed_budget', label: 'Proposed budget (₹)', type: 'number', value: p.proposed_budget == null ? '' : p.proposed_budget }, { name: 'reason', label: 'Reason for the change', type: 'textarea' }], 'Save');
      if (v) act(() => call('PATCH', `${H}/plans/${id}`, { ...v, channels: v.channels.split(/[,\s]+/).filter(Boolean) }), 'Strategy saved', () => P.render());
    });
  }

  /* ------------------------------------------------------------------ Campaigns */
  async function paneCampaigns(P, root) {
    const m = await meta(); const mgr = isMgr();
    if (!mgr && P.st.ctab === 'plans') return paneCampaignTabs(P, root, () => paneStrategy(P, root.querySelector('.mk-sub')));
    const f = P.st.f; const d = await api(`${H}/campaigns?${qs({ status: f.cstatus, channel: f.channel, q: f.q, mine: f.mine })}`);
    const rows = d.rows || [];
    const stages = Object.entries({ draft: 'Draft', manager_review: 'Manager review', budget_approval: 'Budget approval', approved: 'Approved', scheduled: 'Scheduled', active: 'Active', paused: 'Paused', completed: 'Completed', performance_review: 'Performance review', archived: 'Archived', rejected: 'Rejected' });
    const html = `${filterBar(P, [field('Stage', `<select name="cstatus">${opt(stages, f.cstatus, 'All stages')}</select>`), chanField(P, m, !mgr), field('Search', `<input name="q" value="${esc(f.q || '')}" placeholder="Name or ID">`), mgr ? '' : field('Show', `<select name="mine">${opt([['1', 'Mine / delegated to me']], f.mine, 'All I can see')}</select>`)])}
      <div class="mk-bar"><span class="mk-mute">Draft → Submitted → Manager review → Budget approval (paid only, Super Admin) → Approved → Scheduled → Active → Paused / Completed → Performance review → Archived. Organic campaigns skip budget approval.</span>${btn('data-newc', '+ New campaign', 'btn-primary')}</div>
      ${rows.length ? table(['Campaign', 'Channel', 'Stage', 'Dates', 'Enquiries', ...(mgr ? ['Approved budget', 'Spent', 'Delegated'] : ['My delegated', 'My spend', 'Left']), 'Actions'], rows.map((c) => campaignRow(c, mgr))) : empty('No campaigns for these filters.')}`;
    if (!mgr) return paneCampaignTabs(P, root, (sub) => { sub.innerHTML = html; bindCampaigns(P, sub, rows, m); });
    root.innerHTML = html; bindCampaigns(P, root, rows, m);
  }
  function paneCampaignTabs(P, root, draw) {
    root.innerHTML = `${tabs({ campaigns: 'Campaigns', plans: 'Strategy & Plans' }, null, P.st.ctab || 'campaigns', 'ctab')}<div class="mk-sub"></div>`;
    wire(root, '[data-ctab]', (b) => { P.st.ctab = b.dataset.ctab; P.render(); });
    return draw(root.querySelector('.mk-sub'));
  }
  function campaignRow(c, mgr) {
    const mine = Number(c.requested_by_id) === uid(); const a = [];
    const live = ['approved', 'active', 'paused'].includes(c.status);
    if (c.status === 'draft' && (mine || mgr)) a.push(btn(`data-csub="${c.id}"`, 'Submit'));
    if (mgr && c.status === 'requested' && !mine && !isSA()) a.push(btn(`data-crev="${c.id}"`, 'Review', 'btn-primary'));
    if (isSA() && c.status === 'requested') a.push(btn(`data-csa="${c.id}"`, 'Decide budget', 'btn-primary'));
    if (c.status === 'approved' && (mine || mgr)) a.push(btn(`data-claunch="${c.id}"`, 'Launch'));
    if (c.status === 'active' && (mine || mgr)) a.push(btn(`data-cpause="${c.id}"`, 'Pause'), btn(`data-cdone="${c.id}"`, 'Complete'));
    if (c.status === 'paused' && (mine || mgr)) a.push(btn(`data-cresume="${c.id}"`, 'Resume'));
    if (live && c.paid && (mgr || (c.my_delegation && c.my_delegation.remaining > 0))) a.push(btn(`data-cspend="${c.id}"`, 'Log spend'));
    if (live && c.paid && mgr && !isSA()) a.push(btn(`data-cdel="${c.id}"`, 'Delegate budget'));
    if (live && c.paid && !mgr) a.push(btn(`data-creqdel="${c.id}"`, 'Request budget'));
    if (c.stage === 'performance_review' && (mine || mgr)) a.push(btn(`data-cperf="${c.id}"`, 'Performance review'));
    if (['completed', 'cancelled', 'rejected'].includes(c.status) && c.stage !== 'performance_review' && c.stage !== 'archived' && (mine || mgr)) a.push(btn(`data-carch="${c.id}"`, 'Archive'));
    if ((mine || mgr) && c.paid && !c.external_campaign_id) a.push(btn(`data-clink="${c.id}"`, 'Link ad platform ID'));
    const money = mgr ? `<td>${inr(c.approved_budget)}</td><td>${inr(c.spent)}</td><td>${(c.delegations || []).filter((x) => x.status === 'active').map((x) => `${esc(x.name)} ${inr(x.delegated)} (${inr(x.remaining)} left)`).join('<br>') || '—'}</td>`
      : `<td>${c.my_delegation ? inr(c.my_delegation.delegated) : '—'}</td><td>${c.my_delegation ? inr(c.my_delegation.spent) : '—'}</td><td>${c.my_delegation ? inr(c.my_delegation.remaining) : '—'}</td>`;
    return `<tr><th scope="row"><b>${esc(c.title)}</b><br><small class="mk-mute">${esc(c.id)}${c.paid ? ' · paid' : ' · organic'}${c.external_campaign_id ? ` · ${esc(c.external_platform)} ${esc(c.external_campaign_id)}` : ''}</small>${c.manager_review_note ? `<br><small>Manager: ${esc(c.manager_review_note)}</small>` : ''}${c.pause_reason ? `<br><small>Paused: ${esc(c.pause_reason)}</small>` : ''}</th>
      <td>${esc(c.channel_label || c.channel)}</td><td>${st(c.stage, c.stage_label)}</td><td>${span(c.start_date, c.end_date)}</td><td>${n(c.leads)}</td>${money}<td class="mk-acts">${a.join(' ') || '<span class="mk-mute">—</span>'}</td></tr>`;
  }
  function bindCampaigns(P, root, rows, m) {
    const R = () => P.render(); const byId = (id) => rows.find((c) => String(c.id) === String(id)) || {};
    wire(root, '[data-csub]', (b) => act(() => call('POST', `${H}/campaigns/${b.dataset.csub}/submit`), 'Submitted for review', R));
    wire(root, '[data-crev]', async (b) => { const c = byId(b.dataset.crev); const v = await ask(`Review: ${c.title}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: c.paid ? [['recommend', 'Recommend budget to the Super Admin'], ['changes', 'Request changes'], ['reject', 'Reject']] : [['approve', 'Approve (organic)'], ['recommend', 'Send to the Super Admin'], ['changes', 'Request changes'], ['reject', 'Reject']] }, { name: 'note', label: 'Note (required for changes / reject)', type: 'textarea' }], 'Save review'); if (v) act(() => call('POST', `${H}/campaigns/${c.id}/review`, v), 'Review saved', R); });
    wire(root, '[data-csa]', async (b) => { const c = byId(b.dataset.csa); const v = await ask(`Budget decision: ${c.title}`, [{ name: 'status', label: 'Decision', type: 'select', required: true, options: [['approved', 'Approve'], ['rejected', 'Reject']] }, { name: 'approved_budget', label: `Approved budget (₹, proposed ${inr(c.budget)})`, type: 'number', value: c.budget || '' }, { name: 'decision_notes', label: 'Note', type: 'textarea' }], 'Decide'); if (v) act(() => call('PATCH', `/marketing/${c.id}/decision`, v), 'Decision saved', R); });
    wire(root, '[data-claunch]', (b) => act(() => call('POST', `/marketing/${b.dataset.claunch}/launch`, {}), 'Campaign launched', R));
    wire(root, '[data-cdone]', async (b) => { const v = await ask('Complete the campaign', [{ name: 'results_notes', label: 'Results', type: 'textarea', required: true, min: 5 }], 'Complete'); if (v) act(() => call('PATCH', `/marketing/${b.dataset.cdone}/complete`, { ...v, notes: v.results_notes }), 'Campaign completed', R); });
    wire(root, '[data-cpause]', async (b) => { const v = await ask('Pause the campaign', [{ name: 'reason', label: 'Why', type: 'textarea', required: true, min: 5 }], 'Pause'); if (v) act(() => call('POST', `${H}/campaigns/${b.dataset.cpause}/pause`, v), 'Paused', R); });
    wire(root, '[data-cresume]', (b) => act(() => call('POST', `${H}/campaigns/${b.dataset.cresume}/resume`, {}), 'Resumed', R));
    wire(root, '[data-cperf]', async (b) => { const v = await ask('Performance review', [{ name: 'note', label: 'What worked, what did not, next steps', type: 'textarea', required: true, min: 5 }], 'Save'); if (v) act(() => call('POST', `${H}/campaigns/${b.dataset.cperf}/review-performance`, v), 'Review saved', R); });
    wire(root, '[data-carch]', (b) => act(() => call('POST', `${H}/campaigns/${b.dataset.carch}/archive`, {}), 'Archived', R));
    wire(root, '[data-clink]', async (b) => { const v = await ask('Link the ad-platform campaign', [{ name: 'external_platform', label: 'Platform', type: 'select', required: true, options: ['Meta Ads', 'Google Ads', 'YouTube', 'LinkedIn'] }, { name: 'external_campaign_id', label: 'Campaign ID on the platform', required: true }], 'Link'); if (v) act(() => call('POST', `${H}/campaigns/${b.dataset.clink}/link`, v), 'Linked', R); });
    wire(root, '[data-cspend]', async (b) => { const c = byId(b.dataset.cspend); const left = c.my_delegation ? ` (you have ${inr(c.my_delegation.remaining)} delegated left)` : ''; const v = await ask(`Log spend: ${c.title}`, [{ name: 'amount', label: `Amount (₹)${left}`, type: 'number', required: true }, { name: 'spend_date', label: 'Date', type: 'date', value: istToday(), required: true }, { name: 'description', label: 'What it was for' }], 'Log spend'); if (v) act(() => call('POST', `/marketing/${c.id}/spend`, v), 'Spend logged', R); });
    wire(root, '[data-cdel]', async (b) => { const c = byId(b.dataset.cdel); const v = await ask(`Delegate budget: ${c.title}`, [{ name: 'user_id', label: 'Executive', type: 'select', required: true, options: execs(m).map((u) => [u.id, u.name]) }, { name: 'amount', label: 'Amount (₹)', type: 'number', required: true }, { name: 'reason', label: 'Reason', required: true, min: 5 }], 'Delegate'); if (v) act(() => call('POST', `${H}/delegations`, { ...v, campaign_id: c.id }), 'Budget delegated', R); });
    wire(root, '[data-creqdel]', async (b) => { const c = byId(b.dataset.creqdel); const v = await ask(`Request advertising budget: ${c.title}`, [{ name: 'amount', label: 'Amount (₹)', type: 'number', required: true }, { name: 'reason', label: 'Why you need it', type: 'textarea', required: true, min: 5 }], 'Send request'); if (v) act(() => call('POST', `${H}/delegations/request`, { ...v, campaign_id: c.id }), 'Request sent to the Marketing Manager', R); });
    const nc = root.querySelector('[data-newc]');
    if (nc) nc.onclick = async () => {
      const v = await ask('New campaign', [{ name: 'title', label: 'Campaign name', required: true }, { name: 'channel', label: 'Channel', type: 'select', required: true, options: m.my_channels.map((k) => [k, m.channels[k].label]) },
        { name: 'campaign_type', label: 'Objective type', type: 'select', required: true, value: 'lead_generation', options: m.campaign_types.map((t) => [t, t.replace(/_/g, ' ')]) }, { name: 'objective', label: 'Objective', type: 'textarea' },
        { name: 'target_product', label: 'Product' }, { name: 'target_audience', label: 'Audience / industry' }, { name: 'geography', label: 'Geography' }, { name: 'start_date', label: 'Start', type: 'date' }, { name: 'end_date', label: 'End', type: 'date' },
        { name: 'budget', label: 'Proposed advertising budget (₹, leave empty for organic)', type: 'number' }, { name: 'expected_leads', label: 'Expected enquiries', type: 'number' }, { name: 'landing_page_url', label: 'Landing page link' },
        { name: 'submit', label: 'Save as', type: 'select', required: true, value: 'false', options: [['false', 'Draft'], ['true', 'Submit for review now']] }], 'Save');
      if (v) act(() => call('POST', `${H}/campaigns`, { ...v, submit: v.submit === 'true' }), 'Campaign saved', R);
    };
  }

  /* ------------------------------------------------------------------ Content (manager approvals) & My Tasks */
  const CT_TABS = { review: 'To review', all: 'All', draft: 'Drafts', rejected: 'Changes requested', approved: 'Approved', scheduled: 'Scheduled', published: 'Published', publish_failed: 'Failed' };
  async function paneContent(P, root) {
    const m = await meta(); const tab = P.st.ktab || 'review'; const f = P.st.f;
    const d = await api(`${H}/content?${qs({ channel: f.channel, q: f.q })}`);
    const all = d.rows || []; const counts = {}; Object.keys(CT_TABS).forEach((k) => { counts[k] = k === 'all' ? all.length : k === 'review' ? all.filter((r) => r.to_review).length : all.filter((r) => r.status === k).length; });
    const rows = tab === 'all' ? all : tab === 'review' ? all.filter((r) => r.to_review) : all.filter((r) => r.status === tab);
    root.innerHTML = `${tabs(CT_TABS, counts, tab, 'ktab')}${filterBar(P, [chanField(P, m, false), field('Search', `<input name="q" value="${esc(f.q || '')}">`)])}
      <div class="mk-bar"><span class="mk-mute">Draft → Assigned → In progress → Submitted → Changes requested / Approved → Scheduled → Published → Performance review → Archived. Nobody approves their own work.</span>${btn('data-brief', '+ Assign content brief', 'btn-primary')}</div>
      ${contentTable(rows, true)}`;
    wire(root, '[data-ktab]', (b) => { P.st.ktab = b.dataset.ktab; P.render(); });
    bindBar(P, root, ['channel', 'q']); bindContent(P, root, all, m);
    root.querySelector('[data-brief]').onclick = () => newBrief(P, m, true);
  }
  function contentTable(rows, mgr) {
    if (!rows.length) return empty('Nothing here.');
    return table(['Content', 'Channel / type', 'Owner', 'Planned', 'Status', 'Version', 'Actions'], rows.map((c) => {
      const mine = Number(c.owner_id) === uid(); const a = [];
      if (c.to_review) a.push(btn(`data-kok="${c.id}"`, 'Approve', 'btn-primary'), btn(`data-kno="${c.id}"`, 'Request changes'));
      if (mine && ['draft', 'rejected'].includes(c.status)) a.push(btn(`data-kstart="${c.id}"`, 'Start'), btn(`data-kup="${c.id}"`, 'Upload creative'), btn(`data-ksub="${c.id}"`, c.needs_approval ? 'Submit for review' : 'Submit'));
      if (mine && c.status === 'draft' && !c.needs_approval) a.push(btn(`data-kpub="${c.id}"`, 'Publish'));
      if ((mine || mgr) && c.status === 'approved') a.push(btn(`data-ksch="${c.id}"`, 'Schedule'));
      if ((mine || mgr) && ['approved', 'scheduled', 'publish_failed'].includes(c.status)) a.push(btn(`data-kpub="${c.id}"`, 'Mark published'), btn(`data-kresch="${c.id}"`, 'Reschedule'));
      if ((mine || mgr) && ['approved', 'scheduled'].includes(c.status)) a.push(btn(`data-kfail="${c.id}"`, 'Publishing failed'));
      if ((mine || mgr) && ['approved', 'scheduled', 'published', 'publish_failed'].includes(c.status)) a.push(btn(`data-krev="${c.id}"`, 'Revise'));
      if ((mine || mgr) && c.status === 'published' && !c.performance_reviewed_at) a.push(btn(`data-kperf="${c.id}"`, 'Performance review'));
      if ((mine || mgr) && ['published', 'publish_failed', 'rejected'].includes(c.status)) a.push(btn(`data-karch="${c.id}"`, 'Archive'));
      if (mgr && !['published', 'archived'].includes(c.status)) a.push(btn(`data-kreassign="${c.id}"`, 'Reassign'));
      a.push(btn(`data-khist="${c.id}"`, 'History'));
      return `<tr><th scope="row"><b>${esc(c.title)}</b>${c.campaign ? `<br><small class="mk-mute">${esc(c.campaign)}</small>` : ''}${c.review_comments ? `<br><small>Reviewer: ${esc(c.review_comments)}</small>` : ''}${c.publish_failed_reason ? `<br><small class="mk-bad">Failed: ${esc(c.publish_failed_reason)}</small>` : ''}${c.published_url ? `<br><a href="${esc(c.published_url)}" target="_blank" rel="noopener">Live link</a>` : ''}</th>
        <td>${esc(c.channel)}<br><small class="mk-mute">${esc(String(c.content_type).replace(/_/g, ' '))}${c.needs_approval ? '' : ' · no approval needed'}</small></td><td>${dash(c.owner)}</td><td>${dt(c.scheduled_at)}${c.delayed ? ' ' + pill('Delayed', 'red') : ''}</td><td>${st(c.status, c.status_label)}${c.publish_mode ? `<br><small class="mk-mute">${esc(c.publish_mode)}</small>` : ''}</td><td>v${n(c.version)}</td><td class="mk-acts">${a.join(' ')}</td></tr>`;
    }));
  }
  function bindContent(P, root, rows, m) {
    const R = () => P.render(); const byId = (id) => rows.find((c) => String(c.id) === String(id)) || {};
    wire(root, '[data-kok]', (b) => act(() => call('POST', `/marketing/calendar/${b.dataset.kok}/review`, { decision: 'approved' }), 'Approved', R));
    wire(root, '[data-kno]', async (b) => { const v = await ask('Request changes', [{ name: 'comments', label: 'What should change', type: 'textarea', required: true, min: 4 }], 'Send back'); if (v) act(() => call('POST', `/marketing/calendar/${b.dataset.kno}/review`, { decision: 'rejected', comments: v.comments }), 'Sent back for changes', R); });
    wire(root, '[data-kstart]', (b) => act(() => call('POST', `${H}/content/${b.dataset.kstart}/start`, {}), 'Work started', R));
    wire(root, '[data-ksub]', (b) => act(() => call('POST', `/marketing/calendar/${b.dataset.ksub}/submit`, {}), 'Submitted for review', R));
    wire(root, '[data-ksch]', async (b) => { const c = byId(b.dataset.ksch); const v = await ask('Schedule publishing', [{ name: 'scheduled_at', label: 'Publish date and time', type: 'datetime-local', value: String(c.scheduled_at || '').slice(0, 16), required: true }], 'Schedule'); if (v) act(() => call('POST', `${H}/content/${c.id}/schedule`, v), 'Scheduled (not yet published)', R); });
    wire(root, '[data-kresch]', async (b) => { const v = await ask('Reschedule', [{ name: 'scheduled_at', label: 'New date and time', type: 'datetime-local', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, min: 5 }], 'Reschedule'); if (v) act(() => call('POST', `${H}/content/${b.dataset.kresch}/reschedule`, v), 'Rescheduled', R); });
    wire(root, '[data-kpub]', async (b) => { const v = await ask('Record publishing (manual)', [{ name: 'published_url', label: 'Live link', required: true }, { name: 'evidence_url', label: 'Evidence link (screenshot / post)' }], 'Mark published'); if (v) act(() => call('POST', `/marketing/calendar/${b.dataset.kpub}/publish`, v), 'Recorded as published', R); });
    wire(root, '[data-kfail]', async (b) => { const v = await ask('Publishing failed', [{ name: 'reason', label: 'What went wrong', type: 'textarea', required: true, min: 5 }], 'Record failure'); if (v) act(() => call('POST', `${H}/content/${b.dataset.kfail}/failed`, v), 'Failure recorded', R); });
    wire(root, '[data-krev]', async (b) => { const v = await ask('Start a revision (needs approval again)', [{ name: 'reason', label: 'What changes', type: 'textarea', required: true, min: 5 }], 'Start revision'); if (v) act(() => call('POST', `${H}/content/${b.dataset.krev}/revise`, v), 'New version started', R); });
    wire(root, '[data-kperf]', async (b) => { const v = await ask('Performance review', [{ name: 'reason', label: 'Results and learning', type: 'textarea', required: true, min: 5 }], 'Save'); if (v) act(() => call('POST', `${H}/content/${b.dataset.kperf}/performance`, v), 'Review saved', R); });
    wire(root, '[data-karch]', (b) => act(() => call('POST', `${H}/content/${b.dataset.karch}/archive`, {}), 'Archived', R));
    wire(root, '[data-kreassign]', async (b) => { const v = await ask('Reassign', [{ name: 'owner_id', label: 'New owner', type: 'select', required: true, options: (m.team || []).map((u) => [u.id, u.name]) }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, min: 5 }], 'Reassign'); if (v) act(() => call('POST', `${H}/tasks/content/${b.dataset.kreassign}/reassign`, v), 'Reassigned', R); });
    wire(root, '[data-kup]', (b) => uploadAsset(P, { content_id: b.dataset.kup, library: 'content' }));
    wire(root, '[data-khist]', async (b) => {
      try { const h = await api(`${H}/content/${b.dataset.khist}/history`); const items = (h.events || []).map((x) => `<li>${esc(String(x.action || '').replace(/^marketing_content_/, '').replace(/_/g, ' '))} <small class="mk-mute">${esc(x.actor || '')} · ${fmtMs(x.created_at)}</small></li>`).join('');
        const vers = (h.versions || []).map((x) => `<li>Version ${n(x.version)} (was ${esc(String(x.status_before || '').replace(/_/g, ' '))}): ${esc(x.reason || '')} <small class="mk-mute">${esc(x.by || '')} · ${fmtMs(x.at)}</small></li>`).join('');
        info(`History · version ${n(h.version)}`, `${vers ? `<h4>Earlier versions</h4><ul class="mk-list">${vers}</ul>` : ''}<h4>Actions</h4>${items ? `<ul class="mk-list">${items}</ul>` : empty('No actions yet.')}`); } catch (e) { say(errText(e), true); }
    });
  }
  async function newBrief(P, m, assign) {
    const owners = assign ? (m.team || []).map((u) => [u.id, u.name]) : [[uid(), 'Me']];
    const v = await ask(assign ? 'Assign a content brief' : 'New content draft', [{ name: 'title', label: 'Title', required: true }, { name: 'channel', label: 'Channel', type: 'select', required: true, options: (assign ? CH_KEYS : m.my_channels).map((k) => [k, m.channels[k].label]) },
      { name: 'content_type', label: 'Content type', type: 'select', required: true, value: 'post', options: m.content_types.map((t) => [t, t.replace(/_/g, ' ')]) }, ...(assign ? [{ name: 'owner_id', label: 'Assign to', type: 'select', required: true, options: owners }] : [{ name: 'reviewer_id', label: 'Reviewer', type: 'select', options: managers(m).map((u) => [u.id, u.name]) }]),
      { name: 'scheduled_at', label: 'Planned publish date and time', type: 'datetime-local', required: true }, { name: 'due_date', label: 'Work due', type: 'date' }, { name: 'priority', label: 'Priority', type: 'select', value: 'medium', options: ['low', 'medium', 'high', 'urgent'] },
      { name: 'objective', label: 'Objective' }, { name: 'audience', label: 'Audience' }, { name: 'language', label: 'Language' }, { name: 'product', label: 'Product' }, { name: 'instructions', label: 'Instructions', type: 'textarea' }, { name: 'reference_url', label: 'Reference link' }], assign ? 'Assign' : 'Create draft');
    if (v) act(() => call('POST', `${H}/content`, v), assign ? 'Brief assigned' : 'Draft created', () => P.render());
  }
  const TK_TABS = { today: 'Today', upcoming: 'Upcoming', overdue: 'Overdue', submitted: 'Submitted', changes: 'Changes requested', completed: 'Completed', all: 'All' };
  async function paneTasks(P, root) {
    const m = await meta(); const tab = P.st.ttab || 'today'; const mgr = isMgr();
    const d = await api(`${H}/tasks?${qs({ tab, channel: P.st.f.channel, q: P.st.f.q, mine: mgr ? P.st.f.mine : '' })}`);
    const content = await api(`${H}/content`); const cById = new Map((content.rows || []).map((c) => [c.id, c]));
    root.innerHTML = `${tabs(TK_TABS, d.counts, tab, 'ttab')}${filterBar(P, [chanField(P, m, !mgr), field('Search', `<input name="q" value="${esc(P.st.f.q || '')}">`), mgr ? field('Show', `<select name="mine">${opt([['1', 'Only mine']], P.st.f.mine, 'Whole team')}</select>`) : ''])}
      <div class="mk-bar"><span class="mk-mute">${mgr ? 'All marketing work: content, plan tasks and channel work. Reassigning needs a reason.' : 'Your content, plan tasks and channel work. Submit work for review; nothing that needs approval goes live before it is approved.'}</span>${btn('data-ndraft', mgr ? '+ Assign content brief' : '+ New content draft', 'btn-primary')}</div>
      ${d.rows.length ? table(['Task', 'Kind', 'Channel', 'Due', 'Status', ...(mgr ? ['Owner'] : []), 'Actions'], d.rows.map((t) => {
        const a = []; const c = t.kind === 'content' ? cById.get(t.id) : null;
        if (c) { const mine = Number(c.owner_id) === uid(); if (mine && ['draft', 'rejected'].includes(c.status)) a.push(btn(`data-kstart="${c.id}"`, 'Start'), btn(`data-kup="${c.id}"`, 'Upload creative'), btn(`data-ksub="${c.id}"`, 'Submit for review')); if (c.to_review) a.push(btn(`data-kok="${c.id}"`, 'Approve', 'btn-primary'), btn(`data-kno="${c.id}"`, 'Request changes')); if ((mine || mgr) && c.status === 'approved') a.push(btn(`data-ksch="${c.id}"`, 'Schedule')); if ((mine || mgr) && ['approved', 'scheduled', 'publish_failed'].includes(c.status)) a.push(btn(`data-kpub="${c.id}"`, 'Mark published')); }
        if (t.kind === 'work' && !t.done && (Number(t.owner_id) === uid() || mgr)) a.push(btn(`data-wst="${t.id}"`, 'Update status'));
        if (t.kind === 'channel') a.push(btn(`data-wch="${t.channel_key}"`, 'Open channel'));
        if (mgr && !t.done) a.push(btn(`data-wre="${t.kind}:${t.id}"`, 'Reassign'));
        return `<tr><th scope="row">${esc(t.title)}${t.review_comments ? `<br><small>Reviewer: ${esc(t.review_comments)}</small>` : ''}</th><td>${esc(t.kind === 'work' ? 'Plan task' : t.kind === 'channel' ? 'Channel work' : 'Content')}<br><small class="mk-mute">${esc(String(t.type || '').replace(/_/g, ' '))}</small></td><td>${dash(t.channel)}</td><td>${fmtDay(t.due)}${t.overdue ? ' ' + pill('Overdue', 'red') : ''}</td><td>${st(t.status, t.status_label)}</td>${mgr ? `<td>${dash(t.owner)}</td>` : ''}<td class="mk-acts">${a.join(' ')}</td></tr>`;
      })) : empty('Nothing in this list.')}`;
    wire(root, '[data-ttab]', (b) => { P.st.ttab = b.dataset.ttab; P.render(); });
    bindBar(P, root, ['channel', 'q', 'mine']); bindContent(P, root, content.rows || [], m);
    root.querySelector('[data-ndraft]').onclick = () => newBrief(P, m, mgr);
    wire(root, '[data-wch]', (b) => { P.st.chan = b.dataset.wch; P.open('channels'); });
    wire(root, '[data-wst]', async (b) => { const v = await ask('Update the task', [{ name: 'status', label: 'Status', type: 'select', required: true, options: [['in_progress', 'In progress'], ['in_review', 'Submitted for review'], ['done', 'Done'], ['blocked', 'Blocked']] }, { name: 'evidence_url', label: 'Evidence link (needed for done)' }], 'Save'); if (v) act(() => call('PATCH', `/marketing-panel/work-items/${b.dataset.wst}`, v), 'Task updated', () => P.render()); });
    wire(root, '[data-wre]', async (b) => { const [kind, id] = b.dataset.wre.split(':'); const v = await ask('Reassign', [{ name: 'owner_id', label: 'New owner', type: 'select', required: true, options: (m.team || []).map((u) => [u.id, u.name]) }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, min: 5 }], 'Reassign'); if (v) act(() => call('POST', `${H}/tasks/${kind}/${id}/reassign`, v), 'Reassigned', () => P.render()); });
  }

  /* ------------------------------------------------------------------ Calendar */
  async function paneCalendar(P, root) {
    const m = await meta(); const mgr = isMgr();
    const base = P.st.calMonth || istToday().slice(0, 7);
    const first = `${base}-01`; const start = new Date(`${first}T00:00:00Z`); const dow = (start.getUTCDay() + 6) % 7;
    const gridStart = new Date(start.getTime() - dow * 86400000).toISOString().slice(0, 10);
    const gridEnd = new Date(start.getTime() + (41 - dow) * 86400000).toISOString().slice(0, 10);
    const d = await api(`${H}/calendar?${qs({ from: gridStart, to: gridEnd, channel: P.st.f.channel, status: P.st.f.kstatus })}`);
    const byDay = {}; (d.events || []).forEach((e) => { (byDay[e.date] = byDay[e.date] || []).push(e); });
    const shift = (k) => { const x = new Date(Date.UTC(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1 + k, 1)); return x.toISOString().slice(0, 7); };
    const cells = []; for (let i = 0; i < 42; i++) { const day = new Date(Date.parse(`${gridStart}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10); const ev = byDay[day] || [];
      cells.push(`<div class="mk-cal-d${day.slice(0, 7) !== base ? ' mk-cal-out' : ''}${day === istToday() ? ' mk-cal-today' : ''}"><span class="mk-cal-n">${Number(day.slice(8))}</span>${ev.slice(0, 4).map((e) => `<span class="mk-ev mk-ev-${esc(e.kind)}${e.delayed ? ' mk-ev-late' : ''}" title="${esc(`${e.title} · ${e.label || ''}${e.owner ? ' · ' + e.owner : ''}`)}">${e.time ? esc(e.time) + ' ' : ''}${esc(e.title)}</span>`).join('')}${ev.length > 4 ? `<small>+${ev.length - 4} more</small>` : ''}</div>`); }
    root.innerHTML = `${filterBar(P, [chanField(P, m, !mgr), field('Content status', `<select name="kstatus">${opt(Object.entries(m.content_status), P.st.f.kstatus, 'Everything')}</select>`)])}
      <div class="mk-bar">${btn('data-prev', '‹')} <b>${new Date(`${first}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b> ${btn('data-next', '›')} ${btn('data-today', 'This month')}
        <span class="mk-legend"><span class="mk-ev mk-ev-content">Content</span><span class="mk-ev mk-ev-campaign_start">Campaign start</span><span class="mk-ev mk-ev-campaign_end">Campaign end</span><span class="mk-ev mk-ev-task">Task due</span><span class="mk-ev mk-ev-late">Delayed</span></span></div>
      <div class="mk-cal" role="grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<div class="mk-cal-h">${x}</div>`).join('')}${cells.join('')}</div>`;
    bindBar(P, root, ['channel', 'kstatus']);
    root.querySelector('[data-prev]').onclick = () => { P.st.calMonth = shift(-1); P.render(); };
    root.querySelector('[data-next]').onclick = () => { P.st.calMonth = shift(1); P.render(); };
    root.querySelector('[data-today]').onclick = () => { P.st.calMonth = null; P.render(); };
  }

  /* ------------------------------------------------------------------ Channels */
  async function paneChannels(P, root) {
    const m = await meta(); const mgr = isMgr();
    const allowed = mgr ? CH_KEYS : m.my_channels;
    const ch = allowed.includes(P.st.chan) ? P.st.chan : allowed[0];
    if (!ch) { root.innerHTML = empty('No channel responsibility is assigned to you yet. The Super Admin assigns responsibilities.'); return; }
    P.st.chan = ch;
    const [s, recs] = await Promise.all([api(`${H}/channels/${ch}?${qs({ from: P.st.f.from, to: P.st.f.to })}`), api(`${H}/channels/${ch}/records?${qs({ type: P.st.f.rtype, status: P.st.f.rstatus, page: P.st.page })}`)]);
    const LBL = { ctr_pct: 'CTR', cpc: 'Cost per click', cpm: 'Cost per 1,000 impressions', cpl: 'Cost per enquiry', cpql: 'Cost per qualified enquiry', cpa: 'Cost per order', roas: 'ROAS', conversion_rate_pct: 'Conversion rate', engagement_rate_pct: 'Engagement rate' };
    const derived = Object.entries(s.derived || {}).map(([k, v]) => `<div class="mk-kpi"><span>${esc(LBL[k] || k)}</span><b>${v == null ? '—' : /pct/.test(k) ? pct(v) : k === 'roas' ? `${v}×` : inr(v)}</b></div>`).join('');
    const totals = (s.metric_defs || []).map((d) => `<div class="mk-kpi"><span>${esc(d.label)}</span><b>${s.totals[d.key] == null ? '<small>Unavailable</small>' : d.financial ? inr(s.totals[d.key]) : n(s.totals[d.key])}</b></div>`).join('');
    const crm = `<div class="mk-kpi"><span>CRM enquiries</span><b>${n(s.crm.leads)}</b></div><div class="mk-kpi"><span>Qualified</span><b>${n(s.crm.qualified)}</b></div><div class="mk-kpi"><span>Quotations</span><b>${n(s.crm.quotations)}</b></div><div class="mk-kpi"><span>Confirmed orders</span><b>${n(s.crm.orders)}</b></div>${mgr ? `<div class="mk-kpi"><span>Order value</span><b>${inr(s.crm.order_value)}</b></div>` : ''}`;
    const types = s.record_types || {};
    const src = s.data_source || {};
    const recRows = (recs.rows || []).map((r) => {
      const def = types[r.record_type] || { fields: [] }; const a = [];
      const own = Number(r.owner_id) === uid();
      if (def.pipeline && r.stage !== 'tracking' && (own || mgr)) a.push(btn(`data-radv="${r.id}"`, r.stage === 'approval' ? 'Approve → publishing' : r.stage === 'publishing' ? 'Published → tracking' : 'Next stage', r.stage === 'approval' ? 'btn-primary' : 'btn-ghost'));
      if (def.approval && r.status === 'awaiting_approval' && mgr && !own) a.push(btn(`data-rok="${r.id}"`, 'Approve', 'btn-primary'), btn(`data-rno="${r.id}"`, 'Reject'));
      if (!def.pipeline && !['done', 'cancelled', 'rejected'].includes(r.status) && (own || mgr)) a.push(btn(`data-redit="${r.id}"`, 'Update'));
      a.push(btn(`data-rhist="${r.id}"`, 'History'));
      const facts = def.fields.filter((f) => r.data[f.key] != null && r.data[f.key] !== '').slice(0, 4).map((f) => `${esc(f.label)}: ${f.financial ? inr(r.data[f.key]) : esc(r.data[f.key])}`).join(' · ');
      return `<tr><th scope="row"><b>${esc(r.title)}</b><br><small class="mk-mute">${esc(r.type_label)}${r.external_id ? ` · ${esc(r.external_id)}` : ''}${r.page_url ? ` · <a href="${esc(r.page_url)}" target="_blank" rel="noopener">link</a>` : ''}</small>${facts ? `<br><small>${facts}</small>` : ''}</th>
        <td>${r.stage ? st(r.stage === 'tracking' ? 'done' : 'in_progress', r.stage_label) : st(r.status)}</td><td>${dash(r.owner)}</td><td>${fmtDay(r.due_date)}${r.overdue ? ' ' + pill('Overdue', 'red') : ''}</td><td class="mk-acts">${a.join(' ')}</td></tr>`;
    });
    root.innerHTML = `<div class="tp-tabs mk-ch-tabs" role="tablist">${CH_KEYS.map((k) => `<button type="button" role="tab" class="tp-tab${k === ch ? ' on' : ''}" data-chan="${k}" ${allowed.includes(k) ? '' : 'disabled title="Not in your responsibilities"'}>${esc(m.channels[k].label)}</button>`).join('')}</div>
      ${filterBar(P, [...dateFields(P), field('Work type', `<select name="rtype">${opt(Object.entries(types).map(([k, v]) => [k, v.label]), P.st.f.rtype, 'All work')}</select>`), field('Status', `<select name="rstatus">${opt([['overdue', 'Overdue'], ['planned', 'Planned'], ['in_progress', 'In progress'], ['awaiting_approval', 'Awaiting approval'], ['done', 'Done']], P.st.f.rstatus, 'Any')}</select>`)])}
      <div class="mk-grid2">${box(`${s.label}: platform figures (${fmtDay(s.from)} – ${fmtDay(s.to)})`, `<div class="mk-kpis">${totals}</div>${derived ? `<div class="mk-kpis">${derived}</div>` : ''}`, btn('data-metrics', '+ Enter figures') + (mgr ? btn('data-import', 'Import CSV') : ''))}
        ${box('CRM results (from the central intake)', `<div class="mk-kpis">${crm}</div><p class="mk-mute">Source of each figure: ${(src.sources || []).map((x) => `${esc(x.source)} (${n(x.n)})`).join(', ') || 'none yet'} · last update ${src.last_updated_at ? fmtMs(src.last_updated_at) : 'never'}${src.freshness_days != null && src.freshness_days > 2 ? ` ${pill(`${src.freshness_days} days old`, 'amber')}` : ''}</p>
          <p class="mk-mute">Data connections: ${(s.providers || []).map((p) => `${esc(p.label)} ${st(p.status === 'connected_verified' ? 'active' : p.status === 'not_configured' ? 'draft' : 'pending', p.status_label)}`).join(' ') || '—'}</p>`)}</div>
      ${box(`${s.label} work`, `${recRows.length ? table(['Work', 'Status / stage', 'Owner', 'Due', 'Actions'], recRows) : empty('No work recorded for this channel yet.')}${pager(recs)}`, Object.entries(types).map(([k, v]) => btn(`data-rnew="${k}"`, `+ ${esc(v.label)}`)).join(' '))}
      <div class="mk-grid2">${box('Plan tasks on this channel', `<p class="mk-mute">${n(s.tasks.open)} open · ${n(s.tasks.done)} done · ${n(s.tasks.overdue)} overdue</p>${(s.tasks.items || []).length ? `<ul class="mk-list">${s.tasks.items.map((w) => `<li>${st(w.status)} ${esc(w.title)} <small class="mk-mute">due ${fmtDay(w.due_date)}${w.owner ? ' · ' + esc(w.owner) : ''}</small></li>`).join('')}</ul>` : ''}`)}
        ${box('Recommendations & optimisation', (s.optimisations || []).length ? `<ul class="mk-list">${s.optimisations.map((o) => `<li>${st(o.approval_status || o.status)} <b>${esc(o.title)}</b> <small class="mk-mute">${esc(o.expected_outcome || '')}</small></li>`).join('')}</ul>` : empty('No open recommendations for this channel.'))}</div>
      ${(s.trend || []).length ? box('Daily trend', columns(s.trend, 'date', (s.metric_defs.find((d) => d.key === 'clicks') || s.metric_defs[0] || {}).key || 'clicks')) : ''}`;
    wire(root, '[data-chan]', (b) => { P.st.chan = b.dataset.chan; P.st.page = 1; delete P.st.f.rtype; P.render(); });
    bindBar(P, root, ['from', 'to', 'rtype', 'rstatus']);
    const R = () => P.render();
    wire(root, '[data-rnew]', async (b) => { const def = types[b.dataset.rnew]; const v = await ask(`New: ${def.label}`, [{ name: 'title', label: 'Title', required: true }, ...def.fields.map(fieldOf), { name: 'due_date', label: 'Due', type: 'date' }, ...(mgr ? [{ name: 'owner_id', label: 'Owner', type: 'select', options: (m.team || []).map((u) => [u.id, u.name]) }] : [])], 'Save'); if (v) act(() => call('POST', `${H}/channels/${ch}/records`, { ...v, record_type: b.dataset.rnew }), 'Saved', R); });
    wire(root, '[data-redit]', async (b) => { const r = recs.rows.find((x) => x.id === b.dataset.redit); const def = types[r.record_type]; const v = await ask(`Update: ${r.title}`, [{ name: 'status', label: 'Status', type: 'select', required: true, value: r.status, options: [['planned', 'Planned'], ['in_progress', 'In progress'], ...(def.approval ? [['awaiting_approval', 'Submit for approval']] : []), ['done', 'Done'], ['cancelled', 'Cancelled']] }, ...def.fields.map((f) => ({ ...fieldOf(f), value: f.column ? r[f.column] || '' : r.data[f.key] == null ? '' : r.data[f.key] })), { name: 'evidence_url', label: def.evidence ? 'Evidence link (needed for done)' : 'Evidence link', value: r.evidence_url || '' }], 'Save'); if (v) act(() => call('PATCH', `${H}/records/${r.id}`, v), 'Updated', R); });
    wire(root, '[data-radv]', async (b) => { const r = recs.rows.find((x) => x.id === b.dataset.radv); let body = {}; if (r.stage === 'publishing') { const v = await ask('Published video', [{ name: 'page_url', label: 'Published video link', required: true }], 'Save'); if (!v) return; body = v; } act(() => call('POST', `${H}/records/${r.id}/advance`, body), 'Moved on', R); });
    wire(root, '[data-rok]', (b) => act(() => call('POST', `${H}/records/${b.dataset.rok}/decide`, { decision: 'approved' }), 'Approved', R));
    wire(root, '[data-rno]', async (b) => { const v = await ask('Reject the change', [{ name: 'note', label: 'Reason', type: 'textarea', required: true, min: 4 }], 'Reject'); if (v) act(() => call('POST', `${H}/records/${b.dataset.rno}/decide`, { decision: 'rejected', note: v.note }), 'Rejected', R); });
    wire(root, '[data-rhist]', async (b) => { try { const h = await api(`${H}/records/${b.dataset.rhist}/history`); const list = Array.isArray(h) ? h : (h.rows || []); info('History', list.length ? `<ul class="mk-list">${list.map((x) => `<li>${esc(String(x.action || '').replace(/^marketing_/, '').replace(/_/g, ' '))} <small class="mk-mute">${esc(x.actor || '')} · ${fmtMs(x.created_at)}</small></li>`).join('')}</ul>` : empty('No history yet.')); } catch (e) { say(errText(e), true); } });
    const mb = root.querySelector('[data-metrics]');
    if (mb) mb.onclick = async () => { const v = await ask(`Enter ${s.label} figures`, [{ name: 'metric_date', label: 'Date', type: 'date', value: istToday(), required: true }, ...(s.metric_defs || []).map((d) => ({ name: d.key, label: d.label, type: 'number' }))], 'Save figures'); if (v) { const metrics = {}; (s.metric_defs || []).forEach((d) => { if (v[d.key] !== '') metrics[d.key] = v[d.key]; }); act(() => call('POST', `${H}/channels/${ch}/metrics`, { metric_date: v.metric_date, metrics }), 'Figures saved (source: manual)', R); } };
    const ib = root.querySelector('[data-import]');
    if (ib) ib.onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,text/csv'; inp.onchange = async () => { const file = inp.files[0]; if (!file) return; const text = await file.text(); const lines = text.split(/\r?\n/).filter((l) => l.trim()); const head = lines.shift().split(',').map((h) => h.trim().toLowerCase().replace(/\s+/g, '_')); const rows = lines.map((l) => { const c = l.split(','); const o = {}; head.forEach((h, i) => { o[h] = (c[i] || '').trim(); }); if (!o.metric_date && o.date) o.metric_date = o.date; return o; }); act(() => call('POST', `${H}/channels/${ch}/import`, { rows, file_name: file.name }), null, (r) => { say(`Imported: ${n(r.inserted)} new, ${n(r.updated)} updated, ${n(r.skipped || 0)} skipped`); R(); }); }; inp.click(); };
  }
  function fieldOf(f) {
    const label = f.label + (f.required ? '' : '');
    if (f.type === 'select') return { name: f.key, label, type: 'select', required: !!f.required, options: f.options };
    if (f.type === 'textarea') return { name: f.key, label, type: 'textarea', required: !!f.required };
    return { name: f.key, label, type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', required: !!f.required };
  }

  /* ------------------------------------------------------------------ Publishing & CRM */
  async function panePublishing(P, root) {
    const m = await meta(); const d = await api(`${H}/publishing?${qs({ channel: P.st.f.channel })}`); const mgr = isMgr();
    const all = [...d.approved, ...d.scheduled, ...d.failed, ...d.awaiting_approval, ...d.published];
    const sec = (title, rows) => box(`${title} (${n(rows.length)})`, contentTable(rows, mgr));
    root.innerHTML = `${filterBar(P, [chanField(P, m, !mgr)])}<p class="mk-mute">${esc(d.rule)}</p>
      ${sec('Approved — ready to schedule or publish', d.approved)}${sec('Scheduled (not yet published)', d.scheduled)}${sec('Publishing failed', d.failed)}${sec('Waiting for approval', d.awaiting_approval)}${sec('Published in the last 30 days', d.published)}
      ${box('CRM connection', `<p class="mk-mute">Every enquiry from these posts and ads enters the central CRM intake: validation, duplicate check, location check and automatic Sales Engineer assignment. Marketing does not assign enquiries. Track them in ${esc(P.key === 'mkm' ? 'Leads & Sales Attribution' : 'Leads & Enquiries')}.</p>${btn('data-go="leads"', 'Open enquiries')}`)}`;
    bindBar(P, root, ['channel']); bindContent(P, root, all, m); goWire(P, root);
  }

  /* ------------------------------------------------------------------ Leads */
  async function paneLeads(P, root) {
    const m = await meta(); const mgr = isMgr(); const tab = P.st.ltab || 'monitor';
    const head = tabs({ monitor: 'Enquiry monitor', submit: 'Submit an enquiry', utm: 'Tracking links (UTM)', feedback: 'Lead quality feedback' }, null, tab, 'ltab');
    if (tab === 'submit') {
      const camps = await api(`${H}/campaigns`);
      root.innerHTML = `${head}${box('Submit a genuine enquiry into the central intake', `<p class="mk-mute">For enquiries collected at events, from social messages or call-back requests. The CRM validates it, checks duplicates and location, and assigns a Sales Engineer automatically. Marketing does not choose the Sales Engineer.</p>
        <form class="mk-form" data-lsub>${field('Collected at *', `<select name="source" required>${opt(m.submit_sources, '', 'Choose…')}</select>`)}${field('Customer name *', '<input name="name" required>')}${field('Company', '<input name="company">')}${field('Phone', '<input name="phone" inputmode="tel">')}${field('E-mail', '<input name="email" type="email">')}
        ${field('Product of interest *', '<input name="product" required>')}${field('State', '<input name="state">')}${field('City', '<input name="city">')}${field('PIN code', '<input name="pincode" inputmode="numeric">')}${field('Campaign', `<select name="campaign_id">${opt((camps.rows || []).map((c) => [c.id, c.title]), '', 'None')}</select>`)}${field('Notes', '<textarea name="notes" rows="2"></textarea>')}
        <div><button type="submit" class="btn btn-primary btn-sm">Submit to the CRM</button></div></form><div data-lres></div>`)}`;
      root.querySelector('[data-lsub]').onsubmit = (e) => { e.preventDefault(); const v = {}; new FormData(e.target).forEach((x, k) => { v[k] = String(x).trim(); }); act(() => call('POST', `${H}/leads`, v), null, (r) => { root.querySelector('[data-lres]').innerHTML = `<div class="prod-status ${r.created ? 'prod-status-ok' : 'prod-status-warn'}">${esc(r.message)} ${r.lead_id ? `(${esc(r.lead_id)})` : ''}${r.assigned_to ? ` · ${esc(r.assigned_to)}` : ''}</div>`; if (r.created) e.target.reset(); }); };
    } else if (tab === 'utm') {
      const [u, camps] = await Promise.all([api(`${H}/utm`), api(`${H}/campaigns`)]);
      root.innerHTML = `${head}${box('Build a tracking link', `<form class="mk-form" data-utm>${field('Landing page *', '<input name="url" required placeholder="https://…">')}${field('Source *', '<input name="utm_source" required placeholder="facebook / google / linkedin">')}${field('Medium *', '<input name="utm_medium" required placeholder="paid_social / cpc / email">')}${field('Campaign *', '<input name="utm_campaign" required>')}${field('Content', '<input name="utm_content">')}${field('Term', '<input name="utm_term">')}${field('CRM campaign', `<select name="campaign_id">${opt((camps.rows || []).map((c) => [c.id, c.title]), '', 'None')}</select>`)}<div><button type="submit" class="btn btn-primary btn-sm">Create link</button></div></form>`)}
        ${box('Saved links', (u.rows || []).length ? table(['Link', 'Campaign', 'By', 'Created'], u.rows.map((x) => `<tr><td><code class="mk-code">${esc(x.url)}</code> ${btn(`data-copy="${esc(x.url)}"`, 'Copy')}</td><td>${dash(x.title)}</td><td>${dash(x.created_by_name)}</td><td>${fmtMs(x.created_at)}</td></tr>`)) : empty('No links yet.'))}`;
      root.querySelector('[data-utm]').onsubmit = (e) => { e.preventDefault(); const v = {}; new FormData(e.target).forEach((x, k) => { v[k] = String(x).trim(); }); act(() => call('POST', `${H}/utm`, v), 'Link created', () => P.render()); };
      wire(root, '[data-copy]', (b) => { try { navigator.clipboard.writeText(b.dataset.copy); say('Copied'); } catch (_) { say('Copy the link from the table', true); } });
    } else if (tab === 'feedback') {
      const fb = await api(`${H}/feedback?${qs({ from: P.st.f.from, to: P.st.f.to })}`);
      root.innerHTML = `${head}${filterBar(P, dateFields(P))}<div class="mk-grid2">${box('Feedback by campaign and reason', fb.by_campaign.length ? table(['Campaign', 'Reason', 'Count'], fb.by_campaign.map((x) => `<tr><td>${esc(x.campaign)}</td><td>${esc(x.reason)}</td><td>${n(x.count)}</td></tr>`)) : empty('No feedback yet.'))}
        ${box('Latest feedback', fb.recent.length ? `<ul class="mk-list">${fb.recent.map((x) => `<li><b>${esc(x.lead_id)}</b> ${pill(x.reason, 'blue')} ${esc(x.note || '')} <small class="mk-mute">${esc(x.campaign)} · ${fmtMs(x.at)}</small></li>`).join('')}</ul>` : empty('No feedback yet.'))}</div>
        <p class="mk-mute">Feedback improves targeting. It never deletes an enquiry or changes its status, owner or assignment.</p>`;
      bindBar(P, root, ['from', 'to']);
    } else {
      const f = P.st.f; const d = await api(`${H}/leads?${qs({ from: f.from, to: f.to, channel: f.channel, campaign: f.campaign, state: f.state, product: f.product, q: f.q, page: P.st.page })}`);
      root.innerHTML = `${head}${filterBar(P, [...dateFields(P), chanField(P, m, false), field('Attribution', `<select name="campaign">${opt([['unattributed', 'Unattributed only']], f.campaign, 'All')}</select>`), field('State', `<input name="state" value="${esc(f.state || '')}">`), field('Product', `<input name="product" value="${esc(f.product || '')}">`), field('Search', `<input name="q" value="${esc(f.q || '')}">`)])}
        <p class="mk-mute">Read-only view of marketing enquiries. Contact details are not shown here. Assignment, stages, quotations and orders belong to Sales; each figure comes from the CRM records.${mgr ? ' Confirmed order value is not cash: invoiced and collected amounts are shown separately.' : ''}</p>
        ${(d.rows || []).length ? table(['Enquiry', 'Source / campaign', 'Product · place', 'Validation & assignment', 'First contact', 'Sales progress', ...(mgr ? ['Order value · invoiced · collected'] : []), 'Feedback'], d.rows.map((l) => `<tr><th scope="row"><b>${esc(l.id)}</b><br><small>${esc(l.customer || '')}</small><br><small class="mk-mute">${fmtMs(l.captured_at)}</small></th>
          <td>${esc(l.source || '')}<br><small>${esc(l.channel)} · ${esc(l.campaign)}</small><br><small class="mk-mute">${esc(String(l.attribution).replace(/_/g, ' '))}</small></td><td>${dash(l.product)}<br><small class="mk-mute">${esc([l.city, l.state].filter(Boolean).join(', '))}</small></td>
          <td>${esc(l.validation)}<br><small>${esc(l.assignment)}${l.assigned_to ? ` · ${esc(l.assigned_to)}` : ''}</small></td><td>${esc(l.first_contact)}</td>
          <td>${esc(l.qualification)}<br><small>${n(l.quotations)} quotation(s)${l.orders ? ` · ${n(l.orders)} confirmed order(s)` : ''}${l.lost_reason ? ` · lost: ${esc(l.lost_reason)}` : ''}</small></td>${mgr ? `<td>${inr(l.order_value)}<br><small class="mk-mute">${inr(l.invoiced)} · ${inr(l.collected)}</small></td>` : ''}
          <td>${l.feedback ? pill(l.feedback, 'blue') + '<br>' : ''}${btn(`data-lfb="${esc(l.id)}"`, 'Give feedback')}</td></tr>`)) : empty('No marketing enquiries for these filters.')}${pager(d)}`;
      bindBar(P, root, ['from', 'to', 'channel', 'campaign', 'state', 'product', 'q']);
      wire(root, '[data-lfb]', async (b) => { const v = await ask(`Lead quality feedback: ${b.dataset.lfb}`, [{ name: 'reason', label: 'Reason', type: 'select', required: true, options: Object.entries(m.feedback_reasons) }, { name: 'note', label: 'Note (needed for spam, invalid, irrelevant, wrong product, other)', type: 'textarea' }, { name: 'keyword', label: 'Keyword (if known)' }, { name: 'audience', label: 'Audience (if known)' }], 'Save feedback'); if (v) act(() => call('POST', `${H}/leads/${encodeURIComponent(b.dataset.lfb)}/feedback`, v), 'Feedback recorded (the enquiry is unchanged)', () => P.render()); });
    }
    wire(root, '[data-ltab]', (b) => { P.st.ltab = b.dataset.ltab; P.st.page = 1; P.render(); });
  }

  /* ------------------------------------------------------------------ Budget (manager) */
  async function paneBudget(P, root) {
    const m = await meta(); const month = P.st.f.month || istToday().slice(0, 7);
    const b = await api(`${H}/budget?${qs({ month })}`);
    if (!b.financial) { root.innerHTML = empty('Budget figures are for the Marketing Manager.'); return; }
    const t = b.totals;
    const cardsL = [['Planned', t.planned], ['Approved', t.approved], ['Actual spend', t.actual], ['Remaining', t.remaining], ['Committed (delegated, unspent)', t.committed], ['Forecast (month)', t.forecast], ['Agency cost', t.agency], ['Production cost', t.production], ['GST', t.gst]].map(([l, v]) => ({ label: l, value: v, money: true }));
    cardsL.push({ label: 'Requests waiting', value: t.requested }, { label: 'Unpaid invoices', value: t.unpaid_invoices });
    root.innerHTML = `${filterBar(P, [field('Month', `<input type="month" name="month" value="${esc(month)}">`)])}${mcards(cardsL)}
      <p class="mk-mute">Request → Marketing Manager → Super Admin → Approve / Reject → Allocate → Execute → Monitor. Increases, reductions and reallocations are decided by the Super Admin. Marketing records invoices; Accounts marks them paid. Warning at ${n(b.warn_pct)}% used.</p>
      ${box('Channel allocations', b.allocations.length ? table(['Plan', 'Channel', 'Month', 'Planned', 'Approved', 'Actual', 'Remaining', 'Used', 'Forecast', 'Variance', 'Status', ''], b.allocations.map((a) => `<tr><td>${esc(a.plan_id)}</td><td>${esc(a.channel)}</td><td>${esc(a.budget_month)}</td><td>${inr(a.planned_amount)}</td><td>${inr(a.approved_amount)}</td><td>${inr(a.actual_spend)}</td><td>${inr(a.remaining)}</td><td>${pct(a.utilisation_pct)}${a.overspend_risk ? ' ' + pill('Overspend risk', 'red') : a.utilisation_pct >= b.warn_pct ? ' ' + pill('Near limit', 'amber') : ''}</td><td>${inr(a.forecast)}</td><td>${inr(a.variance)}</td><td>${st(a.status)}</td><td>${a.status === 'approved' && !isSA() ? btn(`data-bchg="${a.id}"`, 'Request change') : ''}</td></tr>`)) : empty('No allocations for this month.'), isSA() ? '' : btn('data-balloc', '+ Request allocation'))}
      ${box('Budget change requests', b.revisions.length ? table(['Change', 'Allocation', 'Amount', 'Reason', 'Status', ''], b.revisions.map((r) => `<tr><td>${esc(r.kind || 'increase')}</td><td>${esc(r.channel)} ${esc(r.budget_month)}</td><td>${inr(r.requested_amount)}</td><td>${esc(r.reason || '')}</td><td>${st(r.status)}</td><td>${isSA() && r.status === 'requested' ? btn(`data-bdec="${r.id}"`, 'Decide', 'btn-primary') : ''}</td></tr>`)) : empty('No change requests.'))}
      ${box('Delegated advertising budgets', b.delegations.length ? table(['Campaign', 'Executive', 'Amount', 'Spent', 'Left', 'Status', 'Reason', ''], b.delegations.map((d) => `<tr><td>${esc(d.title)}</td><td>${esc(d.name)}</td><td>${inr(d.amount)}</td><td>${inr(d.spent)}</td><td>${inr(d.remaining)}</td><td>${st(d.status === 'active' ? 'active' : d.status)}</td><td>${esc(d.reason || '')}</td><td>${d.status === 'requested' && Number(d.user_id) !== uid() ? btn(`data-ddec="${d.id}"`, 'Decide', 'btn-primary') : ''}${d.status === 'active' ? btn(`data-drev="${d.id}"`, 'Withdraw') : ''}</td></tr>`)) : empty('No delegations yet. Delegate from Campaign Management.'))}
      ${box('Invoices & vendor costs', b.costs.length ? table(['Month', 'Channel', 'Type', 'Amount', 'GST', 'Total', 'Invoice', 'Payment (Accounts)'], b.costs.map((c) => `<tr><td>${esc(c.budget_month)}</td><td>${esc(c.channel)}</td><td>${esc(c.cost_type)}</td><td>${inr(c.amount)}</td><td>${inr(c.gst_amount)}</td><td>${inr(c.total)}</td><td>${dash(c.invoice_ref)}${c.invoice_asset_id ? ` · <a href="/api/marketing-hub/assets/${esc(c.invoice_asset_id)}/download">file</a>` : ''}</td><td>${st(c.payment_status === 'paid' ? 'done' : 'pending', c.payment_status === 'paid' ? `Paid ${fmtDay(c.paid_date)}` : 'Unpaid')}</td></tr>`)) : empty('No invoices recorded.'), isSA() ? '' : btn('data-bcost', '+ Record invoice'))}`;
    bindBar(P, root, ['month']);
    const R = () => P.render(); const plans = b.plans || [];
    const allocOpts = b.allocations.filter((a) => a.status === 'approved').map((a) => [a.id, `${a.channel} ${a.budget_month} (${inr(a.remaining)} left)`]);
    wire(root, '[data-bchg]', async (x) => { const v = await ask('Request a budget change', [{ name: 'kind', label: 'Change', type: 'select', required: true, options: [['increase', 'Increase'], ['reduction', 'Reduction'], ['reallocation', 'Move to another allocation'], ['exception', 'Exception']] }, { name: 'amount', label: 'Amount (₹)', type: 'number', required: true }, { name: 'target_allocation_id', label: 'Move to (reallocation only)', type: 'select', options: allocOpts.filter(([id]) => id !== x.dataset.bchg) }, { name: 'reason', label: 'Reason (10+ characters)', type: 'textarea', required: true, min: 10 }], 'Send to the Super Admin'); if (v) act(() => call('POST', `${H}/budget/allocations/${x.dataset.bchg}/change`, v), 'Sent to the Super Admin', R); });
    wire(root, '[data-bdec]', async (x) => { const v = await ask('Decide the budget change', [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approved', 'Approve'], ['rejected', 'Reject']] }, { name: 'approved_amount', label: 'Approved amount (optional, not more than requested)', type: 'number' }, { name: 'reason', label: 'Note (required to reject)', type: 'textarea' }], 'Decide'); if (v) act(() => call('POST', `${H}/budget/changes/${x.dataset.bdec}/decide`, v), 'Decided', R); });
    wire(root, '[data-ddec]', async (x) => { const v = await ask('Delegation request', [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approved', 'Approve'], ['rejected', 'Reject']] }, { name: 'note', label: 'Note (required to reject)', type: 'textarea' }], 'Decide'); if (v) act(() => call('POST', `${H}/delegations/${x.dataset.ddec}/decide`, v), 'Decided', R); });
    wire(root, '[data-drev]', async (x) => { const v = await ask('Withdraw delegated budget', [{ name: 'reason', label: 'Reason', type: 'textarea', required: true, min: 5 }], 'Withdraw'); if (v) act(() => call('POST', `${H}/delegations/${x.dataset.drev}/revoke`, v), 'Withdrawn', R); });
    const chOpts = ['SEO & Organic', 'Meta Ads', 'Google Ads', 'YouTube', 'Website Maintenance & CRO', 'Meta & Social Profiles'];
    const ab = root.querySelector('[data-balloc]'); if (ab) ab.onclick = async () => { const v = await ask('Request a monthly channel allocation', [{ name: 'plan_id', label: 'Plan', type: 'select', required: true, options: plans.map((p) => [p.id, p.title]) }, { name: 'channel', label: 'Channel', type: 'select', required: true, options: chOpts }, { name: 'budget_month', label: 'Month', type: 'month', value: month, required: true }, { name: 'planned_amount', label: 'Amount (₹)', type: 'number', required: true }, { name: 'request_reason', label: 'Reason', type: 'textarea', required: true, min: 5 }], 'Send to the Super Admin'); if (v) act(() => call('POST', `/marketing-panel/plans/${v.plan_id}/budgets`, v), 'Sent to the Super Admin', R); };
    const cb = root.querySelector('[data-bcost]'); if (cb) cb.onclick = async () => { const v = await ask('Record a vendor invoice (unpaid)', [{ name: 'plan_id', label: 'Plan', type: 'select', required: true, options: plans.map((p) => [p.id, p.title]) }, { name: 'channel', label: 'Channel', type: 'select', required: true, options: chOpts }, { name: 'budget_month', label: 'Month', type: 'month', value: month, required: true }, { name: 'cost_type', label: 'Type', type: 'select', required: true, options: [['agency', 'Agency'], ['production', 'Creative / video production'], ['other', 'Other']] }, { name: 'amount', label: 'Amount before GST (₹)', type: 'number', required: true }, { name: 'gst_amount', label: 'GST (₹)', type: 'number' }, { name: 'invoice_ref', label: 'Invoice number' }, { name: 'notes', label: 'Note', required: true, min: 3 }], 'Record'); if (v) act(() => call('POST', `/marketing-panel/plans/${v.plan_id}/costs`, v), 'Invoice recorded; Accounts marks it paid', R); };
    void m;
  }

  /* ------------------------------------------------------------------ Optimisation */
  async function paneOptimisation(P, root, embedded) {
    const m = await meta(); const mgr = isMgr(); const d = await api(`${H}/optimisations`); const rows = d.rows || [];
    const wp = await api(`${H}/plans`);
    const html = `<div class="mk-bar"><span class="mk-mute">Issue → data → proposal → expected outcome → owner → approval → implementation → before / after → final review. A/B variants are compared on the same measures.</span>${btn('data-onew', '+ New recommendation', 'btn-primary')}</div>
      ${rows.length ? table(['Recommendation', 'Channel', 'Owner', 'Approval', 'Status', 'Before → after', 'Actions'], rows.map((o) => { const a = []; const own = Number(o.owner_id) === uid() || Number(o.created_by) === uid();
        if (mgr && o.approval_status === 'pending' && !own) a.push(btn(`data-ook="${o.id}"`, 'Approve', 'btn-primary'), btn(`data-ono="${o.id}"`, 'Reject'));
        if ((own || mgr) && o.approval_status === 'approved' && !['done', 'cancelled'].includes(o.status)) a.push(btn(`data-oup="${o.id}"`, 'Update'));
        const cmp = Object.entries(o.comparison || {}).map(([k, c]) => `${esc(k.toUpperCase())}: ${esc(c.before)} → ${esc(c.after)}${c.change_pct == null ? '' : ` (${c.change_pct > 0 ? '+' : ''}${c.change_pct}%)`}`).join('<br>');
        return `<tr><th scope="row"><b>${esc(o.title)}</b><br><small>${esc(o.hypothesis || '')}</small>${o.expected_outcome ? `<br><small class="mk-mute">Expected: ${esc(o.expected_outcome)}</small>` : ''}${o.final_review ? `<br><small>Review: ${esc(o.final_review)}</small>` : ''}</th><td>${dash(o.channel && m.channels[o.channel] ? m.channels[o.channel].label : o.channel)}</td><td>${dash(o.owner)}</td><td>${st(o.approval_status)}</td><td>${st(o.status)}</td><td>${cmp || '—'}</td><td class="mk-acts">${a.join(' ')}</td></tr>`; })) : empty('No recommendations yet.')}`;
    root.innerHTML = html;
    const R = () => P.render();
    root.querySelector('[data-onew]').onclick = async () => { const v = await ask('New optimisation recommendation', [{ name: 'plan_id', label: 'Plan', type: 'select', required: true, options: (wp.plans || []).map((p) => [p.id, p.title]) }, { name: 'channel', label: 'Channel', type: 'select', options: (mgr ? CH_KEYS : m.my_channels).map((k) => [k, m.channels[k].label]) }, { name: 'title', label: 'Title', required: true }, { name: 'action_type', label: 'Type', type: 'select', required: true, options: m.optimisation_types.map((t) => [t, t.replace(/_/g, ' ')]) }, { name: 'issue', label: 'Issue', type: 'textarea', required: true, min: 5 }, { name: 'supporting_data', label: 'Supporting data', type: 'textarea', required: true, min: 3 }, { name: 'proposed_improvement', label: 'Proposed improvement', type: 'textarea', required: true, min: 5 }, { name: 'expected_outcome', label: 'Expected outcome' }, { name: 'before_cpl', label: 'Current cost per enquiry (optional)', type: 'number' }, { name: 'variants', label: 'A/B variants (comma separated, optional)' }], 'Save'); if (v) act(() => call('POST', `${H}/optimisations`, { ...v, before_metrics: v.before_cpl ? { cpl: Number(v.before_cpl) } : {}, variants: v.variants ? v.variants.split(',').map((x) => ({ name: x.trim() })).filter((x) => x.name) : [] }), mgr ? 'Saved' : 'Sent to the Marketing Manager for approval', R); };
    wire(root, '[data-ook]', (b) => act(() => call('POST', `${H}/optimisations/${b.dataset.ook}/decide`, { decision: 'approved' }), 'Approved', R));
    wire(root, '[data-ono]', async (b) => { const v = await ask('Reject', [{ name: 'note', label: 'Reason', type: 'textarea', required: true, min: 4 }], 'Reject'); if (v) act(() => call('POST', `${H}/optimisations/${b.dataset.ono}/decide`, { decision: 'rejected', note: v.note }), 'Rejected', R); });
    wire(root, '[data-oup]', async (b) => { const v = await ask('Update the optimisation', [{ name: 'status', label: 'Status', type: 'select', required: true, options: [['in_progress', 'Implemented / running'], ['done', 'Done (final review)'], ['cancelled', 'Cancelled']] }, { name: 'implementation_date', label: 'Implementation date', type: 'date' }, { name: 'after_cpl', label: 'Cost per enquiry after (optional)', type: 'number' }, { name: 'final_review', label: 'Final review (needed for done)', type: 'textarea' }], 'Save'); if (v) act(() => call('PATCH', `${H}/optimisations/${b.dataset.oup}`, { ...v, after_metrics: v.after_cpl ? { cpl: Number(v.after_cpl) } : undefined }), 'Updated', R); });
    void embedded;
  }

  /* ------------------------------------------------------------------ Analytics & reports */
  const AN_TABS_MGR = { overview: 'Overview', channel: 'Channel', content: 'Content', leads: 'Lead analysis', budget: 'Budget & ROI', feedback: 'Feedback & optimisation', reports: 'Reports A–F' };
  const AN_TABS_EXE = { overview: 'Overview', channel: 'Channel', content: 'Content', leads: 'Lead analysis', feedback: 'Feedback & optimisation' };
  async function paneAnalytics(P, root) {
    const m = await meta(); const mgr = isMgr(); const T = P.key === 'mkm' ? AN_TABS_MGR : AN_TABS_EXE; const tab = T[P.st.atab] ? P.st.atab : 'overview';
    const head = `${tabs(T, null, tab, 'atab')}`;
    if (tab === 'reports') { root.innerHTML = `${head}<div class="mk-sub"></div>`; wire(root, '[data-atab]', (b) => { P.st.atab = b.dataset.atab; P.render(); }); return paneReports(P, root.querySelector('.mk-sub')); }
    if (tab === 'feedback') { root.innerHTML = `${head}<div class="mk-sub"></div>`; wire(root, '[data-atab]', (b) => { P.st.atab = b.dataset.atab; P.render(); }); return paneOptimisation(P, root.querySelector('.mk-sub'), true); }
    const f = P.st.f; const a = await api(`${H}/analytics?${qs({ from: f.from, to: f.to, channel: f.channel })}`);
    let body = '';
    if (tab === 'overview') body = `<div class="mk-grid2">${box('Funnel', funnel(a.funnel))}${box('Enquiries by day', columns(a.trend, 'date', 'leads'))}</div>${a.targets.length ? box('Targets', table(['Plan', 'Lead target', 'Enquiries', 'Achieved', ...(mgr ? ['Revenue target', 'Confirmed order value', 'Achieved'] : [])], a.targets.map((t) => `<tr><td>${esc(t.plan)}</td><td>${dash(t.lead_target)}</td><td>${n(t.leads)}</td><td>${pct(t.lead_achievement_pct)}</td>${mgr ? `<td>${inr(t.revenue_target)}</td><td>${inr(t.order_value)}</td><td>${pct(t.revenue_achievement_pct)}</td>` : ''}</tr>`))) : ''}`;
    if (tab === 'channel') body = box('Channel performance', channelTable(a.channels, mgr));
    if (tab === 'leads') body = box('Campaign attribution', table(['Campaign', 'Channel', 'Enquiries', 'Qualified', 'Quotations', 'Orders', ...(mgr ? ['Spend', 'CPL', 'Order value', 'ROAS'] : [])], a.campaigns.map((c) => `<tr><td>${esc(c.campaign)}</td><td>${esc(c.channel)}</td><td>${n(c.leads)}</td><td>${n(c.qualified)}</td><td>${n(c.quotations)}</td><td>${n(c.orders)}</td>${mgr ? `<td>${inr(c.spend)}</td><td>${inr(c.cpl)}</td><td>${inr(c.order_value)}</td><td>${c.roas == null ? '—' : `${c.roas}×`}</td>` : ''}</tr>`))) + `<p class="mk-mute">${esc(a.definitions.attribution)} ${n(a.unattributed)} enquiries are Unattributed.</p>`;
    if (tab === 'budget' && mgr) { const x = a.money; body = `${mcards([{ label: 'Advertising spend', value: x.ad_spend, money: true }, { label: 'Agency & production', value: x.other_costs, money: true }, { label: 'Cost per enquiry (CPL)', value: x.cpl, money: true }, { label: 'Cost per qualified enquiry', value: x.cpql, money: true }, { label: `CPA (${String(x.cpa_event).replace(/_/g, ' ')})`, value: x.cpa, money: true }, { label: 'CAC', value: x.cac, money: true }, { label: 'Confirmed order value', value: x.order_value, money: true }, { label: 'Invoiced', value: x.invoiced, money: true }, { label: 'Collected', value: x.collected, money: true }])}
      <div class="mk-kpis"><div class="mk-kpi"><span>ROAS</span><b>${x.roas == null ? '—' : `${x.roas}×`}</b></div><div class="mk-kpi"><span>ROI</span><b><small>Unavailable</small></b></div></div><p class="mk-mute">${esc(x.roi_note)}</p>`; }
    if (tab === 'content') { const r = await api(`${H}/reports/C?${qs({ from: f.from, to: f.to })}`); body = box('Content performance', r.rows.length ? table(r.columns.map(esc), r.rows.map((row) => `<tr>${row.map((c) => `<td>${dash(c)}</td>`).join('')}</tr>`)) : empty('No content in this period.')); }
    root.innerHTML = `${head}${filterBar(P, [...dateFields(P), chanField(P, m, !mgr)])}${body}<details class="mk-defs"><summary>How these figures are calculated</summary><ul>${Object.entries(a.definitions).map(([k, v]) => `<li><b>${esc(k.toUpperCase())}</b>: ${esc(v)}</li>`).join('')}</ul></details>`;
    wire(root, '[data-atab]', (b) => { P.st.atab = b.dataset.atab; P.render(); }); bindBar(P, root, ['from', 'to', 'channel']);
  }
  async function paneReports(P, root) {
    const m = await meta(); const mgr = isMgr(); const kinds = Object.entries(m.reports).filter(([k]) => mgr || k !== 'E');
    const k = kinds.some(([x]) => x === P.st.rk) ? P.st.rk : 'A'; const f = P.st.f;
    const r = await api(`${H}/reports/${k}?${qs({ from: f.from, to: f.to, month: f.month })}`);
    const canExport = mgr || m.policy.executive_can_export;
    let sched = '';
    if (mgr) { try { const s = await api('/marketing-panel/reports/schedules'); const list = Array.isArray(s) ? s : (s.rows || s.schedules || []); sched = box('Scheduled reports', `${list.length ? `<ul class="mk-list">${list.map((x) => `<li>${esc(x.frequency)} · ${esc(x.format)} · ${x.active ? 'active' : 'paused'} <small class="mk-mute">next ${fmtMs(x.next_run_at)}</small></li>`).join('')}</ul>` : empty('No schedule yet.')}`, btn('data-sch', '+ Weekly / monthly schedule')); } catch (_) { sched = ''; } }
    root.innerHTML = `${tabs(Object.fromEntries(kinds.map(([x, l]) => [x, `${x}. ${l}`])), null, k, 'rk')}${filterBar(P, dateFields(P))}
      <div class="mk-bar"><b>${esc(r.title)}</b> <span class="mk-mute">${fmtDay(r.from)} – ${fmtDay(r.to)}</span>${canExport ? `<a class="btn btn-sm btn-ghost" href="/api${H}/reports/${k}/export?${qs({ from: f.from, to: f.to })}">Download CSV</a> ${btn('data-print', 'Print / PDF')}` : '<span class="mk-mute">Downloads are not enabled for your role.</span>'}</div>
      ${r.rows.length ? table(r.columns.map(esc), r.rows.map((row) => `<tr>${(row || []).map((c) => `<td>${dash(c)}</td>`).join('')}</tr>`)) : empty('No data for this period.')}
      ${r.notes.length ? `<ul class="mk-mute">${r.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${sched}`;
    wire(root, '[data-rk]', (b) => { P.st.rk = b.dataset.rk; P.render(); }); bindBar(P, root, ['from', 'to']);
    const pr = root.querySelector('[data-print]'); if (pr) pr.onclick = () => window.print();
    const sc = root.querySelector('[data-sch]'); if (sc) sc.onclick = async () => { const v = await ask('Schedule the marketing report', [{ name: 'frequency', label: 'Frequency', type: 'select', required: true, options: [['weekly', 'Weekly'], ['monthly', 'Monthly']] }, { name: 'format', label: 'Format', type: 'select', required: true, options: [['pdf', 'PDF'], ['xlsx', 'Excel'], ['csv', 'CSV']] }], 'Schedule'); if (v) act(() => call('POST', '/marketing-panel/reports/schedules', { ...v, email_enabled: false }), 'Scheduled (in-app copy; e-mail only when enabled)', () => P.render()); };
  }

  /* ------------------------------------------------------------------ Team */
  async function paneTeam(P, root) {
    const m = await meta(); const mgr = isMgr(); const tab = P.st.mtab || 'team';
    const T = mgr ? { team: 'My team', tasks: 'Task assignment', collab: 'Collaboration', activity: 'Activity log' } : { team: 'My team', tasks: 'My work', collab: 'Collaboration', activity: 'My activity' };
    root.innerHTML = `${tabs(T, null, tab, 'mtab')}<div class="mk-sub"></div>`;
    wire(root, '[data-mtab]', (b) => { P.st.mtab = b.dataset.mtab; P.render(); });
    const sub = root.querySelector('.mk-sub');
    if (tab === 'tasks') return paneTasks(P, sub);
    if (tab === 'activity') { const a = await api(`${H}/activity?${qs({ page: P.st.page })}`); sub.innerHTML = a.rows.length ? table(['When', 'Who', 'What', 'Record', 'Reason / note'], a.rows.map((x) => `<tr><td>${fmtMs(x.at)}</td><td>${esc(x.who)}</td><td>${esc(x.action)}</td><td>${esc(x.entity)}</td><td>${dash(x.reason)}</td></tr>`)) : empty('No activity yet.'); return; }
    if (tab === 'collab') {
      let posts = []; try { const t = await api('/marketing-panel/team'); posts = t.posts || t.rows || []; } catch (_) { posts = []; }
      sub.innerHTML = `${box('Team board', `<form class="mk-form" data-post>${field('Message', '<textarea name="body" rows="2" required></textarea>')}<div><button type="submit" class="btn btn-primary btn-sm">Post</button></div></form>${posts.length ? `<ul class="mk-list">${posts.slice(0, 40).map((p) => `<li>${p.pinned ? pill('Pinned', 'amber') + ' ' : ''}${esc(p.body || p.message || '')} <small class="mk-mute">${esc(p.author_name || p.author || '')} · ${fmtMs(p.created_at)}</small></li>`).join('')}</ul>` : empty('No posts yet.')}`)}`;
      sub.querySelector('[data-post]').onsubmit = (e) => { e.preventDefault(); const body = new FormData(e.target).get('body'); act(() => call('POST', '/marketing-panel/team', { body, kind: 'note' }), 'Posted', () => P.render()); };
      return;
    }
    const t = await api(`${H}/team`);
    sub.innerHTML = table(['Name', 'Role', 'Responsibilities', 'Today', ...(t.workload_visible ? ['Open', 'Overdue', 'Awaiting review', 'Completed'] : [])], t.members.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${esc(x.role)}${x.designation ? `<br><small class="mk-mute">${esc(x.designation)}</small>` : ''}</td><td>${x.responsibilities.length ? x.responsibilities.map((r) => pill(r, 'blue')).join(' ') : '<span class="mk-mute">Not set (Super Admin)</span>'}</td><td>${st(x.availability === 'Working' ? 'active' : x.availability === 'On leave' ? 'paused' : 'draft', x.availability)}</td>${t.workload_visible ? `<td>${n(x.open)}</td><td>${x.overdue ? pill(n(x.overdue), 'red') : '0'}</td><td>${n(x.awaiting_review)}</td><td>${n(x.completed)}</td>` : ''}</tr>`)) + `<p class="mk-mute">Availability comes from attendance check-in and approved leave.</p>`;
    void m;
  }

  /* ------------------------------------------------------------------ Assets & library */
  const LIB_TABS = { all: ['All', {}], image: ['Images', { category: 'image' }], video: ['Videos', { category: 'video' }], blog: ['Blogs', { category: 'blog' }], document: ['Documents', { category: 'document' }], ad_creative: ['Ad creatives', { category: 'ad_creative' }], approved: ['Approved', { status: 'approved' }], pending: ['Awaiting review', { status: 'pending' }] };
  const ASSET_TABS = { brand: 'Brand assets', design_template: 'Design templates', ad_template: 'Advertising templates', document_template: 'Document templates' };
  async function paneLibrary(P, root) {
    const tab = LIB_TABS[P.st.libtab] ? P.st.libtab : 'all';
    const d = await api(`${H}/assets?${qs({ library: 'content', ...LIB_TABS[tab][1], q: P.st.f.q, page: P.st.page })}`);
    root.innerHTML = `${tabs(Object.fromEntries(Object.entries(LIB_TABS).map(([k, v]) => [k, v[0]])), null, tab, 'libtab')}${filterBar(P, [field('Search', `<input name="q" value="${esc(P.st.f.q || '')}">`)])}
      <div class="mk-bar"><span class="mk-mute">Images up to 15 MB, documents 25 MB, videos 200 MB (long videos: keep them on YouTube / Drive and add the link). The same file is stored once.</span>${btn('data-up', '+ Upload', 'btn-primary')}</div>${assetGrid(d, isMgr())}${pager(d)}`;
    wire(root, '[data-libtab]', (b) => { P.st.libtab = b.dataset.libtab; P.st.page = 1; P.render(); });
    bindBar(P, root, ['q']); bindAssets(P, root);
    root.querySelector('[data-up]').onclick = () => uploadAsset(P, { library: 'content' });
  }
  async function paneAssets(P, root) {
    const tab = ASSET_TABS[P.st.astab] ? P.st.astab : 'brand'; const mgr = isMgr();
    const d = await api(`${H}/assets?${qs({ library: tab, q: P.st.f.q, page: P.st.page })}`);
    root.innerHTML = `${tabs(ASSET_TABS, null, tab, 'astab')}${filterBar(P, [field('Search', `<input name="q" value="${esc(P.st.f.q || '')}">`)])}
      <div class="mk-bar"><span class="mk-mute">${mgr ? 'Approved templates and brand files for the team. Uploads by executives wait for your approval.' : 'Use approved brand files and templates. Your uploads wait for the Marketing Manager.'}</span>${btn('data-up', '+ Upload', 'btn-primary')}</div>${assetGrid(d, mgr)}${pager(d)}`;
    wire(root, '[data-astab]', (b) => { P.st.astab = b.dataset.astab; P.st.page = 1; P.render(); });
    bindBar(P, root, ['q']); bindAssets(P, root);
    root.querySelector('[data-up]').onclick = () => uploadAsset(P, { library: tab });
  }
  function assetGrid(d, mgr) {
    if (!(d.rows || []).length) return empty('No files here yet.');
    return `<div class="mk-assets">${d.rows.map((a) => `<div class="mk-asset">${a.preview ? `<img src="${esc(a.preview)}" alt="" loading="lazy">` : `<div class="mk-asset-ic">${esc((a.file_name || a.external_url || '').split('.').pop().slice(0, 4).toUpperCase() || 'LINK')}</div>`}
      <b>${esc(a.title)}</b><small class="mk-mute">${esc(a.category.replace(/_/g, ' '))} · v${n(a.version)} · ${esc(a.uploaded_by || '')}</small><span>${st(a.approval_status)}${a.confidential ? ' ' + pill('Confidential', 'red') : ''}</span>
      <span class="mk-acts">${a.has_file ? `<a class="btn btn-sm btn-ghost" href="/api/marketing-hub/assets/${esc(a.id)}/download">Download</a>` : a.external_url ? `<a class="btn btn-sm btn-ghost" href="${esc(a.external_url)}" target="_blank" rel="noopener">Open link</a>` : ''}${btn(`data-aver="${esc(a.id)}"`, 'New version')}${mgr && a.approval_status === 'pending' ? btn(`data-aok="${esc(a.id)}"`, 'Approve', 'btn-primary') + btn(`data-ano="${esc(a.id)}"`, 'Reject') : ''}${mgr ? btn(`data-aarch="${esc(a.id)}"`, 'Archive') : ''}</span></div>`).join('')}</div>`;
  }
  function bindAssets(P, root) {
    const R = () => P.render();
    wire(root, '[data-aok]', (b) => act(() => call('POST', `${H}/assets/${b.dataset.aok}/decide`, { decision: 'approved' }), 'Approved', R));
    wire(root, '[data-ano]', async (b) => { const v = await ask('Reject the file', [{ name: 'note', label: 'Reason', type: 'textarea', required: true, min: 4 }], 'Reject'); if (v) act(() => call('POST', `${H}/assets/${b.dataset.ano}/decide`, { decision: 'rejected', note: v.note }), 'Rejected', R); });
    wire(root, '[data-aarch]', (b) => act(() => call('POST', `${H}/assets/${b.dataset.aarch}/archive`, {}), 'Archived', R));
    wire(root, '[data-aver]', (b) => uploadAsset(P, { parent_id: b.dataset.aver }));
  }
  async function uploadAsset(P, preset) {
    const m = await meta(); const mgr = isMgr();
    const libs = Object.entries(m.libraries).filter(([k]) => mgr || !['invoice', 'plan_document'].includes(k));
    const ov = document.createElement('div'); ov.className = 'tp-modal-ov';
    ov.innerHTML = `<form class="tp-modal" role="dialog" aria-modal="true" aria-label="Upload"><h3>${preset.content_id ? 'Upload the creative' : preset.parent_id ? 'Upload a new version' : 'Upload a file'}</h3>
      ${field('File', '<input type="file" name="file">')}${field('…or a link (YouTube / Drive)', '<input name="external_url" placeholder="https://…">')}${field('Title *', '<input name="title" required>')}
      ${preset.content_id || preset.parent_id ? '' : field('Library', `<select name="library">${opt(libs, preset.library || 'content')}</select>`)}${field('Category', `<select name="category">${opt(m.categories.map((c) => [c, c.replace(/_/g, ' ')]), preset.content_id ? 'ad_creative' : 'image')}</select>`)}
      ${field('Description', '<textarea name="description" rows="2"></textarea>')}${mgr ? field('Confidential', '<select name="confidential"><option value="0">No</option><option value="1">Yes (Manager only)</option></select>') : ''}
      <div class="tp-modal-act"><button type="submit" class="btn btn-primary btn-sm">Upload</button><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button></div></form>`;
    document.body.appendChild(ov);
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    ov.querySelector('form').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); Object.entries(preset).forEach(([k, v]) => { if (v && !fd.get(k)) fd.set(k, v); }); if (fd.get('file') && !fd.get('file').size) fd.delete('file'); act(() => call('POST', `${H}/assets`, fd), null, (r) => { say(r.duplicate ? r.message : r.approval_status === 'approved' ? 'Uploaded' : 'Uploaded; waiting for approval'); ov.remove(); P.render(); }); };
  }

  /* ------------------------------------------------------------------ Notifications, profile, settings */
  async function paneNotifications(P, root) {
    let list = []; try { const all = await api('/notifications?limit=300'); list = Array.isArray(all) ? all : (all.rows || []); } catch (e) { root.innerHTML = empty(errText(e)); return; }
    const unread = (x) => !x.status || x.status === 'sent'; const tab = P.st.ntab || 'all';
    const rows = tab === 'unread' ? list.filter(unread) : tab === 'read' ? list.filter((x) => !unread(x)) : list;
    const size = 25; const page = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    root.innerHTML = `${tabs({ all: 'All', unread: 'Unread', read: 'Read' }, { all: list.length, unread: list.filter(unread).length, read: list.filter((x) => !unread(x)).length }, tab, 'ntab')}
      <div class="mk-bar"><span class="mk-mute">In-CRM notices only: nothing is sent by e-mail, WhatsApp or SMS from here.</span>${list.some(unread) ? btn('data-nall', 'Mark all as read') : ''}</div>
      ${rows.length ? `<ul class="mk-notes">${rows.slice((page - 1) * size, page * size).map((x) => `<li class="${unread(x) ? 'mk-unread' : ''}"><b>${esc(x.title)}</b><br><small>${esc(x.message || '')}</small> <small class="mk-mute">· ${fmtMs(x.sent_at)}</small> ${unread(x) ? btn(`data-nread="${x.id}"`, 'Mark as read') : '<small class="mk-mute">· Read</small>'}</li>`).join('')}</ul>${pager({ total: rows.length, page, size })}` : empty('No notifications.')}`;
    wire(root, '[data-ntab]', (b) => { P.st.ntab = b.dataset.ntab; P.st.page = 1; P.render(); });
    wire(root, '[data-nread]', (b) => act(() => call('PATCH', `/notifications/${b.dataset.nread}/read`), null, () => P.render()));
    const all = root.querySelector('[data-nall]'); if (all) all.onclick = () => act(() => call('POST', '/notifications/mark-all-read'), 'Marked as read', () => P.render());
  }
  async function paneProfile(P, root, withNotes) {
    const p = await api(`${H}/profile`);
    root.innerHTML = `${withNotes ? tabs({ notifications: 'Notifications', profile: 'Profile & integrations', rules: 'Marketing rules' }, null, P.st.stab || 'notifications', 'stab') : ''}<div class="mk-sub"></div>`;
    wire(root, '[data-stab]', (b) => { P.st.stab = b.dataset.stab; P.render(); });
    const sub = root.querySelector('.mk-sub'); const t = withNotes ? (P.st.stab || 'notifications') : 'profile';
    if (t === 'notifications') return paneNotifications(P, sub);
    if (t === 'rules') {
      const r = await api(`${H}/policy`); const pol = r.policy;
      sub.innerHTML = box('Marketing rules (set by the Super Admin)', `<table class="mk-kv">${Object.entries(pol).map(([k, v]) => `<tr><th scope="row">${esc(k.replace(/_/g, ' '))}</th><td>${esc(Array.isArray(v) ? (v.length > 8 ? `${v.length} items` : v.map((x) => (typeof x === 'object' ? x.title : x)).join(', ')) : v)}</td></tr>`).join('')}</table><p class="mk-mute">${r.editable ? 'Change these in the Super Admin Control Centre (Marketing panels), with a reason.' : 'Read-only. The Super Admin changes these with a recorded reason.'}</p>`);
      return;
    }
    sub.innerHTML = `<div class="mk-grid2">${box('My profile', `<table class="mk-kv"><tr><th scope="row">Name</th><td>${esc(p.name)}</td></tr><tr><th scope="row">Role</th><td>${esc(p.role)}</td></tr><tr><th scope="row">Designation</th><td>${dash(p.designation)}</td></tr><tr><th scope="row">Location</th><td>${esc([p.branch, p.state].filter(Boolean).join(', ') || '—')}</td></tr>
        <tr><th scope="row">Responsibilities</th><td>${p.responsibilities.length ? p.responsibilities.map((r) => pill(r.label, 'blue')).join(' ') : 'Not set'}</td></tr><tr><th scope="row">Channels</th><td>${esc(p.channels.join(', '))}</td></tr></table><p class="mk-mute">${esc(p.note)}</p>
        <p>${btn('data-go="attendance"', 'My attendance')} ${btn('data-go="myhr"', 'Leave & attendance history')}</p>`)}
      ${box('What I can and cannot do', `<div class="mk-grid2"><div><h4>Can</h4><ul class="mk-list">${p.rights.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div><h4>Cannot</h4><ul class="mk-list">${p.restrictions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>`)}</div>
      ${p.delegations ? box('My delegated advertising budget', p.delegations.length ? table(['Campaign', 'Amount', 'Spent', 'Left', 'Status'], p.delegations.map((d) => `<tr><td>${esc(d.campaign)}</td><td>${inr(d.amount)}</td><td>${inr(d.spent)}</td><td>${inr(d.remaining)}</td><td>${st(d.status === 'active' ? 'active' : d.status)}</td></tr>`)) : empty('No budget is delegated to you.')) : ''}
      ${box('Data connections', table(['Source', 'Status', 'Last sync'], p.integrations.map((i) => `<tr><td>${esc(i.label)}</td><td>${st(i.status === 'connected_verified' ? 'active' : i.status === 'sync_failed' || i.status === 'permission_expired' ? 'rejected' : i.status === 'manual' ? 'approved' : 'draft', i.status_label)}</td><td>${fmtMs(i.last_sync_at)}</td></tr>`)) + '<p class="mk-mute">"Connected and verified" appears only after a real, successful check. No ad account is changed from the CRM.</p>')}`;
    sub.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { const nb = document.querySelector(`.nav-item[data-view="${b.dataset.go}"]`); if (nb) nb.click(); else say('Open it from the sidebar', true); }; });
  }

  /* ------------------------------------------------------------------ panels */
  const sub = (role) => () => { const u = me() || {}; return `${u.name || ''} · ${role}`; };
  const MKM = makePanel({
    key: 'mkm', view: 'mkmpanel', rootId: 'tpMkm', tiers: ['marketing_manager'], title: 'Digital Marketing Manager',
    sub: sub('strategy, campaigns, content approvals, channels, enquiries, budgets, team and reports · margins, receivables and confidential customer files are not shown'),
    sections: [['dashboard', 'Dashboard'], ['strategy', 'Strategy & Master Plan'], ['campaigns', 'Campaign Management'], ['content', 'Content & Approvals'], ['calendar', 'Content Calendar'], ['channels', 'Channel Management'], ['publishing', 'Publishing & CRM'], ['leads', 'Leads & Sales Attribution'], ['budget', 'Budget & Financial Control'], ['optimisation', 'Feedback & Optimisation'], ['team', 'Team & Task Management'], ['assets', 'Assets & Templates'], ['reports', 'Reports & Analytics'], ['settings', 'Notifications & Settings']],
    hidden: ['plan'], highlight: { plan: 'strategy' },
    panes: { dashboard: paneDashboard, strategy: paneStrategy, plan: panePlan, campaigns: paneCampaigns, content: paneContent, calendar: paneCalendar, channels: paneChannels, publishing: panePublishing, leads: paneLeads, budget: paneBudget, optimisation: (P, r) => paneOptimisation(P, r), team: paneTeam, assets: paneAssets, reports: paneAnalytics, settings: (P, r) => paneProfile(P, r, true) },
    external: {},
  });
  MKM.goMap = { tasks: 'team', approvals: 'content', analytics: 'reports', settings: 'settings', campaigns: 'campaigns', calendar: 'calendar', leads: 'leads', budget: 'budget', publishing: 'publishing' };
  const MKE = makePanel({
    key: 'mke', view: 'mkepanel', rootId: 'tpMke', tiers: ['sub_marketer'], title: 'Digital Marketing Executive',
    sub: sub('my tasks, content, channel execution and enquiries · only your delegated budget is shown; financial records are not'),
    sections: [['dashboard', 'Dashboard'], ['tasks', 'My Tasks (Content)'], ['calendar', 'Content Calendar'], ['campaigns', 'Campaigns'], ['library', 'Content Library'], ['channels', 'Channel Execution'], ['publishing', 'Publishing & CRM'], ['leads', 'Leads & Enquiries'], ['analytics', 'Analytics & Performance'], ['reports', 'Reports'], ['team', 'Team & Collaboration'], ['assets', 'Assets & Templates'], ['notifications', 'Notifications'], ['profile', 'Profile & Settings']],
    hidden: ['plan'], highlight: { plan: 'campaigns' },
    panes: { dashboard: paneDashboard, tasks: paneTasks, calendar: paneCalendar, campaigns: paneCampaigns, plan: panePlan, library: paneLibrary, channels: paneChannels, publishing: panePublishing, leads: paneLeads, analytics: paneAnalytics, reports: paneReports, team: paneTeam, assets: paneAssets, notifications: paneNotifications, profile: (P, r) => paneProfile(P, r, false) },
    external: {},
  });
  MKE.goMap = { tasks: 'tasks', approvals: 'tasks', analytics: 'analytics', settings: 'profile', campaigns: 'campaigns', calendar: 'calendar', leads: 'leads', budget: 'campaigns', publishing: 'publishing' };
  window.mktWorkspace = { mkm: MKM, mke: MKE };

  /* ------------------------------------------------------------------ start */
  function init() {
    MKM.watch(); MKE.watch();
    let tries = 0; let touched = false;
    // The older screens may switch to their own Marketing view a moment after sign-in; keep landing on the workspace
    // dashboard until the person touches the page (same pattern as the Production panel).
    const settle = (P, k) => { if (touched) return; const a = document.querySelector('.view.active'); if (!a || ['view-dashboard', 'view-marketing'].includes(a.id)) P.open('dashboard'); if (k < 8) setTimeout(() => settle(P, k + 1), 750); };
    const land = () => {
      const u = me(); if (!u) { if (++tries < 120) setTimeout(land, 250); return; }
      const P = u.tier === 'marketing_manager' ? MKM : u.tier === 'sub_marketer' ? MKE : null; if (!P || land.done) return;
      land.done = true; settle(P, 0);
    };
    document.addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });
    document.addEventListener('keydown', () => { touched = true; }, { capture: true, once: true });
    setTimeout(land, 450);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
