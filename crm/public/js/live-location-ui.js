/* Live location for field staff (4 Nov 2026; server: services/live-location.js, /api/attendance/location).
 * Only when the Super Admin has switched it on and the person's role is tracked: asks for consent once (it can be
 * withdrawn in the user menu), then sends a reading every few minutes while the person is checked in and working.
 * Nothing is sent on a break, after check-out or before check-in (the server refuses those too). */
(function () {
  'use strict';
  let timer = null; let status = null;
  // Dealer logins have no attendance (the server refuses them with 403), so they are never asked (17 Nov 2026 crawl).
  const NO_ATTENDANCE = ['dealer', 'dealer_partner'];
  const noAttendance = () => { const u = typeof currentUser !== 'undefined' ? currentUser : null; return !u || NO_ATTENDANCE.includes(u.tier); };
  async function getStatus() { if (noAttendance()) { status = null; return null; } try { status = await api('/attendance/location/status'); } catch (_) { status = null; } return status; }
  function ask() {
    return new Promise((resolve) => {
      const w = document.createElement('div'); w.dataset.locAsk = '1';
      w.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px;';
      w.innerHTML = `<div style="background:#fff;border-radius:12px;padding:20px;max-width:440px;font-size:14px;line-height:1.5;">
        <h3 style="margin:0 0 8px;">Share your location during working hours?</h3>
        <p>Technopac uses your location <b>only while you are checked in and working</b>, to plan visits and assign the nearest engineer.
        It is not recorded on a break, after you check out, or before you check in. Your manager sees only your last location today. Readings are deleted after 30 days.</p>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;"><button type="button" class="btn btn-ghost" data-a="0">No, thanks</button><button type="button" class="btn btn-primary" data-a="1">I agree</button></div></div>`;
      document.body.appendChild(w);
      w.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => { w.remove(); resolve(b.dataset.a === '1'); }; });
    });
  }
  function send() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => {
      fetch('/api/attendance/location', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy_m: p.coords.accuracy }) }).catch(() => {});
    }, () => { /* permission refused in the browser or no fix: nothing sent */ }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }
  // 18 Dec 2026 (Sales Engineer Batch 4, B11): the question is asked once, right after a check-in, never over a form after sign-in.
  async function start(mayAsk) {
    const s = await getStatus();
    if (!s || !s.enabled || !s.tracked) return;
    if (!s.consent && !s.consent_asked) {
      if (mayAsk !== true || document.querySelector('[data-loc-ask]')) return;
      const yes = await ask();
      try { await api('/attendance/location/consent', { method: 'POST', body: { consent: yes } }); } catch (_) {}
      if (!yes) return;
    } else if (!s.consent) return;
    clearInterval(timer);
    const tick = async () => { const st = await getStatus(); if (st && st.enabled && st.consent && st.working) send(); };
    tick();
    timer = setInterval(tick, Math.max(2, Number(s.interval_minutes) || 5) * 60000);
  }
  // 1 Dec 2026 (owner: "location sharing (working hours) is not working"): the menu item opens a small window with the
  // real state and a Start / Stop button, instead of a short message that was easy to miss.
  window.toggleLocationSharing = async function () {
    try { if (typeof closeUserDropdownMenu === 'function') closeUserDropdownMenu(); } catch (_) {}
    const s = await getStatus();
    document.getElementById('locShareBox')?.remove();
    const w = document.createElement('div'); w.id = 'locShareBox';
    w.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px;';
    const geo = !!navigator.geolocation;
    const state = !s ? ['Not available', 'Your account has no attendance, so location is not used.', '#64748b']
      : !s.enabled ? ['Switched off for the company', 'The Super Admin has switched live location off (Setup).', '#64748b']
      : !s.tracked ? ['Not used for your role', 'Only field and calling staff share their location.', '#64748b']
      : s.consent ? [s.working ? 'On — sharing now' : 'On — paused (not checked in, or on a break)', `A reading every ${s.interval_minutes || 5} minutes while you are checked in and working.`, '#15803d']
      : ['Off', 'Turn it on so the CRM can plan visits and give enquiries to the nearest salesman.', '#b45309'];
    const canToggle = s && s.enabled && s.tracked;
    w.innerHTML = `<div style="background:#fff;border-radius:12px;padding:20px;max-width:440px;width:100%;font-size:14px;line-height:1.5;" role="dialog" aria-modal="true" aria-labelledby="locShareH">
      <h3 id="locShareH" style="margin:0 0 8px;">Location sharing (working hours)</h3>
      <p style="margin:0 0 6px;"><b style="color:${state[2]};">● ${state[0]}</b></p><p style="margin:0 0 10px;color:#475569;">${state[1]}</p>
      <p style="margin:0 0 12px;font-size:12.5px;color:#64748b;">Never on a break, after check-out or before check-in. Your manager sees only your last location today. Readings are deleted after 30 days.${geo ? '' : ' <b>This browser cannot share location.</b>'}</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;"><button type="button" class="btn btn-ghost" data-l="close">Close</button>
        ${canToggle ? `<button type="button" class="btn ${s.consent ? 'btn-ghost' : 'btn-primary'}" data-l="toggle">${s.consent ? 'Stop sharing' : 'Start sharing'}</button>` : ''}</div></div>`;
    document.body.appendChild(w);
    w.querySelector('[data-l="close"]').onclick = () => w.remove();
    w.addEventListener('click', (e) => { if (e.target === w) w.remove(); });
    const t = w.querySelector('[data-l="toggle"]');
    if (t) t.onclick = async () => {
      const give = !s.consent; t.disabled = true;
      try {
        await api('/attendance/location/consent', { method: 'POST', body: { consent: give } });
        if (give) { send(); start(); } else clearInterval(timer);
        if (typeof toast === 'function') toast(give ? 'Location sharing on (working hours only)' : 'Location sharing stopped', 'ok');
        w.remove(); window.toggleLocationSharing();
      } catch (e) { t.disabled = false; if (typeof toast === 'function') toast(e.message, 'err'); }
    };
  };
  const origBoot = window.boot;
  if (typeof origBoot === 'function') {
    window.boot = async function () { const r = await origBoot.apply(this, arguments); setTimeout(() => start(false), 3000); return r; };
  }
  window.addEventListener('tp:attendance', (e) => { const d = e.detail || {}; if (d.path === '/attendance/check-in' || (d.path === '/attendance/status' && d.data && d.data.status === 'Active')) start(true); });
})();
