/* Generator (owner request, 29 Oct 2026): a menu of its own for the two sales documents, outside a call.
 *   Quotation        customer (one of my enquiries, or a new customer, which creates the enquiry), machines from the price
 *                    list with quantity, the customer's asked price with a reason, validity and a technical note;
 *                    generate, then View PDF / WhatsApp / Email / Copy link, better price, proforma invoice.
 *   Proforma invoice a sent, approved quotation; preview of lines and totals (read-only: they come from the approved
 *                    quotation); the editable PI details (ship to, bill to, buyer GSTIN, buyer's order no. and date, mode
 *                    of payment, dispatched through, destination, other references); issue, then PDF.
 * Prices are never typed in: they come from the price list, and a lower price goes for approval through the server's
 * own rules. Loaded after app.js, se-quick-ui.js and se-workflow-ui.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  const inr2 = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const note = (m, k) => { if (typeof toast === 'function') toast(m, k); };
  const TIER_LABEL = { branch_head: 'Branch Head', state_head: 'State Head', sales_manager: 'Sales Manager', sales_head: 'Sales Head', sales_director: 'Sales Director', super_admin: 'Super Admin' };
  const SOURCES = ['Field Visit', 'Reference', 'Walk-in', 'Exhibition', 'Repeat Customer', 'Website', 'IndiaMART'];
  const READY = new Set(['sent', 'viewed', 'accepted', 'won']);
  const st = { tab: 'quote', catalog: [], letterhead: null, quotes: [], mode: 'existing', leadId: '', lines: [{ code: '', qty: 1 }], limit: null, busy: false, lastQuote: null, piQuote: '' };
  const myLeads = () => ((typeof cache !== 'undefined' && cache && Array.isArray(cache.leads)) ? cache.leads : []).filter((l) => !['lost'].includes(l.status));
  const leadById = (id) => myLeads().find((l) => l.id === id);
  const say = (id, m, k) => { const p = $(id); if (p) { p.textContent = m || ''; p.className = `gen-msg ${k || ''}`; } };

  function shareBlock(q) {
    if (q.approval_status === 'pending') { const t = q.required_approver_tier || q.current_approver_tier; return `Waiting for approval${t ? ` by the ${TIER_LABEL[t] || t}` : ''}`; }
    if (q.approval_status === 'rejected') return 'Price not approved - make a new quotation';
    if (q.approval_status === 'clarification_requested') return 'The approver asked a question - see notifications';
    if (st.letterhead && !st.letterhead.complete) return 'Company letterhead incomplete (Super Admin: Setup > Quotation letterhead)';
    return null;
  }
  const stateOf = (q) => shareBlock(q) || (READY.has(q.status) ? (q.status === 'won' ? 'Won' : 'Sent to customer') : (q.approval_status === 'approved' ? 'Approved - ready to send' : 'Ready to send'));

  async function load() {
    const [catalog, letter, quotes] = await Promise.all([
      api('/settings/price-list').catch(() => ({ items: [] })),
      api('/settings/quotation-letterhead').catch(() => null),
      api('/quotations').catch(() => []),
    ]);
    st.catalog = (catalog.items || []).filter((p) => Number(p.base_selling_price) > 0 && p.transaction_type !== 'service_quotation');
    st.letterhead = letter;
    st.quotes = (Array.isArray(quotes) ? quotes : []).sort((a, b) => Number(b.created_at) - Number(a.created_at));
  }

  // ================================================================ tab switching
  function setTab(tab) {
    st.tab = tab === 'pi' ? 'pi' : 'quote';
    document.querySelectorAll('#view-generator .gen-tab').forEach((t) => { const on = t.dataset.gen === st.tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', String(on)); });
    document.querySelectorAll('#seNavGenSub .se-gen-item').forEach((b) => b.classList.toggle('active', b.dataset.gen === st.tab && document.querySelector('.view.active')?.id === 'view-generator'));
    const title = $('genTitle'); if (title) title.textContent = st.tab === 'pi' ? 'Proforma invoice' : 'New quotation';
    const sub = $('genSub');
    if (sub) sub.textContent = st.tab === 'pi' ? 'Issue a proforma invoice from a quotation the customer has received.' : 'Make a quotation from the price list for any customer.';
    render();
  }
  async function show(tab) {
    $('genRoot').innerHTML = '<div class="qq-loading">Loading…</div>';
    try { await load(); } catch (_) { /* each part shows its own state */ }
    setTab(tab || st.tab);
  }
  function render() { if (st.tab === 'pi') renderPi(); else renderQuote(); }

  // ================================================================ quotation generator
  function machineOptions(sel) {
    const groups = {}; st.catalog.forEach((p) => { (groups[p.category || 'Machines'] = groups[p.category || 'Machines'] || []).push(p); });
    return '<option value="">Choose a machine…</option>' + Object.keys(groups).sort().map((g) => `<optgroup label="${esc(g)}">${groups[g]
      .map((p) => `<option value="${esc(p.product_code)}" ${p.product_code === sel ? 'selected' : ''}>${esc(p.product_name)} — ${inr(p.base_selling_price)}</option>`).join('')}</optgroup>`).join('');
  }
  const priced = () => st.lines.map((l) => ({ ...l, p: st.catalog.find((x) => x.product_code === l.code) })).filter((l) => l.p);
  const listValue = () => priced().reduce((s, l) => s + l.p.base_selling_price * l.qty, 0);
  const askedPrice = () => ($('genAsk') && $('genAsk').checked ? Math.round(Number($('genPrice').value)) || 0 : 0);
  const stateOptions = () => { const f = $('f_state'); const opts = f ? [...f.options].filter((o) => o.value).map((o) => o.value) : []; return opts; };
  function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

  function renderQuote() {
    const lead = leadById(st.leadId);
    const leads = myLeads().slice().sort((a, b) => String(a.company || a.name).localeCompare(String(b.company || b.name)));
    const states = stateOptions();
    $('genRoot').innerHTML = `
      <div class="gen-grid">
        <div class="gen-main">
          <section class="gen-card"><h3>1. Customer</h3>
            <div class="gen-seg" role="radiogroup" aria-label="Customer">
              <button type="button" role="radio" class="${st.mode === 'existing' ? 'on' : ''}" aria-checked="${st.mode === 'existing'}" data-mode="existing">My enquiry</button>
              <button type="button" role="radio" class="${st.mode === 'new' ? 'on' : ''}" aria-checked="${st.mode === 'new'}" data-mode="new">New customer</button>
            </div>
            ${st.mode === 'existing' ? `
              <label class="gen-f">Enquiry <input id="genLeadSearch" list="genLeadList" placeholder="Type company, name or phone" value="${esc(lead ? `${lead.company || lead.name} · ${lead.phone || ''} · ${lead.id}` : '')}">
                <datalist id="genLeadList">${leads.map((l) => `<option value="${esc(`${l.company || l.name} · ${l.phone || ''} · ${l.id}`)}"></option>`).join('')}</datalist></label>
              ${lead ? `<dl class="gen-facts"><dt>Contact</dt><dd>${esc(lead.name || '')}</dd><dt>Phone</dt><dd>${esc(lead.phone || '—')}</dd><dt>Email</dt><dd>${esc(lead.email || '—')}</dd>
                <dt>City</dt><dd>${esc([lead.city, lead.state].filter(Boolean).join(', ') || '—')}</dd><dt>GSTIN</dt><dd>${esc(lead.gst_number || '—')}</dd><dt>Requirement</dt><dd>${esc(lead.product || '—')}</dd></dl>` : '<p class="gen-hint">Pick the customer from your enquiries.</p>'}` : `
              <div class="gen-two">
                <label class="gen-f">Contact name <span>required</span><input id="genNName" maxlength="80"></label>
                <label class="gen-f">Company<input id="genNCompany" maxlength="120"></label>
                <label class="gen-f">Phone <span>required</span><input id="genNPhone" inputmode="tel" maxlength="15"></label>
                <label class="gen-f">Email<input id="genNEmail" type="email" maxlength="120"></label>
                <label class="gen-f">State <span>required</span><select id="genNState"><option value="">Choose…</option>${states.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
                <label class="gen-f">City<input id="genNCity" maxlength="60"></label>
                <label class="gen-f">GSTIN<input id="genNGst" maxlength="15" placeholder="15 characters, optional"></label>
                <label class="gen-f">How they came<select id="genNSource">${SOURCES.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
              </div>
              <label class="gen-f">Requirement<input id="genNProduct" maxlength="200" placeholder="Machine, product, pack size, output per day"></label>
              <p class="gen-hint">The customer is saved as your enquiry when you generate the quotation.</p>`}
          </section>
          <section class="gen-card"><h3>2. Requirement and machines</h3>
            <div id="genReq"></div>
            <div id="genLines">${st.lines.map((ln, i) => { const p = st.catalog.find((x) => x.product_code === ln.code); return `<div class="gen-line" data-i="${i}">
              <div class="gen-line-top"><select class="gen-machine" aria-label="Machine ${i + 1}">${machineOptions(ln.code)}</select>
                <input type="number" class="gen-qty" min="1" max="999" value="${ln.qty}" aria-label="Quantity ${i + 1}">
                ${st.lines.length > 1 ? `<button type="button" class="gen-remove" aria-label="Remove machine ${i + 1}">×</button>` : ''}</div>
              ${p ? `<div class="gen-line-price"><span>${inr(p.base_selling_price)} × ${ln.qty}${p.gst_pct != null ? ` · GST ${p.gst_pct}%` : ''}</span><b>${inr(p.base_selling_price * ln.qty)}</b></div>
                ${p.description ? `<details class="gen-spec"><summary>Specifications</summary><pre>${esc(p.description)}</pre></details>` : ''}` : ''}
            </div>`; }).join('')}</div>
            <button type="button" class="gen-add" id="genAddLine">+ Add another machine</button>
            <p class="gen-hint">Machines and base prices come from the approved price list. Write any extra option or attachment in the technical note below.</p>
            ${st.catalog.length ? '' : '<p class="gen-hint warn">The price list is empty. Super Admin: Setup > Price list.</p>'}
          </section>
          <section class="gen-card"><h3>3. Price and terms</h3>
            <label class="gen-check"><input type="checkbox" id="genAsk"> Customer is asking for a lower price</label>
            <div id="genAskBox" hidden>
              <label class="gen-f">Customer's price for the whole quotation, before GST (₹)<input type="number" id="genPrice" min="1" step="1" inputmode="numeric"></label>
              <p class="gen-hint" id="genLimit"></p>
              <label class="gen-f" id="genReasonWrap" hidden>Why should we give this price? <span id="genReasonTo">goes to the approver</span><textarea id="genReason" rows="2" maxlength="400"></textarea></label>
            </div>
            <div class="gen-two">
              <label class="gen-f">Valid till<input type="date" id="genValid" min="${addDays(0)}" value="${addDays(30)}"></label>
              <label class="gen-f">Technical note (optional)<input id="genTech" maxlength="300" placeholder="e.g. pack size 10 ml, 40 packs/min"></label>
            </div>
            <div id="genSum" class="gen-sum"></div>
            <div class="gen-actions"><p class="gen-msg" id="genMsg" role="status"></p><button type="button" class="btn btn-primary" id="genGenerate">Generate quotation</button></div>
          </section>
        </div>
        <aside class="gen-side">
          <section class="gen-card"><h3>Quotations</h3><div id="genQuotes">${quotesHtml()}</div></section>
        </aside>
      </div>`;
    wireQuote(); totals();
    // Customer requirement (18 Nov 2026): what they pack, pack size, speed -> suggested machines; "Add" puts one on
    // the quotation (public/js/requirement-ui.js).
    if (window.ReqStep) window.ReqStep.mount($('genReq'), { key: 'gen', leadId: st.mode === 'existing' ? st.leadId : '', onAdd: (code) => {
      const empty = st.lines.find((l) => !l.code);
      if (st.lines.some((l) => l.code === code)) { note('This machine is already on the quotation.'); return; }
      if (empty) empty.code = code; else st.lines.push({ code, qty: 1 });
      renderKeep(); note('Added to the quotation', 'ok');
    } });
  }

  function quotesHtml() {
    const list = (st.leadId ? st.quotes.filter((q) => q.lead_id === st.leadId) : st.quotes).slice(0, 8);
    if (!list.length) return `<p class="gen-hint">${st.leadId ? 'No quotations for this customer yet.' : 'No quotations yet.'}</p>`;
    return list.map((q) => {
      const block = shareBlock(q);
      return `<div class="gen-q ${st.lastQuote === q.id ? 'new' : ''} ${block ? 'blocked' : ''}" data-q="${esc(q.id)}">
        <div class="gen-q-top"><b>${esc(q.id)}</b><span>${inr(q.total_amount || q.amount)}</span></div>
        <div class="gen-q-sub">${esc(q.company || q.lead_name || '')}${q.created_at ? ` · ${esc(new Date(Number(q.created_at)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }))}` : ''}</div>
        <div class="gen-q-state ${block ? 'wait' : 'ok'}">${esc(stateOf(q))}</div>
        <div class="gen-q-acts">
          <a class="btn btn-ghost btn-sm" href="/api/quotations/${encodeURIComponent(q.id)}/pdf" target="_blank" rel="noopener">PDF</a>
          <button type="button" class="btn btn-ghost btn-sm" data-share="whatsapp" ${block ? 'disabled' : ''}>WhatsApp</button>
          <button type="button" class="btn btn-ghost btn-sm" data-share="email" ${block ? 'disabled' : ''}>Email</button>
          <button type="button" class="btn btn-ghost btn-sm" data-share="copy" ${block ? 'disabled' : ''}>Copy link</button>
          ${q.approval_status !== 'pending' && !['won', 'rejected', 'expired'].includes(q.status) && window.seWorkflow ? '<button type="button" class="btn btn-ghost btn-sm" data-act="better">Better price</button>' : ''}
          ${!block && READY.has(q.status) ? '<button type="button" class="btn btn-outline btn-sm" data-act="pi">Proforma</button>' : ''}
        </div></div>`;
    }).join('');
  }

  function wireQuotes() {
    document.querySelectorAll('#genQuotes [data-q]').forEach((card) => {
      const q = st.quotes.find((x) => x.id === card.dataset.q);
      card.querySelectorAll('[data-share]').forEach((b) => { b.onclick = () => share(q, b.dataset.share); });
      card.querySelectorAll('[data-act]').forEach((b) => {
        b.onclick = () => {
          const lead = leadById(q.lead_id) || { id: q.lead_id, name: q.lead_name, company: q.company };
          if (b.dataset.act === 'better') window.seWorkflow.askBetterPrice(q, lead, () => show('quote'));
          else { st.piQuote = q.id; setTab('pi'); }
        };
      });
    });
  }

  async function share(q, kind) {
    const lead = leadById(q.lead_id) || {};
    if (kind === 'whatsapp' && typeof window.numberHeld === 'function' && window.numberHeld(lead.phone, lead.id)) { note('Inside Sales is verifying this number, so WhatsApp is off for now. Send the quotation by e-mail.', 'error'); return; }
    const pop = kind === 'whatsapp' || kind === 'email' ? window.open('', '_blank') : null;
    try {
      const link = await api(`/quotations/${encodeURIComponent(q.id)}/share-link`, { method: 'POST' });
      const text = `Dear ${lead.name || 'Sir/Madam'}, please find our quotation ${q.id} for ${q.item || lead.product || 'your requirement'}: ${link.share_url}`;
      if (kind === 'copy') { await navigator.clipboard.writeText(link.share_url).catch(() => {}); note('Link copied.', 'ok'); return; }
      if (kind === 'whatsapp') {
        const d = String(lead.phone || '').replace(/\D/g, ''); const url = `https://wa.me/${d.length === 10 ? `91${d}` : d}?text=${encodeURIComponent(text)}`;
        if (pop) pop.location.href = url; else window.open(url, '_blank', 'noopener');
      } else {
        const url = `mailto:${encodeURIComponent(lead.email || '')}?subject=${encodeURIComponent(`Quotation ${q.id}`)}&body=${encodeURIComponent(text)}`;
        if (pop) pop.location.href = url; else window.location.href = url;
      }
      // 19 Dec 2026: an opened app is only "Sharing initiated"; the employee confirms the send (services/share-status.js).
      const chan = kind === 'whatsapp' ? 'WhatsApp' : 'Email';
      await api(`/quotations/${encodeURIComponent(q.id)}/send`, { method: 'POST', body: { channel: chan, delivery: 'app_opened', note: 'Opened from the Generator' } });
      const box = $('genQuotes'); const prev = document.getElementById('genShareAsk'); if (prev) prev.remove();
      box.insertAdjacentHTML('afterbegin', `<div class="qq-share-ask" id="genShareAsk" role="alert"><b>${chan} opened for quotation ${q.id}.</b> Did you press Send in ${chan}? It is recorded as <i>Sharing initiated</i> until you confirm.
        <div class="qq-share-ask-acts"><button type="button" class="btn btn-primary btn-sm" data-sa="yes">Yes, I sent it</button><button type="button" class="btn btn-ghost btn-sm" data-sa="no">Not sent</button></div></div>`);
      const ask = document.getElementById('genShareAsk');
      ask.querySelector('[data-sa="no"]').onclick = () => { ask.remove(); note(`Recorded as not sent. Quotation ${q.id} stays not sent.`, 'ok'); };
      ask.querySelector('[data-sa="yes"]').onclick = async (ev) => {
        ev.target.disabled = true;
        try {
          await api(`/quotations/${encodeURIComponent(q.id)}/send`, { method: 'POST', body: { channel: chan, delivery: 'manual', note: `The employee confirmed they sent it (${chan} opened from the Generator)` } });
          q.status = 'sent'; $('genQuotes').innerHTML = quotesHtml(); wireQuotes();
          note(`Quotation ${q.id}: sent (confirmed by you).`, 'ok');
        } catch (er) { ev.target.disabled = false; note(er.message || 'Could not record it.'); }
      };
    } catch (e) { if (pop) pop.close(); note(e.message || 'Could not share the quotation.'); }
  }

  function discountPct() { const list = listValue(); const asked = askedPrice(); return list && asked && asked < list ? Math.round(((list - asked) / list) * 10000) / 100 : 0; }
  let limitTimer = null;
  const ruleCache = new Map();
  async function discountRule() {
    const id = st.leadId || ''; if (ruleCache.has(id)) return ruleCache.get(id);
    try { const r = await api(`/quotations/discount-rule${id ? `?lead_id=${encodeURIComponent(id)}` : ''}`); ruleCache.set(id, r); return r; } catch (_) { return null; }
  }
  function approverWord(r, pct) {
    if (!r || !r.applies) return 'the Super Admin';
    if (Number(r.branch_head_max_pct) > 0 && pct <= Number(r.branch_head_max_pct) + 1e-9 && (r.branch_head_names || []).length) return `the Branch Head (${r.branch_head_names.join(', ')})`;
    if (!st.leadId) return 'the State Head'; // a new customer: the State Head of the state is found when the enquiry is saved
    return `the ${r.approver_label}${(r.approver_names || []).length ? ` (${r.approver_names.join(', ')})` : ''}`;
  }
  function limitHint() {
    clearTimeout(limitTimer);
    limitTimer = setTimeout(async () => {
      const pct = discountPct(); const el = $('genLimit'); if (!el) return;
      if (!pct) { el.textContent = ''; $('genReasonWrap').hidden = true; st.limit = null; return; }
      // 18 Dec 2026 (Batch 1, B17): who decides comes from the discount rule the server applies (GET /quotations/discount-rule),
      // the same as on the call card and the Quotations page, instead of always naming the Super Admin.
      const superAdmin = typeof currentUser !== 'undefined' && currentUser && (currentUser.tier === 'super_admin' || currentUser.role === 'admin');
      const r = superAdmin ? null : await discountRule();
      const within = !!(r && r.applies && pct <= Number(r.self_max_pct) + 1e-9);
      const needs = !superAdmin && !within;
      const to = approverWord(r, pct);
      st.limit = { to, routing: { requires_approval: needs, required_approver_tier: (r && r.approver) || 'super_admin' } };
      el.className = `gen-hint ${needs ? 'warn' : 'ok'}`;
      el.textContent = needs ? `${pct}% below the list price: this goes to ${to} for approval.` : within ? `${pct}% below the list price: within your ${r.self_max_pct}%, no approval is needed.` : `${pct}% below the list price.`;
      $('genReasonWrap').hidden = !needs; $('genReasonTo').textContent = `goes to ${to}`;
    }, 250);
  }

  function totals() {
    const lines = priced(); const list = listValue(); const asked = askedPrice();
    const net = asked && asked < list ? asked : list;
    const taxReady = lines.every((l) => l.p.gst_pct !== undefined && l.p.gst_pct !== null && Number.isFinite(Number(l.p.gst_pct)));
    const gst = taxReady ? lines.reduce((a, l) => a + (l.p.base_selling_price * l.qty) * (net / (list || 1)) * (Number(l.p.gst_pct) / 100), 0) : null;
    $('genSum').innerHTML = lines.length ? `<div><span>List price</span><b>${inr(list)}</b></div>
      ${asked && asked < list ? `<div><span>Customer's price</span><b>${inr(asked)}</b></div>` : ''}
      ${taxReady ? `<div><span>GST (from price list)</span><b>${inr(gst)}</b></div><div class="tot"><span>Total with GST</span><b>${inr(net + gst)}</b></div>` : '<p class="gen-hint warn">GST is not configured for one or more selected items. Ask Accounts to update the price list.</p>'}` : '<p class="gen-hint">Choose at least one machine.</p>';
    $('genGenerate').disabled = !lines.length || !taxReady || st.busy;
  }

  function wireQuote() {
    document.querySelectorAll('#genRoot [data-mode]').forEach((b) => { b.onclick = () => { st.mode = b.dataset.mode; if (st.mode === 'new') st.leadId = ''; renderQuote(); }; });
    const search = $('genLeadSearch');
    if (search) search.onchange = () => { const m = String(search.value).match(/(ENQ-[A-Za-z0-9-]+)\s*$/); const next = m ? m[1] : ''; if (next !== st.leadId && window.ReqStep) window.ReqStep.reset('gen'); st.leadId = next; renderQuote(); };
    document.querySelectorAll('#genLines .gen-line').forEach((row) => {
      const i = Number(row.dataset.i);
      row.querySelector('.gen-machine').onchange = (e) => { st.lines[i].code = e.target.value; renderKeep(); };
      row.querySelector('.gen-qty').onchange = (e) => { st.lines[i].qty = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)); renderKeep(); };
      const rm = row.querySelector('.gen-remove'); if (rm) rm.onclick = () => { st.lines.splice(i, 1); renderKeep(); };
    });
    $('genAddLine').onclick = () => { st.lines.push({ code: '', qty: 1 }); renderKeep(); };
    $('genAsk').onchange = () => { $('genAskBox').hidden = !$('genAsk').checked; totals(); limitHint(); };
    $('genPrice').oninput = () => { totals(); limitHint(); };
    $('genGenerate').onclick = generate;
    wireQuotes();
  }
  // Re-render the quotation form keeping what was typed.
  function renderKeep() {
    const ids = ['genNName', 'genNCompany', 'genNPhone', 'genNEmail', 'genNState', 'genNCity', 'genNGst', 'genNSource', 'genNProduct', 'genPrice', 'genReason', 'genValid', 'genTech'];
    const kept = Object.fromEntries(ids.map((id) => [id, $(id) ? $(id).value : undefined])); const ask = $('genAsk') && $('genAsk').checked;
    renderQuote();
    ids.forEach((id) => { if ($(id) && kept[id] !== undefined) $(id).value = kept[id]; });
    if (ask) { $('genAsk').checked = true; $('genAskBox').hidden = false; }
    totals(); limitHint();
  }

  async function ensureLead() {
    if (st.mode === 'existing') { if (!st.leadId) throw new Error('Pick the customer from your enquiries.'); return st.leadId; }
    const v = (id) => ($(id).value || '').trim();
    if (v('genNName').length < 2) { $('genNName').focus(); throw new Error('Enter the contact name.'); }
    if (String(v('genNPhone')).replace(/\D/g, '').length < 10) { $('genNPhone').focus(); throw new Error('Enter a 10-digit phone number.'); }
    if (!v('genNState')) { $('genNState').focus(); throw new Error('Choose the state.'); }
    const created = await api('/leads', { method: 'POST', body: { name: v('genNName'), company: v('genNCompany') || undefined, phone: v('genNPhone'), email: v('genNEmail') || undefined,
      state: v('genNState'), city: v('genNCity') || undefined, gst_number: v('genNGst') || undefined, source: v('genNSource'), product: v('genNProduct') || undefined } });
    const lead = created.lead || created;
    if (!lead || !lead.id) throw new Error('The customer could not be saved.');
    if (typeof cache !== 'undefined' && cache && Array.isArray(cache.leads) && !cache.leads.some((l) => l.id === lead.id)) cache.leads.unshift(lead);
    st.mode = 'existing'; st.leadId = lead.id;
    return lead.id;
  }

  async function generate() {
    const lines = priced(); if (!lines.length) return say('genMsg', 'Choose at least one machine.', 'error');
    if (!window.ReqStep || typeof window.ReqStep.quoteReadiness !== 'function') return say('genMsg', 'The technical requirement form did not load. Refresh the page and try again.', 'error');
    const readiness = window.ReqStep.quoteReadiness('gen', $('genReq'));
    if (!readiness.complete) {
      say('genMsg', `Complete the customer requirement first: ${readiness.missing.join(', ')}.`, 'error');
      $('genReq')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const asked = askedPrice(); const list = listValue();
    if ($('genAsk').checked && !(asked > 0)) return say('genMsg', "Enter the customer's price.", 'error');
    const needs = st.limit && st.limit.routing && st.limit.routing.requires_approval;
    const reason = ($('genReason').value || '').trim();
    if (asked && asked < list && needs && reason.length < 5) { $('genReason').focus(); return say('genMsg', 'Write why we should give this price (it goes to ' + ((st.limit && st.limit.to) || 'the approver') + ').', 'error'); }
    const valid = $('genValid').value; const tech = $('genTech').value.trim();
    st.busy = true; $('genGenerate').disabled = true; say('genMsg', 'Generating the quotation…');
    try {
      const leadId = await ensureLead();
      const body = { lead_id: leadId, quotation_workflow: 'sales_engineer_preparation', items: lines.map((l) => ({ product_code: l.p.product_code, item_name: l.p.product_name, description: l.p.description || undefined, quantity: l.qty })) };
      if (asked && asked < list) { body.expected_price = String(Math.round(asked)); body.discount_reason = reason || undefined; }
      if (valid) body.valid_till = valid;
      // Save the captured requirement before creating a quote. The server also checks this
      // workflow marker so a failed or missing save cannot create a Sales Engineer quote.
      const reqLine = window.ReqStep ? window.ReqStep.summary('gen') : '';
      if (!reqLine) throw new Error('The customer requirement is empty. Complete and save it before preparing a quotation.');
      await window.ReqStep.save('gen', leadId);
      if (tech || reqLine) body.technical_summary = (tech || reqLine).slice(0, 300);
      const r = await api('/quotations', { method: 'POST', body });
      const q = r.quotation || r;
      if (window.ReqStep) window.ReqStep.reset('gen');
      await load(); st.lastQuote = q.id; st.lines = [{ code: '', qty: 1 }];
      renderQuote();
      const fresh = st.quotes.find((x) => x.id === q.id) || q;
      const block = shareBlock(fresh);
      say('genMsg', block ? `Quotation ${q.id} saved. ${block}.` : `Quotation ${q.id} is ready: share it from the list.`, block ? '' : 'ok');
      note(`Quotation ${q.id} generated`, 'ok');
      if (typeof refresh === 'function') refresh().catch(() => {}); else if (typeof loadAll === 'function') loadAll().catch(() => {}); // reload and redraw My Day / lists
    } catch (e) { say('genMsg', e.message || 'Could not generate the quotation.', 'error'); }
    finally { st.busy = false; if ($('genGenerate')) $('genGenerate').disabled = !priced().length || !priced().every((l) => l.p.gst_pct !== undefined && l.p.gst_pct !== null && Number.isFinite(Number(l.p.gst_pct))); }
  }

  // ================================================================ proforma invoice generator
  async function renderPi() {
    const ready = st.quotes.filter((q) => READY.has(q.status) && !shareBlock(q));
    const waiting = st.quotes.length - ready.length;
    if (st.piQuote && !ready.some((q) => q.id === st.piQuote)) st.piQuote = '';
    let recent = [];
    try { recent = (await api('/proforma-invoices/recent')).proforma_invoices || []; } catch (_) { /* list stays empty */ }
    $('genRoot').innerHTML = `
      <div class="gen-grid">
        <div class="gen-main">
          <section class="gen-card"><h3>1. Quotation</h3>
            ${ready.length ? `<label class="gen-f">Quotation the customer has received<select id="genPiQuote"><option value="">Choose…</option>${ready.map((q) => `<option value="${esc(q.id)}" ${q.id === st.piQuote ? 'selected' : ''}>${esc(q.id)} · ${esc(q.company || q.lead_name || '')} · ${inr(q.total_amount || q.amount)}</option>`).join('')}</select></label>`
              : '<p class="gen-hint">No quotation is ready yet. A proforma invoice is made from a quotation that is approved and sent to the customer.</p>'}
            ${waiting > 0 ? `<p class="gen-hint">${waiting} other quotation${waiting > 1 ? 's are' : ' is'} not sent or not approved yet, so not listed.</p>` : ''}
          </section>
          <div id="genPiBody"></div>
        </div>
        <aside class="gen-side"><section class="gen-card"><h3>Proforma invoices</h3>
          ${recent.length ? recent.slice(0, 10).map((p) => `<div class="gen-q ${p.status === 'cancelled' ? 'blocked' : ''}"><div class="gen-q-top"><b>${esc(p.pi_number)}</b><span>${inr(p.grand_total)}</span></div>
            <div class="gen-q-sub">${esc(p.customer_company || p.customer_name || '')} · ${esc(p.quotation_id)}</div>
            <div class="gen-q-state ${p.status === 'cancelled' ? 'wait' : 'ok'}">${p.status === 'cancelled' ? 'Cancelled' : `Received ${inr(p.payment_received)} · balance ${inr(p.balance)}`}</div>
            ${p.status !== 'cancelled' ? `<div class="gen-q-sub">${p.sent_at ? `Sent on ${esc(p.sent_via === 'email' ? 'e-mail' : 'WhatsApp')} · ${esc(new Date(p.sent_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}` : '<b style="color:#b45309">Not sent to the customer yet</b>'}</div>` : ''}
            <div class="gen-q-acts"><a class="btn btn-ghost btn-sm" href="${esc(p.pdf_url)}" target="_blank" rel="noopener">PDF</a>${p.status !== 'cancelled' ? `<button type="button" class="btn btn-sm ${p.sent_at ? 'btn-ghost' : 'btn-primary'}" data-pi-send="whatsapp" data-pi="${esc(p.id)}" data-pdf="${esc(p.pdf_url)}">WhatsApp</button><button type="button" class="btn btn-ghost btn-sm" data-pi-send="email" data-pi="${esc(p.id)}">E-mail</button>` : ''}</div></div>`).join('') : '<p class="gen-hint">None yet.</p>'}
        </section></aside>
      </div>`;
    const sel = $('genPiQuote'); if (sel) sel.onchange = () => { st.piQuote = sel.value; piDetails(); };
    piDetails();
    wirePiSend();
  }

  // Send the PI to the customer (16 Nov 2026). WhatsApp: the PDF opens (to attach) and a chat to the customer opens with
  // the message filled in; the send is recorded and the payment call-back booked. E-mail: sent by the CRM with the PDF.
  function wirePiSend() {
    document.querySelectorAll('[data-pi-send]').forEach((b) => {
      if (b.dataset.wired) return; b.dataset.wired = '1';
      b.onclick = async () => {
        const channel = b.dataset.piSend;
        const chat = channel === 'whatsapp' ? window.open('about:blank', '_blank') : null; // opened now so it is not blocked
        if (channel === 'whatsapp' && b.dataset.pdf) window.open(b.dataset.pdf, '_blank', 'noopener');
        b.disabled = true;
        try {
          const r = await api(`/proforma-invoices/${encodeURIComponent(b.dataset.pi)}/send`, { method: 'POST', body: { channel } });
          if (!r.sent) { if (chat) chat.close(); note(r.reason || 'Not sent.', 'error'); b.disabled = false; return; }
          if (chat) {
            const digits = String(r.phone || '').replace(/\D/g, '').slice(-10);
            chat.location.href = `https://wa.me/${digits ? `91${digits}` : ''}?text=${encodeURIComponent(r.whatsapp_text || '')}`;
          }
          const when = new Date(r.follow_up_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
          note(`${channel === 'email' ? 'E-mailed' : 'Shared on WhatsApp'}. Payment call-back booked for ${when}.`, 'ok');
          await renderPi();
        } catch (e) { if (chat) chat.close(); b.disabled = false; note(e.message || 'Could not send the proforma invoice.', 'error'); }
      };
    });
  }

  async function piDetails() {
    const box = $('genPiBody'); if (!box) return;
    if (!st.piQuote) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="qq-loading">Loading…</div>';
    let r;
    try { r = await api(`/proforma-invoices/preview?quotation_id=${encodeURIComponent(st.piQuote)}`); } catch (e) { box.innerHTML = `<p class="gen-msg error">${esc(e.message)}</p>`; return; }
    const p = r.preview; const c = r.customer || {};
    const party = [c.company || c.name, c.company && c.name && c.company !== c.name ? `Attn: ${c.name}` : '', [c.city, c.state].filter(Boolean).join(', '), c.phone ? `Ph: ${c.phone}` : ''].filter(Boolean).join('\n');
    box.innerHTML = `
      <section class="gen-card"><h3>2. What the proforma invoice will show <span class="gen-tag">${esc(p.next_number)}</span></h3>
        <div class="gen-table-wrap"><table class="gen-table"><thead><tr><th>Description</th><th>HSN</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
          <tbody>${p.items.map((it) => `<tr><td>${esc(it.description)}</td><td>${esc(it.hsn || '—')}</td><td class="r">${esc(it.qty)}</td><td class="r">${inr2(it.rate)}</td><td class="r">${inr2(it.amount)}</td></tr>`).join('')}</tbody></table></div>
        <div class="gen-sum">
          <div><span>Basic</span><b>${inr2(p.basic_amount)}</b></div><div><span>Packing charges (${esc(p.packing_pct)}%)</span><b>${inr2(p.packing_amount)}</b></div>
          <div><span>GST${p.gst_pct != null ? ` ${esc(p.gst_pct)}%` : ''}</span><b>${inr2(p.gst_amount)}</b></div><div class="tot"><span>Grand total</span><b>${inr2(p.grand_total)}</b></div>
          <div><span>Payment received</span><b>${inr2(p.payment_received)}</b></div><div class="tot"><span>Balance yet to receive</span><b>₹${inr2(p.balance)}</b></div>
          <p class="gen-words">${esc(p.balance_in_words)}</p>
        </div>
        <p class="gen-hint">Amounts come from the approved quotation and Accounts' payment records. To change a price, use "Better price" on the quotation.${p.items.some((it) => !it.hsn) ? ' <b>HSN is missing for a machine: ask Super Admin to add it in the price list.</b>' : ''}</p>
      </section>
      <section class="gen-card"><h3>3. Proforma invoice details</h3>
        <label class="gen-f">Consignee (ship to): name, full address, phone <span>required</span><textarea id="genPiShip" rows="4">${esc(party)}</textarea></label>
        <label class="gen-check"><input type="checkbox" id="genPiSame" checked> Buyer (bill to) is the same</label>
        <label class="gen-f" id="genPiBillWrap" hidden>Buyer (bill to)<textarea id="genPiBill" rows="4">${esc(party)}</textarea></label>
        <div class="gen-two">
          <label class="gen-f">Buyer GSTIN<input id="genPiGst" maxlength="15" value="${esc(c.gst_number || '')}"></label>
          <label class="gen-f">Mode / terms of payment<input id="genPiMode" maxlength="60" value="${esc(p.defaults.mode_of_payment || '')}"></label>
          <label class="gen-f">Buyer's order no.<input id="genPiPo" maxlength="60"></label>
          <label class="gen-f">Order date<input id="genPiPoDate" type="date"></label>
          <label class="gen-f">Dispatched through<input id="genPiVia" maxlength="120" value="${esc(p.defaults.dispatched_through || '')}"></label>
          <label class="gen-f">Destination<input id="genPiDest" maxlength="120" value="${esc(p.defaults.destination || '')}"></label>
        </div>
        <label class="gen-f">Other references<input id="genPiRef" maxlength="120" placeholder="optional"></label>
        <div class="gen-actions"><p class="gen-msg" id="genPiMsg" role="status"></p><button type="button" class="btn btn-primary" id="genPiIssue">Issue proforma invoice</button></div>
      </section>`;
    $('genPiSame').onchange = () => { $('genPiBillWrap').hidden = $('genPiSame').checked; };
    $('genPiIssue').onclick = async () => {
      const ship = $('genPiShip').value.trim();
      if (ship.length < 10) return say('genPiMsg', 'Enter the consignee name and full address.', 'error');
      const btn = $('genPiIssue'); btn.disabled = true; say('genPiMsg', 'Issuing…');
      try {
        const res = await api('/proforma-invoices', { method: 'POST', body: { quotation_id: st.piQuote, consignee: ship, buyer: $('genPiSame').checked ? ship : $('genPiBill').value.trim(),
          buyer_gstin: $('genPiGst').value.trim(), buyer_order_no: $('genPiPo').value.trim(), buyer_order_date: $('genPiPoDate').value, mode_of_payment: $('genPiMode').value.trim(),
          dispatched_through: $('genPiVia').value.trim(), destination: $('genPiDest').value.trim(), other_references: $('genPiRef').value.trim() } });
        note(`Proforma invoice ${res.proforma.pi_number} issued. Now send it to the customer (WhatsApp or e-mail, on the right).`, 'ok');
        st.piQuote = ''; await renderPi();
      } catch (e) { btn.disabled = false; say('genPiMsg', e.message || 'Could not issue the proforma invoice.', 'error'); }
    };
  }

  // ================================================================ menu
  function wireMenu() {
    const toggle = $('seNavGenerator'); const sub = $('seNavGenSub');
    if (toggle && sub && !toggle.dataset.wired) {
      toggle.dataset.wired = '1';
      toggle.addEventListener('click', () => { const open = sub.hidden; sub.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); toggle.classList.toggle('open', open); });
    }
    document.querySelectorAll('#seNavGenSub .se-gen-item').forEach((b) => {
      if (b.dataset.wired) return; b.dataset.wired = '1';
      // The shared nav handler (app.js) shows view-generator; this picks the tab.
      b.addEventListener('click', () => { setTimeout(() => show(b.dataset.gen), 0); });
    });
    document.querySelectorAll('#view-generator .gen-tab').forEach((t) => { if (t.dataset.wired) return; t.dataset.wired = '1'; t.onclick = () => (st.catalog.length || st.quotes.length ? setTab(t.dataset.gen) : show(t.dataset.gen)); });
  }
  window.openGenerator = (tab) => {
    const b = document.querySelector(`#seNavGenSub .se-gen-item[data-gen="${tab === 'pi' ? 'pi' : 'quote'}"]`);
    if (b) { const sub = $('seNavGenSub'); if (sub) sub.hidden = false; b.click(); } else show(tab);
  };
  // One way to make a quotation (16 Nov 2026): for a Sales Engineer, "+ New Quotation" on the Quotations screen opens
  // this generator (price list, the owner's format, approval rules) instead of the older free-form window. Other roles
  // keep their button as it was.
  function wireNewQuote() {
    const btn = $('newQuoteBtn'); if (!btn || btn.dataset.genWired) return; btn.dataset.genWired = '1';
    btn.addEventListener('click', (e) => {
      const u = typeof currentUser !== 'undefined' ? currentUser : null;
      if (!u || !['sales_engineer', 'sales_executive'].includes(u.tier)) return;
      e.stopImmediatePropagation(); e.preventDefault(); window.openGenerator('quote');
    }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { wireMenu(); wireNewQuote(); }); else { wireMenu(); wireNewQuote(); }
})();
