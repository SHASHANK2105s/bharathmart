/* AMC & spares (1 Dec 2026, owner: "an option to log both the AMC and spares, so both can be recorded and maintained").
 * AMC (annual maintenance contract) tab:
 *   Needs an AMC   my won orders without one -> "Record AMC": coverage (non-comprehensive / comprehensive / labour only),
 *                  start, term, preventive visits a year, annual value (hint: usually 8-12% of the machine price),
 *                  billing; the service visits are scheduled by the CRM as before.
 *   Active / Renewal due   days left, visits done of total, next visit, value, coverage; "Renew" (value can change),
 *                  "Log renewal call", "Send renewal reminder on WhatsApp".
 * Spares tab: record a spare-part request for a customer's order (part, quantity, urgency, note) -> Stores approve and
 *   dispatch; "My spare requests" with the status.
 * Data: GET /api/amc/mine-overview, POST /api/amc, POST /api/amc/:id/renew, PATCH /api/amc/:id/renewal-disposition,
 *   GET /api/spares/parts, GET/POST /api/spares/requests. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const day = (t) => (t ? new Date(/^\d+$/.test(String(t)) ? Number(t) : String(t).length === 10 ? `${t}T00:00:00+05:30` : t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
  const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const iso = (t) => (t ? new Date(Number(t)).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : todayIso());
  const st = { tab: 'amc', filter: 'need', data: null, parts: null, reqs: null, form: null, msg: '', busy: false, sent: null, newPick: null };
  // Every machine I sold (an order needing an AMC or one that has one), for "+ New AMC" / spare parts.
  const myOrders = () => { const d = st.data || {}; return [...(d.need || []).map((x) => ({ ...x, id: x.order_id })), ...(d.contracts || []).map((c) => ({ order_id: c.order_id, id: c.order_id, customer: c.customer, company: c.company, machine: c.machine, lead_id: c.lead_id, installed_at: null, suggested_low: c.value || 0 }))]
    .filter((o, i, a) => o.order_id && a.findIndex((y) => y.order_id === o.order_id) === i); };
  // After saving: the details go to the customer (e-mail when on file) and a WhatsApp button is ready (1 Dec 2026).
  const sentBox = () => (st.sent ? `<div class="pp-msg amc-sent" role="status">${esc(st.sent.text)}${st.sent.wa ? ` <a class="btn btn-ghost btn-sm" href="${esc(st.sent.wa)}" target="_blank" rel="noopener">Send it on WhatsApp</a>` : ''}</div>` : '');
  async function sendToCustomer(url, label) {
    try { const r = await api(url, { method: 'POST' });
      st.sent = { text: `${label}: ${r.email === 'sent' ? 'details e-mailed to the customer.' : r.email === 'no_email' ? 'the customer has no e-mail on file - send it on WhatsApp.' : 'details recorded for the customer.'}`, wa: r.whatsapp ? r.whatsapp.link : null };
    } catch (e) { st.sent = { text: `${label}: saved, but could not be sent (${e.message || 'error'}).`, wa: null }; }
  }

  function amcForm(kind, x) {
    const d = st.data || {}; const f = st.form;
    const cov = Object.entries(d.coverage || {}); const bill = Object.entries(d.billing || {});
    const hint = kind === 'new' && x.order_value ? `Usual: 8–12% of the machine price = ${inr(x.suggested_low)} – ${inr(x.suggested_high)} a year` : (kind === 'renew' && x.value ? `Current: ${inr(x.value)} a year` : '');
    return `<form class="cpo-form" data-amcform="${esc(kind)}" data-id="${esc(kind === 'new' ? x.order_id : x.id)}">
      <p class="cpo-form-h">${kind === 'new' ? 'Record the AMC' : 'Ask for the renewal'} <small>${esc(x.customer)} · ${esc(x.machine || '')}</small></p>
      <label>Coverage<span class="rq-chips">${cov.map(([k, l]) => `<button type="button" class="rq-chip${(f.coverage || x.coverage || 'non_comprehensive') === k ? ' on' : ''}" data-cov="${esc(k)}">${esc(l)}</button>`).join('')}</span></label>
      <div class="cpo-grid">
        <label>Start date<input type="date" name="start_date" value="${esc(f.start_date || (kind === 'new' ? iso(x.installed_at) : iso(x.expiry)))}"></label>
        <label>Term<select name="duration_months">${[12, 24, 36].map((m) => `<option value="${m}" ${String(f.duration_months || x.duration_months || 12) === String(m) ? 'selected' : ''}>${m} months</option>`).join('')}</select></label>
        <label>Preventive visits a year<select name="visits_per_year">${[2, 3, 4, 6, 12].map((v) => `<option value="${v}" ${String(f.visits_per_year || x.visits_per_year || 4) === String(v) ? 'selected' : ''}>${v} visits</option>`).join('')}</select></label>
        <label>Annual value (₹)<input type="number" name="amc_value" min="0" step="500" value="${esc(f.amc_value != null ? f.amc_value : (kind === 'renew' && x.value ? x.value : (x.suggested_low || '')))}">${hint ? `<small>${esc(hint)}</small>` : ''}</label>
        <label>Billing<select name="billing">${bill.map(([k, l]) => `<option value="${esc(k)}" ${(f.billing || x.billing || 'yearly_advance') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <label>Note<input name="notes" maxlength="300" placeholder="e.g. includes 2 operator trainings; spares at 10% discount"></label>
      <label><input type="checkbox" name="payment_before_visit" value="1" ${(f.payment_before_visit != null ? f.payment_before_visit : x.payment_before_visit) ? 'checked' : ''}> Payment before the maintenance visit (contract term; used only when the Super Admin turns the payment hold on)</label>
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Saving…' : kind === 'new' ? 'Save AMC' : 'Send renewal request'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-amc="cancel">Cancel</button>${f.error ? `<span class="cpo-bad" role="alert">${esc(f.error)}</span>` : ''}</div></form>`;
  }
  function callForm(x) {
    const f = st.form;
    return `<form class="cpo-form" data-amcform="call" data-id="${esc(x.id)}"><p class="cpo-form-h">Renewal call <small>${esc(x.customer)}</small></p>
      <div class="cpo-grid"><label>Outcome<select name="disposition"><option value="interested">Will renew</option><option value="callback">Call back later</option><option value="not_interested">Not renewing</option></select></label>
        <label>Call back on (for "call back")<input type="datetime-local" name="callback_at"></label></div>
      <label>Remarks<input name="remarks" maxlength="300" placeholder="What the customer said"></label>
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm">Save the call</button><button type="button" class="btn btn-ghost btn-sm" data-amc="cancel">Cancel</button>${f.error ? `<span class="cpo-bad" role="alert">${esc(f.error)}</span>` : ''}</div></form>`;
  }
  function needCard(x) {
    const open = st.form && st.form.kind === 'new' && st.form.id === x.order_id;
    return `<article class="pp-card due_soon"><div class="pp-top"><div><h3>${esc(x.customer)}${x.company && x.company !== x.customer ? ` <span class="pp-co">${esc(x.company)}</span>` : ''}</h3>
      <p class="pp-sub">${esc(x.order_id)} · ${esc(x.machine)}${x.stage ? ` · ${esc(x.stage)}` : ''}${x.installed_at ? ` · installed ${esc(day(x.installed_at))}` : ''}</p></div><span class="pp-badge warn">No AMC yet</span></div>
      ${open ? amcForm('new', x) : `<div class="pp-acts"><button type="button" class="btn btn-primary btn-sm" data-amc="new" data-id="${esc(x.order_id)}">Record AMC</button>
        ${x.phone ? `<button type="button" class="btn btn-ghost btn-sm" data-amc="offer" data-id="${esc(x.order_id)}">Offer AMC on WhatsApp</button>` : ''}<button type="button" class="pp-link" data-amc="open" data-lead="${esc(x.lead_id)}">Open customer</button></div>`}</article>`;
  }
  function contractCard(c) {
    const d = st.data || {}; const renewOpen = st.form && st.form.kind === 'renew' && st.form.id === c.id; const callOpen = st.form && st.form.kind === 'call' && st.form.id === c.id;
    const badge = c.state === 'expired' ? `<span class="pp-badge bad">Expired ${Math.abs(c.days_left)} days ago</span>` : c.state === 'renewal_due' ? `<span class="pp-badge warn">Renewal due · ${c.days_left} days left</span>` : `<span class="pp-badge ok">Active · ${c.days_left} days left</span>`;
    return `<article class="pp-card ${c.state === 'expired' ? 'overdue' : c.state === 'renewal_due' ? 'due_soon' : 'paid'}"><div class="pp-top"><div><h3>${esc(c.customer)}${c.company && c.company !== c.customer ? ` <span class="pp-co">${esc(c.company)}</span>` : ''}</h3>
      <p class="pp-sub">${esc(c.id)} · ${esc(c.machine)} · order ${esc(c.order_id)}</p></div>${badge}</div>
      <dl class="pp-facts"><div><dt>Coverage</dt><dd>${c.coverage ? esc((d.coverage || {})[c.coverage] || c.coverage) : '<span class="pp-mute">not recorded</span>'}</dd></div>
        <div><dt>Value</dt><dd>${c.value != null ? `<b>${inr(c.value)}</b> a year${c.billing ? ` · ${esc((d.billing || {})[c.billing] || c.billing)}` : ''}` : '<span class="pp-mute">not recorded</span>'}</dd></div>
        <div><dt>Term</dt><dd>${esc(day(c.start))} – ${esc(day(c.expiry))}</dd></div>
        <div><dt>Service visits</dt><dd>${c.visits_done} of ${c.visits_total} done${c.next_visit ? ` · next ${esc(day(c.next_visit))}` : ''}</dd></div></dl>
      ${renewOpen ? amcForm('renew', c) : callOpen ? callForm(c) : `<div class="pp-acts">${c.state !== 'active' ? `<button type="button" class="btn btn-primary btn-sm" data-amc="renew" data-id="${esc(c.id)}">Ask for renewal</button>` : `<button type="button" class="btn btn-ghost btn-sm" data-amc="renew" data-id="${esc(c.id)}">Ask for early renewal</button>`}
        <button type="button" class="btn btn-ghost btn-sm" data-amc="call" data-id="${esc(c.id)}">Log renewal call</button>
        ${c.phone && c.state !== 'active' ? `<button type="button" class="btn btn-ghost btn-sm" data-amc="remind" data-id="${esc(c.id)}">Send renewal reminder</button>` : ''}
        <button type="button" class="pp-link" data-amc="open" data-lead="${esc(c.lead_id)}">Open customer</button></div>`}</article>`;
  }
  function sparesHtml() {
    const orders = myOrders().map((o) => ({ id: o.order_id, label: `${o.customer} · ${o.order_id} · ${o.machine || ''}` }));
    const parts = st.parts || []; const reqs = st.reqs || [];
    const tone = { pending: 'warn', approved: 'info', dispatched: 'ok', rejected: 'bad' };
    return `<form class="cpo-form" id="spForm"><p class="cpo-form-h">+ New spare parts for a customer</p>
      <div class="cpo-grid"><label>Customer / order<select name="order_id" required><option value="">Choose…</option>${orders.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('')}</select></label>
        <label>Spare part<select name="part_id" required><option value="">${st.parts ? 'Choose…' : 'Loading…'}</option>${parts.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.sku ? ` (${esc(p.sku)})` : ''} · ${Number(p.stock_qty) > 0 ? `${esc(p.stock_qty)} in stock` : 'out of stock'}</option>`).join('')}</select></label>
        <label>Quantity<input type="number" name="qty" min="1" step="1" value="1" required></label>
        <label>Urgency<select name="urgency"><option>Normal</option><option>Urgent (machine stopped)</option></select></label></div>
      <label>Note<input name="notes" maxlength="300" placeholder="e.g. customer will collect from the Bengaluru office; part not in the list: describe it here"></label>
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Sending…' : 'Send to Stores'}</button>${st.form && st.form.kind === 'spare' && st.form.error ? `<span class="cpo-bad" role="alert">${esc(st.form.error)}</span>` : ''}</div></form>
      <h3 class="amc-h">My spare requests</h3>
      ${reqs.length ? reqs.map((r) => `<article class="pp-card ${r.status === 'rejected' ? 'overdue' : r.status === 'dispatched' ? 'paid' : 'due_soon'}"><div class="pp-top"><div><h3>${esc(r.part_name || r.part_id)} × ${esc(r.qty)}</h3>
          <p class="pp-sub">${esc(r.customer_name || '')}${r.order_id ? ` · ${esc(r.order_id)}` : ''} · ${esc(day(r.created_at))}${r.notes ? ` · “${esc(r.notes)}”` : ''}</p></div><span class="pp-badge ${tone[r.status] || 'mute'}">${esc(String(r.status || '').replace(/_/g, ' '))}</span></div></article>`).join('')
        : '<div class="pp-empty">No spare requests yet.</div>'}`;
  }
  // "+ New AMC request" (1 Dec 2026, owner: "add new requests, assigned to the AMC panel of that state"): goes to the AMC
  // Desk of the customer's state; the coordinator creates the contract. "Record AMC" on a card is still there.
  function newAmcHtml() {
    const mine = (st.amcReqs || []); const tone = { pending: 'warn', converted: 'ok', declined: 'bad' };
    const list = mine.length ? `<h3 class="amc-h">My AMC requests</h3>${mine.slice(0, 8).map((r) => `<article class="pp-card ${r.status === 'declined' ? 'overdue' : r.status === 'converted' ? 'paid' : 'due_soon'}"><div class="pp-top"><div><h3>${esc(r.customer || '')} <span class="pp-co">${esc(r.company || '')}</span></h3>
        <p class="pp-sub">${esc(r.id)} · ${esc(r.machine || '')} · ${esc(day(r.created_at))}${r.amc_id ? ` · contract ${esc(r.amc_id)}` : ''}${r.decision_note ? ` · “${esc(r.decision_note)}”` : ''}</p></div>
        <span class="pp-badge ${tone[r.status] || 'mute'}">${esc({ pending: 'With the AMC desk', converted: 'Contract created', declined: 'Declined' }[r.status] || r.status)}</span></div></article>`).join('')}` : '';
    if (st.newPick == null) return `<div class="amc-new"><button type="button" class="btn btn-primary btn-sm" data-amc="newpick">+ New AMC request</button></div>${list}`;
    const d = st.data || {}; const orders = myOrders(); const f = st.reqForm || {};
    const cov = Object.entries(d.coverage || {});
    return `<form class="cpo-form amc-new" id="amcReqForm"><p class="cpo-form-h">New AMC request <small>goes to the AMC desk of the customer's state</small></p>
      <div class="cpo-grid">
        <label>Customer / machine<select name="order_id" required><option value="">Choose…</option>${orders.map((o) => `<option value="${esc(o.order_id)}" ${o.order_id === f.order_id ? 'selected' : ''}>${esc(o.customer)}${o.company ? ` · ${esc(o.company)}` : ''} · ${esc(o.machine || '')} · ${esc(o.order_id)}</option>`).join('')}</select></label>
        <label>Coverage<select name="coverage">${cov.map(([k, l]) => `<option value="${esc(k)}" ${(f.coverage || 'non_comprehensive') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Visits a year<select name="visits_per_year">${[2, 3, 4, 6, 12].map((v) => `<option ${String(f.visits_per_year || 4) === String(v) ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Term<select name="duration_months">${[12, 24, 36].map((m) => `<option value="${m}">${m} months</option>`).join('')}</select></label>
        <label>Expected value (₹ a year)<input type="number" name="amc_value" min="0" step="500" value="${esc(f.amc_value || '')}" placeholder="e.g. 60000"></label>
      </div>
      <label>Note for the AMC desk<input name="notes" maxlength="300" placeholder="e.g. customer wants quarterly visits, call after 4 pm"></label>
      <div class="cpo-acts"><button type="submit" class="btn btn-primary btn-sm" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Sending…' : 'Send to the AMC desk'}</button><button type="button" class="btn btn-ghost btn-sm" data-amc="newcancel">Cancel</button>${f.error ? `<span class="cpo-bad" role="alert">${esc(f.error)}</span>` : ''}</div></form>${list}`;
  }
  async function submitAmcReq(form) {
    const v = formData(form); st.reqForm = { ...v, error: '' };
    if (!v.order_id) { st.reqForm.error = 'Choose the customer / machine.'; render(); return; }
    st.busy = true; render();
    try {
      const r = await api('/amc/requests', { method: 'POST', body: { order_id: v.order_id, coverage: v.coverage, visits_per_year: Number(v.visits_per_year), duration_months: Number(v.duration_months), amc_value: v.amc_value ? Number(v.amc_value) : undefined, notes: v.notes } });
      st.busy = false; st.newPick = null; st.reqForm = null;
      st.sent = { text: `AMC request ${r.id} sent to the AMC desk${r.state ? ` (${r.state})` : ''}: ${r.sent_to} coordinator(s) notified. You get a notice when the contract is created.`, wa: null };
      await loadAmcReqs(); render();
    } catch (e) { st.busy = false; st.reqForm.error = e.message || 'Could not send.'; render(); }
  }
  async function loadAmcReqs() { try { st.amcReqs = (await api('/amc/requests/mine')).requests || []; } catch (_) { st.amcReqs = []; } }

  function render() {
    const body = $('amcSpBody'); if (!body) return;
    const d = st.data; const c = d ? d.counts : {};
    const list = !d ? [] : st.filter === 'need' ? d.need : d.contracts.filter((x) => (st.filter === 'active' ? x.state === 'active' : x.state !== 'active'));
    body.innerHTML = `<div class="amc-tabs" role="tablist"><button type="button" role="tab" class="amc-tab${st.tab === 'amc' ? ' on' : ''}" data-amctab="amc" aria-selected="${st.tab === 'amc'}">AMC contracts</button>
        <button type="button" role="tab" class="amc-tab${st.tab === 'spares' ? ' on' : ''}" data-amctab="spares" aria-selected="${st.tab === 'spares'}">Spare parts</button></div>
      ${st.msg ? `<p class="pp-msg" role="status">${esc(st.msg)}</p>` : ''}
      ${sentBox()}
      ${!d ? '<p class="pp-mute">Loading…</p>' : st.tab === 'spares' ? sparesHtml() : `${newAmcHtml()}<div class="pp-tiles">
          <button type="button" class="pp-tile warn${st.filter === 'need' ? ' on' : ''}" data-amcf="need"><span>Needs an AMC</span><b>${c.need}</b><small>won orders without an AMC</small></button>
          <button type="button" class="pp-tile${st.filter === 'active' ? ' on' : ''}" data-amcf="active"><span>Active AMCs</span><b>${c.active}</b><small>in force</small></button>
          <button type="button" class="pp-tile bad${st.filter === 'renewal' ? ' on' : ''}" data-amcf="renewal"><span>Renewal due</span><b>${c.renewal_due}</b><small>within 60 days or expired</small></button></div>
        ${list.length ? list.map((x) => (st.filter === 'need' ? needCard(x) : contractCard(x))).join('') : `<div class="pp-empty">${st.filter === 'need' ? '✓ Every won order has an AMC.' : 'Nothing here.'}</div>`}`}`;
    wire();
  }
  const findItem = (id) => { const d = st.data || {}; return (d.need || []).find((x) => x.order_id === id) || (d.contracts || []).find((x) => x.id === id); };
  function wire() {
    const body = $('amcSpBody');
    body.querySelectorAll('[data-amctab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.amctab; st.msg = ''; st.form = null; render(); if (st.tab === 'spares') loadSpares(); }; });
    body.querySelectorAll('[data-amcf]').forEach((b) => { b.onclick = () => { st.filter = b.dataset.amcf; st.form = null; st.msg = ''; render(); }; });
    body.querySelectorAll('[data-amc]').forEach((b) => { b.onclick = () => act(b.dataset.amc, b.dataset.id, b.dataset.lead); });
    body.querySelectorAll('[data-cov]').forEach((b) => { b.onclick = () => { const f = b.closest('form'); st.form = { ...st.form, ...formData(f), coverage: b.dataset.cov }; render(); }; });
    body.querySelectorAll('form[data-amcform]').forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); submitAmc(f); }; });
    const sp = $('spForm'); if (sp) sp.onsubmit = (e) => { e.preventDefault(); submitSpare(sp); };
    const rf = $('amcReqForm'); if (rf) rf.onsubmit = (e) => { e.preventDefault(); submitAmcReq(rf); };
  }
  const formData = (f) => { const o = {}; new FormData(f).forEach((v, k) => { o[k] = v; }); return o; };
  async function submitAmc(f) {
    const kind = f.dataset.amcform; const id = f.dataset.id; const v = formData(f); st.form = { ...st.form, ...v, error: '' }; const x = findItem(id) || {};
    st.busy = true; render();
    try {
      let made = null;
      if (kind === 'new') made = await window.tpCreateAmc({ order_id: id, start_date: v.start_date, duration_months: Number(v.duration_months), visits_per_year: Number(v.visits_per_year), amc_value: v.amc_value, coverage: st.form.coverage || 'non_comprehensive', billing: v.billing, notes: v.notes, payment_before_visit: v.payment_before_visit ? 1 : 0 });
      else if (kind === 'renew') made = await api(`/amc/${encodeURIComponent(id)}/renew`, { method: 'POST', body: { start_date: v.start_date, duration_months: Number(v.duration_months), visits_per_year: Number(v.visits_per_year), amc_value: v.amc_value, coverage: st.form.coverage || x.coverage, billing: v.billing, notes: v.notes, payment_before_visit: v.payment_before_visit ? 1 : 0 } });
      else await api(`/amc/${encodeURIComponent(id)}/renewal-disposition`, { method: 'PATCH', body: { disposition: v.disposition, callback_at: v.callback_at ? new Date(v.callback_at).toISOString() : undefined, remarks: v.remarks } });
      if (kind === 'new' && !made) { st.busy = false; render(); return; } // the approver closed the acceptance box
      st.busy = false; st.form = null; st.newPick = null;
      if (made && made.id) await sendToCustomer(`/amc/${encodeURIComponent(made.id)}/send-customer`, `AMC ${made.id} for ${x.customer || 'the customer'}`);
      st.msg = kind === 'call' ? 'Renewal call saved.' : (made && made.stage === 'requested' ? (kind === 'renew' ? 'Renewal request sent to the AMC desk. They prepare it; the new term' : 'Request sent to the AMC desk. They prepare the contract; it') + ' starts after approval and the customer\'s acceptance.' : made && made.stage === 'prepared' ? 'Contract prepared and sent for approval; it activates after the customer accepts.' : ''); // 21 Dec 2026 (D8)
      if (kind !== 'call' && !(made && made.stage)) st.filter = 'active';
      await load();
    } catch (e) { st.busy = false; st.form.error = e.message || 'Could not save.'; render(); }
  }
  async function submitSpare(f) {
    const v = formData(f); st.form = { kind: 'spare' };
    if (!v.order_id || !v.part_id) { st.form.error = 'Choose the customer and the part.'; render(); return; }
    st.busy = true; render();
    try {
      const made = await api('/spares/requests', { method: 'POST', body: { order_id: v.order_id, part_id: v.part_id, qty: Number(v.qty) || 1, notes: [v.urgency && /Urgent/.test(v.urgency) ? 'URGENT: machine stopped' : '', v.notes].filter(Boolean).join(' | ') || undefined } });
      st.busy = false; st.form = null; st.msg = '';
      if (made && made.id) await sendToCustomer(`/spares/requests/${encodeURIComponent(made.id)}/send-customer`, `Spare request ${made.id} sent to Stores`);
      st.reqs = null; await loadSpares();
    } catch (e) { st.busy = false; st.form.error = e.message || 'Could not send.'; render(); }
  }
  function act(kind, id, lead) {
    if (kind === 'newpick') { st.newPick = ''; st.sent = null; st.reqForm = null; render(); return; }
    if (kind === 'newcancel') { st.newPick = null; st.reqForm = null; render(); return; }
    const x = findItem(id) || myOrders().find((o) => o.order_id === id) || {};
    if (kind === 'new' || kind === 'renew' || kind === 'call') { st.form = { kind, id }; render(); return; }
    if (kind === 'cancel') { st.form = null; render(); return; }
    if (kind === 'open') { if (typeof window.openQuickCall === 'function') window.openQuickCall(lead); return; }
    if (kind === 'offer' || kind === 'remind') {
      const ph = String(x.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      const me = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Technopac';
      const tx = kind === 'offer'
        ? `Dear ${x.customer || 'Sir / Madam'},\nTo keep your ${x.machine || 'machine'} running without breakdowns, we offer an Annual Maintenance Contract: planned preventive service visits, priority breakdown support and genuine spares. Shall I share the AMC options and price?\n— ${me}`
        : `Dear ${x.customer || 'Sir / Madam'},\nYour AMC ${x.id} for ${x.machine || 'your machine'} ${x.days_left < 0 ? `ended on ${day(x.expiry)}` : `ends on ${day(x.expiry)}`}. Renew it to keep the preventive visits and priority support going.${x.value ? ` Current value: ${inr(x.value)} a year.` : ''} Shall I send the renewal?\n— ${me}`;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener');
      st.msg = 'WhatsApp opened.'; render();
    }
  }
  async function loadSpares() {
    try { const [p, r] = await Promise.all([st.parts ? Promise.resolve(st.parts) : api('/spares/parts'), api('/spares/requests')]); st.parts = p || []; st.reqs = r || []; } catch (e) { st.parts = st.parts || []; st.reqs = st.reqs || []; st.msg = e.message || 'Could not load spares.'; }
    render();
  }
  async function load() {
    loadAmcReqs().then(() => { if (st.tab === 'amc') render(); });
    try { st.data = await api('/amc/mine-overview'); } catch (e) { st.data = { need: [], contracts: [], counts: { need: 0, active: 0, renewal_due: 0 }, coverage: {}, billing: {} }; st.msg = e.message || 'Could not load AMCs.'; }
    if (st.filter === 'need' && !st.data.need.length && st.data.counts.renewal_due) st.filter = 'renewal';
    render(); if (st.tab === 'spares') loadSpares();
  }
  function watch() {
    const v = $('view-amcspares'); if (!v || v.dataset.amcWatch) return; v.dataset.amcWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) { st.form = null; st.msg = ''; load(); } was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
