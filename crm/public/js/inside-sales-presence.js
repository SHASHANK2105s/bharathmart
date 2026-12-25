/* Inside Sales work lock (11 Dec 2026, owner).
 * An Inside Sales employee can work only while Active. Before they start work today, and while they are on a break,
 * In Meeting, Inactive or checked out, the whole screen is covered and nothing behind it can be clicked; one button
 * sets them Active. The status pill (Active / In Meeting / Tea Break / Lunch) is shown in the header for them.
 * The server enforces the same rule (middleware/inside-sales-presence.js, 423 INSIDE_SALES_NOT_ACTIVE).
 */
(function () {
  'use strict';
  let state = null; // last work state from the server
  let timer = null;
  const isInsideSales = () => typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'inside_sales';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

  const TEXT = {
    not_started: ['Start your work day', 'You have not started work today. Check in (location and selfie) to open your work.', 'Check in and start work'],
    on_break: ['You are on a break', '', 'End break: set me Active'],
    in_meeting: ['You are In Meeting', 'Your work is paused while you are in a meeting.', 'Back to work: set me Active'],
    inactive: ['Your status is Inactive', 'Your work is paused while you are Inactive.', 'Set me Active'],
    checked_out: ['You have checked out for today', 'Your work day is closed. Check in again only if you are working again today.', 'Check in again'],
  };

  function style() {
    if (document.getElementById('isLockStyle')) return;
    const st = document.createElement('style'); st.id = 'isLockStyle';
    st.textContent = 'html body.presence-staff.no-calling #sldsPresencePillWrap,html body.presence-staff #sldsPresencePillWrap{display:inline-flex!important}'
      + '#isWorkLock{position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:16px}'
      + '#isWorkLock .isl-card{background:#fff;border-radius:14px;max-width:440px;width:100%;padding:28px 24px;box-shadow:0 20px 60px rgba(0,0,0,.35);text-align:center;font-family:inherit}'
      + '#isWorkLock h2{margin:6px 0 8px;font-size:22px;color:#0f172a}#isWorkLock p{margin:0 0 18px;color:#475569;font-size:15px;line-height:1.45}'
      + '#isWorkLock .isl-dot{display:inline-block;width:14px;height:14px;border-radius:50%;background:#f59e0b}#isWorkLock .isl-dot.off{background:#94a3b8}'
      + '#isWorkLock .isl-go{width:100%;padding:13px 16px;border:0;border-radius:10px;background:#16a34a;color:#fff;font-size:16px;font-weight:600;cursor:pointer}'
      + '#isWorkLock .isl-go[disabled]{opacity:.6;cursor:wait}#isWorkLock .isl-out{margin-top:12px;background:none;border:0;color:#2563eb;font-size:14px;cursor:pointer;text-decoration:underline}'
      + '#isWorkLock .isl-err{color:#b91c1c;font-size:13px;min-height:18px;margin-top:8px}';
    document.head.appendChild(st);
  }

  function relabelPill() {
    // The pill's Active line says "Taking calls"; Inside Sales does not call.
    const small = document.querySelector('#sldsPresenceMenu [data-status="Active"] small');
    if (small) small.textContent = 'Working on enquiries';
  }

  function render() {
    const locked = isInsideSales() && state && !state.working;
    window.__insideSalesLocked = !!locked;
    let el = document.getElementById('isWorkLock');
    if (!locked) { if (el) el.remove(); return; }
    const t = TEXT[state.state] || TEXT.not_started;
    const body = state.state === 'on_break'
      ? `${esc(state.break_type || 'Break')}${state.since ? ` since ${esc(clock(state.since))}` : ''}. Your work is paused until you come back.`
      : t[1];
    if (!el) { el = document.createElement('div'); el.id = 'isWorkLock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); document.body.appendChild(el); }
    el.setAttribute('aria-label', t[0]);
    el.innerHTML = `<div class="isl-card"><span class="isl-dot ${state.state === 'on_break' || state.state === 'in_meeting' ? '' : 'off'}"></span><h2>${esc(t[0])}</h2><p>${body}</p>`
      + `<button type="button" class="isl-go" id="isLockGo">${esc(t[2])}</button><div class="isl-err" role="status"></div>`
      + `<button type="button" class="isl-out" id="isLockOut">Log out</button></div>`;
    el.querySelector('#isLockGo').addEventListener('click', goActive);
    el.querySelector('#isLockOut').addEventListener('click', () => { if (typeof window.handleUnifiedCrmLogout === 'function') window.handleUnifiedCrmLogout(); });
    // Keep keyboard focus inside the lock.
    setTimeout(() => { const b = document.getElementById('isLockGo'); if (b) b.focus(); }, 0);
  }

  async function goActive() {
    const btn = document.getElementById('isLockGo'); const err = document.querySelector('#isWorkLock .isl-err');
    if (btn) btn.disabled = true;
    try {
      // 23 Dec 2026 (DEF-IS-08): the server no longer starts or resumes a day from the status switch; a day that has not
      // started (or was checked out) begins with the real check-in, which records location and resumes a checked-out day.
      if (state && (state.state === 'not_started' || state.state === 'checked_out')) {
        const loc = await new Promise((done) => (typeof withGps === 'function' ? withGps(done) : done({})));
        await api('/attendance/check-in', { method: 'POST', body: loc || {} });
      }
      if (typeof window.changePresenceStatus === 'function') await window.changePresenceStatus('Active');
      else await api('/attendance/status', { method: 'POST', body: { status: 'Active' } });
      await refresh();
      if (state && !state.working && err) err.textContent = 'Could not set you Active. Please try again.';
    } catch (e) { if (err) err.textContent = (e && e.message) || 'Could not set you Active.'; }
    finally { const b = document.getElementById('isLockGo'); if (b) b.disabled = false; }
  }

  async function refresh() {
    if (!isInsideSales()) { state = null; render(); return; }
    style(); document.body.classList.add('presence-staff'); relabelPill();
    try {
      state = await api('/attendance/work-state');
      if (typeof attendanceTodayState !== 'undefined' && state) {
        // keep the existing attendance widget's idea of the day in step
        try { if (state.state === 'not_started') attendanceTodayState = 'none'; } catch (_) {}
      }
    } catch (_) { /* network blip: keep the last state */ }
    render();
  }
  window.insideSalesLockRefresh = refresh;
  window.isInsideSalesLocked = () => !!window.__insideSalesLocked;

  // Block clicks and keys reaching the page behind the lock (belt and braces; the overlay already covers it).
  document.addEventListener('keydown', (e) => {
    if (!window.__insideSalesLocked) return;
    if (!e.target.closest || !e.target.closest('#isWorkLock')) { if (e.key !== 'Tab') { e.stopPropagation(); e.preventDefault(); } const b = document.getElementById('isLockGo'); if (b) b.focus(); }
  }, true);

  // Start once the signed-in user is known, then re-check every minute (a break can be ended from another tab).
  const boot = setInterval(() => {
    if (typeof currentUser === 'undefined' || !currentUser) return;
    clearInterval(boot);
    refresh();
    if (!timer) timer = setInterval(() => { if (isInsideSales()) refresh(); }, 60000);
  }, 500);
})();
