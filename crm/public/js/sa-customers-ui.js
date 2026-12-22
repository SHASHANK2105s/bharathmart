/* Super Admin customer directory (owner, 30 Oct 2026; module 4). A customer = the enquiries that share a phone number
 * or GSTIN (services/customer-directory.js), so nothing is copied or duplicated. List: search, state, filters, sort and
 * pages; a row opens the consolidated history (enquiries, quotations, orders and payments, service complaints, AMC,
 * possible duplicates) in a side panel. Read-only; records are opened in their own screens to change them. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const day = (ts) => (ts ? new Date(Number(ts)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const FILTERS = [['', 'All customers'], ['with_orders', 'With orders'], ['outstanding', 'Money outstanding'], ['open_complaints', 'Open complaints'], ['amc', 'Active AMC'], ['duplicates', 'Possible duplicates']];
  const SORTS = [['last_activity', 'Latest activity'], ['name', 'Name A-Z'], ['order_value', 'Order value'], ['outstanding', 'Outstanding'], ['enquiries', 'Most enquiries']];
  const st = { search: '', state: '', filter: '', sort: 'last_activity', page: 1, per_page: 25, data: null, error: '', busy: false };
  let timer = null;

  function shell() {
    const root = $('saCustomersRoot'); if (!root || root.dataset.ready) return root;
    root.dataset.ready = '1';
    root.innerHTML = `
      <div class="topbar"><div><p class="eyebrow">Customer database</p><h1>Customers</h1>
        <p class="sub">Every customer across all states, built from their enquiries (same phone number or GSTIN = one customer). Open a customer for their full history.</p></div></div>
      <div class="sac-kpis" id="sacKpis"></div>
      <div class="card sac-bar">
        <input type="search" id="sacSearch" placeholder="Search name, phone, email, GSTIN, city or enquiry no." aria-label="Search customers">
        <select id="sacState" aria-label="State"><option value="">All states</option></select>
        <select id="sacFilter" aria-label="Show">${FILTERS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <select id="sacSort" aria-label="Sort by">${SORTS.map(([k, t]) => `<option value="${k}">Sort: ${t}</option>`).join('')}</select>
      </div>
      <div class="card sac-list" id="sacList" aria-live="polite"></div>
      <div class="sac-drawer" id="sacDrawer" hidden><div class="sac-scrim" data-close></div><aside class="sac-panel" role="dialog" aria-modal="true" aria-labelledby="sacTitle"><div id="sacProfile"></div></aside></div>`;
    $('sacSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.search = e.target.value.trim(); st.page = 1; load(); }, 250); });
    $('sacState').onchange = (e) => { st.state = e.target.value; st.page = 1; load(); };
    $('sacFilter').onchange = (e) => { st.filter = e.target.value; st.page = 1; load(); };
    $('sacSort').onchange = (e) => { st.sort = e.target.value; st.page = 1; load(); };
    root.querySelector('[data-close]').onclick = closeProfile;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sacDrawer').hidden) closeProfile(); });
    return root;
  }

  function renderList() {
    const d = st.data; const list = $('sacList'); if (!list) return;
    if (st.error) { list.innerHTML = `<div class="sac-error" role="alert">${esc(st.error)} <button type="button" class="btn btn-ghost btn-sm" id="sacRetry">Try again</button></div>`; $('sacRetry').onclick = load; return; }
    if (!d) { list.innerHTML = '<div class="sac-loading">Loading customers…</div>'; return; }
    const k = d.kpis;
    $('sacKpis').innerHTML = [['Customers', k.customers, ''], ['With orders', k.with_orders, 'with_orders'], ['Money outstanding', k.with_outstanding, 'outstanding'],
      ['Open complaints', k.with_open_complaints, 'open_complaints'], ['Possible duplicates', k.possible_duplicates, 'duplicates']]
      .map(([t, v, f]) => `<button type="button" class="sac-kpi ${st.filter === f ? 'on' : ''}" data-filter="${f}"><span>${t}</span><b>${Number(v).toLocaleString('en-IN')}</b></button>`).join('');
    $('sacKpis').querySelectorAll('[data-filter]').forEach((b) => { b.onclick = () => { st.filter = b.dataset.filter; $('sacFilter').value = st.filter; st.page = 1; load(); }; });
    const sel = $('sacState'); if (sel.options.length <= 1) d.states.forEach((s) => sel.add(new Option(s, s)));
    if (!d.items.length) { list.innerHTML = `<div class="sac-empty"><b>No customers found</b><span>${st.search || st.state || st.filter ? 'Try another search or clear the filters.' : 'Customers appear here as enquiries come in.'}</span></div>`; return; }
    list.innerHTML = `<div class="sac-table-wrap"><table class="sac-table"><thead><tr><th>Customer</th><th>Phone</th><th>Location</th><th class="r">Enquiries</th><th class="r">Quotations</th><th class="r">Orders</th><th class="r">Order value</th><th class="r">Outstanding</th><th>Service / AMC</th><th>Last activity</th></tr></thead><tbody>
      ${d.items.map((c) => `<tr tabindex="0" data-key="${esc(c.key)}" aria-label="Open ${esc(c.customer)}">
        <td><b>${esc(c.customer)}</b>${c.contact ? `<div class="sac-muted">${esc(c.contact)}</div>` : ''}${c.possible_duplicates ? '<span class="sac-tag warn">Possible duplicate</span>' : ''}</td>
        <td>${esc(c.phone || '—')}</td><td>${esc([c.city, c.state].filter(Boolean).join(', ') || '—')}</td>
        <td class="r">${c.enquiries}${c.open_enquiries ? `<div class="sac-muted">${c.open_enquiries} open</div>` : ''}</td><td class="r">${c.quotations}</td><td class="r">${c.orders}</td>
        <td class="r">${c.order_value ? inr(c.order_value) : '—'}</td><td class="r ${c.outstanding ? 'sac-due' : ''}">${c.outstanding ? inr(c.outstanding) : '—'}</td>
        <td>${c.complaints_open ? `<span class="sac-tag bad">${c.complaints_open} open complaint${c.complaints_open === 1 ? '' : 's'}</span>` : ''}${c.amc_active ? '<span class="sac-tag ok">AMC active</span>' : ''}${!c.complaints_open && !c.amc_active ? '<span class="sac-muted">—</span>' : ''}</td>
        <td>${day(c.last_activity)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="sac-pager"><span>${d.total.toLocaleString('en-IN')} customer${d.total === 1 ? '' : 's'} · page ${d.page} of ${d.pages}</span>
        <button type="button" class="btn btn-ghost btn-sm" id="sacPrev" ${d.page <= 1 ? 'disabled' : ''}>Previous</button><button type="button" class="btn btn-ghost btn-sm" id="sacNext" ${d.page >= d.pages ? 'disabled' : ''}>Next</button></div>`;
    list.querySelectorAll('tr[data-key]').forEach((tr) => { tr.onclick = () => openProfile(tr.dataset.key); tr.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProfile(tr.dataset.key); } }; });
    $('sacPrev').onclick = () => { st.page -= 1; load(); }; $('sacNext').onclick = () => { st.page += 1; load(); };
  }

  async function load() {
    st.busy = true; st.error = ''; renderList();
    const qs = new URLSearchParams({ search: st.search, state: st.state, filter: st.filter, sort: st.sort, page: st.page, per_page: st.per_page });
    try { st.data = await api(`/admin/customers?${qs}`); } catch (e) { st.data = null; st.error = (e && e.message) || 'Could not load customers.'; }
    st.busy = false; renderList();
  }

  const section = (title, rows, empty, head, row) => `<section class="sac-sec"><h3>${title} <span>${rows.length}</span></h3>${rows.length
    ? `<div class="sac-table-wrap"><table class="sac-table sm"><thead><tr>${head.map((h) => `<th${/^r:/.test(h) ? ' class="r"' : ''}>${esc(h.replace(/^r:/, ''))}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`
    : `<p class="sac-muted">${empty}</p>`}</section>`;

  async function openProfile(key) {
    const drawer = $('sacDrawer'); const box = $('sacProfile'); drawer.hidden = false; document.body.classList.add('sac-open');
    box.innerHTML = '<div class="sac-loading">Loading the customer…</div>';
    let p;
    try { p = await api(`/admin/customers/${encodeURIComponent(key)}`); } catch (e) { box.innerHTML = `<div class="sac-error" role="alert">${esc(e.message || 'Could not load the customer.')}</div><button type="button" class="btn btn-ghost" data-x>Close</button>`; box.querySelector('[data-x]').onclick = closeProfile; return; }
    box.innerHTML = `
      <div class="sac-head"><div><h2 id="sacTitle">${esc(p.customer)}</h2><p class="sac-muted">${esc([p.contact, p.phone, p.email].filter(Boolean).join(' · '))}</p></div>
        <button type="button" class="sac-x" aria-label="Close" data-x>×</button></div>
      <dl class="sac-facts">
        <div><dt>Location</dt><dd>${esc([p.city, p.state].filter(Boolean).join(', ') || '—')}</dd></div>
        <div><dt>GSTIN</dt><dd>${esc(p.gst_number || 'Not recorded')}</dd></div>
        <div><dt>Order value</dt><dd>${inr(p.order_value)}</dd></div>
        <div><dt>Outstanding</dt><dd class="${p.outstanding ? 'sac-due' : ''}">${inr(p.outstanding)}</dd></div>
      </dl>
      ${p.duplicate_flags.length ? `<p class="sac-warn">Possible duplicate enquiries: ${p.duplicate_flags.map((f) => `${esc(f.lead_id)} ↔ ${esc(f.matched_lead_id)} (${esc(label(f.match_on))})`).join(', ')}. Review them from the enquiry.</p>` : ''}
      ${section('Enquiries', p.enquiries, 'None.', ['Enquiry', 'Product', 'Source', 'Status', 'Salesperson', 'Created', ''], (e) => `<tr><td><b>${esc(e.id)}</b></td><td>${esc(e.product || '—')}</td><td>${esc(e.source || '—')}</td><td>${esc(label(e.status))}</td><td>${esc(e.owner || 'Unassigned')}</td><td>${day(e.created_at)}</td><td class="r"><button type="button" class="btn btn-ghost btn-xs" data-enq="${esc(e.id)}">Open</button></td></tr>`)}
      ${section('Quotations', p.quotations, 'No quotations yet.', ['Quotation', 'r:Value', 'Status', 'Approval', 'Revision', 'Date'], (q) => `<tr><td><b>${esc(q.id)}</b></td><td class="r">${inr(q.value)}</td><td>${esc(label(q.status))}</td><td>${esc(label(q.approval_status))}</td><td>${esc(q.revision)}</td><td>${day(q.created_at)}</td></tr>`)}
      ${section('Orders', p.orders, 'No orders yet.', ['Order', 'Item', 'Stage', 'r:Value', 'r:Paid', 'r:Balance'], (o) => `<tr><td><b>${esc(o.id)}</b><div class="sac-muted">${day(o.order_date)}${o.confirmation_status === 'confirmed' ? '' : ' · not confirmed'}</div></td><td>${esc(o.item || '—')}</td><td>${esc(o.stage || '—')}</td><td class="r">${inr(o.value)}</td><td class="r">${inr(o.paid)}</td><td class="r ${o.balance ? 'sac-due' : ''}">${inr(o.balance)}</td></tr>`)}
      ${section('Payments received', p.payments, 'No payments recorded.', ['Date', 'Order', 'r:Amount', 'Method / reference'], (x) => `<tr><td>${day(x.at)}</td><td>${esc(x.order_id)}</td><td class="r">${inr(x.amount)}</td><td>${esc([x.method, x.reference].filter(Boolean).join(' · ') || '—')}</td></tr>`)}
      ${section('Service complaints', p.complaints, 'No complaints.', ['Complaint', 'Status', 'Priority', 'Logged', 'Resolved'], (c) => `<tr><td><b>${esc(c.id)}</b><div class="sac-muted">${esc(c.complaint)}</div></td><td>${esc(label(c.status))}</td><td>${esc(label(c.priority))}</td><td>${day(c.created_at)}</td><td>${day(c.resolved_at)}</td></tr>`)}
      ${section('AMC contracts', p.amc, 'No AMC contracts.', ['Contract', 'Machine', 'Start', 'Ends', 'Status'], (a) => `<tr><td><b>${esc(a.id)}</b></td><td>${esc(a.item || '—')}</td><td>${day(a.start_date)}</td><td>${day(a.expiry_date)}</td><td>${esc(label(a.status))}</td></tr>`)}`;
    box.querySelectorAll('[data-x]').forEach((b) => { b.onclick = closeProfile; });
    box.querySelectorAll('[data-enq]').forEach((b) => { b.onclick = () => { closeProfile(); if (typeof window.openEnquiry === 'function') window.openEnquiry(b.dataset.enq); else if (typeof window.openLeadActions === 'function') window.openLeadActions(b.dataset.enq); }; });
    box.querySelector('[data-x]').focus();
  }
  function closeProfile() { const d = $('sacDrawer'); if (d) d.hidden = true; document.body.classList.remove('sac-open'); }

  window.renderSaCustomers = () => { if (!shell()) return; load(); };
})();
