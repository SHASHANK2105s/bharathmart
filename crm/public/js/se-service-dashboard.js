/* Service Engineer dashboard (1 Dec 2026, owner + Service Engineer role sheet). The top of My Portal:
 *   tiles (pending / today / overdue / waiting for parts / waiting for closure / completed this month) that filter one job
 *   list; each job shows the customer, machine (model, serial, installed on, warranty, AMC), problem, visit timings and ONE
 *   next step; "Job sheet" holds everything else (work, parts used, photos / videos / report, follow-up visit, manuals).
 * The steps call the existing ticket / visit / installation actions in app.js. Server: routes/service-jobs.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isEngineer = () => !!me() && me().tier === 'service_engineer';
  const day = (s) => { if (!s) return ''; const d = new Date(`${String(s).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const clock = (t) => (t ? new Date(Number(t)).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
  const dur = (ms) => { if (!ms || ms < 0) return ''; const m = Math.round(ms / 60000); const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
  const call = (p) => (p ? `<a class="sed-call" href="tel:${esc(String(p).replace(/[^\d+]/g, ''))}">📞 ${esc(p)}</a>` : '');
  const STATUS = { new: 'New', assigned: 'Assigned', visit_scheduled: 'Visit planned', in_progress: 'On site', resolved: 'Report submitted', closed: 'Closed', scheduled: 'Scheduled', upcoming: 'Scheduled', completed: 'Completed' };
  const KIND = { ticket: 'Service ticket', visit: 'Service visit', installation: 'Installation' };
  const FILTERS = [
    ['pending', 'Pending', 'jobs to do'], ['today', 'Today', 'planned for today'], ['overdue', 'Overdue', 'date passed'],
    ['parts', 'Waiting for parts', 'spare requested'], ['closure', 'Waiting for closure', 'customer OK / manager review'], ['done', 'Completed', 'this month'],
  ];
  const st = { data: null, discountRequests: [], discountError: '', filter: 'pending', q: '', busy: false };

  function pass(j) {
    // A search looks through every job, whatever tile is selected (a submitted report is under "Waiting for closure").
    const f = st.q ? 'all' : st.filter;
    if (f === 'pending' && j.bucket !== 'pending') return false;
    if (f === 'today' && !j.is_today) return false;
    if (f === 'overdue' && !j.is_overdue) return false;
    if (f === 'parts' && !(j.bucket !== 'completed' && j.waiting_parts > 0)) return false;
    if (f === 'closure' && j.bucket !== 'awaiting_closure') return false;
    if (f === 'done' && j.bucket !== 'completed') return false;
    if (st.q) {
      const hay = [j.customer, j.company, j.ref, j.problem, j.machine && j.machine.model, j.machine && j.machine.serial, j.place].join(' ').toLowerCase();
      if (!hay.includes(st.q.toLowerCase())) return false;
    }
    return true;
  }
  function badge(text, tone) { return `<span class="sed-b ${tone || ''}">${esc(text)}</span>`; }
  function machineLine(m) {
    if (!m) return '';
    const w = m.warranty || {}; const a = m.amc || {};
    return `<div class="sed-machine">
      <span><b>${esc(m.model || 'Machine not linked')}</b>${m.serial ? ` · S/N ${esc(m.serial)}` : ''}</span>
      <span>Installed: ${m.installed_on ? esc(day(m.installed_on)) : '—'}</span>
      ${badge(`Warranty: ${w.status || '—'}${w.until ? ` till ${day(w.until)}` : ''}`, w.status === 'Active' ? 'ok' : w.status === 'Expired' ? 'bad' : 'mute')}
      ${badge(`AMC: ${a.status || '—'}${a.until ? ` till ${day(a.until)}` : ''}`, a.status === 'Active' ? 'ok' : a.status === 'Expired' ? 'bad' : 'mute')}
    </div>`;
  }
  function jobCard(j) {
    const tone = j.bucket === 'completed' ? 'done' : j.is_overdue ? 'late' : j.is_today ? 'today' : j.bucket === 'awaiting_closure' ? 'wait' : '';
    const timing = [
      j.scheduled ? `Planned ${day(j.scheduled)}` : (j.bucket === 'completed' ? '' : 'Not planned yet'),
      j.started_at ? `Checked in ${clock(j.started_at)}` : '',
      j.check_out_at ? `out ${clock(j.check_out_at)}` : '',
      j.time_on_site_ms ? `${dur(j.time_on_site_ms)} on site${j.status === 'in_progress' && !j.check_out_at ? ' so far' : ''}` : '',
      j.completed_on ? `${j.bucket === 'completed' ? 'Completed' : 'Submitted'} ${day(j.completed_on)}` : '',
    ].filter(Boolean).join(' · ');
    const chips = [
      j.waiting_parts ? badge(`${j.waiting_parts} part request${j.waiting_parts > 1 ? 's' : ''} open`, 'warn') : '',
      j.parts_used && j.parts_used.length ? badge(`${j.parts_used.length} part${j.parts_used.length > 1 ? 's' : ''} used`, 'mute') : '',
      j.files ? badge(`${j.files} file${j.files > 1 ? 's' : ''}`, 'mute') : '',
      j.follow_up ? badge(`Follow-up ${day(j.follow_up.date)}`, 'info') : '',
      j.signed ? badge('Customer signed', 'ok') : '',
      j.repeat && j.repeat.is_repeat ? badge(j.repeat.reopened ? `Reopened ${j.repeat.reopened}×` : `Repeat: ${j.repeat.earlier_90d} earlier in ${j.repeat.window_days || 90} days`, 'bad') : '',
      j.resolution_mode === 'remote' ? badge('Fixed remotely', 'info') : '',
    ].join('');
    return `<article class="sed-job ${tone}" data-job="${esc(j.kind)}:${esc(j.id)}">
      <div class="sed-job-top">
        <div class="sed-who"><h4>${esc(j.customer || 'Customer')}${j.company ? ` <small>${esc(j.company)}</small>` : ''}</h4>
          <div class="sed-sub">${call(j.phone)}${j.place ? ` <span>📍 ${esc(j.place)}</span>` : ''}</div></div>
        <div class="sed-tags">${j.is_overdue ? badge('Overdue', 'bad') : ''}${j.is_today ? badge('Today', 'today') : ''}${j.priority && j.priority !== 'normal' ? badge(j.priority === 'urgent' ? 'Urgent' : 'High priority', 'bad') : ''}
          ${badge(KIND[j.kind] || j.kind, 'mute')} ${badge(STATUS[j.status] || String(j.status || '').replace(/_/g, ' '), j.bucket === 'completed' ? 'ok' : 'info')}</div>
      </div>
      ${machineLine(j.machine)}
      <p class="sed-problem"><span class="sed-ref">${esc(j.ref)}</span> ${esc(j.problem || '')}</p>
      ${timing ? `<p class="sed-time">${esc(timing)}</p>` : ''}
      ${chips ? `<div class="sed-chips">${chips}</div>` : ''}
      <div class="sed-acts">${j.next ? `<button type="button" class="btn btn-primary btn-sm" data-sed-next="${esc(j.kind)}:${esc(j.id)}">${esc(j.next.label)}</button>` : ''}
        ${j.kind === 'ticket' && j.bucket !== 'completed' ? `<button type="button" class="btn btn-outline btn-sm" data-sed-discount="${esc(j.id)}">Request customer discount</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-sed-sheet="${esc(j.kind)}:${esc(j.id)}">Job sheet</button></div>
    </article>`;
  }
  function discountPanel() {
    const labels = {
      engineer_offer: 'Engineer offer ready', pending_state_head: 'Waiting for State Head',
      state_head_approved: 'State Head offer ready', state_head_rejected: 'Rejected by State Head',
      pending_super_admin: 'Waiting for Super Admin', super_admin_approved: 'Super Admin offer ready',
      super_admin_rejected: 'Rejected by Super Admin', customer_accepted: 'Customer accepted',
      customer_declined: 'Customer declined',
    };
    const rows = st.discountRequests.map((r) => {
      const currentOffer = r.offered_discount_pct == null
        ? 'No offer decided yet'
        : `Current offer ${Number(r.offered_discount_pct)}% off · ₹${Math.round(Number(r.offered_total) || 0).toLocaleString('en-IN')} total`;
      const actions = ['engineer_offer', 'state_head_approved'].includes(r.status)
        ? `<button type="button" class="btn btn-primary btn-sm" data-sed-discount-accept="${esc(r.id)}">Customer accepted</button>
           <button type="button" class="btn btn-ghost btn-sm" data-sed-discount-more="${esc(r.id)}">Customer asks for more</button>`
        : r.status === 'super_admin_approved'
          ? `<button type="button" class="btn btn-primary btn-sm" data-sed-discount-accept="${esc(r.id)}">Customer accepted</button>
             <button type="button" class="btn btn-ghost btn-sm" data-sed-discount-decline="${esc(r.id)}">Customer declined</button>`
          : '';
      return `<div class="sed-discount-row">
        <b>${esc(r.part_name)} × ${Number(r.qty)} · ${esc(r.customer_name)}</b>
        <span>${esc(r.id)} · ${esc(labels[r.status] || r.status)} · Requested by ${esc(r.requester_name || 'you')}</span>
        <span>Illustrative list total ₹${Math.round(Number(r.list_total) || 0).toLocaleString('en-IN')} · ${esc(currentOffer)}</span>
        ${r.decision_note ? `<span>Decision note: ${esc(r.decision_note)}</span>` : ''}
        ${actions ? `<div class="sed-row-acts">${actions}</div>` : ''}
      </div>`;
    }).join('');
    return `<section class="sed-discounts" aria-labelledby="sedDiscountHeading">
      <div class="sed-discount-head"><div><h3 id="sedDiscountHeading">Demo spare discount offers</h3><p class="sub">Illustrative prices only; these offers do not reserve stock or create invoices.</p></div>
        <button type="button" class="btn btn-ghost btn-sm" id="sedDiscountRefresh">Refresh</button></div>
      <div id="sedDiscountOffers">${st.discountError ? `<p class="sed-empty">${esc(st.discountError)}</p>` : rows || '<p class="sed-empty">No demo spare discount offers yet.</p>'}</div>
    </section>`;
  }
  // 21 Dec 2026 (2.09): the engineer's own month.
  function monthStrip(d) {
    const p = d.performance; if (!p) return '';
    const items = [['Tickets done', p.tickets_done], ['Maintenance visits', p.maintenance_visits_done], ['First-visit fixes', p.first_fix_rate == null ? '—' : `${p.first_fix_rate}%`], ['Fixed remotely', p.remote_fixes], ['Reopened', p.reopened], ['Customer rating', p.rating ? `${p.rating.average} / 5 (${p.rating.answers})` : '—']];
    return `<div class="sed-note" aria-label="My month"><b>My month:</b> ${items.map(([l, v]) => `${esc(l)} <b>${esc(v)}</b>`).join(' · ')}</div>`;
  }
  function render() {
    const root = $('sedRoot'); const d = st.data; if (!root) return;
    if (!d) { root.innerHTML = '<div class="sed-empty">Loading your jobs…</div>'; return; }
    const c = d.counts;
    const val = { pending: c.pending, today: c.today, overdue: c.overdue, parts: c.waiting_parts, closure: c.awaiting_closure, done: c.completed_month };
    const list = d.jobs.filter(pass);
    root.innerHTML = `
      <div class="sed-tiles" role="tablist" aria-label="My jobs">${FILTERS.map(([k, l, s]) => `<button type="button" role="tab" class="sed-tile t-${k}${st.filter === k ? ' on' : ''}" aria-selected="${st.filter === k}" data-sed-filter="${k}"><span>${esc(l)}</span><b>${val[k] || 0}</b><small>${k === 'done' && c.hours_on_site_month_ms ? `${dur(c.hours_on_site_month_ms)} on site this month` : esc(s)}</small></button>`).join('')}</div>
      <div class="sed-bar"><input type="search" id="sedSearch" placeholder="Search customer, ticket, machine or serial no." value="${esc(st.q)}" aria-label="Search jobs">
        <button type="button" class="btn btn-ghost btn-sm" id="sedDocs">📘 Manuals &amp; guides</button>
        <button type="button" class="btn btn-ghost btn-sm" id="sedRefresh">Refresh</button></div>
      ${monthStrip(d)}
      ${(d.callbacks || []).filter((x) => x.due <= d.today).length ? `<div class="sed-note"><b>Callbacks due:</b> ${(d.callbacks || []).filter((x) => x.due <= d.today).map((x) => `<button type="button" class="btn btn-ghost btn-sm" data-sed-sheet="${esc(x.job)}">${esc(x.entity_id)} · ${esc(day(x.due))}${x.overdue ? ' (late)' : ''}</button>`).join(' ')}</div>` : ''}
      ${(d.spare_requests || []).some((r) => r.status === 'dispatched') ? `<div class="sed-note"><b>Spares on the way:</b> ${(d.spare_requests || []).filter((r) => r.status === 'dispatched').map((r) => `${esc(r.part_name || r.id)} × ${esc(r.qty)} <button type="button" class="btn btn-outline btn-sm" data-sed-recv="${esc(r.id)}">Received</button>`).join(' · ')}</div>` : ''}
      ${discountPanel()}
      ${d.spare_requests && d.spare_requests.length && st.filter === 'parts' ? `<div class="sed-note">Open spare requests: ${d.spare_requests.map((r) => `${esc(r.part_name || r.id)} × ${esc(r.qty)} (${esc(r.status === 'dispatched' ? 'dispatched by Stores' : r.status)})${r.service_complaint_id ? ` for ${esc(r.service_complaint_id)}` : ''}`).join(' · ')}</div>` : ''}
      <div class="sed-list">${list.length ? list.map(jobCard).join('') : `<div class="sed-empty">${st.q ? 'No job matches your search.' : ({ pending: '✓ No pending jobs.', today: 'Nothing planned for today.', overdue: '✓ Nothing overdue.', parts: 'No job is waiting for parts.', closure: 'No report is waiting for closure.', done: 'No job completed this month yet.' }[st.filter])}</div>`}</div>`;
    root.querySelectorAll('[data-sed-filter]').forEach((b) => { b.onclick = () => { st.filter = b.dataset.sedFilter; render(); }; });
    const s = $('sedSearch'); s.oninput = () => { st.q = s.value; const pos = s.selectionStart; render(); const n = $('sedSearch'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } };
    $('sedDocs').onclick = () => openDocs();
    $('sedRefresh').onclick = () => load();
    $('sedDiscountRefresh').onclick = () => load();
    root.querySelectorAll('[data-sed-next]').forEach((b) => { b.onclick = () => runNext(find(b.dataset.sedNext)); });
    root.querySelectorAll('[data-sed-sheet]').forEach((b) => { b.onclick = () => openSheet(find(b.dataset.sedSheet)); });
    root.querySelectorAll('[data-sed-recv]').forEach((b) => { b.onclick = async () => { try { await api(`/service-jobs/spares/${encodeURIComponent(b.dataset.sedRecv)}/received`, { method: 'POST', body: {} }); if (typeof toast === 'function') toast('Receipt confirmed; Stores is told', 'ok'); load(); } catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); } }; });
    root.querySelectorAll('[data-sed-discount]').forEach((b) => {
      b.onclick = () => { if (typeof window.openSpareDiscountRequest === 'function') window.openSpareDiscountRequest(b.dataset.sedDiscount); };
    });
    root.querySelectorAll('[data-sed-discount-accept]').forEach((b) => {
      b.onclick = () => window.recordSpareDiscountCustomerResponse && window.recordSpareDiscountCustomerResponse(b.dataset.sedDiscountAccept, 'accepted');
    });
    root.querySelectorAll('[data-sed-discount-decline]').forEach((b) => {
      b.onclick = () => window.recordSpareDiscountCustomerResponse && window.recordSpareDiscountCustomerResponse(b.dataset.sedDiscountDecline, 'declined');
    });
    root.querySelectorAll('[data-sed-discount-more]').forEach((b) => {
      b.onclick = () => window.askMoreSpareDiscountRequest && window.askMoreSpareDiscountRequest(b.dataset.sedDiscountMore);
    });
  }
  const find = (key) => { const [k, ...rest] = key.split(':'); const id = rest.join(':'); return (st.data.jobs || []).find((j) => j.kind === k && String(j.id) === id); };

  function runNext(j) {
    if (!j || !j.next) return;
    const go = (fn, ...a) => { if (typeof window[fn] === 'function') window[fn](...a); else if (typeof toast === 'function') toast('This step is not available here', 'err'); };
    switch (j.next.key) {
      case 'schedule': return go('openScheduleComplaintVisit', j.id, false);
      case 'start': return go('startComplaintVisit', j.id);
      case 'work': return go('openRecordServiceWork', j.id);
      case 'resolve': return go('openResolveComplaint', j.id);
      case 'close': return go('openCloseComplaint', j.id);
      case 'visit': return go('openServiceResolve', j.visit_id || j.id);
      case 'commission': return go('startCommissioning', j.id);
      case 'signoff': return go('signoffInstallation', j.id);
      case 'complete': return go('completeInstallation', j.id);
      default: return openSheet(j);
    }
  }

  /* ---------------- job sheet ---------------- */
  function modal(title, html) {
    let w = $('sedModal');
    if (!w) { w = document.createElement('div'); w.id = 'sedModal'; w.className = 'sed-modal'; document.body.appendChild(w); }
    w.innerHTML = `<div class="sed-dialog" role="dialog" aria-modal="true" aria-labelledby="sedModalTitle"><div class="sed-dh"><h3 id="sedModalTitle">${esc(title)}</h3><button type="button" class="sed-x" aria-label="Close">×</button></div><div class="sed-db">${html}</div></div>`;
    w.hidden = false;
    const close = () => { w.hidden = true; w.innerHTML = ''; };
    w.querySelector('.sed-x').onclick = close; w.onclick = (e) => { if (e.target === w) close(); };
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
    return w;
  }
  const row = (k, v) => (v ? `<div class="sed-kv"><span>${esc(k)}</span><b>${v}</b></div>` : '');
  const mapLink = (g) => (g ? `<a href="https://maps.google.com/?q=${encodeURIComponent(`${g[0]},${g[1]}`)}" target="_blank" rel="noopener">${Number(g[0]).toFixed(4)}, ${Number(g[1]).toFixed(4)}</a>` : '');

  async function openSheet(j) {
    if (!j) return;
    const m = j.machine || {}; const ticket = j.kind === 'ticket';
    const canEdit = ticket && ['in_progress', 'resolved'].includes(j.status);
    const w = modal(`${KIND[j.kind] || 'Job'} ${j.ref}`, `
      <section><h4>Customer &amp; machine</h4>
        ${row('Customer', `${esc(j.customer || '')}${j.company ? ` · ${esc(j.company)}` : ''}`)}${row('Phone', call(j.phone))}${row('Place', esc(j.place || j.address || ''))}
        ${row('Machine', `${esc(m.model || '—')}${m.serial ? ` · S/N ${esc(m.serial)}` : ''}`)}${row('Installed on', esc(m.installed_on ? day(m.installed_on) : '—'))}
        ${row('Warranty', esc(`${(m.warranty || {}).status || '—'}${(m.warranty || {}).until ? ` till ${day(m.warranty.until)}` : ''}`))}
        ${row('AMC', esc(`${(m.amc || {}).status || '—'}${(m.amc || {}).until ? ` till ${day(m.amc.until)}` : ''}${(m.amc || {}).visits_per_year ? ` · ${m.amc.visits_per_year} visits a year` : ''}`))}</section>
      <section><h4>Problem &amp; work</h4>
        ${row('Problem', esc(j.problem || ''))}${row('Diagnosis', esc(j.diagnosis || ''))}${row('Work done', esc(j.work_done || ''))}${row('Notes', esc(j.notes || ''))}${row('Resolution', esc(j.resolution || ''))}
        ${!j.diagnosis && !j.work_done ? '<p class="sub">No work recorded yet.</p>' : ''}</section>
      <section><h4>Visit timings</h4>
        ${row('Planned', esc(j.scheduled ? day(j.scheduled) : '—'))}${row('Checked in', j.started_at ? `${esc(clock(j.started_at))}${j.check_in_gps ? ` · ${mapLink(j.check_in_gps)}` : ''}` : '—')}
        ${row('Checked out', j.check_out_at ? `${esc(clock(j.check_out_at))}${j.check_out_gps ? ` · ${mapLink(j.check_out_gps)}` : ''}` : '—')}${row('Time on site', esc(dur(j.time_on_site_ms) || '—'))}
        ${ticket && j.status === 'in_progress' && !j.check_out_at ? '<button type="button" class="btn btn-outline btn-sm" id="sedCheckOut">Check out now (GPS)</button>' : ''}</section>
      ${ticket ? `<section><h4>Parts used</h4><div id="sedParts">${(j.parts_used || []).length ? `<ul class="sed-ul">${j.parts_used.map((p) => `<li>${esc(p.name)} × ${esc(p.qty)}</li>`).join('')}</ul>` : '<p class="sub">No parts recorded.</p>'}</div>
        ${canEdit ? `<div class="sed-parts-form"><select id="sedPartPick" aria-label="Part"><option value="">Choose a part…</option></select><input id="sedPartName" placeholder="or type the part name" maxlength="120"><input id="sedPartQty" type="number" min="1" value="1" aria-label="Quantity"><button type="button" class="btn btn-ghost btn-sm" id="sedPartAdd">Add</button></div>` : ''}
        <div class="sed-row-acts"><button type="button" class="btn btn-ghost btn-sm" id="sedSpareReq">+ Request a spare part</button></div></section>
      <section><h4>Photos, videos &amp; service report</h4><div id="sedFiles"><p class="sub">Loading…</p></div>
        ${canEdit ? `<div class="sed-up"><select id="sedFileKind" aria-label="File type"><option value="photo">Site photo</option><option value="video">Video</option><option value="report">Service report (signed)</option><option value="other">Other</option></select><input type="file" id="sedFileIn" multiple accept="image/*,video/*,application/pdf" aria-label="Choose files"><button type="button" class="btn btn-ghost btn-sm" id="sedFileUp">Upload</button></div><p class="sub">Up to 6 files, 50 MB each (JPG/PNG, MP4/MOV, PDF).</p>` : ''}</section>
      <section><h4>Follow-up visit</h4>${j.follow_up ? `<p>Recommended for <b>${esc(day(j.follow_up.date))}</b>: ${esc(j.follow_up.reason || '')}</p>` : '<p class="sub">No follow-up recommended.</p>'}
        ${ticket && j.bucket !== 'completed' ? `<div class="sed-fu"><input type="date" id="sedFuDate" min="${esc(st.data.today)}" aria-label="Follow-up date"><input id="sedFuWhy" maxlength="300" placeholder="Why is another visit needed?"><button type="button" class="btn btn-ghost btn-sm" id="sedFuSave">Recommend</button></div><p class="sub">The Service Manager is told and plans it.</p>` : ''}</section>` : ''}
      <section><h4>Customer contact &amp; callbacks</h4><div id="sedComms"><p class="sub">Loading…</p></div>
        ${j.bucket !== 'completed' && j.kind !== 'installation' ? `<div class="sed-fu"><select id="sedCommOut" aria-label="Call outcome"><option value="reached">Spoke to the customer</option><option value="not_reached">Not reachable</option><option value="callback">Customer asked to call back</option><option value="confirmed">Visit date confirmed</option></select>
          <input id="sedCommWhat" maxlength="500" placeholder="What was said"><input type="date" id="sedCommNext" min="${esc(st.data.today)}" aria-label="Call back on"><button type="button" class="btn btn-ghost btn-sm" id="sedCommSave">Save</button></div>` : ''}</section>
      ${j.kind !== 'installation' ? '<section id="sedChkWrap" hidden><h4>Maintenance checklist</h4><div id="sedChk"></div></section>' : ''}
      <section><h4>Earlier service for this customer / machine</h4><div id="sedHist"><p class="sub">Loading…</p></div></section>
      <section><h4>Manuals for this machine</h4><div id="sedDocsFor"><p class="sub">Loading…</p></div></section>
      <div class="sed-foot">${j.next ? `<button type="button" class="btn btn-primary btn-sm" id="sedSheetNext">${esc(j.next.label)}</button>` : ''}${ticket ? '<button type="button" class="btn btn-ghost btn-sm" id="sedHistory">Full history</button>' : ''}${ticket && j.bucket !== 'completed' && typeof window.openServiceRepairEstimate === 'function' ? '<button type="button" class="btn btn-ghost btn-sm" id="sedEstimate">Repair estimate</button>' : ''}<span class="sed-msg" id="sedMsg" role="status"></span></div>`);
    const msg = (t, bad) => { const el = $('sedMsg'); if (el) { el.textContent = t; el.className = `sed-msg ${bad ? 'bad' : 'ok'}`; } };
    const again = async () => { await load(); const fresh = find(`${j.kind}:${j.id}`); if (fresh) openSheet(fresh); };
    const nx = $('sedSheetNext'); if (nx) nx.onclick = () => { w.hidden = true; runNext(j); };
    const hi = $('sedHistory'); if (hi) hi.onclick = () => { w.hidden = true; window.openComplaintHistory && window.openComplaintHistory(j.id); };
    const est = $('sedEstimate'); if (est) est.onclick = () => { w.hidden = true; window.openServiceRepairEstimate(j.id); };
    const sr = $('sedSpareReq'); if (sr) sr.onclick = () => { w.hidden = true; window.openComplaintSpareRequest && window.openComplaintSpareRequest(j.id); };
    const co = $('sedCheckOut'); if (co) co.onclick = () => {
      const send = async (lat, lng) => { try { const r = await api(`/service-jobs/tickets/${encodeURIComponent(j.id)}/check-out`, { method: 'POST', body: { lat, lng } }); msg(`Checked out · ${dur(r.time_on_site_ms)} on site`); again(); } catch (e) { msg(e.message, true); } };
      if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => send(p.coords.latitude, p.coords.longitude), () => send(null, null), { timeout: 8000 }); else send(null, null);
    };
    // parts
    if (canEdit) {
      api('/spares/parts').then((r) => { const l = Array.isArray(r) ? r : (r.parts || r.items || []); const sel = $('sedPartPick'); if (sel) sel.innerHTML += l.slice(0, 300).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.sku ? ` (${esc(p.sku)})` : ''}</option>`).join(''); }).catch(() => {});
      $('sedPartAdd').onclick = async () => {
        const pid = $('sedPartPick').value; const name = $('sedPartName').value.trim(); const qty = Number($('sedPartQty').value);
        if (!pid && !name) { msg('Choose or type a part', true); return; }
        const parts = [...(j.parts_used || []), pid ? { part_id: pid, qty } : { name, qty }];
        try { await api(`/service-jobs/tickets/${encodeURIComponent(j.id)}/parts-used`, { method: 'POST', body: { parts } }); msg('Part added'); again(); } catch (e) { msg(e.message, true); }
      };
    }
    // files
    if (ticket) {
      api(`/service-jobs/tickets/${encodeURIComponent(j.id)}/files`).then((r) => {
        const el = $('sedFiles'); if (!el) return;
        el.innerHTML = r.files.length ? `<ul class="sed-ul">${r.files.map((f) => `<li>${badge(f.kind_label, 'mute')} <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.original_name || 'file')}</a>${f.uploaded_by_name ? ` <span class="sub">· ${esc(f.uploaded_by_name)}</span>` : ''}</li>`).join('')}</ul>` : '<p class="sub">No files yet.</p>';
      }).catch((e) => { const el = $('sedFiles'); if (el) el.innerHTML = `<p class="sub">${esc(e.message)}</p>`; });
      const up = $('sedFileUp'); if (up) up.onclick = async () => {
        const inp = $('sedFileIn'); if (!inp.files.length) { msg('Choose a file first', true); return; }
        const fd = new FormData(); [...inp.files].slice(0, 6).forEach((f) => fd.append('files', f)); fd.append('kind', $('sedFileKind').value);
        up.disabled = true; msg('Uploading…');
        try { const res = await fetch(`/api/service-jobs/tickets/${encodeURIComponent(j.id)}/files`, { method: 'POST', body: fd, credentials: 'same-origin' }); const b = await res.json().catch(() => ({})); if (!res.ok) throw new Error(b.error || 'Upload failed'); msg(`${b.files.length} file(s) uploaded`); again(); }
        catch (e) { up.disabled = false; msg(e.message, true); }
      };
      const fu = $('sedFuSave'); if (fu) fu.onclick = async () => {
        try { const r = await api(`/service-jobs/tickets/${encodeURIComponent(j.id)}/follow-up`, { method: 'POST', body: { date: $('sedFuDate').value, reason: $('sedFuWhy').value } }); msg(`Follow-up recommended; ${r.notified} manager(s) told`); again(); } catch (e) { msg(e.message, true); }
      };
    }
    // 21 Dec 2026 (2.09): contact log, history, checklist and remote fix from /service-jobs/context.
    if (j.kind === 'ticket' || j.kind === 'visit') {
      const ctxKind = j.kind === 'ticket' ? 'ticket' : 'visit';
      api(`/service-jobs/context/${ctxKind}/${encodeURIComponent(j.id)}`).then((cx) => {
        const cm = $('sedComms'); if (cm) cm.innerHTML = cx.comms.length ? `<ul class="sed-ul">${cx.comms.slice(0, 8).map((c) => `<li>${esc(new Date(Number(c.contact_at)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))} · ${esc(c.channel_label)} · ${esc(c.recorded_by_name || '')}: ${esc(c.summary)}${c.next_followup_date && !c.followup_done_at ? ` ${badge(`Call back ${day(c.next_followup_date)}`, 'info')}` : ''}</li>`).join('')}</ul>` : '<p class="sub">No contact recorded yet.</p>';
        const hs = $('sedHist'); if (hs) hs.innerHTML = `${cx.repeat && cx.repeat.is_repeat ? `<p>${badge('Repeat complaint', 'bad')} ${cx.repeat.reopened ? `reopened ${cx.repeat.reopened}×` : ''} ${cx.repeat.earlier_90d ? `${cx.repeat.earlier_90d} other ticket(s) in the ${cx.repeat.window_days || 90} days before` : ''}</p>` : ''}${cx.history.length ? `<ul class="sed-ul">${cx.history.map((h) => `<li>${esc(day(new Date(Number(h.date)).toISOString()))} · ${esc(h.id)} · ${esc(h.what || '')}${h.cause ? ` · cause: ${esc(h.cause)}` : ''}${h.work ? ` · done: ${esc(h.work)}` : ''}${h.engineer ? ` <span class="sub">(${esc(h.engineer)})</span>` : ''}</li>`).join('')}</ul>` : '<p class="sub">No earlier service on record.</p>'}`;
        const ck = cx.checklist; const wrap = $('sedChkWrap');
        if (ck && ck.items.length && wrap) {
          wrap.hidden = false; const saved = ck.saved || [];
          $('sedChk').innerHTML = `${ck.source === 'machine_type' && ck.machine_type ? `<p class="sub">Checklist for ${esc(ck.machine_type)} machines.</p>` : ''}${ck.saved_at ? `<p class="sub">Saved ${esc(new Date(Number(ck.saved_at)).toLocaleString('en-IN'))}. You can update it until the visit is completed.</p>` : '<p class="sub">Needed before the visit can be completed.</p>'}
            ${ck.items.map((it, i) => { const s = saved.find((x) => x.item === it) || {}; return `<div class="sed-fu"><span>${esc(it)}</span><select data-chk-st="${i}" aria-label="${esc(it)}"><option value="">Choose…</option>${Object.entries(ck.statuses).map(([k, l]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><input data-chk-note="${i}" maxlength="300" placeholder="Note" value="${esc(s.note || '')}"></div>`; }).join('')}
            ${j.bucket !== 'completed' ? '<button type="button" class="btn btn-ghost btn-sm" id="sedChkSave">Save checklist</button>' : ''}`;
          const sv = $('sedChkSave'); if (sv) sv.onclick = async () => {
            const items = ck.items.map((it, i) => ({ item: it, status: document.querySelector(`[data-chk-st="${i}"]`).value, note: document.querySelector(`[data-chk-note="${i}"]`).value }));
            try { await api(`/service-jobs/visits/${encodeURIComponent(j.id)}/checklist`, { method: 'POST', body: { items } }); msg('Checklist saved'); } catch (e) { msg(e.message, true); }
          };
        }
        const foot = w.querySelector('.sed-foot');
        if (cx.can_remote_fix && foot && !$('sedRemote')) {
          foot.insertAdjacentHTML('afterbegin', '<button type="button" class="btn btn-outline btn-sm" id="sedRemote">Fixed remotely</button>');
          $('sedRemote').onclick = async () => {
            if (typeof window.tpFormDialog !== 'function') return;
            const v = await window.tpFormDialog({ title: `Fixed remotely: ${j.ref}`, confirmLabel: 'Submit the report',
              fields: [{ name: 'how', label: 'How', type: 'select', required: true, options: [['phone', 'Phone call'], ['video', 'Video call'], ['whatsapp', 'WhatsApp'], ['email', 'E-mail']] },
                { name: 'problem_cause', label: 'Cause found', type: 'textarea', rows: 2, required: true, minlength: 5, maxlength: 1000 },
                { name: 'action_taken', label: 'What the customer was guided to do', type: 'textarea', rows: 3, required: true, minlength: 5, maxlength: 2000 }], onSubmit: (x) => x });
            if (!v) return;
            try { await api(`/service-jobs/tickets/${encodeURIComponent(j.id)}/remote-fix`, { method: 'POST', body: v }); msg('Report submitted; the usual review and customer confirmation follow'); again(); } catch (e) { msg(e.message, true); }
          };
        }
      }).catch((e) => { const cm = $('sedComms'); if (cm) cm.innerHTML = `<p class="sub">${esc(e.message)}</p>`; });
      const cs = $('sedCommSave'); if (cs) cs.onclick = async () => {
        const out = $('sedCommOut').value; const what = $('sedCommWhat').value.trim(); const next = $('sedCommNext').value;
        const label = { reached: 'Spoke to the customer', not_reached: 'Customer not reachable', callback: 'Customer asked to call back', confirmed: 'Visit date confirmed with the customer' }[out];
        if (out === 'callback' && !next) { msg('Choose the call-back date', true); return; }
        try {
          await api('/service-ops/comms', { method: 'POST', body: { entity_type: ctxKind, entity_id: j.id, channel: 'call', kind: out === 'confirmed' ? 'visit_confirmation' : out === 'callback' ? 'followup' : 'communication', direction: 'out', reached: out !== 'not_reached', summary: what ? `${label}: ${what}` : label, next_followup_date: next || undefined } });
          msg('Saved'); again();
        } catch (e) { msg(e.message, true); }
      };
    }
    // manuals for this model
    api(`/service-jobs/documents?model=${encodeURIComponent(m.model || '')}`).then((r) => {
      const el = $('sedDocsFor'); if (!el) return;
      const mine = r.documents.filter((d) => d.matches || !d.machine_model);
      el.innerHTML = mine.length ? `<ul class="sed-ul">${mine.map((d) => `<li>${badge(d.kind_label, d.matches ? 'info' : 'mute')} <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a>${d.machine_model ? ` <span class="sub">· ${esc(d.machine_model)}</span>` : ' <span class="sub">· all machines</span>'}</li>`).join('')}</ul>` : '<p class="sub">No manual published for this machine yet. Ask the Service Manager.</p>';
    }).catch(() => { const el = $('sedDocsFor'); if (el) el.innerHTML = '<p class="sub">Manuals could not be loaded.</p>'; });
  }

  /* ---------------- manuals & guides library ---------------- */
  async function openDocs() {
    let r;
    try { r = await api('/service-jobs/documents'); } catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); return; }
    const kinds = Object.entries(r.kinds || {});
    const w = modal('Manuals & guides', `
      <p class="sub">Approved manuals, troubleshooting guides and service checklists${r.can_edit ? '. You can publish and remove them.' : ', published by the Service Manager.'}</p>
      ${r.documents.length ? `<ul class="sed-ul sed-doclist">${r.documents.map((d) => `<li>${badge(d.kind_label, 'info')} <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a> <span class="sub">· ${esc(d.machine_model || 'all machines')}</span>${r.can_edit ? ` <button type="button" class="btn btn-ghost btn-xs" data-doc-arch="${esc(d.id)}">Remove</button>` : ''}</li>`).join('')}</ul>` : '<p class="sub">Nothing published yet.</p>'}
      ${r.can_edit ? `<form class="sed-docform" id="sedDocForm"><h4>Publish a document</h4>
        <label>Title<input name="title" required maxlength="120" placeholder="e.g. VFFS sealing jaw troubleshooting"></label>
        <label>Type<select name="kind">${kinds.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label>
        <label>Machine model <small>(blank = all machines)</small><input name="machine_model" maxlength="80" placeholder="e.g. Labeling Machine LB-200"></label>
        <label>File (PDF, Word, Excel, image or video, up to 40 MB)<input type="file" name="file" required></label>
        <button type="submit" class="btn btn-primary btn-sm">Publish</button> <span class="sed-msg" id="sedDocMsg" role="status"></span></form>` : ''}`);
    w.querySelectorAll('[data-doc-arch]').forEach((b) => { b.onclick = async () => { if (!confirm('Remove this document for everyone?')) return; try { await api(`/service-jobs/documents/${b.dataset.docArch}/archive`, { method: 'POST', body: {} }); openDocs(); } catch (e) { toast && toast(e.message, 'err'); } }; });
    const f = $('sedDocForm'); if (f) f.onsubmit = async (e) => {
      e.preventDefault(); const m = $('sedDocMsg'); m.textContent = 'Uploading…'; m.className = 'sed-msg';
      try { const res = await fetch('/api/service-jobs/documents', { method: 'POST', body: new FormData(f), credentials: 'same-origin' }); const b = await res.json().catch(() => ({})); if (!res.ok) throw new Error(b.error || 'Upload failed'); openDocs(); }
      catch (err) { m.textContent = err.message; m.className = 'sed-msg bad'; }
    };
  }
  window.openServiceDocuments = openDocs;

  /* ---------------- wiring ---------------- */
  async function load() {
    if (!isEngineer()) return;
    const view = $('view-myportal'); if (!view) return;
    view.classList.add('sed-on');
    if (!$('sedRoot')) { const r = document.createElement('div'); r.id = 'sedRoot'; r.className = 'sed-root'; const top = view.querySelector('.topbar'); if (top) top.insertAdjacentElement('afterend', r); else view.prepend(r); }
    if (st.busy) return; st.busy = true;
    const [dashboardResult, discountsResult] = await Promise.allSettled([
      api('/service-jobs/dashboard'),
      api('/spare-discounts/requests'),
    ]);
    if (dashboardResult.status === 'rejected') {
      st.data = null;
      $('sedRoot').innerHTML = `<div class="sed-empty">Could not load your jobs: ${esc(dashboardResult.reason.message || '')}</div>`;
      st.busy = false;
      return;
    }
    st.data = dashboardResult.value;
    st.discountRequests = discountsResult.status === 'fulfilled' ? discountsResult.value : [];
    st.discountError = discountsResult.status === 'rejected' ? (discountsResult.reason.message || 'Could not load spare discount requests.') : '';
    st.busy = false;
    // Open the most useful filter first: overdue, then today, else pending.
    if (!st.touched) { st.filter = st.data.counts.overdue ? 'overdue' : st.data.counts.today ? 'today' : 'pending'; st.touched = true; }
    render();
  }
  window.loadServiceDashboard = load;
  function init() {
    // Every ticket / visit / installation action already ends with renderPortal(): refresh the dashboard with it.
    if (typeof window.renderPortal === 'function' && !window.renderPortal.__sed) {
      const orig = window.renderPortal;
      const wrapped = async function () { const r = await orig.apply(this, arguments); load(); return r; };
      wrapped.__sed = true; window.renderPortal = wrapped;
    }
    // 1 Dec 2026 (owner): the engineer's "Spares" menu is "Requests" - the screen heading follows.
    const sp = $('view-spares');
    if (sp) new MutationObserver(() => { if (!isEngineer() || !sp.classList.contains('active')) return; const h = sp.querySelector('.topbar h1'); const e = sp.querySelector('.topbar .eyebrow'); if (h && h.textContent !== 'Requests') h.textContent = 'Requests'; if (e) e.textContent = 'Spare part requests & approvals'; }).observe(sp, { attributes: true, attributeFilter: ['class'] });
    const v = $('view-myportal'); if (!v) return;
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) load(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) load();
    // New tickets are assigned while the portal is open (Service Manager, chatbot, auto-assignment): refresh when the tab
    // comes back and every 2 minutes - never while a job sheet is open or the engineer is typing in the search.
    const quietRefresh = () => {
      if (!v.classList.contains('active') || document.hidden) return;
      const sheet = $('sedModal'); if (sheet && !sheet.hidden) return;
      if (document.activeElement && document.activeElement.id === 'sedSearch') return;
      if (document.querySelector('.overlay.active')) return;
      load();
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) quietRefresh(); });
    setInterval(quietRefresh, 120000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
