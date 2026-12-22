/* HR / Attendance Administrator panel (spec 2.15; rebuilt 12 Dec 2026 into 14 sections driven by the sidebar).
 *  - 'hrpanel' view: the HR panel. The HR Administrator's sidebar lists the sections (sh-nav-ui.js HR_MENU, through
 *    window.hrPanelOpen / hrPanelCurrent); other people with HR rights (Super Admin, HR presets) get a section row.
 *  - 'myhr' view: every employee's own attendance, leave balance + requests and attendance corrections, plus a team
 *    section for reporting managers.
 * Data: /api/hr/*. Every button maps to a real API call; the server checks the HR right and the state / branch scope.
 * Uses api(), toast() from app.js. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDay = (d) => { if (!d) return '—'; const t = /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? new Date(`${d}T00:00:00`) : new Date(Number(d)); return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const tm = (ms) => (ms ? new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(11, 16) : '—');
  const hrs = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '—');
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const field = (label, html, cls) => `<label class="prod-f ${cls || ''}"><span>${label}</span>${html}</label>`;
  const table = (head, rows) => `<div class="prod-table-wrap"><table class="prod-table prod-table-flat"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const opt = (items, cur, blank) => `${blank ? `<option value="">${esc(blank)}</option>` : ''}${items.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur == null ? '' : cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}`;
  const pill = (t, tone) => `<span class="prod-pill prod-p-${tone || 'blue'}">${esc(t)}</span>`;
  const empty = (t) => `<div class="prod-empty">${esc(t)}</div>`;
  const say = (t, tone) => { if (typeof toast === 'function') toast(t, tone === 'bad' ? 'error' : 'ok'); };
  const errText = (e) => (e && e.message) || 'Something went wrong';
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const addD = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const btn = (act, id, label, tone) => `<button type="button" class="btn btn-${tone || 'ghost'} btn-sm" data-act="${act}" data-id="${esc(id)}">${esc(label)}</button>`;
  const SL = { present: 'Present', working: 'Currently working', half_day: 'Half day', missing_punch: 'Missing punch', absent: 'Absent', on_leave: 'On leave', half_day_leave: 'Half-day leave', weekly_off: 'Weekly off', holiday: 'Holiday', not_yet: 'Not yet checked in', upcoming: 'Upcoming', not_joined: 'Not joined',
    open: 'Open', reviewed: 'Reviewed', corrected: 'Corrected', reviewed_ok: 'Accepted', reviewed_rejected: 'Rejected' };
  const TONE = { present: 'green', working: 'teal', approved: 'green', active: 'green', verified: 'green', field: 'teal', outside_allowed: 'teal', half_day: 'amber', missing_punch: 'red', absent: 'red', rejected: 'red', failed: 'red', on_leave: 'blue', half_day_leave: 'blue', pending: 'amber', info_requested: 'amber', with_manager: 'amber', with_hr_verification: 'amber', with_hr_approval: 'amber', on_notice: 'amber', unverified: 'amber', low_accuracy: 'amber', permission_denied: 'amber', location_unavailable: 'amber', weekly_off: 'slate', holiday: 'slate', cancelled: 'slate', inactive: 'slate', resigned: 'slate', terminated: 'slate', retired: 'slate', invited: 'amber', deactivated: 'slate', not_yet: 'slate', open: 'amber', reviewed: 'green', corrected: 'teal', reviewed_ok: 'green', reviewed_rejected: 'red', scheduled: 'blue', completed: 'green' };
  const stp = (s, label) => pill(label || SL[s] || String(s || '—').replace(/_/g, ' '), TONE[s] || 'blue');
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MODE_L = { office: 'Office', factory: 'Factory', field: 'Field', remote: 'Authorised remote', flexible: 'Flexible' };
  const debounce = (fn, ms) => { let t = null; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const bar = (n, total, tone) => `<span class="hr-bar" role="img" aria-label="${n} of ${total}"><span class="hr-bar-f hr-t-${tone || 'navy'}" style="width:${total ? Math.max(2, Math.round((n / total) * 100)) : 0}%"></span></span>`;
  const steps = (list) => `<ol class="hr-steps">${list.map((s) => `<li class="${s.done ? 'done' : ''}"><b>${esc(s.label)}</b><small>${esc(s.detail || '')}</small></li>`).join('')}</ol>`;

  /* ---------------- dialog: ask(title, fields) -> values or null */
  function ask(title, fields, intro, saveLabel) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog'); d.className = 'fin-dialog hr-dialog'; d.setAttribute('aria-label', title);
      d.innerHTML = `<form method="dialog" class="prod-form"><h3 class="prod-h3">${esc(title)}</h3>${intro ? `<p class="prod-mute">${intro}</p>` : ''}
        ${fields.map((f) => field(esc(f.label) + (f.required ? ' *' : ''), f.type === 'select' ? `<select name="${f.name}" ${f.required ? 'required' : ''} ${f.multiple ? 'multiple size="6"' : ''}>${opt(f.options || [], f.value, f.blank)}</select>`
          : f.type === 'textarea' ? `<textarea name="${f.name}" rows="${f.rows || 3}" ${f.required ? 'required' : ''} ${f.minlength ? `minlength="${f.minlength}"` : ''} maxlength="${f.max || 500}">${esc(f.value || '')}</textarea>`
            : f.type === 'checkbox' ? `<input name="${f.name}" type="checkbox" value="1" ${f.value ? 'checked' : ''}>`
              : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value == null ? '' : f.value)}" ${f.required ? 'required' : ''} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} maxlength="${f.max || 200}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>`, f.type === 'checkbox' ? 'hr-check' : '')).join('')}
        <div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">${esc(saveLabel || 'Save')}</button><button value="cancel" formnovalidate class="btn btn-ghost btn-sm">Cancel</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => {
        const ok = d.returnValue === 'ok'; const out = {};
        if (ok) { const fd = new FormData(d.querySelector('form')); for (const f of fields) { if (f.multiple) out[f.name] = fd.getAll(f.name).map(String); else if (f.type === 'checkbox') out[f.name] = fd.get(f.name) === '1'; else out[f.name] = String(fd.get(f.name) == null ? '' : fd.get(f.name)).trim(); } }
        d.remove(); resolve(ok ? out : null);
      });
      d.showModal(); const first = d.querySelector('input,select,textarea'); if (first) first.focus();
    });
  }
  const REASON = { name: 'reason', label: 'Reason for this change (kept in the audit log)', type: 'textarea', rows: 2, required: true, minlength: 5 };
  async function call(method, url, body, okMsg, after) {
    try { const r = await api(url, { method, body }); if (okMsg) say(typeof okMsg === 'function' ? okMsg(r) : okMsg); if (after) await after(r); return r; } catch (e) { say(errText(e), 'bad'); return null; }
  }
  const UPLOAD_CATS = [['appointment_letter', 'Appointment letter'], ['offer_letter', 'Offer letter'], ['joining', 'Joining document'], ['identity', 'Identity document (restricted)'], ['education', 'Education certificate'], ['employment', 'Employment document'], ['exit', 'Exit document'], ['payroll', 'Salary / payroll document (restricted)'], ['other', 'Other HR document']];
  async function uploadDoc(userId, categories, after) {
    const d = document.createElement('dialog'); d.className = 'fin-dialog hr-dialog';
    d.innerHTML = `<form class="prod-form" method="dialog"><h3 class="prod-h3">Upload a document</h3>${field('Type', `<select name="category">${opt(categories)}</select>`)}<input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label="File"><p class="prod-mute">PDF or image, up to 10 MB. Every view is recorded.</p><div class="prod-bar"><button value="ok" class="btn btn-primary btn-sm prod-btn-primary">Upload</button><button value="cancel" formnovalidate class="btn btn-ghost btn-sm">Close</button></div></form>`;
    document.body.appendChild(d); d.showModal();
    d.querySelector('form').addEventListener('submit', async (e) => {
      if (e.submitter && e.submitter.value === 'cancel') return; e.preventDefault();
      const f = d.querySelector('input[type=file]').files[0]; if (!f) { say('Choose a PDF or image', 'bad'); return; }
      const fd = new FormData(); fd.append('category', d.querySelector('select').value); fd.append('file', f);
      try { const r = await fetch(`/api/hr/employees/${encodeURIComponent(userId)}/documents`, { method: 'POST', body: fd, credentials: 'same-origin' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed'); say('Uploaded'); d.close(); if (after) after(); } catch (err) { say(errText(err), 'bad'); }
    });
    d.addEventListener('close', () => d.remove());
  }
  const docList = (docs) => (docs.length ? `<ul class="svm-list">${docs.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.original_name)}</a> <small class="prod-mute">${esc(x.category_label)}${x.sensitive ? ' · restricted' : ''} · ${fmtDay(x.uploaded_at)}</small></li>`).join('')}</ul>` : '<p class="prod-mute">No documents.</p>');
  const balTable = (b) => table(['Leave type', 'Allocated', 'Used', 'Pending', 'Available'], b.types.map((t) => `<tr><td>${esc(t.name)} <small class="prod-mute">${esc(t.code)}</small></td><td>${t.paid ? t.allocation : '—'}${t.adjusted ? ` <small class="prod-mute">(${t.adjusted > 0 ? '+' : ''}${t.adjusted} adj.)</small>` : ''}</td><td>${t.used}</td><td>${t.pending}</td><td><b>${t.available == null ? 'Unpaid' : t.available}</b></td></tr>`));
  const locCell = (l) => (l ? `${stp(l.status, l.status.replace(/_/g, ' '))}${l.note ? `<br><small class="prod-mute">${esc(l.note)}</small>` : ''}` : '—');
  const attRow = (r, withName) => `<tr><td>${fmtDay(r.date)}</td>${withName ? `<td>${esc(r.employee)}<br><small class="prod-mute">${esc(r.employee_code || '')} ${esc(r.department || '')}</small></td><td>${esc(r.branch || '—')}</td>` : ''}<td>${esc(r.shift || '—')}</td><td>${tm(r.check_in)}${r.original_check_in && r.original_check_in !== r.check_in ? `<br><small class="prod-mute">was ${tm(r.original_check_in)}</small>` : ''}</td><td>${tm(r.check_out)}${r.original_check_out && r.original_check_out !== r.check_out ? `<br><small class="prod-mute">was ${tm(r.original_check_out)}</small>` : ''}</td><td>${hrs(r.worked_minutes)}</td><td>${stp(r.status)}${r.working ? ` ${stp('working')}` : ''}${r.late ? ` ${pill(`Late ${r.late_minutes}m`, 'amber')}` : ''}${r.early ? ` ${pill(`Early ${r.early_minutes}m`, 'amber')}` : ''}${r.corrected ? ` ${pill('Corrected', 'teal')}` : ''}${r.note ? `<br><small class="prod-mute">${esc(r.note)}</small>` : ''}</td><td>${locCell(r.location)}</td></tr>`;
  const ATT_HEAD = (withName) => ['Date', ...(withName ? ['Employee', 'Branch'] : []), 'Shift', 'Check-in', 'Check-out', 'Worked', 'Status', 'Location'];
  const pager = (r) => { const pages = Math.max(1, Math.ceil(r.total / r.size)); return pages > 1 ? `<div class="prod-bar">${r.page > 1 ? btn('prev', '', '‹ Previous') : ''}<span class="prod-mute">Page ${r.page} of ${pages}</span>${r.page < pages ? btn('next', '', 'Next ›') : ''}</div>` : ''; };

  /* =================================================================== HR panel */
  // [key, label, right(s) needed (null = everyone with HR access), sub-title]
  const TABS = [
    ['dashboard', 'Dashboard', null, 'Today at a glance and what needs action'],
    ['employees', 'Employees', 'view_employees', 'One record per person; login access stays with the Super Admin'],
    ['attendance', 'Attendance', 'view_attendance', 'Shift-based daily status (Asia/Kolkata). Punches are never edited here'],
    ['exceptions', 'Attendance Exceptions', 'view_attendance', 'Missing punches, late / early, GPS problems and correction requests'],
    ['leave', 'Leave Management', ['review_leave', 'approve_leave', 'adjust_leave'], 'Requests, balances, history and calendar'],
    ['shifts', 'Shifts & Holidays', ['manage_shifts', 'view_attendance', 'manage_holidays'], 'Shifts, assignments with effective dates, and holiday calendars'],
    ['gps', 'GPS & Geofencing', 'view_attendance', 'Approved locations, attendance modes and check-in location results'],
    ['visits', 'Travel & Field Visits', 'view_field_visits', 'Sales and service visits (read only)'],
    ['onboarding', 'Onboarding', 'view_employees', 'Profile, documents, configuration, checklist and login activation'],
    ['exits', 'Employee Exit', 'manage_status', 'Last working day, handover, clearance and login deactivation'],
    ['documents', 'Documents', 'view_documents', 'Employee documents in your scope; restricted types need their right'],
    ['reports', 'Reports & Analytics', 'view_reports', 'Reports from live records; exports need the Export right'],
    ['notifications', 'Notifications', null, 'Your HR notices: attendance, leave and HR events'],
    ['settings', 'Settings', null, 'Operational HR settings (permissions stay with the Super Admin)'],
  ];
  const ALIAS = { corrections: 'exceptions', holidays: 'shifts' };
  const st = { tab: 'dashboard', sub: {}, period: 'today', from: '', to: '', f: { department: '', branch: '', state: '', employee_status: '', status: '', search: '' }, dash: null, report: 'daily', page: 1, attFrom: '', attTo: '', x: {} };
  const can = (r) => !!st.dash && (r == null || (Array.isArray(r) ? r.some((x) => st.dash.rights.includes(x)) : st.dash.rights.includes(r)));
  const base = () => qs({ period: st.period, from: st.period === 'custom' ? st.from : '', to: st.period === 'custom' ? st.to : '', department: st.f.department, branch: st.f.branch, state: st.f.state, employee_status: st.f.employee_status, search: st.f.search });
  const scopeQ = () => ({ department: st.f.department, branch: st.f.branch, state: st.f.state, employee_status: st.f.employee_status, search: st.f.search });
  let handlers = {};
  const wire = (p) => p.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => { const h = handlers[b.dataset.act]; if (h) h(b.dataset.id, b); }; });
  // The HR Administrator's sidebar lists the sections; everybody else gets the section row.
  const sidebar = () => document.body.classList.contains('shd-nav') && !!document.querySelector('#shdNav [data-shd-view^="hrpanel>"]');

  function root(viewId, rootId, cls) {
    const view = document.getElementById(viewId); if (!view) return null;
    let r = document.getElementById(rootId);
    if (!r) { r = document.createElement('div'); r.id = rootId; r.className = `prod-root svm-root ${cls}`; view.appendChild(r); }
    return r;
  }
  function shell(r) {
    if (r.dataset.ready) return; r.dataset.ready = '1';
    r.innerHTML = `
      <header class="prod-head hr-head"><div><h1 id="hrTitle">Dashboard</h1><p class="prod-sub" id="hrSub"></p></div>
        <form class="prod-head-ctl prod-inline" id="hrPeriod" aria-label="Period">
          ${field('Period', `<select id="hrPer">${opt([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom range']], st.period)}</select>`)}
          <span id="hrCustom" hidden>${field('From', '<input type="date" id="hrFrom">')}${field('To', '<input type="date" id="hrTo">')}<button type="submit" class="btn btn-primary btn-sm prod-btn-primary">Apply</button></span>
          <button type="button" class="btn btn-ghost btn-sm" id="hrMine">My leave &amp; attendance</button>
        </form></header>
      <div class="prod-tabs hr-tabs" role="tablist" aria-label="HR sections" id="hrTabs"></div>
      <form class="prod-fbar svm-filters" id="hrFilters" aria-label="Filters"></form>
      <div class="prod-status prod-status-error" id="hrErr" role="alert" hidden></div>
      <div id="hrKpiWrap"><div class="prod-kpis svm-kpis hr-kpis" id="hrKpis" aria-label="Summary cards">${Array.from({ length: 6 }, () => '<div class="prod-kpi prod-skel" aria-hidden="true"></div>').join('')}</div>
        <h2 class="hr-group-h" id="hrActH" hidden>Action required</h2><div class="prod-kpis svm-kpis hr-kpis hr-kpis-act" id="hrKpisAct" aria-label="Action required cards"></div></div>
      <section class="card prod-pane hr-pane" id="hrPane" role="tabpanel" aria-live="polite"><div class="prod-empty">Loading…</div></section>`;
    const per = r.querySelector('#hrPer');
    per.onchange = () => { st.period = per.value; r.querySelector('#hrCustom').hidden = st.period !== 'custom'; if (st.period !== 'custom') refresh(); };
    r.querySelector('#hrPeriod').onsubmit = (e) => { e.preventDefault(); st.from = r.querySelector('#hrFrom').value; st.to = r.querySelector('#hrTo').value; if (!st.from || !st.to) { say('Choose both dates', 'bad'); return; } refresh(); };
    r.querySelector('#hrMine').onclick = () => goView('myhr');
  }
  const showErr = (t) => { const e = document.getElementById('hrErr'); if (!e) return; e.textContent = t || ''; e.hidden = !t; };
  async function refresh() {
    showErr('');
    try { st.dash = await api(`/hr/dashboard?${base()}`); renderHead(); renderTabs(); await loadPane(); }
    catch (e) { showErr(errText(e)); ['hrKpis', 'hrKpisAct', 'hrTabs'].forEach((id) => { const x = document.getElementById(id); if (x) x.innerHTML = ''; }); document.getElementById('hrPane').innerHTML = empty('Could not load the HR panel.'); }
  }
  async function refreshDash() { try { st.dash = await api(`/hr/dashboard?${base()}`); renderHead(); } catch (_) { /* keep */ } }
  const kpi = (c) => `<button type="button" class="prod-kpi hr-kpi-${c.group}" data-card="${c.key}" title="${esc(c.hint)}"><span class="prod-kpi-b"><span class="prod-kpi-l">${esc(c.label)}</span><span class="prod-kpi-v">${Number(c.value).toLocaleString('en-IN')}</span><span class="prod-kpi-f">${esc(c.hint)}</span></span></button>`;
  function renderHead() {
    const d = st.dash; const o = d.options; const t = TABS.find((x) => x[0] === st.tab) || TABS[0];
    document.getElementById('hrTitle').textContent = t[1];
    document.getElementById('hrSub').textContent = `${t[3]} · ${fmtDay(d.today)}${d.scope ? ` · your scope: ${[...(d.scope.states || []), ...(d.scope.branches || []), ...(d.scope.departments || [])].join(', ')}` : ''}`;
    document.getElementById('hrPeriod').hidden = st.tab !== 'dashboard';
    const fl = document.getElementById('hrFilters');
    const withFilters = ['dashboard', 'employees', 'attendance', 'exceptions', 'leave', 'gps', 'visits', 'onboarding', 'exits', 'documents', 'reports'].includes(st.tab);
    fl.hidden = !withFilters;
    fl.innerHTML = `${field('Department', `<select name="department">${opt(o.departments, st.f.department, 'All departments')}</select>`)}${field('Branch', `<select name="branch">${opt(o.branches, st.f.branch, 'All branches')}</select>`)}${field('State', `<select name="state">${opt(o.states, st.f.state, 'All states')}</select>`)}
      ${['dashboard', 'employees', 'attendance', 'leave', 'reports'].includes(st.tab) ? field('Employment status', `<select name="employee_status">${opt([['active', 'Active'], ['on_notice', 'On notice'], ['resigned', 'Resigned'], ['terminated', 'Terminated'], ['retired', 'Retired'], ['inactive', 'Inactive']], st.f.employee_status, 'Any')}</select>`) : ''}
      ${['dashboard', 'employees', 'attendance', 'leave', 'documents', 'reports'].includes(st.tab) ? field(st.tab === 'employees' || st.tab === 'documents' ? 'Search' : 'Employee', `<input name="search" type="search" value="${esc(st.f.search)}" placeholder="Name, ID, email" autocomplete="off">`) : ''}`;
    fl.onsubmit = (e) => { e.preventDefault(); };
    const apply = async () => {
      new FormData(fl).forEach((v, k) => { st.f[k] = String(v); }); st.page = 1; st.attPage = 1;
      const typing = document.activeElement && document.activeElement.name === 'search' && fl.contains(document.activeElement);
      if (st.tab === 'dashboard') await refresh(); else await loadPane();
      if (typing) { const x = document.querySelector('#hrFilters input[name=search]'); if (x && document.activeElement !== x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }
    };
    fl.querySelectorAll('select').forEach((s) => { s.onchange = apply; });
    const sInput = fl.querySelector('input[name=search]'); if (sInput) sInput.oninput = debounce(apply, 350);
    const wrap = document.getElementById('hrKpiWrap'); wrap.hidden = st.tab !== 'dashboard';
    const sum = d.cards.filter((c) => c.group !== 'action'); const act = d.cards.filter((c) => c.group === 'action');
    document.getElementById('hrKpis').innerHTML = sum.map(kpi).join('');
    document.getElementById('hrKpisAct').innerHTML = act.map(kpi).join(''); document.getElementById('hrActH').hidden = !act.length;
    wrap.querySelectorAll('[data-card]').forEach((b) => { b.onclick = () => openCard(d.cards.find((x) => x.key === b.dataset.card)); });
  }
  function openCard(c) {
    const tab = ALIAS[c.tab] || c.tab; const t = TABS.find((x) => x[0] === tab);
    if (!t || !can(t[2])) { say('You do not have the right for that section', 'bad'); return; }
    st.f.status = c.filter.status || ''; if (c.filter.employee_status) st.f.employee_status = c.filter.employee_status;
    st.attFrom = c.filter.from || ''; st.attTo = c.filter.to || '';
    if (tab === 'exceptions') st.x = { type: c.filter.type || '', stage: c.filter.stage || 'open', from: c.filter.from || '', to: c.filter.to || '' };
    go(tab);
  }
  // Through the sidebar item when the HR sidebar is shown (browser history + highlight), else directly.
  function go(tab) { const b = sidebar() && document.querySelector(`#shdNav [data-shd-view="hrpanel>${tab}"]`); if (b) b.click(); else open(tab); }
  function renderTabs() {
    const t = document.getElementById('hrTabs');
    if (!TABS.some(([k, , r]) => k === st.tab && can(r))) st.tab = 'dashboard';
    t.hidden = sidebar();
    t.innerHTML = TABS.filter(([, , r]) => can(r)).map(([k, l]) => `<button type="button" role="tab" class="prod-tab${st.tab === k ? ' on' : ''}" aria-selected="${st.tab === k}" data-tab="${k}">${l}</button>`).join('');
    t.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => open(b.dataset.tab); });
  }
  let seq = 0;
  const PANES = () => ({ dashboard: paneDashboard, employees: paneEmployees, attendance: paneAttendance, exceptions: paneExceptions, leave: paneLeave, shifts: paneShifts, gps: paneGps, visits: paneVisits, onboarding: paneOnboarding, exits: paneExits, documents: paneDocuments, reports: paneReports, notifications: paneNotifications, settings: paneSettings });
  async function loadPane(opts = {}) {
    const my = ++seq; const live = document.getElementById('hrPane'); if (!live) return;
    if (!opts.quiet) live.innerHTML = '<div class="prod-empty">Loading…</div>';
    const box = document.createElement('div');
    try { await PANES()[st.tab](box); }
    catch (e) { box.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; }
    if (my === seq) { live.replaceChildren(...box.childNodes); wire(live); if (box._after) box._after(live); }
  }
  const reload = async () => { await refreshDash(); await loadPane({ quiet: true }); };
  // Sections inside a pane (Leave: requests / balances / calendar ...).
  const subTabs = (key, list) => `<div class="hr-sub" role="tablist">${list.map(([k, l]) => `<button type="button" role="tab" class="hr-sub-b${(st.sub[key] || list[0][0]) === k ? ' on' : ''}" aria-selected="${(st.sub[key] || list[0][0]) === k}" data-sub="${key}:${k}">${esc(l)}</button>`).join('')}</div>`;
  const wireSub = (p) => p.querySelectorAll('[data-sub]').forEach((b) => { b.onclick = () => { const [k, v] = b.dataset.sub.split(':'); st.sub[k] = v; loadPane(); }; });

  /* ---------------- dashboard */
  async function paneDashboard(p) {
    const d = st.dash;
    handlers = { go: (k) => go(k), emp: (id) => showEmp(id) };
    const active = (d.cards.find((c) => c.key === 'active') || {}).value || 0;
    const sumMap = Object.fromEntries(d.summary.map((s) => [s.status, s.n]));
    const order = ['present', 'half_day', 'missing_punch', 'not_yet', 'absent', 'on_leave', 'half_day_leave', 'holiday', 'weekly_off', 'not_joined'];
    const totalToday = d.summary.reduce((a, s) => a + s.n, 0);
    const list = (rows, fn, none) => (rows.length ? `<ul class="svm-list hr-list">${rows.map(fn).join('')}</ul>` : `<p class="prod-mute">${none}</p>`);
    const pending = [['Leave requests', (d.cards.find((c) => c.key === 'leave_pending') || {}).value, 'leave'], ['Attendance corrections', (d.cards.find((c) => c.key === 'corr_pending') || {}).value, 'exceptions'], ['GPS exceptions', (d.cards.find((c) => c.key === 'gps') || {}).value, 'exceptions'], ['Login requests with the Super Admin', d.pending_account_requests, 'onboarding']].filter((x) => x[1] != null);
    p.innerHTML = `<div class="hr-grid">
      <section class="hr-card"><h3 class="prod-h3">Today's attendance <small class="prod-mute">${totalToday} employee-days · ${d.working} at work now</small></h3>
        ${d.summary.length ? `<table class="prod-table hr-kv">${order.filter((k) => sumMap[k]).concat(Object.keys(sumMap).filter((k) => !order.includes(k))).map((k) => `<tr><th scope="row">${stp(k)}</th><td>${bar(sumMap[k], totalToday, k === 'absent' ? 'red' : k.includes('leave') ? 'blue' : ['present', 'half_day'].includes(k) ? 'green' : 'slate')}</td><td class="hr-num">${sumMap[k]}</td></tr>`).join('')}</table><p class="prod-mute">Late and early are indicators on present employees, not extra people. Holidays, weekly offs, leave and shifts not yet over are never absent.</p>` : '<p class="prod-mute">No attendance view in your rights.</p>'}</section>
      <section class="hr-card hr-dept"><h3 class="prod-h3">Department-wise attendance today</h3>${d.department_attendance && d.department_attendance.length ? table(['Department', 'Present', 'Absent', 'Leave', 'Not yet', 'Total'], d.department_attendance.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.present}</td><td>${x.absent}</td><td>${x.leave}</td><td>${x.not_yet}</td><td>${x.total}</td></tr>`)) : '<p class="prod-mute">No rows.</p>'}</section>
      <section class="hr-card"><h3 class="prod-h3">Branch-wise attendance today</h3>${d.branch_attendance.length ? table(['Branch', 'Present', 'Absent', 'On leave', 'Late'], d.branch_attendance.map((b) => `<tr><td>${esc(b.name)}</td><td>${b.present}</td><td>${b.absent}</td><td>${b.leave}</td><td>${b.late}</td></tr>`)) : '<p class="prod-mute">No rows.</p>'}</section>
      <section class="hr-card"><h3 class="prod-h3">Active employees by department <small class="prod-mute">${active}</small></h3>${d.by_department.length ? `<table class="prod-table hr-kv">${d.by_department.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${bar(x.n, active)}</td><td class="hr-num">${x.n}</td></tr>`).join('')}</table>` : '<p class="prod-mute">No employees in scope.</p>'}</section>
      <section class="hr-card"><h3 class="prod-h3">Pending actions</h3>${list(pending, (x) => `<li><button type="button" class="hr-link" data-act="go" data-id="${x[2]}">${esc(x[0])}</button> <b>${x[1]}</b></li>`, 'Nothing waiting.')}</section>
      <section class="hr-card"><h3 class="prod-h3">Recent attendance <button type="button" class="hr-link" data-act="go" data-id="attendance">Open</button></h3>${list(d.recent_attendance, (r) => `<li>${esc(r.employee)} <small class="prod-mute">${esc(r.department || '')}</small> · in ${tm(r.check_in)}${r.check_out ? ` · out ${tm(r.check_out)}` : ''} ${r.working ? stp('working') : stp(r.status)}${r.late ? ` ${pill('Late', 'amber')}` : ''}</li>`, 'No check-ins yet today.')}</section>
      <section class="hr-card"><h3 class="prod-h3">Leave this month (days)</h3>${d.monthly_leave.length ? table(['Leave type', 'Approved', 'Pending', 'Rejected'], d.monthly_leave.map((x) => `<tr><td>${esc(x.type)}</td><td>${x.approved}</td><td>${x.pending}</td><td>${x.rejected}</td></tr>`)) : '<p class="prod-mute">No leave this month.</p>'}</section>
      <section class="hr-card"><h3 class="prod-h3">Upcoming holidays (30 days)</h3>${list(d.upcoming_holidays, (h) => `<li>${fmtDay(h.holiday_date)} · ${esc(h.name)} <small class="prod-mute">${esc([h.state, h.branch].filter(Boolean).join(' · ') || 'Everyone')}</small></li>`, 'No holidays in the next 30 days.')}</section>
      <section class="hr-card"><h3 class="prod-h3">Upcoming joinings</h3>${list(d.upcoming_joinings, (x) => `<li><button type="button" class="hr-link" data-act="emp" data-id="${x.id}">${esc(x.name)}</button> <small class="prod-mute">${esc(x.department || '')}</small> · ${fmtDay(x.date)}</li>`, 'No joinings in the next 30 days.')}</section>
      <section class="hr-card"><h3 class="prod-h3">Upcoming exits</h3>${list(d.upcoming_exits, (x) => `<li><button type="button" class="hr-link" data-act="emp" data-id="${x.id}">${esc(x.name)}</button> <small class="prod-mute">${esc(x.department || '')}</small> · last day ${fmtDay(x.date)}</li>`, 'No exits in the next 30 days.')}</section>
    </div>`;
  }

  /* ---------------- employees */
  const EMP_FIELDS = (s, e, mgrs) => [
    { name: 'name', label: 'Full name', required: true, value: e.name }, ...(e.id ? [] : [{ name: 'email', label: 'Work email', type: 'email', required: true }, { name: 'employee_code', label: `Employee ID (blank = next ${s.employee_id_prefix}…)`, value: '' }]),
    { name: 'department', label: 'Department', type: s.departments.length ? 'select' : 'text', options: s.departments, blank: '—', value: e.department }, { name: 'designation', label: 'Designation', type: s.designations.length ? 'select' : 'text', options: s.designations, blank: '—', value: e.designation },
    { name: 'manager_id', label: 'Reporting manager', type: 'select', options: mgrs, blank: 'None', value: e.manager_id }, { name: 'branch', label: 'Branch', value: e.branch }, { name: 'state', label: 'State', value: e.state },
    { name: 'joining_date', label: 'Date of joining', type: 'date', value: e.joining_date ? String(e.joining_date).slice(0, 10) : '' }, { name: 'employment_type', label: 'Employment type', type: 'select', options: s.employment_types, blank: '—', value: e.employment_type },
    { name: 'business_mobile_number', label: 'Work phone', value: e.phone }, { name: 'personal_phone', label: 'Personal phone', value: e.personal_phone }, { name: 'dob', label: 'Date of birth', type: 'date', value: e.dob || '' },
    { name: 'gender', label: 'Gender', type: 'select', options: [['female', 'Female'], ['male', 'Male'], ['other', 'Other'], ['prefer_not', 'Prefer not to say']], blank: '—', value: e.gender }, { name: 'current_address', label: 'Address', type: 'textarea', rows: 2, value: e.current_address },
    { name: 'emergency_contact_name', label: 'Emergency contact name', value: e.emergency && e.emergency.name }, { name: 'emergency_contact_phone', label: 'Emergency contact phone', value: e.emergency && e.emergency.phone },
    { name: 'work_location', label: 'Work location', value: e.work_location }, { name: 'weekly_off', label: 'Weekly off (0=Sun … 6=Sat, comma separated; blank = shift / default)', value: e.work && e.work.weekly_off && e.id ? e.work.weekly_off.join(',') : '' },
    { name: 'attendance_mode', label: 'Attendance mode', type: 'select', options: (s.attendance_modes || Object.keys(MODE_L)).map((m) => [m, MODE_L[m] || m]), blank: `Company default (${MODE_L[s.default_attendance_mode] || s.default_attendance_mode || 'Office'})`, value: e.work && e.id ? e.work.attendance_mode : '' },
    { name: 'gps_required', label: 'GPS needed on punches', type: 'select', options: [['', 'Use the default'], ['1', 'Yes'], ['0', 'No']], value: e.work ? (e.work.gps_required ? '1' : '0') : '' }, { name: 'allowed_outside', label: 'Allowed to work outside the approved locations', type: 'checkbox', value: e.work && e.work.allowed_outside },
    { name: 'mobile_attendance', label: 'Mobile attendance allowed', type: 'checkbox', value: e.work ? e.work.mobile_attendance : true },
  ];
  async function empForm(id) {
    const [s, list] = await Promise.all([api('/hr/settings'), api('/hr/employees?size=500')]);
    const e = id ? await api(`/hr/employees/${id}`) : {};
    const mgrs = list.rows.filter((x) => String(x.id) !== String(id)).map((x) => [x.id, `${x.name}${x.designation ? ` (${x.designation})` : ''}`]);
    const sensitiveInputs = new Set(['personal_phone', 'dob', 'gender', 'current_address', 'emergency_contact_name', 'emergency_contact_phone']);
    const mayEditSensitive = s.my_rights.includes('edit_sensitive_fields') && s.my_rights.includes('view_sensitive_fields');
    const fields = EMP_FIELDS(s, e, mgrs).filter((f) => mayEditSensitive || !sensitiveInputs.has(f.name));
    const v = await ask(id ? `Edit ${e.name}` : 'New employee', [...fields, ...(id ? [{ name: 'reason', label: 'Reason for the change (kept in the history)', type: 'textarea', rows: 2 }] : [{ name: 'tier', label: 'Role (login stays off until the Super Admin approves activation)', type: 'select', options: [['staff', 'Staff'], ['sales_engineer', 'Sales Engineer'], ['inside_sales', 'Inside Sales'], ['service_engineer', 'Service Engineer'], ['support', 'Service Coordinator'], ['production', 'Production'], ['purchase_stores', 'Purchase & Stores'], ['marketing_manager', 'Marketing']], value: 'staff' }])],
      id ? 'Changes are recorded with old and new values. Salary and bank details are not kept here.' : 'One record per person: an existing email is refused. The login is created switched off; HR cannot give permissions.');
    if (!v) return;
    await call(id ? 'PUT' : 'POST', id ? `/hr/employees/${id}` : '/hr/employees', v, id ? 'Employee saved' : 'Employee created (login off until the Super Admin approves)', async (r) => { await reload(); if (r && r.id) showEmp(r.id); });
  }
  async function accountRequest(e, kind, after) {
    const v = await ask(kind === 'activation' ? `Request login activation: ${e.name}` : `Request login deactivation: ${e.name}`, [{ ...REASON, label: 'Reason (the Super Admin sees it)' }],
      kind === 'activation' ? 'The Super Admin approves or rejects. HR cannot switch logins on or give permissions.' : 'The Super Admin approves; the login then closes after the last working day. Records and history are kept.', 'Send request');
    if (v) await call('POST', `/hr/employees/${e.id}/account-request`, { kind, reason: v.reason }, 'Request sent to the Super Admin', after || reload);
  }
  async function showEmp(id) {
    const e = await api(`/hr/employees/${id}`);
    const d = document.createElement('dialog'); d.className = 'fin-dialog hr-dialog hr-wide'; d.setAttribute('aria-label', e.name);
    const row = (k, v) => `<tr><th scope="row">${esc(k)}</th><td>${v == null || v === '' ? '—' : v}</td></tr>`;
    const mayReq = st.dash && st.dash.rights.includes('request_account_changes');
    d.innerHTML = `<div class="prod-form"><h3 class="prod-h3">${esc(e.name)} <small class="prod-mute">${esc(e.employee_code || '')}</small> ${stp(e.employment_status)} ${e.login !== 'active' ? stp(e.login, `Login ${e.login}`) : ''}</h3>
      <div class="svm-grid"><div><h4>Work</h4><table class="prod-table hr-kv">${row('Department', esc(e.department))}${row('Designation', esc(e.designation))}${row('Reporting manager', esc(e.manager))}${row('Branch / state', esc([e.branch, e.state].filter(Boolean).join(' · ')))}${row('Joined', fmtDay(e.joining_date))}${row('Type', esc(e.employment_type))}${e.work ? row('Shift', esc(e.work.shift || 'None')) + row('Weekly off', e.work.weekly_off.map((x) => DOW[x]).join(', ')) + row('Attendance mode', esc(MODE_L[e.work.attendance_mode] || e.work.attendance_mode)) + row('GPS / outside', `${e.work.gps_required ? 'GPS needed' : 'GPS optional'}${e.work.allowed_outside ? ' · may work outside' : ''}`) : ''}</table></div>
      <div><h4>Contact</h4><table class="prod-table hr-kv">${row('Email', esc(e.email))}${row('Work phone', esc(e.phone))}${row('Personal phone', esc(e.personal_phone))}${row('Date of birth', fmtDay(e.dob))}${row('Address', esc(e.current_address))}${e.emergency ? row('Emergency', esc([e.emergency.name, e.emergency.relation, e.emergency.phone].filter(Boolean).join(' · '))) : ''}</table></div></div>
      ${e.exit && e.employment_status !== 'active' ? `<h4>Exit</h4><table class="prod-table hr-kv">${row('Resignation date', fmtDay(e.exit.resignation_date))}${row('Last working day', fmtDay(e.exit.last_working_day))}${row('Reason', esc(e.exit.exit_reason))}${row('Clearance', esc(e.exit.clearance_status))}${row('Assets returned', e.exit.assets_returned ? 'Yes' : 'No')}${row('Account', esc(e.exit.deactivation_status))}</table>` : ''}
      <h4>Leave balance (${e.leave.year})</h4>${balTable(e.leave)}
      ${e.can.documents ? `<h4>Documents</h4>${docList(e.documents)}` : ''}
      <div class="prod-bar">${e.can.edit ? btn('edit', e.id, 'Edit', 'primary') : ''}${e.can.status ? btn('status', e.id, 'Status / exit') : ''}${e.can.upload_documents ? btn('doc', e.id, 'Upload document') : ''}${st.dash && st.dash.rights.includes('adjust_leave') ? btn('adj', e.id, 'Adjust leave') : ''}${mayReq && e.login !== 'active' && e.employment_status === 'active' ? btn('reqon', e.id, 'Request login activation') : ''}<button type="button" class="btn btn-ghost btn-sm" data-close>Close</button></div></div>`;
    document.body.appendChild(d); d.showModal();
    d.querySelector('[data-close]').onclick = () => d.close(); d.addEventListener('close', () => d.remove());
    const local = { edit: () => { d.close(); empForm(e.id); }, status: () => { d.close(); statusForm(e); }, doc: () => uploadDoc(e.id, UPLOAD_CATS, () => { d.close(); showEmp(e.id); }), adj: () => { d.close(); adjustForm(e.id, e.name); }, reqon: () => { d.close(); accountRequest(e, 'activation'); } };
    d.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => local[b.dataset.act](); });
  }
  async function statusForm(e) {
    const v = await ask(`Employment status: ${e.name}`, [{ name: 'status', label: 'Status', type: 'select', required: true, options: [['active', 'Active'], ['on_notice', 'On notice'], ['resigned', 'Resigned'], ['terminated', 'Terminated'], ['retired', 'Retired'], ['inactive', 'Inactive']], value: e.employment_status || e.status },
      { name: 'resignation_date', label: 'Resignation date', type: 'date', value: (e.exit && e.exit.resignation_date) || e.resignation_date || '' }, { name: 'last_working_day', label: 'Last working day', type: 'date', value: (e.exit && e.exit.last_working_day) || e.last_working_day || '' },
      { name: 'exit_reason', label: 'Exit reason', value: (e.exit && e.exit.exit_reason) || e.exit_reason || '' }, { name: 'exit_remarks', label: 'Remarks', type: 'textarea', rows: 2, value: (e.exit && e.exit.exit_remarks) || '' },
      { name: 'clearance_status', label: 'Clearance', type: 'select', options: [['pending', 'Pending'], ['in_progress', 'In progress'], ['cleared', 'Cleared']], value: (e.exit && e.exit.clearance_status) || e.clearance_status || 'pending' }, { name: 'assets_returned', label: 'Company assets returned', type: 'checkbox', value: (e.exit && e.exit.assets_returned) || e.assets_returned }],
    'Login deactivation goes through a Super Admin approval (Employee Exit page). Records and history are never deleted.');
    if (v) await call('POST', `/hr/employees/${e.id || e.user_id}/status`, v, (r) => (r.deactivated ? 'Status saved and login deactivated' : 'Status saved'), reload);
  }
  async function adjustForm(uid, name) {
    const s = await api('/hr/settings');
    const v = await ask(`Adjust leave: ${name}`, [{ name: 'leave_code', label: 'Leave type', type: 'select', required: true, options: s.leave_types.filter((t) => t.paid).map((t) => [t.code, t.name]) }, { name: 'delta', label: 'Days to add (negative to deduct; steps of 0.5)', type: 'number', step: '0.5', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]);
    if (v) await call('POST', '/hr/leave/adjustments', { ...v, user_id: uid, delta: Number(v.delta) }, 'Balance adjusted', () => showEmp(uid));
  }
  async function paneEmployees(p) {
    const r = await api(`/hr/employees?${qs({ ...st.f, status: '', page: st.page, size: 50 })}`);
    handlers = { new: () => empForm(null), view: (id) => showEmp(id), prev: () => { st.page = Math.max(1, st.page - 1); loadPane(); }, next: () => { st.page++; loadPane(); } };
    p.innerHTML = `<div class="prod-bar"><span class="prod-mute">${r.total} employee(s)</span>${r.can_edit ? btn('new', '', 'New employee', 'primary') : ''}<span class="prod-mute">HR cannot give CRM permissions; login activation is requested from the Super Admin.</span></div>
      ${r.rows.length ? table(['Employee', 'ID', 'Department', 'Designation', 'Manager', 'Branch', 'Joined', 'Phone', 'Status', ''], r.rows.map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(e.employee_code || '—')}</td><td>${esc(e.department || '—')}</td><td>${esc(e.designation || '—')}</td><td>${esc(e.manager || '—')}</td><td>${esc(e.branch || '—')}</td><td>${fmtDay(e.joining_date)}</td><td>${esc(e.phone || '—')}</td><td>${stp(e.employment_status)}${e.login !== 'active' ? ` ${stp(e.login, `login ${e.login}`)}` : ''}</td><td>${btn('view', e.id, 'Open')}</td></tr>`)) : empty('No employees match these filters.')}
      ${pager(r)}`;
  }

  /* ---------------- attendance */
  async function paneAttendance(p) {
    const from = st.attFrom || today(); const to = st.attTo || from;
    const r = await api(`/hr/attendance?${qs({ ...st.f, from, to, page: st.attPage || 1, size: 100 })}`);
    p.innerHTML = `<form class="prod-bar" id="hrAttF">${field('From', `<input type="date" name="from" value="${esc(from)}">`)}${field('To', `<input type="date" name="to" value="${esc(to)}">`)}${field('Status', `<select name="status">${opt([['present', 'Present'], ['working', 'Currently working'], ['not_yet', 'Not yet checked in'], ['absent', 'Absent'], ['on_leave', 'On leave'], ['half_day', 'Half day'], ['late', 'Late'], ['early', 'Early departure'], ['missing_punch', 'Missing punch'], ['location_failed', 'Location exception'], ['weekly_off', 'Weekly off'], ['holiday', 'Holiday']], st.f.status, 'Any status')}</select>`)}<button class="btn btn-ghost btn-sm">Show</button><span class="prod-mute">${r.total} row(s)${r.truncated ? ' (first 3000 shown)' : ''} · punches are never changed here; use Attendance Exceptions</span></form>
      ${r.rows.length ? table(ATT_HEAD(true), r.rows.map((x) => attRow(x, true))) : empty('No attendance rows for these filters.')}
      ${r.size ? pager(r) : ''}`;
    handlers = { prev: () => { st.attPage = Math.max(1, (st.attPage || 1) - 1); loadPane(); }, next: () => { st.attPage = (st.attPage || 1) + 1; loadPane(); } };
    p.querySelector('#hrAttF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); st.attFrom = fd.get('from'); st.attTo = fd.get('to'); st.f.status = fd.get('status'); st.attPage = 1; loadPane(); };
  }

  /* ---------------- attendance exceptions (+ correction requests) */
  async function decideCorrection(c) {
    const v = await ask(`Correction: ${c.employee}, ${fmtDay(c.work_date)}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approve', 'Approve (updates the attendance; the original punch is kept)'], ['reject', 'Reject'], ['request_info', 'Ask for more information']] }, { name: 'note', label: 'Comment (required to reject or ask)', type: 'textarea' }],
      `${esc(c.kind_label)}. Old: ${tm(c.original_check_in)}–${tm(c.original_check_out)} · requested: ${tm(c.corrected_check_in)}–${tm(c.corrected_check_out)}<br>Reason: ${esc(c.reason)}${c.employee_reply ? `<br>Reply: ${esc(c.employee_reply)}` : ''}`);
    if (v) await call('POST', `/hr/corrections/${c.id}/decision`, v, 'Decision recorded', reload);
  }
  async function paneExceptions(p) {
    const sub = st.sub.exceptions || 'desk';
    if (sub === 'corrections') return paneCorrections(p);
    const x = st.x; const from = x.from || addD(today(), -6); const to = x.to || today();
    const r = await api(`/hr/exceptions?${qs({ ...scopeQ(), from, to, type: x.type || '', stage: x.stage || '' })}`);
    handlers = {
      review: async (id) => {
        const it = r.rows.find((y) => String(y.attendance_id) === String(id) && y.can_review);
        const v = await ask(`Review location: ${it.employee}, ${fmtDay(it.date)}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['accept', 'Accept the attendance (location explained)'], ['reject', 'Not accepted (stays flagged)']] }, { name: 'note', label: 'Review note (required)', type: 'textarea', required: true }],
          `${esc(it.label)}: ${esc(it.detail)}<br>The punch itself is not changed. A GPS problem is never treated as absence.`, 'Record review');
        if (v) await call('POST', `/hr/exceptions/attendance/${id}/review`, v, 'Review recorded', reload);
      },
      corr: async (id) => { const list = await api('/hr/corrections'); const c = list.rows.find((y) => String(y.id) === String(id)); if (c) decideCorrection(c); },
      att: (d) => { st.attFrom = d; st.attTo = d; st.f.status = ''; st.attPage = 1; go('attendance'); },
    };
    const typeOpts = Object.entries(r.types).map(([k, l]) => [k, `${l}${r.counts[k] ? ` (${r.counts[k]} open)` : ''}`]);
    p.innerHTML = `${subTabs('exceptions', [['desk', 'Exceptions desk'], ['corrections', 'Correction requests']])}
      <div class="hr-chips">${Object.entries(r.counts).map(([k, n]) => `<button type="button" class="hr-chip${x.type === k ? ' on' : ''}" data-chip="${k}">${esc(r.types[k])} <b>${n}</b></button>`).join('') || '<span class="prod-mute">No open exceptions in this range.</span>'}</div>
      <form class="prod-bar" id="hrExF">${field('From', `<input type="date" name="from" value="${esc(from)}">`)}${field('To', `<input type="date" name="to" value="${esc(to)}">`)}${field('Type', `<select name="type">${opt([['gps', 'Any GPS / location problem'], ...typeOpts], x.type, 'All types')}</select>`)}${field('State', `<select name="stage">${opt([['open', 'Open'], ['resolved', 'Reviewed / corrected']], x.stage, 'All')}</select>`)}<button class="btn btn-ghost btn-sm">Show</button><span class="prod-mute">${r.total} item(s), ${r.open} open · originals are always kept</span></form>
      ${r.rows.length ? table(['Date', 'Employee', 'Exception', 'Detail', 'State', ''], r.rows.map((y) => `<tr><td>${fmtDay(y.date)}</td><td>${esc(y.employee)}<br><small class="prod-mute">${esc(y.employee_code || '')} ${esc(y.department || '')}</small></td><td>${esc(y.label)}${y.indicator ? ` ${pill('indicator', 'slate')}` : ''}</td><td><small>${esc(y.detail)}</small>${y.review ? `<br><small class="prod-mute">Review: ${esc(y.review.decision)} · ${esc(y.review.note || '')}</small>` : ''}</td><td>${stp(y.status)}</td><td>${y.can_review ? btn('review', y.attendance_id, 'Review', 'primary') : ''}${y.correction_id && y.can_decide ? btn('corr', y.correction_id, 'Decide', 'primary') : ''}${btn('att', y.date, 'Day')}</td></tr>`)) : empty('No exceptions for these filters.')}`;
    wireSub(p);
    p.querySelectorAll('[data-chip]').forEach((b) => { b.onclick = () => { st.x = { ...st.x, type: st.x.type === b.dataset.chip ? '' : b.dataset.chip, stage: 'open' }; loadPane(); }; });
    p.querySelector('#hrExF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); st.x = { from: fd.get('from'), to: fd.get('to'), type: fd.get('type'), stage: fd.get('stage') }; loadPane(); };
  }
  async function paneCorrections(p) {
    const r = await api(`/hr/corrections?${qs({ status: st.f.status, ...scopeQ() })}`);
    const rows = r.rows.filter((c) => !c.own);
    handlers = { decide: (id) => decideCorrection(rows.find((x) => String(x.id) === String(id))) };
    p.innerHTML = `${subTabs('exceptions', [['desk', 'Exceptions desk'], ['corrections', 'Correction requests']])}<div class="prod-bar">${field('Status', `<select id="hrCorrS">${opt([['pending', 'Pending'], ['info_requested', 'Information requested'], ['approved', 'Approved'], ['rejected', 'Rejected']], st.f.status, 'All')}</select>`)}<span class="prod-mute">Nobody decides their own request.</span></div>
      ${rows.length ? table(['Requested', 'Employee', 'Date', 'Type', 'Original', 'Requested times', 'Reason', 'Status', ''], rows.map((c) => `<tr><td>${fmtDay(c.created_at)}</td><td>${esc(c.employee)}</td><td>${fmtDay(c.work_date)}</td><td>${esc(c.kind_label)}</td><td>${tm(c.original_check_in)}–${tm(c.original_check_out)}</td><td>${tm(c.corrected_check_in)}–${tm(c.corrected_check_out)}</td><td><small>${esc(c.reason)}</small>${c.info_note ? `<br><small class="prod-mute">Asked: ${esc(c.info_note)}</small>` : ''}${c.employee_reply ? `<br><small class="prod-mute">Reply: ${esc(c.employee_reply)}</small>` : ''}${c.decision_note ? `<br><small class="prod-mute">${esc(c.decision_note)}</small>` : ''}</td><td>${stp(c.status)}${c.approved_by_name ? `<br><small class="prod-mute">${esc(c.approved_by_name)}</small>` : ''}</td><td>${c.can_decide ? btn('decide', c.id, 'Decide', 'primary') : ''}</td></tr>`)) : empty('No correction requests.')}`;
    wireSub(p);
    p.querySelector('#hrCorrS').onchange = (e) => { st.f.status = e.target.value; loadPane(); };
  }

  /* ---------------- leave */
  async function paneLeave(p) {
    const sub = st.sub.leave || 'requests';
    const head = subTabs('leave', [['requests', 'Requests'], ['balances', 'Balances'], ['calendar', 'Calendar'], ['history', 'History']]);
    if (sub === 'balances') {
      const r = await api(`/hr/reports?${qs({ kind: 'leave_balance', ...scopeQ() })}`);
      handlers = {};
      p.innerHTML = `${head}<p class="prod-mute">Entitlements come from the leave types in Settings (configurable; confirm the company policy before go-live). Adjust a person's balance from Employees › Open.</p>${r.rows.length ? table(r.columns.map(esc), r.rows.map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`)) : empty('No balances in scope.')}`;
      wireSub(p); return;
    }
    if (sub === 'calendar') {
      const month = st.lvMonth || today().slice(0, 7);
      const r = await api('/hr/leave?status=approved');
      const first = `${month}-01`; const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
      const startDow = new Date(`${first}T00:00:00Z`).getUTCDay();
      const cells = []; for (let i = 0; i < startDow; i++) cells.push('<div class="hr-cal-c hr-cal-x"></div>');
      for (let dd = 1; dd <= days; dd++) { const date = `${month}-${String(dd).padStart(2, '0')}`; const on = r.rows.filter((l) => l.start_date <= date && l.end_date >= date); cells.push(`<div class="hr-cal-c${date === today() ? ' hr-cal-t' : ''}"><b>${dd}</b>${on.slice(0, 3).map((l) => `<span class="hr-cal-e" title="${esc(`${l.employee}: ${l.leave_name}`)}">${esc(l.employee)}</span>`).join('')}${on.length > 3 ? `<small>+${on.length - 3} more</small>` : ''}</div>`); }
      handlers = { prevm: () => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); st.lvMonth = d.toISOString().slice(0, 7); loadPane(); }, nextm: () => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); st.lvMonth = d.toISOString().slice(0, 7); loadPane(); } };
      p.innerHTML = `${head}<div class="prod-bar">${btn('prevm', '', '‹')}<b>${new Date(`${first}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>${btn('nextm', '', '›')}<span class="prod-mute">Approved leave only</span></div><div class="hr-cal">${DOW.map((x) => `<div class="hr-cal-h">${x}</div>`).join('')}${cells.join('')}</div>`;
      wireSub(p); return;
    }
    const status = sub === 'history' ? (st.f.status && st.f.status !== 'pending' ? st.f.status : '') : 'pending';
    const r = await api(`/hr/leave?${qs({ status, ...scopeQ() })}`);
    const rows = sub === 'history' ? r.rows.filter((l) => l.status !== 'pending') : r.rows;
    handlers = {
      decide: async (id) => {
        const l = rows.find((x) => String(x.id) === String(id));
        const opts = l.can_manager ? [['approve', 'Approve (manager)'], ['reject', 'Reject']] : l.can_verify && !l.can_approve ? [['verify', 'Verified (balance and policy checked)'], ['reject', 'Reject']] : [['approve', 'Approve'], ['reject', 'Reject'], ...(l.can_verify ? [['verify', 'Verify only']] : [])];
        const v = await ask(`Leave: ${l.employee}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: opts }, { name: 'note', label: 'Comment (required to reject)', type: 'textarea' }], `${esc(l.leave_name)} · ${fmtDay(l.start_date)}${l.end_date !== l.start_date ? ` to ${fmtDay(l.end_date)}` : ''} · ${l.days_count} day(s)<br>Reason: ${esc(l.reason)}`);
        if (v) await call('POST', `/hr/leave/${id}/decision`, { ...v, step: l.can_manager ? 'manager' : 'final' }, 'Decision recorded', reload);
      },
      onbehalf: async () => {
        const list = await api('/hr/employees?size=500');
        const v = await ask('Apply leave for an employee', [{ name: 'user_id', label: 'Employee', type: 'select', required: true, options: list.rows.map((e) => [e.id, e.name]) }, { name: 'leave_code', label: 'Leave type', type: 'select', required: true, options: r.types.filter((t) => t.active).map((t) => [t.code, t.name]) }, { name: 'start_date', label: 'From', type: 'date', required: true }, { name: 'end_date', label: 'To', type: 'date' }, { name: 'half_day', label: 'Half day (one date only)', type: 'checkbox' }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'Overlapping requests are refused. The approver is set in Settings.');
        if (v) await call('POST', '/hr/leave', v, 'Leave request created', reload);
      },
    };
    p.innerHTML = `${head}<div class="prod-bar">${sub === 'history' ? field('Status', `<select id="hrLvS">${opt([['approved', 'Approved'], ['rejected', 'Rejected'], ['cancelled', 'Withdrawn']], status, 'All decided')}</select>`) : ''}${can('approve_leave') ? btn('onbehalf', '', 'Apply for an employee') : ''}<span class="prod-mute">Nobody decides their own request.</span></div>
      ${rows.length ? table(['Applied', 'Employee', 'Type', 'Dates', 'Days', 'Reason', 'Stage', ''], rows.map((l) => `<tr><td>${fmtDay(l.applied_at)}</td><td>${esc(l.employee)}</td><td>${esc(l.leave_name)}</td><td>${fmtDay(l.start_date)}${l.end_date !== l.start_date ? ` – ${fmtDay(l.end_date)}` : ''}</td><td>${l.days_count}</td><td><small>${esc(l.reason)}</small>${l.manager_note ? `<br><small class="prod-mute">Manager: ${esc(l.manager_note)}</small>` : ''}${l.decision_notes ? `<br><small class="prod-mute">${esc(l.decision_notes)}</small>` : ''}</td><td>${stp(l.stage)}${l.decided_by_name ? `<br><small class="prod-mute">${esc(l.decided_by_name)}</small>` : ''}</td><td>${l.can_manager || l.can_verify || l.can_approve ? btn('decide', l.id, 'Decide', 'primary') : ''}</td></tr>`)) : empty(sub === 'history' ? 'No decided leave requests.' : 'No leave requests waiting.')}`;
    wireSub(p);
    const sel = p.querySelector('#hrLvS'); if (sel) sel.onchange = (e) => { st.f.status = e.target.value; loadPane(); };
  }

  /* ---------------- shifts & holidays */
  async function paneShifts(p) {
    const sub = st.sub.shifts || 'shifts';
    const head = subTabs('shifts', [['shifts', 'Shifts'], ['holidays', 'Holidays']]);
    if (sub === 'holidays') return paneHolidays(p, head);
    const r = await api('/hr/shifts');
    const shiftForm = async (id) => {
      const s = id ? r.shifts.find((x) => String(x.id) === String(id)) : {};
      const v = await ask(id ? `Edit ${s.name}` : 'New shift', [{ name: 'name', label: 'Shift name', required: true, value: s.name }, { name: 'kind', label: 'Type', type: 'select', options: [['general', 'General'], ['morning', 'Morning'], ['evening', 'Evening'], ['night', 'Night'], ['custom', 'Custom']], value: s.kind }, { name: 'start', label: 'Start', type: 'time', required: true, value: s.start }, { name: 'end', label: 'End (earlier than start = overnight)', type: 'time', required: true, value: s.end }, { name: 'break_minutes', label: 'Break (minutes)', type: 'number', value: s.break_minutes || 0 }, { name: 'grace_minutes', label: 'Late grace (minutes)', type: 'number', value: s.grace_minutes || 0 }, { name: 'weekly_off', label: 'Weekly off (0=Sun … 6=Sat)', value: s.weekly_off ? s.weekly_off.join(',') : '0' }, { name: 'department', label: 'Department (optional)', value: s.department }, { name: 'branch', label: 'Branch (optional)', value: s.branch }, { name: 'effective_from', label: 'Effective from', type: 'date', value: s.effective_from || '' }, ...(id ? [{ name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']], value: s.status }] : [])],
        'Past attendance is not recalculated silently: a change applies from its effective date.');
      if (v) await call(id ? 'PUT' : 'POST', id ? `/hr/shifts/${id}` : '/hr/shifts', { ...v, break_minutes: Number(v.break_minutes), grace_minutes: Number(v.grace_minutes) }, 'Shift saved', reload);
    };
    handlers = {
      new: () => shiftForm(null), edit: (id) => shiftForm(id),
      assign: async () => {
        const list = await api('/hr/employees?size=500');
        const v = await ask('Assign a shift', [{ name: 'shift_id', label: 'Shift', type: 'select', required: true, options: r.shifts.filter((s) => s.status === 'active').map((s) => [s.id, `${s.name} ${s.start}–${s.end}`]) }, { name: 'user_ids', label: 'Employees (Ctrl/Cmd-click for several; or leave empty and use a department / branch)', type: 'select', multiple: true, options: list.rows.map((e) => [e.id, e.name]) }, { name: 'department', label: 'Or a whole department', value: '' }, { name: 'branch', label: 'Or a whole branch', value: '' }, { name: 'effective_from', label: 'Effective from', type: 'date', value: today(), required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'Past attendance keeps the shift that applied then; the history below keeps every change.');
        if (v) await call('POST', '/hr/shift-assignments', v, (x) => `Shift assigned to ${x.assigned} employee(s)`, reload);
      },
    };
    p.innerHTML = `${head}<div class="prod-bar">${r.can_manage ? `${btn('new', '', 'New shift', 'primary')}${btn('assign', '', 'Assign shift')}` : ''}<span class="prod-mute">${r.unassigned} employee(s) without a shift${r.default_shift_id ? ' (default shift applies)' : ''}</span></div>
      ${r.shifts.length ? table(['Shift', 'Type', 'Time', 'Break', 'Grace', 'Weekly off', 'Department / branch', 'Employees', 'Status', ''], r.shifts.map((s) => `<tr><td>${esc(s.name)}${String(s.id) === String(r.default_shift_id) ? ` ${pill('Default', 'teal')}` : ''}${s.end < s.start ? ` ${pill('Overnight', 'slate')}` : ''}</td><td>${esc(s.kind)}</td><td>${s.start}–${s.end}</td><td>${s.break_minutes}m</td><td>${s.grace_minutes}m</td><td>${(s.weekly_off || []).map((x) => DOW[x]).join(', ') || '—'}</td><td>${esc([s.department, s.branch].filter(Boolean).join(' · ') || '—')}</td><td>${s.employees}</td><td>${stp(s.status)}</td><td>${r.can_manage ? btn('edit', s.id, 'Edit') : ''}</td></tr>`)) : empty('No shifts yet.')}
      <h3 class="prod-h3">Shift change history</h3>${r.history.length ? table(['When', 'Employee', 'From', 'To', 'Effective', 'Reason', 'By'], r.history.map((h) => `<tr><td>${fmtDay(h.changed_at)}</td><td>${esc(h.employee)}</td><td>${esc(h.previous || '—')}</td><td>${esc(h.shift)}</td><td>${fmtDay(h.effective_from)}</td><td><small>${esc(h.reason)}</small></td><td>${esc(h.changed_by_name)}</td></tr>`)) : empty('No shift changes yet.')}`;
    wireSub(p);
  }
  async function paneHolidays(p, head) {
    const year = st.hYear || today().slice(0, 4);
    const r = await api(`/hr/holidays?year=${year}`);
    const form = async (id) => {
      const h = id ? r.holidays.find((x) => String(x.id) === String(id)) : {};
      const v = await ask(id ? `Edit ${h.name}` : 'New holiday', [{ name: 'name', label: 'Holiday name', required: true, value: h.name }, { name: 'holiday_date', label: 'Date', type: 'date', required: true, value: h.holiday_date }, { name: 'kind', label: 'Type', type: 'select', options: [['public', 'Public'], ['state', 'State'], ['branch', 'Branch'], ['optional', 'Optional'], ['company', 'Company']], value: h.kind }, { name: 'state', label: 'State (blank = all)', value: h.state }, { name: 'branch', label: 'Branch (blank = all)', value: h.branch }, { name: 'description', label: 'Description', type: 'textarea', rows: 2, value: h.description }, ...(id ? [{ name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['cancelled', 'Cancelled']], value: h.status }] : [])], 'Employees it applies to are notified in the CRM.');
      if (v) await call(id ? 'PUT' : 'POST', id ? `/hr/holidays/${id}` : '/hr/holidays', v, 'Holiday saved', () => loadPane({ quiet: true }));
    };
    handlers = { new: () => form(null), edit: (id) => form(id) };
    p.innerHTML = `${head}<div class="prod-bar">${field('Year', `<select id="hrHy">${opt([String(Number(year) - 1), year, String(Number(year) + 1)], year)}</select>`)}${r.can_manage ? btn('new', '', 'New holiday', 'primary') : ''}<span class="prod-mute">No one is marked absent on a holiday that applies to their state / branch.</span></div>
      ${r.holidays.length ? table(['Date', 'Day', 'Holiday', 'Type', 'Applies to', 'Status', ''], r.holidays.map((h) => `<tr><td>${fmtDay(h.holiday_date)}</td><td>${DOW[new Date(`${h.holiday_date}T00:00:00Z`).getUTCDay()]}</td><td>${esc(h.name)}${h.description ? `<br><small class="prod-mute">${esc(h.description)}</small>` : ''}</td><td>${esc(h.kind)}</td><td>${esc([h.state, h.branch].filter(Boolean).join(' · ') || 'Everyone')}</td><td>${stp(h.status === 'active' ? 'active' : 'cancelled', h.status)}</td><td>${r.can_manage ? btn('edit', h.id, 'Edit') : ''}</td></tr>`)) : empty('No holidays for this year.')}`;
    wireSub(p);
    p.querySelector('#hrHy').onchange = (e) => { st.hYear = e.target.value; loadPane(); };
  }

  /* ---------------- GPS & geofencing */
  async function paneGps(p) {
    const g = st.gps || {}; const from = g.from || today(); const to = g.to || from;
    const r = await api(`/hr/gps?${qs({ ...scopeQ(), from, to })}`);
    const res = g.result || '';
    const hist = r.history.filter((h) => !res || h.result === res || (res === 'exception' && ['failed', 'unverified', 'low_accuracy', 'permission_denied', 'location_unavailable'].includes(h.result)));
    handlers = {
      locs: async () => {
        const v = await ask('Approved work locations', [{ name: 'work_locations', label: 'One per line: Name | office or factory | latitude | longitude | radius m', type: 'textarea', rows: 7, max: 4000, value: r.locations.map((w) => [w.name, w.kind, w.lat, w.lng, w.radius_m].join(' | ')).join('\n') }, { name: 'gps_max_accuracy_m', label: 'Accept a location only when accurate to (metres)', type: 'number', value: r.rules.gps_max_accuracy_m }, { name: 'geofence_radius_m', label: 'Default radius (metres)', type: 'number', value: r.rules.geofence_radius_m }, REASON],
          'Branch geofences from the Super Admin Setup are used as well. Outside every location = flagged for review, never blocked.');
        if (!v) return;
        const locs = v.work_locations.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((a) => a[0]).map((a) => (a.length >= 5 ? { name: a[0], kind: a[1] || 'office', lat: Number(a[2]), lng: Number(a[3]), radius_m: Number(a[4] || r.rules.geofence_radius_m) } : { name: a[0], kind: 'office', lat: Number(a[1]), lng: Number(a[2]), radius_m: Number(a[3] || r.rules.geofence_radius_m) }));
        await call('PUT', '/hr/gps/locations', { work_locations: locs, gps_max_accuracy_m: Number(v.gps_max_accuracy_m), geofence_radius_m: Number(v.geofence_radius_m), reason: v.reason }, 'Locations saved', () => loadPane({ quiet: true }));
      },
    };
    const RES = [['verified', 'Verified'], ['field', 'Field'], ['outside_allowed', 'Outside allowed'], ['exception', 'Any exception'], ['failed', 'Outside the geofence'], ['low_accuracy', 'Low accuracy'], ['permission_denied', 'Permission denied'], ['location_unavailable', 'Location unavailable'], ['unverified', 'No GPS'], ['no_location_set', 'No location configured'], ['not_required', 'Not required']];
    p.innerHTML = `<div class="hr-grid">
      <section class="hr-card"><h3 class="prod-h3">Rules in force</h3><table class="prod-table hr-kv"><tr><th scope="row">GPS on punches</th><td>${r.rules.gps_required ? 'Needed by default' : 'Optional by default'}</td></tr><tr><th scope="row">Accuracy rule</th><td>Better than ${r.rules.gps_max_accuracy_m} m</td></tr><tr><th scope="row">Default radius</th><td>${r.rules.geofence_radius_m} m</td></tr><tr><th scope="row">Default mode</th><td>${esc(MODE_L[r.rules.default_attendance_mode] || r.rules.default_attendance_mode)}</td></tr></table>
        ${r.can_manage ? btn('locs', '', 'Edit locations and accuracy', 'primary') : ''}<p class="prod-mute">${esc(r.limits)} Location is read only at check-in / check-out (no background tracking). Production needs HTTPS for browser location.</p></section>
      <section class="hr-card"><h3 class="prod-h3">Attendance modes (active employees)</h3><table class="prod-table hr-kv">${r.mode_list.map((m) => `<tr><th scope="row">${esc(MODE_L[m] || m)}</th><td class="hr-num">${r.modes[m] || 0}</td></tr>`).join('')}</table><p class="prod-mute">Set per employee (Employees › Edit). Field = location recorded, no geofence; Remote / Flexible need "allowed outside".</p></section>
      <section class="hr-card hr-span2"><h3 class="prod-h3">Approved locations</h3>${r.locations.length || r.branch_geofences.length ? table(['Name', 'Kind', 'Source', 'Latitude', 'Longitude', 'Radius'], [...r.locations.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(l.kind)}</td><td>${esc(l.source)}</td><td>${l.lat}</td><td>${l.lng}</td><td>${l.radius_m} m</td></tr>`), ...r.branch_geofences.map((l) => `<tr><td>${esc(l.name)}${l.state ? ` <small class="prod-mute">${esc(l.state)}</small>` : ''}</td><td>branch</td><td>${esc(l.source)}</td><td>${l.lat}</td><td>${l.lng}</td><td>${l.radius_m} m</td></tr>`)]) : empty('No approved locations yet: check-ins show "No location configured".')}</section></div>
      <form class="prod-bar" id="hrGpsF">${field('From', `<input type="date" name="from" value="${esc(from)}">`)}${field('To', `<input type="date" name="to" value="${esc(to)}">`)}${field('Result', `<select name="result">${opt(RES, res, 'All results')}</select>`)}<button class="btn btn-ghost btn-sm">Show</button><span class="prod-mute">${hist.length} check-in(s)</span></form>
      ${hist.length ? table(['Date', 'Employee', 'Branch', 'Mode', 'Check-in', 'Lat / lng', 'Accuracy', 'Result'], hist.slice(0, 500).map((h) => `<tr><td>${fmtDay(h.date)}</td><td>${esc(h.employee)}</td><td>${esc(h.branch || '—')}</td><td>${esc(MODE_L[h.mode] || h.mode || '—')}</td><td>${tm(h.check_in)}</td><td>${h.lat != null ? `${h.lat}, ${h.lng}` : esc(h.geo_error ? h.geo_error.replace(/_/g, ' ') : '—')}</td><td>${h.accuracy_m != null ? `±${h.accuracy_m} m` : '—'}</td><td>${stp(h.result, h.result.replace(/_/g, ' '))}${h.note ? `<br><small class="prod-mute">${esc(h.note)}</small>` : ''}${h.review_status ? ` ${stp(h.review_status)}` : ''}</td></tr>`)) : empty('No check-ins for these filters.')}`;
    p.querySelector('#hrGpsF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); st.gps = { from: fd.get('from'), to: fd.get('to'), result: fd.get('result') }; loadPane(); };
  }

  /* ---------------- travel & field visits (read only) */
  async function paneVisits(p) {
    const g = st.vis || {}; const from = g.from || addD(today(), -6); const to = g.to || addD(today(), 7);
    const r = await api(`/hr/visits?${qs({ ...scopeQ(), from, to })}`);
    const rows = r.rows.filter((v) => !g.only || v.attendance_exception);
    handlers = {};
    p.innerHTML = `<p class="prod-status prod-status-info">${esc(r.note)}</p>
      <div class="hr-chips">${Object.entries(r.by_status).map(([k, n]) => `<span class="hr-chip">${esc(String(k).replace(/_/g, ' '))} <b>${n}</b></span>`).join('')}<span class="hr-chip">Attendance mismatch <b>${r.exceptions}</b></span></div>
      <form class="prod-bar" id="hrVisF">${field('From', `<input type="date" name="from" value="${esc(from)}">`)}${field('To', `<input type="date" name="to" value="${esc(to)}">`)}<label class="prod-f hr-check"><span>Only attendance mismatches</span><input type="checkbox" name="only" value="1" ${g.only ? 'checked' : ''}></label><button class="btn btn-ghost btn-sm">Show</button><span class="prod-mute">${rows.length} visit(s)</span></form>
      ${rows.length ? table(['Date', 'Employee', 'Type', 'Purpose', 'Place', 'Status', 'Started / ended', 'Location check', 'Attendance'], rows.map((v) => `<tr><td>${fmtDay(v.date)}</td><td>${esc(v.employee)}<br><small class="prod-mute">${esc(v.department || '')}</small></td><td>${esc(v.visit_type)}</td><td><small>${esc(v.purpose)}</small></td><td>${esc(v.place || '—')}</td><td>${stp(v.status || 'scheduled')}</td><td>${tm(v.started_at)} / ${tm(v.ended_at)}</td><td><small>${esc(v.location_check)}</small></td><td>${v.attendance_exception ? pill(v.attendance_exception, 'amber') : '—'}</td></tr>`)) : empty('No visits in this range.')}`;
    p.querySelector('#hrVisF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); st.vis = { from: fd.get('from'), to: fd.get('to'), only: fd.get('only') === '1' }; loadPane(); };
  }

  /* ---------------- onboarding */
  async function showOnboarding(uid) {
    const list = await api(`/hr/onboarding?stage=all&${qs(scopeQ())}`); const o = list.rows.find((x) => String(x.user_id) === String(uid));
    if (!o) { say('This employee is not in onboarding', 'bad'); return; }
    const d = document.createElement('dialog'); d.className = 'fin-dialog hr-dialog hr-wide'; d.setAttribute('aria-label', `Onboarding ${o.name}`);
    d.innerHTML = `<form class="prod-form" method="dialog"><h3 class="prod-h3">Onboarding: ${esc(o.name)} <small class="prod-mute">${esc(o.employee_code || '')} · joins ${fmtDay(o.joining_date)}</small> ${o.completed_at ? stp('completed') : pill(`${o.percent}%`, 'blue')}</h3>
      ${steps(o.steps)}
      ${o.checklist.length ? `<h4>Checklist</h4>${o.checklist.map((c) => `<label class="prod-f hr-check"><span>${esc(c.item)}</span><input type="checkbox" name="ck" value="${esc(c.item)}" ${c.done ? 'checked' : ''} ${list.can_edit ? '' : 'disabled'}></label>`).join('')}` : '<p class="prod-mute">No checklist items configured (Settings).</p>'}
      ${o.required_documents.length ? `<p class="prod-mute">Required documents: ${o.required_documents.map(esc).join(', ')}</p>` : ''}
      <div class="prod-bar">${list.can_edit && o.checklist.length ? '<button value="save" class="btn btn-primary btn-sm prod-btn-primary">Save checklist</button>' : ''}${list.can_edit ? '<button type="button" class="btn btn-ghost btn-sm" data-x="doc">Upload document</button><button type="button" class="btn btn-ghost btn-sm" data-x="edit">Edit profile</button>' : ''}${list.can_request && o.login !== 'active' && !(o.activation_request && o.activation_request.status === 'pending') ? '<button type="button" class="btn btn-ghost btn-sm" data-x="req">Request login activation</button>' : ''}${list.can_edit && !o.completed_at ? '<button type="button" class="btn btn-ghost btn-sm" data-x="done">Mark onboarding complete</button>' : ''}<button value="cancel" class="btn btn-ghost btn-sm">Close</button></div></form>`;
    document.body.appendChild(d); d.showModal();
    d.addEventListener('close', async () => {
      if (d.returnValue === 'save') { const on = new Set([...d.querySelectorAll('input[name=ck]:checked')].map((x) => x.value)); const checklist = Object.fromEntries(o.checklist.map((c) => [c.item, on.has(c.item)])); await call('PUT', `/hr/onboarding/${uid}`, { checklist }, 'Checklist saved', () => loadPane({ quiet: true })); }
      d.remove();
    });
    const x = { doc: () => { d.close(); uploadDoc(uid, UPLOAD_CATS, () => loadPane({ quiet: true })); }, edit: () => { d.close(); empForm(uid); }, req: () => { d.close(); accountRequest({ id: uid, name: o.name }, 'activation', () => loadPane({ quiet: true })); }, done: async () => { d.close(); await call('POST', `/hr/onboarding/${uid}/complete`, {}, 'Onboarding completed', () => loadPane({ quiet: true })); } };
    d.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => x[b.dataset.x](); });
  }
  async function paneOnboarding(p) {
    const state = st.obState || 'open';
    const r = await api(`/hr/onboarding?${qs({ ...scopeQ(), stage: state })}`);
    handlers = { open: (id) => showOnboarding(id), start: async (id) => { await call('POST', `/hr/onboarding/${id}/start`, {}, 'Onboarding started', () => showOnboarding(id)); }, new: () => empForm(null) };
    p.innerHTML = `<div class="prod-bar">${field('Show', `<select id="hrObS">${opt([['open', 'In progress'], ['completed', 'Completed'], ['all', 'All']], state)}</select>`)}${r.can_edit ? btn('new', '', 'New employee', 'primary') : ''}<span class="prod-mute">Profile → documents → shift & mode → checklist → login activation (Super Admin) → completed. No permissions are given automatically.</span></div>
      ${r.rows.length ? table(['Employee', 'Department', 'Joining', 'Progress', 'Next step', 'Login', ''], r.rows.map((o) => { const next = o.steps.find((s) => !s.done); return `<tr><td>${esc(o.name)}<br><small class="prod-mute">${esc(o.employee_code || '')}</small></td><td>${esc(o.department || '—')}</td><td>${fmtDay(o.joining_date)}</td><td>${bar(o.done, o.total, o.completed_at ? 'green' : 'navy')} <small>${o.done}/${o.total}</small></td><td><small>${next ? `${esc(next.label)}: ${esc(next.detail)}` : (o.completed_at ? 'Completed' : 'Ready to complete')}</small></td><td>${stp(o.login)}${o.activation_request ? `<br><small class="prod-mute">request ${esc(o.activation_request.status)}</small>` : ''}</td><td>${o.started_at || o.completed_at ? btn('open', o.user_id, 'Open', 'primary') : btn('start', o.user_id, 'Start')}</td></tr>`; })) : empty('Nobody is joining or in onboarding (new joiners of the last 30 days and invited logins show here).')}`;
    p.querySelector('#hrObS').onchange = (e) => { st.obState = e.target.value; loadPane(); };
  }

  /* ---------------- employee exit */
  async function showExit(uid) {
    const list = await api(`/hr/exit-desk?stage=all&${qs(scopeQ())}`); const x = list.rows.find((y) => String(y.user_id) === String(uid));
    if (!x) { say('No exit for this employee', 'bad'); return; }
    const today0 = today(); const approved = x.deactivation_request && x.deactivation_request.status === 'approved';
    const d = document.createElement('dialog'); d.className = 'fin-dialog hr-dialog hr-wide'; d.setAttribute('aria-label', `Exit ${x.name}`);
    d.innerHTML = `<form class="prod-form" method="dialog"><h3 class="prod-h3">Exit: ${esc(x.name)} <small class="prod-mute">${esc(x.employee_code || '')} · last day ${fmtDay(x.last_working_day)}</small> ${stp(x.status)} ${x.completed ? stp('completed') : pill(`${x.percent}%`, 'blue')}</h3>
      ${steps(x.steps)}
      <h4>Handover and clearance</h4>
      <label class="prod-f hr-check"><span>Work handover confirmed (open items go through the existing hand-over when the login closes)</span><input type="checkbox" name="handover_confirmed" ${x.handover_confirmed ? 'checked' : ''}></label>
      <label class="prod-f hr-check"><span>Company assets returned</span><input type="checkbox" name="assets_returned" ${x.assets_returned ? 'checked' : ''}></label>
      ${x.checklist.map((c) => `<label class="prod-f hr-check"><span>${esc(c.item)}</span><input type="checkbox" name="ck" value="${esc(c.item)}" ${c.done ? 'checked' : ''}></label>`).join('')}
      ${x.required_documents.length ? `<p class="prod-mute">Exit documents needed: ${x.required_documents.map(esc).join(', ')}</p>` : ''}
      <div class="prod-bar"><button value="save" class="btn btn-primary btn-sm prod-btn-primary">Save</button><button type="button" class="btn btn-ghost btn-sm" data-x="status">Status / last day</button><button type="button" class="btn btn-ghost btn-sm" data-x="doc">Upload exit document</button>${list.can_request && x.login !== 'deactivated' && !(x.deactivation_request && ['pending', 'approved'].includes(x.deactivation_request.status)) ? '<button type="button" class="btn btn-ghost btn-sm" data-x="req">Request deactivation</button>' : ''}${x.login !== 'deactivated' && approved && x.last_working_day && x.last_working_day < today0 ? '<button type="button" class="btn btn-ghost btn-sm" data-x="deact">Deactivate login now</button>' : ''}<button value="cancel" class="btn btn-ghost btn-sm">Close</button></div></form>`;
    document.body.appendChild(d); d.showModal();
    d.addEventListener('close', async () => {
      if (d.returnValue === 'save') { const on = new Set([...d.querySelectorAll('input[name=ck]:checked')].map((y) => y.value)); const checklist = { ...Object.fromEntries(x.checklist.map((c) => [c.item, on.has(c.item)])), handover_confirmed: d.querySelector('input[name=handover_confirmed]').checked }; await call('PUT', `/hr/exit-desk/${uid}`, { checklist, assets_returned: d.querySelector('input[name=assets_returned]').checked }, 'Exit saved', () => loadPane({ quiet: true })); }
      d.remove();
    });
    const a = { status: () => { d.close(); statusForm(x); }, doc: () => { d.close(); uploadDoc(uid, [['exit', 'Exit document'], ['other', 'Other HR document']], () => loadPane({ quiet: true })); }, req: () => { d.close(); accountRequest({ id: uid, name: x.name }, 'deactivation', () => loadPane({ quiet: true })); },
      deact: async () => { d.close(); if (window.confirm(`Deactivate the login of ${x.name} now? Records and history are kept.`)) await call('POST', `/hr/employees/${uid}/deactivate`, {}, 'Login deactivated', reload); } };
    d.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => a[b.dataset.x](); });
  }
  async function paneExits(p) {
    const state = st.exState || 'open';
    const r = await api(`/hr/exit-desk?${qs({ ...scopeQ(), stage: state })}`);
    handlers = { open: (id) => showExit(id), start: async () => { const list = await api('/hr/employees?size=500&employee_status=active'); const v = await ask('Start an exit', [{ name: 'user_id', label: 'Employee', type: 'select', required: true, options: list.rows.map((e) => [e.id, `${e.name}${e.employee_code ? ` (${e.employee_code})` : ''}`]) }]); if (v) { const e = list.rows.find((y) => String(y.id) === String(v.user_id)); statusForm({ ...e, employment_status: 'resigned' }); } } };
    p.innerHTML = `<div class="prod-bar">${field('Show', `<select id="hrExS">${opt([['open', 'In progress'], ['completed', 'Completed'], ['all', 'All']], state)}</select>`)}${btn('start', '', 'Start an exit', 'primary')}<span class="prod-mute">Initiated → last working day → handover → clearance → deactivation approval → completed. Records are never deleted.</span></div>
      ${r.rows.length ? table(['Employee', 'Status', 'Last working day', 'Manager', 'Open work', 'Progress', 'Login', ''], r.rows.map((x) => { const h = x.handover; const open = h.open_enquiries + h.open_service_visits + h.open_service_tickets + h.open_tasks; return `<tr><td>${esc(x.name)}<br><small class="prod-mute">${esc(x.employee_code || '')} ${esc(x.department || '')}</small></td><td>${stp(x.status)}</td><td>${fmtDay(x.last_working_day)}</td><td>${esc(x.manager || '—')}</td><td>${open ? `${open} open` : 'None'}</td><td>${bar(x.done, x.total, x.completed ? 'green' : 'navy')} <small>${x.done}/${x.total}</small></td><td>${stp(x.login)}${x.deactivation_request ? `<br><small class="prod-mute">request ${esc(x.deactivation_request.status)}</small>` : ''}</td><td>${btn('open', x.user_id, 'Open', 'primary')}</td></tr>`; })) : empty('No exits in this list.')}`;
    p.querySelector('#hrExS').onchange = (e) => { st.exState = e.target.value; loadPane(); };
  }

  /* ---------------- documents */
  async function paneDocuments(p) {
    const cat = st.docCat || '';
    const r = await api(`/hr/documents?${qs({ ...scopeQ(), search: st.f.search, category: cat, page: st.page, size: 50 })}`);
    handlers = { up: async () => { const list = await api('/hr/employees?size=500'); const v = await ask('Upload for an employee', [{ name: 'user_id', label: 'Employee', type: 'select', required: true, options: list.rows.map((e) => [e.id, e.name]) }]); if (v) uploadDoc(v.user_id, UPLOAD_CATS.filter(([k]) => k !== 'payroll' || r.payroll_visible), () => loadPane({ quiet: true })); }, prev: () => { st.page = Math.max(1, st.page - 1); loadPane(); }, next: () => { st.page++; loadPane(); } };
    p.innerHTML = `<div class="prod-bar">${field('Type', `<select id="hrDocC">${opt(Object.entries(r.categories || {}), cat, 'All types')}</select>`)}${r.can_upload ? btn('up', '', 'Upload document', 'primary') : ''}<span class="prod-mute">${r.total} document(s) · PDF / JPG / PNG / WebP up to 10 MB · every view is audited${r.payroll_visible ? '' : ' · payroll documents hidden (no right)'}</span></div>
      ${r.rows.length ? table(['Uploaded', 'Employee', 'Type', 'File', 'Size', ''], r.rows.map((x) => `<tr><td>${fmtDay(x.uploaded_at)}</td><td>${esc(x.employee)}<br><small class="prod-mute">${esc(x.employee_code || '')} ${esc(x.department || '')}</small></td><td>${esc(x.category_label)}${x.sensitive ? ` ${pill('Restricted', 'amber')}` : ''}</td><td>${esc(x.original_name)}</td><td>${x.size ? `${Math.round(x.size / 1024)} KB` : '—'}</td><td><a class="btn btn-ghost btn-sm" href="${esc(x.url)}" target="_blank" rel="noopener">View</a></td></tr>`)) : empty('No documents match.')}
      ${r.size ? pager(r) : ''}`;
    p.querySelector('#hrDocC').onchange = (e) => { st.docCat = e.target.value; st.page = 1; loadPane(); };
  }

  /* ---------------- reports */
  async function paneReports(p) {
    const from = st.rFrom || (st.report === 'daily' ? today() : `${today().slice(0, 7)}-01`); const to = st.rTo || today();
    const q = qs({ kind: st.report, from, to, department: st.f.department, branch: st.f.branch, state: st.f.state });
    const r = await api(`/hr/reports?${q}`);
    handlers = {};
    p.innerHTML = `<form class="prod-bar" id="hrRepF">${field('Report', `<select name="kind">${opt(Object.entries(r.catalogue), st.report)}</select>`)}${field('From', `<input type="date" name="from" value="${esc(r.from)}">`)}${field('To', `<input type="date" name="to" value="${esc(r.to)}">`)}<button class="btn btn-ghost btn-sm">Show</button>
      ${r.can_export ? `<a class="btn btn-ghost btn-sm" href="/api/hr/reports/export?${q}&format=csv" download>Excel (CSV)</a><a class="btn btn-ghost btn-sm" href="/api/hr/reports/export?${q}&format=pdf" target="_blank" rel="noopener">PDF (print)</a>` : '<span class="prod-mute">Export needs the Export HR reports right.</span>'}<span class="prod-mute">${r.rows.length} row(s)</span></form>
      ${r.rows.length ? table(r.columns.map(esc), r.rows.slice(0, 500).map((row) => `<tr>${row.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`)) : empty('No rows for these filters.')}${r.rows.length > 500 ? '<p class="prod-mute">First 500 rows shown; the export has all rows.</p>' : ''}`;
    p.querySelector('#hrRepF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.target); const k = fd.get('kind'); if (k !== st.report) { st.report = k; st.rFrom = ''; st.rTo = ''; } else { st.rFrom = fd.get('from'); st.rTo = fd.get('to'); } loadPane(); };
    p.querySelector('select[name=kind]').onchange = () => p.querySelector('#hrRepF').requestSubmit();
  }

  /* ---------------- notifications */
  async function paneNotifications(p) {
    const grp = st.nGroup || 'all';
    const r = await api(`/hr/notifications?${qs({ group: grp })}`);
    const rows = r.rows.filter((n) => grp === 'all' || n.group === grp);
    handlers = { read: async (id) => { await call('POST', '/hr/notifications/read', { ids: [Number(id)] }, null, () => loadPane({ quiet: true })); }, all: async () => { await call('POST', '/hr/notifications/read', { ids: rows.filter((n) => !n.read).map((n) => n.id) }, 'Marked as read', () => loadPane({ quiet: true })); } };
    p.innerHTML = `<div class="hr-sub" role="tablist">${r.groups.map((g) => `<button type="button" role="tab" class="hr-sub-b${grp === g ? ' on' : ''}" aria-selected="${grp === g}" data-g="${g}">${esc(g[0].toUpperCase() + g.slice(1))}</button>`).join('')}</div>
      <div class="prod-bar"><span class="prod-mute">${r.unread} unread · in-CRM notices only (no e-mail / WhatsApp / SMS is sent from here)</span>${rows.some((n) => !n.read) ? btn('all', '', 'Mark all as read') : ''}</div>
      ${rows.length ? `<ul class="svm-list hr-notes">${rows.map((n) => `<li class="${n.read ? '' : 'hr-unread'}"><b>${esc(n.title)}</b> ${pill(n.group, 'slate')}<br><small>${esc(n.message || '')}</small> <small class="prod-mute">· ${fmtDay(n.sent_at)}</small> ${n.read ? '' : btn('read', n.id, 'Mark read')}</li>`).join('')}</ul>` : empty('No notifications.')}`;
    p.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { st.nGroup = b.dataset.g; loadPane(); }; });
  }

  /* ---------------- settings (operational HR settings; every change needs a reason and is audited) */
  async function paneSettings(p) {
    const r = await api('/hr/settings');
    const R = Object.entries(r.rights_catalogue);
    const list = (x) => String(x || '').split(/[,\n]/).map((y) => y.trim()).filter(Boolean);
    const save = (body, msg) => call('PUT', '/hr/settings', body, msg || 'Settings saved', () => loadPane({ quiet: true }));
    const catOpts = Object.entries(r.document_categories || {});
    handlers = {
      gen: async () => {
        const v = await ask('Attendance and employee settings', [{ name: 'employee_id_prefix', label: 'Employee ID prefix', value: r.employee_id_prefix }, { name: 'employee_id_digits', label: 'Employee ID digits', type: 'number', value: r.employee_id_digits }, { name: 'default_shift_id', label: 'Default shift', type: 'select', options: r.shifts.map((s) => [s.id, `${s.name} ${s.start}–${s.end}`]), blank: 'None', value: r.default_shift_id }, { name: 'default_weekly_off', label: 'Default weekly off (0=Sun … 6=Sat)', value: r.default_weekly_off.join(',') },
          { name: 'absent_marking', label: 'Mark absent', type: 'select', options: [['shift_end', 'After the shift ends with no check-in (recommended)'], ['cutoff', 'After a fixed time (below) for people without a shift']], value: r.absent_marking }, { name: 'attendance_cutoff', label: 'Fixed time (only used without a shift or in fixed-time mode)', type: 'time', value: r.attendance_cutoff },
          { name: 'early_grace_minutes', label: 'Early-departure grace (minutes)', type: 'number', value: r.early_grace_minutes }, { name: 'half_day_minutes', label: 'Half day below (minutes worked)', type: 'number', value: r.half_day_minutes }, { name: 'late_repeat_count', label: 'Tell the manager after this many lates in 30 days', type: 'number', value: r.late_repeat_count }, { name: 'correction_window_days', label: 'Corrections accepted for the last (days)', type: 'number', value: r.correction_window_days },
          { name: 'gps_required', label: 'GPS needed on punches by default', type: 'checkbox', value: r.gps_required }, { name: 'default_attendance_mode', label: 'Default attendance mode', type: 'select', options: (r.attendance_modes || []).map((m) => [m, MODE_L[m] || m]), value: r.default_attendance_mode },
          { name: 'departments', label: 'Departments (comma separated)', type: 'textarea', rows: 2, value: r.departments.join(', ') }, { name: 'designations', label: 'Designations (comma separated)', type: 'textarea', rows: 2, value: r.designations.join(', ') }, { name: 'employment_types', label: 'Employment types (comma separated)', value: r.employment_types.join(', ') }, REASON]);
        if (!v) return;
        await save({ ...v, employee_id_digits: Number(v.employee_id_digits), early_grace_minutes: Number(v.early_grace_minutes), half_day_minutes: Number(v.half_day_minutes), late_repeat_count: Number(v.late_repeat_count), correction_window_days: Number(v.correction_window_days), default_shift_id: v.default_shift_id || null, departments: list(v.departments), designations: list(v.designations), employment_types: list(v.employment_types) });
      },
      leave: async () => {
        const v = await ask('Leave policy', [{ name: 'leave_types', label: 'Leave types: one per line as CODE | Name | annual days | paid (yes/no) | document needed (yes/no) | active (yes/no)', type: 'textarea', rows: 7, max: 3000, value: r.leave_types.map((t) => [t.code, t.name, t.annual, t.paid ? 'yes' : 'no', t.doc_required ? 'yes' : 'no', t.active ? 'yes' : 'no'].join(' | ')).join('\n') }, { name: 'leave_year_start_month', label: 'Leave year starts in month (1–12)', type: 'number', value: r.leave_year_start_month }, { name: 'leave_manager_step', label: 'Reporting manager approves first', type: 'checkbox', value: r.leave_manager_step }, { name: 'leave_hr_verify_step', label: 'HR verifies before the final approval', type: 'checkbox', value: r.leave_hr_verify_step }, REASON],
          'Entitlements are the company\'s decision: enter the approved numbers. Past balances are not recalculated silently.');
        if (!v) return; const yes = (x) => /^y/i.test(String(x || '').trim());
        const types = v.leave_types.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((a) => a[0]).map((a) => ({ code: a[0], name: a[1], annual: Number(a[2] || 0), paid: a[3] === undefined ? true : yes(a[3]), doc_required: yes(a[4]), active: a[5] === undefined ? true : yes(a[5]) }));
        await save({ leave_types: types, leave_year_start_month: Number(v.leave_year_start_month), leave_manager_step: v.leave_manager_step, leave_hr_verify_step: v.leave_hr_verify_step, reason: v.reason }, 'Leave policy saved');
      },
      lifecycle: async () => {
        const v = await ask('Onboarding and exit requirements', [{ name: 'onboarding_documents', label: 'Documents needed to finish onboarding', type: 'select', multiple: true, options: catOpts, value: '' }, { name: 'onboarding_checklist', label: 'Onboarding checklist (one item per line)', type: 'textarea', rows: 4, max: 2000, value: r.onboarding_checklist.join('\n') },
          { name: 'exit_documents', label: 'Documents needed to finish an exit', type: 'select', multiple: true, options: catOpts, value: '' }, { name: 'exit_checklist', label: 'Exit clearance checklist (one item per line)', type: 'textarea', rows: 4, max: 2000, value: r.exit_checklist.join('\n') }, REASON],
          `Now: onboarding documents ${esc(r.onboarding_documents.join(', ') || 'none')}; exit documents ${esc(r.exit_documents.join(', ') || 'none')}. Leave a list empty to keep it unchanged.`);
        if (!v) return;
        await save({ ...(v.onboarding_documents.length ? { onboarding_documents: v.onboarding_documents } : {}), ...(v.exit_documents.length ? { exit_documents: v.exit_documents } : {}), onboarding_checklist: list(v.onboarding_checklist.replace(/,/g, ' ')), exit_checklist: list(v.exit_checklist.replace(/,/g, ' ')), reason: v.reason }, 'Requirements saved');
      },
      notices: async () => {
        const v = await ask('HR notifications', [{ name: 'notify_missing_punch', label: 'Tell the employee about a missing check-out', type: 'checkbox', value: r.notify_missing_punch }, { name: 'notify_gps_exceptions', label: 'Tell HR about yesterday\'s GPS exceptions', type: 'checkbox', value: r.notify_gps_exceptions }, { name: 'holiday_notice_days', label: 'Holiday reminder (days before; 0 = off)', type: 'number', value: r.holiday_notice_days }, { name: 'joining_notice_days', label: 'Joining reminder to HR (days before; 0 = off)', type: 'number', value: r.joining_notice_days }, REASON], 'In-CRM notices only; each notice is sent once.');
        if (v) await save({ ...v, holiday_notice_days: Number(v.holiday_notice_days), joining_notice_days: Number(v.joining_notice_days) }, 'Notification settings saved');
      },
      rights: async (id) => {
        const u = r.people.find((x) => String(x.id) === String(id));
        const v = await ask(`HR rights: ${u.name}`, [{ name: 'preset', label: 'Preset', type: 'select', options: [['', 'Custom (tick below)'], ['hr_manager', 'HR Manager'], ['hr_executive', 'HR Executive'], ['attendance_admin', 'Attendance Administrator'], ['leave_admin', 'Leave Administrator'], ['hr_document_admin', 'HR Document Administrator'], ['default', 'Role default'], ['none', 'No HR rights']], value: '' }, { name: 'rights', label: 'Rights', type: 'select', multiple: true, options: R, value: '' }, { name: 'states', label: 'State scope (comma separated; blank = all)', value: u.scope ? (u.scope.states || []).join(', ') : '' }, { name: 'branches', label: 'Branch scope (comma separated; blank = all)', value: u.scope ? (u.scope.branches || []).join(', ') : '' }, { name: 'departments', label: 'Department scope (comma separated; blank = all)', value: u.scope ? (u.scope.departments || []).join(', ') : '' }, { name: 'reason', label: 'Audit reason', type: 'textarea', required: true }, { name: 'confirmed', label: 'I confirm this HR access change', type: 'checkbox' }], `Now: ${u.rights.map((k) => esc(r.rights_catalogue[k])).join(', ') || 'none'}`);
        if (!v) return;
        const rights = v.preset === 'default' ? null : v.preset === 'none' ? [] : v.preset ? v.preset : v.rights;
        await save({ rights: { [u.id]: rights }, scopes: { [u.id]: list(v.states).length || list(v.branches).length || list(v.departments).length ? { states: list(v.states), branches: list(v.branches), departments: list(v.departments) } : null }, reason: v.reason, confirmed: v.confirmed }, 'HR rights saved');
      },
      grant: async () => {
        const users = await api('/hr/employees?size=500').catch(() => ({ rows: [] }));
        const v = await ask('Give HR rights to a person', [{ name: 'user_id', label: 'Person', type: 'select', required: true, options: users.rows.filter((x) => x.login === 'active').map((x) => [x.id, `${x.name} (${x.tier})`]) }, { name: 'preset', label: 'Preset', type: 'select', options: [['hr_manager', 'HR Manager'], ['hr_executive', 'HR Executive'], ['attendance_admin', 'Attendance Administrator'], ['leave_admin', 'Leave Administrator'], ['hr_document_admin', 'HR Document Administrator']], value: 'hr_executive' }, { name: 'reason', label: 'Audit reason', type: 'textarea', required: true }, { name: 'confirmed', label: 'I confirm this HR access change', type: 'checkbox' }]);
        if (v) await save({ rights: { [v.user_id]: v.preset }, scopes: { [v.user_id]: null }, reason: v.reason, confirmed: v.confirmed }, 'HR rights given');
      },
    };
    const yn = (b) => (b ? 'Yes' : 'No');
    p.innerHTML = `<div class="hr-grid"><section class="hr-card"><h3 class="prod-h3">Your HR rights</h3><ul class="svm-list">${r.my_rights.map((k) => `<li>${esc(r.rights_catalogue[k])}</li>`).join('') || '<li>None</li>'}</ul><p class="prod-mute">Scope: ${esc(r.my_scope ? [...(r.my_scope.states || []), ...(r.my_scope.branches || []), ...(r.my_scope.departments || [])].join(', ') : 'all')}. HR rights, CRM permissions and login activation are set by the Super Admin.</p></section>
      <section class="hr-card"><h3 class="prod-h3">Attendance rules in force</h3><ul class="svm-list"><li>Employee ID: <b>${esc(r.employee_id_prefix)}${'0'.repeat(Math.max(0, r.employee_id_digits - 1))}1</b></li><li>Absent: <b>${r.absent_marking === 'cutoff' ? `after ${esc(r.attendance_cutoff)}` : 'after the shift ends with no check-in'}</b>${r.absent_marking === 'cutoff' ? '' : ` (people without a shift: after ${esc(r.attendance_cutoff)})`}</li><li>Half day below <b>${r.half_day_minutes}</b> min; early grace <b>${r.early_grace_minutes}</b> min</li><li>Default weekly off: <b>${r.default_weekly_off.map((x) => DOW[x]).join(', ') || 'none'}</b></li><li>Default mode <b>${esc(MODE_L[r.default_attendance_mode] || r.default_attendance_mode)}</b>; GPS <b>${r.gps_required ? 'needed' : 'optional'}</b>; accuracy ≤ <b>${r.gps_max_accuracy_m} m</b>; ${r.work_locations.length} HR location(s)</li><li>Corrections for the last <b>${r.correction_window_days}</b> days</li></ul>
        ${r.can_edit ? btn('gen', '', 'Attendance & employee settings') : ''}</section>
      <section class="hr-card"><h3 class="prod-h3">Leave</h3><p>${r.leave_manager_step ? 'Reporting manager, then ' : ''}${r.leave_hr_verify_step ? 'HR verification, then ' : ''}HR approval. Nobody approves their own leave.</p>${table(['Code', 'Name', 'Annual', 'Paid', 'Document', 'Active'], r.leave_types.map((t) => `<tr><td>${esc(t.code)}</td><td>${esc(t.name)}</td><td>${t.annual}</td><td>${yn(t.paid)}</td><td>${t.doc_required ? 'Needed' : '—'}</td><td>${yn(t.active)}</td></tr>`))}${r.can_edit ? btn('leave', '', 'Leave policy') : ''}</section>
      <section class="hr-card"><h3 class="prod-h3">Onboarding, exit and notices</h3><ul class="svm-list"><li>Onboarding documents: <b>${esc(r.onboarding_documents.join(', ') || 'none')}</b>; checklist ${r.onboarding_checklist.length} item(s)</li><li>Exit documents: <b>${esc(r.exit_documents.join(', ') || 'none')}</b>; checklist ${r.exit_checklist.length} item(s)</li><li>Deactivation needs Super Admin approval: <b>${yn(r.deactivation_needs_approval)}</b>; automatic after the last working day: <b>${yn(r.auto_deactivate_after_lwd)}</b> <small class="prod-mute">(set by the Super Admin)</small></li><li>Missing-punch notice <b>${yn(r.notify_missing_punch)}</b>; GPS exception notice <b>${yn(r.notify_gps_exceptions)}</b>; holiday reminder <b>${r.holiday_notice_days}</b> d; joining reminder <b>${r.joining_notice_days}</b> d</li></ul>
        ${r.can_edit ? `${btn('lifecycle', '', 'Onboarding & exit requirements')}${btn('notices', '', 'Notifications')}` : ''}</section></div>
      ${r.is_super_admin ? `<h3 class="prod-h3">HR rights per person ${btn('grant', '', 'Give HR rights')}</h3>${table(['Person', 'Role', 'Rights', 'Scope', ''], r.people.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.tier)}</td><td><small>${u.rights.map((k) => esc(r.rights_catalogue[k])).join(', ') || '—'}</small>${u.custom ? ` ${pill('Custom', 'blue')}` : ''}</td><td>${esc(u.scope ? [...(u.scope.states || []), ...(u.scope.branches || [])].join(', ') || 'All' : 'All')}</td><td>${u.tier === 'super_admin' ? '' : btn('rights', u.id, 'Edit')}</td></tr>`))}` : ''}`;
  }

  /* =================================================================== My leave & attendance (every employee) */
  async function openMine() {
    const r = root('view-myhr', 'myhrRoot', 'hr-root'); if (!r) return;
    r.innerHTML = '<div class="prod-empty">Loading…</div>';
    let d; try { d = await api('/hr/me'); } catch (e) { r.innerHTML = `<div class="prod-status prod-status-error" role="alert">${esc(errText(e))}</div>`; return; }
    const h = {
      apply: async () => { const v = await ask('Apply for leave', [{ name: 'leave_code', label: 'Leave type', type: 'select', required: true, options: d.leave_types.map((t) => [t.code, `${t.name}${t.doc_required ? ' (document needed)' : ''}`]) }, { name: 'start_date', label: 'From', type: 'date', required: true, value: today() }, { name: 'end_date', label: 'To', type: 'date' }, { name: 'half_day', label: 'Half day (one date only)', type: 'checkbox' }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }, ...(d.leave_types.some((t) => t.doc_required) ? [{ name: 'document_ok', label: 'I will upload the supporting document', type: 'checkbox' }] : [])], 'Weekly offs and holidays are not counted.', 'Apply'); if (v) await call('POST', '/hr/leave', v, 'Leave request sent', openMine); },
      cancel: async (id) => { if (window.confirm('Withdraw this leave request?')) await call('POST', `/hr/leave/${id}/cancel`, {}, 'Withdrawn', openMine); },
      corr: async (date) => { const v = await ask('Request an attendance correction', [{ name: 'work_date', label: 'Date', type: 'date', required: true, value: date || today() }, { name: 'kind', label: 'What is wrong', type: 'select', required: true, options: Object.entries(d.kinds) }, { name: 'requested_check_in', label: 'Correct check-in (HH:MM)', type: 'time' }, { name: 'requested_check_out', label: 'Correct check-out (HH:MM)', type: 'time' }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }], 'HR reviews it; your original punch is kept.', 'Send'); if (v) await call('POST', '/hr/corrections', v, 'Correction sent to HR', openMine); },
      reply: async (id) => { const v = await ask('Reply to HR', [{ name: 'reply', label: 'Your reply', type: 'textarea', required: true }]); if (v) await call('POST', `/hr/corrections/${id}/reply`, v, 'Reply sent', openMine); },
      doc: () => uploadDoc(d.profile.id, [['leave', 'Leave document'], ['correction', 'Correction attachment']], openMine),
      team: async (id) => { const l = d.team.leave.find((x) => String(x.id) === String(id)); const v = await ask(`Leave: ${l.employee}`, [{ name: 'decision', label: 'Decision', type: 'select', required: true, options: [['approve', 'Approve'], ['reject', 'Reject']] }, { name: 'note', label: 'Comment (required to reject)', type: 'textarea' }], `${esc(l.leave_name)} · ${fmtDay(l.start_date)}${l.end_date !== l.start_date ? ` to ${fmtDay(l.end_date)}` : ''} · ${l.days_count} day(s)<br>${esc(l.reason)}`); if (v) await call('POST', `/hr/leave/${id}/decision`, { ...v, step: 'manager' }, 'Decision recorded', openMine); },
      hr: () => goView('hrpanel'), back: () => goView('attendance'),
    };
    const pr = d.profile;
    r.innerHTML = `<header class="prod-head"><div><h1>My leave &amp; attendance</h1><p class="prod-sub">${esc(pr.name)}${pr.employee_code ? ` · ${esc(pr.employee_code)}` : ''}${pr.work && pr.work.shift ? ` · shift ${esc(pr.work.shift)}` : ''}${pr.manager ? ` · reports to ${esc(pr.manager)}` : ''}</p></div>
        <div class="prod-bar">${btn('apply', '', 'Apply for leave', 'primary')}${btn('corr', '', 'Request a correction')}${btn('doc', '', 'Upload a document')}${d.is_hr ? btn('hr', '', 'HR panel') : ''}${btn('back', '', 'Back to Attendance')}</div></header>
      <section class="card prod-pane"><h3 class="prod-h3">Leave balance ${d.leave.year}</h3>${balTable(d.leave)}</section>
      ${d.team ? `<section class="card prod-pane"><h3 class="prod-h3">My team (${d.team.members.length})</h3>
        ${d.team.leave.filter((l) => l.can_manager).length ? table(['Employee', 'Type', 'Dates', 'Days', 'Reason', ''], d.team.leave.filter((l) => l.can_manager).map((l) => `<tr><td>${esc(l.employee)}</td><td>${esc(l.leave_name)}</td><td>${fmtDay(l.start_date)}${l.end_date !== l.start_date ? ` – ${fmtDay(l.end_date)}` : ''}</td><td>${l.days_count}</td><td><small>${esc(l.reason)}</small></td><td>${btn('team', l.id, 'Decide', 'primary')}</td></tr>`)) : '<p class="prod-mute">No team leave waiting for you.</p>'}
        ${d.team.today.length ? `<h4>Today</h4>${table(['Employee', 'Check-in', 'Check-out', 'Status'], d.team.today.map((x) => `<tr><td>${esc(x.employee)}</td><td>${tm(x.check_in)}</td><td>${tm(x.check_out)}</td><td>${stp(x.status)}${x.late ? ` ${pill('Late', 'amber')}` : ''}</td></tr>`))}` : ''}</section>` : ''}
      <section class="card prod-pane"><h3 class="prod-h3">My leave requests</h3>${d.leave_requests.length ? table(['Applied', 'Type', 'Dates', 'Days', 'Stage', 'Comment', ''], d.leave_requests.map((l) => `<tr><td>${fmtDay(l.applied_at)}</td><td>${esc(l.leave_name)}</td><td>${fmtDay(l.start_date)}${l.end_date !== l.start_date ? ` – ${fmtDay(l.end_date)}` : ''}</td><td>${l.days_count}</td><td>${stp(l.stage)}</td><td><small>${esc(l.decision_notes || l.manager_note || '')}</small></td><td>${l.status === 'pending' ? btn('cancel', l.id, 'Withdraw') : ''}</td></tr>`)) : '<p class="prod-mute">No leave requests.</p>'}</section>
      <section class="card prod-pane"><h3 class="prod-h3">My attendance (last 14 days)</h3>${table([...ATT_HEAD(false), ''], d.attendance.filter((x) => x.status !== 'upcoming').map((x) => attRow(x, false).replace(/<\/tr>$/, `<td>${['missing_punch', 'absent', 'half_day'].includes(x.status) || x.late || (x.location && x.location.status === 'failed') ? btn('corr', x.date, 'Correct') : ''}</td></tr>`)))}</section>
      <section class="card prod-pane"><h3 class="prod-h3">My correction requests</h3>${d.corrections.length ? table(['Requested', 'Date', 'Type', 'Requested times', 'Status', 'HR note', ''], d.corrections.map((c) => `<tr><td>${fmtDay(c.created_at)}</td><td>${fmtDay(c.work_date)}</td><td>${esc(c.kind_label)}</td><td>${tm(c.corrected_check_in)}–${tm(c.corrected_check_out)}</td><td>${stp(c.status)}</td><td><small>${esc(c.info_note || c.decision_note || '')}</small></td><td>${c.status === 'info_requested' ? btn('reply', c.id, 'Reply', 'primary') : ''}</td></tr>`)) : '<p class="prod-mute">No correction requests.</p>'}</section>
      <div class="svm-grid"><section class="card prod-pane"><h3 class="prod-h3">Holidays</h3>${d.holidays.length ? `<ul class="svm-list">${d.holidays.map((x) => `<li>${fmtDay(x.holiday_date)} · ${esc(x.name)}</li>`).join('')}</ul>` : '<p class="prod-mute">No holidays listed.</p>'}</section>
      <section class="card prod-pane"><h3 class="prod-h3">My documents</h3>${docList(d.documents)}</section></div>`;
    r.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => h[b.dataset.act](b.dataset.id); });
  }

  /* =================================================================== wiring */
  function goView(v) { const b = document.querySelector(`.nav-item[data-view="${v}"]`); if (b) b.click(); }
  function openPanel() { if (typeof currentUser === 'undefined' || !currentUser) return; const r = root('view-hrpanel', 'hrRoot', 'hr-root'); if (!r) return; shell(r); refresh(); }
  // Sidebar entry point: open the HR panel at a section (sh-nav-ui.js 'hrpanel>section' items).
  function open(section) {
    const key = ALIAS[section] || section;
    if (key && TABS.some((t) => t[0] === key)) { if (key !== st.tab) { st.page = 1; st.attPage = 1; if (!['attendance', 'leave', 'exceptions'].includes(key)) st.f.status = ''; } st.tab = key; }
    if (ALIAS[section]) st.sub[key] = section === 'corrections' ? 'corrections' : section;
    const v = document.getElementById('view-hrpanel');
    if (v && !v.classList.contains('active')) { goView('hrpanel'); return; } // the view watcher loads the section
    if (!st.dash) { openPanel(); return; }
    renderHead(); renderTabs(); loadPane(); window.scrollTo(0, 0);
    if (typeof window.shdNavSync === 'function') window.shdNavSync();
  }
  function addAttendanceButton() {
    const top = document.querySelector('#view-attendance .topbar'); if (!top || document.getElementById('hrMyBtn')) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'hrMyBtn'; b.className = 'btn btn-ghost btn-sm'; b.textContent = 'My leave & corrections';
    b.title = 'Leave balance, apply for leave, request an attendance correction'; b.onclick = () => goView('myhr');
    const slot = top.lastElementChild; if (slot && slot !== top.firstElementChild) slot.prepend(b); else top.appendChild(b);
  }
  function watch(viewId, fn, key) {
    const v = document.getElementById(viewId); if (!v || v.dataset[key]) return; v.dataset[key] = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) fn(); was = now; }).observe(v, { attributes: true, attributeFilter: ['class'] });
    if (was) fn();
  }
  function init() { watch('view-hrpanel', openPanel, 'hrWatch'); watch('view-myhr', openMine, 'hrWatch'); addAttendanceButton(); }
  window.hrOpen = openPanel; window.myHrOpen = openMine; window.hrPanelOpen = open; window.hrPanelCurrent = () => st.tab;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
