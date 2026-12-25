/* Sales Engineer workflow additions (owner's pending-work list, 29 Oct 2026). Loaded after app.js and se-quick-ui.js.
 *   - My Day: automatic pipeline strip (New Enquiry ... Delivered) with conversion = orders confirmed / enquiries;
 *   - quotations: "Customer wants a better price" (goes to Super Admin) and Proforma Invoice (owner's PI format);
 *   - Visits: "Customer asked for a visit" assigns the nearest Sales Engineer by GPS;
 *   - Service desk: the Assign dialog can rank Service Engineers by distance to the customer;
 *   - Expenses: advances given, expenses approved against them and the balance; Super Admin / Accounts record advances;
 *   - Dealers menu shows for a Sales Engineer only when dealers are assigned to them.
 * Every action goes through the server's own checks; this file only adds screens. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const me = () => (typeof currentUser !== 'undefined' && currentUser) || null;
  const tier = () => (me() && me().tier) || '';
  const isSE = () => tier() === 'sales_engineer';
  const note = (msg, kind) => { if (typeof toast === 'function') toast(msg, kind); };
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- small dialog
  function dialog(title, bodyHtml, { wide = false } = {}) {
    const o = document.createElement('div'); o.className = 'sew-overlay';
    o.innerHTML = `<section class="sew-panel${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="sewTitle">
      <div class="sew-head"><h2 id="sewTitle">${esc(title)}</h2><button type="button" class="sew-x" aria-label="Close">×</button></div>
      <div class="sew-body">${bodyHtml}</div><p class="sew-msg" role="status"></p></section>`;
    const close = () => { o.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    o.addEventListener('click', (e) => { if (e.target === o) close(); });
    o.querySelector('.sew-x').onclick = close; document.addEventListener('keydown', onKey);
    document.body.appendChild(o);
    const say = (m, kind) => { const p = o.querySelector('.sew-msg'); p.textContent = m || ''; p.className = `sew-msg ${kind || ''}`; };
    const first = o.querySelector('input,select,textarea,button:not(.sew-x)'); if (first) setTimeout(() => first.focus(), 30);
    return { el: o, close, say, q: (s) => o.querySelector(s) };
  }

  // ---------------------------------------------------------------- 1. pipeline strip on Home
  // Home, under the KPI strip (owner, 30 Oct 2026): My Day is the call list only; how enquiries are moving is a Home view.
  let pipeAt = 0;
  async function renderPipeline(force) {
    const home = $('salesmanDashboardView'); const kpis = home && home.querySelector('.se-kpi-cards-grid');
    if (!kpis || !me() || !home.getClientRects().length) return; // only the Sales Engineer Home shows it
    let box = $('sePipelineStrip');
    if (!box) { box = document.createElement('div'); box.id = 'sePipelineStrip'; box.className = 'sew-pipe'; kpis.insertAdjacentElement('afterend', box); }
    else if (box.previousElementSibling !== kpis) kpis.insertAdjacentElement('afterend', box); // Home layout moved things
    if (!force && Date.now() - pipeAt < 60000 && box.dataset.ready) return;
    pipeAt = Date.now();
    try {
      const s = await api('/sales-pipeline/summary');
      box.innerHTML = `<div class="sew-pipe-head"><b title="Updates itself from calls, quotations, proforma invoices, orders, payments and dispatch">My pipeline</b>
          <span class="sew-conv" title="${esc(s.conversion_definition)}">Conversion <b>${s.conversion_rate_pct}%</b> · ${s.orders_confirmed} of ${s.total_enquiries} orders confirmed</span></div>
        <ol class="sew-stages">${s.stages.map((st) => `<li class="${st.key === 'order_confirmed' ? 'conv' : ''}"><span class="n">${st.count}</span><span class="l">${esc(st.label)}</span></li>`).join('')}
        ${s.lost ? `<li class="lost"><span class="n">${s.lost}</span><span class="l">Lost</span></li>` : ''}</ol>`;
      box.dataset.ready = '1';
    } catch (e) { box.innerHTML = ''; }
  }
  window.renderSePipeline = renderPipeline;

  // ---------------------------------------------------------------- 2. quotations: better price, proforma invoice
  // 18 Dec 2026 (Batch 1, B17): name the person who really decides, from the saved quotation.
  function approverName(r) {
    const x = (r && (r.quotation || r)) || {}; const t = x.effective_approver_tier || x.required_approver_tier || x.current_approver_tier;
    return { state_head: 'the State Head', branch_head: 'the Branch Head', sales_manager: 'the Sales Manager', sales_head: 'the Sales Head', sales_director: 'the Sales Director', super_admin: 'the Super Admin' }[t] || 'the approver';
  }
  function askBetterPrice(q, lead, done) {
    const list = Number(q.net_amount || q.total_amount || q.amount) || 0;
    const d = dialog(`Customer wants a better price · ${q.id}`, `
      <p class="sew-sub">The revised price goes for approval. When the approver decides you are notified and a call-back to the customer is put on My Day.</p>
      <label class="sew-f">Customer's price for the whole quotation, before GST (₹)<input type="number" id="sewBpPrice" min="1" step="1" inputmode="numeric" ${list ? `max="${Math.round(list)}"` : ''}></label>
      <label class="sew-f">Why does the customer want it? <span>required</span><textarea id="sewBpReason" rows="2" placeholder="e.g. competitor offer, budget limit, repeat customer"></textarea></label>
      <div class="sew-actions"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="sewBpSend">Send for approval</button></div>`);
    d.q('[data-x]').onclick = d.close;
    d.q('#sewBpSend').onclick = async () => {
      const price = Math.round(Number(d.q('#sewBpPrice').value)); const reason = d.q('#sewBpReason').value.trim();
      if (!(price > 0)) return d.say('Enter the customer\'s price.', 'error');
      if (reason.length < 4) return d.say('Give the reason in a few words.', 'error');
      d.q('#sewBpSend').disabled = true;
      try {
        const saved = await api(`/quotations/${encodeURIComponent(q.id)}`, { method: 'PATCH', body: { expected_price: String(price), expected_price_reason: reason, change_reason: `Customer asked for ${price}: ${reason}` } });
        d.close(); note(`Sent to ${approverName(saved)} for a revised price. You will be notified.`, 'ok'); if (done) done();
      } catch (e) { d.q('#sewBpSend').disabled = false; d.say(e.message || 'Could not send the request.', 'error'); }
    };
  }

  async function openProforma(q, lead, done) {
    const l = lead || {};
    let info = { proforma_invoices: [], quotations: [] };
    try { info = await api(`/proforma-invoices?lead_id=${encodeURIComponent(l.id || q.lead_id)}`); } catch (_) { /* shown below */ }
    const quote = (info.quotations || []).find((x) => x.id === q.id) || {};
    const existing = (info.proforma_invoices || []).filter((p) => p.quotation_id === q.id);
    const party = [l.company || l.name, l.company && l.name && l.company !== l.name ? `Attn: ${l.name}` : '', l.city ? `${l.city}${l.state ? `, ${l.state}` : ''}` : '', l.phone ? `Ph: ${l.phone}` : ''].filter(Boolean).join('\n');
    const d = dialog(`Proforma invoice · ${q.id}`, `
      ${existing.length ? `<div class="sew-list">${existing.map((p) => `<div class="sew-row"><b>${esc(p.pi_number)}</b><span>${esc(p.status === 'cancelled' ? 'Cancelled' : `Total ${inr(p.grand_total)} · received ${inr(p.payment_received)} · balance ${inr(p.balance)}`)}</span>
        <a class="btn btn-ghost btn-sm" href="${esc(p.pdf_url)}" target="_blank" rel="noopener">View PDF</a></div>`).join('')}</div>` : ''}
      ${quote.proforma_block_reason ? `<p class="sew-warn">${esc(quote.proforma_block_reason)}.</p>` : `
      <p class="sew-sub">Lines and prices come from the approved quotation; packing ${esc(info.settings ? info.settings.packing_pct : '')}% and GST are added, and payments recorded by Accounts are shown as received.</p>
      <label class="sew-f">Consignee (ship to): name, full address, phone <span>required</span><textarea id="sewPiShip" rows="4">${esc(party)}</textarea></label>
      <label class="sew-check"><input type="checkbox" id="sewPiSame" checked> Buyer (bill to) is the same</label>
      <label class="sew-f" id="sewPiBillWrap" hidden>Buyer (bill to)<textarea id="sewPiBill" rows="4">${esc(party)}</textarea></label>
      <div class="sew-grid"><label class="sew-f">Buyer GSTIN<input id="sewPiGst" maxlength="15" value="${esc(l.gst_number || '')}"></label>
        <label class="sew-f">Buyer's order no.<input id="sewPiPo" maxlength="60"></label><label class="sew-f">Order date<input id="sewPiPoDate" type="date"></label></div>
      <div class="sew-actions"><button type="button" class="btn btn-ghost" data-x>Close</button><button type="button" class="btn btn-primary" id="sewPiIssue">Issue proforma invoice</button></div>`}`, { wide: true });
    const x = d.q('[data-x]'); if (x) x.onclick = d.close;
    const same = d.q('#sewPiSame'); if (same) same.onchange = () => { d.q('#sewPiBillWrap').hidden = same.checked; };
    const btn = d.q('#sewPiIssue');
    if (btn) btn.onclick = async () => {
      const ship = d.q('#sewPiShip').value.trim();
      if (ship.length < 10) return d.say('Enter the consignee name and full address.', 'error');
      btn.disabled = true;
      try {
        const r = await api('/proforma-invoices', { method: 'POST', body: { quotation_id: q.id, consignee: ship, buyer: same.checked ? ship : d.q('#sewPiBill').value.trim(),
          buyer_gstin: d.q('#sewPiGst').value.trim(), buyer_order_no: d.q('#sewPiPo').value.trim(), buyer_order_date: d.q('#sewPiPoDate').value } });
        d.close(); note(`Proforma invoice ${r.proforma.pi_number} issued.`, 'ok');
        window.open(r.proforma.pdf_url, '_blank', 'noopener'); if (done) done(r.proforma);
      } catch (e) { btn.disabled = false; d.say(e.message || 'Could not issue the proforma invoice.', 'error'); }
    };
  }

  // ---------------------------------------------------------------- 3. customer visit request -> nearest Sales Engineer
  function locationHelp() { return 'Paste the Google Maps link or WhatsApp location the customer shared, or type latitude, longitude (e.g. 12.9716, 77.5946).'; }
  async function openVisitRequest(leadId) {
    const leads = (typeof cache !== 'undefined' && cache && Array.isArray(cache.leads)) ? cache.leads.filter((l) => !['won', 'lost'].includes(l.status)) : [];
    const d = dialog('Customer asked for a visit', `
      <label class="sew-f">Enquiry<select id="sewVrLead">${leads.map((l) => `<option value="${esc(l.id)}" ${l.id === leadId ? 'selected' : ''}>${esc(l.company || l.name)} · ${esc(l.city || l.state || '')}</option>`).join('')}</select></label>
      <label class="sew-f">Customer location <span>required</span><input id="sewVrLoc" placeholder="Google Maps link or 12.97, 77.59"><small>${esc(locationHelp())}</small></label>
      <div class="sew-grid"><label class="sew-f">Visit date<input id="sewVrDate" type="date" value="${todayIso()}"></label>
        <label class="sew-f">Note for the engineer<input id="sewVrNote" maxlength="300" placeholder="what the customer wants to see"></label></div>
      <div id="sewVrList" class="sew-list"></div>
      <div class="sew-actions"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-outline" id="sewVrFind">Find nearest</button>
        <button type="button" class="btn btn-primary" id="sewVrBook" disabled>Assign visit</button></div>`, { wide: true });
    d.q('[data-x]').onclick = d.close;
    // 18 Dec 2026 (Batch 1, B21): the system proposes who goes, with the same rule the server uses (the customer's own
    // engineer first when they are about as near). assign_to is sent only when the person picks somebody else.
    let chosen = null; let picked = false;
    const gate = async () => {
      if (!isSE()) return; const id = d.q('#sewVrLead').value; if (!id) return;
      try { const r = await api(`/field-assign/saved-location?lead_id=${encodeURIComponent(id)}`); if (id !== d.q('#sewVrLead').value) return;
        const bad = r && r.requirement_ok === false; d.q('#sewVrFind').disabled = bad; if (bad) d.q('#sewVrBook').disabled = true;
        d.say(bad ? 'Record what the customer needs first (product, pack size or model): open the customer and fill Requirements. Then book the visit.' : '', bad ? 'error' : ''); } catch (_) { /* the server checks again */ }
    };
    d.q('#sewVrLead').addEventListener('change', () => { d.q('#sewVrList').innerHTML = ''; d.q('#sewVrBook').disabled = true; gate(); }); gate();
    d.q('#sewVrFind').onclick = async () => {
      const loc = d.q('#sewVrLoc').value.trim(); if (!loc) return d.say('Enter the customer location.', 'error');
      d.say('Finding the nearest Sales Engineers…');
      try {
        const r = await api(`/field-assign/nearest?role=sales&location=${encodeURIComponent(loc)}&lead_id=${encodeURIComponent(d.q('#sewVrLead').value)}`);
        if (!r.candidates.length) { d.q('#sewVrList').innerHTML = ''; return d.say('No Sales Engineer with a known location nearby (nobody checked in, and no branch location set).', 'error'); }
        const rec = r.candidates.find((c) => Number(c.user_id) === Number(r.recommended_user_id)) || r.candidates[0];
        const top = r.candidates[0]; chosen = rec.user_id; picked = false;
        if (rec !== top) r.candidates = [rec, ...r.candidates.filter((c) => c !== rec)];
        d.q('#sewVrList').innerHTML = r.candidates.map((c, i) => `<label class="sew-row pick"><input type="radio" name="sewVrPick" value="${c.user_id}" ${i === 0 ? 'checked' : ''}>
          <b>${esc(c.name)}</b><span>${c.distance_km} km · ${esc(c.location_source)}${c.on_duty ? ' · on duty' : ''}</span></label>`).join('');
        d.q('#sewVrList').querySelectorAll('input[name=sewVrPick]').forEach((rb) => { rb.onchange = () => { chosen = Number(rb.value); picked = true; }; });
        d.q('#sewVrBook').disabled = false; d.say(rec !== top ? `${rec.name} is suggested: ${r.recommended_reason || 'the customer\'s own engineer'}. Nearest by distance: ${top.name}, ${top.distance_km} km.` : `Nearest: ${top.name}, ${top.distance_km} km (straight line).`, 'ok');
      } catch (e) { d.say(e.message, 'error'); }
    };
    d.q('#sewVrBook').onclick = async () => {
      d.q('#sewVrBook').disabled = true;
      try {
        const r = await api('/field-assign/visit-request', { method: 'POST', body: { lead_id: d.q('#sewVrLead').value, location: d.q('#sewVrLoc').value.trim(), scheduled_date: d.q('#sewVrDate').value, notes: d.q('#sewVrNote').value, assign_to: picked ? chosen : undefined } });
        d.close(); note(`Visit ${r.visit.id} assigned to ${r.assigned_to.name}${r.assigned_to.distance_km != null ? ` (${r.assigned_to.distance_km} km)` : ''}.`, 'ok');
        if (typeof loadSeFieldVisits === 'function') loadSeFieldVisits();
      } catch (e) { d.q('#sewVrBook').disabled = false; d.say(e.message, 'error'); }
    };
  }
  window.openVisitRequest = openVisitRequest;

  function mountVisitButton() {
    const anchor = $('btnSeScheduleVisit'); if (!anchor || $('btnSeVisitRequest')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'btnSeVisitRequest'; b.className = 'btn btn-outline btn-sm';
    b.textContent = 'Customer asked for a visit'; b.onclick = () => openVisitRequest();
    anchor.insertAdjacentElement('afterend', b);
  }

  // ---------------------------------------------------------------- 4. service desk: nearest Service Engineer in the Assign dialog
  function mountNearestService() {
    const modal = $('modalReassignComplaint'); if (!modal || $('sewScNear')) return;
    const grid = modal.querySelector('.form-grid'); if (!grid) return;
    const box = document.createElement('div'); box.className = 'field full'; box.id = 'sewScNear';
    box.innerHTML = `<label for="sewScLoc">Customer location (optional): rank engineers by distance</label>
      <div class="sew-inline"><input id="sewScLoc" placeholder="Google Maps link or 12.97, 77.59"><button type="button" class="btn btn-outline btn-sm" id="sewScFind">Nearest by GPS</button></div>
      <small id="sewScMsg" style="color:var(--ink-soft);display:block;margin-top:4px;">${esc(locationHelp())}</small>`;
    grid.appendChild(box);
    $('sewScFind').onclick = async () => {
      const loc = $('sewScLoc').value.trim(); const msg = $('sewScMsg'); const sel = $('sc_reassign_owner_id');
      if (!loc) { msg.textContent = 'Enter the customer location first.'; return; }
      try {
        const r = await api(`/field-assign/nearest?role=service&location=${encodeURIComponent(loc)}`);
        const dist = new Map(r.candidates.map((c) => [String(c.user_id), c]));
        const opts = [...sel.options].filter((o) => o.value);
        opts.forEach((o) => { const c = dist.get(o.value); o.textContent = o.textContent.replace(/^\d+(\.\d+)? km · /, ''); if (c) o.textContent = `${c.distance_km} km · ${o.textContent}`; });
        opts.sort((a, b) => (dist.has(a.value) ? dist.get(a.value).distance_km : 1e9) - (dist.has(b.value) ? dist.get(b.value).distance_km : 1e9)).forEach((o) => sel.appendChild(o));
        const best = opts.find((o) => dist.has(o.value));
        if (best) { sel.value = best.value; msg.textContent = `Nearest eligible: ${dist.get(best.value).name}, ${dist.get(best.value).distance_km} km (${dist.get(best.value).location_source}). Press Assign Engineer.`; }
        else msg.textContent = 'None of the eligible engineers has a known location today.';
      } catch (e) { msg.textContent = e.message; }
    };
  }

  // ---------------------------------------------------------------- 5. expenses: advances
  // Employee's own Expenses (1 Dec 2026, owner): one strip - waiting for approval (all, and who has it), approved and
  // rejected this month, the advance balance. Each tile filters the claims list below. Managers keep the card below.
  async function renderExpenseStrip(view) {
    let box = $('seAdvances');
    if (!box) { box = document.createElement('div'); box.id = 'seAdvances'; box.className = 'sew-adv'; const top = view.querySelector('.topbar'); if (top) top.insertAdjacentElement('afterend', box); else view.prepend(box); }
    box.classList.add('exp-strip-host');
    let adv = null; let claims = [];
    try { [adv, claims] = await Promise.all([api('/expense-advances').catch(() => null), api('/expenses').catch(() => [])]); } catch (_) { /* shown as empty */ }
    const selfOnly = typeof window.expIsSelfOnly !== 'function' || window.expIsSelfOnly();
    const approver = typeof window.expCanApprove === 'function' && window.expCanApprove();
    claims = (Array.isArray(claims) ? claims : (claims && (claims.expenses || claims.items)) || []);
    if (selfOnly) claims = claims.filter((c) => String(c.user_id) === String(me().id));
    const canAdv = me().role === 'admin' || ['super_admin', 'accounts'].includes(me().tier);
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
    const thisMonth = (c) => String(c.visit_date || '').slice(0, 7) === month;
    const pick = (f) => { const l = claims.filter(f); return { n: l.length, amt: l.reduce((t, c) => t + Number(c.amount || 0), 0) }; };
    const wait = pick((c) => ['pending', 'submitted'].includes(c.status || 'pending'));
    const ok = pick((c) => ['approved', 'paid', 'reimbursed'].includes(c.status) && thisMonth(c));
    const bad = pick((c) => c.status === 'rejected' && thisMonth(c));
    const who = typeof window.expApproverWord === 'function' ? window.expApproverWord() : 'the Super Admin';
    const n = (k) => `${k} claim${k === 1 ? '' : 's'}`;
    const hasAdv = !!(adv && (adv.entries || adv.advances || []).length);
    const bal = hasAdv ? Number(adv.balance_with_employee) : 0;
    const after = hasAdv && adv.totals ? Number(adv.totals.balance_after_pending) : 0;
    const monthName = new Date().toLocaleDateString('en-IN', { month: 'long' });
    box.innerHTML = `<div class="exp-strip" role="group" aria-label="My expenses">
        <button type="button" class="exp-tile wait" data-exp-filter="pending"><span>${approver ? 'Waiting for your approval' : 'Waiting for approval'}</span><b>${inr(wait.amt)}</b><small>${wait.n ? `${n(wait.n)}${approver ? ' to approve or reject' : selfOnly ? ` · with ${esc(who)}` : ` · with ${esc(who)}`}` : 'nothing waiting'}</small></button>
        <button type="button" class="exp-tile ok" data-exp-filter="approved"><span>Approved in ${esc(monthName)}</span><b>${inr(ok.amt)}</b><small>${n(ok.n)}</small></button>
        <button type="button" class="exp-tile bad" data-exp-filter="rejected"><span>Rejected in ${esc(monthName)}</span><b>${inr(bad.amt)}</b><small>${bad.n ? `${n(bad.n)} · see the reason, claim again` : 'none'}</small></button>
        ${canAdv ? `<button type="button" class="exp-tile adv" data-exp-adv="1"><span>Expense advances</span><b>Open</b><small>record advances and see balances</small></button>` : ''}
        <div class="exp-tile adv ${hasAdv && bal < 0 ? 'owed' : ''}" ${canAdv && !hasAdv ? 'hidden' : ''}><span>${hasAdv ? (bal < 0 ? 'Company owes me' : 'Advance balance with me') : 'Advance from the office'}</span><b>${hasAdv ? inr(Math.abs(bal)) : '—'}</b><small>${hasAdv ? `of ${inr(adv.advance_given)} given${adv.expenses_pending ? ` · ${after >= 0 ? `${inr(after)}` : `owes ${inr(-after)}`} after waiting claims` : ''}` : 'no advance given to you'}</small></div>
      </div>
      ${hasAdv ? `<details class="sew-adv-list"><summary>Advance history (${(adv.entries || adv.advances).length})${adv.since ? ` · approved claims from ${esc(adv.since)} are taken from it` : ''}</summary>${(adv.entries || adv.advances).map((a) => `<div class="sew-row${a.cancelled_at ? ' sew-adv-off' : ''}"><b>${a.kind === 'returned' ? '−' : '+'}${inr(a.amount)}</b><span>${esc(a.kind_label || 'Advance given')} · ${esc(a.paid_on)}${a.method ? ` · ${esc(a.method)}` : ''}${a.reference ? ` · ${esc(a.reference)}` : ''}${a.notes ? ` · ${esc(a.notes)}` : ''}${a.cancelled_at ? ` · cancelled: ${esc(a.cancel_reason || '')}` : ''}</span></div>`).join('')}</details>` : ''}`;
    box.querySelectorAll('[data-exp-filter]').forEach((t) => { t.onclick = () => { if (typeof window.setExpenseStatusFilter === 'function') window.setExpenseStatusFilter(t.dataset.expFilter); }; });
    const advBtn = box.querySelector('[data-exp-adv]'); if (advBtn) advBtn.onclick = () => { if (typeof window.openExpenseAdvances === 'function') window.openExpenseAdvances(); };
    // Approvers land on what waits for them.
    if (approver && wait.n && !renderExpenseStrip.landed) { renderExpenseStrip.landed = true; if (typeof window.setExpenseStatusFilter === 'function') window.setExpenseStatusFilter('pending'); }
  }
  async function renderAdvances() {
    const view = $('view-expenses'); if (!view || !me()) return;
    if (typeof window.expSimpleMode === 'function' && window.expSimpleMode()) return renderExpenseStrip(view);
    let box = $('seAdvances');
    if (!box) { box = document.createElement('div'); box.id = 'seAdvances'; box.className = 'sew-adv'; const top = view.querySelector('.topbar'); if (top) top.insertAdjacentElement('afterend', box); else view.prepend(box); }
    try {
      const s = await api('/expense-advances');
      const showOwn = s.advance_given > 0 || isSE() || tier() === 'service_engineer';
      box.innerHTML = `${showOwn ? `<div class="sew-adv-cards">
          <div><span>Advance given to me</span><b>${inr(s.advance_given)}</b></div>
          <div><span>Expenses approved</span><b>${inr(s.expenses_approved)}</b></div>
          <div><span>Waiting for approval</span><b>${inr(s.expenses_pending)}</b></div>
          <div class="${s.balance_with_employee < 0 ? 'owed' : ''}"><span>${s.balance_with_employee < 0 ? 'Company owes me' : 'Balance remaining with me'}</span><b>${inr(Math.abs(s.balance_with_employee))}</b>${s.expenses_pending && s.totals ? `<small>${s.totals.balance_after_pending >= 0 ? `${inr(s.totals.balance_after_pending)} after pending claims` : `company owes ${inr(-s.totals.balance_after_pending)} after pending claims`}</small>` : ''}</div></div>
        ${(s.entries || s.advances).length ? `<details class="sew-adv-list"><summary>Advance history (${(s.entries || s.advances).length})${s.since ? ` · claims from ${esc(s.since)} count` : ''}</summary>${(s.entries || s.advances).map((a) => `<div class="sew-row${a.cancelled_at ? ' sew-adv-off' : ''}"><b>${a.kind === 'returned' ? '−' : '+'}${inr(a.amount)}</b><span>${esc(a.kind_label || 'Advance given')} · ${esc(a.paid_on)}${a.method ? ` · ${esc(a.method)}` : ''}${a.reference ? ` · ${esc(a.reference)}` : ''}${a.notes ? ` · ${esc(a.notes)}` : ''}${a.cancelled_at ? ` · cancelled: ${esc(a.cancel_reason || '')}` : ''}</span></div>`).join('')}</details>` : ''}` : ''}
        ${s.can_record ? '<button type="button" class="btn btn-outline btn-sm" id="sewAdvRecord">Expense advances (record / balances)</button>' : ''}`;
      // 1 Dec 2026: Super Admin / Accounts record advances on the Expense advances screen (types, cancel, everyone's balance).
      const rec = $('sewAdvRecord'); if (rec) rec.onclick = () => (typeof window.openExpenseAdvances === 'function' && document.querySelector('#navList .nav-item[data-view="expadvances"]') ? window.openExpenseAdvances() : recordAdvance());
    } catch (_) { box.innerHTML = ''; }
  }
  async function recordAdvance() {
    let people = [];
    try { const r = await api('/auth/users'); people = (Array.isArray(r) ? r : (r.users || [])).filter((u) => ['sales_engineer', 'service_engineer'].includes(u.tier) && u.is_active !== 0); } catch (_) { /* empty list */ }
    const d = dialog('Record an expense advance', `
      <label class="sew-f">Employee<select id="sewAdvUser">${people.map((u) => `<option value="${u.id}">${esc(u.name)} · ${esc(u.tier === 'service_engineer' ? 'Service Engineer' : 'Sales Engineer')}${u.state ? ` · ${esc(u.state)}` : ''}</option>`).join('')}</select></label>
      <div class="sew-grid"><label class="sew-f">Amount (₹)<input id="sewAdvAmt" type="number" min="1" step="1"></label><label class="sew-f">Paid on<input id="sewAdvDate" type="date" value="${todayIso()}"></label></div>
      <div class="sew-grid"><label class="sew-f">Paid by<select id="sewAdvMethod"><option>Bank transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option></select></label><label class="sew-f">Reference<input id="sewAdvRef" maxlength="80" placeholder="UTR / cheque no."></label></div>
      <label class="sew-f">Purpose<input id="sewAdvNotes" maxlength="300" placeholder="e.g. Kerala trip 3-5 Nov"></label>
      <div class="sew-actions"><button type="button" class="btn btn-ghost" data-x>Cancel</button><button type="button" class="btn btn-primary" id="sewAdvSave">Save advance</button></div>`);
    d.q('[data-x]').onclick = d.close;
    d.q('#sewAdvSave').onclick = async () => {
      d.q('#sewAdvSave').disabled = true;
      try {
        await api('/expense-advances', { method: 'POST', body: { user_id: Number(d.q('#sewAdvUser').value), amount: Number(d.q('#sewAdvAmt').value), paid_on: d.q('#sewAdvDate').value, method: d.q('#sewAdvMethod').value, reference: d.q('#sewAdvRef').value, notes: d.q('#sewAdvNotes').value } });
        d.close(); note('Advance recorded. The employee sees it on their Expenses screen.', 'ok'); renderAdvances();
      } catch (e) { d.q('#sewAdvSave').disabled = false; d.say(e.message, 'error'); }
    };
  }
  window.renderSeAdvances = renderAdvances;

  // ---------------------------------------------------------------- 6. Dealers menu only when the SE has dealers
  let dealersChecked = false;
  async function gateDealers() {
    if (dealersChecked || !isSE()) return; const btn = $('seNavDealers'); if (!btn) return;
    dealersChecked = true;
    try {
      const r = await api('/dealers'); const list = Array.isArray(r) ? r : (r.dealers || r.items || []);
      if (!list.length) btn.style.display = 'none';
    } catch (_) { /* keep the menu when unsure */ }
  }

  // ---------------------------------------------------------------- 7. Setup: proforma invoice settings (Super Admin)
  async function mountProformaSettings() {
    // Beside the letterhead form (quote-letterhead-ui.js redraws #qlhRoot itself).
    const host = $('setup-panel-letterhead'); if (!host || $('sewPiSettings') || !host.offsetParent) return;
    let r; try { r = await api('/proforma-invoices/settings'); } catch (_) { return; }
    if ($('sewPiSettings')) return;
    const s = r.settings; const ro = r.can_edit ? '' : 'disabled';
    const card = document.createElement('section'); card.id = 'sewPiSettings'; card.className = 'card'; card.style.cssText = 'margin-top:16px;padding:16px;';
    card.innerHTML = `<h3 style="margin:0 0 4px;font-size:15px;">Proforma invoice</h3>
      <p class="sew-sub" style="margin-bottom:10px;">Numbering, packing charge and the terms printed on every proforma invoice. Company name, address, GSTIN, bank and signatory come from the letterhead above.</p>
      <div class="sew-grid"><label class="sew-f">Number prefix<input id="sewPisPrefix" value="${esc(s.prefix)}" ${ro}></label>
        <label class="sew-f">Next number<input id="sewPisNext" type="number" min="1" value="${esc(s.next_number)}" ${ro}><small>Next PI: ${esc(s.prefix)}${esc(String(s.next_number).padStart(4, '0'))}</small></label>
        <label class="sew-f">Packing charges (%)<input id="sewPisPack" type="number" min="0" max="20" step="0.1" value="${esc(s.packing_pct)}" ${ro}></label></div>
      <div class="sew-grid"><label class="sew-f">Mode / terms of payment<input id="sewPisMode" value="${esc(s.mode_of_payment)}" ${ro}></label>
        <label class="sew-f">Dispatched through<input id="sewPisVia" value="${esc(s.dispatched_through)}" ${ro}></label>
        <label class="sew-f">Destination<input id="sewPisDest" value="${esc(s.destination)}" ${ro}></label></div>
      <label class="sew-f">Terms and conditions (one per line; {works_city} is filled from the letterhead)<textarea id="sewPisTerms" rows="5" ${ro}>${esc((s.terms || []).join('\n'))}</textarea></label>
      <label class="sew-f">Declaration<textarea id="sewPisDecl" rows="2" ${ro}>${esc(s.declaration)}</textarea></label>
      <p class="sew-f" style="margin:10px 0 4px;"><b>Pay by UPI</b> (optional): printed on the proforma invoice and added to its WhatsApp / e-mail message as a tap-to-pay link, only when the amount due is within the UPI limit. Larger amounts go by NEFT / RTGS.</p>
      <div class="sew-grid"><label class="sew-f">Company UPI ID<input id="sewPisUpi" placeholder="e.g. technopac@okhdfcbank" value="${esc(s.upi_id || '')}" ${ro}></label>
        <label class="sew-f">Payee name shown in the UPI app<input id="sewPisUpiName" placeholder="the company name" value="${esc(s.upi_payee_name || '')}" ${ro}></label>
        <label class="sew-f">UPI limit per payment (₹)<input id="sewPisUpiMax" type="number" min="1" step="1" value="${esc(s.upi_max_amount || 100000)}" ${ro}></label></div>
      ${r.can_edit ? '<div class="sew-actions"><span class="sew-msg" id="sewPisMsg"></span><button type="button" class="btn btn-primary" id="sewPisSave">Save proforma settings</button></div>' : ''}`;
    host.appendChild(card);
    const save = $('sewPisSave');
    if (save) save.onclick = async () => {
      const msg = $('sewPisMsg'); save.disabled = true;
      try {
        await api('/proforma-invoices/settings', { method: 'PUT', body: { prefix: $('sewPisPrefix').value, next_number: Number($('sewPisNext').value), packing_pct: Number($('sewPisPack').value),
          mode_of_payment: $('sewPisMode').value, dispatched_through: $('sewPisVia').value, destination: $('sewPisDest').value, terms: $('sewPisTerms').value.split('\n'), declaration: $('sewPisDecl').value,
          upi_id: $('sewPisUpi').value.trim(), upi_payee_name: $('sewPisUpiName').value.trim(), upi_max_amount: Number($('sewPisUpiMax').value) || 100000 } });
        msg.textContent = 'Saved.'; msg.className = 'sew-msg ok';
      } catch (e) { msg.textContent = e.message; msg.className = 'sew-msg error'; }
      save.disabled = false;
    };
  }

  // ---------------------------------------------------------------- 8. one way to log a call
  // Lead Actions keeps the record (history, visits, documents, quotations); for people with the Quick Call card its
  // "Log Call Outcome" tab is a single button to that card, so there is one call screen, not two.
  function wrapLeadActions() {
    const orig = window.openLeadActions;
    if (typeof orig !== 'function' || orig.sewWrapped) return;
    const full = async function (leadId) {
      const r = await orig.apply(this, arguments);
      try { useQuickForCalls(leadId); } catch (_) { /* never block the record */ }
      return r;
    };
    // 18 Dec 2026 (Batch 2, D1 approved): a Sales Engineer has ONE customer window. Every button that used to open the full
    // enquiry window (enquiry lists, My Day "review", Overdue first contact, quotations / orders tables...) opens the
    // customer workspace instead, which now holds what only the full window had. Other roles keep the full window.
    const wrapped = function (leadId) {
      if (seWorkspaceUser() && typeof window.openQuickCall === 'function') return window.openQuickCall(leadId);
      return full.apply(this, arguments);
    };
    wrapped.sewWrapped = true; full.sewWrapped = true;
    window.openLeadActionsFull = full; // the full enquiry window, for roles that keep it (never shown to a Sales Engineer)
    window.openLeadActions = wrapped;
    // The customer-name links in the Quotations / Orders tables call openCustomer360, an alias app.js took of the
    // original function before this wrapper existed: point it at the same single window.
    const c360 = window.openCustomer360;
    if (typeof c360 === 'function' && !c360.sewWrapped) {
      const c360w = function (leadId) { if (seWorkspaceUser() && typeof window.openQuickCall === 'function') return window.openQuickCall(leadId); return c360.apply(this, arguments); };
      c360w.sewWrapped = true; window.openCustomer360 = c360w;
    }
  }
  function seWorkspaceUser() {
    const u = typeof currentUser !== 'undefined' ? currentUser : null;
    return !!u && u.tier === 'sales_engineer' && !(window._myPanels && window._myPanels.calling === false);
  }
  window.seWorkspaceUser = seWorkspaceUser;
  function useQuickForCalls(leadId) {
    const section = $('la_call_outcome_section'); if (!section) return;
    const on = typeof window.canUseQuickCall === 'function' && window.canUseQuickCall();
    let panel = $('sewLaQuick');
    if (!panel) {
      panel = document.createElement('div'); panel.id = 'sewLaQuick'; panel.className = 'sew-la-quick';
      section.parentNode.insertBefore(panel, section);
    }
    panel.hidden = !on; section.style.display = on ? 'none' : '';
    if (!on) return;
    panel.innerHTML = `<div><b>Log a call</b><span>Record how the call went and the next step: quotation, visit or call-back, with your remarks.</span></div>
      <button type="button" class="btn btn-primary" id="sewLaQuickBtn">Log call</button>`;
    $('sewLaQuickBtn').onclick = () => {
      if (typeof closeModal === 'function') closeModal('modalLeadActions');
      window.openQuickCall(leadId);
    };
  }

  // ---------------------------------------------------------------- 9. "Open": a simple customer card
  // What a Sales Engineer needs while talking to the customer, on one short screen: who they are, what they want, where
  // the enquiry stands, what happened last, their quotations, and the next step. "All details" opens the full record.
  const OUTCOME_LABEL = { interested: 'Interested', quote_required: 'Wants a quotation', quotation_requested: 'Wants a quotation', callback: 'Asked to call later',
    busy_callback: 'Busy, call later', rnr: "Didn't pick up", no_answer: "Didn't pick up", switched_off: 'Switched off', not_reachable: 'Not reachable',
    not_interested: 'Not interested', wrong_number: 'Wrong number', followup_required: 'Follow-up needed', will_buy_later: 'Will buy later' };
  const ACTION_LABEL = { call: 'Call', visit: 'Visit', meeting: 'Meeting', whatsapp: 'WhatsApp', email: 'Email', proforma: 'Proforma invoice', note: 'Note' };
  const when = (ts) => { const n = Number(ts); if (!n) return ''; const d = new Date(n);
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); };

  function cardShell() {
    let o = $('sewCustOverlay');
    if (!o) {
      o = document.createElement('div'); o.id = 'sewCustOverlay'; o.className = 'qq-overlay sew-cust-overlay'; o.hidden = true;
      o.innerHTML = '<section class="qq-panel" role="dialog" aria-modal="true" aria-labelledby="sewCustTitle"><div id="sewCustBody"></div></section>';
      o.addEventListener('click', (e) => { if (e.target === o) closeCustomerCard(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !o.hidden) closeCustomerCard(); });
      document.body.appendChild(o);
    }
    return o;
  }
  function closeCustomerCard() { const o = $('sewCustOverlay'); if (o) o.hidden = true; document.body.classList.remove('qq-open'); }

  const BASIS = { state_fallback: 'State-Level Fallback (city not provided)', all_cities: 'All Cities coverage (city not provided)', 'city:general': 'General Machine Enquiry',
    'state_fallback:general': 'General Machine Enquiry · State-Level Fallback', 'all_cities:general': 'General Machine Enquiry · All Cities' };
  const MACHINES = ['Auto Pouch Packing Machine', 'Filling Machine', 'Labeling Machine', 'Capping Machine', 'Carton Sealer', 'Shrink Wrap Machine', 'Not Sure / Need Guidance', 'Others — Machine Not Listed'];
  async function openCustomerCard(leadId) {
    // Batch 2 (D1): the Sales Engineer's "Open" is the customer workspace; this short card stays for the other calling roles.
    if (seWorkspaceUser() && typeof window.openQuickCall === 'function') return window.openQuickCall(leadId);
    const o = cardShell(); o.hidden = false; document.body.classList.add('qq-open');
    const body = $('sewCustBody'); body.innerHTML = '<div class="qq-loading">Loading…</div>';
    try {
      const [leadRes, actions, quotes, stage] = await Promise.all([
        api(`/leads/${encodeURIComponent(leadId)}`),
        api(`/leads/${encodeURIComponent(leadId)}/actions`).catch(() => []),
        api('/quotations').catch(() => []),
        api(`/sales-pipeline/stages?ids=${encodeURIComponent(leadId)}`).catch(() => ({ stages: {} })),
      ]);
      const l = leadRes.lead || leadRes;
      const qs = (Array.isArray(quotes) ? quotes : []).filter((q) => q.lead_id === l.id).slice(0, 4);
      const st = stage.stages && stage.stages[l.id];
      const digits = String(l.phone || '').replace(/\D/g, ''); const wa = digits.length === 10 ? `91${digits}` : digits;
      const last = (Array.isArray(actions) ? actions : []).slice(0, 5);
      const cb = Number(l.callback_at);
      const canTech = typeof canEnterTechData === 'function' && canEnterTechData();
      body.innerHTML = `
        <div class="qq-head"><div><h2 id="sewCustTitle">${esc(l.company || l.name)}</h2>
          <p class="qq-sub">${esc([l.company && l.name !== l.company ? l.name : '', [l.city, l.state].filter(Boolean).join(', '), l.id].filter(Boolean).join(' · '))}</p></div>
          <button type="button" class="qq-x" aria-label="Close">×</button></div>
        <div class="sew-cust-top">
          ${st ? `<span class="sew-stage">${esc(st.label)}</span>` : ''}
          ${l.disposition ? `<span class="sew-tag">Last call: ${esc(OUTCOME_LABEL[l.disposition] || l.disposition)}</span>` : '<span class="sew-tag">Not called yet</span>'}
          ${cb ? `<span class="sew-tag ${cb <= Date.now() ? 'due' : ''}">Call-back ${esc(when(cb))}</span>` : ''}
        </div>
        <div class="sew-cust-actions">
          <button type="button" class="btn btn-primary" id="sewCustCall">Log call</button>
          ${wa && l.disposition !== 'wrong_number' ? `<a class="btn btn-ghost" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
          <button type="button" class="btn btn-ghost" id="sewCustVisit">Book a visit</button>
        </div>
        <section class="qq-section"><h3>What they need</h3>
          <dl class="sew-facts">
            <dt>Phone</dt><dd>${esc(l.phone || '—')}</dd>
            <dt>Requirement</dt><dd>${esc(l.product || l.category || '—')}${l.machine_requirement === 'not_sure' || l.machine_requirement === 'others' ? ` <span class="enq-mreq" data-mreq>${esc(l.machine_requirement === 'not_sure' ? 'Machine requirement: Not Sure / Need Guidance' : 'Machine requirement: Others — Machine Not Listed')}</span>` : ''}${l.machine_description && l.machine_description !== l.product ? `<br><small>Customer's words: ${esc(l.machine_description)}</small>` : ''}</dd>
            <dt>City</dt><dd data-city-fact>${l.city ? esc(l.city) : '<span class="enq-mreq">City: Not provided</span>'}${Number(l.name_missing) === 1 ? ' <span class="enq-mreq">Customer name not provided</span>' : ''}</dd>
            ${BASIS[l.assignment_basis] ? `<dt>Assigned by</dt><dd data-basis-fact><span class="enq-mreq is-info">${esc(BASIS[l.assignment_basis])}</span></dd>` : ''}
            ${l.coverage_mismatch ? `<dt>Coverage</dt><dd><span class="enq-mreq">${esc(l.coverage_mismatch)}</span></dd>` : ''}
            ${l.notes ? `<dt>Notes</dt><dd>${esc(String(l.notes).slice(0, 300))}</dd>` : ''}
            <dt>Source</dt><dd>${esc(l.source || '—')}${l.assigned_at ? ` · assigned ${esc(when(l.assigned_at))}` : ''}</dd>
          </dl>
          ${canTech ? '<button type="button" class="btn btn-ghost btn-sm" id="sewCustTech">Machine requirement sheet</button>' : ''}
          <details class="sew-upd" id="sewUpd"><summary>Update details from the customer</summary>
            <form id="sewUpdF" class="sew-upd-f">
              <label>Machine<select name="product"><option value="">Keep: ${esc(l.product || 'not set')}</option>${MACHINES.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
              <label>Machine in the customer's words<input name="machine_description" maxlength="500" value="${esc(l.machine_description || '')}"></label>
              <label>City<input name="city" maxlength="60" value="${esc(l.city || '')}" placeholder="City the customer is in"></label>
              ${Number(l.name_missing) === 1 ? '<label>Customer name<input name="name" maxlength="120"></label>' : ''}
              <label>Company<input name="company" maxlength="160" value="${esc(l.company || '')}"></label>
              <button type="submit" class="btn btn-primary btn-sm">Save details</button> <span class="sew-upd-msg" role="status"></span>
            </form></details>
          <div class="sew-ref"><button type="button" class="btn btn-ghost btn-sm" data-ref="amc">+ AMC Request</button> <button type="button" class="btn btn-ghost btn-sm" data-ref="spares">+ Spare Parts Request</button>
            <form class="sew-ref-f" hidden><label><span data-ref-title>Requirement</span> (optional)<textarea name="requirement" rows="2" maxlength="1000" placeholder="What the customer asked for, if known"></textarea></label><button type="submit" class="btn btn-primary btn-sm">Send to the right team</button> <span class="sew-ref-msg" role="status"></span></form></div>
        </section>
        <section class="qq-section"><h3>Last activity</h3>
          ${last.length ? `<ol class="sew-timeline">${last.map((a) => `<li><b>${esc(ACTION_LABEL[a.type] || a.type)}${a.disposition ? ` · ${esc(OUTCOME_LABEL[a.disposition] || a.disposition)}` : ''}</b>
            <span>${esc(when(a.created_at))}${a.user_name ? ` · ${esc(a.user_name)}` : ''}</span>${a.notes ? `<p>${esc(String(a.notes).slice(0, 220))}</p>` : ''}</li>`).join('')}</ol>` : '<p class="qq-empty">Nothing recorded yet.</p>'}
        </section>
        <section class="qq-section"><h3>Quotations</h3>
          ${qs.length ? qs.map((q) => `<div class="sew-row"><b>${esc(q.id)}</b><span>${inr(q.total_amount || q.amount)} · ${esc(q.approval_status === 'pending' ? 'waiting for approval' : (q.status || ''))}</span>
            <a class="btn btn-ghost btn-sm" href="/api/quotations/${encodeURIComponent(q.id)}/pdf" target="_blank" rel="noopener">PDF</a></div>`).join('') : '<p class="qq-empty">None yet. Use Log call to prepare one.</p>'}
        </section>
        <div class="sew-cust-foot"><button type="button" class="btn btn-ghost btn-sm" id="sewCustAll">All details (history, documents, AMC, orders)</button></div>`;
      body.querySelector('.qq-x').onclick = closeCustomerCard;
      $('sewCustCall').onclick = () => { closeCustomerCard(); window.openQuickCall(l.id); };
      $('sewCustVisit').onclick = () => { closeCustomerCard(); if (typeof window.openSeScheduleVisitModal === 'function') window.openSeScheduleVisitModal(l.id); };
      const tech = $('sewCustTech'); if (tech) tech.onclick = () => { closeCustomerCard(); window.openTechData(l.id); };
      $('sewCustAll').onclick = () => { closeCustomerCard(); window.openLeadActions(l.id); };
      // 13 Dec 2026 (startup automation brief s12, s15): record what was learnt; refer AMC / spare parts to their desks.
      const uf = $('sewUpdF'); if (uf) uf.onsubmit = async (e) => {
        e.preventDefault(); const f = e.currentTarget.elements; const msg = uf.querySelector('.sew-upd-msg'); const body = {};
        if (f.product.value) body.product = f.product.value;
        if (f.machine_description.value.trim() !== String(l.machine_description || '')) body.machine_description = f.machine_description.value.trim();
        if (f.city.value.trim() && f.city.value.trim() !== String(l.city || '')) body.city = f.city.value.trim();
        if (f.name && f.name.value.trim()) body.name = f.name.value.trim();
        if (f.company.value.trim() !== String(l.company || '')) body.company = f.company.value.trim();
        if (!Object.keys(body).length) { msg.textContent = 'Nothing changed.'; return; }
        try { const r = await api(`/leads/${encodeURIComponent(l.id)}/requirement-update`, { method: 'POST', body });
          msg.textContent = r.coverage_mismatch ? `Saved. Note: ${r.coverage_mismatch}` : 'Saved.'; setTimeout(() => openCustomerCard(l.id), r.coverage_mismatch ? 2500 : 600);
        } catch (er) { msg.textContent = er.message || 'Not saved.'; }
      };
      const rf = body.querySelector('.sew-ref-f'); let refType = null;
      body.querySelectorAll('[data-ref]').forEach((b) => { b.onclick = () => { refType = b.dataset.ref; rf.hidden = false; rf.querySelector('[data-ref-title]').textContent = refType === 'amc' ? 'AMC requirement' : 'Spare parts needed'; rf.querySelector('textarea').focus(); }; });
      if (rf) rf.onsubmit = async (e) => {
        e.preventDefault(); const msg = rf.querySelector('.sew-ref-msg');
        try { const r = await api(`/leads/${encodeURIComponent(l.id)}/referral`, { method: 'POST', body: { type: refType, requirement: rf.elements.requirement.value.trim() } });
          msg.textContent = `${r.duplicate ? 'Already sent' : 'Sent'}: ${r.reference} → ${r.routed_to}${r.status ? ` (${r.status})` : ''}. They will contact the customer.`; rf.elements.requirement.value = '';
        } catch (er) { msg.textContent = er.message || 'Not sent.'; }
      };
    } catch (e) {
      body.innerHTML = `<div class="qq-head"><h2 id="sewCustTitle">Enquiry</h2><button type="button" class="qq-x" aria-label="Close">×</button></div><p class="qq-msg error">${esc(e.message || 'Could not open the enquiry.')}</p>`;
      body.querySelector('.qq-x').onclick = closeCustomerCard;
    }
  }
  window.openCustomerCard = openCustomerCard;
  window.closeCustomerCard = closeCustomerCard;

  // ---------------------------------------------------------------- 10. one-tap calling (owner, 30 Oct 2026)
  // Tapping a customer's number places the call from the dialer panel (app.js, POST /api/telephony/click-to-call). When the
  // call ends the Log call card opens for that customer, with "Didn't pick up" chosen when it was not answered or busy,
  // so the outcome is always recorded in one place. With no telephony provider, a phone opens its own dialer and the Log
  // call card opens with the number; a computer shows the Log call card with "Call from my phone". The same flow works
  // unchanged once a provider (Exotel / Knowlarity) is switched on.
  const NOT_ANSWERED = new Set(['BUSY', 'NO_ANSWER', 'FAILED', 'CANCELLED']);
  const handled = new Set();
  const isPhone = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  function dialerLead() { try { return (typeof activeDialerContext !== 'undefined' && activeDialerContext) || {}; } catch (_) { return {}; } }
  function toLogCall(outcome, note, phoneOnly) {
    const ctx = dialerLead(); const lead = ctx.lead; if (!lead || !lead.id) return;
    if (typeof window.canUseQuickCall !== 'function' || !window.canUseQuickCall()) return;
    const key = `${ctx.callId || 'nocall'}|${lead.id}|${outcome || ''}`; if (handled.has(key)) return; handled.add(key);
    setTimeout(() => {
      if (typeof window.closeCrmDialerWidget === 'function') window.closeCrmDialerWidget();
      window.openQuickCall(lead.id, { outcome, note, phoneOnly: !!phoneOnly });
    }, 900);
  }
  function wrapDialer() {
    const orig = window.setDialerState;
    if (typeof orig !== 'function' || orig.sewWrapped) return;
    const wrapped = function (state, data) {
      const r = orig.apply(this, arguments);
      try {
        const d = data || {}; const ctx = dialerLead();
        if (state === 'COMPLETED') toLogCall(null, `Call ended${d.duration ? ` (${Math.round(Number(d.duration) / 60) || '<1'} min)` : ''}. Choose how it went.`);
        else if (NOT_ANSWERED.has(state)) toLogCall(state === 'BUSY' ? 'busy_callback' : 'rnr', `The call was not answered (${String(state).replace('_', ' ').toLowerCase()}). Choose a call-back time, or leave it empty and the CRM sets the next try in office hours.`);
        // No provider, or telephony not switched on for this person: dial from the phone, record it here.
        else if ((state === 'NOT_CONFIGURED' || state === 'DISABLED_FOR_USER') && ctx.phone) {
          if (isPhone()) { const digits = String(ctx.phone).replace(/\D/g, ''); window.location.href = `tel:${digits.length === 10 ? `+91${digits}` : `+${digits}`}`; }
          toLogCall(null, isPhone() ? 'Calling from your phone. Come back here to record how it went.' : `Dial ${ctx.phone} from your phone, then record how it went.`, true);
        }
      } catch (_) { /* never break the dialer */ }
      return r;
    };
    wrapped.sewWrapped = true;
    window.setDialerState = wrapped;
  }

  // ---------------------------------------------------------------- Enquiries: one filter row
  // Search and the quick filter stay; status, state, product, source and "scheduled for later" go behind a Filters
  // button (owner, 30 Oct 2026). The controls are moved, not copied, so their ids and listeners are unchanged.
  function mountEnquiryFilters() {
    if (!document.body.classList.contains('se-workspace') || $('sewLeadMore')) return;
    const bars = document.querySelectorAll('#leadsDesktopFilters > .toolbar'); const main = bars[0]; const more = bars[1];
    const quick = $('leadQuickFilter'); if (!main || !more || !quick) return;
    more.classList.add('sew-more-filters'); more.hidden = true; if (!more.id) more.id = 'sewLeadMoreBar';
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'sewLeadMore'; btn.className = 'btn btn-ghost sew-more-btn';
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', more.id);
    const card = more.classList.contains('enq-row-fields'); // 13 Dec 2026 filter card: labelled fields, own rows
    if (card) {
      // Search and the quick view stay on the top row; the labelled filters fold behind "Filters" as before.
      const quickField = quick.closest('.enq-field') || quick; const search = document.querySelector('#leadsDesktopFilters .lead-search');
      if (search) search.insertAdjacentElement('afterend', quickField); else main.insertBefore(quickField, main.firstChild);
      quickField.insertAdjacentElement('afterend', btn);
    } else {
      [$('leadStatusFilter'), $('showScheduled') && $('showScheduled').closest('label')].forEach((el) => { if (el) more.insertBefore(el, more.firstChild); });
      quick.insertAdjacentElement('afterend', btn);
    }
    const ids = ['leadStatusFilter', 'leadStateFilter', 'leadProductFilter', 'leadSourceFilter', 'leadOwnerSelect', 'leadCityFilter'];
    const label = () => {
      const n = ids.filter((id) => $(id) && $(id).value).length + ($('showScheduled') && $('showScheduled').checked ? 1 : 0);
      btn.innerHTML = `Filters${n ? ` <span class="sew-more-n">${n}</span>` : ''}`;
    };
    btn.onclick = () => { more.hidden = !more.hidden; btn.setAttribute('aria-expanded', String(!more.hidden)); };
    ids.concat('showScheduled').forEach((id) => { const el = $(id); if (el) el.addEventListener('change', label); });
    label();
  }

  // ---------------------------------------------------------------- wiring
  function onView() {
    const active = document.querySelector('.view.active'); const id = active && active.id;
    if (id === 'view-dashboard') renderPipeline();
    if (id === 'view-expenses') renderAdvances();
    if (id === 'view-enquiries') mountEnquiryFilters();
    mountVisitButton(); mountNearestService(); gateDealers(); mountProformaSettings();
  }
  const mo = new MutationObserver(() => { clearTimeout(mo.t); mo.t = setTimeout(onView, 150); });
  function start() {
    wrapLeadActions(); wrapDialer();
    document.querySelectorAll('.view, .setup-panel').forEach((v) => mo.observe(v, { attributes: true, attributeFilter: ['class', 'style'] }));
    setTimeout(onView, 800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.seWorkflow = { askBetterPrice, openProforma, openVisitRequest, renderPipeline, renderAdvances };
})();
