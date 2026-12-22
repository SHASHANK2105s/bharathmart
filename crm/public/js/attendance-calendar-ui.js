/* Attendance calendar (4 Dec 2026, owner's testing sheet: "add a calendar-like UI so it is easy to see on which days the
 * person attended"). A month grid under the attendance summary cards on the Attendance screen, for everyone who can see
 * that screen: green = present (on time), amber = present but late (after 09:45), red = no punch on a past working day,
 * grey = Sunday / not yet. Managers pick a team member (only the people GET /api/attendance already returns to them).
 * Data: GET /api/attendance?user_id= (scope-checked on the server). No writes. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ist = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const hhmm = (ms) => (ms ? new Date(Number(ms)).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
  const late = (ms) => { if (!ms) return false; const d = new Date(Number(ms) + 5.5 * 3600000); const m = d.getUTCHours() * 60 + d.getUTCMinutes(); return m > 9 * 60 + 45; };
  let st = { month: ist().slice(0, 7), user: null, people: null };

  function host() {
    const row = document.getElementById('hrmsPersonalKpiRow'); if (!row) return null;
    let c = document.getElementById('attCal');
    if (!c) { c = document.createElement('section'); c.id = 'attCal'; c.className = 'card att-cal'; c.setAttribute('aria-labelledby', 'attCalT'); row.insertAdjacentElement('afterend', c); }
    return c;
  }
  async function people() {
    if (st.people) return st.people;
    try {
      const rows = await api('/attendance');
      const m = new Map(); (Array.isArray(rows) ? rows : []).forEach((r) => { if (!m.has(r.user_id)) m.set(r.user_id, r.user_name || r.name || `User ${r.user_id}`); });
      st.people = [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    } catch (_) { st.people = []; }
    return st.people;
  }
  async function render() {
    const c = host(); if (!c) return;
    const me = typeof currentUser !== 'undefined' ? currentUser : null; if (!me) return;
    if (st.user == null) st.user = me.id;
    const list = await people();
    if (!list.some((p) => Number(p.id) === Number(me.id))) list.unshift({ id: me.id, name: `${me.name} (me)` });
    let rows = [];
    try { rows = await api(`/attendance?user_id=${encodeURIComponent(st.user)}`); } catch (e) { c.innerHTML = `<p class="qrv-muted">${esc(e.message || 'Could not load the attendance')}</p>`; return; }
    const byDay = new Map((Array.isArray(rows) ? rows : []).filter((r) => String(r.work_date || '').startsWith(st.month)).map((r) => [r.work_date, r]));
    const [y, m] = st.month.split('-').map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstDow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday first
    const today = ist();
    let present = 0; let lateN = 0; let absent = 0;
    const cells = [];
    for (let i = 0; i < firstDow; i += 1) cells.push('<div class="att-cal-cell att-cal-pad" aria-hidden="true"></div>');
    for (let d = 1; d <= days; d += 1) {
      const iso = `${st.month}-${String(d).padStart(2, '0')}`;
      const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
      const r = byDay.get(iso);
      let cls = 'future'; let label = 'Not yet';
      if (r && r.check_in_at) { const lt = late(r.check_in_at); cls = lt ? 'late' : 'present'; label = `${lt ? 'Late' : 'Present'} · in ${hhmm(r.check_in_at)}${r.check_out_at ? ` · out ${hhmm(r.check_out_at)}` : ''}`; present += 1; if (lt) lateN += 1; }
      else if (dow === 0) { cls = 'off'; label = 'Sunday'; }
      else if (iso < today) { cls = 'absent'; label = 'No punch-in'; absent += 1; }
      else if (iso === today) { cls = 'today'; label = 'Today · not checked in'; }
      cells.push(`<div class="att-cal-cell att-cal-${cls}${iso === today ? ' att-cal-now' : ''}" title="${esc(`${iso}: ${label}`)}" aria-label="${esc(`${d}: ${label}`)}"><b>${d}</b><small>${cls === 'present' || cls === 'late' ? esc(hhmm(r.check_in_at)) : ''}</small></div>`);
    }
    const isMgr = list.length > 1;
    c.innerHTML = `<header class="att-cal-head"><h3 id="attCalT">Attendance calendar</h3>
        <div class="att-cal-ctl">${isMgr ? `<label><span class="sr-only">Person</span><select id="attCalUser">${list.map((p) => `<option value="${p.id}" ${Number(p.id) === Number(st.user) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" id="attCalPrev" aria-label="Previous month">‹</button><input type="month" id="attCalMonth" value="${esc(st.month)}" max="${today.slice(0, 7)}" aria-label="Month"><button type="button" class="btn btn-ghost btn-sm" id="attCalNext" aria-label="Next month" ${st.month >= today.slice(0, 7) ? 'disabled' : ''}>›</button></div></header>
      <div class="att-cal-sum"><span class="att-cal-key att-cal-present">Present ${present - lateN}</span><span class="att-cal-key att-cal-late">Late ${lateN}</span><span class="att-cal-key att-cal-absent">No punch ${absent}</span><span class="att-cal-key att-cal-off">Sunday / not yet</span></div>
      <div class="att-cal-grid" role="grid" aria-label="Attendance for ${esc(st.month)}">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<div class="att-cal-dow" role="columnheader">${w}</div>`).join('')}${cells.join('')}</div>
      <p class="qrv-muted">Late = punched in after 09:45. Leave and holidays come from HR records and show as "no punch" here.</p>`;
    const shift = (n) => { const dt = new Date(Date.UTC(y, m - 1 + n, 1)); st.month = dt.toISOString().slice(0, 7); render(); };
    c.querySelector('#attCalPrev').onclick = () => shift(-1);
    c.querySelector('#attCalNext').onclick = () => shift(1);
    c.querySelector('#attCalMonth').onchange = (e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { st.month = e.target.value; render(); } };
    const u = c.querySelector('#attCalUser'); if (u) u.onchange = () => { st.user = Number(u.value); render(); };
  }
  function watch() {
    const v = document.getElementById('view-attendance'); if (!v || v.dataset.attCal) return; v.dataset.attCal = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) render(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  window.tpAttendanceCalendar = render;
})();
