(() => {
  'use strict';

  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
  const root = document.getElementById('view-statepanel');
  if (!root) return;

  const analytics = document.createElement('section');
  analytics.className = 'bh-section sh-analytics-card';
  analytics.hidden = true;
  analytics.id = 'stateHeadAnalytics';
  analytics.setAttribute('aria-labelledby', 'shAnalyticsTitle');
  analytics.innerHTML = `
    <div class="bh-section-head"><div><h3 class="bh-section-title" id="shAnalyticsTitle">State performance overview</h3>
      <p class="bh-section-sub">All-time state snapshot. Calling is handled by Sales Engineers; this view is for monitoring and follow-through.</p></div>
      <div class="sh-analytics-actions"><button type="button" class="btn btn-ghost btn-sm" data-sh-analytics-refresh>Refresh</button>
        <button type="button" class="btn btn-primary btn-sm" data-sh-export hidden>Download Excel-ready CSV</button></div></div>
    <p class="sh-config-note">Sales targets: not configured. High-value opportunity threshold: not configured.</p>
    <div class="sh-analytics-state" role="status" aria-live="polite">Loading state analytics…</div>
    <div class="sh-analytics-content" hidden>
      <div class="sh-kpis" data-sh-kpis></div>
      <div class="sh-chart-grid">
        <section class="sh-chart-panel"><h4>Enquiry conversion funnel</h4><div data-sh-funnel></div></section>
        <section class="sh-chart-panel"><h4>Quotation status</h4><div data-sh-quotes></div></section>
        <section class="sh-chart-panel"><h4>Order payments</h4><div data-sh-payments></div><p class="sh-payment-status" data-sh-payment-status></p></section>
      </div>
      <section class="sh-team-report"><h4>Employee performance</h4>
        <div class="sh-table-wrap"><table class="bh-table"><thead><tr><th>Employee</th><th>Assigned</th><th>Contacted</th><th>Quoted</th><th>Won</th><th>Conversion</th></tr></thead>
          <tbody data-sh-perf></tbody></table></div>
      </section>
      <section class="sh-call-report"><div class="sh-report-head"><h4>Call activity monitoring</h4><span>Read only · Sales Engineers place customer calls</span></div>
        <p class="sh-call-state" data-sh-call-state role="status" aria-live="polite"></p>
        <div class="sh-table-wrap"><table class="bh-table"><thead><tr><th>Sales Engineer</th><th>Customer</th><th>Date &amp; time</th><th>Outcome</th><th>Duration</th></tr></thead>
          <tbody data-sh-calls></tbody></table></div>
      </section>
      <p class="sh-report-note">Payment figures reflect CRM payment records and the configured order-balance calculation.</p>
    </div>`;
  const overviewPanel = root.querySelector('#bhPanel-overview');
  if (overviewPanel) root.insertBefore(analytics, overviewPanel);
  else root.appendChild(analytics);
  const analyticsState = analytics.querySelector('.sh-analytics-state');
  const analyticsContent = analytics.querySelector('.sh-analytics-content');
  const exportButton = analytics.querySelector('[data-sh-export]');
  let analyticsData = null;
  let analyticsLoading = false;

  const fmtCount = (value) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(value) || 0);
  const fmtMoney = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0);
  const can = (modules, module, action) => Array.isArray(modules?.[module]) && modules[module].includes(action);
  async function fetchReport(path) {
    const response = await fetch(path, { credentials: 'same-origin' });
    let body = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error(body.error || `Request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return body;
  }
  function analyticsMessage(message, state) {
    analyticsState.className = `sh-analytics-state ${state || ''}`;
    analyticsState.textContent = message;
    analyticsState.hidden = false;
    analyticsContent.hidden = true;
  }
  function chartRows(target, rows, formatter = fmtCount) {
    const max = Math.max(1, ...rows.map((row) => Number(row.value) || 0));
    target.innerHTML = rows.length ? rows.map((row) => {
      const value = Number(row.value) || 0;
      const width = Math.max(value > 0 ? 3 : 0, Math.min(100, (value / max) * 100));
      const display = row.display == null ? formatter(value) : row.display;
      return `<div class="sh-chart-row"><div class="sh-chart-label"><span>${esc(row.label)}</span><strong>${esc(display)}</strong></div>
        <div class="sh-bar-track" role="img" aria-label="${esc(row.label)}: ${esc(display)}"><span style="width:${width.toFixed(1)}%"></span></div></div>`;
    }).join('') : '<p class="sh-empty">No records for this chart.</p>';
  }
  function renderAnalytics(data) {
    analyticsData = data;
    const { summary, sales, quoteData, outcomes, accounts } = data;
    const quoteStatus = summary.quotation_pipeline || {};
    const quoteTotal = Number(quoteData.totals.total) || 0;
    const outcomeTotals = outcomes.totals || {};
    const won = Number(outcomeTotals.won) || 0;
    const lost = Number(outcomeTotals.lost) || 0;
    const conversion = Number(outcomeTotals.win_rate) || 0;
    const paid = accounts ? accounts.total_collected : null;
    const pendingPayment = accounts ? accounts.balance_pending : null;
    const kpis = [
      ['Enquiries', summary.total], ['Open / pending', outcomeTotals.open], ['Converted / won', won], ['Lost', lost],
      ['Conversion rate', `${conversion}%`], ['Quotations created', quoteTotal], ['Pending quotations', quoteData.totals.pending],
      ['Orders', sales.total_orders], ['Payments received', accounts ? fmtMoney(paid) : 'Restricted'], ['Payment balance pending', accounts ? fmtMoney(pendingPayment) : 'Restricted'],
    ];
    analytics.querySelector('[data-sh-kpis]').innerHTML = kpis.map(([label, value]) =>
      `<div class="sh-kpi"><span>${esc(label)}</span><strong>${esc(value == null ? '—' : value)}</strong></div>`).join('');
    chartRows(analytics.querySelector('[data-sh-funnel]'), (summary.funnel || []).map((item) => ({ label: item.status, value: item.count })));
    chartRows(analytics.querySelector('[data-sh-quotes]'), Object.entries(quoteStatus)
      .filter(([label]) => label !== 'rejected_or_expired')
      .map(([label, value]) => ({ label: label.replaceAll('_', ' '), value })));
    if (!accounts) {
      analytics.querySelector('[data-sh-payments]').innerHTML = '<p class="sh-restricted">Payment breakdown is not available for this account.</p>';
      analytics.querySelector('[data-sh-payment-status]').textContent = '';
    } else {
      chartRows(analytics.querySelector('[data-sh-payments]'), [
      { label: 'Collected', value: paid || 0, display: fmtMoney(paid) }, { label: 'Balance pending', value: pendingPayment || 0, display: fmtMoney(pendingPayment) },
      ]);
      analytics.querySelector('[data-sh-payment-status]').textContent =
        `Fully paid: ${fmtCount(accounts.fully_paid_count)} · Part-paid: ${fmtCount(accounts.partially_paid_count)} · No payment: ${fmtCount(accounts.no_payment_count)} · Overdue: ${fmtCount(accounts.overdue_count)}`;
    }
    const perf = summary.perf || [];
    analytics.querySelector('[data-sh-perf]').innerHTML = perf.length ? perf.map((person) =>
      `<tr><td>${esc(person.name)}</td><td>${fmtCount(person.assigned)}</td><td>${fmtCount(person.contacted)}</td><td>${fmtCount(person.quoted)}</td><td>${fmtCount(person.won)}</td><td>${fmtCount(person.conversion)}%</td></tr>`
    ).join('') : '<tr><td colspan="6" class="sh-empty">No employee performance records in this state.</td></tr>';
    const callBody = analytics.querySelector('[data-sh-calls]');
    const callState = analytics.querySelector('[data-sh-call-state]');
    if (data.callActivity.restricted) {
      callState.textContent = 'Call activity is not available for this account.';
      callBody.innerHTML = '';
    } else if (!data.callActivity.calls.length) {
      callState.textContent = 'No call activity recorded for this state.';
      callBody.innerHTML = '';
    } else {
      callState.textContent = '';
      callBody.innerHTML = data.callActivity.calls.map((call) => {
        const timestamp = Number(call.started_at);
        const dateTime = Number.isFinite(timestamp) && timestamp > 0
          ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp)) : '—';
        const duration = Number(call.duration_seconds) || 0;
        const length = `${String(Math.floor(duration / 60)).padStart(2, '0')}:${String(duration % 60).padStart(2, '0')}`;
        return `<tr><td>${esc(call.staff_name || '—')}</td><td>${esc(call.lead_name || call.lead_company || 'Customer')}</td><td>${esc(dateTime)}</td><td>${esc(call.disposition || call.status || '—')}</td><td>${esc(length)}</td></tr>`;
      }).join('');
    }
    analyticsState.hidden = true;
    analyticsContent.hidden = false;
  }
  async function loadAnalytics() {
    if (analyticsLoading) return;
    analyticsLoading = true;
    analyticsMessage('Loading state analytics…', 'is-loading');
    try {
      const permissionData = window._myPermissions
        ? { modules: window._myPermissions }
        : await fetchReport('/api/settings/my-permissions');
      const modules = permissionData.modules || {};
      if (!can(modules, 'dashboards_reports', 'V')) {
        analyticsMessage('Permission denied. State analytics are not enabled for this account.', 'is-denied');
        return;
      }
      exportButton.hidden = !can(modules, 'dashboards_reports', 'X');
      const callActivity = can(modules, 'calls_whatsapp_followups', 'V')
        ? await fetchReport('/api/state-panel/call-activity')
        : { calls: [], restricted: true };
      const [summary, sales, quoteData, outcomes, accounts] = await Promise.all([
        fetchReport('/api/reports/summary'), fetchReport('/api/reports/sales'), fetchReport('/api/state-panel/quotations'),
        fetchReport('/api/state-panel/outcomes'),
        can(modules, 'accounts_payments', 'V') ? fetchReport('/api/reports/accounts') : Promise.resolve(null),
      ]);
      renderAnalytics({ summary, sales, quoteData, outcomes, accounts, callActivity });
    } catch (error) {
      analyticsMessage(error.status === 403
        ? 'Permission denied. One or more analytics reports are unavailable for this account.'
        : `Unable to load state analytics. ${error.message || 'Check your connection and retry.'}`,
      error.status === 403 ? 'is-denied' : 'is-error');
    } finally {
      analyticsLoading = false;
    }
  }
  function csvCell(value) {
    if (typeof value === 'number') return String(value);
    let text = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }
  function downloadAnalytics() {
    if (!analyticsData) return;
    const { summary, sales, quoteData, outcomes, accounts } = analyticsData;
    const outcomeTotals = outcomes.totals || {};
    const rows = [['Section', 'Metric / employee', 'Value', 'Contacted', 'Quoted', 'Won', 'Conversion %'],
      ['Scope', 'State', (Object.keys(summary.byState || {})[0] || 'Assigned state')],
      ['Enquiries', 'Total enquiries', summary.total], ['Enquiries', 'Open / pending', summary.open],
      ['Enquiries', 'Converted / won', outcomeTotals.won], ['Enquiries', 'Lost', outcomeTotals.lost],
      ['Quotations', 'Total quotations', quoteData.totals.total], ['Quotations', 'Pending quotations', quoteData.totals.pending],
      ...Object.entries(summary.quotation_pipeline || {}).filter(([status]) => status !== 'rejected_or_expired')
        .map(([status, count]) => ['Quotations', status.replaceAll('_', ' '), count]),
      ['Orders', 'Total orders', sales.total_orders], ['Payments', 'Collected', accounts ? accounts.total_collected : 'Restricted'],
      ['Payments', 'Balance pending', accounts ? accounts.balance_pending : 'Restricted'],
      ['Payments', 'Fully paid orders', accounts ? accounts.fully_paid_count : 'Restricted'],
      ['Payments', 'Partially paid orders', accounts ? accounts.partially_paid_count : 'Restricted'],
      ['Payments', 'No payment recorded', accounts ? accounts.no_payment_count : 'Restricted'],
      ...(summary.perf || []).map((person) => ['Employee performance', person.name, person.assigned, person.contacted, person.quoted, person.won, person.conversion]),
    ];
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'state-performance-report.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  analytics.querySelector('[data-sh-analytics-refresh]').addEventListener('click', loadAnalytics);
  exportButton.addEventListener('click', downloadAnalytics);

  const card = document.createElement('section');
  card.className = 'bh-section sh-reassign-card';
  card.hidden = true;
  card.id = 'stateHeadReassignment';
  card.setAttribute('aria-labelledby', 'shReassignTitle');
  card.innerHTML = `
    <div class="bh-section-head">
      <div><h3 class="bh-section-title" id="shReassignTitle">Enquiry ownership</h3>
        <p class="bh-section-sub">Reassign open enquiries to active colleagues in your state. Every transfer needs a reason and is recorded.</p></div>
      <button type="button" class="btn btn-ghost btn-sm" data-sh-refresh>Refresh</button>
    </div>
    <div class="bh-section-body">
      <div class="sh-state" role="status" aria-live="polite">Loading state colleagues and open enquiries…</div>
      <div class="sh-content" hidden>
        <div class="sh-controls">
          <label>New owner<select class="sh-owner"><option value="">Choose a colleague</option></select></label>
          <label>Reason for reassignment<input class="sh-reason" maxlength="500" type="text" placeholder="Required for the audit trail"></label>
          <button type="button" class="btn btn-primary sh-submit" disabled>Reassign selected</button>
        </div>
        <div class="sh-table-wrap"><table class="bh-table sh-table">
          <thead><tr><th><input type="checkbox" class="sh-select-all" aria-label="Select all listed enquiries"></th><th>Enquiry</th><th>Branch</th><th>Current owner</th><th>Status</th></tr></thead>
          <tbody class="sh-rows"></tbody>
        </table></div>
        <p class="sh-count" aria-live="polite"></p>
      </div>
    </div>`;
  const enquiryPanel = root.querySelector('#bhPanel-enquiries');
  (enquiryPanel || root).appendChild(card);

  const stateEl = card.querySelector('.sh-state');
  const content = card.querySelector('.sh-content');
  const ownerSelect = card.querySelector('.sh-owner');
  const reasonInput = card.querySelector('.sh-reason');
  const submitButton = card.querySelector('.sh-submit');
  const tbody = card.querySelector('.sh-rows');
  const countEl = card.querySelector('.sh-count');
  let loading = false;

  async function getJson(path, options = {}) {
    const response = await fetch(`/api/state-panel${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    });
    let body = {};
    try { body = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error(body.error || `Request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function setMessage(message, state) {
    stateEl.className = `sh-state ${state || ''}`;
    stateEl.textContent = message;
    stateEl.hidden = false;
    content.hidden = true;
  }

  function selectedIds() {
    return [...tbody.querySelectorAll('.sh-row-check:checked')].map((el) => el.value);
  }

  function updateControls() {
    const ids = selectedIds();
    countEl.textContent = `${ids.length} selected`;
    submitButton.disabled = loading || !ids.length || !ownerSelect.value || reasonInput.value.trim().length < 3;
    const all = tbody.querySelectorAll('.sh-row-check');
    card.querySelector('.sh-select-all').checked = all.length > 0 && ids.length === all.length;
  }

  async function load() {
    if (loading) return;
    loading = true;
    setMessage('Loading state colleagues and open enquiries…', 'is-loading');
    try {
      const [directory, data] = await Promise.all([
        getJson('/assignment-candidates'),
        getJson('/manageable-enquiries'),
      ]);
      ownerSelect.innerHTML = '<option value="">Choose a colleague</option>' + directory.candidates.map((person) =>
        `<option value="${esc(person.id)}">${esc(person.name)} · ${esc(person.branch || person.tier)}</option>`).join('');
      tbody.innerHTML = data.enquiries.map((lead) => {
        const unavailable = lead.owner_id && (Number(lead.owner_active) !== 1);
        return `<tr class="${unavailable ? 'sh-owner-inactive' : ''}">
          <td><input type="checkbox" class="sh-row-check" value="${esc(lead.id)}" aria-label="Select enquiry ${esc(lead.id)}"></td>
          <td><strong>${esc(lead.name || 'Unnamed enquiry')}</strong><small>${esc(lead.id)} · ${esc(lead.city || '')}</small></td>
          <td>${esc(lead.branch || '—')}</td>
          <td>${esc(lead.owner_name || 'Unassigned')}${unavailable ? '<span class="sh-tag">Owner inactive</span>' : ''}</td>
          <td>${esc(lead.status || 'new')}</td>
        </tr>`;
      }).join('');
      stateEl.hidden = true;
      content.hidden = false;
      if (!data.enquiries.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="sh-empty">No open enquiries in this state.</td></tr>';
      }
      updateControls();
    } catch (error) {
      const msg = error.status === 403
        ? 'Permission denied. State Head reassignment actions are unavailable for this account.'
        : `Unable to load reassignment data. ${error.message || 'Check your connection and retry.'}`;
      setMessage(msg, error.status === 403 ? 'is-denied' : 'is-error');
    } finally {
      loading = false;
      updateControls();
    }
  }

  card.addEventListener('change', (event) => {
    if (event.target.matches('.sh-select-all')) {
      tbody.querySelectorAll('.sh-row-check').forEach((el) => { el.checked = event.target.checked; });
    }
    updateControls();
  });
  reasonInput.addEventListener('input', updateControls);
  ownerSelect.addEventListener('change', updateControls);
  card.querySelector('[data-sh-refresh]').addEventListener('click', load);
  submitButton.addEventListener('click', async () => {
    const ids = selectedIds();
    if (!ids.length || !ownerSelect.value || reasonInput.value.trim().length < 3) return;
    loading = true;
    updateControls();
    setMessage('Recording reassignment and notifying the new owner…', 'is-loading');
    try {
      const result = await getJson('/reassign-bulk', {
        method: 'POST',
        body: JSON.stringify({ lead_ids: ids, owner_id: ownerSelect.value, reason: reasonInput.value.trim() }),
      });
      reasonInput.value = '';
      loading = false;
      await load();
      stateEl.hidden = false;
      stateEl.className = 'sh-state is-success';
      stateEl.textContent = `${result.reassigned} enquiry/enquiries reassigned to ${result.owner}.${result.notification_failures ? ` ${result.notification_failures} owner notification(s) need follow-up.` : ''}`;
    } catch (error) {
      setMessage(error.status === 403 ? 'Permission denied or one selected enquiry is outside your state.' : (error.message || 'Reassignment failed.'), error.status === 403 ? 'is-denied' : 'is-error');
    } finally {
      loading = false;
      updateControls();
    }
  });

  function wireLegacyUnassignedActions() {
    if (typeof currentUser === 'undefined' || currentUser?.tier !== 'state_head') return;
    const body = document.getElementById('spUnassignedBody');
    if (!body) return;
    body.querySelectorAll('button[onclick^="assignLead("]').forEach((button) => {
      const leadId = button.closest('tr')?.querySelector('.id-cell')?.textContent?.trim();
      if (!leadId) return;
      button.removeAttribute('onclick');
      button.dataset.shSelectLead = leadId;
      button.textContent = 'Reassign';
      button.setAttribute('aria-label', `Reassign enquiry ${leadId} with a required reason`);
    });
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-sh-select-lead]');
    if (!button) return;
    const leadId = button.dataset.shSelectLead;
    const checkbox = [...tbody.querySelectorAll('.sh-row-check')].find((input) => input.value === leadId);
    if (!checkbox) {
      setMessage('The enquiry list is still loading. Refresh the ownership section and try again.', 'is-error');
      return;
    }
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ownerSelect.focus();
  });
  const unassignedBody = document.getElementById('spUnassignedBody');
  if (unassignedBody) new MutationObserver(wireLegacyUnassignedActions).observe(unassignedBody, { childList: true, subtree: true });

  const activate = () => {
    if (typeof currentUser === 'undefined' || !currentUser) return;
    if (currentUser.tier !== 'state_head') {
      analytics.hidden = true;
      card.hidden = true;
      return;
    }
    analytics.hidden = false;
    // 3 Dec 2026: the "Enquiry ownership" card needs lead_assignment Edit / Approve (Super Admin-controlled, off by default).
    const canAssign = typeof window.tpCan === 'function' ? window.tpCan('lead_assignment', 'E', 'A') : true;
    if (canAssign === null) { if (typeof window.tpWhenRights === 'function' && !activate.waiting) { activate.waiting = true; window.tpWhenRights(() => { activate.waiting = false; activate(); }); } card.hidden = true; }
    else card.hidden = !canAssign;
    if (root.classList.contains('active') && analytics.dataset.loaded !== 'true') {
      analytics.dataset.loaded = 'true';
      loadAnalytics();
    }
    if (root.classList.contains('active') && !card.hidden && card.dataset.loaded !== 'true') {
      card.dataset.loaded = 'true';
      load();
    }
    wireLegacyUnassignedActions();
  };
  new MutationObserver(activate).observe(root, { attributes: true, attributeFilter: ['class'] });
  activate();
})();
