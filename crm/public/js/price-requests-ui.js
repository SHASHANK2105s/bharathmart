/* Price requests (28 Nov 2026, owner): the salesman's customer-price requests and the Super Admin's answers, at the top
 * of Quotations. Waiting / Approved / Price changed (approved at another price) / Sent back (question) / Rejected, with
 * every machine's list price, the customer's price and the approved price, and the Super Admin's note. "Open" goes to
 * the customer's call card, where the quotation is shared or the question answered.
 * Data: GET /api/quotations/price-requests (own quotations only, on the server). Not shown to the Super Admin, who
 * decides these in Dashboard > Approvals. Loaded after app.js. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rs = (n) => (n == null ? '—' : `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`);
  const day = (t) => (t ? new Date(Number(t)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '');
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const shown = () => { const u = me(); return !!u && u.tier !== 'super_admin' && u.role !== 'admin' && !['dealer', 'dealer_partner'].includes(u.tier); };
  const STATUS = {
    waiting: ['Waiting for approval', 'amber'], approved: ['Approved', 'green'], changed: ['Approved at a different price', 'blue'],
    sent_back: ['Sent back with a question', 'purple'], rejected: ['Rejected', 'red'],
  };
  const TONE = { amber: ['#fff7e6', '#b45309'], green: ['#ecfdf3', '#067647'], blue: ['#eff6ff', '#1d4ed8'], purple: ['#f5f3ff', '#6d28d9'], red: ['#fef2f2', '#b42318'] };
  const st = { items: null, filter: '', open: false, busy: false };

  function box() {
    const v = document.getElementById('view-quotations'); if (!v) return null;
    let b = document.getElementById('prqCard');
    if (!b) { b = document.createElement('section'); b.id = 'prqCard'; b.className = 'card'; b.style.cssText = 'margin:0 0 16px;padding:14px 16px;';
      const top = v.querySelector('.topbar'); if (top && top.nextSibling) v.insertBefore(b, top.nextSibling); else v.prepend(b); }
    return b;
  }
  function pill(status) { const [label, tone] = STATUS[status] || [status, 'amber']; const [bg, fg] = TONE[tone];
    return `<span style="display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;background:${bg};color:${fg}">${esc(label)}</span>`; }
  function render() {
    const b = box(); if (!b) return;
    if (!shown()) { b.remove(); return; }
    const items = st.items || [];
    const counts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, items.filter((i) => i.status === k).length]));
    const list = st.filter ? items.filter((i) => i.status === st.filter) : items;
    const needs = counts.changed + counts.approved + counts.sent_back;
    b.innerHTML = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:space-between">
        <h3 style="margin:0;font-size:16px;color:#0f1b3d">Price requests <span style="font-size:13px;color:#5a6478;font-weight:500">customer prices sent for approval (State Head)</span></h3>
        <button type="button" class="btn btn-ghost btn-sm" id="prqToggle">${st.open ? 'Hide' : `Show${items.length ? ` (${items.length})` : ''}`}</button></div>
      ${st.items == null ? '<p style="color:#5a6478;font-size:13px;margin:8px 0 0">Loading…</p>' : ''}
      ${st.items && !st.open && items.length ? `<p style="margin:8px 0 0;font-size:13px;color:#374151">${counts.waiting} waiting · ${counts.approved + counts.changed} approved${counts.changed ? ` (${counts.changed} at a different price)` : ''} · ${counts.sent_back} sent back · ${counts.rejected} rejected${needs ? ' — open to see the Super Admin’s answers' : ''}</p>` : ''}
      ${st.items && !items.length ? '<p style="margin:8px 0 0;font-size:13px;color:#5a6478">No price requests yet. In a customer’s call card, type the customer’s price next to a machine and press “Send price request to Super Admin”.</p>' : ''}
      ${st.open && items.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0">
          <button type="button" class="pill${st.filter ? '' : ' active'}" data-prqf="" style="cursor:pointer">All · ${items.length}</button>
          ${Object.keys(STATUS).filter((k) => counts[k]).map((k) => `<button type="button" class="pill${st.filter === k ? ' active' : ''}" data-prqf="${k}" style="cursor:pointer">${esc(STATUS[k][0])} · ${counts[k]}</button>`).join('')}</div>
        ${list.map((r) => `<div style="border:1px solid #dde4ee;border-radius:8px;padding:10px 12px;margin-bottom:10px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between">
            <div><b>${esc(r.id)}</b> · ${esc(r.customer)} <span style="color:#5a6478;font-size:12px">${esc(day(r.created_at))}</span></div>
            <div style="display:flex;gap:8px;align-items:center">${pill(r.status)}<button type="button" class="btn btn-primary btn-sm" data-prqopen="${esc(r.lead_id)}">Open customer</button></div></div>
          <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px"><thead><tr style="text-align:left;color:#5a6478">
            <th style="padding:4px 6px">Machine</th><th style="padding:4px 6px;text-align:right">Qty</th><th style="padding:4px 6px;text-align:right">List, each</th><th style="padding:4px 6px;text-align:right">Customer asked</th><th style="padding:4px 6px;text-align:right">Approved</th></tr></thead><tbody>
            ${(r.lines || []).map((l) => `<tr style="border-top:1px solid #eef2f7"><td style="padding:4px 6px">${esc(l.name)}</td><td style="padding:4px 6px;text-align:right">${esc(l.qty)}</td>
              <td style="padding:4px 6px;text-align:right">${rs(l.list_unit)}</td><td style="padding:4px 6px;text-align:right">${rs(l.asked_unit)}</td>
              <td style="padding:4px 6px;text-align:right;font-weight:600;${l.approved_unit != null && Math.round(l.approved_unit) !== Math.round(l.asked_unit) ? 'color:#1d4ed8' : ''}">${l.approved_unit != null ? rs(l.approved_unit) : '—'}</td></tr>`).join('')}
          </tbody><tfoot><tr style="border-top:1px solid #dde4ee;font-weight:600"><td style="padding:4px 6px">Total before GST</td><td></td><td style="padding:4px 6px;text-align:right">${rs(r.list_total)}</td><td style="padding:4px 6px;text-align:right">${rs(r.asked_total)}</td><td style="padding:4px 6px;text-align:right">${r.approved_total != null ? rs(r.approved_total) : '—'}</td></tr></tfoot></table>
          ${r.decision_note ? `<div style="margin-top:8px;padding:8px 10px;border-radius:6px;background:#f8fafc;font-size:13px"><b>${esc(r.decided_by || 'Super Admin')}:</b> “${esc(r.decision_note)}”${r.decided_at ? ` <span style="color:#5a6478">· ${esc(day(r.decided_at))}</span>` : ''}</div>` : ''}
          <div style="margin-top:6px;font-size:12px;color:#5a6478">${esc({ waiting: 'Nothing to do yet: you get a notification when the State Head decides.', approved: 'Open the customer, send the quotation, then call them.', changed: 'The quotation now has the Super Admin’s prices: open the customer, send it, then call them.', sent_back: 'Open the customer to answer the question (or change the price).', rejected: 'Prepare a new quotation if the customer still wants to buy.' }[r.status] || '')}</div>
        </div>`).join('')}` : ''}`;
    const t = document.getElementById('prqToggle'); if (t) t.onclick = () => { st.open = !st.open; render(); };
    b.querySelectorAll('[data-prqf]').forEach((x) => { x.onclick = () => { st.filter = x.dataset.prqf; render(); }; });
    b.querySelectorAll('[data-prqopen]').forEach((x) => { x.onclick = () => { const id = x.dataset.prqopen; if (typeof window.openQuickCall === 'function') window.openQuickCall(id); else if (typeof window.openLeadActions === 'function') window.openLeadActions(id); }; });
  }
  async function load() {
    if (!shown() || st.busy) { render(); return; }
    st.busy = true;
    try { const d = await api('/quotations/price-requests'); st.items = (d && d.items) || []; } catch (_) { st.items = []; }
    finally { st.busy = false; }
    // Open by default when an answer is waiting for the salesman.
    if (st.items.some((i) => ['approved', 'changed', 'sent_back'].includes(i.status) && (Date.now() - Number(i.decided_at || 0)) < 7 * 86400000)) st.open = true;
    render();
  }
  function watch() {
    const v = document.getElementById('view-quotations'); if (!v || v.dataset.prqWatch) return;
    v.dataset.prqWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) load(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) load();
  }
  window.loadPriceRequests = load;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
