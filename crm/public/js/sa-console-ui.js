/* Super Admin Control Centre (owner's redesign brief, 10 Dec 2026). Replaces the old Super Admin interface (the
 * grouped sidebar of sh-nav-ui.js and the Setup page's own left menu) with:
 *   1. a permanent, company-wide sidebar: Overview, Panel Control, Employees & Roles, Approval Matrix, Notifications,
 *      Integrations, Audit Logs, System Settings (+ a folded "Work screens" list so no business screen is lost);
 *   2. Panel Control: a searchable selector of the 18 registered CRM panels (services/admin-control-centre.js) and, for
 *      the chosen panel, its own administration sidebar. Inside Sales (2.7) has 12 working pages; the other panels show
 *      their real status, feature access and the existing settings that already belong to them - never a fake page.
 *
 * Data: GET /api/sa-console/* (read-only, Super Admin only). Every save uses the CRM's existing endpoint for that rule,
 * so the Control Centre governs the real panel. Each save made while the Control Centre is open asks for a reason; the
 * reason and the source travel as X-Change-Reason / X-Change-Source and are written into the audit log by the server
 * (services/change-context.js). Older working editors (users, role rights, discounts, setup sections) are shown inside
 * the Control Centre by moving their existing DOM into the page, so their code and server rules are unchanged.
 * Loaded after app.js and sh-nav-ui.js. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => (n == null ? '—' : (Number(n) || 0).toLocaleString('en-IN'));
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const isSA = () => { const u = me(); return !!u && u.tier === 'super_admin'; };
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  const istToday = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const daysAgo = (n) => new Date(Date.now() + 19800000 - n * 86400000).toISOString().slice(0, 10);
  const ACT = { V: 'View', C: 'Create', E: 'Edit', A: 'Approve', X: 'Export', R: 'Reassign', D: 'Delete' };
  const tierLabel = (t) => ({ super_admin: 'Super Admin', state_head: 'State Head', branch_head: 'Branch Head', sales_manager: 'Sales Manager', sales_head: 'Sales Head', sales_director: 'Sales Director', inside_sales: 'Inside Sales', crm_admin: 'CRM / IT Admin' }[t] || String(t || '').replace(/_/g, ' '));

  const P = {
    overview: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    panels: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    employees: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    approvals: '<path d="M9 12l2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="3"/>',
    notifications: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    integrations: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    audit: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M1 12h3M20 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12"/>',
    work: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', chevron: '<path d="m6 9 6 6 6-6"/>',
    collapse: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  };
  const svg = (k, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[k] || ''}</svg>`;

  // Plain-English names for the reason codes stored in assignment_history.
  const ASSIGN_REASON = { sla_breach: 'Moved: first contact overdue', initial_assign: 'First assignment', manual_reassign: 'Reassigned by a manager' };
  const COMMON = [
    ['overview', 'Overview', 'Company-wide picture: people, panels, decisions waiting, alerts and integration health.'],
    ['panels', 'Panel Control', 'Choose one of the 18 CRM panels to administer it.'],
    ['employees', 'Employees & Roles', 'Employee accounts, roles, what each role may do and feature access by panel.'],
    ['approvals', 'Approval Matrix', 'Who approves what, up to which limit, and who it escalates to.'],
    ['notifications', 'Notifications', 'Company-wide staff notifications and customer reminders. Panel alerts live in each panel.'],
    ['integrations', 'Integrations', 'Outside connections, whether they are set up, and recent failures. Secrets are never shown.'],
    ['audit', 'Audit Logs', 'Who changed what, the previous and new value, the reason and when.'],
    ['settings', 'System Settings', 'Company-wide settings only. Settings that belong to one panel are in that panel.'],
  ];
  // The business screens the Super Admin also works in (the old menu's work items). Folded by default.
  const WORK = [
    ['admintower>queue', 'Decisions waiting (approvals)'], ['admintower', 'Business dashboard'], ['enquiries', 'Enquiries'], ['customers', 'Customers'],
    ['dailytracker', 'Calls & follow-ups'], ['quotations', 'Quotations'], ['orders', 'Orders'], ['accounts', 'Payments'], ['customerpos', 'Customer POs'],
    ['pipeline', 'Pipeline'], ['salessheet', 'Sales report'], ['reports', 'Reports'], ['expenses', 'Expense claims'], ['expadvances', 'Expense advances'],
    ['attendance', 'Attendance (all staff)'], ['rewards', 'Targets'], ['incpay', 'Incentive payouts'],
  ];
  // Existing working editors that belong to one panel (old Setup sections). Shown on that panel's "Existing settings" page.
  const OPS_NOTE = 'Shared page: production, purchase, Sales Manager, marketing and dealer rules';
  const PANEL_LEGACY = {
    '2-5': [['setup-panel-opsrules', 'Operations rules', OPS_NOTE]],
    '2-6': [['setup-panel-salesrules', 'Call rules, lost reasons, call outcomes, quotation follow-up', ''], ['setup-panel-leadscore', 'Lead scoring', ''], ['setup-panel-incentives', 'Incentives & point values', '']],
    '2-8': [['setup-panel-servicesla', 'Service complaint response time & routing', '']],
    '2-14': [['setup-panel-discounts', 'Payment follow-up rules, verified-advance gate, production clearance switch, payment-term templates', 'Shared page: also holds discount limits']],
    '2-12': [['setup-panel-opsrules', 'Operations rules', OPS_NOTE]], '2-13': [['setup-panel-opsrules', 'Operations rules', OPS_NOTE]],
    '2-16': [['setup-panel-opsrules', 'Operations rules', OPS_NOTE]], '2-18': [['setup-panel-opsrules', 'Operations rules', OPS_NOTE]],
  };
  const SETTINGS_TABS = [
    ['setup-panel-branches', 'Company & branches'], ['setup-panel-letterhead', 'Quotation & PI format'], ['setup-panel-custmsg', 'Customer messages'],
    ['setup-panel-security', 'Security & sign-in'], ['setup-panel-data', 'Data & backups'], ['setup-panel-attachments', 'E-mail attachment rules'],
    ['setup-panel-geofence', 'Attendance geofence'], ['dropdowns', 'Dropdown lists'], ['healthreport', 'Daily IT report'], ['resources', 'Company & product resources'],
  ];

  let st = { section: 'overview', panel: '2-7', ps: 'dashboard', tab: {}, isFilters: { from: istToday(), to: istToday() } };
  try { const s = JSON.parse(sessionStorage.getItem('tp.sac') || 'null'); if (s && typeof s === 'object') st = { ...st, ...s, tab: s.tab || {} }; } catch (_) { /* per tab only */ }
  const saveState = () => { try { sessionStorage.setItem('tp.sac', JSON.stringify(st)); } catch (_) { /* ignore */ } };
  let registry = null;
  const cache = {};

  /* ------------------------------------------------------------------ reason capture (wraps the app's api()) */
  const REASON_PATHS = ['/design-requests/settings', '/sales-handover/settings', '/settings/', '/auth/users', '/admin/', '/notifications/settings', '/enquiry-desk/daily-summary', '/finance/approval', '/dealer-admin/', '/hr/settings', '/export/backup', '/team-admin/'];
  const REASON_EXEMPT = ['/settings/export-log', '/admin/audit-logs'];
  const consoleOpen = () => !!$('view-saconsole') && $('view-saconsole').classList.contains('active');
  function askReason(what) {
    return new Promise((resolve) => {
      const o = document.createElement('div'); o.className = 'scc-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-labelledby', 'sacReasonTitle');
      o.innerHTML = `<form class="scc-dialog" id="sacReasonForm"><h2 id="sacReasonTitle">Why are you making this change?</h2>
        <p class="scc-muted">${esc(what || 'This change')} is recorded in the audit log with your name, the previous and new value, and this reason.</p>
        <label class="scc-field"><span>Reason</span><textarea id="sacReasonText" rows="3" minlength="5" maxlength="500" required placeholder="For example: new Sales Engineer joined Mysuru branch"></textarea></label>
        <p class="scc-error" id="sacReasonErr" hidden></p>
        <div class="scc-actions"><button type="button" class="btn btn-ghost" id="sacReasonCancel">Cancel</button><button type="submit" class="btn btn-primary">Save change</button></div></form>`;
      document.body.appendChild(o);
      const done = (v) => { o.remove(); resolve(v); };
      $('sacReasonText').focus();
      $('sacReasonCancel').onclick = () => done(null);
      o.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      $('sacReasonForm').onsubmit = (e) => { e.preventDefault(); const v = $('sacReasonText').value.trim(); if (v.length < 5) { const er = $('sacReasonErr'); er.textContent = 'Write at least 5 characters.'; er.hidden = false; return; } done(v); };
    });
  }
  const reasonHeaders = (reason) => ({ 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent(reason) });
  // A reason covers the requests of one action only: any new click or form submit ends it.
  let pendingReason = null; let recentReason = null; let lastGesture = 0;
  ['click', 'submit'].forEach((t) => document.addEventListener(t, () => { lastGesture = Date.now(); }, true));
  function wrapApi() {
    if (typeof window.api !== 'function' || window.api.__sac) return;
    const orig = window.api;
    const wrapped = async function (path, opts = {}) {
      const method = String(opts.method || 'GET').toUpperCase();
      const needs = method !== 'GET' && consoleOpen() && REASON_PATHS.some((p) => String(path).startsWith(p)) && !REASON_EXEMPT.some((p) => String(path).startsWith(p));
      if (needs && !(opts.headers && opts.headers['X-Change-Reason'])) {
        // One Save can send several requests (e.g. sources + response times): one reason covers them all.
        let reason = recentReason && lastGesture <= recentReason.at && Date.now() - recentReason.at < 10000 ? recentReason.text : null;
        // Editors that already ask for an audit reason (permission matrix, feature access) send it in the body: use it.
        if (!reason) {
          let b = opts.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = null; } }
          const own = b && typeof b === 'object' && typeof b.reason === 'string' ? b.reason.trim() : '';
          if (own.length >= 5) reason = own.slice(0, 500);
        }
        if (!reason) {
          if (!pendingReason) pendingReason = askReason('This change').finally(() => { setTimeout(() => { pendingReason = null; }, 0); });
          reason = await pendingReason;
          if (reason) recentReason = { text: reason, at: Date.now() };
        }
        if (!reason) throw new Error('Not saved: a reason is needed for every change made in the Control Centre.');
        opts = { ...opts, headers: { ...(opts.headers || {}), ...reasonHeaders(reason) } };
      }
      return orig(path, opts);
    };
    wrapped.__sac = true; window.api = wrapped;
  }
  // A save from one of the Control Centre's own forms: asks for the reason (named after the change) and sends it.
  async function save(path, method, body, what) {
    const reason = await askReason(what);
    if (!reason) { flash('Not saved: no reason given.', 'warn'); return null; }
    try { const r = await window.api(path, { method, body, headers: reasonHeaders(reason) }); flash(`${what} saved. Recorded in the audit log.`, 'ok'); return r || {}; }
    catch (e) { flash(`${what} was not saved: ${e.message || 'error'}`, 'error'); return null; }
  }
  function flash(text, kind) {
    const m = $('sacMsg'); if (!m) return;
    m.className = `scc-msg scc-msg-${kind || 'info'}`; m.textContent = text; m.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(() => { m.hidden = true; }, 7000);
  }
  async function get(path) { return window.api(path); }

  /* ------------------------------------------------------------------ embedding existing editors */
  const placeholders = new Map();
  function embed(host, ids, opts = {}) {
    restoreEmbedded();
    ids.forEach((id) => {
      const el = $(id); if (!el) return;
      if (!placeholders.has(id)) { const ph = document.createComment(`sac:${id}`); el.parentNode.insertBefore(ph, el); placeholders.set(id, { ph, el }); }
      host.appendChild(el);
      if (el.classList.contains('setup-panel')) el.classList.add('active');
    });
    if (opts.setup && typeof window.switchSetupPanel === 'function') window.switchSetupPanel(opts.setup);
  }
  function restoreEmbedded() {
    placeholders.forEach(({ ph, el }) => { if (ph.parentNode && el.parentNode !== ph.parentNode) ph.parentNode.insertBefore(el, ph); if (el.classList.contains('setup-panel')) el.classList.remove('active'); });
  }
  // The user directory (view-users) has no wrapper id; its blocks are moved in and back by reference.
  const userBlocks = () => [...(($('view-users') || {}).children || [])].filter((c) => !c.querySelector('#auditLogList') && c.id !== 'auditLogList');
  function embedUsers(host) {
    restoreEmbedded();
    userBlocks().forEach((el, i) => { const key = `users-block-${i}`; if (!el.id) el.dataset.sacBlock = key; const id = el.id || key; if (!placeholders.has(id)) { const ph = document.createComment(`sac:${id}`); el.parentNode.insertBefore(ph, el); placeholders.set(id, { ph, el }); } host.appendChild(el); });
    if (typeof window.renderUsers === 'function') window.renderUsers();
  }

  /* ------------------------------------------------------------------ navigation */
  function openView(view) {
    const [base, part] = String(view).split('>');
    const btn = document.querySelector(`#navList .nav-item[data-view="${base}"]`) || document.querySelector(`#sldsSubTabs .slds-tab[data-view="${base}"]`);
    if (!btn) { flash('That screen is not available.', 'warn'); return; }
    restoreEmbedded(); btn.click();
    if (part === 'queue') setTimeout(() => { if (typeof window.saTab === 'function') window.saTab('approvals'); }, 350);
    syncNav();
  }
  function go(section, extra) {
    if (!isSA()) return;
    st.section = section; if (extra && extra.panel) st.panel = extra.panel; if (extra && extra.ps) st.ps = extra.ps; if (extra && extra.tab) st.tab[section] = extra.tab;
    saveState();
    const v = $('view-saconsole');
    if (!v.classList.contains('active')) { const b = $('navSaConsole'); if (b) b.click(); }
    render();
  }
  window.saConsoleGo = go;

  function buildNav(nav) {
    const fold = (() => { try { return localStorage.getItem('tp.sacWork') === '1'; } catch (_) { return false; } })();
    nav.classList.add('scc-nav');
    nav.innerHTML = `<div class="scc-nav-title">Control Centre</div>
      <div class="scc-nav-group" role="group" aria-label="Company administration">${COMMON.map(([id, label]) => `<button type="button" class="shd-nav-item scc-nav-item" data-sac="${id}" title="${esc(label)}">${svg(id)}<span>${esc(label)}</span></button>`).join('')}</div>
      <div class="scc-nav-group scc-nav-work" role="group" aria-label="Work screens"><button type="button" class="shd-nav-heading" id="sacWorkToggle" aria-expanded="${fold}"><span>Work screens</span><span aria-hidden="true">${fold ? '▾' : '▸'}</span></button>
        <div class="shd-nav-items" id="sacWorkList"${fold ? '' : ' hidden'}>${WORK.filter(([v]) => document.querySelector(`#navList .nav-item[data-view="${v.split('>')[0]}"]`)).map(([v, label]) => `<button type="button" class="shd-nav-item scc-nav-item scc-nav-sub" data-sac-work="${v}" title="${esc(label)}">${svg('work', 16)}<span>${esc(label)}</span></button>`).join('')}</div></div>
      <button type="button" class="shd-nav-collapse" id="sacNavCollapse" title="Collapse menu">${svg('collapse')}<span>Collapse</span></button>`;
    nav.querySelectorAll('[data-sac]').forEach((b) => b.addEventListener('click', () => go(b.dataset.sac)));
    nav.querySelectorAll('[data-sac-work]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.sacWork)));
    $('sacWorkToggle').addEventListener('click', (e) => { const l = $('sacWorkList'); l.hidden = !l.hidden; e.currentTarget.setAttribute('aria-expanded', String(!l.hidden)); e.currentTarget.lastElementChild.textContent = l.hidden ? '▸' : '▾'; try { localStorage.setItem('tp.sacWork', l.hidden ? '0' : '1'); } catch (_) { /* ignore */ } });
    $('sacNavCollapse').addEventListener('click', () => { const on = !document.body.classList.contains('shd-collapsed'); document.body.classList.toggle('shd-collapsed', on); try { localStorage.setItem('tp.navCollapsed', on ? '1' : '0'); } catch (_) { /* ignore */ } });
    syncNav();
  }
  window.saConsoleNav = buildNav;
  function syncNav() {
    const inConsole = consoleOpen();
    const active = (document.querySelector('.view.active') || {}).id || '';
    document.querySelectorAll('#shdNav [data-sac]').forEach((b) => { const on = inConsole && b.dataset.sac === st.section; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    document.querySelectorAll('#shdNav [data-sac-work]').forEach((b) => { const on = !inConsole && `view-${b.dataset.sacWork.split('>')[0]}` === active; b.classList.toggle('active', on); if (on) { b.setAttribute('aria-current', 'page'); const l = $('sacWorkList'); if (l && l.hidden) $('sacWorkToggle').click(); } else b.removeAttribute('aria-current'); });
  }

  /* ------------------------------------------------------------------ page shell */
  function shell(title, sub, actions = '') {
    $('sacRoot').innerHTML = `<header class="scc-head"><div><p class="scc-eyebrow">Super Admin · Control Centre</p><h1 id="sacTitle">${esc(title)}</h1><p class="scc-sub">${esc(sub)}</p></div><div class="scc-head-actions">${actions}</div></header>
      <div class="scc-msg" id="sacMsg" role="status" aria-live="polite" hidden></div><div id="sacBody" class="scc-body"><p class="scc-muted">Loading…</p></div>`;
    return $('sacBody');
  }
  const card = (title, body, extra = '') => `<section class="scc-card"${extra}><h2 class="scc-card-title">${title}</h2>${body}</section>`;
  const kpi = (key, label, value, hint, tone) => `<button type="button" class="scc-kpi${tone ? ` scc-tone-${tone}` : ''}" data-kpi="${esc(key)}"><span class="scc-kpi-label">${esc(label)}</span><span class="scc-kpi-value">${value == null ? '—' : num(value)}</span>${hint ? `<span class="scc-kpi-hint">${esc(hint)}</span>` : ''}</button>`;
  const table = (head, rows, empty = 'Nothing to show.') => `<div class="scc-table-wrap"><table class="scc-table"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${head.length}" class="scc-empty">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  const chip = (text, tone) => `<span class="scc-chip scc-chip-${tone || 'grey'}">${esc(text)}</span>`;
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): the six connection statuses (services/integration-health.js).
  const INT_TONE = { verified: 'green', configured_unverified: 'blue', not_configured: 'grey', not_implemented: 'grey', disabled: 'amber', failed: 'red', built_in: 'green' };
  const intChip = (i) => chip(i.status_label || i.status, INT_TONE[i.status] || 'grey');
  async function switchSource(key, label, on) {
    const reason = await askReason(`${on ? 'Switching on' : 'Switching off'} ${label}`); if (!reason) { flash('Not changed: no reason given.', 'warn'); return false; }
    try { await window.api(`/sa-console/integrations/${encodeURIComponent(key)}/switch`, { method: 'PUT', body: { enabled: on, reason }, headers: reasonHeaders(reason) }); flash(`${label} switched ${on ? 'on' : 'off'}. Recorded in the audit log.`, 'ok'); return true; }
    catch (e) { flash(`Not changed: ${e.message}`, 'error'); return false; }
  }
  const switchBtn = (i) => (i.can_switch ? `<button type="button" class="btn btn-ghost btn-xs" data-int-switch="${esc(i.key)}" data-int-label="${esc(i.label)}" data-on="${i.switched_off ? '1' : '0'}">${i.switched_off ? 'Switch on' : 'Switch off'}</button>` : '');
  const bindSwitches = (root) => root.querySelectorAll('[data-int-switch]').forEach((b) => b.addEventListener('click', async () => { if (await switchSource(b.dataset.intSwitch, b.dataset.intLabel, b.dataset.on === '1')) render(); }));
  const tabs = (key, list, active) => `<div class="scc-tabs" role="tablist">${list.map(([id, label]) => `<button type="button" role="tab" class="scc-tab${id === active ? ' on' : ''}" aria-selected="${id === active}" data-tab-key="${key}" data-tab="${id}">${esc(label)}</button>`).join('')}</div>`;
  function bindTabs(body, key, onPick) { body.querySelectorAll(`[data-tab-key="${key}"]`).forEach((b) => b.addEventListener('click', () => { st.tab[key] = b.dataset.tab; saveState(); onPick(b.dataset.tab); })); }
  const actionLetters = (a) => (a && a.length ? a.map((x) => `<abbr title="${ACT[x] || x}">${esc(ACT[x] || x)}</abbr>`).join(', ') : '<span class="scc-muted">No access</span>');
  // 10 Dec 2026: stored values are shown as plain text (they were raw JSON, e.g. {"states":[{"state":"Karnataka",...}]}).
  const readable = (v, depth = 0) => {
    if (v == null || v === '') return '—';
    if (typeof v === 'string') { const t = v.trim(); if ((t.startsWith('{') || t.startsWith('[')) && depth === 0) { try { return readable(JSON.parse(t), 1); } catch (_) { return v; } } return v; }
    if (typeof v !== 'object') return String(v);
    if (Array.isArray(v)) return v.length ? v.map((x) => readable(x, depth + 1)).join(', ') : 'none';
    if (Array.isArray(v.states)) { // Sales Engineer coverage
      const where = v.states.map((x) => `${x.state}: ${x.all_cities || !(x.cities || []).length ? 'All cities' : x.cities.join(', ')}`).join('; ') || 'no area';
      const what = v.all_products ? 'All products' : (v.product_families || []).join(', ') || 'no products';
      return `${where} · ${what}`;
    }
    return Object.entries(v).map(([k, x]) => `${k.replace(/_/g, ' ')}: ${readable(x, depth + 1)}`).join('; ');
  };
  const short = (v) => { if (v == null || v === '') return '—'; const s = readable(v); return s.length > 160 ? `${s.slice(0, 157)}…` : s; };

  async function render() {
    if (!isSA() || !$('sacRoot')) return;
    restoreEmbedded();
    syncNav();
    const fn = PAGES[st.section] || PAGES.overview;
    try { await fn(); } catch (e) { const b = $('sacBody'); if (b) b.innerHTML = `<p class="scc-error">Could not load this page: ${esc(e.message || 'error')}</p>`; }
  }

  /* ------------------------------------------------------------------ common pages */
  const PAGES = {};
  PAGES.overview = async () => {
    const body = shell('Overview', COMMON[0][2]);
    const d = await get('/sa-console/overview');
    body.innerHTML = `<div class="scc-kpis">
        ${kpi('employees', 'Employees', d.employees.total, `${num(d.employees.active)} active · ${num(d.employees.inactive)} inactive`)}
        ${kpi('inactive', 'Inactive employees', d.employees.inactive, 'Deactivated or suspended', d.employees.inactive ? 'amber' : '')}
        ${kpi('panels', 'CRM panels', d.panels.total, `${d.panels.administration_built} with administration built`)}
        ${kpi('approvals', 'Decisions waiting', d.approvals.total, 'Discounts, exceptions, budgets…', d.approvals.total ? 'amber' : '')}
        ${kpi('integrations', 'Integrations needing attention', d.integrations.attention, `${d.integrations.not_configured} of ${d.integrations.total} not set up`, d.integrations.attention ? 'red' : '')}
      </div>
      <div class="scc-grid2">
        ${card('Important alerts', d.alerts.length ? `<ul class="scc-list">${d.alerts.map((a, i) => `<li><button type="button" class="scc-link" data-alert="${i}"><b>${num(a.count)}</b> ${esc(a.label)}</button></li>`).join('')}</ul>` : '<p class="scc-muted">No alerts right now.</p>')}
        ${card('Integration health', table(['Connection', 'Status', 'Open failures'], d.integrations.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${intChip(i)}</td><td>${i.open_failures ? chip(num(i.open_failures), 'red') : '0'}</td></tr>`)))}
      </div>
      ${card('Recent system activity', table(['When', 'Who', 'What', 'Record'], d.recent_activity.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.actor_name || 'System')}</td><td>${esc(r.action.replace(/_/g, ' '))}</td><td>${esc(r.entity_type)} ${esc(r.entity_id)}</td></tr>`)) + '<p><button type="button" class="scc-link" data-go="audit">Open the full audit log →</button></p>')}`;
    const kmap = { employees: () => go('employees', { tab: 'directory' }), inactive: () => go('employees', { tab: 'directory' }), panels: () => go('panels'), approvals: () => openView('admintower>queue'), integrations: () => go('integrations') };
    body.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => kmap[b.dataset.kpi] && kmap[b.dataset.kpi]()));
    body.querySelectorAll('[data-alert]').forEach((b) => b.addEventListener('click', () => { const o = d.alerts[Number(b.dataset.alert)].open; if (o.panel) go('panels', { panel: o.panel, ps: o.section }); else if (o.common) go(o.common); else if (o.view) openView(o.view); }));
    body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  };

  PAGES.employees = async () => {
    const body = shell('Employees & Roles', COMMON[2][2]);
    const t = st.tab.employees || 'directory';
    body.innerHTML = `${tabs('employees', [['directory', 'Employee directory'], ['roles', 'Roles & permissions'], ['features', 'Feature access by panel']], t)}
      <p class="scc-muted scc-note">${t === 'directory' ? 'Add, edit, activate or deactivate accounts. Opening an employee shows their role, panel access and, for Sales Engineers, their coverage.' : t === 'roles' ? 'What each role may do in each module (View, Create, Edit, Approve, Export, Reassign, Delete). Managers do not get every panel automatically.' : 'Feature-level access for the panels whose APIs check it. Features not connected are labelled.'}</p>
      <div id="sacEmbed" class="scc-embed${t === 'directory' ? ' scc-embed-users' : ''}"></div>`;
    bindTabs(body, 'employees', () => render());
    const host = $('sacEmbed');
    if (t === 'directory') embedUsers(host);
    else if (t === 'roles') { embed(host, ['setup-panel-users'], { setup: 'setup-panel-users' }); if (st.roleFocus) { setTimeout(() => { const s = $('rbacRoleSelect'); if (s) { s.value = st.roleFocus; if (typeof window.renderSelectedRoleMatrix === 'function') window.renderSelectedRoleMatrix(); } st.roleFocus = null; }, 600); } }
    else embed(host, ['setup-panel-controlcentre'], { setup: 'setup-panel-controlcentre' });
  };

  PAGES.approvals = async () => {
    const body = shell('Approval Matrix', COMMON[3][2], '<button type="button" class="btn btn-primary btn-sm" id="sacOpenDecisions">Decisions waiting</button>');
    $('sacOpenDecisions').onclick = () => openView('admintower>queue');
    const t = st.tab.approvals || 'matrix';
    if (t === 'discounts') {
      body.innerHTML = `${tabs('approvals', [['matrix', 'Who approves what'], ['discounts', 'Discount policies & price list (edit)']], t)}<div id="sacEmbed" class="scc-embed"></div>`;
      bindTabs(body, 'approvals', () => render());
      embed($('sacEmbed'), ['setup-panel-discounts'], { setup: 'setup-panel-discounts' });
      return;
    }
    const d = await get('/sa-console/approval-matrix');
    const kinds = Object.entries(d.pending.by_kind || {});
    body.innerHTML = `${tabs('approvals', [['matrix', 'Who approves what'], ['discounts', 'Discount policies & price list (edit)']], t)}
      <div class="scc-kpis">${kpi('pending', 'Decisions waiting', d.pending.total, kinds.map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(' · ') || 'None', d.pending.total ? 'amber' : '')}
        ${kpi('po', 'Purchase order limit', d.purchase_po_limit, d.purchase_po_limit ? 'Above this, the Super Admin approves' : '0 = every PO comes to the Super Admin')}</div>
      ${card('Discount approval limits', table(['Policy', 'Role', 'Area / product', 'Up to', 'Next approver', 'Final approver', 'Status'], d.discount_policies.map((p) => `<tr><td>${esc(p.policy_name || `Policy ${p.id}`)}${p.user_name ? `<div class="scc-muted">${esc(p.user_name)}</div>` : ''}</td><td>${esc(tierLabel(p.role_tier))}</td><td>${esc([p.branch_or_state, p.product_category].filter(Boolean).join(' · ') || 'All')}</td><td>${esc(p.max_discount_pct)}%</td><td>${esc(p.next_approver_tier ? `${tierLabel(p.next_approver_tier)}${p.next_approver_max_pct != null ? ` (to ${p.next_approver_max_pct}%)` : ''}` : '—')}</td><td>${esc(tierLabel(p.final_approver_tier || 'super_admin'))}</td><td>${p.status === 'active' ? chip('Active', 'green') : chip(p.status || '—', 'grey')}</td></tr>`), 'No discount policies yet.') + '<p><button type="button" class="scc-link" data-tab-jump="discounts">Edit discount policies →</button></p>')}
      ${card('Financial approval rules (Accounts / Finance)', table(['Transaction', 'For', 'Area', 'Up to (₹)', 'Next approver', 'Final', 'Status'], d.finance_rules.map((r) => `<tr><td>${esc(r.txn_type.replace(/_/g, ' '))}</td><td>${esc(r.subject_type)}: ${esc(tierLabel(r.subject))}</td><td>${esc([r.state_scope, r.branch_scope].filter(Boolean).join(' · ') || 'All')}</td><td>${num(r.max_amount)}</td><td>${esc(r.next_approver || '—')}</td><td>${r.final_authority ? 'Yes' : 'No'}</td><td>${esc(r.status)}</td></tr>`), 'No finance approval rules yet.') + '<p class="scc-muted">These rules are edited in the Accounts / Finance panel (Settings → Approval matrix), where the finance checks run.</p><p><button type="button" class="scc-link" data-view="finance">Open the Finance panel →</button></p>')}
      ${card('Approval reminders and escalation', d.approval_sla ? `<p>Reminder after <b>${esc(d.approval_sla.reminder_hours ?? 'off')}</b> hours; escalate after <b>${esc(d.approval_sla.escalation_hours ?? 'off')}</b> hours.</p>` : '<p class="scc-muted">Not configured.</p>')}
      ${card('Approve right by module (from the role matrix)', table(['Module', 'Roles that may approve'], d.approve_rights.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.approvers.join(', '))}</td></tr>`)) + '<p><button type="button" class="scc-link" data-roles="1">Change role rights in Employees & Roles →</button></p>')}`;
    bindTabs(body, 'approvals', () => render());
    body.querySelectorAll('[data-tab-jump]').forEach((b) => b.addEventListener('click', () => { st.tab.approvals = b.dataset.tabJump; saveState(); render(); }));
    body.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.view)));
    body.querySelectorAll('[data-roles]').forEach((b) => b.addEventListener('click', () => go('employees', { tab: 'roles' })));
    body.querySelectorAll('[data-kpi="pending"]').forEach((b) => b.addEventListener('click', () => openView('admintower>queue')));
  };

  PAGES.notifications = async () => {
    const body = shell('Notifications', COMMON[4][2]);
    const t = st.tab.notifications || 'staff';
    body.innerHTML = `${tabs('notifications', [['staff', 'Staff notifications'], ['customer', 'Customer reminders']], t)}
      <p class="scc-muted scc-note">Inside Sales alerts (new enquiries, SLA reminders, failed captures, daily summary) are set in Panel Control → Inside Sales → Notifications.</p><div id="sacEmbed" class="scc-embed"></div>`;
    bindTabs(body, 'notifications', () => render());
    const id = t === 'customer' ? 'setup-panel-reminders' : 'setup-panel-notifications';
    embed($('sacEmbed'), [id], { setup: id });
  };

  PAGES.integrations = async () => {
    const body = shell('Integrations', COMMON[5][2]);
    const t = st.tab.integrations || 'status';
    if (t === 'gateways') {
      body.innerHTML = `${tabs('integrations', [['status', 'Status'], ['gateways', 'Connection settings']], t)}<div id="sacEmbed" class="scc-embed"></div>`;
      bindTabs(body, 'integrations', () => render()); embed($('sacEmbed'), ['setup-panel-gateways'], { setup: 'setup-panel-gateways' }); return;
    }
    const d = await get('/sa-console/integrations');
    body.innerHTML = `${tabs('integrations', [['status', 'Status'], ['gateways', 'Connection settings']], t)}
      ${card('Connections', table(['Connection', 'Status', 'What we know', 'Last successful delivery', 'Last failure', 'Open failures', ''], d.items.map((i) => `<tr data-int="${esc(i.key)}"><td><b>${esc(i.name)}</b>${i.history_enquiries ? `<div class="scc-muted">${num(i.history_enquiries)} enquiries recorded with this name (history only)</div>` : ''}</td><td>${intChip(i)}</td><td>${esc(i.detail)}</td><td>${i.last_success_at ? esc(when(i.last_success_at)) : '—'}</td><td>${i.last_failure_at ? `${esc(when(i.last_failure_at))}<div class="scc-muted">${esc(short(i.last_failure_reason))}</div>` : '—'}</td><td>${i.open_failures ? chip(num(i.open_failures), 'red') : '0'}</td><td>${switchBtn(i)}</td></tr>`)) +
        '<p class="scc-muted">Verified working = a real delivery through the connection in the last 30 days with the current settings. Configured but not verified = the settings are present but nothing has come through yet. Old enquiries with a source name are history, never proof. Switch off stops a source from creating enquiries (the provider keeps its deliveries and retries later). Keys and passwords are never shown; IT keeps them.</p>')}`;
    bindTabs(body, 'integrations', () => render());
    bindSwitches(body);
  };

  // Audit log: the existing /api/admin/audit-logs (filters, paging, CSV) with previous / new value, reason and source.
  const EXPORT_PANEL = { enquiries_leads: 'Inside Sales', accounts_payments: 'Accounts / Finance', amc_management: 'Service & AMC', service_tickets: 'Service & AMC',
    dashboards_reports: 'Reports', dealer_management: 'Dealer', digital_marketing: 'Marketing', order_management: 'Orders', quotations: 'Sales / approvals' };
  const PANEL_OF = (r) => {
    const a = r.action; const e = r.entity_type; const id = String(r.entity_id || '');
    // Downloads are audited with the module as the record id.
    if (a === 'report_downloaded') return EXPORT_PANEL[id] || 'Reports';
    if (a === 'login' || a === 'logout') return 'Sign-in';
    if (/^lead_|location|inside_sales|enquiry_capture|sales_engineer_coverage/.test(a) || ['assignment_rules', 'enquiry_sources', 'sla_hours', 'lead_details_completion_hours', 'lead_details_working_hours', 'default_lead_response_sla_hours'].includes(id)) return 'Inside Sales';
    if (e === 'user' || /rbac|feature_permission|role/.test(a)) return 'Employees & Roles';
    if (/fin_|finance/.test(a + e)) return 'Accounts / Finance';
    if (/hr_|leave|attendance/.test(a + e)) return 'HR / Attendance';
    if (/quotation|discount/.test(a + e)) return 'Sales / approvals';
    if (/order/.test(a + e)) return 'Orders';
    if (/service|amc/.test(a + e)) return 'Service & AMC';
    if (/dealer/.test(a + e)) return 'Dealer';
    if (/marketing|campaign/.test(a + e)) return 'Marketing';
    return 'Company';
  };
  const prevOf = (d) => (d && typeof d === 'object' ? (d.previous_value ?? d.previous ?? d.before ?? d.prev_tier ?? d.old ?? null) : null);
  const nextOf = (d) => (d && typeof d === 'object' ? (d.new_value ?? d.new ?? d.after ?? d.new_tier ?? d.changes ?? null) : null);
  const auditRow = (r) => { const d = typeof r.details === 'string' ? (() => { try { return JSON.parse(r.details); } catch (_) { return r.details; } })() : r.details;
    return `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.actor_name || 'System')}</td><td>${esc(String(r.action).replace(/_/g, ' '))}</td><td>${esc(r.category || PANEL_OF(r))}</td><td>${esc(r.entity_type)} ${esc(r.entity_id)}</td><td class="scc-val">${esc(short(prevOf(d)))}</td><td class="scc-val">${esc(short(nextOf(d)))}</td><td>${esc(d && d.reason ? d.reason : '—')}</td><td>${esc(d && d.change_source ? d.change_source : d && d.via ? d.via : '—')}</td></tr>`; };
  PAGES.audit = async () => {
    const body = shell('Audit Logs', COMMON[6][2]);
    const f = st.auditF || { q: '', action: '', date_from: daysAgo(30), date_to: istToday() };
    let acts = { actions: [] }; try { acts = await get('/admin/audit-logs/actions'); } catch (_) { /* filter list optional */ }
    body.innerHTML = `<form class="scc-filters" id="sacAuditF"><label>Search<input name="q" value="${esc(f.q)}" placeholder="Person, record or detail"></label>
      <label>Action<select name="action"><option value="">All actions</option>${(acts.actions || []).map((a) => `<option value="${esc(a.action)}"${a.action === f.action ? ' selected' : ''}>${esc(a.action.replace(/_/g, ' '))} (${a.n})</option>`).join('')}</select></label>
      <label>From<input type="date" name="date_from" value="${esc(f.date_from)}"></label><label>To<input type="date" name="date_to" value="${esc(f.date_to)}"></label>
      <button class="btn btn-primary btn-sm">Apply</button><a class="btn btn-ghost btn-sm" id="sacAuditCsv" href="#">Download CSV</a></form><div id="sacAuditOut"><p class="scc-muted">Loading…</p></div>`;
    const qs = () => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    $('sacAuditCsv').href = `/api/admin/audit-logs/export?${qs()}`;
    let offset = 0; const rows = [];
    const load = async (more) => {
      if (!more) { offset = 0; rows.length = 0; }
      const r = await get(`/admin/audit-logs?${qs()}&limit=100&offset=${offset}`);
      rows.push(...r.items); offset += r.items.length;
      $('sacAuditOut').innerHTML = `<p class="scc-muted">${num(r.total)} entries</p>${table(['When', 'Who', 'Action', 'Panel', 'Record', 'Previous value', 'New value', 'Reason', 'Source'], rows.map(auditRow), 'No entries for these filters.')}${offset < r.total ? '<p><button type="button" class="btn btn-ghost btn-sm" id="sacAuditMore">Load more</button></p>' : ''}`;
      const m = $('sacAuditMore'); if (m) m.onclick = () => load(true);
    };
    $('sacAuditF').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); Object.keys(f).forEach((k) => { f[k] = String(fd.get(k) || ''); }); st.auditF = f; saveState(); $('sacAuditCsv').href = `/api/admin/audit-logs/export?${qs()}`; load(false).catch((er) => { $('sacAuditOut').innerHTML = `<p class="scc-error">${esc(er.message)}</p>`; }); };
    await load(false);
  };

  PAGES.settings = async () => {
    const body = shell('System Settings', COMMON[7][2], '<button type="button" class="btn btn-ghost btn-sm" id="sacMaint">Maintenance jobs</button>');
    $('sacMaint').onclick = () => openView('maintenance');
    const t = SETTINGS_TABS.some(([id]) => id === st.tab.settings) ? st.tab.settings : SETTINGS_TABS[0][0];
    body.innerHTML = `${tabs('settings', SETTINGS_TABS, t)}<div id="sacEmbed" class="scc-embed"></div>`;
    bindTabs(body, 'settings', () => render());
    // 17 Dec 2026: Dropdown lists - the same editor as IT Administration (dropdown-lists-ui.js).
    if (t === 'dropdowns') { if (typeof window.tpDropdownListsUI === 'function') window.tpDropdownListsUI($('sacEmbed')); return; }
    if (t === 'healthreport') { if (typeof window.tpItHealthReportUI === 'function') window.tpItHealthReportUI($('sacEmbed')); return; }
    // 19 Dec 2026: Product Resource Library - the same screen IT Administration shows; content approval is the Super Admin's.
    if (t === 'resources') { if (window.tpResources) window.tpResources.admin($('sacEmbed')); return; }
    embed($('sacEmbed'), [t], { setup: t });
  };

  /* ------------------------------------------------------------------ Panel Control */
  PAGES.panels = async () => {
    const body = shell('Panel Control', COMMON[1][2]);
    if (!registry) registry = await get('/sa-console/registry');
    const panel = registry.panels.find((p) => p.id === st.panel) || registry.panels.find((p) => p.id === '2-7');
    st.panel = panel.id;
    if (!panel.sections.some((s) => s.id === st.ps)) st.ps = panel.sections[0].id;
    saveState();
    const statusChip = (p) => (p.admin_status === 'implemented' ? chip('Administration built', 'green') : p.admin_status === 'common' ? chip('Common sidebar', 'blue') : chip('Not built yet', 'grey'));
    const depts = [...new Set(registry.panels.map((p) => p.department))];
    body.innerHTML = `<div class="scc-picker" id="sacPicker">
        <span class="scc-picker-label" id="sacPickerLabel">Panel</span>
        <button type="button" class="scc-picker-btn" id="sacPickerBtn" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="sacPickerLabel sacPickerBtn">
          <span class="scc-picker-num">${esc(panel.number)}</span><span class="scc-picker-name">${esc(panel.name)}</span>${statusChip(panel)}${svg('chevron', 16)}</button>
        <div class="scc-picker-pop" id="sacPickerPop" hidden>
          <label class="scc-picker-search">${svg('search', 16)}<input type="search" id="sacPickerSearch" placeholder="Search the 18 panels" aria-label="Search panels" autocomplete="off"></label>
          <div class="scc-picker-list" id="sacPickerList" role="listbox" aria-label="CRM panels">${depts.map((dpt) => `<div class="scc-picker-group" data-dept="${esc(dpt)}"><div class="scc-picker-dept">${esc(dpt)}</div>${registry.panels.filter((p) => p.department === dpt).map((p) => `<button type="button" role="option" class="scc-picker-opt${p.id === panel.id ? ' on' : ''}" aria-selected="${p.id === panel.id}" data-panel="${esc(p.id)}" data-search="${esc(`${p.number} ${p.name}`.toLowerCase())}"><span class="scc-picker-num">${esc(p.number)}</span><span>${esc(p.name)}</span>${p.admin_status === 'implemented' ? chip('Built', 'green') : ''}</button>`).join('')}</div>`).join('')}<p class="scc-muted" id="sacPickerNone" hidden>No panel matches.</p></div>
        </div>
      </div>
      <div class="scc-ws">
        <nav class="scc-ws-nav" aria-label="${esc(panel.name)} administration"><div class="scc-ws-title">${esc(panel.name)}</div>${panel.sections.map((s) => `<button type="button" class="scc-ws-item${s.id === st.ps ? ' on' : ''}" data-ps="${esc(s.id)}"${s.id === st.ps ? ' aria-current="page"' : ''}>${esc(s.label)}</button>`).join('')}</nav>
        <div class="scc-ws-body" id="sacPanelBody"><p class="scc-muted">Loading…</p></div>
      </div>`;
    // Searchable selector.
    const pop = $('sacPickerPop'); const btn = $('sacPickerBtn'); const search = $('sacPickerSearch');
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.onclick = () => { pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); if (!pop.hidden) { search.value = ''; filter(''); search.focus(); } };
    const filter = (q) => { let any = false; pop.querySelectorAll('.scc-picker-group').forEach((g) => { let n = 0; g.querySelectorAll('[data-panel]').forEach((o) => { const hit = !q || o.dataset.search.includes(q); o.hidden = !hit; if (hit) n += 1; }); g.hidden = !n; if (n) any = true; }); $('sacPickerNone').hidden = any; };
    search.oninput = () => filter(search.value.trim().toLowerCase());
    search.onkeydown = (e) => { if (e.key === 'Escape') { close(); btn.focus(); } if (e.key === 'ArrowDown') { e.preventDefault(); const f = pop.querySelector('[data-panel]:not([hidden])'); if (f) f.focus(); } if (e.key === 'Enter') { e.preventDefault(); const f = pop.querySelector('[data-panel]:not([hidden])'); if (f) f.click(); } };
    pop.querySelectorAll('[data-panel]').forEach((o) => {
      o.addEventListener('click', () => { if (o.dataset.panel !== st.panel) { st.panel = o.dataset.panel; st.ps = ''; } close(); saveState(); render(); });
      o.addEventListener('keydown', (e) => { const all = [...pop.querySelectorAll('[data-panel]:not([hidden])')]; const i = all.indexOf(o); if (e.key === 'ArrowDown') { e.preventDefault(); (all[i + 1] || all[0]).focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (all[i - 1] || search).focus(); } if (e.key === 'Escape') { close(); btn.focus(); } });
    });
    document.addEventListener('click', function outside(e) { if (!$('sacPicker')) { document.removeEventListener('click', outside); return; } if (!$('sacPicker').contains(e.target)) close(); });
    body.querySelectorAll('[data-ps]').forEach((b) => b.addEventListener('click', () => { st.ps = b.dataset.ps; saveState(); render(); }));
    // On a phone the section list is a sideways-scrolling strip: bring the open section into view.
    { const on = body.querySelector('.scc-ws-item.on'); const strip = on && on.parentElement; if (strip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = Math.max(0, on.offsetLeft - 16); }
    const target = $('sacPanelBody');
    const page = panel.id === '2-7' ? IS[st.ps] : panel.id === '2-6' ? (SEP[st.ps] || GENERIC[st.ps]) : panel.id === '2-18' ? (DLR[st.ps] || GENERIC[st.ps]) : panel.id === '2-15' ? (HRP[st.ps] || GENERIC[st.ps]) : panel.id === '2-10' ? (SCA[st.ps] || GENERIC[st.ps]) : panel.id === '2-11' ? (ACA[st.ps] || GENERIC[st.ps]) : panel.id === '2-13' ? (PURA[st.ps] || GENERIC[st.ps]) : panel.id === '2-12' ? (PRDA[st.ps] || GENERIC[st.ps]) : panel.id === '2-14' ? (ACCA[st.ps] || GENERIC[st.ps]) : (panel.id === '2-16' || panel.id === '2-17') ? (MKA[st.ps] || GENERIC[st.ps]) : GENERIC[st.ps];
    if (!page) { target.innerHTML = '<p class="scc-muted">This page is not available.</p>'; return; }
    try { await page(target, panel); } catch (e) { target.innerHTML = `<p class="scc-error">Could not load: ${esc(e.message || 'error')}</p>`; }
  };

  // Panels whose administration is not built yet: their real status and access; never invented settings.
  const GENERIC = {
    status: async (el, p) => {
      const legacy = PANEL_LEGACY[p.id] || [];
      const c = p.feature_connections;
      el.innerHTML = `${card(`${esc(p.number)} ${esc(p.name)}`, `<dl class="scc-dl"><dt>Department</dt><dd>${esc(p.department)}</dd><dt>Roles</dt><dd>${esc(p.tiers.map((t) => t.label).join(', '))}</dd>
          <dt>Employees</dt><dd>${num(p.active_users)} active of ${num(p.assigned_users)}</dd>
          <dt>Super Admin administration</dt><dd>${p.admin_status === 'common' ? 'This panel is the Super Admin role itself; it is administered from the common sidebar.' : 'Not built yet. It will be added after this panel\'s employee screens are finished and tested.'}</dd>
          <dt>Feature access checks</dt><dd>${num(c.feature_permission)} features with feature-level checks, ${num(c.module_permission)} with module checks, ${num(c.not_connected)} not connected</dd></dl>
          ${p.employee_view ? `<p><button type="button" class="btn btn-ghost btn-sm" data-open-view="${esc(p.employee_view)}">Open the panel's own screen</button></p>` : ''}`)}
        ${legacy.length ? card('Existing settings for this panel', `<p class="scc-muted">These working settings already belong to this panel. They open here unchanged.</p><ul class="scc-list">${legacy.map(([id, label, note], i) => `<li><button type="button" class="scc-link" data-legacy="${i}">${esc(label)}</button>${note ? ` <span class="scc-muted">— ${esc(note)}</span>` : ''}</li>`).join('')}</ul><div id="sacEmbed" class="scc-embed"></div>`) : ''}`;
      el.querySelectorAll('[data-open-view]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.openView)));
      el.querySelectorAll('[data-legacy]').forEach((b) => b.addEventListener('click', () => { const [id] = legacy[Number(b.dataset.legacy)]; embed($('sacEmbed'), [id], { setup: id }); }));
    },
    access: async (el, p) => {
      const LBL = { feature_permission: chip('Feature check', 'green'), module_permission: chip('Module check', 'blue'), not_connected: chip('Not connected', 'grey') };
      el.innerHTML = card('Feature access (existing)', table(['Feature', 'How access is checked', 'Modules', 'Actions'], p.features.map((f) => `<tr><td>${esc(f.name)}</td><td>${LBL[f.connection] || esc(f.connection)}</td><td>${esc(f.modules.join(', ') || '—')}</td><td>${esc(f.supported_actions.join(', ') || '—')}</td></tr>`)) +
        '<p><button type="button" class="scc-link" id="sacEditFeatures">Edit feature access in Employees & Roles →</button></p>');
      $('sacEditFeatures').onclick = () => go('employees', { tab: 'features' });
    },
  };

  /* ------------------------------------------------------------------ Inside Sales administration (panel 2.7) */
  const ISP = '/sa-console/panels/2-7';
  const isFilterForm = (opts, f, extra = '') => {
    const cities = (f.state && opts.cities_by_state && opts.cities_by_state[f.state]) || [];
    const sel = (name, label, list, value, all) => `<label>${label}<select name="${name}"><option value="">${all}</option>${(list || []).map((x) => { const v = typeof x === 'object' ? x.id : x; const t = typeof x === 'object' ? x.name : String(x).replace(/^./, (c) => c.toUpperCase()); return `<option value="${esc(v)}"${String(v) === String(value || '') ? ' selected' : ''}>${esc(t)}</option>`; }).join('')}</select></label>`;
    return `<form class="scc-filters" id="sacIsF"><label>From<input type="date" name="from" value="${esc(f.from)}"></label><label>To<input type="date" name="to" value="${esc(f.to)}"></label>
      ${sel('source', 'Source', opts.sources, f.source, 'All sources')}${sel('state', 'State', opts.states, f.state, 'All states')}${sel('city', 'City', cities, f.city, f.state ? 'All cities' : 'Choose a state first')}
      ${sel('status', 'Status', opts.statuses, f.status, 'All statuses')}${extra}<button class="btn btn-primary btn-sm">Apply</button></form>`;
  };
  const readFilters = (form) => { const fd = new FormData(form); const out = {}; for (const [k, v] of fd.entries()) if (v) out[k] = String(v); return out; };
  const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const openDesk = (queue, f) => { if (typeof window.deskOpenQueue === 'function') { restoreEmbedded(); window.deskOpenQueue(queue, f || {}); syncNav(); } else openView('enquiries'); };

  const IS = {};
  IS.dashboard = async (el) => {
    const f = { ...st.isFilters };
    const d = await get(`${ISP}/dashboard?${qsOf(f)}`);
    const c = d.cards;
    el.innerHTML = `${isFilterForm(d.options, d.filters)}
      <div class="scc-kpis scc-kpis-wide">
        ${kpi('total', 'Total enquiries', c.total_enquiries, 'In the period')}${kpi('today', 'New today', c.new_today)}${kpi('auto', 'Automatically assigned', c.automatically_assigned, 'Opens the assignment report')}
        ${kpi('unassigned', 'Waiting for assignment', c.waiting_for_assignment, '', c.waiting_for_assignment ? 'amber' : '')}${kpi('attention', 'Needs attention', c.needs_attention, '', c.needs_attention ? 'amber' : '')}
        ${kpi('overdue', 'First contact overdue', c.first_contact_overdue, '', c.first_contact_overdue ? 'red' : '')}${kpi('failed', 'Failed captures', c.failed_captures, '', c.failed_captures ? 'red' : '')}
        ${kpi('location', 'Pending location verification', c.pending_location_verification)}${kpi('duplicates', 'Possible duplicates', c.possible_duplicates)}
        ${kpi('service', 'Service complaints', c.service_complaints)}${kpi('amc', 'AMC requests', c.amc_requests)}
      </div>${d.desk_note ? `<p class="scc-muted">Queue counts: ${esc(d.desk_note)}</p>` : ''}
      <div class="scc-grid3">
        ${card('Assignment', `<dl class="scc-dl"><dt>Automatic</dt><dd>${num(d.assignments.automatic)}</dd><dt>Manual</dt><dd>${num(d.assignments.manual)}</dd><dt>Waiting</dt><dd>${num(d.assignments.unassigned)}</dd></dl>`)}
        ${card('First-contact SLA', `<dl class="scc-dl"><dt>Assigned</dt><dd>${num(d.sla.total_assigned)}</dd><dt>Within time</dt><dd>${num(d.sla.contacted_within_sla)}</dd><dt>Late</dt><dd>${num(d.sla.contacted_after_sla)}</dd><dt>Still overdue</dt><dd>${num(d.sla.still_overdue)}</dd></dl>`)}
        ${card('Exceptions', `<dl class="scc-dl"><dt>Possible duplicates</dt><dd>${num(d.exceptions.possible_duplicates)}</dd><dt>Location pending</dt><dd>${num(d.exceptions.location_pending)}</dd><dt>Customer details corrected</dt><dd>${num(d.exceptions.corrected_customer_details)}</dd></dl>`)}
      </div>
      <p class="scc-muted">This is the management view. The Inside Sales employee works in the Enquiry Desk. <button type="button" class="scc-link" id="sacOpenDesk">Open the Enquiry Desk →</button></p>`;
    $('sacIsF').onsubmit = (e) => { e.preventDefault(); st.isFilters = readFilters(e.currentTarget); saveState(); render(); };
    $('sacIsF').elements.state.onchange = (e) => { st.isFilters = { ...readFilters(e.target.form), city: '' }; saveState(); render(); };
    $('sacOpenDesk').onclick = () => openDesk('unassigned', f);
    const Q = { total: 'new', today: 'new', unassigned: 'unassigned', attention: 'attention', overdue: 'overdue', failed: 'failed', location: 'location', duplicates: 'duplicates', service: 'service', amc: 'amc' };
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.kpi;
      if (k === 'auto') { st.ps = 'reports'; saveState(); render(); return; }
      openDesk(Q[k], k === 'today' ? { ...f, from: istToday(), to: istToday() } : f);
    }));
  };

  IS.access = async (el) => {
    const d = await get(`${ISP}/access`);
    el.innerHTML = `${card('Inside Sales employees', `<p class="scc-muted">There is one central enquiry desk today. More Inside Sales employees can be added the same way; there is no separate Inside Sales Manager role.</p>` +
        table(['Name', 'E-mail', 'Account', 'Availability', 'Area', 'Last sign-in', ''], d.employees.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.employee_code ? `<div class="scc-muted">${esc(u.employee_code)}</div>` : ''}</td><td>${esc(u.email)}</td><td>${u.is_active && (u.account_status || 'active') === 'active' ? chip('Active', 'green') : chip(u.account_status || 'Inactive', 'grey')}</td><td>${esc(u.availability_status || '—')}</td><td>${esc(u.access_scope === 'all_india' ? 'All India' : [u.state, u.branch].filter(Boolean).join(' · ') || '—')}</td><td>${esc(when(u.last_login_at))}</td><td><button type="button" class="btn btn-ghost btn-xs" data-edit-user="${u.id}">Edit account</button></td></tr>`), 'No Inside Sales employee yet.') +
        '<p><button type="button" class="btn btn-primary btn-sm" id="sacAddIs">+ Add Inside Sales employee</button></p>')}
      ${card('What the role may do (role matrix)', table(['Module', 'Allowed actions'], d.modules.filter((m) => m.actions.length).map((m) => `<tr><td>${esc(m.label)}</td><td>${actionLetters(m.actions)}</td></tr>`)) +
        `<details class="scc-details"><summary>Modules with no access (${d.modules.filter((m) => !m.actions.length).length})</summary><p>${esc(d.modules.filter((m) => !m.actions.length).map((m) => m.label).join(', '))}</p></details><p><button type="button" class="scc-link" id="sacRoleRights">Change Inside Sales rights →</button></p>`)}
      ${card('Permitted and restricted actions (checked by the server)', table(['Action', 'Inside Sales', 'Enforced by'], d.enforced.map((x) => `<tr><td>${esc(x.action)}</td><td>${x.allowed ? chip('Allowed', 'green') : chip('Not allowed', 'red')}</td><td>${esc(x.enforced_by)}</td></tr>`)))}
      ${card('Account and access history', table(['When', 'Employee', 'Change', 'By', 'Details'], d.access_history.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.employee)}</td><td>${esc(r.action.replace(/_/g, ' '))}</td><td>${esc(r.actor_name || 'System')}</td><td class="scc-val">${esc(short(r.details))}</td></tr>`), 'No account events yet.') +
        (d.role_changes.length ? `<h3 class="scc-h3">Role-right changes</h3>${table(['When', 'By', 'Change', 'Reason'], d.role_changes.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.actor_name || '')}</td><td class="scc-val">${esc(short(r.details))}</td><td>${esc((r.details && r.details.reason) || '—')}</td></tr>`))}` : ''))}`;
    el.querySelectorAll('[data-edit-user]').forEach((b) => b.addEventListener('click', () => window.openUserModal && window.openUserModal(Number(b.dataset.editUser))));
    $('sacAddIs').onclick = async () => { if (!window.openUserModal) return; await window.openUserModal(); const t = $('u_tier'); if (t) { t.value = 'inside_sales'; t.dispatchEvent(new Event('change', { bubbles: true })); } };
    $('sacRoleRights').onclick = () => { st.roleFocus = 'inside_sales'; go('employees', { tab: 'roles' }); };
  };

  IS.workflow = async (el) => {
    const d = await get(`${ISP}/workflow`);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dm = d.details_missing;
    el.innerHTML = `${card('How an enquiry flows', `<ol class="scc-steps">${d.steps.map((s) => `<li><b>${esc(s.label)}</b><span>${esc(s.rule)}</span></li>`).join('')}</ol>`)}
      <div class="scc-grid2">
      ${card('Required fields', `<dl class="scc-dl"><dt>Always</dt><dd>${esc(d.required_fields.always.join(', '))}</dd><dt>Before assignment</dt><dd>${esc(d.required_fields.before_assignment.join(', '))}</dd></dl><p class="scc-muted">Validation cannot be switched off here. An enquiry without a product or city is no longer held: it is assigned on what was given or waits in the Inside Sales Action Queue.</p>`)}
      ${card('Missing-details hold (retired)', `<p>Retired on 23 Dec 2026 (Inside Sales Batch C): new enquiries are no longer held for missing details and the 5-minute check no longer runs, so there is nothing to set here.</p><p class="scc-muted">Older records still waiting: <b>${num(dm.waiting != null ? dm.waiting : 0)}</b>. Inside Sales finds them under Dashboard › Other queues › Older records: missing details, where they can still be completed or assigned.</p>`)}
      </div>
      <div class="scc-grid2">
      ${card('Duplicate checking', table(['Match on', 'What happens'], d.duplicate_rules.map((r) => `<tr><td>${esc(r.match)}</td><td>${esc(r.action)}</td></tr>`)) + `<p class="scc-muted">Held for review now: <b>${num(d.held_duplicates)}</b>. Reviews so far: ${d.duplicate_counts.map((x) => `${esc(x.status)} ${num(x.n)}`).join(' · ') || 'none'}. Nothing is ever deleted or merged automatically.</p>
        <form id="sacDupF" class="scc-form"><label class="scc-check"><input type="checkbox" name="hold"${d.intake_policy.duplicate.hold_before_assignment ? ' checked' : ''}> Hold a possible duplicate before assignment until Inside Sales decides</label>
        <label class="scc-field"><span>Look back this many days for an open enquiry from the same customer (1 to 365)</span><input type="number" name="days" min="1" max="365" step="1" value="${esc(d.intake_policy.duplicate.window_days)}" required></label>
        <label class="scc-field"><span>The same submission delivered again within this many hours is a repeat delivery and is not recorded again (1 to 168)</span><input type="number" name="hours" min="1" max="168" step="1" value="${esc(d.intake_policy.duplicate.replay_window_hours)}" required></label>
        <button class="btn btn-primary btn-sm">Save duplicate rules</button></form>`)}
      ${card('Location verification', `<dl class="scc-dl"><dt>Verified cities</dt><dd>${num(d.location_rules.verified_cities)}</dd><dt>Operating states</dt><dd>${num(d.location_rules.states)}</dd><dt>Location updates waiting for review</dt><dd>${num(d.location_rules.pending_imports)}</dd></dl><p><button type="button" class="scc-link" data-ps-go="coverage">Manage locations in Location & Coverage →</button></p>`)}
      </div>
      <div class="scc-grid2">
      ${card('Invalid enquiry review', `<p>Allowed reasons: ${esc(d.invalid_reasons.map((x) => x.replace(/_/g, ' ')).join(', '))}.</p><p class="scc-muted">A reason is always required. The flag can be reversed and never deletes the enquiry or changes its qualification.</p><p>Correction sources: ${esc(d.correction_sources.map((x) => x.replace(/_/g, ' ')).join(', '))}.</p>`)}
      ${card('Permitted status changes', table(['From', 'May move to'], d.statuses.map((s) => `<tr><td>${esc(s)}</td><td>${esc((d.transitions[s] || []).join(', ') || 'No further change')}</td></tr>`)) + '<p class="scc-muted">Checked by the server on every status change.</p>')}
      </div>`;
    el.querySelectorAll('[data-ps-go]').forEach((b) => b.addEventListener('click', () => { st.ps = b.dataset.psGo; saveState(); render(); }));
    $('sacDupF').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget.elements; const p = d.intake_policy;
      const body = { duplicate: { hold_before_assignment: f.hold.checked, window_days: Number(f.days.value), replay_window_hours: Number(f.hours.value) },
        routing: { unclear_to_review: p.routing.unclear_to_review, service_keywords: p.routing.service_keywords, amc_keywords: p.routing.amc_keywords } };
      if (await save('/settings/inside-sales-intake-policy', 'PUT', body, 'Duplicate rules')) render();
    };
  };

  IS.coverage = async (el) => {
    const [d, master] = await Promise.all([get(`${ISP}/coverage`), get('/admin/locations/import-queue?status=pending')]);
    const m = d.master;
    const covText = (u) => (u.states.length ? u.states.map((s) => `<b>${esc(s.state)}</b>: ${s.all_cities ? 'All Cities' : esc(s.cities.join(', ') || 'no city chosen')}`).join('<br>') : '<span class="scc-error">No coverage — receives no enquiries</span>');
    el.innerHTML = `<div class="scc-kpis">${kpi('states', 'Operating states', m.states.length)}${kpi('cities', 'Verified cities', m.verified_cities)}${kpi('aliases', 'Spelling variations', m.aliases)}${kpi('pins', 'PIN codes', m.pins)}${kpi('pending', 'Location updates to review', m.pending_imports, '', m.pending_imports ? 'amber' : '')}</div>
      ${card('Sales Engineer coverage', `<p class="scc-muted">${esc(d.note)} Coverage decides who can receive an enquiry. Open an engineer to change it.</p>` +
        table(['Sales Engineer', 'Account', 'Availability', 'States and cities', 'Products', 'Open enquiries', ''], d.engineers.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.migration_issues ? `<div>${chip(`${u.migration_issues} old value(s) to review`, 'amber')}</div>` : ''}</td><td>${u.is_active ? chip('Active', 'green') : chip('Inactive', 'grey')}</td><td>${esc(u.availability_status || 'Active')}</td><td>${covText(u)}</td><td>${u.all_products ? 'All products' : esc(u.product_families.join(', ') || 'None')}</td><td>${num(u.open_enquiries)}</td><td><button type="button" class="btn btn-ghost btn-xs" data-edit-user="${u.id}">Edit coverage</button></td></tr>`), 'No Sales Engineers.'))}
      <div class="scc-grid2">
        ${card('Verified cities by state', table(['State', 'Verified cities'], m.cities_by_state.map((r) => `<tr><td>${esc(r.state)}</td><td>${num(r.n)}</td></tr>`)))}
        ${card('Location verification', `<p>${d.verification.map((v) => `${esc(v.status.replace(/_/g, ' '))}: <b>${num(v.n)}</b>`).join(' · ') || 'No location checks yet.'}</p>` + table(['Enquiry', 'Captured as', 'Why', 'Status'], d.recent_verifications.map((v) => `<tr><td>${esc(v.lead_id)}<div class="scc-muted">${esc(v.company || v.name || '')}</div></td><td>${esc([v.original_city, v.original_state].filter(Boolean).join(', ') || '—')}</td><td>${esc(v.reason)}</td><td>${esc(v.status.replace(/_/g, ' '))}</td></tr>`), 'Nothing waiting.') + '<p><button type="button" class="scc-link" id="sacLocQueue">Open the Location Verification queue →</button></p><p class="scc-muted">The customer\'s original city and state are always kept.</p>')}
      </div>
      ${card('Add a city or spelling variation', `<p class="scc-muted">From a reviewed source. A new row is not used for assignment until it is approved below.</p>
        <form id="sacLocF" class="scc-form scc-form-grid"><label class="scc-field"><span>State</span><select name="state" required>${m.states.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
        <label class="scc-field"><span>District</span><input name="district" maxlength="80"></label><label class="scc-field"><span>City</span><input name="city" required minlength="2" maxlength="80"></label>
        <label class="scc-field"><span>Spelling variations (comma separated)</span><input name="aliases" maxlength="400"></label><label class="scc-field"><span>PIN codes (comma separated)</span><input name="pins" maxlength="700" pattern="[0-9, ]*"></label>
        <label class="scc-field"><span>Source</span><input name="source" required minlength="4" maxlength="240" placeholder="e.g. India Post PIN directory, Dec 2026"></label><label class="scc-field"><span>Source last updated</span><input type="date" name="last_updated" required value="${istToday()}"></label>
        <div><button class="btn btn-primary btn-sm">Send for review</button></div></form>` +
        `<h3 class="scc-h3">Waiting for review (${num(master.items.length)})</h3>` + table(['City', 'Variations', 'PINs', 'Source', 'Sent by', ''], master.items.map((x) => `<tr><td><b>${esc(x.city)}</b>, ${esc(x.state)}<div class="scc-muted">${esc(x.district || '')}</div></td><td>${esc(x.aliases.join(', ') || '—')}</td><td>${esc(x.pincodes.join(', ') || '—')}</td><td>${esc(x.source)}<div class="scc-muted">${esc(x.last_updated)}</div></td><td>${esc(x.imported_by_name || '')}</td><td><button type="button" class="btn btn-primary btn-xs" data-loc-decide="approve" data-id="${x.id}">Approve</button> <button type="button" class="btn btn-ghost btn-xs" data-loc-decide="reject" data-id="${x.id}">Reject</button></td></tr>`), 'Nothing waiting for review.'))}`;
    el.querySelectorAll('[data-edit-user]').forEach((b) => b.addEventListener('click', () => window.openUserModal && window.openUserModal(Number(b.dataset.editUser))));
    $('sacLocQueue').onclick = () => openDesk('location', {});
    const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
    $('sacLocF').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget.elements;
      const entry = { state: f.state.value, district: f.district.value, city: f.city.value, aliases: list(f.aliases.value), pincodes: list(f.pins.value), source: f.source.value, last_updated: f.last_updated.value };
      if (await save('/admin/locations/import-queue', 'POST', { entries: [entry] }, `Location update for ${entry.city}`)) render();
    };
    el.querySelectorAll('[data-loc-decide]').forEach((b) => b.addEventListener('click', async () => {
      const decision = b.dataset.locDecide; const reason = await askReason(`${decision === 'approve' ? 'Approving' : 'Rejecting'} this location update`);
      if (!reason) return;
      try { await window.api(`/admin/locations/import-queue/${b.dataset.id}/review`, { method: 'POST', body: { decision, reason }, headers: reasonHeaders(reason) }); flash(`Location update ${decision === 'approve' ? 'approved and added to the verified list' : 'rejected'}.`, 'ok'); render(); }
      catch (er) { flash(`Not saved: ${er.message}`, 'error'); }
    }));
  };

  IS.assignment = async (el) => {
    const [d, opts] = await Promise.all([get(`${ISP}/assignment`), get('/admin/locations/master').catch(() => ({ options: { states: [], cities_by_state: {} } }))]);
    const o = opts.options || { states: [], cities_by_state: {} };
    el.innerHTML = `${card('How the assignment service chooses', `<ol class="scc-steps">${d.order.map((x) => `<li><b>${esc(x)}</b></li>`).join('')}</ol>
        <p class="scc-muted">Only Sales Engineers whose state, city and product coverage match, who are checked in today (India time) and Active, are considered. There is no fallback to engineers who have not checked in. GPS, maps, distance and base city never widen coverage. If nobody is eligible, the enquiry stays unassigned with the reason, managers are alerted, and it is retried as soon as someone checks in. Checking out never takes enquiries away.</p>
        <p class="scc-muted">There is no workload cap: a busy engineer is never skipped, the lowest workload simply goes first.</p>`)}
      ${card('Missing city or machine (startup rules)', `<form id="sacFallbackF" class="scc-form">
        <label class="scc-check"><input type="checkbox" name="fallback" id="sacFallback"${d.rules.state_level_fallback ? ' checked' : ''}> <b>Allow State-Level Fallback When City Is Unknown</b></label>
        <p class="scc-muted">On: an enquiry with a verified state but no city goes to the eligible engineer with the lowest workload anywhere in that state, including engineers who cover specific cities. Product / general-enquiry eligibility, check-in and availability still apply. A known city always keeps normal city coverage.<br>Off: only engineers with All Cities for that state can receive it; otherwise it waits in Unassigned with the reason.</p>
        <p class="scc-muted">Engineers who accept <b>Not Sure / Need Guidance</b> and <b>Others — Machine Not Listed</b> enquiries: <b>${esc(d.engineers.filter((u) => u.accepts_general).map((u) => u.name).join(', ') || 'none yet')}</b>. Change this per engineer with Edit coverage (Coverage page).</p>
        <div><button class="btn btn-primary btn-sm">Save</button></div></form>`)}
      ${(() => { const c = d.calls || {}; const L = c.retry_ladder || {}; return card('Unanswered calls: retries and hand-over', `<form id="sacCallsF" class="scc-form">
        <p class="scc-muted">These rules apply to the Sales Engineer's calls on an enquiry (Inside Sales never calls). They set the automatic next try, when another engineer takes over, and when closing is proposed.</p>
        <div class="scc-row"><label class="scc-field"><span>Next try after an unanswered call (hours, 1 to 48; used when the ladder is off)</span><input type="number" name="retry" min="1" max="48" step="1" value="${esc(c.no_answer_retry_hours)}" class="scc-input-sm" required></label>
        <label class="scc-check"><input type="checkbox" name="hand"${c.no_answer_handover_enabled ? ' checked' : ''}> Hand the enquiry to another eligible engineer after repeated unanswered calls</label></div>
        <div class="scc-row"><label class="scc-field"><span>Hand over after (unanswered calls in a row)</span><input type="number" name="handAfter" min="1" max="20" step="1" value="${esc(c.no_answer_handover_after)}" class="scc-input-sm" required></label>
        <label class="scc-field"><span>Close review after (unanswered calls in a row)</span><input type="number" name="closeAfter" min="2" max="30" step="1" value="${esc(c.no_answer_close_after)}" class="scc-input-sm" required></label>
        <label class="scc-field"><span>At that point</span><select name="closeMode"><option value="propose"${c.no_answer_close_mode !== 'auto' ? ' selected' : ''}>Propose closing (State Head decides)</option><option value="auto"${c.no_answer_close_mode === 'auto' ? ' selected' : ''}>Close as not reachable</option></select></label></div>
        <label class="scc-check"><input type="checkbox" name="ladder"${L.enabled !== false ? ' checked' : ''}> Use the retry ladder (working days and office hours of the engineer)</label>
        <div class="scc-row"><label class="scc-field"><span>1st retry after (working hours)</span><input type="number" name="first" min="0.5" max="24" step="0.5" value="${esc(L.first_after_working_hours)}" class="scc-input-sm" required></label>
        <label class="scc-field"><span>2nd retry: next working day at</span><input type="time" name="second" value="${esc(L.second_time)}" required></label>
        <label class="scc-field"><span>3rd retry: the working day after, at</span><input type="time" name="third" value="${esc(L.third_time)}" required></label></div>
        <div class="scc-row"><label class="scc-field"><span>Later retries every (working days)</span><input type="number" name="every" min="1" max="10" step="1" value="${esc(L.later_every_working_days)}" class="scc-input-sm" required></label>
        <label class="scc-field"><span>Later retry times (HH:MM, comma separated)</span><input name="times" value="${esc((L.later_times || []).join(', '))}" required></label>
        <label class="scc-field"><span>No automatic try after (tries)</span><input type="number" name="max" min="1" max="30" step="1" value="${esc(L.max_auto_tries)}" class="scc-input-sm" required></label></div>
        <p class="scc-muted">The wrong-number pause limit (how often the first-contact clock may wait for a number check) is in SLA, Reminders &amp; Escalation Rules.</p>
        <div><button class="btn btn-primary btn-sm">Save unanswered-call rules</button></div></form>`); })()}
      ${card(`Enquiries held earlier for a missing machine or city (${num((d.held_preview || []).length)})`, `<p class="scc-muted">Preview only: nothing changes until you press Apply. Enquiries that are already assigned are never moved.</p>` +
        table(['Enquiry', 'Would', 'To / why'], (d.held_preview || []).map((x) => `<tr><td>${esc(x.id)}<div class="scc-muted">${esc(x.name || '')}</div></td><td>${x.would === 'assign' ? chip('Be assigned', 'green') : x.would === 'wait' ? chip('Wait for an available engineer', 'amber') : chip('Stay held', 'grey')}</td><td>${esc(x.to ? `${x.to} · ${x.basis || ''}` : x.why || '')}</td></tr>`), 'Nothing is held for a missing machine or city.') +
        ((d.held_preview || []).some((x) => x.would !== 'stay') ? '<p><button type="button" class="btn btn-primary btn-sm" id="sacHeldApply">Apply the revised rules to these enquiries</button></p>' : ''))}
      ${card('Try it: who would get an enquiry now?', `<form id="sacPrevF" class="scc-filters"><label>State<select name="state" required>${o.states.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label><label>City<select name="city"></select></label><label>Product<input name="product" placeholder="Optional, e.g. VFFS or Not Sure"></label><button class="btn btn-primary btn-sm">Check</button></form><div id="sacPrevOut" class="scc-muted">Uses the live rules; nothing is assigned. Leave the city empty to test a missing city.</div>`)}
      ${card(`Check-in today (${esc(d.today || '')})`, `<p class="scc-muted">Who can receive a new enquiry right now. Engineers not receiving are listed with the reason.</p>` +
        table(['State', 'Sales Engineers', 'Can receive now'], (d.check_in_by_state || []).map((r) => `<tr><td>${esc(r.state)}</td><td>${num(r.engineers)}</td><td>${r.receiving ? chip(num(r.receiving), 'green') : chip('Nobody', 'red')}</td></tr>`), 'No Sales Engineers.') +
        table(['Sales Engineer', 'Receiving now', 'Why not'], d.engineers.filter((u) => !u.can_receive_now).map((u) => `<tr><td>${esc(u.name)}<div class="scc-muted">${esc(u.state || '')}</div></td><td>${chip('No', 'amber')}</td><td>${esc(u.not_receiving_reason || '')}</td></tr>`), 'Everyone is checked in and receiving.'))}
      ${card('Eligible Sales Engineers and current workload', table(['Sales Engineer', 'Coverage', 'Account', 'Availability', 'Today', 'Open enquiries', 'Pending calls', 'Last assigned'], d.engineers.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${u.coverage_ready ? esc(u.coverage_states.join(', ')) : chip('Not configured', 'amber')}</td><td>${u.is_active ? chip('Active', 'green') : chip('Inactive', 'grey')}</td><td>${esc(u.availability)}</td><td>${esc(u.attendance_today ? u.attendance_today.replace(/_/g, ' ') : '—')}</td><td>${num(u.open_enquiries)}</td><td>${num(u.pending_calls)}</td><td>${esc(when(u.last_assigned_at))}</td></tr>`)))}
      <div class="scc-grid2">
        ${card(`Waiting for assignment (${num(d.unassigned.length)})`, table(['Enquiry', 'Where / product', 'Why not assigned'], d.unassigned.map((l) => `<tr><td>${esc(l.id)}<div class="scc-muted">${esc(l.company || l.name || '')}</div></td><td>${esc([l.city, l.state].filter(Boolean).join(', ') || '—')}<div class="scc-muted">${esc(l.product || '')}</div></td><td>${esc(l.assignment_failure_reason || '—')}</td></tr>`), 'Nothing waiting.') + '<p><button type="button" class="scc-link" id="sacUnassignedQ">Assign from the Unassigned queue (reason required) →</button></p>')}
        ${card(`Assignment exceptions (${num(d.exceptions.length)})`, table(['Enquiry', 'Owner', 'Reason', 'Since'], d.exceptions.map((x) => `<tr><td>${esc(x.lead_id)}</td><td>${esc(x.owner || '')}</td><td>${esc(x.reason)}</td><td>${esc(when(x.created_at))}</td></tr>`), 'No open exceptions.') + '<p><button type="button" class="scc-link" id="sacExcQ">Open the Assignment Exceptions queue →</button></p>')}
      </div>
      ${card(`Assignment history (latest ${num(d.history.length)})`, table(['When', 'Enquiry', 'From', 'To', 'How', 'By', 'Reason'], d.history.map((h, i) => `<tr${i >= 15 ? ' class="scc-more" hidden' : ''}><td>${esc(when(h.created_at))}</td><td>${esc(h.lead_id)}</td><td>${esc(h.previous_owner || 'Unassigned')}</td><td>${esc(h.new_owner || 'Unassigned')}</td><td>${esc(h.method === 'auto' ? 'Automatic' : h.method === 'manual' ? 'Manual' : h.method)}</td><td>${esc(h.actor || 'System')}</td><td title="${esc(h.detail || '')}">${esc(h.reason_label || h.detail || ASSIGN_REASON[h.reason] || h.reason || '—')}</td></tr>`), 'No assignments yet.') + (d.history.length > 15 ? '<p><button type="button" class="scc-link" id="sacHistMore">Show all</button></p>' : ''))}`;
    // 10 Dec 2026: the full list made this page ~7,000 px tall; show 15 and let the admin open the rest.
    if ($('sacHistMore')) $('sacHistMore').onclick = (e) => { el.querySelectorAll('tr.scc-more').forEach((r) => { r.hidden = false; }); e.currentTarget.remove(); };
    const citySel = () => { const f = $('sacPrevF'); const list = o.cities_by_state[f.elements.state.value] || []; f.elements.city.innerHTML = '<option value="">City not provided</option>' + list.map((c) => `<option>${esc(c)}</option>`).join(''); };
    $('sacCallsF').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget.elements;
      const body = { no_answer_retry_hours: Number(f.retry.value), no_answer_handover_enabled: f.hand.checked, no_answer_handover_after: Number(f.handAfter.value), no_answer_close_after: Number(f.closeAfter.value),
        no_answer_close_mode: f.closeMode.value, retry_ladder: { enabled: f.ladder.checked, first_after_working_hours: Number(f.first.value), second_time: f.second.value, third_time: f.third.value,
          later_every_working_days: Number(f.every.value), later_times: f.times.value.split(',').map((x) => x.trim()).filter(Boolean), max_auto_tries: Number(f.max.value) } };
      if (await save('/settings/assignment-rules', 'PATCH', body, 'Unanswered-call rules')) render();
    };
    $('sacFallbackF').onsubmit = async (e) => {
      e.preventDefault(); const on = $('sacFallback').checked;
      if (on === (d.rules.state_level_fallback === true)) { flash('No change to save.', 'info'); return; }
      const reason = await askReason(`${on ? 'Switching on' : 'Switching off'} the state-level fallback`); if (!reason) { flash('Not saved: no reason given.', 'warn'); return; }
      try { await window.api('/settings/assignment-rules', { method: 'PATCH', body: { state_level_fallback: on, reason }, headers: reasonHeaders(reason) }); flash(`State-level fallback ${on ? 'switched on' : 'switched off'}. Recorded in the audit log.`, 'ok'); render(); }
      catch (er) { flash(`Not saved: ${er.message}`, 'error'); }
    };
    if ($('sacHeldApply')) $('sacHeldApply').onclick = async () => {
      const reason = await askReason('Re-evaluating enquiries held for a missing machine or city'); if (!reason) return;
      try { const r = await window.api('/settings/assignment-rules/reevaluate-held', { method: 'POST', body: { reason, confirm: true }, headers: reasonHeaders(reason) }); flash(`${r.assigned} enquir${r.assigned === 1 ? 'y was' : 'ies were'} assigned. The rest wait for an available engineer.`, 'ok'); render(); }
      catch (er) { flash(`Not applied: ${er.message}`, 'error'); }
    };
    $('sacPrevF').elements.state.onchange = citySel; citySel();
    $('sacPrevF').onsubmit = async (e) => { e.preventDefault(); const r = await get(`${ISP}/assignment/preview?${qsOf(readFilters(e.currentTarget))}`).catch((er) => ({ result: er.message })); $('sacPrevOut').innerHTML = `<p><b>${esc(r.result)}</b></p>${r.eligible ? `<p class="scc-muted">Eligible: ${esc(r.eligible.map((x) => x.name).join(', ') || 'none')}</p>` : ''}`; };
    $('sacUnassignedQ').onclick = () => openDesk('unassigned', {});
    $('sacExcQ').onclick = () => openDesk('assignment_exceptions', {});
  };

  // 13 Dec 2026 (owner brief "Automatic reminders, escalations and administration"): deadline, reminders, the escalation
  // ladder (Sales Manager -> State Head -> Super Admin, waits, fallbacks), working hours / holidays and manual-action rights
  // (public/js/first-contact-ui.js, reason + audit on save), plus the unresolved escalations with the final Super Admin level.
  IS.sla = async (el) => {
    const d = await get(`${ISP}/sla?${qsOf({ from: daysAgo(29), to: istToday() })}`);
    const r = d.report || {};
    const avg = r.average_first_contact_ms == null ? '—' : `${Math.round(r.average_first_contact_ms / 60000)} min`;
    el.innerHTML = `<div id="sacFcRules"></div>
      ${card('Unresolved escalations', '<div id="sacFcUnres"></div>')}
      <div class="scc-kpis">${kpi('a', 'Assigned (30 days)', r.total_assigned)}${kpi('w', 'Contacted in time', r.contacted_within_sla)}${kpi('l', 'Contacted late', r.contacted_after_sla, '', r.contacted_after_sla ? 'amber' : '')}${kpi('o', 'Still overdue', r.still_overdue, '', r.still_overdue ? 'red' : '')}<div class="scc-kpi"><span class="scc-kpi-label">Average time to first contact</span><span class="scc-kpi-value">${esc(avg)}</span></div></div>
      ${card('Performance by Sales Engineer (last 30 days)', table(['Sales Engineer', 'Assigned', 'In time', 'Late', 'Overdue'], Object.values(r.by_employee || {}).map((x) => `<tr><td>${esc(x.employee)}</td><td>${num(x.assigned)}</td><td>${num(x.within_sla)}</td><td>${num(x.after_sla)}</td><td>${num(x.overdue)}</td></tr>`), 'No assignments in the last 30 days.'))}`;
    if (typeof window.fcSlaRules === 'function') window.fcSlaRules($('sacFcRules'), { onSaved: () => render() });
    if (typeof window.fcFollowups === 'function') window.fcFollowups($('sacFcUnres'), { title: 'Unresolved escalations', sub: 'Enquiries whose first contact is overdue, highest level first. Filter "Level 3 – Super Admin" for the final level.', tab: 'overdue', compact: true });
  };

  IS.sources = async (el) => {
    const [d, list] = await Promise.all([get(`${ISP}/sources`), get('/settings/enquiry-sources')]);
    el.innerHTML = `<p class="scc-note">${esc(d.note)}</p>
      ${card('Enquiry sources', table(['Source', 'Status', 'Last successful delivery', 'Enquiries recorded (history)', 'Last failure', 'Open failures', 'Retrying', 'Recovered', 'Field mapping'], d.sources.map((x) => `<tr><td><b>${esc(x.label)}</b><div class="scc-muted">${esc(x.detail)}</div>${x.raw_sources.length ? `<div class="scc-muted">Recorded as: ${esc(x.raw_sources.join(', '))}</div>` : ''}</td><td>${intChip(x)}${x.can_switch ? `<div>${switchBtn(x)}</div>` : ''}</td><td>${x.last_success_at ? esc(when(x.last_success_at)) : '—'}</td><td>${x.enquiries ? `${num(x.enquiries)}<div class="scc-muted">last ${esc(when(x.last_received_at))}</div>` : '0'}</td><td>${x.last_failure_at ? `${esc(when(x.last_failure_at))}<div class="scc-muted">${esc(short(x.last_failure_reason))}</div>` : '—'}</td><td>${x.open_failures ? chip(num(x.open_failures), 'red') : '0'}</td><td>${num(x.retrying)}</td><td>${num(x.recovered)}</td><td class="scc-muted">${esc(x.field_mapping)}</td></tr>`)) +
        '<p><button type="button" class="scc-link" id="sacFailedQ">Open the Failed Captures queue →</button> · <button type="button" class="scc-link" id="sacIntegr">Connection settings (Integrations) →</button></p>')}
      ${card('Source list and response time', `<p class="scc-muted">Switch a source off to stop offering it on the New Enquiry screen; sources are never deleted. The response time is the first-contact deadline for that source, unless a company-wide time is set below or First Contact SLA sets one deadline for all sources.${list.global_default_hours ? ` <b>A company-wide time of ${esc(list.global_default_hours)} h is set, so the times in this list are not used now.</b>` : ''}</p>
        <form id="sacSrcF">${table(['Source', 'In use', 'Response time (hours)'], list.sources.map((s, i) => `<tr><td>${esc(s.name)}</td><td><input type="checkbox" data-src-active="${i}"${s.active ? ' checked' : ''} aria-label="${esc(s.name)} in use"></td><td><input type="number" min="0.1" max="168" step="0.1" data-src-hours="${i}" value="${esc(s.sla_hours)}" aria-label="${esc(s.name)} response hours" class="scc-input-sm"></td></tr>`))}
          <div class="scc-row"><label class="scc-field"><span>Add a source (optional)</span><input name="newsrc" maxlength="60" placeholder="e.g. TradeIndia"></label><label class="scc-field"><span>Its response time (hours)</span><input type="number" name="newhours" min="0.1" max="168" step="0.1" value="${esc(list.global_default_hours || 2)}" class="scc-input-sm"></label></div>
          <button class="btn btn-primary btn-sm">Save sources</button></form>
        <form id="sacDefSlaF" class="scc-form scc-row"><label class="scc-field"><span>Company-wide response time (hours, 0.1 to 168). When set it replaces every source's own time above. Leave empty and save to use each source's own time.</span><input type="number" name="hours" min="0.1" max="168" step="0.1" value="${esc(list.global_default_hours || '')}" class="scc-input-sm"></label><div><button class="btn btn-ghost btn-sm">Save company-wide time</button></div></form>`)}`;
    bindSwitches(el);
    $('sacFailedQ').onclick = () => openDesk('failed', {});
    $('sacIntegr').onclick = () => go('integrations', { tab: 'gateways' });
    $('sacSrcF').onsubmit = async (e) => {
      e.preventDefault();
      const sources = list.sources.map((s, i) => ({ name: s.name, active: e.currentTarget.querySelector(`[data-src-active="${i}"]`).checked, sla_hours: Number(e.currentTarget.querySelector(`[data-src-hours="${i}"]`).value) }));
      const add = e.currentTarget.elements.newsrc.value.trim();
      if (add) {
        if (sources.some((x) => x.name.toLowerCase() === add.toLowerCase())) { flash(`"${add}" is already in the list.`, 'warn'); return; }
        sources.push({ name: add, active: true, sla_hours: Number(e.currentTarget.elements.newhours.value) || 2 });
      }
      if (await save('/settings/enquiry-sources', 'PUT', { sources }, 'Enquiry sources')) render();
    };
    // The old Lead SLA editor's "Default Response Time" (10 Dec 2026: kept, same endpoint).
    $('sacDefSlaF').onsubmit = async (e) => { e.preventDefault(); const v = e.currentTarget.elements.hours.value.trim(); if (await save('/settings/default-lead-sla', 'PATCH', { hours: v === '' ? null : Number(v) }, 'Company-wide response time')) render(); };
  };

  IS.routing = async (el) => {
    const d = await get(`${ISP}/routing`);
    const sr = d.service_rules || {};
    el.innerHTML = `${card('Sales, Service and AMC stay separate', table(['Category', 'Handled by', 'Inside Sales'], d.separation.map((x) => `<tr><td><b>${esc(x.category)}</b></td><td>${esc(x.handled_by)}</td><td>${esc(x.inside_sales)}</td></tr>`)))}
      <div class="scc-kpis">${kpi('open', 'Open service complaints', d.complaints && d.complaints.open)}${kpi('un', 'Without an engineer', d.complaints && d.complaints.unassigned, '', d.complaints && d.complaints.unassigned ? 'amber' : '')}${kpi('od', 'Past service response time', d.complaints && d.complaints.overdue, '', d.complaints && d.complaints.overdue ? 'red' : '')}${kpi('amc', 'AMC requests waiting', d.amc && d.amc.pending)}</div>
      <div class="scc-grid2">
        ${card('Service complaint routing (current rules)', `<dl class="scc-dl"><dt>Method</dt><dd>${esc(sr.method === 'workload' ? 'Least busy Service Engineer in the state' : sr.method || '—')}</dd><dt>Urgent complaints assigned automatically</dt><dd>${sr.auto_assign_urgent ? 'Yes' : 'No'}</dd><dt>Other city in the state if none local</dt><dd>${sr.allow_cross_city_fallback ? 'Yes' : 'No'}</dd><dt>Response time</dt><dd>${esc(d.service_sla_hours)} hours</dd></dl><p class="scc-muted">Edited with the Service Manager panel's settings.</p><p><button type="button" class="scc-link" id="sacSvcRules">Open Service Manager → Existing settings →</button></p>`)}
        ${card('Inside Sales rights on service and AMC', table(['Module', 'Allowed actions'], [['Service tickets', d.inside_sales_rights.service_tickets], ['AMC management', d.inside_sales_rights.amc_management], ['Service engineer assignment', d.inside_sales_rights.service_assignment]].map(([l, a]) => `<tr><td>${esc(l)}</td><td>${actionLetters(a)}</td></tr>`)) + '<p class="scc-muted">Inside Sales cannot diagnose, close service jobs or approve AMC contracts.</p>')}
      </div>
      ${card('Request type at intake (every source)', `<p class="scc-muted">Applies to Google Ads, Meta, website, WhatsApp, IndiaMART, JustDial, e-mail, chatbot, import, manual entry and other sources. Dealer portal enquiries are always sales. Service always goes to the Service Desk and AMC always to the AMC Coordinator Desk; these two cannot be switched off. A type chosen by the person entering the enquiry always wins.</p>
        <div class="scc-kpis">${kpi('tc', 'Waiting to be confirmed', d.intake_counts && d.intake_counts.to_confirm, '', d.intake_counts && d.intake_counts.to_confirm ? 'amber' : '')}${kpi('sv', 'Sent to the Service Desk', d.intake_counts && d.intake_counts.service_from_intake)}${kpi('am', 'Sent to the AMC desk', d.intake_counts && d.intake_counts.amc_from_intake)}</div>
        <form id="sacRouteF" class="scc-form"><label class="scc-check"><input type="checkbox" name="unclear"${d.intake_policy.routing.unclear_to_review ? ' checked' : ''}> When a request is not clear (for example a machine enquiry that also reports a breakdown), hold it for Inside Sales to confirm instead of treating it as sales</label>
        <label class="scc-field"><span>Words that mean a service request (comma separated)</span><textarea name="svc" rows="2" maxlength="1200">${esc(d.intake_policy.routing.service_keywords.join(', '))}</textarea></label>
        <label class="scc-field"><span>Words that mean an AMC request (comma separated)</span><textarea name="amc" rows="2" maxlength="1200">${esc(d.intake_policy.routing.amc_keywords.join(', '))}</textarea></label>
        <button class="btn btn-primary btn-sm">Save routing words</button></form>
        <p><button type="button" class="scc-link" id="sacRouteQ">Open "Request type to confirm" →</button></p>`)}
      <p><button type="button" class="scc-link" id="sacSvcQ">Open service complaints received →</button> · <button type="button" class="scc-link" id="sacAmcQ">Open AMC requests received →</button></p>`;
    $('sacRouteQ').onclick = () => openDesk('routing', {});
    $('sacRouteF').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget.elements; const p = d.intake_policy;
      const words = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
      const body = { duplicate: p.duplicate, routing: { unclear_to_review: f.unclear.checked, service_keywords: words(f.svc.value), amc_keywords: words(f.amc.value) } };
      if (await save('/settings/inside-sales-intake-policy', 'PUT', body, 'Request-type routing')) render();
    };
    $('sacSvcRules').onclick = () => go('panels', { panel: '2-8', ps: 'status' });
    $('sacSvcQ').onclick = () => openDesk('service', {});
    $('sacAmcQ').onclick = () => openDesk('amc', {});
  };

  IS.exceptions = async (el) => {
    const d = await get(`${ISP}/exceptions`);
    el.innerHTML = card('Exception queues', `<p class="scc-muted">These are the Enquiry Desk's own queues; each opens with its filters, status, owner, reason and history.</p>` +
      table(['Queue', 'Waiting', 'Who handles it', ''], d.queues.map((q) => `<tr><td><b>${esc(q.label)}</b></td><td>${q.count ? chip(num(q.count), q.count ? 'amber' : 'grey') : '0'}</td><td>${esc(q.owner)}</td><td><button type="button" class="btn btn-ghost btn-xs" data-q="${esc(q.key)}">Open</button></td></tr>`)));
    const x = d.escalation; const cfg = x.config; const RL = x.role_labels;
    const national = ['sales_head', 'sales_director', 'crm_admin', 'super_admin'];
    const levelRow = (t, i, lv) => `<div class="scc-row scc-esc-level"><label class="scc-field"><span>Level ${i + 1}: minutes after the deadline</span><input type="number" min="0" max="43200" step="1" data-lv-after="${t}:${i}" value="${lv ? esc(lv.after_minutes) : ''}" placeholder="${i ? 'leave empty for none' : '0'}"></label>
      <div class="scc-checks">${x.roles.map((r) => `<label><input type="checkbox" data-lv-role="${t}:${i}" value="${r}"${lv && lv.roles.includes(r) ? ' checked' : ''}> ${esc(RL[r])}</label>`).join('')}</div></div>`;
    const ruleForm = (t) => { const r = cfg.rules[t]; return `<details class="scc-esc-rule"><summary><b>${esc(x.types[t])}</b> — ${r.enabled ? `deadline ${num(r.deadline_minutes)} min, reminder ${num(r.reminder_minutes)} min before, ${r.levels.length} level(s): ${esc(r.levels.map((lv) => lv.roles.map((ro) => RL[ro]).join(' + ')).join(' → '))}` : 'off'}</summary>
      <label class="scc-check"><input type="checkbox" data-en="${t}"${r.enabled ? ' checked' : ''}> Escalate this exception</label>
      <div class="scc-row"><label class="scc-field"><span>Resolve within (minutes after it appears)</span><input type="number" min="0" max="43200" step="1" data-dl="${t}" value="${esc(r.deadline_minutes)}"></label>
      <label class="scc-field"><span>Remind Inside Sales this many minutes before (0 = no reminder)</span><input type="number" min="0" max="43200" step="1" data-rm="${t}" value="${esc(r.reminder_minutes)}"></label></div>
      ${[0, 1, 2].map((i) => levelRow(t, i, r.levels[i])).join('')}</details>`; };
    el.insertAdjacentHTML('beforeend', `${card('Escalation rules', `<p class="scc-muted">Each exception is reminded, then escalated level by level until it is resolved. When it leaves its queue the escalation stops; the history is kept. Each person is told once per level. State roles are told only about their own state.</p>
      <form id="sacEscF" class="scc-form"><div class="scc-row"><label class="scc-field"><span>Exceptions without a known state go to</span><select name="central">${national.map((r) => `<option value="${r}"${cfg.unknown_state_role === r ? ' selected' : ''}>${esc(RL[r])}</option>`).join('')}</select></label>
      <label class="scc-field"><span>Technical failures (integration errors) go to</span><select name="technical">${national.map((r) => `<option value="${r}"${cfg.technical_role === r ? ' selected' : ''}>${esc(RL[r])}</option>`).join('')}</select></label></div>
      ${Object.keys(x.types).filter((t) => !(cfg.own_ladder || {})[t]).map(ruleForm).join('')}
      ${Object.keys(cfg.own_ladder || {}).map((t) => `<p class="scc-muted" data-own-ladder="${esc(t)}"><b>${esc(x.types[t])}</b> is escalated by its own ladder: ${esc(cfg.own_ladder[t])}. <button type="button" class="scc-link" data-go-sla>Open it →</button></p>`).join('')}
      <button class="btn btn-primary btn-sm">Save escalation rules</button></form>`)}
      ${card(`Open escalations (${num(x.open.length)}) · resolved in the last 7 days: ${num(x.resolved_7d)}`, table(['Exception', 'Item', 'State', 'Level', 'Since', 'History'], x.open.map((e) => `<tr><td>${esc(e.type_label)}${e.manual ? ` ${chip('manual', 'blue')}` : ''}${e.technical ? ` ${chip('technical', 'grey')}` : ''}</td><td>${esc(e.summary)}</td><td>${esc(e.state || 'Unknown')}</td><td>${e.level ? chip(`Level ${num(e.level)}`, 'amber') : 'Not yet'}</td><td>${esc(when(e.opened_at))}</td><td class="scc-muted">${esc(e.events.filter((v) => v.event !== 'opened').slice(-4).map((v) => `${v.event}${v.level ? ` L${v.level}` : ''}${v.recipient ? ` → ${v.recipient}` : ''}${v.actor ? ` by ${v.actor}` : ''}`).join('; ') || '—')}</td></tr>`), 'Nothing is escalated now.'))}`);
    $('sacEscF').onsubmit = async (e) => {
      e.preventDefault(); const fm = e.currentTarget; const rules = {};
      for (const t of Object.keys(x.types).filter((k) => !(cfg.own_ladder || {})[k])) {
        const levels = [0, 1, 2].map((i) => ({ after: fm.querySelector(`[data-lv-after="${t}:${i}"]`).value.trim(), roles: [...fm.querySelectorAll(`[data-lv-role="${t}:${i}"]:checked`)].map((c) => c.value) }))
          .filter((lv) => lv.roles.length).map((lv) => ({ after_minutes: Number(lv.after || 0), roles: lv.roles }));
        rules[t] = { enabled: fm.querySelector(`[data-en="${t}"]`).checked, deadline_minutes: Number(fm.querySelector(`[data-dl="${t}"]`).value), reminder_minutes: Number(fm.querySelector(`[data-rm="${t}"]`).value), levels };
      }
      if (await save('/settings/inside-sales-escalation', 'PUT', { unknown_state_role: fm.elements.central.value, technical_role: fm.elements.technical.value, rules }, 'Escalation rules')) render();
    };
    el.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => openDesk(b.dataset.q, {})));
    el.querySelectorAll('[data-go-sla]').forEach((b) => b.addEventListener('click', () => toIS('sla')));
  };

  IS.notifications = async (el) => {
    const [d, all] = await Promise.all([get(`${ISP}/notifications`), get('/notifications/settings')]);
    const types = (all.types || []).filter((t) => d.types.includes(t.type));
    const ds = d.daily_summary;
    el.innerHTML = `${card('Inside Sales alerts', `<p class="scc-muted">Switching an alert off stops it for everyone. Approval and escalation alerts cannot be switched off.</p><form id="sacNotF">${table(['Alert', 'On'], types.map((t) => `<tr><td>${esc(t.label)}${t.mandatory ? ' <span class="scc-muted">(always on)</span>' : ''}</td><td><input type="checkbox" data-type="${esc(t.type)}"${t.enabled ? ' checked' : ''}${t.mandatory ? ' disabled' : ''} aria-label="${esc(t.label)}"></td></tr>`))}<button class="btn btn-primary btn-sm">Save alerts</button></form>`)}
      ${card('SLA reminders and overdue escalation', `<p>Reminders: <b>${esc((d.sla.reminder_minutes_before_deadline || []).map((m) => `${m} min`).join(', ') || 'none')}</b> before the deadline. Overdue escalation: <b>${d.sla.escalate_on_overdue ? esc(((d.sla.escalation || {}).levels || []).filter((l) => l.enabled).map((l) => l.label).join(' → ') || 'owner only') : 'off'}</b>.</p><p><button type="button" class="scc-link" id="sacSlaGo">Change in SLA, Reminders & Escalation Rules →</button></p>`)}
      ${card('Daily Inside Sales summary', `<form id="sacDsF" class="scc-form"><label class="scc-check"><input type="checkbox" name="enabled"${ds.enabled ? ' checked' : ''}> Send a daily summary (yesterday's figures)</label>
        <label class="scc-field"><span>Time (India)</span><input type="time" name="time" value="${esc(ds.time)}" required></label>
        <fieldset class="scc-field"><legend>Channels</legend><div class="scc-checks">${[['in_app', 'In the CRM'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp']].map(([k, l]) => `<label><input type="checkbox" name="ch" value="${k}"${ds.channels.includes(k) ? ' checked' : ''}> ${l}</label>`).join('')}</div></fieldset>
        <fieldset class="scc-field"><legend>Recipients (authorised managers and Inside Sales only)</legend><div class="scc-checks scc-checks-col">${ds.recipients.map((u) => `<label><input type="checkbox" name="rc" value="${u.id}"${ds.recipient_ids.includes(u.id) ? ' checked' : ''}> ${esc(u.name)} <span class="scc-muted">${esc(tierLabel(u.tier))}${u.state ? ` · ${esc(u.state)}` : ''}</span></label>`).join('')}</div></fieldset>
        <button class="btn btn-primary btn-sm">Save summary</button></form>` + `<h3 class="scc-h3">Recent deliveries</h3>` + table(['Date', 'Recipient', 'Channel', 'Result'], d.daily_history.map((h) => `<tr><td>${esc(h.summary_date)}</td><td>${esc(h.recipient_name || h.recipient_id)}</td><td>${esc(h.channel)}</td><td>${esc(h.status)}${h.failure_detail ? `<div class="scc-muted">${esc(h.failure_detail)}</div>` : ''}</td></tr>`), 'No summaries sent yet.'))}
      <p class="scc-muted">${esc(d.gaps.join(' '))}</p>`;
    $('sacSlaGo').onclick = () => { st.ps = 'sla'; saveState(); render(); };
    $('sacNotF').onsubmit = async (e) => {
      e.preventDefault();
      const off = new Set((all.types || []).filter((t) => !t.enabled && !t.mandatory).map((t) => t.type));
      e.currentTarget.querySelectorAll('[data-type]').forEach((x) => { if (x.disabled) return; if (x.checked) off.delete(x.dataset.type); else off.add(x.dataset.type); });
      if (await save('/notifications/settings', 'PUT', { disabled: [...off] }, 'Inside Sales alerts')) render();
    };
    $('sacDsF').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget;
      const body = { enabled: f.elements.enabled.checked, time: f.elements.time.value, channels: [...f.querySelectorAll('[name=ch]:checked')].map((x) => x.value), recipient_ids: [...f.querySelectorAll('[name=rc]:checked')].map((x) => Number(x.value)) };
      if (await save('/enquiry-desk/daily-summary/settings', 'PUT', body, 'Daily summary')) render();
    };
  };

  IS.reports = async (el) => {
    const f = { from: daysAgo(29), to: istToday(), ...(st.isReportF || {}) };
    const d = await get(`/enquiry-desk/reports?${qsOf(f)}`);
    const R = d.reports;
    const two = (rows, a, b, la, lb) => table([la, lb], (rows || []).map((r) => `<tr><td>${esc(r[a])}</td><td>${num(r[b])}</td></tr>`));
    const catSel = `<label>Category<select name="category"><option value="">All</option>${['sales', 'service', 'amc'].map((c) => `<option value="${c}"${c === f.category ? ' selected' : ''}>${c === 'amc' ? 'AMC' : c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></label>`;
    el.innerHTML = `${isFilterForm(d.options, { ...d.filters }, catSel)}
      <p><a class="btn btn-ghost btn-sm" href="/api/enquiry-desk/reports.csv?${esc(qsOf(f))}" download>Download CSV</a> <span class="scc-muted">Same filters. Downloads are recorded in the audit log.</span></p>
      <div class="scc-grid3">
        ${card(`By source (${num(R.enquiries.total)})`, two(R.enquiries.by_source, 'source', 'count', 'Source', 'Enquiries'))}
        ${card('By state', two(R.enquiries.by_state, 'state', 'count', 'State', 'Enquiries'))}
        ${card('By city', two(R.enquiries.by_city, 'city', 'count', 'City', 'Enquiries'))}
      </div>
      ${card('Sales Engineer assignment and workload', table(['Sales Engineer', 'Assigned in period', 'Automatic', 'Manual', 'Open now'], (R.assignments.by_engineer || []).map((x) => `<tr><td>${esc(x.employee)}</td><td>${num(x.assigned)}</td><td>${num(x.automatic)}</td><td>${num(x.manual)}</td><td>${num(x.open)}</td></tr>`)) + `<p class="scc-muted">Waiting for assignment: ${num(R.assignments.unassigned)}</p>`)}
      <div class="scc-grid2">
        ${card('First-contact SLA', `<dl class="scc-dl"><dt>Assigned</dt><dd>${num(R.sla.total_assigned)}</dd><dt>In time</dt><dd>${num(R.sla.contacted_within_sla)}</dd><dt>Late</dt><dd>${num(R.sla.contacted_after_sla)}</dd><dt>Still overdue</dt><dd>${num(R.sla.still_overdue)}</dd></dl>`)}
        ${card('Failed captures and recovery', `<dl class="scc-dl"><dt>Failed</dt><dd>${num(R.failed_captures.total)}</dd><dt>Recovered</dt><dd>${num(R.failed_captures.recovered)}</dd><dt>Still pending</dt><dd>${num(R.failed_captures.pending)}</dd><dt>Retry attempts</dt><dd>${num(R.failed_captures.retry_attempts)}</dd></dl>` + two(R.failed_captures.by_reason, 'reason', 'count', 'Reason', 'Count'))}
        ${card('Duplicate review and location verification', `<dl class="scc-dl"><dt>Possible duplicates open</dt><dd>${num(R.duplicate_verification.possible_duplicates)}</dd><dt>Duplicates reviewed</dt><dd>${num(R.duplicate_verification.reviewed_duplicates)}</dd><dt>Location checks pending</dt><dd>${num(R.duplicate_verification.location_pending)}</dd><dt>Customer details corrected</dt><dd>${num(R.duplicate_verification.corrected_customer_details)}</dd></dl>`)}
        ${card('Service and AMC routing', `<dl class="scc-dl"><dt>Service complaints</dt><dd>${num(R.service_amc.service_complaints)}</dd><dt>Pending</dt><dd>${num(R.service_amc.service_pending)}</dd><dt>Routed to an engineer</dt><dd>${num(R.service_amc.service_routed)}</dd><dt>Overdue</dt><dd>${num(R.service_amc.service_overdue)}</dd><dt>AMC requests</dt><dd>${num(R.service_amc.amc_requests)}</dd><dt>AMC pending</dt><dd>${num(R.service_amc.amc_pending)}</dd></dl>`)}
      </div>
      ${card('By status', two(R.enquiries.by_status, 'status', 'count', 'Status', 'Enquiries'))}`;
    $('sacIsF').onsubmit = (e) => { e.preventDefault(); st.isReportF = readFilters(e.currentTarget); saveState(); render(); };
    $('sacIsF').elements.state.onchange = (e) => { st.isReportF = { ...readFilters(e.target.form), city: '' }; saveState(); render(); };
  };

  IS.activity = async (el) => {
    const cat = st.isActCat || '';
    const d = await get(`${ISP}/activity?${qsOf({ category: cat })}`);
    el.innerHTML = `<form class="scc-filters" id="sacActF"><label>Type of change<select name="category"><option value="">All Inside Sales changes</option>${d.categories.map((c) => `<option${c === cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label><button class="btn btn-primary btn-sm">Show</button></form>` +
      card('Activity and audit history', table(['When', 'Type', 'Action', 'Record', 'By', 'Previous value', 'New value', 'Reason', 'Source'], d.items.map((r) => { const dt = r.details || {}; return `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.category)}</td><td>${esc(String(r.action).replace(/_/g, ' '))}</td><td>${esc(r.entity_id)}</td><td>${esc(r.actor_name || 'System')}</td><td class="scc-val">${esc(short(prevOf(dt)))}</td><td class="scc-val">${esc(short(nextOf(dt)))}</td><td>${esc(dt.reason || '—')}</td><td>${esc(dt.change_source || '—')}</td></tr>`; }), 'No changes recorded yet.'));
    $('sacActF').onsubmit = (e) => { e.preventDefault(); st.isActCat = e.currentTarget.elements.category.value; saveState(); render(); };
  };

  /* ------------------------------------------------------------------ Sales Engineer administration (panel 2.6, 11 Dec 2026) */
  // Read-only pages over the rules the server already enforces; every edit opens the existing guarded editor.
  const SEPP = '/sa-console/panels/2-6';
  const SEP = {};
  const toIS = (section) => { st.panel = '2-7'; st.ps = section; saveState(); render(); };
  SEP.team = async (el) => {
    const d = await get(`${SEPP}/team`);
    const covText = (u) => (u.states.length ? u.states.map((s) => `<b>${esc(s.state)}</b>: ${s.all_cities ? 'All cities' : esc(s.cities.join(', ') || 'no city')}`).join('<br>') : '<span class="scc-error">No coverage</span>');
    const ready = d.engineers.filter((u) => u.receives_new_enquiries).length;
    el.innerHTML = `<div class="scc-kpis">${kpi('se', 'Sales Engineers', d.engineers.length, `${num(d.engineers.filter((u) => u.is_active).length)} active accounts`)}${kpi('ready', 'Receiving new enquiries now', ready, 'checked in, Active, coverage set', ready ? '' : 'amber')}${kpi('nocov', 'Coverage not set', d.engineers.filter((u) => !u.configured && u.is_active).length, '', d.engineers.some((u) => !u.configured && u.is_active) ? 'amber' : '')}</div>
      ${card('Employees, coverage and availability today', `<p class="scc-muted">${esc(d.note)}</p>` + table(['Sales Engineer', 'Account', 'Today', 'Can call', 'Gets new enquiries', 'States and cities', 'Products', 'Open', ''], d.engineers.map((u) => `<tr><td><b>${esc(u.name)}</b><div class="scc-muted">${esc(u.email || '')}</div></td><td>${u.is_active && u.account_status === 'active' ? chip('Active', 'green') : chip(u.account_status || 'Inactive', 'grey')}</td><td>${esc(String(u.attendance).replace(/_/g, ' '))} · ${esc(u.availability_status || 'Active')}</td><td>${u.can_call ? chip('Yes', 'green') : chip('No', 'grey')}</td><td>${u.receives_new_enquiries ? chip('Yes', 'green') : `${chip('No', 'amber')}<div class="scc-muted">${esc(u.not_eligible_reason || '')}</div>`}</td><td>${covText(u)}</td><td>${u.all_products ? 'All products' : esc(u.product_families.join(', ') || 'None')}</td><td>${num(u.open_enquiries)}</td><td><button type="button" class="btn btn-ghost btn-xs" data-edit-user="${u.id}">Edit account &amp; coverage</button></td></tr>`), 'No Sales Engineers.') +
        '<p><button type="button" class="scc-link" id="sacSeRights">Change Sales Engineer role rights →</button></p>')}`;
    el.querySelectorAll('[data-edit-user]').forEach((b) => b.addEventListener('click', () => window.openUserModal && window.openUserModal(Number(b.dataset.editUser))));
    $('sacSeRights').onclick = () => { st.roleFocus = 'sales_engineer'; go('employees', { tab: 'roles' }); };
  };
  // 19 Dec 2026: the same screen the State Head, Branch Head and Sales Manager use, for every state, plus the rules.
  SEP.today = async (el) => { await window.seControl.render(el); };
  SEP.calling = async (el) => {
    const d = await get(`${SEPP}/calling`);
    const esc2 = d.number_to_verify_escalation;
    el.innerHTML = `${card('Calling and availability rules (checked by the server)', table(['Rule', 'Where it is enforced'], d.rules.map((r) => `<tr><td>${esc(r.rule)}</td><td>${esc(r.where)}</td></tr>`)) + (d.calling_roles ? `<p class="scc-muted">Roles that call customers: ${esc(d.calling_roles)}. Inside Sales never calls.</p>` : ''))}
      <div class="scc-grid2">${card('Wrong number escalation', esc2 ? `<dl class="scc-dl"><dt>On</dt><dd>${esc2.enabled ? 'Yes' : 'No'}</dd><dt>Deadline</dt><dd>${num(esc2.deadline_minutes)} minutes</dd><dt>Reminder</dt><dd>${num(esc2.reminder_minutes)} minutes</dd><dt>Levels</dt><dd>${esc2.levels.map((l, i) => `${i + 1}: ${l.roles.join(', ').replace(/_/g, ' ')} after ${l.after_minutes} min`).join('; ')}</dd></dl>` : '<p class="scc-muted">Not configured.</p>')}
      ${card('Change these settings', `<ul class="scc-list">${d.editors.map((x) => `<li><button type="button" class="scc-link" data-go-is="${esc(x.section)}">${esc(x.label)} →</button></li>`).join('')}<li><button type="button" class="scc-link" data-go-settings="1">Call rules, call outcomes, lost reasons, lead scoring →</button></li></ul><p class="scc-muted">Check-in, break and meeting rules come from Attendance; they are not changed here.</p>`)}</div>`;
    el.querySelectorAll('[data-go-is]').forEach((b) => b.addEventListener('click', () => toIS(b.dataset.goIs)));
    el.querySelectorAll('[data-go-settings]').forEach((b) => b.addEventListener('click', () => { st.ps = 'settings'; saveState(); render(); }));
  };
  SEP.sources = async (el) => {
    const d = await get(`${SEPP}/sources`);
    const draft = d.sources.map((s) => ({ ...s }));
    const ENTRY = [['both', 'Automatic and typed in'], ['automatic', 'Automatic only'], ['manual', 'Typed in only']];
    el.innerHTML = card('Enquiry sources: how each may be recorded', `<p class="scc-muted">Automatic only = staff cannot type in an enquiry under this name (the server refuses it). Switched off = not offered and refused when typed in. Source detail required = a typed-in enquiry must say more (for example which exhibition). Integrations and old records are never changed. ${esc(d.keyers_note)}</p>` +
      table(['Source', 'Recorded', 'Active', 'Source detail required', 'Response hours', 'Enquiries'], draft.map((s, i) => `<tr><td><b>${esc(s.name)}</b></td><td><select data-src-entry="${i}" aria-label="How ${esc(s.name)} is recorded">${ENTRY.map(([v, t]) => `<option value="${v}"${s.entry === v ? ' selected' : ''}>${t}</option>`).join('')}</select></td><td><input type="checkbox" data-src-on="${i}"${s.active ? ' checked' : ''} aria-label="${esc(s.name)} active"></td><td><input type="checkbox" data-src-det="${i}"${s.detail_required ? ' checked' : ''} aria-label="${esc(s.name)} needs source detail"></td><td>${num(s.sla_hours)}</td><td>${num(s.enquiries)}</td></tr>`)) +
      '<p><button type="button" class="btn btn-primary btn-sm" id="sacSrcSave">Save source rules</button></p>');
    el.querySelectorAll('[data-src-entry]').forEach((x) => { x.onchange = () => { draft[Number(x.dataset.srcEntry)].entry = x.value; }; });
    el.querySelectorAll('[data-src-on]').forEach((x) => { x.onchange = () => { draft[Number(x.dataset.srcOn)].active = x.checked; }; });
    el.querySelectorAll('[data-src-det]').forEach((x) => { x.onchange = () => { draft[Number(x.dataset.srcDet)].detail_required = x.checked; }; });
    $('sacSrcSave').onclick = async () => { const b = $('sacSrcSave'); if (b.disabled) return; b.disabled = true;
      try { if (await save('/settings/enquiry-sources', 'PUT', { sources: draft.map((s) => ({ name: s.name, active: s.active, sla_hours: Number(s.sla_hours), entry: s.entry, detail_required: s.detail_required })) }, 'Enquiry source rules')) render(); } finally { const b2 = $('sacSrcSave'); if (b2) b2.disabled = false; } };
  };
  SEP.commercial = async (el) => {
    const d = await get(`${SEPP}/commercial`);
    const e = d.effective;
    el.innerHTML = `<div class="scc-kpis">${kpi('self', 'Sales Engineer may give', e.sales_engineer_self_pct, '% off the list price without approval')}${kpi('pending', 'Quotations waiting for approval', d.pending_approvals, '', d.pending_approvals ? 'amber' : '')}</div>
      ${card('Effective discount authority (what the server applies today)', `<dl class="scc-dl"><dt>Comes from</dt><dd>${esc(e.source)}</dd><dt>Above that</dt><dd>${esc(e.above_self)}</dd><dt>Salesman rule</dt><dd>${d.rule.enabled ? 'On' : 'Off'} · own ${num(d.rule.self_max_pct)}% · State Head up to ${num(d.rule.state_head_max_pct)}% · Branch Head ${d.rule.branch_head_max_pct ? `up to ${num(d.rule.branch_head_max_pct)}%` : 'not used'}</dd></dl><p class="scc-error">${esc(d.note)}</p>`)}
      ${card('Role discount policies (used when the salesman rule is off, and for other roles)', table(['Policy', 'Role', 'Own limit', 'Next approver', 'Final approver'], d.role_policies.map((p) => `<tr><td>${esc(p.policy_name || '—')}</td><td>${esc(String(p.role_tier).replace(/_/g, ' '))}</td><td>${num(p.max_discount_pct)}%</td><td>${esc(String(p.next_approver_tier || '—').replace(/_/g, ' '))} ${p.next_approver_max_pct != null ? `(up to ${num(p.next_approver_max_pct)}%)` : ''}</td><td>${esc(String(p.final_approver_tier || '—').replace(/_/g, ' '))}</td></tr>`)) +
        (d.personal_overrides.length ? `<h3 class="scc-h3">Employee-specific overrides</h3>${table(['Employee id', 'Role', 'Own limit'], d.personal_overrides.map((p) => `<tr><td>${esc(p.user_id)}</td><td>${esc(p.role_tier)}</td><td>${num(p.max_discount_pct)}%</td></tr>`))}<p class="scc-muted">While the salesman rule is on, a Sales Engineer's own limit is the rule's %, not a personal override.</p>` : '<p class="scc-muted">No employee-specific overrides.</p>') +
        '<p><button type="button" class="scc-link" id="sacSeDisc">Edit discount policies &amp; price list (Approval Matrix) →</button></p>')}`;
    $('sacSeDisc').onclick = () => { st.tab.approvals = 'discounts'; go('approvals'); };
  };
  SEP.exceptions = async (el) => {
    const d = await get(`${SEPP}/exceptions`);
    el.innerHTML = card('Sales Engineer exceptions', table(['Exception', 'Now', ''], d.items.map((x) => `<tr><td>${esc(x.label)}</td><td>${x.count ? chip(String(x.count), 'amber') : chip('0', 'green')}</td><td>${x.open ? `<button type="button" class="scc-link" data-open-exc="${esc(x.key)}">Open →</button>` : ''}</td></tr>`)));
    el.querySelectorAll('[data-open-exc]').forEach((b) => b.addEventListener('click', () => { const x = d.items.find((i) => i.key === b.dataset.openExc); if (!x || !x.open) return; if (x.open.view) openView(x.open.view); else openDesk(x.open.queue, {}); }));
  };
  SEP.activity = async (el) => {
    const d = await get(`${SEPP}/activity`);
    el.innerHTML = card('Sales Engineer activity and audit history', table(['When', 'Action', 'Record', 'By', 'Details'], d.items.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(String(r.action).replace(/_/g, ' '))}</td><td>${esc(r.entity_id || '')}</td><td>${esc(r.actor_name || 'System')}</td><td class="scc-val">${esc(short(r.details))}</td></tr>`), 'No activity yet.'));
  };
  SEP.settings = async (el, p) => GENERIC.status(el, p);
  // 12 Dec 2026 (owner workflow "Designer Process"): who designs, and whether a drawing needs technical approval before it
  // reaches the Sales Engineer. PUT /api/design-requests/settings (Super Admin, audited with the reason).
  SEP.design = async (el) => {
    const [d, open] = await Promise.all([get('/design-requests/settings'), get('/design-requests?box=open').catch(() => ({ items: [] }))]);
    const r = d.rules; const items = open.items || [];
    const n = (s) => items.filter((x) => x.status === s).length;
    el.innerHTML = `<div class="scc-kpis">${kpi('open', 'Open design requests', items.length, '')}${kpi('wait', 'Waiting for the designer', n('requested') + n('in_progress') + n('changes_requested'), '', n('requested') ? 'amber' : '')}${kpi('appr', 'Waiting for technical approval', n('pending_approval'), '', n('pending_approval') ? 'amber' : '')}${kpi('cust', 'With the customer', n('sent_to_se') + n('shared'), '')}</div>
      ${card('Technical approval', `<p class="scc-muted">A drawing goes to the Sales Engineer only after this check. The person who drew it can never approve it. Internal manufacturing drawings are never sent to sales.</p>
        <p><label><input type="checkbox" id="sacDrReq"${r.approval_required ? ' checked' : ''}> Technical approval is required before the drawing goes to the Sales Engineer</label></p>
        <p><label for="sacDrBy">Approved by</label> <select id="sacDrBy"><option value="production"${r.approver === 'production' ? ' selected' : ''}>Another Production user (or the Super Admin)</option><option value="super_admin"${r.approver === 'super_admin' ? ' selected' : ''}>Super Admin only</option></select></p>
        <p><button type="button" class="btn btn-primary btn-sm" id="sacDrSave">Save design rule</button></p>`)}
      ${card('Designers', d.designers.length ? `${table(['Name', 'Designation'], d.designers.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.designation || '—')}</td></tr>`))}
        <p class="scc-muted">Designers are active Production users with “Design”, “CAD” or “Drawing” in their designation; when nobody has such a designation, every active Production user receives requests. Change designations in Users.</p>`
        : '<p class="scc-muted">No active Production user. Design requests are refused until one is added (Users).</p>')}`;
    $('sacDrSave').onclick = async () => { const b = $('sacDrSave'); if (b.disabled) return; b.disabled = true;
      try { if (await save('/design-requests/settings', 'PUT', { approval_required: $('sacDrReq').checked, approver: $('sacDrBy').value }, 'Design approval rule')) render(); } finally { b.disabled = false; } };
  };
  // 12 Dec 2026 (owner workflow "Super Admin – Payment Terms Configuration"): payment templates, minimum advance, when the
  // Sales Engineer's responsibility ends and who follows up the rest. Templates: PUT /api/settings/payment-terms-templates;
  // hand-over: PUT /api/sales-handover/settings. A confirmed order keeps its own plan, so template edits never change it.
  SEP.payments = async (el) => {
    const [t, h, users, np] = await Promise.all([get('/settings/payment-terms-templates'), get('/sales-handover/settings'), window.api('/auth/users').catch(() => []),
      window.api('/collections/no-plan-orders').catch(() => ({ items: [] }))]);
    const MS = { order_confirmed: 'Order confirmed', dispatch: 'Dispatch', installation: 'Installation complete' };
    const MAX = 4; // owner rule (28 Nov 2026): at most 4 instalments, same as on the quotation
    // 13 Dec 2026 (SE corrections D1): a row is a percentage, a fixed amount or the balance; due on a milestone or N days after the order.
    const kindOf = (i) => (i.balance ? 'balance' : (i.amount != null && i.amount !== '' ? 'amount' : 'pct'));
    const draft = (t.templates || []).map((x) => ({ id: x.id, name: x.name, active: x.active !== false,
      applies: { min_value: x.applies?.min_value ?? '', max_value: x.applies?.max_value ?? '', machine_types: (x.applies?.machine_types || []).join(', '), states: (x.applies?.states || []).join(', ') },
      instalments: x.instalments.map((i) => ({ ...i, kind: kindOf(i), due: i.due_days != null ? 'days' : (i.milestone || 'order_confirmed') })) }));
    const r = h.rules; const people = (Array.isArray(users) ? users : users.users || []).filter((u) => u.is_active !== 0 && u.is_active !== false);
    const total = (tp) => Math.round(tp.instalments.reduce((s, i) => s + (i.kind === 'pct' ? Number(i.pct) || 0 : 0), 0) * 100) / 100;
    const hasBal = (tp) => tp.instalments.some((i) => i.kind === 'balance');
    const okChip = (tp) => (hasBal(tp) ? (total(tp) < 100 ? chip('balance covers the rest', 'green') : chip('percentages leave nothing for the balance', 'amber')) : (total(tp) === 100 ? chip('OK', 'green') : chip('must be 100%', 'amber')));
    const tplHtml = () => draft.map((tp, ti) => `<div class="scc-card" style="margin:8px 0;padding:10px"><p><label>Template name <input type="text" data-tn="${ti}" value="${esc(tp.name)}" maxlength="80"></label>
        <label style="margin-left:12px"><input type="checkbox" data-tact="${ti}"${tp.active ? ' checked' : ''}> In use</label>
        <button type="button" class="scc-link" data-tdel="${ti}">Delete template</button></p>
      ${table(['#', 'Instalment name', 'Amount', 'Falls due on', ''], tp.instalments.map((i, ii) => `<tr><td>${ii + 1}</td><td><input type="text" data-il="${ti}:${ii}" value="${esc(i.label)}" maxlength="80" aria-label="Instalment ${ii + 1} name"></td>
        <td><select data-ik="${ti}:${ii}" aria-label="Instalment ${ii + 1} type"><option value="pct"${i.kind === 'pct' ? ' selected' : ''}>Percentage</option><option value="amount"${i.kind === 'amount' ? ' selected' : ''}>Fixed amount (₹)</option>${ii === tp.instalments.length - 1 ? `<option value="balance"${i.kind === 'balance' ? ' selected' : ''}>Balance (the rest)</option>` : ''}</select>
          ${i.kind === 'pct' ? `<input type="number" data-ip="${ti}:${ii}" value="${esc(i.pct ?? '')}" min="0.01" max="100" step="0.01" style="width:80px" aria-label="Instalment ${ii + 1} percentage"> %` : ''}
          ${i.kind === 'amount' ? `₹ <input type="number" data-ia="${ti}:${ii}" value="${esc(i.amount ?? '')}" min="1" step="1" style="width:110px" aria-label="Instalment ${ii + 1} amount">` : ''}</td>
        <td><select data-im="${ti}:${ii}" aria-label="Instalment ${ii + 1} due">${Object.entries(MS).map(([k, v]) => `<option value="${k}"${i.due === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}<option value="days"${i.due === 'days' ? ' selected' : ''}>Days after the order…</option></select>
          ${i.due === 'days' ? `<input type="number" data-idd="${ti}:${ii}" value="${esc(i.due_days ?? '')}" min="0" max="730" step="1" style="width:70px" aria-label="Instalment ${ii + 1} days after the order"> days` : ''}</td>
        <td><button type="button" class="scc-link" data-idel="${ti}:${ii}" aria-label="Remove instalment ${ii + 1}">Remove</button></td></tr>`))}
      <p>${tp.instalments.length < MAX ? `<button type="button" class="scc-link" data-iadd="${ti}">+ Add instalment</button>` : `<span class="scc-muted">At most ${MAX} instalments</span>`} · Percentages: <b>${total(tp)}%</b> ${okChip(tp)}</p>
      <p class="scc-muted" style="margin:6px 0 2px">Applies to (leave empty = every order):</p>
      <p><label>Order value incl. GST from ₹ <input type="number" data-amin="${ti}" value="${esc(tp.applies.min_value)}" min="0" style="width:110px"></label>
        <label> to ₹ <input type="number" data-amax="${ti}" value="${esc(tp.applies.max_value)}" min="0" style="width:110px"></label></p>
      <p><label>Machine types <input type="text" data-amt="${ti}" value="${esc(tp.applies.machine_types)}" placeholder="e.g. VFFS, CSM" style="width:180px"></label>
        <label style="margin-left:8px">States <input type="text" data-ast="${ti}" value="${esc(tp.applies.states)}" placeholder="e.g. Karnataka, Kerala" style="width:200px"></label></p></div>`).join('');
    const out = () => draft.map((tp) => ({ id: tp.id, name: tp.name, active: tp.active,
      applies: { min_value: tp.applies.min_value === '' ? null : Number(tp.applies.min_value), max_value: tp.applies.max_value === '' ? null : Number(tp.applies.max_value),
        machine_types: String(tp.applies.machine_types || '').split(',').map((x) => x.trim()).filter(Boolean), states: String(tp.applies.states || '').split(',').map((x) => x.trim()).filter(Boolean) },
      instalments: tp.instalments.map((i) => ({ label: i.label, ...(i.kind === 'balance' ? { balance: true } : i.kind === 'amount' ? { amount: i.amount } : { pct: i.pct }),
        ...(i.due === 'days' ? { due_days: Number(i.due_days) } : { milestone: i.due }) })) }));
    const npItems = (np && np.items) || [];
    const npHtml = npItems.length ? table(['Order', 'Customer', 'Sales Engineer', 'Value incl. GST', 'Why', 'Correct with a reason'], npItems.map((o) => `<tr><td>${esc(o.order_id)}</td><td>${esc(o.customer || '')}</td><td>${esc(o.sales_engineer || '—')}</td>
        <td>₹${Number(o.payable || 0).toLocaleString('en-IN')}</td><td>${o.legacy ? chip('Older order', 'grey') : ''} ${o.exception ? esc(o.exception.reason) : (o.legacy ? 'Made before automatic plans' : 'Waiting for the next automatic check')}</td>
        <td><select data-rt="${esc(o.order_id)}" aria-label="Template for ${esc(o.order_id)}"><option value="">Choose terms…</option>${(t.templates || []).map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>
          <input type="text" data-rr="${esc(o.order_id)}" placeholder="Reason (at least 10 letters)" maxlength="300" style="width:200px" aria-label="Reason for ${esc(o.order_id)}">
          <button type="button" class="btn btn-ghost btn-sm" data-rs="${esc(o.order_id)}">Apply</button></td></tr>`))
      : '<p class="scc-muted">Every order has a payment plan.</p>';
    el.innerHTML = `${card('Payment templates', `<p class="scc-muted">The CRM applies these by itself: the quotation's own plan first; otherwise the one template in use that fits the order. When several fit, the Sales Engineer chooses; when none fits, the order waits as an exception and cannot be confirmed. None are pre-filled: every figure comes from management. Changing a template never changes an order that already has its plan. At most ${MAX} instalments.</p>
        <div id="sacPtList">${draft.length ? '' : '<p class="scc-muted">No templates yet.</p>'}</div>
        <p><button type="button" class="btn btn-ghost btn-sm" id="sacPtAdd">+ Add template</button> <button type="button" class="btn btn-primary btn-sm" id="sacPtSave">Save templates</button></p>`)}
      ${card(`Orders without a payment plan (${npItems.length})`, `<p class="scc-muted">Older orders are never planned or notified automatically. Choose the terms that were agreed and give the reason; it is recorded in the order history. Accounts can do the same.</p>${npHtml}`)}
      ${card('Sales Engineer responsibility and remaining payments', `<p class="scc-muted">Only money verified by Accounts counts. Production release and dispatch conditions are separate (Accounts clearance and the Production dispatch rules) and are not changed here. When the responsibility ends, the CRM hands the remaining follow-up over by itself, tells both sides once and records it.</p>
        <p><label for="sacHoWhen">The Sales Engineer's responsibility ends when</label> <select id="sacHoWhen">${Object.entries(h.completions).map(([k, v]) => `<option value="${k}"${r.completion === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <span id="sacHoNWrap"${r.completion === 'instalments' ? '' : ' hidden'}> — first <input type="number" id="sacHoN" min="1" max="12" value="${esc(r.completion_instalments)}" style="width:60px"> instalment(s)</span></p>
        <p><label for="sacHoWho">Remaining payments are then followed up by</label> <select id="sacHoWho">${Object.entries(h.owners).map(([k, v]) => `<option value="${k}"${r.remaining_owner === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
          <span id="sacHoUWrap"${r.remaining_owner === 'designated' ? '' : ' hidden'}> <select id="sacHoU" aria-label="Designated employee"><option value="">Choose…</option>${people.map((u) => `<option value="${u.id}"${Number(r.designated_user_id) === Number(u.id) ? ' selected' : ''}>${esc(u.name)} (${esc(u.tier || '')})</option>`).join('')}</select></span></p>
        <p><label for="sacHoAdv">Minimum advance (first instalment)</label> <input type="number" id="sacHoAdv" min="0" max="100" step="0.5" value="${esc(r.min_advance_pct)}" style="width:80px"> % <span class="scc-muted">0 = no minimum. Checked when a new payment plan is saved.</span></p>
        <p class="scc-muted">Reminders and escalation days for instalments: Setup &gt; Collections (unchanged).</p>
        <p><button type="button" class="btn btn-primary btn-sm" id="sacHoSave">Save hand-over rule</button></p>`)}`;
    const list = () => { $('sacPtList').innerHTML = draft.length ? tplHtml() : '<p class="scc-muted">No templates yet.</p>'; wire(); };
    function wire() {
      const at = (v) => v.split(':').map(Number);
      const row = (x, key) => { const [a, b] = at(x.dataset[key]); return draft[a].instalments[b]; };
      el.querySelectorAll('[data-tn]').forEach((x) => { x.oninput = () => { draft[Number(x.dataset.tn)].name = x.value; }; });
      el.querySelectorAll('[data-tact]').forEach((x) => { x.onchange = () => { draft[Number(x.dataset.tact)].active = x.checked; }; });
      el.querySelectorAll('[data-il]').forEach((x) => { x.oninput = () => { row(x, 'il').label = x.value; }; });
      el.querySelectorAll('[data-ik]').forEach((x) => { x.onchange = () => { row(x, 'ik').kind = x.value; list(); }; });
      el.querySelectorAll('[data-ip]').forEach((x) => { x.onchange = () => { row(x, 'ip').pct = Number(x.value); list(); }; });
      el.querySelectorAll('[data-ia]').forEach((x) => { x.onchange = () => { row(x, 'ia').amount = Number(x.value); }; });
      el.querySelectorAll('[data-im]').forEach((x) => { x.onchange = () => { row(x, 'im').due = x.value; list(); }; });
      el.querySelectorAll('[data-idd]').forEach((x) => { x.onchange = () => { row(x, 'idd').due_days = Number(x.value); }; });
      const ap = (attr, key) => el.querySelectorAll(`[data-${attr}]`).forEach((x) => { x.oninput = () => { draft[Number(x.getAttribute(`data-${attr}`))].applies[key] = x.value; }; });
      ap('amin', 'min_value'); ap('amax', 'max_value'); ap('amt', 'machine_types'); ap('ast', 'states');
      el.querySelectorAll('[data-idel]').forEach((x) => { x.onclick = () => { const [a, b] = at(x.dataset.idel); draft[a].instalments.splice(b, 1); const ins = draft[a].instalments; ins.forEach((i, k) => { if (i.kind === 'balance' && k !== ins.length - 1) i.kind = 'pct'; }); list(); }; });
      el.querySelectorAll('[data-iadd]').forEach((x) => { x.onclick = () => { const a = Number(x.dataset.iadd); const ins = draft[a].instalments; if (ins.length >= MAX) return; ins.forEach((i) => { if (i.kind === 'balance') i.kind = 'pct'; }); ins.push({ label: '', kind: 'pct', pct: '', due: 'order_confirmed' }); list(); }; });
      el.querySelectorAll('[data-tdel]').forEach((x) => { x.onclick = () => { draft.splice(Number(x.dataset.tdel), 1); list(); }; });
    }
    list();
    el.querySelectorAll('[data-rs]').forEach((b) => { b.onclick = async () => { if (b.disabled) return; const id = b.dataset.rs;
      const tpl = el.querySelector(`[data-rt="${CSS.escape(id)}"]`).value; const reason = el.querySelector(`[data-rr="${CSS.escape(id)}"]`).value.trim();
      if (!tpl) { flash('Choose the agreed terms first.', 'warn'); return; }
      if (reason.length < 10) { flash('Give the reason for this correction (at least 10 letters).', 'warn'); return; }
      // The reason typed here is the audit reason too (no second prompt).
      b.disabled = true;
      try { await window.api(`/collections/orders/${encodeURIComponent(id)}/plan-reconcile`, { method: 'POST', body: { template_id: tpl, reason }, headers: reasonHeaders(reason) }); flash(`Payment plan for ${id} saved. Recorded in the order history.`, 'ok'); render(); }
      catch (e) { flash(`Payment plan for ${id} was not saved: ${e.message || 'error'}`, 'error'); } finally { b.disabled = false; } }; });
    $('sacPtAdd').onclick = () => { draft.push({ name: '', active: true, applies: { min_value: '', max_value: '', machine_types: '', states: '' }, instalments: [{ label: 'Advance', kind: 'pct', pct: '', due: 'order_confirmed' }] }); list(); };
    $('sacPtSave').onclick = async () => { const b = $('sacPtSave'); if (b.disabled) return; b.disabled = true;
      try { if (await save('/settings/payment-terms-templates', 'PUT', { templates: out() }, 'Payment templates')) render(); } finally { b.disabled = false; } };
    $('sacHoWhen').onchange = () => { $('sacHoNWrap').hidden = $('sacHoWhen').value !== 'instalments'; };
    $('sacHoWho').onchange = () => { $('sacHoUWrap').hidden = $('sacHoWho').value !== 'designated'; };
    $('sacHoSave').onclick = async () => { const b = $('sacHoSave'); if (b.disabled) return; b.disabled = true;
      try { if (await save('/sales-handover/settings', 'PUT', { completion: $('sacHoWhen').value, completion_instalments: Number($('sacHoN').value) || 1, remaining_owner: $('sacHoWho').value, designated_user_id: $('sacHoU').value || null, min_advance_pct: Number($('sacHoAdv').value) || 0 }, 'Payment hand-over rule')) render(); } finally { b.disabled = false; } };
  };

  /* ------------------------------------------------------------------ Dealer / Distributor administration (panel 2.18) */
  // 12 Dec 2026 (dealer panel completion, brief s19). Reads the existing dealer admin service; every change goes through its
  // guarded endpoints (reason required, audit log). Logins, per-dealer overrides and queues open the existing Dealer portal
  // admin screen; dealer creation, approval and the Sales Engineer mapping stay on the existing Dealers screen.
  const DLR = {};
  const DLR_PERMS = [
    ['show_prices', 'Show quotation prices and PDFs'], ['show_order_value', 'Show order value'], ['show_transporter', 'Show transporter name'],
    ['allow_service', 'Allow service requests'], ['allow_spares', 'Allow spare parts requests'], ['allow_quote_ack', 'Allow quotation acknowledgement'],
    ['show_engineer_name', 'Show the assigned Sales Engineer name, designation and area'], ['show_engineer_contact', 'Show the Sales Engineer official contact (business phone, work e-mail)'], ['share_dispatch_docs', 'Share dispatch documents (LR / e-way bill) of dispatched orders - an e-way bill can show the invoice value'], ['share_service_reports', 'Share service reports once the Service Manager has approved them'], ['allow_export', 'Allow report downloads (CSV)'], ['show_catalogue', 'Show the product catalogue'],
    ['show_quotations', 'Show sent quotations'], ['allow_quote_pdf', 'Allow quotation PDF download'],
    // 12 Dec 2026 (spec 2.18 audit)
    ['allow_quote_request', 'Allow machine quotation requests'], ['allow_spare_quote', 'Allow spare parts quotation requests'], ['allow_warranty', 'Allow warranty claims'], ['allow_amc', 'Allow AMC enquiries (new and renewal)'],
    ['show_approval_progress', 'Show approval progress (customer-facing steps only)'], ['show_communications', 'Show communication history with Technopac'], ['allow_tech_docs', 'Allow brochures and technical document attachments'],
    ['show_invoices', 'Show invoices (financial - off unless authorised; full invoice amount, even when order value is off)'], ['allow_invoice_pdf', 'Allow invoice copy download (financial)'], ['show_payment_status', 'Show payment status (financial)'], ['show_payment_amounts', 'Show received and outstanding amounts (financial)'],
  ];
  const DLR_REQ_PERMS = ['allow_service', 'allow_warranty', 'allow_spares', 'allow_spare_quote', 'allow_quote_request', 'allow_amc', 'allow_quote_ack'];
  const openDealerAdmin = (tab, id) => { restoreEmbedded(); if (typeof window.dealerAdminOpen === 'function') window.dealerAdminOpen(tab, id); else openView('dealeradmin'); syncNav(); };
  // Dealer admin endpoints take the reason in the body; it is also sent as the Control Centre reason header.
  async function dlrSave(path, method, body, what) {
    const reason = await askReason(what);
    if (!reason) { flash('Not saved: no reason given.', 'warn'); return null; }
    try { const r = await window.api(path, { method, body: { ...body, reason }, headers: reasonHeaders(reason) }); flash(`${what} saved. Recorded in the audit log.`, 'ok'); return r || {}; }
    catch (e) { flash(`${what} was not saved: ${e.message || 'error'}`, 'error'); return null; }
  }
  const dlrStatus = (s) => chip(String(s || '—').replace(/_/g, ' '), s === 'active' ? 'green' : s === 'pending_approval' ? 'amber' : 'grey');
  let dlrOv = null;
  const dlrOverview = async (fresh) => { if (fresh || !dlrOv) dlrOv = await get('/dealer-admin/overview'); return dlrOv; };

  DLR.dashboard = async (el) => {
    const d = await dlrOverview(true); const ds = d.dealers;
    const active = ds.filter((x) => x.status === 'active').length; const logins = ds.reduce((a, x) => a + (x.logins || 0), 0);
    const open = d.queues.claims + d.queues.profile + d.queues.messages + d.queues.spares;
    el.innerHTML = `<div class="scc-kpis">${kpi('all', 'Dealers & distributors', ds.length, `${num(active)} active`)}${kpi('pending', 'Waiting for approval', d.queues.pending_dealers, 'New dealer records', d.queues.pending_dealers ? 'amber' : '')}
        ${kpi('logins', 'Active portal logins', logins, 'Dealer and partner users')}${kpi('queues', 'Open dealer requests', open, 'Duplicates, profile, messages, spares', open ? 'amber' : '')}</div>
      ${card('Dealers and their portal accounts', '<p><input type="search" id="sacDlrQ" class="scc-input" placeholder="Search dealer, ID, state, Sales Engineer" aria-label="Search dealers" style="min-width:280px"> <select id="sacDlrSt" aria-label="Status"><option value="">All statuses</option><option value="active">Active</option><option value="pending_approval">Waiting for approval</option><option value="suspended">Suspended</option><option value="inactive">Inactive</option></select></p>' + table(['Dealer', 'Type', 'State / territory', 'Status', 'Technopac Sales Engineer', 'Logins', 'Enquiries', 'Orders', 'Open service', ''], ds.map((x) => `<tr><td><b>${esc(x.name)}</b><br><span class="scc-muted">${esc(x.id)}</span></td><td>${esc(String(x.type || '—').replace(/_/g, ' '))}</td>
          <td>${esc(x.state || '—')}${x.territory ? `<br><span class="scc-muted">${esc(x.territory)}</span>` : ''}</td><td>${dlrStatus(x.status)}</td><td>${x.representative ? esc(x.representative) : '<span class="scc-error">Not mapped</span>'}</td>
          <td>${num(x.logins)}</td><td>${num(x.enquiries)}</td><td>${num(x.orders)}</td><td>${num(x.open_service)}</td><td data-dlr-row="${esc([x.name, x.id, x.state, x.territory, x.representative].join(' ').toLowerCase())}" data-dlr-status="${esc(x.status || '')}"><button type="button" class="scc-link" data-dlr-open="${esc(x.id)}">Logins & details →</button></td></tr>`), 'No dealers yet.') +
        '<p class="scc-muted">Conversion is shown as counts (owner decision 17 Nov). Commission figures are never shown here or in the dealer portal.</p><p><button type="button" class="btn btn-ghost btn-sm" data-open-view="dealeradmin">Open the Dealer portal admin screen</button> <button type="button" class="scc-link" id="sacDlrDealers">Add, approve or suspend dealers on the Dealers screen →</button></p>')}`;
    el.querySelectorAll('[data-open-view]').forEach((b) => b.addEventListener('click', () => openDealerAdmin('dealers')));
    el.querySelectorAll('[data-dlr-open]').forEach((b) => b.addEventListener('click', () => openDealerAdmin('dealers', b.dataset.dlrOpen)));
    el.querySelectorAll('[data-kpi="queues"]').forEach((b) => b.addEventListener('click', () => { st.ps = 'queues'; saveState(); render(); }));
    el.querySelectorAll('[data-kpi="pending"]').forEach((b) => b.addEventListener('click', () => openView('dealers')));
    $('sacDlrDealers').onclick = () => openView('dealers');
    const flt = () => { const q = $('sacDlrQ').value.trim().toLowerCase(); const stt = $('sacDlrSt').value; el.querySelectorAll('[data-dlr-row]').forEach((c) => { c.parentElement.hidden = !((!q || c.dataset.dlrRow.includes(q)) && (!stt || c.dataset.dlrStatus === stt)); }); };
    $('sacDlrQ').oninput = flt; $('sacDlrSt').onchange = flt;
  };

  DLR.access = async (el) => {
    const d = await dlrOverview(true); const s = d.portal_settings;
    if (!s) { el.innerHTML = card('Portal access', '<p class="scc-muted">Only the Super Admin can change dealer portal permissions.</p>'); return; }
    const names = new Map(d.dealers.map((x) => [String(x.id), x.name]));
    const over = Object.entries(s.per_dealer || {});
    el.innerHTML = `${card('What every dealer can see and do (company default)', `<p class="scc-muted">The server checks these on every dealer request. A dealer with its own setting below uses that instead.</p>
        <form id="sacDlrPerms"><p class="scc-warn" style="background:#fff7ed;border:1px solid #fdba74;color:#9a3412;border-radius:8px;padding:8px 10px;margin:0 0 10px;font-size:13px"><b>Warning:</b> Invoices and e-way bills are commercial documents: an invoice shows its full amount, and an e-way bill can show the invoice value, even when &quot;Show order value&quot; is off. Internal costs and margins are never shown to dealers.</p><div class="scc-checks">${DLR_PERMS.map(([k, l]) => `<label class="scc-check"><input type="checkbox" name="${k}"${s.defaults[k] ? ' checked' : ''}> ${esc(l)}</label>`).join('')}
        <label class="scc-check"><input type="checkbox" name="mfa"${s.mfa_required ? ' checked' : ''}> Ask dealer logins for a one-time code at sign-in (MFA)</label></div>
        <p class="scc-muted">The assigned Sales Engineer's name (and business phone, never a personal number) is shown by default (owner decision 12 Dec). Switched off, dealers see "Technopac Sales Engineer" on screen and in every dealer API response. Always on and not configurable: dealer data isolation, the dealer firewall, inactive-dealer block and audit of every change. The quotation PDF also needs "Show quotation prices".</p>
        <p><button class="btn btn-primary btn-sm">Save portal permissions</button></p></form>`)}
      ${card('Dealers with their own settings', table(['Dealer', 'Different from the default', ''], over.map(([id, p]) => `<tr><td>${esc(names.get(String(id)) || id)}</td><td>${esc(Object.entries(p).filter(([k, v]) => s.defaults[k] !== v).map(([k, v]) => `${(DLR_PERMS.find(([x]) => x === k) || [k, k])[1]}: ${v ? 'on' : 'off'}`).join('; ') || 'Same as default')}</td>
          <td><button type="button" class="scc-link" data-dlr-open="${esc(id)}">Change →</button></td></tr>`), 'Every dealer uses the company default.') +
        '<p class="scc-muted">Logins (create, reset password, disable, enable) and one dealer\'s own permissions are changed on that dealer\'s page; each needs a reason.</p>')}`;
    el.querySelectorAll('[data-dlr-open]').forEach((b) => b.addEventListener('click', () => openDealerAdmin('dealers', b.dataset.dlrOpen)));
    $('sacDlrPerms').onsubmit = async (e) => {
      e.preventDefault(); const f = e.currentTarget; const btn = f.querySelector('button'); if (btn.disabled) return; btn.disabled = true;
      const defaults = {}; DLR_PERMS.forEach(([k]) => { defaults[k] = f.querySelector(`[name="${k}"]`).checked; });
      try { if (await dlrSave('/dealer-admin/settings', 'PUT', { defaults, mfa_required: f.querySelector('[name="mfa"]').checked }, 'Dealer portal permissions')) render(); } finally { btn.disabled = false; }
    };
  };

  DLR.assignment = async (el) => {
    const d = await dlrOverview(true);
    const unmapped = d.dealers.filter((x) => !x.representative && x.status === 'active').length;
    el.innerHTML = `${card('How a dealer enquiry is assigned (existing rule, unchanged)', `<ol class="scc-list"><li>The enquiry is saved with the source <b>Dealer / Distributor</b> and linked to the dealership.</li>
        <li>If the dealer has a mapped Technopac Sales Engineer who covers the customer's area, is active and available, the enquiry goes to that engineer (owner decision 11 Dec).</li>
        <li>Otherwise the normal assignment engine picks the next eligible engineer (coverage and workload, the same rule as every other enquiry).</li>
        <li>Duplicates follow the existing duplicate check: the dealer's claim waits for a decision under Requests & Approvals.</li></ol>
        <p><button type="button" class="scc-link" id="sacDlrRules">Change coverage and assignment rules (Inside Sales administration) →</button></p>`)}
      ${card('Dealer to Sales Engineer mapping', `${unmapped ? `<p class="scc-error">${num(unmapped)} active dealer(s) have no mapped Sales Engineer: their enquiries always use the normal engine.</p>` : ''}` +
        table(['Dealer', 'State', 'Mapped Sales Engineer', 'Status'], d.dealers.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.state || '—')}</td><td>${esc(x.representative || 'Not mapped')}</td><td>${dlrStatus(x.status)}</td></tr>`), 'No dealers yet.') +
        '<p><button type="button" class="scc-link" id="sacDlrMap">Change the mapping on the Dealers screen →</button></p>')}`;
    $('sacDlrRules').onclick = () => go('panels', { panel: '2-7', ps: 'assignment' });
    $('sacDlrMap').onclick = () => openView('dealers');
  };

  DLR.queues = async (el) => {
    const d = await dlrOverview(true); const q = d.queues;
    const items = [['claims', 'Duplicate enquiry checks', q.claims, 'A dealer registered a customer Technopac already has'], ['profile', 'Profile change requests', q.profile, 'Business details a dealer asked to change'],
      ['messages', 'Dealer messages', q.messages, 'Questions waiting for a Technopac reply'], ['spares', 'Spare parts requests', q.spares, 'Open requests routed to Purchase & Stores']];
    const ps = d.portal_settings ? d.portal_settings.defaults : null;
    const onOff = (k) => (ps ? (ps[k] ? chip('On', 'green') : chip('Off', 'grey')) : '—');
    el.innerHTML = `<div class="scc-kpis">${items.map(([k, l, n, h]) => kpi(k, l, n, h, n ? 'amber' : '')).join('')}</div>
      ${card('Request permissions (company default)', ps ? `<form id="sacDlrReqForm"><div class="scc-checks">${DLR_REQ_PERMS.map((k) => `<label class="scc-check"><input type="checkbox" name="${k}"${ps[k] ? ' checked' : ''}> ${esc((DLR_PERMS.find(([x]) => x === k) || [k, k])[1])}</label>`).join('')}</div>
        <p><button type="submit" class="btn btn-primary btn-sm">Save request permissions</button> <span class="scc-muted">A reason is required; the change is kept in the audit log. Per-dealer settings: Portal Permissions / Dealer portal admin.</span></p></form>
        <dl class="scc-dl"><dt>AMC enquiries</dt><dd>New AMC and renewal enquiries go to the AMC Coordinator (AMC Desk "New AMC requests" / Renewals), never to the Service Desk. The dealer never sets terms or prices.</dd>
        <dt>Attachments</dt><dd>PDF, images, videos, drawings and Office files. The server checks the file name, the declared type and the file content; the same file twice on one record is refused.</dd></dl>` : `<p class="scc-muted">${onOff('allow_service')}</p>`)}
      ${card('Where dealer requests go', table(['Request', 'Handled by', 'Rule'], [
        ['New enquiry', 'Assignment engine (see Sales Engineer Mapping)', 'Saved with the source "Dealer / Distributor"; no direct assignment by the dealer'],
        ['Service request', 'Service Coordinator queue (existing service complaints)', 'Only for the dealer\'s own customers and machines'],
        ['Spare parts request', 'Purchase & Stores queue + state Service Manager', 'Status and note only; no stock is reserved from the portal. Not picked up: reminder to Stores, then escalation to the Service Manager'],
        ['Warranty claim', 'Service Coordinator queue (service complaint, category Warranty)', 'Machine and warranty from the machine register are written on the ticket; only Technopac decides the claim'],
        ['Machine quotation request', 'The enquiry\'s assigned Sales Engineer (Inside Sales if not yet assigned)', 'One open request per enquiry; the dealer sees the quotation only after it is officially sent'],
        ['Spare parts quotation request', 'Customer\'s Sales Engineer + dealer\'s Sales Engineer (existing quotation workflow, type Spare parts)', 'Shown on the spare request once the quotation is officially sent'],
        ['AMC enquiry (new / renewal)', 'AMC Coordinator of the customer\'s state (AMC Desk)', 'New: AMC request queue. Renewal: the contract\'s renewal follow-up'],
        ['Duplicate check', 'Inside Sales of the state (menu: Dealer Duplicate Checks); the State Head when another dealer already registered the customer', 'Decision is recorded with a reason'],
        ['Delivery issue (order)', 'Damage: Support + Production. Missing components: Stores + Production. Wrong machine / delay / transport documents: Production. Missing invoice: Accounts. Other: the Sales Engineer', 'The assigned Sales Engineer is always told. The official delivery is recorded only by Dispatch (Production panel); the dealer\'s acknowledgement does not change it'],
        ['Profile change', 'Dealer management "A" or Super Admin', 'Contact person saves at once; other fields need approval'],
      ].map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)))}`;
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => openDealerAdmin(b.dataset.kpi)));
    const rf = $('sacDlrReqForm');
    if (rf) rf.onsubmit = async (e) => {
      e.preventDefault(); const btn = rf.querySelector('button'); if (btn.disabled) return; btn.disabled = true;
      const defaults = {}; DLR_REQ_PERMS.forEach((k) => { defaults[k] = rf.querySelector(`[name="${k}"]`).checked; });
      try { if (await dlrSave('/dealer-admin/settings', 'PUT', { defaults }, 'Dealer request permissions')) { dlrOv = null; render(); } } finally { btn.disabled = false; }
    };
  };

  DLR.announcements = async (el) => {
    let rows = []; try { rows = (await get('/dealer-admin/announcements')).rows || []; } catch (e) { el.innerHTML = `<p class="scc-error">${esc(e.message)}</p>`; return; }
    el.innerHTML = card('Announcements shown to dealers', table(['Title', 'Kind', 'Audience', 'Status', 'Created'], rows.map((a) => `<tr><td><b>${esc(a.title)}</b></td><td>${esc(String(a.kind || '—').replace(/_/g, ' '))}</td>
        <td>${num(Array.isArray(a.audience) ? a.audience.length : Number(a.audience) || 0)} dealer(s)</td><td>${esc(a.status || (a.active === 0 ? 'off' : 'on'))}</td><td>${esc(when(a.created_at))}${a.created_by_name ? `<br><span class="scc-muted">${esc(a.created_by_name)}</span>` : ''}</td></tr>`), 'No announcements yet.') +
      '<p class="scc-muted">Brochures and product updates with a file also appear in the dealer\'s Product Catalogue.</p><p><button type="button" class="btn btn-primary btn-sm" id="sacDlrAnn">Write or change an announcement</button></p>');
    $('sacDlrAnn').onclick = () => openDealerAdmin('announcements');
  };

  DLR.rules = async (el) => {
    const R = [
      ['Data isolation', 'A dealer sees only enquiries it registered or that were shared with it, and the quotations, orders, service and spare requests linked to them. Checked on the server for every request (dealer firewall + ownership checks).'],
      ['Quotations', 'Read-only. Only approved and sent versions are visible; the latest version first, older versions marked. Prices and PDFs follow the "Show quotation prices" permission.'],
      ['Orders & dispatch', 'Customer-facing stages only (Order Confirmed, In Production, Ready for Dispatch, Dispatched, Delivered). Order value follows its permission.'],
      ['Product catalogue', 'From the product master (active machines, the dealer\'s authorised products). No prices. Missing photos and specifications are listed, never invented.'],
      ['Reports', '7 reports with date filters. Download needs the "Allow report downloads" permission and is recorded in the audit log. No commission figures.'],
      ['Notifications', 'One notice per event (enquiry stages, quotation sent, customer response, order and dispatch updates, service and spare updates, announcements); repeats are suppressed.'],
      ['Inactive dealers', 'A suspended or inactive dealership cannot sign in or use the portal.'],
    ];
    el.innerHTML = card('Dealer workflow rules (existing, enforced by the server)', table(['Rule', 'What happens'], R.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`)) +
      '<p class="scc-muted">These rules are not settings: changing any of them is a management decision.</p>') +
      card('Central settings used by dealer enquiries (one copy, no dealer-specific duplicates)', `<ul class="scc-list"><li><button type="button" class="scc-link" data-dlr-go="2-7:sources">Enquiry sources (Dealer / Distributor) →</button></li><li><button type="button" class="scc-link" data-dlr-go="2-7:coverage">Location verification and coverage →</button></li>
        <li><button type="button" class="scc-link" data-dlr-go="2-7:assignment">Automatic assignment rules →</button></li><li><button type="button" class="scc-link" data-dlr-go="2-7:sla">SLA, reminders & escalation rules →</button></li><li><button type="button" class="scc-link" data-dlr-go="2-7:exceptions">Assignment exceptions →</button></li><li><button type="button" class="scc-link" data-dlr-go="notifications">Notification settings →</button></li></ul>`) +
      card('Existing settings for dealers', '<p class="scc-muted">Dealer agreement and authorised products rule (Operations rules). Opens here unchanged.</p><p><button type="button" class="scc-link" id="sacDlrOps">Operations rules →</button></p><div id="sacEmbed" class="scc-embed"></div>');
    $('sacDlrOps').onclick = () => embed($('sacEmbed'), ['setup-panel-opsrules'], { setup: 'setup-panel-opsrules' });
    el.querySelectorAll('[data-dlr-go]').forEach((b) => b.addEventListener('click', () => { const [pn, ps] = b.dataset.dlrGo.split(':'); if (ps) go('panels', { panel: pn, ps }); else go(pn); }));
  };

  DLR.activity = async (el) => {
    const [a, b] = await Promise.all([get('/admin/audit-logs?entity_type=dealer&limit=100&offset=0'), get('/admin/audit-logs?entity_type=app_settings&entity_id=dealer_portal_settings&limit=50&offset=0')]);
    const rows = [...a.items, ...b.items].sort((x, y) => (y.created_at || 0) - (x.created_at || 0)).slice(0, 120);
    el.innerHTML = card('Dealer configuration and portal activity', `<p><input type="search" id="sacDlrAuQ" placeholder="Search action, person, dealer, reason" aria-label="Search audit" style="min-width:300px"></p><p class="scc-muted">${num(a.total + b.total)} entries. Every change made here, on the Dealer portal admin screen or by a dealer (downloads, requests) is listed with its reason.</p>` +
      table(['When', 'Who', 'Action', 'Panel', 'Record', 'Previous value', 'New value', 'Reason', 'Source'], rows.map(auditRow), 'No dealer activity yet.') +
      '<p><button type="button" class="scc-link" id="sacDlrAudit">Full audit log →</button></p>');
    $('sacDlrAudit').onclick = () => go('audit');
    $('sacDlrAuQ').oninput = () => { const q = $('sacDlrAuQ').value.trim().toLowerCase(); el.querySelectorAll('.scc-table tbody tr').forEach((tr) => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); }); };
  };

  /* ------------------------------------------------------------------ HR / Attendance administration (panel 2.15) */
  // 12 Dec 2026 (HR panel completion). Reads the HR service; every change goes through PUT /api/hr/settings (reason
  // required, audit log) or the account-request decision. One settings store (app_settings hr_settings).
  const HRP = {};
  const HR_MODES = { office: 'Office', factory: 'Factory', field: 'Field', remote: 'Authorised remote', flexible: 'Flexible' };
  async function hrSave(body, what) {
    const reason = await askReason(what);
    if (!reason) { flash('Not saved: no reason given.', 'warn'); return null; }
    try { const r = await window.api('/hr/settings', { method: 'PUT', body: { ...body, reason }, headers: reasonHeaders(reason) }); flash(`${what} saved. Recorded in the audit log.`, 'ok'); return r || {}; }
    catch (e) { flash(`${what} was not saved: ${e.message || 'error'}`, 'error'); return null; }
  }
  const openHr = (section) => { restoreEmbedded(); if (typeof window.hrPanelOpen === 'function') window.hrPanelOpen(section || 'dashboard'); else openView('hrpanel'); syncNav(); };
  const hrLines = (v) => String(v || '').split(/\n|,/).map((x) => x.trim()).filter(Boolean);
  const yesNo = (b) => (b ? chip('Yes', 'green') : chip('No', 'grey'));
  const hrOpenBtn = (section, label) => `<button type="button" class="btn btn-ghost btn-sm" data-hr-open="${esc(section)}">${esc(label)}</button>`;
  const wireHr = (el) => el.querySelectorAll('[data-hr-open]').forEach((b) => b.addEventListener('click', () => openHr(b.dataset.hrOpen)));
  const hrForm = (id, inner, label) => `<form id="${id}" class="scc-form">${inner}<p><button class="btn btn-primary btn-sm">${esc(label)}</button> <span class="scc-muted">A reason is required; the change is kept in the audit log.</span></p></form>`;
  const fIn = (name, label, value, type = 'text', extra = '') => `<label class="scc-field">${esc(label)}<input name="${name}" type="${type}" value="${esc(value == null ? '' : value)}" ${extra}></label>`;
  const fBox = (name, label, on) => `<label class="scc-check"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
  const fArea = (name, label, value, rows = 3) => `<label class="scc-field">${esc(label)}<textarea name="${name}" rows="${rows}">${esc(value || '')}</textarea></label>`;
  const submitOnce = (form, fn) => { form.onsubmit = async (e) => { e.preventDefault(); const b = form.querySelector('button'); if (b.disabled) return; b.disabled = true; try { if (await fn(new FormData(form), form)) render(); } finally { b.disabled = false; } }; };

  HRP.overview = async (el) => {
    const [d, s, rq] = await Promise.all([get('/hr/dashboard'), get('/hr/settings'), get('/hr/account-requests').catch(() => ({ rows: [] }))]);
    const c = Object.fromEntries(d.cards.map((x) => [x.key, x.value]));
    const pend = rq.rows.filter((r) => r.status === 'pending').length;
    el.innerHTML = `<div class="scc-kpis">${kpi('active', 'Active employees', c.active || 0, `${num(c.total || 0)} records`)}${kpi('present', 'Present today', c.present || 0, `${num(d.working)} at work now`)}
        ${kpi('requests', 'Login requests waiting', pend, 'Activation / deactivation from HR', pend ? 'amber' : '')}${kpi('gps', 'GPS exceptions', c.gps || 0, 'Open, for HR review', c.gps ? 'amber' : '')}</div>
      ${card('HR policy in force', `<dl class="scc-dl"><dt>Absent marking</dt><dd>${s.absent_marking === 'cutoff' ? `After ${esc(s.attendance_cutoff)}` : 'After the employee\'s shift ends with no check-in (no universal cut-off)'}</dd>
        <dt>Default attendance mode</dt><dd>${esc(HR_MODES[s.default_attendance_mode] || s.default_attendance_mode)} · GPS ${s.gps_required ? 'needed' : 'optional'} · accuracy ≤ ${num(s.gps_max_accuracy_m)} m · ${num(s.work_locations.length)} HR location(s)</dd>
        <dt>Leave approval</dt><dd>${s.leave_manager_step ? 'Reporting manager → ' : ''}${s.leave_hr_verify_step ? 'HR verification → ' : ''}HR approval; nobody approves their own leave</dd>
        <dt>Login deactivation</dt><dd>${s.deactivation_needs_approval ? 'Needs Super Admin approval' : 'HR may deactivate after the last working day'}${s.auto_deactivate_after_lwd ? '; automatic the day after the last working day (safety net)' : ''}</dd>
        <dt>HR rights</dt><dd>${num((s.people || []).length)} people hold HR rights (see HR Rights)</dd></dl>
        <p>${hrOpenBtn('dashboard', 'Open the HR panel')} <span class="scc-muted">Payroll, recruitment, appraisal, biometrics and live tracking are out of scope.</span></p>`)}`;
    wireHr(el);
    el.querySelectorAll('[data-kpi="requests"]').forEach((b) => b.addEventListener('click', () => { st.ps = 'accounts'; saveState(); render(); }));
    el.querySelectorAll('[data-kpi="gps"]').forEach((b) => b.addEventListener('click', () => openHr('exceptions')));
  };

  HRP.organisation = async (el) => {
    const [s, e] = await Promise.all([get('/hr/settings'), get('/hr/employees?size=500')]);
    const noMgr = e.rows.filter((x) => !x.manager_id && x.employment_status === 'active').length;
    el.innerHTML = card('Departments, designations and employee IDs', hrForm('sacHrOrg', `${fArea('departments', 'Departments (one per line)', s.departments.join('\n'), 5)}${fArea('designations', 'Designations (one per line)', s.designations.join('\n'), 5)}
        ${fArea('employment_types', 'Employment types (one per line)', s.employment_types.join('\n'), 3)}${fIn('employee_id_prefix', 'Employee ID prefix', s.employee_id_prefix)}${fIn('employee_id_digits', 'Employee ID digits', s.employee_id_digits, 'number', 'min="2" max="8"')}`, 'Save organisation'))
      + card('Reporting hierarchy', `<p>${num(e.total)} employee records in scope; <b>${num(noMgr)}</b> active employee(s) have no reporting manager (their leave goes straight to HR).</p>
        <p class="scc-muted">Managers are set on each employee record (HR panel › Employees). The reporting manager approves leave first when that step is on.</p><p>${hrOpenBtn('employees', 'Open HR Employees')}</p>`);
    wireHr(el);
    submitOnce($('sacHrOrg'), (fd) => hrSave({ departments: hrLines(fd.get('departments')), designations: hrLines(fd.get('designations')), employment_types: hrLines(fd.get('employment_types')), employee_id_prefix: String(fd.get('employee_id_prefix')), employee_id_digits: Number(fd.get('employee_id_digits')) }, 'Organisation settings'));
  };

  HRP.attendance = async (el) => {
    const [s, g] = await Promise.all([get('/hr/settings'), get('/hr/gps')]);
    el.innerHTML = card('Attendance policy', hrForm('sacHrAtt', `<label class="scc-field">Mark absent<select name="absent_marking"><option value="shift_end"${s.absent_marking !== 'cutoff' ? ' selected' : ''}>After the shift ends with no check-in (recommended)</option><option value="cutoff"${s.absent_marking === 'cutoff' ? ' selected' : ''}>After a fixed time</option></select></label>
        ${fIn('attendance_cutoff', 'Fixed time (also used for people without a shift)', s.attendance_cutoff, 'time')}${fIn('half_day_minutes', 'Half day below (minutes worked)', s.half_day_minutes, 'number')}${fIn('early_grace_minutes', 'Early-departure grace (minutes)', s.early_grace_minutes, 'number')}${fIn('late_repeat_count', 'Tell the manager after this many lates in 30 days', s.late_repeat_count, 'number')}
        <label class="scc-field">Default attendance mode<select name="default_attendance_mode">${(s.attendance_modes || []).map((m) => `<option value="${m}"${m === s.default_attendance_mode ? ' selected' : ''}>${esc(HR_MODES[m] || m)}</option>`).join('')}</select></label>
        ${fBox('gps_required', 'GPS needed on punches by default', s.gps_required)}${fIn('gps_max_accuracy_m', 'Accept a location only when accurate to (metres)', s.gps_max_accuracy_m, 'number', 'min="10" max="5000"')}${fIn('geofence_radius_m', 'Default geofence radius (metres)', s.geofence_radius_m, 'number')}`, 'Save attendance policy'))
      + card('Approved GPS locations', table(['Name', 'Kind', 'Source', 'Latitude', 'Longitude', 'Radius'], [...g.locations.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(l.kind)}</td><td>HR location</td><td>${esc(l.lat)}</td><td>${esc(l.lng)}</td><td>${num(l.radius_m)} m</td></tr>`), ...g.branch_geofences.map((l) => `<tr><td>${esc(l.name)}</td><td>branch</td><td>Branch geofence (Setup)</td><td>${esc(l.lat)}</td><td>${esc(l.lng)}</td><td>${num(l.radius_m)} m</td></tr>`)], 'No approved locations yet.')
        + `<p class="scc-muted">${esc(g.limits)} Browser location only at check-in / check-out (no background tracking, no paid map service); production needs HTTPS.</p><p>${hrOpenBtn('gps', 'Edit HR locations (GPS & Geofencing)')}</p>`);
    wireHr(el);
    submitOnce($('sacHrAtt'), (fd, f) => hrSave({ absent_marking: String(fd.get('absent_marking')), attendance_cutoff: String(fd.get('attendance_cutoff')), half_day_minutes: Number(fd.get('half_day_minutes')), early_grace_minutes: Number(fd.get('early_grace_minutes')), late_repeat_count: Number(fd.get('late_repeat_count')), default_attendance_mode: String(fd.get('default_attendance_mode')), gps_required: f.querySelector('[name="gps_required"]').checked, gps_max_accuracy_m: Number(fd.get('gps_max_accuracy_m')), geofence_radius_m: Number(fd.get('geofence_radius_m')) }, 'Attendance policy'));
  };

  HRP.shifts = async (el) => {
    const year = String(new Date().getFullYear());
    const [s, sh, h] = await Promise.all([get('/hr/settings'), get('/hr/shifts'), get(`/hr/holidays?year=${year}`)]);
    const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    el.innerHTML = card('Shifts', table(['Shift', 'Time', 'Grace', 'Weekly off', 'Employees', 'Status'], sh.shifts.map((x) => `<tr><td>${esc(x.name)}${String(x.id) === String(sh.default_shift_id) ? ` ${chip('Default', 'green')}` : ''}${x.end < x.start ? ` ${chip('Overnight', 'blue')}` : ''}</td><td>${esc(x.start)}–${esc(x.end)}</td><td>${num(x.grace_minutes)} min</td><td>${esc((x.weekly_off || []).map((d) => DOWS[d]).join(', ') || '—')}</td><td>${num(x.employees)}</td><td>${esc(x.status)}</td></tr>`), 'No shifts yet.')
        + `<p class="scc-muted">${num(sh.unassigned)} employee(s) without a shift. Changes apply from their effective date; past attendance is not recalculated silently.</p>`)
      + card('Defaults', hrForm('sacHrShift', `<label class="scc-field">Default shift<select name="default_shift_id"><option value="">None</option>${s.shifts.map((x) => `<option value="${esc(x.id)}"${String(x.id) === String(s.default_shift_id) ? ' selected' : ''}>${esc(`${x.name} ${x.start}–${x.end}`)}</option>`).join('')}</select></label>${fIn('default_weekly_off', 'Default weekly off (0=Sun … 6=Sat, comma separated)', s.default_weekly_off.join(','))}`, 'Save defaults'))
      + card(`Holiday calendar ${esc(year)}`, table(['Date', 'Holiday', 'Type', 'Applies to'], h.holidays.filter((x) => x.status === 'active').map((x) => `<tr><td>${esc(x.holiday_date)}</td><td>${esc(x.name)}</td><td>${esc(x.kind)}</td><td>${esc([x.state, x.branch].filter(Boolean).join(' · ') || 'Everyone')}</td></tr>`), 'No holidays entered for this year.')
        + `<p>${hrOpenBtn('shifts', 'Manage shifts and holidays in the HR panel')}</p>`);
    wireHr(el);
    submitOnce($('sacHrShift'), (fd) => hrSave({ default_shift_id: fd.get('default_shift_id') ? Number(fd.get('default_shift_id')) : null, default_weekly_off: String(fd.get('default_weekly_off')) }, 'Shift defaults'));
  };

  HRP.leave = async (el) => {
    const s = await get('/hr/settings');
    el.innerHTML = card('Leave types and entitlements', `<p class="scc-muted">The numbers are the company's leave policy: enter the approved entitlements (the defaults are placeholders to confirm). Balances are not recalculated silently.</p>`
        + hrForm('sacHrLeave', `${fArea('leave_types', 'One per line: CODE | Name | annual days | paid (yes/no) | document needed (yes/no) | active (yes/no)', s.leave_types.map((t) => [t.code, t.name, t.annual, t.paid ? 'yes' : 'no', t.doc_required ? 'yes' : 'no', t.active ? 'yes' : 'no'].join(' | ')).join('\n'), 6)}
          ${fIn('leave_year_start_month', 'Leave year starts in month (1–12)', s.leave_year_start_month, 'number', 'min="1" max="12"')}${fBox('leave_manager_step', 'Reporting manager approves first', s.leave_manager_step)}${fBox('leave_hr_verify_step', 'HR verifies before the final approval (two HR people)', s.leave_hr_verify_step)}`, 'Save leave policy'))
      + card('Attendance corrections', hrForm('sacHrCorr', `${fIn('correction_window_days', 'Employees may request corrections for the last (days)', s.correction_window_days, 'number')}`, 'Save correction rule')
        + '<p class="scc-muted">Approved by holders of "Approve attendance corrections"; nobody approves their own; the original punch is always kept.</p>');
    const yes = (x) => /^y/i.test(String(x || '').trim());
    submitOnce($('sacHrLeave'), (fd, f) => hrSave({ leave_types: String(fd.get('leave_types')).split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((a) => a[0]).map((a) => ({ code: a[0], name: a[1], annual: Number(a[2] || 0), paid: a[3] === undefined ? true : yes(a[3]), doc_required: yes(a[4]), active: a[5] === undefined ? true : yes(a[5]) })), leave_year_start_month: Number(fd.get('leave_year_start_month')), leave_manager_step: f.querySelector('[name="leave_manager_step"]').checked, leave_hr_verify_step: f.querySelector('[name="leave_hr_verify_step"]').checked }, 'Leave policy'));
    submitOnce($('sacHrCorr'), (fd) => hrSave({ correction_window_days: Number(fd.get('correction_window_days')) }, 'Correction rule'));
  };

  HRP.accounts = async (el) => {
    const [r, s] = await Promise.all([get('/hr/account-requests'), get('/hr/settings')]);
    const pend = r.rows.filter((x) => x.status === 'pending');
    el.innerHTML = card('Login requests from HR', `<p class="scc-muted">HR asks; the Super Admin decides. Approving an activation switches the login on with a one-time temporary password (changed at first sign-in); permissions still come only from Employees & Roles. Approving a deactivation closes the login after the last working day; history is kept.</p>`
        + table(['Requested', 'Employee', 'Type', 'Reason', 'By', 'Status', ''], r.rows.map((x) => `<tr><td>${esc(when(x.requested_at))}</td><td>${esc(x.employee || x.user_id)}</td><td>${esc(x.kind)}</td><td>${esc(x.reason)}</td><td>${esc(x.requested_by_name || '—')}</td><td>${chip(x.status, x.status === 'pending' ? 'amber' : x.status === 'approved' ? 'green' : 'grey')}${x.decision_reason ? `<br><span class="scc-muted">${esc(x.decision_reason)}</span>` : ''}</td><td>${x.status === 'pending' ? `<button type="button" class="scc-link" data-hr-dec="${esc(x.id)}:approve">Approve</button> · <button type="button" class="scc-link" data-hr-dec="${esc(x.id)}:reject">Reject</button>` : ''}</td></tr>`), 'No requests yet.')
        + `<p class="scc-muted">${num(pend.length)} waiting.</p><div id="sacHrTemp"></div>`)
      + card('Deactivation rules', hrForm('sacHrDeact', `${fBox('deactivation_needs_approval', 'HR needs the Super Admin\'s approval before a login is deactivated', s.deactivation_needs_approval)}${fBox('auto_deactivate_after_lwd', 'Close the login automatically the day after the last working day (safety net)', s.auto_deactivate_after_lwd)}`, 'Save deactivation rules'));
    el.querySelectorAll('[data-hr-dec]').forEach((b) => b.addEventListener('click', async () => {
      const [id, decision] = b.dataset.hrDec.split(':');
      const reason = await askReason(decision === 'approve' ? 'Approval of the login request' : 'Rejection of the login request'); if (!reason) return;
      try {
        const out = await window.api(`/hr/account-requests/${id}/decision`, { method: 'POST', body: { decision, reason }, headers: reasonHeaders(reason) });
        await render();
        if (out && out.temporary_password) { const box = $('sacHrTemp'); if (box) box.innerHTML = `<p class="scc-chip scc-chip-amber">Temporary password for ${esc(out.request.employee)}: <b>${esc(out.temporary_password)}</b> (shown once; share it privately; it must be changed at first sign-in)</p>`; }
        flash(decision === 'approve' ? 'Request approved. Recorded in the audit log.' : 'Request rejected. Recorded in the audit log.', 'ok');
      } catch (e) { flash(`Not saved: ${e.message || 'error'}`, 'error'); }
    }));
    submitOnce($('sacHrDeact'), (fd, f) => hrSave({ deactivation_needs_approval: f.querySelector('[name="deactivation_needs_approval"]').checked, auto_deactivate_after_lwd: f.querySelector('[name="auto_deactivate_after_lwd"]').checked }, 'Deactivation rules'));
  };

  HRP.lifecycle = async (el) => {
    const s = await get('/hr/settings'); const cats = Object.entries(s.document_categories || {});
    const pick = (name, chosen) => `<div class="scc-checks">${cats.map(([k, l]) => `<label class="scc-check"><input type="checkbox" name="${name}" value="${esc(k)}"${chosen.includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>`;
    el.innerHTML = card('Onboarding requirements', hrForm('sacHrOn', `<p>Documents needed to finish onboarding</p>${pick('onboarding_documents', s.onboarding_documents)}${fArea('onboarding_checklist', 'Checklist items (one per line, e.g. laptop issued, ID card, induction)', s.onboarding_checklist.join('\n'), 4)}`, 'Save onboarding requirements')
        + '<p class="scc-muted">Steps: profile → documents → shift & attendance mode → checklist → login activation (your approval) → completed. No permission is given automatically.</p>')
      + card('Exit requirements', hrForm('sacHrEx', `<p>Documents needed to finish an exit</p>${pick('exit_documents', s.exit_documents)}${fArea('exit_checklist', 'Clearance checklist (one per line, e.g. laptop returned, ID card returned, final settlement handed to accounts)', s.exit_checklist.join('\n'), 4)}`, 'Save exit requirements')
        + '<p class="scc-muted">Steps: initiated → last working day → handover → clearance → deactivation approval → completed. Sessions end when the login closes; records are never deleted; open enquiries go through the existing hand-over.</p>');
    submitOnce($('sacHrOn'), (fd) => hrSave({ onboarding_documents: fd.getAll('onboarding_documents').map(String), onboarding_checklist: hrLines(String(fd.get('onboarding_checklist')).replace(/,/g, ' ')) }, 'Onboarding requirements'));
    submitOnce($('sacHrEx'), (fd) => hrSave({ exit_documents: fd.getAll('exit_documents').map(String), exit_checklist: hrLines(String(fd.get('exit_checklist')).replace(/,/g, ' ')) }, 'Exit requirements'));
  };

  HRP.documents = async (el) => {
    const s = await get('/hr/settings'); const people = s.people || [];
    const holders = (k) => people.filter((p) => p.rights.includes(k)).map((p) => p.name);
    const rows = [['view_documents', 'See HR documents', 'Normal HR documents in their scope'], ['manage_documents', 'Upload HR documents', 'PDF / JPG / PNG / WebP, up to 10 MB'], ['view_sensitive_fields', 'See identity documents and personal fields', 'Identity documents, date of birth, address, personal phone'], ['view_payroll_documents', 'See salary / payroll documents', 'Restricted: not part of any HR preset; give it person by person']];
    el.innerHTML = card('Who can see which documents', table(['Right', 'Covers', 'Held by'], rows.map(([k, l, h]) => `<tr><td><b>${esc(l)}</b></td><td>${esc(h)}</td><td>${esc(holders(k).join(', ') || 'Nobody (except the Super Admin)')}</td></tr>`))
      + '<p class="scc-muted">Every document view and download is recorded in the audit log. Files are served only through the HR API after the right and scope check; file type and size are checked by the server. Change a person\'s rights under HR Rights.</p>');
  };

  HRP.notifications = async (el) => {
    const s = await get('/hr/settings');
    el.innerHTML = card('HR notifications (in-CRM, each sent once)', hrForm('sacHrNote', `${fBox('notify_missing_punch', 'Tell the employee about a missing check-out', s.notify_missing_punch)}${fBox('notify_gps_exceptions', 'Tell HR about yesterday\'s GPS exceptions', s.notify_gps_exceptions)}
        ${fIn('holiday_notice_days', 'Holiday reminder to employees (days before; 0 = off)', s.holiday_notice_days, 'number', 'min="0" max="30"')}${fIn('joining_notice_days', 'Joining reminder to HR (days before; 0 = off)', s.joining_notice_days, 'number', 'min="0" max="30"')}${fIn('late_repeat_count', 'Escalate to the reporting manager after this many lates in 30 days', s.late_repeat_count, 'number')}`, 'Save notification rules')
      + '<p class="scc-muted">Leave and correction decisions, login requests and exits always notify the people involved. No e-mail, WhatsApp or SMS is sent by these rules.</p>');
    submitOnce($('sacHrNote'), (fd, f) => hrSave({ notify_missing_punch: f.querySelector('[name="notify_missing_punch"]').checked, notify_gps_exceptions: f.querySelector('[name="notify_gps_exceptions"]').checked, holiday_notice_days: Number(fd.get('holiday_notice_days')), joining_notice_days: Number(fd.get('joining_notice_days')), late_repeat_count: Number(fd.get('late_repeat_count')) }, 'Notification rules'));
  };

  HRP.rights = async (el) => {
    const s = await get('/hr/settings'); const R = s.rights_catalogue;
    el.innerHTML = card('HR rights per person', table(['Person', 'Role', 'Rights', 'Scope'], (s.people || []).map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.tier)}</td><td>${esc(u.rights.map((k) => R[k]).join(', ') || '—')}${u.custom ? ` ${chip('Custom', 'blue')}` : ''}</td><td>${esc(u.scope ? [...(u.scope.states || []), ...(u.scope.branches || []), ...(u.scope.departments || [])].join(', ') || 'All' : 'All')}</td></tr>`), 'Nobody holds HR rights.')
        + `<p class="scc-muted">Presets: HR Manager, HR Executive, Attendance Administrator, Leave Administrator, HR Document Administrator. Salary / payroll documents are never in a preset. A change needs a reason and your confirmation.</p><p>${hrOpenBtn('settings', 'Give or change HR rights (HR panel › Settings)')}</p>`)
      + card('Reports and export', `<p>${num(Object.keys(R).length)} HR rights. Reports need <b>${esc(R.view_reports)}</b>; downloads (Excel / PDF) need <b>${esc(R.export_reports)}</b> and the central Export permission for HR attendance. Every export is recorded in the audit log.</p><p><button type="button" class="scc-link" id="sacHrFeat">Feature access for this panel (Employees & Roles) →</button></p>`);
    wireHr(el);
    $('sacHrFeat').onclick = () => go('employees', { tab: 'features' });
  };

  HRP.activity = async (el) => {
    const a = await get('/hr/audit?limit=200');
    el.innerHTML = card('HR configuration and activity', `<p><input type="search" id="sacHrAuQ" placeholder="Search action, person, reason" aria-label="Search audit" style="min-width:300px"></p><p class="scc-muted">${num(a.total)} entries (HR settings, rights, employees, attendance reviews, leave, onboarding, exits, login requests and deactivations).</p>`
      + table(['When', 'Who', 'Action', 'Panel', 'Record', 'Previous value', 'New value', 'Reason', 'Source'], a.items.map(auditRow), 'No HR activity yet.') + '<p><button type="button" class="scc-link" id="sacHrAudit">Full audit log →</button></p>');
    $('sacHrAudit').onclick = () => go('audit');
    $('sacHrAuQ').oninput = () => { const q = $('sacHrAuQ').value.trim().toLowerCase(); el.querySelectorAll('.scc-table tbody tr').forEach((tr) => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); }); };
  };

  /* ------------------------------------------------------------------ Support / Service Coordinator (2.10) and AMC Coordinator (2.11) */
  // 12 Dec 2026 (three-panel completion). One settings store per panel (app_settings support_panel_rules / amc_panel_rules)
  // plus the shared service rules (service_ops_rules); every save asks for a reason and is written to the audit log.
  const openTp = (key, view, section, params) => { restoreEmbedded(); if (window.tpPanel && window.tpPanel[key]) window.tpPanel[key].open(section || 'dashboard', params); else openView(view); syncNav(); };
  const limitForm = (id, rows, values, label) => hrForm(id, rows.map(([k, l, lo, hi]) => fIn(k, `${l} (${lo}–${hi})`, values[k], 'number', `min="${lo}" max="${hi}" required`)).join(''), label);
  const readNums = (fd, rows) => Object.fromEntries(rows.map(([k]) => [k, Number(fd.get(k))]));
  async function auditFor(el, actions, title) {
    const lists = await Promise.all(actions.map(([a, type]) => get(`/admin/audit-logs?${new URLSearchParams({ action: a, ...(type ? { entity_type: type } : {}), limit: '100' })}`).then((r) => r.items || []).catch(() => [])));
    const items = lists.flat().sort((x, y) => y.created_at - x.created_at).slice(0, 200);
    el.innerHTML = card(title, `<p><input type="search" id="sacTpAuQ" placeholder="Search action, person, reason" aria-label="Search audit" style="min-width:300px"></p><p class="scc-muted">${num(items.length)} entries: settings changes (with previous and new value, reason and source) and the panel's recorded actions.</p>`
      + table(['When', 'Who', 'Action', 'Panel', 'Record', 'Previous value', 'New value', 'Reason', 'Source'], items.map(auditRow), 'No activity recorded yet.') + '<p><button type="button" class="scc-link" id="sacTpAudit">Full audit log →</button></p>');
    $('sacTpAudit').onclick = () => go('audit');
    $('sacTpAuQ').oninput = () => { const q = $('sacTpAuQ').value.trim().toLowerCase(); el.querySelectorAll('.scc-table tbody tr').forEach((tr) => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); }); };
  }
  const tpKpis = (cards, tone) => `<div class="scc-kpis">${cards.map((c) => kpi(c.key, c.label, c.value, c.hint, tone && tone(c))).join('')}</div>`;

  const SCA = {};
  const SC_LIMITS = [['response_hours', 'An engineer should be assigned within (hours)', 1, 240], ['visit_overdue_days', 'A booked visit is overdue after its date by (days)', 0, 30],
    ['report_overdue_hours', 'Service report expected within (hours after the visit)', 1, 720], ['feedback_overdue_days', 'Customer feedback call expected within (days after resolution)', 1, 60],
    ['spare_overdue_days', 'A spare request is overdue after (days)', 1, 60], ['reopen_window_days', 'A new complaint on the same machine is a repeat within (days)', 1, 365], ['history_years', 'Service history shown for (years)', 1, 10]];
  SCA.overview = async (el) => {
    const [d, s, r] = await Promise.all([get('/service-coordinator/v2/dashboard?period=month'), get('/service-coordinator/v2/settings'), get('/service-ops/rules')]);
    const R = r.rules; const L = s.rules;
    el.innerHTML = `${tpKpis(d.cards, (c) => (/overdue|escalated|awaiting_spares/.test(c.key) && c.value ? 'amber' : ''))}
      ${card('Rules in force', `<dl class="scc-dl"><dt>Who assigns engineers</dt><dd>The Service Manager (the coordinator registers and follows up; no assignment)</dd>
        <dt>Closing a ticket</dt><dd>${R.coordinator_may_close ? 'The coordinator may close on the customer\'s confirmation' : 'Only the Service Manager closes'}${R.report_review_required ? '; the service report must be approved by the Service Manager first' : ''}</dd>
        <dt>Response time</dt><dd>Engineer within ${num(L.response_hours)} h · report within ${num(L.report_overdue_hours)} h · feedback call within ${num(L.feedback_overdue_days)} days · spares overdue after ${num(L.spare_overdue_days)} days</dd>
        <dt>Repeat complaint</dt><dd>Same machine within ${num(L.reopen_window_days)} days</dd>
        <dt>Request type</dt><dd>Service complaints come to this panel from the shared intake; an AMC or sales request is sent to the AMC Coordinator or Inside Sales with a reason (never re-created by hand).</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-tp-open="dashboard">Open the Support Coordinator panel</button> <span class="scc-muted">Prices, stock and service reports are not changed from the coordinator panel.</span></p>`)}`;
    el.querySelectorAll('[data-tp-open]').forEach((b) => b.addEventListener('click', () => openTp('scp', 'svccoord', b.dataset.tpOpen)));
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => openTp('scp', 'svccoord', 'tickets', { card: b.dataset.kpi })));
  };
  SCA.workflow = async (el) => {
    const r = (await get('/service-ops/rules')).rules;
    el.innerHTML = card('Complaint workflow (shared service rules)', `<p class="scc-muted">The same rules the Service Manager and the Service Engineer work with: one store, not a copy.</p>`
      + hrForm('sacScWf', `${fArea('intake_sources', 'Extra complaint sources (comma or one per line; the built-in list always stays)', (r.intake_sources || []).join('\n'), 3)}${fArea('complaint_categories', 'Complaint categories (empty = built-in categories)', (r.complaint_categories || []).join('\n'), 4)}
        ${['low', 'normal', 'high', 'urgent'].map((k) => fIn(`p_${k}`, `Name of priority "${k}"`, r.priority_labels[k])).join('')}
        ${fBox('auto_assign_engineer', 'The CRM assigns the engineer by itself for every other source (off: the Service Manager assigns, the CRM only recommends)', r.auto_assign_engineer)}${fBox('coordinator_may_close', 'The coordinator may close a ticket on the customer\'s confirmation', r.coordinator_may_close)}
        ${fBox('report_review_required', 'The Service Manager approves the service report before closure', r.report_review_required)}${fIn('confirm_due_hours', 'Customer confirmation expected within (hours, 1–720)', r.confirm_due_hours, 'number', 'min="1" max="720"')}${fIn('followup_due_days', 'Default next follow-up for a complaint needing clarification (days, 0–60)', r.followup_due_days, 'number', 'min="0" max="60"')}
        ${fBox('remote_fix_allowed', 'A Service Engineer may record a fix done by phone / video without a visit (the report is reviewed as usual)', r.remote_fix_allowed !== false)}${fArea('pm_checklist_items', 'AMC maintenance checklist, one item per line (empty = no checklist; when set, the engineer fills it in before completing the visit)', (r.pm_checklist_items || []).join('\n'), 5)}
        ${fArea('pm_checklist_by_type', 'Checklist per machine type (overrides the list above for that type). Write the machine type code in brackets, then one item per line, e.g. [VFFS] then its items. Codes: VFFS, CSM, HFFS, WEIGHER, FILLING, CAPPING, LABELLING, INDUCTION, CARTON, BAGGING, WRAPPING, VACUUM, STRAPPING, CODER, CONVEYOR, FOOD, LINE, SEALING', Object.entries(r.pm_checklist_by_type || {}).map(([k, v]) => `[${k}]\n${v.join('\n')}`).join('\n\n'), 8)}
        ${fIn('repeat_window_days', 'Repeat complaint review window (days, 1–365): a complaint for the same customer or machine within this time is marked as repeat', r.repeat_window_days || 90, 'number', 'min="1" max="365"')}`, 'Save complaint workflow'));
    submitOnce($('sacScWf'), (fd, f) => save('/service-ops/rules', 'PUT', { intake_sources: hrLines(fd.get('intake_sources')), complaint_categories: hrLines(fd.get('complaint_categories')),
      priority_labels: Object.fromEntries(['low', 'normal', 'high', 'urgent'].map((k) => [k, String(fd.get(`p_${k}`) || '').trim()])),
      auto_assign_engineer: f.querySelector('[name="auto_assign_engineer"]').checked, coordinator_may_close: f.querySelector('[name="coordinator_may_close"]').checked, report_review_required: f.querySelector('[name="report_review_required"]').checked,
      confirm_due_hours: Number(fd.get('confirm_due_hours')), followup_due_days: Number(fd.get('followup_due_days')),
      remote_fix_allowed: f.querySelector('[name="remote_fix_allowed"]').checked, pm_checklist_items: String(fd.get('pm_checklist_items') || '').split('\n').map((x) => x.trim()).filter(Boolean),
      pm_checklist_by_type: String(fd.get('pm_checklist_by_type') || '').split('\n').reduce((acc, line) => { const t = line.trim(); const m = t.match(/^\[([A-Za-z]+)\]$/); if (m) { acc.cur = m[1].toUpperCase(); acc.out[acc.cur] = acc.out[acc.cur] || []; } else if (t && acc.cur) acc.out[acc.cur].push(t); return acc; }, { cur: null, out: {} }).out,
      repeat_window_days: Number(fd.get('repeat_window_days')) }, 'Complaint workflow'));
  };
  // 20 Dec 2026 (2.10 completion): every Support Coordinator setting, grouped, drawn from the server's own list (META), so a
  // new setting appears here without a screen change. The server checks each value and keeps the before / after in the audit log.
  SCA.rules = async (el) => {
    const s = await get('/service-coordinator/v2/settings');
    if (s.meta && s.groups) {
      const fld = (k, m) => { const v = s.rules[k]; const lab = `${m.label}${m.type === 'number' ? ` (${m.lo}–${m.hi})` : ''}`;
        if (m.type === 'boolean') return fBox(k, m.label, v);
        if (m.type === 'choice') return `<label class="scc-field">${esc(m.label)}<select name="${k}">${Object.entries(m.options).map(([o, l]) => `<option value="${esc(o)}"${String(v) === o ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
        return fIn(k, lab, v, m.type === 'time' ? 'time' : 'number', m.type === 'number' ? `min="${m.lo}" max="${m.hi}" required` : 'required'); };
      const groups = Object.entries(s.groups).map(([g, gl]) => { const keys = Object.entries(s.meta).filter(([, m]) => m.group === g); return keys.length ? `<fieldset class="scc-fieldset"><legend>${esc(gl)}</legend>${keys.map(([k, m]) => fld(k, m)).join('')}</fieldset>` : ''; }).join('');
      el.innerHTML = card('Deadlines, calls, visits and closure', `<p class="scc-muted">First response, engineer assignment, visit booking and resolution are measured separately. A missed deadline reminds and escalates; it never moves the ticket to another engineer. No resolution deadline is set (0) until you decide one. Working hours count for High, Normal and Low.</p>${hrForm('sacScRules', groups, 'Save settings')}`);
      submitOnce($('sacScRules'), (fd, f) => save('/service-coordinator/v2/settings', 'PUT', Object.fromEntries(Object.entries(s.meta).map(([k, m]) => [k, m.type === 'boolean' ? f.querySelector(`[name="${k}"]`).checked : m.type === 'number' ? Number(fd.get(k)) : String(fd.get(k) || '')])), 'Support Coordinator settings'));
      return;
    }
    el.innerHTML = card('Response and overdue limits', `<p class="scc-muted">These limits drive the Support Coordinator's cards and exception queues (overdue response, visits, reports, spares, feedback, repeat complaints). Defaults: ${esc(SC_LIMITS.map(([k, l]) => `${l.replace(/ \(.*$/, '')} ${s.defaults[k]}`).join(' · '))}.</p>`
      + limitForm('sacScRules', SC_LIMITS, s.rules, 'Save limits'));
    submitOnce($('sacScRules'), (fd) => save('/service-coordinator/v2/settings', 'PUT', readNums(fd, SC_LIMITS), 'Support Coordinator limits'));
  };
  SCA.activity = (el) => auditFor(el, [['support_panel_rules_saved'], ['service_rules_saved'], ['request_type_correction', 'service_complaint'], ['service_report_reminder'], ['service_report_exported']], 'Support Coordinator configuration and activity');

  const ACA = {};
  const AC_LIMITS = [['request_overdue_days', 'A new AMC request is overdue after (days)', 1, 60], ['proposal_overdue_days', 'A renewal proposal waiting is overdue after (days)', 1, 60],
    ['renewal_followup_gap_days', 'A contract due for renewal with no contact is an exception after (days)', 1, 90], ['pm_confirm_days', 'A maintenance visit not confirmed with the customer is flagged this many days before', 1, 30], ['history_years', 'Customer and machine history shown for (years)', 1, 15],
    ['visit_overdue_manager_days', 'An overdue maintenance visit goes to the Service Manager after (days overdue)', 0, 30], ['visit_overdue_top_days', 'Then to the State Head and Super Admin after (days overdue)', 1, 60],
    ['payment_escalate_days', 'An unpaid AMC instalment goes to the Service Manager and Super Admin after (days past due)', 1, 90], ['payment_holds_pm', 'Unpaid AMC instalment holds maintenance visits (1 = yes, 0 = no)', 0, 1]];
  ACA.overview = async (el) => {
    const [d, s] = await Promise.all([get('/amc-coordinator/v2/dashboard?period=month'), get('/amc-coordinator/v2/settings')]);
    el.innerHTML = `${tpKpis(d.cards, (c) => (/expired|overdue|renewal_fu/.test(c.key) && c.value ? 'amber' : ''))}
      ${card('Rules in force', `<dl class="scc-dl"><dt>Renewal</dt><dd>Never automatic: the coordinator follows up, a manager prepares the proposal, someone with the AMC Approve right approves it, the customer decides.</dd>
        <dt>Expiry reminders</dt><dd>${esc(s.reminder_days.join(' / '))} days before expiry</dd>
        <dt>Exceptions</dt><dd>Requests after ${num(s.rules.request_overdue_days)} days · proposals after ${num(s.rules.proposal_overdue_days)} days · no renewal contact for ${num(s.rules.renewal_followup_gap_days)} days · visit not confirmed ${num(s.rules.pm_confirm_days)} days before</dd>
        <dt>Engineers</dt><dd>The Service Manager assigns engineers to maintenance visits; the engineer completes the visit with the report. An overdue visit is never moved automatically: the engineer and coordinator are reminded, the Service Manager after ${num(s.rules.visit_overdue_manager_days)} day(s), State Head and Super Admin after ${num(s.rules.visit_overdue_top_days)} day(s); only a person reassigns it, with a reason.</dd>
        <dt>Payments</dt><dd>Instalments come from the contract's billing terms; Accounts confirms each one (Finance > Approvals > AMC payments). Due date: Accounts and the coordinator are reminded; after ${num(s.rules.payment_escalate_days)} day(s) unpaid, the Service Manager and Super Admin. ${Number(s.rules.payment_holds_pm) === 1 ? 'An unpaid instalment past due holds maintenance visits.' : 'Maintenance visits go ahead while a payment is open.'}</dd>
        <dt>Prices</dt><dd>Set by the authorised approver; the coordinator registers requests without a price.</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-tp-open="dashboard">Open the AMC Coordinator panel</button></p>`)}`;
    el.querySelectorAll('[data-tp-open]').forEach((b) => b.addEventListener('click', () => openTp('acp', 'amccoord', b.dataset.tpOpen)));
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => openTp('acp', 'amccoord', 'cardlist', { card: b.dataset.kpi })));
  };
  ACA.rules = async (el) => {
    const s = await get('/amc-coordinator/v2/settings');
    el.innerHTML = card('Expiry reminders and visit notice', hrForm('sacAcRem', fIn('amc_reminder_days', 'Remind this many days before expiry (comma separated, 1–365)', s.reminder_days.join(', '), 'text', 'required pattern="[0-9 ,]+"') + fIn('amc_visit_notice_days', 'Maintenance visit is "due" this many days ahead (1–90; shared with the Service Manager)', s.visit_notice_days, 'number', 'min="1" max="90" required'), 'Save reminders')
        + '<p class="scc-muted">Reminders are in-CRM notices to the AMC Coordinator; nothing is sent to customers automatically.</p>')
      + card('Overdue limits', limitForm('sacAcRules', AC_LIMITS, s.rules, 'Save limits'));
    submitOnce($('sacAcRem'), (fd) => save('/amc-coordinator/v2/settings', 'PUT', { amc_reminder_days: String(fd.get('amc_reminder_days')).split(',').map((x) => Number(x.trim())).filter((n) => n > 0), amc_visit_notice_days: Number(fd.get('amc_visit_notice_days')) }, 'AMC reminders and visit notice'));
    submitOnce($('sacAcRules'), (fd) => save('/amc-coordinator/v2/settings', 'PUT', readNums(fd, AC_LIMITS), 'AMC Coordinator limits'));
  };
  ACA.activity = (el) => auditFor(el, [['amc_panel_rules_saved'], ['service_rules_saved'], ['amc_request_validated'], ['request_type_correction', 'amc_request'], ['amc_report_exported']], 'AMC Coordinator configuration and activity');

  // Purchase / Stores / Spare Parts (spec 2.13, 12 Dec 2026). One settings store per rule: purchase_panel_rules and
  // stores_rules via PUT /purchase-panel/v2/settings, the PO approval limit via the existing operations rules.
  // Digital Marketing Manager (2.15) + Executive (2.16), 13 Dec 2026. One rule store (/marketing-hub/policy) for both
  // panels; every change asks for a reason (10+ characters on this store) and is audited with old and new values.
  // Integration credentials live in the server environment: only their presence is shown, never a value.
  const MKA = {};
  const MK_REM = [['publish_reminder_hours', 'Remind the owner this many hours before a scheduled post', 1, 720], ['approval_reminder_hours', 'Remind the reviewer when content waits for approval longer than (hours)', 1, 720],
    ['revision_reminder_days', 'Remind the owner when returned content is not resubmitted within (days)', 1, 60], ['campaign_reminder_days', 'Remind before a campaign starts or ends (days ahead)', 0, 30],
    ['low_lead_threshold_7d', 'Alert the Marketing Manager when marketing enquiries in 7 days fall below (0 = off)', 0, 100000]];
  const MK_TYPE_LABEL = (t) => t.replace(/_/g, ' ');
  async function mkSave(path, method, body, what) {
    const reason = await askReason(what);
    if (!reason) { flash('Not saved: no reason given.', 'warn'); return null; }
    if (reason.length < 10) { flash(`${what} was not saved: write a reason of at least 10 characters.`, 'warn'); return null; }
    try { const r = await window.api(path, { method, body: { ...body, reason }, headers: reasonHeaders(reason) }); flash(`${what} saved. Recorded in the audit log.`, 'ok'); return r || {}; }
    catch (e) { flash(`${what} was not saved: ${e.message || 'error'}`, 'error'); return null; }
  }
  const mkPolicy = (policy, what) => mkSave('/marketing-hub/policy', 'PUT', { policy }, what);
  const mkSel = (name, label, value, options) => `<label class="scc-field">${esc(label)}<select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const mkOpen = (el) => el.querySelectorAll('[data-mk-open]').forEach((b) => b.addEventListener('click', () => { const [k, v] = b.dataset.mkOpen.split(':'); openTp(k, v, 'dashboard'); }));
  MKA.overview = async (el, panel) => {
    const [pol, team, integ] = await Promise.all([get('/marketing-hub/policy'), get('/marketing-hub/responsibilities'), get('/marketing-hub/integrations').catch(() => ({ rows: [] }))]);
    const P = pol.policy; const ext = (integ.rows || []).filter((r) => !r.internal);
    const connected = ext.filter((r) => r.status === 'connected').length;
    const unassigned = team.rows.filter((r) => r.tier === 'sub_marketer' && !(r.responsibilities || []).length);
    el.innerHTML = `${card('Rules in force', `<dl class="scc-dl">
        <dt>Content approval</dt><dd>${num(P.content_types_requiring_approval.length)} of ${num(pol.defaults.content_types_requiring_approval.length)} content types need the Marketing Manager's approval before publishing; a material change after approval always needs approval again.</dd>
        <dt>Publishing</dt><dd>${P.executive_can_publish ? 'Executives may publish approved content (manual publishing with the live link as evidence)' : 'Only the Marketing Manager publishes'}. Scheduled is never shown as published.</dd>
        <dt>Campaigns</dt><dd>Paid campaigns: the Marketing Manager recommends, the Super Admin approves the budget. Organic campaigns: approved by ${P.organic_campaign_approver === 'super_admin' ? 'the Super Admin' : 'the Marketing Manager (never their own)'}. Strategy / master plan: the Super Admin.</dd>
        <dt>Delegated budgets</dt><dd>${Number(P.delegation_max_amount) ? `The Manager may delegate up to ₹ ${num(P.delegation_max_amount)} per executive per campaign` : 'No cap set: delegations are limited only by the approved campaign budget'}${Number(P.delegation_sa_approval_above) ? `; above ₹ ${num(P.delegation_sa_approval_above)} the Super Admin approves` : ''}. Executives can never spend above their delegation.</dd>
        <dt>Executives</dt><dd>See ${P.executive_lead_scope === 'all_marketing' ? 'all marketing enquiries' : 'enquiries from their own campaigns and channels'} without contact details or money · downloads ${P.executive_can_export ? 'allowed' : 'not allowed'} · ${unassigned.length ? `<b>${num(unassigned.length)} without a responsibility</b> (they cannot open any channel)` : 'every executive has a responsibility'}.</dd>
        <dt>Measurement</dt><dd>CPA counts ${esc(P.cpa_event.replace(/_/g, ' '))}s · attribution window ${num(P.attribution_window_days)} days · profit ROI is not calculated (margins stay restricted).</dd>
        <dt>Integrations</dt><dd>${num(connected)} of ${num(ext.length)} external platforms verified as connected. Nothing is shown as connected until a live check succeeds.</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-mk-open="mkm:mkmpanel">Open the Marketing Manager panel</button> <button type="button" class="btn btn-ghost btn-sm" data-mk-open="mke:mkepanel">Open the Marketing Executive panel</button></p>`)}`;
    mkOpen(el);
  };
  MKA.strategy = async (el) => {
    const pol = await get('/marketing-hub/policy'); const P = pol.policy;
    el.innerHTML = card('Strategy and campaign approval', hrForm('sacMkStr', `${mkSel('organic_campaign_approver', 'Organic (unpaid) campaigns are approved by', P.organic_campaign_approver, [['marketing_manager', 'Marketing Manager (never their own campaign)'], ['super_admin', 'Super Admin']])}
        <dl class="scc-dl"><dt>Paid campaigns</dt><dd>The Marketing Manager recommends; the Super Admin approves the budget (fixed rule). A paid campaign cannot be launched or receive spend before that approval.</dd>
        <dt>Strategy / master plan</dt><dd>Prepared by the Marketing Manager, approved by the Super Admin (fixed: nobody approves their own plan).</dd>
        <dt>Activation</dt><dd>Only approved campaigns can be launched; pausing, resuming and completing are recorded with the person and time.</dd>
        <dt>Channels</dt><dd>SEO &amp; Organic, Meta Ads, Google Ads, YouTube, Website &amp; CRO, Social Media. Which executive works on which channel is set in Roles &amp; Responsibilities.</dd></dl>`, 'Save campaign rule'));
    submitOnce($('sacMkStr'), (fd) => mkPolicy({ organic_campaign_approver: fd.get('organic_campaign_approver') }, 'Organic campaign approver'));
  };
  MKA.content = async (el) => {
    const pol = await get('/marketing-hub/policy'); const P = pol.policy; const all = pol.defaults.content_types_requiring_approval;
    el.innerHTML = card('Content that needs approval before publishing', hrForm('sacMkTypes', `<div class="scc-check-grid">${all.map((t) => fBox(`ct_${t}`, MK_TYPE_LABEL(t), P.content_types_requiring_approval.includes(t))).join('')}</div>
        <p class="scc-muted">The approver is the Marketing Manager (never the person who made the content). The server refuses publishing an unapproved item, also through direct API requests.</p>`, 'Save approval list'))
      + card('Publishing', hrForm('sacMkPub', `${fBox('executive_can_publish', 'Executives may publish approved content themselves (manual publishing with the live link as evidence)', P.executive_can_publish)}
        <dl class="scc-dl"><dt>Revisions</dt><dd>A material change after approval or publishing creates a new version and needs approval again (fixed rule).</dd>
        <dt>Scheduled vs published</dt><dd>Scheduled content is never shown as published; publishing needs the live link.</dd>
        <dt>Assets</dt><dd>Approved assets are shared with the marketing team; invoices and confidential files are uploaded and opened only by the Marketing Manager; every download is audited.</dd></dl>`, 'Save publishing rule'));
    submitOnce($('sacMkTypes'), (fd, f) => mkPolicy({ content_types_requiring_approval: all.filter((t) => f.querySelector(`[name="ct_${t}"]`).checked) }, 'Content approval list'));
    submitOnce($('sacMkPub'), (fd, f) => mkPolicy({ executive_can_publish: f.querySelector('[name="executive_can_publish"]').checked }, 'Executive publishing permission'));
  };
  MKA.budget = async (el) => {
    const pol = await get('/marketing-hub/policy'); const P = pol.policy;
    el.innerHTML = card('Delegated advertising budgets', hrForm('sacMkDel', `${fIn('delegation_max_amount', 'Most the Marketing Manager may delegate to one executive per campaign (₹, 0 = no cap beyond the approved campaign budget)', P.delegation_max_amount, 'number', 'min="0" max="10000000000" step="1" required')}
        ${fIn('delegation_sa_approval_above', 'Delegations above this amount need the Super Admin (₹, 0 = never)', P.delegation_sa_approval_above, 'number', 'min="0" max="10000000000" step="1" required')}`, 'Save delegation limits'))
      + card('Approval and visibility (fixed rules)', `<dl class="scc-dl"><dt>Budget approval</dt><dd>Campaign budgets, monthly allocations and every change (increase, reduction, reallocation, exception) are approved by the Super Admin. The Marketing Manager requests; nobody approves their own request.</dd>
        <dt>Alerts</dt><dd>The budget warning percentage is in System Settings → Operations rules (shared with the existing Marketing screen); overspend is refused, not only warned.</dd>
        <dt>Visibility</dt><dd>Marketing Manager: approved budget, spend, cost per enquiry, ROAS and attributed confirmed order value. Executives: only their own delegated budget and their own spend lines.</dd>
        <dt>Invoices and payments</dt><dd>Marketing records vendor invoices; only Accounts marks them paid.</dd>
        <dt>Gross margin</dt><dd>Never shown to marketing; profit ROI shows "Unavailable".</dd></dl>`);
    submitOnce($('sacMkDel'), (fd) => mkPolicy({ delegation_max_amount: Number(fd.get('delegation_max_amount')), delegation_sa_approval_above: Number(fd.get('delegation_sa_approval_above')) }, 'Delegation limits'));
  };
  MKA.leads = async (el) => {
    const pol = await get('/marketing-hub/policy'); const P = pol.policy;
    el.innerHTML = card('Marketing enquiry visibility', hrForm('sacMkLead', `${mkSel('executive_lead_scope', 'Executives see enquiries from', P.executive_lead_scope, [['own_campaigns', 'their own campaigns and channels'], ['all_marketing', 'all marketing campaigns']])}
        ${fBox('executive_sees_assignee', 'Executives see which Sales Engineer an enquiry was assigned to', P.executive_sees_assignee)}
        <p class="scc-muted">Contact details (phone, e-mail) and money are never shown to executives. Marketing never assigns enquiries: every enquiry goes through the existing central intake, which assigns the Sales Engineer.</p>`, 'Save visibility'))
      + card('Attribution and measurement', hrForm('sacMkMeas', `${fIn('attribution_window_days', 'Attribution window (days, 1–730): how far back the reports look by default', P.attribution_window_days, 'number', 'min="1" max="730" required')}
        ${mkSel('cpa_event', 'Cost per acquisition counts', P.cpa_event, [['confirmed_order', 'confirmed orders'], ['quotation', 'quotations'], ['qualified', 'qualified enquiries']])}
        <p class="scc-muted">Attribution is written once when an enquiry is captured (campaign link, UTM tags, form id, click id or manual marketing submission) and never guessed; an enquiry without evidence is "Unattributed". Lead-quality feedback is a fixed list of reasons and never changes the enquiry or its owner.</p>`, 'Save measurement rules'));
    submitOnce($('sacMkLead'), (fd, f) => mkPolicy({ executive_lead_scope: fd.get('executive_lead_scope'), executive_sees_assignee: f.querySelector('[name="executive_sees_assignee"]').checked }, 'Marketing enquiry visibility'));
    submitOnce($('sacMkMeas'), (fd) => mkPolicy({ attribution_window_days: Number(fd.get('attribution_window_days')), cpa_event: fd.get('cpa_event') }, 'Attribution and measurement rules'));
  };
  MKA.automation = async (el) => {
    const [pol, plans, team] = await Promise.all([get('/marketing-hub/policy'), get('/marketing-hub/plans').catch(() => ({ rows: [] })), get('/marketing-hub/responsibilities')]);
    const P = pol.policy; const planRows = plans.rows || plans.plans || []; const people = team.rows || [];
    const planName = (id) => (planRows.find((p) => p.id === id) || {}).title || id; const who = (id) => (people.find((u) => u.id === id) || {}).name || 'the Marketing Manager';
    const rec = P.recurring_tasks || [];
    const CHS = [['seo', 'SEO & Organic'], ['meta', 'Meta Ads'], ['google', 'Google Ads'], ['youtube', 'YouTube'], ['website', 'Website & CRO'], ['social', 'Social Media']];
    el.innerHTML = card('Reminders and alerts', limitForm('sacMkRem', MK_REM, P, 'Save reminders') + '<p class="scc-muted">In-CRM notices only (bell and the panels\' Notifications), one per item per period at most. Nothing is sent to customers or posted to any platform. Escalation: overdue and waiting items go to the Marketing Manager; budget and integration problems also to the Super Admin.</p>')
      + card('Recurring marketing tasks', `${rec.length ? table(['Task', 'Every', 'Channel', 'Plan', 'Owner', ''], rec.map((r, i) => `<tr><td>${esc(r.title)}</td><td>${esc(r.every)}</td><td>${esc(r.channel)}</td><td>${esc(planName(r.plan_id))}</td><td>${esc(r.owner_id ? who(r.owner_id) : 'Marketing Manager')}</td><td><button type="button" class="btn btn-ghost btn-sm" data-mk-rdel="${i}">Remove</button></td></tr>`)) : '<p class="scc-muted">No recurring task set.</p>'}
        ${planRows.length ? hrForm('sacMkRec', `${fIn('title', 'Task title', '', 'text', 'minlength="3" maxlength="160" required')}${mkSel('every', 'Every', 'monthly', [['weekly', 'week'], ['monthly', 'month']])}${mkSel('channel', 'Channel', 'seo', CHS)}
          ${mkSel('work_type', 'Work type', 'content', [['content', 'Content'], ['campaign', 'Campaign'], ['audit', 'Audit'], ['reporting', 'Reporting'], ['optimization', 'Optimisation'], ['website', 'Website'], ['other', 'Other']])}
          ${mkSel('plan_id', 'Marketing plan', planRows[0].id, planRows.map((p) => [p.id, p.title]))}${mkSel('owner_id', 'Owner', '', [['', 'Marketing Manager'], ...people.map((u) => [u.id, u.name])])}`, 'Add recurring task') : '<p class="scc-muted">Create a marketing plan first; recurring tasks are created inside a plan.</p>'}
        <p class="scc-muted">The hourly automation creates each task once per week or month (never twice) and notifies its owner.</p>`)
      + card('Reports and downloads', hrForm('sacMkExp', `${fBox('executive_can_export', 'Executives may download marketing reports (CSV) they can see; the whole customer database is never exportable', P.executive_can_export)}
        <p class="scc-muted">Report E (Budget &amp; ROI) is for the Marketing Manager only. Weekly and monthly report schedules are set by the Marketing Manager in Reports &amp; Analytics; downloads also need the Export right in the permission matrix.</p>`, 'Save download rule'))
      + card('Automation run', `<p class="scc-muted">Runs every hour on the server: reminders, approvals waiting, revisions, overdue work, campaign dates, budget and delegation thresholds, low enquiries, failed captures and synchronisations, optimisation reviews and recurring tasks.</p><p><button type="button" class="btn btn-ghost btn-sm" id="sacMkSweep">Run it now</button> <span id="sacMkSweepOut" class="scc-muted"></span></p>`);
    submitOnce($('sacMkRem'), (fd) => mkPolicy(readNums(fd, MK_REM), 'Marketing reminders'));
    if ($('sacMkRec')) submitOnce($('sacMkRec'), (fd) => mkPolicy({ recurring_tasks: [...rec, { title: fd.get('title'), every: fd.get('every'), channel: fd.get('channel'), work_type: fd.get('work_type'), plan_id: fd.get('plan_id'), owner_id: fd.get('owner_id') ? Number(fd.get('owner_id')) : null }] }, 'Recurring marketing task'));
    el.querySelectorAll('[data-mk-rdel]').forEach((b) => b.addEventListener('click', async () => { if (await mkPolicy({ recurring_tasks: rec.filter((_, i) => i !== Number(b.dataset.mkRdel)) }, 'Recurring marketing task removed')) render(); }));
    submitOnce($('sacMkExp'), (fd, f) => mkPolicy({ executive_can_export: f.querySelector('[name="executive_can_export"]').checked }, 'Executive report downloads'));
    $('sacMkSweep').onclick = async () => { const o = $('sacMkSweepOut'); o.textContent = 'Running…'; try { const r = await window.api('/marketing-hub/sweep', { method: 'POST' }); o.textContent = `Done: ${Object.entries(r || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(' · ') || 'no action needed'}`; } catch (e) { o.textContent = `Could not run: ${e.message || 'error'}`; } };
  };
  MKA.roles = async (el) => {
    const t = await get('/marketing-hub/responsibilities'); const opts = Object.entries(t.options);
    const rows = t.rows.filter((r) => r.tier === 'sub_marketer');
    el.innerHTML = card('Executive responsibilities and channel access', `<p class="scc-muted">One executive may hold several responsibilities. A responsibility decides which channels the executive can open and work on; executives cannot change their own. The Marketing Manager sees all channels. Role and feature rights (view, create, edit, approve, export) are in Feature access and the permission matrix.</p>
      ${rows.length ? rows.map((r) => `<div class="scc-mk-person"><h3>${esc(r.name)}</h3>${hrForm(`sacMkR${r.id}`, `<div class="scc-check-grid">${opts.map(([k, o]) => fBox(`r_${k}`, `${o.label} (${o.channels.length > 4 ? 'all channels' : o.channels.join(', ')})`, (r.responsibilities || []).includes(k))).join('')}</div>`, 'Save')}</div>`).join('') : '<p class="scc-muted">No active Digital Marketing Executive.</p>'}`);
    rows.forEach((r) => submitOnce($(`sacMkR${r.id}`), (fd, f) => mkSave(`/marketing-hub/responsibilities/${r.id}`, 'PUT', { responsibilities: opts.map(([k]) => k).filter((k) => f.querySelector(`[name="r_${k}"]`).checked) }, `Responsibilities of ${r.name}`)));
  };
  MKA.integrations = async (el) => {
    const d = await get('/marketing-hub/integrations');
    el.innerHTML = card('Marketing integrations', `<p class="scc-muted">Credentials are kept in the server environment by IT; only whether each one is present is shown. A platform shows "Connected" only after a live check succeeds. Spending limits on ad platforms must be set and verified in the platform itself before external budget limits are claimed.</p>`
      + table(['Platform', 'Status', 'Credentials (names only)', 'Account · last success', 'Data source'], d.rows.map((r) => { const have = r.credentials.filter((c) => c.present).length; const miss = r.credentials.filter((c) => !c.present).map((c) => c.name); return `<tr><td><b>${esc(r.label)}</b><br><small class="scc-muted">${esc(r.sync_method || '')}</small></td><td>${esc(r.status_label)}${r.failure_count ? `<br><small>${num(r.failure_count)} failure(s)</small>` : ''}</td>
        <td>${r.internal ? 'Not needed' : r.credentials.length ? `${num(have)} of ${num(r.credentials.length)} present${miss.length ? `<br><small class="scc-muted">Missing: ${esc(miss.join(', '))}</small>` : ''}` : '—'}</td><td>${esc(r.account_ref || '—')}<br><small class="scc-muted">${r.last_success_at ? esc(new Date(r.last_success_at).toLocaleString('en-IN')) : 'never'}</small></td>
        <td>${r.internal ? 'CRM (internal)' : `<button type="button" class="btn btn-ghost btn-sm" data-mk-manual="${esc(r.provider)}" data-on="${r.status === 'manual' ? '0' : '1'}">${r.status === 'manual' ? 'Stop manual entry' : 'Use manual entry'}</button>`}</td></tr>`; }), 'No integrations.'));
    el.querySelectorAll('[data-mk-manual]').forEach((b) => b.addEventListener('click', async () => { if (await mkSave(`/marketing-hub/integrations/${b.dataset.mkManual}/manual`, 'POST', { on: b.dataset.on === '1' }, 'Integration data source')) render(); }));
  };
  MKA.access = (el, p) => GENERIC.access(el, p);
  MKA.audit = async (el) => {
    const d = await get('/marketing-hub/audit?size=200');
    el.innerHTML = card('Marketing audit history: settings, approvals and permission changes (old and new values, person, time, reason)', `<p><input type="search" id="sacMkAuQ" placeholder="Search action, person, reason" aria-label="Search marketing audit" style="min-width:300px"></p>`
      + table(['When', 'Who', 'Action', 'Record', 'Details'], (d.rows || []).map((r) => `<tr><td>${esc(new Date(r.created_at).toLocaleString('en-IN'))}</td><td>${esc(r.actor)}</td><td>${esc(String(r.action || '').replace(/^marketing_/, '').replace(/_/g, ' '))}</td><td>${esc(r.entity_id || '')}</td><td><small>${esc(String(r.details || '').slice(0, 300))}</small></td></tr>`), 'No marketing activity yet.'));
    $('sacMkAuQ').oninput = () => { const q = $('sacMkAuQ').value.trim().toLowerCase(); el.querySelectorAll('.scc-table tbody tr').forEach((tr) => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); }); };
  };

  const PURA = {};
  const PUR_LIMITS = [['delivery_reminder_days', 'Remind Purchase this many days before a supplier delivery is due', 0, 30], ['approval_reminder_days', 'Remind approvers when a request or PO waits this many days', 1, 30],
    ['issue_overdue_days', 'An approved material / spare request not issued is overdue after (days)', 1, 60], ['spare_delay_days', 'A spare request still open is delayed after (days)', 1, 60]];
  const purSave = (body, what) => save('/purchase-panel/v2/settings', 'PUT', body, what);
  const purOpen = (el) => el.querySelectorAll('[data-tp-open]').forEach((b) => b.addEventListener('click', () => openTp('pup', 'purpanel', b.dataset.tpOpen)));
  PURA.overview = async (el) => {
    const [d, s] = await Promise.all([get('/purchase-panel/v2/dashboard'), get('/purchase-panel/v2/settings')]);
    const R = s.rules; const S = s.stores;
    el.innerHTML = `${tpKpis(d.cards, (c) => (/overdue|out_of_stock|low_stock/.test(c.key) && c.value ? 'amber' : ''))}
      ${card('Rules in force', `<dl class="scc-dl"><dt>Approvals</dt><dd>${s.approval.mode === 'super_admin' ? `Company approval policy: the Super Admin gives the final approval for purchase requests, orders and stock adjustments${s.po_limit ? `; Purchase users with the Approve right may also approve purchase orders up to ₹ ${num(s.po_limit)} (all lines priced)` : ''}` : 'Role-based: users with the Approve right on Purchase &amp; Inventory approve purchase requests, orders and stock adjustments'}. Nobody approves their own request or order${S.self_approval_exception ? ' (exception switched on for single-person stores)' : ''}.</dd>
        <dt>Goods receipt</dt><dd>${R.inspection_required ? 'Every receipt waits for inspection before stock' : 'Accepted goods enter stock at receipt; inspection is optional'} · ${R.excess_receipt_pct ? `up to ${num(R.excess_receipt_pct)}% above the order can be received, the extra waits for an approver` : 'nothing above the ordered quantity is received'}</dd>
        <dt>Transfers</dt><dd>${R.transfer_in_transit ? 'Goods are in transit until received at the destination store' : 'Transfers move stock at once'}</dd>
        <dt>Stores</dt><dd>${esc((S.locations || []).join(', '))}</dd>
        <dt>Reminders</dt><dd>Delivery due ${num(R.delivery_reminder_days)} days ahead · approvals after ${num(R.approval_reminder_days)} days · issue overdue after ${num(R.issue_overdue_days)} days · spare delay after ${num(R.spare_delay_days)} days · overdue deliveries also go to ${R.escalation_user_ids.length ? esc(s.people.filter((u) => R.escalation_user_ids.includes(u.id)).map((u) => u.name).join(', ')) : 'nobody extra'}</dd>
        <dt>Finance</dt><dd>Supplier invoices, three-way matching and payments are with Accounts (Finance panel); Purchase cannot record or pay them.</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-tp-open="dashboard">Open the Purchase &amp; Stores panel</button></p>`)}`;
    purOpen(el);
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => { const c = d.cards.find((x) => x.key === b.dataset.kpi); const t = (c && c.target) || {}; openTp('pup', 'purpanel', t.section || 'dashboard'); }));
  };
  PURA.approvals = async (el) => {
    const [s, o] = await Promise.all([get('/purchase-panel/v2/settings'), get('/settings/ops-rules')]);
    el.innerHTML = card('Purchase order approval limit', `<p class="scc-muted">${s.approval.mode === 'super_admin' ? 'Company approval policy is "Super Admin approves" (System Settings): the Super Admin gives final approvals. This limit lets Purchase users with the Approve right approve purchase orders up to the amount (0 = off).' : 'Company approval policy is role-based: users with the Approve right on Purchase &amp; Inventory (Roles &amp; access) approve. This limit also lets them approve purchase orders without the Super Admin up to the amount (0 = off).'} It is the same limit as Setup → Operations rules (one store).</p>`
        + hrForm('sacPurLimit', fIn('purchase_po_limit', 'Purchase approvers may approve purchase orders up to (₹, 0 = off)', o.rules.purchase_po_limit, 'number', 'min="0" max="100000000" step="1" required'), 'Save limit'))
      + card('Self-approval', hrForm('sacPurSelf', fBox('self_approval_exception', 'Allow a person to approve their own purchase request / order / adjustment (only for a one-person store; every such approval is flagged in the audit log)', s.stores.self_approval_exception), 'Save'));
    submitOnce($('sacPurLimit'), (fd) => save('/settings/ops-rules', 'PUT', { ...o.rules, purchase_po_limit: Number(fd.get('purchase_po_limit')) }, 'Purchase order approval limit'));
    submitOnce($('sacPurSelf'), (fd, f) => purSave({ stores: { self_approval_exception: f.querySelector('[name="self_approval_exception"]').checked } }, 'Self-approval exception'));
  };
  PURA.inventory = async (el) => {
    const s = await get('/purchase-panel/v2/settings'); const R = s.rules;
    el.innerHTML = card('Goods receipt and stock rules', hrForm('sacPurInv', `${fBox('inspection_required', 'Every goods receipt waits for inspection before it enters stock', R.inspection_required)}
        ${fIn('excess_receipt_pct', 'Excess delivery allowed above the order (%, 0–50; the extra never enters stock until an approver keeps it)', R.excess_receipt_pct, 'number', 'min="0" max="50" required')}
        ${fBox('transfer_in_transit', 'Store transfers are in transit until received at the destination', R.transfer_in_transit)}`, 'Save rules')
      + '<p class="scc-muted">Stock can never go negative and only accepted quantities enter stock; these are fixed rules, not settings. Low-stock alerts use each item\'s reorder level (Inventory / Stock).</p>');
    submitOnce($('sacPurInv'), (fd, f) => purSave({ panel: { inspection_required: f.querySelector('[name="inspection_required"]').checked, excess_receipt_pct: Number(fd.get('excess_receipt_pct')), transfer_in_transit: f.querySelector('[name="transfer_in_transit"]').checked } }, 'Goods receipt and stock rules'));
  };
  PURA.stores = async (el) => {
    const s = await get('/purchase-panel/v2/settings');
    el.innerHTML = card('Stores and locations', hrForm('sacPurLoc', fArea('locations', 'Store / warehouse locations (one per line; the first is the default store)', (s.stores.locations || []).join('\n'), 5), 'Save locations')
      + '<p class="scc-muted">Removing a store from this list does not move its stock: move the stock to another store first (Inventory → Transfers).</p>');
    submitOnce($('sacPurLoc'), (fd) => purSave({ stores: { locations: hrLines(fd.get('locations')) } }, 'Store locations'));
  };
  PURA.notifications = async (el) => {
    const s = await get('/purchase-panel/v2/settings'); const R = s.rules;
    el.innerHTML = card('Reminders', limitForm('sacPurRem', PUR_LIMITS, R, 'Save reminders') + '<p class="scc-muted">In-CRM notices only (bell and the panel\'s Notifications). Each reminder is sent once a day at most; nothing goes to suppliers.</p>')
      + card('Escalation of overdue supplier deliveries', hrForm('sacPurEsc', s.people.map((u) => fBox(`esc_${u.id}`, `${u.name} (${u.tier.replace(/_/g, ' ')})`, R.escalation_user_ids.includes(u.id))).join('') || '<p class="scc-muted">No eligible people.</p>', 'Save escalation'));
    submitOnce($('sacPurRem'), (fd) => purSave({ panel: readNums(fd, PUR_LIMITS) }, 'Purchase reminders'));
    submitOnce($('sacPurEsc'), (fd, f) => purSave({ panel: { escalation_user_ids: s.people.filter((u) => f.querySelector(`[name="esc_${u.id}"]`).checked).map((u) => u.id) } }, 'Delivery escalation'));
  };
  PURA.activity = (el) => auditFor(el, [['purchase_panel_rules_updated'], ['stores_rules_reason'], ['stores_rules_updated'], ['ops_rules_changed'], ['purchase_order_amended'], ['grn_excess_kept'], ['purchase_request_duplicate_confirmed'], ['purchase_report_exported'], ['stock_adjusted', 'spare_part']], 'Purchase / Stores configuration and activity');

  // Production / Project Team (spec 2.12, 12 Dec 2026). One settings store: production_settings panel_v2 (masters, people,
  // quality, rules, reminders) plus the app settings it owns (dispatch clearance / approval, design request people), all via
  // PUT /production-panel/v2/settings with a reason. Stage list and dispatch checks keep their existing editors.
  const PRDA = {};
  const PRD_KPIS = [['total', 'Production orders'], ['waiting', 'Waiting to start'], ['in_production', 'In production'], ['waiting_materials', 'Waiting for materials'], ['late', 'Delayed'], ['waiting_qc', 'Waiting for QC'], ['waiting_testing', 'Waiting for testing'], ['completed', 'Completed'], ['dispatch', 'Ready for dispatch']];
  const PRD_MASTERS = [['categories', 'Machine categories'], ['models', 'Machine models'], ['locations', 'Production locations / factories'], ['departments', 'Departments'], ['workstations', 'Workstations'], ['teams', 'Production teams'], ['operations', 'Job card operations']];
  const PRD_PEOPLE = [['project_managers', 'Project managers (may be assigned to production orders)'], ['supervisors', 'Production supervisors (verify submitted job cards)'], ['inspectors', 'Quality inspectors (record inspections)'], ['testers', 'Machine testers (record machine tests)']];
  const PRD_REM = [['job_card_due_days', 'Remind the assignee this many days before a job card is due', 0, 14], ['inspection_pending_days', 'An inspection waiting longer than this is flagged (days)', 1, 30], ['testing_pending_days', 'A machine test waiting for approval longer than this is flagged (days)', 1, 30], ['technical_approval_days', 'A technical / design approval waiting longer than this is flagged (days)', 1, 30]];
  const prdSave = (body, what) => save('/production-panel/v2/settings', 'PUT', body, what);
  const prdOpen = (el) => el.querySelectorAll('[data-tp-open]').forEach((b) => b.addEventListener('click', () => openTp('prd', 'prdpanel', b.dataset.tpOpen)));
  const prdNames = (s, ids) => (ids || []).map((id) => (s.people_options.find((u) => u.id === id) || {}).name).filter(Boolean).join(', ') || 'nobody named';
  const prdPick = (s, prefix, chosen) => s.people_options.map((u) => fBox(`${prefix}_${u.id}`, `${u.name} (${u.tier.replace(/_/g, ' ')})`, (chosen || []).includes(u.id))).join('') || '<p class="scc-muted">No eligible people.</p>';
  const prdPicked = (s, f, prefix) => s.people_options.filter((u) => f.querySelector(`[name="${prefix}_${u.id}"]`).checked).map((u) => u.id);
  PRDA.overview = async (el) => {
    const [d, s] = await Promise.all([get('/production-panel/v2/dashboard'), get('/production-panel/v2/settings')]);
    const D = s.dispatch; const R = s.rules; const Q = s.quality; const G = s.design || {};
    el.innerHTML = `${tpKpis(PRD_KPIS.map(([k, l]) => ({ key: k, label: l, value: d.cards[k] })), (c) => (['late', 'waiting_materials'].includes(c.key) && c.value ? 'amber' : ''))}
      ${card('Rules in force', `<dl class="scc-dl"><dt>Release</dt><dd>Orders reach Production only when released by a user with the Production release right${s.release.require_financial_clearance_before_production ? ' after Accounts\' financial clearance' : ''}. Production never verifies payments.</dd>
        <dt>Bill of materials</dt><dd>${R.bom_approval_required ? 'A BOM version must be approved before material requests are raised from it; quantity changes after the start need a new approved version' : 'BOM approval is not required (Super Admin may switch it on)'}.</dd>
        <dt>Completion</dt><dd>${R.serial_required_for_completion ? 'Every machine needs a unique serial number before completion' : 'Serial numbers are recorded when known (not yet required)'}; completion is approved by someone other than the submitter.</dd>
        <dt>Quality</dt><dd>${Q.separation_of_duties ? 'Separation of duties is on: the person who built or submitted the work does not inspect or approve it' : 'Separation of duties is off'} · ${num(Object.keys(Q.inspection_templates || {}).length)} inspection and ${num(Object.keys(Q.test_templates || {}).length)} test template groups.</dd>
        <dt>Dispatch</dt><dd>${D.require_dispatch_clearance ? 'Accounts must clear each order for dispatch' : 'No separate dispatch clearance by Accounts'} · ${D.require_dispatch_approval ? 'a dispatch approval is required' : 'no separate dispatch approval'}. Delivery is recorded by the dispatch team; installation and warranty stay with Service.</dd>
        <dt>Design</dt><dd>Designers: ${esc(prdNames(s, G.designer_ids))}${(G.designer_ids || []).length ? '' : ' (Production users with a design job title are used)'} · technical approvers: ${esc(prdNames(s, G.approver_ids))}${(G.approver_ids || []).length ? '' : ' (any other Production user)'}. Nobody approves their own drawing.</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-tp-open="dashboard">Open the Production panel</button></p>`)}`;
    prdOpen(el);
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => openTp('prd', 'prdpanel', 'orders', { tab: b.dataset.kpi })));
  };
  PRDA.masters = async (el) => {
    const s = await get('/production-panel/v2/settings');
    el.innerHTML = card('Production masters', hrForm('sacPrdMast', PRD_MASTERS.map(([k, l]) => fArea(k, `${l} (one per line)`, (s.masters[k] || []).join('\n'), 3)).join(''), 'Save masters')
      + '<p class="scc-muted">Masters feed the filters and pick-lists on the Production screens. Removing a value does not change records that already use it.</p>');
    submitOnce($('sacPrdMast'), (fd) => prdSave({ masters: Object.fromEntries(PRD_MASTERS.map(([k]) => [k, hrLines(fd.get(k))])) }, 'Production masters'));
  };
  PRDA.workflow = async (el) => {
    const s = await get('/production-panel/v2/settings');
    const rows = s.stages.map((x) => `<tr><td>${esc(x.label)}</td><td>${esc(x.gate || 'none')}</td><td>${x.active ? 'Active' : 'Off'}</td><td><label class="scc-check"><input type="checkbox" name="par_${esc(x.key)}"${x.parallel ? ' checked' : ''}> runs in parallel</label></td><td><input type="number" name="w_${esc(x.key)}" value="${esc(x.weight == null ? 1 : x.weight)}" min="0" max="100" step="0.5" style="width:80px" aria-label="Weight for ${esc(x.label)}"></td></tr>`);
    el.innerHTML = card('Stages: parallel work and progress weights', hrForm('sacPrdStages', table(['Stage', 'Gate', 'Status', 'Parallel', 'Weight'], rows), 'Save stages')
        + '<p class="scc-muted">A parallel stage may run alongside the stage before it (for example electrical and mechanical assembly). Progress % is the weighted share of finished stages. Stage names, order and gates stay in the existing stage editor.</p>')
      + card('BOM, serial and dispatch rules', hrForm('sacPrdRules', `${fBox('bom_approval_required', 'A bill of materials version must be approved before material requests are raised; changes after the start need a new approved version', s.rules.bom_approval_required)}
        ${fBox('serial_required_for_completion', 'Every machine needs a unique serial number before it can be completed', s.rules.serial_required_for_completion)}
        ${fBox('require_dispatch_clearance', 'Accounts must clear each order for dispatch (Financial clearance right). Production never verifies payment', s.dispatch.require_dispatch_clearance)}
        ${fBox('require_dispatch_approval', 'A separate dispatch approval is required (Dispatch & installation Approve right)', s.dispatch.require_dispatch_approval)}`, 'Save rules')
        + '<p class="scc-muted">Payment conditions for dispatch are decided by Accounts in the Finance panel; this switch only makes their clearance a dispatch gate. Off keeps today\'s behaviour.</p>');
    submitOnce($('sacPrdStages'), (fd, f) => prdSave({ stages: s.stages.map((x) => ({ key: x.key, parallel: f.querySelector(`[name="par_${x.key}"]`).checked, weight: Number(fd.get(`w_${x.key}`)) })) }, 'Stage weights and parallel stages'));
    submitOnce($('sacPrdRules'), (fd, f) => { const on = (n) => f.querySelector(`[name="${n}"]`).checked; return prdSave({ rules: { bom_approval_required: on('bom_approval_required'), serial_required_for_completion: on('serial_required_for_completion') }, dispatch: { require_dispatch_clearance: on('require_dispatch_clearance'), require_dispatch_approval: on('require_dispatch_approval') } }, 'Production workflow rules'); });
  };
  const tplText = (obj, kind) => Object.entries(obj || {}).flatMap(([cat, items]) => items.map((it) => (kind === 'test' ? [cat, it.name, it.unit || '', it.expected] : [cat, it.item, it.standard || '']).join(' | '))).join('\n');
  const tplParse = (text, kind) => { const out = {}; String(text || '').split(/\n/).map((x) => x.trim()).filter(Boolean).forEach((line) => { const p = line.split('|').map((x) => x.trim()); if (!p[0] || !p[1]) return; (out[p[0]] = out[p[0]] || []).push(kind === 'test' ? { name: p[1], unit: p[2] || null, expected: p[3] || '' } : { item: p[1], standard: p[2] || null }); }); return out; };
  PRDA.quality = async (el) => {
    const s = await get('/production-panel/v2/settings'); const Q = s.quality;
    el.innerHTML = card('Separation of duties', hrForm('sacPrdSod', fBox('separation_of_duties', 'The person who built or submitted the work cannot inspect, approve or test it', Q.separation_of_duties), 'Save'))
      + card('Inspection checklist templates', hrForm('sacPrdInsp', fArea('tpl', 'One check per line: Machine category | Check item | Standard / acceptance (optional)', tplText(Q.inspection_templates, 'inspection'), 8), 'Save inspection templates')
        + '<p class="scc-muted">Inspectors see the template for the machine category; they record the actual result for each line. No tolerances are filled in for you.</p>')
      + card('Machine test templates', hrForm('sacPrdTest', fArea('tpl', 'One parameter per line: Machine category | Parameter | Unit (optional) | Expected value / range', tplText(Q.test_templates, 'test'), 8), 'Save test templates')
        + '<p class="scc-muted">Testers record the actual values; a test is approved by someone other than the tester.</p>');
    submitOnce($('sacPrdSod'), (fd, f) => prdSave({ quality: { separation_of_duties: f.querySelector('[name="separation_of_duties"]').checked } }, 'Separation of duties'));
    submitOnce($('sacPrdInsp'), (fd) => prdSave({ quality: { inspection_templates: tplParse(fd.get('tpl'), 'inspection') } }, 'Inspection templates'));
    submitOnce($('sacPrdTest'), (fd) => prdSave({ quality: { test_templates: tplParse(fd.get('tpl'), 'test') } }, 'Machine test templates'));
  };
  PRDA.people = async (el) => {
    const s = await get('/production-panel/v2/settings'); const G = s.design || {};
    el.innerHTML = PRD_PEOPLE.map(([k, l]) => card(l, hrForm(`sacPrdP_${k}`, prdPick(s, k, s.people[k]), 'Save') + '<p class="scc-muted">Nobody ticked = anyone with the Production edit right may do it.</p>')).join('')
      + card('Designers (design / drawing requests)', hrForm('sacPrdDes', prdPick(s, 'des', G.designer_ids), 'Save designers') + '<p class="scc-muted">Nobody ticked = Production users whose job title mentions design / drafting.</p>')
      + card('Technical approvers (drawings and technical changes)', hrForm('sacPrdApr', prdPick(s, 'apr', G.approver_ids), 'Save approvers') + '<p class="scc-muted">Nobody ticked = any other Production user. A designer never approves their own drawing.</p>');
    PRD_PEOPLE.forEach(([k]) => submitOnce($(`sacPrdP_${k}`), (fd, f) => prdSave({ people: { [k]: prdPicked(s, f, k) } }, 'Production people')));
    submitOnce($('sacPrdDes'), (fd, f) => prdSave({ design: { designer_ids: prdPicked(s, f, 'des') } }, 'Designers'));
    submitOnce($('sacPrdApr'), (fd, f) => prdSave({ design: { approver_ids: prdPicked(s, f, 'apr') } }, 'Technical approvers'));
  };
  PRDA.notifications = async (el) => {
    const s = await get('/production-panel/v2/settings'); const R = s.reminders;
    el.innerHTML = card('Reminders', limitForm('sacPrdRem', PRD_REM, R, 'Save reminders') + '<p class="scc-muted">In-CRM notices only (bell and the panel\'s Notifications), at most once a day per item; they stop when the work is done.</p>')
      + card('Escalation of blocking issues and delays', hrForm('sacPrdEsc', fBox('issue_escalation', 'Escalate blocking issues and overdue job cards to the people below', R.issue_escalation) + prdPick(s, 'esc', R.escalation_user_ids), 'Save escalation'));
    submitOnce($('sacPrdRem'), (fd) => prdSave({ reminders: readNums(fd, PRD_REM) }, 'Production reminders'));
    submitOnce($('sacPrdEsc'), (fd, f) => prdSave({ reminders: { issue_escalation: f.querySelector('[name="issue_escalation"]').checked, escalation_user_ids: prdPicked(s, f, 'esc') } }, 'Production escalation'));
  };
  PRDA.activity = (el) => auditFor(el, [['production_rules_updated'], ['design_rules_changed'], ['production_bom_submitted'], ['production_bom_approved'], ['production_bom_rejected'], ['production_unit_completed'], ['production_dispatch_approved'], ['production_handed_over_to_service'], ['production_issue_block_cleared'], ['production_report_exported'], ['order_dispatch_clearance_clear'], ['order_dispatch_clearance_hold']], 'Production configuration and activity');

  // Accounts / Finance (spec 2.14, 12 Dec 2026). No new settings store: rights, scopes and limits live in finance_settings
  // (PUT /finance/settings), the approval matrix in fin_approval_rules (/finance/approval-rules), company bank accounts in
  // fin_bank_accounts. Payment follow-up rules and the advance / production clearance gates keep their existing Setup page;
  // the dispatch clearance switch stays in Production > Workflow Rules.
  const ACCA = {};
  const accSave = (path, method, body, what) => save(path, method, body, what);
  const accOpen = (el) => el.querySelectorAll('[data-tp-open]').forEach((b) => b.addEventListener('click', () => openTp('acc', 'finance', b.dataset.tpOpen, b.dataset.tpParams ? JSON.parse(b.dataset.tpParams) : undefined)));
  const yes = (v, on, off) => (v ? on : off);
  ACCA.overview = async (el) => {
    const [o, s] = await Promise.all([get('/finance/v2/admin-overview'), get('/finance/settings')]);
    const c = o.counts; const R = o.rules; const pr = R.payment_rules || {};
    const K = [['verify', 'Payments waiting for verification', c.verify, 'payments'], ['production', 'Waiting for production clearance', c.production, 'approvals', { ctab: 'production' }], ['dispatch', 'Waiting for dispatch clearance', c.dispatch, 'approvals', { ctab: 'dispatch' }],
      ['holds', 'Commercial holds', c.holds, 'approvals', { ctab: 'holds' }], ['supplier_bills', 'Supplier invoices to check / approve', c.supplier_bills, 'sinvoices'], ['supplier_advances', 'Supplier advances to approve', c.supplier_advances, 'advances', { atab: 'supplier' }]];
    el.innerHTML = `${tpKpis(K.map(([k, l, v]) => ({ key: k, label: l, value: v })), (x) => (['holds', 'verify'].includes(x.key) && x.value ? 'amber' : ''))}
      ${card('Rules in force', `<dl class="scc-dl"><dt>Payment verification</dt><dd>Only Accounts (Verify payments right) verifies customer payments. Sales Engineers report payments; nobody else posts them.</dd>
        <dt>Production clearance</dt><dd>${yes(R.production_clearance_required, 'Accounts must clear each order before Production starts', 'Not required')}${R.verified_advance_gate ? ' · a verified advance is required before production' : ''}.</dd>
        <dt>Dispatch clearance</dt><dd>${yes(R.dispatch_clearance_required, 'Accounts must clear each order for dispatch; a commercial hold blocks dispatch', 'Not required (switch in Production > Workflow Rules)')}. What is due by dispatch comes from each order's payment plan, never a fixed 100%.</dd>
        <dt>Exceptions</dt><dd>Dispatch / production exceptions are requested by Accounts with a reason and decided by the Super Admin or the Sales Director, never by the requester.</dd>
        <dt>Overdue</dt><dd>${pr.overdue_after_days != null ? `An order without payment dates is overdue after ${num(pr.overdue_after_days)} days · the salesman is reminded ${num(pr.reminder_days_before)} days before an instalment` : 'Payment follow-up rules not set'}; reminders and escalation follow the Payment follow-up rules.</dd>
        <dt>Credit days / matching</dt><dd>Default credit ${num(s.credit_days)} days · due-soon reminder ${num(s.due_soon_days)} days before · supplier invoice match tolerance ${esc(s.match_tolerance_pct)}% · approvals escalate after ${num(s.escalate_after_hours)} hours.</dd>
        <dt>Supplier payments</dt><dd>${yes(s.payment_needs_request, 'Every supplier payment needs a request approved by someone other than the preparer; releasing money needs the separate Execute payments right', 'Direct supplier payments are allowed (request workflow off)')}.</dd>
        <dt>Bank accounts</dt><dd>${num(o.bank_accounts.length)} company account(s): ${esc(o.bank_accounts.map((b) => `${b.label} ${b.account}${b.active ? '' : ' (inactive)'}`).join(', ') || 'none — Sales Engineers cannot report bank / UPI payments until one is added')}.</dd>
        <dt>Not connected</dt><dd>No bank feed, payment gateway, GST portal or Tally sync: statements are imported as files and GST returns are filed outside the CRM.</dd></dl>
        <p><button type="button" class="btn btn-ghost btn-sm" data-tp-open="dashboard">Open the Accounts panel</button></p>`)}`;
    accOpen(el);
    el.querySelectorAll('[data-kpi]').forEach((b) => b.addEventListener('click', () => { const k = K.find((x) => x[0] === b.dataset.kpi); if (k) openTp('acc', 'finance', k[3], k[4]); }));
  };
  ACCA.rights = async (el) => {
    const s = await get('/finance/settings'); const cat = Object.entries(s.rights_catalogue || {});
    const users = (s.users || []).filter((u) => u.tier !== 'super_admin');
    const head = ['Person', ...cat.map(([, l]) => (typeof l === 'string' ? l : l.label || ''))];
    const rows = users.map((u) => `<tr><td>${esc(u.name)}<br><small class="scc-muted">${esc(u.tier.replace(/_/g, ' '))}${u.custom ? ' · custom' : ''}</small></td>${cat.map(([k]) => `<td><input type="checkbox" name="r_${u.id}_${esc(k)}" aria-label="${esc(u.name)}: ${esc(k.replace(/_/g, ' '))}"${u.rights.includes(k) ? ' checked' : ''}></td>`).join('')}</tr>`);
    el.innerHTML = card('Finance rights per person', hrForm('sacAccRights', table(head, rows, 'No Finance users.'), 'Save rights')
        + '<p class="scc-muted">Separation of duties: give Verify payments, Approve supplier payments, Execute payments and Approve refunds to different people where possible. Nobody approves their own entry (checked by the server). The Super Admin keeps every right.</p>')
      + card('State scope', hrForm('sacAccScope', users.map((u) => fIn(`s_${u.id}`, `${u.name}: states (comma separated, empty = all India)`, (u.scope || []).join(', '))).join(''), 'Save scope')
        + '<p class="scc-muted">A person with a state scope sees and acts on that state\'s invoices, payments, bank accounts and suppliers only.</p>');
    submitOnce($('sacAccRights'), (fd, f) => accSave('/finance/settings', 'PUT', { rights: Object.fromEntries(users.map((u) => [u.id, cat.map(([k]) => k).filter((k) => f.querySelector(`[name="r_${u.id}_${k}"]`).checked)])) }, 'Finance rights'));
    submitOnce($('sacAccScope'), (fd) => accSave('/finance/settings', 'PUT', { scopes: Object.fromEntries(users.map((u) => [u.id, String(fd.get(`s_${u.id}`) || '').split(',').map((x) => x.trim()).filter(Boolean)])) }, 'Finance state scope'));
  };
  ACCA.approvals = async (el) => {
    const [s, list] = await Promise.all([get('/finance/settings'), get('/finance/approval-rules').catch(() => [])]);
    const rules = Array.isArray(list) ? list : (list.rules || s.rules || []);
    const ppl = (s.users || []); const types = Object.entries(s.txn_types || {});
    const rows = rules.map((r) => `<tr><td>${esc(r.subject_type === 'user' ? r.subject_name : `Role: ${String(r.subject).replace(/_/g, ' ')}`)}</td><td>${esc(r.txn_label)}</td><td>₹${num(r.max_amount)}</td><td>${esc(r.next_approver_name || '—')}</td><td>${esc([r.state_scope, r.branch_scope].filter(Boolean).join(' / ') || 'All')}</td><td>${r.final_authority ? 'Yes' : ''}</td><td>${r.status === 'active' ? chip('Active', 'green') : chip('Inactive', 'grey')}</td><td><button type="button" class="btn btn-ghost btn-sm" data-rule-toggle="${r.id}" data-to="${r.status === 'active' ? 'inactive' : 'active'}">${r.status === 'active' ? 'Switch off' : 'Switch on'}</button></td></tr>`);
    const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
    el.innerHTML = card('Approval matrix', `${table(['Approver', 'Transaction', 'Up to', 'Above that goes to', 'States / branches', 'Final', 'Status', ''], rows, 'No approval limits are set: only the Super Admin gives final approval of supplier invoices, supplier payments and advances, refunds, credit / debit notes and adjustments.')}
        <p class="scc-muted">An approver may approve up to their limit; above it the item is escalated to the next approver. Without a matching rule only the Super Admin approves. No amounts are filled in for you.</p>`)
      + card('Add an approval limit', `<form id="sacAccRule" class="scc-form"><label class="scc-field">Approver<select name="subject" required><option value="">Choose…</option>${ppl.map((u) => opt(u.id, `${u.name} (${u.tier.replace(/_/g, ' ')})`)).join('')}</select></label>
        <label class="scc-field">Transaction<select name="txn_type" required>${opt('any', 'Any finance transaction')}${types.map(([k, l]) => opt(k, l)).join('')}</select></label>
        ${fIn('max_amount', 'Maximum amount this person approves (₹)', '', 'number', 'min="0" step="1" required')}
        <label class="scc-field">Above the limit, escalate to<select name="next_approver_id"><option value="">Super Admin</option>${ppl.map((u) => opt(u.id, u.name)).join('')}</select></label>
        ${fIn('state_scope', 'Only for these states (comma separated, optional)', '')}
        ${fBox('final_authority', 'Final authority for this transaction type within the limit', false)}
        <p><button class="btn btn-primary btn-sm">Add limit</button> <span class="scc-muted">A reason is required; the change is kept in the audit log.</span></p></form>`);
    submitOnce($('sacAccRule'), (fd, f) => accSave('/finance/approval-rules', 'POST', { subject_type: 'user', subject: Number(fd.get('subject')), txn_type: fd.get('txn_type'), max_amount: Number(fd.get('max_amount')), next_approver_id: fd.get('next_approver_id') ? Number(fd.get('next_approver_id')) : null, state_scope: fd.get('state_scope') || null, final_authority: f.querySelector('[name="final_authority"]').checked }, 'Approval limit'));
    el.querySelectorAll('[data-rule-toggle]').forEach((b) => b.addEventListener('click', async () => { if (await accSave(`/finance/approval-rules/${b.dataset.ruleToggle}`, 'PUT', { status: b.dataset.to }, 'Approval limit')) render(); }));
  };
  const ACC_LIMITS = [['credit_days', 'Default credit days on a new invoice', 0, 365], ['due_soon_days', 'Remind this many days before an invoice is due', 1, 30], ['escalate_after_hours', 'Escalate an approval waiting longer than (hours)', 1, 720]];
  ACCA.rules = async (el) => {
    const s = await get('/finance/settings');
    el.innerHTML = card('Credit and reminder limits', hrForm('sacAccLim', ACC_LIMITS.map(([k, l, lo, hi]) => fIn(k, `${l} (${lo}–${hi})`, s[k], 'number', `min="${lo}" max="${hi}" required`)).join('')
        + fIn('match_tolerance_pct', 'Supplier invoice matching tolerance against PO / goods receipt (0–10 %)', s.match_tolerance_pct, 'number', 'min="0" max="10" step="0.1" required'), 'Save limits')
        + '<p class="scc-muted">Reminders are in-CRM notices only (bell and the Accounts Notifications); nothing is sent to customers or suppliers from here.</p>')
      + card('Controls', hrForm('sacAccCtl', fBox('payment_needs_request', 'Every supplier payment needs an approved payment request (separate preparer, approver and releaser)', s.payment_needs_request)
        + fBox('mfa_for_privileged', 'Require two-step sign-in for bank details, payment release and refunds', s.mfa_for_privileged), 'Save controls'))
      + card('Rules kept on their existing pages', `<ul class="scc-list"><li>Payment follow-up rules (overdue days, salesman reminder, manager / Super Admin escalation), the verified-advance gate and production clearance switch: <button type="button" class="scc-link" id="sacAccLegacy">open the existing page</button></li>
        <li>Dispatch clearance by Accounts: Production / Project Team &gt; Workflow Rules (one switch for both panels).</li>
        <li>Discount limits and approved payment-term templates: the same existing page (they decide what Accounts later collects).</li></ul>`);
    submitOnce($('sacAccLim'), (fd) => accSave('/finance/settings', 'PUT', { ...readNums(fd, ACC_LIMITS), match_tolerance_pct: Number(fd.get('match_tolerance_pct')) }, 'Finance limits'));
    submitOnce($('sacAccCtl'), (fd, f) => accSave('/finance/settings', 'PUT', { payment_needs_request: f.querySelector('[name="payment_needs_request"]').checked, mfa_for_privileged: f.querySelector('[name="mfa_for_privileged"]').checked }, 'Finance controls'));
    $('sacAccLegacy').onclick = () => embed($('sacEmbed'), ['setup-panel-discounts'], { setup: 'setup-panel-discounts' });
  };
  ACCA.bank = async (el) => {
    const b = await get('/finance/bank');
    const rows = (b.accounts || []).map((a) => `<tr><td>${esc(a.label)}</td><td>${esc(a.bank_name)}</td><td>${esc(a.masked ? a.account_no : `••••${String(a.account_no || '').slice(-4)}`)}</td><td>${esc([a.scope_state, a.scope_branch].filter(Boolean).join(' / ') || 'All')}</td><td>${a.status === 'active' ? chip('Active', 'green') : chip(a.status, 'grey')}</td></tr>`);
    el.innerHTML = card('Company bank accounts', table(['Label', 'Bank', 'Account', 'Scope', 'Status'], rows, 'No company bank account yet: Sales Engineers cannot report bank / UPI payments until one is added.')
        + '<p class="scc-muted">Account numbers are shown masked. These are the accounts customers pay into; statements are imported as files (no live bank connection). Enter the company\'s real details only — nothing is pre-filled.</p>')
      + card('Add a company bank account', hrForm('sacAccBank', `${fIn('label', 'Label (for example Main current account)', '', 'text', 'required minlength="2"')}${fIn('bank_name', 'Bank name', '', 'text', 'required minlength="2"')}
        ${fIn('account_no', 'Account number (6–20 digits)', '', 'text', 'required pattern="[0-9]{6,20}" autocomplete="off"')}${fIn('ifsc', 'IFSC (optional)', '', 'text', 'pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}"')}${fIn('scope_state', 'Only for this state (optional)', '')}`, 'Add account'));
    submitOnce($('sacAccBank'), (fd) => accSave('/finance/bank/accounts', 'POST', { label: fd.get('label'), bank_name: fd.get('bank_name'), account_no: fd.get('account_no'), ifsc: fd.get('ifsc') || '', scope_state: fd.get('scope_state') || '' }, 'Bank account'));
  };
  ACCA.activity = (el) => auditFor(el, [['finance_settings_changed'], ['finance_rule_added'], ['finance_rule_changed'], ['bank_account_added'], ['finance_override'], ['order_financial_cleared'], ['order_dispatch_clearance_clear'], ['order_dispatch_clearance_hold'], ['order_dispatch_clearance_withdraw'], ['dispatch_clearance_reevaluated'], ['financial_exception_after_dispatch'], ['finance_exception_requested'], ['finance_exception_approved'], ['finance_exception_rejected'], ['supplier_advance_approved'], ['supplier_advance_paid'], ['supplier_advance_adjusted'], ['finance_report_exported']], 'Accounts / Finance configuration and activity');

  /* ------------------------------------------------------------------ wiring */
  function watchView() {
    const v = $('view-saconsole'); if (!v || v.dataset.sacWatch) return;
    v.dataset.sacWatch = '1';
    let was = v.classList.contains('active');
    new MutationObserver(() => { const now = v.classList.contains('active'); if (now && !was) render(); if (!now && was) restoreEmbedded(); was = now; syncNav(); }).observe(v, { attributes: true, attributeFilter: ['class'] });
    document.querySelectorAll('.view').forEach((x) => { if (x !== v) new MutationObserver(() => syncNav()).observe(x, { attributes: true, attributeFilter: ['class'] }); });
    // The header gear opened the old Setup page; for the Super Admin it now opens System Settings.
    const gear = $('headerSetupBtn');
    if (gear) gear.addEventListener('click', (e) => { if (!isSA()) return; e.preventDefault(); e.stopImmediatePropagation(); go('settings'); }, true);
    if (v.classList.contains('active')) render();
  }
  function init() {
    wrapApi(); watchView();
  }
  const origShow = window.showApp;
  if (typeof origShow === 'function' && !origShow.__sacWrap) {
    window.showApp = function () { const r = origShow.apply(this, arguments); try { init(); registry = null; } catch (_) { /* never block sign-in */ } return r; };
    window.showApp.__sacWrap = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.saConsoleRender = render;
})();
