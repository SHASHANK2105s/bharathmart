/* IT Administrator: Inside Sales technical screens (23 Dec 2026, Inside Sales Batch D, DEF-IS-25 / DEF-IS-26).
 * Integrations (six statuses), Failed captures (technical retry, no customer details), Location master (PIN lookup,
 * rows staged for the Super Admin's approval), Notification delivery health and Backups (real check results,
 * Back up now, second-copy check). Loaded after it-admin.js, which calls window.itIs.<screen>(container).
 * IT takes no business decision here: credentials and on/off switches of sources are the Super Admin's. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (t) => (t ? new Date(Number(t) + 19800000).toISOString().slice(0, 16).replace('T', ' ') + ' IST' : '—');
  const kb = (b) => (b == null || b < 0 ? '—' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const TONE = { verified: 'badge-success', configured_unverified: 'badge-primary', not_configured: 'badge-slate', not_implemented: 'badge-slate', disabled: 'badge-warning', failed: 'badge-danger',
    passed: 'badge-success', not_checked: 'badge-slate', present: 'badge-primary', not_set: 'badge-warning', empty: 'badge-slate', missing: 'badge-danger', behind: 'badge-danger', mismatch: 'badge-danger' };
  const badge = (state, label) => `<span class="it-admin-badge ${TONE[state] || 'badge-slate'}">${esc(label)}</span>`;
  async function call(path, opts = {}) {
    const res = await fetch(`/api${path}`, { method: opts.method || 'GET', credentials: 'same-origin', headers: opts.body ? { 'Content-Type': 'application/json' } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = null; try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok && !opts.allowError) throw new Error((data && data.error) || `HTTP ${res.status}`);
    return { ok: res.ok, status: res.status, data: data || {} };
  }
  const card = (title, body, id) => `<div class="it-admin-card"${id ? ` id="${id}"` : ''}><div class="it-admin-card-head"><h2>${title}</h2></div><div class="it-admin-card-body">${body}</div></div>`;
  const table = (heads, rows, empty) => `<div class="it-table-wrap"><table class="it-table"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${heads.length}" style="text-align:center;padding:18px;color:#64748b">${esc(empty || 'Nothing to show.')}</td></tr>`}</tbody></table></div>`;
  const note = (t) => `<p class="itis-note" style="font-size:12.5px;color:#475569;margin:0 0 12px">${esc(t)}</p>`;
  const msg = (box, text, bad) => { const m = box.querySelector('[data-itis-msg]'); if (m) { m.textContent = text; m.style.color = bad ? '#b91c1c' : '#15803d'; m.hidden = false; } };
  const fail = (box, e) => { box.innerHTML = `<div class="it-state-box"><p>${esc(e.message || e)}</p></div>`; };

  /* ------------------------------------------------------------------ integrations */
  async function integrations(box) {
    try {
      const { data } = await call('/it-admin/integrations');
      const items = data.integrations || [];
      const count = (s) => items.filter((i) => i.status === s).length;
      box.innerHTML = card('Integrations: connection status', `${note('Verified working = a real delivery through the connection in the last 30 days with the current settings. Configured but not verified = the settings are present but nothing has come through yet. Enquiries typed in with a source name are never counted as proof. Values of keys and passwords are never shown, only which setting is missing.')}
        <p style="font-size:13px;margin:0 0 10px"><b>${count('verified')}</b> verified · <b>${count('failed')}</b> failed · <b>${count('configured_unverified')}</b> not verified · <b>${count('not_configured')}</b> not configured · <b>${count('disabled')}</b> disabled · <b>${count('not_implemented')}</b> not implemented</p>
        ${table(['Connection', 'Status', 'What we know', 'Last successful delivery', 'Last failure', 'Open failed captures'], items.map((i) => `<tr data-itis-int="${esc(i.key)}"><td><b>${esc(i.name)}</b>${i.signature_check ? `<div style="font-size:11px;color:#64748b">Signature check: ${esc(i.signature_check)}</div>` : ''}</td>
          <td>${badge(i.status, i.status_label)}</td><td style="font-size:12px">${esc(i.detail)}${i.how_to_verify && i.status === 'configured_unverified' ? '' : ''}</td><td>${esc(when(i.last_success_at))}</td>
          <td>${i.last_failure_at ? `${esc(when(i.last_failure_at))}<div style="font-size:11px;color:#64748b">${esc(i.last_failure_reason || '')}</div>` : '—'}</td><td>${i.open_failures || 0}</td></tr>`))}
        <p style="font-size:12px;color:#64748b;margin-top:10px">Switching a source on or off is a Super Admin decision (Control Centre &gt; Integrations).</p>`);
    } catch (e) { fail(box, e); }
  }

  /* ------------------------------------------------------------------ failed captures */
  async function captures(box, status) {
    const st = status || box.dataset.itisStatus || 'open'; box.dataset.itisStatus = st;
    try {
      const { data } = await call(`/it-admin/inside-sales/failed-captures?status=${encodeURIComponent(st)}`);
      const by = Object.entries(data.counts.by_source || {}).map(([k, n]) => `${esc(k)}: ${n}`).join(' · ') || 'none';
      box.innerHTML = card('Failed captures (technical)', `${note(data.note)}
        <p style="font-size:13px;margin:0 0 8px"><b>${data.counts.open}</b> open (${by}) · <b>${data.counts.retrying}</b> retrying · <b>${data.counts.resolved_7d}</b> recovered in the last 7 days</p>
        <div style="display:flex;gap:6px;margin-bottom:10px">${[['open', 'Open'], ['resolved', 'Recovered'], ['dismissed', 'Dismissed'], ['all', 'All']].map(([k, l]) => `<button type="button" class="btn btn-sm ${k === st ? 'btn-primary' : 'btn-ghost'}" data-itis-cap-status="${k}">${l}</button>`).join('')}</div>
        <p data-itis-msg hidden style="font-size:13px;font-weight:600"></p>
        ${table(['#', 'Source', 'Received', 'Reason', 'Attempts', 'State given', 'Status', ''], data.items.map((r) => `<tr data-itis-cap="${r.id}"><td>${r.id}</td><td>${esc(r.source)}${r.external_lead_id ? `<div style="font-size:11px;color:#64748b">id ${esc(r.external_lead_id)}</div>` : ''}</td>
          <td>${esc(when(r.created_at))}</td><td style="font-size:12px">${esc(r.failure_reason)}${r.waiting_for ? `<div style="font-size:11px;color:#64748b">${esc(r.waiting_for)}</div>` : ''}</td><td>${r.attempts}</td><td>${esc(r.state_given || '—')}</td>
          <td>${esc(r.status)}</td><td>${['pending', 'failed'].includes(r.status) ? `<button type="button" class="btn btn-ghost btn-xs" data-itis-retry="${r.id}">Retry</button>` : ''}</td></tr>`), 'No failed captures in this list.')}`);
      box.querySelectorAll('[data-itis-cap-status]').forEach((b) => b.addEventListener('click', () => captures(box, b.dataset.itisCapStatus)));
      box.querySelectorAll('[data-itis-retry]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        const r = await call(`/it-admin/inside-sales/failed-captures/${b.dataset.itisRetry}/retry`, { method: 'POST', body: {}, allowError: true }).catch((e) => ({ ok: false, data: { error: e.message } }));
        await captures(box, st);
        msg(box, r.ok && r.data.resolved ? `Capture ${b.dataset.itisRetry} recovered${r.data.duplicate ? ' (it matched an enquiry already recorded)' : ''}.` : `Capture ${b.dataset.itisRetry} still fails: ${r.data.error || 'unknown reason'}. Inside Sales can correct the details.`, !(r.ok && r.data.resolved));
      }));
    } catch (e) { fail(box, e); }
  }

  /* ------------------------------------------------------------------ location master */
  async function locations(box, search) {
    const q = search != null ? search : (box.dataset.itisSearch || ''); box.dataset.itisSearch = q;
    try {
      const { data } = await call(`/it-admin/inside-sales/locations?search=${encodeURIComponent(q)}`);
      const t = data.totals;
      box.innerHTML = card('Location master and PIN codes', `${note(data.note)}
        <p style="font-size:13px;margin:0 0 10px"><b>${t.cities}</b> verified cities in <b>${t.states}</b> states · <b>${t.pins}</b> PIN codes · <b>${t.aliases}</b> spelling variations · <b>${t.pending_review}</b> waiting for the Super Admin · <b>${t.enquiries_waiting_location_check}</b> enquiries waiting for a location check</p>
        <form data-itis-loc-search style="display:flex;gap:8px;margin-bottom:10px"><input name="q" value="${esc(q)}" placeholder="PIN code (6 digits) or city name" style="flex:1;max-width:320px" aria-label="Search PIN or city"><button class="btn btn-ghost btn-sm">Look up</button></form>
        ${q ? table(['Matched by', 'State', 'District', 'City', 'PIN codes / PIN'], data.found.map((r) => `<tr><td>${esc(r.matched)}</td><td>${esc(r.state)}</td><td>${esc(r.district || '—')}</td><td>${esc(r.city)}</td><td>${esc(r.pincode || r.pins)}</td></tr>`), 'Not in the verified list.') : ''}`)
      + card('Add or correct a city / PIN codes', `<form data-itis-loc-add style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;align-items:end">
          <label style="font-size:12px">State<select name="state" required>${data.states.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
          <label style="font-size:12px">City<input name="city" required minlength="2" maxlength="80"></label>
          <label style="font-size:12px">District (optional)<input name="district" maxlength="80"></label>
          <label style="font-size:12px">PIN codes (comma separated)<input name="pins" placeholder="560001, 560002"></label>
          <label style="font-size:12px">Spelling variations (optional)<input name="aliases" placeholder="Bangalore"></label>
          <label style="font-size:12px">Source of the data<input name="source" required minlength="4" maxlength="240" placeholder="India Post PIN directory"></label>
          <label style="font-size:12px">Source date<input type="date" name="date" required></label>
          <div><button class="btn btn-primary btn-sm">Send for approval</button></div></form>
        <p data-itis-msg hidden style="font-size:13px;font-weight:600;margin-top:8px"></p>`)
      + card('Location updates and their review', table(['Sent', 'State / city', 'PIN codes', 'Source', 'Status', 'Review'], data.queue.map((r) => `<tr><td>${esc(when(r.imported_at))}<div style="font-size:11px;color:#64748b">${esc(r.imported_by || '')}</div></td><td>${esc(r.state)} / ${esc(r.city)}</td><td>${esc((r.pincodes || []).join(', ') || '—')}</td><td style="font-size:12px">${esc(r.source)} (${esc(r.last_updated)})</td><td>${badge(r.status === 'approved' ? 'passed' : r.status === 'rejected' ? 'failed' : 'not_checked', r.status === 'pending' ? 'Waiting for the Super Admin' : r.status)}</td><td style="font-size:12px">${esc(r.review_reason || '—')}</td></tr>`), 'No location updates yet.'));
      box.querySelector('[data-itis-loc-search]').addEventListener('submit', (e) => { e.preventDefault(); locations(box, e.currentTarget.elements.q.value.trim()); });
      box.querySelector('[data-itis-loc-add]').addEventListener('submit', async (e) => {
        e.preventDefault(); const f = e.currentTarget.elements; const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
        const r = await call('/it-admin/inside-sales/locations', { method: 'POST', allowError: true, body: { entries: [{ state: f.state.value, city: f.city.value.trim(), district: f.district.value.trim() || null, pincodes: list(f.pins.value), aliases: list(f.aliases.value), source: f.source.value.trim(), last_updated: f.date.value }] } }).catch((er) => ({ ok: false, data: { error: er.message } }));
        if (r.ok) { await locations(box, q); msg(box, r.data.message || 'Saved for approval.'); } else msg(box, `Not saved: ${r.data.error}`, true);
      });
    } catch (e) { fail(box, e); }
  }

  /* ------------------------------------------------------------------ notification delivery */
  async function notifications(box) {
    try {
      const { data } = await call('/it-admin/inside-sales/notifications');
      const out = data.outbound_7d || [];
      box.innerHTML = card('Notification delivery health', `${note(data.note)}
        ${table(['Channel', 'Status', 'What we know', 'Last success', 'Last failure'], data.channels.map((c) => `<tr><td><b>${esc(c.label)}</b></td><td>${badge(c.status, c.status_label)}</td><td style="font-size:12px">${esc(c.detail)}</td><td>${esc(when(c.last_success_at))}</td><td>${c.last_failure_at ? `${esc(when(c.last_failure_at))}<div style="font-size:11px;color:#64748b">${esc(c.last_failure_reason || '')}</div>` : '—'}</td></tr>`))}
        <p style="font-size:13px;margin:12px 0 6px">Bell notices in the last 24 h: <b>${data.bell_notices_24h}</b> · exception notices not delivered (7 days): <b>${data.escalation_not_sent_7d}</b> · first-contact notices failed: <b>${data.first_contact_failed.length}</b> · messages only written to the log (7 days): <b>${data.log_only_7d}</b></p>
        ${table(['Channel', 'Status', 'Messages (7 days)'], out.map((r) => `<tr><td>${esc(r.channel)}</td><td>${esc(r.status)}</td><td>${r.n}</td></tr>`), 'No outgoing e-mail or WhatsApp in the last 7 days.')}`)
      + card('Failed first-contact notices', `${table(['When', 'Enquiry', 'Notice', 'To', 'Reason', 'Retries'], data.first_contact_failed.map((e) => `<tr><td>${esc(when(e.created_at))}</td><td>${esc(e.lead_id)}</td><td>${esc(e.event_type)}</td><td>${esc(e.recipient || '—')}</td><td style="font-size:12px">${esc(e.failure_detail || '')}</td><td>${e.retry_count}</td></tr>`), 'None.')}
        <p style="font-size:12px;color:#64748b;margin-top:8px">Retry them from Automation by panel &gt; Inside Sales &gt; Retry failed notices.</p>`)
      + card('Outgoing messages that failed (7 days)', table(['When', 'Channel', 'Template', 'Status', 'Reason'], data.outbound_failed.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.channel)}</td><td>${esc(r.template)}</td><td>${esc(r.status)}</td><td style="font-size:12px">${esc(r.error || '')}</td></tr>`), 'None.'));
    } catch (e) { fail(box, e); }
  }

  /* ------------------------------------------------------------------ backups */
  async function backups(box) {
    try {
      const { data } = await call('/it-admin/backups');
      const m = data.mirror || {};
      box.innerHTML = card('Database backups', `${note('Every line shows a real check: the copy is opened read-only, SQLite\'s integrity check runs and its tables are compared with the live database. A copy that was never checked says so. Restoring a backup is not done from this screen.')}
        <p style="font-size:13px;margin:0 0 6px">Automatic daily backup on this server: <b>${data.automatic ? 'On' : 'Off'}</b>${data.failing ? ` · <span style="color:#b91c1c"><b>Failing</b> (${data.failing.count} in a row): ${esc(data.failing.error)}</span>` : ''}</p>
        <p style="font-size:13px;margin:0 0 6px">Second copy (BACKUP_MIRROR_DIR): ${badge(m.state, m.label)} <span style="font-size:12px;color:#64748b">${esc(m.detail || '')}</span></p>
        ${data.offsite ? `<p style="font-size:13px;margin:0 0 6px">Encrypted off-site copy: <b>${data.offsite.configured ? 'Set' : 'Not set'}</b>${data.offsite.restore_test ? ` · last restore test ${data.offsite.restore_test.ok ? `passed ${esc(when(data.offsite.restore_test.at))}` : `<span style="color:#b91c1c">failed: ${esc(data.offsite.restore_test.error || '')}</span>`}` : ' · restore test not run yet'}</p>` : ''}
        <div style="margin:10px 0"><button type="button" class="btn btn-primary btn-sm" data-itis-backup-run ${data.running ? 'disabled' : ''}>Back up now</button> <span data-itis-msg hidden style="font-size:13px;font-weight:600"></span></div>
        ${table(['Copy', 'Size', 'Made', 'Check result', ''], data.files.map((f) => `<tr data-itis-file="${esc(f.file)}"><td style="font-family:monospace;font-size:12px">${esc(f.file)}</td><td>${esc(kb(f.bytes))}</td><td>${esc(when(f.created_at))}</td>
          <td>${badge(f.verification.state, f.verification.label)}<div style="font-size:11px;color:#64748b">${esc(f.verification.detail || '')}${f.verification.checked_at ? ` · ${esc(when(f.verification.checked_at))}` : ''}</div></td>
          <td>${f.bad ? '' : `<button type="button" class="btn btn-ghost btn-xs" data-itis-verify="${esc(f.file)}">Check this copy</button>`}</td></tr>`), 'No backup copy in the backup folder.')}`)
      + card('Recent backup runs', table(['When', 'Copy', 'How', 'Result'], (data.recent_runs || []).map((r) => `<tr><td>${esc(when(r.checked_at))}</td><td style="font-family:monospace;font-size:12px">${esc(r.file)}</td><td>${esc(r.trigger === 'manual' ? 'Back up now' : 'Scheduled')}</td><td>${r.ok ? badge('passed', 'Succeeded') : `${badge('failed', 'Failed')}<div style="font-size:11px;color:#64748b">${esc(r.detail || '')}</div>`}</td></tr>`), 'No run recorded yet.'));
      box.querySelector('[data-itis-backup-run]').addEventListener('click', async (e) => {
        e.currentTarget.disabled = true; msg(box, 'Backing up… this can take a minute.');
        const r = await call('/it-admin/backups/run', { method: 'POST', body: {}, allowError: true }).catch((er) => ({ ok: false, data: { error: er.message } }));
        await backups(box);
        msg(box, r.ok && r.data.ok ? `Backup ${r.data.file} made and checked (${r.data.tables} tables)${r.data.mirrored ? ', second copy made' : ''}.` : `Backup failed: ${r.data.error || 'unknown reason'}`, !(r.ok && r.data.ok));
      });
      box.querySelectorAll('[data-itis-verify]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        const r = await call('/it-admin/backups/verify', { method: 'POST', body: { file: b.dataset.itisVerify }, allowError: true }).catch((er) => ({ ok: false, data: { error: er.message } }));
        await backups(box);
        msg(box, r.ok ? (r.data.local && r.data.local.ok ? `${b.dataset.itisVerify}: check passed (${r.data.local.tables} tables)${r.data.mirror ? `; second copy ${r.data.mirror.ok ? 'passed' : 'FAILED'}` : ''}.` : `${b.dataset.itisVerify}: check FAILED: ${(r.data.local || {}).error || ''}`) : `Not checked: ${r.data.error}`, !(r.ok && r.data.local && r.data.local.ok));
      }));
    } catch (e) { fail(box, e); }
  }

  window.itIs = { integrations, captures, locations, notifications, backups };
})();
