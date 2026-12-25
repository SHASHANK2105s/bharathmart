/* Sales Engineers: the managers' and IT's controls over the Sales Engineer panel (19 Dec 2026).
 * One screen for all of them, window.seControl.render(host): State Head and Branch Head (Workforce), Sales Manager (tab
 * "Sales Engineers"), Super Admin (Control Centre, panel 2.6, with the rules) and IT Administration (is it working).
 * The server (/api/se-control, services/se-control.js) decides who sees and may do what; this file only draws it. */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
  const say = (t, tone) => { if (typeof toast === 'function') toast(t, tone || 'ok'); };
  const TONE = { Working: 'ok', 'Checked out': 'grey', 'Day off': 'grey', 'Not checked in': 'warn' };
  const PERIOD = { today: 'Today', week: 'Last 7 days', month: 'Last 30 days' };
  const st = { period: 'today', state: '' };

  async function render(host) {
    if (!host) return;
    if (!host.querySelector('.sec')) host.innerHTML = '<div class="sec" role="status">Loading the Sales Engineers…</div>';
    const draw = host.__sec = Symbol('draw'); // a slower, older answer never replaces a newer one
    let d; try { d = await api(`/se-control?${new URLSearchParams({ period: st.period, ...(st.state ? { state: st.state } : {}) })}`); } catch (e) { if (host.__sec === draw) { host.innerHTML = `<div class="sec sec-err" role="alert">${esc((e && e.message) || 'Could not load the Sales Engineers')} <button type="button" class="sec-btn" data-sec-retry>Try again</button></div>`; host.querySelector('[data-sec-retry]').onclick = () => render(host); } return; }
    if (host.__sec !== draw || !document.contains(host)) return;
    if (d.view === 'it') itView(host, d); else managerView(host, d);
  }

  // ------------------------------------------------------------------------------------ State / Branch Head, Sales Manager, Super Admin
  function managerView(host, d) {
    const t = d.totals; const seg = Object.entries(PERIOD).map(([k, l]) => `<button type="button" class="${d.period === k ? 'on' : ''}" data-sec-period="${k}" aria-pressed="${d.period === k}">${l}</button>`).join('');
    const fig = (n, l, tone) => `<div class="sec-fig${tone ? ` ${tone}` : ''}"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
    const row = (x) => `<li class="sec-row" data-sec-id="${esc(x.id)}">
        <div class="sec-who"><b>${esc(x.name)}</b><span class="sec-pill ${TONE[x.status] || 'grey'}">${esc(x.status)}</span><small>${esc([x.branch, x.state].filter((v, i, a) => v && a.indexOf(v) === i).join(', '))}</small></div>
        <div class="sec-now">${x.attention.length ? x.attention.map((a) => `<span class="sec-att ${a.tone}">${esc(a.text)}</span>`).join('') : `<span class="sec-att ok">${x.planned ? 'On track' : 'Nothing waiting'}</span>`}
          <small>${d.plan_enabled ? `${many(x.planned, 'customer', 'customers')} still to do, ${x.done_today} done today${x.next ? `. Next: ${esc(x.next.customer)}` : ''}` : 'The automatic day plan is off'}</small></div>
        <div class="sec-res"><span><b>${x.calls}</b> ${x.calls === 1 ? 'call' : 'calls'}, <b>${x.reached}</b> reached</span><small>${x.results.length ? x.results.slice(0, 4).map((r) => `${esc(r.label)} <b>${r.count}</b>`).join(' · ') + (x.results.length > 4 ? ` · <span title="${esc(x.results.slice(4).map((r) => `${r.label} ${r.count}`).join(', '))}">${x.results.length - 4} more</span>` : '') : 'No calls in this period'}</small></div>
        <div class="sec-acts">${d.plan_enabled ? `<button type="button" class="sec-btn go" data-dayplan="${esc(x.id)}" data-name="${esc(x.name)}">Today's plan</button>` : ''}<button type="button" class="sec-btn" data-sec-note="${esc(x.id)}" data-name="${esc(x.name)}">Send a note</button></div></li>`;
    host.innerHTML = `<div class="sec">
      <div class="sec-head"><div><h2>Sales Engineers</h2><p>${d.items.length ? 'Who needs you is at the top. Open a plan to put a customer first.' : 'No Sales Engineer works in your area yet.'}</p></div>
        <div class="sec-ctl">${d.states.length ? `<label>State <select data-sec-state><option value="">All states</option>${d.states.map((s) => `<option${s === d.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>` : ''}<div class="sec-seg" role="group" aria-label="Calls in">${seg}</div></div></div>
      <div class="sec-figs">${fig(`${t.working} of ${t.engineers}`, 'working now')}${fig(t.need_attention, 'need attention', t.need_attention ? 'warn' : '')}${fig(t.late, 'customers late', t.late ? 'bad' : '')}${fig(t.calls, `calls ${d.period === 'today' ? 'today' : `in the ${PERIOD[d.period].toLowerCase()}`}`)}${fig(t.reached, 'calls answered')}</div>
      ${d.items.length ? `<ul class="sec-list">${d.items.map(row).join('')}</ul>` : ''}
      ${d.can.rules ? '<details class="sec-rules" data-sec-rules><summary>Rules for the Sales Engineer panel</summary><div data-sec-rulebox>Loading…</div></details>' : ''}</div>`;
    host.querySelectorAll('[data-sec-period]').forEach((b) => { b.onclick = () => { st.period = b.dataset.secPeriod; render(host); }; });
    const s = host.querySelector('[data-sec-state]'); if (s) s.onchange = () => { st.state = s.value; render(host); };
    host.querySelectorAll('[data-dayplan]').forEach((b) => { b.onclick = () => window.seDayPlan.openMember(b.dataset.dayplan, b.dataset.name, () => render(host)); });
    host.querySelectorAll('[data-sec-note]').forEach((b) => { b.onclick = () => note(b.dataset.secNote, b.dataset.name); });
    const r = host.querySelector('[data-sec-rules]'); if (r) r.ontoggle = () => { if (r.open) rulesBox(r.querySelector('[data-sec-rulebox]')); };
  }

  function note(id, name) {
    const { w, close } = window.seDayPlan.box('secNote', `Note to ${esc(name)}`, `<label for="secNoteText">Message</label><textarea id="secNoteText" rows="3" maxlength="500" placeholder="For example: please finish the Mysuru call-backs before lunch"></textarea>
      <p class="dp-note" id="secNoteMsg" role="status">It appears in their bell in the CRM. No e-mail or WhatsApp is sent.</p><div class="dp-foot"><button type="button" class="sf-btn sf-btn-ghost" data-dp-close>Cancel</button><button type="button" class="sf-btn" id="secNoteSend">Send note</button></div>`);
    w.querySelector('#secNoteText').focus();
    const b = w.querySelector('#secNoteSend');
    b.onclick = async () => {
      b.disabled = true;
      try { const r = await api(`/se-control/${encodeURIComponent(id)}/note`, { method: 'POST', body: { text: w.querySelector('#secNoteText').value } }); close(); say(`Note sent to ${r.to}`); }
      catch (e) { b.disabled = false; const m = w.querySelector('#secNoteMsg'); m.className = 'sf-err'; m.textContent = (e && e.message) || 'Could not send the note'; }
    };
  }

  // Super Admin: the same rules as Setup > Operations rules (one store, one guarded and audited route).
  const RULES = [['se_auto_day_plan', 'Plan each Sales Engineer’s day automatically'], ['se_guided_next_step', 'Show “Do now” in the customer window'], ['se_manager_priority', 'Managers may put a customer first for today']];
  async function rulesBox(box) {
    let r; try { r = (await api('/settings/ops-rules')).rules; } catch (e) { box.textContent = (e && e.message) || 'Could not load the rules'; return; }
    box.innerHTML = `${RULES.map(([k, l]) => `<label class="sec-check"><input type="checkbox" data-k="${k}"${r[k] !== false ? ' checked' : ''}> ${l}</label>`).join('')}
      <label class="sec-check">Send managers their team’s day at <input type="time" data-time min="16:00" max="22:59" value="${esc(r.se_team_summary_time || '')}"> <small>(empty = not sent)</small></label>
      <p><button type="button" class="sec-btn go" data-save>Save rules</button> <span role="status" data-msg></span></p>`;
    box.querySelector('[data-save]').onclick = async (e) => {
      const b = e.currentTarget; const m = box.querySelector('[data-msg]'); const body = { ...r, se_team_summary_time: box.querySelector('[data-time]').value }; box.querySelectorAll('[data-k]').forEach((c) => { body[c.dataset.k] = c.checked; });
      b.disabled = true; m.textContent = '';
      try { r = (await api('/settings/ops-rules', { method: 'PUT', body })).rules; m.textContent = 'Saved. It applies from now on.'; } catch (err) { m.textContent = (err && err.message) || 'Could not save'; }
      b.disabled = false;
    };
  }

  // ------------------------------------------------------------------------------------ IT Administrator
  function itView(host, d) {
    const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : 'not yet');
    host.innerHTML = `<div class="sec"><div class="sec-head"><div><h2>Sales Engineer panel</h2><p>Is it working for everyone? Customer details and results stay with the managers.</p></div><div class="sec-ctl"><button type="button" class="sec-btn" data-sec-again>Check again</button></div></div>
      <div class="sec-figs">${d.checks.map((c) => `<div class="sec-fig text${c.ok ? '' : ' bad'}"><span>${esc(c.label)}</span><b>${esc(c.text)}</b></div>`).join('')}</div>
      <h3>Accounts to put right <span>${d.blocked.length} of ${d.accounts}</span></h3>
      ${d.blocked.length ? `<ul class="sec-list">${d.blocked.map((x) => `<li class="sec-row it"><div class="sec-who"><b>${esc(x.name)}</b><small>${esc(x.state)}</small></div><div class="sec-now">${x.problems.map((p) => `<span class="sec-att warn">${esc(p)}</span>`).join('')}</div></li>`).join('')}</ul><p><button type="button" class="sec-btn go" data-sec-users>Open User &amp; Access Management</button></p>` : '<p class="sec-okline">Every Sales Engineer account can sign in and work.</p>'}
      <div class="sec-two"><div><h3>Automatic jobs</h3><ul class="sec-plain">${d.jobs.map((j) => `<li><b>${esc(j.name)}</b><span>${esc(j.state)}, last run ${esc(when(j.last_run))}${j.error ? `. ${esc(j.error)}` : ''}</span></li>`).join('') || '<li>No job information yet.</li>'}</ul></div>
        <div><h3>Rules now <span>changed by the Super Admin</span></h3><ul class="sec-plain">${d.rules.map((r) => `<li><b>${esc(r.label)}</b><span>${esc(r.value)}</span></li>`).join('')}</ul></div></div></div>`;
    host.querySelector('[data-sec-again]').onclick = () => render(host);
    const u = host.querySelector('[data-sec-users]'); if (u) u.onclick = () => { const b = document.querySelector('.it-admin-tab-btn[data-tab="users"]'); if (b) b.click(); };
  }

  window.seControl = { render };
})();
