/* View / edit a quotation and send the revision back (4 Dec 2026, owner's testing sheet - State Head and Branch Head:
 * "add an edit option to change the quotation value and send the revised quotation back to the Sales Engineer or Branch
 * Head who sent it ... and show the status"). One dialog, opened from the State Head / Branch Head Quotations panel, the
 * Lead Actions window (Quotations tab) and the Pipeline view.
 * Data: GET /api/quotation-approvals/:id (can_revise + edit_lines come from the server, which holds every rule).
 * Save: POST /api/quotations/:id/manager-revision. window.tpQuoteReview(id, { onDone }) */
(function () {
  'use strict';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (v) => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const MANAGERS = ['state_head', 'branch_head', 'sales_head', 'sales_director', 'super_admin'];
  window.tpIsQuoteManager = () => { const u = typeof currentUser !== 'undefined' ? currentUser : null; return !!u && (MANAGERS.includes(u.tier) || u.role === 'admin'); };

  function dialog() {
    let d = document.getElementById('qrvDialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'qrvDialog'; d.className = 'qrv-dialog'; d.setAttribute('aria-labelledby', 'qrvTitle'); document.body.appendChild(d); }
    return d;
  }
  function lineCalc(l) {
    const gross = (Number(l.unit_price) || 0) * (Number(l.quantity) || 1);
    const net = gross * (1 - (Number(l.discount_pct) || 0) / 100);
    return { gross, net, gst: net * (Number(l.gst_pct ?? 18) / 100) };
  }

  async function open(id, opts = {}) {
    const d = dialog();
    d.innerHTML = `<div class="qrv-body"><p class="qrv-muted">Loading quotation ${esc(id)}…</p></div>`;
    if (!d.open) d.showModal();
    let q;
    try { q = await api(`/quotation-approvals/${encodeURIComponent(id)}`); }
    catch (e) { d.innerHTML = `<div class="qrv-body"><p class="qrv-err">${esc(e.status === 403 ? 'You do not have access to this quotation.' : (e.message || 'Could not load the quotation'))}</p><div class="qrv-acts"><button type="button" class="btn btn-ghost" data-close>Close</button></div></div>`; d.querySelector('[data-close]').onclick = () => d.close(); return; }
    render(d, q, opts, !!(opts.edit && q.can_revise));
  }

  function render(d, q, opts, editing) {
    const lines = (q.edit_lines && q.edit_lines.length ? q.edit_lines : (q.items || []).map((i, n) => ({ ...i, line_number: n + 1 }))).map((l) => ({ ...l }));
    const doc = (q.files || [])[0];
    const pdf = doc ? doc.download_url : q.pdf_url;
    const status = `<span class="qrv-pill qrv-${esc(q.approval_status)}">${esc(q.approval_label)}</span>${q.revised_label ? ` <span class="qrv-pill qrv-revised">${esc(q.revised_label)}</span>` : ''}`;
    const totals = () => lines.reduce((a, l) => { const c = lineCalc(l); a.gross += c.gross; a.net += c.net; a.gst += c.gst; return a; }, { gross: 0, net: 0, gst: 0 });
    const rows = () => lines.map((l, i) => { const c = lineCalc(l); return `<tr>
        <th scope="row">${esc(l.item_name || `Line ${i + 1}`)}</th>
        <td>${editing ? `<input type="number" min="1" step="1" value="${esc(l.quantity)}" data-i="${i}" data-f="quantity" aria-label="Quantity, line ${i + 1}">` : esc(l.quantity)}</td>
        <td>${editing && !l.price_list ? `<input type="number" min="0" step="1" value="${esc(l.unit_price)}" data-i="${i}" data-f="unit_price" aria-label="Unit price, line ${i + 1}">` : esc(inr(l.unit_price))}</td>
        <td>${editing ? `<input type="number" min="0" max="100" step="0.5" value="${esc(l.discount_pct)}" data-i="${i}" data-f="discount_pct" aria-label="Discount %, line ${i + 1}">` : `${esc(l.discount_pct || 0)}%`}</td>
        <td>${editing ? `<input type="number" min="0" step="1" value="${Math.round(c.net / (Number(l.quantity) || 1))}" data-i="${i}" data-f="price_each" aria-label="Price each after discount, line ${i + 1}">` : esc(inr(c.net / (Number(l.quantity) || 1)))}</td>
        <td class="qrv-num" data-net="${i}">${esc(inr(c.net))}</td></tr>`; }).join('');
    const t = totals();
    d.innerHTML = `
      <header class="qrv-head"><div><h2 id="qrvTitle">${esc(q.id)} <span class="qrv-muted">v${esc(q.version_number)}</span></h2>
        <div class="qrv-muted">${esc(q.customer)} · ${esc(q.enquiry_id)} · sent by ${esc(q.sent_by_name || q.created_by_name || '—')}</div><div class="qrv-status">${status}</div></div>
        <button type="button" class="qrv-x" data-close aria-label="Close">×</button></header>
      <div class="qrv-body">
        ${q.revised_note && q.revised_label ? `<p class="qrv-info">Last revision by ${esc(q.revised_by_name || '')} (${esc(when(q.revised_at))}): ${esc(q.revised_note)}</p>` : ''}
        <div class="qrv-kv"><span>Product</span><b>${esc(q.product)}</b><span>Valid till</span><b>${esc(q.valid_till || '—')}</b><span>Approval</span><b>${esc(q.approval_label)}</b><span>Stage</span><b>${esc(q.status_label)}</b></div>
        <div class="qrv-table-wrap"><table class="qrv-table"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">List price (each)</th><th scope="col">Discount</th><th scope="col">Price each</th><th scope="col">Net</th></tr></thead>
          <tbody id="qrvRows">${rows()}</tbody>
          <tfoot><tr><td colspan="5">Total before GST</td><td class="qrv-num" id="qrvNet">${esc(inr(t.net))}</td></tr><tr><td colspan="5">GST</td><td class="qrv-num" id="qrvGst">${esc(inr(t.gst))}</td></tr><tr><td colspan="5"><b>Total incl. GST</b></td><td class="qrv-num"><b id="qrvTotal">${esc(inr(t.net + t.gst))}</b></td></tr></tfoot></table></div>
        ${editing ? `<p class="qrv-muted">Price-list machines keep their list price: change the discount or the price each. Within your approval limit the revision is approved at once; above it, it goes to the Super Admin.</p>
          <label class="qrv-lab" for="qrvValid">Valid till</label><input type="date" id="qrvValid" value="${esc(String(q.valid_till || '').slice(0, 10))}">
          <label class="qrv-lab" for="qrvReason">What did you change and why? <span class="qrv-muted">(${esc(q.sent_by_name || 'the sender')} sees this)</span></label>
          <textarea id="qrvReason" rows="3" maxlength="1000" placeholder="e.g. Customer is a repeat buyer; reduced to 6% to match the competitor"></textarea>` : ''}
        ${!editing && (q.history || []).length ? `<details class="qrv-hist"><summary>Approval history (${q.history.length})</summary><ol>${q.history.map((h) => `<li><b>${esc(String(h.action).replace(/_/g, ' '))}</b> · ${esc(h.actor_name || '—')} · v${esc(h.version_number || 1)} · <span class="qrv-muted">${esc(when(h.created_at))}</span>${h.remarks ? `<div>${esc(h.remarks)}</div>` : ''}</li>`).join('')}</ol></details>` : ''}
        <p class="qrv-err" id="qrvErr" role="alert"></p>
        <div class="qrv-acts">
          <a class="btn btn-ghost" href="${esc(pdf)}" target="_blank" rel="noopener">Open quotation PDF</a>
          <span class="qrv-gap"></span>
          ${editing ? `<button type="button" class="btn btn-ghost" id="qrvCancel">Cancel</button><button type="button" class="btn btn-primary" id="qrvSave">Save and send back to ${esc(q.sent_by_name || 'the sender')}</button>`
            : (q.can_revise ? `<button type="button" class="btn btn-primary" id="qrvEdit">Edit quotation</button>` : (window.tpIsQuoteManager() && q.revise_note ? `<span class="qrv-muted" title="${esc(q.revise_note)}">Editing not available: ${esc(q.revise_note)}</span>` : ''))}
          <button type="button" class="btn btn-ghost" data-close>Close</button>
        </div>
      </div>`;
    d.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => d.close(); });
    const edit = d.querySelector('#qrvEdit'); if (edit) edit.onclick = () => render(d, q, opts, true);
    const cancel = d.querySelector('#qrvCancel'); if (cancel) cancel.onclick = () => render(d, q, opts, false);
    if (!editing) return;
    const refresh = () => {
      lines.forEach((l, i) => { const cell = d.querySelector(`[data-net="${i}"]`); if (cell) cell.textContent = inr(lineCalc(l).net); });
      const tt = totals(); d.querySelector('#qrvNet').textContent = inr(tt.net); d.querySelector('#qrvGst').textContent = inr(tt.gst); d.querySelector('#qrvTotal').textContent = inr(tt.net + tt.gst);
    };
    d.querySelectorAll('#qrvRows input').forEach((inp) => inp.addEventListener('input', () => {
      const l = lines[Number(inp.dataset.i)]; const v = Number(inp.value);
      if (inp.dataset.f === 'price_each') {
        // Price each after discount -> discount % on the list price (the server keeps price-list prices).
        if (Number(l.unit_price) > 0 && v >= 0) { l.discount_pct = Math.max(0, Math.min(100, +((1 - v / Number(l.unit_price)) * 100).toFixed(2))); const di = d.querySelector(`[data-i="${inp.dataset.i}"][data-f="discount_pct"]`); if (di) di.value = l.discount_pct; }
      } else {
        l[inp.dataset.f] = v;
        const pe = d.querySelector(`[data-i="${inp.dataset.i}"][data-f="price_each"]`); if (pe) pe.value = Math.round(lineCalc(l).net / (Number(l.quantity) || 1));
      }
      refresh();
    }));
    d.querySelector('#qrvSave').onclick = async () => {
      const err = d.querySelector('#qrvErr'); const reason = d.querySelector('#qrvReason').value.trim();
      if (reason.length < 5) { err.textContent = 'Write what you changed and why (at least a few words).'; d.querySelector('#qrvReason').focus(); return; }
      if (lines.some((l) => !(Number(l.quantity) >= 1) || !(Number(l.discount_pct) >= 0) || Number(l.discount_pct) > 100)) { err.textContent = 'Each line needs a quantity of 1 or more and a discount between 0 and 100%.'; return; }
      const btn = d.querySelector('#qrvSave'); btn.disabled = true; err.textContent = '';
      try {
        const body = { reason, lines: lines.map((l) => ({ line_number: l.line_number, quantity: Number(l.quantity), discount_pct: Number(l.discount_pct), ...(l.price_list ? {} : { unit_price: Number(l.unit_price) }) })) };
        const v = d.querySelector('#qrvValid').value; if (v !== String(q.valid_till || '').slice(0, 10)) body.valid_till = v || null;
        const r = await api(`/quotations/${encodeURIComponent(q.id)}/manager-revision`, { method: 'POST', body });
        const told = (r.notified || []).join(', ');
        const text = r.outcome === 'approved' ? `Revision approved and sent back${told ? ` to ${told}` : ''}.` : `Above your ${r.limit_pct}% limit: the revision went to the Super Admin for approval${told ? `; ${told} was told` : ''}.`;
        if (typeof toast === 'function') toast(text, 'ok');
        d.close();
        if (typeof opts.onDone === 'function') opts.onDone(r);
        if (typeof window.loadAll === 'function' && opts.reloadAll !== false) { try { window.loadAll(); } catch (_) { /* optional */ } }
      } catch (e) { err.textContent = e.message || 'Could not save the revision'; btn.disabled = false; }
    };
  }
  window.tpQuoteReview = open;
})();
