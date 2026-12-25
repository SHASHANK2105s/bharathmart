/* Reason for a settings change (owner decision F, 21 Dec 2026). The server refuses a settings change by a person without a
 * reason (428, code REASON_REQUIRED, db/config-change-guard.js). Screens that already send a reason never see this. For all
 * other screens this asks once for the reason and sends the same request again with the header X-Change-Reason.
 * Cancelling keeps the 428 answer, so the screen shows "Write the reason for this change". Loaded before app.js. */
(function () {
  'use strict';
  if (typeof window.fetch !== 'function' || window.__tpChangeReason) return;
  window.__tpChangeReason = true;
  const orig = window.fetch.bind(window);
  const ask = async (body) => {
    const title = 'Why does this setting change?';
    if (typeof window.tpFormDialog === 'function') {
      const v = await window.tpFormDialog({ title, confirmLabel: 'Save with this reason',
        intro: 'Every settings change is kept with the old value, the new value, your name, the time and this reason.',
        fields: [{ name: 'reason', label: 'Reason', type: 'textarea', rows: 3, required: true, minlength: 5, maxlength: 500 }],
        onSubmit: (x) => x });
      return v && v.reason ? String(v.reason).trim() : '';
    }
    const r = window.prompt(`${title}\n(${body && body.error ? body.error : 'at least 5 characters'})`);
    return r ? r.trim() : '';
  };
  window.fetch = async function tpFetch(input, init) {
    const res = await orig(input, init);
    if (res.status !== 428) return res;
    let body = null; try { body = await res.clone().json(); } catch (_) { return res; }
    if (!body || body.code !== 'REASON_REQUIRED') return res;
    const reason = await ask(body);
    if (!reason || reason.length < 5) return res;
    const next = { ...(init || {}) };
    const h = new Headers(next.headers || (input && input.headers) || undefined);
    h.set('X-Change-Reason', encodeURIComponent(reason));
    next.headers = h;
    return orig(input, next);
  };
}());
