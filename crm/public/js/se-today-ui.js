/* Sales Engineer Home: "Today" (17 Nov 2026, owner: "premium, easy and simple").
 * The Home screen stacked a greeting, an alert banner, 6 figure tiles, a pipeline strip, four small lists each scrolling
 * inside its own box, a task table, visits and monthly progress - most of it repeating My Day. Now it opens on one calm
 * layer that answers "what do I do now?":
 *   1. greeting + one main button: "Start calling" (how many are due) -> My Day
 *   2. four clear figures, each opening its list: calls to make (overdue in red), new enquiries, quotations to follow up,
 *      orders to follow up
 *   3. "Call next": the next customers to call, one row each (overdue first, then due now, then new enquiries), with
 *      "Log call" - the same card as My Day
 *   4. this month in plain words: enquiries, quotations sent, orders confirmed (a count, no percentage)
 * The previous Home is kept, unchanged, under "More detail" (one click). Data: the same /api/leads/my-work the Home
 * already loads (window._myWork) and the CRM's own lists (cache). Loaded after app.js and se-home-ui.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
  const inr = (n) => { const v = Number(n) || 0; if (v >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`; if (v >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`; return `₹${Math.round(v).toLocaleString('en-IN')}`; };
  const isSe = () => document.body.classList.contains('se-workspace');
  const go = (view) => { const b = document.querySelector(`#seNavList .nav-item[data-view="${view}"]`); if (b) b.click(); };
  let showMore = false; try { showMore = sessionStorage.getItem('tp.seTodayMore') === '1'; } catch (_) { /* per tab */ }
  let targets = null; let targetsAt = 0; let targetsLoading = false;
  function loadTargets() {
    if (targetsLoading || Date.now() - targetsAt < 60000 || typeof api !== 'function') return;
    targetsLoading = true;
    api('/rewards/targets').then((data) => { targets = data || null; targetsAt = Date.now(); render(); })
      .catch(() => { targetsAt = Date.now(); }).finally(() => { targetsLoading = false; });
  }

  function dayLabel(ts) {
    const d = new Date(Number(ts)); const now = new Date();
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    if (days > 1) return { text: `${days} days overdue`, tone: 'late' };
    if (days === 1) return { text: `Overdue since yesterday, ${time}`, tone: 'late' };
    return { text: d.getTime() <= Date.now() ? `Due now (${time})` : `Today, ${time}`, tone: d.getTime() <= Date.now() ? 'now' : '' };
  }

  // The next customers to call: one row per enquiry, overdue first, then due now, then new enquiries.
  function nextCalls(w) {
    const seen = new Set(); const out = [];
    const leadById = new Map(((typeof cache !== 'undefined' && cache && cache.leads) || []).map((l) => [String(l.id), l]));
    const push = (lead, why) => { if (!lead || seen.has(String(lead.id))) return; seen.add(String(lead.id)); out.push({ lead, why }); };
    (w.overdue_calls || []).forEach((l) => push(l, dayLabel(l.callback_at)));
    (w.calls_due_now || []).forEach((l) => push(l, dayLabel(l.callback_at)));
    [...(w.overdue_followups || []), ...(w.followups_due_today || [])].forEach((t) => push(leadById.get(String(t.lead_id)) || { id: t.lead_id, name: t.lead_name }, t.due_at ? dayLabel(t.due_at) : { text: 'Follow-up due', tone: 'now' }));
    (w.new_leads || []).forEach((l) => push(l, { text: 'New enquiry: first call', tone: 'new' }));
    return out;
  }

  function month(me) {
    const c = (typeof cache !== 'undefined' && cache) || {};
    const d = new Date(); const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const mine = (l) => String(l.owner_id) === String(me);
    const leads = (c.leads || []).filter(mine); const leadIds = new Set(leads.map((l) => String(l.id)));
    const enquiries = leads.filter((l) => Number(l.created_at) >= start || Number(l.assigned_at) >= start).length;
    const quotes = (c.quotations || []).filter((q) => leadIds.has(String(q.lead_id)) && ['sent', 'viewed', 'accepted', 'won'].includes(q.status) && Number(q.updated_at || q.created_at) >= start).length;
    const orders = (c.orders || []).filter((o) => leadIds.has(String(o.lead_id)) && o.confirmation_status === 'confirmed' && Number(o.confirmed_at || o.order_date) >= start);
    const value = orders.reduce((s, o) => s + (Number(o.total_amount) || Number(o.amount) || 0), 0);
    return { enquiries, quotes, orders: orders.length, value };
  }

  function render() {
    const view = $('view-dashboard'); const old = $('salesmanDashboardView');
    if (!view || !old || !isSe()) { const t = $('seToday'); if (t) t.remove(); if (old) old.classList.remove('set-folded'); return; }
    const w = window._myWork || {};
    const u = (typeof currentUser !== 'undefined' && currentUser) || {};
    let box = $('seToday');
    if (!box) { box = document.createElement('section'); box.id = 'seToday'; box.className = 'set'; box.setAttribute('aria-label', 'Today'); view.insertBefore(box, view.firstChild); }
    const calls = nextCalls(w); let overdue = (w.overdue_calls || []).length + (w.overdue_followups || []).length;
    let due = calls.filter((c) => c.why.tone !== 'new').length; let total = calls.length; let dueCustomers = due; let skipNote = '';
    // Same figures as My Day (18 Nov 2026 end-to-end check: Home said "11 to call, 8 overdue" while My Day said 19 / 15):
    // count from the one shared My Day list when it is available.
    try {
      if (typeof window.seCallSummary === 'function' && typeof isTaskActive === 'function') {
        // 13 Dec 2026 (D3): per customer, the one shared rule (app.js seCallSummary) - the same figures as My Day and
        // Calls & Follow-ups. "due" = customers to call now (callable), "overdue" includes missed first contacts.
        const sum = window.seCallSummary(); due = sum.to_call; dueCustomers = sum.to_call; overdue = sum.overdue;
        skipNote = typeof window.seSkippedText === 'function' ? window.seSkippedText(sum.skipped.map((x) => x.reason)) : '';
        total = window.buildMyDayItems().filter((t) => isTaskActive(t)).length;
      }
    } catch (_) { /* keep the my-work figures */ }
    const hour = new Date().getHours(); const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const first = String(u.name || '').split(' ')[0];
    const m = month(u.id);
    loadTargets();
    const tile = (n, label, sub, focus, tone) => `<button type="button" class="set-tile ${tone || ''}" data-focus="${focus}" aria-label="Open My Day: ${esc(label)}, ${num(n)} items"><span class="n">${num(n)}</span><span class="l">${esc(label)}</span><span class="s">${sub}</span></button>`;
    const targetRow = (label, actual, target, pct) => `<div class="set-target-row"><div><span>${esc(label)}</span><b>${num(actual)} <small>/ ${num(target)}</small></b></div><div class="set-target-track" role="progressbar" aria-label="${esc(label)} target progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Number(pct) || 0)}"><i style="width:${Math.min(100, Number(pct) || 0)}%"></i></div></div>`;
    const targetContent = !targets ? '<p class="set-empty">Target progress is temporarily unavailable.</p>' : !targets.has_targets ? '<p class="set-empty">No monthly targets have been assigned yet. Ask your manager to set your targets.</p>' : `<p class="set-target-month">${esc(targets.month || 'This month')} · achieved / assigned target</p>${[['Calls', targets.actual_calls, targets.target_calls, targets.calls_pct], ['Orders won', targets.actual_won_deals, targets.target_won_deals, targets.won_deals_pct], ['Service SLA', targets.actual_service_sla, targets.target_service_sla, targets.service_sla_pct]].filter(([, , target]) => Number(target) > 0).map(([label, actual, target, pct]) => targetRow(label, actual, target, pct)).join('')}`;
    box.innerHTML = `
      <div class="set-hero">
        <div><p class="set-date">${esc(new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
          <h1>${esc(greet)}${first ? `, ${esc(first)}` : ''}</h1>
          <p class="set-sub">${due ? `${num(due)} customer${due === 1 ? '' : 's'} to call now${overdue ? `, <b>${num(overdue)} overdue</b>` : ''}.${skipNote ? ` <small>(${esc(skipNote)})</small>` : ''}` : (w.new_leads || []).length ? `No call-backs due. ${num((w.new_leads || []).length)} new enquir${(w.new_leads || []).length === 1 ? 'y is' : 'ies are'} waiting for a first call.` : 'You are all caught up.'}</p></div>
        <button type="button" class="btn btn-primary set-start" ${due ? 'data-start-calls' : 'data-focus="calls"'}>${due ? `Start calling · ${num(dueCustomers)} customer${dueCustomers === 1 ? '' : 's'}` : 'Open My Day'}</button>
      </div>
      <div class="set-tiles">
        ${tile(due, 'Calls to make', overdue ? `<b class="late">${num(overdue)} overdue</b>` : 'none overdue', 'calls', overdue ? 'warn' : '')}
        ${tile((w.new_leads || []).length, 'Uncontacted enquiries', 'not called yet', 'uncontacted', (w.new_leads || []).length ? 'new' : '')}
        ${tile((w.quotations_awaiting_followup || []).length, 'Quotations', 'to follow up', 'quotations')}
        ${tile((w.orders_requiring_followup || []).length, 'Orders', 'to follow up or collect', 'orders')}
      </div>
      <div class="set-grid">
        <section class="set-card"><header><h3>Call next</h3>${total > 6 ? `<button type="button" class="set-link" data-focus="calls">See all ${num(total)} on My Day →</button>` : ''}</header>
          ${calls.length ? `<ul class="set-calls">${calls.slice(0, 6).map(({ lead, why }) => `<li>
            <span class="av" aria-hidden="true">${esc(String(lead.name || '?').trim().charAt(0).toUpperCase())}</span>
            <span class="who"><b>${esc(lead.name || 'Customer')}</b><small>${esc([lead.company && lead.company !== lead.name ? lead.company : '', lead.product].filter(Boolean).join(' · '))}</small></span>
            <span class="why ${why.tone}">${esc(why.text)}</span>
            <button type="button" class="btn btn-primary btn-sm" data-call="${esc(lead.id)}">Open</button></li>`).join('')}</ul>`
          : '<p class="set-empty">No calls waiting. New enquiries appear here as soon as they are assigned to you.</p>'}
        </section>
        <section class="set-card"><header><h3>This month</h3></header>
          <ul class="set-month">
            <li><span>Enquiries assigned</span><b>${num(m.enquiries)}</b></li>
            <li><span>Quotations sent</span><b>${num(m.quotes)}</b></li>
            <li><span>Orders confirmed</span><b>${num(m.orders)}${m.value ? ` <small>${inr(m.value)}</small>` : ''}</b></li>
          </ul>
          <button type="button" class="set-link" data-go="dailytracker">My targets →</button>
        </section>
      </div>
      <section class="set-card set-targets"><header><h3>My targets this month</h3><button type="button" class="set-link" data-go="dailytracker">View target details →</button></header>${targetContent}</section>
      <button type="button" class="set-more" aria-expanded="${showMore}" aria-controls="salesmanDashboardView">${showMore ? 'Hide detail ▴' : 'More detail: pipeline, tasks, visits, monthly progress ▾'}</button>`;
    old.classList.toggle('set-folded', !showMore);
    box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => {
      const quickFilter = b.dataset.quickFilter;
      if (quickFilter && b.dataset.go === 'enquiries') {
        if (typeof goToEnquiries === 'function') goToEnquiries('', '');
        else go(b.dataset.go);
        if (typeof window.filterLeadsByStage === 'function') window.filterLeadsByStage('');
        if (typeof window.filterLeadsToView === 'function') window.filterLeadsToView(quickFilter);
        return;
      }
      go(b.dataset.go);
    }; });
    box.querySelectorAll('[data-focus]').forEach((b) => { b.onclick = () => { if (typeof window.openSeMyDayFocus === 'function') window.openSeMyDayFocus(b.dataset.focus); else go('tasks'); }; });
    // 18 Dec 2026 (Batch 1, B7): one press starts the calls.
    box.querySelectorAll('[data-start-calls]').forEach((b) => { b.onclick = async () => { if (!(window.seCallsPage && window.seCallsPage.openAndRun)) { go('tasks'); return; } b.disabled = true; try { await window.seCallsPage.openAndRun(); } finally { b.disabled = false; } }; });
    box.querySelectorAll('[data-call]').forEach((b) => { b.onclick = () => { if (typeof window.openQuickCall === 'function') window.openQuickCall(b.dataset.call); else if (typeof window.openEnquiry === 'function') window.openEnquiry(b.dataset.call); }; });
    box.querySelector('.set-more').onclick = () => { showMore = !showMore; try { sessionStorage.setItem('tp.seTodayMore', showMore ? '1' : '0'); } catch (_) { /* ignore */ } render(); };
  }

  // Redraw whenever the Home is drawn (the CRM redraws it after every refresh) and when Home is opened.
  function hook() {
    const fn = window.renderSalesEngineerDashboardLayout;
    if (typeof fn !== 'function' || fn.__set) return false;
    window.renderSalesEngineerDashboardLayout = function () { const r = fn.apply(this, arguments); try { render(); } catch (e) { console.error('[se-today]', e); } return r; };
    window.renderSalesEngineerDashboardLayout.__set = true;
    return true;
  }
  if (!hook()) { let n = 0; const t = setInterval(() => { if (hook() || ++n > 40) clearInterval(t); }, 250); }
  function start() {
    const view = $('view-dashboard'); if (!view) return;
    new MutationObserver(() => { if (view.classList.contains('active') && isSe()) render(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    if (isSe()) render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.renderSeToday = render;
})();
