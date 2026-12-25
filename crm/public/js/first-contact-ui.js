/* First-contact deadlines, reminders and escalation — shared screens (13 Dec 2026).
 *
 *  window.fcFollowups(box, opts)   Follow-up Monitoring table (owner's design reference): tabs, search, filters, navy table,
 *                                  level badges with the last reminder under them, Remind / Escalate / View, CSV, paging.
 *                                  Used by Inside Sales, Sales Manager / State Head / Branch Head and the Super Admin.
 *  window.fcSlaRules(box, opts)    Super Admin: "SLA, Reminders & Escalation Rules" (reason + audit on save).
 *  window.fcItAutomation(box)      IT Administrator: automation monitoring by panel (dropdown of all panels).
 *  #view-fcmon                     "Overdue first contact" page for Sales Manager / State Head / Branch Head.
 *
 * Customer contact outcomes are read-only everywhere here. Escalation is a notice, never a reassignment.
 */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = (o) => Object.entries(o || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const say = (t, bad) => { if (typeof window.toast === 'function') window.toast(t, bad ? 'error' : 'ok'); };
  const req = (path, opts) => window.api(path, opts);
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const IST = 5.5 * 3600000;
  const dt = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const day = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const dur = (ms) => { if (!ms || ms <= 0) return ''; const m = Math.round(ms / 60000); const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`; };
  const I = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    dl: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>', refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    alert: '<path d="M12 3 2 21h20z"/><path d="M12 10v4M12 18h.01"/>', play: '<path d="m7 4 13 8-13 8z"/>', redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>',
  };
  const ic = (n, s = 16) => `<svg class="fc-ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || ''}</svg>`;
  const LV_TONE = { sales_manager: 'blue', state_head: 'amber', super_admin: 'red' };
  const LV_TEXT = { sales_manager: 'Level 1 – Sales Manager', state_head: 'Level 2 – State Head', super_admin: 'Level 3 – Super Admin' };

  // Small modal (reason / note). Resolves the trimmed text or null.
  function ask(title, label, min, okLabel) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'fc-ov';
      ov.innerHTML = `<form class="fc-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><label class="fc-lbl">${esc(label)}<textarea name="t" rows="3" required minlength="${min}"></textarea></label>
        <p class="fc-hint">At least ${min} characters. Internal notice only: the customer is not contacted and the enquiry stays with its Sales Engineer.</p>
        <div class="fc-modal-act"><button type="button" class="fc-btn" data-x>Cancel</button><button class="fc-btn fc-btn-primary">${esc(okLabel)}</button></div></form>`;
      document.body.appendChild(ov);
      const done = (v) => { ov.remove(); resolve(v); };
      ov.querySelector('[data-x]').onclick = () => done(null);
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      ov.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(e.currentTarget.elements.t.value.trim()); };
      ov.querySelector('textarea').focus();
    });
  }
  function showHistory(h) {
    const ov = document.createElement('div'); ov.className = 'fc-ov';
    const cyc = (h.cycles || []).map((c) => `<section class="fc-hcyc"><h4>${esc(c.engineer || '—')} · assigned ${dt(c.assigned_at)} · deadline ${dt(c.deadline_at)} · <span class="fc-pill fc-pill-${c.status === 'overdue' ? 'red' : /contacted/.test(c.status) ? 'green' : 'grey'}">${esc(String(c.status).replace(/_/g, ' '))}</span></h4>
      ${c.events.length ? `<ol class="fc-tl">${c.events.map((e) => `<li><b>${esc(e.what)}</b> · ${dt(e.at)}${e.to ? ` · to ${esc(e.to)}` : ''}${e.by && e.by !== 'Automatic' ? ` · by ${esc(e.by)}` : ''}${e.delivery && e.delivery !== 'sent' ? ` · <span class="fc-pill fc-pill-amber">${esc(e.delivery)}</span>` : ''}${e.reason ? `<br><small>${esc(e.reason)}</small>` : ''}</li>`).join('')}</ol>` : '<p class="fc-hint">No reminders or escalations for this assignment.</p>'}</section>`).join('');
    ov.innerHTML = `<div class="fc-modal fc-modal-wide" role="dialog" aria-modal="true" aria-label="History"><h3>${esc(h.lead_id)} · ${esc(h.customer)} — reminders & escalations</h3>${cyc || '<p class="fc-hint">No first-contact deadline recorded for this enquiry.</p>'}<div class="fc-modal-act"><button type="button" class="fc-btn fc-btn-primary" data-x>Close</button></div></div>`;
    document.body.appendChild(ov);
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') ov.remove(); });
    ov.querySelector('[data-x]').focus();
  }
  function openLead(id) {
    const u = me();
    if (u && u.tier === 'inside_sales' && typeof window.deskOpenLead === 'function') return window.deskOpenLead(id);
    if (typeof window.openLeadActions === 'function') return window.openLeadActions(id);
    if (typeof window.openEnquiry === 'function') return window.openEnquiry(id);
    return null;
  }

  /* ================================================================== Follow-up Monitoring */
  // opts: { listUrl, actionBase, historyUrl(id), csvUrl, title, sub, tab, lockLevel, compact }
  function fcFollowups(box, opts = {}) {
    const o = { listUrl: '/first-contact/followups', actionBase: '/first-contact/leads', csvUrl: '/api/first-contact/followups.csv', title: 'Follow-up Monitoring',
      sub: 'Track Sales Engineer follow-ups and first contact on sales enquiries.', ...opts };
    const st = box._fc || (box._fc = { tab: o.tab || 'overdue', search: '', engineer: '', state: '', from: '', to: '', level: o.lockLevel || '', page: 1, size: 10, draft: null });
    let seq = 0;
    async function render() {
      const my = ++seq;
      if (!box.querySelector('.fc-wrap')) box.innerHTML = '<div class="fc-wrap"><div class="fc-loading">Loading…</div></div>';
      let d;
      try { d = await req(`${o.listUrl}?${qs({ tab: st.tab, search: st.search, engineer: st.engineer, state: st.state, from: st.from, to: st.to, level: st.level, page: st.page, size: st.size })}`); }
      catch (e) { if (my === seq) box.innerHTML = `<div class="fc-wrap"><div class="fc-error">${ic('alert')} ${esc(e.message || 'Could not load the follow-ups.')} <button type="button" class="fc-btn" data-retry>Try again</button></div></div>`; const r = box.querySelector('[data-retry]'); if (r) r.onclick = render; return; }
      if (my !== seq) return;
      const completed = d.tab === 'completed';
      const f = d.filters || {};
      const head = completed
        ? ['#', 'Enquiry No.', 'Customer', 'State / City', 'Product', 'Sales Engineer', 'Contact date', 'Contact', 'Outcome (read-only)', 'Action']
        : ['#', 'Enquiry No.', 'Customer', 'State / City', 'Product', 'Assigned SE', 'Follow-up date', 'Overdue duration', 'Deadline / Next escalation', 'Escalation level', 'Last contact status', 'Actions'];
      const lvCell = (r) => {
        const badge = r.level ? `<span class="fc-badge fc-badge-${LV_TONE[r.level]}">${esc(LV_TEXT[r.level])}</span>` : (r.kind === 'first_contact' ? '<span class="fc-badge fc-badge-grey">Not escalated</span>' : '<span class="fc-muted">—</span>');
        const rem = r.last_reminder_at ? `<div class="fc-sub">${ic('bell', 12)} Last reminder ${dt(r.last_reminder_at)}${r.last_reminder_by ? ` · ${esc(r.last_reminder_by)}` : ''}</div>` : '<div class="fc-sub">No reminder yet</div>';
        return badge + rem;
      };
      const deadlineCell = (r) => {
        if (r.kind !== 'first_contact') return '<span class="fc-muted">Follow-up task</span>';
        const nx = r.final ? '<div class="fc-sub">Final level reached</div>' : r.next_escalation_at ? `<div class="fc-sub">Next: ${esc(r.next_level_label || 'next level')} at ${dt(r.next_escalation_at)}</div>` : (r.first_overdue ? '<div class="fc-sub">No automatic escalation scheduled</div>' : '');
        return `${dt(r.deadline_at)}${nx}`;
      };
      const actions = (r) => `<div class="fc-acts">
        ${r.can_remind ? `<button type="button" class="fc-act fc-act-blue" data-remind="${esc(r.lead_id)}" title="Send an internal reminder to ${esc(r.engineer)}">${ic('bell', 14)} Remind</button>` : ''}
        ${r.kind === 'first_contact' && d.can.escalate ? `<button type="button" class="fc-act fc-act-red" data-esc="${esc(r.lead_id)}" ${r.can_escalate ? '' : `disabled title="${esc(r.escalate_why_not || '')}"`}>${ic('up', 14)} Escalate</button>` : ''}
        <button type="button" class="fc-act" data-view="${esc(r.lead_id)}" title="Open the enquiry">${ic('eye', 14)} View</button>
        ${r.kind === 'first_contact' ? `<button type="button" class="fc-link" data-hist="${esc(r.lead_id)}">History</button>` : ''}</div>`;
      const pillCell = (lc) => `<span class="fc-pill fc-pill-${esc(lc.tone)}">${esc(lc.label)}</span>${lc.at ? `<div class="fc-sub">${dt(lc.at)}${lc.by ? ` · ${esc(lc.by)}` : ''}</div>` : ''}`;
      const rows = d.rows.map((r, i) => (completed
        ? `<tr><td>${(d.page - 1) * d.size + i + 1}</td><td><button type="button" class="fc-id" data-view="${esc(r.lead_id)}">${esc(r.lead_id)}</button></td><td>${esc(r.customer)}</td><td>${esc([r.state, r.city].filter(Boolean).join(' / ') || '—')}</td><td>${esc(r.product || '—')}</td><td>${esc(r.engineer || '—')}</td><td>${dt(r.at)}</td><td>${esc(r.type || '')}${r.direction ? ` (${esc(r.direction)})` : ''}</td><td>${pillCell(r.last_contact)}</td><td><button type="button" class="fc-act" data-view="${esc(r.lead_id)}">${ic('eye', 14)} View</button></td></tr>`
        : `<tr class="${r.first_overdue ? 'fc-row-od' : ''}"><td>${r.n}</td><td><button type="button" class="fc-id" data-view="${esc(r.lead_id)}">${esc(r.lead_id)}</button><div class="fc-sub">${esc(r.kind_label)}</div>${r.enquiry_age_ms != null ? `<div class="fc-sub" data-enquiry-age="1" title="Time since the enquiry was received, whatever was paused">Enquiry age ${dur(r.enquiry_age_ms)}</div>` : ''}</td>
          <td><b>${esc(r.customer)}</b>${r.contact ? `<div class="fc-sub">${esc(r.contact)}</div>` : ''}</td><td>${esc(r.state || '—')}<div class="fc-sub">${esc(r.city || '')}</div></td><td>${esc(r.product || '—')}</td><td>${esc(r.engineer)}</td>
          <td>${r.due_at ? day(r.due_at) : '—'}</td><td>${r.overdue_ms ? `<span class="fc-od">${ic('clock', 13)} ${dur(r.overdue_ms)}</span>` : '<span class="fc-muted">On time</span>'}</td>
          <td>${deadlineCell(r)}</td><td>${lvCell(r)}</td><td>${pillCell(r.last_contact)}</td><td>${actions(r)}</td></tr>`));
      const pages = d.pages || 1;
      const nums = []; for (let p = Math.max(1, d.page - 2); p <= Math.min(pages, d.page + 2); p += 1) nums.push(p);
      const from = d.total ? (d.page - 1) * d.size + 1 : 0; const to = Math.min(d.total, d.page * d.size);
      const dr = st.draft || st;
      box.innerHTML = `<div class="fc-wrap${o.compact ? ' fc-compact' : ''}">
        <header class="fc-head"><div><h2>${esc(o.title)}</h2><p>${esc(o.sub)}</p></div><div class="fc-head-act">
          ${d.can.export ? `<a class="fc-btn" href="${esc(o.csvUrl)}?${qs({ tab: st.tab, search: st.search, engineer: st.engineer, state: st.state, from: st.from, to: st.to, level: st.level })}" download>${ic('dl')} Export CSV</a>` : ''}
          <button type="button" class="fc-btn" data-refresh>${ic('refresh')} Refresh</button></div></header>
        <nav class="fc-tabs" role="tablist">${Object.entries(d.tabs).map(([k, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="fc-tab${st.tab === k ? ' on' : ''}" data-tab="${k}">${esc(l)}${d.counts[k] != null ? ` <span class="fc-count${k === 'overdue' ? ' fc-count-red' : ''}">${d.counts[k]}</span>` : ''}</button>`).join('')}</nav>
        <form class="fc-filters" data-filters>
          <div class="fc-search">${ic('search')}<input type="search" name="search" value="${esc(dr.search)}" placeholder="Search by enquiry no., customer, engineer, city or product" aria-label="Search">${dr.search ? `<button type="button" class="fc-x" data-clear-search aria-label="Clear search">${ic('x', 14)}</button>` : ''}<button class="fc-btn fc-btn-primary">Search</button></div>
          <div class="fc-frow">
            <label>Sales Engineer<select name="engineer"><option value="">All engineers</option>${(f.engineers || []).map((x) => `<option value="${x.id}" ${String(dr.engineer) === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
            <label>State<select name="state"><option value="">All states</option>${(f.states || []).map((x) => `<option ${dr.state === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
            <label>From<input type="date" name="from" value="${esc(dr.from)}"></label><label>To<input type="date" name="to" value="${esc(dr.to)}"></label>
            <label>Escalation level<select name="level" ${o.lockLevel ? 'disabled' : ''}><option value="">All levels</option><option value="none" ${dr.level === 'none' ? 'selected' : ''}>Not escalated</option>${Object.entries(LV_TEXT).map(([k, l]) => `<option value="${k}" ${dr.level === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
            <div class="fc-fbtn"><button type="button" class="fc-btn" data-fclear>Clear</button><button class="fc-btn fc-btn-primary">${ic('filter')} Apply filters</button></div>
          </div>
          <p class="fc-hint">${ic('clock', 12)} The date range is empty by default so older outstanding enquiries stay visible. ${esc(d.note)}</p>
        </form>
        <div class="fc-table-wrap">${d.rows.length ? `<table class="fc-table"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`
          : `<div class="fc-empty">${ic('clock', 28)}<p>${st.search || st.engineer || st.state || st.from || st.to || st.level ? 'No records match these filters.' : 'No records in this list.'}</p></div>`}</div>
        ${d.total ? `<footer class="fc-foot"><span>Showing ${from}–${to} of ${d.total}</span><div class="fc-pages"><button type="button" class="fc-pg" data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''} aria-label="Previous page">‹</button>${nums.map((p) => `<button type="button" class="fc-pg${p === d.page ? ' on' : ''}" data-pg="${p}">${p}</button>`).join('')}<button type="button" class="fc-pg" data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''} aria-label="Next page">›</button></div>
          <label class="fc-per"><select data-size>${[10, 25, 50, 100].map((s) => `<option value="${s}" ${d.size === s ? 'selected' : ''}>${s} per page</option>`).join('')}</select></label></footer>` : ''}
      </div>`;
      const form = box.querySelector('[data-filters]');
      const read = () => { const e = form.elements; return { search: e.search.value.trim(), engineer: e.engineer.value, state: e.state.value, from: e.from.value, to: e.to.value, level: o.lockLevel || e.level.value }; };
      form.onsubmit = (e) => { e.preventDefault(); const v = read(); if (v.from && v.to && v.from > v.to) { say('The start date must be on or before the end date.', true); return; } Object.assign(st, v, { page: 1, draft: null }); render(); };
      form.querySelector('[data-fclear]').onclick = () => { Object.assign(st, { search: '', engineer: '', state: '', from: '', to: '', level: o.lockLevel || '', page: 1, draft: null }); render(); };
      const cs = form.querySelector('[data-clear-search]'); if (cs) cs.onclick = () => { st.search = ''; st.page = 1; render(); };
      form.elements.search.addEventListener('input', (e) => { if (!e.target.value && st.search) { st.search = ''; st.page = 1; render(); } });
      box.querySelector('[data-refresh]').onclick = render;
      box.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.page = 1; render(); }; });
      box.querySelectorAll('[data-pg]').forEach((b) => { b.onclick = () => { st.page = Number(b.dataset.pg); render(); }; });
      const sz = box.querySelector('[data-size]'); if (sz) sz.onchange = () => { st.size = Number(sz.value); st.page = 1; render(); };
      box.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => openLead(b.dataset.view); });
      box.querySelectorAll('[data-hist]').forEach((b) => { b.onclick = async () => { try { showHistory(await req(o.historyUrl ? o.historyUrl(b.dataset.hist) : `${o.actionBase}/${encodeURIComponent(b.dataset.hist)}/history`)); } catch (e) { say(e.message, true); } }; });
      box.querySelectorAll('[data-remind]').forEach((b) => { b.onclick = async () => {
        const v = await ask(`Remind the Sales Engineer · ${b.dataset.remind}`, 'What should they do?', 5, 'Send reminder'); if (!v) return;
        try { await req(`${o.actionBase}/${encodeURIComponent(b.dataset.remind)}/remind`, { method: 'POST', body: { note: v } }); say('Reminder sent to the Sales Engineer'); render(); } catch (e) { say(e.message, true); } }; });
      box.querySelectorAll('[data-esc]').forEach((b) => { b.onclick = async () => {
        const v = await ask(`Escalate overdue first contact · ${b.dataset.esc}`, 'Reason for escalating', 10, 'Escalate'); if (!v) return;
        try { const r = await req(`${o.actionBase}/${encodeURIComponent(b.dataset.esc)}/escalate`, { method: 'POST', body: { reason: v } }); say(`Escalated to ${r.level_label || 'the next level'}`); render(); } catch (e) { say(e.message, true); } }; });
    }
    box._fcRender = render;
    return render(); // callers may await the first load
  }

  /* ================================================================== Super Admin: SLA, reminders & escalation rules */
  const DAYS = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']];
  const TIER_L = { inside_sales: 'Inside Sales', sales_manager: 'Sales Manager', state_head: 'State Head', branch_head: 'Branch Head', sales_head: 'Sales Head', super_admin: 'Super Admin' };
  async function fcSlaRules(box, opts = {}) {
    box.innerHTML = '<div class="fc-loading">Loading the rules…</div>';
    let d; try { d = await req('/first-contact/config'); } catch (e) { box.innerHTML = `<div class="fc-error">${esc(e.message)}</div>`; return; }
    const c = d.config; const e = c.escalation; const ro = !d.can_edit;
    const fbOpts = (cur) => [['next_level', 'Skip to the next level'], ['sales_head', 'Sales Head (national)'], ['branch_head', 'Branch Head of the state'], ['state_head', 'State Head of the state'], ['super_admin', 'Super Admin'],
      ...(d.fallback_people || []).map((p) => [String(p.id), `${p.name} (${TIER_L[p.tier] || p.tier}${p.state ? `, ${p.state}` : ''})`])].map(([v, l]) => `<option value="${esc(v)}" ${String(cur) === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
    box.innerHTML = `<form class="fc-rules" data-rules>
      <p class="fc-hint">${ic('clock', 12)} The timer starts when an enquiry is assigned. Only a real customer contact stops it: a connected call, a customer reply, a meeting or visit, or the engineer moving the stage on. An unanswered call (no answer, busy, switched off, not reachable) does not. Escalation is a notice: it never approves anything and never moves the enquiry to another engineer.</p>
      <fieldset ${ro ? 'disabled' : ''}>
      <div class="fc-rgrid">
        <section class="fc-card"><h3>Deadline & reminders</h3>
          <label class="fc-chk"><input type="checkbox" name="enabled" ${c.enabled ? 'checked' : ''}> Monitor first contact</label>
          <label class="fc-lbl">First-contact deadline in hours <small>(blank = each source's own response time)</small><input type="number" name="hours" min="0.25" max="720" step="0.25" value="${esc(c.deadline_hours == null ? '' : c.deadline_hours)}"></label>
          <label class="fc-lbl">Remind the Sales Engineer this many minutes before the deadline <small>(comma separated, up to 8)</small><input name="reminders" value="${esc((c.reminder_minutes_before_deadline || []).join(', '))}" placeholder="e.g. 60, 15"></label>
          <label class="fc-chk"><input type="checkbox" name="auto" ${c.escalate_on_overdue ? 'checked' : ''}> Escalate automatically when the deadline is missed</label>
          <p class="fc-hint" data-no-automove>A missed deadline never moves the enquiry by itself: it stays with its engineer and managers get the suggested engineer. Reassignment is manual, with a reason.</p>
          <label class="fc-lbl">Wrong-number pauses per assignment <small>(0 to 10; the clock waits while Inside Sales checks a reported wrong number, at most this many times)</small><input type="number" name="pauses" min="0" max="10" step="1" value="${esc(c.max_number_check_pauses)}" required></label></section>
        <section class="fc-card"><h3>Working hours & holidays</h3>
          <label class="fc-chk"><input type="checkbox" name="wh" ${e.working_hours.enabled ? 'checked' : ''}> Count working hours only (no notices outside them)</label>
          <div class="fc-row2"><label class="fc-lbl">Start<input type="time" name="whs" value="${esc(e.working_hours.start)}"></label><label class="fc-lbl">End<input type="time" name="whe" value="${esc(e.working_hours.end)}"></label></div>
          <div class="fc-days">${DAYS.map(([v, l]) => `<label><input type="checkbox" name="whd" value="${v}" ${e.working_hours.days.map(String).includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
          <label class="fc-lbl">Extra holidays <small>(YYYY-MM-DD, one per line; HR corporate holidays are added automatically)</small><textarea name="hol" rows="3">${esc((e.holidays || []).join('\n'))}</textarea></label>
          ${(d.hr_holidays || []).length ? `<p class="fc-hint">HR holidays: ${d.hr_holidays.map((h) => `${esc(h.event_date)} ${esc(h.title || '')}`).join(' · ')}</p>` : '<p class="fc-hint">No upcoming HR corporate holidays.</p>'}</section>
      </div>
      <section class="fc-card"><h3>Escalation levels</h3>
        <table class="fc-table fc-table-sm"><thead><tr><th>Level</th><th>On</th><th>Wait after the previous step (minutes)</th><th>If nobody at this level is available</th></tr></thead><tbody>
        ${e.levels.map((l, i) => `<tr><td><span class="fc-badge fc-badge-${LV_TONE[l.key]}">Level ${i + 1} – ${esc(l.label)}</span></td><td><input type="checkbox" data-lv-on="${l.key}" ${l.enabled ? 'checked' : ''} aria-label="${esc(l.label)} on"></td>
          <td><input type="number" min="0" max="43200" step="1" data-lv-wait="${l.key}" value="${esc(l.wait_minutes)}" aria-label="${esc(l.label)} wait"></td><td><select data-lv-fb="${l.key}" aria-label="${esc(l.label)} fallback">${fbOpts(l.fallback)}</select></td></tr>`).join('')}</tbody></table>
        <p class="fc-hint">The first level's wait is counted from the deadline. A switched-off level is skipped. Somebody on approved leave is treated as unavailable.</p></section>
      <div class="fc-rgrid">
        <section class="fc-card"><h3>Who may send a manual reminder</h3><div class="fc-days">${(d.manual_tiers || []).map((t) => `<label><input type="checkbox" name="mr" value="${t}" ${e.manual_remind_tiers.includes(t) ? 'checked' : ''}> ${esc(TIER_L[t] || t)}</label>`).join('')}</div></section>
        <section class="fc-card"><h3>Who may escalate manually</h3><div class="fc-days">${(d.manual_tiers || []).map((t) => `<label><input type="checkbox" name="me" value="${t}" ${e.manual_escalate_tiers.includes(t) ? 'checked' : ''}> ${esc(TIER_L[t] || t)}</label>`).join('')}</div></section>
      </div>
      ${ro ? '' : `<section class="fc-card"><label class="fc-lbl">Reason for this change <small>(required, kept in the audit history)</small><textarea name="reason" rows="2" required minlength="5"></textarea></label><div class="fc-modal-act"><button class="fc-btn fc-btn-primary">Save rules</button></div></section>`}
      </fieldset>
      ${ro ? '<p class="fc-hint">Only the Super Admin can change these rules.</p>' : ''}
      ${(d.history || []).length ? `<section class="fc-card"><h3>Change history</h3><ul class="fc-tl">${d.history.map((h) => `<li>${dt(h.at)} · ${esc(h.actor || '—')}${h.reason ? ` · ${esc(h.reason)}` : ''}</li>`).join('')}</ul></section>` : ''}
    </form>`;
    const form = box.querySelector('[data-rules]');
    form.onsubmit = async (ev) => {
      ev.preventDefault(); const f = form.elements;
      const reminders = f.reminders.value.split(',').map((x) => x.trim()).filter(Boolean).map(Number);
      const levels = e.levels.map((l) => { const fb = form.querySelector(`[data-lv-fb="${l.key}"]`).value; return { key: l.key, enabled: form.querySelector(`[data-lv-on="${l.key}"]`).checked, wait_minutes: Number(form.querySelector(`[data-lv-wait="${l.key}"]`).value), fallback: /^\d+$/.test(fb) ? Number(fb) : fb }; });
      const body = { enabled: f.enabled.checked, deadline_hours: f.hours.value.trim() === '' ? null : Number(f.hours.value), reminder_minutes_before_deadline: reminders, escalate_on_overdue: f.auto.checked, recipient_tiers: c.recipient_tiers || [], max_number_check_pauses: Number(f.pauses.value),
        escalation: { levels, working_hours: { enabled: f.wh.checked, start: f.whs.value, end: f.whe.value, days: [...form.querySelectorAll('[name=whd]:checked')].map((x) => Number(x.value)) },
          holidays: f.hol.value.split(/\s+/).map((x) => x.trim()).filter(Boolean), manual_remind_tiers: [...form.querySelectorAll('[name=mr]:checked')].map((x) => x.value), manual_escalate_tiers: [...form.querySelectorAll('[name=me]:checked')].map((x) => x.value) },
        reason: f.reason.value.trim() };
      try { await req('/first-contact/config', { method: 'PUT', body }); say('Rules saved'); if (opts.onSaved) opts.onSaved(); else fcSlaRules(box, opts); } catch (er) { say(er.message, true); }
    };
  }

  /* ================================================================== IT Administrator: automation by panel */
  const HEALTH = { healthy: ['Healthy', 'green'], waiting: ['Waiting for first run', 'grey'], warning: ['Last run failed', 'amber'], failing: ['Failing', 'red'], stalled: ['Stalled', 'red'], not_running: ['Not scheduled', 'red'] };
  async function fcItAutomation(box) {
    const st = box._it || (box._it = { panel: '2-7' });
    box.innerHTML = '<div class="fc-loading">Loading automation status…</div>';
    let list; let d;
    try { list = await req('/it-admin/automation/panels'); d = await req(`/it-admin/automation/panels/${encodeURIComponent(st.panel)}`); } catch (e) { box.innerHTML = `<div class="fc-error">${esc(e.message)}</div>`; return; }
    const sel = `<label class="fc-lbl fc-panel-pick">Panel<select data-panel>${list.panels.map((p) => `<option value="${esc(p.id)}" ${p.id === st.panel ? 'selected' : ''}>${esc(p.number)} ${esc(p.name)}${p.monitored ? '' : ' (not connected yet)'}</option>`).join('')}</select></label>`;
    const tbl = (head, rows, emptyText) => (rows.length ? `<table class="fc-table fc-table-sm"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>` : `<p class="fc-hint">${esc(emptyText)}</p>`);
    if (!d.monitored) {
      box.innerHTML = `<div class="fc-wrap"><header class="fc-head"><div><h2>Automation monitoring</h2><p>Technical health of scheduled jobs, reminders and escalations, by panel.</p></div>${sel}</header><div class="fc-empty">${ic('clock', 28)}<p>${esc(d.message)}</p></div></div>`;
    } else if (d.panel.id === '2-10') {
      const b = d.business_settings; const f = b.first_response;
      box.innerHTML = `<div class="fc-wrap"><header class="fc-head"><div><h2>Automation monitoring · ${esc(d.panel.name)}</h2><p>Updated ${dt(d.generated_at)}. Technical view without customer details: run, retry and recover. Business rules are owned by the Super Admin.</p></div><div class="fc-head-act">${sel}<button type="button" class="fc-btn" data-it-refresh>${ic('refresh')} Refresh</button></div></header>
        ${d.alerts.length ? `<div class="fc-alerts">${d.alerts.map((a) => `<div class="fc-alert fc-alert-${a.level}">${ic('alert')} ${esc(a.text)}</div>`).join('')}</div>` : `<div class="fc-alert fc-alert-green">${ic('clock')} The service desk automation is running normally.</div>`}
        <div class="fc-kpis"><div class="fc-kpi ${d.intake.waiting ? 'fc-kpi-red' : ''}"><span>Complaints not stored yet</span><b>${d.intake.waiting}</b></div><div class="fc-kpi"><span>Scheduled jobs</span><b>${d.jobs.length}</b></div><div class="fc-kpi ${d.errors.length ? 'fc-kpi-amber' : ''}"><span>Job errors (recent)</span><b>${d.errors.length}</b></div></div>
        <section class="fc-card"><h3>Scheduled jobs</h3>${tbl(['Job', 'Health', 'Last success', 'Next run', 'Failures in a row', 'Last error', ''], d.jobs.map((j) => `<tr><td><b>${esc(j.label)}</b><div class="fc-sub">every ${Math.round(j.interval_ms / 60000)} min · ${j.runs} runs</div></td><td><span class="fc-pill fc-pill-${(HEALTH[j.health] || ['', 'grey'])[1]}">${esc((HEALTH[j.health] || [j.health])[0])}</span></td><td>${dt(j.last_success_at)}</td><td>${dt(j.next_run_at)}</td><td>${j.consecutive_failures}</td><td>${esc(j.last_error || '—')}</td><td><button type="button" class="fc-act" data-run="${esc(j.key)}" ${j.registered ? '' : 'disabled'}>${ic('play', 14)} Run now</button></td></tr>`), 'No jobs registered.')}</section>
        <section class="fc-card"><h3>Complaints that could not be stored ${d.intake.waiting ? `<button type="button" class="fc-btn fc-btn-primary fc-right" data-intake-retry>${ic('redo', 14)} Try again now</button>` : ''}</h3>${tbl(['Number', 'Source', 'Received', 'Status', 'Tries', 'Error', 'Ticket'], d.intake.rows.map((r) => `<tr><td>WAIT-${r.id}</td><td>${esc(r.source || '')}</td><td>${dt(r.created_at)}</td><td>${r.status === 'stored' ? 'Stored' : 'Waiting'}</td><td>${r.tries}</td><td>${esc(r.error || '')}</td><td>${esc(r.ticket_id || '—')}</td></tr>`), 'Every complaint was stored at once.')}</section>
        <div class="fc-rgrid"><section class="fc-card"><h3>Error log</h3>${tbl(['When', 'Job', 'Trigger', 'Error'], d.errors.map((e) => `<tr><td>${dt(e.started_at)}</td><td>${esc(e.job_key)}</td><td>${esc(e.trigger)}</td><td>${esc(e.error)}</td></tr>`), 'No job errors.')}</section>
          <section class="fc-card"><h3>Integration health</h3>${tbl(['Integration', 'Status'], (d.integrations || []).map((i) => `<tr><td>${esc(i.name || i.key)}</td><td>${esc(i.status_label || i.status || i.state || (i.connected ? 'Connected' : 'Not connected'))}</td></tr>`), 'No integration data.')}</section></div>
        <section class="fc-card fc-ro"><h3>Business rules (read-only here)</h3><p class="fc-hint">${esc(d.business_settings_note)}</p><p>Working hours: <b>${esc(b.work_hours)}</b> · First response: <b>Emergency ${f.emergency_hours} h, High ${f.high_hours} h, Normal ${f.normal_days} working day(s)</b> · Next level after <b>${b.escalate_after_hours} h</b> · Super Admin after <b>${b.escalate_sa_after_hours} h</b></p></section></div>`;
      box.querySelector('[data-it-refresh]').onclick = () => fcItAutomation(box);
      box.querySelectorAll('[data-run]').forEach((x) => { x.onclick = async () => { x.disabled = true; try { await req(`/it-admin/automation/jobs/${encodeURIComponent(x.dataset.run)}/run`, { method: 'POST', body: {} }); say('Job ran successfully'); } catch (e) { say(e.message, true); } fcItAutomation(box); }; });
      const ir = box.querySelector('[data-intake-retry]'); if (ir) ir.onclick = async () => { ir.disabled = true; try { const r = await req('/it-admin/automation/service-intake/retry', { method: 'POST', body: {} }); say(`${r.stored} complaint(s) stored`); } catch (e) { say(e.message, true); } fcItAutomation(box); };
    } else if (d.panel.id !== '2-7') {
      // 21 Dec 2026 (master automation audit): every other panel - its jobs from the shared engine, no customer details.
      const failing = d.jobs.filter((j) => ['failing', 'stalled', 'not_running'].includes(j.health)).length;
      box.innerHTML = `<div class="fc-wrap"><header class="fc-head"><div><h2>Automation monitoring · ${esc(d.panel.name)}</h2><p>Updated ${dt(d.generated_at)}. Technical view without customer details: run and recover. Business rules are owned by the Super Admin.</p></div><div class="fc-head-act">${sel}<button type="button" class="fc-btn" data-it-refresh>${ic('refresh')} Refresh</button></div></header>
        ${d.alerts.length ? `<div class="fc-alerts">${d.alerts.map((a) => `<div class="fc-alert fc-alert-${a.level}">${ic('alert')} ${esc(a.text)}</div>`).join('')}</div>` : `<div class="fc-alert fc-alert-green">${ic('clock')} This panel's automation is running normally.</div>`}
        <div class="fc-kpis"><div class="fc-kpi"><span>Scheduled jobs</span><b>${d.jobs.length}</b></div><div class="fc-kpi ${failing ? 'fc-kpi-red' : ''}"><span>Jobs needing attention</span><b>${failing}</b></div><div class="fc-kpi ${d.errors.length ? 'fc-kpi-amber' : ''}"><span>Job errors (recent)</span><b>${d.errors.length}</b></div></div>
        <section class="fc-card"><h3>Scheduled jobs</h3>${tbl(['Job', 'Health', 'Last success', 'Next run', 'Failures in a row', 'Last error', ''], d.jobs.map((j) => `<tr><td><b>${esc(j.label)}</b><div class="fc-sub">every ${Math.round(j.interval_ms / 60000)} min · ${j.runs} runs</div></td><td><span class="fc-pill fc-pill-${(HEALTH[j.health] || ['', 'grey'])[1]}">${esc((HEALTH[j.health] || [j.health])[0])}</span></td><td>${dt(j.last_success_at)}</td><td>${dt(j.next_run_at)}</td><td>${j.consecutive_failures}</td><td>${esc(j.last_error || '—')}</td><td><button type="button" class="fc-act" data-run="${esc(j.key)}" ${j.registered ? '' : 'disabled'}>${ic('play', 14)} Run now</button></td></tr>`), 'No jobs registered.')}</section>
        <div class="fc-rgrid"><section class="fc-card"><h3>Error log</h3>${tbl(['When', 'Job', 'Trigger', 'Error'], d.errors.map((e) => `<tr><td>${dt(e.started_at)}</td><td>${esc(e.job_key)}</td><td>${esc(e.trigger)}</td><td>${esc(e.error)}</td></tr>`), 'No job errors.')}</section>
        <section class="fc-card fc-ro"><h3>Business rules (read-only here)</h3><p class="fc-hint">${esc(d.business_settings_note)}</p></section></div>`;
      box.querySelector('[data-it-refresh]').onclick = () => fcItAutomation(box);
      box.querySelectorAll('[data-run]').forEach((x) => { x.onclick = async () => { x.disabled = true; try { await req(`/it-admin/automation/jobs/${encodeURIComponent(x.dataset.run)}/run`, { method: 'POST', body: {} }); say('Job ran successfully'); } catch (e) { say(e.message, true); } fcItAutomation(box); }; });
    } else {
      const b = d.business_settings;
      box.innerHTML = `<div class="fc-wrap"><header class="fc-head"><div><h2>Automation monitoring · ${esc(d.panel.name)}</h2><p>Updated ${dt(d.generated_at)}. Technical view: run, retry and recover. Business rules are owned by the Super Admin.</p></div><div class="fc-head-act">${sel}<button type="button" class="fc-btn" data-it-refresh>${ic('refresh')} Refresh</button></div></header>
        ${d.alerts.length ? `<div class="fc-alerts">${d.alerts.map((a) => `<div class="fc-alert fc-alert-${a.level}">${ic('alert')} ${esc(a.text)}</div>`).join('')}</div>` : `<div class="fc-alert fc-alert-green">${ic('clock')} All Inside Sales automation is running normally.</div>`}
        <div class="fc-kpis"><div class="fc-kpi"><span>Pending reminders</span><b>${d.pending.reminders}</b></div><div class="fc-kpi"><span>Pending escalations</span><b>${d.pending.escalations}</b></div><div class="fc-kpi ${d.failed_notices.length ? 'fc-kpi-red' : ''}"><span>Failed notices</span><b>${d.failed_notices.length}</b></div><div class="fc-kpi ${d.errors.length ? 'fc-kpi-amber' : ''}"><span>Job errors (recent)</span><b>${d.errors.length}</b></div></div>
        <section class="fc-card"><h3>Scheduled jobs</h3>${tbl(['Job', 'Health', 'Last success', 'Next run', 'Failures in a row', 'Last error', ''], d.jobs.map((j) => `<tr><td><b>${esc(j.label)}</b><div class="fc-sub">every ${Math.round(j.interval_ms / 60000)} min · ${j.runs} runs</div></td><td><span class="fc-pill fc-pill-${(HEALTH[j.health] || ['', 'grey'])[1]}">${esc((HEALTH[j.health] || [j.health])[0])}</span></td><td>${dt(j.last_success_at)}</td><td>${dt(j.next_run_at)}</td><td>${j.consecutive_failures}</td><td>${esc(j.last_error || '—')}</td><td><button type="button" class="fc-act" data-run="${esc(j.key)}" ${j.registered ? '' : 'disabled'}>${ic('play', 14)} Run now</button></td></tr>`), 'No jobs registered.')}</section>
        <div class="fc-rgrid">
          <section class="fc-card"><h3>Pending reminders</h3>${tbl(['Enquiry', 'Due', 'Reminder'], d.pending.reminder_list.map((r) => `<tr><td>${esc(r.lead_id)}</td><td>${dt(r.due_at)}</td><td>${esc(r.kind)}</td></tr>`), 'Nothing waiting.')}</section>
          <section class="fc-card"><h3>Pending escalations</h3>${tbl(['Enquiry', 'Current level', 'Next escalation'], d.pending.escalation_list.map((r) => `<tr><td>${esc(r.lead_id)}</td><td>${esc(LV_TEXT[r.escalation_level] || 'Not escalated')}</td><td>${dt(r.next_escalation_at)}</td></tr>`), 'Nothing waiting.')}</section>
        </div>
        <section class="fc-card"><h3>Failed notices ${d.failed_notices.length ? `<button type="button" class="fc-btn fc-btn-primary fc-right" data-retry>${ic('redo', 14)} Retry failed notices</button>` : ''}</h3>${tbl(['When', 'Enquiry', 'Notice', 'To', 'Error', 'Retries'], d.failed_notices.map((e) => `<tr><td>${dt(e.created_at)}</td><td>${esc(e.lead_id)}</td><td>${esc(e.event_type)}</td><td>${esc(e.recipient || '')}</td><td>${esc(e.failure_detail || '')}</td><td>${e.retry_count}</td></tr>`), 'No failed notices.')}</section>
        <div class="fc-rgrid">
          <section class="fc-card"><h3>Retry history</h3>${tbl(['When', 'Enquiry', 'Notice', 'Result', 'Retries'], d.retry_history.map((e) => `<tr><td>${dt(e.retried_at)}</td><td>${esc(e.lead_id)}</td><td>${esc(e.event_type)}</td><td>${esc(e.delivery_status)}</td><td>${e.retry_count}</td></tr>`), 'No retries yet.')}</section>
          <section class="fc-card"><h3>Error log</h3>${tbl(['When', 'Job', 'Trigger', 'Error'], d.errors.map((e) => `<tr><td>${dt(e.started_at)}</td><td>${esc(e.job_key)}</td><td>${esc(e.trigger)}</td><td>${esc(e.error)}</td></tr>`), 'No job errors.')}</section>
          <section class="fc-card" data-run-history><h3>Run history (latest 40)</h3>${tbl(['Started', 'Job', 'Trigger', 'Result'], (d.runs || []).map((r) => `<tr><td>${dt(r.started_at)}</td><td>${esc(r.job_key)}</td><td>${esc(r.trigger)}</td><td>${esc(r.status)}${r.error ? ` · ${esc(r.error)}` : ''}</td></tr>`), 'No run recorded yet.')}</section>
        </div>
        <div class="fc-rgrid">
          <section class="fc-card"><h3>Recent runs</h3>${tbl(['Job', 'Started', 'Trigger', 'Result'], d.jobs.flatMap((j) => j.recent.slice(0, 6).map((r) => `<tr><td>${esc(j.label)}</td><td>${dt(r.started_at)}</td><td>${esc(r.trigger)}</td><td><span class="fc-pill fc-pill-${r.status === 'success' ? 'green' : r.status === 'failed' ? 'red' : 'grey'}">${esc(r.status)}</span></td></tr>`)), 'No runs yet.')}</section>
          <section class="fc-card"><h3>Integration health</h3>${tbl(['Integration', 'Status'], (d.integrations || []).map((i) => `<tr><td>${esc(i.name || i.key)}</td><td>${esc(i.status_label || i.status || i.state || (i.connected ? 'Connected' : 'Not connected'))}</td></tr>`), 'No integration data.')}</section>
        </div>
        <section class="fc-card fc-ro"><h3>Business rules (read-only here)</h3><p class="fc-hint">${esc(d.business_settings_note)}</p>
          <p>First contact monitored: <b>${b.enabled ? 'Yes' : 'No'}</b> · Deadline: <b>${b.deadline_hours == null ? "each source's own time" : `${b.deadline_hours} h`}</b> · Reminders: <b>${(b.reminders || []).map((m) => `${m} min`).join(', ') || 'none'}</b> · Automatic escalation: <b>${b.auto_escalation ? 'On' : 'Off'}</b> · Working hours: <b>${b.working_hours.enabled ? `${b.working_hours.start}–${b.working_hours.end}` : 'Off (24 x 7)'}</b></p>
          <p>${b.levels.map((l, i) => `<span class="fc-badge fc-badge-${l.enabled ? ['blue', 'amber', 'red'][i] : 'grey'}">Level ${i + 1} – ${esc(l.label)} ${l.enabled ? `· wait ${l.wait_minutes} min` : '· off'}</span>`).join(' ')}</p></section>
      </div>`;
      box.querySelector('[data-it-refresh]').onclick = () => fcItAutomation(box);
      box.querySelectorAll('[data-run]').forEach((x) => { x.onclick = async () => { x.disabled = true; try { await req(`/it-admin/automation/jobs/${encodeURIComponent(x.dataset.run)}/run`, { method: 'POST', body: {} }); say('Job ran successfully'); } catch (e) { say(e.message, true); } fcItAutomation(box); }; });
      const rt = box.querySelector('[data-retry]'); if (rt) rt.onclick = async () => { rt.disabled = true; try { const r = await req('/it-admin/automation/failed-notices/retry', { method: 'POST', body: {} }); say(`Retried ${r.requested}: ${r.sent} delivered, ${r.failed} still failing`, r.failed > 0); } catch (e) { say(e.message, true); } fcItAutomation(box); };
    }
    const p = box.querySelector('[data-panel]'); if (p) p.onchange = () => { st.panel = p.value; fcItAutomation(box); };
  }

  /* ================================================================== Manager page (#view-fcmon) */
  const MGR = ['sales_manager', 'state_head', 'branch_head', 'sales_head', 'sales_director'];
  function startMgr() {
    const view = document.getElementById('view-fcmon'); if (!view) return;
    const nav = document.getElementById('navFcmon');
    const show = () => { const u = me(); if (nav) nav.style.display = u && (MGR.includes(u.tier)) ? '' : 'none'; };
    const load = () => {
      show();
      const root = document.getElementById('fcmonRoot'); if (!root) return;
      const u = me() || {};
      fcFollowups(root, { title: 'Overdue first contact', sub: `Sales enquiries ${['sales_head', 'sales_director'].includes(u.tier) ? 'in all states' : `in ${u.state || 'your area'}`} where the customer has not been reached in time. Remind the engineer or escalate; reassigning stays in the normal assignment screens.`, tab: 'overdue' });
    };
    new MutationObserver(() => { if (view.classList.contains('active')) load(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (view.classList.contains('active')) load();
    // The menu (sh-nav-ui) is built inside showApp, so the button is shown before it runs - not by a later poll.
    const prev = window.showApp;
    if (typeof prev === 'function' && !prev._fcWrapped) { window.showApp = function () { try { show(); } catch (_) { /* never block */ } const r = prev.apply(this, arguments); try { show(); } catch (_) { /* never block */ } return r; }; window.showApp._fcWrapped = true; }
    let tries = 0; const t = setInterval(() => { tries += 1; if (me()) { show(); clearInterval(t); } else if (tries > 60) clearInterval(t); }, 500);
  }

  window.fcFollowups = fcFollowups;
  window.fcSlaRules = fcSlaRules;
  window.fcItAutomation = fcItAutomation;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startMgr); else startMgr();
})();
