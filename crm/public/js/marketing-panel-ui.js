/* Marketing panels (24 Oct 2026). Takes over the Marketing view for the Digital Marketing Manager (spec 2.15) and the
 * Digital Marketing Executive / Sub Marketer (spec 2.16); other roles see no change. Loaded after app.js.
 *  Manager: tiles (active campaigns, to approve, content to review, scheduled this week, leads 30 days, not contacted,
 *  poor / duplicate, near budget), campaign performance with budget, spend, cost per lead and ROI, approve / launch /
 *  log spend / complete, content review and publish, assign work to executives, lead quality and sales handover.
 *  Executive: own content (drafts, waiting, to publish, rejected, published), new content with a reviewer, submit and
 *  publish after approval, own campaigns' leads and conversion (no financial figures), flag lead quality.
 * Data: /api/marketing-panel; campaign and content actions reuse /api/marketing (its rules stay in force). */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const tier = () => (me() || {}).tier;
  const isMkt = () => ['marketing_manager', 'sub_marketer','sales_manager','management_viewer'].includes(tier());
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const fmtDay = (v) => { if (!v) return '—'; const d = /^\d+$/.test(String(v)) ? new Date(Number(v)) : new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }); };
  const fmtWhen = (v) => { const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? String(v || '—') : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const P = {
    rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>', users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>', gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>', send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    done: '<path d="M20 6 9 17l-5-5"/>', list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  const M_TILES = [['active', 'Active campaigns', 'rocket', 'blue', 'running now', 'campaigns'], ['to_approve', 'Campaigns to approve', 'check', 'purple', 'budget requests', 'campaigns'], ['content_to_review', 'Content to review', 'eye', 'amber', 'waiting for you', 'content'],
    ['scheduled_week', 'Scheduled this week', 'cal', 'teal', 'approved content', 'content'], ['leads_30d', 'Marketing leads', 'users', 'green', 'last 30 days', 'leads'], ['not_contacted', 'Not yet contacted', 'phone', 'red', 'handover to sales', 'leads'],
    ['poor_or_duplicate', 'Poor or duplicate', 'flag', 'amber', 'flagged leads', 'leads'], ['near_budget', 'Near budget', 'gauge', 'red', '80% or more spent', 'campaigns']];
  const E_TILES = [['drafts', 'My drafts', 'edit', 'slate', 'not yet submitted', 'content'], ['waiting', 'Waiting for approval', 'send', 'purple', 'with the reviewer', 'content'], ['to_publish', 'Approved to publish', 'check', 'green', 'publish on schedule', 'content'],
    ['rejected', 'To revise', 'x', 'red', 'reviewer asked for changes', 'content'], ['published', 'Published', 'done', 'teal', 'all time', 'content'], ['my_campaigns', 'My campaigns', 'rocket', 'blue', 'requested by you', 'campaigns'],
    ['leads_to_review', 'Leads to review', 'users', 'amber', 'quality not marked', 'leads'], ['flagged', 'Flagged leads', 'flag', 'slate', 'poor or duplicate', 'leads']];
  const V_TILES = [['campaigns','Visible campaigns','rocket','blue','in your access scope','campaigns'],['active_campaigns','Active campaigns','check','green','approved or running','campaigns'],['leads_30d','Marketing enquiries','users','purple','last 30 days','campaigns'],['quotations','Quotations','list','teal','attributed to campaigns','campaigns'],['confirmed_orders','Confirmed orders','done','green','CRM confirmed only','campaigns'],['content_published','Published content','cal','slate','visible calendar items','reports']];
  const TABS = [['overview', 'Overview'], ['campaigns', 'Campaigns'], ['content', 'Content calendar'], ['leads', 'Leads'], ['team', 'Team'], ['feedback', 'Feedback']];
  const PLAN_TABS = [['strategy', 'Strategy & Plans'], ['work', 'Channel Work'], ['budget', 'Budget & Costs'], ['optimization', 'Optimization'], ['reports', 'Reports']];
  const CS = { requested: ['Requested', 'purple'], approved: ['Approved', 'green'], rejected: ['Rejected', 'late'], active: ['Active', 'blue'], completed: ['Completed', 'slate'], cancelled: ['Cancelled', 'slate'] };
  const KS = { draft: ['Draft', 'slate'], pending_approval: ['Waiting for approval', 'purple'], approved: ['Approved', 'green'], rejected: ['Changes asked', 'late'], published: ['Published', 'teal'] };
  const pill = (map, k) => { const [l, t] = map[k] || [k || '—', 'slate']; return `<span class="prod-pill prod-p-${t}">${esc(l)}</span>`; };
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat">${`<thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>`}<tbody>${rows.join('')}</tbody></table></div>`;

  let st = { tab: 'overview', filter: null, reviewers: null };
  let d = null; let wp = null; let reportData = null; let workplanError = null; let busy = false; let reloadPending = false;

  function root() {
    const v = document.getElementById('view-marketing'); if (!v) return null;
    let r = document.getElementById('mktRoot');
    if (!r) { r = document.createElement('div'); r.id = 'mktRoot'; r.className = 'prod-root mkt-root'; v.insertBefore(r, v.firstChild); }
    v.classList.add('mkt-on'); return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    const mgr = tier() === 'marketing_manager'; const viewer=['sales_manager','management_viewer'].includes(tier());
    const title=String((me()||{}).designation||'');
    const specialty=/\bseo\b/i.test(title)?'SEO Executive':/\bads? executive\b|paid media/i.test(title)?'Ads Executive':/\bdesigner\b|graphic design/i.test(title)?'Designer':/video editor|\bvideo producer\b/i.test(title)?'Video Editor':/website admin|web admin|web administrator/i.test(title)?'Website Admin':null;
    r.innerHTML = `<header class="prod-head"><div><h1>${viewer?'Marketing Overview':mgr ? 'Marketing' : specialty?`${esc(specialty)} Work`:'My Marketing Work'}</h1><p class="prod-sub">${viewer?'Read-only marketing and CRM performance within your access scope.':mgr ? 'Campaigns and budgets, content approvals, team tasks, and the quality and handover of marketing leads.' : specialty?`Your assigned ${esc(specialty)} tasks, matching channel data, and work evidence.`:'Your content tasks and approvals, your campaigns and the quality of the enquiries they bring in.'}</p></div>
      ${viewer?'':`<div class="prod-head-ctl"><button type="button" class="btn btn-ghost prod-btn" id="mktNewCampaign">${icon('rocket', 16)} Request a campaign</button></div>`}</header>
      <div id="mktStatus" role="status" aria-live="polite"></div>
      <div class="prod-kpis" id="mktKpis" aria-label="Work queues"></div><div id="mktChips"></div>
      <div class="prod-tabs" role="tablist" aria-label="Marketing sections" id="mktTabs"></div>
      <section class="card prod-pane" id="mktPane" role="tabpanel"></section>`;
    document.getElementById('mktNewCampaign')?.addEventListener('click', () => document.getElementById('newCampaignBtn')?.click());
  }
  function say(t, tone) { const el = document.getElementById('mktStatus'); if (el) { el.className = t ? `prod-status prod-status-${tone || 'info'}` : ''; el.textContent = t || ''; } }
  async function load() {
    if (busy) { reloadPending = true; return; } busy = true;
    if (!d) document.getElementById('mktKpis').innerHTML = '<div class="prod-kpi prod-skel"></div>'.repeat(8);
    try {
      d = await api('/marketing-panel');
      try { wp = await api('/marketing-panel/workplan'); workplanError = null; }
      catch (e) { wp = null; workplanError = e.message || 'Could not load the work plan.'; }
      reportData = null;
      say(''); render();
    }
    catch (e) { say(e.status === 403 ? 'You do not have access to the Marketing panel.' : `Could not load the Marketing panel: ${e.message || 'error'}.`, 'error'); }
    finally { busy = false; if(reloadPending){reloadPending=false;setTimeout(()=>{void load();},0);} }
  }
  async function act(path, opts, ok) {
    const e = document.getElementById('mktErr'); if (e) e.textContent = '';
    try { const out = await api(path, opts); if (ok && typeof toast === 'function') toast(ok, 'ok'); await load(); return out || true; }
    catch (x) { const el = document.getElementById('mktErr'); if (el) el.textContent = x.message || 'Could not save.'; else say(x.message, 'error'); return null; }
  }
  // Feedback from the team (1 Dec 2026, owner: "Send Feedback must reach the digital marketer").
  async function loadFeedback() {
    const box = document.getElementById('mktFeedback'); if (!box) return;
    let r; try { r = await api('/staff-feedback'); } catch (e) { box.textContent = e.message || 'Could not load the feedback.'; return; }
    const when = (ms) => new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const stars = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');
    const items = r.items || [];
    box.innerHTML = `<p class="prod-muted">Feedback sent by the team from their profile menu (Send Feedback). ${r.counts.new} new · ${r.counts.seen} seen · ${r.counts.done} done.</p>
      ${items.length ? items.map((f) => `<article class="mkt-fb ${esc(f.status)}" data-fb="${f.id}">
        <header><b>${esc(f.topic_label)}</b> <span class="prod-muted">· ${esc(f.user_name || '')}${f.user_tier ? ` (${esc(String(f.user_tier).replace(/_/g, ' '))})` : ''}${f.state ? ` · ${esc(f.state)}` : ''} · ${esc(when(f.created_at))}</span>
          ${f.rating ? `<span class="mkt-fb-stars" title="${f.rating} of 5">${stars(f.rating)}</span>` : ''}<span class="mkt-fb-st">${esc(f.status)}</span></header>
        <p>${esc(f.message)}</p>
        ${r.can_manage ? `<div class="mkt-fb-act"><input class="prod-stage-in" maxlength="1000" placeholder="Reply (optional)" value="${esc(f.reply || '')}" data-fb-reply>
          <button type="button" class="prod-act" data-fb-st="seen">Mark seen</button><button type="button" class="prod-act prod-act-ok" data-fb-st="done">Reply &amp; done</button></div>`
          : f.reply ? `<p class="prod-muted">Marketing: ${esc(f.reply)}</p>` : ''}
      </article>`).join('') : '<p class="prod-muted">No feedback yet.</p>'}`;
    box.querySelectorAll('[data-fb-st]').forEach((b) => { b.onclick = async () => {
      const art = b.closest('[data-fb]');
      try { await api(`/staff-feedback/${art.dataset.fb}`, { method: 'PATCH', body: { status: b.dataset.fbSt, reply: art.querySelector('[data-fb-reply]').value } }); if (typeof toast === 'function') toast('Saved; the sender is told', 'ok'); loadFeedback(); }
      catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); }
    }; });
  }

  function render() {
    const mgr = d.role === 'manager', viewer=d.role==='viewer'; const k = d.kpis;
    // 25 Nov 2026: a manager who cannot give the final approval recommends; the tile counts the requests still to recommend on.
    const finalOk = typeof window.mayGiveFinalApproval === 'function' ? window.mayGiveFinalApproval() : true;
    const T = mgr ? M_TILES.map((t) => (t[0] === 'to_approve' && !finalOk ? ['to_recommend', 'Campaigns to recommend', t[2], t[3], 'budget requests for the Super Admin', t[5]]
      : t[0] === 'near_budget' ? [t[0], t[1], t[2], t[3], `${d.budget_warn_pct || 80}% or more spent`, t[5]] : t)) : viewer?V_TILES:E_TILES;
    document.getElementById('mktKpis').innerHTML = T.map(([key, label, ic, tone, foot, tab]) => `<button type="button" class="prod-kpi prod-t-${tone} ${st.filter === key ? 'active' : ''}" data-k="${key}" data-tab="${tab}">
      <span class="prod-kpi-ic">${icon(ic, 20)}</span><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(label)}</span><span class="prod-kpi-v">${num(k[key])}</span><span class="prod-kpi-f">${esc(foot)}</span></span></button>`).join('');
    document.querySelectorAll('#mktKpis [data-k]').forEach((b) => b.addEventListener('click', () => { st.filter = st.filter === b.dataset.k ? null : b.dataset.k; st.tab = b.dataset.tab; render(); }));
    document.getElementById('mktChips').innerHTML = mgr ? `<ul class="prod-chips"><li class="prod-chip"><b>${inr(k.spend_active)}</b> spent on approved and active campaigns</li></ul>` : '';
    const visibleTabs = mgr ? [...TABS, ...PLAN_TABS] : viewer?[TABS[0],TABS[1],PLAN_TABS[0],PLAN_TABS[4]]:[...TABS, ...PLAN_TABS.filter(([key]) => key !== 'budget' && key !== 'strategy')];
    document.getElementById('mktTabs').innerHTML = visibleTabs.map(([key, label]) => `<button type="button" role="tab" id="mktTab-${key}" aria-selected="${st.tab === key}" aria-controls="mktPane" class="prod-tab ${st.tab === key ? 'on' : ''}" data-t="${key}">${esc(label)}</button>`).join('');
    document.querySelectorAll('#mktTabs [data-t]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.t; st.filter = null; render(); }));
    const pane = document.getElementById('mktPane'); pane.setAttribute('aria-labelledby', `mktTab-${st.tab}`);
    const planPanes = { strategy: strategyPane, work: workPane, budget: budgetPane, optimization: optimizationPane, reports: reportsPane };
    pane.innerHTML = (st.tab === 'feedback' ? '<div id="mktFeedback">Loading…</div>' : st.tab === 'team' ? '<div id="mktTeam" class="mkt-team">Loading…</div>' : st.tab === 'content' ? contentPane() : st.tab === 'leads' ? leadsPane() : st.tab === 'overview' ? overviewPane() : planPanes[st.tab] ? planPanes[st.tab]() : campaignsPane()) + '<div class="prod-err" id="mktErr" role="alert"></div>';
    wire();
    // Team board, discussion threads, budget increases (public/js/marketing-collab-ui.js, 4 Nov 2026).
    if (window.mktCollab) window.mktCollab.afterRender(st.tab, d, () => { load(); });
    // 5 Dec 2026 (Claude): team report, budget by month, repeating tasks, content type names (public/js/marketing-extras-ui.js).
    if (window.mktExtras) window.mktExtras.afterRender(st.tab, d, wp, () => { load(); });
    if (st.tab === 'feedback') loadFeedback();
    // 5 Dec 2026 (Claude): load the reports once - loadReports() calls render(), so loading on every render looped (~6 redraws and API calls a second).
    if (st.tab === 'reports' && !reportData && !reportsLoading) loadReports();
  }
  const filterNote = (label) => (st.filter ? `<p class="prod-muted">Showing: ${esc(label)} · <button type="button" class="prod-link" id="mktClear">show all</button></p>` : '');

  function overviewPane() {
    const mgr=d.role==='manager'; const campaigns=d.campaigns||[]; const sum=(key)=>campaigns.reduce((s,c)=>s+(Number(c[key])||0),0);
    const leads=sum('leads'), qualified=sum('qualified'), orders=sum('confirmed_orders'), spend=mgr?(Number(wp?.financial_totals?.spend??sum('spent'))||0):0, revenue=mgr?(Number(wp?.financial_totals?.revenue??sum('won_value'))||0):0;
    const leadTarget=Number((wp?.plans||[]).reduce((s,p)=>s+(Number(p.lead_target)||0),0))||sum('expected_leads'), revenueTarget=mgr?(Number(wp?.financial_totals?.revenue_target)||campaigns.reduce((s,c)=>s+(Number(c.expected_revenue)||0),0)):0;
    const tiles=[['Enquiries',num(leads),`${num(qualified)} qualified`],['Quotations',num(sum('quotations')),'from attributed enquiries'],['Confirmed orders',num(orders),'CRM confirmed orders']];
    if(mgr) tiles.push(['Spend',inr(spend),`${inr(Number(wp?.financial_totals?.approved_budget)||sum('approved_budget'))} total approved`],['Revenue',inr(revenue),`${revenueTarget?`${Math.round(revenue/revenueTarget*100)}% of target`: 'target not set'}`],['Revenue return (not profit ROI)',spend?`${Math.round((revenue-spend)/spend*100)}%`:'—',`ROAS ${spend?(revenue/spend).toFixed(2):'—'}×`]);
    else tiles.push(['My assigned work',num(wp?.items?.length||0),'channel tasks'],['Content due',num(wp?.kpis?.content_due||0),'next 7 days'],['Content published',num((d.content||[]).filter((x)=>x.mine&&x.status==='published').length),'your published items']);
    const groups=new Map();
    for(const c of campaigns){const g=groups.get(c.channel)||{channel:c.channel,campaigns:0,leads:0,qualified:0,quotations:0,orders:0,revenue:0,spend:0};g.campaigns++;g.leads+=Number(c.leads)||0;g.qualified+=Number(c.qualified)||0;g.quotations+=Number(c.quotations)||0;g.orders+=Number(c.confirmed_orders)||0;if(mgr){g.revenue+=Number(c.won_value)||0;g.spend+=Number(c.spent)||0;}groups.set(c.channel,g);}
    return `<h2>Digital marketing overview</h2><p class="prod-muted">Campaigns, content, CRM funnel and team work in one view. Order counts come from confirmed CRM orders.</p><div class="prod-kpis mkt-summary">${tiles.map(([label,value,foot])=>`<article class="prod-kpi"><span class="prod-kpi-l">${esc(label)}</span><strong class="prod-kpi-v">${esc(value)}</strong><span class="prod-kpi-f">${esc(foot)}</span></article>`).join('')}</div><p class="prod-muted">Lead target: ${leadTarget?`${num(leads)} / ${num(leadTarget)} (${Math.round(leads/leadTarget*100)}%)`:'not set'}${mgr&&revenueTarget?` · Revenue target: ${inr(revenue)} / ${inr(revenueTarget)}`:''}</p><h3>Channel contribution</h3>${groups.size?table(['Channel','Campaigns','Enquiries','Qualified','Quotations','Confirmed orders',...(mgr?['Spend','Revenue','ROAS']:[])],[...groups.values()].map((x)=>`<tr><th scope="row">${esc(x.channel)}</th><td>${num(x.campaigns)}</td><td>${num(x.leads)}</td><td>${num(x.qualified)}</td><td>${num(x.quotations)}</td><td>${num(x.orders)}</td>${mgr?`<td>${inr(x.spend)}</td><td>${inr(x.revenue)}</td><td>${x.spend?(x.revenue/x.spend).toFixed(2):'—'}×</td>`:''}</tr>`)):'<div class="prod-empty">No campaigns in your role scope yet.</div>'}<p class="prod-muted">Gross margin is not included in the Marketing role data. It remains in the restricted finance workflow.</p>`;
  }

  const localDate = () => { const d0 = new Date(); return `${d0.getFullYear()}-${String(d0.getMonth()+1).padStart(2,'0')}-${String(d0.getDate()).padStart(2,'0')}`; };
  const workplanUnavailable = () => `<div class="prod-empty">The marketing work plan is unavailable. ${esc(workplanError || 'Refresh the panel and try again.')}</div>`;
  const planSelect = (id, label) => `<label class="prod-f"><span>${esc(label)}</span><select id="${id}"><option value="">Choose a plan</option>${(wp?.plans || []).map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('')}</select></label>`;
  const channelSelect = (id, label = 'Channel') => `<label class="prod-f"><span>${esc(label)}</span><select id="${id}">${(wp?.channels || []).map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>`;
  const teamSelect = (id, label = 'Owner') => `<label class="prod-f"><span>${esc(label)}</span><select id="${id}"><option value="">Unassigned</option>${(d?.executives || []).map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.designation?` · ${esc(x.designation)}`:''}</option>`).join('')}</select></label>`;
  const channelMetricField = (def, value = '') => {
    const [key,label,type,options] = def; const name = `cm_${key}`;
    const input = type === 'select' ? `<select name="${name}"><option value="">Choose</option>${options.map((x)=>`<option ${value===x?'selected':''}>${esc(x)}</option>`).join('')}</select>`
      : type === 'text' ? `<textarea rows="2" name="${name}" maxlength="1000">${esc(value||'')}</textarea>`
        : `<input type="number" min="0" step="any" name="${name}" value="${value==null?'':esc(value)}">`;
    return field(label,input);
  };

  const strategyPane = () => {
    if (!wp) return workplanUnavailable();
    const mgr = wp.role === 'manager';
    return `${mgr ? `<h2>Strategy &amp; master plan</h2><p class="prod-muted">Set the goal, product, audience, geography, research and dates. Create the strategy before assigning channel work.</p>
      <form class="prod-form mkt-work-form" id="mktPlanForm">${field('Plan name', '<input required maxlength="180" id="mpTitle">', 'mkt-f-lg')}${field('Planning cycle', `<select id="mpCycle">${wp.planning_cycles.map((x)=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select>`)}${field('Start date', '<input required type="date" id="mpStart">')}${field('End date', '<input required type="date" id="mpEnd">')}
      ${field('Product / category', '<input maxlength="300" id="mpProduct">')}${field('Industry', '<input maxlength="1000" id="mpIndustries">')}${field('Target audience / personas', '<input maxlength="2000" id="mpAudience">')}${field('Geography', `<input maxlength="300" id="mpGeo" value="${esc((me() || {}).state || 'All India')}">`)}
      ${field('Business goals', '<textarea rows="2" maxlength="4000" id="mpGoals"></textarea>', 'prod-f-wide')}${field('Competitor research', '<textarea rows="2" maxlength="4000" id="mpCompetitors"></textarea>', 'prod-f-wide')}${field('Keyword research', '<textarea rows="2" maxlength="4000" id="mpKeywords"></textarea>', 'prod-f-wide')}
      <fieldset class="mkt-objectives prod-f-wide"><legend>Channel objectives</legend><div class="prod-form">${wp.primary_channels.map((c,i)=>field(c,`<input maxlength="500" data-channel-objective="${esc(c)}" placeholder="${['Search visibility and organic enquiries','Audience reach and qualified leads','Search conversions and acquisition cost','Views, watch time and product interest','Site health, form conversion and enquiries','Reach, engagement and response quality'][i]}">`)).join('')}</div></fieldset>
      ${field('Lead target', '<input type="number" min="0" step="1" id="mpLeadTarget">')}${field('Revenue target (₹)', '<input type="number" min="0" step="0.01" id="mpRevenueTarget">')}<button class="btn btn-primary prod-btn-primary" type="submit">Save plan</button></form>` : ''}
      <h3>Plans</h3>${wp.plans.length ? `<ul class="prod-recs">${wp.plans.map((p) => `<li><div class="prod-rec-h"><b>${esc(p.title)}</b>${pill({draft:['Draft','slate'],active:['Active','green'],paused:['Paused','amber'],completed:['Completed','teal']},p.status)}<span class="prod-muted">${esc(p.planning_cycle||'monthly')} · ${esc(p.start_date)} – ${esc(p.end_date)} · ${esc(p.geography || 'All India')}</span></div>
        <p>${esc(p.business_goals || p.product_category || 'No strategy notes entered yet.')}</p><p class="prod-muted">${p.product_category ? `Product: ${esc(p.product_category)} · ` : ''}${p.target_audience ? `Audience: ${esc(p.target_audience)} · ` : ''}Lead target: ${p.lead_target == null ? 'not set' : num(p.lead_target)}${wp.financial ? ` · Revenue target: ${p.revenue_target == null ? 'not set' : inr(p.revenue_target)}` : ''}</p>
        ${Object.keys(p.channel_objectives||{}).length?`<details><summary>Channel objectives</summary><ul>${Object.entries(p.channel_objectives).map(([c,o])=>`<li><b>${esc(c)}:</b> ${esc(o)}</li>`).join('')}</ul></details>`:''}
        ${mgr ? `<div class="prod-inline"><label class="prod-f"><span>Plan status</span><select data-plan-status="${esc(p.id)}"><option value="draft" ${p.status==='draft'?'selected':''}>Draft</option><option value="active" ${p.status==='active'?'selected':''}>Active</option><option value="paused" ${p.status==='paused'?'selected':''}>Paused</option><option value="completed" ${p.status==='completed'?'selected':''}>Completed</option></select></label></div>` : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No plans yet.</div>'}
      ${mgr && wp.plans.length && wp.campaigns.length ? `<h3>Link an existing campaign to a plan</h3><form class="prod-form" id="mktPlanCampaignForm">${planSelect('mpLinkPlan','Plan')}${field('Campaign', `<select id="mpLinkCampaign">${wp.campaigns.map((c)=>`<option value="${esc(c.id)}">${esc(c.title)} · ${esc(c.status)}</option>`).join('')}</select>`)}<button class="btn btn-ghost prod-btn" type="submit">Link campaign</button></form>` : ''}`;
  };

  const workPane = () => {
    if (!wp) return workplanUnavailable();
    const mgr = wp.role === 'manager';
    const form = mgr && wp.plans.length ? `<h2>Assign channel work</h2><form class="prod-form mkt-work-form" id="mktWorkForm">${planSelect('mwPlan','Plan')}${channelSelect('mwChannel')}${field('Work type', `<select id="mwType">${wp.work_types.map((x)=>`<option>${esc(x)}</option>`).join('')}</select>`)}${field('Linked CRM campaign', `<select id="mwCampaign"><option value="">No campaign</option>${wp.campaigns.map((c)=>`<option value="${esc(c.id)}">${esc(c.title)} · ${esc(c.status)}</option>`).join('')}</select>`)}${teamSelect('mwOwner')}
      ${field('Task title', '<input required maxlength="180" id="mwTitle">', 'mkt-f-lg')}${field('Due date', '<input type="date" id="mwDue">')}${field('Priority', `<select id="mwPriority">${wp.priorities.map((x)=>`<option>${esc(x)}</option>`).join('')}</select>`)}${field('Brief / objective', '<textarea rows="2" maxlength="4000" id="mwBrief"></textarea>', 'prod-f-wide')}${field('Channel checklist (edit as needed)', '<textarea rows="5" maxlength="5000" id="mwChecklist"></textarea>', 'prod-f-wide')}${field('Source URL', '<input type="url" maxlength="500" id="mwUrl">')}<button class="btn btn-primary prod-btn-primary" type="submit">Assign work</button></form>` : '';
    const items = wp.items;
    return `${form}<h2>${mgr ? 'Channel work' : 'My assigned work'}</h2><p class="prod-muted">Work through the channel checklist, record daily performance, and attach evidence. Platform figures are entered manually until integrations are configured. Specialist titles such as SEO Executive, Ads Executive, Designer, Video Editor, and Website Admin come from each staff member’s CRM designation.</p>${items.length ? `<ul class="prod-recs">${items.map((x)=>`<li><div class="prod-rec-h"><b>${esc(x.title)}</b><span class="prod-pill prod-p-blue">${esc(x.channel)} · ${esc(x.work_type)}</span>${x.campaign_id?`<span class="prod-muted">${esc(wp.campaigns.find((c)=>String(c.id)===String(x.campaign_id))?.title||x.campaign_id)}</span>`:''}<span class="prod-muted">${esc(x.owner || 'Unassigned')}${x.owner_designation?` · ${esc(x.owner_designation)}`:''} · due ${esc(x.due_date || 'not set')}</span></div><p>${esc(x.brief || '')}</p>${x.checklist?.length ? `<ul class="mkt-checklist">${x.checklist.map((v,i)=>`<li><label><input type="checkbox" data-checklist-id="${esc(x.id)}" data-check-index="${i}" ${v.done?'checked':''}><span>${esc(v.text)}</span></label></li>`).join('')}</ul>`:''}${x.source_url ? `<p><a href="${esc(x.source_url)}" target="_blank" rel="noopener noreferrer">Open source / campaign page</a></p>`:''}
      <div class="prod-inline"><label class="prod-f"><span>Status</span><select data-work-status="${esc(x.id)}">${(mgr?wp.statuses:['in_progress','in_review','done','blocked']).map((s)=>`<option value="${esc(s)}" ${s===x.status?'selected':''}>${esc(s.replace(/_/g,' '))}</option>`).join('')}</select></label>${x.evidence_url ? `<a href="${esc(x.evidence_url)}" target="_blank" rel="noopener noreferrer">Evidence</a>`:''}</div>
      <form class="prod-inline" data-evidence="${esc(x.id)}"><label class="prod-f"><span>Evidence URL</span><input type="url" name="evidence_url" maxlength="500" value="${esc(x.evidence_url||'')}" placeholder="https://..."></label><button class="prod-act" type="submit">Save evidence</button></form>
      <details class="mkt-metrics"><summary>Log daily channel metrics</summary><form class="prod-form" data-metrics="${esc(x.id)}">${field('Date', `<input type="date" name="metric_date" value="${localDate()}" required>`)}${field('Impressions', '<input type="number" min="0" step="1" name="impressions" value="0">')}${field('Clicks', '<input type="number" min="0" step="1" name="clicks" value="0">')}${field('Leads', '<input type="number" min="0" step="1" name="leads" value="0">')}${field('Conversions', '<input type="number" min="0" step="1" name="conversions" value="0">')}${mgr && !x.campaign_id ? field('Spend (₹)', '<input type="number" min="0" step="0.01" name="spend" value="0">') : ''}${x.campaign_id?'<p class="prod-muted">Spend is logged on the linked campaign to enforce the approved budget.</p>':''}${(wp.metric_fields[x.channel]||[]).map((f)=>channelMetricField(f,(wp.metrics.find((m)=>m.work_item_id===x.id)||{}).channel_metrics?.[f[0]])).join('')}${field('Notes', '<input maxlength="1000" name="notes">')}<button class="prod-act prod-act-ok" type="submit">Save metrics</button></form></details></li>`).join('')}</ul>` : '<div class="prod-empty">No work items assigned to this account.</div>'}`;
  };

  const budgetPane = () => {
    if (!wp) return workplanUnavailable();
    if (!wp.financial) return '<div class="prod-empty">Budget figures are restricted to Marketing Managers and Super Admin.</div>';
    const isAdmin = tier() === 'super_admin' || (me() || {}).role === 'admin';
    return `<h2>Budget plan &amp; financial control</h2><p class="prod-muted">Managers request allocations. Super Admin makes the final approval. Costs require an approved allocation and are checked against its remaining amount.</p>
      ${wp.plans.length ? `<form class="prod-form mkt-work-form" id="mktBudgetForm">${planSelect('mbPlan','Plan')}${field('Month', `<input type="month" id="mbMonth" value="${localDate().slice(0,7)}" required>`)}${channelSelect('mbChannel')}${field('Planned budget (₹)', '<input type="number" min="0.01" step="0.01" id="mbAmount" required>')}${field('Reason / expected result', '<input maxlength="1000" id="mbReason" required>')}<button class="btn btn-primary prod-btn-primary" type="submit">Request allocation</button></form>` : ''}
      <h3>Allocations</h3>${wp.allocations.length ? table(['Plan','Month','Channel','Planned','Approved','Actual','Remaining','Status','Action'], wp.allocations.map((a)=>`<tr><th scope="row">${esc((wp.plans.find((p)=>p.id===a.plan_id)||{}).title||a.plan_id)}</th><td>${esc(a.budget_month)}</td><td>${esc(a.channel)}</td><td>${inr(a.planned_amount)}</td><td>${a.approved_amount==null?'—':inr(a.approved_amount)}</td><td>${inr(a.actual_spend)}</td><td>${a.remaining==null?'—':inr(a.remaining)}</td><td>${esc(a.status)}</td><td>${isAdmin && a.status==='requested' ? `<input class="prod-stage-in mkt-in" type="number" min="0.01" step="0.01" id="mktBA-${esc(a.id)}" value="${esc(a.planned_amount)}"><button type="button" class="prod-act prod-act-ok" data-budget-decision="${esc(a.id)}" data-decision="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-budget-decision="${esc(a.id)}" data-decision="rejected">Reject</button>`:!isAdmin&&a.status==='approved'?`<form class="mkt-revision-form" data-revision="${esc(a.id)}"><input type="number" name="requested_amount" min="0.01" step="0.01" placeholder="Increase ₹"><input name="reason" maxlength="1000" required placeholder="Reason"><button class="prod-act" type="submit">Request increase</button></form>`:''}</td></tr>`)) : '<div class="prod-empty">No budget requests yet.</div>'}
      <h3>Reallocation approvals</h3>${wp.revisions.length ? table(['Plan','Month','Channel','Requested increase','Status','Reason','Action'],wp.revisions.map((r)=>`<tr><td>${esc((wp.plans.find((p)=>p.id===r.plan_id)||{}).title||r.plan_id)}</td><td>${esc(r.budget_month)}</td><td>${esc(r.channel)}</td><td>${inr(r.requested_amount)}</td><td>${esc(r.status)}</td><td>${esc(r.reason)}</td><td>${isAdmin&&r.status==='requested'?`<button type="button" class="prod-act prod-act-ok" data-revision-decision="${esc(r.id)}" data-decision="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-revision-decision="${esc(r.id)}" data-decision="rejected">Reject</button>`:esc(r.decision_reason||'—')}</td></tr>`)):'<p class="prod-muted">No budget increase requests.</p>'}
      ${wp.allocations.some((a)=>a.status==='approved') ? `<h3>Record an agency or production cost</h3><form class="prod-form" id="mktCostForm">${planSelect('mcPlan','Plan')}${field('Month', `<input type="month" id="mcMonth" value="${localDate().slice(0,7)}" required>`)}${channelSelect('mcChannel')}${field('Cost type', `<select id="mcCostType">${wp.cost_types.map((x)=>`<option>${esc(x)}</option>`).join('')}</select>`)}${field('Amount before GST (₹)', '<input type="number" min="0.01" step="0.01" id="mcAmount" required>')}${field('GST amount (₹)', '<input type="number" min="0" step="0.01" id="mcGst" value="0">')}${field('Invoice reference', '<input maxlength="120" id="mcInvoice">')}${field('Payment status', '<select id="mcPayStatus"><option value="unpaid">Unpaid</option><option value="paid">Paid</option></select>')}${field('Paid date', '<input type="date" id="mcPaid">')}${field('Note', '<input maxlength="1000" id="mcNotes" required>')}<button class="btn btn-ghost prod-btn" type="submit">Record cost</button></form>` : ''}
      <h3>Recorded costs</h3>${wp.costs.length ? table(['Plan','Month','Channel','Type','Amount','GST','Total','Payment','Invoice','Paid date','Note'],wp.costs.map((c)=>`<tr><td>${esc((wp.plans.find((p)=>p.id===c.plan_id)||{}).title||c.plan_id)}</td><td>${esc(c.budget_month)}</td><td>${esc(c.channel)}</td><td>${esc(c.cost_type)}</td><td>${inr(c.amount)}</td><td>${inr(c.gst_amount)}</td><td>${inr(Number(c.amount)+Number(c.gst_amount))}</td><td>${esc(c.payment_status||'unpaid')}</td><td>${esc(c.invoice_ref||'—')}</td><td>${esc(c.paid_date||'—')}</td><td>${esc(c.notes)}</td></tr>`)) : '<div class="prod-empty">No agency or production costs recorded.</div>'}`;
  };

  const optimizationPane = () => {
    if (!wp) return workplanUnavailable();
    const mgr = wp.role === 'manager';
    const form = mgr && wp.plans.length ? `<h2>Plan an optimization</h2><form class="prod-form mkt-work-form" id="mktOptForm">${planSelect('moPlan','Plan')}${field('Review frequency', '<select id="moPeriod"><option>daily</option><option selected>weekly</option><option>monthly</option></select>')}${field('Review date', `<input type="date" id="moDate" value="${localDate()}" required>`)}${field('Optimization action', `<select id="moType">${wp.optimization_types.map((x)=>`<option value="${esc(x)}">${esc(x.replace(/_/g,' '))}</option>`).join('')}</select>`)}${teamSelect('moOwner')}${field('Title', '<input required maxlength="180" id="moTitle">', 'mkt-f-lg')}${field('Hypothesis / reason', '<textarea rows="2" maxlength="2000" id="moHypothesis"></textarea>', 'prod-f-wide')}${field('Due date', '<input type="date" id="moDue">')}<button class="btn btn-primary prod-btn-primary" type="submit">Add review action</button></form>` : '';
    return `${form}<h2>Optimization loop</h2><p class="prod-muted">Record daily, weekly, and monthly decisions such as pause, scale, A/B tests, SEO refresh, retargeting, and conversion improvements.</p>${wp.optimizations.length ? `<ul class="prod-recs">${wp.optimizations.map((x)=>`<li><div class="prod-rec-h"><b>${esc(x.title)}</b><span class="prod-pill prod-p-purple">${esc(x.action_type.replace(/_/g,' '))}</span><span class="prod-muted">${esc(x.review_period)} · ${esc(x.review_date)} · ${esc(x.owner||'Unassigned')}</span></div><p>${esc(x.hypothesis||'')}</p><p class="prod-muted">Decision: ${esc(x.decision||'not recorded')} · Result: ${esc(x.result||'not recorded')}</p><form class="prod-inline" data-opt-update="${esc(x.id)}"><select name="status">${['planned','in_progress','done','blocked','cancelled'].map((s)=>`<option ${s===x.status?'selected':''} value="${s}">${s.replace(/_/g,' ')}</option>`).join('')}</select><input name="decision" maxlength="2000" placeholder="Decision / next step" value="${esc(x.decision||'')}"><input name="result" maxlength="4000" placeholder="Result / learning" value="${esc(x.result||'')}"><button class="prod-act" type="submit">Save review</button></form></li>`).join('')}</ul>` : '<div class="prod-empty">No optimization reviews recorded.</div>'}`;
  };

  const reportsPane = () => {
    if (!wp) return workplanUnavailable();
    if (!reportData) return '<div class="prod-muted">Loading plan and channel reports…</div>';
    if (reportData.error) return `<div class="prod-empty">Could not load reports. ${esc(reportData.error)}</div>`;
    const channels = reportData.channels || [];
    const rows = channels.map((x)=>{const custom=Object.values(x.custom_metrics||{}).map((m)=>`${m.label}: ${m.type==='number'?num(m.value):m.value}`).join(' · ');return `<tr><th scope="row">${esc(x.channel)}</th><td>${num(x.work)}</td><td>${num(x.done)}</td><td>${num(x.impressions)}</td><td>${num(x.clicks)}</td><td>${num(x.leads)}</td><td>${num(x.conversions)}</td>${wp.financial?`<td>${inr(x.spend)}</td>`:''}<td class="prod-wrap">${esc(custom||'—')}</td></tr>`;});
    const planRows = (reportData.plans||[]).map((x)=>`<tr><th scope="row">${esc(x.title)}</th><td>${num(x.leads)}</td><td>${num(x.qualified)}</td><td>${num(x.quotations)}</td><td>${num(x.confirmed_orders)}</td><td>${x.lead_target==null?'—':`${num(x.leads)} / ${num(x.lead_target)}${x.lead_target_pct==null?'':` (${num(x.lead_target_pct)}%)`}`}</td>${wp.financial?`<td>${x.revenue_target==null?'—':inr(x.revenue_target)}</td><td>${inr(x.spend)}</td><td>${inr(x.revenue)}</td><td>${x.roi==null?'—':`${num(x.roi)}% / ${num(x.roas)}×`}</td>`:''}</tr>`);
    const campRows=(reportData.campaigns||[]).map((x)=>`<tr><th scope="row">${esc(x.title||x.id)}</th><td>${esc(x.channel||'—')}</td><td>${num(x.leads)}</td><td>${num(x.qualified)}</td><td>${num(x.quotations)}</td><td>${num(x.confirmed_orders)}</td>${wp.financial?`<td>${inr(x.spent)}</td><td>${inr(x.won_value)}</td><td>${x.roi==null?'—':`${num(x.roi)}% / ${num(x.roas)}×`}</td>`:''}</tr>`);
    const funnelRows=(reportData.attribution||[]).map((x)=>`<tr><th scope="row">${esc(x.source)}</th><td>${esc(x.campaign)}</td><td>${esc(x.campaign_channel||'—')}</td><td>${esc(x.ad_or_utm_detail||'—')}</td><td class="prod-wrap">${x.landing_page_url?`<a href="${esc(x.landing_page_url)}" target="_blank" rel="noopener">${esc(x.landing_page_url)}</a>`:'—'}</td><td>${num(x.leads)}</td><td>${num(x.qualified)}</td><td>${num(x.qualification_rate)}%</td><td>${x.average_response_hours==null?'No contact data':`${num(x.average_response_hours)} hrs`}</td><td>${num(x.quotations)}</td><td>${num(x.lead_to_quotation_rate)}%</td><td>${num(x.confirmed_orders)}</td>${wp.financial?`<td>${inr(x.revenue)}</td>`:''}</tr>`);
    const lostRows=(reportData.lost_reasons||[]).map((x)=>`<tr><th scope="row">${esc(x.reason)}</th><td>${num(x.count)}</td></tr>`);
    const landingRows=(reportData.landing_pages||[]).map((x)=>`<tr><th scope="row">${esc(x.campaign)}</th><td class="prod-wrap"><a href="${esc(x.landing_page_url)}" target="_blank" rel="noopener">${esc(x.landing_page_url)}</a></td><td>${num(x.leads)}</td><td>${num(x.qualified)}</td><td>${num(x.quotations)}</td><td>${num(x.confirmed_orders)}</td></tr>`);
    const forecastRows=(reportData.campaigns||[]).filter(x=>wp.financial).map(x=>`<tr><th scope="row">${esc(x.title||x.id)}</th><td>${x.expected_leads==null?'—':num(x.expected_leads)}</td><td>${num(x.leads)}</td><td>${x.forecast_leads==null?'—':num(x.forecast_leads)}</td><td>${x.lead_variance==null?'—':num(x.lead_variance)}</td><td>${x.expected_revenue==null?'—':inr(x.expected_revenue)}</td><td>${inr(x.quotation_value)}</td><td>${x.forecast_pipeline_value==null?'—':inr(x.forecast_pipeline_value)}</td><td>${x.pipeline_variance==null?'—':inr(x.pipeline_variance)}</td><td>${inr(x.won_value)}</td><td>${x.forecast_revenue==null?'—':inr(x.forecast_revenue)}</td><td>${x.approved_budget==null?'—':inr(x.approved_budget)}</td><td>${x.forecast_spend==null?'—':inr(x.forecast_spend)}</td><td>${x.spend_variance==null?'—':inr(x.spend_variance)}</td></tr>`);
    const alertRows=(reportData.alerts||[]).map(x=>`<li><b>${esc(x.title)}</b><div class="prod-muted">${esc(x.detail)}</div></li>`);
    const cm = reportData.content_metrics || {};
    const rankRows=(items)=>items?.length?table(['Content','Channel','Reach','Engagements','Engagement rate','Leads'],items.map(x=>`<tr><th scope="row">${esc(x.title)}</th><td>${esc(x.channel)}</td><td>${num(x.reach)}</td><td>${num(x.engagements)}</td><td>${num(x.engagement_rate)}%</td><td>${num(x.leads)}</td></tr>`)):'<p class="prod-muted">Record published-content results to rank posts.</p>';
    const schedules=reportData.schedules||[];
    const scheduleRows=schedules.length?schedules.map(s=>`<li><div class="prod-rec-h"><b>${esc(s.frequency==='weekly'?`Every ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][s.run_day]}`:`Monthly on day ${s.run_day}`)} · ${esc(String(s.format).toUpperCase())}</b><span class="prod-pill ${s.active?'prod-p-green':'prod-p-slate'}">${s.active?'Active':'Paused'}</span><span class="prod-muted">Next: ${esc(new Date(s.next_run_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))} · email ${s.email_enabled?'on':'off'}</span></div>${d.role==='viewer'?'':`<div class="prod-inline"><button type="button" class="prod-act" data-report-run="${esc(s.id)}">Generate now</button><button type="button" class="prod-act" data-report-toggle="${esc(s.id)}" data-active="${s.active?'1':'0'}">${s.active?'Pause':'Resume'}</button></div>`}${s.runs?.length?`<ul>${s.runs.map(r=>`<li>${esc(r.file_name||r.id)} · ${esc(r.status)} · email ${esc(r.delivery_status)} ${r.artifact!==null?`<a href="/api/marketing-panel/report-runs/${encodeURIComponent(r.id)}/download">Download</a>`:''}${r.error?` · ${esc(r.error)}`:''}</li>`).join('')}</ul>`:'<p class="prod-muted">No reports generated yet.</p>'}</li>`).join(''):'<li class="prod-muted">No scheduled reports.</li>';
    const scheduleForm=`<h3>Schedule an automatic report</h3><p class="prod-muted">The report is generated and saved here. If you enable email, it goes only to your own CRM email address (${esc((me()||{}).email||'not on file')}). Financial data follows your role access.</p><form class="prod-form mkt-work-form" id="mktScheduleForm">${field('Frequency','<select id="mktScheduleFrequency"><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>')}${field('Day of week','<select id="mktScheduleWeekday"><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option><option value="0">Sunday</option></select>')}${field('Day of month (1–28)','<input type="number" id="mktScheduleMonthday" min="1" max="28" value="1" disabled>')}${field('File type','<select id="mktScheduleFormat"><option value="pdf">PDF</option><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></select>')}<label class="prod-f"><span>Email a copy to me</span><input type="checkbox" id="mktScheduleEmail"></label><button class="btn btn-primary prod-btn-primary" type="submit">Save schedule</button></form>`;
    return `<h2>Marketing performance reports</h2><p class="prod-muted">Manual channel metrics combine with CRM attribution. This funnel covers marketing enquiries recorded in the last 60 days. Order counts include confirmed CRM orders. Campaign forecasts use a straight-line run rate from recorded actuals; pipeline and confirmed sales are shown separately. Gross margin is restricted to the finance workflow.</p><p class="prod-muted">Work open: ${num(wp.kpis.work_open)} · overdue: ${num(wp.kpis.overdue)} · content due this week: ${num(wp.kpis.content_due)}</p><button type="button" class="prod-act" id="mktReportCsv">Download channel report (CSV)</button><h3>Channel performance</h3>${table(['Channel','Work items','Completed','Impressions','Clicks','Leads','Conversions',...(wp.financial?['Recorded spend']:[]),'Platform-specific metrics'],rows)}<h3>Lead and sales attribution by plan</h3>${table(['Plan','Enquiries','Qualified','Quotations','Confirmed orders','Lead target',...(wp.financial?['Revenue target','Spend','Confirmed revenue','Revenue return / ROAS']:[])],planRows)}<h3>Lead → quotation → order funnel by source</h3>${table(['Source','Campaign','Channel','Ad / UTM detail','Landing page','Enquiries','Qualified','Qualified rate','Avg. response','Quotations','Lead-to-quote rate','Confirmed orders',...(wp.financial?['Confirmed revenue']:[])],funnelRows)}<h3>Landing page contribution</h3>${table(['Campaign','Landing page','Enquiries','Qualified','Quotations','Confirmed orders'],landingRows)}<h3>Lost enquiry reasons</h3>${table(['Reason','Enquiries'],lostRows)}<h3>Campaign contribution</h3>${table(['Campaign','Channel','Enquiries','Qualified','Quotations','Confirmed orders',...(wp.financial?['Spend','Revenue','Revenue return / ROAS']:[])],campRows)}${wp.financial?`<h3>Campaign forecast and variance</h3><p class="prod-muted">${esc(reportData.forecast_basis||'')}</p>${table(['Campaign','Lead target','Leads now','Lead forecast','Lead variance','Pipeline target','Quotation value','Pipeline forecast','Pipeline variance','Confirmed revenue','Revenue forecast','Approved budget','Spend forecast','Budget remaining / (overrun)'],forecastRows)}`:''}<h3>Alerts and follow-up</h3>${alertRows.length?`<ul class="prod-recs">${alertRows.join('')}</ul>`:'<p class="prod-muted">No marketing alerts at this time.</p>'}<p class="prod-muted">Tracking and website alerts use the team's latest manual health check. Automatic platform or website monitoring is not connected.</p><h3>Content delivery and results</h3>${table(['Planned','Published','On time','Approval turnaround','Results recorded','Reach','Views','Clicks','Engagements','Leads','Conversions','Watch time (min)'],[`<tr>${[num(cm.planned),num(cm.published),num(cm.on_time),cm.approval_turnaround_hours==null?'No approval data':`${num(cm.approval_turnaround_hours)} hours`,num(cm.results_recorded),num(cm.reach),num(cm.views),num(cm.clicks),num(cm.engagements),num(cm.leads),num(cm.conversions),num(cm.watch_time_minutes)].map((v)=>`<td>${esc(v)}</td>`).join('')}</tr>`])}<h3>Top content by engagement rate</h3>${rankRows(reportData.top_content)}<h3>Content to improve</h3>${rankRows(reportData.bottom_content)}<h3>Scheduled reports</h3>${d.role==='viewer'?'<p class="prod-muted">Scheduled report history is read-only. Generated files are available to their owner.</p>':(window.tpCanSchedule&&!window.tpCanSchedule())?'<p class="prod-muted">Automatic report delivery needs the Scheduled Report Delivery right - ask the Super Admin. Reports already generated stay listed below.</p>':scheduleForm}<ul class="prod-recs">${scheduleRows}</ul><p class="prod-muted">Reports run at 09:00 India time. Email is sent only when enabled and the company mail service is configured; the in-app copy remains available.</p>`;
  };

  let reportsLoading = false;
  async function loadReports() {
    reportsLoading = true;
    try { const [report,schedules]=await Promise.all([api('/marketing-panel/reports'),api('/marketing-panel/reports/schedules')]); reportData={...report,schedules}; }
    catch (e) { reportData = { error: e.message || 'Reports could not be loaded.' }; }
    finally { reportsLoading = false; }
    if (st.tab === 'reports' && d) render();
  }

  function campaignsPane() {
    const mgr = d.role === 'manager'; const me0 = (me() || {}).id;
    let rows = d.campaigns;
    if (st.filter === 'active') rows = rows.filter((c) => c.status === 'active');
    if (st.filter === 'to_approve' || st.filter === 'to_recommend') rows = rows.filter((c) => c.status === 'requested');
    if (st.filter === 'near_budget') rows = rows.filter((c) => c.utilisation != null && c.utilisation >= (d.budget_warn_pct || 80) && ['approved', 'active'].includes(c.status));
    if (st.filter === 'my_campaigns') rows = rows.filter((c) => Number(c.requested_by_id) === Number(me0));
    if (st.filter === 'active_campaigns') rows = rows.filter((c)=>['approved','active'].includes(c.status));
    if (st.filter === 'leads_30d') rows = rows.filter((c)=>Number(c.leads)>0);
    if (st.filter === 'quotations') rows = rows.filter((c)=>Number(c.quotations)>0);
    if (st.filter === 'confirmed_orders') rows = rows.filter((c)=>Number(c.confirmed_orders)>0);
    const head = mgr ? ['Campaign', 'Status', 'Budget', 'Leads / qualified', 'CPL / CPQL', 'Confirmed orders / revenue', 'Actions'] : ['Campaign', 'Status', 'Enquiries', 'Qualified', 'Confirmed orders', 'Actions'];
    return `${filterNote(st.filter || '')}${rows.length ? table(head, rows.map((c) => {
      const mine = Number(c.requested_by_id) === Number(me0);
      // Company approval policy (20 Nov 2026): only the Super Admin approves campaign budgets; the manager recommends.
      const finalOk = typeof window.mayGiveFinalApproval === 'function' ? window.mayGiveFinalApproval() : true;
      const acts = d.role==='viewer'?'':mgr ? `${c.status === 'requested' && !mine ? (finalOk ? `<input type="number" min="0" step="1000" class="prod-stage-in mkt-in" id="mktBud-${esc(c.id)}" value="${esc(c.budget || '')}" aria-label="Approved budget"><button type="button" class="prod-act prod-act-ok" data-dec="${esc(c.id)}" data-d="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-dec="${esc(c.id)}" data-d="rejected">Reject</button>`
          : `<button type="button" class="prod-act" data-camp-rec="${esc(c.id)}" data-rec="approve" title="Goes to the Super Admin, who decides">Recommend</button><button type="button" class="prod-act prod-act-bad" data-camp-rec="${esc(c.id)}" data-rec="reject" title="Goes to the Super Admin, who decides">Recommend reject</button>`) : ''}
          ${c.status === 'approved' ? `<button type="button" class="prod-act prod-act-ok" data-launch="${esc(c.id)}">Launch</button>` : ''}
          ${['approved', 'active'].includes(c.status) ? `<input type="number" min="1" step="1" class="prod-stage-in mkt-in" id="mktSpend-${esc(c.id)}" placeholder="Spend ₹" aria-label="Spend amount"><button type="button" class="prod-act" data-spend="${esc(c.id)}">Log spend</button>` : ''}
          ${c.status === 'active' ? `<button type="button" class="prod-act" data-complete="${esc(c.id)}">Complete</button>` : ''}`
        : `${mine && ['approved', 'active'].includes(c.status) ? `<input type="number" min="1" step="1" class="prod-stage-in mkt-in" id="mktSpend-${esc(c.id)}" placeholder="Spend ₹" aria-label="Spend amount"><button type="button" class="prod-act" data-spend="${esc(c.id)}">Log spend</button>` : ''}`;
      return `<tr><th scope="row">${esc(c.title)}<div class="prod-muted">${esc(c.id)} · ${esc(c.channel)} · ${esc(c.state)}${c.product ? ` · ${esc(c.product)}` : ''}</div></th><td>${pill(CS, c.status)}${c.status === 'requested' && mine && mgr ? '<div class="prod-muted">Another approver decides</div>' : ''}</td>
        ${mgr ? `<td class="prod-nowrap">${c.approved_budget != null ? `${inr(c.spent)} of ${inr(c.approved_budget)}<span class="prod-prog mkt-bar"><span style="width:${Math.min(100, c.utilisation || 0)}%" class="${(c.utilisation || 0) >= 80 ? 'mkt-hot' : ''}"></span></span>` : `<span class="prod-muted">Asked ${c.budget != null ? inr(c.budget) : '—'}</span>`}</td>
          <td class="prod-nowrap">${num(c.leads)}<div class="prod-muted">${num(c.qualified)} qualified</div></td><td class="prod-nowrap">${c.cost_per_lead != null ? inr(c.cost_per_lead) : '—'}<div class="prod-muted">CPQL ${c.cost_per_qualified_lead != null ? inr(c.cost_per_qualified_lead) : '—'}</div><div class="prod-muted">CPA / CAC ${c.cost_per_acquisition != null ? inr(c.cost_per_acquisition) : '—'}</div></td>
          <td class="prod-nowrap">${num(c.confirmed_orders)} orders · ${inr(c.won_value)}<div class="${c.roi != null && c.roi < 0 ? 'prod-bad' : 'prod-muted'}">${c.roi != null ? `Revenue return ${c.roi}% · ROAS ${c.roas}×` : 'no spend yet'}</div></td>`
        : `<td>${num(c.leads)}</td><td>${num(c.qualified)}</td><td>${num(c.confirmed_orders)}</td>`}
        <td class="mkt-acts">${acts}${window.mktCollab&&d.role!=='viewer' ? window.mktCollab.campaignButtons(c, mine || mgr) : ''}</td></tr>`;
    })) : '<div class="prod-empty">No campaigns here.</div>'}
      ${mgr && d.campaigns.length ? `<details class="mkt-utm"><summary>Build a tracked UTM link</summary><p class="prod-muted">Use this link in the campaign landing page, website form or WhatsApp message. The campaign tag connects eligible enquiries back to CRM.</p><form id="mktUtmForm" class="prod-form">${field('Landing page URL','<input required type="url" id="muBase" placeholder="https://example.com/product">')}${field('Campaign',`<select id="muCampaign">${d.campaigns.map((c)=>`<option value="${esc(c.id)}" data-tag="${esc(c.utm_campaign||'')}">${esc(c.title)} · ${esc(c.status)}</option>`).join('')}</select>`)}${field('Source','<input required maxlength="100" id="muSource" placeholder="google, facebook, newsletter">')}${field('Medium','<input required maxlength="100" id="muMedium" placeholder="cpc, social, email">')}${field('Content (optional)','<input maxlength="100" id="muContent">')}${field('Keyword / term (optional)','<input maxlength="100" id="muTerm">')}<button type="submit" class="prod-act">Build link</button>${field('Tracked URL','<input readonly id="muResult">','prod-f-wide')}</form></details>` : ''}
      <p class="prod-muted">${mgr ? 'Spend is refused before approval and beyond the approved budget. Revenue and confirmed orders use CRM attribution.' : d.role==='viewer'?'This is a read-only campaign view; confirmed-order counts use CRM-confirmed orders.':'You can log spend on your own approved campaigns up to the approved budget.'}</p>`;
  }

  function contentPane() {
    const mgr = d.role === 'manager';
    let rows = d.content; const week = new Date(Date.now() + 7 * 86400000).toISOString();
    const F = { content_to_review: (c) => c.to_review, scheduled_week: (c) => c.status === 'approved' && c.scheduled_at <= week, drafts: (c) => c.mine && c.status === 'draft', waiting: (c) => c.mine && c.status === 'pending_approval', to_publish: (c) => c.mine && c.status === 'approved', rejected: (c) => c.mine && c.status === 'rejected', published: (c) => c.mine && c.status === 'published' };
    if (st.filter && F[st.filter]) rows = rows.filter(F[st.filter]);
    const reviewers = st.reviewers || [];
    const now = new Date(Date.now() + 86400000); const defWhen = `${now.toISOString().slice(0, 10)}T10:00`;
    return `${filterNote(st.filter || '')}${rows.length ? `<ul class="prod-recs">${rows.map((c) => `<li class="${c.to_review ? 'prod-open' : ''}"><div class="prod-rec-h"><b>${esc(c.title)}</b>${pill(KS, c.status)}<span class="prod-pill prod-p-slate">${esc(c.channel)} · ${esc(c.type)}</span>
        <span class="prod-muted">publish ${esc(fmtWhen(c.scheduled_at))} · by ${esc(c.owner || '—')}${c.reviewer ? ` · reviewer ${esc(c.reviewer)}` : ''}${c.campaign ? ` · ${esc(c.campaign)}` : ''}</span></div>
      ${c.brief ? `<p>${esc(c.brief)}</p>` : ''}${c.creative_url ? `<p><a href="${esc(c.creative_url)}" target="_blank" rel="noopener noreferrer">Open the creative</a></p>` : ''}${c.published_url ? `<p><a href="${esc(c.published_url)}" target="_blank" rel="noopener noreferrer">Open published content</a></p>` : ''}${c.comments ? `<p class="prod-muted">Reviewer: ${esc(c.comments)}</p>` : ''}
      <div class="prod-inline">
        ${c.mine && ['draft', 'rejected'].includes(c.status) ? (c.reviewer_id ? `<button type="button" class="prod-act prod-act-ok" data-submit="${esc(c.id)}">Submit for approval</button>` : '<span class="prod-muted">Add a reviewer to submit (create it again with a reviewer).</span>') : ''}
        ${c.to_review ? `<input type="text" id="mktCm-${esc(c.id)}" placeholder="Comments (needed to ask for changes)" aria-label="Review comments" maxlength="2000"><button type="button" class="prod-act prod-act-ok" data-review="${esc(c.id)}" data-d="approved">Approve</button><button type="button" class="prod-act prod-act-bad" data-review="${esc(c.id)}" data-d="rejected">Ask for changes</button>` : ''}
        ${c.status === 'approved' && (c.mine || mgr) ? `<input type="url" id="mktPub-${esc(c.id)}" placeholder="Live content URL (https://...)" aria-label="Live URL for ${esc(c.title)}"><button type="button" class="prod-act prod-act-ok" data-publish="${esc(c.id)}">Mark published</button>` : ''}
        ${c.status==='published'&&(c.mine||mgr)?`<details class="mkt-utm"><summary>Record content performance</summary>${c.performance?`<p class="prod-muted">Last checked ${esc(c.performance.metric_date)} · reach ${num(c.performance.reach)} · engagements ${num(c.performance.engagements)} · leads ${num(c.performance.leads)}</p>`:''}<form class="prod-form" data-content-performance="${esc(c.id)}">${field('Checked on',`<input type="date" name="metric_date" value="${esc(c.performance?.metric_date||localDate())}" required>`)}${field('Reach','<input type="number" name="reach" min="0" step="1" value="'+numInput(c.performance?.reach)+'">')}${field('Impressions','<input type="number" name="impressions" min="0" step="1" value="'+numInput(c.performance?.impressions)+'">')}${field('Views','<input type="number" name="views" min="0" step="1" value="'+numInput(c.performance?.views)+'">')}${field('Clicks','<input type="number" name="clicks" min="0" step="1" value="'+numInput(c.performance?.clicks)+'">')}${field('Engagements','<input type="number" name="engagements" min="0" step="1" value="'+numInput(c.performance?.engagements)+'">')}${field('Leads','<input type="number" name="leads" min="0" step="1" value="'+numInput(c.performance?.leads)+'">')}${field('Conversions','<input type="number" name="conversions" min="0" step="1" value="'+numInput(c.performance?.conversions)+'">')}${field('Watch time (minutes)','<input type="number" name="watch_time_minutes" min="0" step="0.1" value="'+numInput(c.performance?.watch_time_minutes)+'">')}${field('Notes','<input maxlength="2000" name="notes" value="'+esc(c.performance?.notes||'')+'">','prod-f-wide')}<button class="prod-act" type="submit">Save results</button></form></details>`:''}
        ${c.status === 'pending_approval' && c.mine ? '<span class="prod-muted">Waiting for the reviewer. It cannot be published until approved.</span>' : ''}
        ${window.mktCollab ? window.mktCollab.discussButton('content', c.id) : ''}
      </div></li>`).join('')}</ul>` : '<div class="prod-empty">No content here.</div>'}
      ${mgr ? `<h3>Assign work to an executive</h3>${d.executives.length ? `<form class="prod-form" id="mktAssign">${field('Executive / specialty', `<select id="maOwner"><option value="">Choose</option>${d.executives.map((x) => `<option value="${x.id}">${esc(x.name)} · ${esc(x.marketing_specialty||x.designation||'Marketing Executive')}</option>`).join('')}</select>`)}${field('Task title', '<input type="text" id="maTitle" maxlength="180">', 'mkt-f-lg')}
          ${field('Channel', `<select id="maChannel">${d.channels.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`)}${field('Type', `<select id="maType">${d.content_types.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`)}${field('Publish at', `<input type="datetime-local" id="maWhen" value="${defWhen}">`)}
          ${field('Campaign', `<select id="maCamp"><option value="">None</option>${d.campaigns.filter((x) => ['approved', 'active'].includes(x.status)).map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}</select>`)}
          ${field('Brief', '<textarea id="maBrief" rows="2" maxlength="4000"></textarea>', 'prod-f-wide')}<button type="submit" class="btn btn-primary prod-btn-primary">Assign</button></form><p class="prod-muted">You review the work; the executive is notified.</p>` : '<p class="prod-muted">No active Digital Marketing Executive.</p>'}` : ''}
      <h3>New content</h3><form class="prod-form" id="mktNew">${field('Title', '<input type="text" id="mcTitle" maxlength="180">', 'mkt-f-lg')}${field('Channel', `<select id="mcChannel">${d.channels.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`)}${field('Type', `<select id="mcType">${d.content_types.map((x) => `<option>${esc(x)}</option>`).join('')}</select>`)}
        ${field('Publish at', `<input type="datetime-local" id="mcWhen" value="${defWhen}">`)}${field('Reviewer', `<select id="mcRev"><option value="">Choose</option>${reviewers.filter((r) => Number(r.id) !== Number((me() || {}).id)).map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>`)}
        ${field('Campaign', `<select id="mcCamp"><option value="">None</option>${d.campaigns.filter((x) => ['approved', 'active'].includes(x.status)).map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}</select>`)}
        ${field('Copy / caption', '<textarea id="mcCopy" rows="2" maxlength="10000"></textarea>', 'prod-f-wide')}${field('Creative link (https)', '<input type="url" id="mcUrl" maxlength="500">', 'prod-f-wide')}
        <label class="prod-check"><input type="checkbox" id="mcSubmit" checked> Submit for approval now</label><button type="submit" class="btn btn-primary prod-btn-primary">Save content</button></form>`;
  }

  function leadsPane() {
    const mgr = d.role === 'manager';
    let rows = d.leads; const since = Date.now() - 30 * 86400000;
    const F = { leads_30d: (l) => l.created_at >= since, not_contacted: (l) => !l.contacted && !['lost', 'won'].includes(l.status), poor_or_duplicate: (l) => ['poor', 'duplicate'].includes(l.quality), leads_to_review: (l) => !l.quality, flagged: (l) => ['poor', 'duplicate'].includes(l.quality) };
    if (st.filter && F[st.filter]) rows = rows.filter(F[st.filter]);
    return `${filterNote(st.filter || '')}${rows.length ? table(['Enquiry', 'Source', 'Received', 'Sales owner', 'First contact', 'Status', 'Quality'], rows.slice(0, 100).map((l) => `<tr><th scope="row">${esc(l.company)}<div class="prod-muted">${esc(l.id)} · ${esc(l.city || l.state || '')}</div></th>
        <td class="prod-wrap">${esc(l.source || '—')}${l.campaign ? `<div class="prod-muted">${esc(l.campaign)}</div>` : ''}</td><td class="prod-nowrap">${esc(fmtDay(l.created_at))}</td>
        <td>${l.owner ? esc(l.owner) : '<span class="prod-bad">Not assigned</span>'}</td><td class="prod-nowrap">${l.contacted ? `${num(l.hours_to_contact)} h` : '<span class="prod-bad">Not yet</span>'}</td><td>${esc(l.status)}</td>
        <td class="mkt-acts">${l.quality ? `<b>${esc(l.quality_label)}</b>${l.quality_note ? `<div class="prod-muted">${esc(l.quality_note)}</div>` : ''}` : ''}
          <select class="prod-mat-st" data-q="${esc(l.id)}" aria-label="Quality of ${esc(l.id)}"><option value="">${l.quality ? 'Change…' : 'Mark quality…'}</option>${Object.entries(d.quality).map(([k2, v]) => `<option value="${k2}">${esc(v)}</option>`).join('')}</select></td></tr>`)) : '<div class="prod-empty">No marketing enquiries here.</div>'}
      ${rows.length > 100 ? '<p class="prod-muted">Showing the latest 100.</p>' : ''}<p class="prod-muted">${mgr ? 'Marketing enquiries of the last 60 days with their handover to sales. Poor or duplicate flags tell the sales owner.' : 'Mark each enquiry from your campaigns: good, poor quality or duplicate. Poor and duplicate need a short reason.'}</p>`;
  }

  const v = (id) => (document.getElementById(id) || {}).value || '';
  const numInput = (x) => x == null ? '' : String(Number(x)||0);
  function wire() {
    const P0 = document.getElementById('mktPane');
    document.getElementById('mktClear')?.addEventListener('click', () => { st.filter = null; render(); });
    const click = (sel, fn) => P0.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    const numVal = (id) => { const x = Number(v(id)); return Number.isFinite(x) ? x : 0; };
    document.getElementById('mktPlanForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const channel_objectives=Object.fromEntries([...document.querySelectorAll('[data-channel-objective]')].map((x)=>[x.dataset.channelObjective,x.value.trim()]).filter(([,x])=>x));
      act('/marketing-panel/plans', { method:'POST', body:{ title:v('mpTitle'), planning_cycle:v('mpCycle'), channel_objectives, start_date:v('mpStart'), end_date:v('mpEnd'), product_category:v('mpProduct'), industries:v('mpIndustries'), target_audience:v('mpAudience'), geography:v('mpGeo'), business_goals:v('mpGoals'), competitor_research:v('mpCompetitors'), keyword_research:v('mpKeywords'), lead_target:v('mpLeadTarget') || null, revenue_target:v('mpRevenueTarget') || null } }, 'Plan saved');
    });
    P0.querySelectorAll('[data-plan-status]').forEach((s) => s.addEventListener('change', () => act(`/marketing-panel/plans/${encodeURIComponent(s.dataset.planStatus)}`, { method:'PATCH', body:{ status:s.value } }, 'Plan status updated')));
    document.getElementById('mktPlanCampaignForm')?.addEventListener('submit', (e) => { e.preventDefault(); if (!v('mpLinkPlan')) return; act(`/marketing-panel/plans/${encodeURIComponent(v('mpLinkPlan'))}/campaigns/${encodeURIComponent(v('mpLinkCampaign'))}`, { method:'POST', body:{} }, 'Campaign linked'); });
    document.getElementById('mwChannel')?.addEventListener('change', () => { const box=document.getElementById('mwChecklist'); if(box && !box.dataset.edited) box.value=(wp.checklist_templates[v('mwChannel')]||[]).join('\n'); });
    document.getElementById('mwChecklist')?.addEventListener('input', (e) => { if(e.target.value) e.target.dataset.edited='1'; });
    document.getElementById('mktWorkForm')?.addEventListener('submit', (e) => {
      e.preventDefault(); const id=v('mwPlan'); if (!id) return;
      act(`/marketing-panel/plans/${encodeURIComponent(id)}/work-items`, { method:'POST', body:{ channel:v('mwChannel'), work_type:v('mwType'), campaign_id:v('mwCampaign')||null, owner_id:v('mwOwner') || null, title:v('mwTitle'), due_date:v('mwDue') || null, priority:v('mwPriority'), brief:v('mwBrief'), checklist:v('mwChecklist').split(/\r?\n/).map((x)=>x.trim()).filter(Boolean), source_url:v('mwUrl') } }, 'Channel work assigned');
    });
    P0.querySelectorAll('[data-work-status]').forEach((s) => s.addEventListener('change', () => act(`/marketing-panel/work-items/${encodeURIComponent(s.dataset.workStatus)}`, { method:'PATCH', body:{ status:s.value } }, 'Work status updated')));
    P0.querySelectorAll('[data-checklist-id]').forEach((c) => c.addEventListener('change', () => {
      const item=wp.items.find((x)=>x.id===c.dataset.checklistId); if(!item) return;
      const checklist=item.checklist.map((x,i)=>({text:x.text,done:i===Number(c.dataset.checkIndex)?c.checked:x.done}));
      act(`/marketing-panel/work-items/${encodeURIComponent(item.id)}`,{method:'PATCH',body:{checklist}},'Checklist updated');
    }));
    P0.querySelectorAll('[data-evidence]').forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); const value = f.querySelector('[name="evidence_url"]').value.trim(); act(`/marketing-panel/work-items/${encodeURIComponent(f.dataset.evidence)}`, { method:'PATCH', body:{ evidence_url:value } }, 'Evidence link saved'); }));
    P0.querySelectorAll('[data-metrics]').forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault(); const vals=Object.fromEntries(new FormData(f).entries()); const channel_metrics={};
      for (const k of ['impressions','clicks','leads','conversions','spend']) if (vals[k] != null) vals[k]=Number(vals[k]);
      for (const key of Object.keys(vals)) if (key.startsWith('cm_')) { channel_metrics[key.slice(3)]=vals[key]; delete vals[key]; }
      for (const [key,value] of Object.entries(channel_metrics)) if (value!=='' && !['core_web_vitals','profile_access_reviewed','keyword_rankings','placements','change_log'].includes(key)) channel_metrics[key]=Number(value);
      vals.channel_metrics=channel_metrics;
      act(`/marketing-panel/work-items/${encodeURIComponent(f.dataset.metrics)}/metrics`, { method:'POST', body:vals }, 'Daily metrics saved');
    }));
    document.getElementById('mktBudgetForm')?.addEventListener('submit', (e) => { e.preventDefault(); const id=v('mbPlan'); if (!id) return; act(`/marketing-panel/plans/${encodeURIComponent(id)}/budgets`, { method:'POST', body:{ budget_month:v('mbMonth'), channel:v('mbChannel'), planned_amount:numVal('mbAmount'), request_reason:v('mbReason') } }, 'Budget request sent to Super Admin'); });
    P0.querySelectorAll('[data-revision]').forEach((f)=>f.addEventListener('submit',(e)=>{e.preventDefault();const body=Object.fromEntries(new FormData(f).entries());body.requested_amount=Number(body.requested_amount);act(`/marketing-panel/budgets/${encodeURIComponent(f.dataset.revision)}/revisions`,{method:'POST',body},'Budget increase sent to Super Admin');}));
    click('[data-budget-decision]', (b) => { const approved=b.dataset.decision==='approved'; let reason=''; if (!approved) { reason=window.prompt('Reason for rejecting this budget request:','')||''; if (reason.trim().length<5) return; } act(`/marketing-panel/budgets/${encodeURIComponent(b.dataset.budgetDecision)}/decision`, { method:'POST', body:{ decision:b.dataset.decision, approved_amount:approved?numVal(`mktBA-${b.dataset.budgetDecision}`):undefined, reason } }, approved?'Budget approved':'Budget rejected'); });
    click('[data-revision-decision]', (b)=>{const approved=b.dataset.decision==='approved';let reason='';if(!approved){reason=window.prompt('Reason for rejecting this increase request:','')||'';if(reason.trim().length<5)return;}act(`/marketing-panel/budget-revisions/${encodeURIComponent(b.dataset.revisionDecision)}/decision`,{method:'POST',body:{decision:b.dataset.decision,reason}},approved?'Budget increase approved':'Budget increase rejected');});
    document.getElementById('mktCostForm')?.addEventListener('submit', (e) => { e.preventDefault(); const id=v('mcPlan'); if (!id) return; act(`/marketing-panel/plans/${encodeURIComponent(id)}/costs`, { method:'POST', body:{ budget_month:v('mcMonth'), channel:v('mcChannel'), cost_type:v('mcCostType'), amount:numVal('mcAmount'), gst_amount:numVal('mcGst'), invoice_ref:v('mcInvoice'), payment_status:v('mcPayStatus'), paid_date:v('mcPaid')||null, notes:v('mcNotes') } }, 'Cost recorded'); });
    document.getElementById('mktOptForm')?.addEventListener('submit', (e) => { e.preventDefault(); const id=v('moPlan'); if (!id) return; act(`/marketing-panel/plans/${encodeURIComponent(id)}/optimizations`, { method:'POST', body:{ review_period:v('moPeriod'), review_date:v('moDate'), action_type:v('moType'), owner_id:v('moOwner')||null, title:v('moTitle'), hypothesis:v('moHypothesis'), due_date:v('moDue')||null } }, 'Optimization action added'); });
    P0.querySelectorAll('[data-opt-update]').forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); const vals=Object.fromEntries(new FormData(f).entries()); act(`/marketing-panel/optimizations/${encodeURIComponent(f.dataset.optUpdate)}`, { method:'PATCH', body:vals }, 'Review updated'); }));
    document.getElementById('mktReportCsv')?.addEventListener('click', () => {
      if (!reportData) return;
      const rows=[['Channel','Work items','Completed','Impressions','Clicks','Leads','Conversions',...(wp.financial?['Recorded spend']:[])],...(reportData.channels||[]).map((x)=>[x.channel,x.work,x.done,x.impressions,x.clicks,x.leads,x.conversions,...(wp.financial?[x.spend]:[])])];
      const csv=rows.map((r)=>r.map((x)=>`"${String(x==null?'':x).replace(/"/g,'""')}"`).join(',')).join('\r\n');
      const url=URL.createObjectURL(new Blob([`\uFEFF${csv}`],{type:'text/csv;charset=utf-8'})); const a=document.createElement('a'); a.href=url; a.download='marketing-channel-report.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    const freq=document.getElementById('mktScheduleFrequency');
    const syncScheduleDay=()=>{const weekly=freq?.value==='weekly',week=document.getElementById('mktScheduleWeekday'),month=document.getElementById('mktScheduleMonthday');if(week)week.disabled=!weekly;if(month)month.disabled=weekly;};
    freq?.addEventListener('change',syncScheduleDay);syncScheduleDay();
    document.getElementById('mktScheduleForm')?.addEventListener('submit',e=>{e.preventDefault();const frequency=v('mktScheduleFrequency');act('/marketing-panel/reports/schedules',{method:'POST',body:{frequency,run_day:Number(v(frequency==='weekly'?'mktScheduleWeekday':'mktScheduleMonthday')),format:v('mktScheduleFormat'),email_enabled:!!document.getElementById('mktScheduleEmail')?.checked}},'Report schedule saved');});
    click('[data-report-run]',b=>act(`/marketing-panel/reports/schedules/${encodeURIComponent(b.dataset.reportRun)}/run`,{method:'POST',body:{}},'Report generated'));
    click('[data-report-toggle]',b=>act(`/marketing-panel/reports/schedules/${encodeURIComponent(b.dataset.reportToggle)}`,{method:'PATCH',body:{active:b.dataset.active!=='1'}},b.dataset.active==='1'?'Report paused':'Report resumed'));
    click('[data-camp-rec]', (b) => { if (typeof window.recommendApproval === 'function') window.recommendApproval('campaign', b.dataset.campRec, b.dataset.rec); });
    click('[data-dec]', (b) => {
      const approved = b.dataset.d === 'approved'; let notes = '';
      if (!approved) { notes = window.prompt('Reason for rejecting this campaign:', '') || ''; if (!notes.trim()) return; }
      act(`/marketing/${encodeURIComponent(b.dataset.dec)}/decision`, { method: 'PATCH', body: { status: b.dataset.d, approved_budget: approved ? Number(v(`mktBud-${b.dataset.dec}`)) || undefined : undefined, decision_notes: notes || 'Approved from the Marketing panel' } }, approved ? 'Campaign approved' : 'Campaign rejected');
    });
    click('[data-launch]', (b) => act(`/marketing/${encodeURIComponent(b.dataset.launch)}/launch`, { method: 'POST', body: {} }, 'Campaign launched'));
    click('[data-spend]', (b) => { const amt = Number(v(`mktSpend-${b.dataset.spend}`)); if (!(amt > 0)) { document.getElementById('mktErr').textContent = 'Enter the amount spent.'; return; } act(`/marketing/${encodeURIComponent(b.dataset.spend)}/spend`, { method: 'POST', body: { amount: amt, description: 'Logged from the Marketing panel' } }, 'Spend logged'); });
    document.getElementById('mktUtmForm')?.addEventListener('submit',(e)=>{e.preventDefault();try{const u=new URL(v('muBase'));if(!['http:','https:'].includes(u.protocol))throw new Error('Use an http or https landing page.');const sel=document.getElementById('muCampaign').selectedOptions[0];u.searchParams.set('utm_source',v('muSource').trim());u.searchParams.set('utm_medium',v('muMedium').trim());u.searchParams.set('utm_campaign',sel.dataset.tag||sel.value);if(v('muContent').trim())u.searchParams.set('utm_content',v('muContent').trim());if(v('muTerm').trim())u.searchParams.set('utm_term',v('muTerm').trim());document.getElementById('muResult').value=u.toString();}catch(x){say(x.message||'Enter a valid landing page URL.','error');}});
    click('[data-complete]', (b) => { const r = window.prompt('Results of the campaign (leads, learnings):', '') || ''; if (r.trim()) act(`/marketing/${encodeURIComponent(b.dataset.complete)}/complete`, { method: 'PATCH', body: { results_notes: r } }, 'Campaign completed'); });
    click('[data-submit]', (b) => act(`/marketing/calendar/${encodeURIComponent(b.dataset.submit)}/submit`, { method: 'POST', body: {} }, 'Sent for approval'));
    click('[data-review]', (b) => act(`/marketing/calendar/${encodeURIComponent(b.dataset.review)}/review`, { method: 'POST', body: { decision: b.dataset.d, comments: v(`mktCm-${b.dataset.review}`) } }, b.dataset.d === 'approved' ? 'Content approved' : 'Changes requested'));
    click('[data-publish]', (b) => { const url=v(`mktPub-${b.dataset.publish}`).trim(); if(!url){say('Enter the live content URL before marking it published.','error');return;} act(`/marketing/calendar/${encodeURIComponent(b.dataset.publish)}/publish`, { method: 'POST', body: { published_url:url } }, 'Published URL saved'); });
    P0.querySelectorAll('[data-q]').forEach((s) => s.addEventListener('change', () => {
      if (!s.value) return; let note = '';
      if (s.value !== 'good') { note = window.prompt('Why? (for example "wrong number" or "same as ENQ-0042")', '') || ''; if (!note.trim()) { s.value = ''; return; } }
      act(`/marketing-panel/leads/${encodeURIComponent(s.dataset.q)}/quality`, { method: 'POST', body: { quality: s.value, note } }, 'Lead quality saved');
    }));
    const toIso = (local) => (local ? new Date(local).toISOString() : '');
    document.getElementById('mktAssign')?.addEventListener('submit', (e) => { e.preventDefault(); act('/marketing-panel/assign', { method: 'POST', body: { owner_id: v('maOwner'), title: v('maTitle').trim(), channel: v('maChannel'), content_type: v('maType'), scheduled_at: toIso(v('maWhen')), campaign_id: v('maCamp'), brief: v('maBrief').trim() } }, 'Work assigned'); });
    document.getElementById('mktNew')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const out = await act('/marketing/calendar', { method: 'POST', body: { title: v('mcTitle').trim(), channel: v('mcChannel'), content_type: v('mcType'), scheduled_at: toIso(v('mcWhen')), reviewer_id: v('mcRev') || null, campaign_id: v('mcCamp') || null, copy_text: v('mcCopy').trim(), creative_url: v('mcUrl').trim() } }, 'Content saved');
      if (out && out.id && document.getElementById('mcSubmit')?.checked !== false && v('mcRev')) await act(`/marketing/calendar/${encodeURIComponent(out.id)}/submit`, { method: 'POST', body: {} }, 'Sent for approval');
    });
    P0.querySelectorAll('[data-content-performance]').forEach((f)=>f.addEventListener('submit',(e)=>{
      e.preventDefault();const body=Object.fromEntries(new FormData(f).entries());
      for(const k of ['reach','impressions','views','clicks','engagements','leads','conversions','watch_time_minutes'])body[k]=Number(body[k]||0);
      act(`/marketing-panel/content/${encodeURIComponent(f.dataset.contentPerformance)}/performance`,{method:'POST',body},'Content results saved');
    }));
  }

  async function activate() {
    const view = document.getElementById('view-marketing'); if (!view) return;
    if (!isMkt()) { document.getElementById('mktRoot')?.remove(); view.classList.remove('mkt-on'); return; }
    shell(root()); load();
    if (!st.reviewers) { try { st.reviewers = await api('/marketing/reviewers'); if (d && st.tab === 'content') render(); } catch (_) { st.reviewers = []; } }
  }
  function applyNav() {
    // 19 Dec 2026: the Sales Manager may read the Marketing screen but signs in to the Team Panel (app.js LANDING), not here.
    const on = isMkt() && tier() !== 'sales_manager'; document.body.classList.toggle('mkt-nav', on);
    if (!on) return;
    const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = 'Marketing Panel';
    const active = document.querySelector('.view.active');
    if (!active || !['view-marketing', 'view-attendance', 'view-alerts', 'view-reminders'].includes(active.id)) document.querySelector('#navList .nav-item[data-view="marketing"]')?.click();
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__mkt) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { applyNav(); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__mkt = true;
  }
  if (typeof window.refresh === 'function' && !window.refresh.__mkt) {
    const orig = window.refresh;
    const wrapped = async function () { const out = await orig.apply(this, arguments); if (isMkt() && document.getElementById('view-marketing')?.classList.contains('active') && document.getElementById('mktRoot')) load(); return out; };
    Object.keys(orig).forEach((k2) => { wrapped[k2] = orig[k2]; }); wrapped.__mkt = true; window.refresh = wrapped;
  }
  function init() {
    applyNav();
    const view = document.getElementById('view-marketing'); if (!view || view.dataset.mktWatch) return;
    view.dataset.mktWatch = '1'; let was = view.classList.contains('active');
    new MutationObserver(() => { const now = view.classList.contains('active'); if (now && !was) activate(); was = now; }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (was) activate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Send Feedback (profile menu) -> the digital marketing team (1 Dec 2026). */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.openStaffFeedback = async function () {
    document.getElementById('sfbOverlay')?.remove();
    let topics = { product: 'Product / machine', campaign: 'Campaign or advert', leads: 'Lead quality', customer: 'What customers say', website: 'Website / brochure / social media', other: 'Other' };
    try { const r = await api('/staff-feedback/topics'); if (r && r.topics) topics = r.topics; } catch (_) { /* defaults */ }
    const o = document.createElement('div'); o.id = 'sfbOverlay'; o.className = 'overlay active';
    o.innerHTML = `<div class="modal" style="max-width:520px;" role="dialog" aria-modal="true" aria-labelledby="sfbTitle">
      <div class="modal-head"><h2 id="sfbTitle" style="margin:0;font-size:18px;">Send feedback to Marketing</h2><button type="button" class="modal-close" data-sfb-x aria-label="Close">×</button></div>
      <div style="padding:0 20px 20px;display:flex;flex-direction:column;gap:12px;">
        <p class="sub" style="margin:0;">What customers say about our machines, campaigns, leads, the website or brochures. The digital marketing team reads every one. (Something not working in the CRM? Use the ? button - it goes to IT.)</p>
        <label style="display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:13px;">Topic<select id="sfbTopic">${Object.entries(topics).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></label>
        <label style="display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:13px;">Your feedback<textarea id="sfbMsg" rows="4" maxlength="2000" placeholder="e.g. Customers in Hubballi keep asking for a Kannada brochure for the pouch machine"></textarea></label>
        <div style="font-size:13px;font-weight:600;">How useful are our marketing materials? <span class="sub">(optional)</span>
          <div id="sfbStars" role="radiogroup" aria-label="Rating" style="display:flex;gap:4px;margin-top:4px;">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="btn btn-ghost btn-sm" data-star="${n}" aria-label="${n} of 5" style="font-size:18px;padding:2px 8px;">☆</button>`).join('')}</div></div>
        <p id="sfbErr" class="sub" style="color:#b91c1c;margin:0;" role="alert"></p>
        <div style="display:flex;gap:8px;justify-content:flex-end;"><button type="button" class="btn btn-ghost" data-sfb-x>Cancel</button><button type="button" class="btn btn-primary" id="sfbSend">Send to Marketing</button></div>
      </div></div>`;
    document.body.appendChild(o);
    let rating = 0;
    const close = () => o.remove();
    o.querySelectorAll('[data-sfb-x]').forEach((b) => { b.onclick = close; });
    o.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    o.querySelectorAll('[data-star]').forEach((b) => { b.onclick = () => { rating = Number(b.dataset.star) === rating ? 0 : Number(b.dataset.star); o.querySelectorAll('[data-star]').forEach((x) => { x.textContent = Number(x.dataset.star) <= rating ? '★' : '☆'; x.style.color = Number(x.dataset.star) <= rating ? '#f59e0b' : ''; }); }; });
    o.querySelector('#sfbSend').onclick = async () => {
      const msg = o.querySelector('#sfbMsg').value.trim(); const err = o.querySelector('#sfbErr');
      if (msg.length < 5) { err.textContent = 'Write your feedback first.'; o.querySelector('#sfbMsg').focus(); return; }
      try { const r = await api('/staff-feedback', { method: 'POST', body: { topic: o.querySelector('#sfbTopic').value, message: msg, rating: rating || undefined } }); close(); if (typeof toast === 'function') toast(r.message || 'Sent to Marketing', 'ok'); }
      catch (e) { err.textContent = e.message || 'Could not send.'; }
    };
    setTimeout(() => o.querySelector('#sfbMsg').focus(), 0);
  };
})();
