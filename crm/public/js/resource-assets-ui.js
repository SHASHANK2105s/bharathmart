/* Product resource uploads (owner decision D6, 21 Dec 2026). Server: routes/resources.js /assets, /files/:id/verify|approve.
 * Marketing uploads brochures, catalogues, photos and video links -> the technical team checks the specifications ->
 * the authorised Sales Head approves. A small "Product resources" button (bottom-left) appears only for people with one
 * of these rights; for checkers / approvers it shows how many files wait for them. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, k) => { if (typeof window.toast === 'function') window.toast(m, k); };
  const STATUS = { pending_verification: 'Waiting for the technical check', pending_approval: 'Waiting for approval', returned: 'Sent back', current: 'Approved (current)', replaced: 'Replaced by a newer version', withdrawn: 'Withdrawn' };
  let pill = null; let data = null;

  async function load() { data = await window.api('/resources/assets/queue'); return data; }
  async function check() {
    // eslint-disable-next-line no-undef
    const me = typeof currentUser !== 'undefined' ? currentUser : null;
    if (typeof window.api !== 'function' || !me) return;
    if (['dealer', 'dealer_partner'].includes(me.tier)) return; // not for dealers: the dealer firewall refuses and logs the call
    try { await load(); } catch (_) { return; }
    const c = data.can || {};
    if (!c.upload && !c.verify && !c.approve) { if (pill) pill.hidden = true; return; }
    const waiting = (data.files || []).filter((f) => (f.status === 'pending_verification' && c.verify) || (f.status === 'pending_approval' && c.approve)).length;
    if (!c.upload && !waiting) { if (pill) pill.hidden = true; return; }
    if (!pill) {
      pill = document.createElement('button'); pill.type = 'button'; pill.className = 'btn btn-ghost btn-sm'; pill.id = 'tpAssetPill';
      pill.style.cssText = 'position:fixed;left:16px;bottom:56px;z-index:900;background:var(--surface,#fff);';
      pill.onclick = open; document.body.appendChild(pill);
    }
    pill.hidden = false; pill.textContent = waiting ? `Product resources to check: ${waiting}` : 'Product resources';
  }
  function row(f, c) {
    const acts = [f.status === 'pending_verification' && c.verify ? `<button type="button" class="btn btn-primary btn-sm" data-ra-ver="${esc(f.id)}">Specifications correct</button><button type="button" class="btn btn-ghost btn-sm" data-ra-ret="${esc(f.id)}">Send back</button>` : '',
      f.status === 'pending_approval' && c.approve ? `<button type="button" class="btn btn-primary btn-sm" data-ra-app="${esc(f.id)}">Approve for customers</button>` : ''].join('');
    return `<div style="border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:8px;margin:6px 0;"><b>${esc(f.title)}</b> · ${esc(STATUS[f.status] || f.status)}${f.expired ? ' · expired' : ''}
      <div class="muted">${esc(f.id)} · ${esc(f.machine_name || '')} · by ${esc(f.by_name || '')}${f.expires_at ? ` · expires ${esc(new Date(f.expires_at).toLocaleDateString('en-IN'))}` : ''}</div>
      ${f.verify_note ? `<div class="muted">${esc(f.verify_note)}</div>` : ''}<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;"><a class="btn btn-ghost btn-sm" href="${esc(f.preview_url)}" target="_blank" rel="noopener">Open</a>${acts}</div></div>`;
  }
  async function open() {
    await load(); const c = data.can || {};
    let machines = [];
    if (c.upload) { try { machines = ((await window.api('/resources/machines')).machines || []).map((m) => [m.id, m.name]); } catch (_) { machines = []; } }
    const ov = document.createElement('div'); ov.className = 'overlay active tp-dialog';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Product resources"><div class="modal-head"><h2>Product resources</h2><button type="button" class="modal-close" aria-label="Close">×</button></div>
      <div class="tp-dialog-body">${c.upload ? `<form id="raForm" style="display:grid;gap:6px;margin-bottom:10px;"><b>Upload a new resource</b>
        <select name="kind" required>${Object.entries(data.kinds || {}).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select>
        <select name="machine_id"><option value="">Machine (not for the company brochure / catalogue)</option>${machines.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>
        <input name="file" type="file" accept="application/pdf,image/png,image/jpeg"><input name="link_url" placeholder="Video link (https://…)"><input name="title" placeholder="Title (optional)">
        <label class="muted">Expires on (optional) <input name="expires_on" type="date"></label><input name="note" placeholder="Note (optional)">
        <button type="submit" class="btn btn-primary btn-sm">Upload for checking</button></form>` : ''}
        ${(data.files || []).map((f) => row(f, c)).join('') || '<p class="muted">Nothing here.</p>'}</div></div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); check(); };
    ov.querySelector('.modal-close').onclick = close;
    const act = async (path, body, msg) => { try { await window.api(path, { method: 'POST', body }); toast(msg, 'ok'); ov.remove(); open(); check(); } catch (e) { toast(e.message || 'Could not save', 'err'); } };
    ov.querySelectorAll('[data-ra-ver]').forEach((b) => { b.onclick = () => act(`/resources/files/${encodeURIComponent(b.dataset.raVer)}/verify`, { decision: 'verify' }, 'Checked; sent for approval'); });
    ov.querySelectorAll('[data-ra-ret]').forEach((b) => { b.onclick = () => { const note = prompt('What is wrong? (Marketing sees this)'); if (note && note.trim().length >= 5) act(`/resources/files/${encodeURIComponent(b.dataset.raRet)}/verify`, { decision: 'return', note }, 'Sent back to Marketing'); }; });
    ov.querySelectorAll('[data-ra-app]').forEach((b) => { b.onclick = () => act(`/resources/files/${encodeURIComponent(b.dataset.raApp)}/approve`, {}, 'Approved: Sales Engineers can share it now'); });
    const form = ov.querySelector('#raForm');
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form); if (!fd.get('file') || !fd.get('file').size) fd.delete('file');
      try {
        await window.api('/resources/assets', { method: 'POST', body: fd });
        toast('Uploaded; the technical team checks it next', 'ok'); ov.remove(); open(); check();
      } catch (err) { toast(err.message, 'err'); }
    };
  }
  window.tpAssets = { open, check };
  setTimeout(check, 5000); setInterval(check, 10 * 60 * 1000);
})();
