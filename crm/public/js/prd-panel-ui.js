/* Production / Project Team panel (owner's brief, 12 Dec 2026, spec 2.12). Ten sidebar sections for the Production team,
 * drawn with the shared panel kit (three-panel-ui.js window.tpKit) in view 'prdpanel', plus the central Attendance screen:
 *   Dashboard · Production Orders (technical approvals, design / drawings, BOM) · Job Cards · Material Requests (BOM and
 *   spare-part needs) · Work Orders / Planning (workload) · Production Stages (issues, rework) · Quality Inspection (machine
 *   testing) · Dispatch Readiness (Service handover) · Reports · Notifications.
 * Data: /api/production-panel/v2/* (services/production-v2.js) plus the existing action endpoints (/api/production-panel/jobs/*,
 * /api/material-requests/*, /api/design-requests/*, /api/orders/:id for the production release). No price, order value or
 * payment detail is shown. Every number comes from the server; every card opens the list behind it; a button shows only
 * where the server says the action is open, and the server checks it again.
 * The earlier Production screen (prod-ui.js, view 'production') is unchanged and still reachable ("Full job workspace"). */
(function () {
  'use strict';
  const K = window.tpKit;
  if (!K) return;
  const { esc, me, isSA, n, fmtMs, qs, say, errText, call, pill, empty, table, opt, field, btn, cards, bars, tabs, pager, ask, act, makePanel, wire } = K;
  const B = '/production-panel/v2';
  const J = '/production-panel/jobs';
  const fmtD = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const isoD = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const key = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const link = (attr, label) => `<button type="button" class="pp-link" ${attr}>${esc(label)}</button>`;
  const PRI = { urgent: 'red', high: 'amber', normal: 'blue', low: 'slate' };
  const priPill = (p) => pill((p || 'normal').replace(/^./, (c) => c.toUpperCase()), PRI[p] || 'blue');
  const STATUS_TONE = (label) => (/Delayed|Blocked|Rework|Hold/i.test(label) ? 'red' : /Waiting|Pending/i.test(label) ? 'amber' : /Completed|Installed|Delivered|Ready for Dispatch/i.test(label) ? 'green' : /Dispatched/i.test(label) ? 'teal' : 'blue');
  const stPill = (label) => pill(label || '—', STATUS_TONE(label || ''));
  const CARD_TONE = { draft: 'slate', assigned: 'blue', accepted: 'blue', in_progress: 'teal', paused: 'amber', waiting_materials: 'amber', blocked: 'red', submitted: 'amber', completed: 'green', rework: 'red', cancelled: 'slate' };
  const progBar = (p) => `<span class="prd-prog" title="${n(p)}%"><span style="width:${Math.max(0, Math.min(100, Number(p) || 0))}%"></span></span> <small>${n(p)}%</small>`;
  const ORDER_TABS = { all: 'All', waiting: 'Waiting for release', ready: 'Ready to start', in_production: 'In production', on_hold: 'On hold', waiting_materials: 'Waiting for materials', late: 'Delayed', waiting_qc: 'Waiting for QC', waiting_testing: 'Waiting for testing', blocked: 'Blocked', completed: 'Completed', dispatch: 'Ready for dispatch', installation: 'Dispatched / installed' };
  const DCARDS = [['total', 'Total production orders', 'Every order Production can see'], ['waiting', 'Waiting for release', 'Technical / production release pending'], ['ready', 'Ready to start', 'Released, work not started'],
    ['in_production', 'In production', 'Work in progress'], ['waiting_materials', 'Waiting for materials', 'Also counted in its status'], ['late', 'Delayed', 'Past the target date'], ['waiting_qc', 'Waiting for QC', 'Inspection due'],
    ['waiting_testing', 'Waiting for testing', 'Machine test due'], ['completed', 'Completed', 'Completion approved'], ['dispatch', 'Ready for dispatch', 'All dispatch checks met']];
  const MIX = { clearance: 'Waiting for release', ready: 'Ready to start', in_production: 'In production', dispatch: 'Ready for dispatch', installation: 'Dispatched / installed' };

  /* ---------- section filters (never leak between sections) ---------- */
  const F = (P) => { const s = P.st.section; P.st.fs = P.st.fs || {}; P.st.fs[s] = P.st.fs[s] || {}; return P.st.fs[s]; };
  const fbar = (P, fields) => `<form class="prod-fbar tp-filters" data-pf>${fields.join('')}<button type="submit" class="btn btn-primary btn-sm">Apply</button>${btn('data-pfclear', 'Clear')}</form>`;
  function bindF(P, box) {
    const f = box.querySelector('[data-pf]'); if (!f) return;
    f.onsubmit = (e) => { e.preventDefault(); const st = F(P); [...f.elements].forEach((el) => { if (el.name) st[el.name] = el.value.trim(); }); P.st.page = 1; P.render(); };
    f.querySelectorAll('select').forEach((s) => { s.onchange = () => f.requestSubmit(); });
    const c = f.querySelector('[data-pfclear]'); if (c) c.onclick = () => { const st = F(P); Object.keys(st).forEach((k) => { if (!['tab', 'kind', 'itab'].includes(k)) delete st[k]; }); P.st.page = 1; P.render(); };
  }
  const sField = (P, ph) => field('Search', `<input type="search" name="search" value="${esc(F(P).search || '')}" placeholder="${esc(ph)}">`);
  const dField = (P) => [field('From', `<input type="date" name="from" value="${esc(F(P).from || '')}">`), field('To', `<input type="date" name="to" value="${esc(F(P).to || '')}">`)];
  const oFields = (P, o) => [
    field('Machine category', `<select name="category">${opt(o.categories, F(P).category, 'All categories')}</select>`),
    field('Project manager', `<select name="pm">${opt(o.project_managers, F(P).pm, 'All project managers')}</select>`),
    field('Status', `<select name="status">${opt(Object.entries(o.statuses || {}), F(P).status, 'All statuses')}</select>`),
    field('Priority', `<select name="priority">${opt(Object.entries(o.priorities || {}), F(P).priority, 'All priorities')}</select>`),
    field('Location', `<select name="location">${opt(o.locations, F(P).location, 'All locations')}</select>`)];
  const oQ = (P) => { const f = F(P); return { from: f.from, to: f.to, category: f.category, pm: f.pm, status: f.status, priority: f.priority, location: f.location, search: f.search }; };
  const setTab = (P, k, v) => { F(P)[k] = v; P.st.page = 1; P.render(); };
  const back = (label) => btn('data-back', `‹ ${label}`);
  const reasonAsk = (title, label, okLabel) => ask(title, [{ name: 'reason', label: label || 'Reason (at least 5 characters)', type: 'textarea', required: true, min: 5 }], okLabel || 'Save');
  // Wide modal for line editors (inspection checklist, test parameters).
  function bigForm(title, inner, okLabel, collect, wireFn) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'tp-modal-ov';
      ov.innerHTML = `<form class="tp-modal pur-modal-wide prd-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate><h3>${esc(title)}</h3>${inner}
        <p class="tp-modal-err" role="alert" hidden></p><div class="tp-modal-act"><button type="submit" class="btn btn-primary btn-sm">${esc(okLabel || 'Save')}</button><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button></div></form>`;
      document.body.appendChild(ov);
      const form = ov.querySelector('form'); const err = ov.querySelector('.tp-modal-err');
      const done = (v) => { ov.remove(); resolve(v); };
      ov.querySelector('[data-x]').onclick = () => done(null);
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      form.onsubmit = async (e) => { e.preventDefault(); err.hidden = true; try { const v = await collect(form); if (v === undefined) return; done(v); } catch (x) { err.textContent = errText(x); err.hidden = false; } };
      if (wireFn) wireFn(form);
      const first = form.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  const openOrder = (P, id, tab) => { P.st.otab = tab || 'overview'; P.open('order', { id, from: P.st.section === 'order' ? (P.st.params.from || 'orders') : P.st.section }); };
  function wireRefs(P, box) {
    wire(box, '[data-order]', (b) => openOrder(P, b.dataset.order, b.dataset.otab));
    wire(box, '[data-jc]', (b) => P.open('card', { id: b.dataset.jc, from: P.st.section }));
    wire(box, '[data-mr]', (b) => P.open('mr', { id: b.dataset.mr, from: P.st.section }));
    wire(box, '[data-back]', () => { const from = P.st.params.from || 'dashboard'; P.open(['order', 'card', 'mr'].includes(from) ? 'orders' : from, { page: undefined }); });
  }
  function goTarget(P, t) {
    const s = t.section || 'dashboard'; P.st.fs = P.st.fs || {}; const st = (P.st.fs[s] = P.st.fs[s] || {});
    ['tab', 'kind'].forEach((k) => { if (t[k] !== undefined) st[k] = t[k]; });
    P.open(s);
  }

  /* ================================================================== DASHBOARD */
  async function paneDashboard(P, box) {
    const d = await api(`${B}/dashboard?${qs(oQ(P))}`);
    const o = d.options || {};
    const cardList = DCARDS.map(([k, l, h]) => ({ key: k, label: l, value: d.cards[k], hint: h }));
    const mixRows = Object.entries(MIX).map(([k, l]) => ({ key: k, label: l, value: d.status_mix[k] || 0 }));
    box.innerHTML = `${fbar(P, [...dField(P), ...oFields(P, o)])}
      <div class="prod-bar">${btn('data-go="orders|waiting"', 'Orders waiting for release')}${btn('data-go="jobcards|mine"', 'My job cards')}${btn('data-go="materials|open"', 'Material requests')}${btn('data-go="quality|"', 'Record inspection')}${btn('data-go="dispatch|ready"', 'Dispatch readiness')}</div>
      ${cards(cardList)}
      <p class="prod-mute prd-note">${esc(d.notes.overlap)}</p>
      <div class="pur-grid3">
        <section class="card tp-box"><h3>Status summary <small class="prod-mute">(each order once)</small></h3>${bars(mixRows, 'label', 'value', (r) => `data-mix="${r.key}"`)}</section>
        <section class="card tp-box"><h3>Orders by current stage</h3>${d.stage_mix.length ? bars(d.stage_mix, 'label', 'count') : empty('No order is in a production stage.')}</section>
        <section class="card tp-box"><h3>Pending actions</h3><ul class="tp-kv">${d.actions.filter((a) => a.count).map((a, i) => `<li>${link(`data-act="${i}"`, a.label)} <b>${n(a.count)}</b></li>`).join('') || '<li class="prod-mute">Nothing waiting for you.</li>'}</ul></section>
      </div>
      <div class="pur-grid2">
        <section class="card tp-box"><h3>Upcoming deadlines (14 days)</h3>${d.deadlines.length ? table(['Order', 'Customer', 'Target', 'Progress', 'Status'], d.deadlines.map((r) => `<tr><td>${link(`data-order="${esc(r.id)}"`, r.id)}</td><td>${esc(r.customer)}<br><small>${esc(r.machine || '')}</small></td><td>${fmtD(r.target_date)} ${r.late ? pill('Late', 'red') : ''}</td><td>${progBar(r.progress)}</td><td>${stPill(r.status)}</td></tr>`)) : empty('No target dates in the next 14 days.')}</section>
        <section class="card tp-box"><h3>Recent production orders</h3>${d.recent.length ? table(['Order', 'Customer', 'Progress', 'Status', 'Next step'], d.recent.map((r) => `<tr><td>${link(`data-order="${esc(r.id)}"`, r.id)}</td><td>${esc(r.customer)}<br><small>${esc(r.machine || '')}</small></td><td>${progBar(r.progress)}</td><td>${stPill(r.status)}</td><td><small>${esc(r.next || '')}</small></td></tr>`)) : empty('No production orders yet.')}</section>
      </div>
      <div class="pur-grid3">
        <section class="card tp-box"><h3>Pending material requests <b>${n(d.pending_mrs.count)}</b></h3>${d.pending_mrs.rows.length ? `<ul class="tp-kv">${d.pending_mrs.rows.map((m) => `<li>${link(`data-mr="${esc(m.id)}"`, m.id)} <small>${esc(m.order_id || '')} · ${n(m.lines)} line(s)</small> ${pill(m.status, 'amber')}</li>`).join('')}</ul>` : empty('No open material requests.')}</section>
        <section class="card tp-box"><h3>Critical shortages</h3>${d.shortages.length ? `<ul class="tp-kv">${d.shortages.map((s) => `<li><span>${esc(s.item)} <small>${link(`data-order="${esc(s.order_id)}" data-otab="bom"`, s.order_id)}</small></span><b class="prd-red">${n(s.shortage)} ${esc(s.unit || '')}</b></li>`).join('')}</ul>` : empty('No BOM line is short.')}</section>
        <section class="card tp-box"><h3>Pending technical approvals <b>${n(d.tech_pending.count)}</b></h3>${d.tech_pending.orders.length ? `<ul class="tp-kv">${d.tech_pending.orders.map((r) => `<li>${link(`data-order="${esc(r.id)}" data-otab="design"`, r.id)} <small>${esc(r.customer)} · ${esc(r.why || '')}</small></li>`).join('')}</ul>` : empty('No order waits for technical clearance.')}${d.tech_pending.designs ? `<p class="prod-mute">${n(d.tech_pending.designs)} design request(s) open.</p>` : ''}</section>
      </div>
      <div class="pur-grid2">
        <section class="card tp-box"><h3>Quality alerts</h3>${d.qc_alerts.length ? table(['Inspection', 'Order', 'Result', 'When'], d.qc_alerts.map((q) => `<tr><td>${esc(q.no)}</td><td>${link(`data-order="${esc(q.order_id)}" data-otab="quality"`, q.order_id)}</td><td>${pill(q.result === 'fail' ? 'Failed' : 'Rework', 'red')}</td><td>${fmtMs(q.at)}</td></tr>`)) : empty('No failed or rework inspections open.')}${d.tests_waiting ? `<p>${link('data-go="quality|tests"', `${n(d.tests_waiting)} machine test(s) waiting for approval`)}</p>` : ''}</section>
        <section class="card tp-box"><h3>Team workload</h3>${d.workload.length ? table(['Employee', 'Open', 'In progress', 'Late'], d.workload.map((w) => `<tr><td>${esc(w.name)}</td><td>${n(w.open)}</td><td>${n(w.in_progress)}</td><td>${w.late ? pill(n(w.late), 'red') : '0'}</td></tr>`)) : empty('No open job cards are assigned.')}<p>${link('data-go="workorders|"', 'Open planning and workload')}</p></section>
      </div>`;
    bindF(P, box);
    wire(box, '[data-card]', (b) => goTarget(P, { section: 'orders', tab: b.dataset.card === 'total' ? 'all' : b.dataset.card }));
    box.querySelectorAll('[data-mix]').forEach((li) => { li.tabIndex = 0; li.classList.add('prd-click'); li.onclick = () => goTarget(P, { section: 'orders', tab: { clearance: 'waiting', ready: 'ready', in_production: 'in_production', dispatch: 'dispatch', installation: 'installation' }[li.dataset.mix] }); });
    wire(box, '[data-act]', (b) => goTarget(P, d.actions.filter((a) => a.count)[Number(b.dataset.act)].go));
    wire(box, '[data-go]', (b) => { const [s, v] = b.dataset.go.split('|'); goTarget(P, s === 'quality' && v === 'tests' ? { section: s, kind: 'tests', tab: 'waiting' } : { section: s, tab: v || undefined }); });
    wireRefs(P, box);
  }

  /* ================================================================== PRODUCTION ORDERS (list) */
  async function paneOrders(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/orders?${qs({ ...oQ(P), tab, page: P.st.page })}`);
    box.innerHTML = `${tabs(ORDER_TABS, d.counts, tab, 'otab2')}${fbar(P, [sField(P, 'Order, customer, machine, project manager…'), ...dField(P), ...oFields(P, d.options)])}
      <p class="prod-mute prd-note">Orders reach Production only after the authorised release. Delayed, waiting-for-materials, QC and testing tabs can overlap; the status column shows one status per order.</p>
      ${d.rows.length ? table(['Order', 'Customer', 'Machine', 'Qty', 'Project manager', 'Priority', 'Status', 'Current stage', 'Progress', 'Target date', 'Materials'], d.rows.map((r) => `<tr>
        <td>${link(`data-order="${esc(r.id)}"`, r.id)}<br><small>${fmtD(r.order_date)}</small></td><td>${esc(r.customer)}<br><small>${esc([r.city, r.state].filter(Boolean).join(', '))}</small></td>
        <td>${esc(r.item || '—')}<br><small>${esc(r.machine_category || '')}${r.location ? ` · ${esc(r.location)}` : ''}</small></td><td>${n(r.quantity)}${r.units && r.units.total > 1 ? `<br><small>${n(r.units.done)}/${n(r.units.total)} done</small>` : ''}</td>
        <td>${esc(r.project_manager || '—')}</td><td>${priPill(r.priority)}</td><td>${stPill(r.status_label)}${r.blocking ? ` ${pill('Blocking issue', 'red')}` : ''}</td><td><small>${esc(r.current_stage_label || '—')}</small></td>
        <td>${progBar(r.progress_pct)}</td><td>${fmtD(r.target_date)}${r.late ? ` ${pill('Late', 'red')}` : ''}</td><td><small>${esc(r.material_label)}</small></td></tr>`)) : empty('No production orders for these filters.')}${pager(d)}`;
    wire(box, '[data-otab2]', (b) => setTab(P, 'tab', b.dataset.otab2));
    bindF(P, box); wireRefs(P, box);
  }

  /* ================================================================== PRODUCTION ORDER (detail) */
  const OTABS = { overview: 'Overview', stages: 'Stages', cards: 'Job cards', bom: 'BOM & materials', design: 'Design & technical', quality: 'Quality & testing', issues: 'Issues', dispatch: 'Dispatch & handover', history: 'History' };
  async function paneOrder(P, box) {
    const id = P.st.params.id;
    if (!id) { P.open('orders'); return; }
    const d = await api(`${B}/orders/${encodeURIComponent(id)}`);
    const s = d.summary || d.job; const ot = OTABS[P.st.otab] ? P.st.otab : 'overview';
    const issuesOpen = d.issues_v2.filter((i) => i.status === 'open').length;
    const counts = { cards: d.job_cards.filter((c) => !['completed', 'cancelled'].includes(c.status)).length, issues: issuesOpen, bom: d.bom.totals.short || null };
    box.innerHTML = `<div class="prod-bar">${back('Back')}${d.can_edit && !s.accepted && s.order_stage !== 'Order Received' ? btn('data-accept', 'Accept production responsibility', 'btn-primary') : ''}${btn('data-legacy', 'Full job workspace')}</div>
      <section class="card tp-box prd-headbox"><div class="prd-headrow"><div><h2>${esc(s.id)} · ${esc(s.customer)}</h2><p class="prod-mute">${esc(s.item || '')}${s.machine_category ? ` · ${esc(s.machine_category)}` : ''} · quantity ${n(s.quantity)} · ${esc([s.city, s.state].filter(Boolean).join(', '))}</p><p><a class="btn btn-ghost btn-sm" href="/api/production-panel/jobs/${encodeURIComponent(s.id)}/manufacturing-sheet" target="_blank" rel="noopener" title="What to build: item, quantity, dates, approved specification. No prices.">Manufacturing sheet</a></p></div>
        <div class="prd-headstat">${stPill(s.status_label)} ${priPill(s.priority)}<div>${progBar(d.progress_pct)}</div></div></div>
        <dl class="prd-dl"><dt>Project manager</dt><dd>${esc(s.project_manager || '—')}</dd><dt>Target date</dt><dd>${fmtD(s.target_date)}${s.late ? ` ${pill('Late', 'red')}` : ''}</dd><dt>Current stage</dt><dd>${esc(s.current_stage_label || '—')}</dd>
        <dt>Location</dt><dd>${esc(d.plan_v2.location || '—')} ${d.can_edit ? link('data-loc', 'Change') : ''}</dd><dt>Accepted by</dt><dd>${d.plan_v2.accepted_by ? `${esc(d.plan_v2.accepted_by)} · ${fmtD(d.plan_v2.accepted_at)}` : 'Not yet'}</dd><dt>Next step</dt><dd>${esc(s.next || '—')}</dd></dl></section>
      ${tabs(OTABS, counts, ot, 'odt')}<div data-obody></div>`;
    const body = box.querySelector('[data-obody]');
    const draw = { overview: oOverview, stages: oStages, cards: oCards, bom: oBom, design: oDesign, quality: oQuality, issues: oIssues, dispatch: oDispatch, history: oHistory }[ot];
    draw(P, body, d, s);
    wire(box, '[data-odt]', (b) => { P.st.otab = b.dataset.odt; P.render(); });
    wire(box, '[data-accept]', () => act(() => call('POST', `${B}/orders/${s.id}/accept`, {}), 'Production responsibility accepted', () => P.render()));
    wire(box, '[data-legacy]', () => { if (typeof window.prodPanelOpenJob === 'function') { const nb = document.querySelector('.nav-item[data-view="production"]'); if (nb) nb.click(); else if (typeof showView === 'function') showView('production'); setTimeout(() => window.prodPanelOpenJob(s.id), 200); } });
    wire(box, '[data-loc]', async () => { const v = await ask('Production location', [{ name: 'location', label: 'Location / factory', type: d.options_v2.locations.length ? 'select' : 'text', options: d.options_v2.locations, value: d.plan_v2.location }], 'Save'); if (v) act(() => call('PATCH', `${B}/orders/${s.id}/location`, v), 'Location saved', () => P.render()); });
    wireRefs(P, box);
  }
  const ok = (b) => (b ? pill('Done', 'green') : pill('Pending', 'amber'));
  function oOverview(P, el, d, s) {
    const rc = d.release_checks || [];
    const c = d.completion;
    el.innerHTML = `<div class="pur-grid2">
      <section class="card tp-box"><h3>Production release</h3>${s.order_stage === 'Order Received' ? `${rc.length ? `<ul class="tp-kv">${rc.filter((x) => x.required).map((x) => `<li><span>${esc(x.label)}${x.message ? `<br><small>${esc(x.message)}</small>` : ''}</span>${ok(x.ok)}</li>`).join('')}</ul>` : ''}
        ${d.can_release ? (rc.filter((x) => x.required).every((x) => x.ok) ? btn('data-release', 'Release to production', 'btn-primary') : '<p class="prod-mute">The release opens when every check above is done.</p>') : '<p class="prod-mute">The release is given by a user with the Production release right.</p>'}` : `<p>Released to production${s.released_at ? ` on ${fmtD(s.released_at)}` : ''}. Production and dispatch release are separate decisions.</p>`}</section>
      <section class="card tp-box"><h3>Completion</h3><p>${c.status ? stPill({ submitted: 'Waiting for approval', approved: 'Completed', rejected: 'Sent back' }[c.status] || c.status) : 'Not submitted'} ${c.submitted_by ? `<small>submitted by ${esc(c.submitted_by)} ${fmtD(c.submitted_at)}</small>` : ''} ${c.decided_by ? `<small>· decided by ${esc(c.decided_by)}</small>` : ''}</p>
        ${c.blockers.length ? `<ul class="tp-kv">${c.blockers.map((b) => `<li class="prd-red"><small>${esc(b)}</small></li>`).join('')}</ul>` : ''}
        <div class="prod-bar">${c.can_submit ? btn('data-csub', 'Submit for completion approval', 'btn-primary') : ''}${c.can_decide ? btn('data-cdec="approve"', 'Approve completion', 'btn-primary') + btn('data-cdec="reject"', 'Send back') : ''}</div>
        <p class="prod-mute">Completion is approved by someone other than the person who submitted it; it never completes by date.</p></section></div>
      <section class="card tp-box"><h3>Machines on this order (${n(d.units.length)})</h3>${table(['No.', 'Machine', 'Model', 'Serial number', 'Status', 'Completed', 'Open conditions', ''], d.units.map((u) => `<tr><td>${n(u.unit_no)}</td><td>${esc(u.machine_name || '—')}</td><td>${esc(u.product_code || '—')}</td><td>${esc(u.serial_number || '—')}</td>
        <td>${pill({ in_production: 'In production', completed: 'Completed', handed_over: 'Handed over to Service' }[u.status] || u.status, u.status === 'in_production' ? 'blue' : 'green')}</td><td>${u.completed_at ? `${fmtD(u.completed_at)}<br><small>${esc(u.completed_by || '')}</small>` : '—'}</td>
        <td>${(u.blockers || []).length ? `<small>${u.blockers.map(esc).join('<br>')}</small>` : '—'}</td><td>${d.can_edit && u.status === 'in_production' ? btn(`data-serial="${u.unit_no}"`, u.serial_number ? 'Change serial' : 'Record serial') + (u.blockers && u.blockers.length ? '' : btn(`data-ucomp="${u.unit_no}"`, 'Complete machine')) : ''}</td></tr>`))}
        <p class="prod-mute">Each machine of a multi-machine order is tracked, inspected, tested and completed on its own. Serial numbers are unique across the company.</p></section>
      <section class="card tp-box"><h3>Technical specification</h3>${(d.spec || []).filter((x) => x.value).length ? `<dl class="prd-dl">${d.spec.filter((x) => x.value).map((x) => `<dt>${esc(x.label)}</dt><dd>${esc(x.value)}</dd>`).join('')}</dl>` : empty('No technical specification recorded for this order yet.')}${d.frozen ? '<p class="prod-mute">The specification is frozen: changes need an approved technical change request.</p>' : ''}</section>`;
    wire(el, '[data-release]', async () => { if (!window.confirm(`Release ${s.id} to production?`)) return; act(() => call('PATCH', `/orders/${s.id}`, { stage: 'Production & Dispatch' }), 'Released to production', () => P.render()); });
    wire(el, '[data-csub]', async () => { const v = await ask('Submit for completion approval', [{ name: 'note', label: 'Note (optional)', type: 'textarea' }], 'Submit'); if (v) act(() => call('POST', `${J}/${s.id}/completion`, v), 'Submitted for approval', () => P.render()); });
    wire(el, '[data-cdec]', async (b) => { const rej = b.dataset.cdec === 'reject'; const v = await ask(rej ? 'Send completion back' : 'Approve completion', [{ name: 'note', label: rej ? 'What must be corrected (at least 5 characters)' : 'Note (optional)', type: 'textarea', required: rej, min: rej ? 5 : 0 }], rej ? 'Send back' : 'Approve'); if (v) act(() => call('POST', `${J}/${s.id}/completion/decision`, { decision: b.dataset.cdec, note: v.note }), rej ? 'Sent back' : 'Completion approved', () => P.render()); });
    wire(el, '[data-serial]', async (b) => { const v = await ask(`Serial number · machine ${b.dataset.serial}`, [{ name: 'serial_number', label: 'Serial number', required: true }, { name: 'reason', label: 'Reason (needed when changing an existing serial)', type: 'textarea' }], 'Save'); if (v) act(() => call('POST', `${B}/orders/${s.id}/units/${b.dataset.serial}/serial`, v), 'Serial number saved', () => P.render()); });
    wire(el, '[data-ucomp]', async (b) => { const v = await ask(`Complete machine ${b.dataset.ucomp}`, [{ name: 'note', label: 'Completion note', type: 'textarea' }], 'Complete machine'); if (v) act(() => call('POST', `${B}/orders/${s.id}/units/${b.dataset.ucomp}/complete`, v), 'Machine completed', () => P.render()); });
  }
  const STG = { pending: ['Pending', 'slate'], in_progress: ['In progress', 'teal'], done: ['Done', 'green'], not_required: ['Not required', 'slate'] };
  function oStages(P, el, d, s) {
    const meta = new Map(d.stage_meta.map((m) => [m.key, m]));
    el.innerHTML = `<section class="card tp-box"><h3>Stage flow</h3><ol class="prd-flow">${d.stages.map((x) => `<li class="prd-flow-${x.status}${x.late ? ' prd-flow-late' : ''}"><b>${esc(x.label)}</b><small>${STG[x.status] ? STG[x.status][0] : esc(x.status)}${meta.get(x.key) && meta.get(x.key).parallel ? ' · parallel' : ''}</small></li>`).join('')}</ol></section>
      <section class="card tp-box">${table(['Stage', 'Rule', 'Status', 'Responsible', 'Planned', 'Started', 'Done', 'Note', ''], d.stages.map((x) => `<tr><td>${esc(x.label)}${x.optional ? ' <small>(optional)</small>' : ''}</td><td><small>${esc(x.gate === 'none' ? '—' : x.gate)}</small></td>
        <td>${pill(STG[x.status] ? STG[x.status][0] : x.status, STG[x.status] ? STG[x.status][1] : 'slate')}${x.late ? ` ${pill('Late', 'red')}` : ''}</td><td>${esc(x.assignee || '—')}</td><td><small>${fmtD(x.planned_start)} – ${fmtD(x.planned_end)}</small></td><td>${fmtD(x.started_at)}</td><td>${x.done_at ? `${fmtD(x.done_at)}<br><small>${esc(x.done_by || '')}</small>` : '—'}</td><td><small>${esc(x.notes || '')}</small></td>
        <td>${d.can_edit && s.order_stage !== 'Order Received' ? `${x.status === 'pending' ? btn(`data-stg="${x.key}|in_progress"`, 'Start') : ''}${x.status === 'in_progress' ? btn(`data-stg="${x.key}|done"`, 'Mark done') : ''}${x.optional && x.status === 'pending' ? btn(`data-stg="${x.key}|not_required"`, 'Not required') : ''}${x.status === 'done' ? btn(`data-stg="${x.key}|in_progress"`, 'Reopen') : ''}` : ''}</td></tr>`))}
        <p class="prod-mute">A stage cannot finish while earlier non-parallel stages are open, its gate (materials, quality, testing) is unmet, or a blocking issue is open on it. Every change is recorded in the history.</p></section>`;
    wire(el, '[data-stg]', async (b) => {
      const [k, status] = b.dataset.stg.split('|'); const reopen = status === 'in_progress' && d.stages.find((x) => x.key === k).status === 'done';
      const v = await ask(`${d.stages.find((x) => x.key === k).label}: ${STG[status][0]}`, [{ name: 'notes', label: reopen || status === 'not_required' ? 'Reason (at least 5 characters)' : 'Note (optional)', type: 'textarea', required: reopen || status === 'not_required', min: reopen || status === 'not_required' ? 5 : 0 }], 'Save');
      if (v) act(() => call('PATCH', `${J}/${s.id}/stages/${k}`, { status, notes: v.notes, reason: v.notes }), 'Stage updated', () => P.render());
    });
  }
  function cardTable(list, extra) {
    return list.length ? table(['Job card', 'Machine', 'Work / operation', 'Stage', 'Assigned to', 'Due', 'Status', 'Progress', 'Hours', ...(extra ? ['Order'] : [])], list.map((c) => `<tr><td>${link(`data-jc="${c.id}"`, c.no)}</td><td>${c.unit_no ? `No. ${n(c.unit_no)}` : '—'}<br><small>${esc(c.machine || '')}</small></td><td>${esc(c.title)}${c.operation ? `<br><small>${esc(c.operation)}</small>` : ''}</td><td><small>${esc(c.stage_label || '—')}</small></td><td>${esc(c.assignee || 'Not assigned')}</td>
      <td>${fmtD(c.planned_end)}${c.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${pill(c.status_label, CARD_TONE[c.status] || 'slate')}</td><td>${progBar(c.progress)}</td><td>${n(c.worked_hours)}${c.est_hours ? `<small> / ${n(c.est_hours)}</small>` : ''}</td>${extra ? `<td>${link(`data-order="${esc(c.order_id)}"`, c.order_id)}<br><small>${esc(c.customer || '')}</small></td>` : ''}</tr>`)) : empty('No job cards yet.');
  }
  async function newCard(P, orderId, opts) {
    const o = opts || {};
    const v = await ask(`New job card${orderId ? ` · ${orderId}` : ''}`, [
      ...(orderId ? [] : [{ name: 'order', label: 'Production order', type: 'select', options: (o.orders || []).map((x) => [x.id, x.label]), required: true }]),
      ...(o.units && o.units.length > 1 ? [{ name: 'unit_no', label: 'Machine', type: 'select', options: o.units.map((u) => [u.unit_no, `No. ${u.unit_no} · ${u.machine_name || ''}`]) }] : []),
      { name: 'title', label: 'Work to do', required: true }, { name: 'operation', label: 'Operation (welding, assembly, wiring…)', type: o.operations && o.operations.length ? 'select' : 'text', options: o.operations || [] },
      { name: 'stage', label: 'Production stage', type: 'select', options: (o.stages || []).map((x) => [x.key, x.label]) }, { name: 'assignee_id', label: 'Assign to', type: 'select', options: (o.staff || []).map((x) => [x.id, `${x.name} (${x.tier.replace(/_/g, ' ')})`]) },
      { name: 'planned_start', label: 'Planned start', type: 'date' }, { name: 'planned_end', label: 'Due date', type: 'date' }, { name: 'est_hours', label: 'Estimated hours', type: 'number' },
      { name: 'priority', label: 'Priority', type: 'select', options: [['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']] }, { name: 'notes', label: 'Instructions', type: 'textarea' }], 'Create job card');
    if (!v) return null;
    const oid = orderId || v.order; delete v.order;
    return act(() => call('POST', `${B}/orders/${encodeURIComponent(oid)}/cards`, v), 'Job card created');
  }
  let settingsCache = null;
  const operations = async () => { if (!settingsCache) { try { settingsCache = (await api(`${B}/cards?size=5`)).options; } catch (_) { settingsCache = {}; } } return settingsCache; };
  function oCards(P, el, d, s) {
    el.innerHTML = `<div class="prod-bar">${d.can_edit && s.order_stage !== 'Order Received' ? btn('data-newjc', '+ New job card', 'btn-primary') : ''}<span class="prod-mute">Completed job cards update the work order and the order's progress.</span></div><section class="card tp-box">${cardTable(d.job_cards)}</section>`;
    wire(el, '[data-newjc]', async () => { const o = await operations(); const r = await newCard(P, s.id, { units: d.units, stages: d.stages.map((x) => ({ key: x.key, label: x.label })), staff: d.options_v2.staff, operations: (o && o.operations) || [] }); if (r) P.render(); });
  }
  function oBom(P, el, d, s) {
    const b = d.bom;
    el.innerHTML = `<section class="card tp-box"><h3>Bill of materials ${b.version ? `· version ${n(b.version)}` : ''} ${pill({ draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved', revision: 'Revision' }[b.status] || b.status, b.status === 'approved' ? 'green' : b.status === 'submitted' ? 'amber' : 'slate')}</h3>
      <div class="prod-bar">${b.can_submit ? btn('data-bomsub', b.approval_required ? 'Submit BOM for approval' : 'Submit BOM version', 'btn-primary') : ''}${b.can_decide ? btn('data-bomdec="approve"', 'Approve BOM', 'btn-primary') + btn('data-bomdec="reject"', 'Send back') : ''}${d.can_edit && b.totals.not_requested ? btn('data-bommr', `Request ${n(b.totals.not_requested)} line(s) from Stores`) : ''}${btn('data-legacy-bom', 'Edit BOM lines')}</div>
      ${b.lines.length ? table(['Code', 'Material', 'Spec', 'Unit', 'Required', 'Available', 'Reserved', 'Issued', 'Outstanding', 'Shortage', 'Request'], b.lines.map((l) => `<tr><td>${esc(l.item_code || '—')}</td><td>${esc(l.description)}</td><td><small>${esc(l.spec || '')}</small></td><td>${esc(l.unit || '')}</td><td>${n(l.required)}</td><td>${l.available == null ? '—' : n(l.available)}</td><td>${n(l.reserved)}</td><td>${n(l.issued)}</td><td>${n(l.outstanding)}</td>
        <td>${l.shortage ? `<b class="prd-red">${n(l.shortage)}</b>` : '0'}</td><td>${l.mr_ids.length ? l.mr_ids.map((m) => link(`data-mr="${esc(m)}"`, m)).join(' ') : (l.outstanding ? 'Not requested' : '—')}</td></tr>`)) : empty('No BOM lines yet. Add them in the full job workspace (BOM & materials); nothing is filled in for you.')}
      <p class="prod-mute">Shortage = outstanding − reserved − available in stock (for example 20 needed, 12 available → 8 short). Production cannot change stock; Stores issues against the Material Request.${b.approval_required ? ' The Super Admin requires an approved BOM before requests are raised.' : ''}${b.locked ? ' The BOM is approved and production has started: changes need an approved technical change request.' : ''}</p></section>
      <section class="card tp-box"><h3>BOM versions</h3>${b.versions.length ? table(['Version', 'Lines', 'Status', 'Submitted', 'Decided', 'Note'], b.versions.map((v) => `<tr><td>${n(v.version)}</td><td>${n(v.lines)}</td><td>${esc(v.status)}</td><td>${esc(v.submitted_by || '')}<br><small>${fmtD(v.submitted_at)}</small></td><td>${esc(v.decided_by || '—')}<br><small>${fmtD(v.decided_at)}</small></td><td><small>${esc(v.decision_note || v.note || '')}</small></td></tr>`)) : empty('No version submitted yet.')}</section>
      <section class="card tp-box"><h3>Material requests for this order</h3>${(d.material_requests || []).length ? table(['Request', 'Status', 'Lines', 'Raised', 'Priority'], d.material_requests.map((m) => `<tr><td>${link(`data-mr="${esc(m.id)}"`, m.id)}</td><td>${esc(m.status_label)}</td><td>${n(m.line_count)}</td><td>${fmtD(m.requested_at)}<br><small>${esc(m.requested_by_name || '')}</small></td><td>${priPill(m.priority)}</td></tr>`)) : empty('No material requests yet.')}</section>`;
    wire(el, '[data-bomsub]', async () => { const v = await ask('Submit BOM version', [{ name: 'note', label: 'Note (what changed)', type: 'textarea' }], 'Submit'); if (v) act(() => call('POST', `${B}/orders/${s.id}/bom/submit`, v), 'BOM submitted', () => P.render()); });
    wire(el, '[data-bomdec]', async (x) => { const rej = x.dataset.bomdec === 'reject'; const v = await ask(rej ? 'Send BOM back' : 'Approve BOM', [{ name: 'note', label: rej ? 'What must change (at least 5 characters)' : 'Note (optional)', type: 'textarea', required: rej, min: rej ? 5 : 0 }], rej ? 'Send back' : 'Approve'); if (v) act(() => call('POST', `${B}/orders/${s.id}/bom/decision`, { decision: x.dataset.bomdec, note: v.note }), rej ? 'BOM sent back' : 'BOM approved', () => P.render()); });
    wire(el, '[data-bommr]', async () => { const v = await ask('Request BOM materials from Stores', [{ name: 'required_by', label: 'Required by', type: 'date' }, { name: 'priority', label: 'Priority', type: 'select', options: [['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] }, { name: 'reason', label: 'Note for Stores', type: 'textarea' }], 'Send to Stores'); if (v) act(() => call('POST', `${B}/orders/${s.id}/bom/request`, { ...v, client_key: key() }), 'Material request sent to Stores', () => P.render()); });
    wire(el, '[data-legacy-bom]', () => { const nb = document.querySelector('.nav-item[data-view="production"]'); if (nb) nb.click(); setTimeout(() => { if (typeof window.prodPanelOpenJob === 'function') window.prodPanelOpenJob(s.id); }, 200); });
  }
  function oDesign(P, el, d, s) {
    const me2 = me() || {};
    el.innerHTML = `<section class="card tp-box"><h3>Post-order technical approvals</h3>${(d.approvals || []).length ? table(['Item', 'Status', 'Note'], d.approvals.map((a) => `<tr><td>${esc(a.label || a.item || a.key)}</td><td>${pill(a.status_label || a.status || '—', /approved|done|not_required/i.test(a.status || '') ? 'green' : 'amber')}</td><td><small>${esc(a.note || a.notes || '')}</small></td></tr>`)) : empty('No technical approval items for this order.')}
        ${(d.pending_approvals || []).length ? `<p class="prd-red">${n(d.pending_approvals.length)} approval(s) pending: production cannot start until they are done.</p>` : ''}</section>
      <section class="card tp-box"><h3>Design / drawing requests</h3>${d.design_requests.length ? d.design_requests.map((r) => `<div class="prd-dr"><p><b>${esc(r.id)}</b> ${pill(r.status_label, /approved|shared|accepted/i.test(r.status) ? 'green' : 'amber')} <small>${esc(r.machine || '')} · designer ${esc(r.designer || 'not assigned')} · requested by ${esc(r.requested_by || '')}</small></p><p><small>${esc(r.requirement || '')}</small></p>
        ${r.versions.length ? table(['Version', 'File', 'Uploaded', 'Approval', ''], r.versions.map((v) => `<tr><td>v${n(v.version)}</td><td><a href="/api/design-requests/${encodeURIComponent(r.id)}/versions/${v.id}/file" target="_blank" rel="noopener">${esc(v.original_name || 'Drawing')}</a></td><td>${esc(v.uploaded_by || '')}<br><small>${fmtD(v.uploaded_at)}</small></td><td>${esc(v.approval_status)}${v.approved_by ? `<br><small>${esc(v.approved_by)}</small>` : ''}${v.approval_note ? `<br><small>${esc(v.approval_note)}</small>` : ''}</td>
          <td>${v.approval_status === 'pending' && r.status === 'pending_approval' && Number(v.uploaded_by_id) !== Number(me2.id) ? btn(`data-drv="${esc(r.id)}|${v.id}|approve"`, 'Approve') + btn(`data-drv="${esc(r.id)}|${v.id}|reject"`, 'Send back') : ''}</td></tr>`)) : '<p class="prod-mute">No drawing uploaded yet.</p>'}</div>`).join('') : empty('No design requests for this customer.')}
        <p class="prod-mute">Designers and technical approvers are named by the Super Admin. Nobody approves their own drawing; every version is kept.</p></section>
      <section class="card tp-box"><h3>Technical change requests</h3>${(d.changes || []).length ? table(['Change', 'Status', 'Raised', 'Decision'], d.changes.map((c) => `<tr><td>${esc(c.title || c.description || `CR-${c.id}`)}<br><small>${esc(c.description && c.title ? c.description : '')}</small></td><td>${esc(c.status_label || c.status)}</td><td>${fmtD(c.raised_at || c.created_at)}<br><small>${esc(c.raised_by || '')}</small></td><td><small>${esc(c.decision_note || c.decision || '')}</small></td></tr>`)) : empty('No technical change requests.')}<p class="prod-mute">Change requests are raised and decided in the full job workspace (Technical changes); approved changes keep the earlier version.</p></section>`;
    wire(el, '[data-drv]', async (b) => { const [rid, vid, dec] = b.dataset.drv.split('|'); const rej = dec === 'reject'; const v = await ask(rej ? 'Send drawing back' : 'Approve drawing', [{ name: 'note', label: rej ? 'What must change (at least 5 characters)' : 'Note (optional)', type: 'textarea', required: rej, min: rej ? 5 : 0 }], rej ? 'Send back' : 'Approve'); if (v) act(() => call('POST', `/design-requests/${encodeURIComponent(rid)}/versions/${vid}/review`, { decision: dec, note: v.note }), rej ? 'Drawing sent back' : 'Drawing approved', () => P.render()); });
  }
  /* ---------- inspection / test forms (used by the order page and the Quality section) ---------- */
  const rowsHtml = (rows, cols) => rows.map((r, i) => `<tr>${cols.map(([k, type, opts]) => `<td>${type === 'select' ? `<select name="${k}_${i}" aria-label="${k}">${opt(opts, r[k], 'Choose…')}</select>` : `<input name="${k}_${i}" value="${esc(r[k] == null ? '' : r[k])}" aria-label="${k}">`}</td>`).join('')}</tr>`).join('');
  function readRows(form, cols) {
    const out = []; const count = form.querySelectorAll('tbody tr').length;
    for (let i = 0; i < count; i += 1) { const r = {}; cols.forEach(([k]) => { const el = form.querySelector(`[name="${k}_${i}"]`); r[k] = el ? el.value.trim() : ''; }); if (Object.values(r).some(Boolean)) out.push(r); }
    return out;
  }
  const CHECK_COLS = [['item'], ['standard'], ['remarks'], ['result', 'select', [['pass', 'Pass'], ['fail', 'Fail'], ['rework', 'Needs rework']]]];
  const TEST_COLS = [['name'], ['unit'], ['expected'], ['actual'], ['result', 'select', [['pass', 'Pass'], ['fail', 'Fail']]]];
  async function inspectionForm(P, d, reinspectOf) {
    const s = d.summary || d.job;
    const tpl = (d.options_v2.inspection_template || []).map((t) => ({ item: t.item, standard: t.standard || '' }));
    const prev = reinspectOf ? d.inspections.find((x) => Number(x.id) === Number(reinspectOf)) : null;
    const rows = prev ? (prev.checklist || []).map((c) => ({ item: c.item, standard: c.standard || '', remarks: '', result: '' })) : (tpl.length ? tpl : [{}, {}, {}, {}]);
    const staff = d.options_v2.staff.map((x) => [x.id, x.name]);
    const v = await bigForm(`${reinspectOf ? 'Reinspection' : 'Quality inspection'} · ${s.id}`, `<div class="pur-form-grid">
        ${d.units.length > 1 ? field('Machine *', `<select name="unit_no" required>${opt(d.units.map((u) => [u.unit_no, `No. ${u.unit_no} · ${u.machine_name || ''}${u.serial_number ? ` (${u.serial_number})` : ''}`]), prev ? prev.unit_no : '', 'Choose…')}</select>`) : ''}
        ${field('Inspection type', `<select name="insp_type">${opt(Object.entries(d.options_v2.insp_types), 'final')}</select>`)}${field('Stage', `<select name="stage">${opt(d.stages.map((x) => [x.key, x.label]), 'qc')}</select>`)}</div>
      <p class="prod-mute">${tpl.length ? 'Checklist from the Super Admin template for this machine category. Record the actual result of each line.' : 'No template for this machine category: enter what was checked. Nothing is filled in for you.'}</p>
      <div class="prod-table-wrap"><table class="prod-table tp-table"><thead><tr><th>Check item</th><th>Standard / acceptance</th><th>Observed / remarks</th><th>Result</th></tr></thead><tbody>${rowsHtml(rows, CHECK_COLS)}</tbody></table></div>${btn('data-addrow', '+ Add line')}
      <div class="pur-form-grid">${field('Defects found (if not passed)', '<textarea name="defects" rows="2"></textarea>')}${field('Corrective action (if not passed)', '<textarea name="corrective_action" rows="2"></textarea>')}
        ${field('Corrective action by', `<select name="corrective_owner_id">${opt(staff, '', 'Choose…')}</select>`)}${field('Corrective action due', '<input type="date" name="corrective_due">')}${field('Remarks', '<textarea name="remarks" rows="2"></textarea>')}</div>`, 'Save inspection',
    (form) => {
      const checklist = readRows(form, CHECK_COLS).map((r) => ({ item: r.item, standard: r.standard || null, remarks: r.remarks || null, result: r.result }));
      const fd = new FormData(form); const body = { checklist, reinspection_of: reinspectOf || undefined };
      ['unit_no', 'insp_type', 'stage', 'defects', 'corrective_action', 'corrective_owner_id', 'corrective_due', 'remarks'].forEach((k) => { const x = fd.get(k); if (x) body[k] = String(x).trim(); });
      return call('POST', `${B}/orders/${encodeURIComponent(s.id)}/inspections`, body);
    }, (form) => { form.querySelector('[data-addrow]').onclick = () => { const tb = form.querySelector('tbody'); tb.insertAdjacentHTML('beforeend', rowsHtml([{}], CHECK_COLS).replace(/_0"/g, `_${tb.children.length}"`)); }; });
    if (v) say('Inspection saved');
    return v;
  }
  async function testForm(P, d) {
    const s = d.summary || d.job;
    const tpl = (d.options_v2.test_template || []).map((t) => ({ name: t.name, unit: t.unit || '', expected: t.expected }));
    const v = await bigForm(`Machine test · ${s.id}`, `<div class="pur-form-grid">
        ${d.units.length > 1 ? field('Machine *', `<select name="unit_no" required>${opt(d.units.map((u) => [u.unit_no, `No. ${u.unit_no} · ${u.machine_name || ''}${u.serial_number ? ` (${u.serial_number})` : ''}`]), '', 'Choose…')}</select>`) : ''}
        ${field('Test type', `<select name="test_type">${opt(Object.entries(d.options_v2.test_types), 'functional')}</select>`)}</div>
      ${field('Test procedure followed', '<textarea name="procedure" rows="2"></textarea>')}
      <p class="prod-mute">${tpl.length ? 'Parameters and expected values from the Super Admin template. Enter the measured value of each.' : 'No template for this machine category: enter each parameter, its expected value and the measured value. No values are filled in for you.'}</p>
      <div class="prod-table-wrap"><table class="prod-table tp-table"><thead><tr><th>Parameter</th><th>Unit</th><th>Expected</th><th>Actual</th><th>Result</th></tr></thead><tbody>${rowsHtml(tpl.length ? tpl : [{}, {}, {}], TEST_COLS)}</tbody></table></div>${btn('data-addrow', '+ Add parameter')}
      ${field('Remarks (required when a parameter fails)', '<textarea name="remarks" rows="2"></textarea>')}`, 'Save test',
    (form) => {
      const parameters = readRows(form, TEST_COLS); const fd = new FormData(form); const body = { parameters };
      ['unit_no', 'test_type', 'procedure', 'remarks'].forEach((k) => { const x = fd.get(k); if (x) body[k] = String(x).trim(); });
      return call('POST', `${B}/orders/${encodeURIComponent(s.id)}/tests`, body);
    }, (form) => { form.querySelector('[data-addrow]').onclick = () => { const tb = form.querySelector('tbody'); tb.insertAdjacentHTML('beforeend', rowsHtml([{}], TEST_COLS).replace(/_0"/g, `_${tb.children.length}"`)); }; });
    if (v) say('Machine test saved; it now waits for approval by someone other than the tester');
    return v;
  }
  const testDecision = async (P, orderId, tid, dec) => { const rej = dec === 'reject'; const v = await ask(rej ? 'Do not approve the test' : 'Approve the machine test', [{ name: 'note', label: rej ? 'Reason (at least 5 characters)' : 'Note (optional)', type: 'textarea', required: rej, min: rej ? 5 : 0 }], rej ? 'Not approved' : 'Approve'); if (v) act(() => call('POST', `${J}/${encodeURIComponent(orderId)}/tests/${tid}/decision`, { decision: dec, note: v.note }), rej ? 'Test not approved' : 'Test approved', () => P.render()); };
  const RES = { pass: ['Passed', 'green'], fail: ['Failed', 'red'], rework: ['Rework', 'red'] };
  function oQuality(P, el, d, s) {
    const started2 = s.order_stage !== 'Order Received';
    el.innerHTML = `<div class="prod-bar">${d.can_edit && started2 ? btn('data-insp', '+ Record inspection', 'btn-primary') + btn('data-test', '+ Record machine test') : ''}<span class="prod-mute">The person who built or submitted the work does not inspect it (Super Admin rule). A failed inspection needs a reinspection; history is kept.</span></div>
      <section class="card tp-box"><h3>Inspections</h3>${d.inspections.length ? table(['Inspection', 'Machine', 'Stage', 'Date', 'Inspector', 'Result', 'Not passed', 'Corrective action', ''], d.inspections.map((i) => `<tr><td>QI-${String(i.id).padStart(4, '0')}${i.reinspection_of ? `<br><small>recheck of QI-${String(i.reinspection_of).padStart(4, '0')}</small>` : ''}</td><td>${i.unit_no ? `No. ${n(i.unit_no)}` : '—'}</td><td><small>${esc(i.stage_label || i.stage || '')}</small></td><td>${fmtD(i.inspected_at)}</td><td>${esc(i.inspector || '')}</td>
        <td>${pill((RES[i.result] || [i.result])[0], (RES[i.result] || [0, 'slate'])[1])}${i.superseded_by ? ' <small>(rechecked)</small>' : ''}</td><td><small>${(i.checklist || []).filter((c) => c.result !== 'pass').map((c) => esc(c.item)).join('<br>') || '—'}</small></td><td><small>${esc(i.corrective_action || '')}</small></td>
        <td>${d.can_edit && i.result !== 'pass' && !i.superseded_by ? btn(`data-reinsp="${i.id}"`, 'Reinspect') : ''}</td></tr>`)) : empty('No inspections recorded yet.')}</section>
      <section class="card tp-box"><h3>Machine tests</h3>${d.tests.length ? table(['Test', 'Machine', 'Date', 'Tester', 'Result', 'Approval', 'Failed parameters', ''], d.tests.map((t) => `<tr><td>MT-${String(t.id).padStart(4, '0')}</td><td><small>${esc(t.machine || '')}</small></td><td>${fmtD(t.tested_at)}</td><td>${esc(t.tester || '')}</td><td>${pill(t.result === 'pass' ? 'Passed' : 'Failed', t.result === 'pass' ? 'green' : 'red')}</td>
        <td>${esc({ submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved' }[t.status] || t.status)}${t.decided_by ? `<br><small>${esc(t.decided_by)}</small>` : ''}</td><td><small>${(t.parameters || []).filter((p) => p.result === 'fail').map((p) => esc(`${p.name}: ${p.actual} (expected ${p.expected})`)).join('<br>') || '—'}</small></td>
        <td>${t.can_decide ? btn(`data-tdec="${t.id}|approve"`, 'Approve') + btn(`data-tdec="${t.id}|reject"`, 'Not approved') : ''}</td></tr>`)) : empty('No machine tests recorded yet.')}<p class="prod-mute">A failed test is retested as a new record; earlier results stay.</p></section>`;
    wire(el, '[data-insp]', async () => { if (await inspectionForm(P, d)) P.render(); });
    wire(el, '[data-reinsp]', async (b) => { if (await inspectionForm(P, d, b.dataset.reinsp)) P.render(); });
    wire(el, '[data-test]', async () => { if (await testForm(P, d)) P.render(); });
    wire(el, '[data-tdec]', (b) => { const [tid, dec] = b.dataset.tdec.split('|'); testDecision(P, s.id, tid, dec); });
  }
  function issueTable(list, canEdit, canApprove, withOrder) {
    return list.length ? table(['Issue', ...(withOrder ? ['Order'] : []), 'Category', 'Description', 'Stage / machine', 'Priority', 'Responsible', 'Due', 'Status', ''], list.map((i) => `<tr><td>${esc(i.no)}${i.blocking ? `<br>${pill('Blocking', 'red')}` : ''}</td>${withOrder ? `<td>${link(`data-order="${esc(i.order_id)}" data-otab="issues"`, i.order_id)}</td>` : ''}<td><small>${esc(i.category_label)}</small></td><td><small>${esc(i.description)}</small>${i.resolution ? `<br><small class="prd-green">Resolved: ${esc(i.resolution)}</small>` : ''}${i.clear_reason ? `<br><small>Block cleared: ${esc(i.clear_reason)}</small>` : ''}</td>
      <td><small>${esc(i.stage || '—')}${i.unit_no ? ` · No. ${n(i.unit_no)}` : ''}</small></td><td>${priPill(i.priority)}</td><td>${esc(i.owner || '—')}</td><td>${fmtD(i.due_at)}${i.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${i.status === 'open' ? pill('Open', 'amber') : pill('Resolved', 'green')}<br><small>${esc(i.raised_by || '')} ${fmtD(i.raised_at)}</small></td>
      <td>${i.status === 'open' ? `${btn(`data-iss="${i.id}|resolve"`, 'Resolve')}${canEdit ? btn(`data-iss="${i.id}|assign"`, 'Assign') : ''}${btn(`data-iss="${i.id}|escalate"`, 'Escalate')}${canApprove && i.blocking ? btn(`data-iss="${i.id}|clear"`, 'Clear block') : ''}` : ''}</td></tr>`)) : empty('No issues.');
  }
  function bindIssues(P, el, staff) {
    wire(el, '[data-iss]', async (b) => {
      const [iid, a] = b.dataset.iss.split('|');
      let v;
      if (a === 'assign') v = await ask('Assign the issue', [{ name: 'owner_id', label: 'Responsible employee', type: 'select', options: (staff || []).map((x) => [x.id, x.name]), required: true }, { name: 'due_at', label: 'Expected resolution date', type: 'date' }], 'Assign');
      else if (a === 'escalate') v = await ask('Escalate the issue', [{ name: 'reason', label: 'Why it needs escalation', type: 'textarea' }], 'Escalate');
      else v = await reasonAsk(a === 'resolve' ? 'Resolve the issue' : 'Clear the block without resolving', a === 'resolve' ? 'How it was resolved (at least 5 characters)' : 'Reason for letting dependent work continue (at least 5 characters)', a === 'resolve' ? 'Resolve' : 'Clear block');
      if (v) act(() => call('POST', `${B}/issues/${iid}`, { action: a, ...v }), { resolve: 'Issue resolved', assign: 'Issue assigned', escalate: 'Issue escalated', clear: 'Block cleared' }[a], () => P.render());
    });
  }
  async function newIssue(P, orderId, d) {
    const v = await ask(`Report a production issue · ${orderId}`, [
      { name: 'category', label: 'Category', type: 'select', options: Object.entries(d.options_v2.issue_categories), required: true }, { name: 'description', label: 'What happened (at least 5 characters)', type: 'textarea', required: true, min: 5 },
      { name: 'stage', label: 'Stage affected', type: 'select', options: d.stages.map((x) => [x.key, x.label]) }, ...(d.units.length > 1 ? [{ name: 'unit_no', label: 'Machine', type: 'select', options: d.units.map((u) => [u.unit_no, `No. ${u.unit_no}`]) }] : []),
      { name: 'priority', label: 'Priority', type: 'select', options: [['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']] }, { name: 'owner_id', label: 'Responsible employee', type: 'select', options: d.options_v2.staff.map((x) => [x.id, x.name]) },
      { name: 'due_at', label: 'Expected resolution date', type: 'date' }, { name: 'blocking', label: 'Blocks dependent work?', type: 'select', options: [['false', 'No'], ['true', 'Yes: stop the dependent stage / job cards']] }], 'Report issue');
    if (v) return act(() => call('POST', `${B}/orders/${encodeURIComponent(orderId)}/issues`, v), 'Issue reported');
    return null;
  }
  function oIssues(P, el, d, s) {
    el.innerHTML = `<div class="prod-bar">${btn('data-newiss', '+ Report issue', 'btn-primary')}<span class="prod-mute">A blocking issue stops the stage (and its job cards) until it is resolved or an authorised approver clears the block with a reason.</span></div><section class="card tp-box">${issueTable(d.issues_v2, d.can_edit, d.can_approve)}</section>`;
    wire(el, '[data-newiss]', async () => { if (await newIssue(P, s.id, d)) P.render(); });
    bindIssues(P, el, d.options_v2.staff);
  }
  function dispatchChecks(ds) {
    return `<ul class="tp-kv prd-checks">${ds.checks.map((c) => `<li><span>${esc(c.label)}${c.detail && !c.ok ? `<br><small>${esc(typeof c.detail === 'string' ? c.detail : '')}</small>` : ''}</span>${c.ok ? pill('Done', 'green') : pill('Pending', 'amber')}</li>`).join('')}</ul>`;
  }
  // 23 Dec 2026 (owner decision G): official delivery (recorded by authorised Dispatch staff) and the dealer's reports.
  function deliverySection(x) {
    const dv = x.delivery || {}; const reps = x.dealer_reports || []; const open = reps.filter((m) => m.kind === 'delivery_issue' && m.status === 'open').length;
    return `<section class="card tp-box"><h3>Delivery ${dv.delivered ? pill('Delivered', 'green') : pill('Not recorded', 'amber')}</h3><dl class="prd-dl"><dt>Delivered on</dt><dd>${dv.delivered ? `${fmtD(dv.at)} · ${esc(dv.source_label || '')}` : 'Not recorded yet'}</dd>${dv.received_by ? `<dt>Received by</dt><dd>${esc(dv.received_by)}</dd>` : ''}
      <dt>Proof</dt><dd>${dv.evidence_url ? `<a href="${esc(dv.evidence_url)}" target="_blank" rel="noopener">Proof of delivery</a>` : '—'}</dd><dt>From the dealer</dt><dd>${reps.length ? reps.map((m) => `${esc(m.label)} (${fmtD(m.at)})`).join('<br>') : '—'}${open ? `<br>${pill(`${n(open)} issue(s) to answer`, 'red')}` : ''}</dd></dl>
      ${x.can_record_delivery && dv.source !== 'installation' ? `<div class="prod-bar">${btn('data-deliv', dv.delivered ? 'Correct the delivery / answer the dealer' : (open ? 'Record delivery / answer the dealer' : 'Record delivery'), 'btn-primary')}</div>` : open ? `<div class="prod-bar">${btn('data-deliv', 'Answer the dealer')}</div>` : ''}
      <p class="prod-mute">The order shows as Delivered to the dealer, Sales and the AMC team only once the delivery is recorded. A dealer's acknowledgement does not change it.</p></section>`;
  }
  function oDispatch(P, el, d, s) {
    const ds = d.dispatch_state; const job = d.plan_v2;
    el.innerHTML = `<div class="pur-grid2"><section class="card tp-box"><h3>Dispatch readiness ${pill(ds.label, ds.state === 'ready' || ds.state === 'dispatched' || ds.state === 'delivered' ? 'green' : ds.state === 'commercial_hold' ? 'red' : 'amber')} <small>${n(ds.readiness_pct)}%</small></h3>${dispatchChecks(ds)}
        <div class="prod-bar">${d.can_edit && d.completion.status === 'approved' && !ds.packed ? btn('data-pack', 'Confirm packing', 'btn-primary') : ''}${ds.approval.required && !ds.approval.approved && d.can_dispatch_approve && ds.technically_ready ? btn('data-drel', 'Approve dispatch', 'btn-primary') : ''}</div>
        <p class="prod-mute">Production confirms the technical side only. ${ds.clearance.required ? 'Financial clearance for dispatch is given by Accounts in the Finance panel.' : 'No separate dispatch clearance by Accounts is switched on.'} The dispatch itself (transporter, vehicle, documents) is recorded by the dispatch team on the order.</p></section>
      <section class="card tp-box"><h3>Dispatch and installation</h3><dl class="prd-dl"><dt>Dispatched</dt><dd>${d.dispatch.dispatched ? `${fmtD(d.dispatch.date)} ${esc(d.dispatch.carrier || '')} ${esc(d.dispatch.vehicle || '')}` : 'Not yet'}</dd><dt>Reference</dt><dd>${esc(d.dispatch.reference || '—')}</dd>
        <dt>Installation</dt><dd>${esc((d.installation && (d.installation.status_label || d.installation.status)) || '—')}</dd><dt>Service handover</dt><dd>${job.handover_at ? `Handed over ${fmtD(job.handover_at)}` : 'Not yet'}</dd></dl>
        <div class="prod-bar">${d.dispatch.dispatched && !job.handover_at && d.can_edit ? btn('data-hand', 'Hand over to Service', 'btn-primary') : ''}${btn('data-pack-view', 'Handover pack')}</div>
        <p class="prod-mute">Handover creates one machine record per serial number (never a duplicate). Installation is recorded by Service; the warranty is not started from here.</p></section>
      ${d.dispatch.dispatched ? deliverySection(d.dispatch) : ''}</div>`;
    // 23 Dec 2026 (owner decision G): the delivery form (date + proof file) is in the full job workspace.
    wire(el, '[data-deliv]', () => { const nb = document.querySelector('.nav-item[data-view="production"]'); if (nb) nb.click(); setTimeout(() => { if (typeof window.prodPanelOpenJob === 'function') window.prodPanelOpenJob(s.id); }, 200); });
    wire(el, '[data-pack]', async () => { const v = await ask('Confirm packing', [{ name: 'note', label: 'Packing note (crates, packing list reference)', type: 'textarea' }], 'Confirm packing'); if (v) act(() => call('POST', `${B}/orders/${s.id}/packed`, v), 'Packing confirmed', () => P.render()); });
    wire(el, '[data-drel]', async () => { const v = await ask('Approve dispatch', [{ name: 'note', label: 'Note', type: 'textarea' }], 'Approve dispatch'); if (v) act(() => call('POST', `${B}/orders/${s.id}/dispatch-release`, v), 'Dispatch approved', () => P.render()); });
    wire(el, '[data-hand]', async () => { const v = await ask('Hand over to Service', [{ name: 'installation_note', label: 'Note for the Service team', type: 'textarea' }], 'Hand over'); if (v) act(() => call('POST', `${B}/orders/${s.id}/handover`, v), 'Handed over to Service', () => P.render()); });
    wire(el, '[data-pack-view]', async () => {
      const p = await act(() => api(`${B}/orders/${encodeURIComponent(s.id)}/handover-pack`)); if (!p) return;
      await bigForm(`Handover pack · ${p.order_id}`, `<p>${esc(p.customer || '')} · ${esc(p.location || '')}</p>${table(['No.', 'Machine', 'Model', 'Serial', 'Status'], p.machines.map((m) => `<tr><td>${n(m.unit_no)}</td><td>${esc(m.machine || '')}</td><td>${esc(m.model || '')}</td><td>${esc(m.serial_number || '—')}</td><td>${esc(m.status)}</td></tr>`))}
        <h4>Specification</h4>${p.spec.length ? `<dl class="prd-dl">${p.spec.map((x) => `<dt>${esc(x.label)}</dt><dd>${esc(x.value)}</dd>`).join('')}</dl>` : '<p class="prod-mute">None recorded.</p>'}
        <h4>Documents</h4>${p.documents.length ? `<ul>${p.documents.map((x) => `<li>${esc(x.title || x.original_name)} <small>${esc(x.doc_type)}</small></li>`).join('')}</ul>` : '<p class="prod-mute">No final drawings, manuals or reports uploaded.</p>'}
        <p>${n(p.inspections.length)} inspection(s), ${n(p.tests.length)} machine test(s), ${n(p.accessories.length)} accessory / spare line(s).</p>`, 'Close', () => true);
    });
  }
  function oHistory(P, el, d) {
    el.innerHTML = `<section class="card tp-box"><h3>History</h3>${d.history.length ? `<ul class="tp-kv">${d.history.map((h) => `<li><span>${esc(String(h.action).replace(/^production_|^order_/, '').replace(/_/g, ' '))}${h.details && (h.details.reason || h.details.note) ? `<br><small>${esc(h.details.reason || h.details.note)}</small>` : ''}</span><small>${esc(h.by || '')} · ${fmtMs(h.at)}</small></li>`).join('')}</ul>` : empty('No history yet.')}</section>`;
  }

  /* ================================================================== JOB CARDS */
  const JC_TABS = { all: 'All', mine: 'My job cards', in_progress: 'In progress', on_hold: 'On hold / waiting', delayed: 'Delayed', to_verify: 'To verify', completed: 'Completed' };
  async function paneCards(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/cards?${qs({ tab, search: f.search, from: f.from, to: f.to, order: f.order, stage: f.stage, assignee: f.assignee, page: P.st.page })}`);
    box.innerHTML = `${cards([['total', 'Job cards'], ['in_progress', 'In progress'], ['on_hold', 'On hold / waiting'], ['delayed', 'Delayed'], ['completed', 'Completed']].map(([k, l]) => ({ key: k, label: l, value: d.cards[k] })))}
      ${tabs(JC_TABS, d.counts, tab, 'jtab')}<div class="prod-bar">${d.can_create ? btn('data-newjc', '+ New job card', 'btn-primary') : ''}<span class="prod-mute">Pause, block, cancel and reopen need a reason. A job card never completes by date: it is submitted and verified.</span></div>
      ${fbar(P, [sField(P, 'Job card, order, work, employee…'), field('Order', `<select name="order">${opt(d.options.orders.map((x) => [x.id, x.label]), f.order, 'All orders')}</select>`), field('Stage', `<select name="stage">${opt(d.options.stages.map((x) => [x.key, x.label]), f.stage, 'All stages')}</select>`), field('Employee', `<select name="assignee">${opt(d.options.staff.map((x) => [x.id, x.name]), f.assignee, 'Everyone')}</select>`), ...dField(P)])}
      <section class="card tp-box">${cardTable(d.rows, true)}${pager(d)}</section>`;
    wire(box, '[data-jtab]', (b) => setTab(P, 'tab', b.dataset.jtab));
    wire(box, '[data-card]', (b) => setTab(P, 'tab', { total: 'all', in_progress: 'in_progress', on_hold: 'on_hold', delayed: 'delayed', completed: 'completed' }[b.dataset.card]));
    wire(box, '[data-newjc]', async () => {
      const pick = await ask('New job card', [{ name: 'order', label: 'Production order', type: 'select', options: d.options.orders.map((x) => [x.id, x.label]), required: true }], 'Next'); if (!pick) return;
      const od = await act(() => api(`${B}/orders/${encodeURIComponent(pick.order)}`)); if (!od) return;
      const r = await newCard(P, pick.order, { units: od.units, stages: od.stages.map((x) => ({ key: x.key, label: x.label })), staff: od.options_v2.staff, operations: [] });
      if (r) P.render();
    });
    bindF(P, box); wireRefs(P, box);
  }
  const CARD_ACTS = [['accept', 'Accept', false], ['start', 'Start work', false], ['resume', 'Resume', false], ['progress', 'Update progress', false], ['pause', 'Pause', true], ['shortage', 'Report material shortage', true], ['block', 'Report blocking problem', true], ['submit', 'Submit for verification', false], ['verify', 'Verify as complete', false], ['reopen', 'Reopen', true], ['cancel', 'Cancel job card', true]];
  async function paneCard(P, box) {
    const d = await api(`${B}/cards/${encodeURIComponent(P.st.params.id)}`); const c = d.card;
    box.innerHTML = `<div class="prod-bar">${back('Back')}${link(`data-order="${esc(c.order_id)}" data-otab="cards"`, `Open order ${c.order_id}`)}</div>
      <section class="card tp-box prd-headbox"><div class="prd-headrow"><div><h2>${esc(c.no)} · ${esc(c.title)}</h2><p class="prod-mute">${esc(d.customer || '')} · order ${esc(c.order_id)}${c.unit_no ? ` · machine No. ${n(c.unit_no)}${d.unit && d.unit.serial_number ? ` (${esc(d.unit.serial_number)})` : ''}` : ''}</p></div><div class="prd-headstat">${pill(c.status_label, CARD_TONE[c.status] || 'slate')} ${priPill(c.priority)}<div>${progBar(c.progress)}</div></div></div>
      <dl class="prd-dl"><dt>Operation</dt><dd>${esc(c.operation || '—')}</dd><dt>Stage</dt><dd>${esc(c.stage_label || '—')}</dd><dt>Assigned to</dt><dd>${esc(c.assignee || 'Not assigned')}</dd><dt>Workstation</dt><dd>${esc(c.workstation || '—')}</dd>
        <dt>Planned</dt><dd>${fmtD(c.planned_start)} – ${fmtD(c.planned_end)}${c.overdue ? ` ${pill('Overdue', 'red')}` : ''}</dd><dt>Actual start</dt><dd>${fmtMs(c.actual_start)}</dd><dt>Hours worked</dt><dd>${n(c.worked_hours)}${c.est_hours ? ` of ${n(c.est_hours)} estimated` : ''}${c.running ? ` ${pill('Clock running', 'teal')}` : ''}</dd>
        <dt>Verified by</dt><dd>${esc(c.verified_by || '—')}</dd>${c.pause_reason ? `<dt>Paused because</dt><dd>${esc(c.pause_reason)}</dd>` : ''}${c.issue_id ? `<dt>Linked issue</dt><dd>PI-${n(c.issue_id)}</dd>` : ''}<dt>Instructions</dt><dd>${esc(c.notes || '—')}</dd></dl>
      <div class="prod-bar">${CARD_ACTS.filter(([a]) => d.actions[a]).map(([a, l]) => (a === 'verify' ? btn('data-ca="verify"', l, 'btn-primary') + btn('data-ca="return"', 'Send back for rework') : btn(`data-ca="${a}"`, l, ['start', 'resume', 'submit', 'accept'].includes(a) ? 'btn-primary' : ''))).join('') || '<span class="prod-mute">No action is open for you on this job card.</span>'}</div></section>
      <section class="card tp-box"><h3>History</h3>${d.history.length ? `<ul class="tp-kv">${d.history.map((h) => `<li><span>${esc(h.action.replace('production_job_card_', '').replace(/_/g, ' '))} ${h.details.from ? `<small>${esc(h.details.from)} → ${esc(h.details.to)}</small>` : ''}${h.details.reason ? `<br><small>${esc(h.details.reason)}</small>` : ''}</span><small>${esc(h.by || '')} · ${fmtMs(h.at)}</small></li>`).join('')}</ul>` : empty('No history yet.')}</section>`;
    wire(box, '[data-ca]', async (b) => {
      const a = b.dataset.ca; const def = CARD_ACTS.find((x) => x[0] === a);
      let body = { action: a };
      if (a === 'progress') { const v = await ask('Update progress', [{ name: 'progress', label: 'Progress % (0–99; at 100% submit for verification)', type: 'number', required: true, value: c.progress }], 'Save'); if (!v) return; body.progress = Number(v.progress); }
      else if (a === 'return') { const v = await reasonAsk('Send back for rework', 'What must be corrected (at least 5 characters)', 'Send back'); if (!v) return; body = { action: 'verify', decision: 'reject', reason: v.reason }; }
      else if (def && def[2]) { const v = await reasonAsk(def[1], 'Reason (at least 5 characters)', def[1]); if (!v) return; body.reason = v.reason; }
      act(() => call('POST', `${B}/cards/${c.id}/action`, body), 'Job card updated', () => P.render());
    });
    wireRefs(P, box);
  }

  /* ================================================================== MATERIAL REQUESTS (shared with Purchase / Stores) */
  const MR_TABS = { open: 'Open', awaiting_review: 'Waiting for Stores', purchase_required: 'Purchase required', partially_issued: 'Partially issued', issued: 'Issued', completed: 'Completed', rejected: 'Rejected', all: 'All' };
  async function paneMaterials(P, box) {
    const f = F(P); const tab = f.tab || 'open';
    const [d, sh] = await Promise.all([api(`/material-requests?${qs({ status: tab, department: 'production', order_id: f.order, priority: f.priority, from: f.from, to: f.to })}`), api(`${B}/reports?kind=material_shortage`)]);
    const c = d.counts || {};
    const size = 15; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(d.items.length / size)));
    box.innerHTML = `${cards([['open', 'Open requests', (c.submitted || 0) + (c.under_review || 0) + (c.available || 0) + (c.partially_issued || 0) + (c.purchase_required || 0)], ['awaiting_review', 'Waiting for Stores', (c.submitted || 0) + (c.under_review || 0)], ['purchase_required', 'Purchase required', c.purchase_required || 0], ['issued', 'Issued', c.issued || 0], ['shortage', 'BOM lines short', sh.total]].map(([k, l, v]) => ({ key: k, label: l, value: v })))}
      ${tabs(MR_TABS, null, tab, 'mtab')}${fbar(P, [field('Order', `<input name="order" value="${esc(f.order || '')}" placeholder="ORD-…">`), field('Priority', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], f.priority, 'All priorities')}</select>`), ...dField(P)])}
      <p class="prod-mute prd-note">The same Material Request records as the Purchase / Stores panel. Raise them from an order's BOM (only the shortage is requested; a line already on a request is not requested again). Stores decides, issues and buys; Production never changes stock.</p>
      <section class="card tp-box">${d.items.length ? table(['Request', 'Order', 'Lines', 'Requested', 'Approved', 'Issued', 'Pending', 'Required by', 'Priority', 'Status'], d.items.slice((pg - 1) * size, pg * size).map((m) => { const sum = (k) => m.lines.reduce((a, l) => a + (Number(l[k]) || 0), 0); return `<tr><td>${link(`data-mr="${esc(m.id)}"`, m.id)}<br><small>${fmtD(m.requested_at)} · ${esc(m.requested_by_name || '')}</small></td><td>${m.order_id ? link(`data-order="${esc(m.order_id)}" data-otab="bom"`, m.order_id) : '—'}<br><small>${esc(m.customer || '')}</small></td><td>${n(m.line_count)}</td><td>${n(sum('qty_requested'))}</td><td>${n(sum('qty_approved'))}</td><td>${n(sum('qty_issued'))}</td><td>${n(sum('qty_pending'))}</td><td>${fmtD(m.required_by)}${m.overdue ? ` ${pill('Overdue', 'red')}` : ''}</td><td>${priPill(m.priority)}</td><td>${stPill(m.status_label)}</td></tr>`; })) : empty('No material requests here.')}${pager({ total: d.items.length, page: pg, size })}</section>
      <section class="card tp-box"><h3>BOM shortages (not yet covered)</h3>${sh.rows.length ? table(sh.columns.map(esc), sh.rows.slice(0, 20).map((r) => `<tr>${r.map((x, i) => `<td>${i === 0 ? link(`data-order="${esc(x)}" data-otab="bom"`, x) : esc(x)}</td>`).join('')}</tr>`)) : empty('No BOM line is short.')}</section>`;
    wire(box, '[data-mtab]', (b) => setTab(P, 'tab', b.dataset.mtab));
    wire(box, '[data-card]', (b) => { if (b.dataset.card === 'shortage') { P.st.fs.reports = { kind: 'material_shortage' }; P.open('reports'); } else setTab(P, 'tab', b.dataset.card); });
    bindF(P, box); wireRefs(P, box);
  }
  async function paneMr(P, box) {
    const m = await api(`/material-requests/${encodeURIComponent(P.st.params.id)}`); const can = m.can || {};
    box.innerHTML = `<div class="prod-bar">${back('Back')}${m.order_id ? link(`data-order="${esc(m.order_id)}" data-otab="bom"`, `Open order ${m.order_id}`) : ''}</div>
      <section class="card tp-box prd-headbox"><div class="prd-headrow"><div><h2>${esc(m.id)} ${stPill(m.status_label)}</h2><p class="prod-mute">${esc(m.department_label)} · ${esc(m.customer || '')} · raised by ${esc(m.requested_by_name || '')} on ${fmtD(m.requested_at)}${m.required_by ? ` · needed by ${fmtD(m.required_by)}` : ''}</p></div><div class="prd-headstat">${priPill(m.priority)}</div></div>
      ${m.reason ? `<p><small>${esc(m.reason)}</small></p>` : ''}${m.rejected_reason ? `<p class="prd-red"><small>Rejected: ${esc(m.rejected_reason)}</small></p>` : ''}
      ${table(['Material', 'Unit', 'Requested', 'Approved', 'Issued', 'Returned', 'Pending', 'Status', 'Stores note', ''], m.lines.map((l) => `<tr><td>${esc(l.description)}<br><small>${esc(l.item_code || '')}</small></td><td>${esc(l.unit || '')}</td><td>${n(l.qty_requested)}${l.qty_original !== l.qty_requested ? `<br><small>was ${n(l.qty_original)}</small>` : ''}</td><td>${n(l.qty_approved)}</td><td>${n(l.qty_issued)}</td><td>${n(l.qty_returned)}</td><td>${n(l.qty_pending)}</td><td>${esc(l.status_label)}${l.pr_id ? `<br><small>${esc(l.pr_id)}</small>` : ''}</td><td><small>${esc(l.decision_note || '')}</small></td>
        <td>${can.adjust && !['issued', 'rejected'].includes(l.status) ? btn(`data-adj="${l.id}"`, 'Change quantity / substitute') : ''}</td></tr>`))}
      <div class="prod-bar">${can.complete ? btn('data-mrdone', 'Confirm received and close', 'btn-primary') : ''}${can.return && (m.issues || []).length ? btn('data-mrret', 'Return unused material') : ''}</div>
      <p class="prod-mute">Quantity changes and substitutes go to a Stores approver. Returned material is inspected by Stores before it goes back into stock.</p></section>
      <section class="card tp-box"><h3>Issues from Stores</h3>${(m.issues || []).length ? table(['Issue', 'Material', 'Quantity', 'Received by', 'When', 'By'], m.issues.map((i) => `<tr><td>${esc(i.id)}</td><td>${esc((m.lines.find((l) => l.id === i.line_id) || {}).description || '')}</td><td>${n(i.qty)}</td><td>${esc(i.received_by || '')}</td><td>${fmtMs(i.issued_at || i.created_at)}</td><td>${esc(i.issued_by_name || '')}</td></tr>`)) : empty('Nothing issued yet.')}</section>
      <section class="card tp-box"><h3>Returns</h3>${(m.returns || []).length ? table(['Return', 'Quantity', 'Condition', 'Inspection', 'By'], m.returns.map((r) => `<tr><td>${esc(r.id)}</td><td>${n(r.qty)}</td><td>${esc(r.condition)}</td><td>${esc(r.inspection)}</td><td>${esc(r.returned_by_name || '')}</td></tr>`)) : empty('No returns.')}</section>`;
    wire(box, '[data-adj]', async (b) => { const l = m.lines.find((x) => String(x.id) === b.dataset.adj); const v = await ask(`Change · ${l.description}`, [{ name: 'new_qty', label: 'New quantity', type: 'number', required: true, value: l.qty_requested }, { name: 'reason', label: 'Reason (for a substitute, name the substitute material here)', type: 'textarea', required: true, min: 5 }], 'Send to Stores'); if (v) act(() => call('POST', `/material-requests/${m.id}/adjustments`, { line_id: l.id, new_qty: Number(v.new_qty), reason: v.reason }), 'Change sent to Stores for approval', () => P.render()); });
    wire(box, '[data-mrdone]', async () => { const v = await ask('Confirm material received', [{ name: 'note', label: 'Note', type: 'textarea' }], 'Confirm and close'); if (v) act(() => call('POST', `/material-requests/${m.id}/complete`, v), 'Request closed', () => P.render()); });
    wire(box, '[data-mrret]', async () => { const v = await ask('Return unused material', [{ name: 'issue_id', label: 'From issue', type: 'select', required: true, options: m.issues.map((i) => [i.id, `${i.id} · ${(m.lines.find((l) => l.id === i.line_id) || {}).description || ''} · ${i.qty}`]) }, { name: 'qty', label: 'Quantity returned', type: 'number', required: true }, { name: 'condition', label: 'Condition', type: 'select', options: [['good', 'Good / unused'], ['damaged', 'Damaged'], ['defective', 'Defective']] }, { name: 'reason', label: 'Reason', type: 'textarea' }], 'Record return'); if (v) act(() => call('POST', `/material-requests/${m.id}/returns`, { ...v, qty: Number(v.qty) }), 'Return recorded; Stores will inspect it', () => P.render()); });
    wireRefs(P, box);
  }

  /* ================================================================== WORK ORDERS / PLANNING */
  const WO_TABS = { all: 'All', planned: 'Planned', in_progress: 'In progress', on_hold: 'On hold', overdue: 'Overdue', completed: 'Completed' };
  async function paneWork(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/work-orders?${qs({ tab, search: f.search, from: f.from, to: f.to, order: f.order, stage: f.stage, assignee: f.assignee, page: P.st.page })}`);
    const w = d.workload;
    box.innerHTML = `${cards(Object.keys(WO_TABS).filter((k) => k !== 'all').map((k) => ({ key: k, label: WO_TABS[k], value: d.counts[k] })))}
      ${tabs(WO_TABS, d.counts, tab, 'wtab')}<div class="prod-bar">${d.can_plan ? btn('data-plan', '+ Plan a stage', 'btn-primary') : ''}<span class="prod-mute">A work order is one planned stage of a production order. Moving planned dates needs a reason; an employee on approved leave cannot be booked.</span></div>
      ${fbar(P, [sField(P, 'Work order, order, customer, supervisor…'), field('Order', `<select name="order">${opt(d.options.orders.map((x) => [x.id, x.label]), f.order, 'All orders')}</select>`), field('Stage', `<select name="stage">${opt(d.options.stages.map((x) => [x.key, x.label]), f.stage, 'All stages')}</select>`), field('Responsible', `<select name="assignee">${opt(d.options.staff.map((x) => [x.id, x.name]), f.assignee, 'Everyone')}</select>`), ...dField(P)])}
      <section class="card tp-box">${d.rows.length ? table(['Work order', 'Order', 'Stage', 'Responsible', 'Planned', 'Est. / actual hours', 'Job cards', 'Depends on', 'Progress', 'Status', ''], d.rows.map((r) => `<tr><td>${esc(r.id)}${r.reschedules ? `<br><small>rescheduled ${n(r.reschedules)}×</small>` : ''}</td><td>${link(`data-order="${esc(r.order_id)}" data-otab="stages"`, r.order_id)}<br><small>${esc(r.customer)}</small></td><td>${esc(r.stage_label)}${r.parallel ? ' <small>(parallel)</small>' : ''}${r.materials ? `<br><small>Materials: ${esc(r.materials)}</small>` : ''}</td>
        <td>${esc(r.supervisor || '—')}</td><td><small>${fmtD(r.planned_start)} – ${fmtD(r.planned_end)}</small></td><td>${r.est_hours == null ? '—' : n(r.est_hours)} / ${n(r.actual_hours)}</td><td>${n(r.cards_done)}/${n(r.cards)}</td><td><small>${r.depends_on ? `${esc(r.depends_on.label)} ${r.depends_on.done ? '(done)' : '(open)'}` : '—'}</small></td>
        <td>${progBar(r.progress)}</td><td>${pill(r.status_label, { completed: 'green', overdue: 'red', on_hold: 'amber', in_progress: 'teal', planned: 'blue' }[r.status])}</td><td>${d.can_plan && r.status !== 'completed' ? btn(`data-wo="${esc(r.order_id)}|${esc(r.stage)}"`, 'Reschedule / assign') : ''}</td></tr>`)) : empty('No planned stages for these filters. Plan a stage or create job cards on an order.')}${pager(d)}</section>
      <div class="pur-grid2"><section class="card tp-box"><h3>Employee workload</h3>${w.employees.length ? table(['Employee', 'Open job cards', 'In progress', 'Late', 'Due in 7 days', 'Orders'], w.employees.map((e) => `<tr><td>${esc(e.name)}</td><td>${n(e.open)}</td><td>${n(e.in_progress)}</td><td>${e.late ? pill(n(e.late), 'red') : '0'}</td><td>${n(e.due_7d)}</td><td>${n(e.jobs)}</td></tr>`)) : empty('No open job cards are assigned.')}<p class="prod-mute">${n(w.unassigned)} open job card(s) not assigned · ${n(w.late)} late.</p></section>
        <section class="card tp-box"><h3>Conflicts and leave</h3>${w.conflicts.length ? `<ul class="tp-kv">${w.conflicts.map((c) => `<li class="prd-red"><small>${esc(c.employee)}: ${esc(c.a)} overlaps ${esc(c.b)} (${esc(c.orders.join(', '))})</small></li>`).join('')}</ul>` : '<p class="prod-mute">No overlapping job cards.</p>'}
          ${w.on_leave.length ? `<h4>Approved leave (next 7 days)</h4><ul class="tp-kv">${w.on_leave.map((l) => `<li><span>${esc(l.name)}</span><small>${esc(l.from)} – ${esc(l.to)}</small></li>`).join('')}</ul>` : '<p class="prod-mute">Nobody in the team has approved leave in the next 7 days.</p>'}</section></div>`;
    wire(box, '[data-wtab]', (b) => setTab(P, 'tab', b.dataset.wtab));
    wire(box, '[data-card]', (b) => setTab(P, 'tab', b.dataset.card));
    const plan = async (orderId, stage) => {
      const r = d.rows.find((x) => x.order_id === orderId && x.stage === stage) || {};
      const v = await ask(`Plan ${stage ? (r.stage_label || stage) : 'a stage'}${orderId ? ` · ${orderId}` : ''}`, [
        ...(orderId ? [] : [{ name: 'order', label: 'Production order', type: 'select', required: true, options: d.options.orders.map((x) => [x.id, x.label]) }, { name: 'stage', label: 'Stage', type: 'select', required: true, options: d.options.stages.map((x) => [x.key, x.label]) }]),
        { name: 'assignee_id', label: 'Responsible supervisor / employee', type: 'select', options: d.options.staff.map((x) => [x.id, x.name]), value: r.assignee_id }, { name: 'planned_start', label: 'Planned start', type: 'date', value: isoD(r.planned_start) }, { name: 'planned_end', label: 'Planned end', type: 'date', value: isoD(r.planned_end) },
        { name: 'est_hours', label: 'Estimated hours', type: 'number', value: r.est_hours }, { name: 'reason', label: 'Reason (required when moving planned dates)', type: 'textarea' }], 'Save plan');
      if (!v) return;
      const oid = orderId || v.order; const st = stage || v.stage; delete v.order; delete v.stage;
      Object.keys(v).forEach((k) => { if (v[k] === '' && k !== 'reason') delete v[k]; });
      act(() => call('PATCH', `${B}/orders/${encodeURIComponent(oid)}/work-orders/${encodeURIComponent(st)}`, v), 'Work order saved', () => P.render());
    };
    wire(box, '[data-plan]', () => plan(null, null));
    wire(box, '[data-wo]', (b) => { const [o, s] = b.dataset.wo.split('|'); plan(o, s); });
    bindF(P, box); wireRefs(P, box);
  }

  /* ================================================================== PRODUCTION STAGES (issues, rework) */
  const ST_TABS = { all: 'All', in_production: 'In production', on_hold: 'On hold', delayed: 'Delayed', completed: 'Completed', dispatch: 'Ready for dispatch' };
  async function paneStages(P, box) {
    const f = F(P); const tab = f.tab || 'all'; const itab = f.itab || 'open';
    const d = await api(`${B}/stages?${qs({ tab, itab, stage: f.stage, search: f.search, page: P.st.page })}`);
    box.innerHTML = `<section class="card tp-box"><h3>Stage flow <small class="prod-mute">orders at each stage · click to filter</small></h3><ol class="prd-flow prd-flow-sum">${d.flow.map((x) => `<li class="${f.stage === x.key ? 'on' : ''}" data-fstage="${esc(x.key)}" tabindex="0"><b>${esc(x.label)}</b><small>${n(x.count)} order(s)${x.parallel ? ' · parallel' : ''}${x.gate !== 'none' ? ` · ${esc(x.gate)} rule` : ''}</small></li>`).join('')}</ol></section>
      ${tabs(ST_TABS, d.counts, tab, 'sttab')}${fbar(P, [sField(P, 'Order, customer, stage…')])}
      <section class="card tp-box">${d.rows.length ? table(['Order', 'Customer', 'Machine', 'Current stage', 'Progress', 'Status', 'Target', 'Issues'], d.rows.map((r) => `<tr><td>${link(`data-order="${esc(r.id)}" data-otab="stages"`, r.id)}</td><td>${esc(r.customer)}</td><td>${esc(r.item || '')}</td><td>${esc(r.current_stage_label || '—')}</td><td>${progBar(r.progress_pct)}</td><td>${stPill(r.status_label)}</td><td>${fmtD(r.target_date)}${r.late ? ` ${pill('Late', 'red')}` : ''}</td><td>${r.open_issues ? link(`data-order="${esc(r.id)}" data-otab="issues"`, `${n(r.open_issues)} open`) : '0'}${r.blocking ? ` ${pill('Blocking', 'red')}` : ''}</td></tr>`)) : empty('No orders at this stage.')}${pager(d)}</section>
      <section class="card tp-box"><h3>Production issues and rework</h3>${tabs({ open: 'Open', blocking: 'Blocking', overdue: 'Overdue', closed: 'Resolved' }, d.issues.counts, itab, 'ittab')}${issueTable(d.issues.rows, d.can_edit, d.can_approve, true)}<p class="prod-mute">Report a new issue from the order (Issues tab) or from a job card (shortage / blocking problem). Failed inspections and their rework are on Quality Inspection.</p></section>`;
    wire(box, '[data-sttab]', (b) => setTab(P, 'tab', b.dataset.sttab));
    wire(box, '[data-ittab]', (b) => setTab(P, 'itab', b.dataset.ittab));
    box.querySelectorAll('[data-fstage]').forEach((li) => { li.onclick = () => { F(P).stage = F(P).stage === li.dataset.fstage ? '' : li.dataset.fstage; P.st.page = 1; P.render(); }; li.onkeydown = (e) => { if (e.key === 'Enter') li.onclick(); }; });
    bindIssues(P, box, d.staff); bindF(P, box); wireRefs(P, box);
  }

  /* ================================================================== QUALITY INSPECTION (machine testing) */
  async function paneQuality(P, box) {
    const f = F(P); const kind = f.kind === 'tests' ? 'tests' : 'inspections'; const tab = f.tab || 'all';
    const d = await api(`${B}/quality?${qs({ kind, tab, from: f.from, to: f.to, page: P.st.page })}`);
    const TABS = kind === 'tests' ? { all: 'All', waiting: 'Waiting for approval', approved: 'Approved', failed: 'Failed / not approved' } : { all: 'All', open: 'Open (needs reinspection)', passed: 'Passed', failed: 'Failed', rework: 'Rework' };
    box.innerHTML = `${cards([['total', 'Inspections'], ['passed', 'Passed'], ['pending', 'Waiting for QC'], ['failed', 'Failed'], ['rework', 'Rework'], ['tests_waiting', 'Tests to approve']].map(([k, l]) => ({ key: k, label: l, value: d.cards[k] })))}
      ${tabs({ inspections: 'Quality inspections', tests: 'Machine testing' }, null, kind, 'qkind')}
      <div class="prod-bar">${d.can_edit ? btn('data-qnew="insp"', '+ Record inspection', 'btn-primary') + btn('data-qnew="test"', '+ Record machine test') : ''}<span class="prod-mute">Separation of duties: the builder does not inspect; a tester does not approve their own test. Results are entered, never filled in for you.</span></div>
      ${tabs(TABS, d.counts, tab, 'qtab')}${fbar(P, dField(P))}
      <section class="card tp-box">${kind === 'tests' ? (d.rows.length ? table(['Test', 'Order', 'Machine', 'Type', 'Date', 'Tester', 'Result', 'Approval', 'Failed parameters', ''], d.rows.map((t) => `<tr><td>${esc(t.no)}</td><td>${link(`data-order="${esc(t.order_id)}" data-otab="quality"`, t.order_id)}<br><small>${esc(t.customer)}</small></td><td><small>${esc(t.machine || '')}${t.unit_no ? ` · No. ${n(t.unit_no)}` : ''}</small></td><td>${esc(t.type_label)}</td><td>${fmtD(t.date)}</td><td>${esc(t.tester || '')}</td>
          <td>${pill(t.result === 'pass' ? 'Passed' : 'Failed', t.result === 'pass' ? 'green' : 'red')}</td><td>${esc(t.status_label)}${t.decided_by ? `<br><small>${esc(t.decided_by)}</small>` : ''}</td><td><small>${t.parameters.filter((p) => p.result === 'fail').map((p) => esc(`${p.name}: ${p.actual}`)).join('<br>') || '—'}</small></td><td>${t.can_decide ? btn(`data-tdec="${esc(t.order_id)}|${t.id}|approve"`, 'Approve') + btn(`data-tdec="${esc(t.order_id)}|${t.id}|reject"`, 'Not approved') : ''}</td></tr>`)) : empty('No machine tests for these filters.'))
        : (d.rows.length ? table(['Inspection', 'Order', 'Machine', 'Type', 'Date', 'Inspector', 'Checks', 'Result', 'Defects / action'], d.rows.map((i) => `<tr><td>${esc(i.no)}${i.reinspection_of ? `<br><small>recheck of QI-${String(i.reinspection_of).padStart(4, '0')}</small>` : ''}</td><td>${link(`data-order="${esc(i.order_id)}" data-otab="quality"`, i.order_id)}<br><small>${esc(i.customer)}</small></td><td><small>${esc(i.machine || '')}${i.unit_no ? ` · No. ${n(i.unit_no)}` : ''}</small></td><td>${esc(i.type_label)}</td><td>${fmtD(i.date)}</td><td>${esc(i.inspector || '')}</td>
          <td>${n(i.items - i.failed)}/${n(i.items)} passed</td><td>${pill((RES[i.result] || [i.result])[0], (RES[i.result] || [0, 'slate'])[1])}${i.superseded ? ' <small>(rechecked)</small>' : ''}</td><td><small>${esc(i.defects || '')}${i.corrective_action ? `<br>Action: ${esc(i.corrective_action)}` : ''}</small></td></tr>`)) : empty('No inspections for these filters.'))}${pager(d)}</section>
      <div class="pur-grid2"><section class="card tp-box"><h3>Waiting for quality inspection</h3>${d.pending.length ? `<ul class="tp-kv">${d.pending.map((r) => `<li>${link(`data-order="${esc(r.order_id)}" data-otab="quality"`, r.order_id)} <small>${esc(r.customer)} · ${esc(r.stage || '')}</small></li>`).join('')}</ul>` : empty('No order is waiting for inspection.')}</section>
        <section class="card tp-box"><h3>Waiting for machine testing</h3>${d.pending_tests.length ? `<ul class="tp-kv">${d.pending_tests.map((r) => `<li>${link(`data-order="${esc(r.order_id)}" data-otab="quality"`, r.order_id)} <small>${esc(r.customer)}</small></li>`).join('')}</ul>` : empty('No order is waiting for a machine test.')}</section></div>`;
    wire(box, '[data-qkind]', (b) => { F(P).kind = b.dataset.qkind; F(P).tab = 'all'; P.st.page = 1; P.render(); });
    wire(box, '[data-qtab]', (b) => setTab(P, 'tab', b.dataset.qtab));
    wire(box, '[data-card]', (b) => { const k = b.dataset.card; if (k === 'tests_waiting') { F(P).kind = 'tests'; F(P).tab = 'waiting'; } else { F(P).kind = 'inspections'; F(P).tab = { total: 'all', passed: 'passed', failed: 'failed', rework: 'rework', pending: 'open' }[k]; } P.st.page = 1; P.render(); });
    wire(box, '[data-tdec]', (b) => { const [o, tid, dec] = b.dataset.tdec.split('|'); testDecision(P, o, tid, dec); });
    wire(box, '[data-qnew]', async (b) => {
      const pick = await ask(b.dataset.qnew === 'insp' ? 'Record inspection' : 'Record machine test', [{ name: 'order', label: 'Production order', type: 'select', required: true, options: d.orders.map((x) => [x.id, x.label]) }], 'Next'); if (!pick) return;
      const od = await act(() => api(`${B}/orders/${encodeURIComponent(pick.order)}`)); if (!od) return;
      if (await (b.dataset.qnew === 'insp' ? inspectionForm(P, od) : testForm(P, od))) P.render();
    });
    bindF(P, box); wireRefs(P, box);
  }

  /* ================================================================== DISPATCH READINESS (installation handover) */
  const DS_TABS = { all: 'All completed', pending: 'Pending checks', clearance: 'Clearance / approval', ready: 'Ready for dispatch', dispatched: 'Dispatched / delivered', in_production: 'Still in production' };
  async function paneDispatch(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/dispatch?${qs({ tab, search: f.search, from: f.from, to: f.to, page: P.st.page })}`);
    box.innerHTML = `${cards([['completed', 'Production complete'], ['pending', 'Pending checks'], ['hold', 'Clearance / approval'], ['ready', 'Ready for dispatch'], ['dispatched', 'Dispatched']].map(([k, l]) => ({ key: k, label: l, value: d.cards[k] })))}
      ${tabs(DS_TABS, d.counts, tab, 'dtab')}${fbar(P, [sField(P, 'Order, customer, machine…'), ...dField(P)])}
      <p class="prod-mute prd-note">States: Production complete → Technically ready → ${d.rules.require_dispatch_clearance ? 'Awaiting commercial clearance (Accounts) → ' : ''}${d.rules.require_dispatch_approval ? 'Awaiting dispatch approval → ' : ''}Ready for dispatch → Dispatched → Delivered. Production never verifies payment.</p>
      <section class="card tp-box">${d.rows.length ? table(['Order', 'Customer', 'Machine', 'Machines done', 'Readiness', 'State', 'Pending conditions', 'Target'], d.rows.map((r) => `<tr><td>${link(`data-order="${esc(r.order_id)}" data-otab="dispatch"`, r.order_id)}</td><td>${esc(r.customer)}</td><td>${esc(r.machine || '')}</td><td>${esc(r.units)}</td><td>${progBar(r.readiness_pct)}</td>
        <td>${pill(r.state_label, { ready: 'green', dispatched: 'teal', delivered: 'green', commercial_hold: 'red', in_production: 'blue' }[r.state] || 'amber')}</td><td><small>${r.pending.map(esc).join('<br>') || '—'}</small></td><td>${fmtD(r.target_date)}</td></tr>`)) : empty('No orders for these filters.')}${pager(d)}</section>`;
    wire(box, '[data-dtab]', (b) => setTab(P, 'tab', b.dataset.dtab));
    wire(box, '[data-card]', (b) => setTab(P, 'tab', { completed: 'all', pending: 'pending', hold: 'clearance', ready: 'ready', dispatched: 'dispatched' }[b.dataset.card]));
    bindF(P, box); wireRefs(P, box);
  }

  /* ================================================================== REPORTS */
  async function paneReports(P, box) {
    const f = F(P); const kind = f.kind || 'orders';
    const q = { kind, from: f.from, to: f.to, category: f.category, pm: f.pm, status: f.status, priority: f.priority, location: f.location, stage: f.stage, employee: f.employee };
    const d = await api(`${B}/reports?${qs(q)}`);
    const rows = d.rows || []; const size = 25; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    box.innerHTML = `<div class="prd-rep"><nav class="card tp-box prd-replist" aria-label="Available reports"><h3>Reports (${n(Object.keys(d.kinds).length)})</h3><ul>${Object.entries(d.kinds).map(([k, l]) => `<li><button type="button" class="pp-link${k === kind ? ' on' : ''}" data-rk="${esc(k)}">${esc(l)}</button></li>`).join('')}</ul></nav>
      <div>${fbar(P, [...dField(P), ...oFields(P, d.options), field('Stage', `<select name="stage">${opt(d.stages.map((x) => [x.key, x.label]), f.stage, 'All stages')}</select>`), field('Employee', `<select name="employee">${opt(d.staff.map((x) => [x.id, x.name]), f.employee, 'Everyone')}</select>`)])}
      <div class="prod-bar">${d.can_export ? `<a class="btn btn-ghost btn-sm" href="/api${B}/reports/export?${qs(q)}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Downloads need the Export right.</span>'}<span class="prod-mute">Every download is logged. Figures come from the records shown in the panel; no prices or payments.</span></div>
      <section class="card tp-box"><h3>${esc(d.title)} · ${n(d.total)} rows</h3>${rows.length ? table(d.columns.map(esc), rows.slice((pg - 1) * size, pg * size).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)) : empty('No rows for this report and these filters.')}${pager({ total: rows.length, page: pg, size })}</section></div></div>`;
    wire(box, '[data-rk]', (b) => { F(P).kind = b.dataset.rk; P.st.page = 1; P.render(); });
    bindF(P, box);
  }

  /* ================================================================== NOTIFICATIONS */
  const N_TABS = { all: 'All', unread: 'Unread', action: 'Action required', approvals: 'Approvals', reminders: 'Reminders', updates: 'Updates' };
  async function paneNotes(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/notifications?${qs({ tab, search: f.search, page: P.st.page })}`);
    box.innerHTML = `${tabs(N_TABS, d.counts, tab, 'ntab')}<div class="prod-bar">${d.counts.unread ? btn('data-nall', 'Mark all as read') : ''}<span class="prod-mute">In-CRM notices only: nothing is sent by e-mail, WhatsApp or SMS from here. Reminders stop when the work is done.</span></div>${fbar(P, [sField(P, 'Title or message…')])}
      ${d.rows.length ? `<ul class="tp-notes">${d.rows.map((x) => `<li class="${x.read ? '' : 'tp-unread'}"><b>${esc(x.title)}</b> ${x.category === 'action' && !x.read ? pill('Action required', 'amber') : ''} ${pill(N_TABS[x.category] || x.category, 'slate')}<br><small>${esc(x.message || '')}</small> <small class="prod-mute">· ${fmtMs(x.at)}</small>
        ${x.link && (x.link.order || x.link.section) ? btn(`data-nopen="${x.id}"`, 'Open') : ''}${x.read ? '' : btn(`data-nread="${x.id}"`, 'Mark read')}</li>`).join('')}</ul>${pager(d)}` : empty('No notifications here.')}`;
    wire(box, '[data-ntab]', (b) => setTab(P, 'tab', b.dataset.ntab));
    wire(box, '[data-nread]', (b) => act(() => call('POST', `${B}/notifications/read`, { id: Number(b.dataset.nread) }), null, () => P.render()));
    wire(box, '[data-nall]', () => act(() => call('POST', `${B}/notifications/read`, { all: true }), 'Marked as read', () => P.render()));
    wire(box, '[data-nopen]', (b) => {
      const x = d.rows.find((r) => String(r.id) === b.dataset.nopen); if (!x) return;
      if (!x.read) call('POST', `${B}/notifications/read`, { id: x.id }).catch(() => {});
      const tabFor = { jobcards: 'cards', quality: 'quality', materials: 'bom', dispatch: 'dispatch', stages: 'stages' };
      if (x.link.order) openOrder(P, x.link.order, tabFor[x.link.section] || 'overview'); else P.open(x.link.section || 'orders');
    });
    bindF(P, box);
  }

  /* ================================================================== PANEL */
  const REC = { order: 'orders', card: 'jobcards', mr: 'materials' };
  const PRD = makePanel({
    key: 'prd', view: 'prdpanel', rootId: 'tpPrd', tiers: ['production'], title: 'Production',
    sub: () => { const u = me() || {}; return `${u.name || ''} · production orders, job cards, materials, planning, stages, quality and dispatch readiness · prices and payments are not shown here`; },
    sections: [['dashboard', 'Dashboard'], ['orders', 'Production Orders'], ['jobcards', 'Job Cards'], ['materials', 'Material Requests'], ['workorders', 'Work Orders / Planning'], ['stages', 'Production Stages'], ['quality', 'Quality Inspection'], ['dispatch', 'Dispatch Readiness'], ['reports', 'Reports'], ['notifications', 'Notifications']],
    hidden: ['order', 'card', 'mr'], highlight: {},
    panes: { dashboard: paneDashboard, orders: paneOrders, order: paneOrder, jobcards: paneCards, card: paneCard, materials: paneMaterials, mr: paneMr, workorders: paneWork, stages: paneStages, quality: paneQuality, dispatch: paneDispatch, reports: paneReports, notifications: paneNotes },
    external: {},
  });
  // A record (order, job card, material request) is highlighted under the section it was opened from.
  PRD.current = () => (REC[PRD.st.section] ? (REC[PRD.st.params.from] || (PRD.st.params.from && !REC[PRD.st.params.from] ? PRD.st.params.from : REC[PRD.st.section])) : PRD.st.section);
  window.tpPanel.prd.current = PRD.current;
  window.tpPanel.prd.open = (section, params) => { if (!params && PRD.st.fs) delete PRD.st.fs[section || 'dashboard']; PRD.open(section, params); };
  window.prdPanelOpenOrder = (id, tab) => { PRD.st.otab = tab || 'overview'; PRD.open('order', { id, from: 'orders' }); };

  /* ---------- start: watch the view, land on the dashboard, /production address ---------- */
  function init() {
    PRD.watch();
    let tries = 0; let touched = false;
    const settle = (k, from) => { if (touched) return; const a = document.querySelector('.view.active'); if (!a || from.includes(a.id)) PRD.open('dashboard'); if (k < 8) setTimeout(() => settle(k + 1, from), 750); };
    const land = () => {
      const path = (location.pathname || '/').replace(/\/+$/, '').toLowerCase();
      const asked = path === '/production';
      // Not signed in yet: keep waiting; the address is honoured after sign-in.
      const u = me(); if (!u) { if (++tries < (asked ? 2400 : 60)) setTimeout(land, 250); return; }
      if (asked) {
        // The address names the Production panel: Production staff (and the Super Admin) get it; everyone else stays in
        // their own panel and is told why. The server refuses the panel's data to other roles either way.
        // The address stays /production: it is the Production team's own sign-in address (config/panels.js, panel-entry.js).
        if (PRD.allowed()) { land.done = true; settle(0, ['view-production', 'view-dashboard', 'view-saconsole', 'view-admintower']); return; }
        say('The Production panel is only for the Production team. You are in your own panel.', true);
        return;
      }
      if (u.tier === 'production' && !land.done) { land.done = true; settle(0, ['view-production', 'view-dashboard']); }
    };
    document.addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });
    document.addEventListener('keydown', () => { touched = true; }, { capture: true, once: true });
    setTimeout(land, 450);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
