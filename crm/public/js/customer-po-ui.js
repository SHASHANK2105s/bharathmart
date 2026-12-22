/* Customer POs (1 Dec 2026, owner: "after the final quotation is accepted both by the company and the client, the client
 * sends the final purchase order through WhatsApp; both must be recorded, updated and saved here in a new panel").
 * One screen, two lists:
 *   Waiting for PO  every final quotation approved by us (or needing no approval) and accepted by the customer, with how
 *                   long it has waited, "Ask for the PO on WhatsApp", the quotation PDF and "Record PO".
 *   PO received     the PO number, date, amount (checked against the quotation: matches / differs by Rs X), how it came
 *                   (WhatsApp, e-mail, by hand, courier), when and by whom, the PO file, and "Replace with revised PO".
 * Recording the first PO confirms the order (same as "Confirm order"); every version is kept with its file.
 * Data: GET /api/quotations/customer-pos, POST /api/quotations/:id/customer-po (multipart). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const day = (t) => (t ? new Date(Number(t)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
  const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const st = { data: null, filter: 'waiting', q: '', form: null, busy: false, msg: '', hist: {}, acked: {}, ackWa: {}, issueForm: null, decideForm: null };

  // PO issues (1 Dec 2026, owner: "if the company PO and the customer PO do not match, raise an issue that reaches the
  // Super Admin and the State Head"). Server: routes/po-issues.js.
  function issueBox(i) {
    const x = i.issue; if (!x) return '';
    const open = x.status === 'open';
    const head = open ? '<span class="pp-badge bad">PO issue open · hold production</span>' : x.status === 'resolved' ? '<span class="pp-badge ok">PO issue decided</span>' : '<span class="pp-badge mute">PO issue withdrawn</span>';
    const decide = open && x.can_decide && st.decideForm === x.id ? `<form class="cpo-form" data-decide="${esc(x.id)}"><div class="cpo-grid">
        <label>Decision<select name="resolution" required><option value="">Choose…</option>${Object.entries((st.data && st.data.issue_resolutions) || { revised_po: 'Customer to send a corrected PO', accept_po: "Accept the customer's PO (we revise our side)", revise_quote: 'Revise the quotation', other: 'Other' }).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label>
        <label>Note for the team<input name="note" required minlength="5" maxlength="500" placeholder="e.g. Ask the customer to correct the GST number and resend"></label></div>
        <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm">Save decision</button><button type="button" class="btn btn-ghost btn-sm" data-cpo="decidecancel">Cancel</button></div></form>` : '';
    return `<div class="cpo-issue ${open ? 'open' : ''}"><div class="cpo-issue-h">${head} <b>${esc(x.id)}</b> · ${esc((x.type_labels || []).join(', '))}</div>
      <p>${esc(x.description)}</p>
      ${x.our_value || x.po_value ? `<p class="cpo-issue-vs">Ours: <b>${esc(x.our_value || '—')}</b> · Customer PO: <b>${esc(x.po_value || '—')}</b></p>` : ''}
      <p class="pp-sub">Raised by ${esc(x.raised_by_name || '—')} on ${esc(day(x.raised_at))} · sent to the Super Admin and the State Head${x.status !== 'open' ? ` · ${x.status === 'resolved' ? `decided by ${esc(x.resolved_by_name || '')}: <b>${esc(x.resolution_label || '')}</b>` : 'withdrawn'}${x.resolution_note ? ` — “${esc(x.resolution_note)}”` : ''}` : ''}</p>
      ${open && x.can_decide && st.decideForm !== x.id ? '<button type="button" class="btn btn-primary btn-sm" data-cpo="decide">Decide</button>' : ''}${decide}</div>`;
  }
  function issueForm(i) {
    const types = (st.data && st.data.issue_types) || {};
    const amountDiff = i.po && i.po.match && i.po.match.ok === false;
    return `<form class="cpo-form" data-issue="${esc(i.quotation_id)}"><p class="cpo-form-h">Raise a PO issue <small>goes to the Super Admin and the State Head of the customer's state</small></p>
      <fieldset class="cpo-types"><legend>What does not match?</legend>${Object.entries(types).map(([k, l]) => `<label class="cpo-check"><input type="checkbox" name="types" value="${esc(k)}" ${k === 'amount' && amountDiff ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</fieldset>
      <div class="cpo-grid"><label>Our quotation says<input name="our_value" maxlength="200" value="${esc(amountDiff ? `${inr(i.total)} incl. GST` : '')}" placeholder="e.g. 2 machines, 30% advance"></label>
        <label>The customer's PO says<input name="po_value" maxlength="200" value="${esc(amountDiff && i.po.amount != null ? inr(i.po.amount) : '')}" placeholder="e.g. 1 machine, 10% advance"></label></div>
      <label>Describe the difference<textarea name="description" required minlength="10" maxlength="1000" rows="2" placeholder="What is different and what the customer said"></textarea></label>
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm">Send the issue</button><button type="button" class="btn btn-ghost btn-sm" data-cpo="issuecancel">Cancel</button>${st.issueForm && st.issueForm.error ? `<span class="cpo-bad" role="alert">${esc(st.issueForm.error)}</span>` : ''}</div></form>`;
  }

  function matchTag(po) {
    if (!po || po.amount == null) return '<span class="cpo-warn">amount not recorded</span>';
    if (!po.match) return '';
    return po.match.ok ? `<span class="cpo-ok">✓ matches the quotation (${esc(po.match.basis)})</span>` : `<span class="cpo-bad">⚠ differs from the quotation by ${inr(Math.abs(po.match.diff))}</span>`;
  }
  function form(i) {
    const f = st.form; const replace = i.status === 'received';
    return `<form class="cpo-form" data-form="${esc(i.quotation_id)}">
      <p class="cpo-form-h">${replace ? 'Replace with the revised PO' : 'Record the PO the customer sent'}${replace ? ' <small>(the earlier PO stays in the history)</small>' : ''}</p>
      <label class="cpo-file">PO file <span class="cpo-req">${replace ? 'optional' : 'required'}</span><input type="file" name="po_file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,image/*"><small>Save the photo / PDF from WhatsApp, then choose it here.</small></label>
      <div class="cpo-grid">
        <label>PO number <span class="cpo-req">required</span><input name="po_number" maxlength="60" required value="${esc(f.po_number || (replace && i.po ? i.po.number : ''))}"></label>
        <label>PO date <span class="cpo-req">required</span><input type="date" name="po_date" required max="${todayIso()}" value="${esc(f.po_date || todayIso())}"></label>
        <label>PO amount (₹) <span class="cpo-req">required</span><input type="number" name="po_amount" min="1" step="0.01" required value="${esc(f.po_amount || Math.round(i.total))}"><small>Quotation: ${inr(i.total)} incl. GST · ${inr(i.net)} before GST</small></label>
        <label>Received on<select name="channel">${((st.data && st.data.channels) || ['WhatsApp']).map((c) => `<option ${c === (f.channel || 'WhatsApp') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <label>Payment terms on the PO<input name="payment_terms" maxlength="300" placeholder="e.g. 50% advance, 50% before dispatch" value="${esc(f.payment_terms || (replace && i.po ? i.po.payment_terms : ''))}"></label>
        <label>Delivery date on the PO<input type="date" name="delivery_date" value="${esc(f.delivery_date || '')}"></label>
      </div>
      <label>Note<input name="note" maxlength="300" placeholder="e.g. PO received from the purchase manager, Mr Rao" value="${esc(f.note || '')}"></label>
      ${!replace ? '<p class="pp-sub">Saving the PO creates the order record. An authorised manager confirms it; Production release still requires the existing technical, payment and Accounts checks.</p>' : ''}
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Saving…' : replace ? 'Save the revised PO' : 'Save PO and create order'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-cpo="cancel">Cancel</button>${f.error ? `<span class="cpo-bad" role="alert">${esc(f.error)}</span>` : ''}</div>
    </form>`;
  }
  // 4 Dec 2026 (owner's testing sheet): the customer's PO and our proforma invoice, one after the other, with who sent each.
  function docSeq(i) {
    const po = i.po; const pi = i.proforma;
    const step = (n, title, ok, body) => `<li class="cpo-step ${ok ? 'done' : 'todo'}"><span class="cpo-step-n" aria-hidden="true">${ok ? '✓' : n}</span><div><b>${title}</b><div class="pp-sub">${body}</div></div></li>`;
    const poBody = po ? `${esc(po.number)}${po.date ? ` · ${esc(day(po.date))}` : ''}${po.amount != null ? ` · ${inr(po.amount)}` : ''} · from the customer on ${esc(po.channel || '—')}${po.recorded_by ? ` · saved by ${esc(po.recorded_by)}` : ''}${po.has_file && i.order_id ? ` · <a href="/api/orders/${encodeURIComponent(i.order_id)}/po/download" target="_blank" rel="noopener">PO file</a>` : ''}` : 'Waiting for the customer\'s PO';
    const piBody = pi ? `${esc(pi.number)} · ${inr(pi.total)}${pi.status === 'cancelled' ? ' · <span class="cpo-bad">cancelled</span>' : ''} · issued by ${esc(pi.by || '—')} on ${esc(day(pi.created_at))}${pi.sent_at ? ` · sent${pi.sent_via ? ` by ${esc(pi.sent_via)}` : ''}${pi.sent_by ? ` (${esc(pi.sent_by)})` : ''} on ${esc(day(pi.sent_at))}` : ' · not sent to the customer yet'} · <a href="${esc(pi.pdf_url)}" target="_blank" rel="noopener">Proforma PDF</a>`
      : `Not issued yet${po ? ' — the person responsible (Accounts / Sales Engineer) issues it from the quotation' : ''}`;
    return `<ol class="cpo-seq" aria-label="Documents in order">${step(1, 'Customer purchase order', !!po, poBody)}${step(2, 'Proforma invoice', !!(pi && pi.status !== 'cancelled'), piBody)}</ol>`;
  }
  function card(i) {
    const waiting = i.status === 'waiting'; const po = i.po; const formOpen = st.form && st.form.id === i.quotation_id;
    const badge = waiting ? `<span class="pp-badge ${i.waiting_days > 3 ? 'bad' : 'warn'}">Waiting for PO${i.waiting_days ? ` · ${i.waiting_days} day${i.waiting_days === 1 ? '' : 's'}` : ''}</span>`
      : po.match && po.match.ok === false ? '<span class="pp-badge bad">⚠ PO amount differs</span>' : '<span class="pp-badge ok">✓ PO received</span>';
    const h = st.hist[i.quotation_id];
    return `<article class="pp-card ${waiting ? 'due_soon' : (po.match && po.match.ok === false) || (i.issue && i.issue.status === 'open') ? 'overdue' : 'paid'}" data-q="${esc(i.quotation_id)}">
      <div class="pp-top"><div><h3>${esc(i.customer)}${i.company && i.company !== i.customer ? ` <span class="pp-co">${esc(i.company)}</span>` : ''}</h3>
        <p class="pp-sub">${esc(i.quotation_id)} (revision ${esc(i.version)})${i.item ? ` · ${esc(i.item)}` : ''} · <b>${inr(i.total)}</b> incl. GST${i.order_id ? ` · order ${esc(i.order_id)}` : ''}${i.owner && st.data && st.data.show_owner ? ` · ${esc(i.owner)}` : ''}</p></div>${badge}</div>
      <dl class="pp-facts">
        <div><dt>Final quotation</dt><dd>${i.approval ? `<span class="cpo-ok">✓ approved</span> by ${esc(i.approval.by)}${i.approval.at ? ` on ${esc(day(i.approval.at))}` : ''}` : '<span class="cpo-ok">✓</span> within the price list (no approval needed)'} · <span class="cpo-ok">✓ accepted</span> by the customer${i.accepted_at ? ` on ${esc(day(i.accepted_at))}` : ''}</dd></div>
        ${po ? `<div><dt>Purchase order</dt><dd><b>${esc(po.number)}</b>${po.date ? ` dated ${esc(day(po.date))}` : ''} · ${po.amount != null ? `<b>${inr(po.amount)}</b>` : ''} ${matchTag(po)}</dd></div>
        <div><dt>Received</dt><dd>${esc(po.channel || '—')}${po.received_at ? ` on ${esc(day(po.received_at))}` : ''}${po.recorded_by ? ` · saved by ${esc(po.recorded_by)}` : ''}${po.versions > 1 ? ` · ${po.versions} versions` : ''}${po.note ? ` · “${esc(po.note)}”` : ''}</dd></div>` : ''}
      </dl>
      ${docSeq(i)}
      ${formOpen ? form(i) : ''}
      ${issueBox(i)}
      ${st.issueForm && st.issueForm.id === i.quotation_id ? issueForm(i) : ''}
      ${h ? `<div class="cpo-hist"><b>PO history</b>${h.map((x) => `<div>${esc(day(x.created_at))} · ${esc(x.po_number)} · ${inr(x.po_amount)} · ${esc(x.channel || '')}${x.recorded_by_name ? ` · ${esc(x.recorded_by_name)}` : ''}${x.file ? ` · <a href="/api/quotations/customer-po-file/${esc(x.id)}" target="_blank" rel="noopener">file</a>` : ''}${x.note ? ` · “${esc(x.note)}”` : ''}</div>`).join('')}</div>` : ''}
      <div class="pp-acts">
        ${formOpen ? '' : waiting ? '<button type="button" class="btn btn-primary btn-sm" data-cpo="record">Record PO</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-cpo="record">Replace with revised PO</button>'}
        ${!waiting && po.has_file ? `<a class="btn btn-ghost btn-sm" href="/api/orders/${encodeURIComponent(i.order_id)}/po/download" target="_blank" rel="noopener">View PO</a>` : ''}
        <a class="btn btn-ghost btn-sm" href="/api/quotations/${encodeURIComponent(i.quotation_id)}/pdf" target="_blank" rel="noopener">View quotation</a>
        ${waiting && i.phone ? '<button type="button" class="btn btn-ghost btn-sm" data-cpo="ask">Ask for the PO on WhatsApp</button>' : ''}
        ${!waiting && !(i.proforma && i.proforma.status !== 'cancelled') && window.seWorkflow && typeof window.seWorkflow.openProforma === 'function' && (typeof window.tpCan !== 'function' || window.tpCan('quotations', 'E') !== false) ? '<button type="button" class="btn btn-ghost btn-sm" data-cpo="proforma">Issue proforma invoice</button>' : ''}
        ${!waiting && !formOpen ? `<button type="button" class="btn btn-primary btn-sm" data-cpo="ack">${po.ack_at || st.acked[i.quotation_id] ? 'Acknowledgement sent ✓ · send again' : 'Send acknowledgement to customer'}</button>` : ''}
        ${st.ackWa[i.quotation_id] ? `<a class="btn btn-ghost btn-sm" href="${esc(st.ackWa[i.quotation_id])}" target="_blank" rel="noopener">Send it on WhatsApp</a>` : ''}
        ${!waiting && po.versions > 0 ? `<button type="button" class="pp-link" data-cpo="hist">${h ? 'Hide history' : 'PO history'}</button>` : ''}
        ${!waiting && !formOpen && !(i.issue && i.issue.status === 'open') && !(st.issueForm && st.issueForm.id === i.quotation_id) ? `<button type="button" class="btn ${po.match && po.match.ok === false ? 'btn-danger' : 'btn-ghost'} btn-sm" data-cpo="issue">⚠ Raise PO issue</button>` : ''}
        <button type="button" class="pp-link" data-cpo="open">Open customer</button>
      </div></article>`;
  }
  function render() {
    const body = $('cpoBody'); if (!body) return;
    const d = st.data; const c = d ? d.counts : {};
    const inFilter = (i) => (st.filter === 'all' ? true : st.filter === 'mismatch' ? !!(i.po && i.po.match && i.po.match.ok === false) : st.filter === 'issues' ? !!(i.issue && i.issue.status === 'open') : i.status === st.filter);
    const list = !d ? [] : d.items.filter(inFilter).filter((i) => !st.q || `${i.customer} ${i.company} ${i.quotation_id} ${i.order_id || ''} ${(i.po && i.po.number) || ''}`.toLowerCase().includes(st.q.toLowerCase()));
    body.innerHTML = !d ? '<p class="pp-mute">Loading…</p>' : `
      <div class="pp-tiles">
        <button type="button" class="pp-tile warn${st.filter === 'waiting' ? ' on' : ''}" data-cpof="waiting"><span>Waiting for PO</span><b>${c.waiting}</b><small>accepted quotations without a PO</small></button>
        <button type="button" class="pp-tile${st.filter === 'received' ? ' on' : ''}" data-cpof="received"><span>PO received</span><b>${c.received}</b><small>recorded and saved</small></button>
        <button type="button" class="pp-tile bad${st.filter === 'mismatch' ? ' on' : ''}" data-cpof="mismatch"><span>PO amount differs</span><b>${c.mismatch}</b><small>check before production</small></button>
        <button type="button" class="pp-tile bad${st.filter === 'issues' ? ' on' : ''}" data-cpof="issues"><span>PO issues open</span><b>${c.issues_open || 0}</b><small>${d.can_decide_issues ? 'waiting for your decision' : 'with the Super Admin / State Head'}</small></button>
      </div>
      <div class="pp-bar-row"><input type="search" id="cpoSearch" placeholder="Search customer, quotation, order or PO number" value="${esc(st.q)}" aria-label="Search">
        <div class="pp-chips">${[['waiting', 'Waiting for PO'], ['received', 'PO received'], ['all', 'All']].map(([k, l]) => `<button type="button" class="pp-chip${st.filter === k ? ' on' : ''}" data-cpof="${k}" aria-pressed="${st.filter === k}">${l}</button>`).join('')}</div></div>
      ${st.msg ? `<p class="pp-msg" role="status">${esc(st.msg)}</p>` : ''}
      ${list.length ? list.map(card).join('') : `<div class="pp-empty">${st.filter === 'waiting' ? '✓ No accepted quotation is waiting for a PO.' : st.filter === 'issues' ? '✓ No PO issue is open.' : 'Nothing here yet.'}</div>`}`;
    wire();
  }
  function readForm(el) { const o = {}; new FormData(el).forEach((v, k) => { if (k !== 'po_file') o[k] = v; }); return o; }
  function wire() {
    const body = $('cpoBody');
    body.querySelectorAll('[data-cpof]').forEach((b) => { b.onclick = () => { st.filter = b.dataset.cpof; st.msg = ''; render(); }; });
    const s = $('cpoSearch'); if (s) s.oninput = () => { st.q = s.value; const pos = s.selectionStart; render(); const n = $('cpoSearch'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    body.querySelectorAll('.pp-card').forEach((c) => {
      const i = st.data.items.find((x) => x.quotation_id === c.dataset.q); if (!i) return;
      c.querySelectorAll('[data-cpo]').forEach((b) => { b.onclick = () => act(b.dataset.cpo, i, c); });
      const fi = c.querySelector('form[data-issue]');
      if (fi) fi.onsubmit = async (e) => {
        e.preventDefault(); const fd = new FormData(fi);
        const body = { quotation_id: i.quotation_id, types: fd.getAll('types'), our_value: fd.get('our_value'), po_value: fd.get('po_value'), description: fd.get('description') };
        try { const r = await api('/po-issues', { method: 'POST', body }); st.issueForm = null; st.msg = `PO issue ${r.issue.id} sent to the Super Admin (${r.sent_to.super_admin}) and the State Head (${r.sent_to.state_head}). Hold production until it is decided.`; await load(); }
        catch (err) { st.issueForm = { id: i.quotation_id, error: err.message || 'Could not send.' }; render(); }
      };
      const fdc = c.querySelector('form[data-decide]');
      if (fdc) fdc.onsubmit = async (e) => {
        e.preventDefault(); const fd = new FormData(fdc);
        try { await api(`/po-issues/${encodeURIComponent(fdc.dataset.decide)}/resolve`, { method: 'POST', body: { resolution: fd.get('resolution'), note: fd.get('note') } }); st.decideForm = null; st.msg = 'Decision saved; the team has been told.'; await load(); }
        catch (err) { st.msg = err.message || 'Could not save the decision.'; render(); }
      };
      const f = c.querySelector('form[data-form]');
      if (f) f.onsubmit = async (e) => {
        e.preventDefault(); st.form = { ...st.form, ...readForm(f), error: '' };
        const fd = new FormData(f);
        if (!fd.get('po_file') || !fd.get('po_file').size) fd.delete('po_file');
        st.busy = true; render();
        try {
          const r = await api(`/quotations/${encodeURIComponent(i.quotation_id)}/customer-po`, { method: 'POST', body: fd });
          st.busy = false; st.form = null;
          st.msg = `${r.first ? (r.order_created ? `PO saved and order ${r.order_id} created; authorised order confirmation and release checks are still required.` : `PO saved on order ${r.order_id}.`) : `Revised PO saved (the earlier one stays in the history)${r.sent_back_to && r.sent_back_to.length ? ` and sent back to ${r.sent_back_to.join(', ')}` : ''}.`}${r.match && r.match.ok === false ? ` ⚠ The PO amount differs from the quotation by ${inr(Math.abs(r.match.diff))}: Accounts and the Super Admin have been told. Order confirmation is blocked until an authorised decision or corrected PO.` : ''}`;
          st.filter = 'received'; delete st.hist[i.quotation_id]; await load();
        } catch (err) { st.busy = false; st.form.error = err.message || 'Could not save the PO.'; render(); }
      };
    });
  }
  async function act(kind, i) {
    if (kind === 'record') { st.form = { id: i.quotation_id }; render(); const n = document.querySelector(`form[data-form="${CSS.escape(i.quotation_id)}"] [name="po_file"]`); if (n) n.focus(); }
    else if (kind === 'cancel') { st.form = null; render(); }
    else if (kind === 'issue') { st.issueForm = { id: i.quotation_id }; st.msg = ''; render(); }
    else if (kind === 'issuecancel') { st.issueForm = null; render(); }
    else if (kind === 'decide') { st.decideForm = i.issue && i.issue.id; render(); }
    else if (kind === 'decidecancel') { st.decideForm = null; render(); }
    // 1 Dec 2026 (owner: PO and quotation from both sides): the company acknowledges the customer's PO.
    else if (kind === 'ack') {
      try { const r = await api(`/quotations/${encodeURIComponent(i.quotation_id)}/po-ack`, { method: 'POST' }); st.acked[i.quotation_id] = true; if (r.whatsapp) st.ackWa[i.quotation_id] = r.whatsapp.link;
        st.msg = `Acknowledgement for ${r.order_id} ${r.email === 'sent' ? 'e-mailed to the customer' : r.email === 'no_email' ? 'ready: the customer has no e-mail on file, send it on WhatsApp' : 'recorded'}.`; }
      catch (e) { st.msg = e.message || 'Could not send.'; }
      render();
    }
    else if (kind === 'proforma') { window.seWorkflow.openProforma({ id: i.quotation_id, lead_id: i.lead_id, item: i.item, total_amount: i.total }, { id: i.lead_id, name: i.customer, company: i.company }, () => load()); }
    else if (kind === 'open') { if (typeof window.openQuickCall === 'function') window.openQuickCall(i.lead_id); }
    else if (kind === 'hist') {
      if (st.hist[i.quotation_id]) { delete st.hist[i.quotation_id]; render(); return; }
      try { const r = await api(`/quotations/${encodeURIComponent(i.quotation_id)}/customer-po-history`); st.hist[i.quotation_id] = r.history || []; } catch (_) { st.hist[i.quotation_id] = []; }
      render();
    } else if (kind === 'ask') {
      const ph = String(i.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      const me = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Technopac';
      const tx = `Dear ${i.customer || 'Sir / Madam'},\nThank you for accepting our quotation ${i.quotation_id} for ${inr(i.total)} (incl. GST)${i.item ? ` for ${i.item}` : ''}.\nPlease send us your purchase order (PO) on this WhatsApp number, so we can confirm your order and plan the delivery.\nThank you. — ${me}`;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener');
      st.msg = `PO request opened in WhatsApp for ${i.customer}.`; render();
    }
  }
  async function load() {
    try { st.data = await api('/quotations/customer-pos'); st.data.show_owner = typeof currentUser !== 'undefined' && currentUser && currentUser.tier !== 'sales_engineer'; }
    catch (e) { st.data = { items: [], counts: { waiting: 0, received: 0, mismatch: 0, issues_open: 0 }, channels: ['WhatsApp'] }; st.msg = e.message || 'Could not load the POs.'; }
    render();
  }
  function watch() {
    const v = $('view-customerpos'); if (!v || v.dataset.cpoWatch) return; v.dataset.cpoWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) { st.form = null; load(); } was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) load();
  }
  window.loadCustomerPos = load;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
