/* State Head Quotations screen and approval workflow (23 Oct 2026, from the owner's mockup).
 * Data: GET /api/quotation-approvals (scoped queue, counts, "may decide" flags) and /api/quotation-approvals/:id.
 * Decisions: the existing POST /api/quotations/:id/discount-decision, which enforces every rule on the server
 * (scope, approver authority, required tier, self-approval, remarks). Buttons here only reflect those rules.
 * Loaded after app.js; uses api(), escapeHtml(), toast(), openNewQuoteModal(), openQuoteDocuments(). */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // State Heads and Branch Heads share these screens; the server narrows a Branch Head to their branch.
  const isStateHead = () => { const u = me(); return !!u && ['state_head', 'branch_head', 'sales_manager'].includes(u.tier); };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtTime = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const fmtIso = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const P = {
    quote: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    x: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>', search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>', close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>', dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;

  let st = { preset: 'mtd', from: '', to: '', tab: 'all', page: 1, search: '', branch: '', status: '', approval: '', assigned: '', selected: null, detailTab: 'summary' };
  let last = null; let detail = null; let loading = false; let lastLoad = 0;

  function range() {
    const t = istToday();
    if (st.preset === 'custom' && st.from && st.to) return { from: st.from, to: st.to };
    if (st.preset === '30d') return { from: new Date(Date.parse(`${t}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10), to: t };
    return { from: `${t.slice(0, 7)}-01`, to: t };
  }

  /* ---------------------------------------------------------------- shell */
  function root() {
    const view = document.getElementById('view-quotations'); if (!view) return null;
    let r = document.getElementById('shqRoot');
    if (!r) { r = document.createElement('div'); r.id = 'shqRoot'; r.className = 'shq-root'; view.insertBefore(r, view.firstChild); }
    if (!view.classList.contains('shq-on')) view.classList.add('shq-on'); return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="shq-head">
        <div><h1>Quotations</h1><p class="shq-sub" id="shqSub">View, approve and manage quotations within your state.</p></div>
        <div class="shq-head-ctl">
          <label class="shq-ctl"><span class="sr-only">Period</span>${icon('calendar', 18)}<select id="shqPeriod"><option value="mtd">This Month (MTD)</option><option value="30d">Last 30 days</option><option value="custom">Custom range</option></select></label>
          <span class="shq-custom" id="shqCustom" hidden><input type="date" id="shqFrom" aria-label="From"><input type="date" id="shqTo" aria-label="To"><button type="button" class="btn btn-ghost btn-sm" id="shqApplyRange">Apply</button></span>
          <span class="shq-ctl shq-state" id="shqState" title="Your assigned state"></span>
          ${typeof window.tpCan !== 'function' || window.tpCan('quotations', 'C') !== false ? `<button type="button" class="btn btn-primary shq-new" id="shqNew">${icon('plus', 16)} New Quotation</button>` : ''}
        </div>
      </header>
      <div id="shqStatus" role="status" aria-live="polite"></div>
      <div class="shq-layout"><div class="shq-main" id="shqMain"></div><aside class="card shq-panel" id="shqPanel" aria-label="Quotation details"></aside></div>
      <div class="shq-bottom" id="shqBottom"></div>`;
    document.getElementById('shqPeriod').onchange = (e) => { st.preset = e.target.value; document.getElementById('shqCustom').hidden = st.preset !== 'custom'; if (st.preset !== 'custom') { st.page = 1; load(true); } };
    document.getElementById('shqApplyRange').onclick = () => { const f = document.getElementById('shqFrom').value; const t = document.getElementById('shqTo').value; if (!f || !t || f > t) { msg('Choose a start date on or before the end date.', 'warn'); return; } st.from = f; st.to = t; st.page = 1; load(true); };
    const shqNewBtn = document.getElementById('shqNew'); if (shqNewBtn) shqNewBtn.onclick = () => { if (typeof openNewQuoteModal === 'function') openNewQuoteModal(); else document.getElementById('newQuoteBtn')?.click(); };
  }
  function msg(t, tone) { const el = document.getElementById('shqStatus'); if (!el) return; el.className = t ? `shq-status shq-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  /* ---------------------------------------------------------------- data */
  async function load(force) {
    if (loading || (!force && Date.now() - lastLoad < 15000 && last)) return;
    loading = true; lastLoad = Date.now();
    const r = range();
    const qs = new URLSearchParams({ from: r.from, to: r.to, tab: st.tab, page: String(st.page), per_page: '10' });
    for (const k of ['search', 'branch', 'status', 'approval', 'assigned']) if (st[k]) qs.set(k, st[k]);
    const main = document.getElementById('shqMain');
    if (!last) main.innerHTML = `<div class="shq-kpis">${'<div class="shq-kpi shq-skel"></div>'.repeat(6)}</div>`;
    main.setAttribute('aria-busy', 'true');
    try {
      last = await api(`/quotation-approvals?${qs}`); msg('');
      renderMain(); renderBottom();
      const pick = st.selected && last.items.some((x) => x.id === st.selected) ? st.selected : (last.items.find((x) => x.can_decide) || last.items[0] || {}).id;
      if (pick) await select(pick, false); else renderPanel(null);
    } catch (e) {
      msg(e.status === 403 ? 'You do not have permission to view quotations.' : `Could not load quotations: ${e.message || 'error'}.`, 'error');
      if (!last) main.innerHTML = '<div class="card shq-empty">Quotations are unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="shqRetry">Try again</button></div>';
      document.getElementById('shqRetry')?.addEventListener('click', () => load(true));
    } finally { loading = false; main.removeAttribute('aria-busy'); }
  }
  let selectToken = 0;
  // open=false fills the panel without sliding it in (narrow screens show it as a drawer; see sh-panel-polish.css).
  async function select(id, open = true) {
    st.selected = id; highlight();
    if (open) document.getElementById('shqPanel')?.classList.add('shq-open');
    const token = ++selectToken;
    const panel = document.getElementById('shqPanel'); panel.innerHTML = '<div class="shq-empty">Loading quotation…</div>';
    try {
      const res = await api(`/quotation-approvals/${encodeURIComponent(id)}`);
      if (token !== selectToken) return;
      detail = res;
      renderPanel(detail);
    } catch (e) {
      if (token !== selectToken) return;
      panel.innerHTML = `<div class="shq-empty">${esc(e.status === 403 ? 'You do not have access to this quotation.' : `Could not load the quotation: ${e.message || 'error'}`)}</div>`;
    }
  }
  function highlight() { document.querySelectorAll('#shqMain tr[data-qid]').forEach((tr) => tr.classList.toggle('shq-selected', tr.dataset.qid === st.selected)); }

  /* ---------------------------------------------------------------- render */
  const pill = (txt, cls) => `<span class="shq-pill ${cls}">${esc(txt)}</span>`;
  const apprCls = (s) => ({ pending: 'shq-p-pending', approved: 'shq-p-approved', rejected: 'shq-p-rejected', clarification_requested: 'shq-p-pending' }[s] || 'shq-p-none');
  const statusCls = (s) => ({ draft: 'shq-s-draft', sent: 'shq-s-sent', viewed: 'shq-s-sent', won: 'shq-s-won', accepted: 'shq-s-won' }[s] || 'shq-s-draft');
  // 4 Dec 2026 (owner's testing sheet: "make these cards clickable"): each card opens its tab of the list below.
  function kpi(tone, ic, label, value, foot, tab) {
    return `<div class="shq-kpi tp-card-go ${st.tab === tab ? 'tp-card-on' : ''}" role="button" tabindex="0" data-kpi-tab="${esc(tab)}" aria-label="${esc(label)}: show these quotations"><div class="shq-kpi-ic shq-t-${tone}">${icon(ic, 26)}</div><div><div class="shq-kpi-label">${esc(label)}</div><div class="shq-kpi-value">${value}</div><div class="shq-kpi-foot">${foot}</div></div></div>`;
  }
  function renderMain() {
    const d = last; const k = d.kpis;
    document.getElementById('shqSub').textContent = `View, approve and manage quotations within ${d.scope_label}.`;
    document.getElementById('shqState').textContent = d.scope_label; { const el = document.getElementById('shqState'); if (el) el.title = (typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'branch_head') ? 'Your assigned branch' : 'Your assigned state'; }
    const delta = k.total_prev ? `${k.total >= k.total_prev ? '▲' : '▼'} ${Math.abs(Math.round(((k.total - k.total_prev) / k.total_prev) * 100))}% <span class="shq-muted">from previous period</span>` : (k.total ? '▲ New <span class="shq-muted">vs previous period</span>' : '<span class="shq-muted">No earlier data</span>');
    const pct = (v) => (v === null || v === undefined ? '—' : `${v}% of total`);
    const tabs = [['all', 'All Quotations'], ['pending', 'Pending Approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['sent', 'Sent to Customer'], ['converted', 'Converted to Order'], ['high_value', 'High Value'], ['lost', 'Lost']];
    const opt = (list, cur, all, map = (x) => [x, x]) => `<option value="">${all}</option>` + list.map((x) => { const [v, l] = map(x); return `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');
    const statusLabel = { draft: 'Draft', sent: 'Sent', viewed: 'Viewed', accepted: 'Accepted', won: 'Won', lost: 'Lost', rejected: 'Rejected', expired: 'Expired' };
    const apprLabel = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', clarification_requested: 'Clarification requested', not_required: 'Not required' };
    document.getElementById('shqMain').innerHTML = `
      <div class="shq-kpis">
        ${kpi('blue', 'quote', 'Total Quotations', num(k.total), `<span class="${k.total >= k.total_prev ? 'shq-good' : 'shq-bad'}">${delta}</span>`, 'all')}
        ${kpi('amber', 'clock', 'Pending Approval', num(k.pending), k.pending_overdue === null ? '<span class="shq-muted">Escalation time not set</span>' : `<span class="shq-bad">▲ ${num(k.pending_overdue)}</span> <span class="shq-muted">past escalation time</span>`, 'pending')}
        ${kpi('green', 'check', 'Approved', num(k.approved), `<span class="shq-muted">${pct(k.approved_pct)}</span>`, 'approved')}
        ${kpi('red', 'x', 'Rejected', num(k.rejected), `<span class="shq-muted">${pct(k.rejected_pct)}</span>`, 'rejected')}
        ${kpi('sky', 'send', 'Sent to Customer', num(k.sent), `<span class="shq-muted">${pct(k.sent_pct)}</span>`, 'sent')}
        ${kpi('teal', 'trophy', 'Converted to Order', num(k.converted), `<span class="shq-muted">${pct(k.converted_pct)}</span>`, 'converted')}
      </div>
      <form class="card shq-filters" id="shqFilters" onsubmit="return false" aria-label="Quotation filters">
        <label class="shq-search">${icon('search', 18)}<input type="search" id="shqSearch" placeholder="Search by quotation no, customer, enquiry, product..." value="${esc(st.search)}" aria-label="Search quotations"></label>
        <label>Branch<select id="shqBranch">${opt(d.options.branches, st.branch, 'All Branches')}</select></label>
        <label>Status<select id="shqStatusF">${opt(d.options.statuses, st.status, 'All Statuses', (s) => [s, statusLabel[s] || s])}</select></label>
        <label>Approval Status<select id="shqApproval">${opt(d.options.approvals, st.approval, 'All', (s) => [s, apprLabel[s] || s])}</select></label>
        <label>Assigned To<select id="shqAssigned">${opt(d.options.people, st.assigned, 'All Sales Engineers', (p) => [p.id, p.name])}</select></label>
        <button type="button" class="btn btn-primary" id="shqApply">Apply Filters</button>
        <button type="button" class="btn btn-ghost" id="shqClear">Clear</button>
      </form>
      <section class="card shq-list" aria-label="Quotations">
        <div class="shq-tabs" role="tablist">${tabs.map(([key, label]) => `<button type="button" role="tab" class="shq-tab ${st.tab === key ? 'active' : ''}" aria-selected="${st.tab === key}" data-tab="${key}">${label} (${num(d.counts[key])})</button>`).join('')}
          <span class="shq-tabs-gap"></span></div>
        ${st.tab === 'high_value' ? `<p class="shq-hv-note">${d.high_value_threshold ? `High value = quoted value of ${esc(inr(d.high_value_threshold))} or more (the threshold set in the active discount approval policy).` : 'No high-value threshold is set in an active discount approval policy, so no quotation is marked high value.'}</p>` : ''}
        ${d.items.length ? `<div class="shq-table-wrap"><table class="shq-table"><thead><tr><th scope="col">QT No</th><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Enquiry No</th><th scope="col">Product / Service</th><th scope="col">Quotation Value (₹)</th><th scope="col">Discount %</th><th scope="col">Approval Status</th><th scope="col">Status</th><th scope="col">Assigned To</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>
          ${d.items.map((x) => `<tr data-qid="${esc(x.id)}" class="${x.id === st.selected ? 'shq-selected' : ''}"><td class="shq-mono">${esc(x.id)}</td><td>${esc(fmtDay(x.created_at))}</td><th scope="row"><button type="button" class="shq-link" data-open="${esc(x.id)}">${esc(x.customer)}</button></th><td class="shq-mono">${esc(x.enquiry_id)}</td><td>${esc(x.product)}</td><td>${esc(inr(x.value))}</td><td>${esc(x.discount_pct)}%</td><td>${pill(x.approval_label, apprCls(x.approval_status))}</td><td>${pill(x.status_label, statusCls(x.status))}${x.customer_response ? `<div class="shq-resp" title="Customer response">Customer: ${esc(String(x.customer_response).slice(0, 40))}</div>` : ''}</td><td>${esc(x.assigned_to)}</td><td><button type="button" class="shq-btn-view" data-open="${esc(x.id)}">View</button></td></tr>`).join('')}
          </tbody></table></div>
          <div class="shq-pager"><span>Showing ${num((d.page - 1) * d.per_page + 1)} to ${num(Math.min(d.page * d.per_page, d.total_items))} of ${num(d.total_items)} quotations</span>
            <span class="shq-pages"><button type="button" class="shq-pg" data-page="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''} aria-label="Previous page">‹</button>${pagesHtml(d.page, d.pages)}<button type="button" class="shq-pg" data-page="${d.page + 1}" ${d.page >= d.pages ? 'disabled' : ''} aria-label="Next page">›</button></span></div>`
          : '<div class="shq-empty">No quotations match these filters.</div>'}
      </section>`;
    const m = document.getElementById('shqMain');
    m.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; st.page = 1; load(true); }));
    m.querySelectorAll('[data-kpi-tab]').forEach((c) => {
      const go = () => { st.tab = c.dataset.kpiTab; st.page = 1; load(true).then(() => document.querySelector('#shqMain .shq-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
      c.addEventListener('click', go); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    m.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => select(b.dataset.open)));
    m.querySelectorAll('tr[data-qid]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('button')) select(tr.dataset.qid); }));
    m.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { const p = Number(b.dataset.page); if (p >= 1 && p <= d.pages) { st.page = p; load(true); } }));
    const readFilters = () => { st.search = document.getElementById('shqSearch').value.trim(); st.branch = document.getElementById('shqBranch').value; st.status = document.getElementById('shqStatusF').value; st.approval = document.getElementById('shqApproval').value; st.assigned = document.getElementById('shqAssigned').value; st.page = 1; load(true); };
    document.getElementById('shqApply').onclick = readFilters;
    document.getElementById('shqSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') readFilters(); });
    document.getElementById('shqClear').onclick = () => { Object.assign(st, { search: '', branch: '', status: '', approval: '', assigned: '', page: 1 }); load(true); };
  }
  function pagesHtml(page, pages) {
    const out = []; const add = (p) => out.push(`<button type="button" class="shq-pg ${p === page ? 'active' : ''}" data-page="${p}" aria-label="Page ${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`);
    const show = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
    let prev = 0; [...show].sort((a, b) => a - b).forEach((p) => { if (p - prev > 1) out.push('<span class="shq-gap">…</span>'); add(p); prev = p; });
    return out.join('');
  }

  function renderPanel(d) {
    const panel = document.getElementById('shqPanel');
    if (!d) { panel.innerHTML = '<div class="shq-empty">Select a quotation to see its details.</div>'; return; }
    const tabs = [['summary', 'Summary'], ['products', 'Products'], ['discount', 'Discount Details'], ['history', 'Approval History']];
    const row = (l, v) => `<div class="shq-kv"><span>${esc(l)}</span><b>${v}</b></div>`;
    const body = {
      summary: () => `${row('Customer', esc(d.customer))}${row('Product', esc(d.product))}${row('Quotation Value', esc(inr(d.value)))}${row('Requested Discount', `${esc(d.discount_pct)}%`)}${row('Final Value (after discount)', esc(inr(d.final_value)))}${row('Validity', d.validity_days !== null ? `${esc(d.validity_days)} Days` : '—')}${row('Assigned To', esc(d.assigned_to))}${row('Stage', esc(d.status_label))}${row('Revision', `v${esc(d.version_number)}`)}`,
      products: () => (d.items.length ? `<table class="shq-mini"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Net</th></tr></thead><tbody>${d.items.map((i) => `<tr><th scope="row">${esc(i.item_name)}</th><td>${esc(i.quantity)}</td><td>${esc(inr(i.net_amount || i.gross_amount))}</td></tr>`).join('')}</tbody></table>` : '<div class="shq-empty">No line items.</div>'),
      discount: () => `${row('Requested Discount', `${esc(d.discount_pct)}%`)}${row('Discount Amount', esc(inr(d.discount_amount)))}${row('Reason', esc(d.discount_reason || '—'))}${row('Routed to', esc(d.required_approver || '—'))}${row('Waiting with', esc(d.approval_status === 'pending' ? (d.current_approver || '—') : '—'))}${row('Your approval authority', d.approver_max_discount_pct === null ? '—' : `${esc(d.approver_max_discount_pct)}%`)}`,
      history: () => (d.history.length ? `<ol class="shq-hist">${d.history.map((h) => `<li><span class="shq-hist-a shq-h-${esc(h.action)}">${esc(String(h.action).replace(/_/g, ' '))}</span><span>${esc(h.actor_name || '—')}${h.actor_tier ? ` · ${esc(String(h.actor_tier).replace(/_/g, ' '))}` : ''} · v${esc(h.version_number || 1)}</span><span class="shq-muted">${esc(fmtTime(h.created_at))}</span>${h.remarks ? `<q>${esc(h.remarks)}</q>` : ''}</li>`).join('')}</ol>` : '<div class="shq-empty">No decisions yet.</div>'),
    }[st.detailTab]();
    const doc = d.files[0];
    panel.innerHTML = `
      <header class="shq-panel-head"><h2>Quotation Details</h2><button type="button" class="shq-icon-btn" id="shqPanelClose" aria-label="Close details">${icon('close', 18)}</button></header>
      <div class="shq-panel-id"><span class="shq-pdf">${icon('pdf', 22)}<b>PDF</b></span><div><div class="shq-panel-qt">${esc(d.id)} ${pill(d.approval_label, apprCls(d.approval_status))}</div><div class="shq-muted">${esc(d.customer)}</div><div class="shq-muted">${esc(d.enquiry_id)} | ${esc(fmtDay(d.created_at))}</div></div></div>
      <div class="shq-dtabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" class="shq-dtab ${st.detailTab === k ? 'active' : ''}" aria-selected="${st.detailTab === k}" data-dtab="${k}">${l}</button>`).join('')}</div>
      <div class="shq-dbody">${body}</div>
      ${d.revised_label ? `<p class="shq-note"><b>${esc(d.revised_label)}</b>${d.revised_by_name ? ` by ${esc(d.revised_by_name)}` : ''}${d.revised_note ? `: ${esc(d.revised_note)}` : ''}</p>` : ''}
      <div class="shq-revise-row"><button type="button" class="btn btn-ghost btn-sm" id="shqViewQ">View quotation</button>${d.can_revise ? `<button type="button" class="btn btn-primary btn-sm" id="shqReviseQ">Edit &amp; send back to ${esc(d.sent_by_name || 'the sender')}</button>` : ''}</div>
      <h3 class="shq-h3">Quotation Document</h3>
      <div class="shq-doc">${doc
        ? `<span class="shq-pdf shq-pdf-sm">${icon('pdf', 18)}</span><div><a href="${esc(doc.download_url)}" class="shq-link" target="_blank" rel="noopener">${esc(doc.original_name)}</a><div class="shq-muted">Revision v${esc(doc.version_number)} | ${esc(fmtDay(doc.created_at))}</div></div><a class="shq-icon-btn" href="${esc(doc.download_url)}" aria-label="Download ${esc(doc.original_name)}">${icon('download', 18)}</a>`
        : `<span class="shq-pdf shq-pdf-sm">${icon('pdf', 18)}</span><div><a href="${esc(d.pdf_url)}" class="shq-link" target="_blank" rel="noopener">Generated quotation PDF</a><div class="shq-muted">No document uploaded for this revision</div></div><a class="shq-icon-btn" href="${esc(d.pdf_url)}" target="_blank" rel="noopener" aria-label="Open generated PDF">${icon('download', 18)}</a>`}</div>
      ${d.approval_status === 'pending' ? (d.can_decide ? `
        <h3 class="shq-h3"><label for="shqRemarks">Approval Remarks</label></h3>
        <textarea id="shqRemarks" rows="3" placeholder="Enter your remarks here..." maxlength="1000"></textarea>
        <div class="shq-err" id="shqDecErr" role="alert"></div>
        <div class="shq-decide"><button type="button" class="btn shq-reject" id="shqReject">Reject</button><button type="button" class="btn shq-approve" id="shqApprove" ${d.can_approve ? '' : `disabled title="${esc(d.decide_note || '')}"`}>Approve</button></div>
        ${d.can_approve ? '' : `<p class="shq-note">${esc(d.decide_note || 'You cannot approve this request as submitted.')} You can approve a lower discount, ask for clarification or escalate.</p>`}
        <details class="shq-more"><summary>More options</summary>
          <div class="shq-more-row"><label for="shqLower">Approve lower discount (%)</label><input type="number" id="shqLower" min="0" max="${esc(d.discount_pct)}" step="0.5"><button type="button" class="btn btn-ghost btn-sm" id="shqApproveLower">Approve lower</button></div>
          <div class="shq-more-row"><button type="button" class="btn btn-ghost btn-sm" id="shqClarify">Request clarification</button><button type="button" class="btn btn-ghost btn-sm" id="shqEscalate">Escalate</button></div>
        </details>`
        : d.can_recommend ? `
        <p class="shq-note">${esc(d.decide_note || 'Only the Super Admin gives the final approval.')}</p>
        <h3 class="shq-h3"><label for="shqRecRemarks">Your recommendation to the Super Admin</label></h3>
        <textarea id="shqRecRemarks" rows="3" placeholder="e.g. Repeat customer, competitor quoted lower; I suggest approving" maxlength="1000"></textarea>
        <div class="shq-err" id="shqRecErr" role="alert"></div>
        <div class="shq-decide"><button type="button" class="btn shq-reject" data-rec="reject">Recommend rejection</button><button type="button" class="btn btn-ghost" data-rec="note">Add a note</button><button type="button" class="btn shq-approve" data-rec="approve">Recommend approval</button></div>`
        : `<p class="shq-note">${esc(d.decide_note || 'This request is waiting for an authorised approver.')}</p>`)
        : (d.approval_reason ? `<h3 class="shq-h3">Reviewer remarks</h3><p class="shq-remarks">${esc(d.approval_reason)}</p>` : '')}`;
    panel.querySelectorAll('[data-dtab]').forEach((b) => b.addEventListener('click', () => { st.detailTab = b.dataset.dtab; renderPanel(detail); }));
    document.getElementById('shqPanelClose').onclick = () => { st.selected = null; highlight(); document.getElementById('shqPanel')?.classList.remove('shq-open'); renderPanel(null); };
    const decide = async (action, extra = {}) => {
      const err = document.getElementById('shqDecErr'); const reason = (document.getElementById('shqRemarks')?.value || '').trim();
      if (['rejected', 'clarification_requested'].includes(action) && !reason) { err.textContent = 'Enter remarks for the Sales Engineer before rejecting or asking for clarification.'; document.getElementById('shqRemarks').focus(); return; }
      panel.querySelectorAll('.shq-decide button, .shq-more button').forEach((b) => { b.disabled = true; });
      try {
        await api(`/quotations/${encodeURIComponent(d.id)}/discount-decision`, { method: 'POST', body: { action, reason: reason || undefined, ...extra } });
        if (typeof toast === 'function') toast({ approved: 'Quotation approved', rejected: 'Quotation rejected', approve_lower: 'Approved at a lower discount', clarification_requested: 'Clarification requested', escalated: 'Escalated' }[action] || 'Saved', 'ok');
        st.selected = null;
        await load(true);
      } catch (e) { err.textContent = e.message || 'Could not save the decision'; panel.querySelectorAll('.shq-decide button, .shq-more button').forEach((b) => { b.disabled = false; }); if (!d.can_approve) document.getElementById('shqApprove').disabled = true; }
    };
    // Recommendation (company approval policy, 10 Nov 2026): goes to the Super Admin; the request stays pending.
    panel.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', async () => {
      const err = document.getElementById('shqRecErr'); const remarks = (document.getElementById('shqRecRemarks')?.value || '').trim();
      if (remarks.length < 5) { err.textContent = 'Write your remarks for the Super Admin (at least a few words).'; document.getElementById('shqRecRemarks').focus(); return; }
      panel.querySelectorAll('[data-rec]').forEach((x) => { x.disabled = true; });
      try {
        await api('/approvals/recommend', { method: 'POST', body: { type: 'quotation', id: d.id, recommendation: b.dataset.rec, remarks } });
        if (typeof toast === 'function') toast('Recommendation sent to the Super Admin', 'ok');
        document.getElementById('shqRecRemarks').value = ''; err.textContent = 'Sent. The Super Admin gives the final decision.';
      } catch (e) { err.textContent = e.message || 'Could not send the recommendation'; }
      panel.querySelectorAll('[data-rec]').forEach((x) => { x.disabled = false; });
    }));
    // 4 Dec 2026: view / edit the quotation and send the revision back (quote-revise-ui.js).
    const review = (edit) => { if (typeof window.tpQuoteReview === 'function') window.tpQuoteReview(d.id, { edit, onDone: () => { st.selected = d.id; load(true); }, reloadAll: false }); };
    document.getElementById('shqViewQ')?.addEventListener('click', () => review(false));
    document.getElementById('shqReviseQ')?.addEventListener('click', () => review(true));
    document.getElementById('shqReject')?.addEventListener('click', () => decide('rejected'));
    document.getElementById('shqApprove')?.addEventListener('click', () => decide('approved'));
    document.getElementById('shqClarify')?.addEventListener('click', () => decide('clarification_requested'));
    document.getElementById('shqEscalate')?.addEventListener('click', () => decide('escalated'));
    document.getElementById('shqApproveLower')?.addEventListener('click', () => { const v = Number(document.getElementById('shqLower').value); if (!(v >= 0) || v >= d.discount_pct) { document.getElementById('shqDecErr').textContent = `Enter a discount below the requested ${d.discount_pct}%.`; return; } decide('approve_lower', { approved_discount_pct: v }); });
  }

  function renderBottom() {
    const d = last;
    document.getElementById('shqBottom').innerHTML = `
      <section class="card shq-flow" aria-labelledby="shqFlowT"><h2 id="shqFlowT">Quotation Approval Workflow</h2>
        <ol class="shq-steps">
          <li class="shq-step shq-step-1"><div class="shq-step-h"><span class="shq-step-n">1</span>Sales Engineer creates quotation</div><ul><li>Select products</li><li>Apply discount (within limit)</li><li>Upload quotation document</li></ul></li>
          <li class="shq-step shq-step-2"><div class="shq-step-h"><span class="shq-step-n">2</span>Discount exceeds SE limit</div><ul><li>Submitted for approval</li><li>Approver set by the configured discount policy</li></ul></li>
          <li class="shq-step shq-step-3"><div class="shq-step-h"><span class="shq-step-n">3</span>Approver reviews (as configured)</div><ul><li>View quotation details</li><li>View document</li><li>Approve or Reject</li><li>Add remarks</li></ul></li>
          <li class="shq-step shq-step-4"><div class="shq-step-h"><span class="shq-step-n">4</span>Status update</div><ul><li>Approved → SE can send quotation to customer</li><li>Rejected → SE sees remarks and can revise</li><li>Status and remarks reflected automatically in SE panel</li></ul></li>
        </ol></section>
      <section class="card shq-se" aria-labelledby="shqSeT"><h2 id="shqSeT">Sales Engineer View (My Quotations)</h2>
        ${d.sales_engineer_view.length ? `<div class="shq-table-wrap"><table class="shq-table shq-compact"><thead><tr><th scope="col">QT No</th><th scope="col">Customer</th><th scope="col">Value</th><th scope="col">Discount</th><th scope="col">Approval</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>
          ${d.sales_engineer_view.map((x) => `<tr><td class="shq-mono">${esc(x.id)}</td><th scope="row">${esc(x.customer)}</th><td>${esc(inr(x.value))}</td><td>${esc(x.discount_pct)}%</td><td title="${esc(x.approval_label)}">${pill(String(x.approval_label || '').replace(/\s*\(.*\)$/, ''), apprCls(x.approval_status))}${x.approval_status === 'rejected' && x.approval_reason ? `<div class="shq-remark-sm">Remarks: ${esc(x.approval_reason)}</div>` : ''}</td><td><button type="button" class="shq-btn-view" data-open="${esc(x.id)}">View</button></td></tr>`).join('')}
          </tbody></table></div>` : '<div class="shq-empty">No quotations with an approval decision yet.</div>'}</section>
      <section class="card shq-notes" aria-labelledby="shqNoteT"><h2 id="shqNoteT">Notifications to Sales Engineer</h2>
        ${d.notifications.length ? `<ul class="shq-note-list">${d.notifications.map((n) => `<li class="shq-n-${n.kind}"><span class="shq-n-ic">${icon(n.kind === 'rejected' ? 'x' : 'check', 22)}</span><div><b>${esc(n.kind === 'rejected' ? 'Quotation Rejected' : 'Quotation Approved')}</b><p>${esc(n.message || n.title)}</p><span class="shq-muted">To ${esc(n.to)} · ${esc(fmtTime(n.at))}</span></div></li>`).join('')}</ul>` : '<div class="shq-empty">No approval notifications sent yet.</div>'}</section>`;
    document.querySelectorAll('#shqBottom [data-open]').forEach((b) => b.addEventListener('click', () => select(b.dataset.open)));
  }

  /* ---------------------------------------------------------------- activation */
  function activate() {
    const view = document.getElementById('view-quotations'); if (!view) return;
    if (!isStateHead()) { document.getElementById('shqRoot')?.remove(); view.classList.remove('shq-on'); return; }
    const r = root(); shell(r); load(!last);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const p = document.getElementById('shqPanel'); if (p && p.classList.contains('shq-open')) { p.classList.remove('shq-open'); } } });
  function watch() {
    const view = document.getElementById('view-quotations'); if (!view || view.dataset.shqWatch) return;
    view.dataset.shqWatch = '1';
    // React only when the view becomes active (our own class changes must not re-trigger a load).
    let wasActive = view.classList.contains('active');
    new MutationObserver(() => { const now = view.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (view.classList.contains('active')) activate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.shqReload = () => load(true);
})();
