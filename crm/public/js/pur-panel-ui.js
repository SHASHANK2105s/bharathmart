/* Purchase / Stores / Spare Parts panel (owner's brief, 12 Dec 2026, spec 2.13). Ten sidebar sections for the Purchase &
 * Stores team, drawn with the shared panel kit (three-panel-ui.js window.tpKit) in view 'purpanel':
 *   Dashboard · Purchase Requests · Purchase Orders (Suppliers tab) · GRN / Goods Receipt · Inventory / Stock (movements,
 *   adjustments, transfers, returns) · Spare Parts (stock + service / AMC / dealer requests) · Issue / Dispatch ·
 *   Reports & Analytics · Notifications · Attendance (the central attendance screen).
 * Data: /api/purchase-panel/v2/* (services/purchase-panel-v2.js) plus the existing action endpoints (/api/purchase-panel/*,
 * /api/material-requests/*). Every number comes from the server and every card opens the list behind it. The server
 * decides every right (approve, prices, export); a button shows only when the server says the action is open.
 * The old Purchase & Stores screen (pur-ui.js, view 'spares') is unchanged and still reachable. */
(function () {
  'use strict';
  const K = window.tpKit;
  if (!K) return;
  const { esc, me, isSA, n, fmtMs, qs, say, errText, call, pill, empty, table, opt, field, btn, cards, bars, tabs, pager, ask, act, makePanel, wire } = K;
  const B = '/purchase-panel/v2';
  const fmtD = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
  const money = (v) => (v == null || v === '' ? '—' : `₹ ${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  const key = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const link = (attr, label) => `<button type="button" class="pp-link" ${attr}>${esc(label)}</button>`;
  const TONE = {
    draft: 'slate', submitted: 'amber', approved: 'green', rejected: 'red', cancelled: 'slate', ordered: 'blue', part_fulfilled: 'teal', fulfilled: 'green',
    sent: 'blue', partly_received: 'teal', received: 'green', pending: 'amber', dispatched: 'blue', in_transit: 'amber', completed: 'green',
  };
  const PRI = { urgent: 'red', high: 'amber', normal: 'blue', low: 'slate' };
  const stPill = (key2, label) => pill(label || key2, TONE[key2] || 'slate');
  const stockPill = (s) => pill(s.label, { out: 'red', low: 'amber', below_min: 'amber', reserved: 'teal', ok: 'green' }[s.key] || 'slate');

  /* ---------- small helpers ---------- */
  // Section-own filters (search, dates, tab) never leak into another section.
  const F = (P) => { const s = P.st.section; P.st.fs = P.st.fs || {}; P.st.fs[s] = P.st.fs[s] || {}; return P.st.fs[s]; };
  function fbar(P, fields) {
    return `<form class="prod-fbar tp-filters" data-pf>${fields.join('')}<button type="submit" class="btn btn-primary btn-sm">Apply</button>${btn('data-pfclear', 'Clear')}</form>`;
  }
  function bindF(P, box) {
    const f = box.querySelector('[data-pf]'); if (!f) return;
    f.onsubmit = (e) => { e.preventDefault(); const st = F(P); [...f.elements].forEach((el) => { if (el.name) st[el.name] = el.value.trim(); }); P.st.page = 1; P.render(); };
    f.querySelectorAll('select').forEach((s) => { s.onchange = () => f.requestSubmit(); });
    const c = f.querySelector('[data-pfclear]'); if (c) c.onclick = () => { const st = F(P); Object.keys(st).forEach((k) => { if (k !== 'tab' && k !== 'view') delete st[k]; }); P.st.page = 1; P.render(); };
  }
  const sField = (P, ph) => field('Search', `<input type="search" name="search" value="${esc(F(P).search || '')}" placeholder="${esc(ph)}">`);
  const dField = (P) => [field('From', `<input type="date" name="from" value="${esc(F(P).from || '')}">`), field('To', `<input type="date" name="to" value="${esc(F(P).to || '')}">`)];
  const listQ = (P, extra) => qs({ search: F(P).search, from: F(P).from, to: F(P).to, page: P.st.page, ...(extra || {}) });
  const setTab = (P, k, v) => { F(P)[k] = v; P.st.page = 1; P.st.params = {}; P.render(); };
  const back = (label) => btn('data-back', `‹ ${label}`);
  const openPdf = (path) => { window.open(`/api${path}`, '_blank', 'noopener'); };

  // Wide form modal (line editors). build(form) wires live behaviour; collect(form) returns the body or throws a message.
  function bigForm(title, inner, okLabel, collect, wireFn) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'tp-modal-ov';
      ov.innerHTML = `<form class="tp-modal pur-modal-wide" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate><h3>${esc(title)}</h3>${inner}
        <p class="tp-modal-err" role="alert" hidden></p><div class="tp-modal-act"><button type="submit" class="btn btn-primary btn-sm">${esc(okLabel || 'Save')}</button><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button></div></form>`;
      document.body.appendChild(ov);
      const form = ov.querySelector('form'); const err = ov.querySelector('.tp-modal-err');
      const done = (v) => { ov.remove(); resolve(v); };
      ov.querySelector('[data-x]').onclick = () => done(null);
      ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      form.onsubmit = async (e) => {
        e.preventDefault(); err.hidden = true;
        try { const v = await collect(form); if (v === undefined) return; done(v); } catch (x) { err.textContent = errText(x); err.hidden = false; }
      };
      if (wireFn) wireFn(form);
      const first = form.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  const reasonAsk = (title, label, min) => ask(title, [{ name: 'note', label: label || 'Reason', type: 'textarea', required: true, min: min || 5 }], 'Save');
  let itemCache = null;
  async function items(force) { if (!itemCache || force) { const d = await api('/purchase-panel/stock'); itemCache = d; } return itemCache; }

  /* ---------- documents (existing stores documents API) ---------- */
  function docsBlock(docs, refType, refId, canEdit) {
    return `<section class="card tp-box"><h3>Documents</h3>${(docs || []).length ? `<ul class="tp-kv">${docs.map((d) => `<li><a href="/api/purchase-panel/documents/${d.id}" target="_blank" rel="noopener">${esc(d.original_name || d.name || `Document ${d.id}`)}</a> <small class="prod-mute">${esc(d.category || '')} · ${fmtMs(d.uploaded_at || d.created_at)}</small></li>`).join('')}</ul>` : empty('No documents attached.')}
      ${canEdit ? `<form class="prod-fbar" data-docup="${esc(refType)}|${esc(refId)}"><input type="file" name="file" required aria-label="File"><input name="category" placeholder="What is it (quotation, invoice, delivery note…)" aria-label="Document type"><button class="btn btn-ghost btn-sm">Upload</button></form>` : ''}</section>`;
  }
  function bindDocs(P, box) {
    box.querySelectorAll('[data-docup]').forEach((f) => {
      f.onsubmit = (e) => {
        e.preventDefault(); const [rt, rid] = f.dataset.docup.split('|'); const fd = new FormData(f); fd.append('ref_type', rt); fd.append('ref_id', rid);
        act(() => api('/purchase-panel/documents', { method: 'POST', body: fd }), 'Document uploaded', () => P.render());
      };
    });
  }
  const historyBlock = (h) => `<section class="card tp-box"><h3>History</h3>${(h || []).length ? `<ul class="tp-kv">${h.map((x) => `<li><span>${esc(x.action)} <small class="prod-mute">by ${esc(x.by)}</small></span><small>${fmtMs(x.at)}</small></li>`).join('')}</ul>` : empty('No history yet.')}</section>`;

  /* ================================================================== DASHBOARD */
  async function paneDashboard(P, box) {
    const f = F(P);
    const d = await api(`${B}/dashboard?${qs({ from: f.from, to: f.to, department: f.department, location: f.location })}`);
    const o = d.options || {};
    box.innerHTML = `${fbar(P, [...dField(P), field('Department', `<select name="department">${opt(o.departments, f.department, 'All departments')}</select>`), field('Store', `<select name="location">${opt(o.locations, f.location, 'All stores')}</select>`)])}
      ${d.can_create ? `<div class="prod-bar">${btn('data-go="requests|new"', '+ New purchase request', 'btn-primary')}${btn('data-go="grn|awaiting"', 'Receive goods')}${btn('data-go="issues|waiting"', 'Issue material')}${btn('data-go="inventory|transfers"', 'Stock transfer')}</div>` : ''}
      ${cards(d.cards)}
      <div class="pur-grid3">
        <section class="card tp-box"><h3>Purchase requests by status</h3>${bars(d.pr_status, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Purchase orders by status</h3>${bars(d.po_status, 'label', 'value')}</section>
        <section class="card tp-box"><h3>Actions needed</h3><ul class="tp-kv">${d.actions.filter((a) => a.value).map((a, i) => `<li>${link(`data-act="${i}"`, a.label)} <b>${n(a.value)}</b></li>`).join('') || '<li class="prod-mute">Nothing waiting.</li>'}</ul></section>
      </div>
      <div class="pur-grid2">
        <section class="card tp-box"><h3>Inventory by category</h3>${d.inventory.length ? table(['Category', 'Items', 'In stock', 'Low', 'Out of stock'], d.inventory.map((c) => `<tr><td>${esc(c.label)}</td><td>${n(c.items)}</td><td>${n(c.in_stock)}</td><td>${c.low ? pill(n(c.low), 'amber') : '0'}</td><td>${c.out ? pill(n(c.out), 'red') : '0'}</td></tr>`)) : empty('No stock items yet.')}</section>
        <section class="card tp-box"><h3>Critical stock</h3>${d.critical.length ? table(['Item', 'Stock', 'Reorder at', 'On order'], d.critical.map((p) => `<tr><td>${link(`data-item="${esc(p.id)}"`, p.name)}<br><small>${esc(p.code)}</small></td><td>${n(p.stock)} ${pill(p.status, p.stock <= 0 ? 'red' : 'amber')}</td><td>${n(p.reorder_level)}</td><td>${n(p.on_order)}</td></tr>`)) : empty('No low or out-of-stock items.')}</section>
      </div>
      <div class="pur-grid2">
        <section class="card tp-box"><h3>Upcoming deliveries</h3>${d.upcoming.length ? table(['PO', 'Supplier', 'Expected', 'Pending'], d.upcoming.map((p) => `<tr><td>${link(`data-po="${esc(p.id)}"`, p.id)}</td><td>${esc(p.vendor)}</td><td>${fmtD(p.expected_date)} ${p.late ? pill('Overdue', 'red') : ''}</td><td>${n(p.pending)}</td></tr>`)) : empty('No deliveries expected.')}</section>
        <section class="card tp-box"><h3>Recent purchase requests</h3>${d.recent_prs.length ? table(['PR', 'Item', 'Department', 'Status'], d.recent_prs.map((r) => `<tr><td>${link(`data-pr="${esc(r.id)}"`, r.id)}<br><small>${fmtD(r.at)}</small></td><td>${esc(r.item)}</td><td>${esc(r.department)}</td><td>${esc(r.status)}</td></tr>`)) : empty('No purchase requests in this period.')}</section>
      </div>
      <section class="card tp-box"><h3>Recent stock movements</h3>${d.recent_moves.length ? table(['When', 'Item', 'Movement', 'Quantity', 'Reference', 'By'], d.recent_moves.map((m) => `<tr><td>${fmtMs(m.at)}</td><td>${esc(m.item)}</td><td>${esc(m.type)}</td><td>${m.qty > 0 ? '+' : ''}${n(m.qty)}</td><td>${esc(m.ref || '')}</td><td>${esc(m.by)}</td></tr>`)) : empty('No stock movements yet.')}</section>
      `;
    bindF(P, box);
    wire(box, '[data-card]', (b) => { const c = d.cards.find((x) => x.key === b.dataset.card); const t = (c && c.target) || {}; openTarget(P, t); });
    wire(box, '[data-act]', (b) => openTarget(P, d.actions[Number(b.dataset.act)].target));
    wire(box, '[data-go]', (b) => { const [s, v] = b.dataset.go.split('|'); if (v === 'new') { P.open('requests'); setTimeout(() => newPr(P), 60); } else openTarget(P, { section: s, view: v }); });
    wireRefs(P, box);
  }
  function openTarget(P, t) {
    const s = t.section || 'dashboard'; P.st.fs = P.st.fs || {}; const st = (P.st.fs[s] = P.st.fs[s] || {});
    ['tab', 'view'].forEach((k) => { if (t[k] !== undefined) st[k] = t[k]; });
    st.late = t.late ? '1' : '';
    P.open(s);
  }
  function wireRefs(P, box) {
    wire(box, '[data-pr]', (b) => P.open('requests', { id: b.dataset.pr }));
    wire(box, '[data-po]', (b) => P.open('orders', { id: b.dataset.po }));
    wire(box, '[data-grn]', (b) => P.open('grn', { id: b.dataset.grn }));
    wire(box, '[data-item]', (b) => P.open('inventory', { id: b.dataset.item }));
  }

  /* ================================================================== PURCHASE REQUESTS */
  async function panePr(P, box) {
    if (P.st.params.id) return prDetail(P, box, P.st.params.id);
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/requests?${listQ(P, { tab, department: f.department, priority: f.priority })}`);
    box.innerHTML = `${tabs(d.tabs, d.counts, tab, 'prtab')}
      ${fbar(P, [sField(P, 'PR, item, requester, linked request…'), field('Department', `<select name="department">${opt(d.departments, f.department, 'All departments')}</select>`), field('Priority', `<select name="priority">${opt([['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal'], ['low', 'Low']], f.priority, 'All priorities')}</select>`), ...dField(P)])}
      ${d.can_create ? `<div class="prod-bar">${btn('data-newpr', '+ New purchase request', 'btn-primary')}<span class="prod-mute">Stock is checked first: only the shortage is purchased.</span></div>` : ''}
      ${d.rows.length ? table(['PR', 'Department', 'Requested by', 'Item', 'Qty', 'Shortage', 'Priority', 'Status', 'PO', ''], d.rows.map((r) => `<tr>
        <td>${link(`data-pr="${esc(r.id)}"`, r.id)}<br><small>${fmtD(r.requested_at)}</small></td><td>${esc(r.department)}</td><td>${esc(r.requested_by || '—')}</td><td>${esc(r.item)}${r.linked ? `<br><small class="prod-mute">${esc(r.linked)}</small>` : ''}</td>
        <td>${n(r.qty)}</td><td>${r.shortage ? pill(n(r.shortage), 'amber') : '0'}</td><td>${pill(r.priority, PRI[r.priority])}</td><td>${stPill(r.status, r.status_label)}</td><td>${r.po ? link(`data-po="${esc(r.po.id)}"`, r.po.id) : '—'}</td>
        <td>${prActions(r)}</td></tr>`)) : empty('No purchase requests for these filters.')}${pager(d)}`;
    wire(box, '[data-prtab]', (b) => setTab(P, 'tab', b.dataset.prtab));
    bindF(P, box); wireRefs(P, box); wirePrActions(P, box);
    wire(box, '[data-newpr]', () => newPr(P));
  }
  const prActions = (r) => [
    r.can_decide ? btn(`data-prdec="${esc(r.id)}|approve"`, 'Approve', 'btn-primary') + btn(`data-prdec="${esc(r.id)}|reject"`, 'Reject') : '',
    r.can_edit && r.raw_status === 'draft' ? btn(`data-prsub="${esc(r.id)}"`, 'Submit for approval') : '',
    r.can_edit && r.raw_status === 'approved' && !r.po ? btn(`data-prpo="${esc(r.id)}"`, 'Create PO') : '',
    r.can_edit && ['draft', 'submitted', 'approved'].includes(r.raw_status) && !r.po ? btn(`data-prcancel="${esc(r.id)}"`, 'Cancel') : '',
  ].join('');
  function wirePrActions(P, box) {
    wire(box, '[data-prdec]', async (b) => {
      const [id, decision] = b.dataset.prdec.split('|');
      const v = decision === 'reject' ? await reasonAsk(`Reject ${id}`, 'Reason for rejecting', 5) : { note: '' };
      if (v) act(() => call('POST', `/purchase-panel/requests/${encodeURIComponent(id)}/decision`, { decision, note: v.note }), decision === 'approve' ? 'Approved' : 'Rejected', () => P.render());
    });
    wire(box, '[data-prsub]', (b) => act(() => call('POST', `/purchase-panel/requests/${encodeURIComponent(b.dataset.prsub)}/submit`), 'Sent for approval', () => P.render()));
    wire(box, '[data-prcancel]', async (b) => { const v = await reasonAsk(`Cancel ${b.dataset.prcancel}`, 'Why is it cancelled', 5); if (v) act(() => call('POST', `/purchase-panel/requests/${encodeURIComponent(b.dataset.prcancel)}/cancel`, { reason: v.note }), 'Cancelled', () => P.render()); });
    wire(box, '[data-prpo]', (b) => { P.open('orders'); setTimeout(() => newPo(P, b.dataset.prpo), 80); });
  }
  async function prDetail(P, box, id) {
    const r = await api(`${B}/requests/${encodeURIComponent(id)}`);
    const price = r.lines.some((l) => l.est_price !== undefined);
    box.innerHTML = `<div class="prod-bar">${back('Purchase requests')}</div>
      <section class="card tp-box"><h3>${esc(r.id)} · ${stPill(r.status, r.status_label)} ${pill(r.priority, PRI[r.priority])}</h3>
        <ul class="tp-kv"><li>Department <b>${esc(r.department)}</b></li><li>Requested by <b>${esc(r.requested_by || '—')}</b> <small>${fmtMs(r.requested_at)}</small></li><li>Needed by <b>${fmtD(r.needed_by)}</b></li>
          <li>Linked request / order <b>${esc(r.linked || '—')}</b></li><li>Reason <b>${esc(r.reason || '—')}</b></li>${r.decided_by ? `<li>Decision <b>${esc(r.decided_by)}</b> <small>${fmtMs(r.decided_at)} ${esc(r.decision_note || '')}</small></li>` : ''}
          ${r.po ? `<li>Purchase order ${link(`data-po="${esc(r.po.id)}"`, r.po.id)} <b>${esc(r.po.status_label)}</b></li>` : ''}</ul>
        <div class="prod-bar">${prActions(r)}</div></section>
      <section class="card tp-box"><h3>Items</h3>${table(['Code', 'Item', 'Qty', 'Unit', 'Available now', 'Shortage', ...(price ? ['Estimated price'] : []), 'Notes'], r.lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.description)}</td><td>${n(l.qty)}</td><td>${esc(l.unit)}</td><td>${l.available == null ? '—' : n(l.available)}</td><td>${l.shortage ? pill(n(l.shortage), 'amber') : '0'}</td>${price ? `<td>${money(l.est_price)}</td>` : ''}<td>${esc(l.notes || l.spare_request_id || '')}</td></tr>`))}</section>
      <div class="tp-grid">${historyBlock(r.history)}${docsBlock(r.documents, 'pr', r.id, r.can_edit)}</div>`;
    wire(box, '[data-back]', () => P.open('requests'));
    wireRefs(P, box); wirePrActions(P, box); bindDocs(P, box);
  }
  function lineRow(it, i) {
    return `<tr data-line="${i}"><td><select name="part_${i}" aria-label="Item ${i + 1}">${opt(it.items.map((p) => [p.id, `${p.name} (${p.sku || p.id})`]), '', 'Choose item…')}</select></td>
      <td><input name="qty_${i}" type="number" min="1" step="1" aria-label="Quantity ${i + 1}" style="width:80px"></td><td data-chk="${i}" class="prod-mute">—</td>
      <td><input name="price_${i}" type="number" min="0" step="0.01" aria-label="Estimated price ${i + 1}" style="width:100px"></td><td>${btn(`data-rm="${i}"`, 'Remove')}</td></tr>`;
  }
  async function newPr(P, preset) {
    const it = await items(true); let count = 1; const checks = {};
    const inner = `<div class="pur-form-grid">${field('Department / source', `<select name="source">${opt([['manual', 'Other / Stores'], ['production', 'Production'], ['service', 'Service'], ['reorder', 'Low stock (reorder)']], (preset && preset.source) || 'manual')}</select>`)}
      ${field('Priority', `<select name="priority">${opt([['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent'], ['low', 'Low']], 'normal')}</select>`)}${field('Needed by', '<input type="date" name="needed_by">')}</div>
      ${field('Reason / purpose *', `<textarea name="reason" rows="2" required minlength="5">${esc((preset && preset.reason) || '')}</textarea>`)}
      <div class="prod-table-wrap"><table class="prod-table prod-table-flat tp-table"><thead><tr><th>Item</th><th>Quantity</th><th>Stock check</th><th>Est. price (each)</th><th></th></tr></thead><tbody data-lines>${lineRow(it, 0)}</tbody></table></div>
      ${btn('data-addline', '+ Add item')}
      <label class="prod-f pur-check"><input type="checkbox" name="submit" checked> Send for approval now (otherwise saved as draft)</label>
      <div data-dup hidden class="prod-status prod-status-warn" role="alert"></div>`;
    const res = await bigForm('New purchase request', inner, 'Save request', async (form) => {
      const reason = form.elements.reason.value.trim(); if (reason.length < 5) throw new Error('Give the reason (at least 5 characters)');
      const lines = [...form.querySelectorAll('[data-line]')].map((tr) => { const i = tr.dataset.line; const pid = form.elements[`part_${i}`].value; const qty = Number(form.elements[`qty_${i}`].value); const pr = form.elements[`price_${i}`].value; return pid ? { part_id: pid, qty, est_price: pr === '' ? undefined : Number(pr), spare_request_id: preset && preset.spare_request_id ? preset.spare_request_id : undefined } : null; }).filter(Boolean);
      if (!lines.length) throw new Error('Add at least one item');
      if (lines.some((l) => !Number.isInteger(l.qty) || l.qty <= 0)) throw new Error('Each quantity must be a whole number above zero');
      const body = { source: form.elements.source.value, priority: form.elements.priority.value, needed_by: form.elements.needed_by.value, reason, lines, submit: form.elements.submit.checked };
      const dupBox = form.querySelector('[data-dup]');
      if (dupBox.dataset.confirm === '1') { const why = form.elements.dup_reason ? form.elements.dup_reason.value.trim() : ''; if (why.length < 5) throw new Error('Say why a second request is needed (at least 5 characters)'); body.confirm_duplicate = true; body.duplicate_reason = why; }
      try { return await call('POST', `${B}/requests`, body); } catch (e) {
        if (e.data && e.data.code === 'PR_DUPLICATE') { dupBox.hidden = false; dupBox.dataset.confirm = '1'; dupBox.innerHTML = `${esc(e.message)}<br>${field('This is a separate need because *', '<input name="dup_reason" minlength="5">')}`; throw new Error('Possible duplicate: confirm with a reason, then save again'); }
        throw e;
      }
    }, (form) => {
      const tbody = form.querySelector('[data-lines]');
      const check = async (i) => {
        const pid = form.elements[`part_${i}`].value; const qty = Number(form.elements[`qty_${i}`].value) || 0; const cell = form.querySelector(`[data-chk="${i}"]`);
        if (!pid) { cell.textContent = '—'; return; }
        try { const c = await api(`${B}/stock-check?${qs({ part_id: pid, qty })}`); checks[i] = c;
          cell.innerHTML = `Available ${n(c.available)} ${esc(c.unit || '')}${c.reserved ? ` (${n(c.reserved)} reserved)` : ''}${c.on_order ? `, on order ${n(c.on_order)}` : ''}<br>${c.shortage > 0 ? `${pill(`Shortage ${n(c.shortage)}`, 'amber')} ${btn(`data-useshort="${i}"`, 'Use shortage')}` : qty ? pill('Enough in stock: no purchase needed', 'green') : ''}${c.open_requests.length ? `<br>${pill(`Open: ${c.open_requests.map((x) => x.id).join(', ')}`, 'red')}` : ''}`;
          const u = cell.querySelector('[data-useshort]'); if (u) u.onclick = () => { form.elements[`qty_${i}`].value = c.shortage; check(i); };
        } catch (e) { cell.textContent = errText(e); }
      };
      const bindRow = (i) => { ['part_', 'qty_'].forEach((p) => { const el = form.elements[`${p}${i}`]; if (el) el.onchange = () => check(i); }); const rm = form.querySelector(`[data-rm="${i}"]`); if (rm) rm.onclick = () => { if (form.querySelectorAll('[data-line]').length > 1) rm.closest('tr').remove(); }; };
      bindRow(0);
      if (preset && preset.part_id) { form.elements.part_0.value = preset.part_id; form.elements.qty_0.value = preset.qty || ''; check(0); }
      form.querySelector('[data-addline]').onclick = () => { const i = count++; tbody.insertAdjacentHTML('beforeend', lineRow(it, i)); bindRow(i); };
    });
    if (res) { say(`${res.id} saved`); P.open('requests', { id: res.id }); }
  }

  /* ================================================================== PURCHASE ORDERS + SUPPLIERS */
  async function panePo(P, box) {
    const f = F(P);
    if (P.st.params.id) return poDetail(P, box, P.st.params.id);
    const view = f.view === 'suppliers' ? 'suppliers' : 'orders';
    const head = tabs({ orders: 'Purchase orders', suppliers: 'Suppliers' }, null, view, 'poview');
    if (view === 'suppliers') return suppliers(P, box, head);
    const tab = f.tab || 'all';
    const d = await api(`${B}/orders?${listQ(P, { tab, vendor: f.vendor, late: f.late })}`);
    const s = d.summary;
    box.innerHTML = `${head}<div class="tp-cards tp-cards-5">${[['all', 'Total POs', s.total], ['approved', 'Approved / issued', s.approved], ['partly_received', 'Partially received', s.partly], ['received', 'Fully received', s.received], ['late', 'Overdue deliveries', s.late]].map(([k, l, v]) => `<button type="button" class="tp-card${(k === 'late' ? f.late === '1' : tab === k && f.late !== '1') ? ' on' : ''}" data-pocard="${k}"><span class="tp-card-l">${l}</span><span class="tp-card-v">${n(v)}</span></button>`).join('')}</div>
      ${tabs(d.tabs, d.counts, tab, 'potab')}
      ${fbar(P, [sField(P, 'PO, supplier, item, PR…'), field('Supplier', `<select name="vendor">${opt(d.vendors.map((v) => [v.id, v.name]), f.vendor, 'All suppliers')}</select>`), ...dField(P)])}
      ${f.late === '1' ? `<p class="tp-note">Showing overdue deliveries only. ${btn('data-nolate', 'Show all')}</p>` : ''}
      ${d.can_create ? `<div class="prod-bar">${d.approved_prs.length ? btn('data-newpo', '+ Create purchase order', 'btn-primary') : '<span class="prod-mute">A purchase order is raised from an approved purchase request: none is waiting.</span>'}</div>` : ''}
      ${d.rows.length ? table(['PO', 'Supplier', 'PR', 'Items', 'Ordered / accepted', ...(d.can_see_prices ? ['Total'] : []), 'Expected', 'Delivery', 'Status', ''], d.rows.map((p) => `<tr>
        <td>${link(`data-po="${esc(p.id)}"`, p.id)}<br><small>${fmtD(p.created_at)}${p.revision ? ` · rev ${p.revision}` : ''}</small></td><td>${esc(p.vendor)}</td><td>${p.pr_id ? link(`data-pr="${esc(p.pr_id)}"`, p.pr_id) : '—'}</td>
        <td>${esc(p.lines.map((l) => l.description).slice(0, 2).join(', '))}${p.lines.length > 2 ? ` +${p.lines.length - 2}` : ''}</td><td>${n(p.ordered)} / ${n(p.accepted)}</td>${d.can_see_prices ? `<td>${money(p.total)}</td>` : ''}
        <td>${fmtD(p.expected_date)}</td><td>${p.late ? pill('Overdue', 'red') : esc(p.delivery)}</td><td>${stPill(p.status, p.status_label)}</td><td>${poActions(p, d.can_create)}</td></tr>`)) : empty('No purchase orders for these filters.')}${pager(d)}`;
    wire(box, '[data-poview]', (b) => setTab(P, 'view', b.dataset.poview));
    wire(box, '[data-potab]', (b) => { F(P).late = ''; setTab(P, 'tab', b.dataset.potab); });
    wire(box, '[data-pocard]', (b) => { const k = b.dataset.pocard; if (k === 'late') { F(P).late = '1'; setTab(P, 'tab', 'open'); } else { F(P).late = ''; setTab(P, 'tab', k); } });
    wire(box, '[data-nolate]', () => { F(P).late = ''; P.render(); });
    bindF(P, box); wireRefs(P, box); wirePoActions(P, box, d);
    wire(box, '[data-newpo]', () => newPo(P));
  }
  const poActions = (p, canEdit) => [
    p.can_decide ? btn(`data-podec="${esc(p.id)}|approve"`, 'Approve', 'btn-primary') + btn(`data-podec="${esc(p.id)}|reject"`, 'Reject') : '',
    canEdit && p.status === 'draft' ? btn(`data-posub="${esc(p.id)}"`, 'Submit for approval') : '',
    canEdit && p.status === 'approved' ? btn(`data-posent="${esc(p.id)}"`, 'Mark issued to supplier') : '',
    canEdit && ['sent', 'partly_received'].includes(p.status) ? btn(`data-porecv="${esc(p.id)}"`, 'Receive goods', 'btn-primary') : '',
    ['approved', 'sent', 'partly_received', 'received'].includes(p.status) ? btn(`data-popdf="${esc(p.id)}"`, 'PDF') : '',
    canEdit && ['draft', 'submitted', 'approved'].includes(p.status) ? btn(`data-pocancel="${esc(p.id)}"`, 'Cancel') : '',
  ].join('');
  function wirePoActions(P, box) {
    wire(box, '[data-podec]', async (b) => {
      const [id, decision] = b.dataset.podec.split('|');
      const v = decision === 'reject' ? await reasonAsk(`Reject ${id}`, 'Reason for rejecting', 5) : { note: '' };
      if (v) act(() => call('POST', `/purchase-panel/orders/${encodeURIComponent(id)}/decision`, { decision, note: v.note }), decision === 'approve' ? 'Approved' : 'Rejected', () => P.render());
    });
    wire(box, '[data-posub]', (b) => act(() => call('POST', `/purchase-panel/orders/${encodeURIComponent(b.dataset.posub)}/submit`), 'Sent for approval', () => P.render()));
    wire(box, '[data-posent]', async (b) => { const v = await ask(`Issue ${b.dataset.posent} to the supplier`, [{ name: 'ok', label: 'Confirm the purchase order has been sent to the supplier by you (nothing is e-mailed from the CRM)', type: 'select', options: [['yes', 'Yes, it has been sent']], required: true }], 'Confirm'); if (v) act(() => call('POST', `/purchase-panel/orders/${encodeURIComponent(b.dataset.posent)}/sent`), 'Marked as issued', () => P.render()); });
    wire(box, '[data-pocancel]', async (b) => { const v = await reasonAsk(`Cancel ${b.dataset.pocancel}`, 'Why is it cancelled', 5); if (v) act(() => call('POST', `/purchase-panel/orders/${encodeURIComponent(b.dataset.pocancel)}/cancel`, { reason: v.note }), 'Cancelled', () => P.render()); });
    wire(box, '[data-popdf]', (b) => openPdf(`${B}/orders/${encodeURIComponent(b.dataset.popdf)}/pdf`));
    wire(box, '[data-porecv]', (b) => receiveGoods(P, b.dataset.porecv));
  }
  async function poDetail(P, box, id) {
    const p = await api(`${B}/orders/${encodeURIComponent(id)}`);
    const price = p.total !== undefined;
    const canEdit = p.can_amend || ['draft', 'approved', 'sent', 'partly_received'].includes(p.status);
    box.innerHTML = `<div class="prod-bar">${back('Purchase orders')}</div>
      <section class="card tp-box"><h3>${esc(p.id)}${p.revision ? ` · revision ${p.revision}` : ''} · ${stPill(p.status, p.status_label)} ${p.late ? pill('Delivery overdue', 'red') : ''}</h3>
        <ul class="tp-kv"><li>Supplier <b>${esc(p.vendor)}</b></li><li>Purchase request ${p.pr_id ? link(`data-pr="${esc(p.pr_id)}"`, p.pr_id) : '—'}</li><li>Raised by <b>${esc(p.created_by || '—')}</b> <small>${fmtMs(p.created_at)}</small></li>
          <li>Expected delivery <b>${fmtD(p.expected_date)}</b></li><li>Issued to supplier <b>${fmtD(p.sent_at)}</b></li>${p.decided_by ? `<li>Decision <b>${esc(p.decided_by)}</b> <small>${fmtMs(p.decided_at)} ${esc(p.decision_note || '')}</small></li>` : ''}
          <li>Terms <b>${esc(p.terms || '—')}</b></li>${p.payment_terms !== undefined ? `<li>Payment terms <b>${esc(p.payment_terms || '—')}</b></li>` : ''}
          <li>Goods receipts <b>${p.grns.length ? p.grns.map((g) => link(`data-grn="${esc(g)}"`, g)).join(' ') : 'None yet'}</b></li></ul>
        <div class="prod-bar">${poActions(p, canEdit)}${p.can_amend ? btn('data-amend', 'Amend PO') : ''}</div></section>
      <section class="card tp-box"><h3>Items</h3>${table(['Code', 'Item', 'Unit', 'Ordered', 'Received', 'Accepted', 'Pending', ...(price ? ['Price', 'Tax %', 'Amount', 'Tax'] : [])], p.lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.description)}</td><td>${esc(l.unit)}</td><td>${n(l.qty)}</td><td>${n(l.received)}</td><td>${n(l.accepted)}</td><td>${n(l.pending)}</td>${price ? `<td>${money(l.unit_price)}</td><td>${l.tax_pct == null ? '—' : esc(l.tax_pct)}</td><td>${money(l.amount)}</td><td>${money(l.tax)}</td>` : ''}</tr>`))}
        ${price ? `<ul class="tp-kv pur-totals"><li>Subtotal <b>${money(p.subtotal)}</b></li><li>Tax (GST) <b>${money(p.tax)}</b></li><li>Total <b>${money(p.total)}</b></li></ul>` : '<p class="prod-mute">Supplier prices are shown only with the purchase price right.</p>'}</section>
      ${p.amendments.length ? `<section class="card tp-box"><h3>Amendments</h3>${table(['Revision', 'When', 'By', 'Reason', 'Before', 'After'], p.amendments.map((a) => `<tr><td>${a.revision}</td><td>${fmtMs(a.at)}</td><td>${esc(a.by || '')}</td><td>${esc(a.reason)}</td><td><small>${esc(amendText(a.before))}</small></td><td><small>${esc(amendText(a.after))}</small></td></tr>`))}</section>` : ''}
      ${p.bills ? `<section class="card tp-box"><h3>Supplier bills (Accounts)</h3>${p.bills.length ? table(['GRN', 'Bill no', 'Bill date', 'Amount'], p.bills.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.bill_no)}</td><td>${fmtD(x.bill_date)}</td><td>${money(x.bill_amount)}</td></tr>`)) : empty('No bill recorded yet.')}</section>` : ''}
      <div class="tp-grid">${historyBlock(p.history)}${docsBlock(p.documents, 'po', p.id, canEdit)}</div>`;
    wire(box, '[data-back]', () => P.open('orders'));
    wireRefs(P, box); wirePoActions(P, box); bindDocs(P, box);
    wire(box, '[data-amend]', () => amendPo(P, p));
  }
  const amendText = (s) => [s.expected_date ? `Expected ${fmtD(s.expected_date)}` : '', ...(s.lines || []).map((l) => `${l.description}: ${l.qty}${l.unit_price != null ? ` @ ${l.unit_price}` : ''}${l.tax_pct != null ? ` +${l.tax_pct}%` : ''}`)].filter(Boolean).join('; ');
  async function amendPo(P, p) {
    const price = p.total !== undefined;
    const inner = `${table(['Item', 'Quantity', ...(price ? ['Price (each)', 'Tax %'] : [])], p.lines.map((l) => `<tr><td>${esc(l.description)}</td><td><input type="number" name="q_${l.id}" value="${esc(l.qty)}" min="1" style="width:80px"></td>${price ? `<td><input type="number" step="0.01" min="0" name="p_${l.id}" value="${esc(l.unit_price == null ? '' : l.unit_price)}" style="width:100px"></td><td><input type="number" step="0.01" min="0" max="100" name="t_${l.id}" value="${esc(l.tax_pct == null ? '' : l.tax_pct)}" style="width:70px"></td>` : ''}</tr>`))}
      <div class="pur-form-grid">${field('Expected delivery', `<input type="date" name="expected_date" value="${p.expected_date ? new Date(p.expected_date + 5.5 * 3600000).toISOString().slice(0, 10) : ''}">`)}${field('Terms', `<input name="terms" value="${esc(p.terms || '')}">`)}</div>
      ${field('Reason for the amendment *', '<textarea name="reason" rows="2" minlength="5" required></textarea>')}<p class="prod-mute">The PO goes back for approval; the old and new terms are kept.</p>`;
    const res = await bigForm(`Amend ${p.id}`, inner, 'Save amendment', (form) => {
      const lines = p.lines.map((l) => ({ id: l.id, qty: form.elements[`q_${l.id}`].value, ...(price ? { unit_price: form.elements[`p_${l.id}`].value, tax_pct: form.elements[`t_${l.id}`].value } : {}) }));
      return call('POST', `${B}/orders/${encodeURIComponent(p.id)}/amend`, { lines, expected_date: form.elements.expected_date.value, terms: form.elements.terms.value, reason: form.elements.reason.value.trim() });
    });
    if (res) { say('Amendment saved: approval needed again'); P.render(); }
  }
  async function newPo(P, prId) {
    const d = await api(`${B}/orders?size=1`);
    if (!d.approved_prs.length) { say('No approved purchase request is waiting for a PO', true); return; }
    const vendors = d.vendors.filter((v) => v.status === 'active');
    const price = d.can_see_prices;
    const lineTable = (pr) => (pr ? table(['Item', 'Requested', 'Order qty', ...(price ? ['Price (each)', 'Tax % (GST)'] : [])], pr.lines.map((l) => `<tr><td>${esc(l.description)}<br><small>${esc(l.code)}</small></td><td>${n(l.qty)} ${esc(l.unit)}</td><td><input type="number" min="1" max="${esc(l.qty)}" name="q_${l.id}" value="${esc(l.qty)}" style="width:80px"></td>${price ? `<td><input type="number" min="0" step="0.01" name="p_${l.id}" value="${esc(l.est_price == null ? '' : l.est_price)}" style="width:100px"></td><td><input type="number" min="0" max="100" step="0.01" name="t_${l.id}" value="18" style="width:70px"></td>` : ''}</tr>`)) : '');
    const inner = `<div class="pur-form-grid">${field('Approved purchase request *', `<select name="pr_id" required>${opt(d.approved_prs.map((r) => [r.id, `${r.id} · ${r.item} · ${r.department}`]), prId || d.approved_prs[0].id)}</select>`)}
      ${field('Supplier *', `<select name="vendor_id" required>${opt(vendors.map((v) => [v.id, v.name]), '', 'Choose supplier…')}</select>`)}${field('Expected delivery *', '<input type="date" name="expected_date" required>')}</div>
      <div data-polines></div>${price ? '<ul class="tp-kv pur-totals" data-tot></ul>' : '<p class="prod-mute">Prices are entered by colleagues with the purchase price right.</p>'}
      ${field('Terms (delivery, payment as agreed)', '<textarea name="terms" rows="2"></textarea>')}
      <label class="prod-f pur-check"><input type="checkbox" name="submit" checked> Send for approval now</label>
      ${vendors.length ? '' : '<p class="prod-status prod-status-warn">No active supplier yet: add one in the Suppliers tab first.</p>'}`;
    const res = await bigForm('Create purchase order', inner, 'Save purchase order', (form) => {
      const pr = d.approved_prs.find((x) => x.id === form.elements.pr_id.value);
      if (!form.elements.vendor_id.value) throw new Error('Choose the supplier');
      if (!form.elements.expected_date.value) throw new Error('Enter the expected delivery date');
      const lines = pr.lines.map((l) => ({ pr_line_id: l.id, qty: Number(form.elements[`q_${l.id}`].value), ...(price ? { unit_price: form.elements[`p_${l.id}`].value === '' ? undefined : Number(form.elements[`p_${l.id}`].value), tax_pct: Number(form.elements[`t_${l.id}`].value) || 0 } : {}) }));
      return call('POST', '/purchase-panel/orders', { pr_id: pr.id, vendor_id: form.elements.vendor_id.value, expected_date: form.elements.expected_date.value, terms: form.elements.terms.value, lines, submit: form.elements.submit.checked });
    }, (form) => {
      const draw = () => { const pr = d.approved_prs.find((x) => x.id === form.elements.pr_id.value); form.querySelector('[data-polines]').innerHTML = lineTable(pr); total(); form.querySelectorAll('[data-polines] input').forEach((i) => { i.oninput = total; }); };
      const total = () => {
        const t = form.querySelector('[data-tot]'); if (!t) return; const pr = d.approved_prs.find((x) => x.id === form.elements.pr_id.value); let sub = 0; let tax = 0;
        pr.lines.forEach((l) => { const q = Number(form.elements[`q_${l.id}`].value) || 0; const pz = Number(form.elements[`p_${l.id}`].value) || 0; const tz = Number(form.elements[`t_${l.id}`].value) || 0; sub += q * pz; tax += q * pz * tz / 100; });
        t.innerHTML = `<li>Subtotal <b>${money(Math.round(sub * 100) / 100)}</b></li><li>Tax (GST) <b>${money(Math.round(tax * 100) / 100)}</b></li><li>Total <b>${money(Math.round((sub + tax) * 100) / 100)}</b></li><li class="prod-mute">The server recalculates the totals when saving.</li>`;
      };
      form.elements.pr_id.onchange = draw; draw();
    });
    if (res) { say(`${res.id} saved`); P.open('orders', { id: res.id }); }
  }
  async function suppliers(P, box, head) {
    const [d, po] = await Promise.all([api('/purchase-panel/vendors'), api(`${B}/orders?size=1`)]);
    const s = (F(P).search || '').toLowerCase();
    const rows = d.items.filter((v) => !s || [v.name, v.code, v.categories, v.city, v.state, v.gstin].filter(Boolean).join(' ').toLowerCase().includes(s));
    const size = 15; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    const canEdit = !!po.can_create;
    box.innerHTML = `${head}${fbar(P, [sField(P, 'Supplier, code, category, city, GSTIN…')])}
      <div class="prod-bar">${canEdit ? btn('data-addv', '+ Add supplier', 'btn-primary') : ''}${btn('data-supperf', 'Supplier performance report')}<span class="prod-mute">Bank details and payment terms are kept with Accounts / the Super Admin.</span></div>
      ${rows.length ? table(['Code', 'Supplier', 'Contact', 'Phone / e-mail', 'GSTIN', 'Categories', 'Place', 'Lead time', 'Status', ''], rows.slice((pg - 1) * size, pg * size).map((v) => `<tr><td>${esc(v.code || '—')}</td><td>${esc(v.name)}</td><td>${esc(v.contact_person || '—')}</td><td>${esc(v.phone || '')}<br><small>${esc(v.email || '')}</small></td><td>${esc(v.gstin || '—')}</td><td>${esc(v.categories || '—')}</td><td>${esc([v.city, v.state].filter(Boolean).join(', ') || '—')}</td><td>${v.lead_time_days != null ? `${n(v.lead_time_days)} days` : '—'}</td><td>${pill(v.status === 'active' ? 'Active' : 'Inactive', v.status === 'active' ? 'green' : 'slate')}</td><td>${canEdit ? btn(`data-editv="${esc(v.id)}"`, 'Edit') : ''}</td></tr>`)) : empty('No suppliers yet.')}${pager({ total: rows.length, page: pg, size })}`;
    wire(box, '[data-poview]', (b) => setTab(P, 'view', b.dataset.poview));
    bindF(P, box);
    wire(box, '[data-supperf]', () => { P.st.fs = P.st.fs || {}; P.st.fs.reports = { kind: 'supplier_performance' }; P.open('reports'); });
    const vfields = (v) => [{ name: 'name', label: 'Supplier name', required: true, value: v.name }, { name: 'code', label: 'Code', value: v.code }, { name: 'contact_person', label: 'Contact person', value: v.contact_person }, { name: 'phone', label: 'Phone', value: v.phone },
      { name: 'email', label: 'E-mail', value: v.email }, { name: 'gstin', label: 'GSTIN', value: v.gstin }, { name: 'categories', label: 'Supplied categories', value: v.categories }, { name: 'address', label: 'Address', value: v.address }, { name: 'city', label: 'City', value: v.city },
      { name: 'state', label: 'State', value: v.state }, { name: 'lead_time_days', label: 'Lead time (days)', type: 'number', value: v.lead_time_days }, { name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']], value: v.status || 'active', required: true }];
    wire(box, '[data-addv]', async () => { const v = await ask('Add supplier', vfields({}), 'Add'); if (v) act(() => call('POST', '/purchase-panel/vendors', v), 'Supplier added', () => P.render()); });
    wire(box, '[data-editv]', async (b) => { const cur = d.items.find((x) => x.id === b.dataset.editv) || {}; const v = await ask(`Edit ${cur.name}`, vfields(cur), 'Save'); if (v) act(() => call('PATCH', `/purchase-panel/vendors/${encodeURIComponent(cur.id)}`, v), 'Supplier saved', () => P.render()); });
  }

  /* ================================================================== GRN / GOODS RECEIPT */
  async function paneGrn(P, box) {
    if (P.st.params.id) return grnDetail(P, box, P.st.params.id);
    const f = F(P); const view = ['awaiting', 'discrepancies'].includes(f.view) ? f.view : 'receipts'; const tab = f.tab || 'all';
    const d = await api(`${B}/grn?${listQ(P, { tab })}`);
    P.st.canEdit = d.can_receive;
    const head = `${tabs({ receipts: 'Goods receipts', awaiting: `Awaiting delivery (${d.awaiting.length})`, discrepancies: 'Short / damaged / excess' }, null, view, 'grnview')}`;
    if (view === 'awaiting') {
      box.innerHTML = `${head}<p class="tp-note">Purchase orders issued to the supplier and not yet fully received. Only accepted quantities enter stock${d.inspection_required ? '; inspection is required before stock' : ''}.${d.excess_pct ? ` Up to ${esc(d.excess_pct)}% above the order can be received; the extra waits for an approver.` : ' Nothing above the ordered quantity can be received.'}</p>
        ${d.awaiting.length ? table(['PO', 'Supplier', 'Expected', 'Items pending', ''], d.awaiting.map((p) => `<tr><td>${link(`data-po="${esc(p.id)}"`, p.id)}</td><td>${esc(p.vendor)}</td><td>${fmtD(p.expected_date)} ${p.late ? pill('Overdue', 'red') : ''}</td><td>${esc(p.lines.filter((l) => l.pending).map((l) => `${l.description}: ${l.pending}`).join('; '))}</td><td>${d.can_receive ? btn(`data-porecv="${esc(p.id)}"`, 'Receive goods', 'btn-primary') : ''}</td></tr>`)) : empty('No purchase order is waiting for delivery.')}`;
      wire(box, '[data-grnview]', (b) => setTab(P, 'view', b.dataset.grnview)); wireRefs(P, box);
      wire(box, '[data-porecv]', (b) => receiveGoods(P, b.dataset.porecv));
      return;
    }
    if (view === 'discrepancies') return discrepancies(P, box, head, d.can_receive);
    box.innerHTML = `${head}${tabs(d.tabs, d.counts, tab, 'grntab')}${fbar(P, [sField(P, 'GRN, PO, supplier, delivery note, item…'), ...dField(P)])}
      ${d.rows.length ? table(['GRN', 'PO', 'Supplier', 'Delivery note', 'Received', 'Accepted', 'Rejected / damaged', 'Inspection', 'Status', ''], d.rows.map((g) => `<tr>
        <td>${link(`data-grn="${esc(g.id)}"`, g.id)}<br><small>${fmtMs(g.received_at)}</small></td><td>${link(`data-po="${esc(g.po_id)}"`, g.po_id)}</td><td>${esc(g.vendor)}</td><td>${esc(g.reference || '—')}</td>
        <td>${n(g.received)}</td><td>${n(g.accepted)}</td><td>${g.rejected ? pill(n(g.rejected), 'red') : '0'}</td><td>${g.inspection === 'Inspected' ? esc(g.inspection) : pill(g.inspection, 'amber')}</td>
        <td>${pill(g.status_label, g.has_issue ? 'amber' : g.kind === 'full' ? 'green' : g.kind === 'inspection' ? 'amber' : 'teal')}</td>
        <td>${d.can_receive && g.kind === 'inspection' ? btn(`data-inspect="${esc(g.id)}"`, 'Inspect', 'btn-primary') : ''}${btn(`data-grnpdf="${esc(g.id)}"`, 'Print')}</td></tr>`)) : empty('No goods receipts for these filters.')}${pager(d)}`;
    wire(box, '[data-grnview]', (b) => setTab(P, 'view', b.dataset.grnview));
    wire(box, '[data-grntab]', (b) => setTab(P, 'tab', b.dataset.grntab));
    bindF(P, box); wireRefs(P, box);
    wire(box, '[data-inspect]', (b) => inspectGrn(P, b.dataset.inspect));
    wire(box, '[data-grnpdf]', (b) => openPdf(`${B}/grn/${encodeURIComponent(b.dataset.grnpdf)}/pdf`));
  }
  async function receiveGoods(P, poId) {
    const [p, g] = await Promise.all([api(`${B}/orders/${encodeURIComponent(poId)}`), api(`${B}/grn?size=1`)]);
    const lines = p.lines.filter((l) => l.pending > 0);
    if (!lines.length) { say('Nothing is pending on this purchase order', true); return; }
    const inner = `<p class="tp-note">${esc(p.id)} · ${esc(p.vendor)}. Enter what arrived. Accepted goods enter stock now${g.inspection_required ? ' (inspection is required: goods wait for inspection)' : ''}; damaged or rejected goods never enter stock and stay due from the supplier.</p>
      <div class="pur-form-grid">${field('Delivery note / challan no.', '<input name="reference" maxlength="80">')}${g.inspection_required ? '' : '<label class="prod-f pur-check"><input type="checkbox" name="inspect_later"> Inspect later (goods wait, not in stock yet)</label>'}</div>
      ${table(['Item', 'Pending', 'Received', 'Accepted', 'Damaged', 'Batch / serial', 'Store', 'Remarks'], lines.map((l) => `<tr><td>${esc(l.description)}<br><small>${esc(l.code)}</small></td><td>${n(l.pending)}</td>
        <td><input type="number" min="0" name="r_${l.id}" style="width:70px" aria-label="Received ${esc(l.description)}"></td><td><input type="number" min="0" name="a_${l.id}" style="width:70px" placeholder="all" aria-label="Accepted"></td><td><input type="number" min="0" name="d_${l.id}" style="width:70px" aria-label="Damaged"></td>
        <td><input name="b_${l.id}" style="width:100px" aria-label="Batch"></td><td><select name="l_${l.id}" aria-label="Store">${opt(g.locations, g.locations[0])}</select></td><td><input name="m_${l.id}" aria-label="Remarks"></td></tr>`))}
      ${field('Notes', '<textarea name="notes" rows="2"></textarea>')}`;
    const ck = key();
    const res = await bigForm(`Receive goods · ${p.id}`, inner, 'Save goods receipt', (form) => {
      const body = { reference: form.elements.reference.value, notes: form.elements.notes.value, client_key: ck, inspect_later: form.elements.inspect_later ? form.elements.inspect_later.checked : false,
        lines: lines.map((l) => ({ po_line_id: l.id, received: form.elements[`r_${l.id}`].value, accepted: form.elements[`a_${l.id}`].value, damaged: form.elements[`d_${l.id}`].value, batch: form.elements[`b_${l.id}`].value, location: form.elements[`l_${l.id}`].value, remarks: form.elements[`m_${l.id}`].value })).filter((x) => x.received !== '' && Number(x.received) > 0) };
      if (!body.lines.length) throw new Error('Enter the quantity received for at least one item');
      return call('POST', `${B}/orders/${encodeURIComponent(p.id)}/receive`, body);
    });
    if (res) { say(`${res.id} recorded${res.duplicate ? ' (already saved)' : ''}`); P.open('grn', { id: res.id }); }
  }
  async function inspectGrn(P, id) {
    const g = await api(`${B}/grn/${encodeURIComponent(id)}`);
    const pend = g.lines.filter((l) => l.status === 'pending_inspection');
    const inner = `<p class="tp-note">Accepted quantities enter stock; damaged or rejected ones are recorded against the supplier.</p>${table(['Item', 'Received', 'Accepted', 'Damaged', 'Remarks'], pend.map((l) => `<tr><td>${esc(l.description)}</td><td>${n(l.received)}</td><td><input type="number" min="0" max="${esc(l.received)}" name="a_${l.id}" value="${esc(l.received)}" style="width:70px"></td><td><input type="number" min="0" name="d_${l.id}" style="width:70px"></td><td><input name="m_${l.id}"></td></tr>`))}`;
    const res = await bigForm(`Inspect ${g.id}`, inner, 'Save inspection', (form) => call('POST', `${B}/grn/${encodeURIComponent(g.id)}/inspect`, { lines: pend.map((l) => ({ line_id: l.id, accepted: form.elements[`a_${l.id}`].value, damaged: form.elements[`d_${l.id}`].value, remarks: form.elements[`m_${l.id}`].value })) }));
    if (res) { say('Inspection saved'); P.open('grn', { id: g.id }); }
  }
  async function grnDetail(P, box, id) {
    const g = await api(`${B}/grn/${encodeURIComponent(id)}`);
    const price = g.value !== undefined;
    box.innerHTML = `<div class="prod-bar">${back('Goods receipts')}</div>
      <section class="card tp-box"><h3>${esc(g.id)} · ${pill(g.status_label, g.has_issue ? 'amber' : 'green')}</h3>
        <ul class="tp-kv"><li>Purchase order ${link(`data-po="${esc(g.po_id)}"`, g.po_id)}</li><li>Supplier <b>${esc(g.vendor)}</b></li><li>Delivery note <b>${esc(g.reference || '—')}</b></li><li>Received by <b>${esc(g.received_by || '—')}</b> <small>${fmtMs(g.received_at)}</small></li>
          <li>Inspection <b>${esc(g.inspection)}</b>${g.inspected_by ? ` <small>${esc(g.inspected_by)} ${fmtMs(g.inspected_at)}</small>` : ''}</li>${price ? `<li>Accepted value <b>${money(g.value)}</b></li>` : ''}${g.bill_no !== undefined ? `<li>Supplier bill (Accounts) <b>${esc(g.bill_no || 'Not recorded yet')}</b></li>` : ''}</ul>
        <div class="prod-bar">${P.st.canEdit !== false && g.kind === 'inspection' ? btn(`data-inspect="${esc(g.id)}"`, 'Inspect', 'btn-primary') : ''}${btn(`data-grnpdf="${esc(g.id)}"`, 'Print GRN')}</div></section>
      <section class="card tp-box"><h3>Items</h3>${table(['Code', 'Item', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Damaged', 'Batch / serial', 'Store', 'Status', 'Remarks'], g.lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.description)}</td><td>${n(l.ordered)}</td><td>${n(l.received)}</td><td>${n(l.accepted)}</td><td>${n(l.rejected)}</td><td>${n(l.damaged)}</td><td>${esc([l.batch, l.serial].filter(Boolean).join(' / ') || '—')}</td><td>${esc(l.location || '—')}</td><td>${esc(l.status === 'pending_inspection' ? 'Waiting for inspection' : 'Accepted')}</td><td>${esc(l.remarks || '')}</td></tr>`))}</section>
      ${g.discrepancies.length ? `<section class="card tp-box"><h3>Short / damaged / excess</h3>${table(['Kind', 'Quantity', 'Status', 'Decision', ''], g.discrepancies.map((x) => `<tr><td>${esc(x.kind)}</td><td>${n(x.qty)}</td><td>${x.status === 'open' ? pill('Open', 'amber') : pill('Resolved', 'green')}</td><td>${esc(x.resolution || '—')}</td><td>${x.status === 'open' ? discButtons(x) : ''}</td></tr>`))}</section>` : ''}
      <section class="card tp-box"><h3>Stock posted</h3>${g.movements.length ? table(['When', 'Item', 'Quantity', 'Balance after', 'Store'], g.movements.map((m) => `<tr><td>${fmtMs(m.created_at)}</td><td>${esc(m.part_id)}</td><td>+${n(m.qty)}</td><td>${n(m.balance_after)}</td><td>${esc(m.location || '—')}</td></tr>`)) : empty('Nothing has entered stock from this receipt yet.')}</section>
      <div class="tp-grid">${historyBlock(g.history)}${docsBlock(g.documents, 'grn', g.id, P.st.canEdit !== false)}</div>`;
    wire(box, '[data-back]', () => P.open('grn'));
    wireRefs(P, box); bindDocs(P, box); wireDisc(P, box);
    wire(box, '[data-inspect]', (b) => inspectGrn(P, b.dataset.inspect));
    wire(box, '[data-grnpdf]', (b) => openPdf(`${B}/grn/${encodeURIComponent(b.dataset.grnpdf)}/pdf`));
  }
  const discButtons = (x) => (x.kind === 'excess' ? btn(`data-exc="${x.id}|keep"`, 'Keep (approver)') + btn(`data-exc="${x.id}|return"`, 'Return to supplier') : btn(`data-disc="${x.id}"`, 'Resolve'));
  function wireDisc(P, box) {
    wire(box, '[data-exc]', async (b) => { const [id, action] = b.dataset.exc.split('|'); const v = await reasonAsk(action === 'keep' ? 'Keep the extra quantity in stock' : 'Return the extra quantity to the supplier', 'Note', 5); if (v) act(() => call('POST', `${B}/excess/${id}`, { action, note: v.note }), 'Saved', () => P.render()); });
    wire(box, '[data-disc]', async (b) => {
      const v = await ask('Resolve the discrepancy', [{ name: 'resolution', label: 'Outcome', type: 'select', required: true, options: [['return_to_vendor', 'Returned to vendor'], ['replacement_due', 'Replacement due from vendor'], ['credit_note', 'Credit note from vendor'], ['write_off', 'Written off']] }, { name: 'note', label: 'Note (debit note no., what was agreed)', type: 'textarea', required: true, min: 5 }], 'Save');
      if (v) act(() => call('POST', `/purchase-panel/discrepancies/${b.dataset.disc}/resolve`, v), 'Saved', () => P.render());
    });
  }
  async function discrepancies(P, box, head, canEdit) {
    const st = F(P).dstatus || 'open';
    const d = await api(`/purchase-panel/discrepancies?${qs({ status: st === 'all' ? '' : st })}`);
    const rows = d.items; const size = 15; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    box.innerHTML = `${head}${tabs({ open: 'Open', resolved: 'Resolved', all: 'All' }, null, st, 'dst')}
      ${rows.length ? table(['GRN', 'PO', 'Supplier', 'Item', 'Kind', 'Quantity', 'Remarks', 'Status', ''], rows.slice((pg - 1) * size, pg * size).map((x) => `<tr><td>${link(`data-grn="${esc(x.grn_id)}"`, x.grn_id)}<br><small>${fmtMs(x.created_at)}</small></td><td>${link(`data-po="${esc(x.po_id)}"`, x.po_id)}</td><td>${esc(x.vendor_name || '')}</td><td>${esc(x.description || '')}</td><td>${esc(x.kind)}</td><td>${n(x.qty)}</td><td>${esc(x.remarks || '')}</td><td>${x.status === 'open' ? pill('Open', 'amber') : `${pill('Resolved', 'green')}<br><small>${esc(x.resolution_label || x.resolution || '')}</small>`}</td><td>${canEdit && x.status === 'open' ? discButtons(x) : ''}</td></tr>`)) : empty('Nothing here.')}${pager({ total: rows.length, page: pg, size })}`;
    wire(box, '[data-grnview]', (b) => setTab(P, 'view', b.dataset.grnview));
    wire(box, '[data-dst]', (b) => setTab(P, 'dstatus', b.dataset.dst));
    wireRefs(P, box); wireDisc(P, box);
  }

  /* ================================================================== INVENTORY / STOCK */
  const INV_VIEWS = { stock: 'Stock', movements: 'Stock history', adjustments: 'Adjustments', transfers: 'Transfers', returns: 'Returns' };
  async function paneInv(P, box) {
    if (P.st.params.id) return itemDetail(P, box, P.st.params.id);
    const f = F(P); const view = INV_VIEWS[f.view] ? f.view : 'stock';
    const head = tabs(INV_VIEWS, null, view, 'invview');
    const draw = { stock: invStock, movements: invMoves, adjustments: invAdj, transfers: invTrf, returns: invReturns }[view];
    await draw(P, box, head);
    wire(box, '[data-invview]', (b) => setTab(P, 'view', b.dataset.invview));
  }
  async function invStock(P, box, head) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/stock?${qs({ tab, search: f.search, category: f.category, location: f.location, page: P.st.page })}`);
    P.st.canEdit = d.can_edit; P.st.locations = d.locations;
    const s = d.summary;
    box.innerHTML = `${head}<div class="tp-cards tp-cards-5">${[['all', 'Total items', s.total], ['all', 'In stock', s.in_stock], ['low', 'Low stock', s.low], ['low', 'To reorder (none on order)', s.reorder], ['out', 'Out of stock', s.out]].map(([k, l, v]) => `<button type="button" class="tp-card" data-stcard="${k}"><span class="tp-card-l">${l}</span><span class="tp-card-v">${n(v)}</span></button>`).join('')}</div>
      <p class="tp-note">This month: received ${n(d.month.received)} · issued ${n(d.month.issued)} · transfers ${n(d.month.transferred)} · adjustments ${n(d.month.adjustments)} · returns ${n(d.month.returns)} (movements)</p>
      ${tabs(d.tabs, d.counts, tab, 'sttab')}
      ${fbar(P, [sField(P, 'Item code, name, category, machine…'), field('Category', `<select name="category">${opt(d.categories, f.category, 'All categories')}</select>`), field('Store', `<select name="location">${opt(d.locations, f.location, 'All stores')}</select>`)])}
      ${d.can_edit ? `<div class="prod-bar">${btn('data-additem', '+ Add item')}${btn('data-trf', 'Transfer between stores')}</div>` : ''}
      ${d.rows.length ? table(['Item', 'Category', 'Store', 'Opening', 'Received', 'Issued', 'In stock', 'Reserved', 'Available', 'In transit', 'On order', 'Reorder at', 'Status', ''], d.rows.map((p) => `<tr>
        <td class="pur-item">${link(`data-item="${esc(p.id)}"`, p.name)}<br><small>${esc(p.code)} · ${esc(p.unit)}</small></td><td>${esc(p.category || '—')}</td><td>${esc(p.location || '—')}</td><td>${n(p.opening)}</td><td>${n(p.received)}</td><td>${n(p.issued)}</td>
        <td><b>${n(p.stock)}</b></td><td>${n(p.reserved)}</td><td>${n(p.available)}</td><td>${n(p.in_transit)}</td><td>${n(p.on_order)}</td><td>${n(p.reorder_level)}</td><td>${stockPill(p.status)}</td>
        <td>${d.can_edit ? btn(`data-adj="${esc(p.id)}"`, 'Adjust') + (['low', 'out'].includes(p.status.key) ? btn(`data-raise="${esc(p.id)}"`, 'Raise PR') : '') : ''}</td></tr>`)) : empty('No items for these filters.')}${pager(d)}`;
    wire(box, '[data-sttab]', (b) => setTab(P, 'tab', b.dataset.sttab));
    wire(box, '[data-stcard]', (b) => setTab(P, 'tab', b.dataset.stcard));
    bindF(P, box); wireRefs(P, box); wireStockActions(P, box, d.rows);
    wire(box, '[data-additem]', () => addItem(P, d));
  }
  function wireStockActions(P, box, rows) {
    wire(box, '[data-adj]', async (b) => {
      const p = rows.find((x) => x.id === b.dataset.adj) || { id: b.dataset.adj, name: b.dataset.adj, stock: 0 };
      const v = await ask(`Adjust stock · ${p.name}`, [{ name: 'delta', label: `Change (+ to add, − to remove; now ${p.stock})`, type: 'number', required: true }, { name: 'reason', label: 'Reason (damage, count difference…)', type: 'textarea', required: true, min: 5 }], 'Send for approval');
      if (v) act(() => call('POST', `/purchase-panel/stock/${encodeURIComponent(p.id)}/adjust`, { delta: Number(v.delta), reason: v.reason }), 'Adjustment saved (applied once approved)', () => P.render());
    });
    wire(box, '[data-raise]', (b) => { const p = rows.find((x) => x.id === b.dataset.raise) || {}; P.open('requests'); setTimeout(() => newPr(P, { part_id: p.id, qty: Math.max((p.reorder_level || 0) * 2 - (p.stock || 0) - (p.on_order || 0), 1), source: 'reorder', reason: `Low stock: ${p.name || ''}` }), 80); });
    wire(box, '[data-trf]', () => transferForm(P));
  }
  async function addItem(P, d) {
    const v = await ask('Add stock item', [{ name: 'name', label: 'Item name', required: true }, { name: 'sku', label: 'Item code', required: true }, { name: 'unit', label: 'Unit (Nos, kg, m…)', value: 'Nos' }, { name: 'category', label: 'Category', value: '' },
      { name: 'item_kind', label: 'Type', type: 'select', options: [['spare', 'Spare part'], ['material', 'Production material'], ['both', 'Both']], value: 'spare', required: true }, { name: 'location', label: 'Store', type: 'select', options: d.locations, value: d.locations[0], required: true },
      { name: 'reorder_level', label: 'Reorder level', type: 'number', value: '0' }, { name: 'opening_qty', label: 'Opening stock (counted)', type: 'number', value: '0' }, { name: 'machine_compat', label: 'Compatible machines', value: '' }], 'Add item');
    if (v) act(() => call('POST', '/purchase-panel/stock', v), 'Item added', () => { itemCache = null; P.render(); });
  }
  async function transferForm(P, partId) {
    const it = await items(true); const locs = it.locations || [];
    const v = await ask('Transfer between stores', [{ name: 'part_id', label: 'Item', type: 'select', options: it.items.map((p) => [p.id, `${p.name} (${p.sku || p.id}) · ${p.stock_qty} in stock`]), value: partId || '', required: true },
      { name: 'qty', label: 'Quantity', type: 'number', required: true }, { name: 'from_location', label: 'From store', type: 'select', options: locs, value: locs[0], required: true }, { name: 'to_location', label: 'To store', type: 'select', options: locs, value: locs[1] || '', required: true }, { name: 'notes', label: 'Notes', type: 'textarea' }], 'Send');
    if (v) act(() => call('POST', `${B}/transfers`, { ...v, qty: Number(v.qty), client_key: key() }), 'Transfer recorded', () => { F(P).view = 'transfers'; P.render(); });
  }
  async function invMoves(P, box, head) {
    const f = F(P);
    const d = await api(`${B}/movements?${listQ(P, { type: f.type })}`);
    box.innerHTML = `${head}${fbar(P, [sField(P, 'Item, reference, note…'), field('Movement', `<select name="type">${opt(Object.entries(d.types), f.type, 'All movements')}</select>`), ...dField(P)])}
      ${d.rows.length ? table(['When', 'Code', 'Item', 'Movement', 'Quantity', 'Balance after', 'Store', 'Reference', 'By', 'Note'], d.rows.map((m) => `<tr><td>${fmtMs(m.at)}</td><td>${esc(m.code)}</td><td>${link(`data-item="${esc(m.part_id)}"`, m.name)}</td><td>${esc(m.type_label)}</td><td>${m.qty > 0 ? '+' : ''}${n(m.qty)} ${esc(m.unit)}</td><td>${n(m.balance_after)}</td><td>${esc(m.location || '—')}</td><td>${esc(m.ref || '')}</td><td>${esc(m.by)}</td><td>${esc(m.notes || '')}</td></tr>`)) : empty('No movements for these filters.')}${pager(d)}`;
    bindF(P, box); wireRefs(P, box);
  }
  async function invAdj(P, box, head) {
    const st = F(P).astatus || 'pending';
    const d = await api(`/purchase-panel/adjustments?${qs({ status: st === 'all' ? '' : st })}`);
    const rows = d.items.filter((a) => st === 'all' || a.status === st); const size = 15; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    box.innerHTML = `${head}${tabs({ pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', all: 'All' }, null, st, 'ast')}<p class="tp-note">Stock never changes silently: an adjustment applies only after someone other than the requester approves it.</p>
      ${rows.length ? table(['Adjustment', 'Item', 'Change', 'Stock now', 'Reason', 'Requested by', 'Status', 'Decided by', ''], rows.slice((pg - 1) * size, pg * size).map((a) => `<tr><td>${esc(a.id)}<br><small>${fmtMs(a.requested_at)}</small></td><td>${esc(a.part_name || a.part_id)}<br><small>${esc(a.sku || '')}</small></td><td>${a.delta > 0 ? '+' : ''}${n(a.delta)}</td><td>${n(a.stock_now)}</td><td>${esc(a.reason || '')}</td><td>${esc(a.requested_by || '')}</td><td>${stPill(a.status, a.status === 'pending' ? 'Waiting for approval' : a.status)}</td><td>${esc(a.decided_by || '—')}</td>
        <td>${a.can_decide ? btn(`data-adec="${esc(a.id)}|approve"`, 'Approve', 'btn-primary') + btn(`data-adec="${esc(a.id)}|reject"`, 'Reject') : ''}</td></tr>`)) : empty('Nothing here.')}${pager({ total: rows.length, page: pg, size })}`;
    wire(box, '[data-ast]', (b) => setTab(P, 'astatus', b.dataset.ast));
    wire(box, '[data-adec]', async (b) => { const [id, decision] = b.dataset.adec.split('|'); const v = decision === 'reject' ? await reasonAsk(`Reject ${id}`, 'Reason', 5) : { note: '' }; if (v) act(() => call('POST', `/purchase-panel/adjustments/${encodeURIComponent(id)}/decision`, { decision, note: v.note }), 'Saved', () => P.render()); });
  }
  async function invTrf(P, box, head) {
    const f = F(P);
    const d = await api(`${B}/transfers?${qs({ status: f.tstatus || '', search: f.search, page: P.st.page })}`);
    box.innerHTML = `${head}${tabs({ '': 'All', in_transit: `In transit (${d.in_transit})`, completed: 'Received' }, null, f.tstatus || '', 'tst')}${fbar(P, [sField(P, 'Transfer, item, store…')])}
      ${P.st.canEdit !== false ? `<div class="prod-bar">${btn('data-trf', '+ New transfer', 'btn-primary')}<span class="prod-mute">Goods leave the source store now and count as in transit until received at the destination.</span></div>` : ''}
      ${d.rows.length ? table(['Transfer', 'Item', 'Quantity', 'From', 'To', 'Sent by', 'Status', 'Received', ''], d.rows.map((t) => `<tr><td>${esc(t.id)}<br><small>${fmtMs(t.at)}</small></td><td>${link(`data-item="${esc(t.part_id)}"`, t.part)}</td><td>${n(t.qty)}</td><td>${esc(t.from)}</td><td>${esc(t.to)}</td><td>${esc(t.by || '')}</td><td>${stPill(t.status, t.status_label)}</td><td>${t.received_by ? `${esc(t.received_by)}<br><small>${fmtMs(t.received_at)}</small>` : '—'}</td><td>${t.status === 'in_transit' && P.st.canEdit !== false ? btn(`data-trecv="${esc(t.id)}"`, 'Receive', 'btn-primary') : ''}</td></tr>`)) : empty('No transfers.')}${pager(d)}`;
    wire(box, '[data-tst]', (b) => setTab(P, 'tstatus', b.dataset.tst));
    bindF(P, box); wireRefs(P, box);
    wire(box, '[data-trf]', () => transferForm(P));
    wire(box, '[data-trecv]', (b) => act(() => call('POST', `${B}/transfers/${encodeURIComponent(b.dataset.trecv)}/receive`, {}), 'Received at the destination store', () => P.render()));
  }
  async function invReturns(P, box, head) {
    const [rt, disc] = await Promise.all([api(`${B}/movements?${qs({ type: 'return', page: P.st.page })}`), api('/purchase-panel/discrepancies?status=resolved')]);
    const vend = disc.items.filter((x) => x.resolution === 'return_to_vendor');
    box.innerHTML = `${head}<section class="card tp-box"><h3>Returned to stock (unused material, inspected)</h3>${rt.rows.length ? table(['When', 'Item', 'Quantity', 'Store', 'Reference', 'By', 'Note'], rt.rows.map((m) => `<tr><td>${fmtMs(m.at)}</td><td>${esc(m.name)}</td><td>+${n(m.qty)}</td><td>${esc(m.location || '—')}</td><td>${esc(m.ref)}</td><td>${esc(m.by)}</td><td>${esc(m.notes || '')}</td></tr>`)) : empty('No returns to stock.')}${pager(rt)}</section>
      <section class="card tp-box"><h3>Returned to the supplier</h3>${vend.length ? table(['GRN', 'PO', 'Supplier', 'Item', 'Quantity', 'Note', 'By'], vend.map((x) => `<tr><td>${link(`data-grn="${esc(x.grn_id)}"`, x.grn_id)}</td><td>${link(`data-po="${esc(x.po_id)}"`, x.po_id)}</td><td>${esc(x.vendor_name || '')}</td><td>${esc(x.description || '')}</td><td>${n(x.qty)}</td><td>${esc(x.resolution_note || '')}</td><td>${esc(x.resolved_by || '')}</td></tr>`)) : empty('No supplier returns.')}</section>
      <p class="tp-note">Production returns unused material from its material request; Stores inspects it in the Production material screen before it re-enters stock.</p>`;
    wireRefs(P, box);
  }
  async function itemDetail(P, box, id) {
    const p = await api(`${B}/stock/${encodeURIComponent(id)}`);
    box.innerHTML = `<div class="prod-bar">${back('Inventory')}</div>
      <section class="card tp-box"><h3>${esc(p.name)} · ${esc(p.code)} ${stockPill(p.status)}</h3>
        <ul class="tp-kv"><li>Category <b>${esc(p.category || '—')}</b></li><li>Unit <b>${esc(p.unit)}</b></li><li>Default store <b>${esc(p.location || '—')}</b></li><li>Compatible machines <b>${esc(p.machine_compat || '—')}</b></li>
          <li>In stock <b>${n(p.stock)}</b></li><li>Reserved <b>${n(p.reserved)}</b></li><li>Available <b>${n(p.available)}</b></li><li>In transit <b>${n(p.in_transit)}</b></li><li>On order <b>${n(p.on_order)}</b></li><li>Minimum / reorder / maximum <b>${n(p.min_level)} / ${n(p.reorder_level)} / ${n(p.max_level)}</b></li></ul>
        ${P.st.canEdit !== false ? `<div class="prod-bar">${btn(`data-adj="${esc(p.id)}"`, 'Adjust')}${btn('data-trfi', 'Transfer')}${btn(`data-raise="${esc(p.id)}"`, 'Raise purchase request')}</div>` : ''}</section>
      <div class="tp-grid"><section class="card tp-box"><h3>By store</h3>${(p.locations || []).length ? table(['Store', 'Quantity'], p.locations.map((l) => `<tr><td>${esc(l.location)}</td><td>${n(l.qty)}</td></tr>`)) : empty('No store balances.')}</section>
        <section class="card tp-box"><h3>Spare requests</h3>${p.requests.length ? table(['Request', 'Qty', 'Status', 'Ticket'], p.requests.map((r) => `<tr><td>${esc(r.id)}<br><small>${fmtD(r.created_at)}</small></td><td>${n(r.qty)}</td><td>${esc(r.status)}</td><td>${esc(r.service_complaint_id || '—')}</td></tr>`)) : empty('No spare requests for this item.')}</section></div>
      <section class="card tp-box"><h3>Latest movements</h3>${p.movements.length ? table(['When', 'Movement', 'Quantity', 'Balance after', 'Store', 'Reference', 'By'], p.movements.map((m) => `<tr><td>${fmtMs(m.at)}</td><td>${esc(m.type_label)}</td><td>${m.qty > 0 ? '+' : ''}${n(m.qty)}</td><td>${n(m.balance_after)}</td><td>${esc(m.location || '—')}</td><td>${esc(m.ref)}</td><td>${esc(m.by)}</td></tr>`)) : empty('No movements yet.')}</section>`;
    wire(box, '[data-back]', () => P.open('inventory'));
    wireStockActions(P, box, [p]);
    wire(box, '[data-trfi]', () => transferForm(P, p.id));
  }

  /* ================================================================== SPARE PARTS */
  async function paneSpares(P, box) {
    const f = F(P); const view = f.view === 'requests' ? 'requests' : 'parts';
    const head = tabs({ parts: 'Spare parts stock', requests: 'Spare requests (Service / AMC / Dealer)' }, null, view, 'spview');
    if (view === 'requests') await spareReqs(P, box, head); else await spareParts(P, box, head);
    wire(box, '[data-spview]', (b) => setTab(P, 'view', b.dataset.spview));
  }
  async function spareParts(P, box, head) {
    const f = F(P); const tab = f.tab && f.tab !== 'open' ? f.tab : 'all';
    const d = await api(`${B}/spares?${qs({ tab, search: f.search, category: f.category, page: P.st.page })}`);
    const s = d.summary;
    box.innerHTML = `${head}<div class="tp-cards tp-cards-5">${[['all', 'Spare parts', s.total, 'parts'], ['in', 'In stock', s.in_stock, 'parts'], ['low', 'Low stock', s.low, 'parts'], ['open', 'Pending requests', s.pending, 'requests'], ['issued', 'Issued this month', s.issued_month, 'issues']].map(([k, l, v, go]) => `<button type="button" class="tp-card" data-spcard="${k}|${go}"><span class="tp-card-l">${l}</span><span class="tp-card-v">${n(v)}</span></button>`).join('')}</div>
      ${tabs(d.tabs, d.counts, tab, 'sptab')}${fbar(P, [sField(P, 'Part code, name, machine…'), field('Category', `<select name="category">${opt(d.categories, f.category, 'All categories')}</select>`)])}
      ${d.rows.length ? table(['Spare part', 'Category', 'Compatible machines', 'In stock', 'Reserved', 'Available', 'On order', 'Used (90 days)', 'Status', ''], d.rows.map((p) => `<tr><td class="pur-item">${link(`data-item="${esc(p.id)}"`, p.name)}<br><small>${esc(p.code)}</small></td><td>${esc(p.category || '—')}</td><td>${esc(p.machine_compat || '—')}</td><td>${n(p.stock)}</td><td>${n(p.reserved)}</td><td>${n(p.available)}</td><td>${n(p.on_order)}</td><td>${n(p.used_90d)}</td><td>${stockPill(p.status)}</td><td>${['low', 'out'].includes(p.status.key) && P.st.canEdit !== false ? btn(`data-raise="${esc(p.id)}"`, 'Raise PR') : ''}</td></tr>`)) : empty('No spare parts for these filters.')}${pager(d)}
      <div class="tp-grid"><section class="card tp-box"><h3>Latest requests</h3>${d.recent_requests.length ? table(['Request', 'From', 'Part', 'Qty', 'Status'], d.recent_requests.map((r) => `<tr><td>${esc(r.id)}<br><small>${fmtD(r.requested_at)}</small></td><td>${esc(r.source === 'dealer' ? `Dealer: ${r.requested_by}` : r.customer)}</td><td>${esc(r.part)}</td><td>${n(r.qty)}</td><td>${esc(r.status_label)}</td></tr>`)) : empty('No spare requests yet.')}</section>
        <section class="card tp-box"><h3>To reorder</h3>${d.reorder.length ? table(['Part', 'Stock', 'Reorder at', 'On order'], d.reorder.map((p) => `<tr><td>${link(`data-item="${esc(p.id)}"`, p.name)}</td><td>${n(p.stock)}</td><td>${n(p.reorder_level)}</td><td>${n(p.on_order)}</td></tr>`)) : empty('Nothing at the reorder level.')}</section></div>`;
    wire(box, '[data-sptab]', (b) => setTab(P, 'tab', b.dataset.sptab));
    wire(box, '[data-spcard]', (b) => { const [k, go] = b.dataset.spcard.split('|'); if (go === 'requests') { F(P).view = 'requests'; F(P).tab = 'open'; P.st.page = 1; P.render(); } else if (go === 'issues') openTarget(P, { section: 'issues', view: 'list' }); else setTab(P, 'tab', k); });
    bindF(P, box); wireRefs(P, box); wireStockActions(P, box, d.rows);
  }
  async function spareReqs(P, box, head) {
    const f = F(P); const tab = f.tab || 'open';
    const d = await api(`${B}/spare-requests?${qs({ tab, search: f.search, page: P.st.page })}`);
    const it = d.can_issue ? await items() : { items: [] };
    box.innerHTML = `${head}${tabs(d.tabs, d.counts, tab, 'srtab')}${fbar(P, [sField(P, 'Request, part, customer, ticket, machine…')])}
      <p class="tp-note">Service and AMC spare requests are approved by the Super Admin (approval policy); dealer requests by Service / Sales. Stores issues approved requests from stock and raises a purchase request for any shortage. Cover (AMC, warranty, chargeable) is decided by Service: no prices are shown here.</p>
      ${d.rows.length ? table(['Request', 'From', 'Customer', 'Ticket / machine', 'AMC', 'Part', 'Qty', 'Available', 'Shortage', 'Status', ''], d.rows.map((r) => `<tr>
        <td>${esc(r.id)}<br><small>${fmtD(r.requested_at)}</small></td><td>${esc(r.source === 'dealer' ? `Dealer: ${r.requested_by}` : `Service: ${r.requested_by || ''}`)}</td><td>${esc(r.customer || '—')}</td><td>${esc(r.ticket || '—')}${r.machine ? `<br><small>${esc(r.machine)}</small>` : ''}</td>
        <td>${r.amc ? pill(r.amc, 'green') : '—'}</td><td>${esc(r.part)}<br><small>${esc(r.code)}</small></td><td>${n(r.qty)}</td><td>${r.available == null ? '<span class="prod-mute">Not matched</span>' : n(r.available)}</td><td>${r.shortage ? pill(n(r.shortage), 'red') : '0'}</td><td>${esc(r.status_label)}</td>
        <td>${spareActions(r, d.can_issue)}</td></tr>`)) : empty('No requests here.')}${pager(d)}`;
    wire(box, '[data-srtab]', (b) => setTab(P, 'tab', b.dataset.srtab));
    bindF(P, box);
    wire(box, '[data-sriss]', (b) => { const r = d.rows.find((x) => x.id === b.dataset.sriss); issueSpare(P, r); });
    wire(box, '[data-srpr]', (b) => { const r = d.rows.find((x) => x.id === b.dataset.srpr); P.open('requests'); setTimeout(() => newPr(P, { part_id: r.part_id, qty: r.shortage, source: 'service', reason: `Shortage for spare request ${r.id}${r.ticket ? ` (${r.ticket})` : ''}`, spare_request_id: r.id }), 80); });
    wire(box, '[data-drdisp]', async (b) => {
      const r = d.rows.find((x) => x.id === b.dataset.drdisp);
      const v = await ask(`Dispatch to dealer · ${r.id}`, [{ name: 'part_id', label: `Stock item for "${r.part}"`, type: 'select', options: it.items.map((p) => [p.id, `${p.name} (${p.sku || p.id}) · ${p.available} available`]), value: r.part_id || '', required: true },
        { name: 'qty', label: `Quantity (up to ${r.qty})`, type: 'number', value: r.qty, required: true }, { name: 'courier', label: 'Courier / transport', required: true }, { name: 'tracking', label: 'Tracking / LR number' }, { name: 'recipient', label: 'Deliver to', value: r.customer || '' }, { name: 'address', label: 'Address', type: 'textarea' }], 'Dispatch');
      if (v) act(() => call('POST', `${B}/dealer-spares/${encodeURIComponent(r.id)}/dispatch`, { ...v, qty: Number(v.qty) }), 'Dispatched: the dealer request shows Dispatched', () => P.render());
    });
  }
  const spareActions = (r, can) => {
    if (!can) return '';
    if (r.source === 'service') return [r.status === 'approved' && !r.shortage ? btn(`data-sriss="${esc(r.id)}"`, 'Issue', 'btn-primary') : '', ['pending', 'approved'].includes(r.status) && r.shortage > 0 ? btn(`data-srpr="${esc(r.id)}"`, 'Raise PR for shortage') : '', r.status === 'pending' ? '<small class="prod-mute">Waiting for approval</small>' : ''].join('');
    return [r.status === 'approved' ? btn(`data-drdisp="${esc(r.id)}"`, 'Dispatch', 'btn-primary') : '', DEALER_WAIT.includes(r.status) ? '<small class="prod-mute">Waiting for Service / Sales</small>' : ''].join('');
  };
  const DEALER_WAIT = ['submitted', 'under_review', 'stock_checked', 'quoted'];
  async function issueSpare(P, r) {
    const v = await ask(`Issue ${r.qty} × ${r.part} · ${r.id}`, [{ name: 'notes', label: 'Handed to / note', type: 'textarea' }], 'Issue from stock');
    if (v) act(() => call('POST', '/purchase-panel/issue', { spare_request_id: r.id, notes: v.notes }), 'Issued: add courier details in Issue / Dispatch if it is sent', () => P.render());
  }

  /* ================================================================== ISSUE / DISPATCH */
  async function paneIssues(P, box) {
    const f = F(P); const view = f.view === 'waiting' ? 'waiting' : 'list'; const tab = f.tab || 'all';
    const d = await api(`${B}/issues?${listQ(P, { tab })}`);
    const s = d.summary;
    const head = `${tabs({ list: 'Issued & dispatched', waiting: `Waiting to issue (${d.waiting.length})` }, null, view, 'isview')}
      <div class="tp-cards tp-cards-5">${[['Issued today', s.today, 'list'], ['Dispatched today', s.dispatched_today, 'list'], ['Waiting to issue', s.pending, 'waiting'], ['In transit', s.in_transit, 'list'], ['Completed', s.completed, 'list']].map(([l, v, go]) => `<button type="button" class="tp-card" data-iscard="${go}"><span class="tp-card-l">${l}</span><span class="tp-card-v">${n(v)}</span></button>`).join('')}</div>`;
    if (view === 'waiting') {
      box.innerHTML = `${head}${d.waiting.length ? table(['Request', 'Department', 'Reference', 'Item', 'Approved', 'Issued', 'Pending', 'Priority', ''], d.waiting.map((w, i) => `<tr><td>${esc(w.id)}</td><td>${esc(w.department || '')}</td><td>${esc(w.reference || '—')}</td><td>${link(`data-item="${esc(w.part_id)}"`, w.item)}</td><td>${n(w.approved)}</td><td>${n(w.issued)}</td><td><b>${n(w.pending)}</b></td><td>${w.priority ? pill(w.priority, PRI[w.priority]) : '—'}</td><td>${d.can_issue ? btn(`data-wiss="${i}"`, 'Issue', 'btn-primary') : ''}</td></tr>`)) : empty('Nothing is waiting to be issued.')}`;
      wire(box, '[data-wiss]', async (b) => {
        const w = d.waiting[Number(b.dataset.wiss)];
        if (w.source === 'spare') { const v = await ask(`Issue ${w.pending} × ${w.item}`, [{ name: 'notes', label: 'Handed to / note', type: 'textarea' }], 'Issue'); if (v) act(() => call('POST', '/purchase-panel/issue', { spare_request_id: w.id, notes: v.notes }), 'Issued', () => P.render()); return; }
        const v = await ask(`Issue to ${w.department} · ${w.id}`, [{ name: 'qty', label: `Quantity (up to ${w.pending}; part issue allowed)`, type: 'number', value: w.pending, required: true }, { name: 'received_by', label: 'Received by', required: true }], 'Issue');
        if (v) act(() => call('POST', `/material-requests/${encodeURIComponent(w.id)}/issue`, { line_id: w.line_id, qty: Number(v.qty), received_by: v.received_by, client_key: key() }), 'Issued', () => P.render());
      });
    } else {
      box.innerHTML = `${head}${tabs(d.tabs, d.counts, tab, 'istab')}${fbar(P, [sField(P, 'Request, item, recipient, reference…'), field('Status', `<select name="status">${opt(['Issued', 'Dispatched', 'Delivered', 'Received', 'In transit', 'Returned'], f.status, 'All statuses')}</select>`), ...dField(P)])}
        ${d.rows.length ? table(['When', 'Type', 'Request', 'Reference', 'Item', 'Qty', 'Issued to', 'Status', 'Dispatch', ''], d.rows.map((r) => `<tr><td>${fmtMs(r.at)}<br><small>${esc(r.by)}</small></td><td>${esc(r.kind_label)}</td><td>${esc(r.request || '—')}</td><td>${esc(r.reference || '—')}</td><td>${esc(r.item)}<br><small>${esc(r.code)}</small></td><td>${n(r.qty)} ${esc(r.unit)}</td><td>${esc(r.dispatch && r.dispatch.recipient ? r.dispatch.recipient : r.recipient || '—')}</td>
          <td>${pill(r.status, { Received: 'green', Delivered: 'green', Returned: 'slate', 'In transit': 'amber', Dispatched: 'blue' }[r.status] || 'teal')}</td><td>${r.dispatch && (r.dispatch.courier || r.dispatch.vehicle) ? `${esc(r.dispatch.courier || '')} ${esc(r.dispatch.tracking || '')}<br><small>${esc(r.dispatch.vehicle || '')}</small>` : '—'}${r.dispatch && r.dispatch.ack_by ? `<br><small>Received by ${esc(r.dispatch.ack_by)} ${fmtD(r.dispatch.ack_at)}</small>` : ''}</td>
          <td>${['returns', 'transfer'].includes(r.kind) ? '' : `${d.can_issue && !(r.dispatch && r.dispatch.ack_at) ? btn(`data-disp="${esc(r.ref_type)}|${esc(r.ref_id)}"`, 'Dispatch details') + btn(`data-ack="${esc(r.ref_type)}|${esc(r.ref_id)}"`, 'Confirm receipt') : ''}${btn(`data-slip="${esc(r.ref_type)}|${esc(r.ref_id)}"`, 'Slip')}`}</td></tr>`)) : empty('No issues or dispatches for these filters.')}${pager(d)}`;
      wire(box, '[data-istab]', (b) => setTab(P, 'tab', b.dataset.istab));
      bindF(P, box);
      wire(box, '[data-disp]', async (b) => {
        const [rt, rid] = b.dataset.disp.split('|'); const cur = (d.rows.find((x) => x.ref_type === rt && x.ref_id === rid) || {}).dispatch || {};
        const v = await ask(`Dispatch details · ${rid}`, [{ name: 'courier', label: 'Courier / transport', value: cur.courier }, { name: 'tracking', label: 'Tracking / LR number', value: cur.tracking }, { name: 'vehicle', label: 'Vehicle number', value: cur.vehicle }, { name: 'recipient', label: 'Handed to / deliver to', value: cur.recipient }, { name: 'address', label: 'Delivery address', type: 'textarea', value: cur.address }], 'Save');
        if (v) act(() => call('POST', `${B}/issues/dispatch`, { ref_type: rt, ref_id: rid, ...v }), 'Dispatch details saved', () => P.render());
      });
      wire(box, '[data-ack]', async (b) => { const [rt, rid] = b.dataset.ack.split('|'); const v = await ask(`Confirm receipt · ${rid}`, [{ name: 'received_by', label: 'Received by (name)', required: true }, { name: 'note', label: 'Note', type: 'textarea' }], 'Confirm'); if (v) act(() => call('POST', `${B}/issues/acknowledge`, { ref_type: rt, ref_id: rid, ...v }), 'Receipt confirmed', () => P.render()); });
      wire(box, '[data-slip]', (b) => { const [rt, rid] = b.dataset.slip.split('|'); openPdf(`${B}/issues/slip?${qs({ ref_type: rt, ref_id: rid })}`); });
    }
    wire(box, '[data-isview]', (b) => setTab(P, 'view', b.dataset.isview));
    wire(box, '[data-iscard]', (b) => setTab(P, 'view', b.dataset.iscard));
    wireRefs(P, box);
  }

  /* ================================================================== REPORTS */
  async function paneReports(P, box) {
    const f = F(P); const kind = f.kind || 'stock';
    const d = await api(`${B}/reports?${qs({ kind, from: f.from, to: f.to })}`);
    const rows = d.rows || []; const size = 25; const pg = Math.min(P.st.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    const kinds = d.kinds || d.reports || {};
    box.innerHTML = `${fbar(P, [field('Report', `<select name="kind">${opt(Object.entries(kinds), kind)}</select>`), ...dField(P)])}
      <div class="prod-bar">${d.can_export ? `<a class="btn btn-ghost btn-sm" href="/api${B}/reports/export?${qs({ kind, from: f.from, to: f.to })}" download>Download Excel (CSV)</a>` : '<span class="prod-mute">Downloads need the Export right.</span>'}<span class="prod-mute">Every download is logged. Figures come from the records shown in the panel.</span></div>
      <section class="card tp-box"><h3>${esc(d.title || d.label || kinds[kind] || kind)} · ${n(rows.length)} rows</h3>${rows.length ? table(d.columns.map(esc), rows.slice((pg - 1) * size, pg * size).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)) : empty('No rows for this report and period.')}${pager({ total: rows.length, page: pg, size })}</section>`;
    bindF(P, box);
  }

  /* ================================================================== NOTIFICATIONS */
  async function paneNotes(P, box) {
    const f = F(P); const tab = f.tab || 'all';
    const d = await api(`${B}/notifications?${qs({ tab, unread: f.unread, page: P.st.page })}`);
    box.innerHTML = `${tabs(d.tabs, d.counts, tab, 'ntab')}<div class="prod-bar"><label class="pur-check"><input type="checkbox" data-unread ${f.unread ? 'checked' : ''}> Unread only (${n(d.unread)})</label>${d.unread ? btn('data-nall', 'Mark all as read') : ''}<span class="prod-mute">In-CRM notices only: nothing is sent by e-mail, WhatsApp or SMS from here.</span></div>
      ${d.rows.length ? `<ul class="tp-notes">${d.rows.map((x) => `<li class="${x.read ? '' : 'tp-unread'}"><b>${esc(x.title)}</b> ${x.action_required && !x.read ? pill('Action required', 'amber') : ''} ${pill(d.tabs[x.category] || x.category, 'slate')}<br><small>${esc(x.message || '')}</small> <small class="prod-mute">· ${fmtMs(x.at)}</small>
        ${x.link ? btn(`data-nopen="${x.id}"`, 'Open') : ''}${x.read ? '' : btn(`data-nread="${x.id}"`, 'Mark read')}</li>`).join('')}</ul>${pager(d)}` : empty('No notifications here.')}`;
    wire(box, '[data-ntab]', (b) => setTab(P, 'tab', b.dataset.ntab));
    const u = box.querySelector('[data-unread]'); if (u) u.onchange = () => { F(P).unread = u.checked ? '1' : ''; P.st.page = 1; P.render(); };
    wire(box, '[data-nread]', (b) => act(() => call('PATCH', `/notifications/${b.dataset.nread}/read`), null, () => P.render()));
    wire(box, '[data-nall]', () => act(() => call('POST', '/notifications/mark-all-read'), 'Marked as read', () => P.render()));
    wire(box, '[data-nopen]', (b) => { const x = d.rows.find((r) => String(r.id) === b.dataset.nopen); if (!x || !x.link) return; if (!x.read) call('PATCH', `/notifications/${x.id}/read`).catch(() => {}); P.open(x.link.section, { id: x.link.id }); });
  }

  /* ================================================================== PANEL */
  const PUP = makePanel({
    key: 'pup', view: 'purpanel', rootId: 'tpPup', tiers: ['purchase_stores'], title: 'Purchase & Stores',
    sub: () => { const u = me() || {}; return `${u.name || ''} · purchase requests, orders, goods receipt, stock, spare parts and issues · supplier payments and invoice checks are with Accounts`; },
    sections: [['dashboard', 'Dashboard'], ['requests', 'Purchase Requests'], ['orders', 'Purchase Orders'], ['grn', 'GRN / Goods Receipt'], ['inventory', 'Inventory / Stock'], ['spares', 'Spare Parts'], ['issues', 'Issue / Dispatch'], ['reports', 'Reports & Analytics'], ['notifications', 'Notifications']],
    hidden: [], highlight: {},
    panes: { dashboard: paneDashboard, requests: panePr, orders: panePo, grn: paneGrn, inventory: paneInv, spares: paneSpares, issues: paneIssues, reports: paneReports, notifications: paneNotes },
    external: {},
  });
  // The sidebar (and other screens) open a section fresh: its own tab / filters start again. Inside the panel, cards and
  // Back from a record keep the list's tab, filters and page (they live in P.st.fs per section).
  window.tpPanel.pup.open = (section, params) => { if (!params && PUP.st.fs) delete PUP.st.fs[section || 'dashboard']; PUP.open(section, params); };

  /* ---------- start: watch the view, land on the dashboard, /purchasing address ---------- */
  function init() {
    PUP.watch();
    let tries = 0;
    const land = () => {
      const path = (location.pathname || '/').replace(/\/+$/, '').toLowerCase();
      const asked = path === '/purchasing' || path === '/purchase' || path === '/stores';
      // Not signed in yet: keep waiting (the sign-in screen is showing); the address is honoured after sign-in.
      const u = me(); if (!u) { if (++tries < (asked ? 2400 : 60)) setTimeout(land, 250); return; }
      if (asked) {
        // The address names the Purchase panel: Purchase staff (and the Super Admin) get it; everyone else stays in
        // their own panel and is told why. The server refuses the panel's data to other roles either way.
        history.replaceState(null, '', '/');
        if (PUP.allowed()) { land.done = true; settle(0, ['view-spares', 'view-dashboard', 'view-saconsole', 'view-admintower']); return; }
        say('The Purchase & Stores panel is only for the Purchase and Stores team. You are in your own panel.', true);
        return;
      }
      if (u.tier === 'purchase_stores' && !land.done) {
        land.done = true;
        settle(0, ['view-spares', 'view-dashboard']);
      }
    };
    // The app may still open its own start screen a moment later (slow first load): until the person clicks something,
    // keep them on the Purchase dashboard.
    const settle = (k, from) => { if (touched) return; const a = document.querySelector('.view.active'); if (!a || from.includes(a.id)) PUP.open('dashboard'); if (k < 8) setTimeout(() => settle(k + 1, from), 750); };
    let touched = false;
    document.addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });
    document.addEventListener('keydown', () => { touched = true; }, { capture: true, once: true });
    setTimeout(land, 450);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
