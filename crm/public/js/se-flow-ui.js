/* Sales Engineer end-to-end flow screens (12 Dec 2026, owner workflow "Sales Engineer Panel – Complete Workflow & UI Layout").
 *  1. My Day board (Home for the Sales Engineer): 11 cards that each open a filtered work queue, and "My Work Queue
 *     (Next Actions)": one row per customer with stage, next recommended action and one button. Data: GET /api/se-workboard.
 *     The older Home widgets stay underneath, folded ("More: recent records").
 *  2. Design requests page: the Sales Engineer's requests (ask, share the approved drawing, record the customer's answer)
 *     and, for Production / Super Admin, the designer and technical-approval queue. Data: /api/design-requests.
 *  3. A "Design" block inside the customer workspace (Sales tab) so nothing has to be looked up elsewhere.
 *  4. Remaining payment follow-ups (after the Sales Engineer's part is done) on the Payments page for their owner.
 * No new outcome engine: call buttons open the existing customer workspace (window.openQuickCall).
 * Loaded after app.js and se-quick-ui.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
  const me = () => (typeof currentUser !== 'undefined' && currentUser) || null;
  const isSe = () => { const u = me(); return !!u && ['sales_engineer', 'sales_executive'].includes(u.tier); };
  const isSA = () => { const u = me(); return !!u && (u.role === 'admin' || u.tier === 'super_admin'); };
  const isProd = () => { const u = me(); return !!u && u.tier === 'production'; };
  const toast = (m, kind) => { if (typeof window.showToast === 'function') window.showToast(m, kind); else if (typeof window.toast === 'function') window.toast(m, kind); };
  const fmtDate = (ts) => (ts ? new Date(Number(ts)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const fmtDT = (ts) => (ts ? new Date(Number(ts)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  const go = (view) => { const b = document.querySelector(`#seNavList .nav-item[data-view="${view}"]`) || document.querySelector(`#navList .nav-item[data-view="${view}"]`); if (b) b.click(); };

  // ======================================================================== 1. My Day board
  const CARDS = [
    ['new_enquiries', 'New enquiries', '👥', 'new', 'blue'], ['calls_today', 'Calls due today', '📞', 'today', 'blue'], ['overdue', 'Overdue follow-ups', '⚠', 'overdue', 'red'],
    ['hot', 'HOT enquiries', '🔥', 'hot', 'amber'], ['requirements', 'Pending requirements', '📋', 'requirement', 'blue'], ['visits', 'Upcoming visits', '📅', 'visits', 'purple'],
    ['designs', 'Pending design requests', '📐', 'design', 'blue'], ['quotations', 'Pending quotations', '📄', 'quote_due', 'blue'], ['approvals', 'Pending approvals', '🛡', 'approval', 'amber'],
    ['po', 'PO awaited', '🧾', 'po', 'blue'], ['payments', 'Payment follow-ups', '💳', 'payment', 'red'],
  ];
  const FILTERS = { all: () => true, today: (r) => r.today, overdue: (r) => r.overdue, hot: (r) => r.hot, new: (r) => r.stage === 'new', requirement: (r) => r.stage === 'requirement',
    design: (r) => ['design', 'design_ready', 'design_customer'].includes(r.stage), quote_due: (r) => r.stage === 'quote_due', approval: (r) => r.stage === 'approval', po: (r) => r.stage === 'po', payment: (r) => r.stage === 'payment' };
  const FILTER_LABEL = { all: 'All', today: 'Today', overdue: 'Overdue', hot: 'HOT', new: 'New enquiries', requirement: 'Pending requirements', design: 'Design requests', quote_due: 'Pending quotations', approval: 'Pending approvals', po: 'PO awaited', payment: 'Payment follow-ups' };
  const board = { data: null, filter: 'all', loading: false, error: '', at: 0 };

  // The board sits in the Home view right under the greeting (#seToday, drawn by se-today-ui.js).
  // It is a sibling, not a child: se-today rewrites its own innerHTML on every refresh, and it folds
  // #salesmanDashboardView (the older widgets) behind its "More detail" button.
  function boardRoot() {
    const view = $('view-dashboard'); if (!view) return null;
    let el = $('sfBoard');
    if (!el) { el = document.createElement('section'); el.id = 'sfBoard'; el.className = 'sf-board'; el.setAttribute('aria-label', 'My Day'); }
    const today = $('seToday');
    if (today && today.parentNode === view) { if (today.nextElementSibling !== el) today.after(el); }
    else if (el.parentNode !== view) view.prepend(el);
    view.classList.add('sf-has-board');
    return el;
  }
  async function loadBoard(force) {
    if (!isSe()) return;
    if (!force && board.data && Date.now() - board.at < 30000) { renderBoard(); return; }
    board.loading = !board.data; board.error = ''; renderBoard();
    try { board.data = await api('/se-workboard'); board.at = Date.now(); } catch (e) { board.error = e.message || 'Could not load your work'; }
    board.loading = false; renderBoard();
  }
  function renderBoard() {
    const el = boardRoot(); if (!el) return;
    if (board.loading) { el.innerHTML = '<p class="sf-state" role="status">Loading your work for today…</p>'; return; }
    if (board.error && !board.data) { el.innerHTML = `<div class="sf-state sf-err" role="alert">${esc(board.error)} <button type="button" class="sf-btn sf-btn-ghost" id="sfRetry">Try again</button></div>`; $('sfRetry').onclick = () => loadBoard(true); return; }
    const d = board.data; if (!d) return;
    const c = d.counters || {};
    const rows = (d.rows || []).filter(FILTERS[board.filter] || FILTERS.all);
    const tab = (k, n) => `<button type="button" class="sf-tab${board.filter === k ? ' on' : ''}" data-filter="${k}" aria-pressed="${board.filter === k}">${esc(FILTER_LABEL[k])} (${n})</button>`;
    el.innerHTML = `
      <div class="sf-cards">${CARDS.map(([k, label, icon, filter, tone]) => `<button type="button" class="sf-card t-${tone}${Number(c[k]) ? '' : ' zero'}${board.filter === filter ? ' on' : ''}" data-card="${filter}" aria-label="${esc(label)}: ${Number(c[k]) || 0}. Open the list">
        <span class="sf-card-ico" aria-hidden="true">${icon}</span><span class="sf-card-txt"><span class="sf-card-label">${esc(label)}</span><b class="sf-card-n">${Number(c[k]) || 0}</b></span><span class="sf-card-go" aria-hidden="true">›</span></button>`).join('')}</div>
      <div id="sfPlan" hidden></div>
      <div class="sf-queue">
        <div class="sf-queue-head"><h2>My Work Queue <span>(Next Actions)</span></h2>
          <div class="sf-tabs" role="group" aria-label="Show">${tab('all', (d.rows || []).length)}${tab('today', (d.rows || []).filter(FILTERS.today).length)}${tab('overdue', (d.rows || []).filter(FILTERS.overdue).length)}
          ${!['all', 'today', 'overdue'].includes(board.filter) ? `${tab(board.filter, rows.length)}` : ''}</div></div>
        ${rows.length ? `<div class="sf-table" role="table" aria-label="Customers and next actions">
          <div class="sf-tr sf-th" role="row"><span role="columnheader">Customer / Company</span><span role="columnheader">Machine requirement</span><span role="columnheader">Location</span><span role="columnheader">Current stage</span><span role="columnheader">Next recommended action</span><span role="columnheader">Action</span></div>
          ${rows.slice(0, 60).map((r) => `<div class="sf-tr" role="row">
            <span role="cell" class="sf-cust"><i class="sf-av" aria-hidden="true">${esc(initials(r.customer))}</i><span><b>${esc(r.customer)}</b>${r.hot ? ' <em class="sf-hot">HOT</em>' : ''}<small>${esc(r.company)}</small></span></span>
            <span role="cell" class="sf-machine"><small class="sf-m">Machine: </small>${esc(r.machine || '—')}</span>
            <span role="cell" class="sf-loc">${r.location ? `📍 ${esc(r.location)}` : '—'}</span>
            <span role="cell"><span class="sf-stage t-${esc(r.tone)}">${esc(r.stage_label)}</span>${r.overdue ? ` <span class="sf-late">${r.first_contact_overdue ? 'First contact overdue' : 'Overdue'}</span>` : r.today ? ' <span class="sf-due">Today</span>' : ''}</span>
            <span role="cell" class="sf-next">${esc(r.action)}</span>
            <span role="cell"><button type="button" class="sf-btn" data-do="${esc(r.do)}" data-lead="${esc(r.lead_id)}" data-design="${esc(r.design_id || '')}">${esc(r.button)}</button></span>
          </div>`).join('')}
        </div>${rows.length > 60 ? `<p class="sf-note">Showing the first 60 of ${rows.length}. Use a card above to narrow the list.</p>` : ''}`
        : `<p class="sf-empty">${board.filter === 'all' ? 'Nothing waiting. New enquiries assigned to you appear here.' : `No customers in “${esc(FILTER_LABEL[board.filter])}”.`}</p>`}
      </div>`;
    el.querySelectorAll('[data-card]').forEach((b) => { b.onclick = () => { if (b.dataset.card === 'visits') { const v = $('seNavVisits'); if (v) v.click(); return; } board.filter = board.filter === b.dataset.card ? 'all' : b.dataset.card; renderBoard(); }; });
    el.querySelectorAll('[data-filter]').forEach((b) => { b.onclick = () => { board.filter = b.dataset.filter; renderBoard(); }; });
    el.querySelectorAll('[data-do]').forEach((b) => { b.onclick = () => act(b.dataset.do, b.dataset.lead, b.dataset.design); });
    if (window.seDayPlan) window.seDayPlan.mount(act); // 18 Dec 2026 (Batch 4): today's plan, in order
  }
  function act(what, leadId, designId) {
    if (what === 'design') { design.open = designId || null; go('designrequests'); return; }
    if (what === 'quotes') { go('quotations'); return; }
    if (typeof window.openQuickCall !== 'function') return;
    if (what === 'requirement') window.openQuickCall(leadId, { tab: 'req' });
    else if (what === 'quote') window.openQuickCall(leadId, { tab: 'sales' });
    else window.openQuickCall(leadId);
  }
  window.refreshSeBoard = () => { if (window.seDayPlan) window.seDayPlan.load(true); return loadBoard(true); };

  // ======================================================================== 2. Design requests page
  const design = { data: null, box: 'open', open: null, detail: null, busy: false, msg: '', form: null };
  const TONE = { requested: 'amber', in_progress: 'amber', pending_approval: 'amber', approved: 'blue', sent_to_se: 'green', shared: 'blue', changes_requested: 'red', customer_approved: 'green', cancelled: 'grey' };
  async function loadDesigns(keepMsg = '') {
    const body = $('drBody'); if (!body) return;
    const intro = $('drIntro');
    if (intro) intro.textContent = isSe() ? 'For a customised machine: send the requirement to the designer, share the approved drawing with the customer, and record whether they approve it.'
      : 'Drawings asked for by Sales Engineers. Prepare the drawing, get it approved, and send the customer-facing version to the Sales Engineer.';
    body.innerHTML = '<p class="sf-state" role="status">Loading design requests…</p>';
    try { design.data = await api(`/design-requests?box=${design.box === 'approvals' ? 'approvals' : design.box === 'open' ? 'open' : 'all'}`); design.msg = keepMsg; }
    catch (e) { body.innerHTML = `<div class="sf-state sf-err" role="alert">${esc(e.message)}</div>`; return; }
    if (design.open) { await openDesign(design.open); return; }
    renderDesigns();
  }
  function renderDesigns() {
    const body = $('drBody'); if (!body || !design.data) return;
    const items = design.data.items || [];
    const tabs = [['open', 'Open'], ['all', 'All']].concat((isProd() || isSA()) && design.data.rules && design.data.rules.approval_required ? [['approvals', 'To approve']] : []);
    body.innerHTML = `
      <div class="sf-dr-top"><div class="sf-tabs" role="group" aria-label="Show">${tabs.map(([k, t]) => `<button type="button" class="sf-tab${design.box === k ? ' on' : ''}" data-box="${k}" aria-pressed="${design.box === k}">${t}</button>`).join('')}</div>
        ${isSe() ? '<button type="button" class="sf-btn" id="drNew">+ New design request</button>' : ''}</div>
      ${design.msg ? `<p class="sf-ok" role="status">${esc(design.msg)}</p>` : ''}
      ${design.form ? newForm() : ''}
      ${items.length ? `<ul class="sf-dr-list">${items.map((r) => `<li><button type="button" class="sf-dr-item" data-open="${esc(r.id)}">
          <span class="sf-dr-main"><b>${esc(r.customer)}</b> <small>${esc(r.company)}</small><span>${esc(r.id)} · ${esc(r.machine || 'Custom machine')}${r.current_version ? ` · drawing v${r.current_version}` : ''}${r.priority === 'urgent' ? ' · <em class="sf-hot">Urgent</em>' : ''}</span></span>
          <span class="sf-stage t-${TONE[r.status] || 'grey'}">${esc(r.status_label)}</span>
          <span class="sf-next">${esc(r.next_action || '')}</span></button></li>`).join('')}</ul>`
        : `<p class="sf-empty">${design.box === 'approvals' ? 'No drawings are waiting for your approval.' : isSe() ? 'No design requests. Use “+ New design request” for a customised machine (standard machines use the approved price list).' : 'No design requests.'}</p>`}`;
    body.querySelectorAll('[data-box]').forEach((b) => { b.onclick = () => { design.box = b.dataset.box; loadDesigns(); }; });
    body.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openDesign(b.dataset.open); });
    const nb = $('drNew'); if (nb) nb.onclick = () => { design.form = { lead_id: '', note: '', priority: 'normal' }; renderDesigns(); const s = $('drLead'); if (s) s.focus(); };
    wireNewForm(body, (sent) => { if (sent) loadDesigns(design.msg); else renderDesigns(); }); // a request just sent is in the list at once
  }
  function myOpenLeads() {
    const leads = (window.cache && window.cache.leads) || (typeof cache !== 'undefined' && cache.leads) || [];
    const u = me();
    return leads.filter((l) => u && String(l.owner_id) === String(u.id) && !['won', 'lost'].includes(l.status));
  }
  function newForm(fixedLead) {
    const f = design.form || {};
    const leads = myOpenLeads();
    return `<form class="sf-form" id="drForm" novalidate>
      <h3>New design request</h3>
      <p class="sf-hint">Use this only for a customised machine. Standard machines use the approved specifications and price list.</p>
      ${fixedLead ? `<input type="hidden" id="drLead" value="${esc(fixedLead)}">` : `<label for="drLead">Customer</label>
      <select id="drLead" required><option value="">Choose the customer…</option>${leads.map((l) => `<option value="${esc(l.id)}"${String(f.lead_id) === String(l.id) ? ' selected' : ''}>${esc(l.name)}${l.company ? ` · ${esc(l.company)}` : ''} (${esc(l.id)})</option>`).join('')}</select>`}
      <label for="drNote">What does the customer need? <span class="sf-req">required</span></label>
      <textarea id="drNote" rows="4" maxlength="2000" required placeholder="Product, pack size, output per minute, space available, special features…">${esc(f.note || '')}</textarea>
      <div class="sf-row"><label class="sf-check"><input type="checkbox" id="drUrgent"${f.priority === 'urgent' ? ' checked' : ''}> Urgent</label>
        <label for="drNeeded" class="sf-inline">Needed by <input type="date" id="drNeeded" value="${esc(f.needed_by || '')}"></label></div>
      <p class="sf-err" id="drFormErr" role="alert" hidden></p>
      <div class="sf-actions"><button type="button" class="sf-btn sf-btn-ghost" id="drCancelForm">Cancel</button><button type="submit" class="sf-btn" id="drSubmit">Send to the designer</button></div>
    </form>`;
  }
  function wireNewForm(scope, after) {
    const form = scope.querySelector('#drForm'); if (!form) return;
    const keep = () => { design.form = { lead_id: ($('drLead') || {}).value || '', note: ($('drNote') || {}).value || '', priority: ($('drUrgent') || {}).checked ? 'urgent' : 'normal', needed_by: ($('drNeeded') || {}).value || '' }; };
    form.oninput = keep;
    $('drCancelForm').onclick = () => { design.form = null; after(); };
    form.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const err = $('drFormErr'); const btn = $('drSubmit');
      const show = (m) => { err.textContent = m; err.hidden = false; };
      if (!design.form.lead_id) return show('Choose the customer.');
      if (design.form.note.trim().length < 10) return show('Write what the customer needs (at least a sentence).');
      if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Sending…'; err.hidden = true;
      try {
        const r = await api('/design-requests', { method: 'POST', body: { lead_id: design.form.lead_id, requirement_note: design.form.note, priority: design.form.priority, needed_by: design.form.needed_by || undefined } });
        design.form = null; design.msg = `Sent to ${r.assigned_to_name || 'the designer'} (${r.id}). You will be told when the drawing is ready.`;
        toast(design.msg, 'success'); board.at = 0;
        after(r);
      } catch (ex) { show(ex.message || 'Could not send. Your text is kept; try again.'); btn.disabled = false; btn.textContent = 'Send to the designer'; }
    };
  }
  async function openDesign(id) {
    const body = $('drBody'); if (!body) return;
    design.open = id;
    try { design.detail = (await api(`/design-requests/${encodeURIComponent(id)}`)).request; }
    catch (e) { design.open = null; body.innerHTML = `<div class="sf-state sf-err" role="alert">${esc(e.message)}</div>`; return; }
    renderDetail();
  }
  function renderDetail() {
    const body = $('drBody'); const r = design.detail; if (!body || !r) return;
    const can = r.can || {};
    const steps = [['requested', 'Requested'], ['in_progress', 'Designer drawing'], ['pending_approval', 'Technical approval'], ['sent_to_se', 'Sent to you'], ['shared', 'Shared with customer'], ['customer_approved', 'Customer approved']];
    const order = ['requested', 'in_progress', 'pending_approval', 'approved', 'sent_to_se', 'shared', 'customer_approved'];
    const at = r.status === 'changes_requested' ? 1 : order.indexOf(r.status);
    const stepIdx = (k) => order.indexOf(k);
    body.innerHTML = `
      <button type="button" class="sf-back" id="drBack">← All design requests</button>
      <div class="sf-dr-head"><div><h2>${esc(r.customer)} <small>${esc(r.company)}</small></h2><p>${esc(r.id)} · ${esc(r.machine || 'Custom machine')} · asked by ${esc(r.requested_by_name)} on ${esc(fmtDate(r.created_at))} · designer ${esc(r.assigned_to_name || '—')}</p></div>
        <span class="sf-stage t-${TONE[r.status] || 'grey'}">${esc(r.status_label)}</span></div>
      ${r.status !== 'cancelled' ? `<ol class="sf-steps" aria-label="Progress">${steps.map(([k, t]) => `<li class="${at > stepIdx(k) || r.status === 'customer_approved' ? 'done' : at === stepIdx(k) || (k === 'sent_to_se' && r.status === 'approved') ? 'now' : ''}">${esc(t)}</li>`).join('')}</ol>` : ''}
      ${r.next_action ? `<p class="sf-nextbox"><b>Next action:</b> ${esc(r.next_action)}</p>` : ''}
      ${design.msg ? `<p class="sf-ok" role="status">${esc(design.msg)}</p>` : ''}
      <div class="sf-dr-grid">
        <section class="sf-box"><h3>Customer requirement</h3><p class="sf-pre">${esc(r.requirement_note)}</p>${r.needed_by ? `<p class="sf-hint">Needed by ${esc(r.needed_by)}</p>` : ''}
          ${r.customer_response_note ? `<h3>Customer's answer</h3><p class="sf-pre">${esc(r.customer_response === 'approved' ? 'Approved' : 'Changes required')}: ${esc(r.customer_response_note)}</p>` : ''}
          ${r.cancel_reason ? `<h3>Cancelled</h3><p>${esc(r.cancel_reason)}</p>` : ''}</section>
        <section class="sf-box"><h3>Drawings</h3>${(r.versions || []).length ? `<ul class="sf-vers">${r.versions.map((v) => `<li>
            <div><b>Version ${v.version}</b> ${v.customer_facing ? '<span class="sf-tag">Customer copy</span>' : '<span class="sf-tag t-grey">Internal only</span>'}
              <span class="sf-stage t-${v.approval_status === 'approved' || v.approval_status === 'not_required' ? 'green' : v.approval_status === 'rejected' ? 'red' : 'amber'}">${esc({ pending: 'Waiting for approval', approved: 'Approved', rejected: 'Sent back', not_required: 'No approval needed' }[v.approval_status] || v.approval_status)}</span></div>
            <small>${esc(v.original_name || '')} · ${esc(v.uploaded_by_name)} · ${esc(fmtDT(v.uploaded_at))}${v.approved_by_name ? ` · checked by ${esc(v.approved_by_name)}` : ''}${v.sent_at ? ` · sent ${esc(fmtDT(v.sent_at))}` : ''}</small>
            ${v.note ? `<small>Note: ${esc(v.note)}</small>` : ''}${v.approval_note ? `<small>Approver: ${esc(v.approval_note)}</small>` : ''}
            <div class="sf-actions"><a class="sf-btn sf-btn-ghost" href="/api/design-requests/${encodeURIComponent(r.id)}/versions/${v.id}/file" target="_blank" rel="noopener">Open drawing</a>
              ${v.can_review ? `<button type="button" class="sf-btn" data-review="approve" data-vid="${v.id}">Approve</button><button type="button" class="sf-btn sf-btn-ghost" data-review="reject" data-vid="${v.id}">Send back</button>` : ''}</div>
          </li>`).join('')}</ul>` : `<p class="sf-empty">${isSe() ? 'No drawing has been sent to you yet.' : 'No drawing uploaded yet.'}</p>`}</section>
      </div>
      <div id="drActs" class="sf-box">${actionsHtml(r)}</div>
      <details class="sf-box sf-hist"><summary>History (${(r.history || []).length})</summary><ul>${(r.history || []).map((h) => `<li><b>${esc(HIST[h.action] || h.action)}</b> · ${esc(h.by)} · ${esc(fmtDT(h.at))}${h.note ? ` — ${esc(h.note)}` : ''}</li>`).join('')}</ul></details>`;
    $('drBack').onclick = () => { design.open = null; design.detail = null; design.msg = ''; loadDesigns(); };
    body.querySelectorAll('[data-review]').forEach((b) => { b.onclick = () => review(Number(b.dataset.vid), b.dataset.review); });
    wireActions(r);
  }
  const HIST = { design_requested: 'Requested', design_started: 'Designer started', design_version_uploaded: 'Drawing uploaded', design_approved_internal: 'Technical approval given', design_sent_back_internal: 'Sent back by approver',
    design_sent_to_se: 'Sent to the Sales Engineer', design_shared_with_customer: 'Shared with the customer', design_customer_approved: 'Customer approved', design_changes_requested: 'Customer asked for changes',
    design_customer_pending: 'Customer still deciding', design_cancelled: 'Cancelled' };
  function actionsHtml(r) {
    const can = r.can || {}; const parts = [];
    if (can.start) parts.push('<button type="button" class="sf-btn" data-act="start">Start the drawing</button>');
    if (can.upload) parts.push(`<form class="sf-form sf-up" id="drUp"><h3>Upload the drawing${r.current_version ? ` (version ${r.current_version + 1})` : ''}</h3>
      <label for="drFile">Drawing file (PDF, image, DWG or DXF, up to 15 MB)</label><input type="file" id="drFile" accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.dxf" required>
      <label class="sf-check"><input type="checkbox" id="drFacing" checked> This is the customer copy (untick for an internal manufacturing drawing — it is never shown to sales)</label>
      <label for="drVNote">Note (optional)</label><input type="text" id="drVNote" maxlength="1000" placeholder="What changed in this version">
      <p class="sf-err" id="drUpErr" role="alert" hidden></p><div class="sf-actions"><button type="submit" class="sf-btn" id="drUpBtn">Upload</button></div></form>`);
    if (can.send) parts.push('<button type="button" class="sf-btn" data-act="send">Send the approved drawing to the Sales Engineer</button>');
    if (can.share) parts.push(`<form class="sf-form" id="drShare"><h3>Share with the customer</h3><p class="sf-hint">Open the drawing, send it to the customer yourself, then record how. The CRM does not send anything.</p>
      <div class="sf-chips" role="radiogroup" aria-label="How did you share it">${(design.data && design.data.share_via || ['WhatsApp', 'E-mail', 'In person', 'Other']).map((v, i) => `<label class="sf-chip"><input type="radio" name="drVia" value="${esc(v)}"${i === 0 ? ' checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <label for="drShareNote">Note (optional)</label><input type="text" id="drShareNote" maxlength="500">
      <p class="sf-err" id="drShareErr" role="alert" hidden></p><div class="sf-actions"><button type="submit" class="sf-btn">Record as shared</button></div></form>`);
    if (can.respond) parts.push(`<form class="sf-form" id="drResp"><h3>Customer's answer</h3>
      <div class="sf-big-opts" role="radiogroup" aria-label="Customer's answer">
        <label class="sf-opt"><input type="radio" name="drDec" value="approved"> <span>✅ Design approved</span></label>
        <label class="sf-opt"><input type="radio" name="drDec" value="changes"> <span>✏ Changes required</span></label>
        <label class="sf-opt"><input type="radio" name="drDec" value="pending"> <span>⏳ Still deciding</span></label></div>
      <label for="drRespNote" id="drRespLbl">Note</label><textarea id="drRespNote" rows="2" maxlength="1000"></textarea>
      <p class="sf-err" id="drRespErr" role="alert" hidden></p><div class="sf-actions"><button type="submit" class="sf-btn" id="drRespBtn">Save the customer's answer</button></div></form>`);
    if (can.cancel) parts.push('<details class="sf-cancel"><summary>Cancel this request</summary><label for="drCancelWhy">Reason</label><input type="text" id="drCancelWhy" maxlength="500"><p class="sf-err" id="drCancelErr" role="alert" hidden></p><button type="button" class="sf-btn sf-btn-ghost" data-act="cancel">Cancel the request</button></details>');
    return parts.length ? parts.join('') : '<p class="sf-hint">Nothing for you to do on this request right now.</p>';
  }
  async function post(path, body, okMsg) {
    if (design.busy) return false; design.busy = true;
    try { await api(path, { method: 'POST', body }); design.msg = okMsg; toast(okMsg, 'success'); board.at = 0; await openDesign(design.open); return true; }
    catch (e) { toast(e.message, 'error'); return e.message || 'Could not save'; }
    finally { design.busy = false; }
  }
  function wireActions(r) {
    const scope = $('drActs'); if (!scope) return;
    const base = `/design-requests/${encodeURIComponent(r.id)}`;
    scope.querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = async () => {
        const a = b.dataset.act; b.disabled = true;
        if (a === 'start') await post(`${base}/start`, {}, 'Started. Upload the drawing when it is ready.');
        if (a === 'send') await post(`${base}/send`, {}, 'Sent to the Sales Engineer.');
        if (a === 'cancel') { const why = ($('drCancelWhy') || {}).value || ''; const res = await post(`${base}/cancel`, { reason: why }, 'Request cancelled.'); if (res !== true) { const e = $('drCancelErr'); if (e) { e.textContent = res; e.hidden = false; } } }
        b.disabled = false;
      };
    });
    const up = $('drUp');
    if (up) up.onsubmit = async (e) => {
      e.preventDefault(); const err = $('drUpErr'); const btn = $('drUpBtn'); const f = $('drFile').files[0];
      if (!f) { err.textContent = 'Choose the drawing file.'; err.hidden = false; return; }
      if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Uploading…'; err.hidden = true;
      const fd = new FormData(); fd.append('drawing', f); fd.append('note', $('drVNote').value || ''); fd.append('customer_facing', $('drFacing').checked ? '1' : '0');
      try {
        const j = await api(`${base}/versions`, { method: 'POST', body: fd });
        design.msg = j.status_after === 'pending_approval' ? `Version ${j.version} uploaded. It is waiting for technical approval.` : `Version ${j.version} uploaded. Send it to the Sales Engineer when ready.`;
        toast(design.msg, 'success'); await openDesign(r.id);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Upload'; }
    };
    const sh = $('drShare');
    if (sh) sh.onsubmit = async (e) => {
      e.preventDefault(); const via = (sh.querySelector('input[name="drVia"]:checked') || {}).value;
      const res = await post(`${base}/share`, { via, note: $('drShareNote').value }, 'Recorded as shared. Record the customer\'s answer when you hear back.');
      if (res !== true) { const x = $('drShareErr'); x.textContent = res; x.hidden = false; }
    };
    const rp = $('drResp');
    if (rp) {
      const lbl = $('drRespLbl');
      rp.onchange = () => { const d = (rp.querySelector('input[name="drDec"]:checked') || {}).value; lbl.textContent = d === 'changes' ? 'What does the customer want changed? (required)' : 'Note (optional)'; };
      rp.onsubmit = async (e) => {
        e.preventDefault(); const d = (rp.querySelector('input[name="drDec"]:checked') || {}).value; const x = $('drRespErr');
        if (!d) { x.textContent = 'Choose the customer\'s answer.'; x.hidden = false; return; }
        const btn = $('drRespBtn'); btn.disabled = true;
        const msg = { approved: 'Customer approval recorded. Next: prepare the quotation.', changes: 'Sent back to the designer for a new version.', pending: 'Recorded. Follow up with the customer.' }[d];
        const res = await post(`${base}/customer-response`, { decision: d, note: $('drRespNote').value }, msg);
        if (res !== true) { x.textContent = res; x.hidden = false; btn.disabled = false; }
      };
    }
  }
  async function review(vid, decision) {
    let note = '';
    if (decision === 'reject') {
      note = window.prompt('What must change before it can be approved?') || '';
      if (note.trim().length < 5) { toast('Write what must change (at least a few words).', 'error'); return; }
    }
    await post(`/design-requests/${encodeURIComponent(design.open)}/versions/${vid}/review`, { decision, note }, decision === 'approve' ? 'Approved. The designer can send it to the Sales Engineer.' : 'Sent back to the designer.');
  }

  // ======================================================================== 3. Design block in the customer workspace
  async function workspaceDesign(pane) {
    if (!isSe() || !pane || pane.dataset.sfDesign) return;
    pane.dataset.sfDesign = '1';
    const box = document.createElement('section'); box.className = 'sf-ws-design'; box.id = 'sfWsDesign';
    box.innerHTML = '<h4>Design</h4><p class="sf-hint">Loading…</p>';
    pane.appendChild(box);
    const id = typeof window.quickCallLeadId === 'function' ? window.quickCallLeadId() : null;
    if (!id) { box.innerHTML = '<h4>Design</h4><p class="sf-hint">Open Design Requests to ask the designer for a custom drawing.</p>'; return; }
    let items = [];
    try { items = ((await api('/design-requests?box=all')).items || []).filter((r) => String(r.lead_id) === String(id)); } catch (_) { items = []; }
    const cur = items[0];
    box.innerHTML = `<h4>Design</h4>${cur ? `<p><span class="sf-stage t-${TONE[cur.status] || 'grey'}">${esc(cur.status_label)}</span> ${esc(cur.id)}${cur.current_version ? ` · v${cur.current_version}` : ''}</p><p class="sf-hint">${esc(cur.next_action || '')}</p>
      <button type="button" class="sf-btn sf-btn-ghost" id="sfWsOpenDesign">Open the design request</button>`
      : '<p class="sf-hint">Standard machine: quote from the approved price list. Customised machine: ask the designer first.</p><button type="button" class="sf-btn sf-btn-ghost" id="sfWsNewDesign">Ask the designer for a drawing</button>'}`;
    helpBlock(pane, id);
    const o = $('sfWsOpenDesign'); if (o) o.onclick = () => { if (typeof window.closeQuickCall === 'function') window.closeQuickCall(); design.open = cur.id; go('designrequests'); };
    const n = $('sfWsNewDesign'); if (n) n.onclick = () => { if (typeof window.closeQuickCall === 'function') window.closeQuickCall(); design.form = { lead_id: id, note: '', priority: 'normal' }; design.open = null; go('designrequests'); };
  }

  // State Head involvement (brief §8): ask for help, or ask for an ownership transfer. The engineer keeps the customer
  // unless the State Head accepts the transfer. Uses the existing escalation inbox (POST /api/escalation-requests).
  function helpBlock(pane, leadId) {
    if ($('sfWsHelp')) return;
    const box = document.createElement('section'); box.className = 'sf-ws-design'; box.id = 'sfWsHelp';
    const draw = (kind, msg, err) => {
      box.innerHTML = `<h4>Management help</h4><p class="sf-hint">You stay the owner of this customer unless the State Head accepts a transfer.</p>
        ${msg ? `<p class="sf-ok" role="status">${esc(msg)}</p>` : ''}
        ${kind ? `<form class="sf-form" id="sfHelpForm"><label for="sfHelpTxt">${kind === 'transfer' ? 'Why should the State Head take over this customer?' : 'What help do you need from the State Head?'} <span class="sf-req">required</span></label>
          <textarea id="sfHelpTxt" rows="3" maxlength="2000"></textarea><label class="sf-check"><input type="checkbox" id="sfHelpUrgent"> Urgent</label>
          ${err ? `<p class="sf-err" role="alert">${esc(err)}</p>` : ''}<div class="sf-actions"><button type="button" class="sf-btn sf-btn-ghost" id="sfHelpCancel">Cancel</button><button type="submit" class="sf-btn" id="sfHelpSend">${kind === 'transfer' ? 'Send transfer request' : 'Send to the State Head'}</button></div></form>`
        : '<div class="sf-actions"><button type="button" class="sf-btn sf-btn-ghost" data-help="help">Ask the State Head for help</button><button type="button" class="sf-btn sf-btn-ghost" data-help="transfer">Request ownership transfer</button></div>'}`;
      box.querySelectorAll('[data-help]').forEach((b) => { b.onclick = () => draw(b.dataset.help); });
      const c = $('sfHelpCancel'); if (c) c.onclick = () => draw(null);
      const f = $('sfHelpForm');
      if (f) f.onsubmit = async (e) => {
        e.preventDefault(); const txt = $('sfHelpTxt').value.trim(); const btn = $('sfHelpSend');
        if (txt.length < 10) { draw(kind, '', 'Write at least a sentence.'); $('sfHelpTxt').value = txt; return; }
        if (btn.disabled) return; btn.disabled = true;
        try {
          const r = await api('/escalation-requests', { method: 'POST', body: { kind, subject_type: 'enquiry', subject_id: leadId, title: kind === 'transfer' ? `Transfer request for ${leadId}` : `Help needed on ${leadId}`, details: txt, priority: $('sfHelpUrgent').checked ? 'urgent' : 'normal' } });
          draw(null, `Sent to the ${r.target_label || 'State Head'} (${r.id}). You will get a notification with the answer.`);
        } catch (ex) { draw(kind, '', ex.message || 'Could not send'); const t = $('sfHelpTxt'); if (t) t.value = txt; }
      };
    };
    draw(null);
    pane.appendChild(box);
  }

  // ======================================================================== 4. Remaining payment follow-ups (owner after hand-over)
  async function remainingPayments() {
    if (isSe()) return;
    const view = $('view-payments'); if (!view) return;
    let data; try { data = await api('/sales-handover/remaining'); } catch (_) { return; }
    let box = $('sfRemaining');
    if (!(data.items || []).length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('section'); box.id = 'sfRemaining'; box.className = 'sf-box sf-remaining'; const top = view.querySelector('.topbar'); if (top) top.after(box); else view.prepend(box); }
    box.innerHTML = `<h3>Remaining payment follow-ups handed to you (${data.items.length})</h3><p class="sf-hint">The Sales Engineer's part of these orders is complete under the Super Admin rule. Follow up the rest; Accounts still verifies every payment.</p>
      <ul class="sf-dr-list">${data.items.map((i) => `<li class="sf-rem"><b>${esc(i.customer)}</b> · ${esc(i.order_id)} · ${inr(i.balance_due)} due${i.next_label ? ` · next: ${esc(i.next_label)}${i.next_due ? ` (${esc(fmtDate(i.next_due))})` : ''}` : ''} · Sales Engineer ${esc(i.sales_engineer)}</li>`).join('')}</ul>`;
  }

  // ======================================================================== wiring
  function showNav() {
    const b = $('navDesignRequests'); if (b) b.style.display = isProd() || isSA() ? '' : 'none';
  }
  function watchView(id, onShow) {
    const v = $(id); if (!v || v.dataset.sfWatch) return; v.dataset.sfWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) onShow(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) onShow();
  }
  // 19 Dec 2026: after the customer window closes, My Day (cards, today's plan, queue) is read again, so a customer just
  // called is not still shown as "to call". Not on My Day now: it is read when the person returns to it.
  function watchCustomerWindow() {
    const o = $('qqOverlay'); if (!o || o.dataset.sfWatch) return; o.dataset.sfWatch = '1'; let open = !o.hidden;
    new MutationObserver(() => {
      const now = !o.hidden; if (open && !now && isSe()) { board.at = 0; if ($('view-dashboard') && $('view-dashboard').classList.contains('active')) window.refreshSeBoard(); else if (window.seDayPlan) window.seDayPlan.stale(); }
      open = now;
    }).observe(o, { attributes: true, attributeFilter: ['hidden'] });
  }
  function start() {
    watchView('view-designrequests', () => { design.msg = ''; loadDesigns(); });
    watchView('view-dashboard', () => { if (isSe()) loadBoard(false); });
    watchView('view-payments', () => remainingPayments());
    // Signed in (or role switched): the board and the nav item.
    let lastUser = null;
    setInterval(() => {
      const u = me(); const key = u ? `${u.id}:${u.tier}` : '';
      if (key !== lastUser) { lastUser = key; showNav(); board.data = null; if (!isSe()) { const b = $('sfBoard'); if (b) b.remove(); const v = $('view-dashboard'); if (v) v.classList.remove('sf-has-board'); } if (isSe() && $('view-dashboard') && $('view-dashboard').classList.contains('active')) loadBoard(true); }
    }, 700);
    // Workspace Sales tab: add the Design block when it appears.
    watchCustomerWindow();
    new MutationObserver(() => { watchCustomerWindow(); const p = $('qqWsPane-sales'); if (p && !p.dataset.sfDesign) workspaceDesign(p); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
