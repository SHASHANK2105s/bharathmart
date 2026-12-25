/* Enquiry Desk for Inside Sales (spec 2.7, 24 Oct 2026). Takes over the Enquiries view for the inside_sales tier with
 * a work queue: assignment, contact, location, duplicate, invalid and capture exceptions. Data:
 * GET /api/enquiry-desk. Actions reuse the existing app functions and endpoints: triggerClickToDial (only for roles that place
 * calls; never Inside Sales, 11 Dec 2026), openReassignLeadModal (assign), openDetailsMissingQueue (complete details), the duplicate review endpoint,
 * openLeadActions (open), and the Service Complaint dialog (register a service enquiry). "Full enquiry list" shows the
 * existing Enquiries screen. Other roles see no change. Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
// 24 Nov 2026: the Super Admin can open the same desk from Enquiries ("Open Enquiry Desk"); their Enquiries screen stays
  // the full list by default.
  const isDesk = () => { const u = me(); return !!u && (u.role === 'admin' || ['inside_sales', 'super_admin', 'crm_admin'].includes(u.tier)); };
  const isSA = () => { const u = me(); return !!u && u.tier === 'super_admin'; };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtDuration = (ms) => { const n=Math.max(0,Math.floor(Number(ms)/60000)); return n>=60?`${Math.floor(n/60)}h ${n%60}m`:`${n}m`; };
  const ago = (ms) => { if (!ms) return '—'; const m = Math.round((Date.now() - ms) / 60000); if (m < 0) return `in ${Math.abs(m) < 60 ? `${Math.abs(m)} min` : `${Math.round(Math.abs(m) / 60)} h`}`; return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const P = {
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>', copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    missed: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/><path d="m16 2 6 6"/><path d="m22 2-6 6"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  // Short names of the machine types (services/machine-type.js codes).
  const MT = { VFFS: 'VFFS', HFFS: 'HFFS', CSM: 'CSM', FILLING: 'Filling', CAPPING: 'Capping', LABELLING: 'Labelling', CARTON: 'Carton sealer', BAGGING: 'Bagging', WRAPPING: 'Wrapping', VACUUM: 'Vacuum', STRAPPING: 'Strapping', CODER: 'Coder', CONVEYOR: 'Conveyor', FOOD: 'Food processing', LINE: 'Line', WEIGHER: 'Weigher', INDUCTION: 'Induction', SEALING: 'Sealer', SERVICE: 'Service / AMC', OTHER: 'Other' };
  const QUEUE = {
    unassigned: { label: 'Unassigned', icon: 'user', tone: 'blue' }, overdue: { label: 'Overdue first response', icon: 'alarm', tone: 'red' },
    details: { label: 'Older records: missing details', icon: 'edit', tone: 'amber' }, attention: { label: 'Needs attention', icon: 'alarm', tone: 'red' }, duplicates: { label: 'Possible duplicates', icon: 'copy', tone: 'purple' },
    missed: { label: 'Missed calls', icon: 'missed', tone: 'rose' }, new: { label: 'New today', icon: 'inbox', tone: 'green' },
    failed: { label: 'Failed captures', icon: 'alarm', tone: 'red' }, language: { label: 'Language reassignment', icon: 'user', tone: 'amber' },
    location: { label: 'Location verification', icon: 'edit', tone: 'amber' }, invalid: { label: 'Invalid enquiries', icon: 'alarm', tone: 'red' },
    assignment_exceptions: { label: 'Assignment exceptions', icon: 'user', tone: 'purple' },
    service: { label: 'Service complaints', icon: 'tool', tone: 'amber' }, amc: { label: 'AMC requests', icon: 'tool', tone: 'purple' },
    routing: { label: 'Request type to confirm', icon: 'alarm', tone: 'amber' },
    number: { label: 'Number to verify', icon: 'missed', tone: 'rose' },
  };

  // 12 Dec 2026 (three-panel brief): st.only / st.title - the Inside Sales sidebar opens the desk on one section
  // (Enquiry Validation, Exception Queues ...) showing only that section's queues.
  let st = { mode: null, only: null, title: null, queue: 'unassigned', page: 1, per_page: 10, search: '', source: '', product:'', machine: '', preset: 'today', from: '', to: '', state:'',city:'',owner:'',status:'',category:'',locationState:'',locationCity:'',locationStatus:'pending',full: null };
  let last = null; let loading = false;

  function range() {
    const t = istToday();
    if (st.preset === '7d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10), to: t };
    if (st.preset === '30d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), to: t };
    if (st.preset === 'custom') return { from: st.from || t, to: st.to || t };
    return { from: t, to: t };
  }
  function view() { return document.getElementById('view-enquiries'); }
  function root() {
    const v = view(); if (!v) return null;
    let r = document.getElementById('deskRoot');
    if (!r) { r = document.createElement('div'); r.id = 'deskRoot'; r.className = 'desk-root'; v.insertBefore(r, v.firstChild); }
    return r;
  }
  function setFull(full) {
    st.full = full; const v = view(); if (!v) return;
    v.classList.toggle('desk-on', !full);
    let back = document.getElementById('deskBackBar');
    if (full && !back) {
      back = document.createElement('div'); back.id = 'deskBackBar'; back.className = 'desk-back';
      back.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="deskBackBtn">${icon('inbox', 16)} ${isSA() ? 'Open Enquiry Desk' : 'Back to Enquiry Desk'}</button><span class="desk-muted">${isSA() ? 'Unassigned, overdue first response, details missing, duplicates, missed calls' : 'Full enquiry list'}</span>`;
      v.insertBefore(back, v.firstChild); document.getElementById('deskBackBtn').onclick = () => { setFull(false); load(); };
    }
    if (back) back.hidden = !full;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="desk-head">
        <div><h1 id="deskTitle">Enquiry Desk</h1><p class="desk-sub">Check enquiry details, review exceptions, and assign eligible Sales Engineers.</p></div>
        <div class="desk-head-ctl">
          <label class="desk-ctl"><span class="sr-only">Period</span><select id="deskPeriod"><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="custom">Custom dates</option></select></label>
          <label class="desk-ctl desk-custom-date" id="deskFromWrap" hidden><span class="sr-only">From date</span><input type="date" id="deskFrom" aria-label="From date"></label>
          <label class="desk-ctl desk-custom-date" id="deskToWrap" hidden><span class="sr-only">To date</span><input type="date" id="deskTo" aria-label="To date"></label>
          ${isSA() ? '' : '<!-- 12 Dec 2026: service enquiries are registered by the Support Coordinator -->'}${!isSA() ? '' : `<button type="button" class="btn btn-ghost desk-btn" id="deskService">${icon('tool', 16)} Register service enquiry</button>`}
          ${isSA()?'<button type="button" class="btn btn-ghost desk-btn" id="deskLocationMaster">Location master</button>':''}
          <button type="button" class="btn btn-ghost desk-btn desk-to-dash" id="deskToDash" hidden>&larr; Back to Dashboard</button>
          <button type="button" class="btn btn-ghost desk-btn" id="deskFull">${icon('list', 16)} Full enquiry list</button>
          <button type="button" class="btn btn-primary desk-btn-primary" id="deskNew">${icon('plus', 16)} New Enquiry</button>
        </div>
      </header>
      <div id="deskStatus" role="status" aria-live="polite"></div>
      <form class="desk-global-filters" id="deskGlobalFilters" aria-label="Filter dashboard and reports"></form>
      <div class="desk-summary" id="deskSummary" aria-label="Enquiry totals"></div>
      <div class="desk-kpis" id="deskKpis" role="tablist" aria-label="Work queues"></div>
      <div id="deskMain"></div>`;
    document.getElementById('deskPeriod').onchange = (e) => { st.preset = e.target.value; if (st.preset === 'custom') { st.from ||= istToday(); st.to ||= istToday(); } document.getElementById('deskFromWrap').hidden = st.preset !== 'custom'; document.getElementById('deskToWrap').hidden = st.preset !== 'custom'; document.getElementById('deskFrom').value = st.from; document.getElementById('deskTo').value = st.to; st.page = 1; load(); };
    document.getElementById('deskFrom').onchange = (e) => { st.from = e.target.value; st.page = 1; load(); };
    document.getElementById('deskTo').onchange = (e) => { st.to = e.target.value; st.page = 1; load(); };
    document.getElementById('deskNew').onclick = () => { const b = document.getElementById('newEnquiryBtn2'); if (b) b.click(); };
    document.getElementById('deskFull').onclick = () => setFull(true);
    // 23 Dec 2026 (Inside Sales Batch C): a queue opened from the Inside Sales Dashboard goes back to it in one click.
    document.getElementById('deskToDash').onclick = () => { if (window.tpPanel && window.tpPanel.isp) window.tpPanel.isp.open('dashboard'); };
    if (document.getElementById('deskService')) document.getElementById('deskService').onclick = () => { const b = document.getElementById('newServiceComplaintBtn'); if (b) b.click(); else msg('The service enquiry form is not available.', 'warn'); };
    document.getElementById('deskLocationMaster')?.addEventListener('click',openLocationMaster);
  }
  function msg(t, tone) { const el = document.getElementById('deskStatus'); if (!el) return; el.className = t ? `desk-status desk-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  // A click while a load is running (e.g. a queue tile) used to be dropped, so the old queue stayed on screen
  // (20 Nov 2026). It is now remembered and loaded as soon as the running load finishes.
  let reloadAfter = false;
  async function load() {
    if (loading) { reloadAfter = true; return; }
    loading = true;
    const r = range();
    const qs = new URLSearchParams({ from: r.from, to: r.to, queue: st.queue, page: String(st.page), per_page: String(st.per_page) });
    if (st.search) qs.set('search', st.search); if (st.source) qs.set('source', st.source); if (st.machine) qs.set('machine_type', st.machine);
    if(st.state)qs.set('state',st.state);if(st.city)qs.set('city',st.city);if(st.product)qs.set('product',st.product);if(st.owner)qs.set('owner_id',st.owner);if(st.status)qs.set('status',st.status);if(st.category)qs.set('category',st.category);
    if(st.queue==='location'){if(st.locationState)qs.set('location_state',st.locationState);if(st.locationCity)qs.set('location_city',st.locationCity);if(st.locationStatus)qs.set('location_status',st.locationStatus);}
    if (!last) document.getElementById('deskKpis').innerHTML = '<div class="desk-kpi desk-skel"></div>'.repeat(6);
    try { last = await api(`/enquiry-desk?${qs}`); msg(''); st.page = last.page; render(); }
    catch (e) {
      msg(e.status === 403 ? 'You do not have access to the enquiry desk.' : `Could not load the enquiry desk: ${e.message || 'error'}.`, 'error');
      if (!last) document.getElementById('deskMain').innerHTML = '<div class="card desk-empty">The enquiry desk is unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="deskRetry">Try again</button></div>';
      document.getElementById('deskRetry')?.addEventListener('click', load);
    } finally {
      loading = false;
      if (reloadAfter) { reloadAfter = false; load(); }
    }
  }

  function render() {
    const d = last; const k = d.kpis;
    // 13 Dec 2026 (owner: Exception Queues redesign): only the actionable queues, their filters, records and actions -
    // no repeated dashboard cards, charts or report blocks, every outstanding item whatever its date (the action queues
    // never used the period), in the same navy table style as Follow-up Monitoring.
    const exc = st.mode === 'exceptions';
    { const back = document.getElementById('deskToDash'); if (back) back.hidden = !(exc && me() && me().tier === 'inside_sales'); }
    { const r = document.getElementById('deskRoot'); if (r) r.classList.toggle('desk-exc', exc); const sub = r && r.querySelector('.desk-sub'); if (sub) sub.textContent = exc ? 'Every outstanding exception, whatever its date. Resolve it here; a correction retries the assignment automatically under the current rules. Service and AMC requests go to their own panels.' : 'Check enquiry details, review exceptions, and assign eligible Sales Engineers.'; }
    const fopts=d.analytics?.options||{};const cities=(fopts.cities_by_state||{})[st.state]||[];
    const select=(id,label,items,val,blank='All')=>`<label><span>${label}</span><select id="${id}"><option value="">${blank}</option>${items.map(x=>{const v=typeof x==='object'?x.id:x;const t=typeof x==='object'?x.name:x;return`<option value="${esc(v)}" ${String(val)===String(v)?'selected':''}>${esc(t)}</option>`}).join('')}</select></label>`;
    document.getElementById('deskGlobalFilters').innerHTML=`<strong>Filter dashboard</strong>${select('deskGlobalSource','Source',fopts.sources||[],st.source,'All sources')}${select('deskGlobalState','State',fopts.states||[],st.state,'All states')}${select('deskGlobalCity','City',cities,st.city,'All cities')}${select('deskGlobalProduct','Product',fopts.products||[],st.product,'All products')}${select('deskGlobalOwner','Sales Engineer',fopts.engineers||[],st.owner,'All engineers')}${select('deskGlobalStatus','Enquiry status',fopts.statuses||[],st.status,'All statuses')}${select('deskGlobalCategory','Category',fopts.categories||[],st.category,'All categories')}
      <button class="btn btn-primary btn-sm" type="submit">Apply filters</button><button class="btn btn-ghost btn-sm" type="button" id="deskClearGlobal">Clear</button>${exc ? '' : `<button class="btn btn-ghost btn-sm" type="button" id="deskExportReports">Download report CSV</button>${isSA()?'<button class="btn btn-ghost btn-sm" type="button" id="deskDailySummarySettings">Daily summary setup</button>':''}`}`;
    if (exc) { const strong = document.querySelector('#deskGlobalFilters strong'); if (strong) strong.textContent = 'Filter exceptions'; }
    document.getElementById('deskGlobalState').addEventListener('change',e=>{const available=(fopts.cities_by_state||{})[e.target.value]||[];if(!available.includes(st.city))st.city='';const city=document.getElementById('deskGlobalCity');city.innerHTML=`<option value="">All cities</option>${available.map(x=>`<option value="${esc(x)}" ${st.city===x?'selected':''}>${esc(x)}</option>`).join('')}`;});
    document.getElementById('deskGlobalFilters').onsubmit=e=>{e.preventDefault();st.source=document.getElementById('deskGlobalSource').value;st.state=document.getElementById('deskGlobalState').value;st.city=document.getElementById('deskGlobalCity').value;st.product=document.getElementById('deskGlobalProduct').value;st.owner=document.getElementById('deskGlobalOwner').value;st.status=document.getElementById('deskGlobalStatus').value;st.category=document.getElementById('deskGlobalCategory').value;st.page=1;load();};
    document.getElementById('deskClearGlobal').onclick=()=>{st.source=st.state=st.city=st.product=st.owner=st.status=st.category='';st.page=1;load();};
    if (document.getElementById('deskExportReports')) document.getElementById('deskExportReports').onclick=()=>{const r=range();const q=new URLSearchParams({from:r.from,to:r.to});for(const [key,val] of [['source',st.source],['state',st.state],['city',st.city],['product',st.product],['owner_id',st.owner],['status',st.status],['category',st.category]])if(val)q.set(key,val);window.location.href=`/api/enquiry-desk/reports.csv?${q}`;};
    document.getElementById('deskDailySummarySettings')?.addEventListener('click',openDailySummarySettings);
    const cards=[['total_enquiries','Total enquiries','new'],['new_today','New today','new'],['automatically_assigned','Automatically assigned','report'],['waiting_for_assignment','Waiting for assignment','unassigned'],['needs_attention','Needs attention','attention'],['first_contact_overdue','First contact overdue','overdue'],['failed_captures','Failed captures','failed'],['service_complaints','Service complaints','service'],['amc_requests','AMC requests','amc']];
    document.getElementById('deskSummary').innerHTML=exc?'':cards.map(([key,label,target])=>`<button type="button" class="desk-summary-card" data-summary="${target}" data-metric="${key}" ${target==='report'?'data-report="assignments"':''}><b>${num(k[key]||0)}</b><span>${label}</span></button>`).join('');
    document.querySelectorAll('#deskSummary [data-summary]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.report){document.getElementById('deskAssignmentReport')?.scrollIntoView({behavior:'smooth',block:'start'});document.getElementById('deskAssignmentDetails')?.setAttribute('open','');return;}if(b.dataset.metric==='new_today'){st.preset='today';st.from='';st.to='';const p=document.getElementById('deskPeriod');if(p)p.value='today';}st.queue=b.dataset.summary;st.page=1;load();}));
    const foot = {
      unassigned: 'waiting for a Sales Engineer', overdue: 'never contacted, past the response time',
      attention: 'details missing or first contact overdue', // 10 Dec 2026: was missing, so the card showed "undefined"
      details: k.details_overdue ? `<span class="desk-bad">${num(k.details_overdue)} overdue</span>` : 'need product or city',
      duplicates: 'same phone, email or GST number', missed: k.missed_not_called_back ? `<span class="desk-bad">${num(k.missed_not_called_back)} not called back</span>` : 'all called back',
      new: `${num(k.assigned_in_period)} assigned in the period`,
      failed: 'needs retry or review', language: 'waiting for an eligible speaker',
      location: 'confirm city and state before assignment', invalid: 'flagged for review; never deleted', assignment_exceptions: 'owner may not cover the verified location',
      service:'customer support requests',amc:'maintenance contract requests',
      number:'marked wrong by the engineer; check, do not call',
    };
    const newLabel = st.preset === 'today' ? 'New today' : 'New in period';
    { const t = document.getElementById('deskTitle'); if (t) t.textContent = st.title || 'Enquiry Desk'; }
    // 23 Dec 2026 (DEF-IS-19): the retired missing-details queue shows only while older records remain in it.
    document.getElementById('deskKpis').innerHTML = deskQueues().filter((key) => key !== 'details' || d.counts.details || st.queue === 'details' || !me() || me().tier !== 'inside_sales').map((key) => `<button type="button" role="tab" aria-selected="${st.queue === key}" class="desk-kpi desk-t-${QUEUE[key].tone} ${st.queue === key ? 'active' : ''}" data-queue="${key}">
      <span class="desk-kpi-ic">${icon(QUEUE[key].icon, 24)}</span><span class="desk-kpi-b"><span class="desk-kpi-l">${esc(key === 'new' ? newLabel : QUEUE[key].label)}</span><span class="desk-kpi-v">${num(d.counts[key])}</span><span class="desk-kpi-f">${foot[key] || ''}</span></span></button>`).join('');
    document.querySelectorAll('#deskKpis [data-queue]').forEach((b) => b.addEventListener('click', () => { st.queue = b.dataset.queue; st.page = 1; load(); }));

    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    const hasSrc = !exc && d.sources_today.length > 0;
    const sr=d.first_contact_sla_report||{};
    const reportTable=(left,right,rows,key,format=x=>num(x.count))=>`<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>${left}</th><th>${right}</th></tr></thead><tbody>${(rows||[]).map(x=>`<tr><td>${esc(x[key]||'Not recorded')}</td><td>${esc(format(x))}</td></tr>`).join('')||`<tr><td colspan="2">No records for these filters.</td></tr>`}</tbody></table></div>`;
    const ar=d.analytics.reports;
    const batch4Reports=`<section class="card desk-reports"><h2>Additional reports</h2><details id="deskAssignmentDetails"><summary id="deskAssignmentReport">Engineer assignments — automatic ${num(ar.assignments.automatic)}, manual ${num(ar.assignments.manual)}, unassigned ${num(ar.assignments.unassigned)}</summary>${reportTable('Sales Engineer','Assigned / automatic / manual / open',ar.assignments.by_engineer,'employee',x=>`${num(x.assigned)} / ${num(x.automatic)} / ${num(x.manual)} / ${num(x.open)}`)}</details><details><summary>Failed capture recovery — ${num(ar.failed_captures.total)} total, ${num(ar.failed_captures.recovered)} recovered, ${num(ar.failed_captures.pending)} waiting</summary><p>Retry attempts: ${num(ar.failed_captures.retry_attempts)}</p>${reportTable('Failure reason','Count',ar.failed_captures.by_reason,'reason')}</details><details><summary>Duplicate and verification review</summary><p>Possible duplicates: ${num(ar.duplicate_verification.possible_duplicates)} · Reviewed: ${num(ar.duplicate_verification.reviewed_duplicates)} · Location checks waiting: ${num(ar.duplicate_verification.location_pending)} · Customer detail corrections: ${num(ar.duplicate_verification.corrected_customer_details)}</p></details><details><summary>Service and AMC</summary><p>Service complaints: ${num(ar.service_amc.service_complaints)} · Pending: ${num(ar.service_amc.service_pending)} · Routed: ${num(ar.service_amc.service_routed)} · Overdue: ${num(ar.service_amc.service_overdue)}</p><p>AMC requests: ${num(ar.service_amc.amc_requests)} · Pending: ${num(ar.service_amc.amc_pending)} · Routed: ${num(ar.service_amc.amc_routed)}</p></details></section>`;
    const reports = `<section class="card desk-reports"><h2>Enquiry distribution</h2><div class="desk-report-grid"><div><h3>By state</h3><table class="desk-table"><thead><tr><th>State</th><th>Total</th><th>Unassigned</th><th>Overdue</th></tr></thead><tbody>${(d.state_report || []).slice(0,12).map((x)=>`<tr><td>${esc(x.state)}</td><td>${num(x.total)}</td><td>${num(x.unassigned)}</td><td>${num(x.overdue)}</td></tr>`).join('') || '<tr><td colspan="4">No enquiry data for this period.</td></tr>'}</tbody></table></div><div><h3>By Sales Engineer</h3><table class="desk-table"><thead><tr><th>Employee</th><th>Assigned</th><th>Open</th></tr></thead><tbody>${(d.engineer_report || []).slice(0,12).map((x)=>`<tr><td>${esc(x.employee)}</td><td>${num(x.assigned)}</td><td>${num(x.open)}</td></tr>`).join('') || '<tr><td colspan="3">No assignments for this period.</td></tr>'}</tbody></table></div></div><details><summary>First-contact SLA report (${num(sr.total_assigned)} assignment cycles)</summary><p>Contacted within SLA: <b>${num(sr.contacted_within_sla)}</b> · After SLA: <b>${num(sr.contacted_after_sla)}</b> · Still overdue: <b>${num(sr.still_overdue)}</b> · Average first-contact time: <b>${sr.average_first_contact_ms==null?'—':esc(fmtDuration(sr.average_first_contact_ms))}</b></p><div class="desk-report-grid"><div><h3>By Sales Engineer</h3><table class="desk-table"><thead><tr><th>Employee</th><th>Assigned</th><th>Within SLA</th><th>After SLA</th><th>Overdue</th></tr></thead><tbody>${Object.entries(sr.by_employee||{}).map(([name,x])=>`<tr><td>${esc(name)}</td><td>${num(x.assigned)}</td><td>${num(x.within_sla)}</td><td>${num(x.after_sla)}</td><td>${num(x.overdue)}</td></tr>`).join('')||'<tr><td colspan="5">No first-contact SLA cycles in this period.</td></tr>'}</tbody></table></div><div><h3>By enquiry source</h3><table class="desk-table"><thead><tr><th>Source</th><th>Assigned</th><th>Within SLA</th><th>After SLA</th><th>Overdue</th></tr></thead><tbody>${Object.entries(sr.by_source||{}).map(([name,x])=>`<tr><td>${esc(name)}</td><td>${num(x.assigned)}</td><td>${num(x.within_sla)}</td><td>${num(x.after_sla)}</td><td>${num(x.overdue)}</td></tr>`).join('')||'<tr><td colspan="5">No first-contact SLA cycles in this period.</td></tr>'}</tbody></table></div></div></details><details><summary>Recent assignment history (${(d.assignment_history || []).length})</summary><div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Date</th><th>Enquiry</th><th>From</th><th>To</th><th>Reason</th><th>By</th></tr></thead><tbody>${(d.assignment_history || []).map((x)=>`<tr><td>${esc(fmtTime(x.created_at))}</td><td><button type="button" class="desk-link" data-open="${esc(x.lead_id)}">${esc(x.lead_id)}</button></td><td>${esc(x.previous_owner || 'Unassigned')}</td><td>${esc(x.new_owner || 'Unassigned')}</td><td>${esc(x.detail || x.reason)}</td><td>${esc(x.changed_by || 'System')}</td></tr>`).join('') || '<tr><td colspan="6">No assignment changes yet.</td></tr>'}</tbody></table></div></details></section>`;
    document.getElementById('deskMain').innerHTML = `<div class="desk-layout${hasSrc ? '' : ' desk-layout-full'}"><section class="card desk-list" aria-label="${esc(QUEUE[d.queue].label)}">
        <form class="desk-filters" id="deskFilterForm" role="search">
          <h2>${icon(QUEUE[d.queue].icon, 18)} ${esc(d.queue === 'new' ? newLabel : QUEUE[d.queue].label)} <span class="desk-count">${num(d.total)}</span></h2>
          <label class="desk-search">${icon('search', 16)}<input type="search" id="deskSearch" placeholder="Search enquiry, customer, phone, product..." value="${esc(st.search)}" aria-label="Search this queue"></label>
          <label><span class="sr-only">Source</span><select id="deskSource"><option value="">All sources</option>${d.options.sources.map((s) => `<option value="${esc(s)}" ${st.source === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
          <label><span class="sr-only">Machine type</span><select id="deskMachine"><option value="">All machine types</option>${(d.options.machine_types || []).map((c) => `<option value="${esc(c)}" ${st.machine === c ? 'selected' : ''}>${esc(MT[c] || c)}</option>`).join('')}</select></label>
          ${d.queue==='location'?`<label><span class="sr-only">State</span><select id="deskLocationState"><option value="">All states</option>${(d.location_options?.states||[]).map(x=>`<option ${st.locationState===x?'selected':''}>${esc(x)}</option>`).join('')}</select></label>
          <label><span class="sr-only">City</span><input id="deskLocationCity" value="${esc(st.locationCity)}" placeholder="Filter city"></label>
          <label><span class="sr-only">Verification status</span><select id="deskLocationStatus"><option value="pending" ${st.locationStatus==='pending'?'selected':''}>Needs checking</option><option value="follow_up_requested" ${st.locationStatus==='follow_up_requested'?'selected':''}>Further checking requested</option><option value="verified" ${st.locationStatus==='verified'?'selected':''}>Verified</option><option value="all" ${st.locationStatus==='all'?'selected':''}>All statuses</option></select></label>`:''}
          <button type="submit" class="btn btn-primary btn-sm desk-btn-primary">Apply</button>
        </form>
        ${d.items.length ? table(d) : `<div class="desk-empty">${d.queue === 'missed' ? 'No missed calls for these filters.' : d.queue === 'failed' ? 'No failed captures are waiting for review.' : d.queue === 'language' ? 'No language reassignment is waiting.' : d.queue==='location'?'No locations need checking for this filter.':d.queue==='invalid'?'No enquiries are currently flagged invalid.':d.queue==='assignment_exceptions'?'No assignment exceptions are waiting.':d.queue==='number'?'No phone numbers are waiting to be verified.':'Nothing waiting here.'}</div>`}
        <div class="desk-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)}</span><span class="desk-pages">${pager(d.page, d.pages)}</span></div>
      </section>
      ${hasSrc ? `<aside class="card desk-side" aria-labelledby="deskSrcT"><h2 id="deskSrcT">Enquiries by source</h2>
        <ul class="desk-src">${d.sources_today.map((s) => `<li><span>${esc(s.source)}</span><span class="desk-bar"><span style="width:${Math.max(4, (s.count / Math.max(...d.sources_today.map((x) => x.count))) * 100)}%"></span></span><b>${num(s.count)}</b></li>`).join('')}</ul>
        <p class="desk-muted desk-note">Assign qualified enquiries to a Sales Engineer. Discounts and prices are handled by the sales team.</p>
      </aside>` : ''}</div>${exc ? '' : reports + batch4Reports}`;
    const m = document.getElementById('deskMain');
    document.getElementById('deskFilterForm').onsubmit = (e) => { e.preventDefault(); st.search = document.getElementById('deskSearch').value.trim(); st.source = document.getElementById('deskSource').value; st.machine = (document.getElementById('deskMachine') || {}).value || ''; st.locationState=document.getElementById('deskLocationState')?.value||'';st.locationCity=document.getElementById('deskLocationCity')?.value.trim()||'';st.locationStatus=document.getElementById('deskLocationStatus')?.value||'pending'; st.page = 1; load(); };
    m.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(); }));
    m.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => call(b.dataset.call)));
    m.querySelectorAll('[data-log]').forEach((b) => b.addEventListener('click', () => logCall(b.dataset.log)));
    m.querySelectorAll('[data-svc]').forEach((b) => b.addEventListener('click', () => toService(d.items.find((x) => x.id === b.dataset.svc))));
    m.querySelectorAll('.desk-table').forEach((t) => { const labels = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim()); t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((c, i) => { if (labels[i]) c.setAttribute('data-label', labels[i]); })); });
    m.querySelectorAll('[data-assign]').forEach((b) => b.addEventListener('click', () => assign(b.dataset.assign)));
    m.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openLead(b.dataset.open)));
    m.querySelectorAll('[data-details]').forEach((b) => b.addEventListener('click', () => { if (typeof window.openDetailsMissingQueue === 'function') window.openDetailsMissingQueue(); }));
    m.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => review(b.dataset.review, b.dataset.decision)));
    m.querySelectorAll('[data-dupres]').forEach((b) => b.addEventListener('click', () => resolveHeld(b.dataset.dupres, b.dataset.action, d.items.find((x) => x.id === b.dataset.dupres))));
    m.querySelectorAll('[data-classify]').forEach((b) => b.addEventListener('click', () => classifyRequest(b.dataset.classify, b.dataset.type)));
    m.querySelectorAll('[data-escalate-type]').forEach((b) => b.addEventListener('click', () => escalate(b.dataset.escalateType, b.dataset.escalateId)));
    m.querySelectorAll('[data-capture-retry]').forEach((b) => b.addEventListener('click', () => retryCapture(b.dataset.captureRetry)));
    m.querySelectorAll('[data-capture-location]').forEach((b) => b.addEventListener('click', () => openCaptureLocation(d.items.find((x) => String(x.failure_id) === b.dataset.captureLocation))));
    m.querySelectorAll('[data-capture-dismiss]').forEach((b) => b.addEventListener('click', () => dismissCapture(b.dataset.captureDismiss)));
    m.querySelectorAll('[data-verify-location]').forEach((b)=>b.addEventListener('click',()=>openLocationVerification(d.items.find((x)=>String(x.id)===b.dataset.verifyLocation))));
    m.querySelectorAll('[data-follow-location]').forEach((b)=>b.addEventListener('click',()=>requestLocationFollowup(b.dataset.followLocation)));
    m.querySelectorAll('[data-correct-customer]').forEach((b)=>b.addEventListener('click',()=>openCustomerCorrection(b.dataset.correctCustomer)));
    m.querySelectorAll('[data-confirm-number]').forEach((b)=>b.addEventListener('click',()=>openConfirmNumber(b.dataset.confirmNumber)));
    m.querySelectorAll('[data-mark-invalid]').forEach((b)=>b.addEventListener('click',()=>openInvalidDialog(b.dataset.markInvalid)));
    m.querySelectorAll('[data-restore-invalid]').forEach((b)=>b.addEventListener('click',()=>restoreInvalid(b.dataset.restoreInvalid)));
    m.querySelectorAll('[data-history]').forEach((b)=>b.addEventListener('click',()=>showCorrectionHistory(b.dataset.history)));
  }

  const leadCell = (r) => `<th scope="row"><button type="button" class="desk-link" data-open="${esc(r.id)}">${esc(r.customer)}</button>${serviceTag(r)}${r.contact ? `<div class="desk-muted">${esc(r.contact)}</div>` : ''}<div class="desk-muted desk-mono">${esc(r.id)}</div></th>`;
  // 11 Dec 2026: Inside Sales validates, verifies and assigns; it does not call. "Log call" / "Call" appear only for roles
  // that place calls (last.can_call from services/calling-policy.js).
  const canLog = () => typeof canUseQuickCall === 'function' && canUseQuickCall();
  const callBtn = (id) => (!last.can_call ? '' : canLog()
    ? `<button type="button" class="desk-act desk-act-call" data-log="${esc(id)}">${icon('phone', 14)} Log call</button>`
    : `<button type="button" class="desk-act desk-act-call" data-call="${esc(id)}">${icon('phone', 14)} Call</button>`);
  // Service / AMC requests go to the Service team, not to a salesman.
  const serviceTag = (r) => (r.service ? '<span class="desk-pill desk-svc" title="A service or AMC request: send it to the Service team">Service</span>' : '');
  // D4 (18 Dec 2026): the number has its own deadline and escalation; the engineer's first-contact clock waits meanwhile.
  function verifyCell(r) {
    const left = Number(r.first_contact_remaining_ms); const mins = Math.max(0, Math.round(left / 60000));
    const fc = r.first_contact_was_overdue ? 'First contact was already overdue' : r.first_contact_paused ? `First-contact clock paused${Number.isFinite(left) && r.first_contact_remaining_ms != null ? `, ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`} left` : ''}` : '';
    return `${r.verify_by ? (r.verify_overdue ? `<span class="desk-pill desk-bad-pill">Overdue</span><div class="desk-muted">was due ${esc(fmtTime(r.verify_by))}</div>` : esc(fmtTime(r.verify_by))) : '—'}${Number(r.escalation_level) > 0 ? `<div class="desk-muted">Escalated to level ${num(r.escalation_level)}</div>` : ''}${fc ? `<div class="desk-muted">${esc(fc)}</div>` : ''}`;
  }
  function table(d) {
    const head = (cols) => `<thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead>`;
    // (phone cards: labels are added after drawing, from the header, see labelCells)
    // Service and AMC requests are handled on the Service Desk / AMC Coordinator Desk; Inside Sales only watches their routing here.
    if(d.queue==='service')return `<div class="desk-table-wrap"><table class="desk-table">${head(['Complaint','Customer','Location','Status','Received','Action'])}<tbody>${d.items.map(x=>`<tr><th scope="row">${esc(x.id)}</th><td>${esc(x.customer)}</td><td>${esc([x.city,x.state].filter(Boolean).join(', ')||'Not recorded')}</td><td>${esc(x.status||'New')}</td><td>${esc(fmtTime(x.created_at))}</td><td class="desk-acts">${escBtn(x)||'<span class="desk-muted">With the Service Desk</span>'}</td></tr>`).join('')}</tbody></table></div>`;
    if(d.queue==='amc')return `<div class="desk-table-wrap"><table class="desk-table">${head(['Request','Customer','State','Status','Received','Action'])}<tbody>${d.items.map(x=>`<tr><th scope="row">${esc(x.id)}</th><td>${x.lead_id?`<button type="button" class="desk-link" data-open="${esc(x.lead_id)}">${esc(x.customer)}</button>`:esc(x.customer)}</td><td>${esc(x.state||'Not recorded')}</td><td>${esc(x.status||'Pending')}</td><td>${esc(fmtTime(x.created_at))}</td><td class="desk-acts">${escBtn(x)||'<span class="desk-muted">With the AMC desk</span>'}</td></tr>`).join('')}</tbody></table></div>`;
    if(d.queue==='routing')return `<div class="desk-table-wrap"><table class="desk-table">${head(['Enquiry','Phone','Source','Product','Location','Why it needs a decision','Received','Send to'])}<tbody>${d.items.map(r=>`<tr>${leadCell(r)}<td class="desk-mono">${esc(r.phone||'—')}</td><td>${esc(r.source)}</td><td>${esc(r.product||'—')}</td><td>${esc([r.city,r.state].filter(Boolean).join(', ')||'—')}</td><td>${esc(r.reason||'Request type not clear')}</td><td>${esc(fmtTime(r.created_at))}<div class="desk-muted">${esc(ago(r.created_at))}</div></td>
      <td class="desk-acts">${d.can_classify_requests?`<button type="button" class="desk-act desk-act-primary" data-classify="${esc(r.id)}" data-type="sales">Sales</button><button type="button" class="desk-act" data-classify="${esc(r.id)}" data-type="service">Service</button><button type="button" class="desk-act" data-classify="${esc(r.id)}" data-type="amc">AMC</button>`:'<span class="desk-muted">Classification not permitted</span>'}${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    if (d.queue === 'duplicates') {
      return `<div class="desk-table-wrap"><table class="desk-table">${head(['Enquiry', 'Possible duplicate of', 'Matched on', 'Flagged', 'Decision'])}<tbody>${d.items.map((f) => `<tr>
        <th scope="row">${f.lead ? `<button type="button" class="desk-link" data-open="${esc(f.lead.id)}">${esc(f.lead.company || f.lead.name || f.lead.id)}</button><div class="desk-muted desk-mono">${esc(f.lead.id)}</div>` : '—'}</th>
        <td>${f.matched_lead ? `${esc(f.matched_lead.company || f.matched_lead.name || f.matched_lead.id)}<div class="desk-muted desk-mono">${esc(f.matched_lead.id)}</div>` : '—'}</td>
        <td>${esc(String(f.match_on || '').toUpperCase())}</td><td>${esc(fmtTime(f.created_at))}</td>
        <td class="desk-acts">${f.held ? `<span class="desk-pill desk-warn">${f.kept_pending ? 'Kept pending' : 'Held, not assigned'}</span>` : ''}${!d.can_review_duplicates ? '<span class="desk-muted">Review not permitted</span>'
          : f.held ? `<button type="button" class="desk-act desk-act-primary" data-dupres="${esc(f.id)}" data-action="genuine_new">Genuine new</button><button type="button" class="desk-act" data-dupres="${esc(f.id)}" data-action="link_repeat">Link as repeat</button><button type="button" class="desk-act" data-dupres="${esc(f.id)}" data-action="duplicate">Duplicate</button><button type="button" class="desk-act" data-dupres="${esc(f.id)}" data-action="keep_pending">Keep pending</button>`
          : `<button type="button" class="desk-act" data-review="${esc(f.flag_id)}" data-decision="duplicate">Duplicate</button><button type="button" class="desk-act" data-review="${esc(f.flag_id)}" data-decision="not_duplicate">Not duplicate</button>`}${escBtn(f)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (d.queue === 'missed') {
      return `<div class="desk-table-wrap"><table class="desk-table">${head(['Time', 'Caller', 'Enquiry', 'Called back', 'Action'])}<tbody>${d.items.map((c) => `<tr>
        <td>${esc(fmtTime(c.at))}<div class="desk-muted">${esc(ago(c.at))}</div></td><td class="desk-mono">${esc(c.number)}</td>
        <th scope="row">${c.lead_id ? `<button type="button" class="desk-link" data-open="${esc(c.lead_id)}">${esc(c.customer)}</button>` : `<span class="desk-muted">${c.unknown_caller ? 'Unknown caller: no enquiry yet' : 'No matching enquiry'}</span>`}</th>
        <td>${c.called_back ? '<span class="desk-pill desk-ok">Yes</span>' : c.contact_made ? '<span class="desk-pill desk-ok">Customer called again</span>' : c.callback_attempts ? `<span class="desk-pill desk-warn">Tried ${esc(c.callback_attempts)}×, not reached</span>` : '<span class="desk-pill desk-warn">Not yet</span>'}</td>
        <td class="desk-acts">${last.can_call ? `<button type="button" class="desk-act desk-act-call" data-call="${esc(c.lead_id || c.number)}">${icon('phone', 14)} Call back</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (d.queue === 'details') {
      return `<div class="desk-table-wrap"><table class="desk-table">${head(['Enquiry', 'Phone', 'Source', 'Missing', 'Due', 'Action'])}<tbody>${d.items.map((r) => `<tr>
        ${leadCell(r)}<td class="desk-mono">${esc(r.phone || '—')}</td><td>${esc(r.source)}</td><td>${esc((r.missing || []).join(', ') || '—')}</td>
        <td>${r.overdue ? `<span class="desk-pill desk-bad-pill">Overdue</span>` : esc(r.due_at ? ago(r.due_at) : '—')}</td>
        <td class="desk-acts">${callBtn(r.id)}${last.can_complete_details ? `<button type="button" class="desk-act desk-act-primary" data-details="${esc(r.id)}">Complete &amp; assign</button>` : ''}${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    if (d.queue === 'failed') return `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Source / Reference</th><th>Failure reason</th><th>Received</th><th>Attempts / status</th><th>Resolution</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row">${esc(r.source)}<div class="desk-muted">${esc(r.external_lead_id || r.id)}</div></th><td>${esc(r.failure_reason)}${r.central ? `<div class="desk-muted">No verified state · central review. Entered: ${esc([r.payload?.city, r.payload?.state].filter(Boolean).join(', ') || 'no city or state')}${r.payload?.pincode ? ` · PIN ${esc(r.payload.pincode)}` : ''}</div>` : ''}</td><td>${esc(fmtTime(r.created_at))}</td><td>${num(r.attempts)} · ${esc(r.retry_status)}</td><td>${esc(r.resolution || 'Needs review')}</td><td class="desk-acts">${r.needs_location && ['pending','failed'].includes(r.retry_status) ? `<button type="button" class="desk-act desk-act-primary" data-capture-location="${num(r.failure_id)}">Verify location</button>` : ''}${r.retry_supported ? `<button type="button" class="desk-act desk-act-primary" data-capture-retry="${num(r.failure_id)}">Retry safely</button>` : `<span class="desk-muted">${r.retry_mode === 'mailbox' ? 'Mailbox will retry this unread message' : 'Correct sender details before retrying'}</span>`}<button type="button" class="desk-act" data-capture-dismiss="${num(r.failure_id)}">Dismiss</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    if (d.queue === 'language') return `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Customer</th><th>Preferred language</th><th>State / branch</th><th>Current Sales Engineer</th><th>Waiting since</th><th>Reason</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row"><button type="button" class="desk-link" data-open="${esc(r.id)}">${esc(r.customer || r.name || r.id)}</button><div class="desk-muted">${esc(r.id)}</div></th><td>${esc(r.language)}</td><td>${esc([r.state,r.branch].filter(Boolean).join(' · ') || '—')}</td><td>${esc(r.owner_name || 'Unassigned')}</td><td>${esc(fmtTime(r.created_at))}</td><td>${esc(r.reason || 'No available language-matched engineer')}</td><td class="desk-acts"><button type="button" class="desk-act" data-open="${esc(r.id)}">Open enquiry</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    if (d.queue === 'location') return `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Enquiry / customer</th><th>Original city / state</th><th>PIN</th><th>Suggested city / state</th><th>Why it needs checking</th><th>Status</th><th>Received</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row"><button type="button" class="desk-link" data-open="${esc(r.lead_id)}">${esc(r.customer)}</button><div class="desk-muted desk-mono">${esc(r.lead_id)}</div></th><td>${esc([r.original_city,r.original_state].filter(Boolean).join(', ')||'Not provided')}</td><td>${esc(r.original_pincode||'—')}</td><td>${esc([r.suggested_city,r.suggested_state].filter(Boolean).join(', ')||'No reliable suggestion')}</td><td>${esc(r.reason)}</td><td><span class="desk-pill ${r.status==='verified'?'desk-ok':r.status==='follow_up_requested'?'desk-warn':'desk-bad-pill'}">${esc(r.status.replace(/_/g,' '))}</span></td><td>${esc(fmtTime(r.received_date))}</td><td class="desk-acts">${['pending','follow_up_requested'].includes(r.status)?`<button type="button" class="desk-act desk-act-primary" data-verify-location="${esc(r.id)}">Verify Location</button><button type="button" class="desk-act" data-follow-location="${esc(r.id)}">Request further checking</button>`:''}<button type="button" class="desk-act" data-correct-customer="${esc(r.lead_id)}">Correct Details</button><button type="button" class="desk-act" data-history="${esc(r.lead_id)}">Review History</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    // 11 Dec 2026 (decision 3.2): numbers a Sales Engineer marked wrong. Inside Sales checks them without calling.
    if (d.queue === 'number') return `<p class="desk-muted">Check the number from the enquiry source, e-mail or customer form. Correct it, or confirm it is right; the engineer is then told to call. The enquiry stays open meanwhile.</p><div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Enquiry / customer</th><th>Number marked wrong</th><th>E-mail</th><th>Source</th><th>Sales Engineer</th><th>Flagged</th><th>Verify by</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row"><button type="button" class="desk-link" data-open="${esc(r.id)}">${esc(r.customer)}</button><div class="desk-muted desk-mono">${esc(r.id)}</div></th><td class="desk-mono">${esc(r.phone||'—')}</td><td>${esc(r.email||'—')}</td><td>${esc([r.source,r.source_detail].filter(Boolean).join(' · ')||'—')}</td><td>${esc(r.assigned_to||'—')}</td><td>${esc(fmtTime(r.created_at))}</td><td>${verifyCell(r)}</td><td class="desk-acts"><button type="button" class="desk-act desk-act-primary" data-correct-customer="${esc(r.id)}">Correct number</button><button type="button" class="desk-act" data-confirm-number="${esc(r.id)}">Number is right</button><button type="button" class="desk-act" data-history="${esc(r.id)}">Review History</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    if (d.queue === 'invalid') return `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Enquiry / customer</th><th>Contact</th><th>Location</th><th>Reason</th><th>Flagged by</th><th>Date</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row"><button type="button" class="desk-link" data-open="${esc(r.lead_id)}">${esc(r.customer)}</button><div class="desk-muted desk-mono">${esc(r.lead_id)}</div></th><td>${esc(r.phone||'—')}</td><td>${esc([r.city,r.state].filter(Boolean).join(', ')||'—')}</td><td>${r.reason_label?`<b>${esc(r.reason_label)}</b><div class="desk-muted">${esc(r.reason)}</div>`:esc(r.reason)}</td><td>${esc(r.flagged_by_name||'')}</td><td>${esc(fmtTime(r.created_at))}</td><td class="desk-acts"><button type="button" class="desk-act" data-history="${esc(r.lead_id)}">Review History</button><button type="button" class="desk-act desk-act-primary" data-restore-invalid="${esc(r.lead_id)}">Return to Enquiry</button></td></tr>`).join('')}</tbody></table></div>`;
    if (d.queue === 'assignment_exceptions') return `<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Enquiry / customer</th><th>Current owner</th><th>Previous location</th><th>Verified location</th><th>Reason</th><th>Date</th><th>Action</th></tr></thead><tbody>${d.items.map((r)=>`<tr><th scope="row"><button type="button" class="desk-link" data-open="${esc(r.lead_id)}">${esc(r.customer)}</button><div class="desk-muted desk-mono">${esc(r.lead_id)}</div></th><td>${esc(r.owner_name||'—')}</td><td>${esc([r.old_city,r.old_state].filter(Boolean).join(', ')||'—')}</td><td>${esc([r.new_city,r.new_state].filter(Boolean).join(', '))}</td><td>${esc(r.reason)}</td><td>${esc(fmtTime(r.created_at))}</td><td class="desk-acts"><button type="button" class="desk-act desk-act-primary" data-assign="${esc(r.lead_id)}">Review / Assign</button><button type="button" class="desk-act" data-history="${esc(r.lead_id)}">Review History</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
    const showOwner = d.queue === 'new' || d.queue === 'overdue';
    return `<div class="desk-table-wrap"><table class="desk-table">${head(['Enquiry', 'Phone', 'Source', 'Product', 'Location', 'Received', ...(showOwner ? ['Assigned To'] : []), 'Action'])}<tbody>${d.items.map((r) => `<tr>
      ${leadCell(r)}<td class="desk-mono">${esc(r.phone || '—')}</td><td>${esc(r.source)}</td><td>${esc(r.product || '—')}${r.machine_type && r.machine_type !== 'OTHER' ? ` <span class="desk-mt" title="${esc(r.machine_type_label || '')}">${esc(MT[r.machine_type] || r.machine_type)}</span>` : ''}</td><td>${esc([r.city, r.state].filter(Boolean).join(', ') || '—')}</td>
      <td>${esc(fmtTime(r.created_at))}<div class="desk-muted">${esc(d.queue === 'overdue' && r.sla_deadline ? `due ${ago(r.sla_deadline)}` : ago(r.created_at))}</div></td>
      ${showOwner ? `<td>${esc(r.assigned_to || 'Unassigned')}</td>` : ''}
      <td class="desk-acts">${callBtn(r.id)}${r.service && !r.owner_id ? `<button type="button" class="desk-act desk-act-primary" data-svc="${esc(r.id)}">Send to Service</button>` : !r.owner_id ? `<button type="button" class="desk-act desk-act-primary" data-assign="${esc(r.id)}">Assign</button>` : `<button type="button" class="desk-act" data-open="${esc(r.id)}">Open</button>`}<button type="button" class="desk-act" data-correct-customer="${esc(r.id)}">Correct Details</button><button type="button" class="desk-act" data-mark-invalid="${esc(r.id)}">Mark Invalid</button><button type="button" class="desk-act" data-history="${esc(r.id)}">Review History</button>${escBtn(r)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // 11 Dec 2026: Escalate (reason required, audited). Shown on rows that are an open exception, for roles that may escalate.
  const escBtn = (r) => (last && last.can_escalate && r && r.escalate ? `<button type="button" class="desk-act desk-act-esc" data-escalate-type="${esc(r.escalate.type)}" data-escalate-id="${esc(r.escalate.entity_id)}" title="${r.escalate.level ? `Escalated to level ${num(r.escalate.level)}` : 'Not escalated yet'}">Escalate${r.escalate.level ? ` (L${num(r.escalate.level)})` : ''}</button>` : '');
  function pager(page, pages) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="desk-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `data-pg="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    let out = btn(page - 1, '‹', 'Previous page', page <= 1);
    for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) out += btn(p, p, `Page ${p}`, false, p === page);
    return out + btn(page + 1, '›', 'Next page', page >= pages);
  }

  async function ensureLead(id) {
    if (typeof cache === 'undefined' || !cache) return false;
    cache.leads = cache.leads || [];
    if (cache.leads.some((l) => l.id === id)) return true;
    try { const l = await api(`/leads/${encodeURIComponent(id)}`); if (l && l.id) { cache.leads.push(l); return true; } } catch (_) { /* below */ }
    return false;
  }
  async function openLead(id) { if (!(await ensureLead(id))) { msg(`Could not open ${id}.`, 'warn'); return; } if (typeof window.openLeadActions === 'function') window.openLeadActions(id); }
  async function assign(id) { if (!(await ensureLead(id))) { msg(`Could not open ${id}.`, 'warn'); return; } if (typeof window.openReassignLeadModal === 'function') window.openReassignLeadModal(id); }
  async function logCall(id) { if (!(await ensureLead(id))) { msg(`Could not open ${id}.`, 'warn'); return; } if (typeof window.openQuickCall === 'function') window.openQuickCall(id); else call(id); }
  // Opens the service complaint form filled from the enquiry (customer, phone, place, machine).
  function toService(r) {
    const b = document.getElementById('newServiceComplaintBtn'); if (!b || !r) { msg('The service enquiry form is not available.', 'warn'); return; }
    b.click();
    setTimeout(() => {
      const set = (id, v) => { const el = document.getElementById(id); if (el && v && !el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } };
      set('sc_name', r.contact || r.customer); set('sc_company', r.contact ? r.customer : ''); set('sc_phone', r.phone);
      set('sc_state', r.state); set('sc_city', r.city); set('sc_product', r.product);
      set('sc_complaint', `From enquiry ${r.id}${r.product ? ` (${r.product})` : ''}: `);
    }, 150);
  }
  async function call(idOrNumber) { if (/^[A-Z]+-/.test(idOrNumber)) await ensureLead(idOrNumber); if (typeof window.triggerClickToDial === 'function') window.triggerClickToDial(idOrNumber); }
  async function review(flagId, decision) {
    try { await api(`/leads/duplicate-flags/${Number(flagId)}/review`, { method: 'POST', body: { decision } }); if (typeof toast === 'function') toast(decision === 'duplicate' ? 'Marked as duplicate' : 'Marked as not a duplicate', 'ok'); load(); }
    catch (e) { msg(`Could not save the review: ${e.message || 'error'}.`, 'error'); }
  }
  // 11 Dec 2026 (owner-approved): held possible duplicate -> a person decides. Nothing is deleted or merged.
  const DUP_TEXT = {
    genuine_new: ['Release as a genuine new enquiry', 'It is assigned by the normal rule (checked-in, covering Sales Engineer).', 'Release and assign'],
    link_repeat: ['Link as a repeat enquiry', 'It is linked to the existing enquiry and offered first to the same Sales Engineer (if checked in and covering it).', 'Link and assign'],
    duplicate: ['Confirm as duplicate', 'It is closed as a duplicate of the existing enquiry. Its details stay on its own record and a note is added to the existing enquiry.', 'Confirm duplicate'],
    keep_pending: ['Keep pending', 'It stays held and unassigned. Use this when you are still checking with the customer.', 'Keep pending'],
  };
  function resolveHeld(id, action, row) {
    const t = DUP_TEXT[action]; if (!t) return;
    const overlay = openActionModal(t[0], `<form class="desk-action-form"><p class="desk-muted">${esc(id)}${row && row.duplicate_of ? ` · possible duplicate of ${esc(row.duplicate_of)}` : ''}</p><p>${esc(t[1])}</p><label>Reason<textarea id="deskDupReason" required minlength="5" rows="3" placeholder="For example: customer confirmed a second machine for another plant"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">${esc(t[2])}</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); const status = overlay.querySelector('.desk-action-status');
      try { const r = await api(`/enquiry-desk/duplicates/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: { action, reason: overlay.querySelector('#deskDupReason').value } });
        overlay.remove(); msg(r.closed ? `${id} closed as a duplicate.` : r.held ? `${id} kept pending.` : r.assigned_to ? `${id} released and assigned.` : `${id} released. Waiting: ${r.waiting_reason || 'no eligible Sales Engineer is checked in'}.`, 'info'); load(); }
      catch (err) { status.textContent = err.message || 'Could not save.'; } });
  }
  const TYPE_TEXT = { sales: 'Sales enquiry: it is assigned to a checked-in, covering Sales Engineer.', service: 'Service request: a ticket is opened on the Service Desk of the state. Inside Sales does no technical work.', amc: 'AMC request: it goes to the AMC Coordinator Desk of the state.' };
  function classifyRequest(id, type) {
    const overlay = openActionModal(`Send ${id} to ${type === 'sales' ? 'Sales' : type === 'service' ? 'the Service Desk' : 'the AMC desk'}`, `<form class="desk-action-form"><p>${esc(TYPE_TEXT[type] || '')}</p><label>Reason<textarea id="deskClsReason" required minlength="5" rows="3" placeholder="For example: customer confirmed the machine is not working"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Confirm</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); const status = overlay.querySelector('.desk-action-status');
      try { const r = await api(`/enquiry-desk/routing/${encodeURIComponent(id)}/classify`, { method: 'POST', body: { type, reason: overlay.querySelector('#deskClsReason').value } });
        overlay.remove(); msg(r.routed_ref ? `${id} sent to ${type === 'service' ? `the Service Desk (${r.routed_ref})` : 'the AMC desk'}.` : r.held_for_duplicate_review ? `${id} is a sales enquiry and is held for duplicate review.` : r.assigned_to ? `${id} is a sales enquiry and was assigned.` : `${id} is a sales enquiry, waiting for a checked-in Sales Engineer.`, 'info'); load(); }
      catch (err) { status.textContent = err.message || 'Could not save.'; } });
  }
  function escalate(type, entityId) {
    const overlay = openActionModal('Escalate this exception', `<form class="desk-action-form"><p class="desk-muted">The next level in the Super Admin's escalation rule is told now, with your reason. This is recorded in the audit history.</p><label>Why does this need escalating?<textarea id="deskEscReason" required minlength="10" rows="3" placeholder="For example: customer has called three times and nobody is available in Karnataka"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Escalate</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); const status = overlay.querySelector('.desk-action-status');
      try { const r = await api('/enquiry-desk/escalations', { method: 'POST', body: { exception_type: type, entity_id: entityId, reason: overlay.querySelector('#deskEscReason').value } });
        overlay.remove(); msg(`Escalated to level ${r.level}: ${r.recipients} ${r.recipients === 1 ? 'person' : 'people'} told.`, 'info'); load(); }
      catch (err) { status.textContent = err.message || 'Could not escalate.'; } });
  }
  async function retryCapture(id) {
    try { const result = await api(`/enquiry-desk/failed-captures/${encodeURIComponent(id)}/retry`, { method:'POST', body:{} });
      msg(result.duplicate ? 'An existing enquiry matched. No duplicate lead was created.' : `Capture retried successfully${result.lead_id ? ` as ${result.lead_id}` : ''}.`, 'info'); st.queue='failed'; load(); }
    catch (e) { msg(`Retry failed: ${e.message || 'check the payload and try again.'}`, 'error'); load(); }
  }
  // 11 Dec 2026: a failed capture with no verified state - confirm state + city (verified list) with a reason, then the
  // server retries it through the normal capture and shared assignment. Nothing is pre-selected: the clue is shown only.
  function openCaptureLocation(row){
    if(!row)return;const opts=last?.location_options||{states:[],cities_by_state:{}};const states=opts.states||[];const cities=opts.cities_by_state||{};
    const p=row.payload||{};
    const overlay=openActionModal('Verify location of a failed capture',`<p class="desk-muted">This enquiry arrived without a state we can route. Confirm the location with the customer or the source, then it is assigned by the normal rule. The original values are kept.</p><div class="desk-original-location"><b>${esc(p.company||p.name||row.source)} · ${esc(row.external_lead_id||row.id)}</b><div>Entered: ${esc([p.city,p.state].filter(Boolean).join(', ')||'Not provided')} · PIN ${esc(p.pincode||'not provided')}</div>${p.address?`<div>Address: ${esc(p.address)}</div>`:''}${p.product?`<div>Product: ${esc(p.product)}</div>`:''}</div><form class="desk-action-form"><label>Confirmed state<select id="capVerifyState" required><option value="">Choose state</option>${states.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label><label>Confirmed city<select id="capVerifyCity" required><option value="">Choose verified city</option></select></label><label>How was this location confirmed?<textarea id="capVerifyReason" required minlength="5" rows="3" placeholder="For example: confirmed with the IndiaMART buyer profile"></textarea></label><div role="status" class="desk-action-status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save and assign</button></footer></form>`,true);
    const stateEl=overlay.querySelector('#capVerifyState');const cityEl=overlay.querySelector('#capVerifyCity');
    stateEl.addEventListener('change',()=>{cityEl.innerHTML=`<option value="">Choose verified city</option>${(cities[stateEl.value]||[]).map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;});
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const status=overlay.querySelector('.desk-action-status');status.textContent='Saving…';
      try{const r=await api(`/enquiry-desk/failed-captures/${encodeURIComponent(row.failure_id)}/verify-location`,{method:'POST',body:{state:stateEl.value,city:cityEl.value,reason:overlay.querySelector('#capVerifyReason').value}});overlay.remove();
        msg(r.duplicate?'Location saved. An existing enquiry matched, so no duplicate was created.':`Location saved and the enquiry was captured${r.lead_id?` as ${r.lead_id}`:''}.`,'info');load();}
      catch(err){status.textContent=err.message||'Could not save the location. The capture stays in the review queue.';}});
  }
  // 17 Dec 2026: an in-page dialog like every other desk action (was a browser prompt); the reason is checked before sending.
  function dismissCapture(id) {
    const overlay=openActionModal('Dismiss failed capture',`<form class="desk-action-form"><p class="desk-muted">Use this only for a capture that is not a real enquiry (for example the advertising platform's test data or a spam form). It stays in the records with your reason; nothing is deleted.</p><label>Why are you dismissing it?<textarea id="capDismissReason" required minlength="5" maxlength="500" rows="3"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Dismiss capture</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const status=overlay.querySelector('.desk-action-status');const reason=overlay.querySelector('#capDismissReason').value.trim();
      if(reason.length<5){status.textContent='Write at least 5 characters.';return;}
      const btn=e.currentTarget.querySelector('[type=submit]');btn.disabled=true;
      try { await api(`/enquiry-desk/failed-captures/${encodeURIComponent(id)}/dismiss`, { method:'POST', body:{ reason } }); overlay.remove(); msg('Failed capture dismissed with a reason.', 'info'); load(); }
      catch (err) { btn.disabled=false; status.textContent=`Could not dismiss this capture: ${err.message || 'error'}`; }});
  }

  function openActionModal(title,body,wide=false){
    document.getElementById('deskActionOverlay')?.remove();
    const overlay=document.createElement('div');overlay.id='deskActionOverlay';overlay.className='desk-action-overlay';
    overlay.innerHTML=`<section class="desk-action-modal ${wide?'desk-action-wide':''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button type="button" class="btn btn-ghost btn-sm" data-close>Close</button></header><div class="desk-action-body">${body}</div></section>`;
    overlay.addEventListener('click',(e)=>{if(e.target===overlay||e.target.closest('[data-close]'))overlay.remove();});document.body.appendChild(overlay);return overlay;
  }
  async function openDailySummarySettings(){
    try{
      const [cfg,hist]=await Promise.all([api('/enquiry-desk/daily-summary/settings'),api('/enquiry-desk/daily-summary/history?limit=8')]);
      const channels=[['in_app','In-app notification'],['email','Email (requires SMTP)'],['whatsapp','WhatsApp (requires provider setup)']];
      const overlay=openActionModal('Inside Sales daily summary',`<p class="desk-muted">The summary is scheduled in India time. A date, recipient and channel combination is recorded once, including failed or unconfigured delivery.</p><form id="deskDailyForm" class="desk-action-form"><label><span><input type="checkbox" name="enabled" ${cfg.enabled?'checked':''}> Enable scheduled summary</span></label><label>Delivery time (India time)<input type="time" name="time" value="${esc(cfg.time||'09:00')}" required></label><label>Recipients <select name="recipients" multiple size="6" required>${(cfg.recipients||[]).map(u=>`<option value="${u.id}" ${cfg.recipient_ids.includes(u.id)?'selected':''}>${esc(u.name)} — ${esc(u.tier)}${u.state?` · ${esc(u.state)}`:''}</option>`).join('')}</select><small>Only active authorised CRM users are listed. Each receives data within their own access scope.</small></label><fieldset><legend>Delivery channels</legend>${channels.map(([id,label])=>`<label><span><input type="checkbox" name="channel" value="${id}" ${cfg.channels.includes(id)?'checked':''}> ${label}</span></label>`).join('')}</fieldset><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Close</button><button type="submit" class="btn btn-primary">Save schedule</button></footer></form><h3>Recent delivery history</h3><div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Date</th><th>Recipient</th><th>Channel</th><th>Status</th><th>Details</th></tr></thead><tbody>${(hist.items||[]).map(x=>`<tr><td>${esc(x.summary_date)}</td><td>${esc(x.recipient_name||x.recipient_id)}</td><td>${esc(x.channel)}</td><td>${esc(x.status)}</td><td>${esc(x.failure_detail||'—')}</td></tr>`).join('')||'<tr><td colspan="5">No summaries have been attempted.</td></tr>'}</tbody></table></div>`,true);
      overlay.querySelector('#deskDailyForm').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;const status=overlay.querySelector('.desk-action-status');const recipients=[...form.elements.recipients.selectedOptions].map(o=>Number(o.value));const selected=[...form.querySelectorAll('[name="channel"]:checked')].map(x=>x.value);status.textContent='Saving…';try{await api('/enquiry-desk/daily-summary/settings',{method:'PUT',body:{enabled:form.elements.enabled.checked,time:form.elements.time.value,recipient_ids:recipients,channels:selected}});status.textContent='Schedule saved. It will run after the selected time on the next five-minute check.';}catch(err){status.textContent=err.message||'Could not save the schedule.';}});
    }catch(err){msg(err.message||'Could not load daily summary settings.','error');}
  }
  function openLocationVerification(row){
    if(!row)return;const opts=last?.location_options||{states:[],cities_by_state:{}};const states=opts.states||[];
    const initialState=states.includes(row.suggested_state)?row.suggested_state:states.includes(row.original_state)?row.original_state:'';
    const cities=opts.cities_by_state||{};const getCity=(state)=>cities[state]||[];
    const initialCity=getCity(initialState).includes(row.suggested_city)?row.suggested_city:getCity(initialState).includes(row.original_city)?row.original_city:'';
    const overlay=openActionModal('Verify customer location',`<p class="desk-muted">Check the original details. A suggestion is only a clue; choose the verified city and state after confirming them.</p><div class="desk-original-location"><b>${esc(row.customer)} · ${esc(row.lead_id)}</b><div>Entered: ${esc([row.original_city,row.original_state].filter(Boolean).join(', ')||'Not provided')} · PIN ${esc(row.original_pincode||'not provided')}</div><div>Suggestion: ${esc([row.suggested_city,row.suggested_state].filter(Boolean).join(', ')||'No reliable suggestion')} · ${esc(row.reason)}</div></div><form id="deskVerifyLocationForm" class="desk-action-form"><label>Confirmed state<select id="deskVerifyState" required><option value="">Choose state</option>${states.map(x=>`<option value="${esc(x)}" ${x===initialState?'selected':''}>${esc(x)}</option>`).join('')}</select></label><label>Confirmed city<select id="deskVerifyCity" required></select></label><label>Why was this location confirmed or corrected?<textarea id="deskVerifyReason" required minlength="5" rows="3" placeholder="For example: customer confirmed by phone"></textarea></label><div role="status" class="desk-action-status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save verified location</button></footer></form>`,true);
    const stateEl=overlay.querySelector('#deskVerifyState');const cityEl=overlay.querySelector('#deskVerifyCity');
    const fillCities=(state,chosen='')=>{cityEl.innerHTML=`<option value="">Choose verified city</option>${getCity(state).map(c=>`<option value="${esc(c)}" ${c===chosen?'selected':''}>${esc(c)}</option>`).join('')}`;};fillCities(initialState,initialCity);
    stateEl.addEventListener('change',()=>fillCities(stateEl.value));
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const status=overlay.querySelector('.desk-action-status');status.textContent='Saving…';try{const res=await api(`/enquiry-desk/location-verifications/${row.id}/verify`,{method:'POST',body:{state:stateEl.value,city:cityEl.value,reason:overlay.querySelector('#deskVerifyReason').value}});overlay.remove();msg(res.message,'info');load();}catch(err){status.textContent=err.message||'Could not save the verified location.';}});
  }
  async function requestLocationFollowup(id){
    const overlay=openActionModal('Request more location checking',`<form class="desk-action-form"><p class="desk-muted">The location will stay in the queue until someone confirms it.</p><label>What needs to be checked?<textarea id="deskFollowReason" minlength="5" required rows="3"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Save request</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const s=overlay.querySelector('.desk-action-status');try{const r=await api(`/enquiry-desk/location-verifications/${id}/follow-up`,{method:'POST',body:{reason:overlay.querySelector('#deskFollowReason').value}});overlay.remove();msg(r.message,'info');load();}catch(err){s.textContent=err.message||'Could not save the request.';}});
  }
  // 17 Dec 2026: reason / source options come from Dropdown lists (IT Administrator); the built-in options are the fallback.
  function ddOpts(key,fallback,skip){const items=typeof window.tpDropdownOptions==='function'?window.tpDropdownOptions(key):null;if(!items||!items.length)return fallback;return items.filter(i=>!(skip||[]).includes(i.value)).map(i=>`<option value="${esc(i.value)}">${esc(i.label)}</option>`).join('');}
  async function openConfirmNumber(id){if(typeof window.tpDropdownsLoad==='function')await window.tpDropdownsLoad();
    const overlay=openActionModal('Confirm the phone number',`<form class="desk-action-form"><p class="desk-muted">Use this when you have checked that the number on the enquiry is correct. The Sales Engineer gets a call due now. Inside Sales does not call the customer.</p><label>Where was it confirmed?<select name="source" required>${ddOpts('correction_sources','<option value="email">E-mail from the customer</option><option value="whatsapp">WhatsApp message</option><option value="customer_form">Customer form / enquiry source</option><option value="inside_sales_desk">Enquiry desk records</option><option value="other">Other</option>',['phone'])}</select></label><label>How was it confirmed?<textarea name="reason" required minlength="5" rows="3"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Confirm number</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.currentTarget;const btn=f.querySelector('[type=submit]');if(btn.disabled)return;btn.disabled=true;const s=overlay.querySelector('.desk-action-status');try{const r=await api(`/enquiry-desk/leads/${encodeURIComponent(id)}/number-confirmed`,{method:'POST',body:{source:f.elements.source.value,reason:f.elements.reason.value}});overlay.remove();msg(r.message,'info');load();}catch(err){btn.disabled=false;s.textContent=err.message||'Could not confirm the number.';}});
  }
  async function openCustomerCorrection(id){if(typeof window.tpDropdownsLoad==='function')await window.tpDropdownsLoad();
    let lead=cache?.leads?.find(x=>String(x.id)===String(id));if(!lead){try{lead=await api(`/leads/${encodeURIComponent(id)}`);}catch(e){msg(`Could not open customer details: ${e.message}`,'error');return;}}
    const overlay=openActionModal('Correct customer details',`<p class="desk-muted">Only basic contact details can be changed here. City and state use Verify Location. The phone number is saved exactly as entered.</p><form class="desk-action-form desk-correction-grid"><label>Customer name<input name="name" value="${esc(lead.name||'')}" required maxlength="120"></label><label>Phone number<input name="phone" value="${esc(lead.phone||'')}" maxlength="32" inputmode="tel"></label><label>Email address<input name="email" type="email" value="${esc(lead.email||'')}" maxlength="160"></label><label>Company name<input name="company" value="${esc(lead.company||'')}" maxlength="160"></label><label>Where did the updated information come from?<select name="source">${ddOpts('correction_sources','<option value="phone">Customer phone call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="customer_form">Customer form</option><option value="inside_sales_desk">Existing record review</option><option value="other">Other source</option>')}</select></label><label class="full">Why are these details being corrected?<textarea name="reason" required minlength="5" rows="3"></textarea></label><div class="desk-action-status full" role="status"></div><footer class="full"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Save details</button></footer></form>`,true);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.currentTarget;const changes={};for(const name of ['name','phone','email','company'])changes[name]=f.elements[name].value;const s=overlay.querySelector('.desk-action-status');try{const r=await api(`/enquiry-desk/leads/${encodeURIComponent(id)}/customer-details`,{method:'PATCH',body:{changes,source:f.elements.source.value,reason:f.elements.reason.value}});overlay.remove();msg(r.message,'info');load();}catch(err){s.textContent=err.message||'Could not save the customer details.';}});
  }
  async function openInvalidDialog(id){if(typeof window.tpDropdownsLoad==='function')await window.tpDropdownsLoad();
    const overlay=openActionModal('Mark enquiry invalid',`<p class="desk-muted">This flags the record for review. It does not delete the enquiry or change its sales qualification.</p><form class="desk-action-form"><label>Reason<select id="deskInvalidCode"><option value="">Choose a reason</option>${ddOpts('invalid_reasons','<option value="incorrect_contact">Contact information is incorrect or unusable</option><option value="spam_or_promotion">Spam or promotional message</option><option value="unrelated">Not a product enquiry</option><option value="duplicate_after_review">Duplicate confirmed by a reviewer</option><option value="other">Other</option>')}</select></label><label>Explain why<textarea id="deskInvalidReason" required minlength="5" rows="3"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Mark invalid</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const s=overlay.querySelector('.desk-action-status');try{const r=await api(`/enquiry-desk/leads/${encodeURIComponent(id)}/invalid`,{method:'POST',body:{reason_code:overlay.querySelector('#deskInvalidCode').value,reason:overlay.querySelector('#deskInvalidReason').value}});overlay.remove();msg(r.message,'info');load();}catch(err){s.textContent=err.message||'Could not flag this enquiry.';}});
  }
  async function restoreInvalid(id){
    const overlay=openActionModal('Return enquiry to the active list',`<form class="desk-action-form"><p class="desk-muted">The record and invalid-flag history are kept.</p><label>Why is the flag being removed?<textarea id="deskRestoreReason" required minlength="5" rows="3"></textarea></label><div class="desk-action-status" role="status"></div><footer><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">Return to enquiry</button></footer></form>`);
    overlay.querySelector('form').addEventListener('submit',async(e)=>{e.preventDefault();const s=overlay.querySelector('.desk-action-status');try{const r=await api(`/enquiry-desk/leads/${encodeURIComponent(id)}/invalid/restore`,{method:'POST',body:{reason:overlay.querySelector('#deskRestoreReason').value}});overlay.remove();msg(r.message,'info');load();}catch(err){s.textContent=err.message||'Could not restore the enquiry.';}});
  }
  async function showCorrectionHistory(id){
    try{const h=await api(`/enquiry-desk/leads/${encodeURIComponent(id)}/correction-history`);const entries=[];
      for(const c of h.corrections||[])entries.push(`<tr><td>${esc(fmtTime(c.created_at))}</td><td>Customer detail: ${esc(c.field_name)}</td><td>${esc(c.previous_value||'—')} → ${esc(c.new_value||'—')}</td><td>${esc(c.reason)}</td><td>${esc(c.actor_name||'')}</td></tr>`);
      for(const v of h.locations||[])entries.push(`<tr><td>${esc(fmtTime(v.created_at))}</td><td>Location ${esc(v.status)}</td><td>${esc([v.original_city,v.original_state].filter(Boolean).join(', ')||'—')} → ${esc([v.verified_city,v.verified_state].filter(Boolean).join(', ')||'—')}</td><td>${esc(v.verification_reason||v.reason)}</td><td>${esc(v.verified_by_name||(v.status==='verified'?'CRM (automatic)':''))}</td></tr>`);
      for(const v of h.invalid_events||[])entries.push(`<tr><td>${esc(fmtTime(v.created_at))}</td><td>${esc(v.event.replace(/_/g,' '))}</td><td>${esc(v.reason_code)}</td><td>${esc(v.reason)}</td><td>${esc(v.actor_name||'')}</td></tr>`);
      openActionModal(`Review history · ${id}`,`<div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Date</th><th>Change</th><th>Values</th><th>Reason</th><th>By</th></tr></thead><tbody>${entries.join('')||'<tr><td colspan="5">No corrections or review history recorded.</td></tr>'}</tbody></table></div>`,true);
    }catch(e){msg(`Could not load history: ${e.message||'error'}`,'error');}
  }
  async function openLocationMaster(){
    if(!isSA())return;
    try{
      const [master,queue]=await Promise.all([api('/admin/locations/master'),api('/admin/locations/import-queue?status=pending')]);
      const opts=master.options||last?.location_options||{states:[]};
      const rows=queue.items.map(x=>`<tr><td>${esc(x.city)}, ${esc(x.state)}<div class="desk-muted">${esc(x.district||'')}</div></td><td>${esc(x.aliases.join(', ')||'—')}</td><td>${esc(x.pincodes.join(', ')||'—')}</td><td>${esc(x.source)} · ${esc(x.last_updated)}</td><td class="desk-acts"><button class="desk-act desk-act-primary" data-loc-approve="${x.id}">Approve</button><button class="desk-act" data-loc-reject="${x.id}">Reject</button></td></tr>`).join('');
      const overlay=openActionModal('Verified India location list',`<p class="desk-muted">Add a city or spelling variation from a reviewed source. New entries remain outside assignment until approved.</p><form id="deskLocationImportForm" class="desk-action-form desk-correction-grid"><label>State<select name="state" required><option value="">Choose state</option>${opts.states.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label><label>District (if known)<input name="district" maxlength="100"></label><label>City or town<input name="city" required maxlength="80"></label><label>Approved spelling variations<input name="aliases" placeholder="Separate by commas"></label><label>PIN codes verified for this city<input name="pincodes" placeholder="6 digits, separated by commas"></label><label>Source / provenance<input name="source" required placeholder="Official source or verification evidence"></label><label>Source updated date<input name="last_updated" type="date" required value="${istToday()}"></label><div class="desk-action-status full" role="status"></div><footer class="full"><button type="submit" class="btn btn-primary">Submit for review</button></footer></form><h3>Waiting for approval (${queue.total})</h3><div class="desk-table-wrap"><table class="desk-table"><thead><tr><th>Proposed city</th><th>Aliases</th><th>PIN codes</th><th>Source</th><th>Decision</th></tr></thead><tbody>${rows||'<tr><td colspan="5">No location updates waiting for approval.</td></tr>'}</tbody></table></div><h3>Verified locations (${master.total})</h3><p class="desk-muted">Updates to existing cities use the same review queue; prior audit entries remain available.</p>`,true);
      overlay.querySelector('#deskLocationImportForm').addEventListener('submit',async(e)=>{e.preventDefault();const f=e.currentTarget,s=overlay.querySelector('.desk-action-status');try{const entry={state:f.elements.state.value,district:f.elements.district.value,city:f.elements.city.value,aliases:f.elements.aliases.value.split(',').map(x=>x.trim()).filter(Boolean),pincodes:f.elements.pincodes.value.split(',').map(x=>x.trim()).filter(Boolean),source:f.elements.source.value,last_updated:f.elements.last_updated.value};await api('/admin/locations/import-queue',{method:'POST',body:{entries:[entry]}});overlay.remove();msg('Location update staged. Super Admin review is still required before it is used.','info');openLocationMaster();}catch(err){s.textContent=err.message||'Could not submit the location update.';}});
      overlay.querySelectorAll('[data-loc-approve],[data-loc-reject]').forEach(b=>b.addEventListener('click',async()=>{const decision=b.hasAttribute('data-loc-approve')?'approve':'reject';const reason=window.prompt(`Reason for ${decision}ing this location update?`);if(!reason)return;try{await api(`/admin/locations/import-queue/${b.dataset.locApprove||b.dataset.locReject}/review`,{method:'POST',body:{decision,reason}});overlay.remove();openLocationMaster();}catch(err){msg(err.message||'Location review failed.','error');}}));
    }catch(e){msg(`Could not open the location master: ${e.message||'error'}`,'error');}
  }

  function activate() {
    const v = view(); if (!v) return;
    if (!isDesk()) { document.getElementById('deskRoot')?.remove(); document.getElementById('deskBackBar')?.remove(); v.classList.remove('desk-on'); return; }
    if (st.full === null) st.full = isSA(); // the Super Admin lands on the full list, Inside Sales on the desk
    const r = root(); shell(r); setFull(st.full); if (!st.full) load();
  }
  function watch() {
    const v = view(); if (!v || v.dataset.deskWatch) return;
    v.dataset.deskWatch = '1';
    let wasActive = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (v.classList.contains('active')) activate();
    if (typeof window.refresh === 'function' && !window.refresh.__desk) {
      const orig = window.refresh;
      const wrapped = async function () { const out = await orig.apply(this, arguments); if (isDesk() && v.classList.contains('active') && !st.full && document.getElementById('deskRoot')) load(); return out; };
      Object.keys(orig).forEach((key) => { wrapped[key] = orig[key]; }); wrapped.__desk = true; window.refresh = wrapped;
    }
  }
  // 17 Dec 2026: a dialog opened from the desk (e.g. Enquiries with missing details) saved a change - reload the queue
  // behind it so the count and the row disappear at once (the row used to stay until the page was reloaded).
  document.addEventListener('tp:desk-changed', () => { if (isDesk() && document.getElementById('deskRoot')) load(); });
  // 10 Dec 2026: the Super Admin Control Centre's Inside Sales cards open a desk queue with the same filters.
  // Queues shown as tiles: the section's queues, else all; Inside Sales never sees the service / AMC queues (moved to the
  // Support / AMC Coordinator panels, 12 Dec 2026).
  function deskQueues() {
    const u = me(); const moved = u && u.tier === 'inside_sales' ? ['service', 'amc'] : [];
    return (st.only && st.only.length ? st.only : Object.keys(QUEUE)).filter((k) => QUEUE[k] && !moved.includes(k));
  }
  window.deskOpenQueue = function (queue, filters, opts) {
    if (!isDesk()) return;
    const f = filters || {}; const o = opts || {};
    st.only = Array.isArray(o.only) ? o.only : null; st.title = o.title || null; st.mode = o.mode || null;
    const allowedQ = deskQueues();
    st.queue = QUEUE[queue] && allowedQ.includes(queue) ? queue : (allowedQ[0] || 'unassigned'); st.page = 1; st.full = false;
    if (f.from && f.to) { st.preset = f.from === f.to && f.from === istToday() ? 'today' : 'custom'; st.from = f.from; st.to = f.to; }
    ['source', 'state', 'city', 'product', 'status', 'category'].forEach((k) => { st[k] = f[k] || ''; });
    st.owner = f.owner_id ? String(f.owner_id) : '';
    // 23 Dec 2026 (Inside Sales Batch C): the Dashboard's Action Queue opens the queue on the chosen item.
    st.search = o.search ? String(o.search) : '';
    st.locationStatus = o.locationStatus || 'pending';
    const btn = document.querySelector('#navList .nav-item[data-view="enquiries"]');
    if (view() && view().classList.contains('active')) { const r = root(); shell(r); setFull(false); load(); } else if (btn) btn.click();
  };
  // 12 Dec 2026: the Inside Sales sidebar "Enquiries" opens the full enquiry list (search, filters, detail, export).
  window.deskOpenLead = (id) => openLead(id); // 12 Dec 2026: Follow-up Monitoring opens the enquiry (view only for Inside Sales)
  window.deskOpenFull = function () {
    if (!isDesk()) return;
    st.only = null; st.title = null; st.mode = null; st.full = true;
    const btn = document.querySelector('#navList .nav-item[data-view="enquiries"]');
    if (view() && view().classList.contains('active')) { const r = root(); shell(r); setFull(true); } else if (btn) btn.click();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
