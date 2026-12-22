/* Pipeline control (owner, 24 Nov 2026): the Super Admin sees where every enquiry is right now.
 *   1. Stage bar  New -> Contacted -> Site visit -> Quoted -> Negotiation -> Won -> Paid | Lost, with count, value and
 *      how many are stuck. Same stages as the salesman's call card (services/lead-pipeline.js).
 *   2. Attention  not called yet, follow-ups overdue, no next step, stuck 7+ days, unassigned, calls today.
 *   3. Tabs       By state / By salesperson (stage-wise counts) / Enquiries (the list).
 * Every number opens the Enquiries tab filtered to exactly those enquiries; every row opens the enquiry.
 * Data: GET /api/reports/pipeline-control (services/pipeline-control.js). Read-only. Loaded after app.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const short = (n) => { const v = Number(n) || 0; if (v >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`; if (v >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`; return `₹${Math.round(v).toLocaleString('en-IN')}`; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (t) => { if (!t) return ''; const d = new Date(Number(t) + 5.5 * 3600e3); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const OPEN = ['new', 'contacted', 'visit', 'quoted', 'negotiation'];
  const FLAGS = {
    not_called: ['Not called yet', 'New enquiries nobody has called', (r) => r.not_called],
    followup_overdue: ['Follow-ups overdue', 'Call-back or task date has passed', (r) => r.followup_overdue],
    no_next_step: ['No next step', 'Open, with no call-back or task: can be forgotten', (r) => r.no_next_step],
    stuck: ['Stuck 7+ days', 'At the same open stage for 7 days or more', (r) => r.stuck],
    unassigned: ['Unassigned', 'Open enquiries with no salesperson', (r) => r.owner_id == null && OPEN.includes(r.stage)],
    called_today: ['Calls today', 'Enquiries called today', (r) => r.calls_today > 0],
  };
  const PAYF = {
    due: ['Still to collect', (x) => x.flags.due], overdue: ['Overdue', (x) => x.flags.overdue], with_accounts: ['With Accounts', (x) => x.flags.with_accounts],
    promised: ['Promised', (x) => x.flags.promised], dispute: ['Payment problem', (x) => x.flags.dispute], no_plan: ['No instalment plan', (x) => x.flags.no_plan], paid: ['Fully paid', (x) => x.flags.paid],
  };
  const NEXT = { overdue: ['Overdue', 'bad'], due_today: ['Due today', 'warn'], due_soon: ['Due soon', 'warn'], upcoming: ['Upcoming', ''], waiting_milestone: ['Waits for', ''] };
  const st = { pay: { view: 'orders', flag: '', state: '', owner: '' }, period: 'all', state: '', owner: '', source: '', tab: 'state', data: null, busy: false, error: '', list: {}, q: '', sort: ['days', -1], limit: 200 };
  try { const s = sessionStorage.getItem('tp.pipeline'); if (s) Object.assign(st, JSON.parse(s)); } catch (_) { /* per tab */ }
  Object.assign(st, { data: null, busy: false, error: '', limit: 200 });
  const remember = () => { try { sessionStorage.setItem('tp.pipeline', JSON.stringify({ period: st.period, state: st.state, owner: st.owner, source: st.source, tab: st.tab })); } catch (_) { /* ignore */ } };
  const query = () => new URLSearchParams({ period: st.period, state: st.state, owner: st.owner, source: st.source }).toString();

  function shell(root) {
    root.innerHTML = `
      <div class="pc-top">
        <div><p class="eyebrow">Sales</p><h1>Pipeline</h1>
          <p class="sub">Where every enquiry is right now: by stage, by state and by salesperson. Tap any number to see the customers.</p></div>
        <div class="pc-acts">
          <div class="pc-seg" role="group" aria-label="Enquiries received">${[['all', 'All'], ['month', 'This month'], ['90d', 'Last 90 days']].map(([k, t]) => `<button type="button" data-period="${k}">${t}</button>`).join('')}</div>
          <button type="button" class="btn btn-secondary btn-sm" id="pcRefresh" title="Load again">Refresh</button>
          <button type="button" class="btn btn-primary btn-sm" id="pcExcel">Download Excel</button>
        </div>
      </div>
      <div class="pc-filters">
        <label>State <select id="pcState"></select></label>
        <label>Salesperson <select id="pcOwner"></select></label>
        <label>Source <select id="pcSource"></select></label>
        <span class="pc-updated" id="pcUpdated" aria-live="polite"></span>
      </div>
      <div id="pcPath" class="pc-path" aria-label="Stages"></div>
      <div id="pcFlags" class="pc-flags"></div>
      <div class="pc-card">
        <div class="pc-tabs" role="tablist">${[['state', 'By state'], ['owner', 'By salesperson'], ['list', 'Enquiries'], ['pay', 'Payments']].map(([k, t]) => `<button type="button" role="tab" data-tab="${k}"${k === 'pay' ? ' hidden' : ''}>${t}<b></b></button>`).join('')}</div>
        <div id="pcBody" class="pc-body"></div>
      </div>`;
    root.querySelectorAll('[data-period]').forEach((b) => { b.onclick = () => { st.period = b.dataset.period; remember(); load(); }; });
    root.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; remember(); render(); }; });
    $('pcRefresh').onclick = () => load();
    $('pcExcel').onclick = () => { window.location.href = `/api/reports/pipeline-control.xlsx?${query()}`; };
    [['pcState', 'state'], ['pcOwner', 'owner'], ['pcSource', 'source']].forEach(([id, k]) => { $(id).onchange = () => { st[k] = $(id).value; st.list = {}; remember(); load(); }; });
  }

  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`;
  function paintFilters(d) {
    $('pcState').innerHTML = opt('', 'All states', st.state) + d.options.states.map((s) => opt(s, s, st.state)).join('');
    $('pcOwner').innerHTML = opt('', 'Everyone', st.owner) + opt('none', 'Unassigned', st.owner) + d.options.owners.map((o) => opt(o.id, o.name, st.owner)).join('');
    $('pcSource').innerHTML = opt('', 'All sources', st.source) + d.options.sources.map((s) => opt(s, s, st.source)).join('');
    document.querySelectorAll('#pipelineRoot [data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === st.period)));
    const t = new Date(d.generated_at + 5.5 * 3600e3);
    $('pcUpdated').textContent = `Updated ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')} · ${num(d.rows.length)} enquiries`;
  }

  // Open the Enquiries tab with exactly these enquiries.
  function drill(f) { st.list = f; st.tab = 'list'; st.q = ''; st.limit = 200; render(); $('pcBody').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  function paintPath(d) {
    $('pcPath').innerHTML = d.stages.map((s, i) => `
      <button type="button" class="pc-step pc-${s.key}" data-stage="${s.key}" title="${esc(s.hint)}: open the list">
        <span class="n">${num(s.count)}</span><span class="l">${esc(s.label)}</span>
        <span class="s">${[s.value ? short(s.value) : '', s.stuck ? `<em>${num(s.stuck)} stuck</em>` : ''].filter(Boolean).join(' · ') || '&nbsp;'}</span>
      </button>${i === 4 ? '<span class="pc-gap" aria-hidden="true"></span>' : ''}`).join('');
    $('pcPath').querySelectorAll('[data-stage]').forEach((b) => { b.onclick = () => drill({ stage: b.dataset.stage }); });
  }
  function paintFlags(d) {
    const t = d.tiles;
    const tiles = [['not_called', t.not_called, 'warn'], ['followup_overdue', t.followup_overdue, 'bad'], ['no_next_step', t.no_next_step, 'warn'], ['stuck', t.stuck, 'bad'], ['unassigned', t.unassigned, 'warn'], ['called_today', t.calls_today, 'info']];
    $('pcFlags').innerHTML = tiles.map(([k, v, tone]) => `<button type="button" class="pc-flag ${v ? tone : 'zero'}" data-flag="${k}" title="${esc(FLAGS[k][1])}">
      <span class="v">${num(v)}</span><span class="l">${esc(FLAGS[k][0])}</span><span class="s">${k === 'called_today' ? `${num(t.calls_period)} calls ${st.period === 'all' ? 'in all' : 'in this period'}` : esc(FLAGS[k][1])}</span></button>`).join('');
    $('pcFlags').querySelectorAll('[data-flag]').forEach((b) => { b.onclick = () => drill({ flag: b.dataset.flag }); });
  }

  // Stage-wise matrix: a row per state / salesperson, a column per stage.
  function matrix(d, by) {
    const groups = by === 'state' ? d.by_state : d.by_salesman;
    const stages = d.stage_list;
    const max = Object.fromEntries(stages.map((s) => [s.key, Math.max(1, ...groups.map((g) => g.stages[s.key] || 0))]));
    const cell = (g, k, v, extra = '') => (v ? `<button type="button" class="pc-cell" data-g="${esc(g)}" data-k="${k}" ${extra}>${num(v)}</button>` : '<span class="pc-zero">·</span>');
    const heat = (k, v) => (v && k !== 'lost' ? ` style="--h:${(0.08 + 0.32 * v / max[k]).toFixed(2)}"` : '');
    const head = `<tr><th class="nm">${by === 'state' ? 'State' : 'Salesperson'}</th>${stages.map((s) => `<th class="st pc-h-${s.key}" title="${esc(s.hint)}">${esc(s.label)}</th>`).join('')}
      <th class="sum">Open</th><th class="sum" title="Calls logged on these enquiries${by === 'owner' ? '; and calls this person made today' : ''}">Calls${by === 'owner' ? ' (today)' : ''}</th><th class="fl">Overdue</th><th class="fl">No next step</th><th class="fl">Stuck</th></tr>`;
    const tot = { stages: {}, open: 0, calls: 0, today: 0, followup_overdue: 0, no_next_step: 0, stuck: 0 };
    const body = groups.map((g) => {
      stages.forEach((s) => { tot.stages[s.key] = (tot.stages[s.key] || 0) + (g.stages[s.key] || 0); });
      ['open', 'calls', 'followup_overdue', 'no_next_step', 'stuck'].forEach((k) => { tot[k] += g[k] || 0; }); tot.today += by === 'owner' ? g.calls_made_today || 0 : g.calls_today || 0;
      const name = by === 'state' ? esc(g.label) : `${esc(g.label)}${g.state ? `<small>${esc(g.state)}</small>` : ''}`;
      return `<tr class="${g.key === 'none' ? 'pc-unassigned' : ''}"><th class="nm">${name}</th>${stages.map((s) => `<td class="st"${heat(s.key, g.stages[s.key])}>${cell(g.key, s.key, g.stages[s.key])}</td>`).join('')}
        <td class="sum">${cell(g.key, 'open', g.open)}</td><td class="sum calls">${num(g.calls)}${by === 'owner' ? ` <small>(${num(g.calls_made_today)})</small>` : ''}</td>
        <td class="fl">${cell(g.key, 'flag:followup_overdue', g.followup_overdue, 'data-tone="bad"')}</td><td class="fl">${cell(g.key, 'flag:no_next_step', g.no_next_step, 'data-tone="warn"')}</td><td class="fl">${cell(g.key, 'flag:stuck', g.stuck, 'data-tone="bad"')}</td></tr>`;
    }).join('');
    const foot = `<tr class="pc-total"><th class="nm">Total</th>${stages.map((s) => `<td class="st">${num(tot.stages[s.key])}</td>`).join('')}<td class="sum">${num(tot.open)}</td><td class="sum calls">${num(tot.calls)}${by === 'owner' ? ` <small>(${num(tot.today)})</small>` : ''}</td><td class="fl">${num(tot.followup_overdue)}</td><td class="fl">${num(tot.no_next_step)}</td><td class="fl">${num(tot.stuck)}</td></tr>`;
    const note = by === 'owner' ? '<p class="pc-note">Calls = calls logged on the salesperson\'s enquiries; (today) = calls the person made today. A salesperson with no enquiries still shows, so nobody is idle unseen.</p>'
      : '<p class="pc-note">Darker cells hold more enquiries. Tap a number to see those customers.</p>';
    return groups.length ? `<div class="pc-scroll"><table class="pc-matrix"><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>${note}` : '<div class="pc-empty">No enquiries for these filters.</div>';
  }

  function listRows(d) {
    const f = st.list; const q = st.q.trim().toLowerCase();
    let rows = d.rows.filter((r) => (!f.stage || (f.stage === 'open' ? OPEN.includes(r.stage) : r.stage === f.stage))
      && (!f.state || r.state === f.state) && (!f.owner || String(r.owner_id == null ? 'none' : r.owner_id) === String(f.owner))
      && (!f.flag || FLAGS[f.flag][2](r))
      && (!q || [r.customer, r.company, r.phone, r.lead_id, r.city, r.salesman].some((x) => String(x || '').toLowerCase().includes(q))));
    const [k, dir] = st.sort; const order = d.stage_list.map((s) => s.key);
    rows = rows.slice().sort((a, b) => { const x = k === 'stage' ? order.indexOf(a.stage) : a[k]; const y = k === 'stage' ? order.indexOf(b.stage) : b[k];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir; });
    return rows;
  }
  function list(d) {
    const f = st.list; const rows = listRows(d);
    const label = { stage: (v) => (v === 'open' ? 'All open' : (d.stage_list.find((s) => s.key === v) || {}).label), state: (v) => v,
      owner: (v) => (v === 'none' ? 'Unassigned' : (d.by_salesman.find((g) => g.key === String(v)) || {}).label || v), flag: (v) => FLAGS[v][0] };
    const chips = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `<button type="button" class="pc-chip" data-clear="${k}">${esc(label[k](v))} <span aria-hidden="true">×</span><span class="sr-only">remove filter</span></button>`).join('');
    const cols = [['customer', 'Customer'], ['state', 'State'], ['salesman', 'Salesperson'], ['stage', 'Stage'], ['days', 'Days at stage'], ['calls', 'Calls'], ['last_call_at', 'Last call'], ['next_followup', 'Next follow-up'], ['value', 'Value']];
    // 4 Dec 2026 (owner's testing sheet): managers get a View button - final quotation, technical details, customer sites,
    // site-visit remarks and Reassign (sh-enquiry-view-ui.js).
    const mgr = typeof window.tpEnquiryView === 'function' && typeof currentUser !== 'undefined' && currentUser && (['state_head', 'branch_head', 'sales_manager', 'sales_head', 'sales_director', 'super_admin'].includes(currentUser.tier) || currentUser.role === 'admin');
    const th = cols.map(([k, t]) => `<th data-sort="${k}" class="${['days', 'calls', 'value'].includes(k) ? 'r' : ''}" aria-sort="${st.sort[0] === k ? (st.sort[1] > 0 ? 'ascending' : 'descending') : 'none'}">${t}${st.sort[0] === k ? (st.sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + (mgr ? '<th><span class="sr-only">Action</span></th>' : '');
    const now = Date.now();
    const tr = rows.slice(0, st.limit).map((r) => `<tr data-lead="${esc(r.lead_id)}" tabindex="0" title="Open ${esc(r.lead_id)}">
      <td><b>${esc(r.customer || r.lead_id)}</b><small>${esc([r.company, r.lead_id].filter(Boolean).join(' · '))}</small></td>
      <td>${esc(r.state)}${r.city ? `<small>${esc(r.city)}</small>` : ''}</td><td class="${r.owner_id == null ? 'pc-warn' : ''}">${esc(r.salesman)}</td>
      <td><span class="pc-pill pc-${r.stage}">${esc(r.stage_label)}</span></td>
      <td class="r ${r.stuck ? 'pc-bad' : ''}">${r.days == null ? '' : num(r.days)}${r.stuck ? ' <small>stuck</small>' : ''}</td>
      <td class="r">${num(r.calls)}${r.calls ? `<small>${num(r.answered)} answered</small>` : '<small class="pc-warn">none</small>'}</td>
      <td>${r.last_call_at ? `${esc(r.last_outcome || 'Call')}<small>${day(r.last_call_at)}</small>` : ''}</td>
      <td class="${r.followup_overdue ? 'pc-bad' : r.no_next_step ? 'pc-warn' : ''}">${r.next_followup ? `${day(r.next_followup)}${r.followup_overdue ? `<small>${Math.floor((now - r.next_followup) / 864e5)} days late</small>` : ''}` : (OPEN.includes(r.stage) ? 'None set' : '')}</td>
      <td class="r">${r.value ? short(r.value) : ''}${r.due ? `<small>${short(r.due)} due</small>` : ''}</td>${mgr ? `<td><button type="button" class="btn btn-secondary btn-sm pc-view" data-view-lead="${esc(r.lead_id)}">View</button>${r.stage === 'visit' ? `<button type="button" class="btn btn-ghost btn-sm pc-view" data-remark-lead="${esc(r.lead_id)}">Remark</button>` : ''}</td>` : ''}</tr>`).join('');
    return `<div class="pc-list-tools"><input type="search" id="pcSearch" placeholder="Search customer, company, phone, city…" value="${esc(st.q)}" aria-label="Search the list">${chips}<span class="pc-count">${num(rows.length)} enquiries</span></div>
      ${rows.length ? `<div class="pc-scroll"><table class="pc-list"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>${rows.length > st.limit ? `<button type="button" class="btn btn-secondary btn-sm pc-more" id="pcMore">Show ${num(Math.min(200, rows.length - st.limit))} more</button>` : ''}` : '<div class="pc-empty">No enquiries match.</div>'}`;
  }

  // ---- Payments tab (24 Nov 2026): what is received, with Accounts, still to collect, overdue, promised, disputed ----
  function payRows(P) {
    const f = st.pay; const q = st.q.trim().toLowerCase();
    return P.rows.filter((x) => (!f.flag || PAYF[f.flag][1](x)) && (!f.state || x.state === f.state) && (!f.owner || String(x.owner_id == null ? 'none' : x.owner_id) === String(f.owner))
      && (!q || [x.customer, x.company, x.order_id, x.lead_id, x.salesman].some((v) => String(v || '').toLowerCase().includes(q))));
  }
  function payments(d) {
    const P = d.payments; const T = P.totals; const f = st.pay;
    const tile = (k, v, s, tone) => `<button type="button" class="pc-flag ${v && v !== '₹0' ? tone : 'zero'}${f.flag === k ? ' on' : ''}" data-pflag="${k}" aria-pressed="${f.flag === k}"><span class="v">${v}</span><span class="l">${esc(PAYF[k][0])}</span><span class="s">${s}</span></button>`;
    const tiles = `<div class="pc-flags pc-pay-flags">
      ${tile('due', short(T.balance), `${num(T.due)} orders · ${short(T.received)} received of ${short(T.payable)}`, 'info')}
      ${tile('overdue', short(T.overdue_amount), `${num(T.overdue)} orders past the due date`, 'bad')}
      ${tile('with_accounts', short(T.awaiting), `${num(T.with_accounts)} orders: Accounts to check`, 'warn')}
      ${tile('no_plan', short(T.no_plan_amount), `${num(T.no_plan)} orders: money due, no dates set`, 'warn')}
      ${tile('promised', num(T.promised), 'customer gave a date', 'info')}
      ${tile('dispute', num(T.dispute), 'manager to sort out', 'bad')}
    </div>`;
    const seg = `<div class="pc-seg pc-subseg" role="group" aria-label="Payments view">${[['orders', 'Orders'], ['state', 'By state'], ['owner', 'By salesperson']].map(([k, t]) => `<button type="button" data-pview="${k}" aria-pressed="${f.view === k}">${t}</button>`).join('')}</div>`;
    let body;
    if (f.view === 'orders') {
      const rows = payRows(P);
      const label = { flag: (v) => PAYF[v][0], state: (v) => v, owner: (v) => (v === 'none' ? 'Unassigned' : (P.by_salesman.find((g) => g.key === String(v)) || {}).label || v) };
      const chips = ['flag', 'state', 'owner'].filter((k) => f[k]).map((k) => `<button type="button" class="pc-chip" data-pclear="${k}">${esc(label[k](f[k]))} <span aria-hidden="true">×</span><span class="sr-only">remove filter</span></button>`).join('');
      const tr = rows.slice(0, st.limit).map((x) => {
        const n = x.next; const ns = n ? NEXT[n.status] || [n.status, ''] : null;
        const nextTxt = n ? `${esc(n.label)}${n.amount ? ` · ${short(n.amount)}` : ''}<small class="${ns[1] ? 'pc-' + ns[1] : ''}">${n.status === 'waiting_milestone' ? `Waits for ${esc(n.milestone || 'milestone')}` : `${ns[0]}${n.due ? ' · ' + day(n.due) : ''}${n.days_overdue ? ` · ${n.days_overdue} days late` : ''}`}</small>`
          : (x.flags.no_plan ? `<span class="pc-warn">No dates set</span><small>${x.terms ? 'Terms: ' + esc(x.terms) : 'Set instalment dates'}</small>` : (x.flags.paid ? '<span class="pc-good">Fully paid</span>' : ''));
        const notes = [x.promise_date ? `<span class="pc-tag">Promised ${day(x.promise_date)}</span>` : '', x.dispute ? `<span class="pc-tag bad" title="${esc(x.dispute)}">Problem</span>` : '', !x.confirmed ? '<span class="pc-tag">Not confirmed</span>' : ''].join('');
        return `<tr data-order="${esc(x.order_id)}" data-lead="${esc(x.lead_id)}" tabindex="0" title="Open the payments of ${esc(x.order_id)}">
          <td><b>${esc(x.customer || x.lead_id)}</b><small>${esc([x.company, x.order_id].filter(Boolean).join(' · '))}</small></td>
          <td>${esc(x.state)}</td><td>${esc(x.salesman)}</td>
          <td class="r">${short(x.payable)}<small>${day(x.order_date)}</small></td>
          <td class="pc-prog"><span class="bar"><i style="width:${x.paid_pct}%"></i></span>${short(x.received)} <small>${x.paid_pct}% received</small></td>
          <td class="r ${x.awaiting ? 'pc-warn' : ''}">${x.awaiting ? short(x.awaiting) : ''}</td>
          <td class="r ${x.overdue_amount ? 'pc-bad' : ''}"><b>${x.balance ? short(x.balance) : '—'}</b>${x.overdue_amount ? `<small>${short(x.overdue_amount)} overdue</small>` : ''}</td>
          <td>${nextTxt}</td><td>${notes}</td></tr>`;
      }).join('');
      body = `<div class="pc-list-tools"><input type="search" id="pcSearch" placeholder="Search customer, order, salesperson…" value="${esc(st.q)}" aria-label="Search orders">${chips}<span class="pc-count">${num(rows.length)} orders</span></div>
        ${rows.length ? `<div class="pc-scroll"><table class="pc-list pc-pay"><thead><tr><th>Customer</th><th>State</th><th>Salesperson</th><th class="r">Order value</th><th>Received</th><th class="r">With Accounts</th><th class="r">Still to collect</th><th>Next instalment</th><th>Notes</th></tr></thead><tbody>${tr}</tbody></table></div>${rows.length > st.limit ? '<button type="button" class="btn btn-secondary btn-sm pc-more" id="pcMore">Show more</button>' : ''}` : '<div class="pc-empty">No orders match.</div>'}`;
    } else {
      const list = f.view === 'state' ? P.by_state : P.by_salesman;
      const cell = (g, k, v, txt, tone = '') => (v ? `<button type="button" class="pc-cell" data-pg="${esc(g.key)}" data-pk="${k}"${tone ? ` data-tone="${tone}"` : ''}>${txt}</button>` : '<span class="pc-zero">·</span>');
      body = list.length ? `<div class="pc-scroll"><table class="pc-matrix pc-paym"><thead><tr><th class="nm">${f.view === 'state' ? 'State' : 'Salesperson'}</th><th>Orders</th><th>Order value</th><th>Received</th><th>With Accounts</th><th>Still to collect</th><th>Overdue</th><th>No plan</th><th>Problems</th></tr></thead><tbody>
        ${list.map((g) => `<tr><th class="nm">${esc(g.label)}</th><td>${cell(g, '', g.orders, num(g.orders))}</td><td>${short(g.payable)}</td><td>${short(g.received)}</td>
          <td>${cell(g, 'with_accounts', g.awaiting, short(g.awaiting), 'warn')}</td><td>${cell(g, 'due', g.balance, `<b>${short(g.balance)}</b>`)}</td>
          <td>${cell(g, 'overdue', g.overdue, `${short(g.overdue_amount)} <small>(${g.overdue})</small>`, 'bad')}</td><td>${cell(g, 'no_plan', g.no_plan, num(g.no_plan), 'warn')}</td><td>${cell(g, 'dispute', g.dispute, num(g.dispute), 'bad')}</td></tr>`).join('')}
        </tbody><tfoot><tr class="pc-total"><th class="nm">Total</th><td>${num(T.orders)}</td><td>${short(T.payable)}</td><td>${short(T.received)}</td><td>${short(T.awaiting)}</td><td>${short(T.balance)}</td><td>${short(T.overdue_amount)} <small>(${T.overdue})</small></td><td>${num(T.no_plan)}</td><td>${num(T.dispute)}</td></tr></tfoot></table></div>` : '<div class="pc-empty">No orders for these filters.</div>';
    }
    return `${tiles}<div class="pc-pay-head">${seg}<p class="pc-note">All orders of the enquiries in view; the "received" period above does not apply to money still owed. Received = checked by Accounts. Tap an order to open its payment window.</p></div>${body}`;
  }

  function render() {
    const root = $('pipelineRoot'); if (!root || !root.dataset.ready) return;
    const body = $('pcBody');
    root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === st.tab)));
    if (st.busy && !st.data) { body.innerHTML = '<div class="pc-empty">Loading the pipeline…</div>'; return; }
    if (st.error) { body.innerHTML = `<div class="pc-empty pc-bad">${esc(st.error)} <button type="button" class="btn btn-secondary btn-sm" id="pcRetry">Try again</button></div>`; $('pcRetry').onclick = load; return; }
    const d = st.data; if (!d) return;
    // 3 Dec 2026: a state-scoped viewer (State Head / Branch Head / Sales Manager) has one state - "By state" and the State
    // filter add nothing, so they open on "By salesperson".
    const oneState = (d.by_state || []).length <= 1 && !(currentUser && (currentUser.tier === 'super_admin' || currentUser.role === 'admin'));
    const stTab = root.querySelector('[data-tab="state"]'); if (stTab) stTab.hidden = oneState;
    const stSel = $('pcState'); if (stSel && stSel.closest('label')) stSel.closest('label').hidden = oneState;
    if (oneState && st.tab === 'state') st.tab = 'owner';
    const payTab = root.querySelector('[data-tab="pay"]'); if (payTab) payTab.hidden = !d.payments; if (st.tab === 'pay' && !d.payments) st.tab = oneState ? 'owner' : 'state';
    root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === st.tab)));
    const tabN = { state: d.by_state.length, owner: d.by_salesman.length, list: listRows(d).length, pay: d.payments ? d.payments.totals.due : 0 };
    root.querySelectorAll('[data-tab] b').forEach((b) => { b.textContent = num(tabN[b.parentNode.dataset.tab]); });
    body.innerHTML = st.tab === 'list' ? list(d) : st.tab === 'pay' ? payments(d) : matrix(d, st.tab);
    body.querySelectorAll('[data-pflag]').forEach((b) => { b.onclick = () => { st.pay.flag = st.pay.flag === b.dataset.pflag ? '' : b.dataset.pflag; st.pay.view = 'orders'; render(); }; });
    body.querySelectorAll('[data-pview]').forEach((b) => { b.onclick = () => { st.pay.view = b.dataset.pview; render(); }; });
    if (oneState) body.querySelectorAll('[data-pview="state"]').forEach((b) => { b.hidden = true; });
    body.querySelectorAll('[data-pclear]').forEach((b) => { b.onclick = () => { st.pay[b.dataset.pclear] = ''; render(); }; });
    body.querySelectorAll('.pc-cell[data-pg]').forEach((c) => { c.onclick = () => { const k = st.pay.view === 'state' ? 'state' : 'owner'; Object.assign(st.pay, { state: '', owner: '', [k]: c.dataset.pg, flag: c.dataset.pk, view: 'orders' }); render(); }; });
    body.querySelectorAll('tr[data-order]').forEach((tr) => { const go = async () => {
      if (typeof window.openOrderPayments !== 'function') { if (typeof window.openEnquiry === 'function') window.openEnquiry(tr.dataset.lead); return; }
      await window.openOrderPayments(tr.dataset.order);
      // Load the figures again when the payment window closes (a payment may have been recorded).
      const watch = new MutationObserver(() => { if (!document.getElementById('colOverlay')) { watch.disconnect(); load(); } });
      watch.observe(document.body, { childList: true }); };
      tr.onclick = go; tr.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
    body.querySelectorAll('.pc-cell[data-k]').forEach((c) => { c.onclick = () => {
      const k = c.dataset.k; const f = st.tab === 'state' ? { state: c.dataset.g } : { owner: c.dataset.g };
      if (k.startsWith('flag:')) f.flag = k.slice(5); else f.stage = k; drill(f); }; });
    body.querySelectorAll('[data-clear]').forEach((b) => { b.onclick = () => { delete st.list[b.dataset.clear]; render(); }; });
    body.querySelectorAll('th[data-sort]').forEach((h) => { h.onclick = () => { st.sort = [h.dataset.sort, st.sort[0] === h.dataset.sort ? -st.sort[1] : (['customer', 'state', 'salesman', 'stage'].includes(h.dataset.sort) ? 1 : -1)]; render(); }; });
    body.querySelectorAll('tr[data-lead]:not([data-order])').forEach((tr) => { const go = (e) => { if (e && e.target && e.target.closest && e.target.closest('.pc-view')) return; if (typeof window.openEnquiry === 'function') window.openEnquiry(tr.dataset.lead); };
      tr.onclick = go; tr.onkeydown = (e) => { if (e.key === 'Enter' && !e.target.closest('.pc-view')) go(); }; });
    body.querySelectorAll('[data-view-lead]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); window.tpEnquiryView(b.dataset.viewLead, { onChange: () => { if (typeof load === 'function') load(true); } }); }; });
    body.querySelectorAll('[data-remark-lead]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); window.tpEnquiryView(b.dataset.remarkLead, { tab: 'visits' }); }; });
    const s = $('pcSearch'); if (s) s.oninput = () => { st.q = s.value; const pos = s.selectionStart; render(); const n = $('pcSearch'); n.focus(); n.setSelectionRange(pos, pos); };
    const m = $('pcMore'); if (m) m.onclick = () => { st.limit += 200; render(); };
  }

  let seq = 0;
  async function load() {
    const root = $('pipelineRoot'); if (!root || typeof api !== 'function') return;
    if (!root.dataset.ready) { shell(root); root.dataset.ready = '1'; }
    const mine = ++seq; st.busy = true; st.error = ''; render();
    try { const d = await api(`/reports/pipeline-control?${query()}`); if (mine !== seq) return; st.data = d; paintFilters(d); paintPath(d); paintFlags(d); }
    catch (e) { if (mine !== seq) return; st.error = (e && e.message) || 'Could not load the pipeline.'; }
    st.busy = false; render();
  }
  window.renderPipelineControl = load;
  // Opens the screen with a filter already set (e.g. from the dashboard).
  window.openPipeline = (f = {}) => { const b = document.querySelector('#navList .nav-item[data-view="pipeline"]'); if (b) b.click(); setTimeout(() => { if (st.data && Object.keys(f).length) drill(f); }, 900); };

  function start() {
    const view = $('view-pipeline'); if (!view) return;
    new MutationObserver(() => { if (view.classList.contains('active')) load(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (view.classList.contains('active')) load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
