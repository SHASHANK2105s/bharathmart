/* Sales report (owner, 17 Nov 2026): one screen that works like an Excel workbook.
 *   - Top: the totals as clickable cells (total conversions, payment received, follow-ups pending, no answer 3+, not
 *     interested, new enquiries). Conversion is a count - no percentage (owner's decision).
 *   - Middle: the open sheet - a grid with a row number column, sortable headers, search and State / Salesman filters.
 *   - Bottom: sheet tabs, as in Excel: By state, By salesman, Conversions, Payments received, Pending follow-ups,
 *     No answer 3+, Not interested & lost.
 *   - Every number in By state / By salesman opens its list filtered to that state or salesman; every list row opens
 *     the enquiry. "Download Excel" gives the same workbook (sheets linked to each other).
 * Data: GET /api/reports/sales-sheet?period=all|today|month (services/sales-sheet.js). Read-only. Loaded after app.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  const short = (n) => { const v = Number(n) || 0; if (v >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`; if (v >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`; return inr(v); };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d8 = (ts) => { if (!ts) return ''; const d = new Date(Number(ts) + 5.5 * 3600e3); return `${String(d.getUTCDate()).padStart(2, '0')} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const dt = (ts) => { if (!ts) return ''; const d = new Date(Number(ts) + 5.5 * 3600e3); return `${d8(ts)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const OUTCOME = { rnr: 'No answer', no_answer: 'No answer', busy_callback: 'Busy / call cut', switched_off: 'Switched off', not_reachable: 'Not reachable', interested: 'Interested', callback: 'Call back later', quote_required: 'Wants a quotation', cost_high: 'Price too high', not_interested: 'Not interested', followup_required: 'Follow-up' };
  const outcome = (k) => OUTCOME[k] || String(k || '').replace(/_/g, ' ');

  // Column: [key, title, kind, opts]; kind: text | int | money | date | datetime | link (opens a list)
  const GROUP_COLS = (first) => [['label', first, 'text'], ['enquiries', 'New enquiries', 'int'], ['conversions', 'Conversions', 'link', { sheet: 'conversions' }],
    ['order_value', 'Order value', 'money', { sheet: 'conversions' }], ['payment_received', 'Payment received', 'money', { sheet: 'payments' }],
    ['followups_pending', 'Follow-ups pending', 'link', { sheet: 'followups' }], ['no_answer_3', 'No answer 3+', 'link', { sheet: 'no_answer' }],
    ['not_interested', 'Not interested', 'link', { sheet: 'lost', only: 'ni' }], ['lost', 'All lost', 'link', { sheet: 'lost' }]];
  const SHEETS = [
    { key: 'by_state', title: 'By state', group: 'state', cols: GROUP_COLS('State') },
    { key: 'by_salesman', title: 'By salesman', group: 'salesman', cols: GROUP_COLS('Salesman') },
    { key: 'conversions', title: 'Conversions', cols: [['date', 'Confirmed on', 'date'], ['order_id', 'Order', 'text'], ['customer', 'Customer', 'text'], ['company', 'Company', 'text'], ['state', 'State', 'text'], ['salesman', 'Salesman', 'text'], ['item', 'Machine', 'text'], ['value', 'Order value', 'money'], ['received', 'Received', 'money'], ['balance', 'Balance', 'money']] },
    { key: 'payments', title: 'Payments received', cols: [['date', 'Received on', 'date'], ['order_id', 'Order', 'text'], ['customer', 'Customer', 'text'], ['company', 'Company', 'text'], ['state', 'State', 'text'], ['salesman', 'Salesman', 'text'], ['amount', 'Amount', 'money'], ['mode', 'Mode', 'text'], ['reference', 'Reference', 'text']] },
    { key: 'followups', title: 'Pending follow-ups', cols: [['due', 'Due', 'datetime'], ['status', 'Status', 'late'], ['customer', 'Customer', 'text'], ['company', 'Company', 'text'], ['phone', 'Phone', 'text'], ['state', 'State', 'text'], ['salesman', 'Salesman', 'text'], ['last_outcome', 'Last outcome', 'outcome']] },
    { key: 'no_answer', title: 'No answer 3+', cols: [['tries_in_a_row', 'Tries in a row', 'int'], ['last_try', 'Last try', 'datetime'], ['last_outcome', 'Last outcome', 'outcome'], ['customer', 'Customer', 'text'], ['company', 'Company', 'text'], ['phone', 'Phone', 'text'], ['state', 'State', 'text'], ['salesman', 'Salesman', 'text']] },
    { key: 'lost', title: 'Not interested & lost', cols: [['date', 'Closed on', 'date'], ['outcome', 'Outcome', 'text'], ['reason', 'Reason given', 'text'], ['remarks', "Salesman's remarks", 'wrap'], ['customer', 'Customer', 'text'], ['company', 'Company', 'text'], ['state', 'State', 'text'], ['salesman', 'Salesman', 'text']] },
  ];
  const st = { period: 'all', sheet: 'by_state', data: null, error: '', busy: false, q: '', state: '', salesman: '', reason: '', only: '', sort: null };
  try { const s = sessionStorage.getItem('tp.salesSheet'); if (s) Object.assign(st, JSON.parse(s), { data: null, busy: false, error: '' }); } catch (_) { /* per tab */ }
  const remember = () => { try { sessionStorage.setItem('tp.salesSheet', JSON.stringify({ period: st.period, sheet: st.sheet })); } catch (_) { /* ignore */ } };

  function shell(root) {
    root.innerHTML = `
      <div class="topbar"><div><p class="eyebrow">Reports</p><h1>Sales report</h1>
        <p class="sub">Every figure opens its list; every row opens the enquiry. Conversions are counted, not divided.</p></div>
        <div class="ssr-head-acts">
          <div class="ssr-seg" role="group" aria-label="Period">${[['all', 'Till now'], ['month', 'This month'], ['today', 'Today']].map(([k, t]) => `<button type="button" data-period="${k}" aria-pressed="${st.period === k}">${t}</button>`).join('')}</div>
          <button type="button" class="btn btn-primary btn-sm" id="ssrExcel">Download Excel</button>
        </div></div>
      <div id="ssrTotals" class="ssr-totals" aria-live="polite"></div>
      <div class="ssr-book">
        <div class="ssr-tools">
          <input type="search" id="ssrSearch" placeholder="Search customer, company, phone, order…" aria-label="Search this sheet">
          <select id="ssrState" aria-label="State"></select><select id="ssrSalesman" aria-label="Salesman"></select>
          <span id="ssrFilters" class="ssr-chips"></span><span class="ssr-count" id="ssrCount"></span>
        </div>
        <div class="ssr-grid-wrap" id="ssrGrid" tabindex="0" aria-label="Sheet"></div>
        <div class="ssr-tabs" role="tablist" aria-label="Sheets">${SHEETS.map((s) => `<button type="button" role="tab" data-sheet="${s.key}"><span>${esc(s.title)}</span><b class="ssr-tab-n"></b></button>`).join('')}</div>
      </div>`;
    root.querySelectorAll('[data-period]').forEach((b) => { b.onclick = () => { st.period = b.dataset.period; remember(); load(); }; });
    root.querySelectorAll('[data-sheet]').forEach((b) => { b.onclick = () => openSheet(b.dataset.sheet, {}); });
    $('ssrExcel').onclick = () => { window.location.href = `/api/reports/sales-sheet.xlsx?period=${encodeURIComponent(st.period)}`; };
    $('ssrSearch').oninput = (e) => { st.q = e.target.value; grid(); };
    $('ssrState').onchange = (e) => { st.state = e.target.value; grid(); };
    $('ssrSalesman').onchange = (e) => { st.salesman = e.target.value; grid(); };
  }

  function openSheet(key, f) {
    st.sheet = key; st.sort = null; st.state = f.state || ''; st.salesman = f.salesman || ''; st.only = f.only || ''; st.reason = f.reason || ''; st.q = '';
    const s = $('ssrSearch'); if (s) s.value = '';
    remember(); render();
    const g = $('ssrGrid'); if (g) g.scrollTop = 0;
  }

  const rowsOf = (key) => (st.data ? (st.data[key] || []) : []);
  const isNi = (r) => r.outcome === 'Not interested' || r.outcome === 'Already bought elsewhere';

  function render() {
    const d = st.data; const root = $('salesSheetRoot'); if (!root) return;
    document.querySelectorAll('#salesSheetRoot [data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === st.period)));
    const tot = $('ssrTotals');
    if (st.error) { tot.innerHTML = `<div class="ssr-err" role="alert">${esc(st.error)} <button type="button" class="btn btn-ghost btn-sm" id="ssrRetry">Try again</button></div>`; $('ssrRetry').onclick = load; $('ssrGrid').innerHTML = ''; return; }
    if (!d) { tot.innerHTML = '<div class="ssr-skel"><span></span><span></span><span></span><span></span><span></span><span></span></div>'; $('ssrGrid').innerHTML = ''; return; }
    const t = d.totals;
    const cell = (label, value, sub, sheet, f, tone) => `<button type="button" class="ssr-total ${tone || ''}" data-go="${sheet}" data-f='${esc(JSON.stringify(f || {}))}'><span class="l">${esc(label)}</span><span class="v">${value}</span><span class="s">${sub}</span></button>`;
    tot.innerHTML = [
      cell('Total conversions', num(t.conversions), `orders confirmed · ${short(t.order_value)}`, 'conversions', {}, 'good'),
      cell('Payment received', inr(t.payment_received), `${num(rowsOf('payments').length)} payments`, 'payments', {}, 'good'),
      cell('Follow-ups pending', num(t.followups_pending), t.followups_overdue ? `<b class="bad">${num(t.followups_overdue)} overdue</b>${t.followups_pending > t.followups_overdue ? ' · rest later today' : ''}` : 'all due today', 'followups', {}, t.followups_overdue ? 'warn' : ''),
      cell(`No answer ${d.rules.no_answer_run}+ times`, num(t.no_answer_3), 'in a row, still open', 'no_answer', {}, t.no_answer_3 ? 'warn' : ''),
      cell('Not interested', num(t.not_interested), `with reasons · ${num(t.lost)} lost in all`, 'lost', { only: 'ni' }, ''),
      cell('New enquiries', num(t.enquiries), st.period === 'all' ? 'till now' : st.period === 'today' ? 'today' : 'this month', 'by_state', {}, ''),
    ].join('');
    tot.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => openSheet(b.dataset.go, JSON.parse(b.dataset.f || '{}')); });
    document.querySelectorAll('#salesSheetRoot [data-sheet]').forEach((b) => {
      const on = b.dataset.sheet === st.sheet; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
      const n = b.querySelector('.ssr-tab-n'); const len = rowsOf(b.dataset.sheet).length; n.textContent = len ? num(len) : '';
    });
    // Filters: values present in the data
    const all = [...rowsOf('conversions'), ...rowsOf('payments'), ...rowsOf('followups'), ...rowsOf('no_answer'), ...rowsOf('lost')];
    const opts = (k, label, cur) => `<option value="">${label}</option>${[...new Set([...all.map((r) => r[k]), ...(k === 'state' ? d.by_state.map((g) => g.label) : d.by_salesman.map((g) => g.label))])].filter(Boolean).sort().map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
    const grp = SHEETS.find((s) => s.key === st.sheet).group;
    $('ssrState').innerHTML = opts('state', 'All states', st.state); $('ssrState').hidden = !!grp;
    $('ssrSalesman').innerHTML = opts('salesman', 'All salesmen', st.salesman); $('ssrSalesman').hidden = !!grp;
    grid();
  }

  function filtered(sheet) {
    let rows = rowsOf(sheet.key).slice();
    const q = st.q.trim().toLowerCase();
    if (!sheet.group) {
      if (st.state) rows = rows.filter((r) => r.state === st.state);
      if (st.salesman) rows = rows.filter((r) => r.salesman === st.salesman);
      if (st.only === 'ni') rows = rows.filter(isNi);
      if (st.reason) rows = rows.filter((r) => r.reason === st.reason);
    }
    if (q) rows = rows.filter((r) => Object.values(r).some((v) => String(v == null ? '' : v).toLowerCase().includes(q)));
    if (st.sort) { const [k, dir] = st.sort; rows.sort((a, b) => { const x = a[k]; const y = b[k]; const c = (typeof x === 'number' || typeof y === 'number') ? (Number(x) || 0) - (Number(y) || 0) : String(x || '').localeCompare(String(y || '')); return dir * c; }); }
    return rows;
  }

  function fmt(kind, v, r) {
    if (kind === 'money') return v ? inr(v) : '<span class="z">—</span>';
    if (kind === 'int' || kind === 'link') return Number(v) ? num(v) : '<span class="z">0</span>';
    if (kind === 'date') return esc(d8(v));
    if (kind === 'datetime') return esc(dt(v));
    if (kind === 'outcome') return esc(outcome(v));
    if (kind === 'late') return `<span class="ssr-late ${r.days_late > 3 ? 'red' : r.days_late > 0 ? 'amber' : ''}">${esc(v)}</span>`;
    return esc(v);
  }

  function grid() {
    const d = st.data; if (!d) return;
    const sheet = SHEETS.find((s) => s.key === st.sheet) || SHEETS[0];
    const rows = filtered(sheet);
    const chips = [];
    if (!sheet.group && st.state) chips.push(['state', `State: ${st.state}`]);
    if (!sheet.group && st.salesman) chips.push(['salesman', `Salesman: ${st.salesman}`]);
    if (st.only === 'ni' && sheet.key === 'lost') chips.push(['only', 'Not interested / bought elsewhere']);
    if (st.reason && sheet.key === 'lost') chips.push(['reason', `Reason: ${st.reason}`]);
    $('ssrFilters').innerHTML = chips.map(([k, t]) => `<button type="button" class="ssr-chip" data-clear="${k}" title="Remove this filter">${esc(t)} ✕</button>`).join('');
    $('ssrFilters').querySelectorAll('[data-clear]').forEach((b) => { b.onclick = () => { st[b.dataset.clear] = ''; render(); }; });
    $('ssrCount').textContent = `${num(rows.length)} row${rows.length === 1 ? '' : 's'}`;
    const givenReasons = (d.lost_reasons || []).filter((x) => x.n > 0 || st.reason === x.reason);
    const reasons = sheet.key === 'lost' && givenReasons.length ? `<div class="ssr-reasons"><b>Reasons given:</b> ${givenReasons.map((x) => `<button type="button" class="ssr-reason ${st.reason === x.reason ? 'on' : ''}" data-reason="${esc(x.reason)}">${esc(x.reason)} <i>${num(x.n)}</i></button>`).join('')}</div>` : '';
    const head = `<tr><th class="rn">#</th>${sheet.cols.map(([k, title, kind]) => `<th class="${['int', 'money', 'link'].includes(kind) ? 'r' : ''}" data-sort="${k}" aria-sort="${st.sort && st.sort[0] === k ? (st.sort[1] > 0 ? 'ascending' : 'descending') : 'none'}" tabindex="0">${esc(title)}${st.sort && st.sort[0] === k ? (st.sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>`;
    let body;
    if (!rows.length) body = `<tr><td class="ssr-empty" colspan="${sheet.cols.length + 1}">${st.q || chips.length ? 'Nothing matches the filters.' : 'Nothing here for this period.'}</td></tr>`;
    else if (sheet.group) {
      body = rows.map((g, i) => `<tr><td class="rn">${i + 1}</td>${sheet.cols.map(([k, , kind, o]) => {
        if (k === 'label') return `<td><b>${esc(g.label)}</b></td>`;
        if (o && o.sheet && Number(g[k])) return `<td class="r"><button type="button" class="ssr-num" data-open="${o.sheet}" data-only="${o.only || ''}" data-val="${esc(g.label)}" title="Open the list for ${esc(g.label)}">${fmt(kind, g[k], g)}</button></td>`;
        return `<td class="r">${fmt(kind, g[k], g)}</td>`;
      }).join('')}</tr>`).join('')
        + `<tr class="ssr-total-row"><td class="rn"></td>${sheet.cols.map(([k, , kind]) => (k === 'label' ? '<td><b>Total</b></td>' : `<td class="r"><b>${fmt(kind, rows.reduce((s, g) => s + (Number(g[k]) || 0), 0), {})}</b></td>`)).join('')}</tr>`;
    } else {
      body = rows.map((r, i) => `<tr class="ssr-row" data-lead="${esc(r.lead_id)}" tabindex="0" title="Open enquiry ${esc(r.lead_id)}"><td class="rn">${i + 1}</td>${sheet.cols.map(([k, , kind]) => `<td class="${['int', 'money'].includes(kind) ? 'r' : ''} ${kind === 'wrap' ? 'wrap' : ''}">${fmt(kind, r[k], r)}</td>`).join('')}</tr>`).join('');
    }
    $('ssrGrid').innerHTML = `${reasons}<table class="ssr-grid"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    const g = $('ssrGrid');
    g.querySelectorAll('[data-sort]').forEach((th) => { const go = () => { const k = th.dataset.sort; st.sort = st.sort && st.sort[0] === k ? [k, -st.sort[1]] : [k, ['int', 'money', 'link', 'date', 'datetime'].includes((sheet.cols.find((c) => c[0] === k) || [])[2]) ? -1 : 1]; grid(); }; th.onclick = go; th.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
    g.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openSheet(b.dataset.open, { [sheet.group]: b.dataset.val, only: b.dataset.only }); });
    g.querySelectorAll('[data-reason]').forEach((b) => { b.onclick = () => { st.reason = st.reason === b.dataset.reason ? '' : b.dataset.reason; st.only = ''; grid(); }; });
    g.querySelectorAll('tr[data-lead]').forEach((tr) => {
      const go = () => { if (typeof window.openEnquiry === 'function') window.openEnquiry(tr.dataset.lead); };
      tr.onclick = go; tr.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    });
  }

  async function load() {
    const root = $('salesSheetRoot'); if (!root || typeof api !== 'function') return;
    if (!root.dataset.ready) { shell(root); root.dataset.ready = '1'; }
    st.busy = true; st.error = ''; st.data = null; render();
    try { st.data = await api(`/reports/sales-sheet?period=${encodeURIComponent(st.period)}`); }
    catch (e) { st.error = (e && e.message) || 'Could not load the report.'; }
    st.busy = false; render();
  }
  window.renderSalesSheet = load;

  // Loads whenever the screen is opened.
  function start() {
    const view = $('view-salessheet'); if (!view) return;
    new MutationObserver(() => { if (view.classList.contains('active')) load(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (view.classList.contains('active')) load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
