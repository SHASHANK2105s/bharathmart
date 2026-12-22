/* Incentive payouts (5 Dec 2026, owner decision 3): calculated -> manager review -> approval -> HR / Payroll verification.
 * Nothing is paid from the CRM; verified lines go into the payroll file for salary processing.
 * Used in two places: the "Incentive payouts" screen (#view-incpay: Super Admin, Sales Head / Director, HR) and inside the
 * State Head / Branch Head Workforce > Team & incentives tab (public/js/sh-lists-ui.js). API: /api/incentive-payouts
 * (services/incentive-payroll.js), which decides every right again. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  const when = (t) => (t ? new Date(Number(t)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const call = (path, opts) => window.api(path, opts);
  const TONE = { calculated: 'amber', reviewed: 'blue', approved: 'purple', payroll_verified: 'green', not_eligible: 'slate', returned: 'red' };
  const SHORT = { calculated: 'To review', reviewed: 'To approve', approved: 'To verify (payroll)', payroll_verified: 'Verified', not_eligible: 'Not eligible', returned: 'Sent back' };
  const STEP = { calculated: 'Calculated', recalculated: 'Recalculated', reviewed: 'Reviewed', not_eligible: 'Not eligible', approved: 'Approved', payroll_verified: 'Verified by HR / Payroll', returned: 'Sent back' };
  const months = () => { const out = []; const d = new Date(); d.setDate(1); d.setHours(12, 0, 0, 0); for (let i = 0; i < 13; i += 1) { out.push(d.toISOString().slice(0, 7)); d.setMonth(d.getMonth() - 1); } return out; };

  function render(host, opts = {}) {
    if (!host) return;
    const st = host.__incpay || (host.__incpay = { month: months()[1], status: '', open: null, form: null, msg: '', err: '' }); // last month: incentives are calculated after it ends
    const draw = async () => {
      let d;
      try { d = await call(`/incentive-payouts?${new URLSearchParams({ month: st.month || '', status: st.status || '' })}`); }
      catch (e) { host.innerHTML = `<h2 class="incp-h">Incentive payouts</h2><p class="incp-muted">${esc(e.message || 'Could not load the incentive payouts.')}</p>`; return; }
      if (!st.month) st.month = d.default_month;
      const t = d.totals;
      const chip = (k) => `<button type="button" class="incp-chip ${st.status === k ? 'on' : ''}" data-incp-status="${k}"><span class="incp-dot incp-${TONE[k]}"></span>${esc(SHORT[k])} <b>${t[k].count}</b>${t[k].count ? ` · ${inr(t[k].amount)}` : ''}</button>`;
      const row = (r) => {
        const open = st.open === r.id;
        const acts = [];
        if (r.can.review) acts.push(`<button type="button" class="btn btn-primary btn-xs" data-incp-form="review:${esc(r.id)}">Review</button>`);
        if (r.can.approve) acts.push(`<button type="button" class="btn btn-primary btn-xs" data-incp-form="approve:${esc(r.id)}">Approve</button>`);
        if (r.can.verify) acts.push(`<button type="button" class="btn btn-primary btn-xs" data-incp-form="verify:${esc(r.id)}">Verify for payroll</button>`);
        if (r.can.send_back) acts.push(`<button type="button" class="btn btn-ghost btn-xs" data-incp-form="back:${esc(r.id)}">Send back</button>`);
        if (r.can.recalculate) acts.push(`<button type="button" class="btn btn-ghost btn-xs" data-incp-recalc="${esc(r.user_id)}">Recalculate</button>`);
        acts.push(`<button type="button" class="btn btn-ghost btn-xs" data-incp-open="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide history' : 'History'}</button>`);
        const f = st.form && st.form.id === r.id ? st.form.kind : null;
        const form = !f ? '' : f === 'review'
          ? `<form class="incp-form" data-incp-submit="review:${esc(r.id)}"><fieldset><legend>Manager review: performance and eligibility</legend>
              <label class="incp-row"><input type="radio" name="incpElig" value="yes" checked> Eligible</label><label class="incp-row"><input type="radio" name="incpElig" value="no"> Not eligible (closes the line)</label>
              <label class="incp-f">Amount to approve (up to the calculated ${inr(r.calculated_inr)})<input type="number" name="final" min="0" max="${esc(r.calculated_inr)}" step="0.01" value="${esc(r.calculated_inr)}"></label>
              <label class="incp-f">Note (needed when not eligible or when the amount is reduced)<input type="text" name="note" maxlength="500"></label>
              <div class="incp-acts"><button type="submit" class="btn btn-primary btn-xs">Save review</button><button type="button" class="btn btn-ghost btn-xs" data-incp-cancel="1">Cancel</button></div></fieldset></form>`
          : f === 'back'
            ? `<form class="incp-form" data-incp-submit="back:${esc(r.id)}"><label class="incp-f">Why is it sent back?<input type="text" name="reason" maxlength="500" required></label><div class="incp-acts"><button type="submit" class="btn btn-primary btn-xs">Send back</button><button type="button" class="btn btn-ghost btn-xs" data-incp-cancel="1">Cancel</button></div></form>`
            : `<form class="incp-form" data-incp-submit="${f}:${esc(r.id)}"><p class="incp-muted">${f === 'approve' ? `Approve ${inr(r.final_inr)} for ${esc(r.name)} (${esc(r.month)}). It passes to the payroll calculation; HR / Payroll verifies it before salary processing. Nothing is paid now.` : `Verify ${inr(r.final_inr)} for ${esc(r.name)} (${esc(r.payroll_ref || '')}) for salary processing.`}</p>
                <label class="incp-f">Note (optional)<input type="text" name="note" maxlength="500"></label><div class="incp-acts"><button type="submit" class="btn btn-primary btn-xs">${f === 'approve' ? 'Approve' : 'Verify'}</button><button type="button" class="btn btn-ghost btn-xs" data-incp-cancel="1">Cancel</button></div></form>`;
        const hist = !open ? '' : `<ol class="incp-hist">${r.history.map((h) => `<li><b>${esc(STEP[h.step] || h.step)}</b> · ${esc(when(h.at))}${h.by_name ? ` · ${esc(h.by_name)}` : h.by == null ? ' · automatic' : ''}${h.amount != null ? ` · ${inr(h.amount)}` : ''}${h.orders != null ? ` · ${h.orders} orders, sales ${inr(h.sales)}` : ''}${h.note ? ` · “${esc(h.note)}”` : ''}${h.reason ? ` · “${esc(h.reason)}”` : ''}</li>`).join('')}</ol>`;
        return `<tr><th scope="row">${esc(r.name)}<div class="incp-muted">${esc(r.employee_code || '')} ${esc((r.tier || '').replace(/_/g, ' '))}${r.branch ? ` · ${esc(r.branch)}` : ''}</div></th>
          <td>${esc(r.month)}</td><td>${esc(r.basis_label)}<div class="incp-muted">${r.basis === 'percent_of_sales' ? `${esc(r.rate)}%` : inr(r.rate)}${r.target_inr ? ` · target ${inr(r.target_inr)}` : ''}</div></td>
          <td>${esc(r.orders_won)} orders<div class="incp-muted">sales ${inr(r.sales_inr)}</div></td><td>${inr(r.calculated_inr)}</td><td>${r.final_inr == null ? '—' : inr(r.final_inr)}</td>
          <td><span class="incp-pill incp-${TONE[r.status]}">${esc(SHORT[r.status] || r.status)}</span><div class="incp-muted">${esc(r.status_label)}</div>${r.return_reason && r.status === 'returned' ? `<div class="incp-bad">${esc(r.return_reason)}</div>` : ''}${r.review_note ? `<div class="incp-muted">Review: ${esc(r.review_note)}</div>` : ''}</td>
          <td><div class="incp-acts">${acts.join('')}</div>${form}${hist}</td></tr>`;
      };
      host.innerHTML = `${opts.heading === false ? '' : '<h2 class="incp-h">Incentive payouts</h2>'}
        <p class="incp-muted">Calculated after the month ends from each person's incentive and confirmed orders. The manager checks eligibility, an authorised person approves (never the same person, never their own), then HR / Payroll verifies before salary processing. <b>The CRM does not pay incentives.</b></p>
        <div class="incp-bar"><label>Month <select id="incpMonth">${months().map((m) => `<option ${m === st.month ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
          ${d.can.calculate ? `<button type="button" class="btn btn-secondary" id="incpCalc" ${st.month >= d.this_month ? 'disabled title="The month has not ended yet"' : ''}>Calculate ${esc(st.month)}</button>` : ''}
          ${d.can.export ? `<a class="btn btn-secondary" id="incpCsv" href="/api/incentive-payouts/payroll.csv?month=${encodeURIComponent(st.month)}">Payroll file (verified lines)</a>` : ''}</div>
        <div class="incp-chips" role="group" aria-label="Filter by step"><button type="button" class="incp-chip ${!st.status ? 'on' : ''}" data-incp-status="">All</button>${['calculated', 'reviewed', 'approved', 'payroll_verified', 'returned', 'not_eligible'].map(chip).join('')}</div>
        ${st.msg ? `<p class="incp-ok" role="status">${esc(st.msg)}</p>` : ''}${st.err ? `<p class="incp-bad" role="alert">${esc(st.err)}</p>` : ''}
        ${d.pending_schemes.length && d.can.calculate ? `<p class="incp-muted">${d.pending_schemes.length} incentive scheme(s) for ${esc(st.month)} not calculated yet: ${d.pending_schemes.slice(0, 6).map((s) => esc(s.name)).join(', ')}${d.pending_schemes.length > 6 ? '…' : ''}.</p>` : ''}
        ${d.items.length ? `<div class="incp-wrap"><table class="incp-table"><thead><tr><th scope="col">Employee</th><th scope="col">Month</th><th scope="col">Scheme</th><th scope="col">Performance</th><th scope="col">Calculated</th><th scope="col">Approved amount</th><th scope="col">Step</th><th scope="col">Action</th></tr></thead><tbody>${d.items.map(row).join('')}</tbody></table></div>`
          : `<p class="incp-muted">No incentive lines${st.status ? ' at this step' : ''} for ${esc(st.month)}.${d.can.calculate && st.month < d.this_month ? ' Use "Calculate" once the incentives for the month are set.' : ''}</p>`}`;
      st.msg = ''; st.err = '';
      const act = async (fn) => { try { st.msg = await fn() || 'Saved.'; st.form = null; } catch (e) { st.err = e.message || 'Could not save'; } draw(); };
      $('incpMonth').onchange = (e) => { st.month = e.target.value; st.open = null; st.form = null; draw(); };
      if ($('incpCalc')) $('incpCalc').onclick = () => act(async () => { const r = await call('/incentive-payouts/calculate', { method: 'POST', body: { month: st.month } }); return `Calculated ${r.month}: ${r.created} new, ${r.recalculated} recalculated${r.locked ? `, ${r.locked} already reviewed or later (unchanged)` : ''}.`; });
      host.querySelectorAll('[data-incp-status]').forEach((b) => { b.onclick = () => { st.status = b.dataset.incpStatus; draw(); }; });
      host.querySelectorAll('[data-incp-open]').forEach((b) => { b.onclick = () => { st.open = st.open === b.dataset.incpOpen ? null : b.dataset.incpOpen; draw(); }; });
      host.querySelectorAll('[data-incp-form]').forEach((b) => { b.onclick = () => { const [kind, id] = b.dataset.incpForm.split(':'); st.form = { kind, id }; draw(); }; });
      host.querySelectorAll('[data-incp-cancel]').forEach((b) => { b.onclick = () => { st.form = null; draw(); }; });
      host.querySelectorAll('[data-incp-recalc]').forEach((b) => { b.onclick = () => act(async () => { const r = await call('/incentive-payouts/calculate', { method: 'POST', body: { month: st.month, user_id: Number(b.dataset.incpRecalc) } }); return r.recalculated || r.created ? 'Recalculated.' : 'Nothing to recalculate.'; }); });
      host.querySelectorAll('[data-incp-submit]').forEach((f) => { f.onsubmit = (e) => {
        e.preventDefault(); const [kind, id] = f.dataset.incpSubmit.split(':'); const v = Object.fromEntries(new FormData(f).entries()); const u = `/incentive-payouts/${encodeURIComponent(id)}`;
        if (kind === 'review') act(async () => { const eligible = v.incpElig !== 'no'; await call(`${u}/review`, { method: 'POST', body: { eligible, final_inr: eligible ? v.final : undefined, note: v.note } }); return eligible ? 'Reviewed - sent for approval.' : 'Closed as not eligible; the employee was told.'; });
        if (kind === 'approve') act(async () => { await call(`${u}/approve`, { method: 'POST', body: { note: v.note } }); return 'Approved - passed to payroll; HR / Payroll verifies it before salary processing.'; });
        if (kind === 'verify') act(async () => { await call(`${u}/verify`, { method: 'POST', body: { note: v.note } }); return 'Verified for salary processing.'; });
        if (kind === 'back') act(async () => { await call(`${u}/send-back`, { method: 'POST', body: { reason: v.reason } }); return 'Sent back with your reason.'; });
      }; });
      if ($('incpCsv') && typeof window.tpExportGate === 'function') $('incpCsv').addEventListener('click', (e) => { if (!window.tpCanExport('payroll_verification')) { e.preventDefault(); window.tpExportGate('payroll_verification', 'incentive payroll file'); } });
    };
    draw();
  }

  // The stand-alone screen and its menu entry: shown to anyone with an incentive right (the State Head / Branch Head use
  // their Workforce screen instead, so their own menu is unchanged).
  const me = () => (typeof currentUser !== 'undefined' && currentUser) || null;
  function allowed() {
    const u = me(); if (!u) return false;
    if (u.tier === 'super_admin' || u.role === 'admin') return true;
    if (['state_head', 'branch_head'].includes(u.tier)) return false;
    const p = window._myPermissions; if (!p) return false;
    const has = (m, c) => Array.isArray(p[m]) && p[m].includes(c);
    return has('incentive_review', 'A') || has('incentive_approval', 'V') || has('incentive_approval', 'A') || has('payroll_verification', 'V') || has('payroll_verification', 'A');
  }
  function gate() { const b = $('navIncPay'); if (!b) return; const want = allowed() ? '' : 'none'; if (b.style.display !== want) b.style.display = want; }
  function watch() {
    const v = $('view-incpay'); if (!v || v.dataset.incpWatch) return; v.dataset.incpWatch = '1';
    let was = v.classList.contains('active');
    const go = () => render($('incpRoot'), { heading: false }); // the screen's own title already says it
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) go(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) go();
  }
  function init() { watch(); gate(); setInterval(gate, 1500); }
  window.incentivePayroll = { render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
