/* Super Admin 2.1 - commercial exceptions (exceptional credit terms, refunds, commercial deviations) and the
 * shared form dialog used by Super Admin screens instead of the browser's prompt().
 * Loaded after app.js; uses its api(), escapeHtml(), toast() and fmtMoney() helpers. Every rule is enforced by
 * the server (routes/commercial-exceptions.js); the screen only hides actions the user cannot take. */
(function () {
  'use strict';

  const TYPE_LABEL = { credit_terms: 'Exceptional credit terms', refund: 'Refund', commercial_deviation: 'Commercial deviation' };
  const STATUS_TONE = { pending: 'ce-pill-pending', approved: 'ce-pill-approved', rejected: 'ce-pill-rejected', cancelled: 'ce-pill-cancelled' };
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const money = (v) => (v == null || v === '' ? '' : (typeof fmtMoney === 'function' ? fmtMoney(v) : `₹${Number(v).toLocaleString('en-IN')}`));
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

  /**
   * Accessible form dialog (replaces prompt()). fields: [{ name, label, type: text|textarea|select|number,
   * required, options: [[value,label]], maxlength, minlength, placeholder, hint, value }].
   * onSubmit(values) may throw; the message is shown in the dialog and it stays open. Resolves with the
   * onSubmit result, or null when cancelled.
   */
  function tpFormDialog({ title, intro = '', introHtml = '', fields = [], confirmLabel = 'Save', tone = 'primary', onSubmit }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const id = `tpDialog${Date.now()}`;
      const overlay = document.createElement('div');
      overlay.className = 'overlay active tp-dialog';
      overlay.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="${id}T">
        <div class="modal-head"><h2 id="${id}T">${esc(title)}</h2><button type="button" class="modal-close" aria-label="Close">×</button></div>
        <form class="tp-dialog-body" novalidate>
          ${intro ? `<p class="tp-dialog-intro">${esc(intro)}</p>` : ''}${introHtml}
          ${fields.map((f) => {
            const fid = `${id}_${f.name}`;
            const common = `id="${fid}" name="${esc(f.name)}" ${f.required ? 'required aria-required="true"' : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} aria-describedby="${fid}_h ${fid}_e"`;
            let control;
            if (f.type === 'textarea') control = `<textarea ${common} rows="${f.rows || 4}">${esc(f.value || '')}</textarea>`;
            else if (f.type === 'select') control = `<select ${common}>${(f.options || []).map(([v, l]) => `<option value="${esc(v)}" ${String(f.value || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
            else control = `<input ${common} type="${f.type === 'number' ? 'number' : 'text'}" ${f.type === 'number' ? `min="${f.min ?? 0}" step="any" inputmode="decimal"` : ''} value="${esc(f.value || '')}">`;
            return `<div class="tp-dialog-field" data-field="${esc(f.name)}">
              <label for="${fid}">${esc(f.label)}${f.required ? ' <span class="tp-req" aria-hidden="true">*</span>' : ''}</label>
              ${control}
              ${f.hint ? `<div class="tp-dialog-hint" id="${fid}_h">${esc(f.hint)}</div>` : `<div id="${fid}_h" hidden></div>`}
              <div class="tp-dialog-error" id="${fid}_e" role="alert"></div>
            </div>`;
          }).join('')}
          <div class="tp-dialog-error tp-dialog-formerror" role="alert"></div>
          <div class="tp-dialog-actions">
            <button type="button" class="btn btn-ghost" data-cancel>Cancel</button>
            <button type="submit" class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel)}</button>
          </div>
        </form></div>`;
      document.body.appendChild(overlay);
      const form = overlay.querySelector('form');
      const confirm = overlay.querySelector('[data-confirm]');
      const formError = overlay.querySelector('.tp-dialog-formerror');
      const close = (value) => { document.removeEventListener('keydown', onKey, true); overlay.remove(); try { prevFocus && prevFocus.focus(); } catch (_) {} resolve(value); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        if (e.key === 'Tab') { // keep focus inside the dialog
          const items = [...overlay.querySelectorAll('button, input, select, textarea')].filter((el) => !el.disabled);
          if (!items.length) return;
          const first = items[0]; const last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', onKey, true);
      overlay.querySelector('.modal-close').onclick = () => close(null);
      overlay.querySelector('[data-cancel]').onclick = () => close(null);
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(null); });
      form.onsubmit = async (e) => {
        e.preventDefault();
        formError.textContent = '';
        const values = {}; let firstBad = null;
        for (const f of fields) {
          const el = form.elements[f.name]; const box = overlay.querySelector(`[data-field="${CSS.escape(f.name)}"] .tp-dialog-error`);
          const v = String(el.value || '').trim(); values[f.name] = v;
          let msg = '';
          if (f.required && !v) msg = `${f.label} is required`;
          else if (f.minlength && v && v.length < f.minlength) msg = `Enter at least ${f.minlength} characters`;
          else if (f.type === 'number' && v && (!Number.isFinite(Number(v)) || Number(v) < (f.min ?? 0))) msg = `Enter a number of ${f.min ?? 0} or more`;
          box.textContent = msg; el.setAttribute('aria-invalid', msg ? 'true' : 'false');
          if (msg && !firstBad) firstBad = el;
        }
        if (firstBad) { firstBad.focus(); return; }
        confirm.disabled = true; const label = confirm.textContent; confirm.textContent = 'Saving…';
        try { const result = onSubmit ? await onSubmit(values) : values; close(result === undefined ? values : result); }
        catch (err) { formError.textContent = (err && err.message) || 'Could not save. Try again.'; confirm.disabled = false; confirm.textContent = label; }
      };
      const firstField = overlay.querySelector('input, select, textarea');
      (firstField || confirm).focus();
    });
  }
  window.tpFormDialog = tpFormDialog;

  /* ---------------------------------------------------------------- request (order screens) */
  function canRequestCommercialException() {
    const p = window._myPermissions;
    if (!p) return false;
    const has = (m, a) => Array.isArray(p[m]) && p[m].includes(a);
    return has('order_management', 'C') || has('accounts_payments', 'E');
  }
  window.canRequestCommercialException = canRequestCommercialException;

  async function openCommercialExceptionRequest(orderId) {
    let existing = [];
    try { existing = ((await api(`/commercial-exceptions?order_id=${encodeURIComponent(orderId)}`)).items || []); } catch (_) {}
    const history = existing.length
      ? `<div class="ce-existing"><div class="ce-existing-title">Your earlier requests for this order</div>${existing.map((r) => `<div class="ce-existing-row"><span class="ce-pill ${STATUS_TONE[r.status] || ''}">${esc(r.status)}</span> ${esc(r.type_label)}${r.decision_reason ? ` <span class="ce-muted">: ${esc(r.decision_reason)}</span>` : ''}</div>`).join('')}</div>`
      : '';
    const saved = await tpFormDialog({
      title: `Request a commercial exception · ${orderId}`,
      intro: 'Only a Super Admin can decide. State exactly what you need and why; the decision and its reason are recorded on the order history and in the audit trail.',
      introHtml: history,
      confirmLabel: 'Send for decision',
      fields: [
        { name: 'type', label: 'Exception', type: 'select', required: true, options: [['', 'Choose…'], ['credit_terms', TYPE_LABEL.credit_terms], ['refund', TYPE_LABEL.refund], ['commercial_deviation', TYPE_LABEL.commercial_deviation]] },
        { name: 'requested_terms', label: 'Terms or deviation requested', type: 'text', maxlength: 500, placeholder: 'e.g. balance payable within 60 days of installation', hint: 'Required for credit terms and deviations. Write the exact terms; no standard value is assumed.' },
        { name: 'amount', label: 'Amount (₹)', type: 'number', min: 0, hint: 'Required for a refund; optional otherwise.' },
        { name: 'justification', label: 'Why is this needed?', type: 'textarea', required: true, minlength: 10, maxlength: 2000 },
      ],
      onSubmit: async (v) => {
        if ((v.type === 'credit_terms' || v.type === 'commercial_deviation') && !v.requested_terms) throw new Error('State the exact terms or deviation requested');
        if (v.type === 'refund' && !(Number(v.amount) > 0)) throw new Error('State the refund amount');
        return api('/commercial-exceptions', { method: 'POST', body: { type: v.type, order_id: orderId, requested_terms: v.requested_terms || null, amount: v.amount === '' ? null : Number(v.amount), justification: v.justification } });
      },
    });
    if (saved && typeof toast === 'function') toast(`Request #${saved.id} sent to the Super Admin`, 'ok');
  }
  window.openCommercialExceptionRequest = openCommercialExceptionRequest;

  /* ---------------------------------------------------------------- Super Admin decision queue */
  let showDecided = false;
  // One refresh at a time, and the rows already shown stay on screen until the new list arrives (18 Nov 2026: the
  // dashboard asked for the card twice, so it flashed back to "Loading…" after showing the requests).
  // A refresh asked for while one is running (e.g. right after a decision) runs once more when it finishes.
  let inFlight = null; let again = false;
  function renderCommercialExceptionsCard() {
    if (inFlight) { again = true; return inFlight; }
    inFlight = drawCommercialExceptionsCard().finally(() => { inFlight = null; if (again) { again = false; renderCommercialExceptionsCard(); } });
    return inFlight;
  }
  async function drawCommercialExceptionsCard() {
    const root = document.getElementById('ceTowerCard');
    if (!root) return;
    if (!window.currentUser && typeof currentUser === 'undefined') return;
    const me = typeof currentUser !== 'undefined' ? currentUser : window.currentUser;
    if (!me || me.tier !== 'super_admin') { root.hidden = true; return; }
    root.hidden = false;
    // The card is built once; a refresh only replaces the list when the new one arrives, so the rows on screen (and
    // their Approve / Reject buttons) keep working meanwhile.
    if (!root.querySelector('.ce-body')) {
      root.innerHTML = `<div class="ce-head"><div><h3>Commercial exceptions</h3><p class="ce-muted">Credit terms, refunds and deviations waiting for your decision.</p></div>
        <label class="ce-toggle"><input type="checkbox" id="ceShowDecided" ${showDecided ? 'checked' : ''}> Show decided</label></div>
        <div class="ce-body" aria-live="polite"><div class="ce-muted">Loading…</div></div>`;
      root.querySelector('#ceShowDecided').onchange = (e) => { showDecided = e.target.checked; renderCommercialExceptionsCard(); };
    }
    const body = root.querySelector('.ce-body');
    let data;
    try { data = await api(`/commercial-exceptions${showDecided ? '' : '?status=pending'}`); }
    catch (e) { body.innerHTML = `<div class="ce-error" role="alert">Could not load requests: ${esc(e.message || 'error')} <button type="button" class="btn btn-ghost btn-sm" id="ceRetry">Retry</button></div>`; body.querySelector('#ceRetry').onclick = renderCommercialExceptionsCard; return; }
    const items = data.items || [];
    if (!items.length) { body.innerHTML = `<div class="ce-empty">${showDecided ? 'No requests yet.' : 'Nothing waiting. New requests appear here and in your notifications.'}</div>`; return; }
    body.innerHTML = `<div class="ce-table-wrap"><table class="ce-table"><thead><tr><th scope="col">Request</th><th scope="col">Order / customer</th><th scope="col">Asked for</th><th scope="col">Why</th><th scope="col">Requested by</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${items.map((r) => `<tr>
        <td><b>#${esc(r.id)}</b><div class="ce-muted">${esc(r.type_label)}</div></td>
        <td>${esc(r.order_id)}<div class="ce-muted">${esc((r.order && (r.order.customer_company || r.order.customer_name)) || '')}</div></td>
        <td>${r.requested_terms ? esc(r.requested_terms) : ''}${r.amount != null ? `<div><b>${esc(money(r.amount))}</b></div>` : ''}</td>
        <td class="ce-why">${esc(r.justification)}</td>
        <td>${esc(r.requested_by_name || '')}<div class="ce-muted">${esc(when(r.requested_at))}</div></td>
        <td><span class="ce-pill ${STATUS_TONE[r.status] || ''}">${esc(r.status)}</span>${r.decision_reason ? `<div class="ce-muted">${esc(r.decided_by_name || '')}: ${esc(r.decision_reason)}</div>` : ''}</td>
        <td class="ce-actions">${r.status === 'pending' ? (Number(r.requested_by) === Number(me.id)
          ? '<span class="ce-muted" title="Another Super Admin must decide a request you raised">Your request</span>'
          : `<button type="button" class="btn btn-primary btn-sm" data-ce-approve="${esc(r.id)}">Approve</button><button type="button" class="btn btn-ghost btn-sm" data-ce-reject="${esc(r.id)}">Reject</button>`) : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;
    body.querySelectorAll('[data-ce-approve],[data-ce-reject]').forEach((btn) => {
      btn.onclick = () => decideCommercialException(btn.dataset.ceApprove || btn.dataset.ceReject, btn.dataset.ceApprove ? 'approve' : 'reject', items);
    });
  }
  window.renderCommercialExceptionsCard = renderCommercialExceptionsCard;

  async function decideCommercialException(id, decision, items) {
    const r = (items || []).find((x) => String(x.id) === String(id)) || {};
    const done = await tpFormDialog({
      title: `${decision === 'approve' ? 'Approve' : 'Reject'} request #${id}`,
      intro: `${r.type_label || ''} on ${r.order_id || ''}${r.requested_terms ? `: ${r.requested_terms}` : ''}${r.amount != null ? ` (${money(r.amount)})` : ''}. Your reason is saved with the decision and sent to ${r.requested_by_name || 'the requester'}.`,
      confirmLabel: decision === 'approve' ? 'Approve' : 'Reject',
      tone: decision === 'approve' ? 'primary' : 'danger',
      fields: [{ name: 'reason', label: 'Reason for the decision', type: 'textarea', required: true, minlength: 5, maxlength: 2000 }],
      onSubmit: (v) => api(`/commercial-exceptions/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { decision, reason: v.reason } }),
    });
    if (done) { if (typeof toast === 'function') toast(`Request #${id} ${done.status}`, 'ok'); renderCommercialExceptionsCard(); }
  }
})();
