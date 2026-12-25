/* Role-based action segregation (17 Nov 2026, owner: "there is no role based action segregation").
 *
 * One table for the whole CRM: each ACTION button -> the right it needs in the permission matrix (Super Admin >
 * Roles & access, services/rbac-discount-engine.js). A button is hidden when the signed-in role does not have that
 * right, so every role sees only what it can actually do. Screens and lists are already gated by View; this file
 * gates the buttons inside them (Create, Edit, Approve...). The server enforces the same rules - this only stops
 * people seeing buttons that would be refused.
 *
 * Rights: V view, C create, E edit, A approve, X export. A rule passes when the role has ANY of the listed rights.
 * Rules use a button id or the function the button calls (onclick="fn("), so they keep working when lists redraw.
 * Super Admin always passes. If the role's rights have not loaded yet, nothing is hidden (never an empty screen).
 * Loaded after app.js. */
(function () {
  'use strict';
  const CALLING = ['sales_engineer', 'sales_executive', 'inside_sales', 'service_engineer', 'support', 'amc_coordinator'];
  const me = () => (typeof currentUser !== 'undefined' && currentUser) || null;
  const isSuper = (u) => u && (u.tier === 'super_admin' || u.role === 'admin');
  const has = (mod, codes) => { const p = window._myPermissions; return !!p && Array.isArray(p[mod]) && codes.split('').some((c) => p[mod].includes(c)); };
  const tierIn = (...t) => () => { const u = me(); return !!u && t.includes(u.tier); };
  const orderOf = (id) => ((typeof cache !== 'undefined' && cache && cache.orders) || []).find((o) => String(o.id) === String(id));
  // The assigned installation engineer may always run the steps of their own job.
  const ownInstall = (id) => { const o = orderOf(id); const u = me(); return !!(o && u && Number(o.installation_engineer_id) === Number(u.id)); };
  const MGMT = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'];
  // routes/orders.js managesInstallation(): installation team role AND Dispatch & installation Edit / Approve.
  const managesInstall = () => tierIn(...MGMT, 'production', 'service_manager', 'amc_coordinator')() && has('dispatch_installation', 'EA');

  // [selector, rule]. rule: 'module:RIGHTS' | function(button) -> true to show.
  const fn = (name) => `[onclick^="${name}("], [onclick^="window.${name}("]`;
  const argOf = (b) => { const m = /\(\s*'([^']+)'/.exec(b.getAttribute('onclick') || ''); return m ? m[1] : ''; };
  // 5 Dec 2026 (owner decision 1): downloads (Excel / CSV / PDF) need the Export right on the module. Lists built into a
  // CSV in the browser: the export function -> its module. Server downloads are refused by the server as well.
  const EXPORT_FNS = {
    bulkExportSelectedLeads: 'enquiries_leads', bulkExportSelectedQuotes: 'quotations', bulkExportSelectedOrders: 'order_management',
    exportCurrentBranchReport: 'dashboards_reports', bulkExportSelectedTeam: 'dashboards_reports', bulkExportSelectedDealers: 'dealer_management',
    bulkExportSelectedMkt: 'digital_marketing', bulkExportSelectedSpares: 'purchase_inventory', bulkExportSelectedAtt: 'hr_attendance',
    bulkExportSelectedExpenses: 'accounts_payments', bulkExportSelectedProd: 'production_qc', bulkExportSelectedAcct: 'accounts_payments',
    bulkExportSelectedAmc: 'amc_management', bulkExportSelectedSc: 'service_tickets',
  };
  const EXPORT_BUTTONS = {
    '#attCoCsv': 'hr_attendance', '#mktReportCsv': 'digital_marketing', '#shxCsv': 'dashboards_reports', '#shxAllXlsx': 'dashboards_reports',
    '#pcExcel': 'dashboards_reports', '#ssrExcel': 'dashboards_reports', '[data-sh-export]': 'dashboards_reports',
  };
  const RULES = [
    ...Object.entries(EXPORT_FNS).map(([f, m]) => [fn(f), `${m}:X`]),
    ...Object.entries(EXPORT_BUTTONS).map(([sel, m]) => [sel, `${m}:X`]),
    // Enquiries
    // 23 Dec 2026 (Inside Sales audit DEF-IS-21): bulk import is a management action on the server (routes/import.js: the
    // management tiers AND Create on Enquiries); the button is shown only when both are true, so nobody sees a button that fails.
    ['#importLeadsBtn, #sheImport', () => has('enquiries_leads', 'C') && tierIn(...MGMT)()],
    // The IT Admin looks after the system, not customers (Enquiries is off their menu), so no New Enquiry either.
    ['#newEnquiryBtn, #newEnquiryBtn2, #headerNewEnquiryBtn', () => has('enquiries_leads', 'C') && !tierIn('crm_admin')()],
    ['#assignByStateBtn', tierIn('super_admin')],
    [`${fn('openReassignLeadModal')}, ${fn('assignLead')}, ${fn('openBranchReassignModal')}, ${fn('executeBranchReassign')}, #sheAssign`, 'lead_assignment:EA'],
    // Calling (memory 24 Oct 2026: only these roles call customers)
    [`${fn('triggerClickToDial')}, ${fn('openPhoneCallPanel')}, ${fn('executeAutoDialNow')}`, tierIn(...CALLING)],
    // Quotations
    [`${fn('openNewQuoteModal')}, #newQuoteBtn`, 'quotations:C'],
    [`${fn('openReviseQuoteModal')}, ${fn('openQuoteResponseModal')}, ${fn('submitQuoteApproval')}`, 'quotations:E'],
    [`${fn('openQuotationApproval')}, ${fn('approveQuote')}, ${fn('submitQuoteDiscountDecision')}`, 'discount_approvals:A'], // openQuoteDiscountDecisionModal is the history view: everyone who sees the quote keeps it
    [fn('openWinQuoteModal'), 'order_management:C'],
    // Orders: each workflow step belongs to the team that owns it
    [fn('confirmOrder'), () => has('order_management', 'A') && !tierIn('accounts')()], // 5 Dec 2026: Accounts clears, does not approve
    [fn('clearOrderFinance'), 'financial_clearance:A'],
    [fn('escalateOrder'), tierIn('super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager')],
    // Same as the server: the role must be on the route's list AND hold the matrix right (routes/orders.js).
    [`${fn('recordDispatch')}, ${fn('openRecordDispatchModal')}`, () => tierIn(...MGMT, 'production', 'purchase_stores')() && has('dispatch_installation', 'EA')],
    [fn('assignInstallationEngineer'), () => managesInstall()],
    [`${fn('scheduleInstallation')}, ${fn('rescheduleInstallation')}, ${fn('startInstallation')}, ${fn('signoffInstallation')}, ${fn('completeInstallation')}, ${fn('startCommissioning')}`,
      (b) => managesInstall() || ownInstall(argOf(b))],
    [fn('completeOrder'), 'production_qc:E'],
    [`${fn('openOrderTechnicalHandoff')}, ${fn('saveOrderTechnicalHandoff')}`, 'technical_data:VCE'], // machine specs: not for Accounts
    [fn('openRecordPayment'), 'accounts_payments:C'],
    // AMC
    [`#newAmcBtn, ${fn('openAmcModal')}`, 'amc_management:C'],
    [`${fn('renewAmc')}, ${fn('openAmcRenewal')}, ${fn('cancelAmc')}, [data-renew]`, 'amc_management:EA'],
    // Service
    ['#newServiceComplaintBtn', 'service_tickets:C'],
    [fn('openReassignComplaintModal'), 'service_tickets:EA'],
    ['#chatbotSimulatorBtn', tierIn('super_admin', 'crm_admin')], // a testing tool, not daily work
    // Spare parts
    ['#newPartBtn', 'purchase_inventory:C'],
    [fn('adjustStock'), 'purchase_inventory:E'],
    [fn('decideSpareRequest'), 'purchase_inventory:AE'],
    ['#newSpareRequestBtn', 'purchase_inventory:C'],
    // Dealers
    ['#newDealerBtn, #shxAddDealer', 'dealer_management:C'],
    [`${fn('openSuspendDealerModal')}, ${fn('activateDealer')}`, 'dealer_management:EA'],
    [fn('approveDealer'), 'dealer_management:A'],
    [`${fn('deleteDealerFile')}`, 'dealer_management:E'],
    // Marketing
    [`${fn('openCampaignDecision')}, ${fn('launchCampaign')}`, 'digital_marketing:A'],
    [`${fn('openCampaignSpend')}, ${fn('completeCampaign')}`, 'digital_marketing:E'],
    // Price list, users
    [`${fn('savePriceListItem')}, ${fn('deletePriceListItem')}, ${fn('editPriceListSpecs')}`, 'price_list_margins:E'],
    [`${fn('openUserModal')}, ${fn('editTeamMember')}`, 'user_role_management:CE'],
    [fn('viewAsUser'), tierIn('super_admin')],
    // Targets and rewards: managers set them; the person only sees their own
    ['#setTargetsBtn, #newAwardBtn', tierIn('super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager')],
  ].map(([sel, rule]) => [sel, typeof rule === 'function' ? rule : ((m, r) => () => has(m, r))(...rule.split(':'))]);

  function apply() {
    const u = me();
    if (!u || window._myPermissions === undefined) return; // rights not known yet: hide nothing
    const sup = isSuper(u);
    for (const [sel, ok] of RULES) {
      document.querySelectorAll(sel).forEach((b) => {
        const allow = sup || ok(b);
        b.classList.toggle('ra-off', !allow);
        if (!allow) b.setAttribute('aria-hidden', 'true'); else b.removeAttribute('aria-hidden');
      });
    }
    // A "More" menu left with no visible entries is hidden too.
    document.querySelectorAll('details.q-more > .q-more-menu').forEach((m) => {
      const any = [...m.querySelectorAll('button')].some((x) => !x.classList.contains('ra-off'));
      m.parentElement.classList.toggle('ra-off', !any);
    });
    workspace(u);
  }

  // Parts of shared screens that belong to one kind of work (18 Nov 2026, owner: "remove options not required for
  // that role").
  //  - Attendance: field visits and the "Client Visit" status are for people who go out to customers and the managers
  //    who follow them; office roles (factory, stores, accounts, marketing, desk, IT) see just their punch clock.
  //  - Bottom bar: "To Do List" opens Home and "Notifications" opens Alerts - shown only when the role has that screen
  //    in its menu (otherwise they led to a screen the role does not use).
  const FIELD = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'sales_engineer', 'sales_executive',
    'service_manager', 'service_engineer', 'hr_admin'];
  // The role's own menu: the grouped menu (built per role, so being in it counts even when its group is folded), the
  // Sales Engineer menu (only on the Sales Engineer's page; it sits hidden on every page), or the older menu.
  const inMenu = (view) => {
    if (document.querySelector(`#shdNav [data-shd-view="${view}"]`)) return true;
    if (document.body.classList.contains('se-workspace')) return !!document.querySelector(`#seNavList .nav-item[data-view="${view}"]:not(.se-nav-off)`);
    return [...document.querySelectorAll(`#navList .nav-item[data-view="${view}"]`)].some((x) => x.offsetParent !== null);
  };
  function workspace(u) {
    const office = !isSuper(u) && !FIELD.includes(u.tier);
    const visitsTab = document.getElementById('attSubTabVisitsBtn');
    if (visitsTab) {
      visitsTab.classList.toggle('ra-off', office);
      if (office && visitsTab.classList.contains('active') && typeof window.switchAttSubTab === 'function') window.switchAttSubTab('clock');
    }
    document.querySelectorAll('.hrms-status-pill[data-status="In Meeting"]').forEach((b) => b.classList.toggle('ra-off', office));
    const h1 = document.querySelector('#view-attendance .topbar h1');
    if (h1) { if (!h1.dataset.raTitle) h1.dataset.raTitle = h1.textContent; const want = office ? 'Staff Attendance' : h1.dataset.raTitle; if (h1.textContent !== want) h1.textContent = want; }
    // Management Home (Sales Head / Director / Viewer) reuses the salesman's Home: drop the parts that speak to one
    // salesperson ("your manager will assign" targets, the motivational quote) and name the lists for a leader.
    const mgmt = ['sales_head', 'sales_director', 'management_viewer'].includes(u.tier);
    const tw = document.getElementById('dashTargetsWidget'); if (tw) tw.classList.toggle('ra-off', mgmt);
    document.querySelectorAll('#view-dashboard .se-welcome-quote').forEach((x) => x.classList.toggle('ra-off', mgmt));
    if (mgmt) {
      const qt = document.getElementById('actionQueueTitle');
      if (qt && qt.firstChild && qt.firstChild.nodeType === 3 && qt.firstChild.textContent.trim() === 'My Action Queue') qt.firstChild.textContent = 'Needs attention (all teams) ';
      const ot = [...document.querySelectorAll('#view-dashboard .slds-card-title')].find((x) => x.textContent.trim() === 'My Opportunities');
      if (ot) ot.textContent = 'Open quotations';
    }
    const menuReady = document.querySelector('#shdNav [data-shd-view], #seNavList .nav-item[data-view]');
    if (menuReady) {
      const todo = document.getElementById('sldsUtilTodo'); if (todo) todo.classList.toggle('ra-off', !inMenu('dashboard'));
      const notif = document.getElementById('sldsUtilNotif'); if (notif) notif.classList.toggle('ra-off', !inMenu('alerts'));
    }
  }

  // For list code that builds buttons as HTML: false when the button would be hidden, so the row can pick its main
  // button from the allowed ones (otherwise the main button could vanish and leave the row looking empty).
  function allowsHtml(html) {
    const u = me(); if (!u || window._myPermissions === undefined || isSuper(u)) return true;
    const t = document.createElement('template'); t.innerHTML = String(html || '').trim(); const b = t.content.firstElementChild;
    if (!b) return true;
    return RULES.every(([sel, ok]) => !b.matches(sel) || ok(b));
  }

  let queued = false;
  const schedule = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; try { apply(); } catch (e) { console.error('[role-actions]', e); } }); };
  function start() {
    const st = document.createElement('style'); st.textContent = '.ra-off{display:none!important}'
      // The Active / Break status pill is for people who take calls; other roles do not set a calling status.
      + 'body.no-calling #sldsPresencePillWrap,body.no-calling #sldsLiveStatusIndicator{display:none!important}'; document.head.appendChild(st);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  // Export gate: a download built in the browser asks the same question as the server (rights from /settings/my-permissions,
  // which include the employee's own allow / deny), and is recorded in the audit log.
  const MODULE_NAME = { enquiries_leads: 'Enquiries', quotations: 'Quotations', order_management: 'Orders', dashboards_reports: 'Reports', dealer_management: 'Dealers',
    digital_marketing: 'Digital Marketing', purchase_inventory: 'Purchase and Inventory', hr_attendance: 'HR and Attendance', accounts_payments: 'Accounts and Payments',
    production_qc: 'Production', amc_management: 'AMC', service_tickets: 'Service Tickets' };
  function canExport(mod) { const u = me(); if (isSuper(u) && !(u && u.export_allowed_raw === 0)) return true; return has(mod, 'X'); }
  function exportGate(mod, what) {
    if (!canExport(mod)) {
      const msg = `Downloading needs the Export right on "${MODULE_NAME[mod] || mod}". Ask the Super Admin to grant it.`;
      if (typeof toast === 'function') toast(msg); else window.alert(msg);
      return false;
    }
    try { fetch('/api/settings/export-log', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ module: mod, report: String(what || '') }) }); } catch (_) { /* audit best effort */ }
    return true;
  }
  window.tpCanExport = canExport; window.tpExportGate = exportGate;
  window.tpCanSchedule = () => isSuper(me()) || window._myPermissions === undefined || has('scheduled_reports', 'C');
  function wrapExports() {
    Object.entries(EXPORT_FNS).forEach(([f, mod]) => {
      const orig = window[f]; if (typeof orig !== 'function' || orig.__exportGate) return;
      const wrapped = function () { if (!exportGate(mod, f)) return undefined; return orig.apply(this, arguments); };
      wrapped.__exportGate = true; window[f] = wrapped;
    });
  }
  // Buttons whose own click handler builds the file: stop the click before it reaches the handler.
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target : null; if (!t) return;
    for (const [sel, mod] of Object.entries(EXPORT_BUTTONS)) {
      const btn = t.closest(sel);
      if (btn) { if (!exportGate(mod, btn.id || sel)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    }
  }, true);
  wrapExports(); setTimeout(wrapExports, 0); window.addEventListener('load', wrapExports);
  window.roleActions = { apply, allowsHtml, RULES, allowed: (sel) => { const r = RULES.find(([s]) => s === sel); return r ? isSuper(me()) || r[1](document.querySelector(sel)) : null; } };
})();
