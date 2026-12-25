/* Machine demonstrations (owner decision D7, 21 Dec 2026). Server: routes/demos.js, services/demonstrations.js.
 * - tpDemos.mount(el, { leadId }) : the enquiry's demonstrations + "Book a demonstration" (SE workspace, Documents tab).
 * - A small "Demonstrations to confirm" button appears bottom-left for the people who confirm them (Production for
 *   factory demos, the authorised service / sales team for site and online demos), only while something is waiting.
 * Customer messages are not sent from here; recorded-video links are copied by the salesman. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (path, opts) => window.api(path, opts);
  const toast = (m, k) => { if (typeof window.toast === 'function') window.toast(m, k); };
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const toIso = (v) => { const m = String(v || '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/); return m ? `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:00+05:30` : null; };
  const dialog = (o) => (typeof window.tpFormDialog === 'function' ? window.tpFormDialog(o) : Promise.resolve(null));

  function row(d) {
    const vids = (d.videos || []).map((v) => `<li><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.label)}</a> <button type="button" class="btn btn-ghost btn-sm" data-dm-copy="${esc(v.url)}">Copy link</button></li>`).join('');
    const acts = [d.can_confirm ? `<button type="button" class="btn btn-primary btn-sm" data-dm-ok="${esc(d.id)}">Confirm</button><button type="button" class="btn btn-ghost btn-sm" data-dm-no="${esc(d.id)}">Decline</button>` : '',
      d.can_complete ? `<button type="button" class="btn btn-primary btn-sm" data-dm-done="${esc(d.id)}">Mark done</button><button type="button" class="btn btn-ghost btn-sm" data-dm-cancel="${esc(d.id)}">Cancel</button>` : ''].join('');
    return `<div class="tp-demo-row" style="border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:8px;margin:6px 0;">
      <b>${esc(d.mode_label)}</b> · ${esc(d.status_label)}${d.preferred_at ? ` · ${esc(when(d.preferred_at))}` : ''}<div class="muted">${esc(d.id)} · ${esc(d.machine || '')}${d.confirmer ? ` · ${esc(d.confirmer)}` : ''}</div>
      ${d.clash_note ? `<div class="muted" style="color:#b45309">${esc(d.clash_note)}</div>` : ''}${d.decision_note ? `<div class="muted">${esc(d.decision_note)}</div>` : ''}${d.outcome ? `<div class="muted">${esc(d.outcome)}</div>` : ''}
      ${vids ? `<ul style="margin:4px 0 0 16px;">${vids}</ul>` : ''}${acts ? `<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">${acts}</div>` : ''}</div>`;
  }
  function wire(box, reload) {
    const act = async (fn, okMsg) => { try { await fn(); toast(okMsg, 'ok'); reload(); } catch (e) { toast(e.message || 'Could not save', 'err'); } };
    box.querySelectorAll('[data-dm-copy]').forEach((b) => { b.onclick = () => { try { navigator.clipboard.writeText(b.dataset.dmCopy); toast('Link copied', 'ok'); } catch (_) { /* no clipboard */ } }; });
    box.querySelectorAll('[data-dm-ok]').forEach((b) => { b.onclick = async () => {
      const v = await dialog({ title: `Confirm ${b.dataset.dmOk}`, intro: 'Leave the time empty to keep the requested time.', fields: [{ name: 'new_time', label: 'Different time (YYYY-MM-DD HH:MM)', placeholder: '2026-12-24 11:00' }, { name: 'note', label: 'Note (optional)', type: 'textarea', rows: 2 }], confirmLabel: 'Confirm' });
      if (v) act(() => call(`/demos/${encodeURIComponent(b.dataset.dmOk)}/decision`, { method: 'POST', body: { decision: 'confirm', note: v.note, new_time: v.new_time ? toIso(v.new_time) : undefined } }), 'Confirmed; the salesman is told'); }; });
    box.querySelectorAll('[data-dm-no]').forEach((b) => { b.onclick = async () => {
      const v = await dialog({ title: `Decline ${b.dataset.dmNo}`, fields: [{ name: 'reason', label: 'Why (the salesman sees it)', type: 'textarea', required: true, minlength: 5 }], confirmLabel: 'Decline', tone: 'danger' });
      if (v) act(() => call(`/demos/${encodeURIComponent(b.dataset.dmNo)}/decision`, { method: 'POST', body: { decision: 'decline', reason: v.reason } }), 'Declined'); }; });
    box.querySelectorAll('[data-dm-done]').forEach((b) => { b.onclick = async () => {
      const v = await dialog({ title: `How did ${b.dataset.dmDone} go?`, fields: [{ name: 'outcome', label: 'Outcome', type: 'textarea', required: true, minlength: 5 }], confirmLabel: 'Mark done' });
      if (v) act(() => call(`/demos/${encodeURIComponent(b.dataset.dmDone)}/complete`, { method: 'POST', body: { outcome: v.outcome } }), 'Done; a follow-up call is on My Day'); }; });
    box.querySelectorAll('[data-dm-cancel]').forEach((b) => { b.onclick = async () => {
      const v = await dialog({ title: `Cancel ${b.dataset.dmCancel}`, fields: [{ name: 'reason', label: 'Why', type: 'textarea', required: true, minlength: 5 }], confirmLabel: 'Cancel demonstration', tone: 'danger' });
      if (v) act(() => call(`/demos/${encodeURIComponent(b.dataset.dmCancel)}/complete`, { method: 'POST', body: { cancel: true, reason: v.reason } }), 'Cancelled'); }; });
  }

  async function mount(el, { leadId }) {
    if (!el || !leadId) return;
    const load = async () => {
      let d = { rows: [] }; try { d = await call(`/demos?lead_id=${encodeURIComponent(leadId)}`); } catch (_) { /* hidden when not allowed */ }
      el.innerHTML = `<h4 style="margin:12px 0 4px;">Demonstrations</h4>${(d.rows || []).map(row).join('') || '<p class="muted">No demonstration yet.</p>'}
        <button type="button" class="btn btn-ghost btn-sm" data-dm-book>Book a demonstration</button>`;
      wire(el, load);
      el.querySelector('[data-dm-book]').onclick = async () => {
        const v = await dialog({ title: 'Book a demonstration', intro: 'Customer and machine details come from the enquiry. Recorded: the approved videos are listed for you to share. Live demonstrations wait for the department to confirm.',
          fields: [{ name: 'mode', label: 'Type', type: 'select', required: true, options: [['recorded', 'Recorded video'], ['online', 'Online demonstration'], ['factory', 'Factory demonstration'], ['site', 'Customer-site demonstration']] },
            { name: 'preferred_at', label: 'Date and time for a live demonstration (YYYY-MM-DD HH:MM)', placeholder: '2026-12-24 11:00' }, { name: 'notes', label: 'Notes (optional)', type: 'textarea', rows: 2 }],
          confirmLabel: 'Book', onSubmit: async (x) => call('/demos', { method: 'POST', body: { lead_id: leadId, mode: x.mode, preferred_at: x.mode === 'recorded' ? undefined : toIso(x.preferred_at) || x.preferred_at, notes: x.notes } }) });
        if (v) { toast(v.status === 'shared' ? 'Approved videos are listed; share them with the customer' : 'Sent to the department to confirm', 'ok'); load(); }
      };
    };
    load();
  }

  // People who confirm demonstrations: a small button while something waits.
  let pill = null;
  async function checkQueue() {
    // Only once signed in (a 401 would open the sign-in screen); the Super Admin uses the enquiry view instead.
    // eslint-disable-next-line no-undef
    const me = typeof currentUser !== 'undefined' ? currentUser : null;
    if (typeof window.api !== 'function' || !document.body || !me) return;
    if (['dealer', 'dealer_partner'].includes(me.tier)) return; // not for dealers: the dealer firewall refuses and logs the call
    let d = null; try { d = await call('/demos?queue=to_confirm'); } catch (_) { return; }
    const n = ((d && d.rows) || []).length;
    if (!n) { if (pill) pill.hidden = true; return; }
    if (!pill) {
      pill = document.createElement('button'); pill.type = 'button'; pill.className = 'btn btn-primary btn-sm'; pill.id = 'tpDemoQueue';
      pill.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:900;';
      pill.onclick = openQueue; document.body.appendChild(pill);
    }
    pill.hidden = false; pill.textContent = `Demonstrations to confirm: ${n}`;
  }
  async function openQueue() {
    const d = await call('/demos?queue=to_confirm');
    const ov = document.createElement('div'); ov.className = 'overlay active tp-dialog';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Demonstrations to confirm"><div class="modal-head"><h2>Demonstrations to confirm</h2><button type="button" class="modal-close" aria-label="Close">×</button></div>
      <div class="tp-dialog-body">${(d.rows || []).map((x) => `<div><b>${esc((x.snapshot && x.snapshot.customer && (x.snapshot.customer.company || x.snapshot.customer.name)) || x.lead_id)}</b> · ${esc((x.snapshot && x.snapshot.customer && x.snapshot.customer.city) || '')}</div>${row(x)}`).join('') || '<p>Nothing is waiting.</p>'}</div></div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); checkQueue(); };
    ov.querySelector('.modal-close').onclick = close;
    wire(ov, () => { ov.remove(); checkQueue(); });
  }
  window.tpDemos = { mount, checkQueue };
  setTimeout(checkQueue, 4000); setInterval(checkQueue, 5 * 60 * 1000);
})();
