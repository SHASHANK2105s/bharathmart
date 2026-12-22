/* Digital Marketing panel - the parts of the owner's 5 Dec 2026 image added after a gap check (Claude):
 *   Reports tab: F. Task & team report (everyone in the team; an executive sees their own row) and, for the Marketing
 *                Manager / Super Admin, E. Budget vs actual by month and channel (overspend / underspend, daily run-rate).
 *   Channel Work tab: "Repeat" (weekly / fortnightly / monthly / quarterly) and reminder days on each task (managers).
 *   Content forms: readable names for the content / creative types.
 * Hooked from public/js/marketing-panel-ui.js render() via window.mktExtras.afterRender(tab, d, wp, reload).
 * API: /api/marketing-panel/team-report, /budget-by-month, /work-items/:id/recurrence (services/marketing-team.js). */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (v) => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);
  const call = (path, opts) => (typeof api === 'function' ? api(path, opts) : Promise.reject(new Error('Not signed in')));
  const TYPE_LABELS = {
    post: 'Social post', story: 'Story', email: 'Email', blog: 'SEO blog / article', ad: 'Ad', video: 'Video', creative: 'Creative', other: 'Other',
    content_brief: 'Content brief', product_spec: 'Product data / spec', landing_copy: 'Website landing copy', reel: 'Reel', youtube_video: 'YouTube video',
    short: 'YouTube Short', product_demo: 'Product demo', process_video: 'Process-line video', testimonial: 'Testimonial', banner: 'Ad banner', brochure: 'Brochure',
    caption: 'Captions / hashtags / CTA', script: 'Script', storyboard: 'Storyboard', subtitles_vo: 'Editing / subtitles / voice-over', language_version: 'Language version',
    design_template: 'Design template',
  };
  const STATE_TONE = { Overspent: 'red', 'Spending fast': 'amber', Underspent: 'amber', Underspending: 'amber', 'On budget': 'green', 'On track': 'green', 'Not started': 'slate', 'Not approved': 'slate' };
  let year = String(new Date().getFullYear());

  function labelTypes() {
    ['mcType', 'maType'].forEach((id) => {
      const sel = document.getElementById(id); if (!sel) return;
      [...sel.options].forEach((o) => { const v = o.value || o.textContent; o.value = v; if (TYPE_LABELS[v]) o.textContent = TYPE_LABELS[v]; });
    });
    // Type names shown as text in the content list.
    document.querySelectorAll('#mktPane .prod-pill').forEach((el) => {
      const t = el.textContent.trim(); if (TYPE_LABELS[t] && t.includes('_')) el.textContent = TYPE_LABELS[t];
    });
  }

  async function teamSection(host) {
    const box = document.createElement('section'); box.className = 'mkt-extra'; box.id = 'mktTeamReport';
    box.innerHTML = '<h2>Task &amp; team report</h2><p class="prod-muted">Loading…</p>'; host.appendChild(box);
    let r; try { r = await call('/marketing-panel/team-report'); } catch (e) { box.innerHTML = `<h2>Task &amp; team report</h2><p class="prod-muted">${esc(e.message || 'Could not load the team report.')}</p>`; return; }
    const t = r.totals;
    box.innerHTML = `<h2>Task &amp; team report</h2>
      ${t ? `<ul class="prod-chips"><li class="prod-chip"><b>${t.open}</b> open tasks</li><li class="prod-chip"><b>${t.overdue}</b> overdue</li><li class="prod-chip"><b>${t.unassigned}</b> unassigned</li><li class="prod-chip"><b>${t.done_this_month}</b> done this month</li>
        <li class="prod-chip">Approvals pending: <b>${t.approvals_pending.content}</b> content · <b>${t.approvals_pending.budget}</b> budget · <b>${t.approvals_pending.campaigns}</b> campaigns</li></ul>` : ''}
      ${r.people.length ? `<div class="mkt-x-wrap"><table class="mkt-x-table"><thead><tr><th scope="col">Owner</th><th scope="col">Open</th><th scope="col">Overdue</th><th scope="col">Due in 7 days</th><th scope="col">In review</th><th scope="col">Done this month</th><th scope="col">On time</th><th scope="col">Content published</th><th scope="col">Content waiting approval</th><th scope="col">Approvals to give</th><th scope="col">Avg approval time</th><th scope="col">Next due</th></tr></thead>
        <tbody>${r.people.map((p) => `<tr><th scope="row">${esc(p.name)}<div class="prod-muted">${esc(p.role)}</div></th><td>${p.open}</td><td class="${p.overdue ? 'mkt-x-bad' : ''}">${p.overdue}</td><td>${p.due_7_days}</td><td>${p.in_review}</td><td>${p.done_this_month}</td>
          <td>${p.on_time_pct == null ? '—' : `${p.on_time_pct}%`}</td><td>${p.content_published_month}</td><td>${p.content_waiting_approval}</td><td>${p.approvals_to_give}</td><td>${p.avg_approval_hours == null ? '—' : `${p.avg_approval_hours} h`}</td>
          <td>${p.next_due.map((n) => `<div class="${n.overdue ? 'mkt-x-bad' : ''}">${esc(n.due_date)} · ${esc(n.title)}</div>`).join('') || '<span class="prod-muted">nothing due</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="prod-muted">No active marketing team members.</p>'}`;
  }

  async function budgetSection(host) {
    const box = document.createElement('section'); box.className = 'mkt-extra'; box.id = 'mktBudgetMonth'; host.appendChild(box);
    const draw = async () => {
      box.innerHTML = '<h2>Budget vs actual by month and channel</h2><p class="prod-muted">Loading…</p>';
      let r; try { r = await call(`/marketing-panel/budget-by-month?year=${encodeURIComponent(year)}`); } catch (e) { box.innerHTML = `<h2>Budget vs actual by month and channel</h2><p class="prod-muted">${esc(e.message || 'Could not load the budget report.')}</p>`; return; }
      const y = Number(new Date().getFullYear());
      const t = r.totals;
      box.innerHTML = `<h2>Budget vs actual by month and channel</h2>
        <div class="mkt-x-bar"><label>Year <select id="mktBmYear">${[y - 1, y, y + 1].map((v) => `<option ${String(v) === r.year ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <span class="prod-chip"><b>${inr(t.approved)}</b> approved</span><span class="prod-chip"><b>${inr(t.actual)}</b> actual (incl. agency, production, GST)</span><span class="prod-chip"><b>${t.utilisation_pct == null ? '—' : `${t.utilisation_pct}%`}</b> used</span>
          <span class="prod-chip ${t.overspent ? 'mkt-x-bad' : ''}"><b>${t.overspent}</b> overspent</span><span class="prod-chip"><b>${t.underspent}</b> underspent</span></div>
        ${r.months.length ? `<div class="mkt-x-wrap"><table class="mkt-x-table"><thead><tr><th scope="col">Month</th><th scope="col">Approved</th><th scope="col">Actual</th><th scope="col">Variance</th><th scope="col">Used</th></tr></thead><tbody>
          ${r.months.map((m) => `<tr><th scope="row">${esc(m.month)}</th><td>${inr(m.approved)}</td><td>${inr(m.actual)}</td><td class="${m.variance < 0 ? 'mkt-x-bad' : ''}">${inr(m.variance)}</td><td>${m.utilisation_pct == null ? '—' : `${m.utilisation_pct}%`}</td></tr>`).join('')}</tbody></table></div>
          <div class="mkt-x-wrap"><table class="mkt-x-table"><thead><tr><th scope="col">Month</th><th scope="col">Channel</th><th scope="col">Approved</th><th scope="col">Actual</th><th scope="col">Variance</th><th scope="col">Daily budget</th><th scope="col">Daily run-rate</th><th scope="col">Status</th></tr></thead><tbody>
          ${r.rows.map((x) => `<tr><th scope="row">${esc(x.month)}</th><td>${esc(x.channel)}</td><td>${x.status === 'approved' ? inr(x.approved) : `<span class="prod-muted">${esc(x.status)} (${inr(x.planned)} asked)</span>`}</td><td>${inr(x.actual)}</td><td class="${x.variance < 0 ? 'mkt-x-bad' : ''}">${inr(x.variance)}</td><td>${inr(x.daily_budget)}</td><td>${inr(x.daily_run_rate)}</td>
            <td><span class="prod-pill prod-p-${STATE_TONE[x.state] || 'slate'}">${esc(x.state)}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="prod-muted">No monthly channel budgets for this year yet. Request them in Budget &amp; Costs.</p>'}`;
      document.getElementById('mktBmYear')?.addEventListener('change', (e) => { year = e.target.value; draw(); });
    };
    draw();
  }

  async function repeatControls(wp) {
    if (!wp || wp.role !== 'manager' || !Array.isArray(wp.items)) return;
    const lists = [...document.querySelectorAll('#mktPane ul.prod-recs')];
    const list = lists.find((ul) => ul.children.length === wp.items.length) || lists[lists.length - 1];
    if (!list) return;
    [...list.children].forEach(async (li, i) => {
      const item = wp.items[i]; if (!item || li.querySelector('.mkt-x-repeat')) return;
      const box = document.createElement('div'); box.className = 'mkt-x-repeat';
      let rec = { repeat: 'none', remind_days: 1 }; try { rec = await call(`/marketing-panel/work-items/${encodeURIComponent(item.id)}/recurrence`); } catch (_) { /* default */ }
      box.innerHTML = `<label>Repeat <select data-x-repeat="${esc(item.id)}">${['none', 'weekly', 'fortnightly', 'monthly', 'quarterly'].map((v) => `<option value="${v}" ${rec.repeat === v ? 'selected' : ''}>${v === 'none' ? 'Does not repeat' : v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
        <label>Remind <select data-x-remind="${esc(item.id)}">${[0, 1, 2, 3, 5, 7].map((v) => `<option value="${v}" ${Number(rec.remind_days) === v ? 'selected' : ''}>${v === 0 ? 'on the due date' : `${v} day${v > 1 ? 's' : ''} before`}</option>`).join('')}</select></label>
        <span class="prod-muted" data-x-msg="${esc(item.id)}" role="status"></span>`;
      li.appendChild(box);
      const save = async () => {
        const msg = box.querySelector('[data-x-msg]');
        try { await call(`/marketing-panel/work-items/${encodeURIComponent(item.id)}/recurrence`, { method: 'PUT', body: { repeat: box.querySelector('[data-x-repeat]').value, remind_days: Number(box.querySelector('[data-x-remind]').value) } }); msg.textContent = 'Saved'; }
        catch (e) { msg.textContent = e.message || 'Could not save'; }
      };
      box.querySelectorAll('select').forEach((s) => s.addEventListener('change', save));
    });
  }

  window.mktExtras = {
    TYPE_LABELS,
    afterRender(tab, d, wp) {
      try { labelTypes(); } catch (_) { /* labels only */ }
      const pane = document.getElementById('mktPane'); if (!pane) return;
      if (tab === 'reports') {
        const host = document.createElement('div'); host.className = 'mkt-extras'; host.id = 'mktExtras';
        const err = document.getElementById('mktErr'); pane.insertBefore(host, err || null);
        teamSection(host);
        if (d && d.role === 'manager') budgetSection(host);
      }
      if (tab === 'work') repeatControls(wp);
    },
  };
}());
