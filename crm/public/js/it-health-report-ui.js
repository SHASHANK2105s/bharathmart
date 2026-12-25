// Daily IT Health Report screen (17 Dec 2026). Used by IT Admin > "Daily health report" and Super Admin >
// System Settings > "Daily IT report". Shows today's report live, lets the viewer mail it to themselves, lists the
// last 14 daily sends, and lets the Super Admin set the time and when the Super Admin gets a copy.
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const COLOR = { ok: '#15803d', warn: '#c2410c', bad: '#b91c1c', off: '#64748b' };
  const fmt = (ts) => new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  async function call(url, opts) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...(opts || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }
  function note(host, text, tone) {
    const el = host.querySelector('#ihrMsg'); if (!el) return;
    el.textContent = text || ''; el.style.color = tone === 'err' ? '#b91c1c' : '#15803d';
  }

  window.tpItHealthReportUI = async function (host) {
    if (!host) return;
    host.innerHTML = '<div class="card" style="padding:16px;">Loading the daily IT health report…</div>';
    let d;
    try { d = await call('/api/settings/it-health-report'); }
    catch (e) { host.innerHTML = `<div class="card" style="padding:16px;color:#b91c1c;">Could not load the report: ${esc(e.message)}</div>`; return; }
    const r = d.report; const c = d.config;
    const rows = r.rows.map((x) => `<tr data-ihr-row="${esc(x.key)}"><td style="padding:7px 10px;">${esc(x.label)}</td>
      <td style="padding:7px 10px;text-align:right;font-weight:600;color:${COLOR[x.status] || '#334155'};">${esc(x.value)}</td>
      <td style="padding:7px 10px;color:#64748b;font-size:12px;">${esc(x.detail)}</td></tr>`).join('');
    const hist = (d.history || []).map((h) => `<tr><td style="padding:5px 8px;">${esc(h.day)}</td><td style="padding:5px 8px;">${esc(fmt(h.sent_at))}</td><td style="padding:5px 8px;">${h.recipients}</td><td style="padding:5px 8px;">${h.emailed}</td><td style="padding:5px 8px;color:${h.critical ? COLOR.bad : h.attention ? COLOR.warn : COLOR.ok};">${h.critical ? `${h.critical} critical` : h.attention ? `${h.attention} to check` : 'All OK'}</td></tr>`).join('');
    const copyLabel = { when_critical: 'Only when there is a critical incident', always: 'Every day', never: 'Never' };
    host.innerHTML = `<div class="ihr" style="display:grid;grid-template-columns:minmax(0,2fr) minmax(260px,1fr);gap:16px;align-items:start;">
      <div class="card" style="padding:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div><h3 style="margin:0;">Daily IT Health Report</h3>
          <div style="color:#64748b;font-size:12px;">Live view, ${esc(fmt(r.generated_at))} · the same report is e-mailed every day at ${esc(c.send_time)} IST${c.enabled ? '' : ' (switched off)'}</div></div>
          <div style="display:flex;gap:8px;"><button type="button" class="btn btn-ghost btn-sm" id="ihrRefresh">Refresh</button><button type="button" class="btn btn-primary btn-sm" id="ihrSendMe">Send it to me now</button></div>
        </div>
        <div style="margin:12px 0;padding:10px 12px;border-radius:8px;background:${r.critical ? '#fef2f2' : r.attention ? '#fff7ed' : '#f0fdf4'};color:${r.critical ? COLOR.bad : r.attention ? COLOR.warn : COLOR.ok};font-weight:600;" id="ihrSummary">
          ${r.critical ? `${r.critical} critical incident(s). ` : ''}${r.attention ? `${r.attention} item(s) need attention.` : 'Everything is working. No action is needed today.'}</div>
        <table style="width:100%;border-collapse:collapse;" id="ihrTable"><tbody>${rows}</tbody></table>
        <p style="color:#64748b;font-size:12px;margin:12px 0 0;">A server that is down cannot send this mail: if the morning report does not arrive, check the CRM at once.</p>
        <div id="ihrMsg" style="margin-top:8px;font-size:13px;"></div>
      </div>
      <div style="display:grid;gap:16px;">
        <div class="card" style="padding:16px;">
          <h4 style="margin:0 0 8px;">Who receives it</h4>
          <div style="font-size:13px;line-height:1.6;">Every active IT Administrator, by e-mail and bell notice.<br>Super Admin copy: <b id="ihrCopyNow">${esc(copyLabel[c.super_admin_copy])}</b>.<br>No IT Administrator? The Super Admin gets it.</div>
          ${d.can_configure ? `<form id="ihrCfg" style="display:grid;gap:8px;margin-top:12px;">
            <label style="font-size:12px;"><input type="checkbox" id="ihrEnabled" ${c.enabled ? 'checked' : ''}> Send the daily report</label>
            <label style="font-size:12px;">Time (IST) <input type="time" id="ihrTime" value="${esc(c.send_time)}"></label>
            <label style="font-size:12px;">Super Admin copy <select id="ihrCopy">${Object.entries(copyLabel).map(([k, v]) => `<option value="${k}" ${c.super_admin_copy === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
            <button type="submit" class="btn btn-primary btn-sm">Save</button></form>` : '<div style="font-size:12px;color:#64748b;margin-top:8px;">The time and the Super Admin copy are set by the Super Admin.</div>'}
        </div>
        <div class="card" style="padding:16px;">
          <h4 style="margin:0 0 8px;">Last 14 reports</h4>
          ${hist ? `<table style="width:100%;font-size:12px;border-collapse:collapse;"><thead><tr><th style="text-align:left;padding:5px 8px;">Day</th><th style="text-align:left;padding:5px 8px;">Sent</th><th style="text-align:left;padding:5px 8px;">To</th><th style="text-align:left;padding:5px 8px;">E-mailed</th><th style="text-align:left;padding:5px 8px;">Result</th></tr></thead><tbody id="ihrHist">${hist}</tbody></table>` : '<div style="font-size:12px;color:#64748b;" id="ihrHist">No daily report sent yet.</div>'}
        </div>
      </div></div>`;
    host.querySelector('#ihrRefresh').onclick = () => window.tpItHealthReportUI(host);
    host.querySelector('#ihrSendMe').onclick = async (e) => {
      e.target.disabled = true;
      try { const s = await call('/api/settings/it-health-report/send-me', { method: 'POST', body: '{}' }); note(host, s.emailed ? 'Sent to your e-mail and your bell.' : 'Added to your bell. E-mail is not set up on this server, so no mail was sent.'); }
      catch (err) { note(host, err.message, 'err'); }
      e.target.disabled = false;
    };
    const form = host.querySelector('#ihrCfg');
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await call('/api/settings/it-health-report/config', { method: 'PUT', body: JSON.stringify({ enabled: host.querySelector('#ihrEnabled').checked, send_time: host.querySelector('#ihrTime').value, super_admin_copy: host.querySelector('#ihrCopy').value }) });
        await window.tpItHealthReportUI(host); note(host, 'Saved.');
      } catch (err) { note(host, err.message, 'err'); }
    };
  };
})();
