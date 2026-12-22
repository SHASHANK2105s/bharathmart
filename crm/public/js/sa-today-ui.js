/* Super Admin "Today" command centre on the Control Tower (owner, 30 Oct 2026). One section under the quick actions:
 *   - live work figures (enquiries, call-backs, approvals) and business figures for a chosen period (new enquiries,
 *     quotations sent, orders confirmed, money collected), each with its written definition (GET /api/admin/today);
 *   - "Waiting for your decision": price / discount approvals, commercial exceptions, payments to verify, expense
 *     claims and spare-part requests in one list, oldest first, each opening the screen where it is decided.
 * Every tile opens the screen behind its number. Read-only; nothing is changed from here. Loaded after app.js.
 * 2 Nov 2026 (two-panel model): business graphs from GET /api/admin/analytics (the Sales Analytics figures, so the two
 * screens agree): enquiries and orders by month, order value and money collected by month, the sales funnel and the
 * enquiry sources for the period; the Sales Engineer activity table; the older Control Tower sections are folded
 * under "More detail" so the screen reads top-down: figures, decisions, graphs, team. Colours: the validated palette
 * slots 1-2 (#2a78d6, #eb6834), as Sales Analytics. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  // ₹ in lakh / crore, as the rest of the Control Tower shows money.
  const inr = (n) => {
    const v = Number(n) || 0; const a = Math.abs(v);
    if (a >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
    if (a >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`;
    return `₹${Math.round(v).toLocaleString('en-IN')}`;
  };
  const IST = 5.5 * 3600e3;
  const isoDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
  const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['30d', 'Last 30 days'], ['quarter', 'This quarter'], ['custom', 'Custom dates']];
  function range(key) {
    const now = Date.now(); const t = isoDay(now); const d = new Date(now + IST);
    if (key === 'today') return [t, t];
    if (key === 'week') { const dow = (d.getUTCDay() + 6) % 7; return [isoDay(now - dow * 86400e3), t]; }
    if (key === '30d') return [isoDay(now - 29 * 86400e3), t];
    if (key === 'quarter') { const m = Math.floor(d.getUTCMonth() / 3) * 3; return [`${d.getUTCFullYear()}-${String(m + 1).padStart(2, '0')}-01`, t]; }
    return [`${t.slice(0, 7)}-01`, t];
  }
  let pref = 'month'; try { pref = sessionStorage.getItem('tp.saTodayPeriod') || 'month'; } catch (_) { /* per tab only */ }
  const st = { key: PERIODS.some(([k]) => k === pref) ? pref : 'month', from: '', to: '', data: null, busy: false, kind: '', charts: null, chartsError: '' };
  const C1 = '#2a78d6'; const C2 = '#eb6834'; const GRID = '#e8edf3'; const TICK = '#64748b';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = (k) => (/^\d{4}-\d{2}$/.test(k) ? `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}` : k);
  const charts = {};
  // Deciding from the list (owner, 2 Nov 2026): Approve / Reject on the row, through each module's own decision route,
  // so its rules apply unchanged (no self-approval, financial limits, required reasons, audit). Technical sign-off has
  // 7 stages and stays on its own screen (Open).
  const DECIDE = {
    discount: { yes: 'Approve', no: 'Reject', needNo: true, call: (i, ok, note) => api(`/quotations/${encodeURIComponent(i.id)}/approval`, { method: 'PATCH', body: ok ? { status: 'approved', comments: note || undefined, reason: note || undefined } : { status: 'rejected', reason: note } }) },
    payment_check: { yes: 'Verify', no: 'Reject', needNo: true, hint: 'Verify only after you see the money in the bank statement.', call: (i, ok, note) => api(`/collections/reports/${encodeURIComponent(i.id)}/review`, { method: 'POST', body: { decision: ok ? 'verify' : 'reject', note: note || '' } }) },
    expense: { yes: 'Approve', no: 'Reject', needNo: true, call: (i, ok, note) => api(`/expenses/${encodeURIComponent(i.id)}/status`, { method: 'PATCH', body: { status: ok ? 'approved' : 'rejected', notes: note || undefined } }) },
    spare_request: { yes: 'Approve', no: 'Reject', call: (i, ok) => api(`/spares/requests/${encodeURIComponent(i.id)}`, { method: 'PATCH', body: { status: ok ? 'approved' : 'rejected' } }) },
    spare_discount: { yes: 'Approve discount', no: 'Reject', needYes: true, needNo: true, call: (i, ok, note) => api(`/spare-discounts/requests/${encodeURIComponent(i.id)}/super-admin-decision`, {
      method: 'POST', body: { decision: ok ? 'approve' : 'reject', approved_discount_pct: ok ? i.requested_discount_pct : undefined, note },
    }) },
    campaign: { yes: 'Approve', no: 'Reject', needNo: true, call: (i, ok, note) => api(`/marketing/${encodeURIComponent(i.id)}/decision`, { method: 'PATCH', body: { status: ok ? 'approved' : 'rejected', decision_notes: note || undefined } }) },
    marketing_budget_allocation: { yes: 'Approve requested amount', no: 'Reject', needNo: true, call: (i, ok, note) => api(`/marketing-panel/budgets/${encodeURIComponent(i.id)}/decision`, { method: 'POST', body: { decision: ok ? 'approved' : 'rejected', approved_amount: ok ? i.amount : undefined, reason: note || undefined } }) },
    marketing_budget_revision: { yes: 'Approve requested increase', no: 'Reject', needNo: true, call: (i, ok, note) => api(`/marketing-panel/budget-revisions/${encodeURIComponent(i.id)}/decision`, { method: 'POST', body: { decision: ok ? 'approved' : 'rejected', approved_amount: ok ? i.amount : undefined, reason: note || undefined } }) },
    commercial_exception: { yes: 'Approve', no: 'Reject', needYes: true, needNo: true, call: (i, ok, note) => api(`/commercial-exceptions/${encodeURIComponent(i.id)}/decision`, { method: 'POST', body: { decision: ok ? 'approve' : 'reject', reason: note } }) },
  };
  // Company approval policy (10 Nov 2026): the other departments' final approvals, decided here too.
  const dec = (url, method = 'POST') => (i, ok, note) => api(url(i), { method, body: { decision: ok ? 'approve' : 'reject', note: note || undefined } });
  Object.assign(DECIDE, {
    purchase_request: { yes: 'Approve', no: 'Reject', call: dec((i) => `/purchase-panel/requests/${encodeURIComponent(i.id)}/decision`) },
    purchase_order: { yes: 'Approve', no: 'Reject', call: dec((i) => `/purchase-panel/orders/${encodeURIComponent(i.id)}/decision`) },
    credit_note: { yes: 'Approve', no: 'Reject', needNo: true, call: dec((i) => `/accounts-panel/credit-notes/${encodeURIComponent(i.id)}/decision`) },
    refund: { yes: 'Approve', no: 'Reject', needNo: true, call: dec((i) => `/accounts-panel/refunds/${encodeURIComponent(i.id)}/decision`) },
    production_change: { yes: 'Approve', no: 'Reject', needNo: true, call: dec((i) => `/production-panel/jobs/${encodeURIComponent(i.order_id)}/changes/${encodeURIComponent(i.id)}`, 'PATCH') },
  });
  const keyOf = (i) => `${i.kind}:${i.id}`;

  // Opens a menu screen (the grouped menu when present, else the app's own button), then runs an optional step there.
  function go(view, then) {
    const b = document.querySelector(`#shdNav [data-shd-view="${view}"]`) || document.querySelector(`#navList .nav-item[data-view="${view}"]`);
    if (!b) return; b.click();
    if (then) setTimeout(then, 450);
  }
  // Enquiries opened on the same definition as the figure (app.js filterLeadsToView).
  const leads = (type) => () => { if (typeof window.filterLeadsToView === 'function') window.filterLeadsToView(type); };

  function tile(label, value, def, opts = {}) {
    const tone = opts.tone ? ` sat-${opts.tone}` : '';
    return `<button type="button" class="sat-tile${tone}" data-go="${esc(opts.go || '')}" data-step="${esc(opts.step || '')}" title="${esc(def)}">
      <span class="sat-label">${esc(label)}</span><span class="sat-value">${value}</span>${opts.sub ? `<span class="sat-sub">${opts.sub}</span>` : ''}</button>`;
  }
  const STEPS = { unassigned: leads('unassigned'), not_called: leads('not_called'), later_today: leads('cb_later_today'), overdue: leads('overdue') };

  function render() {
    const box = $('saToday'); if (!box) return;
    const d = st.data; const D = (d && d.definitions) || {};
    const periodLabel = st.key === 'custom' ? `${st.from} to ${st.to}` : (PERIODS.find(([k]) => k === st.key) || [, ''])[1];
    const head = `<div class="sat-head">
        <div><h2>Today's command centre</h2><p>Work figures are live; business figures are for the period chosen. Hover a figure for its definition; click it to open the list.</p></div>
        <div class="sat-period">
          <label for="satPeriod">Business period</label>
          <select id="satPeriod">${PERIODS.map(([k, t]) => `<option value="${k}" ${k === st.key ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <button type="button" class="btn btn-ghost btn-sm" id="satBriefBtn" aria-expanded="${st.briefOpen ? 'true' : 'false'}">Daily summary</button>
          <span class="sat-custom" ${st.key === 'custom' ? '' : 'hidden'}><input type="date" id="satFrom" value="${esc(st.from)}" aria-label="From"><input type="date" id="satTo" value="${esc(st.to)}" aria-label="To"><button type="button" class="btn btn-ghost btn-sm" id="satApply">Apply</button></span>
        </div>
      </div>${st.briefOpen ? `<div class="sat-brief" role="region" aria-label="Daily summary">
        <div class="sat-brief-head"><b>Daily summary</b><span>Sent to every Super Admin at 9:00 am: in the app, and by email / WhatsApp when those are set up. Switch it off in Setup &gt; Staff notifications.</span></div>
        <pre>${st.brief ? esc(st.brief.text) : (st.briefError ? esc(st.briefError) : 'Loading…')}</pre></div>` : ''}`;
    if (!d) {
      box.innerHTML = head + (st.error ? `<div class="sat-error" role="alert">${esc(st.error)} <button type="button" class="btn btn-ghost btn-sm" id="satRetry">Try again</button></div>`
        : '<div class="sat-skeleton" aria-busy="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>');
      wire(); return;
    }
    const e = d.enquiries; const q = d.quotations; const o = d.orders; const a = d.after_sales; const ap = d.approvals;
    const groups = `
      <div class="sat-group"><h3>Enquiries and calls <span>live</span></h3><div class="sat-grid">
        ${tile('Open enquiries', num(e.open), D.enquiries_open, { go: 'enquiries' })}
        ${tile(`New (${periodLabel.toLowerCase()})`, num(e.new_in_period), D.enquiries_new, { go: 'enquiries' })}
        ${tile('Unassigned', num(e.unassigned), D.unassigned, { go: 'enquiries', step: 'unassigned', tone: e.unassigned ? 'warn' : '' })}
        ${tile('Not called yet', num(e.awaiting_first_call), D.awaiting_first_call, { go: 'enquiries', step: 'not_called', tone: e.awaiting_first_call ? 'warn' : '' })}
        ${tile('Call-backs later today', num(e.followups_today), D.followups_today, { go: 'enquiries', step: 'later_today' })}
        ${tile('Overdue call-backs', num(e.followups_overdue), D.followups_overdue, { go: 'enquiries', step: 'overdue', tone: e.followups_overdue ? 'bad' : '' })}
      </div></div>
      <div class="sat-group"><h3>Quotations and orders</h3><div class="sat-grid">
        ${tile('Active quotations', num(q.active), D.quotations_active, { go: 'quotations', sub: `${inr(q.active_value)} quoted` })}
        ${tile('Awaiting price approval', num(q.awaiting_approval), D.quotations_awaiting_approval, { go: 'quotations', tone: q.awaiting_approval ? 'warn' : '' })}
        ${tile(`Quotations sent (${periodLabel.toLowerCase()})`, num(q.sent_in_period), D.quotations_sent, { go: 'quotations' })}
        ${tile(`Orders confirmed (${periodLabel.toLowerCase()})`, num(o.confirmed_in_period), D.orders_confirmed, { go: 'orders', sub: `${inr(o.confirmed_value)} incl. GST` })}
        ${tile(`Collected (${periodLabel.toLowerCase()})`, inr(o.collected_in_period), D.collected, { go: 'accounts', tone: 'good' })}
        ${tile('Outstanding from customers', inr(o.outstanding), D.outstanding, { go: 'accounts' })}
      </div></div>
      <div class="sat-group sat-narrow"><h3>After-sales <span>live</span></h3><div class="sat-grid">
        ${tile('Open service complaints', num(a.complaints_open), D.complaints_open, { go: 'servicecomplaints', tone: a.complaints_open ? 'warn' : '' })}
        ${tile('AMC ending in 30 days', num(a.amc_expiring_30d), D.amc_expiring, { go: 'amc' })}
      </div></div>`;
    const KIND = { discount: 'Price / discount', commercial_exception: 'Commercial exception', payment_check: 'Payment to verify', expense: 'Expense claim', spare_request: 'Spare-part request', spare_discount: 'Spare-part discount', technical_gate: 'Technical sign-off', campaign: 'Marketing campaign', marketing_budget_allocation: 'Marketing channel budget', marketing_budget_revision: 'Marketing budget increase', purchase_request: 'Purchase request', purchase_order: 'Purchase order', credit_note: 'Credit note', refund: 'Refund', production_change: 'Production change' };
    const kinds = Object.keys(ap.by_kind || {});
    const rows = ap.items.filter((i) => !st.kind || i.kind === st.kind);
    const queue = `<div class="sat-queue">
        <div class="sat-queue-head"><h3>Waiting for your decision <span class="sat-count">${num(ap.total)}</span></h3>
          ${kinds.length ? `<div class="sat-chips" role="group" aria-label="Filter by type"><button type="button" class="sat-chip ${st.kind ? '' : 'on'}" data-kind="">All</button>${kinds.map((k) => `<button type="button" class="sat-chip ${st.kind === k ? 'on' : ''}" data-kind="${esc(k)}">${esc(KIND[k] || k)} (${ap.by_kind[k]})</button>`).join('')}</div>` : ''}</div>
        ${ap.total ? `<div class="sat-table-wrap"><table class="sat-table"><thead><tr><th>Type</th><th>Reference</th><th>Details</th><th>Requested by</th><th class="r">Amount</th><th class="r">Waiting</th><th></th></tr></thead><tbody>
          ${rows.map((i) => { const dc = DECIDE[i.kind]; const k = keyOf(i); const on = st.deciding && st.deciding.key === k; const pon = st.pricing && st.pricing.key === k;
            return `<tr class="${on ? 'sat-deciding' : ''}"><td class="q-type">${esc(i.label)}</td><td class="q-ref"><b>${esc(i.ref)}</b>${i.customer ? `<div class="sat-muted">${esc(i.customer)}</div>` : ''}</td>
            <td class="q-det">${esc(i.detail)}${(i.recommendations || []).map((r) => `<div class="sat-muted" title="${esc(r.remarks || '')}">${esc(r.name || 'Reviewer')} ${r.recommendation === 'approve' ? 'recommends approval' : r.recommendation === 'reject' ? 'recommends rejection' : 'notes'}: ${esc(String(r.remarks || '').slice(0, 70))}</div>`).join('')}${i.kind === 'discount' && i.quoted && i.amount && i.quoted !== i.amount ? `<div class="sat-muted">Asked ${inr(i.amount)} · quoted ${inr(i.quoted)}</div>` : ''}</td><td class="q-who">${i.requester ? `<span class="q-by">By </span>${esc(i.requester)}` : ''}</td>
            <td class="r q-amt">${i.amount ? inr(i.amount) : '<span class="q-none">—</span>'}</td><td class="r q-wait ${i.waiting_days >= 3 ? 'sat-late' : ''}">${i.waiting_days ? `${i.waiting_days} day${i.waiting_days === 1 ? '' : 's'}` : 'today'}</td>
            <td class="r sat-acts q-acts">${i.kind === 'discount' ? `<button type="button" class="btn btn-primary btn-sm" data-price="${esc(k)}">Decide price</button>` : dc ? `<button type="button" class="btn btn-primary btn-sm" data-decide="${esc(k)}" data-ok="1">${dc.yes}</button><button type="button" class="btn btn-ghost btn-sm sat-no" data-decide="${esc(k)}" data-ok="0">${dc.no}</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-open="${esc(i.open)}">Open</button></td></tr>
            ${on ? decideRow(i, dc) : ''}${pon ? priceRow(i) : ''}`; }).join('')}
          </tbody></table></div>${ap.total > ap.items.length ? `<p class="sat-muted">Showing the ${ap.items.length} waiting longest of ${num(ap.total)}.</p>` : ''}`
          : '<p class="sat-empty">Nothing is waiting for a decision.</p>'}
      </div>`;
    box.innerHTML = head + `<div class="sat-groups">${groups}</div>` + queue + updatesHtml(d.updates || []) + graphsHtml(periodLabel) + teamHtml(d.team || [], periodLabel)
      + `<p class="sat-asof">Updated ${esc(new Date(d.as_of).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))} · ${esc(d.period.from)} to ${esc(d.period.to)}</p>`;
    wire(); drawCharts();
  }

  function decideRow(i, dc) {
    const ok = st.deciding.ok; const need = ok ? dc.needYes : dc.needNo;
    return `<tr class="sat-decide-row"><td colspan="7"><div class="sat-decide">
      <b>${esc(ok ? dc.yes : dc.no)} ${esc(i.label.toLowerCase())} ${esc(i.ref)}${i.amount ? ` (${inr(i.amount)})` : ''}?</b>
      ${dc.hint && ok ? `<span class="sat-muted">${esc(dc.hint)}</span>` : ''}
      <label class="sat-reason">${need ? 'Reason <span class="sat-req">required</span>' : 'Note (optional)'}<textarea id="satReason" rows="2" maxlength="500" placeholder="${need ? 'Why? The requester sees this.' : 'Anything the requester should know'}">${esc(st.deciding.note || '')}</textarea></label>
      <div class="sat-decide-btns"><button type="button" class="btn ${ok ? 'btn-primary' : 'btn-danger'} btn-sm" id="satConfirm" ${st.deciding.busy ? 'disabled' : ''}>${esc(ok ? dc.yes : dc.no)}</button><button type="button" class="btn btn-ghost btn-sm" id="satCancel">Cancel</button>
        <span class="sat-decide-msg" role="status">${esc(st.deciding.error || '')}</span></div>
    </div></td></tr>`;
  }
  // ---- Customer price decision (28 Nov 2026) ------------------------------------------------------------------
  // Every machine with its list price and the customer's price; the Super Admin approves the customer's price, sets
  // another price per machine (at least the customer's price, at most the list price), sends it back with a
  // question, or rejects it. The salesman sees the answer under Quotations > Price requests and on the call card.
  const rs = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const unitOf = (it) => Math.round((Number(it.unit_price) || 0) * (1 - (Number(it.discount_pct) || 0) / 100));
  function priceRow(i) {
    const pr = st.pricing;
    if (pr.loading) return '<tr class="sat-decide-row"><td colspan="7"><div class="sat-decide">Loading the machines…</div></td></tr>';
    const items = (pr.q && pr.q.items) || [];
    const val = (it) => (pr.prices[it.line_number] != null && pr.prices[it.line_number] !== '' ? Number(pr.prices[it.line_number]) : unitOf(it));
    const sum = (f) => items.reduce((a, it) => a + f(it) * (Number(it.quantity) || 1), 0);
    const list = sum((it) => Number(it.unit_price) || 0); const asked = sum(unitOf); const mine = sum(val);
    const changed = items.some((it) => Math.round(val(it)) !== unitOf(it));
    return `<tr class="sat-decide-row"><td colspan="7"><div class="sat-decide sat-price">
      <b>${items.some((it) => !it.product_code) ? 'Custom machine price' : items.some((it) => Number(it.discount_pct) > 0) ? 'Customer price' : 'Quotation sent for approval (list price)'} for ${esc(i.ref)}${i.customer ? ` · ${esc(i.customer)}` : ''}</b>
      ${pr.q && (pr.q.discount_reason || pr.q.expected_price_reason) ? `<span class="sat-muted">Salesman’s note: “${esc(pr.q.discount_reason || pr.q.expected_price_reason)}”</span>` : ''}
      <table class="sat-price-t"><thead><tr><th>Machine</th><th class="r">Qty</th><th class="r">List price, each</th><th class="r">Customer asks, each</th><th class="r">Approve at, each</th></tr></thead><tbody>
        ${items.map((it) => `<tr><td>${esc(it.item_name)}${it.product_code ? '' : ' <span class="sat-custom">Custom machine</span>'}${it.description ? `<div class="sat-muted">${esc(String(it.description).split(/\r?\n/).filter((x) => it.product_code ? /^(Capacity|Speed):/.test(x) : x.trim()).join(' · '))}</div>` : ''}</td>
          <td class="r">${num(it.quantity)}</td><td class="r">${rs(it.unit_price)}</td><td class="r">${rs(unitOf(it))}${Number(it.discount_pct) > 0 ? `<div class="sat-muted">${(+it.discount_pct).toFixed(1)}% less</div>` : ''}</td>
          <td class="r"><input type="number" class="sat-price-in" data-line="${esc(it.line_number)}" ${it.product_code ? `min="${unitOf(it)}" max="${Math.round(Number(it.unit_price) || 0)}"` : 'min="1"'} step="1" value="${Math.round(val(it))}" aria-label="Approved price for ${esc(it.item_name)}"></td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total before GST</td><td></td><td class="r">${rs(list)}</td><td class="r">${rs(asked)}</td><td class="r"><b>${rs(mine)}</b></td></tr></tfoot></table>
      <label class="sat-reason">Note to the salesman (required; kept in the audit log)<textarea id="satPriceNote" rows="2" maxlength="500" placeholder="e.g. Best we can do is ₹95,000 each; confirm advance 30%">${esc(pr.note || '')}</textarea></label>
      <div class="sat-decide-btns">
        <button type="button" class="btn btn-primary btn-sm" data-pact="approve" ${pr.busy || changed ? 'disabled' : ''} title="${changed ? 'You changed a price: use “Approve with my prices”' : ''}">${items.some((it) => Number(it.discount_pct) > 0) ? 'Approve customer’s price' : 'Approve quotation'}</button>
        <button type="button" class="btn btn-primary btn-sm" data-pact="change" ${pr.busy || !changed ? 'disabled' : ''}>Approve with my prices</button>
        <button type="button" class="btn btn-ghost btn-sm" data-pact="sendback" ${pr.busy ? 'disabled' : ''}>Send back with a question</button>
        <button type="button" class="btn btn-ghost btn-sm sat-no" data-pact="reject" ${pr.busy ? 'disabled' : ''}>Reject</button>
        <button type="button" class="btn btn-ghost btn-sm" data-pact="cancel">Cancel</button>
        <span class="sat-decide-msg" role="status">${esc(pr.error || '')}</span></div>
    </div></td></tr>`;
  }
  async function openPricing(key) {
    const item = (st.data.approvals.items || []).find((x) => keyOf(x) === key); if (!item) return;
    st.deciding = null; st.pricing = { key, id: item.id, loading: true, prices: {}, note: '' }; render();
    try { st.pricing.q = await api(`/quotations/${encodeURIComponent(item.id)}`); } catch (e) { st.pricing.error = e.message || 'Could not load the quotation.'; }
    st.pricing.loading = false; render();
  }
  async function pricingAction(kind) {
    const pr = st.pricing; if (!pr || pr.busy) return;
    if (kind === 'cancel') { st.pricing = null; render(); return; }
    const note = (pr.note || '').trim();
    if (note.length < 5) { pr.error = 'Write a note for the salesman (at least 5 characters).'; render(); const n = $('satPriceNote'); if (n) n.focus(); return; }
    const items = (pr.q && pr.q.items) || [];
    const body = kind === 'approve' ? { status: 'approved', comments: note, reason: note }
      : kind === 'change' ? { action: 'approve_lower', reason: note, approved_unit_prices: Object.fromEntries(items.map((it) => [String(it.line_number), pr.prices[it.line_number] != null && pr.prices[it.line_number] !== '' ? Number(pr.prices[it.line_number]) : unitOf(it)])) }
      : { status: kind === 'reject' ? 'rejected' : 'clarification_requested', reason: note, comments: note };
    pr.busy = true; pr.error = ''; render();
    try {
      await api(`/quotations/${encodeURIComponent(pr.id)}/approval`, { method: 'PATCH', body });
      st.pricing = null;
      if (typeof toast === 'function') toast({ approve: 'Customer’s price approved', change: 'Approved with your prices: sent to the salesman', sendback: 'Sent back to the salesman', reject: 'Price rejected' }[kind], 'ok');
      await load(); if (typeof window.refresh === 'function') window.refresh().catch(() => {});
    } catch (e) { pr.busy = false; pr.error = e.message || 'Could not save.'; render(); }
  }
  async function confirmDecision() {
    const dd = st.deciding; if (!dd || dd.busy) return;
    const item = (st.data.approvals.items || []).find((i) => keyOf(i) === dd.key); const dc = item && DECIDE[item.kind]; if (!dc) return;
    const note = ($('satReason') ? $('satReason').value : '').trim(); dd.note = note;
    const need = dd.ok ? dc.needYes : dc.needNo;
    if (need && note.length < 5) { dd.error = 'Write the reason (at least 5 characters).'; render(); const r = $('satReason'); if (r) r.focus(); return; }
    dd.busy = true; dd.error = ''; render();
    try {
      await dc.call(item, dd.ok, note);
      st.deciding = null;
      if (typeof toast === 'function') toast(`${dd.ok ? (dc.yes === 'Verify' ? 'Verified' : 'Approved') : 'Rejected'}: ${item.label} ${item.ref}`, 'ok');
      await load();
      // The other screens (Quotations, Expenses, Spares...) read the shared data loaded at start; reload it so they show
      // the decision too (10 Nov 2026: an approved quotation still showed "Pending approval" on Quotations).
      if (typeof window.refresh === 'function') window.refresh().catch(() => {});
    } catch (e) {
      dd.busy = false;
      dd.error = (e && e.message) || 'Could not record the decision.';
      // The approver is above their limit or the rule needs a reason: say so and keep the form open.
      render(); const r = $('satReason'); if (r) r.focus();
    }
  }

  // ---------------------------------------------------------------- graphs
  const card = (id, title, take, extra = '') => `<figure class="sat-chart-card${extra}"><figcaption><b>${esc(title)}</b><span id="${id}Take">${esc(take || '')}</span></figcaption>
      <div class="sat-chart"><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div><table class="sr-only" id="${id}Table"></table></figure>`;
  function graphsHtml(periodLabel) {
    if (st.chartsError) return `<div class="sat-graphs"><h3>Business trend</h3><div class="sat-error" role="alert">${esc(st.chartsError)} <button type="button" class="btn btn-ghost btn-sm" id="satChartsRetry">Try again</button></div></div>`;
    if (!st.charts) return '<div class="sat-graphs"><h3>Business trend</h3><div class="sat-skeleton sat-skeleton-charts" aria-busy="true"><span></span><span></span><span></span><span></span></div></div>';
    const p = periodLabel.toLowerCase();
    return `<div class="sat-graphs"><h3>Business trend <span>last 6 months · funnel and sources for ${esc(p)}</span></h3><div class="sat-chart-grid">
      ${card('satChTrend', 'Enquiries and orders by month', '')}
      ${card('satChMoney', 'Order value and money collected by month', '')}
      ${card('satChFunnel', `Sales funnel (${p})`, '')}
      ${card('satChSource', `Where enquiries come from (${p})`, '')}
    </div></div>`;
  }
  function tableFor(id, head, rows) {
    const t = $(`${id}Table`); if (!t) return;
    t.innerHTML = `<caption>${esc(id)}</caption><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  const take = (id, text) => { const el = $(`${id}Take`); if (el) el.textContent = st.emptyIds && st.emptyIds.has(id) && !charts[id] ? '' : text; };
  // A chart with nothing to show becomes a sentence, not empty axes.
  function empty(id, text) {
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    const el = $(id); if (el && el.parentElement) el.parentElement.innerHTML = `<div class="sat-chart-empty">${esc(text)}</div>`;
    st.emptyIds = (st.emptyIds || new Set()).add(id);
  }
  function draw(id, config) {
    const el = $(id); if (!el || typeof Chart !== 'function') return;
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(el, config);
  }
  const base = (opts = {}) => ({
    responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: !!opts.legend, position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, color: '#334155', font: { size: 11 } } },
      tooltip: { callbacks: opts.tip ? { label: opts.tip } : {} } },
    scales: {
      x: { grid: { display: !!opts.horizontal, color: GRID }, ticks: { color: TICK, font: { size: 11 }, ...(opts.xTicks || {}) }, beginAtZero: true },
      y: { grid: { display: !opts.horizontal, color: GRID }, ticks: { color: TICK, font: { size: 11 }, ...(opts.yTicks || {}) }, beginAtZero: true },
    },
    ...(opts.horizontal ? { indexAxis: 'y' } : {}),
  });
  const bars = (data, color, label) => ({ label, data, backgroundColor: color, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 26, categoryPercentage: 0.7, barPercentage: 0.9 });
  function drawCharts() {
    st.emptyIds = new Set();
    const c = st.charts; if (!c) { const r = $('satChartsRetry'); if (r) r.onclick = loadCharts; return; }
    const tr = c.trend.trend || [];
    const months = tr.map((t) => monthLabel(t.period));
    draw('satChTrend', { type: 'bar', data: { labels: months, datasets: [bars(tr.map((t) => t.enquiries), C1, 'Enquiries'), bars(tr.map((t) => t.orders), C2, 'Orders')] },
      options: base({ legend: true, yTicks: { precision: 0 } }) });
    tableFor('satChTrend', ['Month', 'Enquiries', 'Orders'], tr.map((t) => [monthLabel(t.period), t.enquiries, t.orders]));
    const best = tr.slice().sort((a, b) => b.orders - a.orders)[0];
    take('satChTrend', best && best.orders ? `Most orders in ${monthLabel(best.period)} (${best.orders}).` : 'No orders in the last 6 months.');
    draw('satChMoney', { type: 'bar', data: { labels: months, datasets: [bars(tr.map((t) => Math.round(t.order_value)), C1, 'Order value'), bars(tr.map((t) => Math.round(t.collected)), C2, 'Collected')] },
      options: base({ legend: true, yTicks: { callback: (v) => inr(v) }, tip: (ctx) => `${ctx.dataset.label}: ${inr(ctx.parsed.y)}` }) });
    tableFor('satChMoney', ['Month', 'Order value', 'Collected'], tr.map((t) => [monthLabel(t.period), inr(t.order_value), inr(t.collected)]));
    const ov = tr.reduce((s, t) => s + t.order_value, 0); const col = tr.reduce((s, t) => s + t.collected, 0);
    take('satChMoney', ov ? `Collected ${inr(col)} of ${inr(ov)} ordered (${Math.round((col / ov) * 100)}%).` : 'No orders in the last 6 months.');
    const fn = c.period.funnel || []; const top = (fn[0] && fn[0].count) || 0;
    if (!top) empty('satChFunnel', 'No new enquiries in this period yet. Choose a longer period at the top to see the funnel.');
    else draw('satChFunnel', { type: 'bar', data: { labels: fn.map((f) => f.stage), datasets: [bars(fn.map((f) => f.count), C1, 'Enquiries')] },
      options: base({ horizontal: true, xTicks: { precision: 0 }, tip: (ctx) => `${ctx.parsed.x} (${top ? Math.round((ctx.parsed.x / top) * 100) : 0}% of enquiries)` }) });
    tableFor('satChFunnel', ['Stage', 'Enquiries', '% of all'], fn.map((f) => [f.stage, f.count, top ? `${Math.round((f.count / top) * 100)}%` : '—']));
    const won = fn.find((f) => f.stage === 'Won');
    take('satChFunnel', top ? `${won ? won.count : 0} of ${top} enquiries won so far (${top ? Math.round(((won ? won.count : 0) / top) * 100) : 0}%).` : 'No enquiries in this period.');
    const src = (c.period.sources || []).slice(); const shown = src.slice(0, 6); const rest = src.slice(6).reduce((s, x) => s + x.enquiries, 0);
    if (rest) shown.push({ source: 'Other', enquiries: rest });
    if (!src.length) empty('satChSource', 'No new enquiries in this period yet.');
    else draw('satChSource', { type: 'bar', data: { labels: shown.map((x) => x.source), datasets: [bars(shown.map((x) => x.enquiries), C1, 'Enquiries')] },
      options: base({ horizontal: true, xTicks: { precision: 0 } }) });
    tableFor('satChSource', ['Source', 'Enquiries', 'Won'], src.map((x) => [x.source, x.enquiries, x.won]));
    take('satChSource', src[0] ? `${src[0].source} brings the most (${src[0].enquiries}).` : 'No enquiries in this period.');
  }
  async function loadCharts() {
    st.chartsError = '';
    const [from, to] = st.key === 'custom' ? [st.from, st.to] : range(st.key);
    const d = new Date(Date.now() + IST); const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 5, 1));
    const sixFrom = m.toISOString().slice(0, 10);
    try {
      const [period, trend] = await Promise.all([api(`/admin/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`), api(`/admin/analytics?from=${sixFrom}&to=${isoDay(Date.now())}`)]);
      st.charts = { period, trend };
    } catch (e) { st.charts = null; st.chartsError = (e && e.message) || 'Could not load the graphs.'; }
    render();
  }

  // ---------------------------------------------------------------- team
  // Important updates (4 Nov 2026, services/sa-updates.js): the latest key steps by the team, newest first.
  function updatesHtml(list) {
    const when = (t) => {
      const d = new Date(Number(t));
      return new Date().toDateString() === d.toDateString()
        ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
        : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    };
    const rows = list.map((u) => `<li class="${u.important ? 'imp' : ''}">
        <span class="sat-upd-time">${esc(when(u.at))}</span>
        <span class="sat-upd-main"><b>${u.important ? '● ' : ''}${esc(u.label)}</b> <span class="sat-muted">${esc(u.ref || '')}</span>${u.customer ? ` · ${esc(u.customer)}` : ''}<span class="sat-upd-who">by ${esc(u.who)}</span></span>
        ${u.open ? `<button type="button" class="btn btn-ghost btn-sm" data-go="${esc(u.open)}">Open</button>` : ''}</li>`).join('');
    return `<div class="sat-updates"><div class="sat-queue-head"><h3>Important updates <span class="sat-count">${num(list.length)}</span></h3>
        <span class="sat-muted">Last 3 days. Those marked ● also reach your notifications.</span></div>
        ${list.length ? `<ul class="sat-upd-list">${rows}</ul>` : '<p class="sat-empty">No important updates in the last 3 days.</p>'}</div>`;
  }

  function teamHtml(all, periodLabel) {
    if (!all.length) return '';
    const p = periodLabel.toLowerCase();
    // Most important first: orders, then overdue call-backs, then the size of the open book.
    const sorted = all.slice().sort((a, b) => b.order_value - a.order_value || b.overdue_callbacks - a.overdue_callbacks || b.open_enquiries - a.open_enquiries || a.name.localeCompare(b.name));
    const rows = st.teamAll ? sorted : sorted.slice(0, 8);
    return `<div class="sat-team"><h3>Sales Engineers <span>${esc(p)}</span></h3><div class="sat-table-wrap"><table class="sat-table"><thead><tr>
      <th>Sales Engineer</th><th class="r">Open enquiries</th><th class="r">Calls</th><th class="r">Quotations sent</th><th class="r">Orders</th><th class="r">Order value${rows.some((u) => u.target_revenue) ? ' vs target' : ''}</th><th class="r">Overdue call-backs</th></tr></thead><tbody>
      ${rows.map((u) => `<tr><td><button type="button" class="sat-person" data-owner="${esc(u.user_id)}" data-name="${esc(u.name)}">${esc(u.name)}</button>${u.area ? `<div class="sat-muted">${esc(u.area)}</div>` : ''}</td>
        <td class="r">${num(u.open_enquiries)}</td><td class="r">${num(u.calls)}${u.target_calls ? `<div class="sat-muted">of ${num(u.target_calls)} target</div>` : ''}</td><td class="r">${num(u.quotations_sent)}</td><td class="r">${num(u.orders)}</td>
        <td class="r">${u.order_value ? inr(u.order_value) : '—'}${u.target_revenue ? `<div class="sat-target"><span class="sat-bar"><i style="width:${Math.min(100, Math.round((u.order_value / u.target_revenue) * 100))}%"></i></span>${Math.round((u.order_value / u.target_revenue) * 100)}% of ${inr(u.target_revenue)}</div>` : ''}</td>
        <td class="r ${u.overdue_callbacks ? 'sat-late' : ''}">${num(u.overdue_callbacks)}</td></tr>`).join('')}
      </tbody></table></div><p class="sat-muted">Click a name to open that person's enquiries.${sorted.length > 8 ? ` <button type="button" class="sat-link" id="satTeamAll">${st.teamAll ? 'Show the top 8' : `Show all ${sorted.length}`}</button>` : ''}</p></div>`;
  }

  function wire() {
    const bb = $('satBriefBtn');
    if (bb) bb.onclick = async () => {
      st.briefOpen = !st.briefOpen; render();
      if (st.briefOpen) { try { st.brief = await api('/admin/daily-brief'); st.briefError = ''; } catch (e) { st.briefError = (e && e.message) || 'Could not build the summary.'; } render(); }
    };
    const sel = $('satPeriod');
    if (sel) sel.onchange = () => {
      st.key = sel.value; try { sessionStorage.setItem('tp.saTodayPeriod', st.key); } catch (_) { /* per tab only */ }
      if (st.key === 'custom') { if (!st.from) [st.from, st.to] = range('month'); render(); return; }
      load();
    };
    const apply = $('satApply'); if (apply) apply.onclick = () => { st.from = $('satFrom').value; st.to = $('satTo').value; if (st.from && st.to) load(); };
    const retry = $('satRetry'); if (retry) retry.onclick = () => load();
    document.querySelectorAll('#saToday [data-go]').forEach((b) => { b.onclick = () => { if (b.dataset.go) go(b.dataset.go, STEPS[b.dataset.step]); }; });
    document.querySelectorAll('#saToday [data-kind]').forEach((b) => { b.onclick = () => { st.kind = b.dataset.kind; render(); }; });
    document.querySelectorAll('#saToday [data-decide]').forEach((b) => { b.onclick = () => { st.deciding = { key: b.dataset.decide, ok: b.dataset.ok === '1', note: '' }; render(); const r = $('satReason'); if (r) r.focus(); }; });
    document.querySelectorAll('#saToday [data-price]').forEach((b) => { b.onclick = () => openPricing(b.dataset.price); });
    document.querySelectorAll('#saToday [data-pact]').forEach((b) => { b.onclick = () => pricingAction(b.dataset.pact); });
    document.querySelectorAll('#saToday .sat-price-in').forEach((inp) => { inp.onchange = () => { if (st.pricing) { st.pricing.prices[inp.dataset.line] = inp.value; render(); } }; });
    const pn = $('satPriceNote'); if (pn) pn.oninput = () => { if (st.pricing) st.pricing.note = pn.value; };
    const cf = $('satConfirm'); if (cf) cf.onclick = confirmDecision;
    const cc = $('satCancel'); if (cc) cc.onclick = () => { st.deciding = null; render(); };
    const rs = $('satReason'); if (rs) { rs.oninput = () => { if (st.deciding) st.deciding.note = rs.value; }; rs.onkeydown = (e) => { if (e.key === 'Escape') { st.deciding = null; render(); } }; }
    const teamAll = $('satTeamAll'); if (teamAll) teamAll.onclick = () => { st.teamAll = !st.teamAll; render(); };
    document.querySelectorAll('#saToday [data-owner]').forEach((b) => { b.onclick = () => go('enquiries', () => { if (typeof window.setLeadOwnerFilter === 'function') window.setLeadOwnerFilter(Number(b.dataset.owner), b.dataset.name); }); });
    document.querySelectorAll('#saToday [data-open]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.open === 'admintower') { const c = [...document.querySelectorAll('#view-admintower h2, #view-admintower h3')].find((h) => /Commercial exceptions/i.test(h.textContent)); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        go(b.dataset.open);
      };
    });
  }

  async function load() {
    if (st.busy) return; st.busy = true; st.error = '';
    const [from, to] = st.key === 'custom' ? [st.from, st.to] : range(st.key);
    if (!st.data) render();
    try { st.data = await api(`/admin/today?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`); }
    catch (e) { st.data = null; st.error = (e && e.message) || 'Could not load the figures.'; }
    st.busy = false; render();
    if (st.data) loadCharts();
  }

  function mount() {
    const u = typeof currentUser !== 'undefined' ? currentUser : null;
    const view = $('view-admintower');
    if (!view || !u || u.tier !== 'super_admin') { const old = $('saToday'); if (old) old.remove(); return false; }
    if (!$('saToday')) {
      const box = document.createElement('section'); box.id = 'saToday'; box.className = 'sat'; box.setAttribute('aria-label', 'Today');
      const top = view.querySelector('.topbar'); const actions = top && top.nextElementSibling;
      (actions || top || view.firstElementChild).insertAdjacentElement('afterend', box);
      // The older Control Tower sections (KPI cards, branch matrix, exceptions, approvals by stage, system health and
      // commercial exceptions) repeat or extend the figures above; they move, unchanged, into one fold below.
      const more = document.createElement('details'); more.id = 'satMore'; more.className = 'sat-more';
      more.innerHTML = '<summary><b>More detail</b><span>Branch matrix, KPI cards, exceptions by team, approvals by stage, system health</span></summary><div class="sat-more-body"></div>';
      const body = more.querySelector('.sat-more-body');
      // Commercial exceptions are decided here (approve / reject buttons), so that card stays in view, after the
      // command centre; only reference sections are folded.
      const ce = $('ceTowerCard');
      [...view.children].filter((el) => el !== box && el !== top && el !== actions && el !== ce && el.tagName !== 'SCRIPT').forEach((el) => body.appendChild(el));
      if (ce) box.insertAdjacentElement('afterend', ce);
      (ce || box).insertAdjacentElement('afterend', more);
      const refresh = $('towerRefreshBtn'); if (refresh && !refresh.dataset.sat) { refresh.dataset.sat = '1'; refresh.addEventListener('click', () => load()); }
    }
    return true;
  }
  let shownAt = 0;
  function onView() {
    const view = $('view-admintower');
    if (!view || !view.classList.contains('active') || !mount()) return;
    if (Date.now() - shownAt > 60000 || !st.data) { shownAt = Date.now(); load(); }
  }
  function start() {
    const view = $('view-admintower'); if (!view) return;
    new MutationObserver(onView).observe(view, { attributes: true, attributeFilter: ['class'] });
    onView();
  }
  window.saTodayRefresh = () => load();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
