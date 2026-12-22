/* Accounts panel (spec 2.14, 24 Oct 2026). Takes over the Accounts view for the Accounts team: KPI tiles that are also
 * the work queues (To verify, Overdue, Outstanding, Credit hold, Fully paid, All), receivables ageing, an order table
 * and a details panel (payment summary, ledger, credit hold). Data: GET /api/accounts-panel. Actions reuse the existing
 * endpoints: payment review POST /api/collections/reports/:id/review (verify / reject with reason), Record payment
 * (openRecordPayment), and the new POST /api/accounts-panel/orders/:id/credit-hold. "Full Accounts screen" shows the
 * existing screen (Tally export etc.). Other roles see no change. Loaded after app.js. */
(function () {
  'use strict';

  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  // 24 Nov 2026: the Super Admin gets the same Accounts panel (control over receivables, verification, books).
  const isAccounts = () => { const u = me(); return !!u && (u.tier === 'accounts' || u.tier === 'super_admin'); };
  const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const lakh = (v) => { const n = Number(v) || 0; return n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : inr(n); };
  const num = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const fmtDay = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const fmtAny = (v) => (!v ? '—' : /^\d+$/.test(String(v)) ? fmtDay(Number(v)) : String(v).slice(0, 10));
  const P = {
    check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    wallet: '<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', done: '<path d="M20 6 9 17l-5-5"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  };
  const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n] || ''}</svg>`;
  const QUEUE = {
    verify: { label: 'Payments to verify', icon: 'check', tone: 'blue' }, clear: { label: 'To clear for production', icon: 'done', tone: 'green' }, overdue: { label: 'Overdue', icon: 'alarm', tone: 'red' },
    nodates: { label: 'No payment dates', icon: 'wallet', tone: 'amber' },
    outstanding: { label: 'Outstanding', icon: 'wallet', tone: 'amber' }, hold: { label: 'Credit hold', icon: 'lock', tone: 'purple' },
    paid: { label: 'Fully paid', icon: 'done', tone: 'green' }, all: { label: 'All orders', icon: 'list', tone: 'slate' },
  };

  let st = { queue: 'verify', page: 1, search: '', selected: null, full: false };
  let last = null; let loading = false;

  const view = () => document.getElementById('view-accounts');
  function root() {
    const v = view(); if (!v) return null;
    let r = document.getElementById('acctRoot');
    if (!r) { r = document.createElement('div'); r.id = 'acctRoot'; r.className = 'acct-root'; v.insertBefore(r, v.firstChild); }
    return r;
  }
  function setFull(full) {
    st.full = full; const v = view(); if (!v) return;
    v.classList.toggle('acct-on', !full);
    let back = document.getElementById('acctBackBar');
    if (full && !back) {
      back = document.createElement('div'); back.id = 'acctBackBar'; back.className = 'acct-back';
      back.innerHTML = '<button type="button" class="btn btn-primary btn-sm" id="acctBackBtn">Back to Accounts panel</button><span class="acct-muted">Full Accounts screen (Tally export, payment terms)</span>';
      v.insertBefore(back, v.firstChild); document.getElementById('acctBackBtn').onclick = () => { setFull(false); load(); };
    }
    if (back) back.hidden = !full;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="acct-head"><div><h1>Accounts</h1><p class="acct-sub">Verify payments, follow up receivables and flag credit holds to managers.</p></div>
        <div class="acct-head-ctl"><button type="button" class="btn btn-ghost acct-btn" id="acctFull" title="The older full list (payment terms per order)">${icon('file', 16)} Full order list</button></div></header>
      <div id="acctStatus" role="status" aria-live="polite"></div>
      <div class="acct-kpis" id="acctKpis" role="tablist" aria-label="Work queues"></div>
      <div class="acct-layout"><div class="acct-main" id="acctMain"></div><aside class="card acct-panel" id="acctPanel" aria-label="Order details"></aside></div>`;
    document.getElementById('acctFull').onclick = () => setFull(true);
  }
  function msg(t, tone) { const el = document.getElementById('acctStatus'); if (!el) return; el.className = t ? `acct-status acct-status-${tone || 'info'}` : ''; el.textContent = t || ''; }

  async function load(opts = {}) {
    // A load asked for while one is in flight (e.g. a tile clicked during the refresh after Verify) used to be dropped,
    // so the click was lost and the old queue came back. It now runs as soon as the current load finishes.
    if (loading) { load.again = load.again && opts.background ? load.again : opts; return; } loading = true;
    const qs = new URLSearchParams({ queue: st.queue, page: String(st.page) }); if (st.search) qs.set('search', st.search);
    if (!last) document.getElementById('acctKpis').innerHTML = '<div class="acct-kpi acct-skel"></div>'.repeat(6);
    try {
      last = await api(`/accounts-panel?${qs}`); msg(''); st.page = last.page; render();
      const firstId = (last.items[0] || {}).order_id || (last.items[0] || {}).id;
      const keep = st.selected && last.items.some((x) => (x.order_id || x.id) === st.selected);
      // A background refresh leaves the open order alone while the user is working in it (typing a credit-hold reason).
      const panel = document.getElementById('acctPanel');
      const editing = opts.background && keep && panel && panel.dataset.order === st.selected && panel.contains(document.activeElement) && document.activeElement !== panel;
      if (editing) { /* leave the panel untouched */ } else if (keep || firstId) select(keep ? st.selected : firstId); else panelEmpty();
    } catch (e) {
      msg(e.status === 403 ? 'You do not have access to the Accounts panel.' : `Could not load the Accounts panel: ${e.message || 'error'}.`, 'error');
    } finally {
      loading = false;
      if (load.again) { const next = load.again; load.again = null; load(next); }
    }
  }

  function render() {
    const d = last; const k = d.kpis;
    const tile = (key, value, foot) => `<button type="button" role="tab" aria-selected="${st.queue === key}" class="acct-kpi acct-t-${QUEUE[key].tone} ${st.queue === key ? 'active' : ''}" data-queue="${key}">
      <span class="acct-kpi-ic">${icon(QUEUE[key].icon, 22)}</span><span class="acct-kpi-b"><span class="acct-kpi-l">${esc(QUEUE[key].label)}</span><span class="acct-kpi-v">${value}</span><span class="acct-kpi-f">${foot}</span></span></button>`;
    document.getElementById('acctKpis').innerHTML = [
      tile('verify', num(k.to_verify), k.to_verify ? `${lakh(k.to_verify_amount)} reported` : 'nothing waiting'),
      tile('clear', num(k.to_clear || 0), k.to_clear ? `${num(k.to_clear_ready || 0)} ready · payment conditions met` : 'nothing waiting'),
      tile('overdue', lakh(k.overdue), `${num(k.overdue_count)} orders · past the due date`),
      tile('nodates', lakh(k.nodates || 0), `${num(k.nodates_count || 0)} orders · set instalment dates`),
      tile('outstanding', lakh(k.outstanding), `${num(k.outstanding_count)} orders with a balance`),
      tile('hold', num(k.on_hold), 'flagged to managers'),
      tile('paid', num(d.counts.paid), `${lakh(k.received)} received in all`),
      tile('all', num(d.counts.all), `${lakh(k.order_value)} order value`),
    ].join('');
    document.querySelectorAll('#acctKpis [data-queue]').forEach((b) => b.addEventListener('click', () => { st.queue = b.dataset.queue; st.page = 1; st.selected = null; load(); }));

    const maxAge = Math.max(1, ...d.ageing.map((a) => a.amount));
    const from = d.total ? (d.page - 1) * d.per_page + 1 : 0; const to = Math.min(d.page * d.per_page, d.total);
    document.getElementById('acctMain').innerHTML = `
      ${k.amount_not_recorded ? `<p class="acct-note">${num(k.amount_not_recorded)} order(s) have no amount recorded, so they are not counted in the totals.</p>` : ''}
      <section class="card acct-ageing" aria-labelledby="acctAgeT"><h2 id="acctAgeT">Receivables ageing <span class="acct-muted">(outstanding balance by days since the order)</span></h2>
        <ul>${d.ageing.map((a) => `<li><span class="acct-age-l">${esc(a.label)}</span><span class="acct-age-bar"><span style="width:${a.amount ? Math.max(3, (a.amount / maxAge) * 100) : 0}%"></span></span><span class="acct-age-v">${lakh(a.amount)} <span class="acct-muted">· ${num(a.count)}</span></span></li>`).join('')}</ul></section>
      <section class="card acct-list" aria-label="${esc(QUEUE[d.queue].label)}">
        <form class="acct-filters" id="acctFilterForm" role="search"><h2>${icon(QUEUE[d.queue].icon, 18)} ${esc(QUEUE[d.queue].label)} <span class="acct-count">${num(d.total)}</span></h2>
          <label class="acct-search">${icon('search', 16)}<input type="search" id="acctSearch" placeholder="Search order, customer, reference..." value="${esc(st.search)}" aria-label="Search this queue"></label>
          <button type="submit" class="btn btn-primary btn-sm acct-btn-primary">Search</button></form>
        ${d.items.length ? table(d) : `<div class="acct-empty">${d.queue === 'verify' ? 'No payments are waiting to be verified.' : 'Nothing in this queue.'}</div>`}
        <div class="acct-pager"><span>Showing ${num(from)} to ${num(to)} of ${num(d.total)}</span><span class="acct-pages">${pager(d.page, d.pages)}</span></div>
      </section>`;
    const m = document.getElementById('acctMain');
    document.getElementById('acctFilterForm').onsubmit = (e) => { e.preventDefault(); st.search = document.getElementById('acctSearch').value.trim(); st.page = 1; load(); };
    m.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { st.page = Number(b.dataset.pg); load(); }));
    m.querySelectorAll('tr[data-oid]').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('button')) return; select(tr.dataset.oid); }));
    m.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => select(b.dataset.open)));
    m.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => review(b.dataset.review, b.dataset.decision)));
  }
  const statusPill = (r) => `<span class="acct-pill acct-s-${r.status}">${esc(r.status === 'paid' ? 'Fully paid' : r.status === 'partial' ? 'Part paid' : 'Unpaid')}</span>${r.overdue ? ` <span class="acct-pill acct-s-overdue" title="${esc(r.overdue_reason === 'instalment' ? 'An instalment date has passed' : r.overdue_reason === 'due_date' ? 'The order due date has passed' : `No payment dates; older than ${(last && last.overdue_rule_days) || 7} days`)}">Overdue${r.overdue_days ? ` ${num(r.overdue_days)}d` : ''}</span>` : ''}${r.no_payment_dates ? ' <span class="acct-pill acct-s-partial" title="Set the instalment dates in the payment window">No dates</span>' : ''}${r.credit_hold ? ' <span class="acct-pill acct-s-hold">Credit hold</span>' : ''}`;
  function table(d) {
    const head = (cols) => `<thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead>`;
    if (d.queue === 'verify') {
      return `<div class="acct-table-wrap"><table class="acct-table">${head(['Order', 'Amount', 'Method / reference', 'Paid on', 'Recorded by', 'Proof', 'Decision'])}<tbody>${d.items.map((r) => `<tr data-oid="${esc(r.order_id)}" class="${st.selected === r.order_id ? 'sel' : ''}">
        <th scope="row"><button type="button" class="acct-link" data-open="${esc(r.order_id)}">${esc(r.customer)}</button><div class="acct-muted">${esc(r.order_id)}</div></th>
        <td class="acct-num">${inr(r.amount)}</td><td>${esc(r.method || '—')}${r.reference ? `<div class="acct-muted">${esc(r.reference)}</div>` : ''}</td><td>${esc(fmtAny(r.paid_on))}</td>
        <td>${esc(r.reported_by || '—')}<div class="acct-muted">${esc(fmtDay(r.reported_at))}</div></td>
        <td>${r.has_proof ? `<a href="/api/collections/reports/${encodeURIComponent(r.report_id)}/proof" target="_blank" rel="noopener">View</a>` : '<span class="acct-muted">None</span>'}</td>
        <td class="acct-acts"><button type="button" class="acct-act acct-act-ok" data-review="${esc(r.report_id)}" data-decision="verify">Verify</button><button type="button" class="acct-act acct-act-bad" data-review="${esc(r.report_id)}" data-decision="reject">Reject</button></td></tr>`).join('')}</tbody></table></div>`;
    }
    return `<div class="acct-table-wrap"><table class="acct-table">${head(['Order', 'Item', 'Order date', 'Amount', 'Received', 'Balance', 'Status', 'Owner'])}<tbody>${d.items.map((r) => `<tr data-oid="${esc(r.id)}" class="${st.selected === r.id ? 'sel' : ''}">
      <th scope="row"><button type="button" class="acct-link" data-open="${esc(r.id)}">${esc(r.customer)}</button><div class="acct-muted">${esc(r.id)}</div></th>
      <td>${esc(r.item || '—')}</td><td>${esc(fmtDay(r.order_date))}<div class="acct-muted">${num(r.days)} days</div></td>
      <td class="acct-num">${r.amount_recorded ? inr(r.amount) : '<span class="acct-muted">Not recorded</span>'}</td><td class="acct-num">${inr(r.paid)}</td><td class="acct-num"><b>${inr(r.balance)}</b></td>
      <td>${statusPill(r)}${d.queue === 'clear' ? ` <span class="acct-pill ${r.advance_met ? 'acct-s-paid' : 'acct-s-partial'}">${r.advance_met ? 'Advance verified' : 'Advance pending'}</span>` : ''}</td><td>${esc(r.owner)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function pager(page, pages) {
    const btn = (p, label, aria, dis, cur) => `<button type="button" class="acct-pg ${cur ? 'active' : ''}" ${dis ? 'disabled' : `data-pg="${p}"`} aria-label="${aria}" ${cur ? 'aria-current="page"' : ''}>${label}</button>`;
    let out = btn(page - 1, '‹', 'Previous page', page <= 1);
    for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) out += btn(p, p, `Page ${p}`, false, p === page);
    return out + btn(page + 1, '›', 'Next page', page >= pages);
  }

  /* ---------------------------------------------------------------- details panel */
  function panelEmpty() { document.getElementById('acctPanel').innerHTML = '<div class="acct-empty">Select an order to see its payments.</div>'; }
  async function select(id) {
    st.selected = id;
    document.querySelectorAll('#acctMain tr[data-oid]').forEach((tr) => tr.classList.toggle('sel', tr.dataset.oid === id));
    const p = document.getElementById('acctPanel');
    // Switching orders shows a loading line; reloading the same order keeps its content until the new data arrives.
    if (p.dataset.order !== id) p.innerHTML = '<div class="acct-empty">Loading order…</div>';
    try { const data = await api(`/accounts-panel/orders/${encodeURIComponent(id)}`); if (st.selected !== id) return; renderPanel(data); p.dataset.order = id; }
    catch (e) { p.innerHTML = `<div class="acct-empty">${esc(e.status === 404 ? 'This order is not available to you.' : `Could not load the order: ${e.message || 'error'}`)}</div>`; }
  }
  function renderPanel(d) {
    const o = d.order;
    document.getElementById('acctPanel').innerHTML = `
      <div class="acct-p-head"><h2>${esc(o.customer)}</h2><span class="acct-muted">${esc(o.id)} · ${esc(o.item || 'Order')}</span><div>${statusPill(o)}</div></div>
      <dl class="acct-kv">
        <dt>Order value</dt><dd>${o.amount_recorded ? inr(o.amount) : 'Not recorded'}${o.gst_basis === 'as_recorded' ? ' <span class="acct-muted">(GST split not recorded)</span>' : ''}</dd>
        <dt>Received</dt><dd>${inr(o.paid)}</dd><dt>Balance</dt><dd><b>${inr(o.balance)}</b></dd>
        <dt>Order date</dt><dd>${esc(fmtDay(o.order_date))} (${num(o.days)} days)</dd>
        <dt>Payment terms</dt><dd>${esc(o.payment_terms || 'Not set')}</dd><dt>Due date</dt><dd>${esc(fmtAny(o.payment_due_date))}</dd>
        <dt>Enquiry owner</dt><dd>${esc(o.owner)}</dd>
      </dl>
      <button type="button" class="btn btn-primary acct-btn-primary acct-wide" id="acctRecord">Record payment</button>
      <button type="button" class="btn btn-ghost acct-btn acct-wide" id="acctDates" title="Instalment dates from the PO payment terms">${o.no_payment_dates ? 'Set payment dates' : 'Payment dates / instalments'}</button>
      <h3>Payments received</h3>
      ${d.payments.length ? `<ul class="acct-ledger">${d.payments.map((p) => `<li><span>${esc(fmtAny(p.payment_date || p.created_at))}</span><span>${esc(p.method || p.type || '—')}${p.reference ? ` · ${esc(p.reference)}` : ''}</span><b>${inr(p.amount)}</b></li>`).join('')}</ul>` : '<p class="acct-muted">No payments recorded yet.</p>'}
      <h3>Before production</h3>
      <div id="acctRelease" class="acct-release"><p class="acct-muted">Loading the checks…</p></div>
      <h3>Credit hold</h3>
      ${o.credit_hold ? `<div class="acct-hold"><b>On credit hold</b><p>${esc(o.credit_hold_reason)}</p><span class="acct-muted">by ${esc(o.credit_hold_by || '—')} · ${esc(fmtDay(o.credit_hold_at))}</span></div>` : '<p class="acct-muted">Not on hold.</p>'}
      ${d.can_hold ? `<label class="acct-reason"><span>${o.credit_hold ? 'Reason for releasing' : 'Reason for the hold (sent to managers)'}</span><textarea id="acctHoldReason" rows="2" maxlength="500"></textarea></label>
        <button type="button" class="btn ${o.credit_hold ? 'btn-ghost acct-btn' : 'acct-btn-hold'} acct-wide" id="acctHoldBtn" data-hold="${o.credit_hold ? '0' : '1'}">${o.credit_hold ? 'Release credit hold' : 'Place on credit hold'}</button>
        <div class="acct-err" id="acctHoldErr" role="alert"></div>` : ''}
      ${d.hold_history.length ? `<details class="acct-hist"><summary>Hold history (${d.hold_history.length})</summary><ul>${d.hold_history.map((h) => `<li><b>${h.action === 'credit_hold_placed' ? 'Placed' : 'Released'}</b> by ${esc(h.actor || '—')} · ${esc(fmtDay(h.at))}<div>${esc(h.reason || '')}</div></li>`).join('')}</ul></details>` : ''}
      <p class="acct-muted acct-foot">A credit hold informs the enquiry owner and the managers. It does not stop dispatch or any other step.</p>`;
    document.getElementById('acctRecord').onclick = () => { if (typeof window.openRecordPayment === 'function') window.openRecordPayment(o.id); };
    // 24 Nov 2026: the payment window with the instalment plan (the same one the salesman uses); reload when it closes.
    document.getElementById('acctDates').onclick = async () => {
      if (typeof window.openOrderPayments !== 'function') return;
      await window.openOrderPayments(o.id);
      const w = new MutationObserver(() => { if (!document.getElementById('colOverlay')) { w.disconnect(); load(); } });
      w.observe(document.body, { childList: true });
    };
    document.getElementById('acctHoldBtn')?.addEventListener('click', () => creditHold(o.id, document.getElementById('acctHoldBtn').dataset.hold === '1'));
    loadRelease(o.id);
  }

  // 5 Dec 2026 (owner): the four separate steps before production. Accounts verifies payments and gives the financial
  // clearance; it does not approve the order (State Head / management) or release it (Production).
  async function loadRelease(id) {
    const box = document.getElementById('acctRelease'); if (!box) return;
    let r; try { r = await api(`/orders/${encodeURIComponent(id)}/release-checks`); } catch (e) { box.innerHTML = `<p class="acct-muted">${esc(e.message || 'Could not load the checks.')}</p>`; return; }
    if (st.selected !== id || !document.getElementById('acctRelease')) return;
    const fc = r.financial_clearance || {};
    const row = (c) => `<li class="${c.ok ? 'ok' : 'wait'}"><span aria-hidden="true">${c.ok ? '✔' : '…'}</span> ${esc(c.label)}${c.required ? '' : ' <span class="acct-muted">(not required for this order)</span>'}${!c.ok && c.message ? `<div class="acct-muted">${esc(c.message)}</div>` : ''}</li>`;
    box.innerHTML = `<ul class="acct-checks">${r.checks.map(row).join('')}</ul>
      ${fc.cleared ? `<p class="acct-muted">Financially cleared by ${esc(fc.cleared_by_name || '—')} · ${esc(fmtDay(fc.cleared_at))}${fc.note ? ` · ${esc(fc.note)}` : ''}</p>` : ''}
      ${r.released_at ? `<p class="acct-muted">Released to Production on ${esc(fmtDay(r.released_at))}.</p>` : ''}
      ${r.can_clear && !fc.cleared && !r.released_at ? `<label class="acct-reason"><span>Note (optional)</span><textarea id="acctClearNote" rows="2" maxlength="500"></textarea></label>
        <button type="button" class="btn btn-primary acct-btn-primary acct-wide" id="acctClearBtn">Mark financially cleared</button>` : ''}
      ${r.can_clear && fc.cleared && !r.released_at ? `<label class="acct-reason"><span>Reason for withdrawing</span><textarea id="acctClearNote" rows="2" maxlength="500"></textarea></label>
        <button type="button" class="btn btn-ghost acct-btn acct-wide" id="acctUnclearBtn">Withdraw clearance</button>` : ''}
      <div class="acct-err" id="acctClearErr" role="alert"></div>
      <p class="acct-muted acct-foot">Clearing confirms the payment side only. The order is approved by the State Head or management and released by Production.</p>`;
    const go = async (path, body, okMsg) => {
      const err = document.getElementById('acctClearErr');
      try { await api(`/orders/${encodeURIComponent(id)}/${path}`, { method: 'POST', body }); if (typeof toast === 'function') toast(okMsg, 'ok'); st.selected = id; load(); }
      catch (e) { err.textContent = e.message || 'Could not save.'; }
    };
    document.getElementById('acctClearBtn')?.addEventListener('click', () => go('financial-clearance', { note: document.getElementById('acctClearNote').value.trim() }, 'Order financially cleared'));
    document.getElementById('acctUnclearBtn')?.addEventListener('click', () => {
      const reason = document.getElementById('acctClearNote').value.trim();
      if (!reason) { document.getElementById('acctClearErr').textContent = 'Enter the reason for withdrawing.'; return; }
      go('financial-clearance/withdraw', { reason }, 'Clearance withdrawn');
    });
  }

  async function creditHold(id, hold) {
    const reason = document.getElementById('acctHoldReason').value.trim(); const err = document.getElementById('acctHoldErr');
    if (reason.length < 5) { err.textContent = 'Enter the reason (at least 5 characters).'; document.getElementById('acctHoldReason').focus(); return; }
    try {
      const r = await api(`/accounts-panel/orders/${encodeURIComponent(id)}/credit-hold`, { method: 'POST', body: { hold, reason } });
      if (typeof toast === 'function') toast(hold ? `Credit hold placed; ${r.notified} people notified` : 'Credit hold released', 'ok');
      st.selected = id; load();
    } catch (e) { err.textContent = e.message || 'Could not change the credit hold.'; }
  }
  async function review(reportId, decision) {
    let note = '';
    if (decision === 'reject') {
      note = window.prompt('Reason for rejecting this payment (for example "not found in bank statement"):', '') || '';
      if (!note.trim()) { msg('A reason is needed to reject a payment.', 'warn'); return; }
    }
    try {
      await api(`/collections/reports/${encodeURIComponent(reportId)}/review`, { method: 'POST', body: { decision, note } });
      if (typeof toast === 'function') toast(decision === 'verify' ? 'Payment verified' : 'Payment rejected', 'ok'); load();
    } catch (e) { msg(e.message || 'Could not save the decision.', 'error'); }
  }

  function activate() {
    const v = view(); if (!v) return;
    if (!isAccounts()) { document.getElementById('acctRoot')?.remove(); document.getElementById('acctBackBar')?.remove(); v.classList.remove('acct-on'); return; }
    const r = root(); shell(r); setFull(st.full); if (!st.full) load();
  }
  function watch() {
    const v = view(); if (!v || v.dataset.acctWatch) return;
    v.dataset.acctWatch = '1';
    let wasActive = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !wasActive) activate(); wasActive = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (v.classList.contains('active')) activate();
    if (typeof window.refresh === 'function' && !window.refresh.__acct) {
      const orig = window.refresh;
      const wrapped = async function () { const out = await orig.apply(this, arguments); if (isAccounts() && v.classList.contains('active') && !st.full && document.getElementById('acctRoot')) load({ background: true }).catch(() => {}); return out; }; // 18 Nov 2026: was load(...)() - calling the promise threw, start-up failed and Accounts landed back on the login page
      Object.keys(orig).forEach((key) => { wrapped[key] = orig[key]; }); wrapped.__acct = true; window.refresh = wrapped;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();

/* Expenses for the Accounts team (24 Nov 2026): Accounts checks claims, budgets and advances; it does not plan sales
 * routes. The Expenses screen opens on the claims list and the route-plan tab and its date are hidden for Accounts. */
(function () {
  'use strict';
  const isAcc = () => typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'accounts';
  function tune() {
    document.body.classList.toggle('acct-user', isAcc());
    if (!isAcc()) return;
    const v = document.getElementById('view-expenses'); if (!v || !v.classList.contains('active')) return;
    const list = document.getElementById('expTabBtnList'); if (list && !list.classList.contains('active')) list.click();
  }
  function start() {
    const v = document.getElementById('view-expenses'); if (!v) return;
    new MutationObserver(tune).observe(v, { attributes: true, attributeFilter: ['class'] });
    tune();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  const orig = window.showApp;
  if (typeof orig === 'function' && !orig.__acctExp) { const w = function () { const r = orig.apply(this, arguments); try { tune(); } catch (_) { /* later */ } return r; }; w.__acctExp = true; window.showApp = w; }
})();
