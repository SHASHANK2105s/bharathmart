/* Accounts / Finance panel (spec 2.14, 4 Dec 2026). Its own screen ('finance' view): first in the Accounts menu and under
 * More modules for the Super Admin. Data: /api/finance/*. The older Payments (accounts) screen stays as it was, except
 * that a direct supplier payment there now asks for a payment request here.
 * Every button maps to a real API call; the server checks the finance right, data scope and approval authority.
 * Uses api(), toast() from app.js. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const fmtDay = (ms) => (ms ? new Date(Number(ms) || String(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const inr = (n) => (n == null || n === '' ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`);
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const opt = (items, cur, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ''}${items.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'blue'}">${esc(t)}</span>`;
  const empty = (t) => `<div class="prod-empty">${esc(t)}</div>`;
  const say = (t, tone) => { if (typeof toast === 'function') toast(t, tone === 'bad' ? 'error' : 'ok'); };
  const errText = (e) => (e && e.message) || 'Something went wrong';
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const btn = (act, id, label, tone) => `<button type="button" class="btn btn-${tone || 'ghost'} btn-sm" data-act="${act}" data-id="${esc(id)}">${esc(label)}</button>`;
  const TONE = { paid: 'green', verified: 'green', approved: 'green', reconciled: 'green', matched: 'teal', suggested: 'teal', received: 'green', part_paid: 'amber', partly_verified: 'amber', pending: 'amber', prepared: 'amber', unpaid: 'slate', overdue: 'red', mismatch: 'red', rejected: 'red', duplicate: 'red', review: 'amber', clarification: 'amber', unmatched: 'slate', cancelled: 'slate', ignored: 'slate', escalated: 'amber' };
  const stp = (s) => pill(String(s || '—').replace(/_/g, ' '), TONE[s] || 'blue');

  // 12 Dec 2026 (Accounts brief §5): the brief's section names and order. The Accounts team sees them as the sidebar
  // (window.tpPanel.acc, sh-nav-ui ACC_MENU) with no strip; the Super Admin keeps the strip.
  const TABS = [['dashboard', 'Dashboard', null], ['invoices', 'Customer Invoices', 'view_invoices'], ['receipts', 'Customer Payments', ['record_receipts', 'verify_payments', 'view_invoices']],
    ['receivables', 'Outstanding (Customers)', 'view_invoices'], ['bills', 'Supplier Invoices', ['prepare_supplier_payments', 'approve_supplier_payments']], ['payments', 'Supplier Payments', ['prepare_supplier_payments', 'approve_supplier_payments', 'execute_payments']],
    ['expenses', 'Expenses', 'manage_expenses'], ['advances', 'Advances', ['record_receipts', 'view_invoices', 'manage_expenses', 'prepare_supplier_payments']], ['adjustments', 'Credit Notes & Refunds', null], ['gst', 'GST & Tax', 'view_reports'],
    ['bank', 'Bank & Reconciliation', ['verify_payments', 'view_bank']], ['approvals', 'Approvals', null], ['reports', 'Reports', 'view_reports'], ['notifications', 'Notifications', null], ['settings', 'Settings', null]];
  // Sidebar section key (sh-nav-ui 'acc>key') -> pane.
  const SECTIONS = [['dashboard', 'dashboard'], ['invoices', 'invoices'], ['payments', 'receipts'], ['outstanding', 'receivables'], ['sinvoices', 'bills'], ['spayments', 'payments'], ['expenses', 'expenses'],
    ['advances', 'advances'], ['notes', 'adjustments'], ['gst', 'gst'], ['bank', 'bank'], ['approvals', 'approvals'], ['reports', 'reports'], ['notifications', 'notifications']];
  const secOf = (tab) => (SECTIONS.find(([, t]) => t === tab) || ['dashboard'])[0];
  const tabOf = (sec) => (SECTIONS.find(([k]) => k === sec) || [null, 'dashboard'])[1];
  const labelOf = (tab) => (TABS.find(([k]) => k === tab) || [null, 'Accounts'])[1];
  const sidebarMode = () => { const u = me(); return !!u && u.tier === 'accounts'; };
  // Summary cards per section (the dashboard draws its own): keys of /api/finance/dashboard cards.
  const SECTION_CARDS = { invoices: ['invoices_total', 'invoices_period', 'pending_customer', 'overdue_customer'], receipts: ['received_today', 'received_period', 'advances'],
    bills: ['supplier_invoices_pending', 'due_to_suppliers', 'supplier_payments_pending'], payments: ['supplier_payments_pending', 'due_to_suppliers'], expenses: ['expenses_pending'],
    adjustments: ['credit_notes_pending', 'refunds_pending'], gst: ['gst_liability'], bank: ['recon_pending'], reports: [], receivables: [], advances: [], approvals: [], notifications: [] };
  const NO_FILTERS = ['dashboard', 'notifications', 'approvals', 'gst', 'bank', 'advances'];
  const st = { p: {}, tab: 'dashboard', period: 'month', from: '', to: '', fy: '', f: { state: '', branch: '', customer: '', vendor: '', status: '' }, dash: null, sub: 'credit', report: 'sales_invoices', fyGst: '' };
  const can = (r) => !!st.dash && (r == null || (Array.isArray(r) ? r.some((x) => st.dash.rights.includes(x)) : st.dash.rights.includes(r)));
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', fy: st.period === 'fy' ? st.fy : '', ...st.f });

  /* ---------------- dialog: ask(title, fields) -> values or null */
  function ask(title, fields, intro) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog'); d.className = 'fin-dialog'; d.setAttribute('aria-label', title);
      d.innerHTML = `<form method="dialog" class="prod-form"><h3 class="prod-h3">${esc(title)}</h3>${intro ? `<p class="prod-mute">${intro}</p>` : ''}
        ${fields.map((f) => field(esc(f.label) + (f.required ? ' *' : ''), f.type === 'select' ? `<select name="${f.name}" ${f.required ? 'required' : ''}>${opt(f.options || [], f.value, f.blank)}</select>`
          : f.type === 'textarea' ? `<textarea name="${f.name}" rows="${f.rows || 3}" ${f.required ? 'required' : ''} maxlength="${f.max || 500}">${esc(f.value || '')}</textarea>`
            : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value == null ? '' : f.value)}" ${f.required ? 'required' : ''} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} maxlength="${f.max || 200}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>`)).join('')}
        <div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">Save</button><button value="cancel" formnovalidate class="btn btn-ghost btn-sm">Cancel</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => { const ok = d.returnValue === 'ok'; const out = {}; if (ok) new FormData(d.querySelector('form')).forEach((v, k) => { out[k] = String(v).trim(); }); d.remove(); resolve(ok ? out : null); });
      d.showModal(); const first = d.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  const post = async (url, body, okMsg) => { try { const r = await api(url, { method: 'POST', body }); say(typeof okMsg === 'function' ? okMsg(r) : okMsg); await refreshDash(); loadPane({ quiet: true }); return r; } catch (e) { say(errText(e), 'bad'); return null; } };
  const put = async (url, body, okMsg) => { try { const r = await api(url, { method: 'PUT', body }); say(okMsg); await refreshDash(); loadPane({ quiet: true }); return r; } catch (e) { say(errText(e), 'bad'); return null; } };
  const decidedMsg = (r) => (r && r.result === 'escalated' ? 'Above your limit: escalated to the next approver' : 'Decision recorded');
  async function decide(url, extra) {
    const v = await ask('Approve or reject', [{ name: 'decision', label: 'Decision', type: 'select', options: [['approve', 'Approve'], ['reject', 'Reject']], required: true }, { name: 'note', label: 'Comment / reason (required to reject)', type: 'textarea' }, ...(extra || [])]);
    if (v) await post(url, v, decidedMsg);
  }
  async function upload(entity, id) {
    const d = document.createElement('dialog'); d.className = 'fin-dialog';
    d.innerHTML = `<form class="prod-form" method="dialog"><h3 class="prod-h3">Supporting document</h3><div id="finDocs" class="prod-mute">Loading…</div><input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf"><div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">Upload</button><button value="cancel" formnovalidate class="btn btn-ghost btn-sm">Close</button></div></form>`;
    document.body.appendChild(d); d.showModal();
    const list = async () => { try { const docs = await api(`/finance/documents/${entity}/${encodeURIComponent(id)}`); d.querySelector('#finDocs').innerHTML = docs.length ? `<ul class="svm-list">${docs.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.original_name)}</a> <small>${esc(x.uploaded_by_name || '')} · ${fmtDay(x.uploaded_at)}</small></li>`).join('')}</ul>` : 'No documents yet.'; } catch (e) { d.querySelector('#finDocs').textContent = errText(e); } };
    list();
    d.querySelector('form').addEventListener('submit', async (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return; e.preventDefault();
      const f = d.querySelector('input[type=file]').files[0]; if (!f) { say('Choose a PDF or image', 'bad'); return; }
      const fd = new FormData(); fd.append('file', f);
      try { const r = await fetch(`/api/finance/documents/${entity}/${encodeURIComponent(id)}`, { method: 'POST', body: fd, credentials: 'same-origin' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed'); say('Uploaded'); d.querySelector('input[type=file]').value = ''; list(); } catch (err) { say(errText(err), 'bad'); }
    });
    d.addEventListener('close', () => d.remove());
  }

  /* ---------------- shell */
  function root() {
    const view = document.getElementById('view-finance'); if (!view) return null;
    let r = document.getElementById('finRoot');
    if (!r) { r = document.createElement('div'); r.id = 'finRoot'; r.className = 'prod-root svm-root fin-root tp-root'; view.appendChild(r); }
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head"><div><h1 id="finTitle">Accounts &amp; Finance</h1><p class="prod-sub" id="finSub">Invoices, receipts, receivables, supplier payments, GST and reconciliation.</p></div>
        <form class="prod-head-ctl prod-inline" id="finPeriod" aria-label="Period">
          ${field('Period', `<select id="finPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['90d', 'Last 90 days'], ['fy', 'Financial year'], ['custom', 'Custom range'], ['all', 'All time']], st.period)}</select>`)}
          <span id="finFyBox" hidden>${field('Year', '<select id="finFy"></select>')}</span>
          <span id="finCustom" hidden>${field('From', '<input type="date" id="finFrom">')}${field('To', '<input type="date" id="finTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
        </form></header>
      <form class="prod-fbar svm-filters" id="finFilters" aria-label="Filters"></form>
      <div class="prod-status prod-status-error" id="finErr" role="alert" hidden></div>
      <div class="prod-kpis pur-kpis-13 svm-kpis fin-kpis" id="finKpis" aria-label="Dashboard cards">${Array.from({ length: 16 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
      <div class="prod-tabs" role="tablist" aria-label="Finance sections" id="finTabs"></div>
      <section class="card prod-pane" id="finPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#finPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#finCustom').hidden = st.period !== 'custom'; r.querySelector('#finFyBox').hidden = st.period !== 'fy'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#finFy').onchange = (e) => { st.fy = e.target.value; refresh(); };
    r.querySelector('#finPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#finFrom').value; st.to = r.querySelector('#finTo').value; if (!st.from || !st.to) { showErr('Choose both dates.'); return; } refresh(); };
  }
  function showErr(t) { const b = document.getElementById('finErr'); if (!b) return; b.hidden = !t; b.textContent = t || ''; }
  async function refresh() {
    showErr('');
    try { st.dash = await api(`/finance/dashboard?${base()}`); renderHead(); renderTabs(); await loadPane(); navSync(); }
    catch (e) { showErr(errText(e)); document.getElementById('finKpis').innerHTML = ''; document.getElementById('finPane').innerHTML = empty('Could not load the Finance panel.'); }
  }
  async function refreshDash() { try { st.dash = await api(`/finance/dashboard?${base()}`); renderHead(); } catch (_) { /* keep */ } }
  function renderHead() {
    const d = st.dash; const o = d.options;
    const side = sidebarMode();
    document.getElementById('finTitle').textContent = side ? labelOf(st.tab) : `Accounts & Finance · ${d.who.name}`;
    document.getElementById('finSub').textContent = `FY ${d.fy}${d.scope ? ` · your scope: ${d.scope.join(', ')}` : ''} · ${d.pending_verification} payment(s) waiting for verification · ${d.approvals_waiting} approval(s) for you`;
    const fy = document.getElementById('finFy'); fy.innerHTML = opt(o.fys, st.fy || d.fy);
    const fl = document.getElementById('finFilters');
    fl.innerHTML = `${field('State', `<select name="state">${opt(o.states, st.f.state, 'All states')}</select>`)}${field('Branch', `<select name="branch">${opt(o.branches, st.f.branch, 'All branches')}</select>`)}
      ${field('Customer', `<input name="customer" value="${esc(st.f.customer)}" placeholder="Name">`)}${field('Vendor', `<input name="vendor" value="${esc(st.f.vendor)}" placeholder="Name" list="finVendors"><datalist id="finVendors">${o.vendors.map((v) => `<option value="${esc(v.name)}">`).join('')}</datalist>`)}
      ${field('Status', `<select name="status">${opt([['open', 'Open'], ['overdue', 'Overdue'], ['part_paid', 'Part paid'], ['paid', 'Paid'], ['pending', 'Pending'], ['verified', 'Verified'], ['approved', 'Approved'], ['rejected', 'Rejected']], st.f.status, 'Any status')}</select>`)}<button type="submit" class="btn btn-ghost btn-sm">Apply</button>`;
    fl.onsubmit = (e) => { e.preventDefault(); new FormData(fl).forEach((v, k) => { st.f[k] = String(v); }); refresh(); };
    fl.querySelectorAll('select').forEach((s) => { s.onchange = () => fl.requestSubmit(); });
    fl.hidden = side && NO_FILTERS.includes(st.tab);
    const shownCards = st.tab === 'dashboard' ? [] : side ? d.cards.filter((c) => (SECTION_CARDS[st.tab] || []).includes(c.key)) : d.cards;
    if (side && st.tab === 'receipts') shownCards.unshift({ key: 'verify_q', label: 'Waiting for verification', value: d.pending_verification, amount: null, tab: 'receipts', filter: {}, hint: 'Reported payments not yet checked by Accounts' });
    const kp = document.getElementById('finKpis'); kp.hidden = !shownCards.length;
    document.getElementById('finKpis').innerHTML = shownCards.map((c) => `<button type="button" class="prod-kpi" data-card="${c.key}" title="${esc(c.hint)}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${c.key === 'gst_liability' ? inr(c.amount) : Number(c.value).toLocaleString('en-IN')}</span><span class="prod-kpi-f">${c.amount != null && c.key !== 'gst_liability' ? `${inr(c.amount)} · ` : ''}${esc(c.hint)}</span></span></button>`).join('');
    document.querySelectorAll('#finKpis [data-card]').forEach((b) => { b.onclick = () => { const c = shownCards.find((x) => x.key === b.dataset.card); st.tab = c.tab; st.p = {}; if (c.filter.status !== undefined) st.f.status = c.filter.status; else st.f.status = ''; if (c.filter.period) { st.period = c.filter.period; document.getElementById('finPer').value = st.period; } if (c.filter.sub) st.sub = c.filter.sub; renderHead(); renderTabs(); loadPane(); navSync(); }; });
  }
  function renderTabs() {
    const t = document.getElementById('finTabs');
    t.hidden = sidebarMode(); if (t.hidden) { t.innerHTML = ''; return; }
    t.innerHTML = TABS.filter(([, , r]) => can(r)).map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.tab === k ? ' on' : ''}" aria-selected="${st.tab === k}" data-tab="${k}">${l}${k === 'approvals' && st.dash.approvals_waiting ? ` <span class="prod-pill prod-p-amber">${st.dash.approvals_waiting}</span>` : ''}</button>`).join('');
    t.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; st.p = {}; renderHead(); renderTabs(); loadPane(); }; });
  }
  const pane = () => document.getElementById('finPane');
  let seq = 0;
  async function loadPane(opts = {}) {
    const my = ++seq; const live = pane();
    if (!opts.quiet) live.innerHTML = '<div class="prod-empty">Loading…</div>';
    const box = document.createElement('div');
    try { await ({ dashboard: paneDashboard, invoices: paneInvoices, receipts: paneReceipts, advances: paneAdvances2, receivables: paneOutstanding, bills: paneBills, payments: panePayments, adjustments: paneAdjustments, expenses: paneExpenses, gst: paneGst, bank: paneBank, approvals: paneApprovals2, reports: paneReports, settings: paneSettings, notifications: paneNotifications }[st.tab] || paneDashboard)(box); }
    catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
    if (my === seq) { live.replaceChildren(...box.childNodes); wire(live); }
  }
  let handlers = {};
  function wire(p) { p.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => { const h = handlers[b.dataset.act]; if (h) h(b.dataset.id, b); }; }); }
  const navSync = () => { if (typeof window.shdNavSync === 'function') window.shdNavSync(); };
  // Section-inner tabs (pill style, three-panel.css): data-act="ptab" data-id="value", stored in st.p[key].
  const ptabs = (key, map, counts) => `<div class="tp-tabs" role="tablist">${Object.entries(map).map(([k, l]) => `<button type="button" role="tab" class="tp-tab${st.p[key] === k ? ' on' : ''}" aria-selected="${st.p[key] === k}" data-act="ptab" data-key="${key}" data-id="${esc(k)}">${esc(l)}${counts && counts[k] != null ? ` <b>${Number(counts[k]).toLocaleString('en-IN')}</b>` : ''}</button>`).join('')}</div>`;
  const ptabHandler = (id, b) => { st.p[b.dataset.key] = id; st.p.page = 1; loadPane(); };
  const goto = (sec, params) => { st.tab = tabOf(sec); st.p = { ...(params || {}) }; renderHead(); renderTabs(); loadPane(); navSync(); };
  const pager = (d) => { if (!d || d.total <= d.size) return d && d.total ? `<div class="tp-pager">${d.total} rows</div>` : ''; const pages = Math.ceil(d.total / d.size); return `<div class="tp-pager"><span>Page ${d.page} of ${pages} · ${d.total} rows</span><button type="button" class="btn btn-ghost btn-sm" data-act="pg" data-id="${d.page - 1}" ${d.page <= 1 ? 'disabled' : ''}>‹ Previous</button><button type="button" class="btn btn-ghost btn-sm" data-act="pg" data-id="${d.page + 1}" ${d.page >= pages ? 'disabled' : ''}>Next ›</button></div>`; };
  const pgHandler = (id) => { st.p.page = Number(id) || 1; loadPane(); };

  /* ---------------- dashboard */
  async function paneDashboard(p) {
    // 12 Dec 2026 (Accounts brief §8): one screen of the brief's figures. Invoiced, verified, outstanding and cash
    // movement are kept apart; cash movement is "CRM recorded", never a bank balance.
    const d = await api(`/finance/v2/dashboard?${qs({ period: st.period, state: st.f.state })}`);
    handlers = { card: (k) => { const c = d.cards.find((x) => x.key === k); if (c) goto(c.section, c.params); }, go: (id, b) => goto(id, b.dataset.p ? JSON.parse(b.dataset.p) : {}) };
    const val = (c) => (c.amount != null ? inr(c.amount) : Number(c.value || 0).toLocaleString('en-IN'));
    const cardsHtml = `<div class="tp-cards fin2-cards" role="list">${d.cards.map((c) => `<button type="button" role="listitem" class="tp-card" data-act="card" data-id="${esc(c.key)}" title="${esc(c.hint)}"><span class="tp-card-l">${esc(c.label)}</span><span class="tp-card-v">${val(c)}</span><span class="tp-card-h">${c.amount != null && c.value != null ? `${Number(c.value).toLocaleString('en-IN')} · ` : ''}${esc(c.hint)}</span></button>`).join('')}</div>`;
    const max = Math.max(1, ...d.series.map((x) => Math.max(x.received, x.paid)));
    const chart = d.series.length ? `<div class="tp-cols fin2-cols" role="img" aria-label="Verified receipts and supplier payments, last 7 days">${d.series.map((x) => `<div class="tp-col" title="${esc(x.day)}: received ${inr(x.received)}, paid ${inr(x.paid)}"><span class="tp-col-b" style="height:${(x.received / max) * 100}%"></span><span class="tp-col-b tp-col-b2" style="height:${(x.paid / max) * 100}%"></span><small>${esc(x.day.slice(5))}</small></div>`).join('')}</div><p class="tp-legend"><i class="tp-k1"></i>Received (verified)<i class="tp-k2"></i>Paid to suppliers</p>` : empty('No movement in the last 7 days.');
    const barList = (rows) => { const m = Math.max(1, ...rows.map((r) => r[1])); return `<ul class="tp-bars">${rows.map(([l, v, sub]) => `<li><span class="tp-bar-l" title="${esc(l)}">${esc(l)}</span><span class="tp-bar"><span style="width:${Math.max(2, (v / m) * 100)}%"></span></span><b>${sub != null ? esc(sub) : Number(v).toLocaleString('en-IN')}</b></li>`).join('')}</ul>`; };
    const inv = d.invoice_status ? barList([['Paid', d.invoice_status.paid], ['Part paid', d.invoice_status.part_paid], ['Not yet paid (not due)', d.invoice_status.outstanding], ['Overdue', d.invoice_status.overdue]]) : empty('Needs the View invoices right.');
    const age = d.ageing ? barList(d.buckets.map(([k, l]) => [l, d.ageing[k].amount, `${inr(d.ageing[k].amount)} (${d.ageing[k].count})`])) : empty('Needs the View invoices right.');
    const recent = d.recent.length ? table(['When', 'Type', 'Reference', 'Party', 'Amount', 'Status'], d.recent.map((r) => `<tr><td>${fmtDay(r.at)}</td><td>${esc(r.kind)}</td><td>${esc(r.ref || '')}</td><td>${esc(r.party || '')}</td><td>${inr(r.amount)}</td><td>${pill(r.status, r.status === 'Verified' || r.status === 'Paid' ? 'green' : 'amber')}</td></tr>`)) : empty('No transactions yet.');
    const actions = d.actions.length ? `<ul class="tp-kv">${d.actions.map((a) => `<li><span>${esc(a.label)}</span><button type="button" class="btn btn-ghost btn-sm" data-act="go" data-id="${esc(a.section)}" data-p="${esc(JSON.stringify(a.params || {}))}">${a.count} · Open</button></li>`).join('')}</ul>` : empty('Nothing waiting. All clear.');
    const R = d.rights || [];
    const quick = [['invoices', 'Generate invoice', 'create_invoices'], ['payments', 'Verify payments', 'verify_payments'], ['sinvoices', 'Record supplier invoice', 'prepare_supplier_payments'], ['bank', 'Import bank statement', 'verify_payments'], ['approvals', 'Dispatch clearance', null, { ctab: 'dispatch' }], ['reports', 'Reports', 'view_reports']]
      .filter(([, , r]) => !r || R.includes(r)).map(([sec, l, , prm]) => `<button type="button" class="btn btn-ghost btn-sm" data-act="go" data-id="${sec}" data-p="${esc(JSON.stringify(prm || {}))}">${esc(l)}</button>`).join('');
    p.innerHTML = `${cardsHtml}<div class="tp-grid">
      <div class="card tp-box"><h3>Receipts vs payments (last 7 days)</h3>${chart}</div>
      <div class="card tp-box"><h3>Customer invoice status</h3>${inv}</div>
      <div class="card tp-box"><h3>Receivables ageing</h3>${age}</div>
      <div class="card tp-box"><h3>Pending actions</h3>${actions}<h3 class="fin2-mt">Quick actions</h3><div class="prod-bar">${quick}</div></div>
      <div class="card tp-box tp-wide"><h3>Recent transactions</h3>${recent}</div></div>
      <p class="tp-note">${esc(d.cash_note)}</p>`;
  }

  /* ---------------- invoices */
  async function paneInvoices(p) {
    const r = await api(`/finance/invoices?${base()}`);
    handlers = {
      gen: async () => {
        if (!r.settings.complete) { say(`Complete the billing settings first (Payments screen > Billing settings): ${r.settings.missing.join(', ')}`, 'bad'); return; }
        const v = await ask('Generate invoice', [{ name: 'order_id', label: 'Confirmed order', type: 'select', required: true, options: r.billable.filter((b) => b.basis).map((b) => [b.order_id, `${b.order_id} · ${b.customer} · ${inr(b.basis.total)}`]), blank: 'Choose' },
          { name: 'hsn_sac', label: 'HSN / SAC', required: true, placeholder: '8422' }, { name: 'invoice_date', label: 'Invoice date', type: 'date', value: today() }, { name: 'due_date', label: `Due date (blank = ${r.credit_days} days)`, type: 'date' }],
        'Values come from the approved order (taxable value, GST rate). Specifications, discounts and terms cannot be changed here.');
        if (v) await post('/finance/invoices', v, 'Invoice generated');
      },
      due: async (id) => { const v = await ask('Due date', [{ name: 'due_date', label: 'Due date', type: 'date', required: true }]); if (v) await put(`/finance/invoices/${id}/due-date`, v, 'Due date saved'); },
      doc: (id) => upload('invoice', id),
    };
    p.innerHTML = `<div class="prod-bar"><span class="prod-mute">${r.totals.count} invoice(s) · ${inr(r.totals.total)} · outstanding ${inr(r.totals.outstanding)}</span>${r.can_create ? `<button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-act="gen">Generate invoice${r.billable.length ? ` (${r.billable.length} ready)` : ''}</button>` : ''}</div>
      ${r.invoices.length ? table(['Invoice', 'Order', 'Customer', 'Date / due', 'Description', 'Taxable', 'GST', 'Total', 'Received', 'Outstanding', 'Status', ''], r.invoices.map((i) => `<tr>
        <td><a class="pp-link" href="/api/accounts-panel/invoices/${i.id}/print" target="_blank" rel="noopener">${esc(i.invoice_no)}</a></td><td>${esc(i.order_id)}</td><td>${esc(i.customer)}<br><small class="prod-mute">${esc(i.customer_gstin || 'Unregistered')}</small></td>
        <td>${fmtDay(i.invoice_date)}<br><small class="prod-mute">due ${fmtDay(i.due_date)}</small></td><td><small>${esc(i.description)} × ${esc(i.quantity)}</small></td><td>${inr(i.taxable)}</td>
        <td><small>${i.igst ? `IGST ${inr(i.igst)}` : `CGST ${inr(i.cgst)}<br>SGST ${inr(i.sgst)}`}</small></td><td>${inr(i.total)}${i.credited ? `<br><small class="prod-mute">credit ${inr(i.credited)}</small>` : ''}</td><td>${inr(i.received)}${i.awaiting_verification ? `<br><small class="prod-mute">${inr(i.awaiting_verification)} to verify</small>` : ''}</td>
        <td><b>${inr(i.outstanding)}</b></td><td>${stp(i.status)}</td><td>${r.can_create && i.invoice_status === 'issued' ? btn('due', i.id, 'Due date') : ''}${btn('doc', i.id, 'Documents')}</td></tr>`)) : empty('No invoices for these filters.')}`;
  }

  /* ---------------- receipts */
  async function paneReceipts(p) {
    const r = await api(`/finance/receipts?${base()}`);
    handlers = {
      rec: async () => {
        if (!r.open_invoices.length) { say('No open invoices. Use Advances for a payment before invoicing.', 'bad'); return; }
        const v = await ask('Record customer receipt', [
          { name: 'amount', label: 'Amount received (₹)', type: 'number', step: '0.01', min: 0.01, required: true }, { name: 'payment_date', label: 'Payment date', type: 'date', value: today(), required: true },
          { name: 'payment_method', label: 'Method', type: 'select', options: r.methods, required: true }, { name: 'reference', label: 'UTR / cheque / transaction reference', placeholder: 'Required unless cash' },
          { name: 'allocations', label: 'Allocate to invoices: one per line as INVOICE-NO = amount', type: 'textarea', rows: 4, required: true, value: r.open_invoices.slice(0, 1).map((i) => `${i.invoice_no} = `).join('\n') },
          { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }],
        `Open: ${r.open_invoices.slice(0, 8).map((i) => `${esc(i.invoice_no)} (${esc(i.customer)}) ${inr(i.outstanding - i.awaiting_verification)}`).join(' · ')}. The balance changes only after a different person verifies the receipt.`);
        if (!v) return;
        const lines = []; let bad = '';
        v.allocations.split(/\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => { const [no, amt] = l.split('=').map((x) => x.trim()); const inv = r.open_invoices.find((i) => i.invoice_no.toLowerCase() === String(no).toLowerCase()); if (!inv) bad = `Invoice ${no} is not open`; else lines.push({ invoice_id: inv.id, amount: Number(amt) }); });
        if (bad) { say(bad, 'bad'); return; }
        await post('/finance/receipts', { kind: 'invoice', amount: Number(v.amount), payment_date: v.payment_date, payment_method: v.payment_method, reference: v.reference, notes: v.notes, lines, idempotency_key: `rcpt-${Date.now()}-${Math.random().toString(16).slice(2, 8)}` }, 'Receipt recorded; waiting for verification');
      },
      ver: async (id) => { const v = await ask('Verify receipt', [{ name: 'decision', label: 'Decision', type: 'select', options: [['verify', 'Verified against the bank'], ['reject', 'Reject']], required: true }, { name: 'note', label: 'Note (required to reject)', type: 'textarea' }]); if (v) await post(`/finance/receipts/${id}/verify`, v, 'Saved'); },
      over: async (id) => { const v = await ask('Verify payment', [{ name: 'decision', label: 'Decision', type: 'select', options: [['verify', 'Verified against the bank'], ['reject', 'Reject']], required: true }, { name: 'note', label: 'Note (required to reject)', type: 'textarea' }]); if (v) await post(`/finance/payment-reports/${id}/verify`, v, 'Saved'); },
      doc: (id) => upload('receipt', id),
    };
    p.innerHTML = `<div class="prod-bar">${r.can_record ? '<button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-act="rec">Record receipt</button>' : ''}<span class="prod-mute">Unverified receipts never change a balance.</span></div>
      <h3 class="prod-h3">Receipts recorded here</h3>${r.receipts.length ? table(['Receipt', 'Customer', 'Allocation', 'Amount', 'Date', 'Method / reference', 'Recorded by', 'Status', ''], r.receipts.map((x) => `<tr>
        <td>${esc(x.receipt_no)}<br><small class="prod-mute">${esc(x.kind)}</small></td><td>${esc(x.customer)}</td><td><small>${x.lines.map((l) => `${esc(l.invoice_no || `${l.order_id} (advance)`)}: ${inr(l.amount)}`).join('<br>')}</small></td><td>${inr(x.amount)}</td>
        <td>${fmtDay(x.payment_date)}</td><td>${esc(x.payment_method)}<br><small>${esc(x.reference || '—')}</small></td><td>${esc(x.recorded_by_name || '')}${x.verified_by_name ? `<br><small class="prod-mute">verified by ${esc(x.verified_by_name)}</small>` : ''}</td>
        <td>${stp(x.status)}</td><td>${x.can_verify ? btn('ver', x.id, 'Verify', 'primary') : ''}${btn('doc', x.id, 'Proof')}</td></tr>`)) : empty('No receipts recorded here yet.')}
      <h3 class="prod-h3">Other payments waiting for verification</h3>${r.other_pending.length ? table(['Order', 'Customer', 'Amount', 'Date', 'Method / reference', 'Recorded by', ''], r.other_pending.map((x) => `<tr><td>${esc(x.order_id)}</td><td>${esc(x.customer)}</td><td>${inr(x.amount)}</td><td>${fmtDay(x.payment_date)}</td><td>${esc(x.payment_method)} ${esc(x.reference || '')}${x.has_proof ? ` ${pill('Proof', 'teal')}` : ''}</td><td>${esc(x.reported_by || '')}</td><td>${x.can_verify ? btn('over', x.id, 'Verify', 'primary') : ''}</td></tr>`)) : empty('None.')}
      <h3 class="prod-h3">Verified payments (ledger)</h3>${r.verified_payments.length ? table(['Date', 'Order', 'Customer', 'Type', 'Method', 'Reference', 'Amount', 'Recorded by'], r.verified_payments.slice(0, 100).map((x) => `<tr><td>${fmtDay(x.payment_date)}</td><td>${esc(x.order_id)}</td><td>${esc(x.customer)}</td><td>${esc(x.type || '')}</td><td>${esc(x.payment_method || '')}</td><td>${esc(x.reference || '')}</td><td>${inr(x.amount)}</td><td>${esc(x.recorded_by || '')}</td></tr>`)) : empty('No verified payments in this period.')}`;
  }

  /* ---------------- advances */
  async function paneAdvances2(p) {
    // 12 Dec 2026 (Accounts brief §20): customer, supplier and employee advances. Customer advances come from the
    // verified ledger; supplier advances are requested -> approved (another person) -> paid (UTR) -> adjusted against an
    // approved supplier invoice; employee advances are the existing expense advances (read here, managed in Expenses).
    st.p.atab = st.p.atab || st.p.tab || 'customer';
    const v = await api(`/finance/v2/advances?${qs({ tab: st.p.atab, page: st.p.page || 1, state: st.f.state, customer: st.f.customer })}`);
    const vendors = (st.dash && st.dash.options.vendors) || [];
    handlers = {
      ptab: ptabHandler, pg: pgHandler,
      adv: async (id) => {
        const f = await ask(`Record advance: ${id}`, [{ name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', min: 0.01, required: true }, { name: 'payment_date', label: 'Payment date', type: 'date', value: today(), required: true },
          { name: 'payment_method', label: 'Method', type: 'select', options: ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'Demand Draft', 'Other'], required: true }, { name: 'reference', label: 'UTR / cheque reference' }, { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }], 'Recorded here, the advance counts only after another person verifies it.');
        if (f) await post('/finance/receipts', { ...f, kind: 'advance', order_id: id, amount: Number(f.amount), idempotency_key: `adv-${Date.now()}-${Math.random().toString(16).slice(2, 8)}` }, 'Advance recorded; waiting for verification');
      },
      snew: async () => {
        const f = await ask('New supplier advance', [{ name: 'vendor_id', label: 'Supplier', type: 'select', options: vendors.map((x) => [x.id, x.name]), blank: 'Choose', required: true }, { name: 'po_id', label: 'Purchase order (optional)' },
          { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', min: 0.01, required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'Another person approves it; the payment is then recorded with its bank reference.');
        if (f) await post('/finance/v2/supplier-advances', { ...f, amount: Number(f.amount) }, 'Supplier advance requested');
      },
      sdec: async (id) => { const f = await ask('Approve or reject the supplier advance', [{ name: 'decision', label: 'Decision', type: 'select', options: [['approve', 'Approve'], ['reject', 'Reject']], required: true }, { name: 'note', label: 'Comment / reason (required to reject)', type: 'textarea' }]); if (f) await post(`/finance/v2/supplier-advances/${id}/decide`, f, 'Decision recorded'); },
      spay: async (id) => { const f = await ask('Record the advance payment', [{ name: 'reference', label: 'UTR / cheque number', required: true }, { name: 'method', label: 'Method', type: 'select', options: ['NEFT', 'RTGS', 'IMPS', 'Cheque', 'Other'] }], 'The payment itself is made in the bank; this records it.'); if (f) await post(`/finance/v2/supplier-advances/${id}/pay`, f, 'Advance payment recorded'); },
      sadj: async (id) => {
        const a = v.rows.find((x) => String(x.id) === String(id)); let bills = [];
        try { const b = await api('/finance/supplier-invoices?period=all'); bills = b.bills.filter((x) => String(x.vendor_id) === String(a.vendor_id) && x.verify_status === 'approved' && x.balance > 0.005); } catch (_) { bills = []; }
        if (!bills.length) { say('This supplier has no approved invoice with a balance to adjust against.', 'bad'); return; }
        const f = await ask(`Adjust ${a.no} against an invoice`, [{ name: 'bill_id', label: 'Approved supplier invoice', type: 'select', options: bills.map((b) => [b.id, `${b.bill_no} · balance ${inr(b.balance)}`]), required: true, blank: 'Choose' }, { name: 'amount', label: `Amount (₹, advance left ${inr(a.balance)})`, type: 'number', step: '0.01', min: 0.01, required: true }, { name: 'note', label: 'Note', type: 'textarea', rows: 2 }]);
        if (f) await post(`/finance/v2/supplier-advances/${id}/adjust`, { ...f, amount: Number(f.amount) }, 'Advance adjusted against the invoice');
      },
      emp: () => { const b = document.querySelector('.nav-item[data-view="expadvances"]'); if (b) b.click(); else say('The Expense advances screen is opened by the Super Admin or the Sales Head.', 'bad'); },
    };
    const S = v.sums;
    const cardsHtml = `<div class="tp-cards" role="list">
      <button type="button" role="listitem" class="tp-card" data-act="ptab" data-key="atab" data-id="customer"><span class="tp-card-l">Customer advances (verified)</span><span class="tp-card-v">${inr(S.customer.amount)}</span><span class="tp-card-h">${S.customer.count} order(s)</span></button>
      ${v.can.supplier ? `<button type="button" role="listitem" class="tp-card" data-act="ptab" data-key="atab" data-id="supplier"><span class="tp-card-l">Supplier advances paid</span><span class="tp-card-v">${inr(S.supplier.amount)}</span><span class="tp-card-h">${inr(S.supplier.balance)} not yet adjusted</span></button>` : ''}
      ${v.can.employee ? `<button type="button" role="listitem" class="tp-card" data-act="ptab" data-key="atab" data-id="employee"><span class="tp-card-l">Employee advances</span><span class="tp-card-v">${inr(S.employee.amount)}</span><span class="tp-card-h">${inr(S.employee.balance)} open</span></button>` : ''}</div>`;
    const tabsMap = { customer: 'Customer advances', ...(v.can.supplier ? { supplier: 'Supplier advances' } : {}), ...(v.can.employee ? { employee: 'Employee advances' } : {}) };
    const tone = { requested: 'amber', approved: 'blue', paid: 'teal', settled: 'green', rejected: 'red', open: 'amber', reimbursement_due: 'amber' };
    let body = '';
    if (v.tab === 'customer') {
      const canRec = st.dash.rights.includes('record_receipts');
      body = v.rows.length ? table(['Order', 'Customer', 'Expected advance', 'Received (verified)', 'Pending advance', 'Last payment', 'Verification', 'Release condition', ''], v.rows.map((o) => `<tr>
        <td>${esc(o.order_id)}</td><td>${esc(o.customer)}<br><small class="prod-mute">${esc(o.state || '')}</small></td><td>${o.expected == null ? '<small class="prod-mute">no plan</small>' : `${inr(o.expected)}<br><small class="prod-mute">${esc(o.expected_label || '')}</small>`}</td>
        <td>${inr(o.received)}${o.pending_verification ? `<br><small class="prod-mute">${inr(o.pending_verification)} to verify</small>` : ''}</td><td>${o.pending_advance == null ? '—' : inr(o.pending_advance)}</td>
        <td>${fmtDay(o.payment_date)}<br><small>${esc(o.payment_method || '')} ${esc(o.reference || '')}</small></td><td>${stp(o.verification_status === 'verified' ? 'verified' : o.verification_status === 'awaiting verification' ? 'pending' : 'unpaid')}</td>
        <td>${o.gate_required ? (o.release_condition_met ? pill('Met', 'green') : pill('Not met', 'red')) : '<small class="prod-mute">not required</small>'}</td><td>${canRec ? btn('adv', o.order_id, 'Record advance') : ''}</td></tr>`)) : empty('No customer advances.');
    } else if (v.tab === 'supplier') {
      const mineId = st.dash.who.id;
      body = `<div class="prod-bar">${v.can.request_supplier ? btn('snew', '', 'New supplier advance', 'primary') : ''}<span class="prod-mute">Requested → approved by another person → paid with a bank reference → adjusted against an approved supplier invoice.</span></div>
        ${v.rows.length ? table(['Advance', 'Supplier', 'PO', 'Amount', 'Reason', 'Requested by', 'Status', 'Payment', 'Adjusted', 'Balance', ''], v.rows.map((a) => `<tr>
        <td>${esc(a.no)}<br><small class="prod-mute">${fmtDay(a.requested_at)}</small></td><td>${esc(a.vendor)}</td><td>${esc(a.po_id || '—')}</td><td>${inr(a.amount)}</td><td><small>${esc(a.reason)}</small>${a.decision_note ? `<br><small class="prod-mute">${esc(a.decision_note)}</small>` : ''}</td>
        <td>${esc(a.requested_by || '')}${a.decided_by ? `<br><small class="prod-mute">decided by ${esc(a.decided_by)}</small>` : ''}</td><td>${pill(a.status, tone[a.status])}${a.escalated_to && a.status === 'requested' ? `<br><small class="prod-mute">escalated to ${esc(a.escalated_to)}</small>` : ''}</td>
        <td>${a.reference ? `${esc(a.reference)}<br><small class="prod-mute">${fmtDay(a.paid_at)}</small>` : '—'}</td><td>${inr(a.adjusted)}</td><td><b>${inr(a.balance)}</b></td>
        <td>${a.status === 'requested' && v.can.approve_supplier && Number(a.requested_by_id) !== Number(mineId) ? btn('sdec', a.id, 'Decide', 'primary') : ''}${a.status === 'approved' && v.can.pay_supplier ? btn('spay', a.id, 'Record payment', 'primary') : ''}${a.status === 'paid' && v.can.request_supplier && a.balance > 0.005 ? btn('sadj', a.id, 'Adjust against invoice') : ''}</td></tr>`)) : empty('No supplier advances yet.')}`;
    } else {
      body = `<div class="prod-bar">${btn('emp', '', 'Open Expense advances')}<span class="prod-mute">Employee advances are given and returned on the Expense advances screen; claims are approved in Expenses. Shown here for control.</span></div>
        ${v.rows.length ? table(['Advance', 'Employee', 'Purpose / trip', 'Paid on', 'Amount', 'Claims adjusted', 'Returned / paid', 'Balance', 'Status'], v.rows.map((a) => `<tr><td>${esc(a.no)}</td><td>${esc(a.employee || '')}</td><td><small>${esc(a.purpose || '')}${a.trip ? `<br>${esc(a.trip)}` : ''}</small></td><td>${esc(a.paid_on || '')}</td><td>${inr(a.amount)}</td><td>${inr(a.claims_adjusted)}</td><td>${inr(a.returned_or_paid)}</td><td><b>${inr(a.balance)}</b></td><td>${pill(a.status.replace(/_/g, ' '), tone[a.status])}</td></tr>`)) : empty('No employee advances.')}`;
    }
    p.innerHTML = `${cardsHtml}${ptabs('atab', tabsMap, { customer: S.customer.count, supplier: S.supplier.count, employee: S.employee.count })}${body}${pager(v)}`;
  }

  /* ---------------- receivables */
  async function paneOutstanding(p) {
    // 12 Dec 2026 (Accounts brief §13): ageing tabs on issued invoices; only verified money reduces the balance.
    st.p.bucket = st.p.bucket || 'all';
    const [a, r] = await Promise.all([api(`/finance/v2/ageing?${qs({ ...st.f, status: '', bucket: st.p.bucket, page: st.p.page || 1 })}`), api(`/finance/receivables?${base()}`)]);
    handlers = {
      ptab: ptabHandler, pg: pgHandler,
      note: async (id) => { const v = await ask('Collection follow-up', [{ name: 'note', label: 'Remark', type: 'textarea', required: true }, { name: 'status', label: 'Collection status', type: 'select', options: [['in_follow_up', 'In follow-up'], ['promised', 'Payment promised'], ['disputed', 'Disputed'], ['no_response', 'No response'], ['escalated', 'Escalated']] }, { name: 'next_date', label: 'Next follow-up', type: 'date' }]); if (v) await post(`/finance/receivables/${id}/notes`, v, 'Remark saved'); },
      stmt: (id, b) => { st.report = 'v2:customer_statement'; st.stmtCustomer = b.dataset.c; goto('reports'); },
    };
    const map = { all: 'All', overdue: 'All overdue', ...Object.fromEntries(a.buckets) };
    const counts = { all: a.grand.count, overdue: a.overdue.count, ...Object.fromEntries(a.buckets.map(([k]) => [k, a.summary[k].count])) };
    const cardsHtml = `<div class="tp-cards" role="list"><div role="listitem" class="tp-card"><span class="tp-card-l">Total outstanding</span><span class="tp-card-v">${inr(a.grand.amount)}</span><span class="tp-card-h">${a.grand.count} invoice(s)</span></div>
      ${a.buckets.map(([k, l]) => `<button type="button" role="listitem" class="tp-card${st.p.bucket === k ? ' on' : ''}" data-act="ptab" data-key="bucket" data-id="${k}"><span class="tp-card-l">${esc(l)}</span><span class="tp-card-v">${inr(a.summary[k].amount)}</span><span class="tp-card-h">${a.summary[k].count} invoice(s)</span></button>`).join('')}</div>`;
    const grp = (t, rows) => `<div class="card tp-box"><h3>${t}</h3>${rows.length ? table(['Name', 'Invoices', 'Outstanding', 'Overdue'], rows.slice(0, 15).map((x) => `<tr><td>${esc(x.name)}</td><td>${x.invoices}</td><td>${inr(x.outstanding)}</td><td>${inr(x.overdue)}</td></tr>`)) : empty('—')}</div>`;
    p.innerHTML = `${cardsHtml}${ptabs('bucket', map, counts)}
      ${a.rows.length ? table(['Customer', 'Invoice / order', 'Invoice date / due', 'Amount', 'Received', 'Outstanding', 'Overdue', 'Last follow-up', 'Sales contact', ''], a.rows.map((i) => `<tr>
        <td>${esc(i.customer)}<br><small class="prod-mute">${esc(i.state || '')}</small></td><td>${esc(i.invoice_no)}<br><small class="prod-mute">${esc(i.order_id || '')}</small></td><td>${fmtDay(i.invoice_date)}<br><small class="prod-mute">due ${fmtDay(i.due_date)}</small></td>
        <td>${inr(i.total)}${i.credited ? `<br><small class="prod-mute">credit ${inr(i.credited)}</small>` : ''}</td><td>${inr(i.received)}${i.awaiting_verification ? `<br><small class="prod-mute">${inr(i.awaiting_verification)} to verify</small>` : ''}</td><td><b>${inr(i.outstanding)}</b></td>
        <td>${i.days_overdue > 0 ? pill(`${i.days_overdue} days`, i.days_overdue > 60 ? 'red' : 'amber') : pill('Not due', 'slate')}</td>
        <td>${i.last_follow_up ? `<small>${esc(i.last_follow_up.note || '')}<br><span class="prod-mute">${esc(i.last_follow_up.by || '')} · ${fmtDay(i.last_follow_up.at)}${i.last_follow_up.next ? ` · next ${fmtDay(i.last_follow_up.next)}` : ''}</span></small>` : '—'}</td>
        <td>${esc(i.owner || '—')}</td><td>${r.can_note ? btn('note', i.id, 'Remark') : ''}<button type="button" class="btn btn-ghost btn-sm" data-act="stmt" data-id="${i.id}" data-c="${esc(i.customer)}">Statement</button></td></tr>`)) : empty('Nothing outstanding in this group.')}${pager(a)}
      <div class="tp-grid">${grp('Customer-wise', r.by_customer)}${grp('Branch-wise', r.by_branch)}</div>`;
  }

  /* ---------------- supplier invoices */
  async function paneBills(p) {
    const r = await api(`/finance/supplier-invoices?${base()}`);
    handlers = {
      add: async () => {
        const v = await ask('Record supplier invoice', [{ name: 'vendor_id', label: 'Vendor', type: 'select', options: r.vendors.map((x) => [x.id, x.name]), blank: 'Choose', required: true }, { name: 'bill_no', label: 'Vendor invoice number', required: true },
          { name: 'bill_date', label: 'Invoice date', type: 'date', required: true, value: today() }, { name: 'due_date', label: 'Due date', type: 'date' }, { name: 'po_id', label: 'Purchase order', type: 'select', options: r.purchase_orders.map((x) => [x.id, x.id]), blank: 'None' },
          { name: 'grn_id', label: 'Goods receipt (GRN)', type: 'select', options: r.goods_receipts.map((x) => [x.id, `${x.id} · ${x.po_id}`]), blank: 'None' }, { name: 'taxable', label: 'Taxable value (₹)', type: 'number', step: '0.01', required: true },
          { name: 'gst', label: 'Total GST (₹) — split CGST/SGST or IGST by vendor state', type: 'number', step: '0.01', value: 0 }, { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 }]);
        if (v) await post('/finance/supplier-invoices', { ...v, taxable: Number(v.taxable), gst: Number(v.gst || 0) }, 'Supplier invoice recorded');
      },
      ver: async (id) => { const v = await ask('Verify against PO and goods receipt', [{ name: 'discrepancy', label: 'Discrepancy you found (optional; recorded as a mismatch)', type: 'textarea' }, { name: 'note', label: 'Note', type: 'textarea', rows: 2 }], `Compared automatically with the PO and GRN (tolerance ${r.tolerance_pct}%). Nothing is approved here.`); if (v) await post(`/finance/supplier-invoices/${id}/verify`, v, 'Verification recorded'); },
      clar: async (id) => { const v = await ask('Send to Purchase for clarification', [{ name: 'note', label: 'What needs clarifying', type: 'textarea', required: true }]); if (v) await post(`/finance/supplier-invoices/${id}/clarify`, v, 'Sent for clarification'); },
      dec: (id) => decide(`/finance/supplier-invoices/${id}/decision`),
      doc: (id) => upload('supplier_bill', id),
    };
    p.innerHTML = `<div class="prod-bar">${r.can_record ? '<button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-act="add">Record supplier invoice</button>' : ''}<span class="prod-mute">A mismatch with the PO / goods receipt is never approved.</span></div>
      ${r.bills.length ? table(['Vendor', 'Invoice', 'PO / GRN', 'Date / due', 'Taxable', 'GST', 'Total', 'Paid', 'Outstanding', 'Verification', ''], r.bills.map((b) => `<tr>
        <td>${esc(b.vendor_name)}</td><td>${esc(b.bill_no)}</td><td>${esc(b.po_id || '—')}<br><small class="prod-mute">${esc(b.grn_id || '')}</small></td><td>${fmtDay(b.bill_date)}<br><small class="prod-mute">due ${fmtDay(b.due_date)}</small></td>
        <td>${inr(b.taxable)}</td><td><small>${b.igst ? `IGST ${inr(b.igst)}` : `CGST ${inr(b.cgst)}<br>SGST ${inr(b.sgst)}`}</small></td><td>${inr(b.total)}${b.debit_notes ? `<br><small class="prod-mute">debit ${inr(b.debit_notes)}</small>` : ''}</td><td>${inr(b.paid)}</td><td><b>${inr(b.balance)}</b></td>
        <td>${stp(b.verify_status)}${b.match && b.match.issues.length ? `<br><small class="fin-issue">${b.match.issues.map((i) => esc(i.text)).join('<br>')}</small>` : ''}${b.clarification_note ? `<br><small class="prod-mute">Asked: ${esc(b.clarification_note)}</small>` : ''}</td>
        <td>${r.can_record && ['pending', 'mismatch', 'clarification'].includes(b.verify_status) ? btn('ver', b.id, 'Verify') : ''}${r.can_record && b.verify_status === 'mismatch' ? btn('clar', b.id, 'Clarify') : ''}${r.can_approve && ['matched', 'mismatch', 'clarification'].includes(b.verify_status) ? btn('dec', b.id, 'Decide', 'primary') : ''}${btn('doc', b.id, 'Documents')}</td></tr>`)) : empty('No supplier invoices.')}`;
  }

  /* ---------------- supplier payments */
  async function panePayments(p) {
    const r = await api(`/finance/supplier-payments?${base()}`);
    handlers = {
      req: async (id) => { const b = r.payable.find((x) => String(x.id) === String(id)); const v = await ask(`Payment request: ${b.vendor_name} ${b.bill_no}`, [{ name: 'amount', label: `Amount (left ${inr(b.balance - b.requested)})`, type: 'number', step: '0.01', required: true, value: b.balance - b.requested }, { name: 'planned_date', label: 'Planned payment date', type: 'date' }, { name: 'note', label: 'Note', type: 'textarea', rows: 2 }]); if (v) await post('/finance/supplier-payments', { ...v, bill_id: b.id, amount: Number(v.amount) }, 'Payment request prepared'); },
      dec: (id) => decide(`/finance/supplier-payments/${id}/decision`),
      exe: async (id) => { const v = await ask('Record the payment made', [{ name: 'reference', label: 'UTR / cheque number', required: true }, { name: 'paid_on', label: 'Paid on', type: 'date', value: today() }], 'The payment itself is made in the bank; this records it against the approved request.'); if (v) await post(`/finance/supplier-payments/${id}/execute`, v, 'Payment recorded'); },
      bank: async (id) => { try { const d = await api(`/finance/supplier-payments/${id}/bank`); say(`${d.bank_name || 'Bank not recorded'} · A/c ${d.account || '—'} · IFSC ${d.ifsc || '—'}`); } catch (e) { say(errText(e), 'bad'); } },
      doc: (id) => upload('payment_request', id),
    };
    p.innerHTML = `<p class="prod-mute">Prepare → approve (another person, within their limit; above it the request is escalated) → record the payment with its UTR (execute right). Due within 7 days: <b>${inr(r.due_7_days)}</b>.</p>
      <h3 class="prod-h3">Payment requests</h3>${r.requests.length ? table(['Request', 'Vendor / invoice', 'Amount', 'Invoice total / paid / pending', 'Due', 'Prepared', 'Approval', 'Payment', ''], r.requests.map((x) => `<tr>
        <td>${esc(x.request_no)}</td><td>${esc(x.vendor_name)}<br><small>${esc(x.bill_no)}${x.po_id ? ` · ${esc(x.po_id)}` : ''}</small></td><td>${inr(x.amount)}</td><td><small>${inr(x.bill_total)} / ${inr(x.bill_paid)} / ${inr(x.bill_balance)}</small></td><td>${fmtDay(x.due_date)}</td>
        <td>${esc(x.prepared_by_name || '')}<br><small class="prod-mute">${fmtDay(x.prepared_at)}</small></td><td>${stp(x.status)}${x.escalated_to_name && x.status === 'prepared' ? `<br><small class="prod-mute">escalated to ${esc(x.escalated_to_name)}</small>` : ''}${x.approved_by_name ? `<br><small class="prod-mute">${esc(x.approved_by_name)}</small>` : ''}</td>
        <td>${x.reference ? `${esc(x.reference)}<br><small class="prod-mute">${esc(x.executed_by_name || '')}</small>` : '—'}</td>
        <td>${x.can_approve ? btn('dec', x.id, 'Decide', 'primary') : ''}${x.can_execute ? btn('exe', x.id, 'Record payment', 'primary') : ''}${r.can_view_bank && x.status === 'approved' ? btn('bank', x.id, 'Bank details') : ''}${btn('doc', x.id, 'Proof')}</td></tr>`)) : empty('No payment requests.')}
      <h3 class="prod-h3">Payable supplier invoices</h3>${r.payable.length ? table(['Vendor', 'Invoice', 'PO', 'Total payable', 'Paid', 'Pending', 'Requested', 'Due', 'Status', ''], r.payable.map((b) => `<tr><td>${esc(b.vendor_name)}</td><td>${esc(b.bill_no)}</td><td>${esc(b.po_id || '—')}</td><td>${inr(b.payable)}</td><td>${inr(b.paid)}</td><td>${inr(b.balance)}</td><td>${inr(b.requested)}</td><td>${fmtDay(b.due_date)}${b.overdue_days ? ` ${pill(`${b.overdue_days}d overdue`, 'red')}` : ''}</td><td>${stp(b.verify_status)}</td><td>${b.can_request ? btn('req', b.id, 'Request payment') : ''}</td></tr>`)) : empty('Nothing payable.')}`;
  }

  /* ---------------- notes and refunds */
  async function paneAdjustments(p) {
    const r = await api('/finance/adjustments');
    const subs = [['credit', 'Credit notes'], ['debit', 'Debit notes'], ['refunds', 'Refunds']];
    handlers = {
      sub: (k) => { st.sub = k; loadPane(); },
      cn: async () => { const v = await ask('Prepare credit note', [{ name: 'invoice_id', label: 'Original invoice', type: 'select', options: r.invoices.map((i) => [i.id, `${i.invoice_no} · ${i.customer}`]), required: true, blank: 'Choose' }, { name: 'taxable', label: 'Taxable amount to credit (₹)', type: 'number', step: '0.01', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'GST is adjusted in proportion to the invoice.'); if (v) await post('/finance/credit-notes', { ...v, taxable: Number(v.taxable) }, 'Credit note prepared'); },
      dn: async () => { const v = await ask('Prepare debit note', [{ name: 'against', label: 'Against', type: 'select', options: [['supplier_bill', 'Supplier invoice'], ['invoice', 'Customer invoice']], required: true }, { name: 'ref_id', label: 'Invoice', type: 'select', options: [...r.bills.map((b) => [b.id, `Supplier: ${b.label}`]), ...r.invoices.map((i) => [i.id, `Customer: ${i.invoice_no}`])], required: true, blank: 'Choose' }, { name: 'taxable', label: 'Taxable amount (₹)', type: 'number', step: '0.01', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]); if (v) await post('/finance/debit-notes', { ...v, taxable: Number(v.taxable) }, 'Debit note prepared'); },
      rfc: async () => { const v = await ask('Customer refund request', [{ name: 'order_id', label: 'Order number', required: true }, { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'Never paid on creation: it needs approval first.'); if (v) await post('/finance/refunds', { ...v, party_type: 'customer', amount: Number(v.amount) }, 'Refund requested'); },
      rfv: async () => { const v = await ask('Vendor refund request', [{ name: 'bill_id', label: 'Supplier invoice', type: 'select', options: r.bills.map((b) => [b.id, b.label]), required: true, blank: 'Choose' }, { name: 'original_reference', label: 'Original payment reference' }, { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]); if (!v) return; const b = r.bills.find((x) => String(x.id) === v.bill_id); await post('/finance/refunds', { ...v, party_type: 'vendor', vendor_id: b && b.vendor_id, amount: Number(v.amount) }, 'Vendor refund requested'); },
      dcn: (id) => decide(`/finance/credit-notes/${id}/decision`), ddn: (id) => decide(`/finance/debit-notes/${id}/decision`),
      drc: (id) => decide(`/finance/refunds/customer/${id}/decision`), drv: (id) => decide(`/finance/refunds/vendor/${id}/decision`),
      prc: async (id) => { const v = await ask('Record refund paid', [{ name: 'reference', label: 'Bank reference', required: true }, { name: 'paid_on', label: 'Paid on', type: 'date', value: today() }]); if (v) await post(`/finance/refunds/customer/${id}/decision`, { ...v, decision: 'paid' }, 'Refund recorded as paid'); },
      rvv: async (id) => { const v = await ask('Record vendor refund received', [{ name: 'reference', label: 'Bank reference', required: true }, { name: 'received_on', label: 'Received on', type: 'date', value: today() }]); if (v) await post(`/finance/refunds/vendor/${id}/decision`, { ...v, decision: 'received' }, 'Recorded'); },
      doc: (id, b) => upload(b.dataset.ent, id),
    };
    const mine = (x) => Number(x.requested_by) === Number(r.me);
    const who = (x) => `${esc(x.requested_by_name || '')}${x.decided_by_name ? `<br><small class="prod-mute">decided by ${esc(x.decided_by_name)}</small>` : ''}${x.escalated_to_name && x.status === 'pending' ? `<br><small class="prod-mute">escalated to ${esc(x.escalated_to_name)}</small>` : ''}`;
    const docBtn = (ent, id) => `<button type="button" class="btn btn-ghost btn-sm" data-act="doc" data-ent="${ent}" data-id="${esc(id)}">Documents</button>`;
    let body = '';
    if (st.sub === 'credit') body = `<div class="prod-bar">${r.can.credit ? btn('cn', '', 'Prepare credit note', 'primary') : ''}</div>${r.credit_notes.length ? table(['Number', 'Invoice', 'Customer', 'Reason', 'Taxable', 'Tax', 'Total', 'Prepared by', 'Status', ''], r.credit_notes.map((c) => `<tr><td>${esc(c.cn_no || `CN-${c.id}`)}</td><td>${esc(c.invoice_no)}</td><td>${esc(c.customer_name)}</td><td><small>${esc(c.reason)}</small></td><td>${inr(c.taxable)}</td><td>${inr(c.cgst + c.sgst + c.igst)}</td><td>${inr(c.total)}</td><td>${who(c)}</td><td>${stp(c.status)}</td><td>${c.status === 'pending' && r.can.approve_adjustments && !mine(c) ? btn('dcn', c.id, 'Decide', 'primary') : ''}${docBtn('credit_note', c.id)}</td></tr>`)) : empty('No credit notes.')}`;
    if (st.sub === 'debit') body = `<div class="prod-bar">${r.can.debit ? btn('dn', '', 'Prepare debit note', 'primary') : ''}</div>${r.debit_notes.length ? table(['Number', 'Against', 'Party', 'Reason', 'Taxable', 'Tax', 'Total', 'Prepared by', 'Status', ''], r.debit_notes.map((d) => `<tr><td>${esc(d.dn_no || `DN-${d.id}`)}</td><td>${esc(d.ref_label || '')}<br><small class="prod-mute">${d.against === 'invoice' ? 'customer invoice' : 'supplier invoice'}</small></td><td>${esc(d.party)}</td><td><small>${esc(d.reason)}</small></td><td>${inr(d.taxable)}</td><td>${inr(d.cgst + d.sgst + d.igst)}</td><td>${inr(d.total)}</td><td>${who(d)}</td><td>${stp(d.status)}</td><td>${d.status === 'pending' && r.can.approve_adjustments && !mine(d) ? btn('ddn', d.id, 'Decide', 'primary') : ''}${docBtn('debit_note', d.id)}</td></tr>`)) : empty('No debit notes.')}`;
    if (st.sub === 'refunds') {
      const rows = [...r.customer_refunds.map((x) => ({ ...x, k: 'c' })), ...r.vendor_refunds.map((x) => ({ ...x, k: 'v' }))].sort((a, b) => b.requested_at - a.requested_at);
      body = `<div class="prod-bar">${r.can.refund ? btn('rfc', '', 'Customer refund', 'primary') : ''}${r.can.debit ? btn('rfv', '', 'Vendor refund') : ''}</div>${rows.length ? table(['Party', 'Original transaction', 'Amount', 'Reason', 'Requested by', 'Status', 'Bank reference', ''], rows.map((x) => `<tr>
        <td>${esc(x.party)}<br><small class="prod-mute">${x.k === 'c' ? 'customer' : 'vendor'}</small></td><td>${x.k === 'c' ? `${esc(x.order_id)}<br><small class="prod-mute">${x.original_payments.map((op) => esc(op.reference_number || '')).filter(Boolean).join(', ')}</small>` : `${esc(x.bill_no || '')} ${esc(x.original_reference || '')}`}</td>
        <td>${inr(x.amount)}</td><td><small>${esc(x.reason)}</small></td><td>${who(x)}</td><td>${stp(x.status)}</td><td>${esc(x.paid_reference || x.received_reference || '—')}</td>
        <td>${x.status === 'pending' && r.can.approve_refunds && !mine(x) ? btn(x.k === 'c' ? 'drc' : 'drv', x.id, 'Decide', 'primary') : ''}${x.k === 'c' && x.status === 'approved' && r.can.execute ? btn('prc', x.id, 'Record paid', 'primary') : ''}${x.k === 'v' && x.status === 'approved' ? btn('rvv', x.id, 'Record received') : ''}${docBtn(x.k === 'c' ? 'refund' : 'vendor_refund', x.id)}</td></tr>`)) : empty('No refunds.')}`;
    }
    p.innerHTML = `<div class="prod-tabs fin-subtabs" role="tablist">${subs.map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.sub === k ? ' on' : ''}" aria-selected="${st.sub === k}" data-act="sub" data-id="${k}">${l}</button>`).join('')}</div>${body}`;
  }

  /* ---------------- expenses */
  async function paneExpenses(p) {
    const r = await api(`/finance/expenses?${base()}`);
    handlers = {
      ver: async (id) => { const v = await ask('Verify claim', [{ name: 'note', label: 'Note (bill checked, policy etc.)', type: 'textarea' }]); if (v) await post(`/finance/expenses/${encodeURIComponent(id)}/verify`, v, 'Verified'); },
      dec: (id) => decide(`/finance/expenses/${encodeURIComponent(id)}/decision`),
      pay: async (id) => {
        const e = r.expenses.find((x) => String(x.id) === String(id));
        if (e && e.advance_id) {
          const due = Number(e.settlement_due || 0);
          if (due <= 0) {
            if (!window.confirm(`Settle this field visit against advance #${e.advance_id}? No additional payment will be made.`)) return;
            await post(`/finance/expenses/${encodeURIComponent(id)}/pay`, { paid_on: today() }, 'Visit settled against advance');
          } else {
            const v = await ask('Pay remaining visit balance', [{ name: 'reference', label: 'UTR / voucher number', required: true }, { name: 'paid_on', label: 'Paid on', type: 'date', value: today() }], `After applying the visit advance, the balance to pay is ${inr(due)}. This settles every approved and Accounts-verified claim linked to advance #${e.advance_id}.`);
            if (v) await post(`/finance/expenses/${encodeURIComponent(id)}/pay`, v, `Balance payment of ${inr(due)} recorded`);
          }
          return;
        }
        const v = await ask('Record payment', [{ name: 'reference', label: 'UTR / voucher number', required: true }, { name: 'paid_on', label: 'Paid on', type: 'date', value: today() }]);
        if (v) await post(`/finance/expenses/${encodeURIComponent(id)}/pay`, v, 'Payment recorded');
      },
      doc: (id) => upload('expense', id),
    };
    p.innerHTML = `<p class="prod-mute">${esc(r.note)} Pending: ${r.totals.pending} · approved, not yet paid: ${inr(r.totals.approved_unpaid)}.</p>
      ${r.expenses.length ? table(['Employee', 'Department', 'Category', 'Date', 'Amount', 'Purpose', 'Branch', 'Bill', 'Approval', 'Accounts check', 'Payment', ''], r.expenses.map((e) => `<tr>
        <td>${esc(e.employee)}<br><small class="prod-mute">${esc(e.employee_id)}</small></td><td>${esc(e.department || '—')}</td><td>${esc(e.category)}</td><td>${esc(e.expense_date)}</td><td>${inr(e.amount)}</td><td><small>${esc(e.purpose || '')}</small></td><td>${esc(e.branch || '')}</td>
        <td>${e.has_receipt ? pill('Attached', 'teal') : '—'}</td><td>${stp(e.status)}${e.approved_by ? `<br><small class="prod-mute">${esc(e.approved_by)}</small>` : ''}</td><td>${e.verified ? `${pill('Verified', 'green')}<br><small class="prod-mute">${esc(e.verified_by || '')}</small>` : '—'}</td>
        <td>${e.payment_status ? stp(e.payment_status) : '—'}${e.advance_id ? `<br><small>Advance #${esc(e.advance_id)} · ${e.payment_status === 'paid' ? `paid ${inr(e.payment_amount || 0)}` : `trip balance ${inr(e.settlement_due || 0)}`}</small>` : ''}${e.payment_ref ? `<br><small>${esc(e.payment_ref)}</small>` : ''}</td>
        <td>${e.own ? '<small class="prod-mute">your claim</small>' : `${!e.verified && ['pending', 'approved'].includes(e.status) ? btn('ver', e.id, 'Verify') : ''}${e.status === 'pending' ? btn('dec', e.id, 'Decide') : ''}${e.status === 'approved' && e.payment_status !== 'paid' ? btn('pay', e.id, 'Pay', 'primary') : ''}`}${btn('doc', e.id, 'Documents')}</td></tr>`)) : empty('No expense claims for these filters.')}`;
  }

  /* ---------------- GST */
  async function paneGst(p) {
    const r = await api(`/finance/gst?${qs({ fy: st.fyGst || st.dash.fy, branch: st.f.branch, type: st.gstType || '' })}`);
    handlers = {};
    p.innerHTML = `<div class="prod-bar">${field('Financial year', `<select id="finGstFy">${opt(st.dash.options.fys, r.fy)}</select>`)}${field('Records', `<select id="finGstType">${opt([['sales_invoice', 'Sales invoices'], ['purchase_invoice', 'Purchase invoices'], ['credit_note', 'Credit notes'], ['debit_note_sales', 'Debit notes (sales)'], ['debit_note_purchase', 'Debit notes (purchase)']], st.gstType, 'All records')}</select>`)}
      <span class="prod-mute">GST return filing: <b>${esc(r.filing_status)}</b></span></div>${r.input_note ? `<p class="prod-mute">${esc(r.input_note)}</p>` : ''}
      <div class="prod-kpis fin-age"><div class="prod-kpi"><span class="prod-kpi-b"><span class="prod-kpi-l">Taxable turnover</span><span class="prod-kpi-v">${inr(r.totals.taxable_turnover)}</span></span></div><div class="prod-kpi"><span class="prod-kpi-b"><span class="prod-kpi-l">Output tax</span><span class="prod-kpi-v">${inr(r.totals.output_tax)}</span></span></div><div class="prod-kpi"><span class="prod-kpi-b"><span class="prod-kpi-l">Input tax credit</span><span class="prod-kpi-v">${inr(r.totals.input_tax)}</span></span></div><div class="prod-kpi"><span class="prod-kpi-b"><span class="prod-kpi-l">Net liability</span><span class="prod-kpi-v">${inr(r.totals.net_liability)}</span></span></div></div>
      ${table(['Month', 'Taxable sales', 'Output CGST', 'Output SGST', 'Output IGST', 'Input CGST', 'Input SGST', 'Input IGST', 'Net liability'], r.months.map((m) => `<tr><td>${esc(m.month)}</td><td>${inr(m.output_taxable)}</td><td>${inr(m.output_cgst)}</td><td>${inr(m.output_sgst)}</td><td>${inr(m.output_igst)}</td><td>${inr(m.input_cgst)}</td><td>${inr(m.input_sgst)}</td><td>${inr(m.input_igst)}</td><td><b>${inr(m.net_liability)}</b></td></tr>`))}
      <h3 class="prod-h3">Records</h3>${r.records.length ? table(['Date', 'Type', 'Reference', 'Party', 'Taxable', 'CGST', 'SGST', 'IGST', 'ITC'], r.records.slice(0, 200).map((x) => `<tr><td>${fmtDay(x.date)}</td><td>${esc(x.type.replace(/_/g, ' '))}</td><td>${esc(x.ref || '')}</td><td>${esc(x.party || '')}</td><td>${inr(x.taxable)}</td><td>${inr(x.cgst)}</td><td>${inr(x.sgst)}</td><td>${inr(x.igst)}</td><td><small>${esc(x.itc_status || '')}</small></td></tr>`)) : empty('No GST records in this year.')}`;
    p.querySelector('#finGstFy').onchange = (e) => { st.fyGst = e.target.value; loadPane(); };
    p.querySelector('#finGstType').onchange = (e) => { st.gstType = e.target.value; loadPane(); };
  }

  /* ---------------- bank */
  async function paneBank(p) {
    const r = await api(`/finance/bank?${qs({ status: st.bankStatus || 'pending' })}`);
    handlers = {
      acc: async () => { const v = await ask('Add bank account', [{ name: 'label', label: 'Label', required: true }, { name: 'bank_name', label: 'Bank', required: true }, { name: 'account_no', label: 'Account number', required: true }, { name: 'ifsc', label: 'IFSC' }, { name: 'branch', label: 'Bank branch' }, { name: 'scope_state', label: 'CRM state scope (blank = company-wide)' }, { name: 'scope_branch', label: 'CRM branch scope (blank = state / company-wide)' }]); if (v) await post('/finance/bank/accounts', v, 'Bank account added'); },
      imp: async () => { const v = await ask('Import or enter statement lines', [{ name: 'account_id', label: 'Bank account', type: 'select', options: r.accounts.map((a) => [a.id, `${a.label} ${a.account_no}`]), required: true }, { name: 'csv', label: 'One line each: date, amount, credit/debit, reference, narration', type: 'textarea', rows: 8, max: 60000, required: true, placeholder: `${today()},50000,credit,UTR123,Customer payment` }], 'Matches are only suggested. Duplicates are flagged. Nothing is reconciled automatically.'); if (v) await post('/finance/bank/import', v, (x) => `Imported ${x.added}: ${x.suggested} suggested, ${x.unmatched} unmatched, ${x.mismatches} mismatches, ${x.duplicates} duplicates${x.errors.length ? `; ${x.errors.length} line(s) skipped` : ''}`); },
      match: async (id) => {
        let cands = []; try { cands = await api(`/finance/bank/txns/${id}/candidates`); } catch (_) { cands = []; }
        const v = await ask('Match to a CRM record', [{ name: 'pick', label: 'Candidate', type: 'select', options: cands.map((c) => [`${c.kind}|${c.id}`, `${c.label} · ${inr(c.amount)} · ${c.reference || ''} · ${fmtDay(c.date)}`]), blank: cands.length ? 'Choose' : 'No candidates within 10 days' },
          { name: 'manual', label: 'Or type kind|id (customer_payment|12, supplier_payment|3, customer_refund|2, expense|EXP-1)' }, { name: 'note', label: 'Remark', type: 'textarea', rows: 2 }]);
        if (!v) return; const [kind, rid] = (v.manual || v.pick || '').split('|'); if (!kind || !rid) { say('Choose a record', 'bad'); return; }
        await post(`/finance/bank/txns/${id}`, { action: 'match', kind, record_id: rid, note: v.note }, (x) => (x.txn.status === 'mismatch' ? 'Amounts differ: marked as a mismatch' : 'Matched; another person confirms the reconciliation'));
      },
      act: async (id, b) => { const a = b.dataset.a; const needNote = ['review', 'resolve', 'ignore', 'remark'].includes(a); let body = { action: a }; if (needNote || a === 'reconcile') { const f = [{ name: 'note', label: a === 'reconcile' ? 'Verification note' : 'Remark', type: 'textarea', required: needNote && a !== 'ignore' }]; if (a === 'resolve') f.unshift({ name: 'outcome', label: 'Outcome', type: 'select', options: [['confirm', 'Confirm the match'], ['unmatch', 'Not a match']] }); const v = await ask(b.textContent, f); if (!v) return; body = { ...body, ...v }; } await post(`/finance/bank/txns/${id}`, body, 'Saved'); },
      hist: async (id) => { try { const h = await api(`/finance/bank/txns/${id}/history`); await ask('Reconciliation history', [], h.map((x) => `${fmtDay(x.at)} · ${esc(x.action)}: ${esc(x.from_status || '')} → ${esc(x.to_status || '')} ${x.note ? `(${esc(x.note)})` : ''} · ${esc(x.by_name || '')}`).join('<br>')); } catch (e) { say(errText(e), 'bad'); } },
      f: (k) => { st.bankStatus = k; loadPane(); },
    };
    const S = [['pending', 'Not reconciled'], ['unmatched', 'Unmatched'], ['suggested', 'Suggested'], ['matched', 'Matched'], ['mismatch', 'Mismatch'], ['review', 'Under review'], ['duplicate', 'Duplicates'], ['reconciled', 'Reconciled'], ['', 'All']];
    const a = (id, act, label, tone) => `<button type="button" class="btn btn-${tone || 'ghost'} btn-sm" data-act="act" data-a="${act}" data-id="${id}">${label}</button>`;
    p.innerHTML = `<div class="prod-bar">${r.can_add_account ? btn('acc', '', 'Add bank account') : ''}${r.can_import && r.accounts.length ? btn('imp', '', 'Import / enter statement', 'primary') : ''}<span class="prod-mute">Accounts: ${r.accounts.map((x) => `${esc(x.label)} ${esc(x.account_no)}`).join(' · ') || 'none yet'}</span></div>
      <div class="prod-bar">${S.map(([k, l]) => `<button type="button" class="btn btn-${(st.bankStatus || 'pending') === k ? 'primary' : 'ghost'} btn-sm" data-act="f" data-id="${k}">${l}${k && r.summary[k] != null ? ` (${r.summary[k]})` : ''}</button>`).join('')}</div>
      ${r.txns.length ? table(['Date', 'Account', 'In / out', 'Amount', 'Reference / narration', 'Status', 'Matched to', 'Remarks', ''], r.txns.map((t) => `<tr>
        <td>${fmtDay(t.txn_date)}</td><td>${esc(t.account || '')}</td><td>${t.direction === 'credit' ? 'In' : 'Out'}</td><td>${inr(t.amount)}</td><td>${esc(t.reference || '—')}<br><small class="prod-mute">${esc(t.narration || '')}</small></td><td>${stp(t.status)}</td>
        <td>${t.match_kind ? `<small>${esc(t.match_kind.replace(/_/g, ' '))} ${esc(t.match_id)}<br>${inr(t.match_amount)}</small>` : '—'}</td><td><small>${esc(t.remarks || '')}</small></td>
        <td>${['unmatched', 'mismatch'].includes(t.status) ? btn('match', t.id, 'Match') : ''}${t.can_reconcile ? a(t.id, 'reconcile', 'Reconcile', 'primary') : ''}${['suggested', 'matched', 'mismatch'].includes(t.status) ? a(t.id, 'review', 'Send for review') : ''}${t.status === 'review' && r.can_resolve_review ? a(t.id, 'resolve', 'Resolve review', 'primary') : ''}${['matched', 'suggested', 'mismatch'].includes(t.status) ? a(t.id, 'unmatch', 'Unmatch') : ''}${['duplicate', 'unmatched'].includes(t.status) ? a(t.id, 'ignore', 'Ignore') : ''}${btn('hist', t.id, 'History')}</td></tr>`)) : empty('No bank lines for this filter.')}`;
  }

  /* ---------------- approvals */
  async function paneApprovals(p) {
    const r = await api('/finance/approvals');
    handlers = { dec: (id, b) => decide(`/finance/approvals/${b.dataset.type}/${encodeURIComponent(id)}`) };
    p.innerHTML = `<p class="prod-mute">Final approver: ${esc(r.policy.final_approver)}. ${r.my_rules.length ? `Your limits: ${r.my_rules.map((x) => `${esc(x.txn_type.replace(/_/g, ' '))} up to ${inr(x.max_amount)}${x.final_authority ? ' (final authority)' : ''}`).join(' · ')}.` : 'You have no approval limit set; the Super Admin sets limits in Settings.'} Nobody approves what they prepared; above a limit the item is escalated.</p>
      <h3 class="prod-h3">Waiting for you</h3>${r.queue.length ? table(['Item', 'Type', 'Amount', 'Since', ''], r.queue.map((q) => `<tr><td>${esc(q.title)}${q.escalated ? ` ${pill('Escalated', 'amber')}` : ''}</td><td>${esc(q.type.replace(/_/g, ' '))}</td><td>${inr(q.amount)}</td><td>${fmtDay(q.at)}</td><td><button type="button" class="btn btn-primary btn-sm prod-btn-primary" data-act="dec" data-type="${q.type}" data-id="${esc(q.id)}">Decide</button></td></tr>`)) : empty('Nothing waiting for your decision.')}
      <h3 class="prod-h3">Approval history</h3>${r.history.length ? table(['When', 'Transaction', 'Reference', 'Amount', 'Approver', 'Decision', 'Comment / reason'], r.history.map((a) => `<tr><td>${new Date(a.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td>${esc(a.txn_label)}</td><td>${esc(a.txn_ref)}</td><td>${inr(a.amount)}</td><td>${esc(a.approver || '')}</td><td>${stp(a.decision === 'approve' ? 'approved' : a.decision === 'reject' ? 'rejected' : 'escalated')}${a.escalated_to_name ? `<br><small class="prod-mute">to ${esc(a.escalated_to_name)}</small>` : ''}</td><td><small>${esc([a.comment, a.reason].filter(Boolean).join(' · '))}</small></td></tr>`)) : empty('No decisions yet.')}`;
  }

  // 12 Dec 2026 (Accounts brief §14, §15, §16, §24): Approvals = the existing financial approvals + production and
  // dispatch clearance queues + commercial holds + exception requests. Decisions use the existing services
  // (order-release clearFinance / decideDispatchClearance, accounts-panel credit hold); Accounts never marks a machine
  // made, tested, packed, dispatched or installed.
  function info(title, html) {
    const d = document.createElement('dialog'); d.className = 'fin-dialog fin-dialog-wide'; d.setAttribute('aria-label', title);
    d.innerHTML = `<form method="dialog" class="prod-form"><h3 class="prod-h3">${esc(title)}</h3><div class="fin2-info">${html}</div><div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">Close</button></div></form>`;
    document.body.appendChild(d); d.addEventListener('close', () => d.remove()); d.showModal();
  }
  async function paneApprovals2(p) {
    st.p.ctab = st.p.ctab || st.p.tab || 'finance';
    const [cl, fa, ex, sp, ap] = await Promise.all([api(`/finance/v2/clearances?${qs({ tab: ['production', 'dispatch', 'holds', 'decided'].includes(st.p.ctab) ? st.p.ctab : 'production', page: st.p.page || 1, search: st.f.customer, state: st.f.state })}`),
      api('/finance/approvals'), api('/finance/v2/exceptions').catch(() => []), api(`/finance/service-payments?status=${st.p.ctab === 'service' && st.p.svcAll ? 'all' : 'waiting'}`).catch(() => ({ rows: [], counts: { waiting: 0 }, can_decide: false })),
      api(`/finance/amc-payments?status=${st.p.ctab === 'amc' && st.p.amcAll ? 'all' : st.p.ctab === 'amc' && st.p.amcUp ? 'upcoming' : 'waiting'}`).catch(() => ({ rows: [], counts: { past_due: 0 }, can_decide: false }))]);
    const map = { finance: 'Financial approvals', production: 'Production clearance', dispatch: 'Dispatch clearance', holds: 'Commercial holds', exceptions: 'Exception requests', service: 'Service payments', amc: 'AMC payments', decided: 'Completed clearances' };
    const counts = { finance: fa.queue.length, ...cl.counts, exceptions: ex.filter((e) => e.status === 'requested').length, service: sp.counts.waiting, amc: ap.counts.past_due };
    const head = `<div class="tp-cards" role="list">${[['production', 'Production clearance pending'], ['dispatch', 'Dispatch clearance pending'], ['holds', 'On commercial hold'], ['finance', 'Financial approvals for you']].map(([k, l]) => `<button type="button" role="listitem" class="tp-card${st.p.ctab === k ? ' on' : ''}" data-act="ptab" data-key="ctab" data-id="${k}"><span class="tp-card-l">${esc(l)}</span><span class="tp-card-v">${counts[k]}</span><span class="tp-card-h">${k === 'dispatch' && !cl.dispatch_rule_on ? 'Dispatch clearance rule is off' : k === 'production' && !cl.production_rule_on ? 'Production clearance rule is off for new orders' : 'Open the queue'}</span></button>`).join('')}</div>${ptabs('ctab', map, counts)}`;
    if (st.p.ctab === 'finance') {
      const box = document.createElement('div'); await paneApprovals(box);
      handlers.ptab = ptabHandler; p.innerHTML = head + box.innerHTML; return;
    }
    const byId = (id) => cl.rows.find((r) => r.id === id);
    const holdCredit = async (id, on) => { const v = await ask(on ? 'Commercial hold on the order' : 'Release the order hold', [{ name: 'reason', label: on ? 'Reason (insufficient payment, overdue, returned cheque, dispute…)' : 'Release reason', type: 'textarea', required: true }], on ? 'An order hold stops production and dispatch clearance until it is released. Sales and managers are told.' : 'Releasing does not clear the order: clear it again when the payment side is in order.'); if (v) await post(`/accounts-panel/orders/${encodeURIComponent(id)}/credit-hold`, { hold: on, reason: v.reason }, on ? 'Order placed on hold' : 'Hold released'); };
    handlers = {
      ptab: ptabHandler, pg: pgHandler,
      pclear: async (id) => { const o = byId(id); const v = await ask(`Clear for production: ${id}`, [{ name: 'note', label: 'Note (optional)', type: 'textarea' }], `${esc(o.customer)} · order ${inr(o.order_value)} · verified ${inr(o.verified)}${o.advance_rule ? ` · rule: ${esc(o.advance_rule)}` : ''}. This gives the payment side only; Production still checks its own conditions.`); if (v) await post(`/orders/${encodeURIComponent(id)}/financial-clearance`, v, 'Cleared for production'); },
      dclear: async (id) => {
        const o = byId(id); const short = Number(o.remaining_by_dispatch || 0);
        const exc = o.exception && o.exception.kind === 'dispatch' ? ` Exception request: <b>${esc(o.exception.status)}</b>.` : '';
        const v = await ask(`Clear for dispatch: ${id}`, [{ name: 'note', label: short > 0.005 ? 'Why dispatch is cleared with money still due (approved credit terms, exception reference…)' : 'Note (optional)', type: 'textarea', required: short > 0.005 }],
          `${esc(o.customer)} · verified ${inr(o.verified)} of ${inr(o.order_value)}.${o.plan_missing ? ' No payment plan on this order.' : ` Plan asks ${inr(o.required_by_dispatch)} by dispatch; still due ${inr(short)}.`}${exc} Production then completes the remaining dispatch steps; this does not mark the machine dispatched.`);
        if (v) await post(`/orders/${encodeURIComponent(id)}/dispatch-clearance`, { decision: 'clear', note: v.note }, 'Cleared for dispatch; Production is told');
      },
      dhold: async (id) => { const v = await ask(`Dispatch commercial hold: ${id}`, [{ name: 'note', label: 'Reason', type: 'textarea', required: true }], 'Dispatch stays blocked until Accounts clears it. Production is told.'); if (v) await post(`/orders/${encodeURIComponent(id)}/dispatch-clearance`, { decision: 'hold', note: v.note }, 'Dispatch put on hold'); },
      dwithdraw: async (id) => { const v = await ask(`Withdraw the dispatch decision: ${id}`, [{ name: 'note', label: 'Reason', type: 'textarea', required: true }], 'The order goes back to "pending" in the dispatch queue.'); if (v) await post(`/orders/${encodeURIComponent(id)}/dispatch-clearance`, { decision: 'withdraw', note: v.note }, 'Decision withdrawn'); },
      chold: (id) => holdCredit(id, true), crel: (id) => holdCredit(id, false),
      clar: async (id) => { const v = await ask(`Request clarification: ${id}`, [{ name: 'kind', label: 'About', type: 'select', options: [['production', 'Production clearance'], ['dispatch', 'Dispatch clearance']], value: st.p.ctab === 'dispatch' ? 'dispatch' : 'production' }, { name: 'reason', label: 'What needs clarifying', type: 'textarea', required: true }], 'The sales owner of the order is told in the CRM.'); if (v) await post(`/finance/v2/clearances/${encodeURIComponent(id)}/clarify`, v, (r) => `Sent (${r.notified} person told)`); },
      exc: async (id) => { const v = await ask(`Request exception approval: ${id}`, [{ name: 'kind', label: 'For', type: 'select', options: [['dispatch', 'Dispatch clearance'], ['production', 'Production clearance']], value: st.p.ctab === 'production' ? 'production' : 'dispatch' }, { name: 'reason', label: 'Why an exception is needed', type: 'textarea', required: true }], 'Decided by the Super Admin or the Sales Director, never by you. It is a record: the clearance itself is still given by Accounts.'); if (v) await post(`/finance/v2/clearances/${encodeURIComponent(id)}/exception`, v, 'Exception approval requested'); },
      hist: async (id) => {
        try {
          const h = await api(`/finance/v2/clearances/${encodeURIComponent(id)}/history`);
          info(`Payment history: ${id}`, `<p class="prod-mute">${esc(h.order.customer)} · order ${inr(h.order.order_value)} · verified ${inr(h.order.verified)} · balance ${inr(h.order.balance)}${h.order.payment_terms ? ` · terms: ${esc(h.order.payment_terms)}` : ''}</p>
            <h4>Payment plan</h4>${h.order.plan.length ? table(['Instalment', 'Milestone', 'Due', 'Amount', 'Verified', 'Remaining', 'Status'], h.order.plan.map((x) => `<tr><td>${esc(x.label)}</td><td>${esc(x.milestone || '')}</td><td>${fmtDay(x.due)}</td><td>${inr(x.amount)}</td><td>${inr(x.paid)}</td><td>${inr(x.remaining)}</td><td>${stp(x.status)}</td></tr>`)) : empty('No payment plan.')}
            <h4>Verified payments</h4>${h.verified.length ? table(['Date', 'Amount', 'Type', 'Method', 'Reference', 'Recorded by'], h.verified.map((x) => `<tr><td>${fmtDay(x.date)}</td><td>${inr(x.amount)}</td><td>${esc(x.type || '')}</td><td>${esc(x.method || '')}</td><td>${esc(x.reference || '')}</td><td>${esc(x.recorded_by || '')}</td></tr>`)) : empty('None.')}
            <h4>Reported payments</h4>${h.reports.length ? table(['Date', 'Amount', 'Reference', 'Reported by', 'Status', 'Reviewed by'], h.reports.map((x) => `<tr><td>${fmtDay(x.date)}</td><td>${inr(x.amount)}</td><td>${esc(x.reference || '')}</td><td>${esc(x.reported_by || '')}</td><td>${stp(x.status)}</td><td>${esc(x.reviewed_by || '')}${x.note ? `<br><small>${esc(x.note)}</small>` : ''}</td></tr>`)) : empty('None.')}
            <h4>Decisions</h4>${h.events.length ? `<ul class="svm-list">${h.events.map((e) => `<li>${fmtDay(e.created_at)} · ${esc(e.action.replace(/_/g, ' '))} · ${esc(e.actor || '')}</li>`).join('')}</ul>` : empty('None.')}`);
        } catch (e) { say(errText(e), 'bad'); }
      },
      xdec: async (id) => { const v = await ask('Decide the exception request', [{ name: 'decision', label: 'Decision', type: 'select', options: [['approve', 'Approve'], ['reject', 'Reject']], required: true }, { name: 'note', label: 'Reason', type: 'textarea', required: true }]); if (v) await post(`/finance/v2/exceptions/${id}/decide`, v, 'Decision recorded'); },
    };
    // 20 Dec 2026 (Support Coordinator 2.10): the customer accepted a chargeable service estimate; Accounts checks the payment.
    // Only "advance" terms hold the visit; the ticket closes on the technical result and the payment stays here until settled.
    handlers.svcpay = async (id) => { const v = await ask(`Service payment ${id}`, [{ name: 'action', label: 'Decision', type: 'select', options: [['cleared', 'Payment received / credit approved'], ['not_received', 'Not received yet']], required: true }, { name: 'reference', label: 'Receipt or bank reference (or who approved credit)' }, { name: 'note', label: 'Note (needed when not received)', type: 'textarea' }]); if (v) await post(`/finance/service-payments/${encodeURIComponent(id)}/decision`, v, 'Saved; the Service Manager and the coordinator are told'); };
    handlers.svcall = () => { st.p.svcAll = !st.p.svcAll; loadPane({ quiet: true }); };
    handlers.amcpay = async (id) => { const v = await ask(`AMC payment ${id}`, [{ name: 'action', label: 'Decision', type: 'select', options: [['received', 'Payment received'], ['not_received', 'Not received yet']], required: true }, { name: 'reference', label: 'Receipt or bank reference' }, { name: 'note', label: 'Note (needed when not received)', type: 'textarea' }]); if (v) await post(`/finance/amc-payments/${encodeURIComponent(id)}/decision`, v, 'Saved; the AMC Coordinator is told'); };
    // 21 Dec 2026 (decision 2.11-4): a tax invoice for one instalment. Accounts states the tax; the CRM assumes nothing.
    handlers.amcinv = async (id) => { const lt = ap.last_invoice_terms || {}; const v = await ask(`AMC invoice for instalment ${id}`, [{ name: 'hsn_sac', label: 'SAC code', value: lt.hsn_sac || '', required: true }, { name: 'gst_pct', label: 'GST rate (%)', type: 'number', step: '0.01', min: 0, value: lt.gst_pct != null ? String(lt.gst_pct) : '', required: true }, { name: 'value_basis', label: 'The AMC amount…', type: 'select', options: [['', 'Choose…'], ['excl_gst', 'is before GST (GST is added)'], ['incl_gst', 'already includes GST']], required: true }, { name: 'customer_gstin', label: 'Customer GSTIN (if not on file)' }, { name: 'invoice_date', label: 'Invoice date (empty = today)', type: 'date' }], 'Same invoice series and seller details as machine invoices. One invoice per instalment; cancel it in Invoices to reissue.'); if (v) await post(`/finance/amc-payments/${encodeURIComponent(id)}/invoice`, v, 'AMC invoice issued'); };
    handlers.amcall = () => { st.p.amcAll = !st.p.amcAll; st.p.amcUp = false; loadPane({ quiet: true }); };
    handlers.amcup = () => { st.p.amcUp = !st.p.amcUp; st.p.amcAll = false; loadPane({ quiet: true }); };
    if (st.p.ctab === 'amc') {
      p.innerHTML = `${head}<p class="tp-note">AMC instalments from each contract's billing terms. Confirm each one when the money is in. ${ap.holds_pm ? 'An unpaid instalment past due holds maintenance visits.' : 'Maintenance visits go ahead while a payment is open.'} ${btn('amcup', '', st.p.amcUp ? 'Show past due' : `Upcoming (${ap.counts.upcoming || 0})`)} ${btn('amcall', '', st.p.amcAll ? 'Show past due' : 'Show all')}</p>${ap.rows.length ? table(['Contract', 'Customer', 'Instalment', 'Due', 'Amount', 'Status', ''], ap.rows.map((c) => `<tr><td>${esc(c.contract)}<br><small>${esc(c.state || '')}</small></td><td>${esc(c.customer || '')}</td><td>${esc(c.instalment)}</td><td>${fmtDay(c.due_date)}${c.past_due ? `<br>${pill(`${c.days_past_due} days late`, 'red')}` : ''}</td><td>${inr(c.amount)}</td><td>${pill(c.status === 'received' ? 'Received' : c.status === 'not_received' ? 'Not received' : 'Waiting', c.status === 'received' ? 'green' : 'amber')}${c.reference ? `<br><small>${esc(c.reference)}</small>` : ''}${c.note ? `<br><small>${esc(c.note)}</small>` : ''}</td><td>${c.invoice ? `<small>Invoice ${esc(c.invoice.no)}</small><br>` : ap.can_invoice ? `${btn('amcinv', c.id, 'Invoice')} ` : ''}${ap.can_decide && c.status !== 'received' ? btn('amcpay', c.id, 'Decide', 'primary') : ''}</td></tr>`)) : empty('No AMC payment waiting.')}`;
      return;
    }
    if (st.p.ctab === 'service') {
      p.innerHTML = `${head}<p class="tp-note">Chargeable service work. "Advance" holds the engineer's visit until you confirm it. All other payments stay here until settled, also after the ticket is closed. ${btn('svcall', '', st.p.svcAll ? 'Show waiting only' : 'Show all')}</p>${sp.rows.length ? table(['Ticket', 'Customer', 'Estimate', 'Terms', 'Amount', 'Asked', 'Status', ''], sp.rows.map((c) => `<tr><td>${esc(c.ticket)}<br><small>${esc(c.state || '')} · ${c.ticket_status === 'closed' ? 'ticket closed' : c.ticket_status === 'resolved' ? 'work finished' : 'work open'}</small></td><td>${esc(c.customer || '')}</td><td>${esc(c.estimate)}</td><td>${c.terms === 'advance' ? pill('Advance', 'red') : 'After the work'}</td><td>${inr(c.amount)}</td><td>${fmtDay(c.asked_at)}</td><td>${pill(c.status === 'cleared' ? 'Confirmed' : c.status === 'not_received' ? 'Not received' : 'Waiting', c.status === 'cleared' ? 'green' : 'amber')}${c.reference ? `<br><small>${esc(c.reference)}</small>` : ''}${c.note ? `<br><small>${esc(c.note)}</small>` : ''}</td><td>${sp.can_decide && c.status !== 'cleared' ? btn('svcpay', c.id, 'Decide', 'primary') : ''}</td></tr>`)) : empty('No service payment waiting.')}`;
      return;
    }
    if (st.p.ctab === 'exceptions') {
      p.innerHTML = `${head}${ex.length ? table(['Requested', 'Order', 'For', 'Shortfall', 'Reason', 'Requested by', 'Status', 'Decision', ''], ex.map((e) => `<tr><td>${fmtDay(e.requested_at)}</td><td>${esc(e.order_id)}</td><td>${esc(e.kind)}</td><td>${inr(e.shortfall)}</td><td><small>${esc(e.reason)}</small></td><td>${esc(e.requested_by_name || '')}</td><td>${pill(e.status, e.status === 'approved' ? 'green' : e.status === 'rejected' ? 'red' : 'amber')}</td><td><small>${esc(e.decided_by_name || '')}${e.decision_note ? ` · ${esc(e.decision_note)}` : ''}</small></td><td>${e.can_decide ? btn('xdec', e.id, 'Decide', 'primary') : ''}</td></tr>`)) : empty('No exception requests.')}`;
      return;
    }
    const tab = st.p.ctab;
    const status = (o) => `${pill(`Production: ${o.production.status}`, o.production.status === 'cleared' ? 'green' : 'amber')}<br>${pill(`Dispatch: ${o.dispatch.status}`, o.dispatch.status === 'cleared' ? 'green' : o.dispatch.status === 'hold' ? 'red' : 'amber')}${o.dispatch.note && o.dispatch.status === 'hold' ? `<br><small class="fin-issue">${esc(o.dispatch.note)}</small>` : ''}${o.credit_hold ? `<br>${pill('Order on hold', 'red')}<br><small class="fin-issue">${esc(o.credit_hold_reason || '')}</small>` : ''}${o.exception ? `<br><small class="prod-mute">Exception ${esc(o.exception.status)}</small>` : ''}`;
    const tech = (o) => `${o.production_complete ? pill('Production approved', 'green') : pill(o.stage === 'Order Received' ? 'Not started' : 'In production', 'slate')}${o.packed ? `<br>${pill('Packed', 'teal')}` : ''}${o.dispatched ? `<br>${pill('Dispatched', 'green')}` : ''}`;
    const money = (o) => `${inr(o.verified)} of ${inr(o.order_value)}<br><small class="prod-mute">balance ${inr(o.balance)}</small>${o.pending_verification ? `<br><small class="fin-issue">${inr(o.pending_verification)} reported, not verified</small>` : ''}`;
    const need = (o) => (tab === 'production' ? (o.advance_rule ? `${o.advance_met ? pill('Advance met', 'green') : pill('Advance not met', 'red')}<br><small>${esc(o.advance_rule)}</small>` : '<small class="prod-mute">No advance rule on this order</small>')
      : o.plan_missing ? '<small class="prod-mute">No payment plan: check the order terms</small>' : `${inr(o.required_by_dispatch)} by dispatch<br>${o.remaining_by_dispatch > 0.005 ? `<small class="fin-issue">${inr(o.remaining_by_dispatch)} still due</small>` : pill('Met', 'green')}`);
    const acts = (o) => {
      const b = [];
      if (tab === 'production' && cl.can_decide && o.production.status !== 'cleared' && !o.credit_hold) b.push(o.advance_met ? btn('pclear', o.id, 'Clear for production', 'primary') : '<small class="prod-mute">Clear after the advance is verified</small><br>');
      if (tab === 'dispatch' && cl.can_decide && o.dispatch.status !== 'cleared' && !o.credit_hold) b.push(btn('dclear', o.id, 'Clear for dispatch', 'primary'));
      if (tab === 'dispatch' && cl.can_decide && o.dispatch.status !== 'hold') b.push(btn('dhold', o.id, 'Commercial hold'));
      if (tab === 'production' && cl.can_hold && !o.credit_hold) b.push(btn('chold', o.id, 'Commercial hold'));
      // §15: a hold after clearance re-checks the dispatch clearance; after dispatch it is recorded as a financial exception.
      if (tab === 'decided' && cl.can_hold && !o.credit_hold) b.push(btn('chold', o.id, o.dispatched ? 'Record financial hold' : 'Commercial hold'));
      if (tab === 'holds' && o.credit_hold && cl.can_hold) b.push(btn('crel', o.id, 'Release order hold', 'primary'));
      if (((tab === 'holds' && o.dispatch.status === 'hold') || (tab === 'decided' && o.dispatch.status === 'cleared' && !o.dispatched)) && cl.can_decide) b.push(btn('dwithdraw', o.id, tab === 'holds' ? 'Release dispatch hold' : 'Withdraw dispatch clearance'));
      if (['production', 'dispatch', 'holds'].includes(tab)) { b.push(btn('clar', o.id, 'Request clarification')); b.push(btn('exc', o.id, 'Request exception')); }
      b.push(btn('hist', o.id, 'Payment history'));
      return b.join('');
    };
    const rule = tab === 'dispatch' && !cl.dispatch_rule_on ? '<p class="tp-note">The Super Admin has the dispatch clearance rule switched off: Accounts does not block dispatch, so this queue stays empty while it is off.</p>' : tab === 'production' && !cl.production_rule_on ? '<p class="tp-note">The production clearance rule is off for new orders; orders created while it was on still need it.</p>' : '';
    p.innerHTML = `${head}${rule}${cl.rows.length ? table(['Order', 'Customer / machine', 'Paid (verified)', tab === 'production' ? 'Advance condition' : 'Required by dispatch', 'Production / readiness', 'Status', ''], cl.rows.map((o) => `<tr>
      <td>${esc(o.id)}<br><small class="prod-mute">${fmtDay(o.order_date)}</small></td><td>${esc(o.customer)}<br><small>${esc(o.item || '')}${o.serial ? ` · S/N ${esc(o.serial)}` : ''}</small>${o.payment_terms ? `<br><small class="prod-mute">Terms: ${esc(o.payment_terms)}</small>` : ''}</td>
      <td>${money(o)}</td><td>${need(o)}</td><td>${tech(o)}</td><td>${status(o)}</td><td>${acts(o)}</td></tr>`)) : empty(tab === 'production' ? 'No order waiting for production clearance.' : tab === 'dispatch' ? 'No order waiting for dispatch clearance.' : tab === 'holds' ? 'No commercial holds.' : 'No completed clearances yet.')}${pager(cl)}`;
  }

  /* ---------------- notifications (brief §26: in-CRM only) */
  async function paneNotifications(p) {
    st.p.ntab = st.p.ntab || 'all';
    const r = await api(`/finance/v2/notifications?${qs({ tab: st.p.ntab, page: st.p.page || 1 })}`);
    const KL = { action: ['Action required', 'red'], approvals: ['Approval', 'amber'], reminders: ['Reminder', 'blue'], updates: ['Update', 'slate'] };
    handlers = { ptab: ptabHandler, pg: pgHandler, read: (id) => post('/finance/v2/notifications/read', { id: Number(id) }, 'Marked as read'), all: () => post('/finance/v2/notifications/read', { all: true }, 'All marked as read') };
    p.innerHTML = `${ptabs('ntab', r.tabs, r.counts)}<div class="prod-bar"><span class="prod-mute">In-CRM notices only: nothing is sent by e-mail, WhatsApp or SMS from here.</span>${r.counts.unread ? btn('all', '', 'Mark all as read') : ''}</div>
      ${r.rows.length ? `<ul class="tp-notes">${r.rows.map((n) => `<li class="${n.read ? '' : 'tp-unread'}"><b>${esc(n.title)}</b> ${pill(...(KL[n.kind] || KL.updates))}<br><small>${esc(n.message || '')}</small> <small class="prod-mute">· ${fmtDay(n.at)}</small> ${n.read ? '' : btn('read', n.id, 'Mark read')}</li>`).join('')}</ul>` : empty('No notifications here.')}${pager(r)}`;
  }

  /* ---------------- reports */
  async function paneReports(p) {
    // 12 Dec 2026: the existing finance reports + the Accounts brief's extra reports (v2:<kind>), one list.
    const v2 = String(st.report).startsWith('v2:'); const kind = v2 ? st.report.slice(3) : st.report;
    const extra = v2 ? { customer: st.stmtCustomer || '', vendor: st.stmtVendor || '' } : {};
    const q = `${base()}&kind=${encodeURIComponent(kind)}${v2 && qs(extra) ? `&${qs(extra)}` : ''}`;
    const [r, c2] = await Promise.all([api(`/finance/${v2 ? 'v2/reports' : 'reports'}?${q}`), v2 ? Promise.resolve(null) : api('/finance/v2/reports?kind=payment_verification').catch(() => null)]);
    if (!v2) st.cat1 = r.catalogue; else if (!st.cat1) { try { st.cat1 = (await api('/finance/reports?kind=sales_invoices&period=today')).catalogue; } catch (_) { st.cat1 = {}; } }
    const cat2 = v2 ? r.catalogue : (c2 && c2.catalogue) || {};
    const all = [...Object.entries(st.cat1 || {}), ...Object.entries(cat2).map(([k, l]) => [`v2:${k}`, l])];
    handlers = {};
    const isC = kind === 'customer_statement'; const isV = kind === 'supplier_statement';
    const needBox = isC ? field('Customer', `<input id="finRepC" value="${esc(st.stmtCustomer || '')}" placeholder="Name">`) : isV ? field('Supplier', `<input id="finRepV" value="${esc(st.stmtVendor || '')}" placeholder="Name" list="finVendors2"><datalist id="finVendors2">${((st.dash && st.dash.options.vendors) || []).map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>`) : '';
    p.innerHTML = `<div class="prod-bar">${field('Report', `<select id="finRep">${opt(all, st.report)}</select>`)}${needBox}${needBox ? '<button type="button" class="btn btn-ghost btn-sm" id="finRepGo">Show</button>' : ''}${r.can_export ? `<a class="btn btn-ghost btn-sm" href="/api/finance/${v2 ? 'v2/reports' : 'reports'}/export?${q}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Export needs the Export financial data right.</span>'}<span class="prod-mute">${r.rows.length} rows</span></div>
      ${r.rows.length ? table(r.columns.map(esc), r.rows.slice(0, 300).map((row) => `<tr>${row.map((v) => `<td>${typeof v === 'number' ? v.toLocaleString('en-IN') : esc(v)}</td>`).join('')}</tr>`)) : empty(r.needs ? `Enter the ${r.needs === 'vendor' ? 'supplier' : 'customer'} name to see the statement.` : 'No rows for these filters.')}`;
    p.querySelector('#finRep').onchange = (e) => { st.report = e.target.value; loadPane(); };
    const go = p.querySelector('#finRepGo'); if (go) go.onclick = () => { const c = p.querySelector('#finRepC'); const v = p.querySelector('#finRepV'); if (c) st.stmtCustomer = c.value.trim(); if (v) st.stmtVendor = v.value.trim(); loadPane(); };
  }

  /* ---------------- settings */
  async function paneSettings(p) {
    const r = await api('/finance/settings');
    const R = Object.entries(r.rights_catalogue);
    handlers = {
      gen: async () => { const v = await ask('Finance settings', [{ name: 'credit_days', label: 'Default credit days on invoices', type: 'number', value: r.credit_days }, { name: 'due_soon_days', label: 'Due-soon reminder (days)', type: 'number', value: r.due_soon_days }, { name: 'match_tolerance_pct', label: 'PO / GRN match tolerance %', type: 'number', step: '0.1', value: r.match_tolerance_pct }, { name: 'escalate_after_hours', label: 'Tell the Super Admin about approvals waiting longer than (hours)', type: 'number', value: r.escalate_after_hours }, { name: 'payment_needs_request', label: 'Supplier payments need a payment request', type: 'select', options: [['1', 'Yes'], ['0', 'No (old direct payment allowed)']], value: r.payment_needs_request ? '1' : '0' }, { name: 'mfa_for_privileged', label: 'Bank details and payment execution need an MFA sign-in', type: 'select', options: [['1', 'Yes'], ['0', 'No']], value: r.mfa_for_privileged ? '1' : '0' }]); if (v) await put('/finance/settings', { ...v, payment_needs_request: v.payment_needs_request === '1', mfa_for_privileged: v.mfa_for_privileged === '1' }, 'Settings saved'); },
      rights: async (id) => { const u = r.users.find((x) => String(x.id) === String(id)); const v = await ask(`Finance rights: ${u.name}`, [{ name: 'rights', label: 'Rights (comma separated keys; "default" = role default)', type: 'textarea', rows: 4, value: u.custom ? u.rights.join(', ') : 'default' }, { name: 'scope', label: 'State scope (comma separated; blank = all states)', value: u.scope.join(', ') }, { name: 'reason', label: 'Reason for this permission change', required: true }], `These rights are saved to the same Finance feature permissions used by Panel-wise Controls. Keys: ${R.map(([k, l]) => `<b>${esc(k)}</b> ${esc(l)}`).join(' · ')}`); if (!v || v.reason.trim().length < 5) return; const list = v.rights.trim().toLowerCase() === 'default' ? null : v.rights.split(',').map((x) => x.trim()).filter(Boolean); if (!window.confirm(`Update ${u.name}'s Finance rights and state scope?\n\nRights: ${list ? list.join(', ') : 'role default'}\nScope: ${v.scope || 'all states'}\nReason: ${v.reason.trim()}\n\nThis change is audited.`)) return; await put('/finance/settings', { rights: { [u.id]: list }, scopes: { [u.id]: v.scope ? v.scope.split(',').map((x) => x.trim()).filter(Boolean) : null }, reason: v.reason.trim() }, 'Rights saved'); },
      rule: async (id) => {
        const cur = id ? r.rules.find((x) => String(x.id) === String(id)) : {};
        const v = await ask(id ? 'Edit approval rule' : 'New approval rule', [{ name: 'subject_type', label: 'Applies to', type: 'select', options: [['user', 'A user'], ['tier', 'A role']], value: cur.subject_type || 'user' }, { name: 'subject', label: 'User (for a user rule)', type: 'select', options: r.users.map((x) => [x.id, `${x.name} (${x.tier})`]), value: cur.subject_type === 'user' ? cur.subject : '' }, { name: 'tier', label: 'Role key (for a role rule, e.g. accounts)', value: cur.subject_type === 'tier' ? cur.subject : '' },
          { name: 'txn_type', label: 'Transaction type', type: 'select', options: [...Object.entries(r.txn_types), ['any', 'Any finance transaction']], value: cur.txn_type }, { name: 'max_amount', label: 'Maximum approval amount (₹)', type: 'number', step: '0.01', value: cur.max_amount != null ? cur.max_amount : '', required: true },
          { name: 'state_scope', label: 'States (comma separated; blank = all)', value: cur.state_scope || '' }, { name: 'branch_scope', label: 'Branches (comma separated; blank = all)', value: cur.branch_scope || '' }, { name: 'next_approver_id', label: 'Next approver above the limit', type: 'select', options: r.users.map((x) => [x.id, x.name]), blank: 'Super Admin', value: cur.next_approver_id || '' },
          { name: 'final_authority', label: 'Final authority (no upper limit)', type: 'select', options: [['0', 'No'], ['1', 'Yes']], value: cur.final_authority ? '1' : '0' }, { name: 'effective_from', label: 'Effective from', type: 'date', value: cur.effective_from ? new Date(cur.effective_from + 5.5 * 3600000).toISOString().slice(0, 10) : '' }, { name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']], value: cur.status || 'active' }]);
        if (!v) return; const body = { ...v, subject: v.subject_type === 'tier' ? v.tier : v.subject, max_amount: Number(v.max_amount), final_authority: v.final_authority === '1', next_approver_id: v.next_approver_id || null };
        try { await api(id ? `/finance/approval-rules/${id}` : '/finance/approval-rules', { method: id ? 'PUT' : 'POST', body }); say('Rule saved'); loadPane({ quiet: true }); } catch (e) { say(errText(e), 'bad'); }
      },
    };
    p.innerHTML = `<div class="svm-grid"><div><h3 class="prod-h3">Your access</h3><ul class="svm-list">${r.my_rights.map((k) => `<li>${esc(r.rights_catalogue[k])}</li>`).join('')}</ul><p class="prod-mute">Scope: ${esc(r.my_scope ? r.my_scope.join(', ') : 'all states')}.</p></div>
      <div><h3 class="prod-h3">Rules in force</h3><ul class="svm-list"><li>Default credit days: <b>${r.credit_days}</b></li><li>Supplier payments need a request: <b>${r.payment_needs_request ? 'Yes' : 'No'}</b></li><li>MFA for bank details and execution: <b>${r.mfa_for_privileged ? 'Yes' : 'No'}</b></li><li>PO / GRN match tolerance: <b>${r.match_tolerance_pct}%</b></li></ul>${r.is_super_admin ? btn('gen', '', 'Change settings') : ''}</div></div>
      ${r.is_super_admin ? `<h3 class="prod-h3">Finance rights per person</h3>${table(['Person', 'Role', 'Rights', 'Scope', ''], r.users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.tier)}</td><td><small>${u.rights.map((k) => esc(r.rights_catalogue[k])).join(', ') || '—'}</small>${u.custom ? ` ${pill('Custom', 'blue')}` : ''}</td><td>${esc(u.scope.join(', ') || 'All')}</td><td>${btn('rights', u.id, 'Edit')}</td></tr>`))}
        <h3 class="prod-h3">Approval matrix</h3><div class="prod-bar">${btn('rule', '', 'Add rule', 'primary')}<span class="prod-mute">No rule = only the Super Admin approves.</span></div>${r.rules.length ? table(['Applies to', 'Transaction', 'Max amount', 'Scope', 'Next approver', 'Final', 'Effective', 'Status', ''], r.rules.map((x) => `<tr><td>${esc(x.subject_name)}<br><small class="prod-mute">${esc(x.subject_type)}</small></td><td>${esc(x.txn_label)}</td><td>${inr(x.max_amount)}</td><td><small>${esc(x.state_scope || 'All states')}${x.branch_scope ? ` · ${esc(x.branch_scope)}` : ''}</small></td><td>${esc(x.next_approver_name || 'Super Admin')}</td><td>${x.final_authority ? 'Yes' : 'No'}</td><td>${fmtDay(x.effective_from)}</td><td>${stp(x.status === 'active' ? 'approved' : 'cancelled').replace(/approved|cancelled/, x.status)}</td><td>${btn('rule', x.id, 'Edit')}</td></tr>`)) : empty('No approval rules yet.')}` : ''}`;
  }

  function open() { const u = me(); if (!u) return; const r = root(); if (!r) return; shell(r); refresh(); }
  // 12 Dec 2026 (Accounts brief §5): the Accounts sidebar ('acc>section' items in sh-nav-ui ACC_MENU) opens sections here.
  window.tpPanel = window.tpPanel || {};
  window.tpPanel.acc = {
    allowed: () => { const u = me(); return !!u && u.tier === 'accounts'; },
    open: (section, params) => {
      st.tab = tabOf(section || 'dashboard'); st.p = { ...(params || {}) };
      const v = document.getElementById('view-finance');
      if (v && v.classList.contains('active')) open();
      else { const b = document.querySelector('.nav-item[data-view="finance"]'); if (b) b.click(); else if (typeof showView === 'function') showView('finance'); }
    },
    active: () => { const v = document.getElementById('view-finance'); return !!v && v.classList.contains('active'); },
    current: () => secOf(st.tab),
  };
  function watch() {
    const v = document.getElementById('view-finance'); if (!v || v.dataset.finWatch) return; v.dataset.finWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) open(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) open();
  }
  window.finOpen = open;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
