/* Sales Engineer "Calls & Follow-ups" table page (12 Dec 2026).
 * Replaces the card queue on #view-tasks for Sales Engineers with: header + Start Calling, filter bar, 5 counters,
 * tabs (All / Today / Overdue / Quotation / Payment / PO Awaited), Export and one table row per customer with
 * "Call Customer" and "Log Response". Data: GET /api/se-workboard (purpose, previous response, scheduled call-back).
 * The older card view (#smdBox) stays in the page and is shown with the "Card view" switch or when another
 * screen asks for a focused queue (openSeMyDayFocus). Other roles keep the old page unchanged. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isSe = () => document.body.classList.contains('se-workspace');
  const st = { data: null, error: '', loading: false, tab: 'all', mode: 'table', f: { machine: '', purpose: '', status: 'open', from: '', to: '' } };

  const STATUS = { overdue: ['Overdue', 'red'], pending: ['Pending', 'blue'], open: ['Open', 'green'] };
  const CALL_STATE = { not_contacted: ['Not Contacted', 'nc'], not_reachable: ['Not Reachable', 'nr'], contacted: ['Contacted', 'ok'] };
  const TABS = [['all', 'All'], ['fresh', 'New enquiries'], ['today', 'Today'], ['overdue', 'Overdue'], ['quotation', 'Quotation'], ['po', 'PO Awaited'], ['payment', 'Payment'], ['completed', 'Completed']];
  // Line icons (stroke = currentColor) so the page matches the approved design rather than emoji.
  const P = {
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    calcheck: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M22 6l-3-3"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  };
  const ico = (k, cls) => `<svg class="cf-i${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k]}</svg>`;

  function initials(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?'; }
  function machineOf(r) { return r.machine_type || r.product || ''; }
  function when(r) {
    let d = null;
    if (r.due_at) d = new Date(Number(r.due_at));
    else if (r.due_date) d = new Date(`${r.due_date}T00:00:00`);
    if (!d || isNaN(d)) return '';
    const time = r.due_at ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : '';
    const today = new Date(); const sameDay = d.toDateString() === today.toDateString();
    const tm = new Date(today); tm.setDate(today.getDate() + 1);
    const day = sameDay ? 'Today' : d.toDateString() === tm.toDateString() ? 'Tomorrow' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return time ? `${day}, ${time}` : day;
  }
  function dayKey(r) { return r.due_date || (r.due_at ? new Date(Number(r.due_at)).toISOString().slice(0, 10) : ''); }
  const isToday = (r) => r.today && r.call_status !== 'overdue';

  function filtered(ignoreTab) {
    const rows = (st.data && st.data.rows) || []; const f = st.f;
    return rows.filter((r) => {
      if (f.machine && machineOf(r) !== f.machine) return false;
      if (f.purpose && r.purpose !== f.purpose) return false;
      if (f.status === 'open' && r.stage === 'done') return false;
      if (f.status && f.status !== 'open' && r.call_status !== f.status) return false;
      const k = dayKey(r);
      if (f.from && (!k || k < f.from)) return false;
      if (f.to && (!k || k > f.to)) return false;
      if (ignoreTab) return true;
      return tabMatch(r, st.tab);
    });
  }
  function tabMatch(r, tab) {
    if (tab === 'fresh') return r.call_state === 'not_contacted';
    if (tab === 'completed') return !!r.called_today;
    if (tab === 'today') return isToday(r);
    if (tab === 'overdue') return r.call_status === 'overdue';
    if (tab === 'quotation') return r.purpose === 'quotation';
    if (tab === 'payment') return r.purpose === 'payment';
    if (tab === 'po') return r.purpose === 'po';
    if (tab === 'followup') return r.purpose === 'followup'; // 18 Dec 2026 (Batch 1, B20): a view like the others, not a hidden filter
    return true;
  }
  function order(rows) {
    const rank = (r) => (r.call_status === 'overdue' ? 0 : isToday(r) ? 1 : r.call_status === 'pending' ? 2 : 3);
    return rows.slice().sort((a, b) => rank(a) - rank(b) || (b.hot - a.hot) || String(dayKey(a) || '9').localeCompare(String(dayKey(b) || '9')));
  }

  function shell(view) {
    let page = $('cfPage');
    if (!page) {
      page = document.createElement('div'); page.id = 'cfPage'; page.className = 'cf';
      view.insertBefore(page, view.firstChild);
      page.addEventListener('click', onClick); page.addEventListener('change', onChange);
    }
    return page;
  }

  function render() {
    const view = $('view-tasks'); if (!view) return;
    if (!isSe()) { view.classList.remove('cf-on'); const p = $('cfPage'); if (p) p.remove(); return; }
    const page = shell(view);
    view.classList.toggle('cf-on', st.mode === 'table');
    if (st.mode !== 'table') { page.innerHTML = `<div class="cf-switchbar"><button type="button" class="cf-btn cf-ghost" data-cf="table">☰ Back to the calls table</button></div>`; return; }
    if (!st.data && !st.loading && !st.error && view.classList.contains('active')) { setTimeout(load, 0); }
    const all = (st.data && st.data.rows) || [];
    const base = filtered(true);
    const count = (t) => base.filter((r) => tabMatch(r, t)).length;
    const machines = {}; all.forEach((r) => { const m = machineOf(r); if (m) machines[m] = (machines[m] || 0) + 1; });
    const purposes = (st.data && st.data.purposes) || {};
    // 13 Dec 2026 (D3): customers to call now = overdue or due today, leaving out those that cannot be called (same as My Day).
    const toCall = order(base).filter((r) => (r.overdue || r.today) && !r.cannot_call);
    const skipped = base.filter((r) => (r.overdue || r.today) && r.cannot_call).map((r) => r.cannot_call);
    const note = typeof window.seSkippedText === 'function' ? window.seSkippedText(skipped) : '';
    const rows = order(filtered(false));
    const kpi = (key, icon, label, n, sub, tone) => `<button type="button" class="cf-kpi t-${tone}${st.tab === key ? ' on' : ''}" data-cf-tab="${key}"><span class="cf-kpi-ico">${ico(icon)}</span><span class="cf-kpi-txt"><span class="cf-kpi-l">${label}</span><span class="cf-kpi-n">${n}</span><span class="cf-kpi-s">${sub}</span></span></button>`;
    const sel = (name, label, opts) => `<label class="cf-fld"><span>${label}</span><select data-cf-f="${name}">${opts}</select></label>`;
    const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;
    const body = !st.data && !st.error ? '<tr><td colspan="9" class="cf-empty">Loading your calls…</td></tr>'
      : st.error ? `<tr><td colspan="9" class="cf-empty cf-err">${esc(st.error)} <button type="button" class="cf-btn cf-ghost" data-cf="reload">Try again</button></td></tr>`
      : !rows.length ? '<tr><td colspan="9" class="cf-empty">No calls match these filters.</td></tr>'
      : rows.map((r, i) => {
        const [sl, stone] = STATUS[r.call_status] || STATUS.open;
        const cb = when(r); const [cl, ct] = CALL_STATE[r.call_state] || CALL_STATE.contacted;
        return `<tr data-lead="${esc(r.lead_id)}">
          <td class="cf-num">${i + 1}</td>
          <td><div class="cf-cust"><span class="cf-av">${esc(initials(r.customer))}</span><span><span class="cf-name">${esc(r.customer)}${r.hot ? ' <span class="cf-hot">HOT</span>' : ''}</span><span class="cf-co">${esc(r.company || r.location || r.lead_id)}</span></span></div></td>
          <td class="cf-mach">${esc(machineOf(r) || '—')}</td>
          <td class="cf-src">${esc(r.source || '—')}</td>
          <td><span class="cf-cs cs-${ct}" title="${esc(r.purpose_label || '')}">${cl}</span></td>
          <td class="cf-prev">${esc(r.previous_response || '—')}</td>
          <td class="cf-when">${cb ? `${ico('cal', 'cf-cal')}${esc(cb)}` : '—'}</td>
          <td><span class="cf-st s-${stone}">${r.first_contact_overdue ? 'First contact overdue' : sl}</span></td>
          <td class="cf-acts">${r.cannot_call ? `<span class="cf-st s-amber" title="${r.cannot_call === 'number to verify' ? 'Inside Sales is verifying this number. Calling and WhatsApp resume when it is confirmed; e-mail the customer meanwhile.' : 'No phone number: reply by e-mail.'}">${r.cannot_call === 'number to verify' ? 'Number being verified' : 'E-mail only'}</span>` : `<button type="button" class="cf-btn cf-ghost" data-cf-call="${esc(r.lead_id)}">${ico('phone')}Call</button>`}<button type="button" class="cf-btn cf-primary" data-cf-log="${esc(r.lead_id)}" title="Open the customer: the next step is shown on top">Open</button></td>
        </tr>`;
      }).join('');
    page.innerHTML = `
      <div class="cf-head">
        <div class="cf-title"><span class="cf-title-ico">${ico('phone')}</span><div><h1>Calls &amp; Follow-ups</h1><p>Manage fresh enquiries, scheduled calls, follow-ups and pending actions.</p></div></div>
        <div class="cf-head-acts"><button type="button" class="cf-btn cf-ghost" data-cf="cards" title="Show the older card view">${ico('grid')}Card view</button>
        <button type="button" class="cf-btn cf-start" data-cf="start"${toCall.length ? '' : ' disabled'}>Start Calling – ${toCall.length} Customer${toCall.length === 1 ? '' : 's'}</button>${note ? `<small class="cf-skip">${esc(note)}</small>` : ''}</div>
      </div>
      <div class="cf-filters">
        ${sel('machine', 'Machine Type', opt('', `All Machines (${all.length})`, st.f.machine) + Object.keys(machines).sort().map((m) => opt(m, `${m} (${machines[m]})`, st.f.machine)).join(''))}
        ${sel('purpose', 'Call Purpose', opt('', 'All Purposes', st.f.purpose) + Object.entries(purposes).map(([k, v]) => opt(k, v, st.f.purpose)).join(''))}
        ${sel('status', 'Status', opt('open', 'All Open', st.f.status) + opt('overdue', 'Overdue', st.f.status) + opt('pending', 'Pending', st.f.status) + opt('', 'Everything', st.f.status))}
        ${sel('assigned', 'Assigned To', opt('me', 'Me', 'me'))}
        <label class="cf-fld"><span>Due From</span><input type="date" data-cf-f="from" value="${esc(st.f.from)}"></label>
        <label class="cf-fld"><span>Due To</span><input type="date" data-cf-f="to" value="${esc(st.f.to)}"></label>
        <button type="button" class="cf-btn cf-ghost cf-reset" data-cf="reset">${ico('reset')}Reset</button>
      </div>
      <div class="cf-kpis">
        ${kpi('fresh', 'phone', 'New enquiries', count('fresh'), 'Not contacted yet', 'blue')}
        ${kpi('today', 'calcheck', "Today's Calls", count('today'), 'Scheduled for today', 'green')}
        ${kpi('overdue', 'alarm', 'Overdue Calls', count('overdue'), 'Require immediate action', 'red')}
        ${kpi('followup', 'refresh', 'Follow-ups', count('followup'), 'Ongoing follow-ups', 'amber')}
        ${kpi('quotation', 'doc', 'Quotation Follow-ups', count('quotation'), 'Pending customer response', 'purple')}
        ${kpi('payment', 'rupee', 'Payment Follow-ups', count('payment'), 'Pending collections', 'teal')}
      </div>
      <div class="cf-table-card">
        <div class="cf-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="cf-tab${st.tab === k ? ' on' : ''}" data-cf-tab="${k}">${l} (${count(k)})</button>`).join('')}
          <button type="button" class="cf-btn cf-ghost cf-export" data-cf="export">${ico('download')}Export</button></div>
        <div class="cf-scroll"><table class="cf-table"><thead><tr><th>#</th><th>Customer / Company</th><th>Machine / Requirement</th><th>Enquiry Source</th><th>Call Status</th><th>Last Response</th><th>Next Action / Due</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${body}</tbody></table></div>
      </div>`;
  }

  async function load() {
    if (st.loading) return; st.loading = true; st.error = ''; render();
    try { [st.data] = await Promise.all([window.api('/se-workboard'), window.seDayPlan ? window.seDayPlan.load(true) : null]); } catch (e) { st.error = (e && e.message) || 'Could not load your calls'; }
    st.loading = false; render();
  }

  async function ensureLead(id) {
    try {
      if (typeof cache === 'undefined' || !cache) return true; // eslint-disable-line no-undef
      cache.leads = cache.leads || []; // eslint-disable-line no-undef
      if (cache.leads.some((l) => l.id === id)) return true; // eslint-disable-line no-undef
      const l = await window.api(`/leads/${encodeURIComponent(id)}`); if (l && l.id) cache.leads.push(l); // eslint-disable-line no-undef
    } catch (_) { /* the call card reports its own error */ }
    return true;
  }
  async function openCard(id, dial) {
    if (typeof window.openQuickCall !== 'function') return;
    await ensureLead(id); window.openQuickCall(id);
    if (!dial) return;
    let n = 0; const t = setInterval(() => { const d = $('qqDial'); n++; if (d && d.offsetParent) { clearInterval(t); d.click(); } else if (n > 20) clearInterval(t); }, 100);
  }

  function exportCsv() {
    if (typeof window.tpExportGate === 'function' && !window.tpExportGate('enquiries_leads', 'calls list')) return;
    if (typeof window.tpExportGate !== 'function' && typeof window.tpCanExport === 'function' && !window.tpCanExport('enquiries_leads')) return;
    const rows = order(filtered(false));
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['Enquiry', 'Customer', 'Company', 'Machine / requirement', 'Enquiry source', 'Call status', 'Call purpose', 'Last response', 'Next action / due', 'Status'].map(q).join(',')]
      .concat(rows.map((r) => [r.lead_id, r.customer, r.company, machineOf(r), r.source, (CALL_STATE[r.call_state] || CALL_STATE.contacted)[0], r.purpose_label, r.previous_response, when(r), (STATUS[r.call_status] || STATUS.open)[0]].map(q).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `calls-and-follow-ups-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cfTab) {
      const k = b.dataset.cfTab;
      st.tab = st.tab === k && b.classList.contains('cf-kpi') ? 'all' : k;
      render(); return;
    }
    if (b.dataset.cfCall) { openCard(b.dataset.cfCall, true); return; }
    if (b.dataset.cfLog) { openCard(b.dataset.cfLog, false); return; }
    const a = b.dataset.cf;
    if (a === 'reset') { clearFilters(); render(); }
    else if (a === 'reload') load();
    else if (a === 'export') exportCsv();
    else if (a === 'cards') { st.mode = 'cards'; render(); if (typeof window.renderTasks === 'function') try { window.renderTasks(); } catch (_) { /* ignore */ } }
    else if (a === 'table') { st.mode = 'table'; render(); load(); }
    else if (a === 'start') { startRun(); }
  }
  // 18 Dec 2026 (Batch 1, B7): runs the whole list the button counts, with the same "Call next" bar as My Day.
  // 18 Dec 2026 (Batch 4): in the order of today's plan (first calls, call-backs, payments, quotations), as My Day shows it.
  const inPlanOrder = (rows) => (window.seDayPlan ? window.seDayPlan.sort(rows) : rows);
  const callList = () => inPlanOrder(order(filtered(true)).filter((x) => (x.overdue || x.today) && !x.cannot_call));
  function startRun() {
    const list = callList(); if (!list.length) return;
    if (window.seMyDayRun && window.seMyDayRun.start) window.seMyDayRun.start(list.map((r) => ({ id: r.lead_id, name: r.customer || 'Customer' })));
    else openCard(list[0].lead_id, false);
  }
  const clearFilters = () => { st.f = { machine: '', purpose: '', status: 'open', from: '', to: '' }; st.tab = 'all'; };
  /** My Day "Start calling": open this page and run the list at once (no second press). Resolves to the number of customers. */
  async function openAndRun() {
    clearFilters(); st.mode = 'table';
    const view = $('view-tasks');
    if (view && !view.classList.contains('active')) { const nav = document.querySelector('#seNavList .nav-item[data-view="tasks"]') || document.querySelector('.nav-item[data-view="tasks"]'); if (nav) nav.click(); }
    for (let i = 0; i < 50 && st.loading; i += 1) await new Promise((r) => setTimeout(r, 100)); // eslint-disable-line no-await-in-loop
    await load(); const n = callList().length; startRun(); return n;
  }
  function onChange(e) { const k = e.target.dataset.cfF; if (!k || k === 'assigned') return; st.f[k] = e.target.value; render(); }

  function init() {
    const view = $('view-tasks'); if (!view || typeof window.api !== 'function') return;
    let was = view.classList.contains('active');
    new MutationObserver(() => { const a = view.classList.contains('active'); if (a && !was && isSe()) { render(); load(); } else if (!a && was) clearFilters(); /* B18: a new visit always starts with the full list */ was = a; }).observe(view, { attributes: true, attributeFilter: ['class'] });
    let wasSe = isSe();
    new MutationObserver(() => { const s = isSe(); if (s !== wasSe) { wasSe = s; st.data = null; st.mode = 'table'; render(); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // A focused queue requested by another screen (My Day board, notices) opens in the card view.
    const focus = window.openSeMyDayFocus;
    if (typeof focus === 'function' && !focus.__cf) { window.openSeMyDayFocus = function () { st.mode = 'cards'; render(); return focus.apply(this, arguments); }; window.openSeMyDayFocus.__cf = true; }
    // Refresh after the call card closes so the previous response and call-back appear at once.
    const close = window.closeQuickCall;
    if (typeof close === 'function' && !close.__cf) { window.closeQuickCall = function () { const r = close.apply(this, arguments); if (isSe() && view.classList.contains('active') && st.mode === 'table') setTimeout(load, 300); return r; }; window.closeQuickCall.__cf = true; }
    if (was && isSe()) { render(); load(); }
  }
  window.seCallsPage = { reload: load, ensureLead, openAndRun, setMode: (m) => { st.mode = m === 'cards' ? 'cards' : 'table'; render(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
