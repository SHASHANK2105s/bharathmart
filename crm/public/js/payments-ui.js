/* Pending payments (1 Dec 2026, owner: "a Pending payments option: when the person clicks it the outstanding amount is
 * shown with the last payment and the other details needed to complete the payment; Orders & payments feels clumsy,
 * make it simple").
 * One screen, one card per order with money still to come, most urgent first:
 *   outstanding (and how much of the total is paid), the last payment (verified / waiting for Accounts / rejected, with
 *   mode and UTR), the next instalment (amount, due date, days overdue, the date the customer promised), whether the
 *   proforma invoice went out, the order confirmation, and four actions: Record payment, Send reminder (WhatsApp with
 *   the amount, due date and the bank / UPI details), Call, Promised date.
 * Tiles at the top (To collect / Overdue / Due in 7 days / Waiting for Accounts) are also the filters.
 * Data: GET /api/collections/pending (the salesman's own orders; all for Accounts and management).
 * Opened from the menu item "Pending payments" (Sales Engineer and Accounts) and from the strip on Orders & payments. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const IST = 'Asia/Kolkata';
  const toTs = (v) => (v == null || v === '' ? null : /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v).length === 10 ? `${v}T10:00:00+05:30` : v).getTime());
  const day = (v) => { const t = toTs(v); return t ? new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST }) : ''; };
  const daysFrom = (v) => { const t = toTs(v); if (!t) return null; const a = new Date(new Date().toLocaleDateString('en-CA', { timeZone: IST })).getTime(); const b = new Date(new Date(t).toLocaleDateString('en-CA', { timeZone: IST })).getTime(); return Math.round((b - a) / 86400000); };
  const FILTERS = [['pending', 'All to collect'], ['overdue', 'Overdue'], ['due_soon', 'Due in 7 days'], ['awaiting', 'Waiting for Accounts'], ['no_plan', 'No payment dates'], ['paid', 'Fully paid']];
  const st = { data: null, filter: 'pending', q: '', busy: false, promise: null, msg: '' };

  function stateBadge(i) {
    const n = i.next_due;
    if (i.state === 'paid') return '<span class="pp-badge ok">✓ Fully paid</span>';
    if (i.state === 'awaiting') return `<span class="pp-badge info">${inr(i.awaiting)} waiting for Accounts check</span>`;
    if (i.state === 'overdue') return `<span class="pp-badge bad">Overdue${n && n.days_overdue ? ` ${n.days_overdue} day${n.days_overdue === 1 ? '' : 's'}` : ''}</span>`;
    if (i.state === 'due_soon' && n) { const d = daysFrom(n.due); return `<span class="pp-badge warn">${d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `Due ${day(n.due)}`}</span>`; }
    if (i.state === 'no_plan') return '<span class="pp-badge mute">No payment dates set</span>';
    return n && n.due ? `<span class="pp-badge mute">Next due ${esc(day(n.due))}</span>` : '<span class="pp-badge mute">Due on a milestone</span>';
  }
  function lastPayment(p) {
    if (!p) return '<span class="pp-mute">No payment yet</span>';
    const tag = p.status === 'verified' ? '<span class="pp-ok">✓ verified</span>' : p.status === 'pending' ? '<span class="pp-info">⏳ waiting for Accounts</span>' : `<span class="pp-bad">✕ rejected${p.note ? `: ${esc(p.note)}` : ''}</span>`;
    return `<b>${inr(p.amount)}</b> on ${esc(day(p.date))}${p.method ? ` · ${esc(p.method)}` : ''}${p.ref ? ` · ${esc(p.ref)}` : ''} · ${tag}`;
  }
  function nextDue(i) {
    if (i.state !== 'paid' && !i.has_plan) return `<b>${inr(i.balance)}</b> · <span class="pp-warn">no payment dates yet: set them so reminders go out on time</span>`;
    const n = i.next_due; if (!n || i.state === 'paid') return '<span class="pp-mute">—</span>';
    const d = n.due ? daysFrom(n.due) : null;
    const when = !n.due ? `when ${esc(n.milestone || 'the milestone is reached')}` : n.status === 'overdue' ? `<span class="pp-bad">was due ${esc(day(n.due))}</span>` : d === 0 ? 'due today' : `due ${esc(day(n.due))}${d != null && d > 0 ? ` (in ${d} day${d === 1 ? '' : 's'})` : ''}`;
    return `<b>${inr(n.amount)}</b> · ${esc(n.label || 'Instalment')} · ${when}${n.promise_date ? ` · <span class="pp-info">promised ${esc(day(n.promise_date))}</span>` : ''}`;
  }
  function card(i) {
    const promiseOpen = st.promise === i.order_id;
    return `<article class="pp-card ${esc(i.state)}" data-order="${esc(i.order_id)}">
      <div class="pp-top"><div><h3>${esc(i.customer)}${i.company && i.company !== i.customer ? ` <span class="pp-co">${esc(i.company)}</span>` : ''}</h3>
        <p class="pp-sub">${esc(i.order_id)}${i.machine ? ` · ${esc(i.machine)}` : ''}${i.owner && st.data && st.data.can_verify ? ` · ${esc(i.owner)}` : ''}${i.delivery_date ? ` · delivery ${esc(day(i.delivery_date))}` : ''}</p></div>${stateBadge(i)}</div>
      <div class="pp-money"><div><span class="pp-l">${i.state === 'paid' ? 'Paid in full' : 'Outstanding'}</span><b class="pp-big">${inr(i.state === 'paid' ? i.received : i.balance)}</b></div>
        <div class="pp-prog"><div class="pp-bar"><span style="width:${i.pct}%"></span></div><small>${inr(i.received)} of ${inr(i.payable)} received · ${i.pct}%</small></div></div>
      <dl class="pp-facts">
        <div><dt>Last payment</dt><dd>${lastPayment(i.last_payment)}</dd></div>
        <div><dt>Next to collect</dt><dd>${nextDue(i)}</dd></div>
        <div><dt>Proforma invoice</dt><dd>${i.proforma ? `${esc(i.proforma.number)} · ${i.proforma.sent_at ? `sent ${esc(day(i.proforma.sent_at))}` : '<span class="pp-warn">made, not sent</span>'}` : '<span class="pp-warn">not made yet</span>'}</dd></div>
        <div><dt>Order confirmation</dt><dd>${i.confirmation ? `${esc(i.confirmation.id)} · ${i.confirmation.status === 'confirmed' ? '<span class="pp-ok">confirmed by the customer</span>' : i.confirmation.status === 'disputed' ? '<span class="pp-bad">customer reported a difference</span>' : 'sent, waiting for the customer'}` : '<span class="pp-mute">goes after the first verified payment</span>'}</dd></div>
      </dl>
      ${promiseOpen ? `<div class="pp-promise"><label>Customer promised to pay on <input type="date" id="ppPromiseDate" min="${new Date().toLocaleDateString('en-CA', { timeZone: IST })}"></label>
        <input id="ppPromiseNote" maxlength="200" placeholder="Note (optional), e.g. after their bank loan is released"><button type="button" class="btn btn-primary btn-sm" data-pp="promise-save">Save</button><button type="button" class="btn btn-ghost btn-sm" data-pp="promise-cancel">Cancel</button></div>` : ''}
      <div class="pp-acts">
        ${i.state === 'paid' ? `<button type="button" class="btn btn-ghost btn-sm" data-pp="pay">View payments</button>` : `<button type="button" class="btn btn-primary btn-sm" data-pp="pay">Record payment</button>`}
        ${i.state !== 'paid' && !i.has_plan ? '<button type="button" class="btn btn-ghost btn-sm" data-pp="pay">Set payment dates</button>' : ''}
        ${i.state !== 'paid' && i.phone ? '<button type="button" class="btn btn-ghost btn-sm" data-pp="remind">Send reminder on WhatsApp</button>' : ''}
        ${i.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${esc(String(i.phone).replace(/[^\d+]/g, ''))}">Call ${esc(i.phone)}</a>` : ''}
        ${i.state !== 'paid' && i.next_due && i.next_due.instalment_id ? '<button type="button" class="btn btn-ghost btn-sm" data-pp="promise">Promised date</button>' : ''}
        <button type="button" class="pp-link" data-pp="open">Open customer</button>
      </div></article>`;
  }
  function render() {
    const v = $('view-payments'); if (!v) return;
    const d = st.data; const t = d ? d.totals : null;
    const inFilter = (i, k) => (k === 'pending' ? i.state !== 'paid' : k === 'awaiting' ? i.awaiting > 0 : i.state === k);
    const list = !d ? [] : d.items.filter((i) => inFilter(i, st.filter))
      .filter((i) => !st.q || `${i.customer} ${i.company} ${i.order_id} ${i.machine} ${i.phone}`.toLowerCase().includes(st.q.toLowerCase()));
    const count = (k) => (!d ? 0 : d.items.filter((i) => inFilter(i, k)).length);
    v.querySelector('#ppBody').innerHTML = `
      ${!d ? '<p class="pp-mute">Loading…</p>' : `<div class="pp-tiles">
        <button type="button" class="pp-tile${st.filter === 'pending' ? ' on' : ''}" data-ppf="pending"><span>To collect</span><b>${inr(t.outstanding)}</b><small>${t.pending_orders} order${t.pending_orders === 1 ? '' : 's'}</small></button>
        <button type="button" class="pp-tile bad${st.filter === 'overdue' ? ' on' : ''}" data-ppf="overdue"><span>Overdue</span><b>${inr(t.overdue)}</b><small>${t.overdue_orders} order${t.overdue_orders === 1 ? '' : 's'}</small></button>
        <button type="button" class="pp-tile warn${st.filter === 'due_soon' ? ' on' : ''}" data-ppf="due_soon"><span>Due in 7 days</span><b>${inr(t.due_week)}</b><small>${count('due_soon')} order${count('due_soon') === 1 ? '' : 's'}</small></button>
        <button type="button" class="pp-tile info${st.filter === 'awaiting' ? ' on' : ''}" data-ppf="awaiting"><span>Waiting for Accounts check</span><b>${inr(t.awaiting)}</b><small>${count('awaiting')} order${count('awaiting') === 1 ? '' : 's'} · paid, being checked</small></button>
      </div>
      <div class="pp-bar-row"><input type="search" id="ppSearch" placeholder="Search customer, order or phone" value="${esc(st.q)}" aria-label="Search">
        <div class="pp-chips" role="group" aria-label="Show">${FILTERS.map(([k, l]) => `<button type="button" class="pp-chip${st.filter === k ? ' on' : ''}" data-ppf="${k}" aria-pressed="${st.filter === k}">${esc(l)} <small>${count(k)}</small></button>`).join('')}</div></div>
      ${st.msg ? `<p class="pp-msg" role="status">${esc(st.msg)}</p>` : ''}
      ${list.length ? list.map(card).join('') : `<div class="pp-empty">${st.filter === 'pending' ? '🎉 Nothing to collect: every order is fully paid.' : 'No orders here.'}</div>`}`}`;
    wire();
  }
  function wire() {
    const v = $('view-payments');
    v.querySelectorAll('[data-ppf]').forEach((b) => { b.onclick = () => { st.filter = b.dataset.ppf; st.msg = ''; render(); }; });
    const s = $('ppSearch'); if (s) s.oninput = () => { st.q = s.value; const pos = s.selectionStart; render(); const n = $('ppSearch'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    v.querySelectorAll('.pp-card').forEach((c) => {
      const i = st.data.items.find((x) => x.order_id === c.dataset.order); if (!i) return;
      c.querySelectorAll('[data-pp]').forEach((b) => { b.onclick = () => act(b.dataset.pp, i); });
    });
  }
  function reminderText(i) {
    const p = (st.data && st.data.pay_to) || {}; const n = i.next_due;
    const amount = n && n.amount ? Math.min(n.amount, i.balance) : i.balance;
    const me = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || p.company || 'Technopac';
    const lines = [`Dear ${i.customer || 'Sir / Madam'},`,
      `This is a gentle reminder from ${p.company || 'Technopac'} for order ${i.order_id}${i.machine ? ` (${i.machine})` : ''}.`,
      `Amount due: ${inr(amount)}${n && n.due ? ` ${n.status === 'overdue' ? 'was due on' : 'by'} ${day(n.due)}` : ''}${n && n.label ? ` (${n.label})` : ''}.`,
      `Received so far: ${inr(i.received)} of ${inr(i.payable)}. Balance: ${inr(i.balance)}.`];
    if (p.account_no) lines.push(`Bank: ${p.account_name}, ${p.bank}${p.branch ? ` (${p.branch})` : ''}, A/c ${p.account_no}, IFSC ${p.ifsc}.`);
    if (p.upi) lines.push(`UPI: ${p.upi}`);
    lines.push('After paying, please send us the UTR / reference number so we can confirm it quickly.', `Thank you. — ${me}`);
    return lines.join('\n');
  }
  async function act(kind, i) {
    if (kind === 'pay') {
      if (typeof window.openOrderPayments !== 'function') { st.msg = 'The payment window is not available here.'; render(); return; }
      await window.openOrderPayments(i.order_id);
      const watch = new MutationObserver(() => { if (!document.getElementById('colOverlay')) { watch.disconnect(); load(); } });
      watch.observe(document.body, { childList: true });
    } else if (kind === 'remind') {
      const ph = String(i.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(reminderText(i))}`, '_blank', 'noopener');
      st.msg = `Reminder opened in WhatsApp for ${i.customer}.`; render();
    } else if (kind === 'promise') { st.promise = i.order_id; render(); const d = $('ppPromiseDate'); if (d) d.focus(); }
    else if (kind === 'promise-cancel') { st.promise = null; render(); }
    else if (kind === 'promise-save') {
      const date = $('ppPromiseDate') && $('ppPromiseDate').value; if (!date) { $('ppPromiseDate').focus(); return; }
      try { await api(`/collections/instalments/${encodeURIComponent(i.next_due.instalment_id)}/promise`, { method: 'POST', body: { promise_date: date, note: ($('ppPromiseNote') || {}).value || '' } });
        st.promise = null; st.msg = `Saved: ${i.customer} promised to pay on ${day(date)}. A payment call is set for that day.`; await load(); }
      catch (e) { st.msg = e.message || 'Could not save the date.'; render(); }
    } else if (kind === 'open') {
      if (typeof window.openQuickCall === 'function') window.openQuickCall(i.lead_id);
    }
  }
  async function load() {
    if (st.busy) return; st.busy = true;
    try { st.data = await api('/collections/pending'); } catch (e) { st.data = { items: [], totals: { outstanding: 0, overdue: 0, due_week: 0, awaiting: 0, pending_orders: 0, overdue_orders: 0 }, pay_to: {} }; st.msg = e.message || 'Could not load the payments.'; }
    st.busy = false; render(); strip();
  }
  // Orders & payments: a short strip on top that says what is left to collect and opens this screen.
  function strip() {
    const ov = $('view-orders'); if (!ov || !st.data) return;
    let s = $('ppStrip');
    if (!s) { s = document.createElement('div'); s.id = 'ppStrip'; s.className = 'pp-strip'; const top = ov.querySelector('.topbar'); if (top && top.nextSibling) ov.insertBefore(s, top.nextSibling); else ov.prepend(s); }
    const t = st.data.totals;
    s.innerHTML = t.pending_orders ? `<span><b>${inr(t.outstanding)}</b> to collect from ${t.pending_orders} order${t.pending_orders === 1 ? '' : 's'}${t.overdue ? ` · <b class="pp-bad">${inr(t.overdue)} overdue</b>` : ''}${t.awaiting ? ` · ${inr(t.awaiting)} waiting for Accounts` : ''}</span><button type="button" class="btn btn-primary btn-sm" id="ppStripOpen">Open Pending payments</button>`
      : '<span>✓ Nothing left to collect on your orders.</span>';
    const b = $('ppStripOpen'); if (b) b.onclick = () => window.openPendingPayments();
  }
  window.openPendingPayments = () => {
    const btn = document.querySelector('#seNavList .nav-item[data-view="payments"]:not(.se-nav-off)') || document.querySelector('#navList .nav-item[data-view="payments"]');
    if (btn) btn.click();
  };
  function watch() {
    ['view-payments', 'view-orders'].forEach((id) => {
      const v = $(id); if (!v || v.dataset.ppWatch) return; v.dataset.ppWatch = '1';
      let was = v.classList.contains('active');
      new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) load(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
      if (was) load();
    });
  }
  window.loadPendingPayments = load;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
