/* Super Admin Sales Analytics workspace (23 Oct 2026).
 * Renders GET /api/admin/analytics (Super Admin only) into #saAnalyticsRoot: filters, KPI tiles with change vs the
 * previous period, written insights, and charts each with a table view. Loaded after app.js; uses its api(),
 * escapeHtml(), goToEnquiries(), setLeadOwnerFilter() and renderLeads(). Chart.js is loaded globally by index.html.
 * Colours: categorical slots 1-2 of the validated palette (#2a78d6, #eb6834); text always in text tokens. */
(function () {
  'use strict';

  const S1 = '#2a78d6'; const S2 = '#eb6834';
  const GRID = 'rgba(15, 27, 45, 0.07)'; const INK = '#0f172a'; const INK_SOFT = '#5b6475';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const charts = {};
  let state = { period: '90d', from: '', to: '', state: '', branch: '', product: '' };
  let last = null; let loading = false;

  /* ---------------------------------------------------------------- formatting */
  function inr(v, compact = true) {
    const n = Number(v) || 0;
    if (!compact) return '₹' + Math.round(n).toLocaleString('en-IN');
    if (n >= 1e7) return '₹' + (n / 1e7).toFixed(n >= 1e8 ? 1 : 2) + ' Cr';
    if (n >= 1e5) return '₹' + (n / 1e5).toFixed(n >= 1e6 ? 1 : 2) + ' L';
    if (n >= 1e3) return '₹' + (n / 1e3).toFixed(1) + 'K';
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }
  const count = (v) => (Number(v) || 0).toLocaleString('en-IN');
  const pctTxt = (v) => (v === null || v === undefined ? '—' : `${v}%`);
  const hrsTxt = (v) => (v === null || v === undefined ? '—' : v < 1 ? `${Math.round(v * 60)} min` : `${v} h`);
  const periodLabel = (p, bucket) => {
    if (bucket === 'month') { const [y, m] = p.split('-'); return new Date(Date.UTC(+y, +m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' }); }
    return new Date(`${p}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  };
  const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  function fyRange(offset) { // Indian financial year, April-March
    const t = new Date(Date.now() + 5.5 * 3600000); const y = t.getUTCMonth() >= 3 ? t.getUTCFullYear() : t.getUTCFullYear() - 1;
    const s = y - offset; const end = offset === 0 ? istToday() : `${s + 1}-03-31`;
    return { from: `${s}-04-01`, to: end };
  }
  function rangeFor(period) {
    const today = istToday();
    const back = (d) => new Date(Date.parse(`${today}T00:00:00Z`) - (d - 1) * 86400000).toISOString().slice(0, 10);
    if (period === '30d') return { from: back(30), to: today };
    if (period === '90d') return { from: back(90), to: today };
    if (period === 'fy') return fyRange(0);
    if (period === 'lfy') return fyRange(1);
    return { from: state.from, to: state.to };
  }

  /* ---------------------------------------------------------------- shell */
  function shell() {
    const root = document.getElementById('saAnalyticsRoot');
    if (!root || root.dataset.ready) return root;
    root.dataset.ready = '1';
    root.innerHTML = `
      <div class="saa-head">
        <div><p class="eyebrow">Super Admin</p><h1>Sales Analytics</h1>
          <p class="saa-sub" id="saaSub">Live from CRM records.</p></div>
        <button type="button" class="btn btn-ghost btn-sm" id="saaRefresh" title="Reload with the current filters">↻ Refresh</button>
      </div>
      <form class="saa-filters card" id="saaFilters" aria-label="Analytics filters" onsubmit="return false">
        <div class="saa-chips" role="group" aria-label="Period">
          ${[['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['fy', 'This financial year'], ['lfy', 'Last financial year'], ['custom', 'Custom']]
            .map(([v, l]) => `<button type="button" class="saa-chip" data-period="${v}" aria-pressed="false">${l}</button>`).join('')}
        </div>
        <div class="saa-custom" id="saaCustom" hidden>
          <label>From <input type="date" id="saaFrom"></label><label>To <input type="date" id="saaTo"></label>
          <button type="button" class="btn btn-primary btn-sm" id="saaApply">Apply</button>
        </div>
        <div class="saa-selects">
          <label>State <select id="saaState"><option value="">All states</option></select></label>
          <label>Branch <select id="saaBranch"><option value="">All branches</option></select></label>
          <label>Product <select id="saaProduct"><option value="">All products</option></select></label>
          <button type="button" class="btn btn-ghost btn-sm" id="saaClear">Clear filters</button>
        </div>
      </form>
      <div id="saaStatus" role="status" aria-live="polite"></div>
      <div id="saaBody"></div>`;
    root.querySelectorAll('.saa-chip').forEach((b) => b.addEventListener('click', () => {
      state.period = b.dataset.period;
      document.getElementById('saaCustom').hidden = state.period !== 'custom';
      if (state.period !== 'custom') load();
      paintChips();
    }));
    document.getElementById('saaApply').onclick = () => {
      state.from = document.getElementById('saaFrom').value; state.to = document.getElementById('saaTo').value;
      if (!state.from || !state.to) { status('Choose both dates for a custom period.', 'warn'); return; }
      load();
    };
    document.getElementById('saaState').onchange = (e) => { state.state = e.target.value; state.branch = ''; load(); };
    document.getElementById('saaBranch').onchange = (e) => { state.branch = e.target.value; load(); };
    document.getElementById('saaProduct').onchange = (e) => { state.product = e.target.value; load(); };
    document.getElementById('saaClear').onclick = () => { state = { ...state, state: '', branch: '', product: '' }; load(); };
    document.getElementById('saaRefresh').onclick = () => load();
    return root;
  }
  function paintChips() {
    document.querySelectorAll('#saaFilters .saa-chip').forEach((b) => {
      const on = b.dataset.period === state.period; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function status(msg, tone) {
    const el = document.getElementById('saaStatus'); if (!el) return;
    el.className = msg ? `saa-status saa-status-${tone || 'info'}` : ''; el.textContent = msg || '';
  }
  function fillSelect(id, values, current, allLabel) {
    const el = document.getElementById(id); if (!el) return;
    el.innerHTML = `<option value="">${esc(allLabel)}</option>` + (values || []).map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    el.value = current || '';
  }

  /* ---------------------------------------------------------------- load */
  async function load() {
    if (loading) return;
    loading = true;
    const r = rangeFor(state.period);
    const qs = new URLSearchParams();
    if (r.from) qs.set('from', r.from); if (r.to) qs.set('to', r.to);
    if (state.state) qs.set('state', state.state); if (state.branch) qs.set('branch', state.branch); if (state.product) qs.set('product', state.product);
    const body = document.getElementById('saaBody');
    if (!last) body.innerHTML = skeleton();
    body.setAttribute('aria-busy', 'true');
    status('Loading…');
    try {
      const data = await api(`/admin/analytics?${qs.toString()}`);
      last = data; status('');
      render(data);
    } catch (e) {
      status(`Could not load analytics: ${e.message || 'error'}.`, 'error');
      if (!last) body.innerHTML = `<div class="card saa-empty">Analytics are unavailable right now. <button type="button" class="btn btn-ghost btn-sm" id="saaRetry">Try again</button></div>`;
      document.getElementById('saaRetry')?.addEventListener('click', load);
    } finally { loading = false; body.removeAttribute('aria-busy'); }
  }
  function skeleton() {
    return `<div class="saa-kpis">${'<div class="saa-kpi saa-skel"></div>'.repeat(8)}</div>
      <div class="saa-grid">${'<div class="card saa-card saa-skel-card"></div>'.repeat(4)}</div>`;
  }

  /* ---------------------------------------------------------------- KPIs */
  function delta(cur, prev, { goodWhenUp = true, kind = 'num' } = {}) {
    if (cur === null || cur === undefined || prev === null || prev === undefined) return '<span class="saa-delta saa-flat">No earlier data</span>';
    let diff; let label;
    if (kind === 'pp') { diff = Math.round((cur - prev) * 10) / 10; label = `${diff > 0 ? '+' : ''}${diff} pts`; }
    else if (prev === 0) { if (cur === 0) return '<span class="saa-delta saa-flat">No change</span>'; diff = 1; label = 'New this period'; }
    else {
      diff = Math.round(((cur - prev) / prev) * 1000) / 10;
      // A tiny earlier period made "+18700%" (10 Nov 2026); a big rise reads better as "188× last period".
      label = diff > 300 ? `${Math.round(cur / prev)}× last period` : `${diff > 0 ? '+' : ''}${diff}%`;
    }
    if (diff === 0) return '<span class="saa-delta saa-flat">No change</span>';
    const good = goodWhenUp ? diff > 0 : diff < 0;
    return `<span class="saa-delta ${good ? 'saa-good' : 'saa-bad'}"><span aria-hidden="true">${diff > 0 ? '▲' : '▼'}</span> ${esc(label)}<span class="sr-only">${good ? ', better' : ', worse'} than the previous period</span></span>`;
  }
  function kpiTile({ label, value, sub, d, confidential }) {
    return `<div class="saa-kpi" role="group" aria-label="${esc(label)}">
      <div class="saa-kpi-label">${esc(label)}${confidential ? ' <span class="saa-lock" title="Confidential: Super Admin only">Confidential</span>' : ''}</div>
      <div class="saa-kpi-value">${value}</div>
      <div class="saa-kpi-foot">${d || ''}${sub ? `<span class="saa-kpi-sub">${sub}</span>` : ''}</div></div>`;
  }
  function kpis(data) {
    const k = data.kpis; const p = data.previous;
    return `<div class="saa-kpis">
      ${kpiTile({ label: 'New enquiries', value: count(k.enquiries), d: delta(k.enquiries, p.enquiries) })}
      ${kpiTile({ label: 'Answered within SLA', value: pctTxt(k.response_within_sla_pct), d: delta(k.response_within_sla_pct, p.response_within_sla_pct, { kind: 'pp' }), sub: `median first reply ${hrsTxt(k.median_first_response_hours)}` })}
      ${kpiTile({ label: 'Win rate', value: pctTxt(k.win_rate_pct), d: delta(k.win_rate_pct, p.win_rate_pct, { kind: 'pp' }), sub: 'of decided enquiries' })}
      ${kpiTile({ label: 'Orders booked', value: inr(k.order_value), d: delta(k.order_value, p.order_value), sub: `${count(k.orders)} orders` })}
      ${kpiTile({ label: 'Collected', value: inr(k.collected), d: delta(k.collected, p.collected) })}
      ${kpiTile({ label: 'Outstanding receivables', value: inr(k.outstanding), sub: `${count(k.outstanding_orders)} orders, all dates` })}
      ${kpiTile({ label: 'Average discount', value: pctTxt(k.avg_discount_pct), d: delta(k.avg_discount_pct, p.avg_discount_pct, { kind: 'pp', goodWhenUp: false }), sub: 'on quoted value' })}
      ${kpiTile({ label: 'Average margin', value: pctTxt(k.avg_margin_pct), d: delta(k.avg_margin_pct, p.avg_margin_pct, { kind: 'pp' }), sub: 'on quoted value', confidential: true })}
    </div>`;
  }

  /* ---------------------------------------------------------------- insights (computed from the data, never invented) */
  function insights(data) {
    const out = []; const k = data.kpis;
    const src = (data.sources || []).filter((s) => s.enquiries > 0);
    if (src.length && k.enquiries) out.push(`<b>${esc(src[0].source)}</b> brought ${Math.round((src[0].enquiries / k.enquiries) * 100)}% of enquiries.`);
    const conv = src.filter((s) => s.win_rate_pct !== null && s.enquiries >= 3).sort((a, b) => b.win_rate_pct - a.win_rate_pct)[0];
    if (conv) out.push(`<b>${esc(conv.source)}</b> converts best (${conv.win_rate_pct}% win rate).`);
    const geo = (data.geography.rows || []).filter((r) => r.order_value > 0)[0];
    if (geo) out.push(`<b>${esc(geo.name)}</b> leads on orders booked (${inr(geo.order_value)}).`);
    const old = data.receivables[3];
    if (old && old.amount > 0) out.push(`<b>${inr(old.amount)}</b> has been outstanding for over 90 days (${count(old.orders)} orders).`);
    if (k.not_contacted > 0) out.push(`<b>${count(k.not_contacted)}</b> open enquiries in this period have not been contacted yet.`);
    if (data.approvals.pending > 0) out.push(`<b>${count(data.approvals.pending)}</b> quotations are waiting for discount approval.`);
    if (!out.length) return '';
    return `<div class="card saa-insights" aria-label="Key insights"><h2>What stands out</h2><ul>${out.slice(0, 5).map((t) => `<li>${t}</li>`).join('')}</ul></div>`;
  }

  /* ---------------------------------------------------------------- cards & charts */
  function card(id, title, takeaway, { wide, empty, table, actions } = {}) {
    return `<section class="card saa-card${wide ? ' saa-wide' : ''}" aria-labelledby="${id}T">
      <header class="saa-card-head"><div><h2 id="${id}T">${esc(title)}</h2>${takeaway ? `<p class="saa-take">${takeaway}</p>` : ''}</div>
        <div class="saa-card-actions">${actions || ''}${table && !empty ? `<button type="button" class="btn btn-ghost btn-xs saa-tbl-toggle" data-for="${id}" aria-expanded="false">Table</button>` : ''}</div></header>
      ${empty ? `<div class="saa-empty">${esc(empty)}</div>` : `<div class="saa-chart" id="${id}Wrap"><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div>
        ${table ? `<div class="saa-table-wrap" id="${id}Table" hidden>${table}</div>` : ''}`}
    </section>`;
  }
  function tableHtml(head, rows) {
    return `<table class="saa-table"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`;
  }
  const baseOpts = (valueFmt, { horizontal = false, legend = false, max } = {}) => ({
    responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x', animation: { duration: 250 },
    interaction: { mode: horizontal ? 'nearest' : 'index', intersect: false },
    plugins: {
      legend: { display: legend, position: 'top', align: 'end', labels: { color: INK, boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } },
      tooltip: { backgroundColor: '#0f172a', padding: 10, titleFont: { weight: '600' }, callbacks: { label: (c) => `${c.dataset.label ? c.dataset.label + ': ' : ''}${valueFmt(horizontal ? c.parsed.x : c.parsed.y)}` } },
    },
    scales: {
      [horizontal ? 'y' : 'x']: { grid: { display: false }, ticks: { color: INK_SOFT, font: { size: 11 }, autoSkip: true, maxRotation: 0 }, border: { display: false } },
      [horizontal ? 'x' : 'y']: { beginAtZero: true, ...(max ? { max } : {}), grid: { color: GRID }, border: { display: false },
        // Counts are whole numbers: no 0.5 ticks.
        ticks: { color: INK_SOFT, font: { size: 11 }, ...(valueFmt === count ? { precision: 0 } : {}), callback: (v) => valueFmt(v) } },
    },
  });
  const bar = (label, data, color) => ({ type: 'bar', label, data, backgroundColor: color, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 26, categoryPercentage: 0.7, barPercentage: 0.9 });
  function draw(id, config) {
    const el = document.getElementById(id); if (!el || typeof Chart === 'undefined') return;
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(el, config);
  }

  function render(data) {
    const f = data.filters;
    fillSelect('saaState', data.options.states, f.state, 'All states');
    fillSelect('saaBranch', data.options.branches, f.branch, 'All branches');
    fillSelect('saaProduct', data.options.products, f.product, 'All products');
    if (state.period === 'custom') { document.getElementById('saaFrom').value = f.from; document.getElementById('saaTo').value = f.to; }
    const scope = [f.state, f.branch, f.product].filter(Boolean).join(' · ') || 'All India';
    document.getElementById('saaSub').textContent = `${new Date(`${f.from}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })} – ${new Date(`${f.to}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })} · ${scope} · compared with the previous ${f.bucket === 'month' ? 'period of the same length' : 'same number of days'} · updated ${new Date(data.generated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;

    const t = data.trend; const labels = t.map((r) => periodLabel(r.period, f.bucket));
    const hasTrend = t.some((r) => r.enquiries || r.won);
    const hasMoney = t.some((r) => r.order_value || r.collected);
    const fun = data.funnel; const top = fun[0].count;
    const src = (data.sources || []).slice(0, 8);
    const geo = (data.geography.rows || []).slice(0, 10);
    const slaRows = data.sla.filter((r) => r.contacted > 0);
    const loss = data.losses.reasons;
    const prods = data.products;
    const marg = data.margins;
    const rec = data.receivables;
    const geoName = data.geography.level === 'branch' ? 'branch' : 'state';
    const totalBooked = data.kpis.order_value;

    document.getElementById('saaBody').innerHTML = `
      ${kpis(data)}
      ${insights(data)}
      <div class="saa-grid">
        ${card('saaTrend', 'Enquiries and wins', hasTrend ? `${count(data.kpis.enquiries)} enquiries, ${count(fun[3].count)} won, by ${f.bucket}.` : '', { wide: true, empty: hasTrend ? '' : 'No enquiries in this period.', table: tableHtml(['Period', 'Enquiries', 'Won'], t.map((r, i) => [labels[i], r.enquiries, r.won])) })}
        ${card('saaMoney', 'Booked vs collected', hasMoney ? `${inr(totalBooked)} booked, ${inr(data.kpis.collected)} collected.` : '', { wide: true, empty: hasMoney ? '' : 'No orders or payments in this period.', table: tableHtml(['Period', 'Booked (₹)', 'Collected (₹)'], t.map((r, i) => [labels[i], inr(r.order_value, false), inr(r.collected, false)])) })}
        ${card('saaFunnel', 'Sales funnel', top ? `${pctTxt(Math.round((fun[3].count / top) * 1000) / 10)} of enquiries were won; the biggest drop is ${biggestDrop(fun)}.` : '', { empty: top ? '' : 'No enquiries in this period.', table: tableHtml(['Stage', 'Enquiries', 'Share of all'], fun.map((s) => [s.stage, s.count, top ? `${Math.round((s.count / top) * 100)}%` : '—'])) })}
        ${card('saaSources', 'Where enquiries come from', src.length ? 'Click a bar to open those enquiries.' : '', { empty: src.length ? '' : 'No enquiries in this period.', table: tableHtml(['Source', 'Enquiries', 'Won', 'Win rate', 'Booked'], src.map((s) => [s.source, s.enquiries, s.won, pctTxt(s.win_rate_pct), inr(s.order_value)])) })}
        ${card('saaGeo', `Orders booked by ${geoName}`, geo.some((g) => g.order_value) ? (data.geography.level === 'state' ? 'Click a state to focus the whole dashboard on it.' : 'Branches within the chosen state.') : '', { empty: geo.some((g) => g.order_value || g.enquiries) ? '' : 'No activity in this period.', table: tableHtml([geoName === 'state' ? 'State' : 'Branch', 'Enquiries', 'Orders', 'Booked', 'Win rate'], geo.map((g) => [g.name, g.enquiries, g.orders, inr(g.order_value), pctTxt(g.win_rate_pct)])) })}
        ${card('saaSla', 'First reply within SLA', slaRows.length ? `${pctTxt(data.kpis.response_within_sla_pct)} on time; ${count(data.kpis.not_contacted)} open enquiries not yet contacted.` : '', { empty: slaRows.length ? '' : 'No contacted enquiries in this period.', table: tableHtml(['Period', 'Contacted', 'Within SLA'], data.sla.map((r, i) => [labels[i], r.contacted, pctTxt(r.within_pct)])) })}
        ${leaderboard(data)}
        ${card('saaLoss', 'Why quotations are lost', loss.length ? lossTake(data) : '', { empty: loss.length ? '' : 'No lost quotations in this period.', table: tableHtml(['Reason', 'Quotations'], loss.map((l) => [l.reason, l.count])), actions: loss.length ? '<button type="button" class="btn btn-ghost btn-xs" id="saaLostLink">Lost enquiries →</button>' : '' })}
        ${card('saaProducts', 'Orders booked by product', prods.length ? `Top ${prods.length} products by value.` : '', { empty: prods.length ? '' : 'No orders in this period.', table: tableHtml(['Product', 'Orders', 'Booked'], prods.map((r) => [r.product, r.orders, inr(r.order_value)])) })}
        ${card('saaMargin', 'Average margin by category', marg.length ? 'Confidential: weighted by quoted value. Visible to Super Admin only.' : '', { empty: marg.length ? '' : 'No quotations with cost data in this period.', table: tableHtml(['Category', 'Average margin', 'Quoted value'], marg.map((m) => [m.category, pctTxt(m.avg_margin_pct), inr(m.quoted_value)])) })}
        ${card('saaAging', 'Receivables by age', data.kpis.outstanding > 0 ? `${inr(data.kpis.outstanding)} outstanding across ${count(data.kpis.outstanding_orders)} orders (all dates).` : '', { empty: data.kpis.outstanding > 0 ? '' : 'Nothing outstanding.', table: tableHtml(['Age', 'Outstanding', 'Orders'], rec.map((r) => [r.bucket, inr(r.amount, false), r.orders])) })}
        ${discounts(data)}
        ${serviceCard(data)}
      </div>`;

    document.querySelectorAll('#saaBody .saa-tbl-toggle').forEach((b) => b.addEventListener('click', () => {
      const tbl = document.getElementById(`${b.dataset.for}Table`); const wrap = document.getElementById(`${b.dataset.for}Wrap`);
      const show = tbl.hidden; tbl.hidden = !show; wrap.hidden = show; b.textContent = show ? 'Chart' : 'Table'; b.setAttribute('aria-expanded', show ? 'true' : 'false');
    }));
    document.getElementById('saaLostLink')?.addEventListener('click', () => goToEnquiries('', 'lost'));
    document.querySelectorAll('#saaBody [data-person]').forEach((b) => b.addEventListener('click', () => goToEnquiries('', '', Number(b.dataset.person), b.dataset.name)));

    if (hasTrend) draw('saaTrend', { type: 'bar', data: { labels, datasets: [bar('Enquiries', t.map((r) => r.enquiries), S1), bar('Won', t.map((r) => r.won), S2)] }, options: baseOpts(count, { legend: true }) });
    if (hasMoney) draw('saaMoney', { type: 'bar', data: { labels, datasets: [bar('Booked', t.map((r) => r.order_value), S1), bar('Collected', t.map((r) => r.collected), S2)] }, options: baseOpts((v) => inr(v), { legend: true }) });
    if (top) draw('saaFunnel', { type: 'bar', data: { labels: fun.map((s) => s.stage), datasets: [{ ...bar('Enquiries', fun.map((s) => s.count), S1), maxBarThickness: 30 }] }, options: { ...baseOpts(count, { horizontal: true }), plugins: { ...baseOpts(count, { horizontal: true }).plugins, tooltip: { ...baseOpts(count).plugins.tooltip, callbacks: { label: (c) => `${count(c.parsed.x)} (${Math.round((c.parsed.x / top) * 100)}% of enquiries)` } } } } });
    if (src.length) {
      const o = baseOpts(count, { horizontal: true });
      o.onClick = (_e, els) => { if (!els.length) return; const s = src[els[0].index].source; goToEnquiries(); const sel = document.getElementById('leadSourceFilter'); if (sel) { sel.value = s; if (typeof renderLeads === 'function') renderLeads(); } };
      o.onHover = (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; };
      draw('saaSources', { type: 'bar', data: { labels: src.map((s) => s.source), datasets: [bar('Enquiries', src.map((s) => s.enquiries), S1)] }, options: o });
    }
    if (geo.some((g) => g.order_value || g.enquiries)) {
      const o = baseOpts((v) => inr(v), { horizontal: true });
      if (data.geography.level === 'state') {
        o.onClick = (_e, els) => { if (!els.length) return; const n = geo[els[0].index].name; if (n && n !== 'Not recorded') { state.state = n; state.branch = ''; load(); } };
        o.onHover = (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; };
      }
      draw('saaGeo', { type: 'bar', data: { labels: geo.map((g) => g.name), datasets: [bar('Booked', geo.map((g) => g.order_value), S1)] }, options: o });
    }
    if (slaRows.length) draw('saaSla', { type: 'line', data: { labels, datasets: [{ label: 'Within SLA', data: data.sla.map((r) => r.within_pct), borderColor: S1, backgroundColor: S1, borderWidth: 2, pointRadius: 3, pointHoverRadius: 6, spanGaps: true, tension: 0.25 }] }, options: baseOpts((v) => `${v}%`, { max: 100 }) });
    if (loss.length) draw('saaLoss', { type: 'bar', data: { labels: loss.map((l) => l.reason), datasets: [bar('Quotations', loss.map((l) => l.count), S1)] }, options: baseOpts(count, { horizontal: true }) });
    if (prods.length) draw('saaProducts', { type: 'bar', data: { labels: prods.map((r) => r.product), datasets: [bar('Booked', prods.map((r) => r.order_value), S1)] }, options: baseOpts((v) => inr(v), { horizontal: true }) });
    if (marg.length) draw('saaMargin', { type: 'bar', data: { labels: marg.map((m) => m.category), datasets: [bar('Average margin', marg.map((m) => m.avg_margin_pct), S1)] }, options: baseOpts((v) => `${v}%`, { horizontal: true }) });
    if (data.kpis.outstanding > 0) draw('saaAging', { type: 'bar', data: { labels: rec.map((r) => r.bucket), datasets: [bar('Outstanding', rec.map((r) => r.amount), S1)] }, options: baseOpts((v) => inr(v)) });
    const bands = data.discount_bands; if (bands.some((b) => b.count)) draw('saaDiscount', { type: 'bar', data: { labels: bands.map((b) => b.band), datasets: [bar('Quotations', bands.map((b) => b.count), S1)] }, options: baseOpts(count) });
  }

  function biggestDrop(fun) {
    let worst = null;
    for (let i = 1; i < fun.length; i++) { const lost = fun[i - 1].count - fun[i].count; if (fun[i - 1].count > 0 && (!worst || lost > worst.lost)) worst = { lost, from: fun[i - 1].stage, to: fun[i].stage }; }
    return worst ? `${worst.from.toLowerCase()} → ${worst.to.toLowerCase()} (${count(worst.lost)})` : 'not measurable yet';
  }
  function lossTake(data) {
    const r = data.losses.reasons[0]; const c = data.losses.competitors[0];
    return `Most common: <b>${esc(r.reason)}</b> (${count(r.count)}).${c ? ` Competitor named most: <b>${esc(c.name)}</b>.` : ''}`;
  }
  function leaderboard(data) {
    const rows = data.leaderboard || [];
    const max = Math.max(1, ...rows.map((r) => r.order_value));
    const body = rows.length ? `<div class="saa-table-wrap"><table class="saa-table saa-board"><thead><tr>
        <th scope="col">Salesperson</th><th scope="col">Booked</th><th scope="col">Won</th><th scope="col">Win rate</th><th scope="col">Median first reply</th><th scope="col">SLA misses</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><th scope="row"><button type="button" class="saa-person" data-person="${esc(r.user_id)}" data-name="${esc(r.name)}" title="Open ${esc(r.name)}'s enquiries"><span class="saa-rank">${i + 1}</span>${esc(r.name)}</button><span class="saa-muted">${esc(r.branch)}</span></th>
        <td><div class="saa-inline-bar"><span style="width:${Math.max(2, Math.round((r.order_value / max) * 100))}%"></span></div>${esc(inr(r.order_value))}</td>
        <td>${esc(count(r.won))} / ${esc(count(r.enquiries))}</td><td>${esc(pctTxt(r.win_rate_pct))}</td><td>${esc(hrsTxt(r.median_response_hours))}</td>
        <td>${r.sla_breaches ? `<span class="saa-flag">⚠ ${esc(count(r.sla_breaches))}</span>` : '0'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="saa-empty">No owned enquiries in this period.</div>';
    return `<section class="card saa-card saa-wide" aria-labelledby="saaBoardT"><header class="saa-card-head"><div><h2 id="saaBoardT">Sales team leaderboard</h2>
      <p class="saa-take">Top 10 by value booked. Click a name to open their enquiries.</p></div></header>${body}</section>`;
  }
  function discounts(data) {
    const a = data.approvals; const bands = data.discount_bands; const any = bands.some((b) => b.count);
    return `<section class="card saa-card" aria-labelledby="saaDiscT"><header class="saa-card-head"><div><h2 id="saaDiscT">Discounts and approvals</h2>
      <p class="saa-take">Quotations in this period by discount given; approval status below.</p></div></header>
      ${any ? '<div class="saa-chart saa-chart-sm" id="saaDiscountWrap"><canvas id="saaDiscount" role="img" aria-label="Quotations by discount band"></canvas></div>' : '<div class="saa-empty">No priced quotations in this period.</div>'}
      <div class="saa-mini">
        <div><span class="saa-mini-v">${esc(count(a.pending))}</span><span class="saa-mini-l">Waiting for approval</span></div>
        <div><span class="saa-mini-v">${esc(count(a.approved))}</span><span class="saa-mini-l">Approved</span></div>
        <div><span class="saa-mini-v">${esc(count(a.rejected))}</span><span class="saa-mini-l">Rejected</span></div>
        <div><span class="saa-mini-v">${esc(count(a.not_required))}</span><span class="saa-mini-l">Within authority</span></div>
      </div></section>`;
  }
  function serviceCard(data) {
    const s = data.service;
    return `<section class="card saa-card" aria-labelledby="saaSvcT"><header class="saa-card-head"><div><h2 id="saaSvcT">After-sales health</h2>
      <p class="saa-take">Service complaints in this period and AMC contracts ending soon.</p></div></header>
      <div class="saa-mini saa-mini-col">
        <div><span class="saa-mini-v">${esc(count(s.complaints))}</span><span class="saa-mini-l">Complaints raised</span></div>
        <div><span class="saa-mini-v">${esc(count(s.resolved))}</span><span class="saa-mini-l">Resolved</span></div>
        <div><span class="saa-mini-v">${s.sla_breached ? `<span class="saa-flag">⚠ ${esc(count(s.sla_breached))}</span>` : '0'}</span><span class="saa-mini-l">Missed service SLA</span></div>
        <div><span class="saa-mini-v">${s.amc_expiring_30d === null ? '—' : esc(count(s.amc_expiring_30d))}</span><span class="saa-mini-l">AMC ending in 30 days</span></div>
      </div></section>`;
  }

  window.renderSaAnalytics = function () {
    const me = typeof currentUser !== 'undefined' ? currentUser : null;
    const root = document.getElementById('saAnalyticsRoot');
    if (!root) return;
    if (!me || me.tier !== 'super_admin') { root.innerHTML = '<div class="card saa-empty">Sales Analytics is available to the Super Admin.</div>'; return; }
    shell(); paintChips(); load();
  };
})();
