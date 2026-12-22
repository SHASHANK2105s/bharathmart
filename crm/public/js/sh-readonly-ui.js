/* State Head: the enquiry / customer details window is read only (3 Dec 2026, owner's State Head requirements:
 * "customer details and enquiry history in read-only mode"). The server already refuses every State Head write to
 * /api/leads and /api/tasks (middleware/state-head-readonly.js); this hides the controls that would only fail - forms,
 * inputs and Save / Create / Add / Upload / Schedule / Pause ... buttons - in #modalLeadActions, and says why. Tabs,
 * view / open / download links, Escalate and "Remark / flag / request update" stay. Other roles: nothing changes. */
(function () {
  'use strict';
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSH = () => { const u = me(); return !!u && u.tier === 'state_head'; };
  const WRITE = /^\s*[+➕]|\b(save|create|add|upload|schedule|record|delete|remove|pause|resume|log|send|mark|edit|update|submit|assign|reassign|call|whatsapp|generate|attach|replace|approve|reject|set|change)\b/i;
  const KEEP = /escalat|remark|request update|view|open|download|close|print|^×$/i;
  let queued = false;

  function apply() {
    queued = false;
    const m = document.getElementById('modalLeadActions');
    if (!m || !isSH()) return;
    const body = m.querySelector('.la-modal-body') || m;
    // Field Visit & Notes is only an entry form (activities are listed under Activity History).
    m.querySelectorAll('#la_action_fields, #la_tabs [data-tab="visit"]').forEach((el) => { el.hidden = true; el.style.display = 'none'; });
    body.querySelectorAll('input:not([type=hidden]), select, textarea').forEach((el) => {
      if (el.dataset.shro || el.closest('.la-nav-tabs, #la_path')) return;
      el.dataset.shro = '1';
      const f = el.closest('form'); const wrap = (f && !f.querySelector('table, ul, ol') ? f : null) || el.closest('.field, .form-group, .form-row, label') || el;
      wrap.hidden = true; wrap.style.display = 'none'; wrap.dataset.shro = '1';
    });
    body.querySelectorAll('button, a.btn').forEach((el) => {
      if (el.dataset.shro || el.hidden || el.classList.contains('la-tab-btn') || el.classList.contains('modal-close') || el.hasAttribute('data-close')) return;
      const t = `${el.textContent || ''} ${el.title || ''}`.trim();
      if (KEEP.test(t) || !WRITE.test(t)) return;
      el.dataset.shro = '1'; el.hidden = true; el.style.display = 'none';
    });
    if (!m.querySelector('#shRoNote')) {
      const note = document.createElement('p'); note.id = 'shRoNote'; note.className = 'sh-ro-note'; note.setAttribute('role', 'note');
      note.textContent = 'Read only for the State Head. To act on this enquiry, use "Remark / flag / request update" or "Escalate".';
      body.insertBefore(note, body.firstChild);
    }
  }
  const queue = () => { if (!queued && isSH()) { queued = true; setTimeout(apply, 60); } };

  function watch() {
    const m = document.getElementById('modalLeadActions');
    if (!m) { setTimeout(watch, 1000); return; }
    new MutationObserver(queue).observe(m, { childList: true, subtree: true });
    queue();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
