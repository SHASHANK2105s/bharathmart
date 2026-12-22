/* Purchase / Stores panel (spec 2.13, 24 Oct 2026; Phase 2, 3 Dec 2026: 13 dashboard cards with filters, Material requests
 * review / issue, stock control (approved adjustments, transfers, stock counts, goods receipt issues), reports with export,
 * GRN damaged / batch / inspection, PO tax and terms, restricted vendor financial fields, documents). Takes over the Spare Parts view for the Purchase / Stores team:
 * work tiles (Shortages, Low stock, To issue, PRs to approve, POs to approve, Open POs, Late deliveries, Vendors) and
 * five tabs: Requirements (production BOM shortages, low stock, service spare requests), Purchase requests, Purchase
 * orders (approval, sent, goods receipt), Stock & issues (item master, movements, adjust, issue to jobs) and Vendors.
 * Data: /api/purchase-panel. Uses the Production panel styles (prod.css). Customer prices and order values are never
 * shown; supplier prices only to Purchase and Super Admin. Other roles see no change. Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isPurchase = () => { const u = me(); return !!u && u.tier === 'purchase_stores'; };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  const inr = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtWhen = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const P = {
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
    out: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  const TILES = [
    ['shortages', 'Shortages', 'alert', 'red', 'BOM lines not yet requested', 'requirements'],
    ['low_stock', 'Low stock', 'box', 'amber', 'at or below reorder level', 'requirements'],
    ['to_issue', 'To issue', 'out', 'teal', 'approved requests and received BOM', 'stock'],
    ['prs_to_approve', 'PRs to approve', 'check', 'blue', 'raised by someone else', 'requests:submitted'],
    ['pos_to_approve', 'POs to approve', 'file', 'purple', 'raised by someone else', 'orders:submitted'],
    ['open_pos', 'Open POs', 'truck', 'slate', 'approved, sent or part received', 'orders:open'],
    ['late', 'Late deliveries', 'clock', 'amber', 'past the expected date', 'orders:late'],
    ['vendors', 'Vendors', 'users', 'green', 'active suppliers', 'vendors'],
  ];
  const TABS = [['overview', 'Overview'], ['mrs', 'Material requests'], ['requirements', 'Requirements'], ['requests', 'Purchase requests'], ['orders', 'Purchase orders'], ['stock', 'Stock & issues'], ['control', 'Stock control'], ['vendors', 'Vendors'], ['reports', 'Reports']];
  const PR_ST = { draft: ['Draft', 'slate'], submitted: ['Awaiting approval', 'purple'], approved: ['Approved', 'green'], rejected: ['Rejected', 'late'], ordered: ['PO raised', 'blue'], cancelled: ['Cancelled', 'slate'] };
  const PO_ST = { draft: ['Draft', 'slate'], submitted: ['Awaiting approval', 'purple'], approved: ['Approved', 'green'], rejected: ['Rejected', 'late'], sent: ['Sent to supplier', 'blue'], partly_received: ['Part received', 'amber'], received: ['Received', 'green'], cancelled: ['Cancelled', 'slate'] };
  const MAT = { required: ['Required', 'amber'], short: ['Short', 'late'], ordered: ['Ordered', 'blue'], received: ['Received', 'green'], available: ['Available', 'green'], issued: ['Issued', 'green'] };
  const pill = (map, k) => { const [l, t] = map[k] || [k, 'slate']; return `<span class="prod-pill prod-p-${t}">${esc(l)}</span>`; };

  let st = { tab: 'overview', prFilter: 'open', poFilter: 'open', search: '', part: null, poForm: null, receiveFor: null, full: false, card: null, f: {}, mrStatus: 'awaiting_review', mrId: null, report: 'stock', rf: {}, vendorId: null };
  let sum = null; let data = null; let dash = null; let busy = false;

  const view = () => document.getElementById('view-spares');
  function root() {
    const v = view(); if (!v) return null;
    let r = document.getElementById('purRoot');
    if (!r) { r = document.createElement('div'); r.id = 'purRoot'; r.className = 'prod-root pur-root'; v.insertBefore(r, v.firstChild); }
    return r;
  }
  function setFull(full) {
    st.full = full; const v = view(); if (!v) return;
    v.classList.toggle('pur-on', !full);
    let back = document.getElementById('purBackBar');
    if (full && !back) {
      back = document.createElement('div'); back.id = 'purBackBar'; back.className = 'prod-back';
      back.innerHTML = '<button type="button" class="btn btn-primary btn-sm" id="purBackBtn">Back to Purchase / Stores panel</button><span class="prod-muted">Spare-part requests screen</span>';
      v.insertBefore(back, v.firstChild); document.getElementById('purBackBtn').onclick = () => { setFull(false); load(); };
    }
    if (back) back.hidden = !full;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1>Purchase &amp; Stores</h1><p class="prod-sub">Material requirements, purchase requests and orders, goods receipt, stock and vendors. Customer prices and order values are not shown here.</p></div>
        <div class="prod-head-ctl"><button type="button" class="btn btn-ghost prod-btn" id="purFull">${icon('file', 16)} Spare-part requests screen</button></div></header>
      <div id="purStatus" role="status" aria-live="polite"></div>
      <div class="prod-kpis" id="purKpis" aria-label="Work queues"></div>
      <div class="prod-tabs" role="tablist" aria-label="Purchase and stores sections" id="purTabs"></div>
      <section class="card prod-pane" id="purPane" role="tabpanel"></section>`;
    document.getElementById('purFull').onclick = () => setFull(true);
  }
  function msg(t, tone) { const el = document.getElementById('purStatus'); if (!el) return; el.className = t ? `prod-status prod-status-${tone || 'info'}` : ''; el.textContent = t || ''; }
  const err = (t) => { const e = document.getElementById('purErr'); if (e) e.textContent = t || ''; else msg(t, 'error'); };

  async function load() {
    if (busy) return; busy = true;
    if (!sum) document.getElementById('purKpis').innerHTML = '<div class="prod-kpi prod-skel"></div>'.repeat(13);
    try {
      const [s, ds, d] = await Promise.all([api('/purchase-panel'), api(`/purchase-panel/dashboard?${qs({ card: st.card || '', ...st.f })}`), sectionData()]);
      sum = s; dash = ds; data = d; msg(''); render();
    } catch (e) { msg(e.status === 403 ? 'You do not have access to the Purchase / Stores panel.' : `Could not load the panel: ${e.message || 'error'}.`, 'error'); }
    finally { busy = false; }
  }
  function sectionUrl() {
    if (st.tab === 'requests') return `/purchase-panel/requests?status=${encodeURIComponent(st.prFilter)}`;
    if (st.tab === 'orders') return `/purchase-panel/orders?status=${encodeURIComponent(st.poFilter)}`;
    if (st.tab === 'stock') return `/purchase-panel/stock${st.search ? `?search=${encodeURIComponent(st.search)}` : ''}`;
    if (st.tab === 'vendors') return '/purchase-panel/vendors';
    return '/purchase-panel/requirements';
  }
  function go(target) {
    const [tab, filter] = target.split(':'); st.tab = tab;
    if (tab === 'card') { st.tab = 'overview'; st.card = st.card === filter ? null : filter; }
    if (tab === 'requests' && filter) st.prFilter = filter;
    if (tab === 'orders' && filter) st.poFilter = filter;
    st.poForm = null; st.receiveFor = null; load();
  }
  async function act(path, body, okText, method) {
    err('');
    try { const out = await api(path, { method: method || 'POST', body: body || {} }); if (okText && typeof toast === 'function') toast(okText, 'ok'); await load(); return out; }
    catch (e) { err(e.message || 'Could not save.'); return null; }
  }

  function render() {
    // 3 Dec 2026 (spec 2.13): the 13 dashboard cards (Pending vendor bills only with the vendor financial right).
    const kp = document.getElementById('purKpis'); kp.classList.add('pur-kpis-13'); kp.innerHTML = cardsHtml();
    document.querySelectorAll('#purKpis [data-card]').forEach((b) => b.addEventListener('click', () => go(`card:${b.dataset.card}`)));
    document.getElementById('purTabs').innerHTML = TABS.map(([key, label]) => `<button type="button" role="tab" id="purTab-${key}" aria-selected="${st.tab === key}" aria-controls="purPane" class="prod-tab ${st.tab === key ? 'on' : ''}" data-tab="${key}">${esc(label)}</button>`).join('');
    document.querySelectorAll('#purTabs [data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
    const pane = document.getElementById('purPane'); pane.setAttribute('aria-labelledby', `purTab-${st.tab}`);
    pane.innerHTML = (st.tab === 'overview' ? overviewPane() : st.tab === 'mrs' ? mrsPane() : st.tab === 'control' ? controlPane() : st.tab === 'reports' ? reportsPane() : st.tab === 'requests' ? requestsPane() : st.tab === 'orders' ? ordersPane() : st.tab === 'stock' ? stockPane() : st.tab === 'vendors' ? vendorsPane() : reqPane()) + '<div class="prod-err" id="purErr" role="alert"></div>';
    wire(); wire2(pane);
  }
  const ro = () => (sum.can_edit ? '' : '<p class="prod-muted">You can view purchasing but not change it.</p>');
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows, cls) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat ${cls || ''}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

  /* -------------------------------------------------------------- requirements */
  function reqPane() {
    const d = data; const edit = sum.can_edit;
    const bomOpen = d.bom.filter((m) => !m.pr && m.status !== 'ordered');
    return `${ro()}<h3>${icon('alert', 16)} Production BOM shortages <span class="prod-count">${num(d.bom.length)}</span></h3>
      ${d.bom.length ? table(['', 'Job', 'Item', 'Qty', 'Needed by', 'Status', 'Purchase request'], d.bom.map((m) => `<tr>
        <td>${edit && !m.pr && m.status !== 'ordered' ? `<input type="checkbox" class="pur-bom" value="${m.id}" aria-label="Select ${esc(m.description)}">` : ''}</td>
        <th scope="row">${esc(m.customer)}<div class="prod-muted">${esc(m.order_id)} · ${esc(m.machine || '')}</div></th>
        <td class="prod-wrap">${esc(m.description)}${m.item_code ? `<div class="prod-muted">${esc(m.item_code)}</div>` : ''}</td><td class="prod-nowrap">${esc(num(m.qty))} ${esc(m.unit || '')}</td>
        <td class="prod-nowrap">${esc(fmtDay(m.needed_by))}</td><td>${pill(MAT, m.status)}${m.notes ? `<div class="prod-muted">${esc(m.notes)}</div>` : ''}</td>
        <td>${m.pr ? `<button type="button" class="prod-link" data-goto="requests:all">${esc(m.pr.id)}</button> ${pill(PR_ST, m.pr.status)}` : '<span class="prod-muted">None yet</span>'}</td></tr>`)) : '<div class="prod-empty">No production shortages.</div>'}
      ${edit && bomOpen.length ? `<div class="prod-inline"><button type="button" class="btn btn-primary prod-btn-primary" id="purBomPr">Raise purchase request for selected</button><span class="prod-muted">It goes to another approver; Production sees "Ordered" once the PO is sent.</span></div>` : ''}
      <h3>${icon('box', 16)} Low stock <span class="prod-count">${num(d.low_stock.length)}</span></h3>
      ${d.low_stock.length ? table(['', 'Item', 'In stock', 'Reorder level', 'On order', 'Quantity to request'], d.low_stock.map((p) => {
        const suggest = Math.max(0, p.reorder_level - p.stock_qty - p.on_order);
        return `<tr><td>${edit ? `<input type="checkbox" class="pur-low" value="${esc(p.id)}" aria-label="Select ${esc(p.name)}">` : ''}</td><th scope="row">${esc(p.name)}<div class="prod-muted">${esc(p.sku || p.id)}</div></th>
          <td class="prod-nowrap"><b class="prod-bad">${num(p.stock_qty)}</b> ${esc(p.unit || '')}</td><td>${num(p.reorder_level)}</td><td>${num(p.on_order)}</td>
          <td>${edit ? `<input type="number" min="1" step="1" class="prod-stage-in pur-low-qty" data-part="${esc(p.id)}" value="${suggest || ''}" aria-label="Quantity of ${esc(p.name)}" style="max-width:110px">` : ''}${suggest ? '<div class="prod-muted">to reach the reorder level</div>' : ''}</td></tr>`;
      })) : '<div class="prod-empty">No item is at or below its reorder level.</div>'}
      ${edit && d.low_stock.length ? '<div class="prod-inline"><button type="button" class="btn btn-primary prod-btn-primary" id="purLowPr">Raise purchase request for selected</button></div>' : ''}
      <h3>${icon('out', 16)} Spare-part requests from service <span class="prod-count">${num(d.spare_requests.length)}</span></h3>
      ${d.spare_requests.length ? table(['Request', 'Part', 'Qty', 'In stock', 'Requested by', 'Status', ''], d.spare_requests.map((r) => `<tr><th scope="row">${esc(r.id)}<div class="prod-muted">${esc(fmtDay(r.created_at))}</div></th>
        <td class="prod-wrap">${esc(r.part_name || r.part_id)}<div class="prod-muted">${esc(r.sku || '')}</div></td><td>${num(r.qty)}</td><td class="${r.in_stock < r.qty ? 'prod-bad' : ''}">${num(r.in_stock)}</td>
        <td>${esc(r.requested_by || '—')}</td><td>${r.status === 'approved' ? '<span class="prod-pill prod-p-green">Approved</span>' : '<span class="prod-pill prod-p-slate">Awaiting service approval</span>'}</td>
        <td class="prod-nowrap">${edit && r.can_issue ? `<button type="button" class="prod-act prod-act-ok" data-issue-sr="${esc(r.id)}">Issue</button>` : edit && r.status === 'approved' ? `<button type="button" class="prod-act" data-sr-pr="${esc(r.id)}" data-part="${esc(r.part_id)}" data-qty="${r.qty - r.in_stock}">Raise PR</button>` : ''}</td></tr>`)) : '<div class="prod-empty">No open spare-part requests.</div>'}`;
  }

  /* -------------------------------------------------------------- purchase requests */
  function filters(cur, list, attr) { return `<div class="prod-chips" role="group" aria-label="Filter">${list.map(([k, l]) => `<button type="button" class="prod-chip ${cur === k ? 'prod-chip-on' : ''}" ${attr}="${k}" aria-pressed="${cur === k}">${esc(l)}</button>`).join('')}</div>`; }
  function requestsPane() {
    const d = data; const edit = sum.can_edit;
    return `${ro()}${filters(st.prFilter, [['open', 'Open'], ['submitted', 'Awaiting approval'], ['approved', 'Approved'], ['all', 'All']], 'data-prf')}
      ${d.items.length ? `<ul class="prod-recs">${d.items.map((r) => prCard(r)).join('')}</ul>` : '<div class="prod-empty">No purchase requests here.</div>'}
      ${edit ? `<h3>New purchase request</h3><form id="purPrForm" class="prod-form">
        ${[0, 1, 2].map((i) => `${field(i ? '' : 'Item (stock item or description)', `<input type="text" id="purL${i}d" maxlength="300" list="purParts" placeholder="${i ? 'Another item (optional)' : 'For example Servo drive 1 kW'}">`, 'pur-f-item')}${field(i ? '' : 'Quantity', `<input type="number" id="purL${i}q" min="0" step="any">`, 'pur-f-qty')}${field(i ? '' : 'Unit', `<input type="text" id="purL${i}u" maxlength="20" placeholder="nos">`, 'pur-f-qty')}${sum.can_see_prices ? field(i ? '' : 'Estimated price / unit', `<input type="number" min="0" step="any" id="purL${i}p">`, 'pur-f-qty') : ''}`).join('')}
        ${field('Needed by', '<input type="date" id="purPrNeed">')}${field('Reason', '<input type="text" id="purPrWhy" maxlength="1000">', 'prod-f-wide')}
        <label class="prod-check"><input type="checkbox" id="purPrSubmit" checked> Submit for approval now</label>
        <button type="submit" class="btn btn-primary prod-btn-primary">Save purchase request</button></form>
        <datalist id="purParts">${(st.parts || []).map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>` : ''}`;
  }
  function linesTable(lines, withPrice) {
    const est = lines.some((l) => l.est_price != null);
    return table(['Item', 'Qty', ...(withPrice ? ['Supplier price'] : []), ...(est ? ['Estimated price'] : [])], lines.map((l) => `<tr><th scope="row">${esc(l.description)}${l.item_code ? `<div class="prod-muted">${esc(l.item_code)}</div>` : ''}</th><td class="prod-nowrap">${num(l.qty)} ${esc(l.unit || '')}</td>${withPrice ? `<td class="prod-nowrap">${l.unit_price != null ? inr(l.unit_price) : '<span class="prod-muted">Not entered</span>'}</td>` : ''}${est ? `<td class="prod-nowrap">${l.est_price != null ? inr(l.est_price) : '—'}</td>` : ''}</tr>`));
  }
  function prCard(r) {
    const edit = sum.can_edit; const mine = Number(r.requested_by_id) === Number((me() || {}).id);
    const poForm = st.poForm === r.id;
    return `<li class="${r.status === 'submitted' ? 'prod-open' : ''}" data-pr="${esc(r.id)}"><div class="prod-rec-h"><b>${esc(r.id)}</b>${pill(PR_ST, r.status)}<span class="prod-pill prod-p-slate">${esc(r.source_label)}</span>
        <span class="prod-muted">by ${esc(r.requested_by || '—')} · ${esc(fmtDay(r.requested_at))}${r.needed_by ? ` · needed by ${esc(fmtDay(r.needed_by))}` : ''}${r.order_id ? ` · job ${esc(r.order_id)}` : ''}</span></div>
      ${r.reason ? `<p>${esc(r.reason)}</p>` : ''}${r.mr_id ? `<p class="prod-muted">For Material Request ${esc(r.mr_id)}</p>` : ''}${linesTable(r.lines, false)}
      ${r.decided_by ? `<p class="prod-muted">${r.status === 'rejected' ? 'Rejected' : 'Approved'} by ${esc(r.decided_by)} on ${esc(fmtDay(r.decided_at))}${r.decision_note ? `: ${esc(r.decision_note)}` : ''}</p>` : r.status === 'cancelled' && r.decision_note ? `<p class="prod-muted">Cancelled: ${esc(r.decision_note)}</p>` : ''}
      ${r.po ? `<p class="prod-muted">Purchase order ${esc(r.po.id)} (${esc((PO_ST[r.po.status] || [r.po.status])[0])})</p>` : ''}
      <div class="prod-inline">
        ${edit && r.status === 'draft' && mine ? `<button type="button" class="prod-act prod-act-ok" data-pr-submit="${esc(r.id)}">Submit for approval</button>` : ''}
        ${r.can_decide ? `<input type="text" id="purPrNote-${esc(r.id)}" placeholder="Decision note (needed to reject)" aria-label="Decision note" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-pr-dec="${esc(r.id)}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-pr-dec="${esc(r.id)}" data-d="reject">Reject</button>`
          : r.status === 'submitted' ? `<span class="prod-muted">${mine ? 'Waiting for another approver.' : 'Waiting for an approver.'}</span>` : ''}
        ${edit && r.status === 'approved' && !r.po ? `<button type="button" class="btn btn-primary prod-btn-primary" data-po-new="${esc(r.id)}">Raise purchase order</button>` : ''}
        ${edit && ['draft', 'submitted', 'approved'].includes(r.status) && !r.po ? `<button type="button" class="prod-act prod-act-bad" data-pr-cancel="${esc(r.id)}">Cancel</button>` : ''}
      </div>
      ${poForm ? poFormHtml(r) : ''}</li>`;
  }
  function poFormHtml(r) {
    const price = sum.can_see_prices; const vendors = st.vendors || [];
    return `<form class="prod-form pur-poform" id="purPoForm" data-pr="${esc(r.id)}"><h3 class="prod-f-wide">Purchase order from ${esc(r.id)}</h3>
      ${field('Vendor', `<select id="purPoVendor"><option value="">Choose a vendor</option>${vendors.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select>`)}
      ${field('Expected delivery', '<input type="date" id="purPoDate">')}
      ${r.lines.map((l) => `${field(esc(l.description), `<input type="number" min="0" step="any" id="purPoQ-${l.id}" value="${esc(l.qty)}" aria-label="Order quantity for ${esc(l.description)}">`, 'pur-f-item')}${price ? field('Supplier price per unit (optional)', `<input type="number" min="0" step="any" id="purPoP-${l.id}" aria-label="Supplier price for ${esc(l.description)}">`, 'pur-f-qty') : ''}${price ? field('Tax %', `<input type="number" min="0" max="100" step="any" id="purPoT-${l.id}" value="18" aria-label="Tax percent for ${esc(l.description)}">`, 'pur-f-qty') : ''}`).join('')}
      ${field('Terms (delivery, packing, warranty)', '<input type="text" id="purPoTerms" maxlength="1000">', 'prod-f-wide')}
      ${dash && dash.can_see_financials ? field('Payment terms (blank = the vendor terms)', '<input type="text" id="purPoPay" maxlength="300">', 'prod-f-wide') : ''}
      ${field('Notes to the supplier', '<input type="text" id="purPoNotes" maxlength="1000">', 'prod-f-wide')}
      <label class="prod-check"><input type="checkbox" id="purPoSubmit" checked> Submit for approval now</label>
      <button type="submit" class="btn btn-primary prod-btn-primary">Save purchase order</button>
      ${vendors.length ? '' : '<p class="prod-warn prod-f-wide">Add a vendor first (Vendors tab).</p>'}</form>`;
  }

  /* -------------------------------------------------------------- purchase orders */
  function ordersPane() {
    const d = data;
    return `${ro()}${filters(st.poFilter, [['open', 'Open'], ['submitted', 'Awaiting approval'], ['sent', 'Sent'], ['late', 'Late'], ['all', 'All']], 'data-pof')}
      ${d.items.length ? `<ul class="prod-recs">${d.items.map(poCard).join('')}</ul>` : '<div class="prod-empty">No purchase orders here. Raise one from an approved purchase request.</div>'}`;
  }
  function poCard(p) {
    const edit = sum.can_edit; const price = sum.can_see_prices; const mine = Number(p.created_by_id) === Number((me() || {}).id);
    const rec = st.receiveFor === p.id;
    return `<li class="${p.status === 'submitted' || p.late ? 'prod-open' : ''}" data-po="${esc(p.id)}"><div class="prod-rec-h"><b>${esc(p.id)}</b>${pill(PO_ST, p.status)}${p.late ? '<span class="prod-pill prod-p-late">Late</span>' : ''}
        <span class="prod-muted">${esc(p.vendor_name || p.vendor_id)}${p.vendor_phone ? ` · ${esc(p.vendor_phone)}` : ''} · from ${esc(p.pr_id || '—')} · by ${esc(p.created_by || '—')} · expected ${esc(fmtDay(p.expected_date))}</span></div>
      ${table(['Item', 'Ordered', 'Received', 'Due', ...(price ? ['Supplier price'] : [])], p.lines.map((l) => `<tr><th scope="row">${esc(l.description)}${l.item_code ? `<div class="prod-muted">${esc(l.item_code)}</div>` : ''}</th><td class="prod-nowrap">${num(l.qty)} ${esc(l.unit || '')}</td><td>${num(l.received_qty)}${num(l.received_qty) !== num(l.accepted_qty) ? ` <span class="prod-muted">(${num(l.accepted_qty)} accepted)</span>` : ''}</td><td>${l.pending ? `<b>${num(l.pending)}</b>` : '<span class="prod-muted">0</span>'}</td>${price ? `<td class="prod-nowrap">${l.unit_price != null ? inr(l.unit_price) : '<span class="prod-muted">—</span>'}</td>` : ''}</tr>`))}
      ${price && p.value ? `<p class="prod-muted">Order value at supplier prices: <b>${inr(p.value)}</b>${p.value_with_tax && p.value_with_tax !== p.value ? ` · with tax <b>${inr(p.value_with_tax)}</b>` : ''}</p>` : ''}${p.terms ? `<p class="prod-muted">Terms: ${esc(p.terms)}</p>` : ''}${p.payment_terms ? `<p class="prod-muted">Payment terms: ${esc(p.payment_terms)}</p>` : ''}${p.notes ? `<p class="prod-muted">Notes: ${esc(p.notes)}</p>` : ''}
      ${p.decided_by ? `<p class="prod-muted">${p.status === 'rejected' ? 'Rejected' : 'Approved'} by ${esc(p.decided_by)} on ${esc(fmtDay(p.decided_at))}${p.decision_note ? `: ${esc(p.decision_note)}` : ''}</p>` : ''}
      ${p.receipts.length ? `<p class="prod-muted">Goods received: ${p.receipts.map((g) => `${esc(g.id)} on ${esc(fmtWhen(g.received_at))}${g.reference && !/^key:/.test(g.reference) ? ` (${esc(g.reference)})` : ''} by ${esc(g.received_by || '—')}${g.inspection_status === 'pending' ? ' <span class="prod-pill prod-p-amber">Waiting for inspection</span>' : ''}${g.bill_no ? ` · bill ${esc(g.bill_no)}` : ''}`).join('; ')}</p>` : ''}
      ${p.receipts.filter((g) => g.inspection_status === 'pending').map((g) => grnInspectHtml(p, g)).join('')}
      ${dash && dash.can_see_financials ? p.receipts.filter((g) => !g.bill_no && g.inspection_status !== 'pending').map((g) => `<div class="prod-inline pur-bill"><span class="prod-muted">Vendor bill for ${esc(g.id)}:</span><input type="text" id="blN-${esc(g.id)}" placeholder="Bill number" maxlength="60" aria-label="Bill number"><input type="date" id="blD-${esc(g.id)}" aria-label="Bill date"><input type="number" min="0" step="any" id="blA-${esc(g.id)}" placeholder="Amount" aria-label="Bill amount"><button type="button" class="prod-act" data-bill="${esc(g.id)}">Record bill</button></div>`).join('') : ''}
      ${(p.documents || []).length ? `<p class="prod-muted">Documents: ${p.documents.map((d) => `<a href="/api/purchase-panel/documents/${d.id}" target="_blank" rel="noopener">${esc(d.title || d.original_name)}</a>`).join(' · ')}</p>` : ''}
      ${edit ? `<div class="prod-inline"><input type="file" id="docF-${esc(p.id)}" aria-label="Attach a document to ${esc(p.id)}" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,.csv"><button type="button" class="prod-act" data-doc-up="po:${esc(p.id)}">Attach</button></div>` : ''}
      <div class="prod-inline">
        ${edit && p.status === 'draft' ? `<button type="button" class="prod-act prod-act-ok" data-po-submit="${esc(p.id)}">Submit for approval</button>` : ''}
        ${p.can_decide ? `<input type="text" id="purPoNote-${esc(p.id)}" placeholder="Decision note (needed to reject)" aria-label="Decision note" maxlength="1000"><button type="button" class="prod-act prod-act-ok" data-po-dec="${esc(p.id)}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-po-dec="${esc(p.id)}" data-d="reject">Reject</button>`
          : p.status === 'submitted' ? `<span class="prod-muted">${mine ? 'Waiting for another approver.' : 'Waiting for an approver.'}</span>` : ''}
        ${edit && p.status === 'approved' ? `<button type="button" class="btn btn-primary prod-btn-primary" data-po-sent="${esc(p.id)}">${icon('truck', 16)} Mark sent to supplier</button>` : ''}
        ${edit && ['sent', 'partly_received'].includes(p.status) && !rec ? `<button type="button" class="btn btn-primary prod-btn-primary" data-po-recv="${esc(p.id)}">Record goods received</button>` : ''}
        ${edit && ['draft', 'submitted', 'approved', 'sent'].includes(p.status) && !p.receipts.length ? `<button type="button" class="prod-act prod-act-bad" data-po-cancel="${esc(p.id)}">Cancel</button>` : ''}
      </div>
      ${rec ? `<form class="prod-form" id="purGrnForm" data-po="${esc(p.id)}"><h3 class="prod-f-wide">Goods receipt for ${esc(p.id)}</h3>
        ${field('Challan / invoice number', '<input type="text" id="purGrnRef" maxlength="80">')}
        ${p.lines.filter((l) => l.pending > 0).map((l) => `${field(`${esc(l.description)}: received (due ${num(l.pending)})`, `<input type="number" min="0" step="1" max="${l.pending}" id="purR-${l.id}" value="${l.pending}">`, 'pur-f-item')}${field('On delivery note', `<input type="number" min="0" step="1" id="purV-${l.id}" placeholder="same">`, 'pur-f-qty')}${field('Accepted', `<input type="number" min="0" step="1" id="purA-${l.id}" placeholder="all good">`, 'pur-f-qty')}${field('Damaged', `<input type="number" min="0" step="1" id="purD-${l.id}" placeholder="0">`, 'pur-f-qty')}${field('Batch / serial', `<input type="text" id="purB-${l.id}" maxlength="60">`, 'pur-f-qty')}${field('Store', `<select id="purS-${l.id}">${opt(locs(), '', 'Item store')}</select>`, 'pur-f-qty')}${field('Remarks (needed if any not accepted)', `<input type="text" id="purM-${l.id}" maxlength="300">`, 'pur-f-item')}`).join('')}
        <label class="prod-check prod-f-wide"><input type="checkbox" id="purGrnLater"> Inspect later (goods are recorded but enter stock only after inspection)</label>
        ${field('Notes', '<input type="text" id="purGrnNotes" maxlength="500">', 'prod-f-wide')}
        <button type="submit" class="btn btn-primary prod-btn-primary">Save goods receipt</button><button type="button" class="btn btn-ghost prod-btn" id="purGrnCancel">Close</button></form>` : ''}</li>`;
  }

  function grnInspectHtml(p, g) {
    const pend = (g.lines || []).filter((l) => l.status === 'pending_inspection');
    if (!pend.length || !sum.can_edit) return '';
    const desc = (id) => (p.lines.find((l) => l.id === id) || {}).description || '';
    return `<div class="prod-sub-card"><b>Inspect ${esc(g.id)}</b>${table(['Item', 'Received', 'Accepted', 'Damaged', 'Remarks'], pend.map((l) => `<tr><th scope="row">${esc(desc(l.po_line_id))}</th><td>${num(l.received)}</td><td><input type="number" min="0" step="1" max="${l.received}" id="giA-${l.id}" value="${l.received}" aria-label="Accepted" style="max-width:80px"></td><td><input type="number" min="0" step="1" id="giD-${l.id}" value="0" aria-label="Damaged" style="max-width:80px"></td><td><input type="text" id="giM-${l.id}" maxlength="300" aria-label="Remarks"></td></tr>`))}
      <button type="button" class="prod-act prod-act-ok" data-grn-insp="${esc(g.id)}" data-lines="${pend.map((l) => l.id).join(',')}">Save inspection</button></div>`;
  }

  /* -------------------------------------------------------------- stock & issues */
  function stockPane() {
    const d = data; const edit = sum.can_edit;
    const sel = st.part && st.part.part;
    return `${ro()}<form class="prod-filters pur-search" id="purStockSearch" role="search"><label class="prod-search">${icon('search', 16)}<input type="search" id="purStockQ" placeholder="Search item code or name..." value="${esc(st.search)}" aria-label="Search stock"></label><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Search</button></form>
      ${d.items.length ? table(['Item code', 'Item', 'Category / store', 'In stock', 'Reserved', 'Available', 'Reorder level', 'On order', 'Last movement', ''], d.items.map((p) => `<tr class="${sel && sel.id === p.id ? 'pur-sel' : ''}"><td>${esc(p.sku || p.id)}</td><th scope="row" class="prod-wrap">${esc(p.name)}${p.machine_compat ? `<div class="prod-muted">Fits ${esc(p.machine_compat)}</div>` : ''}</th>
        <td class="prod-wrap">${esc(p.category || '—')}<div class="prod-muted">${esc(p.location || locs()[0])}</div></td>
        <td class="prod-nowrap"><b class="${p.low || p.out ? 'prod-bad' : ''}">${num(p.stock_qty)}</b> ${esc(p.unit || '')}${p.out ? ' <span class="prod-pill prod-p-late">Out</span>' : p.low ? ' <span class="prod-pill prod-p-late">Low</span>' : ''}</td><td>${num(p.reserved)}</td><td>${num(p.available)}</td><td>${num(p.reorder_level)}</td><td>${num(p.on_order)}</td>
        <td class="prod-nowrap">${esc(fmtDay(p.last_movement))}</td><td><button type="button" class="prod-act" data-part-open="${esc(p.id)}">Movements</button></td></tr>`)) : '<div class="prod-empty">No stock items match.</div>'}
      ${sel ? `<h3>Movements: ${esc(sel.name)} (${esc(sel.sku || sel.id)}) · in stock ${num(sel.stock_qty)} ${esc(sel.unit || '')} · reserved ${num(sel.reserved)} · available ${num(sel.available)}</h3>
        ${(st.part.locations || []).length ? `<p class="prod-muted">By store: ${st.part.locations.map((l) => `${esc(l.location)} ${num(l.qty)}`).join(' · ')}</p>` : ''}
        ${st.part.movements.length ? table(['When', 'Type', 'Change', 'Balance', 'Reference', 'By', 'Notes'], st.part.movements.map((m) => `<tr><td class="prod-nowrap">${esc(fmtWhen(m.created_at))}</td><td>${esc(m.type)}</td><td class="prod-nowrap ${m.qty < 0 ? 'prod-bad' : ''}">${m.qty > 0 ? '+' : ''}${num(m.qty)}</td><td>${num(m.balance_after)}</td><td>${esc([m.ref_type, m.ref_id].filter(Boolean).join(' '))}</td><td>${esc(m.created_by || '—')}</td><td class="prod-wrap">${esc(m.notes || '')}</td></tr>`)) : '<p class="prod-muted">No movements recorded yet.</p>'}
        ${edit ? `<form class="prod-form" id="purAdjForm" data-part="${esc(sel.id)}">${field('Adjust by (+ or -, whole units; needs approval)', '<input type="number" step="1" id="purAdjQ">', 'pur-f-qty')}${field('Store', `<select id="purAdjLoc">${opt(locs(), sel.location || '', 'Item store')}</select>`, 'pur-f-qty')}${field('Reason (for example physical count 24 Oct)', '<input type="text" id="purAdjWhy" maxlength="500">', 'pur-f-item')}${field('Reorder level', `<input type="number" min="0" step="1" id="purReorder" value="${esc(sel.reorder_level)}">`, 'pur-f-qty')}<button type="submit" class="btn btn-primary prod-btn-primary">Save</button></form>` : ''}` : ''}
      ${edit ? `<h3>Issue parts to a job in production</h3>${d.issue_lines.length ? `<form class="prod-form" id="purIssueForm">
          ${field('BOM line', `<select id="purIssLine"><option value="">Choose the job and BOM line</option>${d.issue_lines.map((m) => `<option value="${m.id}" data-part="${esc(m.part_id || '')}" data-qty="${esc(m.qty || '')}">${esc(m.order_id)} · ${esc(m.customer)} · ${esc(m.description)} (${esc(num(m.qty))} ${esc(m.unit || '')}, ${esc((MAT[m.status] || [m.status])[0])})</option>`).join('')}</select>`, 'prod-f-wide')}
          ${field('Stock item', `<select id="purIssPart"><option value="">Choose the stock item</option>${d.items.map((p) => `<option value="${esc(p.id)}">${esc(p.sku || p.id)} · ${esc(p.name)} (in stock ${num(p.stock_qty)})</option>`).join('')}</select>`, 'pur-f-item')}
          ${field('Quantity', '<input type="number" min="1" step="1" id="purIssQ">', 'pur-f-qty')}${field('Notes', '<input type="text" id="purIssNotes" maxlength="500">', 'pur-f-item')}
          <button type="submit" class="btn btn-primary prod-btn-primary">Issue to job</button></form>` : '<p class="prod-muted">No job in production is waiting for material.</p>'}
        <h3>Add a stock item</h3><form class="prod-form" id="purItemForm">${field('Item code', '<input type="text" id="purItCode" maxlength="60">')}${field('Item name', '<input type="text" id="purItName" maxlength="180">', 'pur-f-item')}${field('Unit', '<input type="text" id="purItUnit" maxlength="20" placeholder="pcs">', 'pur-f-qty')}${field('Reorder level', '<input type="number" min="0" step="1" id="purItReorder">', 'pur-f-qty')}${field('Opening stock', '<input type="number" min="0" step="1" id="purItOpen">', 'pur-f-qty')}
        ${field('Category', '<input type="text" id="purItCat" maxlength="60" list="purCats">', 'pur-f-qty')}${field('Store', `<select id="purItLoc">${opt(locs(), '', 'Main store')}</select>`, 'pur-f-qty')}${field('Min', '<input type="number" min="0" step="1" id="purItMin">', 'pur-f-qty')}${field('Max', '<input type="number" min="0" step="1" id="purItMax">', 'pur-f-qty')}
        ${field('Fits machines', '<input type="text" id="purItFit" maxlength="300" placeholder="for example VFFS 250, CSM">', 'pur-f-item')}${field('Supplier', `<select id="purItVen">${opt((d.vendors || []).map((v) => [v.id, v.name]), '', 'None')}</select>`, 'pur-f-qty')}${field('Kind', `<select id="purItKind">${opt([['both', 'Material and spare'], ['material', 'Production material'], ['spare', 'Spare part']], 'both')}</select>`, 'pur-f-qty')}
        <datalist id="purCats">${((dash && dash.filter_options.categories) || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
        <button type="submit" class="btn btn-primary prod-btn-primary">Add item</button></form>` : ''}`;
  }

  /* -------------------------------------------------------------- vendors */
  function vendorsPane() {
    const d = data; const edit = sum.can_edit;
    const det = d.detail ? vendorDetailHtml(d.detail) : '';
    return `${ro()}${det}${d.items.length ? table(['Vendor', 'Contact', 'GSTIN', 'Supplies', 'Lead time', 'Status', ''], d.items.map((v) => `<tr><th scope="row">${esc(v.name)}<div class="prod-muted">${esc(v.code || v.id)}${v.city ? ` · ${esc(v.city)}` : ''}${v.state ? `, ${esc(v.state)}` : ''}</div></th>
        <td class="prod-wrap">${esc(v.contact_person || '—')}<div class="prod-muted">${esc([v.phone, v.email].filter(Boolean).join(' · '))}</div></td><td>${esc(v.gstin || '—')}</td><td class="prod-wrap">${esc(v.categories || '—')}</td>
        <td>${v.lead_time_days != null ? `${num(v.lead_time_days)} days` : '—'}</td><td>${v.status === 'active' ? '<span class="prod-pill prod-p-green">Active</span>' : '<span class="prod-pill prod-p-slate">Inactive</span>'}</td>
        <td class="prod-nowrap"><button type="button" class="prod-act" data-vendor-open="${esc(v.id)}">Details</button>${edit ? `<button type="button" class="prod-act" data-vendor-toggle="${esc(v.id)}" data-to="${v.status === 'active' ? 'inactive' : 'active'}">${v.status === 'active' ? 'Deactivate' : 'Activate'}</button>` : ''}</td></tr>`)) : '<div class="prod-empty">No vendors yet.</div>'}
      ${edit ? `<h3>Add a vendor</h3><form class="prod-form" id="purVendorForm">${field('Vendor name', '<input type="text" id="purVName" maxlength="150">', 'pur-f-item')}${field('Vendor code', '<input type="text" id="purVCode" maxlength="30" placeholder="auto">')}${field('Contact person', '<input type="text" id="purVContact" maxlength="100">')}${field('Phone', '<input type="tel" id="purVPhone" maxlength="20">')}${field('Email', '<input type="email" id="purVEmail" maxlength="120">')}
        ${field('GSTIN', '<input type="text" id="purVGst" maxlength="15">')}${field('City', '<input type="text" id="purVCity" maxlength="60">')}${field('State', '<input type="text" id="purVState" maxlength="60">')}${field('Lead time (days)', '<input type="number" min="0" max="365" id="purVLead">')}
        ${field('Supplies (for example servo drives, SS sheet)', '<input type="text" id="purVCat" maxlength="200">', 'prod-f-wide')}<button type="submit" class="btn btn-primary prod-btn-primary">Add vendor</button></form>` : ''}`;
  }

  /* -------------------------------------------------------------- Phase 2 (3 Dec 2026): dashboard, MRs, stock control, reports */
  const CARD_META = {
    total_mrs: ['file', 'slate'], mr_new: ['alert', 'purple'], mr_approved: ['check', 'green'], mr_purchase: ['out', 'amber'],
    po_pending: ['file', 'purple'], po_released: ['truck', 'blue'], po_awaiting: ['clock', 'amber'], received: ['box', 'green'],
    low_stock: ['box', 'amber'], out_of_stock: ['alert', 'red'], issues_pending: ['out', 'teal'], spare_requests: ['users', 'blue'], vendor_bills: ['file', 'slate'],
  };
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const MR_ST = { submitted: ['Submitted', 'purple'], under_review: ['Under review', 'blue'], available: ['Available', 'green'], partially_issued: ['Partially issued', 'amber'], issued: ['Issued', 'green'], purchase_required: ['Purchase required', 'amber'], rejected: ['Rejected', 'late'], completed: ['Completed', 'slate'] };
  const opt = (list, cur, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ''}${list.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const locs = () => ((dash && dash.filter_options && dash.filter_options.locations) || ['Main store']);

  async function sectionData() {
    if (st.tab === 'overview') return {};
    if (st.tab === 'mrs') {
      const list = await api(`/material-requests?${qs({ status: st.mrStatus })}`);
      if (st.mrId) { try { list.detail = await api(`/material-requests/${encodeURIComponent(st.mrId)}`); } catch (_) { st.mrId = null; } }
      return list;
    }
    if (st.tab === 'control') {
      const [a, t, r, d] = await Promise.all([api('/purchase-panel/adjustments'), api('/purchase-panel/transfers'), api('/purchase-panel/reconciliations'), api('/purchase-panel/discrepancies?status=open')]);
      return { a, t, r, d };
    }
    if (st.tab === 'reports') return api(`/purchase-panel/reports?${qs({ kind: st.report, ...st.rf })}`);
    if (st.tab === 'vendors' && st.vendorId) { const v = await api('/purchase-panel/vendors'); try { v.detail = await api(`/purchase-panel/vendors/${encodeURIComponent(st.vendorId)}`); } catch (_) { st.vendorId = null; } return v; }
    return api(sectionUrl());
  }
  function cardsHtml() {
    return dash.cards.map((c) => { const [ic, tone] = CARD_META[c.key] || ['box', 'slate']; return `<button type="button" class="prod-kpi prod-t-${tone} ${st.tab === 'overview' && st.card === c.key ? 'active' : ''}" data-card="${esc(c.key)}" aria-pressed="${st.card === c.key}">
      <span class="prod-kpi-ic">${icon(ic, 20)}</span><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${num(c.count)}</span></span></button>`; }).join('');
  }
  function overviewPane() {
    const f = st.f; const o = dash.filter_options;
    const bar = `<form class="prod-fbar" id="purFbar" aria-label="Filters">
      ${field('From', `<input type="date" id="pfFrom" value="${esc(f.from || '')}">`)}${field('To', `<input type="date" id="pfTo" value="${esc(f.to || '')}">`)}
      ${field('Vendor', `<select id="pfVendor">${opt(o.vendors.map((v) => [v.id, v.name]), f.vendor, 'All vendors')}</select>`)}
      ${field('Material category', `<select id="pfCat">${opt(o.categories, f.category, 'All categories')}</select>`)}
      ${field('MR status', `<select id="pfMr">${opt(Object.entries(o.mr_statuses), f.mr_status, 'Any')}</select>`)}
      ${field('PO status', `<select id="pfPo">${opt(Object.entries(o.po_statuses), f.po_status, 'Any')}</select>`)}
      ${field('Store', `<select id="pfLoc">${opt(o.locations, f.location, 'All stores')}</select>`)}
      <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button><button type="button" class="btn btn-ghost btn-sm" id="pfClear">Clear</button></div></form>`;
    const c = dash.cards.find((x) => x.key === st.card);
    if (!c) return `${bar}<div class="prod-empty">Choose a card above to see its list. Filters apply to every card.</div>`;
    const T = { mr: 'Material request', po: 'Purchase order', part: 'Stock item', spare: 'Spare request', grn: 'Goods receipt' };
    return `${bar}<h3>${esc(c.label)} <span class="prod-count">${num(c.count)}</span></h3>
      ${dash.items.length ? table(['Type', 'Record', 'Details', 'Status', 'Date', ''], dash.items.map((x) => `<tr><td>${esc(T[x.type] || x.type)}</td><th scope="row" class="prod-wrap">${esc(x.title)}${x.late ? ' <span class="prod-pill prod-p-late">Late</span>' : ''}</th>
        <td class="prod-wrap">${esc(x.sub || '')}</td><td>${esc(x.status || '')}</td><td class="prod-nowrap">${esc(fmtDay(x.date))}</td><td><button type="button" class="prod-act" data-open-rec="${esc(x.type)}:${esc(x.id)}">Open</button></td></tr>`)) : '<div class="prod-empty">Nothing here for these filters.</div>'}`;
  }
  function mrsPane() {
    const d = data;
    const chips = filters(st.mrStatus, [['awaiting_review', 'Awaiting review'], ['open', 'Open'], ['purchase_required', 'Purchase required'], ['all', 'All']], 'data-mrf');
    const list = d.items.length ? table(['MR', 'Department', 'Order / customer', 'Lines', 'Priority', 'Required by', 'Requester', 'Status', ''], d.items.map((m) => `<tr class="${st.mrId === m.id ? 'pur-sel' : ''}"><th scope="row">${esc(m.id)}</th><td>${esc(m.department_label || m.department)}</td>
      <td class="prod-wrap">${esc(m.order_id || '—')}${m.customer ? `<div class="prod-muted">${esc(m.customer)}</div>` : ''}</td><td>${num(m.line_count)}</td><td>${esc(m.priority || 'normal')}</td>
      <td class="prod-nowrap ${m.overdue ? 'prod-bad' : ''}">${esc(fmtDay(m.required_by))}</td><td>${esc(m.requested_by_name || '—')}</td><td>${pill(MR_ST, m.status)}</td><td><button type="button" class="prod-act" data-mr-open="${esc(m.id)}">Open</button></td></tr>`)) : '<div class="prod-empty">No material requests here.</div>';
    return `${chips}${list}${d.detail ? mrDetail(d.detail) : ''}`;
  }
  function mrDetail(m) {
    const can = m.can || {};
    const lines = table(['Item', 'Requested', 'Approved', 'Issued', 'Pending', 'To purchase', 'In stock / available', 'Status', 'Stores action'], m.lines.map((l) => {
      const open = !['issued', 'rejected'].includes(l.status);
      const left = Math.max(Number(l.qty_approved) - Number(l.qty_issued), 0);
      const acts = [];
      if (can.decide && open) acts.push(`<div class="prod-inline"><input type="number" min="1" step="1" id="mrQ-${l.id}" placeholder="Qty" aria-label="Quantity for ${esc(l.description)}" style="max-width:80px"><input type="text" id="mrN-${l.id}" placeholder="Note (needed to reject)" maxlength="300" aria-label="Note"><button type="button" class="prod-act prod-act-ok" data-mr-line="${l.id}" data-d="approve">Approve for issue</button><button type="button" class="prod-act" data-mr-line="${l.id}" data-d="purchase">Send to purchase</button><button type="button" class="prod-act prod-act-bad" data-mr-line="${l.id}" data-d="reject">Reject</button></div>`);
      if (can.issue && left > 0) acts.push(`<div class="prod-inline"><input type="number" min="1" step="1" max="${left}" id="mrI-${l.id}" value="${left}" aria-label="Issue quantity" style="max-width:80px"><input type="text" id="mrR-${l.id}" placeholder="Received by" maxlength="120" aria-label="Received by"><select id="mrL-${l.id}" aria-label="Issue from store">${opt(locs(), l.location || '', 'Store (auto)')}</select><button type="button" class="prod-act prod-act-ok" data-mr-issue="${l.id}">Issue</button></div>`);
      return `<tr><th scope="row" class="prod-wrap">${esc(l.description)}${l.item_code ? `<div class="prod-muted">${esc(l.item_code)}</div>` : ''}${l.qty_original !== l.qty_requested ? `<div class="prod-muted">Originally ${num(l.qty_original)} (changed with approval)</div>` : ''}</th>
        <td>${num(l.qty_requested)} ${esc(l.unit || '')}</td><td>${num(l.qty_approved)}</td><td>${num(l.qty_issued)}</td><td>${num(l.qty_pending)}</td><td>${num(l.qty_purchase)}${l.pr_id ? `<div class="prod-muted">${esc(l.pr_id)}</div>` : ''}</td>
        <td>${l.in_stock != null ? `${num(l.in_stock)} / <b>${num(l.available_stock)}</b>` : '—'}</td><td>${esc(l.status_label)}</td><td>${acts.join('') || '<span class="prod-muted">—</span>'}</td></tr>`;
    }));
    const rets = (m.returns || []).length ? `<h3>Returns</h3>${table(['Return', 'Qty', 'Condition', 'Status', ''], m.returns.map((r) => `<tr><th scope="row">${esc(r.id)}</th><td>${num(r.qty)}</td><td class="prod-wrap">${esc(r.condition || r.reason || '')}</td><td>${esc(r.status || '')}${r.qty_accepted != null ? ` (${num(r.qty_accepted)} accepted)` : ''}</td>
      <td>${can.inspect_returns && r.status === 'pending' ? `<div class="prod-inline"><input type="number" min="0" step="1" max="${r.qty}" id="rtA-${esc(r.id)}" value="${r.qty}" aria-label="Accepted back into stock" style="max-width:80px"><input type="text" id="rtN-${esc(r.id)}" placeholder="Inspection note" maxlength="300" aria-label="Inspection note"><button type="button" class="prod-act prod-act-ok" data-ret-insp="${esc(r.id)}">Save inspection</button></div>` : ''}</td></tr>`))}` : '';
    const adjs = (m.adjustments || []).filter((a) => a.status === 'pending');
    const adjHtml = adjs.length ? `<h3>Quantity changes waiting for approval</h3>${table(['Line', 'From', 'To', 'Reason', 'Requested by', ''], adjs.map((a) => `<tr><td>${esc(a.line_id)}</td><td>${num(a.old_qty)}</td><td>${num(a.new_qty)}</td><td class="prod-wrap">${esc(a.reason)}</td><td>${esc(a.requested_by_name || '')}</td>
      <td>${can.approve_adjustments ? `<button type="button" class="prod-act prod-act-ok" data-mradj="${a.id}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-mradj="${a.id}" data-d="reject">Reject</button>` : ''}</td></tr>`))}` : '';
    return `<section class="card prod-sub-card" id="purMrDetail" aria-label="Material request ${esc(m.id)}"><div class="prod-rec-h"><b>${esc(m.id)}</b>${pill(MR_ST, m.status)}<span class="prod-muted">${esc(m.department_label || '')} · ${esc(m.requested_by_name || '')} · ${esc(fmtDay(m.requested_at))}${m.order_id ? ` · order ${esc(m.order_id)}` : ''}${m.required_by ? ` · required by ${esc(fmtDay(m.required_by))}` : ''}</span></div>
      ${m.reason ? `<p>${esc(m.reason)}</p>` : ''}${lines}${rets}${adjHtml}
      <div class="prod-inline">${can.review ? `<button type="button" class="prod-act" data-mr-review="${esc(m.id)}">Start review</button>` : ''}${can.reject ? `<button type="button" class="prod-act prod-act-bad" data-mr-reject="${esc(m.id)}">Reject request</button>` : ''}${can.complete ? `<button type="button" class="prod-act prod-act-ok" data-mr-complete="${esc(m.id)}">Mark completed</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-mr-close="1">Close</button></div></section>`;
  }
  function controlPane() {
    const { a, t, r, d } = data; const edit = sum.can_edit; const parts = st.parts || [];
    const partSel = (id) => `<select id="${id}">${opt(parts.map((p) => [p.id, `${p.sku || p.id} · ${p.name} (${p.stock_qty})`]), '', 'Choose the item')}</select>`;
    const pend = a.items.filter((x) => x.status === 'pending');
    return `${ro()}<h3>Stock adjustments waiting for approval <span class="prod-count">${num(pend.length)}</span></h3>
      ${pend.length ? table(['Adjustment', 'Item', 'Change', 'Store', 'Reason', 'Requested by', ''], pend.map((x) => `<tr><th scope="row">${esc(x.id)}<div class="prod-muted">${esc(fmtDay(x.requested_at))}</div></th><td class="prod-wrap">${esc(x.part_name || x.part_id)}</td><td class="${x.delta < 0 ? 'prod-bad' : ''}">${x.delta > 0 ? '+' : ''}${num(x.delta)}</td><td>${esc(x.location || '')}</td><td class="prod-wrap">${esc(x.reason)}</td><td>${esc(x.requested_by || '')}</td>
        <td>${x.can_decide ? `<div class="prod-inline"><input type="text" id="adjN-${esc(x.id)}" placeholder="Note (needed to reject)" maxlength="300" aria-label="Decision note"><button type="button" class="prod-act prod-act-ok" data-adj="${esc(x.id)}" data-d="approve">Approve</button><button type="button" class="prod-act prod-act-bad" data-adj="${esc(x.id)}" data-d="reject">Reject</button></div>` : '<span class="prod-muted">Waiting for another approver</span>'}</td></tr>`)) : '<div class="prod-empty">No adjustment is waiting.</div>'}
      <h3>Goods receipt issues (rejected, damaged, missing) <span class="prod-count">${num(d.items.length)}</span></h3>
      ${d.items.length ? table(['GRN / PO', 'Vendor', 'Item', 'Kind', 'Qty', 'Remarks', 'Resolve'], d.items.map((x) => `<tr><th scope="row">${esc(x.grn_id)}<div class="prod-muted">${esc(x.po_id || '')}</div></th><td>${esc(x.vendor_name || '')}</td><td class="prod-wrap">${esc(x.description || '')}</td><td>${esc(x.kind)}</td><td>${num(x.qty)}</td><td class="prod-wrap">${esc(x.remarks || '')}</td>
        <td>${edit ? `<div class="prod-inline"><select id="dsR-${x.id}" aria-label="Resolution">${opt(Object.entries(d.resolutions), '', 'How was it resolved?')}</select><input type="text" id="dsN-${x.id}" placeholder="Debit / credit note no., remarks" maxlength="500" aria-label="Resolution note"><button type="button" class="prod-act prod-act-ok" data-disc="${x.id}">Resolve</button></div>` : ''}</td></tr>`)) : '<div class="prod-empty">No open goods receipt issues.</div>'}
      ${edit ? `<h3>Transfer between stores</h3><form class="prod-form" id="purTrfForm">${field('Item', partSel('trfPart'), 'pur-f-item')}${field('Quantity', '<input type="number" min="1" step="1" id="trfQ">', 'pur-f-qty')}
        ${field('From store', `<select id="trfFrom">${opt(locs(), '', 'Choose')}</select>`)}${field('To store', `<select id="trfTo">${opt(locs(), '', 'Choose')}</select>`)}${field('Notes', '<input type="text" id="trfN" maxlength="300">', 'pur-f-item')}
        <button type="submit" class="btn btn-primary prod-btn-primary">Transfer</button></form>` : ''}
      ${t.items.length ? table(['Transfer', 'Item', 'Qty', 'From', 'To', 'By', 'When'], t.items.slice(0, 20).map((x) => `<tr><th scope="row">${esc(x.id)}</th><td class="prod-wrap">${esc(x.part_name || x.part_id)}</td><td>${num(x.qty)}</td><td>${esc(x.from_location)}</td><td>${esc(x.to_location)}</td><td>${esc(x.created_by || '')}</td><td class="prod-nowrap">${esc(fmtWhen(x.created_at))}</td></tr>`)) : ''}
      <h3>Stock counts (reconciliation)</h3>
      ${r.items.length ? `<ul class="prod-recs">${r.items.slice(0, 20).map((x) => `<li class="${x.status === 'submitted' ? 'prod-open' : ''}"><div class="prod-rec-h"><b>${esc(x.id)}</b><span class="prod-pill prod-p-${x.status === 'approved' ? 'green' : x.status === 'rejected' ? 'late' : 'purple'}">${esc(x.status)}</span><span class="prod-muted">${esc(x.location)} · counted by ${esc(x.counted_by || '')} · ${esc(fmtDay(x.counted_at))}</span></div>
        ${table(['Item', 'System', 'Counted', 'Difference', 'Reason'], x.lines.map((l) => `<tr><th scope="row">${esc(l.part_name || l.part_id)}</th><td>${num(l.system_qty)}</td><td>${num(l.counted_qty)}</td><td class="${l.variance ? 'prod-bad' : ''}">${l.variance > 0 ? '+' : ''}${num(l.variance)}</td><td class="prod-wrap">${esc(l.reason || '')}</td></tr>`))}
        ${x.can_decide ? `<div class="prod-inline"><input type="text" id="recN-${esc(x.id)}" placeholder="Note (needed to reject)" maxlength="500" aria-label="Decision note"><button type="button" class="prod-act prod-act-ok" data-rec="${esc(x.id)}" data-d="approve">Approve and post the differences</button><button type="button" class="prod-act prod-act-bad" data-rec="${esc(x.id)}" data-d="reject">Reject</button></div>` : x.status === 'submitted' ? '<p class="prod-muted">Waiting for another approver.</p>' : ''}</li>`).join('')}</ul>` : '<div class="prod-empty">No stock counts yet.</div>'}
      ${edit ? `<form class="prod-form" id="purRecForm"><h3 class="prod-f-wide">New stock count</h3>${field('Store counted', `<select id="recLoc">${opt(locs(), '', 'Choose the store')}</select>`)}
        ${[0, 1, 2, 3, 4].map((i) => `${field(i ? '' : 'Item', partSel(`recP${i}`), 'pur-f-item')}${field(i ? '' : 'Counted', `<input type="number" min="0" step="1" id="recC${i}">`, 'pur-f-qty')}${field(i ? '' : 'Reason for any difference', `<input type="text" id="recW${i}" maxlength="300">`, 'pur-f-item')}`).join('')}
        <button type="submit" class="btn btn-primary prod-btn-primary">Submit count for approval</button></form>` : ''}`;
  }
  function reportsPane() {
    const d = data; const f = st.rf; const o = dash.filter_options;
    return `<form class="prod-fbar" id="purRepForm" aria-label="Report">${field('Report', `<select id="rpKind">${opt(Object.entries(d.reports), st.report)}</select>`)}
      ${field('From', `<input type="date" id="rpFrom" value="${esc(f.from || '')}">`)}${field('To', `<input type="date" id="rpTo" value="${esc(f.to || '')}">`)}
      ${field('Vendor', `<select id="rpVendor">${opt(o.vendors.map((v) => [v.id, v.name]), f.vendor, 'All vendors')}</select>`)}${field('Category', `<select id="rpCat">${opt(o.categories, f.category, 'All')}</select>`)}${field('Store', `<select id="rpLoc">${opt(o.locations, f.location, 'All')}</select>`)}
      <div class="prod-inline"><button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Show</button>${d.can_export ? `<a class="btn btn-ghost btn-sm" id="rpExport" href="/api/purchase-panel/reports/export?${esc(qs({ kind: st.report, ...f }))}">Export to Excel (CSV)</a>` : ''}</div></form>
      <h3>${esc(d.label)} <span class="prod-count">${num(d.rows.length)}</span></h3>
      ${d.rows.length ? table(d.columns.map(esc), d.rows.slice(0, 500).map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td class="prod-wrap">${esc(c)}</td>`)).join('')}</tr>`)) : '<div class="prod-empty">No rows for these filters.</div>'}`;
  }
  async function uploadDoc(refType, refId, input) {
    const f = input && input.files && input.files[0]; if (!f) { err('Choose the file first.'); return; }
    const fd = new FormData(); fd.append('ref_type', refType); fd.append('ref_id', refId); fd.append('file', f);
    try { const r = await fetch('/api/purchase-panel/documents', { method: 'POST', body: fd, credentials: 'same-origin' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed'); if (typeof toast === 'function') toast('File attached', 'ok'); load(); }
    catch (e) { err(e.message); }
  }
  function wire2(P) {
    const click = (sel, fn) => P.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    const on = (id, fn) => { const f = document.getElementById(id); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(f); }); };
    on('purFbar', () => { st.f = { from: val('pfFrom'), to: val('pfTo'), vendor: val('pfVendor'), category: val('pfCat'), mr_status: val('pfMr'), po_status: val('pfPo'), location: val('pfLoc') }; load(); });
    document.getElementById('pfClear')?.addEventListener('click', () => { st.f = {}; load(); });
    click('[data-open-rec]', (b) => {
      const [type, id] = b.dataset.openRec.split(/:(.+)/);
      if (type === 'mr') { st.tab = 'mrs'; st.mrStatus = 'all'; st.mrId = id; }
      else if (type === 'po' || type === 'grn') { st.tab = 'orders'; st.poFilter = 'all'; }
      else if (type === 'part') { st.tab = 'stock'; st.search = ''; api(`/purchase-panel/stock/${encodeURIComponent(id)}/movements`).then((x) => { st.part = x; render(); }).catch(() => {}); }
      else st.tab = 'requirements';
      load();
    });
    click('[data-mrf]', (b) => { st.mrStatus = b.dataset.mrf; st.mrId = null; load(); });
    click('[data-mr-open]', (b) => { st.mrId = b.dataset.mrOpen; load(); });
    click('[data-mr-close]', () => { st.mrId = null; load(); });
    click('[data-mr-review]', (b) => act(`/material-requests/${encodeURIComponent(b.dataset.mrReview)}/review`, {}, 'Review started'));
    click('[data-mr-line]', (b) => act(`/material-requests/${encodeURIComponent(st.mrId)}/lines/${b.dataset.mrLine}/decision`, { decision: b.dataset.d, qty: val(`mrQ-${b.dataset.mrLine}`) || undefined, note: val(`mrN-${b.dataset.mrLine}`) }, b.dataset.d === 'approve' ? 'Approved for issue' : b.dataset.d === 'purchase' ? 'Sent to Purchase (purchase request raised)' : 'Line rejected'));
    click('[data-mr-issue]', (b) => act(`/material-requests/${encodeURIComponent(st.mrId)}/issue`, { line_id: Number(b.dataset.mrIssue), qty: val(`mrI-${b.dataset.mrIssue}`), received_by: val(`mrR-${b.dataset.mrIssue}`), location: val(`mrL-${b.dataset.mrIssue}`) || undefined, client_key: `iss-${b.dataset.mrIssue}-${Date.now()}` }, 'Material issued; stock and the request updated'));
    click('[data-ret-insp]', (b) => act(`/material-requests/returns/${encodeURIComponent(b.dataset.retInsp)}/inspect`, { qty_accepted: val(`rtA-${b.dataset.retInsp}`), note: val(`rtN-${b.dataset.retInsp}`) }, 'Return inspected'));
    click('[data-mradj]', (b) => act(`/material-requests/adjustments/${b.dataset.mradj}/decision`, { decision: b.dataset.d, note: b.dataset.d === 'reject' ? (window.prompt('Reason for rejecting this change:', '') || '') : '' }, 'Decision saved'));
    click('[data-mr-reject]', (b) => { const reason = window.prompt('Reason for rejecting this material request:', '') || ''; if (reason.trim()) act(`/material-requests/${encodeURIComponent(b.dataset.mrReject)}/reject`, { reason }, 'Request rejected'); });
    click('[data-mr-complete]', (b) => act(`/material-requests/${encodeURIComponent(b.dataset.mrComplete)}/complete`, {}, 'Request completed'));
    click('[data-adj]', (b) => act(`/purchase-panel/adjustments/${encodeURIComponent(b.dataset.adj)}/decision`, { decision: b.dataset.d, note: val(`adjN-${b.dataset.adj}`) }, b.dataset.d === 'approve' ? 'Adjustment approved; stock updated' : 'Adjustment rejected'));
    click('[data-disc]', (b) => act(`/purchase-panel/discrepancies/${b.dataset.disc}/resolve`, { resolution: val(`dsR-${b.dataset.disc}`), note: val(`dsN-${b.dataset.disc}`) }, 'Resolved'));
    click('[data-rec]', (b) => act(`/purchase-panel/reconciliations/${encodeURIComponent(b.dataset.rec)}/decision`, { decision: b.dataset.d, note: val(`recN-${b.dataset.rec}`) }, b.dataset.d === 'approve' ? 'Count approved; differences posted' : 'Count rejected'));
    on('purTrfForm', () => act('/purchase-panel/transfers', { part_id: val('trfPart'), qty: val('trfQ'), from_location: val('trfFrom'), to_location: val('trfTo'), notes: val('trfN'), client_key: `trf-${Date.now()}` }, 'Stock transferred'));
    on('purRecForm', () => {
      const lines = [0, 1, 2, 3, 4].map((i) => ({ part_id: val(`recP${i}`), counted: val(`recC${i}`), reason: val(`recW${i}`) })).filter((l) => l.part_id && l.counted !== '');
      if (!lines.length) { err('Enter the counted quantity of at least one item.'); return; }
      act('/purchase-panel/reconciliations', { location: val('recLoc'), lines }, 'Stock count saved');
    });
    on('purRepForm', () => { st.report = val('rpKind'); st.rf = { from: val('rpFrom'), to: val('rpTo'), vendor: val('rpVendor'), category: val('rpCat'), location: val('rpLoc') }; load(); });
    click('[data-doc-up]', (b) => { const [t, id] = b.dataset.docUp.split(/:(.+)/); uploadDoc(t, id, document.getElementById(`docF-${id}`)); });
    click('[data-grn-insp]', (b) => {
      const g = b.dataset.grnInsp; const ids = (b.dataset.lines || '').split(',').filter(Boolean);
      act(`/purchase-panel/grn/${encodeURIComponent(g)}/inspect`, { lines: ids.map((id) => ({ line_id: Number(id), accepted: val(`giA-${id}`), damaged: val(`giD-${id}`), remarks: val(`giM-${id}`) })) }, 'Inspection saved; accepted goods are in stock');
    });
    click('[data-bill]', (b) => act(`/purchase-panel/grn/${encodeURIComponent(b.dataset.bill)}/bill`, { bill_no: val(`blN-${b.dataset.bill}`), bill_date: val(`blD-${b.dataset.bill}`), amount: val(`blA-${b.dataset.bill}`) }, 'Vendor bill recorded', 'PATCH'));
    click('[data-vendor-open]', (b) => { st.vendorId = b.dataset.vendorOpen; load(); });
    click('[data-vendor-close]', () => { st.vendorId = null; load(); });
    on('purVFinForm', (f) => act(`/purchase-panel/vendors/${encodeURIComponent(f.dataset.vendor)}`, { payment_terms: val('vfTerms'), bank_name: val('vfBank'), bank_account: val('vfAcc'), bank_ifsc: val('vfIfsc') }, 'Financial details saved', 'PATCH'));
  }

  function vendorDetailHtml(x) {
    const v = x.vendor;
    return `<section class="card prod-sub-card" id="purVendorDetail" aria-label="Vendor ${esc(v.name)}"><div class="prod-rec-h"><b>${esc(v.name)}</b><span class="prod-muted">${esc(v.code || v.id)} · ${esc(v.gstin || 'no GSTIN')} · ${esc([v.phone, v.email].filter(Boolean).join(' · '))}</span></div>
      ${v.address ? `<p class="prod-muted">${esc(v.address)}</p>` : ''}
      ${x.can_see_financials ? `<p class="prod-muted">Payment terms: ${esc(v.payment_terms || '—')} · Bank: ${esc(v.bank_name || '—')} ${esc(v.bank_account || '')} ${esc(v.bank_ifsc || '')}</p>` : '<p class="prod-muted">Bank details and payment terms are visible only with the vendor financial right.</p>'}
      ${x.can_edit_financials ? `<form class="prod-form" id="purVFinForm" data-vendor="${esc(v.id)}">${field('Payment terms', `<input type="text" id="vfTerms" maxlength="200" value="${esc(v.payment_terms || '')}">`, 'pur-f-item')}${field('Bank', `<input type="text" id="vfBank" maxlength="100" value="${esc(v.bank_name || '')}">`)}${field('Account number', `<input type="text" id="vfAcc" maxlength="20" value="${esc(v.bank_account || '')}">`)}${field('IFSC', `<input type="text" id="vfIfsc" maxlength="11" value="${esc(v.bank_ifsc || '')}">`)}<button type="submit" class="btn btn-primary prod-btn-primary">Save financial details</button></form>` : ''}
      <h3>Purchase history <span class="prod-count">${num(x.purchase_history.length)}</span>${x.discrepancies ? ` <span class="prod-pill prod-p-amber">${num(x.discrepancies)} goods issue(s)</span>` : ''}</h3>
      ${x.purchase_history.length ? table(['PO', 'Date', 'Status', 'Lines', 'Ordered', 'Accepted', ...(sum.can_see_prices ? ['Value incl. tax'] : [])], x.purchase_history.map((p) => `<tr><th scope="row">${esc(p.id)}</th><td>${esc(fmtDay(p.created_at))}</td><td>${pill(PO_ST, p.status)}</td><td>${num(p.lines)}</td><td>${num(p.qty)}</td><td>${num(p.accepted)}</td>${sum.can_see_prices ? `<td>${inr(p.value)}</td>` : ''}</tr>`)) : '<p class="prod-muted">No purchase orders yet.</p>'}
      ${(x.documents || []).length ? `<p class="prod-muted">Documents: ${x.documents.map((d) => `<a href="/api/purchase-panel/documents/${d.id}" target="_blank" rel="noopener">${esc(d.title || d.original_name)}</a>`).join(' · ')}</p>` : ''}
      ${sum.can_edit ? `<div class="prod-inline"><input type="file" id="docF-${esc(v.id)}" aria-label="Attach a vendor document"><button type="button" class="prod-act" data-doc-up="vendor:${esc(v.id)}">Attach document</button></div>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-vendor-close="1">Close</button></section>`;
  }

  /* -------------------------------------------------------------- wiring */
  const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
  function wire() {
    const P = document.getElementById('purPane');
    const on = (id, fn) => { const f = document.getElementById(id); if (f) f.addEventListener('submit', (e) => { e.preventDefault(); fn(f); }); };
    const click = (sel, fn) => P.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
    click('[data-goto]', (b) => go(b.dataset.goto));
    click('[data-prf]', (b) => { st.prFilter = b.dataset.prf; load(); });
    click('[data-pof]', (b) => { st.poFilter = b.dataset.pof; load(); });
    document.getElementById('purBomPr')?.addEventListener('click', () => {
      const ids = [...P.querySelectorAll('.pur-bom:checked')].map((c) => Number(c.value));
      if (!ids.length) { err('Select the BOM lines to request.'); return; }
      act('/purchase-panel/requests', { source: 'production', material_ids: ids, submit: true }, 'Purchase request raised and sent for approval');
    });
    document.getElementById('purLowPr')?.addEventListener('click', () => {
      const ids = [...P.querySelectorAll('.pur-low:checked')].map((c) => c.value);
      if (!ids.length) { err('Select the items to request.'); return; }
      const lines = ids.map((id) => ({ part_id: id, qty: (P.querySelector(`.pur-low-qty[data-part="${CSS.escape(id)}"]`) || {}).value }));
      if (lines.some((l) => !(Number(l.qty) > 0))) { err('Enter the quantity for every selected item.'); return; }
      act('/purchase-panel/requests', { source: 'reorder', lines, reason: 'Stock at or below the reorder level', submit: true }, 'Purchase request raised and sent for approval');
    });
    click('[data-issue-sr]', (b) => act('/purchase-panel/issue', { spare_request_id: b.dataset.issueSr }, 'Parts issued'));
    click('[data-sr-pr]', (b) => act('/purchase-panel/requests', { source: 'service', lines: [{ part_id: b.dataset.part, qty: Math.max(1, Number(b.dataset.qty) || 1), spare_request_id: b.dataset.srPr }], reason: `For spare request ${b.dataset.srPr}`, submit: true }, 'Purchase request raised'));
    on('purPrForm', () => {
      const lines = [0, 1, 2].map((i) => ({ description: val(`purL${i}d`), qty: val(`purL${i}q`), unit: val(`purL${i}u`), est_price: val(`purL${i}p`) || undefined })).filter((l) => l.description);
      if (!lines.length) { err('Enter at least one item.'); return; }
      const part = (st.parts || []); lines.forEach((l) => { const p = part.find((x) => x.name.toLowerCase() === l.description.toLowerCase()); if (p) l.part_id = p.id; });
      act('/purchase-panel/requests', { source: 'manual', lines, reason: val('purPrWhy'), needed_by: val('purPrNeed') || null, submit: document.getElementById('purPrSubmit').checked }, 'Purchase request saved');
    });
    click('[data-pr-submit]', (b) => act(`/purchase-panel/requests/${encodeURIComponent(b.dataset.prSubmit)}/submit`, {}, 'Sent for approval'));
    click('[data-pr-dec]', (b) => act(`/purchase-panel/requests/${encodeURIComponent(b.dataset.prDec)}/decision`, { decision: b.dataset.d, note: val(`purPrNote-${b.dataset.prDec}`) }, b.dataset.d === 'approve' ? 'Purchase request approved' : 'Purchase request rejected'));
    click('[data-pr-cancel]', (b) => { const reason = window.prompt('Reason for cancelling this purchase request:', '') || ''; if (reason.trim()) act(`/purchase-panel/requests/${encodeURIComponent(b.dataset.prCancel)}/cancel`, { reason }, 'Purchase request cancelled'); });
    click('[data-po-new]', async (b) => { try { st.vendors = (await api('/purchase-panel/orders?status=open')).vendors; } catch (_) { st.vendors = []; } st.poForm = b.dataset.poNew; render(); document.getElementById('purPoVendor')?.focus(); });
    on('purPoForm', (f) => {
      const r = data.items.find((x) => x.id === f.dataset.pr);
      const lines = r.lines.map((l) => ({ pr_line_id: l.id, qty: val(`purPoQ-${l.id}`), unit_price: val(`purPoP-${l.id}`), tax_pct: val(`purPoT-${l.id}`) }));
      act('/purchase-panel/orders', { pr_id: r.id, vendor_id: val('purPoVendor'), expected_date: val('purPoDate') || null, notes: val('purPoNotes'), terms: val('purPoTerms'), payment_terms: val('purPoPay') || undefined, lines, submit: document.getElementById('purPoSubmit').checked }, 'Purchase order saved')
        .then((out) => { if (out) { st.poForm = null; st.tab = 'orders'; st.poFilter = 'open'; load(); } });
    });
    click('[data-po-submit]', (b) => act(`/purchase-panel/orders/${encodeURIComponent(b.dataset.poSubmit)}/submit`, {}, 'Sent for approval'));
    click('[data-po-dec]', (b) => act(`/purchase-panel/orders/${encodeURIComponent(b.dataset.poDec)}/decision`, { decision: b.dataset.d, note: val(`purPoNote-${b.dataset.poDec}`) }, b.dataset.d === 'approve' ? 'Purchase order approved' : 'Purchase order rejected'));
    click('[data-po-sent]', (b) => act(`/purchase-panel/orders/${encodeURIComponent(b.dataset.poSent)}/sent`, {}, 'Marked sent to the supplier'));
    click('[data-po-cancel]', (b) => { const reason = window.prompt('Reason for cancelling this purchase order:', '') || ''; if (reason.trim()) act(`/purchase-panel/orders/${encodeURIComponent(b.dataset.poCancel)}/cancel`, { reason }, 'Purchase order cancelled'); });
    click('[data-po-recv]', (b) => { st.receiveFor = b.dataset.poRecv; render(); document.getElementById('purGrnRef')?.focus(); });
    document.getElementById('purGrnCancel')?.addEventListener('click', () => { st.receiveFor = null; render(); });
    on('purGrnForm', (f) => {
      const p = data.items.find((x) => x.id === f.dataset.po);
      const lines = p.lines.filter((l) => l.pending > 0).map((l) => ({ po_line_id: l.id, received: val(`purR-${l.id}`), invoiced: val(`purV-${l.id}`) || undefined, accepted: val(`purA-${l.id}`), damaged: val(`purD-${l.id}`), batch: val(`purB-${l.id}`), location: val(`purS-${l.id}`) || undefined, remarks: val(`purM-${l.id}`) }));
      act(`/purchase-panel/orders/${encodeURIComponent(p.id)}/receive`, { reference: val('purGrnRef'), notes: val('purGrnNotes'), inspect_later: document.getElementById('purGrnLater').checked, client_key: `grn-${p.id}-${Date.now()}`, lines }, 'Goods receipt saved; stock updated').then((out) => { if (out) { st.receiveFor = null; render(); } });
    });
    on('purStockSearch', () => { st.search = val('purStockQ'); st.part = null; load(); });
    click('[data-part-open]', async (b) => { try { st.part = await api(`/purchase-panel/stock/${encodeURIComponent(b.dataset.partOpen)}/movements`); render(); document.getElementById('purAdjQ')?.scrollIntoView({ block: 'center' }); } catch (e) { err(e.message); } });
    on('purAdjForm', async (f) => {
      const id = f.dataset.part; const q = val('purAdjQ'); const reorder = val('purReorder');
      if (reorder !== '' && Number(reorder) !== Number(st.part.part.reorder_level)) { const out = await act(`/purchase-panel/stock/${encodeURIComponent(id)}`, { reorder_level: reorder }, q ? null : 'Reorder level saved', 'PATCH'); if (!out) return; st.part = out; }
      if (q) { const out = await act(`/purchase-panel/stock/${encodeURIComponent(id)}/adjust`, { delta: q, reason: val('purAdjWhy'), location: val('purAdjLoc') || undefined, client_key: `adj-${id}-${Date.now()}` }, 'Adjustment saved'); if (out) { st.part = out; render(); msg(out.adjustment && out.adjustment.status === 'pending' ? `Adjustment ${out.adjustment.id} sent for approval. Stock changes when another approver approves it (Stock control tab).` : 'Stock adjusted.', 'info'); } } else render();
    });
    const line = document.getElementById('purIssLine');
    if (line) line.addEventListener('change', () => { const o = line.selectedOptions[0]; if (o && o.dataset.part) document.getElementById('purIssPart').value = o.dataset.part; if (o && o.dataset.qty) document.getElementById('purIssQ').value = o.dataset.qty; });
    on('purIssueForm', () => act('/purchase-panel/issue', { material_id: val('purIssLine'), part_id: val('purIssPart'), qty: val('purIssQ'), notes: val('purIssNotes') }, 'Parts issued to the job'));
    on('purItemForm', () => act('/purchase-panel/stock', { sku: val('purItCode'), name: val('purItName'), unit: val('purItUnit'), reorder_level: val('purItReorder'), opening_qty: val('purItOpen'), category: val('purItCat') || undefined, location: val('purItLoc') || undefined, min_level: val('purItMin') || undefined, max_level: val('purItMax') || undefined, machine_compat: val('purItFit') || undefined, vendor_id: val('purItVen') || undefined, item_kind: val('purItKind') || undefined }, 'Item added'));
    on('purVendorForm', () => act('/purchase-panel/vendors', { code: val('purVCode') || undefined, name: val('purVName'), contact_person: val('purVContact'), phone: val('purVPhone'), email: val('purVEmail'), gstin: val('purVGst'), city: val('purVCity'), state: val('purVState'), lead_time_days: val('purVLead'), categories: val('purVCat') }, 'Vendor added'));
    click('[data-vendor-toggle]', (b) => act(`/purchase-panel/vendors/${encodeURIComponent(b.dataset.vendorToggle)}`, { status: b.dataset.to }, b.dataset.to === 'active' ? 'Vendor activated' : 'Vendor deactivated', 'PATCH'));
  }

  async function loadParts() { try { st.parts = (await api('/purchase-panel/stock')).items; } catch (_) { st.parts = []; } }
  function activate() {
    const v = view(); if (!v) return;
    if (!isPurchase()) { document.getElementById('purRoot')?.remove(); document.getElementById('purBackBar')?.remove(); v.classList.remove('pur-on'); return; }
    const r = root(); shell(r); setFull(st.full); if (!st.full) { load(); loadParts(); }
  }
  function watch() {
    const v = view(); if (!v || v.dataset.purWatch) return;
    v.dataset.purWatch = '1';
    let wasActive = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (v.classList.contains('active')) activate();
  }
  // Focused navigation for the Purchase / Stores team (pur.css body.pur-nav), landing on the panel.
  function applyNav() {
    const on = isPurchase();
    document.body.classList.toggle('pur-nav', on);
    if (!on) return;
    const sw = document.getElementById('crmAppSwitcherLabel'); if (sw) sw.textContent = 'Purchase & Stores Panel';
    const btn = document.querySelector('#navList .nav-item[data-view="spares"]');
    if (btn) { const label = btn.querySelector('.rail-label, span:last-child'); if (label && /spare/i.test(label.textContent)) label.textContent = 'Purchase'; }
    if (btn && !view()?.classList.contains('active')) btn.click();
  }
  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function' && !originalShowApp.__pur) {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { applyNav(); } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__pur = true;
  }
  applyNav();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
