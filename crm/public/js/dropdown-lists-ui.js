/* Dropdown lists (17 Dec 2026) - one editor for the options staff pick from in the CRM's dropdowns.
 * Shown in IT Administration > Dropdown lists and Super Admin > System Settings > Dropdown lists.
 * Server: GET/PUT /api/settings/dropdown-lists (services/dropdown-lists.js). Nothing is deleted: options are switched off.
 * Also exposes window.tpDropdowns (loaded once per page) so forms can build their option lists from the same data. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  async function call(path, opts = {}) {
    const res = await fetch('/api' + path, { method: opts.method || 'GET', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok) { const e = new Error((data && data.error) || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e; }
    return data;
  }

  /* ---------------------------------------------------------------- shared data for forms */
  let loading = null;
  window.tpDropdowns = window.tpDropdowns || { lists: null };
  window.tpDropdownsLoad = function (force) {
    if (loading && !force) return loading;
    loading = call('/settings/dropdown-lists').then((d) => { window.tpDropdowns.lists = Object.fromEntries((d.lists || []).map((l) => [l.key, l.items])); return window.tpDropdowns.lists; })
      .catch(() => { loading = null; return null; });
    return loading;
  };
  /** Options of a list for a form: active ones, plus `keep` (the record's current value) even when switched off. */
  window.tpDropdownOptions = function (key, keep) {
    const items = (window.tpDropdowns.lists && window.tpDropdowns.lists[key]) || null;
    if (!items) return null;
    return items.filter((i) => i.active || (keep != null && i.value === keep));
  };

  /* ---------------------------------------------------------------- styles */
  function css() {
    if (document.getElementById('tpDdCss')) return;
    const s = document.createElement('style'); s.id = 'tpDdCss';
    s.textContent = `.tpdd{font-size:13px;color:#0f172a}.tpdd h2{margin:0 0 4px;font-size:16px}.tpdd .tpdd-muted{color:#64748b;margin:0}
.tpdd-top{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between;margin:0 0 14px}
.tpdd-pick{display:flex;flex-direction:column;gap:4px;min-width:280px}.tpdd-pick select,.tpdd input[type=text],.tpdd textarea,.tpdd input[type=search]{padding:7px 9px;border:1px solid #cbd5e1;border-radius:6px;font:inherit;background:#fff}
.tpdd-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(240px,1fr);gap:16px}@media(max-width:900px){.tpdd-grid{grid-template-columns:1fr}}
.tpdd-card{border:1px solid #e2e8f0;border-radius:10px;background:#fff;padding:14px}.tpdd-card h3{margin:0 0 8px;font-size:14px}
.tpdd-used{background:#f1f5f9;border-radius:8px;padding:8px 10px;margin:0 0 10px;color:#334155}
.tpdd-table{width:100%;border-collapse:collapse}.tpdd-table th{text-align:left;font-size:12px;color:#475569;border-bottom:1px solid #e2e8f0;padding:6px}
.tpdd-table td{border-bottom:1px solid #f1f5f9;padding:5px 6px;vertical-align:middle}.tpdd-table tr.off td{color:#94a3b8}.tpdd-table tr.new td{background:#f0fdf4}.tpdd-table tr.edited td{background:#fffbeb}
.tpdd-table input[type=text]{width:100%;box-sizing:border-box}.tpdd-name{display:block;padding:7px 0}
.tpdd-ord button{border:1px solid #cbd5e1;background:#fff;border-radius:5px;width:26px;height:24px;cursor:pointer}.tpdd-ord button:disabled{opacity:.35;cursor:default}
.tpdd-switch{display:inline-flex;gap:6px;align-items:center;cursor:pointer}.tpdd-chip{display:inline-block;font-size:11px;padding:1px 7px;border-radius:10px;background:#e2e8f0;color:#334155;margin-left:6px}
.tpdd-chip.g{background:#dcfce7;color:#166534}.tpdd-chip.r{background:#fee2e2;color:#991b1b}.tpdd-chip.b{background:#dbeafe;color:#1e40af}
.tpdd-add{display:flex;gap:8px;margin:10px 0}.tpdd-add input{flex:1}.tpdd-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
.tpdd-msg{margin:10px 0 0;padding:8px 10px;border-radius:6px}.tpdd-msg.ok{background:#dcfce7;color:#166534}.tpdd-msg.err{background:#fee2e2;color:#991b1b}
.tpdd-hist{max-height:360px;overflow:auto}.tpdd-hist li{border-bottom:1px solid #f1f5f9;padding:6px 0;list-style:none}.tpdd-hist ul{margin:0;padding:0}
.tpdd-btn{border:1px solid #cbd5e1;background:#fff;border-radius:6px;padding:7px 12px;cursor:pointer;font:inherit}.tpdd-btn.p{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.tpdd-btn:disabled{opacity:.5;cursor:default}
.tpdd-preview select{width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px}`;
    document.head.appendChild(s);
  }

  /* ---------------------------------------------------------------- editor */
  async function render(host, opts = {}) {
    css();
    const st = { key: opts.key || sessionStorage.getItem('tp.dd.key') || 'enquiry_sources', lists: [], canEdit: false, draft: null, search: '', msg: null };
    host.innerHTML = '<div class="tpdd"><p class="tpdd-muted">Loading dropdown lists…</p></div>';
    async function load() {
      const d = await call('/settings/dropdown-lists');
      st.lists = d.lists || []; st.canEditAll = !!d.can_edit; st.canEdit = st.canEditAll;
      window.tpDropdowns.lists = Object.fromEntries(st.lists.map((l) => [l.key, l.items]));
      if (!st.lists.some((l) => l.key === st.key)) st.key = st.lists[0] && st.lists[0].key;
      st.draft = null;
    }
    const list = () => st.lists.find((l) => l.key === st.key);
    const draft = () => { if (!st.draft) st.draft = list().items.map((i) => ({ ...i, orig: { label: i.label, active: i.active } })); return st.draft; };
    const dirty = () => !!st.draft && JSON.stringify(st.draft.map((i) => [i.value, i.label, i.active])) !== JSON.stringify(list().items.map((i) => [i.value, i.label, i.active]));
    let hist = [];
    async function loadHistory() { try { hist = (await call('/settings/dropdown-lists/history?limit=40')).items || []; } catch (_) { hist = []; } }

    function paint() {
      const L = list(); const rows = draft(); const q = st.search.trim().toLowerCase();
      st.canEdit = !!st.canEditAll && L.can_edit !== false; // 23 Dec 2026: Super Admin business lists are read-only for IT
      const on = rows.filter((r) => r.active).length;
      const groupName = { connected: 'Connected', not_connected: 'Not connected', order: 'Order', payment: 'Payment' };
      const body = rows.map((r, i) => {
        if (q && !String(r.label).toLowerCase().includes(q)) return '';
        const isNew = r.value == null; const edited = !isNew && (r.label !== r.orig.label || r.active !== r.orig.active);
        const nameCell = (L.can_rename || isNew) && st.canEdit
          ? `<input type="text" data-label="${i}" value="${esc(r.label)}" maxlength="80" aria-label="Option name">`
          : `<span class="tpdd-name">${esc(r.label)}</span>`;
        return `<tr class="${r.active ? '' : 'off'} ${isNew ? 'new' : edited ? 'edited' : ''}">
          <td class="tpdd-ord">${st.canEdit && !q ? `<button type="button" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button> <button type="button" data-down="${i}" ${i === rows.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>` : ''}</td>
          <td>${nameCell}${r.group ? `<span class="tpdd-chip b">${esc(groupName[r.group] || r.group)}</span>` : ''}${isNew ? '<span class="tpdd-chip g">New</span>' : ''}${r.default_label && r.default_label !== r.label ? `<div class="tpdd-muted">Built-in name: ${esc(r.default_label)}</div>` : ''}${r.note ? `<div class="tpdd-muted">${esc(r.note)}</div>` : ''}</td>
          <td><label class="tpdd-switch"><input type="checkbox" data-active="${i}" ${r.active ? 'checked' : ''} ${st.canEdit ? '' : 'disabled'}> ${r.active ? '<span class="tpdd-chip g">On</span>' : '<span class="tpdd-chip r">Off</span>'}</label></td>
          <td>${isNew && st.canEdit ? `<button type="button" class="tpdd-btn" data-remove="${i}">Remove</button>` : ''}</td></tr>`;
      }).join('');
      const preview = rows.filter((r) => r.active).map((r) => `<option>${esc(r.label)}</option>`).join('');
      host.innerHTML = `<div class="tpdd">
        <div class="tpdd-top"><div><h2>Dropdown lists</h2><p class="tpdd-muted">The options staff choose from in the CRM's forms and filters. Options are never deleted: switch one off and old records keep their value.</p></div>
          <label class="tpdd-pick"><span><b>List</b></span><select id="tpddList" aria-label="Choose a dropdown list">${st.lists.map((l) => `<option value="${esc(l.key)}" ${l.key === st.key ? 'selected' : ''}>${esc(l.title)} (${l.items.filter((i) => i.active).length} on)</option>`).join('')}</select></label></div>
        <div class="tpdd-grid"><div class="tpdd-card">
          <h3>${esc(L.title)} <span class="tpdd-chip">${on} on · ${rows.length - on} off</span></h3>
          <p class="tpdd-used"><b>Used in:</b> ${esc(L.used_in)}<br>${L.kind === 'names' ? 'Names cannot be changed (records store them). To rename, add the new name and switch the old one off.' : L.can_add ? 'Names can be changed; the stored code stays the same, so old records show the new name.' : 'Names can be changed and options switched off; new options cannot be added because each has built-in rules.'}</p>
          <input type="search" id="tpddSearch" placeholder="Search options" value="${esc(st.search)}" aria-label="Search options" style="width:100%;box-sizing:border-box;margin-bottom:8px">
          <table class="tpdd-table"><thead><tr><th style="width:64px">Order</th><th>Option</th><th style="width:90px">Shown</th><th style="width:80px"></th></tr></thead><tbody>${body || '<tr><td colspan="4" class="tpdd-muted">No option matches the search.</td></tr>'}</tbody></table>
          ${st.canEdit && L.can_add ? `<form class="tpdd-add" id="tpddAdd"><input type="text" id="tpddNew" maxlength="80" placeholder="New option name" aria-label="New option name"><button type="submit" class="tpdd-btn">+ Add option</button></form>` : ''}
          ${st.canEdit ? `<div class="tpdd-actions"><label style="flex:1;min-width:240px"><span class="tpdd-muted">Reason for the change (kept in the audit log)</span><textarea id="tpddReason" rows="2" maxlength="500" style="width:100%;box-sizing:border-box" placeholder="For example: new machine range launched in January"></textarea></label>
            <button type="button" class="tpdd-btn" id="tpddUndo" ${dirty() ? '' : 'disabled'}>Undo changes</button><button type="button" class="tpdd-btn p" id="tpddSave" ${dirty() ? '' : 'disabled'}>Save changes</button></div>`
            : '<p class="tpdd-muted">You can view these lists. Changing them needs the IT Administrator\'s "Configure technical modules" right or the Super Admin.</p>'}
          ${st.msg ? `<p class="tpdd-msg ${st.msg.ok ? 'ok' : 'err'}" role="status">${esc(st.msg.text)}</p>` : ''}
        </div><div>
          <div class="tpdd-card tpdd-preview"><h3>How staff see it</h3><p class="tpdd-muted" style="margin-bottom:6px">Preview of the dropdown with your unsaved changes.</p><select aria-label="Preview"><option>Choose…</option>${preview}</select></div>
          <div class="tpdd-card tpdd-hist" style="margin-top:12px"><h3>Recent changes</h3>${hist.length ? `<ul>${hist.map((h) => `<li><b>${esc(h.list)}</b> · ${esc(fmt(h.at))} · ${esc(h.by)}<div class="tpdd-muted">${[h.added.length && `Added: ${h.added.join(', ')}`, h.switched_off.length && `Off: ${h.switched_off.join(', ')}`, h.switched_on.length && `On: ${h.switched_on.join(', ')}`, h.renamed.length && `Renamed: ${h.renamed.map((x) => `${x.from} → ${x.to}`).join(', ')}`].filter(Boolean).map(esc).join(' · ')}</div><div class="tpdd-muted">Reason: ${esc(h.reason)}</div>${h.can_restore && (st.lists.find((l) => l.key === h.list_key) || {}).can_edit !== false && st.canEditAll ? `<button type="button" class="tpdd-btn" data-restore="${esc(h.id)}" title="Put this list back the way it was before this change">Restore before this change</button>` : ''}</li>`).join('')}</ul>` : '<p class="tpdd-muted">No changes yet.</p>'}</div>
        </div></div></div>`;
      wire();
    }
    function wire() {
      const $ = (sel) => host.querySelector(sel);
      $('#tpddList').onchange = (e) => {
        if (dirty() && !window.confirm('Leave this list without saving your changes?')) { e.target.value = st.key; return; }
        st.key = e.target.value; st.draft = null; st.search = ''; st.msg = null; try { sessionStorage.setItem('tp.dd.key', st.key); } catch (_) { /* ignore */ }
        paint();
      };
      const s = $('#tpddSearch'); s.oninput = () => { st.search = s.value; const pos = s.selectionStart; paint(); const n = host.querySelector('#tpddSearch'); n.focus(); n.setSelectionRange(pos, pos); };
      host.querySelectorAll('[data-up]').forEach((b) => { b.onclick = () => { const i = +b.dataset.up; const d = draft(); [d[i - 1], d[i]] = [d[i], d[i - 1]]; st.msg = null; paint(); }; });
      host.querySelectorAll('[data-down]').forEach((b) => { b.onclick = () => { const i = +b.dataset.down; const d = draft(); [d[i + 1], d[i]] = [d[i], d[i + 1]]; st.msg = null; paint(); }; });
      host.querySelectorAll('[data-active]').forEach((c) => { c.onchange = () => { draft()[+c.dataset.active].active = c.checked; st.msg = null; paint(); }; });
      host.querySelectorAll('[data-label]').forEach((c) => { c.onchange = () => { draft()[+c.dataset.label].label = c.value.trim(); st.msg = null; paint(); }; });
      host.querySelectorAll('[data-remove]').forEach((b) => { b.onclick = () => { draft().splice(+b.dataset.remove, 1); paint(); }; });
      const add = $('#tpddAdd');
      if (add) add.onsubmit = (e) => {
        e.preventDefault(); const v = $('#tpddNew').value.trim().replace(/\s+/g, ' ');
        if (!v) return;
        if (draft().some((r) => String(r.label).toLowerCase() === v.toLowerCase())) { st.msg = { ok: false, text: `"${v}" is already in the list. Switch it on instead.` }; paint(); return; }
        draft().push({ value: null, label: v, active: true, orig: { label: v, active: true } }); st.msg = null; paint();
        const n = host.querySelector('#tpddNew'); if (n) n.focus();
      };
      const undo = $('#tpddUndo'); if (undo) undo.onclick = () => { st.draft = null; st.msg = null; paint(); };
      // 23 Dec 2026 (DEF-IS-15): restore a saved change on the server (audited). Later changes are never overwritten without
      // the person confirming it.
      host.querySelectorAll('[data-restore]').forEach((b) => { b.onclick = async () => {
        const reason = (window.prompt('Why are you restoring this list? (kept in the audit log)') || '').trim();
        if (!reason) return;
        const go = async (confirmOverwrite) => call(`/settings/dropdown-lists/history/${encodeURIComponent(b.dataset.restore)}/restore`, { method: 'POST', body: { reason, confirm_overwrite: confirmOverwrite } });
        try {
          let r;
          try { r = await go(false); } catch (err) {
            if (err.status === 409 && err.data && err.data.code === 'LATER_CHANGES' && window.confirm(`${err.message}\n\nRestore anyway?`)) r = await go(true); else throw err;
          }
          st.key = r.key || st.key; await load(); await loadHistory(); st.msg = { ok: true, text: r.message }; paint();
        } catch (err) { st.msg = { ok: false, text: err.message }; paint(); }
      }; });
      const save = $('#tpddSave');
      if (save) save.onclick = async () => {
        const reason = $('#tpddReason').value.trim();
        if (reason.length < 5) { st.msg = { ok: false, text: 'Write why you are changing this list (at least 5 characters).' }; const keep = reason; paint(); host.querySelector('#tpddReason').value = keep; host.querySelector('#tpddReason').focus(); return; }
        save.disabled = true;
        try {
          const r = await call(`/settings/dropdown-lists/${encodeURIComponent(st.key)}`, { method: 'PUT', body: { reason, items: draft().map((x) => ({ value: x.value, label: x.label, active: x.active })) } });
          await load(); await loadHistory(); st.msg = { ok: true, text: r.message }; paint();
        } catch (err) { st.msg = { ok: false, text: err.message }; save.disabled = false; const keep = reason; paint(); host.querySelector('#tpddReason').value = keep; }
      };
    }
    try { await load(); await loadHistory(); paint(); } catch (err) { host.innerHTML = `<div class="tpdd"><p class="tpdd-msg err">Could not load the dropdown lists: ${esc(err.message)}</p></div>`; }
  }
  window.tpDropdownListsUI = render;
})();
