/* Automatic day plan of the Sales Engineer (18 Dec 2026, Batch 4; server: services/se-day-plan.js, /api/se-workboard/...).
 *  1. "Today's plan" on My Day: what to do next, in order and with times. Drawn inside the My Day board (se-flow-ui.js
 *     calls seDayPlan.mount). The engineer can put one item first or last for today; due dates never change.
 *  2. "Start calling" follows the same order (se-calls-ui.js calls seDayPlan.sort).
 *  3. "Your day" after check-out: the summary is already made and saved; a note is optional.
 *  4. One Sales Engineer's plan for their managers (openMember, server: services/se-control.js): view, put a customer first.
 * Nothing here sends a message to a customer. Loaded after app.js and before se-flow-ui.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isSe = () => typeof currentUser !== 'undefined' && !!currentUser && ['sales_engineer', 'sales_executive'].includes(currentUser.tier);
  const SHORT = 6; // items shown before "Show all"
  const st = { plan: null, owner: null, at: 0, loading: null, error: '', all: false, busy: false, act: null };
  const clock = (ms) => (ms ? new Date(Number(ms)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
  const day = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
  const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

  async function load(force) {
    if (!isSe()) { st.plan = null; return null; }
    if (st.owner !== currentUser.id) { st.plan = null; st.at = 0; st.all = false; st.owner = currentUser.id; }
    if (st.loading) return st.loading;
    if (!force && st.plan && Date.now() - st.at < 30000) return st.plan;
    st.loading = api('/se-workboard/plan').then((p) => { st.plan = p; st.at = Date.now(); st.error = ''; return p; })
      .catch((e) => { st.error = (e && e.message) || 'Could not load your plan'; return st.plan; })
      .finally(() => { st.loading = null; draw(); });
    return st.loading;
  }

  /** One plan row. `mine` = the engineer's own plan (buttons); managers see the same row without buttons. */
  function row(i, mine, extra = '', under = '') {
    const tags = [`<span class="dp-tag g-${esc(i.group)}">${esc(i.group_label)}</span>`];
    if (i.first_contact_overdue) tags.push('<span class="dp-tag late">First contact overdue</span>');
    else if (i.carried_over) tags.push(`<span class="dp-tag late">Carried over since ${esc(day(i.since))}</span>`);
    else if (i.late) tags.push('<span class="dp-tag late">Overdue</span>');
    if (i.hot) tags.push('<span class="dp-tag late">HOT</span>');
    if (i.overflow && !i.all_late) tags.push('<span class="dp-tag grey">If time is left today</span>');
    if (i.asked_by) tags.push(`<span class="dp-tag asked">${mine ? `${esc(i.asked_by.name)} asks: first` : 'Put first'}${i.asked_by.reason ? `: ${esc(i.asked_by.reason)}` : ''}</span>`);
    else if (i.moved) tags.push(`<span class="dp-tag grey">${i.moved === 'first' ? 'You put this first' : 'You moved this to the end'}</span>`);
    const name = esc(i.customer);
    const btns = !mine ? (extra ? `<span class="dp-acts">${extra}</span>` : '') : `<span class="dp-acts"><button type="button" class="sf-btn" data-dp-open="${esc(i.key)}">${esc(i.button || 'Open')}</button>
      ${i.asked_by ? '' : i.moved ? `<button type="button" class="dp-link" data-dp-move="auto" data-key="${esc(i.key)}" aria-label="Automatic order for ${name}">Automatic order</button>`
        : `${i.position > 1 ? `<button type="button" class="dp-link" data-dp-move="first" data-key="${esc(i.key)}" aria-label="Do ${name} first">Do first</button>` : ''}<button type="button" class="dp-link" data-dp-move="later" data-key="${esc(i.key)}" aria-label="Do ${name} later today">Later today</button>`}</span>`;
    return `<li class="dp-row${mine && i.position === 1 ? ' now' : ''}" data-dp-key="${esc(i.key)}"><span class="dp-time">${i.from && !i.overflow ? esc(clock(i.from)) : `${i.position}.`}</span>
      <span class="dp-main"><b>${name}</b>${i.company && i.company !== i.customer ? ` <small>${esc(i.company)}</small>` : ''}<span class="dp-what">${esc(i.action)}</span><span class="dp-tags">${tags.join('')}</span></span>${btns}${under}</li>`;
  }
  const waitingHtml = (p, mine) => ((p.waiting || []).length ? `<details class="dp-wait"><summary>Waiting for others (${p.waiting.length})${mine ? ': nothing for you to do now' : ''}</summary><ul>${p.waiting.map((w) => `<li><b>${esc(w.customer)}</b>: ${esc(w.reason)}</li>`).join('')}</ul></details>` : '');

  function headline(p) {
    if (p.day_off) return `Today is ${esc(p.day_off)}. This is what waits for you; nothing is expected today.`;
    if (p.checked_out) return 'You have checked out. What is still open comes first on your next working day.';
    const bits = [many(p.total, 'thing to do', 'things to do')];
    if (p.carried_over) bits.push(`${p.carried_over} carried over`);
    if (p.done_today) bits.push(`${many(p.done_today, 'customer', 'customers')} done today`);
    return `${bits.join(' · ')}.${p.checked_in ? '' : ' <b>Check in to start.</b>'}`;
  }

  function draw() {
    const el = $('sfPlan'); if (!el) return;
    const p = st.plan;
    if (!isSe() || (p && p.enabled === false)) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    if (!p) { el.innerHTML = st.error ? `<div class="dp sf-err" role="alert">${esc(st.error)} <button type="button" class="sf-btn sf-btn-ghost" id="dpRetry">Try again</button></div>` : '<div class="dp" role="status">Planning your day…</div>'; const r = $('dpRetry'); if (r) r.onclick = () => { st.error = ''; draw(); load(true); }; return; }
    const late = p.overflow === p.total; // after office hours: the line under the plan says it once
    const shown = (st.all ? p.items : p.items.slice(0, SHORT)).map((i) => ({ ...i, all_late: late }));
    el.innerHTML = `<section class="dp" aria-label="Today's plan">
      <div class="dp-head"><div><h2>Today's plan</h2><p>${headline(p)}</p></div></div>
      ${p.items.length ? `<ol class="dp-list">${shown.map((i) => row(i, true)).join('')}</ol>` : `<p class="sf-empty">${p.done_today ? 'Everything planned for today is done.' : 'Nothing is due today. New enquiries appear here as soon as they are assigned to you.'}</p>`}
      ${p.items.length > SHORT ? `<button type="button" class="dp-link dp-all" id="dpAll" aria-expanded="${st.all}">${st.all ? 'Show less' : `Show all ${p.items.length}`}</button>` : ''}
      ${p.overflow && !p.day_off && !p.checked_out ? `<p class="dp-note">${many(p.overflow, 'item does', 'items do')} not fit before ${esc(p.office.end)}. ${p.overflow === 1 ? 'It stays' : 'They stay'} open and ${p.overflow === 1 ? 'moves' : 'move'} to your next working day.</p>` : ''}
      ${p.no_next_step ? `<p class="dp-note">${many(p.no_next_step, 'customer has', 'customers have')} no next date. Open ${p.no_next_step === 1 ? 'it' : 'them'} in the list below and log the call to set one.</p>` : ''}
      ${waitingHtml(p, true)}</section>`;
    const all = $('dpAll'); if (all) all.onclick = () => { st.all = !st.all; draw(); };
    el.querySelectorAll('[data-dp-open]').forEach((b) => { b.onclick = () => open(b.dataset.dpOpen); });
    el.querySelectorAll('[data-dp-move]').forEach((b) => { b.onclick = () => move(b.dataset.key, b.dataset.dpMove); });
  }
  function open(key) {
    const i = st.plan && st.plan.items.find((x) => x.key === key); if (!i) return;
    if (i.do === 'visits') { const v = $('seNavVisits'); if (v) v.click(); return; }
    if (st.act) st.act(i.do, i.lead_id, i.design_id);
  }
  async function move(key, position) {
    if (st.busy) return; st.busy = true;
    try { st.plan = await api('/se-workboard/plan/move', { method: 'POST', body: { key, position } }); st.at = Date.now(); }
    catch (e) { if (typeof toast === 'function') toast(e.message || 'Could not change the order'); if (e.status === 404) await load(true); }
    st.busy = false; draw();
    const b = [...document.querySelectorAll('#sfPlan [data-dp-move]')].find((x) => x.dataset.key === key); if (b) b.focus();
  }

  /** Puts rows ({ lead_id }) into plan order; customers that are not in the plan keep their order after it. */
  function sort(rows) {
    if (!st.plan || st.plan.enabled === false || st.owner !== (currentUser && currentUser.id)) return rows;
    const pos = new Map(st.plan.items.filter((i) => i.kind === 'lead').map((i) => [String(i.lead_id), i.position]));
    const at = (r) => pos.get(String(r.lead_id)) || 1e6;
    return rows.map((r, n) => [r, n]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((x) => x[0]);
  }

  // ---------------------------------------------------------------------------------------------------- small window
  function box(id, title, html, onClose) {
    const old = $(id); if (old) old.remove(); const back = document.activeElement;
    const w = document.createElement('div'); w.id = id; w.className = 'dp-over';
    w.innerHTML = `<div class="dp-box" role="dialog" aria-modal="true" aria-labelledby="${id}H"><h3 id="${id}H">${title}</h3>${html}</div>`;
    const close = () => { w.remove(); document.removeEventListener('keydown', key); if (back && back.focus && document.contains(back)) back.focus(); if (onClose) onClose(); };
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close(); }; // a window opened on top closes first
    document.addEventListener('keydown', key); document.body.appendChild(w);
    w.querySelectorAll('[data-dp-close]').forEach((b) => { b.onclick = close; });
    return { w, close };
  }
  const figures = (s) => `<dl class="dp-figs">${[['Call attempts', s.call_attempts], ['Customers reached', s.customers_reached], ['Quotations sent', s.quotations_sent], ['Visits done', s.visits_done], [s.saved_by ? 'Carried over' : 'Still open', s.carried]].map(([l, n]) => `<div><dt>${l}</dt><dd>${Number(n) || 0}</dd></div>`).join('')}</dl>`;

  /** The day summary after check-out. signOut: shown by "Check out & log out"; resolves when closed, or by itself after 2 minutes. */
  function showDay(s, { signOut = false } = {}) {
    let done; const closed = new Promise((r) => { done = r; });
    const { w, close } = box('dpDay', 'Your day', `<p>${esc(s.text)}</p>${figures(s)}
      ${s.carried ? `<p class="dp-note">Still open: ${esc((s.carried_customers || []).join(', '))}${s.carried > (s.carried_customers || []).length ? ` and ${s.carried - (s.carried_customers || []).length} more` : ''}. They come first on your next working day.</p>` : ''}
      <label for="dpNote">Anything your manager should know? <small>(optional)</small></label><textarea id="dpNote" rows="2" maxlength="500">${esc(s.note || '')}</textarea>
      <p class="dp-note" id="dpDayMsg" role="status">This summary is already saved. There is no report to write.</p>
      <div class="dp-foot"><button type="button" class="sf-btn" id="dpDayDone">${signOut ? 'Done, log out' : 'Done'}</button></div>`, () => done());
    if (signOut) setTimeout(() => done(), 120000);
    $('dpDayDone').focus();
    $('dpDayDone').onclick = async () => {
      const note = $('dpNote').value.trim(); const b = $('dpDayDone');
      if (note === (s.note || '')) { close(); return; }
      b.disabled = true;
      try { await api('/se-workboard/day/note', { method: 'PUT', body: { note } }); close(); if (typeof toast === 'function') toast('Note saved', 'ok'); }
      catch (e) { b.disabled = false; const m = w.querySelector('#dpDayMsg'); m.className = 'sf-err'; m.textContent = e.message || 'Could not save the note'; }
    };
    return closed;
  }

  /** One engineer's plan for their manager (services/se-control.js): put a customer first with a reason, take it back, view it. */
  async function openMember(id, name, onChange) {
    let changed = false;
    const { w } = box('dpMember', `Today's plan: ${esc(name || 'Sales Engineer')}`, '<div id="dpMemberBody" role="status">Loading…</div><div class="dp-foot"><button type="button" class="sf-btn sf-btn-ghost" data-dp-close>Close</button></div>', () => { if (changed && onChange) onChange(); });
    w.querySelector('[data-dp-close]').focus();
    const body = w.querySelector('#dpMemberBody'); let asking = '';
    const paint = (d) => {
      const p = d.plan; const s = d.summary || {}; const may = d.can && d.can.priority;
      const acts = (i) => `${i.kind === 'lead' && typeof window.tpEnquiryView === 'function' ? `<button type="button" class="dp-link" data-dp-view="${esc(i.lead_id)}" aria-label="View ${esc(i.customer)}">View</button>` : ''}${!may ? '' : i.asked_by ? `<button type="button" class="dp-link" data-dp-back="${esc(i.key)}" aria-label="Take back: ${esc(i.customer)} first">Take back</button>` : `<button type="button" class="dp-link" data-dp-ask="${esc(i.key)}" aria-label="Put ${esc(i.customer)} first">Put first</button>`}`;
      const ask = (i) => (asking !== i.key ? '' : `<form class="dp-ask" data-dp-askform><label for="dpWhy">Why first today? The Sales Engineer sees this.</label><input id="dpWhy" maxlength="200" placeholder="For example: they decide today" autocomplete="off"><button type="submit" class="sf-btn">Put first</button><button type="button" class="sf-btn sf-btn-ghost" data-dp-askno>Cancel</button><span class="sf-err" role="alert"></span></form>`);
      body.innerHTML = p.enabled === false ? '<p>The automatic day plan is switched off (Super Admin, Operations rules).</p>'
        : `<p>${p.day_off ? `Today is ${esc(p.day_off)}.` : p.checked_out ? 'Checked out.' : p.checked_in ? 'Checked in and working.' : 'Not checked in yet.'} ${many(p.total, 'thing', 'things')} still to do, ${p.late} late.</p>${figures(s)}${s.note ? `<p><b>Note:</b> ${esc(s.note)}</p>` : ''}
          ${p.items.length ? `<ol class="dp-list">${p.items.map((i) => row({ ...i, moved: i.asked_by ? i.moved : null, all_late: p.overflow === p.total }, false, acts(i), ask(i))).join('')}</ol>` : '<p class="sf-empty">Nothing is open for today.</p>'}${waitingHtml(p, false)}<p class="dp-note">${may ? `Up to ${d.max_first} customers can be put first. Due dates do not change.` : 'The plan follows the open work by itself.'}</p>`;
      body.querySelectorAll('[data-dp-view]').forEach((b) => { b.onclick = () => window.tpEnquiryView(b.dataset.dpView, { onChange: () => { changed = true; load(); } }); });
      body.querySelectorAll('[data-dp-ask]').forEach((b) => { b.onclick = () => { asking = b.dataset.dpAsk; paint(d); body.querySelector('#dpWhy').focus(); }; });
      const send = async (key, on, reason) => { const r = await api(`/se-control/${encodeURIComponent(id)}/priority`, { method: 'POST', body: { key, on, reason } }); changed = true; asking = ''; paint(r); if (typeof toast === 'function') toast(on ? `${name || 'The Sales Engineer'} has been told` : 'Back to the automatic order', 'ok'); };
      body.querySelectorAll('[data-dp-back]').forEach((b) => { b.onclick = async () => { b.disabled = true; try { await send(b.dataset.dpBack, false); } catch (e) { b.disabled = false; if (typeof toast === 'function') toast(e.message || 'Could not change the order', 'error'); } }; });
      const f = body.querySelector('[data-dp-askform]');
      if (f) { f.querySelector('[data-dp-askno]').onclick = () => { asking = ''; paint(d); };
        f.onsubmit = async (e) => { e.preventDefault(); const b = f.querySelector('[type=submit]'); b.disabled = true; try { await send(asking, true, f.querySelector('#dpWhy').value); } catch (er) { b.disabled = false; f.querySelector('.sf-err').textContent = er.message || 'Could not save'; } }; }
    };
    const load = async () => { try { paint(await api(`/se-control/${encodeURIComponent(id)}`)); } catch (e) { body.innerHTML = `<p class="sf-err">${esc(e.message || 'Could not load the plan')}</p>`; } };
    await load();
  }

  // Every successful check-in / check-out (app.js api()) is announced once; the plan and the summary follow it.
  window.addEventListener('tp:attendance', (e) => {
    const { path, data } = e.detail || {}; if (!isSe()) return;
    st.at = 0; if ($('sfPlan')) load(true);
    if (path === '/attendance/check-out' && data && data.day_summary) showDay(data.day_summary);
  });

  window.seDayPlan = { load, draw, sort, openMember, box, showDay, stale: () => { st.at = 0; }, mount: (act) => { st.act = act; draw(); load(false); } };
})();
