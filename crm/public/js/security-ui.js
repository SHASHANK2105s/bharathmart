/* Sign-in security on the screen (3 Nov 2026; server: routes/auth.js, services/security.js).
 * 1. Security code step after the password, with "trust this browser", resend (30 s wait) and back.
 * 2. Forgot password: e-mail -> code -> new password.
 * 3. Idle sign-out: after the Super Admin's idle limit without any use the CRM signs out (warning 1 minute before);
 *    while the person is using the screen the session is kept alive.
 * 4. Setup > Security & sign-in (Super Admin): code policy, idle / maximum session time, alerts, active sessions.
 * 5. "Sign out of all devices" in the user menu. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
  const err = (t) => { const e = $('loginError'); if (e) e.textContent = t || ''; };
  const show = (which) => {
    ['loginForm', 'loginOtp', 'loginForgot'].forEach((id) => { const el = $(id); if (el) el.hidden = id !== which; });
    const note = document.querySelector('#loginScreen .login-note'); if (note) note.hidden = which !== 'loginForm';
  };
  async function post(path, body) {
    const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Request failed'); e.data = data; e.status = res.status; throw e; }
    return data;
  }
  async function signedIn(data) {
    currentUser = data.user; // app.js
    ['li_password', 'li_otp', 'fp_code', 'fp_new', 'fp_confirm'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
    show('loginForm'); err('');
    if (data.must_change_password) { showChangePassword(); return; }
    await boot();
  }

  // ---------------------------------------------------------------- 1. security code
  let challenge = null; let resendTimer = null;
  function resendCountdown(sec) {
    const b = $('loginOtpResend'); if (!b) return;
    clearInterval(resendTimer); let left = sec;
    const tick = () => { if (left <= 0) { clearInterval(resendTimer); b.disabled = false; b.textContent = 'Send a new code'; return; } b.disabled = true; b.textContent = `Send a new code (${left}s)`; left -= 1; };
    tick(); resendTimer = setInterval(tick, 1000);
  }
  window.showLoginCode = function (data) {
    challenge = data.challenge_id;
    $('loginOtpNote').textContent = `We have sent a 6-digit security code to ${data.email_hint || 'your e-mail'}. It is valid for 5 minutes.`;
    $('loginTrustWrap').hidden = !data.can_trust_device;
    $('loginTrustText').textContent = `Trust this browser for ${data.trusted_device_days || 30} days (not on a shared computer)`;
    $('li_trust').checked = false;
    err(''); show('loginOtp'); resendCountdown(30);
    setTimeout(() => $('li_otp').focus(), 50);
  };
  async function verify() {
    const code = ($('li_otp').value || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) { err('Enter the 6-digit code from the e-mail.'); return; }
    $('loginOtpBtn').disabled = true;
    try { await signedIn(await post('/auth/login/verify-otp', { challenge_id: challenge, code, trust_device: $('li_trust').checked })); }
    catch (e) {
      err(e.message);
      if (e.data && ['CODE_EXPIRED', 'CODE_LOCKED'].includes(e.data.code)) { show('loginForm'); }
    } finally { $('loginOtpBtn').disabled = false; }
  }
  function wireLogin() {
    if (!$('loginOtpBtn')) return;
    $('loginOtpBtn').onclick = verify;
    $('li_otp').addEventListener('keydown', (e) => { if (e.key === 'Enter') verify(); });
    $('loginOtpResend').onclick = async () => {
      try { const r = await post('/auth/login/resend-otp', { challenge_id: challenge }); err(''); $('loginOtpNote').textContent = `A new code has been sent to ${r.email_hint || 'your e-mail'}.`; resendCountdown(30); }
      catch (e) { err(e.message); if (e.data && e.data.retry_in) resendCountdown(e.data.retry_in); if (e.data && ['CODE_EXPIRED', 'TOO_MANY_RESENDS'].includes(e.data.code)) show('loginForm'); }
    };
    $('loginOtpBack').onclick = () => { challenge = null; err(''); show('loginForm'); };

    // ---------------------------------------------------------------- 2. forgot password
    let resetChallenge = null;
    $('loginForgotLink').onclick = () => { err(''); $('fp_email').value = ($('li_email').value || '').trim(); $('loginForgotAsk').hidden = false; $('loginForgotSet').hidden = true; show('loginForgot'); $('fp_email').focus(); };
    $('fpBack').onclick = () => { err(''); show('loginForm'); };
    $('fpSendBtn').onclick = async () => {
      const email = ($('fp_email').value || '').trim();
      if (!email) { err('Enter your e-mail or employee code.'); return; }
      $('fpSendBtn').disabled = true;
      try { const r = await post('/auth/forgot-password', { email }); resetChallenge = r.challenge_id; err(''); $('fpNote').textContent = r.message; $('loginForgotAsk').hidden = true; $('loginForgotSet').hidden = false; $('fp_code').focus(); }
      catch (e) { err(e.message); } finally { $('fpSendBtn').disabled = false; }
    };
    $('fpResetBtn').onclick = async () => {
      const code = ($('fp_code').value || '').replace(/\s/g, ''); const pw = $('fp_new').value; const pw2 = $('fp_confirm').value;
      if (!/^\d{6}$/.test(code)) { err('Enter the 6-digit code from the e-mail.'); return; }
      if (pw.length < 12 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { err('The new password needs at least 12 characters, with letters and a number.'); return; }
      if (pw !== pw2) { err('The two passwords do not match.'); return; }
      $('fpResetBtn').disabled = true;
      try {
        await post('/auth/reset-password', { challenge_id: resetChallenge, code, new_password: pw });
        ['fp_code', 'fp_new', 'fp_confirm'].forEach((id) => { $(id).value = ''; });
        show('loginForm'); err('');
        if (typeof toast === 'function') toast('Password changed. Sign in with the new password.', 'ok');
        $('li_email').value = ($('fp_email').value || '').trim(); $('li_password').focus();
      } catch (e) { err(e.message); } finally { $('fpResetBtn').disabled = false; }
    };
  }

  // ---------------------------------------------------------------- 3. idle sign-out
  // 5 Dec 2026 (owner decision 2): the warning time and the session's end come from the server (Super Admin setting,
  // shorter for privileged accounts); the watch cannot be switched off from the browser - the server signs out anyway.
  let idleMin = 0; let warnMin = 1; let endsAt = 0; let endWarned = false; let lastActive = Date.now(); let lastPing = Date.now(); let idleTimer = null; let warned = false;
  const activity = () => { lastActive = Date.now(); warned = false; };
  window.startIdleWatch = function (minutes, opts) {
    idleMin = Number(minutes) || 0; if (!idleMin) return;
    const o = opts || {}; warnMin = Math.max(1, Math.min(10, Number(o.warn_minutes) || 1)); endsAt = Number(o.expires_at) || 0; endWarned = false;
    lastActive = Date.now(); lastPing = Date.now();
    if (idleTimer) return;
    ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'].forEach((ev) => window.addEventListener(ev, activity, { passive: true }));
    idleTimer = setInterval(async () => {
      const shell = $('appShell'); if (!shell || shell.classList.contains('hidden')) return;
      const idle = Date.now() - lastActive; const limit = idleMin * 60000;
      if (idle >= limit) {
        clearInterval(idleTimer); idleTimer = null;
        try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ logout_choice: 'idle_timeout' }) }); } catch (_) {}
        showLogin(); err(`You were signed out after ${idleMin} minutes without use. Please sign in again.`);
        return;
      }
      if (!warned && idle >= limit - warnMin * 60000) { warned = true; if (typeof toast === 'function') toast(`You will be signed out in ${warnMin} minute${warnMin > 1 ? 's' : ''} because the CRM has not been used. Move the mouse or press a key to stay signed in.`); }
      // The maximum session time: warn before it ends (work cannot extend it - sign in again afterwards).
      if (endsAt && !endWarned && Date.now() >= endsAt - warnMin * 60000) { endWarned = true; if (typeof toast === 'function') toast(`Your session ends at ${new Date(endsAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. Save your work - you will need to sign in again.`); }
      if (endsAt && Date.now() >= endsAt) { clearInterval(idleTimer); idleTimer = null; showLogin(); err('Your session reached its maximum time. Please sign in again.'); return; }
      // Someone is using the screen without saving anything: keep the server session alive (every 5 minutes).
      if (idle < 5 * 60000 && Date.now() - lastPing > 5 * 60000) { lastPing = Date.now(); try { await fetch('/api/auth/me', { credentials: 'include' }); } catch (_) {} }
    }, 15000);
  };
  // Start the watch after any sign-in (boot is app.js's start-up function).
  const origBoot = window.boot;
  if (typeof origBoot === 'function') {
    window.boot = async function () {
      const r = await origBoot.apply(this, arguments);
      if (!idleTimer) { try { const me = await fetch('/api/auth/me', { credentials: 'include' }).then((x) => x.json()); if (me && me.session) window.startIdleWatch(me.session.idle_minutes, me.session); } catch (_) {} }
      return r;
    };
  }

  // ---------------------------------------------------------------- 5. sign out everywhere
  window.signOutEverywhere = async function () {
    if (!window.confirm('Sign out of the CRM on every computer and phone, including this one?')) return;
    try { await post('/auth/logout-all', {}); } catch (_) {}
    location.reload();
  };

  // ---------------------------------------------------------------- 4. Setup > Security & sign-in
  const MODE_TEXT = { off: 'Off: password only (users marked "MFA required" still get a code)', privileged: 'Managers and finance: Super Admin, CRM Admin, Sales Head / Director, State Head, Accounts, HR, Management', all: 'Everyone (recommended)' };
  const when = (t) => (t ? new Date(Number(t)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  const device = (ua) => { const u = String(ua || ''); const b = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'Browser'; const o = /Windows/.test(u) ? 'Windows' : /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : ''; return o ? `${b} on ${o}` : b; };
  async function loadSecurity() {
    const root = $('secRoot'); if (!root) return;
    let p; let sess;
    let loc = null;
    try { p = await api('/auth/security/policy'); sess = await api('/auth/security/sessions'); loc = await api('/attendance/location/settings').catch(() => null); }
    catch (e) { root.innerHTML = `<p class="sec-note">${esc(e.message || 'Only the Super Admin can change security settings.')}</p>`; return; }
    const pol = p.policy;
    root.innerHTML = `<h2 class="sec-h">Security &amp; sign-in</h2>
      <p class="sec-note">E-mail on this server: <b>${p.email_available ? 'configured: security codes can be sent' : 'not configured: security codes cannot be sent'}</b>.</p>
      <fieldset class="sec-box"><legend>Security code at sign-in (sent to the user's e-mail)</legend>
        ${p.otp_modes.map((m) => `<label class="sec-row"><input type="radio" name="secMode" value="${m}" ${pol.otp_mode === m ? 'checked' : ''} ${m !== 'off' && !p.email_available ? 'disabled' : ''}> ${esc(MODE_TEXT[m] || m)}</label>`).join('')}
        <label class="sec-field">Trust a browser for (days, 0 = always ask for the code)<input type="number" id="secTrust" min="0" max="90" value="${pol.trusted_device_days}"></label>
        <div id="secTest" class="sec-test" hidden>
          <p class="sec-note">To switch codes on, first prove that you receive them: a test code goes to your own e-mail.</p>
          <button type="button" class="btn btn-secondary" id="secSendTest">Send me a test code</button>
          <input type="text" id="secTestCode" inputmode="numeric" maxlength="7" placeholder="6-digit test code">
        </div>
      </fieldset>
      <fieldset class="sec-box"><legend>Sessions</legend>
        <p class="sec-note">Everyone is signed out after the idle time and must sign in again after the maximum time. Nobody can switch these off, including the Super Admin; the limits below stay within fixed minimum and maximum values.</p>
        <label class="sec-field">Normal accounts: sign out after this many minutes without use (5-480)<input type="number" id="secIdle" min="5" max="480" value="${pol.idle_minutes}"></label>
        <label class="sec-field">Normal accounts: sign in again at the latest this many hours after signing in (1-72)<input type="number" id="secAbs" min="1" max="72" value="${pol.absolute_hours}"></label>
        <label class="sec-field">Privileged accounts: minutes without use (5-240, not more than normal)<input type="number" id="secPIdle" min="5" max="240" value="${pol.privileged_idle_minutes}"></label>
        <label class="sec-field">Privileged accounts: maximum hours (1-24, not more than normal)<input type="number" id="secPAbs" min="1" max="24" value="${pol.privileged_absolute_hours}"></label>
        <p class="sec-note">Privileged accounts: ${esc((p.privileged_tiers || []).map((t) => t.replace(/_/g, ' ')).join(', '))}.</p>
        <label class="sec-field">Warn this many minutes before the automatic sign-out (1-10)<input type="number" id="secWarn" min="1" max="10" value="${pol.warn_minutes}"></label>
        <label class="sec-row"><input type="checkbox" id="secRelogin" ${pol.relogin_on_role_change !== false ? 'checked' : ''}> When a person's role changes, sign them out so they sign in again with the new role</label>
        <label class="sec-row"><input type="checkbox" id="secAlerts" ${pol.alert_emails ? 'checked' : ''}> E-mail the user about a password change or reset, a locked account and a sign-in from a new browser</label>
      </fieldset>
      ${loc ? `<fieldset class="sec-box"><legend>Field staff live location</legend>
        <label class="sec-row"><input type="checkbox" id="secLocOn" ${loc.enabled ? 'checked' : ''}> Record the location of Sales / Service Engineers, Inside Sales and AMC coordinators while they are checked in and working</label>
        <p class="sec-note">Each person is asked for consent once and can stop sharing from the user menu. Nothing is recorded on a break, after check-out or before check-in. Managers see the last location today in Team status.</p>
        <label class="sec-field">One reading every (minutes)<input type="number" id="secLocInt" min="2" max="60" value="${loc.interval_minutes}"></label>
        <label class="sec-field">Keep readings for (days)<input type="number" id="secLocKeep" min="1" max="90" value="${loc.retention_days}"></label></fieldset>` : ''}
      <div class="sec-actions"><button type="button" class="btn btn-primary" id="secSave">Save</button><span id="secMsg" class="sec-note"></span></div>
      <h3 class="sec-h3">Signed-in sessions (${sess.sessions.length})</h3>
      <div class="sec-table-wrap"><table class="sec-table"><thead><tr><th>User</th><th>Device</th><th>IP</th><th>Signed in</th><th>Last used</th><th>Code</th><th></th></tr></thead><tbody>
      ${sess.sessions.map((s) => `<tr><td><b>${esc(s.user_name || '')}</b><div class="sec-sub">${esc(s.user_email || '')}</div></td><td>${esc(device(s.user_agent))}</td><td>${esc(s.ip || '')}</td><td>${when(s.created_at)}</td><td>${when(s.last_seen_at)}</td><td>${s.mfa ? 'Yes' : 'No'}</td>
        <td>${s.current ? '<span class="sec-sub">This session</span>' : `<button type="button" class="btn btn-ghost btn-xs" data-end="${esc(s.user_id)}">Sign this user out everywhere</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="sec-sub">No active sessions.</td></tr>'}
      </tbody></table></div>`;
    let testId = null;
    const mode = () => (root.querySelector('input[name="secMode"]:checked') || {}).value;
    const syncTest = () => { $('secTest').hidden = !(pol.otp_mode === 'off' && mode() && mode() !== 'off'); };
    root.querySelectorAll('input[name="secMode"]').forEach((r) => { r.onchange = syncTest; }); syncTest();
    $('secSendTest').onclick = async () => {
      try { const r = await api('/auth/security/policy/test-code', { method: 'POST', body: {} }); testId = r.challenge_id; $('secMsg').textContent = `Test code sent to ${r.email_hint}.`; $('secTestCode').focus(); }
      catch (e) { $('secMsg').textContent = e.message; }
    };
    $('secSave').onclick = async () => {
      const body = { otp_mode: mode(), trusted_device_days: $('secTrust').value, idle_minutes: $('secIdle').value, absolute_hours: $('secAbs').value, privileged_idle_minutes: $('secPIdle').value, privileged_absolute_hours: $('secPAbs').value, warn_minutes: $('secWarn').value, relogin_on_role_change: $('secRelogin').checked, alert_emails: $('secAlerts').checked };
      if (!$('secTest').hidden) { body.test_challenge_id = testId; body.test_code = ($('secTestCode').value || '').replace(/\s/g, ''); }
      try {
        const r = await api('/auth/security/policy', { method: 'PUT', body });
        if ($('secLocOn')) await api('/attendance/location/settings', { method: 'PUT', body: { enabled: $('secLocOn').checked, interval_minutes: $('secLocInt').value, retention_days: $('secLocKeep').value } });
        $('secMsg').textContent = (r.sessions_ended ? `Saved. ${r.sessions_ended} other session(s) were signed out and will need the code next time.` : 'Saved.') + (r.sessions_shortened ? ` ${r.sessions_shortened} open session(s) now end sooner under the new maximum.` : '');
        if (typeof toast === 'function') toast('Security settings saved', 'ok');
        try { const me = await fetch('/api/auth/me', { credentials: 'include' }).then((x) => x.json()); if (me && me.session) window.startIdleWatch(me.session.idle_minutes, me.session); } catch (_) { /* next sign-in */ }
        loadSecurity();
      } catch (e) { $('secMsg').textContent = e.message; }
    };
    root.querySelectorAll('[data-end]').forEach((b) => { b.onclick = async () => {
      if (!window.confirm('Sign this user out on every device? They will need to sign in again.')) return;
      try { await api(`/auth/users/${encodeURIComponent(b.dataset.end)}/end-sessions`, { method: 'POST', body: {} }); if (typeof toast === 'function') toast('User signed out everywhere', 'ok'); loadSecurity(); }
      catch (e) { if (typeof toast === 'function') toast(e.message); }
    }; });
  }
  const original = window.switchSetupPanel;
  if (typeof original === 'function' && !original.__sec) {
    window.switchSetupPanel = function (panelId) { const r = original.apply(this, arguments); if (panelId === 'setup-panel-security') loadSecurity(); return r; };
    window.switchSetupPanel.__sec = true;
    Object.keys(original).forEach((k) => { if (k.startsWith('__')) window.switchSetupPanel[k] = original[k]; });
  }
  window.loadSecuritySettings = loadSecurity;
  wireLogin();
})();
