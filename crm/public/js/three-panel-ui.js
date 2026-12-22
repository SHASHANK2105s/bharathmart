/* Three-panel completion (owner's brief, 12 Dec 2026): Inside Sales (2.7), Support / Service Coordinator (2.10) and AMC
 * Coordinator (2.11) sidebars and sections. One small framework (window.tpPanel[key] = { open, current, active, allowed },
 * used by sh-nav-ui.js for 'key>section' sidebar items) and three panels:
 *   isp  Inside Sales            view 'ispanel' (new) + the existing Enquiry Desk (desk-ui.js) for its queues and full list
 *   scp  Support Coordinator     view 'svccoord'; new sections here, the existing screen (scd-ui.js) embedded for
 *                                registering a complaint, ticket detail, follow-ups and escalations
 *   acp  AMC Coordinator         view 'amccoord'; new sections here, the existing screen (acd-ui.js) embedded for contracts,
 *                                expiry, renewals, the maintenance calendar and handovers
 * Data: /api/enquiry-desk/panel/*, /api/service-coordinator/v2/*, /api/amc-coordinator/v2/*, existing action endpoints.
 * Every number on a card comes from the server; a card opens the list that produced it. Uses api() and toast() (app.js). */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const tier = () => { const u = me(); return u ? u.tier : ''; };
  const isSA = () => { const u = me(); return !!u && (u.role === 'admin' || u.tier === 'super_admin'); };
  const n = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const shiftDay = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
  const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
  const fmtMs = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const qs = (o) => Object.entries(o || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const say = (t, bad) => { if (typeof toast === 'function') toast(t, bad ? 'error' : 'ok'); };
  const errText = (e) => (e && e.message) || 'Something went wrong';
  const call = (method, path, body) => api(path, { method, body });

  /* ------------------------------------------------------------------ kit */
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'blue'}">${esc(t)}</span>`;
  const empty = (t) => `<div class="prod-empty">${esc(t)}</div>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat tp-table"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const opt = (items, cur, blank) => `${blank != null ? `<option value="">${esc(blank)}</option>` : ''}${(items || []).map((x) => { const [v, l] = Array.isArray(x) ? x : (x && typeof x === 'object' ? [x.id, x.name] : [x, x]); return `<option value="${esc(v)}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const field = (label, html) => `<label class="prod-f"><span>${label}</span>${html}</label>`;
  const btn = (attrs, label, cls) => `<button type="button" class="btn btn-sm ${cls || 'btn-ghost'}" ${attrs}>${label}</button>`;
  function cards(list, active) {
    return `<div class="tp-cards tp-cards-${list.length}" role="list">${list.map((c) => `<button type="button" role="listitem" class="tp-card${active === c.key ? ' on' : ''}" data-card="${esc(c.key)}" title="${esc(c.hint || '')}">
      <span class="tp-card-l">${esc(c.label)}</span><span class="tp-card-v">${n(c.value)}</span><span class="tp-card-h">${esc(c.hint || '')}</span></button>`).join('')}</div>`;
  }
  function bars(rows, label, value, attr) {
    const list = (rows || []).filter((r) => r);
    if (!list.length) return empty('No data for these filters.');
    const max = Math.max(1, ...list.map((r) => Number(r[value]) || 0));
    return `<ul class="tp-bars">${list.slice(0, 12).map((r) => `<li${attr ? ` ${attr(r)}` : ''}><span class="tp-bar-l" title="${esc(r[label])}">${esc(r[label])}</span><span class="tp-bar"><span style="width:${Math.max(3, ((Number(r[value]) || 0) / max) * 100)}%"></span></span><b>${n(r[value])}</b></li>`).join('')}</ul>`;
  }
  function columns(rows, label, value, value2) {
    if (!rows || !rows.length) return empty('No data for these dates.');
    const max = Math.max(1, ...rows.map((r) => Math.max(Number(r[value]) || 0, value2 ? Number(r[value2]) || 0 : 0)));
    const step = Math.ceil(rows.length / 12);
    return `<div class="tp-cols" role="img" aria-label="Trend">${rows.map((r, i) => `<div class="tp-col" title="${esc(r[label])}: ${n(r[value])}${value2 ? ` / ${n(r[value2])}` : ''}"><span class="tp-col-b" style="height:${((Number(r[value]) || 0) / max) * 100}%"></span>${value2 ? `<span class="tp-col-b tp-col-b2" style="height:${((Number(r[value2]) || 0) / max) * 100}%"></span>` : ''}<small>${i % step === 0 ? esc(String(r[label]).slice(5)) : ''}</small></div>`).join('')}</div>`;
  }
  function tabs(map, counts, cur, key) {
    return `<div class="tp-tabs" role="tablist">${Object.entries(map).map(([k, l]) => `<button type="button" role="tab" class="tp-tab${cur === k ? ' on' : ''}" aria-selected="${cur === k}" data-${key || 'tab'}="${esc(k)}">${esc(l)}${counts && counts[k] != null ? ` <b>${n(counts[k])}</b>` : ''}</button>`).join('')}</div>`;
  }
  function pager(d) {
    if (!d || !d.total || d.total <= d.size) return d && d.total ? `<div class="tp-pager">${n(d.total)} rows</div>` : '';
    const pages = Math.ceil(d.total / d.size);
    return `<div class="tp-pager"><span>Page ${d.page} of ${pages} · ${n(d.total)} rows</span>${btn(`data-pg="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}`, '‹ Previous')}${btn(`data-pg="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}`, 'Next ›')}</div>`;
  }
  // Small modal form. fields: { name, label, type: text|textarea|select|date|number, options, value, required, min }
  function ask(title, fields, okLabel) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'tp-modal-ov';
      ov.innerHTML = `<form class="tp-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${fields.map((f) => field(esc(f.label) + (f.required ? ' *' : ''),
        f.type === 'textarea' ? `<textarea name="${f.name}" rows="3" ${f.required ? 'required' : ''} ${f.min ? `minlength="${f.min}"` : ''}>${esc(f.value || '')}</textarea>`
          : f.type === 'select' ? `<select name="${f.name}" ${f.required ? 'required' : ''}>${opt(f.options, f.value, f.required ? 'Choose…' : '')}</select>`
            : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" ${f.required ? 'required' : ''} ${f.min ? `minlength="${f.min}"` : ''}>`)).join('')}
        <p class="tp-modal-err" role="alert" hidden></p><div class="tp-modal-act"><button type="submit" class="btn btn-primary btn-sm">${esc(okLabel || 'Save')}</button><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button></div></form>`;
      document.body.appendChild(ov);
      const form = ov.querySelector('form'); const done = (v) => { ov.remove(); resolve(v); };
      ov.querySelector('[data-x]').onclick = () => done(null);
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      form.onsubmit = (e) => { e.preventDefault(); const v = {}; new FormData(form).forEach((x, k) => { v[k] = String(x).trim(); }); done(v); };
      const first = form.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  async function act(fn, okMsg, after) { try { const r = await fn(); if (okMsg) say(okMsg); if (after) await after(r); return r; } catch (e) { say(errText(e), true); return null; } }

  /* ------------------------------------------------------------------ notifications (shared by the three panels) */
  // 13 Dec 2026 (Notifications brief): All / Unread / Read, unread count, mark one / all read, and a click opens the
  // enquiry or the exception queue behind the notice (the panel supplies P.notifOpen). Read = any status other than sent.
  async function paneNotifications(P, box) {
    let list;
    try { const all = await api('/notifications?limit=500'); list = Array.isArray(all) ? all : (all.rows || []); }
    catch (e) { box.innerHTML = `<div class="prod-empty">Could not load notifications: ${esc(errText(e))} ${btn('data-nretry', 'Try again')}</div>`; const r = box.querySelector('[data-nretry]'); if (r) r.onclick = () => P.render(); return; }
    const unread = (x) => !x.status || x.status === 'sent';
    const tab = P.st.nTab || 'all';
    const rows = tab === 'unread' ? list.filter(unread) : tab === 'read' ? list.filter((x) => !unread(x)) : list;
    const size = 25; const page = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    const d = { total: rows.length, page, size };
    const nUnread = list.filter(unread).length;
    const canOpen = (x) => !!(P.notifOpen && P.notifOpen(x, true));
    box.innerHTML = `${tabs({ all: 'All', unread: 'Unread', read: 'Read' }, { all: list.length, unread: nUnread, read: list.length - nUnread }, tab, 'ntab')}
      <div class="prod-bar"><span class="prod-mute">${nUnread ? `<b>${n(nUnread)}</b> unread.` : 'Everything is read.'} In-CRM notices only: nothing is sent by e-mail, WhatsApp or SMS from here.</span>${nUnread ? btn('data-nall', 'Mark all as read') : ''}</div>
      ${rows.length ? `<ul class="tp-notes">${rows.slice((page - 1) * size, page * size).map((x) => `<li class="${unread(x) ? 'tp-unread' : ''}">${canOpen(x) ? `<button type="button" class="pp-link" data-nopen="${x.id}"><b>${esc(x.title)}</b></button>` : `<b>${esc(x.title)}</b>`}<br><small>${esc(x.message || '')}</small> <small class="prod-mute">· ${fmtMs(x.sent_at)}</small> ${unread(x) ? btn(`data-nread="${x.id}"`, 'Mark as read') : '<small class="prod-mute">· Read</small>'}</li>`).join('')}</ul>${pager(d)}`
        : empty(tab === 'unread' ? 'No unread notifications.' : tab === 'read' ? 'No read notifications.' : 'No notifications yet. New exceptions, failed captures and unresolved escalations appear here automatically.')}`;
    box.querySelectorAll('[data-ntab]').forEach((b) => { b.onclick = () => { P.st.nTab = b.dataset.ntab; P.st.page = 1; P.render(); }; });
    box.querySelectorAll('[data-pg]').forEach((b) => { b.onclick = () => { P.st.page = Number(b.dataset.pg); P.render(); }; });
    box.querySelectorAll('[data-nread]').forEach((b) => { b.onclick = () => act(() => call('PATCH', `/notifications/${b.dataset.nread}/read`), null, () => P.render()); });
    box.querySelectorAll('[data-nopen]').forEach((b) => { b.onclick = async () => { const x = list.find((y) => String(y.id) === b.dataset.nopen); if (!x) return; if (unread(x)) { try { await call('PATCH', `/notifications/${x.id}/read`); } catch (_) { /* opening still works */ } } P.notifOpen(x, false); }; });
    const all2 = box.querySelector('[data-nall]'); if (all2) all2.onclick = () => act(() => call('POST', '/notifications/mark-all-read'), 'Marked as read', () => P.render());
  }
  // Inside Sales: which screen a notice opens. Exception notices carry their type in the entity id ("is-exc:<id>:<type>:...").
  const IS_NOTICE_QUEUE = { details_missing: 'details', possible_duplicate: 'duplicates', location_verification: 'location', failed_capture: 'failed', unassigned: 'unassigned', assignment_exception: 'assignment_exceptions', language_handover: 'language', number_to_verify: 'number', department_routing: 'routing' };
  function isNotifOpen(x, probe) {
    const m = /^is-exc:\d+:([a-z_]+):/.exec(String(x.entity_id || ''));
    if (m && IS_NOTICE_QUEUE[m[1]]) { if (!probe) ISP.open('exceptions', { queue: IS_NOTICE_QUEUE[m[1]] }); return true; }
    if (/first_contact|is_escalation_unresolved/.test(String(x.type || '')) || /^is-fc:/.test(String(x.entity_id || ''))) { if (!probe) ISP.open('followups', { tab: 'overdue' }); return true; }
    if (x.lead_id) { if (!probe && typeof window.deskOpenLead === 'function') window.deskOpenLead(x.lead_id); return true; }
    return false;
  }

  /* ------------------------------------------------------------------ panel framework */
  const panels = {};
  window.tpPanel = window.tpPanel || {};
  function makePanel(cfg) {
    const P = { ...cfg, st: { section: 'dashboard', page: 1, f: {}, params: {} }, seq: 0 };
    P.allowed = () => { const u = me(); return !!u && (isSA() || cfg.tiers.includes(u.tier)); };
    P.view = () => document.getElementById(`view-${cfg.view}`);
    P.root = () => {
      const v = P.view(); if (!v) return null;
      let r = document.getElementById(cfg.rootId);
      if (!r) { r = document.createElement('div'); r.id = cfg.rootId; r.className = 'prod-root tp-root'; v.insertBefore(r, v.firstChild); }
      return r;
    };
    P.open = (section, params) => {
      if (!P.allowed()) return;
      const sec = cfg.sections.some(([k]) => k === section) || cfg.hidden.includes(section) ? section : 'dashboard';
      if (sec !== P.st.section) { P.st.page = 1; }
      P.st.section = sec; P.st.params = params || {};
      if (params && params.page) P.st.page = params.page;
      if (cfg.external[sec]) { P.st.external = sec; cfg.external[sec](P, P.st.params); setTimeout(sync, 50); return; }
      P.st.external = null;
      const v = P.view();
      if (v && !v.classList.contains('active')) { P.pending = true; const b = document.querySelector(`.nav-item[data-view="${cfg.view}"]`); if (b) b.click(); return; }
      P.render();
    };
    P.current = () => cfg.highlight[P.st.section] || P.st.section;
    P.active = () => { const v = P.view(); return (!!v && v.classList.contains('active')) || (!!cfg.alsoActive && cfg.alsoActive()); };
    P.render = async () => {
      const r = P.root(); if (!r) return;
      if (cfg.onInternal) cfg.onInternal(P);
      r.hidden = false;
      const strip = !cfg.tiers.includes(tier()); // the Super Admin has no section sidebar for this panel: sections as a strip
      const label = (cfg.sections.find(([k]) => k === P.current()) || [])[1] || '';
      r.innerHTML = `<header class="prod-head tp-head"><div><h1>${esc(cfg.title)}${label && P.st.section !== 'dashboard' ? ` · ${esc(label)}` : ''}</h1><p class="prod-sub">${esc(cfg.sub())}</p></div></header>
        ${strip ? `<nav class="tp-strip" aria-label="${esc(cfg.title)} sections">${cfg.sections.map(([k, l]) => `<button type="button" class="tp-strip-b${P.current() === k ? ' on' : ''}" data-sec="${k}">${esc(l)}</button>`).join('')}</nav>` : ''}
        <div class="prod-status prod-status-error" role="alert" hidden id="${cfg.rootId}Err"></div><section class="tp-body" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
      r.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => P.open(b.dataset.sec); });
      const my = ++P.seq; const box = document.createElement('div');
      try { await (cfg.panes[P.st.section] || cfg.panes.dashboard)(P, box); } catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
      if (my !== P.seq) return;
      const body = r.querySelector('.tp-body'); body.replaceChildren(...box.childNodes);
      body.querySelectorAll('[data-pg]').forEach((b) => { b.onclick = () => { P.st.page = Number(b.dataset.pg); P.render(); window.scrollTo(0, 0); }; });
      sync();
    };
    // The view became active (sidebar, Back, or another screen's link): draw the pending section.
    P.watch = () => {
      const v = P.view(); if (!v || v.dataset.tpWatch) return; v.dataset.tpWatch = '1';
      let was = v.classList.contains('active');
      new MutationObserver(() => {
        const now = v.classList.contains('active');
        if (now && !was && P.allowed()) {
          if (P.afterView) { const fn = P.afterView; P.afterView = null; fn(); } // an embedded section waiting for its view
          else if (P.st.external && cfg.external[P.st.external] && cfg.sameView) cfg.external[P.st.external](P, P.st.params);
          else { P.st.external = null; P.render(); }
          P.pending = false;
        }
        was = now;
      }).observe(v, { attributes: true, attributeFilter: ['class'] });
      if (was && P.allowed()) P.render();
    };
    panels[cfg.key] = P;
    window.tpPanel[cfg.key] = { open: P.open, current: P.current, active: P.active, allowed: P.allowed };
    return P;
  }
  // While an existing screen is embedded, people without this panel's sidebar (the Super Admin) keep a section strip.
  // The embedded screen's own header is hidden, so the section title (and, for the Super Admin, the strip) goes here.
  function embedStrip(P, on) {
    const v = P.view(); if (!v) return;
    let bar = document.getElementById(`${P.rootId}Strip`);
    if (!on) { if (bar) bar.hidden = true; return; }
    if (!bar) { bar = document.createElement('div'); bar.id = `${P.rootId}Strip`; bar.className = 'prod-root tp-root tp-embed-head'; v.insertBefore(bar, v.firstChild); }
    bar.hidden = false;
    const label = (P.sections.find(([k]) => k === P.current()) || [])[1] || '';
    const strip = !P.tiers.includes(tier());
    bar.innerHTML = `<header class="prod-head tp-head"><div><h1>${esc(P.title)}${label && label !== 'Dashboard' ? ` · ${esc(label)}` : ''}</h1></div></header>
      ${strip ? `<nav class="tp-strip tp-strip-embed" aria-label="${esc(P.title)} sections">${P.sections.map(([k, l]) => `<button type="button" class="tp-strip-b${P.current() === k ? ' on' : ''}" data-sec="${k}">${esc(l)}</button>`).join('')}</nav>` : ''}`;
    bar.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => P.open(b.dataset.sec); });
  }
  function sync() { if (typeof window.shdNavSync === 'function') window.shdNavSync(); }
  const wire = (box, sel, fn) => box.querySelectorAll(sel).forEach((b) => { b.onclick = () => fn(b); });
  const filterForm = (P, fields) => `<form class="prod-fbar tp-filters" data-ff>${fields.join('')}<button type="submit" class="btn btn-primary btn-sm">Apply</button>${btn('data-fclear', 'Clear')}</form>`;
  function bindFilters(P, box, keys) {
    const f = box.querySelector('[data-ff]'); if (!f) return;
    f.onsubmit = (e) => { e.preventDefault(); keys.forEach((k) => { const el = f.elements[k]; if (el) P.st.f[k] = el.value; }); P.st.page = 1; P.render(); };
    f.querySelectorAll('select').forEach((s) => { s.onchange = () => f.requestSubmit(); });
    const c = f.querySelector('[data-fclear]'); if (c) c.onclick = () => { P.st.f = {}; P.st.page = 1; P.render(); };
  }
  const periodFields = (P) => [field('Period', `<select name="period">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['custom', 'Custom']], P.st.f.period || 'month')}</select>`),
    field('From', `<input type="date" name="from" value="${esc(P.st.f.from || '')}">`), field('To', `<input type="date" name="to" value="${esc(P.st.f.to || '')}">`)];
  // Panel-wide filters only (a section's own search / tab never leaks into another section).
  const GLOBAL_F = ['period', 'state', 'city', 'branch', 'engineer_id', 'machine', 'priority', 'coverage', 'status', 'customer'];
  const svcQ = (P, extra) => { const g = {}; GLOBAL_F.forEach((k) => { if (P.st.f[k]) g[k] = P.st.f[k]; }); return qs({ ...g, from: P.st.f.period === 'custom' ? P.st.f.from : '', to: P.st.f.period === 'custom' ? P.st.f.to : '', ...(extra || {}) }); };

  /* ================================================================== INSIDE SALES */
  const IS_VALIDATION = ['details', 'duplicates', 'invalid', 'location', 'number', 'routing'];
  // 13 Dec 2026: 'attention' (Needs attention) left - it only repeated Details missing + Overdue first response.
  const IS_EXCEPTIONS = ['unassigned', 'overdue', 'details', 'duplicates', 'failed', 'language', 'location', 'invalid', 'assignment_exceptions', 'routing', 'number', 'missed'];
  const IS_ASSIGN = ['unassigned', 'assignment_exceptions', 'language'];
  const isRange = (P) => ({ from: P.st.f.from || `${istToday().slice(0, 8)}01`, to: P.st.f.to || istToday() });
  const isFilters = (P) => ({ ...isRange(P), source: P.st.f.source || '', state: P.st.f.state || '', city: P.st.f.city || '', product: P.st.f.product || '', owner_id: P.st.f.owner_id || '', status: P.st.f.status || '' });
  const deskFilters = (P) => { const f = isFilters(P); return { from: f.from, to: f.to, source: f.source, state: f.state, city: f.city, product: f.product, owner_id: f.owner_id, status: f.status }; };
  const QLABEL = { unassigned: 'Unassigned', overdue: 'Overdue first response', attention: 'Needs attention', details: 'Details missing', duplicates: 'Possible duplicates', failed: 'Failed captures', language: 'Language reassignment', location: 'Location verification', invalid: 'Invalid enquiries', assignment_exceptions: 'Assignment exceptions', routing: 'Request type to confirm', number: 'Number to verify', missed: 'Missed calls' };
  const deskOpen = (P, queue, only, title, mode) => { if (typeof window.deskOpenQueue === 'function') window.deskOpenQueue(queue, deskFilters(P), { only, title, mode }); };

  // Small consistent outline set for the Inside Sales dashboard; decorative only, with labels kept in text.
  const isIcon = (name) => {
    const p = {
      users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
      layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
      bolt: '<path d="m13 2-3 9h7l-6 11 2-9H6l7-11Z"/>',
      user: '<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="8" r="4"/>',
      hourglass: '<path d="M5 3h14M5 21h14M7 3c0 5 5 5 5 9s-5 4-5 9M17 3c0 5-5 5-5 9s5 4 5 9"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
      copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
      pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
      warning: '<path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/>',
      languages: '<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2v3m7 13 5-10 5 10m-8-3h6"/>',
      phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.4 2.8a2 2 0 0 1-.6 1.7L7 10a16 16 0 0 0 6 6l1.8-1.9a2 2 0 0 1 1.7-.6l2.8.4a2 2 0 0 1 1.7 2Z"/>',
      users2: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a6 6 0 0 1 12 0m1-5a5 5 0 0 1 5 5"/>',
      chart: '<path d="M3 3v18h18M8 15l4-4 3 3 6-7"/>',
      funnel: '<path d="M3 4h18l-7 8v6l-4 2v-8Z"/>',
      map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z"/><path d="M9 3v15m6-12v15"/>',
      building: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7h2m4 0h2M8 11h2m4 0h2M8 15h2m4 0h2M10 21v-3h4v3"/>',
      trend: '<path d="M3 17 9 11l4 4 8-9"/><path d="M15 6h6v6"/>',
      refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 2M4 16l2 2a7 7 0 0 0 12.4-3"/>',
      target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
      arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
      check: '<path d="m5 12 4 4L19 6"/>'
    };
    return `<svg class="is-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p[name] || p.chart}</svg>`;
  };

  function sourceDonut(rows) {
    const list = (rows || []).filter(x => Number(x.count) > 0); const total = list.reduce((s, x) => s + Number(x.count), 0);
    if (!total) return empty('No source data for these filters.');
    const palette = ['#267be9', '#13a869', '#8b5ce8', '#ffbf00', '#e55757', '#19a9ad', '#f28c28'];
    let cumulative = 0;
    const slices = list.map((x, i) => { const from = cumulative; cumulative += Number(x.count) / total * 100; return `${palette[i % palette.length]} ${from}% ${cumulative}%`; });
    return `<div class="is-donut-row"><div class="is-donut" style="--is-donut:conic-gradient(${slices.join(',')})" role="img" aria-label="${n(total)} enquiries by source"><span><b>${n(total)}</b><small>Enquiries</small></span></div><ul class="is-legend">${list.map((x, i) => `<li><i style="--dot:${palette[i % palette.length]}"></i><span>${esc(x.source)}</span><b>${n(x.count)} <small>(${Math.round(Number(x.count) / total * 100)}%)</small></b></li>`).join('')}</ul></div>`;
  }

  // Final Inside Sales dashboard renderer (13 Dec 2026): compact two-column monitoring layout.
  async function isDashboard(P, box) {
    const d = await api(`/enquiry-desk/panel/dashboard?${qs(isFilters(P))}`); P.st.dash = d;
    const o = d.options || {}; const cities = (o.cities_by_state || {})[P.st.f.state] || [];
    const tone = { total:'blue', today:'green', assigned:'blue', auto:'purple', manual:'orange', waiting:'red' };
    const ico = { total:'users', today:'calendar', assigned:'layers', auto:'bolt', manual:'user', waiting:'hourglass' };
    const extra = [['invalid','Invalid Enquiries'],['routing','Request Type to Confirm'],['missed','Missed Calls']];
    const tiles = [['unassigned','Unassigned','user','blue'],['overdue','Overdue First Response','clock','red'],['details','Missing Details','edit','amber'],['duplicates','Possible Duplicates','copy','purple'],['location','Location Verification','pin','green'],['failed','Failed Captures','warning','red'],['language','Language Reassignment','languages','blue'],['number','Number to Verify','phone','green'],['assignment_exceptions','Assignment Exceptions','users2','purple']];
    const count = k => n((d.exceptions || []).find(x => x.queue === k)?.count || 0);
    const summary = `<div class="is-summary">${d.cards.map(c => `<button type="button" class="is-kpi is-tone-${tone[c.key] || 'blue'}" data-card="${esc(c.key)}"><span class="is-kpi-icon">${isIcon(ico[c.key])}</span><span class="is-kpi-copy"><span>${esc(c.label)}</span><b>${n(c.value)}</b><small>${esc(c.hint)}</small></span></button>`).join('')}</div>`;
    const trendTime = new Date().toLocaleString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
    const funnel = (d.funnel || []).map(x => ({ ...x, label:x.stage }));
    const recent = (d.recent || []).slice(0, 6);
    box.innerHTML = `<header class="is-page-head"><div><h1>Inside Sales Dashboard</h1><p>Enquiry management, assignment and monitoring</p></div><button type="button" class="is-updated" data-is-refresh>Last updated: ${esc(trendTime)} ${isIcon('refresh')}</button></header>
      ${filterForm(P, [field('Date Range', `<div class="is-date-range"><input aria-label="From" type="date" name="from" value="${esc(isRange(P).from)}"><span>–</span><input aria-label="To" type="date" name="to" value="${esc(isRange(P).to)}"></div>`),field('Source',`<select name="source">${opt(o.sources,P.st.f.source,'All sources')}</select>`),field('State',`<select name="state">${opt(o.states,P.st.f.state,'All states')}</select>`),field('City',`<select name="city">${opt(cities,P.st.f.city,'All cities')}</select>`),field('Product',`<select name="product">${opt(o.products,P.st.f.product,'All products')}</select>`),field('Sales Engineer',`<select name="owner_id">${opt((o.engineers||[]).map(e=>[e.id,e.name]),P.st.f.owner_id,'All engineers')}</select>`),field('Status',`<select name="status">${opt(o.statuses,P.st.f.status,'All statuses')}</select>`)])}
      ${summary}<div class="is-main-grid"><section class="card is-panel"><div class="is-panel-head"><h2>${isIcon('target')} Requires Your Attention</h2><span>All pending work — including past days</span></div><div class="is-exception-grid">${tiles.map(([k,l,i,t])=>`<button type="button" class="is-exception is-ex-${t}" data-is-q="${k}"><span class="is-ex-icon">${isIcon(i)}</span><span class="is-ex-copy"><span>${l}</span><b>${count(k)}</b></span>${isIcon('arrow')}</button>`).join('')}</div><div class="is-more-queues"><b>More queues</b>${extra.map(([k,l])=>`<button type="button" data-is-q="${k}">${l} <strong>${count(k)}</strong>${isIcon('arrow')}</button>`).join('')}<button type="button" data-is-all>View All Exceptions ${isIcon('arrow')}</button></div><small class="is-filter-note">Date range does not hide pending work. Other filters apply where relevant.</small></section>
      <section class="card is-panel"><div class="is-panel-head"><h2>${isIcon('chart')} Enquiry Analytics</h2><small>${esc(d.period.from)} to ${esc(d.period.to)}</small></div><div class="is-analytics-grid"><article class="is-chart-card"><h3>${isIcon('funnel')} Enquiry Funnel</h3>${bars(funnel,'label','count')}<small>Distinct enquiries received in the period. Assigned = currently has engineer; Contacted = first contact or outcome recorded; Quoted = quote linked or quoted/won; Won = lead marked won.</small></article><article class="is-chart-card"><h3>${isIcon('funnel')} By Source</h3>${sourceDonut(d.by_source)}</article><article class="is-chart-card"><h3>${isIcon('map')} By State</h3>${bars(d.by_state,'state','count')}</article><article class="is-chart-card"><h3>${isIcon('building')} By City — Top 5 <button type="button" data-is-reports>Full city report</button></h3>${bars((d.by_city||[]).slice(0,5),'city','count')}</article></div></section></div>
      <div class="is-lower-grid"><section class="card is-panel"><h2>${isIcon('phone')} First Contact Status <small>Assignment cycles in selected period</small></h2>${d.first_contact?`<ul class="is-status-list"><li>${isIcon('check')} Contacted in time <b>${n(d.first_contact.contacted_within_sla)}</b></li><li>${isIcon('clock')} Contacted late <b>${n(d.first_contact.contacted_after_sla)}</b></li><li>${isIcon('clock')} Still overdue <b>${n(d.first_contact.still_overdue)}</b></li></ul>`:empty('No first-contact cycles.')}</section><section class="card is-panel"><h2>${isIcon('trend')} Daily Enquiries Trend</h2><p class="is-caption">Receipts by IST calendar day</p>${columns(d.trend,'date','count')}</section></div>
      <div class="is-bottom-grid"><section class="card is-panel"><div class="is-panel-head"><h2>${isIcon('layers')} Assignment Summary</h2><span>Distinct enquiries · selected period | Automatic ${n(d.assignment.automatic)} | Manual ${n(d.assignment.manual)} | Waiting all-time ${n(d.assignment.waiting)}</span></div>${d.assignment.by_engineer.length?table(['Sales Engineer','Assigned','Open','Contacted','First Contact Overdue'],d.assignment.by_engineer.map(e=>`<tr><td>${esc(e.employee)}</td><td>${n(e.assigned)}</td><td>${n(e.open)}</td><td>${n(e.contacted)}</td><td>${n(e.overdue)}</td></tr>`)):empty('No assigned enquiries in this period.')}</section><section class="card is-panel"><div class="is-panel-head"><h2>${isIcon('clock')} Recent Activity</h2><button type="button" data-is-history>View All</button></div>${recent.length?table(['Date and time','Activity','Enquiry','Customer','Employee'],recent.map(x=>`<tr><td>${fmtMs(x.at)}</td><td>${esc(x.what)}${x.detail?`<br><small>${esc(x.detail)}</small>`:''}</td><td><button type="button" class="pp-link" data-lead="${esc(x.lead_id)}">${esc(x.lead_id)}</button></td><td>${esc(x.customer||'')}</td><td>${esc(x.employee||'—')}</td></tr>`)):empty('No activity in this period.')}</section></div>`;
    bindFilters(P, box, ['from','to','source','state','city','product','owner_id','status']);
    wire(box, '[data-card]', b => { const c=d.cards.find(x=>x.key===b.dataset.card); const t=(c&&c.target)||{}; if(c&&c.key==='today'){const today=istToday();if(window.deskOpenQueue)window.deskOpenQueue('new',{...deskFilters(P),from:today,to:today},{only:['new'],title:'Received Today'});return;} if(c&&c.key==='total'){if(window.deskOpenQueue)window.deskOpenQueue('new',deskFilters(P),{only:['new'],title:'Sales enquiries received in selected period'});return;} P.open(t.section||'enquiries',t); });
    wire(box, '[data-is-q]', b => P.open('exceptions',{queue:b.dataset.isQ}));
    wire(box, '[data-is-all]', () => P.open('exceptions',{queue:'unassigned'})); wire(box, '[data-is-reports]', () => P.open('reports'));
    wire(box, '[data-is-history]', () => P.open('assignment',{tab:'history'})); wire(box, '[data-is-refresh]', () => P.render());
    wire(box, '[data-lead]', b => { if (typeof window.deskOpenLead==='function') window.deskOpenLead(b.dataset.lead); });
  }

  async function isNew(P, box) {
    box.innerHTML = `<section class="card tp-box"><h3>Register a sales enquiry</h3><p>Name, company, phone, e-mail, state, city, PIN, product, source and the customer's description. Only what the customer gave is needed; nothing is invented. The shared intake checks duplicates and assigns an eligible Sales Engineer.</p>
      <p class="prod-mute">Service complaints and AMC requests are registered by the Support Coordinator and the AMC Coordinator.</p>${btn('data-newenq', '+ New Enquiry', 'btn-primary')}</section>`;
    const open = () => { const b = document.getElementById('newEnquiryBtn2'); if (b) b.click(); else say('The enquiry form is not available.', true); };
    wire(box, '[data-newenq]', open);
    if (!P.st.params.noAuto) setTimeout(open, 50);
  }
  async function isAssignment(P, box) {
    const [d, h] = await Promise.all([P.st.dash ? Promise.resolve(P.st.dash) : api(`/enquiry-desk/panel/dashboard?${qs(isFilters(P))}`), api(`/enquiry-desk/panel/assignments?${qs({ ...isFilters(P), method: P.st.params.method || P.st.f.method || '', unique: P.st.params.unique || '', ref: P.st.f.ref || '', customer: P.st.f.customer || '', page: P.st.page })}`)]);
    const c = Object.fromEntries((d.exceptions || []).map((x) => [x.queue, x.count]));
    const m = P.st.params.method || P.st.f.method || '';
    // 13 Dec 2026 (startup automation brief s20): filters, readable reasons, pending attempts and engineer workload.
    const o = d.options || {}; const aCities = (o.cities_by_state || {})[P.st.f.state] || [];
    const aFilters = filterForm(P, [field('From', `<input type="date" name="from" value="${esc(isRange(P).from)}">`), field('To', `<input type="date" name="to" value="${esc(isRange(P).to)}">`),
      field('State', `<select name="state">${opt(o.states, P.st.f.state, 'All states')}</select>`), field('City', `<select name="city">${opt(aCities, P.st.f.city, 'All cities')}</select>`),
      field('Sales Engineer', `<select name="owner_id">${opt((o.engineers || []).map((e) => [e.id, e.name]), P.st.f.owner_id, 'All engineers')}</select>`),
      field('Enquiry reference', `<input type="search" name="ref" value="${esc(P.st.f.ref || '')}" placeholder="ENQ-…">`), field('Customer', `<input type="search" name="customer" value="${esc(P.st.f.customer || '')}" placeholder="Name, company or phone">`)]);
    const pend = h.pending || []; const wl = h.workload || [];
    box.innerHTML = `${aFilters}<p class="tp-note" data-fallback-note>State-level fallback (city not provided): <b>${h.state_level_fallback ? 'On' : 'Off'}</b>. Set by the Super Admin.</p><div class="tp-cards">${IS_ASSIGN.map((q) => `<button type="button" class="tp-card" data-q="${q}"><span class="tp-card-l">${esc(QLABEL[q])}</span><span class="tp-card-v">${n(c[q])}</span><span class="tp-card-h">Open the queue to assign or reassign (reason needed)</span></button>`).join('')}</div>
      <div class="tp-grid2"><section class="card tp-box" data-pending-attempts><h3>Pending assignment attempts (${n(pend.length)})</h3><p class="prod-mute">All dates. Retried automatically when an eligible engineer checks in or coverage changes.</p>${pend.length ? table(['Enquiry', 'Customer', 'Place / machine', 'Why not assigned'], pend.slice(0, 25).map((x) => `<tr><td><button type="button" class="pp-link" data-lead="${esc(x.lead_id)}">${esc(x.lead_id)}</button></td><td>${esc(x.customer || '')}</td><td>${esc([x.city || 'City not provided', x.state].filter(Boolean).join(', '))}<br><small>${esc(x.product || '')}</small></td><td>${esc(x.reason)}</td></tr>`)) : empty('Nothing waiting.')}</section>
      <section class="card tp-box" data-workload><h3>Engineer workload and availability</h3>${wl.length ? table(['Sales Engineer', 'Open enquiries', 'Receiving now', 'General enquiries'], wl.map((u) => `<tr><td>${esc(u.name)}</td><td>${n(u.open)}</td><td>${u.available ? pill('Yes', 'green') : `${pill('No', 'amber')} <small>${esc(u.why_not || '')}</small>`}</td><td>${u.accepts_general ? 'Accepts' : '—'}</td></tr>`)) : empty('No Sales Engineers.')}</section></div>
      <section class="card tp-box"><h3>Assignment history · ${fmtDay(h.period.from)} – ${fmtDay(h.period.to)}</h3>${tabs({ '': 'All', automatic: 'Automatic', manual: 'Manual', state_fallback: 'State-level fallback', general: 'General enquiry', unassigned: 'Not assigned' }, null, m, 'method')}
        ${h.rows.length ? table(['When', 'Enquiry', 'Customer', 'Place', 'From', 'To', 'How', 'Reason', 'By'], h.rows.map((x) => `<tr><td>${fmtMs(x.at)}</td><td><button type="button" class="pp-link" data-lead="${esc(x.lead_id)}">${esc(x.lead_id)}</button></td><td>${esc(x.customer)}</td><td>${esc([x.city, x.state].filter(Boolean).join(', '))}</td><td>${esc(x.from || '—')}</td><td>${esc(x.to || '—')}</td><td>${pill(x.method, x.method === 'Manual' ? 'amber' : x.method === 'Automatic' ? 'green' : 'red')}</td><td title="${esc(x.detail || x.reason || '')}">${esc(x.reason_label || x.reason || '')}</td><td>${esc(x.by || '')}</td></tr>`)) : empty('No assignments for these filters.')}${pager(h)}
        <p class="prod-mute">${esc(h.rules_note)}</p></section>`;
    bindFilters(P, box, ['from', 'to', 'state', 'city', 'owner_id', 'ref', 'customer']);
    wire(box, '[data-q]', (b) => deskOpen(P, b.dataset.q, IS_ASSIGN, 'Assignment & Routing'));
    wire(box, '[data-method]', (b) => { P.st.f.method = b.dataset.method; P.st.params = {}; P.st.page = 1; P.render(); });
    wire(box, '[data-lead]', (b) => { if (typeof window.deskOpenLead === 'function') window.deskOpenLead(b.dataset.lead); });
  }
  // 13 Dec 2026 (owner's design reference + approved corrections): the shared Follow-up Monitoring table
  // (public/js/first-contact-ui.js). Inside Sales goes through the enquiry-desk routes so the existing work lock applies.
  async function isFollowups(P, box) {
    if (typeof window.fcFollowups !== 'function') { box.innerHTML = empty('Follow-up Monitoring did not load. Refresh the page.'); return; }
    // The panel draws each section in a detached box and then moves its children into the page, so the table lives in its
    // own host element (moved with it) and the first load is awaited; later tab / filter renders update the host in place.
    const host = document.createElement('div'); box.appendChild(host);
    await window.fcFollowups(host, { listUrl: '/enquiry-desk/panel/followups', actionBase: '/enquiry-desk/panel/followups', csvUrl: '/api/enquiry-desk/panel/followups.csv',
      tab: P.st.params.tab || 'overdue', title: 'Follow-up Monitoring', sub: 'Track Sales Engineer follow-ups and first contact on sales enquiries. Outcomes are read-only for Inside Sales.' });
  }
  // 13 Dec 2026 (owner's reports redesign): compact cards in the Follow-up Monitoring style. Distinct enquiries and assignment
  // events are shown separately, open exceptions come from the same queues as Exception Queues (all dates), and the CSV link
  // appears only when the server says this login has the Export right.
  async function isReports(P, box) {
    const f = isFilters(P);
    const [d, desk] = await Promise.all([api(`/enquiry-desk/reports?${qs(f)}`), api(`/enquiry-desk?${qs({ ...deskFilters(P), per_page: 10 })}`).catch(() => null)]);
    const r = d.reports || {}; const e = r.enquiries || {}; const as = r.assignments || {}; const ru = as.rules || {};
    const sla = r.sla || {}; const dv = r.duplicate_verification || {}; const o = d.options || {}; const k = d.kpis || {};
    const cityOpts = P.st.f.state ? ((o.cities_by_state || {})[P.st.f.state] || []) : [];
    const kpi = (label, value, note, tone) => `<div class="isr-kpi${tone ? ` isr-kpi-${tone}` : ''}"><span>${esc(label)}</span><b>${n(value)}</b>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
    const card = (title, body, wide, attr) => `<section class="isr-card${wide ? ' isr-wide' : ''}"${attr ? ` ${attr}` : ''}><h3>${esc(title)}</h3>${body}</section>`;
    const b = (rows, key) => bars((rows || []).map((x) => ({ l: x[key] || 'Not recorded', v: x.count })), 'l', 'v');
    const counts = (desk && desk.counts) || {};
    const exc = IS_EXCEPTIONS.map((q) => ({ q, l: QLABEL[q] || q, v: Number(counts[q]) || 0 })).filter((x) => x.v > 0);
    const engineers = (as.by_engineer || []).slice().sort((x, y) => (y.enquiries || 0) - (x.enquiries || 0));
    const slaEmp = Object.values(sla.by_employee || {});
    const avg = sla.average_first_contact_ms != null ? `${Math.round(sla.average_first_contact_ms / 60000)} min average to first contact` : 'No first contact yet in this period';
    box.innerHTML = `<div class="isr-wrap" data-is-reports>
      ${filterForm(P, [field('From', `<input type="date" name="from" value="${esc(f.from)}">`), field('To', `<input type="date" name="to" value="${esc(f.to)}">`),
        field('Source', `<select name="source">${opt(o.sources, P.st.f.source, 'All sources')}</select>`), field('State', `<select name="state">${opt(o.states, P.st.f.state, 'All states')}</select>`),
        field('City', `<select name="city" ${cityOpts.length ? '' : 'disabled'}>${opt(cityOpts, P.st.f.city, P.st.f.state ? 'All cities' : 'Choose a state first')}</select>`),
        field('Product', `<select name="product">${opt(o.products, P.st.f.product, 'All products')}</select>`), field('Sales Engineer', `<select name="owner_id">${opt(o.engineers, P.st.f.owner_id, 'All engineers')}</select>`)])}
      <div class="prod-bar">${d.can_export ? `<a class="btn btn-ghost btn-sm" data-isr-csv href="/api/enquiry-desk/reports.csv?${qs(deskFilters(P))}" download>Download Excel (CSV)</a><span class="prod-mute">Every download is logged.</span>` : '<span class="prod-mute">Downloads need the Export right.</span>'}<span class="prod-mute">Period ${esc(fmtDay(f.from))} – ${esc(fmtDay(f.to))}. Service and AMC figures are in the coordinator panels.</span></div>
      <div class="isr-kpis" data-isr-kpis>
        ${kpi('Enquiries received', e.total, 'distinct enquiries in the period')}
        ${kpi('Enquiries assigned', as.distinct_enquiries, `${n(as.events)} assignment events`)}
        ${kpi('Waiting for assignment', k.waiting_for_assignment, 'received in the period', k.waiting_for_assignment ? 'amber' : '')}
        ${kpi('First contact overdue', k.first_contact_overdue, 'same rule as Follow-up Monitoring', k.first_contact_overdue ? 'red' : '')}
        ${kpi('Open exceptions', exc.reduce((s, x) => s + x.v, 0), 'all dates, as in Exception Queues', exc.length ? 'amber' : '')}
      </div>
      <div class="isr-grid">
        ${card('Enquiries by source', b(e.by_source, 'source'))}${card('Enquiries by state', b(e.by_state, 'state'))}
        ${card('Enquiries by city', b(e.by_city, 'city'))}${card('Machine requirement', bars((e.by_machine || []).map((x) => ({ l: x.label, v: x.count })), 'l', 'v'))}
        ${card('Assignment by Sales Engineer', engineers.length ? table(['Sales Engineer', 'Enquiries', 'Assignment events', 'Automatic', 'Manual', 'Open now'], engineers.map((x) => `<tr><td>${esc(x.employee)}</td><td><b>${n(x.enquiries)}</b></td><td>${n(x.events != null ? x.events : x.assigned)}</td><td>${n(x.automatic)}</td><td>${n(x.manual)}</td><td>${n(x.open)}</td></tr>`)) + '<p class="isr-note">Enquiries counts each enquiry once. An enquiry moved between engineers is one enquiry with several assignment events.</p>' : empty('No assignments for these filters.'), true, 'data-isr-engineers')}
        ${card('Assignment rules used', `<ul class="tp-kv"><li>Distinct enquiries assigned <b>${n(ru.distinct_enquiries)}</b></li><li>Assignment events <b>${n(ru.events)}</b></li><li>State-level fallback <b>${n(ru.state_fallback)}</b></li><li>All Cities without a city <b>${n(ru.all_cities_no_city)}</b></li><li>General machine enquiry <b>${n(ru.general)}</b></li><li>Manual <b>${n(ru.manual)}</b></li></ul>`, false, 'data-rule-report')}
        ${card('First contact (SLA)', `<ul class="tp-kv"><li>Contacted in time <b>${n(sla.contacted_within_sla)}</b></li><li>Contacted late <b>${n(sla.contacted_after_sla)}</b></li><li>Still overdue <b>${n(sla.still_overdue)}</b></li></ul><p class="isr-note">${esc(avg)}</p>`)}
        ${card('First contact by Sales Engineer', slaEmp.length ? table(['Sales Engineer', 'Assigned', 'In time', 'Late', 'Overdue'], slaEmp.map((x) => `<tr><td>${esc(x.employee)}</td><td>${n(x.assigned)}</td><td>${n(x.within_sla)}</td><td>${n(x.after_sla)}</td><td>${x.overdue ? pill(String(x.overdue), 'red') : '0'}</td></tr>`)) : empty('No first-contact cycles in this period.'), true)}
        ${card('Exceptions open now', exc.length ? `<ul class="isr-bars">${exc.map((x) => `<li><span><button type="button" class="pp-link" data-isr-q="${esc(x.q)}">${esc(x.l)}</button></span><span class="isr-bar"><i style="width:${Math.max(4, (x.v / Math.max(...exc.map((y) => y.v))) * 100)}%"></i></span><b>${n(x.v)}</b></li>`).join('')}</ul>` : empty(desk ? 'No open exceptions.' : 'Exception counts could not be loaded.'), false, 'data-isr-exceptions')}
        ${card('Failed captures', ((r.failed_captures || {}).by_reason || []).length ? b(r.failed_captures.by_reason, 'reason') : empty('No failed captures.'))}
        ${card('Duplicates and verification', `<ul class="tp-kv"><li>Possible duplicates open <b>${n(dv.possible_duplicates)}</b></li><li>Duplicates reviewed <b>${n(dv.reviewed_duplicates)}</b></li><li>Location checks open <b>${n(dv.location_pending)}</b></li><li>Customer details corrected <b>${n(dv.corrected_customer_details)}</b></li></ul>`)}
        ${card('Enquiries by status', b(e.by_status, 'status'))}
      </div></div>`;
    bindFilters(P, box, ['from', 'to', 'source', 'state', 'city', 'product', 'owner_id']);
    const stSel = box.querySelector('[data-ff] select[name="state"]'); if (stSel) stSel.onchange = () => { P.st.f.state = stSel.value; P.st.f.city = ''; P.st.page = 1; P.render(); };
    wire(box, '[data-isr-q]', (x) => deskOpen(P, x.dataset.isrQ, IS_EXCEPTIONS, 'Exception Queues', 'exceptions'));
  }
  const ISP = makePanel({
    key: 'isp', view: 'ispanel', rootId: 'tpIsp', tiers: ['inside_sales'], title: 'Inside Sales',
    sub: () => { const u = me() || {}; return `${u.name || ''} · ${isSA() ? 'All states' : (u.state || '')} · enquiry desk: validation, assignment and monitoring (no calls, prices or orders)`; },
    sections: [['dashboard', 'Dashboard'], ['enquiries', 'Enquiries'], ['new', 'New Enquiry'], ['validation', 'Enquiry Validation'], ['assignment', 'Assignment & Routing'], ['followups', 'Follow-up Monitoring'], ['exceptions', 'Exception Queues'], ['reports', 'Reports & Analytics'], ['notifications', 'Notifications']],
    hidden: [], highlight: {},
    panes: { dashboard: isDashboard, new: isNew, assignment: isAssignment, followups: isFollowups, reports: isReports, notifications: (P, b) => paneNotifications(P, b) },
    notifOpen: (x, probe) => isNotifOpen(x, probe),
    external: {
      enquiries: () => { if (typeof window.deskOpenFull === 'function') window.deskOpenFull(); },
      validation: (P, p) => deskOpen(P, p.queue && IS_VALIDATION.includes(p.queue) ? p.queue : 'details', IS_VALIDATION, 'Enquiry Validation'),
      exceptions: (P, p) => deskOpen(P, p.queue && IS_EXCEPTIONS.includes(p.queue) ? p.queue : 'unassigned', IS_EXCEPTIONS, 'Exception Queues', 'exceptions'),
    },
    // The desk (Enquiries view) belongs to this panel for Inside Sales: keep the sidebar highlight on the section.
    alsoActive: () => { const v = document.getElementById('view-enquiries'); return !!v && v.classList.contains('active') && tier() === 'inside_sales'; },
  });

  /* ================================================================== SUPPORT / SERVICE COORDINATOR */
  const STATUS = { new: ['New', 'teal'], assigned: ['Assigned', 'blue'], visit_scheduled: ['Visit booked', 'blue'], in_progress: ['In progress', 'amber'], resolved: ['Resolved', 'green'], closed: ['Closed', 'slate'] };
  const stPill = (s) => pill((STATUS[s] || [s])[0], (STATUS[s] || [])[1] || 'slate');
  const PTONE = { urgent: 'red', high: 'amber', normal: 'blue', low: 'slate' };
  const COV_TONE = { amc: 'green', warranty: 'teal', chargeable: 'amber', unknown: 'slate' };
  const tOpen = (id) => `<button type="button" class="pp-link" data-ticket="${esc(id)}">${esc(id)}</button>`;
  const ticketCells = (r) => `<td>${tOpen(r.id)}<br><small>${fmtMs(r.created_at)}</small></td><td>${esc(r.customer)}<br><small>${esc(r.phone || '')}</small></td><td>${esc(r.product || '—')}<br><small>${esc(r.serial || '')}</small></td><td>${pill(r.priority_label || r.priority, PTONE[r.priority])}</td><td>${stPill(r.status)}</td><td>${esc(r.engineer || '—')}</td>`;
  const TICKET_HEAD = ['Ticket', 'Customer', 'Machine', 'Priority', 'Status', 'Engineer'];
  const scEmbed = (tab, id) => { const r = document.getElementById('tpScp'); if (r) r.hidden = true; embedStrip(SCP, true); if (typeof window.scdEmbed === 'function') window.scdEmbed(tab, id); };
  const linkTickets = (P, box) => wire(box, '[data-ticket]', (b) => { P.st.back = P.st.section; P.open('ticket', { id: b.dataset.ticket }); });
  async function scDashboard(P, box) {
    const d = await api(`/service-coordinator/v2/dashboard?${svcQ(P)}`); P.st.dash = d; const o = d.options;
    box.innerHTML = `${filterForm(P, [...periodFields(P), field('State', `<select name="state">${opt(o.states, P.st.f.state, 'All')}</select>`), field('City', `<select name="city">${opt(o.cities, P.st.f.city, 'All')}</select>`), field('Branch', `<select name="branch">${opt(o.branches, P.st.f.branch, 'All')}</select>`),
      field('Engineer', `<select name="engineer_id">${opt(o.engineers, P.st.f.engineer_id, 'All')}</select>`), field('Machine', `<input name="machine" value="${esc(P.st.f.machine || '')}" placeholder="Model or serial">`), field('Priority', `<select name="priority">${opt(o.priorities, P.st.f.priority, 'All')}</select>`),
      field('Coverage', `<select name="coverage">${opt(Object.entries(o.coverage), P.st.f.coverage, 'All')}</select>`), field('Status', `<select name="status">${opt(Object.entries(STATUS).map(([k, v]) => [k, v[0]]), P.st.f.status, 'All')}</select>`)])}
      ${cards(d.cards)}
      <div class="tp-grid">
        <section class="card tp-box"><h3>Tickets by status</h3>${bars(d.charts.status.map((x) => ({ ...x, label: (STATUS[x.label] || [x.label])[0] })), 'label', 'value')}</section>
        <section class="card tp-box"><h3>By category</h3>${bars(d.charts.category, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Created and resolved per day</h3>${columns(d.charts.trend, 'day', 'created', 'resolved')}<p class="prod-mute tp-legend"><i class="tp-k1"></i> created <i class="tp-k2"></i> resolved</p></section>
        <section class="card tp-box"><h3>By priority</h3>${bars(d.charts.priority, 'label', 'value')}</section>
        <section class="card tp-box"><h3>By state / branch</h3>${bars(d.charts.state.length > 1 ? d.charts.state : d.charts.branch, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Coverage</h3>${bars(d.charts.coverage, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Pending actions</h3><ul class="tp-kv">${d.pending_actions.map((x) => `<li><button type="button" class="pp-link" data-sec="${x.section}">${esc(x.label)}</button> <b>${n(x.value)}</b></li>`).join('')}</ul></section>
        <section class="card tp-box tp-wide"><h3>Engineers (open tickets)</h3>${d.engineers.length ? table(['Engineer', 'Open', 'Visits today', 'Delayed'], d.engineers.map((e) => `<tr><td>${esc(e.name)}</td><td>${n(e.open)}</td><td>${n(e.today)}</td><td>${e.overdue ? pill(n(e.overdue), 'red') : '0'}</td></tr>`)) : empty('No engineer has open tickets.')}</section>
        <section class="card tp-box tp-wide"><h3>Upcoming visits</h3>${d.upcoming_visits.length ? table(['Date', 'Ticket', 'Customer', 'Engineer', 'Customer confirmed'], d.upcoming_visits.map((v) => `<tr><td>${fmtDay(v.visit_date)}</td><td>${tOpen(v.id)}</td><td>${esc(v.customer)}</td><td>${esc(v.engineer || '—')}</td><td>${v.confirmed ? pill('Yes', 'green') : pill('Not yet', 'amber')}</td></tr>`)) : empty('No visits booked.')}</section>
        <section class="card tp-box tp-wide"><h3>Recent activity</h3>${d.activity.length ? `<ul class="tp-kv">${d.activity.map((a) => `<li>${fmtMs(a.at)} · ${tOpen(a.ticket)} · ${esc(a.action)} <span class="prod-mute">${esc(a.by || '')}</span></li>`).join('')}</ul>` : empty('No activity yet.')}</section>
      </div>`;
    bindFilters(P, box, ['period', 'from', 'to', 'state', 'city', 'branch', 'engineer_id', 'machine', 'priority', 'coverage', 'status']);
    wire(box, '[data-card]', (b) => P.open('tickets', { card: b.dataset.card }));
    wire(box, '[data-sec]', (b) => P.open(b.dataset.sec));
    linkTickets(P, box);
  }
  async function scTickets(P, box) {
    const card = P.st.params.card != null ? P.st.params.card : (P.st.f.card || '');
    P.st.f.card = card;
    const d = await api(`/service-coordinator/v2/list?${svcQ(P, { card, search: P.st.f.search || '', page: P.st.page })}`);
    const cardsMeta = (P.st.dash && P.st.dash.cards) || [];
    box.innerHTML = `<form class="prod-fbar" data-fs>${field('Card', `<select name="card">${opt(cardsMeta.map((c) => [c.key, c.label]), card, 'All tickets')}</select>`)}${field('Search', `<input type="search" name="q" value="${esc(P.st.f.search || '')}" placeholder="Ticket, customer, phone, serial…">`)}<button class="btn btn-primary btn-sm">Apply</button></form>
      ${d.rows.length ? table([...TICKET_HEAD, 'Visit', 'Coverage', 'Age'], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${r.visit_date ? fmtDay(r.visit_date) : '—'}</td><td>${pill(r.coverage_label, COV_TONE[r.coverage])}</td><td>${n(r.age_hours)} h${r.delayed ? ` ${pill('Delayed', 'red')}` : ''}</td></tr>`)) : empty('No tickets for these filters.')}${pager(d)}`;
    const fs = box.querySelector('[data-fs]'); fs.onsubmit = (e) => { e.preventDefault(); P.st.f.card = fs.elements.card.value; P.st.params = {}; P.st.f.search = fs.elements.q.value.trim(); P.st.page = 1; P.render(); };
    fs.elements.card.onchange = () => fs.requestSubmit();
    linkTickets(P, box);
  }
  async function scValidation(P, box) {
    const d = await api(`/service-coordinator/v2/validation?${svcQ(P, { page: P.st.page })}`);
    box.innerHTML = `<p class="tp-note">New complaints not yet checked: ${n(d.counts.total)} · with missing details ${n(d.counts.missing)} · possible repeat on the same machine ${n(d.counts.duplicates)}. A repeat fault is not a duplicate: check before linking.</p>
      ${d.rows.length ? table([...TICKET_HEAD, 'Missing', 'Warranty / AMC', ''], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${r.missing.length ? r.missing.map((m) => pill(m, 'amber')).join(' ') : pill('Complete', 'green')}${r.possible_duplicate ? ` ${pill('Repeat machine', 'red')}` : ''}</td><td>${pill(r.coverage_label, COV_TONE[r.coverage])}</td><td>${btn(`data-verify="${esc(r.id)}"`, 'Mark validated', 'btn-primary')}</td></tr>`)) : empty('Every open complaint is validated.')}${pager(d)}`;
    linkTickets(P, box);
    wire(box, '[data-verify]', async (b) => { const v = await ask(`Validate ${b.dataset.verify}`, [{ name: 'note', label: 'What was checked (customer, machine / serial, location, warranty / AMC)', type: 'textarea', required: true, min: 3 }], 'Mark validated'); if (v) act(() => call('POST', `/service-coordinator/tickets/${encodeURIComponent(b.dataset.verify)}/verify`, v), 'Validated', () => P.render()); });
  }
  async function scAssignment(P, box) {
    const d = await api(`/service-coordinator/v2/assignment?${svcQ(P, { page: P.st.page })}`);
    box.innerHTML = `<p class="tp-note">${esc(d.note)} Response time rule: an engineer within ${n(d.response_hours)} h.</p>
      <section class="card tp-box"><h3>Waiting for an engineer (${n(d.waiting.total)})</h3>${d.waiting.rows.length ? table([...TICKET_HEAD, 'Waiting', 'Reason', 'Suggested engineers (read-only)'], d.waiting.rows.map((r) => `<tr>${ticketCells(r)}<td>${n(r.waiting_hours)} h ${r.overdue ? pill('Overdue', 'red') : ''}</td><td>${esc(r.reason || (r.forwarded ? 'With the Service Manager' : '—'))}</td><td>${r.recommended.length ? r.recommended.map((e) => `${esc(e.name)} <small>(${n(e.open)} open${e.same_city ? ', same city' : ''})</small>`).join('<br>') : '<span class="prod-mute">No eligible engineer free</span>'}</td></tr>`)) : empty('No ticket is waiting for an engineer.')}${pager(d.waiting)}</section>
      <section class="card tp-box"><h3>Engineers in your area</h3>${d.engineers.length ? table(['Engineer', 'City', 'Open tickets', 'Today'], d.engineers.map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(e.city || '—')}</td><td>${n(e.open)}</td><td>${e.on_leave ? pill('On leave', 'amber') : e.overloaded ? pill('Overloaded', 'red') : pill('Available', 'green')}</td></tr>`)) : empty('No service engineers in your area.')}</section>
      <section class="card tp-box"><h3>Assigned and open (${n(d.assigned_count)})</h3>${d.assigned.length ? table([...TICKET_HEAD, 'Assigned'], d.assigned.slice(0, 50).map((r) => `<tr>${ticketCells(r)}<td>${fmtMs(r.assigned_at)}</td></tr>`)) : empty('None.')}</section>`;
    linkTickets(P, box);
  }
  async function scVisits(P, box) {
    const tab = P.st.f.vTab || 'today';
    const d = await api(`/service-coordinator/v2/visits?${svcQ(P, { tab, page: P.st.page })}`);
    box.innerHTML = `${tabs(d.tabs, d.counts, d.tab, 'vtab')}<p class="tp-note">Confirm the date with the customer from the ticket. Another date or a conflict goes to the Service Manager (who books the engineer); a visit is completed only by the engineer.</p>
      ${d.rows.length ? table(['Ticket', 'Customer', 'Machine', 'Engineer', 'Visit date', 'Proposed / confirmed', 'Customer', 'Place'], d.rows.map((v) => `<tr><td>${tOpen(v.id)}</td><td>${esc(v.customer)}<br><small>${esc(v.phone || '')}</small></td><td>${esc(v.machine || '—')}</td><td>${esc(v.engineer || '—')}</td><td>${fmtDay(v.visit_date)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${v.proposed_date ? fmtDay(v.proposed_date) : '—'} / ${v.confirmed_date ? fmtDay(v.confirmed_date) : '—'}</td><td>${v.confirmation ? esc((d.statuses || {})[v.confirmation] || v.confirmation) : pill('Not contacted', 'amber')}</td><td>${esc(v.address || '')}</td></tr>`)) : empty('No visits in this list.')}${pager(d)}`;
    wire(box, '[data-vtab]', (b) => { P.st.f.vTab = b.dataset.vtab; P.st.page = 1; P.render(); });
    linkTickets(P, box);
  }
  async function scCoverage(P, box) {
    const cov = P.st.f.cov || '';
    const d = await api(`/service-coordinator/v2/coverage?${svcQ(P, { coverage: cov, page: P.st.page })}`);
    box.innerHTML = `${tabs({ '': 'All', ...d.coverage }, { '': Object.values(d.counts).reduce((a, b) => a + b, 0), ...d.counts }, cov, 'cov')}<p class="tp-note">Coverage is read from the machine's warranty and the customer's AMC; terms are not changed here. A new AMC or renewal belongs to the AMC Coordinator: use "Not a service request".</p>
      ${d.rows.length ? table([...TICKET_HEAD, 'Coverage', 'Warranty ends', 'AMC', ''], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${pill(r.coverage_label, COV_TONE[r.coverage])}</td><td>${r.warranty_end ? fmtDay(r.warranty_end) : '—'}</td><td>${r.amc_id ? `${esc(r.amc_id)}<br><small>${fmtMs(r.amc_expiry)}</small>` : '—'}</td><td>${btn(`data-rtype="${esc(r.id)}"`, 'Not a service request')}</td></tr>`)) : empty('No open tickets.')}${pager(d)}`;
    wire(box, '[data-cov]', (b) => { P.st.f.cov = b.dataset.cov; P.st.page = 1; P.render(); });
    linkTickets(P, box);
    wire(box, '[data-rtype]', async (b) => { const v = await ask(`Send ${b.dataset.rtype} to the right desk`, [{ name: 'to_type', label: 'This request is really', type: 'select', options: [['amc', 'An AMC request (AMC Coordinator)'], ['sales', 'A sales enquiry (Inside Sales)']], required: true }, { name: 'reason', label: 'Why', type: 'textarea', required: true, min: 5 }], 'Send'); if (v) act(() => call('POST', `/service-coordinator/v2/tickets/${encodeURIComponent(b.dataset.rtype)}/correct-type`, v), 'Sent; the ticket stays as it is until that desk acts', () => P.render()); });
  }
  async function scSpares(P, box) {
    const s = P.st.f.spStatus || '';
    const d = await api(`/service-coordinator/v2/spares?${qs({ status: s, page: P.st.page })}`);
    box.innerHTML = `${tabs({ '': 'Open', ...d.statuses }, d.counts, s, 'sps')}<p class="tp-note">Follow-up only: stock, purchase and prices are with Stores and Purchase. Waiting too long: ${n(d.overdue)}.</p>
      ${d.rows.length ? table(['Request', 'Ticket', 'Customer', 'Part', 'Qty', 'Requested', 'By', 'Status'], d.rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${r.ticket ? tOpen(r.ticket) : '—'}</td><td>${esc(r.customer || '—')}</td><td>${esc(r.part)}${r.code ? `<br><small>${esc(r.code)}</small>` : ''}</td><td>${n(r.qty)}</td><td>${fmtMs(r.requested_at)}<br><small>${n(r.age_days)} days</small></td><td>${esc(r.requested_by || '')}</td><td>${pill(r.status_label, r.overdue ? 'red' : r.status === 'issued' ? 'green' : 'blue')}</td></tr>`)) : empty('No spare requests in this list.')}${pager(d)}`;
    wire(box, '[data-sps]', (b) => { P.st.f.spStatus = b.dataset.sps; P.st.page = 1; P.render(); });
    linkTickets(P, box);
  }
  async function scReports(P, box) {
    const d = await api(`/service-coordinator/v2/service-reports?${svcQ(P, { page: P.st.page })}`);
    box.innerHTML = `<p class="tp-note">Not written ${n(d.counts.not_written)} · waiting for the Service Manager's review ${n(d.counts.review)} · overdue ${n(d.counts.overdue)}. The coordinator cannot edit an engineer's report.</p>
      ${d.rows.length ? table([...TICKET_HEAD, 'Report', 'Since', ''], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${pill(r.state_label, r.overdue ? 'red' : 'amber')}</td><td>${n(r.hours)} h</td><td>${r.state_label === 'Report not written' && r.engineer ? btn(`data-remind="${esc(r.id)}"`, 'Remind engineer') : ''}</td></tr>`)) : empty('No service reports pending.')}${pager(d)}`;
    linkTickets(P, box);
    wire(box, '[data-remind]', async (b) => { const v = await ask(`Remind the engineer · ${b.dataset.remind}`, [{ name: 'note', label: 'Note (optional)', type: 'textarea' }], 'Send reminder'); if (v) act(() => call('POST', `/service-coordinator/v2/tickets/${encodeURIComponent(b.dataset.remind)}/remind-engineer`, v), 'Reminder sent', () => P.render()); });
  }
  async function scFeedback(P, box) {
    const tab = P.st.f.fbTab || 'pending';
    const d = await api(`/service-coordinator/v2/feedback?${svcQ(P, { tab, page: P.st.page })}`);
    box.innerHTML = `${tabs({ pending: 'Awaiting customer', received: 'Feedback received', unhappy: 'Not satisfied' }, d.counts, tab, 'fb')}
      <div class="prod-bar"><span class="prod-mute">Average rating: ${d.average_rating == null ? '—' : `${d.average_rating} / 5`} · overdue ${n(d.counts.overdue)}. "Still not working" never closes a ticket: the Service Manager decides.</span>${btn('data-fu', 'Customer follow-ups')}</div>
      ${d.rows.length ? (tab === 'pending'
        ? table([...TICKET_HEAD, 'Resolved', 'Last answer', ''], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${fmtMs(r.resolved_at)}<br><small>${n(r.days)} days</small> ${r.overdue ? pill('Overdue', 'red') : ''}</td><td>${esc(r.last || '—')}</td><td>${btn(`data-ticket="${esc(r.id)}"`, 'Record customer answer', 'btn-primary')}</td></tr>`))
        : table(['Ticket', 'Customer', 'Engineer', 'Outcome', 'Rating', 'Concerns / comment', 'On'], d.rows.map((r) => `<tr><td>${tOpen(r.id)}</td><td>${esc(r.customer)}</td><td>${esc(r.engineer || '—')}</td><td>${esc(r.outcome || '—')}</td><td>${r.rating ? `${r.rating} / 5` : '—'}</td><td>${esc(r.concerns || r.comment || '')}</td><td>${fmtDay(r.on)}</td></tr>`))) : empty('Nothing here.')}${pager(d)}`;
    wire(box, '[data-fb]', (b) => { P.st.f.fbTab = b.dataset.fb; P.st.page = 1; P.render(); });
    wire(box, '[data-fu]', () => P.open('followups'));
    linkTickets(P, box);
  }
  async function scExceptions(P, box) {
    const kind = P.st.f.exKind || 'response';
    const d = await api(`/service-coordinator/v2/exceptions?${svcQ(P, { kind, page: P.st.page })}`);
    box.innerHTML = `${tabs(d.kinds, d.counts, d.kind, 'ek')}<div class="prod-bar"><span class="prod-mute">Limits are set by the Super Admin. A notice is sent once per item; the item leaves the list when it is resolved.</span>${btn('data-escs', 'Escalations')}</div>
      ${d.rows.length ? table([...TICKET_HEAD, 'Age', 'Coverage'], d.rows.map((r) => `<tr>${ticketCells(r)}<td>${n(r.age_hours)} h</td><td>${pill(r.coverage_label, COV_TONE[r.coverage])}</td></tr>`)) : empty('No tickets in this exception.')}${pager(d)}`;
    wire(box, '[data-ek]', (b) => { P.st.f.exKind = b.dataset.ek; P.st.page = 1; P.render(); });
    wire(box, '[data-escs]', () => P.open('escalations'));
    linkTickets(P, box);
  }
  async function scHistory(P, box) {
    const q = P.st.f.hq || '';
    const d = q.length >= 3 ? await api(`/service-coordinator/v2/history?${qs({ q })}`) : null;
    box.innerHTML = `<form class="prod-fbar" data-fs>${field('Customer, phone, serial number, model or ticket', `<input type="search" name="q" minlength="3" value="${esc(q)}" required>`)}<button class="btn btn-primary btn-sm">Search</button></form>
      ${!d ? empty('Type at least 3 characters.') : `<p class="tp-note">${n(d.summary.tickets)} tickets · ${n(d.summary.open)} open · repeat machines ${n(d.summary.repeat_machines)}</p>
      <section class="card tp-box"><h3>Service tickets</h3>${d.tickets.length ? table([...TICKET_HEAD, 'Resolution', 'Feedback'], d.tickets.map((r) => `<tr>${ticketCells(r)}<td>${r.resolution_hours != null ? `${r.resolution_hours} h` : '—'}</td><td>${r.feedback ? `${r.feedback.rating} / 5` : '—'}</td></tr>`)) : empty('No tickets.')}</section>
      <section class="card tp-box"><h3>Visits</h3>${d.visits.length ? table(['Visit', 'Ticket', 'Date', 'Engineer', 'Status'], d.visits.map((v) => `<tr><td>${esc(v.id)}</td><td>${tOpen(v.service_complaint_id)}</td><td>${fmtDay(v.scheduled_date)}</td><td>${esc(v.engineer || '—')}</td><td>${esc(v.status)}</td></tr>`)) : empty('No visits.')}</section>
      <section class="card tp-box"><h3>Machines</h3>${d.machines.length ? table(['Model', 'Serial', 'Customer', 'Installed', 'Warranty', 'AMC'], d.machines.map((m) => `<tr><td>${esc(m.model || '—')}</td><td>${esc(m.serial || '—')}</td><td>${esc(m.customer || '—')}</td><td>${fmtDay(m.installed)}</td><td>${m.warranty ? esc(`${m.warranty.status} · ${m.warranty.end_date || ''}`) : '—'}</td><td>${m.amc ? esc(`${m.amc.id} · ${m.amc.status}`) : '—'}</td></tr>`)) : empty('No machines.')}</section>`}`;
    box.querySelector('[data-fs]').onsubmit = (e) => { e.preventDefault(); P.st.f.hq = e.target.elements.q.value.trim(); P.render(); };
    linkTickets(P, box);
  }
  async function reportsPane(P, box, base, defKind) {
    const kind = P.st.f.rKind || defKind;
    const query = svcQ(P, { kind, period: P.st.f.period || '90d' });
    const d = await api(`${base}/v2/reports?${query}`);
    box.innerHTML = `<form class="prod-fbar" data-rf>${field('Report', `<select name="kind">${opt(Object.entries(d.kinds), kind)}</select>`)}${periodFields({ st: { f: { ...P.st.f, period: P.st.f.period || '90d' } } }).join('')}<button class="btn btn-primary btn-sm">Show</button></form>
      <div class="prod-bar"><b>${esc(d.title)}</b> <span class="prod-mute">${fmtDay(d.range.from)} – ${fmtDay(d.range.to)} · ${n(d.rows.length)} rows</span>${d.can_export ? `<a class="btn btn-ghost btn-sm" href="/api${base}/v2/reports/export?${query}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Downloads need the Export right.</span>'}</div>
      ${d.rows.length ? table(d.columns.map((c) => esc(c.replace(/_/g, ' '))), d.rows.slice(0, 300).map((r) => `<tr>${d.columns.map((c) => `<td>${esc(r[c] == null ? '' : (typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]))}</td>`).join('')}</tr>`)) : empty('No rows for these filters.')}`;
    const f = box.querySelector('[data-rf]');
    f.onsubmit = (e) => { e.preventDefault(); P.st.f.rKind = f.elements.kind.value; P.st.f.period = f.elements.period.value; P.st.f.from = f.elements.from.value; P.st.f.to = f.elements.to.value; P.render(); };
    f.elements.kind.onchange = () => f.requestSubmit();
  }
  window.tpScpManaged = true;
  const SCP = makePanel({
    key: 'scp', view: 'svccoord', rootId: 'tpScp', tiers: ['support'], title: 'Support / Service Coordinator',
    sub: () => { const u = me() || {}; return `${u.name || ''} · ${isSA() ? 'All states' : (u.state || '')} · the Service Manager assigns engineers; prices, stock and reports are not changed here`; },
    sections: [['dashboard', 'Dashboard'], ['tickets', 'Service Tickets'], ['register', 'Register Service Request'], ['validation', 'Request Validation'], ['assignment', 'Assignment Monitoring'], ['visits', 'Visit Coordination'], ['coverage', 'Warranty & AMC Coverage'], ['spares', 'Spare Parts Tracking'], ['svcreports', 'Service Reports'], ['feedback', 'Customer Follow-ups & Feedback'], ['exceptions', 'Exception Queues & Escalations'], ['history', 'Service History'], ['reports', 'Reports & Analytics'], ['notifications', 'Notifications']],
    hidden: ['ticket', 'followups', 'escalations'], highlight: { ticket: 'tickets', followups: 'feedback', escalations: 'exceptions' },
    panes: { dashboard: scDashboard, tickets: scTickets, validation: scValidation, assignment: scAssignment, visits: scVisits, coverage: scCoverage, spares: scSpares, svcreports: scReports, feedback: scFeedback, exceptions: scExceptions, history: scHistory, reports: (P, b) => reportsPane(P, b, '/service-coordinator', 'status'), notifications: (P, b) => paneNotifications(P, b) },
    external: {
      register: (P) => viewThen(P, () => scEmbed('intake')),
      ticket: (P, p) => { const back = P.st.back || 'tickets'; P.st.highlightBack = back; viewThen(P, () => scEmbed('tickets', p.id)); },
      followups: (P) => viewThen(P, () => scEmbed('followups')),
      escalations: (P) => viewThen(P, () => scEmbed('escalations')),
    },
    sameView: true,
    onInternal: () => { embedStrip(SCP, false); if (typeof window.scdRelease === 'function') window.scdRelease(); },
  });
  // Ticket detail is highlighted under the section it was opened from.
  SCP.current = () => (SCP.st.section === 'ticket' ? (SCP.st.highlightBack || 'tickets') : ({ followups: 'feedback', escalations: 'exceptions' }[SCP.st.section] || SCP.st.section));
  window.tpPanel.scp.current = SCP.current;
  window.tpScpBack = () => SCP.open(SCP.st.highlightBack || 'tickets');
  // An embedded section needs its view first (sidebar click from another screen).
  function viewThen(P, fn) {
    const v = P.view();
    if (v && v.classList.contains('active')) { fn(); return; }
    P.pending = true; P.afterView = fn;
    const b = document.querySelector(`.nav-item[data-view="${P.view().id.replace('view-', '')}"]`); if (b) b.click();
    setTimeout(() => { if (P.afterView) { const f2 = P.afterView; P.afterView = null; f2(); } }, 400); // fallback if the view was already on its way
  }

  /* ================================================================== AMC COORDINATOR */
  const COVERAGE = { non_comprehensive: 'Non-comprehensive (service visits + labour)', comprehensive: 'Comprehensive (spares included)', labour_only: 'Labour only (breakdown calls)' };
  const cOpen = (id) => `<button type="button" class="pp-link" data-contract="${esc(id)}">${esc(id)}</button>`;
  const acEmbed = (tab, id, card) => { const r = document.getElementById('tpAcp'); if (r) r.hidden = true; embedStrip(ACP, true); if (typeof window.acdEmbed === 'function') window.acdEmbed(tab, id, card); };
  const linkContracts = (P, box) => wire(box, '[data-contract]', (b) => { P.st.back = P.st.section; P.open('contract', { id: b.dataset.contract }); });
  const CARD_SECTION = { new_requests: 'enquiries', active: 'contracts', upcoming: 'expiry', expired: 'expiry', renewals_due: 'renewals', renewal_fu: 'renewals', quotes: 'quotations', approvals: 'quotations', pm_due: 'visits', pm_overdue: 'visits', pm_done: 'visits', renewed: 'contracts' };
  async function acDashboard(P, box) {
    const d = await api(`/amc-coordinator/v2/dashboard?${svcQ(P)}`); P.st.dash = d; const o = d.options;
    box.innerHTML = `${filterForm(P, [...periodFields(P), field('State', `<select name="state">${opt(o.states, P.st.f.state, 'All')}</select>`), field('City', `<select name="city">${opt(o.cities, P.st.f.city, 'All')}</select>`), field('Branch', `<select name="branch">${opt(o.branches, P.st.f.branch, 'All')}</select>`),
      field('Customer', `<input name="customer" value="${esc(P.st.f.customer || '')}" placeholder="Name or phone">`), field('Machine', `<input name="machine" value="${esc(P.st.f.machine || '')}" placeholder="Model or serial">`), field('Contract type', `<select name="coverage">${opt(Object.entries(o.coverage), P.st.f.coverage, 'All')}</select>`), field('Status', `<select name="status">${opt(o.statuses, P.st.f.status, 'All')}</select>`)])}
      ${cards(d.cards)}
      <p class="tp-note">Expiry reminders at ${d.rules.amc_reminder_days.join(' / ')} days (Super Admin setting). Contracts are never renewed automatically.</p>
      <div class="tp-grid">
        <section class="card tp-box"><h3>Contracts by status</h3>${bars(d.charts.status, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Expiries in the next 12 months</h3>${columns(d.charts.expiry_by_month, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Maintenance visits per month</h3>${columns(d.charts.pm_by_month, 'label', 'planned', 'done')}<p class="prod-mute tp-legend"><i class="tp-k1"></i> planned <i class="tp-k2"></i> done</p></section>
        <section class="card tp-box"><h3>Renewal progress</h3>${bars(d.charts.renewal_funnel, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Contract type</h3>${bars(d.charts.coverage, 'label', 'value')}</section>
        <section class="card tp-box"><h3>By state</h3>${bars(d.charts.state, 'label', 'value')}</section>
        <section class="card tp-box tp-wide"><h3>Expiring in 30 days</h3>${d.expiring_soon.length ? table(['Contract', 'Customer', 'Expiry', 'Days left', 'Renewal'], d.expiring_soon.map((c) => `<tr><td>${cOpen(c.id)}</td><td>${esc(c.customer)}</td><td>${fmtDay(c.expiry)}</td><td>${n(c.days_left)}</td><td>${esc(c.renewal)}</td></tr>`)) : empty('Nothing expires in the next 30 days.')}</section>
        <section class="card tp-box tp-wide"><h3>Upcoming maintenance visits</h3>${d.upcoming_visits.length ? table(['Date', 'Contract', 'Customer', 'Visit', 'Engineer', 'Customer confirmed'], d.upcoming_visits.map((v) => `<tr><td>${fmtDay(v.planned)}</td><td>${cOpen(v.amc_id)}</td><td>${esc(v.customer)}</td><td>${n(v.number)} of ${n(v.of)}</td><td>${esc(v.engineer || 'Not assigned')}</td><td>${v.confirmed ? pill('Yes', 'green') : pill('Not yet', 'amber')}</td></tr>`)) : empty('No visits planned.')}</section>
      </div>`;
    bindFilters(P, box, ['period', 'from', 'to', 'state', 'city', 'branch', 'customer', 'machine', 'coverage', 'status']);
    wire(box, '[data-card]', (b) => P.open('cardlist', { card: b.dataset.card }));
    linkContracts(P, box);
  }
  const contractRow = (c) => `<tr><td>${cOpen(c.id)}</td><td>${esc(c.customer)}<br><small>${esc(c.phone || '')}</small></td><td>${esc(c.machine || '—')}<br><small>${esc(c.serial || '')}</small></td><td>${esc(c.coverage_label || '')}</td><td>${fmtDay(c.start)} – ${fmtDay(c.expiry)}</td><td>${n(c.visits_done)} / ${n(c.visits_planned)}</td><td>${pill(c.status, { active: 'green', expiring: 'amber', expired: 'red', renewed: 'blue' }[c.status] || 'slate')}</td><td>${esc(c.renewal ? c.renewal.label : '—')}</td></tr>`;
  const CONTRACT_HEAD = ['Contract', 'Customer', 'Machine', 'Type', 'Period', 'Visits done', 'Status', 'Renewal'];
  const visitRow = (v) => `<tr><td>${esc(v.id)}</td><td>${cOpen(v.amc_id)}</td><td>${esc(v.customer)}<br><small>${esc(v.phone || '')}</small></td><td>${n(v.number)} of ${n(v.of)}</td><td>${fmtDay(v.planned)}${v.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${v.actual ? fmtDay(v.actual) : '—'}</td><td>${esc(v.engineer || 'Not assigned')}</td><td>${v.confirmation ? esc(v.confirmation.label) : pill('Not confirmed', 'amber')}</td><td>${esc(v.report)}</td><td>${esc(v.status)}</td></tr>`;
  const VISIT_HEAD = ['Visit', 'Contract', 'Customer', 'No.', 'Planned', 'Done on', 'Engineer', 'Customer', 'Report', 'Status'];
  async function acCardList(P, box) {
    const card = P.st.params.card || P.st.f.card || 'active'; P.st.f.card = card;
    const d = await api(`/amc-coordinator/v2/list?${svcQ(P, { card, page: P.st.page })}`);
    const meta = ((P.st.dash && P.st.dash.cards) || []).find((c) => c.key === card) || { label: card };
    box.innerHTML = `<div class="prod-bar">${btn('data-back', '← Dashboard')}<b>${esc(meta.label)}</b> <span class="prod-mute">${n(d.total)} · same rule as the card</span>${CARD_SECTION[card] ? btn(`data-go="${CARD_SECTION[card]}"`, 'Open the section') : ''}</div>
      ${!d.rows.length ? empty('Nothing in this list.') : d.kind === 'requests' ? table(['Request', 'Customer', 'Machine', 'State', 'Requested by', 'Waiting'], d.rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.customer)}</td><td>${esc(r.machine || '—')}</td><td>${esc(r.state || '')}</td><td>${esc(r.requested_by || '')}</td><td>${n(r.age_days)} days</td></tr>`)) : d.kind === 'visits' ? table(VISIT_HEAD, d.rows.map(visitRow)) : table(CONTRACT_HEAD, d.rows.map(contractRow))}${pager(d)}`;
    wire(box, '[data-back]', () => P.open('dashboard'));
    wire(box, '[data-go]', (b) => P.open(b.dataset.go));
    linkContracts(P, box);
  }
  async function acRequests(P, box, onlyValidation) {
    const tab = onlyValidation ? 'pending' : (P.st.f.rqTab || 'pending');
    const d = await api(`/amc-coordinator/v2/requests?${qs({ tab, search: P.st.f.rqSearch || '', page: onlyValidation ? 1 : P.st.page, size: onlyValidation ? 100 : 25 })}`);
    const rows = onlyValidation ? d.rows.filter((r) => !r.validated || r.missing.length || r.active_amc) : d.rows;
    const flags = (r) => [r.missing.length ? r.missing.map((m) => pill(`No ${m}`, 'amber')).join(' ') : '', r.active_amc ? pill(`Active AMC ${r.active_amc}`, 'red') : '', r.type_correction ? pill(`Sent to ${r.type_correction}`, 'slate') : '', r.validated ? pill('Validated', 'green') : pill('Not validated', 'amber')].filter(Boolean).join(' ');
    box.innerHTML = `${onlyValidation ? '<p class="tp-note">Check each new request: customer and machine, contact, location, an existing active contract (no duplicate contracts) and whether it is really AMC. Validation is recorded with what you checked.</p>' : tabs({ intake: 'From intake', pending: 'Waiting', converted: 'Contract created', declined: 'Declined', all: 'All' }, d.counts, tab, 'rq')}
      ${onlyValidation ? '' : `<form class="prod-fbar" data-fs>${field('Search', `<input type="search" name="q" value="${esc(P.st.f.rqSearch || '')}" placeholder="Request, customer, phone, machine…">`)}<button class="btn btn-primary btn-sm">Search</button></form>`}
      ${tab === 'intake' ? `<p class="tp-note">Enquiries that came in as AMC (website, ads, calls, or chosen as AMC on the request-type check). Find the customer's machine and register the AMC request, then record what was done. Not AMC? Send it back for checking with the reason. Nothing is deleted.</p>
        ${rows.length ? table(['Enquiry', 'Customer', 'Asked about', 'Source', 'Waiting', ''], rows.map((r) => `<tr><td>${esc(r.id)}<br><small>${fmtMs(r.created_at)}</small></td><td>${esc(r.customer)}<br><small>${esc([r.contact !== r.customer ? r.contact : '', r.phone, r.city, r.state].filter(Boolean).join(' · '))}</small></td><td>${esc(r.product || '—')}${r.note ? `<br><small>${esc(r.note)}</small>` : ''}</td><td>${esc(r.source || '—')}</td><td>${n(r.age_days)} days</td>
          <td>${btn(`data-find="${esc(r.phone || r.customer)}"`, 'Find machine', 'btn-primary')}${btn(`data-ih="${esc(r.id)}"`, 'Done')}${btn(`data-ina="${esc(r.id)}"`, 'Not AMC')}</td></tr>`)) : empty('No AMC enquiries waiting from intake.')}`
    : rows.length ? table(['Request', 'Customer', 'Machine', 'Requested terms', 'From', 'Checks', ''], rows.map((r) => `<tr><td>${esc(r.id)}<br><small>${fmtMs(r.created_at)} · ${n(r.age_days)} days</small></td><td>${esc(r.customer)}<br><small>${esc([r.phone, r.city, r.state].filter(Boolean).join(' · '))}</small></td><td>${esc(r.machine || '—')}<br><small>${esc(r.order_id || '')}</small></td>
        <td><small>${esc(COVERAGE[r.coverage] || r.coverage || '')}<br>${n(r.visits_per_year)} visits a year · ${n(r.duration_months)} months</small></td><td>${esc(r.requested_by || '')}</td><td>${flags(r)}${r.decision_note ? `<br><small>${esc(r.decision_note)}</small>` : ''}${r.amc_id ? `<br>${cOpen(r.amc_id)}` : ''}</td>
        <td>${r.status === 'pending' ? `${r.validated ? '' : btn(`data-val="${esc(r.id)}"`, 'Validate')}${d.can.convert && !r.active_amc ? btn(`data-conv="${esc(r.id)}"`, 'Create contract', 'btn-primary') : ''}${btn(`data-decl="${esc(r.id)}"`, 'Decline')}${r.type_correction ? '' : btn(`data-rt="${esc(r.id)}"`, 'Not AMC')}` : esc(r.status_label)}</td></tr>`)) : empty(onlyValidation ? 'No request needs checking.' : 'No requests here.')}${onlyValidation ? '' : pager(d)}`;
    wire(box, '[data-rq]', (b) => { P.st.f.rqTab = b.dataset.rq; P.st.page = 1; P.render(); });
    const fs = box.querySelector('[data-fs]'); if (fs) fs.onsubmit = (e) => { e.preventDefault(); P.st.f.rqSearch = fs.elements.q.value.trim(); P.st.page = 1; P.render(); };
    linkContracts(P, box);
    wire(box, '[data-val]', async (b) => { const v = await ask(`Validate ${b.dataset.val}`, [{ name: 'note', label: 'What was checked (customer, machine, contact, location, existing AMC / warranty)', type: 'textarea', required: true, min: 3 }], 'Validate'); if (v) act(() => call('POST', `/amc-coordinator/v2/requests/${encodeURIComponent(b.dataset.val)}/validate`, v), 'Validated', () => P.render()); });
    wire(box, '[data-conv]', async (b) => { const v = await ask(`Create the contract for ${b.dataset.conv}`, [{ name: 'start_date', label: 'Start date', type: 'date', value: istToday(), required: true }], 'Create contract'); if (v) act(() => call('POST', `/amc/requests/${encodeURIComponent(b.dataset.conv)}/convert`, v), 'Contract created on the requested terms', () => P.render()); });
    wire(box, '[data-decl]', async (b) => { const v = await ask(`Decline ${b.dataset.decl}`, [{ name: 'note', label: 'Why (the person who asked sees it)', type: 'textarea', required: true, min: 3 }], 'Decline'); if (v) act(() => call('POST', `/amc/requests/${encodeURIComponent(b.dataset.decl)}/decline`, v), 'Declined', () => P.render()); });
    wire(box, '[data-find]', (b) => { P.st.f.mq = b.dataset.find; P.st.pick = null; P.open('register'); });
    wire(box, '[data-ih]', async (b) => { const v = await ask(`What was done with ${b.dataset.ih}?`, [{ name: 'note', label: 'What was done (e.g. AMC request registered, customer told we have no machine on record)', type: 'textarea', required: true, min: 5 }, { name: 'amc_request_id', label: 'AMC request number, if one was registered (e.g. AMR-0007)' }], 'Save'); if (v) act(() => call('POST', `/amc-coordinator/v2/intake/${encodeURIComponent(b.dataset.ih)}/handled`, v), 'Recorded', () => P.render()); });
    wire(box, '[data-ina]', async (b) => { const v = await ask(`Send ${b.dataset.ina} back for request-type checking`, [{ name: 'reason', label: 'Why this is not an AMC enquiry (Inside Sales then chooses Sales, Service or AMC)', type: 'textarea', required: true, min: 5 }], 'Send back'); if (v) act(() => call('POST', `/amc-coordinator/v2/intake/${encodeURIComponent(b.dataset.ina)}/not-amc`, v), 'Sent back to the request-type check', () => P.render()); });
    wire(box, '[data-rt]', async (b) => { const v = await ask(`Send ${b.dataset.rt} to the right desk`, [{ name: 'to_type', label: 'This request is really', type: 'select', options: [['service', 'A service complaint (Support Coordinator)'], ['sales', 'A sales enquiry (Inside Sales)']], required: true }, { name: 'reason', label: 'Why', type: 'textarea', required: true, min: 5 }], 'Send'); if (v) act(() => call('POST', `/amc-coordinator/v2/requests/${encodeURIComponent(b.dataset.rt)}/correct-type`, v), 'Sent; the request stays until that desk acts', () => P.render()); });
  }
  async function acRegister(P, box) {
    const q = P.st.f.mq || '';
    const d = q.length >= 3 ? await api(`/amc-coordinator/v2/machines?${qs({ q })}`) : null;
    const pick = P.st.pick ? (d && d.rows.find((r) => r.order_id === P.st.pick)) || P.st.pickRow : null;
    box.innerHTML = `<section class="card tp-box"><h3>1. Find the customer's installed machine</h3><form class="prod-fbar" data-fs>${field('Customer, phone, serial number or order', `<input type="search" name="q" minlength="3" value="${esc(q)}" required>`)}<button class="btn btn-primary btn-sm">Search</button></form>
      ${!d ? empty('Type at least 3 characters.') : d.rows.length ? table(['Customer', 'Machine', 'Place', 'Warranty ends', 'AMC', ''], d.rows.map((m) => `<tr><td>${esc(m.customer)}<br><small>${esc(m.phone || '')}</small></td><td>${esc(m.machine || '—')}<br><small>${esc(m.serial || '')} · ${esc(m.order_id)}</small></td><td>${esc([m.city, m.state].filter(Boolean).join(', '))}</td><td>${m.warranty_end ? fmtDay(m.warranty_end) : '—'}</td>
        <td>${m.amc ? `${cOpen(m.amc.id)} ${m.amc.active ? pill('Active', 'green') : pill('Ended', 'slate')}` : '—'}${m.open_request ? `<br>${pill(`Request ${m.open_request} waiting`, 'amber')}` : ''}</td><td>${m.open_request ? '' : btn(`data-pick="${esc(m.order_id)}"`, 'Choose', 'btn-primary')}</td></tr>`)) : empty('No installed machine found in your area. A machine must be on record before an AMC request.')}</section>
      ${pick ? `<section class="card tp-box"><h3>2. Request for ${esc(pick.customer)} · ${esc(pick.machine || '')}</h3>${pick.amc && pick.amc.active ? `<p class="prod-status prod-status-error">This machine already has an active contract (${esc(pick.amc.id)}); use renewals instead of a new contract.</p>` : ''}
        <form class="prod-form" data-reg>${field('Contract type', `<select name="coverage">${opt(Object.entries(COVERAGE), 'non_comprehensive')}</select>`)}${field('Visits a year', `<select name="visits_per_year">${opt([2, 3, 4, 6, 12], 4)}</select>`)}${field('Term', `<select name="duration_months">${opt([[12, '12 months'], [24, '24 months'], [36, '36 months']], 12)}</select>`)}
          ${field('Customer requirements / source of the request', '<textarea name="notes" rows="2" maxlength="300" placeholder="e.g. phoned in, wants quarterly visits"></textarea>')}<p class="prod-mute">The price is set by the authorised approver, not here.</p><button class="btn btn-primary btn-sm">Register AMC request</button>${btn('data-unpick', 'Cancel')}</form></section>` : ''}`;
    box.querySelector('[data-fs]').onsubmit = (e) => { e.preventDefault(); P.st.f.mq = e.target.elements.q.value.trim(); P.st.pick = null; P.render(); };
    wire(box, '[data-pick]', (b) => { P.st.pick = b.dataset.pick; P.st.pickRow = d.rows.find((r) => r.order_id === b.dataset.pick); P.render(); });
    wire(box, '[data-unpick]', () => { P.st.pick = null; P.render(); });
    linkContracts(P, box);
    const reg = box.querySelector('[data-reg]');
    if (reg) reg.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(reg)); act(() => call('POST', '/amc/requests', { order_id: pick.order_id, coverage: v.coverage, visits_per_year: Number(v.visits_per_year), duration_months: Number(v.duration_months), notes: v.notes }), null, (r) => { say(`AMC request ${r.id} registered`); P.st.pick = null; P.st.f.mq = ''; P.open('enquiries'); }); };
  }
  async function acQuotations(P, box) {
    const tab = P.st.f.qTab || 'to_prepare';
    const d = await api(`/amc-coordinator/v2/quotations?${qs({ tab, page: P.st.page })}`);
    box.innerHTML = `${tabs({ to_prepare: 'To prepare', to_approve: 'Awaiting approval', approved: 'Approved', returned: 'Sent back', decided: 'Customer decided', all: 'All' }, d.counts, tab, 'qt')}
      <p class="tp-note">Renewal proposals are prepared by a manager and approved by someone with the AMC Approve right (never the preparer). The coordinator follows up, records the customer's answer and forwards it from the contract.</p>
      ${d.rows.length ? table(['Proposal', 'Contract', 'Customer', 'Expiry', 'Current', 'Proposed', 'Status', 'Prepared / approved by', 'Waiting'], d.rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${cOpen(r.amc_id)}</td><td>${esc(r.customer)}</td><td>${fmtDay(r.expiry)}</td><td><small>${r.current && r.current.value != null ? `₹${n(r.current.value)}` : '—'} · ${esc((r.current && r.current.coverage) || '')}</small></td><td><small>${r.proposed_value != null ? `₹${n(r.proposed_value)}` : '—'} ${esc(r.coverage_label || '')}</small></td><td>${pill(r.status_label, r.overdue ? 'red' : 'blue')}</td><td><small>${esc(r.prepared_by_name || '—')} / ${esc(r.approved_by_name || '—')}</small></td><td>${n(r.waiting_days)} days</td></tr>`)) : empty('Nothing here.')}${pager(d)}`;
    wire(box, '[data-qt]', (b) => { P.st.f.qTab = b.dataset.qt; P.st.page = 1; P.render(); });
    linkContracts(P, box);
  }
  async function acVisits(P, box) {
    const tab = P.st.f.pvTab || 'due';
    const d = await api(`/amc-coordinator/v2/visits?${svcQ(P, { tab, page: P.st.page })}`);
    box.innerHTML = `${tabs(d.tabs, d.counts, d.tab, 'pv')}<div class="prod-bar"><span class="prod-mute">The Service Manager assigns engineers; a visit is completed only by the engineer with the report.</span>${btn('data-ho', 'Service Manager handovers')}${btn('data-cal', 'Maintenance calendar')}</div>
      ${d.rows.length ? table(VISIT_HEAD, d.rows.map(visitRow)) : empty('No visits in this list.')}${pager(d)}`;
    wire(box, '[data-pv]', (b) => { P.st.f.pvTab = b.dataset.pv; P.st.page = 1; P.render(); });
    wire(box, '[data-ho]', () => P.open('handover'));
    wire(box, '[data-cal]', () => P.open('pm'));
    linkContracts(P, box);
  }
  async function acExceptions(P, box) {
    const kind = P.st.f.aeKind || 'request_waiting';
    const d = await api(`/amc-coordinator/v2/exceptions?${svcQ(P, { kind, page: P.st.page })}`);
    box.innerHTML = `${tabs(d.kinds, d.counts, d.kind, 'ae')}<p class="tp-note">Limits are set by the Super Admin. Each row shows why it is here; open it to act.</p>
      ${d.rows.length ? table(['Item', 'Customer', 'Detail', 'Why', ''], d.rows.map((r) => `<tr><td>${r.kind === 'contract' ? cOpen(r.id) : r.amc_id ? `${esc(r.id)}<br>${cOpen(r.amc_id)}` : esc(r.id)}</td><td>${esc(r.customer)}<br><small>${esc(r.phone || '')}</small></td><td><small>${esc([r.machine, r.state, r.planned ? fmtDay(r.planned) : '', r.expiry ? `expiry ${fmtDay(r.expiry)}` : '', r.engineer, r.renewal, r.status].filter(Boolean).join(' · '))}</small></td><td>${pill(r.why, 'amber')}</td><td>${r.kind === 'request' ? btn('data-go="enquiries"', 'Open requests') : ''}</td></tr>`)) : empty('Nothing in this exception.')}${pager(d)}`;
    wire(box, '[data-ae]', (b) => { P.st.f.aeKind = b.dataset.ae; P.st.page = 1; P.render(); });
    wire(box, '[data-go]', (b) => P.open(b.dataset.go));
    linkContracts(P, box);
  }
  async function acHistory(P, box) {
    const q = P.st.f.hq || '';
    const d = q.length >= 3 ? await api(`/amc-coordinator/v2/history?${qs({ q })}`) : null;
    box.innerHTML = `<form class="prod-fbar" data-fs>${field('Customer, phone, machine, serial or contract', `<input type="search" name="q" minlength="3" value="${esc(q)}" required>`)}<button class="btn btn-primary btn-sm">Search</button></form>
      ${!d ? empty('Type at least 3 characters.') : `<section class="card tp-box"><h3>Contracts</h3>${d.contracts.length ? table(CONTRACT_HEAD, d.contracts.map(contractRow)) : empty('No contracts.')}</section>
      <section class="card tp-box"><h3>Maintenance visits</h3>${d.visits.length ? table(VISIT_HEAD, d.visits.map(visitRow)) : empty('No visits.')}</section>
      <section class="card tp-box"><h3>Renewals</h3>${d.renewals.length ? table(['Renewal', 'Contract', 'Status', 'Proposed', 'New contract', 'Updated'], d.renewals.map((r) => `<tr><td>${esc(r.id)}</td><td>${cOpen(r.amc_id)}</td><td>${esc(r.status)}</td><td>${r.value != null ? `₹${n(r.value)}` : '—'}</td><td>${r.new_amc_id ? cOpen(r.new_amc_id) : '—'}</td><td>${fmtMs(r.at)}</td></tr>`)) : empty('No renewals.')}</section>
      <section class="card tp-box"><h3>AMC requests</h3>${d.requests.length ? table(['Request', 'Machine', 'Status', 'Created'], d.requests.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.machine || '')}</td><td>${esc(r.status_label)}</td><td>${fmtMs(r.created_at)}</td></tr>`)) : empty('No requests.')}</section>
      <section class="card tp-box"><h3>Service tickets</h3>${d.service_tickets.length ? table(['Ticket', 'Status', 'Complaint', 'Created'], d.service_tickets.map((t) => `<tr><td>${esc(t.id)}</td><td>${stPill(t.status)}</td><td>${esc(t.complaint)}</td><td>${fmtMs(t.created_at)}</td></tr>`)) : empty('No service tickets.')}</section>`}`;
    box.querySelector('[data-fs]').onsubmit = (e) => { e.preventDefault(); P.st.f.hq = e.target.elements.q.value.trim(); P.render(); };
    linkContracts(P, box);
  }
  window.tpAcpManaged = true;
  const ACP = makePanel({
    key: 'acp', view: 'amccoord', rootId: 'tpAcp', tiers: ['amc_coordinator'], title: 'AMC Coordinator',
    sub: () => { const u = me() || {}; return `${u.name || ''} · ${isSA() ? 'All states' : (u.state || '')} · no automatic renewal; prices, terms and engineer assignment are with the approvers and the Service Manager`; },
    sections: [['dashboard', 'Dashboard'], ['enquiries', 'AMC Enquiries'], ['register', 'Register AMC Request'], ['validation', 'Request Validation'], ['contracts', 'Active Contracts'], ['expiry', 'Expiring & Expired'], ['renewals', 'Renewals & Follow-ups'], ['quotations', 'AMC Quotations & Approvals'], ['pm', 'Preventive Maintenance Schedule'], ['visits', 'Maintenance Visit Tracking'], ['exceptions', 'Exception Queues & Escalations'], ['history', 'Customer & Machine History'], ['reports', 'Reports & Analytics'], ['notifications', 'Notifications']],
    hidden: ['cardlist', 'contract', 'handover'], highlight: { cardlist: 'dashboard', handover: 'visits' },
    panes: { dashboard: acDashboard, cardlist: acCardList, enquiries: (P, b) => acRequests(P, b, false), validation: (P, b) => acRequests(P, b, true), register: acRegister, quotations: acQuotations, visits: acVisits, exceptions: acExceptions, history: acHistory, reports: (P, b) => reportsPane(P, b, '/amc-coordinator', 'active'), notifications: (P, b) => paneNotifications(P, b) },
    external: {
      contracts: (P, p) => viewThen(P, () => acEmbed('contracts', p.id || null, p.card || '')),
      contract: (P, p) => { P.st.highlightBack = P.st.back || 'contracts'; viewThen(P, () => acEmbed('contracts', p.id)); },
      expiry: (P) => viewThen(P, () => acEmbed('expiry')),
      renewals: (P) => viewThen(P, () => acEmbed('renewals')),
      pm: (P) => viewThen(P, () => acEmbed('pm')),
      handover: (P) => viewThen(P, () => acEmbed('handover')),
    },
    sameView: true,
    onInternal: () => { embedStrip(ACP, false); if (typeof window.acdRelease === 'function') window.acdRelease(); },
  });
  ACP.current = () => (ACP.st.section === 'contract' ? (ACP.st.highlightBack || 'contracts') : ({ cardlist: 'dashboard', handover: 'visits' }[ACP.st.section] || ACP.st.section));
  window.tpPanel.acp.current = ACP.current;
  window.tpAcpBack = () => ACP.open(ACP.st.highlightBack || 'contracts');
  // The AMC Desk's "Renewal proposal" link opens the contract inside this panel.
  window.acdOpenContract = (id) => ACP.open('contract', { id });

  // 12 Dec 2026 (Purchase / Stores panel brief): the same kit for pur-panel-ui.js, so that panel looks and behaves the same.
  window.tpKit = { esc, me, isSA, n, fmtDay, fmtMs, istToday, qs, say, errText, call, pill, empty, table, opt, field, btn, cards, bars, columns, tabs, pager, ask, act, makePanel, wire, filterForm, bindFilters, sync };

  /* ------------------------------------------------------------------ start */
  function init() {
    Object.values(panels).forEach((P) => P.watch());
    // Inside Sales lands on its dashboard after sign-in (once), not on the old desk.
    let tries = 0;
    const land = () => {
      const u = me(); if (!u) { if (++tries < 40) setTimeout(land, 250); return; }
      if (u.tier === 'inside_sales' && !land.done) { land.done = true; const act2 = document.querySelector('.view.active'); if (!act2 || ['view-enquiries', 'view-dashboard'].includes(act2.id)) ISP.open('dashboard'); }
    };
    setTimeout(land, 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
