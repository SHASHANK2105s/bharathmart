/* Expense advances (1 Dec 2026, owner): the Super Admin / Accounts record the advance the company pays an employee for
 * field expenses; the employee sees it on Expenses with the balance remaining (advance - claims). Server:
 * routes/expense-advances.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const canManage = (u) => !!u && (u.role === 'admin' || ['super_admin', 'accounts', 'state_head'].includes(u.tier));
  const canManageAll = (u) => !!u && (u.role === 'admin' || ['super_admin', 'accounts'].includes(u.tier));
  const day = (s) => { if (!s) return ''; const d = new Date(`${String(s).slice(0, 10)}T00:00:00`); return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const tierLabel = (t) => String(t || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const balanceHtml = (b, big) => (b >= 0
    ? `<b class="eadv-bal ok"${big ? ' style="font-size:24px;"' : ''}>${inr(b)}</b>`
    : `<b class="eadv-bal owe"${big ? ' style="font-size:24px;"' : ''}>${inr(-b)}</b>`);
  const balanceWord = (b) => (b >= 0 ? 'Balance remaining' : 'Company owes');

  function ledgerHtml(acc, manage) {
    const rows = (acc.entries || []).map((e) => `<tr class="${e.cancelled_at ? 'eadv-cancelled' : ''}">
        <td>${esc(day(e.paid_on))}</td>
        <td><span class="eadv-kind ${esc(e.kind)}">${esc(e.kind_label)}</span></td>
        <td style="text-align:right;"><b>${e.kind === 'returned' ? '−' : '+'}${inr(e.amount)}</b></td>
        <td>${esc([e.method, e.reference ? `ref ${e.reference}` : '', e.related_advance_id ? `for trip advance #${e.related_advance_id}` : '', e.trip_date ? `visit ${day(e.trip_date)}${e.trip_end_date && e.trip_end_date !== e.trip_date ? `–${day(e.trip_end_date)}` : ''}` : '', e.lead_name || ''].filter(Boolean).join(' · ') || '—')}${e.notes ? `<div class="sub">${esc(e.notes)}</div>` : ''}</td>
        <td class="sub">${e.cancelled_at ? `Cancelled: ${esc(e.cancel_reason || '')}` : esc(e.recorded_by_name || '')}</td>
        ${manage ? `<td style="text-align:right;">${e.cancelled_at ? '' : `<button type="button" class="btn btn-ghost btn-xs" data-eadv-cancel="${esc(e.id)}">Cancel</button>`}</td>` : ''}
      </tr>`).join('');
    const claims = (acc.claims || []).map((c) => `<tr><td>${esc(day(c.visit_date))}</td><td>${esc(c.category || '')}</td><td style="text-align:right;">−${inr(c.amount)}</td><td>${['approved', 'paid', 'reimbursed'].includes(c.status) ? '<span class="eadv-kind advance">Approved</span>' : '<span class="eadv-kind pending">Pending approval</span>'}</td></tr>`).join('');
    return `<div class="eadv-ledger">
      <h4>Advance history</h4>
      ${rows ? `<div class="eadv-tw"><table class="slds-listview-table"><thead><tr><th>Date</th><th>Type</th><th style="text-align:right;">Amount</th><th>Paid by / ref</th><th>Recorded by</th>${manage ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="sub">No entries yet.</p>'}
      ${acc.since ? `<h4>Expense claims set against it <small class="sub">(from ${esc(day(acc.since))}; approved ones reduce the balance)</small></h4>
        ${claims ? `<div class="eadv-tw"><table class="slds-listview-table"><thead><tr><th>Date</th><th>Category</th><th style="text-align:right;">Amount</th><th>Status</th></tr></thead><tbody>${claims}</tbody></table></div>${acc.totals.claim_count > 20 ? `<p class="sub">Latest 20 of ${acc.totals.claim_count} claims.</p>` : ''}` : '<p class="sub">No claims since the advance.</p>'}` : ''}
    </div>`;
  }

  function tiles(t) {
    return `<div class="eadv-tiles">
      <div class="card stat-card eadv-tile"><div class="label">Advance received</div><div class="value">${inr(t.given)}</div><div class="sub">${t.returned ? `after ${inr(t.returned)} returned` : 'from the company'}</div></div>
      <div class="card stat-card eadv-tile"><div class="label">Expenses approved</div><div class="value">${inr(t.approved)}</div><div class="sub">${t.pending ? `${inr(t.pending)} waiting for approval` : 'nothing waiting'}</div></div>
      <div class="card stat-card eadv-tile ${t.balance >= 0 ? 'ok' : 'owe'}"><div class="label">${balanceWord(t.balance)}</div><div class="value">${balanceHtml(t.balance)}</div><div class="sub">${t.pending ? `${t.balance_after_pending >= 0 ? inr(t.balance_after_pending) : `owes ${inr(-t.balance_after_pending)}`} after pending claims` : (t.balance >= 0 ? 'still with the employee' : 'to be paid to the employee')}</div></div>
    </div>`;
  }

  /* ---------------- Super Admin / Accounts screen ---------------- */
  const st = { data: null, open: null, acc: null, msg: '', err: '', busy: false };
  function openAdminView() { const b = document.querySelector('#navList .nav-item[data-view="expadvances"]'); if (b) b.click(); }

  async function loadAdmin() {
    const body = $('eadvBody'); if (!body) return;
    if (!canManage(me())) { body.innerHTML = '<p class="sub">Only the Super Admin, Accounts, or the employee\'s State Head can record expense advances.</p>'; return; }
    try { st.data = await window.api('/expense-advances/all'); } catch (e) { body.innerHTML = `<p class="sub">Could not load: ${esc(e.message || '')}</p>`; return; }
    if (st.open) { try { st.acc = await window.api(`/expense-advances?user_id=${encodeURIComponent(st.open)}`); } catch (_) { st.acc = null; st.open = null; } }
    renderAdmin();
  }

  function renderAdmin() {
    const body = $('eadvBody'); const d = st.data; if (!body || !d) return;
    const kinds = Object.entries(d.kinds || {}).filter(([k]) => canManageAll(me()) || k === 'advance');
    const rows = d.rows.map((r) => {
      const t = r.totals; const open = String(st.open) === String(r.user.id);
      return `<tr class="${open ? 'eadv-open' : ''}"><td><b>${esc(r.user.name)}</b><div class="sub">${esc([tierLabel(r.user.tier), r.user.state || r.user.branch].filter(Boolean).join(' · '))}</div></td>
        <td style="text-align:right;">${inr(t.given)}${t.returned ? `<div class="sub">${inr(t.returned)} returned</div>` : ''}</td>
        <td style="text-align:right;">${inr(t.approved)}<div class="sub">${t.claim_count} claim${t.claim_count === 1 ? '' : 's'}${t.pending ? ` · ${inr(t.pending)} pending` : ''}</div></td>
        <td style="text-align:right;">${balanceHtml(t.balance)}<div class="sub">${t.balance >= 0 ? 'with employee' : 'company owes'}</div></td>
        <td class="sub">${r.last ? `${esc(day(r.last.paid_on))} · ${esc(r.last.kind_label)} ${inr(r.last.amount)}` : ''}</td>
        <td style="text-align:right;white-space:nowrap;"><button type="button" class="btn btn-ghost btn-xs" data-eadv-add="${esc(r.user.id)}">+ Record</button><button type="button" class="btn btn-ghost btn-xs" data-eadv-open="${esc(r.user.id)}">${open ? 'Hide' : 'History'}</button></td></tr>
        ${open && st.acc ? `<tr class="eadv-open-row"><td colspan="6">${ledgerHtml(st.acc, true)}</td></tr>` : ''}`;
    }).join('');
    body.innerHTML = `
      <div class="eadv-tiles">
        <div class="card stat-card eadv-tile"><div class="label">Advances given</div><div class="value">${inr(d.total.given)}</div><div class="sub">${d.rows.length} employee${d.rows.length === 1 ? '' : 's'}</div></div>
        <div class="card stat-card eadv-tile"><div class="label">Expenses approved</div><div class="value">${inr(d.total.approved)}</div><div class="sub">${d.total.pending ? `${inr(d.total.pending)} waiting for approval` : 'claims set against the advances'}</div></div>
        <div class="card stat-card eadv-tile ${d.total.balance >= 0 ? 'ok' : 'owe'}"><div class="label">Net balance with staff</div><div class="value">${balanceHtml(d.total.balance)}</div><div class="sub">${d.total.balance >= 0 ? 'company money still with employees' : 'company owes employees'}</div></div>
      </div>
      <form class="card eadv-form" id="eadvForm" autocomplete="off">
        <h3>Record an expense advance</h3>
        <div class="eadv-grid">
          <label>Employee<select name="user_id" required><option value="">Choose…</option>${d.staff.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(tierLabel(s.tier))}${s.state ? ` · ${esc(s.state)}` : ''}</option>`).join('')}</select></label>
          <label>Type<select name="kind">${kinds.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select></label>
          <label>Amount (₹)<input type="number" name="amount" min="1" step="1" required placeholder="e.g. 10000"></label>
          <label>Date paid<input type="date" name="paid_on" value="${todayIst()}" max="${todayIst()}" required></label>
          <label>Trip starts<input type="date" name="trip_date" ${canManageAll(me()) ? '' : 'required'}></label>
          <label>Trip ends<input type="date" name="trip_end_date" title="Leave blank for a one-day visit"></label>
          <label>Paid by<select name="method"><option value="">—</option>${(d.modes || []).map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
          <label>Reference / UTR<input name="reference" maxlength="80" placeholder="optional"></label>
          ${canManageAll(me()) ? '<label id="eadvRelatedWrap" hidden>Trip this return / settlement belongs to<select name="related_advance_id"><option value="">General balance (not linked to one trip)</option></select></label>' : ''}
        </div>
        <label class="eadv-note">Visit purpose / trip name<input name="notes" maxlength="300" placeholder="e.g. Mysuru customer visits, 9 Dec"></label>
        <div class="eadv-acts"><button type="submit" class="btn btn-primary btn-sm" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Saving…' : 'Save'}</button>
          ${st.msg ? `<span class="eadv-msg ok" role="status">${esc(st.msg)}</span>` : ''}${st.err ? `<span class="eadv-msg bad" role="alert">${esc(st.err)}</span>` : ''}</div>
      </form>
      <div class="card eadv-list">
        <h3>Employees with an advance</h3>
        <p class="sub">Balance = advance given − approved expense claims from the first advance date. Claims waiting for approval are shown, not deducted. Red = the company owes the employee.</p>
        ${rows ? `<div class="eadv-tw"><table class="slds-listview-table"><thead><tr><th>Employee</th><th style="text-align:right;">Advance given</th><th style="text-align:right;">Expenses approved</th><th style="text-align:right;">Balance</th><th>Last entry</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="sub">No advances recorded yet.</p>'}
      </div>`;
    const f = $('eadvForm');
    const relatedWrap = f.querySelector('#eadvRelatedWrap');
    const relatedSelect = f.querySelector('[name="related_advance_id"]');
    const loadRelated = async () => {
      if (!relatedWrap || !relatedSelect) return;
      const isAdjustment = f.querySelector('[name="kind"]').value !== 'advance';
      relatedWrap.hidden = !isAdjustment;
      if (!isAdjustment) return;
      const userId = f.querySelector('[name="user_id"]').value;
      relatedSelect.innerHTML = '<option value="">General balance (not linked to one trip)</option>';
      if (!userId) return;
      try {
        const summary = await window.api(`/expense-advances?user_id=${encodeURIComponent(userId)}`);
        const options = (summary.entries || []).filter((x) => x.kind === 'advance' && !x.cancelled_at);
        relatedSelect.innerHTML = '<option value="">General balance (not linked to one trip)</option>' + options.map((x) => `<option value="${esc(x.id)}">${esc(x.notes || x.lead_name || `Advance ${x.id}`)} · ${esc(day(x.paid_on))} · ${inr(x.amount)}</option>`).join('');
      } catch (_) { /* backend still validates any selected reference */ }
    };
    f.querySelector('[name="kind"]').onchange = loadRelated;
    f.querySelector('[name="user_id"]').onchange = loadRelated;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f).entries());
      st.busy = true; st.msg = ''; st.err = ''; renderAdmin();
      try {
        const r = await window.api('/expense-advances', { method: 'POST', body: { ...v, user_id: Number(v.user_id), amount: Number(v.amount), related_advance_id: v.related_advance_id ? Number(v.related_advance_id) : null } });
        const name = (d.staff.find((s) => String(s.id) === String(v.user_id)) || {}).name || 'the employee';
        const b = r.balance_with_employee;
        st.msg = `Saved for ${name}. ${b >= 0 ? `Balance with them: ${inr(b)}` : `Company owes them ${inr(-b)}`}. They got a notice.`;
        st.open = Number(v.user_id);
      } catch (err) { st.err = err.message || 'Could not save.'; }
      st.busy = false; await loadAdmin();
    };
    body.querySelectorAll('[data-eadv-open]').forEach((btn) => { btn.onclick = async () => { const id = Number(btn.dataset.eadvOpen); st.open = st.open === id ? null : id; st.msg = ''; st.err = ''; await loadAdmin(); }; });
    body.querySelectorAll('[data-eadv-add]').forEach((btn) => { btn.onclick = () => { const sel = f.querySelector('[name="user_id"]'); sel.value = btn.dataset.eadvAdd; f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.querySelector('[name="amount"]').focus({ preventScroll: true }); }; });
    body.querySelectorAll('[data-eadv-cancel]').forEach((btn) => { btn.onclick = async () => {
      const reason = prompt('Why cancel this entry? (kept in the history)'); if (!reason) return;
      try { await window.api(`/expense-advances/${btn.dataset.eadvCancel}/cancel`, { method: 'POST', body: { reason } }); st.msg = 'Entry cancelled; the employee was told.'; st.err = ''; }
      catch (err) { st.err = err.message || 'Could not cancel.'; st.msg = ''; }
      await loadAdmin();
    }; });
  }

  /* ---------------- wiring ---------------- */
  function watch(viewId, fn) {
    const v = $(viewId); if (!v || v.dataset.eadvWatch) return; v.dataset.eadvWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) fn(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) fn();
  }
  // The menu entry (rail button, picked up by the grouped menu) only for the Super Admin and Accounts.
  function gate() {
    const b = $('navExpAdvances'); if (!b) return;
    const want = canManage(me()) ? '' : 'none';
    if (b.style.display !== want) b.style.display = want;
  }
  function init() {
    watch('view-expadvances', loadAdmin);
    gate(); setInterval(gate, 1500);
  }
  window.loadExpenseAdvances = loadAdmin; window.openExpenseAdvances = openAdminView;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
