/* Super Admin → Setup → Maintenance (17 Nov 2026). Data: /api/maintenance (routes/maintenance.js).
 *   Status strip   database, last backup, background jobs, storage, connections, app - each green / amber / red
 *   Backups        take one now; every backup can be checked (opens read-only, complete?) and downloaded
 *   Data health    checks with a count and why it matters; safe fixes ask for confirmation first; others open the list
 *   Jobs           last run and status of each background job; "Run now" for the safe ones
 *   Accounts       sign everyone else out; links to security settings, users and the audit log
 * The IT console (technical detail) stays one click away. Loaded after app.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const bytes = (b) => { const v = Number(b) || 0; if (v >= 1073741824) return `${(v / 1073741824).toFixed(1)} GB`; if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`; if (v >= 1024) return `${Math.round(v / 1024)} KB`; return `${v} B`; };
  const when = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
  const ago = (h) => (h == null ? 'never' : h < 1 ? 'less than an hour ago' : h < 48 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} days ago`);
  const uptime = (s) => { const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const mi = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${mi}m` : `${mi}m`; };
  const note = (m, k) => { if (typeof toast === 'function') toast(m, k || 'ok'); };
  const go = (view) => { const b = document.querySelector(`#shdNav [data-shd-view="${view}"]`) || document.querySelector(`.nav-item[data-view="${view}"]`); if (b) b.click(); };
  const st = { status: null, backups: [], checks: [], jobs: [], confirm: null, busy: {}, results: {}, error: '' };

  function tile(label, value, sub, verdict) {
    return `<div class="mt-tile v-${verdict || 'info'}"><span class="l">${esc(label)}</span><span class="v">${value}</span><span class="s">${sub}</span></div>`;
  }
  function confirmRow(key, text, yes) {
    return st.confirm === key ? `<div class="mt-confirm" role="alertdialog" aria-label="Confirm"><span>${text}</span><button type="button" class="btn btn-primary btn-sm" data-yes="${esc(key)}">${esc(yes)}</button><button type="button" class="btn btn-ghost btn-sm" data-no="1">Cancel</button></div>` : '';
  }

  function render() {
    const root = $('maintRoot'); if (!root) return;
    const s = st.status;
    root.innerHTML = `
      <div class="topbar"><div><p class="eyebrow">Setup</p><h1>Maintenance</h1>
        <p class="sub">Keep the CRM healthy: backups, data checks, background jobs and accounts.${s ? ` Checked ${esc(when(s.checked_at))}.` : ''}</p></div>
        <div class="mt-head-acts"><button type="button" class="btn btn-ghost btn-sm" id="mtRefresh">Refresh</button><button type="button" class="btn btn-ghost btn-sm" id="mtConsole">Technical console</button></div></div>
      ${st.error ? `<div class="mt-err" role="alert">${esc(st.error)}</div>` : ''}
      <div class="mt-tiles">${s ? [
        tile('Database', bytes(s.database.bytes), s.database.verdict === 'ok' ? 'check passed' : `<b>check failed: ${esc(s.database.check)}</b>`, s.database.verdict),
        tile('Last backup', s.backups.latest ? esc(ago(s.backups.age_hours)) : 'None yet', s.backups.latest ? `${num(s.backups.count)} kept · ${bytes(s.backups.latest.size)}` : '<b>take one now</b>', s.backups.verdict),
        tile('Background jobs', s.jobs.failed ? `${num(s.jobs.failed)} failed` : s.jobs.delayed ? `${num(s.jobs.delayed)} late` : 'All fine', `${num(s.jobs.total)} jobs`, s.jobs.verdict),
        tile('Uploaded files', bytes(s.storage.uploads_bytes), `${num(s.storage.uploads_files)} files`, 'info'),
        tile('Connections', `${num(s.connections.connected)} / ${num(s.connections.total)}`, 'e-mail, WhatsApp, phone, sources', 'info'),
        tile('CRM running', uptime(s.app.uptime_seconds), `version ${esc(s.app.version)} · ${esc(s.app.environment)}`, 'ok'),
      ].join('') : '<div class="mt-skel"><span></span><span></span><span></span><span></span><span></span><span></span></div>'}</div>

      <div class="mt-grid">
        <section class="mt-card"><header><div><h3>Backups</h3><p>A backup is also taken automatically every day.</p></div>
          <button type="button" class="btn btn-primary btn-sm" id="mtBackup" ${st.busy.backup ? 'disabled' : ''}>${st.busy.backup ? 'Taking a backup…' : 'Take a backup now'}</button></header>
          ${st.backups.length ? `<table class="mt-table"><thead><tr><th>Taken</th><th class="r">Size</th><th></th></tr></thead><tbody>${st.backups.slice(0, 8).map((b) => {
            const r = st.results[`b:${b.file}`];
            return `<tr><td>${esc(when(b.created_at))}${r ? `<div class="mt-res ${r.ok ? 'ok' : 'bad'}">${r.ok ? `Complete: ${num(r.tables.enquiries)} enquiries, ${num(r.tables.orders)} orders, ${num(r.tables.users)} users` : `Problem: ${esc((r.integrity || []).join('; '))}`}</div>` : ''}</td>
              <td class="r">${bytes(b.size)}</td><td class="r mt-acts"><button type="button" class="btn btn-ghost btn-sm" data-check="${esc(b.file)}" ${st.busy[`b:${b.file}`] ? 'disabled' : ''}>Check</button><a class="btn btn-ghost btn-sm" href="/api/export/backups/${encodeURIComponent(b.file)}/download">Download</a></td></tr>`;
          }).join('')}</tbody></table>${st.backups.length > 8 ? `<p class="mt-muted">Showing the newest 8 of ${num(st.backups.length)}.</p>` : ''}` : '<p class="mt-empty">No backups yet. Take one now.</p>'}
          <details class="mt-how"><summary>How to restore a backup</summary><ol>
            <li>Download the backup you want (above) and keep a copy of the current one too.</li>
            <li>Stop the CRM server.</li>
            <li>Replace <code>db/technopac.db</code> with the backup file (rename it to <code>technopac.db</code>; delete the <code>-wal</code> and <code>-shm</code> files next to it).</li>
            <li>Start the CRM again and check the Dashboard figures.</li></ol>
            <p class="mt-muted">Restoring replaces everything entered after the backup was taken, so it is done by IT, never from this screen.</p></details>
        </section>

        <section class="mt-card"><header><div><h3>Accounts and security</h3><p>Sessions, test logins and who changed what.</p></div></header>
          <div class="mt-sec">
            <div class="mt-sec-row"><div><b>Sign everyone else out</b><span>Use after a password leak or a role change. Everyone signs in again; you stay signed in.</span></div>
              <button type="button" class="btn btn-ghost btn-sm" data-ask="signout">Sign everyone out</button></div>
            ${confirmRow('signout', 'Sign out every other user now?', 'Yes, sign everyone out')}
            ${st.results.signout ? `<div class="mt-res ok">${esc(st.results.signout)}</div>` : ''}
            <div class="mt-sec-row"><div><b>Sign-in and password rules</b><span>Two-step sign-in, password policy, idle time-out.</span></div><button type="button" class="btn btn-ghost btn-sm" data-go="admin>setup-panel-security">Open</button></div>
            <div class="mt-sec-row"><div><b>Users and roles</b><span>Add, switch off or change people and what they can do.</span></div><button type="button" class="btn btn-ghost btn-sm" data-go="users">Open</button></div>
            <div class="mt-sec-row"><div><b>Audit log</b><span>Who did what, and when. Every maintenance action is recorded there.</span></div><button type="button" class="btn btn-ghost btn-sm" data-go="users>audit">Open</button></div>
            <div class="mt-sec-row"><div><b>Announce planned maintenance</b><span>Tell users before you stop the CRM.</span></div><button type="button" class="btn btn-ghost btn-sm" data-go="itadmin">Open</button></div>
          </div>
        </section>
      </div>

      <section class="mt-card"><header><div><h3>Data health checks</h3><p>Things that make figures wrong or let a customer be forgotten. Green means nothing to do.</p></div></header>
        ${st.checks.length ? `<ul class="mt-checks">${st.checks.map((c) => `<li class="sev-${esc(c.severity)}">
          <span class="dot" aria-hidden="true"></span>
          <div class="mt-ck-main"><b>${esc(c.label)}</b><span>${esc(c.why)}</span>${c.detail && c.count ? `<span class="mt-muted">${esc(c.detail)}</span>` : ''}
            ${st.results[`c:${c.key}`] ? `<div class="mt-res ok">${esc(st.results[`c:${c.key}`])}</div>` : ''}
            ${confirmRow(`c:${c.key}`, `${esc(c.fix || '')}: ${num(c.count)} item${c.count === 1 ? '' : 's'}. This is recorded in the audit log. Go ahead?`, c.fix || 'Yes')}</div>
          <span class="mt-ck-n ${c.count ? '' : 'zero'}">${num(c.count)}</span>
          <span class="mt-ck-act">${c.count && c.fix ? `<button type="button" class="btn btn-primary btn-sm" data-ask="c:${esc(c.key)}" ${st.busy[`c:${c.key}`] ? 'disabled' : ''}>${esc(c.fix)}</button>` : ''}${c.count && c.open ? `<button type="button" class="btn btn-ghost btn-sm" data-go="${esc(c.open)}">Open</button>` : ''}</span>
        </li>`).join('')}</ul>` : '<p class="mt-empty">Checking…</p>'}
      </section>

      <section class="mt-card"><header><div><h3>Background jobs</h3><p>They run by themselves: reminders, call-back sweeps, approvals, collections. Use "Run now" only if one is late or failed.</p></div></header>
        ${st.jobs.length ? `<div class="mt-table-wrap"><table class="mt-table"><thead><tr><th>Job</th><th>Runs every</th><th>Last run</th><th>Status</th><th></th></tr></thead><tbody>${st.jobs.map((j) => {
          const r = st.results[`j:${j.key}`];
          return `<tr><td><b>${esc(j.name)}</b><div class="mt-muted">${esc(j.category || '')}</div>${r ? `<div class="mt-res ${r.ok ? 'ok' : 'bad'}">${r.ok ? `Ran now${r.items ? ` · ${num(r.items)} item${r.items === 1 ? '' : 's'}` : ''}` : `Failed: ${esc(r.error)}`}</div>` : ''}</td>
            <td>${esc(j.every || '')}</td><td>${esc(j.last_run_ago || '—')}</td>
            <td><span class="mt-pill ${/fail/i.test(j.status) ? 'bad' : /delay|late/i.test(j.status) ? 'warn' : /healthy/i.test(j.status) ? 'ok' : ''}">${esc(/standby/i.test(j.status) ? 'Waiting for first run' : j.status)}</span>${j.error ? `<div class="mt-muted">${esc(j.error)}</div>` : ''}</td>
            <td class="r">${j.can_run ? `<button type="button" class="btn btn-ghost btn-sm" data-run="${esc(j.key)}" ${st.busy[`j:${j.key}`] ? 'disabled' : ''}>${st.busy[`j:${j.key}`] ? 'Running…' : 'Run now'}</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="mt-empty">Loading…</p>'}
      </section>`;
    wire();
  }

  function wire() {
    const root = $('maintRoot');
    $('mtRefresh').onclick = load;
    $('mtConsole').onclick = () => { const b = document.querySelector('.nav-item[data-view="itadmin"]'); if (b) b.click(); };
    $('mtBackup').onclick = async () => {
      st.busy.backup = true; render();
      try { const r = await api('/maintenance/backups', { method: 'POST' }); note(`Backup taken (${bytes(r.size)}).`); }
      catch (e) { note(e.message || 'Backup failed', 'error'); }
      st.busy.backup = false; await load();
    };
    root.querySelectorAll('[data-check]').forEach((b) => { b.onclick = async () => {
      const k = `b:${b.dataset.check}`; st.busy[k] = true; render();
      try { st.results[k] = await api(`/maintenance/backups/${encodeURIComponent(b.dataset.check)}/check`, { method: 'POST' }); } catch (e) { st.results[k] = { ok: false, integrity: [e.message] }; }
      st.busy[k] = false; render();
    }; });
    root.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => { st.confirm = b.dataset.ask; render(); const y = root.querySelector('[data-yes]'); if (y) y.focus(); }; });
    root.querySelectorAll('[data-no]').forEach((b) => { b.onclick = () => { st.confirm = null; render(); }; });
    root.querySelectorAll('[data-yes]').forEach((b) => { b.onclick = async () => {
      const k = b.dataset.yes; st.confirm = null; st.busy[k] = true; render();
      try {
        if (k === 'signout') { const r = await api('/maintenance/sessions/sign-out-all', { method: 'POST', body: { confirm: true } }); st.results.signout = `${num(r.ended)} session${r.ended === 1 ? '' : 's'} ended.`; }
        else { const r = await api(`/maintenance/checks/${encodeURIComponent(k.slice(2))}/fix`, { method: 'POST', body: { confirm: true } }); st.results[k] = r.message; note(r.message); }
      } catch (e) { note(e.message || 'Could not do it', 'error'); }
      st.busy[k] = false; await load();
    }; });
    root.querySelectorAll('[data-run]').forEach((b) => { b.onclick = async () => {
      const k = `j:${b.dataset.run}`; st.busy[k] = true; render();
      try { st.results[k] = await api(`/maintenance/jobs/${encodeURIComponent(b.dataset.run)}/run`, { method: 'POST' }); } catch (e) { st.results[k] = { ok: false, error: e.message }; }
      st.busy[k] = false; await load();
    }; });
    root.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
  }

  async function load() {
    if (typeof api !== 'function') return;
    st.error = '';
    try {
      const [s, b, c, j] = await Promise.all([api('/maintenance/status'), api('/maintenance/backups'), api('/maintenance/checks'), api('/maintenance/jobs')]);
      Object.assign(st, { status: s, backups: b, checks: c, jobs: j });
    } catch (e) { st.error = e.message || 'Could not load the maintenance figures.'; }
    render();
  }
  window.renderMaintenance = load;

  function start() {
    const view = $('view-maintenance'); if (!view) return;
    new MutationObserver(() => { if (view.classList.contains('active')) { render(); load(); } }).observe(view, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
