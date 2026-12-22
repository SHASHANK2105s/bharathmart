/* Attendance for every panel (1 Dec 2026, owner: "an attendance portal option for all the panels, configured for that
 * panel; all the attendance logs must go to the Super Admin panel").
 *   - Every employee panel has Attendance in its menu (public/js/sh-nav-ui.js); field roles keep the Field Visits tab,
 *     office roles get "Staff Attendance" with the punch clock only (public/js/role-actions-ui.js).
 *   - The Super Admin (and the HR Administrator) get "All staff" on top: every employee of every panel for a day -
 *     working / on break / punched out / not punched in, late, outside the geofence - with panel totals and a filter.
 * Server: GET /api/attendance/company-day (routes/attendance.js). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isCompanyViewer = () => !!me() && (me().role === 'admin' || ['super_admin', 'hr_admin'].includes(me().tier));
  const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const st = { date: null, data: null, panel: '', status: '', q: '' };

  // Office vs field set-up (heading "Staff Attendance", no Field Visits tab for office roles) is done by
  // public/js/role-actions-ui.js workspace(); this file only adds the company-wide view.
  function configure() {
    if (!me() || !$('view-attendance')) return;
    if (isCompanyViewer()) loadCompany();
  }

  async function loadCompany() {
    const view = $('view-attendance');
    let box = $('attCompany');
    if (!box) { box = document.createElement('section'); box.id = 'attCompany'; box.className = 'card att-co'; const top = view.querySelector('.topbar'); if (top) top.insertAdjacentElement('afterend', box); else view.prepend(box); }
    st.date = st.date || todayIst();
    box.innerHTML = '<p class="sub">Loading everyone\'s attendance…</p>';
    try { st.data = await api(`/attendance/company-day?date=${encodeURIComponent(st.date)}`); } catch (e) { box.innerHTML = `<p class="sub">Could not load: ${esc(e.message || '')}</p>`; return; }
    render();
  }

  function pass(r) {
    if (st.panel && r.panel !== st.panel) return false;
    if (st.status === 'present' && r.status === 'not_in') return false;
    if (st.status && st.status !== 'present' && st.status !== 'late' && st.status !== 'outside' && r.status !== st.status) return false;
    if (st.status === 'late' && !r.late) return false;
    if (st.status === 'outside' && r.within_geofence !== false) return false;
    if (st.q && !`${r.name} ${r.employee_code || ''} ${r.state} ${r.branch} ${r.panel}`.toLowerCase().includes(st.q.toLowerCase())) return false;
    return true;
  }
  function render() {
    const box = $('attCompany'); const d = st.data; if (!box || !d) return;
    const t = d.totals;
    const tiles = [['', 'All staff', t.staff, ''], ['present', 'Present', t.present, 'ok'], ['in', 'Working now', t.working, 'ok'], ['break', 'On break', t.on_break, 'warn'],
      ['out', 'Punched out', t.out, 'mute'], ['late', 'Late', t.late, 'warn'], ['not_in', 'Not punched in', t.not_in, 'bad'], ['outside', 'Outside geofence', t.outside_geofence, 'bad']];
    const rows = d.rows.filter(pass);
    box.innerHTML = `<div class="att-co-head"><div><h3>All staff · every panel</h3><p class="sub">Every employee's punch-in for the day, from all the panels. Late = after the shift start grace time.</p></div>
        <div class="att-co-ctl"><input type="date" id="attCoDate" value="${esc(d.date)}" max="${esc(todayIst())}" aria-label="Day"><button type="button" class="btn btn-ghost btn-sm" id="attCoCsv">Download CSV</button></div></div>
      <div class="att-co-tiles">${tiles.map(([k, l, v, tone]) => `<button type="button" class="att-co-tile ${tone}${st.status === k ? ' on' : ''}" data-att-status="${k}"><b>${v}</b><span>${esc(l)}</span></button>`).join('')}</div>
      <div class="att-co-bar"><select id="attCoPanel" aria-label="Panel"><option value="">All panels</option>${d.panels.map((p) => `<option value="${esc(p.panel)}" ${st.panel === p.panel ? 'selected' : ''}>${esc(p.panel)} · ${p.present}/${p.staff} in${p.late ? ` · ${p.late} late` : ''}</option>`).join('')}</select>
        <input type="search" id="attCoQ" placeholder="Search name, code, state" value="${esc(st.q)}" aria-label="Search staff"><span class="pill">${rows.length} of ${d.rows.length}</span></div>
      <div class="att-co-tw"><table class="slds-listview-table"><thead><tr><th>Employee</th><th>Panel</th><th>State / branch</th><th>Status</th><th>First in</th><th>Last out</th><th>Worked</th><th>Breaks</th><th>Geofence</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="att-co-${esc(r.status)}"><td><b>${esc(r.name)}</b>${r.employee_code ? `<div class="sub text-xs">${esc(r.employee_code)}</div>` : ''}</td><td>${esc(r.panel)}</td><td>${esc([r.state, r.branch && r.branch !== r.state ? r.branch : ''].filter(Boolean).join(' · ') || '—')}</td>
          <td><span class="att-co-badge ${esc(r.status)}">${esc(r.status_label)}</span>${r.late ? ' <span class="att-co-badge late">Late</span>' : ''}</td><td>${esc(r.first_in || '—')}</td><td>${esc(r.last_out || (r.status === 'not_in' ? '—' : 'still in'))}</td>
          <td>${esc(r.worked || '—')}</td><td>${r.breaks ? `${esc(r.breaks)} · ${esc(r.break_minutes)}m` : '—'}</td><td>${r.within_geofence == null ? '—' : r.within_geofence ? '✓ inside' : `<span class="att-co-badge bad">outside${r.distance_km != null ? ` · ${esc(r.distance_km)} km` : ''}</span>`}</td></tr>`).join('') || '<tr><td colspan="9" class="sub">No one matches.</td></tr>'}</tbody></table></div>`;
    box.querySelectorAll('[data-att-status]').forEach((b) => { b.onclick = () => { st.status = b.dataset.attStatus; render(); }; });
    $('attCoDate').onchange = (e) => { st.date = e.target.value || todayIst(); loadCompany(); };
    $('attCoPanel').onchange = (e) => { st.panel = e.target.value; render(); };
    const q = $('attCoQ'); q.oninput = () => { st.q = q.value; const pos = q.selectionStart; render(); const n = $('attCoQ'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } };
    $('attCoCsv').onclick = () => {
      const head = ['Employee', 'Code', 'Panel', 'State', 'Branch', 'Status', 'Late', 'First in', 'Last out', 'Worked', 'Breaks', 'Break minutes', 'Geofence'];
      const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const lines = [head.map(cell).join(',')].concat(rows.map((r) => [r.name, r.employee_code, r.panel, r.state, r.branch, r.status_label, r.late ? 'yes' : '', r.first_in, r.last_out, r.worked, r.breaks, r.break_minutes, r.within_geofence == null ? '' : (r.within_geofence ? 'inside' : 'outside')].map(cell).join(',')));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = `attendance-${st.date}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  function init() {
    const v = $('view-attendance'); if (!v) return;
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) configure(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) configure();
  }
  window.loadCompanyAttendance = loadCompany;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
