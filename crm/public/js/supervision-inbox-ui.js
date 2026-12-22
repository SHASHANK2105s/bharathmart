/* Supervision reply box (4 Dec 2026, owner's testing sheet: "complaints from the State Head do not reach the Branch Head
 * panel properly; add a reporting option to send problem reports to a particular panel"). A remark, request, delay flag or
 * problem report can now go to people whose panel has no Supervision screen (a Sales Engineer, Accounts, Service ...).
 * The bell link "Open SUP-0001 and reply" opens this dialog for anyone the record was sent to (or who raised it):
 * the record, its history, and a reply box (POST /api/supervision/:id/respond); the raiser can resolve or send it back.
 * Data and rights come from routes/supervision.js (canSee / can_respond / can_resolve / can_reopen). */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  const ACT = { created: 'Raised', responded: 'Replied', resolved: 'Resolved', sent_back: 'Sent back' };
  const STATUS = { open: 'Open - waiting for a reply', responded: 'Replied', resolved: 'Resolved', noted: 'Noted (no reply needed)' };

  function dialog() {
    let d = document.getElementById('supInboxDlg');
    if (!d) { d = document.createElement('dialog'); d.id = 'supInboxDlg'; d.className = 'qrv-dialog'; d.setAttribute('aria-labelledby', 'supInboxT'); document.body.appendChild(d); }
    return d;
  }

  async function open(id) {
    const d = dialog();
    d.innerHTML = '<div class="qrv-body"><p class="qrv-muted">Loading…</p></div>';
    if (!d.open) d.showModal();
    let r;
    try { r = await api(`/supervision/${encodeURIComponent(id)}`); } catch (e) {
      d.innerHTML = `<div class="qrv-head"><h2 id="supInboxT">${esc(id)}</h2><button type="button" class="qrv-x" aria-label="Close">×</button></div><div class="qrv-body"><p class="qrv-err">${esc(e.message || 'Could not open this record.')}</p></div>`;
      d.querySelector('.qrv-x').onclick = () => d.close(); return;
    }
    const about = r.subject_type === 'enquiry' && r.subject_id ? `<a href="#" data-lead="${esc(r.subject_id)}">${esc(r.subject_label || r.subject_id)}</a>` : esc(r.subject_label || r.subject_label_type || '');
    const canAct = r.can_respond || r.can_resolve || r.can_reopen;
    d.innerHTML = `<div class="qrv-head"><div><h2 id="supInboxT">${esc(r.id)} · ${esc(r.title)}</h2>
        <div class="qrv-status"><span class="qrv-pill">${esc(r.kind_label)}</span><span class="qrv-pill ${r.status === 'open' ? 'qrv-pending' : r.status === 'resolved' ? 'qrv-approved' : ''}">${esc(STATUS[r.status] || r.status)}</span>${r.overdue ? '<span class="qrv-pill qrv-rejected">Reply overdue</span>' : ''}</div></div>
        <button type="button" class="qrv-x" aria-label="Close">×</button></div>
      <div class="qrv-body">
        <div class="qrv-kv"><span>From</span><b>${esc(r.raised_by_name || '—')}</b><span>Sent to</span><b>${r.target_panel ? `${esc(r.target_panel)} panel` : esc((r.assignees || []).map((a) => a.name).join(', ') || '—')}</b>
          <span>About</span><b>${about || '—'}</b><span>Reply by</span><b>${esc(r.due_date || '—')}</b>${r.branch ? `<span>Branch</span><b>${esc(r.branch)}</b>` : ''}</div>
        <p class="qrv-info">${esc(r.details || '')}</p>
        <div class="qrv-hist"><b>History</b><ol>${(r.activity || []).map((a) => `<li><b>${esc(a.user_name || '—')}</b> <span class="qrv-muted">${esc(when(a.created_at))} · ${esc(ACT[a.action] || a.action)}</span><div>${esc(a.note || '')}</div></li>`).join('')}</ol></div>
        ${canAct ? `<label class="qrv-lab" for="supInboxNote">${r.can_respond ? 'Your reply / update' : 'Note'}</label><textarea id="supInboxNote" rows="3" maxlength="2000" placeholder="${r.can_respond ? 'What was done, or why' : 'Closing note, or why the reply is not enough'}"></textarea>
        <p class="qrv-err" id="supInboxErr" role="alert"></p>
        <div class="qrv-acts">${r.can_respond ? '<button type="button" class="btn btn-primary" data-sup-act="respond">Send reply</button>' : ''}${r.can_resolve ? '<button type="button" class="btn btn-primary" data-sup-act="resolve">Mark resolved</button>' : ''}${r.can_reopen ? '<button type="button" class="btn btn-secondary" data-sup-act="reopen">Send back</button>' : ''}<span class="qrv-gap"></span><button type="button" class="btn btn-ghost" data-sup-close>Close</button></div>`
        : `<div class="qrv-acts"><span class="qrv-muted">${r.status === 'noted' ? 'A remark is kept on record; no reply is needed.' : 'Nothing for you to do on this one now.'}</span><span class="qrv-gap"></span><button type="button" class="btn btn-ghost" data-sup-close>Close</button></div>`}
      </div>`;
    d.querySelector('.qrv-x').onclick = () => d.close();
    d.querySelectorAll('[data-sup-close]').forEach((b) => { b.onclick = () => d.close(); });
    const lead = d.querySelector('[data-lead]');
    if (lead) lead.onclick = (e) => { e.preventDefault(); d.close(); if (typeof window.gotoLead === 'function') window.gotoLead(lead.dataset.lead); };
    d.querySelectorAll('[data-sup-act]').forEach((b) => {
      b.onclick = async () => {
        const note = String(d.querySelector('#supInboxNote').value || '').trim();
        const err = d.querySelector('#supInboxErr');
        if (note.length < 5) { err.textContent = 'Write a short note (at least 5 characters).'; return; }
        b.disabled = true;
        try {
          await api(`/supervision/${encodeURIComponent(r.id)}/${b.dataset.supAct}`, { method: 'POST', body: { note } });
          if (typeof toast === 'function') toast({ respond: 'Reply sent', resolve: 'Marked resolved', reopen: 'Sent back' }[b.dataset.supAct], 'ok');
          open(r.id);
        } catch (e) { err.textContent = e.message || 'Could not save.'; b.disabled = false; }
      };
    });
  }
  window.tpSupervisionOpen = open;
})();
