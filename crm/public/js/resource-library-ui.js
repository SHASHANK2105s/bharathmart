// Product Resource Library — one common screen component (19 Dec 2026).
//   tpResources.mount(el, { leadId, say, onChange })  customer window: suggestions, brochures, catalogue, company
//                                                      brochure, photos / videos, sharing with honest statuses, history
//   tpResources.admin(el)                               Super Admin + IT: Company & Product Resources
// Any panel that may share resources mounts the same component; the server decides what each role may do.
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (path, opts) => api(`/resources${path}`, opts);
  const when = (ts) => (ts ? new Date(Number(ts)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const TONE = { downloaded: 'muted', sharing_initiated: 'warn', sent: 'ok', sent_confirmed: 'ok', delivered: 'ok', not_sent: 'bad', not_sent_by_employee: 'muted', failed: 'bad', blocked: 'bad' };
  const FILE_STATUS = { current: 'Current', pending_approval: 'Waiting for approval', replaced: 'Replaced (kept)', outdated: 'Outdated (kept)', withdrawn: 'Withdrawn', demo: 'Demo (preview only)' };
  const fileStatus = (x) => FILE_STATUS[x] || String(x || '');
  const https = (u) => String(u || '').replace(/^http:\/\//i, 'https://');
  const tomorrow11 = (days) => { const d = new Date(Date.now() + Math.max(1, days || 2) * 86400000); d.setHours(11, 0, 0, 0); return d; };
  const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  // ======================================================================================================== customer
  async function mount(el, opts) {
    if (!el) return;
    const st = { leadId: opts.leadId, say: opts.say || ((m) => { if (typeof toast === 'function') toast(m); }), onChange: opts.onChange || (() => {}), open: null, q: '' };
    el.innerHTML = '<p class="qq-hint">Loading brochures and resources…</p>';
    let me; let data;
    try { [me, data] = await Promise.all([call('/me'), call(`/leads/${encodeURIComponent(st.leadId)}`)]); }
    catch (e) { if (e.status === 403) { el.innerHTML = ''; el.hidden = true; return; } el.innerHTML = `<p class="qq-msg warn">${esc(e.message || 'Brochures could not be loaded.')} <button type="button" class="qq-link" data-rl-retry>Try again</button></p>`; el.querySelector('[data-rl-retry]').onclick = () => mount(el, opts); return; }
    el.hidden = false;
    st.me = me; st.data = data;
    paint(el, st);
  }

  function machineRow(m, st, extra = '') {
    const last = m.last_shared ? `<span class="rl-chip ok" title="Last shared">Shared ${esc(when(m.last_shared.at))}</span>` : '';
    return `<li class="rl-item" data-rl-m="${m.machine_id || m.id}">
      <div class="rl-item-main"><b>${esc(m.name)}</b> <small>${esc(m.family || '')}</small> ${extra} ${last}
        ${m.reason ? `<div class="rl-why"><span class="rl-chip">${esc(m.label || 'Suggested — please check')}</span> ${esc(m.reason)}</div>` : ''}</div>
      <div class="rl-item-acts"><button type="button" class="btn btn-ghost btn-sm" data-rl-act="preview">Preview</button>
        <button type="button" class="btn btn-ghost btn-sm" data-rl-act="media">Photos &amp; videos</button>
        <button type="button" class="btn btn-primary btn-sm" data-rl-act="share">Share</button></div>
      <div class="rl-slot"></div></li>`;
  }

  function paint(el, st) {
    const d = st.data; const me = st.me;
    const company = d.company_brochure;
    const sugg = d.suggestions || [];
    el.innerHTML = `<h3>Brochures &amp; resources</h3>
      <p class="qq-hint">Only content approved by the Super Admin can be sent. Prices are ${me.can_see_price ? 'shown where allowed' : 'not included'}.</p>
      <div class="rl-block"><h4>Suggested for this customer</h4>
        ${sugg.length ? `<ul class="rl-list">${sugg.map((m) => machineRow(m, st)).join('')}</ul>${sugg.length > 1 ? '<button type="button" class="btn btn-ghost btn-sm" data-rl-cat="suggested">Catalogue of these machines</button>' : ''}`
          : `<p class="qq-empty">${d.requirement_text ? `No approved machine matches “${esc(d.requirement_text.slice(0, 80))}” yet.` : 'Enter the machine or product in the requirement to get suggestions.'} Search below.</p>`}</div>
      <div class="rl-block"><h4>Find a machine</h4>
        <form class="rl-search" data-rl-search><input type="search" placeholder="Machine, product or family (e.g. honey, pouch, filling)" aria-label="Search approved machines" value="${esc(st.q)}"><button type="submit" class="btn btn-ghost btn-sm">Search</button></form>
        <div data-rl-results></div></div>
      <div class="rl-block"><h4>Product catalogue</h4>
        <div class="rl-row"><select data-rl-fam aria-label="Catalogue family"><option value="">Choose a family…</option>${(d.families || []).map((f) => `<option value="${esc(f.family)}">${esc(f.family)} (${f.approved || f.machines})</option>`).join('')}</select>
        <button type="button" class="btn btn-ghost btn-sm" data-rl-cat="family">Make catalogue</button></div><div class="rl-slot" data-rl-catslot></div></div>
      <div class="rl-block"><h4>Company brochure</h4>
        <div class="rl-row">${company.is_demo ? '<span class="rl-chip warn">DEMO — preview only, not approved</span>' : `<span class="rl-chip ok">${esc(company.version_label || '')} approved ${esc(when(company.approved_at))}</span>`}
        <a class="btn btn-ghost btn-sm" href="${esc(company.preview_url)}" target="_blank" rel="noopener">Preview</a>
        <button type="button" class="btn btn-primary btn-sm" data-rl-company ${company.is_demo ? 'disabled title="The demo is not approved for customers"' : ''}>Share</button></div>
        ${company.is_demo ? '<small class="qq-hint">The real brochure is shared once the Super Admin or IT uploads it and the Super Admin approves it.</small>' : ''}<div class="rl-slot" data-rl-coslot></div></div>
      <div class="rl-block"><h4>Shared with this customer</h4>${historyHtml(d.shares)}</div>`;
    wire(el, st);
  }

  function historyHtml(shares) {
    const rows = (shares || []).filter((s) => s.channel !== 'download' || true).slice(0, 30);
    if (!rows.length) return '<p class="qq-empty">Nothing shared yet.</p>';
    return `<ul class="rl-hist">${rows.map((s) => `<li><span class="rl-chip ${TONE[s.status] || ''}">${esc(s.status_label)}</span> <b>${esc(s.title || s.resource_kind)}</b> · ${esc(s.channel_label)} · ${esc(when(s.created_at))}${s.by_name ? ` · ${esc(s.by_name)}` : ''}${s.error ? ` <small>(${esc(s.error)})</small>` : ''}${s.repeat_confirmed ? ' <small>(sent again on purpose)</small>' : ''}
      ${s.status === 'sharing_initiated' && s.mine ? `<div class="qq-share-ask-acts"><button type="button" class="btn btn-primary btn-sm" data-rl-confirm="${s.id}:1">Yes, I sent it</button><button type="button" class="btn btn-ghost btn-sm" data-rl-confirm="${s.id}:0">Not sent</button></div>` : ''}</li>`).join('')}</ul>`;
  }

  async function reload(el, st, msg) {
    try { st.data = await call(`/leads/${encodeURIComponent(st.leadId)}`); } catch (_) { /* keep the old */ }
    paint(el, st); if (msg) st.say(msg, 'ok'); st.onChange();
  }

  function wire(el, st) {
    const wireRows = (root) => root.querySelectorAll('[data-rl-m]').forEach((li) => li.querySelectorAll('[data-rl-act]').forEach((b) => {
      b.onclick = () => rowAction(el, st, li, Number(li.dataset.rlM), b.dataset.rlAct, b);
    }));
    wireRows(el);
    const sf = el.querySelector('[data-rl-search]');
    sf.onsubmit = async (e) => {
      e.preventDefault(); st.q = sf.querySelector('input').value.trim(); const box = el.querySelector('[data-rl-results]');
      if (!st.q) { box.innerHTML = ''; return; }
      box.innerHTML = '<p class="qq-hint">Searching…</p>';
      try { const r = await call(`/machines?q=${encodeURIComponent(st.q)}`); box.innerHTML = r.machines.length ? `<ul class="rl-list">${r.machines.slice(0, 15).map((m) => machineRow({ ...m, machine_id: m.id }, st)).join('')}</ul>${r.machines.length > 15 ? `<small class="qq-hint">${r.machines.length - 15} more: type more words.</small>` : ''}` : '<p class="qq-empty">No approved machine found.</p>'; wireRows(box); }
      catch (er) { box.innerHTML = `<p class="qq-msg warn">${esc(er.message)}</p>`; }
    };
    el.querySelectorAll('[data-rl-cat]').forEach((b) => { b.onclick = async () => {
      const body = b.dataset.rlCat === 'family' ? { family: el.querySelector('[data-rl-fam]').value } : { machine_ids: (st.data.suggestions || []).map((m) => m.machine_id) };
      if (b.dataset.rlCat === 'family' && !body.family) { st.say('Choose a family first.', 'warn'); return; }
      b.disabled = true; const t = b.textContent; b.textContent = 'Making the catalogue…';
      try { const r = await call('/catalogue', { method: 'POST', body }); const slot = el.querySelector('[data-rl-catslot]');
        slot.innerHTML = `<div class="rl-file"><b>${esc(r.file.title)}</b> <a class="btn btn-ghost btn-sm" href="${esc(r.file.preview_url)}" target="_blank" rel="noopener">Preview</a> <button type="button" class="btn btn-primary btn-sm" data-rl-share-file="${esc(r.file.id)}">Share</button><div class="rl-slot"></div></div>`;
        slot.querySelector('[data-rl-share-file]').onclick = (ev) => shareForm(el, st, ev.target.parentElement.querySelector('.rl-slot'), { file_id: r.file.id }, r.file.title);
      } catch (er) { st.say(er.message || 'The catalogue could not be made.', 'error'); } finally { b.disabled = false; b.textContent = t; }
    }; });
    const co = el.querySelector('[data-rl-company]');
    if (co) co.onclick = () => shareForm(el, st, el.querySelector('[data-rl-coslot]'), { resource: 'company_brochure' }, 'Company brochure');
    el.querySelectorAll('[data-rl-confirm]').forEach((b) => { b.onclick = () => confirmShare(el, st, ...b.dataset.rlConfirm.split(':')); });
  }

  async function rowAction(el, st, li, id, act, btn) {
    const slot = li.querySelector('.rl-slot');
    if (act === 'preview') {
      btn.disabled = true;
      try { const r = await call(`/machines/${id}/brochure`); window.open(r.file.preview_url, '_blank', 'noopener'); }
      catch (e) { st.say(e.message || 'The brochure could not be opened.', 'error'); } finally { btn.disabled = false; }
    } else if (act === 'media') {
      if (slot.dataset.open === 'media') { slot.innerHTML = ''; slot.dataset.open = ''; return; }
      slot.dataset.open = 'media'; slot.innerHTML = '<p class="qq-hint">Loading…</p>';
      try {
        const m = await call(`/machines/${id}`);
        const photos = m.fields.filter((f) => f.kind === 'image'); const vids = m.fields.filter((f) => f.kind === 'video');
        slot.innerHTML = `<div class="rl-media">${photos.length ? photos.slice(0, 6).map((p) => `<a href="${esc(https(p.value))}" target="_blank" rel="noopener"><img src="${esc(https(p.value))}" alt="${esc(m.name)} photo" loading="lazy"></a>`).join('') : '<span class="qq-hint">No approved photo yet.</span>'}</div>
          ${vids.length ? `<ul class="rl-vids">${vids.map((v, i) => `<li><a href="${esc(v.value)}" target="_blank" rel="noopener">Demo video ${i + 1}</a> <button type="button" class="qq-link" data-rl-copy="${esc(v.value)}">Copy link</button></li>`).join('')}</ul>` : '<p class="qq-hint">No approved demo video yet.</p>'}`;
        slot.querySelectorAll('[data-rl-copy]').forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.rlCopy); st.say('Video link copied.', 'ok'); } catch (_) { st.say(b.dataset.rlCopy, 'ok'); } }; });
      } catch (e) { slot.innerHTML = `<p class="qq-msg warn">${esc(e.message)}</p>`; }
    } else if (act === 'share') {
      shareForm(el, st, slot, { resource: 'machine_brochure', machine_id: id }, li.querySelector('b').textContent);
    }
  }

  function shareForm(el, st, slot, target, title) {
    if (slot.dataset.open === 'share') { slot.innerHTML = ''; slot.dataset.open = ''; return; }
    slot.dataset.open = 'share';
    const me = st.me;
    const opt = (v, t, note, dis) => `<label class="rl-opt"><input type="radio" name="rlch" value="${v}"${dis ? ' disabled' : ''}> ${esc(t)}${note ? ` <small>${esc(note)}</small>` : ''}</label>`;
    slot.innerHTML = `<form class="rl-share" data-rl-form><p><b>Share: ${esc(title)}</b></p>
      ${opt('whatsapp_app', 'Open WhatsApp on this device', 'you press Send in WhatsApp, then confirm here')}
      ${opt('email', 'E-mail with the PDF attached', me.email_configured ? 'sent by the CRM' : 'e-mail is not set up: it will be recorded as not sent')}
      ${opt('whatsapp', 'WhatsApp from the CRM (PDF attached)', me.whatsapp_configured ? 'sent by the CRM' : 'WhatsApp Business is not set up', !me.whatsapp_configured)}
      ${opt('download', 'Download only', 'nothing is sent')}
      <label class="rl-fu">Follow-up call <input type="datetime-local" data-rl-fu value="${localInput(tomorrow11(me.follow_up_days))}"> <small>booked only when it was sent</small></label>
      <div class="qq-actions"><button type="submit" class="btn btn-primary btn-sm">Share</button><button type="button" class="btn btn-ghost btn-sm" data-rl-cancel>Cancel</button></div>
      <div data-rl-out></div></form>`;
    slot.querySelector('input[name="rlch"]').checked = true;
    slot.querySelector('[data-rl-cancel]').onclick = () => { slot.innerHTML = ''; slot.dataset.open = ''; };
    const form = slot.querySelector('[data-rl-form]');
    form.onsubmit = (e) => { e.preventDefault(); doShare(el, st, slot, target, false); };
  }

  async function doShare(el, st, slot, target, again) {
    const form = slot.querySelector('[data-rl-form]'); const out = slot.querySelector('[data-rl-out]');
    const channel = (form.querySelector('input[name="rlch"]:checked') || {}).value;
    const fu = form.querySelector('[data-rl-fu]').value; const followAt = fu ? new Date(fu).getTime() : null;
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
    const pop = channel === 'whatsapp_app' ? window.open('', '_blank') : null; // opened inside the click so it is not blocked
    try {
      const r = await call(`/leads/${encodeURIComponent(st.leadId)}/share`, { method: 'POST', body: { ...target, channel, follow_up_at: followAt, confirm_repeat: again || undefined } });
      if (channel === 'download') { if (pop) pop.close(); window.open(r.download_url, '_blank', 'noopener'); await reload(el, st, 'Downloaded. It is recorded on this enquiry.'); return; }
      if (r.open_url) { if (pop) pop.location.href = r.open_url; else window.open(r.open_url, '_blank', 'noopener'); }
      else if (pop) pop.close();
      const fuText = r.follow_up && r.follow_up.booked ? ` Follow-up call booked for ${when(r.follow_up.at)}.` : r.follow_up && r.follow_up.reason ? ` ${r.follow_up.reason}.` : '';
      await reload(el, st, r.status === 'sharing_initiated' ? 'WhatsApp opened. After you press Send there, confirm below under “Shared with this customer”.' : `${r.title}: ${r.status_label}.${fuText}`);
    } catch (e) {
      if (pop) pop.close();
      btn.disabled = false;
      if (e.status === 409 && e.data && e.data.code === 'REPEAT') {
        out.innerHTML = `<div class="qq-share-ask" role="alert">${esc(e.message)}<div class="qq-share-ask-acts"><button type="button" class="btn btn-primary btn-sm" data-rl-again>Send again — the customer asked</button><button type="button" class="btn btn-ghost btn-sm" data-rl-cancel2>Don't send</button></div></div>`;
        out.querySelector('[data-rl-again]').onclick = () => { out.innerHTML = ''; doShare(el, st, slot, target, true); };
        out.querySelector('[data-rl-cancel2]').onclick = () => { slot.innerHTML = ''; slot.dataset.open = ''; };
      } else out.innerHTML = `<p class="qq-msg warn">${esc(e.message || 'Could not share.')}</p>`;
    }
  }

  async function confirmShare(el, st, id, yes) {
    try {
      const r = await call(`/shares/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { sent: yes === '1', follow_up_at: tomorrow11(st.me.follow_up_days).getTime() } });
      await reload(el, st, yes === '1' ? `Recorded as sent (confirmed by you).${r.follow_up && r.follow_up.booked ? ` Follow-up call booked for ${when(r.follow_up.at)}.` : r.follow_up && r.follow_up.reason ? ` ${r.follow_up.reason}.` : ''}` : 'Recorded as not sent.');
    } catch (e) { st.say(e.message || 'Could not record it.', 'error'); }
  }

  // =========================================================================================================== admin
  const ADMIN_TABS = [['review', 'Machines & approval'], ['company', 'Company brochure'], ['files', 'Files & versions'], ['monitor', 'Monitoring'], ['settings', 'Permissions'], ['audit', 'Audit history']];
  async function admin(el) {
    if (!el) return;
    const st = { tab: 'review', family: '', status: '', q: '' };
    try { st.me = await call('/me'); } catch (e) { el.innerHTML = `<p class="qq-msg warn">${esc(e.message)}</p>`; return; }
    if (!st.me.can_maintain && !st.me.can_approve) { el.innerHTML = '<p class="qq-empty">Your role cannot manage product resources.</p>'; return; }
    el.innerHTML = `<div class="rla"><div class="rla-head"><h2>Company &amp; Product Resources</h2>
        <p class="qq-hint">${st.me.can_approve ? 'You approve customer-facing content.' : 'You maintain files and data. Customer-facing content is approved by the Super Admin.'}</p></div>
      <div class="rla-tabs" role="tablist">${ADMIN_TABS.filter(([k]) => k !== 'settings' || st.me.can_settings || st.me.can_maintain).map(([k, t]) => `<button type="button" role="tab" data-rla-tab="${k}">${esc(t)}</button>`).join('')}</div>
      <div class="rla-msg" data-rla-msg role="status"></div><div data-rla-body></div></div>`;
    el.querySelectorAll('[data-rla-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.rlaTab; show(el, st); }; });
    show(el, st);
  }
  const say2 = (el, m, tone) => { const b = el.querySelector('[data-rla-msg]'); if (b) { b.className = `rla-msg ${tone || 'ok'}`; b.textContent = m; } };
  async function show(el, st) {
    el.querySelectorAll('[data-rla-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.rlaTab === st.tab)));
    // 21 Dec 2026: each opening gets its own element, so a slow tab that finishes late cannot overwrite the tab opened after it.
    const old = el.querySelector('[data-rla-body]'); const body = document.createElement('div'); body.setAttribute('data-rla-body', ''); body.innerHTML = '<p class="qq-hint">Loading…</p>'; old.replaceWith(body);
    try { await ({ review: tabReview, company: tabCompany, files: tabFiles, monitor: tabMonitor, settings: tabSettings, audit: tabAudit })[st.tab](el, st, body); }
    catch (e) { body.innerHTML = `<p class="qq-msg warn">${esc(e.message || 'Could not load.')}</p>`; }
  }
  const act = async (el, st, fn, okMsg) => { try { const r = await fn(); say2(el, typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok'); show(el, st); return r; } catch (e) { say2(el, e.message || 'Not done.', 'bad'); return null; } };

  async function tabReview(el, st, body) {
    const [fams, list] = await Promise.all([call('/families'), call(`/machines?${new URLSearchParams({ family: st.family, status: st.status, q: st.q })}`)]);
    body.innerHTML = `<div class="rla-bar">
        <select data-f="family"><option value="">All families</option>${fams.families.map((f) => `<option value="${esc(f.family)}"${f.family === st.family ? ' selected' : ''}>${esc(f.family)} — ${f.approved}/${f.machines} approved${f.changed ? `, ${f.changed} changed` : ''}</option>`).join('')}</select>
        <select data-f="status">${[['', 'Any status'], ['needs_review', 'Needs review'], ['approved', 'Approved'], ['changed', 'Changed since approval'], ['withdrawn', 'Withdrawn']].map(([v, t]) => `<option value="${v}"${v === st.status ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <input type="search" data-f="q" placeholder="Search machines" value="${esc(st.q)}"><button type="button" class="btn btn-ghost btn-sm" data-rla-filter>Show</button>
        ${st.me.can_maintain ? '<button type="button" class="btn btn-ghost btn-sm" data-rla-refresh>Refresh product data</button>' : ''}
        ${st.me.can_approve && st.family ? `<button type="button" class="btn btn-primary btn-sm" data-rla-famprev>Review the whole family for approval</button>` : ''}</div>
      <div data-rla-famslot></div>
      <table class="rla-table"><thead><tr><th>Machine</th><th>Family</th><th>Status</th><th>To review</th><th>Held</th><th>AI drafts</th><th></th></tr></thead><tbody>
      ${list.machines.map((m) => `<tr data-id="${m.id}"><td><b>${esc(m.name)}</b>${m.in_source ? '' : ' <span class="rl-chip warn">no longer in source</span>'}</td><td>${esc(m.family)}</td>
        <td>${m.customer_ready ? `<span class="rl-chip ok">Approved v${m.approved_version}</span>` : m.status === 'withdrawn' ? '<span class="rl-chip bad">Withdrawn</span>' : '<span class="rl-chip warn">Needs review</span>'}${m.changed ? ` <span class="rl-chip warn">${m.changed} changed</span>` : ''}</td>
        <td>${m.to_review}</td><td>${m.held}</td><td>${m.ai_drafts}</td><td><button type="button" class="btn btn-ghost btn-sm" data-rla-open="${m.id}">Open</button></td></tr>`).join('') || '<tr><td colspan="7">No machines.</td></tr>'}</tbody></table>
      <div data-rla-detail></div>`;
    body.querySelector('[data-rla-filter]').onclick = () => { st.family = body.querySelector('[data-f="family"]').value; st.status = body.querySelector('[data-f="status"]').value; st.q = body.querySelector('[data-f="q"]').value.trim(); show(el, st); };
    const rf = body.querySelector('[data-rla-refresh]');
    if (rf) rf.onclick = () => act(el, st, () => call('/import', { method: 'POST' }), (r) => `Product data refreshed: ${r.machines_new} new machines, ${r.fields_changed} changed values (waiting for review), ${r.machines_gone} no longer in the source. Approvals and history are kept.`);
    const fp = body.querySelector('[data-rla-famprev]');
    if (fp) fp.onclick = async () => {
      const slot = body.querySelector('[data-rla-famslot]'); slot.innerHTML = '<p class="qq-hint">Working out what would change…</p>';
      const p = await call(`/approval-preview?family=${encodeURIComponent(st.family)}`);
      const n = p.machines.reduce((a, m) => a + m.will_approve.length, 0); const sk = p.machines.reduce((a, m) => a + m.skipped.length, 0);
      slot.innerHTML = `<div class="rla-prev"><p><b>${esc(st.family)}:</b> ${p.machines.length} machines · ${n} values will be approved · ${sk} held / AI-draft values will NOT be approved · ${p.machines.reduce((a, m) => a + m.files_affected, 0)} current files will be remade.</p>
        <details><summary>See every value</summary>${p.machines.map((m) => `<div class="rla-pm"><b>${esc(m.name)}</b>${m.blocked ? ` <span class="rl-chip bad">${esc(m.blocked)}</span>` : ''}<ul>${m.will_approve.map((f) => `<li>${esc(f.label)}: ${f.change === 'remove' ? '<i>removed</i>' : esc(f.new)}${f.old ? ` <small>(was: ${esc(f.old)})</small>` : ''}</li>`).join('')}${m.skipped.map((f) => `<li class="rla-skip">${esc(f.label)} — not approved: ${esc(f.reason || f.status)}</li>`).join('')}</ul></div>`).join('')}</details>
        <label>Note <input type="text" data-rla-note placeholder="e.g. checked with the product team"></label>
        <button type="button" class="btn btn-primary btn-sm" data-rla-famok>Approve ${n} values</button> <button type="button" class="btn btn-ghost btn-sm" data-rla-famno>Cancel</button></div>`;
      slot.querySelector('[data-rla-famno]').onclick = () => { slot.innerHTML = ''; };
      slot.querySelector('[data-rla-famok]').onclick = () => act(el, st, () => call('/families/approve', { method: 'POST', body: { family: st.family, note: slot.querySelector('[data-rla-note]').value } }), (r) => `${r.approved} machines approved (${r.fields_approved} values). ${r.blocked.length ? `${r.blocked.length} could not be approved.` : ''}`);
    };
    body.querySelectorAll('[data-rla-open]').forEach((b) => { b.onclick = () => openMachine(el, st, body.querySelector('[data-rla-detail]'), Number(b.dataset.rlaOpen)); });
  }

  const STATUS_CHIP = { needs_review: ['warn', 'Needs review'], approved: ['ok', 'Approved'], held: ['bad', 'Held'], ai_draft: ['bad', 'AI draft — internal'], changed: ['warn', 'Changed — review'], removed: ['warn', 'Removed in source — review'] };
  async function openMachine(el, st, slot, id) {
    const m = await call(`/machines/${id}`);
    const val = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? `${x.question || ''} ${x.answer || ''}` : x)).join(', ') : String(v == null ? '' : v));
    slot.innerHTML = `<div class="rla-detail" tabindex="-1"><h3>${esc(m.name)} <small>${esc(m.family)}</small></h3>
      <p>${m.customer_ready ? `<span class="rl-chip ok">Approved v${m.approved_version}</span>` : '<span class="rl-chip warn">Not approved</span>'}
        <a class="btn btn-ghost btn-sm" href="/api/resources/machines/${id}/brochure?preview=1" target="_blank" rel="noopener">Preview brochure</a>
        ${st.me.can_approve ? `<button type="button" class="btn btn-primary btn-sm" data-m-approve>Approve all reviewable values</button>
        ${m.status === 'withdrawn' ? '<button type="button" class="btn btn-ghost btn-sm" data-m-restore>Restore</button>' : '<button type="button" class="btn btn-ghost btn-sm" data-m-withdraw>Withdraw</button>'}` : ''}</p>
      <table class="rla-table"><thead><tr><th>Field</th><th>Value (latest)</th><th>In use for customers</th><th>Status</th>${st.me.can_approve ? '<th></th>' : ''}</tr></thead><tbody>
      ${m.fields.map((f) => { const c = STATUS_CHIP[f.status] || ['', f.status]; const v = val(f.value);
        return `<tr><td>${esc(f.label)}<br><small>${esc(f.source)}</small></td><td class="rla-val">${f.kind === 'image' ? `<a href="${esc(https(f.value))}" target="_blank" rel="noopener">photo link</a>` : f.kind === 'video' ? `<a href="${esc(f.value)}" target="_blank" rel="noopener">video link</a>` : esc(v.slice(0, 300))}${v.length > 300 ? '…' : ''}</td>
          <td class="rla-val">${f.approved_value == null ? '—' : f.kind === 'image' || f.kind === 'video' ? 'yes' : `${esc(val(f.approved_value).slice(0, 120))}${val(f.approved_value).length > 120 ? '…' : ''}`}</td>
          <td><span class="rl-chip ${c[0]}">${esc(c[1])}</span>${f.held_reason ? `<br><small>${esc(f.held_reason)}</small>` : ''}</td>
          ${st.me.can_approve ? `<td class="rla-fa" data-key="${esc(f.key)}">${['needs_review', 'changed', 'removed', 'held'].includes(f.status) ? '<button type="button" class="qq-link" data-fa="approve">Approve</button>' : ''}
            ${f.status !== 'held' && f.status !== 'ai_draft' ? '<button type="button" class="qq-link" data-fa="hold">Hold</button>' : ''}${f.kind !== 'image' && f.kind !== 'video' ? '<button type="button" class="qq-link" data-fa="edit">Correct</button>' : ''}</td>` : ''}</tr>`; }).join('')}</tbody></table>
      <h4>Versions</h4>${(m.versions || []).length ? `<ul>${m.versions.map((v) => `<li>v${v.version} · ${esc(when(v.approved_at))} · ${esc(v.approved_by_name || '')}${v.note ? ` · ${esc(v.note)}` : ''}</li>`).join('')}</ul>` : '<p class="qq-empty">Not approved yet.</p>'}</div>`;
    const reopen = (msg) => { say2(el, msg, 'ok'); openMachine(el, st, slot, id); };
    const err = (e) => say2(el, e.message || 'Not done.', 'bad');
    const ap = slot.querySelector('[data-m-approve]');
    if (ap) ap.onclick = async () => { try { const r = await call(`/machines/${id}/approve`, { method: 'POST', body: { note: prompt('Note for the approval (optional)') || '' } }); reopen(`Approved: version ${r.version} (${r.approved} values; ${r.skipped} held / AI-draft values not approved).`); } catch (e) { err(e); } };
    const wd = slot.querySelector('[data-m-withdraw]');
    if (wd) wd.onclick = async () => { const why = prompt('Why is this machine withdrawn? (required)'); if (!why) return; try { await call(`/machines/${id}/withdraw`, { method: 'POST', body: { reason: why } }); reopen('Withdrawn. Its files can no longer be shared.'); } catch (e) { err(e); } };
    const rs = slot.querySelector('[data-m-restore]');
    if (rs) rs.onclick = async () => { try { await call(`/machines/${id}/restore`, { method: 'POST' }); reopen('Restored.'); } catch (e) { err(e); } };
    slot.querySelectorAll('.rla-fa [data-fa]').forEach((b) => { b.onclick = async () => {
      const key = b.closest('[data-key]').dataset.key; const k = encodeURIComponent(key);
      try {
        if (b.dataset.fa === 'approve') { const note = prompt('Reason / note (required for a held value)') || ''; await call(`/machines/${id}/fields/${k}/approve`, { method: 'POST', body: { note } }); reopen('Value approved.'); }
        else if (b.dataset.fa === 'hold') { const reason = prompt('Why is this value held?'); if (!reason) return; await call(`/machines/${id}/fields/${k}/hold`, { method: 'POST', body: { reason } }); reopen('Value held: it is no longer shown to customers.'); }
        else { const f = m.fields.find((x) => x.key === key); const v = prompt('Correct value (one item per line for lists)', val(f.value)); if (v == null) return; await call(`/machines/${id}/fields/${k}`, { method: 'PUT', body: { value: v } }); reopen('Correction saved. Approve it to publish.'); }
      } catch (e) { err(e); }
    }; });
    slot.scrollIntoView({ block: 'start' });
  }

  async function tabCompany(el, st, body) {
    const c = await call('/company-brochure');
    body.innerHTML = `<div class="rla-card"><h3>Current company brochure</h3>
      <p>${c.current.is_demo ? '<span class="rl-chip warn">DEMO — not approved, preview only</span>' : `<span class="rl-chip ok">${esc(c.current.title)}</span> approved ${esc(when(c.current.approved_at))}`}
        <a class="btn btn-ghost btn-sm" href="${esc(c.current.preview_url)}" target="_blank" rel="noopener">Preview</a></p>
      <form data-rla-up class="rla-up"><h4>Upload a new version (PDF, up to 20 MB)</h4><input type="file" accept="application/pdf,.pdf" required aria-label="Company brochure PDF">
        <input type="text" name="note" placeholder="Note (e.g. 2027 edition from marketing)">
        ${st.me.can_approve ? '<label><input type="checkbox" name="approve_now" value="1"> Approve and publish now</label>' : '<small class="qq-hint">It waits for the Super Admin\'s approval before Sales Engineers can share it.</small>'}
        <button type="submit" class="btn btn-primary btn-sm">Upload</button></form></div>
      ${c.pending.length ? `<div class="rla-card"><h3>Waiting for approval</h3>${c.pending.map((f) => `<div class="rl-row"><b>${esc(f.title)}</b> ${esc(f.note || '')} <a class="btn btn-ghost btn-sm" href="${esc(f.preview_url)}" target="_blank" rel="noopener">Preview</a>
        ${st.me.can_approve ? `<button type="button" class="btn btn-primary btn-sm" data-fapprove="${esc(f.id)}">Approve &amp; publish</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-fwithdraw="${esc(f.id)}">Withdraw</button></div>`).join('')}</div>` : ''}
      <div class="rla-card"><h3>Version history</h3><table class="rla-table"><thead><tr><th>Version</th><th>Status</th><th>Uploaded</th><th>Approved</th><th></th></tr></thead><tbody>
      ${c.history.map((f) => `<tr><td>${esc(f.title)}</td><td>${esc(fileStatus(f.status))}</td><td>${esc(when(f.created_at))} ${esc(f.by_name || '')}</td><td>${esc(when(f.approved_at))}</td><td><a href="${esc(f.preview_url)}" target="_blank" rel="noopener">Preview</a>
        ${st.me.can_approve && f.status === 'replaced' ? ` <button type="button" class="qq-link" data-fapprove="${esc(f.id)}">Restore this version</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    const form = body.querySelector('[data-rla-up]');
    form.onsubmit = async (e) => {
      e.preventDefault(); const file = form.querySelector('input[type=file]').files[0]; if (!file) return;
      const fd = new FormData(); fd.append('file', file); fd.append('note', form.note.value); if (form.approve_now && form.approve_now.checked) fd.append('approve_now', '1');
      await act(el, st, () => call('/company-brochure', { method: 'POST', body: fd }), (r) => (r.file.status === 'current' ? 'Uploaded and published.' : 'Uploaded. It waits for the Super Admin\'s approval.'));
    };
    body.querySelectorAll('[data-fapprove]').forEach((b) => { b.onclick = () => act(el, st, () => call(`/files/${encodeURIComponent(b.dataset.fapprove)}/approve`, { method: 'POST', body: {} }), 'Published: Sales Engineers now share this version.'); });
    body.querySelectorAll('[data-fwithdraw]').forEach((b) => { b.onclick = () => { const why = prompt('Why is it withdrawn?'); if (why) act(el, st, () => call(`/files/${encodeURIComponent(b.dataset.fwithdraw)}/withdraw`, { method: 'POST', body: { reason: why } }), 'Withdrawn.'); }; });
  }

  async function tabFiles(el, st, body) {
    const r = await call('/files');
    body.innerHTML = `<p class="qq-hint">Every generated or uploaded file is kept. A new approval makes a new file and marks the old one outdated; what a customer already received never changes.</p>
      <table class="rla-table"><thead><tr><th>File</th><th>Kind</th><th>Version</th><th>Status</th><th>Made</th><th></th></tr></thead><tbody>
      ${r.files.map((f) => `<tr><td>${esc(f.id)} · ${esc(f.title)}</td><td>${esc(f.kind.replace(/_/g, ' '))}</td><td>${esc(f.version_label || '')}</td><td>${esc(fileStatus(f.status))}</td><td>${esc(when(f.created_at))}</td>
        <td><a href="${esc(f.preview_url)}" target="_blank" rel="noopener">Preview</a>${st.me.can_maintain && f.kind !== 'company_brochure' ? ` <button type="button" class="qq-link" data-regen="${esc(f.id)}">Regenerate</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No files yet.</td></tr>'}</tbody></table>`;
    body.querySelectorAll('[data-regen]').forEach((b) => { b.onclick = () => act(el, st, () => call(`/files/${encodeURIComponent(b.dataset.regen)}/regenerate`, { method: 'POST' }), (x) => `Regenerated: ${x.file.id}.`); });
  }

  async function tabMonitor(el, st, body) {
    const m = await call('/monitor'); const c = m.counts;
    const tile = (n, t, tone) => `<div class="rla-tile ${tone || ''}"><b>${n}</b><span>${esc(t)}</span></div>`;
    body.innerHTML = `<div class="rla-tiles">${tile(c.machines, 'machines')}${tile(c.approved, 'approved', 'ok')}${tile(c.to_review, 'need review', c.to_review ? 'warn' : '')}${tile(c.with_changes, 'changed since approval', c.with_changes ? 'warn' : '')}
        ${tile(c.held_fields, 'held values')}${tile(c.ai_drafts, 'AI drafts (internal)')}${tile(c.without_photo, 'without a photo')}${tile(c.files_outdated, 'outdated files')}${tile(c.shares_7d, 'shares in 7 days')}${tile(c.shares_failed_7d, 'failed / not sent in 7 days', c.shares_failed_7d ? 'bad' : '')}</div>
      <h4>Technical failures</h4>${m.failures.filter((f) => f.consecutive_failures > 0).length ? `<ul>${m.failures.filter((f) => f.consecutive_failures > 0).map((f) => `<li><b>${esc(f.source)}</b>: ${f.consecutive_failures} in a row — ${esc(f.last_error || '')}</li>`).join('')}</ul>` : '<p class="qq-empty">No open failure.</p>'}
      <h4>Product data refreshes</h4><table class="rla-table"><thead><tr><th>When</th><th>By</th><th>Result</th><th>New</th><th>Changed values</th><th>Gone</th></tr></thead><tbody>
      ${m.imports.map((i) => `<tr><td>${esc(when(i.started_at))}</td><td>${esc(i.run_by_name || '')}</td><td>${esc(i.status)}${i.error ? ` — ${esc(i.error)}` : ''}</td><td>${i.machines_new}</td><td>${i.fields_changed}</td><td>${i.machines_gone}</td></tr>`).join('')}</tbody></table>
      <h4>Photo links that failed</h4>${m.photo_failures.length ? `<ul>${m.photo_failures.map((p) => `<li>${esc(p.url)} · ${esc(when(p.created_at))}</li>`).join('')}</ul>` : '<p class="qq-empty">None.</p>'}
      <h4>Shares that were not sent</h4>${m.failed_shares.length ? `<ul>${m.failed_shares.map((s) => `<li>${esc(s.lead_id)} · ${esc(s.channel)} · ${esc(s.status_label)} · ${esc(when(s.created_at))} · ${esc(s.by_name || '')}${s.error ? ` — ${esc(s.error)}` : ''}</li>`).join('')}</ul>` : '<p class="qq-empty">None.</p>'}`;
  }

  const TIERS = [['sales_engineer', 'Sales Engineer'], ['inside_sales', 'Inside Sales'], ['state_head', 'State Head'], ['branch_head', 'Branch Head'], ['sales_manager', 'Sales Manager'], ['marketing_manager', 'Marketing'], ['dealer', 'Dealer']];
  async function tabSettings(el, st, body) {
    const s = await call('/settings'); const edit = st.me.can_settings;
    const boxes = (key, list) => list.map(([t, l]) => `<label><input type="checkbox" data-set="${key}" value="${t}"${(s[key] || []).includes(t) ? ' checked' : ''}${edit ? '' : ' disabled'}> ${esc(l)}</label>`).join(' ');
    body.innerHTML = `<div class="rla-card"><p class="qq-hint">${edit ? 'Only the Super Admin changes these.' : 'Read only: only the Super Admin changes resource permissions.'} The Super Admin can always do everything. IT can never approve customer-facing content.</p>
      <h4>Who can preview and share with customers</h4>${boxes('use_tiers', TIERS)}
      <h4>Who approves customer-facing content (besides the Super Admin)</h4>${boxes('approver_tiers', TIERS.filter(([t]) => !['dealer', 'sales_engineer'].includes(t)))}
      <h4>Who sees selling prices in catalogues</h4>${boxes('price_visible_tiers', TIERS)}
      <h4>Rules</h4><label>Warn before sending the same resource again within <input type="number" min="0" max="90" data-num="repeat_warn_days" value="${s.repeat_warn_days}"${edit ? '' : ' disabled'}> days</label>
      <label>Default follow-up after a share: <input type="number" min="0" max="30" data-num="follow_up_days" value="${s.follow_up_days}"${edit ? '' : ' disabled'}> days (0 = none)</label>
      ${edit ? '<div class="qq-actions"><button type="button" class="btn btn-primary btn-sm" data-save>Save</button></div>' : ''}</div>`;
    const sv = body.querySelector('[data-save]');
    if (sv) sv.onclick = () => {
      const out = { use_tiers: [], approver_tiers: [], price_visible_tiers: [] };
      body.querySelectorAll('[data-set]:checked').forEach((c) => out[c.dataset.set].push(c.value));
      body.querySelectorAll('[data-num]').forEach((n) => { out[n.dataset.num] = Number(n.value); });
      act(el, st, () => call('/settings', { method: 'PUT', body: out }), 'Saved. The change is in the audit history.');
    };
  }

  async function tabAudit(el, st, body) {
    const r = await call('/audit');
    const detail = (d) => (d && typeof d === 'object' ? Object.entries(d).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 160) : String(v).slice(0, 160)}`).join(' · ') : String(d || ''));
    body.innerHTML = `<table class="rla-table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Item</th><th>Details (old → new)</th></tr></thead><tbody>
      ${r.entries.map((a) => `<tr><td>${esc(when(a.created_at))}</td><td>${esc(a.by_name || 'System')}</td><td>${esc(a.action.replace(/^resource_/, '').replace(/_/g, ' '))}</td><td>${esc(a.entity_type.replace(/^resource_/, ''))} ${esc(a.entity_id)}</td><td class="rla-val">${esc(detail(a.details))}</td></tr>`).join('') || '<tr><td colspan="5">Nothing yet.</td></tr>'}</tbody></table>`;
  }

  window.tpResources = { mount, admin };
})();
